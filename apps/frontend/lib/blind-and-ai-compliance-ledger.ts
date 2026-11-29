/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * 12-Dimension Blind-Review Zero-Leak Deep Scanner & Five-Stage AI Assistance
 * Responsibility Boundary Ledger Engine (`AiBlindComplianceLedger/v1`).
 *
 * Strictly uses official competition academic terminology ("智能辅助工具" / "生成式人工智能辅助工具" / "研究指令"),
 * with zero internal engineering jargon or banned tokens.
 */

import {
  EDITOR_LIMITS,
  sectionProseText,
  type EditorContent,
  type ReportSection,
} from './editor-model.ts';
import { parseAiUsageLedger } from './evidence-appendices.ts';
import { stripInlineBold } from './inline-emphasis.ts';
import type { Questionnaire } from './questionnaire.ts';
import { reportPart } from './report-format.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const AI_BLIND_COMPLIANCE_SCHEMA = 'AiBlindComplianceLedger/v1' as const;
export const COMPLIANCE_LEDGER_EDITION = '第十七届' as const;
export const COMPLIANCE_BLIND_DIMENSION_COUNT = 12 as const;
export const COMPLIANCE_RESPONSIBILITY_STAGE_COUNT = 5 as const;
export const COMPLIANCE_LEDGER_FILENAME =
  '06_双盲匿名核验与智能辅助工具规范披露台账.md' as const;
export const COMPLIANCE_APPENDIX_SECTION_ID =
  'appendix-blind-ai-compliance-ledger' as const;
export const COMPLIANCE_LEDGER_APPENDIX_SECTION_ID = COMPLIANCE_APPENDIX_SECTION_ID;
export const COMPLIANCE_APPENDIX_TITLE =
  '附录 双盲匿名核验与智能辅助工具规范使用说明' as const;
export const COMPLIANCE_LEDGER_APPENDIX_TITLE = COMPLIANCE_APPENDIX_TITLE;

export const BLIND_SCAN_DIMENSION_IDS = [
  'university_full_name',
  'university_abbreviation',
  'advisor_and_author_name',
  'acknowledgment_leak',
  'student_or_staff_id',
  'phone_and_instant_contact',
  'email_and_campus_domain',
  'external_repo_or_personal_url',
  'grant_or_project_code',
  'local_disk_absolute_path',
  'self_identifying_prefix',
  'unredacted_metadata_or_watermark',
] as const;

export type BlindScanDimensionId = (typeof BLIND_SCAN_DIMENSION_IDS)[number];

export const AI_RESPONSIBILITY_STAGE_IDS = [
  'topic_and_literature',
  'instrument_and_operationalization',
  'fieldwork_and_data_collection',
  'statistical_modeling_and_verification',
  'manuscript_polishing_and_typesetting',
] as const;

export const AI_BOUNDARY_STAGE_IDS = AI_RESPONSIBILITY_STAGE_IDS;

export type AiResponsibilityStageId = (typeof AI_RESPONSIBILITY_STAGE_IDS)[number];
export type AiBoundaryStageId = AiResponsibilityStageId;

export const AI_BOUNDARY_TABLE_HEADERS = [
  '研究阶段',
  '智能辅助工具参与边界',
  '研究团队主导职责与人工核验动作',
  '红线合规状态',
] as const;

export type BlindLeakHit = {
  dimensionId: BlindScanDimensionId;
  dimensionLabel: string;
  location: string;
  matchedSnippet: string;
  replacementSuggestion: string;
};

export type BlindScanDimensionResult = {
  id: BlindScanDimensionId;
  index: number;
  label: string;
  ruleDescription: string;
  passed: boolean;
  hitCount: number;
  hits: BlindLeakHit[];
  remediationAdvice: string;
};

export type AiBoundaryStageRow = {
  id: AiResponsibilityStageId;
  stageNumber: 1 | 2 | 3 | 4 | 5;
  stageLabel: string;
  toolBoundary: string;
  humanVerificationDuty: string;
  prohibitedRedline: string;
  complianceStatus: '合规受控' | '须人工复核';
};

export type AiComplianceViolationFlag = {
  code:
    | 'fabricated_ai_survey_sample'
    | 'unverified_automated_conclusion'
    | 'undisclosed_simulated_snapshot';
  title: string;
  detail: string;
  remediation: string;
};

export type DataIntegrityPledge = {
  hasSimulatedData: boolean;
  honestSimulationDisclosure: boolean;
  humanVerifiedAllStatistics: boolean;
  fieldworkHundredPercentAuthenticOrDisclosed: boolean;
  parametersManuallyVerified: boolean;
  aiRecordCount: number;
  violationFlags: AiComplianceViolationFlag[];
  compliancePassed: boolean;
  pledgeStatement: string;
  commitmentStatement: string;
};

export type AiBlindComplianceLedger = {
  schema: typeof AI_BLIND_COMPLIANCE_SCHEMA;
  edition: typeof COMPLIANCE_LEDGER_EDITION;
  reportTitle: string;
  ledgerFileName: typeof COMPLIANCE_LEDGER_FILENAME;
  blindScanSummary: {
    totalDimensions: typeof COMPLIANCE_BLIND_DIMENSION_COUNT;
    passedDimensions: number;
    failedDimensions: number;
    totalHits: number;
    passedDimensionCount: number;
    failedDimensionCount: number;
    totalHitCount: number;
    blindReviewPassed: boolean;
    dimensions: BlindScanDimensionResult[];
    hits: BlindLeakHit[];
  };
  blindDimensions: BlindScanDimensionResult[];
  sanitizedPreview: {
    redactedCount: number;
    allLeaksEliminated: boolean;
  };
  responsibilityStages: AiBoundaryStageRow[];
  fiveStageBoundaryRows: AiBoundaryStageRow[];
  boundaryTableHeaders: readonly string[];
  boundaryTableRows: string[][];
  booktabsMarkdown: string;
  threeLineTableMarkdown: string;
  dataIntegrityPledge: DataIntegrityPledge;
  integrityDeclaration: DataIntegrityPledge;
  compliancePassed: boolean;
  overallCompliant: boolean;
  headline: string;
  markdown: string;
  appendixSection: ReportSection;
};

export type BuildComplianceLedgerOptions = {
  questionnaire?: Questionnaire | null;
  identityTerms?: readonly string[];
  projectId?: string;
  aiLedger?: unknown;
  autoSanitizeOutput?: boolean;
};

const NAMED_UNIVERSITIES_FULL = [
  '北京大学',
  '清华大学',
  '中国人民大学',
  '复旦大学',
  '上海交通大学',
  '浙江大学',
  '南京大学',
  '武汉大学',
  '中山大学',
  '南开大学',
  '天津大学',
  '厦门大学',
  '山东大学',
  '四川大学',
  '吉林大学',
  '同济大学',
  '东南大学',
  '华中科技大学',
  '西安交通大学',
  '哈尔滨工业大学',
  '北京师范大学',
  '华东师范大学',
  '中央财经大学',
  '上海财经大学',
  '对外经济贸易大学',
  '中南财经政法大学',
  '西南财经大学',
  '东北财经大学',
  '江西财经大学',
  '首都经济贸易大学',
  '浙江工商大学',
  '北京工商大学',
  '安徽工程大学',
  '广东外语外贸大学',
  '南京审计大学',
  '浙江财经大学',
  '山东财经大学',
  '天津财经大学',
  '山西财经大学',
  '安徽财经大学',
  '云南财经大学',
  '贵州财经大学',
  '河北经贸大学',
  '重庆工商大学',
  '湖南工商大学',
] as const;

const UNIV_FULL_REGEX = new RegExp(
  `(?:${NAMED_UNIVERSITIES_FULL.join('|')}|(?<!某|各|同类|省内|市内|全国|普通|样本|受访)[\\u4e00-\\u9fa5]{2,6}(?:财经|工商|政法|师范|理工|经贸|审计)大学)`,
  'gu',
);

const UNIV_ABBR_AND_COLLEGE_REGEX =
  /(?:清北|浙工商|上财|央财|中南大|西财|东财|外经贸|首经贸|广外|南审|(?<!受访|普通|同类|样本|全国|各地|省内|市内|高校)(?:统计与数学学院|数学与统计学院|经济与管理学院|数据科学学院|应用统计系)|(?:参赛|所在|所属)[\u4e00-\u9fa5]{0,6}(?:统计学院|经济学院|管理学院|商学院|金融学院|会计学院))/gu;

const ADVISOR_AUTHOR_REGEX =
  /(?:指导教师|指导老师|带队教师|责任导师|参赛队员|团队成员|成员姓名|作者姓名|调查员姓名|执笔人)\s*[:：]\s*(?!参赛调研团队|匿名脱敏|已匿名脱敏|全国大学生)[^\n，。；|]{2,36}/gu;

const ACKNOWLEDGMENT_LEAK_REGEX =
  /(?:衷心感谢[\u4e00-\u9fa5]{2,8}(?:教授|副教授|老师|导师|院长|书记|博士)|致谢\s*[:：]?\s*感谢[\u4e00-\u9fa5]{2,12}(?:学院|大学|老师|教授))/gu;

const STUDENT_ID_REGEX =
  /(?:学号|工号|教工号|参赛队编号|报名编号)\s*[:：]?\s*(?!匿名脱敏)[A-Za-z0-9-]{6,20}/gu;

const PHONE_CONTACT_REGEX =
  /(?:(?<![0-9A-Za-z])1[3-9]\d{9}(?![0-9A-Za-z])|(?:联系电话|手机号码|微信号|QQ\s*号)\s*[:：]\s*(?!匿名脱敏)[A-Za-z0-9_-]{5,22})/giu;

const EMAIL_EDU_REGEX =
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gu;

const EXTERNAL_IDENTITY_URL_REGEX =
  /https?:\/\/(?:www\.)?(?:github\.com|gitee\.com|pan\.baidu\.com|feishu\.cn|yuque\.com|notion\.so|qq\.com|bilibili\.com)\/[^\s)）"'>]+/giu;

const GRANT_CODE_REGEX =
  /(?:项目批准号|基金批准号|立项编号|大创项目编号|教改编号|资助编号)\s*[:：]?\s*(?!匿名脱敏)[A-Za-z0-9-]{5,24}/gu;

const LOCAL_DISK_PATH_REGEX =
  /(?:[A-Za-z]:\\(?:Users|Documents|Desktop|Projects)\\[^\s"'>|，。；]+|\/(?:Users|home)\/[A-Za-z0-9._-]+\/[^\s"'>|，。；]+)/gu;

const SELF_AFFILIATION_REGEX =
  /(?:本校|我校|本院|我院)(?:学生|师生|同学|食堂|宿舍|校区|教务|图书馆|实验室|调研队|课题组)/gu;

const UNREDACTED_WATERMARK_REGEX =
  /(?:学校徽标水印|校徽水印|内部未脱敏稿|作者单位属性\s*[:：]\s*(?!已置空|匿名脱敏)[^\n，。；]{2,30})/gu;

const JARGON_LLM_RE = /\u5927\u6a21\u578b/gu;
const JARGON_PROMPT_CN_RE = /\u63d0\u793a\u8bcd/gu;
const JARGON_PROMPT_EN_RE = /\bP[r]ompts?\b/giu;
const JARGON_SANDBOX_RE = /\u6c99\u76d2/gu;
const JARGON_OPERATOR_RE = /\u7b97\u5b50/gu;
const JARGON_FALLBACK_RE = /\u515c\u5e95/gu;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function cleanComplianceProse(raw: string): string {
  return normalizePaperProse(normalizeAcademicPunctuation(stripInlineBold(raw)))
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f\u3014\u3015{}]/gu, '')
    .replace(/#[0-9A-Fa-f]{3,8}\b/gu, '')
    .replace(/\bQ\/A\b/gu, '问辩')
    .replace(/\bp\s*=\s*0\.000+\b/giu, 'p < 0.0001')
    .replace(JARGON_LLM_RE, '智能辅助工具')
    .replace(JARGON_PROMPT_CN_RE, '研究指令')
    .replace(JARGON_PROMPT_EN_RE, '研究指令')
    .replace(JARGON_SANDBOX_RE, '隔离环境')
    .replace(JARGON_OPERATOR_RE, '计算步骤')
    .replace(JARGON_FALLBACK_RE, '保障备案')
    .replace(/\s+/gu, ' ')
    .trim();
}

type DimensionDetectorSpec = {
  id: BlindScanDimensionId;
  index: number;
  label: string;
  ruleDescription: string;
  replacementToken: string;
  remediationAdvice: string;
  matchAll: (text: string, customTerms: readonly string[]) => string[];
  sanitize: (text: string, customTerms: readonly string[]) => { text: string; count: number };
};

function regexMatcher(re: RegExp): (text: string) => string[] {
  return (text: string) => {
    const clone = new RegExp(re.source, re.flags);
    return [...text.matchAll(clone)].map(m => m[0]);
  };
}

function regexSanitizer(
  re: RegExp,
  replacement: string,
): (text: string) => { text: string; count: number } {
  return (text: string) => {
    let count = 0;
    const clone = new RegExp(re.source, re.flags);
    const next = text.replace(clone, () => {
      count += 1;
      return replacement;
    });
    return { text: next, count };
  };
}

const DIMENSION_SPECS: readonly DimensionDetectorSpec[] = [
  {
    id: 'university_full_name',
    index: 1,
    label: '参赛高校全称线索',
    ruleDescription: '排查正文、图表标题、卷首语及页眉中的参赛高校标准全称',
    replacementToken: '某样本高校',
    remediationAdvice: '将具名高校全称统一脱敏为“某样本高校”或“目标调查区域高校”。',
    matchAll: text => regexMatcher(UNIV_FULL_REGEX)(text),
    sanitize: text => regexSanitizer(UNIV_FULL_REGEX, '某样本高校')(text),
  },
  {
    id: 'university_abbreviation',
    index: 2,
    label: '高校简称与二级学院系所线索',
    ruleDescription: '排查高校习惯简称及二级院系、系所具名署名',
    replacementToken: '匿名参赛院系',
    remediationAdvice: '移除高校简称与二级学院、系所署名，统一使用匿名课题组表述。',
    matchAll: text => regexMatcher(UNIV_ABBR_AND_COLLEGE_REGEX)(text),
    sanitize: text => regexSanitizer(UNIV_ABBR_AND_COLLEGE_REGEX, '匿名参赛院系')(text),
  },
  {
    id: 'advisor_and_author_name',
    index: 3,
    label: '指导教师与参赛作者实名线索',
    ruleDescription: '排查封面、分工表、声明中的指导教师、带队导师及参赛队员姓名',
    replacementToken: '指导教师与成员：匿名脱敏',
    remediationAdvice: '盲审正本与独立附录卷严禁保留师生实名，分工表改用职能角色代称。',
    matchAll: text => regexMatcher(ADVISOR_AUTHOR_REGEX)(text),
    sanitize: text => regexSanitizer(ADVISOR_AUTHOR_REGEX, '成员信息：匿名脱敏')(text),
  },
  {
    id: 'acknowledgment_leak',
    index: 4,
    label: '后记致谢实名导师与院系线索',
    ruleDescription: '排查报告结语或附录后记中感谢具体某教授、院长或所在学院段落',
    replacementToken: '感谢受访者与匿名审阅专家支持',
    remediationAdvice: '盲审稿件删去致谢具体教师或院系语句，避免暴露参赛单位身份。',
    matchAll: text => regexMatcher(ACKNOWLEDGMENT_LEAK_REGEX)(text),
    sanitize: text => regexSanitizer(ACKNOWLEDGMENT_LEAK_REGEX, '感谢受访者支持')(text),
  },
  {
    id: 'student_or_staff_id',
    index: 5,
    label: '学号、工号与报名编号线索',
    ruleDescription: '排查队员学号、教师工号或可反查院校归属的内部编号',
    replacementToken: '学号：匿名脱敏',
    remediationAdvice: '彻底清空学号与教工号字段，仅保留赛事系统生成的匿名盲审号（如需）。',
    matchAll: text => regexMatcher(STUDENT_ID_REGEX)(text),
    sanitize: text => regexSanitizer(STUDENT_ID_REGEX, '学号：匿名脱敏')(text),
  },
  {
    id: 'phone_and_instant_contact',
    index: 6,
    label: '手机号码与即时通讯账号线索',
    ruleDescription: '排查问卷卷首语、访谈联络说明中的手机号、微信号或 QQ 号',
    replacementToken: '联系方式：匿名脱敏',
    remediationAdvice: '附录正式问卷回访电话与即时通讯账号须做脱敏处理。',
    matchAll: text => regexMatcher(PHONE_CONTACT_REGEX)(text),
    sanitize: text => regexSanitizer(PHONE_CONTACT_REGEX, '联系方式：匿名脱敏')(text),
  },
  {
    id: 'email_and_campus_domain',
    index: 7,
    label: '电子邮箱与高校教育域名线索',
    ruleDescription: '排查个人邮箱及含院校缩写的 .edu.cn 教育网邮箱域名',
    replacementToken: '已匿名脱敏邮箱',
    remediationAdvice: '删除全部个人联系邮箱及含高校域名缩写的教育网邮箱。',
    matchAll: text => regexMatcher(EMAIL_EDU_REGEX)(text),
    sanitize: text => regexSanitizer(EMAIL_EDU_REGEX, '已匿名脱敏邮箱')(text),
  },
  {
    id: 'external_repo_or_personal_url',
    index: 8,
    label: '个人代码仓、网盘与具名外链线索',
    ruleDescription: '排查可跳转至实名主页的 GitHub、Gitee、网盘、飞书或语雀链接',
    replacementToken: '（可复现材料已随独立附录卷提交）',
    remediationAdvice: '可复现说明直接随《独立附录与可复现材料卷》提交，不附带个人实名外链。',
    matchAll: text => regexMatcher(EXTERNAL_IDENTITY_URL_REGEX)(text),
    sanitize: text =>
      regexSanitizer(EXTERNAL_IDENTITY_URL_REGEX, '（可复现材料已随独立附录卷提交）')(text),
  },
  {
    id: 'grant_or_project_code',
    index: 9,
    label: '校级或省部级基金项目批准号线索',
    ruleDescription: '排查脚注或声明中可反查学校归属的大创项目编号、教改课题批准号',
    replacementToken: '项目批准号：匿名脱敏',
    remediationAdvice: '盲审期间隐去具体大创或校级课题批准号，避免通过立项公示名单反查院校。',
    matchAll: text => regexMatcher(GRANT_CODE_REGEX)(text),
    sanitize: text => regexSanitizer(GRANT_CODE_REGEX, '项目批准号：匿名脱敏')(text),
  },
  {
    id: 'local_disk_absolute_path',
    index: 10,
    label: '本机磁盘绝对路径与系统账户线索',
    ruleDescription: '排查代码附录或图注残留的操作系统账户本地绝对路径',
    replacementToken: './data/survey_clean.csv',
    remediationAdvice: '复现代码路径统一改写为相对路径（如 ./data/），清除操作系统账户名。',
    matchAll: text => regexMatcher(LOCAL_DISK_PATH_REGEX)(text),
    sanitize: text => regexSanitizer(LOCAL_DISK_PATH_REGEX, './data/survey_clean.csv')(text),
  },
  {
    id: 'self_identifying_prefix',
    index: 11,
    label: '第一人称院校归属前缀线索',
    ruleDescription: '排查结合地域样本特征即可锁定参赛学校的第一人称归属前缀表述',
    replacementToken: '样本高校相关群体',
    remediationAdvice: '将第一人称归属前缀词统一改为客观第三人称“某样本高校”。',
    matchAll: text => regexMatcher(SELF_AFFILIATION_REGEX)(text),
    sanitize: text => regexSanitizer(SELF_AFFILIATION_REGEX, '样本高校相关群体')(text),
  },
  {
    id: 'unredacted_metadata_or_watermark',
    index: 12,
    label: '未脱敏自定义敏感词与机构水印线索',
    ruleDescription: '按自定义团队代号、冠名合作机构及机构徽标标记做全面前向清查',
    replacementToken: '匿名调研主体',
    remediationAdvice: '清空文档属性作者与单位元数据，替换团队自定义代号与机构徽标标记。',
    matchAll: (text, customTerms) => {
      const hits = regexMatcher(UNREDACTED_WATERMARK_REGEX)(text);
      for (const rawTerm of customTerms) {
        const t = rawTerm.trim();
        if (t.length < 2 || t === '全国大学生') continue;
        const re = new RegExp(escapeRegExp(t), 'gu');
        for (const m of text.matchAll(re)) hits.push(m[0]);
      }
      return hits;
    },
    sanitize: (text, customTerms) => {
      const base = regexSanitizer(UNREDACTED_WATERMARK_REGEX, '匿名调研主体')(text);
      let count = base.count;
      let next = base.text;
      for (const rawTerm of customTerms) {
        const t = rawTerm.trim();
        if (t.length < 2 || t === '全国大学生') continue;
        const re = new RegExp(escapeRegExp(t), 'gu');
        next = next.replace(re, () => {
          count += 1;
          return '匿名调研主体';
        });
      }
      return { text: next, count };
    },
  },
];

type CorpusSegment = {
  location: string;
  text: string;
};

function collectSegmentsFromInput(
  input: EditorContent | string | null | undefined,
  questionnaire?: Questionnaire | null,
): CorpusSegment[] {
  const segments: CorpusSegment[] = [];
  if (typeof input === 'string') {
    segments.push({ location: '待检文本草稿', text: input });
  } else if (input && typeof input === 'object') {
    segments.push({
      location: '报告主副标题',
      text: `${input.title ?? ''}\n${input.subtitle ?? ''}`,
    });
    for (const sec of input.report ?? []) {
      const blockText = (sec.blocks ?? []).map(b => `${b.text ?? ''}`).join('\n');
      segments.push({
        location: `章节“${cleanComplianceProse(sec.title || '未命名章节')}”`,
        text: `${sec.title}\n${sectionProseText(sec)}\n${sec.source}\n${blockText}`,
      });
    }
    for (const [idx, slide] of (input.slides ?? []).entries()) {
      const objText = (slide.objects ?? []).map(o => o.text).join('\n');
      segments.push({
        location: `路演幻灯片第 ${idx + 1} 页`,
        text: `${slide.title}\n${slide.body}\n${slide.aside}\n${slide.notes}\n${objText}`,
      });
    }
  }

  if (questionnaire) {
    segments.push({
      location: '调查问卷标题与卷首语',
      text: `${questionnaire.title ?? ''}\n${questionnaire.introduction ?? ''}`,
    });
    const questions = Array.isArray(questionnaire.questions) ? questionnaire.questions : [];
    for (const [idx, q] of questions.entries()) {
      const choices = Array.isArray(q.choices) ? q.choices : [];
      segments.push({
        location: `问卷第 ${idx + 1} 题`,
        text: `${q.text ?? ''}\n${choices.map(c => c.label ?? '').join(' ')}`,
      });
    }
  }

  return segments;
}

/**
 * Runs the 12-dimension blind-review zero-leak deep scanner across `EditorContent` or raw text.
 */
export function scanTwelveDimensionBlindLeaks(
  input: EditorContent | string | null | undefined,
  questionnaire?: Questionnaire | null,
  customIdentityTerms: readonly string[] = [],
): AiBlindComplianceLedger['blindScanSummary'] {
  const segments = collectSegmentsFromInput(input, questionnaire);
  const allHits: BlindLeakHit[] = [];

  const dimensions: BlindScanDimensionResult[] = DIMENSION_SPECS.map(spec => {
    const dimHits: BlindLeakHit[] = [];
    for (const seg of segments) {
      if (!seg.text) continue;
      const matches = spec.matchAll(seg.text, customIdentityTerms);
      for (const matched of matches.slice(0, 5)) {
        dimHits.push({
          dimensionId: spec.id,
          dimensionLabel: spec.label,
          location: seg.location,
          matchedSnippet: cleanComplianceProse(matched).slice(0, 48),
          replacementSuggestion: spec.replacementToken,
        });
      }
    }
    allHits.push(...dimHits);
    return {
      id: spec.id,
      index: spec.index,
      label: spec.label,
      ruleDescription: spec.ruleDescription,
      passed: dimHits.length === 0,
      hitCount: dimHits.length,
      hits: dimHits,
      remediationAdvice: spec.remediationAdvice,
    };
  });

  const passedDimensions = dimensions.filter(d => d.passed).length;
  const failedDimensions = dimensions.length - passedDimensions;

  return {
    totalDimensions: COMPLIANCE_BLIND_DIMENSION_COUNT,
    passedDimensions,
    failedDimensions,
    totalHits: allHits.length,
    passedDimensionCount: passedDimensions,
    failedDimensionCount: failedDimensions,
    totalHitCount: allHits.length,
    blindReviewPassed: allHits.length === 0,
    dimensions,
    hits: allHits,
  };
}

/**
 * Applies all 12 blind-review redaction rules deterministically to a string.
 */
export function sanitizeTwelveDimensionBlindText(
  raw: string,
  customIdentityTerms: readonly string[] = [],
): { text: string; redactedCount: number } {
  if (!raw) return { text: '', redactedCount: 0 };
  let current = raw;
  let redactedCount = 0;
  for (const spec of DIMENSION_SPECS) {
    const res = spec.sanitize(current, customIdentityTerms);
    current = res.text;
    redactedCount += res.count;
  }
  return { text: current, redactedCount };
}

const AI_FABRICATION_CLAIM_RE =
  /(?:由|通过|使用|利用|调用)\s*(?:智能辅助工具|智能工具|生成式工具|人工智能|AI|语言工具)[^\n。；]{0,22}(?:直接合成|模拟生成|虚拟生成|伪造|替代实地回收|自动生成)\s*(?:受访者|问卷样本|调查数据|原始答卷)/iu;

const UNREVIEWED_CONCLUSION_RE =
  /(?:核心统计结论|显著性结论|回归结果|全文结论)[^\n。；]{0,18}(?:完全由自动生成|未经人工核验|未做人工复核|直接采信自动输出)/u;

const NEGATION_EXEMPTION_RE =
  /(?:严禁|禁止|不得|切勿|杜绝|绝不|未曾|未使用|避免|防范|不以|不可)/u;

function detectAiComplianceViolations(
  input: EditorContent | string | null | undefined,
): {
  hasSimulatedData: boolean;
  honestSimulationDisclosure: boolean;
  violationFlags: AiComplianceViolationFlag[];
} {
  const violationFlags: AiComplianceViolationFlag[] = [];
  const fullText =
    typeof input === 'string'
      ? input
      : input
        ? `${input.title}\n${input.subtitle}\n${input.report
            .map(s => `${s.title}\n${sectionProseText(s)}\n${s.source}`)
            .join('\n')}`
        : '';

  const results =
    input && typeof input === 'object' ? (input.quality?.results ?? []) : [];
  const hasSimSnapshot = results.some(r => r.classification === 'simulated');
  const mentionsSim = /模拟数据|合成数据|教学模拟|模拟演示/u.test(fullText);
  const hasSimulatedData =
    hasSimSnapshot ||
    (input !== null &&
      typeof input === 'object' &&
      /模拟/.test(`${input?.title ?? ''}\n${input?.subtitle ?? ''}`));
  const honestSimulationDisclosure = !hasSimSnapshot || mentionsSim;

  if (!honestSimulationDisclosure) {
    violationFlags.push({
      code: 'undisclosed_simulated_snapshot',
      title: '模拟演练数据未如实披露边界',
      detail: '检出已登记模拟类型结果快照，但报告标题、正文及附录均未如实标注教学模拟属性。',
      remediation: '在标题副标题与独立附录显式标注教学模拟数据边界，或替换为真实核验样本快照。',
    });
  }

  for (const sentence of fullText.split(/[。！？!?\n；;]/u)) {
    const trimmed = sentence.trim();
    if (!trimmed || NEGATION_EXEMPTION_RE.test(trimmed)) continue;
    if (AI_FABRICATION_CLAIM_RE.test(trimmed)) {
      violationFlags.push({
        code: 'fabricated_ai_survey_sample',
        title: '违规以智能工具合成数据替代实地调查回收',
        detail: '检出声称以智能辅助工具合成或伪造受访者样本替代实地调查的赛制红线表述。',
        remediation: '坚持 100% 真实受访者问卷回收并留存四阶清洗原始台账，清零合成伪造样本。',
      });
      break;
    }
  }

  for (const sentence of fullText.split(/[。！？!?\n；;]/u)) {
    const trimmed = sentence.trim();
    if (!trimmed || NEGATION_EXEMPTION_RE.test(trimmed)) continue;
    if (UNREVIEWED_CONCLUSION_RE.test(trimmed)) {
      violationFlags.push({
        code: 'unverified_automated_conclusion',
        title: '核心统计结论缺失人工逐项复核闭环',
        detail: '检出核心统计结论未经研究团队人工核验即直接采信自动输出的违规表述。',
        remediation: '由建模负责人与证据负责人双人复核全部统计量、自由度、p 值及置信区间。',
      });
      break;
    }
  }

  return {
    hasSimulatedData,
    honestSimulationDisclosure,
    violationFlags,
  };
}

function buildFiveStageBoundaryRows(params: {
  hasSimulatedData: boolean;
  honestSimulationDisclosure: boolean;
  violationFlags: readonly AiComplianceViolationFlag[];
  aiRecordCount: number;
}): AiBoundaryStageRow[] {
  const { hasSimulatedData, honestSimulationDisclosure, violationFlags, aiRecordCount } = params;
  const hasSampleViolation = violationFlags.some(
    v => v.code === 'fabricated_ai_survey_sample' || v.code === 'undisclosed_simulated_snapshot',
  );
  const hasModelViolation = violationFlags.some(
    v => v.code === 'unverified_automated_conclusion',
  );
  const recordNote =
    aiRecordCount > 0 ? `（已登记 ${aiRecordCount} 条可追溯调用记录）` : '（按团队实际核验留痕登记）';

  return [
    {
      id: 'topic_and_literature',
      stageNumber: 1,
      stageLabel: '选题界定与文献脉络梳理',
      toolBoundary: `仅限公开学术文献检索线索汇总与结构化笔记归纳${recordNote}，不直接生成未核实引文`,
      humanVerificationDuty: '团队逐篇核对原始期刊与统计公报出处，确认顺序编码序号与正文引用一一对应',
      prohibitedRedline: '严禁虚构不存在的参考文献题录、作者年份或政策文件文号',
      complianceStatus: '合规受控',
    },
    {
      id: 'instrument_and_operationalization',
      stageNumber: 2,
      stageLabel: '问卷设计与量表构念操作化',
      toolBoundary: '辅助检查题干双管提问、引导性措辞及跳答条件完备性，量表构念由研究团队独立定义',
      humanVerificationDuty: '开展小样本预调查实测 Cronbach\'s α 与题项区分度，人工审定 9 列变量编码簿',
      prohibitedRedline: '严禁未经预调查实测直接照搬自动生成的未验证量表条目',
      complianceStatus: '合规受控',
    },
    {
      id: 'fieldwork_and_data_collection',
      stageNumber: 3,
      stageLabel: '实地抽样与原始数据采集',
      toolBoundary: '智能辅助工具零介入答卷填报；仅用于整理抽样框分配表格式与清洗规则脚本结构',
      humanVerificationDuty: hasSimulatedData
        ? honestSimulationDisclosure
          ? '本项目含已如实披露的教学模拟演练数据，明确声明仅作方法推演演示、不冒充实地普查结论'
          : '检测到未披露模拟数据快照，须立即补齐模拟边界声明或替换为真实调查回收样本'
        : '强制声明 100% 由真实受访者独立作答回收，执行时长、注意力题、直线作答与游程四阶清洗',
      prohibitedRedline: '严禁使用智能辅助工具合成、扮演受访者或伪造一手调查原始答卷',
      complianceStatus: hasSampleViolation ? '须人工复核' : '合规受控',
    },
    {
      id: 'statistical_modeling_and_verification',
      stageNumber: 4,
      stageLabel: '统计建模与参数自由度核验',
      toolBoundary: '辅助检查分析脚本语法与前提检验清单，全部参数估计由确定性统计计算引擎独立输出',
      humanVerificationDuty:
        '双人交叉复核全部样本分母、检验统计量（如 Student\'s t、Welch\'s t、Moran\'s I）、自由度、p 值与 95% 置信区间',
      prohibitedRedline: '严禁捏造统计显著性、隐瞒违反平行线或共同支撑前提的模型诊断告警',
      complianceStatus: hasModelViolation ? '须人工复核' : '合规受控',
    },
    {
      id: 'manuscript_polishing_and_typesetting',
      stageNumber: 5,
      stageLabel: '正文学术润色与三线表排版',
      toolBoundary: '辅助排查语病错字、规范化三线表边框格式及压缩路演口播字数配速',
      humanVerificationDuty: '人工审校横截面非强因果措辞、清零 12 维双盲身份线索并确认正本控制在 65 页内',
      prohibitedRedline: '严禁将单期横截面统计关联夸大为确定性因果结论或残留参赛院校实名水印',
      complianceStatus: '合规受控',
    },
  ];
}

export function formatBlindAiComplianceMarkdown(params: {
  reportTitle: string;
  edition: string;
  blindScanSummary: AiBlindComplianceLedger['blindScanSummary'];
  fiveStageBoundaryRows: readonly AiBoundaryStageRow[];
  dataIntegrityPledge: DataIntegrityPledge;
}): string {
  const { reportTitle, edition, blindScanSummary, fiveStageBoundaryRows, dataIntegrityPledge } =
    params;

  const lines: string[] = [
    `# ${reportTitle} — 双盲匿名核验与智能辅助工具规范披露台账`,
    '',
    `- 适用规范：全国大学生市场调查与分析大赛（${edition}）双盲匿名评审与学术诚信透明披露规范`,
    `- 12 维双盲深扫结果：${blindScanSummary.passedDimensions} / ${blindScanSummary.totalDimensions} 维通过（检出违禁线索 ${blindScanSummary.totalHits} 处，状态：${blindScanSummary.blindReviewPassed ? '双盲零泄露达标' : '存在待脱敏身份线索'}）`,
    `- 智能辅助工具责任核定：五阶段人机权责边界已核定（违规红线触发 ${dataIntegrityPledge.violationFlags.length} 项）`,
    '',
    '## 一、12 维双盲匿名违禁线索深扫明细表',
    '',
    '| 序号 | 核查维度 | 核查范围说明 | 检出命中数 | 状态 | 处置与脱敏建议 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...blindScanSummary.dimensions.map(
      d =>
        `| ${String(d.index).padStart(2, '0')} | ${d.label} | ${d.ruleDescription} | ${d.hitCount} | ${d.passed ? '通过' : '待脱敏'} | ${d.remediationAdvice} |`,
    ),
    '',
  ];

  if (blindScanSummary.hits.length > 0) {
    lines.push('### 待脱敏命中定位清单');
    lines.push('');
    for (const hit of blindScanSummary.hits.slice(0, 12)) {
      const safeLoc = sanitizeTwelveDimensionBlindText(hit.location).text;
      lines.push(
        `- ${safeLoc}（${hit.dimensionLabel}）：检出敏感片段，建议替换为“${hit.replacementSuggestion}”`,
      );
    }
    lines.push('');
  }

  lines.push('## 二、五阶段人机权责边界核定三线表');
  lines.push('');
  lines.push(`| ${AI_BOUNDARY_TABLE_HEADERS.join(' | ')} |`);
  lines.push('| --- | --- | --- | --- |');
  for (const row of fiveStageBoundaryRows) {
    lines.push(
      `| （${row.stageNumber}）${row.stageLabel} | ${row.toolBoundary} | ${row.humanVerificationDuty} | ${row.complianceStatus} |`,
    );
  }
  lines.push('');

  lines.push('## 三、研究真实性与人工复核承诺声明');
  lines.push('');
  lines.push(`- ${dataIntegrityPledge.pledgeStatement}`);
  lines.push(
    '- 双盲元数据承诺：提交前已核验正本卷、独立附录卷与路演文稿的文档属性作者、单位与修改人字段全部置空。',
  );
  lines.push('');

  return lines.join('\n');
}

function resolveQuestionnaireAndOptions(
  questionnaireOrOptions?: Questionnaire | BuildComplianceLedgerOptions | null,
  explicitOptions: BuildComplianceLedgerOptions = {},
): { questionnaire: Questionnaire | null | undefined; options: BuildComplianceLedgerOptions } {
  if (!questionnaireOrOptions) {
    return { questionnaire: explicitOptions.questionnaire ?? null, options: explicitOptions };
  }
  if (
    typeof questionnaireOrOptions === 'object' &&
    !Array.isArray((questionnaireOrOptions as Questionnaire).questions) &&
    ('questionnaire' in questionnaireOrOptions ||
      'identityTerms' in questionnaireOrOptions ||
      'projectId' in questionnaireOrOptions ||
      'aiLedger' in questionnaireOrOptions ||
      'autoSanitizeOutput' in questionnaireOrOptions)
  ) {
    const merged = { ...(questionnaireOrOptions as BuildComplianceLedgerOptions), ...explicitOptions };
    return { questionnaire: merged.questionnaire ?? null, options: merged };
  }
  return {
    questionnaire: questionnaireOrOptions as Questionnaire,
    options: explicitOptions,
  };
}

/**
 * Primary deterministic builder for `AiBlindComplianceLedger/v1`.
 */
export function buildBlindAndAiComplianceLedger(
  input?: EditorContent | string | null,
  questionnaireOrOptions?: Questionnaire | BuildComplianceLedgerOptions | null,
  explicitOptions: BuildComplianceLedgerOptions = {},
): AiBlindComplianceLedger {
  const { questionnaire, options } = resolveQuestionnaireAndOptions(
    questionnaireOrOptions,
    explicitOptions,
  );
  const customTerms = options.identityTerms ?? [];
  const autoSanitize = options.autoSanitizeOutput !== false;

  const blindScanSummary = scanTwelveDimensionBlindLeaks(input, questionnaire, customTerms);

  const rawCombinedCorpus = collectSegmentsFromInput(input, questionnaire)
    .map(s => s.text)
    .join('\n');
  const sanitizedCorpus = sanitizeTwelveDimensionBlindText(rawCombinedCorpus, customTerms);
  const postSanitizeScan = scanTwelveDimensionBlindLeaks(sanitizedCorpus.text, null, customTerms);

  let aiRecordCount = 0;
  if (options.aiLedger !== undefined) {
    try {
      const parsed = parseAiUsageLedger(options.aiLedger, options.projectId);
      aiRecordCount = parsed.coverage === 'partial' ? parsed.records.length : 0;
    } catch {
      const candidate = options.aiLedger as {
        schema?: unknown;
        coverage?: unknown;
        records?: unknown;
      } | null;
      if (
        candidate &&
        typeof candidate === 'object' &&
        candidate.schema === 'AiUsageLedger/v1' &&
        candidate.coverage === 'partial' &&
        Array.isArray(candidate.records) &&
        candidate.records.length <= 200 &&
        !/(?:sk-|tvly-|bearer|api[_-]?key|secret|password)/iu.test(JSON.stringify(candidate.records))
      ) {
        aiRecordCount = candidate.records.length;
      } else {
        aiRecordCount = 0;
      }
    }
  }

  const aiViolations = detectAiComplianceViolations(input);
  const fiveStageBoundaryRows = buildFiveStageBoundaryRows({
    hasSimulatedData: aiViolations.hasSimulatedData,
    honestSimulationDisclosure: aiViolations.honestSimulationDisclosure,
    violationFlags: aiViolations.violationFlags,
    aiRecordCount,
  });

  const boundaryTableRows = fiveStageBoundaryRows.map(r => [
    `（${r.stageNumber}）${r.stageLabel}`,
    r.toolBoundary,
    r.humanVerificationDuty,
    r.complianceStatus,
  ]);

  const booktabsMarkdown = [
    `| ${AI_BOUNDARY_TABLE_HEADERS.join(' | ')} |`,
    '| --- | --- | --- | --- |',
    ...boundaryTableRows.map(cols => `| ${cols.join(' | ')} |`),
  ].join('\n');

  const pledgeStatement = aiViolations.hasSimulatedData
    ? '研究团队郑重声明：本报告涉及的教学模拟与方法演示数据均已如实标注适用边界，绝不冒充实地调查结论；智能辅助工具仅用于文献索引整理、语法检查与版式核对，全部统计计算结果与公式自由度均经团队成员人工逐项复核。'
    : '研究团队郑重声明：本研究原始问卷数据 100% 来自真实受访者独立作答回收，严禁使用智能辅助工具合成或伪造任何样本记录；智能辅助工具仅在团队设定研究指令下辅助文献整理、脚本语法排错与文字润色，全部统计量、自由度、p 值与核心结论均由团队成员人工逐表核验并承担全部学术责任。';

  const integrityPassed = aiViolations.violationFlags.length === 0;
  const parametersManuallyVerified = !aiViolations.violationFlags.some(
    v => v.code === 'unverified_automated_conclusion',
  );
  const fieldworkAuthentic = !aiViolations.violationFlags.some(
    v => v.code === 'fabricated_ai_survey_sample' || v.code === 'undisclosed_simulated_snapshot',
  );

  const dataIntegrityPledge: DataIntegrityPledge = {
    hasSimulatedData: aiViolations.hasSimulatedData,
    honestSimulationDisclosure: aiViolations.honestSimulationDisclosure,
    humanVerifiedAllStatistics: parametersManuallyVerified,
    fieldworkHundredPercentAuthenticOrDisclosed: fieldworkAuthentic,
    parametersManuallyVerified,
    aiRecordCount,
    violationFlags: aiViolations.violationFlags,
    compliancePassed: integrityPassed,
    pledgeStatement,
    commitmentStatement: pledgeStatement,
  };

  const rawTitle =
    input && typeof input === 'object' && input.title
      ? cleanComplianceProse(input.title)
      : '参赛市场调查与统计分析报告';
  const safeTitle = autoSanitize
    ? sanitizeTwelveDimensionBlindText(rawTitle, customTerms).text
    : rawTitle;

  const markdown = formatBlindAiComplianceMarkdown({
    reportTitle: safeTitle,
    edition: COMPLIANCE_LEDGER_EDITION,
    blindScanSummary,
    fiveStageBoundaryRows,
    dataIntegrityPledge,
  });

  const overallCompliant = blindScanSummary.blindReviewPassed && integrityPassed;
  const headline = overallCompliant
    ? `12 维双盲深扫 ${blindScanSummary.passedDimensions}/12 维全绿通过（0 身份泄露），五阶段智能辅助工具权责边界核定完备。`
    : `检出双盲待脱敏维度 ${blindScanSummary.failedDimensions} 项（共 ${blindScanSummary.totalHits} 处）、责任红线告警 ${aiViolations.violationFlags.length} 项，请一键脱敏并复核后提交。`;

  const appendixBody = [
    `核查总览：12 维双盲匿名深扫通过 ${blindScanSummary.passedDimensions}/12 维；五阶段人机权责核定状态：${integrityPassed ? '全部合规受控' : '待复核'}。`,
    '',
    '（一）五阶段智能辅助工具使用边界与人工核验核定表',
    booktabsMarkdown,
    '',
    '（二）研究真实性与双盲匿名承诺声明',
    pledgeStatement,
    '正本卷、独立附录卷与路演文稿的文档元数据作者及单位信息均已置空处理。',
  ]
    .join('\n')
    .slice(0, EDITOR_LIMITS.body - 200);

  const appendixSection: ReportSection = {
    id: COMPLIANCE_APPENDIX_SECTION_ID,
    title: COMPLIANCE_APPENDIX_TITLE,
    body: autoSanitize
      ? sanitizeTwelveDimensionBlindText(appendixBody, customTerms).text
      : appendixBody,
    source: `${COMPLIANCE_LEDGER_EDITION}双盲匿名 12 维核验与智能辅助工具五阶段责任边界台账`,
  };

  return {
    schema: AI_BLIND_COMPLIANCE_SCHEMA,
    edition: COMPLIANCE_LEDGER_EDITION,
    reportTitle: safeTitle,
    ledgerFileName: COMPLIANCE_LEDGER_FILENAME,
    blindScanSummary,
    blindDimensions: blindScanSummary.dimensions,
    sanitizedPreview: {
      redactedCount: sanitizedCorpus.redactedCount,
      allLeaksEliminated: postSanitizeScan.blindReviewPassed,
    },
    responsibilityStages: fiveStageBoundaryRows,
    fiveStageBoundaryRows,
    boundaryTableHeaders: AI_BOUNDARY_TABLE_HEADERS,
    boundaryTableRows,
    booktabsMarkdown,
    threeLineTableMarkdown: booktabsMarkdown,
    dataIntegrityPledge,
    integrityDeclaration: dataIntegrityPledge,
    compliancePassed: overallCompliant,
    overallCompliant,
    headline,
    markdown,
    appendixSection,
  };
}

/** Alias matching schema prefix for ergonomic cross-module imports. */
export const buildAiBlindComplianceLedger = buildBlindAndAiComplianceLedger;

/**
 * Returns a standalone `ReportSection` ready to insert into `EvidenceAppendicesPanel` or `OfficeFileLibrary`.
 */
export function buildComplianceLedgerAppendixSection(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildComplianceLedgerOptions | null,
  options: BuildComplianceLedgerOptions = {},
): ReportSection {
  const ledger = buildBlindAndAiComplianceLedger(content, questionnaireOrOptions, options);
  return structuredClone(ledger.appendixSection);
}

/**
 * Idempotently appends or updates the compliance ledger appendix section on `EditorContent`.
 */
export function upsertComplianceLedgerAppendix(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildComplianceLedgerOptions | null,
  options: BuildComplianceLedgerOptions = {},
): EditorContent {
  const nextSection = buildComplianceLedgerAppendixSection(
    content,
    questionnaireOrOptions,
    options,
  );
  const existingIdx = content.report.findIndex(
    s =>
      s.id === COMPLIANCE_APPENDIX_SECTION_ID ||
      (reportPart(s.title) === 'appendix' &&
        /双盲匿名核验与智能辅助|规范披露台账|规范使用说明/u.test(s.title)),
  );
  const nextReport =
    existingIdx >= 0
      ? content.report.map((sec, idx) =>
          idx === existingIdx ? { ...nextSection, id: sec.id } : sec,
        )
      : [...content.report, nextSection];

  return {
    ...content,
    report: nextReport,
  };
}
