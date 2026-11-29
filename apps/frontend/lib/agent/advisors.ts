import type { BenchmarkCheck, BenchmarkResult } from '../report-benchmark.ts';

/**
 * Advisors a team can hire into its report: each one a stage of the market-research skill pack (调查设计 through 成果交付),
 * answerable for the report checks of its field and carrying that stage's working rules in short. An advisor reads the
 * report check; it never computes anything of its own, so what it says is exactly what the check found.
 */
export type Advisor = {
  id: string; name: string; glyph: string;
  /** The skill it comes from, as the skill pack names it. */
  skill: string;
  line: string;
  /** The report checks it answers for. */
  checks: readonly string[];
  /** Its working rules, a few short lines. */
  rules: readonly string[];
};

export const ADVISORS: readonly Advisor[] = [
  { id: 'design', name: '调查设计顾问', glyph: '设', skill: 'market-research-design',
    line: '把现实决策变成可测量的问题，抽样与质控如实写出。',
    checks: ['objectives', 'sampling', 'sampleSize', 'validRate', 'pilot', 'qualityControl', 'samplingWording', 'questionnaire', 'kanoUnpairedMeanMisuse', 'conjointFatigueOrNoOptout', 'post_stratification_or_skew_bounded', 'pilot_and_formal_sample_separated', 'weighting_concentration_and_neff_reported'],
    rules: ['研究问题、构念、题项、样本与分析一一对应', '多阶段分层/PPS交代抽样框与设计效应 Deff，线上公开链接和自愿作答如实写成便利或配额，不借用随机抽样的名称', '样本量公式只管估计精度，预调查小样本（n=30–60）仅作信效度预检与题项纯化且严禁并入正式推断分母或直接作正式多元外推，四级清洗配合游程检验，不把便利样本伪装为概率样本；人口学结构偏斜样本外推总体前须经 Raking（IPF）或熵平衡（EBAL）加权校准并如实报告最大权重倍数（w_max/mean(w) <= 10）、Kish 有效样本量 n_eff（保持率 >= 50%）与 Deff_w，严禁隐瞒极端权重集中或样本坍缩却宣称高精度总体代表性', 'KANO 须设正反向五档配对题并以 5×5 矩阵定级，联合分析单人评估不超过 15 张正交卡（超出采用 Block 分块）且设置“均不选择”退出基线'] },
  { id: 'evidence', name: '证据与引用顾问', glyph: '证', skill: 'market-research-evidence',
    line: '每条结论都能回到出处，文献要核过内容才算数。',
    checks: ['references', 'referenceFormat', 'citations', 'referenceVerification', 'findingEvidence', 'simulated', 'orphanNlpOrWordcloud', 'qual_quant_triangulation_mapped', 'cross_chapter_number_consistency_verified', 'citation_provenance_and_no_placeholder_verified'],
    rules: ['只核了书目的文献不能支撑正式结论，顺序编码与 GB/T 7714 著录一致，严禁混入“某学者”“张三、李四”“202X”“Journal of XXX”“10.0000/”等虚构占位引文，杜绝堆砌正文从未引用的凑数孤儿文献或悬空引文标号', '自有调查结论指向登记结果，半结构化深访与三级编码（双人编码一致性 Cohen\'s κ）及网络舆情/NLP 须 1:1 映射回正式问卷构念与定量显著路径开展混合方法三角互证（杜绝定性定量两张皮与孤立词云章）并交代覆盖偏倚，模拟数据不冒充发现', '摘要、正本各章、独立附录、路演幻灯片与政策内参五类载体间正式有效总样本分母（严格区分跳题体验子样本、预调查小样本与 Kish n_eff）及核心统计量（Cronbach\'s α、KMO、调整 R²）须前后一致零矛盾，同一来源不因多次引用变成多项独立证据'] },
  { id: 'modeling', name: '统计建模顾问', glyph: '统', skill: 'market-research-modeling',
    line: '用最少而足够的方法回答问题，效应、区间与前提一起报告。',
    checks: ['tests', 'diagnostics', 'denominators', 'methods', 'reliability', 'validity', 'cleaning', 'oddsRatio', 'rankMedian', 'nullResult', 'clusterCircular', 'dynamicClaim', 'simulationRobust', 'heywoodAndSemFit', 'completeSeparation', 'likertMeanImpute', 'fsqcaLowPriOrCausal', 'psmCausalOrImbalance', 'moderationUncenteredVif', 'didMissingParallelTrend', 'ordinalMissingParallelTest', 'lpaLowEntropyOrTinyClass', 'semMissingAveOrDiscriminant', 'spatialClaimWithoutMoran', 'robustness_sensitivity_check_reported', 'subgroup_interaction_no_cherry_picking', 'propensity_overlap_balance_verified', 'fdr_multiplicity_control_verified', 'rdd_continuity_and_bandwidth_verified', 'fourway_mediation_and_proportion_verified', 'synthetic_control_convex_and_placebo_verified', 'honest_uplift_and_qini_targeting_verified', 'conjoint_wtp_price_slope_verified'],
    rules: ['OR 是优势之比，不是概率的倍数；有序李克特量表不以邻近均值或算术均值随意插补；有序 Logit/Probit 须报告平行线（Brant）核验，违背 p < 0.05 时切换广义有序或分阈值稳健模型', '不显著不等于没有差异，结合置信区间说明可排除幅度；同章并列开展 >= 6 组双变量或亚组假设检验须报告 Benjamini–Hochberg FDR q 值或 Holm–Bonferroni 多重比较校正；Logit 严查完全分离（SE > 15 / OR > 500 改用 Firth 惩罚似然或合并稀疏类），多潜变量 CFA/SEM 严查 Heywood 越界载荷且须报告 CR >= 0.70、AVE >= 0.50 及 Fornell–Larcker / HTMT < 0.85 区分效度', '聚类以轮廓系数与未参与聚类的外生变量验证，禁用聚类变量方差分析循环自证；潜在剖面（LPA/LCA）须综合 BIC 极小值与 Entropy >= 0.80 且最小类占比 >= 5%；交互调节须先均值中心化（VIF <= 10）并分解 ±1 SD 简单斜率，中介机制若存在显著自变量×中介交互项须采用 VanderWeele 四向效应分解汇报 CDE / INT_ref / INT_med / PIE（正负异号遮掩时改报绝对效应，严禁宣称中介占比超 100% 或完全中介），DID 须具备前后多期结构与事前平行趋势核验，精确断点回归（Sharp RDD）须采用三角核局部线性估计并附断点两侧驱动变量密度连续性检验（p >= 0.05）及 0.5h–2.0h 多档带宽稳健序列（严禁拟合四阶及以上全局多项式过拟合），合成控制法（SCM）须约束非负凸单纯形权重、确保事前轨迹良好拟合并报告全捐赠池空间安慰剂置换排位检验（p_placebo < 0.10），异质性增益树（Uplift）须采用探索集与诚实估计集样本分割（或交叉拟合）且仅当 Qini AUUC > 0 及净增益高于边际投放成本时推荐扩面，联合分析边际支付意愿（WTP）须建立在负向价格效用斜率（β_price < 0）之上并以效用极差相对重要度（RI%）比较属性权重（严禁跨量纲直接比原始系数大小），空间溢出与区域集聚论断须附全局 Moran’s I 与局部 LISA 显著性检验，亚组异质性分析须并列全子群对照并附跨组交互检验 p_interaction（严禁挑单一显著子群报喜）', '横截面数据写路径假设与关联强度，不写因果决定或动态演化；宣称核心结论高度稳健或不受遗漏变量/极端值干扰时须附 1%–99% 缩尾、替代模型或 Oster |δ*| >= 1.00 边界核验；fsQCA 须先校准且满足一致性 >= 0.80 与 PRI >= 0.70（不作线性净效应曲解），PSM/IPW/双重稳健 AIPW 须修剪共同支撑域极端倾向得分并核验配平后 |SMD| <= 0.10（辅以 VanderWeele E-value 敏感性阈值），严禁宣称彻底消除内生性'] },
  { id: 'figures', name: '科研图表顾问', glyph: '图', skill: 'market-research-figures',
    line: '每张图回答一个问题，定量由代码绑定结果绘制，概念配图严守示意边界。',
    checks: ['captions', 'figureReferences', 'traceable', 'figureCount', 'tableCount', 'rawSoftwareToken', 'ipaCeilingCollapse'],
    rules: ['参数明细归三线表，分布/形态/象限/结构归代码矢量图（发散堆叠、雨云、哑铃点图、森林与IPA等依数据自选），不原地表饼复读；IPA 四象限若主观重要性全挤在 > 4.3 天花板须改用隐性衍生重要性或样本均值中心化校准', '封面与概念场景插画可由视觉生成辅助，但定量数值、坐标与地理边界须由代码从登记结果合成（表序居上、图序居下），彻底清除 Cluster_1、聚类类别_1、VAR00001 与软件水印残留', '正文自然点出图表编号并解析核心反差与异常断点，多选题与子样本写明分母'] },
  { id: 'writing', name: '报告写作顾问', glyph: '写', skill: 'market-research-writing',
    line: '先论证再成文，每段回答问题、呈现结果、限定边界。',
    checks: ['abstract', 'abstractPageLock', 'keywords', 'unwritten', 'findings', 'findingActions', 'executable', 'limitations', 'causal', 'sampleExtrapolation', 'roboticChapterBridge', 'segmentActionDisconnect', 'unrealisticZeroCostRoi', 'chapter_budget_and_table_prose_balanced', 'paragraphs'],
    rules: ['摘要锁死 900–1,020 字单页或 1,500–1,850 字整双页，避开 1,051–1,450 字跨页悬空死区；正本 65 页红线内遵循“绪论精炼（<= 16%，绝不超 38%）、核心实证建模与分群对策饱满（合计远高于 20%）”的篇幅配比，严禁单节连续堆砌 3 张及以上裸表却无文字解读（堆表无述）；结果段依次交代样本、结果、解释与边界，章尾以统计局限悬念自然搭桥（禁用“本章分析了…下一章将…”机械报幕）', '建议按“实证断点→具名执行主体→实体举措→量化评估指标与止损边界”四要素闭合，紧扣前文聚类客群开展分群靶向施策（防止分群与对策两张皮），不为非显著项硬配改进对策，严禁“零成本投入实现 100% 满意度或短期销量翻倍”等失真收益承诺', '短句立判接带括号统计复句控节奏，相关不写成因果，未加权便利样本占比不直接外推总体份额，杜绝重字笔误与口号尾句'] },
  { id: 'delivery', name: '成果交付顾问', glyph: '交', skill: 'market-research-delivery',
    line: '正文、附录、数据与代码齐全，按赛事要求核对后再交。',
    checks: ['aiDisclosure', 'reproducible', 'formulas', 'numeric', 'length', 'chapters', 'models', 'rawAppendixInMainBody', 'defense_rehearsal_pacing_anchored', 'ai_and_blind_compliance_ledger_ready'],
    rules: ['标题+摘要+目录+正文合并<=65页，问卷/访谈/代码/智能辅助工具规范使用说明表独立分卷（严禁在正文章节堆砌整份原始问卷题本或程序代码清单）；10页路演幻灯片与600秒陈述手卡严禁单页堆砌文字墙或缺失量化锚点，口播语速控制在210–240字/分钟舒适区', '正文与附录卷首语严格执行12维双盲匿名脱敏（零校名/导师/学号/联系方式/基金号/本机路径泄露），严禁以智能辅助工具合成样本替代实地回收或未经人工独立复算直接采信自动生成的统计结论，采用1+1克制配色与统一字体谱系', '检查没做就写没做，不用“全部通过”代替记录'] },
];

/** Each advisor's colour where its share of the report is marked on the canvas. Screen only: never exported. */
export const ADVISOR_TONES: Readonly<Record<string, string>> = {
  design: '#2F7D6B', evidence: '#3A6EA5', modeling: '#6B5BA8', figures: '#96620F', writing: '#B4566E', delivery: '#5B6B7A',
};

const advisorById = (id: string) => ADVISORS.find(a => a.id === id) ?? null;
/**
 * The advisor whose skill writes a part of the report: a blueprint section's id, or a part ('abstract', 'references',
 * 'appendix'). Its rules go into that section's drafting prompt, and the canvas marks the section in its colour.
 * Every chart and table, wherever it stands, is the figures advisor's.
 */
export function advisorForNode(nodeId: string | null | undefined): Advisor | null {
  if (!nodeId) return null;
  if (nodeId === 'intro.literature' || nodeId === 'references') return advisorById('evidence');
  if (nodeId.startsWith('design.') || nodeId === 'data.pilot') return advisorById('design');
  if (nodeId.startsWith('data.') || nodeId.startsWith('compare.') || nodeId.startsWith('drivers.') || nodeId === 'diagnosis.evaluation') return advisorById('modeling');
  if (nodeId.startsWith('sample.')) return advisorById('figures');
  if (nodeId === 'appendix' || nodeId.startsWith('appendix.')) return advisorById('delivery');
  if (nodeId === 'abstract' || /^(?:intro|diagnosis|plan|conclusion)\./u.test(nodeId)) return advisorById('writing');
  return null;
}
export const exhibitAdvisor = (): Advisor => advisorById('figures')!;

export type AdvisorReading = { advisor: Advisor; issues: BenchmarkCheck[]; checked: number; passed: number };

/** What an advisor finds in a report check: its checks that apply, those that pass, and those still to fix. */
export function advisorReading(advisor: Advisor, benchmark: BenchmarkResult | null): AdvisorReading {
  const own = (benchmark?.checks ?? []).filter(c => advisor.checks.includes(c.id) && c.status !== 'na');
  return { advisor, checked: own.length, passed: own.filter(c => c.status === 'pass').length, issues: own.filter(c => c.status === 'fail' || c.status === 'partial') };
}

/** The advisors a team has hired, in the order they are listed; unknown ids are dropped. */
export const hiredAdvisors = (ids: readonly string[]) => ADVISORS.filter(a => ids.includes(a.id));

/** Checks that read a section's own words, as opposed to the report as a whole (abstract, appendices, references). */
export const SECTION_CHECKS = [
  'causal',
  'oddsRatio',
  'rankMedian',
  'nullResult',
  'clusterCircular',
  'dynamicClaim',
  'simulationRobust',
  'samplingWording',
  'heywoodAndSemFit',
  'completeSeparation',
  'likertMeanImpute',
  'sampleExtrapolation',
  'rawSoftwareToken',
  'fsqcaLowPriOrCausal',
  'psmCausalOrImbalance',
  'kanoUnpairedMeanMisuse',
  'conjointFatigueOrNoOptout',
  'orphanNlpOrWordcloud',
  'roboticChapterBridge',
  'segmentActionDisconnect',
  'moderationUncenteredVif',
  'didMissingParallelTrend',
  'rawAppendixInMainBody',
  'ordinalMissingParallelTest',
  'lpaLowEntropyOrTinyClass',
  'ipaCeilingCollapse',
  'semMissingAveOrDiscriminant',
  'spatialClaimWithoutMoran',
  'unrealisticZeroCostRoi',
  'robustness_sensitivity_check_reported',
  'subgroup_interaction_no_cherry_picking',
  'defense_rehearsal_pacing_anchored',
  'post_stratification_or_skew_bounded',
  'propensity_overlap_balance_verified',
  'ai_and_blind_compliance_ledger_ready',
  'fdr_multiplicity_control_verified',
  'qual_quant_triangulation_mapped',
  'pilot_and_formal_sample_separated',
  'rdd_continuity_and_bandwidth_verified',
  'cross_chapter_number_consistency_verified',
  'weighting_concentration_and_neff_reported',
  'fourway_mediation_and_proportion_verified',
  'synthetic_control_convex_and_placebo_verified',
  'chapter_budget_and_table_prose_balanced',
  'honest_uplift_and_qini_targeting_verified',
  'conjoint_wtp_price_slope_verified',
  'citation_provenance_and_no_placeholder_verified',
  'captions',
] as const;

/**
 * One section's problems: the report check run on that section alone, its text-level findings kept, each with the
 * advisor whose field it is. The rest of the report stays as it is, so results and references still resolve.
 */
export function sectionIssues(content: import('../editor-model.ts').EditorContent, sectionId: string, check: (content: import('../editor-model.ts').EditorContent) => BenchmarkResult): { check: BenchmarkCheck; advisor: Advisor }[] {
  const section = content.report.find(s => s.id === sectionId);
  if (!section) return [];
  const alone = { ...content, report: [section] };
  return check(alone).checks
    .filter(c => (SECTION_CHECKS as readonly string[]).includes(c.id) && (c.status === 'fail' || c.status === 'partial'))
    .map(c => ({ check: c, advisor: ADVISORS.find(a => a.checks.includes(c.id))! }));
}
