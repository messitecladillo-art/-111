"""Project-owned immutable structured report versions, independent of native Office files."""
from .report_visuals import validate_report_visuals
import copy
import re
import math
from datetime import timezone
from shared.errors import ApiError
from shared.contracts import object_fields, text, canonical
from .result_receipts import result_receipt




def nonblank(value, maximum):
    text(value, maximum, 1)
    if not value.strip():
        raise ApiError()
    return value


def line(value, maximum):
    text(value, maximum)
    if re.search(r"[\x00-\x1f\x7f]", value):
        raise ApiError()
    return value


def report_settings(value):
    x = object_fields(value, ("edition", "group", "region", "track", "stage", "profileId", "options"))
    if x["edition"] not in ("第十六届", "第十七届") or x["profileId"] not in ("research-default", "ahpu-16-report-layout-v1", "btbu-17-report-layout-v1"):
        raise ApiError()
    for key in ("group", "region", "track", "stage"):
        line(x[key], 80)
        if re.search(r"[\x7f-\x9f\u2028\u2029]", x[key]):
            raise ApiError()
    o = object_fields(x["options"], ("part", "includeCover", "includeToc", "firstLineChars", "numberPages"))
    if o["part"] not in ("main", "appendix") or any(type(o[key]) is not bool for key in ("includeCover", "includeToc", "numberPages")):
        raise ApiError()
    if type(o["firstLineChars"]) is not int or o["firstLineChars"] not in (0, 2):
        raise ApiError()
    return x


# Mirrors EDITOR_LIMITS and QUALITY_LIMITS in the browser models: chapters and their sections are separate
# entries, and a full report backs dozens of figures and tables with registered results.
MAX_SECTIONS, MAX_SLIDES, MAX_RESULTS, MAX_CONTENT_BYTES = 100, 40, 120, 2_000_000
from .page_art import MAX_PAGE_ART_BYTES as _MAX_PAGE_ART_BYTES
# The page art (cover up to 1 MB, frame up to 600 KB, and up to 12 section illustrations <= 650 KB, as base64) sits outside the 2 MB text cap.
PAGE_ART_KEYS, MAX_PAGE_ART_BYTES = ("coverImage", "frameImage", "illustrations"), _MAX_PAGE_ART_BYTES
QUALITY_LAYOUTS = ("cover", "problem", "chart", "comparison", "segments", "insight", "action", "closing")
VECTOR_ASSETS = ("mosaic-edge", "focus-loop", "path-ribbon")
# ECMAScript trim differs from Python strip for BOM and NEL. Preserve ID text
# exactly while using the same nonblank test as the browser composition parser.
COMPOSITION_WHITESPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def quality_text(value, maximum, required=False):
    text(value, maximum)
    if "\x7f" in value or required and not value.strip():
        raise ApiError()
    return value


def composition_reference(value, single_line=False):
    (line if single_line else quality_text)(value, 80)
    if not value.strip(COMPOSITION_WHITESPACE):
        raise ApiError()
    return value


def bounded_number(value, minimum, maximum, integral=False):
    if type(value) not in (int, float):
        raise ApiError()
    try:
        valid = math.isfinite(value) and minimum <= value <= maximum and (not integral or value == math.trunc(value))
    except (OverflowError, ValueError):
        valid = False
    if not valid:
        raise ApiError()
    return value


def quality_hash(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value):
        raise ApiError()
    return value


def quality_list(value, maximum):
    if not isinstance(value, list) or len(value) > maximum:
        raise ApiError()
    return value


def unique_quality(items):
    if len({x["id"] for x in items}) != len(items):
        raise ApiError()


def quality_content(value):
    x = object_fields(value, ("version", "results", "findings"))
    if type(x["version"]) is not int or x["version"] != 1:
        raise ApiError()
    results = quality_list(x["results"], MAX_RESULTS)
    for result in results:
        r = object_fields(result, ("id", "title", "sourceName", "sourceUrl", "sourceHash", "resultHash", "classification", "method", "n", "total", "headers", "rows", "metrics", "warnings"), ("variables", "receipt"))
        for variable in quality_list(r.get("variables", []), 4):
            quality_text(variable, 160, True)
        for key, maximum in (("id", 80), ("title", 150), ("sourceName", 240), ("method", 80)):
            quality_text(r[key], maximum, True)
        quality_text(r["sourceUrl"], 512)
        if r["sourceUrl"] and not re.fullmatch(r"https://[^\s<>\ufeff]+", r["sourceUrl"]):
            raise ApiError()
        quality_hash(r["sourceHash"]); quality_hash(r["resultHash"])
        if r["classification"] not in ("public", "user_provided", "simulated"):
            raise ApiError()
        n = bounded_number(r["n"], 0, 5000, True)
        bounded_number(r["total"], n, 5000, True)
        headers = quality_list(r["headers"], 30)
        if not headers:
            raise ApiError()
        for header in headers:
            quality_text(header, 160, True)
        for row in quality_list(r["rows"], 400):
            quality_list(row, len(headers))
            if len(row) != len(headers):
                raise ApiError()
            for cell in row:
                if cell is None:
                    continue
                if type(cell) in (int, float):
                    bounded_number(cell, -1e100, 1e100)
                else:
                    quality_text(cell, 2000)
        for metric in quality_list(r["metrics"], 160):
            m = object_fields(metric, ("label", "value"))
            quality_text(m["label"], 160, True)
            if m["value"] is not None:
                bounded_number(m["value"], -1e100, 1e100)
        for warning in quality_list(r["warnings"], 30):
            quality_text(warning, 1000)
        if "receipt" in r:
            result_receipt(r["receipt"], r)
    unique_quality(results)
    result_ids = {r["id"] for r in results}
    findings = quality_list(x["findings"], 40)
    for finding in findings:
        f = object_fields(finding, ("id", "title", "question", "evidenceIds", "interpretation", "alternatives", "scope", "action", "status", "confirmedHashes"), ("teamConfirmationVersion",))
        if "teamConfirmationVersion" in f and (type(f["teamConfirmationVersion"]) is not int or f["teamConfirmationVersion"] != 1):
            raise ApiError()
        quality_text(f["id"], 80, True)
        for key, maximum in (("title", 150), ("question", 1000), ("interpretation", 3000), ("alternatives", 1500), ("scope", 1500), ("action", 1500)):
            quality_text(f[key], maximum)
        evidence = quality_list(f["evidenceIds"], MAX_RESULTS)
        for item in evidence:
            quality_text(item, 80, True)
        if len(set(evidence)) != len(evidence) or any(e not in result_ids for e in evidence) or f["status"] not in ("draft", "confirmed"):
            raise ApiError()
        hashes = object_fields(f["confirmedHashes"], (), evidence)
        for key, val in hashes.items():
            if key in ("__proto__", "constructor", "prototype"):
                raise ApiError()
            quality_hash(val)
        if f["status"] == "confirmed" and (not evidence or any(e not in hashes for e in evidence)):
            raise ApiError()
    unique_quality(findings)
    # Client hashes preserve registered result identity; this endpoint does not recompute statistics.
    return result_ids


def report_block(value):
    b = object_fields(value, ("id", "kind", "text", "evidenceId", "valueColumn"), ("figureId",))
    if b["kind"] not in ("paragraph", "chart", "table", "formula", "citation", "callout"):
        raise ApiError()
    quality_text(b["id"], 80, True); quality_text(b["text"], 12000); quality_text(b["evidenceId"], 80)
    bounded_number(b["valueColumn"], 0, 29, True)


def slide_object(value):
    o = object_fields(value, ("id", "kind", "x", "y", "width", "height", "rotation", "opacity", "locked", "groupId", "text", "fontSize", "color", "align", "evidenceId", "valueColumn", "chartType", "assetId", "shape"), ("bold", "sourceBlockId", "sourceSectionId", "figureId", "themeColor"))
    if "bold" in o and type(o["bold"]) is not bool:
        raise ApiError()
    if "themeColor" in o and (o["themeColor"] != "primary" or o["kind"] not in ("text", "shape")):
        raise ApiError()
    if "sourceBlockId" in o:
        composition_reference(o["sourceBlockId"])
    if "sourceSectionId" in o:
        composition_reference(o["sourceSectionId"])
        if "sourceBlockId" not in o or o["kind"] not in ("chart", "table"):
            raise ApiError()
    if o["kind"] not in ("text", "chart", "table", "vector", "shape") or type(o["locked"]) is not bool or o["align"] not in ("left", "center", "right") or o["chartType"] not in ("bar", "line", "pie") or o["shape"] not in ("rect", "ellipse", "line"):
        raise ApiError()
    if not isinstance(o["color"], str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", o["color"]):
        raise ApiError()
    for key, maximum, required in (("id", 80, True), ("groupId", 80, False), ("text", 6000, False), ("evidenceId", 80, False), ("assetId", 80, False)):
        quality_text(o[key], maximum, required)
    x = bounded_number(o["x"], 0, 100); y = bounded_number(o["y"], 0, 100)
    width = bounded_number(o["width"], .1, 100); height = bounded_number(o["height"], .1, 100)
    if x + width > 100.001 or y + height > 100.001 or o["assetId"] and o["assetId"] not in VECTOR_ASSETS or o["kind"] == "vector" and not o["assetId"]:
        raise ApiError()
    bounded_number(o["rotation"], -180, 180); bounded_number(o["opacity"], 0, 1)
    bounded_number(o["fontSize"], 10, 72); bounded_number(o["valueColumn"], 0, 29, True)


REFERENCE_TYPES = ("J", "M", "D", "C", "R", "N", "S", "EB/OL", "other")
REFERENCE_LIMITS = {"id": 80, "title": 400, "source": 200, "publisher": 200, "place": 80, "year": 20, "volume": 40, "issue": 40, "pages": 60, "edition": 40, "date": 20, "accessed": 20, "url": 1000, "doi": 200, "number": 80, "text": 1000}


def reference_line(value, maximum):
    # Mirrors the browser parser: single-line text (UTF-16 length) without control characters; text() rejects unpaired surrogates.
    text(value, maximum)
    if re.search(r"[\x00-\x1f\x7f]", value):
        raise ApiError()
    return value


def references_content(value):
    if not isinstance(value, list) or len(value) > 200:
        raise ApiError()
    ids = set()
    for entry in value:
        e = object_fields(entry, ("id", "type", "authors", "title", "source", "publisher", "place", "year", "volume", "issue", "pages", "edition", "date", "accessed", "url", "doi", "number", "text"), ("verification", "locator"))
        # Mirrors the browser: how far the source was checked, and where in it the cited claim is supported.
        if "verification" in e and e["verification"] not in ("pending", "metadata_only", "verified", "rejected"):
            raise ApiError()
        if "locator" in e:
            reference_line(e["locator"], 200)
        if e["type"] not in REFERENCE_TYPES or not isinstance(e["authors"], list) or len(e["authors"]) > 30:
            raise ApiError()
        for author in e["authors"]:
            reference_line(author, 120)
        for key, maximum in REFERENCE_LIMITS.items():
            reference_line(e[key], maximum)
        if not e["id"].strip(COMPOSITION_WHITESPACE) or e["id"] in ids:
            raise ApiError()
        ids.add(e["id"])


def report_content(value):
    x = object_fields(value, ("version", "title", "subtitle", "accent", "report", "slides"), ("reportFormat", "latex", "quality", "references", "visualStyle", "figures", "reportFrame", "coverImage", "frameImage", "figurePalette", "illustrations"))
    if "references" in x:
        references_content(x["references"])
    if type(x["version"]) is not int or x["version"] not in (1, 2, 3) or x["accent"] not in ("teal", "blue", "burgundy"):
        raise ApiError()
    if x["version"] == 1 and "quality" in x:
        raise ApiError()
    result_ids = quality_content(x["quality"]) if "quality" in x else set()
    finding_ids = {f["id"] for f in x["quality"]["findings"]} if "quality" in x else set()
    nonblank(x["title"], 120)
    text(x["subtitle"], 240)
    if "reportFormat" in x:
        report_settings(x["reportFormat"])
    if "latex" in x:
        latex = object_fields(x["latex"], ("version", "body", "reportHash"))
        if type(latex["version"]) is not int or latex["version"] != 1 or not isinstance(latex["reportHash"], str) or not re.fullmatch(r"[a-f0-9]{64}", latex["reportHash"]):
            raise ApiError()
        text(latex["body"], 120000)
    for key in ("report", "slides"):
        if not isinstance(x[key], list) or not 1 <= len(x[key]) <= (MAX_SECTIONS if key == "report" else MAX_SLIDES):
            raise ApiError()
        ids = set()
        for item in x[key]:
            required = ("id", "title", "body", "source") if key == "report" else ("id", "title", "body", "aside", "notes", "layout")
            object_fields(item, required, (("blocks", "findingIds", "findingSnapshots") if x["version"] != 1 else ()) if key == "report" else (("reportLink", "objects") if x["version"] != 1 else ("reportLink",)))
            nonblank(item["id"], 80)
            if item["id"] in ids:
                raise ApiError()
            ids.add(item["id"])
            text(item["title"], 150)
            text(item["body"], 12000 if key == "report" else 1800)
            if key == "report":
                text(item["source"], 1500)
                if "findingIds" in item:
                    references = quality_list(item["findingIds"], 40)
                    for reference in references:
                        quality_text(reference, 80, True)
                    if len(set(references)) != len(references) or any(reference not in finding_ids for reference in references):
                        raise ApiError()
                references = item.get("findingIds", [])
                if "findingSnapshots" in item:
                    snapshots = object_fields(item["findingSnapshots"], (), tuple(references))
                    for reference, snapshot in snapshots.items():
                        if reference in ("__proto__", "constructor", "prototype"):
                            raise ApiError()
                        quality_text(snapshot, 12000, True)
                else:
                    snapshots = {}
                if any(reference not in snapshots for reference in references):
                    raise ApiError()
            else:
                text(item["aside"], 1800)
                text(item["notes"], 6000)
                if item["layout"] not in (("cover", "content", "two-column") + (QUALITY_LAYOUTS if x["version"] != 1 else ())):
                    raise ApiError()
                if "reportLink" in item:
                    link = object_fields(item["reportLink"], ("version", "sectionId", "sectionHash", "slideHash"), ("sources",))
                    if type(link["version"]) is not int or link["version"] not in ((1, 2, 3) if x["version"] == 3 else (1, 2) if x["version"] == 2 else (1,)):
                        raise ApiError()
                    composition_reference(link["sectionId"], single_line=True)
                    for field in ("sectionHash", "slideHash"):
                        if not isinstance(link[field], str) or not re.fullmatch(r"[a-f0-9]{64}", link[field]):
                            raise ApiError()
                    if link["version"] == 3:
                        sources = quality_list(link.get("sources"), 12)
                        if not sources:
                            raise ApiError()
                        seen = set()
                        for source in sources:
                            object_fields(source, ("sectionId", "sectionHash", "blockIds"))
                            composition_reference(source["sectionId"])
                            quality_hash(source["sectionHash"])
                            refs = quality_list(source["blockIds"], 60)
                            for ref in refs:
                                composition_reference(ref)
                            if len(set(refs)) != len(refs) or source["sectionId"] in seen:
                                raise ApiError()
                            seen.add(source["sectionId"])
                        if sources[0]["sectionId"] != link["sectionId"] or sources[0]["sectionHash"] != link["sectionHash"]:
                            raise ApiError()
                    elif "sources" in link:
                        raise ApiError()
            structured = "blocks" if key == "report" else "objects"
            if structured in item:
                pieces = quality_list(item[structured], 60)
                for piece in pieces:
                    (report_block if key == "report" else slide_object)(piece)
                    if key == "slides" and "sourceSectionId" in piece and x["version"] != 3:
                        raise ApiError()
                    if piece["kind"] in ("chart", "table") and piece["evidenceId"] not in result_ids:
                        raise ApiError()
                unique_quality(pieces)
    validate_report_visuals(x)
    if len(canonical({k: v for k, v in x.items() if k not in PAGE_ART_KEYS}).encode("utf-8")) > MAX_CONTENT_BYTES:
        raise ApiError(413, "payload_too_large", "报告草稿超过 2 MB 上限，请拆分章节后保存。")
    return x


def view(version, full=True):
    result = {"id": version.id, "projectId": version.project_id, "revision": version.revision,
              "title": version.content["title"], "updatedAt": version.created_at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")}
    if full:
        result["content"] = version.content
    return result


COMMENT_WRITE_ROLES = ("owner", "editor", "reviewer", "advisor")
MAX_COMMENT_BODY = 2000
MAX_PROJECT_COMMENTS = 500

_TOP_LEVEL_SCALAR_OR_SETTING_KEYS = (
    "version",
    "title",
    "subtitle",
    "accent",
    "reportFormat",
    "visualStyle",
    "reportFrame",
    "coverImage",
    "frameImage",
    "figurePalette",
)
_UNSAFE_LABEL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}\\/]+")


def _safe_section_label(section_id: str, *by_id_maps: dict) -> str:
    raw = ""
    for mapping in by_id_maps:
        entry = mapping.get(section_id)
        if isinstance(entry, dict) and isinstance(entry.get("title"), str) and entry["title"].strip():
            raw = entry["title"].strip()
            break
    if not raw:
        raw = str(section_id or "").strip()
    cleaned = re.sub(r"\s+", " ", _UNSAFE_LABEL_CHARS_RE.sub(" ", raw)).strip()
    if not cleaned:
        return "目标章节"
    return cleaned[:40]


def _changed_id_set(base_map: dict, target_map: dict, base_order: list[str], target_order: list[str]) -> list[str]:
    changed: list[str] = []
    seen: set[str] = set()
    for item_id in target_order:
        if item_id not in base_map or canonical(target_map[item_id]) != canonical(base_map[item_id]):
            changed.append(item_id)
            seen.add(item_id)
    for item_id in base_order:
        if item_id not in target_map and item_id not in seen:
            changed.append(item_id)
            seen.add(item_id)
    return changed


def _insert_new_item_by_neighbors(merged_ids: list[str], source_order: list[str], new_id_val: str) -> None:
    if new_id_val in merged_ids:
        return
    idx = source_order.index(new_id_val)
    for prev_id in reversed(source_order[:idx]):
        if prev_id in merged_ids:
            merged_ids.insert(merged_ids.index(prev_id) + 1, new_id_val)
            return
    for next_id in source_order[idx + 1:]:
        if next_id in merged_ids:
            merged_ids.insert(merged_ids.index(next_id), new_id_val)
            return
    merged_ids.append(new_id_val)


def _merge_id_list_three_way(
    base_items: list[dict],
    latest_items: list[dict],
    incoming_items: list[dict],
    *,
    conflict_message: str,
    reorder_conflict_message: str | None = None,
) -> tuple[list[dict], list[str]]:
    base_order = [item["id"] for item in base_items]
    latest_order = [item["id"] for item in latest_items]
    incoming_order = [item["id"] for item in incoming_items]

    base_map = {item["id"]: item for item in base_items}
    latest_map = {item["id"]: item for item in latest_items}
    incoming_map = {item["id"]: item for item in incoming_items}

    latest_changed = _changed_id_set(base_map, latest_map, base_order, latest_order)
    incoming_changed = _changed_id_set(base_map, incoming_map, base_order, incoming_order)

    latest_changed_set = set(latest_changed)
    incoming_changed_set = set(incoming_changed)
    if latest_changed_set & incoming_changed_set:
        raise ApiError(409, "revision_conflict", conflict_message)

    common_survivors = [i for i in base_order if i in latest_map and i in incoming_map]
    common_set = set(common_survivors)
    latest_common = [i for i in latest_order if i in common_set]
    incoming_common = [i for i in incoming_order if i in common_set]
    if latest_common != common_survivors and incoming_common != common_survivors and latest_common != incoming_common:
        raise ApiError(409, "revision_conflict", reorder_conflict_message or conflict_message)

    use_incoming_skeleton = incoming_common != common_survivors and latest_common == common_survivors
    if use_incoming_skeleton:
        deleted_by_other = {i for i in base_order if i not in latest_map}
        merged_ids = [i for i in incoming_order if i not in deleted_by_other]
        for added_id in latest_order:
            if added_id not in base_map and added_id not in merged_ids:
                _insert_new_item_by_neighbors(merged_ids, latest_order, added_id)
    else:
        deleted_by_other = {i for i in base_order if i not in incoming_map}
        merged_ids = [i for i in latest_order if i not in deleted_by_other]
        for added_id in incoming_order:
            if added_id not in base_map and added_id not in merged_ids:
                _insert_new_item_by_neighbors(merged_ids, incoming_order, added_id)

    merged_items: list[dict] = []
    for item_id in merged_ids:
        if item_id in incoming_changed_set and item_id in incoming_map:
            merged_items.append(copy.deepcopy(incoming_map[item_id]))
        else:
            merged_items.append(copy.deepcopy(latest_map[item_id]))

    combined_touched = latest_changed_set | incoming_changed_set
    merged_id_set = set(merged_ids)
    ordered_touched = [i for i in merged_ids if i in combined_touched]
    for deleted_id in base_order:
        if deleted_id in combined_touched and deleted_id not in merged_id_set and deleted_id not in ordered_touched:
            ordered_touched.append(deleted_id)
    return merged_items, ordered_touched


def _merge_dict_three_way(base_dict: dict, latest_dict: dict, incoming_dict: dict, *, conflict_message: str) -> dict:
    all_keys = list(dict.fromkeys([*base_dict.keys(), *latest_dict.keys(), *incoming_dict.keys()]))
    merged: dict = {}
    for key in all_keys:
        b_has, l_has, i_has = (key in base_dict), (key in latest_dict), (key in incoming_dict)
        l_changed = (l_has != b_has) or (l_has and canonical(latest_dict[key]) != canonical(base_dict[key]))
        i_changed = (i_has != b_has) or (i_has and canonical(incoming_dict[key]) != canonical(base_dict[key]))
        if l_changed and i_changed:
            if l_has != i_has or (l_has and canonical(latest_dict[key]) != canonical(incoming_dict[key])):
                raise ApiError(409, "revision_conflict", conflict_message)
            if l_has:
                merged[key] = copy.deepcopy(latest_dict[key])
        elif i_changed:
            if i_has:
                merged[key] = copy.deepcopy(incoming_dict[key])
        else:
            if l_has:
                merged[key] = copy.deepcopy(latest_dict[key])
    return merged


def merge_report_sections(base_raw: dict, latest_raw: dict, incoming_raw: dict) -> tuple[dict, list[str]]:
    """Three-way section-level CAS merge across `base -> latest` and `base -> incoming`."""
    incoming = report_content(copy.deepcopy(incoming_raw))
    base = copy.deepcopy(base_raw)
    latest = copy.deepcopy(latest_raw)

    base_secs = {s["id"]: s for s in base["report"]}
    latest_secs = {s["id"]: s for s in latest["report"]}
    incoming_secs = {s["id"]: s for s in incoming["report"]}

    base_order = [s["id"] for s in base["report"]]
    latest_order = [s["id"] for s in latest["report"]]
    incoming_order = [s["id"] for s in incoming["report"]]

    latest_sec_changed = _changed_id_set(base_secs, latest_secs, base_order, latest_order)
    incoming_sec_changed = _changed_id_set(base_secs, incoming_secs, base_order, incoming_order)
    overlapping_secs = [sid for sid in incoming_sec_changed if sid in set(latest_sec_changed)]
    if overlapping_secs:
        label = _safe_section_label(overlapping_secs[0], incoming_secs, latest_secs, base_secs)
        raise ApiError(
            409,
            "revision_conflict",
            f"章节合并冲突：章节“{label}”已被其他协作者同步修改，请先同步最新草稿核对后再提交。",
        )

    merged_sections, merged_section_ids = _merge_id_list_three_way(
        base["report"],
        latest["report"],
        incoming["report"],
        conflict_message="章节合并冲突：同一章节已被其他协作者同步修改，请先同步最新草稿核对后再提交。",
        reorder_conflict_message="章节合并冲突：报告章节顺序已被双方同时调整，请先同步最新草稿核对后再提交。",
    )
    if not 1 <= len(merged_sections) <= MAX_SECTIONS:
        raise ApiError(409, "revision_conflict", "章节合并冲突：合并后正文不能为空且不能超出章节上限，请先同步最新草稿核对。")

    merged: dict = {}
    for key in _TOP_LEVEL_SCALAR_OR_SETTING_KEYS:
        b_has, l_has, i_has = (key in base), (key in latest), (key in incoming)
        l_changed = (l_has != b_has) or (l_has and canonical(latest[key]) != canonical(base[key]))
        i_changed = (i_has != b_has) or (i_has and canonical(incoming[key]) != canonical(base[key]))
        if l_changed and i_changed:
            if l_has != i_has or (l_has and canonical(latest[key]) != canonical(incoming[key])):
                raise ApiError(409, "revision_conflict", "报告顶层标题或版式设置已被双方同时修改，请先同步最新草稿核对后再提交。")
            if l_has:
                merged[key] = copy.deepcopy(latest[key])
        elif i_changed:
            if i_has:
                merged[key] = copy.deepcopy(incoming[key])
        else:
            if l_has:
                merged[key] = copy.deepcopy(latest[key])

    merged["report"] = merged_sections

    merged_slides, _ = _merge_id_list_three_way(
        base["slides"],
        latest["slides"],
        incoming["slides"],
        conflict_message="演示文稿合并冲突：同一页幻灯片已被其他协作者同步修改，请先同步最新草稿核对后再提交。",
    )
    if not 1 <= len(merged_slides) <= MAX_SLIDES:
        raise ApiError(409, "revision_conflict", "演示文稿合并冲突：合并后幻灯片数量超出允许范围，请先同步最新草稿核对。")
    merged["slides"] = merged_slides

    for list_key, conflict_msg in (
        ("references", "参考文献合并冲突：同一文献条目已被其他协作者同步修改，请先同步最新草稿核对后再提交。"),
        ("figures", "图表合并冲突：同一图表条目已被其他协作者同步修改，请先同步最新草稿核对后再提交。"),
    ):
        b_has, l_has, i_has = (list_key in base), (list_key in latest), (list_key in incoming)
        if not b_has and not l_has and not i_has:
            continue
        if (not l_has and b_has and i_has and canonical(incoming[list_key]) == canonical(base[list_key])) or (
            not i_has and b_has and l_has and canonical(latest[list_key]) == canonical(base[list_key])
        ):
            continue
        merged_list, _ = _merge_id_list_three_way(
            base.get(list_key, []),
            latest.get(list_key, []),
            incoming.get(list_key, []),
            conflict_message=conflict_msg,
        )
        if merged_list or (l_has and i_has) or (i_has and not b_has) or (l_has and not b_has):
            merged[list_key] = merged_list

    if "quality" in base or "quality" in latest or "quality" in incoming:
        b_q = base.get("quality")
        l_q = latest.get("quality")
        i_q = incoming.get("quality")
        l_removed = b_q is not None and l_q is None
        i_removed = b_q is not None and i_q is None
        if (l_removed and i_q is not None and canonical(i_q) != canonical(b_q)) or (
            i_removed and l_q is not None and canonical(l_q) != canonical(b_q)
        ):
            raise ApiError(409, "revision_conflict", "统计证据合并冲突：证据库在并发版本中已被变更，请先同步最新草稿核对。")
        if not l_removed and not i_removed and (l_q is not None or i_q is not None):
            merged_results, _ = _merge_id_list_three_way(
                (b_q or {}).get("results", []),
                (l_q or {}).get("results", []),
                (i_q or {}).get("results", []),
                conflict_message="统计证据合并冲突：同一统计结果快照已被双方同时修改，请先同步最新草稿核对后再提交。",
            )
            merged_findings, _ = _merge_id_list_three_way(
                (b_q or {}).get("findings", []),
                (l_q or {}).get("findings", []),
                (i_q or {}).get("findings", []),
                conflict_message="统计证据合并冲突：同一研究发现条目已被双方同时修改，请先同步最新草稿核对后再提交。",
            )
            merged["quality"] = {"version": 1, "results": merged_results, "findings": merged_findings}

    if "illustrations" in base or "illustrations" in latest or "illustrations" in incoming:
        b_has, l_has, i_has = ("illustrations" in base), ("illustrations" in latest), ("illustrations" in incoming)
        if not (
            (not l_has and b_has and i_has and canonical(incoming["illustrations"]) == canonical(base["illustrations"]))
            or (not i_has and b_has and l_has and canonical(latest["illustrations"]) == canonical(base["illustrations"]))
        ):
            merged_illus = _merge_dict_three_way(
                base.get("illustrations", {}),
                latest.get("illustrations", {}),
                incoming.get("illustrations", {}),
                conflict_message="章节插图合并冲突：同一插图槽位已被双方同时修改，请先同步最新草稿核对后再提交。",
            )
            if merged_illus or (l_has and i_has) or (i_has and not b_has) or (l_has and not b_has):
                merged["illustrations"] = merged_illus

    if "latex" in base or "latex" in latest or "latex" in incoming:
        b_has, l_has, i_has = ("latex" in base), ("latex" in latest), ("latex" in incoming)
        l_ch = (l_has != b_has) or (l_has and canonical(latest["latex"]) != canonical(base["latex"]))
        i_ch = (i_has != b_has) or (i_has and canonical(incoming["latex"]) != canonical(base["latex"]))
        if l_ch and i_ch:
            if l_has != i_has or (l_has and canonical(latest["latex"]) != canonical(incoming["latex"])):
                raise ApiError(409, "revision_conflict", "排版源码合并冲突：排版内容已被双方同时修改，请先同步最新草稿核对后再提交。")
            if l_has:
                merged["latex"] = copy.deepcopy(latest["latex"])
        elif i_ch:
            if i_has:
                merged["latex"] = copy.deepcopy(incoming["latex"])
        elif l_has:
            merged["latex"] = copy.deepcopy(latest["latex"])

    try:
        validated = report_content(merged)
    except ApiError as exc:
        if exc.status == 413:
            raise
        raise ApiError(
            409,
            "revision_conflict",
            "章节合并冲突：跨章节关联的证据、图表或版式约束在并发版本中不兼容，请先同步最新草稿核对后再提交。",
        ) from None
    return validated, merged_section_ids


def comment_section_id(value) -> str:
    return composition_reference(value, single_line=True)


def comment_body(value) -> str:
    nonblank(value, MAX_COMMENT_BODY)
    if "\x7f" in value:
        raise ApiError()
    return value


def comment_input(data: dict) -> tuple[str, str]:
    return comment_section_id(data["sectionId"]), comment_body(data["body"])


def comment_view(comment, *, author_email: str = "", author_role: str = "") -> dict:
    created = comment.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return {
        "id": comment.id,
        "projectId": comment.project_id,
        "userId": comment.user_id,
        "sectionId": comment.section_id,
        "body": comment.body,
        "resolved": bool(comment.resolved),
        "authorEmail": author_email,
        "role": author_role,
        "authorRole": author_role,
        "createdAt": created.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
