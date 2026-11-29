/**
 * 第十七届全国大学生市场调查与分析大赛独立附录标准：
 * 《调查问卷变量编码簿与构念操作化对照表》自动锻造引擎（Questionnaire Variable Codebook Forger）
 *
 * 从问卷设计模型 `Questionnaire` 确定性推导每道题项的：
 * 题号、变量名、测量尺度、有效编码域、反向计分公式（如 `6 - x`）、缺失值编码（`-99/-98`）、
 * 跳题前置条件、归属潜变量构念及拟配统计模型，支持一键导出标准三线表 Markdown、LaTeX Booktabs
 * 与通过双盲匿名脱敏核验的独立附录文本块。
 */

import {
  ANALYSIS_PLANS,
  QUESTION_TYPES,
  type DesignQuestion,
  type QuestionType,
  type Questionnaire,
} from './questionnaire.ts';

export const QUESTIONNAIRE_CODEBOOK_SCHEMA = 'questionnaire-codebook/v1' as const;
export const CODEBOOK_TABLE_TITLE = '调查问卷变量编码簿与构念操作化对照表' as const;
export const DEFAULT_MISSING_CODES = ['-99', '-98'] as const;
export const DEFAULT_MISSING_CODE_LEGEND =
  '-99 表示逻辑跳题或系统未触发缺失，-98 表示受访者拒答或不确定缺失（严禁作为有效数值 -99/-98 直接纳入均值与回归计算）' as const;

export const CODEBOOK_HEADERS = [
  '题号',
  '变量名',
  '测量尺度',
  '有效编码域',
  '反向计分公式',
  '缺失值编码',
  '跳题前置条件',
  '归属潜变量构念',
  '拟配统计模型',
] as const;

export interface QuestionnaireCodebookOptions {
  /** 系统/跳题缺失编码，默认 `-99` */
  systemOrSkipMissingCode?: string;
  /** 拒答/不确定缺失编码，默认 `-98` */
  refusalMissingCode?: string;
}

export interface CodebookVariableEntry {
  questionNumber: number;
  questionNumberLabel: string;
  questionId: string;
  variable: string;
  stemSummary: string;
  questionType: QuestionType;
  questionTypeLabel: string;
  purpose: DesignQuestion['purpose'];
  measurementScale: string;
  validCodingDomain: string;
  reverse: boolean;
  reverseFormula: string | null;
  reverseFormulaDisplay: string;
  missingCodeSpec: string;
  skipCondition: string;
  construct: string;
  plannedStatisticalModel: string;
}

export interface CodebookConstructSummary {
  construct: string;
  itemCount: number;
  variables: string[];
  reverseVariables: string[];
  degreesOfFreedom: number;
  cfaReadinessLabel: string;
}

export interface QuestionnaireCodebook {
  schema: typeof QUESTIONNAIRE_CODEBOOK_SCHEMA;
  questionnaireTitle: string;
  caption: string;
  headers: string[];
  entries: CodebookVariableEntry[];
  rows: string[][];
  constructs: CodebookConstructSummary[];
  summary: {
    totalQuestions: number;
    likertCount: number;
    reverseCount: number;
    conditionalCount: number;
    constructCount: number;
    screeningCount: number;
    backgroundCount: number;
    blindRedactionsCount: number;
  };
  note: string;
  markdownBooktabs: string;
  latexBooktabs: string;
  blindSafeAppendixBlock: string;
}

const ORDERED_SINGLE_HINT_RE =
  /年龄|周岁|月收入|年收入|养老金|退休金|消费额|支出|学历|受教育|年级|频次|频率|次数|时长|年限|满意|同意|程度|等级|档位/u;

const KANO_STEM_HINT_RE =
  /具备.*感受|不具备.*感受|如果有.*功能|如果没有.*功能|提供.*服务时.*态度|不提供.*服务时.*态度|正向题|反向不具备/u;

const BLIND_INSTITUTION_RE =
  /(?:[\u4e00-\u9fa5]{2,14}(?:大学(?!生|本科|专科)|学院|研究院|研究所|附属中学))(?:[\u4e00-\u9fa5]{0,12}(?:学院|系|学部|中心|课题组|调研组|团队))?/gu;

const BLIND_PERSON_META_RE =
  /(?:指导教师|指导老师|带队老师|项目负责人|队长|队员|作者姓名|学号|联系电话|微信号|电子邮箱)\s*[:：]\s*[^\s，。；、,;|]+/gu;

const EMAIL_OR_MOBILE_RE =
  /\b(?:1[3-9]\d{9}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/gu;

function cleanCellText(raw: string, fallback = '—'): { text: string; redactions: number } {
  let redactions = 0;
  const source = (raw ?? '')
    .replace(/\bp\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?!\w|\.\d)/giu, 'p 值按原精度显示为 $1')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\bQ\/A\b/giu, '问辩');

  const scrubbed = source
    .replace(BLIND_PERSON_META_RE, () => {
      redactions += 1;
      return '匿名调研团队信息已隐去';
    })
    .replace(BLIND_INSTITUTION_RE, (match) => {
      if (/(?:全国大学生|大学生|老年大学)/u.test(match)) return match;
      redactions += 1;
      return '匿名参赛调研团队';
    })
    .replace(EMAIL_OR_MOBILE_RE, () => {
      redactions += 1;
      return '匿名联系方式已隐去';
    })
    .replace(/\|/gu, '｜')
    .replace(/\r?\n/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

  return { text: scrubbed || fallback, redactions };
}

function escapeLatexCell(raw: string): string {
  return raw
    .replace(/\\/gu, '\\textbackslash{}')
    .replace(/([%&#_{}$])/gu, '\\$1')
    .replace(/~/gu, '\\textasciitilde{}')
    .replace(/\^/gu, '\\textasciicircum{}')
    .replace(/≤/gu, '$\\le$')
    .replace(/≥/gu, '$\\ge$');
}

function inferMeasurementScale(q: DesignQuestion): string {
  switch (q.type) {
    case 'likert': {
      const min = q.min ?? 1;
      const max = q.max ?? 5;
      const points = Number.isInteger(min) && Number.isInteger(max) && max > min ? max - min + 1 : 5;
      return `定序量表（${points} 级李克特）`;
    }
    case 'number':
      return '连续定距或比率尺度';
    case 'multi':
      return '定类尺度（多选 0/1 二元拆列）';
    case 'text':
      return '定性开放文本编码';
    case 'single': {
      const joined = `${q.text} ${q.choices.map((c) => c.label).join(' ')}`;
      return ORDERED_SINGLE_HINT_RE.test(joined) ? '定序分类尺度' : '名义定类尺度';
    }
  }
}

function formatValidCodingDomain(q: DesignQuestion): { domain: string; redactions: number } {
  let redactions = 0;
  const sanitize = (s: string, fb = '') => {
    const r = cleanCellText(s, fb);
    redactions += r.redactions;
    return r.text;
  };

  switch (q.type) {
    case 'likert': {
      const min = q.min ?? 1;
      const max = q.max ?? 5;
      const minLbl = q.minLabel.trim() ? sanitize(q.minLabel) : '最低锚点';
      const maxLbl = q.maxLabel.trim() ? sanitize(q.maxLabel) : '最高锚点';
      return {
        domain: `${min}..${max} 连续整数（${min} = ${minLbl}，${max} = ${maxLbl}）`,
        redactions,
      };
    }
    case 'single': {
      const validChoices = q.choices.filter((c) => c.code.trim() || c.label.trim());
      if (validChoices.length === 0) {
        return { domain: '待补充单选题选项编码', redactions };
      }
      const preview = validChoices
        .slice(0, 6)
        .map((c) => `${sanitize(c.code, '?')} = ${sanitize(c.label, '未命名选项')}`)
        .join('；');
      const suffix = validChoices.length > 6 ? ` 等共 ${validChoices.length} 项` : '';
      return { domain: `${preview}${suffix}`, redactions };
    }
    case 'multi': {
      const count = q.choices.length;
      const preview = q.choices
        .slice(0, 4)
        .map((c) => `${sanitize(c.code, '?')}:${sanitize(c.label, '选项')}`)
        .join('、');
      const detail = count > 0 ? `（共 ${count} 项：${preview}${count > 4 ? ' 等' : ''}）` : '';
      return {
        domain: `各选项独立拆列编码 0 = 未勾选，1 = 勾选${detail}`,
        redactions,
      };
    }
    case 'number': {
      if (q.min !== null && q.max !== null) {
        return { domain: `有限数值区间 [${q.min}, ${q.max}]`, redactions: 0 };
      }
      if (q.min !== null) {
        return { domain: `有限数值 >= ${q.min}`, redactions: 0 };
      }
      if (q.max !== null) {
        return { domain: `有限数值 <= ${q.max}`, redactions: 0 };
      }
      return { domain: '非缺失有限实数域', redactions: 0 };
    }
    case 'text':
      return { domain: '非空脱敏文本（后置归类编码）', redactions: 0 };
  }
}

function formatReverseFormula(q: DesignQuestion): {
  formula: string | null;
  display: string;
} {
  if (q.type !== 'likert') {
    return { formula: null, display: '不适用' };
  }
  if (!q.reverse) {
    return { formula: null, display: '正向计分（无需反向）' };
  }
  const min = q.min ?? 1;
  const max = q.max ?? 5;
  const pivot = min + max;
  const formula = `${pivot} - x`;
  return {
    formula,
    display: `x' = ${formula}（原 ${min}..${max} 映射为 ${max}..${min}）`,
  };
}

function formatMissingCodeSpec(
  q: DesignQuestion,
  skipCode: string,
  refusalCode: string,
): string {
  if (q.condition !== null) {
    return `${skipCode}（未触发跳题缺失）；${refusalCode}（拒答或漏答）`;
  }
  if (!q.required) {
    return `${refusalCode}（选填未答或不确定）；${skipCode}（系统缺失）`;
  }
  return `${skipCode} / ${refusalCode}（系统缺失或异常拒答）`;
}

function formatSkipCondition(
  q: DesignQuestion,
  questionById: ReadonlyMap<string, { index: number; question: DesignQuestion }>,
  skipCode: string,
): { text: string; redactions: number } {
  if (!q.condition) {
    if (q.purpose === 'screening') {
      return { text: '全样本前置必答（不符纳排条件即终止答卷）', redactions: 0 };
    }
    return { text: '全样本无条件作答', redactions: 0 };
  }
  const parentEntry = questionById.get(q.condition.questionId);
  const rawCodes = q.condition.codes.filter(Boolean);
  if (!parentEntry) {
    return {
      text: `前置题 ${q.condition.questionId} 选编码 ${rawCodes.join('、') || '?'} 时作答（未触发记 ${skipCode}）`,
      redactions: 0,
    };
  }
  const parentQ = parentEntry.question;
  const parentVar = parentQ.variable.trim() || `Q${parentEntry.index + 1}`;
  let redactions = 0;
  const codeDescriptions = rawCodes.map((code) => {
    const matchedChoice = parentQ.choices.find((c) => c.code.trim() === code.trim());
    if (!matchedChoice || !matchedChoice.label.trim()) return code;
    const cleaned = cleanCellText(matchedChoice.label, code);
    redactions += cleaned.redactions;
    return `${code}（${cleaned.text}）`;
  });
  return {
    text: `仅当 ${parentVar} 选 ${codeDescriptions.join(' 或 ') || '指定项'} 时显示并纳入共同应答分母（未触发记 ${skipCode}）`,
    redactions,
  };
}

function inferPlannedStatisticalModel(q: DesignQuestion): string {
  if (KANO_STEM_HINT_RE.test(q.text)) {
    return 'KANO 5×5 正反双向需求定级与 Better–Worse 敏感度系数';
  }
  if (q.purpose === 'screening' || q.analysis === 'routing') {
    return '四阶数据清洗纳排漏斗与跳题共同应答范围分母核验';
  }
  if (q.type === 'likert') {
    if (q.construct.trim()) {
      if (q.analysis === 'measurement') {
        return 'Cronbach α 内部一致性信度、KMO 与验证性因子分析（CFA）';
      }
      if (q.analysis === 'comparison') {
        return '潜变量维度合成、独立样本 t 检验 / 方差分析与多亚组异质性森林图';
      }
      if (q.analysis === 'association') {
        return 'CFA 测量模型、OLS / Logistic 回归、Bootstrap 中介、均值中心化调节简单斜率与 fsQCA';
      }
      return 'Cronbach α 信度、验证性因子分析（CFA）与潜变量机制回归建模';
    }
    return '单题等级占比分布、非参数检验与组间差异对比';
  }
  if (q.type === 'single') {
    if (q.purpose === 'background') {
      return '人口学频数分布、统计年鉴卡方代表性检验、事后分层加权与多亚组异质性分层';
    }
    if (q.analysis === 'comparison') {
      return '列联表 Pearson 卡方检验、Cramér V 效应量与组间交叉分析';
    }
    if (q.analysis === 'association') {
      return '二元或多分类 Logistic 回归、倾向得分匹配（PSM）与树模型特征重要性';
    }
    return '类别频数占比与 95% 置信区间描述统计';
  }
  if (q.type === 'multi') {
    return '多重响应响应率与普及率分布、跨人群列联交叉对比';
  }
  if (q.type === 'number') {
    if (q.analysis === 'association') {
      return '多元线性回归、调节效应简单斜率分解或准自然实验双重差分（DID）';
    }
    if (q.analysis === 'comparison') {
      return '均值±标准差、中位数与四分位距、t 检验 / Mann–Whitney U 检验';
    }
    return '偏态与量纲核查、均值标准差与中位数四分位距描述统计';
  }
  return `${ANALYSIS_PLANS[q.analysis] || '主题归类编码'}（高频词特征提取与定性交叉印证）`;
}

/**
 * 从 `Questionnaire` 确定性生成符合第十七届独立附录标准的变量编码簿与构念操作化对照表。
 */
export function buildQuestionnaireCodebook(
  design: Questionnaire,
  options: QuestionnaireCodebookOptions = {},
): QuestionnaireCodebook {
  if (!design || typeof design !== 'object' || !Array.isArray(design.questions)) {
    throw new Error('问卷设计对象无效，无法生成变量编码簿。');
  }

  const skipCode = (options.systemOrSkipMissingCode ?? '-99').trim() || '-99';
  const refusalCode = (options.refusalMissingCode ?? '-98').trim() || '-98';

  let totalRedactions = 0;
  const cleanTitle = cleanCellText(design.title, '未命名调查问卷');
  totalRedactions += cleanTitle.redactions;

  const questionById = new Map<string, { index: number; question: DesignQuestion }>();
  design.questions.forEach((q, idx) => {
    questionById.set(q.id, { index: idx, question: q });
  });

  const constructMap = new Map<
    string,
    { variables: string[]; reverseVariables: string[] }
  >();

  const entries: CodebookVariableEntry[] = design.questions.map((q, index) => {
    const questionNumber = index + 1;
    const questionNumberLabel = `第 ${questionNumber} 题`;
    const varClean = cleanCellText(q.variable.trim() || `Q${questionNumber}`, `Q${questionNumber}`);
    const stemClean = cleanCellText(q.text.trim(), '题干待填写');
    totalRedactions += varClean.redactions + stemClean.redactions;

    const measurementScale = inferMeasurementScale(q);
    const domainInfo = formatValidCodingDomain(q);
    totalRedactions += domainInfo.redactions;

    const revInfo = formatReverseFormula(q);
    const missingCodeSpec = formatMissingCodeSpec(q, skipCode, refusalCode);
    const skipInfo = formatSkipCondition(q, questionById, skipCode);
    totalRedactions += skipInfo.redactions;

    let constructLabel = '单题观测指标';
    if (q.construct.trim()) {
      const cClean = cleanCellText(q.construct.trim(), '未命名潜变量');
      totalRedactions += cClean.redactions;
      constructLabel = cClean.text;
      if (q.type === 'likert') {
        const bucket = constructMap.get(constructLabel) ?? {
          variables: [],
          reverseVariables: [],
        };
        bucket.variables.push(varClean.text);
        if (q.reverse) bucket.reverseVariables.push(varClean.text);
        constructMap.set(constructLabel, bucket);
      }
    } else if (q.purpose === 'screening') {
      constructLabel = '样本甄别与纳排控制';
    } else if (q.purpose === 'background') {
      constructLabel = '人口学与背景控制特征';
    }

    const plannedStatisticalModel = inferPlannedStatisticalModel(q);

    return {
      questionNumber,
      questionNumberLabel,
      questionId: q.id,
      variable: varClean.text,
      stemSummary: stemClean.text.slice(0, 72),
      questionType: q.type,
      questionTypeLabel: QUESTION_TYPES[q.type],
      purpose: q.purpose,
      measurementScale,
      validCodingDomain: domainInfo.domain,
      reverse: q.type === 'likert' && q.reverse,
      reverseFormula: revInfo.formula,
      reverseFormulaDisplay: revInfo.display,
      missingCodeSpec,
      skipCondition: skipInfo.text,
      construct: constructLabel,
      plannedStatisticalModel,
    };
  });

  const constructs: CodebookConstructSummary[] = [...constructMap.entries()].map(
    ([construct, info]) => {
      const p = info.variables.length;
      const df = Math.trunc((p * (p - 3)) / 2);
      const cfaReadinessLabel =
        p >= 4
          ? `过识别（${p} 题，单因子 df = ${df}，满足独立 CFA 条件）`
          : p === 3
            ? '恰好识别（3 题，单因子 df = 0，可联立多因子 CFA）'
            : `欠识别（仅 ${p} 题，建议扩充至至少 3 题）`;
      return {
        construct,
        itemCount: p,
        variables: info.variables,
        reverseVariables: info.reverseVariables,
        degreesOfFreedom: df,
        cfaReadinessLabel,
      };
    },
  );

  const headers = [...CODEBOOK_HEADERS];
  const rows: string[][] = entries.map((e) => [
    e.questionNumberLabel,
    `${e.variable}（${e.stemSummary}）`,
    e.measurementScale,
    e.validCodingDomain,
    e.reverseFormulaDisplay,
    e.missingCodeSpec,
    e.skipCondition,
    e.construct,
    e.plannedStatisticalModel,
  ]);

  const likertCount = entries.filter((e) => e.questionType === 'likert').length;
  const reverseCount = entries.filter((e) => e.reverse).length;
  const conditionalCount = design.questions.filter((q) => q.condition !== null).length;
  const screeningCount = entries.filter((e) => e.purpose === 'screening').length;
  const backgroundCount = entries.filter((e) => e.purpose === 'background').length;

  const caption = `${cleanTitle.text}变量编码簿与构念操作化对照表`;
  const note =
    `注：本编码簿共登记 ${entries.length} 道题项（含量表题 ${likertCount} 道、反向计分题 ${reverseCount} 道、` +
    `条件跳题 ${conditionalCount} 道、潜变量构念 ${constructs.length} 个）。` +
    `统一缺失值编码约定：${skipCode} 表示条件跳题未触发或系统缺失，${refusalCode} 表示拒答或不确定缺失，` +
    `分析前须将 ${skipCode}/${refusalCode} 显式声明为缺失值且严禁算术均值硬插补；` +
    `所有标记反向计分的李克特题项均须在计算 Cronbach α 信度、因子载荷与合成维度均分前按 x' = (min + max) - x 完成反向重编码。`;

  const alignLine = `| ${headers.map((_, i) => (i <= 1 ? ':---' : ':---')).join(' | ')} |`;
  const markdownLines = [
    caption,
    '',
    `| ${headers.join(' | ')} |`,
    alignLine,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
    note,
  ];
  const markdownBooktabs = markdownLines.join('\n');

  const colSpec = 'llp{2.2cm}p{3.4cm}p{2.2cm}p{2.2cm}p{3.0cm}p{2.2cm}p{3.2cm}';
  const latexLines = [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{${escapeLatexCell(caption)}}`,
    `\\begin{tabular}{${colSpec}}`,
    '\\toprule',
    `${headers.map((h) => escapeLatexCell(h)).join(' & ')} \\\\`,
    '\\midrule',
    ...rows.map((r) => `${r.map((c) => escapeLatexCell(c)).join(' & ')} \\\\`),
    '\\bottomrule',
    '\\end{tabular}',
    `\\par\\smallskip\\footnotesize ${escapeLatexCell(note)}`,
    '\\end{table}',
  ];
  const latexBooktabs = latexLines.join('\n');

  const constructParagraph =
    constructs.length > 0
      ? `潜变量构念操作化核查显示，本问卷共设置 ${constructs.length} 个核心测量构念：` +
        constructs
          .map(
            (c) =>
              `${c.construct}（涵盖 ${c.variables.join('、')}，${c.cfaReadinessLabel}` +
              `${c.reverseVariables.length > 0 ? `，其中 ${c.reverseVariables.join('、')} 为反向计分题` : ''}）`,
          )
          .join('；') +
        '。'
      : '当前问卷以分类特征与单题观测指标为主，尚未划分多题潜变量构念；后续若引入结构方程或因子模型，每个潜变量构念应至少配置 3 道同量纲正向或已反向重编码量表题。';

  const blindSafeAppendixBlock = [
    `附录 调查问卷变量编码簿与构念操作化对照表`,
    '',
    `为保障实证数据清洗、潜变量合成与计量建模全链路可复现，遵循第十七届全国大学生市场调查与分析大赛正文与独立附录分卷规范及双盲匿名评审要求，特将《${cleanTitle.text}》全部 ${entries.length} 道题项的变量命名、测量尺度、有效编码域、反向重编码公式、缺失值编码（${skipCode}/${refusalCode}）与跳题触发逻辑汇编如下。凡涉及参赛院校、指导教师及受访者个人身份识别的字段均已执行前置盲审脱敏。`,
    '',
    constructParagraph,
    '',
    markdownBooktabs,
  ].join('\n');

  return {
    schema: QUESTIONNAIRE_CODEBOOK_SCHEMA,
    questionnaireTitle: cleanTitle.text,
    caption,
    headers,
    entries,
    rows,
    constructs,
    summary: {
      totalQuestions: entries.length,
      likertCount,
      reverseCount,
      conditionalCount,
      constructCount: constructs.length,
      screeningCount,
      backgroundCount,
      blindRedactionsCount: totalRedactions,
    },
    note,
    markdownBooktabs,
    latexBooktabs,
    blindSafeAppendixBlock,
  };
}

export function renderCodebookMarkdownBooktabs(
  designOrCodebook: Questionnaire | QuestionnaireCodebook,
): string {
  const cb =
    'schema' in designOrCodebook && designOrCodebook.schema === QUESTIONNAIRE_CODEBOOK_SCHEMA
      ? designOrCodebook
      : buildQuestionnaireCodebook(designOrCodebook);
  return cb.markdownBooktabs;
}

export function renderBlindSafeCodebookAppendix(
  designOrCodebook: Questionnaire | QuestionnaireCodebook,
): string {
  const cb =
    'schema' in designOrCodebook && designOrCodebook.schema === QUESTIONNAIRE_CODEBOOK_SCHEMA
      ? designOrCodebook
      : buildQuestionnaireCodebook(designOrCodebook);
  return cb.blindSafeAppendixBlock;
}
