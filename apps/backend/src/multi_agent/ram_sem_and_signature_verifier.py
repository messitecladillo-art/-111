"""Academic McArdle-McDonald RAM-SEM SVG, Yearbook Sampling-Frame Coherence, Stata/lavaan & Signature-Model Verifier.

Pure-stdlib module under `multi_agent` (zero cross-role or third-party runtime imports, compliant
with `tests/test_architecture.py`) providing five deterministic academic quality gates for Wave 47:

1. `verify_ram_sem_svg(svg_text)`:
   - Parses SVG XML safely (blocking XML entity expansion, `<script>`, `<foreignObject>`, and raster `<image>`);
   - Audits McArdle-McDonald Reticular Action Model (RAM) psychometric diagram primitives:
     latent construct `<ellipse>` nodes, right-angle manifest indicator `<rect>` nodes (`rx == 0`),
     independent measurement-error / structural-disturbance `<circle>` nodes, bidirectional curved
     exogenous covariance arcs, and goodness-of-fit footer strip (`χ²/df`, `RMSEA`, `CFI`, `TLI`, `SRMR`);
   - Audits every `<text>` / `<tspan>` label against half-truncated disyllabic Chinese compounds
     (such as `慢病适`, `助餐协`, `无障`, `养老服`, or ellipsis `…`) and forbidden brackets;
   - Enforces the Endogenous High-R² Visual Paradox Gate: any endogenous construct reporting
     `R² >= 0.15` MUST receive at least one solid, statistically significant incoming structural path.
2. `verify_sampling_frame_population_coherence(topic, strata_rows)`:
   - Blocks target-population vs. sampling-venue / age-bracket mismatches (e.g., elderly meal-service
     topics sampling youth apartments or university dorms; campus student topics sampling nursing homes);
   - Blocks cross-city administrative district contamination (e.g., Hangzhou topic pasting Wuhan or
     Suzhou districts as local street strata);
   - Verifies PPS / stratified population sizes, positive sample allocations, weight sum `~100%`,
     and optional total sample size reconciliation.
3. `verify_stata_sem_do_script(script_text)` & `verify_r_lavaan_sem_script(script_text)`:
   - Verifies syntactic delimiter balance, absence of unresolved template tokens (`NaN` / `undefined`),
     complete measurement & structural path operators, `estat gof, stats(all)` in Stata 17/18 `.do`,
     and `lavaan::sem` + `semPlot::semPaths(..., style = "ram")` in R.
4. `verify_domain_signature_model(kind, payload)` & per-model verifiers:
   - Reconciles Van Westendorp PSM (`PMC <= min(OPP, IPP) <= max(OPP, IPP) <= PME`), public canteen
     subsidy break-even (`Q_BEP == fixed_cost / unit_contribution`), orthogonal DCE/Conjoint WTP
     (`sum(importance) == 100%`, `beta_price < 0`, `WTP = -beta / beta_price`), Two-Part Hurdle spend,
     Shapley-R² derived IPA (efficiency axiom & zero #1-driver overkill paradox), and QFD House of Quality.
"""

from __future__ import annotations

import math
import re
from typing import Any
import xml.etree.ElementTree as ET

RAM_SEM_VERIFIER_SCHEMA: str = "RamSemSvgAudit/v1"
SAMPLING_COHERENCE_SCHEMA: str = "SamplingFrameCoherenceAudit/v1"
STATA_SEM_DO_AUDIT_SCHEMA: str = "StataSemDoAudit/v1"
R_LAVAAN_AUDIT_SCHEMA: str = "RLavaanSemAudit/v1"
SIGNATURE_MODEL_AUDIT_SCHEMA: str = "DomainSignatureModelAudit/v1"

# --- RAM-SEM SVG Audit Error Codes ---
ERROR_INVALID_SVG_XML: str = "INVALID_OR_UNSAFE_SVG_MARKUP"
ERROR_FORBIDDEN_SVG_SCRIPT_OR_RASTER: str = "FORBIDDEN_SCRIPT_OR_RASTER_IN_SVG"
ERROR_MISSING_LATENT_ELLIPSES: str = "MISSING_RAM_LATENT_ELLIPSES"
ERROR_MISSING_MANIFEST_RECTS: str = "MISSING_RAM_MANIFEST_RECTANGLES"
ERROR_ROUNDED_FLOWCHART_MANIFEST_RECT: str = "ROUNDED_FLOWCHART_MANIFEST_BOX"
ERROR_MISSING_ERROR_CIRCLES: str = "MISSING_RAM_ERROR_DISTURBANCE_CIRCLES"
ERROR_MISSING_COVARIANCE_ARC: str = "MISSING_EXOGENOUS_COVARIANCE_ARC"
ERROR_MISSING_GOF_FOOTER: str = "MISSING_GOODNESS_OF_FIT_FOOTER"
ERROR_TRUNCATED_CHINESE_LABEL: str = "HALF_TRUNCATED_CHINESE_COMPOUND_LABEL"
ERROR_ENDOGENOUS_R2_VISUAL_PARADOX: str = "ENDOGENOUS_HIGH_R2_WITHOUT_SIGNIFICANT_INCOMING_PATH"

# --- Sampling Frame Coherence Error Codes ---
ERROR_EMPTY_SAMPLING_FRAME: str = "EMPTY_OR_MALFORMED_SAMPLING_STRATA"
ERROR_POPULATION_VENUE_MISMATCH: str = "TARGET_POPULATION_VENUE_MISMATCH"
ERROR_GEOGRAPHIC_CITY_MISMATCH: str = "CROSS_CITY_ADMINISTRATIVE_STRATA_MISMATCH"
ERROR_NON_POSITIVE_STRATUM_SIZE: str = "NON_POSITIVE_STRATUM_POPULATION_OR_SAMPLE"
ERROR_SAMPLE_SUM_MISMATCH: str = "STRATA_SAMPLE_SUM_MISMATCH"
ERROR_SHARE_SUM_IMBALANCE: str = "STRATA_WEIGHT_SHARE_SUM_IMBALANCE"

# --- Stata / R Reproducibility Script Error Codes ---
ERROR_EMPTY_SCRIPT: str = "EMPTY_REPRODUCIBILITY_SCRIPT"
ERROR_TEMPLATE_INTERPOLATION_LEAK: str = "UNRESOLVED_TEMPLATE_TOKEN_LEAK"
ERROR_UNBALANCED_SYNTAX_DELIMITERS: str = "UNBALANCED_PARENS_QUOTES_OR_BRACES"
ERROR_MISSING_STATA_SEM_COMMAND: str = "MISSING_STATA_SEM_PATH_SPEC"
ERROR_MISSING_STATA_ESTAT_GOF: str = "MISSING_STATA_ESTAT_GOF_ALL"
ERROR_MISSING_LAVAAN_OPERATORS: str = "MISSING_LAVAAN_MODEL_OPERATORS"
ERROR_MISSING_LAVAAN_FIT_CALL: str = "MISSING_LAVAAN_SEM_OR_FITMEASURES"
ERROR_MISSING_SEMPLOT_RAM_STYLE: str = "MISSING_SEMPLOT_RAM_STYLE"
ERROR_MISSING_EXPECTED_VARIABLES: str = "MISSING_EXPECTED_MODEL_VARIABLES"

# --- Signature Model Reconciliation Error Codes ---
ERROR_PSM_ORDERING_VIOLATION: str = "VAN_WESTENDORP_PRICE_ORDER_VIOLATION"
ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH: str = "SUBSIDY_BREAKEVEN_COST_MISMATCH"
ERROR_CONJOINT_WTP_MISMATCH: str = "CONJOINT_IMPORTANCE_OR_WTP_MISMATCH"
ERROR_HURDLE_EXPENDITURE_MISMATCH: str = "TWO_PART_HURDLE_SPEND_MISMATCH"
ERROR_SHAPLEY_IPA_PARADOX: str = "SHAPLEY_IPA_IMPORTANCE_OR_QUADRANT_PARADOX"
ERROR_QFD_MATRIX_MISMATCH: str = "QFD_HOUSE_OF_QUALITY_WEIGHT_MISMATCH"

_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ELLIPSIS_TRUNCATION_RE = re.compile(r"(?:\u2026|\.{2,})\s*$")
_CORRUPTED_PROSE_TOKEN_RE = re.compile(r"(?:不与段|以以)")

# Pairs of `(chopped_prefix, expected_completion_chars)` catching half-cut disyllabic Chinese words
# when `chopped_prefix` appears at the end of a label or immediately before a metric suffix
# (`均值`, `得分`, `指数`, `水平`, `维度`, `占比`, whitespace, or closing punctuation) without its second character.
_DISYLLABIC_TRUNCATION_RULES: tuple[tuple[str, str, str], ...] = (
    ("慢病适", "配", "慢病适配"),
    ("适老适", "配", "适老适配"),
    ("营养适", "配", "营养适配"),
    ("助餐协", "同", "助餐协同"),
    ("供需协", "同", "供需协同"),
    ("医养协", "同", "医养协同"),
    ("人机协", "同", "人机协同"),
    ("多方协", "同", "多方协同"),
    ("无障", "碍", "无障碍"),
    ("行动障", "碍", "行动障碍"),
    ("养老服", "务", "养老服务"),
    ("助餐服", "务", "助餐服务"),
    ("公共服", "务", "公共服务"),
    ("志愿服", "务", "志愿服务"),
    ("适老营", "养", "适老营养"),
    ("膳食营", "养", "膳食营养"),
    ("健康咨", "询", "健康咨询"),
    ("在线问", "诊", "在线问诊"),
    ("信任校", "准", "信任校准"),
    ("风险感", "知", "风险感知"),
    ("隐私保", "护", "隐私保护"),
    ("权益保", "障", "权益保障"),
    ("兜底保", "障", "制度保障"),
    ("履约保", "障", "履约保障"),
    ("专业转", "译", "专业转译"),
    ("文旅转", "化", "文旅转化"),
    ("消费转", "化", "消费转化"),
    ("留量转", "化", "留量转化"),
    ("食品安全溯", "源", "食品安全溯源"),
    ("食材溯", "源", "食材溯源"),
    ("信息溯", "源", "信息溯源"),
    ("配送准", "点", "配送准点"),
    ("送餐准", "点", "送餐准点"),
    ("接驳顺", "畅", "接驳顺畅"),
    ("流程顺", "畅", "流程顺畅"),
    ("规则透", "明", "规则透明"),
    ("计价透", "明", "计价透明"),
    ("补贴核", "销", "补贴核销"),
    ("刷卡核", "销", "刷卡核销"),
    ("消费券核", "销", "消费券核销"),
    ("慢病管", "理", "慢病管理"),
    ("健康管", "理", "健康管理"),
    ("异地消", "费", "异地消费"),
    ("衍生消", "费", "衍生消费"),
    ("采纳边", "界", "采纳边界"),
    ("责任边", "界", "责任边界"),
    ("数字鸿", "沟", "数字鸿沟"),
    ("价格敏", "感", "价格敏感"),
    ("支付意", "愿", "支付意愿"),
    ("重游意", "愿", "重游意愿"),
    ("推荐意", "愿", "推荐意愿"),
    ("持续意", "愿", "持续意愿"),
    ("赛事接", "驳", "赛事接驳"),
    ("延迟退", "房", "延迟退房"),
    ("过夜驻", "留", "过夜驻留"),
    ("电子健康素", "养", "电子健康素养"),
    ("媒介素", "养", "媒介素养"),
)

_METRIC_TAIL_SUFFIX_RE = r"(?:$|[\s:：,，;；/｜|)\]）》]|均值|得分|分值|指数|评分|水平|维度|因子|潜变量)"

_TRANSLATE_RE = re.compile(
    r"translate\(\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:[\s,]+([+-]?(?:\d+\.?\d*|\.\d+)))?\s*\)",
    re.IGNORECASE,
)
_PATH_TOKEN_RE = re.compile(
    r"[MmLlHhVvCcSsQqTtAaZz]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?"
)
_CURVE_COMMAND_RE = re.compile(r"[CcQqSsTtAa]")
_R2_VALUE_RE = re.compile(
    r"R(?:\u00b2|\^2|2)\s*[=≈:：]\s*([0-9]*\.?[0-9]+)",
    re.IGNORECASE,
)
_AVE_CR_RE = re.compile(r"\b(?:AVE|CR)\b", re.IGNORECASE)
_NONSIG_LABEL_RE = re.compile(r"(?:\bn\.?s\.?\b|不显著)", re.IGNORECASE)


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1]
    if ":" in tag:
        return tag.rsplit(":", 1)[-1]
    return tag


def _attr_float(elem: ET.Element, name: str, default: float = 0.0) -> float:
    raw = elem.attrib.get(name)
    if raw is None:
        return default
    cleaned = str(raw).strip().rstrip("px").strip()
    if not cleaned or cleaned.endswith("%"):
        return default
    try:
        val = float(cleaned)
        return val if math.isfinite(val) else default
    except ValueError:
        return default


def _style_map(elem: ET.Element) -> dict[str, str]:
    out: dict[str, str] = {}
    style_str = elem.attrib.get("style") or ""
    for part in style_str.split(";"):
        if ":" in part:
            k, v = part.split(":", 1)
            out[k.strip().lower()] = v.strip()
    return out


def _effective_prop(elem: ET.Element, prop: str, inherited: dict[str, str] | None = None) -> str:
    s_map = _style_map(elem)
    low = prop.lower()
    if low in s_map:
        return s_map[low]
    for k, v in elem.attrib.items():
        if _local_name(k).lower() == low:
            return str(v).strip()
    if inherited and low in inherited:
        return inherited[low]
    return ""


def _is_white_fill(fill_raw: str) -> bool:
    norm = re.sub(r"\s+", "", fill_raw.strip().lower())
    hash_ch = chr(35)
    if norm in ("white", "rgb(255,255,255)", "rgba(255,255,255,1)", "rgba(255,255,255,1.0)"):
        return True
    if norm.startswith(hash_ch):
        hex_part = norm[1:]
        if hex_part in ("fff", "ffffff", "ffffffff"):
            return True
    return False


def _parse_translate(transform_str: str) -> tuple[float, float]:
    tx = 0.0
    ty = 0.0
    for m in _TRANSLATE_RE.finditer(transform_str or ""):
        tx += float(m.group(1))
        if m.group(2) is not None:
            ty += float(m.group(2))
    return tx, ty


def _parse_svg_path_endpoints(d_str: str) -> tuple[tuple[float, float] | None, tuple[float, float] | None, bool]:
    """Extract `(start_xy, end_xy, has_curve_cmd)` from an SVG `d` path string."""
    tokens = _PATH_TOKEN_RE.findall(d_str or "")
    if not tokens:
        return None, None, False
    has_curve = bool(_CURVE_COMMAND_RE.search(d_str or ""))

    idx = 0
    cur_x = 0.0
    cur_y = 0.0
    start_pt: tuple[float, float] | None = None
    last_pt: tuple[float, float] | None = None
    cmd = ""

    def _next_num() -> float | None:
        nonlocal idx
        if idx < len(tokens) and not tokens[idx][0].isalpha():
            val = float(tokens[idx])
            idx += 1
            return val
        return None

    arity_table = {
        "M": 2,
        "L": 2,
        "T": 2,
        "H": 1,
        "V": 1,
        "S": 4,
        "Q": 4,
        "C": 6,
        "A": 7,
    }

    while idx < len(tokens):
        tok = tokens[idx]
        if tok[0].isalpha():
            cmd = tok
            idx += 1
            if cmd in ("Z", "z"):
                if start_pt is not None:
                    cur_x, cur_y = start_pt
                    last_pt = start_pt
                continue
        if not cmd:
            break
        up = cmd.upper()
        is_rel = cmd.islower()
        arity = arity_table.get(up, 0)
        if arity == 0:
            break
        nums: list[float] = []
        for _ in range(arity):
            nv = _next_num()
            if nv is None:
                break
            nums.append(nv)
        if len(nums) < arity:
            break

        if up in ("M", "L", "T"):
            nx = (cur_x + nums[0]) if is_rel else nums[0]
            ny = (cur_y + nums[1]) if is_rel else nums[1]
            cur_x, cur_y = nx, ny
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)
            if cmd == "M":
                cmd = "L"
            elif cmd == "m":
                cmd = "l"
        elif up == "H":
            cur_x = (cur_x + nums[0]) if is_rel else nums[0]
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)
        elif up == "V":
            cur_y = (cur_y + nums[0]) if is_rel else nums[0]
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)
        elif up in ("S", "Q"):
            nx = (cur_x + nums[2]) if is_rel else nums[2]
            ny = (cur_y + nums[3]) if is_rel else nums[3]
            cur_x, cur_y = nx, ny
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)
        elif up == "C":
            nx = (cur_x + nums[4]) if is_rel else nums[4]
            ny = (cur_y + nums[5]) if is_rel else nums[5]
            cur_x, cur_y = nx, ny
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)
        elif up == "A":
            nx = (cur_x + nums[5]) if is_rel else nums[5]
            ny = (cur_y + nums[6]) if is_rel else nums[6]
            cur_x, cur_y = nx, ny
            if start_pt is None:
                start_pt = (cur_x, cur_y)
            last_pt = (cur_x, cur_y)

    return start_pt, last_pt, has_curve


def detect_truncated_chinese_labels(texts: list[str] | tuple[str, ...]) -> list[dict[str, str]]:
    """Detect half-truncated disyllabic Chinese words, trailing ellipses, corrupted stems, or forbidden brackets."""
    findings: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()

    for raw in texts:
        if not isinstance(raw, str):
            continue
        txt = raw.strip()
        if not txt:
            continue

        if _FORBIDDEN_BRACKETS_RE.search(txt):
            key = ("forbidden_bracket", txt)
            if key not in seen:
                seen.add(key)
                findings.append(
                    {
                        "label": txt,
                        "kind": "forbidden_bracket",
                        "expected": "圆括号或中文弯引号",
                        "message": f"图表标签“{txt}”残留禁用方头或直角括号，违反竞赛排版规范。",
                    }
                )

        if _CORRUPTED_PROSE_TOKEN_RE.search(txt):
            key = ("corrupted_token", txt)
            if key not in seen:
                seen.add(key)
                findings.append(
                    {
                        "label": txt,
                        "kind": "corrupted_token",
                        "expected": "完整自然中文词组",
                        "message": f"图表标签“{txt}”包含机械替换错字（如“不与段”或“以以”）。",
                    }
                )

        if _ELLIPSIS_TRUNCATION_RE.search(txt) and re.search(r"[\u4e00-\u9fff]", txt):
            key = ("ellipsis_truncation", txt)
            if key not in seen:
                seen.add(key)
                findings.append(
                    {
                        "label": txt,
                        "kind": "ellipsis_truncation",
                        "expected": "双行完整中文换行展示",
                        "message": f"图表标签“{txt}”使用省略号截断汉字，须改为双行居中换行完整展示。",
                    }
                )

        for chopped, next_chars, full_word in _DISYLLABIC_TRUNCATION_RULES:
            pat = re.compile(
                rf"{re.escape(chopped)}(?![{re.escape(next_chars)}]){_METRIC_TAIL_SUFFIX_RE}"
            )
            if pat.search(txt):
                key = (chopped, txt)
                if key not in seen:
                    seen.add(key)
                    findings.append(
                        {
                            "label": txt,
                            "kind": "half_truncated_compound",
                            "expected": full_word,
                            "message": f"图表标签“{txt}”将双音节词“{full_word}”硬截断为半词“{chopped}”。",
                        }
                    )

    return findings


# ============================================================================
# 1. McArdle-McDonald RAM-SEM Psychometric Vector Diagram Verifier
# ============================================================================


def verify_ram_sem_svg(
    svg_text: str,
    *,
    min_latents: int = 2,
    min_manifests: int = 3,
    min_error_circles: int = 3,
    require_covariance_arc: bool = True,
    require_gof_footer: bool = True,
    r2_paradox_threshold: float = 0.15,
) -> dict[str, Any]:
    """Audit an SVG string against McArdle-McDonald RAM psychometric structural equation standards."""
    if not isinstance(svg_text, str) or not svg_text.strip():
        msg = "结构方程路径图 SVG 内容为空。"
        return {
            "schema": RAM_SEM_VERIFIER_SCHEMA,
            "passed": False,
            "latentEllipseCount": 0,
            "manifestRectCount": 0,
            "roundedFlowchartBoxCount": 0,
            "errorCircleCount": 0,
            "covarianceArcCount": 0,
            "gofFooterComplete": False,
            "aveOrCrReported": False,
            "endogenousR2Nodes": [],
            "truncatedLabels": [],
            "errorCodes": [ERROR_INVALID_SVG_XML],
            "errors": [{"code": ERROR_INVALID_SVG_XML, "message": msg}],
            "summaryText": msg,
        }

    upper_probe = svg_text.upper()
    if "<!ENTITY" in upper_probe or "<!DOCTYPE" in upper_probe:
        msg = "SVG 包含不允许的外部实体或文档类型声明。"
        return {
            "schema": RAM_SEM_VERIFIER_SCHEMA,
            "passed": False,
            "latentEllipseCount": 0,
            "manifestRectCount": 0,
            "roundedFlowchartBoxCount": 0,
            "errorCircleCount": 0,
            "covarianceArcCount": 0,
            "gofFooterComplete": False,
            "aveOrCrReported": False,
            "endogenousR2Nodes": [],
            "truncatedLabels": [],
            "errorCodes": [ERROR_INVALID_SVG_XML],
            "errors": [{"code": ERROR_INVALID_SVG_XML, "message": msg}],
            "summaryText": msg,
        }

    try:
        root = ET.fromstring(svg_text.strip())
    except ET.ParseError as exc:
        msg = f"SVG XML 语法解析失败（{exc}）。"
        return {
            "schema": RAM_SEM_VERIFIER_SCHEMA,
            "passed": False,
            "latentEllipseCount": 0,
            "manifestRectCount": 0,
            "roundedFlowchartBoxCount": 0,
            "errorCircleCount": 0,
            "covarianceArcCount": 0,
            "gofFooterComplete": False,
            "aveOrCrReported": False,
            "endogenousR2Nodes": [],
            "truncatedLabels": [],
            "errorCodes": [ERROR_INVALID_SVG_XML],
            "errors": [{"code": ERROR_INVALID_SVG_XML, "message": msg}],
            "summaryText": msg,
        }

    if _local_name(root.tag).lower() != "svg":
        msg = "根节点不是合法的 <svg> 矢量图元素。"
        return {
            "schema": RAM_SEM_VERIFIER_SCHEMA,
            "passed": False,
            "latentEllipseCount": 0,
            "manifestRectCount": 0,
            "roundedFlowchartBoxCount": 0,
            "errorCircleCount": 0,
            "covarianceArcCount": 0,
            "gofFooterComplete": False,
            "aveOrCrReported": False,
            "endogenousR2Nodes": [],
            "truncatedLabels": [],
            "errorCodes": [ERROR_INVALID_SVG_XML],
            "errors": [{"code": ERROR_INVALID_SVG_XML, "message": msg}],
            "summaryText": msg,
        }

    vb_raw = root.attrib.get("viewBox") or ""
    vb_nums = [float(x) for x in re.findall(r"[+-]?(?:\d+\.?\d*|\.\d+)", vb_raw)]
    canvas_w = vb_nums[2] if len(vb_nums) >= 4 else _attr_float(root, "width", 960.0)
    canvas_h = vb_nums[3] if len(vb_nums) >= 4 else _attr_float(root, "height", 600.0)

    errors: list[dict[str, str]] = []
    latent_ellipses: list[dict[str, Any]] = []
    manifest_rects: list[dict[str, Any]] = []
    rounded_flowchart_boxes: list[dict[str, Any]] = []
    error_circles: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    text_nodes: list[dict[str, Any]] = []
    individual_labels: list[str] = []
    forbidden_elements: list[str] = []

    def _walk(
        elem: ET.Element,
        tx: float,
        ty: float,
        in_defs: bool,
        inherited_props: dict[str, str],
        group_meta: dict[str, str],
    ) -> None:
        ln = _local_name(elem.tag).lower()
        if ln in ("script", "foreignobject", "image"):
            forbidden_elements.append(ln)
            return

        now_in_defs = in_defs or ln in ("defs", "marker", "clippath", "mask", "pattern", "symbol")
        dx, dy = _parse_translate(elem.attrib.get("transform") or "")
        cur_tx = tx + dx
        cur_ty = ty + dy

        cur_props = dict(inherited_props)
        for p_key in ("stroke", "stroke-dasharray", "fill", "marker-start", "marker-end"):
            val = _effective_prop(elem, p_key)
            if val:
                cur_props[p_key] = val

        cur_meta = dict(group_meta)
        for m_key in ("id", "class", "data-role", "data-kind", "data-node-id", "data-source", "data-target", "data-edge-type"):
            if m_key in elem.attrib and elem.attrib[m_key].strip():
                cur_meta[m_key] = elem.attrib[m_key].strip()

        if not now_in_defs:
            role_hint = (
                f"{elem.attrib.get('id', '')} {cur_meta.get('id', '')} "
                f"{elem.attrib.get('data-role', '')} {elem.attrib.get('data-kind', '')} "
                f"{elem.attrib.get('class', '')} {cur_meta.get('data-role', '')} {cur_meta.get('class', '')}"
            ).lower()

            if ln == "ellipse":
                rx = _attr_float(elem, "rx", 0.0)
                ry = _attr_float(elem, "ry", 0.0)
                cx = _attr_float(elem, "cx", 0.0) + cur_tx
                cy = _attr_float(elem, "cy", 0.0) + cur_ty
                if "ram-error" in role_hint or "ram-disturbance" in role_hint or "error" in role_hint or "disturbance" in role_hint or (
                    "ram-latent" not in role_hint and 0 < rx <= 17.5 and 0 < ry <= 17.5 and abs(rx - ry) <= 2.0
                ):
                    error_circles.append({"cx": cx, "cy": cy, "r": max(rx, ry), "id": elem.attrib.get("id") or cur_meta.get("data-node-id", "")})
                elif rx >= 18.0 and ry >= 12.0 or "ram-latent" in role_hint:
                    node_id = elem.attrib.get("data-node-id") or elem.attrib.get("id") or cur_meta.get("data-node-id") or f"latent_{len(latent_ellipses) + 1}"
                    latent_ellipses.append({"id": node_id, "cx": cx, "cy": cy, "rx": rx, "ry": ry})

            elif ln == "circle":
                r = _attr_float(elem, "r", 0.0)
                cx = _attr_float(elem, "cx", 0.0) + cur_tx
                cy = _attr_float(elem, "cy", 0.0) + cur_ty
                if 2.5 <= r <= 32.0 or "error" in role_hint or "disturbance" in role_hint or "residual" in role_hint:
                    error_circles.append({"cx": cx, "cy": cy, "r": r, "id": elem.attrib.get("id") or ""})

            elif ln == "rect":
                w = _attr_float(elem, "width", 0.0)
                h = _attr_float(elem, "height", 0.0)
                rx = _attr_float(elem, "rx", 0.0)
                ry = _attr_float(elem, "ry", 0.0)
                x = _attr_float(elem, "x", 0.0) + cur_tx
                y = _attr_float(elem, "y", 0.0) + cur_ty
                stroke_v = (cur_props.get("stroke") or "").strip().lower()
                fill_v = (cur_props.get("fill") or "").strip().lower()

                explicit_manifest = any(tok in role_hint for tok in ("ram-manifest", "manifest", "indicator", "observed"))
                is_full_bg = (not explicit_manifest) and w >= canvas_w * 0.72 and h >= canvas_h * 0.72
                is_footer_bar = (not explicit_manifest) and (
                    "ram-fit-bar" in role_hint
                    or (w >= canvas_w * 0.50 and (y >= canvas_h * 0.76 or (h <= 56.0 and w >= canvas_w * 0.60)))
                )
                is_white_label_mask = (not explicit_manifest) and (
                    "mask" in role_hint
                    or "badge" in role_hint
                    or "pill" in role_hint
                    or "capsule" in role_hint
                    or "label-bg" in role_hint
                    or (_is_white_fill(fill_v) and (not stroke_v or stroke_v == "none"))
                )

                if not is_full_bg and not is_footer_bar and not is_white_label_mask:
                    has_visible_stroke = bool(stroke_v and stroke_v != "none")
                    is_indicator_sized = 18.0 <= w <= 280.0 and 12.0 <= h <= 120.0
                    if explicit_manifest or (has_visible_stroke and is_indicator_sized):
                        corner_r = max(rx, ry)
                        if corner_r <= 1.5:
                            manifest_rects.append({"x": x, "y": y, "w": w, "h": h, "rx": corner_r})
                        elif corner_r >= 5.0:
                            rounded_flowchart_boxes.append({"x": x, "y": y, "w": w, "h": h, "rx": corner_r})

            elif ln == "line":
                x1 = _attr_float(elem, "x1", 0.0) + cur_tx
                y1 = _attr_float(elem, "y1", 0.0) + cur_ty
                x2 = _attr_float(elem, "x2", 0.0) + cur_tx
                y2 = _attr_float(elem, "y2", 0.0) + cur_ty
                dash = (cur_props.get("stroke-dasharray") or "").strip().lower()
                is_dashed = bool(dash and dash not in ("none", "0")) or "dashed" in role_hint or "nonsig" in role_hint
                edges.append(
                    {
                        "kind": "line",
                        "start": (x1, y1),
                        "end": (x2, y2),
                        "hasCurve": False,
                        "dashed": is_dashed,
                        "markerStart": bool(cur_props.get("marker-start") and cur_props.get("marker-start") != "none"),
                        "markerEnd": bool(cur_props.get("marker-end") and cur_props.get("marker-end") != "none"),
                        "roleHint": role_hint,
                        "dataSource": elem.attrib.get("data-source") or cur_meta.get("data-source", ""),
                        "dataTarget": elem.attrib.get("data-target") or cur_meta.get("data-target", ""),
                        "edgeType": (elem.attrib.get("data-edge-type") or cur_meta.get("data-edge-type") or "").lower(),
                    }
                )

            elif ln == "path":
                d_attr = elem.attrib.get("d") or ""
                st_pt, end_pt, has_curve = _parse_svg_path_endpoints(d_attr)
                if st_pt is not None and end_pt is not None:
                    s_abs = (st_pt[0] + cur_tx, st_pt[1] + cur_ty)
                    e_abs = (end_pt[0] + cur_tx, end_pt[1] + cur_ty)
                    dash = (cur_props.get("stroke-dasharray") or "").strip().lower()
                    is_dashed = bool(dash and dash not in ("none", "0")) or "dashed" in role_hint or "nonsig" in role_hint
                    edges.append(
                        {
                            "kind": "path",
                            "start": s_abs,
                            "end": e_abs,
                            "hasCurve": has_curve,
                            "dashed": is_dashed,
                            "markerStart": bool(cur_props.get("marker-start") and cur_props.get("marker-start") != "none"),
                            "markerEnd": bool(cur_props.get("marker-end") and cur_props.get("marker-end") != "none"),
                            "roleHint": role_hint,
                            "dataSource": elem.attrib.get("data-source") or cur_meta.get("data-source", ""),
                            "dataTarget": elem.attrib.get("data-target") or cur_meta.get("data-target", ""),
                            "edgeType": (elem.attrib.get("data-edge-type") or cur_meta.get("data-edge-type") or "").lower(),
                        }
                    )

            elif ln == "text":
                tx_pos = _attr_float(elem, "x", 0.0) + cur_tx
                ty_pos = _attr_float(elem, "y", 0.0) + cur_ty
                tspan_parts: list[str] = []
                if elem.text and elem.text.strip():
                    tspan_parts.append(elem.text.strip())
                    individual_labels.append(elem.text.strip())
                for sub in elem:
                    if _local_name(sub.tag).lower() == "tspan":
                        if sub.text and sub.text.strip():
                            tspan_parts.append(sub.text.strip())
                            individual_labels.append(sub.text.strip())
                    if sub.tail and sub.tail.strip():
                        tspan_parts.append(sub.tail.strip())
                joined_text = "".join(tspan_parts).strip()
                if joined_text:
                    text_nodes.append(
                        {
                            "text": joined_text,
                            "x": tx_pos,
                            "y": ty_pos,
                            "nodeId": elem.attrib.get("data-node-id") or cur_meta.get("data-node-id", ""),
                            "targetId": elem.attrib.get("data-target") or cur_meta.get("data-target", ""),
                        }
                    )
                    individual_labels.append(joined_text)
                return

        for child in elem:
            _walk(child, cur_tx, cur_ty, now_in_defs, cur_props, cur_meta)

    _walk(root, 0.0, 0.0, False, {}, {})

    if forbidden_elements:
        errors.append(
            {
                "code": ERROR_FORBIDDEN_SVG_SCRIPT_OR_RASTER,
                "message": f"SVG 检出非纯矢量或可执行标签（{', '.join(sorted(set(forbidden_elements)))}）。",
            }
        )

    if len(latent_ellipses) < min_latents:
        errors.append(
            {
                "code": ERROR_MISSING_LATENT_ELLIPSES,
                "message": f"RAM 结构方程图须使用标准椭圆 <ellipse> 绘制潜变量（当前检出 {len(latent_ellipses)} 个，至少需 {min_latents} 个）。",
            }
        )

    if len(manifest_rects) < min_manifests:
        if rounded_flowchart_boxes:
            errors.append(
                {
                    "code": ERROR_ROUNDED_FLOWCHART_MANIFEST_RECT,
                    "message": (
                        f"观测指标框仍在使用圆角流程图卡片（检出 {len(rounded_flowchart_boxes)} 个圆角矩形），"
                        "违反 McArdle-McDonald RAM 直角矩形（rx=0）图元规范。"
                    ),
                }
            )
        errors.append(
            {
                "code": ERROR_MISSING_MANIFEST_RECTS,
                "message": f"RAM 结构方程图须在外侧绘制标准直角矩形 <rect rx='0'> 表示观测指标（当前检出 {len(manifest_rects)} 个，至少需 {min_manifests} 个）。",
            }
        )

    if len(error_circles) < min_error_circles:
        errors.append(
            {
                "code": ERROR_MISSING_ERROR_CIRCLES,
                "message": f"RAM 结构方程图缺失测量误差与内生结构扰动独立圆圈 <circle>（当前检出 {len(error_circles)} 个，至少需 {min_error_circles} 个）。",
            }
        )

    def _point_near_ellipse(pt: tuple[float, float], ell: dict[str, Any], pad: float = 34.0) -> bool:
        dx = pt[0] - ell["cx"]
        dy = pt[1] - ell["cy"]
        rx = max(12.0, ell["rx"] + pad)
        ry = max(12.0, ell["ry"] + pad)
        return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1.0

    covariance_arcs: list[dict[str, Any]] = []
    for ed in edges:
        is_explicit_cov = "cov" in ed["roleHint"] or ed["edgeType"] in ("covariance", "cov", "bidirectional")
        is_dual_marker_curve = ed["hasCurve"] and ed["markerStart"] and ed["markerEnd"]
        connects_two_latents_curved = False
        if ed["hasCurve"] and len(latent_ellipses) >= 2:
            src_ells = [e for e in latent_ellipses if _point_near_ellipse(ed["start"], e, pad=36.0)]
            dst_ells = [e for e in latent_ellipses if _point_near_ellipse(ed["end"], e, pad=36.0)]
            if src_ells and dst_ells and any(s["id"] != d["id"] for s in src_ells for d in dst_ells):
                # Exogenous covariance arcs typically curve along the left rim (small horizontal delta relative to canvas)
                if abs(ed["start"][0] - ed["end"][0]) <= 80.0 and abs(ed["start"][1] - ed["end"][1]) >= 24.0:
                    connects_two_latents_curved = True
        if is_explicit_cov or is_dual_marker_curve or connects_two_latents_curved:
            covariance_arcs.append(ed)

    if require_covariance_arc and len(covariance_arcs) == 0:
        errors.append(
            {
                "code": ERROR_MISSING_COVARIANCE_ARC,
                "message": "RAM 结构方程图缺失外生潜变量间双向协方差曲率弧线箭头。",
            }
        )

    full_text_blob = " ".join(t["text"] for t in text_nodes)
    has_chisq_df = bool(
        re.search(r"(?:χ\u00b2|χ2|chi2|chisq|cmin|\u03c7\^2)\s*/\s*df", full_text_blob, re.IGNORECASE)
    )
    has_rmsea = bool(re.search(r"\bRMSEA\b", full_text_blob, re.IGNORECASE))
    has_cfi = bool(re.search(r"\bCFI\b", full_text_blob, re.IGNORECASE))
    has_tli = bool(re.search(r"\b(?:TLI|NNFI)\b", full_text_blob, re.IGNORECASE))
    has_srmr = bool(re.search(r"\bSRMR\b", full_text_blob, re.IGNORECASE))
    gof_complete = has_chisq_df and has_rmsea and has_cfi and has_tli and has_srmr
    ave_or_cr_present = bool(_AVE_CR_RE.search(full_text_blob))

    if require_gof_footer and not gof_complete:
        errors.append(
            {
                "code": ERROR_MISSING_GOF_FOOTER,
                "message": "图底拟合优度指标栏不完整，须同时报告 χ²/df、RMSEA、CFI、TLI 与 SRMR。",
            }
        )

    truncated_hits = detect_truncated_chinese_labels(individual_labels)
    if truncated_hits:
        errors.append(
            {
                "code": ERROR_TRUNCATED_CHINESE_LABEL,
                "message": truncated_hits[0]["message"],
            }
        )

    # Endogenous R² >= 0.15 Visual Paradox Audit
    endogenous_r2_nodes: list[dict[str, Any]] = []
    for t_node in text_nodes:
        for m_r2 in _R2_VALUE_RE.finditer(t_node["text"]):
            r2_val = float(m_r2.group(1))
            matched_ell: dict[str, Any] | None = None
            if t_node["nodeId"]:
                matched_ell = next((e for e in latent_ellipses if e["id"] == t_node["nodeId"]), None)
            if matched_ell is None and latent_ellipses:
                matched_ell = min(
                    latent_ellipses,
                    key=lambda e: math.hypot(t_node["x"] - e["cx"], t_node["y"] - e["cy"]),
                )

            solid_incoming = 0
            dashed_incoming = 0
            if matched_ell is not None:
                for ed in edges:
                    if ed in covariance_arcs:
                        continue
                    if ed["edgeType"] in ("measurement", "loading", "error", "disturbance", "covariance"):
                        continue
                    explicit_to_ell = bool(ed["dataTarget"] and ed["dataTarget"] == matched_ell["id"])
                    explicit_from_latent = bool(
                        ed["dataSource"] and any(e["id"] == ed["dataSource"] and e["id"] != matched_ell["id"] for e in latent_ellipses)
                    )
                    geom_to_ell = _point_near_ellipse(ed["end"], matched_ell, pad=38.0)
                    geom_from_other_latent = any(
                        e["id"] != matched_ell["id"] and _point_near_ellipse(ed["start"], e, pad=38.0)
                        for e in latent_ellipses
                    )
                    if (explicit_to_ell and (explicit_from_latent or not ed["dataSource"])) or (geom_to_ell and geom_from_other_latent):
                        # Check if a nearby edge label explicitly marks this path as non-significant
                        mid_x = 0.5 * (ed["start"][0] + ed["end"][0])
                        mid_y = 0.5 * (ed["start"][1] + ed["end"][1])
                        near_ns = any(
                            _NONSIG_LABEL_RE.search(tn["text"]) and math.hypot(tn["x"] - mid_x, tn["y"] - mid_y) <= 42.0
                            for tn in text_nodes
                        )
                        if ed["dashed"] or near_ns:
                            dashed_incoming += 1
                        else:
                            solid_incoming += 1

            endogenous_r2_nodes.append(
                {
                    "latentId": matched_ell["id"] if matched_ell else "unknown",
                    "r2": r2_val,
                    "solidIncomingPaths": solid_incoming,
                    "dashedIncomingPaths": dashed_incoming,
                    "paradoxTriggered": r2_val >= r2_paradox_threshold and solid_incoming == 0,
                }
            )

    paradox_nodes = [n for n in endogenous_r2_nodes if n["paradoxTriggered"]]
    if paradox_nodes:
        bad_r2 = paradox_nodes[0]
        errors.append(
            {
                "code": ERROR_ENDOGENOUS_R2_VISUAL_PARADOX,
                "message": (
                    f"内生潜变量（{bad_r2['latentId']}）标注决定系数 R² = {bad_r2['r2']:.3f}（>= {r2_paradox_threshold:.2f}），"
                    "但图中没有任何显著实线结构入边，存在“高解释力却无显著驱动路径”的视觉悖论（请补全直接效应路径）。"
                ),
            }
        )

    error_codes = [e["code"] for e in errors]
    passed = len(errors) == 0
    summary_text = (
        f"RAM 结构方程图元核验通过：潜变量椭圆 {len(latent_ellipses)} 个、直角观测矩形 {len(manifest_rects)} 个、"
        f"误差扰动圆 {len(error_circles)} 个、外生协方差弧 {len(covariance_arcs)} 条，拟合优度与显著路径闭合。"
        if passed
        else "；".join(e["message"] for e in errors)
    )

    return {
        "schema": RAM_SEM_VERIFIER_SCHEMA,
        "passed": passed,
        "latentEllipseCount": len(latent_ellipses),
        "manifestRectCount": len(manifest_rects),
        "roundedFlowchartBoxCount": len(rounded_flowchart_boxes),
        "errorCircleCount": len(error_circles),
        "covarianceArcCount": len(covariance_arcs),
        "gofFooterComplete": gof_complete,
        "aveOrCrReported": ave_or_cr_present,
        "endogenousR2Nodes": endogenous_r2_nodes,
        "truncatedLabels": truncated_hits,
        "errorCodes": error_codes,
        "errors": errors,
        "summaryText": summary_text,
    }


# ============================================================================
# 2. Statistical Yearbook Sampling-Frame & Population Coherence Verifier
# ============================================================================

_ELDERLY_TOPIC_RE = re.compile(r"(?:老年|助餐|养老|长者|银发|高龄|适老|老龄|退休老人)")
_ELDERLY_FORBIDDEN_VENUE_RE = re.compile(
    r"(?:青年公寓|单身白领公寓|白领人才公寓|大学生公寓|大学生宿舍|高校学生宿舍|高校园区|大学城|"
    r"科创园青年|电竞馆|网咖|酒吧夜店|潮玩盲盒街|母婴月子|少儿培训|幼儿园|中小学课后)"
)
_ELDERLY_FORBIDDEN_AGE_RE = re.compile(r"(?:18\s*[-–~至]\s*2[45]岁|00后在校|本科生群体为主)")

_CAMPUS_STUDENT_TOPIC_RE = re.compile(r"(?:大学生|高校学生|在校生|本科生|硕博研究生|校园餐饮|高校食堂|校园消费)")
_CAMPUS_FORBIDDEN_VENUE_RE = re.compile(
    r"(?:养老院|敬老院|老年养护院|长者日间照料中心|高龄失能照护|退休干部活动中心|社区老年助餐点专属)"
)

_MARATHON_TOURISM_TOPIC_RE = re.compile(r"(?:马拉松|半马|全马|路跑|越野赛|赛事文旅)")
_MARATHON_FORBIDDEN_VENUE_RE = re.compile(r"(?:重度失能护理院|封闭式高三复读营|婴幼儿托育早教园)")

_MEDICAL_AI_TOPIC_RE = re.compile(r"(?:健康咨询|慢病|医疗|问诊|就医|临床|三甲医院)")
_MEDICAL_NON_CAMPUS_FORBIDDEN_RE = re.compile(r"(?:高校社团招新摊位|大学期末自习室|中小学春游营地)")

_CITY_EXCLUSIVE_DISTRICTS: dict[str, tuple[str, ...]] = {
    "杭州": ("上城区", "拱墅区", "西湖区", "滨江区", "萧山区", "余杭区", "临平区", "钱塘区", "富阳区", "临安区"),
    "武汉": ("武昌区", "洪山区", "江岸区", "江汉区", "汉阳区", "硚口区", "青山区", "东西湖区", "江夏区", "黄陂区"),
    "苏州": ("姑苏区", "苏州工业园区", "虎丘区", "吴中区", "相城区", "吴江区", "昆山市", "常熟市", "张家港市", "太仓市"),
    "北京": ("海淀区", "朝阳区", "东城区", "西城区", "丰台区", "石景山区", "通州区", "昌平区", "大兴区"),
    "上海": ("浦东新区", "黄浦区", "徐汇区", "静安区", "长宁区", "普陀区", "虹口区", "杨浦区", "闵行区"),
    "广州": ("天河区", "越秀区", "海珠区", "荔湾区", "番禺区", "黄埔区", "花都区", "南沙区"),
    "深圳": ("南山区", "福田区", "罗湖区", "宝安区", "龙岗区", "龙华区", "坪山区", "光明区"),
    "南京": ("玄武区", "秦淮区", "建邺区", "鼓楼区", "栖霞区", "雨花台区", "江宁区", "浦口区"),
    "成都": ("锦江区", "青羊区", "金牛区", "武侯区", "成华区", "龙泉驿区", "双流区", "郫都区"),
}

_SOURCE_ORIGIN_CONTEXT_RE = re.compile(r"(?:客源|来源地|生源|出发地|异地跑者|外地游客|长三角跑友)")


def _extract_first_number(d: dict[str, Any], keys: tuple[str, ...]) -> float | None:
    for k in keys:
        if k in d and d[k] is not None and not isinstance(d[k], bool):
            raw = d[k]
            if isinstance(raw, (int, float)):
                return float(raw) if math.isfinite(raw) else None
            if isinstance(raw, str):
                cleaned = raw.replace(",", "").replace("%", "").replace("％", "").strip()
                m = re.search(r"[+-]?(?:\d+\.?\d*|\.\d+)", cleaned)
                if m:
                    return float(m.group(0))
    return None


def verify_sampling_frame_population_coherence(
    topic: str,
    strata_rows: dict[str, Any] | list[dict[str, Any]] | list[list[Any]] | tuple[Any, ...],
    *,
    total_sample_target: int | None = None,
) -> dict[str, Any]:
    """Audit sampling-frame strata against target population demographics, venue logic, city geography & PPS math."""
    clean_topic = (topic or "").strip()
    unwrapped_rows: Any = strata_rows
    if isinstance(strata_rows, dict):
        unwrapped_rows = (
            strata_rows.get("strata")
            or strata_rows.get("allocatedStrata")
            or strata_rows.get("rows")
            or strata_rows.get("originFrame")
        )
    if not isinstance(unwrapped_rows, (list, tuple)) or len(unwrapped_rows) == 0:
        msg = "抽样框分层表为空或格式非法，至少须包含 2 个有效抽样层。"
        return {
            "schema": SAMPLING_COHERENCE_SCHEMA,
            "passed": False,
            "topic": clean_topic,
            "stratumCount": 0,
            "totalAllocatedSample": None,
            "totalWeightPct": None,
            "mismatchFindings": [],
            "errorCodes": [ERROR_EMPTY_SAMPLING_FRAME],
            "errors": [{"code": ERROR_EMPTY_SAMPLING_FRAME, "message": msg}],
            "summaryText": msg,
        }

    normalized_rows: list[dict[str, Any]] = []
    for idx, item in enumerate(unwrapped_rows):
        if isinstance(item, dict):
            stratum_name = " ".join(
                str(item.get(k) or "").strip()
                for k in ("stratum", "district", "touchpointName", "zoneLabel", "region", "name", "label", "layer", "area")
                if item.get(k)
            ).strip()
            venue_text = " ".join(
                (
                    "、".join(str(x) for x in item[k])
                    if isinstance(item.get(k), (list, tuple))
                    else str(item.get(k) or "").strip()
                )
                for k in (
                    "venues",
                    "sampledPsuSites",
                    "representativeLocations",
                    "sites",
                    "touchpoints",
                    "samplingPoints",
                    "venue",
                    "urbanTypology",
                    "dwellingContext",
                    "description",
                    "targetGroup",
                    "ageGroup",
                    "frameSource",
                )
                if item.get(k)
            ).strip()
            pop_val = _extract_first_number(
                item,
                (
                    "population",
                    "elderly60PlusPopWan",
                    "adult18PlusPopWan",
                    "totalResidentPopWan",
                    "mosValue",
                    "popWan",
                    "residentPop",
                    "elderlyPopWan",
                    "frameSize",
                    "popSize",
                    "basePopulation",
                ),
            )
            share_val = _extract_first_number(
                item,
                (
                    "mosSharePct",
                    "sharePct",
                    "weightPct",
                    "proportionPct",
                    "ppsSharePct",
                    "officialRunnerSharePct",
                    "touchpointWeightPct",
                    "weight",
                    "share",
                    "proportion",
                ),
            )
            sample_val = _extract_first_number(
                item,
                (
                    "validSampleQuota",
                    "sampleSize",
                    "allocatedN",
                    "plannedN",
                    "validN",
                    "n",
                    "quotaN",
                    "rawCollectedQuota",
                ),
            )
            normalized_rows.append(
                {
                    "index": idx + 1,
                    "stratum": stratum_name or f"第{idx + 1}层",
                    "venueText": venue_text,
                    "combinedText": f"{stratum_name} {venue_text}".strip(),
                    "population": pop_val,
                    "share": share_val,
                    "sampleSize": sample_val,
                }
            )
        elif isinstance(item, (list, tuple)) and len(item) >= 2:
            str_cells = [str(c).strip() for c in item if c is not None]
            normalized_rows.append(
                {
                    "index": idx + 1,
                    "stratum": str_cells[0] if str_cells else f"第{idx + 1}层",
                    "venueText": " ".join(str_cells[1:]),
                    "combinedText": " ".join(str_cells),
                    "population": None,
                    "share": None,
                    "sampleSize": None,
                }
            )

    if len(normalized_rows) < 2:
        msg = "抽样框有效分层不足 2 层，无法支撑多阶段分层或 PPS 抽样设计。"
        return {
            "schema": SAMPLING_COHERENCE_SCHEMA,
            "passed": False,
            "topic": clean_topic,
            "stratumCount": len(normalized_rows),
            "totalAllocatedSample": None,
            "totalWeightPct": None,
            "mismatchFindings": [],
            "errorCodes": [ERROR_EMPTY_SAMPLING_FRAME],
            "errors": [{"code": ERROR_EMPTY_SAMPLING_FRAME, "message": msg}],
            "summaryText": msg,
        }

    errors: list[dict[str, str]] = []
    mismatch_findings: list[dict[str, Any]] = []

    is_elderly = bool(_ELDERLY_TOPIC_RE.search(clean_topic))
    is_campus = bool(_CAMPUS_STUDENT_TOPIC_RE.search(clean_topic))
    is_marathon = bool(_MARATHON_TOURISM_TOPIC_RE.search(clean_topic))
    is_medical_non_campus = bool(_MEDICAL_AI_TOPIC_RE.search(clean_topic)) and not is_campus

    # Identify single-city anchor if topic specifies exactly one city from gazetteer
    matched_cities = [city for city in _CITY_EXCLUSIVE_DISTRICTS if city in clean_topic]
    anchor_city = matched_cities[0] if len(matched_cities) == 1 else None

    for row in normalized_rows:
        probe = row["combinedText"]

        if is_elderly:
            m_v = _ELDERLY_FORBIDDEN_VENUE_RE.search(probe)
            m_a = _ELDERLY_FORBIDDEN_AGE_RE.search(probe)
            hit = m_v.group(0) if m_v else (m_a.group(0) if m_a else None)
            if hit:
                mismatch_findings.append(
                    {
                        "stratumIndex": row["index"],
                        "stratum": row["stratum"],
                        "offendingToken": hit,
                        "reason": "elderly_topic_youth_or_campus_venue_mismatch",
                    }
                )

        if is_campus and not is_elderly:
            m_c = _CAMPUS_FORBIDDEN_VENUE_RE.search(probe)
            if m_c:
                mismatch_findings.append(
                    {
                        "stratumIndex": row["index"],
                        "stratum": row["stratum"],
                        "offendingToken": m_c.group(0),
                        "reason": "campus_topic_nursing_home_mismatch",
                    }
                )

        if is_marathon:
            m_m = _MARATHON_FORBIDDEN_VENUE_RE.search(probe)
            if m_m:
                mismatch_findings.append(
                    {
                        "stratumIndex": row["index"],
                        "stratum": row["stratum"],
                        "offendingToken": m_m.group(0),
                        "reason": "marathon_topic_closed_care_venue_mismatch",
                    }
                )

        if is_medical_non_campus:
            m_med = _MEDICAL_NON_CAMPUS_FORBIDDEN_RE.search(probe)
            if m_med:
                mismatch_findings.append(
                    {
                        "stratumIndex": row["index"],
                        "stratum": row["stratum"],
                        "offendingToken": m_med.group(0),
                        "reason": "adult_medical_topic_campus_only_venue_mismatch",
                    }
                )

        # Cross-city administrative district contamination check on local stratum label
        if anchor_city and not _SOURCE_ORIGIN_CONTEXT_RE.search(row["stratum"]):
            for other_city, dist_list in _CITY_EXCLUSIVE_DISTRICTS.items():
                if other_city == anchor_city:
                    continue
                for dist_name in dist_list:
                    if dist_name in row["stratum"]:
                        errors.append(
                            {
                                "code": ERROR_GEOGRAPHIC_CITY_MISMATCH,
                                "message": (
                                    f"选题锚定城市为“{anchor_city}”，但抽样框第 {row['index']} 层“{row['stratum']}”"
                                    f"混入异地（{other_city}）行政区划“{dist_name}”。"
                                ),
                            }
                        )
                        break

        if row["population"] is not None and row["population"] <= 0:
            errors.append(
                {
                    "code": ERROR_NON_POSITIVE_STRATUM_SIZE,
                    "message": f"抽样框第 {row['index']} 层“{row['stratum']}”总体基数必须大于 0（当前为 {row['population']}）。",
                }
            )
        if row["sampleSize"] is not None and row["sampleSize"] <= 0:
            errors.append(
                {
                    "code": ERROR_NON_POSITIVE_STRATUM_SIZE,
                    "message": f"抽样框第 {row['index']} 层“{row['stratum']}”分配样本量必须大于 0（当前为 {row['sampleSize']}）。",
                }
            )

    if mismatch_findings:
        first = mismatch_findings[0]
        errors.append(
            {
                "code": ERROR_POPULATION_VENUE_MISMATCH,
                "message": (
                    f"目标总体与抽样场所严重错配：选题“{clean_topic}”的第 {first['stratumIndex']} 层（{first['stratum']}）"
                    f"出现不相容抽样点或人群标签“{first['offendingToken']}”。"
                ),
            }
        )

    shares = [r["share"] for r in normalized_rows if r["share"] is not None]
    total_weight_pct: float | None = None
    if len(shares) == len(normalized_rows):
        if any(s < 0 for s in shares):
            errors.append(
                {
                    "code": ERROR_NON_POSITIVE_STRATUM_SIZE,
                    "message": "抽样框存在负数层权重占比。",
                }
            )
        raw_sum = sum(shares)
        # Support both [0, 1] proportion scale and [0, 100] percentage scale
        total_weight_pct = round(raw_sum * 100.0 if raw_sum <= 1.5 else raw_sum, 2)
        if not (97.0 <= total_weight_pct <= 103.0):
            errors.append(
                {
                    "code": ERROR_SHARE_SUM_IMBALANCE,
                    "message": f"各抽样层总体占比或 PPS 权重之和为 {total_weight_pct:.2f}%，偏离 100% 闭合区间。",
                }
            )

    samples = [r["sampleSize"] for r in normalized_rows if r["sampleSize"] is not None]
    total_allocated: int | None = None
    if len(samples) == len(normalized_rows):
        total_allocated = int(round(sum(samples)))
        if total_sample_target is not None and total_allocated != int(total_sample_target):
            errors.append(
                {
                    "code": ERROR_SAMPLE_SUM_MISMATCH,
                    "message": (
                        f"各层分配样本量之和（{total_allocated}）与目标总样本量（{int(total_sample_target)}）不一致。"
                    ),
                }
            )

    # Deduplicate error entries preserving order
    dedup_errors: list[dict[str, str]] = []
    seen_codes_msg: set[tuple[str, str]] = set()
    for err in errors:
        sig = (err["code"], err["message"])
        if sig not in seen_codes_msg:
            seen_codes_msg.add(sig)
            dedup_errors.append(err)

    error_codes = [e["code"] for e in dedup_errors]
    passed = len(dedup_errors) == 0
    summary_text = (
        f"抽样框总体与场所一致性核验通过：共 {len(normalized_rows)} 层，人群、行政区划与样本配额完全闭合。"
        if passed
        else "；".join(e["message"] for e in dedup_errors)
    )

    return {
        "schema": SAMPLING_COHERENCE_SCHEMA,
        "passed": passed,
        "topic": clean_topic,
        "stratumCount": len(normalized_rows),
        "totalAllocatedSample": total_allocated,
        "totalWeightPct": total_weight_pct,
        "mismatchFindings": mismatch_findings,
        "errorCodes": error_codes,
        "errors": dedup_errors,
        "summaryText": summary_text,
    }


# ============================================================================
# 3. Stata 17/18 `.do` & R `lavaan` + `semPlot` Reproducibility Script Verifiers
# ============================================================================

_TEMPLATE_LEAK_RE = re.compile(
    r"(?:\bundefined\b|\bNaN\b|\[object\s+Object\]|\{\{[^}]+\}\}|\$\{[^}]+\})"
)


def _strip_stata_comments_and_check_balance(script: str) -> tuple[str, bool, str]:
    """Strip Stata comments (`*`, `//`, `/* ... */`) and check balanced `()` and `"` quotes."""
    cleaned_chars: list[str] = []
    i = 0
    n = len(script)
    in_str = False
    in_block_comment = False
    at_line_start = True
    paren_depth = 0

    while i < n:
        ch = script[i]
        nxt = script[i + 1] if i + 1 < n else ""

        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            if ch == "\n":
                cleaned_chars.append("\n")
            i += 1
            continue

        if in_str:
            cleaned_chars.append(ch)
            if ch == '"':
                in_str = False
            elif ch == "\n":
                # Unclosed double quote on single physical line in Stata
                return "", False, "Stata 脚本存在跨行未闭合的双引号字符串。"
            i += 1
            continue

        if ch == "\n":
            cleaned_chars.append("\n")
            at_line_start = True
            i += 1
            continue

        if at_line_start and ch in (" ", "\t"):
            cleaned_chars.append(ch)
            i += 1
            continue

        if at_line_start and ch == "*":
            while i < n and script[i] != "\n":
                i += 1
            continue

        at_line_start = False

        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue

        if ch == "/" and nxt == "/":
            while i < n and script[i] != "\n":
                i += 1
            continue

        if ch == '"':
            in_str = True
            cleaned_chars.append(ch)
            i += 1
            continue

        if ch == "(":
            paren_depth += 1
        elif ch == ")":
            paren_depth -= 1
            if paren_depth < 0:
                return "", False, "Stata 脚本出现多余的右圆括号 `)`。"

        cleaned_chars.append(ch)
        i += 1

    if in_block_comment:
        return "", False, "Stata 脚本存在未闭合的 `/* ... */` 块注释。"
    if in_str:
        return "", False, "Stata 脚本存在未闭合的双引号字符串。"
    if paren_depth != 0:
        return "", False, f"Stata 脚本圆括号未配平（未闭合深度 {paren_depth}）。"

    # Join Stata `///` line continuations for clean command inspection
    joined = re.sub(r"///[ \t]*\r?\n", " ", "".join(cleaned_chars))
    return joined, True, ""


def verify_stata_sem_do_script(
    script_text: str,
    *,
    expected_latents: list[str] | tuple[str, ...] | None = None,
    expected_indicators: list[str] | tuple[str, ...] | None = None,
) -> dict[str, Any]:
    """Verify a Stata 17/18 `.do` structural equation script (`sem (...)` + `estat gof, stats(all)`)."""
    if not isinstance(script_text, str) or not script_text.strip():
        msg = "Stata .do 结构方程复现脚本为空。"
        return {
            "schema": STATA_SEM_DO_AUDIT_SCHEMA,
            "passed": False,
            "directedPathSpecCount": 0,
            "hasEstatGofAll": False,
            "errorCodes": [ERROR_EMPTY_SCRIPT],
            "errors": [{"code": ERROR_EMPTY_SCRIPT, "message": msg}],
            "summaryText": msg,
        }

    errors: list[dict[str, str]] = []
    if _TEMPLATE_LEAK_RE.search(script_text) or _FORBIDDEN_BRACKETS_RE.search(script_text):
        errors.append(
            {
                "code": ERROR_TEMPLATE_INTERPOLATION_LEAK,
                "message": "Stata 脚本残留未解析模板占位符（如 undefined / NaN）或违禁括号。",
            }
        )

    active_code, balanced_ok, balance_msg = _strip_stata_comments_and_check_balance(script_text)
    if not balanced_ok:
        errors.append({"code": ERROR_UNBALANCED_SYNTAX_DELIMITERS, "message": balance_msg})
        active_code = script_text

    has_sem_cmd = bool(re.search(r"(?:^|\n|\s)sem\s*\(", active_code, re.IGNORECASE))
    path_specs = re.findall(r"\([^()]*?(?:->|<-)[^()]*?\)", active_code)
    if not has_sem_cmd or len(path_specs) < 2:
        errors.append(
            {
                "code": ERROR_MISSING_STATA_SEM_COMMAND,
                "message": "Stata 脚本缺失合法的 `sem (潜变量 -> 指标/内生变量)` 测量与结构路径方程组。",
            }
        )

    has_estat_gof_all = bool(
        re.search(r"\bestat\s+gof\b[^\n;]*\bstats\s*\(\s*all\s*\)", active_code, re.IGNORECASE)
    )
    if not has_estat_gof_all:
        errors.append(
            {
                "code": ERROR_MISSING_STATA_ESTAT_GOF,
                "message": "Stata 脚本缺失模型拟合优度全量检验指令 `estat gof, stats(all)`。",
            }
        )

    missing_vars: list[str] = []
    for var_group in (expected_latents or (), expected_indicators or ()):
        for v_name in var_group:
            if v_name and not re.search(rf"\b{re.escape(v_name)}\b", active_code):
                missing_vars.append(v_name)
    if missing_vars:
        errors.append(
            {
                "code": ERROR_MISSING_EXPECTED_VARIABLES,
                "message": f"Stata 脚本遗漏以下潜变量或观测指标标识符：{', '.join(missing_vars)}。",
            }
        )

    error_codes = [e["code"] for e in errors]
    passed = len(errors) == 0
    summary_text = (
        f"Stata 17/18 SEM 脚本核验通过：共 {len(path_specs)} 组路径括号声明，配备 `estat gof, stats(all)`。"
        if passed
        else "；".join(e["message"] for e in errors)
    )
    return {
        "schema": STATA_SEM_DO_AUDIT_SCHEMA,
        "passed": passed,
        "directedPathSpecCount": len(path_specs),
        "hasEstatGofAll": has_estat_gof_all,
        "errorCodes": error_codes,
        "errors": errors,
        "summaryText": summary_text,
    }


def _strip_r_comments_and_check_balance(script: str) -> tuple[str, list[str], bool, str]:
    """Strip R `#` comments while preserving string literals, returning `(code_no_comments, string_literals, ok, msg)`."""
    code_chars: list[str] = []
    literals: list[str] = []
    cur_lit: list[str] = []
    quote_ch = ""
    stack: list[str] = []
    pairs = {")": "(", "]": "[", "}": "{"}
    hash_ch = chr(35)

    i = 0
    n = len(script)
    while i < n:
        ch = script[i]
        if quote_ch:
            code_chars.append(ch)
            if ch == "\\" and i + 1 < n:
                cur_lit.append(script[i : i + 2])
                code_chars.append(script[i + 1])
                i += 2
                continue
            if ch == quote_ch:
                literals.append("".join(cur_lit))
                cur_lit = []
                quote_ch = ""
            else:
                cur_lit.append(ch)
            i += 1
            continue

        if ch in ("'", '"'):
            quote_ch = ch
            code_chars.append(ch)
            i += 1
            continue

        if ch == hash_ch:
            while i < n and script[i] != "\n":
                i += 1
            continue

        if ch in ("(", "[", "{"):
            stack.append(ch)
        elif ch in pairs:
            if not stack or stack[-1] != pairs[ch]:
                return "", [], False, f"R 脚本括号未配平（遇到多余或不匹配的 `{ch}`）。"
            stack.pop()

        code_chars.append(ch)
        i += 1

    if quote_ch:
        return "", [], False, f"R 脚本存在未闭合的字符串引号 `{quote_ch}`。"
    if stack:
        return "", [], False, f"R 脚本存在未闭合的左括号 `{stack[-1]}`。"
    return "".join(code_chars), literals, True, ""


def verify_r_lavaan_sem_script(
    script_text: str,
    *,
    expected_latents: list[str] | tuple[str, ...] | None = None,
    expected_indicators: list[str] | tuple[str, ...] | None = None,
) -> dict[str, Any]:
    """Verify an R `lavaan::sem()` + `semPlot::semPaths(..., style = 'ram')` reproducibility script."""
    if not isinstance(script_text, str) or not script_text.strip():
        msg = "R lavaan 结构方程复现脚本为空。"
        return {
            "schema": R_LAVAAN_AUDIT_SCHEMA,
            "passed": False,
            "measurementCount": 0,
            "structuralRegressionCount": 0,
            "hasSemPlotRam": False,
            "errorCodes": [ERROR_EMPTY_SCRIPT],
            "errors": [{"code": ERROR_EMPTY_SCRIPT, "message": msg}],
            "summaryText": msg,
        }

    errors: list[dict[str, str]] = []
    if _TEMPLATE_LEAK_RE.search(script_text) or _FORBIDDEN_BRACKETS_RE.search(script_text):
        errors.append(
            {
                "code": ERROR_TEMPLATE_INTERPOLATION_LEAK,
                "message": "R lavaan 脚本残留未解析模板占位符（如 undefined / NaN）或违禁括号。",
            }
        )

    active_code, string_literals, balanced_ok, balance_msg = _strip_r_comments_and_check_balance(script_text)
    if not balanced_ok:
        errors.append({"code": ERROR_UNBALANCED_SYNTAX_DELIMITERS, "message": balance_msg})
        active_code = script_text
        string_literals = [script_text]

    model_blob = "\n".join(string_literals) if string_literals else active_code
    # Strip R `#` comments inside lavaan model string
    hash_ch = chr(35)
    model_lines = [
        ln.split(hash_ch, 1)[0].strip()
        for ln in model_blob.splitlines()
        if ln.split(hash_ch, 1)[0].strip()
    ]
    clean_model = "\n".join(model_lines)

    measurement_ops = re.findall(r"=~", clean_model)
    covariance_ops = re.findall(r"~~", clean_model)
    # Structural `~` that is neither `=~` nor `~~`
    structural_ops = re.findall(r"(?<![=~])~(?![~])", clean_model)

    if len(measurement_ops) < 2 or len(structural_ops) < 1:
        errors.append(
            {
                "code": ERROR_MISSING_LAVAAN_OPERATORS,
                "message": "R lavaan 模型公式须同时包含潜变量测量算符 `=~`（至少 2 个构念）与结构回归路径算符 `~`。",
            }
        )

    has_lavaan_pkg_or_ns = bool(
        re.search(r"\b(?:library|require)\s*\(\s*['\"]?lavaan['\"]?\s*\)|lavaan\s*::", active_code)
    )
    has_sem_fit = bool(re.search(r"(?:lavaan\s*::\s*)?\bsem\s*\(", active_code))
    has_fit_inspection = bool(
        re.search(r"\bfitMeasures\s*\(|\bfit\.measures\s*=\s*TRUE\b|\bstandardizedSolution\s*\(", active_code)
    )
    if not (has_lavaan_pkg_or_ns and has_sem_fit and has_fit_inspection):
        errors.append(
            {
                "code": ERROR_MISSING_LAVAAN_FIT_CALL,
                "message": "R 脚本须加载 `lavaan`、调用 `sem(...)` 拟合并通过 `fitMeasures(...)` 或 `fit.measures = TRUE` 输出拟合指标。",
            }
        )

    has_semplot_ram = bool(
        re.search(
            r"(?:semPlot\s*::\s*)?\bsemPaths\s*\([\s\S]*?\bstyle\s*=\s*['\"]ram['\"]",
            active_code,
            re.IGNORECASE,
        )
    )
    if not has_semplot_ram:
        errors.append(
            {
                "code": ERROR_MISSING_SEMPLOT_RAM_STYLE,
                "message": 'R 脚本须调用 `semPaths(..., style = "ram")` 生成标准 McArdle-McDonald RAM 路径图。',
            }
        )

    missing_vars: list[str] = []
    combined_scope = f"{active_code}\n{clean_model}"
    for var_group in (expected_latents or (), expected_indicators or ()):
        for v_name in var_group:
            if v_name and not re.search(rf"\b{re.escape(v_name)}\b", combined_scope):
                missing_vars.append(v_name)
    if missing_vars:
        errors.append(
            {
                "code": ERROR_MISSING_EXPECTED_VARIABLES,
                "message": f"R lavaan 脚本遗漏以下潜变量或观测指标标识符：{', '.join(missing_vars)}。",
            }
        )

    error_codes = [e["code"] for e in errors]
    passed = len(errors) == 0
    summary_text = (
        f"R lavaan + semPlot RAM 脚本核验通过：含 {len(measurement_ops)} 组测量方程、"
        f"{len(structural_ops)} 组结构方程与 {len(covariance_ops)} 组协方差声明。"
        if passed
        else "；".join(e["message"] for e in errors)
    )
    return {
        "schema": R_LAVAAN_AUDIT_SCHEMA,
        "passed": passed,
        "measurementCount": len(measurement_ops),
        "structuralRegressionCount": len(structural_ops),
        "covarianceCount": len(covariance_ops),
        "hasSemPlotRam": has_semplot_ram,
        "errorCodes": error_codes,
        "errors": errors,
        "summaryText": summary_text,
    }


def verify_sem_repro_script(
    script_text: str,
    *,
    language: str = "auto",
    expected_latents: list[str] | tuple[str, ...] | None = None,
    expected_indicators: list[str] | tuple[str, ...] | None = None,
) -> dict[str, Any]:
    """Dispatch to Stata `.do` or R `lavaan` verifier based on `language` (`'stata'` | `'r'` | `'auto'`)."""
    lang = (language or "auto").strip().lower()
    if lang == "auto":
        if "=~" in (script_text or "") or "lavaan" in (script_text or ""):
            lang = "r"
        else:
            lang = "stata"
    if lang in ("r", "lavaan"):
        return verify_r_lavaan_sem_script(
            script_text,
            expected_latents=expected_latents,
            expected_indicators=expected_indicators,
        )
    return verify_stata_sem_do_script(
        script_text,
        expected_latents=expected_latents,
        expected_indicators=expected_indicators,
    )


# ============================================================================
# 4. Domain Signature Models Mathematical & Cross-Chapter Reconciliation Guards
# ============================================================================


def verify_van_westendorp_psm(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify Van Westendorp Price Sensitivity Meter thresholds (`0 < PMC <= min(OPP, IPP) <= max(OPP, IPP) <= PME`)."""
    data = payload if isinstance(payload, dict) else {}
    pmc = _extract_first_number(data, ("pmc", "PMC", "pointOfMarginalCheapness", "minAcceptablePrice"))
    pme = _extract_first_number(data, ("pme", "PME", "pointOfMarginalExpensiveness", "maxAcceptablePrice"))
    opp = _extract_first_number(data, ("opp", "OPP", "optimalPricePoint"))
    ipp = _extract_first_number(data, ("ipp", "IPP", "indifferencePricePoint"))

    errors: list[dict[str, str]] = []
    if pmc is None or pme is None or opp is None or ipp is None:
        errors.append(
            {
                "code": ERROR_PSM_ORDERING_VIOLATION,
                "message": "Van Westendorp 价格敏感度模型缺失 PMC、PME、OPP 或 IPP 四大核心交点价格。",
            }
        )
    else:
        eps = 1e-6
        if not (pmc > 0 and pmc - eps <= min(opp, ipp) and max(opp, ipp) <= pme + eps):
            errors.append(
                {
                    "code": ERROR_PSM_ORDERING_VIOLATION,
                    "message": (
                        f"价格阈值违反单调包络不变式：PMC={pmc:.2f}、OPP={opp:.2f}、IPP={ipp:.2f}、PME={pme:.2f} "
                        "（要求 0 < PMC <= OPP, IPP <= PME）。"
                    ),
                }
            )

    svg_str = data.get("svg")
    if isinstance(svg_str, str) and svg_str.strip():
        trunc = detect_truncated_chinese_labels(re.findall(r">([^<>]+)<", svg_str))
        if trunc:
            errors.append({"code": ERROR_TRUNCATED_CHINESE_LABEL, "message": trunc[0]["message"]})

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "van_westendorp_psm",
        "passed": passed,
        "thresholds": {"pmc": pmc, "opp": opp, "ipp": ipp, "pme": pme},
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "Van Westendorp 价格敏感度四交点包络核验通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_subsidy_break_even(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify public-service / elderly canteen per-meal cost & subsidy break-even (`Q_BEP = FC / (P + S - VC)`)."""
    data = payload if isinstance(payload, dict) else {}
    fc = _extract_first_number(data, ("fixedDailyCost", "fixedCostDaily", "dailyFixedCost", "fixedCost", "fc"))
    vc = _extract_first_number(data, ("unitVariableCost", "variableCostPerMeal", "variableCost", "vc"))
    price = _extract_first_number(
        data,
        ("elderOutOfPocketPrice", "pricePerMeal", "userPrice", "elderPayPrice", "elderPrice", "mealPrice", "unitPrice", "price"),
    )
    subsidy = _extract_first_number(
        data,
        ("effectiveSubsidyPerMeal", "subsidyPerMeal", "unitSubsidy", "fiscalSubsidyPerMeal", "fiscalSubsidy", "subsidy"),
    )
    direct_margin = _extract_first_number(
        data,
        ("unitContributionMargin", "unitContribution", "unitMargin", "contributionMarginPerMeal"),
    )
    q_bep = _extract_first_number(data, ("bepExactMeals", "bepMeals", "breakEvenMealsDaily", "qBep", "breakEvenVolume"))

    errors: list[dict[str, str]] = []
    expected_bep: float | None = None
    has_margin_inputs = direct_margin is not None or (vc is not None and price is not None and subsidy is not None)
    if fc is None or q_bep is None or not has_margin_inputs:
        errors.append(
            {
                "code": ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH,
                "message": "财政补贴盈亏平衡模型缺失固定成本、单餐可变成本、自付价、单餐补贴或盈亏平衡客流字段。",
            }
        )
    else:
        unit_margin = (
            (price + subsidy) - vc
            if (vc is not None and price is not None and subsidy is not None)
            else float(direct_margin)  # type: ignore[arg-type]
        )
        if fc <= 0 or (vc is not None and vc <= 0) or (price is not None and price < 0) or (subsidy is not None and subsidy < 0) or unit_margin <= 0:
            errors.append(
                {
                    "code": ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH,
                    "message": (
                        f"单餐边际贡献必须为正（当前边际贡献 = {unit_margin:.2f}），否则无法在有限客流内实现盈亏平衡。"
                    ),
                }
            )
        else:
            expected_bep = fc / unit_margin
            if abs(q_bep - expected_bep) > 1.5 and abs(q_bep - math.ceil(expected_bep)) > 1.0:
                errors.append(
                    {
                        "code": ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH,
                        "message": (
                            f"日均盈亏平衡客流核算不一致：申报 Q_BEP = {q_bep:.2f} 份，理论值 FC / 单位边际贡献 = {expected_bep:.2f} 份。"
                        ),
                    }
                )

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "subsidy_break_even",
        "passed": passed,
        "expectedBreakEvenMeals": round(expected_bep, 2) if expected_bep is not None else None,
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "社区助餐成本结构与财政补贴盈亏平衡点对账通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_conjoint_wtp(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify DCE / Conjoint part-worth importance sum (`100%`), negative price slope, and `WTP = -beta / beta_price`."""
    data = payload if isinstance(payload, dict) else {}
    beta_price = _extract_first_number(
        data,
        ("priceSlope", "betaPrice", "priceBeta", "priceCoefficient", "marginalPriceUtility"),
    )
    errors: list[dict[str, str]] = []

    if beta_price is None or beta_price >= 0:
        errors.append(
            {
                "code": ERROR_CONJOINT_WTP_MISMATCH,
                "message": f"离散选择联合分析价格斜率 β_price 必须严格为负（当前为 {beta_price!r}）。",
            }
        )

    raw_imp = (
        data.get("relativeImportancePct")
        or data.get("relativeImportance")
        or data.get("attributeImportance")
        or data.get("importances")
    )
    imp_values: list[float] = []
    if isinstance(raw_imp, dict):
        imp_values = [float(v) for v in raw_imp.values() if isinstance(v, (int, float)) and not isinstance(v, bool)]
    elif isinstance(raw_imp, list):
        for item in raw_imp:
            if isinstance(item, (int, float)) and not isinstance(item, bool):
                imp_values.append(float(item))
            elif isinstance(item, dict):
                iv = _extract_first_number(item, ("importancePct", "importance", "sharePct", "weightPct"))
                if iv is not None:
                    imp_values.append(iv)

    imp_sum_pct: float | None = None
    if imp_values:
        raw_s = sum(imp_values)
        imp_sum_pct = round(raw_s * 100.0 if raw_s <= 1.5 else raw_s, 2)
        if not (98.5 <= imp_sum_pct <= 101.5):
            errors.append(
                {
                    "code": ERROR_CONJOINT_WTP_MISMATCH,
                    "message": f"联合分析各属性相对重要性之和为 {imp_sum_pct:.2f}%，偏离 100% 闭合约束。",
                }
            )
    else:
        errors.append(
            {
                "code": ERROR_CONJOINT_WTP_MISMATCH,
                "message": "联合分析结果缺失属性相对重要性（relativeImportance）列表。",
            }
        )

    levels = data.get("wtpEstimates") or data.get("levels") or data.get("partWorths") or []
    if isinstance(levels, list) and beta_price is not None and beta_price < 0:
        for lv in levels:
            if not isinstance(lv, dict):
                continue
            if lv.get("isPrice") or lv.get("isBaseline") or lv.get("isReferenceLevel"):
                continue
            pw = _extract_first_number(lv, ("deltaUtility", "partWorth", "beta", "utility", "coef"))
            wtp = _extract_first_number(lv, ("wtp", "WTP", "marginalWtp"))
            ci_lo = _extract_first_number(lv, ("ciLow", "wtpCiLow", "lower95"))
            ci_hi = _extract_first_number(lv, ("ciHigh", "wtpCiHigh", "upper95"))
            if pw is not None and wtp is not None:
                expected_wtp = -pw / beta_price
                tol = max(0.35, abs(expected_wtp) * 0.04)
                if abs(wtp - expected_wtp) > tol:
                    errors.append(
                        {
                            "code": ERROR_CONJOINT_WTP_MISMATCH,
                            "message": (
                                f"属性水平“{lv.get('label', lv.get('level', ''))}”边际支付意愿 WTP={wtp:.2f} "
                                f"与 -β/β_price={expected_wtp:.2f} 不一致。"
                            ),
                        }
                    )
                    break
            if wtp is not None and ci_lo is not None and ci_hi is not None:
                if not (ci_lo - 1e-6 <= wtp <= ci_hi + 1e-6):
                    errors.append(
                        {
                            "code": ERROR_CONJOINT_WTP_MISMATCH,
                            "message": f"属性水平 WTP={wtp:.2f} 落在其 95% 置信区间（{ci_lo:.2f}, {ci_hi:.2f}）之外。",
                        }
                    )
                    break

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "conjoint_wtp",
        "passed": passed,
        "importanceSumPct": imp_sum_pct,
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "正交离散选择联合分析效用与边际支付意愿对账通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_two_part_hurdle_spend(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify Cragg Two-Part Hurdle stay probability, conditional spend, 5-category itemization & multiplier."""
    data = payload if isinstance(payload, dict) else {}
    stay_p = _extract_first_number(data, ("overnightStayProb", "stayProbability", "hurdleProb", "probPositive"))
    if stay_p is None:
        stay_pct = _extract_first_number(data, ("stayRatePct", "overnightStayRatePct"))
        if stay_pct is not None:
            stay_p = stay_pct / 100.0

    cond_spend = _extract_first_number(
        data,
        ("stayerMeanSpend", "conditionalOvernightSpend", "conditionalSpend", "overnightMeanSpend"),
    )
    mult_summary = data.get("economicMultiplierSummary") if isinstance(data.get("economicMultiplierSummary"), dict) else {}
    multiplier = _extract_first_number(data, ("economicMultiplier", "ioMultiplier", "multiplier"))
    if multiplier is None and mult_summary:
        multiplier = _extract_first_number(mult_summary, ("ioMultiplier", "economicMultiplier", "multiplier"))

    errors: list[dict[str, str]] = []
    if stay_p is None or not (0.0 < stay_p < 1.0):
        errors.append(
            {
                "code": ERROR_HURDLE_EXPENDITURE_MISMATCH,
                "message": f"两阶段栏杆模型第一阶段过夜驻留概率须严格位于 (0, 1) 开区间（当前为 {stay_p!r}）。",
            }
        )
    if cond_spend is None or cond_spend <= 0:
        errors.append(
            {
                "code": ERROR_HURDLE_EXPENDITURE_MISMATCH,
                "message": f"两阶段栏杆模型第二阶段过夜条件人均支出须大于 0（当前为 {cond_spend!r}）。",
            }
        )
    if multiplier is not None and not (1.0 <= multiplier <= 5.0):
        errors.append(
            {
                "code": ERROR_HURDLE_EXPENDITURE_MISMATCH,
                "message": f"城市投入产出经济拉动乘数（{multiplier:.2f}）超出合理经济学区间 1.0–5.0。",
            }
        )

    breakdown = data.get("categoryBreakdown") or data.get("expenditureBreakdown")
    expected_per_capita = _extract_first_number(
        data,
        ("expectedPerCapitaSpend", "perCapitaTotalSpend", "totalMeanSpend", "unconditionalExpectedSpend"),
    )
    if isinstance(breakdown, dict) and breakdown and expected_per_capita is not None:
        cat_vals = [float(v) for v in breakdown.values() if isinstance(v, (int, float)) and not isinstance(v, bool)]
        if any(v < 0 for v in cat_vals):
            errors.append({"code": ERROR_HURDLE_EXPENDITURE_MISMATCH, "message": "食住行游购分项支出不能为负数。"})
        elif cat_vals and abs(sum(cat_vals) - expected_per_capita) > max(2.0, expected_per_capita * 0.02):
            errors.append(
                {
                    "code": ERROR_HURDLE_EXPENDITURE_MISMATCH,
                    "message": (
                        f"食住行游购分项人均支出之和（{sum(cat_vals):.2f}）与综合人均支出（{expected_per_capita:.2f}）不闭合。"
                    ),
                }
            )
    elif isinstance(breakdown, list) and breakdown:
        shares: list[float] = []
        for row in breakdown:
            if isinstance(row, dict):
                ov = _extract_first_number(row, ("overallMean", "stayerMean"))
                sh = _extract_first_number(row, ("stayerSharePct", "sharePct"))
                if ov is not None and ov < 0:
                    errors.append({"code": ERROR_HURDLE_EXPENDITURE_MISMATCH, "message": "食住行游购分项支出均值不能为负。"})
                    break
                if sh is not None:
                    shares.append(sh)
        if shares and len(shares) == len(breakdown) and not (98.5 <= sum(shares) <= 101.5):
            errors.append(
                {
                    "code": ERROR_HURDLE_EXPENDITURE_MISMATCH,
                    "message": f"五维分项支出过夜结构占比之和为 {sum(shares):.2f}%，偏离 100%。",
                }
            )

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "two_part_hurdle_spend",
        "passed": passed,
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "两阶段栏杆消费支出与乘数分解核验通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_shapley_derived_ipa(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify Shapley-value R² decomposition IPA efficiency axiom & block #1 driver 'overkill' quadrant paradox."""
    data = payload if isinstance(payload, dict) else {}
    items = data.get("items") or data.get("dimensions") or data.get("drivers") or []
    total_r2 = _extract_first_number(data, ("totalR2", "fullModelR2", "r2"))
    errors: list[dict[str, str]] = []

    if not isinstance(items, list) or len(items) < 2:
        errors.append(
            {
                "code": ERROR_SHAPLEY_IPA_PARADOX,
                "message": "Shapley 衍生 IPA 矩阵至少须包含 2 个评价维度。",
            }
        )
    else:
        shapley_raw: list[float] = []
        parsed_rows: list[dict[str, Any]] = []
        for it in items:
            if not isinstance(it, dict):
                continue
            sv = _extract_first_number(it, ("shapleyR2", "shapleyValue", "shapleySharePct", "importance"))
            perf = _extract_first_number(it, ("performanceMean", "meanScore", "performance"))
            quad = str(it.get("quadrant") or it.get("quadrantLabel") or "").strip().lower()
            if sv is None or sv < -1e-6:
                errors.append(
                    {
                        "code": ERROR_SHAPLEY_IPA_PARADOX,
                        "message": f"维度“{it.get('label', '')}”的 Shapley 方差贡献值不能为负（当前为 {sv!r}）。",
                    }
                )
                break
            shapley_raw.append(sv)
            parsed_rows.append({"label": str(it.get("label") or ""), "shapley": sv, "perf": perf, "quadrant": quad})

        if len(shapley_raw) == len(items):
            s_sum = sum(shapley_raw)
            if total_r2 is not None and s_sum <= 1.05 and abs(s_sum - total_r2) > 0.015:
                errors.append(
                    {
                        "code": ERROR_SHAPLEY_IPA_PARADOX,
                        "message": f"各维度 Shapley R² 分量之和（{s_sum:.4f}）与全模型 R²（{total_r2:.4f}）不满足可加性公理。",
                    }
                )
            elif total_r2 is None and s_sum > 1.5 and not (98.5 <= s_sum <= 101.5):
                errors.append(
                    {
                        "code": ERROR_SHAPLEY_IPA_PARADOX,
                        "message": f"归一化 Shapley 重要度占比之和为 {s_sum:.2f}%，偏离 100%。",
                    }
                )

            top_driver = max(parsed_rows, key=lambda r: r["shapley"])
            low_imp_tokens = ("overkill", "low_priority", "过度投入", "低优先", "次要维持")
            if any(tok in top_driver["quadrant"] for tok in low_imp_tokens):
                errors.append(
                    {
                        "code": ERROR_SHAPLEY_IPA_PARADOX,
                        "message": (
                            f"Shapley 方差贡献第一核心驱动项“{top_driver['label']}”被错误划入低重要度象限（{top_driver['quadrant']}），"
                            "触发回归核心驱动与 IPA 象限前后打架悖论！"
                        ),
                    }
                )

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "shapley_derived_ipa",
        "passed": passed,
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "Shapley R² 分解衍生 IPA 可加性与象限一致性核验通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_qfd_house_of_quality(payload: dict[str, Any]) -> dict[str, Any]:
    """Verify QFD House of Quality relationship matrix `{0, 1, 3, 9}` and `Hows` weighted score inner products."""
    data = payload if isinstance(payload, dict) else {}
    whats = data.get("whats") or data.get("customerNeeds") or []
    hows = data.get("hows") or data.get("technicalRequirements") or []
    matrix = data.get("matrix") or data.get("relationshipMatrix") or []
    errors: list[dict[str, str]] = []

    if not isinstance(whats, list) or not isinstance(hows, list) or not whats or not hows:
        errors.append({"code": ERROR_QFD_MATRIX_MISMATCH, "message": "QFD 质量屋缺失需求端 Whats 或工程端 Hows 列表。"})
    elif not isinstance(matrix, list) or len(matrix) != len(whats):
        errors.append({"code": ERROR_QFD_MATRIX_MISMATCH, "message": "QFD 关系矩阵行数与需求端 Whats 数量不一致。"})
    else:
        what_weights: list[float] = []
        for w_item in whats:
            wv = (
                _extract_first_number(w_item, ("compositeWeight", "weight", "rawWeight", "importance", "shapleyWeight"))
                if isinstance(w_item, dict)
                else None
            )
            if wv is None or wv <= 0:
                errors.append({"code": ERROR_QFD_MATRIX_MISMATCH, "message": "QFD 需求端 Whats 权重必须全部大于 0。"})
                break
            what_weights.append(wv)

        allowed_cells = {0, 1, 3, 9}
        for r_idx, row in enumerate(matrix):
            if not isinstance(row, list) or len(row) != len(hows):
                errors.append({"code": ERROR_QFD_MATRIX_MISMATCH, "message": f"QFD 关系矩阵第 {r_idx + 1} 行列数与 Hows 数量不符。"})
                break
            if any((not isinstance(c, (int, float)) or isinstance(c, bool) or c not in allowed_cells) for c in row):
                errors.append(
                    {
                        "code": ERROR_QFD_MATRIX_MISMATCH,
                        "message": "QFD 关系矩阵仅允许使用标准 9（强）/ 3（中）/ 1（弱）/ 0（无关联）四档量化标度。",
                    }
                )
                break

        if not errors and len(what_weights) == len(whats):
            expected_abs = [
                sum(what_weights[i] * float(matrix[i][j]) for i in range(len(whats)))
                for j in range(len(hows))
            ]
            total_abs = sum(expected_abs)
            for j, h_item in enumerate(hows):
                if not isinstance(h_item, dict):
                    continue
                rep_abs = _extract_first_number(h_item, ("absoluteImportance", "score", "rawScore"))
                rep_rel = _extract_first_number(
                    h_item,
                    ("relativeImportancePct", "relativeWeightPct", "weightPct", "sharePct"),
                )
                if rep_abs is not None and abs(rep_abs - expected_abs[j]) > max(0.05, expected_abs[j] * 0.02):
                    errors.append(
                        {
                            "code": ERROR_QFD_MATRIX_MISMATCH,
                            "message": (
                                f"QFD 工程特性“{h_item.get('label', j + 1)}”绝对重要度（{rep_abs:.2f}）"
                                f"与矩阵加权内积（{expected_abs[j]:.2f}）不一致。"
                            ),
                        }
                    )
                    break
                if rep_rel is not None and total_abs > 0:
                    exp_pct = (expected_abs[j] / total_abs) * 100.0
                    norm_rep = rep_rel * 100.0 if rep_rel <= 1.0 else rep_rel
                    if abs(norm_rep - exp_pct) > 1.0:
                        errors.append(
                            {
                                "code": ERROR_QFD_MATRIX_MISMATCH,
                                "message": (
                                    f"QFD 工程特性“{h_item.get('label', j + 1)}”相对权重占比（{norm_rep:.2f}%）"
                                    f"与理论占比（{exp_pct:.2f}%）不一致。"
                                ),
                            }
                        )
                        break

    passed = len(errors) == 0
    return {
        "schema": SIGNATURE_MODEL_AUDIT_SCHEMA,
        "modelKind": "qfd_house_of_quality",
        "passed": passed,
        "errorCodes": [e["code"] for e in errors],
        "errors": errors,
        "summaryText": "QFD 质量屋矩阵标度与工程权重转换核验通过。" if passed else "；".join(e["message"] for e in errors),
    }


def verify_domain_signature_model(model_kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Unified dispatcher auditing any of the Wave 47 domain signature econometric/engineering models."""
    kind = (model_kind or "").strip().lower()
    if kind in ("van_westendorp_psm", "psm", "van_westendorp"):
        return verify_van_westendorp_psm(payload)
    if kind in ("subsidy_break_even", "break_even", "bep"):
        return verify_subsidy_break_even(payload)
    if kind in ("conjoint_wtp", "dce_conjoint", "conjoint"):
        return verify_conjoint_wtp(payload)
    if kind in ("two_part_hurdle_spend", "two_part_hurdle", "hurdle"):
        return verify_two_part_hurdle_spend(payload)
    if kind in ("shapley_derived_ipa", "shapley_ipa"):
        return verify_shapley_derived_ipa(payload)
    if kind in ("qfd_house_of_quality", "qfd", "qfd_hoq"):
        return verify_qfd_house_of_quality(payload)
    raise ValueError(f"Unsupported signature model kind: {model_kind!r}")
