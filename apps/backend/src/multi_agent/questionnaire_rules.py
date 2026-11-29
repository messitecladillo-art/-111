"""Top-level shared 12-dimension national-award questionnaire anti-bias & blind-review red-team engine.

Zero cross-role imports (`test_architecture.py` compliant). Supports both persisted
`questionnaire-design/v1` payloads (`questions: [...]`) and `SurveyAgent` intermediate/final
proposal shapes (`sections: [{questions: [...]}]`).
"""
from __future__ import annotations

import json
import math
import re
from typing import Any, Mapping

QUESTIONNAIRE_REDTEAM_SCHEMA = "questionnaire-redteam-audit/v1"
QUESTIONNAIRE_REDTEAM_ENGINE = "questionnaire-national-award-redteam/1"

QUESTIONNAIRE_REDTEAM_RULE_CODES: tuple[str, ...] = (
    "blind_review_preamble_leak",
    "pii_overcollection",
    "double_barreled_stem",
    "academic_jargon_in_stem",
    "numeric_bracket_overlap",
    "option_code_sequence_gap",
    "scale_polarity_inversion",
    "exposed_attention_trap_label",
    "missing_attention_check",
    "missing_or_late_screening",
    "multi_choice_routing_or_exclusive_conflict",
    "unpaired_kano_item",
)

RULE_METADATA: dict[str, dict[str, str]] = {
    "blind_review_preamble_leak": {
        "code": "blind_review_preamble_leak",
        "level": "blocker",
        "severity": "error",
        "category": "赛事合规与盲审",
        "title": "卷首语或题干暴露盲审身份线索",
        "remediation": "统一脱敏为某高校市场调研团队或大学生调研小组，删除具体院校、届别、年级、硕博身份及学校填空项。",
    },
    "pii_overcollection": {
        "code": "pii_overcollection",
        "level": "blocker",
        "severity": "error",
        "category": "研究伦理与隐私",
        "title": "匿名正卷过度采集个人敏感身份信息",
        "remediation": "匿名正卷剔除姓名、手机号、身份证号、精确门牌房号及代填人署名；确需抽奖回访须拆入独立卷尾链接。",
    },
    "double_barreled_stem": {
        "code": "double_barreled_stem",
        "level": "warning",
        "severity": "warn",
        "category": "测量效度与题干措辞",
        "title": "量表或评价题存在一题多问捆绑",
        "remediation": "遵循单一构念单维归因原则，将并列属性（如价格与包装、课程与师资）拆分为独立测量题项。",
    },
    "academic_jargon_in_stem": {
        "code": "academic_jargon_in_stem",
        "level": "warning",
        "severity": "warn",
        "category": "受访者认知负担",
        "title": "向受访者直接抛出学术缩写或免算指标",
        "remediation": "将理论模型与统计缩写转译为日常具体使用场景，涉及身体质量指数须分别采集身高与体重后在分析端换算。",
    },
    "numeric_bracket_overlap": {
        "code": "numeric_bracket_overlap",
        "level": "blocker",
        "severity": "error",
        "category": "选项互斥与编码",
        "title": "数值区间选项端点重叠或上下档包含冲突",
        "remediation": "采用互斥穷尽区间（如 18岁及以下、19-25岁、26-35岁，或显式注明不含上限端点），对齐统计年鉴分组口径。",
    },
    "option_code_sequence_gap": {
        "code": "option_code_sequence_gap",
        "level": "warning",
        "severity": "warn",
        "category": "数据字典与编码规范",
        "title": "选项编码跳档缺失或编号重复",
        "remediation": "按连续字母（A/B/C/D）或连续正整数（1/2/3/4）重排选项编码，确保无跳号与无重复码值。",
    },
    "scale_polarity_inversion": {
        "code": "scale_polarity_inversion",
        "level": "blocker",
        "severity": "error",
        "category": "量表锚点与计分方向",
        "title": "量表两端极性倒置或选项态度语义错序",
        "remediation": "统一采用低分负向至高分正向递增锚点（1=非常不满意 至 5=非常满意），核查比较级与原级语义严格单调递增。",
    },
    "exposed_attention_trap_label": {
        "code": "exposed_attention_trap_label",
        "level": "blocker",
        "severity": "error",
        "category": "数据质量控制",
        "title": "题干直接暴露测谎题或陷阱题字样",
        "remediation": "移除题干中的陷阱题或测谎题显式标注，改用自然指令遵从句式或低门槛常识题实施注意力核验。",
    },
    "missing_attention_check": {
        "code": "missing_attention_check",
        "level": "warning",
        "severity": "warn",
        "category": "数据质量控制",
        "title": "长量表缺少注意力核验质控题",
        "remediation": "当量表单题达到 8 道及以上时，建议在中段穿插 1 至 2 道指令遵从型或常识型注意力核验题。",
    },
    "missing_or_late_screening": {
        "code": "missing_or_late_screening",
        "level": "warning",
        "severity": "warn",
        "category": "甄别逻辑与分支路由",
        "title": "缺少前置甄别题或甄别顺序滞后于体验量表",
        "remediation": "将目标人群经历甄别置于主体体验量表之前，未体验受访者应分流至阻碍与潜在意愿分支后跳至背景题。",
    },
    "multi_choice_routing_or_exclusive_conflict": {
        "code": "multi_choice_routing_or_exclusive_conflict",
        "level": "blocker",
        "severity": "error",
        "category": "甄别逻辑与分支路由",
        "title": "多选题挂载冲突跳转或排他选项未标互斥",
        "remediation": "条件分支仅可依赖前置单选题或改为按项条件展开；多选题包含无或以上均无时须明确标注与其他选项互斥。",
    },
    "unpaired_kano_item": {
        "code": "unpaired_kano_item",
        "level": "blocker",
        "severity": "error",
        "category": "专项方法学契约",
        "title": "卡诺需求题正反向未成对或未用标准五档语义",
        "remediation": "每项功能严格成对设置具备（正向）与不具备（负向）双问，统一采用很满意、理应如此、无所谓、可以忍受、很不满意五档。",
    },
}

QUESTIONNAIRE_REDTEAM_RULES = RULE_METADATA

_OUTBOUND_BRACKET_MAP = str.maketrans({
    "【": "",
    "】": "",
    "「": "“",
    "」": "”",
    "『": "“",
    "』": "”",
})
_SIM_OR_DRAFT_BANNER_RE = re.compile(r"【[^】]{0,30}(?:教学示例|问卷设计草稿|教学模拟)[^】]*】")

_SCHOOL_STOP_PREFIX_RE = re.compile(
    r"^(?:在|对|于|向|到|从|由|把|将|给|和|与|及|等|各|多所|许多|不少|很多|部分|各类|各级|"
    r"所在|属地|重点|公办|民办|地方|本科|职业|衔接|结合|联合|依托|面向|覆盖|进入|来自|位于|"
    r"针对|围绕|通过|开展|包括|涉及|比如|例如|如|已|的|了|我们是|我是|本团队是|课题组来自)+"
)
_SCHOOL_GENERIC_TAIL_RE = re.compile(
    r"(?:许多|多所|不少|很多|部分|各类|各级|所在|属地|重点|公办|民办|地方|本科|衔接|结合|联合|"
    r"依托|面向|覆盖|进入|独立|普通|高等|知名|各大|各所|各|某+|哪[所家个]?|本|该|其|全市|全省|全国|该市|本市)$"
)
_BLIND_SCHOOL_RE = re.compile(
    r"(?!某某大学|某某学院|某某职业技术学校|某某职业技术学院|某某理工学院|某高校|某大学|某学院|某职业技术学校|某职业技术学院|"
    r"XX大学|xx大学|ＸＸ大学|双一流高校|重点高校|公办高校|民办高校|独立学院|老年大学|社区大学|社区学院)"
    r"[\u4e00-\u9fa5]{2,12}(?:大学|学院|职业技术学校|职业技术学院|专科学校|理工学院)(?!生|子|城|园|堂|科|习|教|里|中|内)"
)
_BLIND_COHORT_OR_EDITION_RE = re.compile(
    r"(?:第[一二三四五六七八九十0-9]{1,3}届(?:全国大学生)?市场调查|正大杯|益普索杯|20[12]\d\s*级|"
    r"(?:我们是|我是|本团队为|课题组由|本人为?)[^。！？\n]{0,24}(?:硕士研究生|博士研究生|在读硕士|在读博士|研究生团队|"
    r"经济学院|管理学院|统计学院|商学院|财经学院|数学学院|文法学院|信息学院))"
)
_BLIND_SCHOOL_PROMPT_RE = re.compile(
    r"(?:您的|所在|就读)?(?:学校|院校|高校|院系|学院(?:名称)?)\s*(?:[:：]\s*_{0,20}|_{2,}|（请填写）|\(请填写\))"
    r"|请问您(?:所在|就读)的(?:学校|高校|大学|院校|学院)(?:是|名称)"
)

_PRIVACY_NEGATION_RE = re.compile(
    r"(?:请勿|无需|不必|不要|不收集|不采集|不索要|不设|不含|不记录|不填写|严禁|禁止|免填)"
    r"[^。！？\n]{0,32}"
)
_PREAMBLE_PII_BLANK_RE = re.compile(
    r"(?:受访者姓名|您的姓名|真实姓名|联系电话|手机号码?|身份证号(?:码)?|家庭住址|详细住址|房间号|门牌号|代填员工)"
    r"\s*(?:[:：]\s*_{1,}|_{2,})"
    r"|(?:请(?:您)?(?:如实)?(?:填写|留下|提供|写下|告知|登记)|需填写)[^。！？\n]{0,16}"
    r"(?:真实姓名|您的姓名|受访者姓名|身份证号(?:码)?|手机号码?|联系电话|微信号|家庭住址|居住地址|门牌号|房间号|学号|工号)"
)
_QUESTION_PII_STEM_RE = re.compile(
    r"(?:您的|受访者|被访者|填写人|住户|长者|患者|本人)?(?:真实)?姓名(?:是|为)?(?:[:：？?\s]|$)"
    r"|请问您贵姓|怎么称呼您"
    r"|(?:您的|受访者|被访者|联系|本人)?(?:手机号码?|联系电话|微信号|QQ\s*号|个人邮箱|电子邮箱)"
    r"|身份证号(?:码)?|公民身份号码|银行卡号|社保卡号"
    r"|(?:您的|受访者|本人)?(?:学号|工号|员工编号)"
    r"|(?:详细|具体|家庭|个人|现)?(?:家庭住址|居住地址|门牌号|房间号|楼栋房号|宿舍楼室号)"
    r"|代填(?:员工|人员|志愿者|护工|家属)?(?:姓名|署名|签名|工号)"
)

_EVALUATION_CONTEXT_RE = re.compile(
    r"满意|认同|同意|认可|重要|合理|清楚|便利|完善|充足|及时|丰富|实惠|有帮助|体验|评价|看法|评分|打分|程度|感受"
)
_NPS_RECIPIENT_PHRASE_RE = re.compile(
    r"(?:朋友|家人|亲友|同事|同学|亲朋|身边的人)(?:\s*[、和与及或]\s*(?:朋友|家人|亲友|同事|同学|亲朋|身边的人))+"
)
_DOUBLE_COMPOUND_EXEMPT_RE = re.compile(
    r"身心健康|衣食住行|线上线下|线上(?:与|和|及)线下|软硬件|产学研|政产学研|知情同意|日常学习(?:与|和)生活"
)
_DOUBLE_JI_YOU_RE = re.compile(
    r"既[^，。？?\n]{1,18}又[^，。？?\n]{1,18}|不仅[^，。？?\n]{1,20}而且[^，。？?\n]{1,20}|一方面[^，。？?\n]{1,24}另一方面"
)
_DOUBLE_NOUN_PAIR_RE = re.compile(
    r"(?:对|关于|针对|认为|觉得|评价)?[^，。？?\n]{0,18}?"
    r"([\u4e00-\u9fa5]{2,8})\s*(?:和|与|及|以及|或者|、|/)\s*([\u4e00-\u9fa5]{2,8})"
    r"(?:的|方面|环节|水平|质量)?[^，。？?\n]{0,12}?"
    r"(?:满意度?|认同度?|同意程度|认可度?|重要性?|合理性?|清晰度?|便利性?|完善度?|体验|评价|看法|打分|评分|如何|怎么样|有多)"
)
_DOUBLE_CLAUSE_CONJ_RE = re.compile(r"(?:并且|同时还|而且还|兼顾)[^。？?\n]{2,20}")
_SAFE_COMPOUND_PAIRS = frozenset({
    ("线上", "线下"),
    ("工作日", "周末"),
    ("城市", "农村"),
    ("城镇", "农村"),
    ("公立", "私立"),
    ("公办", "民办"),
    ("本人", "家人"),
    ("购买", "使用"),
})

_JARGON_ASCII_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:UTAUT(?:-?II|2)?|TAM[23]?|SERVQUAL|SERVPERF|TPB|TRA|SOR|AISAS|RFM|ECT|ECM|PSM|DID|RDD|"
    r"DEMATEL|fsQCA|csQCA|mvQCA|QCA|PLS-SEM|CB-SEM|SEM|CFA|EFA|SHAP|XGBoost|LightGBM|GBDT|LASSO|"
    r"RMSEA|SRMR|CFI|TLI|GFI|AGFI|Cronbach|AVE|HTMT|VIF|OLS|ANOVA|MANOVA|ANCOVA|KMO|Bartlett|"
    r"CMV|CMB|Harman|Likert|Deff|PPS|Bootstrap|Logit|Probit|Tobit|"
    r"PU|PEOU|PBC|eWOM|WOM|ACSI|NRV%?)(?![A-Za-z0-9])"
)
_JARGON_CR_RE = re.compile(r"(?:组合信度|(?<![A-Za-z0-9])CR(?![A-Za-z0-9])(?:\s*值|\s*信度|/\s*AVE))")
_JARGON_CJK_RE = re.compile(
    r"感知有用性|感知易用性|主观规范|感知行为控制|知觉行为控制|结构方程|潜变量|外生变量|内生变量|"
    r"因子载荷|验证性因子|探索性因子|同源方差|共同方法偏差|组态路径|模糊集定性比较|倾向得分匹配|双重差分|克隆巴赫|内生性偏误|异质性检验"
)
_BMI_ASK_RE = re.compile(r"(?<![A-Za-z0-9])BMI(?![A-Za-z0-9])|身体质量指数|体质指数", re.IGNORECASE)
_HEIGHT_RE = re.compile(r"身高")
_WEIGHT_RE = re.compile(r"体重")

_EXPOSED_TRAP_RE = re.compile(
    r"陷阱题|测谎题|注意力检测题|注意力测试题|注意力筛查题|作答质量检测题|质检题|防刷题|测试题[:：]|本题为测试题|本题系测试题"
)
_ATTENTION_CHECK_RE = re.compile(
    r"注意力(?:检测|核验|检验|测试|筛查)|认真(?:作答|程度)|"
    r"请(?:您)?(?:直接|务必|固定|此处)?(?:选择|勾选|填选|点选)\s*[“\"'‘]?[^”\"'’，。？?\s]{1,12}[”\"'’]?|"
    r"(?<![A-Za-z0-9])(?:attention[_\s-]?check|quality[_\s-]?check|trap[_\s-]?item)(?![A-Za-z0-9])|"
    r"陷阱题|测谎题|人一共有多少根手指|榴莲属于|一年有几个季节|一周有几天",
    re.IGNORECASE,
)

_EXCLUSIVE_NONE_OPTION_RE = re.compile(
    r"^(?:无|没有|以上(?:均无|皆无|都没有|都不是|均不是|都不认可|均不适用|全无|各项均无)|"
    r"均无|全无|都没有|都不是|以上您都不认可|从不|从未使用过?|从未参加过?|从未购买过?|尚未使用|未曾使用)$"
)
_MUTUAL_EXCLUSION_HINT_RE = re.compile(r"互斥|排他|不可与其他|不可同时|仅可单选|仅限单选|单独勾选|单独选择")
_JUMP_TARGET_RE = re.compile(r"跳(?:转)?(?:至|到)\s*(?:第\s*(\d+)\s*题|[Qq](\d+))")

_KANO_EXPLICIT_RE = re.compile(r"(?<![A-Za-z])KANO(?![A-Za-z])|卡诺", re.IGNORECASE)
_KANO_CONDITIONAL_STEM_RE = re.compile(
    r"(?:如果|若|倘若|假如|当)[^，。？?\n]{0,28}(?:提供|具备|拥有|增加|开通|配置|设有|没有|不提供|不具备|缺少|缺乏|取消|未配置|未提供)"
)
_KANO_NEGATIVE_CUE_RE = re.compile(
    r"如果不|若不|倘若不|假如不|当不|没有|不提供|未提供|不具备|缺少|缺乏|取消|未配置|缺失|负向|反向|dysfunctional|(?:^|[_-])(?:neg|dys|d)(?![A-Za-z0-9])|k\d+\s*b(?![A-Za-z0-9])",
    re.IGNORECASE,
)
_KANO_FIVE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"^(?:我)?(?:很|非常)(?:喜欢|满意)$"),
    re.compile(r"^(?:理应如此|理所当然|应该如此|必须如此)$"),
    re.compile(r"^(?:无所谓|不在乎|没关系|一般)$"),
    re.compile(r"^(?:(?:可以|勉强|尚可)(?:忍受|接受)|能忍受)$"),
    re.compile(r"^(?:(?:我)?(?:很不|非常不)(?:喜欢|满意)|不能忍受|无法接受)$"),
)

_CHOICE_PREFIX_RE = re.compile(r"^\s*([A-Za-z0-9]{1,4})\s*[.、=：:)）]\s*(.+?)\s*$")
_LEADING_LETTER_LABEL_RE = re.compile(r"^\s*([A-Z])\s*[.、)）：:]\s*\S")


def _sanitize_rule_text(value: Any) -> str:
    if value is None:
        return ""
    cleaned = str(value).translate(_OUTBOUND_BRACKET_MAP)
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _find_concrete_school(text: str) -> str | None:
    cleaned = _SIM_OR_DRAFT_BANNER_RE.sub("", text)
    cleaned = _PRIVACY_NEGATION_RE.sub(" ", cleaned)
    for match in _BLIND_SCHOOL_RE.finditer(cleaned):
        cand = match.group(0)
        suffix_m = re.search(r"(职业技术学校|职业技术学院|专科学校|理工学院|大学|学院)$", cand)
        if not suffix_m:
            continue
        suffix = suffix_m.group(1)
        stem = cand[: suffix_m.start()]
        stem = re.sub(r"^.*?(?:大学生|研究生|本科生|许多大学|多所大学|高校)", "", stem)
        stem = _SCHOOL_STOP_PREFIX_RE.sub("", stem)
        if not stem or len(stem) < 2:
            continue
        if (
            stem.startswith(("某", "本"))
            or "某某" in stem
            or re.match(r"^(?:双一流|重点|公办|民办|独立|职业|本科|地方|普通|高等)", stem)
        ):
            continue
        if suffix in ("大学", "学院") and re.search(r"[\u4e00-\u9fa5]市$", stem):
            continue
        if (stem + suffix).endswith(("老年大学", "社区大学", "社区学院", "市民大学")):
            continue
        if _SCHOOL_GENERIC_TAIL_RE.search(stem):
            continue
        return stem + suffix
    return None


def _strip_choice_prefix(label: str) -> str:
    m = _CHOICE_PREFIX_RE.match(label)
    return m.group(2).strip() if m else label.strip()


def _normalize_purpose(raw_purpose: Any, section_title: str, analysis: str) -> str:
    p = str(raw_purpose or "").strip()
    p_low = p.lower()
    if p_low in {"research", "screening", "background"}:
        return p_low
    combined = f"{p} {section_title}"
    if analysis == "routing" or re.search(r"甄别|筛选|过滤|排他|准入|前置条件", combined):
        return "screening"
    if re.search(r"人口|背景|基本(?:信息|情况|资料)|个人特征", combined):
        return "background"
    return "research"


def _normalize_question(raw_q: Mapping[str, Any], idx: int, section_title: str = "") -> dict[str, Any]:
    qid = str(raw_q.get("id") or f"Q{idx + 1}").strip() or f"Q{idx + 1}"
    raw_type = str(raw_q.get("type") or "single").strip().lower()
    qtype = {
        "single": "single",
        "radio": "single",
        "multi": "multi",
        "multiple": "multi",
        "checkbox": "multi",
        "likert": "likert",
        "scale": "likert",
        "rating": "likert",
        "number": "number",
        "numeric": "number",
        "text": "text",
        "open": "text",
    }.get(raw_type, "single")

    analysis = str(raw_q.get("analysis") or "undecided").strip()
    purpose = _normalize_purpose(raw_q.get("purpose"), section_title, analysis)

    choices: list[dict[str, str]] = []
    explicit_codes = False
    raw_choices = raw_q.get("choices")
    raw_options = raw_q.get("options")
    if isinstance(raw_choices, list):
        explicit_codes = True
        for c_idx, item in enumerate(raw_choices):
            if isinstance(item, Mapping):
                choices.append({
                    "code": str(item.get("code") if item.get("code") is not None else c_idx + 1).strip(),
                    "label": str(item.get("label") or "").strip(),
                })
            elif isinstance(item, str):
                m = _CHOICE_PREFIX_RE.match(item)
                if m:
                    choices.append({"code": m.group(1).strip(), "label": m.group(2).strip()})
                else:
                    choices.append({"code": str(c_idx + 1), "label": item.strip()})
    elif isinstance(raw_options, list):
        parsed_codes: list[str] = []
        for o_idx, opt in enumerate(raw_options):
            if isinstance(opt, Mapping):
                explicit_codes = True
                choices.append({
                    "code": str(opt.get("code") if opt.get("code") is not None else o_idx + 1).strip(),
                    "label": str(opt.get("label") or "").strip(),
                })
            else:
                opt_str = str(opt or "").strip()
                m = _CHOICE_PREFIX_RE.match(opt_str)
                if m:
                    parsed_codes.append(m.group(1).strip())
                    choices.append({"code": m.group(1).strip(), "label": m.group(2).strip()})
                else:
                    choices.append({"code": str(o_idx + 1), "label": opt_str})
        if len(parsed_codes) >= 2:
            explicit_codes = True

    cond = raw_q.get("condition")
    norm_cond: dict[str, Any] | None = None
    if isinstance(cond, Mapping) and cond.get("questionId"):
        raw_codes = cond.get("codes")
        norm_cond = {
            "questionId": str(cond.get("questionId")).strip(),
            "codes": [str(c).strip() for c in raw_codes] if isinstance(raw_codes, list) else [],
        }

    q_min = raw_q.get("min")
    q_max = raw_q.get("max")
    min_val = int(q_min) if isinstance(q_min, (int, float)) and not isinstance(q_min, bool) and float(q_min).is_integer() else (1 if qtype == "likert" else None)
    max_val = int(q_max) if isinstance(q_max, (int, float)) and not isinstance(q_max, bool) and float(q_max).is_integer() else (5 if qtype == "likert" else None)

    return {
        "index": idx,
        "id": qid,
        "variable": str(raw_q.get("variable") or qid).strip(),
        "text": str(raw_q.get("text") or "").strip(),
        "type": qtype,
        "purpose": purpose,
        "construct": str(raw_q.get("construct") or "").strip(),
        "researchQuestion": str(raw_q.get("researchQuestion") or raw_q.get("research_question") or "").strip(),
        "decisionUse": str(raw_q.get("decisionUse") or "").strip(),
        "source": str(raw_q.get("source") or raw_q.get("source_ref") or "").strip(),
        "analysis": analysis,
        "choices": choices,
        "explicitCodes": explicit_codes,
        "min": min_val,
        "max": max_val,
        "minLabel": str(raw_q.get("minLabel") or "").strip(),
        "maxLabel": str(raw_q.get("maxLabel") or "").strip(),
        "reverse": bool(raw_q.get("reverse", False)),
        "condition": norm_cond,
        "sectionTitle": section_title,
    }


def _normalize_questionnaire(design: Any) -> dict[str, Any]:
    if isinstance(design, str) and design.lstrip("\ufeff").strip().startswith("{"):
        try:
            parsed_json = json.loads(design.lstrip("\ufeff"))
            if isinstance(parsed_json, Mapping):
                design = parsed_json
        except (ValueError, TypeError):
            pass
    if not isinstance(design, Mapping):
        return {
            "title": "",
            "introduction": "",
            "objective": "",
            "population": "",
            "recruitment": "",
            "questions": [],
        }
    questions: list[dict[str, Any]] = []
    raw_questions = design.get("questions")
    raw_sections = design.get("sections")
    if isinstance(raw_questions, list):
        for q_item in raw_questions:
            if isinstance(q_item, Mapping):
                questions.append(_normalize_question(q_item, len(questions)))
    elif isinstance(raw_sections, list):
        for sec in raw_sections:
            if not isinstance(sec, Mapping):
                continue
            stitle = str(sec.get("title") or "").strip()
            sec_qs = sec.get("questions")
            if isinstance(sec_qs, list):
                for q_item in sec_qs:
                    if isinstance(q_item, Mapping):
                        questions.append(_normalize_question(q_item, len(questions), stitle))
    return {
        "title": str(design.get("title") or "").strip(),
        "introduction": str(design.get("introduction") or "").strip(),
        "objective": str(design.get("objective") or "").strip(),
        "population": str(design.get("population") or "").strip(),
        "recruitment": str(design.get("recruitment") or "").strip(),
        "questions": questions,
    }


def _scale_num(num_str: str, unit_str: str) -> float:
    val = float(num_str)
    u = unit_str.strip().lower()
    if u == "万":
        return val * 10_000.0
    if u in {"千", "k"}:
        return val * 1_000.0
    if u == "年":
        return val * 12.0
    return val


def _parse_numeric_interval(raw_label: str) -> tuple[float, bool, float, bool] | None:
    """Parse a choice label into `(low, low_closed, high, high_closed)` if it encodes a numeric bracket."""
    label = _strip_choice_prefix(raw_label)
    if not label or re.search(r"暂不|不适用|不便透露|拒绝|不清楚|不知道|无收入|尚未", label):
        return None
    # Do not treat Likert rating labels like "1分（非常不满意）" or dates like "2025年" as demographic intervals
    if re.search(r"^\d+\s*分|20[12]\d\s*年", label):
        return None

    # Extract explicit exclusion numbers e.g. "（不含30）", "（不包含3千）"
    excluded_vals: set[float] = set()
    for ex_m in re.finditer(r"不含(?:有)?|不包含", label):
        tail = label[ex_m.end() : ex_m.end() + 16]
        nm = re.search(r"(\d+(?:\.\d+)?)\s*(万|千|[kK]|年)?", tail)
        if nm:
            excluded_vals.add(_scale_num(nm.group(1), nm.group(2) or ""))
    has_generic_open_upper = bool(re.search(r"不含上限|左闭右开", label))
    has_generic_open_lower = bool(re.search(r"不含下限|左开右闭", label))

    core = re.sub(r"[（(][^）)]*[）)]", "", label).strip()

    # Math interval notation e.g. [20, 30) or (20, 30]
    m_math = re.match(r"^([\[(])\s*(\d+(?:\.\d+)?)\s*[,，~～\-—–]\s*(\d+(?:\.\d+)?)\s*([\])])$", core)
    if m_math:
        lo = float(m_math.group(2))
        hi = float(m_math.group(3))
        if hi >= lo:
            return (lo, m_math.group(1) == "[", hi, m_math.group(4) == "]")

    # Range A - B (e.g., "20-30岁", "4001~8000元", "3千-5千元")
    m_range = re.search(
        r"(?<![A-Za-z0-9])(\d+(?:\.\d+)?)\s*(万|千|[kK]|年)?\s*(?:[~～\-—–]|至|到)\s*(\d+(?:\.\d+)?)\s*(万|千|[kK]|年)?",
        core,
    )
    if m_range:
        u2 = m_range.group(4) or ""
        u1 = m_range.group(2) or (u2 if u2 in {"万", "年"} and float(m_range.group(1)) < 100 and float(m_range.group(3)) < 100 else "")
        lo = _scale_num(m_range.group(1), u1)
        hi = _scale_num(m_range.group(3), u2)
        if hi > lo:
            lo_closed = lo not in excluded_vals and not has_generic_open_lower
            hi_closed = hi not in excluded_vals and not has_generic_open_upper
            return (lo, lo_closed, hi, hi_closed)

    # Upper-bounded ("2000元及以下", "3千元以下", "3个月以下", "未满18岁")
    m_strict_upper = re.match(r"^(?:未满|不足|低于|小于|少于|<\s*)(\d+(?:\.\d+)?)\s*(万|千|[kK]|年)?", core)
    if m_strict_upper:
        hi = _scale_num(m_strict_upper.group(1), m_strict_upper.group(2) or "")
        return (-math.inf, False, hi, False)

    m_upper = re.search(
        r"(?<![A-Za-z0-9])(\d+(?:\.\d+)?)\s*(万|千|[kK]|年|个月|月|岁|元|次|小时|分钟|天|人)?\s*(及以下|以内|以下|≤)",
        core,
    )
    if m_upper:
        unit = m_upper.group(2) or ""
        hi = _scale_num(m_upper.group(1), unit if unit in {"万", "千", "k", "K", "年"} else "")
        op = m_upper.group(3)
        has_excl = hi in excluded_vals or bool(re.search(r"不含|不包含", label))
        hi_closed = True if op in {"及以下", "以内", "≤"} else not has_excl
        if hi in excluded_vals:
            hi_closed = False
        return (-math.inf, False, hi, hi_closed)

    # Lower-bounded ("4000元及以上", "65岁以上", "10000+", "超过60岁")
    m_strict_lower = re.match(r"^(?:超过|高于|大于|多于|>\s*)(\d+(?:\.\d+)?)\s*(万|千|[kK]|年)?", core)
    if m_strict_lower:
        lo = _scale_num(m_strict_lower.group(1), m_strict_lower.group(2) or "")
        return (lo, False, math.inf, False)

    m_lower = re.search(
        r"(?<![A-Za-z0-9])(\d+(?:\.\d+)?)\s*(万|千|[kK]|年|个月|月|岁|元|次|小时|分钟|天|人)?\s*(及以上|以上|\+|≥)",
        core,
    )
    if m_lower:
        unit = m_lower.group(2) or ""
        lo = _scale_num(m_lower.group(1), unit if unit in {"万", "千", "k", "K", "年"} else "")
        op = m_lower.group(3)
        has_excl = lo in excluded_vals or bool(re.search(r"不含|不包含", label))
        lo_closed = True if op in {"及以上", "+", "≥"} else not has_excl
        if lo in excluded_vals:
            lo_closed = False
        return (lo, lo_closed, math.inf, False)

    return None


def _intervals_overlap(a: tuple[float, bool, float, bool], b: tuple[float, bool, float, bool]) -> bool:
    l1, lc1, h1, hc1 = a
    l2, lc2, h2, hc2 = b
    low_max = max(l1, l2)
    high_min = min(h1, h2)
    if high_min > low_max:
        return True
    if high_min == low_max and math.isfinite(high_min):
        if h1 == l2 and hc1 and lc2:
            return True
        if h2 == l1 and hc2 and lc1:
            return True
    return False


_POSITIVE_ANCHOR_RE = re.compile(
    r"(?<!不)(?<!未)(?<!无)(?<!难)(?<!少)(?<!低)"
    r"(?:(?:非常|完全|极其|十分|很|极有?)(?:满意|同意|符合|赞同|认可|清楚|便利|愿意|支持|了解|重要|喜欢|可能|高|好)|总是)"
)
_MILD_POSITIVE_ANCHOR_RE = re.compile(
    r"(?<!不)(?:(?:比较|较|基本|略)(?:满意|同意|符合|赞同|认可|清楚|愿意|支持|了解|重要|喜欢))"
)
_NEGATIVE_ANCHOR_RE = re.compile(
    r"(?:(?:非常|完全|极其|十分|很|极|比较|较|不太)?(?:不满意|不同意|不符合|不赞同|不认可|不清楚|不便利|"
    r"不愿意|不支持|不了解|不重要|不可能|不喜欢)|毫无|从不|从来没有|极差|非常差|完全没有)"
)


def _attitude_label_valence(raw_label: str) -> int | None:
    """Return signed semantic valence in `{-3, -2, -1, 0, +1, +2, +3}` for ordinal attitude labels."""
    lbl = _strip_choice_prefix(raw_label)
    lbl = re.sub(r"^\d+\s*分?\s*[=：:（(]?\s*|[）)]$", "", lbl).strip()
    if not lbl:
        return None
    if re.match(r"^(?:非常|完全|极其|十分|很|极)(?:不满意|不同意|不符合|不赞同|不认可|不了解|不愿意|不喜欢|不重要|不清楚)$", lbl):
        return -3
    if re.match(r"^(?:比较|较|不太|略)(?:不满意|不同意|不符合|不赞同|不认可|不了解|不愿意|不喜欢|不重要|不清楚)$", lbl) or re.match(
        r"^不(?:太|甚)(?:满意|同意|符合|赞同|认可|了解|愿意|喜欢|重要|清楚)$", lbl
    ):
        return -1
    if re.match(r"^(?:不满意|不同意|不符合|不赞同|不认可|不了解|不愿意|不喜欢|不重要|不清楚)$", lbl):
        return -2
    if re.match(r"^(?:一般|中立|普通|说不清|不确定|一般了解|尚可)$", lbl):
        return 0
    if re.match(r"^(?:比较|较|基本|略|还算)(?:满意|同意|符合|赞同|认可|了解|愿意|喜欢|重要|清楚)$", lbl):
        return 1
    if re.match(r"^(?:满意|同意|符合|赞同|认可|了解|愿意|喜欢|重要|清楚)$", lbl):
        return 2
    if re.match(r"^(?:非常|完全|极其|十分|很)(?:满意|同意|符合|赞同|认可|了解|愿意|喜欢|重要|清楚)$", lbl):
        return 3
    return None


def _is_kano_question(q: Mapping[str, Any]) -> bool:
    meta_probe = f"{q.get('variable', '')} {q.get('construct', '')} {q.get('source', '')} {q.get('text', '')}"
    if _KANO_EXPLICIT_RE.search(meta_probe):
        return True
    labels = [_strip_choice_prefix(c["label"]) for c in q.get("choices", [])]
    has_kano_vocab = any("理应如此" in lb or "理所当然" in lb or "可以忍受" in lb for lb in labels)
    return bool(has_kano_vocab and _KANO_CONDITIONAL_STEM_RE.search(str(q.get("text") or "")))


def _has_valid_kano_five_options(q: Mapping[str, Any]) -> bool:
    if q.get("type") not in {"single", "likert"}:
        return False
    choices = q.get("choices") or []
    if len(choices) != 5:
        return False
    labels = [_strip_choice_prefix(c["label"]) for c in choices]
    return all(pat.match(lb) for pat, lb in zip(_KANO_FIVE_PATTERNS, labels))


def _extract_kano_feature_key(q: Mapping[str, Any]) -> str:
    var = str(q.get("variable") or "").strip().lower()
    m_var = re.match(r"^([a-z0-9]+?)(?:[_-]?(?:pos|neg|plus|minus)|[ab])$", var)
    if m_var and len(m_var.group(1)) >= 2:
        return m_var.group(1)
    txt = str(q.get("text") or "")
    txt = re.sub(r"^(?:如果|若|倘若|假如)", "", txt)
    txt = re.sub(r"(?:不提供|提供|不具备|具备|没有|拥有|缺少|增加|取消|开通|未配置|配置)", "|", txt, count=1)
    txt = re.sub(r"[，,。？?\s]+.*$", "", txt.split("|")[-1] if "|" in txt else txt)
    return txt[:24] or q.get("construct") or str(q.get("id"))


def _check_option_code_gap(q: Mapping[str, Any]) -> str | None:
    choices = q.get("choices") or []
    if len(choices) < 2:
        return None

    # 1. Check explicit letter prefixes written inside visible option labels (e.g., "A. xxx", "B. xxx", "D. xxx")
    label_letters: list[str] = []
    for c in choices:
        m = _LEADING_LETTER_LABEL_RE.match(c["label"])
        if m:
            label_letters.append(m.group(1).upper())
    if len(label_letters) == len(choices):
        expected = [chr(ord("A") + i) for i in range(len(label_letters))]
        if label_letters != expected:
            return f"选项字母前缀序列为 {'/'.join(label_letters)}，存在跳档或错序（应连续为 {'/'.join(expected)}）"

    if not q.get("explicitCodes"):
        return None

    codes = [str(c["code"]).strip() for c in choices]
    if any(not code for code in codes):
        return None
    if len(set(c.upper() for c in codes)) != len(codes):
        return f"选项编码 {'/'.join(codes)} 存在重复码值"

    # 2. Pure single ASCII letters (e.g., A/B/D or a/b/d)
    if all(len(c) == 1 and c.isalpha() and c.isascii() for c in codes):
        upper_codes = [c.upper() for c in codes]
        expected = [chr(ord("A") + i) for i in range(len(upper_codes))]
        if upper_codes != expected:
            return f"选项编码序列为 {'/'.join(codes)}，缺失中间字母档位（应为 {'/'.join(expected)}）"

    # 3. Pure non-negative integer codes
    if all(re.fullmatch(r"\d+", c) for c in codes):
        nums = [int(c) for c in codes]
        # Allow binary {0, 1} in [0, 1] or [1, 0] order (e.g., 1=使用过, 0=未使用过)
        if len(nums) == 2 and set(nums) == {0, 1}:
            return None
        # Allow trailing missing/refusal sentinel codes >= 88 or negative (e.g., 98=不知道, 99=不适用)
        core_nums = [n for n in nums if 0 <= n < 88]
        if len(core_nums) >= 2:
            start = core_nums[0]
            if start in {0, 1}:
                expected_nums = list(range(start, start + len(core_nums)))
                if core_nums != expected_nums:
                    return f"选项数值编码为 {'/'.join(codes)}，存在跳档断层（常规档位应连续编号）"

    # 4. Uniform prefix + integer codes (e.g., A1, A2, A4)
    prefixed = [re.fullmatch(r"([A-Za-z]+_?)(\d+)", c) for c in codes]
    if all(m is not None for m in prefixed):
        prefixes = {m.group(1).lower() for m in prefixed if m is not None}
        if len(prefixes) == 1:
            p_nums = [int(m.group(2)) for m in prefixed if m is not None and int(m.group(2)) < 88]
            if len(p_nums) >= 2 and p_nums[0] in {0, 1}:
                if p_nums != list(range(p_nums[0], p_nums[0] + len(p_nums))):
                    return f"选项前缀编码为 {'/'.join(codes)}，存在跳号断档"
    return None


def audit_questionnaire_redteam(design: Any) -> dict[str, Any]:
    """Run all 12 national-award anti-bias & blind-review red-team checks on a questionnaire design."""
    norm = _normalize_questionnaire(design)
    title = norm["title"]
    intro = norm["introduction"]
    questions = norm["questions"]
    q_by_id = {q["id"]: q for q in questions}

    findings: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str | None]] = set()

    def add_finding(code: str, question_id: str | None, detail_msg: str) -> None:
        meta = RULE_METADATA[code]
        key = (code, question_id)
        if key in seen_keys:
            return
        seen_keys.add(key)
        q_obj = q_by_id.get(question_id) if question_id else None
        q_num = (q_obj["index"] + 1) if q_obj is not None else None
        q_var = q_obj["variable"] if q_obj is not None else None
        clean_remediation = _sanitize_rule_text(meta["remediation"])
        findings.append({
            "id": f"{code}:{question_id or 'global'}",
            "code": code,
            "level": meta["level"],
            "severity": meta["severity"],
            "category": meta["category"],
            "questionId": question_id,
            "questionNumber": q_num,
            "variable": q_var,
            "title": _sanitize_rule_text(meta["title"]),
            "message": _sanitize_rule_text(detail_msg),
            "suggestion": clean_remediation,
            "remediation": clean_remediation,
        })

    # Pre-scan whether raw height & weight items exist (for Rule 4 BMI check)
    all_q_texts = "\n".join(q["text"] for q in questions)
    has_raw_height_and_weight = bool(_HEIGHT_RE.search(all_q_texts) and _WEIGHT_RE.search(all_q_texts))

    # ------------------------------------------------------------------
    # Rule 1 (preamble/header): blind_review_preamble_leak
    # ------------------------------------------------------------------
    preamble_blob = "\n".join(filter(None, [title, intro]))
    if preamble_blob:
        preamble_no_neg = _PRIVACY_NEGATION_RE.sub(" ", _SIM_OR_DRAFT_BANNER_RE.sub("", preamble_blob))
        sch_hit = _find_concrete_school(preamble_blob)
        cohort_hit = _BLIND_COHORT_OR_EDITION_RE.search(preamble_no_neg)
        school_blank_hit = _BLIND_SCHOOL_PROMPT_RE.search(preamble_no_neg)
        if sch_hit or cohort_hit or school_blank_hit:
            leaked = sch_hit or (cohort_hit.group(0) if cohort_hit else school_blank_hit.group(0))
            add_finding(
                "blind_review_preamble_leak",
                None,
                f"问卷标题或卷首语出现未脱敏身份/赛届线索（“{leaked}”），违反匿名盲审规范；请统一改写为某高校调研团队或大学生调研小组。",
            )

        # Rule 2 (preamble blank): pii_overcollection
        pii_blank = _PREAMBLE_PII_BLANK_RE.search(preamble_no_neg)
        if pii_blank:
            add_finding(
                "pii_overcollection",
                None,
                f"卷首区域设置实名或隐私填空项（“{pii_blank.group(0)}”），匿名正卷严禁采集可定位个人的身份信息。",
            )

    # Track KANO items, attention checks, screening & research indices
    kano_items: list[dict[str, Any]] = []
    has_attention_check = False
    likert_count = 0
    first_research_idx: int | None = None
    screening_indices: list[tuple[int, dict[str, Any]]] = []
    research_count = 0

    for idx, q in enumerate(questions):
        qid = q["id"]
        qtext = q["text"]
        qtype = q["type"]
        choices = q["choices"]
        choice_labels_joined = " ".join(c["label"] for c in choices)
        visible_item_blob = f"{qtext}\n{choice_labels_joined}".strip()

        if q["purpose"] == "screening":
            screening_indices.append((idx, q))
        elif q["purpose"] == "research":
            research_count += 1
            if first_research_idx is None:
                first_research_idx = idx

        if qtype == "likert":
            likert_count += 1

        if _ATTENTION_CHECK_RE.search(f"{qtext} {q['variable']} {q['construct']} {q['decisionUse']}"):
            has_attention_check = True

        # ------------------------------------------------------------------
        # Rule 1 (item-level): blind_review_preamble_leak
        # ------------------------------------------------------------------
        item_no_neg = _PRIVACY_NEGATION_RE.sub(" ", visible_item_blob)
        item_sch = _find_concrete_school(item_no_neg)
        item_cohort = _BLIND_COHORT_OR_EDITION_RE.search(item_no_neg)
        item_school_prompt = _BLIND_SCHOOL_PROMPT_RE.search(item_no_neg)
        if item_sch or item_cohort or item_school_prompt:
            leaked_item = item_sch or (item_cohort.group(0) if item_cohort else item_school_prompt.group(0))
            add_finding(
                "blind_review_preamble_leak",
                qid,
                f"题目 {q['variable']} 暴露具体院校、年级届别或索要学校名称（“{leaked_item}”），请改为粗颗粒度匿名分组。",
            )

        # ------------------------------------------------------------------
        # Rule 2: pii_overcollection
        # ------------------------------------------------------------------
        qtext_no_neg = _PRIVACY_NEGATION_RE.sub(" ", qtext)
        m_pii = _QUESTION_PII_STEM_RE.search(qtext_no_neg)
        if m_pii:
            add_finding(
                "pii_overcollection",
                qid,
                f"题目 {q['variable']} 向受访者索要个人敏感识别信息（“{m_pii.group(0).strip()}”），易引发拒答与社会期许偏差，请从正卷移除。",
            )

        # ------------------------------------------------------------------
        # Rule 8: exposed_attention_trap_label
        # ------------------------------------------------------------------
        m_trap = _EXPOSED_TRAP_RE.search(visible_item_blob)
        if m_trap:
            add_finding(
                "exposed_attention_trap_label",
                qid,
                f"题目 {q['variable']} 在受访者可见文本中直接印出“{m_trap.group(0)}”，会导致质控题失效，请改为隐蔽指令或常识题。",
            )

        # Detect KANO before double-barreled / polarity checks
        is_kano = _is_kano_question(q)
        if is_kano:
            kano_items.append(q)

        # ------------------------------------------------------------------
        # Rule 3: double_barreled_stem
        # ------------------------------------------------------------------
        if not is_kano and (qtype == "likert" or _EVALUATION_CONTEXT_RE.search(qtext)):
            stem_probe = _DOUBLE_COMPOUND_EXEMPT_RE.sub("综合体验", _NPS_RECIPIENT_PHRASE_RE.sub("亲友群体", qtext))
            m_jiyou = _DOUBLE_JI_YOU_RE.search(stem_probe)
            m_pair = _DOUBLE_NOUN_PAIR_RE.search(stem_probe)
            m_conj = _DOUBLE_CLAUSE_CONJ_RE.search(stem_probe) if qtype == "likert" else None
            pair_flagged = False
            if m_pair:
                left, right = m_pair.group(1).strip(), m_pair.group(2).strip()
                if left != right and (left, right) not in _SAFE_COMPOUND_PAIRS and (right, left) not in _SAFE_COMPOUND_PAIRS:
                    pair_flagged = True
                    add_finding(
                        "double_barreled_stem",
                        qid,
                        f"题目 {q['variable']} 在单道题干中同时询问“{left}”与“{right}”两个维度，受访者评价不一致时无法作答，请拆分为两道独立题项。",
                    )
            if not pair_flagged and (m_jiyou or m_conj):
                hit_span = (m_jiyou or m_conj).group(0)
                add_finding(
                    "double_barreled_stem",
                    qid,
                    f"题目 {q['variable']} 含多重捆绑表述（“{hit_span}”），违反量表题单一概念原则，请拆分为单维陈述。",
                )

        # ------------------------------------------------------------------
        # Rule 4: academic_jargon_in_stem
        # ------------------------------------------------------------------
        m_jargon = (
            _JARGON_ASCII_RE.search(visible_item_blob)
            or _JARGON_CR_RE.search(visible_item_blob)
            or _JARGON_CJK_RE.search(visible_item_blob)
        )
        if m_jargon:
            add_finding(
                "academic_jargon_in_stem",
                qid,
                f"题目 {q['variable']} 向受访者直接展示专业术语或模型缩写（“{m_jargon.group(0)}”），请转化为通俗具体感知描述。",
            )
        elif _BMI_ASK_RE.search(visible_item_blob) and not has_raw_height_and_weight:
            add_finding(
                "academic_jargon_in_stem",
                qid,
                f"题目 {q['variable']} 直接要求受访者自填或心算身体质量指数分档而未分开采集身高与体重，易产生严重测量误差。",
            )

        # ------------------------------------------------------------------
        # Rule 5 & Rule 6: numeric_bracket_overlap & option_code_sequence_gap
        # ------------------------------------------------------------------
        if qtype in {"single", "multi"} and len(choices) >= 2:
            gap_reason = _check_option_code_gap(q)
            if gap_reason:
                add_finding(
                    "option_code_sequence_gap",
                    qid,
                    f"题目 {q['variable']} {gap_reason}。",
                )

            parsed_intervals: list[tuple[str, tuple[float, bool, float, bool]]] = []
            for c in choices:
                iv = _parse_numeric_interval(c["label"])
                if iv is not None:
                    parsed_intervals.append((c["label"], iv))
            if len(parsed_intervals) >= 2:
                found_overlap = False
                for i_a in range(len(parsed_intervals)):
                    for i_b in range(i_a + 1, len(parsed_intervals)):
                        lbl_a, iv_a = parsed_intervals[i_a]
                        lbl_b, iv_b = parsed_intervals[i_b]
                        if _intervals_overlap(iv_a, iv_b):
                            add_finding(
                                "numeric_bracket_overlap",
                                qid,
                                f"题目 {q['variable']} 选项“{lbl_a}”与“{lbl_b}”存在端点重复或区间包含冲突，违反互斥穷尽原则。",
                            )
                            found_overlap = True
                            break
                    if found_overlap:
                        break

        # ------------------------------------------------------------------
        # Rule 7: scale_polarity_inversion
        # ------------------------------------------------------------------
        if not is_kano:
            if qtype == "likert":
                min_lbl = q["minLabel"]
                max_lbl = q["maxLabel"]
                if min_lbl and max_lbl:
                    min_pos = bool(_POSITIVE_ANCHOR_RE.search(min_lbl) or _MILD_POSITIVE_ANCHOR_RE.search(min_lbl)) and not bool(
                        _NEGATIVE_ANCHOR_RE.search(min_lbl)
                    )
                    max_neg = bool(_NEGATIVE_ANCHOR_RE.search(max_lbl))
                    min_neg = bool(_NEGATIVE_ANCHOR_RE.search(min_lbl))
                    max_pos = bool(_POSITIVE_ANCHOR_RE.search(max_lbl) or _MILD_POSITIVE_ANCHOR_RE.search(max_lbl)) and not max_neg
                    if min_pos and max_neg:
                        add_finding(
                            "scale_polarity_inversion",
                            qid,
                            f"题目 {q['variable']} 量表低分端锚点为正向（“{min_lbl}”）而高分端为负向（“{max_lbl}”），极性倒置易致信效度与回归符号反向。",
                        )
                    elif (min_pos and max_pos) or (min_neg and max_neg):
                        add_finding(
                            "scale_polarity_inversion",
                            qid,
                            f"题目 {q['variable']} 量表两端锚点（“{min_lbl}”至“{max_lbl}”）同属单一极性，缺少对称负向/正向锚点。",
                        )
            elif qtype == "single" and len(choices) >= 4:
                valences = [_attitude_label_valence(c["label"]) for c in choices]
                non_null = [v for v in valences if v is not None]
                if len(non_null) == len(choices):
                    is_strictly_increasing = all(non_null[k] < non_null[k + 1] for k in range(len(non_null) - 1))
                    has_neg_and_pos = non_null[0] < 0 and non_null[-1] > 0
                    if not is_strictly_increasing or not has_neg_and_pos:
                        preview = " / ".join(_strip_choice_prefix(c["label"]) for c in choices[:5])
                        add_finding(
                            "scale_polarity_inversion",
                            qid,
                            f"题目 {q['variable']} 态度选项顺序（{preview}）存在极性倒置、比较级语义错序或单边偏斜，请按非常不满意至非常满意严格递增排列。",
                        )

        # ------------------------------------------------------------------
        # Rule 11: multi_choice_routing_or_exclusive_conflict
        # ------------------------------------------------------------------
        cond = q["condition"]
        if cond:
            parent = q_by_id.get(cond["questionId"])
            if parent is not None and parent["type"] == "multi":
                add_finding(
                    "multi_choice_routing_or_exclusive_conflict",
                    qid,
                    f"题目 {q['variable']} 的显示/跳转条件指向多选题 {parent['variable']}，受访者同时勾选多项时会触发分支冲突，请改为前置单选题或逐项条件展示。",
                )

        if qtype == "multi" and choices:
            jump_targets: set[str] = set()
            for c in choices:
                jm = _JUMP_TARGET_RE.search(c["label"])
                if jm:
                    jump_targets.add(jm.group(1) or jm.group(2) or "")
            if len(jump_targets) >= 2:
                add_finding(
                    "multi_choice_routing_or_exclusive_conflict",
                    qid,
                    f"多选题 {q['variable']} 为不同选项配置了互斥跳转目标，多选作答时将引发路由死锁。",
                )
            elif not _MUTUAL_EXCLUSION_HINT_RE.search(visible_item_blob):
                for c in choices:
                    clean_lb = _strip_choice_prefix(c["label"])
                    if _EXCLUSIVE_NONE_OPTION_RE.match(clean_lb):
                        add_finding(
                            "multi_choice_routing_or_exclusive_conflict",
                            qid,
                            f"多选题 {q['variable']} 包含排他选项“{clean_lb}”但未声明互斥锁，易出现同时勾选具体项与“{clean_lb}”的矛盾废卷。",
                        )
                        break

    # ------------------------------------------------------------------
    # Rule 9: missing_attention_check (>= 8 Likert items without attention check)
    # ------------------------------------------------------------------
    if likert_count >= 8 and not has_attention_check:
        add_finding(
            "missing_attention_check",
            None,
            f"全卷共包含 {likert_count} 道量表单题但未配置任何注意力核验题，难以识别直线盲填与机械刷卷样本。",
        )

    # ------------------------------------------------------------------
    # Rule 10: missing_or_late_screening
    # ------------------------------------------------------------------
    if first_research_idx is not None:
        late_screens = [(s_idx, sq) for s_idx, sq in screening_indices if s_idx > first_research_idx]
        if late_screens:
            _, late_q = late_screens[0]
            add_finding(
                "missing_or_late_screening",
                late_q["id"],
                f"甄别题 {late_q['variable']} 排在核心研究题之后，会导致无目标体验受访者先填答满意度量表造成样本污染，请移至卷首。",
            )
        elif research_count >= 5 and not screening_indices:
            add_finding(
                "missing_or_late_screening",
                None,
                f"问卷含 {research_count} 道核心研究题却未设置前置经历甄别题，建议在开头增设目标行为甄别与未体验分流路由。",
            )

    # ------------------------------------------------------------------
    # Rule 12: unpaired_kano_item
    # ------------------------------------------------------------------
    if kano_items:
        invalid_scale_q = next((kq for kq in kano_items if not _has_valid_kano_five_options(kq)), None)
        pos_items = [kq for kq in kano_items if not _KANO_NEGATIVE_CUE_RE.search(f"{kq['variable']} {kq['text']}")]
        neg_items = [kq for kq in kano_items if _KANO_NEGATIVE_CUE_RE.search(f"{kq['variable']} {kq['text']}")]
        pos_keys = [_extract_kano_feature_key(kq) for kq in pos_items]
        neg_keys = [_extract_kano_feature_key(kq) for kq in neg_items]

        if invalid_scale_q is not None:
            add_finding(
                "unpaired_kano_item",
                invalid_scale_q["id"],
                f"卡诺需求题 {invalid_scale_q['variable']} 未使用标准五档非对称语义（很满意、理应如此、无所谓、可以忍受、很不满意），无法映射 5×5 分类矩阵。",
            )
        elif len(pos_items) == 0 or len(pos_items) != len(neg_items) or sorted(pos_keys) != sorted(neg_keys):
            anchor_q = kano_items[0]
            add_finding(
                "unpaired_kano_item",
                anchor_q["id"],
                f"卡诺需求题正向题（{len(pos_items)} 道）与负向题（{len(neg_items)} 道）未严格成对匹配，每项待测功能必须同步设置具备与不具备双问。",
            )

    blockers = sum(1 for f in findings if f["level"] == "blocker")
    warnings = sum(1 for f in findings if f["level"] == "warning")
    triggered_rules = len({f["code"] for f in findings})
    score = max(0, 100 - blockers * 18 - warnings * 8)

    bias_risks: list[str] = []
    for f in findings:
        risk_line = f"{f['title']}：{f['message']}"
        if risk_line not in bias_risks:
            bias_risks.append(risk_line)

    return {
        "schema": QUESTIONNAIRE_REDTEAM_SCHEMA,
        "engine": QUESTIONNAIRE_REDTEAM_ENGINE,
        "ok": True,
        "clean": blockers == 0 and warnings == 0,
        "passed": blockers == 0,
        "score": score,
        "questionCount": len(questions),
        "ruleCodes": list(QUESTIONNAIRE_REDTEAM_RULE_CODES),
        "summary": {
            "questions": len(questions),
            "blockers": blockers,
            "warnings": warnings,
            "reviews": warnings,
            "errors": blockers,
            "triggeredRules": triggered_rules,
            "passedRules": len(QUESTIONNAIRE_REDTEAM_RULE_CODES) - triggered_rules,
            "totalRules": len(QUESTIONNAIRE_REDTEAM_RULE_CODES),
            "total": len(findings),
        },
        "findings": findings,
        "biasRisks": bias_risks,
    }
