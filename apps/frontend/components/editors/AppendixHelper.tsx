'use client';

import { useMemo, useState } from 'react';
import type { EditorContent, ReportSection } from '@/lib/editor-model';
import { MAIN_PAGE_LIMIT } from '@/lib/paper-layout';
import { QUESTION_TYPES, type Questionnaire } from '@/lib/questionnaire';
import {
  AI_USES,
  aiAppendix,
  dataAppendix,
  DEFAULT_AI_CHECKING,
  questionnaireAppendix,
  type AiUse,
} from '@/lib/report-appendices';
import { reportPart } from '@/lib/report-format';
import { normalizeAcademicPunctuation } from '@/lib/typography';
import styles from './AppendixHelper.module.css';

export type Edition17VolumeStatus = 'safe' | 'warning' | 'exceeded';

export type Edition17AppendixVolumeBudget = {
  mainPageLimit: number;
  mainSectionCount: number;
  mainChars: number;
  mainExhibitCount: number;
  mainFormulaCount: number;
  mainEstimatedPages: number;
  mainUsagePct: number;
  appendixSectionCount: number;
  appendixChars: number;
  appendixEstimatedPages: number;
  embeddedQuestionnaireItemsInMain: number;
  status: Edition17VolumeStatus;
  statusLabel: string;
  summaryText: string;
  splitAdvice: string;
};

export type BlindSafeAppendixKind = 'questionnaire' | 'cleaning_ledger' | 'ai_disclosure';

export type BlindSafeAppendixTemplateMeta = {
  kind: BlindSafeAppendixKind;
  node: 'appendix.questionnaire' | 'appendix.data' | 'appendix.ai';
  title: string;
  actionLabel: string;
  summary: string;
  checklist: readonly string[];
};

export const EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES: readonly BlindSafeAppendixTemplateMeta[] = [
  {
    kind: 'questionnaire',
    node: 'appendix.questionnaire',
    title: '调查问卷及跳答逻辑说明模板',
    actionLabel: '写入问卷与跳答说明模板',
    summary: '含中华人民共和国统计法匿名四要素卷首语、前置甄别筛选终止规则、条件跳答分支表与盲审脱敏说明。',
    checklist: [
      '卷首语交代调研目的、统计法保密条款、预计时长与自愿退出权利',
      '前置甄别题明确目标受访人群纳入与礼貌终止边界',
      '逐条列示条件跳答触发题号、互斥排他选项与量表极性锚点',
    ],
  },
  {
    kind: 'cleaning_ledger',
    node: 'appendix.data',
    title: '四阶数据清洗剔除台账与补充检验表模板',
    actionLabel: '写入四阶清洗台账模板',
    summary: '含完整性核查、最短时长与注意力核验、量表同行同分直线作答筛查、游程随机性检验及跨表分母对账。',
    checklist: [
      '四阶递进筛查逐级交代剔除口径与保留有效样本边界',
      '核查量表题组内标准差 SD = 0 的直线作答与入库序列游程检验 p > 0.05',
      '对齐全样本主分析与条件跳答子模块的有效样本分母差异',
    ],
  },
  {
    kind: 'ai_disclosure',
    node: 'appendix.ai',
    title: '智能辅助工具透明披露与一手数据人工核验声明模板',
    actionLabel: '写入盲审合规披露声明模板',
    summary: '严格遵循双盲评审匿名规范，划定辅助边界，严禁替代实地调查或虚构样本，落实双人逐表人工核验责任。',
    checklist: [
      '全文与附录执行双盲匿名脱敏，零院校院系与个人身份信息',
      '严禁以智能工具替代实地调查、模拟受访样本或编造统计检验值',
      '全部一手答卷清洗、统计量、图表与公式均经团队双人交叉复核',
    ],
  },
] as const;

const RAW_QUESTION_STEM_IN_MAIN_RE =
  /^\s*(?:Q\d{1,3}[.、．:：\s]|第\s*\d{1,2}\s*题[.、．:：\s]|\d{1,2}[.、．]\s*[^\n]{4,95}(?:[？?]|（(?:单选题|多选题|量表单题|量表题|填空题|数值题)）))/u;

const BLIND_SCHOOL_LEAK_RE =
  /[\u4e00-\u9fa5]{2,12}(?:大学(?!生)|学院|校区|教务处|团委|统计系|经济系)/gu;

function sanitizeBlindSafeText(raw: string): string {
  return normalizeAcademicPunctuation(raw).replace(BLIND_SCHOOL_LEAK_RE, '参赛调研团队');
}

function measureSectionVisibleChars(section: ReportSection): number {
  const blockProse = (section.blocks ?? [])
    .filter((b) => b.kind === 'paragraph' || b.kind === 'callout' || b.kind === 'citation')
    .map((b) => ('text' in b && typeof b.text === 'string' ? b.text : ''))
    .join('\n');
  const combined = `${section.body ?? ''}\n${blockProse}`
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\s+/gu, '');
  return combined.length;
}

function countEmbeddedQuestionnaireStems(section: ReportSection): number {
  const blockProse = (section.blocks ?? [])
    .filter((b) => b.kind === 'paragraph')
    .map((b) => ('text' in b && typeof b.text === 'string' ? b.text : ''))
    .join('\n');
  const lines = `${section.body ?? ''}\n${blockProse}`.split(/\r?\n/u);
  let hits = 0;
  for (const line of lines) {
    if (RAW_QUESTION_STEM_IN_MAIN_RE.test(line)) hits += 1;
  }
  return hits;
}

/**
 * 核算第十七届“正文不超过 65 页（含标题页、摘要页、目录页、正文与参考文献）+ 独立附录分卷单独提交”页数预算与合规状态。
 */
export function computeEdition17AppendixVolumeBudget(
  content: EditorContent,
): Edition17AppendixVolumeBudget {
  let mainSectionCount = 0;
  let mainChars = 0;
  let hasAbstract = false;
  let abstractChars = 0;
  let bodyAndRefChars = 0;
  let refSectionChars = 0;
  let mainExhibitCount = 0;
  let mainFormulaCount = 0;
  let appendixSectionCount = 0;
  let appendixChars = 0;
  let appendixExhibits = 0;
  let appendixFormulas = 0;
  let embeddedQuestionnaireItemsInMain = 0;

  for (const section of content.report ?? []) {
    const part = reportPart(section.title);
    const chars = measureSectionVisibleChars(section);
    const blocks = section.blocks ?? [];
    const exhibits = blocks.filter((b) => b.kind === 'chart' || b.kind === 'table').length;
    const formulas = blocks.filter((b) => b.kind === 'formula').length;

    if (part === 'appendix') {
      appendixSectionCount += 1;
      appendixChars += chars;
      appendixExhibits += exhibits;
      appendixFormulas += formulas;
    } else {
      mainSectionCount += 1;
      mainChars += chars;
      mainExhibitCount += exhibits;
      mainFormulaCount += formulas;
      if (part === 'abstract') {
        hasAbstract = true;
        abstractChars += chars;
      } else {
        if (part === 'references') refSectionChars += chars;
        bodyAndRefChars += chars;
        embeddedQuestionnaireItemsInMain += countEmbeddedQuestionnaireStems(section);
      }
    }
  }

  const structuredRefChars =
    refSectionChars === 0 ? (content.references?.length ?? 0) * 58 : 0;
  bodyAndRefChars += structuredRefChars;
  mainChars += structuredRefChars;

  const isMainEmpty =
    mainChars === 0 && mainExhibitCount === 0 && mainFormulaCount === 0;
  const frontMatterPages = isMainEmpty ? 0 : 2;
  const abstractPages = hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0;
  const bodyFlowPages =
    bodyAndRefChars / 1050 + mainExhibitCount * 0.32 + mainFormulaCount * 0.1;
  const mainEstimatedPages = isMainEmpty
    ? 1
    : Math.max(1, Math.ceil(frontMatterPages + abstractPages + bodyFlowPages));
  const mainUsagePct = Math.min(
    999,
    Math.round((mainEstimatedPages / MAIN_PAGE_LIMIT) * 100),
  );

  const appendixEstimatedPages =
    appendixSectionCount === 0
      ? 0
      : Math.max(
          1,
          Math.ceil(
            appendixChars / 1050 + appendixExhibits * 0.32 + appendixFormulas * 0.1,
          ),
        );

  let status: Edition17VolumeStatus = 'safe';
  let statusLabel = '正卷容量合规';
  if (mainEstimatedPages > MAIN_PAGE_LIMIT) {
    status = 'exceeded';
    statusLabel = '正卷超出上限';
  } else if (mainEstimatedPages >= 58) {
    status = 'warning';
    statusLabel = '正卷逼近上限';
  } else if (embeddedQuestionnaireItemsInMain >= 5) {
    status = 'warning';
    statusLabel = '正卷混入题项';
  }

  const summaryText = `主文档正文预估约 ${mainEstimatedPages} / ${MAIN_PAGE_LIMIT} 页（占上限 ${mainUsagePct}%，共 ${mainSectionCount} 节）；独立附录分卷共 ${appendixSectionCount} 节（预估约 ${appendixEstimatedPages} 页，分卷提交不计入正文上限）。`;

  let splitAdvice: string;
  if (status === 'exceeded') {
    splitAdvice = `当前主文档预估已超出第十七届正文 ${MAIN_PAGE_LIMIT} 页上限（约超 ${mainEstimatedPages - MAIN_PAGE_LIMIT} 页）。请将完整调查问卷、四阶数据清洗剔除台账、补充稳健性检验详表及智能辅助披露移入独立附录分卷导出。`;
  } else if (embeddedQuestionnaireItemsInMain >= 5) {
    splitAdvice = `检测到主文档正文章节内排入约 ${embeddedQuestionnaireItemsInMain} 道原始问卷题干。按第十七届排版规范，正文仅保留构念维度与信效度摘要表，完整问卷及跳答逻辑说明应移入独立附录一。`;
  } else if (mainEstimatedPages >= 58) {
    splitAdvice = `主文档预估页数已达 ${mainEstimatedPages} 页，逼近 ${MAIN_PAGE_LIMIT} 页红线。建议将次要列联详表、四阶清洗明细与访谈纪要拆入独立附录分卷，预留图表跨页排版余量。`;
  } else if (appendixSectionCount === 0) {
    splitAdvice = `当前尚未配置独立附录章节。建议补齐调查问卷及跳答逻辑说明、四阶数据清洗剔除台账、智能辅助工具透明披露三类独立附录，与主文档分卷提交。`;
  } else {
    splitAdvice = `正附分卷结构合规：主文档控制在 ${MAIN_PAGE_LIMIT} 页红线以内，完整调查问卷、四阶清洗台账与合规披露作为独立附录分卷单独计页。`;
  }

  return {
    mainPageLimit: MAIN_PAGE_LIMIT,
    mainSectionCount,
    mainChars,
    mainExhibitCount,
    mainFormulaCount,
    mainEstimatedPages,
    mainUsagePct,
    appendixSectionCount,
    appendixChars,
    appendixEstimatedPages,
    embeddedQuestionnaireItemsInMain,
    status,
    statusLabel,
    summaryText,
    splitAdvice,
  };
}

/**
 * 构建符合第十七届双盲评审规范的三大独立附录结构模板（零院校信息、零禁用括号、零工程黑话、零虚构统计量）。
 */
export function buildBlindSafeAppendixTemplate(
  kind: BlindSafeAppendixKind,
  content: EditorContent,
  questionnaire: Questionnaire | null,
): string[] {
  if (kind === 'questionnaire') {
    const qList = questionnaire?.questions ?? [];
    const totalCount = qList.length;
    const screeningItems = qList.filter((q) => q.purpose === 'screening');
    const likertItems = qList.filter((q) => q.type === 'likert');
    const routedLines: string[] = [];

    qList.forEach((q, idx) => {
      if (!q.condition) return;
      const parentIdx = qList.findIndex((p) => p.id === q.condition?.questionId);
      if (parentIdx < 0) return;
      const parent = qList[parentIdx];
      const triggerLabels = q.condition.codes
        .map((code) => parent.choices.find((c) => c.code === code)?.label ?? code)
        .join('或');
      routedLines.push(
        `（${routedLines.length + 1}）第 ${idx + 1} 题（${QUESTION_TYPES[q.type]}）受第 ${parentIdx + 1} 题触发：仅当受访者在第 ${parentIdx + 1} 题选择“${triggerLabels}”时展开作答，其余受访者自动跳过并记为结构性未适用缺失。`,
      );
    });

    const rawTitle = questionnaire?.title?.trim()
      ? sanitizeBlindSafeText(questionnaire.title.trim())
      : sanitizeBlindSafeText(content.report[0]?.title ?? '专项社会调查正式问卷');

    const overviewLine =
      totalCount > 0
        ? `1. 问卷模块构成：本正式问卷题名定为“${rawTitle}”，共设 ${totalCount} 道测量题项（含前置目标人群甄别题 ${screeningItems.length} 道、核心态度与体验量表题 ${likertItems.length} 道、条件跳答分支题 ${routedLines.length} 道及背景人口学特征题），按由浅入深、低敏到高敏的认知负荷顺序编排。`
        : '1. 问卷模块构成：本正式问卷由前置目标人群甄别模块、实际接触与行为特征模块、核心感知与态度量表模块、条件分流深描模块及背景人口学统计模块五部分组成，定稿前请逐项核对实际题号。';

    const routingSection =
      routedLines.length > 0
        ? routedLines
        : [
            '（1）前置甄别终止分支：首题核验受访者是否属于本研究界定的目标调查对象与地域范围，不符合纳入标准者系统礼貌致谢并终止作答，不计入初始有效回收基数。',
            '（2）经历分流跳答分支：针对具备实际使用经历与仅具认知了解但尚未使用的两类受访者设置条件跳答路由，无相关经历者自动跳过精细体验评价题组，并在清洗台账中标记为合理结构性跳过而非漏答缺失。',
          ];

    return [
      '一、盲审匿名卷首语与受访者知情同意规范说明',
      '尊敬的受访者：您好！我们是全国大学生市场调查与分析大赛参赛调研团队（按双盲评审规范隐去院校与个人署名）。本次调查旨在客观了解相关服务体验与真实需求，严格遵循中华人民共和国统计法关于公民个人信息与商业秘密保护的法定条款。问卷采用全匿名方式采集，不记录姓名、联系方式或精确定位，所得数据仅用于团体汇总统计分析；预计作答时长约 5 至 8 分钟，您在作答过程中享有随时自愿退出的权利。衷心感谢您的支持与配合！',
      '二、问卷题项结构与跳答逻辑分支核对说明',
      overviewLine,
      '2. 条件跳答与分流路由规则：',
      ...routingSection,
      '3. 量表锚点与排他互斥控制：核心多指标构念统一采用正向单维题干与对称等级锚点（1 代表最低认同或最低满意，最高分代表最高认同或最高满意），避免双重否定与一题多问；多选题末尾均配置逻辑互斥的排他选项，防止勾选冲突。',
    ].map(sanitizeBlindSafeText);
  }

  if (kind === 'cleaning_ledger') {
    const results = content.quality?.results ?? [];
    const nonFrameResults = results.filter((r) => r.method !== 'sampling-frame');
    const maxTotal = nonFrameResults.reduce((acc, r) => Math.max(acc, r.total || 0), 0);
    const primaryValidN = nonFrameResults.length > 0 ? nonFrameResults[0].n : 0;

    const ledgerScopeLine =
      nonFrameResults.length > 0
        ? `本台账与研究平台已登记的 ${nonFrameResults.length} 项统计分析记录实时对齐（登记记录最高初始样本行数为 ${maxTotal} 份，主分析模块有效样本量为 ${primaryValidN} 份；各细分方法实际有效样本分母以对应三线表标注为准）。`
        : '本台账用于完整记录从原始回收答卷到最终入库有效样本的四阶质控剔除轨迹（请在完成实测数据清洗后，按真实回收日志逐行核对各阶段剔除份数与保留比例）。';

    return [
      '一、四阶递进数据清洗剔除台账与质控准则',
      ledgerScopeLine,
      '1. 第一阶（目标边界与答卷完整性核查）：核验前置甄别题准入条件、核心构念题组整段漏答率及关键分组人口学变量完整性，剔除未达准入边界或中途强退导致主干指标缺失的无效记录。',
      '2. 第二阶（最短作答时长与隐蔽注意力核验筛查）：依据预调查实测阅读速率设定最短合理作答时长下限，并联合检验问卷中段嵌入的指定选项注意力核验题，剔除机械快刷与未审题乱填答卷。',
      '3. 第三阶（量表同行同分直线作答与逻辑一致性筛查）：逐份计算核心多指标李克特量表题组内的作答标准差，严格剔除题组内标准差 SD = 0 的全选同一分值直线作答样本，以及前后行为题项存在明显逻辑矛盾的失真记录。',
      '4. 第四阶（编码区间越界核查与入库序列随机性检验）：逐列核验离散编码与连续数值是否落在预设合法值域内；对清洗后入库的有效样本序列执行基于中位数的游程随机性检验，确认双侧渐近显著性满足 p > 0.05，排除同质受访者扎堆填答引致的序列自相关偏误。',
      '二、跨分析模块有效样本分母对账与补充稳健性检验说明',
      '1. 跨表样本分母对账规则：全样本描述统计、信效度检验与主回归模型统一以四阶清洗后的全量有效样本为分母；受条件跳答路由约束的专项体验题组，严格以触发该分支的实际子样本量为有效分母，并在各统计表表注中逐一标明。',
      '2. 补充稳健性检验安排：针对偏态分布或等级序数指标，附录同步保留非参数秩检验（如 Mann-Whitney U 检验、Kruskal-Wallis H 检验及 Spearman 秩相关）与异方差稳健标准误估计结果，与正文参数模型相互印证。',
    ].map(sanitizeBlindSafeText);
  }

  const blocks = (content.report ?? []).flatMap((s) => s.blocks ?? []);
  const chartCount = blocks.filter((b) => b.kind === 'chart').length;
  const tableCount = blocks.filter((b) => b.kind === 'table').length;
  const formulaCount = blocks.filter((b) => b.kind === 'formula').length;
  const deterministicSummary =
    chartCount + tableCount + formulaCount > 0
      ? `当前报告中的统计图 ${chartCount} 幅、三线统计表 ${tableCount} 张与数学公式 ${formulaCount} 个均由确定性统计与排版程序依据登记数据直接生成，未由生成式智能工具编写任何检验数值。`
      : '报告中全部统计图表与数学公式均依据真实登记的分析结果按确定性规则生成，未由生成式智能工具编写任何检验数值。';

  return [
    '一、双盲评审匿名合规与独立原创声明',
    '本参赛作品由调研团队独立设计、实地执行与撰写完成。全文正文、图表注释及独立附录均已严格执行全国双盲评审匿名核查，未出现任何参赛高校名称、院系标识、指导教师姓名、团队成员个人信息及可识别地域校际归属的敏感线索。',
    '二、智能辅助工具使用边界与透明披露说明',
    '在研究推进过程中，团队仅在公开学术文献线索归纳、部分段落书面语规范化润色及常规统计制图脚本语法排错等非核心辅助环节，有限参考通用生成式智能辅助工具（若团队全程未使用任何智能辅助工具，请在定稿时保留无辅助声明口径）；所有输入文本均经过脱敏处理，未上传任何一手原始微观答卷数据。',
    '三、严禁替代实地调查与严禁虚构样本刚性承诺',
    '本团队郑重声明：绝不以任何智能辅助工具替代真实线下走访、抽样框核验与线上问卷发放，绝未使用智能工具模拟生成虚拟受访者样本、填补缺失观测值、虚构深度访谈原话或捏造显著性水平与效应量指标。',
    '四、一手调查数据与统计检验结果人工逐项核验责任声明',
    `${deterministicSummary}报告呈现的全部初始回收量、四阶清洗留存量、信效度系数、回归参数、置信区间及政策测算分母，均基于真实采集的一手调查数据实算得出，并由两名以上团队成员对照原始统计输出底稿完成逐表、逐式交叉人工复核；本团队对全文数据真实性、方法适配性与结论严谨性承担全部学术责任。`,
  ].map(sanitizeBlindSafeText);
}

type Props = {
  /** Blueprint node of the selected appendix. */
  node: string;
  content: EditorContent;
  questionnaire: Questionnaire | null;
  disabled?: boolean;
  /** Appends the generated lines to the selected appendix; returns an error message or ''. */
  onWrite: (lines: string[], what: string) => string;
};

/** Drafts an appendix from what the platform holds: the questionnaire, the registered results, the author's AI-use answers. */
export default function AppendixHelper({
  node,
  content,
  questionnaire,
  disabled = false,
  onWrite,
}: Props) {
  const [answer, setAnswer] = useState<AiUse>({
    used: false,
    tools: '',
    uses: [],
    sections: '',
    checking: DEFAULT_AI_CHECKING,
  });
  const [problem, setProblem] = useState('');
  const [previewKind, setPreviewKind] = useState<BlindSafeAppendixKind | null>(null);

  const volumeBudget = useMemo(
    () => computeEdition17AppendixVolumeBudget(content),
    [content],
  );

  const write = (make: () => string[], what: string) => {
    try {
      setProblem(onWrite(make(), what));
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const results = content.quality?.results.length ?? 0;

  let body: React.ReactNode;
  if (node === 'appendix.questionnaire') {
    body = (
      <>
        <p>
          {questionnaire
            ? `“${questionnaire.title || '未命名问卷'}”共 ${questionnaire.questions.length} 题。写入卷首语与全部题目、选项和跳答说明，或补充盲审合规跳答逻辑说明模板。`
            : '在“问卷设计”中完成问卷后可一键写入问卷全文；也可先写入盲审合规调查问卷及跳答逻辑说明结构模板。'}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={disabled || !questionnaire?.questions.length}
            onClick={() => write(() => questionnaireAppendix(questionnaire!), '问卷全文')}
          >
            写入问卷全文
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              write(
                () => buildBlindSafeAppendixTemplate('questionnaire', content, questionnaire),
                '调查问卷及跳答逻辑说明模板',
              )
            }
          >
            写入问卷与跳答说明模板
          </button>
        </div>
      </>
    );
  } else if (node === 'appendix.data') {
    body = (
      <>
        <p>
          {results
            ? `根据已登记的 ${results} 项分析结果，写入每项的数据来源、方法、有效样本、筛选范围、缺失编码与质控记录，或补充四阶数据清洗剔除台账模板。`
            : '在数据分析中登记结果后可生成数据与处理说明；也可先写入标准四阶数据清洗剔除台账与补充检验表结构模板。'}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={disabled || !results}
            onClick={() => write(() => dataAppendix(content), '数据处理说明')}
          >
            生成数据处理说明
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              write(
                () => buildBlindSafeAppendixTemplate('cleaning_ledger', content, questionnaire),
                '四阶数据清洗剔除台账与补充检验表模板',
              )
            }
          >
            写入四阶清洗台账模板
          </button>
        </div>
      </>
    );
  } else if (node === 'appendix.ai') {
    body = (
      <>
        <p>
          如实说明是否使用、在哪些环节使用了生成式人工智能工具；平台按规则生成的图表与公式会单独注明，亦可一键写入双盲合规透明披露与人工核验声明模板。
        </p>
        <fieldset className={styles.choice} disabled={disabled}>
          <label>
            <input
              type="radio"
              checked={!answer.used}
              onChange={() => setAnswer({ ...answer, used: false })}
            />
            未使用生成式人工智能工具
          </label>
          <label>
            <input
              type="radio"
              checked={answer.used}
              onChange={() => setAnswer({ ...answer, used: true })}
            />
            使用了
          </label>
        </fieldset>
        {answer.used && (
          <div className={styles.form}>
            <label className={styles.wide}>
              工具与版本
              <input
                disabled={disabled}
                value={answer.tools}
                placeholder="如：通用文本生成工具 4.0（网页版）"
                onChange={(e) => setAnswer({ ...answer, tools: e.target.value })}
              />
            </label>
            <fieldset className={styles.uses} disabled={disabled}>
              <legend>用途</legend>
              {AI_USES.map((use) => (
                <label key={use}>
                  <input
                    type="checkbox"
                    checked={answer.uses.includes(use)}
                    onChange={(e) =>
                      setAnswer({
                        ...answer,
                        uses: e.target.checked
                          ? [...answer.uses, use]
                          : answer.uses.filter((u) => u !== use),
                      })
                    }
                  />
                  {use}
                </label>
              ))}
            </fieldset>
            <label className={styles.wide}>
              涉及的章节
              <input
                disabled={disabled}
                value={answer.sections}
                placeholder="如：第一章文献综述、第四章文字润色"
                onChange={(e) => setAnswer({ ...answer, sections: e.target.value })}
              />
            </label>
            <label className={styles.wide}>
              人工核验方式
              <textarea
                disabled={disabled}
                rows={3}
                value={answer.checking}
                onChange={(e) => setAnswer({ ...answer, checking: e.target.value })}
              />
            </label>
          </div>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={disabled}
            onClick={() => write(() => aiAppendix(answer, content), '智能辅助使用说明')}
          >
            写入使用说明
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              write(
                () => buildBlindSafeAppendixTemplate('ai_disclosure', content, questionnaire),
                '智能辅助工具透明披露与一手数据人工核验声明模板',
              )
            }
          >
            写入盲审合规披露声明模板
          </button>
        </div>
      </>
    );
  } else {
    return null;
  }

  const badgeToneStyle =
    volumeBudget.status === 'exceeded'
      ? {
          color: 'var(--wb-risk)',
          borderColor: 'var(--wb-risk)',
          background: 'var(--wb-surface)',
        }
      : volumeBudget.status === 'warning'
        ? {
            color: 'var(--wb-gold-text)',
            borderColor: 'var(--wb-gold-line)',
            background: 'var(--wb-gold-soft)',
          }
        : {
            color: 'var(--wb-accent)',
            borderColor: 'var(--wb-line-strong)',
            background: 'var(--wb-surface)',
          };

  const previewLines = previewKind
    ? buildBlindSafeAppendixTemplate(previewKind, content, questionnaire)
    : null;

  return (
    <section className={styles.helper} aria-label="附录生成">
      <div
        role="region"
        aria-label="第十七届正文65页上限与独立分卷附录合规核查"
        style={{
          display: 'grid',
          gap: '6px',
          padding: '8px 10px',
          borderRadius: '6px',
          border: '1px solid var(--wb-line)',
          background: 'var(--wb-surface)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <strong style={{ fontSize: '12px' }}>
            第十七届正文 65 页上限与独立分卷附录合规核查
          </strong>
          <span
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              borderRadius: '999px',
              border: '1px solid',
              fontVariantNumeric: 'tabular-nums',
              ...badgeToneStyle,
            }}
          >
            {volumeBudget.statusLabel} · 正文约 {volumeBudget.mainEstimatedPages} /{' '}
            {volumeBudget.mainPageLimit} 页（{volumeBudget.mainUsagePct}%） · 独立附录{' '}
            {volumeBudget.appendixSectionCount} 节（约 {volumeBudget.appendixEstimatedPages} 页）
          </span>
        </div>
        <p style={{ fontSize: '12px', lineHeight: 1.6 }}>{volumeBudget.splitAdvice}</p>
      </div>

      <strong>从已有材料生成</strong>
      {body}

      <details
        style={{
          borderTop: '1px solid var(--wb-line)',
          paddingTop: '8px',
          fontSize: '12px',
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          三大独立附录盲审规范模板速览与一键预览
        </summary>
        <div style={{ display: 'grid', gap: '8px', marginTop: '8px' }}>
          {EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES.map((tpl) => (
            <div
              key={tpl.kind}
              style={{
                display: 'grid',
                gap: '4px',
                padding: '8px 10px',
                borderRadius: '6px',
                border: '1px solid var(--wb-line)',
                background: 'var(--wb-surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                }}
              >
                <strong style={{ fontSize: '12px' }}>{tpl.title}</strong>
                <div className={styles.actions}>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewKind((cur) => (cur === tpl.kind ? null : tpl.kind))
                    }
                  >
                    {previewKind === tpl.kind ? '收起预览' : '预览模板全文'}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      write(
                        () => buildBlindSafeAppendixTemplate(tpl.kind, content, questionnaire),
                        tpl.title,
                      )
                    }
                  >
                    追加至当前附录节
                  </button>
                </div>
              </div>
              <p style={{ fontSize: '12px' }}>{tpl.summary}</p>
            </div>
          ))}
          {previewLines && (
            <div
              role="region"
              aria-label="盲审合规附录模板全文预览"
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                border: '1px solid var(--wb-line-strong)',
                background: 'var(--wb-solid)',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.7,
                color: 'var(--wb-text)',
              }}
            >
              {previewLines.join('\n')}
            </div>
          )}
        </div>
      </details>

      {problem && (
        <p className={styles.problem} role="status">
          {problem}
        </p>
      )}
    </section>
  );
}
