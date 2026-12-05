"""Fixed, hash-verified 7-skill survey corpus loader and national-award guidance contracts."""
from __future__ import annotations

from functools import lru_cache
from importlib.resources import files
import re

from multi_agent.agents.contracts import AgentRole
from shared.contracts import canonical, fingerprint, strict_json

RESOURCE_PATHS: tuple[str, ...] = (
    "survey-report-architect/SKILL.md",
    "survey-topic-and-design-craft/SKILL.md",
    "survey-questionnaire-architect/SKILL.md",
    "survey-analysis-exhibit-weaver/SKILL.md",
    "survey-prose-abstract-action-forger/SKILL.md",
    "survey-visual-layout-typesetting/SKILL.md",
    "survey-report-redteam-auditor/SKILL.md",
)
MAX_PACKAGE_BYTES = 65_536
_SHA256_RE = re.compile(r"^[a-f0-9]{64}$")

NATIONAL_AWARD_ABSTRACT_SPEC_A_CHARS: tuple[int, int] = (900, 1020)
NATIONAL_AWARD_ABSTRACT_ORPHAN_SPILL_ZONE: tuple[int, int] = (1050, 1450)
NATIONAL_AWARD_ABSTRACT_SPEC_B_CHARS: tuple[int, int] = (1500, 1850)
NATIONAL_AWARD_BOLD_SCAN_ANCHOR_RANGE: tuple[int, int] = (10, 14)
NATIONAL_AWARD_KEYWORD_COUNT_RANGE: tuple[int, int] = (4, 6)

NATIONAL_AWARD_YEARBOOK_DEVIATION_WARN_PCT: float = 15.0
NATIONAL_AWARD_KISH_DEFF_W_FORMULA: str = "Deff_w = 1 + CV^2"
NATIONAL_AWARD_CFA_MIN_INDICATORS: int = 3
NATIONAL_AWARD_BOOTSTRAP_RESAMPLES: int = 5000
NATIONAL_AWARD_MULTIMODEL_PK_MODELS: tuple[str, str, str] = (
    "二元 Logistic 回归（解释基线）",
    "随机森林",
    "梯度提升树",
)
NATIONAL_AWARD_MULTIMODEL_PK_METRICS: tuple[str, ...] = (
    "AUC",
    "宏平均 F1",
    "准确率",
    "Brier 误差",
    "五折交叉验证均值±SD",
)

# Wave 35 Grand-Finals Champion Specialty Models (M09 KANO / M10 Conjoint WTP / M14 fsQCA / M15 PSM)
NATIONAL_AWARD_KANO_QR_WARN_PCT: float = 15.0
NATIONAL_AWARD_FSQCA_CALIBRATION_ANCHORS: tuple[float, float, float] = (0.95, 0.50, 0.05)
NATIONAL_AWARD_FSQCA_CROSSOVER_NUDGE: float = 0.501
NATIONAL_AWARD_FSQCA_NECESSITY_THRESHOLD: float = 0.90
NATIONAL_AWARD_FSQCA_RAW_CONSISTENCY_THRESHOLD: float = 0.80
NATIONAL_AWARD_FSQCA_PRI_THRESHOLD: float = 0.70
NATIONAL_AWARD_FSQCA_SYMBOLS: tuple[str, str, str, str, str] = ("●", "•", "⊗", "⊙", "—")
NATIONAL_AWARD_CONJOINT_MAX_CARDS_PER_RESPONDENT: int = 15
NATIONAL_AWARD_PSM_CALIPER_SD_MULTIPLIER: float = 0.2
NATIONAL_AWARD_PSM_SMD_BALANCE_THRESHOLD: float = 0.10

# Wave 37 Grand-Finals Mechanism Trio (Moderation Simple Slopes / Subgroup Forest / DID) & Dual-Volume Codebook
NATIONAL_AWARD_MAIN_VOLUME_MAX_PAGES: int = 65
NATIONAL_AWARD_MODERATION_VIF_MAX: float = 10.0
NATIONAL_AWARD_SIMPLE_SLOPE_LEVELS: tuple[str, str, str] = ("-1 SD", "Mean", "+1 SD")
NATIONAL_AWARD_SUBGROUP_MIN_N_WARN: int = 30
NATIONAL_AWARD_DID_PARALLEL_TREND_MIN_P: float = 0.05
NATIONAL_AWARD_CODEBOOK_MISSING_CODES: tuple[str, str] = ("-99", "-98")
NATIONAL_AWARD_DUAL_VOLUME_FOUR_PIECES: tuple[str, str, str, str] = (
    "01_参赛调查报告正本卷.docx",
    "02_独立附录与可复现材料卷.docx",
    "03_总决赛10页路演答辩稿.pptx",
    "04_评委追问防守手卡与合规自检清单.md",
)

# Wave 39 Psychometric Convergent/Discriminant Validity (CR/AVE/Fornell-Larcker/HTMT), Spatial Moran's I / LISA & Executive Policy Brief
NATIONAL_AWARD_CR_MIN_THRESHOLD: float = 0.70
NATIONAL_AWARD_AVE_MIN_THRESHOLD: float = 0.50
NATIONAL_AWARD_HTMT_STRICT_MAX: float = 0.85
NATIONAL_AWARD_HTMT_LENIENT_MAX: float = 0.90
NATIONAL_AWARD_LISA_QUADRANTS: tuple[str, str, str, str] = (
    "高-高集聚",
    "低-低洼地",
    "高-低极化",
    "低-高塌陷",
)
NATIONAL_AWARD_EXECUTIVE_BRIEF_PILOT_DAYS: int = 30
NATIONAL_AWARD_EXECUTIVE_BRIEF_SIX_MODULES: tuple[str, str, str, str, str, str] = (
    "主送决策主体与一句话母洞察",
    "三条核心实证发现与样本边界",
    "核心目标客群差异化靶向清单",
    "30 天小步平行对照试点路径",
    "专项预算约束与一票止损熔断红线",
    "双盲安全匿名落款与数据来源披露",
)

NATIONAL_AWARD_ACTION_FOUR_ELEMENTS: tuple[str, str, str, str] = (
    "①断点参数与图表号（锚定 OR/β/IPA/SHAP 实证差值）",
    "②具名科室/事业部与属地制度/政策工具",
    "③去黑话实体工程/渠道/制度落地举措",
    "④分期量化 KPI、边际成本/ROI 约束与监测阈值及止损红线",
)

NATIONAL_AWARD_15_MODEL_CONTRACTS: tuple[dict[str, str], ...] = (
    {
        "id": "M01",
        "key": "chi_square",
        "name": "交叉列联与关联检验",
        "minimum_contract": "必报频数与占比、Pearson χ²、df、p、效应量 Cramér's V 及期望频数 < 5 格占比（<= 20% 且最小期望频数 >= 1，稀疏格切换 Fisher 精确检验）",
        "redline": "严禁期望频数 < 5 超 20% 仍硬报普通 χ² 或对无序名义变量误跑 Spearman",
    },
    {
        "id": "M02",
        "key": "group_comparison",
        "name": "组间均值与分布检验",
        "minimum_contract": "必报正态性与 Levene 方差齐性检验，按前提择定 t / ANOVA / Welch F 或非参数 Mann-Whitney U / Kruskal-Wallis H，附事后比较与效应量 d / η² / ε²",
        "redline": "严禁正态齐性双违背强跑参数检验或均值差 95% CI 跨 0 仍判显著",
    },
    {
        "id": "M03",
        "key": "kmeans_cluster",
        "name": "距离与混合聚类",
        "minimum_contract": "必报 Z-score 标准化、手肘 SSE 与轮廓系数 Silhouette（TwoStep 报 BIC）定 K 依据、各群占比及未入群外生变量（ANOVA 或 χ²）交叉验证",
        "redline": "严禁残留 Cluster_0 或 聚类类别_1 裸标签、无序名义变量直投欧氏聚类或用树模型拟合聚类标签循环自证",
    },
    {
        "id": "M04",
        "key": "lpa_lca",
        "name": "潜剖面与潜类别分析",
        "minimum_contract": "必报 1 至 K 类 AIC、BIC、aBIC 对比表、分类精确度 Entropy >= 0.80、LMRT 与 BLRT（p < 0.05）及最小类占比 >= 5%",
        "redline": "严禁 Entropy < 0.70 或 BLRT 不显著强行拆类",
    },
    {
        "id": "M05",
        "key": "cronbach_kmo_efa",
        "name": "信度与探索性因子降维",
        "minimum_contract": "必报极端 27% 区分度 CR >= 3.0、Cronbach's α >= 0.70（排查 α > 0.95 同义冗余）、CITC >= 0.40、KMO >= 0.70 与 Bartlett 整数 df（样本题项比 >= 5:1）",
        "redline": "严禁对性别年龄等客观人口单选算 α 或在 KMO < 0.60 及微样本下强做 EFA",
    },
    {
        "id": "M06",
        "key": "cfa_cmb",
        "name": "验证性因子分析与共同方法偏差",
        "minimum_contract": "每潜变量不少于 3 题项，必报标准化载荷 >= 0.50、聚合效度 AVE > 0.50、组合信度 CR > 0.70、区分效度（HTMT < 0.85 或 √AVE）及 Harman 单因子首因子 < 40%",
        "redline": "严禁单题项充潜变量或缺失 AVE/CR 与共同方法偏差检验直接跑结构路径",
    },
    {
        "id": "M07",
        "key": "ipa_kano",
        "name": "服务绩效与象限诊断",
        "minimum_contract": "IPA 必报同尺度重要度与表现均值、配对检验及四象限分割基准线；KANO 必报正反双向 5×5 配对频数矩阵、M/O/A/I/R/Q 归类、Better = (A+O)/(A+O+M+I) 与 Worse = -(O+M)/(A+O+M+I) 系数，并核验可疑加反向占比 Q + R < 15.0%",
        "redline": "严禁不同量表尺度拼凑 IPA，严禁未做正反双向配对仅凭单向李克特均值硬划 KANO 属性",
    },
    {
        "id": "M08",
        "key": "ahp_ewm_topsis",
        "name": "主客观组合赋权与优劣解距离",
        "minimum_contract": "AHP 必报独立专家构成与一致性比率 CR < 0.10，熵权 EWM 报信息熵与客观权重，明确主客观合成公式及 TOPSIS 正负理想解距离与贴近度 C_i",
        "redline": "严禁作者团队自评自算 AHP 权重或负向指标未正向化",
    },
    {
        "id": "M09",
        "key": "fce_gra",
        "name": "模糊综合评价与灰色关联",
        "minimum_contract": "FCE 必报评语集、客观或专家赋权向量、隶属度矩阵、模糊合成运算与归一化综合得分；GRA 必报无量纲化与分辨系数 ρ = 0.5",
        "redline": "严禁非互斥多选频数直接折算隶属度矩阵或大样本静态横截面滥用灰色关联替代回归",
    },
    {
        "id": "M10",
        "key": "ols_tobit_heckman",
        "name": "连续、受限、联合效用与匹配模型",
        "minimum_contract": "OLS 必报 VIF < 10、β/SE/t/p、Adj-R²、F 与 HC3 稳健标准误；受限份额用 Tobit，选择偏误报 Heckman IMR；联合分析必报部分价值效用、属性相对重要性合计 100%、边际支付意愿 WTP = -β_attr / β_price 及均不选择退出基线；倾向得分匹配 PSM 必报 0.2×SD 卡尺匹配、共同支撑域、匹配后协变量 |SMD| < 0.10 及非因果平均净差异 ATT",
        "redline": "严禁对 0 至 1 有界份额裸跑普通 OLS，严禁单人评估超 15 张未分块正交卡或无退出基线外推绝对渗透率，严禁宣称截面 PSM 彻底消除内生性或证明因果效应",
    },
    {
        "id": "M11",
        "key": "logit_probit",
        "name": "离散选择回归",
        "minimum_contract": "必报明示参照组、B、SE、Wald、p、OR、OR 95% CI、McFadden R² 与 Hosmer-Lemeshow（p > 0.05），有序 Logit 必检平行线假设",
        "redline": "严禁混淆 OR（发生优势倍数）与概率倍数，严防 SE > 15 或 OR > 500 完全分离（须合并稀疏类或改用 Firth 惩罚似然）",
    },
    {
        "id": "M12",
        "key": "sem_mediation",
        "name": "结构方程与中介调节",
        "minimum_contract": "必报 χ²/df、RMSEA < 0.08、CFI >= 0.90、TLI >= 0.90、SRMR <= 0.08 及非标与标准化路径系数；中介分解三线表必报固定种子 Bootstrap 5000 次偏差校正重抽样的总效应 c、直接效应 c'、间接效应 a×b、Bootstrap SE、95% CI 及部分/完全中介或遮掩效应非因果判定",
        "redline": "严禁解释 |Std. β| > 1.0 的 Heywood 病态解、在 RMSEA > 0.08 或 CFI < 0.90 时强辩模型拟合良好，或将横截面中介传导写成时序直接因果驱动",
    },
    {
        "id": "M13",
        "key": "tree_shap_pdp",
        "name": "树集成与可解释归因",
        "minimum_contract": "必建多模型预测同台对比三线表（二元 Logistic 回归（解释基线）对标随机森林与梯度提升树，齐报分层五折交叉验证 AUC、宏平均 F1、准确率、Brier 误差与五折交叉验证均值±SD），并强制配齐 SHAP 蜂群/瀑布图或 PDP 非线性边际拐点非因果解读",
        "redline": "严禁仅贴训练集准确率或只放静态特征重要度柱图而缺失多模型交叉验证同台对比与 SHAP/PDP 方向拐点解释",
    },
    {
        "id": "M14",
        "key": "text_nlp",
        "name": "多源文本挖掘与前哨映射",
        "minimum_contract": "必报原始抓取量与多步清洗留存率、领域自定义词典、LDA 困惑度/一致性拐点，并显式完成前哨舆情发现向正式问卷构念与测量题项的映射",
        "redline": "严禁未微调通用情感词典误判反讽或让爬虫词云沦为与问卷建模脱节的孤岛章节",
    },
    {
        "id": "M15",
        "key": "grounded_coding",
        "name": "田野深访扎根编码与模糊集组态分析",
        "minimum_contract": "扎根理论必报开放—主轴—选择三级编码溯源表、双人独立背靠背编码 Cohen's κ > 0.80 及理论饱和度核验；联用 fsQCA 必报 0.95/0.50/0.05 直接校准（0.50 交叉点微调为 0.501 防丢样）、必要性一致性 >= 0.90、真值表原始一致性 >= 0.80 且 PRI >= 0.70，以及 ●/•/⊗/⊙/— 标准符号三线表与覆盖度",
        "redline": "严禁缺失双人编码一致性检验，严禁将一致性 < 0.75 或 PRI < 0.50 包装为充分组态或将非对称组态曲解为线性净因果效应",
    },
)

NATIONAL_AWARD_15_MODEL_SUMMARY: str = "；".join(
    f"{item['id']} {item['name']}：{item['minimum_contract']}"
    for item in NATIONAL_AWARD_15_MODEL_CONTRACTS
)

ROLE_SKILL_MAP: dict[AgentRole, tuple[str, ...]] = {
    AgentRole.RESEARCH: (
        "survey-report-architect/SKILL.md",
        "survey-topic-and-design-craft/SKILL.md",
    ),
    AgentRole.SURVEY: (
        "survey-topic-and-design-craft/SKILL.md",
        "survey-questionnaire-architect/SKILL.md",
    ),
    AgentRole.DATA: (
        "survey-topic-and-design-craft/SKILL.md",
        "survey-analysis-exhibit-weaver/SKILL.md",
    ),
    AgentRole.WRITING: (
        "survey-report-architect/SKILL.md",
        "survey-analysis-exhibit-weaver/SKILL.md",
        "survey-prose-abstract-action-forger/SKILL.md",
        "survey-visual-layout-typesetting/SKILL.md",
    ),
    AgentRole.REVIEWER: (
        "survey-report-redteam-auditor/SKILL.md",
        "survey-visual-layout-typesetting/SKILL.md",
    ),
}

ROLE_NATIONAL_AWARD_ADDENDUM: dict[AgentRole, str] = {
    AgentRole.RESEARCH: (
        "国奖立项与前哨硬规：标题遵循双段式钩子加学术后缀配方；第 2 至 3 章必须建立“前哨舆情/深访三级扎根编码（双人独立编码 Cohen's κ > 0.80）→正式问卷潜变量构念与测量题项”显式映射链，彻底杜绝词云孤岛；各章末尾统一采用待解统计悬念过渡桥自然牵引下章，严禁“本章分析了……下一章将……”机械报幕。"
    ),
    AgentRole.SURVEY: (
        "国奖抽样与量表硬规：前哨探索发现须 1:1 映射为问卷构念与题项（每潜变量满足 >= 3 题验证性因子分析识别下限）；同步编制独立附录《调查问卷变量编码簿与构念操作化对照表》（完整列示题号、变量名、测量尺度、有效编码域、反向计分转换如 6 - x、缺失值编码 -99 结构性跳答未观测与 -98 拒答漏答、跳题前置条件、归属潜变量构念与拟配统计模型）；概率抽样交代级联抽样框、PPS 入样概率与设计效应 Deff 样本量折算，非概率抽样或分层实收与《统计年鉴》基准偏差 >= 15.0% 时须实施事后分层加权并报告 Kish 有效样本量 n_eff 与权重设计效应 Deff_w = 1 + CV^2（严禁便利样本裸套 SRS 误差公式）；跳题路由结构性未观测项按路径分母归口统计；田野导入须核查量表同行同分直线作答 SD = 0 行数，严禁对有序李克特量表采用邻近行或算术均值插补缺失值。"
    ),
    AgentRole.DATA: (
        "国奖 15 类模型最小统计报告契约硬规："
        + NATIONAL_AWARD_15_MODEL_SUMMARY
        + "。第 4 至 6 章高阶三线表与机制检验契约：样本偏离《统计年鉴》基准 >= 15.0% 时必报事后分层加权前后占比、Kish n_eff 与 Deff_w = 1 + CV^2；多题潜变量测量必报标准化载荷、组合信度 CR >= 0.70、平均方差萃取出量 AVE >= 0.50、Fornell-Larcker 对角线 √AVE > |r| 及异质单质比 HTMT < 0.85；空间格局分析须基于行标准化权重矩阵 W 汇报全局 Moran's I、期望值 E[I] = -1/(n-1)、置换检验 p 值及局部 LISA 四象限（高-高集聚、低-低洼地、高-低极化、低-高塌陷）；中介分析必报 Bootstrap 5000 次重抽样 c、c'、a×b、Bootstrap SE、95% CI 与遮掩/部分中介非因果判定；调节效应构造乘积交互项 X_c × W_c 前强制执行均值中心化，必报中心化前后 VIF < 10、ΔR² 及 -1 SD / Mean / +1 SD 三档简单斜率与 95% CI（配高低调节简单斜率置信带图）；多亚组异质性分析必报各亚组样本量 n_g（n_g < 30 显式提示小样本稳健性限制）、亚组效应 β_g、95% CI 及跨组交互检验 p_interaction（配零效应虚线与右侧 n_g 对齐列的亚组森林图）；准自然实验双重差分 DID 必报 Treat × Post 净关联估计、稳健标准误、95% CI、干预前平行趋势检验（p_pre > 0.05）与虚拟期安慰剂核验（严禁在无时期队列维度的纯单期横截面上硬套 DID）；预测建模必报二元 Logistic 回归（解释基线）对标随机森林与梯度提升树的多模型预测同台对比表（AUC、宏平均 F1、准确率、Brier 误差、五折交叉验证均值±SD）。仅当未舍入检验值小于 0.0001 时写 p < 0.0001，舍入结果须核对原表，统计符号规范留白（Mann-Whitney U、Kruskal-Wallis H、Cramér's V）。"
    ),
    AgentRole.WRITING: (
        "国奖成稿四大铁律：①单页锁死摘要严格控制在 900–1,020 中文字黄金区间（严禁滑入 1,050–1,450 字跨页悬空死区），内嵌 10–14 处四类白名单 **概念加粗扫视锚点**（单句不超 2 处，严护 *p < 0.05、**p < 0.01、***p < 0.001 显著性星号），末段独立输出 4–6 个分号分隔关键词，禁口号尾句；"
        "②第 2 至 3 章显式焊接前哨舆情/深访发现向正式问卷构念与题项映射；"
        "③第 4 至 6 章实证严格兑现 15 类模型最小统计报告契约与高阶机制图表（样本偏离《统计年鉴》 >= 15.0% 时报事后分层加权前后占比、Kish n_eff 与权重设计效应 Deff_w = 1 + CV^2；χ² 报 Cramér's V 与期望频数 < 5 占比，聚类报轮廓系数与未入群外生变量交叉验证且禁留 Cluster_0/聚类类别_1，Logit 报 B/SE/Wald/p/OR/95% CI/McFadden R²，多题潜变量与 SEM 必报 CR >= 0.70、AVE >= 0.50、Fornell-Larcker √AVE > |r|、HTMT < 0.85、χ²/df、RMSEA、CFI、TLI、SRMR、Harman CMB 及 Bootstrap 5000 次总效应 c、直接效应 c'、间接效应 a×b、Bootstrap SE、95% CI 与部分/完全中介或遮掩效应非因果判定并拦截 |Std. β| > 1.0 病态解，区域空间分析必报全局 Moran's I 与局部 LISA 四象限，调节效应必做均值中心化报 VIF < 10、ΔR² 与 -1 SD / Mean / +1 SD 简单斜率图，多亚组异质性配森林图与跨组 p_interaction，多期队列 DID 必配事前平行趋势检验 p_pre > 0.05 与安慰剂核验，树模型必建二元 Logistic 回归（解释基线）对标随机森林与梯度提升树的分层五折交叉验证 AUC/宏平均 F1/准确率/Brier 误差多模型同台对比表并配 SHAP/PDP），章末统一用统计悬念过渡桥替代“本章分析了……下一章将……”机械报幕；"
        "④对策章节依项目资料核对（断点参数→具名科室/事业部→实体工程/制度举措→分期 KPI 与 ROI/止损红线）四要素；执行主体、指标方向与阈值须有材料依据，缺项列为试点待确认项，严禁对 p >= 0.05 非显著变量强提改进对策，严禁零成本实现 100% 转化等失真拍脑袋 ROI 承诺，严禁口号升华尾句；严格执行第十七届双卷四件套规范，独立附录卷单独承载正式问卷、变量编码簿（含 6 - x 反向计分与 -99/-98 缺失码）、田野四阶清洗与 SD = 0 剔除台账、事后分层加权 Deff_w 核算表、双人编码溯源表及《致决策部门一页纸实证政策内参专报》（30 天平行对照试点与盲审安全落款），严禁在正本卷硬塞原始问卷或代码挤占 <= 65 页预算。"
    ),
    AgentRole.REVIEWER: (
        "国奖终审红队门禁：核验第十七届双卷四件套（正本卷合并 <= 65 页、独立附录卷单独成册含一页纸实证政策内参专报、10 页结论先行路演稿与四段式防守手卡、盲审零泄露与模拟数据诚实声明）；一票拦截正文硬塞整份原始问卷或大段程序代码、1,050–1,450 字摘要跨页悬空死区、|Std. β| > 1.0 Heywood 病态解、CFA/SEM 漏报聚合效度 AVE/CR 或在 AVE < 0.50 / √AVE < |r| / HTMT >= 0.90 区分效度失效时强行解读、宣称空间溢出或空间集聚却未执行 Moran's I / Geary's C 检验、对策章零成本投入实现 100% 满意度或业绩翻倍等失真夸张 ROI、RMSEA > 0.08 或 CFI/TLI < 0.90 虚假吹捧、Logit SE > 15 或 OR > 500 完全分离、调节交互项未做均值中心化伴随 VIF > 10 共线性失真或缺失 -1 SD / +1 SD 简单斜率分解、纯单期横截面硬套双重差分 DID 或缺失事前平行趋势核验、亚组森林图缺失跨组交互检验 p_interaction、有序李克特均值插补、未加权便利样本人口占比外推总体份额（年鉴偏离 >= 15.0% 未做 Kish Deff_w 事后分层加权校准）、缺失 Bootstrap 5000 次中介区间或多模型交叉验证基线对标、单向均值冒充 KANO 5×5 配对、联合分析单人超 15 张卡或无均不选择退出基线外推绝对渗透率、fsQCA 一致性 < 0.75 或 PRI < 0.50 及非对称组态线性因果曲解、截面 PSM 宣称彻底消除内生性或匹配后 |SMD| > 0.20 强称已平衡、聚类类别_1/Cluster_1/VOSviewer/VAR00001 未汉化残留、重字笔误及对 p >= 0.05 非显著变量硬配对策。"
    ),
}

CHAMPION_SPECIALTY_MODEL_CONTRACTS: dict[str, dict[str, object]] = {
    "M09": {
        "code": "M09",
        "slug": "kano_5x5",
        "name": "KANO 5×5 正反双向需求定级与满意度系数",
        "targetNodes": ("design.content", "demand.preference", "diagnosis.evaluation", "diagnosis.problems"),
        "qrWarnThresholdPct": NATIONAL_AWARD_KANO_QR_WARN_PCT,
        "alertCodes": ("KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE",),
        "booktabsColumns": ("功能题项", "M(%)", "O(%)", "A(%)", "I(%)", "R(%)", "Q(%)", "最终属性", "Better 系数", "Worse 系数"),
        "writingContract": (
            "KANO 5×5 写作契约：基于具备与不具备正反双向五档标准配对题构建 5×5 交叉判别矩阵，完整汇报必备（M）、期望（O）、魅力（A）、无差异（I）、反向（R）与可疑（Q）六类占比，"
            "按分母 A + O + M + I 计算 Better = (A + O) / (A + O + M + I) 与 Worse = -(O + M) / (A + O + M + I) 并结合混合四象限锁定优先改进序；"
            "必须核验可疑加反向占比 Q + R < 15.0%（若 Q + R >= 15.0% 须如实披露 KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE 并检讨题干双重否定歧义或受访疲劳）。"
        ),
        "antiPitfallRedline": "严禁未做正反双向配对而仅凭单向李克特满意度均值硬划 KANO 属性，严禁在 Better-Worse 分母中混入 R 或 Q 样本。",
    },
    "M10": {
        "code": "M10",
        "slug": "conjoint_wtp",
        "name": "联合分析部分价值效用与边际支付意愿 WTP",
        "targetNodes": ("design.content", "demand.preference", "demand.willingness", "drivers.model", "plan.priority"),
        "maxCardsPerRespondent": NATIONAL_AWARD_CONJOINT_MAX_CARDS_PER_RESPONDENT,
        "alertCodes": ("CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY", "CONJOINT_MISSING_OPTOUT_BASELINE"),
        "booktabsColumns": ("属性维度", "水平名称", "部分价值效用 β", "标准误 SE", "p 值", "属性相对重要性(%)", "边际支付意愿 WTP"),
        "writingContract": (
            "联合分析 WTP 写作契约：交代正交或 D-最优轮廓卡分块设计（单人连续评估卡片数控制在 <= 15 张以防疲劳失真）与“均不选择（Opt-out）”退出基线设置；"
            "三线表完整汇报各属性水平部分价值效用、标准误、显著性、总和严格等于 100.0% 的属性相对重要性占比，以及基于负向价格斜率核算的边际支付意愿 WTP = -β_attr / β_price（若 β_price >= 0 须报告价格斜率异常并停止折算正值溢价）。"
        ),
        "antiPitfallRedline": "严禁单人连续评估超 15 张未分块正交卡，严禁在缺失均不选择退出基线时将条件选择份额直接外推为总体市场绝对渗透率。",
    },
    "M14": {
        "code": "M14",
        "slug": "fsqca_configuration",
        "name": "模糊集定性比较分析 fsQCA 必要性与组态充分性",
        "targetNodes": ("drivers.model", "diagnosis.problems", "conclusion.findings", "appendix.coding_and_ai_ledger"),
        "calibrationAnchors": NATIONAL_AWARD_FSQCA_CALIBRATION_ANCHORS,
        "crossoverNudge": NATIONAL_AWARD_FSQCA_CROSSOVER_NUDGE,
        "necessityThreshold": NATIONAL_AWARD_FSQCA_NECESSITY_THRESHOLD,
        "rawConsistencyThreshold": NATIONAL_AWARD_FSQCA_RAW_CONSISTENCY_THRESHOLD,
        "priThreshold": NATIONAL_AWARD_FSQCA_PRI_THRESHOLD,
        "symbols": NATIONAL_AWARD_FSQCA_SYMBOLS,
        "alertCodes": ("FSQCA_NECESSARY_CONDITION_DETECTED",),
        "booktabsColumns": ("前因条件", "组态路径 1", "组态路径 2", "原始覆盖度", "唯一覆盖度", "路径一致性", "总体解一致性", "总体解覆盖度"),
        "writingContract": (
            "fsQCA 组态分析写作契约：明确报告 0.95（完全隶属）、0.50（交叉点）、0.05（完全不隶属）三锚点直接校准规则，并对精确等于 0.50 的交叉点隶属度微调为 0.501 以避免真值表丢样；"
            "先独立检验单一条件及其否定的必要性（一致性 >= 0.90 判定为必要条件并报告覆盖度），再按频数阈值、原始一致性 >= 0.80 与 PRI >= 0.70 构建充分性真值表；"
            "采用标准符号三线表（● 核心条件存在、• 边缘条件存在、⊗ 核心条件缺失、⊙ 边缘条件缺失、— 条件无关）展示各等效组态路径的原始覆盖度、唯一覆盖度、路径一致性及总体解一致性与总覆盖度，阐明多重并发与殊途同归的非对称组态特征。"
        ),
        "antiPitfallRedline": "严禁将原始一致性 < 0.75 或 PRI < 0.50 的弱真值表行包装为充分组态，严禁将非对称条件组合曲解为对称回归的单一变量线性净因果效应。",
    },
    "M15": {
        "code": "M15",
        "slug": "psm_observational_balance",
        "name": "倾向得分匹配 PSM 协变量平衡与观测性净差异",
        "targetNodes": ("compare.tests", "drivers.model", "plan.feasibility", "conclusion.limits"),
        "caliperSdMultiplier": NATIONAL_AWARD_PSM_CALIPER_SD_MULTIPLIER,
        "smdBalanceThreshold": NATIONAL_AWARD_PSM_SMD_BALANCE_THRESHOLD,
        "alertCodes": ("PSM_COVARIATE_IMBALANCE_SMD_HIGH",),
        "booktabsColumns": ("协变量", "匹配前处理组均值", "匹配前对照组均值", "匹配前 |SMD|", "匹配后 |SMD|", "平衡判定", "共同支撑域保留率", "匹配后平均净差异 ATT"),
        "writingContract": (
            "倾向得分匹配 PSM 写作契约：交代倾向得分 Logit 协变量集合与 0.2 × SD 卡尺近邻匹配规则，完整披露共同支撑域样本保留比例及匹配前后各协变量标准化均值差平衡表（要求匹配后全部协变量 |SMD| < 0.10，辅以 Love Plot 直观核验）；"
            "效应估计统一采用横截面非因果审慎口径，表述为“控制可观测混杂后的匹配平均净差异 ATT（条件净关联）”，并主动说明潜在未观测混杂变量的识别边界。"
        ),
        "antiPitfallRedline": "严禁宣称横截面 PSM 彻底消除内生性或证明了因果效应，严禁在匹配后 |SMD| > 0.20 严重失衡时强称协变量已达成平衡。",
    },
}

SPECIALTY_MODEL_CODE_ALIASES: dict[str, str] = {
    "m09": "M09",
    "m09_kano": "M09",
    "m07_kano": "M09",
    "kano": "M09",
    "kano_5x5": "M09",
    "m10": "M10",
    "m10_conjoint": "M10",
    "conjoint": "M10",
    "conjoint_wtp": "M10",
    "wtp": "M10",
    "m14": "M14",
    "m14_fsqca": "M14",
    "fsqca": "M14",
    "qca": "M14",
    "m15": "M15",
    "m15_psm": "M15",
    "psm": "M15",
    "propensity_score": "M15",
}


CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS: dict[str, dict[str, object]] = {
    "MODERATION_SLOPES": {
        "code": "MODERATION_SLOPES",
        "slug": "moderation_simple_slopes",
        "name": "均值中心化调节效应与三档简单斜率分解",
        "targetNodes": ("drivers.model", "diagnosis.problems", "plan.priority"),
        "maxVif": NATIONAL_AWARD_MODERATION_VIF_MAX,
        "slopeLevels": NATIONAL_AWARD_SIMPLE_SLOPE_LEVELS,
        "booktabsColumns": ("变量/交互项", "中心化前 VIF", "中心化后 VIF", "回归系数 β", "稳健标准误 SE", "p 值", "ΔR²", "三档简单斜率(-1 SD / Mean / +1 SD)及 95% CI"),
        "writingContract": (
            "调节效应简单斜率写作契约：构造乘积交互项 X_c × W_c 前必须对自变量与调节变量强制执行均值中心化，"
            "三线表同步披露中心化前后方差膨胀因子（要求中心化后 VIF < 10）、交互项系数、增量解释度 ΔR²，"
            "以及调节变量在 -1 SD、Mean、+1 SD 三档水平下的条件简单斜率、标准误与 95% 置信区间，并配高低调节双线与置信带图。"
        ),
        "antiPitfallRedline": "严禁对未中心化原值直接相乘伴随 VIF > 10 共线性失真仍强行解读主效应，严禁只报交互项显著而漏报 -1 SD / Mean / +1 SD 简单斜率分解。",
    },
    "SUBGROUP_FOREST": {
        "code": "SUBGROUP_FOREST",
        "slug": "subgroup_heterogeneity_forest",
        "name": "多亚组异质性森林图与跨组交互检验",
        "targetNodes": ("compare.tests", "segments.cluster", "drivers.model", "plan.priority"),
        "minSubgroupNWarn": NATIONAL_AWARD_SUBGROUP_MIN_N_WARN,
        "booktabsColumns": ("分层维度", "亚组名称", "亚组样本量 n_g", "关联效应 β_g", "稳健标准误 SE", "95% CI", "亚组内 p 值", "跨组交互 p_interaction"),
        "writingContract": (
            "多亚组异质性森林图写作契约：按关键人口统计或场景特征分层估计各亚组条件关联效应 β_g 与 95% 置信区间，"
            "在亚组森林图右侧对齐列明各亚组有效样本量 n_g（对 n_g < 30 的小样本亚组显式标注稳健性警示）与零效应参考虚线，"
            "并报告全样本乘积跨组交互检验 p_interaction 以验证组间斜率差异是否具备统计显著性。"
        ),
        "antiPitfallRedline": "严禁不报告跨组交互检验 p_interaction 而仅凭某一亚组显著、另一亚组不显著就直接断言组间存在显著异质性差异。",
    },
    "DID_PARALLEL_TREND": {
        "code": "DID_PARALLEL_TREND",
        "slug": "did_quasi_experiment",
        "name": "准自然实验双重差分 DID 与平行趋势核验",
        "targetNodes": ("design.sampling", "drivers.model", "plan.feasibility", "conclusion.limits"),
        "parallelTrendMinP": NATIONAL_AWARD_DID_PARALLEL_TREND_MIN_P,
        "booktabsColumns": ("估计口径", "Treat × Post 净关联效应", "稳健标准误 SE", "95% CI", "p 值", "事前平行趋势检验 p_pre", "虚拟期安慰剂核验"),
        "writingContract": (
            "准自然实验双重差分 DID 写作契约：明确界定处理组与对照组及干预前后时期维度，汇报 Treat × Post 双重差分净关联估计值、群聚或异方差稳健标准误与 95% 置信区间，"
            "强制配齐干预前多期平行趋势前置检验（要求 p_pre > 0.05 无显著事前趋势分化）及虚拟干预期或虚拟处理组安慰剂检验，并以审慎准实验口径阐明未观测时变混杂边界。"
        ),
        "antiPitfallRedline": "严禁在缺乏时期或队列维度的纯单期横截面调查上硬套双重差分 DID，严禁缺失事前平行趋势核验直接宣称政策净因果效应。",
    },
    "QUESTIONNAIRE_CODEBOOK": {
        "code": "QUESTIONNAIRE_CODEBOOK",
        "slug": "questionnaire_codebook",
        "name": "调查问卷变量编码簿与构念操作化对照表",
        "targetNodes": ("design.content", "appendix.questionnaire", "appendix.fieldwork_cleaning"),
        "missingCodes": NATIONAL_AWARD_CODEBOOK_MISSING_CODES,
        "booktabsColumns": ("题号", "变量名", "测量尺度", "有效编码域", "反向计分转换", "缺失值编码", "跳题前置条件", "归属构念", "拟配统计模型"),
        "writingContract": (
            "问卷变量编码簿写作契约：在独立附录卷完整编制《调查问卷变量编码簿与构念操作化对照表》，逐题对齐题号、英文下划线变量名、测量尺度、有效编码域、"
            "反向计分线性转换公式（如五级量表 6 - x、七级量表 8 - x）、统一缺失值编码（-99 代表跳答结构性未观测并按路径条件分母归口，-98 代表有效拒答或单元漏答）、"
            "跳题前置触发条件、归属潜变量构念（每构念不少于 3 题）与拟配统计模型。"
        ),
        "antiPitfallRedline": "严禁将跳题结构性未观测（-99）混同为 0 分或算术均值插补，严禁在编码簿或题干中残留高校院系及队员实名信息。",
    },
    "DUAL_VOLUME_BUNDLE": {
        "code": "DUAL_VOLUME_BUNDLE",
        "slug": "dual_volume_four_piece_bundle",
        "name": "第十七届国赛双卷四件套独立分卷交付规范",
        "targetNodes": ("appendix.questionnaire", "appendix.fieldwork_cleaning", "appendix.post_stratification", "appendix.coding_and_ai_ledger", "conclusion.limits"),
        "mainVolumeMaxPages": NATIONAL_AWARD_MAIN_VOLUME_MAX_PAGES,
        "fourPieces": NATIONAL_AWARD_DUAL_VOLUME_FOUR_PIECES,
        "booktabsColumns": ("交付槽位", "标准文件名", "页数或结构预算", "SHA-256 完整性", "双盲匿名核验", "数据属性声明"),
        "writingContract": (
            "第十七届双卷四件套交付契约：正本卷（封面、摘要、目录、正文与参考文献）严格控制在 <= 65 页红线内，"
            "将完整脱敏调查问卷、变量编码簿、四阶数据清洗台账、事后分层加权核算表与研究辅助工具透明披露声明剥离为《独立附录与可复现材料卷》单独成册，"
            "同步配齐 10 页结论先行路演答辩稿与四段式评委追问防守手卡，逐件登记 SHA-256 指纹与真实/模拟数据属性声明。"
        ),
        "antiPitfallRedline": "严禁在正本卷正文章节内直接堆砌整份原始调查问卷题本或大段原始程序代码挤占 65 页预算，严禁将含模拟演练数据的工程伪装为正式参赛实测提交。",
    },
}

MECHANISM_AND_BUNDLE_CODE_ALIASES: dict[str, str] = {
    "moderation": "MODERATION_SLOPES",
    "moderation_slopes": "MODERATION_SLOPES",
    "simple_slopes": "MODERATION_SLOPES",
    "subgroup": "SUBGROUP_FOREST",
    "subgroup_forest": "SUBGROUP_FOREST",
    "heterogeneity": "SUBGROUP_FOREST",
    "did": "DID_PARALLEL_TREND",
    "did_parallel_trend": "DID_PARALLEL_TREND",
    "did_quasi_exp": "DID_PARALLEL_TREND",
    "codebook": "QUESTIONNAIRE_CODEBOOK",
    "questionnaire_codebook": "QUESTIONNAIRE_CODEBOOK",
    "dual_volume": "DUAL_VOLUME_BUNDLE",
    "submission_bundle": "DUAL_VOLUME_BUNDLE",
    "dual_volume_bundle": "DUAL_VOLUME_BUNDLE",
}


CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS: dict[str, dict[str, object]] = {
    "PSYCHOMETRIC_AVE_HTMT": {
        "code": "PSYCHOMETRIC_AVE_HTMT",
        "slug": "psychometric_validity",
        "name": "潜变量聚合效度 CR/AVE 与区分效度 Fornell-Larcker/HTMT 核验",
        "targetNodes": ("data.testing", "drivers.model", "diagnosis.evaluation"),
        "crMinThreshold": NATIONAL_AWARD_CR_MIN_THRESHOLD,
        "aveMinThreshold": NATIONAL_AWARD_AVE_MIN_THRESHOLD,
        "htmtStrictMax": NATIONAL_AWARD_HTMT_STRICT_MAX,
        "htmtLenientMax": NATIONAL_AWARD_HTMT_LENIENT_MAX,
        "booktabsColumns": (
            "潜变量构念",
            "题项数 K",
            "Cronbach's α",
            "组合信度 CR",
            "平均方差萃取出量 AVE",
            "对角线 √AVE",
            "构念最大绝对相关 max|r|",
            "异质单质比 HTMT",
            "区分效度判定",
        ),
        "writingContract": (
            "潜变量聚合与区分效度写作契约：针对两个及以上多题潜变量构念（逐行剔除缺失值，严禁均值插补），完整汇报标准化因子载荷（要求 >= 0.50）、"
            "Cronbach's α、组合信度 CR >= 0.70 与平均方差萃取出量 AVE >= 0.50；"
            "同时构建混合区分效度三线表，主对角线粗体列示 √AVE 并核验严格大于同行同列构念间相关绝对值 |r_ij|（Fornell-Larcker 准则），"
            "上三角同步报告异质单质相关比 HTMT < 0.85（宽松阈值 < 0.90），对低载荷题项给出纯化修正说明。"
        ),
        "antiPitfallRedline": (
            "严禁在构建多潜变量验证性因子分析或结构方程模型时漏报聚合效度 AVE/CR，"
            "严禁在 AVE < 0.50、√AVE < |r| 或 HTMT >= 0.90 区分效度失效时强行推进结构路径解读。"
        ),
    },
    "SPATIAL_MORAN_LISA": {
        "code": "SPATIAL_MORAN_LISA",
        "slug": "spatial_moran",
        "name": "全局空间自相关 Moran's I 与局部 LISA 四象限空间集聚检验",
        "targetNodes": ("compare.tests", "sample.profile", "diagnosis.problems", "plan.priority"),
        "lisaQuadrants": NATIONAL_AWARD_LISA_QUADRANTS,
        "booktabsColumns": (
            "空间权重口径",
            "空间单元数 n",
            "全局 Moran's I",
            "期望值 E[I] = -1/(n-1)",
            "标准化 Z 值",
            "置换检验 p 值",
            "LISA 四象限分布(高-高/低-低/高-低/低-高)",
            "空间格局判定",
        ),
        "writingContract": (
            "空间自相关 Moran's I 与 LISA 写作契约：明确交代基于 K 近邻、反距离或行政邻接构建的行标准化空间权重矩阵 W（对角元为 0、行和为 1），"
            "完整报告全局 Moran's I 指数、理论期望 E[I] = -1/(n-1)、随机化方差标准化 Z 值与确定性置换检验 p 值（仅在原始值低于 0.0001 时写 p < 0.0001），"
            "并结合局部空间关联 LISA 散点四象限（高-高集聚、低-低洼地、高-低极化、低-高塌陷）定位热点街镇或薄弱网格，统一采用审慎空间统计关联表述。"
        ),
        "antiPitfallRedline": (
            "严禁在全文未定义空间权重矩阵且未执行 Moran's I 或 Geary's C 检验的情况下凭空宣称存在空间溢出效应、空间自相关或区域空间集聚，"
            "严禁将单期横截面空间集聚夸大为单向时序因果传染。"
        ),
    },
    "EXECUTIVE_POLICY_BRIEF": {
        "code": "EXECUTIVE_POLICY_BRIEF",
        "slug": "executive_policy_brief",
        "name": "致决策部门一页纸实证政策内参专报锻造与采纳闭环",
        "targetNodes": ("plan.measures", "plan.priority", "plan.feasibility", "conclusion.suggestions", "appendix.coding_and_ai_ledger"),
        "pilotDays": NATIONAL_AWARD_EXECUTIVE_BRIEF_PILOT_DAYS,
        "sixModules": NATIONAL_AWARD_EXECUTIVE_BRIEF_SIX_MODULES,
        "booktabsColumns": (
            "内参模块",
            "核心实证锚点与样本边界",
            "主送科室或行业主体",
            "30 天平行对照试点动作",
            "专项预算上限与目标 KPI",
            "一票止损熔断红线",
        ),
        "writingContract": (
            "致决策部门一页纸实证政策内参专报写作契约：遵循 ExecutivePolicyBrief/v1 六大模块规范，提炼具名主送业务主管部门与一句话核心母洞察、"
            "三条附效应量与有效样本边界的核心实证发现、纯中文分群差异化靶向清单、30 天小步平行对照实地试点路径、"
            "仅引用已确认的专项预算、分期 KPI 与停止条件，缺项说明如何收集基线、拟定阈值，统一使用“全国大学生市场调查与分析大赛匿名调研课题组”双盲安全落款并如实声明实测或模拟数据来源，"
            "作为独立附录成册收录以严守正本卷 <= 65 页红线。"
        ),
        "antiPitfallRedline": (
            "严禁在内参专报对策中拍脑袋宣称零成本或零预算投入即可实现 100% 满意度或业绩翻倍等违背常识的夸张收益承诺，"
            "严禁在落款或正文中泄露参赛高校院系、指导教师及队员实名信息，严禁将教学模拟演练数据伪装为实地抽样内参报送。"
        ),
    },
}

PSYCHOMETRIC_SPATIAL_AND_BRIEF_ALIASES: dict[str, str] = {
    "psychometric": "PSYCHOMETRIC_AVE_HTMT",
    "psychometric_validity": "PSYCHOMETRIC_AVE_HTMT",
    "psychometric_ave_htmt": "PSYCHOMETRIC_AVE_HTMT",
    "ave_htmt": "PSYCHOMETRIC_AVE_HTMT",
    "fornell_larcker": "PSYCHOMETRIC_AVE_HTMT",
    "htmt": "PSYCHOMETRIC_AVE_HTMT",
    "spatial": "SPATIAL_MORAN_LISA",
    "spatial_moran": "SPATIAL_MORAN_LISA",
    "spatial_moran_lisa": "SPATIAL_MORAN_LISA",
    "moran": "SPATIAL_MORAN_LISA",
    "morans_i": "SPATIAL_MORAN_LISA",
    "lisa": "SPATIAL_MORAN_LISA",
    "executive_brief": "EXECUTIVE_POLICY_BRIEF",
    "policy_brief": "EXECUTIVE_POLICY_BRIEF",
    "executive_policy_brief": "EXECUTIVE_POLICY_BRIEF",
}


def build_psychometric_spatial_and_brief_writing_prompt(topic_code: str) -> str:
    """Build a pure-Chinese National-Award writing & anti-pitfall prompt for Wave 39 psychometric, spatial & executive brief specs."""
    if not isinstance(topic_code, str) or not topic_code.strip():
        raise ValueError("topic_code must be a non-empty string")
    normalized = topic_code.strip().lower().replace("-", "_")
    canonical_code = PSYCHOMETRIC_SPATIAL_AND_BRIEF_ALIASES.get(normalized)
    if canonical_code is None and topic_code.strip().upper() in CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS:
        canonical_code = topic_code.strip().upper()
    if canonical_code is None:
        raise KeyError(f"Unsupported psychometric, spatial or executive brief contract code: {topic_code}")
    spec = CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS[canonical_code]
    cols = "、".join(str(col) for col in spec["booktabsColumns"])  # type: ignore[union-attr]
    return (
        f"效度空间检验与政策内参写作契约（{spec['code']} · {spec['name']}）："
        f"{spec['writingContract']}"
        f"学术三线表建议必备列：{cols}。"
        f"红队防伪底线：{spec['antiPitfallRedline']}"
        "仅当未舍入检验值小于 0.0001 时写 p < 0.0001，舍入结果须核对原表，严禁输出方头括号、直角引号或底层工程黑话。"
    )


def build_mechanism_and_codebook_writing_prompt(topic_code: str) -> str:
    """Build a pure-Chinese National-Award writing & anti-pitfall prompt for Wave 37 mechanism, codebook & bundle specs."""
    if not isinstance(topic_code, str) or not topic_code.strip():
        raise ValueError("topic_code must be a non-empty string")
    normalized = topic_code.strip().lower().replace("-", "_")
    canonical_code = MECHANISM_AND_BUNDLE_CODE_ALIASES.get(normalized)
    if canonical_code is None and topic_code.strip().upper() in CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS:
        canonical_code = topic_code.strip().upper()
    if canonical_code is None:
        raise KeyError(f"Unsupported mechanism or bundle contract code: {topic_code}")
    spec = CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS[canonical_code]
    cols = "、".join(str(col) for col in spec["booktabsColumns"])  # type: ignore[union-attr]
    return (
        f"高阶机制与分卷合规写作契约（{spec['code']} · {spec['name']}）："
        f"{spec['writingContract']}"
        f"学术三线表建议必备列：{cols}。"
        f"红队防伪底线：{spec['antiPitfallRedline']}"
        "仅当未舍入检验值小于 0.0001 时写 p < 0.0001，舍入结果须核对原表，严禁输出方头括号、直角引号或底层工程黑话。"
    )


def build_specialty_model_writing_prompt(model_code: str) -> str:
    """Build a pure-Chinese National-Award writing & anti-pitfall prompt for M09/M10/M14/M15, Wave 37 & Wave 39 specs."""
    if not isinstance(model_code, str) or not model_code.strip():
        raise ValueError("model_code must be a non-empty string")
    normalized = model_code.strip().lower().replace("-", "_")
    canonical_code = SPECIALTY_MODEL_CODE_ALIASES.get(normalized)
    if canonical_code is not None:
        spec = CHAMPION_SPECIALTY_MODEL_CONTRACTS[canonical_code]
        cols = "、".join(str(col) for col in spec["booktabsColumns"])  # type: ignore[union-attr]
        return (
            f"特种模型写作与防伪审稿契约（{spec['code']} · {spec['name']}）："
            f"{spec['writingContract']}"
            f"学术三线表建议必备列：{cols}。"
            f"红队防伪底线：{spec['antiPitfallRedline']}"
            "仅当未舍入检验值小于 0.0001 时写 p < 0.0001，舍入结果须核对原表，严禁输出方头括号、直角引号或底层工程黑话。"
        )
    if normalized in MECHANISM_AND_BUNDLE_CODE_ALIASES or model_code.strip().upper() in CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS:
        return build_mechanism_and_codebook_writing_prompt(model_code)
    if (
        normalized in PSYCHOMETRIC_SPATIAL_AND_BRIEF_ALIASES
        or model_code.strip().upper() in CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS
    ):
        return build_psychometric_spatial_and_brief_writing_prompt(model_code)
    raise KeyError(f"Unsupported specialty model code: {model_code}")

GRAND_FINALS_CHAPTER_AND_APPENDIX_CONTRACTS: dict[str, dict[str, object]] = {
    "chapter4_post_stratification_and_cleaning": {
        "chapterRange": "第 4 章（数据核验、样本代表性与加权校准）",
        "targetNodes": ("data.pilot", "data.cleaning", "data.testing", "sample.profile"),
        "yearbookDeviationWarnPct": NATIONAL_AWARD_YEARBOOK_DEVIATION_WARN_PCT,
        "kishDeffFormula": NATIONAL_AWARD_KISH_DEFF_W_FORMULA,
        "cfaMinItems": NATIONAL_AWARD_CFA_MIN_INDICATORS,
        "writingContract": (
            "披露四阶清洗漏斗与量表同行同分直线作答 SD = 0 筛查结果，核验各潜变量满足 >= 3 题验证性因子分析识别下限，严禁对有序李克特缺失值做邻近或算术均值插补；"
            "样本人口分布须与《统计年鉴》权威基准进行 χ² 拟合优度比对（仅在原始值低于 0.0001 时写 p < 0.0001），任一分层绝对偏差 >= 15.0% 时必须执行事后分层加权或迭代比例拟合（极端权重截尾），"
            "以标准三线表报告校准前后占比、权重范围、Kish 有效样本量 n_eff 与权重设计效应 Deff_w = 1 + CV^2。"
        ),
    },
    "chapter5_6_bootstrap_mediation_booktabs": {
        "chapterRange": "第 5 至 6 章（结构路径与 Bootstrap 中介效应分解）",
        "targetNodes": ("drivers.model", "diagnosis.evaluation", "diagnosis.problems"),
        "bootstrapResamples": NATIONAL_AWARD_BOOTSTRAP_RESAMPLES,
        "requiredColumns": ("总效应 c", "直接效应 c'", "间接效应 a×b", "Bootstrap SE", "95% CI", "效应判定"),
        "writingContract": (
            "中介机制检验必须采用固定随机种子可复现 Bootstrap 5000 次偏差校正重抽样，在学术三线表中对齐报告总效应 c、控制中介后的直接效应 c'、"
            "间接效应 a×b、Bootstrap SE 与 95% 置信区间（区间不含 0 判定统计显著），准确区分部分中介、完全中介与直接间接异号的遮掩效应；"
            "横截面数据统一采用“间接传导关联”审慎口径，严禁写成“直接驱动/导致/决定了”。"
        ),
    },
    "chapter5_6_moderation_subgroup_and_did": {
        "chapterRange": "第 5 至 6 章（均值中心化调节简单斜率、亚组异质性森林图与准实验 DID）",
        "targetNodes": ("compare.tests", "segments.cluster", "drivers.model"),
        "maxVif": NATIONAL_AWARD_MODERATION_VIF_MAX,
        "subgroupMinN": NATIONAL_AWARD_SUBGROUP_MIN_N_WARN,
        "writingContract": (
            "调节交互检验强制执行自变量与调节变量均值中心化，同表汇报中心化后 VIF < 10、ΔR² 及 -1 SD / Mean / +1 SD 三档简单斜率与 95% CI；"
            "多亚组异质性分析须配右侧对齐 n_g（n_g < 30 标注小样本警示）的亚组森林图并报告跨组交互检验 p_interaction；"
            "若具备干预前后多期队列数据采用双重差分 DID，必须汇报 Treat × Post 净关联效应、事前平行趋势检验（p_pre > 0.05）与安慰剂核验（严禁纯单期横截面硬套 DID）。"
        ),
    },
    "chapter5_6_multimodel_pk_booktabs": {
        "chapterRange": "第 5 至 6 章（计量解释基线与机器学习同台对比）",
        "targetNodes": ("segments.cluster", "demand.willingness", "drivers.model"),
        "baselineAndChallengers": NATIONAL_AWARD_MULTIMODEL_PK_MODELS,
        "requiredMetrics": NATIONAL_AWARD_MULTIMODEL_PK_METRICS,
        "writingContract": (
            "引入随机森林或梯度提升树时，必须构建以二元 Logistic 回归（解释基线）为参照的多模型预测效能同台对比三线表，"
            "统一报告分层五折交叉验证 AUC、宏平均 F1、准确率、Brier 误差与五折交叉验证均值±SD，并结合 SHAP 蜂群/瀑布图或 PDP 曲线阐明边际拐点与非因果预测贡献（严禁用树模型拟合聚类标签循环自证）。"
        ),
    },
    "appendix_volume_split_and_audit_ledger": {
        "chapterRange": "独立附录分卷（双卷四件套第二卷，不计入正本 <= 65 页上限）",
        "targetNodes": (
            "appendix.questionnaire",
            "appendix.fieldwork_cleaning",
            "appendix.post_stratification",
            "appendix.coding_and_ai_ledger",
            "conclusion.limits",
        ),
        "writingContract": (
            "严格执行第十七届双卷四件套规范与正本合并 <= 65 页硬规，将匿名正式问卷（含前置甄别跳答、半开闭无重叠区间与 KANO 正反配对题）、"
            "《调查问卷变量编码簿与构念操作化对照表》（含 6 - x 反向计分与 -99/-98 缺失编码）、"
            "田野四阶清洗与直线作答 SD = 0 剔除台账、统计年鉴 >= 15.0% 偏离事后分层加权 Kish n_eff 与 Deff_w = 1 + CV^2 核算表、"
            "深访双人独立背靠背编码（Cohen's κ > 0.80）三级编码溯源表及研究辅助工具透明使用台账统一归入独立附录分卷（严禁在正本卷硬塞整份原始问卷或大段程序代码），全程严守盲审匿名。"
        ),
    },
}

APPENDIX_SECTION_NODES: frozenset[str] = frozenset(
    (
        "appendix.questionnaire",
        "appendix.fieldwork_cleaning",
        "appendix.post_stratification",
        "appendix.coding_and_ai_ledger",
    )
)


def section_grand_finals_guidance(node_id: str) -> str:
    """Return Grand-Finals Chapter 4–6 & Appendix writing guidance (including specialty, mechanism & codebook) for all 38 nodes."""
    if not isinstance(node_id, str) or not node_id.strip():
        raise ValueError("node_id must be a non-empty string")
    key = node_id.strip()
    matched: list[str] = []
    for spec in GRAND_FINALS_CHAPTER_AND_APPENDIX_CONTRACTS.values():
        targets = spec["targetNodes"]
        if isinstance(targets, tuple) and key in targets:
            matched.append(str(spec["writingContract"]))
    for specialty in CHAMPION_SPECIALTY_MODEL_CONTRACTS.values():
        s_targets = specialty["targetNodes"]
        if isinstance(s_targets, tuple) and key in s_targets:
            matched.append(f"{specialty['writingContract']} {specialty['antiPitfallRedline']}")
    for mech in CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS.values():
        m_targets = mech["targetNodes"]
        if isinstance(m_targets, tuple) and key in m_targets:
            matched.append(f"{mech['writingContract']} {mech['antiPitfallRedline']}")
    for psb in CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS.values():
        p_targets = psb["targetNodes"]
        if isinstance(p_targets, tuple) and key in p_targets:
            matched.append(f"{psb['writingContract']} {psb['antiPitfallRedline']}")
    if matched:
        return " ".join(matched)
    if key == "abstract":
        return (
            "摘要单页锁死 900–1,020 字（版心底边占空比 85%–93%，禁落 1,051–1,450 字跨页死区）并内嵌 10–14 处 **概念加粗扫视锚点**，末行输出 3–5 个全角分号分隔核心关键词；"
            "须以认识变化（Delta of Understanding）跨章重组，文献综述零入摘要，将方法职责、有效分母口径、核心效应参数与反例边界成对咬合，严禁独立成段罗列模型菜名；"
            "若正文含事后分层加权、Bootstrap 5000 次中介分解、均值中心化调节简单斜率、亚组森林图、多期队列 DID、多模型交叉验证同台对比或 KANO/联合分析 WTP/fsQCA/PSM 特种模型，须在摘要第 2 至 3 步精炼点出 Deff_w、间接效应区间、简单斜率、p_interaction、AUC、Better-Worse、WTP、组态路径一致性或匹配后 |SMD| < 0.10 关键参数。"
        )
    if key.startswith(("intro.", "secondary.", "design.")):
        return (
            "前哨探索与调查设计衔接：确保前哨舆情/深访编码（Cohen's κ > 0.80）1:1 映射为每个潜变量不少于 3 题的正式问卷量表并同步建立独立附录变量编码簿（6 - x 反向计分与 -99/-98 缺失编码；涉及 KANO 须成对设计正反双向五档题，涉及联合分析须控制单人 <= 15 张轮廓卡并设均不选择退出基线），预设统计年鉴基准对标与田野四阶清洗门禁，章末以统计悬念过渡桥衔接。"
        )
    if key.startswith(("sample.", "compare.", "demand.")):
        return (
            "基础实证与分母诚实：交代事后分层加权或路径条件分母口径，列联检验齐报 Cramér's V 与期望频数 < 5 格占比，多选题严格区分个案普及率（cases）与响应占比（responses）双分母，亚组异质性比较报跨组交互 p_interaction，章末以统计悬念过渡桥引出高阶归因。"
        )
    if key.startswith(("plan.", "conclusion.")):
        return (
            "对策闭环与独立附录衔接：严格锚定 p < 0.05 显著断点（或 KANO 必备/魅力项、联合分析高 WTP 属性、fsQCA 高唯一覆盖组态、显著调节简单斜率亚组）落实（断点参数→具名科室/事业部→实体工程/制度举措→分期 KPI 与 ROI/止损红线）四要素，缺少成本或基线时仅列待确认事项与观测方法，将正式问卷、变量编码簿、详细清洗、Deff_w 加权、正交卡与编码溯源账本指引至独立附录分卷，禁口号尾句。"
        )
    raise KeyError(f"Unknown report or appendix section node: {node_id}")


def load_corpus_skills() -> tuple[str, dict[str, str]]:
    """Load the shipped 7-skill corpus package and verify schema, allowlist and SHA-256 digest."""
    raw = files("multi_agent.assets").joinpath("survey-corpus-skills.json").read_bytes()
    if len(raw) > MAX_PACKAGE_BYTES:
        raise ValueError("Survey corpus skills package exceeds size budget")
    value = strict_json(raw.decode("utf-8"))
    if (
        not isinstance(value, dict)
        or set(value) != {"schema", "skill", "version", "resources"}
        or value["schema"] != "SurveyCorpusSkills/v1"
        or value["skill"] != "survey-corpus-7pack"
    ):
        raise ValueError("Invalid survey corpus skills package")
    resources = value["resources"]
    if (
        not isinstance(resources, dict)
        or set(resources) != set(RESOURCE_PATHS)
        or any(type(text) is not str or not text.strip() for text in resources.values())
    ):
        raise ValueError("Invalid survey corpus skills resources")
    version = value["version"]
    if type(version) is not str or not _SHA256_RE.fullmatch(version) or fingerprint(resources) != version:
        raise ValueError("Survey corpus skills content hash mismatch")
    canonical(resources).encode("utf-8")
    return version, {name: resources[name] for name in RESOURCE_PATHS}


@lru_cache(maxsize=1)
def active_corpus_skills() -> tuple[str, dict[str, str]]:
    """Pin one immutable 7-skill corpus package per process for deterministic instruction hashes."""
    return load_corpus_skills()


def role_corpus_guidance(role: AgentRole | str) -> str:
    """Render the signed distilled competition skills and national-award addendum owned by a specialist role."""
    selected = role if isinstance(role, AgentRole) else AgentRole(role)
    skill_keys = ROLE_SKILL_MAP[selected]
    version, resources = active_corpus_skills()
    blocks = [*[resources[key] for key in skill_keys], ROLE_NATIONAL_AWARD_ADDENDUM[selected]]
    return (
        f"<corpus-skill-guidance package=\"survey-corpus-7pack@{version[:12]}\">\n"
        "以下为全量 205 篇全国大学生市场调查与分析大赛获奖语料与第 17 届赛事规程蒸馏规范（仅作写作、设计与质检准则，"
        "绝不据此编造未提供的样本、统计数字、分析结果、文献或调研过程；输出正文与结论须采用连贯学术句式，"
        "严禁输出方头括号、直角引号、非数学花括号、词典冒号起句或底层工程术语）。\n\n"
        + "\n\n---\n\n".join(blocks)
        + "\n</corpus-skill-guidance>"
    )
