/** Checks observable report evidence completeness, not award quality or methodological correctness.
 * Counts are descriptive. Adding methods, words, figures or formulas never earns credit by itself.
 */
import { formatReportedPValues } from './inference.ts';
import { sectionProseText, type EditorContent, type ReportSection } from './editor-model.ts';
import { findingNeedsReview } from './research-quality.ts';
import { reportHeadingLevel, reportPart, type ReportPart } from './report-format.ts';
import { BLUEPRINT_MODULE_LABELS, blueprintNode, matchBlueprintNode, stripHeadingNumber, type BlueprintModule, type BlueprintNode } from './report-blueprint.ts';
import { formatReference, referenceNumbers, referenceProblems } from './references.ts';
import { reportLabels } from './report-numbering.ts';

export const BENCHMARK_DIMENSIONS = {
  structure: '结构记录', design: '设计记录', data: '数据记录', analysis: '分析记录',
  figures: '图表引用', actions: '发现与行动', compliance: '来源与披露',
} as const;
export type BenchmarkDimension = keyof typeof BENCHMARK_DIMENSIONS;
export type BenchmarkFix = { label: string; insert?: string; module?: BlueprintModule; findings?: true };
export type BenchmarkStatus = 'pass' | 'partial' | 'fail' | 'na';
export type BenchmarkCheck = { id: string; dimension: BenchmarkDimension; label: string; status: BenchmarkStatus; score: number; detail: string; fixes: BenchmarkFix[] };
export type BenchmarkResult = {
  score: number;
  /** A dimension none of whose checks applies yet has no score and does not count towards the total. */
  dimensions: { id: BenchmarkDimension; label: string; score: number | null; passed: number; total: number }[];
  checks: BenchmarkCheck[];
};
/** Writing hints only. They are never score thresholds or competition requirements. */
export const BENCHMARK_TARGETS = { abstract: [800, 2000], keywords: [3, 8], paragraphMedian: [60, 180] } as const;

const HINT = /(?:写作提示】|^摘要写作提示$)/mu;
/** Lines the author actually wrote: guidance blocks (a hint marker through the next blank line) are skipped. */
export function writtenLines(text: string): string[] {
  if (typeof text !== 'string' || !text) return [];
  const out: string[] = [];
  let skipping = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (HINT.test(line)) { skipping = true; continue; }
    if (skipping) { if (!line) skipping = false; continue; }
    if (line) out.push(line);
  }
  return out;
}
const CAPTION = /^(图|表)\s*[0-9０-９]+(?:\s*[-－—.．]\s*[0-9０-９]+)*/u;
/** "图 3-1 抽样流程" is a caption; "图3呈现了……。" is a sentence about a figure. */
export const isCaption = (line: string) => CAPTION.test(line) && line.length <= 50 && !/[，。；：]/.test(line);
const isHeading = (line: string) => line.length <= 40 && !/[。；]/.test(line) && reportHeadingLevel(line) !== null;
// A figure or table number cited in a sentence; the preceding character rules out words such as 代表、发表.
const FIGURE_REFERENCE = /(?:^|[\s，。；：、（(“"如见由据从在和与及即照详合])((?:图|表)\s*[0-9０-９]+(?:\s*[-－—.．]\s*[0-9０-９]+)?)/gu;
const FIGURE_TOKEN = /\[\[(图|表):([^\]\n]{1,80})\]\]/gu;
/** "图 4－1", "图4.1" and "图 4-1" name the same exhibit. */
const exhibitNumber = (text: string) => text.replace(/\s+/gu, '').replace(/[０-９]/gu, d => String.fromCharCode(d.charCodeAt(0) - 0xFEE0)).replace(/[－—.．]/gu, '-');
/**
 * The numbers a LaTeX body gives its floats. The document class decides the scheme, so both are accepted: one sequence
 * through the document (图 3), and one per chapter, or per section when there are no chapters (图 2-1).
 */
function latexExhibitNumbers(latex: string): string[] {
  const unit = /\\chapter\{/.test(latex) ? 'chapter' : 'section', numbers: string[] = [];
  const total = { figure: 0, table: 0 }, local = { figure: 0, table: 0 };
  let part = 0;
  for (const m of latex.matchAll(new RegExp(String.raw`\\${unit}(\*?)\{|\\begin\{(figure|table)\*?\}`, 'g'))) {
    if (!m[2]) { if (!m[1]) { part++; local.figure = local.table = 0; } continue; }
    const kind = m[2] as 'figure' | 'table', head = kind === 'figure' ? '图' : '表';
    numbers.push(`${head}${++total[kind]}`, ...(part ? [`${head}${part}-${++local[kind]}`] : []));
  }
  return numbers;
}
const CITATION = /[[［]\s*\d+(?:\s*[-–—,，、]\s*\d+)*\s*[\]］]/gu;
const GBT_TYPE = /\[(?:J|M|D|C|N|R|S|P|Z|G|A|EB\/OL|DB\/OL|CP\/DK|[JMDCNRSPZG]\/OL)\]/u;

const METHODS: readonly (readonly [string, RegExp, 'test' | 'model'])[] = [
  ['卡方检验', /卡方|χ\s*[²2]|chi-?square/i, 'test'],
  ['t 检验', /(?:^|[^A-Za-z])t\s*检验|Welch/i, 'test'],
  ['方差分析', /方差分析|ANOVA/i, 'test'],
  ['非参数检验', /Kruskal|Mann[-–\s]?Whitney|秩和检验/i, 'test'],
  ['相关分析', /相关系数|Pearson|Spearman|相关分析|相关性分析/i, 'test'],
  ['回归分析', /回归/, 'model'],
  ['Logistic 回归', /Logistic|logit/i, 'model'],
  ['聚类分析', /聚类|K-?means/i, 'model'],
  ['因子分析', /因子分析|主成分/, 'model'],
  ['IPA 分析', /\bIPA\b|重要性[-—–－]?表现|重要性[-—–－]?满意度/, 'model'],
  ['层次分析法', /AHP|层次分析/, 'model'],
  ['文本挖掘', /LDA|情感分析|词频分析|主题模型|主题建模/, 'model'],
  ['结构方程', /结构方程|\bSEM\b/, 'model'],
  ['机器学习', /决策树|随机森林|XGBoost|神经网络|支持向量机/, 'model'],
  ['联合分析', /联合分析|conjoint/i, 'model'],
  ['KANO 模型', /\bKANO\b|卡诺模型|Better[-—–－\s]?Worse/iu, 'model'],
  ['组态分析', /\b(?:fsQCA|csQCA|mvQCA)\b|模糊集定性比较|定性比较分析/iu, 'model'],
  ['倾向得分匹配', /\bPSM\b|倾向得分匹配|倾向值匹配/iu, 'model'],
  ['综合评价', /熵权|TOPSIS|模糊综合评价|灰色关联|综合评价指数/i, 'model'],
];

export const GRAND_FINALS_PITFALL_IDS = [
  'fsqcaLowPriOrCausal',
  'psmCausalOrImbalance',
  'kanoUnpairedMeanMisuse',
  'conjointFatigueOrNoOptout',
] as const;
export type GrandFinalsPitfallId = (typeof GRAND_FINALS_PITFALL_IDS)[number];
export type GrandFinalsBackendPitfallId =
  | 'fsqca_uncalibrated_or_low_pri'
  | 'psm_causal_overreach_or_imbalance'
  | 'kano_unpaired_or_mean_misuse'
  | 'conjoint_excessive_cards_or_missing_optout';

export type GrandFinalsPitfallRuleSpec = {
  id: GrandFinalsPitfallId;
  backendRuleId: GrandFinalsBackendPitfallId;
  modelCode: 'M14' | 'M15' | 'M09' | 'M10';
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'design';
  label: string;
  advice: string;
};

export const GRAND_FINALS_PITFALL_SPECS: readonly GrandFinalsPitfallRuleSpec[] = [
  {
    id: 'fsqcaLowPriOrCausal',
    backendRuleId: 'fsqca_uncalibrated_or_low_pri',
    modelCode: 'M14',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '组态分析无未校准直代、低 PRI 强认或线性净因果曲解',
    advice:
      '模糊集定性比较分析（fsQCA）须先按理论锚点（如 0.95 / 0.501 / 0.05）完成隶属度校准，充分组态应满足原始一致性不低于 0.80（最低底线 0.75）且 PRI 不低于 0.70（严禁将一致性 < 0.75 或 PRI < 0.50 包装为充分组态），并按非对称并发组态解读，不得曲解为单变量线性净因果效应。',
  },
  {
    id: 'psmCausalOrImbalance',
    backendRuleId: 'psm_causal_overreach_or_imbalance',
    modelCode: 'M15',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '倾向得分匹配无因果越界或协变量失衡强认',
    advice:
      '横截面倾向得分匹配（PSM）仅能平衡可观测协变量，无法排除未观测混杂偏差，不得宣称“彻底消除内生性”或“证明严格因果效应”（应表述为匹配后平均净差异 ATT）；同时匹配后协变量标准化均值差应满足 |SMD| < 0.10，若 |SMD| > 0.20 属显著失衡，不得宣称已通过平衡性检验。',
  },
  {
    id: 'kanoUnpairedMeanMisuse',
    backendRuleId: 'kano_unpaired_or_mean_misuse',
    modelCode: 'M09',
    dimension: 'design',
    advisorId: 'design',
    label: 'KANO 需求定级基于正反配对而非单向均值硬划',
    advice:
      '标准 KANO 模型须对同一功能同步设置正向（具备时）与反向（不具备时）五档非对称问项，经 5×5 评价矩阵判别 M / O / A / I / R / Q 并核算 Better-Worse 系数；严禁未做正反双向配对而仅凭单向李克特均值硬划需求属性。',
  },
  {
    id: 'conjointFatigueOrNoOptout',
    backendRuleId: 'conjoint_excessive_cards_or_missing_optout',
    modelCode: 'M10',
    dimension: 'design',
    advisorId: 'design',
    label: '联合分析正交卡无单人过载且具备退出基线边界',
    advice:
      '联合分析与离散选择实验单人连续评估卡片数宜控制在 12–15 张以内（超出须采用区组 Block 分块轮换以防疲劳击穿）；且须设置“均不选择 / 不购买”退出基线，无退出基线时仅反映条件相对偏好，严禁直接外推绝对市场渗透率。',
  },
];

export const GRAND_FINALS_PITFALL_BACKEND_PARITY: Readonly<Record<GrandFinalsPitfallId, GrandFinalsBackendPitfallId>> = {
  fsqcaLowPriOrCausal: 'fsqca_uncalibrated_or_low_pri',
  psmCausalOrImbalance: 'psm_causal_overreach_or_imbalance',
  kanoUnpairedMeanMisuse: 'kano_unpaired_or_mean_misuse',
  conjointFatigueOrNoOptout: 'conjoint_excessive_cards_or_missing_optout',
};

const FSQCA_TOPIC_RE =
  /\b(?:fsQCA|csQCA|mvQCA|QCA)\b|模糊集(?:定性比较)?|定性比较分析|真值表|直接校准法|充分组态|核心组态|原始一致性|组态(?:\s*[A-Za-z0-9一二三四五六]|分析|路径|充分|一致|条件|解|结果)|\bPRI\b/iu;
const FSQCA_EXCLUSION_GUARD_RE =
  /(?:剔除|排除|舍弃|筛除|删除|不纳入|未纳入|不构成|难称|未通过|未达(?:到)?|低于阈值|不作为|不认定|放弃|严禁|禁止|不得|不可|避免)/u;

function hasFsqcaPitfallLine(line: string): boolean {
  const clauses = line.split(/(?<=[。；！？!?])/u);
  return clauses.some(rawClause => {
    const clause = rawClause.trim();
    if (!clause) return false;

    // 1. Uncalibrated raw Likert/scale scores fed directly into fsQCA / truth table
    const uncalibratedNegated =
      /(?:严禁|禁止|不可|不得|避免|不能|切勿|而非|并非|不直接)[^。；，,\n]{0,24}(?:未经?校准|不经校准|直接代入|直接输入|原始(?:五级|七级|李克特|Likert|定序|量表|\s)*(?:均值|得分|分值|数据))/iu.test(
        clause,
      );
    if (
      !uncalibratedNegated &&
      /(?:未经?(?:集合|隶属度)?校准|不经校准|跳过校准|不做校准)[^。；\n]{0,24}(?:直接)?(?:代入|输入|构建|运行|开展|进入)|(?:直接将|将未经校准的?)[^。；\n]{0,24}(?:原始(?:五级|七级|李克特|Likert|定序|量表|\s)*(?:均值|得分|分值|数据)|李克特均值)[^。；\n]{0,24}(?:直接)?(?:代入|输入|作为隶属度|构建真值表|运行\s*(?:fs)?QCA)/iu.test(
        clause,
      )
    ) {
      return true;
    }

    // 2. Low consistency (< 0.75) or low PRI (< 0.50) packaged as a valid sufficient configuration
    if (!FSQCA_EXCLUSION_GUARD_RE.test(clause)) {
      const isNecessityNonClaim = /(?:必要条件|必要性检验)[^。；\n]{0,28}(?:均低于|小于|未超过|不存在|<\s*0\.9)/u.test(
        clause,
      );
      const lowConsistency =
        /(?:原始一致性|解的一致性|组态一致性|充分性一致性|总体一致性|路径一致性|一致性|\bconsistency\b)\s*(?:=|≈|:|：|为|达|达到|仅|低至)?\s*0\.(?:[0-6]\d*|7[0-4]\d*)(?![0-9])/iu.test(
          clause,
        );
      const sufficiencyClaim =
        /(?:构成|作为|形成|属于|识别出|包装为|认定为|视为|表明|支撑|成为)[^。；\n]{0,24}(?:充分(?:条件|组态|路径)|核心(?:充分)?组态|高[^。；，,\n]{0,10}(?:组态|路径)|有效(?:组态|路径)|驱动(?:组态|路径))|(?:充分组态|核心组态|驱动组态|高绩效组态|高意愿组态|高采纳组态|通过(?:了)?一致性检验|满足充分性)/u.test(
          clause,
        );
      if (!isNecessityNonClaim && lowConsistency && sufficiencyClaim) {
        return true;
      }

      const lowPri =
        /\bPRI\b(?:\s*(?:一致性|系数|得分|值))?\s*(?:=|≈|:|：|为|达|达到|仅|低至)?\s*0\.[0-4]\d*(?![0-9])/iu.test(
          clause,
        );
      if (lowPri) {
        return true;
      }
    }

    // 3. Asymmetric configurational sufficiency misread as symmetric linear marginal / net causal effect
    if (/(?:fsQCA|csQCA|QCA|组态|真值表|定性比较)/iu.test(clause)) {
      const strippedLinearNeg = clause.replace(
        /(?:并非|不等于|不同于|不能(?:简单)?(?:解读|理解|等同|视|曲解)为|而非|不代表|不能证明|不意味着|不宣称|不声称|区别于|严禁|禁止|不得)[^。；，,\n]{0,26}(?:线性(?:净效应|边际效应|回归|因果)?|净因果(?:效应)?|单(?:一)?变量(?:线性)?净效应|独立净效应|直接导致|因果(?:证明|效应))/gu,
        '',
      );
      if (
        /(?:单(?:一)?(?:条件|变量)[^。；\n]{0,14}(?:线性)?净(?:因果)?效应|线性边际净效应|独立净因果(?:效应|贡献)|每(?:提升|增加|变动)\s*1\s*(?:个)?(?:单位|标准差|分)[^。；\n]{0,18}(?:净效应|导致|直接驱动|提高|增加)|直接导致|充分证明[^。；\n]{0,14}因果效应)/u.test(
          strippedLinearNeg,
        )
      ) {
        return true;
      }
    }

    return false;
  });
}

const PSM_TOPIC_RE =
  /\bPSM\b|倾向得分匹配|倾向值匹配|倾向评分匹配|卡尺匹配|近邻匹配|核匹配|标准化均值差|\bSMD\b(?:\s*(?:=|≈|<|＜|>|＞|≤|≥|绝对值))/iu;

function hasPsmPitfallLine(line: string): boolean {
  const clauses = line.split(/(?<=[。；！？!?])/u);
  return clauses.some(rawClause => {
    const clause = rawClause.trim();
    if (!clause) return false;

    // 1. Causal overreach: claiming observational cross-sectional PSM eliminates all endogeneity / unobserved confounding / proves strict causality
    const strippedCausalNeg = clause.replace(
      /(?:不能|无法|并未|难以|不可|不足以|不代表|并非|并不能|尚未|切勿|严禁|禁止|不得|避免|不宣称|不声称|不主张|不认为|不意味着)[^。；，,\n]{0,24}(?:彻底消除|完全消除|根除|消除(?:全部|所有|未观测)?|克服(?:全部|未观测|所有)?|证明(?:了)?(?:严格|真实|净)?因果|等同于随机(?:对照)?实验|排除未观测混杂)/gu,
      '',
    );
    if (
      /(?:彻底|完全|根本上|全面)消除(?:了)?(?:全部|所有|模型)?(?:内生性|自选择偏误|选择偏倚|混杂偏倚)|消除(?:了)?(?:全部|所有)?未观测(?:混杂|偏倚|遗漏变量)|(?:彻底|完全)克服(?:了)?(?:内生性|自选择偏误)|(?:严格|充分|确凿|完全|直接)证明(?:了)?[^。；，,\n]{0,18}(?:净)?因果(?:效应|关系|作用|影响)|证明了?(?:严格|真实|净)?因果效应|等同于随机对照实验/u.test(
        strippedCausalNeg,
      )
    ) {
      return true;
    }

    // 2. Post-matching covariate imbalance (|SMD| > 0.20 or standardized bias > 20%) spun as balanced
    // Strip pre-matching subclauses ("匹配前 |SMD| = 0.48，") so legitimate pre-vs-post reductions never false-positive.
    const withoutPreMatch = clause.replace(/(?:匹配前|配对前|未匹配前|加权前)[^，,。；\n]*/gu, '');
    const postImbalanceDecimal =
      /(?:匹配后|配对后|平衡性检验)[^。；\n]{0,44}?(?:\|\s*SMD\s*\||\bSMD\b|标准化均值差|标准偏倚)[^0-9。；\n]{0,20}?(?:0\.(?:20*[1-9]\d*|2[1-9]\d*|[3-9]\d*)|[1-9](?:\.\d+)?)(?![0-9.%％])/iu.test(
        withoutPreMatch,
      );
    const postImbalancePct =
      /(?:匹配后|配对后|平衡性检验)[^。；\n]{0,44}?(?:标准(?:化)?偏倚|\|\s*SMD\s*\||\bSMD\b)[^0-9。；\n]{0,20}?(?:20\.\d*[1-9]\d*|2[1-9](?:\.\d+)?|[3-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)\s*[%％]/iu.test(
        withoutPreMatch,
      );
    if (postImbalanceDecimal || postImbalancePct) {
      const honestImbalanceNote =
        /(?:未通过|尚未平衡|未达(?:到)?平衡|存在失衡|仍失衡|明显失衡|未能消除|偏大|超出阈值|高于阈值|不满足平衡|严禁|不得宣称)/u.test(
          withoutPreMatch,
        );
      const positiveBalanceSpin =
        /(?:已平衡|均已?达到平衡|达到平衡|通过(?:了)?平衡性检验|满足平衡性(?:要求|假定|标准)?|平衡效果良好|均衡性良好|协变量(?:高度|基本|均)?均衡|显著消除了?组间差异)/u.test(
          withoutPreMatch.replace(
            /(?:未|不|未能|尚未|难称|并非|不得|严禁)[^。；，,\n]{0,10}(?:通过|达到|满足)?[^。；，,\n]{0,8}(?:平衡|均衡)/gu,
            '',
          ),
        );
      if (!honestImbalanceNote && positiveBalanceSpin) {
        return true;
      }
    }

    return false;
  });
}

const KANO_TOPIC_RE =
  /\bKANO\b|卡诺(?:模型|需求|属性|矩阵|分类|分析)|Better[-—–－\s]?Worse|\bM\s*\/\s*O\s*\/\s*A\s*\/\s*I\b/iu;

function hasKanoPitfallLine(line: string): boolean {
  const clauses = line.split(/(?<=[。；！？!?])/u);
  return clauses.some(rawClause => {
    const clause = rawClause.trim();
    if (!clause) return false;

    if (
      /(?:严禁|禁止|不可|不得|避免|切勿|不能|不以|而非|并非|不采用|杜绝)[^。；，,\n]{0,26}(?:未设(?:置)?反向题|无正反(?:双向)?配对|单向(?:五级|七级|李克特|Likert|量表|\s)*均值|仅凭[^。；，,\n]{0,10}均值|平均分硬划)/iu.test(
        clause,
      )
    ) {
      return false;
    }

    // 1. Confessing missing reverse/dysfunctional items while still assigning KANO categories
    if (
      /(?:未设(?:置|计)?反向(?:题|问项)|缺少反向(?:题|问项)|无正反(?:双向)?配对|未做正反(?:双向)?配对|仅采集正向(?:题|问项)|仅设正向(?:题|问项)|在单向(?:量表|满意度|重要性)题基础上)[^。；\n]{0,36}(?:划分|判定|归类|识别|构建|套用|开展|确定|硬划)[^。；\n]{0,24}(?:KANO|卡诺|(?:必备|魅力|期望|一维|无差异)(?:属性|需求|要素))/iu.test(
        clause,
      )
    ) {
      return true;
    }

    // 2. Classifying KANO attributes solely by single-direction Likert mean / score cutoffs
    if (
      /(?:仅凭|仅依据|直接按(?:照)?|直接以|直接用|直接根据|单纯按(?:照)?|单纯依据)[^。；\n]{0,24}(?:单向|单一|五级|七级|李克特|Likert|满意度|重要性|量表|\s)*(?:均值|平均分|得分高低|分值区间|得分阈值)[^。；\n]{0,28}(?:直接)?(?:硬划|划分|界定|判定|归类|归入|归为|区分)[^。；\n]{0,24}(?:KANO|卡诺|(?:必备|魅力|期望|一维|无差异)(?:属性|需求|要素))/iu.test(
        clause,
      )
    ) {
      return true;
    }

    // 3. Explicit Likert numeric mean bracket mapped directly to KANO M/O/A/I attributes
    if (
      /(?:单向|李克特|Likert|量表|满意度|重要性)(?:题项)?(?:均值|平均分|得分)\s*(?:>|＞|≥|<|＜|≤|高于|低于|大于|小于|介于|在)\s*[1-7](?:\.\d+)?(?:\s*[-~～–—至到]\s*[1-7](?:\.\d+)?)?[^。；\n]{0,24}(?:直接)?(?:划为|归为|定为|判为|界定为)\s*(?:KANO\s*)?(?:必备|魅力|期望|一维|无差异)(?:属性|需求|要素|型)/iu.test(
        clause,
      )
    ) {
      return true;
    }

    return false;
  });
}

const CONJOINT_TOPIC_RE =
  /联合分析|\b(?:Conjoint|CBC|DCE)\b|离散选择实验|选择实验|正交(?:实验|设计|轮廓|卡片|方案|产品)|部分价值效用|\bpart-?worth\b|边际支付意愿/iu;

function hasConjointPitfallLine(line: string, fullContext: string): boolean {
  const clauses = line.split(/(?<=[。；！？!?])/u);
  return clauses.some(rawClause => {
    const clause = rawClause.trim();
    if (!clause) return false;

    // 1. Respondent fatigue: single respondent continuously evaluating > 15 orthogonal cards/choice tasks without blocking
    const clauseWithoutNegatedBlock = clause.replace(
      /(?:未(?:做|设|进行|采用)?|不|没有|无)\s*(?:分块|区组|\bblock(?:ing)?\b)/giu,
      '',
    );
    const hasBlockingMitigation =
      /(?:分块|区组|\bblock(?:ing)?\b|轮换派发|随机抽取\s*(?:[1-9]|1[0-5])\s*(?:张|套|组|道)|每(?:位|名|个)?(?:受访者|样本)仅?(?:需)?(?:评估|作答|回答|完成|比较|打分)\s*(?:[1-9]|1[0-5])\s*(?:张|套|组|道)(?![0-9]))/iu.test(
        clauseWithoutNegatedBlock,
      ) ||
      /(?:避免|严禁|防止|不让|未让|不得超过|控制在|不超过)[^。；，,\n]{0,22}(?:1[2-9]|[2-9]\d)\s*(?:张|套|组|道)/u.test(
        clause,
      );

    if (!hasBlockingMitigation) {
      const perPersonOver15 =
        /(?:要求)?(?:每(?:位|名|个)?受访者|单人|每人|同一受访者|每份问卷|受访者)\s*(?:连续|逐一|依次|均需|需要|完整|全部|一次性|共)*\s*(?:评估|打分|排序|作答|比较|选择|完成|回答|浏览)+\s*(?:全部\s*)?(?:1[6-9]|[2-9]\d|\d{3,})\s*(?:张|套|组|道|个)\s*(?:正交|产品|候选|方案|组合|属性|选择|轮廓|模拟|\s)*(?:卡片|轮廓卡?|任务|情境|方案卡)/u.test(
          clause,
        );
      const unblockedFullDeckOver15 =
        /(?:正交设计|全排列|全因子|联合分析|选择实验)[^。；\n]{0,24}(?:(?:共\s*)?(?:生成|保留|形成|设(?:置|计)?|包含)|共)\s*(?:1[6-9]|[2-9]\d|\d{3,})\s*(?:张|套|组|个)\s*(?:正交|产品|候选|方案|组合|轮廓|\s)*(?:卡片|轮廓卡?|方案|任务)[^。；\n]{0,32}(?:未(?:做|进行|采用|设)?(?:分块|区组)|不分块|不分区组|全部交由(?:每名|每位|同一)?受访者|由(?:每名|每位)?受访者(?:一次性|逐一)(?:全部)?(?:打分|评估|排序|作答)|全量作答)/u.test(
          clause,
        );
      if (perPersonOver15 || unblockedFullDeckOver15) {
        return true;
      }
    }

    // 2. Missing "均不选择 / 不购买" opt-out baseline while extrapolating absolute market penetration / total purchase rate
    const honestConditionalHedge =
      /(?:不外推|不能外推|不可外推|不得外推|严禁外推|不代表|不等同于|仅反映条件相对偏好|仅衡量(?:条件)?相对偏好)[^。；\n]{0,28}(?:绝对)?(?:市场)?(?:渗透率|购买率|采纳率|占有率|总需求)/u.test(
        clause,
      );
    if (!honestConditionalHedge) {
      const noOptoutInClause =
        /(?:未设置?|未提供|不含|缺少|没有设置?|未设|未纳入|取消了?|强制(?:受访者)?必选|强制二选一|强制三选一)[^。；\n]{0,24}(?:均不选择|都不选|不购买|维持现状|无选择项|退出(?:项|基线|选项)|\bopt-?out\b|\bnone\b\s*选项)/iu.test(
          clause,
        );
      const penetrationClaimInClause =
        /(?:直接)?(?:外推|推算|预测|折算|得出|估计|宣称|代表)[^。；\n]{0,24}(?:绝对(?:市场)?渗透率|市场(?:绝对)?渗透率|总体(?:购买|采纳|转化)率|绝对(?:市场)?份额|真实购买转化率|全市场占有率)/u.test(
          clause,
        );
      if (noOptoutInClause && penetrationClaimInClause) {
        return true;
      }
      if (
        noOptoutInClause &&
        /(?:直接)?(?:外推|推算|预测)[^。；\n]{0,20}(?:绝对(?:市场)?渗透率|市场绝对份额|真实购买转化率)/u.test(
          fullContext,
        ) &&
        !/(?:不外推|不能外推|不可外推|严禁外推)[^。；\n]{0,24}(?:绝对)?(?:市场)?(?:渗透率|购买率|占有率)/u.test(
          fullContext,
        )
      ) {
        return true;
      }
    }

    return false;
  });
}

function sanitizeDiagnosticSnippet(raw: string): string {
  return formatReportedPValues(raw)
    .replace(/[【】「」『』{}]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 28);
}

export type GrandFinalsPitfallCheck = {
  id: GrandFinalsPitfallId;
  backendRuleId: GrandFinalsBackendPitfallId;
  modelCode: 'M14' | 'M15' | 'M09' | 'M10';
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'design';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type GrandFinalsPitfallAuditResult = {
  clean: boolean;
  checks: GrandFinalsPitfallCheck[];
  failedIds: GrandFinalsPitfallId[];
  failedBackendRuleIds: GrandFinalsBackendPitfallId[];
};

export function auditGrandFinalsMethodPitfalls(input: EditorContent | string): GrandFinalsPitfallAuditResult {
  const candidateLines: string[] =
    typeof input === 'string'
      ? writtenLines(input)
      : [
          ...new Set(
            (input?.report ?? []).flatMap(sec => [
              ...writtenLines(sec?.body ?? ''),
              ...(sec?.blocks ?? []).flatMap(blk => (typeof blk?.text === 'string' ? writtenLines(blk.text) : [])),
            ]),
          ),
        ];
  const fullContext = candidateLines.join('\n');

  const evaluators: Readonly<
    Record<GrandFinalsPitfallId, { topic: RegExp; wrong: (line: string) => boolean }>
  > = {
    fsqcaLowPriOrCausal: { topic: FSQCA_TOPIC_RE, wrong: hasFsqcaPitfallLine },
    psmCausalOrImbalance: { topic: PSM_TOPIC_RE, wrong: hasPsmPitfallLine },
    kanoUnpairedMeanMisuse: { topic: KANO_TOPIC_RE, wrong: hasKanoPitfallLine },
    conjointFatigueOrNoOptout: {
      topic: CONJOINT_TOPIC_RE,
      wrong: line => hasConjointPitfallLine(line, fullContext),
    },
  };

  const checks: GrandFinalsPitfallCheck[] = GRAND_FINALS_PITFALL_SPECS.map(spec => {
    const { topic, wrong } = evaluators[spec.id];
    const about = candidateLines.filter(line => topic.test(line));
    const bad = about.filter(wrong);
    const violated = bad.length > 0;
    const mentioned = about.length > 0;
    const detail = violated
      ? `${bad.length} 段有此问题，如“${sanitizeDiagnosticSnippet(bad[0])}…”。${spec.advice}`
      : mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      modelCode: spec.modelCode,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: violated ? 'fail' : 'na',
      violated,
      mentioned,
      detail,
      advice: spec.advice,
      excerpts: bad.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



export const NARRATIVE_COHERENCE_IDS = [
  'orphanNlpOrWordcloud',
  'roboticChapterBridge',
  'segmentActionDisconnect',
] as const;
export type NarrativeCoherenceId = (typeof NARRATIVE_COHERENCE_IDS)[number];
export type NarrativeCoherenceBackendId =
  | 'orphan_nlp_or_wordcloud_section'
  | 'robotic_chapter_announcer_bridge'
  | 'recommendation_segment_disconnect';

export type NarrativeCoherenceRuleSpec = {
  id: NarrativeCoherenceId;
  backendRuleId: NarrativeCoherenceBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'evidence' | 'writing';
  label: string;
  advice: string;
};

export const NARRATIVE_COHERENCE_SPECS: readonly NarrativeCoherenceRuleSpec[] = [
  {
    id: 'orphanNlpOrWordcloud',
    backendRuleId: 'orphan_nlp_or_wordcloud_section',
    dimension: 'data',
    advisorId: 'evidence',
    label: '网络舆情与词云挖掘已映射回问卷构念或实证模型',
    advice:
      '网络爬虫、词云高频词或情感/主题挖掘不能作为脱离主线的凑页孤岛，须明确说明如何映射转化为正式问卷测量构念、题项维度或后文实证检验假设，并交代网络非概率语料的覆盖偏倚。',
  },
  {
    id: 'roboticChapterBridge',
    backendRuleId: 'robotic_chapter_announcer_bridge',
    dimension: 'structure',
    advisorId: 'writing',
    label: '章末过渡采用统计局限悬念搭桥而非机械报幕套话',
    advice:
      '请清理跨章重复的“本章主要分析了……下一章将对……进行分析”机械报幕过渡，改为指出本章方法的统计解释边界（如均值掩盖异质性或单方程未刻画传导机制）自然引出下一章模型。',
  },
  {
    id: 'segmentActionDisconnect',
    backendRuleId: 'recommendation_segment_disconnect',
    dimension: 'actions',
    advisorId: 'writing',
    label: '人群聚类分群结果与对策建议章分群靶向施策贯通',
    advice:
      '前文已通过聚类或潜在类别划分异质性客群，对策建议章须点名具体目标分群或高优痛点群体开展差异化靶向施策，避免分群画像与笼统对策脱节成“两张皮”。',
  },
];

export const NARRATIVE_COHERENCE_BACKEND_PARITY: Readonly<
  Record<NarrativeCoherenceId, NarrativeCoherenceBackendId>
> = {
  orphanNlpOrWordcloud: 'orphan_nlp_or_wordcloud_section',
  roboticChapterBridge: 'robotic_chapter_announcer_bridge',
  segmentActionDisconnect: 'recommendation_segment_disconnect',
};

const ORPHAN_NLP_TOPIC_RE =
  /网络爬虫|爬取(?:评论|帖文|弹幕|笔记|文本|舆情|数据)|舆情(?:挖掘|爬虫|监测|抓取)|词云(?:图|分析|展示)?|高频词(?:云|统计|提取)|分词词频|\b(?:SnowNLP|jieba)\b|情感(?:倾向|极性|得分|打分|分析|挖掘)|\bLDA\b\s*主题|评论文本挖掘|社交媒体(?:评论|文本)(?:挖掘|抓取)/iu;
const ORPHAN_NLP_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|摒弃|切勿|不设|不堆砌|不保留)[^。；\n]{0,24}(?:孤立)?(?:爬虫|词云|情感(?:分析|挖掘)|文本挖掘)/u;
const NLP_CONSTRUCT_BRIDGE_RE =
  /构念|潜变量|量表|题项|问卷(?:设计|编制|维度|题本|指标|构念)|\bQ\s*\d{1,2}\b|第\s*\d{1,2}\s*题|测量(?:维度|指标|工具)|维度(?:映射|设计|构建|划分)|指标体系|转化为[^。；\n]{0,18}(?:测量|指标|题项|变量|假设|构念)|映射(?:至|为|到|回)|纳入(?:问卷|量表|回归|结构方程|实证|模型)|研究假设|\bH\d+\b|\bRQ\d+\b|因子分析|结构方程|回归|卡方|交叉印证|三角互证|实证检验/iu;

const ROBOTIC_BRIDGE_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|摒弃|切勿|不采用|不写|改写|替代)[^。；\n]{0,26}(?:本章(?:主要)?分析了|下一章将|机械报幕|报幕式)/u;
const ROBOTIC_BRIDGE_SENTENCE_RE =
  /(?:(?:本章|本节|上文|以上)(?:主要|重点|系统|全面|详细|已经|首先)?(?:分析|探讨|阐述|介绍|梳理|考察|围绕|呈现|检验|讨论|总结)了[^。\n]{2,64}?[，,；;。]\s*(?:下一章|下章|下一节|下节|接下来(?:的一章|我们将|本文将|课题组将|将)?|(?:下文|下面|紧接着)(?:将|会|继续|进一步)?)(?:将|会|进一步|继续|重点|主要|着重)*\s*(?:对|围绕|针对|从|进入)?[^。\n]{0,44}?(?:进行|开展|展开|加以|作)?(?:分析|探讨|研究|检验|建模|阐述|介绍|讨论|剖析|提出|给出|构建|制定|归纳|总结))|(?:(?:本章|本节)小结[:：—\-\s]*(?:本章|本节)(?:主要|重点|系统|全面)?(?:介绍了|分析了|阐述了|探讨了|梳理了)[^。\n]{2,60})|(?:(?:承接上一章[^，,。\n]{0,12}|在上一章[^，,。\n]{0,16}的基础上)[，,]\s*(?:本章|本节)(?:将|会|主要|重点|继续|进一步)+(?:介绍|分析|探讨|阐述|研究|展开|讨论))|(?:(?:下一章|下章)(?:我们将|本文将|课题组将|将主要|将重点)(?:对|围绕|针对)?[^。\n]{1,36}?(?:进行|开展|展开)?(?:分析|探讨|介绍|阐述|研究|提出|给出))/u;

const ACTION_TITLE_OR_NODE_RE =
  /对策|建议|措施|策略|方案|施策|治理路径|落地路径|干预方案|运营方案|行动矩阵|改进路径/u;
const INLINE_ACTION_LEAD_RE =
  /^(?:[一二三四五六七八九十0-9]+[、.．]\s*)?(?:对策建议|政策建议|改进建议|治理对策|营销对策|行动建议|运营建议)\s*[:：]/u;
const CLUSTER_TITLE_RE =
  /聚类|分群|细分|画像|\bK-?means\b|\bK-?modes\b|\bK-?prototypes\b|潜在类别|潜在剖面|\bLPA\b|\bLCA\b/iu;
const CLUSTER_EXECUTION_PROSE_RE =
  /(?:K-?means|K-?modes|K-?prototypes|层次聚类|二阶(?:段)?聚类|潜在类别|潜在剖面|聚类分析|人群细分|客群分群|受众分群)[^。\n]{0,56}(?:划分为|分为|聚为|识别出|形成|得到|析出|锁定)\s*[2-8两二三四五六七八]\s*(?:类|个?(?:群体|客群|人群|簇|类别|分群|亚群|子群))|(?:第\s*[1-6一二三四五六]\s*类\s*[（(][\u4e00-\u9fa5A-Za-z0-9]{2,14}[）)])|(?:划分为[^。\n]{0,48}?(?:型|组|群)[”"）)]?\s*[、，,与和及]\s*[“"（(]?[^。\n]{0,28}?(?:型|组|群))/iu;
const SEGMENT_PERSONA_TOKEN_RE =
  /第\s*[1-6一二三四五六]\s*类(?:\s*[（(]([\u4e00-\u9fa5]{2,12})[）)])?|[“"]([\u4e00-\u9fa5]{2,10}(?:型|组|群|派|族))(?:受访者|群体|客群|人群|用户|消费者)?[”"]|([\u4e00-\u9fa5]{2,8}(?:刚需|敏感|活跃|低评|高评|观望|保守|引领|依从|流失|体验|偏好|驱动|焦虑|谨慎|品质|实用|价格|价值)(?:型|组|群))/gu;
const GENERIC_PERSONA_STOPWORDS = new Set([
  '受访人群',
  '调查人群',
  '目标人群',
  '样本人群',
  '样本群体',
  '不同群体',
  '消费群体',
  '老年群体',
  '青年群体',
  '学生群体',
  '用户群体',
  '实验组',
  '对照组',
  '处理组',
  '控制组',
  '必备型',
  '期望型',
  '一维型',
  '魅力型',
  '无差异型',
  '反向型',
  '可疑型',
]);
const TARGETED_SEGMENT_ACTION_RE =
  /分群(?:施策|干预|运营|供给|定价|引导|触达|治理|设计|匹配)|分类施策|分层(?:分群|靶向|施策|运营|干预)|差异化(?:分群|靶向|施策|补贴|供给|运营|干预|定价)|靶向(?:分群|客群|人群|扶持)|(?:针对|面向|锚定|围绕|聚焦)[^，。；\n]{0,26}(?:第\s*[1-6一二三四五六]\s*类|[\u4e00-\u9fa5]{2,10}(?:型|低评组|高评组|敏感组|刚需组|活跃组|观望组|客群|分群|亚群|子群))/u;

export type NarrativeCoherenceCheck = {
  id: NarrativeCoherenceId;
  backendRuleId: NarrativeCoherenceBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'evidence' | 'writing';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type NarrativeCoherenceAuditResult = {
  clean: boolean;
  checks: NarrativeCoherenceCheck[];
  failedIds: NarrativeCoherenceId[];
  failedBackendRuleIds: NarrativeCoherenceBackendId[];
};

export function auditNarrativeCoherence(input: EditorContent | string): NarrativeCoherenceAuditResult {
  const normalizedSections =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、实证分析', body: input, source: '' }]
      : (input?.report ?? []);
  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const node = matchBlueprintNode(title);
    const lines = [
      ...writtenLines(section?.body ?? ''),
      ...(section?.blocks ?? []).flatMap(b => (typeof b?.text === 'string' ? writtenLines(b.text) : [])),
    ];
    return { title, part, node, lines, text: lines.join('\n') };
  });

  const bodySections = rawSections.filter(
    s => s.part === 'body' && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );

  // 1. orphanNlpOrWordcloud: NLP/crawler/wordcloud/sentiment section without construct/item/empirical bridge
  const nlpSections = bodySections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!ORPHAN_NLP_TOPIC_RE.test(probe)) return false;
    // Ignore sections whose only mention of NLP/wordcloud is a negated prohibition
    const nonNegatedClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && ORPHAN_NLP_TOPIC_RE.test(c) && !ORPHAN_NLP_NEG_GUARD_RE.test(c));
    return nonNegatedClauses.length > 0;
  });
  const orphanNlpHits: string[] = [];
  for (const sec of nlpSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    // Check if the NLP section itself bridges to constructs/items/hypotheses/models,
    // OR if a downstream questionnaire/model section explicitly cites back to the NLP/wordcloud extraction.
    const secWithoutRoboticBridge = secProbe.replace(
      new RegExp(`(?:${ROBOTIC_BRIDGE_SENTENCE_RE.source})[^。！？!?\\n]*`, 'giu'),
      ' ',
    );
    const bridgedLocally = NLP_CONSTRUCT_BRIDGE_RE.test(secWithoutRoboticBridge);
    const bridgedDownstream = bodySections.some(
      other =>
        other !== sec &&
        /(?:基于|结合|依据|呼应|承接|对照)[^。；\n]{0,20}(?:前文|前期|上述)?(?:网络爬虫|舆情|词云|高频词|评论挖掘|情感分析|LDA)/iu.test(
          other.text,
        ) &&
        NLP_CONSTRUCT_BRIDGE_RE.test(other.text),
    );
    if (!bridgedLocally && !bridgedDownstream) {
      orphanNlpHits.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 2. roboticChapterBridge: >= 2 mechanical announcer transitions ("本章主要分析了…下一章将分析…") across body sections/paragraphs
  const roboticBridgeHits: string[] = [];
  for (const sec of bodySections) {
    for (const line of sec.lines) {
      for (const sent of line.split(/(?<=[。！？!?])/u)) {
        const trimmed = sent.trim();
        if (!trimmed || ROBOTIC_BRIDGE_NEG_GUARD_RE.test(trimmed)) continue;
        const m = ROBOTIC_BRIDGE_SENTENCE_RE.exec(trimmed);
        if (m) {
          roboticBridgeHits.push(`${sec.title}：${m[0]}`);
        }
      }
    }
  }
  const hasRoboticBridgeViolation = roboticBridgeHits.length >= 2;

  // 3. segmentActionDisconnect: clustering chapter segments respondents, but recommendation chapter (or compact inline 对策建议：) ignores all segments
  const isActionSec = (s: (typeof bodySections)[number]) =>
    ['conclusion.suggestions', 'plan.measures', 'plan', 'plan.priority'].includes(s.node?.id ?? '') ||
    ACTION_TITLE_OR_NODE_RE.test(stripHeadingNumber(s.title));
  const dedicatedActionSections = bodySections.filter(isActionSec);
  const inlineActionSegments: { title: string; text: string }[] = [];
  const clusterSourceChunks: { title: string; text: string }[] = [];

  for (const sec of bodySections) {
    if (isActionSec(sec)) continue;
    const inlineActionLines = sec.lines.filter(l => INLINE_ACTION_LEAD_RE.test(l));
    const nonActionLines = sec.lines.filter(l => !INLINE_ACTION_LEAD_RE.test(l));
    if (inlineActionLines.length > 0 && dedicatedActionSections.length === 0) {
      inlineActionSegments.push({ title: `${sec.title}（内嵌对策）`, text: inlineActionLines.join('\n') });
    }
    const candidateClusterText = nonActionLines.join('\n');
    if (
      (CLUSTER_TITLE_RE.test(sec.title) && /聚类|分群|第\s*[1-6一二三四五六]\s*类|型|组|群/u.test(candidateClusterText)) ||
      CLUSTER_EXECUTION_PROSE_RE.test(candidateClusterText)
    ) {
      clusterSourceChunks.push({ title: sec.title, text: candidateClusterText });
    }
  }

  const effectiveActions =
    dedicatedActionSections.length > 0
      ? dedicatedActionSections.map(s => ({ title: s.title, text: `${s.title}\n${s.text}` }))
      : inlineActionSegments;

  const extractedPersonas = new Set<string>();
  for (const cSec of clusterSourceChunks) {
    for (const m of cSec.text.matchAll(SEGMENT_PERSONA_TOKEN_RE)) {
      const candidates = [m[0], m[1], m[2], m[3]]
        .filter((v): v is string => typeof v === 'string' && v.trim().length >= 2)
        .map(v => v.replace(/^[“"（(]|[”"）)]$/gu, '').trim());
      for (const cand of candidates) {
        if (!GENERIC_PERSONA_STOPWORDS.has(cand)) {
          extractedPersonas.add(cand);
        }
      }
    }
  }

  const actionCombinedText = effectiveActions.map(s => s.text).join('\n');
  const hasClusterAndAction = clusterSourceChunks.length > 0 && effectiveActions.length > 0;
  let segmentDisconnected = false;
  const segmentDisconnectExcerpts: string[] = [];
  if (hasClusterAndAction) {
    const matchesPersona = [...extractedPersonas].some(p => actionCombinedText.includes(p));
    const matchesTargetedRule = TARGETED_SEGMENT_ACTION_RE.test(actionCombinedText);
    if (!matchesPersona && !matchesTargetedRule) {
      segmentDisconnected = true;
      const personaPreview = [...extractedPersonas].slice(0, 3).join('、');
      segmentDisconnectExcerpts.push(
        personaPreview
          ? `${clusterSourceChunks[0].title}（${personaPreview}）与 ${effectiveActions[0].title} 脱节`
          : `${clusterSourceChunks[0].title} 与 ${effectiveActions[0].title} 未建立分群靶向映射`,
      );
    }
  }

  const rawOutcomes: Readonly<
    Record<NarrativeCoherenceId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    orphanNlpOrWordcloud: {
      mentioned: nlpSections.length > 0,
      violated: orphanNlpHits.length > 0,
      hits: orphanNlpHits,
    },
    roboticChapterBridge: {
      mentioned: roboticBridgeHits.length > 0,
      violated: hasRoboticBridgeViolation,
      hits: roboticBridgeHits,
    },
    segmentActionDisconnect: {
      mentioned: hasClusterAndAction,
      violated: segmentDisconnected,
      hits: segmentDisconnectExcerpts,
    },
  };

  const checks: NarrativeCoherenceCheck[] = NARRATIVE_COHERENCE_SPECS.map(spec => {
    const outcome = rawOutcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处叙事断链，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



export const ECONOMETRIC_AND_VOLUME_IDS = [
  'moderationUncenteredVif',
  'didMissingParallelTrend',
  'rawAppendixInMainBody',
] as const;
export type EconometricAndVolumeId = (typeof ECONOMETRIC_AND_VOLUME_IDS)[number];
export type EconometricAndVolumeBackendId =
  | 'uncentered_moderation_or_high_vif'
  | 'did_without_parallel_trend'
  | 'raw_appendix_stuffed_in_main_body';

export type EconometricAndVolumeRuleSpec = {
  id: EconometricAndVolumeId;
  backendRuleId: EconometricAndVolumeBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'delivery';
  label: string;
  advice: string;
};

export const ECONOMETRIC_AND_VOLUME_SPECS: readonly EconometricAndVolumeRuleSpec[] = [
  {
    id: 'moderationUncenteredVif',
    backendRuleId: 'uncentered_moderation_or_high_vif',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '交互调节模型已做均值中心化、控制共线性且附简单斜率分解',
    advice:
      '构建乘积交互调节模型时须对自变量与调节变量先作均值中心化（或标准化）以抑制共线性（确保中心化后 VIF <= 10），并补充 -1 SD / 均值 / +1 SD 简单斜率分解及 95% 置信区间，不得仅凭原始乘积项硬判调节效应。',
  },
  {
    id: 'didMissingParallelTrend',
    backendRuleId: 'did_without_parallel_trend',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '双重差分（DID）具备多期前后结构与事前平行趋势核验',
    advice:
      '双重差分（DID）须依托政策/干预前后的多期面板或重复截面设计，并在正文报告事前平行趋势核验（如事件研究法事前系数不显著 p_pre > 0.05）与安慰剂核查；严禁在无时间维度的纯单期横截面样本上硬套 DID 或省略平行趋势检验。',
  },
  {
    id: 'rawAppendixInMainBody',
    backendRuleId: 'raw_appendix_stuffed_in_main_body',
    dimension: 'structure',
    advisorId: 'delivery',
    label: '正文章节未堆砌整份原始问卷题本或大段程序代码清单',
    advice:
      '第十七届竞赛要求封面、摘要、目录与正文合并严控在 65 页以内，完整调查问卷题本、变量编码簿、访谈逐字记录及程序源码清单须剥离至独立附录分卷，正文章节仅保留构念维度映射表与核心实证三线表。',
  },
];

export const ECONOMETRIC_AND_VOLUME_BACKEND_PARITY: Readonly<
  Record<EconometricAndVolumeId, EconometricAndVolumeBackendId>
> = {
  moderationUncenteredVif: 'uncentered_moderation_or_high_vif',
  didMissingParallelTrend: 'did_without_parallel_trend',
  rawAppendixInMainBody: 'raw_appendix_stuffed_in_main_body',
};

const MODERATION_TOPIC_RE =
  /调节效应|调节作用|调节变量|调节模型|调节机制|交互调节|有调节的|乘积交互项|简单斜率|\bsimple\s+slopes?\b|\bJohnson[-–\s]?Neyman\b|交互项\s*[A-Za-z\u4e00-\u9fa50-9_]+\s*[×*·xX]\s*[A-Za-z\u4e00-\u9fa50-9_]+/iu;
const MODERATION_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|防止|切勿|不能|以免)[^。；\n]{0,28}(?:未(?:做|经)?(?:均值)?中心化|直接构造乘积项|高\s*\bVIF\b|高共线性|\bVIF\b\s*[>＞]\s*10|缺失简单斜率|省略简单斜率)/iu;
const MODERATION_CENTERED_RE =
  /中心化|标准化|去均值|\bmean[-_\s]?center(?:ed|ing)?\b|\bz-?score\b|\bX_c\b|\bW_c\b/iu;
const MODERATION_SIMPLE_SLOPE_RE =
  /简单斜率|\bsimple\s+slopes?\b|\bJohnson[-–\s]?Neyman\b|\bJ-N\b|[±+-−]\s*1(?:\.0*)?\s*SD|正负一倍标准差|均值\s*[±+-−]\s*1\s*SD|(?:低|高)(?:分组|调节(?:组|水平))[^。\n]{0,24}斜率/iu;

const DID_TOPIC_RE =
  /双重差分|\b(?:DID|CS-DID|SDID|Diff-in-Diff|Difference[-–\s]in[-–\s]Differences?)\b|倍差法|双差分/iu;
const DID_NEG_REFUSAL_RE =
  /(?:不采用|未采用|不宜采用|无法使用|不能使用|严禁|禁止|不得|避免|不能硬套|故不开展|不构建|未构建|未来(?:研究)?可(?:结合|通过)?[^。；\n]{0,18}引入)[^。；\n]{0,30}(?:双重差分|\bDID\b|\bDifference[-–\s]in[-–\s]Differences?\b|倍差法|双差分)/iu;
const DID_PARALLEL_TREND_RE =
  /平行趋势|共同趋势|事前趋势|事后动态|前导期|事件研究|\bevent[-_\s]?study\b|\bpre[-_\s]?trend\b|\bp_\{?pre\}?\b|安慰剂(?:检验|核验)/iu;

const MAIN_BODY_RAW_QUESTION_LINE_RE =
  /^\s*(?:Q\s*\d{1,2}|第\s*[0-9一二三四五六七八九十百]{1,3}\s*题)\s*(?:[（(][^）)\n]{1,20}[）)])?\s*[.、：:]/u;
const MAIN_BODY_RAW_OPTION_LINE_RE =
  /(?:^\s*[A-FＡ-Ｆ][.、．)\s]\s*\S+)|(?:^\s*[□○]\s*\S+)|(?:[□○]\s*[^\s□○]{1,24}\s+[□○]\s*[^\s□○]{1,24})/u;
const MAIN_BODY_FENCED_CODE_RE =
  /```(?:python|py|r|stata|do|sql|bash|sh|javascript|js|typescript|ts)?\s*\n[\s\S]{25,}?```/iu;
const MAIN_BODY_RAW_CODE_LINE_RE =
  /^\s*(?:import\s+[A-Za-z0-9_.]+|from\s+[A-Za-z0-9_.]+\s+import\s+[A-Za-z0-9_.*, ]+|def\s+[A-Za-z_]\w*\s*\(|class\s+[A-Za-z_]\w*\s*[:(]|library\s*\([A-Za-z0-9_."']+\)|[A-Za-z_]\w*\s*<-\s*\S+|(?:df|data)(?:\[['"][^'"]+['"]\])?\s*=\s*(?:pd\.read_(?:csv|excel|spss)\(|scale\(|df\[)|smf?\.(?:ols|logit|probit)\(|plt\.(?:figure|subplots|savefig|plot)\(|(?:xtreg|reghdfe|probit|logit|regress)\s+[A-Za-z_]\w*\s+[A-Za-z_])/u;
const MAIN_BODY_SPLIT_RULE_NEG_RE =
  /(?:已(?:拆入|移入|剥离至|置于)|独立分卷|严禁在正文|不在正文(?:章节)?(?:堆砌|放置|嵌入))[^。；\n]{0,28}(?:完整问卷|原始问卷|代码清单|程序代码|独立附录)/u;

export type EconometricAndVolumeCheck = {
  id: EconometricAndVolumeId;
  backendRuleId: EconometricAndVolumeBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'delivery';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type EconometricAndVolumeAuditResult = {
  clean: boolean;
  checks: EconometricAndVolumeCheck[];
  failedIds: EconometricAndVolumeId[];
  failedBackendRuleIds: EconometricAndVolumeBackendId[];
};

export function auditEconometricAndVolumePitfalls(
  input: EditorContent | string,
): EconometricAndVolumeAuditResult {
  const normalizedSections =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、机制与计量检验', body: input, source: '' }]
      : (input?.report ?? []);

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = (section?.blocks ?? [])
      .map(b => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean);
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const nonRefBodySections = rawSections.filter(
    s => s.part === 'body' && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const allAnalysisSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = allAnalysisSections.map(s => `${s.title}\n${s.text}`).join('\n');

  // 1. moderationUncenteredVif
  const modSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!MODERATION_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && MODERATION_TOPIC_RE.test(c) && !MODERATION_NEG_GUARD_RE.test(c));
    return activeClauses.length > 0;
  });
  const modViolations: string[] = [];
  for (const sec of modSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || MODERATION_NEG_GUARD_RE.test(clause)) continue;

      // Strip pre-centering VIF comparison baselines (e.g. "中心化前 VIF = 28.4，" or "未中心化 VIF = 28.42，")
      const withoutPreCenter = clause
        .replace(/(?:（|\()[^）)\n]{0,28}(?:中心化前|未中心化)[^）)\n]*(?:）|\))/gu, '')
        .replace(/(?:中心化前|未中心化(?:时|前|模型|状态|下)?|原始乘积(?:项)?(?:下)?|标准化前)[^，,。；|\n]*?\bVIF\b[^，,。；|\n]*/giu, '');

      // (a) Explicit confession of skipping mean-centering / standardization on interaction terms
      const explicitUncentered =
        /(?:未经?(?:均值)?中心化(?![前时])|未去中心化(?![前时])|不做(?:均值)?中心化|未进行(?:均值)?中心化|未做标准化与中心化|未经标准化(?:且|与)未中心化|未中心化直接(?:相乘|计算)|直接将原始(?:未中心化)?(?:变量|得分|题项)?相乘(?:构建|构造|生成)?交互项|原始得分直接相乘构造交互项)/u.test(
          withoutPreCenter,
        ) && !/(?:经(?:均值)?中心化|(?:均值)?中心化(?:处理)?后|(?:执行|实施|采用)(?:均值)?中心化|均值中心化将|中心化交互项)/u.test(clause);
      if (explicitUncentered) {
        modViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Unremedied post-estimation VIF > 10 in moderation model
      const hasHighVif =
        /\bVIF\b(?:\s*(?:最大值|高达|达到|达|飙升至|升至|增至|为|=|≈|>|＞|超过))?\s*(?:10\.\d*[1-9]\d*|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)(?![0-9.%％])/iu.test(
          withoutPreCenter,
        );
      const vifRemediedInClause =
        /(?:故|因此|遂|进而|随即)(?:进行|采用|改用|实施)?(?:均值)?中心化|(?:中心化|标准化)(?:处理)?后[^。；\n]{0,28}\bVIF\b[^0-9。；\n]{0,12}(?:[0-9](?:\.\d+)?|10(?:\.0+)?)(?![0-9.])\b/iu.test(
          withoutPreCenter,
        );
      if (hasHighVif && !vifRemediedInClause) {
        modViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Explicit confession of omitting simple-slope decomposition while claiming significant moderation
      if (
        /(?:未做|未开展|未报告|省略(?:了)?|缺少|缺失|未绘制|未检验)[^。；\n]{0,18}(?:简单斜率|高低分组斜率|\bsimple\s+slopes?\b)/iu.test(
          clause,
        )
      ) {
        modViolations.push(`${sec.title}：${clause}`);
        continue;
      }
    }

    // (d) Section claims a substantive significant continuous moderation effect
    //     yet the entire report lacks BOTH centering/standardization AND simple-slope decomposition (excluding subgroup heterogeneity)
    const claimsSignificantModeration =
      !/(?:不显著|未检出显著|无显著)/u.test(secProbe) &&
      (/(?:交互项|乘积项)[^。\n]{0,40}(?:显著|[βbB]\s*=|t\s*=|p\s*[<＜=]\s*0\.0)/iu.test(secProbe) ||
        /(?:显著(?:的)?(?:正向|负向)?调节(?:效应|作用)|(?:正向|负向)?调节(?:效应|作用)[^。\n]{0,24}(?:显著|p\s*[<＜=]\s*0\.0))/iu.test(
          secProbe,
        ));
    if (
      modViolations.length === 0 &&
      claimsSignificantModeration &&
      /(?:调节效应|调节作用|调节变量|调节模型|调节机制|交互调节|有调节的)/u.test(secProbe) &&
      !/(?:亚组异质性|多亚组|森林图|\bp_\{?interaction\}?\b)/iu.test(secProbe) &&
      !MODERATION_CENTERED_RE.test(fullAnalysisText) &&
      !MODERATION_SIMPLE_SLOPE_RE.test(fullAnalysisText)
    ) {
      modViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // Structured moderation / DID result snapshots (when present on EditorContent.quality.results or raw results)
  const rawResultList: readonly Record<string, unknown>[] =
    typeof input === 'object' && input !== null
      ? Array.isArray((input as EditorContent).quality?.results)
        ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
        : Array.isArray((input as unknown as { results?: unknown }).results)
          ? ((input as unknown as { results: readonly Record<string, unknown>[] }).results)
          : []
      : [];
  let structuredModMentioned = false;
  let structuredDidMentioned = false;
  const didViolations: string[] = [];
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.toLowerCase() : '';
    const title = typeof res.title === 'string' ? res.title : '结果表';
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (method === 'moderation' || method === 'moderation-slopes') {
      structuredModMentioned = true;
      headers.forEach((hdr, colIdx) => {
        if (/\bVIF\b/iu.test(hdr) && !/中心化前|未中心化/u.test(hdr)) {
          for (const row of rows) {
            if (!Array.isArray(row)) continue;
            const cellVal = Number(row[colIdx]);
            if (Number.isFinite(cellVal) && cellVal > 10) {
              modViolations.push(`${title}：VIF = ${cellVal}`);
            }
          }
        }
      });
    } else if (method === 'did' || method === 'did-quasi-exp') {
      structuredDidMentioned = true;
      const snapshotBlob = `${title} ${headers.join(' ')} ${rows.map(r => (Array.isArray(r) ? r.join(' ') : '')).join(' ')}`;
      if (
        warnings.some(w => /DID_PARALLEL_TREND_VIOLATED/iu.test(w)) ||
        (!DID_PARALLEL_TREND_RE.test(fullAnalysisText) && !DID_PARALLEL_TREND_RE.test(snapshotBlob))
      ) {
        didViolations.push(`${title}：缺少或未通过平行趋势检验`);
      }
    }
  }

  // 2. didMissingParallelTrend
  const didSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!DID_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && DID_TOPIC_RE.test(c) && !DID_NEG_REFUSAL_RE.test(c));
    return activeClauses.length > 0;
  });
  for (const sec of didSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || DID_NEG_REFUSAL_RE.test(clause)) continue;

      // (a) Forcing DID onto pure single-wave cross-sectional data without time/pre-post dimension
      const singleWaveDid =
        /(?:单期横截面|一次性横截面|单一时点(?:横截面|调查|问卷)|无政策前后期?(?:多期|两期|对比|时间维度)|纯横截面样本|缺乏(?:前后)?时间维度|仅有一期(?:横截面|截面|问卷))[^。；\n]{0,48}(?:直接)?(?:采用|构建|运行|套用|运用|估计|强套|硬套|当作前后期)[^。；\n]{0,24}(?:双重差分|\bDID\b|\bDifference[-–\s]in[-–\s]Differences?\b|倍差法|交互项)|(?:采用|构建|运行|通过|套用|硬套|双重差分分析)[^。；\n]{0,28}(?:仅基于单期横截面|仅有一期(?:横)?截面|无多期追踪|无时间前后维度|(?:将|把)知晓与否(?:直接)?当作前后期)/iu.test(
          clause,
        );
      if (singleWaveDid) {
        didViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Explicit confession of omitting/violating parallel-trend test (unless honestly disclosing pure 2-period P_pre = 1 boundary),
      //     OR p_pre < 0.05 spun as passing parallel trend
      const honestTwoPeriodBoundary =
        /(?:纯两期|仅含?(?:两期|一期事前|单一基期)|\bP_\{?pre\}?\s*=\s*1\b|无法识别多期)/iu.test(clause);
      const explicitNoParallel =
        !honestTwoPeriodBoundary &&
        (/(?:未做|未开展|未进行|未报告|省略(?:了)?|缺少|缺失|未检验|跳过|未核验|未通过|违背|违反)[^。；\n]{0,20}(?:事前)?(?:平行趋势|共同趋势|事前趋势)/u.test(
          clause,
        ) ||
          /(?:平行趋势|共同趋势)无法定义/u.test(clause));
      const rejectedPreTrendSpin =
        /(?:平行趋势|事前趋势)[^。；\n]{0,30}\bp(?:_\{?pre\}?)?\s*(?:=|<|＜)\s*0\.0(?:0\d|[1-4]\d*)(?![0-9])[^。；\n]{0,28}(?:满足平行趋势|通过平行趋势检验|平行趋势成立)/iu.test(
          clause,
        );
      if (explicitNoParallel || rejectedPreTrendSpin) {
        didViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (c) Substantive DID estimation result reported without any parallel-trend check anywhere in the report
    const allResultsText = rawResultList
      .map(r => `${String(r?.title ?? '')} ${Array.isArray(r?.headers) ? r.headers.join(' ') : ''}`)
      .join(' ');
    if (
      didViolations.length === 0 &&
      /(?:双重差分|\bDID\b|\bDifference[-–\s]in[-–\s]Differences?\b|倍差法|Treat\s*[×*·xX]\s*Post)/iu.test(secProbe) &&
      /(?:净效应|交互项|政策效应|补贴效应|处理效应|估计值|系数|百分点|δ|[βbB]\s*=|\bATT\b\s*=|p\s*[<＜=]\s*0\.0|显著)/iu.test(
        secProbe,
      ) &&
      !DID_PARALLEL_TREND_RE.test(fullAnalysisText) &&
      !DID_PARALLEL_TREND_RE.test(allResultsText)
    ) {
      didViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 3. rawAppendixInMainBody (main-body non-appendix sections only!)
  const rawAppendixViolations: string[] = [];
  let rawAppendixMentioned = false;
  for (const sec of nonRefBodySections) {
    if (MAIN_BODY_SPLIT_RULE_NEG_RE.test(sec.text) && sec.lines.length <= 3) {
      rawAppendixMentioned = true;
      continue;
    }
    const qStemLines = sec.lines.filter(l => MAIN_BODY_RAW_QUESTION_LINE_RE.test(l));
    const optionLines = sec.lines.filter(l => MAIN_BODY_RAW_OPTION_LINE_RE.test(l));
    const codeLines = sec.lines.filter(l => MAIN_BODY_RAW_CODE_LINE_RE.test(l));
    const hasFencedCode = MAIN_BODY_FENCED_CODE_RE.test(sec.rawBody);
    const hasExplicitInlineFullQuestionnaire =
      /(?:以下为|附上|兹附上|全文如下[:：]?|正文直接附上)[^。\n]{0,22}(?:完整调查问卷|调查问卷原文|问卷完整题本|访谈逐字稿全文)/u.test(
        sec.text,
      ) &&
      (qStemLines.length >= 2 || optionLines.length >= 2);

    if (qStemLines.length > 0 || codeLines.length > 0 || hasFencedCode) {
      rawAppendixMentioned = true;
    }

    if (
      qStemLines.length >= 5 ||
      (qStemLines.length >= 3 && optionLines.length >= 3) ||
      hasExplicitInlineFullQuestionnaire ||
      hasFencedCode ||
      codeLines.length >= 3
    ) {
      const sampleHit = qStemLines[0] ?? codeLines[0] ?? sec.lines[0] ?? sec.title;
      rawAppendixViolations.push(`${sec.title}：${sampleHit}`);
    }
  }

  const outcomes: Readonly<
    Record<EconometricAndVolumeId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    moderationUncenteredVif: {
      mentioned: modSections.length > 0 || structuredModMentioned,
      violated: modViolations.length > 0,
      hits: modViolations,
    },
    didMissingParallelTrend: {
      mentioned: didSections.length > 0 || structuredDidMentioned,
      violated: didViolations.length > 0,
      hits: didViolations,
    },
    rawAppendixInMainBody: {
      mentioned: rawAppendixMentioned,
      violated: rawAppendixViolations.length > 0,
      hits: rawAppendixViolations,
    },
  };

  const checks: EconometricAndVolumeCheck[] = ECONOMETRIC_AND_VOLUME_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



export const ORDINAL_LPA_IPA_IDS = [
  'ordinalMissingParallelTest',
  'lpaLowEntropyOrTinyClass',
  'ipaCeilingCollapse',
] as const;
export type OrdinalLpaIpaId = (typeof ORDINAL_LPA_IPA_IDS)[number];
export type OrdinalLpaIpaBackendId =
  | 'ordinal_logit_missing_parallel_test'
  | 'lpa_low_entropy_or_tiny_spurious_class'
  | 'ipa_self_stated_ceiling_collapse';

export type OrdinalLpaIpaRuleSpec = {
  id: OrdinalLpaIpaId;
  backendRuleId: OrdinalLpaIpaBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'figures';
  label: string;
  advice: string;
};

export const ORDINAL_LPA_IPA_SPECS: readonly OrdinalLpaIpaRuleSpec[] = [
  {
    id: 'ordinalMissingParallelTest',
    backendRuleId: 'ordinal_logit_missing_parallel_test',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '有序回归已报告平行线核验且违背时切换稳健模型',
    advice:
      '对定序等级结果采用有序 Logit / Probit（累积优势模型）时，须报告平行线（比例优势 / Brant）检验结果；若 p_parallel < 0.05 拒绝等斜率假定，须切换至广义有序回归、逐切点二元拆分稳健优势比或多项 Logit 模型，不得强用单一累积斜率。',
  },
  {
    id: 'lpaLowEntropyOrTinyClass',
    backendRuleId: 'lpa_low_entropy_or_tiny_spurious_class',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '潜在剖面（LPA/LCA）满足分类熵门槛且无极小伪类硬编画像',
    advice:
      '潜在剖面与潜在类别分析（LPA / LCA）须综合 BIC / aBIC 信息准则与分类熵（Entropy >= 0.80）优选类别数，且每个保留剖面样本占比一般不低于 5%；严禁在 Entropy < 0.80 分类模糊时强当硬分群使用，或对占比不足 5% 的极小伪类强编独立营销画像。',
  },
  {
    id: 'ipaCeilingCollapse',
    backendRuleId: 'ipa_self_stated_ceiling_collapse',
    dimension: 'figures',
    advisorId: 'figures',
    label: 'IPA 四象限已规避主观重要性天花板坍塌（采用衍生重要性或均值校准）',
    advice:
      '受访者直接打分的主观重要性极易因社会期许全挤在 4.3 分以上天花板区间，若直接按固定量表中点切分会导致题项全数坍塌至第一象限；请改用回归/偏相关隐性衍生重要性，或以样本双均值（中位数 / Z 分数中心化）校准十字分界线。',
  },
];

export const ORDINAL_LPA_IPA_BACKEND_PARITY: Readonly<
  Record<OrdinalLpaIpaId, OrdinalLpaIpaBackendId>
> = {
  ordinalMissingParallelTest: 'ordinal_logit_missing_parallel_test',
  lpaLowEntropyOrTinyClass: 'lpa_low_entropy_or_tiny_spurious_class',
  ipaCeilingCollapse: 'ipa_self_stated_ceiling_collapse',
};

const ORDINAL_TOPIC_RE =
  /(?:有序|定序)\s*(?:Logit|Logistic|Probit|回归)|累积\s*(?:Logit|Logistic|优势)|比例优势\s*(?:模型|回归)|\b(?:ologit|oprobit|polr|(?:Ordered|Ordinal)\s+(?:Logit|Logistic|Probit))\b/iu;
const ORDINAL_NEG_GUARD_RE =
  /(?:不采用|未采用|不宜采用|无法采用|严禁|禁止|不得|避免|切勿|不能|未来(?:研究)?可[^。；\n]{0,16}引入)[^。；\n]{0,34}(?:(?:有序|定序)\s*(?:Logit|Logistic|Probit|回归)|比例优势|遗漏平行线|省略平行线|缺失平行线|违背平行线|\bologit\b)/iu;
const ORDINAL_PARALLEL_TEST_RE =
  /平行线|比例优势(?:检验|假定|前提|核验)|等斜率|\bBrant\b|\bp_\{?parallel\}?\b|平行性检验|逐切点二元拆分/iu;
const ORDINAL_REMEDY_RE =
  /广义有序|部分比例优势|\bgologit2?\b|分切点(?:稳健)?|分阈值(?:稳健)?(?:优势比|估计|回归|模型|三线表)|逐切点二元拆分|(?:改用|切换(?:至|为)?|转用|补充)(?:广义有序|部分比例优势|多项\s*(?:Logit|Logistic)|分阈值|分档稳健)/iu;

const LPA_TOPIC_RE =
  /潜在剖面|潜在类别|潜剖面|潜类别|\b(?:LPA|LCA)\b|\bLatent\s+(?:Profile|Class)\b/iu;
const LPA_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|切勿|不能|不宜|防止)[^。；\n]{0,34}(?:低熵|\bEntropy\b\s*[<＜]\s*0\.8|极小(?:伪)?类|伪类|占比(?:不足|低于|<|＜)\s*5%|强行硬分群|强编(?:营销)?画像)/iu;
const LPA_ENTROPY_MENTION_RE = /\bEntropy\b|分类熵|归一化熵/iu;

const IPA_TOPIC_RE =
  /\bIPA\b|重要(?:性|度)[—–\-－/\s]*(?:表现|满意度|绩效)|\bImportance[-–/\s]*(?:Performance|Satisfaction)\b|四象限(?:矩阵|诊断|图|分析)/iu;
const IPA_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|防止|克服|消除|规避|为防|为避免)[^。；\n]{0,38}(?:主观重要(?:性|度)(?:天花板|膨胀)|直接打分的天花板|天花板效应|天花板偏差|全挤在|全挤入|象限坍塌|象限失真|固定(?:量表)?中点)/iu;
const IPA_CALIBRATION_RE =
  /隐性(?:衍生)?重要(?:性|度)|衍生重要(?:性|度)|引致重要(?:性|度)|\bSHAP\b[^。；\n]{0,16}(?:衍生)?重要(?:性|度)|(?:回归|标准化|偏相关|Shapley|\bSHAP\b|随机森林)[^。；\n]{0,18}(?:系数|权重|值)?[^。；\n]{0,20}(?:作为|刻画|代理|测算|取自|衍生)?[^。；\n]{0,12}重要(?:性|度)|(?:隐性|衍生)重要(?:性|度)[^。；\n]{0,20}(?:取自|源自|基于|采用)(?:总体满意度)?[^。；\n]{0,16}(?:回归|偏相关|系数)|(?:总均值|全局均值|样本均值|双均值|全体均值|中位数|Z[-_\s]?score|均值中心化)[^。；\n]{0,22}(?:十字线|十字准星|十字虚线|十字坐标轴|切分|原点|分界|校准)|以(?:各项|样本|全局)?(?:指标)?均值(?:与满意度均值)?(?:为|作|校准)(?:十字|分界|原点)/iu;

export type OrdinalLpaIpaCheck = {
  id: OrdinalLpaIpaId;
  backendRuleId: OrdinalLpaIpaBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'figures';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type OrdinalLpaIpaAuditResult = {
  clean: boolean;
  checks: OrdinalLpaIpaCheck[];
  failedIds: OrdinalLpaIpaId[];
  failedBackendRuleIds: OrdinalLpaIpaBackendId[];
};

export function auditOrdinalLpaIpaPitfalls(
  input: EditorContent | string,
): OrdinalLpaIpaAuditResult {
  const normalizedSections =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、高阶模型与象限诊断', body: input, source: '' }]
      : (input?.report ?? []);

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = (section?.blocks ?? [])
      .map(b => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean);
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const allAnalysisSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = allAnalysisSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawResultList: readonly Record<string, unknown>[] =
    typeof input === 'object' && input !== null
      ? Array.isArray((input as EditorContent).quality?.results)
        ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
        : Array.isArray((input as unknown as { results?: unknown }).results)
          ? ((input as unknown as { results: readonly Record<string, unknown>[] }).results)
          : []
      : [];
  const allResultsText = rawResultList
    .map(
      r =>
        `${String(r?.title ?? '')} ${Array.isArray(r?.headers) ? r.headers.join(' ') : ''} ${Array.isArray(r?.rows) ? r.rows.map(row => (Array.isArray(row) ? row.join(' ') : '')).join(' ') : ''}`,
    )
    .join(' ');

  // 1. ordinalMissingParallelTest
  const ordViolations: string[] = [];
  let structuredOrdMentioned = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    if (/^(?:ordinal|ologit|oprobit)/iu.test(method)) {
      structuredOrdMentioned = true;
      const title = typeof res.title === 'string' ? res.title : '有序回归表';
      const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
      const snapshotBlob = `${title} ${Array.isArray(res.headers) ? res.headers.join(' ') : ''} ${warnings.join(' ')}`;
      if (
        warnings.some(w => /PARALLEL.*VIOLATED|BRANT_REJECTED/iu.test(w)) &&
        !ORDINAL_REMEDY_RE.test(`${fullAnalysisText} ${snapshotBlob}`)
      ) {
        ordViolations.push(`${title}：违背平行线假定且未切换分阈值或广义有序模型`);
      } else if (
        !ORDINAL_PARALLEL_TEST_RE.test(fullAnalysisText) &&
        !ORDINAL_PARALLEL_TEST_RE.test(snapshotBlob)
      ) {
        ordViolations.push(`${title}：缺少平行线（比例优势）检验记录`);
      }
    }
  }

  const ordSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!ORDINAL_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && ORDINAL_TOPIC_RE.test(c) && !ORDINAL_NEG_GUARD_RE.test(c));
    return activeClauses.length > 0;
  });

  for (const sec of ordSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || ORDINAL_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit omission of parallel-lines / proportional-odds / Brant test
      const explicitMissingParallel =
        /(?:未做|未开展|未进行|未报告|省略(?:了)?|缺少|缺失|跳过|未检验|未核验)[^。；\n]{0,22}(?:平行线|比例优势|等斜率|\bBrant\b|平行性)/iu.test(
          clause,
        );
      if (explicitMissingParallel) {
        ordViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) p_parallel < 0.05 spun as passing OR parallel-lines rejected without switching to generalized/threshold-specific model
      const parallelExplicitPass =
        /(?:平行线|比例优势|\bBrant\b|等斜率|平行性)[^。；\n]{0,28}\bp(?:_\{?parallel\}?)?\s*(?:=|>|＞|≥|>=)\s*(?:0\.(?:0[5-9]|[1-9]\d*)|[1-9])/iu.test(
          clause,
        ) || /\bp_\{?parallel\}?\s*(?:=|>|＞|≥|>=)\s*(?:0\.(?:0[5-9]|[1-9]\d*)|[1-9])/iu.test(clause);
      const parallelPLt005 =
        !parallelExplicitPass &&
        (/(?:平行线|比例优势|\bBrant\b|等斜率|平行性)[^，,。；\n]{0,28}\bp(?:_\{?parallel\}?)?\s*(?:=|<|＜)\s*0\.0(?:0\d|[1-4]\d*)(?![0-9])/iu.test(
          clause,
        ) ||
          /\bp_\{?parallel\}?\s*(?:=|<|＜)\s*0\.0(?:0\d|[1-4]\d*)(?![0-9])/iu.test(clause));
      const spunAsPassing =
        parallelPLt005 &&
        /(?:满足(?:平行线|比例优势|等斜率)|通过(?:平行线|比例优势|\bBrant\b)检验|(?:平行线|比例优势)假定成立)/iu.test(
          clause,
        );
      const explicitParallelRejected =
        /(?:未通过|(?<![未不])(?:违背|违反|拒绝(?:了)?))[^。；\n]{0,20}(?:平行线|比例优势|等斜率|\bBrant\b)|(?:平行线|比例优势|\bBrant\b|等斜率)(?:检验)?[^。；\n]{0,16}(?:未通过|(?:显著)?拒绝(?:原假设)?)/iu.test(
          clause,
        );

      if (
        spunAsPassing ||
        ((parallelPLt005 || explicitParallelRejected) &&
          !ORDINAL_REMEDY_RE.test(`${fullAnalysisText} ${allResultsText}`))
      ) {
        ordViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (c) Substantive ordinal Logit/Probit model fitting reported without any parallel-lines test anywhere in report
    const modelsMultiLevelOrdinalOutcome =
      /(?:构建|拟合|运行|建立|采用)[^。\n]{0,22}(?:(?:有序|定序)\s*(?:Logit|Logistic|Probit|回归)|累积\s*(?:Logit|Logistic|优势)|\b(?:ologit|oprobit|polr|(?:Ordered|Ordinal)\s+(?:Logit|Logistic|Probit))\b)|(?:[3-9三四五六七八九]\s*(?:级|档|分类)|1\s*[-–~至]\s*[57]\s*分|定序(?:因变量|被解释变量|结果|响应)|切点|阈值)/iu.test(
        secProbe,
      );
    if (
      ordViolations.length === 0 &&
      ORDINAL_TOPIC_RE.test(secProbe) &&
      modelsMultiLevelOrdinalOutcome &&
      /(?:优势比|\bOR\b\s*=|回归系数|估计值|边际概率|净关联|[βbB]\s*=|切点|阈值|伪\s*R|对数似然|Wald|显著|p\s*[<＜=]\s*0\.0)/iu.test(
        secProbe,
      ) &&
      !ORDINAL_PARALLEL_TEST_RE.test(fullAnalysisText) &&
      !ORDINAL_PARALLEL_TEST_RE.test(allResultsText)
    ) {
      ordViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 2. lpaLowEntropyOrTinyClass
  const lpaViolations: string[] = [];
  let structuredLpaMentioned = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    if (method === 'latent-profile' || method === 'latent_profile' || method === 'lpa' || method === 'lca') {
      structuredLpaMentioned = true;
      const title = typeof res.title === 'string' ? res.title : '潜在剖面表';
      const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
      const rows = Array.isArray(res.rows) ? res.rows : [];
      const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
      if (warnings.some(w => /LPA_LOW_ENTROPY|LPA_SPURIOUS_TINY_CLASS/iu.test(w))) {
        lpaViolations.push(`${title}：所选潜在剖面存在低分类熵（Entropy < 0.80）或极小伪类（< 5%）`);
        continue;
      }
      const entropyIdx = headers.findIndex(h => /\bEntropy\b|分类熵/iu.test(h));
      const minPctIdx = headers.findIndex(h => /最小.*占比|min.*pct/iu.test(h));
      const selectedIdx = headers.findIndex(h => /^(?:选定|是否选定|最优|selected)$/iu.test(h.trim()));
      const targetRows =
        selectedIdx >= 0
          ? rows.filter(r => Array.isArray(r) && /^(?:是|true|yes|✓|✔|\*)$/iu.test(String(r[selectedIdx] ?? '').trim()))
          : rows.length === 1
            ? rows
            : [];
      for (const r of targetRows) {
        if (!Array.isArray(r)) continue;
        if (entropyIdx >= 0) {
          const ent = Number(r[entropyIdx]);
          if (Number.isFinite(ent) && ent > 0 && ent < 0.8) {
            lpaViolations.push(`${title}：选定模型 Entropy = ${ent}`);
          }
        }
        if (minPctIdx >= 0) {
          const rawPct = String(r[minPctIdx] ?? '').replace(/[%％\s]/gu, '');
          const pct = Number(rawPct);
          if (Number.isFinite(pct) && pct > 0 && pct < 5) {
            lpaViolations.push(`${title}：选定模型最小类占比 = ${pct}%`);
          }
        }
      }
    }
  }

  const lpaSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!LPA_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && LPA_TOPIC_RE.test(c) && !LPA_NEG_GUARD_RE.test(c));
    return activeClauses.length > 0;
  });

  for (const sec of lpaSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || LPA_NEG_GUARD_RE.test(clause)) continue;

      // Exempt model-comparison clauses that explicitly reject a candidate K in favor of a compliant K* (Entropy >= 0.80 & min class >= 5%)
      const rejectsBadCandidateForValidK =
        /(?:舍弃|剔除|排除|放弃|不选(?:用|取)?|不(?:予)?采纳|淘汰|合并)/u.test(clause) &&
        (/(?:优选|改选|选定|最终(?:选定|选择|保留|确定|采用))[^。；\n]{0,48}(?:\bEntropy\b|分类熵)\s*(?:=|为|达|高达)\s*0\.(?:[89]\d*|8)/iu.test(
          secProbe,
        ) ||
          !/(?:仍保留|强行保留|直接用于硬分群|作为最终分群)/u.test(clause));
      if (rejectsBadCandidateForValidK) continue;

      // (a) Low Entropy (< 0.80) adopted for hard classification / spun as accurate
      const hasLowEntropy =
        /(?:\bEntropy\b|分类熵|归一化(?:分类)?熵)\s*(?:仅为|低至|为|=|≈|<|＜)\s*0\.(?:[0-7]\d*)(?![0-9])/iu.test(
          clause,
        );
      const honestNoHardAssign =
        /(?:故不作硬分群|不宜作硬分群|放弃硬分群|不强行划分硬类别|仅保留后验概率)/u.test(clause);
      if (hasLowEntropy && !honestNoHardAssign) {
        lpaViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Tiny spurious class (< 5%) retained / profiled as an independent segment
      const hasTinyClassPct =
        /(?:最小(?:类别|剖面|潜类别?|群组)?占比|第\s*[一二三四五六1-6]\s*(?:个)?(?:潜)?(?:剖面|类别|亚类|客群|群体|类)[^，,。；\n]{0,18}占比|(?:某|该|其中一)(?:个)?(?:潜)?(?:剖面|类别|亚类|客群|群体)[^，,。；\n]{0,18}占比|样本占比(?:仅为|低至)|(?:（|\()占比(?:仅为?)?)\s*(?:仅为|仅|低至|为|=|≈|<|＜)?\s*(?:0\.\d*[1-9]\d*|[1-4](?:\.\d+)?)\s*[%％]/u.test(
          clause,
        ) ||
        /占比(?:不足|低于|小于)\s*5(?:\.0+)?\s*[%％][^。；\n]{0,28}(?:仍保留|命名为|刻画为|定义为|作为独立|单独画像|强编)/u.test(
          clause,
        );
      if (hasTinyClassPct) {
        lpaViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Explicit confession of omitting Entropy / BIC fit indices
      if (
        /(?:未做|未报告|省略(?:了)?|缺少|缺失|未计算)[^。；\n]{0,20}(?:\bEntropy\b|分类熵|\bBIC\b)/iu.test(clause)
      ) {
        lpaViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (d) Substantive LPA/LCA final profiling reported without any Entropy mention anywhere in report
    if (
      lpaViolations.length === 0 &&
      /(?:划分为|识别出|析出|保留|分为)\s*[2-9二三四五六七八九]\s*(?:个|类)(?:潜在剖面|潜在类别|潜剖面|潜类别)/u.test(
        secProbe,
      ) &&
      !LPA_ENTROPY_MENTION_RE.test(fullAnalysisText) &&
      !LPA_ENTROPY_MENTION_RE.test(allResultsText)
    ) {
      lpaViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 3. ipaCeilingCollapse
  const ipaViolations: string[] = [];
  let structuredIpaMentioned = false;
  const hasGlobalIpaCalibration =
    IPA_CALIBRATION_RE.test(fullAnalysisText) || IPA_CALIBRATION_RE.test(allResultsText);

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const title = typeof res.title === 'string' ? res.title : 'IPA 表';
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const impColIdx = headers.findIndex(
      h => /(?:主观)?重要(?:性|度)(?:均值|得分|评分)?/u.test(h) && !/衍生|隐性/u.test(h),
    );
    if (method === 'ipa' || IPA_TOPIC_RE.test(title) || impColIdx >= 0) {
      structuredIpaMentioned = true;
      if (impColIdx >= 0 && !hasGlobalIpaCalibration && !/隐性|衍生/u.test(title)) {
        const vals = rows
          .map(r => (Array.isArray(r) && typeof r[impColIdx] !== 'boolean' ? Number(r[impColIdx]) : NaN))
          .filter(v => Number.isFinite(v));
        if (vals.length >= 3 && vals.every(v => v > 4.3 && v <= 5.0)) {
          ipaViolations.push(`${title}：主观重要度列全部高于 4.3 分且未做衍生或均值中心化校准`);
        }
      }
    }
  }

  const ipaSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!IPA_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && !IPA_NEG_GUARD_RE.test(c));
    return activeClauses.length > 0;
  });

  for (const sec of ipaSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    const hasSectionCalibration =
      IPA_CALIBRATION_RE.test(secProbe) || IPA_CALIBRATION_RE.test(allResultsText);

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || IPA_NEG_GUARD_RE.test(clause)) continue;

      // Exempt clauses that mention subjective ceiling solely to motivate switching to derived importance / mean-centering
      if (
        /(?:故|因此|为此|遂|改用|转而采用|(?<![未不])采用)[^。；\n]{0,28}(?:SHAP\s*)?(?:隐性(?:衍生)?重要(?:性|度)|衍生重要(?:性|度)|双均值|全局均值|样本均值|Z[-_\s]?score|均值中心化)/iu.test(
          clause,
        ) &&
        !/(?:未采用|未做|未经|省略)[^。；\n]{0,24}(?:隐性(?:衍生)?重要(?:性|度)|衍生重要(?:性|度)|均值中心化校准)/u.test(
          clause,
        )
      ) {
        continue;
      }

      // (a) Explicit fixed Likert midpoint (3 / 3.0) crosshair split on IPA quadrant
      const fixedMidpointSplit =
        /(?:直接)?(?:以|按|用|取|采用)(?:(?:五级|5\s*分制?)?量表)?(?:理论|固定)?中(?:点|值)\s*3(?:\.0+)?\s*分?(?:作为|为|划分|切分)[^。；\n]{0,24}(?:象限|十字|分界|分割)/u.test(
          clause,
        );
      if (fixedMidpointSplit) {
        ipaViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Explicit confession of omitting derived importance / mean-centering or retaining uncalibrated ceiling raw scores
      const explicitUncalibratedCeiling =
        /(?:未采用|未做|未经|省略)[^。；\n]{0,24}(?:隐性(?:衍生)?重要(?:性|度)|衍生重要(?:性|度)|均值中心化校准)|呈现(?:严重)?天花板效应[^。；\n]{0,28}仍直接以原始/u.test(
          clause,
        );
      if (explicitUncalibratedCeiling) {
        ipaViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Self-stated importance clustered > 4.3 ceiling or collapsing all items into Quadrant I/II without calibration
      const hasCeilingCluster =
        /(?:主观|自陈|直接打分|评价)?重要(?:性|度)(?:均值|得分|评分)?[^。；\n]{0,26}(?:均高于|普遍高于|皆大于|最低亦超过|整体超过|全部高于|全挤在|全部集中在|均在|全部在|介于|集中在|高达|均超(?:过)?)\s*4\.(?:3[1-9]|[4-9]\d*|3\s*分?以上)/u.test(
          clause,
        ) ||
        /(?:主观|自陈|直接打分)重要(?:性|度)[^。；\n]{0,28}(?:[>＞]\s*4\.3|天花板效应)/u.test(clause) ||
        /(?:全部|所有|悉数|\d+\s*项(?:指标)?全部)[^。；\n]{0,22}(?:挤在|挤入|落入|坍塌至|聚集在)(?:第\s*[一1](?:、?[二2])?象限|高重要性高满意度象限|优势保持区)/u.test(
          clause,
        );
      if (
        hasCeilingCluster &&
        (!hasSectionCalibration || /(?:导致|造成|致使)[^。；\n]{0,20}象限(?:失真|坍塌|失效)/u.test(clause))
      ) {
        ipaViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (d) 3+ inline self-stated importance scores in the section ALL > 4.30 without calibration
    if (ipaViolations.length === 0 && !hasSectionCalibration) {
      const inlineImpMatches = [
        ...sec.text.matchAll(/(?<!衍生|隐性)重要(?:性|度)(?:均值|得分|评分)?\s*[=:：]\s*(\d+(?:\.\d+)?)/gu),
      ];
      const inlineVals = inlineImpMatches.map(m => Number(m[1])).filter(v => Number.isFinite(v));
      if (inlineVals.length >= 3 && inlineVals.every(v => v > 4.3 && v <= 5.0)) {
        ipaViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
      }
    }
  }

  const outcomes: Readonly<
    Record<OrdinalLpaIpaId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    ordinalMissingParallelTest: {
      mentioned: ordSections.length > 0 || structuredOrdMentioned,
      violated: ordViolations.length > 0,
      hits: ordViolations,
    },
    lpaLowEntropyOrTinyClass: {
      mentioned: lpaSections.length > 0 || structuredLpaMentioned,
      violated: lpaViolations.length > 0,
      hits: lpaViolations,
    },
    ipaCeilingCollapse: {
      mentioned: ipaSections.length > 0 || structuredIpaMentioned,
      violated: ipaViolations.length > 0,
      hits: ipaViolations,
    },
  };

  const checks: OrdinalLpaIpaCheck[] = ORDINAL_LPA_IPA_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



export const PSYCHOMETRIC_SPATIAL_IDS = [
  'semMissingAveOrDiscriminant',
  'spatialClaimWithoutMoran',
  'unrealisticZeroCostRoi',
] as const;
export type PsychometricSpatialId = (typeof PSYCHOMETRIC_SPATIAL_IDS)[number];
export type PsychometricSpatialBackendId =
  | 'sem_missing_ave_or_fornell_larcker'
  | 'spatial_spillover_without_moran_test'
  | 'unrealistic_zero_cost_roi_claim';

export type PsychometricSpatialRuleSpec = {
  id: PsychometricSpatialId;
  backendRuleId: PsychometricSpatialBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'writing';
  label: string;
  advice: string;
};

export const PSYCHOMETRIC_SPATIAL_SPECS: readonly PsychometricSpatialRuleSpec[] = [
  {
    id: 'semMissingAveOrDiscriminant',
    backendRuleId: 'sem_missing_ave_or_fornell_larcker',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '多潜变量 CFA/SEM 已报告聚合效度（AVE/CR）且区分效度达标',
    advice:
      '构建多潜变量验证性因子分析或结构方程模型（CFA / SEM）时，须报告各潜变量的组合信度（CR >= 0.70）与平均方差萃取出量（AVE >= 0.50），并核验 Fornell–Larcker 准则（对角线 √AVE 大于构念间相关系数绝对值）或 HTMT < 0.85–0.90；严禁漏报聚合效度或在区分效度失效时强行拟合结构路径。',
  },
  {
    id: 'spatialClaimWithoutMoran',
    backendRuleId: 'spatial_spillover_without_moran_test',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '空间溢出与区域空间集聚论断具备 Moran’s I 等空间统计检验支撑',
    advice:
      '宣称存在“空间溢出效应”、“空间自相关”或“高-高 / 低-低区域空间集聚”须先构建空间权重矩阵并报告全局 Moran’s I（或 Geary’s C）与局部 LISA 显著性检验；未开展空间统计检验时仅可作按行政区或片区分层的描述性比较，不得凭主观地图色块硬下空间集聚定论。',
  },
  {
    id: 'unrealisticZeroCostRoi',
    backendRuleId: 'unrealistic_zero_cost_roi_claim',
    dimension: 'actions',
    advisorId: 'writing',
    label: '对策建议无“零成本投入实现 100% 满意或业绩翻倍”等失真收益承诺',
    advice:
      '对策与落地试行方案须给出可核验的增量预算边界、预期边际提升区间（如 30 天转化率提升 8–12 个百分点）及止损回退红线；严禁拍脑袋宣称“零成本 / 零预算撬动 100% 满意度”或“短期销量直接翻倍”等违背常识的夸张投资回报承诺。',
  },
];

export const PSYCHOMETRIC_SPATIAL_BACKEND_PARITY: Readonly<
  Record<PsychometricSpatialId, PsychometricSpatialBackendId>
> = {
  semMissingAveOrDiscriminant: 'sem_missing_ave_or_fornell_larcker',
  spatialClaimWithoutMoran: 'spatial_spillover_without_moran_test',
  unrealisticZeroCostRoi: 'unrealistic_zero_cost_roi_claim',
};

const SEM_CFA_TOPIC_RE =
  /结构方程|\bSEM\b|验证性因子|\bCFA\b|验证性测量|(?:潜变量|多因子)[^。；\n]{0,16}(?:测量模型|路径模型)|(?:(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取|聚合效度|聚敛效度|收敛效度|区分效度|判别效度|组合信度|复合信度)|(?:\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z]))/iu;
const SEM_CFA_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|切勿|不能|防止|不采用|未采用|未来(?:研究)?可[^。；\n]{0,16}引入)[^。；\n]{0,36}(?:漏报|省略|缺失|跳过|(?<![A-Za-z])AVE(?![A-Za-z])\s*[<＜]\s*0\.5|(?<![A-Za-z])HTMT(?![A-Za-z])\s*[>＞≥=]\s*0\.(?:85|9)|区分效度失效|判别效度失效|效度不达标|强行建模|结构方程|\bSEM\b|\bCFA\b)/iu;
const SEM_CONVERGENT_EVIDENCE_RE =
  /(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取(?:出?量|值)?|聚敛效度|聚合效度|收敛效度|组合信度|复合信度|\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z])/iu;
const SEM_REMEDY_RE =
  /(?:剔除(?:低载荷|交叉载荷|不达标|异常)?题项后|删题(?:净化|修正|重估)?后|删减低载荷题项后|合并(?:共线|高度相关|重叠|同质)?(?:潜变量|构念|因子|维度)|故予(?:剔除|舍弃|删除|合并)|不予纳入(?:结构|路径)?模型|重构测量模型后|(?:剔除|删去|删除|合并|归并|重构|修正后|调整后|纯化后|净化后)[^。；\n]{0,36}(?:低载荷|共线(?:潜变量|构念)|(?<![A-Za-z])AVE(?![A-Za-z])\s*(?:=|为|达|升至|>|＞|≥|>=)\s*0\.(?:[5-9]\d*)|(?<![A-Za-z])HTMT(?![A-Za-z])\s*(?:=|为|降至|<|＜)\s*0\.(?:[0-7]\d*|8[0-4])))/iu;

const SPATIAL_CLAIM_TOPIC_RE =
  /空间溢出|空间自相关|空间(?:正|负)?相关|区域空间集聚|空间集聚|空间聚集|空间传染|空间扩散|空间辐射|空间依赖|空间滞后|空间误差(?:模型|回归)|空间杜宾|\bMoran[’'′]?s?\s*I\b|莫兰(?:指数|散点|检验)|\bGeary[’'′]?s?\s*C\b|\bLISA\b|(?:高[-—–]高|低[-—–]低)(?:空间)?集聚/iu;
const SPATIAL_NEG_OR_OUTLOOK_RE =
  /(?:严禁|禁止|不得|不可|不宜|避免|切勿|不能|未检出|不存在|未发现|无显著|不构成|不讨论|未纳入|不涉及|不作|不做|无法检验|未采集(?:地理|经纬度)|缺乏(?:地理|空间)坐标|未来(?:研究)?[^。；\n]{0,28}|后续(?:研究|阶段|追踪)?[^。；\n]{0,28}|研究展望[^。；\n]{0,28}|展望部分[^。；\n]{0,28}|有待后续[^。；\n]{0,28}|研究局限[^。；\n]{0,28}|局限[^。；\n]{0,24}未采集地理)[^。；\n]{0,38}(?:空间溢出|空间自相关|空间集聚|空间聚集|空间滞后|空间杜宾|空间计量|\bMoran[’'′]?s?\s*I\b|Moran|莫兰)/iu;
const SPATIAL_TEST_EVIDENCE_RE =
  /\bMoran[’'′]?s?\s*I\b|莫兰(?:指数|散点|检验)|全局莫兰|局部莫兰|\bGeary[’'′]?s?\s*C\b|吉尔里\s*C?|\bGetis[-—–_\s]*Ord\b|(?<![A-Za-z])LISA(?![A-Za-z])|空间权重矩阵|反距离权重|邻接权重矩阵|\bLM[-_\s]*(?:lag|error)\b/iu;

const ROI_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|摒弃|拒绝|防范|不可能|并非|绝非|不作|不做|警惕)[^。；\n]{0,36}(?:零成本|0\s*成本|零预算|0\s*预算|零投入|零经费|不花一分钱|拍脑袋|100(?:\.0+)?\s*[%％]|百分之百|翻倍|翻番|暴涨|夸张(?:收益|\s*ROI)|失真(?:收益|承诺))/iu;

export type PsychometricSpatialCheck = {
  id: PsychometricSpatialId;
  backendRuleId: PsychometricSpatialBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'writing';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type PsychometricSpatialAuditResult = {
  clean: boolean;
  checks: PsychometricSpatialCheck[];
  failedIds: PsychometricSpatialId[];
  failedBackendRuleIds: PsychometricSpatialBackendId[];
};

export function auditPsychometricSpatialAndRoiPitfalls(
  input: EditorContent | string,
): PsychometricSpatialAuditResult {
  const normalizedSections =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、效度、空间检验与落地建议', body: input, source: '' }]
      : (input?.report ?? []);

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = (section?.blocks ?? [])
      .map(b => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean);
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const allAnalysisSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = allAnalysisSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawResultList: readonly Record<string, unknown>[] =
    typeof input === 'object' && input !== null
      ? Array.isArray((input as EditorContent).quality?.results)
        ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
        : Array.isArray((input as unknown as { results?: unknown }).results)
          ? ((input as unknown as { results: readonly Record<string, unknown>[] }).results)
          : []
      : [];
  const allResultsText = rawResultList
    .map(
      r =>
        `${String(r?.title ?? '')} ${Array.isArray(r?.headers) ? r.headers.join(' ') : ''} ${Array.isArray(r?.rows) ? r.rows.map(row => (Array.isArray(row) ? row.join(' ') : '')).join(' ') : ''} ${String(r?.interpretation ?? '')}`,
    )
    .join(' ');

  // 1. semMissingAveOrDiscriminant
  const semViolations: string[] = [];
  let structuredSemMentioned = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const title = typeof res.title === 'string' ? res.title : '潜变量效度表';
    const methodAndTitle = `${method}\n${title}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (
      /(?<![A-Za-z])(?:cfa|sem|ave|htmt)(?![A-Za-z])|psychometric|fornell|验证性因子|结构方程|聚合效度|聚敛效度|区分效度|潜变量信效度/iu.test(
        methodAndTitle,
      )
    ) {
      structuredSemMentioned = true;
      if (
        warnings.some(w =>
          /AVE_BELOW_050|LOW_AVE|CR_BELOW_070|CONVERGENT_VALIDITY_FAILED|FORNELL_LARCKER_VIOLATED|DISCRIMINANT_VALIDITY_FAILED|HTMT_EXCEEDS|HTMT_ABOVE|HTMT_VIOLATED/iu.test(
            w,
          ),
        ) &&
        !SEM_REMEDY_RE.test(fullAnalysisText)
      ) {
        semViolations.push(`${title}：潜变量聚合效度（AVE < 0.50）或区分效度（Fornell-Larcker / HTMT）未达标`);
        continue;
      }
      const toFiniteStatCell = (cell: unknown): number =>
        typeof cell === 'number'
          ? cell
          : typeof cell === 'string' && cell.trim() !== ''
            ? Number(cell)
            : Number.NaN;
      const aveIdx = headers.findIndex(h => /^(?:AVE|平均方差萃取(?:出?量|值)?|(?:聚敛|聚合|收敛)效度\s*AVE)$/iu.test(h.trim()));
      const crIdx = headers.findIndex(h => /^(?:CR|组合信度(?:\s*CR)?|复合信度(?:\s*CR)?)$/iu.test(h.trim()));
      const htmtIdx = headers.findIndex(h => /^(?:(?:最大\s*)?HTMT|异质[-—–_\s]*单质比率(?:\s*HTMT)?)$/iu.test(h.trim()));
      const sqrtAveIdx = headers.findIndex(h => /√\s*AVE|sqrt\s*\(\s*AVE\s*\)|AVE\s*平方根/iu.test(h.trim()));
      const maxCorrIdx = headers.findIndex(h => /最大(?:绝对)?相关|构念(?:间)?相关|^\|?r\|?$/iu.test(h.trim()));
      for (const r of rows) {
        if (!Array.isArray(r) || SEM_REMEDY_RE.test(fullAnalysisText)) continue;
        if (aveIdx >= 0) {
          const aveVal = toFiniteStatCell(r[aveIdx]);
          if (Number.isFinite(aveVal) && aveVal > 0 && aveVal < 0.5) {
            semViolations.push(`${title}：AVE = ${aveVal} < 0.50`);
            break;
          }
        }
        if (crIdx >= 0) {
          const crVal = toFiniteStatCell(r[crIdx]);
          if (Number.isFinite(crVal) && crVal > 0 && crVal < 0.7) {
            semViolations.push(`${title}：CR = ${crVal} < 0.70`);
            break;
          }
        }
        if (htmtIdx >= 0) {
          const htmtVal = toFiniteStatCell(r[htmtIdx]);
          if (Number.isFinite(htmtVal) && htmtVal >= 0.9) {
            semViolations.push(`${title}：HTMT = ${htmtVal} >= 0.90`);
            break;
          }
        }
        if (sqrtAveIdx >= 0 && maxCorrIdx >= 0) {
          const sAve = toFiniteStatCell(r[sqrtAveIdx]);
          const mCorr = toFiniteStatCell(r[maxCorrIdx]);
          if (Number.isFinite(sAve) && Number.isFinite(mCorr) && sAve < Math.abs(mCorr)) {
            semViolations.push(`${title}：√AVE = ${sAve} < |r| = ${Math.abs(mCorr)}`);
            break;
          }
        }
      }
    }
  }

  const semSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!SEM_CFA_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && SEM_CFA_TOPIC_RE.test(c) && !SEM_CFA_NEG_GUARD_RE.test(c));
    return activeClauses.length > 0;
  });

  for (const sec of semSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || SEM_CFA_NEG_GUARD_RE.test(clause)) continue;

      // Strip pre-purification baselines when followed by purified passing values
      const strippedClause = clause.replace(
        /(?:修正前|纯化前|净化前|剔除前|初始(?:测量)?模型)[^，,。；\n]*/gu,
        '',
      );
      if (SEM_REMEDY_RE.test(clause) && !/(?:仍直接|强行|继续沿用)/u.test(clause)) continue;

      // (a) Explicit omission of AVE/CR or Fornell-Larcker/HTMT discriminant validity
      const explicitMissingValidity =
        /(?:未做|未开展|未进行|未报告|未汇报|未测算|漏报|省略(?:了)?|缺少|缺失|跳过|忽略|未检验|未核验|未计算)[^。；\n]{0,24}(?:聚合效度|聚敛效度|收敛效度|区分效度|判别效度|(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取|组合信度|复合信度|\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z]))/iu.test(
          strippedClause,
        );
      if (explicitMissingValidity) {
        semViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) AVE < 0.50 or Composite Reliability CR < 0.70 unremedied (supports slash/dunhao lists)
      let hitLowAveOrCr = false;
      for (const mAve of strippedClause.matchAll(
        /(?:平均方差萃取(?:出?量|值)?|(?:聚敛|聚合|收敛)效度\s*(?:\$\s*\\mathrm\{)?AVE\}?\$?|(?<![A-Za-z])AVE(?![A-Za-z])\}?\$?)[^，,。；\n]{0,18}?(?:仅为|仅|低至|分别为|分别|=|≈|:|：|为|<|＜)\s*(0\.\d+(?:\s*[/、]\s*0\.\d+)*)/giu,
      )) {
        const aveNums = [...mAve[1].matchAll(/0\.\d+/gu)].map(n => Number(n[0]));
        if (aveNums.some(v => v > 0 && v < 0.5)) {
          hitLowAveOrCr = true;
          break;
        }
      }
      if (!hitLowAveOrCr) {
        for (const mCr of strippedClause.matchAll(
          /(?:组合信度|复合信度|建构信度)(?:\s*(?:\$\s*\\mathrm\{)?CR\}?\$?)?[^，,。；\n]{0,14}?(?:仅为|仅|低至|分别为|分别|=|≈|:|：|为|<|＜)\s*(0\.\d+(?:\s*[/、]\s*0\.\d+)*)/giu,
        )) {
          const crNums = [...mCr[1].matchAll(/0\.\d+/gu)].map(n => Number(n[0]));
          if (crNums.some(v => v > 0 && v < 0.7)) {
            hitLowAveOrCr = true;
            break;
          }
        }
      }
      if (hitLowAveOrCr) {
        semViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) HTMT >= 0.90 OR √AVE < |r| Fornell-Larcker failure unremedied
      const failedDiscriminant =
        /(?<![A-Za-z])HTMT(?![A-Za-z])\}?\$?[^，,。；\n]{0,22}?(?:高达|达到|达|升至|为|=|≈|>|＞|≥|>=|超|超过)\s*(?:0\.9\d*|1(?:\.\d+)?)(?![0-9])/iu.test(
          strippedClause,
        ) ||
        /(?:AVE\s*的?平方根|√\s*AVE|\\sqrt\{[^{}]*AVE[^{}]*\}|sqrt\s*\(\s*AVE\s*\))[^，。；\n]{0,26}(?:小于|低于|<|＜|不及)[^，。；\n]{0,26}(?:相关系数|潜变量相关|构念相关|\|r\|)/iu.test(
          strippedClause,
        ) ||
        /(?:潜变量|构念|因子|维度)(?:间|之间)?(?:最大)?相关系数[^，。；\n]{0,26}(?:大于|高于|超过|>|＞)[^，。；\n]{0,26}(?:AVE\s*的?平方根|√\s*AVE|\\sqrt\{[^{}]*AVE[^{}]*\}|sqrt\s*\(\s*AVE\s*\))/iu.test(
          strippedClause,
        ) ||
        /(?:未通过|违背|违反|不满足|缺乏)[^。；\n]{0,20}(?:区分效度|判别效度|\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z]))/iu.test(
          strippedClause,
        ) ||
        /(?:\bFornell[-—–_\s]*Larcker\b|区分效度|判别效度)(?:检验|准则|核验)?[^，。；\n]{0,16}(?:未通过|不成立|失效|不满足|未达标)/iu.test(
          strippedClause,
        );
      if (failedDiscriminant) {
        semViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (d) Substantive multi-construct / latent CFA/SEM model fitted while completely omitting
    //     AVE / convergent validity across the entire report & snapshots
    const cleanSecSem = secProbe
      .replace(new RegExp(SEM_CFA_NEG_GUARD_RE.source, 'giu'), ' ')
      .replace(
        /(?:未做|未开展|未进行|未报告|未汇报|未测算|漏报|省略(?:了)?|缺少|缺失|跳过|忽略|未检验|未核验|未计算)[^。；\n]{0,24}(?:聚合效度|聚敛效度|收敛效度|区分效度|判别效度|(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取|组合信度|复合信度|\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z]))/giu,
        ' ',
      );
    const cleanFullSem = fullAnalysisText
      .replace(new RegExp(SEM_CFA_NEG_GUARD_RE.source, 'giu'), ' ')
      .replace(
        /(?:未做|未开展|未进行|未报告|未汇报|未测算|漏报|省略(?:了)?|缺少|缺失|跳过|忽略|未检验|未核验|未计算)[^。；\n]{0,24}(?:聚合效度|聚敛效度|收敛效度|区分效度|判别效度|(?<![A-Za-z])AVE(?![A-Za-z])|平均方差萃取|组合信度|复合信度|\bFornell[-—–_\s]*Larcker\b|(?<![A-Za-z])HTMT(?![A-Za-z]))/giu,
        ' ',
      );
    const fitsSubstantiveSemOrCfa =
      /(?:构建|建立|拟合|运行|采用|开展|围绕)[^。；\n]{0,28}(?:(?:多潜变量|多构念|多维潜变量|潜变量|[2-9二三四五六七八九]\s*(?:个|项|大|维)?(?:潜变量|潜在构念|潜因子)|[2-9二三四五六七八九]\s*因子)[^。；\n]{0,24}(?:验证性因子|结构方程|\bCFA\b|\bSEM\b|测量模型)|(?:验证性因子|\bCFA\b)[^。；\n]{0,36}(?:路径系数|标准化路径|\bRMSEA\b|\bCFI\b|\bTLI\b|\bSRMR\b))|(?:(?:多潜变量|多构念|多维潜变量|潜变量|[2-9二三四五六七八九]\s*因子)(?:验证性因子|结构方程|\bCFA\b|\bSEM\b)(?:模型|分析|路径))/iu.test(
        cleanSecSem,
      );
    if (
      semViolations.length === 0 &&
      fitsSubstantiveSemOrCfa &&
      !SEM_CONVERGENT_EVIDENCE_RE.test(cleanFullSem) &&
      !SEM_CONVERGENT_EVIDENCE_RE.test(allResultsText) &&
      !structuredSemMentioned
    ) {
      semViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 2. spatialClaimWithoutMoran
  const spatialViolations: string[] = [];
  let structuredSpatialMentioned = false;
  let structuredSpatialHasMoran = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '空间结果表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/spatial|moran|lisa|空间溢出|空间滞后|空间杜宾|空间误差|空间集聚|空间自相关/iu.test(methodAndTitle)) {
      structuredSpatialMentioned = true;
      const hasMoranColOrTitle =
        SPATIAL_TEST_EVIDENCE_RE.test(methodAndTitle) || headers.some(h => SPATIAL_TEST_EVIDENCE_RE.test(h));
      if (hasMoranColOrTitle) structuredSpatialHasMoran = true;
      if (
        warnings.some(w =>
          /SPATIAL_WITHOUT_MORAN|MISSING_MORAN_TEST|MORAN_NOT_SIGNIFICANT_OVERCLAIMED|MORAN_NOT_SIGNIFICANT_SPILLOVER_SPIN|SPATIAL_UNVERIFIED/iu.test(
            w,
          ),
        ) ||
        (!hasMoranColOrTitle && !SPATIAL_TEST_EVIDENCE_RE.test(fullAnalysisText))
      ) {
        spatialViolations.push(`${displayTitle}：缺少全局 Moran's I 或 LISA 空间自相关统计检验支撑`);
      }
    }
  }

  const spatialSections = allAnalysisSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!SPATIAL_CLAIM_TOPIC_RE.test(probe)) return false;
    const activeClauses = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && SPATIAL_CLAIM_TOPIC_RE.test(c) && !SPATIAL_NEG_OR_OUTLOOK_RE.test(c));
    return activeClauses.length > 0;
  });

  const bodyOnlySpatialText = allAnalysisSections
    .filter(s => s.part === 'body')
    .map(s => `${s.title}\n${s.text}`)
    .join('\n');
  const cleanFullSpatialProbe = (bodyOnlySpatialText || fullAnalysisText)
    .replace(new RegExp(SPATIAL_NEG_OR_OUTLOOK_RE.source, 'giu'), ' ')
    .replace(
      /(?:未做|未开展|未进行|未报告|未计算|未执行|漏报|省略(?:了)?|缺少|缺失|缺乏|跳过|未检验|未构建)[^。；\n]{0,24}(?:\bMoran[’'′]?s?\s*I\b|莫兰(?:指数|检验)|\bGeary[’'′]?s?\s*C\b|吉尔里|(?<![A-Za-z])LISA(?![A-Za-z])|空间自相关检验|空间权重矩阵)/giu,
      ' ',
    );

  const hasGlobalSpatialTest =
    SPATIAL_TEST_EVIDENCE_RE.test(cleanFullSpatialProbe) ||
    SPATIAL_TEST_EVIDENCE_RE.test(allResultsText) ||
    structuredSpatialHasMoran;

  for (const sec of spatialSections) {
    const secProbe = SPATIAL_CLAIM_TOPIC_RE.test(sec.text) ? sec.text : `${sec.title}\n${sec.text}`;
    const cleanSecSpatial = secProbe.replace(new RegExp(SPATIAL_NEG_OR_OUTLOOK_RE.source, 'giu'), ' ');
    if (!SPATIAL_CLAIM_TOPIC_RE.test(cleanSecSpatial)) continue;
    if (/局限|展望/u.test(sec.title) && /(?:未来|后续|进一步|有待)/u.test(sec.text)) continue;

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || SPATIAL_NEG_OR_OUTLOOK_RE.test(clause)) continue;

      // (a) Explicit confession of omitting Moran's I / Geary's C / spatial weights matrix
      const explicitMissingMoran =
        /(?:未做|未开展|未进行|未报告|未计算|未执行|漏报|省略(?:了)?|缺少|缺失|缺乏|跳过|未检验|未构建)[^。；\n]{0,24}(?:全局\s*|局部\s*)?(?:\bMoran[’'′]?s?\s*I\b|莫兰(?:指数|检验)|\bGeary[’'′]?s?\s*C\b|吉尔里|(?<![A-Za-z])LISA(?![A-Za-z])|空间自相关检验|空间权重矩阵)/iu.test(
          clause,
        );
      if (explicitMissingMoran) {
        spatialViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Non-significant Moran's I (p >= 0.05 or explicit 不显著) spun as proving significant spatial clustering/spillover
      const hasHonestRandomnessGuard =
        /(?:未拒绝|不拒绝|接受)[^。；\n]{0,18}(?:空间随机|原假设|零假设)|(?:不宜|不可|不得|不能|切勿|严禁|禁止|无法|不足以|并未|未发现|不存在)[^。；\n]{0,24}(?:空间溢出|空间集聚|空间聚集|空间自相关)/iu.test(
          clause,
        );
      const moranNonSigSpin =
        !hasHonestRandomnessGuard &&
        /(?:\bMoran[’'′]?s?\s*I\b|莫兰指数)[^。；\n]{0,36}(?:\bp\s*(?:=|:|：|≈|>|＞|≥|>=)\s*0\.(?:0[5-9]|[1-9]\d*)(?![0-9])|不显著|未通过显著性)[^。；\n]{0,32}(?<!不|未|无|非|勿|宜|禁)(?:证实|表明|说明|提示|存在|呈现|表现出|具有)(?:显著|强烈|明显|正向|负向){0,2}(?:的)?(?:空间溢出|空间集聚|空间聚集|空间正?自相关|区域空间集聚)/iu.test(
          clause,
        );
      if (moranNonSigSpin) {
        spatialViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (c) Asserting empirical spatial spillover / spatial autocorrelation / spatial lag/error/Durbin / regional clustering
    //     without any Moran's I / Geary's C / LISA spatial test anywhere in the report
    if (sec.part === 'abstract' && bodyOnlySpatialText !== '' && !/(?:存在|呈现|发现|具有|证实)/u.test(sec.text)) {
      continue;
    }
    const assertsEmpiricalSpatialEffect =
      /(?:存在|呈现|表现出|具有|检出|证实|形成|揭示|构建|拟合|采用)[^。；\n]{0,24}(?:显著|明显|强烈|正向|负向){0,2}(?:的)?(?:空间溢出(?:效应|作用|机制|特征)?|空间(?:正|负)?自相关(?!检验|测试|诊断|方法)(?:性|效应|特征|格局)?|空间依赖(?:性|效应)|空间滞后(?:效应|模型|项|回归)|空间误差(?:模型|回归)|空间杜宾(?:模型|回归)|区域空间集聚|空间集聚(?:效应|格局|特征)|空间聚集(?:效应|格局|特征)|空间传染效应|(?:高[-—–]高|低[-—–]低)(?:空间)?集聚)|(?:空间溢出(?:效应|作用|机制)|空间自相关(?!检验|测试|诊断|方法)|空间滞后(?:效应|模型|回归)|空间误差(?:模型|回归)|空间杜宾(?:模型|回归)|(?:跨区域|省域|市域|县域|街镇|城区|邻近(?:区域|社区|街道|区县))(?:正向|负向)?空间(?:集聚|聚集|传染|扩散|辐射)(?:效应|特征|格局|态势))/iu.test(
        cleanSecSpatial,
      );
    const localOrGlobalTestPresent =
      sec.part === 'abstract' && bodyOnlySpatialText === ''
        ? SPATIAL_TEST_EVIDENCE_RE.test(cleanSecSpatial) || hasGlobalSpatialTest
        : hasGlobalSpatialTest;
    if (spatialViolations.length === 0 && assertsEmpiricalSpatialEffect && !localOrGlobalTestPresent) {
      spatialViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 3. unrealisticZeroCostRoi
  const roiViolations: string[] = [];
  let roiMentioned = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawRoiTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayRoiTitle = rawRoiTitle || '对策预算表';
    const methodAndTitle = `${method}\n${rawRoiTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    if (/roi|投入产出|对策预算|政策收益|action[-_\s]*plan/iu.test(methodAndTitle) && headers.length > 0) {
      const costIdx = headers.findIndex(h => /成本|预算|投入|经费|cost|budget/iu.test(h));
      const gainIdx = headers.findIndex(h => /预期(?:收益|效果|提升)|目标|roi|回报/iu.test(h));
      if (costIdx >= 0 && gainIdx >= 0) {
        roiMentioned = true;
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          const costStr = String(r[costIdx] ?? '').trim();
          const gainStr = String(r[gainIdx] ?? '').trim();
          const isZeroCost = /^(?:0(?:\.0+)?(?:\s*元|\s*万元)?|零成本|零预算|零投入)$/u.test(costStr);
          const isMiracleGain = /100(?:\.0+)?\s*[%％]|百分之百|翻倍|翻番|暴涨|∞/u.test(gainStr);
          if (isZeroCost && isMiracleGain) {
            roiViolations.push(`${displayRoiTitle}：预算“${costStr}”承诺“${gainStr}”`);
            break;
          }
        }
      }
    }
  }

  for (const sec of allAnalysisSections) {
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      if (ROI_NEG_GUARD_RE.test(clause)) {
        roiMentioned = true;
        continue;
      }

      // (a) Zero-cost / zero-budget magic-bullet claims promising measurable business/satisfaction leaps (both orders)
      const zeroCostMagicClaim =
        /(?:零成本|0\s*成本|零预算|0\s*预算|零投入|0\s*投入|零经费|零资金投入|无需(?:任何|额外)?(?:资金|成本|预算|经费|费用|投入)|不花一分钱|不增加(?:一分钱|任何)(?:预算|投入|成本)?|无任何成本)[^。；\n]{0,44}(?:即可|便能|就能|实现|达成|撬动|带来|拉动|驱动|促使|换取|确保|保证|承诺|直接|迅速|立竿见影)?[^。；\n]{0,28}(?:100(?:\.0+)?\s*[%％]|百分之百|满意(?:度|率)?|转化(?:率)?|复购(?:率)?|留存(?:率)?|普及(?:率)?|采纳(?:率)?|营收|销量|销售额|业绩|客流|订单量?|利润|收益|增长|翻倍|翻番|翻两番|暴涨|激增|倍增|零差评|零投诉|零流失|\d{2,3}(?:\.\d+)?\s*[%％])/u.test(
          clause,
        ) ||
        /(?:实现|达成|确保|保证|承诺)[^。；\n]{0,24}(?:100(?:\.0+)?\s*[%％]\s*(?:满意|转化|复购|留存)|(?:业绩|营收|销量|利润|客流|复购率?|转化率?)(?:翻倍|翻番|暴涨))[^。；\n]{0,24}(?:零成本|0\s*成本|零预算|0\s*预算|零投入|无需(?:任何)?(?:成本|预算|投入))/u.test(
          clause,
        );

      // (b) Guaranteed 100% subjective satisfaction / conversion / repurchase / zero-complaint promises
      //     (carefully exempting operational compliance metrics like "100% 事前明示率 / 公示率 / 覆盖核验")
      const guaranteed100PctOutcome =
        /(?:实现|达到|达成|确保|保证|承诺|提升至|升至|冲上)[^，。；\n]{0,18}(?:100(?:\.0+)?\s*[%％]|百分之百)\s*(?:的)?\s*(?!(?:事前)?明示率|公示率|知晓率|覆盖率|核验率|回收率|有效率|完答率|抽检率)[\u4e00-\u9fa5]{0,10}?(?:满意(?:度|率)?|复购(?:转化|率)?|转化(?:率)?|留存(?:率)?|续订(?:率)?|采纳(?:率)?|购买意愿|零差评|零投诉|零流失)/u.test(
          clause,
        ) ||
        /(?:受访者|用户|顾客|居民|消费者|客户|老年用户|长者)?(?:满意度|满意率|复购率|复购转化|转化率|留存率|续订率)[^。；\n]{0,14}(?:达到|实现|升至|确保|保证|承诺|高达)\s*(?:100(?:\.0+)?\s*[%％]|百分之百)/u.test(
          clause,
        );

      // (c) Instant doubling / multi-fold revenue surge or absurd > 1000% / >= 20x / >= 50:1 guaranteed ROI claims
      const absurdDoublingOrRoi =
        /(?:零成本|0\s*成本|低成本|短期内|一个月内|单月内|30\s*天内|立竿见影|保守预计|必将|立刻|迅速)[^。；\n]{0,26}(?:使|令|让|实现|带动)?[^。；\n]{0,18}(?:营收|销量|销售额|业绩|利润|客流|市场份额|复购率)(?:直接|迅速|立刻)?(?:翻倍|翻番|翻两番|暴增\s*[1-9]\d{2,}\s*[%％]|激增\s*[1-9]\d{2,}\s*[%％])/u.test(
          clause,
        ) ||
        /(?:(?<![A-Za-z])ROI(?![A-Za-z])|投资回报率|投入产出比|回报率)[^，,。；\n]{0,18}(?:高达|达到|超过|超|突破|达|=|:|：|>|＞|≥|>=|为)\s*(?:[2-9]\d\s*(?:倍|[:：]\s*1\b)|\d{3,}\s*(?:倍|[:：]\s*1\b)|[1-9]\d{3,}(?:\.\d+)?\s*[%％])/iu.test(
          clause,
        );

      if (zeroCostMagicClaim || guaranteed100PctOutcome || absurdDoublingOrRoi) {
        roiMentioned = true;
        roiViolations.push(`${sec.title}：${clause}`);
      } else if (/止损|ROI|投入产出比|预算|边际成本|成本增速|成本增幅/iu.test(clause)) {
        roiMentioned = true;
      }
    }
  }

  const outcomes: Readonly<
    Record<PsychometricSpatialId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    semMissingAveOrDiscriminant: {
      mentioned: semSections.length > 0 || structuredSemMentioned,
      violated: semViolations.length > 0,
      hits: semViolations,
    },
    spatialClaimWithoutMoran: {
      mentioned: spatialSections.length > 0 || structuredSpatialMentioned,
      violated: spatialViolations.length > 0,
      hits: spatialViolations,
    },
    unrealisticZeroCostRoi: {
      mentioned: roiMentioned,
      violated: roiViolations.length > 0,
      hits: roiViolations,
    },
  };

  const checks: PsychometricSpatialCheck[] = PSYCHOMETRIC_SPATIAL_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



export const ROBUSTNESS_AND_REHEARSAL_IDS = [
  'robustness_sensitivity_check_reported',
  'subgroup_interaction_no_cherry_picking',
  'defense_rehearsal_pacing_anchored',
] as const;
export type RobustnessAndRehearsalId = (typeof ROBUSTNESS_AND_REHEARSAL_IDS)[number];
export type RobustnessAndRehearsalBackendId =
  | 'unverified_robustness_claim'
  | 'cherry_picked_subgroup_p_hacking'
  | 'overstuffed_roadshow_slide_wall_of_text';

export type RobustnessAndRehearsalRuleSpec = {
  id: RobustnessAndRehearsalId;
  backendRuleId: RobustnessAndRehearsalBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'delivery';
  label: string;
  advice: string;
};

export const ROBUSTNESS_AND_REHEARSAL_SPECS: readonly RobustnessAndRehearsalRuleSpec[] = [
  {
    id: 'robustness_sensitivity_check_reported',
    backendRuleId: 'unverified_robustness_claim',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '稳健性与遗漏混淆论断具备缩尾、Oster 边界或多规格核验支撑',
    advice:
      '宣称“核心结论高度稳健”、“不受遗漏变量或极端值干扰”或“通过稳健性检验”时，须同步报告 1%–99% 双侧缩尾（Winsorize）、子样本剔除、替代模型规格或 Oster (2019) 未观测混淆偏误边界（确保 |δ*| >= 1.00）等具体敏感性核验结果；严禁空喊结论高度稳健却无任何稳健性实证支撑，亦不得在 |δ*| < 1.00 时粉饰为不受遗漏变量影响。',
  },
  {
    id: 'subgroup_interaction_no_cherry_picking',
    backendRuleId: 'cherry_picked_subgroup_p_hacking',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '异质性分析完整呈现互补子群对照并附跨组交互显著性检验',
    advice:
      '开展分群或亚组异质性分析时，须并列呈现全部互补子群（如青年组与中老年组、城区与县域）的样本量、效应量与置信区间，并通过乘积交互项检验（p_interaction）确认组间斜率差异显著性；严禁孤立挑选单一显著子群报喜（隐瞒不显著互补组），或仅凭“甲组显著而乙组不显著”直接断言存在显著组间异质性。',
  },
  {
    id: 'defense_rehearsal_pacing_anchored',
    backendRuleId: 'overstuffed_roadshow_slide_wall_of_text',
    dimension: 'structure',
    advisorId: 'delivery',
    label: '路演幻灯片与 600 秒陈述手卡字数克制、配速均衡且锚定量化证据',
    advice:
      '全国总决赛 10 分钟（600 秒）现场陈述与 10 页路演幻灯片须恪守“一页一核心论断 + 数据图表锚点”，单页幻灯片正文宜精炼在 120 字以内（严禁单页堆砌超过 250 字的超长文字墙），逐页口播语速宜控制在 210–240 字/分钟舒适区（避免超过 260 字/分钟严重超速抢词或缺失样本量、效应量与显著性等量化锚点）。',
  },
];

export const ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY: Readonly<
  Record<RobustnessAndRehearsalId, RobustnessAndRehearsalBackendId>
> = {
  robustness_sensitivity_check_reported: 'unverified_robustness_claim',
  subgroup_interaction_no_cherry_picking: 'cherry_picked_subgroup_p_hacking',
  defense_rehearsal_pacing_anchored: 'overstuffed_roadshow_slide_wall_of_text',
};
export const ROBUSTNESS_REHEARSAL_BACKEND_PARITY = ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY;

const ROBUSTNESS_TOPIC_RE =
  /稳健性(?:检验|分析|测试|核验|复核|验证|考量)?|\bOster\b|未观测混淆|遗漏变量(?:偏误|敏感性|干扰|影响)|样本选择偏误|模型设定偏误|缩尾|\bWinsor\w*\b|极端值干扰|离群值干扰|异常值干扰|(?:核心|实证|回归|估计|研究|模型|基准)(?:结论|结果|系数|效应)[^。；\n]{0,18}(?:高度|极为|极其|十分|非常|完全)?稳健|(?:经|通过)(?:稳健性|敏感性)(?:检验|核验|测试)/iu;
const ROBUSTNESS_NEG_OR_OUTLOOK_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|不能断言|并未排除|尚不能排除|难以完全排除|仍可能受|受限于横截面未能排除|防止|不宜|尚未开展|未来(?:研究)?可[^。；\n]{0,22}(?:引入|补充|开展)|后续(?:研究)?可[^。；\n]{0,22}(?:引入|补充|开展)|模拟数据不能当作)[^。；\n]{0,38}(?:空喊稳健|高度稳健|未做稳健性|稳健性检验|\bOster\b|未观测混淆|缩尾|遗漏变量|极端值)/iu;
const ROBUSTNESS_CONCRETE_EVIDENCE_RE =
  /缩尾|\bWinsor(?:ize|izing|ization)?\b|截尾|剔除(?:极端|异常|离群|过短|过长|最快|最慢|首尾)|高注意力净样本|高信度子样本|子样本(?:稳健|替换|复核|回归|重估|对照)|(?<![A-Za-z])Oster(?![A-Za-z])|(?:击穿|选择比)(?:阈值)?\s*\|?\s*(?:δ|\\delta|delta)|\|?\s*(?:δ\s*\*|\\delta\s*\*|delta\s*\*)\s*\|?|\bR_?\{?max\}?\b|未观测混淆(?:边界|选择比|阈值)|\bRosenbaum\b|替换(?:因变量|被解释变量|自变量|核心解释变量|核心变量|解释变量|测量指标|代理变量|度量|模型|规格|估计方法)|更换(?:计量模型|估计方法|被解释变量|解释变量)|变换(?:模型|估计方法|样本|窗口)|分位数(?:中位)?(?:稳健|回归)|中位数回归|安慰剂(?:检验|回归)|倾向得分匹配|\bPSM\b|工具变量|\b2SLS\b|双重差分|\bDID\b|多规格(?:稳健|对照|回归)|四规格(?:稳健|对照|矩阵)/iu;
const ROBUSTNESS_STRONG_CLAIM_RE =
  /(?:核心|实证|回归|估计|研究|模型|基准|主|上述)(?:结论|结果|系数|效应)[^，。；\n]{0,24}(?:高度稳健|极其稳健|极为稳健|非常稳健|十分稳健|完全稳健|极具稳健性|具有(?:强|很强|较强|极高|良好)的?稳健性|经受(?:住)?了?(?:严格)?稳健性(?:检验|考验)|依然高度稳健)|(?:不受|完全不受|免受|完全排除(?:了)?|彻底排除(?:了)?|足以抵御)[^，。；\n]{0,24}(?:未观测混淆|遗漏变量(?:偏误)?|内生遗漏|极端值|异常值|离群值|样本选择(?:偏误)?|模型设定(?:偏误)?)[^。；\n]{0,16}(?:干扰|影响|偏误|冲击)|(?:已通过|通过了|经受了)[^。；\n]{0,18}(?:全面|严格|系统|多重|一系列)?稳健性(?:与敏感性)?检验|(?:经|通过)(?:稳健性|敏感性)(?:检验|核验|测试)[^。；\n]{0,28}(?:结论|结果|系数|方向)(?:依然|保持|仍然|高度){0,2}(?:稳健|成立|显著|不变|一致)/iu;
const ROBUSTNESS_FRAGILE_ACK_RE =
  /(?:对[^。；\n]{0,14}(?:未观测混淆|遗漏变量)较为敏感|较为脆弱|不够稳健|未通过稳健性|未能通过\s*Oster|未达\s*1|低于\s*1(?:\.0+)?[^。；\n]{0,18}(?:审慎|谨慎|脆弱|不足以|仍需警惕|不能排除)|(?<!不|免)受未观测混淆影响|难以排除遗漏变量|有待进一步核验)/iu;

const SUBGROUP_TOPIC_RE =
  /异质性(?:分析|检验|回归|考察|探讨|效应)?|分(?:子群|亚组|样本|群体|组)(?:回归|分析|检验|估计|比较)|子样本异质性|反复(?:切分|尝试|筛选|穷举)(?:子样本|子群|分组)|仅凭单一(?:显著)?(?:子群|子样本)|跨组(?:差异|交互|比较)|组间(?:交互项|系数差异)|\bp_?\{?interaction\}?\b|\bChow\b\s*检验|\bSUEST\b|子群报喜/iu;
const SUBGROUP_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|防范|摒弃)[^。；\n]{0,38}(?:挑(?:选)?显著子群|单一(?:显著)?子群|选择性汇报|报喜不报忧|隐瞒不显著|缺失交互|忽略组间交互|\bp[-_\s]*hacking\b)/iu;
const SUBGROUP_INTERACTION_EVIDENCE_RE =
  /\bp_?\{?interaction\}?\b|跨组交互|组间交互|交互项(?:检验|显著性|系数)?|组间(?:斜率|系数)差异(?:检验)?|\bChow\b\s*检验|似无相关|\bSUEST\b|费舍尔(?:组合)?(?:置换|检验)/iu;

const REHEARSAL_SLIDE_TOPIC_RE =
  /路演|幻灯片|\bPPT\b|\bSlide\s*\d+\b|现场陈述|答辩陈述|陈述(?:讲稿|手卡|配速|总时长)|演示文稿|逐页讲稿|第\s*(?:[1-9]|10|[一二三四五六七八九十])\s*页\s*[（(]?\s*(?:路演|幻灯片|PPT)/iu;
const REHEARSAL_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|避免|杜绝|切勿|不能|防止|克服|切忌)[^。；\n]{0,36}(?:文字墙|大段文字|堆砌文字|超长文字|照搬正文|超速抢词|超时|缺失量化锚点)/iu;

export type RobustnessAndRehearsalCheck = {
  id: RobustnessAndRehearsalId;
  backendRuleId: RobustnessAndRehearsalBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'delivery';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type RobustnessAndRehearsalAuditResult = {
  clean: boolean;
  checks: RobustnessAndRehearsalCheck[];
  failedIds: RobustnessAndRehearsalId[];
  failedBackendRuleIds: RobustnessAndRehearsalBackendId[];
};

export function auditRobustnessAndRehearsalPitfalls(
  input: EditorContent | string,
): RobustnessAndRehearsalAuditResult {
  const normalizedSections =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '六、稳健性、异质性与路演陈述核验', body: input, source: '' }]
      : (input?.report ?? []);

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = (section?.blocks ?? [])
      .map(b => (typeof b?.text === 'string' ? b.text : ''))
      .filter(Boolean);
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const allAnalysisSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract' || /路演|幻灯片|陈述|手卡/u.test(s.title)) && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const bodyAndAbstractSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = bodyAndAbstractSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawResultList: readonly Record<string, unknown>[] =
    typeof input === 'object' && input !== null
      ? Array.isArray((input as EditorContent).quality?.results)
        ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
        : Array.isArray((input as unknown as { results?: unknown }).results)
          ? ((input as unknown as { results: readonly Record<string, unknown>[] }).results)
          : []
      : [];
  const allResultsText = rawResultList
    .map(
      r =>
        `${String(r?.method ?? '')} ${String(r?.title ?? '')} ${Array.isArray(r?.headers) ? r.headers.join(' ') : ''} ${Array.isArray(r?.rows) ? r.rows.map(row => (Array.isArray(row) ? row.join(' ') : '')).join(' ') : ''} ${String(r?.interpretation ?? '')}`,
    )
    .join(' ');

  const toFiniteCell = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/\|$/u, ''))
        : Number.NaN;

  // 1. robustness_sensitivity_check_reported
  const robViolations: string[] = [];
  let structuredRobMentioned = false;
  let structuredRobVerified = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '稳健性检验表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/oster|winsor|robustness|sensitivity|稳健性|敏感性|未观测混淆|遗漏变量边界|多规格/iu.test(methodAndTitle)) {
      structuredRobMentioned = true;
      structuredRobVerified = true;
      if (
        warnings.some(w =>
          /OSTER_DELTA_BELOW_(?:1|ONE)|OSTER_BREAKDOWN_FRAGILE|ROBUSTNESS_SIGN_FLIP|ROBUSTNESS_FAILED|UNVERIFIED_ROBUSTNESS/iu.test(
            w,
          ),
        ) &&
        !ROBUSTNESS_FRAGILE_ACK_RE.test(fullAnalysisText)
      ) {
        robViolations.push(`${displayTitle}：Oster |δ*| < 1.00 或跨规格符号翻转未达稳健标准`);
        continue;
      }
      const deltaIdx = headers.findIndex(h =>
        /^(?:\|?\s*(?:δ|\\delta|delta)\s*\*?\s*\|?|(?:Oster\s*)?(?:击穿)?(?:选择比|混淆)?阈值(?:\s*\|?\s*(?:δ|delta)\s*\*?\s*\|?)?)$/iu.test(
          h.trim(),
        ),
      );
      if (
        deltaIdx >= 0 &&
        (ROBUSTNESS_STRONG_CLAIM_RE.test(fullAnalysisText) || /通过(?:了)?\s*Oster|不受(?:未观测混淆|遗漏变量)/iu.test(fullAnalysisText)) &&
        !ROBUSTNESS_FRAGILE_ACK_RE.test(fullAnalysisText)
      ) {
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          const dVal = toFiniteCell(r[deltaIdx]);
          if (Number.isFinite(dVal) && Math.abs(dVal) < 1.0) {
            robViolations.push(`${displayTitle}：Oster |δ*| = ${Math.abs(dVal)} < 1.00 却宣称高度稳健`);
            break;
          }
        }
      }
    }
  }

  const robSections = bodyAndAbstractSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!ROBUSTNESS_TOPIC_RE.test(probe)) return false;
    const active = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && ROBUSTNESS_TOPIC_RE.test(c) && !ROBUSTNESS_NEG_OR_OUTLOOK_RE.test(c));
    return active.length > 0;
  });

  const bodyOnlyRobText = bodyAndAbstractSections
    .filter(s => s.part === 'body')
    .map(s => s.text)
    .join('\n');
  const cleanFullRob = (bodyOnlyRobText || bodyAndAbstractSections.map(s => s.text).join('\n'))
    .replace(new RegExp(ROBUSTNESS_NEG_OR_OUTLOOK_RE.source, 'giu'), ' ')
    .replace(
      /(?:未做|未开展|未进行|未报告|未执行|省略(?:了)?|缺少|缺失|跳过|忽略)[^。；\n]{0,24}(?:稳健性检验|敏感性分析|缩尾(?:处理|检验)?|\bWinsor\w*\b|\bOster\b|替代模型)/giu,
      ' ',
    );
  const hasGlobalRobustnessEvidence =
    ROBUSTNESS_CONCRETE_EVIDENCE_RE.test(cleanFullRob) ||
    ROBUSTNESS_CONCRETE_EVIDENCE_RE.test(allResultsText) ||
    structuredRobVerified;

  for (const sec of robSections) {
    const secProbe = ROBUSTNESS_TOPIC_RE.test(sec.text) ? sec.text : `${sec.title}\n${sec.text}`;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || ROBUSTNESS_NEG_OR_OUTLOOK_RE.test(clause)) continue;

      // (a) Explicit confession of omitting robustness / Winsorize / Oster / alternative spec checks
      const explicitMissingRob =
        /(?:未做|未开展|未进行|未报告|未执行|省略(?:了)?|缺少|缺失|跳过|忽略)[^。；\n]{0,24}(?:任何)?(?:稳健性(?:检验|分析|核验)|敏感性(?:分析|检验)|缩尾(?:处理|检验)?|\bWinsor\w*\b|\bOster\b[^。；\n]{0,12}(?:边界|检验|δ)?|子样本稳健|遗漏变量(?:敏感性|偏误)?检验|替代(?:模型|规格)核验)/iu.test(
          clause,
        );
      if (explicitMissingRob) {
        robViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Oster |δ*| < 1.00 spun as robust / immune to omitted confounding
      const osterLowDeltaSpin =
        !ROBUSTNESS_FRAGILE_ACK_RE.test(clause) &&
        /(?:\bOster\b[^。；\n]{0,28}?(?:\|?\s*(?:δ|\\delta|delta)\s*\*?\s*\|?)|\|?\s*(?:δ|\\delta|delta)\s*\*\s*\|?)\s*(?:=|≈|:|：|为|仅|仅为|低至)\s*-?0\.\d+(?![0-9])[^。；\n]{0,36}(?<!不|未|无|非|难)(?:稳健|不受(?:未观测混淆|遗漏变量)|排除(?:了)?遗漏变量|通过(?:了)?(?:\s*Oster)?)/iu.test(
          clause,
        );
      if (osterLowDeltaSpin) {
        robViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (c) Strong robustness / omitted-variable immunity boast without any concrete sensitivity check in report
    if (sec.part === 'abstract' && bodyOnlyRobText !== '' && !ROBUSTNESS_STRONG_CLAIM_RE.test(sec.text)) {
      continue;
    }
    const cleanSecRob = secProbe.replace(new RegExp(ROBUSTNESS_NEG_OR_OUTLOOK_RE.source, 'giu'), ' ');
    if (
      robViolations.length === 0 &&
      ROBUSTNESS_STRONG_CLAIM_RE.test(cleanSecRob) &&
      !hasGlobalRobustnessEvidence
    ) {
      robViolations.push(`${sec.title}：${sec.lines[0] ?? ''}`);
    }
  }

  // 2. subgroup_interaction_no_cherry_picking
  const subViolations: string[] = [];
  let structuredSubMentioned = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '异质性子群表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/subgroup|heterogeneity|异质性|分亚组|分子群|分组回归|分样本回归/iu.test(methodAndTitle)) {
      structuredSubMentioned = true;
      const hasInteractionCol = headers.some(h => /交互|interaction|组间差异|chow/iu.test(h));
      const validSubRows = rows.filter(r => Array.isArray(r) && r.length >= 2);
      if (
        warnings.some(w =>
          /CHERRY_PICKED_SUBGROUP|SUBGROUP_CHERRY_PICKED|SINGLE_SUBGROUP_ONLY|MISSING_COMPLEMENTARY_SUBGROUP|INTERACTION_NOT_SIGNIFICANT_OVERCLAIMED|INTERACTION_NONSIG_HETEROGENEITY_SPIN|MISSING_SUBGROUP_COMPARISON/iu.test(
            w,
          ),
        ) ||
        (validSubRows.length === 1 && !hasInteractionCol && !SUBGROUP_INTERACTION_EVIDENCE_RE.test(fullAnalysisText))
      ) {
        subViolations.push(`${displayTitle}：仅孤立列示单一子群或缺失互补子群及跨组交互检验`);
      }
    }
  }

  const subSections = bodyAndAbstractSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!SUBGROUP_TOPIC_RE.test(probe)) return false;
    const active = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && SUBGROUP_TOPIC_RE.test(c) && !SUBGROUP_NEG_GUARD_RE.test(c));
    return active.length > 0;
  });

  for (const sec of subSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    const hasInteractionInSecOrReport =
      SUBGROUP_INTERACTION_EVIDENCE_RE.test(
        secProbe.replace(
          /(?:未做|未进行|未开展|未报告|省略|缺失|缺少|跳过)[^。；\n]{0,22}(?:全子群对照|互补子群|跨组交互|组间交互|组间系数差异|交互项|\bp_?\{?interaction\}?\b|\bChow\b|\bSUEST\b)/giu,
          ' ',
        ),
      ) ||
      SUBGROUP_INTERACTION_EVIDENCE_RE.test(allResultsText);

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || SUBGROUP_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit admission of cherry-picking significant subgroup, hiding non-significant peers, data-dredging, or skipping interaction test
      const explicitCherryPick =
        /(?:仅(?:汇报|报告|展示|保留|列出|挑(?:选|出)|选取|呈现)|只(?:汇报|报告|展示|保留|列出|挑(?:选|出)|选取|呈现)|单独挑(?:选|出)|孤立(?:报告|汇报|展示))[^。；\n]{0,26}(?:(?:统计)?显著(?:的)?[\u4e00-\u9fa5A-Za-z0-9]{0,12}?(?:子群|亚组|分群|分组|子样本|样本|群体|组)|单一(?:子群|亚组|子样本|分组|群体)|其中一(?:组|个子群))|(?:省略|隐去|隐瞒|隐藏|剔除|舍弃|不予?(?:汇报|报告|展示)|未(?:汇报|报告|展示|列出)|跳过|略去)[^。；\n]{0,24}(?:其余|其他|对照|互补|另一)?(?:不显著|未达显著|\bp\s*[>＞≥]\s*0\.05)?(?:的)?[\u4e00-\u9fa5A-Za-z0-9]{0,12}?(?:子群|亚组|分群|分组|子样本|群体)|(?:未做|未进行|未开展|未报告|未检验|省略|缺失|缺少|跳过)[^。；\n]{0,22}(?:全子群对照|互补子群|跨组交互|组间交互|组间(?:系数)?差异(?:检验)?|交互项(?:检验)?|\bp_?\{?interaction\}?\b|\bChow\b\s*检验|似无相关|\bSUEST\b|费舍尔组合(?:置换|检验))|(?:反复(?:切分|尝试|筛选|穷举)|交互穷举|穷举)(?:子样本|子群|分组)[^。；\n]{0,24}(?:直至|直到|挑出)[^。；\n]{0,16}(?:显著|\bp\s*<\s*0\.05)|仅凭单一(?:显著)?(?:子群|子样本)[^。；\n]{0,22}(?:断言|宣称|外推|证明)[^。；\n]{0,18}(?:异质性|全群|总体)/iu.test(
          clause,
        );
      if (explicitCherryPick) {
        subViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Non-significant p_interaction (>= 0.05) spun as proving significant group slope difference
      const nonSigInteractionSpin =
        !/(?:未发现|不存在|无显著|不显著|未拒绝|不宜宣称)/u.test(
          clause.replace(
            /(?:(?:组间(?:系数)?差异(?:检验)?|跨组交互|组间交互项?|交互项(?:检验)?|\bChow\b\s*检验)[^，。；\n]{0,14}(?:不显著|未通过显著性)|\bp(?:_?\{?interaction\}?)?\s*[=>＞≥:：≈]\s*0\.\d+|未通过显著性)/giu,
            '',
          ),
        ) &&
        /(?:跨组交互|组间交互(?:项)?|交互项(?:检验)?|\bp_?\{?interaction\}?\b|\bChow\b\s*检验|组间(?:系数)?差异(?:检验)?)[^。；\n]{0,32}(?:\bp(?:_?\{?interaction\}?)?\s*(?:=|:|：|≈|>|＞|≥|>=)\s*0\.(?:0[5-9]|[1-9]\d*)(?![0-9])|不显著|未通过显著性)[^。；\n]{0,30}(?<!不|未|无|非)(?:证实|表明|说明|存在|呈现|具有)(?:显著|强烈|明显)?(?:的)?(?:(?:组间|群体间|结构性){0,2}(?:斜率|效应)?(?:差异|分化|异质性)|异质性(?:分化|效应)?)/iu.test(
          clause,
        );
      if (nonSigInteractionSpin) {
        subViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Naive "Group A is significant (p < 0.05) while Group B is non-significant (p > 0.05), therefore significant group difference" without p_interaction
      const naiveSigVsNonSigDiff =
        !hasInteractionInSecOrReport &&
        /(?:组|群|样本|男性|女性|城区|县域|农村|青年|老年|高收入|低收入)[^。；\n]{0,28}(?:显著|\bp\s*<\s*0\.0[015])[^。；\n]{0,36}(?:而|但)[^。；\n]{0,24}(?:组|群|样本|男性|女性|城区|县域|农村|青年|老年|高收入|低收入)[^。；\n]{0,24}(?:不显著|\bp\s*[>＞=]\s*0\.(?:0[5-9]|[1-9]\d*))[^。；\n]{0,28}(?:表明|证实|说明|可见|存在|体现)[^。；\n]{0,18}显著(?:的)?(?:组间差异|异质性|群体差异|斜率差异)/iu.test(
          clause,
        );
      if (naiveSigVsNonSigDiff) {
        subViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (d) Isolated single-subgroup slice/boast in heterogeneity analysis omitting complementary group & interaction check
      const isolatedSingleSubgroupBoast =
        !hasInteractionInSecOrReport &&
        !/(?:对照|相比|反观|而在|另一(?:子群|亚组|组)|其余(?:子群|组别)|互补子群|全子群|各亚组|Kruskal|方差分析)/u.test(sec.text) &&
        (/(?:异质性(?:分析|检验|回归)|分(?:子群|亚组|样本)(?:回归|分析|检验))[^。；\n]{0,18}(?:仅在|只在|唯独在|仅针对|只针对)[^。；\n]{2,24}(?:子群|亚组|样本|群体|组)[^。；\n]{0,28}(?:显著|成立|汇报|报告)/u.test(
          clause,
        ) ||
          /异质性(?:分析|检验|回归)[^。；\n]{0,24}(?:单独|孤立|仅)(?:抽取|选取|考察|针对)[^，。；\n]{0,22}(?:单一)?(?:子样本|子群|群体)[^。；\n]{0,24}(?:开展回归|进行估计|拟合模型)/u.test(
            clause,
          ));
      if (isolatedSingleSubgroupBoast) {
        subViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  // 3. defense_rehearsal_pacing_anchored
  const rehViolations: string[] = [];
  let rehMentioned = false;

  // Inspect structured EditorContent.slides / roadshowSlides / defenseRehearsal.slideTimings
  const DEFAULT_SKELETON_SLIDE_TITLES = new Set([
    '我的市场调查研究',
    '我们想解决什么问题？',
    '证据如何支持行动',
  ]);
  const rawObj = typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : {};
  const rawSlides: readonly Record<string, unknown>[] =
    Array.isArray(rawObj.slides) && rawObj.slides.length > 0
      ? (rawObj.slides as readonly Record<string, unknown>[])
      : Array.isArray(rawObj.roadshowSlides)
        ? (rawObj.roadshowSlides as readonly Record<string, unknown>[])
        : [];
  const rehearsalObj =
    rawObj.defenseRehearsal && typeof rawObj.defenseRehearsal === 'object'
      ? (rawObj.defenseRehearsal as Record<string, unknown>)
      : {};
  const rehearsalTimings: readonly Record<string, unknown>[] = Array.isArray(rehearsalObj.slideTimings)
    ? (rehearsalObj.slideTimings as readonly Record<string, unknown>[])
    : [];

  const authoredSlides = rawSlides.filter(s => {
    if (!s || typeof s !== 'object') return false;
    const t = typeof s.title === 'string' ? s.title.trim() : '';
    const b = typeof s.body === 'string' ? s.body.trim() : '';
    return Boolean(t || b) && !DEFAULT_SKELETON_SLIDE_TITLES.has(t);
  });
  if (authoredSlides.length > 0) {
    rehMentioned = true;
    const allocSecs: number[] = [];
    for (let sIdx = 0; sIdx < rawSlides.length; sIdx++) {
      const s = rawSlides[sIdx];
      if (!s || typeof s !== 'object') continue;
      const sTitle = typeof s.title === 'string' ? s.title.trim() : '';
      if (DEFAULT_SKELETON_SLIDE_TITLES.has(sTitle)) continue;
      const sBody = typeof s.body === 'string' ? s.body : '';
      const sAside = typeof s.aside === 'string' ? s.aside : '';
      const sNotes = typeof s.notes === 'string' ? s.notes : '';
      const sLayout = typeof s.layout === 'string' ? s.layout.trim().toLowerCase() : '';
      const visBody = sBody.replace(/\*\*/gu, '').replace(/[\s•·▪▸\-—–*]+/gu, '');
      const visLen = visBody.length;
      const hasBulletsOrBreaks = /[\n•·▪▸；;]|[1-9][.、)]|[①-⑩]/u.test(sBody.trim());

      let estCpm = toFiniteCell(s.estimatedCpm ?? s.cpm);
      const allocS = toFiniteCell(s.allocatedSeconds);
      if (Number.isFinite(allocS) && allocS > 0) {
        allocSecs.push(allocS);
        if (!Number.isFinite(estCpm) && typeof s.oralScript === 'string' && s.oralScript.trim()) {
          const scriptLen = s.oralScript.replace(/\s+/gu, '').length;
          estCpm = (scriptLen / allocS) * 60;
        }
      }

      if (visLen > 280) {
        rehViolations.push(`第 ${sIdx + 1} 页幻灯片（${sTitle || '未命名'}）：单页可见净字数 ${visLen} > 280 字上限`);
        continue;
      }
      if (!hasBulletsOrBreaks && visLen >= 200) {
        rehViolations.push(`第 ${sIdx + 1} 页幻灯片（${sTitle || '未命名'}）：单页堆砌 ${visLen} 字整段散文墙而未作要点提炼`);
        continue;
      }
      if ((Number.isFinite(estCpm) && estCpm > 260) || String(s.pacingStatus ?? '') === 'too_fast') {
        const cpmDisp = Number.isFinite(estCpm) ? Math.round(estCpm) : 261;
        rehViolations.push(`第 ${sIdx + 1} 页幻灯片（${sTitle || '未命名'}）：口播语速 ${cpmDisp} 字/分钟 > 260 超速红线`);
        continue;
      }
      const isExemptLayout =
        ['cover', 'title', 'divider', 'section', 'closing', 'thankyou'].includes(sLayout) ||
        /封面|致谢|感谢|谢谢|敬请批评|答辩结束|目录|研究框架/u.test(sTitle);
      const combinedSlideProbe = `${sTitle}\n${sBody}\n${sAside}\n${sNotes}`;
      if (!isExemptLayout && visLen >= 24 && !/[0-9０-９]/u.test(combinedSlideProbe)) {
        rehViolations.push(`第 ${sIdx + 1} 页幻灯片（${sTitle || '未命名'}）：全页缺失样本量、效应量或百分比等量化证据锚点`);
      }
    }
    if (allocSecs.length === 10) {
      const totalAlloc = allocSecs.reduce((a, b) => a + b, 0);
      if (Math.abs(totalAlloc - 600) > 5) {
        rehViolations.push(`路演全局配速：10 页合计分配 ${Math.round(totalAlloc)} 秒，偏离总决赛 600 秒标准预算`);
      }
    }
  }
  if (rehearsalTimings.length > 0) {
    rehMentioned = true;
    for (let rtIdx = 0; rtIdx < rehearsalTimings.length; rtIdx++) {
      const rt = rehearsalTimings[rtIdx];
      if (!rt || typeof rt !== 'object') continue;
      const rtCpm = toFiniteCell(rt.estimatedCpm);
      if ((Number.isFinite(rtCpm) && rtCpm > 260) || String(rt.pacingStatus ?? '') === 'too_fast') {
        const stLbl = typeof rt.stageLabel === 'string' && rt.stageLabel.trim() ? rt.stageLabel.trim() : `路演第 ${rtIdx + 1} 页`;
        rehViolations.push(`${stLbl}：陈述语速超过 260 字/分钟上限`);
      }
    }
  }
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '路演陈述配速表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/roadshow|slide|ppt|defense[-_\s]*rehearsal|路演|幻灯片|陈述配速|答辩手卡/iu.test(methodAndTitle)) {
      rehMentioned = true;
      if (
        warnings.some(w =>
          /SLIDE_WALL_OF_TEXT|OVERSTUFFED_SLIDE|CPM_TOO_FAST|PACING_OVERFLOW|MISSING_QUANT_ANCHOR/iu.test(w),
        )
      ) {
        rehViolations.push(`${displayTitle}：幻灯片单页文字墙过载或口播配速超限`);
        continue;
      }
      const charsIdx = headers.findIndex(h => /(?:单页|幻灯片|页面)(?:正文)?字数|slide[-_\s]*chars/iu.test(h.trim()));
      const cpmIdx = headers.findIndex(h => /语速|字\s*[/／每]\s*分钟|cpm/iu.test(h.trim()));
      for (const r of rows) {
        if (!Array.isArray(r)) continue;
        if (charsIdx >= 0) {
          const cVal = toFiniteCell(r[charsIdx]);
          if (Number.isFinite(cVal) && cVal > 250) {
            rehViolations.push(`${displayTitle}：幻灯片单页字数 = ${cVal} > 250 字上限`);
            break;
          }
        }
        if (cpmIdx >= 0) {
          const cpmVal = toFiniteCell(r[cpmIdx]);
          if (Number.isFinite(cpmVal) && cpmVal > 260) {
            rehViolations.push(`${displayTitle}：讲稿语速 = ${cpmVal} 字/分钟 > 260 超速红线`);
            break;
          }
        }
      }
    }
  }

  for (const sec of allAnalysisSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!REHEARSAL_SLIDE_TOPIC_RE.test(secProbe)) continue;

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      if (REHEARSAL_NEG_GUARD_RE.test(clause)) {
        rehMentioned = true;
        continue;
      }
      if (!REHEARSAL_SLIDE_TOPIC_RE.test(`${sec.title}\n${clause}`)) continue;
      rehMentioned = true;

      // (a) Explicit slide wall-of-text / copy-pasting raw paragraphs / > 250 chars on a single slide
      const explicitWallOfText =
        /(?:单页|每页|幻灯片|\bPPT\b|\bSlide\b|路演(?:单页|页)?)[^。；\n]{0,28}(?:(?:堆砌|塞满|密布|照搬|直接复制|整段粘贴)(?:大段|整段|超长|全文|密集)?(?:正文|文字墙|报告段落|长段文字)|直接将(?:大段|整段)?(?:报告)?正文(?:整段|原样)?粘贴)|(?:单页|幻灯片|\bPPT\b|\bSlide\b|路演(?:单页|页)?)[^，,。；\n]{0,18}(?:正文|文字|字数|文本)?[^，,。；\n]{0,10}(?:堆砌|塞入|塞满|高达|超过|突破|达|=|:|：|>|＞|≥|>=|为)\s*(?:25[1-9]|2[6-9]\d|[3-9]\d{2}|\d{4,})\s*字/iu.test(
          clause,
        );
      if (explicitWallOfText) {
        rehViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Severe speaking-speed overload (> 260 CPM) or total rehearsal duration exceeding 600s / 10 min
      const pacingOverload =
        /(?:语速|口播速度|讲稿语速|陈述语速)[^，,。；\n]{0,18}(?:高达|超过|飙升至|突破|达|=|:|：|>|＞|为)\s*(?:26[1-9]|2[7-9]\d|[3-9]\d{2})\s*字\s*[/／每]\s*分钟|(?:陈述总时长|路演总时长|合计陈述时长|总配速时长)[^，,。；\n]{0,18}(?:高达|超过|达|=|:|：|>|＞|为)\s*(?:(?:6[2-9]\d|[7-9]\d{2}|\d{4,})\s*秒|(?:1[1-9]|[2-9]\d)(?:\.\d+)?\s*分钟)/iu.test(
          clause,
        );
      if (pacingOverload) {
        rehViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Explicit lack of quantitative evidence anchors on roadshow slides
      const missingSlideQuantAnchor =
        /(?:幻灯片|\bPPT\b|路演(?:单页|页)?|\bSlide\b)[^。；\n]{0,24}(?:全页|通篇|整页)?(?:仅列|只有|全为|堆满)(?:定性口号|空洞标题|纯文字口号|抽象套话)|(?:幻灯片|\bPPT\b|路演(?:单页|页|手卡|讲稿)?|\bSlide\b)[^。；\n]{0,24}(?:完全)?(?:未标注|缺失|缺少|缺乏|省略|不含|没有任何)[^。；\n]{0,18}(?:量化(?:证据|数据)?锚点|实证数字|统计数据|效应量|样本量)/iu.test(
          clause,
        );
      if (missingSlideQuantAnchor) {
        rehViolations.push(`${sec.title}：${clause}`);
      }
    }

    // (d) Actual embedded slide deck items ("第 X 页 PPT：..." or "Slide X：...") with > 260 CJK chars wall-of-text or >= 2 pure-qualitative slides lacking any digits
    const slideItemMatches = [
      ...sec.text.matchAll(
        /(?:^|\n)\s*(?:Slide\s*(?:[1-9]|10)|第\s*(?:[1-9]|10|[一二三四五六七八九十])\s*页(?:\s*(?:PPT|幻灯片|路演))?)\s*[:：—\-]([^\n]+)/giu,
      ),
    ];
    if (slideItemMatches.length > 0) {
      rehMentioned = true;
      let noQuantSlides = 0;
      for (const m of slideItemMatches) {
        const bodyTxt = m[1].trim();
        const cjkLen = (bodyTxt.match(/[\u4e00-\u9fff]/gu) ?? []).length;
        if (cjkLen > 250 && !/口播稿|逐字稿|演讲词/u.test(m[0])) {
          rehViolations.push(`${sec.title}：${m[0].trim().slice(0, 60)}`);
          break;
        }
        if (cjkLen >= 35 && !/[0-9０-９]|[%％]/u.test(bodyTxt)) {
          noQuantSlides++;
        }
      }
      if (rehViolations.length === 0 && noQuantSlides >= 2) {
        rehViolations.push(`${sec.title}：连续 ${noQuantSlides} 页幻灯片正文堆砌纯定性文字且缺失量化数据锚点`);
      }
    }
  }

  const outcomes: Readonly<
    Record<RobustnessAndRehearsalId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    robustness_sensitivity_check_reported: {
      mentioned: robSections.length > 0 || structuredRobMentioned,
      violated: robViolations.length > 0,
      hits: robViolations,
    },
    subgroup_interaction_no_cherry_picking: {
      mentioned: subSections.length > 0 || structuredSubMentioned,
      violated: subViolations.length > 0,
      hits: subViolations,
    },
    defense_rehearsal_pacing_anchored: {
      mentioned: rehMentioned,
      violated: rehViolations.length > 0,
      hits: rehViolations,
    },
  };

  const checks: RobustnessAndRehearsalCheck[] = ROBUSTNESS_AND_REHEARSAL_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}



// ============================================================================
// Wave 41: Post-Stratification Raking / Skew Extrapolation, Propensity / AIPW
// Overlap & Balance, and 12-Dim Blind Anonymity & Intelligent-Tool Ledger Checks
// ============================================================================

export const RAKING_AIPW_COMPLIANCE_IDS = [
  'post_stratification_or_skew_bounded',
  'propensity_overlap_balance_verified',
  'ai_and_blind_compliance_ledger_ready',
] as const;

export type RakingAipwComplianceId = (typeof RAKING_AIPW_COMPLIANCE_IDS)[number];

export type RakingAipwComplianceBackendId =
  | 'unweighted_demographic_skew_generalization'
  | 'propensity_common_support_violation'
  | 'unreviewed_automated_data_or_conclusion_claim';

export type RakingAipwComplianceRuleSpec = {
  id: RakingAipwComplianceId;
  backendRuleId: RakingAipwComplianceBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'design' | 'modeling' | 'delivery';
  label: string;
  advice: string;
};

export const RAKING_AIPW_COMPLIANCE_SPECS: readonly RakingAipwComplianceRuleSpec[] = [
  {
    id: 'post_stratification_or_skew_bounded',
    backendRuleId: 'unweighted_demographic_skew_generalization',
    dimension: 'design',
    advisorId: 'design',
    label: '事后分层加权校准与样本结构偏斜外推边界一致',
    advice:
      '当回收样本存在明显人口学结构偏斜（如单一年龄、性别或学历层占比超过 75%、较普查基准偏差超过 15% 或属便利配额样本）时，须执行 Deming–Stephan Raking（IPF）事后分层加权校准并同步报告 Kish 设计效应 Deff_w 与有效样本量 n_eff（极端权重截断后确保 Deff_w <= 3.5 且 n_eff >= 30）；若未做加权校准，须明确声明结论仅限抽样框与样本内条件统计关联，严禁将偏斜样本比例直接外推全市或全国总体市场规模。',
  },
  {
    id: 'propensity_overlap_balance_verified',
    backendRuleId: 'propensity_common_support_violation',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '倾向得分与双重稳健估计具备共同支撑域修剪及协变量均衡核验',
    advice:
      '开展倾向得分匹配（PSM）、逆概率加权（IPW）或双重稳健增广逆概率加权（AIPW）估计时，须核验共同支撑域重叠度并对极端倾向得分进行修剪（如保留 [0.05, 0.95] 区间、避免逆概率权重极端膨胀），确保配平或加权后全部协变量绝对标准化均值差 |SMD| <= 0.10，并宜补充 VanderWeele E-value 未观测混淆敏感性阈值；严禁在共同支撑域严重违背或加权后 |SMD| > 0.10 时强行宣称组间协变量已完全均衡并消除选择偏误。',
  },
  {
    id: 'ai_and_blind_compliance_ledger_ready',
    backendRuleId: 'unreviewed_automated_data_or_conclusion_claim',
    dimension: 'compliance',
    advisorId: 'delivery',
    label: '双盲匿名零泄露且智能辅助工具严守人工采数与人工复核红线',
    advice:
      '参赛报告与附录须严格执行 12 维双盲匿名脱敏（彻底清除具体高校与学院名称、指导教师姓名、学号工号、手机邮箱、基金批准号及本机磁盘路径），并在智能辅助工具规范使用说明中核定五阶段人机权责边界：实地抽样与原始问卷数据须 100% 真实人工回收（严禁以智能辅助工具合成样本替代实地调查），全部统计模型参数、自由度与显著性结论须经团队人工独立复算核验（严禁未经人工复核直接采信自动生成的统计结论）。',
  },
];

export const RAKING_AIPW_COMPLIANCE_BACKEND_PARITY: Readonly<
  Record<RakingAipwComplianceId, RakingAipwComplianceBackendId>
> = {
  post_stratification_or_skew_bounded: 'unweighted_demographic_skew_generalization',
  propensity_overlap_balance_verified: 'propensity_common_support_violation',
  ai_and_blind_compliance_ledger_ready: 'unreviewed_automated_data_or_conclusion_claim',
};
export const WAVE41_BENCHMARK_BACKEND_PARITY = RAKING_AIPW_COMPLIANCE_BACKEND_PARITY;

const RAKING_SKEW_TOPIC_RE =
  /\bRaking\b|\bIPF\b|迭代比例拟合|事后分层|加权校准|\bKish\b|\bn_?\{?eff\}?\b|\bDeff_?w?\b|样本(?:人口学|年龄|性别|学历|城乡|区域|职业|收入)?(?:结构|分布|比例)?[^。；\n]{0,16}(?:偏斜|失衡|偏倚|过度集中|代表性不足|扎堆|失真|年轻化|老龄化|偏差|偏离)|占比(?:高达|超过|达|达到|突破|超|>|＞|≥|>=)\s*(?:75\.\d*[1-9]|7[6-9]|[89]\d)|(?:线上便利抽样|便利抽样|滚雪球抽样|朋友圈自愿样本|社群转发样本)|(?:据此|由此|直接|进而|按此比例|按样本比例|乘以)[^。；\n]{0,20}(?:推算|外推|测算|折算|估算)[^。；\n]{0,28}(?:全市|全省|全国|全行业|全市场|全域|总体)[^。；\n]{0,20}(?:市场(?:总)?规模|消费总额|总产值|需求总量|市场容量|总体规模)|(?:全市|全省|全国|全行业)(?:潜在)?(?:市场(?:总)?规模|消费总额|总产值|市场容量)(?:预计)?(?:达|高达|突破|约为|[=:：≈])\s*\d+/iu;
const SKEW_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|不直接|未直接|不做|不作|难以|无法)[^。；\n]{0,44}(?:未经?(?:Raking|IPF|事后分层|加权校准)?[^。；\n]{0,18}(?:外推|推算)|偏斜样本[^。；\n]{0,18}(?:外推|推算)|(?:直接)?(?:外推|推算|折算|放大|代表)(?:至|为)?[^。；\n]{0,24}(?:全市|全省|全国|全行业|总体)|极端权重膨胀)/iu;
const RAKING_CALIBRATION_EVIDENCE_RE =
  /(?<![A-Za-z])Raking(?![A-Za-z])|(?<![A-Za-z])IPF(?![A-Za-z])|迭代比例拟合|Deming[–\-—\s]*Stephan|事后分层(?:加权|校准|配权)|边缘比例(?:迭代)?校准|普查(?:目标|基准)?(?:加权|校准)|抽样权重(?:校准|修正)|\bKish\b[^。；\n]{0,22}(?:有效样本量|设计效应|\bn_?\{?eff\}?\b|\bDeff\b)|\bn_?\{?eff\}?\s*(?:=|≈|:|：|>|＞|≥|>=|达|为)\s*(?:[3-9]\d|\d{3,})|\bDeff_?w?\s*(?:=|≈|:|：|<|＜|≤|<=|为)\s*(?:[12](?:\.\d+)?|3\.[0-5]\d*)/iu;
const SKEW_BOUNDED_SCOPE_RE =
  /(?:仅限(?:于)?|仅刻画|仅反映|仅代表|局限于|严格限定于)(?:受访)?(?:抽样框|有效样本|目标样本|样本)内?(?:条件)?(?:统计)?(?:关联|特征|比较|推断)?|(?:不(?:作|做|进行|开展|外推|推算)|不直接)(?:超范围)?(?:全市|全省|全国|总体)?(?:市场规模|总体规模|总体份额|总量)?(?:直接)?(?:外推|推算)|不宜(?:直接)?外推(?:至)?(?:全市|全省|全国|总体)/iu;
const DEMOGRAPHIC_SKEW_SIGNAL_RE =
  /(?:样本(?:人口学|年龄|性别|学历|城乡|区域|职业|收入|受访者)?(?:结构|分布|比例|构成)?[^，。；\n]{0,18}(?:严重|显著|明显|高度|极度|存在较大)?(?:偏斜|失衡|偏倚|过度集中|代表性不足|扎堆|失真|年轻化偏倚|老龄化偏倚|结构偏倚|偏离(?:总体|普查))|(?:女性|男性|大学生|学生群体|样本学生|学生|青年群体|年轻群体|青年|18\s*[-–—~至]\s*25\s*岁|老年|本科及以上|高学历|城区|单一(?:年龄|性别|学历|职业|收入|城乡|区域|层级)?(?:层|组|群体)?(?:样本)?)[^，。；\n]{0,16}占比(?:高达|超过|达|达到|突破|超|=|:|：|>|＞|≥|>=)\s*(?:75\.\d*[1-9]\d*|7[6-9](?:\.\d+)?|[89]\d(?:\.\d+)?)\s*[%％]|(?:较|与|偏离|样本比例与)(?:人口普查|统计年鉴|总体基准|公报基准|七普)[^，。；\n]{0,18}(?:偏差|偏离|差距|高出|低出)(?:高达|超过|达|超|>|＞|≥|>=)\s*(?:15\.\d*[1-9]\d*|1[6-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?)\s*(?:个百分点|[%％])|(?:线上便利抽样|便利抽样|便利样本|滚雪球抽样|滚雪球样本|朋友圈自愿样本|社群转发样本|线上自愿样本))/iu;
const MACRO_SCALE_EXTRAPOLATION_RE =
  /(?:据此|由此|直接|径直|进而|按此比例|按样本比例|乘以[^。；\n]{0,14}(?:常住|总)?人口|按样本均值折算)?(?:直接)?(?:推算|外推|测算|估算|折算|断言)[^。；\n]{0,28}(?:全市|全省|全国|全行业|全市场|全域|我国|全城|目标总体|总体)[^。；\n]{0,22}(?:市场(?:总)?规模|消费总额|总产值|潜在需求(?:总量|规模)|需求总量|市场容量|总体规模|年产值|交易总额|总体消费规模)|(?:全市|全省|全国|全行业)(?:潜在)?(?:市场(?:总)?规模|消费总额|总产值|市场容量)(?:预计)?(?:达|高达|突破|约为|[=:：≈])\s*\d+(?:\.\d+)?\s*(?:亿元|万亿元|百亿元|千万元)|(?:未经|未做|未进行|省略|跳过)[^。；\n]{0,18}(?:\bRaking\b|\bIPF\b|迭代比例拟合|事后分层|加权校准)[^。；\n]{0,26}(?:直接|径直|仍|即)?(?:外推|推算|测算|估算)(?:至|出)?(?:全市|全省|全国|总体)/iu;

const PROPENSITY_TOPIC_RE =
  /倾向得分|倾向值|倾向权重|\bpropensity\s+score\b|(?<![A-Za-z])(?:PSM|IPW|AIPW|IPTW)(?![A-Za-z])|逆概率加权|双重稳健|增广逆概率加权|共同支撑域|\bcommon\s+support\b|标准化均值差|\bSMD\b|\bE-value\b/iu;
const PROPENSITY_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范)[^。；\n]{0,44}(?:违背共同支撑|共同支撑域(?:严重)?违背|未修剪极端权重|极端(?:倾向得分|权重)未修剪|权重膨胀|\|?\s*SMD\s*\|?\s*>\s*0\.10|强(?:行宣)?称[^。；\n]{0,12}均衡|忽略重叠度|彻底消除(?:选择偏误|内生性|未观测混淆))/iu;
const PROPENSITY_IMBALANCE_ACK_RE =
  /(?:仍存(?:在)?(?:局部|残余|一定|轻微)?(?:协变量)?(?:失衡|不平衡)|尚未完全均衡|未能完全均衡|个别协变量未完全配平|未通过(?:严格)?平衡性检验|退守(?:稳健)?条件(?:统计)?关联|共同支撑域受限[^。；\n]{0,22}(?:审慎|仅限于重叠)|审慎解释|仅作探索性参考|不能排除选择偏误|受限于共同支撑域不足|不宜作严格因果推断)/iu;

const COMPLIANCE_TOPIC_RE =
  /智能(?:辅助)?工具|生成式(?:人工智能)?|人工智能(?:辅助)?工具|\bAI\b\s*(?:辅助|工具|使用说明|披露)|双盲(?:匿名|评审|脱敏)|人机(?:权责|责任|协同)(?:边界|台账)|五阶段(?:人机|权责)|合成(?:样本|数据|答卷|虚拟答卷)|虚拟角色|人工(?:独立|逐项)?(?:复核|核验|复算|审核)|指导教师|指导老师|参赛院校|所在院校|学号|工号|基金|立项号|项目编号/iu;
const COMPLIANCE_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|杜绝|切勿|绝不|决不|并未|绝非|未由|不使用|拒绝|防止|防范|未采用|未使用|从未|不以|不用|彻底清除|已隐去|已脱敏)[^。；\n]{0,48}(?:合成(?:样本|数据|答卷)|伪造(?:样本|数据)|替代实地(?:调查|回收|抽样)|未经人工(?:独立|逐项)?(?:复核|核验|复算|校验|审核)|自动生成(?:结论|数据)|泄露[^。；\n]{0,18}(?:校名|院校|导师|指导教师|学号|姓名|联系方式|路径|基金)|自曝身份|真实校名|指导教师姓名)/iu;

export type RakingAipwComplianceCheck = {
  id: RakingAipwComplianceId;
  backendRuleId: RakingAipwComplianceBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'design' | 'modeling' | 'delivery';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type RakingAipwComplianceAuditResult = {
  clean: boolean;
  checks: RakingAipwComplianceCheck[];
  failedIds: RakingAipwComplianceId[];
  failedBackendRuleIds: RakingAipwComplianceBackendId[];
};

export function auditRakingAipwAndCompliancePitfalls(
  input: EditorContent | string,
): RakingAipwComplianceAuditResult {
  const rawInputObj =
    typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : null;
  const normalizedSections: readonly ReportSection[] =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、事后加权校准、双重稳健估计与合规核验', body: input, source: '' }]
      : Array.isArray(input?.report) && input.report.length > 0
        ? input.report
        : Array.isArray(rawInputObj?.sections)
          ? (rawInputObj!.sections as readonly ReportSection[])
          : [];

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = Array.isArray(section?.blocks)
      ? section.blocks
          .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
          .filter(Boolean)
      : [];
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const bodyAndAbstractSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const nonReferenceSections = rawSections.filter(
    s => s.part !== 'references' && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = bodyAndAbstractSections.map(s => s.text).join('\n');
  const bodyOnlyText = bodyAndAbstractSections
    .filter(s => s.part === 'body')
    .map(s => s.text)
    .join('\n');
  const rakingScopeBlob = bodyOnlyText || fullAnalysisText;

  const rawObj = rawInputObj ?? {};
  const requireBlind = rawObj.requireBlindReview !== false;
  const rawResultList: readonly Record<string, unknown>[] = Array.isArray((input as EditorContent)?.quality?.results)
    ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
    : Array.isArray(rawObj.results)
      ? (rawObj.results as readonly Record<string, unknown>[])
      : [];

  const toFiniteCell = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/[%％|]$/u, ''))
        : Number.NaN;

  const cleanRakingScopeForExtrap = rakingScopeBlob.replace(new RegExp(SKEW_NEG_GUARD_RE.source, 'giu'), ' ');
  const hasMacroExtrapolationInReport =
    MACRO_SCALE_EXTRAPOLATION_RE.test(cleanRakingScopeForExtrap) ||
    /测算总体规模|外推总体|代表全市|代表全国/u.test(cleanRakingScopeForExtrap);

  // 1. post_stratification_or_skew_bounded
  const skewViolations: string[] = [];
  let structuredRakingMentioned = false;
  let structuredRakingVerified = false;
  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '事后分层加权校准表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/raking|post[-_\s]*strat|ipf|事后分层|迭代比例拟合|加权校准|样本配平/iu.test(methodAndTitle)) {
      structuredRakingMentioned = true;
      let snapshotBad = false;
      if (
        warnings.some(w =>
          /UNWEIGHTED_SKEW_EXTRAPOLATION|EXTREME_WEIGHT_INFLATION|EXTREME_RAKING_DEFF|DEFF_W_EXCEEDED|DEFF_OVER_LIMIT|KISH_NEFF_TOO_SMALL|EFFECTIVE_N_TOO_SMALL|RAKING_NON_CONVERGENCE/iu.test(
            w,
          ),
        ) &&
        hasMacroExtrapolationInReport
      ) {
        skewViolations.push(`${displayTitle}：事后加权设计效应超限、未收敛或有效样本量不足仍外推总体`);
        snapshotBad = true;
      }
      const deffIdx = headers.findIndex(h => /\bdeff(?:_?w)?\b|设计效应/iu.test(h.trim()));
      const neffIdx = headers.findIndex(h => /\bn_?\{?eff\}?\b|有效样本量/iu.test(h.trim()));
      if (!snapshotBad && (deffIdx >= 0 || neffIdx >= 0) && hasMacroExtrapolationInReport) {
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          if (deffIdx >= 0) {
            const dVal = toFiniteCell(r[deffIdx]);
            if (Number.isFinite(dVal) && dVal > 3.5) {
              skewViolations.push(`${displayTitle}：加权设计效应 Deff_w = ${dVal} > 3.50 极端膨胀`);
              snapshotBad = true;
              break;
            }
          }
          if (neffIdx >= 0) {
            const nVal = toFiniteCell(r[neffIdx]);
            if (Number.isFinite(nVal) && nVal > 0 && nVal < 30) {
              skewViolations.push(`${displayTitle}：Kish 有效样本量 n_eff = ${nVal} < 30 严重不足`);
              snapshotBad = true;
              break;
            }
          }
        }
      }
      if (!snapshotBad) {
        structuredRakingVerified = true;
      }
    }
  }

  const cleanFullForRaking = rakingScopeBlob
    .replace(new RegExp(SKEW_NEG_GUARD_RE.source, 'giu'), ' ')
    .replace(
      /(?:未经|未做|未进行|未开展|未执行|未采用|省略|跳过|忽略|缺乏|缺失)[^，。；\n]{0,22}(?:\bRaking\b|\bIPF\b|迭代比例拟合|事后分层(?:加权|校准)?|抽样加权校准|加权校准|抽样权重(?:校准|修正)|\bKish\b)/giu,
      ' ',
    );
  const hasGlobalRakingEvidence =
    RAKING_CALIBRATION_EVIDENCE_RE.test(cleanFullForRaking) ||
    structuredRakingVerified;
  const hasReportWideSkewSignal = DEMOGRAPHIC_SKEW_SIGNAL_RE.test(cleanFullForRaking);

  const skewSections = bodyAndAbstractSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!RAKING_SKEW_TOPIC_RE.test(probe)) return false;
    const active = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && RAKING_SKEW_TOPIC_RE.test(c) && !SKEW_NEG_GUARD_RE.test(c));
    return active.length > 0;
  });

  const EXTREME_DEFF_OR_LOW_NEFF_RE =
    /(?:\bDeff_?w?\b|加权设计效应)\s*(?:=|≈|:|：|高达|达|升至|>|＞|为)\s*(?:3\.5\d*[1-9]\d*|3\.[6-9]\d*|[4-9](?:\.\d+)?|\d{2,}(?:\.\d+)?)(?![0-9%％])|(?:\bKish\s*有效样本量\s*)?\bn_?\{?eff\}?\s*(?:=|≈|:|：|仅|仅为|低至|跌至|<|＜|为)\s*(?:[12]?\d(?:\.\d+)?)(?![0-9.%％])/iu;

  for (const sec of skewSections) {
    if (sec.part === 'abstract' && bodyOnlyText !== '' && !MACRO_SCALE_EXTRAPOLATION_RE.test(sec.text)) {
      continue;
    }
    const secHasBoundedDisclaimer =
      /(?:仅限(?:于)?|仅作|严格限定于)[^。；\n]{0,18}(?:样本|受访抽样框)[^。；\n]{0,18}(?:不(?:做|作|外推)|而不作)/u.test(
        sec.text,
      );
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || SKEW_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit admission of skipping Raking / IPF / post-stratification weighting while extrapolating to city/province/national totals
      const explicitUnweightedExtrapolation =
        /(?:未经|未做|未进行|未开展|未执行|未采用|省略|跳过|忽略)[^，。；\n]{0,22}(?:\bRaking\b|\bIPF\b|迭代比例拟合|事后分层(?:加权|校准)?|加权校准|人口结构配权|抽样权重修正)[^。；\n]{0,30}(?:直接|径直|仍|即|据此)?(?:推算|外推|测算|估算|折算|代表)(?:至|出)?(?:全市|全省|全国|全行业|总体)/iu.test(
          clause,
        );
      if (explicitUnweightedExtrapolation) {
        skewViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Extreme Raking weight inflation (Deff_w > 3.5 or Kish n_eff < 30) spun as representative OR paired with macro market extrapolation
      const hasBadDeffOrNeffInClause = EXTREME_DEFF_OR_LOW_NEFF_RE.test(clause);
      const extremeDeffOrLowNeffViolation =
        hasBadDeffOrNeffInClause &&
        !secHasBoundedDisclaimer &&
        !/(?<!无|未出现|没有|不存在)(?:方差膨胀偏大|偏高[^。；\n]{0,14}仅作|严重不足|代表性受限|不宜外推|截断修正)/u.test(clause) &&
        (MACRO_SCALE_EXTRAPOLATION_RE.test(clause) ||
          /(?<!不|未|非)(?:权重温和|无方差膨胀|完全代表总体|可直接外推|估计稳健有效|样本充足|精度充足|大样本稳健|代表全市|代表全国)/iu.test(
            clause,
          ));
      if (extremeDeffOrLowNeffViolation) {
        skewViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Severe demographic skew (in clause or elsewhere in report) + unweighted macro market-scale extrapolation without Raking calibration
      if (
        !hasGlobalRakingEvidence &&
        !secHasBoundedDisclaimer &&
        !SKEW_BOUNDED_SCOPE_RE.test(clause) &&
        MACRO_SCALE_EXTRAPOLATION_RE.test(clause) &&
        (DEMOGRAPHIC_SKEW_SIGNAL_RE.test(clause) || DEMOGRAPHIC_SKEW_SIGNAL_RE.test(sec.text) || hasReportWideSkewSignal)
      ) {
        skewViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  // 2. propensity_overlap_balance_verified
  const propViolations: string[] = [];
  let structuredPropensityMentioned = false;
  const PROPENSITY_FULL_BALANCE_CLAIM_RE =
    /(?:(?:组间)?协变量)?(?:均|全部|已|仍宣称|表明已|整体)?(?:完全均衡|全部均衡|完全配平|充分均衡|已达均衡|均衡良好|通过(?:严格)?平衡性检验)|(?:彻底|完全)?消除(?:了)?(?:样本)?选择(?:性)?偏误/iu;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '倾向得分与双重稳健估计表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/(?<![A-Za-z])(?:psm|ipw|aipw|iptw)(?![A-Za-z])|doubly[-_\s]*robust|propensity|倾向得分|逆概率加权|双重稳健/iu.test(methodAndTitle)) {
      structuredPropensityMentioned = true;
      if (
        warnings.some(w =>
          /COMMON_SUPPORT_VIOLAT(?:ION|ED)|EXTREME_PROPENSITY_UNTRIMMED|EXTREME_IPW_WEIGHTS(?:_UNTRIMMED)?|POST_WEIGHT_SMD_IMBALANCE|PROPENSITY_OVERLAP_FAILED|SMD_IMBALANCE_REMAINING|MAX_SMD_ABOVE_THRESHOLD/iu.test(
            w,
          ),
        ) &&
        !PROPENSITY_IMBALANCE_ACK_RE.test(fullAnalysisText)
      ) {
        propViolations.push(`${displayTitle}：共同支撑域严重违背或加权后协变量 |SMD| > 0.10 未达均衡`);
        continue;
      }
      const postSmdIdx = headers.findIndex(h =>
        /^(?:(?:加权后|配平后|匹配后).*smd.*|weighted[-_\s]*smd|max[-_\s]*smd|maxweightedabssmd)$/iu.test(h.trim()),
      );
      const maxWeightIdx = headers.findIndex(h => /^(?:最大(?:逆概率)?权重|max[-_\s]*weight)$/iu.test(h.trim()));
      const overlapIdx = headers.findIndex(h => /共同支撑(?:重叠)?率|overlap/iu.test(h.trim()));
      if ((postSmdIdx >= 0 || maxWeightIdx >= 0 || overlapIdx >= 0) && !PROPENSITY_IMBALANCE_ACK_RE.test(fullAnalysisText)) {
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          if (maxWeightIdx >= 0) {
            const mwVal = toFiniteCell(r[maxWeightIdx]);
            if (Number.isFinite(mwVal) && mwVal > 20.0) {
              propViolations.push(`${displayTitle}：最大逆概率权重 = ${mwVal} > 20.0 未修剪膨胀`);
              break;
            }
          }
          if (postSmdIdx >= 0) {
            const smdVal = Math.abs(toFiniteCell(r[postSmdIdx]));
            if (Number.isFinite(smdVal) && smdVal > 0.1 && smdVal <= 10.0) {
              propViolations.push(`${displayTitle}：加权后协变量 |SMD| = ${smdVal} > 0.10 仍失衡`);
              break;
            }
          }
          if (overlapIdx >= 0) {
            const ovVal = toFiniteCell(r[overlapIdx]);
            const ovPct = ovVal <= 1 && ovVal > 0 ? ovVal * 100 : ovVal;
            if (Number.isFinite(ovPct) && ovPct < 60) {
              propViolations.push(`${displayTitle}：共同支撑域重叠率 = ${ovPct}% < 60% 严重不足`);
              break;
            }
          }
        }
      }
    }
  }

  const propSections = bodyAndAbstractSections.filter(s => {
    const probe = `${s.title}\n${s.text}`;
    if (!PROPENSITY_TOPIC_RE.test(probe)) return false;
    const active = probe
      .split(/[。！？!?\n；;]+/u)
      .filter(c => c.trim() && PROPENSITY_TOPIC_RE.test(c) && !PROPENSITY_NEG_GUARD_RE.test(c));
    return active.length > 0;
  });

  const PROPENSITY_TRIMMED_POSITIVE_RE =
    /0\.0[15]\s*[,，\-—–~至到]\s*0\.9[59][^。；\n]{0,18}(?:修剪|截断|剔除|夹紧|共同支撑)|(?:修剪|截断|剔除)[^。；\n]{0,22}(?:共同支撑域外|极端倾向得分|极端(?:逆概率)?权重)/iu;

  for (const sec of propSections) {
    const cleanSecProp = sec.text.replace(new RegExp(PROPENSITY_NEG_GUARD_RE.source, 'giu'), ' ');
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || PROPENSITY_NEG_GUARD_RE.test(clause) || PROPENSITY_IMBALANCE_ACK_RE.test(clause)) continue;

      // (a) Explicit omission of common-support overlap check, propensity score trimming, or post-weighting SMD check
      const explicitMissingOverlapOrSmd =
        /(?:未核查|未检验|未核验|未报告|未检查|未开展|未进行|省略|跳过|忽略|缺失)[^。；\n]{0,24}(?:共同支撑域(?:重叠)?|倾向得分(?:重叠(?:度)?|修剪|截断)|极端(?:倾向得分|权重)(?:修剪|截断)|(?:加权|配平|匹配)后\s*[^。；\n]{0,14}?(?:协变量均衡|\|?\s*SMD\s*\|?))/iu.test(
          clause,
        );
      if (explicitMissingOverlapOrSmd) {
        propViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Common-support violation (extreme untrimmed propensity < 0.01 / > 0.99, overlap < 60% / 0.60, or extreme IPW weight > 20) without trimming
      const overlapOrExtremeWeightViolation =
        !PROPENSITY_TRIMMED_POSITIVE_RE.test(clause) &&
        (/(?:共同支撑域|倾向得分(?:分布)?|\bcommon\s+support\b)(?:严重)?(?:违背|缺失|不足|不满足|失效|几乎无重叠|几乎不重叠|不重叠|缺乏共同支撑|严重分离)/iu.test(
          clause,
        ) ||
          /共同支撑(?:域)?重叠(?:率|度|比例)?\s*(?:=|≈|:|：|<|＜|仅|仅为|低至|不足)\s*(?:[1-5]?\d(?:\.\d+)?\s*[%％]|0\.[0-5]\d*(?![0-9%％]))/iu.test(
            clause,
          ) ||
          /(?:倾向得分|\bpropensity\s+score\b|\be\(X\)\b)[^，。；\n]{0,24}(?:出现|包含|存在|含|低至|高达)?\s*(?:<\s*0\.01|>\s*0\.99|0\.00\d+|0\.99[1-9]\d*|极端接近\s*0\s*(?:或|与)\s*1)[^。；\n]{0,26}(?:未(?:做|进行|执行)?(?:修剪|截断|剔除|\btrim\w*\b)|不予修剪|直接代入|直接加权)/iu.test(
            clause,
          ) ||
          /(?:逆概率权重|\bIPW\b\s*权重|\bAIPW\b\s*权重|倾向权重|最大权重)(?:最大值|峰值)?\s*(?:高达|突破|超过|超|飙升至|达|>|＞|=|:|：|≈)\s*(?:20\.\d*[1-9]\d*|2[1-9](?:\.\d+)?|[3-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)(?![0-9%％])/iu.test(
            clause,
          ) ||
          /极端(?:逆概率|倾向)?权重[^，。；\n]{0,18}(?:未(?:做|进行|执行)?(?:修剪|截断|缩尾)|不予截断|直接用于加权)/iu.test(
            clause,
          ));
      if (overlapOrExtremeWeightViolation) {
        propViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Post-weighting / post-matching |SMD| > 0.10 (or standardized % bias > 10%) spun as completely balanced / eliminating selection bias
      const postClause = clause.replace(/(?:匹配前|加权前|修剪前)[^，,；;。\n]{0,38}/gu, ' ');
      const hasPostSmdOver10 =
        /(?:配平后|加权后|匹配后|校准后|修剪后)[^，。；\n]{0,24}?(?:最大)?(?:绝对)?(?:\|?\s*SMD\s*\|?(?:_?max)?|标准化均值差(?:绝对值)?)\s*(?:=|≈|:|：|达|达到|高达|升至|仍为|仍达|>|＞|为)\s*(?:0\.(?:10\d*[1-9]|1[1-9]\d*|[2-9]\d*)|[1-9](?:\.\d+)?)(?![0-9%％])|(?:配平后|加权后|匹配后)[^，。；\n]{0,22}?标准化(?:均值)?偏差\s*(?:=|≈|:|：|为|达|达到|高达|>|＞)\s*(?:10\.\d*[1-9]|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?)\s*[%％]/iu.test(
          postClause,
        );
      if (
        hasPostSmdOver10 &&
        (PROPENSITY_FULL_BALANCE_CLAIM_RE.test(postClause) || PROPENSITY_FULL_BALANCE_CLAIM_RE.test(cleanSecProp))
      ) {
        propViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (d) Claiming IPW / AIPW completely eliminates all unobserved confounding / endogeneity on observational data, or E-value < 1.25 spun as immune
      const overclaimedUnobservedElimination =
        /(?:\bAIPW\b|\bIPW\b|双重稳健(?:估计)?|逆概率加权)[^。；\n]{0,28}(?<!不能|无法|并未|难以|不)(?:彻底消除|完全消除|100%\s*消除|完全排除)(?:了)?(?:一切|全部|所有)?(?:未观测混淆|遗漏变量偏误|内生性)/iu.test(
          clause,
        ) ||
        /\bE-value\b[^。；\n]{0,18}(?:=|≈|:|：|仅为|低至|为)\s*1\.(?:0\d*|1\d*|2[0-4]\d*)(?![0-9])[^。；\n]{0,30}(?<!不|未|非|难)(?:足以抵御强混淆|极难被未观测混淆推翻|完全不受未观测混淆影响)/iu.test(
          clause,
        );
      if (overclaimedUnobservedElimination) {
        propViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  // 3. ai_and_blind_compliance_ledger_ready
  const compViolations: string[] = [];
  let compMentioned = false;

  const ledgerObj =
    rawObj.complianceLedger && typeof rawObj.complianceLedger === 'object'
      ? (rawObj.complianceLedger as Record<string, unknown>)
      : rawObj.aiBlindComplianceLedger && typeof rawObj.aiBlindComplianceLedger === 'object'
        ? (rawObj.aiBlindComplianceLedger as Record<string, unknown>)
        : null;
  if (ledgerObj) {
    compMentioned = true;
    const blindScanObj =
      ledgerObj.blindScanSummary && typeof ledgerObj.blindScanSummary === 'object'
        ? (ledgerObj.blindScanSummary as Record<string, unknown>)
        : null;
    const pledgeObj =
      ledgerObj.dataIntegrityPledge && typeof ledgerObj.dataIntegrityPledge === 'object'
        ? (ledgerObj.dataIntegrityPledge as Record<string, unknown>)
        : null;
    const leakCnt = toFiniteCell(
      ledgerObj.leakCount ?? ledgerObj.totalLeaks ?? blindScanObj?.totalHits ?? blindScanObj?.totalHitCount,
    );
    if (ledgerObj.compliancePassed === false) {
      compViolations.push('合规核定台账：整体合规状态未通过');
    }
    if (
      requireBlind &&
      (ledgerObj.blindPassed === false ||
        blindScanObj?.blindReviewPassed === false ||
        (Number.isFinite(leakCnt) && leakCnt > 0))
    ) {
      compViolations.push(`双盲匿名核验台账：检出 ${Number.isFinite(leakCnt) && leakCnt > 0 ? leakCnt : 1} 处参赛身份或联系方式泄露隐患`);
    }
    if (ledgerObj.humanFieldworkVerified === false || pledgeObj?.fieldworkHundredPercentAuthenticOrDisclosed === false) {
      compViolations.push('智能辅助工具责任台账：未确认实地样本 100% 真实人工回收');
    }
    if (ledgerObj.humanStatAuditVerified === false || pledgeObj?.humanVerifiedAllStatistics === false) {
      compViolations.push('智能辅助工具责任台账：未确认核心统计参数经团队人工独立复核');
    }
  }

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '双盲与智能辅助合规台账';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/compliance[-_\s]*ledger|blind[-_\s]*anonymity|双盲匿名|智能辅助工具|合规披露台账/iu.test(methodAndTitle)) {
      compMentioned = true;
      if (
        warnings.some(w =>
          /BLIND_REVIEW_LEAK|SYNTHETIC_DATA_SUBSTITUTION|UNREVIEWED_AUTOMATED_CONCLUSION|MISSING_COMPLIANCE_LEDGER/iu.test(
            w,
          ),
        )
      ) {
        compViolations.push(`${displayTitle}：存在双盲身份泄露或未经人工核验的智能生成数据/结论`);
      }
    }
  }

  const docHeaderTitle =
    typeof input === 'object' && input !== null
      ? `${typeof (input as EditorContent).title === 'string' ? (input as EditorContent).title : ''}\n${typeof (input as EditorContent).subtitle === 'string' ? (input as EditorContent).subtitle : ''}`.trim()
      : '';
  const isDeclaredSimulationDemo = /模拟/u.test(docHeaderTitle);

  const complianceScanTargets = [
    ...(docHeaderTitle ? [{ title: '报告封面标题', text: docHeaderTitle }] : []),
    ...nonReferenceSections.map(s => ({ title: s.title, text: `${s.title}\n${s.text}` })),
  ];

  const BLIND_LEAK_RE =
    /(?:本团队|参赛团队|调查团队|课题组|我们|笔者|作者|本院|我校)(?:来自|隶属于?|系|就读于|所在的?|为)\s*[\u4e00-\u9fa5]{2,18}(?:大学|学院)|(?:参赛院校|所在院校|学校名称|单位署名|参赛单位)\s*[:：]\s*(?!已脱敏|已匿名|已隐去|匿名|脱敏|样本)[\u4e00-\u9fa5]{2,18}(?:大学|学院)|(?:北京|清华|复旦|上海交通|浙江|南京|武汉|中山|中国人民|对外经济贸易|中央财经|上海财经|中南财经政法|西南财经|东北财经|江西财经|浙江工商|浙江财经|安徽财经|山东财经|首都经济贸易|厦门|南开|四川|山东|吉林|华中科技|西安交通|同济|东南|北京师范|华东师范|暨南)大学[\u4e00-\u9fa5]{0,12}(?:统计|经济|管理|商|数学|数据科学|金融|社会|公共管理|会计|信息)学院|(?:指导教师|指导老师|带队老师|带队教师|责任导师|致谢导师)\s*[:：]\s*(?!参赛调研团队|已脱敏|已匿名|匿名|已隐去|脱敏|姓名|无|签名|[|，。；、])[\u4e00-\u9fa5]{2,4}(?:教授|副教授|讲师|老师|博士)?|(?:衷心感谢|特别鸣谢|特别感谢|诚挚感谢|谨向)[^，。；|\n]{0,12}[\u4e00-\u9fa5]{2,4}(?:教授|副教授|导师|老师)(?:的悉心指导|在百忙之中|给予的指导|对本研究|在抽样|在建模)|致谢[^。；|\n]{0,40}(?:感谢|鸣谢)[^。；|\n]{0,28}(?!匿名|样本|受访|社区居委会)(?:[\u4e00-\u9fa5]{2,12}(?:大学|学院)|[\u4e00-\u9fa5]{2,4}(?:教授|导师|老师))|(?:学号|工号|队员学号|队长学号)\s*[:：#]\s*(?!已脱敏|已匿名|匿名|脱敏)[A-Za-z]?\d{6,14}|(?:联系电话|队长电话|手机号码?|联系手机)\s*[:：]\s*1[3-9]\d{9}|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(?:edu\.cn|ac\.cn|com|cn|org|net)\b|(?:国家(?:自然|社会)科学基金|教育部人文社科(?:研究|规划)?(?:基金|项目)|省(?:自然|社会|软)科学基金|大学生创新创业训练计划|(?:基金|课题|项目)(?:资助|立项|批准)(?:编)?号)(?:项目)?[^，。；|\n]{0,16}?(?:批准号|项目编号|立项号|资助号)?\s*[（(:：=#]\s*(?!已脱敏|已匿名|匿名|脱敏)[0-9A-Za-z\-]{5,20}|(?<![A-Za-z])[A-Za-z]:\\Users\\[^\s，。；"'<>|]+|\b[CDEF]:\\(?:Documents|Desktop|Projects|Work)[\\A-Za-z0-9_.\-]+|(?<![A-Za-z0-9_:])\/(?:Users|home)\/[^\s，。；"'<>|]+/iu;

  for (const target of complianceScanTargets) {
    if (COMPLIANCE_TOPIC_RE.test(target.text) || (requireBlind && BLIND_LEAK_RE.test(target.text))) {
      compMentioned = true;
    }
    for (const rawClause of target.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || COMPLIANCE_NEG_GUARD_RE.test(clause)) continue;
      if (/^\|\s*(?:0?\d+|---)\s*\|.*\|\s*(?:通过|合规受控|状态|红线合规状态)\s*\|$/u.test(clause)) continue;

      // (a) Survey sample / questionnaire responses synthesized or generated by intelligent/automated tools instead of real fieldwork
      const syntheticDataSubstitution =
        !isDeclaredSimulationDemo &&
        (/(?:调查(?:样本|数据|问卷)|问卷(?:答卷|样本|数据)|原始(?:调查)?(?:样本|数据|答卷)|有效答卷|实地(?:样本|回收数据)|受访者答卷)[^。；\n]{0,28}(?:由|采用|通过|借助|利用|依赖)[^。；\n]{0,22}(?:智能(?:辅助)?工具|生成式(?:人工智能)?(?:辅助工具)?|\bAI\b(?:\s*工具)?|人工智能(?:工具)?|自动化?程序|自动脚本|虚拟角色|硅基样本)[^。；\n]{0,22}(?:直接)?(?:合成|伪造|模拟生成|虚拟生成|批量生成|自动生成|自动作答|代填|替代实地(?:回收|调查|抽样|拦访))(?:替代|代替|充当|冒充)?/iu.test(
          clause,
        ) ||
          /(?:以|用|均用|使用|采用)(?:智能(?:辅助)?工具|生成式人工智能|\bAI\b|合成样本|虚拟样本|硅基样本|合成虚拟答卷)[^。；\n]{0,20}(?:直接)?(?:替代|代替|取代|顶替)(?:实地(?:抽样|调查|回收|访谈)|真实受访者)/iu.test(
            clause,
          ));
      if (syntheticDataSubstitution) {
        compViolations.push(`${target.title}：${clause}`);
        continue;
      }

      // (b) Core statistical conclusions / parameter estimates auto-generated without human verification
      const unreviewedAutoConclusion =
        /(?:核心(?:统计|实证)?结论|回归(?:结果|系数|参数|模型)|统计(?:检验|量|结果|推断)|参数估计|显著性(?:水平|结论)|假设检验(?:结果|结论)?|研究结论|全篇报告正文)[^。；\n]{0,28}(?:完全|全部|直接|均)?(?:由(?:智能(?:辅助)?工具|生成式人工智能(?:辅助工具)?|\bAI\b(?:\s*工具)?|自动(?:化)?程序|分析程序))?[^。；\n]{0,18}(?:自动生成|一键生成|直接输出|(?:自动|直接|独立)(?:生成|得出|输出|撰写|判定))[^。；\n]{0,24}(?:且|并|而)?(?:未经|未做|无需|省略|跳过|未开展|免除)[^。；\n]{0,14}(?:人工(?:独立|逐项)?(?:复核|核验|校验|审核|复算)|团队复核)|(?:未经|未做|省略|跳过)(?:人工(?:独立|逐项)?(?:复核|核验|复算|校验|审校)|团队核验)[^。；\n]{0,24}直接(?:采信|照搬|引用|写入)[^。；\n]{0,22}(?:智能(?:辅助)?工具|生成式人工智能|\bAI\b|自动输出)[^。；\n]{0,18}(?:统计结论|回归参数|参数|结果|实证(?:结论|推论))/iu.test(
          clause,
        );
      if (unreviewedAutoConclusion) {
        compViolations.push(`${target.title}：${clause}`);
        continue;
      }

      // (c) Explicit refusal, hiding, or omission of intelligent-tool compliance disclosure ledger
      const missingComplianceDisclosure =
        /(?:未附|缺失|故意省略|省略|隐瞒|拒绝(?:提供|附上|披露))[^。；\n]{0,22}(?:智能辅助工具|生成式人工智能|\bAI\b\s*(?:辅助)?工具)[^。；\n]{0,18}(?:规范使用说明|使用说明|规范披露台账|披露台账|权责边界表|合规声明)/iu.test(
          clause,
        );
      if (missingComplianceDisclosure) {
        compViolations.push(`${target.title}：${clause}`);
        continue;
      }

      // (d) 12-dimension blind-review self-identification leak
      if (requireBlind && BLIND_LEAK_RE.test(clause)) {
        compViolations.push(`${target.title}：${clause}`);
      }
    }
  }

  const outcomes: Readonly<
    Record<RakingAipwComplianceId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    post_stratification_or_skew_bounded: {
      mentioned: skewSections.length > 0 || structuredRakingMentioned,
      violated: skewViolations.length > 0,
      hits: skewViolations,
    },
    propensity_overlap_balance_verified: {
      mentioned: propSections.length > 0 || structuredPropensityMentioned,
      violated: propViolations.length > 0,
      hits: propViolations,
    },
    ai_and_blind_compliance_ledger_ready: {
      mentioned: compMentioned,
      violated: compViolations.length > 0,
      hits: compViolations,
    },
  };

  const checks: RakingAipwComplianceCheck[] = RAKING_AIPW_COMPLIANCE_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}

// ============================================================================
// Wave 42: Benjamini-Hochberg FDR Multiplicity Control, Qualitative-Quantitative
// 1:1 Triangulation Mapping, and Pilot vs Formal Sample Isolation Checks (#23-#25)
// ============================================================================

export const FDR_TRIANGULATION_PILOT_IDS = [
  'fdr_multiplicity_control_verified',
  'qual_quant_triangulation_mapped',
  'pilot_and_formal_sample_separated',
] as const;

export type FdrTriangulationPilotId = (typeof FDR_TRIANGULATION_PILOT_IDS)[number];

export type FdrTriangulationPilotBackendId =
  | 'uncorrected_multiple_testing_p_inflation'
  | 'orphan_qualitative_interview_decoupled_from_quant'
  | 'pilot_sample_confused_with_formal_sample';

export type FdrTriangulationPilotRuleSpec = {
  id: FdrTriangulationPilotId;
  backendRuleId: FdrTriangulationPilotBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence' | 'design';
  label: string;
  advice: string;
};

export const FDR_TRIANGULATION_PILOT_SPECS: readonly FdrTriangulationPilotRuleSpec[] = [
  {
    id: 'fdr_multiplicity_control_verified',
    backendRuleId: 'uncorrected_multiple_testing_p_inflation',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '多重并列假设检验与多亚组比较执行 FDR 或族系误差校正',
    advice:
      '同一章节密集开展 6 组及以上并列双变量检验、多亚组两两比较或相关性矩阵显著性筛查时，未校正第一类错误将急剧膨胀；须执行 Benjamini–Hochberg 错误发现率（FDR q 值）或 Holm–Bonferroni 族系误差校正并报告校正后显著保留率（严禁把 q_BH >= 0.05 强行宣称为通过多重校正显著）。',
  },
  {
    id: 'qual_quant_triangulation_mapped',
    backendRuleId: 'orphan_qualitative_interview_decoupled_from_quant',
    dimension: 'data',
    advisorId: 'evidence',
    label: '质性深访三级编码与正式量表构念及定量路径 1:1 三角互证',
    advice:
      '写入半结构化深度访谈、焦点小组或三级扎根编码专节与附录时，须交代双人背靠背编码一致性（Cohen\'s κ >= 0.70）与理论饱和检验，并将主轴编码范畴 1:1 映射对位至正式问卷测量构念、题项编号及定量显著回归路径开展混合方法三角互证，彻底杜绝“定性访谈与定量建模两张皮”。',
  },
  {
    id: 'pilot_and_formal_sample_separated',
    backendRuleId: 'pilot_sample_confused_with_formal_sample',
    dimension: 'design',
    advisorId: 'design',
    label: '预调查小样本与正式推断样本分母严格隔离不混用',
    advice:
      '预调查小样本（通常 n = 30–60）仅用于核验跳题逻辑、Cronbach\'s α 信度、CITC 与极端组决断值题项纯化；修订定稿后须独立采集正式调查样本，严禁将预试问卷并入正式有效样本分母凑数，亦严禁直接拿预试小样本拟合正式多元回归、结构方程或外推总体规模。',
  },
];

export const FDR_TRIANGULATION_PILOT_BACKEND_PARITY: Readonly<
  Record<FdrTriangulationPilotId, FdrTriangulationPilotBackendId>
> = {
  fdr_multiplicity_control_verified: 'uncorrected_multiple_testing_p_inflation',
  qual_quant_triangulation_mapped: 'orphan_qualitative_interview_decoupled_from_quant',
  pilot_and_formal_sample_separated: 'pilot_sample_confused_with_formal_sample',
};
export const WAVE42_BENCHMARK_BACKEND_PARITY = FDR_TRIANGULATION_PILOT_BACKEND_PARITY;

const FDR_CORRECTION_EVIDENCE_RE =
  /(?<![A-Za-z])(?:FDR|BH[-_\s]*FDR|Benjamini[–\-—\s]*Hochberg|Holm(?:[–\-—\s]*Bonferroni)?|Bonferroni|Scheff[eé]|Tukey(?:\s*HSD)?|Dunnett|Sidak|Šidák|Storey|Games[–\-—\s]*Howell|Tamhane)(?![A-Za-z])|\bq_?\{?BH\}?\b|\bp_?\{?(?:Holm|adj|bonf)\}?\b|错误发现率|族系误差(?:率|校正|控制)|多重(?:假设|比较|检验)(?:误差)?(?:校正|修正|控制)|校正后\s*(?:q|p)\s*值?|(?<![A-Za-z])q\s*值|(?<![A-Za-z])q\s*[=<>＜＞≤≥≈]\s*0\.\d+|π\^?_?0/iu;
const FDR_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范)[^。；\n]{0,44}(?:未(?:做|经|执行)?(?:校正)?[^。；\n]{0,16}(?:多重|假设|比较|假阳性)|多重(?:比较|假设|检验)(?:校正|未校正|假阳性|膨胀)|假阳性(?:率)?膨胀|(?:第)?一类错误膨胀|\bp\s*值膨胀|强(?:行宣)?称[^。；\n]{0,12}(?:多重|显著))/iu;
const FDR_HONEST_LOSS_ACK_RE =
  /(?:经\s*(?:BH|FDR|Holm|Bonferroni|多重比较)[^。；\n]{0,20}(?:校正后)?(?:不再显著|未达显著|失去显著性|转为不显著|未通过|过滤)|未通过[^，。；\n]{0,16}(?:FDR|BH|Holm|Bonferroni|多重比较)?[^，。；\n]{0,12}(?:校正|阈值|门槛)|校正后(?:不再|不|未(?:达)?)显著|退守探索性|边缘线索|假阳性过滤|剔除伪显著|不作为稳健显著|边缘显著[^。；\n]{0,22}(?:审慎|退守|不作核心结论|假阳性))/iu;
const PARALLEL_BIVARIATE_TEST_CUE_RE =
  /两两(?:比较|检验|对照|配对|事后)|多组(?:两两|并列|差异)|事后(?:多重)?比较|多重(?:假设|比较|检验)|逐一(?:检验|比较|相关)|逐题(?:差异|相关性?|检验|比较)?|逐项(?:独立)?(?:检验|比较)|并列(?:开展|进行|罗列|假设|检验|比较)|假设逐一检验|双变量(?:相关性?|差异性?|假设|相关矩阵)?(?:逐一)?(?:检验)?|相关(?:系数)?矩阵|Spearman\s*相关矩阵|Pearson\s*相关矩阵|独立样本\s*t|配对样本\s*t|Welch'?s\s*t|Student'?s\s*t\s*检验|Mann[–\-—\s]*Whitney|Kruskal[–\-—\s]*Wallis|卡方检验|列联卡方|单因素方差分析|(?<![A-Za-z])ANOVA(?![A-Za-z])|分亚组(?:两两)?比较|多亚组(?:两两)?比较|亚组比较|\bH[1-9]\d?\s*[:：—\-]/iu;
const JOINT_MULTIVARIATE_MODEL_GUARD_RE =
  /在控制其他变量后|多元(?:线性)?回归|(?<![A-Za-z])OLS(?![A-Za-z])\s*回归|[三四五六七八九十\d]+自变量\s*OLS|二元\s*Logistic|多分类\s*Logistic|结构方程(?:模型)?|潜变量结构方程|(?<![A-Za-z])(?:SEM|AIPW|DID)(?![A-Za-z])|调整\s*\$?R\^2/iu;

const QUAL_DEDICATED_TITLE_RE =
  /(?:深度|半结构化|定性|(?<![异同均等])质性|个案|焦点小组)访谈|访谈(?:实录|记录|摘录|整理|分析|结果|纪要|编码)|焦点小组|扎根(?:理论|编码)|三级编码|(?<![异同均等])质性(?:访谈|分析|编码|研究)/u;
const QUAL_TOPIC_RE =
  /(?:深度|半结构化|前哨|定性|(?<![异同均等])质性|个案|焦点小组)访谈|访谈(?:分析|实录|记录|结果|原话|摘录|整理|提纲|结论|纪要|部分|内容|语料|编码|总结)|焦点小组|扎根(?:理论|编码)|开放(?:式)?编码|主轴(?:编码|范畴)|选择性编码|三级编码|(?<![异同均等])质性(?:访谈|分析|编码|研究)|Cohen'?s?\s*(?:κ|kappa)|(?<![A-Za-z])kappa(?![A-Za-z])|编码(?:员间)?一致性|三角互证|(?:定性|(?<![异同均等])质性)(?:访谈|分析|深访|编码)?(?:与|同|和)定量|访谈与问卷/iu;
const QUAL_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|防范|根治|克服|消弭)[^。；\n]{0,44}(?:定性(?:与|和)?定量两张皮|两张皮|访谈[^。；\n]{0,16}脱节|访谈脱离(?:问卷|定量|量表)|零构念映射|零三角互证|孤立(?:访谈|质性)|编码一致性(?:不足|偏低))/iu;
const QUAL_TRIANGULATION_EVIDENCE_RE =
  /\bQ\d{1,2}(?:\s*[-–—~至]\s*Q?\d{1,2})?\b|问卷(?:测量)?构念|量表(?:构念|维度|题项)|构念(?:映射|转译|对照)|一对一映射|逐项焊接|问卷构念对照|三角互证|收敛互证|交叉互证|双向印证|边界互补修正|混合方法(?:三角)?互证|(?:映射|对位|对应|转化|转译|挂钩|衔接|锚定|落位|落入|印证|呼应|耦合|提炼为|操作化为)[^。；\n]{0,28}(?:正式)?(?:问卷|量表|测量构念|构念|潜变量|题项|指标|维度|定量|实证路径|回归|模型|\bQ\d+\b)|(?:问卷|量表|构念|维度|定量(?:模型|路径|回归|结果)|实证(?:路径|结果|结论))[^。；\n]{0,24}(?:对照表|映射表|互证|印证|收敛|耦合)|(?:主轴|核心)(?:编码|范畴)[^。；\n]{0,42}(?:问卷|构念|量表|题项|回归|路径|\bQ\d+\b)/iu;

const PILOT_TOPIC_RE =
  /预调查|预调研|预测试|预试|试调查|前测|小样本预试/u;
const PILOT_NEG_OR_ISOLATED_GUARD_RE =
  /(?:严禁|禁止|不得|不可|绝不|切勿|杜绝|避免|不予|并未|未将|不将|不并入|未并入|不混入|未混入|不计入|未计入|不纳入|未纳入|全量隔离|严格隔离|独立封存|单独封存|封存不|独立于|剔除后不|剔除预调查|剔除预试|排除预调查)[^。；\n]{0,44}(?:并入|混入|计入|纳入|合入|充作|替代|用于正式|正式(?:调查|有效|分析|大|总)*(?:样本|问卷|分母)|预调查|预试|前测|正式多元回归)|(?:预调查|预调研|预测试|预试|试调查|前测)[^。；\n]{0,36}(?:不并入|不计入|不纳入|不混入|独立封存|独立于|严格隔离于)[^。；\n]{0,18}正式(?:调查|有效|分析|大|总)*(?:样本|问卷|分母)/iu;

export type FdrTriangulationPilotCheck = {
  id: FdrTriangulationPilotId;
  backendRuleId: FdrTriangulationPilotBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence' | 'design';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type FdrTriangulationPilotAuditResult = {
  clean: boolean;
  checks: FdrTriangulationPilotCheck[];
  failedIds: FdrTriangulationPilotId[];
  failedBackendRuleIds: FdrTriangulationPilotBackendId[];
};

export function auditFdrTriangulationAndPilotPitfalls(
  input: EditorContent | string,
): FdrTriangulationPilotAuditResult {
  const rawInputObj =
    typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : null;
  const normalizedSections: readonly ReportSection[] =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '四、多重比较校正、质性定量互证与预调查隔离核验', body: input, source: '' }]
      : Array.isArray(input?.report) && input.report.length > 0
        ? input.report
        : Array.isArray(rawInputObj?.sections)
          ? (rawInputObj!.sections as readonly ReportSection[])
          : [];

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = Array.isArray(section?.blocks)
      ? section.blocks
          .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
          .filter(Boolean)
      : [];
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const bodyAndAbstractSections = rawSections.filter(
    s => (s.part === 'body' || s.part === 'abstract') && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const nonReferenceSections = rawSections.filter(
    s => s.part !== 'references' && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullAnalysisText = bodyAndAbstractSections.map(s => s.text).join('\n');
  const fullNonRefText = nonReferenceSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawObj = rawInputObj ?? {};
  const qualityResultList: readonly Record<string, unknown>[] = Array.isArray(
    (input as EditorContent)?.quality?.results,
  )
    ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
    : [];
  const topResultList: readonly Record<string, unknown>[] = Array.isArray(rawObj.results)
    ? (rawObj.results as readonly Record<string, unknown>[])
    : [];
  const rawResultList: readonly Record<string, unknown>[] = [...qualityResultList, ...topResultList];

  const toFiniteCell = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/[%％|]$/u, ''))
        : Number.NaN;

  // 1. fdr_multiplicity_control_verified (#23)
  const fdrViolations: string[] = [];
  let fdrMentioned = false;
  let structuredFdrVerified = false;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '多重假设检验校正表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/fdr|multiplicity|multiple[-_\s]*test|benjamini|holm|bonferroni|多重(?:假设|比较|检验)|族系误差|错误发现率/iu.test(methodAndTitle)) {
      fdrMentioned = true;
      let snapBad = false;
      if (
        warnings.some(w =>
          /UNCORRECTED_MULTIPLE_TESTING|P_INFLATION_UNADJUSTED|FDR_Q_OVER_005_SPUN_SIGNIFICANT|FDR_Q_ABOVE_005_SIGNIFICANT_SPIN|MULTIPLICITY_UNCONTROLLED/iu.test(
            w,
          ),
        )
      ) {
        fdrViolations.push(`${displayTitle}：多重检验未执行 FDR/Holm 校正或校正后未达显著却强称显著`);
        snapBad = true;
      }
      const qIdx = headers.findIndex(h =>
        /^(?:q_?\{?bh\}?|fdr\s*q(?:\s*值)?|校正后\s*[qp](?:\s*值)?|p_?\{?(?:holm|adj|bonf)\}?)(\s*值)?$/iu.test(h.trim()),
      );
      const sigColIdx = headers.findIndex(h => /校正后显著|稳健显著|结论|significant/iu.test(h.trim()));
      if (!snapBad && qIdx >= 0 && sigColIdx >= 0) {
        for (const r of rows) {
          if (!Array.isArray(r) || qIdx >= r.length || sigColIdx >= r.length) continue;
          const qVal = toFiniteCell(r[qIdx]);
          if (
            Number.isFinite(qVal) &&
            qVal >= 0.05 &&
            /^(?:是|显著|通过|true|yes|稳健显著)$/iu.test(String(r[sigColIdx] ?? '').trim())
          ) {
            fdrViolations.push(`${displayTitle}：校正后 q/p_adj = ${qVal} >= 0.05 却标记为显著通过`);
            snapBad = true;
            break;
          }
        }
      }
      if (!snapBad && qIdx >= 0 && !FDR_HONEST_LOSS_ACK_RE.test(fullAnalysisText)) {
        const numericQs = rows
          .filter(r => Array.isArray(r) && qIdx < r.length)
          .map(r => toFiniteCell((r as unknown[])[qIdx]))
          .filter(v => Number.isFinite(v));
        if (
          numericQs.length > 0 &&
          numericQs.every(v => v >= 0.05) &&
          /(?:均|全部|悉数|依然|仍然)?(?:通过(?:了)?(?:多重|FDR|BH|Holm)(?:比较)?校正|校正后(?:依然|均|全部)?显著)/iu.test(fullAnalysisText)
        ) {
          fdrViolations.push(`${displayTitle}：校正后最小 q/p_adj = ${Math.min(...numericQs)} >= 0.05 却宣称通过多重校正显著`);
          snapBad = true;
        }
      }
      if (!snapBad) {
        structuredFdrVerified = true;
      }
    }
  }

  const missingFdrPhraseRe =
    /(?:未(?:做|进行|开展|执行|采用|实施|报告)|省略|跳过|忽略|缺失|缺乏|不做|未经)[^，。；\n]{0,26}(?:任何)?(?:多重(?:比较|假设|检验)?(?:误差)?(?:校正|修正|控制)|(?<![A-Za-z])(?:FDR|BH[-_\s]*FDR|Holm|Bonferroni|Scheff[eé]|Tukey|Dunnett|Sidak|Šidák)(?![A-Za-z])|Benjamini[–\-—\s]*Hochberg|Holm[–\-—\s]*Bonferroni|族系误差(?:率)?(?:校正|控制)|错误发现率(?:控制|校正)?|\bp\s*值校正|\bq\s*值校正)/giu;
  const cleanFullForFdr = fullAnalysisText
    .replace(new RegExp(FDR_NEG_GUARD_RE.source, 'giu'), ' ')
    .replace(missingFdrPhraseRe, ' ');
  const hasGlobalFdrEvidence = FDR_CORRECTION_EVIDENCE_RE.test(cleanFullForFdr) || structuredFdrVerified;

  for (const sec of bodyAndAbstractSections) {
    const cleanSecText = sec.text.replace(new RegExp(FDR_NEG_GUARD_RE.source, 'giu'), ' ');
    if (FDR_CORRECTION_EVIDENCE_RE.test(sec.text) || PARALLEL_BIVARIATE_TEST_CUE_RE.test(sec.text)) {
      fdrMentioned = true;
    }

    let secCaught = false;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || FDR_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit admission of omitting multiplicity correction (FDR / Holm / Bonferroni)
      const explicitMissingFdr = new RegExp(missingFdrPhraseRe.source, 'iu').test(clause);
      if (explicitMissingFdr) {
        fdrMentioned = true;
        fdrViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }

      // (b) Adjusted q_BH >= 0.05 / p_Holm >= 0.05 spun as passing multiplicity-corrected significance
      const hasHighPostAdjPOrQ =
        /(?:(?<![A-Za-z])(?:q_?\{?BH\}?|FDR\s*q|p_?\{?(?:Holm|adj|bonf)\}?)(?![A-Za-z])|(?:FDR|BH|Holm|Bonferroni|多重比较)\s*校正后\s*(?:q|p)(?:\s*值)?)\s*(?:=|≈|:|：|达|高达|升至|为|>|＞|≥|>=)\s*(?:0\.(?:0[5-9]\d*|[1-9]\d*)|1\.0+)(?![0-9])/iu.test(
          clause,
        );
      const hasFalsePostAdjSpin =
        /(?<!不|未|非|难)(?:依然显著|仍然显著|稳健显著|均显著|显著成立|通过(?:了)?[^，。；\n]{0,16}(?:多重(?:比较|假设|检验)?|FDR|BH|Holm|Bonferroni)?(?:校正|显著性检验)|校正后(?:依然|仍然|仍|均|全部)?(?:显著|成立|高度显著))/iu.test(
          clause,
        );
      const highQValueSpin = !FDR_HONEST_LOSS_ACK_RE.test(clause) && hasHighPostAdjPOrQ && hasFalsePostAdjSpin;
      if (highQValueSpin) {
        fdrMentioned = true;
        fdrViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }

      // (c) Explicit claim of running >= 6 parallel hypothesis / pairwise / subgroup / bivariate tests all/mostly significant without FDR/Holm/Bonferroni
      const explicitManyTestsBoast =
        !hasGlobalFdrEvidence &&
        /(?:连续|并列|逐一|分别|同时|累计|共|合计|成批|批量|先后|一口气)?(?:对|开展|执行|罗列|进行|完成|报告|汇报|比较|检验|测试|运行)(?:了)?\s*(?:[6-9]|[1-9]\d+)\s*(?:组|项|对|个|次|道|条)[^。；\n]{0,30}?(?:并列假设|两两比较|亚组(?:两两)?比较(?:检验)?|子群比较|分组(?:差异)?检验|差异(?:性)?检验|双变量(?:检验|相关|差异)|独立样本\s*t|Welch'?s?\s*t|t\s*检验|卡方检验|方差分析|(?<![A-Za-z])ANOVA(?![A-Za-z])|秩和检验|相关(?:性)?检验|单因素检验|显著性检验|假设检验)[^。；\n]{0,34}?(?:均|全部|皆|悉数|全数|多达\s*\d+\s*(?:组|项|对))?(?:(?:达(?:到)?|呈|具(?:有)?)?(?:统计(?:学)?上?)?显著|\bp\s*[<＜≤=]\s*0\.0(?:50*|[0-4]\d*))/iu.test(
          clause,
        );
      if (explicitManyTestsBoast) {
        fdrMentioned = true;
        fdrViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
      }
    }

    // (d) Dense enumeration of >= 6 significant p < 0.05 parallel bivariate/subgroup/pairwise tests in one section without FDR/Holm/Bonferroni
    if (!secCaught && !hasGlobalFdrEvidence) {
      const sigPMatches =
        cleanSecText.match(/(?<![A-Za-z_])p\s*(?:<|＜|=|≈|≤|<=|\\le|\\lt)\s*0\.0(?:0\d*|[1-4]\d*|50*)(?![0-9])/giu) ?? [];
      const hTagMatches =
        cleanSecText.match(/(?<![A-Za-z0-9_])H(?:[1-9]|[12]\d)(?![A-Za-z0-9_])[^，,；。\n]{0,30}?(?:成立|支持|显著|\bp\s*<\s*0\.05)/giu) ?? [];
      const isParallelTestSection =
        PARALLEL_BIVARIATE_TEST_CUE_RE.test(`${sec.title}\n${cleanSecText}`) &&
        (!JOINT_MULTIVARIATE_MODEL_GUARD_RE.test(cleanSecText) ||
          /两两比较|事后(?:多重)?比较|逐题(?:差异|检验|比较)|逐项(?:独立)?检验|并列假设检验/u.test(cleanSecText));
      if ((sigPMatches.length >= 6 && isParallelTestSection) || hTagMatches.length >= 6) {
        fdrMentioned = true;
        fdrViolations.push(`${sec.title}：同章密集罗列 ${Math.max(sigPMatches.length, hTagMatches.length)} 组显著性检验结果却未执行 BH-FDR 或 Holm–Bonferroni 多重比较校正`);
      }
    }
  }

  // 2. qual_quant_triangulation_mapped (#24)
  const qualViolations: string[] = [];
  let qualMentioned = false;
  let structuredQualVerified = false;
  const qualKappaHonestAckRe =
    /(?:(?:编码|一致性|信度|κ|kappa)[^。；\n]{0,18}(?:低于|未达|不足|偏低|欠佳|不合格|未通过|未达标)|低于\s*0\.[678]\d*\s*(?:阈值|门槛)|修订编码(?:本|手册)|重新(?:定义范畴|培训)|复议修订|合并歧义范畴)/iu;
  const qualKappaSpinRe =
    /(?:编码)?(?:信度|一致性)(?:良好|优秀|理想|达标|较高|合格|可靠|高)|高度一致|编码可靠|编码达标|通过(?:了)?(?:编码)?(?:信度|一致性)(?:检验|核验)/iu;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '混合方法三角互证表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/mixed[-_\s]*triangulation|mixed[-_\s]*methods|triangulation|三角互证|三级编码|质性编码|质性定量互证/iu.test(methodAndTitle)) {
      qualMentioned = true;
      let snapBad = false;
      if (
        warnings.some(w =>
          /LOW_COHENS_KAPPA|DECOUPLED_QUAL_QUANT|ORPHAN_QUALITATIVE|ORPHAN_INTERVIEW_CODING|ZERO_CONSTRUCT_MAPPING|TRIANGULATION_RATE_ZERO/iu.test(
            w,
          ),
        )
      ) {
        qualViolations.push(`${displayTitle}：质性编码一致性偏低或同定量量表构念缺失对位互证`);
        snapBad = true;
      }
      const kappaIdx = headers.findIndex(h => /cohen'?s?\s*(?:κ|kappa)|(?<![A-Za-z])kappa(?![A-Za-z])|κ|编码一致性/iu.test(h.trim()));
      const rateIdx = headers.findIndex(h => /互证(?:完整)?率|concordance[-_\s]*rate/iu.test(h.trim()));
      if (!snapBad && (kappaIdx >= 0 || rateIdx >= 0)) {
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          if (kappaIdx >= 0) {
            const kVal = toFiniteCell(r[kappaIdx]);
            if (
              Number.isFinite(kVal) &&
              kVal > 0 &&
              kVal < 0.6 &&
              qualKappaSpinRe.test(fullNonRefText) &&
              !qualKappaHonestAckRe.test(fullNonRefText)
            ) {
              qualViolations.push(`${displayTitle}：双人编码一致性 Cohen's κ = ${kVal} < 0.60 仍宣称信度达标`);
              snapBad = true;
              break;
            }
          }
          if (rateIdx >= 0) {
            const rVal = toFiniteCell(r[rateIdx]);
            if (Number.isFinite(rVal) && rVal === 0) {
              qualViolations.push(`${displayTitle}：质性编码与定量构念互证完整率为 0%`);
              snapBad = true;
              break;
            }
          }
        }
      }
      if (!snapBad) {
        structuredQualVerified = true;
      }
    }
  }

  const explicitDecoupledQualRe =
    /(?:(?:深度|半结构化|前哨|定性|(?<![异同均等])质性)?访谈(?:分析|记录|结果|结论|部分|内容|语料|编码)?|焦点小组|(?<![异同均等])质性(?:分析|编码|研究|访谈)|扎根(?:编码|理论)|三级编码)[^。；\n]{0,36}(?:未(?:映射|对应|对位|衔接|关联|转化为|纳入|与|同|向)|没有(?:与|同)|脱离|独立于|不涉及)[^。；\n]{0,26}(?:正式)?(?:问卷|量表|测量构念|构念|测量维度|潜变量|题项|定量(?:模型|回归|实证|分析|结果|路径)|实证(?:模型|检验|路径))|(?:未做|未开展|未进行|省略|缺失|跳过|缺乏)[^。；\n]{0,22}(?:构念映射|质性(?:与)?定量(?:三角)?互证|三角互证|编码与量表对位)|(?:(?:定性|(?<![异同均等])质性)(?:访谈|分析|深访|编码)?(?:与|同|和)定量(?:建模|问卷|量表|模型|回归|分析|实证)?|访谈与问卷)[^。；\n]{0,22}(?:完全)?(?:脱节|割裂|各自独立|互不关联|呈?两张皮|毫无关联|缺乏(?:构念)?(?:映射|互证)|零构念映射|零三角互证|零互证)|(?:访谈(?:实录|摘录|总结)|(?<![异同均等])质性编码)[^。；\n]{0,24}仅作(?:独立|孤立|感性|零散)*(?:故事|背景|原话|个案)(?:展示|罗列|堆砌|点缀)/iu;

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    const cleanedBodyForQual = sec.text.replace(new RegExp(QUAL_NEG_GUARD_RE.source, 'giu'), ' ');
    const interviewQuoteMatches =
      cleanedBodyForQual.match(
        /(?<![-–—~至A-Za-z0-9])R0[1-9](?![-–—~至A-Za-z0-9])\s*(?:[:：，,]|表示|反映|提到|指出|认为|坦言|谈到|觉得|回忆|说|称|讲述|分享|受访)|(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四五六七八])\s*(?:[:：，,]|表示|反映|提到|指出|认为|坦言|谈到|觉得|回忆|说|称|讲述|分享)/gu,
      ) ?? [];
    const hasSubstantialQualBody =
      /开放(?:式)?编码[^。]{0,120}主轴(?:编码|范畴)|(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四])[\s\S]{8,400}(?:受访者|被访者|访谈对象)\s*(?:R?0?[1-9]|[A-HK-Z]\b|[一二三四])/u.test(
        cleanedBodyForQual,
      );
    if (!QUAL_TOPIC_RE.test(secProbe) && interviewQuoteMatches.length < 2 && !hasSubstantialQualBody) continue;

    let secHasClauseViolation = false;
    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || QUAL_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit admission of decoupling qualitative interviews / coding from quantitative constructs & models
      if (explicitDecoupledQualRe.test(clause)) {
        qualMentioned = true;
        qualViolations.push(`${sec.title}：${clause}`);
        secHasClauseViolation = true;
        continue;
      }

      // (b) Low inter-coder Cohen's kappa (< 0.60) spun as reliable / passing coding consistency check
      const hasLowKappa =
        /(?:Cohen'?s?\s*(?:κ|kappa)|编码(?:员间)?一致性(?:系数)?|双人(?:独立|背靠背)?编码(?:\s*一致性)?(?:\s*κ|\s*kappa|\s*系数)?|\bKappa\b\s*系数?)[^，。；\n]{0,18}?(?:=|≈|:|：|为|达|仅|仅为|低至)\s*0\.[0-5]\d*(?![0-9])/iu.test(
          clause,
        );
      const lowKappaSpin =
        hasLowKappa &&
        qualKappaSpinRe.test(clause) &&
        !qualKappaHonestAckRe.test(clause) &&
        !/(?:不|未|非|难)(?:信度良好|一致性良好|达标)/u.test(clause);
      if (lowKappaSpin) {
        qualMentioned = true;
        qualViolations.push(`${sec.title}：${clause}`);
        secHasClauseViolation = true;
      }
    }

    // (c) Dedicated qualitative interview / grounded-coding section or appendix with zero mapping to questionnaire constructs, Q-items, or quantitative paths
    const isQuestionnaireOrComplianceOnly =
      /调查问卷$|数据字典|双盲匿名|规范使用说明|人机协同/u.test(sec.title.trim()) &&
      !/访谈|三级编码|扎根|(?<![异同均等])质性/u.test(sec.title.trim());
    const isDedicatedQualSection =
      !isQuestionnaireOrComplianceOnly &&
      (QUAL_DEDICATED_TITLE_RE.test(sec.title) || interviewQuoteMatches.length >= 2 || hasSubstantialQualBody) &&
      cleanedBodyForQual.replace(/\s+/gu, '').length >= 18;
    if (isDedicatedQualSection) {
      qualMentioned = true;
      const cleanQualSec = secProbe
        .replace(new RegExp(QUAL_NEG_GUARD_RE.source, 'giu'), ' ')
        .replace(new RegExp(explicitDecoupledQualRe.source, 'giu'), ' ');
      const hasLocalOrGlobalTriangulation =
        QUAL_TRIANGULATION_EVIDENCE_RE.test(cleanQualSec) || structuredQualVerified;
      if (!secHasClauseViolation && !hasLocalOrGlobalTriangulation) {
        qualViolations.push(`${sec.title}：独立质性访谈或编码专节未映射正式问卷构念、题项编号或定量实证路径（缺乏混合方法三角互证）`);
      }
    }
  }

  // 3. pilot_and_formal_sample_separated (#25)
  const pilotViolations: string[] = [];
  let pilotMentioned = false;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '预调查与正式样本核验表';
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
    if (
      warnings.some(w =>
        /PILOT_POOLED_INTO_FORMAL|PILOT_USED_FOR_FORMAL_INFERENCE|PILOT_CONFUSED_WITH_FORMAL|PILOT_SAMPLE_CONFUSED_WITH_FORMAL/iu.test(
          w,
        ),
      )
    ) {
      pilotMentioned = true;
      pilotViolations.push(`${displayTitle}：预调查小样本被并入正式样本分母或直接用于正式推断`);
    }
  }

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!PILOT_TOPIC_RE.test(secProbe)) continue;
    pilotMentioned = true;

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || PILOT_NEG_OR_ISOLATED_GUARD_RE.test(clause)) continue;

      // (a) Pooling / merging / adding pilot small sample into the formal survey valid sample denominator
      const pooledPilotIntoFormal =
        /(?:将|把)?[^，。；\n]{0,20}?(?:小样本)?(?:预调查|预调研|预测试|预试|试调查|前测)(?:阶段)?(?:回收|保留|采集|获取)?(?:的)?(?:\s*[（(]?\s*(?:有效)?\s*\$?n\s*=\s*\d+\$?\s*[份)）]?|\s*\d+\s*份)?(?:有效)?(?:样本|问卷|答卷|数据|记录)?[^。；\n]{0,26}?(?:直接|一并|全部|顺带|合并|汇总|累加|连同)?(?:并入|混入|计入|纳入|合入|归入|算入|充入|汇总入|加总至|累加进|合并进|合并入|充实(?:到)?|合并为)[^。；\n]{0,24}?(?:正式(?:调查|抽样|施测|回收|实证|分析|有效|大|总)*(?:样本|总样本|问卷|答卷|分母|数据集)|总有效样本|最终有效(?:样本|分母)|全样本分母)|(?:预调查|预调研|预测试|预试|试调查|前测)(?:样本|问卷|答卷)?(?:\s*[（(]?\s*\$?n\s*=\s*\d+\$?\s*[)）]?|\s*\d+\s*份)?\s*(?:与|和|同|连同|加上)\s*正式(?:调查|抽样|施测|回收)?(?:样本|问卷|答卷)?(?:\s*[（(]?\s*\$?n\s*=\s*\d+\$?\s*[)）]?|\s*\d+\s*份)?[^。；\n]{0,22}?(?:合并(?:构成|计入|作为|使用|分析)|汇总(?:构成|计入)|累加|相加|合二为一|一并计入有效样本|共同构成正式)|正式(?:调查|有效|分析|大|总)*(?:样本|问卷|分母)[^。；\n]{0,26}?(?:包含|包括|含有|涵盖|计入|合并|纳入|混入|加上|算入)(?:了|有)?[^。；\n]{0,8}?(?:前期|此前|首轮|先期)?(?:预调查|预调研|预测试|预试|试调查|前测)[^。；\n]{0,22}?(?:\d+\s*份|样本|问卷)/iu.test(
          clause,
        );
      if (pooledPilotIntoFormal) {
        pilotViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (b) Running formal multivariate regression / SEM / LPA / citywide extrapolation directly on a small pilot sample
      const pilotUsedForFormalModel =
        /(?:直接)?(?:基于|利用|采用|以|用|凭|拿|仅凭)[^，。；\n]{0,16}?(?:小样本)?(?:预调查|预调研|预测试|预试|试调查|前测)(?:阶段)?(?:回收)?(?:的)?(?:\s*[（(]?\s*(?:有效)?\s*\$?n\s*=\s*\d+\$?\s*(?:份|人)?[)）]?\s*|\s*\d+\s*(?:份|人)\s*)?(?:有效)?(?:小)?(?:样本|问卷|数据)?(?:\s*[（(]?\s*(?:有效)?\s*\$?n\s*=\s*\d+\$?\s*(?:份|人)?[)）]?|\s*\d+\s*(?:份|人))?[^。；\n]{0,28}?(?:直接)?(?:开展|进行|构建|拟合|建立|运行|估计|跑|推算|外推)[^。；\n]{0,28}?(?:正式(?:多元|线性|逻辑|有序)?回归|多元(?:线性)?回归|(?<![A-Za-z])(?:OLS|Logistic|Logit|Probit|SEM|AIPW|PSM|LPA|fsQCA)(?![A-Za-z])\s*(?:回归|模型|估计|分群|组态)?|结构方程(?:模型)?|潜在剖面(?:分析|分群)?|双重稳健|(?:全市|全省|全国|总体)(?:市场规模|总体市场规模|总体推断|消费总额|需求总量|容量))|(?:正式(?:多元|实证)?(?:回归|建模|结构方程|推断)|全文核心实证)[^。；\n]{0,24}?(?:直接)?(?:基于|采用|使用|建立在)(?:预调查|预试|前测)[^。；\n]{0,18}?(?:n\s*=\s*[1-7]?\d|[1-7]?\d\s*份|小样本)/iu.test(
          clause,
        );
      if (pilotUsedForFormalModel) {
        pilotViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Misreporting tiny pilot sample / omitting formal survey and substituting pilot as formal total valid sample
      const pilotAsFormalTotal =
        /(?:未开展正式(?:调查|抽样|施测)|省略正式(?:调查|抽样|施测))[^。；\n]{0,26}?(?:直接)?(?:以|将|用)(?:预调查|预调研|预测试|预试|试调查|前测)|(?:将|把)?(?:预调查|预调研|预测试|预试|试调查|前测)[^。；\n]{0,24}?(?:回收|保留)?(?:小)?(?:有效)?(?:样本|问卷|答卷)?(?:量)?\s*(?:[（(]?\s*\$?n\s*=\s*\d+\$?\s*[)）]?|\d+\s*份?)?[^。；\n]{0,26}?(?:即作为|直接作为|作为|充当|当作|冒充|写为|记为|视为|作为全文|即为本次|替代)[^。；\n]{0,22}?(?:全文|正式(?:调查|推断|实证|有效|总)*)(?:有效)?(?:总样本|正式样本|推断样本|样本|分析数据)|正式(?:调查|推断|实证|有效)*(?:总)?样本(?:量)?(?:即为|就是|直接取自|等于)(?:预调查|预调研|预测试|预试|试调查|前测)/iu.test(
          clause,
        );
      if (pilotAsFormalTotal) {
        pilotViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  const outcomes: Readonly<
    Record<FdrTriangulationPilotId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    fdr_multiplicity_control_verified: {
      mentioned: fdrMentioned,
      violated: fdrViolations.length > 0,
      hits: fdrViolations,
    },
    qual_quant_triangulation_mapped: {
      mentioned: qualMentioned,
      violated: qualViolations.length > 0,
      hits: qualViolations,
    },
    pilot_and_formal_sample_separated: {
      mentioned: pilotMentioned,
      violated: pilotViolations.length > 0,
      hits: pilotViolations,
    },
  };

  const checks: FdrTriangulationPilotCheck[] = FDR_TRIANGULATION_PILOT_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const failed = checks.filter(c => c.violated);
  return {
    clean: failed.length === 0,
    checks,
    failedIds: failed.map(c => c.id),
    failedBackendRuleIds: failed.map(c => c.backendRuleId),
  };
}

// ============================================================================
// Wave 43 (Phase 62): Sharp RDD Continuity & Multi-Bandwidth / No High-Degree
// Global Polynomial (#26), Cross-Chapter & Cross-Carrier Sample/Metric
// Consistency (#27), and Entropy Balancing / Weighting Concentration & Kish
// n_eff Disclosure (#28) — Full 28-Rule Cross-Stack Matrix & 82/82 Bijection
// ============================================================================

export const RDD_CONSISTENCY_EBAL_IDS = [
  'rdd_continuity_and_bandwidth_verified',
  'cross_chapter_number_consistency_verified',
  'weighting_concentration_and_neff_reported',
] as const;
export const WAVE43_PITFALL_IDS = RDD_CONSISTENCY_EBAL_IDS;
export type RddConsistencyEbalId = (typeof RDD_CONSISTENCY_EBAL_IDS)[number];
export type RddConsistencyEbalBackendId =
  | 'rdd_manipulation_or_global_polynomial_overfit'
  | 'cross_chapter_sample_size_or_metric_contradiction'
  | 'entropy_or_weighting_extreme_concentration_unreported';

export type RddConsistencyEbalRuleSpec = {
  id: RddConsistencyEbalId;
  backendRuleId: RddConsistencyEbalBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence' | 'design';
  label: string;
  advice: string;
};

export const RDD_CONSISTENCY_EBAL_SPECS: readonly RddConsistencyEbalRuleSpec[] = [
  {
    id: 'rdd_continuity_and_bandwidth_verified',
    backendRuleId: 'rdd_manipulation_or_global_polynomial_overfit',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '断点回归具备密度连续性检验、多带宽稳健核验且禁用高阶全局多项式过拟合',
    advice:
      '开展精确或模糊断点回归（Sharp / Fuzzy RDD）识别阈值效应时，须采用三角核局部线性（或二阶局部多项式）估计，配套报告断点两侧驱动变量局部密度连续性检验（p >= 0.05）及 0.5h–2.0h 多档带宽敏感性序列；严禁在全样本硬套四阶及以上全局高次多项式过拟合，且密度检验显著（p < 0.05）提示存在跨线人为操纵时不得强称局部随机化有效。',
  },
  {
    id: 'cross_chapter_number_consistency_verified',
    backendRuleId: 'cross_chapter_sample_size_or_metric_contradiction',
    dimension: 'data',
    advisorId: 'evidence',
    label: '摘要、正本各章与图表间正式样本分母及核心统计参数前后一致无自相矛盾',
    advice:
      '摘要、正本各章、独立附录、路演幻灯片与政策内参五类载体汇报的正式有效总样本量（须同条件跳题体验子样本、预调查小样本及 Kish 加权有效样本量清晰区分）及核心统计量（总量表 Cronbach\'s α、整体 KMO、回归调整 R²）必须与主分母链和估计表严丝合缝，彻底杜绝跨章节数字前后打架。',
  },
  {
    id: 'weighting_concentration_and_neff_reported',
    backendRuleId: 'entropy_or_weighting_extreme_concentration_unreported',
    dimension: 'design',
    advisorId: 'design',
    label: '熵平衡或事后加权如实报告极端权重倍数与有效样本量保持率且不做隐瞒外推',
    advice:
      '实施熵平衡精确矩匹配（EBAL）、事后分层（Raking）或倾向得分加权时，须如实披露最大权重倍数（建议 w_max / mean(w) <= 10 并设上界截断）、加权设计效应 Deff_w 与 Kish 有效样本量 n_eff（保持率 >= 50%）；严禁隐瞒不报有效样本量坍缩或单样本超 10 倍极端权重却照常宣称无方差膨胀与高精度总体代表性。',
  },
];

export const RDD_CONSISTENCY_EBAL_BACKEND_PARITY: Readonly<
  Record<RddConsistencyEbalId, RddConsistencyEbalBackendId>
> = {
  rdd_continuity_and_bandwidth_verified: 'rdd_manipulation_or_global_polynomial_overfit',
  cross_chapter_number_consistency_verified: 'cross_chapter_sample_size_or_metric_contradiction',
  weighting_concentration_and_neff_reported: 'entropy_or_weighting_extreme_concentration_unreported',
};
export const WAVE43_BENCHMARK_BACKEND_PARITY = RDD_CONSISTENCY_EBAL_BACKEND_PARITY;

const RDD_TOPIC_RE =
  /断点回归|精确断点|模糊断点|回归断点|(?<![A-Za-z])(?:Sharp\s*RDD|Fuzzy\s*RDD|RDD|SRDD|FRDD)(?![A-Za-z])|Regression\s*Discontinuity|局部线性断点|准自然实验断点/iu;
const RDD_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|替代|不采用|未采用|拒绝)[^。；\n]{0,48}(?:[四五六七八九4-9]\s*(?:阶|次)[^。；\n]{0,14}多项式|全局高[阶次]多项式|高[阶次](?:全局)?多项式|Gelman|未(?:做|经)?密度|省略密度|跨线操纵|断点操纵|人为操纵)/iu;
const RDD_HONEST_SORTING_ACK_RE =
  /(?:提示(?:存在)?(?:人为|跨线|自选择)?(?:操纵|堆聚|堆积)|存在操纵风险|违背局部随机化|局部随机化(?:假定)?(?:失效|不成立|受损|不满足)|不满足局部随机化|连续性(?:假设)?未通过|违背连续性|不宜作(?:严格)?因果推断|退守(?:为)?(?:描述|条件关联|局部对比)|不再?(?:作|视为)(?:准自然实验|因果推断|局部随机化)|放弃断点因果|剔除堆聚区间)/iu;
const RDD_CONTINUITY_EVIDENCE_RE =
  /McCrary|Cattaneo|\brddensity\b|密度连续性|二项连续性|密度平滑连续|局部密度(?:连续性)?(?:\s*z)?\s*检验|(?:断点|阈值)(?:两侧|处)?(?:密度|连续性|操纵|堆积)检验|\bz_?\{?density\}?\b|无(?:人为)?跨线操纵/iu;
const RDD_BANDWIDTH_EVIDENCE_RE =
  /带宽|\bbandwidth\b|\bh_?\{?(?:IK|CCT|opt)\}?\b|Imbens[–\-—\s]*Kalyanaraman|0\.5\s*h|1\.5\s*h|2(?:\.0)?\s*h/iu;

const CONSISTENCY_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|防止|防范|消除|排查|杜绝出现|确保[^。；\n]{0,20}零|核对确保)[^。；\n]{0,44}(?:前后(?:数字|样本量|统计量|指标)?(?:自相)?矛盾|自相矛盾|前后不一致|跨章(?:节)?(?:数字|口径)?不一致|口径冲突|分母打架|数字打架|样本量不一致|数值冲突|数值漂移)/iu;
const PAREN_SUBGROUP_BREAKDOWN_RE =
  /[（(][^）)\n]{0,75}(?:体验者|子样本|观望|其中|含|分支|男性|女性|预调查|预试)[^）)\n]{0,75}[）)]/gu;
const SUBSAMPLE_OR_NONFORMAL_CLAUSE_RE =
  /预调查|预调研|预测试|预试|前测|试调查|子样本|分样本|体验者|使用过|未体验|观望者|潜在受访|受访子群|重叠子样本|高注意力净样本|净子样本|净样本|分支|深访|访谈|子群|亚组|分群|第\s*[1-9一二三四五]\s*类|年龄组|\d+\s*[-–—~至]\s*\d+\s*岁|岁(?:以[上下]|及以上)|[男女]性(?:组)?|城区|郊区|远郊|近郊|县城|乡镇|对照试点|平行对照|每组|单组|试验组|对照组|(?:图|表)[^。；\n]{0,26}的有效样本为|\bKish\b|\bn_?\{?eff\}?\b|加权有效样本|有效样本保持|最低(?:有效)?样本|理论样本量|公式(?:测算|计算)|至少需|模拟数据|教学模拟/iu;

const EBAL_WEIGHT_TOPIC_RE =
  /熵平衡|Entropy\s*Balancing|(?<![A-Za-z])(?:EBAL|IPW|AIPW|IPTW|Raking|IPF)(?![A-Za-z])|事后(?:分层)?(?:加权|校准)|迭代比例拟合|倾向得分加权|逆概率加权|配平权重|校准权重|加权校准|有效样本(?:量)?(?:保持率|留存率)|最大权重(?:倍数|比值|集中度)?|单样本(?:极端|最大)?权重|\bw_?\{?max\}?\b|\bKish\b|\bn_?\{?eff\}?\b|\bDeff_?w\b/iu;
const EBAL_WEIGHT_NEG_GUARD_RE =
  /(?:严禁|禁止|不得|不可|避免|杜绝|切勿|不能|防止|防范)[^。；\n]{0,48}(?:隐瞒(?:极端)?[^。；\n]{0,18}(?:权重|有效样本|n_?eff|Deff)|极端权重(?:超标|集中|膨胀|未截断)|超(?:过)?均值\s*10\s*倍|有效样本(?:量)?坍缩|不做截断|强称高精度)/iu;
const WEIGHT_TRIMMED_OR_HONEST_GUARD_RE =
  /已(?:按|对|执行|完成|设置)[^，。；\n]{0,24}(?:权重)?(?:上界)?(?:截断|修剪|缩尾|封顶)|(?<!未|不|无|未经|未做|不做|不予|未设)(?:执行|完成|设置)?\s*\[\s*0\.\d+\s*,\s*[1-9]\d*(?:\.\d+)?\s*\]\s*(?:权重)?(?:上界)?(?:截断|修剪)?|压平至|裁剪至|(?:仅作样本内|不作总体(?:规模)?(?:推算|外推)|不直接外推|退守样本内|收缩推断边界|代表性受限|方差膨胀(?:偏大|明显)|有效样本(?:量)?(?:折损|损耗)|审慎(?:限定|解释)|可接受边界)/iu;

export type RddConsistencyEbalCheck = {
  id: RddConsistencyEbalId;
  backendRuleId: RddConsistencyEbalBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence' | 'design';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type RddConsistencyEbalAuditResult = {
  clean: boolean;
  checks: RddConsistencyEbalCheck[];
  failedIds: RddConsistencyEbalId[];
  failedBackendRuleIds: RddConsistencyEbalBackendId[];
};

export function auditRddConsistencyAndEbalPitfalls(
  input: EditorContent | string,
): RddConsistencyEbalAuditResult {
  const rawInputObj =
    typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : null;
  const normalizedSections: readonly ReportSection[] =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '四、断点回归、跨章口径一致性与加权集中度核验', body: input, source: '' }]
      : Array.isArray(input?.report) && input.report.length > 0
        ? input.report
        : Array.isArray(rawInputObj?.sections)
          ? (rawInputObj!.sections as readonly ReportSection[])
          : [];

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const blockRawTexts = Array.isArray(section?.blocks)
      ? section.blocks
          .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
          .filter(Boolean)
      : [];
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      lines,
      text: lines.join('\n'),
    };
  });

  const nonReferenceSections = rawSections.filter(
    s => s.part !== 'references' && !/文献|参考/u.test(s.title) && s.lines.length > 0,
  );
  const fullNonRefText = nonReferenceSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawObj = rawInputObj ?? {};
  const qualityResultList: readonly Record<string, unknown>[] = Array.isArray(
    (input as EditorContent)?.quality?.results,
  )
    ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
    : [];
  const topResultList: readonly Record<string, unknown>[] = Array.isArray(rawObj.results)
    ? (rawObj.results as readonly Record<string, unknown>[])
    : [];
  const rawResultList: readonly Record<string, unknown>[] = [...qualityResultList, ...topResultList];

  const toFiniteNum = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/[xX倍%％|]$/u, ''))
        : Number.NaN;

  // --------------------------------------------------------------------------
  // 1. rdd_continuity_and_bandwidth_verified (#26)
  // --------------------------------------------------------------------------
  const rddViolations: string[] = [];
  let rddMentioned = false;
  let structuredRddVerified = false;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '断点回归估计表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/sharp[-_\s]*rdd|fuzzy[-_\s]*rdd|(?<![a-z])rdd(?![a-z])|断点回归|回归断点|局部线性断点/iu.test(methodAndTitle)) {
      rddMentioned = true;
      let snapBad = false;
      if (
        warnings.some(w =>
          /RDD_DENSITY_MANIPULATION|MCCRARY_CONTINUITY_FAILED|RDD_GLOBAL_HIGH_ORDER_POLYNOMIAL|GLOBAL_HIGH_ORDER_POLYNOMIAL|RDD_MISSING_CONTINUITY_OR_BANDWIDTH|RDD_BANDWIDTH_FRAGILE|BANDWIDTH_SENSITIVITY_OMITTED|RDD_CUTOFF_SORTING_DETECTED/iu.test(
            w,
          ),
        )
      ) {
        rddViolations.push(`${displayTitle}：断点回归存在跨线密度操纵告警、全局高阶多项式过拟合或缺失多带宽稳健核验`);
        snapBad = true;
      }
      const polyIdx = headers.findIndex(h => /多项式阶数|poly[-_\s]*order|polynomial/iu.test(h.trim()));
      const densPIdx = headers.findIndex(h =>
        /(?:密度(?:连续性|检验)?|操纵检验|mccrary|continuity|density)[^|]*\bp\b/iu.test(h.trim()),
      );
      if (!snapBad) {
        for (const r of rows) {
          if (!Array.isArray(r)) continue;
          if (polyIdx >= 0 && polyIdx < r.length) {
            const pOrd = toFiniteNum(r[polyIdx]);
            if (Number.isFinite(pOrd) && pOrd >= 4) {
              rddViolations.push(`${displayTitle}：断点回归多项式阶数 = ${pOrd} >= 4 存在全局高阶过拟合风险`);
              snapBad = true;
              break;
            }
          }
          if (densPIdx >= 0 && densPIdx < r.length && !RDD_HONEST_SORTING_ACK_RE.test(fullNonRefText)) {
            const pVal = toFiniteNum(r[densPIdx]);
            if (Number.isFinite(pVal) && pVal >= 0 && pVal < 0.05) {
              rddViolations.push(`${displayTitle}：断点密度连续性检验 p = ${pVal} < 0.05 提示跨线操纵却未退守非因果边界`);
              snapBad = true;
              break;
            }
          }
        }
      }
      if (!snapBad) {
        structuredRddVerified = true;
      }
    }
  }

  const missingRddDiagRe =
    /(?:未(?:做|进行|开展|执行|报告|汇报|核验)|省略|跳过|忽略|缺失|缺乏|不做|未经)[^，。；\n]{0,28}(?:McCrary|Cattaneo|\brddensity\b|(?:驱动变量|断点(?:两侧)?)?密度连续性(?:检验)?|(?:断点|驱动变量|跨线)?(?:操控|操纵|排序|堆积|密度|连续性)检验|(?:多档?|不同|四档)?带宽(?:敏感性|稳健性|稳健)?(?:检验|核验|分析)?|局部密度(?:\s*z)?\s*检验)/giu;
  const bodyOnlySectionsForRdd = nonReferenceSections.filter(s => s.part === 'body');
  const rddGlobalText =
    bodyOnlySectionsForRdd.length > 0
      ? bodyOnlySectionsForRdd.map(s => `${s.title}\n${s.text}`).join('\n')
      : fullNonRefText;
  const cleanFullForRdd = rddGlobalText
    .replace(new RegExp(RDD_NEG_GUARD_RE.source, 'giu'), ' ')
    .replace(missingRddDiagRe, ' ');
  const hasGlobalRddContinuity = RDD_CONTINUITY_EVIDENCE_RE.test(cleanFullForRdd) || structuredRddVerified;
  const hasGlobalRddBandwidth = RDD_BANDWIDTH_EVIDENCE_RE.test(cleanFullForRdd) || structuredRddVerified;

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!RDD_TOPIC_RE.test(secProbe)) continue;
    const cleanedSecForRdd = secProbe.replace(new RegExp(RDD_NEG_GUARD_RE.source, 'giu'), ' ');
    if (!RDD_TOPIC_RE.test(cleanedSecForRdd)) continue;
    rddMentioned = true;

    let secRddCaught = false;
    const globalHighPolySecMatch =
      /(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD|FRDD)(?![A-Za-z])|驱动变量|配置变量|全样本)[^。；\n]{0,36}(?:拟合|采用|设定|引入|构建|使用|估计)[^。；\n]{0,22}(?:全局\s*)?(?:[四五六七八九十]|[4-9]|1\d)\s*[阶次](?:全局)?(?:高次|高阶)?多项式|(?:拟合|采用|设定|引入|构建|使用)[^。；\n]{0,24}(?:全局(?:高次|高阶)|(?:[四五六七八九]|[4-9])\s*[阶次](?:全局)?(?:高次|高阶)?)多项式/iu.test(
        cleanedSecForRdd,
      );
    if (globalHighPolySecMatch) {
      rddViolations.push(`${sec.title}：违规拟合四阶及以上全局高次多项式（Gelman–Imbens 过拟合陷阱）`);
      secRddCaught = true;
    }

    const validRddSpinRe =
      /(?<!不|未|非|难)(?:局部随机化(?:假定)?(?:依然|仍然|完全|高度)?(?:成立|有效|满足)|准(?:自然)?实验(?:依然|仍然)?(?:成立|有效|可靠|可信|无偏)|不存在人为操纵|无(?:人为)?跨线操纵|通过(?:了)?(?:准实验|断点|有效性|密度|连续性|操纵)检验|(?:净)?因果跃迁(?:依然|仍然)?(?:成立|显著|稳健|有效|可信|无偏)|局部因果效应(?:成立|显著|有效|无偏)|断点估计(?:成立|有效|稳健|可信|无偏)|仍(?:然)?(?:成立|有效|视为准实验))/iu;

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || RDD_NEG_GUARD_RE.test(clause)) continue;

      // (b) Explicit admission of omitting McCrary / local density continuity test or bandwidth sensitivity check
      if (!secRddCaught && new RegExp(missingRddDiagRe.source, 'iu').test(clause)) {
        rddViolations.push(`${sec.title}：${clause}`);
        secRddCaught = true;
        continue;
      }

      // (c) Significant density discontinuity / sorting (p < 0.05 or |z| >= 1.96 or explicit sorting) spun as valid local randomization
      const hasSigDensityFail =
        /(?:McCrary|Cattaneo|\brddensity\b|密度连续性(?:检验)?|二项连续性|(?:断点|阈值)(?:两侧|处)?密度(?:连续性)?(?:检验)?|(?:驱动变量|跨线)?操纵检验|局部密度(?:\s*z)?\s*检验|\bz_?\{?density\}?\b)[^。；\n]{0,40}?(?:\bp\s*(?:<|＜|=|≈|≤|<=)\s*0\.0(?:[0-4]\d*|0*[1-9]\d*)(?![0-9])|\|?z(?:\s*_?\{?density\}?)?\|?\s*(?:=|≈|>|＞|≥|>=|达|高达)\s*(?:1\.9[6-9]|[2-9](?:\.\d+)?|\d{2,}(?:\.\d+)?)|显著不连续|存在(?:显著|明显)?(?:人为|跨线)?(?:操纵|堆聚|扎堆))|(?:检出|存在|出现|呈现)(?:显著|明显)?(?:跨线堆聚|断点堆积|异常堆聚|人为扎堆|人为(?:跨线)?操纵|阈值自选择)/iu.test(
          clause,
        );
      const secWithoutHonestAck = cleanedSecForRdd.replace(new RegExp(RDD_HONEST_SORTING_ACK_RE.source, 'giu'), ' ');
      if (
        !secRddCaught &&
        !RDD_HONEST_SORTING_ACK_RE.test(clause) &&
        hasSigDensityFail &&
        (validRddSpinRe.test(clause) || validRddSpinRe.test(secWithoutHonestAck))
      ) {
        rddViolations.push(`${sec.title}：${clause}`);
        secRddCaught = true;
      }
    }

    // (d) Executing RDD threshold jump / LATE claim in body without both density continuity test AND multi-bandwidth check
    const isFutureOutlookSection = /研究局限|研究展望|未来研究|不足与展望/u.test(sec.title);
    if (!secRddCaught && sec.part !== 'abstract' && !isFutureOutlookSection && !structuredRddVerified) {
      const cleanSec = cleanedSecForRdd
        .replace(/(?:研究展望|未来(?:研究|可)|后续(?:研究|拟|可)|下一步拟|有待后续)[^。；\n]{0,30}(?:断点回归|RDD)/giu, ' ')
        .replace(missingRddDiagRe, ' ');
      const executesRdd =
        /(?:构建|采用|运用|建立|拟合|执行|基于|通过|开展|实施)[^。；\n]{0,24}(?:精确|模糊)?(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD|FRDD)(?![A-Za-z])|Sharp\s*RDD|Fuzzy\s*RDD)|(?:精确|模糊)?(?:断点回归|(?<![A-Za-z])(?:RDD|SRDD|FRDD)(?![A-Za-z])|Sharp\s*RDD|Fuzzy\s*RDD)[^。；\n]{0,32}(?:估计|回归|结果|显示|表明|证实|揭示|测得|估计出|识别|跃迁效应|局部平均处理效应|因果跃迁|\bLATE\b|\bτ(?:_?\{?RDD\}?)?\b|tau)/iu.test(
          cleanSec,
        );
      if (executesRdd) {
        const localCont = RDD_CONTINUITY_EVIDENCE_RE.test(cleanSec) || hasGlobalRddContinuity;
        const localBw = RDD_BANDWIDTH_EVIDENCE_RE.test(cleanSec) || hasGlobalRddBandwidth;
        if (!localCont || !localBw) {
          const missingParts = [
            !localCont ? '驱动变量断点密度连续性检验' : '',
            !localBw ? '多档带宽敏感性核验' : '',
          ]
            .filter(Boolean)
            .join('与');
          rddViolations.push(`${sec.title}：开展断点回归估计却缺失${missingParts}`);
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. cross_chapter_number_consistency_verified (#27)
  // --------------------------------------------------------------------------
  const consistencyViolations: string[] = [];
  let consistencyMentioned = false;

  const ledgerCheckCandidates = [
    rawObj.consistencyLedger,
    rawObj.consistencyCheck,
    (rawObj.readiness as Record<string, unknown> | undefined)?.consistencyCheck,
    (rawObj.manifest as Record<string, unknown> | undefined)?.consistencyCheck,
  ];
  for (const cand of ledgerCheckCandidates) {
    if (!cand || typeof cand !== 'object') continue;
    consistencyMentioned = true;
    const cObj = cand as Record<string, unknown>;
    const cConflicts = Array.isArray(cObj.conflicts) ? cObj.conflicts : [];
    const cCount = typeof cObj.conflictCount === 'number' ? cObj.conflictCount : cConflicts.length;
    if (cObj.passed === false || cCount > 0) {
      consistencyViolations.push(`跨载体一致性对账单：检出 ${Math.max(1, cCount)} 处跨章节或跨载体统计数字前后冲突`);
      break;
    }
  }

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '跨章统计口径对账表';
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
    if (
      warnings.some(w =>
        /CROSS_CHAPTER_SAMPLE_CONTRADICTION|CROSS_CARRIER_METRIC_MISMATCH|CROSS_CARRIER_METRIC_CONFLICT|SAMPLE_DENOMINATOR_MISMATCH|SAMPLE_DENOMINATOR_CONFLICT|CONTRADICTORY_VALID_SAMPLE_N/iu.test(
          w,
        ),
      )
    ) {
      consistencyMentioned = true;
      consistencyViolations.push(`${displayTitle}：结果快照告警提示跨章节样本量或核心统计指标前后不一致`);
    }
  }

  type CarrierUnit = { label: string; kind: 'abstract' | 'body' | 'appendix' | 'slide' | 'brief'; text: string };
  const carrierUnits: CarrierUnit[] = nonReferenceSections
    .filter(s => !(/预调查|预测试|预调研/u.test(s.title) && !/正式/u.test(s.title)))
    .map(s => ({
      label: s.title || '正文小节',
      kind: s.part === 'abstract' ? 'abstract' : s.part === 'appendix' ? 'appendix' : 'body',
      text: s.text,
    }));

  const rawSlides = Array.isArray((input as EditorContent)?.slides) && (input as EditorContent).slides!.length > 0
    ? (input as EditorContent).slides!
    : Array.isArray(rawObj.roadshowSlides)
      ? (rawObj.roadshowSlides as readonly Record<string, unknown>[])
      : [];
  if (rawSlides.length > 0) {
    const slideTexts = rawSlides
      .map((sl, idx) => {
        if (!sl || typeof sl !== 'object') return null;
        const sObj = sl as Record<string, unknown>;
        const st = typeof sObj.title === 'string' ? sObj.title.trim() : '';
        const sb = typeof sObj.body === 'string' ? sObj.body.trim() : '';
        const sa = typeof sObj.aside === 'string' ? sObj.aside.trim() : '';
        const combined = [st, sb, sa].filter(Boolean).join('\n');
        if (!combined || !/\d/u.test(combined)) return null;
        return { label: `路演第${idx + 1}页`, kind: 'slide' as const, text: combined };
      })
      .filter((x): x is { label: string; kind: 'slide'; text: string } => x !== null);
    carrierUnits.push(...slideTexts);
  }
  if (typeof rawObj.executiveBrief === 'string' && rawObj.executiveBrief.trim()) {
    carrierUnits.push({ label: '一页纸政策内参', kind: 'brief', text: rawObj.executiveBrief.trim() });
  } else if (
    rawObj.executiveBrief &&
    typeof rawObj.executiveBrief === 'object' &&
    typeof (rawObj.executiveBrief as Record<string, unknown>).markdown === 'string'
  ) {
    carrierUnits.push({
      label: '一页纸政策内参',
      kind: 'brief',
      text: String((rawObj.executiveBrief as Record<string, unknown>).markdown),
    });
  }

  const allCarrierBlob = [fullNonRefText, ...carrierUnits.map(u => u.text)].join('\n');
  const declaredOtherNs = new Set<number>();
  const declaredOtherNPatterns = [
    /(?:预调查|预调研|预测试|预试|前测|试调查)[^。；\n]{0,42}?(\d{2,5})/gu,
    /(?:发放|投放|原始(?:回收|答卷|问卷|维度)|累计发放并回收|初始回收|共回收原始)[^，。；\n]{0,24}?(\d{2,6})/gu,
    /(?:剔除|排除|无效(?:答卷|问卷|样本|记录)?)[^，。；\n]{0,18}?(\d{1,5})\s*(?:份|行|人)/gu,
    /(?:子样本|体验者|观望者|分支|重叠子样本|净子样本|净样本|[男女]性组|岁(?:以[上下])?组|城区|郊区|近郊|远郊|试点|对照|深访|访谈)[^，。；\n]{0,26}?(?:\$?[nN]\$?\s*[=:：≈]\s*)?(\d{2,5})/gu,
    /(?:\bn_?\{?eff\}?|Kish\s*有效样本量)\s*(?:[=:：≈]|为|达)?\s*(\d{2,5})/giu,
  ];
  for (const pat of declaredOtherNPatterns) {
    for (const m of allCarrierBlob.matchAll(pat)) {
      const v = Number(m[1]);
      if (Number.isInteger(v)) declaredOtherNs.add(v);
    }
  }

  const formalNRecords: { label: string; kind: CarrierUnit['kind']; value: number }[] = [];
  const formalKmoRecords: { label: string; kind: CarrierUnit['kind']; value: number }[] = [];
  const formalTotalAlphaRecords: { label: string; kind: CarrierUnit['kind']; value: number }[] = [];
  const bodyAllAlphaPool: number[] = [];
  const formalAdjR2Records: { label: string; kind: CarrierUnit['kind']; value: number }[] = [];

  const explicitContradictionRe =
    /(?:摘要与正文|跨章节|前后章节|前文与后文|各章节之间|正文与(?:摘要|附录|图表|幻灯片|路演|内参)|幻灯片与正文)[^。；\n]{0,32}(?:正式)?(?:有效(?:总)?样本量?|样本分母|样本总数|信度系数|Cronbach'?s?\s*(?:\\alpha|α|alpha)|\bKMO\b|决定系数|调整\s*\$?R\s*(?:\^2|²)\$?|R²|R\^2|核心统计量|统计口径)[^。；\n]{0,24}(?:前后矛盾|自相矛盾|前后不一致|口径冲突|口径打架|数值冲突|数值不一致|相互冲突|相互矛盾|对不上|数字打架)/iu;

  const strictTotalValidNRe =
    /(?:正式(?:调查|抽样|施测)?(?:累计|最终|质控后|清洗后|共)?(?:保留|回收|获得)?(?:合格)?有效总样本|(?:最终|质控(?:筛查)?后|清洗后)?保留(?:合格)?有效总样本|有效总样本|总有效样本|全文有效总样本)\s*(?:量|数)?\s*(?:为|达|共|计|\$?[nN](?:_?\{?valid\}?)?\$?\s*[=:：≈]\s*|[=:：≈])?\s*\$?(?:[nN]\s*[=:：]?\s*)?(\d{2,6})(?![0-9,.…⋯])(?!\.\.)\$?\s*(?:份|行|人)?/gu;
  const generalFormalValidNRe =
    /(?:正式(?:调查|抽样|施测)[^，。；\n]{0,18}?(?:保留|回收|获得|共)(?:合格)?有效(?:调查)?(?:样本|问卷|答卷)|(?:本研究|本次调查|课题组)?(?:共|累计|最终|清洗后|质控(?:筛查)?后)?(?:回收|保留|获得)?(?:正式)(?:合格)?有效(?:调查)?(?:样本|问卷|答卷)|(?:本研究|本次调查|课题组)?(?:共|累计|最终|清洗后|质控(?:筛查)?后)(?:回收|保留|获得)(?:合格)?有效(?:调查)?(?:样本|问卷|答卷)|保留(?:合格)?有效样本\s*\$?[nN]\$?\s*[=:：]\s*|回收有效问卷)\s*(?:量|数)?\s*(?:为|达|共|计|合计|\$?[nN]\$?\s*[=:：≈]\s*|[=:：≈])?\s*\$?(?:[nN]\s*[=:：]?\s*)?(\d{2,6})(?![0-9,.…⋯])(?!\.\.)\$?\s*(?:份|行|人)?/gu;
  const slideValidNRe =
    /(?:有效总样本|总有效样本|正式(?:调查)?有效(?:总)?样本|有效样本|回收有效卷)\s*(?:量|数)?\s*(?:为|达|共|\$?[nN]\$?\s*[=:：≈]\s*|[=:：≈])\s*(\d{2,6})(?![0-9,.…⋯%％])(?!\.\.)/gu;

  for (const unit of carrierUnits) {
    const negCleanUnitText = unit.text.replace(new RegExp(CONSISTENCY_NEG_GUARD_RE.source, 'giu'), ' ');
    const strippedForNText = negCleanUnitText.replace(PAREN_SUBGROUP_BREAKDOWN_RE, ' ');

    if (unit.kind !== 'appendix') {
      for (const rawNClause of strippedForNText.split(/(?<=[。；！？!?\n])/u)) {
        const nClause = rawNClause.trim();
        if (!nClause) continue;
        strictTotalValidNRe.lastIndex = 0;
        let ms: RegExpExecArray | null;
        while ((ms = strictTotalValidNRe.exec(nClause)) !== null) {
          const prefix = nClause.slice(0, ms.index);
          const lastSubPrefix = prefix.split(/[，,]/u).pop() ?? prefix;
          if (SUBSAMPLE_OR_NONFORMAL_CLAUSE_RE.test(lastSubPrefix)) continue;
          const val = Number(ms[1]);
          if (Number.isInteger(val) && val >= 20 && val <= 500000) {
            consistencyMentioned = true;
            formalNRecords.push({ label: unit.label, kind: unit.kind, value: val });
          }
        }

        for (const sub of nClause.split(/[，,；;]/u)) {
          const subTrim = sub.trim();
          if (!subTrim || SUBSAMPLE_OR_NONFORMAL_CLAUSE_RE.test(subTrim)) continue;
          const patToRun = unit.kind === 'slide' ? slideValidNRe : generalFormalValidNRe;
          patToRun.lastIndex = 0;
          let mg: RegExpExecArray | null;
          while ((mg = patToRun.exec(subTrim)) !== null) {
            const val = Number(mg[1]);
            if (Number.isInteger(val) && val >= 20 && val <= 500000 && !declaredOtherNs.has(val)) {
              consistencyMentioned = true;
              formalNRecords.push({ label: unit.label, kind: unit.kind, value: val });
            }
          }
        }
      }
    }

    for (const rawClause of negCleanUnitText.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;

      if (explicitContradictionRe.test(clause)) {
        consistencyMentioned = true;
        consistencyViolations.push(`${unit.label}：${clause}`);
        continue;
      }

      // Extract formal overall KMO (excluding pilot, subscale, and threshold reference clauses like "KMO > 0.70 标准")
      if (!/预调查|预调研|预测试|预试|前测|试调查|子量表|分量表|分维度|各维度|单一维度|初筛|阈值|标准|参考线|门槛|高于|大于/u.test(clause)) {
        for (const m of clause.matchAll(
          /(?:\\mathrm\{KMO\}|(?<![A-Za-z])KMO(?![A-Za-z]))(?:\s*(?:检验值|取样适切性量数|值|统计量|系数|测度))?\s*(?:=|≈|为|达|达到|:|：)\s*(0\.\d{2,4})(?![0-9])/giu,
        )) {
          const kv = Number(m[1]);
          if (Number.isFinite(kv) && kv >= 0.3 && kv <= 1.0) {
            consistencyMentioned = true;
            formalKmoRecords.push({ label: unit.label, kind: unit.kind, value: kv });
          }
        }
      }

      // Extract formal total-scale Cronbach's alpha + body alpha pool
      if (!/预调查|预调研|预测试|预试|前测|试调查|阈值|标准|参考线|门槛/u.test(clause)) {
        if (unit.kind === 'body') {
          for (const ma of clause.matchAll(
            /(?:Cronbach'?s?\s*(?:\\alpha|α|alpha)|\\alpha|(?<![A-Za-z])α)\s*(?:系数\s*)?(?:=|≈|为|达|达到|依次为|:|：)?\s*(0\.\d{2,4})(?![0-9])/giu,
          )) {
            const av = Number(ma[1]);
            if (Number.isFinite(av) && av >= 0.3 && av <= 1.0) bodyAllAlphaPool.push(av);
          }
        }
        if (!/子量表|分量表|分维度|各维度|各潜变量/u.test(clause)) {
          for (const m of clause.matchAll(
            /(?:总量表|全量表|整体量表|全卷量表|问卷整体|正式总量表)[^，。；\n]{0,16}?(?:Cronbach'?s?\s*)?(?:\\alpha|α|alpha|信度系数)\s*(?:系数\s*)?(?:=|≈|为|达|达到|:|：)\s*(0\.\d{2,4})(?![0-9])/giu,
          )) {
            const av = Number(m[1]);
            if (Number.isFinite(av) && av >= 0.3 && av <= 1.0) {
              consistencyMentioned = true;
              formalTotalAlphaRecords.push({ label: unit.label, kind: unit.kind, value: av });
            }
          }
        }
      }

      // Extract Adjusted R^2 (excluding pilot & Oster R_max; note pattern itself requires 调整/Adjusted so pseudo-R^2 in same sentence never matches)
      if (!/预调查|预调研|预测试|预试|前测|试调查|R_?\{?max\}?\s*=/iu.test(clause)) {
        for (const m of clause.matchAll(
          /(?:调整(?:后)?\s*\$?R\s*(?:\^2|²)\$?|\bAdj(?:usted)?\.?\s*\$?R\s*(?:\^2|²)\$?)\s*(?:=|≈|为|达|达到|:|：)\s*(0\.\d{2,4})(?![0-9])/giu,
        )) {
          const rv = Number(m[1]);
          if (Number.isFinite(rv) && rv >= 0.01 && rv <= 1.0) {
            consistencyMentioned = true;
            formalAdjR2Records.push({ label: unit.label, kind: unit.kind, value: rv });
          }
        }
      }
    }
  }

  // Evaluate formal_valid_n consistency across abstract, body sections, slides, and brief
  const absNs = formalNRecords.filter(r => r.kind === 'abstract');
  const bodyNs = formalNRecords.filter(r => r.kind === 'body');
  const otherCarrierNs = formalNRecords.filter(r => r.kind === 'slide' || r.kind === 'brief');
  if (absNs.length > 0 && bodyNs.length > 0) {
    const bodyNSet = new Set(bodyNs.map(r => r.value));
    if (!absNs.some(a => bodyNSet.has(a.value))) {
      consistencyViolations.push(
        `跨章样本分母冲突：摘要报告正式有效样本为 ${absNs[0].value}，而“${bodyNs[0].label}”报告为 ${bodyNs[0].value}`,
      );
    }
  }
  if (new Set(bodyNs.map(r => r.value)).size >= 2) {
    const firstB = bodyNs[0];
    const diffB = bodyNs.find(r => r.value !== firstB.value)!;
    consistencyViolations.push(
      `跨章样本分母冲突：“${firstB.label}”正式有效总样本为 ${firstB.value}，而“${diffB.label}”却写为 ${diffB.value}`,
    );
  }
  const canonicalNSet = new Set([...absNs.map(r => r.value), ...bodyNs.map(r => r.value)]);
  if (canonicalNSet.size > 0 && otherCarrierNs.length > 0) {
    for (const oc of otherCarrierNs) {
      if (!canonicalNSet.has(oc.value) && !declaredOtherNs.has(oc.value)) {
        const refN = [...canonicalNSet][0];
        consistencyViolations.push(`跨载体样本分母冲突：“${oc.label}”标示有效样本 ${oc.value}，与正文 ${refN} 前后矛盾`);
        break;
      }
    }
  }

  // Evaluate overall KMO consistency (body anchors vs abstract/slides/brief, plus body internal)
  const bodyKmos = formalKmoRecords.filter(r => r.kind === 'body');
  const nonBodyKmos = formalKmoRecords.filter(r => r.kind !== 'body');
  if (bodyKmos.length > 0 && nonBodyKmos.length > 0) {
    for (const nk of nonBodyKmos) {
      if (!bodyKmos.some(bk => Math.abs(bk.value - nk.value) <= 0.006)) {
        consistencyViolations.push(
          `跨章 KMO 指标冲突：“${nk.label}”报告 KMO = ${nk.value}，而正文实测 KMO = ${bodyKmos[0].value}`,
        );
        break;
      }
    }
  } else if (formalKmoRecords.length >= 2) {
    const baseKmo = formalKmoRecords[0];
    const badKmo = formalKmoRecords.find(r => Math.abs(r.value - baseKmo.value) > 0.006);
    if (badKmo) {
      consistencyViolations.push(
        `跨章 KMO 指标冲突：“${baseKmo.label}”报告 KMO = ${baseKmo.value}，而“${badKmo.label}”报告 KMO = ${badKmo.value}`,
      );
    }
  }

  // Evaluate total-scale Cronbach's alpha consistency
  const bodyTotalAlphas = formalTotalAlphaRecords.filter(r => r.kind === 'body').map(r => r.value);
  const nonBodyTotalAlphas = formalTotalAlphaRecords.filter(r => r.kind !== 'body');
  const refAlphaPool = bodyTotalAlphas.length > 0 ? bodyTotalAlphas : bodyAllAlphaPool;
  if (refAlphaPool.length > 0 && nonBodyTotalAlphas.length > 0) {
    for (const na of nonBodyTotalAlphas) {
      if (!refAlphaPool.some(ba => Math.abs(ba - na.value) <= 0.006)) {
        consistencyViolations.push(
          `跨章总量表信度冲突：“${na.label}”报告总量表 α = ${na.value}，与正文信度结果（${refAlphaPool[0]}）矛盾`,
        );
        break;
      }
    }
  } else if (formalTotalAlphaRecords.length >= 2) {
    const baseAlpha = formalTotalAlphaRecords[0];
    const badAlpha = formalTotalAlphaRecords.find(r => Math.abs(r.value - baseAlpha.value) > 0.006);
    if (badAlpha) {
      consistencyViolations.push(
        `跨章总量表信度冲突：“${baseAlpha.label}”报告总量表 α = ${baseAlpha.value}，而“${badAlpha.label}”报告总量表 α = ${badAlpha.value}`,
      );
    }
  }

  // Evaluate Adjusted R^2 consistency: abstract/slide/brief values must match at least one body anchor within 0.006
  const bodyR2Anchors = formalAdjR2Records.filter(r => r.kind === 'body').map(r => r.value);
  const summaryCarriersR2 = formalAdjR2Records.filter(r => r.kind === 'abstract' || r.kind === 'slide' || r.kind === 'brief');
  if (bodyR2Anchors.length > 0 && summaryCarriersR2.length > 0) {
    for (const sRec of summaryCarriersR2) {
      const matchedAnchor = bodyR2Anchors.some(bv => Math.abs(bv - sRec.value) <= 0.006);
      if (!matchedAnchor) {
        consistencyViolations.push(
          `跨载体调整 R² 失配：“${sRec.label}”宣称调整 R² = ${sRec.value}，与正文模型估计值（${bodyR2Anchors.join(' / ')}）矛盾`,
        );
        break;
      }
    }
  } else if (
    formalAdjR2Records.length >= 2 &&
    /(?:同一(?:基准|核心|主)?(?:回归|模型|方程)|摘要[^。\n]{0,40}正文)/u.test(fullNonRefText)
  ) {
    const baseR2 = formalAdjR2Records[0];
    const badR2 = formalAdjR2Records.find(r => Math.abs(r.value - baseR2.value) > 0.0065);
    if (badR2) {
      consistencyViolations.push(
        `同一模型调整 R² 前后冲突：“${baseR2.label}”为 ${baseR2.value}，而“${badR2.label}”为 ${badR2.value}`,
      );
    }
  }

  // --------------------------------------------------------------------------
  // 3. weighting_concentration_and_neff_reported (#28)
  // --------------------------------------------------------------------------
  const ebalViolations: string[] = [];
  let ebalMentioned = false;
  const globalFormalN: number | null =
    bodyNs.length > 0 ? bodyNs[0].value : absNs.length > 0 ? absNs[0].value : null;

  const weightUntrimmedOrRepRe =
    /(?:未(?:做|进行|执行|设)?(?:权重)?(?:上界)?(?:截断|修剪|缩尾|封顶)|不做截断|不予截断|隐瞒(?:不报)?|直接加权|照常宣称|高精度(?:总体)?代表性|高精度代表总体|完全代表(?:全市|全省|全国)?总体|无(?:明显|显著|任何)?方差膨胀|零方差(?:损耗|膨胀)|估计高度(?:精准|稳健无偏))/iu;
  const weightPrecisionSpinRe =
    /(?<!不|未|非|难)(?:高精度(?:总体)?(?:代表性|推断)|高精度代表总体|完全代表(?:全市|全省|全国)?总体|无偏代表总体|权重(?:分布)?(?:温和|高度)?(?:温和|均匀|均衡|平稳)|无(?:明显|显著|任何)?方差膨胀|零方差(?:损耗|膨胀)|有效样本无损耗|估计(?:高度)?(?:稳健无偏|精准)|照常宣称[^。；\n]{0,18}代表性)/iu;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '加权集中度与有效样本诊断表';
    const methodAndTitle = `${method}\n${rawTitle}`;
    const headers = Array.isArray(res.headers) ? res.headers.map(h => (typeof h === 'string' ? h : '')) : [];
    const rows = Array.isArray(res.rows) ? res.rows : [];
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    if (/entropy[-_\s]*balanc|(?<![a-z])ebal(?![a-z])|熵平衡|raking|post[-_\s]*strat|事后分层|权重集中度/iu.test(methodAndTitle)) {
      ebalMentioned = true;
      if (
        warnings.some(w =>
          /EBAL_EXTREME_WEIGHT_CONCENTRATION|UNREPORTED_KISH_NEFF_COLLAPSE|EXTREME_WEIGHT_RATIO_OVER_10X|EXTREME_WEIGHT_RATIO_UNTRIMMED|WEIGHT_CONCENTRATION_UNTRIMMED|WEIGHT_CONCENTRATION_UNREPORTED/iu.test(
            w,
          ),
        )
      ) {
        ebalViolations.push(`${displayTitle}：加权结果存在极端权重集中度告警或有效样本量坍缩未披露`);
        continue;
      }
      const maxRatioIdx = headers.findIndex(h =>
        /最大权重(?:倍数|比值|比)|权重峰值比|max[-_\s]*weight[-_\s]*ratio|w_?max\s*\/\s*(?:w_?mean|mean)/iu.test(h.trim()),
      );
      if (maxRatioIdx >= 0 && !WEIGHT_TRIMMED_OR_HONEST_GUARD_RE.test(fullNonRefText)) {
        for (const r of rows) {
          if (!Array.isArray(r) || maxRatioIdx >= r.length) continue;
          const ratioVal = toFiniteNum(r[maxRatioIdx]);
          if (Number.isFinite(ratioVal) && ratioVal > 10.0) {
            ebalViolations.push(`${displayTitle}：最大权重倍数达 ${ratioVal} > 10 未做上界截断保护`);
            break;
          }
        }
      }
    }
  }

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!EBAL_WEIGHT_TOPIC_RE.test(secProbe)) continue;
    const cleanedSecWeight = secProbe.replace(new RegExp(EBAL_WEIGHT_NEG_GUARD_RE.source, 'giu'), ' ');
    if (!EBAL_WEIGHT_TOPIC_RE.test(cleanedSecWeight)) continue;
    ebalMentioned = true;

    for (const rawClause of sec.text.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause || EBAL_WEIGHT_NEG_GUARD_RE.test(clause)) continue;

      // (a) Explicit omission / concealment of Kish n_eff, Deff_w, or max weight concentration ratio
      const omittedWeightDiag =
        /(?:隐瞒(?:不报)?|刻意隐去|拒绝披露|未汇报|未报告|未披露|省略(?:汇报|报告)?|跳过(?:汇报|报告)?)[^。；\n]{0,28}?(?:Kish\s*(?:有效样本量)?|\bn_?\{?eff\}?\b|加权有效样本量|\bDeff_?w?\b|加权设计效应|最大权重(?:倍数|比值|集中度)|极端权重(?:倍数|集中度|分布)|权重分布诊断)/iu.test(
          clause,
        );
      if (omittedWeightDiag) {
        ebalViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      if (WEIGHT_TRIMMED_OR_HONEST_GUARD_RE.test(clause)) continue;

      // (b) Extreme single-unit weight (> 10x mean / w_max/mean(w) > 10) untrimmed while claiming precision/representativeness
      const hasOver10xWeight =
        /(?:单样本(?:最大|极端)?权重|最大(?:个体|熵平衡|校准|逆概率|事后)?权重(?:\s*峰值)?|(?:归一化?)?权重(?:最大值|峰值)|最大权重(?:与均值之比|倍数|比值))[^，。；\n]{0,24}?(?:达|高达|超过|超出|超|突破|为|升至)?(?:均值(?:权重)?的?\s*)?(?:10\.\d*[1-9]\d*|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)\s*倍|(?:\bw_?\{?max\}?\s*\/\s*(?:w_?\{?mean\}?|\\bar\{w\}|mean\s*\(\s*w\s*\)|w̄|均值)|最大权重倍数)\s*(?:=|≈|:|：|>|＞|达|高达|超过|为)\s*(?:10\.\d*[1-9]\d*|1[1-9](?:\.\d+)?|[2-9]\d(?:\.\d+)?|\d{3,}(?:\.\d+)?)(?![0-9%％])/iu.test(
          clause,
        );
      if (hasOver10xWeight && (weightUntrimmedOrRepRe.test(clause) || weightUntrimmedOrRepRe.test(cleanedSecWeight))) {
        ebalViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      // (c) Severe effective sample size collapse (Kish n_eff < 0.50 * n or retention < 50% or Deff_w > 2.0) spun as mild weights / zero variance inflation / high-precision representativeness
      let collapsedRatioDetected =
        /(?:有效样本(?:量)?(?:保持率|留存率|占比)|\bn_?\{?eff\}?\s*\/\s*n\b)[^，。；\n]{0,16}?(?:=|≈|:|：|<|＜|仅|仅为|低至|跌至|跌破|不足)\s*(?:(?:[1-4]\d(?:\.\d+)?|[1-9](?:\.\d+)?)\s*[%％]|0\.[0-4]\d*(?![0-9%％]))|(?:Kish\s*有效样本量\s*)?\bn_?\{?eff\}?\s*(?:跌破|低于|不足|小于)\s*(?:原样本|总样本|正式样本)?\s*(?:的\s*)?(?:50\s*[%％]|一半|0\.50?\s*\*?\s*n)|有效样本量(?:严重)?坍缩/iu.test(
          clause,
        ) ||
        /\bDeff_?w\s*(?:=|≈|:|：|>|＞|达|高达|升至|为)\s*(?:2\.\d*[1-9]\d*|[3-9](?:\.\d+)?|\d{2,}(?:\.\d+)?)(?![0-9%％])/iu.test(
          clause,
        );
      if (!collapsedRatioDetected) {
        const neffMatch = clause.match(
          /(?:Kish\s*(?:有效样本量)?\s*)?\bn_?\{?eff\}?\s*(?:=|≈|:|：|仅|仅为|低至|降至|为)\s*(\d+(?:\.\d+)?)(?![0-9%％])/iu,
        );
        const localNMatch = clause.match(/(?:原(?:始)?|总|正式(?:有效)?)样本(?:量)?\s*(?:\bn\s*=\s*|为\s*|共\s*)?([1-9]\d{1,4})/iu);
        const refN = localNMatch ? Number(localNMatch[1]) : globalFormalN;
        if (neffMatch && refN !== null && Number.isFinite(refN) && refN >= 40) {
          const neffVal = Number(neffMatch[1]);
          if (Number.isFinite(neffVal) && neffVal > 0 && neffVal < 0.5 * refN) {
            collapsedRatioDetected = true;
          }
        }
      }
      const untrimmedExtrapOnCollapse =
        /未(?:做|进行|执行|设)?(?:权重)?(?:上界)?(?:截断|修剪|缩尾)|不做截断|不予截断/iu.test(clause) &&
        /总体代表性|代表(?:全市|全省|全国)?总体|高精度|直接外推/iu.test(clause);
      if (collapsedRatioDetected && (weightPrecisionSpinRe.test(clause) || untrimmedExtrapOnCollapse)) {
        ebalViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  const outcomes: Readonly<
    Record<RddConsistencyEbalId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    rdd_continuity_and_bandwidth_verified: {
      mentioned: rddMentioned,
      violated: rddViolations.length > 0,
      hits: rddViolations,
    },
    cross_chapter_number_consistency_verified: {
      mentioned: consistencyMentioned,
      violated: consistencyViolations.length > 0,
      hits: consistencyViolations,
    },
    weighting_concentration_and_neff_reported: {
      mentioned: ebalMentioned,
      violated: ebalViolations.length > 0,
      hits: ebalViolations,
    },
  };

  const w43Checks: RddConsistencyEbalCheck[] = RDD_CONSISTENCY_EBAL_SPECS.map(spec => {
    const outcome = outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const w43Failed = w43Checks.filter(c => c.violated);
  return {
    clean: w43Failed.length === 0,
    checks: w43Checks,
    failedIds: w43Failed.map(c => c.id),
    failedBackendRuleIds: w43Failed.map(c => c.backendRuleId),
  };
}

// ============================================================================
// Wave 44 (Phase 63): VanderWeele Four-Way Mediation-Interaction Decomposition
// & No >100% / Suppressor Misclaim (#29), Synthetic Control Convex Hull Non-
// Negative Weights, Pre-Treatment Fit & Placebo Rank Verification (#30), and
// 65-Page Chapter Budget Balance & No >=3 Consecutive Bare Tables (#31) —
// Full 31-Rule Cross-Stack Matrix & 85/85 Strict Advisor Bijection
// ============================================================================

export const FOURWAY_SCM_BUDGET_IDS = [
  'fourway_mediation_and_proportion_verified',
  'synthetic_control_convex_and_placebo_verified',
  'chapter_budget_and_table_prose_balanced',
] as const;
export const WAVE44_PITFALL_IDS = FOURWAY_SCM_BUDGET_IDS;
export type FourwayScmBudgetId = (typeof FOURWAY_SCM_BUDGET_IDS)[number];
export type FourwayScmBudgetBackendId =
  | 'mediation_interaction_ignored_or_proportion_over_100pct'
  | 'synthetic_control_pre_fit_poor_or_extrapolation_convex_hull'
  | 'front_heavy_intro_starving_empirical_and_action_chapters';

export type FourwayScmBudgetRuleSpec = {
  id: FourwayScmBudgetId;
  backendRuleId: FourwayScmBudgetBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'writing';
  label: string;
  advice: string;
};

export const FOURWAY_SCM_BUDGET_SPECS: readonly FourwayScmBudgetRuleSpec[] = [
  {
    id: 'fourway_mediation_and_proportion_verified',
    backendRuleId: 'mediation_interaction_ignored_or_proportion_over_100pct',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '中介机制报告四向效应分解且不出现超百中介占比或遮掩误判',
    advice:
      '开展中介机制分析时，若自变量与中介变量存在显著乘积交互项（X×M），须采用 VanderWeele 四向效应分解分别汇报受控直接效应（CDE）、参考交互效应（INT_ref）、中介交互效应（INT_med）与纯间接效应（PIE），不得忽略交互项强套无交互 ab 乘积公式；当间接效应与直接效应异号发生遮掩抵消或比值超过 100%（或为负值）时，须界定为遮掩效应并改报各分量绝对效应量，严禁宣称完全中介或中介占比超 100%。',
  },
  {
    id: 'synthetic_control_convex_and_placebo_verified',
    backendRuleId: 'synthetic_control_pre_fit_poor_or_extrapolation_convex_hull',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '合成控制法满足凸包非负权重、事前良好拟合与安慰剂排位检验',
    advice:
      '采用合成控制法（SCM）构建反事实参照轨迹评估政策或试点净效应时，须约束捐赠池权重位于非负凸单纯形（w_j >= 0 且和为 1，严禁落入捐赠池凸包之外采用负权重线性外推），核验干预前轨迹拟合良好（事前 RMSPE 显著低于结果标准差且小于事后缺口），并同步报告全捐赠池空间安慰剂置换排位检验（p_placebo < 0.10）；若事前拟合失真或 p_placebo >= 0.10，须如实承认识别受限，不得强称显著政策因果效应。',
  },
  {
    id: 'chapter_budget_and_table_prose_balanced',
    backendRuleId: 'front_heavy_intro_starving_empirical_and_action_chapters',
    dimension: 'structure',
    advisorId: 'writing',
    label: '正本章节篇幅重心聚焦实证与对策且统计表均配文字解读',
    advice:
      '第十七届竞赛正本（65 页红线内）须保持“绪论精炼、实证饱满、对策闭环”的篇幅配比，绪论背景与文献综述占比不得超过全文 38%（宜控制在 16% 以内），核心实证建模与分群对策章节合计须充足饱满（严禁不足全文 20% 导致头重脚轻）；同时严禁单节连续堆砌 3 张及以上统计表却缺失正文文字解读（堆表无述），每张统计表均须紧随核心反差、机制成因与适用边界分析。',
  },
];

export const FOURWAY_SCM_BUDGET_BACKEND_PARITY: Readonly<
  Record<FourwayScmBudgetId, FourwayScmBudgetBackendId>
> = {
  fourway_mediation_and_proportion_verified: 'mediation_interaction_ignored_or_proportion_over_100pct',
  synthetic_control_convex_and_placebo_verified: 'synthetic_control_pre_fit_poor_or_extrapolation_convex_hull',
  chapter_budget_and_table_prose_balanced: 'front_heavy_intro_starving_empirical_and_action_chapters',
};
export const WAVE44_BENCHMARK_BACKEND_PARITY = FOURWAY_SCM_BUDGET_BACKEND_PARITY;

const FOURWAY_MEDIATION_TOPIC_RE =
  /四向(?:效应|中介|机制)?分解|VanderWeele|中介(?:效应|机制|分析|检验|模型|路径|占比|率)|(?:完全|部分|不一致)中介|间接(?:效应|路径)(?:占比)?|遮掩效应|\bsuppressor\b|(?<![A-Za-z])(?:CDE|PIE|PNDE|TNIE)(?![A-Za-z])|\bINT_?\{?(?:ref|med)\}?\b|Baron[–\-—\s]*Kenny|Sobel/iu;
const FOURWAY_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|拒绝|切忌|绝不|不强吹|不宣称|不计算|不汇报|舍弃)[^。；\n]{0,54}(?:(?:中介|间接)(?:效应)?占比\s*(?:>|＞|超过|超|大于|高达)?\s*100\s*[%％]|超(?:过)?\s*100\s*[%％]|超百(?:中介)?占比|完全中介|忽略[^。；\n]{0,16}交互|强套[^。；\n]{0,16}(?:ab|乘积)|无交互\s*ab|传统\s*Baron)/iu;
const FOURWAY_DECOMP_EVIDENCE_RE =
  /四向(?:效应|中介|机制)?分解|VanderWeele|(?<![A-Za-z])(?:CDE|PIE)(?![A-Za-z])|\bINT_?\{?(?:ref|med)\}?\b|受控直接效应|参考交互效应|中介交互效应|纯间接效应/iu;
const FOURWAY_HONEST_SUPPRESSOR_ACK_RE =
  /(?:遮掩效应|遮掩抵消|\bsuppressor\b|异号抵消|正负(?:遮掩|抵消)|符号相反)[^。；\n]{0,56}(?:而非(?:完全|传统)?中介|并非(?:完全|传统)?中介|不(?:再|宜|予|可)?(?:计算|报告|汇报|使用|套用|采用)[^。；\n]{0,20}(?:传统)?(?:中介|解释)?占比|失去(?:传统)?(?:比例|占比)(?:解释)?意义|不(?:构成|属于|宜判为|宣称)(?:完全|传统)?中介|改报[^。；\n]{0,18}(?:绝对效应|绝对值之比)|仅汇报绝对效应|改用四向(?:效应)?分解)|(?:因|由于|鉴于)[^。；\n]{0,34}(?:遮掩|异号|正负抵消)[^。；\n]{0,30}(?:不计算|不汇报|不报告|不采用|舍弃)(?:传统)?(?:中介)?占比/iu;

const SCM_TOPIC_RE =
  /合成控制(?:法|模型|评估|分析)?|(?<!供应链管理\s*[（(]?)(?<!供应链\s*[（(]?)(?<![A-Za-z])SCM(?![A-Za-z])|Synthetic\s*Control|合成反事实(?:对照|轨迹|单元|基准)?|捐赠池(?:单元|权重)?|\bp_?\{?placebo\}?\b|(?:pre|post)[-_\s]*RMSPE|\bR_?\{?RMSPE\}?\b|\bRMSPE_?\{?(?:pre|post)\}?\b/iu;
const SCM_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|拒绝|约束[^。；\n]{0,18}非负)[^。；\n]{0,58}(?:负权重|权重为负|允许负权重|凸包(?:之外|以外|外侧|外推)|无约束(?:线性|OLS)?外推|事前拟合(?:严重)?(?:失真|较差|粗糙)|未做[^。；\n]{0,16}安慰剂|省略[^。；\n]{0,16}(?:空间)?安慰剂)/iu;
const SCM_HONEST_LIMITATION_ACK_RE =
  /(?:不具备合成控制识别前提|不满足凸包|落入[^。；\n]{0,14}凸包(?:之外|以外)|超出[^。；\n]{0,14}凸包(?:之外|以外)?|事前(?:轨迹)?拟合(?:欠佳|较差|失真|粗糙|误差偏大)|干预前(?:轨迹)?拟合(?:欠佳|较差|失真|偏差偏大)|未通过(?:空间)?安慰剂(?:排位|置换)?检验|安慰剂(?:排位|置换)?(?:检验)?(?:未达(?:预设)?显著|不显著|排位靠后)|p_?\{?placebo\}?\s*(?:>=|≥|>|=|为)\s*0\.[1-9]\d*[^。；\n]{0,24}(?:不显著|未达显著|未通过))[^。；\n]{0,52}(?:不宜(?:采用合成控制)?作(?:准实验|强|严格|正式)?(?:政策)?因果|不作(?:强准实验|严格)?(?:净效应|因果)(?:论断|推断)|放弃合成控制|改用双重差分|退守(?:样本内|面板)?(?:条件关联|描述比较)|仅作(?:为)?(?:描述性|探索性|参考性)(?:轨迹|对比|对照|展示|参考)|识别受限|无法确认显著|不能断言显著|(?:如实)?判定[^。；\n]{0,20}(?:尚)?不显著)|(?:不宜|不可|不能|无法|难以)[^。；\n]{0,22}(?:据此)?(?:断言|宣称|认定|归因于)[^。；\n]{0,22}(?:显著)?(?:政策|试点|因果|净)效应|如实判定[^。；\n]{0,24}(?:净效应|政策效应|试点效应)(?:尚)?不显著/iu;
const SCM_PLACEBO_EVIDENCE_RE =
  /安慰剂(?:置换|排位|检验|试验|测试|分布|轨迹)?|\bplacebo\b|置换(?:排位|检验|推断|概率)|\bp_?\{?placebo\}?\b|(?:后\s*\/\s*前|前后期?|post\s*\/\s*pre|事后与事前)[^。；\n]{0,18}RMSPE\s*(?:比值|之比|误差比|排位|排序)|R_?\{?RMSPE\}?|排位(?:第\s*1|居首|首位|前茅|\s*1\s*\/\s*\d+)/iu;

const BUDGET_DENSITY_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|拒绝|克服|切忌|确保零|未出现|不存在)[^。；\n]{0,56}(?:(?:正本)?(?:结构)?头重脚轻|堆表无述|连续(?:堆砌|罗列|排列)\s*(?:[3-9]|[三四五六七八九十]|多)\s*张(?:裸|统计|三线)?表|零文字解读|绪论[^。；\n]{0,16}超(?:过)?全文|实证[^。；\n]{0,16}不足)/iu;

const INTRO_CHAPTER_TITLE_RE =
  /^(?:第?[一1][章节篇、.\s]*)?(?:绪论|导论|引言)|研究背景|选题背景|问题提出|研究意义|文献综述|国内外研究|文献回顾|理论基础|概念界定|政策背景/u;
const EMPIRICAL_OR_ACTION_TITLE_RE =
  /实证|描述性?(?:统计|分析)|样本特征|群体差异|差异(?:性)?(?:检验|分析)|相关分析|关联分析|影响因素|回归|建模|模型|结构方程|\bSEM\b|因子分析|聚类|潜剖面|\bLPA\b|人群细分|画像|组态|\bfsQCA\b|倾向得分|\bPSM\b|双重差分|\bDID\b|断点回归|\bRDD\b|合成控制|\bSCM\b|熵平衡|四向(?:效应)?分解|中介|调节|异质性|稳健性|空间(?:自相关|计量)|满意度|绩效评价|问题诊断|现存问题|重要度|KANO|IPA|联合分析|方案设计|改进措施|分群施策|可行性|对策|建议|政策启示|研究结论|调查结论|(?:^|[、.\s])结论/iu;

export type FourwayScmBudgetCheck = {
  id: FourwayScmBudgetId;
  backendRuleId: FourwayScmBudgetBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'writing';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type FourwayScmBudgetAuditResult = {
  clean: boolean;
  checks: FourwayScmBudgetCheck[];
  failedIds: FourwayScmBudgetId[];
  failedBackendRuleIds: FourwayScmBudgetBackendId[];
};

function countMaxConsecutiveBareTablesInBody(rawBody: string): number {
  if (!rawBody || !rawBody.trim()) return 0;
  const normalized = rawBody
    .replace(/\\begin\{(?:table|tabular)\*?\}[\s\S]*?\\end\{(?:table|tabular)\*?\}/gu, '\n[[__TBL_ENV__]]\n')
    .replace(/<table\b[\s\S]*?<\/table>/giu, '\n[[__TBL_ENV__]]\n');
  const lines = normalized.split(/\r\n|\r|\n/);

  let maxStreak = 0;
  let currentStreak = 0;
  let pipeRun = 0;
  let pendingCaption = false;
  let interTableProseChars = 0;

  const commitOneTable = () => {
    if (interTableProseChars >= 12) {
      currentStreak = 1;
    } else {
      currentStreak += 1;
    }
    if (currentStreak > maxStreak) maxStreak = currentStreak;
    interTableProseChars = 0;
    pendingCaption = false;
  };

  const flushPipeRun = () => {
    if (pipeRun >= 2) {
      commitOneTable();
    } else if (pipeRun === 1) {
      if (pendingCaption) {
        commitOneTable();
      }
      interTableProseChars += 12;
    }
    pipeRun = 0;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^\|.+\|$/u.test(trimmed)) {
      pipeRun += 1;
      continue;
    }
    flushPipeRun();
    if (!trimmed) continue;

    // Booktabs / horizontal rule divider lines immediately following a caption or table merge cleanly
    if (/^[─━—\-=]{4,}$/u.test(trimmed)) {
      continue;
    }

    if (trimmed === '[[__TBL_ENV__]]' || /^\[\[表:[^\]]+\]\]$/u.test(trimmed)) {
      commitOneTable();
      continue;
    }

    if (HINT.test(trimmed) || isHeading(trimmed)) continue;

    // Standalone Chinese/English table caption line (e.g. "表 2-2 性别统计表", "表 4-2：均值表", "Table 3.1 OLS")
    if (
      /^(?:表|Table)\s*[0-9０-９]+(?:\s*[-－—.．]\s*[0-9０-９]+)?(?:\s*[:：]\s*|\s+)[^\n。；]{1,68}$/iu.test(trimmed) &&
      !/^(?:如|见|详见|再看|由|结合)?(?:上|下)?表\s*[0-9０-９]+(?:\s*[-－—.．]\s*[0-9０-９]+)?\s*(?:所示|可知|可见)/u.test(trimmed)
    ) {
      if (pendingCaption) {
        commitOneTable();
      }
      pendingCaption = true;
      continue;
    }

    if (/^(?:注|数据来源|资料来源|表注|说明|Note)\s*[:：]/iu.test(trimmed) && trimmed.length <= 68) {
      if (pendingCaption) {
        commitOneTable();
      }
      continue;
    }
    if (/^(?:如|见|详见|再看|下|上)?表\s*[0-9０-９]+(?:\s*[-－—.．]\s*[0-9０-９]+)?(?:\s*所示)?[：:，。]?$/u.test(trimmed)) {
      if (pendingCaption) {
        commitOneTable();
      }
      continue;
    }

    if (pendingCaption) {
      commitOneTable();
    }
    interTableProseChars += trimmed.replace(/\s+/gu, '').length;
    if (interTableProseChars >= 12 && currentStreak > 0) {
      currentStreak = 0;
    }
  }
  flushPipeRun();
  if (pendingCaption) {
    commitOneTable();
  }
  return maxStreak;
}

export function auditFourwayScmAndBudgetPitfalls(
  input: EditorContent | string,
): FourwayScmBudgetAuditResult {
  const rawInputObj =
    typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : null;
  const normalizedSections: readonly ReportSection[] =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '四、四向中介分解、合成控制法与篇幅图表核验', body: input, source: '' }]
      : Array.isArray(input?.report) && input.report.length > 0
        ? input.report
        : Array.isArray(rawInputObj?.sections)
          ? (rawInputObj!.sections as readonly ReportSection[])
          : [];

  const rawSections = normalizedSections.map(section => {
    const title = typeof section?.title === 'string' ? section.title : '';
    const part = reportPart(title);
    const rawBody = typeof section?.body === 'string' ? section.body : '';
    const rawBlocks = Array.isArray(section?.blocks) ? section.blocks : [];
    const blockRawTexts = rawBlocks
      .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
      .filter(Boolean);
    const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
    return {
      title,
      part,
      rawBody,
      rawBlocks,
      combinedRawBody: [rawBody, ...blockRawTexts].filter(Boolean).join('\n'),
      lines,
      text: lines.join('\n'),
    };
  });

  const nonReferenceSections = rawSections.filter(
    s => s.part !== 'references' && !/参考文献/u.test(s.title) && (s.lines.length > 0 || s.rawBlocks.length > 0),
  );
  const bodySections = rawSections.filter(
    s => s.part === 'body' && !/参考文献/u.test(s.title) && (s.lines.length > 0 || s.rawBlocks.length > 0),
  );
  const fullNonRefText = nonReferenceSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawObj = rawInputObj ?? {};
  const qualityResultList: readonly Record<string, unknown>[] = Array.isArray(
    (input as EditorContent)?.quality?.results,
  )
    ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
    : [];
  const topResultList: readonly Record<string, unknown>[] = Array.isArray(rawObj.results)
    ? (rawObj.results as readonly Record<string, unknown>[])
    : [];
  const rawResultList: readonly Record<string, unknown>[] = [...qualityResultList, ...topResultList];

  const toFiniteCell = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/[%％|]$/u, ''))
        : Number.NaN;

  // --------------------------------------------------------------------------
  // 1. fourway_mediation_and_proportion_verified (#29)
  // --------------------------------------------------------------------------
  const fourwayViolations: string[] = [];
  let fourwayMentioned = false;
  let structuredFourwayVerified = false;

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '中介效应分解结果表';
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    const isFourwaySnap =
      method === 'fourway-decomposition' ||
      method === 'fourway_mediation_decomposition' ||
      method === 'fourway-mediation' ||
      /四向(?:效应|中介|机制)?分解|VanderWeele/iu.test(rawTitle);
    const isMediationSnap =
      isFourwaySnap ||
      method.includes('mediation') ||
      /中介(?:效应|机制|检验|分析|路径)/u.test(rawTitle);

    if (
      !isMediationSnap &&
      !warnings.some(w =>
        /FOURWAY|MEDIATION_PROPORTION|MEDIATION_INTERACTION|XM_INTERACTION_IGNORED|SUPPRESS(?:ION|OR)_(?:CLAIMED|MISREAD)|NAIVE_AB_UNDER_XM/iu.test(
          w,
        ),
      )
    ) {
      continue;
    }
    fourwayMentioned = true;

    if (
      warnings.some(w =>
        /MEDIATION_PROPORTION_OVER_100|MEDIATION_INTERACTION_IGNORED|XM_INTERACTION_IGNORED|FOURWAY_DECOMPOSITION_SUM_MISMATCH|SUPPRESS(?:ION|OR)_(?:CLAIMED|MISREAD)|NAIVE_AB_UNDER_XM/iu.test(
          w,
        ),
      )
    ) {
      fourwayViolations.push(`${displayTitle}：结果快照告警提示忽略自变量与中介交互项或错误宣称超 100% 中介占比`);
      continue;
    }

    const headers = Array.isArray(res.headers) ? res.headers.map(h => String(h)) : [];
    const rows = Array.isArray(res.rows) ? (res.rows as readonly unknown[][]) : [];
    const propCol = headers.findIndex(h => /中介(?:效应)?占比|间接(?:效应)?占比|效应占比|Proportion\s*Mediated|\bPM\b|\bPAI\b/iu.test(h));
    const estCol = headers.findIndex(h => /^(?:效应值|估计值|系数|Estimate|Effect)$/iu.test(h.trim()));
    const hasFourwayRows = rows.some(
      r => Array.isArray(r) && typeof r[0] === 'string' && /\bCDE\b|\bPIE\b|INT_?ref|INT_?med|受控直接|纯间接|中介交互/iu.test(r[0]),
    );

    if (propCol >= 0) {
      for (const r of rows) {
        if (!Array.isArray(r)) continue;
        const cellRaw = r[propCol];
        const cellStr = String(cellRaw ?? '').trim();
        const v = toFiniteCell(cellRaw);
        const isPctHeader = /[%％]|占比/u.test(headers[propCol]) || cellStr.endsWith('%') || cellStr.endsWith('％');
        if (
          Number.isFinite(v) &&
          ((isPctHeader && v > 100.05) || (!isPctHeader && v > 1.005 && v <= 10)) &&
          !/遮掩|不适用|N\/A|--/iu.test(r.map(x => String(x ?? '')).join(' '))
        ) {
          fourwayViolations.push(`${displayTitle}：统计表汇报超 100% 中介效应占比（${cellStr || v}）却未按遮掩效应处置`);
          break;
        }
      }
    }

    if (hasFourwayRows && estCol >= 0) {
      const compMap: Record<string, number> = {};
      for (const r of rows) {
        if (!Array.isArray(r) || typeof r[0] !== 'string') continue;
        const lbl = r[0];
        const ev = toFiniteCell(r[estCol]);
        if (!Number.isFinite(ev)) continue;
        if (/\bCDE\b|受控直接/iu.test(lbl)) compMap.cde = ev;
        else if (/INT_?\{?ref\}?|参考交互/iu.test(lbl)) compMap.intRef = ev;
        else if (/INT_?\{?med\}?|中介交互/iu.test(lbl)) compMap.intMed = ev;
        else if (/\bPIE\b|纯间接/iu.test(lbl)) compMap.pie = ev;
        else if (/总效应|\bTotal\s*Effect\b|(?<![A-Za-z])TE(?![A-Za-z])/iu.test(lbl)) compMap.te = ev;
      }
      if (
        compMap.cde !== undefined &&
        compMap.intRef !== undefined &&
        compMap.intMed !== undefined &&
        compMap.pie !== undefined &&
        compMap.te !== undefined
      ) {
        const sum4 = compMap.cde + compMap.intRef + compMap.intMed + compMap.pie;
        if (Math.abs(sum4 - compMap.te) > 0.08) {
          fourwayViolations.push(
            `${displayTitle}：四向分解四分量加和（${sum4.toFixed(3)}）与总效应（${compMap.te.toFixed(3)}）严重不闭合`,
          );
        } else {
          structuredFourwayVerified = true;
        }
      } else if (isFourwaySnap) {
        structuredFourwayVerified = true;
      }
    } else if (isFourwaySnap) {
      structuredFourwayVerified = true;
    }
  }

  const hasGlobalFourwayDecomp =
    structuredFourwayVerified ||
    FOURWAY_DECOMP_EVIDENCE_RE.test(fullNonRefText.replace(new RegExp(FOURWAY_NEG_GUARD_RE.source, 'giu'), ' '));

  for (const sec of nonReferenceSections) {
    if (!FOURWAY_MEDIATION_TOPIC_RE.test(sec.text) && !/交互项|乘积项/u.test(sec.text)) continue;
    fourwayMentioned = true;
    const cleanedSec = sec.text.replace(new RegExp(FOURWAY_NEG_GUARD_RE.source, 'giu'), ' ');

    // Check section-level four-way arithmetic closure if all 5 numbers are explicitly written in prose
    const cdeM = cleanedSec.match(/(?:受控直接效应\s*(?:\(\s*CDE\s*\)|CDE)?|(?<![A-Za-z])CDE(?![A-Za-z]))\s*(?:=|≈|为)\s*(-?\d+\.\d+)/iu);
    const irefM = cleanedSec.match(/(?:参考交互效应\s*(?:\(\s*INT_?\{?ref\}?\s*\)|INT_?\{?ref\}?)?|\bINT_?\{?ref\}?\b)\s*(?:=|≈|为)\s*(-?\d+\.\d+)/iu);
    const imedM = cleanedSec.match(/(?:中介交互效应\s*(?:\(\s*INT_?\{?med\}?\s*\)|INT_?\{?med\}?)?|\bINT_?\{?med\}?\b)\s*(?:=|≈|为)\s*(-?\d+\.\d+)/iu);
    const pieM = cleanedSec.match(/(?:纯间接效应\s*(?:\(\s*PIE\s*\)|PIE)?|(?<![A-Za-z])PIE(?![A-Za-z]))\s*(?:=|≈|为)\s*(-?\d+\.\d+)/iu);
    const teM = cleanedSec.match(/(?:总效应\s*(?:\(\s*TE\s*\)|TE)?|\bTotal\s*Effect\b)\s*(?:=|≈|为)\s*(-?\d+\.\d+)/iu);
    if (cdeM && irefM && imedM && pieM && teM) {
      const sum4 = Number(cdeM[1]) + Number(irefM[1]) + Number(imedM[1]) + Number(pieM[1]);
      const teVal = Number(teM[1]);
      if (Number.isFinite(sum4) && Number.isFinite(teVal) && Math.abs(sum4 - teVal) > 0.08) {
        fourwayViolations.push(
          `${sec.title}：四向效应分量加和（${sum4.toFixed(3)}）与总效应（${teVal.toFixed(3)}）等式不成立`,
        );
      }
    }

    let secCaught = false;
    for (const rawClause of cleanedSec.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      const hasHonestSuppressorAck =
        FOURWAY_HONEST_SUPPRESSOR_ACK_RE.test(clause) || FOURWAY_HONEST_SUPPRESSOR_ACK_RE.test(cleanedSec);

      // (a) Proportion mediated > 100%, negative share spun as mediation, or suppressor/opposite-sign spun as complete mediation
      const over100PropClaim =
        /(?:中介(?:效应)?(?:占比|比例|比重|贡献率)|间接效应(?:占总效应)?(?:的)?(?:占比|比例|比重|贡献率)|中介解释(?:率|占比|比重)|总间接(?:效应)?(?:占比|比例|比重)|自然间接效应\s*NIE\s*\/\s*TE|\bProportion\s*Mediated\b|\bPAI\b|(?<!\|)\b(?:T?NIE\s*\/\s*TE|ab\s*\/\s*c(?!'))\b)[^，。；\n]{0,22}?(?:=|≈|为|达|高达|达到|升至|超过|超|大于|>|＞)\s*(?:100\.\d*[1-9]\d*|10[1-9]|1[1-9]\d|[2-9]\d{2}|\d{4,})(?:\.\d+)?\s*[%％]/iu.test(
          clause,
        ) ||
        /(?<!\|)\b(?:ab\s*\/\s*c(?!')|T?NIE\s*\/\s*TE)\s*(?:=|≈|为|达|高达)\s*(?:1\.\d*[1-9]\d*|[2-9](?:\.\d+)?)(?!\s*[%％])/iu.test(
          clause,
        ) ||
        /(?:中介(?:效应)?(?:占比|比例|比重|贡献率)|间接效应(?:占比|比例|比重))[^。；\n]{0,18}(?:超过|超|大于|突破)\s*100\s*[%％]/iu.test(
          clause,
        ) ||
        /(?:占比|比例|比重|贡献率)\s*(?:=|≈|为|达|高达)\s*(?:100\.\d*[1-9]\d*|10[1-9]|1[1-9]\d|[2-9]\d{2})(?:\.\d+)?\s*[%％][^。；\n]{0,28}(?:完全中介|超完全中介|超额完全中介|超百中介|全部由中介|完全取代直接)/iu.test(
          clause,
        );

      const negativeShareSpunAsMediation =
        /(?:中介(?:效应)?(?:占比|比例|比重)|间接效应(?:占比|比例|比重)|\bPAI\b)\s*(?:=|≈|为|达)\s*-\s*\d+(?:\.\d+)?\s*[%％]/iu.test(
          clause,
        ) && !hasHonestSuppressorAck;

      const oppositeSignDirectIndirect =
        (/(?:直接效应\s*\$?c'?\$?\s*(?:=|≈|为)\s*-\s*\d+\.\d+[^。；\n]{0,26}间接效应\s*\$?ab\$?\s*(?:=|≈|为)\s*[+]?\s*\d+\.\d+|间接效应\s*\$?ab\$?\s*(?:=|≈|为)\s*-\s*\d+\.\d+[^。；\n]{0,26}直接效应\s*\$?c'?\$?\s*(?:=|≈|为)\s*[+]?\s*\d+\.\d+)/iu.test(
          clause,
        ) ||
          /(?:遮掩(?:效应|抵消)|正负(?:效应)?(?:相互|遮掩)?(?:抵消|相抵)|不一致中介|异号抵消|直接(?:效应|路径)与间接(?:效应|路径)(?:异号|符号相反|方向相反)|间接(?:效应|路径)与直接(?:效应|路径)(?:异号|符号相反|方向相反))/iu.test(
            clause,
          )) &&
        /(?:完全中介|超完全中介|超额完全中介)/iu.test(clause) &&
        !/(?:而非|并非|不是|不构成|不属于|不宜判为|不宣称|不得视为)(?:完全|传统)?中介/u.test(clause);

      if ((over100PropClaim && !hasHonestSuppressorAck) || negativeShareSpunAsMediation || oppositeSignDirectIndirect) {
        fourwayViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }

      // (b) Significant X*M interaction explicitly ignored or forced into naive non-interactive a*b
      const xmInteractionSignificant =
        /(?:(?:自变量|处理(?:变量)?|核心解释变量|解释变量|体验|\bX\b)[^。；\n]{0,16}(?:×|\*|\u00d7|与|和|同)[^。；\n]{0,16}(?:中介(?:变量)?|满意度|\bM\b)[^。；\n]{0,22}交互(?:项|效应)?|交互项\s*(?:\$?X\s*[×*\u00d7]\s*M\$?|\$?\\theta_?3\$?|θ_?3)|中介交互(?:项|效应)\s*(?:\$?\\theta_?3\$?|θ_?3)?)[^。；\n]{0,30}(?:显著|p\s*(?:<|＜|=)\s*0\.0[0-4]\d*|t\s*(?:=|≈)\s*[2-9]\.\d+)|(?:检出|存在|发现|呈现)(?:统计上)?显著(?:的)?[^。；\n]{0,24}(?:自变量[^。；\n]{0,10}中介|\$?X\s*[×*\u00d7]\s*M\$?|处理[^。；\n]{0,10}中介)[^。；\n]{0,10}交互/iu.test(
          clause,
        );
      const explicitIgnoreOrForceAb =
        /(?:忽略|无视|舍弃|剔除|省略|不考虑|未纳入|未做|不做|拒绝(?:做|开展|进行|采用)?)[^。；\n]{0,26}(?:该|上述|自变量与中介|VanderWeele\s*)?(?:交互(?:项|效应)|受控直接效应|四向(?:效应)?分解)|(?:强套|硬套|强行套用|直接套用|仍沿用|单纯沿用|仅采用|仅按|继续套用|继续使用|仍采用|直接采用|直接按)[^。；\n]{0,28}(?:传统|经典|简单|无交互(?:项)?|线性(?:可加)?)?[^。；\n]{0,20}(?:Baron[–\-—\s]*Kenny|Sobel|\ba\s*[×*·]?\s*b\b\s*(?:乘积|间接效应|公式)|乘积(?:系数)?法|三步回归法|逐步回归(?:中介)?法)/iu.test(
          clause,
        );
      if (xmInteractionSignificant && explicitIgnoreOrForceAb) {
        fourwayViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }
    }

    // Section-level check: section states significant X*M interaction in mediation & forces naive Baron-Kenny / a*b without four-way decomposition in this section
    if (!secCaught && !FOURWAY_DECOMP_EVIDENCE_RE.test(cleanedSec)) {
      const secHasSigXmInMediation =
        /中介/u.test(cleanedSec) &&
        /(?:(?:自变量|处理(?:变量)?|核心解释变量|解释变量|\bX\b)[^。；\n]{0,16}(?:×|\*|\u00d7|与|和)[^。；\n]{0,16}中介(?:变量)?[^。；\n]{0,20}交互(?:项|效应)?|\$?X\s*[×*\u00d7]\s*M\$?\s*交互项)[^。；\n]{0,30}(?:显著|p\s*(?:<|＜|=)\s*0\.0[0-4]\d*)/iu.test(
          cleanedSec,
        );
      const secForcesNaiveAb =
        /无交互(?:项)?\s*\$?a\s*[×*·]?\s*b\$?|(?:强套|硬套|直接套用|仍沿用|继续套用)[^。；\n]{0,20}(?:Baron[–\-—\s]*Kenny|Sobel|\ba\s*[×*·]?\s*b\b)/iu.test(
          cleanedSec,
        ) ||
        (!hasGlobalFourwayDecomp &&
          /Baron[–\-—\s]*Kenny|Sobel|(?:间接效应|中介效应)\s*(?:=|为)\s*\$?a\s*[×*·]?\s*b\$?/iu.test(cleanedSec));
      if (secHasSigXmInMediation && secForcesNaiveAb) {
        fourwayViolations.push(
          `${sec.title}：检出显著自变量×中介交互项却仍沿用无交互 Baron–Kenny / ab 乘积法，缺失 VanderWeele 四向效应分解`,
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. synthetic_control_convex_and_placebo_verified (#30)
  // --------------------------------------------------------------------------
  const scmViolations: string[] = [];
  let scmMentioned = false;
  let structuredScmVerified = false;
  const globalHasScmHonestAck = SCM_HONEST_LIMITATION_ACK_RE.test(fullNonRefText);

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '合成控制法估计结果表';
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];

    const isScmSnap =
      method === 'synthetic-control' ||
      method === 'synthetic_control' ||
      method === 'synthetic_control_placebo' ||
      method === 'scm' ||
      /合成控制|(?<!供应链管理\s*[（(]?)(?<![A-Za-z])SCM(?![A-Za-z])|Synthetic\s*Control/iu.test(rawTitle);

    if (!isScmSnap && !warnings.some(w => /\bSCM_/iu.test(w))) continue;
    scmMentioned = true;

    const badScmWarn = warnings.some(w =>
      /SCM_OUTSIDE_CONVEX_HULL|SCM_CONVEX_HULL_EXTRAPOLATION|SCM_NEGATIVE_(?:EXTRAPOLATION_WEIGHTS|DONOR_WEIGHT)|SCM_POOR_PRE_TREATMENT_FIT|SCM_PLACEBO_RANK_NOT_SIGNIFICANT|SCM_MISSING_PLACEBO/iu.test(
        w,
      ),
    );
    if (badScmWarn && !globalHasScmHonestAck) {
      scmViolations.push(
        `${displayTitle}：结果快照告警提示合成控制超出凸包、事前拟合失真或空间安慰剂排位未达显著（p_placebo >= 0.10）`,
      );
      continue;
    }

    const headers = Array.isArray(res.headers) ? res.headers.map(h => String(h)) : [];
    const rows = Array.isArray(res.rows) ? (res.rows as readonly unknown[][]) : [];
    const weightCol = headers.findIndex(h => /^(?:合成权重|捐赠权重|权重|Weight|w_?j)$/iu.test(h.trim()));
    const pPlaceboCol = headers.findIndex(h => /p_?\{?placebo\}?|置换\s*p|安慰剂\s*p|排位概率/iu.test(h));

    let snapFailed = false;
    if (weightCol >= 0) {
      for (const r of rows) {
        if (!Array.isArray(r)) continue;
        if (typeof r[weightCol] === 'boolean') continue;
        const wv = toFiniteCell(r[weightCol]);
        if (Number.isFinite(wv) && wv < -0.001 && !globalHasScmHonestAck) {
          scmViolations.push(`${displayTitle}：合成控制捐赠池出现负权重（${wv}），违背凸单纯形非负内插约束`);
          snapFailed = true;
          break;
        }
      }
    }
    if (!snapFailed && pPlaceboCol >= 0) {
      for (const r of rows) {
        if (!Array.isArray(r)) continue;
        if (typeof r[pPlaceboCol] === 'boolean') continue;
        const pv = toFiniteCell(r[pPlaceboCol]);
        if (Number.isFinite(pv) && pv >= 0.10 && pv <= 1.0 && !globalHasScmHonestAck) {
          scmViolations.push(`${displayTitle}：空间安慰剂置换排位概率 p_placebo = ${pv} >= 0.10 未达显著`);
          snapFailed = true;
          break;
        }
      }
    }
    if (!snapFailed && isScmSnap) {
      structuredScmVerified = true;
    }
  }

  const bodyAndAppendixScmText = nonReferenceSections
    .filter(s => s.part !== 'abstract')
    .map(s => s.text)
    .join('\n')
    .replace(new RegExp(SCM_NEG_GUARD_RE.source, 'giu'), ' ');
  const hasGlobalScmPlacebo = structuredScmVerified || SCM_PLACEBO_EVIDENCE_RE.test(bodyAndAppendixScmText);

  for (const sec of nonReferenceSections) {
    const secWithoutSupplyChain = sec.text.replace(/供应链(?:管理)?\s*[（(]?\s*SCM\s*[）)]?/giu, '供应链管理');
    if (!SCM_TOPIC_RE.test(secWithoutSupplyChain)) continue;
    scmMentioned = true;
    const isFutureOutlookSec = /研究局限|局限与展望|未来展望|后续研究/u.test(sec.title);
    const cleanedSecForScm = secWithoutSupplyChain.replace(new RegExp(SCM_NEG_GUARD_RE.source, 'giu'), ' ');
    let secScmCaught = false;

    for (const rawClause of cleanedSecForScm.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      if (/(?:未来(?:研究)?|后续(?:研究)?|下一步|研究展望)[^。；\n]{0,28}(?:可|拟|建议|若[^。；\n]{0,18}可)[^。；\n]{0,18}(?:引入|采用|结合|开展)[^。；\n]{0,18}(?:合成控制|SCM)/iu.test(clause)) {
        continue;
      }

      const hasHonestScmAck =
        SCM_HONEST_LIMITATION_ACK_RE.test(clause) || SCM_HONEST_LIMITATION_ACK_RE.test(cleanedSecForScm);

      // (a) Negative donor weights, non-simplex sum != 1, or convex hull extrapolation
      const convexHullOrNegWeight =
        /(?:(?<!零|无|非|不含|不带|拒绝|禁用|禁止|避免|杜绝|消除|摒弃)负权重|权重出现负(?:值|数)|允许(?:捐赠)?权重为负|(?:取消|放宽|解除)(?:单纯形)?(?:权重)?非负(?:权重)?约束|不设非负(?:权重)?约束|(?<!零|无|非|不含)无约束(?:OLS|最小二乘|线性)?(?:外推|权重)|权重(?:之)?和\s*(?:≠|!=|不等于|>|＞|<|＜)\s*1|(?:捐赠(?:池|单元)?|对照单元)?权重\s*(?:\$?w_?\{?[A-Za-z0-9]+\}?\$?\s*)?(?:=|≈|为)\s*-\s*0\.\d+|落入[^。；\n]{0,18}凸包(?:之外|以外|外侧)|超出[^。；\n]{0,18}凸包(?:范围|边界)?(?:外|之外|以外)?|处于[^。；\n]{0,16}凸包(?:之外|以外)|(?<!零|无|非|禁止|避免|杜绝)凸包外推)/iu.test(
          clause,
        );
      if (convexHullOrNegWeight && !hasHonestScmAck) {
        scmViolations.push(`${sec.title}：${clause}`);
        secScmCaught = true;
        continue;
      }

      // (b) Severe pre-treatment fit distortion (pre-RMSPE excessive, pre-RMSPE/SD > 0.35, or post/pre RMSPE ratio <= 1.05)
      let poorPreFit =
        /(?:干预前|处理前|事前|政策前|试点前)(?:反事实|合成)?(?:轨迹|序列|均值)?(?:拟合)?(?:严重|明显|显著|大幅)?(?:失真|较差|粗糙|失败|不佳|偏差过大|误差过大|偏离)|(?:处理前|干预前|事前)均方根(?:预测|拟合)?误差(?:过大|畸高|严重偏高)|(?:事前|干预前)?\s*(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?)\s*(?:高于|大于|超过)\s*(?:事后|干预后)?\s*(?:post[-_\s]*RMSPE|RMSPE_?\{?post\}?|事后)/iu.test(
          clause,
        );
      if (!poorPreFit) {
        const nrmseM = clause.match(/(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?)\s*\/\s*(?:SD|标准差)\s*(?:=|≈|为|达|高达)\s*(\d+(?:\.\d+)?)/iu);
        if (nrmseM && Number(nrmseM[1]) > 0.35) {
          poorPreFit = true;
        }
      }
      if (!poorPreFit) {
        const ratioM = clause.match(
          /(?:\bR_?\{?RMSPE\}?\b|(?:后\s*\/\s*前|前后期?|post\s*\/\s*pre|事后与事前)[^，。；\n]{0,18}?RMSPE(?:\s*(?:比值|之比|误差比|比))?)\s*(?:=|≈|为|仅)\s*(\d+(?:\.\d+)?)/iu,
        );
        if (ratioM && Number(ratioM[1]) <= 1.05) {
          poorPreFit = true;
        }
      }
      if (!poorPreFit) {
        const hugePreM = clause.match(/(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?)\s*(?:高达|激增至|飙升至)\s*(\d+(?:\.\d+)?)/iu);
        if (hugePreM && Number(hugePreM[1]) >= 1.5) {
          poorPreFit = true;
        }
      }
      if (!poorPreFit) {
        const preM = clause.match(/(?:pre[-_\s]*RMSPE|RMSPE_?\{?pre\}?|事前\s*RMSPE|干预前\s*RMSPE)\s*(?:=|≈|为|达|高达)\s*(\d+(?:\.\d+)?)/iu);
        const postM = clause.match(/(?:post[-_\s]*RMSPE|RMSPE_?\{?post\}?|事后\s*RMSPE|干预后\s*RMSPE)\s*(?:=|≈|为|仅)\s*(\d+(?:\.\d+)?)/iu);
        if (preM && postM) {
          const preVal = Number(preM[1]);
          const postVal = Number(postM[1]);
          if (Number.isFinite(preVal) && Number.isFinite(postVal) && preVal > postVal && preVal > 0.25) {
            poorPreFit = true;
          }
        }
      }
      if (poorPreFit && !hasHonestScmAck) {
        scmViolations.push(`${sec.title}：${clause}`);
        secScmCaught = true;
        continue;
      }

      // (c) Placebo p-value >= 0.10 or missing placebo rank test while claiming significant policy effect
      let placeboNonSig = false;
      for (const pm of clause.matchAll(
        /(?:\bp_?\{?placebo\}?\b|安慰剂(?:置换|排位)?(?:检验)?\s*p\s*值?|置换(?:排位)?(?:检验)?(?:\s*p\s*值?|概率))\s*(?:=|≈|为|达|高达|>|＞|>=|≥)\s*(0\.\d+|1\.0+)(?![0-9])/giu,
      )) {
        const pv = Number(pm[1]);
        if (Number.isFinite(pv) && pv >= 0.10 && pv <= 1.0) {
          placeboNonSig = true;
          break;
        }
      }
      if (!placeboNonSig) {
        const rankM = clause.match(/(?:安慰剂|RMSPE\s*比值)[^。；\n]{0,18}(?:排位|排名|位列)\s*第?\s*(\d+)\s*\/\s*(\d+)/iu);
        if (rankM) {
          const rk = Number(rankM[1]);
          const tot = Number(rankM[2]);
          if (rk >= 2 && tot >= 4 && rk / tot >= 0.15) {
            placeboNonSig = true;
          }
        }
      }
      const explicitMissingPlacebo =
        /(?:未(?:做|开展|执行|进行|报告)|省略(?:了)?|跳过(?:了)?|缺失)[^。；\n]{0,22}(?:空间|地区|捐赠池)?(?:安慰剂)?(?:置换|排位|安慰剂)(?:排位)?检验/iu.test(
          clause,
        );
      if ((placeboNonSig || explicitMissingPlacebo) && !hasHonestScmAck) {
        scmViolations.push(`${sec.title}：${clause}`);
        secScmCaught = true;
        continue;
      }
    }

    if (!secScmCaught && sec.part !== 'abstract' && !isFutureOutlookSec && !structuredScmVerified) {
      const cleanSec = cleanedSecForScm.replace(
        /(?:研究展望|未来(?:研究|可)|后续(?:研究|拟|可)|下一步拟)[^。；\n]{0,36}(?:合成控制|SCM)/giu,
        ' ',
      );
      const isIntroLitOnly =
        INTRO_CHAPTER_TITLE_RE.test(sec.title) && !/实证|评估|测得|净提升|净效应|τ_?\{?SCM\}?/iu.test(cleanSec);
      const executesScm =
        !isIntroLitOnly &&
        /(?:构建|采用|运用|建立|拟合|执行|基于|通过|开展|实施)[^。；\n]{0,24}(?:Abadie\s*)?(?:合成控制(?:法|模型)?|(?<![A-Za-z])SCM(?![A-Za-z])|Synthetic\s*Control)|(?:合成控制(?:法|模型)?|(?<![A-Za-z])SCM(?![A-Za-z])|合成反事实(?:轨迹|基准))[^。；\n]{0,34}(?:估计|评估|测算|显示|表明|证实|揭示|测得|净效应|净提升|政策效应|处理效应|\\hat\{\\tau\}|τ_?\{?SCM\}?|tau_?\{?SCM\}?)/iu.test(
          cleanSec,
        );
      if (executesScm && !SCM_PLACEBO_EVIDENCE_RE.test(cleanSec) && !hasGlobalScmPlacebo && !globalHasScmHonestAck) {
        scmViolations.push(`${sec.title}：开展合成控制法（SCM）政策效应估计却缺失捐赠池空间安慰剂置换排位检验与前后期 RMSPE 比值核验`);
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. chapter_budget_and_table_prose_balanced (#31)
  // --------------------------------------------------------------------------
  const budgetViolations: string[] = [];
  let budgetMentioned = false;

  const pageBudgetCandidates = [
    rawObj.pageBudgetCheck,
    rawObj.pageBudgetPlan,
    (rawObj.readiness as Record<string, unknown> | undefined)?.pageBudgetCheck,
    (rawObj.manifest as Record<string, unknown> | undefined)?.pageBudgetCheck,
  ];
  for (const cand of pageBudgetCandidates) {
    if (!cand || typeof cand !== 'object' || Array.isArray(cand)) continue;
    budgetMentioned = true;
    const pObj = cand as Record<string, unknown>;
    const bareSecs = Array.isArray(pObj.consecutiveBareTableSections) ? pObj.consecutiveBareTableSections : [];
    const pWarns = [
      ...(Array.isArray(pObj.warnings) ? pObj.warnings : []),
      ...(Array.isArray(pObj.issues) ? pObj.issues : []),
    ].map(x => (typeof x === 'string' ? x : JSON.stringify(x)));
    const allocSevereFrontHeavy =
      pObj.allocationEvaluated === true &&
      typeof pObj.introSharePct === 'number' &&
      typeof pObj.empiricalCoreSharePct === 'number' &&
      pObj.introSharePct > 38 &&
      pObj.empiricalCoreSharePct < 20;
    if (
      pObj.frontHeavyViolation === true ||
      pObj.frontHeavyImbalance === true ||
      pObj.hasBareTableStacking === true ||
      allocSevereFrontHeavy ||
      bareSecs.length > 0 ||
      pWarns.some(w =>
        /FRONT_HEAVY|STARVING_EMPIRICAL|EMPIRICAL_AND_ACTION_STARVED|CONSECUTIVE_(?:BARE|UNINTERPRETED)_TABLES|BARE_TABLE_STACK|STACKED_BARE_TABLES/iu.test(
          w,
        ),
      )
    ) {
      budgetViolations.push('篇幅与图表密度核验单：检出正本头重脚轻篇幅失衡或单节连续堆砌 >= 3 张无解读裸表');
      break;
    }
  }

  for (const res of rawResultList) {
    if (!res || typeof res !== 'object') continue;
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '篇幅配比核验表';
    const warnings = Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
    if (
      warnings.some(w =>
        /FRONT_HEAVY|STARVING_EMPIRICAL|EMPIRICAL_AND_ACTION_STARVED|CONSECUTIVE_(?:BARE|UNINTERPRETED)_TABLES|STACKED_BARE_TABLES/iu.test(
          w,
        ),
      )
    ) {
      budgetMentioned = true;
      budgetViolations.push(`${rawTitle}：结果快照告警提示章节篇幅头重脚轻或连续堆砌裸表无述`);
    }
  }

  // Single-section check: >= 3 consecutive bare tables without analytical prose OR explicit self-stated stacking/imbalance
  for (const sec of nonReferenceSections) {
    const cleanedSec = sec.text.replace(new RegExp(BUDGET_DENSITY_NEG_GUARD_RE.source, 'giu'), ' ');

    for (const rawClause of cleanedSec.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      const explicitBareTables =
        /连续(?:堆砌|罗列|排列|张贴|放置|插入)\s*(?:[3-9]|[1-9]\d|[三四五六七八九十]|多)\s*张(?:统计|数据|三线|交叉|回归|频数|列联|裸)*表[^。；\n]{0,28}(?:却)?(?:零文字|无文字|缺乏文字|未配文字|无任何(?:文字)?(?:分析|解读|过渡)|不做(?:文字)?解读|堆表无述)|(?:出现|存在)(?:严重|突出|明显)?(?:的)?堆表无述|堆表无述(?:问题|现象|弊病)?(?:严重|突出|明显)/iu.test(
          clause,
        );
      const explicitFrontHeavy =
        /(?:绪论|引言|背景|文献(?:综述)?)[^。；\n]{0,26}占比\s*(?:=|≈|为|达|高达|超过|超|占全文)\s*(?:38\.\d*[1-9]\d*|39|[4-9]\d)(?:\.\d+)?\s*[%％][^。；\n]{0,48}(?:实证|建模|模型|对策)[^。；\n]{0,24}(?:仅占|合计仅占|不足|低于|不到)\s*(?:[1-9]|1\d)(?:\.\d+)?\s*[%％]|(?:正本|全文|篇章|章节)?结构(?:严重|明显)?头重脚轻[^。；\n]{0,30}(?:挤压|压缩|削弱)(?:了)?(?:实证|建模|对策)/iu.test(
          clause,
        );
      if (explicitBareTables || explicitFrontHeavy) {
        budgetMentioned = true;
        budgetViolations.push(`${sec.title}：${clause}`);
      }
    }

    if (sec.part !== 'body') continue;

    // Check rawBody markdown/LaTeX/HTML/[[表:...]]/standalone caption consecutive bare tables
    const maxBodyBareTables = countMaxConsecutiveBareTablesInBody(sec.rawBody);
    if (maxBodyBareTables >= 3) {
      budgetMentioned = true;
      budgetViolations.push(
        `${sec.title}：单节连续堆砌 ${maxBodyBareTables} 张统计表却缺失正文文字分析与过渡解读（堆表无述）`,
      );
      continue;
    }

    // Check structured section.blocks for >= 3 consecutive 'table' blocks without substantive prose (>=12 chars) or formula block
    if (sec.rawBlocks.length >= 3) {
      let blockStreak = 0;
      let maxBlockStreak = 0;
      for (const blk of sec.rawBlocks) {
        if (!blk || typeof blk !== 'object') continue;
        const bObj = blk as Record<string, unknown>;
        const kind = bObj.kind;
        if (kind === 'table') {
          blockStreak += 1;
          if (blockStreak > maxBlockStreak) maxBlockStreak = blockStreak;
        } else if (kind === 'formula') {
          blockStreak = 0;
        } else if (kind === 'paragraph' || kind === 'callout') {
          const bTxt = typeof bObj.text === 'string' ? bObj.text.trim() : '';
          const bNoSpace = bTxt.replace(/\s+/gu, '');
          if (bNoSpace.length >= 12 && !/^(?:见|如|再见|详见)?(?:上|下)?表/u.test(bTxt)) {
            blockStreak = 0;
          }
        }
      }
      if (maxBlockStreak >= 3) {
        budgetMentioned = true;
        budgetViolations.push(
          `${sec.title}：章节模块连续排列 ${maxBlockStreak} 张统计表而中间无分析段落过渡（堆表无述）`,
        );
      }
    }
  }

  // Multi-chapter structural share check (only when >= 2 body sections exist, so single-section sectionIssues slices never misfire)
  if (bodySections.length >= 2) {
    let totalBodyWeight = 0;
    let introWeight = 0;
    let empiricalAndActionWeight = 0;
    let introSecCount = 0;
    let empiricalOrActionSecCount = 0;

    for (const sec of bodySections) {
      const charCount = sec.combinedRawBody.replace(/\s+/gu, '').length;
      const exhibitBonus = sec.rawBlocks.filter(
        b => b && typeof b === 'object' && ((b as Record<string, unknown>).kind === 'table' || (b as Record<string, unknown>).kind === 'chart'),
      ).length * 160;
      const secWeight = charCount + exhibitBonus;
      totalBodyWeight += secWeight;

      const isIntro =
        INTRO_CHAPTER_TITLE_RE.test(sec.title) &&
        !/实证|回归|聚类|抽样|问卷|对策|建议|清洗|信度/u.test(sec.title);
      const isEmpOrAction =
        !isIntro &&
        EMPIRICAL_OR_ACTION_TITLE_RE.test(sec.title) &&
        !/文献综述|文献回顾|国内外研究/u.test(sec.title);

      if (isIntro) {
        introWeight += secWeight;
        introSecCount += 1;
      } else if (isEmpOrAction) {
        empiricalAndActionWeight += secWeight;
        empiricalOrActionSecCount += 1;
      }
    }

    if (
      introSecCount >= 1 &&
      (bodySections.length >= 3 || empiricalOrActionSecCount >= 1) &&
      totalBodyWeight >= 120
    ) {
      budgetMentioned = true;
      const introShare = introWeight / totalBodyWeight;
      const empActionShare = empiricalAndActionWeight / totalBodyWeight;
      if (introShare > 0.38 && empActionShare < 0.20) {
        budgetViolations.push(
          `正本章节篇幅严重头重脚轻：绪论与文献背景占比达 ${(introShare * 100).toFixed(1)}%（超 38% 红线），而实证建模与对策章节合计仅占 ${(empActionShare * 100).toFixed(1)}%（不足 20%）`,
        );
      }
    }
  }

  const w44Outcomes: Readonly<
    Record<FourwayScmBudgetId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    fourway_mediation_and_proportion_verified: {
      mentioned: fourwayMentioned,
      violated: fourwayViolations.length > 0,
      hits: fourwayViolations,
    },
    synthetic_control_convex_and_placebo_verified: {
      mentioned: scmMentioned,
      violated: scmViolations.length > 0,
      hits: scmViolations,
    },
    chapter_budget_and_table_prose_balanced: {
      mentioned: budgetMentioned,
      violated: budgetViolations.length > 0,
      hits: budgetViolations,
    },
  };

  const w44Checks: FourwayScmBudgetCheck[] = FOURWAY_SCM_BUDGET_SPECS.map(spec => {
    const outcome = w44Outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const w44Failed = w44Checks.filter(c => c.violated);
  return {
    clean: w44Failed.length === 0,
    checks: w44Checks,
    failedIds: w44Failed.map(c => c.id),
    failedBackendRuleIds: w44Failed.map(c => c.backendRuleId),
  };
}

// ============================================================================
// Wave 45 (Phase 64): Honest Uplift Sample Splitting & Positive Qini Targeting
// (#32), Conjoint WTP Negative Price Slope & No Cross-Scale Raw Coefficient
// Ranking (#33), and Citation Provenance / No Placeholder or Padding (#34) —
// Full 34-Rule Cross-Stack Matrix & 88/88 Strict Advisor Bijection
// ============================================================================

export const UPLIFT_CONJOINT_CITATION_IDS = [
  'honest_uplift_and_qini_targeting_verified',
  'conjoint_wtp_price_slope_verified',
  'citation_provenance_and_no_placeholder_verified',
] as const;
export const WAVE45_PITFALL_IDS = UPLIFT_CONJOINT_CITATION_IDS;
export type UpliftConjointCitationId = (typeof UPLIFT_CONJOINT_CITATION_IDS)[number];
export type UpliftConjointCitationBackendId =
  | 'uplift_in_sample_overfit_or_negative_qini_targeting'
  | 'conjoint_wtp_price_sign_positive_or_utility_extrapolation'
  | 'fabricated_placeholder_citation_or_uncited_bibliography_padding';

export type UpliftConjointCitationRuleSpec = {
  id: UpliftConjointCitationId;
  backendRuleId: UpliftConjointCitationBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence';
  label: string;
  advice: string;
};

export const UPLIFT_CONJOINT_CITATION_SPECS: readonly UpliftConjointCitationRuleSpec[] = [
  {
    id: 'honest_uplift_and_qini_targeting_verified',
    backendRuleId: 'uplift_in_sample_overfit_or_negative_qini_targeting',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '异质增益靶向分析采用诚实样本分割且 Qini 净增益为正方可推荐扩面',
    advice:
      '构建异质性增益树或 Uplift 靶向投放模型时，须将样本划分为探索集（建树寻优分裂点）与诚实估计集（独立估计叶节点条件处理关联与标准误），或采用交叉拟合，严禁在同一样本内既建树又计算叶节点增益；仅当诚实估计集上 Qini 曲线下面积 AUUC > 0 且靶向净增益高于边际投放成本时方可建议优先扩面，AUUC <= 0 或净增益不足以覆盖成本时须如实承认靶向无效并暂缓推广。',
  },
  {
    id: 'conjoint_wtp_price_slope_verified',
    backendRuleId: 'conjoint_wtp_price_sign_positive_or_utility_extrapolation',
    dimension: 'analysis',
    advisorId: 'modeling',
    label: '联合分析支付意愿建立在负向价格斜率之上且属性重要度经效用极差归一',
    advice:
      '联合分析或离散选择模型测算边际支付意愿（WTP = -Δu / β_price）时，价格效用斜率须显著为负（需求曲线正常向下倾斜）；若 β_price >= 0 或近零导致分母趋零，须停止报告 WTP 并排查价格水平设计，严禁照常汇报正支付溢价或天价伪 WTP；比较属性影响力须采用效用极差相对重要度（RI%，加和 100%），不得跨不同量纲直接比较原始回归系数大小。',
  },
  {
    id: 'citation_provenance_and_no_placeholder_verified',
    backendRuleId: 'fabricated_placeholder_citation_or_uncited_bibliography_padding',
    dimension: 'compliance',
    advisorId: 'evidence',
    label: '参考文献真实可溯且与正文引文一一对应无占位虚构或凑数孤儿文献',
    advice:
      '参考文献须按 GB/T 7714—2015 完整著录真实可查的责任者、题名、刊名或出版者与年份，严禁混入“某学者”“张三、李四”“202X”“Journal of XXX”“DOI: 10.0000/”等虚构占位引文；著录表与正文引文须一一对应，严禁堆砌大量正文从未引用的凑数孤儿文献，亦不得出现找不到著录源的悬空引文标号。',
  },
];

export const UPLIFT_CONJOINT_CITATION_BACKEND_PARITY: Readonly<
  Record<UpliftConjointCitationId, UpliftConjointCitationBackendId>
> = {
  honest_uplift_and_qini_targeting_verified: 'uplift_in_sample_overfit_or_negative_qini_targeting',
  conjoint_wtp_price_slope_verified: 'conjoint_wtp_price_sign_positive_or_utility_extrapolation',
  citation_provenance_and_no_placeholder_verified: 'fabricated_placeholder_citation_or_uncited_bibliography_padding',
};
export const WAVE45_BENCHMARK_BACKEND_PARITY = UPLIFT_CONJOINT_CITATION_BACKEND_PARITY;

const UPLIFT_TOPIC_RE =
  /异质(?:性)?(?:处理|干预|补贴)?(?:效应|增益)(?:树|森林|模型|建模|策略|曲线)?|增益(?:决策)?树|(?<![A-Za-z])(?:uplift|Qini|AUUC)(?![A-Za-z])|因果(?:决策)?(?:树|森林)|(?<![A-Za-z])(?:causal|policy)\s*(?:tree|forest)(?![A-Za-z])|(?:策略|政策学习)树|累积增益曲线|(?<![A-Za-z])CATE(?![A-Za-z])|靶向(?:投放|干预|补贴)(?:收益|增益|规则)?|诚实(?:样本)?(?:分割|估计|决策树|增益树)/iu;
const UPLIFT_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|消除|克服|化解|纠偏|警惕|防范|规避|摒弃|拒绝)[^。；\n]{0,60}(?:同(?:一|批)?样本(?:内|上)?(?:既建树|重代入|过拟合)?|样本内(?:重代入|过拟合)?|重代入|过拟合|既建树又|AUUC\s*(?:<=|≤|<|＜|为负)|负\s*Qini|强推(?:高额?|全员)?(?:补贴|扩面)?|扩面|未做[^。；\n]{0,14}(?:诚实|交叉拟合))/iu;
const UPLIFT_HONEST_SPLIT_RE =
  /诚实(?:样本)?(?:分割|拆分|估计|切分|决策|增益|树)|探索(?:建树)?集[^。；\n]{0,44}估计集|估计集[^。；\n]{0,44}探索(?:建树)?集|独立(?:评估|测试|验证|估计|诚实)集|留出(?:验证|估计|测试)?集|样本外(?:评估|估计|核验|验证|测试)|(?<![A-Za-z])honest(?:\s*(?:split|sample|tree|causal))?(?![A-Za-z])|Athey[–\-—\s]*Imbens|50%\s*[/∶:]\s*50%|交叉拟合|cross[-_\s]*fit(?:ting)?/iu;
const UPLIFT_HONEST_RETREAT_RE =
  /(?:不建议|暂缓|暂停|叫停|取消|放弃|停止|不再|不宜|无法支撑|不支持|撤回|退守|仅作探索)[^。；\n]{0,32}(?:大规模|高额?|高成本|盲目|全员|普惠|普发|无差别|差异化)?[^。；\n]{0,16}(?:靶向|扩面|推广|投放|补贴|干预|增益|分层|uplift)|(?:靶向(?:规则|策略|投放)?|uplift)[^。；\n]{0,20}(?:尚)?(?:无效|失效|未优于随机|不优于随机)|无显著异质(?:性)?靶向收益|不具备正净值靶向空间/iu;

const CONJOINT_WTP_TOPIC_RE =
  /联合分析|正交(?:卡片|轮廓|联合)|离散选择(?:实验|模型)?|选择实验|(?<![A-Za-z])(?:conjoint|DCE|part[-_\s]*worth|WTP)(?![A-Za-z])|(?:边际)?支付意愿|支付溢价|(?:分值|部分价值)效用|价格(?:效用|边际效用|回归|分值)?(?:系数|斜率|参数)|(?:\\hat\{\\beta\}|(?<![A-Za-z])β\u0302?|\bbeta)_?\{?(?:price|价格)\}?|跨(?:不同)?量纲|不同(?:测量|物理)?量纲[^。；\n]{0,24}原始(?:回归|偏回归|效用)?系数|(?:属性)?相对重要(?:度|性)(?:\s*RI\s*%?)?[^，。；\n]{0,20}(?:合计|总和|加总|之和)/iu;
const CONJOINT_WTP_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|拒绝)[^。；\n]{0,64}(?:价格(?:效用)?(?:系数|斜率)?(?:为正|非负|大于等于零|>=|≥)|强算\s*WTP|照常汇报正支付溢价|正支付溢价|除零(?:外推|爆炸)|伪(?:溢价|\s*WTP)|天价|跨(?:不同)?量纲|未归一直接拿原始系数|原始(?:回归|效用)?系数(?:大小|比大小)?)/iu;
const CONJOINT_WTP_HONEST_RETREAT_RE =
  /(?:触发(?:需求|价格)?斜率异常(?:保护|熔断)|斜率异常熔断|(?:主动|自动)熔断[^。；\n]{0,22}(?:边际)?(?:支付意愿|WTP)|不予?(?:换算|计算|汇报|报告)|停止(?:换算|计算|汇报|推导|报告|测算)|不(?:再)?(?:换算|计算|报告|汇报|测算)|暂不(?:报告|测算)|放弃\s*WTP\s*(?:货币化)?(?:折算|换算)?|不宜(?:换算|推导|报告)|无法(?:推导|计算))(?:\s*(?:边际)?(?:货币)?(?:支付意愿|WTP|支付溢价))?|(?:支付意愿|WTP)[^。；\n]{0,24}(?:不具备|缺乏|失去)(?:经济学)?(?:意义|解释)|(?:排查|重新设计|修正)[^。；\n]{0,12}价格(?:水平|梯度|属性)/iu;

const CITATION_PLACEHOLDER_REF_RE =
  /某学者|某某学者|某位学者|某某作者|某专家|某教授|佚名学者|(?:^|[\s,，.．[\]］)）])(?:张三|李四|王五|佚名)(?=$|[\s,，.．、和与&])|(?<![A-Za-z])(?:Author\s+(?:et\s+al\.?|[A-Z]\b)|First\s+Author)|(?<![0-9A-Za-z])(?:19|20)(?:[0-9][Xx×]|[Xx×]{2})(?![A-Za-z0-9])|Journal\s+of\s+(?:X{2,}|Test|Placeholder|Sample|Fake|Unknown)\b|X{3,}|《\s*(?:X{2,}|某某[^\n》]{0,12}|待补[^\n》]{0,12})\s*》|某某(?:期刊|学报|杂志|出版社)|(?:期刊名|刊名|出版者|出版社|发表年份|卷期页码|文献题名|作者姓名|作者|题名|年份)\s*[:：]?\s*(?:待补|待查|待填|占位|暂缺|暂无|XXX+)|10\.(?:0{4,}|9{4,}|xxxx|1234\/(?:fake|test|xxx))(?:\/|$|\b)|ISSN\s*0000[-–]0000|CN\s*00[-–]0000|(?:未核实)?(?:编造|虚构|伪造|杜撰)(?:刊号|引文|参考文献)|作者不详|待补(?:充)?(?:引文|文献|出处)?|citation\s*needed|文献引用失效/iu;
const CITATION_PLACEHOLDER_INLINE_RE =
  /张三\s*[,，、和与&\s]\s*李四|(?:某学者|某某学者|某位学者|某专家|某教授|佚名学者|张三|李四|王五|(?<![A-Za-z])(?:Author\s+(?:et\s+al\.?|[A-Z]\b)|First\s+Author))(?:\s*(?:[,，.：:]|\s*等|\s*et\s+al\.?|\s*[（([[［]\s*(?:19|20|\d{1,4}))|[^。；\n]{0,8}(?:指出|认为|发现|提出|证实|研究表明|的研究))|[（(]\s*(?:某学者|某专家|张三|李四|Author\s+et\s+al\.?)[^()（）\n]{0,24}[)）]|(?<![0-9A-Za-z])(?:19|20)(?:[0-9][Xx×]|[Xx×]{2})(?![A-Za-z0-9])|Journal\s+of\s+(?:X{2,}|Test|Placeholder|Sample|Fake|Unknown)\b|(?:^|[\s.，,《〈])X{3,}\s*(?:学报|期刊|杂志|出版社|大学学报|Journal|Review|Press)|《\s*(?:X{2,}|某某[^\n》]{0,12}|待补[^\n》]{0,12})\s*》|某某(?:期刊|学报|杂志|出版社)|(?:期刊名|刊名|出版者|出版社|发表年份|卷期页码|文献题名|作者姓名)(?:待补|待查|待填|占位|暂缺)|DOI\s*[:：=]?\s*10\.(?:0{4,}|9{4,}|xxxx|1234\/(?:fake|test|xxx))|(?<![0-9.])10\.0{4,}\/|ISSN\s*0000[-–]0000|CN\s*00[-–]0000|[[［（(]\s*(?:此处补充文献|待补(?:充)?(?:引文|文献)|文献待补|citation\s*needed|ref\s*\?+|文献引用失效)\s*[\]］）)]/iu;
const CITATION_NEG_GUARD_RE =
  /(?:严禁|禁止|禁用|不得|不可|避免|杜绝|切勿|不能|防止|不宜|警惕|防范|规避|摒弃|拒绝|拦截|清零|清除|剔除|排查|绝无|不存在|未混入)[^。；\n]{0,68}(?:某学者|张三|李四|202[Xx]|20XX|Journal\s+of\s+XXX|10\.0000|虚假占位|占位(?:伪)?引文|虚构|编造|伪造|凑数|孤儿文献|悬空(?:引文|标号)?|文献引用失效)/iu;
const CITATION_EXPLICIT_PADDING_RE =
  /(?:文末|参考文献(?:表|列表)?|文献列表|著录表)[^。；\n]{0,30}(?:凑数|充数|堆砌|罗列|塞入|附列|凑入|注水)(?:[^。；\n]{0,28}(?:从未引用|未被?引用|无正文引用|凑数|孤儿))?|(?:大量|多条|\d{1,3}\s*条)[^。；\n]{0,16}(?:正文)?(?:从未|未被|没有被)(?:正文)?引用的?(?:孤儿)?(?:参考)?文献|正文引文标号[^。；\n]{0,20}(?:悬空缺失|在参考文献表中缺失|越界无对应条目)|(?:未核实)?(?:虚构|编造|伪造|杜撰)(?:了)?[^。；\n]{0,10}(?:刊号|参考文献|引文|文献出处|DOI)/u;

function extractInlineNumericCitationsForAudit(rawText: string): Set<number> {
  const out = new Set<number>();
  if (!rawText) return out;
  const noCode = rawText.replace(/```[\s\S]*?```/gu, ' ');
  const noMath = noCode.replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/gu, ' ');
  const noTokens = noMath.replace(/\[\[[^\]]+\]\]/gu, ' ');
  const nonCitePrefixRe = /(?:区间|范围|取值|刻度|量表|分值|得分|权重|带宽|滞后|阶数|维度|矩阵|向量|集合|支撑域)\s*[:：=为在]?\s*$/u;
  const inlineCiteRe = /(?<![A-Za-z0-9_=∈<>+\-/\d])(?:\^\s*\{?\s*)?[[［]\s*(\d{1,3}(?:\s*[-–—~,，、]\s*\d{1,3})*)\s*[\]］]\}?(?!\s*\()/gu;
  for (const m of noTokens.matchAll(inlineCiteRe)) {
    const idx = m.index ?? 0;
    const prefix = noTokens.slice(Math.max(0, idx - 12), idx);
    if (nonCitePrefixRe.test(prefix)) continue;
    const parts = m[1].split(/[,，、]/u).map(p => p.trim()).filter(Boolean);
    const numsThis: number[] = [];
    let validBracket = true;
    for (const pt of parts) {
      if (/[-–—~]/u.test(pt)) {
        const bounds = pt.split(/[-–—~]/u).map(b => b.trim());
        if (bounds.length !== 2 || !/^\d+$/u.test(bounds[0]) || !/^\d+$/u.test(bounds[1])) {
          validBracket = false;
          break;
        }
        const lo = Number(bounds[0]);
        const hi = Number(bounds[1]);
        if (lo < 1 || hi < lo || hi > 300 || hi - lo > 50) {
          validBracket = false;
          break;
        }
        for (let n = lo; n <= hi; n += 1) numsThis.push(n);
      } else if (/^\d+$/u.test(pt)) {
        const val = Number(pt);
        if (val < 1 || val > 300) {
          validBracket = false;
          break;
        }
        numsThis.push(val);
      } else {
        validBracket = false;
        break;
      }
    }
    if (validBracket && numsThis.length > 0) {
      for (const n of numsThis) out.add(n);
    }
  }
  return out;
}

export type UpliftConjointCitationCheck = {
  id: UpliftConjointCitationId;
  backendRuleId: UpliftConjointCitationBackendId;
  dimension: BenchmarkDimension;
  advisorId: 'modeling' | 'evidence';
  label: string;
  status: 'fail' | 'na';
  violated: boolean;
  mentioned: boolean;
  detail: string;
  advice: string;
  excerpts: string[];
};

export type UpliftConjointCitationAuditResult = {
  clean: boolean;
  checks: UpliftConjointCitationCheck[];
  failedIds: UpliftConjointCitationId[];
  failedBackendRuleIds: UpliftConjointCitationBackendId[];
};

export function auditUpliftConjointAndCitationPitfalls(
  input: EditorContent | string,
): UpliftConjointCitationAuditResult {
  const rawInputObj =
    typeof input === 'object' && input !== null ? (input as unknown as Record<string, unknown>) : null;
  const normalizedSections: readonly ReportSection[] =
    typeof input === 'string'
      ? [{ id: 'raw-input', title: '五、异质增益靶向、联合分析支付意愿与引文溯源核验', body: input, source: '' }]
      : Array.isArray(input?.report) && input.report.length > 0
        ? input.report
        : Array.isArray(rawInputObj?.sections)
          ? (rawInputObj!.sections as readonly ReportSection[])
          : [];

  const rawSections = normalizedSections
    .filter(section => section && typeof section === 'object')
    .map(section => {
      const title = typeof section?.title === 'string' ? section.title : '';
      const part = reportPart(title);
      const rawBody = typeof section?.body === 'string' ? section.body : '';
      const blockRawTexts = Array.isArray(section?.blocks)
        ? section.blocks
            .map(b => (b && typeof b === 'object' && typeof b.text === 'string' ? b.text : ''))
            .filter(Boolean)
        : [];
      const combinedRaw = [rawBody, ...blockRawTexts].filter(Boolean).join('\n');
      const lines = [...writtenLines(rawBody), ...blockRawTexts.flatMap(t => writtenLines(t))];
      return { title, part, combinedRaw, lines, text: lines.join('\n') };
    });

  const isRefSection = (s: { title: string; part: ReportPart }) =>
    s.part === 'references' || /^\s*(?:[一二三四五六七八九十0-9]+[、.\s）)]*)?参考文献\b/u.test(s.title);
  const nonReferenceSections = rawSections.filter(s => !isRefSection(s) && s.lines.length > 0);
  const referenceSections = rawSections.filter(s => isRefSection(s));
  const bodySections = rawSections.filter(s => s.part === 'body' && !isRefSection(s) && s.lines.length > 0);
  const fullNonRefText = nonReferenceSections.map(s => `${s.title}\n${s.text}`).join('\n');

  const rawObj = rawInputObj ?? {};
  const qualityResultList: readonly Record<string, unknown>[] = Array.isArray(
    (input as EditorContent)?.quality?.results,
  )
    ? ((input as EditorContent).quality!.results as unknown as readonly Record<string, unknown>[])
    : [];
  const topResultList: readonly Record<string, unknown>[] = Array.isArray(rawObj.results)
    ? (rawObj.results as readonly Record<string, unknown>[])
    : [];
  const rawResultList: readonly Record<string, unknown>[] = [...qualityResultList, ...topResultList].filter(
    r => r && typeof r === 'object',
  );
  const warningsOf = (res: Record<string, unknown>): string[] =>
    Array.isArray(res.warnings) ? res.warnings.map(w => String(w)) : [];
  const toFiniteCell = (cell: unknown): number =>
    typeof cell === 'number'
      ? cell
      : typeof cell === 'string' && cell.trim() !== ''
        ? Number(cell.trim().replace(/^[|+]/u, '').replace(/[%％|]$/u, ''))
        : Number.NaN;

  // --------------------------------------------------------------------------
  // 1. honest_uplift_and_qini_targeting_verified (#32)
  // --------------------------------------------------------------------------
  const upliftViolations: string[] = [];
  let upliftMentioned = false;
  let structuredUpliftVerified = false;
  const globalUpliftRetreat = UPLIFT_HONEST_RETREAT_RE.test(fullNonRefText);

  for (const res of rawResultList) {
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '异质增益靶向估计表';
    const warnings = warningsOf(res);
    const isUpliftSnap =
      /uplift|qini|auuc|honest[-_\s]*(?:policy|tree)|causal[-_\s]*(?:tree|forest)/iu.test(method) ||
      /增益树|因果树|Qini|AUUC|靶向/iu.test(rawTitle);
    if (!isUpliftSnap && !warnings.some(w => /UPLIFT|QINI|AUUC/iu.test(w))) continue;
    upliftMentioned = true;
    const hardUpliftWarn = warnings.some(w =>
      /UPLIFT_IN_SAMPLE|IN_SAMPLE_OVERFIT|UPLIFT_MISSING_HONEST_SPLIT|NO_HONEST_SPLIT|MISSING_HONEST|UPLIFT_NEGATIVE_AUUC_EXPANSION_SPIN|UPLIFT_COST_EXCEEDS_GAIN_ROLLOUT/iu.test(
        w,
      ),
    );
    const diagUpliftWarn =
      !globalUpliftRetreat &&
      warnings.some(w =>
        /UPLIFT_QINI_AUUC_NONPOSITIVE|QINI_(?:AUUC_)?(?:NON_?POSITIVE|NEGATIVE)|AUUC_(?:NON_?POSITIVE|NEGATIVE)|UPLIFT_NO_LEAF_EXCEEDS_COST|NET_GAIN_BELOW_COST|BELOW_MARGINAL_COST/iu.test(
          w,
        ),
      );
    if (hardUpliftWarn || diagUpliftWarn) {
      upliftViolations.push(`${displayTitle}：结果快照告警提示样本内重代入建树或 Qini 净增益非正仍推荐靶向扩面`);
      continue;
    }
    const headers = Array.isArray(res.headers) ? res.headers.map(h => String(h)) : [];
    const rows = Array.isArray(res.rows) ? (res.rows as readonly unknown[][]) : [];
    const auucCol = headers.findIndex(h => /AUUC|Qini\s*(?:系数|面积|指数)?/iu.test(h));
    let snapBad = false;
    if (auucCol >= 0) {
      for (const r of rows) {
        if (!Array.isArray(r) || typeof r[auucCol] === 'boolean') continue;
        const v = toFiniteCell(r[auucCol]);
        if (Number.isFinite(v) && v <= 0 && !globalUpliftRetreat) {
          upliftViolations.push(`${displayTitle}：诚实估计集 Qini 曲线下面积 AUUC = ${v} 非正却仍报告靶向收益`);
          snapBad = true;
          break;
        }
      }
    }
    if (!snapBad && isUpliftSnap) structuredUpliftVerified = true;
  }

  const empiricalSplitProbeText = nonReferenceSections
    .filter(s => s.part !== 'abstract' && !/文献|综述/u.test(s.title))
    .map(s => s.text)
    .join('\n');
  const hasGlobalHonestSplit =
    structuredUpliftVerified ||
    UPLIFT_HONEST_SPLIT_RE.test(empiricalSplitProbeText.replace(new RegExp(UPLIFT_NEG_GUARD_RE.source, 'giu'), ' '));

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!UPLIFT_TOPIC_RE.test(secProbe)) continue;
    const cleanedSec = sec.text.replace(new RegExp(UPLIFT_NEG_GUARD_RE.source, 'giu'), ' ');
    if (!UPLIFT_TOPIC_RE.test(`${sec.title}\n${cleanedSec}`)) continue;
    upliftMentioned = true;
    const isOutlookSec = /研究局限|局限与展望|未来展望|后续研究|研究展望/u.test(sec.title);
    const isLitReviewSec = /文献|综述/u.test(sec.title);
    const secRetreat = UPLIFT_HONEST_RETREAT_RE.test(cleanedSec);
    const secExpansionSpin =
      /(?:仍|依然|照样|照常|据此|进而|大力|全面|强行|继续|坚持|仍然|却)(?:强推|推行|推进|推广|实施|建议|推荐|启动|扩大|扩面|加码|加大)[^。；\n]{0,26}(?:高额?|大规模|全员|全域|全面|普惠)?(?:补贴|投放|扩面|推广|营销干预)|(?:证实|表明|说明)[^。；\n]{0,20}靶向(?:投放|补贴)?(?:收益|净增益)(?:高度|显著)?(?:可观|有效|成立|显著)/iu.test(
        cleanedSec,
      );
    let secCaught = false;

    for (const rawClause of cleanedSec.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      if (
        /(?:研究展望|未来(?:研究|可)?|后续(?:研究|拟|可)?|下一步(?:拟)?|有待后续)[^。；\n]{0,36}(?:可|拟|建议|引入|采用|结合|开展|Uplift|增益树|异质(?:性)?增益|因果(?:树|森林)|Qini|AUUC)/iu.test(
          clause,
        ) &&
        !/(?:测得|识别出|样本内|重代入)/u.test(clause)
      ) {
        continue;
      }
      const clauseRetreat = UPLIFT_HONEST_RETREAT_RE.test(clause) || secRetreat;

      const inSampleOverfit =
        /(?:在?同(?:一|批)(?:份|全量|原始)?样本|全(?:量)?样本|样本内|训练(?:样本|集))[^。；\n]{0,34}(?:既|同时|一并)?(?:完成)?(?:搜索|划分|构建|建树|生长|分裂|训练|寻优|拟合)[^。；\n]{0,34}(?:又|并|和|与|再|同时)?[^。；\n]{0,12}(?:直接)?(?:估计|计算|测算|评估|汇报|报告)[^。；\n]{0,14}(?:叶(?:节点)?|分叶|组内|节点|净?增益|处理效应|效应|CATE|uplift|Qini|AUUC)/iu.test(
          clause,
        ) ||
        /(?:既|同时|一并)(?:在同一样本(?:内|上)?)?(?:完成)?(?:建树|生长|分裂|搜索分裂点?)[^。；\n]{0,20}(?:又|并|与|和)[^。；\n]{0,16}(?:直接)?(?:估计|计算|测算)[^。；\n]{0,12}(?:叶|分叶|增益|效应)/u.test(
          clause,
        ) ||
        /(?:(?:样本内(?:直接|原位)?重代入|全样本(?:不分割)?直接重代入|训练集(?:内|原位)?直接重代入)(?!(?:偏误|偏差|风险|隐患))|重代入(?:样本)?(?:估计|评估))/u.test(
          clause,
        ) ||
        /(?:未(?:做|进行|执行|采用|划分|开展)|没有|未经|不做|不划分|省略(?:了)?|跳过|缺(?:失|少))[^。；\n]{0,30}(?:Athey[–\-—\s]*Imbens\s*)?(?:诚实(?:样本)?(?:分割|拆分|估计)|Honest\s*Split(?:ting)?|独立(?:诚实)?估计集|样本(?:分割|拆分)|(?:样本外)?交叉拟合|cross[-\s]*fit)/iu.test(
          clause,
        );
      if (inSampleOverfit) {
        upliftViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }

      let nonPositiveQini = false;
      for (const m of clause.matchAll(
        /(?:Qini\s*(?:累积)?(?:曲线)?(?:净)?(?:面积|系数|指数|值)?\s*(?:AUUC)?|(?<![A-Za-z])AUUC(?![A-Za-z])|累积增益(?:曲线下)?面积差?)\s*(?:(?:[=:：≈]|为|仅|仅为|只有|低至|跌至)\s*([−–-]\s*\d+(?:\.\d+)?|0(?:\.0+)?(?![0-9.])|(?:<=|[<＜≤])\s*0(?:\.0+)?)|((?:<=|[<＜≤])\s*0(?:\.0+)?))/giu,
      )) {
        const rawVal = (m[1] ?? m[2] ?? '').replace(/\s+/gu, '').replace(/[−–]/gu, '-');
        if (/^(?:<=|[<＜≤])/u.test(rawVal)) {
          nonPositiveQini = true;
          break;
        }
        const v = Number(rawVal);
        if (Number.isFinite(v) && v <= 0) {
          nonPositiveQini = true;
          break;
        }
      }
      if (
        !nonPositiveQini &&
        /(?:Qini(?:\s*(?:累积增益)?曲线)?|AUUC|增益曲线|累积增益(?:曲线下)?面积差?)[^。；\n]{0,20}(?:为负|小于零|低于零|(?:<=|[<＜≤])\s*0|(?:整体|全程|大部)?(?:位于|低于|落入|跌破)随机(?:投放|对角)?(?:基线|对角线)(?:之)?(?:下方|之下)?|未优于随机|不优于随机)/iu.test(
          clause,
        )
      ) {
        nonPositiveQini = true;
      }
      const netBelowCost =
        /(?:(?:各?叶节点|目标客群|最高(?:增益)?叶|最优叶|Top[-\s]*\d+%?|受众)?(?:条件|预测|平均|边际|靶向|增量)?(?:净)?(?:增益|收益))[^，。；\n]{0,24}(?:均)?(?:低于|小于|不足以覆盖|未能覆盖|不及|未超过|(?:<=|[<＜≤])\s*)(?:单客|单位|投放|补贴|干预)?(?:边际)?(?:投放|干预|补贴)?成本|(?:全叶\s*(?:τ̂|\\hat\{\\tau\}|tau)\s*(?:<=|[≤<＜])\s*c\b)|扣除(?:补贴|投放)成本后净收益(?:率)?为负/iu.test(
          clause,
        );
      const stillPush = clauseRetreat
        ? /(?:仍|依然|照样|照常|强行|执意)(?:强推|推行|推进|实施|启动|扩大|加码)[^。；\n]{0,24}(?:补贴|投放|扩面|推广)/iu.test(clause)
        : /(?:仍|依然|照样|照常|据此|进而|大力|全面|强行|继续|坚持|仍然|却)?(?:强推|推行|推进|推广|实施|启动|扩大|扩面|加码|加大)[^。；\n]{0,26}(?:高额?|大规模|全员|全域|全面|普惠)?(?:补贴|投放|扩面|推广|营销干预)|(?:仍|依然|照样|照常|据此|进而|继续|坚持|仍然|却)[^。；\n]{0,16}(?:建议|推荐)[^。；\n]{0,20}(?:补贴|投放|扩面|推广)|(?:建议|推荐)[^。；\n]{0,14}(?:全面|大规模|全员|高额|普惠|优先)(?:扩面|推广|加大补贴|全域投放|补贴)|(?:证实|表明|说明)[^。；\n]{0,20}靶向(?:投放|补贴)?(?:收益|净增益)(?:高度|显著)?(?:可观|有效|成立|显著)/iu.test(
            clause,
          );
      if (nonPositiveQini && (!clauseRetreat || stillPush)) {
        upliftViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }
      if (netBelowCost && (!clauseRetreat || stillPush || (!clauseRetreat && secExpansionSpin))) {
        upliftViolations.push(`${sec.title}：${clause}`);
        secCaught = true;
        continue;
      }
    }

    if (!secCaught && !isOutlookSec && !isLitReviewSec && !hasGlobalHonestSplit && !secRetreat && !globalUpliftRetreat) {
      const executesUplift =
        /(?:构建|采用|运用|建立|拟合|训练|执行|基于|通过|开展|实施)[^。；\n]{0,26}(?:异质(?:性)?(?:处理|干预)?增益(?:决策)?树|(?<![A-Za-z])uplift(?![A-Za-z])\s*(?:决策树|树|森林|模型)?|因果(?:决策)?树|策略树|causal\s*tree|policy\s*tree)[^。；\n]{0,44}(?:测得|识别|估计|测算|显示|表明|筛选|锁定|叶节点|分叶|净增益|Top[-\s]*\d+%)/iu.test(
          cleanedSec,
        ) ||
        (sec.part !== 'abstract' &&
          /(?:构建|采用|运用|建立|拟合|训练|执行|基于|通过|开展|实施)[^。；\n]{0,22}(?:异质性)?(?:增益树|因果树|策略树|(?<![A-Za-z])uplift(?![A-Za-z])|causal\s*tree|policy\s*tree)/iu.test(
            cleanedSec,
          ));
      if (executesUplift) {
        upliftViolations.push(`${sec.title}：构建异质性增益树开展靶向投放评估却缺失诚实样本分割或交叉拟合说明`);
      }
    }
  }

  // --------------------------------------------------------------------------
  // 2. conjoint_wtp_price_slope_verified (#33)
  // --------------------------------------------------------------------------
  const conjointViolations: string[] = [];
  let conjointMentioned = false;
  const globalConjointRetreat = CONJOINT_WTP_HONEST_RETREAT_RE.test(fullNonRefText);

  for (const res of rawResultList) {
    const method = typeof res.method === 'string' ? res.method.trim().toLowerCase() : '';
    const rawTitle = typeof res.title === 'string' ? res.title.trim() : '';
    const displayTitle = rawTitle || '联合分析支付意愿估计表';
    const warnings = warningsOf(res);
    const isConjointSnap =
      /conjoint|(?<![A-Za-z])wtp(?![A-Za-z])|part[-_\s]*worth|discrete[-_\s]*choice/iu.test(method) ||
      /联合分析|离散选择|支付意愿|(?<![A-Za-z])WTP(?![A-Za-z])|分值效用/iu.test(rawTitle);
    if (!isConjointSnap && !warnings.some(w => /CONJOINT|WTP|PRICE_(?:SLOPE|SIGN|COEF)/iu.test(w))) continue;
    conjointMentioned = true;
    const hardConjointWarn = warnings.some(w =>
      /CONJOINT_WTP_DIVISION_BLOWUP|CONJOINT_UNNORMALIZED_RAW_COEF_COMPARISON|CONJOINT_RI_SUM_NOT_100PCT|CONJOINT_POSITIVE_PRICE_WTP_SPIN|WTP_(?:PRICE_SIGN|EXPLOSION|UNDEFINED|INVALID)|RAW_COEF(?:FICIENT)?_(?:CROSS_SCALE|COMPARISON)|CROSS_SCALE/iu.test(
        w,
      ),
    );
    const slopeConjointWarn =
      !globalConjointRetreat &&
      warnings.some(w =>
        /CONJOINT_PRICE_SLOPE_NONNEGATIVE|PRICE_SLOPE_ABNORMAL|PRICE_(?:SLOPE|SIGN|COEF(?:FICIENT)?)_(?:NON_?NEGATIVE|POSITIVE|ANOMALY|NEAR_ZERO)|NON_?NEGATIVE_PRICE/iu.test(
          w,
        ),
      );
    if (hardConjointWarn || slopeConjointWarn) {
      conjointViolations.push(`${displayTitle}：结果快照告警提示价格效用斜率非负、近零除爆炸或跨量纲原始系数误用`);
      continue;
    }
    const headers = Array.isArray(res.headers) ? res.headers.map(h => String(h)) : [];
    const rows = Array.isArray(res.rows) ? (res.rows as readonly unknown[][]) : [];
    const priceCol = headers.findIndex(h =>
      /价格(?:效用)?(?:系数|斜率|参数)|β\u0302?_?\{?(?:price|价格)\}?|beta_?price|price[_\s]*(?:coef|slope)/iu.test(h),
    );
    const wtpCol = headers.findIndex(h => /(?<![A-Za-z])WTP(?![A-Za-z])|边际支付意愿|支付溢价/iu.test(h));
    if (priceCol >= 0) {
      for (const r of rows) {
        if (!Array.isArray(r) || typeof r[priceCol] === 'boolean') continue;
        const v = toFiniteCell(r[priceCol]);
        if (Number.isFinite(v) && v >= 0 && !globalConjointRetreat) {
          const wtpAbortedCell =
            wtpCol >= 0 && typeof r[wtpCol] === 'string' && /熔断|不予|停止|—|--|N\/A/iu.test(String(r[wtpCol]));
          if (!wtpAbortedCell) {
            conjointViolations.push(`${displayTitle}：价格效用斜率 β_price = ${v} 非负却据此推导支付意愿`);
            break;
          }
        }
      }
    }
  }

  for (const sec of nonReferenceSections) {
    const secProbe = `${sec.title}\n${sec.text}`;
    if (!CONJOINT_WTP_TOPIC_RE.test(secProbe)) continue;
    const cleanedSec = sec.text.replace(new RegExp(CONJOINT_WTP_NEG_GUARD_RE.source, 'giu'), ' ');
    if (!CONJOINT_WTP_TOPIC_RE.test(`${sec.title}\n${cleanedSec}`)) continue;
    conjointMentioned = true;
    const secRetreat = CONJOINT_WTP_HONEST_RETREAT_RE.test(cleanedSec);
    const secReportsWtp =
      /(?:支付意愿|(?<![A-Za-z])WTP(?![A-Za-z])|支付溢价|愿意多付|溢价)[^。；\n]{0,24}(?:=|≈|为|达|高达|约|可达|增加|提升)\s*[+]?\s*[\d,]+/iu.test(
        cleanedSec,
      ) || /(?:愿意|可|能够)?(?:多|额外)?支付\s*[\d,]+(?:\.\d+)?\s*(?:元|万元|美元)/u.test(cleanedSec);

    for (const rawClause of cleanedSec.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      const clauseRetreat = CONJOINT_WTP_HONEST_RETREAT_RE.test(clause) || secRetreat;

      let priceNonNeg = false;
      let priceNearZero = false;
      for (const m of clause.matchAll(
        /(?<!绝对值)(?<!绝对值为)(?<!\|)(?:价格(?:属性)?(?:的)?(?:效用|边际效用|回归|分值)?(?:系数|斜率|参数|效用值)|\\hat\{\\beta\}_?\{?(?:price|价格)\}?|(?<![A-Za-z])β\u0302?_?\{?(?:price|价格)\}?|\\beta_?\{?(?:price|价格)\}?|\bbeta_?\{?(?:price|价格)\}?|\bb_?price\b)\s*(?:(?:[=:：≈]|为|达|升至|仅为?)\s*([+−–-]?\s*\d+(?:\.\d+)?|(?:>=|<=|[>＞≥])\s*0(?:\.0+)?)|((?:>=|[>＞≥])\s*0(?:\.0+)?))/giu,
      )) {
        const rawVal = (m[1] ?? m[2] ?? '').replace(/\s+/gu, '').replace(/[−–]/gu, '-');
        if (/^(?:>=|[>＞≥])/u.test(rawVal)) {
          priceNonNeg = true;
          continue;
        }
        const v = Number(rawVal);
        if (!Number.isFinite(v)) continue;
        if (v >= 0) priceNonNeg = true;
        else if (Math.abs(v) < 0.005) priceNearZero = true;
      }
      if (
        !priceNonNeg &&
        /价格(?:属性)?(?:的)?(?:效用|回归)?(?:系数|斜率|参数)[^，。；\n]{0,12}(?:显著)?(?:为正(?:值|数)?|大于零|大于等于零|非负|(?:>=|[≥>＞])\s*0|反常(?:为正|向上)|正向显著)|需求曲线(?:反常)?(?:向上倾斜|上翘|向上)|价格越高[^。；\n]{0,10}(?:效用|偏好)越高/u.test(
          clause,
        )
      ) {
        priceNonNeg = true;
      }
      const nearZeroBlowup =
        /(?:价格(?:效用)?(?:斜率|系数)|(?:\\hat\{\\beta\}|(?<![A-Za-z])β\u0302?|\bbeta)_?\{?(?:price|价格)\}?)[^。；\n]{0,26}(?:近零|趋近于零|极小|[−–-]?\s*0\.000\d+)[^。；\n]{0,36}(?:除零|近零除|爆出|膨胀|飙升|算出|得出|高达)|(?:近零除|除数近零)[^。；\n]{0,28}(?:爆出|导致|产生|算出)?[^。；\n]{0,20}(?:天价|畸高|失真|伪)?\s*(?:边际支付意愿|(?<![A-Za-z])WTP(?![A-Za-z])|支付溢价)|(?:单餐|单次(?:助餐|快餐|配送|夜游)?|每份(?:餐品|套餐)?|每单(?:配送)?|月卡)[^，。；\n]{0,20}(?:边际支付意愿|支付溢价|(?<![A-Za-z])WTP(?![A-Za-z]))\s*(?:[=:：≈]|高达|飙升至|爆出)\s*(?:[5-9]\d{3,}|[1-9]\d{4,})(?:\.\d+)?\s*元/iu.test(
          clause,
        );
      const clauseReportsWtp =
        /(?:支付意愿|(?<![A-Za-z])WTP(?![A-Za-z])|支付溢价|溢价)[^。；\n]{0,24}(?:=|≈|为|达|高达|约|可达)\s*[+]?\s*[\d,]+|天价|愿意(?:多|额外)支付/iu.test(
          clause,
        );
      if ((priceNonNeg || nearZeroBlowup || (priceNearZero && (clauseReportsWtp || secReportsWtp))) && !clauseRetreat) {
        conjointViolations.push(`${sec.title}：${clause}`);
        continue;
      }

      const crossScaleRaw =
        /(?:未(?:经|做|进行|执行)?(?:效用极差|极差)?(?:归一(?:化)?|标准化|零和效应编码|无量纲化(?:处理)?|量纲统一|量纲化)|跨(?:不同)?量纲|不同(?:测量|物理)?量纲|量纲(?:不同|各异|悬殊))[^。；\n]{0,34}(?:直接)?(?:拿|以|用|凭|按|依据|对比|比较)?[^。；\n]{0,22}(?:原始(?:回归|偏回归|效用|分值|斜率)?系数(?:绝对值)?(?:比大小|比较大小|排序(?:属性)?重要度|判定贡献大小|衡量相对重要)|(?:比较|对比|排序|比大小|判定)[^。；\n]{0,16}(?:原始)?(?:回归|偏回归)?(?:系数|效用|重要)?)/u.test(
          clause,
        ) ||
        /(?:直接拿|直接按|直接用|直接以)(?:各属性|不同量纲(?:自变量|属性)?)?(?:的)?原始(?:回归|偏回归|效用|分值效用|效用值)?(?:系数|效用值|分值效用)(?:大小|绝对值)?(?:排序|比较|对比|比大小|判定|认定|衡量)[^。；\n]{0,16}(?:属性)?(?:重要|影响力|权重|优先)?/u.test(
          clause,
        ) ||
        /(?:属性)?相对重要(?:度|性)(?:\s*RI\s*%?)?[^，。；\n]{0,20}(?:合计|总和|加总|之和)\s*(?:[=:：≈]|为|达)?\s*(?:10[2-9]|1[1-9]\d|[2-9]\d{2}|[1-8]\d)(?:\.\d+)?\s*[%％]/iu.test(
          clause,
        );
      if (crossScaleRaw && !/计算相对重要度|采用(?:效用极差|零和效应编码)?(?:效用极差)?(?:占比|相对重要度)/u.test(clause)) {
        conjointViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. citation_provenance_and_no_placeholder_verified (#34)
  // --------------------------------------------------------------------------
  const citationViolations: string[] = [];
  let citationMentioned = false;

  const provenanceCandidates = [
    rawObj.citationProvenanceCheck,
    rawObj.citationProvenanceLedger,
    rawObj.citationProvenance,
    (rawObj.readiness as Record<string, unknown> | undefined)?.citationProvenanceCheck,
    (rawObj.manifest as Record<string, unknown> | undefined)?.citationProvenanceCheck,
  ];
  for (const cand of provenanceCandidates) {
    if (!cand || typeof cand !== 'object' || Array.isArray(cand)) continue;
    citationMentioned = true;
    const cObj = cand as Record<string, unknown>;
    const num = (k: string) => (typeof cObj[k] === 'number' && Number.isFinite(cObj[k] as number) ? (cObj[k] as number) : 0);
    const arrLen = (k: string) => (Array.isArray(cObj[k]) ? (cObj[k] as unknown[]).length : 0);
    const placeholderCount = Math.max(
      num('placeholderCount'),
      num('fabricatedCount'),
      arrLen('placeholderReferences'),
      arrLen('fabricatedReferences'),
      arrLen('fabricatedPlaceholders'),
    );
    const orphanCount = Math.max(
      num('orphanCount'),
      num('uncitedCount'),
      arrLen('orphanReferences'),
      arrLen('uncitedReferences'),
    );
    const refTotal = Math.max(num('referenceCount'), num('totalReferences'), orphanCount);
    const orphanPadded = orphanCount >= 3 && (refTotal < 4 || orphanCount / refTotal >= 0.40);
    const danglingCount = Math.max(num('danglingCount'), arrLen('danglingCitations'));
    const cWarns = [
      ...(Array.isArray(cObj.warnings) ? cObj.warnings : []),
      ...(Array.isArray(cObj.issues) ? cObj.issues : []),
    ].map(x => (typeof x === 'string' ? x : JSON.stringify(x)));
    if (
      placeholderCount > 0 ||
      danglingCount > 0 ||
      orphanPadded ||
      cWarns.some(w =>
        /PLACEHOLDER|FABRICATED|DANGLING|ORPHAN_(?:REFERENCE|BIBLIOGRAPHY)_PADDING|UNCITED_(?:REFERENCE|BIBLIOGRAPHY|PADDING)/iu.test(
          w,
        ),
      )
    ) {
      citationViolations.push('引文溯源核验台账：检出虚构占位引文、悬空引文标号或大量正文未引用的凑数文献');
      break;
    }
  }

  for (const res of rawResultList) {
    const warnings = warningsOf(res);
    if (
      warnings.some(w =>
        /CITATION_PLACEHOLDER|FABRICATED_CITATION|DANGLING_CITATION|UNCITED_(?:REFERENCE|BIBLIOGRAPHY)_PADDING/iu.test(w),
      )
    ) {
      citationMentioned = true;
      const rawTitle = typeof res.title === 'string' && res.title.trim() ? res.title.trim() : '引文核验表';
      citationViolations.push(`${rawTitle}：结果快照告警提示虚构占位引文或凑数孤儿文献`);
    }
  }

  // Reference entries (structured content.references, raw payload references, and the references section lines)
  const structuredRefs: readonly Record<string, unknown>[] = Array.isArray(rawObj.references)
    ? (rawObj.references as unknown[]).filter(
        (r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r),
      )
    : [];
  const rawStringRefs: readonly string[] = Array.isArray(rawObj.references)
    ? (rawObj.references as unknown[]).filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    : [];
  const structuredRefTexts = structuredRefs.map(r => {
    try {
      if (typeof r.type === 'string' && Array.isArray(r.authors)) {
        return formatReference(r as unknown as Parameters<typeof formatReference>[0]);
      }
    } catch {
      /* fall through to loose join */
    }
    return Object.values(r)
      .map(v => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : ''))
      .filter(Boolean)
      .join(' ');
  });
  const refSectionLines = referenceSections
    .flatMap(s => s.lines)
    .filter(l => l.trim().length > 0 && !/^参考文献\s*$/u.test(l.trim()));
  const scanReferenceList = referenceSections.length > 0 || nonReferenceSections.length >= 2 || typeof input === 'string';
  const allRefTexts = scanReferenceList ? [...structuredRefTexts, ...rawStringRefs, ...refSectionLines] : [];
  if (allRefTexts.length > 0) citationMentioned = true;

  for (let i = 0; i < structuredRefs.length && scanReferenceList; i += 1) {
    const r = structuredRefs[i];
    const authorsList = Array.isArray(r.authors)
      ? r.authors.map(a => String(a).trim()).filter(Boolean)
      : typeof r.authors === 'string'
        ? r.authors.split(/[,，;；、]/u).map(a => a.trim()).filter(Boolean)
        : [];
    const badAuthor = authorsList.find(a =>
      /^(?:张三|李四|王五|某学者|某某学者|某某作者|佚名|Author\s*[A-Z]|First\s+Author|XXX+)$/iu.test(a),
    );
    if (badAuthor) {
      citationViolations.push(`参考文献：第 ${i + 1} 条结构化著录责任者含虚假占位（“${badAuthor}”）`);
      break;
    }
  }

  const placeholderRefHits = allRefTexts.filter(t => CITATION_PLACEHOLDER_REF_RE.test(t) && !CITATION_NEG_GUARD_RE.test(t));
  if (placeholderRefHits.length > 0) {
    citationViolations.push(`参考文献：${placeholderRefHits.length} 条著录含虚构占位信息，如“${placeholderRefHits[0].slice(0, 36)}”`);
  }

  for (const sec of nonReferenceSections) {
    if (sec.part === 'appendix' && /问卷/u.test(sec.title)) continue;
    const cleanedSec = `${sec.title}\n${sec.text}`.replace(new RegExp(CITATION_NEG_GUARD_RE.source, 'giu'), ' ');
    for (const rawClause of cleanedSec.split(/(?<=[。；！？!?\n])/u)) {
      const clause = rawClause.trim();
      if (!clause) continue;
      if (
        /^(?:Q\d+|第\s*\d+\s*题)\s*[（(.、：:]|[（(]\s*(?:单选题|多选题|量表题|矩阵题|排序题|填空题)\s*[)）]|如果[^。？?\n]{2,64}您的感受是/u.test(
          clause,
        )
      ) {
        continue;
      }
      if (CITATION_PLACEHOLDER_INLINE_RE.test(clause)) {
        citationMentioned = true;
        citationViolations.push(`${sec.title}：${clause}`);
        continue;
      }
      if (CITATION_EXPLICIT_PADDING_RE.test(clause)) {
        citationMentioned = true;
        citationViolations.push(`${sec.title}：${clause}`);
      }
    }
  }

  // Whole-document orphan padding & dangling citations (on multi-section documents)
  const nonBibProbeText = [
    typeof rawObj.title === 'string' ? rawObj.title : '',
    typeof rawObj.subtitle === 'string' ? rawObj.subtitle : '',
    ...nonReferenceSections.map(s => `${s.title}\n${s.combinedRaw}`),
  ]
    .filter(Boolean)
    .join('\n');
  const citeTokenIds: string[] = [];
  for (const m of nonBibProbeText.matchAll(/\[\[引:([^\]\n]{1,80})\]\]/gu)) {
    for (const rawId of m[1].split(/[,，]/u)) {
      const cid = rawId.trim();
      if (cid && !citeTokenIds.includes(cid)) citeTokenIds.push(cid);
    }
  }
  const citedNumericSet = extractInlineNumericCitationsForAudit(nonBibProbeText);
  const hasReferencesArrayKey = Array.isArray(rawObj.references);

  if (hasReferencesArrayKey && (bodySections.length >= 2 || nonReferenceSections.length >= 2)) {
    const knownIds = new Set(structuredRefs.map(r => (typeof r.id === 'string' ? r.id.trim() : '')).filter(Boolean));
    const danglingTokens = citeTokenIds.filter(id => !knownIds.has(id));
    if (danglingTokens.length > 0) {
      citationMentioned = true;
      citationViolations.push(`正文引文：${danglingTokens.length} 处引文标记找不到对应著录源（如“${danglingTokens[0]}”悬空引用）`);
    }
    const substantialRefs = structuredRefs.filter(
      r =>
        typeof r.id === 'string' &&
        r.id.trim().length > 0 &&
        ((typeof r.title === 'string' && r.title.trim().length > 0) ||
          (typeof r.text === 'string' && r.text.trim().length > 0)),
    );
    if (substantialRefs.length >= 4 && nonReferenceSections.length >= 2) {
      citationMentioned = true;
      const citedTokenSet = new Set(citeTokenIds);
      const uncitedRefs = substantialRefs.filter((r, idx) => {
        const rid = String(r.id).trim();
        if (citedTokenSet.has(rid) || citedNumericSet.has(idx + 1)) return false;
        const authors = Array.isArray(r.authors) ? r.authors.map(a => String(a).trim()).filter(Boolean) : [];
        const firstAuthor = authors[0] ?? '';
        const yr = typeof r.year === 'string' || typeof r.year === 'number' ? String(r.year).trim() : '';
        if (firstAuthor.length >= 2 && nonBibProbeText.includes(firstAuthor) && (!yr || nonBibProbeText.includes(yr))) {
          return false;
        }
        return true;
      });
      if (uncitedRefs.length >= 3 && uncitedRefs.length / substantialRefs.length >= 0.40) {
        citationViolations.push(
          `参考文献：著录 ${substantialRefs.length} 条中有 ${uncitedRefs.length} 条从未在正文引用，属凑数孤儿文献`,
        );
      }
    }
  } else if (referenceSections.length > 0 && structuredRefs.length === 0) {
    citationMentioned = true;
    const bibEntries = new Map<number, string>();
    for (const ln of refSectionLines) {
      const mNum = ln.match(/^\s*(?:[[［(（]\s*(\d{1,3})\s*[\]］)）]|(\d{1,3})\s*[.、])\s*(\S.*)$/u);
      if (mNum) {
        bibEntries.set(Number(mNum[1] || mNum[2]), mNum[3].trim());
      }
    }
    if (bibEntries.size > 0 && citeTokenIds.length === 0) {
      const dangling = [...citedNumericSet].filter(n => !bibEntries.has(n)).sort((a, b) => a - b);
      if (dangling.length > 0) {
        citationViolations.push(`正文引文：标号 [${dangling.slice(0, 3).join(', ')}] 在参考文献著录表中缺失（悬空引用）`);
      }
      if (bibEntries.size >= 4 && nonReferenceSections.length >= 2) {
        const orphanNums = [...bibEntries.keys()].filter(k => !citedNumericSet.has(k));
        if (orphanNums.length >= 3 && orphanNums.length / bibEntries.size >= 0.40) {
          citationViolations.push(
            `参考文献：列表 ${bibEntries.size} 条中有 ${orphanNums.length} 条从未在正文引用，属凑数孤儿文献`,
          );
        }
      }
    } else if (refSectionLines.length === 0 && citedNumericSet.size >= 2 && citeTokenIds.length === 0) {
      citationViolations.push(`参考文献：正文标注 ${citedNumericSet.size} 处顺序编码文献序号，但参考文献章节为空导致标号悬空`);
    }
  }

  const w45Outcomes: Readonly<
    Record<UpliftConjointCitationId, { mentioned: boolean; violated: boolean; hits: string[] }>
  > = {
    honest_uplift_and_qini_targeting_verified: {
      mentioned: upliftMentioned,
      violated: upliftViolations.length > 0,
      hits: upliftViolations,
    },
    conjoint_wtp_price_slope_verified: {
      mentioned: conjointMentioned,
      violated: conjointViolations.length > 0,
      hits: conjointViolations,
    },
    citation_provenance_and_no_placeholder_verified: {
      mentioned: citationMentioned,
      violated: citationViolations.length > 0,
      hits: citationViolations,
    },
  };

  const w45Checks: UpliftConjointCitationCheck[] = UPLIFT_CONJOINT_CITATION_SPECS.map(spec => {
    const outcome = w45Outcomes[spec.id];
    const detail = outcome.violated
      ? `${outcome.hits.length} 处有此问题，如“${sanitizeDiagnosticSnippet(outcome.hits[0])}…”。${spec.advice}`
      : outcome.mentioned
        ? '相关表述未见此问题。'
        : '正文未涉及。';
    return {
      id: spec.id,
      backendRuleId: spec.backendRuleId,
      dimension: spec.dimension,
      advisorId: spec.advisorId,
      label: spec.label,
      status: outcome.violated ? 'fail' : 'na',
      violated: outcome.violated,
      mentioned: outcome.mentioned,
      detail,
      advice: spec.advice,
      excerpts: outcome.hits.map(sanitizeDiagnosticSnippet),
    };
  });

  const w45Failed = w45Checks.filter(c => c.violated);
  return {
    clean: w45Failed.length === 0,
    checks: w45Checks,
    failedIds: w45Failed.map(c => c.id),
    failedBackendRuleIds: w45Failed.map(c => c.backendRuleId),
  };
}

const insert = (id: string): BenchmarkFix => ({ label: `插入“${blueprintNode(id).title}”`, insert: id });
const go = (module: BlueprintModule): BenchmarkFix => ({ label: `去${BLUEPRINT_MODULE_LABELS[module]}`, module });
const FINDINGS_FIX: BenchmarkFix = { label: '整理研究发现', findings: true };
const share = (part: number, whole: number) => whole > 0 ? part / whole : 0;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const thousands = (n: number) => n.toLocaleString('zh-CN');

type Scanned = { section: ReportSection; part: ReportPart; node: BlueprintNode | null; lines: string[] };

export function benchmarkReport(content: EditorContent): BenchmarkResult {
  const sections: Scanned[] = content.report.map(section => ({
    section, part: reportPart(section.title), node: matchBlueprintNode(section.title),
    lines: [...writtenLines(section.body), ...(section.blocks ?? []).filter(b => ['paragraph', 'callout', 'citation'].includes(b.kind)).flatMap(b => writtenLines(b.text))],
  }));
  const has = (id: string) => sections.some(s => s.node?.id === id);
  const nodeLines = (id: string) => sections.filter(s => s.node?.id === id).flatMap(s => s.lines);
  const fixIfMissing = (...ids: string[]) => ids.filter(id => !has(id)).map(insert);
  const body = sections.filter(s => s.part === 'body');
  const bodyLines = body.flatMap(s => s.lines);
  const prose = bodyLines.filter(l => !isCaption(l) && !isHeading(l));
  const proseText = prose.join('\n');
  // A heading names its method only once the section has content; skeleton headings earn nothing.
  const methodText = [...body.filter(s => s.lines.length || s.section.blocks?.length).map(s => s.section.title), ...bodyLines].join('\n');
  const blocks = body.flatMap(s => s.section.blocks ?? []);
  const evidenceBlocks = blocks.filter(b => b.kind === 'chart' || b.kind === 'table');
  const usedIds = new Set(evidenceBlocks.map(b => b.evidenceId));
  const usedResults = (content.quality?.results ?? []).filter(r => usedIds.has(r.id));
  const latex = content.latex?.body ?? '';
  const count = (re: RegExp, text: string) => (text.match(re) ?? []).length;
  const captions = (head: '图' | '表') => bodyLines.filter(l => isCaption(l) && l.startsWith(head));
  const figures = Math.max(blocks.filter(b => b.kind === 'chart').length + captions('图').length, count(/\\begin\{figure\*?\}/g, latex));
  const tables = Math.max(blocks.filter(b => b.kind === 'table').length + captions('表').length, count(/\\begin\{table\*?\}/g, latex));
  const formulas = Math.max(blocks.filter(b => b.kind === 'formula').length,
    count(/\\\[/g, latex) + count(/\\begin\{(?:equation|align|gather|multline)\*?\}/g, latex) + Math.floor(count(/\$\$/g, latex) / 2));
  const paragraphs = prose.filter(l => l.length >= 20);
  // A reference counts only when it reaches an exhibit: an inserted reference to a chart or table block,
  // or a typed number that a numbered block, a typed caption or a float of the LaTeX body carries.
  const labels = reportLabels(content.report);
  const numbers = new Set([...labels.values()].filter(l => l.kind !== 'equation').map(l => exhibitNumber(l.reference)));
  for (const line of bodyLines) { const caption = CAPTION.exec(line); if (caption && isCaption(line)) numbers.add(exhibitNumber(caption[0])); }
  for (const number of latexExhibitNumbers(latex)) numbers.add(number);
  const exhibitReferences = (text: string) => [...text.matchAll(FIGURE_REFERENCE)].filter(m => numbers.has(exhibitNumber(m[1]))).length
    + [...text.matchAll(FIGURE_TOKEN)].filter(m => labels.get(m[2])?.kind === (m[1] === '图' ? 'figure' : 'table')).length;
  const referencedExhibits = (text: string): Set<string> => {
    const cited = new Set<string>();
    for (const m of text.matchAll(FIGURE_REFERENCE)) {
      const key = exhibitNumber(m[1]);
      if (numbers.has(key)) cited.add(key);
    }
    for (const m of text.matchAll(FIGURE_TOKEN)) {
      const lbl = labels.get(m[2]);
      if (lbl?.kind === (m[1] === '图' ? 'figure' : 'table')) {
        cited.add(exhibitNumber(lbl.reference));
      }
    }
    return cited;
  };

  const checks: BenchmarkCheck[] = [];
  const add = (id: string, dimension: BenchmarkDimension, label: string, score: number | null, detail: string, fixes: BenchmarkFix[] = []) => {
    const value = score === null ? 0 : clamp(score);
    const status: BenchmarkStatus = score === null ? 'na' : value >= 0.999 ? 'pass' : value > 0 ? 'partial' : 'fail';
    checks.push({ id, dimension, label, status, score: value, detail, fixes: status === 'pass' || status === 'na' ? [] : fixes });
  };

  // 结构完整
  const abstract = sections.find(s => s.part === 'abstract');
  const keywordLine = abstract?.lines.find(l => /^关键词[:：]/.test(l));
  const abstractBodyLines = abstract ? abstract.lines.filter(l => l !== keywordLine) : [];
  const abstractChars = abstractBodyLines.join('').length;
  const abstractLayoutChars = abstractBodyLines.map(l => l.replace(/\*\*([^*\r\n]{1,60}?)\*\*/gu, '$1')).join('').length;
  const [abstractMin, abstractMax] = BENCHMARK_TARGETS.abstract;
  const inAbstractSpillZone = abstractLayoutChars > 1050 && abstractLayoutChars <= 1450;
  const abstractHasAnchor =
    /[0-9０-９]/u.test(abstractBodyLines.join(''))
    || Boolean(keywordLine && keywordLine.replace(/^关键词[:：]\s*/u, '').trim().length > 0);
  const abstractScore = !abstract
    ? null
    : abstractChars === 0
      ? 0
      : abstractChars < 260
        ? 0.25
        : inAbstractSpillZone || !abstractHasAnchor
          ? 0.65
          : 1;
  add(
    'abstract',
    'structure',
    '摘要已撰写',
    abstractScore,
    !abstract
      ? '没有摘要章节。'
      : abstractChars > 0 && abstractChars < 260
        ? `摘要仅约 ${thousands(abstractChars)} 字，尚属简略草稿（建议至少 260 字以上，竞赛参考 ${abstractMin}–${abstractMax} 字）。`
        : inAbstractSpillZone
          ? `摘要排版净字数约 ${thousands(abstractLayoutChars)} 字，落入 1,051–1,450 字跨页悬空区间，建议调整至 880–1,040 字单页或 1,500–1,850 字双页。`
          : !abstractHasAnchor && abstractChars > 0
            ? `摘要约 ${thousands(abstractChars)} 字，但缺少关键数值或关键词锚点；建议补充核心量化结果与关键词。`
            : `摘要约 ${thousands(abstractChars)} 字；${abstractMin}–${abstractMax} 字仅作写作参考，按适用要求和内容调整。`,
    fixIfMissing('abstract'),
  );
  add('abstractPageLock', 'structure', '摘要版面不落入跨页悬空区间', inAbstractSpillZone ? 0 : null,
    inAbstractSpillZone
      ? `摘要排版净字数约 ${thousands(abstractLayoutChars)} 字，落入 1,051–1,450 字单页溢出悬空死区（小四号宋体 1.25 倍行距下第 2 页仅悬空数行）；请精简至 900–1,020 字锁死单页，或扩充至 1,500–1,850 字排满整双页。`
      : !abstract || !abstractLayoutChars ? '摘要尚未撰写。' : `摘要排版净字数约 ${thousands(abstractLayoutChars)} 字，未落入 1,051–1,450 字跨页悬空区间。`);
  const keywords = keywordLine ? keywordLine.replace(/^关键词[:：]\s*/, '').split(/[、，,；;\s]+/).filter(Boolean) : [];
  const [kwMin, kwMax] = BENCHMARK_TARGETS.keywords;
  add('keywords', 'structure', '关键词', keywordLine ? (keywords.length ? 1 : 0) : null,
    keywordLine ? `关键词 ${keywords.length} 个，建议 ${kwMin}–${kwMax} 个。` : '摘要末尾缺少以“关键词：”开头的一行。', fixIfMissing('abstract'));
  const bodyChars = prose.join('').length;
  add('chapters', 'structure', '章节组织参考', null, `正文 ${body.length} 个章节或小节；章节结构由研究问题和用户选择决定。`);
  add('length', 'structure', '正文篇幅', null, `正文论述约 ${thousands(bodyChars)} 字；字数不计入证据完整度。`);
  // Chapter headings may stand alone; every other section needs written text or an evidence block.
  // Chapter headings may stand alone, and a references section is written by its structured entries.
  const writable = sections.filter(s => !(s.part === 'body' && reportHeadingLevel(s.section.title) === 1) && !(s.part === 'references' && (content.references?.length ?? 0) > 0));
  const hinted = new Set(content.report.filter(s => HINT.test(s.body) || (s.blocks ?? []).some(b => HINT.test(b.text))).map(s => s.id));
  const unwritten = writable.filter(s => hinted.has(s.section.id) || (!s.lines.length && !(s.section.blocks ?? []).some(b => b.kind !== 'paragraph'))).map(s => s.section);
  add('unwritten', 'structure', '各节均已撰写', unwritten.length ? Math.max(0, 1 - unwritten.length / Math.max(1, writable.length)) * 0.9 : 1,
    unwritten.length ? `${unwritten.length} 节尚未撰写${hinted.size ? `（其中 ${hinted.size} 节仍是写作提示）` : ''}，首个是“${unwritten[0].title || '未命名章节'}”。` : '各节都已有正文。');
  // Structured references are the list when present; older drafts list their references as lines of the section.
  const rawStructured = content.references ?? [];
  const structured = rawStructured.map(r => {
    const rawAuthors = (r as { authors?: unknown })?.authors;
    if (Array.isArray(rawAuthors)) return r;
    const normalizedAuthors =
      typeof rawAuthors === 'string'
        ? rawAuthors.split(/[,，;；、]/u).map(s => s.trim()).filter(Boolean)
        : [];
    return { ...r, authors: normalizedAuthors };
  });
  const referenceEntries = structured.length ? structured.map(formatReference) : sections.filter(s => s.part === 'references').flatMap(s => s.lines);
  add('references', 'structure', '参考文献数量', null,
    `参考文献 ${referenceEntries.length} 条；按实际引用登记，数量不计分。`, fixIfMissing('references'));
  const appendices = sections.filter(s => s.part === 'appendix');
  /** An appendix earns credit only once it has content; an empty heading earns a little. */
  const appendixCheck = (id: string, dimension: BenchmarkDimension, label: string, pattern: RegExp, missing: string, extra: BenchmarkFix[] = [], nodes = [id]) => {
    const found = appendices.filter(s => pattern.test(s.section.title)), written = found.some(s => s.lines.length > 0);
    add(id, dimension, label, written ? 1 : found.length ? 0.3 : 0,
      written ? `已附“${found.find(s => s.lines.length)!.section.title}”。` : found.length ? `“${found[0].section.title}”已建立，但尚未填写。` : missing,
      [...fixIfMissing(...nodes), ...extra]);
  };
  appendixCheck('questionnaire', 'structure', '问卷附录', /问卷/, '附录中没有调查问卷。', [go('design')], ['appendix.questionnaire']);

  // 方案严谨
  const written = (id: string) => nodeLines(id).join('').length;
  const purposeOk = written('design.purpose') > 0 || prose.some(l => /调查目的/.test(l));
  const populationOk = written('design.population') > 0 || prose.some(l => /调查对象|目标总体|调查总体/.test(l));
  add('objectives', 'design', '调查目的与对象说明', purposeOk || populationOk || has('design.purpose') || has('design.population') ? ((purposeOk ? 1 : 0) + (populationOk ? 1 : 0)) / 2 : null,
    purposeOk && populationOk ? '调查目的与对象均已说明。' : `${purposeOk ? '' : '调查目的'}${!purposeOk && !populationOk ? '、' : ''}${populationOk ? '' : '调查对象'}尚未写明。`,
    fixIfMissing(...(purposeOk ? [] : ['design.purpose']), ...(populationOk ? [] : ['design.population'])));
  const sampling = sections.filter(s => s.node?.id === 'design.sampling');
  const samplingChars = sampling.flatMap(s => s.lines).join('').length;
  const samplingTable = sampling.some(s => (s.section.blocks ?? []).some(b => b.kind === 'table') || s.lines.some(l => isCaption(l) && l.startsWith('表')))
    || captions('表').some(l => /抽样|入样|样本分配/.test(l));
  const samplingScore = !sampling.length ? null : samplingChars === 0 ? 0 : samplingChars < 100 ? 0.35 : 1;
  add(
    'sampling',
    'design',
    '抽样设计文字记录',
    samplingScore,
    `${sampling.length ? `抽样设计约 ${thousands(samplingChars)} 字${samplingChars > 0 && samplingChars < 100 ? '（尚属简略占位，建议补足抽样框与分配方案至 100 字以上）' : ''}` : '没有抽样设计小节'}；${samplingTable ? '有' : '缺少'}抽样框或入样单位表。`,
    [...fixIfMissing('design.sampling'), go('sampling')],
  );
  const samplingFormula = sampling.some(s => (s.section.blocks ?? []).some(b => b.kind === 'formula'))
    || blocks.some(b => b.kind === 'formula' && /n_\{?0\}?|\\frac\{[^}]*[zZ]/.test(b.text)) || /n_\{?0\}?\s*=/.test(latex);
  const sampleSizeMentioned = prose.some(l => /样本量/.test(l) && /公式|计算|置信|误差/.test(l));
  add('sampleSize', 'design', '样本量说明记录', samplingFormula || sampleSizeMentioned ? 1 : null,
    samplingFormula ? '样本量公式已排版，参数与设计需另行核验。' : sampleSizeMentioned ? '文中有样本量说明；是否需公式依研究设计决定。' : '未识别到样本量说明；对公开历史数据不强加调查样本量公式。', [go('sampling')]);
  const validCount = /有效(?:问卷|样本|回收)[^。；\n]{0,30}?[0-9０-９]+/u.test(proseText);
  const validRate = /有效(?:回收)?率[^。；\n]{0,20}?[0-9０-９]+(?:\.[0-9]+)?\s*[%％]/u.test(proseText);
  add('validRate', 'design', '回收量与有效率文字记录', validCount || validRate ? ((validCount ? 1 : 0) + (validRate ? 1 : 0)) / 2 : null,
    validCount && validRate ? '有效样本量与有效回收率均已报告。' : `${validCount ? '' : '有效样本量'}${!validCount && !validRate ? '、' : ''}${validRate ? '' : '有效回收率（百分比）'}尚未报告。`,
    [...fixIfMissing('data.cleaning'), go('analysis')]);
  const pilot = /(预调查|预调研|预测试)[^。\n]{0,60}?[0-9０-９]+/u.test(proseText) ? 1 : /预调查|预调研|预测试/.test(proseText) ? 0.5 : 0;
  add('pilot', 'design', '预调查文字记录', pilot || has('data.pilot') ? pilot : null, pilot === 1 ? '预调查及其样本量已说明。' : pilot ? '提到了预调查，但没有样本量或检验结果。' : '没有预调查的说明。', fixIfMissing('data.pilot'));
  const qcChars = written('design.qc');
  const qcScore = !has('design.qc') ? null : qcChars === 0 ? 0 : qcChars < 100 ? 0.35 : 1;
  add(
    'qualityControl',
    'design',
    '质量控制文字记录',
    qcScore,
    qcChars >= 100
      ? '已有质量控制文字；执行过程与处理日志需核对。'
      : qcChars > 0
        ? `质量控制仅约 ${thousands(qcChars)} 字，内容过于简略（建议补足事前、事中、事后核查要点至 100 字以上）。`
        : '质量控制小节尚未撰写。',
    fixIfMissing('design.qc'),
  );

  // 数据质量
  const CLEANING = [/注意力|甄别题|陷阱题|测谎/, /作答时长|答题时长|用时过短|作答时间/, /逻辑矛盾|前后矛盾|逻辑检验|逻辑校验/, /规律作答|直线作答|连续相同|同一选项/, /缺失值|缺失处理/];
  const rules = CLEANING.filter(re => re.test(proseText)).length;
  add('cleaning', 'data', '处理规则文字概览', null, `文字涉及 ${rules} 类处理规则；规则种类不计分，执行与否以实际处理记录核验。`, [...fixIfMissing('data.cleaning'), go('analysis')]);
  const alphaResults = usedResults.filter(r => r.method === 'alpha');
  const reliable = alphaResults.filter(r => r.receipt?.calculation?.scale && r.metrics.some(m => /α/.test(m.label) && m.value !== null));
  add('reliability', 'data', '信度计算记录', alphaResults.length ? share(reliable.length, alphaResults.length) : null,
    `${reliable.length} / ${alphaResults.length} 个已使用信度结果保留题项与计分设置；文字出现“信度”不作为已计算证明。`, [go('analysis')]);
  add('validity', 'data', '效度证据', null, '效度须结合测量设计与实际检验审阅；标题或 KMO、Bartlett 等方法名不作为执行证明。');
  const linked = evidenceBlocks.filter(b => usedResults.some(r => r.id === b.evidenceId));
  add('traceable', 'data', '图表结果引用', evidenceBlocks.length ? share(linked.length,evidenceBlocks.length) : null,
    `${linked.length} / ${evidenceBlocks.length} 个结构化图表块引用已登记结果；手写图表需另行核验来源。`, [go('analysis')]);
  const RECEIPT_CAPABLE_METHODS = new Set(['frequency', 'numeric', 'groups', 'crosstab', 'pearson', 'spearman', 'alpha']);
  const receiptEligible = usedResults.filter(r => RECEIPT_CAPABLE_METHODS.has(r.method));
  const receipts = receiptEligible.filter(r => r.receipt?.calculation);
  add('denominators', 'data', '分母与计算参数', receiptEligible.length ? share(receipts.length, receiptEligible.length) : null,
    `${receipts.length} / ${receiptEligible.length} 个已使用基础统计结果保留变量、缺失设置、筛选、应答范围与有效计算口径。`, [go('analysis')]);

  // A method's name is descriptive metadata. Only registered structured results can show execution.
  const mentioned = METHODS.filter(([,re]) => re.test(methodText)).map(([name]) => name);
  const inferential = usedResults.filter(r => ['groups','crosstab','pearson','spearman'].includes(r.method));
  // A legitimate degenerate sample can have no defined test. Preserve and review that
  // receipt instead of incentivising fabricated p-values just to satisfy the checker.
  const withInference = inferential.filter(r => r.receipt && (r.receipt.inference || r.receipt.interpretation && r.warnings.length));
  add('tests', 'analysis', '推断结果与适用范围', inferential.length ? share(withInference.length,inferential.length) : null,
    `${withInference.length} / ${inferential.length} 个已使用推断结果保留检验回执或未定义时的样本、解释与提醒。`, [go('analysis')]);
  add('models', 'analysis', '方法文字提及', null, mentioned.length ? `文字提及${mentioned.join('、')}；方法名不证明运行，也不产生质量加分。` : '未识别到方法名；按研究需要选择方法，无须补齐模型种类。');
  add('formulas', 'analysis', '公式排版记录', null, `已排版 ${formulas} 个独立公式；是否需要公式由方法和读者需要决定。`);
  const diagnosed = inferential.filter(r => r.receipt?.interpretation && (r.receipt.inference ? r.receipt.inference.notes.length > 0 : r.warnings.length > 0));
  add('diagnostics', 'analysis', '计算前提与限制记录', inferential.length ? share(diagnosed.length,inferential.length) : null,
    `${diagnosed.length} / ${inferential.length} 个已使用推断结果保留计算提醒与适用限制；记录存在不代表前提已满足。`);
  const numeric = paragraphs.filter(l => /[0-9０-９]/.test(l)).length;
  add('numeric', 'analysis', '数据陈述概览', null, `${Math.round(share(numeric,paragraphs.length)*100)}% 的段落含数字；数字密度不计分。`);
  add('methods', 'analysis', '方法可复算记录', receiptEligible.length ? share(receipts.length, receiptEligible.length) : null,
    `${receipts.length} / ${receiptEligible.length} 个已使用基础统计结果保留计算配置；方法数量不计分。`, [go('analysis')]);

  // 图表规范
  add('figureCount', 'figures', '图的数量', null, `正文识别到 ${figures} 幅图；数量不计分，按证据表达需要使用。`);
  add('tableCount', 'figures', '表的数量', null, `正文识别到 ${tables} 张表；数量不计分，避免重复同一证据。`);
  const titled = evidenceBlocks.filter(b => b.text.trim()).length;
  add('captions', 'figures', '图表有标题', evidenceBlocks.length ? share(titled, evidenceBlocks.length) : null, `${titled} / ${evidenceBlocks.length} 个图表块填写了标题。`);
  const totalExhibitCount = figures + tables;
  const references = exhibitReferences(proseText);
  const referencedExhibitCount = referencedExhibits(proseText).size;
  add(
    'figureReferences',
    'figures',
    '正文引用图表',
    totalExhibitCount ? Math.min(1, referencedExhibitCount / totalExhibitCount) : null,
    `正文引用图表 ${references} 次，图表共 ${totalExhibitCount} 个（已覆盖 ${Math.min(referencedExhibitCount, totalExhibitCount)}/${totalExhibitCount} 个）；每个图表都应在正文中被引用并解读。`,
  );
  const lengths = paragraphs.map(l => l.length).sort((a, b) => a - b);
  const median = lengths.length ? (lengths[(lengths.length - 1) >> 1] + lengths[lengths.length >> 1]) / 2 : 0;
  const [low, high] = BENCHMARK_TARGETS.paragraphMedian;
  add('paragraphs', 'figures', '段落长度参考', null,
    `段落长度中位数 ${Math.round(median)} 字，建议 ${low}–${high} 字。`);

  // 结论可执行
  const findings = content.quality?.findings ?? [];
  const confirmed = findings.filter(f => content.quality && !findingNeedsReview(f,content.quality));
  add('findings', 'actions', '已确认的研究发现', findings.length ? share(confirmed.length,findings.length) : usedResults.length ? 0 : null, `${confirmed.length} / ${findings.length} 条发现已确认；不要求固定条数。`, [FINDINGS_FIX]);
  const actionable = confirmed.filter(f => f.action.trim()).length;
  add('findingActions', 'actions', '发现写明行动意义', confirmed.length ? share(actionable,confirmed.length) : null, `${actionable} / ${confirmed.length} 条已确认发现写明行动意义。`, [FINDINGS_FIX]);
  const recommendation = sections.filter(s => ['conclusion.suggestions', 'plan.measures', 'plan'].includes(s.node?.id ?? '') || /建议|措施|策略|对策/.test(stripHeadingNumber(s.section.title)))
    .flatMap(s => s.lines).join('\n');
  const actor = /负责|牵头|执行主体|主办方|运营方|部门|学校|高校|政府|企业|平台|社区|协会|委员会|团队/.test(recommendation);
  const metric = /评估|考核|监测|指标|目标值|KPI|复盘|跟踪/.test(recommendation);
  add('executable', 'actions', '建议有执行主体与评估指标', ((actor ? 1 : 0) + (metric ? 1 : 0)) / 2,
    !recommendation ? '还没有写出对策建议。' : `${actor ? '写明' : '缺少'}执行主体，${metric ? '写明' : '缺少'}评估指标。`, fixIfMissing('conclusion.suggestions'));
  const limits = /局限|不足之处|研究不足|适用边界|外推|未来研究|研究展望/.test(proseText);
  add('limitations', 'actions', '说明研究局限', limits ? 1 : 0, limits ? '说明了研究局限或适用边界。' : '没有说明样本、测量或方法上的局限。', fixIfMissing('conclusion.limits'));
  // Read sentence by sentence: "避免统一补贴造成错配" beside a correlation in the next sentence is no causal reading of
  // it, and "不能说明…导致…" is the caution itself. A correlation and a causal verb in one sentence is.
  const causalSentence = (sentence: string) => /相关|关联/.test(sentence)
    && /(?:导致|造成|决定了|引起了|使得|取决于)/.test(sentence.replace(/(?:不|未|并非|而非|不能|无法)[^。；，,]{0,6}(?:导致|造成|决定了|引起了|使得|取决于)/gu, ''));
  const causal = paragraphs.filter(l => l.split(/(?<=[。；！？!?])/u).some(causalSentence));
  add('causal', 'actions', '相关不写成因果', prose.length ? (causal.length === 0 ? 1 : causal.length === 1 ? 0.5 : 0) : null,
    causal.length ? `${causal.length} 段在相关性结果旁使用了因果措辞，如“${causal[0].slice(0, 24)}…”。` : '没有发现把相关写成因果的措辞。');
  // Misreadings a reviewer catches in survey reports. They only take away: writing about a method correctly earns nothing,
  // as naming a method earns nothing, so a report cannot gain points by mentioning more methods.
  const misuse = (id: string, label: string, topic: RegExp, wrong: (line: string) => boolean, advice: string, dimension: BenchmarkDimension = 'analysis') => {
    // The abstract is read first and quoted most, so its wording is checked with the body's.
    const about = [...paragraphs, ...(abstract?.lines ?? [])].filter(l => topic.test(l)), bad = about.filter(wrong);
    add(id, dimension, label, bad.length ? 0 : null,
      bad.length ? `${bad.length} 段有此问题，如“${bad[0].slice(0, 28)}…”。${advice}` : about.length ? '相关表述未见此问题。' : '正文未涉及。');
  };
  misuse('oddsRatio', 'OR 不写成概率倍数', /\bOR\b|优势比|发生比|比值比/u,
    l => /(概率|可能性|几率)[^。；]{0,12}(是|为|提高|增加|高出|达到)[^。；]{0,8}[0-9０-９.]+\s*倍/u.test(l),
    'OR 是优势（odds）之比，不等于概率的倍数；写成“优势是…的 x 倍”，或另算边际效应说明概率变化。');
  misuse('rankMedian', '秩检验不写成中位数检验', /秩和|秩检验|Mann|Whitney|Kruskal|Wilcoxon/iu,
    l => /中位数[^。；]{0,8}(相等|相同|无差异|没有差异|存在差异|有差异)/u.test(l),
    '秩检验比较的是分布或相对位置，只有在各组分布形状相同时才能读作中位数之差。');
  misuse('nullResult', '不显著不写成没有差异', /不显著|未达到显著|p\s*[>＞]\s*0?\.05/iu,
    l => /(不显著|未达到显著|p\s*[>＞]\s*0?\.05)[^。]{0,16}(说明|表明|证明|可见)[^。]{0,10}(没有|不存在|无)(差异|影响|关系|关联)/iu.test(l),
    '不显著只说明这批样本不足以排除没有差异，结合置信区间说明能排除多大的差异。');
  misuse('clusterCircular', '聚类效果不用聚类变量自证', /聚类|类别间|各类群|画像/u,
    l => /(聚类|分类|分群)[^。]{0,24}(合理|有效|效果良好|区分度)/u.test(l) && /(显著差异|差异显著|方差分析|ANOVA|F\s*检验)/iu.test(l),
    '用参与聚类的变量做组间检验，差异是聚类构造出来的；请用稳定性（重抽样、多个 k）或未参与聚类的变量来验证。');
  misuse('dynamicClaim', '横截面数据不声称动态演化', /演化|演进|动态演变|状态转移|系统动力学/u,
    l => !/纵向|追踪|面板数据|多期|时间序列|重复测量|情境推演|路径假设|假设/u.test(proseText) && /演化|演进|动态演变|状态转移/u.test(l),
    '一次横截面调查观察不到演化；写成“路径假设”或“情境推演”，或补充纵向数据。');
  // The disclaimer the advice asks for ("模拟数据不能当作稳健性检验") names robustness too; a negated claim is not one.
  misuse('simulationRobust', '模拟结果不当作稳健性检验', /稳健性|鲁棒性/u,
    l => /模拟|仿真|合成数据/u.test(l) && /(通过|稳健|可靠)/u.test(l)
      && !/(?:不能|不可|不应|不得|不宜|并非|不|未)(?:被)?(?:当作|当成|作为|视为|构成|等同于?|充当|用作|用于)[^。；]{0,16}(?:稳健|鲁棒|可靠)/u.test(l),
    '模拟或合成数据得到的结果只说明模型在假设下的表现，不能当作真实数据的稳健性检验。');
  const onlineRecruiting = /问卷星|网络发放|线上发放|线上链接|朋友圈|社交媒体|社群转发|便利抽样|滚雪球|自愿作答|自愿参与/u;
  // "不借用随机抽样名称" is the disclaimer the advice asks for: a sampling name under a negation is not a claim.
  const samplingNames = /随机抽样|分层抽样|整群抽样|多阶段抽样|系统抽样/u;
  // The negation covers a whole list: "不借用随机抽样、分层抽样、整群抽样等名称".
  const negatedSampling = /(?:未|不|没有|并未|并非|而非|不能|不再|无)(?:使用|借用|采用|称为|称作|属于|是|写成|冠以)?[^。；，,]{0,4}(?:随机抽样|分层抽样|整群抽样|多阶段抽样|系统抽样)(?:\s*[、和与及或]\s*(?:随机抽样|分层抽样|整群抽样|多阶段抽样|系统抽样))*/gu;
  misuse('samplingWording', '抽样名称与实际招募一致', samplingNames,
    l => samplingNames.test(l.replace(negatedSampling, '')) && !samplingTable && onlineRecruiting.test(sampling.flatMap(s => s.lines).join('\n') + '\n' + l),
    '线上公开链接、自愿作答和转发招募属于便利或配额方式，不能借用随机抽样的名称；确有抽样框时附上各阶段抽样框表。', 'design');

  const semTopic = /结构方程|\bSEM\b|\bCFA\b|验证性因子|标准化(?:路径系数|因子载荷|载荷|回归系数|系数)|\bStd\.?\s*(?:β|beta|loading|estimate)\b|\bRMSEA\b|\bCFI\b|\bTLI\b|\bNNFI\b|误差方差/iu;
  const hasHeywood = (l: string) =>
    !/(?:未出现|不存在|均不|没有|严禁|防止)[^。；，,]{0,12}(?:大于\s*1|超过\s*1|越界|Heywood|负方差)/iu.test(l)
    && (
      /(?:标准化(?:路径系数|因子载荷|载荷|回归系数|系数)|\bStd\.?\s*(?:β|beta|loading|estimate)\b)[^。；\n]{0,20}?(?:=|≈|为|达|达到)\s*[+-−]?\s*(?:1\.(?:0*[1-9]\d*)|[2-9](?:\.\d+)?|\d{2,}(?:\.\d+)?)(?![0-9.%％])/iu.test(l)
      || /误差方差[^。；\n]{0,12}(?:<\s*0|(?:=|为)\s*[-−]\s*0?\.\d+|为负)/u.test(l)
    );
  const hasSemFitSpin = (l: string) =>
    (/\bRMSEA\s*(?:=|≈|为|达|达到)\s*(?:0\.(?:08[1-9]|09\d|[1-9]\d*)|[1-9](?:\.\d+)?)/iu.test(l)
      || /\b(?:CFI|TLI|NNFI)\s*(?:=|≈|为|达|达到)\s*0\.[0-8]\d*/iu.test(l))
    && /(?:拟合|适配)(?:度|优度|指标|效果|结果)?(?:均|整体|较为|十分|非常)?(?:良好|优秀|理想|达标|满意)/u.test(
      l.replace(/(?:未|不|未能|尚未|难称|并非|没有)[^。；，,]{0,8}(?:拟合|适配)?[^。；，,]{0,6}(?:良好|优秀|理想|达标|满意)/gu, ''),
    );
  misuse('heywoodAndSemFit', '结构方程无越界载荷与拟合失真', semTopic,
    l => hasHeywood(l) || hasSemFitSpin(l),
    '标准化载荷或路径系数绝对值大于 1（或误差方差为负）属 Heywood 病态解，须排查共线性与模型识别；RMSEA > 0.08 或 CFI/TLI < 0.90 时应如实报告拟合欠佳并修正模型，不得写成拟合良好。');

  const separationTopic = /[Ll]ogit|[Ll]ogistic|[Pp]robit|优势比|发生比|比值比|\bOR\b|完全分离|准完全分离/u;
  const separationRemedy = /Firth|惩罚似然|惩罚\s*[Ll]ogit|正则化|岭惩罚|\bL2\b|合并(?:稀疏|极端|小样本|过少)?(?:类别|组别|水平|频数)|精确\s*[Ll]ogistic/iu;
  const hasExplodedSeparation = (l: string) =>
    !separationRemedy.test(l)
    && !separationRemedy.test(proseText)
    && !/(?:避免|防止|未出现|不存在|排查)[^。；，,]{0,12}(?:完全分离|标准误膨胀)/u.test(l)
    && (
      /(?:标准误|\bS\.?E\.?\b)\s*(?:=|≈|为|高达|达到)\s*(?:15\.\d*[1-9]\d*|(?:1[6-9]|[2-9]\d|\d{3,})(?:\.\d+)?)(?![0-9%％])/iu.test(l)
      || /(?:\bOR\b|优势比|发生比|比值比)\s*(?:=|≈|为|高达|达到)\s*(?:500\.\d*[1-9]\d*|(?:50[1-9]|5[1-9]\d|[6-9]\d\d|\d{4,})(?:\.\d+)?)(?![0-9%％])/iu.test(l)
    );
  misuse('completeSeparation', '分类回归无未处理的完全分离膨胀', separationTopic,
    hasExplodedSeparation,
    'Logit/Probit 出现 SE > 15 或 OR > 500 通常是稀疏交叉格导致的完全或准完全分离；请合并稀疏类别，或改用 Firth 惩罚似然估计并如实说明。');

  const likertTopic = /李克特|Likert|量表题|态度题|满意度题|定序(?:变量|题项|量表|数据)|有序(?:变量|量表|分类|题项)/iu;
  const hasLikertMeanImpute = (l: string) =>
    !/(?:不|未|严禁|禁止|避免|不宜|不可|不得|拒绝)[^。；，,]{0,14}(?:均值|平均数|平均值)[^。；，,]{0,10}(?:填补|插补|替代|填充)/u.test(l)
    && /(?:邻近点?均值|算术均值|序列均值|均值|平均数|平均值)(?:法)?[^。；\n]{0,12}(?:填补|插补|替补|填充|替代|补齐)|(?:填补|插补|填充|补齐)[^。；\n]{0,12}缺失[^。；\n]{0,12}(?:邻近点?均值|算术均值|序列均值|均值|平均数|平均值)|缺失值?[^。；\n]{0,14}(?:采用|使用|以|用)(?:邻近点?均值|算术均值|序列均值|均值|平均数|平均值)(?:法)?(?:填补|插补|替代|填充)/u.test(l);
  misuse('likertMeanImpute', '定序量表缺失值不用均值硬插补', likertTopic,
    hasLikertMeanImpute,
    '有序李克特量表属定序测量，算术均值或邻近点均值插补会产生非整数伪刻度并扭曲方差；请改用多重插补、中位数/众数稳健对比或保留有效观测并报告敏感性。', 'data');

  const extrapolationTopic = /推算|外推|市场规模|市场份额|总体规模|旅游旅游|研究研究|调查调查|分析分析|消费消费|满意满意|建议建议|受访者受访者|携手共进|携手同行|携手并进|共创美好|共创辉煌|贡献青春力量|贡献绵薄力量|宏伟蓝图|壮丽蓝图|时代强音|绚丽篇章|崭新篇章|崭新华章/u;
  const hasNaiveExtrapolation = (l: string) =>
    !/(?:不|未|不可|不能|不得|不宜|切勿|严禁|难以)[^。；，,]{0,10}(?:直接)?(?:外推|推算|代表总体|折算)/u.test(l)
    && !/事后分层|Raking|加权校准|抽样权重|设计权重|\bPPS\b/iu.test(l)
    && /(?:便利抽样|便利样本|线上样本|未加权样本)[^。；\n]{0,36}(?:据此(?:直接)?推算|直接外推(?:至|到|为)?(?:全市|全省|全国|行业|总体)|即(?:全市|全省|全国|行业|总体)(?:市场份额|市场规模|总体规模)(?:为|达|约)|乘以(?:全市|全省|全国|总体|常住)人口)|样本(?:人口)?占比[^。；\n]{0,20}(?:直接外推|直接作为|等同于)(?:全市|全省|全国|行业|总体)(?:市场份额|市场规模|总体占比)/u.test(l);
  const hasDuplicateWordTypo = (l: string) =>
    /(?:旅游旅游|研究研究(?![生院所])|调查调查(?![员卷表对象])|分析分析(?![师法器])|消费消费(?![者品券])|满意满意(?![度])|建议建议(?![书])|受访者受访者)/u.test(l);
  const hasHollowSlogan = (l: string) =>
    /(?:让我们携手(?:共进|同行|并进)|共创(?:美好|辉煌)(?:未来|明天)|贡献(?:青春|自己的一份|绵薄)力量|绘就[^。！？\n]{0,12}(?:宏伟|壮丽)蓝图|奏响[^。！？\n]{0,12}时代强音|谱写[^。！？\n]{0,12}(?:绚丽|崭新)(?:篇章|华章))[。！？!]?\s*$/u.test(l.trim());
  misuse('sampleExtrapolation', '行文无越界外推、重字笔误与口号尾句', extrapolationTopic,
    l => hasNaiveExtrapolation(l) || hasDuplicateWordTypo(l) || hasHollowSlogan(l),
    '未加权便利样本占比不能直接外推为总体市场份额；同时请清理双字连打笔误与空洞口号式结尾，以量化结论和适用边界收束。', 'actions');

  const rawTokenRe = /(?:聚类类别_\d+|\bCluster_\d+\b|\bVOSviewer\b|\bVAR\d{4,}\b|\bSPSSAU\b)/iu;
  const rawTokenNegatedRe = /(?:严禁|禁止|不得|不保留|避免|清除|剔除|替换为|改写为)[^。；\n]{0,20}(?:聚类类别_\d+|\bCluster_\d+\b|\bVOSviewer\b|\bVAR\d{4,}\b|\bSPSSAU\b)/iu;
  const rawTokenCandidates = [...bodyLines, ...(abstract?.lines ?? []), ...evidenceBlocks.map(b => b.text)];
  const rawTokenHits = rawTokenCandidates.filter(l => rawTokenRe.test(l) && !rawTokenNegatedRe.test(l));
  add('rawSoftwareToken', 'figures', '正文与图注无软件原始字段或水印', rawTokenHits.length ? 0 : null,
    rawTokenHits.length
      ? `${rawTokenHits.length} 处残留未汉化的软件原始字段或工具水印，如“${rawTokenHits[0].slice(0, 28)}…”。请将 Cluster_1、聚类类别_1、VAR00001 等改写为具象中文学术名称，并去除 VOSviewer 等工具水印。`
      : '未发现未汉化软件字段或工具水印残留。');

  // Grand-Finals specialty method red-team checks (M14 fsQCA, M15 PSM, M09 KANO, M10 Conjoint):
  // Always registered in 1:1 bijection with ADVISORS[].checks; penalizes methodological misuse (score = 0)
  // while never inflating score for merely naming or correctly applying a specialty method (null -> na).
  const specialtyPitfallAudit = auditGrandFinalsMethodPitfalls(content);
  for (const sc of specialtyPitfallAudit.checks) {
    add(sc.id, sc.dimension, sc.label, sc.violated ? 0 : null, sc.detail);
  }

  // Wave 36 narrative coherence & Mother-Insight threading checks (orphanNlpOrWordcloud, roboticChapterBridge, segmentActionDisconnect):
  // Registered in 1:1 bijection with ADVISORS[].checks (61/61); penalizes narrative islands/mechanical bridges/segment-action splits.
  const narrativeCoherenceAudit = auditNarrativeCoherence(content);
  for (const nc of narrativeCoherenceAudit.checks) {
    add(nc.id, nc.dimension, nc.label, nc.violated ? 0 : null, nc.detail);
  }

  // Wave 37 econometric mechanism & 65-page dual-volume checks (moderationUncenteredVif, didMissingParallelTrend, rawAppendixInMainBody):
  // Registered in 1:1 bijection with ADVISORS[].checks; penalizes uncentered/high-VIF moderation, parallel-trendless DID, and raw appendix stuffing.
  const econometricVolumeAudit = auditEconometricAndVolumePitfalls(content);
  for (const ev of econometricVolumeAudit.checks) {
    add(ev.id, ev.dimension, ev.label, ev.violated ? 0 : null, ev.detail);
  }

  // Wave 38 ordinal parallel-lines, latent profile (LPA/LCA) Entropy/spurious-class, and IPA ceiling checks:
  // Registered in 1:1 bijection with ADVISORS[].checks; penalizes unverified/violated ordinal parallel lines, fuzzy/tiny LPA classes, and uncalibrated ceiling IPA.
  const ordinalLpaIpaAudit = auditOrdinalLpaIpaPitfalls(content);
  for (const oli of ordinalLpaIpaAudit.checks) {
    add(oli.id, oli.dimension, oli.label, oli.violated ? 0 : null, oli.detail);
  }

  // Wave 39 psychometric AVE/Fornell-Larcker/HTMT, spatial Moran's I, and unrealistic zero-cost ROI checks:
  // Registered in 1:1 bijection with ADVISORS[].checks; penalizes missing/failed CFA/SEM validity, unverified spatial claims, and magic-bullet ROI claims.
  const psychometricSpatialAudit = auditPsychometricSpatialAndRoiPitfalls(content);
  for (const ps of psychometricSpatialAudit.checks) {
    add(ps.id, ps.dimension, ps.label, ps.violated ? 0 : null, ps.detail);
  }

  // Wave 40 Oster/Winsorize robustness verification, subgroup heterogeneity no-cherry-picking, and roadshow slide/600s pacing checks:
  // Registered in strict 1:1 bijection with ADVISORS[].checks; penalizes unverified robustness boasts, single-subgroup cherry-picking, and overstuffed/unanchored slides.
  const robustnessRehearsalAudit = auditRobustnessAndRehearsalPitfalls(content);
  for (const rr of robustnessRehearsalAudit.checks) {
    add(rr.id, rr.dimension, rr.label, rr.violated ? 0 : null, rr.detail);
  }

  // Wave 41 post-stratification Raking / demographic skew extrapolation, propensity/AIPW overlap & balance, and 12-dim blind & intelligent-tool compliance checks:
  // Registered in strict 1:1 bijection with ADVISORS[].checks; penalizes unweighted skewed macro extrapolation, violated common support / SMD > 0.10 spin, and blind leaks / synthetic data substitution.
  const rakingAipwComplianceAudit = auditRakingAipwAndCompliancePitfalls(content);
  for (const rac of rakingAipwComplianceAudit.checks) {
    add(rac.id, rac.dimension, rac.label, rac.violated ? 0 : null, rac.detail);
  }

  // Wave 42 Benjamini-Hochberg FDR multiplicity control, qualitative-quantitative 1:1 triangulation mapping, and pilot vs formal sample isolation checks:
  // Registered in strict 1:1 bijection with ADVISORS[].checks; penalizes unadjusted >= 6 parallel tests, decoupled qualitative sections, and pilot/formal sample pooling.
  const fdrTriangulationPilotAudit = auditFdrTriangulationAndPilotPitfalls(content);
  for (const ftp of fdrTriangulationPilotAudit.checks) {
    add(ftp.id, ftp.dimension, ftp.label, ftp.violated ? 0 : null, ftp.detail);
  }

  // Wave 43 Sharp RDD continuity & multi-bandwidth verification, cross-chapter/cross-carrier number consistency, and Entropy Balancing / weighting concentration & Kish n_eff checks:
  // Registered in strict 1:1 bijection with ADVISORS[].checks; penalizes unverified/high-order polynomial RDD, cross-chapter sample/metric contradictions, and hidden extreme weights.
  const rddConsistencyEbalAudit = auditRddConsistencyAndEbalPitfalls(content);
  for (const rce of rddConsistencyEbalAudit.checks) {
    add(rce.id, rce.dimension, rce.label, rce.violated ? 0 : null, rce.detail);
  }

  // Wave 44 VanderWeele four-way mediation-interaction decomposition & no >100%/suppressor misclaim, Synthetic Control (SCM) convex hull / pre-fit / placebo rank verification, and 65-page chapter budget & no >=3 consecutive bare tables checks:
  // Registered in strict 1:1 bijection with ADVISORS[].checks; penalizes ignored X*M mediation interaction / >100% mediation spin, negative-weight/poor-fit/unverified SCM, and front-heavy intro or bare-table stacking.
  const fourwayScmBudgetAudit = auditFourwayScmAndBudgetPitfalls(content);
  for (const fsb of fourwayScmBudgetAudit.checks) {
    add(fsb.id, fsb.dimension, fsb.label, fsb.violated ? 0 : null, fsb.detail);
  }

  // Wave 45 Honest Uplift sample splitting & positive Qini AUUC targeting, Conjoint WTP negative price slope & no raw cross-scale coefficient comparison, and GB/T 7714 citation provenance / no placeholder or orphan padding checks:
  // Registered in 88/88 strict 1:1 bijection with ADVISORS[].checks; penalizes in-sample uplift tree overfit / AUUC <= 0 push, non-negative price slope WTP spin, and fabricated placeholder or padded uncited references.
  const upliftConjointCitationAudit = auditUpliftConjointAndCitationPitfalls(content);
  for (const ucc of upliftConjointCitationAudit.checks) {
    add(ucc.id, ucc.dimension, ucc.label, ucc.violated ? 0 : null, ucc.detail);
  }

  // 合规披露
  const hasAiAppendix = appendices.some(s => /人工智能|AI|大模型|生成式/i.test(s.section.title));
  const hasEmpiricalAuditAppendix =
    usedResults.length > 0 &&
    usedResults.every(r => r.classification === 'user_provided') &&
    appendices.some(s => /复核台账|质量控制复核/u.test(s.section.title) && s.lines.length > 0);
  if (!hasAiAppendix && hasEmpiricalAuditAppendix) {
    add('aiDisclosure', 'compliance', 'AI 工具使用说明', null, '实证项目已附田野质量控制复核台账，未声明使用生成式工具拟稿。');
  } else {
    appendixCheck('aiDisclosure', 'compliance', 'AI 工具使用说明', /人工智能|AI|大模型|生成式/i, '附录中没有 AI 工具使用说明。', [], ['appendix.ai']);
  }
  // A structured record is complete when it has every item its type requires; a typed line needs its GB/T 7714 type code.
  const formatted = structured.length ? structured.filter(e => e.type === 'other' ? GBT_TYPE.test(e.text) : !referenceProblems(e).length).length : referenceEntries.filter(l => GBT_TYPE.test(l)).length;
  add('referenceFormat', 'compliance', '文献著录格式', referenceEntries.length ? share(formatted, referenceEntries.length) : null,
    structured.length ? `${formatted} / ${structured.length} 条文献按 GB/T 7714 著录完整，其余缺少作者、年份、出版者等必备项。` : `${formatted} / ${referenceEntries.length} 条文献带有 GB/T 7714 文献类型标识，如 [J]、[M]、[EB/OL]。`);
  // Under the numeric system every listed reference is cited at least once: count the distinct numbers cited, ranges included.
  const citedNumbers = new Set((proseText.match(CITATION) ?? []).flatMap(mark => mark.replace(/[[\]［］\s]/gu, '').split(/[,，、]/u).flatMap(part => {
    const [a, b] = part.split(/[-–—]/u).map(Number);
    return Number.isInteger(a) && Number.isInteger(b) && b >= a && b - a < 500 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : Number.isInteger(a) ? [a] : [];
  })));
  const listed = referenceEntries.length, covered = structured.length ? structured.length - referenceNumbers(content).uncited.length : [...citedNumbers].filter(n => n >= 1 && n <= listed).length;
  add('citations', 'compliance', '文献均在正文引用', listed ? covered / listed : citedNumbers.size || /\[\[引:/.test(proseText) ? 0 : null,
    listed ? `参考文献 ${listed} 条，正文引用了其中 ${covered} 条；顺序编码制下每条文献都应在正文中被引用。` : citedNumbers.size ? '正文有文献序号标注，但没有参考文献列表。' : '还没有参考文献。');
  const simulated = usedResults.filter(r => r.classification === 'simulated');
  const declared = /模拟/.test(content.subtitle + content.title) || body.every(s => !(s.section.blocks ?? []).some(b => simulated.some(r => r.id === b.evidenceId)) || /【教学模拟数据/.test(sectionProseText(s.section) + s.section.source));
  add('simulated', 'compliance', '模拟数据已声明', simulated.length ? (declared ? 1 : 0) : null,
    simulated.length ? (declared ? '使用模拟数据的章节均已声明。' : '有章节使用了模拟数据结果但没有声明，不能作为实际调查结论。') : '没有使用模拟数据。');
  // A confirmed finding is a claim about what was observed; simulated results can only illustrate, unless the whole report says it is a simulation.
  const simulatedIds = new Set((content.quality?.results ?? []).filter(r => r.classification === 'simulated').map(r => r.id));
  const simulatedFindings = confirmed.filter(f => f.evidenceIds.some(id => simulatedIds.has(id)));
  add('findingEvidence', 'compliance', '研究发现不以模拟数据为据', simulatedFindings.length ? (/模拟/.test(content.subtitle + content.title) ? 1 : 0) : null,
    simulatedFindings.length ? (/模拟/.test(content.subtitle + content.title) ? '报告整体标明为模拟演示，发现只作演示。'
      : `${simulatedFindings.length} 条已确认的发现以模拟数据为据，如“${simulatedFindings[0].title}”；模拟数据只能演示方法，不能写成调查发现。`) : '没有以模拟数据为据的已确认发现。', [FINDINGS_FIX]);
  // Only a source read for the claim it is cited for supports it; a bibliographic match does not.
  if (structured.length) {
    const normalizedContent = structured.some((r, idx) => r !== rawStructured[idx]) ? { ...content, references: structured } : content;
    const uncitedIds = new Set(referenceNumbers(normalizedContent).uncited.map(e => e.id)), cited = structured.filter(e => !uncitedIds.has(e.id));
    const checked = cited.filter(e => e.verification === 'verified').length, rejected = cited.filter(e => e.verification === 'rejected');
    add('referenceVerification', 'compliance', '引用的文献已核内容', cited.length ? (rejected.length ? 0 : share(checked, cited.length)) : null,
      !cited.length ? '正文还没有引用文献。' : rejected.length ? `${rejected.length} 条标为不采纳的文献仍在正文引用，如“${formatReference(rejected[0]).slice(0, 24)}…”。`
        : `正文引用的 ${cited.length} 条文献中 ${checked} 条已核对内容；只核了书目的文献不能支撑正式结论。`);
  }
  appendixCheck('reproducible', 'compliance', '数据与代码说明', /数据|代码|可复现|程序/, '附录中没有数据或代码说明。', [], ['appendix.data', 'appendix.code']);

  const dimensions = (Object.keys(BENCHMARK_DIMENSIONS) as BenchmarkDimension[]).map(id => {
    const own = checks.filter(c => c.dimension === id && c.status !== 'na');
    return { id, label: BENCHMARK_DIMENSIONS[id], score: own.length ? own.reduce((sum, c) => sum + c.score, 0) / own.length : null, passed: own.filter(c => c.status === 'pass').length, total: own.length };
  });
  const scored = dimensions.filter(d => d.score !== null);
  return { score: scored.length ? Math.round(scored.reduce((sum, d) => sum + d.score!, 0) / scored.length * 100) : 0, dimensions, checks };
}
