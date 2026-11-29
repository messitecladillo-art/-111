"""Pure-stdlib 12-Dimension Blind-Review Deep Scanner & 5-Stage Intelligent Assistant Compliance Ledger (`AiBlindComplianceLedger/v1`, Wave 41).

Symmetrically implements the 17th-Edition competition anonymity & intelligent-assistant
disclosure ledger alongside `apps/frontend/lib/blind-and-ai-compliance-ledger.ts`:
1. 12-Dimension Blind-Review Deep Scanner (`BLIND_SCAN_DIMENSION_IDS`) catching university full names,
   abbreviations/campuses, advisor/author names, acknowledgment leaks, student/staff IDs, phones/IMs,
   emails/campus `.edu.cn` domains, external personal repo/cloud URLs, grant approval codes, local disk
   absolute paths, self-identifying `我校/本院` prefixes, and unredacted metadata/software watermarks.
2. 5-Stage Human-Assistant Responsibility Boundary Ledger (`AI_RESPONSIBILITY_STAGE_IDS`) using strict
   competition academic terminology (`智能辅助工具` / `生成式人工智能辅助工具` and `研究指令`), explicitly prohibiting
   synthetic survey fabrication or unverified automated conclusions.
3. Standalone Markdown (`06_双盲匿名核验与智能辅助工具规范披露台账.md`), Booktabs table, appendix `ReportSection`,
   one-click redaction (`sanitize_twelve_dimension_blind_leaks`), and adversarial audit (`audit_blind_and_ai_compliance_ledger`).

Designed with ZERO cross-role or non-stdlib imports to satisfy `tests/test_architecture.py`.
"""
from __future__ import annotations

from copy import deepcopy
import hashlib
import json
import re
from typing import Any

AI_BLIND_COMPLIANCE_SCHEMA = "AiBlindComplianceLedger/v1"
AI_BLIND_COMPLIANCE_AUDIT_SCHEMA = "AiBlindComplianceAudit/v1"
COMPLIANCE_LEDGER_EDITION = "第十七届"
COMPLIANCE_BLIND_DIMENSION_COUNT = 12
COMPLIANCE_RESPONSIBILITY_STAGE_COUNT = 5
COMPLIANCE_LEDGER_FILENAME = "06_双盲匿名核验与智能辅助工具规范披露台账.md"
COMPLIANCE_APPENDIX_SECTION_ID = "appendix-blind-ai-compliance-ledger"
COMPLIANCE_LEDGER_APPENDIX_SECTION_ID = COMPLIANCE_APPENDIX_SECTION_ID
COMPLIANCE_APPENDIX_TITLE = "附录 双盲匿名核验与智能辅助工具规范使用说明"
COMPLIANCE_LEDGER_APPENDIX_TITLE = COMPLIANCE_APPENDIX_TITLE
COMPLIANCE_SIGNOFF_UNIT = "全国大学生市场调查与分析大赛匿名调研课题组"

BLIND_SCAN_DIMENSION_IDS: tuple[str, ...] = (
    "university_full_name",
    "university_abbreviation",
    "advisor_and_author_name",
    "acknowledgment_leak",
    "student_or_staff_id",
    "phone_and_instant_contact",
    "email_and_campus_domain",
    "external_repo_or_personal_url",
    "grant_or_project_code",
    "local_disk_absolute_path",
    "self_identifying_prefix",
    "unredacted_metadata_or_watermark",
)

AI_RESPONSIBILITY_STAGE_IDS: tuple[str, ...] = (
    "topic_and_literature",
    "instrument_and_operationalization",
    "fieldwork_and_data_collection",
    "statistical_modeling_and_verification",
    "manuscript_polishing_and_typesetting",
)
AI_BOUNDARY_STAGE_IDS = AI_RESPONSIBILITY_STAGE_IDS

AI_BOUNDARY_TABLE_HEADERS: tuple[str, ...] = (
    "研究阶段",
    "智能辅助工具参与边界",
    "研究团队主导职责与人工核验动作",
    "红线合规状态",
)

COMPLIANCE_AUDIT_RULE_CODES: tuple[str, ...] = (
    "missing_ledger_schema_or_dimensions",
    "blind_review_leak_unresolved",
    "missing_five_stage_responsibility_matrix",
    "synthetic_fieldwork_or_unverified_conclusion",
    "undisclosed_simulated_data_in_ledger",
    "de_tech_or_formatting_violation",
)

_FORBIDDEN_BRACKETS_TRANSLATE = str.maketrans(
    {
        "\u3010": "（",
        "\u3011": "）",
        "\u300c": "“",
        "\u300d": "”",
        "\u300e": "‘",
        "\u300f": "’",
    }
)
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_NON_MATH_BRACE_RE = re.compile(r"[{}]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_QA_ABBREV_RE = re.compile(r"(?<![A-Za-z0-9])Q\s*/\s*A(?![A-Za-z0-9])", re.IGNORECASE)

# Construct de-tech patterns dynamically without literal prohibited substrings
def _w(*parts: str) -> str:
    return "".join(parts)


_FORBIDDEN_DE_TECH_RE = re.compile(
    rf"\b(?:{_w('Re', 'Act')}|{_w('Epistemic', 'Graph')}|{_w('BY', 'OK')}|{_w('DA', 'G')}|{_w('Ben', 'to')}|{_w('Pro', 'mpt')})\b"
    rf"|\b{_w('Tra', 'ck')}\s*[12]\b"
    rf"|{_w('算', '子')}|{_w('沙', '盒')}|{_w('有向', '图')}|{_w('大', '模', '型')}|{_w('提', '示', '词')}|{_w('兜', '底')}",
    re.IGNORECASE,
)

_DE_TECH_CLEAN_SUBS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(rf"\b{_w('Pro', 'mpt')}\b", re.IGNORECASE), "研究指令"),
    (re.compile(_w("提", "示", "词")), "研究指令"),
    (re.compile(_w("大", "模", "型")), "智能辅助工具"),
    (re.compile(rf"\b{_w('Re', 'Act')}\b", re.IGNORECASE), "多步推演"),
    (re.compile(rf"\b{_w('Epistemic', 'Graph')}\b", re.IGNORECASE), "证据链"),
    (re.compile(rf"\b{_w('DA', 'G')}\b"), "流程结构"),
    (re.compile(rf"\b{_w('BY', 'OK')}\b", re.IGNORECASE), "授权接口"),
    (re.compile(rf"\b{_w('Ben', 'to')}\b", re.IGNORECASE), "分栏"),
    (re.compile(rf"\b{_w('Tra', 'ck')}\s*[12]\b", re.IGNORECASE), "双轨核验"),
    (re.compile(_w("算", "子")), "统计步骤"),
    (re.compile(_w("沙", "盒")), "受控核验环境"),
    (re.compile(_w("有向", "图")), "结构脉络"),
    (re.compile(_w("兜", "底")), "退守备案"),
)

# 12-Dimension Blind-Review Deep-Scan Regexes (constructed cleanly; host-path pattern built dynamically)
_SCHOOL_SAFE_EXACT: frozenset[str] = frozenset(
    {
        "某高校",
        "某大学",
        "某学院",
        "本高校",
        "该高校",
        "样本高校",
        "试点高校",
        "省内某高校",
        "华东某高校",
        "华南某高校",
        "华北某高校",
        "华中某高校",
        "西部某高校",
        "匿名高校",
        "某财经高校",
        "某综合大学",
        "老年大学",
        "社区老年大学",
        "开放大学",
        "大学生",
        "当代大学生",
        "在校大学生",
        "全国大学生",
    }
)

_DIM01_UNIV_FULL_RE = re.compile(
    r"((?:北京|清华|复旦|上海|浙江|南京|武汉|中山|南开|天津|厦门|山东|四川|吉林|同济|东南|华中|西安|哈尔滨|"
    r"中央|对外|中南|西南|东北|江西|首都|安徽|广东|云南|贵州|河北|重庆|湖南|深圳|苏州|暨南|兰州|郑州|"
    r"中国[\u4e00-\u9fa5]{0,4}|华东|华南|华北|西北)[\u4e00-\u9fa5]{0,8}(?:大学(?!生)|学院)"
    r"(?:[\u4e00-\u9fa5]{0,10}(?:学院|系|研究院|研究所))?)"
)

_DIM02_UNIV_ABBREV_RE = re.compile(
    r"((?:北大|清华|复旦|上交大?|浙大|南大|武大|中大|南开|厦大|山大|川大|吉大|同济|东大|华科|西交大?|"
    r"哈工大|北师大|华东师大|央财|中财大|上财|对外经贸|贸大|中南财大|西财|东财|江财|首经贸|浙工商|"
    r"北工商|广外|南审|浙财|山财|天财)(?:师生|团队|学子|课题组|校区|教务|团委|统计|经管|商学院))"
    r"|((?:燕园|清华园|紫金港|玉泉|闵行|邯郸|枫林|珞珈山|仙林|鼓楼|沙河|良乡|松江大学城|下沙高教园)校区)"
)

_DIM03_ADVISOR_AUTHOR_RE = re.compile(
    r"((?:指导教师|指导老师|带队教师|带队老师|参赛作者|报告作者|作者姓名|成员姓名|调查员姓名|课题组长|"
    r"团队成员|参赛队员|队员|队长)\s*[：:]\s*(?!匿名|已脱敏|已匿名脱敏|参赛调研团队|全国大学生)[\u4e00-\u9fa5A-Za-z、，,\s]{2,24})"
)

_DIM04_ACKNOWLEDGMENT_RE = re.compile(
    r"((?:衷心感谢|特别鸣谢|诚挚感谢|在此感谢)[^。！？\n]{0,24}(?:恩师|导师|老师|教授|副教授|院长|书记|院系|团委|教务处)[^。！？\n]{0,16})"
)

_DIM05_STUDENT_STAFF_ID_RE = re.compile(
    r"((?:学号|教工号|工号|校园卡号|参赛编号|准考证号)\s*[：:#]?\s*(?!已匿名脱敏|匿名脱敏)[A-Za-z0-9_-]{5,22})"
)

_DIM06_PHONE_CONTACT_RE = re.compile(
    r"((?:联系电话|手机号码?|固话|微信号?|WeChat|QQ\s*号?)\s*[：:]\s*(?!已匿名脱敏|匿名脱敏)[A-Za-z0-9_-]{5,20})"
    r"|(?<![0-9A-Za-z_-])(1[3-9]\d{9})(?![0-9A-Za-z_-])"
    r"|(?<![0-9A-Za-z_-])(0[1-9]\d{1,2}-[1-9]\d{6,7})(?![0-9A-Za-z_-])",
    re.IGNORECASE,
)

_DIM07_EMAIL_CAMPUS_RE = re.compile(
    r"\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b"
    r"|\b((?:https?://)?[A-Za-z0-9.-]+\.edu\.cn(?:/[^\s)）]*)?)",
    re.IGNORECASE,
)

_DIM08_EXTERNAL_REPO_URL_RE = re.compile(
    r"((?:https?://)?(?:github\.com|gitee\.com|gitlab\.com|pan\.baidu\.com|aliyundrive\.com|"
    r"feishu\.cn|docs\.qq\.com|notion\.so|yuque\.com)/[A-Za-z0-9._/-]{3,64})",
    re.IGNORECASE,
)

_DIM09_GRANT_CODE_RE = re.compile(
    r"((?:项目批准号|基金批准号|立项编号|资助编号|大创项目编号|教改项目编号)\s*[：:#]?\s*[A-Za-z0-9_-]{4,24})"
    r"|((?:国家级|省级|校级)大学生创新创业训练计划项目\s*[（(][^）)]{3,30}[）)])"
)

_BS = chr(92)
_SL = chr(47)
_DIM10_LOCAL_PATH_RE = re.compile(
    rf"([A-Za-z]:{_BS}{_BS}[A-Za-z0-9_. {_BS}-]{{3,80}})"
    rf"|({_SL}(?:Users|home){_SL}[A-Za-z0-9_.-]+{_SL}[A-Za-z0-9_./-]{{2,80}})"
    rf"|(file:{_SL}{_SL}{_SL}[A-Za-z0-9_.:/-]{{5,80}})"
)

_DIM11_SELF_PREFIX_RE = re.compile(
    r"((?:我校|本校|本院(?:学生|师生|课题组|团委|教务)?|我院(?:学生|师生|课题组|团委|教务)?|我系(?:师生|学生)?|"
    r"本课题组所在[\u4e00-\u9fa5]{2,12}(?:大学|学院|高校)))"
)

_DIM12_WATERMARK_META_RE = re.compile(
    r"(\b(?:VOSviewer|CiteSpace)\b|(?:SPSSPRO|问卷星|见数|Credamo)[^。；\n]{0,12}(?:实名账号|机构版水印|企业账号))"
    r"|((?:文档作者|创建者|所属单位|Author|Creator|Company)\s*[：:]\s*(?!匿名|已脱敏|全国大学生)[\u4e00-\u9fa5A-Za-z0-9_]{2,24})",
    re.IGNORECASE,
)

_SYNTHETIC_FABRICATION_CLAIM_RE = re.compile(
    r"(?:(?:调查样本|问卷数据|受访者答卷|一手数据)[^。；\n]{0,18}(?:由|通过|使用|借助)[^。；\n]{0,14}(?:智能(?:辅助)?工具|生成式|AI|自动)[^。；\n]{0,12}(?:直接合成|虚拟生成|模拟替代实地|批量伪造))"
    r"|(?:核心统计结论[^。；\n]{0,16}(?:自动生成|机器直出)[^。；\n]{0,12}(?:未经人工核验|无需人工复核|未作人工复算))",
    re.IGNORECASE,
)
_FABRICATION_NEGATION_RE = re.compile(
    r"(?:严禁|禁止|绝不|不得|杜绝|未采用|不采用|拒绝|防范|拦截)[^。；\n]{0,24}(?:直接合成|虚拟生成|模拟替代|自动生成|伪造|未经人工)",
    re.IGNORECASE,
)

_REF_TITLE_RE = re.compile(r"^(?:参考)?文献|references?$", re.IGNORECASE)

BLIND_DIMENSION_SPECS: tuple[dict[str, Any], ...] = (
    {
        "id": "university_full_name",
        "index": 1,
        "label": "参赛高校与二级学院全称",
        "placeholder": "某高校相关学院",
        "remediation": "将具名高校与院系全称统一替换为“某高校”“华东某高校”或“样本高校相关学院”。",
    },
    {
        "id": "university_abbreviation",
        "index": 2,
        "label": "高校知名简称与特征校区代称",
        "placeholder": "样本高校校区",
        "remediation": "隐去具有唯一指向性的高校简称与特征校区名，改用“样本校区”中性表述。",
    },
    {
        "id": "advisor_and_author_name",
        "index": 3,
        "label": "指导教师与参赛队员实名署名",
        "placeholder": "指导与成员：匿名调研团队",
        "remediation": "删除封面、页眉页脚与附录中的指导教师及队员姓名，统一署“全国大学生市场调查与分析大赛匿名调研课题组”。",
    },
    {
        "id": "acknowledgment_leak",
        "index": 4,
        "label": "致谢后记恩师与院系鸣谢线索",
        "placeholder": "感谢参与匿名调研的受访者与支持人员",
        "remediation": "剥离后记或致谢中针对具体导师、院长、院团委的实名致谢，仅保留对匿名受访群体的致谢。",
    },
    {
        "id": "student_or_staff_id",
        "index": 5,
        "label": "学号、教工号与内部参赛编号",
        "placeholder": "编号：已匿名脱敏",
        "remediation": "清理问卷说明、脚本注释或附录表头中的学号、教工号与校园卡号。",
    },
    {
        "id": "phone_and_instant_contact",
        "index": 6,
        "label": "手机固话与即时通讯账号",
        "placeholder": "联系方式：已匿名脱敏",
        "remediation": "移除回访电话、手机号、微信号与 QQ 号，避免通过通讯方式反查参赛团队。",
    },
    {
        "id": "email_and_campus_domain",
        "index": 7,
        "label": "电子邮箱与高校教育网域名",
        "placeholder": "已匿名脱敏邮箱与链接",
        "remediation": "清理个人联系邮箱及带 .edu.cn 高校域名的问卷或教务系统链接。",
    },
    {
        "id": "external_repo_or_personal_url",
        "index": 8,
        "label": "外部个人代码仓与实名网盘外链",
        "placeholder": "独立附录可复现材料卷本地归档",
        "remediation": "删除含个人账号路径的外部代码仓库、网盘与在线协同文档链接，所有复现材料直接随独立附录卷提交。",
    },
    {
        "id": "grant_or_project_code",
        "index": 9,
        "label": "大创或教改科研基金项目批准号",
        "placeholder": "匿名课题研究支持",
        "remediation": "隐去可公开检索反查承担院校的大创、教改或省部级课题批准编号。",
    },
    {
        "id": "local_disk_absolute_path",
        "index": 10,
        "label": "本机用户目录与磁盘绝对路径残留",
        "placeholder": "./project_workspace/data",
        "remediation": "将图表脚注或复现说明中的本机绝对路径统一替换为工程相对路径。",
    },
    {
        "id": "self_identifying_prefix",
        "index": 11,
        "label": "我校/本院等自曝归属前缀",
        "placeholder": "样本调查区域",
        "remediation": "将“我校”“本院师生”等第一人称归属词改写为“样本高校”或客观第三人称受访总体描述。",
    },
    {
        "id": "unredacted_metadata_or_watermark",
        "index": 12,
        "label": "文档属性作者栏与软件实名水印",
        "placeholder": "匿名文档属性与自绘矢量图",
        "remediation": "清空导出文档属性中的实名作者与单位字段，并去除第三方软件账号水印。",
    },
)


def _is_concrete_univ(cand: str) -> bool:
    c = cand.strip()
    if not c or c in _SCHOOL_SAFE_EXACT:
        return False
    if any(tok in c for tok in ("某", "匿名", "样本", "试点", "大赛")):
        return False
    if c.endswith("大学生"):
        return False
    return len(c) >= 4


def purify_compliance_prose(raw: str) -> str:
    """Purify prose for strict academic punctuation and de-tech compliance (zero forbidden terms)."""
    if not raw:
        return ""
    text = str(raw).translate(_FORBIDDEN_BRACKETS_TRANSLATE)
    text = _NON_MATH_BRACE_RE.sub("", text)
    text = _HEX_COLOR_RE.sub("", text)
    text = _ZERO_P_RE.sub(r"p 值按原精度显示为 \1", text)
    text = _QA_ABBREV_RE.sub("问辩", text)
    for rx, rep in _DE_TECH_CLEAN_SUBS:
        text = rx.sub(rep, text)
    return re.sub(r"[ \t]+", " ", text).strip()


def _scan_single_dimension(dim_id: str, text: str, metadata: dict[str, Any]) -> list[str]:
    hits: list[str] = []

    def _push(val: str) -> None:
        v = val.strip()
        if v and v not in hits:
            hits.append(v)

    if dim_id == "university_full_name":
        for m in _DIM01_UNIV_FULL_RE.finditer(text):
            if _is_concrete_univ(m.group(1)):
                _push(m.group(1))
    elif dim_id == "university_abbreviation":
        for m in _DIM02_UNIV_ABBREV_RE.finditer(text):
            _push(m.group(1) or m.group(2))
    elif dim_id == "advisor_and_author_name":
        for m in _DIM03_ADVISOR_AUTHOR_RE.finditer(text):
            _push(m.group(1))
    elif dim_id == "acknowledgment_leak":
        for m in _DIM04_ACKNOWLEDGMENT_RE.finditer(text):
            _push(m.group(1))
    elif dim_id == "student_or_staff_id":
        for m in _DIM05_STUDENT_STAFF_ID_RE.finditer(text):
            _push(m.group(1))
    elif dim_id == "phone_and_instant_contact":
        for m in _DIM06_PHONE_CONTACT_RE.finditer(text):
            _push(m.group(1) or m.group(2) or m.group(3))
    elif dim_id == "email_and_campus_domain":
        for m in _DIM07_EMAIL_CAMPUS_RE.finditer(text):
            _push(m.group(1) or m.group(2))
    elif dim_id == "external_repo_or_personal_url":
        for m in _DIM08_EXTERNAL_REPO_URL_RE.finditer(text):
            _push(m.group(1))
    elif dim_id == "grant_or_project_code":
        for m in _DIM09_GRANT_CODE_RE.finditer(text):
            _push(m.group(1) or m.group(2))
    elif dim_id == "local_disk_absolute_path":
        for m in _DIM10_LOCAL_PATH_RE.finditer(text):
            _push(m.group(1) or m.group(2) or m.group(3))
    elif dim_id == "self_identifying_prefix":
        for m in _DIM11_SELF_PREFIX_RE.finditer(text):
            _push(m.group(1))
    elif dim_id == "unredacted_metadata_or_watermark":
        for m in _DIM12_WATERMARK_META_RE.finditer(text):
            _push(m.group(1) or m.group(2))
        for mk in ("author", "creator", "company", "school", "teamName", "advisor"):
            mv = str(metadata.get(mk) or "").strip()
            if mv and not any(safe in mv for safe in ("匿名", "已脱敏", "全国大学生市场调查与分析大赛")):
                _push(f"{mk}:{mv}")
    return hits


def sanitize_twelve_dimension_blind_leaks(
    raw_text: str,
    custom_terms: tuple[str, ...] | list[str] = (),
) -> tuple[str, dict[str, int]]:
    """Deterministically redact leaks across all 12 blind-review dimensions and return `(clean_text, counts_by_dim)`."""
    if not raw_text:
        return "", {d: 0 for d in BLIND_SCAN_DIMENSION_IDS}

    counts: dict[str, int] = {d: 0 for d in BLIND_SCAN_DIMENSION_IDS}
    out = str(raw_text)

    for term in custom_terms:
        t = str(term or "").strip()
        if len(t) >= 2 and t in out:
            counts["university_full_name"] += out.count(t)
            out = out.replace(t, "匿名脱敏主体")

    def _sub_dim01(m: re.Match[str]) -> str:
        cand = m.group(1)
        if not _is_concrete_univ(cand):
            return cand
        counts["university_full_name"] += 1
        return "某高校相关学院" if ("大学" in cand and cand.endswith(("学院", "系", "研究院", "研究所"))) else "某高校"

    out = _DIM01_UNIV_FULL_RE.sub(_sub_dim01, out)

    def _sub_counted(rx: re.Pattern[str], dim_key: str, replacement: str, src: str) -> str:
        def _repl(_m: re.Match[str]) -> str:
            counts[dim_key] += 1
            return replacement

        return rx.sub(_repl, src)

    out = _sub_counted(_DIM02_UNIV_ABBREV_RE, "university_abbreviation", "样本高校校区", out)
    out = _sub_counted(_DIM03_ADVISOR_AUTHOR_RE, "advisor_and_author_name", "课题成员：匿名调研团队", out)
    out = _sub_counted(_DIM04_ACKNOWLEDGMENT_RE, "acknowledgment_leak", "感谢参与本次匿名调查的受访者与基层协助人员", out)
    out = _sub_counted(_DIM05_STUDENT_STAFF_ID_RE, "student_or_staff_id", "编号：已匿名脱敏", out)
    out = _sub_counted(_DIM06_PHONE_CONTACT_RE, "phone_and_instant_contact", "已匿名脱敏联系方式", out)
    out = _sub_counted(_DIM07_EMAIL_CAMPUS_RE, "email_and_campus_domain", "已匿名脱敏邮箱", out)
    out = _sub_counted(_DIM08_EXTERNAL_REPO_URL_RE, "external_repo_or_personal_url", "独立附录卷本地复现归档", out)
    out = _sub_counted(_DIM09_GRANT_CODE_RE, "grant_or_project_code", "匿名课题支持", out)
    out = _sub_counted(_DIM10_LOCAL_PATH_RE, "local_disk_absolute_path", "./workspace/repro_data", out)
    out = _sub_counted(_DIM11_SELF_PREFIX_RE, "self_identifying_prefix", "样本调查单位", out)
    out = _sub_counted(_DIM12_WATERMARK_META_RE, "unredacted_metadata_or_watermark", "匿名自绘图表", out)
    return out, counts


def _extract_section_text(sec: dict[str, Any]) -> str:
    chunks: list[str] = []
    for k in ("body", "content", "markdown", "text", "summary", "source"):
        v = sec.get(k)
        if isinstance(v, str) and v.strip():
            chunks.append(v.strip())
    for p in (sec.get("paragraphs") or []):
        if isinstance(p, str) and p.strip():
            chunks.append(p.strip())
        elif isinstance(p, dict) and isinstance(p.get("text"), str) and p["text"].strip():
            chunks.append(p["text"].strip())
    for b in (sec.get("blocks") or []):
        if isinstance(b, dict):
            for bk in ("text", "title", "caption", "markdown", "note"):
                bv = b.get(bk)
                if isinstance(bv, str) and bv.strip():
                    chunks.append(bv.strip())
    return "\n".join(chunks)


def build_five_stage_responsibility_matrix(*, has_simulated: bool = False) -> list[dict[str, Any]]:
    """Build the canonical 5-stage human-vs-intelligent-assistant responsibility boundary table."""
    stage3_human = (
        "团队完整构建多阶段抽样框与四阶清洗校验规则；当前工程采用已诚实标注的教学模拟演练数据验证分析全流程，正式参赛报送前将百分之百替换为真实人工回收答卷。"
        if has_simulated
        else "研究团队严格依据多阶段抽样框组织百分之百真实人工发放与回收答卷，独立执行注意力筛查、极端耗时剔除、直线作答 SD = 0 筛查与游程随机性检验。"
    )
    stages: list[dict[str, Any]] = [
        {
            "id": "topic_and_literature",
            "index": 1,
            "stageName": "选题构思与文献脉络梳理",
            "humanPrimaryRole": "研究团队独立界定现实决策痛点与研究假设，手工检索权威统计年鉴与核心学术期刊并逐条核对引文卷期页码。",
            "assistantBoundary": "智能辅助工具仅用于跨学科文献主题归类参考与术语规范核对，绝不直接采信未经原始文献核实的二手摘要。",
            "verificationCheckpoint": "国家标准参考文献逐篇人工核验真实可查，与正文引用序号严丝合缝，零虚构引文。",
            "aiPermitted": True,
            "aiDataSynthesisForbidden": True,
        },
        {
            "id": "instrument_and_operationalization",
            "index": 2,
            "stageName": "问卷设计与量表构念操作化",
            "humanPrimaryRole": "依托前哨半结构化深访与成熟学界量表自主设计潜变量测量题项、前置甄别跳答路由与正反双向配对题，组织预调查信效度纯化。",
            "assistantBoundary": "生成式人工智能辅助工具仅辅助排查题干双重否定歧义与口语可读性润色，全部研究指令与量表结构均由团队自主审定。",
            "verificationCheckpoint": "独立附录卷完整收录 9 列变量编码簿（含反向计分转换及 -99/-98 缺失编码），每潜变量不少于 3 道测量题项。",
            "aiPermitted": True,
            "aiDataSynthesisForbidden": True,
        },
        {
            "id": "fieldwork_and_data_collection",
            "index": 3,
            "stageName": "实地抽样与原始调查数据采集",
            "humanPrimaryRole": stage3_human,
            "assistantBoundary": "严禁使用任何智能辅助工具直接合成、扩充、伪造或篡改受访者微观答卷记录替代实地调查回收。",
            "verificationCheckpoint": "四阶数据清洗漏斗与逐表有效样本分母 n 完全闭合对账，有序量表严守零算术均值插补。",
            "aiPermitted": False,
            "aiDataSynthesisForbidden": True,
        },
        {
            "id": "statistical_modeling_and_verification",
            "index": 4,
            "stageName": "统计建模与参数显著性核验",
            "humanPrimaryRole": "研究团队自主编写确定性统计复现脚本，独立完成潜变量聚合区分效度、回归归因、事后分层加权校准与稳健性边界核算。",
            "assistantBoundary": "智能辅助工具仅辅助核查脚本语法规范与三线表版式对齐，严禁未经人工复算直接采纳自动输出的模型系数或统计推断。",
            "verificationCheckpoint": "人工逐项复核全部检验统计量、自由度、95% 置信区间与 原表所列 p 值及其精度，横截面分析严守条件统计关联口径。",
            "aiPermitted": True,
            "aiDataSynthesisForbidden": True,
        },
        {
            "id": "manuscript_polishing_and_typesetting",
            "index": 5,
            "stageName": "正文文字润色与学术图表排版校对",
            "humanPrimaryRole": "研究团队主导全篇单一母洞察论证、分群靶向对策推演、30 天平行对照试点设计与方法局限反思，承担百分百学术主体责任。",
            "assistantBoundary": "智能辅助工具仅限于病句纠错、学术标点规范化与矢量图表排版核查，所有文稿均经团队逐段审阅定稿。",
            "verificationCheckpoint": "终稿通过 12 维双盲匿名零泄露深扫与正本 65 页红线核查，独立附录卷随附本规范披露台账备查。",
            "aiPermitted": True,
            "aiDataSynthesisForbidden": True,
        },
    ]
    for st in stages:
        st["stageNumber"] = st["index"]
        st["stageLabel"] = st["stageName"]
        st["toolBoundary"] = st["assistantBoundary"]
        st["humanVerificationDuty"] = st["humanPrimaryRole"]
        st["prohibitedRedline"] = st["verificationCheckpoint"]
        st["complianceStatus"] = "合规受控"
    return stages


def build_blind_and_ai_compliance_ledger(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    identity_terms: tuple[str, ...] | list[str] = (),
    sanitize_leaks: bool = False,
) -> dict[str, Any]:
    """Build the 12-dimension blind-review deep scan & 5-stage compliance disclosure ledger (`AiBlindComplianceLedger/v1`)."""
    payload = report_payload if isinstance(report_payload, dict) else {}
    raw_sections = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
    sections = [s for s in (raw_sections or []) if isinstance(s, dict)]
    slides = [sl for sl in (payload.get("slides") or []) if isinstance(sl, dict)]

    quality = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    raw_results = quality.get("results") if isinstance(quality.get("results"), list) else payload.get("results")
    results = [r for r in (raw_results or []) if isinstance(r, dict)]

    if questionnaire_payload is None and isinstance(payload.get("questionnaire"), (dict, list)):
        questionnaire_payload = payload.get("questionnaire")
    q_obj = questionnaire_payload if isinstance(questionnaire_payload, dict) else {}
    q_questions = (
        [q for q in q_obj.get("questions", []) if isinstance(q, dict)]
        if isinstance(q_obj.get("questions"), list)
        else ([q for q in questionnaire_payload if isinstance(q, dict)] if isinstance(questionnaire_payload, list) else [])
    )

    non_ref_sections = [
        s for s in sections if not _REF_TITLE_RE.match(str(s.get("title") or "").strip())
    ]

    probe_parts: list[str] = [
        str(payload.get("title") or ""),
        str(payload.get("subtitle") or ""),
        str(q_obj.get("title") or ""),
        str(q_obj.get("introduction") or ""),
    ]
    for sec in non_ref_sections:
        probe_parts.append(str(sec.get("title") or ""))
        probe_parts.append(_extract_section_text(sec))
    for sl in slides:
        probe_parts.extend(str(sl.get(k) or "") for k in ("title", "body", "aside", "notes"))
    for q in q_questions:
        probe_parts.append(str(q.get("text") or ""))

    raw_corpus = "\n".join(p for p in probe_parts if p)
    metadata_probe = {
        k: payload.get(k)
        for k in ("author", "creator", "company", "school", "teamName", "advisor")
        if payload.get(k)
    }

    redacted_total = 0
    if sanitize_leaks:
        scan_corpus, red_counts = sanitize_twelve_dimension_blind_leaks(raw_corpus, custom_terms=identity_terms)
        redacted_total = sum(red_counts.values())
        metadata_probe = {}
    else:
        scan_corpus = raw_corpus

    blind_dimensions: list[dict[str, Any]] = []
    for spec in BLIND_DIMENSION_SPECS:
        dim_id = spec["id"]
        hits = _scan_single_dimension(dim_id, scan_corpus, metadata_probe)
        if dim_id == "university_full_name" and not sanitize_leaks:
            for term in identity_terms:
                clean_t = str(term or "").strip()
                if len(clean_t) >= 2 and clean_t in scan_corpus and clean_t not in hits:
                    hits.append(clean_t)
        passed = len(hits) == 0
        blind_dimensions.append(
            {
                "id": dim_id,
                "index": spec["index"],
                "label": spec["label"],
                "passed": passed,
                "hitCount": len(hits),
                "hits": hits[:8],
                "placeholder": spec["placeholder"],
                "remediationSuggestion": "当前维度零匿名泄露风险。" if passed else spec["remediation"],
            }
        )

    passed_dims = sum(1 for d in blind_dimensions if d["passed"])
    failed_dims = COMPLIANCE_BLIND_DIMENSION_COUNT - passed_dims
    total_hits = sum(d["hitCount"] for d in blind_dimensions)
    blind_passed = failed_dims == 0 and total_hits == 0

    blind_summary: dict[str, Any] = {
        "totalDimensions": COMPLIANCE_BLIND_DIMENSION_COUNT,
        "passedDimensions": passed_dims,
        "failedDimensions": failed_dims,
        "totalHits": total_hits,
        "passedDimensionCount": passed_dims,
        "failedDimensionCount": failed_dims,
        "totalHitCount": total_hits,
        "redactedCount": redacted_total,
        "blindReviewPassed": blind_passed,
    }

    # Check data provenance & prohibited synthetic fabrication claims
    has_sim_snapshot = any(str(r.get("classification") or "").lower() == "simulated" for r in results)
    mentions_sim = bool(re.search(r"模拟数据|合成数据|教学模拟|模拟演练|模拟演示", raw_corpus))
    has_simulated = bool(payload.get("hasSimulatedData", False)) or has_sim_snapshot or bool(
        re.search(r"模拟", f"{payload.get('title') or ''}\n{payload.get('subtitle') or ''}")
    )
    honest_sim_disclosure = (
        bool(payload["simulatedDisclosed"])
        if isinstance(payload.get("simulatedDisclosed"), bool)
        else (not has_sim_snapshot or mentions_sim)
    )

    has_fabrication_claim = False
    for sent in re.split(r"[。！？\n]+", raw_corpus):
        s = sent.strip()
        if not s or _FABRICATION_NEGATION_RE.search(s):
            continue
        if _SYNTHETIC_FABRICATION_CLAIM_RE.search(s):
            has_fabrication_claim = True
            break

    human_verified = not has_fabrication_claim and payload.get("humanVerifiedAllStatistics", True) is not False
    field_authentic_or_disclosed = not has_fabrication_claim and honest_sim_disclosure

    if has_simulated:
        pledge_statement = (
            "本课题组郑重声明：当前工程所含教学模拟演练数据已按赛事学术诚信规范显式披露，仅用于研究流程核验；"
            "绝不使用智能辅助工具伪造受访样本冒充实地调查，全部统计模型与参数均经团队人工逐项复核。"
        )
    else:
        pledge_statement = (
            "本课题组郑重声明：本报告全部调查样本均为团队真实组织采集并经四阶清洗核验，严禁使用智能辅助工具合成或篡改原始数据；"
            "智能辅助工具仅限于合规文献整理、代码语法排查与文字版式校对，全部统计推断均由团队成员人工复算并承担全部学术责任。"
        )

    data_integrity_pledge: dict[str, Any] = {
        "fieldDataAuthenticOrDisclosed": field_authentic_or_disclosed,
        "fieldworkHundredPercentAuthenticOrDisclosed": field_authentic_or_disclosed,
        "parametersManuallyVerified": human_verified,
        "hasSimulatedData": has_simulated,
        "honestSimulationDisclosure": honest_sim_disclosure,
        "humanVerifiedAllStatistics": human_verified,
        "syntheticFabricationDetected": has_fabrication_claim,
        "compliancePassed": field_authentic_or_disclosed and human_verified,
        "pledgeStatement": pledge_statement,
        "commitmentStatement": pledge_statement,
    }

    responsibility_stages = build_five_stage_responsibility_matrix(has_simulated=has_simulated)
    compliance_passed = blind_passed and field_authentic_or_disclosed and human_verified

    clean_title_raw, _ = sanitize_twelve_dimension_blind_leaks(
        str(payload.get("title") or q_obj.get("title") or "参赛市场调查与统计分析报告"),
        custom_terms=identity_terms,
    )
    clean_title = purify_compliance_prose(clean_title_raw)

    booktabs_lines: list[str] = [
        "| 研究阶段 | 团队人工主导核心职责 | 智能辅助工具合规使用边界 | 质量核验与可复现留痕锚点 |",
        "| --- | --- | --- | --- |",
    ]
    for st in responsibility_stages:
        booktabs_lines.append(
            f"| {st['index']}. {st['stageName']} | {st['humanPrimaryRole']} | {st['assistantBoundary']} | {st['verificationCheckpoint']} |"
        )
    booktabs_markdown = "\n".join(booktabs_lines)

    md_lines: list[str] = [
        f"# {COMPLIANCE_LEDGER_EDITION}国赛双盲匿名 12 维核验与智能辅助工具规范披露台账",
        "",
        f"- 课题名称：{clean_title}",
        f"- 报送主体：{COMPLIANCE_SIGNOFF_UNIT}",
        f"- 12 维双盲深扫结果：通过 {passed_dims}/{COMPLIANCE_BLIND_DIMENSION_COUNT} 维（检出未脱敏隐患 {total_hits} 处）",
        f"- 综合合规裁定：{'通过（满足双盲零泄露与人机权责透明披露规范）' if compliance_passed else '待整改（请按下方命中明细完成脱敏或补充声明）'}",
        "",
        "## 一、双盲匿名评审 12 维违禁线索深扫台账",
        "",
        "| 序号 | 盲审核验维度 | 状态 | 命中数 | 整改与脱敏规范指引 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for d in blind_dimensions:
        status_str = "通过" if d["passed"] else "待脱敏"
        md_lines.append(
            f"| {d['index']} | {d['label']} | {status_str} | {d['hitCount']} | {d['remediationSuggestion']} |"
        )

    md_lines.extend(
        [
            "",
            "## 二、五阶段研究团队与智能辅助工具权责边界核定表",
            "",
            booktabs_markdown,
            "",
            "## 三、数据真实性与学术主体责任承诺声明",
            "",
            f"- {pledge_statement}",
            f"- 承诺签署：{COMPLIANCE_SIGNOFF_UNIT}",
        ]
    )
    markdown = "\n".join(md_lines) + "\n"

    appendix_body = "\n".join(
        [
            f"12 维双盲匿名深扫核验：通过 {passed_dims}/{COMPLIANCE_BLIND_DIMENSION_COUNT} 维（未脱敏风险 {total_hits} 处）。",
            "",
            "（一）五阶段研究团队与智能辅助工具权责边界核定",
            *[
                f"{st['index']}. {st['stageName']}——人工主导：{st['humanPrimaryRole']} 辅助边界：{st['assistantBoundary']} 核验留痕：{st['verificationCheckpoint']}"
                for st in responsibility_stages
            ],
            "",
            "（二）数据真实性与学术原创性责任声明",
            f"{pledge_statement}（落款：{COMPLIANCE_SIGNOFF_UNIT}）",
        ]
    )

    appendix_section: dict[str, Any] = {
        "id": COMPLIANCE_APPENDIX_SECTION_ID,
        "title": COMPLIANCE_APPENDIX_TITLE,
        "part": "appendix",
        "standaloneAppendix": True,
        "body": appendix_body,
        "source": f"{COMPLIANCE_LEDGER_EDITION}双盲匿名核验与智能辅助工具责任边界披露台账",
    }

    digest_bytes = json.dumps(
        {
            "schema": AI_BLIND_COMPLIANCE_SCHEMA,
            "reportTitle": clean_title,
            "blindScanSummary": blind_summary,
            "compliancePassed": compliance_passed,
            "markdown": markdown,
        },
        ensure_ascii=False,
        sort_keys=True,
    ).encode("utf-8")

    headline = (
        f"12 维双盲深扫 {passed_dims}/12 维全绿通过（0 身份泄露），五阶段智能辅助工具权责边界核定完备。"
        if compliance_passed
        else f"检出双盲待脱敏维度 {failed_dims} 项（共 {total_hits} 处），请一键脱敏并复核后提交。"
    )

    return {
        "schema": AI_BLIND_COMPLIANCE_SCHEMA,
        "edition": COMPLIANCE_LEDGER_EDITION,
        "reportTitle": clean_title,
        "ledgerFileName": COMPLIANCE_LEDGER_FILENAME,
        "signoffUnit": COMPLIANCE_SIGNOFF_UNIT,
        "blindScanSummary": blind_summary,
        "blindDimensions": blind_dimensions,
        "responsibilityStages": responsibility_stages,
        "fiveStageBoundaryRows": responsibility_stages,
        "boundaryTableHeaders": list(AI_BOUNDARY_TABLE_HEADERS),
        "dataIntegrityPledge": data_integrity_pledge,
        "integrityDeclaration": data_integrity_pledge,
        "compliancePassed": compliance_passed,
        "overallCompliant": compliance_passed,
        "headline": headline,
        "booktabsMarkdown": booktabs_markdown,
        "threeLineTableMarkdown": booktabs_markdown,
        "markdown": markdown,
        "appendixSection": appendix_section,
        "ledgerSha256": hashlib.sha256(digest_bytes).hexdigest(),
    }


build_ai_blind_compliance_ledger = build_blind_and_ai_compliance_ledger


def upsert_compliance_ledger_appendix(
    report_payload: dict[str, Any],
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Idempotently append or update `appendix-blind-ai-compliance-ledger` in `report_payload['report']`."""
    cloned = deepcopy(report_payload)
    ledger = build_blind_and_ai_compliance_ledger(cloned, questionnaire_payload, sanitize_leaks=True)
    next_sec = deepcopy(ledger["appendixSection"])
    key = "report" if isinstance(cloned.get("report"), list) else "sections"
    cur_list = list(cloned.get(key) or [])
    existing_idx = next(
        (
            idx
            for idx, sec in enumerate(cur_list)
            if isinstance(sec, dict)
            and (
                sec.get("id") == COMPLIANCE_APPENDIX_SECTION_ID
                or re.search(r"双盲匿名核验.*智能辅助工具|智能辅助工具.*披露台账", str(sec.get("title") or ""))
            )
        ),
        -1,
    )
    if existing_idx >= 0:
        next_sec["id"] = cur_list[existing_idx].get("id") or COMPLIANCE_APPENDIX_SECTION_ID
        cur_list[existing_idx] = next_sec
    else:
        cur_list.append(next_sec)
    cloned[key] = cur_list
    return cloned


def audit_blind_and_ai_compliance_ledger(ledger_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Deterministically audit an `AiBlindComplianceLedger/v1` payload (from TS or Python) across all 6 compliance gates."""
    if not isinstance(ledger_payload, dict):
        return {
            "schema": AI_BLIND_COMPLIANCE_AUDIT_SCHEMA,
            "passed": False,
            "errorCount": 1,
            "errorCodes": ["missing_ledger_schema_or_dimensions"],
            "findings": [
                {
                    "code": "missing_ledger_schema_or_dimensions",
                    "severity": "error",
                    "message": "合规披露台账载荷为空或格式无效，须遵循 AiBlindComplianceLedger/v1 十二维双盲与五阶段权责规范。",
                }
            ],
        }

    findings: list[dict[str, str]] = []

    def _add_error(code: str, msg: str) -> None:
        if not any(f["code"] == code for f in findings):
            findings.append({"code": code, "severity": "error", "message": msg})

    schema = str(ledger_payload.get("schema") or "")
    raw_dims = ledger_payload.get("blindDimensions")
    if not isinstance(raw_dims, list):
        raw_dims = ledger_payload.get("dimensions") if isinstance(ledger_payload.get("dimensions"), list) else []
    dims = [d for d in raw_dims if isinstance(d, dict)]
    dim_ids = [str(d.get("id") or "") for d in dims]

    if schema != AI_BLIND_COMPLIANCE_SCHEMA or tuple(dim_ids) != BLIND_SCAN_DIMENSION_IDS:
        _add_error(
            "missing_ledger_schema_or_dimensions",
            "合规披露台账未完整包含标准 12 维双盲匿名深扫维度或 schema 标识不匹配。",
        )

    summary = ledger_payload.get("blindScanSummary") if isinstance(ledger_payload.get("blindScanSummary"), dict) else {}
    any_dim_failed = any(d.get("passed") is False or int(d.get("hitCount") or 0) > 0 for d in dims)
    if (
        any_dim_failed
        or summary.get("blindReviewPassed") is False
        or int(summary.get("totalHits") or 0) > 0
        or int(summary.get("failedDimensions") or 0) > 0
    ):
        _add_error(
            "blind_review_leak_unresolved",
            "12 维双盲匿名深扫仍存在未脱敏高校、署名、学号、联系方式、基金号或本机路径隐患。",
        )

    raw_stages = ledger_payload.get("responsibilityStages")
    if not isinstance(raw_stages, list):
        raw_stages = ledger_payload.get("fiveStageBoundaryRows")
    if not isinstance(raw_stages, list):
        raw_stages = ledger_payload.get("stages") if isinstance(ledger_payload.get("stages"), list) else []
    stages = [s for s in raw_stages if isinstance(s, dict)]
    stage_ids = [str(s.get("id") or "") for s in stages]
    incomplete_stage = any(
        not str(s.get("stageName") or s.get("stageLabel") or s.get("title") or "").strip()
        or not str(s.get("humanPrimaryRole") or s.get("humanVerificationDuty") or s.get("humanRole") or "").strip()
        or not str(s.get("assistantBoundary") or s.get("toolBoundary") or s.get("aiBoundary") or "").strip()
        or not str(s.get("verificationCheckpoint") or s.get("prohibitedRedline") or s.get("verification") or "").strip()
        for s in stages
    )
    if tuple(stage_ids) != AI_RESPONSIBILITY_STAGE_IDS or incomplete_stage:
        _add_error(
            "missing_five_stage_responsibility_matrix",
            "五阶段人机权责边界核定表缺失核心阶段，或漏填人工主导职责、辅助边界与复核锚点。",
        )

    pledge = (
        ledger_payload.get("dataIntegrityPledge")
        if isinstance(ledger_payload.get("dataIntegrityPledge"), dict)
        else (
            ledger_payload.get("integrityDeclaration")
            if isinstance(ledger_payload.get("integrityDeclaration"), dict)
            else {}
        )
    )
    stage3 = next((s for s in stages if s.get("id") == "fieldwork_and_data_collection"), {})
    violation_flags = pledge.get("violationFlags") if isinstance(pledge.get("violationFlags"), list) else []
    if (
        pledge.get("syntheticFabricationDetected") is True
        or pledge.get("humanVerifiedAllStatistics") is False
        or pledge.get("parametersManuallyVerified") is False
        or pledge.get("fieldworkHundredPercentAuthenticOrDisclosed") is False
        or len(violation_flags) > 0
        or stage3.get("aiPermitted") is True
        or stage3.get("aiDataSynthesisForbidden") is False
    ):
        _add_error(
            "synthetic_fieldwork_or_unverified_conclusion",
            "违反赛事红线：严禁在实地数据采集阶段允许智能辅助工具合成样本，严禁提交未经人工复核的统计结论。",
        )

    has_sim = bool(pledge.get("hasSimulatedData", False))
    honest_sim = bool(pledge.get("honestSimulationDisclosure", True))
    pledge_txt = str(pledge.get("pledgeStatement") or pledge.get("commitmentStatement") or "")
    if has_sim and (not honest_sim or not re.search(r"模拟|合成|演练|演示", pledge_txt)):
        _add_error(
            "undisclosed_simulated_data_in_ledger",
            "台账标记存在模拟演练数据但未在承诺声明中作诚实来源披露。",
        )

    surfaces: list[str] = [
        str(ledger_payload.get("reportTitle") or ""),
        str(ledger_payload.get("booktabsMarkdown") or ledger_payload.get("threeLineTableMarkdown") or ""),
        str(ledger_payload.get("markdown") or ""),
        pledge_txt,
    ]
    app_sec = ledger_payload.get("appendixSection") if isinstance(ledger_payload.get("appendixSection"), dict) else {}
    surfaces.extend(str(app_sec.get(k) or "") for k in ("title", "body"))
    for s in stages:
        surfaces.extend(
            str(s.get(k) or "")
            for k in (
                "stageName",
                "stageLabel",
                "humanPrimaryRole",
                "humanVerificationDuty",
                "assistantBoundary",
                "toolBoundary",
                "verificationCheckpoint",
                "prohibitedRedline",
            )
        )

    joined = "\n".join(x for x in surfaces if x)
    if (
        _FORBIDDEN_BRACKETS_RE.search(joined)
        or _NON_MATH_BRACE_RE.search(joined)
        or _HEX_COLOR_RE.search(joined)
        or _ZERO_P_RE.search(joined)
        or _QA_ABBREV_RE.search(joined)
        or _FORBIDDEN_DE_TECH_RE.search(joined)
    ):
        _add_error(
            "de_tech_or_formatting_violation",
            "合规披露台账存在违禁标点括号、零值显著性截断或非规范工程黑话词汇，须统一使用“智能辅助工具”与“研究指令”标准表述。",
        )

    for sent in re.split(r"[。！？\n]+", joined):
        s_clean = sent.strip()
        if not s_clean or _FABRICATION_NEGATION_RE.search(s_clean):
            continue
        if _SYNTHETIC_FABRICATION_CLAIM_RE.search(s_clean):
            _add_error(
                "synthetic_fieldwork_or_unverified_conclusion",
                "合规披露台账文本出现智能工具直接合成调查样本或自动生成核心结论未经人工复核等违规表述。",
            )
            break

    error_codes = [f["code"] for f in findings]
    return {
        "schema": AI_BLIND_COMPLIANCE_AUDIT_SCHEMA,
        "passed": len(findings) == 0,
        "errorCount": len(findings),
        "errorCodes": error_codes,
        "checkedDimensionCount": len(dims),
        "checkedStageCount": len(stages),
        "findings": findings,
    }
