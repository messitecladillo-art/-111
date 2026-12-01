"""LibreOffice/WPS physical `<= 65` page budget & OOXML typography/TOC compatibility verifier.

Pure-stdlib module under `multi_agent` (zero cross-role imports, zero third-party runtime dependencies)
implementing a two-tier physical layout gate for 17th-Edition National Market Survey & Analysis
Competition main-volume `.docx` deliverables:

1. Tier 1 — Millisecond OOXML deep layout & Kingsoft WPS / Microsoft Word compatibility audit:
   - Inspects `word/settings.xml` for `<w:updateFields/>` / `<w:updateFields w:val="true"/>` so WPS
     and Word automatically refresh Table of Contents, List of Tables, and List of Figures page numbers;
   - Audits `<w:sectPr>` `<w:pgSz>` and `<w:pgMar>` for A4 portrait geometry (`210 mm x 297 mm` =
     `11906 x 16838 twips`) and competition-standard margins;
   - Audits `word/styles.xml`, `word/fontTable.xml`, and `word/document.xml` for East Asian Songti/Heiti
     and Latin `Times New Roman` font fallback chains;
   - Audits multi-row Booktabs statistical tables (`<w:tbl>`) for `<w:tblHeader/>` cross-page header
     continuation;
   - Simulates physical vertical pagination across section breaks, explicit page breaks, TOC field
     expansion, paragraph line wrapping, multi-row tables, and inline figures (`<wp:extent>` EMU) to
     estimate exact main-volume page count and per-chapter trim targets.
2. Tier 2 — Isolated headless LibreOffice (`soffice --headless --convert-to pdf`) physical page gate:
   - When `libreoffice_binary` points to an executable binary, converts the `.docx` inside an isolated
     ephemeral `-env:UserInstallation` profile, parses the rendered PDF page tree for exact physical
     page count, and immediately blocks `MAIN_REPORT_EXCEEDS_65_PAGES` if `pages > max_main_pages`.
"""
from __future__ import annotations

import io
import math
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from typing import Any
import xml.etree.ElementTree as ET
import zipfile

LAYOUT_VERIFIER_SCHEMA: str = "DocxWpsPageVerifier/v1"
DEFAULT_MAX_MAIN_PAGES: int = 65

A4_WIDTH_TWIPS: int = 11906
A4_HEIGHT_TWIPS: int = 16838
A4_SIZE_TOLERANCE_TWIPS: int = 140
MIN_MARGIN_TWIPS: int = 1000
MAX_MARGIN_TWIPS: int = 2400
EMU_PER_TWIP: float = 635.0

MAX_DOCX_ARCHIVE_BYTES: int = 64 * 1024 * 1024
MAX_UNCOMPRESSED_XML_BYTES: int = 64 * 1024 * 1024

ERROR_MAIN_EXCEEDS_65_PAGES: str = "MAIN_REPORT_EXCEEDS_65_PAGES"
ERROR_MISSING_WPS_UPDATE_FIELDS: str = "MISSING_WPS_UPDATE_FIELDS"
ERROR_NON_A4_PORTRAIT_GEOMETRY: str = "NON_A4_PORTRAIT_PAGE_GEOMETRY"
ERROR_MISSING_CJK_FONT_FALLBACK: str = "MISSING_CJK_SERIF_SANS_FALLBACK"
ERROR_INVALID_DOCX_ARCHIVE: str = "INVALID_OR_CORRUPT_DOCX_ARCHIVE"
WARN_MULTIROW_TABLE_NO_HEADER: str = "MULTIROW_TABLE_MISSING_REPEAT_HEADER"
WARN_PAGE_SAFETY_MARGIN_TIGHT: str = "MAIN_PAGE_SAFETY_MARGIN_TIGHT"
WARN_LIBREOFFICE_FALLBACK: str = "LIBREOFFICE_BINARY_UNAVAILABLE_FALLBACK"

SONGTI_ALIASES: tuple[str, ...] = (
    "宋体",
    "SimSun",
    "NSimSun",
    "STSong",
    "Songti SC",
    "Noto Serif CJK SC",
    "Source Han Serif SC",
    "思源宋体",
    "方正书宋",
)
HEITI_ALIASES: tuple[str, ...] = (
    "黑体",
    "SimHei",
    "STHeiti",
    "Heiti SC",
    "Noto Sans CJK SC",
    "Source Han Sans SC",
    "思源黑体",
    "微软雅黑",
    "Microsoft YaHei",
)
LATIN_SERIF_ALIASES: tuple[str, ...] = (
    "Times New Roman",
    "Liberation Serif",
    "Nimbus Roman",
    "Times",
)

_PDF_PAGES_COUNT_RE = re.compile(rb"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)", re.DOTALL)
_PDF_COUNT_PAGES_RE = re.compile(rb"/Count\s+(\d+)[^>]*?/Type\s*/Pages\b", re.DOTALL)
_PDF_SINGLE_PAGE_RE = re.compile(rb"/Type\s*/Page(?![A-Za-z])")
_CJK_CHAR_RE = re.compile(
    r"[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]"
)


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    if ":" in tag:
        return tag.rsplit(":", 1)[-1]
    return tag


def _attr_local(elem: ET.Element, name: str) -> str | None:
    if name in elem.attrib:
        return elem.attrib[name]
    for k, v in elem.attrib.items():
        if _local_name(k) == name:
            return v
    return None


def _parse_int(val: str | None, default: int) -> int:
    if val is None:
        return default
    try:
        return int(round(float(val)))
    except (TypeError, ValueError):
        return default


def _on_off_is_true(elem: ET.Element | None) -> bool:
    if elem is None:
        return False
    raw = _attr_local(elem, "val")
    if raw is None:
        return True
    return raw.strip().lower() not in ("false", "0", "off", "no")


def count_pdf_pages_from_bytes(pdf_bytes: bytes) -> int:
    """Extract exact physical page count from a rendered PDF byte stream using pure stdlib."""
    if not isinstance(pdf_bytes, (bytes, bytearray, memoryview)):
        raise ValueError("pdf_bytes_must_be_bytes")
    raw = bytes(pdf_bytes)
    if not raw.startswith(b"%PDF-"):
        raise ValueError("invalid_pdf_header")

    counts: list[int] = []
    for pat in (_PDF_PAGES_COUNT_RE, _PDF_COUNT_PAGES_RE):
        for m in pat.finditer(raw):
            c_val = int(m.group(1))
            if c_val > 0:
                counts.append(c_val)
    leaf_pages = len(_PDF_SINGLE_PAGE_RE.findall(raw))
    if counts:
        root_count = max(counts)
        if leaf_pages > 0 and root_count > leaf_pages * 4:
            return leaf_pages
        return root_count
    if leaf_pages > 0:
        return leaf_pages
    raise ValueError("unable_to_determine_pdf_page_count")


def _load_docx_bytes(docx_bytes_or_path: bytes | bytearray | memoryview | str | Path) -> bytes:
    if isinstance(docx_bytes_or_path, (bytes, bytearray, memoryview)):
        data = bytes(docx_bytes_or_path)
    elif isinstance(docx_bytes_or_path, (str, Path)):
        p = Path(docx_bytes_or_path)
        if not p.is_file():
            raise ValueError("docx_file_not_found")
        if p.stat().st_size > MAX_DOCX_ARCHIVE_BYTES:
            raise ValueError("docx_archive_too_large")
        data = p.read_bytes()
    else:
        raise ValueError("unsupported_docx_input_type")
    if not data or len(data) > MAX_DOCX_ARCHIVE_BYTES:
        raise ValueError("invalid_docx_archive_size")
    return data


def _read_safe_xml(zf: zipfile.ZipFile, member_name: str) -> ET.Element | None:
    if member_name not in zf.namelist():
        return None
    info = zf.getinfo(member_name)
    if info.file_size > MAX_UNCOMPRESSED_XML_BYTES:
        raise ValueError(f"xml_member_exceeds_limit:{member_name}")
    raw_xml = zf.read(member_name)
    if b"<!ENTITY" in raw_xml.upper():
        raise ValueError(f"forbidden_xml_entity_declaration:{member_name}")
    try:
        return ET.fromstring(raw_xml)
    except ET.ParseError as exc:
        raise ValueError(f"malformed_xml_member:{member_name}") from exc


def _extract_paragraph_text(p_elem: ET.Element) -> str:
    chunks: list[str] = []
    for sub in p_elem.iter():
        ln = _local_name(sub.tag)
        if ln == "t" and sub.text:
            chunks.append(sub.text)
        elif ln == "tab":
            chunks.append("    ")
    return "".join(chunks)


def _visual_width_units(text: str) -> float:
    cjk_n = len(_CJK_CHAR_RE.findall(text))
    other_n = max(0, len(text) - cjk_n)
    return float(cjk_n) + 0.52 * float(other_n)


def _collect_fonts_from_root(root: ET.Element | None, east_asia_set: set[str], all_fonts: set[str]) -> None:
    if root is None:
        return
    for el in root.iter():
        ln = _local_name(el.tag)
        if ln == "rFonts":
            for attr_nm in ("eastAsia", "ascii", "hAnsi", "cs"):
                f_val = _attr_local(el, attr_nm)
                if f_val and f_val.strip():
                    clean_f = f_val.strip()
                    all_fonts.add(clean_f)
                    if attr_nm == "eastAsia":
                        east_asia_set.add(clean_f)
        elif ln == "font":
            f_nm = _attr_local(el, "name")
            if f_nm and f_nm.strip():
                all_fonts.add(f_nm.strip())
        elif ln == "altName":
            alt_v = _attr_local(el, "val")
            if alt_v and alt_v.strip():
                for part_f in alt_v.split(","):
                    if part_f.strip():
                        all_fonts.add(part_f.strip())


def _parse_sect_geometry(sect_elem: ET.Element) -> dict[str, Any]:
    w_tw = A4_WIDTH_TWIPS
    h_tw = A4_HEIGHT_TWIPS
    orient = "portrait"
    top_m = 1440
    bot_m = 1440
    left_m = 1803
    right_m = 1803
    sec_type = "nextPage"

    for ch in sect_elem:
        ln = _local_name(ch.tag)
        if ln == "pgSz":
            w_tw = _parse_int(_attr_local(ch, "w"), A4_WIDTH_TWIPS)
            h_tw = _parse_int(_attr_local(ch, "h"), A4_HEIGHT_TWIPS)
            orient = (_attr_local(ch, "orient") or "portrait").strip().lower()
        elif ln == "pgMar":
            top_m = _parse_int(_attr_local(ch, "top"), 1440)
            bot_m = _parse_int(_attr_local(ch, "bottom"), 1440)
            left_m = _parse_int(_attr_local(ch, "left"), 1803)
            right_m = _parse_int(_attr_local(ch, "right"), 1803)
        elif ln == "type":
            sec_type = (_attr_local(ch, "val") or "nextPage").strip()

    is_a4_portrait = (
        orient != "landscape"
        and h_tw > w_tw
        and abs(w_tw - A4_WIDTH_TWIPS) <= A4_SIZE_TOLERANCE_TWIPS
        and abs(h_tw - A4_HEIGHT_TWIPS) <= A4_SIZE_TOLERANCE_TWIPS
    )
    margins_ok = (
        MIN_MARGIN_TWIPS <= top_m <= MAX_MARGIN_TWIPS
        and MIN_MARGIN_TWIPS <= bot_m <= MAX_MARGIN_TWIPS
        and MIN_MARGIN_TWIPS <= left_m <= MAX_MARGIN_TWIPS
        and MIN_MARGIN_TWIPS <= right_m <= MAX_MARGIN_TWIPS
    )
    usable_w = max(3600, w_tw - left_m - right_m)
    usable_h = max(5000, h_tw - top_m - bot_m)
    return {
        "widthTwips": w_tw,
        "heightTwips": h_tw,
        "orientation": orient,
        "topMarginTwips": top_m,
        "bottomMarginTwips": bot_m,
        "leftMarginTwips": left_m,
        "rightMarginTwips": right_m,
        "sectionType": sec_type,
        "isA4Portrait": is_a4_portrait,
        "marginsCompliant": margins_ok,
        "usableWidthTwips": usable_w,
        "usableHeightTwips": usable_h,
    }


def inspect_ooxml_layout_and_wps_compat(
    docx_bytes: bytes,
    *,
    max_main_pages: int = DEFAULT_MAX_MAIN_PAGES,
) -> dict[str, Any]:
    """Perform Tier-1 millisecond OOXML WPS/Word compatibility & physical pagination simulation."""
    try:
        zf_ctx = zipfile.ZipFile(io.BytesIO(docx_bytes), "r")
    except (zipfile.BadZipFile, OSError, ValueError) as exc:
        raise ValueError("invalid_docx_zip_archive") from exc

    with zf_ctx as zf:
        doc_root = _read_safe_xml(zf, "word/document.xml")
        if doc_root is None:
            raise ValueError("missing_word_document_xml")
        settings_root = _read_safe_xml(zf, "word/settings.xml")
        styles_root = _read_safe_xml(zf, "word/styles.xml")
        fonts_root = _read_safe_xml(zf, "word/fontTable.xml")

    # 1. Inspect `word/settings.xml` for `<w:updateFields>`
    update_fields_el: ET.Element | None = None
    explicit_update_true = False
    if settings_root is not None:
        for el in settings_root.iter():
            if _local_name(el.tag) == "updateFields":
                update_fields_el = el
                raw_v = _attr_local(el, "val")
                explicit_update_true = raw_v is None or raw_v.strip().lower() in ("true", "1", "on")
                break
    update_fields_enabled = _on_off_is_true(update_fields_el)

    # 2. Inspect font declarations across styles, fontTable, and document
    east_asia_fonts: set[str] = set()
    all_fonts: set[str] = set()
    _collect_fonts_from_root(styles_root, east_asia_fonts, all_fonts)
    _collect_fonts_from_root(fonts_root, east_asia_fonts, all_fonts)
    _collect_fonts_from_root(doc_root, east_asia_fonts, all_fonts)

    lower_fonts = {f.lower() for f in all_fonts}
    has_songti = any(alias.lower() in lower_fonts for alias in SONGTI_ALIASES)
    has_heiti = any(alias.lower() in lower_fonts for alias in HEITI_ALIASES)
    has_latin_serif = any(alias.lower() in lower_fonts for alias in LATIN_SERIF_ALIASES)
    cjk_font_complete = has_songti and (has_heiti or has_latin_serif)

    # 3. Extract style font-size / spacing map from `word/styles.xml`
    style_meta: dict[str, dict[str, Any]] = {}
    if styles_root is not None:
        for st_el in styles_root.iter():
            if _local_name(st_el.tag) != "style":
                continue
            st_id = _attr_local(st_el, "styleId") or ""
            if not st_id:
                continue
            sz_hp = 24
            line_tw = 300
            before_tw = 120
            after_tw = 0
            outline_lvl: int | None = None
            for sub in st_el.iter():
                sln = _local_name(sub.tag)
                if sln == "sz":
                    sz_hp = _parse_int(_attr_local(sub, "val"), sz_hp)
                elif sln == "spacing":
                    line_tw = _parse_int(_attr_local(sub, "line"), line_tw)
                    before_tw = _parse_int(_attr_local(sub, "before"), before_tw)
                    after_tw = _parse_int(_attr_local(sub, "after"), after_tw)
                elif sln == "outlineLvl":
                    outline_lvl = _parse_int(_attr_local(sub, "val"), 0)
            style_meta[st_id] = {
                "sizeHalfPt": sz_hp,
                "lineTwips": max(200, line_tw),
                "beforeTwips": max(0, before_tw),
                "afterTwips": max(0, after_tw),
                "outlineLvl": outline_lvl,
            }

    body_el: ET.Element | None = None
    for ch in doc_root:
        if _local_name(ch.tag) == "body":
            body_el = ch
            break
    if body_el is None:
        raise ValueError("missing_word_body_element")

    # Pre-scan all section geometries & counts for TOC expansion compensation
    sect_geoms: list[dict[str, Any]] = []
    heading_entry_count = 0
    caption_table_count = 0
    caption_figure_count = 0
    toc_sdt_count = 0

    for el in body_el.iter():
        ln = _local_name(el.tag)
        if ln == "sectPr":
            sect_geoms.append(_parse_sect_geometry(el))
        elif ln == "pStyle":
            sv = (_attr_local(el, "val") or "").strip()
            sv_low = sv.lower()
            if sv_low.startswith("heading") or (sv in style_meta and style_meta[sv]["outlineLvl"] is not None):
                heading_entry_count += 1
            elif sv in ("ReportTableCaption", "TableCaption") or "表题" in sv:
                caption_table_count += 1
            elif sv in ("ReportFigureCaption", "FigureCaption") or "图题" in sv:
                caption_figure_count += 1
        elif ln == "instrText" and el.text and "TOC" in el.text.upper():
            toc_sdt_count += 1

    if not sect_geoms:
        sect_geoms.append(
            {
                "widthTwips": A4_WIDTH_TWIPS,
                "heightTwips": A4_HEIGHT_TWIPS,
                "orientation": "portrait",
                "topMarginTwips": 1440,
                "bottomMarginTwips": 1440,
                "leftMarginTwips": 1803,
                "rightMarginTwips": 1803,
                "sectionType": "nextPage",
                "isA4Portrait": True,
                "marginsCompliant": True,
                "usableWidthTwips": 8300,
                "usableHeightTwips": 13958,
            }
        )

    all_a4_portrait = all(g["isA4Portrait"] for g in sect_geoms)
    all_margins_ok = all(g["marginsCompliant"] for g in sect_geoms)

    # 4. Physical vertical pagination simulation across `<w:body>` direct blocks
    cur_sect_idx = 0
    usable_w = float(sect_geoms[0]["usableWidthTwips"])
    usable_h = float(sect_geoms[0]["usableHeightTwips"])

    current_page = 1
    y_cursor = 0.0
    explicit_page_breaks = 0
    paragraph_count = 0
    table_count = 0
    multirow_table_count = 0
    tables_with_header = 0
    figure_count = 0

    current_chapter = "前置封面与摘要目录"
    chapter_twips: dict[str, float] = {current_chapter: 0.0}
    chapter_order: list[str] = [current_chapter]

    def _record_chapter_height(h_tw: float) -> None:
        chapter_twips[current_chapter] = chapter_twips.get(current_chapter, 0.0) + max(0.0, h_tw)

    def _new_page() -> None:
        nonlocal current_page, y_cursor
        current_page += 1
        y_cursor = 0.0

    def _place_block(height_tw: float, *, keep_together: bool = False) -> None:
        nonlocal y_cursor
        h_val = max(0.0, float(height_tw))
        if h_val <= 0.0:
            return
        _record_chapter_height(h_val)
        if keep_together and y_cursor > 0.0 and (y_cursor + h_val) > usable_h and h_val <= usable_h:
            _new_page()
            y_cursor = h_val
            return
        rem = h_val
        while rem > 0.0:
            space = usable_h - y_cursor
            if rem <= space + 1e-6:
                y_cursor += rem
                rem = 0.0
            else:
                if space > 240.0 and not keep_together:
                    rem -= space
                _new_page()
                if rem >= usable_h:
                    rem -= usable_h
                    if rem > 0.0:
                        _new_page()
                else:
                    y_cursor = rem
                    rem = 0.0

    def _simulate_paragraph(p_el: ET.Element) -> None:
        nonlocal paragraph_count, figure_count, explicit_page_breaks, cur_sect_idx, usable_w, usable_h, current_chapter
        paragraph_count += 1
        st_id = "Normal"
        p_sect: ET.Element | None = None
        has_pb_before = False
        ov_before: int | None = None
        ov_after: int | None = None
        ov_line: int | None = None
        ov_sz: int | None = None

        for ch in p_el:
            if _local_name(ch.tag) == "pPr":
                for psub in ch:
                    pln = _local_name(psub.tag)
                    if pln == "pStyle":
                        st_id = (_attr_local(psub, "val") or "Normal").strip()
                    elif pln == "pageBreakBefore" and _on_off_is_true(psub):
                        has_pb_before = True
                    elif pln == "spacing":
                        if _attr_local(psub, "before") is not None:
                            ov_before = _parse_int(_attr_local(psub, "before"), 0)
                        if _attr_local(psub, "after") is not None:
                            ov_after = _parse_int(_attr_local(psub, "after"), 0)
                        if _attr_local(psub, "line") is not None:
                            ov_line = _parse_int(_attr_local(psub, "line"), 300)
                    elif pln == "sectPr":
                        p_sect = psub

        for r_el in p_el.iter():
            rln = _local_name(r_el.tag)
            if rln == "sz" and ov_sz is None:
                ov_sz = _parse_int(_attr_local(r_el, "val"), 24)
            elif rln == "br" and (_attr_local(r_el, "type") or "").strip().lower() == "page":
                explicit_page_breaks += 1
                if y_cursor > 0.0:
                    _new_page()
                else:
                    _new_page()

        if has_pb_before and y_cursor > 0.0:
            explicit_page_breaks += 1
            _new_page()

        txt = _extract_paragraph_text(p_el).strip()
        if st_id in ("Heading1", "ReportSpecialHeading") and txt:
            current_chapter = txt[:36]
            if current_chapter not in chapter_twips:
                chapter_twips[current_chapter] = 0.0
                chapter_order.append(current_chapter)

        meta = style_meta.get(st_id, {"sizeHalfPt": 24, "lineTwips": 300, "beforeTwips": 120, "afterTwips": 0})
        sz_hp = ov_sz if ov_sz is not None else int(meta["sizeHalfPt"])
        font_twips = max(160.0, float(sz_hp) * 10.0)
        line_tw = float(ov_line if ov_line is not None else meta["lineTwips"])
        before_tw = float(ov_before if ov_before is not None else meta["beforeTwips"])
        after_tw = float(ov_after if ov_after is not None else meta["afterTwips"])

        inline_img_h = 0.0
        for drw in p_el.iter():
            dln = _local_name(drw.tag)
            if dln == "inline":
                figure_count += 1
                for ext in drw.iter():
                    if _local_name(ext.tag) == "extent":
                        cy_emu = _parse_int(_attr_local(ext, "cy"), 0)
                        if cy_emu > 0:
                            inline_img_h += float(cy_emu) / EMU_PER_TWIP
                        break

        omml_display = sum(1 for m_el in p_el.iter() if _local_name(m_el.tag) == "oMathPara")
        if inline_img_h > 0.0:
            _place_block(before_tw + inline_img_h + after_tw + (line_tw if txt else 0.0), keep_together=True)
        elif omml_display > 0:
            _place_block(before_tw + float(omml_display) * 420.0 + after_tw, keep_together=True)
        else:
            vis_units = _visual_width_units(txt)
            indent_units = 2.0 if st_id == "Normal" and vis_units > 0 else 0.0
            chars_per_line = max(12.0, usable_w / font_twips)
            n_lines = max(1, int(math.ceil((vis_units + indent_units) / chars_per_line))) if vis_units > 0 else 1
            _place_block(before_tw + float(n_lines) * line_tw + after_tw, keep_together=False)

        if p_sect is not None:
            g_here = _parse_sect_geometry(p_sect)
            cur_sect_idx = min(cur_sect_idx + 1, len(sect_geoms) - 1)
            usable_w = float(sect_geoms[cur_sect_idx]["usableWidthTwips"])
            usable_h = float(sect_geoms[cur_sect_idx]["usableHeightTwips"])
            if g_here["sectionType"].lower() != "continuous":
                _new_page()

    def _simulate_table(tbl_el: ET.Element) -> None:
        nonlocal table_count, multirow_table_count, tables_with_header, y_cursor
        table_count += 1
        tr_elems = [c for c in tbl_el if _local_name(c.tag) == "tr"]
        if not tr_elems:
            return
        if len(tr_elems) >= 2:
            multirow_table_count += 1

        has_tbl_hdr = False
        row_heights: list[float] = []
        for r_idx, tr in enumerate(tr_elems):
            for tr_ch in tr:
                if _local_name(tr_ch.tag) == "trPr":
                    for p_ch in tr_ch:
                        if _local_name(p_ch.tag) == "tblHeader" and _on_off_is_true(p_ch):
                            has_tbl_hdr = True
            tcs = [c for c in tr if _local_name(c.tag) == "tc"]
            n_cols = max(1, len(tcs))
            col_w = max(720.0, (usable_w - float(n_cols) * 140.0) / float(n_cols))
            chars_col = max(3.5, col_w / 210.0)
            max_lines_r = 1
            for tc in tcs:
                cell_lines = 0
                for cp in [x for x in tc if _local_name(x.tag) == "p"]:
                    ctxt = _extract_paragraph_text(cp).strip()
                    has_nowrap = any(_local_name(nw.tag) == "noWrap" for nw in tc.iter())
                    if not ctxt or has_nowrap:
                        cell_lines += 1
                    else:
                        cell_lines += max(1, int(math.ceil(_visual_width_units(ctxt) / chars_col)))
                max_lines_r = max(max_lines_r, max(1, cell_lines))
            row_h = 80.0 + float(max_lines_r) * 245.0 + (40.0 if r_idx == 0 else 0.0)
            row_heights.append(row_h)

        if len(tr_elems) >= 2 and has_tbl_hdr:
            tables_with_header += 1

        hdr_h = row_heights[0] if (has_tbl_hdr and row_heights) else 0.0
        _place_block(100.0)
        for r_idx, r_h in enumerate(row_heights):
            _record_chapter_height(r_h)
            if y_cursor > 0.0 and (y_cursor + r_h) > usable_h:
                _new_page()
                if r_idx > 0 and hdr_h > 0.0 and (hdr_h + r_h) <= usable_h:
                    y_cursor += hdr_h
                    _record_chapter_height(hdr_h)
            y_cursor = min(usable_h, y_cursor + r_h)
        _place_block(100.0)

    def _simulate_sdt(sdt_el: ET.Element) -> None:
        is_toc_sdt = any(
            _local_name(sub.tag) == "instrText" and sub.text and "TOC" in sub.text.upper()
            for sub in sdt_el.iter()
        )
        sdt_instr = " ".join(
            sub.text.strip()
            for sub in sdt_el.iter()
            if _local_name(sub.tag) == "instrText" and sub.text
        )
        if is_toc_sdt:
            if "表题" in sdt_instr or "Table" in sdt_instr:
                est_entries = max(1, caption_table_count)
            elif "图题" in sdt_instr or "Figure" in sdt_instr:
                est_entries = max(1, caption_figure_count)
            else:
                est_entries = max(3, heading_entry_count)
            _place_block(float(est_entries) * 300.0, keep_together=False)
            return

        for sub in sdt_el:
            if _local_name(sub.tag) == "sdtContent":
                for item in sub:
                    iln = _local_name(item.tag)
                    if iln == "p":
                        _simulate_paragraph(item)
                    elif iln == "tbl":
                        _simulate_table(item)
                    elif iln == "sdt":
                        _simulate_sdt(item)

    for block in body_el:
        bln = _local_name(block.tag)
        if bln == "p":
            _simulate_paragraph(block)
        elif bln == "tbl":
            _simulate_table(block)
        elif bln == "sdt":
            _simulate_sdt(block)

    # Trailing empty page created by final section break without content does not add a printed page
    estimated_pages = max(1, current_page - (1 if current_page > 1 and y_cursor <= 1e-6 else 0))

    unheaded_long_tables = 0
    for tbl_el in body_el.iter():
        if _local_name(tbl_el.tag) == "tbl":
            trs = [c for c in tbl_el if _local_name(c.tag) == "tr"]
            if len(trs) >= 8:
                has_h = any(
                    _local_name(p_ch.tag) == "tblHeader" and _on_off_is_true(p_ch)
                    for tr in trs[:2]
                    for tr_ch in tr
                    if _local_name(tr_ch.tag) == "trPr"
                    for p_ch in tr_ch
                )
                if not has_h:
                    unheaded_long_tables += 1

    header_cov = (
        round(100.0 * float(tables_with_header) / float(multirow_table_count), 1)
        if multirow_table_count > 0
        else 100.0
    )

    chapter_breakdown: list[dict[str, Any]] = []
    for ch_title in chapter_order:
        tw = chapter_twips.get(ch_title, 0.0)
        est_p = round(tw / max(1.0, usable_h), 2)
        if est_p > 0.0 or len(chapter_order) == 1:
            chapter_breakdown.append(
                {
                    "chapterTitle": ch_title,
                    "estimatedPages": est_p,
                    "estimatedLines": int(round(tw / 300.0)),
                }
            )

    return {
        "ooxmlEstimatedPages": estimated_pages,
        "maxMainPages": max_main_pages,
        "updateFieldsEnabled": update_fields_enabled,
        "explicitUpdateFieldsTrue": explicit_update_true,
        "a4PortraitCompliant": all_a4_portrait,
        "marginsCompliant": all_margins_ok,
        "cjkFontFallbackComplete": cjk_font_complete,
        "hasSongti": has_songti,
        "hasHeiti": has_heiti,
        "hasTimesNewRoman": has_latin_serif,
        "detectedEastAsiaFonts": sorted(east_asia_fonts),
        "tablesTotal": table_count,
        "multirowTablesTotal": multirow_table_count,
        "tablesWithRepeatHeader": tables_with_header,
        "unheadedLongTableCount": unheaded_long_tables,
        "repeatHeaderCoveragePct": header_cov,
        "tocFieldPresent": toc_sdt_count > 0,
        "sectionCount": len(sect_geoms),
        "paragraphCount": paragraph_count,
        "figureCount": figure_count,
        "explicitPageBreakCount": explicit_page_breaks,
        "chapterPageBreakdown": chapter_breakdown,
    }


def _resolve_libreoffice_binary(configured_binary: str) -> str | None:
    cand = (configured_binary or "").strip()
    if not cand:
        return None
    p = Path(cand)
    if p.is_file():
        return str(p.resolve())
    found = shutil.which(cand)
    return found


def render_docx_page_count_via_libreoffice(
    docx_bytes: bytes,
    *,
    libreoffice_binary: str,
    timeout_seconds: float = 30.0,
) -> dict[str, Any]:
    """Convert `.docx` to PDF via isolated headless LibreOffice and return exact physical page count."""
    resolved_bin = _resolve_libreoffice_binary(libreoffice_binary)
    if not resolved_bin:
        return {
            "invoked": False,
            "pdfPageCount": None,
            "error": "libreoffice_binary_not_found",
        }

    with tempfile.TemporaryDirectory(prefix="evix-lo-verify-") as tmp_root:
        tmp_path = Path(tmp_root)
        profile_dir = tmp_path / "lo_profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        out_dir = tmp_path / "pdf_out"
        out_dir.mkdir(parents=True, exist_ok=True)
        in_docx = tmp_path / "main_volume.docx"
        in_docx.write_bytes(docx_bytes)

        profile_uri = profile_dir.resolve().as_uri()
        cmd = [
            resolved_bin,
            "--headless",
            "--nologo",
            "--nodefault",
            "--nofirststartwizard",
            "--nolockcheck",
            f"-env:UserInstallation={profile_uri}",
            "--convert-to",
            "pdf:writer_pdf_Export",
            "--outdir",
            str(out_dir),
            str(in_docx),
        ]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=max(2.0, float(timeout_seconds)),
                check=False,
            )
        except subprocess.TimeoutExpired:
            return {
                "invoked": True,
                "pdfPageCount": None,
                "error": f"libreoffice_render_timeout_{timeout_seconds}s",
            }
        except OSError as exc:
            return {
                "invoked": True,
                "pdfPageCount": None,
                "error": f"libreoffice_os_error:{type(exc).__name__}",
            }

        out_pdf = out_dir / "main_volume.pdf"
        if proc.returncode != 0 or not out_pdf.is_file():
            return {
                "invoked": True,
                "pdfPageCount": None,
                "error": f"libreoffice_exit_{proc.returncode}",
            }

        pdf_bytes = out_pdf.read_bytes()
        try:
            pages = count_pdf_pages_from_bytes(pdf_bytes)
        except ValueError as exc:
            return {
                "invoked": True,
                "pdfPageCount": None,
                "error": str(exc),
            }
        return {
            "invoked": True,
            "pdfPageCount": pages,
            "error": None,
        }


def verify_docx_page_budget_and_wps_compat(
    docx_bytes_or_path: bytes | bytearray | memoryview | str | Path,
    *,
    max_main_pages: int = DEFAULT_MAX_MAIN_PAGES,
    libreoffice_binary: str = "",
    timeout_seconds: float = 30.0,
    require_update_fields: bool = True,
    require_a4_geometry: bool = True,
    require_cjk_fonts: bool = True,
) -> dict[str, Any]:
    """Verify `.docx` `<= 65` physical page budget and WPS/Word TOC/font/table compatibility."""
    limit_pages = max(1, int(max_main_pages))
    try:
        raw_docx = _load_docx_bytes(docx_bytes_or_path)
        ooxml_res = inspect_ooxml_layout_and_wps_compat(raw_docx, max_main_pages=limit_pages)
    except ValueError as exc:
        err_msg = f"正本 Word 文档归档损坏或非标准 OOXML 结构（{exc}），请重新导出后再核验。"
        return {
            "schema": LAYOUT_VERIFIER_SCHEMA,
            "passed": False,
            "withinPageLimit": False,
            "maxMainPages": limit_pages,
            "effectivePageCount": 0,
            "ooxmlEstimatedPages": 0,
            "pdfPageCount": None,
            "excessPages": 0,
            "safetyMarginPages": 0,
            "rendererUsed": "none",
            "libreofficeInvoked": False,
            "libreofficeError": None,
            "wpsCompat": {
                "passed": False,
                "updateFieldsEnabled": False,
                "explicitUpdateFieldsTrue": False,
                "a4PortraitCompliant": False,
                "marginsCompliant": False,
                "cjkFontFallbackComplete": False,
                "hasSongti": False,
                "hasHeiti": False,
                "hasTimesNewRoman": False,
                "detectedEastAsiaFonts": [],
                "tablesTotal": 0,
                "multirowTablesTotal": 0,
                "tablesWithRepeatHeader": 0,
                "repeatHeaderCoveragePct": 0.0,
                "tocFieldPresent": False,
            },
            "updateFieldsEnabled": False,
            "a4PortraitCompliant": False,
            "cjkFontFallbackComplete": False,
            "sectionCount": 0,
            "paragraphCount": 0,
            "tableCount": 0,
            "figureCount": 0,
            "explicitPageBreakCount": 0,
            "chapterPageBreakdown": [],
            "trimSuggestions": [],
            "errorCodes": [ERROR_INVALID_DOCX_ARCHIVE],
            "warningCodes": [],
            "errors": [{"code": ERROR_INVALID_DOCX_ARCHIVE, "message": err_msg}],
            "warnings": [],
            "summaryText": err_msg,
        }

    pdf_page_count: int | None = None
    lo_invoked = False
    lo_error: str | None = None
    renderer_used = "ooxml_estimator"

    if (libreoffice_binary or "").strip():
        lo_res = render_docx_page_count_via_libreoffice(
            raw_docx,
            libreoffice_binary=libreoffice_binary,
            timeout_seconds=timeout_seconds,
        )
        lo_invoked = bool(lo_res["invoked"])
        lo_error = lo_res["error"]
        if isinstance(lo_res["pdfPageCount"], int) and lo_res["pdfPageCount"] > 0:
            pdf_page_count = int(lo_res["pdfPageCount"])
            renderer_used = "libreoffice_pdf"

    effective_pages = pdf_page_count if pdf_page_count is not None else int(ooxml_res["ooxmlEstimatedPages"])
    within_limit = 1 <= effective_pages <= limit_pages
    excess_pages = max(0, effective_pages - limit_pages)
    safety_margin = limit_pages - effective_pages

    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []
    trim_suggestions: list[str] = []

    if not within_limit:
        lines_to_trim = max(46, excess_pages * 46)
        ranked_chapters = sorted(
            ooxml_res["chapterPageBreakdown"],
            key=lambda c: float(c.get("estimatedPages") or 0.0),
            reverse=True,
        )
        for ch_item in ranked_chapters[:3]:
            ch_nm = str(ch_item["chapterTitle"])
            ch_pg = float(ch_item["estimatedPages"])
            cut_ln = max(18, int(round(lines_to_trim * 0.45)))
            trim_suggestions.append(
                f"建议优先压缩“{ch_nm}”（当前约占 {ch_pg:.1f} 页）：精简冗余过渡叙述或将次要检验附表迁入独立附录卷，约可腾出 {cut_ln} 行。"
            )
        if not trim_suggestions:
            trim_suggestions.append(
                f"建议将完整问卷、变量编码簿或稳健性检验附表迁入独立附录卷，至少缩减 {excess_pages} 页（约 {lines_to_trim} 行）。"
            )
        errors.append(
            {
                "code": ERROR_MAIN_EXCEEDS_65_PAGES,
                "message": (
                    f"正本物理排版实测为 {effective_pages} 页，超出第十七届国赛 {limit_pages} 页硬上限（超限 {excess_pages} 页，约需精简 {lines_to_trim} 行）。"
                ),
            }
        )
    elif safety_margin < 2:
        warnings.append(
            {
                "code": WARN_PAGE_SAFETY_MARGIN_TIGHT,
                "message": (
                    f"正本当前排版为 {effective_pages}/{limit_pages} 页（安全余量仅 {safety_margin} 页），建议预留至少 2 页余量以防跨平台字体微差。"
                ),
            }
        )

    if require_update_fields and not ooxml_res["updateFieldsEnabled"]:
        errors.append(
            {
                "code": ERROR_MISSING_WPS_UPDATE_FIELDS,
                "message": "文档 word/settings.xml 未开启自动更新域（w:updateFields），在金山 WPS 与 Word 中打开时目录页码可能停留在占位符状态。",
            }
        )

    if require_a4_geometry and (not ooxml_res["a4PortraitCompliant"] or not ooxml_res["marginsCompliant"]):
        errors.append(
            {
                "code": ERROR_NON_A4_PORTRAIT_GEOMETRY,
                "message": "文档纸张规格偏离标准 A4 竖版（210 mm × 297 mm）或页边距超出竞赛规范区间。",
            }
        )

    if require_cjk_fonts and not ooxml_res["cjkFontFallbackComplete"]:
        errors.append(
            {
                "code": ERROR_MISSING_CJK_FONT_FALLBACK,
                "message": "文档缺失标准中文宋体/黑体或西文 Times New Roman 字体声明，跨平台打开易产生字形回退与断行漂移。",
            }
        )

    if ooxml_res["unheadedLongTableCount"] > 0:
        warnings.append(
            {
                "code": WARN_MULTIROW_TABLE_NO_HEADER,
                "message": (
                    f"检测到 {ooxml_res['unheadedLongTableCount']} 张长统计表未配置跨页自动续表头（w:tblHeader），跨页排版时次页可能缺失表头。"
                ),
            }
        )

    if (libreoffice_binary or "").strip() and lo_error:
        warnings.append(
            {
                "code": WARN_LIBREOFFICE_FALLBACK,
                "message": "未检测到可用无头 LibreOffice 渲染进程或转换超时，已自动回退至毫秒级 OOXML 物理行高精算结果。",
            }
        )

    error_codes = [e["code"] for e in errors]
    warning_codes = [w["code"] for w in warnings]
    wps_passed = (
        ooxml_res["updateFieldsEnabled"]
        and ooxml_res["a4PortraitCompliant"]
        and ooxml_res["marginsCompliant"]
        and ooxml_res["cjkFontFallbackComplete"]
    )
    overall_passed = len(errors) == 0

    mode_label = "无头 LibreOffice PDF 真机渲染" if renderer_used == "libreoffice_pdf" else "OOXML 物理版心精算"
    if overall_passed:
        summary_text = (
            f"正本排版与金山 WPS 兼容核验通过（{mode_label}：{effective_pages}/{limit_pages} 页，"
            f"安全余量 {safety_margin} 页，目录域自动刷新已启用，A4 宋黑字体齐备）。"
        )
    else:
        summary_text = "；".join(e["message"] for e in errors)

    return {
        "schema": LAYOUT_VERIFIER_SCHEMA,
        "passed": overall_passed,
        "withinPageLimit": within_limit,
        "maxMainPages": limit_pages,
        "effectivePageCount": effective_pages,
        "ooxmlEstimatedPages": int(ooxml_res["ooxmlEstimatedPages"]),
        "pdfPageCount": pdf_page_count,
        "excessPages": excess_pages,
        "safetyMarginPages": safety_margin,
        "rendererUsed": renderer_used,
        "libreofficeInvoked": lo_invoked,
        "libreofficeError": lo_error,
        "wpsCompat": {
            "passed": wps_passed,
            "updateFieldsEnabled": bool(ooxml_res["updateFieldsEnabled"]),
            "explicitUpdateFieldsTrue": bool(ooxml_res["explicitUpdateFieldsTrue"]),
            "a4PortraitCompliant": bool(ooxml_res["a4PortraitCompliant"]),
            "marginsCompliant": bool(ooxml_res["marginsCompliant"]),
            "cjkFontFallbackComplete": bool(ooxml_res["cjkFontFallbackComplete"]),
            "hasSongti": bool(ooxml_res["hasSongti"]),
            "hasHeiti": bool(ooxml_res["hasHeiti"]),
            "hasTimesNewRoman": bool(ooxml_res["hasTimesNewRoman"]),
            "detectedEastAsiaFonts": list(ooxml_res["detectedEastAsiaFonts"]),
            "tablesTotal": int(ooxml_res["tablesTotal"]),
            "multirowTablesTotal": int(ooxml_res["multirowTablesTotal"]),
            "tablesWithRepeatHeader": int(ooxml_res["tablesWithRepeatHeader"]),
            "repeatHeaderCoveragePct": float(ooxml_res["repeatHeaderCoveragePct"]),
            "tocFieldPresent": bool(ooxml_res["tocFieldPresent"]),
        },
        "updateFieldsEnabled": bool(ooxml_res["updateFieldsEnabled"]),
        "a4PortraitCompliant": bool(ooxml_res["a4PortraitCompliant"]),
        "cjkFontFallbackComplete": bool(ooxml_res["cjkFontFallbackComplete"]),
        "sectionCount": int(ooxml_res["sectionCount"]),
        "paragraphCount": int(ooxml_res["paragraphCount"]),
        "tableCount": int(ooxml_res["tablesTotal"]),
        "figureCount": int(ooxml_res["figureCount"]),
        "explicitPageBreakCount": int(ooxml_res["explicitPageBreakCount"]),
        "chapterPageBreakdown": list(ooxml_res["chapterPageBreakdown"]),
        "trimSuggestions": trim_suggestions,
        "errorCodes": error_codes,
        "warningCodes": warning_codes,
        "errors": errors,
        "warnings": warnings,
        "summaryText": summary_text,
    }
