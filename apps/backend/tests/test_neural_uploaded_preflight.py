"""Semantic review of the same validated upload as the deterministic preflight."""
import asyncio
import io
import json
import threading

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
import pytest

from multi_agent.agents.reviewer_agent.tools import submission_preflight as pf
from tests.test_submission_preflight import office_bytes, pdf_bytes


QUOTE = "The table contradicts the conclusion."


def _text_pdf():
    writer = PdfWriter()
    page = writer.add_blank_page(width=200, height=200)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)}),
    })
    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 10 Tf 10 90 Td ({QUOTE}) Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)
    writer.metadata = None
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _finding():
    return {"has_defect": True, "severity": "fatal", "defect_types": ["table_text_contradiction"],
            "evidence_quote": QUOTE, "fix_instruction": "private critic correction"}


@pytest.mark.parametrize("format", ["docx", "pptx", "pdf"])
@pytest.mark.asyncio
async def test_real_upload_merges_only_public_finding(format, tmp_path):
    if format == "docx":
        content = office_bytes(text=QUOTE + " " + "Unpublished. " * 1050 + " TAILSECRET")
    elif format == "pptx":
        slide = ('<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                 f'<p:cSld><a:p><a:r><a:t>{QUOTE}</a:t></a:r></a:p></p:cSld></p:sld>')
        content = office_bytes(format, extra={"ppt/slides/slide1.xml": slide})
    else:
        content = _text_pdf()
    args = dict(name="upload." + format, format=format, terms=["upload"], temp_root=tmp_path / "private")
    original = await pf.audit_bytes(content, **args)
    seen = []

    def critic(messages):
        seen.append(messages[1]["content"])
        return json.dumps(_finding())

    merged = await pf.audit_bytes(content, neural_critic=critic, **args)
    assert len(seen) == 1 and QUOTE in seen[0] and len(seen[0]) <= pf.MAX_REVIEW_CHARS
    assert "TAILSECRET" not in seen[0]
    assert merged["findings"][:-1] == original["findings"]
    assert any(item["code"] == "forbidden_identity_term" for item in original["findings"])
    assert merged["findings"][-1]["code"] == "neural_needle_defect"
    assert merged["findings"][-1]["level"] == "error" and merged["status"] == "issues_found"
    assert QUOTE not in str(merged) and "private critic correction" not in str(merged)
    pf.validate_report(merged, name=args["name"], format=format, terms=args["terms"],
                       source_bytes=len(content), source_hash=original["sha256"], cleaned=True)
    assert not list(args["temp_root"].glob("preflight-*"))


@pytest.mark.asyncio
async def test_offline_invalid_and_incomplete_keep_deterministic_upload_results(tmp_path):
    content = office_bytes(text=QUOTE)
    args = dict(name="audit.docx", format="docx", terms=[], temp_root=tmp_path / "private")
    original = await pf.audit_bytes(content, **args)

    def offline(messages):
        raise ConnectionError("secret endpoint diagnostic")

    for critic in (offline, lambda m: "{", lambda m: {**_finding(), "evidence_quote": "invented"}):
        assert await pf.audit_bytes(content, neural_critic=critic, **args) == original
    encrypted = await pf.audit_bytes(pdf_bytes(encrypted=True), name="audit.pdf", format="pdf",
                                     terms=[], temp_root=args["temp_root"],
                                     neural_critic=lambda m: pytest.fail("incomplete file reached model"))
    assert encrypted["status"] == "incomplete"


@pytest.mark.asyncio
async def test_cancel_during_neural_review_keeps_cleanup(tmp_path):
    event = asyncio.Event()
    loop = asyncio.get_running_loop()
    release = threading.Event()

    def critic(messages):
        loop.call_soon_threadsafe(event.set)
        release.wait(4)
        return _finding()

    try:
        with pytest.raises(pf.PreflightError, match="取消"):
            await pf.audit_bytes(office_bytes(text=QUOTE), name="audit.docx", format="docx", terms=[],
                                 temp_root=tmp_path / "private", neural_critic=critic, cancel_event=event)
    finally:
        release.set()
    assert not list((tmp_path / "private").glob("preflight-*"))
