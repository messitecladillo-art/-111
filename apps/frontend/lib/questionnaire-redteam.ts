/**
 * Deterministic 12-dimension National-Award questionnaire pre-fieldwork red-team diagnostics.
 * Read-only source-bias audit; never mutates drafts, fabricates fieldwork, or alters structure/1 receipts.
 */
import { parseQuestionnaire, type Choice, type DesignQuestion, type Questionnaire } from './questionnaire.ts';
import { parseQuestionnaireLibraryContent } from './questionnaire-library.ts';

export const QUESTIONNAIRE_REDTEAM_ENGINE = 'questionnaire-national-award-redteam/1' as const;

export const QUESTIONNAIRE_REDTEAM_RULE_CODES = Object.freeze([
  'blind_review_preamble_leak',
  'pii_overcollection',
  'double_barreled_stem',
  'academic_jargon_in_stem',
  'numeric_bracket_overlap',
  'option_code_sequence_gap',
  'scale_polarity_inversion',
  'exposed_attention_trap_label',
  'missing_attention_check',
  'missing_or_late_screening',
  'multi_choice_routing_or_exclusive_conflict',
  'unpaired_kano_item',
] as const);

export type QuestionnaireRedTeamRuleCode = (typeof QUESTIONNAIRE_REDTEAM_RULE_CODES)[number];
export type QuestionnaireRedTeamLevel = 'blocker' | 'warning';

export type QuestionnaireRedTeamRuleMeta = {
  code: QuestionnaireRedTeamRuleCode;
  level: QuestionnaireRedTeamLevel;
  title: string;
  category: string;
};

export const QUESTIONNAIRE_REDTEAM_RULES: Readonly<
  Record<QuestionnaireRedTeamRuleCode, QuestionnaireRedTeamRuleMeta>
> = Object.freeze({
  blind_review_preamble_leak: {
    code: 'blind_review_preamble_leak',
    level: 'blocker',
    title: '盲审单位与身份信息泄露',
    category: '赛事合规与盲审',
  },
  pii_overcollection: {
    code: 'pii_overcollection',
    level: 'blocker',
    title: '匿名调研越界采集个人隐私',
    category: '研究伦理与隐私',
  },
  double_barreled_stem: {
    code: 'double_barreled_stem',
    level: 'warning',
    title: '一题双问复合题干',
    category: '测量效度与题干措辞',
  },
  academic_jargon_in_stem: {
    code: 'academic_jargon_in_stem',
    level: 'warning',
    title: '题干抛洒学术缩写或心算指标',
    category: '受访者认知负担',
  },
  numeric_bracket_overlap: {
    code: 'numeric_bracket_overlap',
    level: 'blocker',
    title: '数值分段端点重叠歧义',
    category: '选项互斥与编码',
  },
  option_code_sequence_gap: {
    code: 'option_code_sequence_gap',
    level: 'warning',
    title: '选项编码跳号断档',
    category: '数据字典与编码规范',
  },
  scale_polarity_inversion: {
    code: 'scale_polarity_inversion',
    level: 'blocker',
    title: '量表极性倒置或等级乱序',
    category: '量表锚点与计分方向',
  },
  exposed_attention_trap_label: {
    code: 'exposed_attention_trap_label',
    level: 'blocker',
    title: '题面明示测谎或陷阱标签',
    category: '数据质量控制',
  },
  missing_attention_check: {
    code: 'missing_attention_check',
    level: 'warning',
    title: '长量表缺少注意力核查题',
    category: '数据质量控制',
  },
  missing_or_late_screening: {
    code: 'missing_or_late_screening',
    level: 'warning',
    title: '缺少前置筛选题或筛选滞后',
    category: '甄别逻辑与分支路由',
  },
  multi_choice_routing_or_exclusive_conflict: {
    code: 'multi_choice_routing_or_exclusive_conflict',
    level: 'blocker',
    title: '多选路由依赖或排他项未互斥',
    category: '甄别逻辑与分支路由',
  },
  unpaired_kano_item: {
    code: 'unpaired_kano_item',
    level: 'blocker',
    title: '卡诺模型正反向题未成对或锚点失范',
    category: '专项方法学契约',
  },
});

export type QuestionnaireRedTeamFinding = {
  id: string;
  code: QuestionnaireRedTeamRuleCode;
  level: QuestionnaireRedTeamLevel;
  title: string;
  questionId: string | null;
  questionNumber: number | null;
  variable: string | null;
  message: string;
  suggestion: string;
};

export type QuestionnaireRedTeamResult = {
  schema: 'questionnaire-redteam-audit/v1';
  engine: typeof QUESTIONNAIRE_REDTEAM_ENGINE;
  clean: boolean;
  summary: {
    questions: number;
    blockers: number;
    warnings: number;
    triggeredRules: number;
    passedRules: number;
    totalRules: 12;
  };
  findings: QuestionnaireRedTeamFinding[];
};

const BLIND_SAFE_PLACEHOLDER_RE =
  /(?:某某|某)[A-Za-z0-9\u4e00-\u9fa5]{0,8}(?:大学|学院|高校|院校|中学|课题组|调研团队|研究团队|实践团)|大学生(?:调研团队|课题组|研究团队|调查小组|实践团)?|(?:老年大学|社区大学|社区学院|夜校)|(?:考上|升入|就读于?|进入|毕业自|读|上)大学/gu;

const GENERIC_SCHOOL_PREFIX_RE =
  /^(?:各|全|全国|全省|全市|本地|本市|本省|国内|省内|市内|公办|民办|普通|高等|职业|本科|专科|独立|二级|其他|其它|不同|同类|多所|几所|一所|哪所|所在|就读|报考|目标|理想|合作|试点)+$/u;

const SCHOOL_BLANK_PROMPT_RE =
  /(?:所在|就读|您的|填写|输入)?(?:学校|高校|院校|学院|院系|专业班级)(?:名称|全称)?\s*(?:[:：]\s*_{1,}|_{2,}|[:：]\s*$|\(\s*\)|（\s*）)/u;

const TEXT_SCHOOL_COLLECTION_RE =
  /(?:请问|请填写|填写|输入|写下)?(?:您(?:目前)?(?:所在|就读)?的?|受访者)(?:学校|高校|院校|学院|院系)(?:名称|全称)?(?:是|为)?[？?：:\s]*$/u;

const COHORT_OR_DEGREE_LEAK_RE =
  /(?:20[12]\d\s*级|(?:大一|大二|大三|大四|研一|研二|研三|硕博)(?:学生|同学)?(?:调研|课题组|团队|小组)|(?:硕士|博士)(?:生|研究生|学位)?(?:毕业)?(?:论文|课题|调研)|硕博(?:团队|课题组|研究生|调研)|导师[:：]|指导教师[:：])/u;

const PRIVACY_NEGATION_RE =
  /(?:请勿|切勿|不要|无需|不必|不用|不得|严禁|禁止|避免|不收集|不采集|不记录|不涉及|不询问|不要求|不含|无需提供|不填写|不留存|匿名)/u;

const PII_QUESTION_RE =
  /(?:真实姓名|您的姓名|受访者姓名|填写姓名|^姓名[:：？?\s]*$|手机号|手机号码|联系电话|电话号码|微信号|身份证号|身份证号码|学号|工号|教工号|门牌号|房号|宿舍号|寝室号|具体住址|详细住址|详细家庭住址|精确住址|代填员工署名|调查员姓名|调查员签名|访员署名|访员姓名)/u;

const PII_PREAMBLE_ASK_RE =
  /(?:请[^。！？；\n]{0,12}?(?:填写|留下|提供|输入|写明|注明|登记)[^。！？；\n]{0,20}?(?:姓名|手机号|手机号码|联系电话|电话号码|身份证号|学号|工号|微信号|门牌号|房号|宿舍号|具体住址)|(?:代填员工署名|调查员姓名|调查员签名|访员署名)\s*[:：_])/u;

const DOUBLE_BARREL_CORRELATIVE_RE =
  /(?:既[^，。！？；]{1,18}又[^，。！？；]{1,18}|不仅[^，。！？；]{1,20}而且[^，。！？；]{1,20}|一方面[^，。！？；]{1,24}另一方面)/u;

const DOUBLE_BARREL_CONJUNCTION_RE = /(?:并且|以及|同时|兼顾)/u;

const DOUBLE_BARREL_COMPOUND_EXEMPT_RE =
  /(?:身心健康|衣食住行|线上线下|线上与线下|软硬件|产学研|政产学研|知情同意|日常学习与生活)/gu;

const DOUBLE_BARREL_NOUN_PAIR_RE =
  /([\u4e00-\u9fa5]{2,8})\s*(?:和|与|及|、|\/)\s*([\u4e00-\u9fa5]{2,8})/u;

const ACADEMIC_ACRONYM_RE =
  /\b(?:UTAUT2?|TAM2?|TPB|TRA|SOR|SERVQUAL|SERVPERF|ECT|ECM|PSM|DID|RDD|fsQCA|csQCA|mvQCA|QCA|SEM|PLS-SEM|CB-SEM|CFA|EFA|RMSEA|SRMR|CFI|TLI|GFI|AGFI|Cronbach|AVE|CR|HTMT|VIF|OLS|Logit|Probit|Tobit|ANOVA|MANOVA|ANCOVA|LASSO|XGBoost|LightGBM|GBDT|SHAP|KMeans|DBSCAN|LDA|BERT|TF-IDF|KMO|Bartlett|PU|PEOU|PBC|eWOM|ACSI)\b/u;

const ACADEMIC_CHINESE_JARGON_RE =
  /(?:结构方程模型|潜变量|外生变量|内生变量|调节效应|中介效应|异质性检验|稳健性检验|工具变量|倾向得分匹配|双重差分|模糊集定性比较分析|探索性因子分析|验证性因子分析|克隆巴赫|信效度检验|感知有用性维度|感知易用性维度|知觉行为控制维度)/u;

const BMI_DIRECT_RE = /\bBMI\b|身体质量指数|体质指数/iu;

const EXPOSED_TRAP_RE =
  /(?:陷阱题|测谎题|注意力检测题|注意力测试题|注意力筛查题|作答质量检测题|质检题|防刷题|测试题[:：]|本题为测试题|本题系测试题|此题为测试|此题用于检测)/u;

const DIRECTED_ATTENTION_STEM_RE =
  /(?:(?:本题|此题|该题|这题|当前题)[^。！？]{0,20}(?:请(?:直接)?选择|请勾选|请填选|请点选)|(?:为(?:确认|确保|核实|检验|保障)[^，。！？]{0,16}(?:作答|阅读|填写|显示|质量))[^。！？]{0,20}(?:请选择|请勾选|请填选))/u;

const ATTENTION_META_RE =
  /(?:注意力|作答质量|认真作答|规律作答|无效卷筛查|attention[_\s-]?check|quality[_\s-]?check|trap[_\s-]?item)/iu;

const EXCLUSIVE_CHOICE_LABEL_RE =
  /^(?:无|没有|均无|以上均无|以上皆无|以上都没有|以上都不是|以上均不是|都没有|都不是|从不|从未(?:使用|参加|购买|体验|遇到|听说)?|完全没有|尚未使用|未曾使用|以上各项均无)$/u;

const EXCLUSIVE_HANDLING_NOTE_RE =
  /(?:互斥|排他|单选|不可与其他|不可同时|单独选择|仅限单选)/u;

const SENTINEL_CHOICE_CODES = new Set(['88', '97', '98', '99', '888', '997', '998', '999', '-1', '-8', '-9']);
const SENTINEL_CHOICE_LABEL_RE = /(?:其他|其它|不知道|不清楚|不适用|拒绝|拒答|不愿|说不清)/u;

const KANO_TAG_RE = /\bkano\b|卡诺(?:模型|问卷|属性|分类|分析|评价)/iu;
const KANO_DYSFUNCTIONAL_RE =
  /(?:如果不|若不|假如不|倘若不|当不|没有|缺少|缺乏|不具备|不提供|未提供|取消|无法提供|不能提供|反向题|负向题|不提供该|无此功能|dysfunctional|[_-](?:neg|dys|d)\b)/iu;

const KANO_FIVE_LEVEL_MATCHERS = [
  (label: string) => /(?:喜欢|满意|开心)/u.test(label) && !/[不没无难]/u.test(label),
  (label: string) => /(?:理应如此|理所当然|本该如此|应该如此|本来就该|理当如此|必须如此)/u.test(label),
  (label: string) => /(?:无所谓|中立|不在乎|皆可|无感)/u.test(label),
  (label: string) => /(?:勉强接受|能够忍受|可以忍受|尚可忍受|能忍受|凑合|将就|勉强能接受)/u.test(label),
  (label: string) => /(?:不喜欢|不满意|反感|不能接受|无法接受|无法忍受|难以接受)/u.test(label),
] as const;

type NumericInterval = {
  index: number;
  label: string;
  min: number;
  max: number;
  minInclusive: boolean;
  maxInclusive: boolean;
};

function normalizeInput(value: unknown): Questionnaire {
  if (typeof value === 'string') {
    return parseQuestionnaireLibraryContent(parseQuestionnaire(value)).content;
  }
  return parseQuestionnaireLibraryContent(value).content;
}

function detectNamedInstitutionLeak(rawText: string): boolean {
  if (!rawText.trim()) return false;
  if (SCHOOL_BLANK_PROMPT_RE.test(rawText)) return true;

  const masked = rawText.replace(BLIND_SAFE_PLACEHOLDER_RE, ' ');
  const clauseTokens = masked.split(
    /[，。；：！？、（）()\u3010\u3011\u300c\u300d\u300e\u300f[\]“”"'‘’《》—…\s及与和或对向在从由为是系指含就读于来自面向针对关于调查了解研究评估探讨分析您的你我他她它们]+/u,
  );

  for (const token of clauseTokens) {
    if (!token) continue;
    const match = token.match(/^([\u4e00-\u9fa5]{2,14}?)(大学|学院)(?!本科|专科|生|毕业|学历|阶段|期间|生活|校园|时代|城|路|道|街|站|英语|语文|数学|物理|体育|四级|六级)/u);
    if (!match) continue;
    const prefix = match[1];
    if (prefix.startsWith('某') || prefix === '本' || prefix === '该' || prefix === '此') continue;
    if (GENERIC_SCHOOL_PREFIX_RE.test(prefix)) continue;
    return true;
  }
  return false;
}

function hasPiiInQuestion(q: DesignQuestion): boolean {
  const segments = [q.text, ...q.choices.map((c) => c.label)];
  for (const segment of segments) {
    const clauses = segment.split(/[。！？；\n]/u);
    for (const clause of clauses) {
      const trimmed = clause.trim();
      if (!trimmed || PRIVACY_NEGATION_RE.test(trimmed)) continue;
      if (PII_QUESTION_RE.test(trimmed)) return true;
    }
  }
  return false;
}

function hasPiiInPreamble(preamble: string): boolean {
  const clauses = preamble.split(/[。！？；\n]/u);
  for (const clause of clauses) {
    const trimmed = clause.trim();
    if (!trimmed || PRIVACY_NEGATION_RE.test(trimmed)) continue;
    if (PII_PREAMBLE_ASK_RE.test(trimmed)) return true;
  }
  return false;
}

function anchorPolarity(rawLabel: string): number | null {
  const label = rawLabel.replace(/^\d+\s*[分点.、:：-]?\s*/u, '').trim();
  if (!label) return null;

  if (
    /(?:非常|完全|极其|极度|强烈|绝对|根本|丝毫|一点也)\s*(?:不|没|无)|^(?:毫无|绝不|从不|决不)/u.test(
      label,
    )
  ) {
    return -2;
  }
  if (
    /(?:不太|不够|较不|偏不|不满意|不同意|不赞同|不清楚|不符合|不愿意|不重要|不认可|不喜欢|不了解|不熟悉|不信任|不公平|不合理|不方便|不支持|反对|很差|较差|极低|很低|较少|很少)/u.test(
      label,
    )
  ) {
    return -1;
  }
  if (/^(?:一般|中立|不确定|说不清|无所谓|普通|适中|有时|偶尔)$/u.test(label)) {
    return 0;
  }
  if (
    /(?:非常|完全|极其|极度|强烈|十分)(?!\s*(?:不|没|无))(?:满意|同意|赞同|清楚|符合|愿意|重要|认可|喜欢|了解|熟悉|信任|公平|合理|方便|支持|好|高|多|强|容易)|^(?:总是|始终)$/u.test(
      label,
    )
  ) {
    return 2;
  }
  if (
    /^(?:比较|较为|较|基本|大体|颇为)(?:满意|同意|赞同|清楚|符合|愿意|重要|认可|喜欢|了解|熟悉|信任|公平|合理|方便|支持|好|高|多|强|容易)$/u.test(
      label,
    )
  ) {
    return 1;
  }
  if (
    /^(?:满意|同意|赞同|清楚|符合|愿意|重要|认可|喜欢|了解|熟悉|信任|公平|合理|方便|支持|经常|频繁)$/u.test(
      label,
    )
  ) {
    return 1.5;
  }
  return null;
}

function isOrdinalAttitudeSingleChoice(q: DesignQuestion): boolean {
  if (q.type !== 'single' || q.choices.length < 4) return false;
  const nonSentinel = q.choices.filter((c) => !SENTINEL_CHOICE_LABEL_RE.test(c.label.trim()));
  return nonSentinel.length >= 4 && nonSentinel.every((c) => anchorPolarity(c.label) !== null);
}

function isDoubleBarreledStem(q: DesignQuestion): boolean {
  if (q.type !== 'likert' && !isOrdinalAttitudeSingleChoice(q)) return false;
  const cleaned = q.text.replace(DOUBLE_BARREL_COMPOUND_EXEMPT_RE, '综合体验').trim();
  if (!cleaned) return false;
  if (DOUBLE_BARREL_CORRELATIVE_RE.test(cleaned)) return true;
  if (DOUBLE_BARREL_CONJUNCTION_RE.test(cleaned)) return true;

  const pair = cleaned.match(DOUBLE_BARREL_NOUN_PAIR_RE);
  if (!pair) return false;
  const [, left, right] = pair;
  const functionWords = new Set(['您对', '我对', '是否', '能否', '最近', '过去', '使用', '认为', '觉得', '感到']);
  if (functionWords.has(left) || functionWords.has(right)) return false;
  return left !== right;
}

function parseNumericInterval(rawLabel: string, index: number): NumericInterval | null {
  const cleaned = rawLabel
    .trim()
    .replace(/^[A-Za-z0-9]{1,3}\s*[.、:：)\]]\s*/u, '')
    .replace(/,/gu, '')
    .trim();
  if (!cleaned || SENTINEL_CHOICE_LABEL_RE.test(cleaned)) return null;

  const rangeMatch = cleaned.match(
    /^(?:约|大概|在)?\s*(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,6})?\s*(?:-|—|–|~|～|至|到)\s*(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,8})?\s*(?:[（(]([^）)]*)[）)])?$/u,
  );
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    const note = rangeMatch[3] ?? '';
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;
    const minToken = rangeMatch[1].replace('.', '\\.');
    const maxToken = rangeMatch[2].replace('.', '\\.');
    const minExcluded =
      new RegExp(`不含\\s*(?:下限|起点|${minToken})(?!\\d)`, 'u').test(note) ||
      /下限不含/u.test(note);
    const maxExcluded =
      new RegExp(`不含\\s*(?:上限|终点|本数|${maxToken})(?!\\d)`, 'u').test(note) ||
      (/不含/u.test(note) && !minExcluded);
    return {
      index,
      label: rawLabel.trim(),
      min,
      max,
      minInclusive: !minExcluded,
      maxInclusive: !maxExcluded,
    };
  }

  const strictUpperMatch = cleaned.match(
    /^(?:未满|不足|低于|小于|少于|<\s*)(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,8})?(?:\s*[（(][^）)]*[）)])?$/u,
  );
  if (strictUpperMatch) {
    const max = Number(strictUpperMatch[1]);
    if (!Number.isFinite(max)) return null;
    return {
      index,
      label: rawLabel.trim(),
      min: Number.NEGATIVE_INFINITY,
      max,
      minInclusive: false,
      maxInclusive: false,
    };
  }

  const upperMatch = cleaned.match(
    /^(?:≤\s*|不超过\s*)?(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,8}?)?\s*(?:及以下|以下|以内)(?:\s*[（(]([^）)]*)[）)])?$/u,
  );
  if (upperMatch) {
    const max = Number(upperMatch[1]);
    const note = upperMatch[2] ?? '';
    if (!Number.isFinite(max)) return null;
    const maxExcluded = /不含/u.test(note) && !/及以下/u.test(cleaned);
    return {
      index,
      label: rawLabel.trim(),
      min: Number.NEGATIVE_INFINITY,
      max,
      minInclusive: false,
      maxInclusive: !maxExcluded,
    };
  }

  const strictLowerMatch = cleaned.match(
    /^(?:超过|高于|大于|多于|>\s*)(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,8})?(?:\s*[（(][^）)]*[）)])?$/u,
  );
  if (strictLowerMatch) {
    const min = Number(strictLowerMatch[1]);
    if (!Number.isFinite(min)) return null;
    return {
      index,
      label: rawLabel.trim(),
      min,
      max: Number.POSITIVE_INFINITY,
      minInclusive: false,
      maxInclusive: false,
    };
  }

  const lowerMatch = cleaned.match(
    /^(?:≥\s*|不少于\s*|不低于\s*)?(\d+(?:\.\d+)?)\s*(?:[A-Za-z%\u4e00-\u9fa5]{0,8}?)?\s*(?:及以上|以上)(?:\s*[（(]([^）)]*)[）)])?$/u,
  );
  if (lowerMatch) {
    const min = Number(lowerMatch[1]);
    const note = lowerMatch[2] ?? '';
    if (!Number.isFinite(min)) return null;
    const minExcluded = /不含/u.test(note) && !/及以上/u.test(cleaned);
    return {
      index,
      label: rawLabel.trim(),
      min,
      max: Number.POSITIVE_INFINITY,
      minInclusive: !minExcluded,
      maxInclusive: false,
    };
  }

  return null;
}

function intervalsOverlap(a: NumericInterval, b: NumericInterval): boolean {
  const first = a.min < b.min || (a.min === b.min && Number(b.minInclusive) <= Number(a.minInclusive)) ? a : b;
  const second = first === a ? b : a;
  if (first.max > second.min) return true;
  if (first.max === second.min && Number.isFinite(first.max) && first.maxInclusive && second.minInclusive) {
    return true;
  }
  return false;
}

function hasChoiceCodeSequenceGap(choices: Choice[]): boolean {
  if (choices.length < 2) return false;
  const filtered = choices.filter((c) => {
    const code = c.code.trim();
    return !(SENTINEL_CHOICE_CODES.has(code) || (SENTINEL_CHOICE_LABEL_RE.test(c.label) && /^\d{2,3}$/u.test(code)));
  });
  if (filtered.length < 2) return false;

  const codes = filtered.map((c) => c.code.trim());
  if (codes.some((c) => !c) || new Set(codes).size !== codes.length) return false;

  if (codes.every((c) => /^[A-Z]$/u.test(c)) || codes.every((c) => /^[a-z]$/u.test(c))) {
    const base = codes[0] === codes[0].toUpperCase() ? 65 : 97;
    const sorted = codes.map((c) => c.charCodeAt(0)).sort((a, b) => a - b);
    if (sorted[0] !== base) return true;
    return sorted.some((code, idx) => idx > 0 && code - sorted[idx - 1] !== 1);
  }

  const checkIntegerRun = (nums: number[]): boolean => {
    const sorted = [...nums].sort((a, b) => a - b);
    const consecutive = sorted.every((val, idx) => idx === 0 || val - sorted[idx - 1] === 1);
    if (!consecutive) return true;
    const symmetricZero = sorted[0] < 0 && sorted[sorted.length - 1] === -sorted[0];
    if (sorted[0] !== 0 && sorted[0] !== 1 && !symmetricZero) return true;
    return false;
  };

  if (codes.every((c) => /^-?\d+$/u.test(c))) {
    return checkIntegerRun(codes.map((c) => Number(c)));
  }

  const prefixed = codes.map((c) => c.match(/^([A-Za-z]+_?)(\d+)$/u));
  if (prefixed.every((m) => m !== null)) {
    const prefixes = new Set(prefixed.map((m) => m![1].toLowerCase()));
    if (prefixes.size === 1) {
      return checkIntegerRun(prefixed.map((m) => Number(m![2])));
    }
  }

  return false;
}

function isKanoChoiceSet(choices: Choice[]): boolean {
  if (choices.length !== 5) return false;
  const forward = KANO_FIVE_LEVEL_MATCHERS.every((fn, idx) => fn(choices[idx].label.trim()));
  if (forward) return true;
  const reversed = [...KANO_FIVE_LEVEL_MATCHERS].reverse().every((fn, idx) => fn(choices[idx].label.trim()));
  return reversed;
}

function looksLikeKanoQuestion(q: DesignQuestion): boolean {
  const combinedMeta = [q.construct, q.text, q.source, q.variable, q.decisionUse].join(' ');
  if (KANO_TAG_RE.test(combinedMeta)) return true;
  if ((q.type === 'single' || q.type === 'multi') && q.choices.length >= 4) {
    const kanoLabelHits = q.choices.filter((c) =>
      /(?:理应如此|理所当然|本该如此|无所谓|勉强接受|能够忍受|可以忍受)/u.test(c.label),
    ).length;
    return kanoLabelHits >= 2;
  }
  return false;
}

export function auditQuestionnaireRedTeam(value: unknown): QuestionnaireRedTeamResult {
  const d = normalizeInput(value);
  const rawFindings: Omit<QuestionnaireRedTeamFinding, 'id'>[] = [];

  const pushFinding = (
    code: QuestionnaireRedTeamRuleCode,
    question: DesignQuestion | null,
    questionIndex: number | null,
    message: string,
    suggestion: string,
  ) => {
    const meta = QUESTIONNAIRE_REDTEAM_RULES[code];
    rawFindings.push({
      code,
      level: meta.level,
      title: meta.title,
      questionId: question ? question.id : null,
      questionNumber: questionIndex !== null && questionIndex >= 0 ? questionIndex + 1 : null,
      variable: question ? question.variable || null : null,
      message,
      suggestion,
    });
  };

  // 1. blind_review_preamble_leak (preamble/header + item level)
  const headerText = [d.title, d.introduction, d.population, d.recruitment, d.geography].join(' 。 ');
  if (detectNamedInstitutionLeak(headerText) || COHORT_OR_DEGREE_LEAK_RE.test(headerText)) {
    pushFinding(
      'blind_review_preamble_leak',
      null,
      null,
      '问卷标题、导语或抽样对象说明中出现具体高校院系名称、年级届别、硕博课题组字样或学校填空项，违反赛事双盲评审红线。',
      '将具名高校或院系脱敏改写为“某高校”“大学生调研团队”或“在校学生”，并删除届别与导师课题署名。',
    );
  }

  // 2. pii_overcollection (preamble level)
  if (hasPiiInPreamble(d.introduction)) {
    pushFinding(
      'pii_overcollection',
      null,
      null,
      '问卷导语要求受访者填写姓名、手机号、学号、门牌号等直接身份标识或包含代填员工署名栏，违背匿名调研伦理。',
      '删除导语中的实名或联系方式索取语句，改为“本问卷匿名开展，无需填写姓名、学号或联系方式”。',
    );
  }

  // Pre-compute global context for BMI, screening, attention check, and KANO
  const hasHeightQuestion = d.questions.some((q) => /身高/u.test(q.text));
  const hasWeightQuestion = d.questions.some((q) => /体重/u.test(q.text));

  if (EXPOSED_TRAP_RE.test(d.introduction)) {
    pushFinding(
      'exposed_attention_trap_label',
      null,
      null,
      '问卷导语直接向受访者暴露了“测谎题”或“注意力检测题”字样，会导致质量控制题失效。',
      '删除导语中的测谎或陷阱提示语，仅保留自然平和的认真作答倡议。',
    );
  }

  if (ACADEMIC_ACRONYM_RE.test(d.introduction) || ACADEMIC_CHINESE_JARGON_RE.test(d.introduction)) {
    pushFinding(
      'academic_jargon_in_stem',
      null,
      null,
      '问卷导语向普通受访者直接展示了学术模型缩写或统计方法术语，易造成理解门槛与拒答。',
      '用日常平实语言说明调研主题与作答时长，将理论模型名称保留在研究设计与报告正文中。',
    );
  }

  d.questions.forEach((q, index) => {
    const respondentTexts = [
      q.text,
      q.minLabel,
      q.maxLabel,
      ...q.choices.map((c) => c.label),
    ].join(' ');

    // Rule 1 per-question check
    const stemAndChoices = [q.text, ...q.choices.map((c) => c.label)].join(' ');
    const textAsksSchool = q.type === 'text' && TEXT_SCHOOL_COLLECTION_RE.test(q.text.trim());
    if (
      textAsksSchool ||
      detectNamedInstitutionLeak(stemAndChoices) ||
      COHORT_OR_DEGREE_LEAK_RE.test(q.text)
    ) {
      pushFinding(
        'blind_review_preamble_leak',
        q,
        index,
        '题干或选项含具体高校院系名称、届别字样或要求受访者直接填写所在学校名称，存在盲审身份泄露风险。',
        '改为按办学层次或地区类型的匿名分类单选（如“理工类高校”“综合类高校”），避免采集或展示具体校名。',
      );
    }

    // Rule 2 per-question check
    if (hasPiiInQuestion(q)) {
      pushFinding(
        'pii_overcollection',
        q,
        index,
        '题目向受访者采集姓名、手机号、身份证号、学号、具体门牌住址或代填员工署名等个人敏感信息。',
        '匿名问卷应删除直接身份识别题；若需区域或群体分层，请改为粗粒度区间或街道类型单选。',
      );
    }

    // Rule 3: double_barreled_stem
    if (isDoubleBarreledStem(q)) {
      pushFinding(
        'double_barreled_stem',
        q,
        index,
        '量表或评价题干同时捆绑了两个及以上评价对象或判断维度，受访者无法用单一分值准确表达不同态度。',
        '遵循一题一义原则，将复合题干拆分为各自独立的单维测量题项。',
      );
    }

    // Rule 4: academic_jargon_in_stem
    const asksDirectBmi = BMI_DIRECT_RE.test(respondentTexts) && !(hasHeightQuestion && hasWeightQuestion);
    if (
      asksDirectBmi ||
      ACADEMIC_ACRONYM_RE.test(respondentTexts) ||
      ACADEMIC_CHINESE_JARGON_RE.test(respondentTexts)
    ) {
      pushFinding(
        'academic_jargon_in_stem',
        q,
        index,
        asksDirectBmi
          ? '题目直接要求受访者自评身体质量指数区间，且问卷未拆分身高与体重题项，易因心算误差引入测量偏误。'
          : '题干或选项直接出现面向研究者的学术模型缩写或统计术语，普通受访者难以准确理解题意。',
        asksDirectBmi
          ? '拆分为“身高（厘米）”与“体重（千克）”两道数值题，在数据清洗阶段由程序计算对应区间。'
          : '将学术构念转化为具体日常情境与行为感受表述，构念缩写仅记录在变量构念栏。',
      );
    }

    // Rule 5: numeric_bracket_overlap
    if (q.type === 'single' || q.type === 'multi') {
      const intervals = q.choices
        .map((c, choiceIdx) => parseNumericInterval(c.label, choiceIdx))
        .filter((item): item is NumericInterval => item !== null);
      if (intervals.length >= 2) {
        let overlapPair: [NumericInterval, NumericInterval] | null = null;
        for (let a = 0; a < intervals.length && !overlapPair; a += 1) {
          for (let b = a + 1; b < intervals.length; b += 1) {
            if (intervalsOverlap(intervals[a], intervals[b])) {
              overlapPair = [intervals[a], intervals[b]];
              break;
            }
          }
        }
        if (overlapPair) {
          pushFinding(
            'numeric_bracket_overlap',
            q,
            index,
            `数值区间选项“${overlapPair[0].label}”与“${overlapPair[1].label}”在边界或范围上存在重叠，处于临界值的受访者无法唯一归类。`,
            '改为离散不重叠区间（如“20—29岁”“30—39岁”）或明确标注左闭右开约定（如“20—30岁（不含30）”）。',
          );
        }
      }

      // Rule 6: option_code_sequence_gap
      if (hasChoiceCodeSequenceGap(q.choices)) {
        pushFinding(
          'option_code_sequence_gap',
          q,
          index,
          '选项编码存在跳号或起始编号不连续，易在统计软件导入与编码本核对时造成取值错位。',
          '常规选项请按 1, 2, 3… 或 A, B, C… 连续编码（二分类可用 0/1，拒答或不知道可统一使用 98/99 特殊缺失码）。',
        );
      }
    }

    // Rule 7: scale_polarity_inversion
    if (q.type === 'likert') {
      const minPol = anchorPolarity(q.minLabel);
      const maxPol = anchorPolarity(q.maxLabel);
      if (minPol !== null && maxPol !== null && minPol >= maxPol) {
        pushFinding(
          'scale_polarity_inversion',
          q,
          index,
          `量表低分端锚点（${q.minLabel}）与高分端锚点（${q.maxLabel}）极性倒置或未拉开梯度，会导致潜变量计分方向反转。`,
          '统一将低分端设为消极或低强度锚点（如“非常不满意”），高分端设为积极或高强度锚点（如“非常满意”）。',
        );
      }
    } else if (isOrdinalAttitudeSingleChoice(q)) {
      const nonSentinel = q.choices.filter((c) => !SENTINEL_CHOICE_LABEL_RE.test(c.label.trim()));
      const scores = nonSentinel.map((c) => anchorPolarity(c.label)!);
      const nonDecreasing = scores.every((val, idx) => idx === 0 || val >= scores[idx - 1]);
      const nonIncreasing = scores.every((val, idx) => idx === 0 || val <= scores[idx - 1]);
      if (!nonDecreasing && !nonIncreasing) {
        pushFinding(
          'scale_polarity_inversion',
          q,
          index,
          '有序态度单选题的选项等级顺序混乱，未呈现单调递增或单调递减排列，易诱发受访者误选。',
          '按态度强度从低到高或从高到低严格单调排列选项，并将“不知道/不适用”单独置于末尾。',
        );
      }
    }

    // Rule 8: exposed_attention_trap_label
    if (EXPOSED_TRAP_RE.test(respondentTexts)) {
      pushFinding(
        'exposed_attention_trap_label',
        q,
        index,
        '题干或选项直接标注了“陷阱题”“测谎题”或“注意力检测题”字样，提示了无效作答者规避筛查。',
        '移除题面上的“测谎题/注意力检测题”显式标签，改为自然的指定作答题干（如“为确认页面显示正常，本题请选择比较同意”）。',
      );
    }

    // Rule 11: multi_choice_routing_or_exclusive_conflict
    if (q.condition) {
      const parent = d.questions.find((item) => item.id === q.condition?.questionId);
      if (parent && parent.type === 'multi') {
        pushFinding(
          'multi_choice_routing_or_exclusive_conflict',
          q,
          index,
          `本题显示条件引用了多选题（${parent.variable || parent.id}），多选组合响应未声明包含或精确匹配语义时易造成跳题错乱。`,
          '将分支触发源改为前置单选题，或在问卷平台导出规范中显式拆分为单选甄别门控。',
        );
      }
    }
    if (q.type === 'multi') {
      const hasExclusiveChoice = q.choices.some((c) => EXCLUSIVE_CHOICE_LABEL_RE.test(c.label.trim()));
      const combinedNotes = [
        q.text,
        q.decisionUse,
        ...q.choices.map((c) => c.label),
      ].join(' ');
      if (hasExclusiveChoice && !EXCLUSIVE_HANDLING_NOTE_RE.test(combinedNotes)) {
        pushFinding(
          'multi_choice_routing_or_exclusive_conflict',
          q,
          index,
          '多选题中包含“以上均无”“从未使用”或“都没有”等排他选项，但未声明与其他实质选项互斥，受访者可同时勾选产生自相矛盾答卷。',
          '在该排他选项文字后注明“（与其他选项互斥）”并在电子问卷端开启排他锁定，或前置拆分为“是否使用过”筛选单选。',
        );
      }
    }
  });

  // Rule 9: missing_attention_check
  const likertQuestions = d.questions.filter((q) => q.type === 'likert');
  if (likertQuestions.length >= 8) {
    const hasAttentionCheck = d.questions.some((q) => {
      const meta = [q.construct, q.variable, q.decisionUse].join(' ');
      return DIRECTED_ATTENTION_STEM_RE.test(q.text) || ATTENTION_META_RE.test(meta);
    });
    if (!hasAttentionCheck) {
      pushFinding(
        'missing_attention_check',
        null,
        null,
        `当前问卷包含 ${likertQuestions.length} 道量表题，但未设置任何注意力核查题，难以识别直线作答与规律乱填样本。`,
        '在中后段量表矩阵中自然嵌入 1 至 2 道指定选项核查题（切勿在题干打印“测谎题”字样），并在清洗规则中预设剔除口径。',
      );
    }
  }

  // Rule 10: missing_or_late_screening
  const researchIndices = d.questions
    .map((q, idx) => (q.purpose === 'research' ? idx : -1))
    .filter((idx) => idx >= 0);
  const screeningEntries = d.questions
    .map((q, idx) => ({ q, idx }))
    .filter((entry) => entry.q.purpose === 'screening');
  const firstLikertIdx = d.questions.findIndex((q) => q.type === 'likert' && q.purpose === 'research');

  if (researchIndices.length >= 5 && screeningEntries.length === 0) {
    pushFinding(
      'missing_or_late_screening',
      null,
      null,
      `当前问卷包含 ${researchIndices.length} 道核心研究题，但未设置任何前置甄别筛选题，非目标总体样本可能直接进入核心测量。`,
      '在卷首增设 1 至 2 道目标经历或身份筛选单选题（用途设为筛选），对不符合纳入条件者礼貌结束作答或分流。',
    );
  } else if (screeningEntries.length > 0) {
    const firstResearchIdx = researchIndices[0] ?? Number.POSITIVE_INFINITY;
    for (const { q, idx } of screeningEntries) {
      const afterResearchLikert = firstLikertIdx >= 0 && idx > firstLikertIdx;
      const firstScreeningLate = idx === screeningEntries[0].idx && idx > firstResearchIdx;
      if (afterResearchLikert || firstScreeningLate) {
        pushFinding(
          'missing_or_late_screening',
          q,
          idx,
          '甄别筛选题被排在核心研究题或量表题之后，导致不合格受访者先无效作答核心题项才被筛除。',
          '将筛选甄别题前移至问卷起始位置，并配置清晰的后续跳题条件。',
        );
      }
    }
  }

  // Rule 12: unpaired_kano_item
  const kanoEntries = d.questions
    .map((q, idx) => ({ q, idx }))
    .filter((entry) => looksLikeKanoQuestion(entry.q));

  if (kanoEntries.length > 0) {
    let invalidAnchorCount = 0;
    let dysfunctionalCount = 0;
    let functionalCount = 0;

    for (const { q, idx } of kanoEntries) {
      const descriptor = [q.text, q.variable, q.construct].join(' ');
      if (KANO_DYSFUNCTIONAL_RE.test(descriptor)) {
        dysfunctionalCount += 1;
      } else {
        functionalCount += 1;
      }

      if (q.type !== 'single' || !isKanoChoiceSet(q.choices)) {
        invalidAnchorCount += 1;
        pushFinding(
          'unpaired_kano_item',
          q,
          idx,
          '卡诺模型题项未使用标准五级非对称评价选项（我很喜欢、理应如此、无所谓、勉强接受、我很不喜欢），无法构建二维属性分类矩阵。',
          '将题型设为单选，并严格采用卡诺标准五级非对称锚点，切勿用普通五级满意度量表替代。',
        );
      }
    }

    if (kanoEntries.length % 2 !== 0 || functionalCount !== dysfunctionalCount) {
      const anchorTarget = invalidAnchorCount === 0 ? kanoEntries[0] : null;
      pushFinding(
        'unpaired_kano_item',
        anchorTarget ? anchorTarget.q : null,
        anchorTarget ? anchorTarget.idx : null,
        `检出 ${kanoEntries.length} 道卡诺模型题项（正向 ${functionalCount} 道、反向 ${dysfunctionalCount} 道），正反向功能题未按 1 比 1 严格成对配置。`,
        '每个服务或产品功能点均须成对设置“具备该功能时”正向题与“不具备该功能时”反向题，确保正反向题数量严格相等。',
      );
    }
  }

  // Stable ordering: blockers first, then warnings, preserving original order within each level
  const ordered = [
    ...rawFindings.filter((f) => f.level === 'blocker'),
    ...rawFindings.filter((f) => f.level === 'warning'),
  ].map((finding, idx) => ({
    ...finding,
    id: `redteam-${idx + 1}`,
  }));

  const blockers = ordered.filter((f) => f.level === 'blocker').length;
  const warnings = ordered.length - blockers;
  const triggeredRules = new Set(ordered.map((f) => f.code)).size;

  return {
    schema: 'questionnaire-redteam-audit/v1',
    engine: QUESTIONNAIRE_REDTEAM_ENGINE,
    clean: ordered.length === 0,
    summary: {
      questions: d.questions.length,
      blockers,
      warnings,
      triggeredRules,
      passedRules: QUESTIONNAIRE_REDTEAM_RULE_CODES.length - triggeredRules,
      totalRules: 12,
    },
    findings: ordered,
  };
}
