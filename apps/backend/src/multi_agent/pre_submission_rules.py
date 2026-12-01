"""Unified pre-submission red-team gate for competition readiness, blind anonymity & statistical rigor."""
from __future__ import annotations

import math
import re
from typing import Any

DEFAULT_COMPETITION_17 = "“益普索杯”第十七届全国大学生市场调查与分析大赛"

_SCHOOL_STOP_PREFIX_RE = re.compile(
    r"^(?:在|对|于|向|到|从|由|把|将|给|和|与|及|等|各|多所|许多|不少|很多|部分|各类|各级|"
    r"所在|属地|重点|公办|民办|地方|本科|职业|衔接|结合|联合|依托|面向|覆盖|进入|来自|位于|"
    r"针对|围绕|通过|开展|包括|涉及|比如|例如|如|已|的|了)+"
)
_SCHOOL_GENERIC_TAIL_RE = re.compile(
    r"(?:许多|多所|不少|很多|部分|各类|各级|所在|属地|重点|公办|民办|地方|本科|衔接|结合|联合|"
    r"依托|面向|覆盖|进入|独立|普通|高等|知名|各大|各所|各|某+|哪[所家个]?|本|该|其|全市|全省|全国|该市|本市)$"
)
_BLIND_SCHOOL_RE = re.compile(
    r"(?!某某大学|某某学院|某某职业技术学校|某某理工学院|某高校|某大学|某学院|某职业技术学校|双一流高校|重点高校|公办高校|民办高校|独立学院)"
    r"[\u4e00-\u9fa5]{2,12}(?:大学|学院|职业技术学校|理工学院)(?!生|子|城|园|堂|科|习|教|里|中|内)"
)


def _find_blind_school(text: str) -> str | None:
    """Return the first concrete non-anonymized school name, ignoring generic phrases and leading stop-words."""
    for match in _BLIND_SCHOOL_RE.finditer(text):
        cand = match.group(0)
        suffix_m = re.search(r"(职业技术学校|理工学院|大学|学院)$", cand)
        if not suffix_m:
            continue
        suffix = suffix_m.group(1)
        stem = cand[: suffix_m.start()]
        stem = re.sub(r"^.*?(?:大学生|研究生|本科生|许多大学|多所大学|高校)", "", stem)
        stem = _SCHOOL_STOP_PREFIX_RE.sub("", stem)
        if not stem or len(stem) < 2:
            continue
        if (
            stem.startswith("某")
            or "某某" in stem
            or re.match(r"^(?:双一流|重点|公办|民办|独立|职业|本科|地方|普通|高等)", stem)
        ):
            continue
        if suffix in ("大学", "学院") and re.search(r"[\u4e00-\u9fa5]市$", stem):
            continue
        if _SCHOOL_GENERIC_TAIL_RE.search(stem):
            continue
        return stem + suffix
    return None


_BLIND_PERSON_RE = re.compile(
    r"(?:指导教师|指导老师|队长|组员|第一作者)\s*[:：]\s*(?!\[\u5df2\u8131\u654f\]|已脱敏|匿名|某某|队内成员)([\u4e00-\u9fa5]{2,4})"
)
_BLIND_ID_RE = re.compile(r"(?:学号|手机号|联系电话|QQ|微信号)\s*[:：]?\s*\d{6,}")
_BLIND_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@(?!example\.com|sample\.org)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_SIM_LEAK_RE = re.compile(
    r"\u3010教学模拟[^\u3011]*\u3011|随机种子|合成数据|演练语料|作为\s*(?:AI|人工智能|大语言模型)|ChatGPT\s*生成|由\s*AI\s*直接生成",
    re.IGNORECASE,
)
_CAUSAL_OVERREACH_RE = re.compile(r"直接导致|显著引起|必然引起|决定性引发|充分证明.{0,12}导致|因果证明")
_CAUSAL_HEDGE_RE = re.compile(r"相关关系|横截面|非实验|有待纵向|谨慎解释|正向预测|统计相关")
_EXPERIMENT_RE = re.compile(r"随机对照|RCT|双重差分|DID|断点回归|RDD|工具变量|纵向追踪")
_COMPLETE_SEP_RE = re.compile(r"(?:SE|标准误)\s*[=:：]?\s*(\d{2,}(?:\.\d+)?)|\bOR\s*[=:：]?\s*(\d{3,}(?:\.\d+)?)", re.IGNORECASE)
_FIRTH_RE = re.compile(r"Firth|惩罚似然|完全分离|准完全分离|合并稀疏", re.IGNORECASE)
_FACTOR_RE = re.compile(r"因子分析|EFA|CFA|验证性因子|结构方程|SEM|路径分析")
_SAMPLE_N_RE = re.compile(r"(?:有效(?:总)?样本|总有效样本|样本量|共回收有效问卷|实际样本)\s*(?:[nN]\s*)?[=为达共:：]?\s*(\d{1,5})")
_SEM_CLAIM_RE = re.compile(r"模型拟合(?:效果)?(?:良好|优秀|理想|达标|较为理想)|整体适配度较高")
_SRS_FORMULA_RE = re.compile(r"Z\s*\^?\s*2\s*[×*]?\s*p\s*\(\s*1\s*[-−]\s*p\s*\)|简单随机抽样(?:样本量)?公式", re.IGNORECASE)
_COMPLEX_DESIGN_RE = re.compile(r"多阶段|分层|整群|配额|方便抽样|非概率|滚雪球|PPS")
_DEFF_RE = re.compile(r"Deff|设计效应|design\s*effect", re.IGNORECASE)
_CLUSTER_RE = re.compile(r"K-?Means|层次聚类|二阶段聚类|聚类分群|簇标签", re.IGNORECASE)
_CLS_RE = re.compile(r"GBDT|XGBoost|LightGBM|随机森林|Random\s*Forest|AUC|准确率", re.IGNORECASE)
_NLP_RE = re.compile(r"词云|SnowNLP|情感倾向|LDA\s*主题|分词词频|文本挖掘")
_QUANT_LINK_RE = re.compile(r"Q\d{1,2}|表\s*\d|图\s*\d|维度|变量|满意度|意愿|均值|相关性|回归|卡方")
_AI_DISCLOSURE_RE = re.compile(r"AI\s*工具使用说明|AIGC|人工智能辅助|大模型辅助|辅助工具使用|人机协同台账", re.IGNORECASE)
_CAPTION_NUM_RE = re.compile(r"(?:^|\n)\s*(表|图)\s*(\d+(?:[-—–.]\d+)?)\s+")
_OUTBOUND_BRACKET_STRIP_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}]")
_FORMULA_OR_ANCHOR_RE = re.compile(r"\[\[[^\]]+\]\]|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]")
_VISIBLE_CORNER_LENTICULAR_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")

# Wave 33: 17th-Edition Main-Body vs Independent Appendix Volume + 8 National-Award Red-Team Detectors
_APPENDIX_SECTION_TITLE_RE = re.compile(r"(?:^|[\s：:、—\-])(?:附\s*录|附\s*件|补充材料|Appendix\b)", re.IGNORECASE)
_APPENDIX_SECTION_ID_RE = re.compile(r"^(?:appendix|app[_.\-]|s-app\b)", re.IGNORECASE)
_HEAVY_APPENDIX_CONTENT_RE = re.compile(
    r"调查问卷(?:原文|全文)?|完整(?:调查)?问卷|访谈(?:提纲|实录|逐字稿|录音整理)|"
    r"(?:^|\n)\s*(?:Q\s*1|第\s*1\s*题)[\s.、：:]|import\s+(?:pandas|numpy|statsmodels|scipy)",
    re.IGNORECASE,
)
_INLINE_QUESTIONNAIRE_ITEM_RE = re.compile(r"(?:^|\n)\s*(?:Q\s*\d{1,2}|第\s*\d{1,2}\s*题)[\s.、：:]")

_HEYWOOD_NEG_RE = re.compile(
    r"(?:未出现|不存在|均不|没有|严禁|禁止|防止|排查|剔除)[^。；，,\n]{0,16}(?:大于\s*1|超过\s*1|越界|Heywood|病态解|负方差)",
    re.IGNORECASE,
)
_HEYWOOD_STD_RE = re.compile(
    r"(?:标准化(?:路径系数|因子载荷|载荷|回归系数|系数|估计值)|因子载荷(?:量|系数)?|"
    r"\bStd\.?\s*(?:β|beta|loading|estimate|coef(?:ficient)?)\b|\|\s*Std\.?\s*(?:β|beta)\s*\|)"
    r"(?:\s*(?:[\u4e00-\u9fa5A-Za-z0-9_]+\s*(?:->|→)\s*[\u4e00-\u9fa5A-Za-z0-9_]+|\(?[βbBλ](?:_\{?std\}?)?\)?))?"
    r"\s*(?:[=:：≈>＞]|为|达|达到|高达)\s*[+-−]?\s*(1\.(?:0*[1-9]\d*)|[2-9](?:\.\d+)?|[1-4]\d(?:\.\d+)?)(?![0-9.%％])",
    re.IGNORECASE,
)
_HEYWOOD_NEG_VAR_RE = re.compile(r"(?:残差方差|误差方差)\s*(?:<\s*0|(?:[=:：≈]|为)\s*[-−]\s*0?\.\d+|为负)")
_STD_COL_HEADER_RE = re.compile(
    r"^(?:标准化(?:路径|回归|因子)?(?:系数|载荷)|因子载荷|std\.?\s*(?:β|beta|loading|estimate)|\|std\.?\s*(?:β|beta)\|)$",
    re.IGNORECASE,
)

_LIKERT_TOPIC_RE = re.compile(
    r"李克特|Likert|量表题|态度题|满意度题|定序(?:变量|题项|量表|数据)|有序(?:变量|量表|分类|题项)|五级量表|七级量表",
    re.IGNORECASE,
)
_LIKERT_IMPUTE_NEG_RE = re.compile(
    r"(?:不|未|严禁|禁止|避免|不宜|不可|不得|拒绝|摒弃|而非|而不是)[^。；，,\n]{0,16}"
    r"(?:邻近(?:点|行)?均值|算术平均(?:值|数)?|序列均值|均值|平均数|平均值|平均插值)[^。；，,\n]{0,12}"
    r"(?:填补|插补|替代|填充|补齐)"
)
_LIKERT_MEAN_IMPUTE_RE = re.compile(
    r"(?:邻近(?:点|行|样本)?均值|附近数据(?:取)?(?:算术)?平均(?:值|数)|算术平均(?:值|数)|序列均值|平均插值法)"
    r"[^。；\n]{0,18}(?:填补|插补|替补|填充|替代|补齐)"
    r"|(?:缺失值?|空缺(?:问卷|值|题项)?|漏答(?:题|项)?)[^。；\n]{0,20}(?:采用|使用|采取|以|用)[^。；\n]{0,12}"
    r"(?:邻近(?:点|行)?均值|算术平均(?:值|数)|序列均值|均值(?:法)?|平均数|平均值|平均插值法)(?:进行)?(?:填补|插补|替补|填充|替代|补齐)"
    r"|(?:填补|插补|填充|补齐)[^。；\n]{0,12}(?:缺失|空缺)[^。；\n]{0,12}"
    r"(?:邻近(?:点|行)?均值|算术平均(?:值|数)|序列均值|均值|平均数|平均值|平均插值法)"
    r"|(?:对|将)[^。；\n]{0,16}(?:李克特|Likert|定序量表|五级量表|七级量表)[^。；\n]{0,20}"
    r"(?:邻近(?:点|行)?均值|算术平均(?:值|数)|均值|平均数|平均值)(?:法)?(?:填补|插补|填充|替代|补齐)",
    re.IGNORECASE,
)

_RAW_SOFTWARE_TOKEN_RE = re.compile(
    r"(?:聚类类别_\d+|\bCluster_\d+\b|\bVOSviewer\b|\bVAR\d{4,6}\b|\bSPSSAU\b|\bUnnamed:\s*\d+\b|__EMPTY(?:_\d+)?)",
    re.IGNORECASE,
)
_RAW_SOFTWARE_NEG_RE = re.compile(
    r"(?:严禁|禁止|不得|不保留|避免|清除|剔除|替换为|改写为|杜绝)[^。；\n]{0,24}"
    r"(?:聚类类别_\d+|\bCluster_\d+\b|\bVOSviewer\b|\bVAR\d{4,6}\b|\bSPSSAU\b|\bUnnamed:\s*\d+\b|__EMPTY)",
    re.IGNORECASE,
)

_DUPLICATE_WORD_TYPO_RE = re.compile(
    r"(?:旅游旅游|研究研究(?![生院所])|调查调查(?![员])|分析分析(?![师器])|消费消费(?![者品券])|"
    r"满意满意|建议建议|受访者受访者|用户用户|样本样本)"
)
_DUPLICATE_WORD_NEG_RE = re.compile(
    r"(?:严禁|禁止|避免|排查|清理|修正|如)[^。；\n]{0,16}"
    r"(?:旅游旅游|研究研究|调查调查|分析分析|消费消费|满意满意|建议建议)"
)

CLICHE_TERMS: tuple[str, ...] = (
    "综上所述",
    "由此可见",
    "赋能",
    "抓手",
    "闭环",
    "全方位",
    "具有重要意义",
    "双刃剑",
)
_CLICHE_META_NEG_RE = re.compile(r"(?:清零|删除|剔除|严禁|禁止|禁用|避免|排查|拦截)[^。；\n]{0,28}")

_AI_METHOD_NEG_RE = re.compile(
    r"(?:严禁|禁止|不得|未将|不将|不存在|杜绝|拒绝|避免|不把|未用|不用|不能作为|绝非|而非|不可将)[^。！？\n]{0,44}"
    r"(?:AI|人工智能|大模型|大语言模型|DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|视觉洞察|人工交互|模拟受访者|调查方法|调研方法|实证研究方法)",
    re.IGNORECASE,
)
_AI_AS_PRIMARY_METHOD_RE = re.compile(
    r"(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|生成式\s*AI)\s*(?:人工交互(?:对话)?|交互访谈|问答调研)"
    r"|(?:通过|利用|借助|采用|使用)\s*(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|大模型|生成式\s*AI)"
    r"\s*(?:进行|开展|实施)?\s*(?:AI\s*视觉洞察|视觉洞察|一手(?:数据|样本|问卷)(?:采集|收集|获取)|实地调研|田野调查|受访者模拟填答)"
    r"|\bAI\s*视觉洞察\b"
    r"|(?:向|对|问询)\s*(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|大模型)"
    r"\s*(?:提问|对话|访谈|问询)[^。；\n]{0,24}(?:获取(?:一手|调研|调查|样本)?数据|充当(?:一手)?(?:受访者|样本|调查方法|调研方法)|替代(?:实地|田野|真人)(?:调研|调查|访谈))"
    r"|(?:将|把)[^。；\n]{0,20}(?:向\s*(?:大模型|AI|ChatGPT|DeepSeek)\s*提问|(?:大模型|AI|DeepSeek|ChatGPT)\s*(?:对话|问答|交互|视觉洞察)|AI\s*合成(?:样本|问卷))"
    r"[^。；\n]{0,20}(?:作为|列为|充当|当作|冒充)[^。；\n]{0,14}(?:一手|核心|主要|独立|正式)?(?:调查方法|调研方法|数据来源|实证来源|研究方法)",
    re.IGNORECASE,
)

_ACTION_SECTION_RE = re.compile(r"对策|建议|方案|举措|路径|改进|治理|落地|启示|策略")
_DIAGNOSTIC_TEST_RE = re.compile(
    r"游程检验|Runs\s*Test|Hosmer|H-L|拟合优度|平行线|比例优势|方差齐性|Levene|正态性|Shapiro|K-S|"
    r"早晚应答|无应答|同质性|共同方法偏差|CMB|Harman|独立性假设|残差自相关|白噪声",
    re.IGNORECASE,
)
_NONSIG_MARKER_RE = re.compile(
    r"(?:\bp\s*[>＞≥]\s*0\.05\b|\bp\s*=\s*0\.(?:0[5-9]|[1-9]\d*)\b|"
    r"(?:影响|作用|效应|系数|路径|差异|关联)?(?:在统计上)?(?:并|均)?不显著|未通过显著性检验|无统计显著性)",
    re.IGNORECASE,
)
_CORE_ACTION_TARGET_RE = re.compile(
    r"(?:作为|列为|设为|定为|纳入)[^。；\n]{0,14}(?:核心|重点|首要|关键|优先)(?:改进|优化|提升|发力|干预|建设|攻坚)?(?:靶点|方向|目标|举措|重点|抓手|领域)"
    r"|(?:重点|大力|着力|优先|全面|全力)(?:改进|提升|强化|优化|推进|加大|投入|改善)"
)
_ACTION_MECHANISM_GUARD_RE = re.compile(
    r"机制(?:失效|归因|解释|剖析|拆解|说明)|完全中介|中介(?:吸收|传导)|遮掩效应|调节效应|天花板效应|地板效应|"
    r"保健因素|卫生因素|基础门槛|维持现状|维持基线|不作为?(?:核心|重点|优先)|不列为(?:核心|重点)|"
    r"避免(?:盲目|无效|过度)投入|不予优先|暂缓|剔除|无需额外追加|子群(?:异质性|分化)"
)
_NONSIG_VAR_QUOTED_RE = re.compile(
    r"“([\u4e00-\u9fa5]{2,10})”[^。；\n]{0,24}(?:\bp\s*(?:[>＞≥]\s*0\.05|=\s*0\.(?:0[5-9]|[1-9]\d*))\b|不显著|未通过显著性检验)",
    re.IGNORECASE,
)
_NONSIG_VAR_LABELED_RE = re.compile(
    r"(?:变量|维度|因子|自变量|指标)\s*“?([\u4e00-\u9fa5]{2,10})”?[^。；\n]{0,24}"
    r"(?:\bp\s*(?:[>＞≥]\s*0\.05|=\s*0\.(?:0[5-9]|[1-9]\d*))\b|不显著|未通过显著性检验)",
    re.IGNORECASE,
)
_NONSIG_VAR_EFFECT_RE = re.compile(
    r"(?:^|[，,；;。：\s])([\u4e00-\u9fa5]{3,8}?)(?:对[\u4e00-\u9fa5]{2,10}的)?(?:正向影响|负向影响|直接影响|影响|作用|回归系数|路径系数)"
    r"(?:在统计上)?(?:并|均)?不显著"
)
_NONSIG_STOPWORDS = frozenset(
    {"常数项", "截距项", "控制变量", "交互项", "模型整体", "拟合劣度", "随机误差", "组间差异", "回归结果显示", "检验结果表明"}
)

# Wave 35: Grand-Finals Specialty Method Red-Team Interceptors (fsQCA, PSM, KANO, Conjoint)
GRAND_FINALS_METHOD_PITFALL_RULE_CODES: tuple[str, ...] = (
    "fsqca_uncalibrated_or_low_pri",
    "psm_causal_overreach_or_imbalance",
    "kano_unpaired_or_mean_misuse",
    "conjoint_excessive_cards_or_missing_optout",
)

GRAND_FINALS_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "fsqca_uncalibrated_or_low_pri": "fsqcaLowPriOrCausal",
    "psm_causal_overreach_or_imbalance": "psmCausalOrImbalance",
    "kano_unpaired_or_mean_misuse": "kanoUnpairedMeanMisuse",
    "conjoint_excessive_cards_or_missing_optout": "conjointFatigueOrNoOptout",
}

GRAND_FINALS_METHOD_PITFALL_RULES: dict[str, dict[str, str]] = {
    "fsqca_uncalibrated_or_low_pri": {
        "id": "fsqca_uncalibrated_or_low_pri",
        "benchmarkId": "fsqcaLowPriOrCausal",
        "category": "statistics",
        "severity": "error",
        "title": "模糊集定性比较分析未校准、低一致性强判充分组态或线性净效应误读",
        "remediation": "请按 0.95、0.50（交叉点作 0.501 防丢样微调）、0.05 三锚点完成直接校准，仅将原始一致性不低于 0.80 且 PRI 不低于 0.70 的真值表行纳入充分组态，并按多重并发非对称充分条件而非单一变量线性净因果效应解读。",
    },
    "psm_causal_overreach_or_imbalance": {
        "id": "psm_causal_overreach_or_imbalance",
        "benchmarkId": "psmCausalOrImbalance",
        "category": "statistics",
        "severity": "error",
        "title": "倾向得分匹配夸大消除全部内生性或强称失衡协变量已平衡",
        "remediation": "横截面倾向得分匹配仅能平衡已观测协变量，无法排除未观测混杂偏误，严禁宣称彻底消除内生性或严格证明因果关系；匹配后标准化均值差绝对值超过 0.20 时不得宣称已平衡，须收紧卡尺或改用双重稳健估计。",
    },
    "kano_unpaired_or_mean_misuse": {
        "id": "kano_unpaired_or_mean_misuse",
        "benchmarkId": "kanoUnpairedMeanMisuse",
        "category": "statistics",
        "severity": "error",
        "title": "卡诺模型未做正反双向配对而凭单向李克特均值硬划需求属性",
        "remediation": "卡诺模型须基于功能具备（正向）与不具备（负向）成对五档题项构建 5×5 交叉判别矩阵并测度满意系数与不满意系数，不得凭单向李克特满意度均值直接划分必备、期望、魅力或无差异属性。",
    },
    "conjoint_excessive_cards_or_missing_optout": {
        "id": "conjoint_excessive_cards_or_missing_optout",
        "benchmarkId": "conjointFatigueOrNoOptout",
        "category": "statistics",
        "severity": "error",
        "title": "联合分析单人未分块卡片过载或缺失退出项硬推绝对渗透率",
        "remediation": "单名受访者连续评估的正交轮廓卡或选择集应控制在 8–12 张（不超过 15 张，超量须采用正交分块设计）；未设置“均不选择”退出基线时模拟份额仅反映备选方案间相对偏好，不得直接外推为市场绝对渗透率。",
    },
}

_FSQCA_TOPIC_RE = re.compile(
    r"(?<![A-Za-z])(?:fsQCA|csQCA|mvQCA|QCA)(?![A-Za-z])|模糊集定性比较|定性比较分析|组态(?:分析|路径|解|模型)|非对称组态|真值表|充分组态",
    re.IGNORECASE,
)
_FSQCA_UNCAL_NEG_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|不宜|避免|切勿|未直接|不直接|并非直接|而非直接|先(?:经|采用|按|以|通过)[^，。；\n]{0,20}校准)"
)
_FSQCA_UNCAL_RE = re.compile(
    r"(?:未(?:经|做|进行|开展|实施)?(?:隶属度|模糊集|三锚点|锚点)?校准|省略校准|跳过校准|不做校准)"
    r"[^。；\n]{0,28}(?:直接)?(?:构建真值表|纳入真值表|运行|开展|进行|代入|输入)"
    r"|(?:直接(?:将|把|以|用|采用)|原样代入)[^。；\n]{0,22}(?:未校准的?)?"
    r"(?:原始(?:李克特|Likert|五级|七级|量表)?(?:得分|均值|分数|打分)|1\s*[-—–~至到]\s*[57]\s*分原始(?:得分|打分|分值))"
    r"[^。；\n]{0,26}(?:构建真值表|输入\s*(?:fs)?QCA|代入\s*(?:fs)?QCA|开展组态|进行布尔)",
    re.IGNORECASE,
)
_FSQCA_REJECT_ROW_RE = re.compile(
    r"(?:剔除|排除|舍弃|不纳入|未纳入|不构成(?:充分|必要)?|非充分|未通过|未达(?:到)?(?:阈值|门槛|标准)|低于阈值故不|严禁|禁止|不得|不可|不宜|避免)"
)
_FSQCA_NECESSITY_ONLY_RE = re.compile(r"必要性(?:检验|分析|测度)|必要条件(?:检验|分析|一致性)")
_FSQCA_SUFFICIENT_CLAIM_RE = re.compile(
    r"(?:构成|形成|属于|作为|视为|判定为?|识别出|验证了?|支撑|表明[^。；\n]{0,14}(?:为|是)|是)"
    r"[^。；\n]{0,24}(?:充分组态|充分条件(?:组态|路径)?|驱动组态|核心组态|有效组态|核心路径|充分路径|等效路径|高[\u4e00-\u9fa5]{1,8}(?:组态|路径))"
    r"|(?:充分组态|驱动组态|核心组态|核心路径|组态\s*[A-Za-z0-9一二三四五]+)[^。；\n]{0,36}(?:成立|稳健|有效|触发|产生|带来|解释)"
    r"|(?:保留|纳入)[^。；\n]{0,18}(?:充分组态|真值表充分行|组态解)"
)
_FSQCA_PRI_VALUE_RE = re.compile(
    r"(?<![A-Za-z])PRI(?:\s*一致性|\s*consistency|\s*值)?\s*(?:[=:：≈]|为|达|达到|仅|仅为)\s*(0\.\d+)",
    re.IGNORECASE,
)
_FSQCA_CONSISTENCY_VALUE_RE = re.compile(
    r"(?:原始一致性|组态一致性|充分性一致性|解的一致性|总体一致性|路径一致性|raw\s*consistency|solution\s*consistency|(?<!必要性)(?<!必要条件)一致性)"
    r"\s*(?:[=:：≈]|为|达|达到|仅|仅为)\s*(0\.\d+)",
    re.IGNORECASE,
)
_FSQCA_LINEAR_CONTRAST_GUARD_RE = re.compile(
    r"(?:而非|不同于|区别于|并非|不代表|不能解读为|不可等同于|不考察|超越了|突破了|弥补了)[^。；\n]{0,30}"
    r"(?:线性|净效应|单一变量|单因素|单变量|边际效应|独立效应)"
)
_FSQCA_LINEAR_CAUSAL_RE = re.compile(
    r"(?:(?:fs|cs|mv)?QCA|组态(?:分析|结果|路径|模型|解)|定性比较分析)[^。；\n]{0,32}"
    r"(?:证明了?|证实了?|确立了?|测算出|度量出|估计出|揭示了?单一)[^。；\n]{0,24}"
    r"(?:单一?(?:变量|前因|条件|因素)的?(?:独立)?(?:线性)?净(?:因果)?效应|线性净(?:因果)?效应|独立边际因果效应)"
    r"|(?:将|把)[^。；\n]{0,18}(?:非对称)?组态(?:路径|结果|解|条件)?[^。；\n]{0,20}"
    r"(?:解读为|解释为|等同于|视为|折算为|外推为)[^。；\n]{0,22}"
    r"(?:线性(?:回归)?净(?:因果)?效应|单变量独立(?:因果|净)效应|单一前因净效应|每提升\s*1\s*单位的?净因果效应)"
    r"|(?:组态\s*[A-Za-z0-9一二三四五]+|核心前因条件)[^。；\n]{0,20}"
    r"每(?:增加|提高|提升)\s*1\s*(?:个)?(?:单位|分|标准差)[^。；\n]{0,20}(?:净因果|导致|引起|净提升)",
    re.IGNORECASE,
)

_PSM_TOPIC_RE = re.compile(
    r"(?<![A-Za-z])PSM(?![A-Za-z])|倾向得分匹配|倾向值匹配|卡尺匹配|近邻匹配|Propensity\s*Score\s*Matching",
    re.IGNORECASE,
)
_PSM_SENTENCE_ANCHOR_RE = re.compile(
    r"(?<![A-Za-z])(?:PSM|ATT)(?![A-Za-z])|倾向得分|倾向值|卡尺匹配|近邻匹配|核匹配|半径匹配|标准化均值差|标准化偏差|标准偏误|(?<![A-Za-z])SMD(?![A-Za-z])",
    re.IGNORECASE,
)
_PSM_CAUSAL_NEG_RE = re.compile(
    r"(?:无法|不能|难以|并未|未能|不可|尚不能|不足以|不能够|并非|绝非|严禁|禁止|切勿|不得|仅能平衡可观测)"
    r"[^。；，,\n]{0,22}(?:彻底|完全|根本上|全部)?(?:消除|克服|解决|排除|剥离|根除|证明|确立)"
)
_PSM_CAUSAL_OVERREACH_RE = re.compile(
    r"(?:(?<![A-Za-z])PSM(?![A-Za-z])|倾向得分匹配|倾向值匹配|卡尺匹配|近邻匹配)[^。；\n]{0,30}"
    r"(?:已|已经|能够|可以|成功)?(?:彻底消除|完全消除|完全克服|彻底克服|彻底解决|完全剥离|根除|100%\s*消除)"
    r"[^。；\n]{0,18}(?:全部|所有|一切|未观测|不可观测|遗漏变量)?(?:内生性|选择性?偏误|自选择偏误|混杂偏误|遗漏变量偏误)"
    r"|(?:(?<![A-Za-z])PSM(?![A-Za-z])|倾向得分匹配|倾向值匹配)[^。；\n]{0,28}"
    r"(?:同时|一并|有效|彻底|完全)?(?:消除了?|克服了?|排除了?|控制住了?)[^。；\n]{0,16}"
    r"(?:未观测混杂|不可观测混杂|未观测异质性|隐性遗漏变量)"
    r"|(?:(?<![A-Za-z])PSM(?![A-Za-z])|倾向得分匹配|倾向值匹配|匹配后\s*ATT|平均处理效应\s*ATT)[^。；\n]{0,28}"
    r"(?:严格证明了?|充分证明了?|确凿证明了?|直接证明了?|铁证了?|完全证实了?(?:严格的?)?)[^。；\n]{0,18}"
    r"因果(?:效应|关系|作用|机制|结论)",
    re.IGNORECASE,
)
_PSM_IMBALANCE_ACK_RE = re.compile(
    r"(?:未通过|未达到|尚未平衡|未实现平衡|不平衡|失衡|残余不平衡|仍存在?[^，。；\n]{0,10}不平衡|超过阈值|超出阈值|严禁|禁止|不得)"
)
_PSM_BALANCE_CLAIM_RE = re.compile(
    r"(?:均已?|全部|整体|完全|各协变量|所有协变量)?(?:已平衡|达到平衡|实现平衡|趋于平衡|通过平衡性检验|"
    r"满足平衡性(?:假定|要求|标准)|平衡性(?:极佳|良好|理想|达标)|匹配效果(?:良好|理想|极佳))"
)
_PSM_OBS_SMD_DECIMAL_RE = re.compile(
    r"(?:\|\s*(?:\\text\{)?SMD\}?\s*\||(?<![A-Za-z])SMD(?![A-Za-z])|标准化均值差(?:绝对值)?|标准化偏差|标准偏误)"
    r"(?:_\{?[A-Za-z\\]+\}?)?\s*\|?\s*(?:[=:：≈]|为|达|达到|高达|仍为|仍达|降至)\s*[+\-−]?\s*(\d+\.\d+)(?!\s*[%％])",
    re.IGNORECASE,
)
_PSM_OBS_SMD_PCT_RE = re.compile(
    r"(?:标准化偏差|标准偏误|偏差绝对值|标准化均值差|(?<![A-Za-z])SMD(?![A-Za-z]))"
    r"\s*(?:[=:：≈]|为|达|达到|高达|仍为|仍达|降至)\s*[+\-−]?\s*(\d+(?:\.\d+)?)\s*[%％]",
    re.IGNORECASE,
)

_KANO_TOPIC_RE = re.compile(
    r"(?<![A-Za-z])KANO(?![A-Za-z])|卡诺|(?:必备(?:型|属性|需求|要素)|魅力(?:型|属性|需求|要素))[^。；\n]{0,28}(?:期望(?:型|属性|需求|要素)|无差异(?:型|属性|需求|要素))",
    re.IGNORECASE,
)
_KANO_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|不能|不宜|避免|摒弃|杜绝|而非|不同于|区别于|未采用|不采用)[^。；\n]{0,32}"
    r"(?:单向|单一方向|李克特(?:满意度)?均值|满意度均值|重要度均值|算术均值|未配对|硬划)"
)
_KANO_UNPAIRED_RE = re.compile(
    r"(?:未设(?:置)?|未做|未开展|未采集|省略|不含|缺少|仅设(?:置)?|只设(?:置)?|仅采集)[^。；\n]{0,22}"
    r"(?:正反(?:双向|向)?配对|负向(?:题|问题|情境)|反向(?:题|问题|情境)|双向配对题)"
    r"|(?:采用|基于|利用|通过|仅凭|依据|直接用)\s*单向(?:五级|七级)?(?:(?:李克特|Likert)\s*)?(?:满意度|重要度)?(?:量表|打分|得分|问卷|题项)"
    r"[^。；\n]{0,28}(?:开展|构建|运行|拟合|划分|硬划|判定|归类)[^。；\n]{0,20}"
    r"(?:(?<![A-Za-z])KANO(?![A-Za-z])|卡诺|需求属性|必备|期望|魅力|无差异|M\s*/\s*O\s*/\s*A\s*/\s*I)",
    re.IGNORECASE,
)
_KANO_LIKERT_MEAN_MISUSE_RE = re.compile(
    r"(?:依据|根据|按照|凭|仅凭|单纯凭|直接按|直接以|以|按)[^。；\n]{0,18}"
    r"(?:单向|五级|七级|1\s*[-—–~至到]\s*[57]\s*分)?(?:(?:李克特|Likert)\s*)?(?:满意度|重要度|非常不满意至非常满意)?"
    r"(?:量表|题项|打分)?(?:算术)?(?:均值|平均分|得分高低|分值阈值|分值区间)"
    r"[^。；\n]{0,28}(?:直接)?(?:划分|硬划|归类|归为|判定为?|识别|定义|映射为?)[^。；\n]{0,22}"
    r"(?:(?<![A-Za-z])KANO(?![A-Za-z])|卡诺|必备(?:型|属性|需求|要素)|期望(?:型|属性|需求|要素)|"
    r"魅力(?:型|属性|需求|要素)|无差异(?:型|属性|需求|要素)|M\s*/\s*O\s*/\s*A\s*/\s*I)",
    re.IGNORECASE,
)
_KANO_THRESHOLD_MEAN_MISUSE_RE = re.compile(
    r"(?:(?:李克特|Likert)\s*)?(?:满意度|五级量表|七级量表|单向打分)(?:算术)?(?:均值|平均分)\s*"
    r"(?:[>＞≥<＜≤]|高于|大于|低于|超过|介于)\s*[1-7](?:\.\d+)?\s*分?[^。；\n]{0,24}"
    r"(?:划为|归为|判定为|定为|属于|视为|定义为)\s*"
    r"(?:必备(?:型|属性|需求|要素)|期望(?:型|属性|需求|要素)|魅力(?:型|属性|需求|要素)|无差异(?:型|属性|需求|要素))",
    re.IGNORECASE,
)

_CONJOINT_TOPIC_RE = re.compile(
    r"联合分析|离散选择实验|选择实验|(?<![A-Za-z])(?:Conjoint|CBC|DCE)(?![A-Za-z])|正交(?:实验|设计|轮廓)?卡|产品轮廓卡|方案轮廓卡",
    re.IGNORECASE,
)
_CONJOINT_CARD_RULE_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不宜|避免|防止|控制在|不超过|少于|低于|不高于)[^。；\n]{0,24}(?:超过\s*15|\d+\s*(?:张|套|组))"
)
_CONJOINT_PER_RESPONDENT_CARDS_RE = re.compile(
    r"(?:每(?:位|名|个)?(?:受访者|被访者|消费者|用户|样本|调查对象)|单人|每人|同一受访者)"
    r"[^，。；\n]{0,18}?(?:需|需要|连续|逐一|依次|共|合计|全部|完整|独立|一次性)*(?:评估|打分|排序|比较|作答|填答|选择|完成)"
    r"[^，。；\n]{0,14}?(\d{2,3})\s*(?:张|套|组|道)(?:未分块的?)?"
    r"(?:正交|全因子|产品|方案|服务|情境)*(?:实验|设计|轮廓|选择)*(?:卡|集)"
)
_CONJOINT_UNBLOCKED_TOTAL_CARDS_RE = re.compile(
    r"(?:共|合计|生成|设计|设置|包含)\s*(\d{2,3})\s*(?:张|套|组)(?:未分块的?)?"
    r"(?:正交|全因子|产品|方案|服务|情境)*(?:实验|设计|轮廓|选择)*(?:卡|集)"
    r"[^。；\n]{0,42}(?:未(?:做|进行|采用|设)?分块|不分块|未分组|全量发放|全部交由(?:每位|各)?受访者(?:连续|逐一|一次性)?(?:评估|打分|排序|作答)|"
    r"由(?:每位)?受访者(?:一次性|连续|全部)(?:评估|打分|排序|作答))"
)
_CONJOINT_NO_OPTOUT_RE = re.compile(
    r"(?:未设(?:置)?|未提供|未纳入|不含|缺少|没有|无|省略)\s*[“\"'‘]?"
    r"(?:均不选择|都不选|以上都不选|全不选|不购买|暂不购买|放弃购买|维持现状|退出(?:选项|项|基线)|无选择项|opt[-\s]?out|none(?:\s*option)?)"
    r"(?:退出(?:选项|项|基线))?[”\"'’]?"
    r"|强制(?:受访者|被访者)?必选其一",
    re.IGNORECASE,
)
_CONJOINT_ABS_PENETRATION_RE = re.compile(
    r"(?:直接)?(?:外推|推算|预测|折算|换算|得出|估计|等同于|即为|实现)[^。；\n]{0,24}"
    r"(?:市场绝对(?:渗透率|占有率|份额)|绝对市场(?:渗透率|占有率|份额)|真实(?:市场渗透率|购买转化率|市场占有率|市场份额)|总体绝对渗透率|全市场真实购买率)"
    r"|(?:市场绝对(?:渗透率|占有率|份额)|绝对市场(?:渗透率|占有率|份额)|真实(?:购买转化率|市场占有率))\s*(?:[=:：≈]|预计为|可达|将达|达到|高达|达|为)\s*\d+(?:\.\d+)?\s*[%％]"
)
_CONJOINT_NO_EXTRAPOLATE_GUARD_RE = re.compile(
    r"(?:不可|不能|不得|不宜|无法|切勿|严禁|不直接|未直接|并非|不代表|不等同于)[^。；\n]{0,24}"
    r"(?:直接)?(?:外推|推算|折算|等同于|代表)[^。；\n]{0,22}"
    r"(?:绝对渗透率|市场绝对(?:渗透率|占有率|份额)|绝对市场(?:渗透率|占有率|份额)|真实(?:购买转化率|市场占有率|市场份额))"
)


def _detect_fsqca_pitfall(text: str) -> tuple[str, str] | None:
    if not _FSQCA_TOPIC_RE.search(text):
        return None
    for sent in re.split(r"[。！？!?\n；;]+", text):
        s = sent.strip()
        if not s:
            continue
        if not _FSQCA_UNCAL_NEG_RE.search(s):
            m_uncal = _FSQCA_UNCAL_RE.search(s)
            if m_uncal:
                return (
                    f"出现“{m_uncal.group(0)}”，模糊集定性比较分析严禁将未校准的原始量表得分直接代入真值表，须先按 0.95、0.50（交叉点微调至 0.501）、0.05 完成隶属度校准。",
                    m_uncal.group(0),
                )
        if not _FSQCA_REJECT_ROW_RE.search(s):
            for m_pri in _FSQCA_PRI_VALUE_RE.finditer(s):
                pri_v = float(m_pri.group(1))
                if pri_v < 0.50 and (_FSQCA_SUFFICIENT_CLAIM_RE.search(s) or re.search(r"组态|路径|充分|真值表", s)):
                    return (
                        f"将 PRI 一致性仅为 {m_pri.group(1)}（低于 0.50 底线）的条件组合作为充分组态解释，存在正反结果同时子集关系矛盾，请按原始一致性不低于 0.80 且 PRI 不低于 0.70 筛选。",
                        m_pri.group(0),
                    )
            is_necessity_only = bool(_FSQCA_NECESSITY_ONLY_RE.search(s)) and not bool(_FSQCA_SUFFICIENT_CLAIM_RE.search(s))
            if not is_necessity_only and _FSQCA_SUFFICIENT_CLAIM_RE.search(s):
                for m_con in _FSQCA_CONSISTENCY_VALUE_RE.finditer(s):
                    con_v = float(m_con.group(1))
                    if con_v < 0.75:
                        return (
                            f"将一致性仅为 {m_con.group(1)}（低于 0.75 门槛）的路径包装为充分组态，请提高真值表频数与一致性截断标准并核查矛盾组态。",
                            m_con.group(0),
                        )
        if not _FSQCA_LINEAR_CONTRAST_GUARD_RE.search(s):
            m_lin = _FSQCA_LINEAR_CAUSAL_RE.search(s)
            if m_lin:
                return (
                    f"出现“{m_lin.group(0)}”，组态分析刻画的是多重前因并发与殊途同归的非对称集合充分关系，不能曲解为单一变量独立线性净因果效应。",
                    m_lin.group(0),
                )
    return None


def _detect_psm_pitfall(text: str) -> tuple[str, str] | None:
    if not _PSM_TOPIC_RE.search(text):
        return None
    for sent in re.split(r"[。！？!?\n；;]+", text):
        s = sent.strip()
        if not s or not _PSM_SENTENCE_ANCHOR_RE.search(s):
            continue
        if not _PSM_CAUSAL_NEG_RE.search(s):
            m_over = _PSM_CAUSAL_OVERREACH_RE.search(s)
            if m_over:
                return (
                    f"出现“{m_over.group(0)}”，横截面倾向得分匹配仅能平衡可观测协变量而无法消除未观测混杂，严禁宣称彻底消除内生性或严格证明因果效应。",
                    m_over.group(0),
                )
        post_s = re.sub(r"匹配前[^，,；;。\n]{0,38}", " ", s)
        if not _PSM_IMBALANCE_ACK_RE.search(post_s) and _PSM_BALANCE_CLAIM_RE.search(post_s):
            for m_smd in _PSM_OBS_SMD_DECIMAL_RE.finditer(post_s):
                smd_v = float(m_smd.group(1))
                if 0.20 < smd_v <= 10.0:
                    return (
                        f"匹配后协变量标准化均值差绝对值达 {m_smd.group(1)}（超过 0.20 严重失衡红线，常规标准应小于 0.10）却宣称已平衡，请收紧卡尺或改用双重稳健估计。",
                        m_smd.group(0),
                    )
            for m_pct in _PSM_OBS_SMD_PCT_RE.finditer(post_s):
                pct_v = float(m_pct.group(1))
                if 20.0 < pct_v <= 500.0:
                    return (
                        f"匹配后协变量标准化偏差达 {m_pct.group(1)}%（超过 20% 失衡红线，常规标准应小于 10%）却宣称已平衡，请核查共同支撑域并重新设定匹配卡尺。",
                        m_pct.group(0),
                    )
    return None


def _detect_kano_pitfall(text: str) -> tuple[str, str] | None:
    if not _KANO_TOPIC_RE.search(text):
        return None
    for sent in re.split(r"[。！？!?\n；;]+", text):
        s = sent.strip()
        if not s or _KANO_NEG_GUARD_RE.search(s):
            continue
        m_unp = _KANO_UNPAIRED_RE.search(s)
        if m_unp:
            return (
                f"出现“{m_unp.group(0)}”，卡诺需求分类必须同时采集功能具备（正向）与不具备（负向）成对五档题项，严禁省略负向配对题。",
                m_unp.group(0),
            )
        if not re.search(r"Better|Worse|满意系数|不满意系数", s, re.IGNORECASE):
            m_mean = _KANO_LIKERT_MEAN_MISUSE_RE.search(s) or _KANO_THRESHOLD_MEAN_MISUSE_RE.search(s)
            if m_mean:
                return (
                    f"出现“{m_mean.group(0)}”，卡诺模型不能凭单向李克特满意度均值高低硬划必备、期望、魅力或无差异属性，须构建正反 5×5 交叉频数矩阵。",
                    m_mean.group(0),
                )
    return None


def _detect_conjoint_pitfall(text: str) -> tuple[str, str] | None:
    if not _CONJOINT_TOPIC_RE.search(text):
        return None
    for sent in re.split(r"[。！？!?\n；;]+", text):
        s = sent.strip()
        if not s or _CONJOINT_CARD_RULE_GUARD_RE.search(s):
            continue
        for m_card in _CONJOINT_PER_RESPONDENT_CARDS_RE.finditer(s):
            n_cards = int(m_card.group(1))
            if n_cards > 15:
                return (
                    f"单名受访者连续作答 {n_cards} 张正交轮廓卡/选择集（超过 15 张认知疲劳上限），易引发后期随意勾选击穿效用估计，请采用正交分块设计控制在每组 8–12 张。",
                    m_card.group(0),
                )
        for m_tot in _CONJOINT_UNBLOCKED_TOTAL_CARDS_RE.finditer(s):
            n_tot = int(m_tot.group(1))
            if n_tot > 15:
                return (
                    f"全套 {n_tot} 张轮廓卡未作分块即交由受访者连续评估（超过 15 张疲劳红线），请执行正交分块（Blocking）降低单人负荷。",
                    m_tot.group(0),
                )
    for para in re.split(r"\n+", text):
        p = para.strip()
        if not p or _CONJOINT_NO_EXTRAPOLATE_GUARD_RE.search(p):
            continue
        m_no_opt = _CONJOINT_NO_OPTOUT_RE.search(p)
        m_abs_pen = _CONJOINT_ABS_PENETRATION_RE.search(p)
        if m_no_opt and m_abs_pen:
            return (
                f"选择实验在“{m_no_opt.group(0)}”的强制必选设定下直接外推“{m_abs_pen.group(0)}”，缺少“均不选择”退出基线会严重高估真实购买率，仅可解释为备选方案间相对偏好份额。",
                m_abs_pen.group(0),
            )
    return None


# Wave 36: 3 Mother-Insight & Narrative Coherence Red-Team Interceptors
NARRATIVE_COHERENCE_RULE_CODES: tuple[str, ...] = (
    "orphan_nlp_or_wordcloud_section",
    "robotic_chapter_announcer_bridge",
    "recommendation_segment_disconnect",
)

NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "orphan_nlp_or_wordcloud_section": "orphanNlpOrWordcloud",
    "robotic_chapter_announcer_bridge": "roboticChapterBridge",
    "recommendation_segment_disconnect": "segmentActionDisconnect",
}

NARRATIVE_COHERENCE_RULES: dict[str, dict[str, str]] = {
    "orphan_nlp_or_wordcloud_section": {
        "id": "orphan_nlp_or_wordcloud_section",
        "benchmarkId": "orphanNlpOrWordcloud",
        "category": "statistics",
        "severity": "warn",
        "title": "前哨舆情词云或文本挖掘未映射问卷构念与实证模型",
        "remediation": "网络评论爬虫、高频词云、LDA 主题或情感挖掘必须通过前哨发现至问卷构念题项映射表衔接到正式量表维度或下游回归与分群模型，严禁独立成章沦为凑页孤岛。",
    },
    "robotic_chapter_announcer_bridge": {
        "id": "robotic_chapter_announcer_bridge",
        "benchmarkId": "roboticChapterBridge",
        "category": "prose_style",
        "severity": "warn",
        "title": "跨章节重复出现机械报幕式过渡句",
        "remediation": "全文出现 2 次及以上“本章主要分析了…下一章将分析…”式空洞报幕过渡，请改用“前阶已证事实与图表极值 + 当前方法在混杂控制或颗粒度上的盲区 + 下阶模型接管”三拍统计悬念搭桥。",
    },
    "recommendation_segment_disconnect": {
        "id": "recommendation_segment_disconnect",
        "benchmarkId": "segmentActionDisconnect",
        "category": "statistics",
        "severity": "warn",
        "title": "聚类分群画像与对策建议脱节形成两张皮",
        "remediation": "前文聚类或潜剖面分析已划分异质性客群画像，但对策建议章节完全未点名任何细分人群实施差异化靶向干预，请按分群特征逐类绑定责任主体、渠道抓手与量化考核指标。",
    },
}

_ORPHAN_NLP_NEG_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|杜绝|防止|摒弃|切勿)[^。；\n]{0,28}(?:孤立|孤岛|词云|爬虫|文本挖掘|脱节)"
)
_ORPHAN_NLP_TOPIC_RE = re.compile(
    r"(?:网络爬虫|爬虫(?:抓取|采集|获取)?|(?:爬取|抓取)(?:了)?\s*[\d,，]+\s*(?:余)?条|"
    r"(?:小红书|微博|抖音|知乎|大众点评|美团|携程|京东|淘宝|豆瓣|社媒|社交媒体|电商平台|网络舆情|公域评论)[^。；\n]{0,24}(?:评论|笔记|发帖|弹幕|语料|词云|情感|文本)|"
    r"词云(?:图)?|高频词云|SnowNLP|Jieba|TF-IDF|LDA\s*主题|主题模型|情感(?:倾向|极性|得分|挖掘|分析)|分词词频|文本挖掘)",
    re.IGNORECASE,
)
_NLP_CONSTRUCT_BRIDGE_RE = re.compile(
    r"(?:(?<![A-Za-z])Q\s*\d{1,2}(?![A-Za-z0-9])|第\s*\d{1,2}\s*题|开放题)"
    r"|(?:映射|转化|转译|对应|锚定|凝练|提炼|纳入|输入|衔接|耦合|焊接|构建|操作化|印证|互证)[^。；\n]{0,30}"
    r"(?:问卷|量表|题项|构念|潜变量|测量维度|观测指标|假设|回归|结构方程|\bSEM\b|\bLogit\b|\bProbit\b|聚类|因子分析|协变量|指标体系)"
    r"|(?:问卷|量表|题项|构念|潜变量|前哨发现)[^。；\n]{0,24}(?:映射表|对照表|题项映射|维度映射|操作化)"
    r"|(?:五级|七级)(?:李克特|量表|作答分布)",
    re.IGNORECASE,
)
_DOWNSTREAM_NLP_ECHO_RE = re.compile(
    r"(?:前文|前哨|前期|第\s*[一二三123]\s*章)?[^。；\n]{0,20}"
    r"(?:舆情|词云|爬虫|评论挖掘|文本挖掘|高频词|主动建言|情感分析|LDA)"
    r"[^。；\n]{0,32}(?:映射|转化|转译|纳入|对应|问卷|题项|构念|量表|回归|模型|印证|互证|一致)",
    re.IGNORECASE,
)

_ROBOTIC_BRIDGE_NEG_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|杜绝|摒弃|切勿|不采用|不使用|取代|删除)[^。！？\n]{0,28}"
    r"(?:本章(?:主要)?(?:分析|探讨|介绍)|下一章将|机械报幕|空洞过渡|报幕式)"
)
_SUSPENSE_BRIDGE_GUARD_RE = re.compile(
    r"(?:但|然而|不过|尽管|虽)[^。！？\n]{0,38}"
    r"(?:无法|难以|尚不能|尚未|受制于|未控制|不足以|不能剥离|盲区|局限|共线|偏误|内生性)"
)
_ROBOTIC_PAIR_BRIDGE_RE = re.compile(
    r"(?:本章|本节|上(?:一)?章|上(?:一)?节|上文)(?:主要|重点|系统|全面|详细|深入|首先|已|已经)?"
    r"(?:围绕[^，,。；;\n]{1,24}|对[^，,。；;\n]{1,28})?"
    r"(?:进行了?(?:分析|探讨|介绍|阐述|梳理|研究|讨论|总结)|完成了?[^，,。；;\n]{1,20}?(?:分析|检验|探讨|梳理|构建)|(?:分析|探讨|介绍|阐述|梳理|研究|讨论|总结|考察)了)"
    r"[^。！？!?\n]{0,48}?[，,；;]\s*"
    r"(?:下一章|下章|下一节|下节|接下来(?:的?第[一二三四五六七八九十0-9]+[章节])?|下文|下面|紧接着|本章|本节)"
    r"(?:我们|本文|本研究)?(?:将|会|拟|进一步|继续|重点|着重|主要)+(?:进一步|继续|重点|深入)?"
    r"(?:对[^。！？!?\n]{1,28}进行(?:分析|探讨|介绍|阐述|研究|讨论)|(?:分析|探讨|介绍|阐述|研究|讨论|考察|展开)[^。！？!?\n]{1,36})"
)
_ROBOTIC_ADJACENT_SENT_FIRST_RE = re.compile(
    r"^(?:综上所述[，,]?\s*)?(?:通过以上分析[，,]?\s*)?(?:本章|本节|上(?:一)?章)(?:主要|重点|系统|全面|详细|首先|已|已经)?"
    r"(?:对[^。！？!?\n]{1,32}进行了?(?:系统|全面|深入|详细)?(?:分析|探讨|介绍|阐述|梳理|总结)|"
    r"(?:分析|探讨|介绍|阐述|梳理|总结)了[^。！？!?\n]{2,40})$"
)
_ROBOTIC_ADJACENT_SENT_SECOND_RE = re.compile(
    r"^(?:下一章|下章|下一节|下节|接下来(?:的?第[一二三四五六七八九十0-9]+[章节])?|下文|下面|本章)"
    r"(?:我们|本文|本研究)?(?:将|会|拟|继续|进一步|重点|主要)+(?:进一步|继续|重点|深入)?"
    r"(?:对[^。！？!?\n]{1,32}进行(?:分析|探讨|介绍|阐述|研究|讨论)|(?:分析|探讨|介绍|阐述|研究|讨论|考察)[^。！？!?\n]{2,40})$"
)

_SEGMENT_ALGO_RE = re.compile(
    r"(?:K-?Means|K-?Modes|K-?Prototypes|TwoStep|二阶段聚类|层次聚类|系统聚类|潜剖面|潜在剖面|(?<![A-Za-z])LPA(?![A-Za-z])|"
    r"潜类别|潜在类别|(?<![A-Za-z])LCA(?![A-Za-z])|聚类(?:分析|分群|画像|结果|中心|算法)|人群细分与画像|客群细分)",
    re.IGNORECASE,
)
_SEGMENT_PARTITION_CUE_RE = re.compile(
    r"(?:分为|划分为|识别出|提炼出|析出|聚类为|归为|形成|锁定|优选最佳分群|"
    r"\bk\s*[=∈]\s*\{?\s*[2-6]|[2-6一二三四五六]\s*(?:类|群|个)(?:细分|异质)?(?:人群|客群|群体|受众|用户|样本|画像)|"
    r"第\s*[1-6一二三四五六]\s*类\s*[（(])",
    re.IGNORECASE,
)
_SEGMENT_NON_PERSONA_STOPWORDS = frozenset({
    "必备型", "期望型", "魅力型", "无差异型", "反向型", "可疑型", "一维型",
    "李克特型", "连续型", "离散型", "定序型", "二元型", "名义型", "数值型",
    "理想型", "结构型", "混合型", "线性模型", "回归模型", "方程模型",
    "对照组", "实验组", "处理组", "控制组", "课题组", "调研组", "项目组", "访谈组",
})
_SEGMENT_QUOTED_OR_BOLD_LABEL_RE = re.compile(
    r"(?:“([\u4e00-\u9fa5]{3,12}(?:型|群|组|派|族))”"
    r"|\*\*([\u4e00-\u9fa5]{3,12}(?:型|群|组|派|族))\*\*"
    r"|第\s*[1-6一二三四五六]\s*类\s*[（(]([\u4e00-\u9fa5]{3,14}(?:型|群|组|派|族))[)）])"
)
_SEGMENT_INLINE_LIST_RE = re.compile(
    r"(?:分为|划分为|识别出|提炼出|析出|聚类为|归为|命名为|优选)[^。；\n]{0,48}?"
    r"([\u4e00-\u9fa5]{3,10}(?:型|群))(?:\s*[、，,和与及]\s*([\u4e00-\u9fa5]{3,10}(?:型|群)))+"
)
_SEGMENT_PAIR_ITEM_RE = re.compile(r"[\u4e00-\u9fa5]{3,10}(?:型|群)")
_ACTION_SEGMENT_TARGETING_RE = re.compile(
    r"(?:第\s*[1-6一二三四五六]\s*(?:类|群|簇)(?:\s*[（(]|人群|客群|受众|用户|群体|样本))"
    r"|(?:针对|面向|锚定|围绕|聚焦|结合|依据|依托|区分|按)[^。；\n]{0,28}"
    r"(?:聚类|分群|潜在?剖面|潜在?类别|细分(?:人群|客群|群体|用户|画像)|不同(?:聚类|分群|细分客群|客群类型)|各(?:细分)?客群|(?:[2-6]|三|四)\s*类(?:异质)?(?:人群|客群))"
    r"|(?:分群(?:施策|干预|定价|触达|运营|治理|供给|引导)|一类一策|差异化(?:分群|客群|靶向)|精准分群|客群分层(?:施策|干预|触达|运营)|核心待扶持(?:人群|客群))"
)
_INLINE_ACTION_SUBHEADING_RE = re.compile(
    r"(?:^|\n)\s*(?:[一二三四五六七八九十0-9]+[、.\s]*)?(?:对策(?:与)?建议|改进(?:对策|措施|建议)|政策建议|营销对策|分层对策|治理对策)\s*[:：\n]"
)


def _find_orphan_nlp_sections(body_sections: list[dict[str, Any]]) -> list[tuple[str, str, str]]:
    hits: list[tuple[str, str, str]] = []
    non_ref_secs = [
        s for s in body_sections
        if "摘要" not in s["title"] and "文献" not in s["title"] and "参考" not in s["title"]
    ]
    for idx, sec in enumerate(non_ref_secs):
        stitle = sec["title"]
        raw_probe = f"{stitle}\n{sec['body']}"
        cleaned_probe = _ORPHAN_NLP_NEG_RE.sub(" ", raw_probe)
        m_nlp = _ORPHAN_NLP_TOPIC_RE.search(cleaned_probe)
        if not m_nlp:
            continue
        if _NLP_CONSTRUCT_BRIDGE_RE.search(cleaned_probe):
            continue
        later_blob = "\n".join(f"{s['title']}\n{s['body']}" for s in non_ref_secs[idx + 1 :])
        if later_blob and _DOWNSTREAM_NLP_ECHO_RE.search(later_blob):
            continue
        hits.append((
            stitle,
            f"“{stitle}”铺陈了“{m_nlp.group(0)}”等非结构化文本或词云分析，但既未映射至正式问卷构念题项，亦未在后文实证模型中建立变量衔接，沦为独立凑页孤岛。",
            m_nlp.group(0),
        ))
    return hits


def _find_robotic_announcer_bridges(body_sections: list[dict[str, Any]]) -> tuple[int, list[tuple[str, str]]]:
    hits: list[tuple[str, str]] = []
    for sec in body_sections:
        stitle = sec["title"]
        if "摘要" in stitle or "文献" in stitle or "参考" in stitle:
            continue
        for para in re.split(r"\n+", sec["body"]):
            p = para.strip()
            if not p or _ROBOTIC_BRIDGE_NEG_RE.search(p):
                continue
            # 1. Single-sentence two-part announcer ("本章主要分析了…，下一章将分析…")
            matched_in_para = False
            for m_pair in _ROBOTIC_PAIR_BRIDGE_RE.finditer(p):
                snippet = m_pair.group(0).strip()
                if not _SUSPENSE_BRIDGE_GUARD_RE.search(snippet):
                    hits.append((stitle, snippet[:80]))
                    matched_in_para = True
            if matched_in_para:
                continue
            # 2. Adjacent sentences in the same paragraph ("本章主要对…进行了分析。下一章将继续探讨…")
            sents = [s.strip() for s in re.split(r"[。！？!?]+", p) if s.strip()]
            idx = 0
            while idx < len(sents):
                cur = sents[idx]
                if not _SUSPENSE_BRIDGE_GUARD_RE.search(cur):
                    if (
                        idx + 1 < len(sents)
                        and _ROBOTIC_ADJACENT_SENT_FIRST_RE.match(cur)
                        and _ROBOTIC_ADJACENT_SENT_SECOND_RE.match(sents[idx + 1])
                        and not _SUSPENSE_BRIDGE_GUARD_RE.search(sents[idx + 1])
                    ):
                        hits.append((stitle, f"{cur}。{sents[idx + 1]}"[:80]))
                        idx += 2
                        continue
                    if _ROBOTIC_ADJACENT_SENT_FIRST_RE.match(cur) or _ROBOTIC_ADJACENT_SENT_SECOND_RE.match(cur):
                        hits.append((stitle, cur[:80]))
                idx += 1
    return len(hits), hits


def _extract_persona_labels_from_text(text: str) -> list[str]:
    labels: list[str] = []
    seen: set[str] = set()

    def _add(cand: str) -> None:
        c = re.sub(r"^(?:分为|划分为|识别出|提炼出|析出|聚类为|归为|命名为|包括|即|和|与|及|以及|或)+", "", cand.strip())
        if len(c) < 3 or c in _SEGMENT_NON_PERSONA_STOPWORDS or c in seen:
            return
        if re.search(r"聚类类别|Cluster|样本|总体|方差|载荷|回归|显著", c, re.IGNORECASE):
            return
        seen.add(c)
        labels.append(c)

    for m in _SEGMENT_QUOTED_OR_BOLD_LABEL_RE.finditer(text):
        for grp in m.groups():
            if grp:
                _add(grp)
    for m_list in _SEGMENT_INLINE_LIST_RE.finditer(text):
        tail = re.sub(r"^(?:分为|划分为|识别出|提炼出|析出|聚类为|归为|命名为)[^“\"*，,、]{0,12}?(?=[\u4e00-\u9fa5]{3,10}(?:型|群))", "", m_list.group(0))
        for part in re.split(r"[、，,；;\s]+|(?:以及|和|与|及)", tail):
            m_item = _SEGMENT_PAIR_ITEM_RE.search(part.strip())
            if m_item:
                _add(m_item.group(0))
    return labels


def _detect_recommendation_segment_disconnect(
    body_sections: list[dict[str, Any]],
    results: list[dict[str, Any]],
) -> tuple[str, str, str] | None:
    non_ref_secs = [
        s for s in body_sections
        if "摘要" not in s["title"] and "文献" not in s["title"] and "参考" not in s["title"]
    ]
    action_secs = [s for s in non_ref_secs if _ACTION_SECTION_RE.search(s["title"]) and s["body"].strip()]
    analytic_secs = [s for s in non_ref_secs if not _ACTION_SECTION_RE.search(s["title"]) and s["body"].strip()]

    action_title = ""
    action_blob = ""
    seg_blob_parts: list[str] = []

    if action_secs:
        action_title = action_secs[-1]["title"]
        action_blob = "\n".join(f"{s['title']}\n{s['body']}" for s in action_secs)
        for s in analytic_secs:
            probe = f"{s['title']}\n{s['body']}"
            if (
                _SEGMENT_ALGO_RE.search(probe)
                and _SEGMENT_PARTITION_CUE_RE.search(probe)
                and not re.search(r"作为目标.{0,16}训练.{0,16}(?:XGBoost|GBDT|LightGBM|分类器)", probe, re.IGNORECASE)
            ):
                seg_blob_parts.append(probe)
    else:
        # Support compact single-section drafts that embed an explicit "对策建议：" block after clustering prose
        for s in analytic_secs:
            m_act = _INLINE_ACTION_SUBHEADING_RE.search(s["body"])
            if m_act:
                before = f"{s['title']}\n{s['body'][:m_act.start()]}"
                after = s["body"][m_act.start() :]
                if _SEGMENT_ALGO_RE.search(before) and _SEGMENT_PARTITION_CUE_RE.search(before) and len(after.strip()) >= 20:
                    seg_blob_parts.append(before)
                    action_title = s["title"]
                    action_blob = after
                    break

    persona_labels: list[str] = []
    for part in seg_blob_parts:
        for lbl in _extract_persona_labels_from_text(part):
            if lbl not in persona_labels:
                persona_labels.append(lbl)

    # Also inspect structured clustering ResultSnapshots when action chapters exist
    if action_blob:
        for res in results:
            if not isinstance(res, dict):
                continue
            m_str = f"{res.get('method') or ''}\n{res.get('title') or ''}"
            rows = res.get("rows") if isinstance(res.get("rows"), list) else []
            if re.search(r"kmeans|k-means|cluster|lpa|lca|聚类|潜剖面|潜类别", m_str, re.IGNORECASE) and len(rows) >= 2:
                seg_blob_parts.append(m_str)
                for r in rows:
                    if isinstance(r, list) and r and isinstance(r[0], str):
                        cell = r[0].strip()
                        if 3 <= len(cell) <= 14 and cell not in _SEGMENT_NON_PERSONA_STOPWORDS and cell not in persona_labels:
                            if re.search(r"(?:型|群|组|派|族)$", cell):
                                persona_labels.append(cell)

    if not seg_blob_parts or not action_blob.strip():
        return None

    clean_action = re.sub(r"\*\*([^*]+)\*\*", r"\1", action_blob)
    if any(lbl in clean_action for lbl in persona_labels):
        return None
    if _ACTION_SEGMENT_TARGETING_RE.search(clean_action):
        return None

    preview = "、".join(persona_labels[:3]) if persona_labels else "多类异质性细分人群"
    return (
        action_title,
        f"前文聚类或潜剖面分析已划分出“{preview}”，但“{action_title}”仅给出泛化普适建议而未点名任何细分客群实施差异化靶向施策，存在分群与对策两张皮问题。",
        preview,
    )


# Wave 37: 3 Econometric Mechanism & Dual-Volume Main-Body Red-Team Interceptors
ECONOMETRIC_AND_VOLUME_RULE_CODES: tuple[str, ...] = (
    "uncentered_moderation_or_high_vif",
    "did_without_parallel_trend",
    "raw_appendix_stuffed_in_main_body",
)

ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "uncentered_moderation_or_high_vif": "moderationUncenteredVif",
    "did_without_parallel_trend": "didMissingParallelTrend",
    "raw_appendix_stuffed_in_main_body": "rawAppendixInMainBody",
}

ECONOMETRIC_AND_VOLUME_RULES: dict[str, dict[str, str]] = {
    "uncentered_moderation_or_high_vif": {
        "id": "uncentered_moderation_or_high_vif",
        "benchmarkId": "moderationUncenteredVif",
        "category": "statistics",
        "severity": "error",
        "title": "调节交互模型未做均值中心化致共线性失真或缺失简单斜率分解",
        "remediation": "构建乘积交互项前须对自变量与调节变量执行均值中心化或标准化以消除结构性多重共线性（控制方差膨胀因子低于 10），并补充正负一倍标准差高低调节水平下的简单斜率与置信区间分解。",
    },
    "did_without_parallel_trend": {
        "id": "did_without_parallel_trend",
        "benchmarkId": "didMissingParallelTrend",
        "category": "statistics",
        "severity": "error",
        "title": "双重差分模型缺失事前平行趋势检验或在单期横截面上硬套",
        "remediation": "采用双重差分准自然实验设计必须报告事前平行趋势检验（如事件研究法动态前导期系数不显著）及安慰剂核验；无干预前后多期或队列时间维度的单期横截面问卷不得硬套双重差分。",
    },
    "raw_appendix_stuffed_in_main_body": {
        "id": "raw_appendix_stuffed_in_main_body",
        "benchmarkId": "rawAppendixInMainBody",
        "category": "formatting",
        "severity": "warn",
        "title": "非附录正文章节直接堆砌整份原始问卷题本或大段程序代码",
        "remediation": "按第十七届竞赛双卷规范，标题页、摘要页、目录页与正文（含参考文献）合并严控在 65 页内；正文仅保留构念维度操作化映射表与核心参数三线表，完整问卷题本与原始分析代码须剥离至独立附录分卷。",
    },
}

_MODERATION_TOPIC_RE = re.compile(
    r"(?:调节效应|调节作用|调节模型|调节机制|交互调节|乘积交互项|"
    r"交互项\s*(?:[A-Za-z\u4e00-\u9fa5_]+\s*[×*·]\s*[A-Za-z\u4e00-\u9fa5_]+|系数|显著|正向|负向)|"
    r"引入[^。；\n]{0,16}交互项[^。；\n]{0,18}调节|构建[^。；\n]{0,16}交互项[^。；\n]{0,18}调节)",
    re.IGNORECASE,
)
_MODERATION_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|防止|杜绝|切勿|为消除|为避免|为降低)[^。；\n]{0,28}"
    r"(?:未(?:做)?(?:均值)?中心化|结构性共线性|多重共线性|高\s*VIF|缺失简单斜率)",
    re.IGNORECASE,
)
_MODERATION_UNCENTERED_ADMISSION_RE = re.compile(
    r"(?:未(?:做|进行|经|执行|实施)?(?:均值)?中心化|未去中心化|不做中心化|未经标准化且未中心化|"
    r"直接(?:将|以|用|把)?(?:原始|未中心化)(?:自变量|变量|得分|量表分)[^。；\n]{0,18}(?:相乘|构造交互项|构建乘积项|生成交互项))",
    re.IGNORECASE,
)
_MODERATION_CENTERED_POSITIVE_RE = re.compile(
    r"(?:均值中心化|去中心化|中心化处理|中心化后|Z-?score\s*标准化|标准化处理|标准分乘积|"
    r"\bX_c\b|\bW_c\b|\bmean[-_\s]?center(?:ed|ing)?\b)",
    re.IGNORECASE,
)
_MODERATION_SIMPLE_SLOPES_POSITIVE_RE = re.compile(
    r"(?:简单斜率|simple\s*slopes?|[+\-−±]\s*1\s*(?:SD|标准差)|正负\s*(?:一倍|1\s*个?)?标准差|"
    r"高(?:调节|水平)组[^。；\n]{0,28}低(?:调节|水平)组|低(?:调节|水平)组[^。；\n]{0,28}高(?:调节|水平)组|"
    r"Johnson[-–]Neyman|J-N\s*(?:检验|区间|显著域))",
    re.IGNORECASE,
)
_MODERATION_MISSING_SLOPES_ADMISSION_RE = re.compile(
    r"(?:未(?:做|进行|开展|报告|绘制|补充)?简单斜率|缺失简单斜率|缺少简单斜率|省略简单斜率)"
)
_MODERATION_SIG_CLAIM_RE = re.compile(
    r"(?:调节效应(?:显著|成立)|显著(?:的)?(?:正向|负向)?调节(?:效应|作用|关系)?|"
    r"交互项[^。；\n]{0,22}(?:显著|\bp\s*<\s*0\.0[015])|"
    r"(?:起到|发挥|具有|存在)(?:显著)?(?:正向|负向|强化|缓冲)?调节(?:作用|效应))",
    re.IGNORECASE,
)
_PRE_CENTERING_VIF_STRIP_RE = re.compile(
    r"(?:中心化前|未中心化前|处理前|原始乘积项)[^，,；;。\n]{0,30}?\bVIF\b[^，,；;。\n]{0,16}",
    re.IGNORECASE,
)
_MODERATION_OBS_VIF_RE = re.compile(
    r"(?<![A-Za-z])VIF(?:_\{?max\}?|\s*max|\s*最大值)?\s*(?:[=:：≈]|为|达|达到|高达|升至|飙升至)\s*(\d+(?:\.\d+)?)",
    re.IGNORECASE,
)

_DID_TOPIC_RE = re.compile(
    r"(?:双重差分(?:法|模型|估计|设计)?|(?<![A-Za-z])DID(?![A-Za-z])|Difference[-_\s]+in[-_\s]+Differences|"
    r"\bTreat\s*[×*]\s*Post\b|处理组\s*[×*]\s*(?:政策期|冲击期|前后期))",
    re.IGNORECASE,
)
_DID_NEG_OR_OUTLOOK_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|不宜|切勿|避免|无法|不能|未采用|未使用|不采用|不具备)[^。；\n]{0,30}"
    r"(?:硬套|套用|采用|使用|构建)?[^。；\n]{0,18}(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z]))"
    r"|(?:未来(?:研究)?|后续(?:研究|阶段|追踪)?|研究展望|展望部分|有待后续)[^。；\n]{0,36}"
    r"(?:引入|采用|结合|开展|补充|拓展)[^。；\n]{0,26}(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z]))",
    re.IGNORECASE,
)
_DID_EXECUTION_CUE_RE = re.compile(
    r"(?:构建|采用|运用|基于|依托|通过|运行|套用|硬套|拟合|估计|引入)[^。；\n]{0,24}"
    r"(?:多期|准自然实验)?(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z])|Difference[-_\s]+in[-_\s]+Differences)"
    r"|(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z])|Difference[-_\s]+in[-_\s]+Differences)(?:模型|回归|估计结果|净效应|交互项)"
    r"|\bTreat\s*[×*]\s*Post\b|\\hat\{\\delta\}_\{\\text\{DID\}\}|δ_?\{?DID\}?",
    re.IGNORECASE,
)
_DID_CROSS_SECTIONAL_MISUSE_RE = re.compile(
    r"(?:在|基于|依托|利用|针对)?[^。；\n]{0,20}"
    r"(?:单期横截面|一次性横截面|纯横截面|单一时点(?:调查|问卷|截面)|无(?:政策)?前后期|无时间维度|单轮截面问卷|仅有一期截面)"
    r"[^。；\n]{0,30}(?:构建|采用|运用|套用|硬套|运行|拟合|估计)[^。；\n]{0,20}(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z]))"
    r"|(?:双重差分|(?<![A-Za-z])DID(?![A-Za-z]))[^。；\n]{0,32}"
    r"(?:在单期横截面|无(?:政策)?前后期|缺乏时间与队列维度|仅有一期截面|把知晓与否直接当作前后期)",
    re.IGNORECASE,
)
_DID_PARALLEL_TREND_POSITIVE_RE = re.compile(
    r"(?:平行趋势|共同趋势|事件研究法|动态效应前导期|事前趋势|前导期交互项|"
    r"parallel\s*trends?|common\s*trends?|pre[-_\s]?trends?|\bp_\{?(?:pre|trend)\}?)",
    re.IGNORECASE,
)
_DID_PARALLEL_TREND_MISSING_OR_FAIL_RE = re.compile(
    r"(?:未(?:做|进行|开展|报告|检验|验证|通过)|省略|跳过|缺失|缺少|违背|不满足)[^。；\n]{0,18}"
    r"(?:事前)?(?:平行趋势|共同趋势)(?:检验|核验|假定|测试)?",
    re.IGNORECASE,
)

_RAW_Q_ITEM_LINE_RE = re.compile(
    r"(?:^|\n)\s*(?:Q\s*\d{1,2}|第\s*[0-9一二三四五六七八九十]{1,3}\s*题)\s*[.、：:）)]\s*\S"
)
_RAW_Q_OPTION_LINE_RE = re.compile(
    r"(?:^|\n)\s*(?:[□○●]\s*\S|[A-F]\s*[.、）)]\s*\S[^\n]{0,40}(?:\s+[B-F]\s*[.、）)]\s*\S|\n\s*[B-F]\s*[.、）)]\s*\S))"
)
_RAW_FENCED_CODE_BLOCK_RE = re.compile(
    r"```(?:python|py|r|stata|do|sql|javascript|typescript|js|ts|bash|sh)?\s*\n[\s\S]{40,}?```",
    re.IGNORECASE,
)
_RAW_CODE_STATEMENT_LINE_RE = re.compile(
    r"^\s*(?:import\s+[A-Za-z_][A-Za-z0-9_.]*|from\s+[A-Za-z_][A-Za-z0-9_.]*\s+import\s+[A-Za-z_*]|"
    r"def\s+[A-Za-z_]\w*\s*\(|class\s+[A-Za-z_]\w*\s*[:(]|"
    r"library\s*\(\s*[A-Za-z0-9_.]+\s*\)|require\s*\(\s*[A-Za-z0-9_.]+\s*\)|"
    r"(?:df|data|panel)\s*\[[^\]]+\]\s*=|(?:[A-Za-z_]\w*\s*=\s*)?pd\.read_(?:csv|excel|spss)\s*\(|"
    r"(?:[A-Za-z_]\w*\s*=\s*)?smf?\.(?:ols|logit|probit|wls)\s*\(|plt\.(?:figure|subplots|plot|savefig)\s*\(|"
    r"(?:xtreg|reghdfe|ivreghdfe|probit|logit)\s+[A-Za-z_]\w*\s+[A-Za-z_]\w*)"
)


def _detect_moderation_pitfall(section_text: str, body_only: str | None = None) -> tuple[str, str] | None:
    if not _MODERATION_TOPIC_RE.search(section_text):
        return None
    cleaned = _MODERATION_NEG_GUARD_RE.sub(" ", section_text)
    if not _MODERATION_TOPIC_RE.search(cleaned):
        return None
    cleaned_body = _MODERATION_NEG_GUARD_RE.sub(" ", body_only if body_only is not None else section_text)

    m_uncentered = _MODERATION_UNCENTERED_ADMISSION_RE.search(cleaned)
    probe_no_pre = _PRE_CENTERING_VIF_STRIP_RE.sub(" ", cleaned)
    high_vif_hit: tuple[str, float] | None = None
    for m_vif in _MODERATION_OBS_VIF_RE.finditer(probe_no_pre):
        vif_val = float(m_vif.group(1))
        if vif_val > 10.0:
            high_vif_hit = (m_vif.group(0), vif_val)
            break

    if m_uncentered and high_vif_hit:
        return (
            f"构建调节乘积交互项时“{m_uncentered.group(0)}”且伴随 {high_vif_hit[0]}（超过 10 共线性红线），请先对自变量与调节变量做均值中心化并补充简单斜率分解。",
            high_vif_hit[0],
        )
    if high_vif_hit:
        return (
            f"调节交互回归中出现 {high_vif_hit[0]}（方差膨胀因子超过 10 严重共线性阈值），表明乘积项未经有效均值中心化导致标准误膨胀失真。",
            high_vif_hit[0],
        )
    if m_uncentered:
        return (
            f"调节分析“{m_uncentered.group(0)}”，原始非零均值变量直接相乘会引入严重结构性共线性并扭曲主效应解释，请执行均值中心化并补充高低组简单斜率检验。",
            m_uncentered.group(0),
        )

    m_missing_slopes = _MODERATION_MISSING_SLOPES_ADMISSION_RE.search(cleaned)
    if m_missing_slopes and _MODERATION_SIG_CLAIM_RE.search(cleaned):
        return (
            f"声称交互调节显著但“{m_missing_slopes.group(0)}”，请补充调节变量正负一倍标准差水平下的条件简单斜率与 95% 置信区间。",
            m_missing_slopes.group(0),
        )

    has_centering = bool(_MODERATION_CENTERED_POSITIVE_RE.search(cleaned_body))
    has_slopes = bool(_MODERATION_SIMPLE_SLOPES_POSITIVE_RE.search(cleaned_body))
    m_sig = _MODERATION_SIG_CLAIM_RE.search(cleaned_body)
    is_pure_mediation_interaction = bool(
        not re.search(r"调节", cleaned)
        and re.search(
            r"四向(?:效应|中介)?分解|中介(?:效应|交互|模型|分析)|(?<![A-Za-z])(?:CDE|INT_?ref|INT_?med|PIE)(?![A-Za-z])",
            cleaned,
            re.IGNORECASE,
        )
    )
    if m_sig and not has_centering and not has_slopes and not is_pure_mediation_interaction:
        return (
            f"声称“{m_sig.group(0)}”但正文既未交代自变量与调节变量均值中心化，亦缺失正负一倍标准差高低水平简单斜率分解。",
            m_sig.group(0),
        )
    return None


def _detect_did_pitfall(section_text: str, full_body_text: str) -> tuple[str, str] | None:
    if not _DID_TOPIC_RE.search(section_text):
        return None
    cleaned = _DID_NEG_OR_OUTLOOK_RE.sub(" ", section_text)
    if not _DID_TOPIC_RE.search(cleaned):
        return None

    m_cs = _DID_CROSS_SECTIONAL_MISUSE_RE.search(cleaned)
    if m_cs:
        return (
            f"出现“{m_cs.group(0)}”，缺乏政策冲击前后时间或队列维度的纯单期横截面数据不满足双重差分识别结构，请改用倾向得分匹配、工具变量或审慎关联回归。",
            m_cs.group(0),
        )

    m_exec = _DID_EXECUTION_CUE_RE.search(cleaned)
    if not m_exec:
        return None

    m_fail_pt = _DID_PARALLEL_TREND_MISSING_OR_FAIL_RE.search(cleaned)
    if m_fail_pt:
        return (
            f"开展双重差分估计时“{m_fail_pt.group(0)}”，违反共同趋势核心识别假定，不可将交互项解释为准自然实验净效应。",
            m_fail_pt.group(0),
        )

    full_cleaned = _DID_NEG_OR_OUTLOOK_RE.sub(" ", full_body_text)
    if not _DID_PARALLEL_TREND_POSITIVE_RE.search(full_cleaned):
        return (
            f"采用“{m_exec.group(0)}”估计政策或干预效应，但全文完全缺失事前平行趋势检验（如事件研究法前导期不显著核验），识别前提悬空。",
            m_exec.group(0),
        )
    return None


def _detect_raw_appendix_in_main_body(sec: dict[str, Any]) -> tuple[str, str] | None:
    stitle = sec["title"]
    if "摘要" in stitle or "文献" in stitle or "参考" in stitle or _is_appendix_section(sec):
        return None
    body = sec["body"]
    if not body.strip():
        return None

    q_items = _RAW_Q_ITEM_LINE_RE.findall(body)
    opt_blocks = _RAW_Q_OPTION_LINE_RE.findall(body)
    if len(q_items) >= 5 or (len(q_items) >= 3 and len(opt_blocks) >= 3):
        first_q = _RAW_Q_ITEM_LINE_RE.search(body)
        exc = first_q.group(0).strip() if first_q else "Q1"
        return (
            f"正文章节“{stitle}”直接堆砌了 {len(q_items)} 道原始调查问卷题项，挤占第十七届正本 65 页合并预算；正文应仅保留构念维度映射表并将完整问卷剥离至独立附录分卷。",
            exc,
        )

    m_fence = _RAW_FENCED_CODE_BLOCK_RE.search(body)
    if m_fence:
        first_ln = next((ln.strip() for ln in m_fence.group(0).splitlines()[1:] if ln.strip()), "code")
        return (
            f"正文章节“{stitle}”直接嵌入大段原始程序代码块，违反学术调研报告正文文体并挤占 65 页限额，请将分析脚本移入独立附录与可复现材料分卷。",
            first_ln[:60],
        )

    code_lines = [ln.strip() for ln in body.splitlines() if _RAW_CODE_STATEMENT_LINE_RE.match(ln)]
    if len(code_lines) >= 3 or (len(code_lines) >= 2 and sum(len(ln) for ln in code_lines) >= 100):
        return (
            f"正文章节“{stitle}”连续罗列 {len(code_lines)} 行原始程序代码语句（如“{code_lines[0][:36]}”），请正文改为数学模型与参数三线表呈现并将源码移至独立附录分卷。",
            code_lines[0][:60],
        )
    return None


# Wave 38: 3 Ordinal Parallel-Lines, Latent Profile Entropy/Spurious Class & IPA Ceiling Red-Team Interceptors
ORDINAL_LPA_IPA_RULE_CODES: tuple[str, ...] = (
    "ordinal_logit_missing_parallel_test",
    "lpa_low_entropy_or_tiny_spurious_class",
    "ipa_self_stated_ceiling_collapse",
)

ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "ordinal_logit_missing_parallel_test": "ordinalMissingParallelTest",
    "lpa_low_entropy_or_tiny_spurious_class": "lpaLowEntropyOrTinyClass",
    "ipa_self_stated_ceiling_collapse": "ipaCeilingCollapse",
}

ORDINAL_LPA_IPA_RULES: dict[str, dict[str, str]] = {
    "ordinal_logit_missing_parallel_test": {
        "id": "ordinal_logit_missing_parallel_test",
        "benchmarkId": "ordinalMissingParallelTest",
        "category": "statistics",
        "severity": "error",
        "title": "有序回归建模定序结果缺失平行线检验或违背假定未切换稳健模型",
        "remediation": "针对多级定序因变量采用有序 Logit 或有序 Probit 时须报告平行线或 Brant 比例优势检验（要求 p 大于或等于 0.05）；若 p 小于 0.05 违背等斜率假定，须切换广义有序回归、多项 Logit 或逐切点二元稳健优势比模型。",
    },
    "lpa_low_entropy_or_tiny_spurious_class": {
        "id": "lpa_low_entropy_or_tiny_spurious_class",
        "benchmarkId": "lpaLowEntropyOrTinyClass",
        "category": "statistics",
        "severity": "error",
        "title": "潜在剖面或潜类别模型低分类熵强行硬分群或保留低于5%极小伪类",
        "remediation": "潜在剖面与潜类别优选应同时满足信息准则拐点、分类精确度 Entropy 不低于 0.80 且最小类别样本占比不低于 5%；分类熵过低或出现不足 5% 的极小碎片伪类时须缩减类别数 K。",
    },
    "ipa_self_stated_ceiling_collapse": {
        "id": "ipa_self_stated_ceiling_collapse",
        "benchmarkId": "ipaCeilingCollapse",
        "category": "statistics",
        "severity": "error",
        "title": "重要性表现分析主观重要度天花板堆积失真而未采用隐性衍生或中心化校准",
        "remediation": "受访者直接打分的主观重要度普遍挤在 4.3 分以上天花板区间时，固定中值切分会导致指标全挤入高重要象限；请改用回归或偏相关衍生隐性重要度，或以样本全局均值与标准差中心化校准十字坐标轴。",
    },
}

_ORDINAL_MODEL_TOPIC_RE = re.compile(
    r"(?:有序\s*(?:Logit|Logistic|Probit|回归)|定序\s*(?:Logit|Logistic|Probit|回归)|"
    r"Ordered\s*(?:Logit|Logistic|Probit)|Proportional\s*Odds|累积优势(?:模型|回归|Logit)|"
    r"(?<![A-Za-z])OLOGIT(?![A-Za-z])|(?<![A-Za-z])OPROBIT(?![A-Za-z]))",
    re.IGNORECASE,
)
_ORDINAL_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|防止|切勿)[^。；\n]{0,28}(?:遗漏平行线|缺失平行线|忽略比例优势)"
)
_ORDINAL_OUTCOME_MODELING_CUE_RE = re.compile(
    r"(?:定序[\u4e00-\u9fa5]{0,6}(?:结果|因变量|被解释变量|响应|等级|量表)|"
    r"[3-7三四五六七]\s*(?:级|档|分类|等)(?:定序|有序|李克特|Likert)?[\u4e00-\u9fa5A-Za-z]{0,10}(?:因变量|结果|被解释变量|响应|等级)|"
    r"1\s*[\-—–~至到]\s*[57]\s*分(?:定序|有序|等级)[\u4e00-\u9fa5]{0,6}(?:因变量|被解释变量|结果)|"
    r"累积优势|切点(?:阈值|参数)?|阈值参数\s*(?:τ|tau|cut\s*\d))",
    re.IGNORECASE,
)
_ORDINAL_PARALLEL_TEST_POSITIVE_RE = re.compile(
    r"(?:平行线(?:检验|假定|测试|核验)|比例优势(?:检验|假定|测试)|等斜率(?:检验|假定)|"
    r"(?<![A-Za-z])Brant(?![A-Za-z])|parallel\s*(?:lines?|regression|trends?\s*of\s*odds)|"
    r"\bp_\{?parallel\}?)",
    re.IGNORECASE,
)
_ORDINAL_MISSING_PARALLEL_ADMISSION_RE = re.compile(
    r"(?:未(?:做|进行|开展|报告|执行|检验|验证)|省略|跳过|缺失|缺少|忽略)[^。；\n]{0,18}"
    r"(?:平行线|比例优势|等斜率|Brant)(?:检验|假定|核验|测试)?",
    re.IGNORECASE,
)
_ORDINAL_PARALLEL_VIOLATED_RE = re.compile(
    r"(?:(?:平行线|比例优势|等斜率|Brant)(?:检验|假定|测试)?(?:(?!(?:\bOR\b|优势比|满足|符合))[^。；\n]){0,28}"
    r"(?:\bp(?:_\{?parallel\}?)?\s*(?:<\s*0\.0[015]|=\s*0\.0(?:0\d*|[1-4]\d*))|显著拒绝|不成立|未通过|被拒绝|违背|违反))"
    r"|(?:违背|违反|拒绝|未通过)[^。；\n]{0,16}(?:平行线|比例优势|等斜率)(?:假定|检验)",
    re.IGNORECASE,
)
_ORDINAL_ROBUST_FALLBACK_RE = re.compile(
    r"(?:广义有序|部分比例优势|(?<![A-Za-z])GOLOGIT2?(?![A-Za-z])|generalized\s*ordered|"
    r"partial\s*proportional|多项\s*(?:Logit|Logistic)|multinomial\s*logit|"
    r"分阈值(?:二元|稳健)|逐切点(?:二元|拆分|稳健)|放宽平行线约束)",
    re.IGNORECASE,
)

_LPA_LCA_TOPIC_RE = re.compile(
    r"(?:潜在剖面|潜剖面|潜在类别|潜类别|(?<![A-Za-z])(?:LPA|LCA)(?![A-Za-z])|"
    r"Latent\s*(?:Profile|Class)\s*Analysis)",
    re.IGNORECASE,
)
_LPA_REJECT_CANDIDATE_RE = re.compile(
    r"(?:舍弃|剔除|排除|放弃|不选|不予采纳|不采用|不宜选|未选|故不选|拒绝|淘汰|"
    r"退回\s*K|改选\s*K|严禁|禁止|不得|避免)"
)
_LPA_ENTROPY_OBS_RE = re.compile(
    r"(?:分类精确度|归一化(?:分类)?熵|分类熵|(?<![A-Za-z])Entropy(?![A-Za-z]))"
    r"\s*(?:[=:：≈]|为|达|达到|仅|仅为|低至)\s*(0\.\d+)",
    re.IGNORECASE,
)
_LPA_TINY_CLASS_PCT_RE = re.compile(
    r"(?:最小(?:潜)?(?:类别|剖面|群组|簇)占比|最小类(?:样本)?占比|"
    r"第\s*[1-6一二三四五六]\s*(?:潜)?(?:类别|剖面|类|群)[^，。；\n]{0,16}?占比|"
    r"[“\"‘']?[\u4e00-\u9fa5]{2,12}(?:型|群|组|族|派|类)[”\"’']?\s*[（(]?\s*占比)"
    r"\s*(?:[=:：≈]|为|仅|仅为|占)?\s*([0-4](?:\.\d+)?)\s*[%％]"
)

_IPA_TOPIC_RE = re.compile(
    r"(?:(?<![A-Za-z])IPA(?![A-Za-z])|重要(?:性|度)\s*[\-—–与和/]\s*(?:表现|绩效|满意度)|"
    r"Importance[\-_\s]+Performance)",
    re.IGNORECASE,
)
_IPA_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|防止|为克服|为避免|为解决|为消除|摒弃)[^。；\n]{0,32}"
    r"(?:天花板效应|主观重要度膨胀|全挤入|全落入|象限失真)"
)
_IPA_NEGATED_REMEDY_STRIP_RE = re.compile(
    r"(?:未(?:采用|使用|做|进行|引入)|未经|未作|没有(?:采用|使用)|缺乏|缺失)[^，。；\n]{0,16}"
    r"(?:隐性\s*IPA|隐性重要(?:性|度)|衍生重要(?:性|度)|引致重要(?:性|度)|均值中心化|Z-?score\s*标准化)",
    re.IGNORECASE,
)
_IPA_CALIBRATED_REMEDY_RE = re.compile(
    r"(?:隐性\s*IPA|隐性重要(?:性|度)|衍生重要(?:性|度)|引致重要(?:性|度)|"
    r"(?:偏相关|回归系数|路径系数|SHAP|随机森林)[^。；\n]{0,16}(?:衍生|替代|测度|作为)[^。；\n]{0,12}重要(?:性|度)|"
    r"均值中心化|Z-?score\s*标准化(?:坐标|切分|十字线)|"
    r"以(?:样本|全局|总体|指标)(?:总)?均值[^。；\n]{0,18}(?:校准|克服|消除|替代固定中值|切分象限))",
    re.IGNORECASE,
)
_IPA_CEILING_CROWDING_RE = re.compile(
    r"(?:主观|自陈|直接打分|受访者评价|各(?:项|指标|维度|要素))?重要(?:性|度)(?:均值|得分|评分)?"
    r"[^。；\n]{0,24}?(?:均|全部|普遍|全|皆|整体|最低(?:亦|也|仍)?)"
    r"(?:高于|大于|超过|[>＞≥]|集中在|挤在|扎堆在|处于)\s*(4\.[3-9]\d*|5(?:\.0+)?)\b"
    r"|(?:主观|自陈)重要(?:性|度)[^。；\n]{0,22}(?:呈现|存在|出现)?(?:严重)?天花板(?:效应|堆积|膨胀)"
    r"|(?:以|按|采用)(?:量表中点|固定中值|理论中点)?\s*3(?:\.0+)?\s*分?(?:作为|为)[^。；\n]{0,18}(?:象限)?(?:分割线|分界线|切分点|十字线)"
    r"[^。；\n]{0,32}(?:全部|全|悉数|均)[\u4e00-\u9fa5]{0,8}(?:落入|挤入|集中在)第?\s*[一二ⅠⅡ12、和与及/\-]{1,5}\s*象限",
    re.IGNORECASE,
)
_IPA_INLINE_IMPORTANCE_SCORE_RE = re.compile(
    r"重要(?:性|度)(?:均值|得分)?\s*(?:[=:：≈]|为)\s*(\d+\.\d+)"
)


def _detect_ordinal_parallel_pitfall(section_text: str, full_body_text: str) -> tuple[str, str] | None:
    if not _ORDINAL_MODEL_TOPIC_RE.search(section_text):
        return None
    cleaned = _ORDINAL_NEG_GUARD_RE.sub(" ", section_text)
    if not _ORDINAL_MODEL_TOPIC_RE.search(cleaned):
        return None

    m_miss = _ORDINAL_MISSING_PARALLEL_ADMISSION_RE.search(cleaned)
    if m_miss:
        return (
            f"有序回归分析“{m_miss.group(0)}”，未核验各累积切点斜率一致性即直接解释统一优势比，请补充平行线或 Brant 检验。",
            m_miss.group(0),
        )

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        m_viol = _ORDINAL_PARALLEL_VIOLATED_RE.search(s)
        if m_viol and not _ORDINAL_ROBUST_FALLBACK_RE.search(cleaned) and not _ORDINAL_ROBUST_FALLBACK_RE.search(full_body_text):
            return (
                f"有序回归“{m_viol.group(0)}”（p < 0.05 违背比例优势等斜率假定），却未切换广义有序 Logit（GOLOGIT）、多项 Logit 或分阈值二元稳健模型。",
                m_viol.group(0),
            )

    if _ORDINAL_OUTCOME_MODELING_CUE_RE.search(cleaned):
        if (
            not _ORDINAL_PARALLEL_TEST_POSITIVE_RE.search(cleaned)
            and not _ORDINAL_PARALLEL_TEST_POSITIVE_RE.search(full_body_text)
            and not _ORDINAL_ROBUST_FALLBACK_RE.search(cleaned)
        ):
            m_mod = _ORDINAL_MODEL_TOPIC_RE.search(cleaned)
            exc = m_mod.group(0) if m_mod else "有序回归"
            return (
                f"针对多级定序因变量构建“{exc}”模型，但全文缺失平行线或 Brant 比例优势检验（需确认 p >= 0.05 方可沿用单一斜率估计）。",
                exc,
            )
    return None


def _detect_lpa_entropy_or_tiny_class_pitfall(section_text: str) -> tuple[str, str] | None:
    if not _LPA_LCA_TOPIC_RE.search(section_text):
        return None
    for sent in re.split(r"[。！？!?\n；;]+", section_text):
        s = sent.strip()
        if not s or _LPA_REJECT_CANDIDATE_RE.search(s):
            continue
        for m_ent in _LPA_ENTROPY_OBS_RE.finditer(s):
            ent_v = float(m_ent.group(1))
            if ent_v < 0.80:
                return (
                    f"潜在剖面/潜类别模型在 {m_ent.group(0)}（低于 0.80 分类精确度门槛）的模糊状态下仍强行用于硬分群画像，请结合 BIC 缩减类别数或改用概率加权三步法。",
                    m_ent.group(0),
                )
        for m_tiny in _LPA_TINY_CLASS_PCT_RE.finditer(s):
            pct_v = float(m_tiny.group(1))
            if 0.0 < pct_v < 5.0:
                return (
                    f"潜在剖面/潜类别分群保留了样本占比仅 {m_tiny.group(1)}%（低于 5% 稳健底线）的极小碎片伪类并强编客群画像，请缩减类别数 K 以防过拟合噪声。",
                    m_tiny.group(0),
                )
    return None


def _detect_ipa_ceiling_pitfall(section_text: str) -> tuple[str, str] | None:
    if not _IPA_TOPIC_RE.search(section_text):
        return None
    cleaned = _IPA_NEG_GUARD_RE.sub(" ", section_text)
    remedy_probe = _IPA_NEGATED_REMEDY_STRIP_RE.sub(" ", cleaned)
    if _IPA_CALIBRATED_REMEDY_RE.search(remedy_probe):
        return None

    m_ceil = _IPA_CEILING_CROWDING_RE.search(cleaned)
    if m_ceil:
        return (
            f"重要性—表现四象限分析出现“{m_ceil.group(0)}”的主观天花板堆积失真，且未采用回归/偏相关隐性衍生重要度或全局均值中心化校准，导致象限划分失效。",
            m_ceil.group(0),
        )

    imp_scores = [float(m.group(1)) for m in _IPA_INLINE_IMPORTANCE_SCORE_RE.finditer(cleaned)]
    if len(imp_scores) >= 3 and all(4.30 < v <= 5.00 for v in imp_scores):
        return (
            f"IPA 分析列示的 {len(imp_scores)} 项主观重要度均值全部高于 4.30 分（最低 {min(imp_scores):.2f} 分），存在明显天花板趋同膨胀而未作隐性衍生重要度或均值中心化校准。",
            f"重要度均值={min(imp_scores):.2f}",
        )
    return None


# Wave 39: 3 Psychometric Convergent/Discriminant Validity (AVE/CR/Fornell-Larcker/HTMT),
# Spatial Spillover without Moran's I, and Unrealistic Zero-Cost ROI Red-Team Interceptors
PSYCHOMETRIC_SPATIAL_RULE_CODES: tuple[str, ...] = (
    "sem_missing_ave_or_fornell_larcker",
    "spatial_spillover_without_moran_test",
    "unrealistic_zero_cost_roi_claim",
)

PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "sem_missing_ave_or_fornell_larcker": "semMissingAveOrDiscriminant",
    "spatial_spillover_without_moran_test": "spatialClaimWithoutMoran",
    "unrealistic_zero_cost_roi_claim": "unrealisticZeroCostRoi",
}

PSYCHOMETRIC_SPATIAL_RULES: dict[str, dict[str, str]] = {
    "sem_missing_ave_or_fornell_larcker": {
        "id": "sem_missing_ave_or_fornell_larcker",
        "benchmarkId": "semMissingAveOrDiscriminant",
        "category": "statistics",
        "severity": "error",
        "title": "潜变量测量与结构方程漏报聚合效度或区分效度失效强行建模",
        "remediation": "构建多潜变量验证性因子分析或结构方程模型时须完整报告组合信度 CR（建议不低于 0.70）与平均方差萃取量 AVE（建议不低于 0.50），并核验 Fornell-Larcker 准则（AVE 平方根大于潜变量间相关系数绝对值）或异质单质比率 HTMT（低于 0.85 至 0.90）；效度不达标时须先删减低载荷题项或合并高度共线构念。",
    },
    "spatial_spillover_without_moran_test": {
        "id": "spatial_spillover_without_moran_test",
        "benchmarkId": "spatialClaimWithoutMoran",
        "category": "statistics",
        "severity": "error",
        "title": "宣称空间溢出或区域空间集聚却缺失莫兰空间自相关检验",
        "remediation": "宣称存在空间溢出效应、空间自相关或区域空间集聚格局前，须先明确定义空间权重矩阵并汇报全局 Moran's I、Geary's C 或局部 LISA 空间统计检验及显著性水平；未采集地理邻接结构或空间检验不显著时不得断言空间溢出。",
    },
    "unrealistic_zero_cost_roi_claim": {
        "id": "unrealistic_zero_cost_roi_claim",
        "benchmarkId": "unrealisticZeroCostRoi",
        "category": "statistics",
        "severity": "error",
        "title": "对策建议宣称零成本高额回报或百分百满意翻倍等失真收益承诺",
        "remediation": "对策建议应基于实证效应量审慎设定区间化预期指标、边际预算约束与超限止损红线，严禁拍脑袋承诺零成本投入实现百分百满意度、转化率百分百或业绩无条件翻倍等违背商业常识的失真回报。",
    },
}

_SEM_VALIDITY_TOPIC_RE = re.compile(
    r"(?:结构方程|验证性因子|(?<![A-Za-z])(?:CFA|SEM|AVE|HTMT)(?![A-Za-z])|"
    r"Fornell[\-—–_\s]*Larcker|聚合效度|聚敛效度|收敛效度|区分效度|判别效度|组合信度|复合信度)",
    re.IGNORECASE,
)
_SEM_VALIDITY_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|切勿|避免|防止)[^。；\n]{0,32}(?:漏报|省略|缺失|跳过|强行建模|区分效度失效|效度不达标)"
)
_SEM_VALIDITY_REMEDIATION_RE = re.compile(
    r"(?:剔除(?:低载荷|交叉载荷|不达标|异常)?题项后|删题(?:净化|修正|重估)?后|删减低载荷题项后|"
    r"合并(?:共线|高度相关|重叠|同质)?(?:潜变量|构念|因子|维度)|故予(?:剔除|舍弃|删除|合并)|"
    r"不予纳入(?:结构|路径)?模型|重构测量模型后)",
    re.IGNORECASE,
)
_SEM_MISSING_VALIDITY_ADMISSION_RE = re.compile(
    r"(?:未(?:报告|汇报|计算|检验|核验|测算|做|开展)|省略|跳过|缺失|漏报|忽略)[^。；\n]{0,20}"
    r"(?:聚合效度|聚敛效度|收敛效度|区分效度|判别效度|平均方差萃取|(?<![A-Za-z])AVE(?![A-Za-z])|"
    r"组合信度|Fornell[\-—–_\s]*Larcker|(?<![A-Za-z])HTMT(?![A-Za-z]))",
    re.IGNORECASE,
)
_SEM_MULTI_LATENT_MODELING_RE = re.compile(
    r"(?:(?:构建|建立|拟合|采用|开展|运行)[^。；\n]{0,28}"
    r"(?:多潜变量|多构念|多维潜变量|[2-9二三四五六七八九]\s*(?:个|项|大|维)?(?:潜变量|潜在构念|潜因子)|[2-9二三四五六七八九]\s*因子)"
    r"[^。；\n]{0,24}(?:验证性因子|结构方程|(?<![A-Za-z])CFA(?![A-Za-z])|(?<![A-Za-z])SEM(?![A-Za-z])|测量模型))"
    r"|(?:(?:多潜变量|多构念|多维潜变量|[2-9二三四五六七八九]\s*(?:个|项|大|维)?(?:潜变量|潜在构念|潜因子))[^。；\n]{0,24}"
    r"(?:构建|建立|拟合|开展|估计)[^。；\n]{0,18}(?:验证性因子|结构方程|(?<![A-Za-z])CFA(?![A-Za-z])|(?<![A-Za-z])SEM(?![A-Za-z])|测量模型))"
    r"|(?:(?:多潜变量|多构念|多维潜变量|[2-9二三四五六七八九]\s*因子)(?:验证性因子|结构方程|(?<![A-Za-z])CFA(?![A-Za-z])|(?<![A-Za-z])SEM(?![A-Za-z]))(?:模型|分析|路径))",
    re.IGNORECASE,
)
_SEM_AVE_CR_POSITIVE_RE = re.compile(
    r"(?:(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取|聚合效度|聚敛效度|收敛效度|组合信度|复合信度|"
    r"Fornell[\-—–_\s]*Larcker|(?<![A-Za-z])HTMT(?![A-Za-z]))",
    re.IGNORECASE,
)
_SEM_AVE_VALUE_RE = re.compile(
    r"(?:平均方差萃取(?:量|值)?|(?:聚敛|聚合|收敛)效度\s*(?:\$\s*\\mathrm\{)?AVE\}?\$?|(?<![A-Za-z])AVE(?![A-Za-z])\}?\$?)"
    r"\s*(?:[=:：≈]|为|仅|仅为|低至|分别(?:为)?)\s*(0\.\d+(?:\s*[/、]\s*0\.\d+)*)",
    re.IGNORECASE,
)
_SEM_CR_VALUE_RE = re.compile(
    r"(?:组合信度|复合信度|建构信度)(?:\s*(?:\$\s*\\mathrm\{)?CR\}?\$?)?"
    r"\s*(?:[=:：≈]|为|仅|仅为|低至|分别(?:为)?)\s*(0\.\d+(?:\s*[/、]\s*0\.\d+)*)",
    re.IGNORECASE,
)
_SEM_HTMT_VALUE_RE = re.compile(
    r"(?:异质[\-—–_\s]*单质比率\s*)?(?<![A-Za-z])HTMT(?![A-Za-z])\}?\$?"
    r"\s*(?:最大值|峰值)?\s*(?:[=:：≈]|高达|达|达到|为|升至|超|超过)\s*([01]\.\d+)",
    re.IGNORECASE,
)
_SEM_FORNELL_VIOLATED_RE = re.compile(
    r"(?:AVE\s*平方根|√\s*AVE|\\sqrt\{(?:\\text\{|\\mathrm\{)?AVE\}?\}|sqrt\s*\(\s*AVE\s*\))"
    r"[^，。；\n]{0,26}(?:小于|低于|<|不及)[^，。；\n]{0,26}(?:潜变量|构念|因子|维度)?(?:间|之间)?(?:最大)?相关系数"
    r"|(?:潜变量|构念|因子|维度)(?:间|之间)?(?:最大)?相关系数[^，。；\n]{0,26}(?:大于|高于|超过|>)"
    r"[^，。；\n]{0,26}(?:AVE\s*平方根|√\s*AVE|\\sqrt\{(?:\\text\{|\\mathrm\{)?AVE\}?\}|sqrt\s*\(\s*AVE\s*\))"
    r"|(?:Fornell[\-—–_\s]*Larcker|区分效度|判别效度)(?:检验|准则|核验)?[^，。；\n]{0,16}(?:未通过|不成立|失效|不满足|未达标)",
    re.IGNORECASE,
)

_SPATIAL_CLAIM_RE = re.compile(
    r"(?:空间溢出(?:效应|作用|机制|特征)?|空间自相关(?:性|效应|特征|格局)?|"
    r"空间依赖(?:性|效应)|空间滞后(?:效应|模型|项|回归)|空间误差(?:模型|回归)|空间杜宾(?:模型|回归)|"
    r"(?:显著的?|强烈的?|跨区域|省域|市域|县域|街镇|城区|邻近(?:区域|社区|街道|区县))(?:正向|负向)?空间(?:集聚|聚集|传染|扩散|辐射)(?:效应|特征|格局|态势))",
    re.IGNORECASE,
)
_SPATIAL_NEG_OR_OUTLOOK_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|不宜|切勿|避免|未发现|不存在|无显著|不构成|不作|不做|无法检验|未采集(?:地理|经纬度)|缺乏(?:地理|空间)坐标)"
    r"[^。；\n]{0,38}(?:空间溢出|空间自相关|空间集聚|空间聚集|空间滞后|空间杜宾|空间计量|Moran|莫兰)"
    r"|(?:未来(?:研究)?|后续(?:研究|阶段|追踪)?|研究展望|展望部分|有待后续|研究局限)[^。；\n]{0,42}"
    r"(?:空间溢出|空间自相关|空间集聚|空间聚集|空间滞后|空间杜宾|空间计量|Moran|莫兰)",
    re.IGNORECASE,
)
_SPATIAL_MISSING_MORAN_ADMISSION_RE = re.compile(
    r"(?:未(?:做|进行|开展|计算|报告|执行|构建)|省略|跳过|缺失|缺少|缺乏)[^。；\n]{0,22}"
    r"(?:全局\s*|局部\s*)?(?:Moran'?s?\s*I|莫兰(?:指数|检验)|Geary'?s?\s*C|吉尔里|(?<![A-Za-z])LISA(?![A-Za-z])|空间自相关检验|空间权重矩阵)",
    re.IGNORECASE,
)
_SPATIAL_MORAN_POSITIVE_RE = re.compile(
    r"(?:Moran'?s?\s*I|莫兰(?:指数|散点|检验)|全局莫兰|局部莫兰|(?<![A-Za-z])LISA(?![A-Za-z])|"
    r"Geary'?s?\s*C|吉尔里\s*C?|Getis[\-—–_\s]*Ord|空间权重矩阵|反距离权重|邻接权重矩阵|\bLM[\-_\s]*(?:lag|error)\b)",
    re.IGNORECASE,
)
_SPATIAL_MORAN_NONSIG_RE = re.compile(
    r"(?:Moran'?s?\s*I|莫兰指数)[^。；\n]{0,36}"
    r"(?:\bp\s*(?:[=:：≈]\s*0\.(?:0[6-9]|[1-9]\d*)|>\s*0\.05|>\s*0\.10)|不显著|未通过显著性)",
    re.IGNORECASE,
)
_SPATIAL_POSITIVE_ASSERTION_RE = re.compile(
    r"(?:存在|呈现|具有|证实|表明)(?:显著的?|强烈的?)?(?:正向|负向)?(?:空间溢出|空间集聚|空间聚集|空间自相关)"
)

_UNREALISTIC_ROI_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|警惕|摒弃|防范|不可能|并非|绝非|不作|不做)[^。；\n]{0,36}"
    r"(?:零成本|零预算|零投入|零经费|100\s*[%％]|百分之百|翻倍|翻番|暴涨|拍脑袋)"
)
_ZERO_COST_MIRACLE_RE = re.compile(
    r"(?:零成本|零预算|零投入|零经费|0\s*成本|0\s*预算|无需(?:任何|额外)?(?:资金|成本|预算|经费|投入)|不花一分钱|不增加任何(?:预算|成本))"
    r"[^。；\n]{0,36}(?:即可|便能|就能|直接|迅速|立竿见影)?(?:实现|达成|确保|保证|带来|拉动|撬动|驱动|促使)?"
    r"[^。；\n]{0,24}(?:100\s*[%％]|百分之百|(?:业绩|营收|销售额|销量|利润|客流|订单量?|复购率?|转化率?|留存率?|满意度)(?:直接)?(?:翻倍|翻番|翻两番|暴涨|激增|倍增|提升\s*[1-9]\d{2,}\s*[%％]|增长\s*[1-9]\d{2,}\s*[%％])|零差评|零投诉|零流失)"
    r"|(?:实现|达成|确保|保证)[^。；\n]{0,24}(?:100\s*[%％]\s*(?:满意|转化|复购|留存)|(?:业绩|营收|销量|利润|客流|复购率?|转化率?)(?:翻倍|翻番|暴涨))"
    r"[^。；\n]{0,24}(?:零成本|零预算|零投入|无需(?:任何)?(?:成本|预算|投入))",
    re.IGNORECASE,
)
_IMPOSSIBLE_ACTION_GUARANTEE_RE = re.compile(
    r"(?:确保|保证|承诺|实现|达到|达成)[^，。；\n]{0,14}(?:100\s*[%％]|百分之百)"
    r"\s*(?:的)?\s*(?:老年|银龄|青年|社区|门店|平台|全体)?(?:顾客|用户|受访者|消费者|客户|群众|居民|长者)?(?:总体|综合|服务|首单|支付)?(?:满意度|满意率|复购率|转化率|留存率|零差评|零投诉)"
    r"|(?:投入产出比|回报率|(?<![A-Za-z])ROI(?![A-Za-z]))\s*(?:高达|达到|超过|超|[=:：>＞≥])\s*(?:[5-9]\d|\d{3,})\s*(?:倍|[:：]\s*1\b)"
    r"|(?:投入产出比|(?<![A-Za-z])ROI(?![A-Za-z]))\s*(?:高达|达到|超过|超|[=:：>＞≥])\s*[1-9]\d{3,}\s*[%％]",
    re.IGNORECASE,
)


def _detect_sem_validity_pitfall(
    section_text: str,
    full_body_text: str,
    has_validity_table: bool = False,
) -> tuple[str, str] | None:
    if not _SEM_VALIDITY_TOPIC_RE.search(section_text):
        return None
    cleaned = _SEM_VALIDITY_NEG_GUARD_RE.sub(" ", section_text)
    if not _SEM_VALIDITY_TOPIC_RE.search(cleaned):
        return None

    m_miss = _SEM_MISSING_VALIDITY_ADMISSION_RE.search(cleaned)
    if m_miss:
        return (
            f"潜变量建模“{m_miss.group(0)}”，缺失测量模型聚敛与区分效度核验即直接解读结构路径，请补充 CR、AVE 与 Fornell-Larcker 或 HTMT 检验。",
            m_miss.group(0),
        )

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _SEM_VALIDITY_REMEDIATION_RE.search(s):
            continue
        for m_ave in _SEM_AVE_VALUE_RE.finditer(s):
            nums = [float(x) for x in re.findall(r"0\.\d+", m_ave.group(1))]
            low_aves = [v for v in nums if 0.0 < v < 0.50]
            if low_aves:
                return (
                    f"潜变量测量模型报告 {m_ave.group(0)}（存在 AVE={min(low_aves):.2f} 低于 0.50 聚合效度门槛），未做低载荷删题净化即强行推进路径建模。",
                    m_ave.group(0),
                )
        if re.search(r"结构方程|验证性因子|(?<![A-Za-z])(?:CFA|SEM|AVE)(?![A-Za-z])|潜变量", s, re.IGNORECASE):
            for m_cr in _SEM_CR_VALUE_RE.finditer(s):
                cr_nums = [float(x) for x in re.findall(r"0\.\d+", m_cr.group(1))]
                low_crs = [v for v in cr_nums if 0.0 < v < 0.70]
                if low_crs:
                    return (
                        f"潜变量测量模型报告 {m_cr.group(0)}（组合信度低于 0.70 门槛），内部一致性不足却未修正题项即进入路径估计。",
                        m_cr.group(0),
                    )
        for m_htmt in _SEM_HTMT_VALUE_RE.finditer(s):
            htmt_v = float(m_htmt.group(1))
            if htmt_v >= 0.90:
                return (
                    f"潜变量区分效度核验出现 {m_htmt.group(0)}（达到或超过 0.90 严重共线红线），表明构念高度重叠却未合并构念即强行建模。",
                    m_htmt.group(0),
                )
        m_fl = _SEM_FORNELL_VIOLATED_RE.search(s)
        if m_fl:
            return (
                f"潜变量测量出现“{m_fl.group(0)}”，违反 Fornell-Larcker 区分效度准则，请合并重叠构念或剔除跨载荷题项后再估计结构方程。",
                m_fl.group(0),
            )

    if _SEM_MULTI_LATENT_MODELING_RE.search(cleaned):
        full_cleaned = _SEM_MISSING_VALIDITY_ADMISSION_RE.sub(" ", _SEM_VALIDITY_NEG_GUARD_RE.sub(" ", full_body_text))
        if (
            not _SEM_AVE_CR_POSITIVE_RE.search(cleaned)
            and not _SEM_AVE_CR_POSITIVE_RE.search(full_cleaned)
            and not has_validity_table
        ):
            m_mc = _SEM_MULTI_LATENT_MODELING_RE.search(cleaned)
            exc = m_mc.group(0)[:48] if m_mc else "多潜变量结构方程"
            return (
                f"构建多潜变量验证性因子或结构方程模型（“{exc}”），但全文漏报聚合效度 AVE、组合信度 CR 及区分效度核验指标。",
                exc,
            )
    return None


def _detect_spatial_moran_pitfall(
    section_text: str,
    full_body_text: str,
    has_spatial_table: bool = False,
) -> tuple[str, str] | None:
    if not _SPATIAL_CLAIM_RE.search(section_text):
        return None
    cleaned = _SPATIAL_NEG_OR_OUTLOOK_RE.sub(" ", section_text)
    m_claim = _SPATIAL_CLAIM_RE.search(cleaned)
    if not m_claim:
        return None

    m_miss = _SPATIAL_MISSING_MORAN_ADMISSION_RE.search(cleaned)
    if m_miss:
        return (
            f"声称“{m_claim.group(0)}”但“{m_miss.group(0)}”，缺失空间权重矩阵与莫兰自相关检验支撑，不得直接断言空间溢出或集聚效应。",
            m_miss.group(0),
        )

    m_nonsig = _SPATIAL_MORAN_NONSIG_RE.search(cleaned)
    if m_nonsig and _SPATIAL_POSITIVE_ASSERTION_RE.search(cleaned):
        return (
            f"汇报“{m_nonsig.group(0)}”（全局空间自相关未达显著水平），却仍断言存在显著空间集聚或空间溢出效应。",
            m_nonsig.group(0),
        )

    full_cleaned = _SPATIAL_MISSING_MORAN_ADMISSION_RE.sub(" ", _SPATIAL_NEG_OR_OUTLOOK_RE.sub(" ", full_body_text))
    if (
        not _SPATIAL_MORAN_POSITIVE_RE.search(cleaned)
        and not _SPATIAL_MORAN_POSITIVE_RE.search(full_cleaned)
        and not has_spatial_table
    ):
        return (
            f"断言存在“{m_claim.group(0)}”，但全文未执行全局 Moran's I、Geary's C 或局部 LISA 空间自相关检验。",
            m_claim.group(0),
        )
    return None


def _detect_unrealistic_roi_pitfall(section_text: str) -> tuple[str, str] | None:
    cleaned = _UNREALISTIC_ROI_NEG_GUARD_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    m_zc = _ZERO_COST_MIRACLE_RE.search(cleaned)
    if m_zc:
        return (
            f"出现“{m_zc.group(0)}”的零成本高额收益拍脑袋承诺，违背边际资源约束常识，请结合实证效应量改写为区间化预期指标并增设预算与止损红线。",
            m_zc.group(0),
        )

    m_imp = _IMPOSSIBLE_ACTION_GUARANTEE_RE.search(cleaned)
    if m_imp:
        return (
            f"出现“{m_imp.group(0)}”的失真绝对化收益承诺，抽样调查对策须保留置信区间弹性与试行止损阈值，不得承诺百分百满意转化或畸高投资回报倍数。",
            m_imp.group(0),
        )
    return None


# Wave 40: 3 Robustness Sensitivity / Omitted-Variable Spin, Subgroup Cherry-Picking p-Hacking,
# and Overstuffed Roadshow Slide Wall-of-Text / Missing Anchor Red-Team Interceptors (19 Total Rules)
ROBUSTNESS_REHEARSAL_RULE_CODES: tuple[str, ...] = (
    "unverified_robustness_claim",
    "cherry_picked_subgroup_p_hacking",
    "overstuffed_roadshow_slide_wall_of_text",
)

ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "unverified_robustness_claim": "robustness_sensitivity_check_reported",
    "cherry_picked_subgroup_p_hacking": "subgroup_interaction_no_cherry_picking",
    "overstuffed_roadshow_slide_wall_of_text": "defense_rehearsal_pacing_anchored",
}
ROBUSTNESS_AND_REHEARSAL_BENCHMARK_PARITY_MAP = ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP

ROBUSTNESS_REHEARSAL_RULES: dict[str, dict[str, str]] = {
    "unverified_robustness_claim": {
        "id": "unverified_robustness_claim",
        "benchmarkId": "robustness_sensitivity_check_reported",
        "category": "statistics",
        "severity": "error",
        "title": "空口宣称核心结论高度稳健或免疫遗漏变量却未报告任何敏感性或缩尾核验",
        "remediation": "宣称核心实证结论高度稳健或不受遗漏变量与极端值干扰时，须配套报告双侧缩尾（Winsorize）、净子样本复核、替代度量规格或 Oster 未观测混淆选择比阈值（要求 |δ*| 不低于 1.00）等实质稳健性证据。",
    },
    "cherry_picked_subgroup_p_hacking": {
        "id": "cherry_picked_subgroup_p_hacking",
        "benchmarkId": "subgroup_interaction_no_cherry_picking",
        "category": "statistics",
        "severity": "error",
        "title": "异质性分析仅挑选单一显著子群报喜而缺失全子群对照或组间交互检验",
        "remediation": "开展分组异质性分析时须完整并列汇报全部互补子群样本量与效应估计，并通过组间交互项检验（p_interaction）、似无相关检验或 Chow 检验确认斜率差异显著，严禁隐去不显著子群选择性报喜。",
    },
    "overstuffed_roadshow_slide_wall_of_text": {
        "id": "overstuffed_roadshow_slide_wall_of_text",
        "benchmarkId": "defense_rehearsal_pacing_anchored",
        "category": "formatting",
        "severity": "error",
        "title": "路演幻灯片单页堆砌超长文字墙语速超限或缺失实证量化锚点",
        "remediation": "总决赛 10 分钟（600 秒）路演幻灯片单页可见净字数应控制在 280 字以内并采用短句要点排布，单页讲稿语速不超过 260 字每分钟，且非封面内容页须标明样本量、效应量或关键百分比等量化证据锚点。",
    },
}

_ROBUSTNESS_NEG_OR_LIMITATION_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|不能断言|并未排除|尚不能排除|难以完全排除|仍可能受|受限于横截面未能排除)"
    r"[^。；\n]{0,38}(?:高度稳健|遗漏变量|未观测混淆|极端值|稳健性检验|Oster)",
    re.IGNORECASE,
)
_ROBUSTNESS_STRONG_CLAIM_RE = re.compile(
    r"(?:核心|实证|回归|估计|研究|模型|基准)(?:结论|结果|系数|效应)[^，。；\n]{0,18}"
    r"(?:高度稳健|极其稳健|非常稳健|完全稳健|具有强稳健性|经受了?(?:严格)?稳健性(?:检验|考验))"
    r"|(?:不受|完全不受|免受|彻底排除|完全排除)[^，。；\n]{0,16}"
    r"(?:未观测混淆|遗漏变量(?:偏误)?|极端值|离群值|异常值|样本选择偏误|模型设定(?:偏误)?)(?:的)?(?:干扰|影响|冲击)"
    r"|(?:经|通过)(?:稳健性|敏感性)(?:检验|核验|测试)[^。；\n]{0,28}"
    r"(?:结论|结果|系数|方向)(?:依然|保持|仍然|均)?(?:高度|十分|非常|完全)?(?:稳健|成立|显著|不变|一致)",
    re.IGNORECASE,
)
_ROBUSTNESS_MISSING_ADMISSION_RE = re.compile(
    r"(?:未(?:做|进行|开展|报告|执行)|省略|跳过|缺失|缺少)[^。；\n]{0,20}(?:任何)?"
    r"(?:稳健性(?:检验|核验)|敏感性(?:检验|分析)|缩尾(?:处理)?|(?<![A-Za-z])Oster(?![A-Za-z])|子样本稳健)",
    re.IGNORECASE,
)
_ROBUSTNESS_EVIDENCE_POSITIVE_RE = re.compile(
    r"(?:缩尾|Winsor(?:ize|izing|ization)?|截尾|剔除极端(?:值|样本|作答耗时|离群)|高注意力净样本|高信度子样本|"
    r"子样本(?:稳健|替换|复核|对照)|(?<![A-Za-z])Oster(?![A-Za-z])|δ\s*\*|delta\s*\*|R_?\{?max\}?|"
    r"未观测混淆(?:边界|选择比|阈值)|Rosenbaum|替代(?:被解释变量|解释变量|核心变量|度量|模型|规格)|"
    r"更换(?:计量模型|估计方法|被解释变量|解释变量)|分位数(?:中位)?(?:稳健|回归)|中位数回归|安慰剂检验|多规格稳健)",
    re.IGNORECASE,
)
_OSTER_LOW_DELTA_RE = re.compile(
    r"(?:Oster[^。；\n]{0,28}?(?:\|?\s*(?:δ|delta)\s*\*?\s*\|?)\s*(?:[=:：≈]|为|仅|仅为|低至)\s*(0\.\d+))"
    r"|(?:\|?\s*(?:δ|delta)\s*\*\s*\|?\s*(?:[=:：≈]|为|仅|仅为|低至)\s*(0\.\d+))",
    re.IGNORECASE,
)
_OSTER_FRAGILITY_ACK_RE = re.compile(
    r"(?:未达\s*1|低于\s*1(?:\.0+)?\s*(?:安全线|门槛|阈值)?[^。；\n]{0,18}(?:审慎|谨慎|脆弱|不足以|仍需警惕|不能排除))"
    r"|(?:对未观测混淆较为敏感|未能通过\s*Oster\s*稳健)",
    re.IGNORECASE,
)

_SUBGROUP_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范)[^。；\n]{0,38}"
    r"(?:挑(?:选)?显著子群|单一子群报喜|选择性汇报|隐瞒不显著|p[\-_\s]*hacking)",
    re.IGNORECASE,
)
_SUBGROUP_CHERRY_PICK_RE = re.compile(
    r"(?:异质性(?:分析|检验|回归)|分组回归|分样本回归|子样本异质性)[^。；\n]{0,38}"
    r"(?:仅(?:汇报|报告|展示|保留|呈现|选取|挑选|列出)|只(?:汇报|报告|展示|保留|挑选|列出))"
    r"[^。；\n]{0,26}(?:显著(?:的)?[\u4e00-\u9fa5A-Za-z0-9\-–—]{0,14}(?:子群|子样本|分组|群体)|单一[\u4e00-\u9fa5A-Za-z0-9]{0,10}(?:子群|子样本|分组|群体)|其中一(?:组|个子群))"
    r"|(?:剔除|略去|隐去|隐藏|省略|不予?(?:汇报|报告|展示)|未(?:汇报|报告|展示)|舍弃)[^。；\n]{0,24}"
    r"(?:(?:其余|其他|互补|对照|另一)?(?:不显著|未达显著|p\s*[>＞≥]\s*0\.05)(?:的)?[\u4e00-\u9fa5]{0,8}(?:子群|子样本|分组|群体)|(?:互补|其余|对照|另一)(?:子群|子样本|分组|群体))"
    r"|(?:异质性(?:分析|检验|回归)|分组(?:回归|比较)|分样本(?:回归|比较))[^。；\n]{0,34}"
    r"(?:未(?:做|进行|开展|报告|检验)|缺失|省略|跳过)[^。；\n]{0,22}"
    r"(?:全子群对照|互补子群|组间(?:系数)?差异检验|交互项(?:检验)?|Chow\s*检验|似无相关|费舍尔组合检验|p_?\{?interaction\}?)"
    r"|(?:(?:反复(?:切分|尝试|筛选|穷举)|交互穷举|遍历切分)(?:子样本|子群|分组)[^。；\n]{0,24}(?:直至|直到|挑出)[^。；\n]{0,16}(?:显著|p\s*<\s*0\.05))"
    r"|(?:仅凭单一(?:显著)?[\u4e00-\u9fa5]{0,8}(?:子群|子样本)[^。；\n]{0,22}(?:断言|宣称|外推|证明)[^。；\n]{0,18}(?:异质性|全群|总体))",
    re.IGNORECASE,
)
_SUBGROUP_ISOLATED_SLICE_RE = re.compile(
    r"异质性(?:分析|检验|回归)[^。；\n]{0,24}(?:单独|孤立|仅)(?:抽取|选取|考察|针对)[^，。；\n]{0,22}"
    r"(?:单一)?(?:子样本|子群|群体)[^。；\n]{0,24}(?:开展回归|进行估计|拟合模型)"
)
_SUBGROUP_COMPARISON_OR_INTERACTION_RE = re.compile(
    r"(?:全子群|互补子群|其余(?:子群|组别)|另一(?:子群|组)|组间(?:系数)?差异|组间交互|交互项(?:检验)?|"
    r"Chow\s*检验|似无相关|费舍尔组合|Kruskal|方差分析|p_?\{?interaction\}?)",
    re.IGNORECASE,
)
_SUBGROUP_NONSIG_INTERACTION_RE = re.compile(
    r"(?:组间交互项|交互项检验|组间(?:系数)?差异(?:检验)?|Chow\s*检验|p_?\{?interaction\}?)"
    r"[^。；\n]{0,32}(?:\bp(?:_?\{?interaction\}?)?\s*(?:[=:：≈]\s*0\.(?:0[6-9]|[1-9]\d*)|>\s*0\.05|≥\s*0\.05)|不显著|未通过显著性)",
    re.IGNORECASE,
)
_SUBGROUP_POSITIVE_HETEROGENEITY_SPIN_RE = re.compile(
    r"(?:(?<!不)存在|呈现|具有|证实|表明)(?:显著的?|强烈的?|明显的?)(?:组间|群体间)?(?:结构性)?(?:异质性|斜率差异|效应分化)"
)

_SLIDE_PROSE_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|避免|杜绝|切勿|防止)[^。；\n]{0,36}(?:文字墙|超长文字|语速超限|缺失量化锚点)"
)
_SLIDE_PROSE_VIOLATION_RE = re.compile(
    r"(?:路演幻灯片|答辩\s*PPT|路演单页|陈述讲稿)[^。；\n]{0,30}"
    r"(?:单页(?:正文|文字)?(?:堆砌|塞入|高达|超过|达)\s*(?:2[89]\d|[3-9]\d{2}|\d{4,})\s*字|"
    r"直接将(?:大段|整段)?(?:报告)?正文(?:整段|原样)?粘贴|"
    r"语速(?:高达|达到|超过|飙升至)\s*(?:2[6-9][1-9]|2[7-9]\d|[3-9]\d{2})\s*字\s*[/每]\s*分钟|"
    r"(?:完全)?(?:缺失|缺乏|不含|没有任何)量化(?:证据|数据)?锚点)",
    re.IGNORECASE,
)


def _detect_unverified_robustness_pitfall(
    section_text: str,
    full_body_text: str,
    has_robustness_table: bool = False,
) -> tuple[str, str] | None:
    cleaned = _ROBUSTNESS_NEG_OR_LIMITATION_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _OSTER_FRAGILITY_ACK_RE.search(s):
            continue
        m_low_d = _OSTER_LOW_DELTA_RE.search(s)
        if m_low_d:
            d_val = float(m_low_d.group(1) or m_low_d.group(2))
            if 0.0 <= d_val < 1.0 and re.search(r"稳健|不受(?:未观测混淆|遗漏变量)|排除(?:了)?遗漏变量|通过(?:了)?\s*Oster", cleaned, re.IGNORECASE):
                return (
                    f"汇报“{m_low_d.group(0)}”（Oster 选择比阈值低于 1.00 安全线），表明轻微未观测混淆即可击穿系数，却仍强称结论稳健或不受遗漏变量影响。",
                    m_low_d.group(0),
                )

    m_miss = _ROBUSTNESS_MISSING_ADMISSION_RE.search(cleaned)
    m_claim = _ROBUSTNESS_STRONG_CLAIM_RE.search(cleaned)
    if m_miss and (m_claim or re.search(r"稳健", cleaned)):
        return (
            f"宣称结论稳健但“{m_miss.group(0)}”，缺失缩尾、子样本或未观测混淆边界实测支撑。",
            m_miss.group(0),
        )

    if m_claim:
        probe_local = _ROBUSTNESS_MISSING_ADMISSION_RE.sub(" ", cleaned)
        probe_full = _ROBUSTNESS_MISSING_ADMISSION_RE.sub(" ", _ROBUSTNESS_NEG_OR_LIMITATION_RE.sub(" ", full_body_text))
        if (
            not _ROBUSTNESS_EVIDENCE_POSITIVE_RE.search(probe_local)
            and not _ROBUSTNESS_EVIDENCE_POSITIVE_RE.search(probe_full)
            and not has_robustness_table
        ):
            return (
                f"断言“{m_claim.group(0)}”，但全文未报告任何双侧缩尾（Winsorize）、净子样本复核、替代规格或 Oster δ 边界检验。",
                m_claim.group(0),
            )
    return None


def _detect_subgroup_cherry_picking_pitfall(section_text: str) -> tuple[str, str] | None:
    cleaned = _SUBGROUP_NEG_GUARD_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    m_cp = _SUBGROUP_CHERRY_PICK_RE.search(cleaned)
    if m_cp:
        return (
            f"异质性分析出现“{m_cp.group(0)}”的选择性报喜问题，须完整列示互补子群结果并补充组间交互项显著性检验。",
            m_cp.group(0),
        )

    m_iso = _SUBGROUP_ISOLATED_SLICE_RE.search(cleaned)
    if m_iso and not _SUBGROUP_COMPARISON_OR_INTERACTION_RE.search(cleaned):
        return (
            f"“{m_iso.group(0)}”，仅孤立回归单一子群而缺失互补子群对照及组间系数交互检验。",
            m_iso.group(0),
        )

    m_ns_int = _SUBGROUP_NONSIG_INTERACTION_RE.search(cleaned)
    if m_ns_int and _SUBGROUP_POSITIVE_HETEROGENEITY_SPIN_RE.search(cleaned):
        return (
            f"汇报“{m_ns_int.group(0)}”（组间交互差异未达统计显著），却仍强称存在显著群体间结构性异质性。",
            m_ns_int.group(0),
        )
    return None


def _detect_slide_prose_pitfall(section_text: str) -> tuple[str, str] | None:
    cleaned = _SLIDE_PROSE_NEG_GUARD_RE.sub(" ", section_text)
    m_sl = _SLIDE_PROSE_VIOLATION_RE.search(cleaned)
    if m_sl:
        return (
            f"路演陈述编排出现“{m_sl.group(0)}”，违背总决赛 10 分钟精炼配速与数据锚点规范。",
            m_sl.group(0),
        )
    return None


# Wave 41: 3 Unweighted Demographic Skew Generalization (Raking/Kish n_eff),
# Propensity Common-Support / Untrimmed IPW / SMD > 0.10 Spin (PSM/IPW/AIPW),
# and Unreviewed Automated Data/Conclusion or Blind-Veto Leak Red-Team Interceptors (22 Total Rules)
RAKING_AIPW_COMPLIANCE_RULE_CODES: tuple[str, ...] = (
    "unweighted_demographic_skew_generalization",
    "propensity_common_support_violation",
    "unreviewed_automated_data_or_conclusion_claim",
)

RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "unweighted_demographic_skew_generalization": "post_stratification_or_skew_bounded",
    "propensity_common_support_violation": "propensity_overlap_balance_verified",
    "unreviewed_automated_data_or_conclusion_claim": "ai_and_blind_compliance_ledger_ready",
}
WAVE41_BENCHMARK_PARITY_MAP = RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP

RAKING_AIPW_COMPLIANCE_RULES: dict[str, dict[str, str]] = {
    "unweighted_demographic_skew_generalization": {
        "id": "unweighted_demographic_skew_generalization",
        "benchmarkId": "post_stratification_or_skew_bounded",
        "category": "statistics",
        "severity": "error",
        "title": "样本人口结构偏斜未经事后分层加权校准即直接外推总体市场规模",
        "remediation": "当样本年龄、性别、学历等人口结构偏斜或属便利抽样时，须按普查基准执行 Raking 迭代比例拟合事后分层加权并汇报 Kish 有效样本量 n_eff 与加权设计效应 Deff_w（建议不超过 3.5），或严格限定为样本内条件关联而不外推全市全国总体市场总额。",
    },
    "propensity_common_support_violation": {
        "id": "propensity_common_support_violation",
        "benchmarkId": "propensity_overlap_balance_verified",
        "category": "statistics",
        "severity": "error",
        "title": "倾向得分或双重稳健加权违背共同支撑域或配平超限仍强称完全均衡",
        "remediation": "开展倾向得分匹配、逆概率加权或双重稳健 AIPW 估计时，须核查共同支撑域重叠度并对极端倾向得分（如 0.05 至 0.95 区间外）或极端权重执行截断修剪，确保配平后全部协变量标准化均值差绝对值不超过 0.10，并辅以 VanderWeele E-value 评估未观测混杂耐受度。",
    },
    "unreviewed_automated_data_or_conclusion_claim": {
        "id": "unreviewed_automated_data_or_conclusion_claim",
        "benchmarkId": "ai_and_blind_compliance_ledger_ready",
        "category": "compliance",
        "severity": "error",
        "title": "违规使用智能辅助工具合成样本或未经人工复核直接采信自动结论及盲审自曝",
        "remediation": "严禁使用智能辅助工具合成答卷替代实地抽样回收，严禁未经课题组人工逐项复核统计量与自由度直接采信自动生成结论，同时须彻底清零致谢署名、项目批准号与本机路径等双盲一票否决信息并规范披露五阶段人机权责台账。",
    },
}

_SKEW_EXTRAPOLATION_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|不宜|切勿|避免|不直接|未直接|不做|不作|难以|无法)[^。；\n]{0,36}"
    r"(?:直接)?(?:外推|推算|折算|放大|代表)(?:至|为)?[^。；\n]{0,24}(?:全市|全省|全国|全行业|总体|全量)?(?:市场规模|总体规模|消费总额|总需求)?"
    r"|(?:严格限定于|仅代表|仅限于)(?:受访)?(?:抽样框|有效样本|目标样本)[^。；\n]{0,24}(?:不做|不作|不直接)(?:超范围)?(?:总体)?(?:市场规模)?外推",
    re.IGNORECASE,
)
_RAKING_CALIBRATED_POSITIVE_RE = re.compile(
    r"(?:(?<![A-Za-z])Raking(?![A-Za-z])|迭代比例拟合|(?<![A-Za-z])IPF(?![A-Za-z])|"
    r"事后分层(?:加权|校准)|边缘比例(?:迭代)?校准|Kish\s*有效样本量|\bn_?\{?eff\}?\b|\bDeff_?w\b)",
    re.IGNORECASE,
)
_RAKING_MISSING_OR_NEGATED_RE = re.compile(
    r"(?:未(?:经|做|进行|开展|执行|采用)|省略|跳过|缺失|缺乏)[^，。；\n]{0,18}"
    r"(?:(?<![A-Za-z])Raking(?![A-Za-z])|迭代比例拟合|(?<![A-Za-z])IPF(?![A-Za-z])|事后分层(?:加权|校准)?|抽样加权校准)",
    re.IGNORECASE,
)
_DEMOGRAPHIC_SKEW_CUE_RE = re.compile(
    r"(?:样本(?:人口学|年龄|性别|学历|城乡|区域|职业|收入)(?:结构|分布|比例)?[^，。；\n]{0,16}(?:严重|明显|显著|高度)?(?:偏斜|失衡|偏倚|过度集中|代表性不足))"
    r"|(?:(?:女性|男性|大学生|学生群体|青年群体|年轻群体|本科及以上|单一(?:年龄|性别|学历|职业|收入|城乡|区域|层级)(?:层|组|群体)?(?:样本)?)[^，。；\n]{0,16}占比(?:高达|达|达到|超过|超|[>＞≥])\s*(?:75\.\d*[1-9]|7[6-9]|[89]\d)(?:\.\d+)?\s*[%％])"
    r"|(?:(?:较|与|偏离)(?:人口普查|统计年鉴|总体基准|公报基准)[^，。；\n]{0,18}(?:偏差|差距|偏离)(?:高达|达|超过|超|[>＞≥])\s*(?:15\.\d*[1-9]|1[6-9]|[2-9]\d)(?:\.\d+)?\s*(?:[%％]|个百分点))"
    r"|(?:(?:未经?(?:事后分层|Raking|加权)(?:校准)?的?|未加权的?)?(?:线上便利抽样|便利抽样|滚雪球抽样|朋友圈自愿样本|社群转发样本))",
    re.IGNORECASE,
)
_MACRO_MARKET_EXTRAPOLATION_RE = re.compile(
    r"(?:据此|由此|直接|进而|按样本比例|乘以常住人口)?(?:直接)?(?:推算|外推|测算|折算|估算)[^。；\n]{0,28}"
    r"(?:全市|全省|全国|全行业|全市场|全域|总体)[^。；\n]{0,20}(?:市场(?:总)?规模|消费总额|总产值|需求总量|市场容量|总体规模)"
    r"|(?:全市|全省|全国|全行业)(?:潜在)?(?:市场(?:总)?规模|消费总额|总产值)(?:预计)?(?:达|高达|突破|约为|[=:：≈])\s*\d+(?:\.\d+)?\s*(?:亿元|万亿元|百亿元|千万元)",
    re.IGNORECASE,
)
_RAKING_EXTREME_DEFF_OR_LOW_NEFF_RE = re.compile(
    r"(?:Deff_?w\s*(?:[=:：≈]|高达|达|为|升至)\s*(?:3\.5\d*[1-9]\d*|3\.[6-9]\d*|[4-9](?:\.\d+)?|\d{2,}(?:\.\d+)?))"
    r"|(?:(?:Kish\s*有效样本量\s*)?\bn_?\{?eff\}?\s*(?:[=:：≈]|仅|仅为|低至|跌至)\s*(?:[12]?\d(?:\.\d+)?)(?![0-9.]))",
    re.IGNORECASE,
)

_PROPENSITY_TOPIC_RE = re.compile(
    r"(?:倾向得分|倾向值|(?<![A-Za-z])(?:PSM|IPW|AIPW|IPTW)(?![A-Za-z])|逆概率加权|双重稳健)",
    re.IGNORECASE,
)
_PROPENSITY_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|防止)[^。；\n]{0,36}(?:违背共同支撑|未修剪极端权重|强称完全均衡|忽略重叠度)"
)
_PROPENSITY_HONEST_LIMITATION_RE = re.compile(
    r"(?:仍存(?:残余)?不平衡|未通过(?:严格)?平衡性检验|退守(?:稳健)?条件关联|"
    r"共同支撑域受限[^。；\n]{0,20}(?:审慎|仅限于重叠)|个别协变量未完全配平)",
    re.IGNORECASE,
)
_PROPENSITY_TRIMMED_POSITIVE_RE = re.compile(
    r"(?:0\.0[15]\s*[,，\-—–~至到]\s*0\.9[59][^。；\n]{0,18}(?:修剪|截断|剔除|共同支撑)|"
    r"(?:修剪|截断|剔除)[^。；\n]{0,22}(?:共同支撑域外|极端倾向得分|极端(?:逆概率)?权重))",
    re.IGNORECASE,
)
_PROPENSITY_OVERLAP_VIOLATION_RE = re.compile(
    r"(?:共同支撑域(?:严重)?(?:违背|缺失|不足|不满足|失效|几乎无重叠|不重叠))"
    r"|(?:倾向得分(?:分布)?(?:缺乏共同支撑|几乎无重叠|严重分离))"
    r"|(?:共同支撑(?:域)?重叠(?:率|比例|度)\s*(?:[=:：≈]|仅|仅为|低至|不足)\s*(?:[1-5]\d(?:\.\d+)?\s*[%％]|0\.[0-5]\d*))"
    r"|(?:倾向得分(?:存在|出现|含)[^，。；\n]{0,20}(?:<\s*0\.01|>\s*0\.99|0\.00\d+|0\.99\d+)[^。；\n]{0,24}(?:未(?:做|进行|执行)?(?:修剪|截断|剔除)|直接代入|直接加权))"
    r"|(?:(?:逆概率权重|IPW\s*权重|倾向权重)(?:最大值|峰值)?\s*(?:[=:：≈]|高达|达|超过|超)\s*(?:20\.\d*[1-9]|2[1-9]|[3-9]\d|\d{3,})(?:\.\d+)?)"
    r"|(?:极端(?:逆概率|倾向)?权重[^，。；\n]{0,16}(?:未(?:做|进行|执行)?(?:修剪|截断|缩尾)|直接用于加权))"
    r"|(?:(?:未(?:核查|检验|报告|检查)|省略|跳过|缺失)[^。；\n]{0,20}(?:共同支撑域|倾向得分重叠度|加权后\s*\|?SMD\|?|配平后\s*\|?SMD\|?))",
    re.IGNORECASE,
)
_PROPENSITY_POST_SMD_GT_010_RE = re.compile(
    r"(?:(?:匹配后|加权后|配平后)[^，。；\n]{0,22}?(?:\|?\s*SMD\s*\|?(?:_?max)?|标准化均值差(?:绝对值)?)\s*(?:[=:：≈]|为|达|达到|高达|升至)\s*(0\.(?:10\d*[1-9]|1[1-9]\d*|[2-9]\d*)|[1-9](?:\.\d+)?)(?![0-9%％]))"
    r"|(?:(?:匹配后|加权后|配平后)[^，。；\n]{0,22}?标准化(?:均值)?偏差\s*(?:[=:：≈]|为|达|达到|高达)\s*(10\.\d*[1-9]|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?)\s*[%％])",
    re.IGNORECASE,
)
_PROPENSITY_FULL_BALANCE_CLAIM_RE = re.compile(
    r"(?:组间)?协变量(?:均|全部|已)?(?:完全均衡|全部均衡|完全配平|通过(?:严格)?平衡性检验)|"
    r"(?:彻底|完全)消除(?:了)?(?:样本)?选择(?:性)?偏误"
)

_COMPLIANCE_NEG_OR_PLEDGE_RE = re.compile(
    r"(?:严禁|禁止|不得|绝不|杜绝|切勿|并未|绝非|未由|不使用|不采用|拒绝)[^。；\n]{0,40}"
    r"(?:合成(?:样本|数据|答卷)|替代实地(?:回收|抽样|调查)|未经人工(?:复核|核验)|自动生成(?:结论|数据))"
    r"|(?:100\s*[%％]\s*真实人工(?:实地)?回收|全部统计量(?:与自由度)?均经(?:课题组)?人工(?:逐项)?复核)",
    re.IGNORECASE,
)
_SYNTHETIC_SAMPLE_CLAIM_RE = re.compile(
    r"(?:调查样本|问卷(?:样本|答卷|数据)|受访者答卷|原始(?:调查)?数据|有效答卷)[^。；\n]{0,28}"
    r"(?:由|通过|采用|利用|借助)[^。；\n]{0,22}"
    r"(?:智能(?:辅助)?工具|生成式(?:人工智能)?(?:辅助工具)?|人工智能|自动脚本|虚拟角色)[^。；\n]{0,22}"
    r"(?:直接)?(?:合成|批量生成|虚拟生成|模拟生成|自动作答|替代实地(?:回收|调查|抽样|拦访))"
    r"|(?:以|用)(?:智能(?:辅助)?工具|生成式人工智能|合成虚拟答卷)[^。；\n]{0,20}(?:替代|取代|代替)(?:实地(?:抽样|回收|调查)|真实受访者)",
    re.IGNORECASE,
)
_UNREVIEWED_AUTO_CONCLUSION_RE = re.compile(
    r"(?:核心(?:统计|实证)?结论|回归(?:结果|系数|参数)|参数估计|统计检验(?:结果|结论)|研究结论|全篇报告正文)"
    r"[^。；\n]{0,26}(?:完全|直接|全部)?(?:由(?:智能(?:辅助)?工具|生成式人工智能|分析程序))?"
    r"(?:自动生成|一键生成|直接输出)[^。；\n]{0,24}(?:且|并|而)?(?:未(?:经|做|开展)?人工(?:复核|核验|校验|审核)|免除人工复核|无需人工核验)"
    r"|(?:未(?:经|做|开展)人工(?:复核|核验|审校)|省略人工复核)[^。；\n]{0,24}(?:直接采信|直接写入|直接引用)"
    r"[^。；\n]{0,22}(?:智能(?:辅助)?工具|生成式人工智能|自动输出)(?:的)?(?:统计结论|回归参数|实证结论)"
    r"|(?:隐瞒|拒绝披露|故意省略)(?:智能辅助工具|生成式人工智能)(?:使用说明|规范披露台账)",
    re.IGNORECASE,
)
_BLIND_VETO_EXTRA_12DIM_RE = re.compile(
    r"(?:致谢[^。；\n]{0,40}(?:感谢|鸣谢)[^。；\n]{0,28}(?:[\u4e00-\u9fa5]{2,10}(?:大学|学院)|[\u4e00-\u9fa5]{2,4}(?:教授|导师|老师)))"
    r"|(?:(?:国家(?:自然科学|社会科学)基金|教育部人文社科|省(?:自然科学|社科)基金|大学生创新创业训练计划)(?:项目)?[^，。；\n]{0,16}(?:批准号|项目编号|立项号)\s*[:：=]?\s*[A-Za-z0-9\-]{5,})"
    r"|(?<![A-Za-z])(?:[A-Za-z]:\\Users\\[^\s，。；\"'<>]+|/Users/[^\s，。；\"'<>]+|/home/[^\s，。；\"'<>]+)",
    re.IGNORECASE,
)


def _detect_unweighted_skew_generalization_pitfall(
    section_text: str,
    full_body_text: str,
    has_raking_table: bool = False,
) -> tuple[str, str] | None:
    cleaned = _SKEW_EXTRAPOLATION_NEG_GUARD_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    m_extrap = _MACRO_MARKET_EXTRAPOLATION_RE.search(cleaned)
    if not m_extrap:
        return None

    m_bad_deff = _RAKING_EXTREME_DEFF_OR_LOW_NEFF_RE.search(cleaned) or _RAKING_EXTREME_DEFF_OR_LOW_NEFF_RE.search(full_body_text)
    if m_bad_deff:
        return (
            f"在加权有效样本严重受损（{m_bad_deff.group(0)}，超出 Deff_w <= 3.5 或 n_eff >= 30 安全边界）的情况下仍外推“{m_extrap.group(0)}”，请截断极端权重并收缩推断边界。",
            m_bad_deff.group(0),
        )

    m_skew = _DEMOGRAPHIC_SKEW_CUE_RE.search(cleaned) or _DEMOGRAPHIC_SKEW_CUE_RE.search(
        _SKEW_EXTRAPOLATION_NEG_GUARD_RE.sub(" ", full_body_text)
    )
    if not m_skew:
        return None

    probe_local = _RAKING_MISSING_OR_NEGATED_RE.sub(" ", cleaned)
    probe_full = _RAKING_MISSING_OR_NEGATED_RE.sub(" ", _SKEW_EXTRAPOLATION_NEG_GUARD_RE.sub(" ", full_body_text))
    has_raking = (
        bool(_RAKING_CALIBRATED_POSITIVE_RE.search(probe_local))
        or bool(_RAKING_CALIBRATED_POSITIVE_RE.search(probe_full))
        or has_raking_table
    )
    if not has_raking or _RAKING_MISSING_OR_NEGATED_RE.search(cleaned):
        return (
            f"样本存在偏斜或非概率抽样局限（“{m_skew.group(0)}”），却未经 Raking 迭代比例拟合或事后分层加权校准即直接外推“{m_extrap.group(0)}”。",
            m_extrap.group(0),
        )
    return None


def _detect_propensity_common_support_pitfall(section_text: str) -> tuple[str, str] | None:
    if not _PROPENSITY_TOPIC_RE.search(section_text):
        return None
    cleaned = _PROPENSITY_NEG_GUARD_RE.sub(" ", section_text)
    if not _PROPENSITY_TOPIC_RE.search(cleaned):
        return None

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _PROPENSITY_HONEST_LIMITATION_RE.search(s):
            continue
        m_ov = _PROPENSITY_OVERLAP_VIOLATION_RE.search(s)
        if m_ov and not _PROPENSITY_TRIMMED_POSITIVE_RE.search(s):
            return (
                f"倾向得分或逆概率加权分析出现“{m_ov.group(0)}”，违背共同支撑域重叠与极端权重修剪前提。",
                m_ov.group(0),
            )
        post_s = re.sub(r"(?:匹配前|加权前|修剪前)[^，,；;。\n]{0,38}", " ", s)
        m_smd = _PROPENSITY_POST_SMD_GT_010_RE.search(post_s)
        if m_smd and (_PROPENSITY_FULL_BALANCE_CLAIM_RE.search(post_s) or _PROPENSITY_FULL_BALANCE_CLAIM_RE.search(cleaned)):
            return (
                f"配平或加权后仍存在“{m_smd.group(0)}”（超过 0.10 即 10% 严格均衡红线），却强称组间协变量已完全均衡或消除选择偏误。",
                m_smd.group(0),
            )
    return None


def _detect_unreviewed_automated_claim_pitfall(
    section_text: str,
    *,
    require_blind: bool = True,
) -> tuple[str, str] | None:
    cleaned = _COMPLIANCE_NEG_OR_PLEDGE_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    m_syn = _SYNTHETIC_SAMPLE_CLAIM_RE.search(cleaned)
    if m_syn:
        return (
            f"出现“{m_syn.group(0)}”，严重违反第十七届竞赛真实一手调查底线，严禁以智能辅助工具合成答卷替代实地回收。",
            m_syn.group(0),
        )

    m_unrev = _UNREVIEWED_AUTO_CONCLUSION_RE.search(cleaned)
    if m_unrev:
        return (
            f"出现“{m_unrev.group(0)}”，违反人机权责边界规范，全部统计建模参数、自由度与核心结论必须经课题组人工逐项复核。",
            m_unrev.group(0),
        )

    if require_blind:
        m_veto = _BLIND_VETO_EXTRA_12DIM_RE.search(cleaned)
        if m_veto:
            return (
                f"检出双盲匿名一票否决自曝线索（“{m_veto.group(0)[:48]}”），请彻底脱敏致谢署名、项目批准号与本机绝对路径。",
                m_veto.group(0)[:60],
            )
    return None


# Wave 42: 3 Uncorrected Multiple-Testing p-Inflation (BH-FDR / Holm-Bonferroni),
# Orphan Qualitative Interview / Grounded Coding Decoupled from Quantitative Constructs ("Two Skins"),
# and Pilot Small-Sample Confused / Pooled with Formal Inference Sample Red-Team Interceptors (25 Total Rules)
FDR_TRIANGULATION_PILOT_RULE_CODES: tuple[str, ...] = (
    "uncorrected_multiple_testing_p_inflation",
    "orphan_qualitative_interview_decoupled_from_quant",
    "pilot_sample_confused_with_formal_sample",
)

FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "uncorrected_multiple_testing_p_inflation": "fdr_multiplicity_control_verified",
    "orphan_qualitative_interview_decoupled_from_quant": "qual_quant_triangulation_mapped",
    "pilot_sample_confused_with_formal_sample": "pilot_and_formal_sample_separated",
}
WAVE42_BENCHMARK_PARITY_MAP = FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP

FDR_TRIANGULATION_PILOT_RULES: dict[str, dict[str, str]] = {
    "uncorrected_multiple_testing_p_inflation": {
        "id": "uncorrected_multiple_testing_p_inflation",
        "benchmarkId": "fdr_multiplicity_control_verified",
        "category": "statistics",
        "severity": "error",
        "title": "同章密集并列多重假设检验宣称显著却未执行错误发现率或族系误差校正",
        "remediation": "同一章节并列开展 6 组及以上双变量差异检验、两两亚组比较或多题项相关性检验并宣称显著时，须执行 Benjamini–Hochberg 错误发现率校正（汇报 q 值与 Storey 零假设比例估计）或 Holm–Bonferroni 族系误差校正；校正后 q 值不低于 0.05 时须如实界定为探索性边缘线索，不得强称通过多重比较校正显著。",
    },
    "orphan_qualitative_interview_decoupled_from_quant": {
        "id": "orphan_qualitative_interview_decoupled_from_quant",
        "benchmarkId": "qual_quant_triangulation_mapped",
        "category": "statistics",
        "severity": "error",
        "title": "质性深访或扎根编码脱离正式量表构念与定量模型形成两张皮",
        "remediation": "在正文或附录开展半结构化深度访谈、焦点小组或三级扎根编码分析时，须报告双人独立编码一致性系数（要求 Cohen's κ 不低于 0.60，推荐不低于 0.80）与理论饱和度核验，并将提炼出的主轴范畴一对一映射至正式问卷测量构念、题项编号（如 Q5–Q16）及定量实证路径开展混合方法三角互证。",
    },
    "pilot_sample_confused_with_formal_sample": {
        "id": "pilot_sample_confused_with_formal_sample",
        "benchmarkId": "pilot_and_formal_sample_separated",
        "category": "statistics",
        "severity": "error",
        "title": "预调查小样本违规并入正式样本分母或直接充当正式回归外推样本",
        "remediation": "正式施测前的小样本预调查（通常 n = 30–60）仅用于检验条件跳题逻辑、极端组决断值 CR、校正项总相关 CITC 与初始信度以纯化题项表述；修订定稿后预试答卷必须全量隔离归档，严禁并入正式调查有效样本分母凑数，亦不得直接用预试小样本拟合正式多元回归、结构方程或外推总体市场规模。",
    },
}

_FDR_MULTIPLICITY_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止)[^。；\n]{0,44}"
    r"(?:未(?:经|做)?校正[^。；\n]{0,16}(?:多重|假设|比较|假阳性)|多重(?:假设|比较|检验)(?:未校正|假阳性|膨胀)|"
    r"假阳性率膨胀|一类错误膨胀|强(?:行宣)?称通过多重)",
    re.IGNORECASE,
)
_FDR_MISSING_CORRECTION_RE = re.compile(
    r"(?:未(?:做|进行|执行|采用|实施|开展|报告)|省略|跳过|缺失|缺乏|不做|未经)[^，。；\n]{0,24}"
    r"(?:(?<![A-Za-z])(?:FDR|BH[\-_\s]*FDR|Holm|Bonferroni|Scheff[eé]|Tukey|Dunnett|Sidak|Šidák)(?![A-Za-z])|"
    r"Benjamini[–\-—\s]*Hochberg|Holm[–\-—\s]*Bonferroni|错误发现率|多重(?:比较|假设|检验)(?:校正|修正|控制)|"
    r"族系误差(?:率)?(?:校正|控制)|p\s*值校正|q\s*值校正)",
    re.IGNORECASE,
)
_FDR_CORRECTION_POSITIVE_RE = re.compile(
    r"(?:(?<![A-Za-z])(?:FDR|BH[\-_\s]*FDR|q_?\{?BH\}?|p_?\{?Holm\}?|p_?\{?adj\}?|p_?\{?bonf\}?|"
    r"Holm|Bonferroni|Scheff[eé]|Tukey(?:\s*HSD)?|Dunnett|Sidak|Šidák|Storey)(?![A-Za-z])|"
    r"Benjamini[–\-—\s]*Hochberg|Holm[–\-—\s]*Bonferroni|错误发现率|族系误差(?:率)?(?:控制|校正)|"
    r"多重(?:比较|假设|检验)(?:校正|修正|控制)|(?<![A-Za-z])q\s*值|(?<![A-Za-z])q\s*[=<>＜＞≤≥≈]\s*0\.\d+|π\^?_?0)",
    re.IGNORECASE,
)
_FDR_BATCH_COUNT_SIG_RE = re.compile(
    r"(?:连续|并列|逐一|分别|同时|累计|共|合计|成批|批量|先后)?(?:开展|进行|执行|罗列|比较|检验|测试|汇报|运行)(?:了)?\s*"
    r"([6-9]|[1-9]\d+)\s*(?:组|项|对|次|道|个|条)[^。；\n]{0,30}"
    r"(?:假设检验|差异检验|两两比较|亚组比较|子群比较|双变量(?:检验|相关|差异)|独立样本\s*t|Welch'?s?\s*t|"
    r"t\s*检验|卡方检验|方差分析|(?<![A-Za-z])ANOVA(?![A-Za-z])|秩和检验|相关性?检验|显著性检验)"
    r"[^。；\n]{0,34}(?:均|全部|皆|悉数|全数)?(?:达(?:到)?(?:统计)?显著|统计显著|显著|p\s*[<＜≤=]\s*0\.0[0-4])",
    re.IGNORECASE,
)
_FDR_RAW_SIG_P_RE = re.compile(
    r"(?<![A-Za-z_])p\s*(?:[<＜≤]\s*0\.0(?:5(?![1-9])|[0-4]\d*)|(?<![<>＜＞])=\s*0\.0(?:[0-4]\d*|0*[1-9]\d*))(?![0-9])",
    re.IGNORECASE,
)
_FDR_PARALLEL_TEST_CUE_RE = re.compile(
    r"(?:两两(?:比较|检验|对照|配对|事后)|多组(?:两两|并列|差异)|逐一(?:检验|比较|相关)|逐题(?:检验|比较)|"
    r"逐项(?:检验|比较)|双变量(?:差异|检验|相关矩阵)|并列(?:开展|进行|罗列|检验|比较)|多亚组(?:两两)?比较|"
    r"独立样本\s*t|配对样本\s*t|卡方检验|列联卡方|单因素方差分析|(?<![A-Za-z])ANOVA(?![A-Za-z])|"
    r"Mann[–\-—\s]*Whitney|Kruskal[–\-—\s]*Wallis|Spearman\s*相关矩阵|Pearson\s*相关矩阵)",
    re.IGNORECASE,
)
_JOINT_MULTIVARIATE_EQ_RE = re.compile(
    r"(?:多元(?:线性)?回归|(?<![A-Za-z])OLS(?![A-Za-z])\s*回归|[三四五六七八九十\d]+自变量\s*OLS|"
    r"二元\s*Logistic|多分类\s*Logistic|结构方程(?:模型)?|(?<![A-Za-z])(?:SEM|AIPW|DID)(?![A-Za-z]))",
    re.IGNORECASE,
)
_FDR_POST_ADJ_NONSIG_RE = re.compile(
    r"(?:(?<![A-Za-z])(?:q_?\{?BH\}?|FDR\s*q|p_?\{?Holm\}?|p_?\{?adj\}?|p_?\{?bonf\}?)(?![A-Za-z])|"
    r"(?:FDR|BH|Holm|Bonferroni|多重比较)\s*校正后\s*(?:q|p)(?:\s*值)?)"
    r"\s*(?:[=:：≈]|为|达|升至|[>＞≥]\s*)\s*(0\.(?:0[5-9]\d*|[1-9]\d*)|1\.0+)(?![0-9])",
    re.IGNORECASE,
)
_FDR_POST_ADJ_HONEST_ACK_RE = re.compile(
    r"(?:未通过[^，。；\n]{0,16}校正|校正后(?:不再|不|未(?:达)?)显著|退守探索性|边缘线索|假阳性过滤|剔除伪显著|不作为稳健显著)"
)
_FDR_POST_ADJ_FALSE_SIG_SPIN_RE = re.compile(
    r"(?:通过(?:了)?[^，。；\n]{0,16}(?:FDR|BH|Holm|Bonferroni|多重(?:比较|假设|检验))?校正|"
    r"校正后(?:依然|仍然|仍|均|全部)?(?:显著|成立|高度显著)|稳健显著)",
    re.IGNORECASE,
)

_QUAL_DECOUPLED_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防止|根治|克服|消弭)[^。；\n]{0,44}"
    r"(?:定性(?:与|和)?定量两张皮|两张皮|访谈脱离(?:问卷|定量|量表)|零构念映射|零三角互证|编码一致性偏低)",
    re.IGNORECASE,
)
_QUAL_DEDICATED_SECTION_TITLE_RE = re.compile(
    r"(?:深度|半结构化|定性|(?<![异同均])质性|个案|焦点小组)访谈|访谈(?:实录|记录|摘录|整理|分析|结果|纪要)|"
    r"焦点小组|扎根(?:理论|编码)|三级编码|(?<![异同均])质性(?:分析|编码|研究)"
)
_QUAL_SUBSTANTIAL_BODY_RE = re.compile(
    r"(?:开放式?编码[^。]{0,120}主轴编码|(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四])[\s\S]{10,400}"
    r"(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四]))"
)
_QUAL_EXPLICIT_DECOUPLED_RE = re.compile(
    r"(?:(?:深度|半结构化|定性|(?<![异同均])质性)?访谈(?:分析|结果|记录|内容|编码)?|焦点小组|扎根(?:理论|编码)|三级编码|(?<![异同均])质性(?:分析|研究|编码))"
    r"[^。；\n]{0,36}(?:未(?:与|同|向)|没有(?:与|同)|脱离|独立于|未纳入|不涉及)[^。；\n]{0,24}"
    r"(?:正式)?(?:问卷|量表|题项|构念|测量维度|定量(?:模型|回归|分析|结果|路径)|实证(?:模型|检验|路径))"
    r"[^。；\n]{0,18}(?:建立)?(?:映射|对应|挂钩|衔接|互证|三角互证|关联|印证|验证)?"
    r"|(?:定性|(?<![异同均])质性)(?:访谈|深访|分析|编码)?(?:与|同|和)定量(?:问卷|量表|模型|回归|分析|实证)"
    r"[^。；\n]{0,22}(?:呈?两张皮|各自独立|互不关联|完全脱节|缺乏(?:构念)?(?:映射|互证)|零构念映射|零三角互证|零互证)"
    r"|(?:访谈(?:实录|摘录|总结)|(?<![异同均])质性编码)[^。；\n]{0,24}仅作(?:独立|孤立|感性|零散)*(?:故事|背景|原话|个案)(?:展示|罗列|堆砌|点缀)",
    re.IGNORECASE,
)
_QUAL_QUANT_BRIDGE_POSITIVE_RE = re.compile(
    r"(?:\bQ\d{1,2}(?:\s*[-–—~至]\s*Q?\d{1,2})?\b|问卷(?:测量)?构念|量表(?:构念|维度|题项)|"
    r"构念(?:映射|转译|对照)|一对一映射|逐项焊接|三角互证|交叉互证|双向印证|收敛互证|混合方法(?:三角)?互证|"
    r"(?:映射|转译|对应|挂钩|转化为?|落入|印证|呼应|耦合|衔接)[^。；\n]{0,26}(?:问卷|量表|题项|构念|潜变量|维度|定量|回归|实证路径|模型)|"
    r"(?:问卷|量表|构念|维度|定量(?:模型|路径|回归|结果)|实证(?:路径|结果|结论))[^。；\n]{0,24}(?:对照表|映射表|互证|印证|收敛|耦合))",
    re.IGNORECASE,
)
_QUAL_LOW_KAPPA_RE = re.compile(
    r"(?:Cohen'?s?\s*(?:κ|kappa)|编码(?:员间)?一致性(?:系数)?|双人(?:独立|背靠背)?编码\s*(?:κ|kappa))"
    r"[^，。；\n]{0,18}?(?:[=:：≈]|为|仅|仅为|低至|达)\s*(0\.[0-5]\d*)(?![0-9])",
    re.IGNORECASE,
)
_QUAL_KAPPA_SPIN_RE = re.compile(
    r"(?:编码)?(?:信度|一致性)(?:良好|优秀|理想|达标|较高|合格|可靠|高)|通过(?:编码)?一致性(?:检验|核验)"
)
_QUAL_KAPPA_HONEST_ACK_RE = re.compile(
    r"(?:(?:编码|一致性|信度|κ|kappa)[^。；\n]{0,18}(?:低于|未达|不足|偏低|不合格|未通过)|"
    r"低于\s*0\.[678]\d*\s*(?:阈值|门槛)|修订编码本|重新定义范畴|合并歧义范畴)",
    re.IGNORECASE,
)

_PILOT_CONFUSION_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|绝不|并未|未将|不将|不并入|未并入|不混入|未混入|不计入|未计入|"
    r"不纳入|未纳入|全量隔离|严格隔离|独立于|剔除预调查|剔除预试|排除预调查)[^。；\n]{0,44}"
    r"(?:并入正式|混入正式|计入正式|纳入正式|正式(?:调查|有效|总|分析)?(?:样本|分母|数据集)|预调查|预试|前测|正式多元回归)",
    re.IGNORECASE,
)
_PILOT_POOLED_INTO_FORMAL_RE = re.compile(
    r"(?:将|把)?[^，。；\n]{0,20}(?:小样本)?(?:预调查|预调研|预测试|预试|前测|试调查)(?:阶段)?(?:回收|保留|采集|获取)?(?:的)?"
    r"(?:\s*[（(]?\s*(?:有效)?\s*\$?n\s*=\s*\d+\$?\s*[份)）]?|\s*\d+\s*份)?(?:有效)?(?:样本|问卷|答卷|数据|记录)?"
    r"[^。；\n]{0,24}(?<!不)(?<!未)(?:直接|一并|全部|顺带)?(?<!不)(?<!未)(?:并入|混入|计入|纳入|归入|合入|算入|充入|汇总入|累加进|合并进|合并入)"
    r"[^。；\n]{0,24}(?:正式(?:调查|抽样|施测|回收|实证|分析)?(?:有效)?(?:样本|总样本|数据集|分母)|总有效样本|最终有效(?:样本|分母)|全样本分母)"
    r"|(?:预调查|预调研|预测试|预试|前测|试调查)(?:样本|问卷|答卷)?(?:\s*[（(]?\s*\$?n\s*=\s*\d+\$?\s*[)）]?|\s*\d+\s*份)?"
    r"\s*(?:与|和|同|连同|加上)\s*正式(?:调查|抽样|施测|回收)?(?:样本|问卷|答卷)?(?:\s*[（(]?\s*\$?n\s*=\s*\d+\$?\s*[)）]?|\s*\d+\s*份)?"
    r"[^。；\n]{0,22}(?<!不)(?<!未)(?:合并(?:构成|计入|作为|使用|分析)|汇总(?:构成|计入)|累加|相加|合二为一|一并计入有效样本|共同构成正式)",
    re.IGNORECASE,
)
_PILOT_DIRECT_FORMAL_MODEL_RE = re.compile(
    r"(?:直接)?(?:基于|利用|采用|以|用|凭|拿)[^，。；\n]{0,16}(?:小样本)?(?:预调查|预调研|预测试|预试|前测|试调查)"
    r"(?:阶段)?(?:的)?(?:小)?(?:样本|问卷|数据)?(?:\s*[（(]?\s*(?:有效)?\s*\$?n\s*=\s*\d+\$?\s*[份)）]?|\s*\d+\s*份)?"
    r"[^。；\n]{0,26}(?:直接)?(?:开展|进行|运行|拟合|构建|建立|估计|跑|外推|推算)[^。；\n]{0,28}"
    r"(?:正式(?:多元|线性|逻辑|有序)?回归|多元(?:线性)?回归|(?<![A-Za-z])(?:OLS|Logistic|Logit|Probit|SEM|AIPW|PSM|LPA|fsQCA)(?![A-Za-z])\s*(?:回归|模型|估计|分群)?|"
    r"结构方程(?:模型)?|潜在剖面(?:分析|分群)?|(?:全市|全省|全国|总体)(?:市场规模|消费总额|需求总量))",
    re.IGNORECASE,
)
_PILOT_SUBSTITUTED_AS_FORMAL_TOTAL_RE = re.compile(
    r"(?:未开展正式(?:调查|抽样|施测)|省略正式(?:调查|抽样|施测))[^。；\n]{0,26}(?:直接)?(?:以|将|用)(?:预调查|预调研|预测试|预试|前测)"
    r"|(?:将|把)(?:预调查|预调研|预测试|预试|前测)(?:\s*\$?n\s*=\s*\d+\$?|\s*\d+\s*份)?(?:小)?(?:有效)?(?:样本|问卷|答卷)?(?:量)?(?:\s*\$?n\s*=\s*\d+\$?|\s*\d+\s*份)?"
    r"[^。；\n]{0,22}(?:直接)?(?:作为|充当|当作|冒充|写为|记为|视为)[^。；\n]{0,22}(?:全文|正式(?:调查|推断|实证)?)(?:有效)?(?:总样本|正式样本|推断样本)"
    r"|正式(?:调查|推断|实证)?(?:有效)?总样本(?:量)?(?:即为|就是|直接取自|等于)(?:预调查|预调研|预测试|预试|前测)",
    re.IGNORECASE,
)


def _detect_fdr_multiplicity_pitfall(
    section_text: str,
    full_body_text: str,
    has_fdr_table: bool = False,
) -> tuple[str, str] | None:
    cleaned = _FDR_MULTIPLICITY_NEG_GUARD_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _FDR_POST_ADJ_HONEST_ACK_RE.search(s):
            continue
        m_q_bad = _FDR_POST_ADJ_NONSIG_RE.search(s)
        if m_q_bad and _FDR_POST_ADJ_FALSE_SIG_SPIN_RE.search(s):
            return (
                f"汇报多重检验校正后“{m_q_bad.group(0)}”（不低于 0.05 显著性阈值），却仍强称通过多重比较校正显著。",
                m_q_bad.group(0),
            )

    m_miss = _FDR_MISSING_CORRECTION_RE.search(cleaned)
    if m_miss and (
        _FDR_PARALLEL_TEST_CUE_RE.search(cleaned)
        or _FDR_BATCH_COUNT_SIG_RE.search(cleaned)
        or len(_FDR_RAW_SIG_P_RE.findall(cleaned)) >= 3
        or re.search(r"多重(?:假设|比较|检验)|多组比较|两两比较|亚组比较", cleaned)
    ):
        return (
            f"开展并列多重比较或批量检验却“{m_miss.group(0)}”，易引发族系假阳性率严重膨胀，请执行 Benjamini–Hochberg FDR 或 Holm–Bonferroni 校正。",
            m_miss.group(0),
        )

    probe_local = _FDR_MISSING_CORRECTION_RE.sub(" ", cleaned)
    probe_full = _FDR_MISSING_CORRECTION_RE.sub(" ", _FDR_MULTIPLICITY_NEG_GUARD_RE.sub(" ", full_body_text))
    has_correction = (
        bool(_FDR_CORRECTION_POSITIVE_RE.search(probe_local))
        or bool(_FDR_CORRECTION_POSITIVE_RE.search(probe_full))
        or has_fdr_table
    )
    if has_correction:
        return None

    m_batch = _FDR_BATCH_COUNT_SIG_RE.search(cleaned)
    if m_batch:
        return (
            f"同章并列开展高密度假设检验（“{m_batch.group(0)}”），但未执行 Benjamini–Hochberg 错误发现率（FDR q 值）或 Holm–Bonferroni 多重比较校正。",
            m_batch.group(0),
        )

    raw_sig_ps = [
        m.group(0)
        for clause in re.split(r"[。！？!?\n；;]+", cleaned)
        if not _DIAGNOSTIC_TEST_RE.search(clause)
        and not re.search(r"Bartlett|KMO|Koenker|Hausman|Sargan|Breusch|White\s*检验|整体\s*F\s*检验", clause, re.IGNORECASE)
        for m in _FDR_RAW_SIG_P_RE.finditer(clause)
    ]
    if (
        len(raw_sig_ps) >= 6
        and _FDR_PARALLEL_TEST_CUE_RE.search(cleaned)
        and not _JOINT_MULTIVARIATE_EQ_RE.search(cleaned)
    ):
        return (
            f"同一章节密集罗列 {len(raw_sig_ps)} 项并列双变量或两两比较显著结果（如 {raw_sig_ps[0]}），却未执行 Benjamini–Hochberg FDR q 值或 Holm–Bonferroni 多重比较校正。",
            f"{len(raw_sig_ps)}项显著未校正",
        )
    return None


def _detect_orphan_qual_decoupled_pitfall(
    section_title: str,
    section_body: str,
    has_triangulation_table: bool = False,
) -> tuple[str, str] | None:
    probe = f"{section_title}\n{section_body}"
    cleaned = _QUAL_DECOUPLED_NEG_GUARD_RE.sub(" ", probe)
    if not cleaned.strip():
        return None

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        m_kap = _QUAL_LOW_KAPPA_RE.search(s)
        if m_kap and _QUAL_KAPPA_SPIN_RE.search(s) and not _QUAL_KAPPA_HONEST_ACK_RE.search(s):
            return (
                f"双人独立编码一致性系数偏低（“{m_kap.group(0)}”，低于 0.60 最低可接受门槛），却仍强称编码信度良好，请重构编码本并复核分歧。",
                m_kap.group(0),
            )

    m_dec = _QUAL_EXPLICIT_DECOUPLED_RE.search(cleaned)
    if m_dec:
        return (
            f"出现“{m_dec.group(0)}”的定性定量两张皮问题，须将访谈编码主轴范畴一对一映射至正式问卷构念与定量回归路径开展三角互证。",
            m_dec.group(0),
        )

    is_questionnaire_or_compliance_only = bool(
        re.search(r"调查问卷$|数据字典|双盲匿名|规范使用说明|人机协同", section_title.strip())
        and not re.search(r"访谈|三级编码|扎根|(?<![异同均])质性", section_title.strip())
    )
    if is_questionnaire_or_compliance_only:
        return None

    cleaned_body = _QUAL_DECOUPLED_NEG_GUARD_RE.sub(" ", section_body)
    is_combined_archival_placeholder = bool(
        re.search(r"完整(?:调查)?问卷|调查问卷(?:原文|全文|与)", probe)
        and re.search(r"整理归档|人机协同台账|留存备查|分卷备查|独立分卷", probe)
        and not re.search(
            r"(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四])|编号\s*R0?[1-9]|开放式?编码|主轴编码|选择性编码",
            cleaned_body,
        )
    )
    if is_combined_archival_placeholder:
        return None
    is_dedicated_qual = bool(_QUAL_DEDICATED_SECTION_TITLE_RE.search(section_title)) or bool(
        _QUAL_SUBSTANTIAL_BODY_RE.search(cleaned_body)
    )
    if is_dedicated_qual and len(re.sub(r"\s+", "", cleaned_body)) >= 30:
        bridge_probe = _QUAL_EXPLICIT_DECOUPLED_RE.sub(" ", cleaned)
        if not _QUAL_QUANT_BRIDGE_POSITIVE_RE.search(bridge_probe) and not has_triangulation_table:
            return (
                "独立写入深度访谈或质性编码内容，但全文该节同正式量表构念、问卷题项编号（Q1–Qn）及定量回归结论零构念映射、零三角互证。",
                section_title[:48],
            )
    return None


def _detect_pilot_formal_confusion_pitfall(section_text: str) -> tuple[str, str] | None:
    cleaned = _PILOT_CONFUSION_NEG_GUARD_RE.sub(" ", section_text)
    if not cleaned.strip():
        return None

    m_pool = _PILOT_POOLED_INTO_FORMAL_RE.search(cleaned)
    if m_pool:
        return (
            f"出现“{m_pool.group(0)}”，严重违背预调查与正式施测隔离规范，修订前后的预试小样本严禁并入正式有效样本分母。",
            m_pool.group(0),
        )

    m_mod = _PILOT_DIRECT_FORMAL_MODEL_RE.search(cleaned)
    if m_mod:
        return (
            f"出现“{m_mod.group(0)}”，预调查小样本仅用于跳题核验与信效度题项纯化，严禁直接用于正式多元回归建模或总体外推。",
            m_mod.group(0),
        )

    m_sub = _PILOT_SUBSTITUTED_AS_FORMAL_TOTAL_RE.search(cleaned)
    if m_sub:
        return (
            f"出现“{m_sub.group(0)}”，将预调查小样本混同为正式调查推断总样本，请独立开展正式抽样并严格区分样本口径。",
            m_sub.group(0),
        )
    return None


# Wave 43: 3 Sharp-RDD Manipulation / High-Order Global Polynomial Overfit,
# Cross-Chapter / Multi-Carrier Sample-Size & Core-Metric Contradiction,
# and Entropy / Post-Stratification / IPW Extreme Weight Concentration & Kish n_eff Collapse Red-Team Interceptors (28 Total Rules)
RDD_CONSISTENCY_EBAL_RULE_CODES: tuple[str, ...] = (
    "rdd_manipulation_or_global_polynomial_overfit",
    "cross_chapter_sample_size_or_metric_contradiction",
    "entropy_or_weighting_extreme_concentration_unreported",
)

RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "rdd_manipulation_or_global_polynomial_overfit": "rdd_continuity_and_bandwidth_verified",
    "cross_chapter_sample_size_or_metric_contradiction": "cross_chapter_number_consistency_verified",
    "entropy_or_weighting_extreme_concentration_unreported": "weighting_concentration_and_neff_reported",
}
WAVE43_BENCHMARK_PARITY_MAP = RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP

RDD_CONSISTENCY_EBAL_RULES: dict[str, dict[str, str]] = {
    "rdd_manipulation_or_global_polynomial_overfit": {
        "id": "rdd_manipulation_or_global_polynomial_overfit",
        "benchmarkId": "rdd_continuity_and_bandwidth_verified",
        "category": "statistics",
        "severity": "error",
        "title": "断点回归缺失连续性操纵检验或违规拟合高阶全局多项式",
        "remediation": "开展精确或模糊断点回归设计时，须以三角核一阶局部线性或二阶局部二次回归替代四阶及以上全局高次多项式（防范 Gelman–Imbens 高阶过拟合陷阱），配套报告驱动变量断点两侧局部密度连续性检验（p 不低于 0.05 排除人为跨线操纵）及 0.5h 至 2.0h 多档带宽敏感性序列。",
    },
    "cross_chapter_sample_size_or_metric_contradiction": {
        "id": "cross_chapter_sample_size_or_metric_contradiction",
        "benchmarkId": "cross_chapter_number_consistency_verified",
        "category": "statistics",
        "severity": "error",
        "title": "摘要正本与幻灯片跨载体样本分母或核心统计指标前后自相矛盾",
        "remediation": "提交前须建立全卷跨章统计口径对账单：严格区分原始发放卷、正式有效总样本、条件跳题体验子样本、预调查小样本与 Kish 加权有效样本量，确保摘要、正本各章、附录与路演幻灯片在相同口径下的样本量及 Cronbach's α、KMO、调整 R² 等核心参数完全一致。",
    },
    "entropy_or_weighting_extreme_concentration_unreported": {
        "id": "entropy_or_weighting_extreme_concentration_unreported",
        "benchmarkId": "weighting_concentration_and_neff_reported",
        "category": "statistics",
        "severity": "error",
        "title": "熵平衡或抽样加权出现极端权重集中或有效样本坍缩却隐瞒不报仍宣称高精度代表性",
        "remediation": "执行熵平衡、事后分层迭代加权或逆概率加权时，须如实报告最大权重对均值倍数、加权设计效应 Deff_w 与 Kish 有效样本量 n_eff；当单样本权重超均值 10 倍或 n_eff 跌破原样本 50%（Deff_w > 2.0）时，须执行权重上界截断保护并审慎限定外推精度，严禁隐瞒不报或强称无方差膨胀的高精度总体代表性。",
    },
}

_RDD_TOPIC_RE = re.compile(
    r"(?:断点回归|精确断点|模糊断点|(?<![A-Za-z])(?:RDD|SRDD|FRDD|McCrary)(?![A-Za-z])|Sharp\s*RDD|Fuzzy\s*RDD|Regression\s*Discontinuity|断点密度)",
    re.IGNORECASE,
)
_RDD_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|摒弃|防范|防止|不采用|未采用|拒绝)[^。；\n]{0,46}"
    r"(?:全局高次多项式|高阶多项式|(?:[四五六七八]|[4-9])\s*[阶次](?:全局)?多项式|Gelman|省略密度|未做密度|人为操纵|跨线操纵|断点操纵)",
    re.IGNORECASE,
)
_RDD_OUTLOOK_ONLY_RE = re.compile(
    r"(?:研究展望|未来(?:研究|可)|后续(?:研究|拟|可)|下一步拟|有待后续)[^。；\n]{0,28}(?:断点回归|(?<![A-Za-z])RDD(?![A-Za-z]))",
    re.IGNORECASE,
)
_RDD_GLOBAL_HIGH_POLY_RE = re.compile(
    r"(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD|FRDD)(?![A-Za-z])|驱动变量|配置变量|全样本)[^。；\n]{0,36}"
    r"(?:拟合|采用|设定|引入|构建|使用|估计)[^。；\n]{0,22}(?:全局\s*)?(?:[四五六七八九十]|[4-9]|1\d)\s*[阶次](?:全局)?多项式"
    r"|(?:拟合|采用|设定|构建|使用)[^。；\n]{0,18}全局(?:高次|高阶|(?:[四五六七八九]|[4-9])\s*[阶次])多项式"
    r"[^。；\n]{0,28}(?:断点回归|(?<![A-Za-z])RDD(?![A-Za-z])|阈值跃迁|局部效应)",
    re.IGNORECASE,
)
_RDD_DENSITY_MANIPULATED_RE = re.compile(
    r"(?:McCrary|Cattaneo|局部密度(?:连续性)?(?:检验)?|断点(?:两侧)?密度(?:连续性)?(?:检验)?|操纵检验|二项连续性|z_?\{?density\}?)"
    r"[^。；\n]{0,34}(?:\bp\s*(?:[<＜≤]\s*0\.05|=\s*0\.0(?:[0-4]\d*|0*[1-9]\d*))\b|显著不连续|存在(?:显著|明显)?(?:人为|跨线)?(?:操纵|堆聚|扎堆))"
    r"|(?:驱动变量|配置变量)在断点(?:阈值|临界点)?(?:处|两侧)?存在(?:显著|明显)?(?:人为跨线操纵|异常堆聚|人为扎堆)",
    re.IGNORECASE,
)
_RDD_VALID_RANDOMIZATION_SPIN_RE = re.compile(
    r"(?:局部随机化(?:假定)?(?:依然|仍然|完全|高度)?(?:成立|有效|满足)|通过(?:准实验|断点|有效性|连续性)检验|"
    r"(?:准自然实验|因果跃迁|局部因果效应|断点估计)(?:依然|仍然)?(?:成立|有效|稳健|可信|无偏))"
)
_RDD_MANIPULATION_HONEST_ACK_RE = re.compile(
    r"(?:违背局部随机化|局部随机化(?:假定)?(?:失效|不成立|受损)|存在操纵风险|不宜作(?:严格)?因果推断|退守描述|剔除堆聚区间)"
)
_RDD_MISSING_DIAGNOSTIC_RE = re.compile(
    r"(?:未(?:做|进行|开展|执行|报告|核验)|省略|跳过|缺失|缺乏)[^。；\n]{0,28}"
    r"(?:McCrary|Cattaneo|(?:驱动变量|断点(?:两侧)?)?密度连续性(?:检验)?|跨线操纵检验|操纵检验|带宽敏感性(?:检验|核验)?|多(?:档)?带宽(?:稳健|检验))",
    re.IGNORECASE,
)
_RDD_ACTIVE_CLAIM_RE = re.compile(
    r"(?:采用|运用|构建|建立|拟合|执行|基于|通过|开展|实施)[^。；\n]{0,24}(?:精确|模糊)?(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD|FRDD)(?![A-Za-z])|Sharp\s*RDD|Fuzzy\s*RDD)"
    r"|(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD)(?![A-Za-z])|Sharp\s*RDD)[^。；\n]{0,32}(?:显示|表明|证实|揭示|测得|估计出|跃迁效应|局部平均处理效应|因果跃迁|\bτ\b|tau)",
    re.IGNORECASE,
)
_RDD_CONTINUITY_POSITIVE_RE = re.compile(
    r"(?:McCrary|Cattaneo|密度连续性|操纵检验|二项连续性|z_?\{?density\}?|无(?:人为)?跨线操纵|密度平滑连续)",
    re.IGNORECASE,
)
_RDD_BANDWIDTH_POSITIVE_RE = re.compile(
    r"(?:带宽|bandwidth|h_?\{?IK\}?|h_?\{?CCT\}?|Imbens[–\-—\s]*Kalyanaraman|0\.5\s*h|1\.5\s*h|2(?:\.0)?\s*h)",
    re.IGNORECASE,
)

_CONSISTENCY_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防止|消除|排查)[^。；\n]{0,42}"
    r"(?:前后(?:数字|样本量|统计量|指标)?(?:自相)?矛盾|跨章(?:节)?(?:数字|口径)?不一致|分母打架|数值冲突)"
)
_CONSISTENCY_EXPLICIT_ADMISSION_RE = re.compile(
    r"(?:摘要与正文|跨章节|前后章节|正文与幻灯片|正文与图表)[^。；\n]{0,28}"
    r"(?:有效样本量|样本总数|核心统计量|Cronbach|KMO|决定系数|R²|R\^2)[^。；\n]{0,20}"
    r"(?:前后矛盾|自相矛盾|相互冲突|口径打架|数值不一致且未核改)",
    re.IGNORECASE,
)
_PAREN_SUBGROUP_BREAKDOWN_RE = re.compile(
    r"[（(][^）)；;\n]{0,70}(?:体验者|子样本|观望|其中|含|分支|男性|女性|预调查|预试)[^）)；;\n]{0,70}(?:[）)]|(?=[；;]))"
)
_DECLARED_OTHER_N_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:预调查|预调研|预测试|预试|前测|试调查)[^。；\n]{0,42}?(\d{2,5})"),
    re.compile(r"(?:发放|投放|原始(?:回收|答卷|问卷|维度)|累计发放并回收|初始回收|共回收原始)[^，。；\n]{0,24}?(\d{2,6})"),
    re.compile(r"(?:剔除|排除|无效(?:答卷|问卷|样本|记录)?)[^，。；\n]{0,18}?(\d{1,5})\s*(?:份|行|人)"),
    re.compile(
        r"(?:子样本|体验者|观望者|分支|重叠子样本|净子样本|净样本|[男女]性组|岁(?:以[上下])?组|城区|郊区|近郊|远郊|试点|对照|深访|访谈)"
        r"[^，。；\n]{0,26}?(?:\$?[nN]\$?\s*[=:：≈]\s*)?(\d{2,5})"
    ),
    re.compile(r"(?:\bn_?\{?eff\}?|Kish\s*有效样本量)\s*(?:[=:：≈]|为|达)?\s*(\d{2,5})", re.IGNORECASE),
)
_SUBSAMPLE_OR_PILOT_CLAUSE_SKIP_RE = re.compile(
    r"(?:预调查|预调研|预测试|预试|前测|试调查|子样本|体验者分支|实际体验者|观望者|深访|访谈|重叠子样本|"
    r"高注意力净样本|净子样本|(?:图|表)[^。；\n]{0,26}的有效样本为|\bn_?\{?eff\}?\b|Kish|"
    r"最低(?:有效)?样本|理论样本量|公式(?:测算|计算)|至少需)",
    re.IGNORECASE,
)
_STRICT_TOTAL_VALID_N_RE = re.compile(
    r"(?:正式(?:调查|抽样|施测)?(?:累计|最终|质控后|清洗后|共)?(?:保留|回收|获得)?(?:合格)?有效总样本|"
    r"(?:最终|质控(?:筛查)?后|清洗后)?保留(?:合格)?有效总样本|有效总样本|总有效样本|全文有效总样本)"
    r"\s*(?:量|数)?\s*(?:为|达|共|计|\$?[nN]\$?\s*[=:：≈]\s*|[=:：≈])?\s*\$?(?:[nN]\s*[=:：]?\s*)?(\d{2,6})\$?\s*(?:份|行|人)?"
)
_GENERAL_FORMAL_VALID_N_RE = re.compile(
    r"(?:正式(?:调查|抽样|施测)[^，。；\n]{0,18}?(?:保留|回收|获得|共)(?:合格)?有效(?:样本|问卷|答卷)|"
    r"(?:本研究|本次调查|课题组)?(?:共|累计|最终|清洗后|质控后)(?:回收|保留|获得)(?:合格)?有效(?:样本|问卷|答卷)|"
    r"保留(?:合格)?有效样本\s*\$?[nN]\$?\s*[=:：]\s*|回收有效问卷)"
    r"\s*(?:量|数)?\s*(?:为|达|共|计|\$?[nN]\$?\s*[=:：≈]\s*|[=:：≈])?\s*\$?(?:[nN]\s*[=:：]?\s*)?(\d{2,6})\$?\s*(?:份|行|人)?"
)
_SLIDE_VALID_N_RE = re.compile(
    r"(?:有效总样本|总有效样本|正式有效样本|有效样本|回收有效卷)\s*\$?[nN]\$?\s*[=:：]\s*(\d{2,6})(?!\s*[.%％])"
)
_FORMAL_KMO_EXACT_RE = re.compile(
    r"(?:\\mathrm\{KMO\}|(?<![A-Za-z])KMO(?![A-Za-z]))(?:\s*值|\s*统计量|\s*检验值)?\s*(?:[=:：≈]|为|达|达到)\s*(0\.\d{2,4})(?![0-9])",
    re.IGNORECASE,
)
_TOTAL_ALPHA_EXACT_RE = re.compile(
    r"(?:总量表|全量表|整体量表|全卷量表)[^，。；\n]{0,14}?(?:Cronbach'?s?\s*)?(?:\\alpha|α)\s*(?:系数\s*)?(?:[=:：≈]|为|达|达到)\s*(0\.\d{2,4})(?![0-9])",
    re.IGNORECASE,
)
_ANY_ALPHA_FLOAT_RE = re.compile(
    r"(?:Cronbach'?s?\s*(?:\\alpha|α)|\\alpha|(?<![A-Za-z])α)\s*(?:系数\s*)?(?:[=:：≈]|为|达|达到|依次为)?\s*(0\.\d{2,4})(?![0-9])",
    re.IGNORECASE,
)
_ADJ_R2_EXACT_RE = re.compile(
    r"(?:调整(?:后)?\s*\$?R\^?2\$?|调整(?:后)?\s*R²|Adj(?:usted)?\.?\s*R(?:\^2|²))\s*(?:[=:：≈]|为|达|达到)\s*(0\.\d{2,4})(?![0-9])",
    re.IGNORECASE,
)

_WEIGHT_CONC_TOPIC_RE = re.compile(
    r"(?:熵平衡|Entropy\s*Balancing|(?<![A-Za-z])(?:EBAL|IPW|AIPW|IPTW|Raking|IPF)(?![A-Za-z])|"
    r"事后分层(?:加权|校准)?|逆概率加权|配平权重|校准权重|加权校准)",
    re.IGNORECASE,
)
_WEIGHT_CONC_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止)[^。；\n]{0,46}"
    r"(?:隐瞒(?:极端)?权重|极端权重(?:超标|集中|膨胀|未截断)|有效样本量坍缩|不做截断|强称高精度)",
    re.IGNORECASE,
)
_WEIGHT_CONC_HONEST_GUARD_RE = re.compile(
    r"(?:仅作样本内|不作总体(?:规模)?(?:推算|外推)|收缩推断边界|代表性受限|方差膨胀偏大|审慎解释|"
    r"已(?:按|对|执行|完成|设置)[^，。；\n]{0,22}(?:权重)?(?:上界)?(?:截断|修剪|缩尾))"
)
_EXTREME_10X_WEIGHT_RE = re.compile(
    r"(?:单样本(?:最大|极端)?权重|最大(?:个体|熵平衡|校准|逆概率)?权重|权重(?:最大值|峰值))"
    r"[^，。；\n]{0,22}?(?:达|高达|超过|超|突破|为|升至)?(?:均值(?:权重)?的?\s*)"
    r"(10\.\d*[1-9]\d*|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)\s*倍"
    r"|(?:w_?\{?max\}?\s*/\s*(?:w_?\{?mean\}?|\\bar\{w\}|mean\(w\))|最大权重倍数)"
    r"\s*(?:[=:：≈>＞]|达|高达|超过|为)\s*(10\.\d*[1-9]\d*|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)(?![0-9%％])",
    re.IGNORECASE,
)
_WEIGHT_UNTRIMMED_OR_REP_CLAIM_RE = re.compile(
    r"(?:未(?:做|进行|执行|设)?(?:权重)?(?:上界)?(?:截断|修剪|缩尾)|不做截断|不予截断|隐瞒不报|直接加权|"
    r"高精度(?:总体)?代表性|高精度代表总体|完全代表总体|无方差膨胀|估计高度精准)"
)
_WEIGHT_CONCEALED_DIAG_RE = re.compile(
    r"(?:隐瞒(?:不报)?|未汇报|未报告|省略汇报|跳过汇报|拒绝披露|刻意隐去)[^。；\n]{0,28}"
    r"(?:Kish\s*有效样本量|\bn_?\{?eff\}?\b|加权设计效应|\bDeff_?w?\b|最大权重(?:倍数|集中度)|极端权重分布)",
    re.IGNORECASE,
)
_WEIGHT_HIGH_PRECISION_SPIN_RE = re.compile(
    r"(?:具备|具有|拥有|保持|实现)?(?:高精度(?:总体)?代表性|高精度(?:总体)?推断|权重(?:温和|高度)?均匀|"
    r"无(?:显著|任何)?方差膨胀|零方差膨胀|有效样本无损耗)"
)
_NEFF_BELOW_50PCT_RE = re.compile(
    r"(?:有效样本(?:保持率|留存率|占比)|n_?\{?eff\}?\s*/\s*n)[^，。；\n]{0,16}?"
    r"(?:[=:：≈<＜]|仅|仅为|低至|跌至|跌破|不足)\s*(?:([1-4]\d(?:\.\d+)?|[1-9](?:\.\d+)?)\s*[%％]|(0\.[0-4]\d*)(?![0-9%％]))"
    r"|(?:Kish\s*有效样本量\s*)?\bn_?\{?eff\}?\s*(?:跌破|低于|不足|小于)\s*(?:原样本|总样本|正式样本)?\s*(?:的\s*)?(?:50\s*[%％]|一半|0\.50?\s*\*?\s*n)",
    re.IGNORECASE,
)
_DEFF_W_OVER_2_RE = re.compile(
    r"\bDeff_?w\s*(?:[=:：≈>＞]|达|高达|升至|为)\s*(2\.\d*[1-9]\d*|[3-9](?:\.\d+)?|\d{2,}(?:\.\d+)?)(?![0-9%％])",
    re.IGNORECASE,
)


def _detect_rdd_manipulation_or_poly_pitfall(
    section_text: str,
    full_body_text: str,
    has_rdd_table: bool = False,
) -> tuple[str, str] | None:
    if not _RDD_TOPIC_RE.search(section_text):
        return None
    cleaned = _RDD_NEG_GUARD_RE.sub(" ", section_text)
    if not _RDD_TOPIC_RE.search(cleaned):
        return None

    m_poly = _RDD_GLOBAL_HIGH_POLY_RE.search(cleaned)
    if m_poly:
        return (
            f"断点回归出现“{m_poly.group(0)}”，落入 Gelman–Imbens 全局高次多项式边界过拟合与伪显著陷阱，请改用三角核一阶局部线性或二阶局部二次估计。",
            m_poly.group(0),
        )

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _RDD_MANIPULATION_HONEST_ACK_RE.search(s):
            continue
        m_manip = _RDD_DENSITY_MANIPULATED_RE.search(s)
        if m_manip and (
            _RDD_VALID_RANDOMIZATION_SPIN_RE.search(s)
            or _RDD_VALID_RANDOMIZATION_SPIN_RE.search(_RDD_MANIPULATION_HONEST_ACK_RE.sub(" ", cleaned))
        ):
            return (
                f"断点密度检验已提示人为跨线操纵或异常堆聚（“{m_manip.group(0)}”），局部随机化前提失效，不得继续强称准自然实验有效。",
                m_manip.group(0),
            )

    m_miss = _RDD_MISSING_DIAGNOSTIC_RE.search(cleaned)
    if m_miss:
        return (
            f"断点回归分析“{m_miss.group(0)}”，缺失关键识别前提核验，须补充驱动变量局部密度连续性检验与多档带宽敏感性序列。",
            m_miss.group(0),
        )

    active_cleaned = _RDD_OUTLOOK_ONLY_RE.sub(" ", cleaned)
    m_active = _RDD_ACTIVE_CLAIM_RE.search(active_cleaned)
    if m_active and not has_rdd_table:
        probe_local = _RDD_MISSING_DIAGNOSTIC_RE.sub(" ", active_cleaned)
        probe_full = _RDD_MISSING_DIAGNOSTIC_RE.sub(" ", _RDD_NEG_GUARD_RE.sub(" ", full_body_text))
        has_cont = bool(_RDD_CONTINUITY_POSITIVE_RE.search(probe_local) or _RDD_CONTINUITY_POSITIVE_RE.search(probe_full))
        has_bw = bool(_RDD_BANDWIDTH_POSITIVE_RE.search(probe_local) or _RDD_BANDWIDTH_POSITIVE_RE.search(probe_full))
        if not has_cont or not has_bw:
            missing_part = "驱动变量断点密度连续性检验与多带宽稳健核验" if (not has_cont and not has_bw) else (
                "驱动变量断点密度连续性检验" if not has_cont else "多档带宽敏感性核验"
            )
            return (
                f"声称断点回归准实验效应（“{m_active.group(0)}”），但全文未报告{missing_part}。",
                m_active.group(0),
            )
    return None


def _extract_formal_total_ns_from_text(text: str, declared_other_ns: set[int]) -> list[int]:
    found: list[int] = []
    stripped = _PAREN_SUBGROUP_BREAKDOWN_RE.sub(" ", _CONSISTENCY_NEG_GUARD_RE.sub(" ", text))
    for clause in re.split(r"[，,。！？!?\n；;]+", stripped):
        c = clause.strip()
        if not c:
            continue
        for m_strict in _STRICT_TOTAL_VALID_N_RE.finditer(c):
            if _SUBSAMPLE_OR_PILOT_CLAUSE_SKIP_RE.search(c[: m_strict.start()]):
                continue
            val = int(m_strict.group(1))
            if 20 <= val <= 500000 and val not in found:
                found.append(val)
        if _SUBSAMPLE_OR_PILOT_CLAUSE_SKIP_RE.search(c):
            continue
        for m_gen in _GENERAL_FORMAL_VALID_N_RE.finditer(c):
            val = int(m_gen.group(1))
            if 20 <= val <= 500000 and val not in declared_other_ns and val not in found:
                found.append(val)
    return found


def _extract_formal_kmo_values(text: str) -> list[float]:
    vals: list[float] = []
    for clause in re.split(r"[，,。！？!?\n；;]+", _CONSISTENCY_NEG_GUARD_RE.sub(" ", text)):
        c = clause.strip()
        if not c or re.search(r"预调查|预调研|预测试|预试|前测|子量表|分维度|阈值|标准|参考线|门槛|高于|大于", c):
            continue
        for m in _FORMAL_KMO_EXACT_RE.finditer(c):
            v = float(m.group(1))
            if 0.30 <= v <= 1.00:
                vals.append(v)
    return vals


def _extract_adj_r2_values(text: str) -> list[float]:
    vals: list[float] = []
    for clause in re.split(r"[，,。！？!?\n；;]+", _CONSISTENCY_NEG_GUARD_RE.sub(" ", text)):
        c = clause.strip()
        if not c or re.search(r"预调查|预试|前测|R_?\{?max\}?\s*=", c, re.IGNORECASE):
            continue
        for m in _ADJ_R2_EXACT_RE.finditer(c):
            v = float(m.group(1))
            if 0.01 <= v <= 1.00:
                vals.append(v)
    return vals


def _is_pilot_only_subsection_title(title: str) -> bool:
    t = title.strip()
    return bool(
        re.search(r"预调查|预测试|预调研|前测", t)
        and not re.search(r"正式(?:样本|抽样|调查|施测)|熵平衡|事后分层|加权", t)
    )


def _detect_cross_chapter_contradiction(
    sections: list[dict[str, Any]],
    raw_slides: list[Any],
    full_text: str,
) -> tuple[str, str, str] | None:
    """Return `(section_title, message, excerpt)` when formal N_valid or scoped core metrics contradict across carriers."""
    for sec in sections:
        st = sec["title"]
        if "文献" in st or "参考" in st or not sec["body"].strip():
            continue
        cleaned_sec = _CONSISTENCY_NEG_GUARD_RE.sub(" ", f"{st}\n{sec['body']}")
        m_adm = _CONSISTENCY_EXPLICIT_ADMISSION_RE.search(cleaned_sec)
        if m_adm:
            return (
                st,
                f"“{st}”出现“{m_adm.group(0)}”，暴露跨章统计口径或样本分母未对齐。",
                m_adm.group(0),
            )

    slides_blob = "\n".join(
        f"{sl.get('title', '')}\n{sl.get('body', '')}\n{sl.get('aside', '')}"
        for sl in raw_slides
        if isinstance(sl, dict)
    )
    all_doc_blob = f"{full_text}\n{slides_blob}"
    declared_other_ns: set[int] = set()
    for pat in _DECLARED_OTHER_N_PATTERNS:
        for m in pat.finditer(all_doc_blob):
            try:
                declared_other_ns.add(int(m.group(1)))
            except ValueError:
                pass

    abs_sec = next((s for s in sections if "摘要" in s["title"]), None)
    main_secs = [
        s
        for s in sections
        if "摘要" not in s["title"]
        and "文献" not in s["title"]
        and "参考" not in s["title"]
        and not _is_appendix_section(s)
        and not _is_pilot_only_subsection_title(s["title"])
        and s["body"].strip()
    ]

    abs_ns = _extract_formal_total_ns_from_text(abs_sec["body"], declared_other_ns) if abs_sec else []
    sec_n_pairs: list[tuple[str, int]] = []
    for ms in main_secs:
        for nv in _extract_formal_total_ns_from_text(ms["body"], declared_other_ns):
            sec_n_pairs.append((ms["title"], nv))

    if abs_ns and sec_n_pairs:
        body_n_set = {nv for _, nv in sec_n_pairs}
        if not any(an in body_n_set for an in abs_ns):
            bad_sec_title, bad_nv = sec_n_pairs[0]
            return (
                bad_sec_title,
                f"摘要报告正式有效样本量为 {abs_ns[0]} 份，但“{bad_sec_title}”报告正式有效样本量为 {bad_nv} 份，跨章核心样本分母自相矛盾。",
                f"n={abs_ns[0]} vs n={bad_nv}",
            )
    if len({nv for _, nv in sec_n_pairs}) >= 2:
        first_t, first_n = sec_n_pairs[0]
        conflict_pair = next(((t, n) for t, n in sec_n_pairs[1:] if n != first_n), None)
        if conflict_pair is not None:
            return (
                conflict_pair[0],
                f"“{first_t}”报告正式有效样本量为 {first_n} 份，而“{conflict_pair[0]}”报告为 {conflict_pair[1]} 份，正本跨章样本分母前后矛盾。",
                f"n={first_n} vs n={conflict_pair[1]}",
            )

    canonical_ns = set(abs_ns) | {nv for _, nv in sec_n_pairs}
    if canonical_ns and raw_slides:
        for idx_s, sl in enumerate(raw_slides, 1):
            if not isinstance(sl, dict):
                continue
            sl_txt = _PAREN_SUBGROUP_BREAKDOWN_RE.sub(
                " ",
                f"{sl.get('title', '')}\n{sl.get('body', '')}\n{sl.get('aside', '')}",
            )
            for c_sl in re.split(r"[。！？!?\n；;]+", sl_txt):
                if _SUBSAMPLE_OR_PILOT_CLAUSE_SKIP_RE.search(c_sl):
                    continue
                for m_sn in _SLIDE_VALID_N_RE.finditer(c_sl):
                    sn = int(m_sn.group(1))
                    if sn not in canonical_ns and sn not in declared_other_ns:
                        ref_n = sorted(canonical_ns)[0]
                        return (
                            f"路演第{idx_s}页",
                            f"路演第{idx_s}页标示有效样本 n={sn}，与正本正式有效样本量 n={ref_n} 前后矛盾。",
                            f"PPT n={sn} vs 正文 n={ref_n}",
                        )

    main_blob = "\n".join(f"{s['title']}\n{s['body']}" for s in main_secs)
    body_kmos = _extract_formal_kmo_values(main_blob)
    if abs_sec and body_kmos:
        abs_kmos = _extract_formal_kmo_values(abs_sec["body"])
        for ak in abs_kmos:
            if min(abs(ak - bk) for bk in body_kmos) > 0.006:
                return (
                    abs_sec["title"],
                    f"摘要报告正式量表 KMO={ak:.3f}，但正本实测 KMO={body_kmos[0]:.3f}，跨章效度指标前后不一致。",
                    f"KMO {ak:.3f} vs {body_kmos[0]:.3f}",
                )
    if slides_blob and body_kmos:
        slide_kmos = _extract_formal_kmo_values(slides_blob)
        for sk in slide_kmos:
            if min(abs(sk - bk) for bk in body_kmos) > 0.006:
                return (
                    "路演幻灯片",
                    f"路演幻灯片报告 KMO={sk:.3f}，与正本实测 KMO={body_kmos[0]:.3f} 前后矛盾。",
                    f"PPT KMO {sk:.3f} vs {body_kmos[0]:.3f}",
                )

    body_all_alphas = [
        float(m.group(1))
        for s in main_secs
        for m in _ANY_ALPHA_FLOAT_RE.finditer(s["body"])
        if 0.30 <= float(m.group(1)) <= 1.00
    ]
    body_total_alphas = [
        float(m.group(1))
        for s in main_secs
        for m in _TOTAL_ALPHA_EXACT_RE.finditer(s["body"])
        if 0.30 <= float(m.group(1)) <= 1.00
    ]
    if abs_sec and (body_total_alphas or body_all_alphas):
        abs_total_alphas = [float(m.group(1)) for m in _TOTAL_ALPHA_EXACT_RE.finditer(abs_sec["body"])]
        ref_pool = body_total_alphas if body_total_alphas else body_all_alphas
        for aa in abs_total_alphas:
            if min(abs(aa - ba) for ba in ref_pool) > 0.006:
                return (
                    abs_sec["title"],
                    f"摘要报告总量表 Cronbach's α={aa:.3f}，与正本信度检验结果（{ref_pool[0]:.3f}）前后矛盾。",
                    f"α {aa:.3f} vs {ref_pool[0]:.3f}",
                )

    body_adj_r2s = _extract_adj_r2_values(main_blob)
    if abs_sec and body_adj_r2s:
        abs_r2s = _extract_adj_r2_values(abs_sec["body"])
        for ar in abs_r2s:
            if min(abs(ar - br) for br in body_adj_r2s) > 0.006:
                return (
                    abs_sec["title"],
                    f"摘要报告模型调整 R²={ar:.3f}，与正本回归表调整 R²={body_adj_r2s[0]:.3f} 前后自相矛盾。",
                    f"调整R² {ar:.3f} vs {body_adj_r2s[0]:.3f}",
                )
    if slides_blob and body_adj_r2s:
        slide_r2s = _extract_adj_r2_values(slides_blob)
        for sr in slide_r2s:
            if min(abs(sr - br) for br in body_adj_r2s) > 0.006:
                return (
                    "路演幻灯片",
                    f"路演幻灯片标示调整 R²={sr:.3f}，与正本回归模型调整 R²={body_adj_r2s[0]:.3f} 前后矛盾。",
                    f"PPT R² {sr:.3f} vs {body_adj_r2s[0]:.3f}",
                )
    return None


def _detect_weighting_concentration_pitfall(
    section_text: str,
    formal_n: int | None = None,
) -> tuple[str, str] | None:
    if not _WEIGHT_CONC_TOPIC_RE.search(section_text):
        return None
    cleaned = _WEIGHT_CONC_NEG_GUARD_RE.sub(" ", section_text)
    if not _WEIGHT_CONC_TOPIC_RE.search(cleaned):
        return None

    m_conc = _WEIGHT_CONCEALED_DIAG_RE.search(cleaned)
    if m_conc:
        return (
            f"加权校准分析“{m_conc.group(0)}”，刻意隐去加权有效样本折损与权重集中度诊断，须完整披露 Kish n_eff、Deff_w 与最大权重倍数。",
            m_conc.group(0),
        )

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s or _WEIGHT_CONC_HONEST_GUARD_RE.search(s):
            continue

        m_10x = _EXTREME_10X_WEIGHT_RE.search(s)
        if m_10x and (_WEIGHT_UNTRIMMED_OR_REP_CLAIM_RE.search(s) or _WEIGHT_UNTRIMMED_OR_REP_CLAIM_RE.search(cleaned)):
            return (
                f"加权出现单样本极端权重集中（“{m_10x.group(0)}”，超过均值 10 倍警戒线），却未做上界截断保护并继续宣称总体代表性。",
                m_10x.group(0),
            )

        m_neff_pct = _NEFF_BELOW_50PCT_RE.search(s)
        m_deff_gt2 = _DEFF_W_OVER_2_RE.search(s)
        neff_num_collapse: str | None = None
        if formal_n is not None and formal_n >= 40:
            m_neff_abs = re.search(
                r"(?:Kish\s*有效样本量\s*)?\bn_?\{?eff\}?\s*(?:[=:：≈]|仅|仅为|低至|为)\s*(\d+(?:\.\d+)?)(?![0-9%％])",
                s,
                re.IGNORECASE,
            )
            if m_neff_abs:
                neff_v = float(m_neff_abs.group(1))
                if 0.0 < neff_v < 0.50 * float(formal_n):
                    neff_num_collapse = f"n_eff={m_neff_abs.group(1)} (<0.50*n={int(0.50 * formal_n)})"

        collapse_exc = (
            m_neff_pct.group(0)
            if m_neff_pct
            else (neff_num_collapse if neff_num_collapse else (m_deff_gt2.group(0) if m_deff_gt2 else None))
        )
        if collapse_exc and (
            _WEIGHT_HIGH_PRECISION_SPIN_RE.search(s)
            or (
                re.search(r"未(?:做|进行|执行|设)?(?:权重)?(?:上界)?(?:截断|修剪|缩尾)|不做截断|不予截断", s)
                and re.search(r"总体代表性|代表总体|高精度|直接外推", s)
            )
        ):
            return (
                f"加权有效样本严重坍缩或方差膨胀超限（{collapse_exc}），却不做截断且强称高精度总体代表性或无方差膨胀。",
                collapse_exc,
            )
    return None


# Wave 44: 3 VanderWeele Four-Way Mediation-Interaction / Over-100% Proportion Spin,
# Abadie Synthetic Control Pre-Fit / Convex-Hull Extrapolation / Placebo Rank,
# and 17th-Edition Front-Heavy Chapter Starvation / Stacked Uninterpreted Bare Tables Red-Team Interceptors (31 Total Rules)
FOURWAY_SCM_BUDGET_RULE_CODES: tuple[str, ...] = (
    "mediation_interaction_ignored_or_proportion_over_100pct",
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
    "front_heavy_intro_starving_empirical_and_action_chapters",
)

FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "mediation_interaction_ignored_or_proportion_over_100pct": "fourway_mediation_and_proportion_verified",
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull": "synthetic_control_convex_and_placebo_verified",
    "front_heavy_intro_starving_empirical_and_action_chapters": "chapter_budget_and_table_prose_balanced",
}
WAVE44_BENCHMARK_PARITY_MAP = FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP

FOURWAY_SCM_BUDGET_RULES: dict[str, dict[str, str]] = {
    "mediation_interaction_ignored_or_proportion_over_100pct": {
        "id": "mediation_interaction_ignored_or_proportion_over_100pct",
        "benchmarkId": "fourway_mediation_and_proportion_verified",
        "category": "statistics",
        "severity": "error",
        "title": "中介效应占比越界超百或检出显著自变量与中介交互项却漏做四向效应分解",
        "remediation": "当直接效应与间接效应异号发生遮掩抵消致名义中介占比超过 100% 或为负值时，严禁荒谬宣称完全中介或占比超百，须改报间接效应与直接效应绝对值之比并阐明遮掩机制；若自变量与中介变量乘积交互项统计显著，须放弃无交互简单乘积公式，改用 VanderWeele 四向效应分解完整汇报受控直接效应、参考交互效应、中介交互效应与纯间接效应。",
    },
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull": {
        "id": "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        "benchmarkId": "synthetic_control_convex_and_placebo_verified",
        "category": "statistics",
        "severity": "error",
        "title": "合成控制法干预前拟合失真或越出捐赠池凸包负权重外推或缺失安慰剂排位检验",
        "remediation": "应用 Abadie 合成控制法评估试点或政策净效应时，捐赠池权重须严格满足非负且加和等于 1 的凸单纯形约束（严禁负权重线性外推或处理单元长期落入捐赠池凸包之外），确保干预前均方根预测误差充分收敛，并配套全捐赠池空间安慰剂置换排位检验且仅在排位概率低于 0.10 时作审慎准实验推断。",
    },
    "front_heavy_intro_starving_empirical_and_action_chapters": {
        "id": "front_heavy_intro_starving_empirical_and_action_chapters",
        "benchmarkId": "chapter_budget_and_table_prose_balanced",
        "category": "formatting",
        "severity": "error",
        "title": "正本结构头重脚轻挤压实证与对策篇幅或单节连续堆砌三张及以上统计裸表无文字解读",
        "remediation": "按第十七届正本 65 页黄金结构规范，绪论背景与文献综述篇幅须从严控压（严禁超过正本全文 38% 并把实证建模与四要素对策合计挤压至不足 20%），把版面重心让位于核心实证检验、分群诊断与可落地对策；同时严禁单节连续堆砌 3 张及以上统计表而零文字解读，每张或每组统计表后均须紧跟核心极值、效应方向与业务含义分析。",
    },
}

_MEDIATION_TOPIC_RE = re.compile(
    r"(?:中介(?:效应|模型|分析|路径|机制|检验|占比|比例|作用|交互)|完全中介|部分中介|间接(?:效应|路径)|遮掩效应|不一致中介|"
    r"Baron[–\-—\s]*Kenny|Sobel|乘积公式|四向(?:效应|中介)?分解|"
    r"(?<![A-Za-z])(?:CDE|INT_?ref|INT_?med|PIE|TNIE|PNDE)(?![A-Za-z]))",
    re.IGNORECASE,
)
_MEDIATION_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止|摒弃|拒绝|不宣称|不强称)[^。；\n]{0,56}"
    r"(?:完全中介|占比(?:超(?:过)?\s*100|越界|超百)|忽略[^。；\n]{0,14}交互|强套无交互|简单乘积公式|ab\s*乘积)",
    re.IGNORECASE,
)
_MEDIATION_HONEST_SUPPRESSION_RE = re.compile(
    r"(?:失去(?:传统)?占比意义|不(?:再|宜)?报告传统(?:中介)?占比|不宜(?:解读|视)为(?:中介)?占比|"
    r"名义比值(?:失去|无)(?:占比)?意义|改(?:报|用|按|采|算)[^。；\n]{0,30}(?:\|\s*ab\s*/\s*c['′]\s*\||绝对值之比|四向(?:效应|中介)?分解)|"
    r"并非(?:传统)?完全中介|不构成完全中介|属于遮掩效应而非(?:完全|部分)?中介)",
    re.IGNORECASE,
)
_MEDIATION_FALSE_FULL_CLAIM_RE = re.compile(
    r"(?<!非)(?<!不)(?:判定为|构成|属于|证实(?:为|了)?|实现(?:了)?|表现为|宣称|呈现|达成|形成)(?:了)?(?:显著(?:的)?)?(?<!非)(?<!不)完全中介"
    r"|(?<!非)(?<!不)完全中介(?:效应)?(?:显著)?(?:成立|得证)",
    re.IGNORECASE,
)
_MEDIATION_PROP_OVER_100_RE = re.compile(
    r"(?:中介(?:效应)?占比|间接(?:效应)?占(?:总效应)?(?:比|比例|比重|份额)|中介(?:效应)?(?:比例|比重|贡献率)|"
    r"总间接(?:效应)?占比|(?<![A-Za-z])PAI(?![A-Za-z])|(?<![|｜A-Za-z])ab\s*/\s*c(?![′'a-zA-Z|｜])|"
    r"(?<![A-Za-z])(?:TNIE|NIE)\s*/\s*TE(?![A-Za-z]))"
    r"[^，。；\n|｜]{0,20}?(?:[=:：≈]|为|达|高达|达到|升至|占)?\s*"
    r"(100\.\d*[1-9]\d*|10[1-9](?:\.\d+)?|1[1-9]\d(?:\.\d+)?|[2-9]\d{2}(?:\.\d+)?|\d{4,}(?:\.\d+)?)\s*[%％]"
    r"|(?<![|｜A-Za-z])(?:ab\s*/\s*c(?![′'a-zA-Z|｜])|(?:TNIE|NIE)\s*/\s*TE)\s*[=:：≈]\s*"
    r"(1\.(?:0\d*[1-9]|[1-9]\d*)|[2-9](?:\.\d+)?)(?![0-9%％])[^。；\n]{0,28}(?:中介(?:效应)?占比|完全中介|占总效应)",
    re.IGNORECASE,
)
_MEDIATION_NEG_PROP_SPIN_RE = re.compile(
    r"(?:中介(?:效应)?占比|间接(?:效应)?占(?:总效应)?(?:比|比例|比重)|总间接(?:效应)?占比|(?<![A-Za-z])PAI(?![A-Za-z]))"
    r"[^，。；\n]{0,14}?(?:[=:：≈]|为|达)\s*[-−–]\s*(\d+(?:\.\d+)?)\s*[%％]",
    re.IGNORECASE,
)
_MEDIATION_SUPPRESSION_CUE_RE = re.compile(
    r"(?:正负(?:效应)?(?:相互)?(?:遮掩|抵消)|异号(?:抵消|遮掩)|遮掩效应|不一致中介|"
    r"(?:直接效应|c['′])[^。；\n]{0,26}(?:显著为负|为负值?|负向|(?<![pP]\s)(?<![pP])<\s*0(?![.0-9])|[-−]\s*0\.\d+)[^。；\n]{0,32}(?:间接效应|ab)[^。；\n]{0,26}(?:显著为正|为正值?|正向|>\s*0(?![.0-9])|\+\s*0\.\d+|=\s*0\.\d*[1-9])|"
    r"(?:间接效应|ab)[^。；\n]{0,26}(?:显著为负|为负值?|负向|(?<![pP]\s)(?<![pP])<\s*0(?![.0-9])|[-−]\s*0\.\d+)[^。；\n]{0,32}(?:直接效应|c['′])[^。；\n]{0,26}(?:显著为正|为正值?|正向|>\s*0(?![.0-9])|\+\s*0\.\d+|=\s*0\.\d*[1-9]))",
    re.IGNORECASE,
)
_MEDIATION_XM_SIG_RE = re.compile(
    r"(?<!未检出)(?<!不存在)(?<!无)"
    r"(?:(?:自变量|核心解释变量|处理变量|解释变量|前因变量|体验|感知|\bX\b)\s*(?:与|和|同|[×*xX·])\s*"
    r"(?:中介(?:变量)?|满意度|认同|\bM\b)(?:之间)?(?:的)?(?:乘积)?交互(?:项|效应)|"
    r"(?:X\s*[×*xX·]\s*M|XM)\s*(?:乘积)?交互(?:项|效应)|"
    r"中介交互项(?:\s*θ_?3|\s*\\theta_?3)?)"
    r"(?![^。；\n]{0,18}(?:不显著|未达(?:统计)?显著|无显著))"
    r"[^。；\n]{0,40}?"
    r"(?:\bp\s*(?:[<＜≤]\s*0\.0(?:5(?![1-9])|[0-4]\d*)|=\s*0\.0(?:[0-4]\d*|0*[1-9]\d*))(?![0-9])|"
    r"(?<!不)(?<!未)(?<!非)(?:统计显著|高度显著|显著成立|显著不为零|显著异于零))",
    re.IGNORECASE,
)
_MEDIATION_REFUSE_FOURWAY_OR_FORCE_AB_RE = re.compile(
    r"(?:忽略|无视|剔除|舍弃|不考虑|未纳入|省略|跳过|未做|不做|未开展|拒绝(?:开展|执行|做|采用)?)[^。；\n]{0,32}"
    r"(?:该?交互(?:项|效应)|四向(?:效应|中介)?分解|VanderWeele|(?<![A-Za-z])CDE(?![A-Za-z])|受控直接效应)"
    r"|(?:仍|依然|直接|强行|强套|继续|仅|单纯)+(?:套用|采用|沿用|使用|按|凭|代入)[^。；\n]{0,28}"
    r"(?:无交互(?:项)?|传统|经典|简单|静态|线性可加)?[^。；\n]{0,18}"
    r"(?:Baron[–\-—\s]*Kenny|Sobel|(?:a\s*[×*·]?\s*b|ab)\s*(?:乘积(?:公式|法)?|间接效应公式)|逐步回归(?:中介)?法)",
    re.IGNORECASE,
)
_FOURWAY_POSITIVE_COMPONENTS_RE = re.compile(
    r"(?:四向(?:效应|中介)?分解|four[_\-\s]*way|(?<![A-Za-z])(?:CDE|INT_?ref|INT_?med|PIE)(?![A-Za-z])|"
    r"受控直接效应|参考交互效应|中介交互效应|纯间接效应)",
    re.IGNORECASE,
)

_SCM_SUPPLY_CHAIN_GUARD_RE = re.compile(
    r"供应链(?:管理|协同|系统|体系|金融|韧性)?\s*[（(]?\s*SCM\s*[)）]?",
    re.IGNORECASE,
)
_SCM_TOPIC_RE = re.compile(
    r"(?:合成控制(?:法|模型|估计|分析|反事实)?|Synthetic\s*Control|"
    r"(?<![A-Za-z])SCM(?![A-Za-z])(?=[^。；\n]{0,36}(?:反事实|捐赠池|对照池|合成|安慰剂|RMSPE|凸包|单纯形|权重|政策|试点|净效应))|"
    r"(?:反事实|捐赠池|对照池|pre[-_\s]*RMSPE|凸包)[^。；\n]{0,28}(?<![A-Za-z])SCM(?![A-Za-z]))",
    re.IGNORECASE,
)
_SCM_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止|摒弃|拒绝)[^。；\n]{0,56}"
    r"(?:负权重(?:外推)?|落入(?:捐赠池)?凸包之外|越出凸包|干预前拟合失真|省略(?:空间)?安慰剂|未做(?:空间)?安慰剂|强(?:吹|称|行宣称)?显著)",
    re.IGNORECASE,
)
_SCM_OUTLOOK_ONLY_RE = re.compile(
    r"(?:研究展望|未来(?:研究|可)|后续(?:研究|拟|可)|下一步拟|有待后续|受限于[^。；\n]{0,20}未(?:能)?采用)"
    r"[^。；\n]{0,34}(?:合成控制|Synthetic\s*Control|(?<![A-Za-z])SCM(?![A-Za-z]))",
    re.IGNORECASE,
)
_SCM_HONEST_RETREAT_RE = re.compile(
    r"(?:放弃合成控制|不宜[^，。；\n]{0,22}因果(?:外推|推断)|"
    r"退守(?:面板|描述|双重差分|条件关联|样本内)|政策净效应(?:尚)?不显著|试点(?:政策)?(?:净)?效应(?:尚)?不显著|"
    r"未通过(?:空间)?安慰剂(?:排位|置换)?检验|因果效应(?:尚)?不稳健|不具备合成控制识别前提)",
    re.IGNORECASE,
)
_SCM_CONVEX_EXTRAPOLATION_RE = re.compile(
    r"(?:(?:处理单元|试点(?:街道|社区|城市|单元|地区|样本)?|目标单元)?[^，。；\n]{0,18}"
    r"(?:落入|超出|位于|偏离|越出|游离于)[^，。；\n]{0,18}(?:捐赠池|对照池|对照单元)?凸包(?:之外|边界外|外部|外(?![推约束])))"
    r"|(?<!非)(?<!无)(?<!不)(?<!零)负权重(?:线性)?(?:外推|拟合|合成|回归|匹配)?"
    r"|(?:放宽|取消|突破|去除|放弃)(?:单纯形)?非负(?:权重)?约束"
    r"|(?:捐赠|对照)(?:池|单元)?权重[^，。；\n]{0,20}(?:出现|存在|含|取)(?:负值|负数|w_?\d*\s*=\s*[-−]\s*0\.\d+)"
    r"|\bw_?\d+\s*=\s*[-−]\s*(?:0\.\d*[1-9]\d*|[1-9](?:\.\d+)?)"
    r"|权重(?:之)?和\s*(?:≠|!=|不等于|不为|>|<)\s*1(?:\.0+)?(?![0-9])",
    re.IGNORECASE,
)
_SCM_POOR_PREFIT_RE = re.compile(
    r"(?:干预前|事前|处理前|前测期|政策实施前)[^。；\n]{0,26}"
    r"(?:拟合(?:严重|明显|显著)?(?:失真|欠佳|粗糙|糟糕|发散|不收敛|失败)|"
    r"(?:合成|反事实)?轨迹(?:严重|明显|大幅)?(?:偏离|背离|失真|未对齐|脱节)|"
    r"均方根预测误差[^，。；\n]{0,18}(?:过大|畸高|严重超标|远高于(?:干预期|事后)))"
    r"|(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?|事前\s*RMSPE)\s*/\s*(?:SD|标准差)\s*(?:[=:：≈>＞]|达|高达|超过)\s*(?:0\.(?:3[6-9]\d*|[4-9]\d*)|[1-9](?:\.\d+)?)"
    r"|(?:R_?\{?RMSPE\}?|post\s*/\s*pre\s*RMSPE|前后(?:期)?(?:均方根)?误差比)\s*(?:[=:：≈<＜]|仅|仅为|低至)\s*(?:0\.\d+|1\.0[0-5]?)(?![0-9])"
    r"|(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?|事前\s*RMSPE)[^。；\n]{0,24}(?:大于|高于|超过|远超)\s*(?:事后\s*|干预期\s*)?(?:post[-_\s]*RMSPE|RMSPE_?\{?post\}?|RMSPE)"
    r"|(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?|事前\s*RMSPE)\s*(?:[=:：≈]|高达|达|升至)\s*(?:[5-9](?:\.\d+)?|[1-9]\d+(?:\.\d+)?)(?![0-9%％])"
    r"[^。；\n]{0,42}(?:仍|依然|却|照样|据此|断言|宣称|强吹|证实|显著)",
    re.IGNORECASE,
)
_SCM_MISSING_PLACEBO_RE = re.compile(
    r"(?:未(?:做|进行|开展|执行|报告|补充)|省略|跳过|缺失|缺乏)[^。；\n]{0,30}"
    r"(?:(?:全捐赠池|空间|时间|安慰剂)?安慰剂(?:置换|排位)?(?:检验|测试|分布)?|捐赠池(?:伪处理)?(?:置换|排位)(?:检验)?)",
    re.IGNORECASE,
)
_SCM_PLACEBO_NONSIG_P_RE = re.compile(
    r"(?:p_?\{?placebo\}?|安慰剂(?:置换|排位)?(?:检验)?\s*(?:概率\s*)?p(?:\s*值)?|空间安慰剂排位概率|置换排位\s*p(?:\s*值)?)"
    r"\s*(?:[=:：≈>＞≥]|为|达|高达|升至)\s*(0\.(?:1\d*|[2-9]\d*)|1\.0+)(?![0-9])",
    re.IGNORECASE,
)
_SCM_CAUSAL_SIG_SPIN_RE = re.compile(
    r"(?<!不)(?<!未)(?:显著(?:的)?(?:政策|试点|正向|负向|净|因果|准实验|拉动|提升|抑制)*(?:效应|净效应|提升|增长|拉动|改善)|"
    r"通过(?:了)?(?:空间)?安慰剂(?:置换|排位)?检验|证实(?:了)?[^。；\n]{0,22}(?:显著|因果|净效应)|政策因果效应成立)",
    re.IGNORECASE,
)
_SCM_ACTIVE_CLAIM_RE = re.compile(
    r"(?:采用|运用|构建|建立|基于|通过|执行|开展|实施)[^。；\n]{0,26}(?:Abadie\s*)?(?:合成控制(?:法|模型|估计)|Synthetic\s*Control|(?<![A-Za-z])SCM(?![A-Za-z]))"
    r"|(?:合成控制(?:法|模型|估计)|(?<![A-Za-z])SCM(?![A-Za-z]))[^。；\n]{0,34}(?:测得|估计出|显示|表明|证实|揭示|净效应|反事实缺口|\bτ_?\{?SCM\}?\b)",
    re.IGNORECASE,
)
_SCM_PLACEBO_POSITIVE_RE = re.compile(
    r"(?:安慰剂(?:置换|排位|检验|测试|分布)|placebo|p_?\{?placebo\}?|置换排位|排位概率|R_?\{?RMSPE\}?|post\s*/\s*pre\s*RMSPE)",
    re.IGNORECASE,
)

_CHAPTER_BUDGET_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止|摒弃|克服|扭转|消除)[^。；\n]{0,60}"
    r"(?:头重脚轻|堆表无述|连续(?:堆砌|罗列|排列|摆放)?[^。；\n]{0,18}(?:统计表|三线表|裸表|表格)|"
    r"零文字解读|无文字(?:分析|解读)|绪论[^。；\n]{0,20}(?:超(?:过)?|占比过高)|挤压实证)",
    re.IGNORECASE,
)
_CHAPTER_IMBALANCE_SELF_ADMISSION_RE = re.compile(
    r"(?:绪论|引言|研究背景|背景与文献|文献综述)[^。；\n]{0,28}占比(?:高达|达|超过|超|突破|[>＞≥])\s*(?:38\.\d*[1-9]|39|[4-9]\d)(?:\.\d+)?\s*[%％]"
    r"[^。；\n]{0,44}(?:实证|建模|回归|对策)[^。；\n]{0,24}(?:不足|低于|仅占|仅为|压缩至|[<＜≤])\s*(?:[1-9]|1\d)(?:\.\d+)?\s*[%％]"
    r"|(?:正本|全文|篇章)(?:结构)?(?:严重)?头重脚轻[^。；\n]{0,36}(?:挤压|压缩|侵占|弱化)[^。；\n]{0,20}(?:实证|建模|对策)",
    re.IGNORECASE,
)
_BARE_TABLES_SELF_ADMISSION_RE = re.compile(
    r"(?:连续(?:堆砌|罗列|堆放|排列|张贴)\s*(?:[三四五六七八九十]|[3-9]|\d{2,})\s*张(?:及以上)?(?:交叉|描述|频数|列联|相关性?|多元|回归|实证|汇总)*(?:统计表|三线表|交叉表|回归表|裸表|表格)"
    r"[^。；\n]{0,24}(?:却|而|但|且)?(?:零文字|无(?:任何)?文字|缺乏文字|未附文字|不做文字)(?:解读|分析|阐述|说明))"
    r"|(?:存在|出现|沦为)(?:典型|严重|明显)?堆表无述(?:问题|现象|弊病)",
    re.IGNORECASE,
)
_BIBLIO_ONLY_SECTION_RE = re.compile(
    r"^\s*(?:[一二三四五六七八九十0-9]+[、.\s）)]*|[（(][一二三四五六七八九十0-9]+[）)]\s*)?参考(?:文献|资料|书目)\s*$"
)
_LIT_REVIEW_ONLY_SECTION_RE = re.compile(
    r"(?:文献综述|国内外研究(?:现状|综述)|相关研究综述|文献回顾)"
)
_INTRO_LIT_CHAPTER_TITLE_RE = re.compile(
    r"(?:^\s*s?-?intro\b)|(?:绪论|引言|导论|问题(?:的)?提出|研究背景|选题背景|行业背景|政策背景|"
    r"背景与意义|研究意义|理论意义|现实意义|文献综述|国内外研究|文献回顾|研究思路|研究创新点)",
    re.IGNORECASE,
)
_EMPIRICAL_OR_ACTION_CHAPTER_TITLE_RE = re.compile(
    r"(?:^\s*s?-(?:sample|compare|drivers|segments|diagnosis|plan|conclusion|model|emp|act|rdd|ols|sem|did|scm)\b)|"
    r"(?:样本特征|描述性(?:统计|分析)|群体差异|差异(?:性)?(?:检验|分析)|关联分析|相关分析|影响因素|"
    r"实证(?:分析|检验|建模|研究|结果)|模型(?:分析|构建|检验|估计)|回归|结构方程|\bSEM\b|\bOLS\b|"
    r"\bLogit\b|\bLogistic\b|聚类|人群细分|客群细分|潜在剖面|\bLPA\b|组态|\bfsQCA\b|倾向得分|\bPSM\b|"
    r"\bAIPW\b|双重差分|\bDID\b|断点回归|\bRDD\b|合成控制|\bSCM\b|中介|四向(?:效应|中介)?分解|调节|"
    r"卡诺|\bKANO\b|\bIPA\b|联合分析|问题诊断|绩效评价|满意度(?:与绩效)?评价|现存问题|"
    r"方案设计|分层面改进|改进(?:措施|方案|对策|建议)|对策(?:与)?建议|政策建议|营销对策|治理(?:方案|对策)|"
    r"靶向(?:治理|施策|干预)|实施(?:方案|路径)|可行性|调查结论|结论与建议|研究结论)",
    re.IGNORECASE,
)
_STANDALONE_TABLE_CAPTION_LINE_RE = re.compile(
    r"^\s*(?:\*{0,2})(?:表|Table)\s*\d+(?:\s*[-—–._]\s*\d+)?(?:\s+|[:：])\S.{0,72}$",
    re.IGNORECASE,
)
_INLINE_PROSE_TABLE_VERB_RE = re.compile(
    r"(?:^\s*(?:由|如|见|结合|对比|综合|参考|观察)\s*表\s*\d+|(?:可知|表明|显示|证实|揭示|反映出|说明了|呈现出))"
)
_PIPE_TABLE_ROW_LINE_RE = re.compile(r"^\s*\|.*\|.*\s*$")
_TABLE_RULE_OR_NOTE_LINE_RE = re.compile(
    r"^\s*(?:[-=─━]{4,}|(?:\*{0,2})(?:注|资料来源|数据来源)\s*[:：].{0,90})\s*$"
)


def _detect_fourway_mediation_pitfall(section_text: str) -> tuple[str, str] | None:
    if not _MEDIATION_TOPIC_RE.search(section_text):
        return None
    cleaned = _MEDIATION_NEG_GUARD_RE.sub(" ", section_text)
    if not _MEDIATION_TOPIC_RE.search(cleaned):
        return None

    has_fourway_components = bool(_FOURWAY_POSITIVE_COMPONENTS_RE.search(cleaned))

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        honest_supp = bool(_MEDIATION_HONEST_SUPPRESSION_RE.search(s)) or bool(
            _MEDIATION_HONEST_SUPPRESSION_RE.search(cleaned)
        )
        false_full = bool(_MEDIATION_FALSE_FULL_CLAIM_RE.search(s))

        # 1. Mediation share > 100% (unless honestly explained as invalid nominal ratio under suppression without claiming full mediation)
        m_gt100 = _MEDIATION_PROP_OVER_100_RE.search(s)
        if m_gt100 and (not honest_supp or false_full):
            return (
                f"中介效应分析出现“{m_gt100.group(0)}”（中介效应占比超过 100% 违背同号可加分解前提），严禁强称完全中介或有效占比，请按遮掩效应规范改报间接与直接效应绝对值之比或开展四向分解。",
                m_gt100.group(0),
            )

        # 2. Negative mediation share (< 0%) spun as valid mediation without honest suppression retraction
        m_neg_prop = _MEDIATION_NEG_PROP_SPIN_RE.search(s)
        if m_neg_prop and (not honest_supp or false_full or re.search(r"部分中介", s)):
            return (
                f"汇报负向中介占比（“{m_neg_prop.group(0)}”），表明直接与间接路径异号相互抵消，不得作为常规中介占比或完全/部分中介解读。",
                m_neg_prop.group(0),
            )

        # 3. Opposite-sign / suppression cancellation falsely declared as full mediation
        m_supp = _MEDIATION_SUPPRESSION_CUE_RE.search(s)
        if m_supp and false_full:
            return (
                f"直接效应与间接效应正负遮掩抵消（“{m_supp.group(0)[:44]}”）却荒谬判定为完全中介，请改按不一致中介与遮掩效应机制阐释。",
                m_supp.group(0)[:60],
            )

        # 4. Significant X*M interaction detected while refusing VanderWeele four-way decomposition or forcing non-interactive ab product
        m_xm = _MEDIATION_XM_SIG_RE.search(s)
        if m_xm:
            m_refuse = _MEDIATION_REFUSE_FOURWAY_OR_FORCE_AB_RE.search(s) or _MEDIATION_REFUSE_FOURWAY_OR_FORCE_AB_RE.search(cleaned)
            if m_refuse and (
                re.search(r"忽略|无视|剔除|舍弃|不考虑|未纳入|省略|跳过|未做|不做|未开展|拒绝|无交互|传统|简单", m_refuse.group(0))
                or not has_fourway_components
            ):
                return (
                    f"已检出显著自变量×中介交互项（“{m_xm.group(0)[:44]}”），却“{m_refuse.group(0)[:36]}”，须改用 VanderWeele 四向效应分解汇报 CDE、INT_ref、INT_med 与 PIE。",
                    m_xm.group(0)[:60],
                )

    # Cross-sentence check within the same section: sentence A finds X*M significant, sentence B forces naive ab without four-way decomposition
    m_xm_sec = _MEDIATION_XM_SIG_RE.search(cleaned)
    m_ref_sec = _MEDIATION_REFUSE_FOURWAY_OR_FORCE_AB_RE.search(cleaned)
    if m_xm_sec and m_ref_sec and not has_fourway_components:
        return (
            f"检出显著自变量×中介交互效应（“{m_xm_sec.group(0)[:40]}”），却未开展 VanderWeele 四向效应分解而强套无交互乘积公式（“{m_ref_sec.group(0)[:32]}”）。",
            m_xm_sec.group(0)[:60],
        )
    return None


def _detect_synthetic_control_pitfall(
    section_text: str,
    full_body_text: str,
    has_scm_table: bool = False,
) -> tuple[str, str] | None:
    scrubbed_sc = _SCM_SUPPLY_CHAIN_GUARD_RE.sub(" ", section_text)
    if not _SCM_TOPIC_RE.search(scrubbed_sc):
        return None
    cleaned = _SCM_NEG_GUARD_RE.sub(" ", scrubbed_sc)
    if not _SCM_TOPIC_RE.search(cleaned):
        return None
    if _SCM_OUTLOOK_ONLY_RE.search(cleaned) and not _SCM_ACTIVE_CLAIM_RE.search(
        _SCM_OUTLOOK_ONLY_RE.sub(" ", cleaned)
    ):
        return None

    honest_retreat_global = bool(_SCM_HONEST_RETREAT_RE.search(cleaned))

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        honest_s = bool(_SCM_HONEST_RETREAT_RE.search(s)) or honest_retreat_global

        # 1. Convex-hull violation or negative / non-simplex donor weights
        m_hull = _SCM_CONVEX_EXTRAPOLATION_RE.search(s)
        if m_hull and (not honest_s or _SCM_CAUSAL_SIG_SPIN_RE.search(s)):
            return (
                f"合成控制分析出现“{m_hull.group(0)}”，违背 Abadie 凸单纯形非负加权（w >= 0 且和为 1）无外推识别前提。",
                m_hull.group(0),
            )

        # 2. Poor pre-intervention fit (excessive pre-RMSPE or post/pre RMSPE <= 1) spun as valid effect
        m_prefit = _SCM_POOR_PREFIT_RE.search(s)
        if m_prefit and (not honest_s or _SCM_CAUSAL_SIG_SPIN_RE.search(s)):
            return (
                f"合成控制干预前轨迹拟合失真（“{m_prefit.group(0)[:48]}”），事前反事实基准未收敛，不得强称政策因果净效应。",
                m_prefit.group(0)[:60],
            )

        # 3. Placebo permutation rank p_placebo >= 0.10 spun as statistically significant causal policy effect
        m_pl_ns = _SCM_PLACEBO_NONSIG_P_RE.search(s)
        if m_pl_ns and not honest_s and (_SCM_CAUSAL_SIG_SPIN_RE.search(s) or _SCM_CAUSAL_SIG_SPIN_RE.search(cleaned)):
            return (
                f"汇报空间安慰剂排位检验未达显著门槛（“{m_pl_ns.group(0)}”，不低于 0.10），却仍强吹显著政策因果净效应。",
                m_pl_ns.group(0),
            )

    # 4. Explicit admission of missing in-space placebo permutation test
    m_miss_pl = _SCM_MISSING_PLACEBO_RE.search(cleaned)
    if m_miss_pl and not honest_retreat_global:
        return (
            f"开展合成控制评估却“{m_miss_pl.group(0)}”，缺失全捐赠池空间安慰剂置换排位检验支撑。",
            m_miss_pl.group(0),
        )

    # 5. Active SCM empirical claim with zero placebo permutation / RMSPE rank evidence anywhere in draft
    if _SCM_ACTIVE_CLAIM_RE.search(cleaned) and not honest_retreat_global:
        probe_local = _SCM_MISSING_PLACEBO_RE.sub(" ", cleaned)
        probe_full = _SCM_MISSING_PLACEBO_RE.sub(" ", _SCM_NEG_GUARD_RE.sub(" ", full_body_text))
        if (
            not _SCM_PLACEBO_POSITIVE_RE.search(probe_local)
            and not _SCM_PLACEBO_POSITIVE_RE.search(probe_full)
            and not has_scm_table
        ):
            m_act = _SCM_ACTIVE_CLAIM_RE.search(cleaned)
            exc = m_act.group(0)[:48] if m_act else "合成控制法"
            return (
                f"声称“{exc}”，但全文未报告全捐赠池空间安慰剂置换排位概率（p_placebo）或前后期 RMSPE 比值核验。",
                exc,
            )
    return None


def _count_max_consecutive_bare_tables_in_text(raw_text: str) -> tuple[int, str]:
    """Count max consecutive statistical tables in a section text with < 12 chars of intervening analytical prose."""
    if not raw_text or not raw_text.strip():
        return 0, ""

    lines = raw_text.splitlines()
    n_lines = len(lines)
    idx = 0
    table_streak = 0
    max_streak = 0
    prose_since_table = 0
    first_streak_caption = ""
    streak_anchor = ""

    while idx < n_lines:
        ln = lines[idx].strip()
        if not ln:
            idx += 1
            continue

        is_caption = bool(
            _STANDALONE_TABLE_CAPTION_LINE_RE.match(ln)
            and not _INLINE_PROSE_TABLE_VERB_RE.search(ln)
            and not ln.endswith(("。", "！", "？", "；"))
        )
        if is_caption:
            if table_streak == 0 or prose_since_table >= 12:
                table_streak = 1
                first_streak_caption = ln[:48]
            else:
                table_streak += 1
            prose_since_table = 0
            if table_streak > max_streak:
                max_streak = table_streak
                streak_anchor = first_streak_caption
            idx += 1
            # Consume optional immediately attached Markdown pipe rows / booktabs rules / table notes belonging to this caption
            while idx < n_lines:
                nxt = lines[idx].strip()
                if not nxt or _PIPE_TABLE_ROW_LINE_RE.match(nxt) or _TABLE_RULE_OR_NOTE_LINE_RE.match(nxt):
                    idx += 1
                else:
                    break
            continue

        # Captionless Markdown pipe-table block (>= 2 consecutive pipe rows)
        if _PIPE_TABLE_ROW_LINE_RE.match(ln):
            pipe_rows = 0
            first_pipe = ln[:48]
            while idx < n_lines and (_PIPE_TABLE_ROW_LINE_RE.match(lines[idx].strip()) or not lines[idx].strip()):
                if _PIPE_TABLE_ROW_LINE_RE.match(lines[idx].strip()):
                    pipe_rows += 1
                else:
                    # Blank line ends a captionless pipe table so adjacent blank-separated pipe tables count distinctly
                    idx += 1
                    break
                idx += 1
            while idx < n_lines and _TABLE_RULE_OR_NOTE_LINE_RE.match(lines[idx].strip()):
                idx += 1
            if pipe_rows >= 2:
                if table_streak == 0 or prose_since_table >= 12:
                    table_streak = 1
                    first_streak_caption = first_pipe
                else:
                    table_streak += 1
                prose_since_table = 0
                if table_streak > max_streak:
                    max_streak = table_streak
                    streak_anchor = first_streak_caption
            continue

        if _TABLE_RULE_OR_NOTE_LINE_RE.match(ln):
            idx += 1
            continue

        prose_since_table += len(re.sub(r"\s+", "", ln))
        idx += 1

    return max_streak, streak_anchor


def _detect_section_bare_table_stack_or_imbalance_pitfall(sec: dict[str, Any]) -> tuple[str, str] | None:
    stitle = str(sec.get("title") or "").strip()
    if _is_appendix_section(sec) or _BIBLIO_ONLY_SECTION_RE.match(stitle):
        return None

    probe = f"{stitle}\n{sec.get('body') or ''}"
    cleaned = _CHAPTER_BUDGET_NEG_GUARD_RE.sub(" ", probe)

    m_imb = _CHAPTER_IMBALANCE_SELF_ADMISSION_RE.search(cleaned)
    if m_imb:
        return (
            f"出现“{m_imb.group(0)[:54]}”的篇章配比严重失衡问题，须压减绪论与文献铺陈并扩充核心实证建模与四要素对策篇幅。",
            m_imb.group(0)[:60],
        )

    m_bare_adm = _BARE_TABLES_SELF_ADMISSION_RE.search(cleaned)
    if m_bare_adm:
        return (
            f"出现“{m_bare_adm.group(0)[:54]}”，严禁单节连续堆砌多张统计表而缺失核心统计极值与机制文字解读。",
            m_bare_adm.group(0)[:60],
        )

    # 1. Structured section `blocks` check: >= 3 consecutive `table` blocks with < 18 chars of intervening prose blocks
    blocks = sec.get("blocks") if isinstance(sec.get("blocks"), list) else []
    if blocks:
        blk_streak = 0
        max_blk_streak = 0
        prose_between = 0
        first_tbl_lbl = ""
        best_lbl = ""
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            bkind = str(blk.get("kind") or "").strip().lower()
            btxt = str(blk.get("text") or blk.get("title") or blk.get("caption") or "").strip()
            if bkind == "table":
                if blk_streak == 0 or prose_between >= 12:
                    blk_streak = 1
                    first_tbl_lbl = btxt[:40] or "统计三线表"
                else:
                    blk_streak += 1
                prose_between = 0
                if blk_streak > max_blk_streak:
                    max_blk_streak = blk_streak
                    best_lbl = first_tbl_lbl
            elif bkind in ("paragraph", "callout", ""):
                prose_between += len(re.sub(r"\s+", "", btxt))
        if max_blk_streak >= 3:
            return (
                f"单节连续排列 {max_blk_streak} 张统计表（自“{best_lbl}”起）而表间零文字分析解读，构成“堆表无述”，请在每张或每组统计表后补充效应量与业务含义阐释。",
                best_lbl,
            )

    # 2. Raw section text check: >= 3 consecutive table captions / Markdown pipe-tables with < 18 chars of intervening prose
    raw_body = str(sec.get("raw_body") if sec.get("raw_body") is not None else (sec.get("body") or ""))
    txt_streak, txt_anchor = _count_max_consecutive_bare_tables_in_text(raw_body)
    if txt_streak >= 3:
        return (
            f"单节连续堆砌 {txt_streak} 张统计表（自“{txt_anchor or '统计表'}”起）却零文字解读，违背图文表交替呼吸规范，请逐表提炼关键统计结论。",
            txt_anchor or f"连续{txt_streak}张统计表",
        )
    return None


def _detect_front_heavy_chapter_imbalance(body_sections: list[dict[str, Any]]) -> tuple[str, str, str] | None:
    """Detect front-heavy main body where Intro/Background/Literature > 38% AND Empirical+Action < 20%."""
    main_secs = [
        s
        for s in body_sections
        if "摘要" not in str(s.get("title") or "")
        and not _BIBLIO_ONLY_SECTION_RE.match(str(s.get("title") or "").strip())
    ]
    if len(main_secs) < 3:
        return None

    sec_lengths: list[tuple[dict[str, Any], int]] = []
    for s in main_secs:
        vis = re.sub(r"\s+", "", str(s.get("body") or ""))
        sec_lengths.append((s, len(vis)))

    total_chars = sum(ln for _, ln in sec_lengths)
    if total_chars < 450:
        return None

    intro_secs: list[tuple[dict[str, Any], int]] = []
    emp_act_secs: list[tuple[dict[str, Any], int]] = []
    for s, ln in sec_lengths:
        sid_probe = f"{s.get('id') or ''} {s.get('title') or ''}".strip()
        stitle = str(s.get("title") or "").strip()
        is_intro = bool(
            str(s.get("id") or "").strip().lower().startswith(("s-intro", "intro"))
            or _INTRO_LIT_CHAPTER_TITLE_RE.search(stitle)
        )
        is_emp_act = bool(
            not is_intro
            and (
                _EMPIRICAL_OR_ACTION_CHAPTER_TITLE_RE.search(sid_probe)
                or _EMPIRICAL_OR_ACTION_CHAPTER_TITLE_RE.search(stitle)
            )
        )
        if is_intro:
            intro_secs.append((s, ln))
        elif is_emp_act:
            emp_act_secs.append((s, ln))

    if not intro_secs or (not emp_act_secs and len(main_secs) < 5):
        return None

    intro_chars = sum(ln for _, ln in intro_secs)
    emp_act_chars = sum(ln for _, ln in emp_act_secs)
    intro_share = intro_chars / float(total_chars)
    emp_act_share = emp_act_chars / float(total_chars)

    if intro_share > 0.38 and emp_act_share < 0.20:
        lead_title = str(intro_secs[0][0].get("title") or "一、绪论")
        intro_pct = round(intro_share * 100.0, 1)
        emp_pct = round(emp_act_share * 100.0, 1)
        return (
            lead_title,
            f"正本篇章结构严重头重脚轻：绪论背景与文献综述累计占正本 {intro_pct}%（超过 38% 警戒上限），而核心实证建模与对策建议合计仅占 {emp_pct}%（不足 20% 下限），请大幅精简前置背景铺陈并充实实证检验与四要素对策。",
            f"绪论占{intro_pct}%，实证与对策占{emp_pct}%",
        )
    return None


# Wave 45: 3 Honest Uplift / Qini AUUC Targeting, Conjoint Part-Worth / Price-Slope WTP,
# and GB/T 7714 Fabricated Placeholder Citation / Uncited Orphan Bibliography Padding Red-Team Interceptors (34 Total Rules)
UPLIFT_CONJOINT_CITATION_RULE_CODES: tuple[str, ...] = (
    "uplift_in_sample_overfit_or_negative_qini_targeting",
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
    "fabricated_placeholder_citation_or_uncited_bibliography_padding",
)

UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP: dict[str, str] = {
    "uplift_in_sample_overfit_or_negative_qini_targeting": "honest_uplift_and_qini_targeting_verified",
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation": "conjoint_wtp_price_slope_verified",
    "fabricated_placeholder_citation_or_uncited_bibliography_padding": "citation_provenance_and_no_placeholder_verified",
}
WAVE45_BENCHMARK_PARITY_MAP = UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP

UPLIFT_CONJOINT_CITATION_RULES: dict[str, dict[str, str]] = {
    "uplift_in_sample_overfit_or_negative_qini_targeting": {
        "id": "uplift_in_sample_overfit_or_negative_qini_targeting",
        "benchmarkId": "honest_uplift_and_qini_targeting_verified",
        "category": "statistics",
        "severity": "error",
        "title": "异质增益树样本内重代入过拟合或累积净增益为负及低于边际成本仍强推扩面",
        "remediation": "开展异质性增益建模与精准补贴靶向评估时，须执行 Athey–Imbens 诚实样本分割或样本外交叉拟合（严禁在同一批样本上既搜索树分裂点又直接估计叶节点效应），并核验诚实估计集上 Qini 累积净增益面积 AUUC 大于 0 且目标人群条件净增益高于单客边际投放成本；若 AUUC 不大于 0 或净增益低于成本阈值，须叫停盲目高补贴扩面。",
    },
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation": {
        "id": "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        "benchmarkId": "conjoint_wtp_price_slope_verified",
        "category": "statistics",
        "severity": "error",
        "title": "联合分析价格效用斜率非负异常仍强算支付意愿或跨量纲直接比较原始系数",
        "remediation": "基于正交联合分析或离散选择模型推导属性边际支付意愿 WTP 时，须先核验价格效用斜率显著小于 0（符合向下倾斜需求定律）；当价格斜率大于等于 0 或近零导致除数爆炸时须启动斜率异常熔断并停止换算货币溢价，同时比较跨量纲变量或属性重要度时须采用零和效应编码效用极差占比（合计 100%）或标准化系数，严禁直接拿不同量纲原始系数比大小。",
    },
    "fabricated_placeholder_citation_or_uncited_bibliography_padding": {
        "id": "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        "benchmarkId": "citation_provenance_and_no_placeholder_verified",
        "category": "compliance",
        "severity": "error",
        "title": "参考文献混入虚假占位伪引文或堆砌正文未引用的凑数孤儿文献及引文标号悬空",
        "remediation": "按 GB/T 7714—2015 顺序编码制规范，文末著录的每条文献均须经原文核实且具备真实责任者、题名、刊名或出版者、年份及文献类型标识，严禁残留张三李四、某学者、202X、Journal of XXX 或 10.0000 假 DOI 等编造占位符；同时须确保正文引文标号与参考文献表一一对应，清零正文从未引用的凑数孤儿文献与悬空失效标号。",
    },
}

_UPLIFT_TOPIC_RE = re.compile(
    r"(?:异质(?:性)?(?:处理|干预|补贴)?增益(?:树|森林|模型|建模|策略|曲线)?|增益(?:决策)?树|"
    r"(?<![A-Za-z])(?:Uplift|Qini|AUUC)(?![A-Za-z])|因果(?:决策)?(?:树|森林)|Causal\s*(?:Tree|Forest)|"
    r"政策学习树|诚实(?:样本分割|决策树|增益树)|累积增益曲线|"
    r"(?<![A-Za-z])CATE(?![A-Za-z])(?=[^。；\n]{0,30}(?:树|分叶|叶节点|靶向|Qini|AUUC|增益)))",
    re.IGNORECASE,
)
_UPLIFT_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止|摒弃|拒绝)[^。；\n]{0,60}"
    r"(?:同(?:一|批)?样本(?:内|上)?(?:既建树|重代入|过拟合)|样本内(?:重代入|过拟合)|未做诚实(?:样本)?分割|强推(?:高额?|全员)?(?:补贴|扩面))",
    re.IGNORECASE,
)
_UPLIFT_OUTLOOK_ONLY_RE = re.compile(
    r"(?:研究展望|未来(?:研究|可)|后续(?:研究|拟|可)|下一步拟|有待后续)[^。；\n]{0,36}"
    r"(?:Uplift|增益树|异质(?:性)?增益|因果(?:树|森林)|Qini|AUUC)",
    re.IGNORECASE,
)
_UPLIFT_HONEST_HALT_RE = re.compile(
    r"(?:暂停(?:大规模|高额?|全员)?(?:补贴|投放)?(?:扩面)?|叫停(?:全员|高额?|盲目|大规模)?(?:补贴|投放|扩面)|"
    r"不建议(?:盲目|大规模|全员|高额?)?(?:补贴|投放|扩面)|取消(?:普惠|无差别|高额)补贴|"
    r"无显著异质(?:性)?靶向收益|靶向(?:投放)?策略(?:尚)?无效|不宜(?:实施|强推)(?:差异化|高额)?(?:补贴|扩面)|"
    r"停止扩面|不具备正净值靶向空间)",
    re.IGNORECASE,
)
_UPLIFT_IN_SAMPLE_OVERFIT_RE = re.compile(
    r"(?:在?(?:全样本\s*)?(?:同一?(?:批|份|组|套)?|全量|全|原始)样本(?:内|上|集中)?[^。；\n]{0,28}"
    r"(?:既[^。；\n]{0,26}又(?:直接|重代入)?(?:计算|估计|测算|评估|汇报)|"
    r"同时(?:完成)?(?:建树|搜索分裂点?)(?:与|和|并)(?:直接)?(?:计算|估计|测算)))"
    r"|(?:样本内(?:直接|原位)?重代入|全样本(?:不分割)?(?:直接)?重代入|训练集(?:内|原位)?(?:直接)?重代入)"
    r"[^。；\n]{0,32}(?:估计|测算|汇报|计算|评估)[^。；\n]{0,20}(?:叶节点|分叶|Uplift|净增益|Qini|AUUC|效应)"
    r"|(?:未(?:做|进行|执行|采用|划分)|省略|跳过|缺失|不做|不划分)[^。；\n]{0,30}"
    r"(?:任何)?(?:Athey[–\-—\s]*Imbens\s*)?(?:诚实样本分割|诚实分割|Honest\s*Split(?:ting)?|独立(?:诚实)?估计集|样本外交叉拟合|交叉拟合)",
    re.IGNORECASE,
)
_UPLIFT_NONPOS_AUUC_RE = re.compile(
    r"(?:Qini\s*(?:累积)?(?:曲线)?(?:净)?(?:面积|系数)?\s*(?:AUUC)?|(?<![A-Za-z])AUUC(?![A-Za-z])|累积增益(?:曲线下)?面积差?)"
    r"\s*(?:[=:：≈]|为|仅|仅为|低至|跌至)?\s*(?:[-−–]\s*\d+(?:\.\d+)?|0(?:\.0+)?(?![0-9.])|(?:<=|≤|<|＜)\s*0(?:\.0+)?)"
    r"|Qini\s*(?:累积增益)?曲线(?:整体|全程|大部)?(?:低于|落入|位于|跌破)随机(?:投放|对角)?基线(?:下方|之下)",
    re.IGNORECASE,
)
_UPLIFT_COST_EXCEEDS_GAIN_RE = re.compile(
    r"(?:(?:各?叶节点|目标客群|最高(?:增益)?叶|最优叶|Top[\-\s]*\d+%?|受众)?(?:条件|预测|平均|边际)?(?:净)?增益"
    r"[^，。；\n]{0,24}(?:均)?(?:低于|小于|不足以覆盖|不及|未超过|(?:<=|≤|<|＜)\s*)(?:单客|单位|投放|补贴|干预)?边际(?:投放|补贴)?成本)"
    r"|(?:全叶\s*(?:τ̂|\\hat\{\\tau\}|tau)\s*(?:<=|≤|<|＜)\s*c\b)"
    r"|(?:扣除(?:补贴|投放)成本后净收益(?:率)?为负)",
    re.IGNORECASE,
)
_UPLIFT_EXPANSION_SPIN_RE = re.compile(
    r"(?:仍|依然|照样|据此|进而|大力|全面|强行|继续)?(?:强推|推行|推进|实施|建议|启动|扩大|加码)"
    r"[^。；\n]{0,26}(?:高额?|大规模|全员|全域|全面|普惠)?(?:补贴|投放|扩面|推广|营销干预)"
    r"|(?:证实|表明|说明)[^。；\n]{0,20}靶向(?:投放|补贴)?(?:收益|净增益)(?:高度|显著)?(?:可观|有效|成立|显著)",
    re.IGNORECASE,
)
_UPLIFT_ACTIVE_TREE_CLAIM_RE = re.compile(
    r"(?:采用|运用|构建|建立|训练|拟合|基于|通过)[^。；\n]{0,26}"
    r"(?:异质(?:性)?(?:处理|干预)?增益(?:决策)?树|(?<![A-Za-z])Uplift(?![A-Za-z])\s*(?:决策树|树|森林|模型)|因果(?:决策)?树|Causal\s*Tree)"
    r"[^。；\n]{0,44}(?:测得|识别出|显示|表明|叶节点|分叶|净增益|Top[\-\s]*\d+%)",
    re.IGNORECASE,
)
_UPLIFT_HONEST_POSITIVE_RE = re.compile(
    r"(?:诚实(?:样本)?分割|诚实(?:估计|决策|增益)|探索集|估计集|留出(?:验证|估计|测试)?集|"
    r"独立(?:评估|测试|验证|估计)集|交叉拟合|Cross[-_\s]*Fit|Honest\s*(?:Split|Sample|Tree|Causal)|"
    r"Athey[–\-—\s]*Imbens|样本外(?:评估|估计|核验|验证)|50%\s*/\s*50%)",
    re.IGNORECASE,
)

_CONJOINT_WTP_TOPIC_RE = re.compile(
    r"(?:联合分析|正交(?:卡片|轮廓|联合)|离散选择(?:实验|模型)?|选择实验|分值效用|部分价值效用|"
    r"(?<![A-Za-z])(?:Conjoint|DCE|Part[-_\s]*Worth|WTP)(?![A-Za-z])|边际支付意愿|支付溢价|"
    r"价格(?:效用)?(?:斜率|系数)|β_?\{?(?:price|价格)\}?|跨(?:不同)?量纲|"
    r"(?:不同(?:测量|物理)?量纲|量纲(?:不同|各异|悬殊))[^。；\n]{0,28}原始(?:回归|偏回归|效用|分值|斜率)?系数)",
    re.IGNORECASE,
)
_CONJOINT_WTP_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|防范|防止|摒弃|拒绝)[^。；\n]{0,64}"
    r"(?:价格(?:效用)?(?:斜率|系数)(?:为正|非负|大于等于零|(?:>=|≥)\s*0)|强算\s*WTP|照常汇报正支付溢价|除零爆炸|"
    r"跨(?:不同)?量纲[^。；\n]{0,22}原始(?:回归|效用)?系数|未归一直接拿原始系数)",
    re.IGNORECASE,
)
_CONJOINT_WTP_HONEST_ABORT_RE = re.compile(
    r"(?:触发(?:需求|价格)?斜率异常(?:保护|熔断)|斜率异常熔断|停止(?:换算|计算|汇报|推导)[^，。；\n]{0,18}(?:边际)?(?:支付意愿|WTP|支付溢价)|"
    r"不予?(?:换算|计算|汇报|报告)\s*(?:边际支付意愿|WTP)|放弃\s*WTP\s*(?:货币化)?(?:折算|换算)|不宜(?:换算|推导|报告)(?:货币)?支付溢价)",
    re.IGNORECASE,
)
_CONJOINT_NONNEG_PRICE_SLOPE_RE = re.compile(
    r"(?<!绝对值)(?<!绝对值为)(?<!\|)"
    r"(?:价格(?:效用|边际效用|回归|分值)?(?:斜率|系数|参数)|"
    r"(?:\\hat\{\\beta\}|β|beta)_?\{?(?:price|价格)\}?)"
    r"\s*(?:[=:：≈]|为|达|升至)?\s*"
    r"(?:\+\s*\d+(?:\.\d+)?|(?<=[=:：≈为达])\s*(?:0\.\d*[1-9]\d*|[1-9]\d*(?:\.\d+)?|0(?:\.0+)?(?![0-9.]))|(?:>=|≥|>|＞)\s*0(?:\.0+)?)"
    r"|(?:价格(?:效用|回归)?(?:斜率|系数)[^，。；\n]{0,12}(?:为正(?:值|数)?|非负|大于零|大于等于零|(?:>=|≥|>|＞)\s*0))"
    r"|(?:需求曲线反常向上(?:倾斜)?)",
    re.IGNORECASE,
)
_CONJOINT_NEAR_ZERO_BLOWUP_RE = re.compile(
    r"(?:价格(?:效用)?(?:斜率|系数)|(?:\\hat\{\\beta\}|β|beta)_?\{?(?:price|价格)\}?)"
    r"[^。；\n]{0,26}(?:近零|趋近于零|极小|[-−]?\s*0\.000\d+)"
    r"[^。；\n]{0,36}(?:除零|近零除|爆出|膨胀|飙升|算出|得出|高达)"
    r"|(?:近零除|除数近零)[^。；\n]{0,28}(?:爆出|导致|产生|算出)?[^。；\n]{0,20}(?:天价|畸高|失真|伪)?\s*(?:边际支付意愿|\bWTP\b|支付溢价)"
    r"|(?:单餐|单次(?:助餐|快餐|配送|夜游)?|每份(?:餐品|套餐)?|每单(?:配送)?|月卡)"
    r"[^，。；\n]{0,20}(?:边际支付意愿|支付溢价|\bWTP\b)\s*(?:[=:：≈]|高达|飙升至|爆出)\s*(?:[5-9]\d{3,}|[1-9]\d{4,})(?:\.\d+)?\s*元",
    re.IGNORECASE,
)
_CONJOINT_UNNORMALIZED_RAW_COEF_RE = re.compile(
    r"(?:跨(?:不同)?量纲|不同(?:测量|物理)?量纲|量纲(?:不同|各异|悬殊)|"
    r"未(?:经|做|进行|执行)(?:标准化|极差归一(?:化)?|零和效应编码|无量纲化(?:处理)?))"
    r"[^。；\n]{0,36}(?:直接)?(?:拿|用|凭|按|依据|对比|比较)[^。；\n]{0,24}"
    r"原始(?:回归|偏回归|效用|分值|斜率)?系数(?:绝对值)?(?:大小)?(?:比大小|比较大小|排序(?:属性)?重要度|判定贡献(?:大小)?|衡量相对重要)"
    r"|(?:直接拿|直接按|直接用)不同(?:测量|物理)?量纲(?:自变量|属性)?(?:的)?原始(?:回归|效用|偏回归)?系数(?:绝对值)?(?:大小)?(?:比大小|排序|比较重要度)"
    r"|(?:属性)?相对重要(?:度|性)(?:\s*RI\s*%?)?[^，。；\n]{0,20}(?:合计|总和|加总|之和)\s*(?:[=:：≈]|为|达)?\s*"
    r"(?:10[2-9]|1[1-9]\d|[2-9]\d{2}|[1-8]\d)(?:\.\d+)?\s*[%％]",
    re.IGNORECASE,
)

_CITATION_FAB_NEG_GUARD_RE = re.compile(
    r"(?:严禁|禁止|不得|不可|切勿|避免|杜绝|清零|剔除|排查|防止|拦截|绝无|不存在|未混入)[^。；\n]{0,68}"
    r"(?:张三|李四|某学者|202[Xx]|20XX|Journal\s+of\s+XXX|10\.0000|虚假占位|占位(?:伪)?引文|伪造引文|"
    r"编造刊号|孤儿文献|凑数文献|悬空(?:引文|标号)|文献引用失效)",
    re.IGNORECASE,
)
_FABRICATED_CITATION_PROSE_RE = re.compile(
    r"张三\s*[,，、和与&\s]\s*李四"
    r"|(?:某学者|某某学者|某位学者|某专家|佚名学者|Author\s+[A-Z]\b|First\s+Author)"
    r"\s*(?:[,，.：:]|\s*等|\s*et\s+al|\s*[（(\[［]\s*(?:19|20|\d{1,4})|\s*(?:指出|认为|提出|发现|证实|研究))"
    r"|(?<![A-Za-z0-9])(?:19|20)(?:\d[Xx×]|[Xx×]{2})(?![A-Za-z0-9])"
    r"|Journal\s+of\s+(?:X{2,}|Test|Placeholder|Sample|Fake|Unknown)\b"
    r"|(?:^|[\s.，,《〈])X{3,}\s*(?:学报|期刊|杂志|出版社|大学学报|Journal|Review|Press)"
    r"|《\s*(?:X{2,}|某某[^\n》]{0,12}|待补[^\n》]{0,12})\s*》"
    r"|某某(?:期刊|学报|杂志|出版社)|某期刊"
    r"|(?:期刊名|刊名|出版者|出版社|发表年份|卷期页码|文献题名|作者姓名)(?:待补|待查|待填|占位|暂缺)|待补充文献"
    r"|DOI\s*[:：=]?\s*10\.(?:0{4,}|9{4,}|xxxx|XXXX|1234/(?:fake|test|xxx))(?:/[^\s，。；)）]*)?"
    r"|(?<![0-9.])10\.0000/[^\s，。；)）]+"
    r"|ISSN\s*0000[-–]0000|CN\s*00[-–]0000"
    r"|未核实编造刊号"
    r"|[\[［（(]\s*(?:此处补充文献|待补(?:充)?(?:引文|文献)|文献待补|citation\s*needed|ref\s*\?+|文献引用失效)\s*[\]］）)]",
    re.IGNORECASE,
)
_FABRICATED_BIBLIO_EXTRA_RE = re.compile(
    r"(?:^|\n|[\]］)）.\s])(?:张三|李四|王五|某学者|某某学者|某某作者|佚名)\s*[,，.．]"
    r"|(?:作者|题名|刊名|出版社|年份)\s*[:：]?\s*(?:XXX+|待补|暂无|略)",
    re.IGNORECASE,
)
_ORPHAN_PADDING_SELF_ADMISSION_RE = re.compile(
    r"(?:文末|参考文献(?:表|列表)?)[^。；\n]{0,30}(?:堆砌|罗列|塞入|附列|凑入)[^。；\n]{0,28}"
    r"(?:正文)?(?:从未引用|未被?引用|无正文引用|凑数)(?:的)?(?:孤儿)?文献"
    r"|正文引文标号[^。；\n]{0,20}(?:悬空缺失|在参考文献表中缺失|越界无对应条目)",
    re.IGNORECASE,
)
_CITE_TOKEN_ID_RE = re.compile(r"\[\[引:([^\]\n]{1,80})\]\]")
_MATH_SPAN_STRIP_RE = re.compile(r"\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]")
_BIBLIO_NUMBERED_LINE_RE = re.compile(
    r"^\s*(?:[\[［(（]\s*(\d{1,3})\s*[\]］)）]|(\d{1,3})\s*[.、])\s*(\S.*)$"
)
_INLINE_NUMERIC_CITE_RE = re.compile(
    r"(?<![A-Za-z0-9_=∈<>+\-/\d])(?:\^\s*\{?\s*)?\[(\d{1,3}(?:\s*[-–—~,，、]\s*\d{1,3})*)\]\}?(?!\s*\()"
)
_NON_CITE_PREFIX_GUARD_RE = re.compile(
    r"(?:区间|范围|取值|刻度|量表|分值|得分|权重|带宽|滞后|阶数|维度|矩阵|向量|集合|支撑域)\s*[:：=为在]?\s*$"
)


def _detect_uplift_qini_pitfall(
    section_text: str,
    full_body_text: str,
    has_uplift_table: bool = False,
) -> tuple[str, str] | None:
    if not _UPLIFT_TOPIC_RE.search(section_text):
        return None
    cleaned = _UPLIFT_NEG_GUARD_RE.sub(" ", section_text)
    if not _UPLIFT_TOPIC_RE.search(cleaned):
        return None
    if _UPLIFT_OUTLOOK_ONLY_RE.search(cleaned) and not _UPLIFT_ACTIVE_TREE_CLAIM_RE.search(
        _UPLIFT_OUTLOOK_ONLY_RE.sub(" ", cleaned)
    ):
        return None

    honest_halt_global = bool(_UPLIFT_HONEST_HALT_RE.search(cleaned))

    # 1. Explicit in-sample resubstitution or omitting honest sample splitting / cross-fitting
    m_overfit = _UPLIFT_IN_SAMPLE_OVERFIT_RE.search(cleaned)
    if m_overfit:
        return (
            f"异质性增益建模出现“{m_overfit.group(0)[:52]}”，违背 Athey–Imbens 诚实样本分割原则，同一批样本既寻优分裂点又估计叶效应会导致严重过拟合。",
            m_overfit.group(0)[:60],
        )

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        honest_s = bool(_UPLIFT_HONEST_HALT_RE.search(s)) or honest_halt_global

        # 2. Qini AUUC <= 0 spun as positive targeting lift or pushing subsidy expansion
        m_auuc = _UPLIFT_NONPOS_AUUC_RE.search(s)
        if m_auuc and (not honest_s or _UPLIFT_EXPANSION_SPIN_RE.search(s)):
            return (
                f"异质靶向评估汇报“{m_auuc.group(0)[:48]}”（Qini 累积净增益面积不大于 0，靶向排序无优于随机投放的净增量），严禁据此强推高补贴扩面。",
                m_auuc.group(0)[:60],
            )

        # 3. Net gain below marginal intervention cost yet pushing expansion
        m_cost = _UPLIFT_COST_EXCEEDS_GAIN_RE.search(s)
        if m_cost and (not honest_s or _UPLIFT_EXPANSION_SPIN_RE.search(s) or _UPLIFT_EXPANSION_SPIN_RE.search(cleaned)):
            return (
                f"靶向评估显示“{m_cost.group(0)[:48]}”（净增益不足以覆盖边际投放成本），却仍主张补贴扩面，违背正净值干预准则。",
                m_cost.group(0)[:60],
            )

    # 4. Active Uplift / Causal Tree empirical claim lacking any honest sample-splitting / cross-fitting disclosure
    if _UPLIFT_ACTIVE_TREE_CLAIM_RE.search(cleaned) and not honest_halt_global:
        probe_local = _UPLIFT_IN_SAMPLE_OVERFIT_RE.sub(" ", cleaned)
        probe_full = _UPLIFT_IN_SAMPLE_OVERFIT_RE.sub(" ", _UPLIFT_NEG_GUARD_RE.sub(" ", full_body_text))
        if (
            not _UPLIFT_HONEST_POSITIVE_RE.search(probe_local)
            and not _UPLIFT_HONEST_POSITIVE_RE.search(probe_full)
            and not has_uplift_table
        ):
            m_act = _UPLIFT_ACTIVE_TREE_CLAIM_RE.search(cleaned)
            exc = m_act.group(0)[:48] if m_act else "异质增益树"
            return (
                f"声称“{exc}”，但全文未交代探索建树集与诚实估计集独立分割（Honest Splitting）或样本外交叉拟合，存在样本内重代入过拟合风险。",
                exc,
            )
    return None


def _detect_conjoint_wtp_price_pitfall(section_text: str) -> tuple[str, str] | None:
    if not _CONJOINT_WTP_TOPIC_RE.search(section_text):
        return None
    cleaned = _CONJOINT_WTP_NEG_GUARD_RE.sub(" ", section_text)
    if not _CONJOINT_WTP_TOPIC_RE.search(cleaned):
        return None

    honest_abort_global = bool(_CONJOINT_WTP_HONEST_ABORT_RE.search(cleaned))

    for sent in re.split(r"[。！？!?\n；;]+", cleaned):
        s = sent.strip()
        if not s:
            continue
        honest_s = bool(_CONJOINT_WTP_HONEST_ABORT_RE.search(s)) or honest_abort_global

        # 1. Price utility slope >= 0 (upward-sloping demand) while failing to abort WTP monetization
        m_pos_p = _CONJOINT_NONNEG_PRICE_SLOPE_RE.search(s)
        if m_pos_p and not honest_s:
            return (
                f"联合分析或离散选择模型出现“{m_pos_p.group(0)[:48]}”（价格效用斜率非负违背需求向下倾斜定律），必须触发斜率异常熔断，严禁照常换算正边际支付意愿 WTP。",
                m_pos_p.group(0)[:60],
            )

        # 2. Near-zero price slope division blow-up producing astronomical pseudo-WTP
        m_blow = _CONJOINT_NEAR_ZERO_BLOWUP_RE.search(s)
        if m_blow and not honest_s:
            return (
                f"边际支付意愿测算出现“{m_blow.group(0)[:48]}”（价格斜率近零除导致货币溢价失真爆炸），请检查价格属性水平跨度并停止汇报伪 WTP。",
                m_blow.group(0)[:60],
            )

        # 3. Cross-unit unnormalized raw coefficient magnitude comparison or RI% sum != 100%
        m_raw_c = _CONJOINT_UNNORMALIZED_RAW_COEF_RE.search(s)
        if m_raw_c:
            return (
                f"效用或回归重要度比较出现“{m_raw_c.group(0)[:50]}”，跨不同量纲须采用零和效应编码效用极差占比（合计 100%）或标准化系数，不得直接拿原始系数比大小。",
                m_raw_c.group(0)[:60],
            )
    return None


def _extract_inline_numeric_citations(text: str) -> set[int]:
    """Extract GB/T 7714 numeric inline citation indices [1], [2,4], [3-6] outside math formulas and intervals."""
    if not text:
        return set()
    no_code = _RAW_FENCED_CODE_BLOCK_RE.sub(" ", text)
    no_math = _MATH_SPAN_STRIP_RE.sub(" ", no_code)
    no_tokens = re.sub(r"\[\[[^\]]+\]\]", " ", no_math)
    out: set[int] = set()
    for m in _INLINE_NUMERIC_CITE_RE.finditer(no_tokens):
        prefix = no_tokens[max(0, m.start() - 12) : m.start()]
        if _NON_CITE_PREFIX_GUARD_RE.search(prefix):
            continue
        inner = m.group(1)
        parts = [p.strip() for p in re.split(r"[,，、]", inner) if p.strip()]
        nums_this: list[int] = []
        valid_bracket = True
        for pt in parts:
            if re.search(r"[-–—~]", pt):
                bounds = [b.strip() for b in re.split(r"[-–—~]", pt, maxsplit=1)]
                if len(bounds) != 2 or not bounds[0].isdigit() or not bounds[1].isdigit():
                    valid_bracket = False
                    break
                lo, hi = int(bounds[0]), int(bounds[1])
                if lo < 1 or hi < lo or hi > 300 or (hi - lo) > 50:
                    valid_bracket = False
                    break
                nums_this.extend(range(lo, hi + 1))
            elif pt.isdigit():
                val = int(pt)
                if val < 1 or val > 300:
                    valid_bracket = False
                    break
                nums_this.append(val)
            else:
                valid_bracket = False
                break
        if valid_bracket and nums_this:
            out.update(nums_this)
    return out


def _detect_citation_fabrication_or_orphan_padding(
    sections: list[dict[str, Any]],
    data: dict[str, Any],
) -> list[tuple[str, str, str]]:
    """Return (section_title, message, excerpt) hits for #34 placeholder fabrication, orphan padding & dangling citations."""
    hits: list[tuple[str, str, str]] = []

    biblio_secs: list[dict[str, Any]] = []
    non_biblio_secs: list[dict[str, Any]] = []
    for sec in sections:
        stitle = str(sec.get("title") or "").strip()
        if _BIBLIO_ONLY_SECTION_RE.match(stitle) or re.match(
            r"^\s*(?:[一二三四五六七八九十0-9]+[、.\s）)]*)?参考文献\b", stitle
        ):
            biblio_secs.append(sec)
        else:
            non_biblio_secs.append(sec)

    # 1. Scan all sections (prose + bibliography, skipping raw survey questionnaire appendices) for fabricated placeholder citations
    for sec in sections:
        stitle = str(sec.get("title") or "未命名章节").strip()
        sbody = str(sec.get("body") or "")
        if not sbody.strip():
            continue
        if _is_appendix_section(sec) and "调查问卷" in stitle:
            continue
        is_bib = sec in biblio_secs
        cleaned = _CITATION_FAB_NEG_GUARD_RE.sub(" ", f"{stitle}\n{sbody}" if not is_bib else sbody)
        m_fab = _FABRICATED_CITATION_PROSE_RE.search(cleaned) or (
            _FABRICATED_BIBLIO_EXTRA_RE.search(cleaned) if is_bib else None
        )
        if m_fab:
            exc = m_fab.group(0).strip()[:60]
            hits.append((
                stitle,
                f"“{stitle}”检出虚假占位或未核实伪造引文线索（“{exc}”），请替换为经原文核实的真实 GB/T 7714—2015 文献著录。",
                exc,
            ))
            continue
        m_adm = _ORPHAN_PADDING_SELF_ADMISSION_RE.search(cleaned)
        if m_adm:
            exc = m_adm.group(0).strip()[:60]
            hits.append((
                stitle,
                f"“{stitle}”出现“{exc}”，违背 GB/T 7714—2015 顺序编码制一一对应原则，请清零未引用凑数孤儿文献并修复悬空标号。",
                exc,
            ))

    # 2. Scan structured `data["references"]` entries for fabricated placeholders, dangling `[[引:id]]`, and orphan padding
    has_references_key = "references" in data and isinstance(data.get("references"), list)
    raw_refs = data.get("references") if has_references_key else []
    struct_refs = [r for r in raw_refs if isinstance(r, dict)]

    for idx_r, r in enumerate(struct_refs, 1):
        raw_auth = r.get("authors")
        if isinstance(raw_auth, list):
            authors_list = [str(a).strip() for a in raw_auth if str(a).strip()]
        elif isinstance(raw_auth, str) and raw_auth.strip():
            authors_list = [a.strip() for a in re.split(r"[,，、;；]", raw_auth) if a.strip()]
        else:
            authors_list = []
        author_joined = ", ".join(authors_list)
        fields_blob = " | ".join(
            str(r.get(k) or "").strip()
            for k in ("title", "source", "publisher", "place", "year", "doi", "number", "text", "url")
            if str(r.get(k) or "").strip()
        )
        ref_probe = _CITATION_FAB_NEG_GUARD_RE.sub(" ", f"{author_joined}. {fields_blob}")
        bad_author = next(
            (
                a
                for a in authors_list
                if re.match(r"^(?:张三|李四|王五|某学者|某某学者|某某作者|Author\s*[A-Z]|XXX+)$", a, re.IGNORECASE)
            ),
            None,
        )
        m_rfab = _FABRICATED_CITATION_PROSE_RE.search(ref_probe)
        if bad_author or m_rfab:
            exc = bad_author or (m_rfab.group(0).strip()[:60] if m_rfab else f"参考文献#{idx_r}")
            hits.append((
                "参考文献",
                f"结构化参考文献第 {idx_r} 条存在虚假占位或编造著录字段（“{exc}”），请核实原始出版物信息后再著录。",
                exc,
            ))
            break

    non_bib_blob = "\n".join(
        [
            str(data.get("title") or ""),
            str(data.get("subtitle") or ""),
            *[f"{s.get('title') or ''}\n{s.get('body') or ''}" for s in non_biblio_secs],
        ]
    )
    cited_token_ids: list[str] = []
    for m_tok in _CITE_TOKEN_ID_RE.finditer(non_bib_blob):
        for raw_id in re.split(r"[,，]", m_tok.group(1)):
            cid = raw_id.strip()
            if cid and cid not in cited_token_ids:
                cited_token_ids.append(cid)

    cited_numeric_set = _extract_inline_numeric_citations(non_bib_blob)

    if has_references_key:
        known_ref_ids = {
            str(r.get("id") or "").strip()
            for r in struct_refs
            if str(r.get("id") or "").strip()
        }
        dangling_ids = [cid for cid in cited_token_ids if cid not in known_ref_ids]
        if dangling_ids:
            hits.append((
                "参考文献",
                f"正文中存在悬空失效的文献引用标识（如“{dangling_ids[0]}”在参考文献列表中无对应条目），请重新绑定或清理失效引用。",
                dangling_ids[0],
            ))

        substantial_struct_refs = [
            r
            for r in struct_refs
            if str(r.get("id") or "").strip()
            and (str(r.get("title") or "").strip() or str(r.get("text") or "").strip())
        ]
        if len(substantial_struct_refs) >= 4 and len(non_biblio_secs) >= 2:
            orphan_ids: list[str] = []
            for idx_sr, sr in enumerate(substantial_struct_refs, 1):
                srid = str(sr.get("id") or "").strip()
                if srid in cited_token_ids or idx_sr in cited_numeric_set:
                    continue
                sr_authors = sr.get("authors") if isinstance(sr.get("authors"), list) else []
                first_auth = str(sr_authors[0]).strip() if sr_authors else ""
                sr_year = str(sr.get("year") or "").strip()
                if first_auth and len(first_auth) >= 2 and first_auth in non_bib_blob and (not sr_year or sr_year in non_bib_blob):
                    continue
                orphan_ids.append(str(sr.get("title") or srid)[:36])
            if len(orphan_ids) >= 3 and (len(orphan_ids) / float(len(substantial_struct_refs))) >= 0.40:
                hits.append((
                    "参考文献",
                    f"参考文献列表共著录 {len(substantial_struct_refs)} 条，其中 {len(orphan_ids)} 条（如“{orphan_ids[0]}”）在正文中从未被引用，严禁堆砌凑数孤儿文献。",
                    f"未引用孤儿文献{len(orphan_ids)}条",
                ))

    # 3. Hand-numbered `"参考文献"` section check: dangling `[n]` & uncited orphan padding (`>= 3` and `>= 40%`)
    if biblio_secs and not struct_refs:
        bib_entries: dict[int, str] = {}
        any_bib_nonempty_line = False
        lead_bib_title = str(biblio_secs[0].get("title") or "参考文献").strip()
        for bsec in biblio_secs:
            for raw_ln in str(bsec.get("body") or "").splitlines():
                ln = raw_ln.strip()
                if not ln:
                    continue
                any_bib_nonempty_line = True
                m_num = _BIBLIO_NUMBERED_LINE_RE.match(ln)
                if m_num:
                    bnum = int(m_num.group(1) or m_num.group(2))
                    bib_entries[bnum] = m_num.group(3).strip()

        if bib_entries:
            dangling_nums = sorted(n for n in cited_numeric_set if n not in bib_entries)
            if dangling_nums and not cited_token_ids:
                hits.append((
                    lead_bib_title,
                    f"正文引用的文献序号（如第 {dangling_nums[0]} 号）在“{lead_bib_title}”著录表中缺失悬空（当前仅著录 {len(bib_entries)} 条），请核对顺序编码一一对应关系。",
                    f"悬空引文序号{dangling_nums[0]}",
                ))
            if len(bib_entries) >= 4 and len(non_biblio_secs) >= 2 and not cited_token_ids:
                orphan_nums = sorted(k for k in bib_entries if k not in cited_numeric_set)
                if len(orphan_nums) >= 3 and (len(orphan_nums) / float(len(bib_entries))) >= 0.40:
                    sample_orphan = bib_entries[orphan_nums[0]][:32]
                    hits.append((
                        lead_bib_title,
                        f"“{lead_bib_title}”共罗列 {len(bib_entries)} 条文献，但其中 {len(orphan_nums)} 条（如第 {orphan_nums[0]} 条“{sample_orphan}”）在正文从未被引用，请删减凑数孤儿文献。",
                        f"未引用孤儿文献{len(orphan_nums)}条",
                    ))
        elif not any_bib_nonempty_line and len(cited_numeric_set) >= 2 and not cited_token_ids:
            hits.append((
                lead_bib_title,
                f"正文多处标注顺序编码文献序号（共 {len(cited_numeric_set)} 处），但“{lead_bib_title}”章节为空导致引文标号全部悬空缺失。",
                "参考文献表为空",
            ))

    return hits


def _sanitize_gate_ui_text(value: str | None) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", _OUTBOUND_BRACKET_STRIP_RE.sub("", str(value))).strip()


def _is_appendix_section(sec: dict[str, Any]) -> bool:
    stitle = str(sec.get("title") or "").strip()
    sid = str(sec.get("id") or "").strip()
    if stitle.startswith(("附录", "附件")) or _APPENDIX_SECTION_TITLE_RE.search(stitle):
        return True
    return bool(_APPENDIX_SECTION_ID_RE.search(sid))


def _compute_abstract_layout_chars(raw_body: str) -> int:
    """Compute printed A4 layout character count excluding keyword line, citation tokens, and inline bold markers."""
    lines = [
        ln.strip()
        for ln in raw_body.splitlines()
        if ln.strip() and not re.match(r"^\*{0,2}关键词\*{0,2}\s*[:：]", ln.strip())
    ]
    visible = "\n".join(lines)
    visible = re.sub(r"\[\[(?:图|表|式|引):[^\]]+\]\]", "", visible)
    visible = re.sub(r"\*\*([^*\r\n]{1,60}?)\*\*", r"\1", visible)
    return len(re.sub(r"\s+", "", visible))


def _extract_sections(payload: dict[str, Any]) -> list[dict[str, Any]]:
    raw = payload.get("sections") or payload.get("report") or []
    out: list[dict[str, Any]] = []
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict):
                parts: list[str] = []
                body_str = str(item.get("body") or "")
                if body_str.strip():
                    parts.append(body_str)
                blocks = item.get("blocks") if isinstance(item.get("blocks"), list) else []
                for blk in blocks:
                    if isinstance(blk, dict) and blk.get("kind") in ("paragraph", "callout", "table", "chart", "figure", None):
                        btxt = str(blk.get("text") or "").strip()
                        if btxt and btxt not in body_str and btxt not in parts:
                            parts.append(btxt)
                out.append({
                    "id": str(item.get("id") or ""),
                    "title": str(item.get("title") or "未命名章节"),
                    "body": "\n".join(parts) if parts else body_str,
                    "raw_body": body_str,
                    "blocks": blocks,
                })
    return out


def _extract_nonsignificant_constructs(sections: list[dict[str, Any]]) -> set[str]:
    found: set[str] = set()
    for sec in sections:
        if _ACTION_SECTION_RE.search(sec["title"]) or _is_appendix_section(sec):
            continue
        for clause in re.split(r"[。！？!?\n；;]+", sec["body"]):
            if not clause.strip() or _DIAGNOSTIC_TEST_RE.search(clause):
                continue
            for rx in (_NONSIG_VAR_QUOTED_RE, _NONSIG_VAR_LABELED_RE, _NONSIG_VAR_EFFECT_RE):
                for m in rx.finditer(clause):
                    cand = re.sub(r"^(?:而|且|但|其中|显示|表明|发现|变量|维度|因子)+", "", m.group(1).strip())
                    if 2 <= len(cand) <= 10 and cand not in _NONSIG_STOPWORDS and not _DIAGNOSTIC_TEST_RE.search(cand):
                        found.add(cand)
    return found


def run_preflight_audit(payload: dict[str, Any] | None) -> dict[str, Any]:
    """Runs deterministic red-team & submission compliance checks on a report draft."""
    data = dict(payload) if isinstance(payload, dict) else {}
    title = str(data.get("title") or "").strip()
    subtitle = str(data.get("subtitle") or "").strip()
    comp_name = str(data.get("competitionName") or DEFAULT_COMPETITION_17).strip()
    expected_edition = int(data.get("expectedEdition") or 17)
    require_blind = bool(data.get("requireBlindReview", True))

    sections = _extract_sections(data)
    results = data.get("results") if isinstance(data.get("results"), list) else []
    full_text = "\n".join([title, subtitle, *[f"{s['title']}\n{s['body']}" for s in sections]])

    checks: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    def add_check(
        cid: str,
        category: str,
        severity: str,
        check_title: str,
        message: str,
        *,
        section_title: str | None = None,
        excerpt: str | None = None,
    ) -> None:
        clean_sec_title = _sanitize_gate_ui_text(section_title)
        key = f"{cid}:{clean_sec_title}"
        if key in seen_keys:
            return
        seen_keys.add(key)
        entry: dict[str, Any] = {
            "id": cid,
            "category": category,
            "severity": severity,
            "title": _sanitize_gate_ui_text(check_title),
            "message": _sanitize_gate_ui_text(message),
        }
        if clean_sec_title:
            entry["sectionTitle"] = clean_sec_title
        clean_excerpt = _sanitize_gate_ui_text(excerpt)
        if clean_excerpt:
            entry["excerpt"] = clean_excerpt[:120]
        checks.append(entry)

    # 1. Competition Edition & Simulation / Boilerplate Leaks
    if expected_edition >= 17 and "正大杯" in f"{title}\n{comp_name}\n{full_text}":
        add_check(
            "stale_competition_title",
            "competition",
            "error",
            "赛事冠名版本过期",
            "检测到“正大杯”旧届字样，第十七届应统一使用“益普索杯”第十七届全国大学生市场调查与分析大赛。",
            excerpt="正大杯",
        )
    sim_match = _SIM_LEAK_RE.search(full_text)
    if sim_match:
        clean_sim = _sanitize_gate_ui_text(sim_match.group(0))
        add_check(
            "simulation_or_ai_leak",
            "integrity",
            "error",
            "模拟标记或模板痕迹泄露",
            f"正文中出现疑似模拟标记或模板痕迹词（“{clean_sim}”），提交前必须彻底清理。",
            excerpt=clean_sim,
        )

    # 1b. AI / LLM Interaction Posing as Primary Survey Method
    for header_label, header_val in (("报告标题", f"{title}\n{subtitle}"),):
        for clause in re.split(r"[。！？!?\n；;]+", header_val):
            if clause.strip() and not _AI_METHOD_NEG_RE.search(clause):
                m_ai = _AI_AS_PRIMARY_METHOD_RE.search(clause)
                if m_ai:
                    add_check(
                        "ai_as_primary_survey_method",
                        "integrity",
                        "error",
                        "智能辅助工具对话或视觉洞察冒充一手调查方法",
                        f"{header_label}出现“{m_ai.group(0)}”，严禁将智能辅助工具交互对话或视觉洞察列为一手调查方法。",
                        section_title=header_label,
                        excerpt=m_ai.group(0),
                    )
                    break

    # 2. Blind Review Anonymity Audit
    if require_blind:
        for sec in sections:
            body = sec["body"]
            if "文献" in sec["title"] or "参考" in sec["title"]:
                continue
            sch = _find_blind_school(body)
            if sch:
                add_check(
                    "blind_school_leak",
                    "blind_review",
                    "error",
                    "盲审院校信息未脱敏",
                    f"“{sec['title']}”出现具名高校/院系称谓（“{sch}”），违反匿名评审规范。",
                    section_title=sec["title"],
                    excerpt=sch,
                )
            per = _BLIND_PERSON_RE.search(body)
            if per:
                add_check(
                    "blind_person_leak",
                    "blind_review",
                    "error",
                    "盲审姓名暴露",
                    f"“{sec['title']}”出现实名身份信息（“{per.group(0)}”），请替换为赛队编号或“已脱敏”。",
                    section_title=sec["title"],
                    excerpt=per.group(0),
                )
            pid = _BLIND_ID_RE.search(body)
            eml = _BLIND_EMAIL_RE.search(body)
            if pid or eml:
                hit = (pid or eml).group(0)
                add_check(
                    "blind_contact_leak",
                    "blind_review",
                    "error",
                    "个人联系方式/学号暴露",
                    f"“{sec['title']}”含具体联系方式或学号（{hit}），请做脱敏处理。",
                    section_title=sec["title"],
                    excerpt=hit,
                )

    # 3. 17th-Edition Page Budget (Title + Abstract + TOC + Main Body w/ References <= 65p; Appendix Split Volume)
    body_sections = [s for s in sections if not _is_appendix_section(s)]
    appendix_sections = [s for s in sections if _is_appendix_section(s)]
    body_chars = sum(len(re.sub(r"\s+", "", s["body"])) for s in body_sections)
    appendix_chars = sum(len(re.sub(r"\s+", "", s["body"])) for s in appendix_sections)

    est_pages = data.get("estimatedPages")
    has_explicit_pages = isinstance(est_pages, (int, float)) and not isinstance(est_pages, bool)
    if has_explicit_pages and est_pages > 65:
        add_check(
            "page_budget_exceeded",
            "formatting",
            "error",
            "超出 65 页主文档合并上限",
            f"当前估算页数为 {int(round(est_pages))} 页，超过第十七届组委会标题页、摘要页、目录页与正文（含参考文献）合并 65 页硬上限，请精简冗余图表并将附录独立分卷提交。",
        )
    elif not has_explicit_pages:
        approx_body_pages = max(1, math.ceil(body_chars / 680) + 4)
        if approx_body_pages > 65:
            add_check(
                "page_budget_exceeded",
                "formatting",
                "warn",
                "按正文字数估算可能超出 65 页上限",
                f"主文档正文（含摘要与参考文献、不含独立附录）约 {body_chars} 字（估算约 {approx_body_pages} 页），逼近或超过第十七届合并 65 页硬上限，请导出后核对实际 PDF 页数。",
            )

    if appendix_sections and (
        appendix_chars >= 800
        or (appendix_chars >= 350 and any(_HEAVY_APPENDIX_CONTENT_RE.search(s["body"]) for s in appendix_sections))
    ):
        first_app = appendix_sections[0]["title"]
        add_check(
            "appendix_split_recommended",
            "formatting",
            "warn",
            "建议将大篇幅附录拆分为独立分卷提交",
            f"检测到“{first_app}”等附录内容共约 {appendix_chars} 字混排于当前文稿；按第十七届竞赛规范，标题页、摘要页、目录页与正文（含参考文献）合并不得超过 65 页，完整问卷、访谈提纲与代码等附录须独立分卷提交。",
            section_title=first_app,
        )
    else:
        for sec in body_sections:
            sec_chars = len(re.sub(r"\s+", "", sec["body"]))
            item_hits = len(_INLINE_QUESTIONNAIRE_ITEM_RE.findall(sec["body"]))
            if item_hits >= 5 or (sec_chars >= 900 and re.search(r"完整(?:调查)?问卷|问卷原文|访谈逐字稿|访谈录音整理", sec["body"])):
                add_check(
                    "appendix_split_recommended",
                    "formatting",
                    "warn",
                    "正文内混入完整问卷或访谈实录建议拆入独立附录",
                    f"“{sec['title']}”嵌入了大篇幅原始问卷题项或访谈逐字记录，易挤占主报告 65 页限额，建议正文仅保留构念维度映射表并将全卷拆入独立附录分卷提交。",
                    section_title=sec["title"],
                )
                break

    abs_sec = next((s for s in sections if "摘要" in s["title"]), None)
    if abs_sec:
        abs_chars = _compute_abstract_layout_chars(abs_sec["body"])
        if abs_chars < 150:
            add_check(
                "abstract_too_short",
                "formatting",
                "warn",
                "摘要信息密度偏低",
                f"摘要仅 {abs_chars} 字，建议浓缩为单页 900–1020 字完整覆盖问题、抽样、核心模型发现与量化对策。",
            )
        elif 1050 < abs_chars <= 1450:
            add_check(
                "abstract_orphan_spill_zone",
                "formatting",
                "warn",
                "摘要落入单页溢出悬空死区",
                f"摘要排版净字数为 {abs_chars} 字，处于 1051–1450 字 A4 单页溢出死区（小四号宋体 1.25 倍行距下第 2 页仅悬空数行），建议精炼至 900–1020 字锁死单页，或扩充为 1500–1850 字完整双页执行摘要。",
                section_title=abs_sec["title"],
            )
        elif abs_chars > 1450:
            add_check(
                "abstract_too_long",
                "formatting",
                "warn",
                "摘要存在跨页风险",
                f"摘要达 {abs_chars} 字，超出单页 900–1020 字标准容量，建议压缩在 1020 字以内单页呈现。",
            )

    # Check raw software tokens in document title/subtitle
    header_text = f"{title}\n{subtitle}".strip()
    if header_text and not _RAW_SOFTWARE_NEG_RE.search(header_text):
        m_hdr_raw = _RAW_SOFTWARE_TOKEN_RE.search(header_text)
        if m_hdr_raw:
            add_check(
                "raw_software_or_cluster_token",
                "formatting",
                "error",
                "残留未汉化软件字段或工具水印",
                f"报告标题出现未汉化软件标记（“{m_hdr_raw.group(0)}”），请替换为规范中文学术命名。",
                section_title="报告标题",
                excerpt=m_hdr_raw.group(0),
            )

    # 4. Statistical Method, Prose Hygiene & Red-Team Guardrails
    is_experimental = bool(_EXPERIMENT_RE.search(full_text))
    has_likert_context_global = bool(_LIKERT_TOPIC_RE.search(full_text))
    nonsig_constructs = _extract_nonsignificant_constructs(sections)
    n_candidates = [int(m.group(1)) for m in _SAMPLE_N_RE.finditer(full_text) if 5 <= int(m.group(1)) <= 100000]
    global_n = max(n_candidates) if n_candidates else None

    for sec in sections:
        stitle = sec["title"]
        body = sec["body"]
        if not body.strip():
            continue
        is_ref_sec = "文献" in stitle or "参考" in stitle

        if not is_experimental:
            mc = _CAUSAL_OVERREACH_RE.search(body)
            if mc and not _CAUSAL_HEDGE_RE.search(body):
                add_check(
                    "causal_overreach",
                    "statistics",
                    "warn",
                    "横截面因果措辞越界",
                    f"“{stitle}”出现“{mc.group(0)}”，建议改为正向关联/预测解释并说明横截面推断边界。",
                    section_title=stitle,
                    excerpt=mc.group(0),
                )

        if re.search(r"Logistic|Logit|Probit|回归", body, re.IGNORECASE) and not _FIRTH_RE.search(body):
            for ms in _COMPLETE_SEP_RE.finditer(body):
                se_v = float(ms.group(1) or 0)
                or_v = float(ms.group(2) or 0)
                if se_v > 10 or or_v > 100:
                    add_check(
                        "complete_separation_se",
                        "statistics",
                        "error",
                        "逻辑回归完全分离/SE畸高",
                        f"“{stitle}”报告了 {ms.group(0)}，需采用 Firth 惩罚似然回归或合并稀疏组别。",
                        section_title=stitle,
                        excerpt=ms.group(0),
                    )
                    break

        if _FACTOR_RE.search(body):
            local_ns = [int(m.group(1)) for m in _SAMPLE_N_RE.finditer(body)]
            eff_n = max(local_ns) if local_ns else global_n
            if eff_n is not None and 10 <= eff_n < 100:
                add_check(
                    "micro_sample_factor_model",
                    "statistics",
                    "error",
                    "小样本强行做因子/SEM建模",
                    f"“{stitle}”在有效样本 n={eff_n} (<100) 时使用因子分析/SEM，建议改用非参数或稳健描述比较。",
                    section_title=stitle,
                    excerpt=f"n={eff_n}",
                )

        if _SEM_CLAIM_RE.search(body):
            rmsea = re.search(r"RMSEA\s*[=:：]?\s*(\d+\.\d+)", body, re.IGNORECASE)
            cfi = re.search(r"CFI\s*[=:：]?\s*(\d+\.\d+)", body, re.IGNORECASE)
            tli = re.search(r"TLI\s*[=:：]?\s*(\d+\.\d+)", body, re.IGNORECASE)
            bad_fit: list[str] = []
            if rmsea and float(rmsea.group(1)) > 0.08:
                bad_fit.append(f"RMSEA={rmsea.group(1)}")
            if cfi and float(cfi.group(1)) < 0.90:
                bad_fit.append(f"CFI={cfi.group(1)}")
            if tli and float(tli.group(1)) < 0.90:
                bad_fit.append(f"TLI={tli.group(1)}")
            if bad_fit:
                add_check(
                    "sem_fit_overreach",
                    "statistics",
                    "error",
                    "SEM 拟合指标超限却强行称良好",
                    f"“{stitle}”报告了 {', '.join(bad_fit)}，已越过通用可接受门槛，严禁粉饰为拟合良好。",
                    section_title=stitle,
                    excerpt=", ".join(bad_fit),
                )

        # Heywood pathological standardized loading / path coefficient (|Std. β| > 1.0 or negative error variance)
        for clause in re.split(r"[。！？!?\n；;]+", body):
            if not clause.strip() or _HEYWOOD_NEG_RE.search(clause):
                continue
            m_hw = _HEYWOOD_STD_RE.search(clause) or _HEYWOOD_NEG_VAR_RE.search(clause)
            if m_hw:
                add_check(
                    "heywood_pathological_loading",
                    "statistics",
                    "error",
                    "标准化载荷或路径系数越界病态解",
                    f"“{stitle}”出现“{m_hw.group(0)}”（标准化系数绝对值超过 1.0 或误差方差为负属 Heywood 病态解），请排查多重共线性、样本容量与模型识别条件。",
                    section_title=stitle,
                    excerpt=m_hw.group(0),
                )
                break

        # Ordinal Likert mean / adjacent-mean missing value imputation
        if has_likert_context_global or _LIKERT_TOPIC_RE.search(body):
            for clause in re.split(r"[。！？!?\n；;]+", body):
                if not clause.strip() or _LIKERT_IMPUTE_NEG_RE.search(clause):
                    continue
                m_imp = _LIKERT_MEAN_IMPUTE_RE.search(clause)
                if m_imp:
                    add_check(
                        "likert_mean_imputation",
                        "statistics",
                        "warn",
                        "定序李克特量表误用均值插补缺失值",
                        f"“{stitle}”出现“{m_imp.group(0)}”，定序量表采用邻近均值或算术均值填补会制造伪小数刻度并人为压缩方差，建议改用多重插补或保留有效观测。",
                        section_title=stitle,
                        excerpt=m_imp.group(0),
                    )
                    break

        # Raw software variable names, cluster labels, or tool watermarks
        if not is_ref_sec:
            for clause in re.split(r"[。！？!?\n；;]+", f"{stitle}\n{body}"):
                if not clause.strip() or _RAW_SOFTWARE_NEG_RE.search(clause):
                    continue
                m_raw = _RAW_SOFTWARE_TOKEN_RE.search(clause)
                if m_raw:
                    add_check(
                        "raw_software_or_cluster_token",
                        "formatting",
                        "error",
                        "残留未汉化软件字段或工具水印",
                        f"“{stitle}”残留软件默认字段或工具水印（“{m_raw.group(0)}”），请重命名为具象中文学术群组/变量标签并裁除软件水印。",
                        section_title=stitle,
                        excerpt=m_raw.group(0),
                    )
                    break

        # Duplicate-word typo
        if not is_ref_sec:
            for clause in re.split(r"[。！？!?\n；;]+", f"{stitle}\n{body}"):
                if not clause.strip() or _DUPLICATE_WORD_NEG_RE.search(clause):
                    continue
                m_dup = _DUPLICATE_WORD_TYPO_RE.search(clause)
                if m_dup:
                    add_check(
                        "duplicate_word_typo",
                        "prose_style",
                        "warn",
                        "正文存在双字连打重复笔误",
                        f"“{stitle}”检测到疑似双字重打笔误（“{m_dup.group(0)}”），请通读核校并修正。",
                        section_title=stitle,
                        excerpt=m_dup.group(0),
                    )
                    break

        # AI / LLM conversation or AI visual insight posing as primary survey method
        if not is_ref_sec:
            for clause in re.split(r"[。！？!?\n；;]+", body):
                if not clause.strip() or _AI_METHOD_NEG_RE.search(clause):
                    continue
                m_aim = _AI_AS_PRIMARY_METHOD_RE.search(clause)
                if m_aim:
                    add_check(
                        "ai_as_primary_survey_method",
                        "integrity",
                        "error",
                        "智能辅助工具对话或视觉洞察冒充一手调查方法",
                        f"“{stitle}”出现“{m_aim.group(0)}”，严禁将向智能辅助工具提问或视觉洞察冒充一手调查方法与实地样本来源。",
                        section_title=stitle,
                        excerpt=m_aim.group(0),
                    )
                    break

        # Action section targeting statistically non-significant (p > 0.05) variables without mechanism explanation
        if _ACTION_SECTION_RE.search(stitle):
            flagged_nonsig_action = False
            for para in re.split(r"\n+", body):
                if not para.strip() or _ACTION_MECHANISM_GUARD_RE.search(para):
                    continue
                for sent in re.split(r"[。！？!?]+", para):
                    if not sent.strip() or _DIAGNOSTIC_TEST_RE.search(sent):
                        continue
                    if _NONSIG_MARKER_RE.search(sent) and _CORE_ACTION_TARGET_RE.search(sent):
                        add_check(
                            "nonsignificant_action_overreach",
                            "statistics",
                            "warn",
                            "对策将统计不显著变量直接列为核心改进靶点",
                            f"“{stitle}”在未给出机制失效、中介吸收或子群分化说明的情况下，将统计不显著（p > 0.05）的变量直接作为核心改进方向，请对齐显著实证断点。",
                            section_title=stitle,
                            excerpt=sent.strip()[:80],
                        )
                        flagged_nonsig_action = True
                        break
                    if nonsig_constructs and _CORE_ACTION_TARGET_RE.search(sent):
                        hit_var = next((v for v in sorted(nonsig_constructs, key=len, reverse=True) if v in sent), None)
                        if hit_var and not re.search(r"\bp\s*<\s*0\.0[015]", sent):
                            add_check(
                                "nonsignificant_action_overreach",
                                "statistics",
                                "warn",
                                "对策将前文不显著变量直接列为核心改进靶点",
                                f"“{stitle}”将前文统计检验不显著的变量“{hit_var}”直接列为重点改进靶点且缺乏机制说明，建议聚焦统计显著预测因子。",
                                section_title=stitle,
                                excerpt=sent.strip()[:80],
                            )
                            flagged_nonsig_action = True
                            break
                if flagged_nonsig_action:
                    break

        if _SRS_FORMULA_RE.search(body) and _COMPLEX_DESIGN_RE.search(full_text) and not _DEFF_RE.search(full_text):
            add_check(
                "srs_on_convenience_sample",
                "statistics",
                "warn",
                "复杂/非概率抽样套用纯 SRS 公式缺 Deff",
                f"“{stitle}”套用简单随机抽样公式但未体现设计效应 Deff 修正。",
                section_title=stitle,
            )

        # Wave 35: 4 Grand-Finals Specialty Method Red-Team Interceptors
        if not is_ref_sec:
            sec_probe = f"{stitle}\n{body}"
            for rule_code, detector in (
                ("fsqca_uncalibrated_or_low_pri", _detect_fsqca_pitfall),
                ("psm_causal_overreach_or_imbalance", _detect_psm_pitfall),
                ("kano_unpaired_or_mean_misuse", _detect_kano_pitfall),
                ("conjoint_excessive_cards_or_missing_optout", _detect_conjoint_pitfall),
            ):
                hit_pair = detector(sec_probe)
                if hit_pair is not None:
                    detail_msg, exc_txt = hit_pair
                    meta = GRAND_FINALS_METHOD_PITFALL_RULES[rule_code]
                    add_check(
                        rule_code,
                        meta["category"],
                        meta["severity"],
                        meta["title"],
                        f"“{stitle}”{detail_msg}",
                        section_title=stitle,
                        excerpt=exc_txt,
                    )

        if _CLUSTER_RE.search(body) and _CLS_RE.search(body) and re.search(r"(?:聚类标签|分群结果|簇类).{0,32}(?:作为目标|预测|验证分类|AUC|准确率)", body):
            add_check(
                "circular_cluster_classifier",
                "statistics",
                "error",
                "聚类标签再训练分类器的循环验证陷阱",
                f"“{stitle}”以 K-Means 聚类标签作为目标训练分类器并宣传高 AUC/准确率，请改用独立外部结果指标检验。",
                section_title=stitle,
            )

        if not is_ref_sec and not _is_appendix_section(sec) and _NLP_RE.search(body) and not _QUANT_LINK_RE.search(body):
            add_check(
                "orphan_nlp_section",
                "statistics",
                "warn",
                "孤立文本或词云模块未绑定定量题项",
                f"“{stitle}”仅单独展示词云或文本情感分，未与问卷定量题项或核心维度呼应。",
                section_title=stitle,
            )

        body_without_sim = _SIM_LEAK_RE.sub("", _FORMULA_OR_ANCHOR_RE.sub("", body))
        if _VISIBLE_CORNER_LENTICULAR_RE.search(body_without_sim):
            add_check(
                "bracket_punctuation_residue",
                "formatting",
                "warn",
                "正文残留非学术括号标点",
                f"“{stitle}”存在方头括号或直角引号残留，建议统一替换为标准中文双引号或连贯句式。",
                section_title=stitle,
            )

        zero_p = _ZERO_P_RE.search(body_without_sim)
        if zero_p:
            add_check(
                "zero_p_value_notation",
                "statistics",
                "warn",
                "p 值以零值显示，需核对原表精度",
                f"“{stitle}”出现“{zero_p.group(0)}”写法，请保留原表显示精度，如需报告显著性界限请核对未舍入的检验结果。",
                section_title=stitle,
                excerpt=zero_p.group(0),
            )

    # Cliche saturation across non-reference prose (>= 8 occurrences)
    non_ref_prose = "\n".join(
        [title, subtitle, *[f"{s['title']}\n{s['body']}" for s in sections if "文献" not in s["title"] and "参考" not in s["title"]]]
    )
    cliche_probe = _CLICHE_META_NEG_RE.sub("", non_ref_prose)
    cliche_counts = {term: cliche_probe.count(term) for term in CLICHE_TERMS if cliche_probe.count(term) > 0}
    total_cliches = sum(cliche_counts.values())
    if total_cliches >= 8:
        top_terms = sorted(cliche_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:4]
        preview = "、".join(f"{term}（{cnt}次）" for term, cnt in top_terms)
        add_check(
            "cliche_saturation",
            "prose_style",
            "warn",
            "高频公文与模板套话堆积",
            f"全文累计出现 {total_cliches} 次高频模板套话（{preview}），建议删减空洞套语并改用统计对比过渡。",
            excerpt=preview,
        )

    # Wave 36: 3 Mother-Insight & Narrative Coherence Red-Team Interceptors
    for nlp_sec_title, nlp_msg, nlp_exc in _find_orphan_nlp_sections(body_sections):
        meta_nlp = NARRATIVE_COHERENCE_RULES["orphan_nlp_or_wordcloud_section"]
        add_check(
            "orphan_nlp_or_wordcloud_section",
            meta_nlp["category"],
            meta_nlp["severity"],
            meta_nlp["title"],
            nlp_msg,
            section_title=nlp_sec_title,
            excerpt=nlp_exc,
        )

    bridge_count, bridge_hits = _find_robotic_announcer_bridges(body_sections)
    if bridge_count >= 2:
        meta_br = NARRATIVE_COHERENCE_RULES["robotic_chapter_announcer_bridge"]
        sec_names = list(dict.fromkeys(sec_t for sec_t, _ in bridge_hits))[:3]
        sec_preview = "、".join(f"“{n}”" for n in sec_names)
        add_check(
            "robotic_chapter_announcer_bridge",
            meta_br["category"],
            meta_br["severity"],
            meta_br["title"],
            f"在{sec_preview}等处累计出现 {bridge_count} 次“本章主要分析了…下一章将分析…”式机械报幕过渡，请改用基于前阶统计局限与未解悬念的三拍递进搭桥。",
            section_title=bridge_hits[0][0],
            excerpt=bridge_hits[0][1],
        )

    seg_disc = _detect_recommendation_segment_disconnect(body_sections, results)
    if seg_disc is not None:
        act_sec_title, seg_msg, seg_exc = seg_disc
        meta_seg = NARRATIVE_COHERENCE_RULES["recommendation_segment_disconnect"]
        add_check(
            "recommendation_segment_disconnect",
            meta_seg["category"],
            meta_seg["severity"],
            meta_seg["title"],
            seg_msg,
            section_title=act_sec_title,
            excerpt=seg_exc,
        )

    # Wave 37: 3 Econometric Mechanism & Dual-Volume Main-Body Red-Team Interceptors
    full_body_blob = "\n".join(
        f"{s['title']}\n{s['body']}"
        for s in body_sections
        if "摘要" not in s["title"] and "文献" not in s["title"] and "参考" not in s["title"]
    )
    qual_results = (
        data["quality"].get("results")
        if isinstance(data.get("quality"), dict) and isinstance(data["quality"].get("results"), list)
        else []
    )
    all_result_dicts = [r for r in [*results, *qual_results] if isinstance(r, dict)]
    has_validity_result_table = any(
        _SEM_AVE_CR_POSITIVE_RE.search(
            f"{r.get('method', '')}\n{r.get('title', '')}\n"
            + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
        )
        or re.search(r"psychometric[_\-\s]*validity", str(r.get("method") or ""), re.IGNORECASE)
        for r in all_result_dicts
    )
    has_spatial_result_table = any(
        _SPATIAL_MORAN_POSITIVE_RE.search(
            f"{r.get('method', '')}\n{r.get('title', '')}\n"
            + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
        )
        or re.search(r"spatial[_\-\s]*moran", str(r.get("method") or ""), re.IGNORECASE)
        for r in all_result_dicts
    )
    has_robustness_result_table = any(
        _ROBUSTNESS_EVIDENCE_POSITIVE_RE.search(
            f"{r.get('method', '')}\n{r.get('title', '')}\n"
            + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
        )
        or re.search(r"oster[_\-\s]*bounds|winsorize[_\-\s]*(?:robustness|subsample)", str(r.get("method") or ""), re.IGNORECASE)
        for r in all_result_dicts
    )
    has_raking_result_table = any(
        _RAKING_CALIBRATED_POSITIVE_RE.search(
            f"{r.get('method', '')}\n{r.get('title', '')}\n"
            + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
        )
        or re.search(r"raking[_\-\s]*(?:weights|post)", str(r.get("method") or ""), re.IGNORECASE)
        for r in all_result_dicts
    )
    has_fdr_result_table = any(
        (
            _FDR_CORRECTION_POSITIVE_RE.search(
                f"{r.get('method', '')}\n{r.get('title', '')}\n"
                + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
            )
            or re.search(r"fdr[_\-\s]*multiplicity", str(r.get("method") or ""), re.IGNORECASE)
        )
        and not any(
            re.search(r"UNCORRECTED_MULTIPLE_TESTING|FDR_Q_ABOVE_005|P_INFLATION", str(w), re.IGNORECASE)
            for w in (r.get("warnings") if isinstance(r.get("warnings"), list) else [])
        )
        for r in all_result_dicts
    )
    has_triangulation_result_table = any(
        re.search(r"mixed[_\-\s]*triangulation|三角互证", f"{r.get('method', '')}\n{r.get('title', '')}", re.IGNORECASE)
        and not any(
            re.search(r"DECOUPLED_QUAL_QUANT|ZERO_CONSTRUCT_MAPPING|LOW_COHENS_KAPPA|ORPHAN_INTERVIEW", str(w), re.IGNORECASE)
            for w in (r.get("warnings") if isinstance(r.get("warnings"), list) else [])
        )
        for r in all_result_dicts
    )
    has_rdd_result_table = any(
        re.search(r"sharp[_\-\s]*rdd|(?<![A-Za-z])rdd(?![A-Za-z])|断点回归", f"{r.get('method', '')}\n{r.get('title', '')}", re.IGNORECASE)
        and not any(
            re.search(
                r"RDD_DENSITY_MANIPULATION|RDD_GLOBAL_HIGH_ORDER_POLYNOMIAL|RDD_MISSING_CONTINUITY|RDD_BANDWIDTH_FRAGILE",
                str(w),
                re.IGNORECASE,
            )
            for w in (r.get("warnings") if isinstance(r.get("warnings"), list) else [])
        )
        for r in all_result_dicts
    )
    has_scm_result_table = any(
        re.search(r"synthetic[_\-\s]*control|(?<![A-Za-z])scm(?![A-Za-z])|合成控制", f"{r.get('method', '')}\n{r.get('title', '')}", re.IGNORECASE)
        and _SCM_PLACEBO_POSITIVE_RE.search(
            f"{r.get('method', '')}\n{r.get('title', '')}\n"
            + " ".join(str(h) for h in (r.get("headers") or []) if h is not None)
        )
        and not any(
            re.search(
                r"SCM_OUTSIDE_CONVEX_HULL|SCM_CONVEX_HULL_EXTRAPOLATION|SCM_NEGATIVE_DONOR_WEIGHT|SCM_POOR_PRE_TREATMENT_FIT|SCM_MISSING_PLACEBO",
                str(w),
                re.IGNORECASE,
            )
            for w in (r.get("warnings") if isinstance(r.get("warnings"), list) else [])
        )
        for r in all_result_dicts
    )
    has_uplift_result_table = any(
        re.search(r"uplift|qini|auuc|causal[_\-\s]*(?:tree|forest)|增益树|因果树", f"{r.get('method', '')}\n{r.get('title', '')}", re.IGNORECASE)
        and not any(
            re.search(
                r"UPLIFT_IN_SAMPLE_OVERFIT|UPLIFT_MISSING_HONEST_SPLIT|UPLIFT_QINI_AUUC_NONPOSITIVE|UPLIFT_NO_LEAF_EXCEEDS_COST",
                str(w),
                re.IGNORECASE,
            )
            for w in (r.get("warnings") if isinstance(r.get("warnings"), list) else [])
        )
        for r in all_result_dicts
    )
    body_only_blob = "\n".join(
        s["body"]
        for s in body_sections
        if "摘要" not in s["title"] and "文献" not in s["title"] and "参考" not in s["title"]
    )

    for bsec in body_sections:
        bstitle = bsec["title"]
        if "摘要" in bstitle or "文献" in bstitle or "参考" in bstitle:
            continue
        bprobe = f"{bstitle}\n{bsec['body']}"

        mod_hit = _detect_moderation_pitfall(bprobe, bsec["body"])
        if mod_hit is not None:
            m_msg, m_exc = mod_hit
            meta_m = ECONOMETRIC_AND_VOLUME_RULES["uncentered_moderation_or_high_vif"]
            add_check(
                "uncentered_moderation_or_high_vif",
                meta_m["category"],
                meta_m["severity"],
                meta_m["title"],
                f"“{bstitle}”{m_msg}",
                section_title=bstitle,
                excerpt=m_exc,
            )

        did_hit = _detect_did_pitfall(bprobe, full_body_blob)
        if did_hit is not None:
            d_msg, d_exc = did_hit
            meta_d = ECONOMETRIC_AND_VOLUME_RULES["did_without_parallel_trend"]
            add_check(
                "did_without_parallel_trend",
                meta_d["category"],
                meta_d["severity"],
                meta_d["title"],
                f"“{bstitle}”{d_msg}",
                section_title=bstitle,
                excerpt=d_exc,
            )

        raw_app_hit = _detect_raw_appendix_in_main_body(bsec)
        if raw_app_hit is not None:
            ra_msg, ra_exc = raw_app_hit
            meta_ra = ECONOMETRIC_AND_VOLUME_RULES["raw_appendix_stuffed_in_main_body"]
            add_check(
                "raw_appendix_stuffed_in_main_body",
                meta_ra["category"],
                meta_ra["severity"],
                meta_ra["title"],
                ra_msg,
                section_title=bstitle,
                excerpt=ra_exc,
            )

        # Wave 38: 3 Ordinal, LPA & IPA Red-Team Interceptors
        ord_hit = _detect_ordinal_parallel_pitfall(bprobe, full_body_blob)
        if ord_hit is not None:
            o_msg, o_exc = ord_hit
            meta_o = ORDINAL_LPA_IPA_RULES["ordinal_logit_missing_parallel_test"]
            add_check(
                "ordinal_logit_missing_parallel_test",
                meta_o["category"],
                meta_o["severity"],
                meta_o["title"],
                f"“{bstitle}”{o_msg}",
                section_title=bstitle,
                excerpt=o_exc,
            )

        lpa_hit = _detect_lpa_entropy_or_tiny_class_pitfall(bprobe)
        if lpa_hit is not None:
            l_msg, l_exc = lpa_hit
            meta_l = ORDINAL_LPA_IPA_RULES["lpa_low_entropy_or_tiny_spurious_class"]
            add_check(
                "lpa_low_entropy_or_tiny_spurious_class",
                meta_l["category"],
                meta_l["severity"],
                meta_l["title"],
                f"“{bstitle}”{l_msg}",
                section_title=bstitle,
                excerpt=l_exc,
            )

        ipa_hit = _detect_ipa_ceiling_pitfall(bprobe)
        if ipa_hit is not None:
            i_msg, i_exc = ipa_hit
            meta_i = ORDINAL_LPA_IPA_RULES["ipa_self_stated_ceiling_collapse"]
            add_check(
                "ipa_self_stated_ceiling_collapse",
                meta_i["category"],
                meta_i["severity"],
                meta_i["title"],
                f"“{bstitle}”{i_msg}",
                section_title=bstitle,
                excerpt=i_exc,
            )

        # Wave 39: 3 Psychometric Validity (AVE/CR/Fornell-Larcker/HTMT), Spatial Moran & Unrealistic Zero-Cost ROI Interceptors
        sem_val_hit = _detect_sem_validity_pitfall(bsec["body"] if _SEM_VALIDITY_TOPIC_RE.search(bsec["body"]) else bprobe, body_only_blob, has_validity_result_table)
        if sem_val_hit is not None:
            sv_msg, sv_exc = sem_val_hit
            meta_sv = PSYCHOMETRIC_SPATIAL_RULES["sem_missing_ave_or_fornell_larcker"]
            add_check(
                "sem_missing_ave_or_fornell_larcker",
                meta_sv["category"],
                meta_sv["severity"],
                meta_sv["title"],
                f"“{bstitle}”{sv_msg}",
                section_title=bstitle,
                excerpt=sv_exc,
            )

        sp_hit = _detect_spatial_moran_pitfall(bsec["body"] if _SPATIAL_CLAIM_RE.search(bsec["body"]) else bprobe, body_only_blob, has_spatial_result_table)
        if sp_hit is not None:
            sp_msg, sp_exc = sp_hit
            meta_sp = PSYCHOMETRIC_SPATIAL_RULES["spatial_spillover_without_moran_test"]
            add_check(
                "spatial_spillover_without_moran_test",
                meta_sp["category"],
                meta_sp["severity"],
                meta_sp["title"],
                f"“{bstitle}”{sp_msg}",
                section_title=bstitle,
                excerpt=sp_exc,
            )

        roi_hit = _detect_unrealistic_roi_pitfall(bprobe)
        if roi_hit is not None:
            r_msg, r_exc = roi_hit
            meta_r = PSYCHOMETRIC_SPATIAL_RULES["unrealistic_zero_cost_roi_claim"]
            add_check(
                "unrealistic_zero_cost_roi_claim",
                meta_r["category"],
                meta_r["severity"],
                meta_r["title"],
                f"“{bstitle}”{r_msg}",
                section_title=bstitle,
                excerpt=r_exc,
            )

        # Wave 40: 3 Robustness Sensitivity, Subgroup Cherry-Picking & Roadshow Slide Wall-of-Text Interceptors
        rob_hit = _detect_unverified_robustness_pitfall(bsec["body"], body_only_blob, has_robustness_result_table)
        if rob_hit is not None:
            rb_msg, rb_exc = rob_hit
            meta_rb = ROBUSTNESS_REHEARSAL_RULES["unverified_robustness_claim"]
            add_check(
                "unverified_robustness_claim",
                meta_rb["category"],
                meta_rb["severity"],
                meta_rb["title"],
                f"“{bstitle}”{rb_msg}",
                section_title=bstitle,
                excerpt=rb_exc,
            )

        sub_hit = _detect_subgroup_cherry_picking_pitfall(bsec["body"])
        if sub_hit is not None:
            sb_msg, sb_exc = sub_hit
            meta_sb = ROBUSTNESS_REHEARSAL_RULES["cherry_picked_subgroup_p_hacking"]
            add_check(
                "cherry_picked_subgroup_p_hacking",
                meta_sb["category"],
                meta_sb["severity"],
                meta_sb["title"],
                f"“{bstitle}”{sb_msg}",
                section_title=bstitle,
                excerpt=sb_exc,
            )

        sl_prose_hit = _detect_slide_prose_pitfall(bprobe)
        if sl_prose_hit is not None:
            sl_msg, sl_exc = sl_prose_hit
            meta_sl = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
            add_check(
                "overstuffed_roadshow_slide_wall_of_text",
                meta_sl["category"],
                meta_sl["severity"],
                meta_sl["title"],
                f"“{bstitle}”{sl_msg}",
                section_title=bstitle,
                excerpt=sl_exc,
            )

        # Wave 41: Unweighted Skew Generalization & Propensity Common-Support / SMD > 0.10 Spin
        skew_hit = _detect_unweighted_skew_generalization_pitfall(bsec["body"], body_only_blob, has_raking_result_table)
        if skew_hit is not None:
            sk_msg, sk_exc = skew_hit
            meta_sk = RAKING_AIPW_COMPLIANCE_RULES["unweighted_demographic_skew_generalization"]
            add_check(
                "unweighted_demographic_skew_generalization",
                meta_sk["category"],
                meta_sk["severity"],
                meta_sk["title"],
                f"“{bstitle}”{sk_msg}",
                section_title=bstitle,
                excerpt=sk_exc,
            )

        prop_hit = _detect_propensity_common_support_pitfall(bprobe)
        if prop_hit is not None:
            pp_msg, pp_exc = prop_hit
            meta_pp = RAKING_AIPW_COMPLIANCE_RULES["propensity_common_support_violation"]
            add_check(
                "propensity_common_support_violation",
                meta_pp["category"],
                meta_pp["severity"],
                meta_pp["title"],
                f"“{bstitle}”{pp_msg}",
                section_title=bstitle,
                excerpt=pp_exc,
            )

        # Wave 42: Uncorrected Multiple-Testing p-Inflation (BH-FDR / Holm-Bonferroni)
        fdr_hit = _detect_fdr_multiplicity_pitfall(bprobe, body_only_blob, has_fdr_result_table)
        if fdr_hit is not None:
            fd_msg, fd_exc = fdr_hit
            meta_fd = FDR_TRIANGULATION_PILOT_RULES["uncorrected_multiple_testing_p_inflation"]
            add_check(
                "uncorrected_multiple_testing_p_inflation",
                meta_fd["category"],
                meta_fd["severity"],
                meta_fd["title"],
                f"“{bstitle}”{fd_msg}",
                section_title=bstitle,
                excerpt=fd_exc,
            )

        # Wave 43: Sharp-RDD Manipulation / High-Order Global Polynomial & Weighting Concentration / n_eff Collapse
        rdd_hit = _detect_rdd_manipulation_or_poly_pitfall(bprobe, body_only_blob, has_rdd_result_table)
        if rdd_hit is not None:
            rd_msg, rd_exc = rdd_hit
            meta_rd = RDD_CONSISTENCY_EBAL_RULES["rdd_manipulation_or_global_polynomial_overfit"]
            add_check(
                "rdd_manipulation_or_global_polynomial_overfit",
                meta_rd["category"],
                meta_rd["severity"],
                meta_rd["title"],
                f"“{bstitle}”{rd_msg}",
                section_title=bstitle,
                excerpt=rd_exc,
            )

        wconc_hit = _detect_weighting_concentration_pitfall(bprobe, global_n)
        if wconc_hit is not None:
            wc_msg, wc_exc = wconc_hit
            meta_wc = RDD_CONSISTENCY_EBAL_RULES["entropy_or_weighting_extreme_concentration_unreported"]
            add_check(
                "entropy_or_weighting_extreme_concentration_unreported",
                meta_wc["category"],
                meta_wc["severity"],
                meta_wc["title"],
                f"“{bstitle}”{wc_msg}",
                section_title=bstitle,
                excerpt=wc_exc,
            )

        # Wave 44: Four-Way Mediation-Interaction / Over-100% Share & Synthetic Control Convex-Hull / Placebo Rank
        med_hit = _detect_fourway_mediation_pitfall(bprobe)
        if med_hit is not None:
            md_msg, md_exc = med_hit
            meta_md = FOURWAY_SCM_BUDGET_RULES["mediation_interaction_ignored_or_proportion_over_100pct"]
            add_check(
                "mediation_interaction_ignored_or_proportion_over_100pct",
                meta_md["category"],
                meta_md["severity"],
                meta_md["title"],
                f"“{bstitle}”{md_msg}",
                section_title=bstitle,
                excerpt=md_exc,
            )

        scm_hit = _detect_synthetic_control_pitfall(bprobe, body_only_blob, has_scm_result_table)
        if scm_hit is not None:
            sc_msg, sc_exc = scm_hit
            meta_sc = FOURWAY_SCM_BUDGET_RULES["synthetic_control_pre_fit_poor_or_extrapolation_convex_hull"]
            add_check(
                "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
                meta_sc["category"],
                meta_sc["severity"],
                meta_sc["title"],
                f"“{bstitle}”{sc_msg}",
                section_title=bstitle,
                excerpt=sc_exc,
            )

        # Wave 45: Honest Uplift / Qini AUUC Targeting & Conjoint Price-Slope WTP / Raw-Coef Extrapolation
        up_hit = _detect_uplift_qini_pitfall(bprobe, body_only_blob, has_uplift_result_table)
        if up_hit is not None:
            up_msg, up_exc = up_hit
            meta_up = UPLIFT_CONJOINT_CITATION_RULES["uplift_in_sample_overfit_or_negative_qini_targeting"]
            add_check(
                "uplift_in_sample_overfit_or_negative_qini_targeting",
                meta_up["category"],
                meta_up["severity"],
                meta_up["title"],
                f"“{bstitle}”{up_msg}",
                section_title=bstitle,
                excerpt=up_exc,
            )

        cjw_hit = _detect_conjoint_wtp_price_pitfall(bprobe)
        if cjw_hit is not None:
            cj_msg, cj_exc = cjw_hit
            meta_cj = UPLIFT_CONJOINT_CITATION_RULES["conjoint_wtp_price_sign_positive_or_utility_extrapolation"]
            add_check(
                "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
                meta_cj["category"],
                meta_cj["severity"],
                meta_cj["title"],
                f"“{bstitle}”{cj_msg}",
                section_title=bstitle,
                excerpt=cj_exc,
            )

    # Wave 44: Abstract-level #29/#30 & All-Main-Body-Section #31 Stacked Bare Tables + Document-Level Front-Heavy Starvation
    for w44_sec in body_sections:
        w44_stitle = w44_sec["title"]
        if _BIBLIO_ONLY_SECTION_RE.match(w44_stitle.strip()):
            continue
        if "摘要" in w44_stitle and w44_sec["body"].strip():
            abs_probe = f"{w44_stitle}\n{w44_sec['body']}"
            abs_med = _detect_fourway_mediation_pitfall(abs_probe)
            if abs_med is not None:
                amd_msg, amd_exc = abs_med
                meta_amd = FOURWAY_SCM_BUDGET_RULES["mediation_interaction_ignored_or_proportion_over_100pct"]
                add_check(
                    "mediation_interaction_ignored_or_proportion_over_100pct",
                    meta_amd["category"],
                    meta_amd["severity"],
                    meta_amd["title"],
                    f"“{w44_stitle}”{amd_msg}",
                    section_title=w44_stitle,
                    excerpt=amd_exc,
                )
            abs_scm = _detect_synthetic_control_pitfall(abs_probe, body_only_blob, has_scm_result_table)
            if abs_scm is not None:
                asc_msg, asc_exc = abs_scm
                meta_asc = FOURWAY_SCM_BUDGET_RULES["synthetic_control_pre_fit_poor_or_extrapolation_convex_hull"]
                add_check(
                    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
                    meta_asc["category"],
                    meta_asc["severity"],
                    meta_asc["title"],
                    f"“{w44_stitle}”{asc_msg}",
                    section_title=w44_stitle,
                    excerpt=asc_exc,
                )

        bare_hit = _detect_section_bare_table_stack_or_imbalance_pitfall(w44_sec)
        if bare_hit is not None:
            bh_msg, bh_exc = bare_hit
            meta_bh = FOURWAY_SCM_BUDGET_RULES["front_heavy_intro_starving_empirical_and_action_chapters"]
            add_check(
                "front_heavy_intro_starving_empirical_and_action_chapters",
                meta_bh["category"],
                meta_bh["severity"],
                meta_bh["title"],
                f"“{w44_stitle}”{bh_msg}",
                section_title=w44_stitle,
                excerpt=bh_exc,
            )

    imbalance_hit = _detect_front_heavy_chapter_imbalance(body_sections)
    if imbalance_hit is not None:
        imb_sec, imb_msg, imb_exc = imbalance_hit
        meta_imb = FOURWAY_SCM_BUDGET_RULES["front_heavy_intro_starving_empirical_and_action_chapters"]
        add_check(
            "front_heavy_intro_starving_empirical_and_action_chapters",
            meta_imb["category"],
            meta_imb["severity"],
            meta_imb["title"],
            imb_msg,
            section_title=imb_sec,
            excerpt=imb_exc,
        )

    # Wave 45: Abstract-level #32/#33 & Document/Section-level #34 Citation Provenance / Placeholder / Orphan Padding
    for w45_sec in body_sections:
        w45_stitle = w45_sec["title"]
        if "摘要" in w45_stitle and w45_sec["body"].strip():
            abs45_probe = f"{w45_stitle}\n{w45_sec['body']}"
            abs_up = _detect_uplift_qini_pitfall(abs45_probe, body_only_blob, has_uplift_result_table)
            if abs_up is not None:
                aup_msg, aup_exc = abs_up
                meta_aup = UPLIFT_CONJOINT_CITATION_RULES["uplift_in_sample_overfit_or_negative_qini_targeting"]
                add_check(
                    "uplift_in_sample_overfit_or_negative_qini_targeting",
                    meta_aup["category"],
                    meta_aup["severity"],
                    meta_aup["title"],
                    f"“{w45_stitle}”{aup_msg}",
                    section_title=w45_stitle,
                    excerpt=aup_exc,
                )
            abs_cj = _detect_conjoint_wtp_price_pitfall(abs45_probe)
            if abs_cj is not None:
                acj_msg, acj_exc = abs_cj
                meta_acj = UPLIFT_CONJOINT_CITATION_RULES["conjoint_wtp_price_sign_positive_or_utility_extrapolation"]
                add_check(
                    "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
                    meta_acj["category"],
                    meta_acj["severity"],
                    meta_acj["title"],
                    f"“{w45_stitle}”{acj_msg}",
                    section_title=w45_stitle,
                    excerpt=acj_exc,
                )

    for cit_sec, cit_msg, cit_exc in _detect_citation_fabrication_or_orphan_padding(sections, data):
        meta_cit = UPLIFT_CONJOINT_CITATION_RULES["fabricated_placeholder_citation_or_uncited_bibliography_padding"]
        add_check(
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
            meta_cit["category"],
            meta_cit["severity"],
            meta_cit["title"],
            cit_msg,
            section_title=cit_sec,
            excerpt=cit_exc,
        )

    # Wave 41 & Wave 42: Compliance, Orphan Qual-Quant Decoupling & Pilot-Sample Confusion across ALL non-reference sections
    for csec in sections:
        cstitle = csec["title"]
        if "文献" in cstitle or "参考" in cstitle or not csec["body"].strip():
            continue
        cprobe = f"{cstitle}\n{csec['body']}"
        auto_hit = _detect_unreviewed_automated_claim_pitfall(
            cprobe,
            require_blind=require_blind,
        )
        if auto_hit is not None:
            au_msg, au_exc = auto_hit
            meta_au = RAKING_AIPW_COMPLIANCE_RULES["unreviewed_automated_data_or_conclusion_claim"]
            add_check(
                "unreviewed_automated_data_or_conclusion_claim",
                meta_au["category"],
                meta_au["severity"],
                meta_au["title"],
                f"“{cstitle}”{au_msg}",
                section_title=cstitle,
                excerpt=au_exc,
            )

        qual_hit = _detect_orphan_qual_decoupled_pitfall(cstitle, csec["body"], has_triangulation_result_table)
        if qual_hit is not None:
            ql_msg, ql_exc = qual_hit
            meta_ql = FDR_TRIANGULATION_PILOT_RULES["orphan_qualitative_interview_decoupled_from_quant"]
            add_check(
                "orphan_qualitative_interview_decoupled_from_quant",
                meta_ql["category"],
                meta_ql["severity"],
                meta_ql["title"],
                f"“{cstitle}”{ql_msg}",
                section_title=cstitle,
                excerpt=ql_exc,
            )

        pilot_hit = _detect_pilot_formal_confusion_pitfall(cprobe)
        if pilot_hit is not None:
            pl_msg, pl_exc = pilot_hit
            meta_pl = FDR_TRIANGULATION_PILOT_RULES["pilot_sample_confused_with_formal_sample"]
            add_check(
                "pilot_sample_confused_with_formal_sample",
                meta_pl["category"],
                meta_pl["severity"],
                meta_pl["title"],
                f"“{cstitle}”{pl_msg}",
                section_title=cstitle,
                excerpt=pl_exc,
            )

    # Scan structured ResultSnapshots too
    for res in results:
        if not isinstance(res, dict):
            continue
        res_title = str(res.get("title") or "")
        method = str(res.get("method") or "")
        headers = res.get("headers") if isinstance(res.get("headers"), list) else []
        rows = res.get("rows") if isinstance(res.get("rows"), list) else []

        # Raw software/cluster tokens in structured result headers/rows/title
        table_strings = [res_title, *[str(h) for h in headers]]
        for r in rows:
            if isinstance(r, list):
                table_strings.extend(str(cell) for cell in r if isinstance(cell, str))
        joined_tbl = "\n".join(table_strings)
        m_tbl_raw = _RAW_SOFTWARE_TOKEN_RE.search(joined_tbl)
        if m_tbl_raw:
            add_check(
                "raw_software_or_cluster_token",
                "formatting",
                "error",
                "结果表残留未汉化软件字段或默认簇标签",
                f"结果表“{res_title}”出现“{m_tbl_raw.group(0)}”，请替换为规范中文学术变量或客群标签。",
                section_title=res_title,
                excerpt=m_tbl_raw.group(0),
            )

        # Heywood pathological standardized loading/coefficient in structured ResultSnapshot
        std_indices = [i for i, h in enumerate(headers) if _STD_COL_HEADER_RE.match(str(h).strip())]
        if std_indices:
            hit_heywood = False
            for r in rows:
                if not isinstance(r, list):
                    continue
                for idx in std_indices:
                    if 0 <= idx < len(r) and isinstance(r[idx], (int, float)) and not isinstance(r[idx], bool):
                        val = float(r[idx])
                        if 1.0 < abs(val) <= 50.0:
                            add_check(
                                "heywood_pathological_loading",
                                "statistics",
                                "error",
                                "结果表出现标准化载荷越界病态解",
                                f"结果表“{res_title}”中“{r[0] if r else ''}”标准化系数为 {val}（绝对值超过 1.0 属 Heywood 病态解），请核查模型识别与共线性。",
                                section_title=res_title,
                                excerpt=f"{headers[idx]}={val}",
                            )
                            hit_heywood = True
                            break
                if hit_heywood:
                    break

        if re.search(r"logit|logistic|probit", method, re.IGNORECASE):
            se_idx = next((i for i, h in enumerate(headers) if re.match(r"^(?:se|std\.?\s*error|标准误)$", str(h).strip(), re.IGNORECASE)), -1)
            or_idx = next((i for i, h in enumerate(headers) if re.match(r"^(?:or|odds\s*ratio|优势比)$", str(h).strip(), re.IGNORECASE)), -1)
            for r in rows:
                if not isinstance(r, list):
                    continue
                se_v = float(r[se_idx]) if 0 <= se_idx < len(r) and isinstance(r[se_idx], (int, float)) else 0.0
                or_v = float(r[or_idx]) if 0 <= or_idx < len(r) and isinstance(r[or_idx], (int, float)) else 0.0
                if se_v > 10 or or_v > 100:
                    add_check(
                        "complete_separation_se",
                        "statistics",
                        "error",
                        "结果表出现完全分离高标准误",
                        f"结果表“{res_title}”中“{r[0] if r else ''}”SE={se_v}/OR={or_v} 异常偏大。",
                        section_title=res_title,
                    )
                    break

        # Wave 35 structured ResultSnapshot checks for fsQCA, PSM, KANO, and Conjoint
        method_and_title = f"{method}\n{res_title}"
        res_warnings = [str(w) for w in (res.get("warnings") or [])] if isinstance(res.get("warnings"), list) else []

        if re.search(r"(?<![A-Za-z])(?:fsqca|csqca|mvqca|qca)(?![A-Za-z])|组态|真值表", method_and_title, re.IGNORECASE):
            con_idx = next(
                (
                    i
                    for i, h in enumerate(headers)
                    if re.match(r"^(?:原始一致性|组态一致性|充分性一致性|raw\s*consistency|consistency)$", str(h).strip(), re.IGNORECASE)
                ),
                -1,
            )
            pri_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:pri|pri\s*一致性|pri\s*consistency)$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            inc_idx = next(
                (i for i, h in enumerate(headers) if re.search(r"纳入|充分|结论|保留", str(h).strip())),
                -1,
            )
            for r in rows:
                if not isinstance(r, list):
                    continue
                if 0 <= inc_idx < len(r) and re.search(r"^(?:否|剔除|不纳入|0|false|no)$", str(r[inc_idx]).strip(), re.IGNORECASE):
                    continue
                con_val = float(r[con_idx]) if 0 <= con_idx < len(r) and isinstance(r[con_idx], (int, float)) and not isinstance(r[con_idx], bool) else None
                pri_val = float(r[pri_idx]) if 0 <= pri_idx < len(r) and isinstance(r[pri_idx], (int, float)) and not isinstance(r[pri_idx], bool) else None
                if (con_val is not None and con_val < 0.75) or (pri_val is not None and pri_val < 0.50):
                    meta = GRAND_FINALS_METHOD_PITFALL_RULES["fsqca_uncalibrated_or_low_pri"]
                    bad_stat = f"PRI={pri_val}" if (pri_val is not None and pri_val < 0.50) else f"一致性={con_val}"
                    add_check(
                        "fsqca_uncalibrated_or_low_pri",
                        meta["category"],
                        meta["severity"],
                        meta["title"],
                        f"结果表“{res_title}”中组态“{r[0] if r else ''}”的 {bad_stat} 未达充分组态底线（原始一致性需不低于 0.75、推荐不低于 0.80，PRI 需不低于 0.50、推荐不低于 0.70）。",
                        section_title=res_title,
                        excerpt=bad_stat,
                    )
                    break

        if re.search(r"(?<![A-Za-z])psm(?![A-Za-z])|倾向得分匹配|倾向值匹配", method_and_title, re.IGNORECASE):
            post_smd_idx = next(
                (
                    i
                    for i, h in enumerate(headers)
                    if re.match(r"^(?:匹配后\s*\|?smd\|?|post[-_\s]*\|?smd\|?|匹配后标准化均值差|匹配后标准偏误)$", str(h).strip(), re.IGNORECASE)
                ),
                -1,
            )
            if post_smd_idx >= 0 and _PSM_BALANCE_CLAIM_RE.search(full_text) and not _PSM_IMBALANCE_ACK_RE.search(full_text):
                for r in rows:
                    if not isinstance(r, list) or not (0 <= post_smd_idx < len(r)):
                        continue
                    cell = r[post_smd_idx]
                    if isinstance(cell, (int, float)) and not isinstance(cell, bool) and 0.20 < abs(float(cell)) <= 10.0:
                        meta = GRAND_FINALS_METHOD_PITFALL_RULES["psm_causal_overreach_or_imbalance"]
                        add_check(
                            "psm_causal_overreach_or_imbalance",
                            meta["category"],
                            meta["severity"],
                            meta["title"],
                            f"结果表“{res_title}”中协变量“{r[0] if r else ''}”匹配后 SMD={cell}（绝对值超过 0.20）但正文宣称已通过平衡性检验。",
                            section_title=res_title,
                            excerpt=f"SMD={cell}",
                        )
                        break

        if re.search(r"(?<![A-Za-z])kano(?![A-Za-z])|卡诺", method_and_title, re.IGNORECASE) and headers:
            has_likert_mean_col = any(
                re.search(r"满意度均值|李克特均值|单向均值|打分均值|likert\s*mean", str(h).strip(), re.IGNORECASE)
                for h in headers
            )
            has_kano_cat_col = any(
                re.search(r"kano\s*属性|卡诺属性|属性分类|需求属性|需求类别", str(h).strip(), re.IGNORECASE)
                for h in headers
            )
            has_paired_kano_col = any(
                re.search(r"better|worse|满意系数|不满意系数|必备|魅力|正反配对", str(h).strip(), re.IGNORECASE)
                for h in headers
            )
            if has_likert_mean_col and has_kano_cat_col and not has_paired_kano_col:
                meta = GRAND_FINALS_METHOD_PITFALL_RULES["kano_unpaired_or_mean_misuse"]
                add_check(
                    "kano_unpaired_or_mean_misuse",
                    meta["category"],
                    meta["severity"],
                    meta["title"],
                    f"结果表“{res_title}”仅列示单向满意度均值即直接给出卡诺属性分类，缺失正反双向配对频数及满意系数与不满意系数。",
                    section_title=res_title,
                )

        if re.search(r"conjoint|联合分析|选择实验|(?<![A-Za-z])(?:dce|cbc)(?![A-Za-z])", method_and_title, re.IGNORECASE):
            if (
                any("CONJOINT_MISSING_OPTOUT_BASELINE" in w for w in res_warnings)
                and _CONJOINT_ABS_PENETRATION_RE.search(full_text)
                and not _CONJOINT_NO_EXTRAPOLATE_GUARD_RE.search(full_text)
            ):
                meta = GRAND_FINALS_METHOD_PITFALL_RULES["conjoint_excessive_cards_or_missing_optout"]
                add_check(
                    "conjoint_excessive_cards_or_missing_optout",
                    meta["category"],
                    meta["severity"],
                    meta["title"],
                    f"结果表“{res_title}”已提示缺失退出基线（无“均不选择”项），但正文仍将模拟相对份额直接外推为市场绝对渗透率。",
                    section_title=res_title,
                )

        # Wave 37 structured ResultSnapshot checks for Moderation VIF & DID Parallel Trends
        if re.search(r"moderation|moderated|simple[-_\s]?slope|调节|简单斜率|交互效应", method_and_title, re.IGNORECASE):
            vif_idx = next(
                (
                    i
                    for i, h in enumerate(headers)
                    if re.match(r"^(?:中心化后\s*)?vif(?:\s*值)?$|^方差膨胀因子$", str(h).strip(), re.IGNORECASE)
                ),
                -1,
            )
            if vif_idx >= 0:
                for r in rows:
                    if isinstance(r, list) and 0 <= vif_idx < len(r) and isinstance(r[vif_idx], (int, float)) and not isinstance(r[vif_idx], bool):
                        if float(r[vif_idx]) > 10.0:
                            meta_mv = ECONOMETRIC_AND_VOLUME_RULES["uncentered_moderation_or_high_vif"]
                            add_check(
                                "uncentered_moderation_or_high_vif",
                                meta_mv["category"],
                                meta_mv["severity"],
                                meta_mv["title"],
                                f"结果表“{res_title}”中项“{r[0] if r else ''}”的 VIF={r[vif_idx]}（超过 10 共线性上限），请核查乘积交互项是否完成均值中心化。",
                                section_title=res_title,
                                excerpt=f"VIF={r[vif_idx]}",
                            )
                            break

        if re.search(r"(?<![A-Za-z])did(?![A-Za-z])|双重差分", method_and_title, re.IGNORECASE):
            violated_pt_warn = any(
                re.search(r"PARALLEL_TREND_VIOLATED|PRE_TREND_REJECTED|MISSING_PARALLEL_TREND", w, re.IGNORECASE)
                for w in res_warnings
            )
            has_pt_header = any(_DID_PARALLEL_TREND_POSITIVE_RE.search(str(h)) for h in headers)
            if violated_pt_warn or (not has_pt_header and not _DID_PARALLEL_TREND_POSITIVE_RE.search(full_text)):
                meta_dd = ECONOMETRIC_AND_VOLUME_RULES["did_without_parallel_trend"]
                add_check(
                    "did_without_parallel_trend",
                    meta_dd["category"],
                    meta_dd["severity"],
                    meta_dd["title"],
                    f"结果表“{res_title}”汇报了双重差分估计，但未通过或未提供事前平行趋势核验支持。",
                    section_title=res_title,
                )

        # Wave 38 structured ResultSnapshot checks for Ordinal Parallel-Lines, LPA Entropy/Tiny Class, and IPA Ceiling
        if re.search(r"ordinal|ologit|oprobit|有序\s*(?:logit|logistic|probit|回归)|累积优势", method_and_title, re.IGNORECASE):
            violated_ord_warn = any(
                re.search(r"PARALLEL_LINES?_VIOLATED|BRANT_REJECTED|PROPORTIONAL_ODDS_VIOLATED", w, re.IGNORECASE)
                for w in res_warnings
            )
            if violated_ord_warn and not _ORDINAL_ROBUST_FALLBACK_RE.search(full_text):
                meta_op = ORDINAL_LPA_IPA_RULES["ordinal_logit_missing_parallel_test"]
                add_check(
                    "ordinal_logit_missing_parallel_test",
                    meta_op["category"],
                    meta_op["severity"],
                    meta_op["title"],
                    f"结果表“{res_title}”提示违反平行线/比例优势假定，但正文未切换广义有序或分阈值稳健模型。",
                    section_title=res_title,
                )

        if re.search(r"(?<![A-Za-z])(?:lpa|lca)(?![A-Za-z])|潜在剖面|潜剖面|潜在类别|潜类别|latent[_\-\s]*(?:profile|class)", method_and_title, re.IGNORECASE):
            lpa_warn_hit = any(
                re.search(r"LOW_ENTROPY|TINY_CLASS|SPURIOUS_CLASS", w, re.IGNORECASE)
                for w in res_warnings
            )
            sel_idx = next((i for i, h in enumerate(headers) if re.search(r"最优|选定|采纳|selected", str(h), re.IGNORECASE)), -1)
            ent_idx = next((i for i, h in enumerate(headers) if re.match(r"^(?:entropy|分类熵|归一化熵|分类精确度)$", str(h).strip(), re.IGNORECASE)), -1)
            min_pct_idx = next((i for i, h in enumerate(headers) if re.search(r"最小类(?:别)?占比|min.*(?:pct|share|prop)", str(h).strip(), re.IGNORECASE)), -1)
            bad_lpa_stat: str | None = "告警标记" if lpa_warn_hit else None
            if bad_lpa_stat is None and (ent_idx >= 0 or min_pct_idx >= 0):
                for r in rows:
                    if not isinstance(r, list):
                        continue
                    if sel_idx >= 0:
                        if not (0 <= sel_idx < len(r) and re.search(r"^(?:是|yes|true|1|✓|★|最优)$", str(r[sel_idx]).strip(), re.IGNORECASE)):
                            continue
                    elif len(rows) > 1 and any(re.match(r"^k\s*$|类别数|剖面数", str(h).strip(), re.IGNORECASE) for h in headers):
                        continue
                    if 0 <= ent_idx < len(r) and isinstance(r[ent_idx], (int, float)) and not isinstance(r[ent_idx], bool) and float(r[ent_idx]) < 0.80:
                        bad_lpa_stat = f"Entropy={r[ent_idx]}"
                        break
                    if 0 <= min_pct_idx < len(r):
                        raw_cell = str(r[min_pct_idx]).strip().rstrip("%％")
                        try:
                            pct_num = float(raw_cell)
                            if 0.0 < pct_num < 5.0:
                                bad_lpa_stat = f"最小类占比={pct_num}%"
                                break
                        except ValueError:
                            pass
            if bad_lpa_stat is not None:
                meta_lp = ORDINAL_LPA_IPA_RULES["lpa_low_entropy_or_tiny_spurious_class"]
                add_check(
                    "lpa_low_entropy_or_tiny_spurious_class",
                    meta_lp["category"],
                    meta_lp["severity"],
                    meta_lp["title"],
                    f"结果表“{res_title}”存在低分类熵或极小伪类（{bad_lpa_stat}），不满足 Entropy >= 0.80 且最小类占比 >= 5% 稳健标准。",
                    section_title=res_title,
                    excerpt=bad_lpa_stat,
                )

        if (
            re.search(r"(?<![A-Za-z])ipa(?![A-Za-z])|重要(?:性|度)[\-—–]?(?:表现|绩效)", method_and_title, re.IGNORECASE)
            and not _IPA_CALIBRATED_REMEDY_RE.search(_IPA_NEGATED_REMEDY_STRIP_RE.sub(" ", method_and_title))
            and not _IPA_CALIBRATED_REMEDY_RE.search(_IPA_NEGATED_REMEDY_STRIP_RE.sub(" ", full_text))
        ):
            imp_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:主观)?重要(?:性|度)(?:均值|得分)?$|^importance$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            if imp_idx >= 0 and len(rows) >= 3:
                imp_vals = [
                    float(r[imp_idx])
                    for r in rows
                    if isinstance(r, list) and 0 <= imp_idx < len(r) and isinstance(r[imp_idx], (int, float)) and not isinstance(r[imp_idx], bool)
                ]
                if len(imp_vals) >= 3 and all(4.30 < v <= 5.00 for v in imp_vals):
                    meta_ip = ORDINAL_LPA_IPA_RULES["ipa_self_stated_ceiling_collapse"]
                    add_check(
                        "ipa_self_stated_ceiling_collapse",
                        meta_ip["category"],
                        meta_ip["severity"],
                        meta_ip["title"],
                        f"结果表“{res_title}”中全部 {len(imp_vals)} 项主观重要度得分均高于 4.30 分且未采用隐性衍生重要度或中心化校准。",
                        section_title=res_title,
                        excerpt=f"min={min(imp_vals):.2f}",
                    )

        # Wave 39 structured ResultSnapshot checks for Psychometric AVE/HTMT/Fornell-Larcker, Spatial Moran, and Unrealistic Zero-Cost ROI
        if re.search(
            r"(?<![A-Za-z])(?:cfa|sem|ave|htmt)(?![A-Za-z])|psychometric|fornell|验证性因子|结构方程|聚合效度|聚敛效度|区分效度|潜变量信效度",
            method_and_title,
            re.IGNORECASE,
        ):
            val_warn_hit = any(
                re.search(
                    r"AVE_BELOW_050|LOW_AVE|CONVERGENT_VALIDITY_FAILED|FORNELL_LARCKER_VIOLATED|DISCRIMINANT_VALIDITY_FAILED|HTMT_ABOVE_090|HTMT_VIOLATED",
                    w,
                    re.IGNORECASE,
                )
                for w in res_warnings
            )
            ave_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:ave|平均方差萃取(?:量|值)?|(?:聚敛|聚合|收敛)效度\s*ave)$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            cr_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:cr|组合信度|复合信度)$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            htmt_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:htmt|异质单质比率(?:\s*htmt)?)$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            sqrt_ave_idx = next(
                (i for i, h in enumerate(headers) if re.search(r"√\s*ave|sqrt\s*\(\s*ave\s*\)|ave\s*平方根", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            max_corr_idx = next(
                (i for i, h in enumerate(headers) if re.search(r"最大(?:绝对)?相关|构念(?:间)?相关|^\|?r\|?$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_val_stat: str | None = "效度告警" if val_warn_hit else None
            if bad_val_stat is None:
                for r in rows:
                    if not isinstance(r, list):
                        continue
                    if 0 <= ave_idx < len(r) and isinstance(r[ave_idx], (int, float)) and not isinstance(r[ave_idx], bool):
                        if 0.0 < float(r[ave_idx]) < 0.50:
                            bad_val_stat = f"AVE={r[ave_idx]}"
                            break
                    if 0 <= cr_idx < len(r) and isinstance(r[cr_idx], (int, float)) and not isinstance(r[cr_idx], bool):
                        if 0.0 < float(r[cr_idx]) < 0.70:
                            bad_val_stat = f"CR={r[cr_idx]}"
                            break
                    if 0 <= htmt_idx < len(r) and isinstance(r[htmt_idx], (int, float)) and not isinstance(r[htmt_idx], bool):
                        if float(r[htmt_idx]) >= 0.90:
                            bad_val_stat = f"HTMT={r[htmt_idx]}"
                            break
                    if (
                        0 <= sqrt_ave_idx < len(r)
                        and 0 <= max_corr_idx < len(r)
                        and isinstance(r[sqrt_ave_idx], (int, float))
                        and isinstance(r[max_corr_idx], (int, float))
                        and not isinstance(r[sqrt_ave_idx], bool)
                        and not isinstance(r[max_corr_idx], bool)
                    ):
                        if float(r[sqrt_ave_idx]) < abs(float(r[max_corr_idx])):
                            bad_val_stat = f"AVE平方根={r[sqrt_ave_idx]}<|r|={abs(float(r[max_corr_idx]))}"
                            break
            if bad_val_stat is not None and not _SEM_VALIDITY_REMEDIATION_RE.search(full_text):
                meta_sv_tbl = PSYCHOMETRIC_SPATIAL_RULES["sem_missing_ave_or_fornell_larcker"]
                add_check(
                    "sem_missing_ave_or_fornell_larcker",
                    meta_sv_tbl["category"],
                    meta_sv_tbl["severity"],
                    meta_sv_tbl["title"],
                    f"结果表“{res_title}”潜变量聚敛或区分效度不达标（{bad_val_stat}），不满足 AVE >= 0.50、CR >= 0.70、AVE平方根 > |r| 及 HTMT < 0.90 准则。",
                    section_title=res_title,
                    excerpt=bad_val_stat,
                )

        if re.search(r"spatial|空间溢出|空间滞后|空间杜宾|空间误差|空间集聚", method_and_title, re.IGNORECASE):
            sp_warn_hit = any(
                re.search(r"MISSING_MORAN_TEST|MORAN_NOT_SIGNIFICANT_SPILLOVER_SPIN|SPATIAL_UNVERIFIED", w, re.IGNORECASE)
                for w in res_warnings
            )
            has_moran_col = any(_SPATIAL_MORAN_POSITIVE_RE.search(str(h)) for h in headers) or bool(_SPATIAL_MORAN_POSITIVE_RE.search(method_and_title))
            if sp_warn_hit or (not has_moran_col and not _SPATIAL_MORAN_POSITIVE_RE.search(full_text)):
                meta_sp_tbl = PSYCHOMETRIC_SPATIAL_RULES["spatial_spillover_without_moran_test"]
                add_check(
                    "spatial_spillover_without_moran_test",
                    meta_sp_tbl["category"],
                    meta_sp_tbl["severity"],
                    meta_sp_tbl["title"],
                    f"结果表“{res_title}”汇报了空间溢出或空间回归估计，但缺失全局 Moran's I 或 LISA 空间自相关检验支持。",
                    section_title=res_title,
                )

        if re.search(r"roi|投入产出|对策预算|政策收益|action[_\-\s]*plan", method_and_title, re.IGNORECASE) and headers:
            cost_idx = next((i for i, h in enumerate(headers) if re.search(r"成本|预算|投入|经费|cost|budget", str(h), re.IGNORECASE)), -1)
            gain_idx = next((i for i, h in enumerate(headers) if re.search(r"预期(?:收益|效果|提升)|目标|roi|回报", str(h), re.IGNORECASE)), -1)
            if cost_idx >= 0 and gain_idx >= 0:
                for r in rows:
                    if not isinstance(r, list) or not (0 <= cost_idx < len(r) and 0 <= gain_idx < len(r)):
                        continue
                    cost_str = str(r[cost_idx]).strip()
                    gain_str = str(r[gain_idx]).strip()
                    is_zero_cost = bool(re.match(r"^(?:0(?:\.0+)?(?:\s*元|\s*万元)?|零成本|零预算|零投入)$", cost_str))
                    is_miracle_gain = bool(re.search(r"100\s*[%％]|百分之百|翻倍|翻番|暴涨|∞", gain_str))
                    if is_zero_cost and is_miracle_gain:
                        meta_r_tbl = PSYCHOMETRIC_SPATIAL_RULES["unrealistic_zero_cost_roi_claim"]
                        add_check(
                            "unrealistic_zero_cost_roi_claim",
                            meta_r_tbl["category"],
                            meta_r_tbl["severity"],
                            meta_r_tbl["title"],
                            f"结果表“{res_title}”将预算设定为“{cost_str}”却承诺“{gain_str}”，属违背边际资源约束的失真收益承诺。",
                            section_title=res_title,
                            excerpt=f"{cost_str}->{gain_str}",
                        )
                        break

        # Wave 40 structured ResultSnapshot checks for Oster/Winsorize Robustness & Subgroup Cherry-Picking
        if re.search(r"oster|winsor|稳健性|敏感性边界|未观测混淆", method_and_title, re.IGNORECASE):
            rob_warn_hit = any(
                re.search(r"OSTER_DELTA_BELOW_ONE|ROBUSTNESS_SIGN_FLIP|UNVERIFIED_ROBUSTNESS", w, re.IGNORECASE)
                for w in res_warnings
            )
            delta_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:oster\s*)?\|?\s*(?:δ|delta)\s*\*?\s*\|?$|^选择比阈值$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            low_delta_cell: str | None = None
            if delta_idx >= 0:
                for r in rows:
                    if isinstance(r, list) and 0 <= delta_idx < len(r) and isinstance(r[delta_idx], (int, float)) and not isinstance(r[delta_idx], bool):
                        if abs(float(r[delta_idx])) < 1.0:
                            low_delta_cell = f"|δ*|={abs(float(r[delta_idx])):.2f}"
                            break
            if (rob_warn_hit or low_delta_cell is not None) and (
                _ROBUSTNESS_STRONG_CLAIM_RE.search(full_text)
                or re.search(r"通过(?:了)?\s*Oster|不受(?:未观测混淆|遗漏变量)", full_text, re.IGNORECASE)
            ) and not _OSTER_FRAGILITY_ACK_RE.search(full_text):
                meta_rb_tbl = ROBUSTNESS_REHEARSAL_RULES["unverified_robustness_claim"]
                add_check(
                    "unverified_robustness_claim",
                    meta_rb_tbl["category"],
                    meta_rb_tbl["severity"],
                    meta_rb_tbl["title"],
                    f"结果表“{res_title}”提示稳健性或未观测混淆耐受度不足（{low_delta_cell or '稳健性告警'}），但正文仍断言核心结论高度稳健。",
                    section_title=res_title,
                    excerpt=low_delta_cell or "Oster<1.0",
                )

        if re.search(r"subgroup|heterogeneity|异质性(?:分析|检验|回归)|分组回归|分样本回归", method_and_title, re.IGNORECASE):
            sub_warn_hit = any(
                re.search(r"SUBGROUP_CHERRY_PICKED|MISSING_COMPLEMENTARY_SUBGROUP|INTERACTION_NONSIG_HETEROGENEITY_SPIN", w, re.IGNORECASE)
                for w in res_warnings
            )
            has_inter_col = any(re.search(r"交互|interaction|组间差异|chow", str(h), re.IGNORECASE) for h in headers)
            valid_rows = [r for r in rows if isinstance(r, list) and len(r) >= 2]
            if sub_warn_hit or (len(valid_rows) == 1 and not has_inter_col and not _SUBGROUP_COMPARISON_OR_INTERACTION_RE.search(body_only_blob)):
                meta_sb_tbl = ROBUSTNESS_REHEARSAL_RULES["cherry_picked_subgroup_p_hacking"]
                add_check(
                    "cherry_picked_subgroup_p_hacking",
                    meta_sb_tbl["category"],
                    meta_sb_tbl["severity"],
                    meta_sb_tbl["title"],
                    f"结果表“{res_title}”仅汇报单一孤立子群或缺失互补子群对照与组间交互显著性检验。",
                    section_title=res_title,
                )

        # Wave 41 structured ResultSnapshot checks for Raking / Kish n_eff, AIPW / IPW Common Support & SMD > 0.10, and Compliance Ledger
        if re.search(r"raking|post[_\-\s]*stratification|事后分层|迭代比例拟合", method_and_title, re.IGNORECASE):
            rak_warn_hit = any(
                re.search(r"EXTREME_WEIGHT_INFLATION|DEFF_W_EXCEEDED|KISH_NEFF_TOO_SMALL|UNWEIGHTED_SKEW_EXTRAPOLATION", w, re.IGNORECASE)
                for w in res_warnings
            )
            deff_w_idx = next((i for i, h in enumerate(headers) if re.match(r"^(?:deff_?w|加权设计效应(?:\s*deff_?w)?)$", str(h).strip(), re.IGNORECASE)), -1)
            neff_idx = next((i for i, h in enumerate(headers) if re.match(r"^(?:n_?eff|kish\s*n_?eff|kish\s*有效样本量)$", str(h).strip(), re.IGNORECASE)), -1)
            bad_rak_stat: str | None = "加权膨胀告警" if rak_warn_hit else None
            if bad_rak_stat is None:
                for r in rows:
                    if not isinstance(r, list):
                        continue
                    if 0 <= deff_w_idx < len(r) and isinstance(r[deff_w_idx], (int, float)) and not isinstance(r[deff_w_idx], bool) and float(r[deff_w_idx]) > 3.5:
                        bad_rak_stat = f"Deff_w={r[deff_w_idx]}"
                        break
                    if 0 <= neff_idx < len(r) and isinstance(r[neff_idx], (int, float)) and not isinstance(r[neff_idx], bool) and 0.0 < float(r[neff_idx]) < 30.0:
                        bad_rak_stat = f"n_eff={r[neff_idx]}"
                        break
            if bad_rak_stat is not None and _MACRO_MARKET_EXTRAPOLATION_RE.search(_SKEW_EXTRAPOLATION_NEG_GUARD_RE.sub(" ", body_only_blob)):
                meta_rk_tbl = RAKING_AIPW_COMPLIANCE_RULES["unweighted_demographic_skew_generalization"]
                add_check(
                    "unweighted_demographic_skew_generalization",
                    meta_rk_tbl["category"],
                    meta_rk_tbl["severity"],
                    meta_rk_tbl["title"],
                    f"结果表“{res_title}”加权诊断超限（{bad_rak_stat}），在此不稳定权重下不宜直接外推总体市场规模。",
                    section_title=res_title,
                    excerpt=bad_rak_stat,
                )

        if re.search(r"(?<![A-Za-z])(?:psm|ipw|aipw|iptw)(?![A-Za-z])|doubly[_\-\s]*robust|倾向得分|逆概率加权|双重稳健", method_and_title, re.IGNORECASE):
            prop_warn_hit = any(
                re.search(r"COMMON_SUPPORT_VIOLATED|EXTREME_IPW_WEIGHTS_UNTRIMMED|POST_WEIGHT_SMD_IMBALANCE|PROPENSITY_OVERLAP_FAILED", w, re.IGNORECASE)
                for w in res_warnings
            )
            post_w_smd_idx = next(
                (
                    i
                    for i, h in enumerate(headers)
                    if re.match(r"^(?:加权后\s*\|?smd\|?|配平后\s*\|?smd\|?|匹配后\s*\|?smd\|?|maxweightedabssmd)$", str(h).strip(), re.IGNORECASE)
                ),
                -1,
            )
            max_w_idx = next(
                (i for i, h in enumerate(headers) if re.match(r"^(?:最大(?:逆概率)?权重|max[_\s]*weight)$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_prop_stat: str | None = "共同支撑或均衡告警" if prop_warn_hit else None
            if bad_prop_stat is None:
                for r in rows:
                    if not isinstance(r, list):
                        continue
                    if 0 <= max_w_idx < len(r) and isinstance(r[max_w_idx], (int, float)) and not isinstance(r[max_w_idx], bool) and float(r[max_w_idx]) > 20.0:
                        bad_prop_stat = f"最大权重={r[max_w_idx]}"
                        break
                    if (
                        0 <= post_w_smd_idx < len(r)
                        and isinstance(r[post_w_smd_idx], (int, float))
                        and not isinstance(r[post_w_smd_idx], bool)
                        and 0.10 < abs(float(r[post_w_smd_idx])) <= 10.0
                        and _PROPENSITY_FULL_BALANCE_CLAIM_RE.search(full_text)
                        and not _PROPENSITY_HONEST_LIMITATION_RE.search(full_text)
                    ):
                        bad_prop_stat = f"|SMD|={abs(float(r[post_w_smd_idx])):.3f}"
                        break
            if bad_prop_stat is not None:
                meta_pp_tbl = RAKING_AIPW_COMPLIANCE_RULES["propensity_common_support_violation"]
                add_check(
                    "propensity_common_support_violation",
                    meta_pp_tbl["category"],
                    meta_pp_tbl["severity"],
                    meta_pp_tbl["title"],
                    f"结果表“{res_title}”存在共同支撑域违背、极端权重未修剪或配平后协变量失衡（{bad_prop_stat}）。",
                    section_title=res_title,
                    excerpt=bad_prop_stat,
                )

    # Wave 41 optional structured `complianceLedger` payload audit
    ledger_obj = data.get("complianceLedger") if isinstance(data.get("complianceLedger"), dict) else {}
    if ledger_obj:
        pledge = ledger_obj.get("dataIntegrityPledge") if isinstance(ledger_obj.get("dataIntegrityPledge"), dict) else {}
        blind_sum = ledger_obj.get("blindScanSummary") if isinstance(ledger_obj.get("blindScanSummary"), dict) else {}
        if (
            ledger_obj.get("compliancePassed") is False
            or pledge.get("humanVerifiedAllStatistics") is False
            or (require_blind and blind_sum.get("blindReviewPassed") is False)
        ):
            meta_au_ldg = RAKING_AIPW_COMPLIANCE_RULES["unreviewed_automated_data_or_conclusion_claim"]
            add_check(
                "unreviewed_automated_data_or_conclusion_claim",
                meta_au_ldg["category"],
                meta_au_ldg["severity"],
                meta_au_ldg["title"],
                "合规核定台账提示双盲匿名扫描未通过或核心统计量未经人工逐项复核，请完成脱敏与人工核验后再提交。",
                section_title="合规核定台账",
            )

    # Wave 42 structured ResultSnapshot audit for BH-FDR Multiplicity, Mixed-Methods Triangulation & Pilot/Formal Separation
    for w42_res in all_result_dicts:
        w42_title = str(w42_res.get("title") or "")
        w42_method = str(w42_res.get("method") or "")
        w42_mt = f"{w42_method}\n{w42_title}"
        w42_headers = w42_res.get("headers") if isinstance(w42_res.get("headers"), list) else []
        w42_rows = w42_res.get("rows") if isinstance(w42_res.get("rows"), list) else []
        w42_warns = [str(w) for w in (w42_res.get("warnings") or [])] if isinstance(w42_res.get("warnings"), list) else []

        if re.search(r"fdr|multiplicity|multiple[_\-\s]*test|多重检验|多重比较|族系误差", w42_mt, re.IGNORECASE):
            fdr_warn_hit = any(
                re.search(r"UNCORRECTED_MULTIPLE_TESTING|FDR_Q_ABOVE_005_SIGNIFICANT_SPIN|P_INFLATION_UNADJUSTED", w, re.IGNORECASE)
                for w in w42_warns
            )
            q_idx = next(
                (i for i, h in enumerate(w42_headers) if re.match(r"^(?:q_?\{?bh\}?|fdr\s*q(?:\s*值)?|p_?\{?holm\}?|校正后\s*[qp])$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            sig_col_idx = next(
                (i for i, h in enumerate(w42_headers) if re.search(r"校正后显著|稳健显著|结论|significant", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_fdr_stat: str | None = "多重检验未校正告警" if fdr_warn_hit else None
            if bad_fdr_stat is None and q_idx >= 0 and sig_col_idx >= 0:
                for r in w42_rows:
                    if not isinstance(r, list) or not (0 <= q_idx < len(r) and 0 <= sig_col_idx < len(r)):
                        continue
                    q_cell = r[q_idx]
                    if isinstance(q_cell, (int, float)) and not isinstance(q_cell, bool) and float(q_cell) >= 0.05:
                        if re.search(r"^(?:是|显著|通过|true|yes|稳健显著)$", str(r[sig_col_idx]).strip(), re.IGNORECASE):
                            bad_fdr_stat = f"q={q_cell}"
                            break
            if bad_fdr_stat is not None:
                meta_fd_tbl = FDR_TRIANGULATION_PILOT_RULES["uncorrected_multiple_testing_p_inflation"]
                add_check(
                    "uncorrected_multiple_testing_p_inflation",
                    meta_fd_tbl["category"],
                    meta_fd_tbl["severity"],
                    meta_fd_tbl["title"],
                    f"结果表“{w42_title or '多重假设检验表'}”存在未校正多重检验或校正后不显著强判显著问题（{bad_fdr_stat}）。",
                    section_title=w42_title or "多重假设检验表",
                    excerpt=bad_fdr_stat,
                )

        if re.search(r"mixed[_\-\s]*triangulation|triangulation|三角互证|三级编码|质性编码", w42_mt, re.IGNORECASE):
            tri_warn_hit = any(
                re.search(r"DECOUPLED_QUAL_QUANT|ZERO_CONSTRUCT_MAPPING|LOW_COHENS_KAPPA|ORPHAN_INTERVIEW_CODING", w, re.IGNORECASE)
                for w in w42_warns
            )
            kap_idx = next(
                (i for i, h in enumerate(w42_headers) if re.search(r"cohen'?s?\s*(?:κ|kappa)|(?<![A-Za-z])kappa(?![A-Za-z])|编码一致性", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_tri_stat: str | None = "定性定量脱节告警" if tri_warn_hit else None
            if bad_tri_stat is None and kap_idx >= 0 and _QUAL_KAPPA_SPIN_RE.search(full_text) and not _QUAL_KAPPA_HONEST_ACK_RE.search(full_text):
                for r in w42_rows:
                    if isinstance(r, list) and 0 <= kap_idx < len(r) and isinstance(r[kap_idx], (int, float)) and not isinstance(r[kap_idx], bool):
                        if 0.0 < float(r[kap_idx]) < 0.60:
                            bad_tri_stat = f"Cohen's κ={r[kap_idx]}"
                            break
            if bad_tri_stat is not None:
                meta_ql_tbl = FDR_TRIANGULATION_PILOT_RULES["orphan_qualitative_interview_decoupled_from_quant"]
                add_check(
                    "orphan_qualitative_interview_decoupled_from_quant",
                    meta_ql_tbl["category"],
                    meta_ql_tbl["severity"],
                    meta_ql_tbl["title"],
                    f"结果表“{w42_title or '混合方法三角互证表'}”存在构念映射缺失或编码一致性偏低问题（{bad_tri_stat}）。",
                    section_title=w42_title or "混合方法三角互证表",
                    excerpt=bad_tri_stat,
                )

        if any(
            re.search(r"PILOT_POOLED_INTO_FORMAL|PILOT_USED_FOR_FORMAL_INFERENCE|PILOT_SAMPLE_CONFUSED_WITH_FORMAL", w, re.IGNORECASE)
            for w in w42_warns
        ):
            meta_pl_tbl = FDR_TRIANGULATION_PILOT_RULES["pilot_sample_confused_with_formal_sample"]
            add_check(
                "pilot_sample_confused_with_formal_sample",
                meta_pl_tbl["category"],
                meta_pl_tbl["severity"],
                meta_pl_tbl["title"],
                f"结果表“{w42_title or '预调查与正式样本核验表'}”提示预调查小样本混入正式样本分母或直接用于正式推断。",
                section_title=w42_title or "预调查与正式样本核验表",
                excerpt="预调查混入正式样本",
            )

    # 4b. Wave 40 Roadshow Deck (`slides` / `roadshowSlides` / `defenseRehearsal`) Wall-of-Text, Pacing & Quantitative Anchor Audit
    raw_slides = data.get("slides") if isinstance(data.get("slides"), list) and data.get("slides") else (
        data.get("roadshowSlides") if isinstance(data.get("roadshowSlides"), list) else []
    )

    # Wave 43: Multi-Carrier Cross-Chapter Sample-Size & Core-Metric Contradiction + Structured RDD / EBAL / Consistency Audit
    contradiction_hit = _detect_cross_chapter_contradiction(sections, raw_slides, full_text)
    if contradiction_hit is not None:
        cc_sec, cc_msg, cc_exc = contradiction_hit
        meta_cc = RDD_CONSISTENCY_EBAL_RULES["cross_chapter_sample_size_or_metric_contradiction"]
        add_check(
            "cross_chapter_sample_size_or_metric_contradiction",
            meta_cc["category"],
            meta_cc["severity"],
            meta_cc["title"],
            cc_msg,
            section_title=cc_sec,
            excerpt=cc_exc,
        )

    cons_ledger = (
        data.get("consistencyLedger")
        if isinstance(data.get("consistencyLedger"), dict)
        else (data.get("consistencyCheck") if isinstance(data.get("consistencyCheck"), dict) else {})
    )
    if cons_ledger:
        conflict_cnt = cons_ledger.get("conflictCount")
        if cons_ledger.get("passed") is False or (
            isinstance(conflict_cnt, (int, float)) and not isinstance(conflict_cnt, bool) and conflict_cnt > 0
        ):
            meta_cc_ldg = RDD_CONSISTENCY_EBAL_RULES["cross_chapter_sample_size_or_metric_contradiction"]
            add_check(
                "cross_chapter_sample_size_or_metric_contradiction",
                meta_cc_ldg["category"],
                meta_cc_ldg["severity"],
                meta_cc_ldg["title"],
                "跨章统计口径一致性对账单检出摘要、正本或路演幻灯片之间存在样本分母或核心参数冲突，请逐项核改后再提交。",
                section_title="跨章一致性对账单",
            )

    for w43_res in all_result_dicts:
        w43_title = str(w43_res.get("title") or "")
        w43_method = str(w43_res.get("method") or "")
        w43_mt = f"{w43_method}\n{w43_title}"
        w43_headers = w43_res.get("headers") if isinstance(w43_res.get("headers"), list) else []
        w43_rows = w43_res.get("rows") if isinstance(w43_res.get("rows"), list) else []
        w43_warns = [str(w) for w in (w43_res.get("warnings") or [])] if isinstance(w43_res.get("warnings"), list) else []

        if re.search(r"sharp[_\-\s]*rdd|(?<![A-Za-z])rdd(?![A-Za-z])|断点回归", w43_mt, re.IGNORECASE):
            rdd_warn_hit = any(
                re.search(
                    r"RDD_DENSITY_MANIPULATION_DETECTED|RDD_GLOBAL_HIGH_ORDER_POLYNOMIAL|RDD_MISSING_CONTINUITY_OR_BANDWIDTH|RDD_BANDWIDTH_FRAGILE",
                    w,
                    re.IGNORECASE,
                )
                for w in w43_warns
            )
            poly_idx = next(
                (i for i, h in enumerate(w43_headers) if re.search(r"多项式阶数|poly[_\s]*order|polynomial", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            dens_p_idx = next(
                (i for i, h in enumerate(w43_headers) if re.search(r"密度检验\s*p|density[_\s]*p|操纵检验\s*p", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_rdd_stat: str | None = "断点识别前提告警" if rdd_warn_hit else None
            if bad_rdd_stat is None:
                for r in w43_rows:
                    if not isinstance(r, list):
                        continue
                    if 0 <= poly_idx < len(r) and isinstance(r[poly_idx], (int, float)) and not isinstance(r[poly_idx], bool) and float(r[poly_idx]) >= 4.0:
                        bad_rdd_stat = f"多项式阶数={int(r[poly_idx])}"
                        break
                    if (
                        0 <= dens_p_idx < len(r)
                        and isinstance(r[dens_p_idx], (int, float))
                        and not isinstance(r[dens_p_idx], bool)
                        and 0.0 <= float(r[dens_p_idx]) < 0.05
                        and not _RDD_MANIPULATION_HONEST_ACK_RE.search(full_text)
                    ):
                        bad_rdd_stat = f"密度检验p={r[dens_p_idx]}"
                        break
            if bad_rdd_stat is not None:
                meta_rd_tbl = RDD_CONSISTENCY_EBAL_RULES["rdd_manipulation_or_global_polynomial_overfit"]
                add_check(
                    "rdd_manipulation_or_global_polynomial_overfit",
                    meta_rd_tbl["category"],
                    meta_rd_tbl["severity"],
                    meta_rd_tbl["title"],
                    f"结果表“{w43_title or '断点回归表'}”存在高阶全局多项式过拟合或断点密度连续性违背问题（{bad_rdd_stat}）。",
                    section_title=w43_title or "断点回归表",
                    excerpt=bad_rdd_stat,
                )

        if any(
            re.search(
                r"CROSS_CHAPTER_SAMPLE_CONTRADICTION|CROSS_CARRIER_METRIC_MISMATCH|SAMPLE_DENOMINATOR_CONFLICT",
                w,
                re.IGNORECASE,
            )
            for w in w43_warns
        ):
            meta_cc_tbl = RDD_CONSISTENCY_EBAL_RULES["cross_chapter_sample_size_or_metric_contradiction"]
            add_check(
                "cross_chapter_sample_size_or_metric_contradiction",
                meta_cc_tbl["category"],
                meta_cc_tbl["severity"],
                meta_cc_ldg["title"] if "meta_cc_ldg" in locals() else meta_cc_tbl["title"],
                f"结果表“{w43_title or '跨章对账表'}”检出跨章节或跨载体统计分母与核心参数不一致。",
                section_title=w43_title or "跨章对账表",
                excerpt="跨章口径冲突",
            )

        if re.search(
            r"entropy[_\-\s]*balanc|(?<![A-Za-z])ebal(?![A-Za-z])|熵平衡|raking|post[_\-\s]*strat|事后分层",
            w43_mt,
            re.IGNORECASE,
        ):
            ebal_warn_hit = any(
                re.search(
                    r"EBAL_EXTREME_WEIGHT_CONCENTRATION|UNREPORTED_KISH_NEFF_COLLAPSE|EXTREME_WEIGHT_RATIO_OVER_10X|WEIGHT_CONCENTRATION_UNTRIMMED",
                    w,
                    re.IGNORECASE,
                )
                for w in w43_warns
            )
            w_ratio_idx = next(
                (i for i, h in enumerate(w43_headers) if re.search(r"最大权重倍数|max[_\s]*weight[_\s]*ratio|w_?max\s*/\s*mean", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_ebal_stat: str | None = "极端权重集中或有效样本坍缩告警" if ebal_warn_hit else None
            if bad_ebal_stat is None and w_ratio_idx >= 0 and not _WEIGHT_CONC_HONEST_GUARD_RE.search(full_text):
                for r in w43_rows:
                    if isinstance(r, list) and 0 <= w_ratio_idx < len(r) and isinstance(r[w_ratio_idx], (int, float)) and not isinstance(r[w_ratio_idx], bool):
                        if float(r[w_ratio_idx]) > 10.0:
                            bad_ebal_stat = f"最大权重倍数={r[w_ratio_idx]}"
                            break
            if bad_ebal_stat is not None:
                meta_wc_tbl = RDD_CONSISTENCY_EBAL_RULES["entropy_or_weighting_extreme_concentration_unreported"]
                add_check(
                    "entropy_or_weighting_extreme_concentration_unreported",
                    meta_wc_tbl["category"],
                    meta_wc_tbl["severity"],
                    meta_wc_tbl["title"],
                    f"结果表“{w43_title or '加权平衡诊断表'}”存在单样本极端权重超均值 10 倍或有效样本坍缩未截断问题（{bad_ebal_stat}）。",
                    section_title=w43_title or "加权平衡诊断表",
                    excerpt=bad_ebal_stat,
                )

    # Wave 44 structured `pageBudgetCheck` / `pageBudgetPlan` & `ResultSnapshot` audit (#29..#31)
    pb_check = (
        data.get("pageBudgetCheck")
        if isinstance(data.get("pageBudgetCheck"), dict)
        else (data.get("pageBudgetPlan") if isinstance(data.get("pageBudgetPlan"), dict) else {})
    )
    if pb_check:
        pb_bare_secs = (
            pb_check.get("consecutiveBareTableSections")
            if isinstance(pb_check.get("consecutiveBareTableSections"), list)
            else []
        )
        pb_warns = [
            str(w)
            for w in (
                (pb_check.get("warnings") if isinstance(pb_check.get("warnings"), list) else [])
                + (pb_check.get("issues") if isinstance(pb_check.get("issues"), list) else [])
            )
        ]
        pb_flag = bool(pb_bare_secs) or pb_check.get("frontHeavyImbalance") is True or any(
            re.search(
                r"FRONT_HEAVY|INTRO_SHARE_OVER|EMPIRICAL_.*STARV|CONSECUTIVE_.*TABLE|BARE_TABLE|头重脚轻|堆表无述",
                w,
                re.IGNORECASE,
            )
            for w in pb_warns
        )
        if pb_flag:
            meta_pb = FOURWAY_SCM_BUDGET_RULES["front_heavy_intro_starving_empirical_and_action_chapters"]
            add_check(
                "front_heavy_intro_starving_empirical_and_action_chapters",
                meta_pb["category"],
                meta_pb["severity"],
                meta_pb["title"],
                "正本篇幅配比与图表密度精算单检出头重脚轻篇章失衡或单节连续堆砌三张及以上统计裸表无文字解读，请优化章节结构后再提交。",
                section_title="篇幅与图表密度精算单",
            )

    for w44_res in all_result_dicts:
        w44_title = str(w44_res.get("title") or "")
        w44_method = str(w44_res.get("method") or "")
        w44_mt = f"{w44_method}\n{w44_title}"
        w44_headers = w44_res.get("headers") if isinstance(w44_res.get("headers"), list) else []
        w44_rows = w44_res.get("rows") if isinstance(w44_res.get("rows"), list) else []
        w44_warns = [str(w) for w in (w44_res.get("warnings") or [])] if isinstance(w44_res.get("warnings"), list) else []

        if re.search(r"fourway|four[_\-\s]*way|mediation|baron[_\-\s]*kenny|sobel|中介|四向分解", w44_mt, re.IGNORECASE):
            med_warn_hit = any(
                re.search(
                    r"MEDIATION_PROPORTION_OVER_100PCT|SUPPRESSION_MISREAD_AS_FULL_MEDIATION|SIGNIFICANT_XM_INTERACTION_IGNORED|NAIVE_AB_UNDER_XM_INTERACTION",
                    w,
                    re.IGNORECASE,
                )
                for w in w44_warns
            )
            prop_idx = next(
                (
                    i
                    for i, h in enumerate(w44_headers)
                    if re.search(r"中介(?:效应)?占比|间接(?:效应)?占比|总间接占比|PAI\s*\(%\)", str(h).strip(), re.IGNORECASE)
                ),
                -1,
            )
            bad_med_stat: str | None = "中介占比越界或忽略交互分解告警" if med_warn_hit else None
            if bad_med_stat is None and prop_idx >= 0 and not _MEDIATION_HONEST_SUPPRESSION_RE.search(full_text):
                for r in w44_rows:
                    if not isinstance(r, list) or not (0 <= prop_idx < len(r)):
                        continue
                    cell = r[prop_idx]
                    if isinstance(cell, (int, float)) and not isinstance(cell, bool) and float(cell) > 100.0:
                        bad_med_stat = f"中介占比={cell}%"
                        break
                    if isinstance(cell, str):
                        m_cp = re.match(r"^\s*(100\.\d*[1-9]\d*|10[1-9](?:\.\d+)?|1[1-9]\d(?:\.\d+)?|[2-9]\d{2}(?:\.\d+)?)\s*[%％]\s*$", cell)
                        if m_cp:
                            bad_med_stat = f"中介占比={m_cp.group(1)}%"
                            break
            if bad_med_stat is not None:
                meta_md_tbl = FOURWAY_SCM_BUDGET_RULES["mediation_interaction_ignored_or_proportion_over_100pct"]
                add_check(
                    "mediation_interaction_ignored_or_proportion_over_100pct",
                    meta_md_tbl["category"],
                    meta_md_tbl["severity"],
                    meta_md_tbl["title"],
                    f"结果表“{w44_title or '中介与四向分解表'}”存在中介占比超过 100% 或检出显著自变量与中介交互项却漏做四向分解问题（{bad_med_stat}）。",
                    section_title=w44_title or "中介与四向分解表",
                    excerpt=bad_med_stat,
                )

        if re.search(r"synthetic[_\-\s]*control|(?<![A-Za-z])scm(?![A-Za-z])|合成控制", w44_mt, re.IGNORECASE) and not _SCM_SUPPLY_CHAIN_GUARD_RE.search(w44_mt):
            scm_hard_warn = any(
                re.search(
                    r"SCM_CONVEX_HULL_EXTRAPOLATION|SCM_NEGATIVE_DONOR_WEIGHT|SCM_MISSING_PLACEBO|SCM_PLACEBO_P_NONSIGNIFICANT_SPIN",
                    w,
                    re.IGNORECASE,
                )
                for w in w44_warns
            )
            scm_diag_warn = (
                not _SCM_HONEST_RETREAT_RE.search(full_text)
                and any(
                    re.search(
                        r"SCM_OUTSIDE_CONVEX_HULL|SCM_POOR_PRE_TREATMENT_FIT|SCM_PLACEBO_RANK_NOT_SIGNIFICANT",
                        w,
                        re.IGNORECASE,
                    )
                    for w in w44_warns
                )
            )
            w_col_idx = next(
                (i for i, h in enumerate(w44_headers) if re.search(r"捐赠权重|合成权重|donor[_\s]*weight", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            pl_p_idx = next(
                (i for i, h in enumerate(w44_headers) if re.search(r"p_?placebo|安慰剂(?:排位)?\s*p", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_scm_stat: str | None = "合成控制凸包或安慰剂排位告警" if (scm_hard_warn or scm_diag_warn) else None
            if bad_scm_stat is None:
                for r in w44_rows:
                    if not isinstance(r, list):
                        continue
                    if 0 <= w_col_idx < len(r) and isinstance(r[w_col_idx], (int, float)) and not isinstance(r[w_col_idx], bool) and float(r[w_col_idx]) < -1e-6:
                        bad_scm_stat = f"负捐赠权重={r[w_col_idx]}"
                        break
                    if (
                        0 <= pl_p_idx < len(r)
                        and isinstance(r[pl_p_idx], (int, float))
                        and not isinstance(r[pl_p_idx], bool)
                        and float(r[pl_p_idx]) >= 0.10
                        and not _SCM_HONEST_RETREAT_RE.search(full_text)
                    ):
                        bad_scm_stat = f"p_placebo={r[pl_p_idx]}"
                        break
            if bad_scm_stat is not None:
                meta_sc_tbl = FOURWAY_SCM_BUDGET_RULES["synthetic_control_pre_fit_poor_or_extrapolation_convex_hull"]
                add_check(
                    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
                    meta_sc_tbl["category"],
                    meta_sc_tbl["severity"],
                    meta_sc_tbl["title"],
                    f"结果表“{w44_title or '合成控制评估表'}”存在越出凸包负权重外推、事前拟合失真或安慰剂排位未达显著门槛问题（{bad_scm_stat}）。",
                    section_title=w44_title or "合成控制评估表",
                    excerpt=bad_scm_stat,
                )

        if any(
            re.search(r"FRONT_HEAVY_CHAPTER_IMBALANCE|CONSECUTIVE_UNINTERPRETED_TABLES|STACKED_BARE_TABLES", w, re.IGNORECASE)
            for w in w44_warns
        ):
            meta_bh_tbl = FOURWAY_SCM_BUDGET_RULES["front_heavy_intro_starving_empirical_and_action_chapters"]
            add_check(
                "front_heavy_intro_starving_empirical_and_action_chapters",
                meta_bh_tbl["category"],
                meta_bh_tbl["severity"],
                meta_bh_tbl["title"],
                f"结果表“{w44_title or '篇章密度核验表'}”提示正本头重脚轻或单节连续堆砌多张裸表无文字解读。",
                section_title=w44_title or "篇章密度核验表",
                excerpt="篇章失衡或堆表无述",
            )

    # Wave 45 structured `citationProvenanceCheck` / `citationProvenanceLedger` & `ResultSnapshot` audit (#32..#34)
    cit_check = (
        data.get("citationProvenanceCheck")
        if isinstance(data.get("citationProvenanceCheck"), dict)
        else (data.get("citationProvenanceLedger") if isinstance(data.get("citationProvenanceLedger"), dict) else {})
    )
    if cit_check:
        fab_list = cit_check.get("fabricatedPlaceholders") if isinstance(cit_check.get("fabricatedPlaceholders"), list) else []
        dang_list = cit_check.get("danglingCitations") if isinstance(cit_check.get("danglingCitations"), list) else []
        orph_list = cit_check.get("orphanReferences") if isinstance(cit_check.get("orphanReferences"), list) else []
        ref_cnt = cit_check.get("referenceCount")
        ref_total = int(ref_cnt) if isinstance(ref_cnt, (int, float)) and not isinstance(ref_cnt, bool) and ref_cnt > 0 else len(orph_list)
        cit_warns = [
            str(w.get("code") if isinstance(w, dict) else w)
            for w in (cit_check.get("warnings") if isinstance(cit_check.get("warnings"), list) else [])
        ]
        orphan_padded = len(orph_list) >= 3 and ref_total >= 4 and (len(orph_list) / float(ref_total)) >= 0.40
        cit_flag = (
            bool(fab_list)
            or bool(dang_list)
            or orphan_padded
            or any(
                re.search(
                    r"FABRICATED_PLACEHOLDER|PLACEHOLDER_CITATION|DANGLING_CITATION|ORPHAN_BIBLIOGRAPHY_PADDING|UNCITED_PADDING",
                    cw,
                    re.IGNORECASE,
                )
                for cw in cit_warns
            )
        )
        if cit_flag:
            meta_cp = UPLIFT_CONJOINT_CITATION_RULES["fabricated_placeholder_citation_or_uncited_bibliography_padding"]
            add_check(
                "fabricated_placeholder_citation_or_uncited_bibliography_padding",
                meta_cp["category"],
                meta_cp["severity"],
                meta_cp["title"],
                "引文溯源核验台账检出虚假占位引文、正文悬空引文标号或堆砌大量未引用凑数孤儿文献，请逐条核改后再提交。",
                section_title="引文溯源核验台账",
            )

    for w45_res in all_result_dicts:
        w45_title = str(w45_res.get("title") or "")
        w45_method = str(w45_res.get("method") or "")
        w45_mt = f"{w45_method}\n{w45_title}"
        w45_headers = w45_res.get("headers") if isinstance(w45_res.get("headers"), list) else []
        w45_rows = w45_res.get("rows") if isinstance(w45_res.get("rows"), list) else []
        w45_warns = [str(w) for w in (w45_res.get("warnings") if isinstance(w45_res.get("warnings"), list) else [])]

        if re.search(r"uplift|qini|auuc|causal[_\-\s]*(?:tree|forest)|增益树|因果树", w45_mt, re.IGNORECASE):
            up_hard_warn = any(
                re.search(
                    r"UPLIFT_IN_SAMPLE_OVERFIT|UPLIFT_MISSING_HONEST_SPLIT|UPLIFT_NEGATIVE_AUUC_EXPANSION_SPIN|UPLIFT_COST_EXCEEDS_GAIN_ROLLOUT",
                    w,
                    re.IGNORECASE,
                )
                for w in w45_warns
            )
            up_diag_warn = (
                not _UPLIFT_HONEST_HALT_RE.search(full_text)
                and any(
                    re.search(r"UPLIFT_QINI_AUUC_NONPOSITIVE|UPLIFT_NO_LEAF_EXCEEDS_COST", w, re.IGNORECASE)
                    for w in w45_warns
                )
            )
            auuc_idx = next(
                (i for i, h in enumerate(w45_headers) if re.search(r"^(?:qini\s*)?auuc$", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_up_stat: str | None = "异质增益树过拟合或负净增益告警" if (up_hard_warn or up_diag_warn) else None
            if bad_up_stat is None and auuc_idx >= 0 and not _UPLIFT_HONEST_HALT_RE.search(full_text):
                for r in w45_rows:
                    if isinstance(r, list) and 0 <= auuc_idx < len(r) and isinstance(r[auuc_idx], (int, float)) and not isinstance(r[auuc_idx], bool):
                        if float(r[auuc_idx]) <= 0.0:
                            bad_up_stat = f"AUUC={r[auuc_idx]}"
                            break
            if bad_up_stat is not None:
                meta_up_tbl = UPLIFT_CONJOINT_CITATION_RULES["uplift_in_sample_overfit_or_negative_qini_targeting"]
                add_check(
                    "uplift_in_sample_overfit_or_negative_qini_targeting",
                    meta_up_tbl["category"],
                    meta_up_tbl["severity"],
                    meta_up_tbl["title"],
                    f"结果表“{w45_title or '异质增益靶向表'}”存在样本内重代入过拟合、Qini 净增益面积不大于 0 或低于投放成本问题（{bad_up_stat}）。",
                    section_title=w45_title or "异质增益靶向表",
                    excerpt=bad_up_stat,
                )

        if re.search(r"conjoint|part[_\-\s]*worth|(?<![A-Za-z])wtp(?![A-Za-z])|联合分析|离散选择|支付意愿", w45_mt, re.IGNORECASE):
            cj_hard_warn = any(
                re.search(
                    r"CONJOINT_WTP_DIVISION_BLOWUP|CONJOINT_UNNORMALIZED_RAW_COEF_COMPARISON|CONJOINT_RI_SUM_NOT_100PCT|CONJOINT_POSITIVE_PRICE_WTP_SPIN",
                    w,
                    re.IGNORECASE,
                )
                for w in w45_warns
            )
            cj_slope_warn = (
                not _CONJOINT_WTP_HONEST_ABORT_RE.search(full_text)
                and any(re.search(r"CONJOINT_PRICE_SLOPE_NONNEGATIVE|PRICE_SLOPE_ABNORMAL", w, re.IGNORECASE) for w in w45_warns)
            )
            pslope_idx = next(
                (i for i, h in enumerate(w45_headers) if re.search(r"价格(?:效用)?(?:斜率|系数)|price[_\s]*slope|β_?price", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            wtp_idx = next(
                (i for i, h in enumerate(w45_headers) if re.search(r"(?<![A-Za-z])wtp(?![A-Za-z])|边际支付意愿|支付溢价", str(h).strip(), re.IGNORECASE)),
                -1,
            )
            bad_cj_stat: str | None = "价格斜率非负或跨量纲原始系数误用告警" if (cj_hard_warn or cj_slope_warn) else None
            if bad_cj_stat is None and pslope_idx >= 0 and not _CONJOINT_WTP_HONEST_ABORT_RE.search(full_text):
                for r in w45_rows:
                    if not isinstance(r, list) or not (0 <= pslope_idx < len(r)):
                        continue
                    ps_val = r[pslope_idx]
                    if isinstance(ps_val, (int, float)) and not isinstance(ps_val, bool) and float(ps_val) >= 0.0:
                        has_pos_wtp = (
                            wtp_idx < 0
                            or (0 <= wtp_idx < len(r) and isinstance(r[wtp_idx], (int, float)) and not isinstance(r[wtp_idx], bool))
                        )
                        if has_pos_wtp:
                            bad_cj_stat = f"价格斜率={ps_val}"
                            break
            if bad_cj_stat is not None:
                meta_cj_tbl = UPLIFT_CONJOINT_CITATION_RULES["conjoint_wtp_price_sign_positive_or_utility_extrapolation"]
                add_check(
                    "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
                    meta_cj_tbl["category"],
                    meta_cj_tbl["severity"],
                    meta_cj_tbl["title"],
                    f"结果表“{w45_title or '联合分析与支付意愿表'}”存在价格效用斜率非负仍换算 WTP、近零除爆炸或跨量纲原始系数直接比较问题（{bad_cj_stat}）。",
                    section_title=w45_title or "联合分析与支付意愿表",
                    excerpt=bad_cj_stat,
                )

        if any(
            re.search(r"FABRICATED_CITATION_PLACEHOLDER|UNCITED_BIBLIOGRAPHY_PADDING|DANGLING_CITATION_MARKER", w, re.IGNORECASE)
            for w in w45_warns
        ):
            meta_cit_tbl = UPLIFT_CONJOINT_CITATION_RULES["fabricated_placeholder_citation_or_uncited_bibliography_padding"]
            add_check(
                "fabricated_placeholder_citation_or_uncited_bibliography_padding",
                meta_cit_tbl["category"],
                meta_cit_tbl["severity"],
                meta_cit_tbl["title"],
                f"结果表“{w45_title or '引文核验表'}”提示存在虚假占位引文、未引用孤儿文献凑数或悬空引文标号。",
                section_title=w45_title or "引文核验表",
                excerpt="引文溯源异常",
            )
    rehearsal_obj = data.get("defenseRehearsal") if isinstance(data.get("defenseRehearsal"), dict) else {}
    rehearsal_timings = rehearsal_obj.get("slideTimings") if isinstance(rehearsal_obj.get("slideTimings"), list) else []

    alloc_secs: list[float] = []
    for idx_sl, sl in enumerate(raw_slides, 1):
        if not isinstance(sl, dict):
            continue
        sl_title = str(sl.get("title") or f"第{idx_sl}页幻灯片").strip()
        sl_label = f"路演第{idx_sl}页"
        sl_body = str(sl.get("body") or "")
        sl_aside = str(sl.get("aside") or "")
        sl_layout = str(sl.get("layout") or "").strip().lower()
        vis_body = re.sub(r"[\s*•·\-—–]+", "", sl_body)

        # (1) Single-slide wall of text (> 280 visible chars or >= 200 unbroken single-paragraph prose wall)
        is_unbroken_wall = (
            len(vis_body) >= 200
            and "\n" not in sl_body.strip()
            and "•" not in sl_body
            and "·" not in sl_body
        )
        if len(vis_body) > 280 or is_unbroken_wall:
            meta_sl_w = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
            add_check(
                "overstuffed_roadshow_slide_wall_of_text",
                meta_sl_w["category"],
                meta_sl_w["severity"],
                meta_sl_w["title"],
                f"{sl_label}（“{sl_title[:28]}”）单页可见净字数达 {len(vis_body)} 字或呈无分点整段文字墙，超过 280 字路演精炼上限，请提炼为三至四条短句要点。",
                section_title=sl_label,
                excerpt=vis_body[:60],
            )
            continue

        # (2) Speaking speed / CPM overload (> 260 chars/min)
        est_cpm = sl.get("estimatedCpm")
        alloc_s = sl.get("allocatedSeconds")
        if isinstance(alloc_s, (int, float)) and not isinstance(alloc_s, bool) and alloc_s > 0:
            alloc_secs.append(float(alloc_s))
            if est_cpm is None and isinstance(sl.get("oralScript"), str) and sl["oralScript"].strip():
                script_len = len(re.sub(r"\s+", "", sl["oralScript"]))
                est_cpm = (script_len / float(alloc_s)) * 60.0
        if (isinstance(est_cpm, (int, float)) and not isinstance(est_cpm, bool) and float(est_cpm) > 260.0) or str(sl.get("pacingStatus") or "") == "too_fast":
            cpm_disp = int(round(float(est_cpm))) if isinstance(est_cpm, (int, float)) else 261
            meta_sl_p = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
            add_check(
                "overstuffed_roadshow_slide_wall_of_text",
                meta_sl_p["category"],
                meta_sl_p["severity"],
                meta_sl_p["title"],
                f"{sl_label}（“{sl_title[:28]}”）陈述语速达 {cpm_disp} 字每分钟（超过 260 字每分钟上限），易导致现场超时卡壳，请精简口播讲稿。",
                section_title=sl_label,
                excerpt=f"{cpm_disp}字/分钟",
            )
            continue

        # (3) Non-cover content slide lacking any quantitative anchor
        if (
            sl_layout not in ("cover", "title", "divider", "section", "closing", "thankyou")
            and len(vis_body) >= 24
            and not re.search(r"\d", f"{sl_title}\n{sl_body}\n{sl_aside}")
        ):
            meta_sl_q = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
            add_check(
                "overstuffed_roadshow_slide_wall_of_text",
                meta_sl_q["category"],
                meta_sl_q["severity"],
                meta_sl_q["title"],
                f"{sl_label}（“{sl_title[:28]}”）全页均为定性空泛表述，缺失样本量、效应量或关键百分比等量化证据锚点。",
                section_title=sl_label,
                excerpt=vis_body[:60],
            )

    if len(alloc_secs) == 10 and abs(sum(alloc_secs) - 600.0) > 5.0:
        meta_sl_tot = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
        add_check(
            "overstuffed_roadshow_slide_wall_of_text",
            meta_sl_tot["category"],
            meta_sl_tot["severity"],
            meta_sl_tot["title"],
            f"10 页路演配速总时长为 {int(round(sum(alloc_secs)))} 秒，偏离全国总决赛 600 秒（10 分钟）标准预算。",
            section_title="路演全局配速",
            excerpt=f"{int(round(sum(alloc_secs)))}秒",
        )

    for idx_rt, rt in enumerate(rehearsal_timings, 1):
        if not isinstance(rt, dict):
            continue
        rt_cpm = rt.get("estimatedCpm")
        if (isinstance(rt_cpm, (int, float)) and not isinstance(rt_cpm, bool) and float(rt_cpm) > 260.0) or str(rt.get("pacingStatus") or "") == "too_fast":
            meta_rt = ROBUSTNESS_REHEARSAL_RULES["overstuffed_roadshow_slide_wall_of_text"]
            st_lbl = str(rt.get("stageLabel") or f"路演第{idx_rt}页")
            add_check(
                "overstuffed_roadshow_slide_wall_of_text",
                meta_rt["category"],
                meta_rt["severity"],
                meta_rt["title"],
                f"演练配速表“{st_lbl}”语速超限（超过 260 字每分钟上限），请压缩该页陈述字数。",
                section_title=st_lbl,
            )

    # 5. Exhibit Numbering & AI Disclosure Check
    captions = _CAPTION_NUM_RE.findall(full_text)
    if len(sections) >= 4 and not captions and not results:
        add_check("missing_numbered_exhibits", "formatting", "warn", "缺少标准编号图表题注", "正文中未检测到标准“表 X-X / 图 X-X”题注或已登记统计结果。")

    if len(sections) >= 4 and not _AI_DISCLOSURE_RE.search(full_text):
        add_check(
            "missing_ai_disclosure",
            "compliance",
            "info",
            "建议补充辅助工具使用合规声明",
            "正赛提交前建议在文末附录补充第十七届要求的辅助工具使用范围核查声明（人机协同台账）。",
        )

    return summarize_checks(checks)


def summarize_checks(checks: list[dict[str, Any]]) -> dict[str, Any]:
    """Score the combined check list using the gate's severity weights."""
    errors = sum(1 for c in checks if c["severity"] == "error")
    warnings = sum(1 for c in checks if c["severity"] == "warn")
    infos = sum(1 for c in checks if c["severity"] == "info")
    score = max(0, 100 - errors * 18 - warnings * 7 - infos * 2)

    return {
        "ok": True,
        "passed": errors == 0,
        "score": score,
        "summary": {
            "errors": errors,
            "warnings": warnings,
            "infos": infos,
        },
        "checks": checks,
        "recommendations": [
            c["message"] for c in checks if c["severity"] in ("error", "warn")
        ][:8],
    }
