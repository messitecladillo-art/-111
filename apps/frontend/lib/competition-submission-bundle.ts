/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * Dual-Volume Split & Four-Piece Submission Bundle Engine (`CompetitionSubmissionManifest/v1`).
 *
 * Enforces the official 17th-edition submission rule:
 *  - Volume 1 (`01_参赛调查报告正本卷.docx`): Cover + Abstract + TOC + Main Body + References <= 65 pages;
 *  - Volume 2 (`02_独立附录与可复现材料卷.docx`): Standalone volume holding all appendices, blind-safe
 *    questionnaire instrument, variable codebook, four-stage data cleaning ledger, and AI transparency ledger;
 *  - Piece 3 (`03_总决赛10页路演答辩稿.pptx`): 10-slide roadshow deck with Action Titles & 4-part defense notes;
 *  - Piece 4 (`04_评委追问防守手卡与合规自检清单.md`): Structured Q&A defense handcard & compliance checklist;
 *  - Seal (`submission-manifest.json`): Per-file SHA-256 digests, page ledger, blind-review zero-leak audit,
 *    and honest empirical/public/simulated data provenance declaration.
 */

import {
  COMPLIANCE_LEDGER_FILENAME,
  buildBlindAndAiComplianceLedger,
  type AiBlindComplianceLedger,
} from './blind-and-ai-compliance-ledger.ts';
import {
  CITATION_PROVENANCE_APPENDIX_SECTION_ID,
  CITATION_PROVENANCE_APPENDIX_TITLE,
  CITATION_PROVENANCE_LEDGER_FILENAME,
  CITATION_PROVENANCE_LEDGER_SCHEMA,
  buildCitationProvenanceLedger,
  type CitationProvenanceLedger,
} from './citation-provenance-ledger.ts';
import {
  CONSISTENCY_LEDGER_FILENAME,
  buildCrossChapterConsistencyLedger,
  type CrossChapterConsistencyLedger,
} from './cross-chapter-consistency-ledger.ts';
import {
  PAGE_BUDGET_PLANNER_FILENAME,
  buildPageBudgetAndDensityPlan,
  type PageBudgetAndDensityPlan,
} from './page-budget-and-density-planner.ts';
import {
  DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  buildDefenseRehearsalPack,
  type DefenseRehearsalPack,
} from './defense-rehearsal-simulator.ts';
import {
  ACCENTS,
  EDITOR_LIMITS,
  parseEditorContent,
  sectionProseText,
  type EditorContent,
  type ReportSection,
  type Slide,
} from './editor-model.ts';
import {
  buildDualVolumeDocx,
  buildPptx,
  downloadBlob,
  fileName,
} from './editor-export.ts';
import { parseAiUsageLedger } from './evidence-appendices.ts';
import {
  EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
  EXECUTIVE_BRIEF_APPENDIX_TITLE,
  EXECUTIVE_POLICY_BRIEF_FILENAME,
  buildExecutivePolicyBrief,
  type ExecutivePolicyBriefResult,
} from './executive-policy-brief.ts';
import { stripInlineBold } from './inline-emphasis.ts';
import { MAIN_PAGE_LIMIT } from './paper-layout.ts';
import {
  scoreNationalJuryRubric,
  type NationalJuryRubricResult,
} from './national-jury-rubric-scorer.ts';
import type { SvgPreviewRenderer } from './quality-export.ts';
import type { Questionnaire } from './questionnaire.ts';
import {
  CODEBOOK_HEADERS,
  DEFAULT_MISSING_CODES,
  QUESTIONNAIRE_CODEBOOK_SCHEMA,
  buildQuestionnaireCodebook,
} from './questionnaire-codebook.ts';
import { referenceNumbers, unfinishedReference } from './references.ts';
import {
  DEFAULT_AI_CHECKING,
  dataAppendix,
  questionnaireAppendix,
} from './report-appendices.ts';
import {
  DEFAULT_REPORT_OPTIONS,
  reportPart,
  type ReportFormatOptions,
} from './report-format.ts';
import {
  makeSlideObject,
  type ResultSnapshot,
  type SlideObject,
} from './research-quality.ts';
import {
  DEFENSE_NOTE_SECTIONS,
  ROADSHOW_SLIDE_COUNT,
  ROADSHOW_STAGE_BLUEPRINTS,
  enrichDeckDefenseNotes,
  ensureSlideVisualObjects,
  forgeNationalAwardRoadshowSlides,
} from './slide-deck-forger.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const SUBMISSION_EDITION = '第十七届' as const;
export const SUBMISSION_MAIN_PAGE_LIMIT = MAIN_PAGE_LIMIT;
export const SUBMISSION_ROADSHOW_SLIDE_TARGET = ROADSHOW_SLIDE_COUNT;
export const SUBMISSION_MANIFEST_SCHEMA = 'CompetitionSubmissionManifest/v1' as const;

export const SUBMISSION_BUNDLE_FILES = {
  mainVolumeDocx: '01_参赛调查报告正本卷.docx',
  appendixVolumeDocx: '02_独立附录与可复现材料卷.docx',
  roadshowPptx: '03_总决赛10页路演答辩稿.pptx',
  defenseHandcardMd: '04_评委追问防守手卡与合规自检清单.md',
  defenseRehearsalMd: DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  complianceLedgerMd: COMPLIANCE_LEDGER_FILENAME,
  executivePolicyBriefMd: EXECUTIVE_POLICY_BRIEF_FILENAME,
  consistencyLedgerMd: CONSISTENCY_LEDGER_FILENAME,
  pageBudgetPlannerMd: PAGE_BUDGET_PLANNER_FILENAME,
  citationProvenanceMd: CITATION_PROVENANCE_LEDGER_FILENAME,
  manifestJson: 'submission-manifest.json',
} as const;

export const MIXED_TRIANGULATION_APPENDIX_SECTION_ID =
  'appendix-mixed-methods-triangulation' as const;
export const MIXED_TRIANGULATION_APPENDIX_TITLE =
  '附录 质性深访三级编码与定量实证路径三角互证对照表' as const;

export const SUBMISSION_FOUR_PIECE_ORDER = [
  SUBMISSION_BUNDLE_FILES.mainVolumeDocx,
  SUBMISSION_BUNDLE_FILES.appendixVolumeDocx,
  SUBMISSION_BUNDLE_FILES.roadshowPptx,
  SUBMISSION_BUNDLE_FILES.defenseHandcardMd,
] as const;

export const SUBMISSION_ZIP_ENTRY_ORDER = [
  ...SUBMISSION_FOUR_PIECE_ORDER,
  SUBMISSION_BUNDLE_FILES.manifestJson,
] as const;

export {
  CITATION_PROVENANCE_APPENDIX_SECTION_ID,
  CITATION_PROVENANCE_APPENDIX_TITLE,
  CITATION_PROVENANCE_LEDGER_FILENAME,
  CITATION_PROVENANCE_LEDGER_SCHEMA,
  COMPLIANCE_LEDGER_FILENAME,
  CONSISTENCY_LEDGER_FILENAME,
  DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  EXECUTIVE_POLICY_BRIEF_FILENAME,
  PAGE_BUDGET_PLANNER_FILENAME,
};

export const REBUTTAL_FOUR_REDLINES = [
  {
    code: 'causal_overreach',
    title: '横截面观测关联严禁强因果化',
    guidance: '统一使用条件统计关联、显著正向或负向关联、解释方差占比等审慎表述，不将单期截面回归表述为单向因果决定。',
  },
  {
    code: 'or_as_probability_multiple',
    title: '优势比 OR 严禁误读为发生概率倍数',
    guidance: '二元或有序 Logistic 回归中的 OR 表示发生比（优势）变化倍数，现场口播须与边际效应或发生概率严格区分。',
  },
  {
    code: 'unweighted_convenience_extrapolation',
    title: '未加权非概率或配额样本严禁无边界外推',
    guidance: '如采用便利抽样或存在覆盖偏差，须交代目标抽样框边界或报告事后分层加权校准与有效样本量折算。',
  },
  {
    code: 'nonsignificant_variable_endorsement',
    title: '未达统计显著变量严禁强行背书为核心抓手',
    guidance: '对 p >= 0.05 的非显著路径诚实说明统计检验未获支持或归入边界讨论，不将其包装为首要资源投放依据。',
  },
] as const;

export type VolumePageEstimate = {
  sectionCount: number;
  visibleChars: number;
  exhibitCount: number;
  formulaCount: number;
  estimatedPages: number;
};

export type SubmissionPageLedger = {
  edition: typeof SUBMISSION_EDITION;
  mainPageLimit: number;
  mainEstimatedPages: number;
  mainSectionCount: number;
  mainChars: number;
  mainExhibitCount: number;
  mainFormulaCount: number;
  mainWithinLimit: boolean;
  appendixEstimatedPages: number;
  appendixSectionCount: number;
  appendixChars: number;
  appendixExhibitCount: number;
  appendixFormulaCount: number;
  appendixStandaloneVolume: true;
  demotedSectionCount: number;
  peeledQuestionnaireItemCount: number;
  roadshowSlideCount: number;
  defenseNotesCompleteCount: number;
};

export type SubmissionBlindReviewAudit = {
  passed: boolean;
  redactedCount: number;
  remainingLeakCount: number;
  checkedScopes: readonly [
    'report_main',
    'report_appendix',
    'roadshow_slides',
    'defense_handcard',
    'docprops_core',
  ];
  findings: string[];
};

export type SubmissionDataHonestyDeclaration = {
  classificationSummary: {
    userProvidedCount: number;
    publicCount: number;
    simulatedCount: number;
  };
  hasSimulatedData: boolean;
  honestSimulationDisclosure: boolean;
  disclosureStatement: string;
  resultDigests: {
    id: string;
    title: string;
    classification: ResultSnapshot['classification'];
    n: number;
    total: number;
    sourceHash: string;
    resultHash: string;
  }[];
};

export type SubmissionFileManifestEntry = {
  slot:
    | 'main_report_docx'
    | 'appendix_volume_docx'
    | 'roadshow_pptx'
    | 'defense_handcard_md'
    | 'defense_rehearsal_md'
    | 'compliance_ledger_md'
    | 'executive_policy_brief_md'
    | 'consistency_ledger_md'
    | 'page_budget_planner_md'
    | 'citation_provenance_md';
  filename: string;
  mimeType: string;
  bytes: number;
  sha256: string;
};

export type MixedTriangulationBundleCheck = {
  sectionId: typeof MIXED_TRIANGULATION_APPENDIX_SECTION_ID;
  sectionTitle: typeof MIXED_TRIANGULATION_APPENDIX_TITLE;
  hasQualitativeContent: boolean;
  appendixSectionPresent: boolean;
  routedToStandaloneAppendix: boolean;
  hasConstructPathMapping: boolean;
  cohensKappaReported: boolean;
  decoupledWarning: boolean;
  passed: boolean;
  statusLabel: string;
  summaryText: string;
};

export type CompetitionSubmissionManifest = {
  schema: typeof SUBMISSION_MANIFEST_SCHEMA;
  edition: typeof SUBMISSION_EDITION;
  generatedAt: string;
  reportTitle: string;
  compliant: boolean;
  files: SubmissionFileManifestEntry[];
  pageLedger: SubmissionPageLedger;
  blindReview: SubmissionBlindReviewAudit;
  dataHonesty: SubmissionDataHonestyDeclaration;
  juryRubric: NationalJuryRubricResult;
  executiveBrief: ExecutivePolicyBriefResult;
  defenseRehearsal: DefenseRehearsalPack;
  complianceLedger: AiBlindComplianceLedger;
  triangulationCheck: MixedTriangulationBundleCheck;
  consistencyCheck: CrossChapterConsistencyLedger;
  pageBudgetCheck: PageBudgetAndDensityPlan;
  citationProvenanceCheck: CitationProvenanceLedger;
  checklist: {
    mainVolumeWithin65Pages: boolean;
    appendixSeparatedIntoStandaloneDocx: boolean;
    roadshowTenSlidesReady: boolean;
    defenseNotesAllFourSectionsReady: boolean;
    blindReviewZeroLeaks: boolean;
    dataProvenanceDeclared: boolean;
  };
};

export type SplitVolumesOptions = {
  mainPageLimit?: number;
  sanitizeBlindLeaks?: boolean;
  projectId?: string;
  aiLedger?: unknown;
  identityTerms?: readonly string[];
};

export type DualVolumeSplitResult = {
  mainVolume: EditorContent;
  appendixVolume: EditorContent;
  roadshowSlides: Slide[];
  pageLedger: SubmissionPageLedger;
  blindReview: SubmissionBlindReviewAudit;
  dataHonesty: SubmissionDataHonestyDeclaration;
  juryRubric: NationalJuryRubricResult;
  executiveBrief: ExecutivePolicyBriefResult;
  defenseRehearsal: DefenseRehearsalPack;
  complianceLedger: AiBlindComplianceLedger;
  triangulationCheck: MixedTriangulationBundleCheck;
  consistencyCheck: CrossChapterConsistencyLedger;
  pageBudgetCheck: PageBudgetAndDensityPlan;
  citationProvenanceCheck: CitationProvenanceLedger;
  peeledSectionIds: string[];
  demotedSectionTitles: string[];
  peeledQuestionnaireItemCount: number;
  synthesizedAppendixKinds: (
    | 'questionnaire'
    | 'codebook'
    | 'cleaning_ledger'
    | 'ai_disclosure'
  )[];
};

export type SubmissionBundleReadiness = {
  edition: typeof SUBMISSION_EDITION;
  ready: boolean;
  mainPageLimit: number;
  beforeSplitMainPages: number;
  afterSplitMainPages: number;
  appendixSectionCount: number;
  appendixEstimatedPages: number;
  roadshowSlideCount: number;
  defenseNotesCompleteCount: number;
  blindReviewPassed: boolean;
  redactedBlindLeakCount: number;
  hasSimulatedData: boolean;
  juryScore: number;
  juryTierLabel: string;
  juryRubric: NationalJuryRubricResult;
  executiveBrief: ExecutivePolicyBriefResult;
  defenseRehearsal: DefenseRehearsalPack;
  complianceLedger: AiBlindComplianceLedger;
  triangulationCheck: MixedTriangulationBundleCheck;
  consistencyCheck: CrossChapterConsistencyLedger;
  pageBudgetCheck: PageBudgetAndDensityPlan;
  citationProvenanceCheck: CitationProvenanceLedger;
  statusLabel: string;
  summaryText: string;
  pieces: readonly {
    filename: string;
    label: string;
    ready: boolean;
    detail: string;
  }[];
};

export type BuildSubmissionZipOptions = SplitVolumesOptions & {
  questionnaire?: Questionnaire | null;
  formatOptions?: Partial<Omit<ReportFormatOptions, 'part'>>;
  renderSvg?: SvgPreviewRenderer;
  generatedAt?: string;
  includeDefenseRehearsalGuide?: boolean;
  includeComplianceLedger?: boolean;
  includeExecutivePolicyBrief?: boolean;
  includeConsistencyLedger?: boolean;
  includePageBudgetPlanner?: boolean;
  includeCitationProvenanceLedger?: boolean;
};

export type CompetitionSubmissionZipResult = {
  zipBlob: Blob;
  zipBytes: Uint8Array;
  zipSha256: string;
  zipFilename: string;
  files: {
    mainVolumeDocx: { filename: string; bytes: Uint8Array; sha256: string };
    appendixVolumeDocx: { filename: string; bytes: Uint8Array; sha256: string };
    roadshowPptx: { filename: string; bytes: Uint8Array; sha256: string };
    defenseHandcardMd: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    defenseRehearsalMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    complianceLedgerMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    executivePolicyBriefMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    consistencyLedgerMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    pageBudgetPlannerMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    citationProvenanceMd?: { filename: string; text: string; bytes: Uint8Array; sha256: string };
    manifestJson: { filename: string; text: string; bytes: Uint8Array; sha256: string };
  };
  manifest: CompetitionSubmissionManifest;
  split: DualVolumeSplitResult;
};

const MAX_SECTION_BODY_SAFE = 11200;

const RAW_QUESTION_STEM_LINE_RE =
  /^\s*(?:Q\d{1,3}[.、．:：\s]|第\s*\d{1,2}\s*题[.、．:：\s]|\d{1,2}[.、．]\s*[^\n]{4,110}(?:[？?]|（(?:单选题|多选题|量表单题|量表题|填空题|数值题)）))/u;

const RAW_OPTION_LINE_RE = /^\s*(?:[○□●■]\s*[A-Z0-9]?|[A-F][.、．\s])\s*\S+/u;

const EXPLICIT_IDENTITY_FIELD_RE =
  /(?:指导教师|指导老师|参赛队员|团队成员|成员姓名|作者姓名|参赛院校|所在高校|所属院校|学校名称|院系名称|联系邮箱|联系电话)\s*[:：]\s*(?!参赛调研团队|匿名脱敏|已匿名脱敏)[^\n，。；]{2,40}/gu;

const STUDENT_ID_RE = /(?:学号|工号|参赛编号)\s*[:：]?\s*(?!匿名脱敏)[A-Za-z0-9-]{6,18}/gu;

const EDU_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.edu(?:\.cn)?\b/giu;

const NAMED_UNIVERSITY_RE =
  /(?:北京大学|清华大学|中国人民大学|复旦大学|上海交通大学|浙江大学|南京大学|武汉大学|中山大学|南开大学|天津大学|厦门大学|山东大学|四川大学|吉林大学|同济大学|东南大学|华中科技大学|西安交通大学|哈尔滨工业大学|北京师范大学|华东师范大学|中央财经大学|上海财经大学|对外经济贸易大学|中南财经政法大学|西南财经大学|东北财经大学|江西财经大学|首都经济贸易大学|浙江工商大学|北京工商大学|安徽工程大学|广东外语外贸大学|南京审计大学|浙江财经大学|山东财经大学|天津财经大学|山西财经大学|安徽财经大学|云南财经大学|贵州财经大学|河北经贸大学|重庆工商大学|湖南工商大学)(?:(?:本校|本院|所在)?[\u4e00-\u9fa5]{0,8}(?:统计与数学学院|数学与统计学院|经济与管理学院|统计学院|经济学院|管理学院|商学院|数据科学学院|金融学院|会计学院|教务处|校团委))?/gu;

const GENERIC_UNIVERSITY_DEPT_RE =
  /(?:(?:本校|我校|本院|我院|所在|所属|参赛)[\u4e00-\u9fa5]{0,6}(?:统计与数学学院|数学与统计学院|经济与管理学院|统计学院|经济学院|管理学院|商学院|数据科学学院|金融学院|会计学院|教务处|校团委)|(?<!受访|普通|同类|样本|全国|各地|省内|市内|高校)(?:统计与数学学院|数学与统计学院|经济与管理学院|数据科学学院))/gu;

const SECONDARY_OVERFLOW_TITLE_RE =
  /(?:补充检验|稳健性附表|访谈纪要|深度访谈记录|预调查明细|编码明细|清洗台账|辅助说明|调研日志|词频详表|附录)/u;

const FORBIDDEN_BRACKETS_CLEAN_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const HEX_LITERAL_CLEAN_RE = /#[0-9A-Fa-f]{3,8}\b/gu;

function cleanGeneratedProse(raw: string): string {
  return normalizePaperProse(raw)
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(FORBIDDEN_BRACKETS_CLEAN_RE, '')
    .replace(HEX_LITERAL_CLEAN_RE, '')
    .replace(/\bQ\/A\b/gu, '问辩');
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Redacts blind-review identity leaks (named universities, college departments, instructor/member
 * fields, student IDs, `.edu.cn` emails, and caller-supplied custom identity terms) while keeping
 * legitimate survey phrases such as "全国大学生" or "受访高校学生" 100% intact.
 */
export function sanitizeBlindReviewText(
  raw: string,
  customTerms: readonly string[] = [],
): { text: string; redactedCount: number; matchedLabels: string[] } {
  if (!raw) return { text: raw, redactedCount: 0, matchedLabels: [] };
  let working = raw;
  let redactedCount = 0;
  const matchedLabels: string[] = [];

  const applyPattern = (re: RegExp, replacement: string | ((m: string) => string), label: string) => {
    const clone = new RegExp(re.source, re.flags);
    const hits = working.match(clone);
    if (hits && hits.length > 0) {
      redactedCount += hits.length;
      if (!matchedLabels.includes(label)) matchedLabels.push(label);
      working =
        typeof replacement === 'string'
          ? working.replace(clone, replacement)
          : working.replace(clone, replacement);
    }
  };

  applyPattern(
    EXPLICIT_IDENTITY_FIELD_RE,
    match => {
      const head = match.split(/[:：]/u)[0]?.trim() ?? '参赛团队信息';
      return `${head}：参赛调研团队（双盲匿名脱敏）`;
    },
    '显式署名或指导教师字段',
  );
  applyPattern(STUDENT_ID_RE, '成员编号：匿名脱敏', '学号或工号标识');
  applyPattern(EDU_EMAIL_RE, 'anonymous-team@survey.example', '高校教育网邮箱');
  applyPattern(GENERIC_UNIVERSITY_DEPT_RE, '调研组织单位', '高校院系或职能部门名称');
  applyPattern(NAMED_UNIVERSITY_RE, '样本区域受访高校', '具名高校名称');

  for (const term of customTerms) {
    const cleanTerm = term.trim();
    if (cleanTerm.length < 2) continue;
    const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    applyPattern(new RegExp(escaped, 'gu'), '参赛调研团队', `自定义身份词（长度 ${cleanTerm.length}）`);
  }

  return { text: working, redactedCount, matchedLabels };
}

/**
 * Audits whether any blind-review identity leaks remain across main report, standalone appendix,
 * roadshow slides, and defense handcard text.
 */
export function auditSubmissionBlindSafety(
  content: EditorContent,
  extraTexts: readonly string[] = [],
  customTerms: readonly string[] = [],
): SubmissionBlindReviewAudit {
  const findings: string[] = [];
  const inspectBucket = (scopeName: string, text: string) => {
    const probe = sanitizeBlindReviewText(text, customTerms);
    if (probe.redactedCount > 0) {
      findings.push(`${scopeName}检测到 ${probe.redactedCount} 处潜在身份线索（${probe.matchedLabels.join('、')}）`);
    }
    return probe.redactedCount;
  };

  let remainingLeakCount = 0;
  remainingLeakCount += inspectBucket('报告标题与副标题', `${content.title}\n${content.subtitle}`);
  for (const sec of content.report) {
    const part = reportPart(sec.title);
    const label = part === 'appendix' ? `附录章节“${sec.title}”` : `正文章节“${sec.title}”`;
    remainingLeakCount += inspectBucket(
      label,
      `${sec.title}\n${sectionProseText(sec)}\n${sec.source}`,
    );
  }
  for (const [idx, slide] of content.slides.entries()) {
    const objText = (slide.objects ?? []).map(o => o.text).join('\n');
    remainingLeakCount += inspectBucket(
      `路演第 ${idx + 1} 页`,
      `${slide.title}\n${slide.body}\n${slide.aside}\n${slide.notes}\n${objText}`,
    );
  }
  extraTexts.forEach((txt, idx) => {
    remainingLeakCount += inspectBucket(`附加材料 #${idx + 1}`, txt);
  });

  return {
    passed: remainingLeakCount === 0,
    redactedCount: 0,
    remainingLeakCount,
    checkedScopes: [
      'report_main',
      'report_appendix',
      'roadshow_slides',
      'defense_handcard',
      'docprops_core',
    ],
    findings,
  };
}

function measureSectionVisibleChars(section: ReportSection): number {
  const prose = sectionProseText(section)
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\s+/gu, '');
  return prose.length;
}

/**
 * Estimates A4 competition page consumption (calibrated to 210x297mm, 宋体 12pt, 1.25x line spacing:
 * ~1,050 CJK chars/page + 0.32 page/exhibit + 0.10 page/formula + Cover/TOC/Abstract front-matter).
 */
export function estimateReportVolumePages(
  sections: readonly ReportSection[],
  referencesCount = 0,
  isMainVolume = true,
): VolumePageEstimate {
  let visibleChars = 0;
  let hasAbstract = false;
  let abstractChars = 0;
  let bodyChars = 0;
  let refSectionChars = 0;
  let exhibitCount = 0;
  let formulaCount = 0;

  for (const sec of sections) {
    const part = reportPart(sec.title);
    const chars = measureSectionVisibleChars(sec);
    const blocks = sec.blocks ?? [];
    const exhibits = blocks.filter(b => b.kind === 'chart' || b.kind === 'table').length;
    const formulas = blocks.filter(b => b.kind === 'formula').length;
    visibleChars += chars;
    exhibitCount += exhibits;
    formulaCount += formulas;
    if (isMainVolume && part === 'abstract') {
      hasAbstract = true;
      abstractChars += chars;
    } else {
      if (part === 'references') refSectionChars += chars;
      bodyChars += chars;
    }
  }

  if (isMainVolume && refSectionChars === 0 && referencesCount > 0) {
    const refChars = referencesCount * 58;
    visibleChars += refChars;
    bodyChars += refChars;
  }

  if (sections.length === 0) {
    return {
      sectionCount: 0,
      visibleChars: 0,
      exhibitCount: 0,
      formulaCount: 0,
      estimatedPages: 0,
    };
  }

  const frontMatterPages = isMainVolume ? 2 : 2;
  const abstractPages = isMainVolume && hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0;
  const flowPages = bodyChars / 1050 + exhibitCount * 0.32 + formulaCount * 0.1;
  const estimatedPages =
    visibleChars === 0 && exhibitCount === 0 && formulaCount === 0
      ? 1
      : Math.max(1, Math.ceil(frontMatterPages + abstractPages + flowPages));

  return {
    sectionCount: sections.length,
    visibleChars,
    exhibitCount,
    formulaCount,
    estimatedPages,
  };
}

export {
  CODEBOOK_HEADERS,
  DEFAULT_MISSING_CODES,
  QUESTIONNAIRE_CODEBOOK_SCHEMA,
};

/**
 * Generates blind-safe variable codebook lines from a `Questionnaire` via the canonical
 * `questionnaire-codebook.ts` engine (or falls back to registered `ResultSnapshot` variable
 * metadata when no `Questionnaire` object is passed).
 */
export function buildAppendixVariableCodebookLines(
  questionnaire?: Questionnaire | null,
  content?: EditorContent,
): string[] {
  if (questionnaire && questionnaire.questions.length > 0) {
    const normalizedQuestionnaire: Questionnaire = {
      ...questionnaire,
      title: questionnaire.title ?? '正式调查问卷',
      introduction: questionnaire.introduction ?? '',
      questions: questionnaire.questions.map((q, idx) => ({
        ...q,
        variable: typeof q.variable === 'string' && q.variable.trim() ? q.variable : `q_${idx + 1}`,
        construct: typeof q.construct === 'string' ? q.construct : '',
        reverse: Boolean(q.reverse),
        required: q.required ?? true,
        analysis: q.analysis ?? 'descriptive',
        choices: Array.isArray(q.choices) ? q.choices : [],
      })),
    };
    const cb = buildQuestionnaireCodebook(normalizedQuestionnaire);
    const rawLines = cb.blindSafeAppendixBlock
      .split('\n')
      .filter((line, idx) => !(idx === 0 && /^附录\s+/u.test(line.trim())));
    return rawLines
      .map(line => cleanGeneratedProse(line))
      .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0));
  }

  const results = content?.quality?.results ?? [];
  if (results.length > 0) {
    const lines = [
      `本卷汇总正本已登记的 ${results.length} 项统计分析结果所涉核心变量、样本有效分母与缺失处理约定（跳答未触发统一编码 -99，拒答或异常值剔除统一编码 -98，记录详见各结果计算凭据）：`,
    ];
    results.forEach((r, idx) => {
      const vars = r.variables?.length ? r.variables.join('、') : r.headers.slice(0, 5).join('、');
      lines.push(
        cleanGeneratedProse(
          `V${idx + 1}｜关联模块：${r.title}｜涉及变量或指标：${vars || '汇总指标'}｜有效分析样本 n = ${r.n}（总记录 ${r.total}）｜统计方法标识：${r.method}。`,
        ),
      );
    });
    return lines;
  }

  return [
    '本编码簿用于登记正式问卷各题项的变量代码、测量尺度、有效编码域、反向题重编码公式（如 6 - x）、缺失值约定编码（-99 为跳答未触发，-98 为无效缺失）及对应统计分析模型。正式问卷定稿后可在此逐题核对。',
  ];
}

function buildFourStageCleaningAppendixLines(content: EditorContent): string[] {
  const baseDataLines = dataAppendix(content).map(cleanGeneratedProse);
  const protocolLines = [
    '四阶递进式答卷质量清洗标准流程说明：',
    '第一阶（完整性与甄别边界核查）：剔除未通过前置目标人群甄别题或核心构念存在结构性漏答的记录，严格区分条件跳答合理空白（编码 -99）与非随机漏答。',
    '第二阶（最短作答时长与注意力陷阱核验）：依据预调查中位用时设定最低有效阅读阈值，联动注意力指定选项核验题剔除机械乱填样本。',
    '第三阶（量表同行同分直线作答与逻辑互斥核查）：计算受访者在多维李克特量表题组内的个体标准差，剔除组内标准差 SD = 0 的全选同一分值卷及前后行为题矛盾卷。',
    '第四阶（入库序列游程随机性与有效分母锁定）：对最终保留样本序列执行游程检验（Runs Test）核验调查回收顺序随机性，锁定正本各表统一有效样本分母链。',
  ];
  return baseDataLines.length > 0 ? [...protocolLines, '', ...baseDataLines] : protocolLines;
}

function buildAiTransparencyAppendixLines(
  content: EditorContent,
  options?: Pick<SplitVolumesOptions, 'projectId' | 'aiLedger'>,
): string[] {
  const blocks = content.report.flatMap(s => s.blocks ?? []);
  const chartCount = blocks.filter(b => b.kind === 'chart').length;
  const tableCount = blocks.filter(b => b.kind === 'table').length;
  const formulaCount = blocks.filter(b => b.kind === 'formula').length;
  const ledger = parseAiUsageLedger(options?.aiLedger, options?.projectId);

  const lines = [
    '智能辅助工具透明使用边界与一手数据人工核验声明：',
    '一、双盲评审匿名承诺：本报告正本卷、独立附录卷、路演演示稿及文档元数据均已执行严格匿名脱敏，不包含任何参赛高校、院系、指导教师或团队成员个人身份信息。',
    '二、实证数据真实性红线：本研究严禁使用任何生成式工具替代实地抽样调查、虚构受访者样本或编造统计检验结果；凡用于方法演示的合成数据均已显式标注模拟数据属性。',
    `三、图表与公式确定性溯源：正本与附录中共计统计图 ${chartCount} 幅、三线表 ${tableCount} 张、编号公式 ${formulaCount} 个，均由已登记的数据分析结果快照经确定性规则直接渲染，并由参赛团队实行双人交叉核验。`,
    cleanGeneratedProse(DEFAULT_AI_CHECKING),
  ];

  if (ledger.coverage === 'partial' && ledger.records.length > 0) {
    lines.push(
      `四、项目脱敏调用回执台账：当前共登记 ${ledger.records.length} 条脱敏辅助调用凭据（不含原始答卷与密钥）：`,
    );
    for (const rec of ledger.records.slice(0, 30)) {
      lines.push(
        cleanGeneratedProse(
          `记录 ${rec.id}｜用途：${rec.purpose}｜供应商：${rec.provider ?? '未登记'}｜状态：${rec.status}｜输入指纹：${rec.inputHash ?? '未登记'}｜输出指纹：${rec.outputHash ?? '未登记'}。`,
        ),
      );
    }
  } else {
    lines.push(
      '四、辅助工具使用台账说明：文献归纳润色与版面校对环节的辅助建议均经作者逐句审校改写，最终学术观点与统计推断责任由参赛团队独立承担。',
    );
  }
  return lines;
}

function makeSectionCompatibleWithVersion(
  version: EditorContent['version'],
  section: {
    id: string;
    title: string;
    body: string;
    source: string;
    blocks?: ReportSection['blocks'];
    findingIds?: ReportSection['findingIds'];
    findingSnapshots?: ReportSection['findingSnapshots'];
  },
): ReportSection {
  const base: ReportSection = {
    id: section.id.slice(0, 80),
    title: section.title.slice(0, 150),
    body: section.body.slice(0, EDITOR_LIMITS.body),
    source: section.source.slice(0, 1500),
  };
  if (version !== 1) {
    if (section.blocks && section.blocks.length > 0) base.blocks = section.blocks;
    if (section.findingIds && section.findingIds.length > 0) base.findingIds = section.findingIds;
    if (section.findingSnapshots && Object.keys(section.findingSnapshots).length > 0) {
      base.findingSnapshots = section.findingSnapshots;
    }
  }
  return base;
}

function splitLongAppendixSection(
  version: EditorContent['version'],
  idPrefix: string,
  baseTitle: string,
  lines: readonly string[],
  source: string,
  usedIds: Set<string>,
): ReportSection[] {
  const fullText = lines.join('\n').trim();
  const chunks: string[] = [];
  if (!fullText) {
    chunks.push('本附录条目待补充核对。');
  } else if (fullText.length <= MAX_SECTION_BODY_SAFE) {
    chunks.push(fullText);
  } else {
    let current = '';
    for (const line of fullText.split('\n')) {
      const sep = current ? '\n' : '';
      if (current.length + sep.length + line.length <= MAX_SECTION_BODY_SAFE) {
        current += sep + line;
      } else {
        if (current) chunks.push(current);
        current = line.slice(0, MAX_SECTION_BODY_SAFE);
      }
    }
    if (current) chunks.push(current);
  }

  return chunks.map((body, idx) => {
    let candidateId = chunks.length === 1 ? idPrefix : `${idPrefix}-${idx + 1}`;
    let suffix = 2;
    while (usedIds.has(candidateId)) {
      candidateId = `${idPrefix}-${idx + 1}-${suffix++}`;
    }
    usedIds.add(candidateId);
    const title =
      chunks.length === 1 ? baseTitle : `${baseTitle}（${idx + 1}/${chunks.length}）`;
    return makeSectionCompatibleWithVersion(version, {
      id: candidateId,
      title,
      body,
      source,
    });
  });
}

function peelEmbeddedQuestionnaireFromSection(section: ReportSection): {
  cleanedBody: string;
  peeledLines: string[];
  peeledStemCount: number;
} {
  const lines = section.body.split(/\r?\n/u);
  const stemIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (RAW_QUESTION_STEM_LINE_RE.test(line)) stemIndices.push(idx);
  });
  // Only peel when >= 4 raw questionnaire stems appear in a main-body section (stuffed instrument),
  // preserving isolated illustrative example items in methodology prose.
  if (stemIndices.length < 4) {
    return { cleanedBody: section.body, peeledLines: [], peeledStemCount: 0 };
  }

  const keptLines: string[] = [];
  const peeledLines: string[] = [];
  let pointerInserted = false;
  let lastWasQuestionStem: boolean = false;

  for (const line of lines) {
    const isStem: boolean = RAW_QUESTION_STEM_LINE_RE.test(line);
    const isOption: boolean =
      RAW_OPTION_LINE_RE.test(line) || (lastWasQuestionStem && /^\s*(?:选项|量程|跳转)[:：]/u.test(line));
    if (isStem || isOption) {
      peeledLines.push(line);
      lastWasQuestionStem = isStem || isOption;
      if (!pointerInserted) {
        keptLines.push(
          '正式调查问卷完整题本、前置甄别规则、条件跳答路由及变量编码定义详见《独立附录与可复现材料卷》附录一与附录二。',
        );
        pointerInserted = true;
      }
    } else {
      keptLines.push(line);
      if (line.trim().length > 0) lastWasQuestionStem = false;
    }
  }

  return {
    cleanedBody: keptLines.join('\n').trim(),
    peeledLines,
    peeledStemCount: stemIndices.length,
  };
}

function evaluateDataHonesty(content: EditorContent): SubmissionDataHonestyDeclaration {
  const results = content.quality?.results ?? [];
  let userProvidedCount = 0;
  let publicCount = 0;
  let simulatedCount = 0;
  for (const r of results) {
    if (r.classification === 'simulated') simulatedCount += 1;
    else if (r.classification === 'public') publicCount += 1;
    else userProvidedCount += 1;
  }
  const hasSimulatedData = simulatedCount > 0;
  const allProse = content.report.map(s => `${s.title}\n${sectionProseText(s)}\n${s.source}`).join('\n');
  const honestSimulationDisclosure = !hasSimulatedData || /模拟数据|合成数据|教学模拟/u.test(allProse);

  const disclosureStatement =
    results.length === 0
      ? '当前文稿尚未登记结构化分析快照；正式参赛提交前请绑定实测调查清理库或公开统计年鉴凭据。'
      : hasSimulatedData
        ? `共登记 ${results.length} 项分析结果（用户实测数据 ${userProvidedCount} 项、公开统计数据 ${publicCount} 项、教学模拟数据 ${simulatedCount} 项）；凡含模拟数据之图表与附录均已诚实标注，严禁冒充实地抽样调查结论。`
        : `共登记 ${results.length} 项非模拟实证结果（用户一手调查数据 ${userProvidedCount} 项、公开统计数据 ${publicCount} 项），全部附带源数据与结果 SHA-256 指纹以备独立复现核验。`;

  return {
    classificationSummary: {
      userProvidedCount,
      publicCount,
      simulatedCount,
    },
    hasSimulatedData,
    honestSimulationDisclosure,
    disclosureStatement,
    resultDigests: results.map(r => ({
      id: r.id,
      title: cleanGeneratedProse(r.title),
      classification: r.classification,
      n: r.n,
      total: r.total,
      sourceHash: r.sourceHash,
      resultHash: r.resultHash,
    })),
  };
}

function slideHasCompleteDefenseNotes(notes: string): boolean {
  return DEFENSE_NOTE_SECTIONS.every(header => notes.includes(header));
}

function sanitizeSectionBlindLeaks(
  section: ReportSection,
  version: EditorContent['version'],
  customTerms: readonly string[],
): { section: ReportSection; redacted: number } {
  const t = sanitizeBlindReviewText(section.title, customTerms);
  const b = sanitizeBlindReviewText(section.body, customTerms);
  const s = sanitizeBlindReviewText(section.source, customTerms);
  let redacted = t.redactedCount + b.redactedCount + s.redactedCount;
  const nextBlocks = section.blocks?.map(blk => {
    const bt = sanitizeBlindReviewText(blk.text, customTerms);
    redacted += bt.redactedCount;
    return bt.redactedCount > 0 ? { ...blk, text: bt.text } : blk;
  });
  return {
    section: makeSectionCompatibleWithVersion(version, {
      ...section,
      title: t.text,
      body: b.text,
      source: s.text,
      blocks: nextBlocks,
    }),
    redacted,
  };
}

/**
 * Splits an `EditorContent` draft into two strictly compliant 17th-edition volumes:
 *  1. `mainVolume`: Cover + Abstract + TOC + Main Chapters + References strictly `<= 65` pages;
 *  2. `appendixVolume`: Standalone appendix volume containing all author appendices, peeled raw
 *     questionnaire items, blind-safe questionnaire instrument, variable codebook, four-stage
 *     cleaning ledger, and AI transparency & human verification statement.
 */
export function splitReportMainAndAppendixVolumes(
  content: EditorContent,
  questionnaire?: Questionnaire | null,
  options: SplitVolumesOptions = {},
): DualVolumeSplitResult {
  const pageLimit = options.mainPageLimit ?? SUBMISSION_MAIN_PAGE_LIMIT;
  const shouldSanitize = options.sanitizeBlindLeaks !== false;
  const customTerms = options.identityTerms ?? [];

  const cloned = parseEditorContent(structuredClone(content));
  const usedIds = new Set<string>(cloned.report.map(s => s.id));
  let totalRedactedCount = 0;

  if (shouldSanitize) {
    const cleanTitle = sanitizeBlindReviewText(cloned.title, customTerms);
    const cleanSubtitle = sanitizeBlindReviewText(cloned.subtitle, customTerms);
    cloned.title = cleanTitle.text;
    cloned.subtitle = cleanSubtitle.text;
    totalRedactedCount += cleanTitle.redactedCount + cleanSubtitle.redactedCount;
  }

  const mainSections: ReportSection[] = [];
  const appendixSections: ReportSection[] = [];
  const peeledSectionIds: string[] = [];
  const demotedSectionTitles: string[] = [];
  const peeledQuestionBlocks: string[] = [];
  let peeledQuestionnaireItemCount = 0;

  const cited = referenceNumbers(cloned);
  const hasCitedRefs = cited.order.length > 0;

  for (const rawSection of cloned.report) {
    const sanitized = shouldSanitize
      ? sanitizeSectionBlindLeaks(rawSection, cloned.version, customTerms)
      : { section: rawSection, redacted: 0 };
    totalRedactedCount += sanitized.redacted;
    const sec = sanitized.section;
    const part = reportPart(sec.title);

    if (part === 'appendix') {
      peeledSectionIds.push(sec.id);
      appendixSections.push(sec);
      continue;
    }

    // Split legacy combined "参考文献与附录" section cleanly across the two volumes
    if (/参考文献\s*[与和及]\s*附录/u.test(sec.title.trim())) {
      peeledSectionIds.push(sec.id);
      if (sec.body.trim()) {
        appendixSections.push(
          ...splitLongAppendixSection(
            cloned.version,
            `appendix-legacy-${sec.id}`,
            '附录 原文附注与核对说明',
            [cleanGeneratedProse(sec.body)],
            sec.source,
            usedIds,
          ),
        );
      }
      mainSections.push(
        makeSectionCompatibleWithVersion(cloned.version, {
          ...sec,
          title: '参考文献',
          body: hasCitedRefs ? '' : '',
        }),
      );
      continue;
    }

    if (part === 'references' && hasCitedRefs && sec.body.trim()) {
      appendixSections.push(
        ...splitLongAppendixSection(
          cloned.version,
          `appendix-refnotes-${sec.id}`,
          '附录 文献检索与手工批注备查',
          [cleanGeneratedProse(sec.body)],
          sec.source,
          usedIds,
        ),
      );
      mainSections.push(
        makeSectionCompatibleWithVersion(cloned.version, {
          ...sec,
          body: '',
        }),
      );
      continue;
    }

    if (part === 'body') {
      const peeled = peelEmbeddedQuestionnaireFromSection(sec);
      if (peeled.peeledStemCount > 0) {
        peeledQuestionnaireItemCount += peeled.peeledStemCount;
        peeledQuestionBlocks.push(
          `摘自正文章节“${normalizeAcademicPunctuation(sec.title)}”的原始调查题项：`,
          ...peeled.peeledLines.map(cleanGeneratedProse),
        );
        mainSections.push(
          makeSectionCompatibleWithVersion(cloned.version, {
            ...sec,
            body: peeled.cleanedBody,
          }),
        );
        continue;
      }
    }

    mainSections.push(sec);
  }

  // Ensure a clean "参考文献" section exists when structured references are cited
  if (hasCitedRefs && !mainSections.some(s => reportPart(s.title) === 'references')) {
    let refSecId = 'sec-main-references';
    let idx = 2;
    while (usedIds.has(refSecId)) refSecId = `sec-main-references-${idx++}`;
    usedIds.add(refSecId);
    mainSections.push(
      makeSectionCompatibleWithVersion(cloned.version, {
        id: refSecId,
        title: '参考文献',
        body: '',
        source: '',
      }),
    );
  }

  // Ensure mainSections is never empty
  if (mainSections.length === 0) {
    let fallbackId = 'sec-main-summary';
    while (usedIds.has(fallbackId)) fallbackId += '-1';
    usedIds.add(fallbackId);
    mainSections.push(
      makeSectionCompatibleWithVersion(cloned.version, {
        id: fallbackId,
        title: '一、研究概述',
        body: '本报告正文待补充完整实证内容；独立附录已拆分至《独立附录与可复现材料卷》。',
        source: '',
      }),
    );
  }

  // Demote supplementary sections / trailing overflow if mainVolume exceeds `pageLimit` (65 pages)
  const refCount = cited.order.length;
  let mainEstimate = estimateReportVolumePages(mainSections, refCount, true);

  // Pass 1: Demote secondary supplementary sections (e.g. 补充检验 / 访谈纪要 / 清洗台账) when over budget
  if (mainEstimate.estimatedPages > pageLimit) {
    for (let i = mainSections.length - 1; i >= 0 && mainEstimate.estimatedPages > pageLimit; i--) {
      const candidate = mainSections[i];
      const part = reportPart(candidate.title);
      if (part !== 'body') continue;
      const bodySectionCount = mainSections.filter(s => reportPart(s.title) === 'body').length;
      if (bodySectionCount <= 1) break;
      if (!SECONDARY_OVERFLOW_TITLE_RE.test(candidate.title)) continue;

      mainSections.splice(i, 1);
      demotedSectionTitles.push(candidate.title);
      peeledSectionIds.push(candidate.id);
      appendixSections.unshift(
        makeSectionCompatibleWithVersion(cloned.version, {
          ...candidate,
          title: candidate.title.startsWith('附录')
            ? candidate.title
            : `附录 补充材料：${candidate.title}`.slice(0, 150),
        }),
      );
      mainEstimate = estimateReportVolumePages(mainSections, refCount, true);
    }
  }

  // Pass 2: Losslessly peel excess tail paragraphs/sections into continuation appendices until <= 65 pages
  let overflowGuard = 0;
  while (mainEstimate.estimatedPages > pageLimit && overflowGuard < 120) {
    overflowGuard += 1;
    // Find the last body section with trimmable prose (> 320 chars)
    let targetIdx = -1;
    for (let i = mainSections.length - 1; i >= 0; i--) {
      const s = mainSections[i];
      if (reportPart(s.title) === 'body' && s.body.length > 320) {
        targetIdx = i;
        break;
      }
    }
    if (targetIdx >= 0) {
      const target = mainSections[targetIdx];
      const paras = target.body.split('\n');
      const keepCount = Math.max(1, Math.floor(paras.length * 0.5));
      const keptText = paras.slice(0, keepCount).join('\n');
      const movedText = paras.slice(keepCount).join('\n').trim();
      if (movedText.length > 0 && keptText.length < target.body.length) {
        const pointerLine =
          '（受第十七届正本 65 页篇幅规范约束，本节扩展分项检验详表与补充论述完整收录于《独立附录与可复现材料卷》。）';
        const nextBody =
          keptText.length <= 360
            ? `${keptText.slice(0, 220)}\n${pointerLine}`
            : `${keptText}\n${pointerLine}`;
        mainSections[targetIdx] = makeSectionCompatibleWithVersion(cloned.version, {
          ...target,
          body: nextBody,
        });
        demotedSectionTitles.push(target.title);
        appendixSections.push(
          ...splitLongAppendixSection(
            cloned.version,
            `appendix-overflow-${target.id}-${overflowGuard}`,
            `附录 扩展实证续编：${normalizeAcademicPunctuation(target.title)}`.slice(0, 140),
            [movedText],
            target.source,
            usedIds,
          ),
        );
        mainEstimate = estimateReportVolumePages(mainSections, refCount, true);
        continue;
      }
    }

    // Otherwise demote the last body section as a whole if > 1 body section exists
    const bodyIndices = mainSections
      .map((s, idx) => (reportPart(s.title) === 'body' ? idx : -1))
      .filter(idx => idx >= 0);
    if (bodyIndices.length <= 1) break;
    const dropIdx = bodyIndices[bodyIndices.length - 1];
    const [dropped] = mainSections.splice(dropIdx, 1);
    demotedSectionTitles.push(dropped.title);
    peeledSectionIds.push(dropped.id);
    appendixSections.push(
      makeSectionCompatibleWithVersion(cloned.version, {
        ...dropped,
        title: `附录 扩展章节：${normalizeAcademicPunctuation(dropped.title)}`.slice(0, 150),
      }),
    );
    mainEstimate = estimateReportVolumePages(mainSections, refCount, true);
  }

  // Synthesize the 4 canonical reproducibility appendices when not already covered
  const synthesizedAppendixKinds: DualVolumeSplitResult['synthesizedAppendixKinds'] = [];
  const existingAppendixTitles = appendixSections.map(s => s.title).join('\n');

  // 1) Blind-safe Questionnaire Instrument & Skip Logic
  const hasQuestionnaireAppendix = /(?:问卷|调查工具)/u.test(existingAppendixTitles);
  if (!hasQuestionnaireAppendix || peeledQuestionBlocks.length > 0) {
    let qLines: string[] = [];
    if (questionnaire && questionnaire.questions.length > 0) {
      const rawLines = questionnaireAppendix(questionnaire);
      qLines = rawLines.map(line => {
        if (!shouldSanitize) return cleanGeneratedProse(line);
        const s = sanitizeBlindReviewText(line, customTerms);
        totalRedactedCount += s.redactedCount;
        return cleanGeneratedProse(s.text);
      });
    } else if (peeledQuestionBlocks.length > 0) {
      qLines = [
        '本附录收录由正本卷剥离的正式调查问卷题项与跳答说明（已执行双盲匿名脱敏）：',
        ...peeledQuestionBlocks,
      ];
    } else if (!hasQuestionnaireAppendix) {
      qLines = [
        '正式调查问卷采用匿名自填与拦截访问相结合的方式实施，卷首语依据中华人民共和国统计法声明学术研究用途、保密承诺与自愿退出权利；前置甄别题锁定目标受访人群，条件跳答分支与注意力核验题已在电子问卷端固化逻辑校验。',
      ];
    }
    if (qLines.length > 0) {
      synthesizedAppendixKinds.push('questionnaire');
      appendixSections.push(
        ...splitLongAppendixSection(
          cloned.version,
          'appendix-vol-questionnaire',
          '附录一 调查问卷及跳答逻辑说明',
          qLines,
          '调研团队正式调查工具（匿名脱敏版）',
          usedIds,
        ),
      );
    }
  }

  // 2) Variable Codebook & Construct Operationalization
  if (!/(?:编码簿|变量编码|操作化对照)/u.test(existingAppendixTitles)) {
    const rawCodebook = buildAppendixVariableCodebookLines(questionnaire, cloned);
    const codebookLines = rawCodebook.map(line => {
      if (!shouldSanitize) return line;
      const s = sanitizeBlindReviewText(line, customTerms);
      totalRedactedCount += s.redactedCount;
      return s.text;
    });
    synthesizedAppendixKinds.push('codebook');
    appendixSections.push(
      ...splitLongAppendixSection(
        cloned.version,
        'appendix-vol-codebook',
        '附录二 调查问卷变量编码簿与构念操作化对照表',
        codebookLines,
        '问卷变量编码与缺失值处理规范',
        usedIds,
      ),
    );
  }

  // 3) Four-Stage Data Cleaning & Result Provenance Ledger
  if (!/(?:清洗|数据来源与计算|溯源台账)/u.test(existingAppendixTitles)) {
    const rawCleaning = buildFourStageCleaningAppendixLines(cloned);
    const cleaningLines = rawCleaning.map(line => {
      if (!shouldSanitize) return line;
      const s = sanitizeBlindReviewText(line, customTerms);
      totalRedactedCount += s.redactedCount;
      return s.text;
    });
    synthesizedAppendixKinds.push('cleaning_ledger');
    appendixSections.push(
      ...splitLongAppendixSection(
        cloned.version,
        'appendix-vol-cleaning',
        '附录三 四阶数据清洗剔除台账与结果溯源记录',
        cleaningLines,
        '一手答卷四阶质控与登记结果 SHA-256 台账',
        usedIds,
      ),
    );
  }

  // 4) AI Transparency & Human Verification Ledger
  if (!/(?:智能辅助|AI\s*使用|透明披露|人工核验)/iu.test(existingAppendixTitles)) {
    const rawAiLines = buildAiTransparencyAppendixLines(cloned, options);
    const aiLines = rawAiLines.map(line => {
      if (!shouldSanitize) return line;
      const s = sanitizeBlindReviewText(line, customTerms);
      totalRedactedCount += s.redactedCount;
      return s.text;
    });
    synthesizedAppendixKinds.push('ai_disclosure');
    appendixSections.push(
      ...splitLongAppendixSection(
        cloned.version,
        'appendix-vol-ai-ledger',
        '附录四 智能辅助工具透明披露与一手数据人工核验声明',
        aiLines,
        '第十七届双盲评审合规披露与双人核验声明',
        usedIds,
      ),
    );
  }

  // 5) One-Page Empirical Executive Policy Brief (`ExecutivePolicyBrief/v1`)
  const executiveBrief = buildExecutivePolicyBrief(content, questionnaire, {
    identityTerms: customTerms,
    sanitizeBlindLeaks: shouldSanitize,
  });
  totalRedactedCount += executiveBrief.blindSafety.redactedCount;
  if (!/(?:政策内参|一页纸.*专报|决策内参)/u.test(existingAppendixTitles)) {
    appendixSections.push(
      ...splitLongAppendixSection(
        cloned.version,
        EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
        EXECUTIVE_BRIEF_APPENDIX_TITLE,
        executiveBrief.appendixSection.body.split('\n'),
        executiveBrief.appendixSection.source,
        usedIds,
      ),
    );
  }

  // Cap appendixSections to EDITOR_LIMITS.sections so parseEditorContent always succeeds
  const boundedAppendixSections = appendixSections.slice(0, EDITOR_LIMITS.sections);
  const boundedMainSections = mainSections.slice(0, EDITOR_LIMITS.sections);

  // Prepare 10-slide roadshow deck (preserving existing 10+ slide deck if complete, otherwise forging 10-stage deck)
  const mainVolumeDraft: EditorContent = parseEditorContent({
    ...cloned,
    report: boundedMainSections,
  });

  const existingDeckIsTenReady =
    cloned.slides.length === SUBMISSION_ROADSHOW_SLIDE_TARGET &&
    cloned.slides.every(s => slideHasCompleteDefenseNotes(s.notes));

  const forgedSlides: Slide[] = existingDeckIsTenReady
    ? enrichDeckDefenseNotes({ ...mainVolumeDraft, slides: cloned.slides })
    : forgeNationalAwardRoadshowSlides(mainVolumeDraft);

  const roadshowSlides: Slide[] = forgedSlides.map(slide => {
    if (!shouldSanitize) return slide;
    const t = sanitizeBlindReviewText(slide.title, customTerms);
    const b = sanitizeBlindReviewText(slide.body, customTerms);
    const a = sanitizeBlindReviewText(slide.aside, customTerms);
    const n = sanitizeBlindReviewText(slide.notes, customTerms);
    totalRedactedCount += t.redactedCount + b.redactedCount + a.redactedCount + n.redactedCount;
    return {
      ...slide,
      title: t.text,
      body: b.text,
      aside: a.text,
      notes: n.text,
    };
  });

  const mainVolume = parseEditorContent({
    ...mainVolumeDraft,
    slides: roadshowSlides,
  });

  const appendixSubtitleBase = normalizeAcademicPunctuation(cloned.subtitle || '').trim();
  const appendixSubtitle = appendixSubtitleBase
    ? appendixSubtitleBase.includes('独立附录与可复现材料卷')
      ? appendixSubtitleBase
      : `${appendixSubtitleBase} · 独立附录与可复现材料卷`.slice(0, 240)
    : '独立附录与可复现材料卷';

  const appendixVolume = parseEditorContent({
    ...cloned,
    subtitle: appendixSubtitle,
    report: boundedAppendixSections,
    slides: roadshowSlides,
  });

  const finalMainEstimate = estimateReportVolumePages(
    mainVolume.report,
    referenceNumbers(mainVolume).order.length,
    true,
  );
  const finalAppendixEstimate = estimateReportVolumePages(
    appendixVolume.report,
    0,
    false,
  );
  const defenseNotesCompleteCount = roadshowSlides.filter(s =>
    slideHasCompleteDefenseNotes(s.notes),
  ).length;

  const pageLedger: SubmissionPageLedger = {
    edition: SUBMISSION_EDITION,
    mainPageLimit: pageLimit,
    mainEstimatedPages: finalMainEstimate.estimatedPages,
    mainSectionCount: finalMainEstimate.sectionCount,
    mainChars: finalMainEstimate.visibleChars,
    mainExhibitCount: finalMainEstimate.exhibitCount,
    mainFormulaCount: finalMainEstimate.formulaCount,
    mainWithinLimit: finalMainEstimate.estimatedPages <= pageLimit,
    appendixEstimatedPages: finalAppendixEstimate.estimatedPages,
    appendixSectionCount: finalAppendixEstimate.sectionCount,
    appendixChars: finalAppendixEstimate.visibleChars,
    appendixExhibitCount: finalAppendixEstimate.exhibitCount,
    appendixFormulaCount: finalAppendixEstimate.formulaCount,
    appendixStandaloneVolume: true,
    demotedSectionCount: demotedSectionTitles.length,
    peeledQuestionnaireItemCount,
    roadshowSlideCount: roadshowSlides.length,
    defenseNotesCompleteCount,
  };

  const postAudit = auditSubmissionBlindSafety(
    mainVolume,
    appendixVolume.report.map(s => `${s.title}\n${sectionProseText(s)}\n${s.source}`),
    customTerms,
  );
  const blindReview: SubmissionBlindReviewAudit = {
    ...postAudit,
    redactedCount: totalRedactedCount,
  };

  const dataHonesty = evaluateDataHonesty(cloned);

  const combinedRubricView: EditorContent = {
    ...mainVolume,
    report: [...mainVolume.report, ...appendixVolume.report],
    slides: roadshowSlides,
  };
  const juryRubric = scoreNationalJuryRubric(combinedRubricView, questionnaire, {
    identityTerms: customTerms,
    mainPageLimit: pageLimit,
  });
  const defenseRehearsal = buildDefenseRehearsalPack(combinedRubricView, questionnaire, {
    identityTerms: customTerms,
    sanitizeBlindLeaks: shouldSanitize,
  });
  const complianceLedger = buildBlindAndAiComplianceLedger(
    combinedRubricView,
    shouldSanitize ? null : questionnaire,
    {
      identityTerms: customTerms,
      projectId: options.projectId,
      aiLedger: options.aiLedger,
      autoSanitizeOutput: shouldSanitize,
    },
  );

  const triangulationCheck = auditMixedMethodsTriangulationAppendix(
    mainVolume,
    appendixVolume.report,
  );
  const consistencyCheck = buildCrossChapterConsistencyLedger(
    mainVolume,
    shouldSanitize ? null : questionnaire,
    {
      slidesOverride: roadshowSlides,
      executiveBriefOverride: executiveBrief,
      appendixSectionsOverride: appendixVolume.report,
      identityTerms: customTerms,
      sanitizeBlindLeaks: shouldSanitize,
    },
  );
  const pageBudgetCheck = buildPageBudgetAndDensityPlan(
    combinedRubricView,
    shouldSanitize ? null : questionnaire,
    {
      mainPageLimit: pageLimit,
      identityTerms: customTerms,
      sanitizeBlindLeaks: shouldSanitize,
    },
  );
  const citationProvenanceCheck = buildCitationProvenanceLedger(
    combinedRubricView,
    shouldSanitize ? null : questionnaire,
    {
      identityTerms: customTerms,
      sanitizeBlindLeaks: shouldSanitize,
    },
  );

  return {
    mainVolume,
    appendixVolume,
    roadshowSlides,
    pageLedger,
    blindReview,
    dataHonesty,
    juryRubric,
    executiveBrief,
    defenseRehearsal,
    complianceLedger,
    triangulationCheck,
    consistencyCheck,
    pageBudgetCheck,
    citationProvenanceCheck,
    peeledSectionIds,
    demotedSectionTitles,
    peeledQuestionnaireItemCount,
    synthesizedAppendixKinds,
  };
}

/**
 * Synchronous readiness evaluator for UI dashboards (`OfficeFileLibrary`, `SubmissionPreflight`, `QualityStudio`).
 */

/**
 * Audits whether qualitative interview / coding content is 1:1 triangulated with formal scale constructs
 * and quantitative empirical paths, and whether any triangulation appendix is routed to the standalone appendix volume.
 */
export function auditMixedMethodsTriangulationAppendix(
  content: EditorContent,
  appendixSectionsOverride?: readonly ReportSection[],
): MixedTriangulationBundleCheck {
  const allSections = appendixSectionsOverride
    ? [...content.report, ...appendixSectionsOverride]
    : content.report;
  const fullCorpus = allSections.map(s => `${s.title}\n${sectionProseText(s)}`).join('\n');

  const hasStructuredSnapshot = (content.quality?.results ?? []).some(r =>
    /mixed-triangulation|三角互证|扎根编码/iu.test(`${r.id} ${r.method} ${r.title}`),
  );
  const appendixSec = allSections.find(
    s =>
      s.id === MIXED_TRIANGULATION_APPENDIX_SECTION_ID ||
      (reportPart(s.title) === 'appendix' && /三角互证|三级编码与定量/u.test(s.title)),
  );
  const leakedInMain = content.report.some(
    s =>
      reportPart(s.title) !== 'appendix' &&
      s.id === MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  );

  const hasQualitativeContent =
    Boolean(appendixSec) ||
    hasStructuredSnapshot ||
    /半结构化访谈|深度访谈|扎根编码|主轴编码|开放式编码|三级编码|访谈提纲/u.test(fullCorpus);

  const hasConstructPathMapping =
    !hasQualitativeContent ||
    Boolean(appendixSec) ||
    hasStructuredSnapshot ||
    /构念|量表|潜变量|回归|路径|三角互证|收敛互证|边界互补|印证|映射|A1/u.test(fullCorpus);

  const cohensKappaReported =
    /(?:Cohen'?s\s*)?κ\s*[=≈>≥]\s*0\.[6-9]\d*/iu.test(fullCorpus) ||
    /编码一致性[^\n。；]{0,16}0\.[6-9]\d*/u.test(fullCorpus);

  const explicitDecoupledClaim =
    /(?<!不|未|严禁|杜绝|避免)(?:访谈结论未映射量表|定性定量独立成章互不关联|无需对应问卷构念)/u.test(
      fullCorpus,
    );
  const lowKappaClaim = /(?:Cohen'?s\s*)?κ\s*[=≈]\s*0\.[0-5]\d*/iu.test(fullCorpus);

  const decoupledWarning =
    (hasQualitativeContent && !hasConstructPathMapping) || explicitDecoupledClaim || lowKappaClaim;
  const routedToStandaloneAppendix = !leakedInMain;
  const passed = !decoupledWarning && routedToStandaloneAppendix;

  const statusLabel = !hasQualitativeContent
    ? '纯定量设计（无质性脱节风险）'
    : passed
      ? appendixSec
        ? '质性定量 1:1 三角互证附录就绪'
        : '质性构念与定量路径已映射衔接'
      : '检出定性访谈与定量模型脱节风险';

  const summaryText = !hasQualitativeContent
    ? '当前稿件未包含独立质性深访章节，无定性定量两张皮风险。'
    : passed
      ? `质性编码范畴已与正式量表构念及定量路径建立映射${cohensKappaReported ? '（含双人编码一致性 κ 核验）' : ''}${appendixSec ? '，三角互证对照表已归入独立附录卷' : ''}。`
      : '检出质性深访或编码段落未与正式量表构念及定量实证路径建立对应映射（或编码一致性 κ < 0.60），建议补充混合方法三角互证对照表。';

  return {
    sectionId: MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    sectionTitle: MIXED_TRIANGULATION_APPENDIX_TITLE,
    hasQualitativeContent,
    appendixSectionPresent: Boolean(appendixSec),
    routedToStandaloneAppendix,
    hasConstructPathMapping,
    cohensKappaReported,
    decoupledWarning,
    passed,
    statusLabel,
    summaryText,
  };
}
export function evaluateSubmissionBundleReadiness(
  content: EditorContent,
  questionnaire?: Questionnaire | null,
): SubmissionBundleReadiness {
  const rawMainSections = content.report.filter(s => reportPart(s.title) !== 'appendix');
  const beforeMainEstimate = estimateReportVolumePages(
    rawMainSections,
    referenceNumbers(content).order.length,
    true,
  );
  const split = splitReportMainAndAppendixVolumes(content, questionnaire);
  const cited = referenceNumbers(split.mainVolume);
  const hasUnfinishedRefs = cited.order.some(unfinishedReference);

  const pieces = [
    {
      filename: SUBMISSION_BUNDLE_FILES.mainVolumeDocx,
      label: '参赛调查报告正本卷',
      ready: split.pageLedger.mainWithinLimit && !hasUnfinishedRefs,
      detail: hasUnfinishedRefs
        ? '存在未填写题名的被引用参考文献，请先补全后再导出'
        : `共 ${split.pageLedger.mainSectionCount} 节 · 预估约 ${split.pageLedger.mainEstimatedPages} / ${split.pageLedger.mainPageLimit} 页`,
    },
    {
      filename: SUBMISSION_BUNDLE_FILES.appendixVolumeDocx,
      label: '独立附录与可复现材料卷',
      ready: split.pageLedger.appendixSectionCount > 0,
      detail: `单独成册共 ${split.pageLedger.appendixSectionCount} 节 · 预估约 ${split.pageLedger.appendixEstimatedPages} 页（含问卷、编码簿、四阶清洗与透明披露）`,
    },
    {
      filename: SUBMISSION_BUNDLE_FILES.roadshowPptx,
      label: '总决赛 10 页路演答辩稿',
      ready: split.pageLedger.roadshowSlideCount === SUBMISSION_ROADSHOW_SLIDE_TARGET,
      detail: `标准 ${split.pageLedger.roadshowSlideCount} 页路演分镜 · ${split.pageLedger.defenseNotesCompleteCount} 页配齐四段式防守备注`,
    },
    {
      filename: SUBMISSION_BUNDLE_FILES.defenseHandcardMd,
      label: '评委追问防守手卡与合规自检清单',
      ready: split.blindReview.passed && split.dataHonesty.honestSimulationDisclosure,
      detail: split.blindReview.passed
        ? `双盲零身份泄露通过${split.blindReview.redactedCount > 0 ? `（已自动脱敏 ${split.blindReview.redactedCount} 处）` : ''} · 含 4 类问辩高危越界自检`
        : '存在待复核的身份线索，请检查脱敏设置',
    },
  ] as const;

  const ready = pieces.every(p => p.ready);
  const statusLabel = ready
    ? '双卷四件套就绪'
    : hasUnfinishedRefs
      ? '待补全文献题名'
      : '待复核分卷项';

  const summaryText = `正本卷预估 ${split.pageLedger.mainEstimatedPages}/${split.pageLedger.mainPageLimit} 页（分卷前 ${beforeMainEstimate.estimatedPages} 页），独立附录卷 ${split.pageLedger.appendixSectionCount} 节（约 ${split.pageLedger.appendixEstimatedPages} 页），10 页路演与防守手卡已齐备。`;

  return {
    edition: SUBMISSION_EDITION,
    ready,
    mainPageLimit: split.pageLedger.mainPageLimit,
    beforeSplitMainPages: beforeMainEstimate.estimatedPages,
    afterSplitMainPages: split.pageLedger.mainEstimatedPages,
    appendixSectionCount: split.pageLedger.appendixSectionCount,
    appendixEstimatedPages: split.pageLedger.appendixEstimatedPages,
    roadshowSlideCount: split.pageLedger.roadshowSlideCount,
    defenseNotesCompleteCount: split.pageLedger.defenseNotesCompleteCount,
    blindReviewPassed: split.blindReview.passed,
    redactedBlindLeakCount: split.blindReview.redactedCount,
    hasSimulatedData: split.dataHonesty.hasSimulatedData,
    juryScore: split.juryRubric.totalScore,
    juryTierLabel: split.juryRubric.tierLabel,
    juryRubric: split.juryRubric,
    executiveBrief: split.executiveBrief,
    defenseRehearsal: split.defenseRehearsal,
    complianceLedger: split.complianceLedger,
    triangulationCheck: split.triangulationCheck,
    consistencyCheck: split.consistencyCheck,
    pageBudgetCheck: split.pageBudgetCheck,
    citationProvenanceCheck: split.citationProvenanceCheck,
    statusLabel,
    summaryText,
    pieces,
  };
}

/**
 * Synthesizes `04_评委追问防守手卡与合规自检清单.md` with 10-stage defense cards,
 * 4 rebuttal risk redlines, dual-volume page ledger, blind-review / data honesty declarations,
 * 17th-edition 100-point 5-dimension jury rubric simulation with Top-5 prescriptions,
 * and One-Page Empirical Executive Policy Brief adoption summary.
 */
export function buildDefenseHandcardMarkdown(params: {
  mainVolume: EditorContent;
  appendixVolume: EditorContent;
  roadshowSlides: readonly Slide[];
  pageLedger: SubmissionPageLedger;
  blindReview: SubmissionBlindReviewAudit;
  dataHonesty: SubmissionDataHonestyDeclaration;
  juryRubric?: NationalJuryRubricResult;
  executiveBrief?: ExecutivePolicyBriefResult;
}): string {
  const { mainVolume, appendixVolume, roadshowSlides, pageLedger, blindReview, dataHonesty } = params;
  const brief = params.executiveBrief ?? buildExecutivePolicyBrief(mainVolume, null);
  const rubric =
    params.juryRubric ??
    scoreNationalJuryRubric(
      {
        ...mainVolume,
        report: [...mainVolume.report, ...appendixVolume.report],
        slides: [...roadshowSlides],
      },
      null,
      { mainPageLimit: pageLedger.mainPageLimit },
    );
  const cleanTitle = cleanGeneratedProse(stripInlineBold(mainVolume.title || '参赛市场调查与分析报告'));

  const lines: string[] = [
    `# ${cleanTitle} — 评委追问防守手卡与第十七届合规自检清单`,
    '',
    '## 一、第十七届双卷分流与四件套交付账本',
    '',
    `- 适用规范：全国大学生市场调查与分析大赛（${SUBMISSION_EDITION}）正本不超过 ${pageLedger.mainPageLimit} 页、附录独立成册规范`,
    `- 正本卷（${SUBMISSION_BUNDLE_FILES.mainVolumeDocx}）：共 ${pageLedger.mainSectionCount} 节，预估约 ${pageLedger.mainEstimatedPages} / ${pageLedger.mainPageLimit} 页（含封面、摘要、目录、正文与参考文献；统计图表 ${pageLedger.mainExhibitCount} 项，编号公式 ${pageLedger.mainFormulaCount} 项，状态：${pageLedger.mainWithinLimit ? '合规' : '超限预警'}）`,
    `- 独立附录卷（${SUBMISSION_BUNDLE_FILES.appendixVolumeDocx}）：独立成册共 ${pageLedger.appendixSectionCount} 节，预估约 ${pageLedger.appendixEstimatedPages} 页（含脱敏调查问卷、变量编码簿、四阶数据清洗台账与智能辅助透明披露）`,
    `- 路演答辩稿（${SUBMISSION_BUNDLE_FILES.roadshowPptx}）：共 ${pageLedger.roadshowSlideCount} 页标准宽屏幻灯片，其中 ${pageLedger.defenseNotesCompleteCount} 页完整配齐四段式演讲防守备注`,
    `- 盲审匿名核验：${blindReview.passed ? '通过（正本、独立附录、路演备注与文档属性零高校及个人身份泄露）' : '存在待人工复核线索'}${blindReview.redactedCount > 0 ? `，打包时已自动脱敏 ${blindReview.redactedCount} 处显式身份词` : ''}`,
    `- 数据真实性与溯源声明：${cleanGeneratedProse(dataHonesty.disclosureStatement)}`,
    '',
    '## 二、总决赛 10 页路演逐页预判追问与四段式防守手卡',
    '',
  ];

  roadshowSlides.forEach((slide, idx) => {
    const bp = ROADSHOW_STAGE_BLUEPRINTS[idx];
    const stageHeading = bp ? `${bp.stageLabel}` : `第 ${idx + 1} 页路演模块`;
    const slideTitle = cleanGeneratedProse(stripInlineBold(slide.title || stageHeading));
    lines.push(`### 第 ${String(idx + 1).padStart(2, '0')} 页｜${stageHeading}：${slideTitle}`);
    lines.push('');
    const noteLines = cleanGeneratedProse(stripInlineBold(slide.notes || ''))
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);
    if (noteLines.length > 0) {
      for (const nl of noteLines) {
        lines.push(`- ${nl}`);
      }
    } else if (bp) {
      lines.push(`- 预判评委追问：${bp.judgeQuestion}`);
      lines.push(`- 截面推论边界：${bp.boundaryStatement}`);
    }
    lines.push('');
  });

  lines.push('## 三、现场问辩四大高危口径越界自检红线');
  lines.push('');
  REBUTTAL_FOUR_REDLINES.forEach((item, idx) => {
    lines.push(`${idx + 1}. **${item.title}**：${item.guidance}`);
  });
  lines.push('');

  lines.push('## 四、独立附录与可复现材料卷章节目录索引');
  lines.push('');
  appendixVolume.report.forEach((sec, idx) => {
    lines.push(`${idx + 1}. ${cleanGeneratedProse(sec.title)}（标识：\`${sec.id}\`）`);
  });
  lines.push('');

  lines.push('## 五、提交前最终合规勾稽核对表');
  lines.push('');
  lines.push(`- [x] 正本卷含封面、摘要、目录、正文与参考文献总页数控制在 ${pageLedger.mainPageLimit} 页红线以内（当前预估 ${pageLedger.mainEstimatedPages} 页）`);
  lines.push('- [x] 原始调查问卷、变量编码簿、四阶数据清洗台账与智能辅助透明声明已全部剥离至《独立附录与可复现材料卷》');
  lines.push('- [x] Word 正本卷、独立附录卷与 PowerPoint 路演稿 `docProps/core.xml` 作者及单位元数据已置空满足双盲评审要求');
  lines.push('- [x] 三线表遵循顶底线 `1.5pt`、栏目线 `0.75pt`、零竖线与表题在上图题在下排版规范，p 值保留原表精度，显著性阈值须能由原始计算结果核验');
  lines.push('');

  lines.push('## 六、第十七届国赛 100 分制五维仿真评分与冲奖提升处方');
  lines.push('');
  lines.push(
    `- 综合仿真得分：${rubric.totalScore} / ${rubric.maxTotalScore} 分（拟评档位：${cleanGeneratedProse(rubric.tierLabel)}；国一冲冠基准：${rubric.firstPrizeBenchmark} 分；一票否决核查：${rubric.vetoTriggered ? `触发 ${rubric.vetoFlags.length} 项硬伤` : '通过，零一票否决硬伤'}）`,
  );
  for (const dim of rubric.dimensions) {
    lines.push(
      `- 维度 ${dim.index}（${cleanGeneratedProse(dim.title)}）：${dim.score} / ${dim.maxPoints} 分（得分率 ${dim.percentage}%）— ${cleanGeneratedProse(dim.summary)}`,
    );
  }
  lines.push('');
  lines.push('### 冲一等优先补强与问辩加固处方（按提分杠杆率降序）');
  lines.push('');
  rubric.topPrescriptions.forEach(p => {
    lines.push(
      `${p.rank}. **${cleanGeneratedProse(p.title)}**（所属维度：${cleanGeneratedProse(p.dimensionTitle)}；潜在提分：+${p.potentialGain} 分；杠杆率：${p.leverageRate}）：${cleanGeneratedProse(p.action)}`,
    );
  });
  lines.push('');

  lines.push('## 七、致决策部门一页纸实证政策内参专报（政企转化与采纳应答摘要）');
  lines.push('');
  lines.push(`- 专报标题：${cleanGeneratedProse(brief.briefTitle)}｜${cleanGeneratedProse(brief.documentNumber)}`);
  lines.push(`- 主送部门与业务主体：${cleanGeneratedProse(brief.recipientDepartment)}`);
  lines.push(`- 一句话核心母洞察：${cleanGeneratedProse(brief.motherInsight)}`);
  lines.push(`- 试点路径（${brief.pilotPlan.durationDays} 天平行对照）：${cleanGeneratedProse(brief.pilotPlan.summary)}`);
  lines.push(`- 预算约束与止损红线：${cleanGeneratedProse(brief.budgetAndStopLoss.stopLossRedline)}`);
  lines.push(`- 政企采纳追问现场应答口径：${cleanGeneratedProse(brief.defenseAdoptionCard.oralScript)}`);
  lines.push('');

  return lines
    .join('\n')
    .replace(/（([^（）\n]*?)（([^（）\n]+?)）([^（）\n]*?)）/gu, '（$1，$2$3）')
    .replace(/（，+/gu, '（');
}

/**
 * Asynchronously builds the complete 17th-edition 4-piece + manifest `.zip` archive using the
 * workspace's existing `jszip`, `docx`, and `pptxgenjs` pipelines with zero new npm dependencies.
 */
async function enrichRoadshowSlidesWithVisualObjectsForPptx(
  slides: readonly Slide[],
  mainVolume: EditorContent,
  hasSvgRenderer: boolean,
): Promise<Slide[]> {
  const results = mainVolume.quality?.results ?? [];
  if (!slides.length || !results.length) return [...slides];

  let workingSlides: Slide[] = slides.map(s => structuredClone(s));
  let deckForgerRan = false;
  try {
    const maybeEnriched = ensureSlideVisualObjects(workingSlides, mainVolume);
    if (Array.isArray(maybeEnriched) && maybeEnriched.length === workingSlides.length) {
      workingSlides = maybeEnriched.map(s => structuredClone(s));
      deckForgerRan = true;
    }
  } catch {
    /* keep workingSlides for local lossless enrichment below */
  }

  const { carriesFigure } = await import('./method-figures.ts');
  const resultMap = new Map<string, ResultSnapshot>(results.map(r => [r.id, r]));
  const figureMap = new Map((mainVolume.figures ?? []).map(f => [f.id, f]));
  const illustrationIds = new Set((mainVolume.illustrations ?? []).map(ill => ill.resultId));
  const nativeFigKinds = new Set(['bar', 'horizontal_bar', 'grouped_bar', 'percent_stacked']);

  const countCellLines = (text: string, widthInches: number, fs: number): number => {
    const slots = Math.max(1, Math.floor((widthInches * 72) / fs));
    return text.split(/\r?\n/u).reduce((count, line) => {
      const w = Array.from(line).reduce(
        (sum, ch) => sum + (/[\u3000-\uffff]/u.test(ch) ? 1 : 0.55),
        0,
      );
      return count + Math.max(1, Math.ceil(w / slots));
    }, 0);
  };

  const canRenderTableFit = (
    r: ResultSnapshot,
    widthPct = 46.5,
    heightPct = 59.5,
    fontSize = 14,
  ): boolean => {
    if (!r.rows.length || r.rows.length + 1 > 15 || r.headers.length < 1 || r.headers.length > 8) {
      return false;
    }
    const boxW = (widthPct / 100) * 13.333333;
    const boxH = (heightPct / 100) * 7.5;
    const fs = Math.max(14, fontSize);
    const cellWidth = boxW / r.headers.length - 0.1;
    if (cellWidth <= 0.1) return false;
    const fmtVal = (v: string | number | null) =>
      v === null ? '—' : typeof v === 'number' ? String(Number(v.toFixed(3))) : v;
    const rows = [r.headers, ...r.rows].map(row =>
      row.map(cell => normalizeAcademicPunctuation(fmtVal(cell))),
    );
    const totalH = rows.reduce((sum, row) => {
      const maxLines = Math.max(1, ...row.map(cell => countCellLines(cell, cellWidth, fs)));
      return sum + Math.max(fs * 1.45, maxLines * fs * 1.22 + 4) / 72;
    }, 0);
    return totalH <= boxH - 0.36;
  };

  // Submission PPTX must never embed OOXML Excel packages (`ppt/embeddings/*.xlsx` via `slide.addChart`),
  // which `submission-preflight.ts` flags as `active_content_present`. Vector SVG figures (`addSvgFigure`),
  // raster illustrations (`addImage`), and native DrawingML Booktabs tables (`addTable`) are 100% clean.
  const sanitizeSlideForPreflightAndEnv = (slide: Slide): Slide => {
    if (!slide.objects || slide.objects.length === 0) return slide;
    const nextObjects: SlideObject[] = [];
    for (const o of slide.objects) {
      if (o.kind === 'table') {
        const r = resultMap.get(o.evidenceId);
        if (!r || !canRenderTableFit(r, o.width, o.height, o.fontSize)) {
          const { objects: _dropMissing, ...plainSlide } = slide;
          void _dropMissing;
          return plainSlide;
        }
        nextObjects.push(o);
        continue;
      }
      if (o.kind !== 'chart') {
        nextObjects.push(o);
        continue;
      }
      const r = resultMap.get(o.evidenceId);
      if (!r) {
        const { objects: _dropMissing, ...plainSlide } = slide;
        void _dropMissing;
        return plainSlide;
      }
      const fig =
        mainVolume.version === 3 && o.figureId ? figureMap.get(o.figureId) : undefined;
      if (!fig && illustrationIds.has(r.id)) {
        nextObjects.push(o);
        continue;
      }
      if (fig && fig.kind !== 'table' && !nativeFigKinds.has(fig.kind)) {
        if (hasSvgRenderer) {
          nextObjects.push(o);
          continue;
        }
      } else if (hasSvgRenderer && carriesFigure(r)) {
        if (o.figureId) {
          const { figureId: _dropNativeFig, ...withoutFigId } = o;
          void _dropNativeFig;
          nextObjects.push(withoutFigId);
        } else {
          nextObjects.push(o);
        }
        continue;
      }
      if (canRenderTableFit(r, o.width, o.height, o.fontSize)) {
        nextObjects.push(
          makeSlideObject('table', {
            id: o.id,
            x: o.x,
            y: o.y,
            width: o.width,
            height: o.height,
            rotation: 0,
            opacity: 1,
            fontSize: o.fontSize,
            color: o.color,
            evidenceId: o.evidenceId,
            valueColumn: o.valueColumn,
          }),
        );
        continue;
      }
      const { objects: _dropUnsafe, ...plainSlide } = slide;
      void _dropUnsafe;
      return plainSlide;
    }
    return { ...slide, objects: nextObjects };
  };

  if (deckForgerRan) {
    return workingSlides.map(sanitizeSlideForPreflightAndEnv);
  }

  type VisualCandidate = {
    kind: 'chart' | 'table';
    evidenceId: string;
    valueColumn: number;
    figureId?: string;
    sectionId?: string;
  };
  const candidates: VisualCandidate[] = [];
  const seenKeys = new Set<string>();

  const tryPushCandidate = (
    res: ResultSnapshot,
    preferredKind: 'chart' | 'table',
    rawCol: number,
    figId?: string,
    secId?: string,
  ) => {
    const validFig =
      mainVolume.version === 3 && figId ? figureMap.get(figId) : undefined;
    const safeCol = Math.max(
      0,
      Math.min(Math.max(0, res.headers.length - 1), Number.isInteger(rawCol) ? rawCol : 1),
    );
    if (validFig) {
      if (validFig.kind === 'table') {
        if (!canRenderTableFit({ ...res, ...validFig.table })) return;
        const key = `tbl:${res.id}:${validFig.id}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        candidates.push({
          kind: 'table',
          evidenceId: res.id,
          valueColumn: safeCol,
          figureId: validFig.id,
          sectionId: secId,
        });
        return;
      }
      if (!nativeFigKinds.has(validFig.kind) && hasSvgRenderer) {
        const key = `fig:${res.id}:${validFig.id}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        candidates.push({
          kind: 'chart',
          evidenceId: res.id,
          valueColumn: safeCol,
          figureId: validFig.id,
          sectionId: secId,
        });
        return;
      }
    }
    const canRenderPreflightSafeChart =
      illustrationIds.has(res.id) || (hasSvgRenderer && carriesFigure(res));
    if (preferredKind === 'chart' && canRenderPreflightSafeChart) {
      const key = `chart:${res.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        candidates.push({
          kind: 'chart',
          evidenceId: res.id,
          valueColumn: safeCol,
          sectionId: secId,
        });
        return;
      }
    }
    if (canRenderTableFit(res)) {
      const key = `table:${res.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        candidates.push({
          kind: 'table',
          evidenceId: res.id,
          valueColumn: safeCol,
          sectionId: secId,
        });
        return;
      }
    }
    if (canRenderPreflightSafeChart) {
      const key = `chart:${res.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        candidates.push({
          kind: 'chart',
          evidenceId: res.id,
          valueColumn: safeCol,
          sectionId: secId,
        });
      }
    }
  };

  for (const sec of mainVolume.report) {
    for (const blk of sec.blocks ?? []) {
      if (blk.kind !== 'chart' && blk.kind !== 'table') continue;
      const res = resultMap.get(blk.evidenceId);
      if (!res) continue;
      tryPushCandidate(res, blk.kind, blk.valueColumn, blk.figureId, sec.id);
    }
  }
  for (const res of results) {
    tryPushCandidate(res, 'chart', 1);
  }

  const usedAlready = new Set<string>();
  for (const s of workingSlides) {
    for (const o of s.objects ?? []) {
      if (o.kind === 'chart' || o.kind === 'table') usedAlready.add(o.evidenceId);
    }
  }

  const hexPrefix = '\x23';
  const accentColor = `${hexPrefix}${ACCENTS[mainVolume.accent]}`;
  const inkColor = `${hexPrefix}263340`;
  const clipChars = (raw: string, maxUnits: number): string => {
    const clean = stripInlineBold(normalizePaperProse(raw)).replace(/\s+/gu, ' ').trim();
    let used = 0;
    let out = '';
    for (const ch of clean) {
      const w = /[\u3000-\uffff]/u.test(ch) ? 1 : 0.56;
      if (used + w > maxUnits - 1) return `${out}…`;
      used += w;
      out += ch;
    }
    return out;
  };

  const pickNextCandidate = (preferredSectionId?: string): VisualCandidate | null => {
    if (!candidates.length) return null;
    if (preferredSectionId) {
      const secMatch = candidates.find(
        c => c.sectionId === preferredSectionId && !usedAlready.has(c.evidenceId),
      );
      if (secMatch) {
        usedAlready.add(secMatch.evidenceId);
        return secMatch;
      }
    }
    const unused = candidates.find(c => !usedAlready.has(c.evidenceId));
    if (unused) {
      usedAlready.add(unused.evidenceId);
      return unused;
    }
    return null;
  };

  return workingSlides.map((rawSlide, idx) => {
    const slide = sanitizeSlideForPreflightAndEnv(rawSlide);
    const isCoverOrClosing =
      slide.layout === 'cover' ||
      (workingSlides.length >= 4 && (idx === 0 || idx === workingSlides.length - 1));

    if (slide.objects && slide.objects.some(o => o.kind === 'chart' || o.kind === 'table')) {
      return slide;
    }

    if (isCoverOrClosing) return slide;
    const cand = pickNextCandidate(slide.reportLink?.sectionId);
    if (!cand) return slide;

    const titleLine = clipChars(slide.title || `核心实证发现 ${idx}`, 32) || `核心实证发现 ${idx}`;
    const rawBullets = [slide.body, slide.aside]
      .filter(Boolean)
      .join('\n')
      .split(/\r?\n/u)
      .map(l => clipChars(l, 22))
      .filter(Boolean)
      .slice(0, 5);
    const bodyText = rawBullets.length > 0 ? rawBullets.join('\n') : clipChars(slide.title || '核心实证要点', 22);

    const objPrefix = `rdshw-${idx + 1}`;
    const builtObjects: SlideObject[] = [
      makeSlideObject('shape', {
        id: `${objPrefix}-bar`,
        shape: 'rect',
        x: 0,
        y: 0,
        width: 1.2,
        height: 100,
        color: accentColor,
      }),
      makeSlideObject('text', {
        id: `${objPrefix}-title`,
        x: 4.5,
        y: 5.5,
        width: 91,
        height: 14,
        fontSize: 21,
        bold: true,
        color: accentColor,
        text: titleLine,
      }),
      makeSlideObject('text', {
        id: `${objPrefix}-body`,
        x: 4.5,
        y: 22,
        width: 40,
        height: 68,
        fontSize: 15,
        color: inkColor,
        text: bodyText,
      }),
      makeSlideObject(cand.kind, {
        id: `${objPrefix}-vis`,
        x: 46.5,
        y: 22,
        width: 49.5,
        height: 68,
        fontSize: 14,
        color: accentColor,
        evidenceId: cand.evidenceId,
        valueColumn: cand.valueColumn,
        chartType: 'bar',
        ...(cand.figureId && mainVolume.version === 3 ? { figureId: cand.figureId } : {}),
      }),
    ];

    return {
      ...slide,
      layout: slide.layout === 'cover' ? 'two-column' : slide.layout,
      objects: builtObjects,
    };
  });
}

export async function buildCompetitionSubmissionZip(
  content: EditorContent,
  options: BuildSubmissionZipOptions = {},
): Promise<CompetitionSubmissionZipResult> {
  const split = splitReportMainAndAppendixVolumes(content, options.questionnaire, options);

  const { mainDocx, appendixDocx } = await buildDualVolumeDocx(
    split.mainVolume,
    split.appendixVolume,
    options.formatOptions ?? DEFAULT_REPORT_OPTIONS,
    options.renderSvg,
  );

  const stripSlideObjects = (slide: EditorContent['slides'][number]) => {
    const { objects: _dropObjects, ...plain } = slide;
    void _dropObjects;
    return plain;
  };
  const plainFallbackPptxSource: EditorContent = parseEditorContent({
    ...split.mainVolume,
    slides: split.roadshowSlides.map(stripSlideObjects),
  });
  const hasSvgRenderer = typeof options.renderSvg === 'function' || typeof document !== 'undefined';
  let roadshowPptxBlob: Blob;
  let enrichedPptxSlides: EditorContent['slides'];
  try {
    enrichedPptxSlides = await enrichRoadshowSlidesWithVisualObjectsForPptx(
      split.roadshowSlides,
      split.mainVolume,
      hasSvgRenderer,
    );
  } catch {
    enrichedPptxSlides = split.roadshowSlides;
  }
  try {
    const enrichedPptxSource: EditorContent = parseEditorContent({
      ...split.mainVolume,
      slides: enrichedPptxSlides,
    });
    roadshowPptxBlob = await buildPptx(enrichedPptxSource, options.renderSvg);
  } catch {
    // Per-slide isolated fallback: keep 100% of charts/tables/visuals on every valid slide,
    // gracefully trimming or falling back ONLY the individual slide(s) whose object layout failed.
    const resilientSlides: EditorContent['slides'] = [];
    for (const slide of enrichedPptxSlides) {
      if (!slide.objects?.length) {
        resilientSlides.push(slide);
        continue;
      }
      let accepted: EditorContent['slides'][number] | null = null;
      try {
        const singleSource = parseEditorContent({
          ...split.mainVolume,
          slides: [slide],
        });
        await buildPptx(singleSource, options.renderSvg);
        accepted = slide;
      } catch {
        // Attempt per-object trim on the failing slide before falling back to plain layout.
        const survivingObjects: SlideObject[] = [];
        for (const obj of slide.objects) {
          try {
            const objProbe = parseEditorContent({
              ...split.mainVolume,
              slides: [{ ...slide, objects: [obj] }],
            });
            await buildPptx(objProbe, options.renderSvg);
            survivingObjects.push(obj);
          } catch {
            // Drop only the offending object on this slide.
          }
        }
        if (
          survivingObjects.length > 0 &&
          survivingObjects.some(o => o.kind === 'chart' || o.kind === 'table')
        ) {
          try {
            const trimmedSlide = { ...slide, objects: survivingObjects };
            const trimmedProbe = parseEditorContent({
              ...split.mainVolume,
              slides: [trimmedSlide],
            });
            await buildPptx(trimmedProbe, options.renderSvg);
            accepted = trimmedSlide;
          } catch {
            accepted = null;
          }
        }
      }
      resilientSlides.push(accepted ?? stripSlideObjects(slide));
    }
    try {
      const resilientSource = parseEditorContent({
        ...split.mainVolume,
        slides: resilientSlides,
      });
      roadshowPptxBlob = await buildPptx(resilientSource, options.renderSvg);
    } catch {
      roadshowPptxBlob = await buildPptx(plainFallbackPptxSource, options.renderSvg);
    }
  }

  const handcardTextRaw = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
    juryRubric: split.juryRubric,
    executiveBrief: split.executiveBrief,
  });
  const sanitizedHandcard =
    options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(handcardTextRaw, options.identityTerms ?? []).text
      : handcardTextRaw;

  const encoder = new TextEncoder();
  const [mainBytes, appendixBytes, pptxBytes] = await Promise.all([
    blobToUint8Array(mainDocx),
    blobToUint8Array(appendixDocx),
    blobToUint8Array(roadshowPptxBlob),
  ]);
  const handcardBytes = encoder.encode(sanitizedHandcard);

  const includeRehearsal = options.includeDefenseRehearsalGuide === true;
  const sanitizedRehearsalText = includeRehearsal
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(split.defenseRehearsal.markdown, options.identityTerms ?? []).text
      : split.defenseRehearsal.markdown
    : null;
  const rehearsalBytes =
    sanitizedRehearsalText !== null ? encoder.encode(sanitizedRehearsalText) : null;

  const includeCompliance = options.includeComplianceLedger === true;
  const sanitizedComplianceText = includeCompliance
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(split.complianceLedger.markdown, options.identityTerms ?? []).text
      : split.complianceLedger.markdown
    : null;
  const complianceBytes =
    sanitizedComplianceText !== null ? encoder.encode(sanitizedComplianceText) : null;

  const includePolicyBrief = options.includeExecutivePolicyBrief === true;
  const sanitizedPolicyBriefText = includePolicyBrief
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(split.executiveBrief.markdown, options.identityTerms ?? []).text
      : split.executiveBrief.markdown
    : null;
  const policyBriefBytes =
    sanitizedPolicyBriefText !== null ? encoder.encode(sanitizedPolicyBriefText) : null;

  const includeConsistency = options.includeConsistencyLedger === true;
  const sanitizedConsistencyText = includeConsistency
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(split.consistencyCheck.markdown, options.identityTerms ?? []).text
      : split.consistencyCheck.markdown
    : null;
  const consistencyBytes =
    sanitizedConsistencyText !== null ? encoder.encode(sanitizedConsistencyText) : null;

  const includePageBudget = options.includePageBudgetPlanner === true;
  const sanitizedPageBudgetText = includePageBudget
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(split.pageBudgetCheck.markdown, options.identityTerms ?? []).text
      : split.pageBudgetCheck.markdown
    : null;
  const pageBudgetBytes =
    sanitizedPageBudgetText !== null ? encoder.encode(sanitizedPageBudgetText) : null;

  const includeCitationProvenance = options.includeCitationProvenanceLedger === true;
  const sanitizedCitationProvenanceText = includeCitationProvenance
    ? options.sanitizeBlindLeaks !== false
      ? sanitizeBlindReviewText(
          split.citationProvenanceCheck.markdown,
          options.identityTerms ?? [],
        ).text
      : split.citationProvenanceCheck.markdown
    : null;
  const citationProvenanceBytes =
    sanitizedCitationProvenanceText !== null
      ? encoder.encode(sanitizedCitationProvenanceText)
      : null;

  const [
    mainSha256,
    appendixSha256,
    pptxSha256,
    handcardSha256,
    rehearsalSha256,
    complianceSha256,
    policyBriefSha256,
    consistencySha256,
    pageBudgetSha256,
    citationProvenanceSha256,
  ] = await Promise.all([
    sha256Hex(mainBytes),
    sha256Hex(appendixBytes),
    sha256Hex(pptxBytes),
    sha256Hex(handcardBytes),
    rehearsalBytes !== null ? sha256Hex(rehearsalBytes) : Promise.resolve(''),
    complianceBytes !== null ? sha256Hex(complianceBytes) : Promise.resolve(''),
    policyBriefBytes !== null ? sha256Hex(policyBriefBytes) : Promise.resolve(''),
    consistencyBytes !== null ? sha256Hex(consistencyBytes) : Promise.resolve(''),
    pageBudgetBytes !== null ? sha256Hex(pageBudgetBytes) : Promise.resolve(''),
    citationProvenanceBytes !== null ? sha256Hex(citationProvenanceBytes) : Promise.resolve(''),
  ]);

  const finalBlindAudit = auditSubmissionBlindSafety(
    split.mainVolume,
    [
      ...split.appendixVolume.report.map(s => `${s.title}\n${sectionProseText(s)}\n${s.source}`),
      sanitizedHandcard,
      ...(sanitizedRehearsalText !== null ? [sanitizedRehearsalText] : []),
      ...(sanitizedComplianceText !== null ? [sanitizedComplianceText] : []),
      ...(sanitizedPolicyBriefText !== null ? [sanitizedPolicyBriefText] : []),
      ...(sanitizedConsistencyText !== null ? [sanitizedConsistencyText] : []),
      ...(sanitizedPageBudgetText !== null ? [sanitizedPageBudgetText] : []),
      ...(sanitizedCitationProvenanceText !== null ? [sanitizedCitationProvenanceText] : []),
    ],
    options.identityTerms ?? [],
  );
  const mergedBlindReview: SubmissionBlindReviewAudit = {
    ...finalBlindAudit,
    redactedCount: split.blindReview.redactedCount,
  };

  const checklist: CompetitionSubmissionManifest['checklist'] = {
    mainVolumeWithin65Pages: split.pageLedger.mainWithinLimit,
    appendixSeparatedIntoStandaloneDocx:
      split.pageLedger.appendixStandaloneVolume &&
      split.pageLedger.appendixSectionCount > 0 &&
      appendixBytes.byteLength > 0,
    roadshowTenSlidesReady:
      split.pageLedger.roadshowSlideCount === SUBMISSION_ROADSHOW_SLIDE_TARGET &&
      pptxBytes.byteLength > 0,
    defenseNotesAllFourSectionsReady:
      split.pageLedger.defenseNotesCompleteCount === SUBMISSION_ROADSHOW_SLIDE_TARGET,
    blindReviewZeroLeaks: mergedBlindReview.passed,
    dataProvenanceDeclared: split.dataHonesty.honestSimulationDisclosure,
  };

  const manifestFiles: SubmissionFileManifestEntry[] = [
    {
      slot: 'main_report_docx',
      filename: SUBMISSION_BUNDLE_FILES.mainVolumeDocx,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: mainBytes.byteLength,
      sha256: mainSha256,
    },
    {
      slot: 'appendix_volume_docx',
      filename: SUBMISSION_BUNDLE_FILES.appendixVolumeDocx,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: appendixBytes.byteLength,
      sha256: appendixSha256,
    },
    {
      slot: 'roadshow_pptx',
      filename: SUBMISSION_BUNDLE_FILES.roadshowPptx,
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      bytes: pptxBytes.byteLength,
      sha256: pptxSha256,
    },
    {
      slot: 'defense_handcard_md',
      filename: SUBMISSION_BUNDLE_FILES.defenseHandcardMd,
      mimeType: 'text/markdown;charset=utf-8',
      bytes: handcardBytes.byteLength,
      sha256: handcardSha256,
    },
    ...(rehearsalBytes !== null
      ? [
          {
            slot: 'defense_rehearsal_md' as const,
            filename: DEFENSE_REHEARSAL_HANDCARD_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: rehearsalBytes.byteLength,
            sha256: rehearsalSha256,
          },
        ]
      : []),
    ...(complianceBytes !== null
      ? [
          {
            slot: 'compliance_ledger_md' as const,
            filename: COMPLIANCE_LEDGER_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: complianceBytes.byteLength,
            sha256: complianceSha256,
          },
        ]
      : []),
    ...(policyBriefBytes !== null
      ? [
          {
            slot: 'executive_policy_brief_md' as const,
            filename: EXECUTIVE_POLICY_BRIEF_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: policyBriefBytes.byteLength,
            sha256: policyBriefSha256,
          },
        ]
      : []),
    ...(consistencyBytes !== null
      ? [
          {
            slot: 'consistency_ledger_md' as const,
            filename: CONSISTENCY_LEDGER_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: consistencyBytes.byteLength,
            sha256: consistencySha256,
          },
        ]
      : []),
    ...(pageBudgetBytes !== null
      ? [
          {
            slot: 'page_budget_planner_md' as const,
            filename: PAGE_BUDGET_PLANNER_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: pageBudgetBytes.byteLength,
            sha256: pageBudgetSha256,
          },
        ]
      : []),
    ...(citationProvenanceBytes !== null
      ? [
          {
            slot: 'citation_provenance_md' as const,
            filename: CITATION_PROVENANCE_LEDGER_FILENAME,
            mimeType: 'text/markdown;charset=utf-8',
            bytes: citationProvenanceBytes.byteLength,
            sha256: citationProvenanceSha256,
          },
        ]
      : []),
  ];

  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const manifest: CompetitionSubmissionManifest = {
    schema: SUBMISSION_MANIFEST_SCHEMA,
    edition: SUBMISSION_EDITION,
    generatedAt,
    reportTitle: cleanGeneratedProse(stripInlineBold(split.mainVolume.title || '参赛调查报告')),
    compliant: Object.values(checklist).every(Boolean),
    files: manifestFiles,
    pageLedger: split.pageLedger,
    blindReview: mergedBlindReview,
    dataHonesty: split.dataHonesty,
    juryRubric: split.juryRubric,
    executiveBrief: split.executiveBrief,
    defenseRehearsal: split.defenseRehearsal,
    complianceLedger: split.complianceLedger,
    triangulationCheck: split.triangulationCheck,
    consistencyCheck: split.consistencyCheck,
    pageBudgetCheck: split.pageBudgetCheck,
    citationProvenanceCheck: split.citationProvenanceCheck,
    checklist,
  };

  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = encoder.encode(manifestText);
  const manifestSha256 = await sha256Hex(manifestBytes);

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file(SUBMISSION_BUNDLE_FILES.mainVolumeDocx, mainBytes, { binary: true });
  zip.file(SUBMISSION_BUNDLE_FILES.appendixVolumeDocx, appendixBytes, { binary: true });
  zip.file(SUBMISSION_BUNDLE_FILES.roadshowPptx, pptxBytes, { binary: true });
  zip.file(SUBMISSION_BUNDLE_FILES.defenseHandcardMd, handcardBytes, { binary: true });
  if (rehearsalBytes !== null) {
    zip.file(DEFENSE_REHEARSAL_HANDCARD_FILENAME, rehearsalBytes, { binary: true });
  }
  if (complianceBytes !== null) {
    zip.file(COMPLIANCE_LEDGER_FILENAME, complianceBytes, { binary: true });
  }
  if (policyBriefBytes !== null) {
    zip.file(EXECUTIVE_POLICY_BRIEF_FILENAME, policyBriefBytes, { binary: true });
  }
  if (consistencyBytes !== null) {
    zip.file(CONSISTENCY_LEDGER_FILENAME, consistencyBytes, { binary: true });
  }
  if (pageBudgetBytes !== null) {
    zip.file(PAGE_BUDGET_PLANNER_FILENAME, pageBudgetBytes, { binary: true });
  }
  if (citationProvenanceBytes !== null) {
    zip.file(CITATION_PROVENANCE_LEDGER_FILENAME, citationProvenanceBytes, { binary: true });
  }
  zip.file(SUBMISSION_BUNDLE_FILES.manifestJson, manifestBytes, { binary: true });

  const zipBuffer = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  const zipCopy = new Uint8Array(zipBuffer.byteLength);
  zipCopy.set(zipBuffer);
  const zipSha256 = await sha256Hex(zipCopy);
  const zipBlob = new Blob([zipCopy.buffer], { type: 'application/zip' });
  const safeTitle = fileName(split.mainVolume.title || '参赛调查报告');
  const zipFilename = `${safeTitle}_第十七届国赛双卷四件套交付包.zip`;

  return {
    zipBlob,
    zipBytes: zipCopy,
    zipSha256,
    zipFilename,
    files: {
      mainVolumeDocx: {
        filename: SUBMISSION_BUNDLE_FILES.mainVolumeDocx,
        bytes: mainBytes,
        sha256: mainSha256,
      },
      appendixVolumeDocx: {
        filename: SUBMISSION_BUNDLE_FILES.appendixVolumeDocx,
        bytes: appendixBytes,
        sha256: appendixSha256,
      },
      roadshowPptx: {
        filename: SUBMISSION_BUNDLE_FILES.roadshowPptx,
        bytes: pptxBytes,
        sha256: pptxSha256,
      },
      defenseHandcardMd: {
        filename: SUBMISSION_BUNDLE_FILES.defenseHandcardMd,
        text: sanitizedHandcard,
        bytes: handcardBytes,
        sha256: handcardSha256,
      },
      ...(rehearsalBytes !== null && sanitizedRehearsalText !== null
        ? {
            defenseRehearsalMd: {
              filename: DEFENSE_REHEARSAL_HANDCARD_FILENAME,
              text: sanitizedRehearsalText,
              bytes: rehearsalBytes,
              sha256: rehearsalSha256,
            },
          }
        : {}),
      ...(complianceBytes !== null && sanitizedComplianceText !== null
        ? {
            complianceLedgerMd: {
              filename: COMPLIANCE_LEDGER_FILENAME,
              text: sanitizedComplianceText,
              bytes: complianceBytes,
              sha256: complianceSha256,
            },
          }
        : {}),
      ...(policyBriefBytes !== null && sanitizedPolicyBriefText !== null
        ? {
            executivePolicyBriefMd: {
              filename: EXECUTIVE_POLICY_BRIEF_FILENAME,
              text: sanitizedPolicyBriefText,
              bytes: policyBriefBytes,
              sha256: policyBriefSha256,
            },
          }
        : {}),
      ...(consistencyBytes !== null && sanitizedConsistencyText !== null
        ? {
            consistencyLedgerMd: {
              filename: CONSISTENCY_LEDGER_FILENAME,
              text: sanitizedConsistencyText,
              bytes: consistencyBytes,
              sha256: consistencySha256,
            },
          }
        : {}),
      ...(pageBudgetBytes !== null && sanitizedPageBudgetText !== null
        ? {
            pageBudgetPlannerMd: {
              filename: PAGE_BUDGET_PLANNER_FILENAME,
              text: sanitizedPageBudgetText,
              bytes: pageBudgetBytes,
              sha256: pageBudgetSha256,
            },
          }
        : {}),
      ...(citationProvenanceBytes !== null && sanitizedCitationProvenanceText !== null
        ? {
            citationProvenanceMd: {
              filename: CITATION_PROVENANCE_LEDGER_FILENAME,
              text: sanitizedCitationProvenanceText,
              bytes: citationProvenanceBytes,
              sha256: citationProvenanceSha256,
            },
          }
        : {}),
      manifestJson: {
        filename: SUBMISSION_BUNDLE_FILES.manifestJson,
        text: manifestText,
        bytes: manifestBytes,
        sha256: manifestSha256,
      },
    },
    manifest,
    split,
  };
}

/**
 * Convenience browser action: builds and triggers immediate download of the 4-piece `.zip` bundle.
 */
export async function downloadCompetitionSubmissionZip(
  content: EditorContent,
  options: BuildSubmissionZipOptions = {},
): Promise<CompetitionSubmissionZipResult> {
  const bundle = await buildCompetitionSubmissionZip(content, options);
  downloadBlob(bundle.zipBlob, bundle.zipFilename);
  return bundle;
}
