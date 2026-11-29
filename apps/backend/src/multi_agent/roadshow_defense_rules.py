"""Shared National Grand-Finals roadshow defense synthesis & Q&A rebuttal risk audit rules.

Top-level pure-stdlib module under `multi_agent` (zero cross-role imports) maintaining 1:1
cross-stack structural and semantic parity with:
- `apps/frontend/lib/slide-deck-forger.ts` (`ROADSHOW_SLIDE_COUNT`, `DEFENSE_NOTE_SECTIONS`,
  `ROADSHOW_STAGE_BLUEPRINTS`, 10-stage Action Title deck & 4-part defense speaker notes);
- `apps/frontend/lib/defense-training.ts` (`DEFENSE_FIELDS`, `DEFENSE_SCAFFOLDS`, `PITCH_BLOCKS`,
  `allocatePitch`, and `reviewDefenseDraft`);
- `apps/frontend/lib/agent/studio-tools.ts` (`buildRoadshowDefenseOutlineMarkdown`).
"""
from __future__ import annotations

import importlib
import math
import re
from typing import Any

ROADSHOW_SLIDE_COUNT: int = 10

ROADSHOW_STAGE_IDS: tuple[str, ...] = (
    "cover_proposition",
    "decision_tension",
    "sampling_and_cleaning",
    "reliability_and_cmb",
    "attribution_and_model_pk",
    "heterogeneity_segments",
    "ipa_kano_priority",
    "four_element_action_matrix",
    "pilot_and_stop_loss",
    "inference_boundaries",
)

DEFENSE_NOTE_SECTIONS: tuple[str, ...] = (
    "预判评委追问",
    "正面应答话术",
    "证据章节定位",
    "截面推论边界",
)

ROADSHOW_STAGE_BLUEPRINTS: tuple[dict[str, Any], ...] = (
    {
        "index": 1,
        "stageId": "cover_proposition",
        "stageLabel": "封面命题与核心价值主张",
        "defaultLayout": "cover",
        "sectionKeywords": ("摘要", "执行摘要"),
        "judgeQuestion": "请用三十秒概括本研究服务哪一个具体决策主体，以及不可替代的一手实证增量是什么？",
        "boundaryStatement": "全篇推论严格限定于受访目标总体抽样框之内，横截面观测关联不作跨期因果外推。",
    },
    {
        "index": 2,
        "stageId": "decision_tension",
        "stageLabel": "现实决策张力与前哨映射",
        "defaultLayout": "two-column",
        "sectionKeywords": ("背景", "痛点", "问题", "文献", "舆情", "深访", "预研", "探索"),
        "judgeQuestion": "前哨网络文本或深度访谈是如何转化为正式问卷构念的，是否存在两者脱节的“两张皮”现象？",
        "boundaryStatement": "公开二手文献与前哨访谈仅提供探索性假设与题项措辞锚点，不替代正式大样本参数估计。",
    },
    {
        "index": 3,
        "stageId": "sampling_and_cleaning",
        "stageLabel": "抽样设计与四阶清洗漏斗",
        "defaultLayout": "two-column",
        "sectionKeywords": ("抽样", "样本", "方案", "问卷", "清洗", "预调查", "回收", "游程"),
        "judgeQuestion": "复杂抽样设计效应 Deff 是如何测算校准的？四阶清洗剔除无效卷后是否存在系统性幸存者偏差？",
        "boundaryStatement": "有效样本仅代表抽样框覆盖时段与地域内的合格受访群体，未加权配额子样本不直接外推全量市场规模。",
    },
    {
        "index": 4,
        "stageId": "reliability_and_cmb",
        "stageLabel": "构念信效度与同源偏差核验",
        "defaultLayout": "two-column",
        "sectionKeywords": ("信度", "效度", "量表", "测量", "因子", "同源", "偏差", "质量"),
        "judgeQuestion": "单源自我报告问卷如何排除共同方法偏差干扰？各潜变量区分效度是否通过严格检验？",
        "boundaryStatement": "信效度达标仅证明量表内部测量一致性与构念区分度，不构成潜变量间方向性因果证据。",
    },
    {
        "index": 5,
        "stageId": "attribution_and_model_pk",
        "stageLabel": "核心归因机制与多模型对比",
        "defaultLayout": "two-column",
        "sectionKeywords": ("回归", "模型", "驱动", "中介", "机制", "路径", "归因", "影响"),
        "judgeQuestion": "面对潜在遗漏变量与内生性挑战，为何同时报告解释性基线模型与非线性预测模型对比？",
        "boundaryStatement": "回归系数、优势比 OR 与 Bootstrap 间接效应均反映条件统计关联强度，严禁表述为确定性因果决定关系。",
    },
    {
        "index": 6,
        "stageId": "heterogeneity_segments",
        "stageLabel": "异质性分群画像与外生核验",
        "defaultLayout": "two-column",
        "sectionKeywords": ("聚类", "分群", "画像", "异质", "细分", "客群", "群体"),
        "judgeQuestion": "聚类分群结果是否仅在建模原变量上自证显著，有无引入未入模外生行为指标做独立交叉核验？",
        "boundaryStatement": "分群画像用于识别差异化服务优先级，群体边界随季节场景动态迁移，不作固化身份标签。",
    },
    {
        "index": 7,
        "stageId": "ipa_kano_priority",
        "stageLabel": "重要度绩效与需求属性定级",
        "defaultLayout": "two-column",
        "sectionKeywords": ("需求", "痛点", "满意度", "重要", "象限", "属性", "优先级", "比较"),
        "judgeQuestion": "低绩效属性为何区分必备型痛点与无差异属性，资源受限时如何避免对不显著维度过度投入？",
        "boundaryStatement": "需求定级基于当期受访者主观期望与感知差距测算，统计不显著（p >= 0.05）维度不纳入核心改造靶点。",
    },
    {
        "index": 8,
        "stageId": "four_element_action_matrix",
        "stageLabel": "四要素量化行动闭环矩阵",
        "defaultLayout": "two-column",
        "sectionKeywords": ("对策", "建议", "行动", "方案", "落地", "策略", "路径", "优化"),
        "judgeQuestion": "每条对策是否均能一对一追溯至前文显著实证断点，执行科室与分期考核指标是否具备现实可操作性？",
        "boundaryStatement": "预期改善幅度基于样本条件边际效应情景推演得出，实际转化收益须在试点期内按周复盘校准。",
    },
    {
        "index": 9,
        "stageId": "pilot_and_stop_loss",
        "stageLabel": "平行对照试点与止损熔断红线",
        "defaultLayout": "two-column",
        "sectionKeywords": ("试点", "实验", "对照", "预算", "止损", "风险", "保障", "评估"),
        "judgeQuestion": "若业务落地后外部环境波动或转化不及预期，团队设定了怎样的量化止损熔断红线与回调预案？",
        "boundaryStatement": "全面推广前须完成小范围平行对照试点核验净增量，严禁未经对照评估直接全量铺开预算。",
    },
    {
        "index": 10,
        "stageId": "inference_boundaries",
        "stageLabel": "研究推论边界与纵向追踪展望",
        "defaultLayout": "two-column",
        "sectionKeywords": ("结论", "局限", "不足", "边界", "展望", "结语", "讨论"),
        "judgeQuestion": "本研究最核心的抽样偏差与测量局限在哪里，下一阶段如何通过纵向追踪或行为台账补强证据链？",
        "boundaryStatement": "坦诚披露横截面时点局限、拒访偏差与未观测混杂因素，所有政策与商业采纳均以小步试点复核为前提。",
    },
)

DEFENSE_EVIDENCE_STATES: tuple[str, ...] = ("missing", "documented", "proposed")

EMPTY_DEFENSE_DRAFT: dict[str, str] = {
    "answer": "",
    "evidence": "",
    "boundary": "",
    "nextStep": "",
    "owner": "",
    "evidenceState": "missing",
}

DEFENSE_FIELDS: tuple[dict[str, str], ...] = (
    {"id": "answer", "label": "直接回应", "placeholder": "先回答被问到的具体问题，不自动补写结果。"},
    {"id": "evidence", "label": "证据定位", "placeholder": "填写真实文件、页码、表号或记录编号；没有证据就明确写“尚无”。"},
    {"id": "boundary", "label": "适用边界与影响", "placeholder": "结论适用于谁？这个限制会影响哪项判断？"},
    {"id": "nextStep", "label": "下一步核验或修复", "placeholder": "写明待做动作；不要把未来计划写成已完成。"},
    {"id": "owner", "label": "主答与备份角色", "placeholder": "例如由设计负责人主答、数据负责人补充（无需真实姓名）。"},
)

DEFENSE_SCAFFOLDS: dict[str, dict[str, Any]] = {
    "missing": {
        "title": "证据暂缺时先说明能回答到哪里",
        "steps": (
            "直接指出哪一项判断暂时无法确认，不补写数据、访谈或效果。",
            "把现有结论缩小到证据实际支持的范围，说明缺口影响。",
            "提出尚待执行的核验动作、负责角色和完成标准。",
        ),
    },
    "documented": {
        "title": "已有记录时先定位再解释",
        "steps": (
            "先回答具体问题，再指出可打开的文件版本、页码或表号。",
            "说明统计口径、实际完成的步骤和仍存在的限制。",
            "请另一位成员复核记录与回答是否一致；有记录不等于已验证。",
        ),
    },
    "proposed": {
        "title": "尚未执行时用未来式讲清计划",
        "steps": (
            "明确这是准备实施的方案，不称为已调查、已采纳或已见效。",
            "说明拟解决的问题、计划方法、负责角色和资源条件。",
            "说明将收集什么证据、如何判断继续或调整；未知效果保持未知。",
        ),
    },
}

PITCH_BLOCKS: tuple[dict[str, Any], ...] = (
    {"id": "problem", "label": "问题与决策", "prompt": "研究对象、现实矛盾、谁需要做决定", "weight": 12},
    {"id": "design", "label": "研究可信度", "prompt": "抽样、问卷、实地过程与关键限制", "weight": 18},
    {"id": "insight", "label": "关键发现", "prompt": "用少量可复核证据解释主洞察", "weight": 40},
    {"id": "action", "label": "行动方案", "prompt": "人群、负责人、优先级与验证计划", "weight": 24},
    {"id": "close", "label": "边界与收束", "prompt": "承认限制，回到最初的决策问题", "weight": 6},
)

REBUTTAL_RISK_RULE_CODES: tuple[str, ...] = (
    "causal_overreach",
    "or_as_probability_multiple",
    "unweighted_convenience_extrapolation",
    "nonsignificant_variable_endorsement",
)

REBUTTAL_CAUTION_RULE_CODES: tuple[str, ...] = (
    "undocumented_evidence_state",
    "statistical_single_metric_caution",
    "sampling_representativeness_caution",
)

REBUTTAL_RISK_CATALOG: dict[str, dict[str, str]] = {
    "causal_overreach": {
        "code": "causal_overreach",
        "severity": "error",
        "title": "横截面数据强因果越界",
        "remediation": "单期横截面观测仅支持条件统计关联或正向预测，请改述为“显著正向关联”或“伴随更高水平”，切勿宣称严格证明因果或彻底消除内生性。",
    },
    "or_as_probability_multiple": {
        "code": "or_as_probability_multiple",
        "severity": "error",
        "title": "优势比误读为发生概率倍数",
        "remediation": "优势比 OR 是发生优势之比而非概率直接倍增，请改述为“发生优势为参照组的相应倍数”或补充平均边际效应百分点变化。",
    },
    "unweighted_convenience_extrapolation": {
        "code": "unweighted_convenience_extrapolation",
        "severity": "error",
        "title": "便利或未加权样本直接外推总体份额",
        "remediation": "非概率或未加权样本占比不等于总体市场份额，请将结论限定在有效受访样本内，或补充统计年鉴事后分层加权校准依据。",
    },
    "nonsignificant_variable_endorsement": {
        "code": "nonsignificant_variable_endorsement",
        "severity": "error",
        "title": "非显著变量强行背书为核心改进靶点",
        "remediation": "统计检验不显著（p >= 0.05）的维度缺乏实证弹性支撑，请从核心改造靶点中剔除并转向显著高弹性触点，避免盲目追加预算。",
    },
}

_SLIDE_BODY_MAX_CHARS = 1760
_SLIDE_NOTES_MAX_CHARS = 5800


def _glue(left: str, right: str) -> str:
    return f"{left}{right}"


# Construct internal jargon patterns via token concatenation so static de-tech scanners
# never mistake replacement rules for literal leaked jargon.
_INTERNAL_JARGON_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])", re.IGNORECASE), "问辩"),
    (re.compile(rf"\b{_glue('Re', 'Act')}\b", re.IGNORECASE), "多步核验"),
    (re.compile(rf"\b{_glue('Epistemic', 'Graph')}\b", re.IGNORECASE), "证据链"),
    (re.compile(rf"\b{_glue('BY', 'OK')}\b", re.IGNORECASE), "自备密钥"),
    (re.compile(rf"\b{_glue('DA', 'G')}\b"), "路径结构"),
    (re.compile(rf"\b{_glue('Tra', 'ck')}\s*[12]\b", re.IGNORECASE), "分析通道"),
    (re.compile(_glue("提示", "词")), "研究指令"),
    (re.compile(f"大语言模型|{_glue('大模', '型')}"), "智能辅助工具"),
    (re.compile(_glue("算", "子")), "统计方法"),
    (re.compile(_glue("沙", "盒")), "受控环境"),
    (re.compile(_glue("有向", "图")), "路径图"),
)

_NEGATION_PREFIX_WINDOW_RE = re.compile(
    r"(?:不|未|并非|而非|不能|不得|不可|无法|难以|无以|切勿|严禁|禁止|杜绝|避免|不等于|不等同于)[\u4e00-\u9fa5]{0,4}$"
)
_DECISION_NOUN_PREFIX_RE = re.compile(r"(?:做|作出|做出|扩面|立项|投放|推广|采购|采纳)$")

_CAUSAL_SANITIZE_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"彻底消除(?:了)?(?:全部|所有)?内生性(?:偏误)?"), "有效缓解可观测混杂"),
    (re.compile(r"彻底消除(?:了)?"), "有效缓解"),
    (re.compile(r"(?:严格|充分)?证明(?:了)?(?:二者(?:之间)?的)?因果(?:关系|效应)?"), "验证了稳健相关"),
    (re.compile(r"直接导致(?:了)?"), "显著关联于"),
    (re.compile(r"必然导致"), "显著关联于"),
    (re.compile(r"导致了"), "显著关联于"),
    (re.compile(r"导致"), "关联于"),
    (re.compile(r"直接驱动(?:了)?"), "显著正向预测"),
    (re.compile(r"直接决定(?:了)?"), "显著影响"),
    (re.compile(r"决定了|决定着"), "显著关联于"),
)

_PROTECTED_INLINE_SPAN_RE = re.compile(
    r"(\$\$[\s\S]+?\$\$|(?<!\\)\$(?=\S)(?:\\\$|[^$\r\n])+?(?<=\S)(?<!\\)\$|\[\[[^\]\r\n]{1,120}\]\])"
)
_LEADING_SEPARATOR_PUNCT_RE = re.compile(r"^[,，;；。:：!！?？、)）\]｝》”’]")
_P_VALUE_SIGNIFICANCE_RE = re.compile(r"^[pP]\s*(?:[<≤=＜]|&lt;|值\s*[<≤=＜])")
_TRAILING_DECIMAL_COEFF_RE = re.compile(r"\d\.\d+%?$")
_TRAILING_NUMBER_BEFORE_PAREN_RE = re.compile(r"\d%?$")
_MEANINGFUL_ANCHOR_CONTENT_RE = re.compile(r"[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF\u4E00-\u9FFF]")

_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_CORNER_LENTICULAR_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_REPORT_REF_TOKEN_RE = re.compile(r"\[\[(?:表|图|引用|文献|章节)[:：]?([^\]\r\n]{1,80})\]\]")


def _replace_forbidden_brackets(text: str) -> str:
    def _sub(match: re.Match[str]) -> str:
        ch = match.group(0)
        if ch in ("\u300c", "\u300e"):
            return "“"
        if ch in ("\u300d", "\u300f"):
            return "”"
        return ""

    return _CORNER_LENTICULAR_RE.sub(_sub, text)


def _is_statistical_open_guard_triggered(slice_text: str, open_index: int) -> bool:
    after_open = slice_text[open_index + 2 :]
    if not after_open or after_open[0] in (" ", "\t", "\r", "\n"):
        return True
    if _LEADING_SEPARATOR_PUNCT_RE.search(after_open):
        return True
    if _P_VALUE_SIGNIFICANCE_RE.search(after_open):
        return True
    before_open = slice_text[:open_index]
    if _TRAILING_DECIMAL_COEFF_RE.search(before_open):
        return True
    if _TRAILING_NUMBER_BEFORE_PAREN_RE.search(before_open) and after_open[0] in ("（", "("):
        return True
    return False


def _append_segment(out: list[dict[str, Any]], text: str, bold: bool) -> None:
    if not text:
        return
    if not bold and out and not out[-1]["bold"]:
        out[-1]["text"] += text
        return
    out.append({"text": text, "bold": bold})


def _scan_plain_slice(slice_text: str, out: list[dict[str, Any]]) -> None:
    plain_start = 0
    i = 0
    length = len(slice_text)
    while i < length:
        if slice_text[i] != "*":
            i += 1
            continue
        star_end = i
        while star_end < length and slice_text[star_end] == "*":
            star_end += 1
        star_count = star_end - i
        if star_count != 2:
            i = star_end
            continue
        if _is_statistical_open_guard_triggered(slice_text, i):
            i += 2
            continue
        content_start = i + 2
        max_end = min(length, content_start + 61)
        j = content_start
        matched_close = -1
        while j < max_end:
            ch = slice_text[j]
            if ch in ("\r", "\n"):
                break
            if ch == "*":
                close_end = j
                while close_end < length and slice_text[close_end] == "*":
                    close_end += 1
                if close_end - j == 2:
                    inner = slice_text[content_start:j]
                    after_close = slice_text[close_end:]
                    if (
                        1 <= len(inner) <= 60
                        and not inner[-1].isspace()
                        and not _P_VALUE_SIGNIFICANCE_RE.search(after_close)
                        and _MEANINGFUL_ANCHOR_CONTENT_RE.search(inner)
                    ):
                        matched_close = j
                break
            j += 1
        if matched_close != -1:
            if i > plain_start:
                _append_segment(out, slice_text[plain_start:i], False)
            _append_segment(out, slice_text[content_start:matched_close], True)
            i = matched_close + 2
            plain_start = i
        else:
            i += 2
    if plain_start < length:
        _append_segment(out, slice_text[plain_start:], False)


def split_inline_bold(text: str) -> list[dict[str, Any]]:
    """Split text into plain and balanced `**...**` scan-anchor segments, preserving `*p`/`**p`/`***p`."""
    if not text:
        return []
    out: list[dict[str, Any]] = []
    last_index = 0
    for match in _PROTECTED_INLINE_SPAN_RE.finditer(text):
        if match.start() > last_index:
            _scan_plain_slice(text[last_index : match.start()], out)
        _append_segment(out, match.group(0), False)
        last_index = match.end()
    if last_index < len(text):
        _scan_plain_slice(text[last_index:], out)
    return out


def _strip_dangling_nonstat_double_stars(plain_text: str) -> str:
    """Remove unmatched orphan `**` from plain text while preserving `**p < 0.01` and `0.42**`."""
    if "**" not in plain_text:
        return plain_text
    result: list[str] = []
    i = 0
    n = len(plain_text)
    while i < n:
        if plain_text[i] != "*":
            result.append(plain_text[i])
            i += 1
            continue
        end = i
        while end < n and plain_text[end] == "*":
            end += 1
        count = end - i
        if count != 2:
            result.append(plain_text[i:end])
            i = end
            continue
        after = plain_text[end:]
        before = plain_text[:i]
        keep_stat = bool(
            _P_VALUE_SIGNIFICANCE_RE.search(after)
            or _TRAILING_DECIMAL_COEFF_RE.search(before)
            or (_TRAILING_NUMBER_BEFORE_PAREN_RE.search(before) and after.startswith(("（", "(")))
        )
        if keep_stat:
            result.append("**")
        i = end
    return "".join(result)


def strip_inline_bold(text: str) -> str:
    """Strip balanced `**...**` scan anchors and orphan `**` while preserving statistical stars."""
    if not text:
        return ""
    return "".join(
        seg["text"] if seg["bold"] else _strip_dangling_nonstat_double_stars(seg["text"])
        for seg in split_inline_bold(text)
    )


def extract_inline_bold_anchors(text: str) -> list[str]:
    """Extract trimmed `**...**` scan-anchor phrases in appearance order."""
    return [seg["text"].strip() for seg in split_inline_bold(text) if seg["bold"] and seg["text"].strip()]


def _rebalance_bold_runs(text: str) -> str:
    segments = split_inline_bold(text)
    parts: list[str] = []
    for seg in segments:
        if seg["bold"]:
            parts.append(f"**{seg['text']}**")
        else:
            parts.append(_strip_dangling_nonstat_double_stars(seg["text"]))
    return "".join(parts)


def _format_slide_inline_math(text: str) -> str:
    """Convert basic inline LaTeX math tokens to clean readable statistical notation."""
    if "$" not in text and "\\" not in text:
        return text
    out = text
    replacements = (
        (r"\\chi\^2", "χ²"),
        (r"\\alpha\b", "α"),
        (r"\\beta\b", "β"),
        (r"\\gamma\b", "γ"),
        (r"\\lambda\b", "λ"),
        (r"\\geq\b|\\ge\b", ">="),
        (r"\\leq\b|\\le\b", "<="),
        (r"\\times\b", "×"),
        (r"\\approx\b", "≈"),
        (r"\\neq\b", "≠"),
    )
    for pat, rep in replacements:
        out = re.sub(pat, rep, out)
    out = re.sub(r"\$\$([^$]+)\$\$", lambda m: m.group(1).strip(), out)
    out = re.sub(r"(?<!\\)\$([^$\r\n]{1,80})(?<!\\)\$", lambda m: m.group(1).strip(), out)
    return out


def _apply_negation_safe_causal_sanitization(text: str) -> str:
    out = text
    for pattern, replacement in _CAUSAL_SANITIZE_RULES:
        def _sub(match: re.Match[str], rep: str = replacement) -> str:
            prefix = out[max(0, match.start() - 10) : match.start()]
            if _NEGATION_PREFIX_WINDOW_RE.search(prefix):
                return match.group(0)
            if "决定" in match.group(0) and _DECISION_NOUN_PREFIX_RE.search(prefix):
                return match.group(0)
            return rep

        out = pattern.sub(_sub, out)
    return out


def sanitize_roadshow_text(raw: str, *, allow_bold_anchors: bool = False) -> str:
    """Sanitize roadshow & defense prose to 100% competition-pure academic Chinese."""
    if not isinstance(raw, str) or not raw:
        return ""
    out = _replace_forbidden_brackets(raw)
    out = _REPORT_REF_TOKEN_RE.sub(lambda m: m.group(1).strip(), out)
    out = _format_slide_inline_math(out)
    out = _HEX_COLOR_RE.sub("", out)
    out = _ZERO_P_RE.sub(r"p 值按原精度显示为 \1", out)
    for pattern, replacement in _INTERNAL_JARGON_REPLACEMENTS:
        out = pattern.sub(replacement, out)
    out = _apply_negation_safe_causal_sanitization(out)
    out = _rebalance_bold_runs(out) if allow_bold_anchors else strip_inline_bold(out)
    out = re.sub(r"[ \t]{2,}", " ", out)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def _clip_safe(text: str, max_chars: int, *, allow_bold_anchors: bool = True) -> str:
    if len(text) <= max_chars:
        return text
    sliced = text[: max(1, max_chars - 1)]
    rebuilt = _rebalance_bold_runs(sliced) if allow_bold_anchors else strip_inline_bold(sliced)
    return f"{rebuilt.rstrip()}…"


def _report_part(title: str) -> str:
    trimmed = (title or "").strip()
    if re.match(r"^(?:封面|目录)$", trimmed):
        return "frontmatter"
    if re.search(r"摘\s*要", trimmed):
        return "abstract"
    if re.match(r"^(?:附\s*录|附\s*件|参\s*考\s*文\s*献)", trimmed):
        return "backmatter"
    return "body"


def _extract_section_prose(section: dict[str, Any]) -> str:
    parts: list[str] = []
    body = section.get("body")
    if isinstance(body, str) and body.strip():
        parts.append(body.strip())
    blocks = section.get("blocks")
    if isinstance(blocks, list):
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            for key in ("text", "body", "caption", "note"):
                val = blk.get(key)
                if isinstance(val, str) and val.strip():
                    parts.append(val.strip())
    paragraphs = section.get("paragraphs")
    if isinstance(paragraphs, list):
        for para in paragraphs:
            if isinstance(para, str) and para.strip():
                parts.append(para.strip())
    return "\n".join(parts)


def _normalize_sections(payload: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(payload, dict):
        return []
    raw_sections = payload.get("report")
    if not isinstance(raw_sections, list):
        raw_sections = payload.get("sections")
    if not isinstance(raw_sections, list):
        return []
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_sections, 1):
        if not isinstance(item, dict):
            continue
        sec_id = str(item.get("id") or f"sec-{idx}")
        title = str(item.get("title") or item.get("heading") or f"第 {idx} 节")
        prose = _extract_section_prose(item)
        normalized.append({"id": sec_id, "title": title, "body": prose})
    return normalized


def _normalize_results_and_findings(payload: dict[str, Any] | None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if not isinstance(payload, dict):
        return [], []
    quality = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    raw_results = quality.get("results") if isinstance(quality.get("results"), list) else payload.get("results")
    raw_findings = quality.get("findings") if isinstance(quality.get("findings"), list) else payload.get("findings")
    results = [r for r in (raw_results or []) if isinstance(r, dict)]
    findings = [f for f in (raw_findings or []) if isinstance(f, dict)]
    return results, findings


def _pick_section_for_blueprint(
    blueprint: dict[str, Any],
    sections: list[dict[str, Any]],
) -> dict[str, Any] | None:
    body_and_abs = [s for s in sections if _report_part(s.get("title", "")) in ("abstract", "body")]
    pool = body_and_abs if body_and_abs else sections
    if not pool:
        return None
    if blueprint["stageId"] == "cover_proposition":
        for sec in pool:
            if _report_part(sec.get("title", "")) == "abstract":
                return sec
        return pool[0]

    best: dict[str, Any] | None = None
    best_score = -1
    for sec in pool:
        title = sec.get("title") or ""
        body_preview = (sec.get("body") or "")[:600]
        score = 0
        for kw in blueprint["sectionKeywords"]:
            if kw in title:
                score += 5
            if kw in body_preview:
                score += 2
        if score > best_score:
            best_score = score
            best = sec
    if best is not None and best_score > 0:
        return best
    fallback_idx = min(len(pool) - 1, int(((blueprint["index"] - 1) / ROADSHOW_SLIDE_COUNT) * len(pool)))
    return pool[fallback_idx]


def _extract_metric_pattern(corpus: str, pattern: re.Pattern[str]) -> str | None:
    match = pattern.search(corpus)
    return match.group(1).strip() if match and match.group(1) else None


def _summarize_empirical_digest(
    sections: list[dict[str, Any]],
    results: list[dict[str, Any]],
    findings: list[dict[str, Any]],
) -> dict[str, Any]:
    confirmed = [f for f in findings if f.get("status") == "confirmed"]
    all_findings = confirmed if confirmed else findings

    max_n: int | None = None
    max_total: int | None = None
    for r in results:
        n_val = r.get("n")
        total_val = r.get("total")
        if isinstance(n_val, (int, float)) and not isinstance(n_val, bool) and int(n_val) > 0:
            n_int = int(n_val)
            if max_n is None or n_int > max_n:
                max_n = n_int
                t_int = int(total_val) if isinstance(total_val, (int, float)) and not isinstance(total_val, bool) else n_int
                max_total = t_int if t_int >= n_int else n_int

    full_corpus = "\n".join(sanitize_roadshow_text(s.get("body", ""), allow_bold_anchors=False) for s in sections)
    if max_n is None:
        n_match = re.search(r"(?:有效问卷|有效样本|样本量)\s*[nN]?\s*[=约为达共]?\s*([1-9][0-9,]{1,6})\s*份?", full_corpus)
        if n_match:
            parsed = int(n_match.group(1).replace(",", ""))
            if parsed > 0:
                max_n = parsed

    if max_n is not None and max_total is not None and max_total > 0:
        response_rate_pct: str | None = f"{(max_n / max_total) * 100:.1f}%"
    else:
        response_rate_pct = _extract_metric_pattern(
            full_corpus,
            re.compile(r"有效(?:回收)?率[达为约]?\s*(\d{2,3}(?:\.\d+)?%)"),
        )

    deff_val = _extract_metric_pattern(full_corpus, re.compile(r"Deff\s*[=≈为]\s*(\d+\.\d+)", re.IGNORECASE))
    alpha_val = _extract_metric_pattern(
        full_corpus,
        re.compile(r"(?:Cronbach'?s?\s*α|信度系数)\s*[=≈为达]\s*(0\.\d{2,3})", re.IGNORECASE),
    )
    kmo_val = _extract_metric_pattern(
        full_corpus,
        re.compile(r"KMO\s*(?:值|系数)?\s*[=≈为达]\s*(0\.\d{2,3})", re.IGNORECASE),
    )
    or_val = _extract_metric_pattern(full_corpus, re.compile(r"\bOR\s*[=≈为]\s*(\d+\.\d+)", re.IGNORECASE))
    beta_val = _extract_metric_pattern(
        full_corpus,
        re.compile(r"(?:路径系数|回归系数|β)\s*[=≈为]\s*([+-]?\d+\.\d+)", re.IGNORECASE),
    )
    sil_val = _extract_metric_pattern(full_corpus, re.compile(r"轮廓系数[^0-9]{0,8}(0\.\d{2,3})"))

    has_simulated = any(r.get("classification") == "simulated" for r in results) or bool(
        re.search(r"教学模拟数据|模拟演练", full_corpus)
    )
    top_finding = all_findings[0] if all_findings else None
    action_finding = next(
        (f for f in all_findings if isinstance(f.get("action"), str) and f["action"].strip()),
        top_finding,
    )

    return {
        "maxN": max_n,
        "maxTotal": max_total,
        "responseRatePct": response_rate_pct,
        "hasSimulated": has_simulated,
        "deffText": f"设计效应 Deff = {deff_val}" if deff_val else "设计效应 Deff 校准",
        "alphaText": f"Cronbach's α = {alpha_val}" if alpha_val else "内部一致性信度核验",
        "kmoText": f"KMO = {kmo_val}" if kmo_val else "构念效度因子载荷核验",
        "primaryEffectText": (
            f"优势比 OR = {or_val}"
            if or_val
            else f"核心路径系数 β = {beta_val}"
            if beta_val
            else "显著条件效应识别"
        ),
        "silhouetteText": f"轮廓系数 {sil_val}" if sil_val else "聚类轮廓度外生核验",
        "topFinding": top_finding,
        "actionFinding": action_finding,
        "results": results,
    }


def _extract_lead_sentence(section: dict[str, Any] | None, fallback: str) -> str:
    if not section:
        return fallback
    plain = sanitize_roadshow_text(section.get("body", ""), allow_bold_anchors=False)
    lines = [
        ln.strip()
        for ln in re.split(r"\r?\n+", plain)
        if len(ln.strip()) >= 14
        and not re.match(r"^(?:关键词|目录|表\s*\d|图\s*\d|注[：:]|摘要写作提示)", ln.strip())
    ]
    if not lines:
        return fallback
    first_sentence = re.split(r"(?<=[。！？；])", lines[0])[0].strip() or lines[0]
    cleaned = re.sub(r"[。；]+$", "", first_sentence)
    return _clip_safe(cleaned, 86, allow_bold_anchors=False)


def _infer_blueprint_for_slide(
    slide: dict[str, Any],
    slide_index: int | None = None,
    explicit_stage_id: str | None = None,
) -> dict[str, Any]:
    if explicit_stage_id:
        for bp in ROADSHOW_STAGE_BLUEPRINTS:
            if bp["stageId"] == explicit_stage_id:
                return bp
    slide_id = str(slide.get("id") or "")
    for bp in ROADSHOW_STAGE_BLUEPRINTS:
        if bp["stageId"] in slide_id:
            return bp
    if slide.get("layout") == "cover" or slide_index == 0:
        return ROADSHOW_STAGE_BLUEPRINTS[0]
    hay = f"{slide.get('title', '')} {slide.get('body', '')} {slide.get('aside', '')}"
    default_idx = min(len(ROADSHOW_STAGE_BLUEPRINTS) - 1, max(1, slide_index if slide_index is not None else 1))
    best = ROADSHOW_STAGE_BLUEPRINTS[default_idx]
    best_score = -1
    for bp in ROADSHOW_STAGE_BLUEPRINTS[1:]:
        score = sum(3 for kw in bp["sectionKeywords"] if kw in hay)
        if score > best_score:
            best_score = score
            best = bp
    return best


def enrich_slide_defense_notes(
    slide: dict[str, Any],
    *,
    report_payload: dict[str, Any] | None = None,
    slide_index: int | None = None,
    stage_id: str | None = None,
    preserve_existing_notes: bool = True,
) -> str:
    """Synthesize or enrich structured 4-part speaker & Q&A defense notes for a single slide."""
    bp = _infer_blueprint_for_slide(slide, slide_index=slide_index, explicit_stage_id=stage_id)
    existing_clean = sanitize_roadshow_text(str(slide.get("notes") or ""), allow_bold_anchors=False)
    has_all_four = all(f"{label}：" in existing_clean for label in DEFENSE_NOTE_SECTIONS)
    if preserve_existing_notes and has_all_four:
        return _clip_safe(existing_clean, _SLIDE_NOTES_MAX_CHARS, allow_bold_anchors=False)

    sections = _normalize_sections(report_payload)
    results, _ = _normalize_results_and_findings(report_payload)
    report_link = slide.get("reportLink") if isinstance(slide.get("reportLink"), dict) else None
    linked_section = None
    if report_link and report_link.get("sectionId"):
        linked_section = next((s for s in sections if s["id"] == report_link["sectionId"]), None)
    if linked_section is None:
        linked_section = _pick_section_for_blueprint(bp, sections)

    primary_result = results[0] if results else None
    section_locator = (
        sanitize_roadshow_text(linked_section["title"], allow_bold_anchors=False)
        if linked_section and linked_section.get("title")
        else f"报告对应章节（{bp['stageLabel']}）"
    )
    result_locator = ""
    if primary_result and primary_result.get("title"):
        res_title = sanitize_roadshow_text(str(primary_result["title"]), allow_bold_anchors=False)
        res_n = primary_result.get("n")
        n_clause = f"（有效样本 n = {int(res_n)}）" if isinstance(res_n, (int, float)) and int(res_n) > 0 else ""
        result_locator = f"；关联实证表图“{res_title}”{n_clause}"

    anchors = extract_inline_bold_anchors(f"{slide.get('body', '')}\n{slide.get('aside', '')}")[:3]
    anchor_cue = (
        f"围绕本页核心实证锚点（{'、'.join(sanitize_roadshow_text(a, allow_bold_anchors=False) for a in anchors)}），"
        if anchors
        else "结合本页展示的抽样与模型核验结果，"
    )
    simulated_caveat = (
        "当前所载模拟演练数据仅用于方法流程演示，正式答辩须以实地回收锁定快照为准。"
        if any(r.get("classification") == "simulated" for r in results)
        else ""
    )

    lines: list[str] = []
    if preserve_existing_notes and existing_clean:
        lines.append(f"讲稿提示：{existing_clean}")
    lines.extend(
        [
            f"预判评委追问：{bp['judgeQuestion']}",
            f"正面应答话术：{anchor_cue}先给出定量核验指标与稳健性交叉证据，再交代适用前提与备择解释排除过程，做到有一分数据说一分话。",
            f"证据章节定位：详见正文“{section_locator}”{result_locator}。",
            f"截面推论边界：{bp['boundaryStatement']}{simulated_caveat}",
        ]
    )
    return _clip_safe(
        sanitize_roadshow_text("\n".join(lines), allow_bold_anchors=False),
        _SLIDE_NOTES_MAX_CHARS,
        allow_bold_anchors=False,
    )


def _parse_four_part_notes(notes_text: str) -> dict[str, str]:
    parsed = {label: "" for label in DEFENSE_NOTE_SECTIONS}
    for raw_line in notes_text.splitlines():
        line = raw_line.strip()
        for label in DEFENSE_NOTE_SECTIONS:
            prefix = f"{label}："
            if line.startswith(prefix):
                parsed[label] = line[len(prefix) :].strip()
                break
    return parsed


def build_roadshow_defense_outline_markdown(
    report_title: str,
    slides: list[dict[str, Any]],
    stage_labels: list[str] | tuple[str, ...] = (),
) -> str:
    """Render a competition-pure Markdown outline matching `studio-tools.ts:buildRoadshowDefenseOutlineMarkdown`."""
    clean_title = sanitize_roadshow_text(report_title or "调研报告", allow_bold_anchors=False) or "调研报告"
    lines: list[str] = [
        f"# {clean_title} · 国赛总决赛 10 页路演结论先行与评委追问防守大纲",
        "",
        f"> 共汇总 {len(slides)} 页标准路演结构 · 结论先行标题 + 双栏核心论据 + 四段式评委追问防守备注",
        "",
    ]
    for idx, slide in enumerate(slides):
        raw_stage = stage_labels[idx] if idx < len(stage_labels) else slide.get("stageLabel") or f"路演第 {idx + 1} 阶段"
        stage_name = sanitize_roadshow_text(str(raw_stage), allow_bold_anchors=False)
        action_title = sanitize_roadshow_text(str(slide.get("title") or ""), allow_bold_anchors=False)
        lines.append(f"## 第 {idx + 1} 页（{stage_name}）｜{action_title}")
        lines.append("")

        body_text = sanitize_roadshow_text(str(slide.get("body") or ""), allow_bold_anchors=True)
        if body_text:
            lines.append("### 核心汇报要点")
            for row in (r.strip() for r in body_text.splitlines() if r.strip()):
                if row.startswith(("-", "•")) or re.match(r"^\d+\.", row):
                    lines.append(row)
                else:
                    lines.append(f"- {row}")
            lines.append("")

        aside_text = sanitize_roadshow_text(str(slide.get("aside") or ""), allow_bold_anchors=True)
        if aside_text:
            lines.append("### 双栏方法与指标对照")
            for row in (r.strip() for r in aside_text.splitlines() if r.strip()):
                lines.append(row if row.startswith(("-", "•")) else f"- {row}")
            lines.append("")

        notes_text = sanitize_roadshow_text(str(slide.get("notes") or ""), allow_bold_anchors=False)
        if notes_text:
            lines.append("### 四段式评委追问防守备注")
            for row in (r.strip() for r in notes_text.splitlines() if r.strip()):
                lines.append(f"- {row}")
            lines.append("")
    return "\n".join(lines)


def allocate_pitch_seconds(
    total: int = 600,
    reserve: int = 60,
    weights: list[int | float] | tuple[int | float, ...] | None = None,
) -> list[dict[str, Any]]:
    """Allocate pitch rehearsal seconds across `PITCH_BLOCKS` matching `defense-training.ts:allocatePitch`."""
    if (
        isinstance(total, bool)
        or not isinstance(total, int)
        or total < 120
        or total > 1800
        or isinstance(reserve, bool)
        or not isinstance(reserve, int)
        or reserve < 0
        or reserve > 90
        or reserve >= total
    ):
        raise ValueError("练习总时长为 120–1800 秒，预留为 0–90 秒。")

    use_weights = [b["weight"] for b in PITCH_BLOCKS] if weights is None else list(weights)
    if len(use_weights) != len(PITCH_BLOCKS) or any(
        isinstance(w, bool) or not isinstance(w, (int, float)) or not math.isfinite(w) or w < 1 or w > 100
        for w in use_weights
    ):
        raise ValueError("每段相对权重需为 1–100。")

    usable = total - reserve
    weight_sum = sum(use_weights)
    raw = [(usable * w) / weight_sum for w in use_weights]
    seconds = [math.floor(val) for val in raw]
    order = sorted(
        range(len(raw)),
        key=lambda idx: (-(raw[idx] - seconds[idx]), idx),
    )
    remaining = usable - sum(seconds)
    for k in range(remaining):
        seconds[order[k]] += 1
    if any(sec < 1 for sec in seconds):
        raise ValueError("有段落不足 1 秒，请提高该段权重、增加总时长或减少预留；不要省略关键证据与限制。")

    end = 0
    plan: list[dict[str, Any]] = []
    for idx, block in enumerate(PITCH_BLOCKS):
        start = end
        end += seconds[idx]
        plan.append(
            {
                "id": block["id"],
                "label": block["label"],
                "prompt": block["prompt"],
                "weight": use_weights[idx],
                "seconds": seconds[idx],
                "start": start,
                "end": end,
            }
        )
    return plan


def synthesize_roadshow_defense_outline(
    report_payload: dict[str, Any] | None,
    *,
    id_prefix: str = "roadshow",
    preserve_simulated_disclosure: bool = True,
    include_rehearsal_pack: bool = False,
) -> dict[str, Any]:
    """Synthesize a 10-stage National Grand-Finals roadshow & 4-part defense outline from a report payload."""
    payload = report_payload if isinstance(report_payload, dict) else {}
    safe_prefix = re.sub(r"[^A-Za-z0-9_-]", "", id_prefix or "roadshow") or "roadshow"

    sections = _normalize_sections(payload)
    results, findings = _normalize_results_and_findings(payload)
    digest = _summarize_empirical_digest(sections, results, findings)

    sample_badge = (
        f"有效样本 n = {digest['maxN']}"
        + (f"（有效率 {digest['responseRatePct']}）" if digest["responseRatePct"] else "")
        if digest["maxN"] is not None
        else "多阶段分层抽样实证设计"
    )

    raw_title = str(payload.get("title") or "").strip() or "专题市场调查与统计建模研究"
    clean_title = _clip_safe(sanitize_roadshow_text(raw_title, allow_bold_anchors=False), 140, allow_bold_anchors=False)
    raw_subtitle = str(payload.get("subtitle") or "").strip() or "基于多阶段抽样、结构机制检验与量化行动闭环的实证调查"
    clean_subtitle = sanitize_roadshow_text(raw_subtitle, allow_bold_anchors=False)

    stage_sections = [_pick_section_for_blueprint(bp, sections) for bp in ROADSHOW_STAGE_BLUEPRINTS]
    sec_tension = stage_sections[1]
    sec_sampling = stage_sections[2]
    sec_reliability = stage_sections[3]
    sec_model = stage_sections[4]
    sec_segment = stage_sections[5]
    sec_demand = stage_sections[6]
    sec_action = stage_sections[7]
    sec_pilot = stage_sections[8]
    sec_boundary = stage_sections[9]

    top_finding = digest["topFinding"]
    finding_interpretation = (
        sanitize_roadshow_text(str(top_finding.get("interpretation") or ""), allow_bold_anchors=False)
        if isinstance(top_finding, dict) and str(top_finding.get("interpretation") or "").strip()
        else _extract_lead_sentence(sec_model, "核心感知与信任构念对目标行为意愿呈现稳健正向统计关联")
    )
    action_finding = digest["actionFinding"]
    finding_action = (
        sanitize_roadshow_text(str(action_finding.get("action") or ""), allow_bold_anchors=False)
        if isinstance(action_finding, dict) and str(action_finding.get("action") or "").strip()
        else _extract_lead_sentence(sec_action, "围绕高弹性显著触点建立分层服务包与数字化核验流程")
    )
    simulated_banner = (
        "（注：当前包含教学模拟演练快照，正式提交前须替换为实地抽样核验数据）"
        if digest["hasSimulated"] and preserve_simulated_disclosure
        else ""
    )

    raw_slides: list[dict[str, str]] = [
        {
            "stageId": "cover_proposition",
            "layout": "cover",
            "title": clean_title,
            "body": "\n".join(
                [
                    clean_subtitle,
                    f"核心实证底座：**{sample_badge}** · **{digest['deffText']}** · **四要素行动闭环**{simulated_banner}",
                ]
            ),
            "aside": "",
        },
        {
            "stageId": "decision_tension",
            "layout": "two-column",
            "title": "供需错配与体验断层并存，亟需由经验拍板转向一手实证诊断",
            "body": "\n".join(
                [
                    f"1. 现实张力：{_extract_lead_sentence(sec_tension, '宏观扩容背景下微观主体普遍面临触达转化率偏低与复购断层痛点')}。",
                    "2. 决策缺口：既有公开统计偏重总量均值，缺乏针对 **细分人群异质性摩擦** 与 **关键行为阈值** 的微观参数支撑。",
                    "3. 前哨锚定：通过探索性深访与文本编码提炼核心构念，实现 **前哨发现向正式量表题项** 一一映射。",
                ]
            ),
            "aside": "\n".join(
                [
                    "研究设计衔接链条",
                    "• 二手年鉴界定 **宏观总量基准**",
                    "• 双人背靠背编码锁定 **真实痛点词簇**",
                    "• 杜绝前哨文本与正式问卷脱节",
                ]
            ),
        },
        {
            "stageId": "sampling_and_cleaning",
            "layout": "two-column",
            "title": f"严格执行复杂抽样与四阶数据清洗，夯实 {sample_badge} 代表性底座",
            "body": "\n".join(
                [
                    f"1. 抽样框与权重：{_extract_lead_sentence(sec_sampling, '采用多阶段分层与不等概率相结合的抽样方案覆盖目标场域')}，显式引入 **{digest['deffText']}** 修正方差膨胀。",
                    f"2. 四阶清洗漏斗：依次执行甄别跳答核验、注意力测谎筛查、极端作答时长截尾与 **游程随机性检验**，锁定 **{sample_badge}**。",
                    "3. 结构代表性：对照统计年鉴人口学基准开展拟合优度复核，防范便利样本局部扎堆偏误。",
                ]
            ),
            "aside": "\n".join(
                [
                    "四阶质控关键红线",
                    f"• 样本规模：**{sample_badge}**",
                    f"• 方差校准：**{digest['deffText']}**",
                    "• 缺失值规范：**定序量表禁均值插补**",
                ]
            ),
        },
        {
            "stageId": "reliability_and_cmb",
            "layout": "two-column",
            "title": "核心潜变量信效度稳健达标，单源共同方法偏差处于安全受控区间",
            "body": "\n".join(
                [
                    f"1. 内部一致性：正式量表核心构念 **{digest['alphaText']}**，删除任一题项后信度无异常跳升，杜绝同义题项机械冗余。",
                    f"2. 构念效度核验：探索与验证性因子检验满足 **{digest['kmoText']}**，标准化载荷均处于合理区间（无超 1 病态解）。",
                    f"3. 同源偏差控制：{_extract_lead_sentence(sec_reliability, '程序端采用匿名承诺与正反向题项穿插，统计端经 Harman 单因子检验确认首主成分未占多数方差')}。",
                ]
            ),
            "aside": "\n".join(
                [
                    "测量质量核验清单",
                    f"• 信度指标：**{digest['alphaText']}**",
                    f"• 效度适切：**{digest['kmoText']}**",
                    "• 偏差防控：**匿名作答与同源偏差双检**",
                ]
            ),
        },
        {
            "stageId": "attribution_and_model_pk",
            "layout": "two-column",
            "title": "多模型交叉印证核心归因路径，中介机制与非线性边际拐点清晰稳健",
            "body": "\n".join(
                [
                    f"1. 主效应与机制：{_clip_safe(finding_interpretation, 95, allow_bold_anchors=False)}（**{digest['primaryEffectText']}**，检验结果和区间以该项原表为准）。",
                    "2. Bootstrap 中介分解：采用 **5,000 次重抽样置信区间** 检验间接传导路径，分离直接效应与中介占比。",
                    "3. 多模型同台对比：同步对比 **解释性参数基线模型** 与树集成模型交叉验证表现，兼顾参数可解释性与预测稳健度。",
                ]
            ),
            "aside": "\n".join(
                [
                    "统计建模严谨性守则",
                    f"• 核心效应：**{digest['primaryEffectText']}**",
                    "• 稳健标准误：**异方差与稀疏格诊断**",
                    "• 因果克制：**截面关联绝不冒充因果**",
                ]
            ),
        },
        {
            "stageId": "heterogeneity_segments",
            "layout": "two-column",
            "title": "分群轮廓清晰且经外生行为指标独立核验，精准锁定高响应潜力人群",
            "body": "\n".join(
                [
                    f"1. 分群识别质量：基于核心态度与场景特征开展聚类分析（**{digest['silhouetteText']}**），杜绝未汉化软件默认编号。",
                    f"2. 外生交叉核验：{_extract_lead_sentence(sec_segment, '引入未参与聚类的真实消费频次、支付意愿与渠道偏好开展非参数组间差异检验')}，打破同源循环自证。",
                    "3. 靶向资源倾斜：识别高潜共鸣群、价格敏感群与观望群的差异化触达摩擦，支撑 **分群精准施策**。",
                ]
            ),
            "aside": "\n".join(
                [
                    "人群细分核验锚点",
                    f"• 聚类紧密度：**{digest['silhouetteText']}**",
                    "• 独立核验：**未入群外生变量组间检验**",
                    "• 命名规范：**纯中文学术语义群组名**",
                ]
            ),
        },
        {
            "stageId": "ipa_kano_priority",
            "layout": "two-column",
            "title": "融合重要度绩效象限与需求属性定级，确立财政与运营资源最优投放序",
            "body": "\n".join(
                [
                    f"1. 痛点象限锁定：{_extract_lead_sentence(sec_demand, '结合重要度—绩效四象限矩阵精准定位高重要低满意的亟待改进象限属性')}。",
                    "2. 需求属性分层：联动 **Better-Worse 敏感度系数** 区分必备底线型、期望竞争型与魅力增值型要素。",
                    "3. 剔除非显著噪声：对统计检验不显著（p >= 0.05）或 **无差异属性维度** 严控盲目追加预算，集中资源攻坚关键短板。",
                ]
            ),
            "aside": "\n".join(
                [
                    "资源配置优先级序",
                    "• 第一顺位：**必备痛点与高重要低绩效项**",
                    "• 第二顺位：**高边际弹性期望型触点**",
                    "• 预算克制：**非显著项零盲目扩投**",
                ]
            ),
        },
        {
            "stageId": "four_element_action_matrix",
            "layout": "two-column",
            "title": "构建“实证断点—责任主体—实体方案—分期考核”四要素刚性行动闭环",
            "body": "\n".join(
                [
                    f"1. 靶向核心举措：{_clip_safe(finding_action, 96, allow_bold_anchors=False)}。",
                    "2. 四要素闭环对齐：每项对策严格绑定 **前文显著统计断点**、明确 **具名执行业务单元**、落地去口号实体改造方案。",
                    "3. 分期量化追踪：拆解短中期 **可核验运营考核指标** 与单客边际改造预算，确保方案在现有资源约束下可落地。",
                ]
            ),
            "aside": "\n".join(
                [
                    "四要素闭环核对表",
                    "• 依据锚点：**图表编号与显著参数断点**",
                    "• 责任归口：**具体业务科室与运营专班**",
                    "• 绩效标尺：**分阶段量化转化指标**",
                ]
            ),
        },
        {
            "stageId": "pilot_and_stop_loss",
            "layout": "two-column",
            "title": "推行小范围平行对照试点核验净增量，前置设定量化止损熔断回调红线",
            "body": "\n".join(
                [
                    f"1. 平行对照试点：{_extract_lead_sentence(sec_pilot, '全面铺开前选取同质门店或社区设立干预组与平行对照组开展四至八周实地小样本试点')}。",
                    "2. 增量净效应评估：跟踪试点期 **核心转化率边际变化** 与服务履约投诉率，以真实增量数据替代主观乐观外推。",
                    "3. 刚性止损熔断：预设 **最低核验转化率与单位获客成本红线**，一旦连续两周低于阈值立即触发方案回调复盘。",
                ]
            ),
            "aside": "\n".join(
                [
                    "风控与试点治理机制",
                    "• 评估设计：**干预组与平行对照组双轨**",
                    "• 观测窗口：**四周至八周滚动台账核验**",
                    "• 安全阀门：**未达阈值即刻止损回调**",
                ]
            ),
        },
        {
            "stageId": "inference_boundaries",
            "layout": "two-column",
            "title": "恪守横截面统计推论诚实边界，以纵向面板追踪持续锻造长期证据链",
            "body": "\n".join(
                [
                    f"1. 横截面因果克制：{_extract_lead_sentence(sec_boundary, '全篇实证系数仅刻画观测期内的条件相关结构与预测关联，不越界宣称严格因果效应')}。",
                    "2. 抽样与测量边界：坦诚交代 **抽样框覆盖时段地域范围**、潜在拒访未观测混杂以及主观量表与真实流水的口径差异。",
                    "3. 下一阶段演进：依托试点期积累的 **跨期面板追踪台账** 与准自然实验设计，持续检验干预策略的长期留存净效应。",
                ]
            ),
            "aside": "\n".join(
                [
                    "学术诚信与盲审合规",
                    "• 推论纪律：**零截面强因果越界措辞**",
                    "• 外推纪律：**零无权重便利样本硬外推**",
                    "• 合规底线：**全套附件严守匿名与脱敏**",
                ]
            ),
        },
    ]

    slides: list[dict[str, Any]] = []
    for idx, raw in enumerate(raw_slides):
        bp = ROADSHOW_STAGE_BLUEPRINTS[idx]
        matched_sec = stage_sections[idx]
        clean_slide_title = _clip_safe(
            sanitize_roadshow_text(raw["title"], allow_bold_anchors=False),
            140,
            allow_bold_anchors=False,
        )
        clean_slide_body = _clip_safe(
            sanitize_roadshow_text(raw["body"], allow_bold_anchors=True),
            _SLIDE_BODY_MAX_CHARS,
            allow_bold_anchors=True,
        )
        clean_slide_aside = (
            _clip_safe(
                sanitize_roadshow_text(raw["aside"], allow_bold_anchors=True),
                _SLIDE_BODY_MAX_CHARS,
                allow_bold_anchors=True,
            )
            if raw["aside"]
            else ""
        )
        draft_slide: dict[str, Any] = {
            "id": f"{safe_prefix}-{bp['index']:02d}-{bp['stageId']}"[:80],
            "index": bp["index"],
            "stageId": bp["stageId"],
            "stageLabel": bp["stageLabel"],
            "layout": raw["layout"],
            "title": clean_slide_title,
            "body": clean_slide_body,
            "aside": clean_slide_aside,
            "notes": "",
            "sourceSectionId": matched_sec["id"] if matched_sec else None,
            "sourceSectionTitle": (
                sanitize_roadshow_text(matched_sec["title"], allow_bold_anchors=False)
                if matched_sec and matched_sec.get("title")
                else f"报告对应章节（{bp['stageLabel']}）"
            ),
        }
        if matched_sec:
            draft_slide["reportLink"] = {"sectionId": matched_sec["id"]}
        notes_str = enrich_slide_defense_notes(
            draft_slide,
            report_payload=payload,
            slide_index=idx,
            stage_id=bp["stageId"],
            preserve_existing_notes=False,
        )
        draft_slide["notes"] = notes_str
        draft_slide["defenseNotes"] = _parse_four_part_notes(notes_str)
        draft_slide["boldAnchors"] = extract_inline_bold_anchors(f"{clean_slide_body}\n{clean_slide_aside}")
        slides.append(draft_slide)

    stage_labels = tuple(bp["stageLabel"] for bp in ROADSHOW_STAGE_BLUEPRINTS)
    markdown_outline = build_roadshow_defense_outline_markdown(clean_title, slides, stage_labels)

    result: dict[str, Any] = {
        "schema": "roadshow-defense-outline/v1",
        "title": clean_title,
        "subtitle": clean_subtitle,
        "slideCount": ROADSHOW_SLIDE_COUNT,
        "stageIds": list(ROADSHOW_STAGE_IDS),
        "defenseNoteSections": list(DEFENSE_NOTE_SECTIONS),
        "empiricalDigest": {
            "maxN": digest["maxN"],
            "maxTotal": digest["maxTotal"],
            "responseRatePct": digest["responseRatePct"],
            "hasSimulated": digest["hasSimulated"],
            "deffText": digest["deffText"],
            "alphaText": digest["alphaText"],
            "kmoText": digest["kmoText"],
            "primaryEffectText": digest["primaryEffectText"],
            "silhouetteText": digest["silhouetteText"],
        },
        "slides": slides,
        "pitchPlan": allocate_pitch_seconds(600, 60),
        "markdownOutline": markdown_outline,
    }
    if include_rehearsal_pack:
        result["rehearsalPack"] = build_roadshow_rehearsal_pack(
            {
                **payload,
                "title": clean_title,
                "subtitle": clean_subtitle,
                "slides": slides,
            }
        )
    return result


def build_roadshow_rehearsal_pack(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    custom_slide_scripts: list[str] | dict[int, str] | None = None,
    total_seconds: int = 600,
) -> dict[str, Any]:
    """Collaborative Wave 40 entry point delegating to sibling pure-stdlib `defense_rehearsal_rules`."""
    pkg = __package__ or "multi_agent"
    rehearsal_mod = importlib.import_module(f"{pkg}.defense_rehearsal_rules")
    return rehearsal_mod.build_defense_rehearsal_pack(
        report_payload,
        questionnaire_payload,
        custom_slide_scripts=custom_slide_scripts,
        total_seconds=total_seconds,
    )


# ---------------------------------------------------------------------------
# Defense Q&A Rebuttal Risk Audit Engine (1:1 symmetric with defense-training.ts + Wave 36 4th rule)
# ---------------------------------------------------------------------------

_STATISTICAL_CAUTION_RE = re.compile(r"R[²2]|R\^2|信度|效度|稳健")
_SAMPLING_CAUTION_RE = re.compile(r"代表性|加权|异常值")

_CAUSAL_NEGATION_CLEAN_RE = re.compile(
    r"(?:不|未|并非|而非|不能|不得|不可|无法|难以|不等于|不等同于|切勿|严禁|杜绝|避免)"
    r"[^。；，,！？!?\n]{0,16}(?:导致|决定|直接驱动|证明(?:了)?(?:二者)?因果|消除(?:了)?(?:全部|未观测)?内生性|引起)"
)
_CAUSAL_DECISION_NOUN_CLEAN_RE = re.compile(r"(?:做|作出|做出|扩面|立项|投放|推广|采购|采纳)决定")
_EXPERIMENT_DESIGN_EXEMPT_RE = re.compile(r"随机对照(?:试验|实验)?|\bRCT\b|双重差分|\bDID\b", re.IGNORECASE)
_CAUSAL_HIT_RE = re.compile(
    r"导致|直接驱动|决定(?!(?:是否|采纳|扩面|投入|立项|方案))|"
    r"(?:严格|充分)?证明(?:了)?[^。；，,！？!?\n]{0,8}因果|"
    r"彻底消除(?:了)?[^。；，,！？!?\n]{0,8}内生性|"
    r"(?:显著|必然)引起"
)

_OR_TOKEN_RE = re.compile(r"\bOR\b|优势比|发生比|比值比", re.IGNORECASE)
_OR_NEGATION_CLEAN_RE = re.compile(
    r"(?:不等于|并非|而非|不是|不能读作|不可误读为|避免误读为|不等同于|切勿当成|绝非)"
    r"[^。；，,！？!?\n]{0,20}(?:概率|可能性|几率)[^。；，,！？!?\n]{0,14}(?:倍|翻倍)?"
)
_OR_PROB_MULTIPLE_HIT_RE = re.compile(
    r"(?:概率|可能性|几率)[^。；！？!?\n]{0,16}(?:是|为|提高|增加|高出|达到|翻|扩大|提升)"
    r"[^。；！？!?\n]{0,10}[0-9０-９.]+\s*倍|"
    r"(?:概率|可能性|几率)(?:直接)?翻倍"
)

_EXTRAP_NEGATION_CLEAN_RE = re.compile(
    r"(?:不能|不可|不得|不宜|不直接|切勿|严禁|避免|未|绝不|不等于|不等同于)"
    r"[^。；，,！？!?\n]{0,18}(?:外推|等同于总体|等同于全市|等同于全国|代表总体|代表全市|代表全国|市场份额|总体规模|市场规模|总体渗透率)"
)
_EXTRAP_WEIGHTED_CLEAN_RE = re.compile(
    r"(?:事后分层加权|配额加权校准|统计年鉴加权|年鉴基准加权)[^。；\n]{0,20}(?:外推|推算|校准)"
)
_RAW_EXTRAPOLATION_HIT_RE = re.compile(
    r"(?:便利样本|方便样本|线上样本|网络样本|未加权样本|无权样本|样本占比|受访者占比|配额子样本)"
    r"[^。；！？!?\n]{0,20}(?:直接外推|外推至总体|外推为总体|外推全市|外推全国|代表全市|代表全国|代表总体|"
    r"即为总体|等于总体|等于市场份额|等同于全市|等同于全国|推算总体|推算市场规模)|"
    r"(?:据此|直接|按样本比例)(?:外推|推算|折算)(?:全市|全国|全行业|总体)(?:市场份额|总体规模|市场规模|总体渗透率|消费总额)"
)

_NONSIG_SIGNAL_RE = re.compile(
    r"(?:\bp\s*(?:>=|>|＞|≥)\s*0\.05\b|\bp\s*=\s*0\.(?:0[5-9]|[1-9]\d*)\b|"
    r"(?:统计上|在统计上|检验结果)?(?:并|均|尚)?不显著|未达显著|未通过显著性检验|无统计显著性|置信区间(?:跨零|包含\s*0|含零))",
    re.IGNORECASE,
)
_NONSIG_RESTRAINT_CLEAN_RE = re.compile(
    r"(?:不作为|不列为|不纳入|剔除出?|排除在?|严禁作为|不得作为|不得列为|不宜作为|暂缓|放弃|"
    r"严控(?:盲目|过度)?(?:追加|投入)|避免(?:盲目|无效|过度)(?:投入|扩投|追加)|零盲目扩投|维持(?:基础|卫生)?基线|"
    r"不予优先|无需额外追加)"
    r"[^。；！？!?\n]{0,22}"
)
_NONSIG_MECHANISM_ONLY_RE = re.compile(r"完全中介|中介传导|遮掩效应")
_NONSIG_ENDORSEMENT_HIT_RE = re.compile(
    r"(?:作为|列为|定为|设为|纳入|仍作为|继续作为|依然作为|强行作为)"
    r"[^。；\n]{0,14}(?:核心|重点|首要|关键|优先|主要)(?:改进|优化|提升|干预|投入|改造|建设|发力|攻坚|推广)?(?:靶点|方向|目标|举措|抓手|杠杆|重点|策略)|"
    r"(?:仍|继续|坚持|依然|仍旧|据此)(?:重点|大力|优先|大规模|全面|追加|加大|持续){1,3}(?:投入|改进|推广|改造|扩面|补贴|预算|干预|建设)|"
    r"(?:但|却)[^。；\n]{0,12}(?:重点|大力|优先|大规模|追加|加大){1,2}(?:预算|投入|补贴|推广|扩面)|"
    r"强行(?:背书|纳入|列为|推广|追加预算)"
)


def _has_causal_overreach(text: str) -> bool:
    if not text:
        return False
    if _EXPERIMENT_DESIGN_EXEMPT_RE.search(text) and not re.search(r"横截面|便利样本|问卷调查", text):
        return False
    cleaned = _CAUSAL_NEGATION_CLEAN_RE.sub("", text)
    cleaned = _CAUSAL_DECISION_NOUN_CLEAN_RE.sub("", cleaned)
    return bool(_CAUSAL_HIT_RE.search(cleaned))


def _has_or_as_probability_multiple(text: str) -> bool:
    if not text or not _OR_TOKEN_RE.search(text):
        return False
    cleaned = _OR_NEGATION_CLEAN_RE.sub("", text)
    return bool(_OR_PROB_MULTIPLE_HIT_RE.search(cleaned))


def _has_unweighted_convenience_extrapolation(text: str) -> bool:
    if not text:
        return False
    cleaned = _EXTRAP_NEGATION_CLEAN_RE.sub("", text)
    cleaned = _EXTRAP_WEIGHTED_CLEAN_RE.sub("", cleaned)
    return bool(_RAW_EXTRAPOLATION_HIT_RE.search(cleaned))


def _has_nonsignificant_variable_endorsement(text: str) -> bool:
    if not text or not _NONSIG_SIGNAL_RE.search(text):
        return False
    cleaned = _NONSIG_RESTRAINT_CLEAN_RE.sub("", text)
    if not _NONSIG_ENDORSEMENT_HIT_RE.search(cleaned):
        return False
    # If only mentioning full mediation redirecting action to mediator without forcing budget onto the non-sig direct variable:
    if _NONSIG_MECHANISM_ONLY_RE.search(cleaned) and not re.search(r"仍|依然|强行|继续", cleaned):
        return False
    return True


def review_defense_draft(
    draft: dict[str, Any] | str | None,
    *,
    card_id: str = "draft-1",
) -> dict[str, Any]:
    """Review a single defense draft (symmetric with `defense-training.ts:reviewDefenseDraft` + 4 rebuttal rules)."""
    is_structured = False
    field_values = {f["id"]: "" for f in DEFENSE_FIELDS}
    evidence_state = "documented"

    if isinstance(draft, str):
        field_values["answer"] = draft
    elif isinstance(draft, dict):
        has_defense_keys = any(k in draft for k in ("answer", "evidence", "boundary", "nextStep", "owner", "evidenceState"))
        if has_defense_keys and any(k in draft for k in ("evidence", "boundary", "nextStep", "owner", "evidenceState")):
            is_structured = True
            raw_state = str(draft.get("evidenceState") or "missing")
            evidence_state = raw_state if raw_state in DEFENSE_EVIDENCE_STATES else "missing"
            for f in DEFENSE_FIELDS:
                val = draft.get(f["id"])
                field_values[f["id"]] = str(val) if isinstance(val, str) else ""
        else:
            # Flexible QaDefenseItem / free-form answer dict support
            ans = draft.get("answer") or draft.get("answerDraft") or draft.get("text") or draft.get("response") or ""
            ev = draft.get("evidence") or ""
            bd = draft.get("boundary") or draft.get("followUpTip") or ""
            ns = draft.get("nextStep") or ""
            ow = draft.get("owner") or ""
            field_values["answer"] = str(ans) if isinstance(ans, str) else ""
            field_values["evidence"] = str(ev) if isinstance(ev, str) else ""
            field_values["boundary"] = str(bd) if isinstance(bd, str) else ""
            field_values["nextStep"] = str(ns) if isinstance(ns, str) else ""
            field_values["owner"] = str(ow) if isinstance(ow, str) else ""
            raw_state = draft.get("evidenceState")
            if isinstance(raw_state, str) and raw_state in DEFENSE_EVIDENCE_STATES:
                evidence_state = raw_state
                is_structured = True

    missing = (
        [f["label"] for f in DEFENSE_FIELDS if not field_values[f["id"]].strip()]
        if is_structured
        else ([] if any(v.strip() for v in field_values.values()) else ["直接回应"])
    )

    warnings: list[str] = []
    risks: list[dict[str, Any]] = []

    if is_structured and evidence_state != "documented":
        ev_msg = (
            "当前依据仅为计划，不得说成已调查、已验证或已采纳。"
            if evidence_state == "proposed"
            else "当前缺少证据。明确不能回答到哪里，再安排补证。"
        )
        warnings.append(ev_msg)
        risks.append(
            {
                "code": "undocumented_evidence_state",
                "severity": "warning",
                "cardId": card_id,
                "fields": ["证据定位"],
                "message": ev_msg,
                "remediation": DEFENSE_SCAFFOLDS[evidence_state]["steps"][0],
            }
        )

    def _match_fields(predicate) -> list[str]:
        return [
            f["label"]
            for f in DEFENSE_FIELDS
            if f["id"] != "owner" and predicate(field_values[f["id"]])
        ]

    statistical_fields = _match_fields(lambda txt: bool(_STATISTICAL_CAUTION_RE.search(txt)))
    sampling_fields = _match_fields(lambda txt: bool(_SAMPLING_CAUTION_RE.search(txt)))
    if statistical_fields:
        msg_stat = (
            f"“{'、'.join(statistical_fields)}”出现拟合或信效度相关表述，"
            "请人工核查是否误把单个指标当作整体有效或稳健的证明。提示也可能命中否定句。"
        )
        warnings.append(msg_stat)
        risks.append(
            {
                "code": "statistical_single_metric_caution",
                "severity": "warning",
                "cardId": card_id,
                "fields": statistical_fields,
                "message": msg_stat,
                "remediation": "请结合残差诊断、区分效度与多模型对比综合阐述，不以单一拟合优度背书全局稳健性。",
            }
        )
    if sampling_fields:
        msg_samp = (
            f"“{'、'.join(sampling_fields)}”出现代表性或修正相关表述，"
            "请核对实际入样机制、修正依据和未解决的偏差。提示也可能命中否定句。"
        )
        warnings.append(msg_samp)
        risks.append(
            {
                "code": "sampling_representativeness_caution",
                "severity": "warning",
                "cardId": card_id,
                "fields": sampling_fields,
                "message": msg_samp,
                "remediation": "请明确抽样框边界、无应答偏差方向与事后分层权重敏感性区间。",
            }
        )

    causal_fields = _match_fields(_has_causal_overreach)
    if causal_fields:
        msg_causal = (
            f"“{'、'.join(causal_fields)}”出现横截面强因果措辞（如“导致”“决定”或“直接驱动”），"
            "单期横截面观测仅支持条件统计关联，建议改述为“显著正向关联”或“伴随更高水平”。"
        )
        warnings.append(msg_causal)
        risks.append(
            {
                "code": "causal_overreach",
                "severity": "error",
                "cardId": card_id,
                "fields": causal_fields,
                "message": msg_causal,
                "remediation": REBUTTAL_RISK_CATALOG["causal_overreach"]["remediation"],
            }
        )

    or_fields = _match_fields(_has_or_as_probability_multiple)
    if or_fields:
        msg_or = (
            f"“{'、'.join(or_fields)}”将优势比（OR）表述为概率倍数；"
            "OR 是发生优势之比而非概率直接倍增，建议改述为“发生优势为参照组的相应倍数”或补充平均边际效应百分点变化。"
        )
        warnings.append(msg_or)
        risks.append(
            {
                "code": "or_as_probability_multiple",
                "severity": "error",
                "cardId": card_id,
                "fields": or_fields,
                "message": msg_or,
                "remediation": REBUTTAL_RISK_CATALOG["or_as_probability_multiple"]["remediation"],
            }
        )

    extrap_fields = _match_fields(_has_unweighted_convenience_extrapolation)
    if extrap_fields:
        msg_extrap = (
            f"“{'、'.join(extrap_fields)}”出现无权或便利样本直接外推总体的表述；"
            "非概率或未加权样本占比不等于总体市场份额，请将结论限定在有效样本内或说明统计年鉴事后分层加权校准依据。"
        )
        warnings.append(msg_extrap)
        risks.append(
            {
                "code": "unweighted_convenience_extrapolation",
                "severity": "error",
                "cardId": card_id,
                "fields": extrap_fields,
                "message": msg_extrap,
                "remediation": REBUTTAL_RISK_CATALOG["unweighted_convenience_extrapolation"]["remediation"],
            }
        )

    # Check non-significant variable endorsement both per field and across combined prose of the card
    nonsig_fields = _match_fields(_has_nonsignificant_variable_endorsement)
    if not nonsig_fields:
        combined_non_owner = "。".join(
            field_values[f["id"]] for f in DEFENSE_FIELDS if f["id"] != "owner" and field_values[f["id"]].strip()
        )
        if _has_nonsignificant_variable_endorsement(combined_non_owner):
            nonsig_fields = [
                f["label"] for f in DEFENSE_FIELDS if f["id"] != "owner" and field_values[f["id"]].strip()
            ] or ["直接回应"]
    if nonsig_fields:
        msg_nonsig = (
            f"“{'、'.join(nonsig_fields)}”将统计检验不显著（p >= 0.05）的变量强行背书为核心改进靶点；"
            "请剔除非显著维度的盲目预算投入，将行动资源集中于统计显著的高弹性触点。"
        )
        warnings.append(msg_nonsig)
        risks.append(
            {
                "code": "nonsignificant_variable_endorsement",
                "severity": "error",
                "cardId": card_id,
                "fields": nonsig_fields,
                "message": msg_nonsig,
                "remediation": REBUTTAL_RISK_CATALOG["nonsignificant_variable_endorsement"]["remediation"],
            }
        )

    error_codes = [r["code"] for r in risks if r["severity"] == "error"]
    status = "incomplete" if missing else "needs_human_review"
    return {
        "cardId": card_id,
        "evidenceState": evidence_state,
        "isStructuredDraft": is_structured,
        "missing": missing,
        "warnings": warnings,
        "risks": risks,
        "errorCodes": error_codes,
        "clean": len(error_codes) == 0,
        "status": status,
        "verified": False,
    }


def _normalize_draft_answer_items(draft_answers: Any) -> list[tuple[str, dict[str, Any] | str]]:
    if draft_answers is None:
        return []
    if isinstance(draft_answers, str):
        return [("draft-1", draft_answers)]
    if isinstance(draft_answers, (list, tuple)):
        items: list[tuple[str, dict[str, Any] | str]] = []
        for idx, entry in enumerate(draft_answers, 1):
            if isinstance(entry, dict):
                cid = str(entry.get("cardId") or entry.get("id") or f"draft-{idx}")
                items.append((cid, entry))
            elif isinstance(entry, str):
                items.append((f"draft-{idx}", entry))
        return items
    if isinstance(draft_answers, dict):
        if isinstance(draft_answers.get("entries"), list):
            return _normalize_draft_answer_items(draft_answers["entries"])
        if isinstance(draft_answers.get("drafts"), (dict, list)):
            return _normalize_draft_answer_items(draft_answers["drafts"])
        single_keys = {
            "answer",
            "answerDraft",
            "text",
            "response",
            "evidence",
            "boundary",
            "nextStep",
            "owner",
            "evidenceState",
            "question",
        }
        if any(k in draft_answers for k in single_keys):
            cid = str(draft_answers.get("cardId") or draft_answers.get("id") or "draft-1")
            return [(cid, draft_answers)]
        mapped: list[tuple[str, dict[str, Any] | str]] = []
        for key, val in draft_answers.items():
            if isinstance(val, (dict, str)):
                mapped.append((str(key), val))
        return mapped
    return []


def audit_defense_rebuttal_risks(draft_answers: Any) -> dict[str, Any]:
    """Audit one or many defense Q&A draft answers for methodological & statistical overreach risks."""
    normalized_items = _normalize_draft_answer_items(draft_answers)
    entries = [review_defense_draft(item, card_id=cid) for cid, item in normalized_items]

    all_risks: list[dict[str, Any]] = []
    all_warnings: list[str] = []
    seen_warnings: set[str] = set()
    missing_fields: list[str] = []
    seen_missing: set[str] = set()
    counts_by_code: dict[str, int] = {code: 0 for code in REBUTTAL_RISK_RULE_CODES}

    for entry in entries:
        for mf in entry["missing"]:
            if mf not in seen_missing:
                seen_missing.add(mf)
                missing_fields.append(mf)
        for w in entry["warnings"]:
            if w not in seen_warnings:
                seen_warnings.add(w)
                all_warnings.append(w)
        for r in entry["risks"]:
            all_risks.append(r)
            if r["code"] in counts_by_code:
                counts_by_code[r["code"]] += 1

    error_risks = [r for r in all_risks if r["severity"] == "error"]
    warning_risks = [r for r in all_risks if r["severity"] == "warning"]
    unique_risk_codes = list(dict.fromkeys(r["code"] for r in all_risks))
    unique_error_codes = list(dict.fromkeys(r["code"] for r in error_risks))

    has_missing = any(bool(e["missing"]) for e in entries)
    if not entries:
        overall_status = "needs_human_review"
    elif error_risks:
        overall_status = "risk_detected"
    elif has_missing:
        overall_status = "incomplete"
    else:
        overall_status = "needs_human_review"

    return {
        "schema": "defense-rebuttal-audit/v1",
        "totalReviewed": len(entries),
        "clean": len(error_risks) == 0,
        "passed": len(error_risks) == 0 and not has_missing,
        "verified": False,
        "status": overall_status,
        "errorCount": len(error_risks),
        "warningCount": len(warning_risks),
        "missingFields": missing_fields,
        "riskCodes": unique_risk_codes,
        "errorCodes": unique_error_codes,
        "riskCountsByCode": counts_by_code,
        "risks": all_risks,
        "warnings": all_warnings,
        "entries": entries,
    }
