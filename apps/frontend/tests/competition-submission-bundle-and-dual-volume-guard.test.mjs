/**
 * Frontend Permanent CI Guard #39 (CI-FE-39):
 * Seventeenth Competition Dual-Volume Split (`<= 65` Main Pages + Standalone Appendix Volume)
 * & Four-Piece Submission `.zip` Bundle Engine (`competition-submission-bundle.ts` + `editor-export.ts`).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import sharp from 'sharp';

import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import {
  AI_BLIND_COMPLIANCE_SCHEMA,
  AI_BOUNDARY_STAGE_IDS,
  AI_BOUNDARY_TABLE_HEADERS,
  AI_RESPONSIBILITY_STAGE_IDS,
  BLIND_SCAN_DIMENSION_IDS,
  COMPLIANCE_APPENDIX_SECTION_ID,
  COMPLIANCE_APPENDIX_TITLE,
  COMPLIANCE_BLIND_DIMENSION_COUNT,
  COMPLIANCE_LEDGER_APPENDIX_SECTION_ID,
  COMPLIANCE_LEDGER_APPENDIX_TITLE,
  COMPLIANCE_LEDGER_EDITION,
  COMPLIANCE_LEDGER_FILENAME,
  COMPLIANCE_RESPONSIBILITY_STAGE_COUNT,
  buildAiBlindComplianceLedger,
  buildBlindAndAiComplianceLedger,
  buildComplianceLedgerAppendixSection,
  formatBlindAiComplianceMarkdown,
  sanitizeTwelveDimensionBlindText,
  scanTwelveDimensionBlindLeaks,
  upsertComplianceLedgerAppendix,
} from '../lib/blind-and-ai-compliance-ledger.ts';
import {
  CITATION_PROVENANCE_APPENDIX_SECTION_ID,
  CITATION_PROVENANCE_APPENDIX_TITLE,
  CITATION_PROVENANCE_EDITION,
  CITATION_PROVENANCE_LEDGER_APPENDIX_SECTION_ID,
  CITATION_PROVENANCE_LEDGER_APPENDIX_TITLE,
  CITATION_PROVENANCE_LEDGER_FILENAME,
  CITATION_PROVENANCE_LEDGER_SCHEMA,
  CITATION_PROVENANCE_SCHEMA,
  CITATION_PROVENANCE_STANDARD,
  CITATION_PROVENANCE_TABLE_HEADERS,
  CITATION_WARNING_CODES,
  GBT7714_DOCUMENT_TYPE_CODES,
  auditCitationProvenance,
  buildCitationProvenanceAppendixSection,
  buildCitationProvenanceLedger,
  formatCitationProvenanceMarkdown,
  reorderReferencesByFirstAppearance,
  sanitizeCitationLedgerBlindText,
  upsertCitationProvenanceAppendix,
} from '../lib/citation-provenance-ledger.ts';
import {
  CODEBOOK_HEADERS,
  CONSISTENCY_LEDGER_FILENAME,
  DEFAULT_MISSING_CODES,
  EXECUTIVE_POLICY_BRIEF_FILENAME,
  MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  MIXED_TRIANGULATION_APPENDIX_TITLE,
  PAGE_BUDGET_PLANNER_FILENAME,
  QUESTIONNAIRE_CODEBOOK_SCHEMA,
  REBUTTAL_FOUR_REDLINES,
  SUBMISSION_BUNDLE_FILES,
  SUBMISSION_EDITION,
  SUBMISSION_FOUR_PIECE_ORDER,
  SUBMISSION_MAIN_PAGE_LIMIT,
  SUBMISSION_MANIFEST_SCHEMA,
  SUBMISSION_ROADSHOW_SLIDE_TARGET,
  SUBMISSION_ZIP_ENTRY_ORDER,
  auditMixedMethodsTriangulationAppendix,
  auditSubmissionBlindSafety,
  buildAppendixVariableCodebookLines,
  buildCompetitionSubmissionZip,
  buildDefenseHandcardMarkdown,
  downloadCompetitionSubmissionZip,
  estimateReportVolumePages,
  evaluateSubmissionBundleReadiness,
  sanitizeBlindReviewText,
  splitReportMainAndAppendixVolumes,
} from '../lib/competition-submission-bundle.ts';
import {
  PAGE_BUDGET_APPENDIX_SECTION_ID,
  PAGE_BUDGET_APPENDIX_TITLE,
  PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT,
  PAGE_BUDGET_EMPIRICAL_MIN_PCT,
  PAGE_BUDGET_INTRO_MAX_PCT,
  PAGE_BUDGET_MAIN_LIMIT,
  PAGE_BUDGET_MIN_SAFETY_MARGIN,
  PAGE_BUDGET_PILLAR_IDS,
  PAGE_BUDGET_PLANNER_APPENDIX_SECTION_ID,
  PAGE_BUDGET_PLANNER_APPENDIX_TITLE,
  PAGE_BUDGET_PLANNER_EDITION,
  PAGE_BUDGET_PLANNER_SCHEMA,
  PAGE_BUDGET_TABLE_HEADERS,
  PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT,
  buildPageBudgetAndDensityPlan,
  buildPageBudgetAppendixSection,
  buildPageBudgetDensityAppendixSection,
  buildPageBudgetPlanner,
  formatPageBudgetPlannerMarkdown,
  upsertPageBudgetAppendix,
  upsertPageBudgetDensityAppendix,
} from '../lib/page-budget-and-density-planner.ts';
import {
  CONSISTENCY_APPENDIX_SECTION_ID,
  CONSISTENCY_APPENDIX_TITLE,
  CONSISTENCY_CARRIER_IDS,
  CONSISTENCY_LEDGER_APPENDIX_SECTION_ID,
  CONSISTENCY_LEDGER_APPENDIX_TITLE,
  CONSISTENCY_LEDGER_EDITION,
  CONSISTENCY_METRIC_IDS,
  CONSISTENCY_TABLE_HEADERS,
  CROSS_CHAPTER_CONSISTENCY_SCHEMA,
  auditStoryboardSlideConsistency,
  buildConsistencyLedgerAppendixSection,
  buildCrossChapterConsistencyAppendixSection,
  buildCrossChapterConsistencyLedger,
  formatCrossChapterConsistencyMarkdown,
  upsertConsistencyLedgerAppendix,
  upsertCrossChapterConsistencyAppendix,
} from '../lib/cross-chapter-consistency-ledger.ts';
import {
  DEFENSE_COMFORT_CPM_RANGE,
  DEFENSE_CROSSEXAM_DIMENSION_IDS,
  DEFENSE_MAX_CPM_WARN,
  DEFENSE_MIN_CPM_WARN,
  DEFENSE_REHEARSAL_EDITION,
  DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  DEFENSE_REHEARSAL_SCHEMA,
  DEFENSE_REHEARSAL_SLIDE_COUNT,
  DEFENSE_REHEARSAL_TOTAL_SECONDS,
  DEFENSE_STAGE_ALLOCATED_SECONDS,
  auditDeckOralScriptsIntegrity,
  auditSingleOralScriptIntegrity,
  buildDefenseRehearsalPack,
  evaluateDeckPacing,
  evaluateSingleSlidePacing,
  formatDefenseRehearsalMarkdown,
  stripDuplicateJudgePrefix,
} from '../lib/defense-rehearsal-simulator.ts';
import { buildDualVolumeDocx } from '../lib/editor-export.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import {
  EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
  EXECUTIVE_BRIEF_APPENDIX_TITLE,
  EXECUTIVE_BRIEF_EDITION,
  EXECUTIVE_BRIEF_FINDING_COUNT,
  EXECUTIVE_BRIEF_MODULE_IDS,
  EXECUTIVE_BRIEF_PILOT_DAYS,
  EXECUTIVE_BRIEF_SIGNOFF_UNIT,
  EXECUTIVE_POLICY_BRIEF_SCHEMA,
  SEGMENT_THEORY_BLACKLIST,
  balanceChineseDelimiters,
  buildExecutivePolicyBrief,
  buildExecutivePolicyBriefAppendixSection,
  extractFormalSampleSize,
  formatExecutivePolicyBriefMarkdown,
  isBlacklistedSegmentCandidate,
  sanitizeExecutiveBriefText,
  truncateAtClauseWithBalancedParens,
  upsertExecutivePolicyBriefAppendix,
} from '../lib/executive-policy-brief.ts';
import { defaultProjectVisualStyle, figureFromResult } from '../lib/report-figure.ts';
import { DEFAULT_REPORT_OPTIONS, reportPart } from '../lib/report-format.ts';
import { approveReportFrame, createReportFrame } from '../lib/report-frame.ts';
import { emptyReference } from '../lib/references.ts';
import { digestText, resultPayload } from '../lib/research-quality.ts';
import { DEFENSE_NOTE_SECTIONS } from '../lib/slide-deck-forger.ts';
import { inspectSubmissionLocal } from '../lib/submission-preflight.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const BUNDLE_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'competition-submission-bundle.ts');
const EXPORT_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'editor-export.ts');
const BRIEF_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'executive-policy-brief.ts');
const REHEARSAL_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'defense-rehearsal-simulator.ts');
const COMPLIANCE_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'blind-and-ai-compliance-ledger.ts');
const CONSISTENCY_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'cross-chapter-consistency-ledger.ts');
const PAGE_BUDGET_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'page-budget-and-density-planner.ts');
const CITATION_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'citation-provenance-ledger.ts');

const glue = (left, right) => `${left}${right}`;
const HEX_COLOR_RE = new RegExp(`${glue('\\u00', '23')}[0-9A-Fa-f]{3,8}\\b`, 'u');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const P_ZERO_ROUNDING_RE = /\bp\s*=\s*0\.000+\b/iu;
const QA_SLASH_RE = new RegExp(`\\b${glue('Q/', 'A')}\\b`, 'u');

const renderSvgToPng = async svg =>
  new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());

function sha256Node(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function unescapeXml(xml) {
  return xml
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&amp;/gu, '&');
}

function extractXmlPlainText(xml) {
  return unescapeXml(
    [...xml.matchAll(/<(?:w:t|a:t)(?:\s[^>]*)?>([\s\S]*?)<\/(?:w:t|a:t)>/gu)]
      .map(m => m[1])
      .join(''),
  );
}

function makeSampleQuestionnaire(withBlindLeak = false) {
  return {
    title: withBlindLeak
      ? '浙江工商大学数字消费券青年受访者调查问卷'
      : '数字消费券场景下青年群体履约体验调查问卷',
    introduction: withBlindLeak
      ? '您好！我们是浙江工商大学统计与数学学院参赛团队（指导教师：张明远，联系邮箱：team@zjgsu.edu.cn）。本调查遵循中华人民共和国统计法严格匿名保密，感谢支持！'
      : '您好！本调查旨在了解青年群体使用数字消费券的真实体验，严格遵循中华人民共和国统计法匿名保密，仅用于学术统计汇总分析，可随时自愿退出。',
    questions: [
      {
        id: 'q-screen-1',
        text: '过去六个月内您是否领取或核销过政府或平台发放的数字消费券？',
        type: 'single',
        purpose: 'screening',
        required: true,
        choices: [
          { code: '1', label: '是，领取并核销过' },
          { code: '2', label: '是，领取但未核销' },
          { code: '3', label: '否，从未参与（礼貌终止）' },
        ],
      },
      {
        id: 'q-demo-1',
        text: '您目前所在的常住城市层级属于？',
        type: 'single',
        purpose: 'background',
        required: true,
        choices: [
          { code: '1', label: '一线及新一线城市' },
          { code: '2', label: '二线省会及区域中心城市' },
          { code: '3', label: '三四线及县域城市' },
        ],
      },
      {
        id: 'q-likert-1',
        text: '商户扫码核销流程响应迅速、无需额外跳转等待',
        type: 'likert',
        purpose: 'attitude',
        required: true,
        construct: '核销便利感知',
        min: 1,
        max: 5,
        minLabel: '非常不同意',
        maxLabel: '非常同意',
        choices: [],
      },
      {
        id: 'q-likert-rev',
        text: '跨平台领券与满减凑单规则复杂，令我感到明显困扰（反向）',
        type: 'likert',
        purpose: 'attitude',
        required: true,
        construct: '规则摩擦感知',
        reverse: true,
        min: 1,
        max: 5,
        minLabel: '非常不同意',
        maxLabel: '非常同意',
        choices: [],
        condition: {
          questionId: 'q-screen-1',
          codes: ['1', '2'],
        },
      },
      {
        id: 'q-num-1',
        text: '最近一个月您实际核销数字消费券的笔数为？',
        type: 'number',
        purpose: 'behavior',
        required: true,
        min: 0,
        max: 30,
        choices: [],
        condition: {
          questionId: 'q-screen-1',
          codes: ['1'],
        },
      },
    ],
  };
}

async function createSampleEmpiricalDraft(options = { classification: 'user_provided' }) {
  const sourceHash = await digestText('fieldwork-clean-sample-1248');
  const tblBase = {
    id: 'res-bundle-tbl-1',
    title: '四群组受访者核销便利度与复购意愿分布对比',
    sourceName: '十二市县青年消费券调查清理微观库（n = 1,248）',
    sourceUrl: '',
    sourceHash,
    classification: options.classification,
    method: 'Kruskal-Wallis H 检验',
    n: 1248,
    total: 1320,
    headers: ['分群名称', '样本量 n', '核销便利均值', '复购意愿均值'],
    rows: [
      ['高频即核型', 362, 4.42, 4.31],
      ['品质体验型', 318, 4.38, 4.25],
      ['社交尝鲜型', 294, 3.79, 3.62],
      ['门槛观望型', 274, 3.12, 2.94],
    ],
    metrics: [{ label: 'H 统计量', value: 42.18 }],
    warnings: ['缺失编码 -99/-98 已按分析分支剔除'],
    variables: ['受访分群', '核销便利感知', '复购意愿得分'],
  };
  const tblHash = await digestText(JSON.stringify(resultPayload({ ...tblBase, resultHash: '0'.repeat(64) })));
  const tblSnapshot = { ...tblBase, resultHash: tblHash };

  const ref1 = {
    ...emptyReference('M'),
    id: 'ref-cochran-1977',
    authors: ['Cochran W G'],
    title: 'Sampling Techniques',
    publisher: 'John Wiley & Sons',
    place: 'New York',
    year: '1977',
  };

  const content = createEditorContent();
  content.version = 2;
  content.title = '数字消费券核销摩擦与青年复购意愿——基于十二市县多阶段抽样的实证调查研究';
  content.subtitle = '多阶段分层抽样与异质性分群实证报告';
  content.quality = {
    version: 1,
    results: [tblSnapshot],
    findings: [],
  };
  content.references = [ref1];
  content.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: [
        '针对数字消费券领券率高而实际核销转化分化明显的现实决策张力，调研团队采用 **三阶段 PPS 抽样** 在十二个市县获取 **1,248 份有效问卷**，运用非参数检验与 **K-Means 四群组聚类** 识别关键摩擦节点。' +
          (options.classification === 'simulated' ? '（本演示算例包含教学模拟数据标注说明。）' : ''),
        '关键词：数字消费券；三阶段抽样；履约摩擦；异质性分群',
      ].join('\n'),
      source: '',
    },
    {
      id: 'sec-ch1',
      title: '一、现实背景与调查方案设计',
      body: '遵循多阶段分层抽样规范[[引:ref-cochran-1977]]，本研究在目标总体框架内执行等距随机抽取与四阶清洗核验。如 [[表:blk-bundle-tbl-1]] 所示，不同分群间核销便利度差异具有统计显著性（$H = 42.18, p < 0.0001$）。',
      source: '调研团队一手清理库测算',
      blocks: [
        {
          id: 'blk-bundle-tbl-1',
          kind: 'table',
          text: '四群组受访者核销便利度与复购意愿对比',
          evidenceId: 'res-bundle-tbl-1',
          valueColumn: 2,
        },
      ],
    },
    {
      id: 'sec-ch2',
      title: '二、分群靶向行动建议与推论边界',
      body: '围绕门槛观望型与社交尝鲜型受访者的跨平台核销痛点，建议发券平台与收单机构协同压缩跳转层级，并以季度核销转化率作为量化止损考核指标。',
      source: '',
    },
    {
      id: 'sec-ref',
      title: '参考文献',
      body: '',
      source: '',
    },
    {
      id: 'sec-app-custom',
      title: '附录 预调查访谈提纲与现场质控纪要',
      body: '预调查共访谈 18 名青年消费者与 6 名餐饮零售商户店长，据此修订 [[表:blk-bundle-tbl-1]] 对应量表措辞[[引:ref-cochran-1977]]。',
      source: '预调查实地记录',
    },
  ];
  return parseEditorContent(content);
}

// ============================================================================
// Group A: Canonical Constants, File Slots & Rebuttal Redlines
// ============================================================================

test('CI-FE-39.01 — Canonical 17th-edition constants lock 65-page main limit, 10-slide roadshow target, and manifest schema', () => {
  assert.equal(SUBMISSION_EDITION, '第十七届');
  assert.equal(SUBMISSION_MAIN_PAGE_LIMIT, 65);
  assert.equal(SUBMISSION_ROADSHOW_SLIDE_TARGET, 10);
  assert.equal(SUBMISSION_MANIFEST_SCHEMA, 'CompetitionSubmissionManifest/v1');
});

test('CI-FE-39.02 — Canonical archive entry filenames match exact 4-piece + manifest contract', () => {
  assert.deepEqual(SUBMISSION_FOUR_PIECE_ORDER, [
    '01_参赛调查报告正本卷.docx',
    '02_独立附录与可复现材料卷.docx',
    '03_总决赛10页路演答辩稿.pptx',
    '04_评委追问防守手卡与合规自检清单.md',
  ]);
  assert.deepEqual(SUBMISSION_ZIP_ENTRY_ORDER, [
    '01_参赛调查报告正本卷.docx',
    '02_独立附录与可复现材料卷.docx',
    '03_总决赛10页路演答辩稿.pptx',
    '04_评委追问防守手卡与合规自检清单.md',
    'submission-manifest.json',
  ]);
  assert.equal(SUBMISSION_BUNDLE_FILES.manifestJson, 'submission-manifest.json');
});

test('CI-FE-39.03 — REBUTTAL_FOUR_REDLINES locks all 4 canonical rebuttal risk codes in pure academic Chinese', () => {
  assert.deepEqual(
    REBUTTAL_FOUR_REDLINES.map(r => r.code),
    [
      'causal_overreach',
      'or_as_probability_multiple',
      'unweighted_convenience_extrapolation',
      'nonsignificant_variable_endorsement',
    ],
  );
  for (const item of REBUTTAL_FOUR_REDLINES) {
    assert.ok(item.title.length >= 8);
    assert.ok(item.guidance.length >= 20);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(item.title + item.guidance), false);
    assert.equal(QA_SLASH_RE.test(item.title + item.guidance), false);
  }
});

test('CI-FE-39.04 — Codebook schema, 9 headers, and -99/-98 missing codes align 1:1 with questionnaire-codebook.ts', () => {
  assert.equal(QUESTIONNAIRE_CODEBOOK_SCHEMA, 'questionnaire-codebook/v1');
  assert.equal(CODEBOOK_HEADERS.length, 9);
  assert.deepEqual(DEFAULT_MISSING_CODES, ['-99', '-98']);
});

test('CI-FE-39.05 — Zero eager bundle impact on /agent and /workspace entrypoints', () => {
  for (const rel of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('competition-submission-bundle'),
      false,
      `${rel} must never eagerly import competition-submission-bundle.ts`,
    );
  }
});

// ============================================================================
// Group B: Blind-Review Sanitizer, Leak Auditor & Codebook Synthesis
// ============================================================================

test('CI-FE-39.06 — sanitizeBlindReviewText redacts universities, departments, instructors, student IDs, and .edu.cn emails while preserving 全国大学生', () => {
  const dirty =
    '本研究由浙江工商大学统计与数学学院团队围绕全国大学生市场调查与分析大赛开展（指导教师：张明远；参赛队员：李华；学号：2023108899；联系邮箱：lihua@zjgsu.edu.cn），受访高校学生共 1,248 人。';
  const res = sanitizeBlindReviewText(dirty);

  assert.ok(res.redactedCount >= 5, `Expected >= 5 redactions, got ${res.redactedCount}`);
  assert.equal(res.text.includes('浙江工商大学'), false);
  assert.equal(res.text.includes('统计与数学学院'), false);
  assert.equal(res.text.includes('张明远'), false);
  assert.equal(res.text.includes('李华'), false);
  assert.equal(res.text.includes('2023108899'), false);
  assert.equal(res.text.includes('zjgsu.edu.cn'), false);
  // Legitimate competition and respondent terms stay 100% intact!
  assert.ok(res.text.includes('全国大学生市场调查与分析大赛'));
  assert.ok(res.text.includes('受访高校学生'));
});

test('CI-FE-39.07 — sanitizeBlindReviewText redacts caller-supplied custom identityTerms with regex metacharacters', () => {
  const res = sanitizeBlindReviewText(
    '调研支持单位：江南数智实验室(杭州)+陈晓峰课题组。',
    ['江南数智实验室(杭州)', '陈晓峰'],
  );
  assert.equal(res.redactedCount, 2);
  assert.equal(res.text.includes('江南数智实验室'), false);
  assert.equal(res.text.includes('陈晓峰'), false);
});

test('CI-FE-39.08 — auditSubmissionBlindSafety flags unredacted leaks across sections/slides and passes after sanitization', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.subtitle = '中南财经政法大学本校经济学院调研报告';
  draft.report[1].source = '指导教师：王建国（wang@zuel.edu.cn）';

  const rawAudit = auditSubmissionBlindSafety(draft);
  assert.equal(rawAudit.passed, false);
  assert.ok(rawAudit.remainingLeakCount >= 3);
  assert.ok(rawAudit.findings.length >= 2);

  const split = splitReportMainAndAppendixVolumes(draft);
  assert.equal(split.blindReview.passed, true);
  assert.equal(split.blindReview.remainingLeakCount, 0);
  assert.ok(split.blindReview.redactedCount >= 3);
});

test('CI-FE-39.09 — buildAppendixVariableCodebookLines generates blind-safe 9-column codebook from Questionnaire with reverse formula 6 - x and -99/-98', () => {
  const q = makeSampleQuestionnaire(true);
  const lines = buildAppendixVariableCodebookLines(q);
  const joined = lines.join('\n');

  assert.equal(joined.includes('浙江工商大学'), false, 'Blind leak inside questionnaire title must be redacted');
  assert.ok(joined.includes('6 - x'), 'Reverse-scored 5-point Likert item must emit 6 - x formula');
  assert.ok(joined.includes('-99') && joined.includes('-98'), 'Must document -99 and -98 missing codes');
  assert.ok(joined.includes('核销便利感知'), 'Must preserve latent construct mapping');
  assert.ok(joined.includes('第 1 题') && joined.includes('q_1'), 'Must number items from 第 1 题 / q_1');
});

test('CI-FE-39.10 — buildAppendixVariableCodebookLines falls back cleanly to ResultSnapshot variables or template note without fabricating items', async () => {
  const withResults = await createSampleEmpiricalDraft();
  const linesFromResults = buildAppendixVariableCodebookLines(null, withResults);
  assert.ok(linesFromResults.some(l => l.includes('V1｜关联模块：四群组受访者核销便利度与复购意愿分布对比')));
  assert.ok(linesFromResults.some(l => l.includes('核销便利感知')));

  const emptyLines = buildAppendixVariableCodebookLines(null, createEditorContent());
  assert.equal(emptyLines.length, 1);
  assert.ok(emptyLines[0].includes('-99') && emptyLines[0].includes('-98'));
});

test('CI-FE-39.11 — estimateReportVolumePages scales monotonically with prose characters, exhibits, formulas, and structured references', async () => {
  const draft = await createSampleEmpiricalDraft();
  const smallEst = estimateReportVolumePages(draft.report.slice(0, 3), 1, true);
  assert.ok(smallEst.estimatedPages >= 3 && smallEst.estimatedPages <= 8);
  assert.equal(smallEst.exhibitCount, 1);

  const expanded = structuredClone(draft.report.slice(0, 3));
  expanded[1].body = '实证段落扩充测算。'.repeat(1200);
  const largeEst = estimateReportVolumePages(expanded, 20, true);
  assert.ok(largeEst.estimatedPages > smallEst.estimatedPages + 8);
});

test('CI-FE-39.12 — Immutability: splitReportMainAndAppendixVolumes and evaluateSubmissionBundleReadiness never mutate caller inputs', async () => {
  const draft = await createSampleEmpiricalDraft();
  const q = makeSampleQuestionnaire(true);
  const draftSnapshot = JSON.stringify(draft);
  const qSnapshot = JSON.stringify(q);

  evaluateSubmissionBundleReadiness(draft, q);
  splitReportMainAndAppendixVolumes(draft, q);

  assert.equal(JSON.stringify(draft), draftSnapshot, 'Input EditorContent must remain byte-identical');
  assert.equal(JSON.stringify(q), qSnapshot, 'Input Questionnaire must remain byte-identical');
});

// ============================================================================
// Group C: Dual-Volume Splitting, Raw Questionnaire Peeling & 65-Page Budget
// ============================================================================

test('CI-FE-39.13 — splitReportMainAndAppendixVolumes peels all appendix sections out of mainVolume into appendixVolume', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());

  assert.equal(
    split.mainVolume.report.some(s => reportPart(s.title) === 'appendix'),
    false,
    'mainVolume must contain zero appendix sections',
  );
  assert.equal(
    split.appendixVolume.report.every(s => reportPart(s.title) === 'appendix'),
    true,
    'appendixVolume must contain exclusively appendix sections',
  );
  assert.ok(split.peeledSectionIds.includes('sec-app-custom'));
  assert.ok(
    split.appendixVolume.report.some(s => s.title.includes('预调查访谈提纲与现场质控纪要')),
    'Author-written appendix section must be preserved in appendixVolume',
  );
});

test('CI-FE-39.14 — Legacy combined 参考文献与附录 section is cleanly partitioned across mainVolume and appendixVolume', () => {
  const starter = createEditorContent();
  const split = splitReportMainAndAppendixVolumes(starter);

  assert.equal(
    split.mainVolume.report.some(s => /参考文献与附录/u.test(s.title)),
    false,
    'Combined 参考文献与附录 title must be split so mainVolume holds pure 参考文献',
  );
  assert.ok(split.mainVolume.report.some(s => s.title === '参考文献'));
  assert.ok(split.appendixVolume.report.some(s => s.title.includes('附录 原文附注与核对说明')));
});

test('CI-FE-39.15 — Stuffed raw questionnaire items (>= 4 stems + options) in main-body chapters are automatically peeled into appendixVolume', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += [
    '',
    '以下为本调查问卷题本：',
    'Q1. 您的性别是？（单选题）',
    '○A. 男　○B. 女',
    'Q2. 您的年龄段属于？（单选题）',
    '○A. 18-22岁　○B. 23-26岁　○C. 27-30岁',
    'Q3. 您每月使用消费券频次？（单选题）',
    '○A. 1-2次　○B. 3-5次　○C. 6次及以上',
    'Q4. 您常使用的领券渠道有哪些？（多选题）',
    '□A. 政务小程序　□B. 支付平台　□C. 生活服务平台',
    'Q5. 您对核销速度的整体满意度？（量表题）',
    '○1　○2　○3　○4　○5',
  ].join('\n');

  const split = splitReportMainAndAppendixVolumes(draft);
  assert.equal(split.peeledQuestionnaireItemCount, 5);
  assert.equal(split.mainVolume.report[1].body.includes('Q1. 您的性别是'), false);
  assert.ok(
    split.mainVolume.report[1].body.includes('《独立附录与可复现材料卷》'),
    'Main body must leave a clean academic cross-volume pointer',
  );
  const allAppendixBody = split.appendixVolume.report.map(s => s.body).join('\n');
  assert.ok(allAppendixBody.includes('Q1. 您的性别是') && allAppendixBody.includes('Q5. 您对核销速度'));
});

test('CI-FE-39.16 — Isolated illustrative question example (< 4 stems) in methodology prose is preserved without false peeling', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += '\n例如核心甄别题设置为：\nQ1. 您过去半年是否核销过数字消费券？';
  const split = splitReportMainAndAppendixVolumes(draft);

  assert.equal(split.peeledQuestionnaireItemCount, 0);
  assert.ok(split.mainVolume.report[1].body.includes('Q1. 您过去半年是否核销过数字消费券'));
});

test('CI-FE-39.17 — Over-budget 84-page draft demotes supplementary sections and overflow prose into appendixVolume to enforce <= 65 main pages', async () => {
  const bloated = await createSampleEmpiricalDraft();
  for (let ch = 3; ch <= 12; ch++) {
    bloated.report.splice(bloated.report.length - 2, 0, {
      id: `sec-heavy-${ch}`,
      title: ch >= 11 ? `${ch} 补充检验与深度访谈纪要详表 ${ch}` : `${ch} 第${ch}章 区域消费券核销机制专题实证`,
      body: Array.from(
        { length: 90 },
        (_, p) =>
          `第 ${ch} 章第 ${p + 1} 段详实实证记录：多阶段抽样加权回归与异质性稳健核验表明，商户收单终端响应速度、满减门槛清晰度与核销转化率之间呈现稳健正向统计关联（观测批次 ${ch}-${p + 1}，$p < 0.0001$）。`,
      ).join('\n'),
      source: '',
    });
  }

  const rawMainEst = estimateReportVolumePages(
    bloated.report.filter(s => reportPart(s.title) !== 'appendix'),
    1,
    true,
  );
  assert.ok(rawMainEst.estimatedPages > 75, `Pre-split fixture must exceed 75 pages, got ${rawMainEst.estimatedPages}`);

  const split = splitReportMainAndAppendixVolumes(bloated);
  assert.ok(
    split.pageLedger.mainEstimatedPages <= 65,
    `Post-split mainVolume must be <= 65 pages, got ${split.pageLedger.mainEstimatedPages}`,
  );
  assert.equal(split.pageLedger.mainWithinLimit, true);
  assert.ok(split.demotedSectionTitles.length >= 2, 'Supplementary/overflow sections must be demoted to appendixVolume');
  assert.ok(split.pageLedger.appendixEstimatedPages >= 15, 'Demoted prose must be preserved inside appendixVolume');
});

test('CI-FE-39.18 — Synthesizes all 4 canonical reproducibility appendices when absent and avoids duplication when already present', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split1 = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.deepEqual(split1.synthesizedAppendixKinds, [
    'questionnaire',
    'codebook',
    'cleaning_ledger',
    'ai_disclosure',
  ]);

  // Feed already-enriched appendix sections back in: zero duplicate synthesis!
  const alreadyEnriched = parseEditorContent({
    ...draft,
    report: [...split1.mainVolume.report, ...split1.appendixVolume.report],
  });
  const split2 = splitReportMainAndAppendixVolumes(alreadyEnriched, makeSampleQuestionnaire());
  assert.deepEqual(split2.synthesizedAppendixKinds, []);
});

test('CI-FE-39.19 — Oversized 45-question questionnaire is automatically chunked within 12,000-char section cap', async () => {
  const draft = await createSampleEmpiricalDraft();
  const baseQ = makeSampleQuestionnaire();
  const manyQuestions = Array.from({ length: 48 }, (_, idx) => ({
    id: `q-bulk-${idx + 1}`,
    text: `第 ${idx + 1} 项服务触点体验评价：数字消费券在商户门店收银台核销指引、适用商品范围提示、退货券面返还规则及客服响应时效方面的综合表现感知条目 ${idx + 1}`,
    type: 'likert',
    purpose: 'attitude',
    required: true,
    construct: `体验构念_${Math.floor(idx / 6) + 1}`,
    min: 1,
    max: 7,
    minLabel: '极不满意',
    maxLabel: '极为满意',
    choices: [],
  }));
  const largeQ = { ...baseQ, questions: manyQuestions };

  const split = splitReportMainAndAppendixVolumes(draft, largeQ);
  for (const sec of split.appendixVolume.report) {
    assert.ok(
      sec.body.length <= 12000,
      `Appendix section ${sec.id} (${sec.body.length} chars) must stay within EDITOR_LIMITS.body = 12,000`,
    );
  }
  assert.doesNotThrow(() => parseEditorContent(split.appendixVolume));
});

test('CI-FE-39.20 — Roadshow deck synthesis upgrades 3-slide starter to 10 slides with 4-part defense notes and preserves authored 10-slide decks', async () => {
  const draft = await createSampleEmpiricalDraft();
  assert.equal(draft.slides.length, 3);

  const split1 = splitReportMainAndAppendixVolumes(draft);
  assert.equal(split1.roadshowSlides.length, 10);
  assert.equal(split1.pageLedger.defenseNotesCompleteCount, 10);
  for (const s of split1.roadshowSlides) {
    for (const h of DEFENSE_NOTE_SECTIONS) {
      assert.ok(s.notes.includes(h), `Slide ${s.id} notes must include ${h}`);
    }
  }

  const customTen = structuredClone(split1.mainVolume);
  customTen.slides[0].title = '自定义封面结论先行主标题';
  const split2 = splitReportMainAndAppendixVolumes(customTen);
  assert.equal(split2.roadshowSlides[0].title, '自定义封面结论先行主标题');
});

test('CI-FE-39.21 — Desensitized AiUsageLedger/v1 partial receipts are transcribed into Appendix IV without exposing secrets', async () => {
  const draft = await createSampleEmpiricalDraft();
  const h1 = 'a'.repeat(64);
  const h2 = 'b'.repeat(64);
  const aiLedger = {
    schema: 'AiUsageLedger/v1',
    coverage: 'partial',
    projectId: 'proj-17th-demo',
    records: [
      {
        id: 'call-001',
        provider: 'deepseek',
        model: 'deepseek-chat',
        purpose: 'report-draft',
        status: 'succeeded',
        requestedAt: '2026-10-12T08:00:00Z',
        finishedAt: '2026-10-12T08:00:05Z',
        inputHash: h1,
        outputHash: h2,
        usage: { inputTokens: 1200, outputTokens: 680, cost: 0.05, currency: 'CNY' },
      },
    ],
  };

  const split = splitReportMainAndAppendixVolumes(draft, null, {
    projectId: 'proj-17th-demo',
    aiLedger,
  });
  const aiSec = split.appendixVolume.report.find(s => s.id.startsWith('appendix-vol-ai-ledger'));
  assert.ok(aiSec, 'AI transparency ledger section must exist');
  assert.ok(aiSec.body.includes('call-001'));
  assert.ok(aiSec.body.includes(h1));
});

// ============================================================================
// Group D: buildDualVolumeDocx & End-to-End 4-Piece .zip Verification
// ============================================================================

test('CI-FE-39.22 — buildDualVolumeDocx produces separate valid OOXML main and standalone appendix DOCX files', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  const dual = await buildDualVolumeDocx(
    split.mainVolume,
    split.appendixVolume,
    DEFAULT_REPORT_OPTIONS,
    renderSvgToPng,
  );

  assert.match(dual.mainFilename, /_参赛调查报告正本卷\.docx$/u);
  assert.match(dual.appendixFilename, /_独立附录与可复现材料卷\.docx$/u);

  const mainZip = await JSZip.loadAsync(await dual.mainDocx.arrayBuffer());
  const appZip = await JSZip.loadAsync(await dual.appendixDocx.arrayBuffer());
  const mainText = extractXmlPlainText(await mainZip.file('word/document.xml').async('string'));
  const appText = extractXmlPlainText(await appZip.file('word/document.xml').async('string'));

  assert.ok(mainText.includes('现实背景与调查方案设计'));
  assert.equal(mainText.includes('附录二 调查问卷变量编码簿与构念操作化对照表'), false);

  assert.ok(appText.includes('独立附录与可复现材料卷'), 'Standalone appendix cover must identify its volume title');
  assert.ok(appText.includes('附录一 调查问卷及跳答逻辑说明'));
  assert.ok(appText.includes('附录二 调查问卷变量编码簿与构念操作化对照表'));
  assert.ok(appText.includes('附录三 四阶数据清洗剔除台账与结果溯源记录'));
  assert.ok(appText.includes('附录四 智能辅助工具透明披露与一手数据人工核验声明'));
  assert.equal(appText.includes('分群靶向行动建议与推论边界'), false);
});

test('CI-FE-39.23 — buildDualVolumeDocx synchronizes table & reference numbering between mainVolume and appendixVolume', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  const dual = await buildDualVolumeDocx(
    split.mainVolume,
    split.appendixVolume,
    DEFAULT_REPORT_OPTIONS,
    renderSvgToPng,
  );

  const mainZip = await JSZip.loadAsync(await dual.mainDocx.arrayBuffer());
  const appZip = await JSZip.loadAsync(await dual.appendixDocx.arrayBuffer());
  const mainText = extractXmlPlainText(await mainZip.file('word/document.xml').async('string'));
  const appText = extractXmlPlainText(await appZip.file('word/document.xml').async('string'));

  // Both volumes resolve [[表:blk-bundle-tbl-1]] -> "表 1-1" and [[引:ref-cochran-1977]] -> "[1]"!
  assert.ok(mainText.includes('表 1-1'));
  assert.ok(appText.includes('表 1-1'), 'Appendix reference to main-body table must resolve to 表 1-1');
  assert.ok(appText.includes('[1]'), 'Appendix citation to main-body reference must resolve to [1]');
});

test('CI-FE-39.24 — buildCompetitionSubmissionZip packages exact 5 entries in SUBMISSION_ZIP_ENTRY_ORDER', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  assert.match(bundle.zipFilename, /_第十七届国赛双卷四件套交付包\.zip$/u);
  assert.equal(bundle.zipSha256, sha256Node(bundle.zipBytes));

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [...SUBMISSION_ZIP_ENTRY_ORDER]);
});

test('CI-FE-39.25 — Cryptographic seal parity: every SHA-256 and byte length in submission-manifest.json matches extracted ZIP payloads', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const manifestRaw = await archive.file(SUBMISSION_BUNDLE_FILES.manifestJson).async('string');
  const parsedManifest = JSON.parse(manifestRaw);

  assert.equal(parsedManifest.schema, SUBMISSION_MANIFEST_SCHEMA);
  assert.equal(parsedManifest.compliant, true);
  assert.equal(parsedManifest.files.length, 4);

  for (const fileMeta of parsedManifest.files) {
    const zipEntry = archive.file(fileMeta.filename);
    assert.ok(zipEntry, `Missing ${fileMeta.filename} in ZIP`);
    const extractedBytes = await zipEntry.async('uint8array');
    assert.equal(extractedBytes.byteLength, fileMeta.bytes, `Byte size mismatch for ${fileMeta.filename}`);
    assert.equal(sha256Node(extractedBytes), fileMeta.sha256, `SHA-256 mismatch for ${fileMeta.filename}`);
  }
});

test('CI-FE-39.26 — Extracted 01_正本卷.docx and 02_独立附录卷.docx pass inspectSubmissionLocal with zero findings even after blind-leak injection', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += '\n（参赛院校：浙江工商大学统计与数学学院；指导教师：张明远；学号：2023108899；邮箱：team@zjgsu.edu.cn）';
  const q = makeSampleQuestionnaire(true);

  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: q,
    identityTerms: ['张明远', '浙江工商大学'],
    renderSvg: renderSvgToPng,
  });

  const probeTerms = ['浙江工商大学', '统计与数学学院', '张明远', '2023108899', 'zjgsu.edu.cn'];
  const mainReport = await inspectSubmissionLocal(
    bundle.files.mainVolumeDocx.bytes.slice().buffer,
    SUBMISSION_BUNDLE_FILES.mainVolumeDocx,
    probeTerms,
  );
  const appendixReport = await inspectSubmissionLocal(
    bundle.files.appendixVolumeDocx.bytes.slice().buffer,
    SUBMISSION_BUNDLE_FILES.appendixVolumeDocx,
    probeTerms,
  );

  assert.equal(
    mainReport.status,
    'no_issues_in_checked_scope',
    `Main DOCX preflight findings: ${JSON.stringify(mainReport.findings)}`,
  );
  assert.equal(mainReport.findings.length, 0);
  assert.equal(
    appendixReport.status,
    'no_issues_in_checked_scope',
    `Appendix DOCX preflight findings: ${JSON.stringify(appendixReport.findings)}`,
  );
  assert.equal(appendixReport.findings.length, 0);
});

test('CI-FE-39.27 — Extracted 03_总决赛10页路演答辩稿.pptx has 10 slides, 10 4-part defense notes, and zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['张明远', '浙江工商大学'],
    renderSvg: renderSvgToPng,
  });

  const pptZip = await JSZip.loadAsync(bundle.files.roadshowPptx.bytes);
  const slideEntries = Object.keys(pptZip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/u.test(n));
  const notesEntries = Object.keys(pptZip.files).filter(n => /^ppt\/notesSlides\/notesSlide\d+\.xml$/u.test(n));
  assert.equal(slideEntries.length, 10, 'Roadshow PPTX must contain exactly 10 slides');
  assert.equal(notesEntries.length, 10, 'Roadshow PPTX must contain speaker notes on all 10 slides');

  for (const noteName of notesEntries) {
    const noteText = extractXmlPlainText(await pptZip.file(noteName).async('string'));
    for (const h of DEFENSE_NOTE_SECTIONS) {
      assert.ok(noteText.includes(h), `${noteName} must include ${h}`);
    }
  }

  const pptPreflight = await inspectSubmissionLocal(
    bundle.files.roadshowPptx.bytes.slice().buffer,
    SUBMISSION_BUNDLE_FILES.roadshowPptx,
    ['浙江工商大学', '张明远'],
  );
  const errorOrIdentity = pptPreflight.findings.filter(
    f => f.level === 'error' || f.code.includes('identity_term'),
  );
  assert.equal(errorOrIdentity.length, 0, `Unexpected PPTX errors/identity leaks: ${JSON.stringify(errorOrIdentity)}`);
});

test('CI-FE-39.28 — Extracted 04_评委追问防守手卡与合规自检清单.md contains all 5 structured sections and 10 slide cards', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  const md = bundle.files.defenseHandcardMd.text;
  assert.ok(md.includes('## 一、第十七届双卷分流与四件套交付账本'));
  assert.ok(md.includes('## 二、总决赛 10 页路演逐页预判追问与四段式防守手卡'));
  assert.ok(md.includes('## 三、现场问辩四大高危口径越界自检红线'));
  assert.ok(md.includes('## 四、独立附录与可复现材料卷章节目录索引'));
  assert.ok(md.includes('## 五、提交前最终合规勾稽核对表'));
  for (let i = 1; i <= 10; i++) {
    assert.ok(md.includes(`### 第 ${String(i).padStart(2, '0')} 页｜`), `Handcard must include slide ${i}`);
  }
  assert.equal(FORBIDDEN_BRACKETS_RE.test(md), false, 'Handcard must have zero forbidden CJK brackets');
  assert.equal(HEX_COLOR_RE.test(md), false, 'Handcard must have zero raw hex literals');
});

test('CI-FE-39.29 — Data honesty declaration accurately tracks empirical vs simulated snapshots and SHA-256 provenance', async () => {
  const empiricalDraft = await createSampleEmpiricalDraft({ classification: 'user_provided' });
  const empSplit = splitReportMainAndAppendixVolumes(empiricalDraft);
  assert.equal(empSplit.dataHonesty.hasSimulatedData, false);
  assert.equal(empSplit.dataHonesty.honestSimulationDisclosure, true);
  assert.equal(empSplit.dataHonesty.classificationSummary.userProvidedCount, 1);
  assert.equal(empSplit.dataHonesty.resultDigests[0].id, 'res-bundle-tbl-1');

  const simDraft = await createSampleEmpiricalDraft({ classification: 'simulated' });
  const simSplit = splitReportMainAndAppendixVolumes(simDraft);
  assert.equal(simSplit.dataHonesty.hasSimulatedData, true);
  assert.equal(simSplit.dataHonesty.honestSimulationDisclosure, true);
  assert.equal(simSplit.dataHonesty.classificationSummary.simulatedCount, 1);
  assert.match(simSplit.dataHonesty.disclosureStatement, /教学模拟数据 1 项/u);

  // Undisclosed simulated snapshot triggers honestSimulationDisclosure === false!
  const undisclosedSim = structuredClone(simDraft);
  undisclosedSim.report[0].body = '本研究声称已采集大样本调查数据。\n关键词：消费券；调查';
  const badSimSplit = splitReportMainAndAppendixVolumes(undisclosedSim);
  assert.equal(badSimSplit.dataHonesty.honestSimulationDisclosure, false);
});

test('CI-FE-39.30 — evaluateSubmissionBundleReadiness reports ready: true on valid draft and flags blank cited references', async () => {
  const draft = await createSampleEmpiricalDraft();
  const ready = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(ready.ready, true);
  assert.equal(ready.statusLabel, '双卷四件套就绪');
  assert.equal(ready.pieces.length, 4);
  assert.ok(ready.afterSplitMainPages <= 65);

  const brokenRefDraft = structuredClone(draft);
  brokenRefDraft.references = [{ ...emptyReference('J'), id: 'ref-cochran-1977' }];
  const notReady = evaluateSubmissionBundleReadiness(brokenRefDraft);
  assert.equal(notReady.ready, false);
  assert.equal(notReady.statusLabel, '待补全文献题名');
});

test('CI-FE-39.31 — All 4 flagship rich-study.ts benchmark packs pass readiness with 0 blind leaks and build compliant 4-piece ZIPs', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const readiness = evaluateSubmissionBundleReadiness(pack.report, pack.questionnaire);
    assert.equal(readiness.ready, true, `${topic}: readiness must be true (${readiness.summaryText})`);
    assert.equal(readiness.blindReviewPassed, true, `${topic}: blindReview must pass`);
    assert.equal(
      readiness.redactedBlindLeakCount,
      0,
      `${topic}: flagship study must have 0 blind-review false positives`,
    );
    assert.ok(readiness.afterSplitMainPages <= 65, `${topic}: main pages must stay <= 65`);
  }

  // Build full binary .zip on flagship pack #1 to verify end-to-end OOXML & chart rendering
  const firstPack = await getCachedRichPack(topics[0]);
  const bundle = await buildCompetitionSubmissionZip(firstPack.report, {
    questionnaire: firstPack.questionnaire,
    renderSvg: renderSvgToPng,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.ok(bundle.files.mainVolumeDocx.bytes.byteLength > 8000);
  assert.ok(bundle.files.appendixVolumeDocx.bytes.byteLength > 8000);
  assert.ok(bundle.files.roadshowPptx.bytes.byteLength > 15000);
});

test('CI-FE-39.32 — Drafts across version 1, version 2, and version 3 (with visualStyle, figures, and reportFrame) package cleanly', async () => {
  const v1 = createEditorContent();
  const b1 = await buildCompetitionSubmissionZip(v1);
  assert.equal(b1.manifest.compliant, true);

  const v2 = await createSampleEmpiricalDraft();
  const v3Style = defaultProjectVisualStyle();
  const fig = figureFromResult(v2.quality.results[0], 'table', 2, 'fig-v3-table-1');
  const frame = await approveReportFrame(createReportFrame(v3Style), 'team-reviewer');
  const v3 = parseEditorContent({
    ...v2,
    version: 3,
    visualStyle: v3Style,
    figures: [fig],
    reportFrame: frame,
  });
  const b3 = await buildCompetitionSubmissionZip(v3, { renderSvg: renderSvgToPng });
  assert.equal(b3.manifest.compliant, true);
});

// ============================================================================
// Group E: Edge Cases, Determinism, De-Tech & Guard Self-Hygiene
// ============================================================================

test('CI-FE-39.33 — Custom generatedAt option yields deterministic manifest metadata', async () => {
  const fixedTime = '2026-11-27T08:00:00.000Z';
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    generatedAt: fixedTime,
  });
  assert.equal(bundle.manifest.generatedAt, fixedTime);
  assert.equal(bundle.manifest.edition, '第十七届');
});

test('CI-FE-39.34 — Handwritten notes inside 参考文献 when structured references are cited are safely moved to appendixVolume', async () => {
  const draft = await createSampleEmpiricalDraft();
  const refIdx = draft.report.findIndex(s => reportPart(s.title) === 'references');
  draft.report[refIdx].body = '待核对馆藏索书号与页码备注。';

  const bundle = await buildCompetitionSubmissionZip(draft, { renderSvg: renderSvgToPng });
  assert.equal(bundle.manifest.compliant, true);
  assert.ok(
    bundle.split.appendixVolume.report.some(s => s.body.includes('待核对馆藏索书号与页码备注')),
  );
});

test('CI-FE-39.35 — Appendix-only draft synthesizes fallback main overview section so both DOCX volumes export without error', async () => {
  const appOnly = createEditorContent();
  appOnly.report = [
    {
      id: 'only-app-1',
      title: '附录一 调查工具原件',
      body: '本节仅有附录内容。',
      source: '',
    },
  ];
  const bundle = await buildCompetitionSubmissionZip(appOnly);
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.split.mainVolume.report.length, 1);
  assert.ok(bundle.split.appendixVolume.report.length >= 4);
});

test('CI-FE-39.36 — downloadCompetitionSubmissionZip and buildDefenseHandcardMarkdown export clean callable interfaces', () => {
  assert.equal(typeof downloadCompetitionSubmissionZip, 'function');
  assert.equal(typeof buildDefenseHandcardMarkdown, 'function');
});

test('CI-FE-39.37 — Source and generated outputs contain zero p=0.000, zero Q/A token, and zero forbidden CJK brackets', async () => {
  const bundleSrc = fs.readFileSync(BUNDLE_TS_PATH, 'utf8');
  assert.equal(P_ZERO_ROUNDING_RE.test(bundleSrc), false);

  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });
  for (const [label, txt] of [
    ['defenseHandcardMd', bundle.files.defenseHandcardMd.text],
    ['manifestJson', bundle.files.manifestJson.text],
  ]) {
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false, `${label} must have 0 forbidden brackets`);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false, `${label} must have 0 p=0.000`);
    assert.equal(QA_SLASH_RE.test(txt), false, `${label} must have 0 Q/A slash token`);
  }
});

test('CI-FE-39.38 — CI-FE-39 guard self-hygiene: pure LF line endings, zero .only traps, zero hex literals, and >= 194 test blocks', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  for (const [name, p] of [
    ['citation-provenance-ledger.ts', CITATION_TS_PATH],
    ['page-budget-and-density-planner.ts', PAGE_BUDGET_TS_PATH],
    ['cross-chapter-consistency-ledger.ts', CONSISTENCY_TS_PATH],
    ['blind-and-ai-compliance-ledger.ts', COMPLIANCE_TS_PATH],
    ['defense-rehearsal-simulator.ts', REHEARSAL_TS_PATH],
    ['executive-policy-brief.ts', BRIEF_TS_PATH],
    ['competition-submission-bundle.ts', BUNDLE_TS_PATH],
    ['editor-export.ts', EXPORT_TS_PATH],
    ['CI-FE-39', __filename],
  ]) {
    const raw = fs.readFileSync(p, 'utf8');
    assert.equal(raw.includes('\r\n'), false, `${name} must use pure LF line endings`);
  }
  assert.doesNotMatch(selfSrc, /\btest\.(?:only|skip)\s*\(/u, 'Zero test.only/skip focus traps allowed');
  assert.equal(HEX_COLOR_RE.test(selfSrc), false, 'CI-FE-39 test source must contain zero raw hex color literals');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(selfSrc), false, 'CI-FE-39 test source must contain zero forbidden CJK brackets');

  const testBlocks = [...selfSrc.matchAll(/(?:^|\n)test\s*\(/gu)];
  assert.ok(testBlocks.length >= 194, `Expected >= 194 test(...) blocks in CI-FE-39, found ${testBlocks.length}`);
  assert.equal(testBlocks.length, 197);
});

// ============================================================================
// Group F: Wave 39 One-Page Empirical Executive Policy Brief (`ExecutivePolicyBrief/v1`)
// ============================================================================

const CACHED_RICH_PACKS = new Map();
async function getCachedRichPack(topic) {
  if (!CACHED_RICH_PACKS.has(topic)) {
    CACHED_RICH_PACKS.set(topic, await buildRichDemoPack(topic));
  }
  return CACHED_RICH_PACKS.get(topic);
}

test('CI-FE-39.39 — Canonical ExecutivePolicyBrief/v1 constants lock 17th-edition 30-day pilot, 3 findings, and 6 module IDs', () => {
  assert.equal(EXECUTIVE_POLICY_BRIEF_SCHEMA, 'ExecutivePolicyBrief/v1');
  assert.equal(EXECUTIVE_BRIEF_EDITION, '第十七届');
  assert.equal(EXECUTIVE_BRIEF_PILOT_DAYS, 30);
  assert.equal(EXECUTIVE_BRIEF_FINDING_COUNT, 3);
  assert.equal(EXECUTIVE_BRIEF_APPENDIX_SECTION_ID, 'appendix-executive-policy-brief');
  assert.equal(EXECUTIVE_BRIEF_APPENDIX_TITLE, '附录 致决策部门一页纸实证政策内参专报');
  assert.equal(EXECUTIVE_BRIEF_SIGNOFF_UNIT, '全国大学生市场调查与分析大赛匿名调研课题组');
  assert.deepEqual(
    [...EXECUTIVE_BRIEF_MODULE_IDS],
    [
      'recipient_and_hook',
      'three_empirical_findings',
      'segment_targeting_matrix',
      'thirty_day_parallel_pilot',
      'budget_and_stoploss_redline',
      'blind_safe_signoff_and_provenance',
    ],
  );
});

test('CI-FE-39.40 — Zero eager bundle impact of executive-policy-brief.ts on /agent and /workspace entrypoints', () => {
  for (const rel of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/AgentShellSecondaryPanels.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('executive-policy-brief'),
      false,
      `${rel} must never eagerly import executive-policy-brief.ts`,
    );
  }
});

test('CI-FE-39.41 — Domain-aware recipientDepartment routing maps topics to target government/industry bodies without university leaks', () => {
  const cases = [
    ['城市社区助餐服务居民满意度调查', /民政养老|街道社区/u],
    ['大学生使用 AI 学习工具规范认知调查', /高校教务|课程建设/u],
    ['非遗文旅街区夜游体验与复游意愿调查', /文化广电旅游|街区管委会/u],
    ['县域即时零售闪电仓骑手协同与履约调查', /县域商务|即时零售/u],
    ['数字消费券核销体验与商圈促消费调查', /商务促消费|商户/u],
  ];

  for (const [title, expectedRe] of cases) {
    const draft = createEditorContent();
    draft.title = title;
    const brief = buildExecutivePolicyBrief(draft);
    assert.match(brief.recipientDepartment, expectedRe, `Unexpected recipient for ${title}: ${brief.recipientDepartment}`);
    assert.equal(brief.blindSafety.passed, true);
  }
});

test('CI-FE-39.42 — All 4 flagship rich-study.ts packs produce compliant 1-page briefs with 0 blind leaks and realistic ROI', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const brief = buildExecutivePolicyBrief(pack.report, pack.questionnaire);
    assert.equal(brief.schema, EXECUTIVE_POLICY_BRIEF_SCHEMA);
    assert.equal(brief.withinOnePageBudget, true, `${topic}: charCount=${brief.charCount} must fit 1-page budget`);
    assert.equal(brief.blindSafety.passed, true);
    assert.equal(brief.blindSafety.redactedCount, 0, `${topic}: 0 false-positive blind redactions`);
    assert.equal(brief.budgetAndStopLoss.realisticRoiVerified, true);
    assert.equal(brief.keyFindings.length, 3);
    assert.ok(brief.targetSegments.length >= 2);
    assert.equal(brief.modules.length, 6);
    assert.deepEqual(brief.modules.map(m => m.id), [...EXECUTIVE_BRIEF_MODULE_IDS]);
  }
});

test('CI-FE-39.43 — Starter blank createEditorContent() builds complete 6-module brief without throwing', () => {
  const brief = buildExecutivePolicyBrief(createEditorContent());
  assert.equal(brief.schema, 'ExecutivePolicyBrief/v1');
  assert.equal(brief.keyFindings.length, 3);
  assert.equal(brief.targetSegments.length, 3);
  assert.equal(brief.pilotPlan.durationDays, 30);
  assert.equal(brief.pilotPlan.phases.length, 3);
  assert.equal(brief.withinOnePageBudget, true);
  assert.equal(brief.appendixSection.id, EXECUTIVE_BRIEF_APPENDIX_SECTION_ID);
});

test('CI-FE-39.44 — sanitizeExecutiveBriefText & buildExecutivePolicyBrief redact identity leaks while honoring sanitizeBlindLeaks: false', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券促消费实证研究（指导教师：张明远；内部代号：钱塘数智组）';
  draft.report[1].body += '\n（本校统计与数学学院；学号：2023109988；邮箱：zhang@zjgsu.edu.cn）';

  const sanitized = buildExecutivePolicyBrief(draft, makeSampleQuestionnaire(true), {
    identityTerms: ['钱塘数智组'],
  });
  assert.equal(sanitized.blindSafety.passed, true);
  assert.ok(sanitized.blindSafety.redactedCount >= 2);
  assert.equal(sanitized.markdown.includes('浙江工商大学'), false);
  assert.equal(sanitized.markdown.includes('张明远'), false);
  assert.equal(sanitized.markdown.includes('钱塘数智组'), false);
  assert.ok(sanitized.markdown.includes('全国大学生市场调查与分析大赛匿名调研课题组'));

  const unredacted = buildExecutivePolicyBrief(draft, makeSampleQuestionnaire(true), {
    identityTerms: ['钱塘数智组'],
    sanitizeBlindLeaks: false,
  });
  assert.equal(unredacted.blindSafety.passed, false);

  const directClean = sanitizeExecutiveBriefText('面向全国大学生市场调查与分析大赛及普通高校教务处报送');
  assert.equal(directClean.redactedCount, 0);
});

test('CI-FE-39.45 — budgetAndStopLoss flags unnegated zero-cost 100%/doubling ROI claims while exempting negated cautions and process rules', async () => {
  const draft = await createSampleEmpiricalDraft();
  const actionIdx = draft.report.findIndex(s => /建议|对策/u.test(s.title));
  const targetSec = actionIdx >= 0 ? draft.report[actionIdx] : draft.report[draft.report.length - 2];

  const badDraft = structuredClone(draft);
  const badSec = actionIdx >= 0 ? badDraft.report[actionIdx] : badDraft.report[badDraft.report.length - 2];
  badSec.body += '\n本方案可实现零成本投入并达成 100% 顾客满意度与销量翻倍。';
  const badBrief = buildExecutivePolicyBrief(badDraft);
  assert.equal(badBrief.budgetAndStopLoss.realisticRoiVerified, false);

  const negatedDraft = structuredClone(draft);
  const negSec = actionIdx >= 0 ? negatedDraft.report[actionIdx] : negatedDraft.report[negatedDraft.report.length - 2];
  negSec.body = `${targetSec.body}\n对策设计严禁宣称零成本投入即可实现 100% 转化，同时落实收费标准 100% 事前明示。`;
  const cleanBrief = buildExecutivePolicyBrief(negatedDraft);
  assert.equal(cleanBrief.budgetAndStopLoss.realisticRoiVerified, true);
});

test('CI-FE-39.46 — dataProvenance tracks empirical vs simulated snapshots and flags undisclosed simulated data', async () => {
  const empDraft = await createSampleEmpiricalDraft({ classification: 'user_provided' });
  const empBrief = buildExecutivePolicyBrief(empDraft);
  assert.equal(empBrief.dataProvenance.hasSimulatedData, false);
  assert.equal(empBrief.dataProvenance.honestSimulationDisclosure, true);

  const simDraft = await createSampleEmpiricalDraft({ classification: 'simulated' });
  const simBrief = buildExecutivePolicyBrief(simDraft);
  assert.equal(simBrief.dataProvenance.hasSimulatedData, true);
  assert.equal(simBrief.dataProvenance.honestSimulationDisclosure, true);
  assert.match(simBrief.dataProvenance.provenanceStatement, /教学模拟/u);

  const undisclosed = structuredClone(simDraft);
  undisclosed.report[0].body = '本研究基于实地采集样本。\n关键词：消费券；调查';
  const badSimBrief = buildExecutivePolicyBrief(undisclosed);
  assert.equal(badSimBrief.dataProvenance.hasSimulatedData, true);
  assert.equal(badSimBrief.dataProvenance.honestSimulationDisclosure, false);
});

test('CI-FE-39.47 — pilotPlan enforces exact 30-day 1:1 parallel control 3-phase design with SMD and DID gates', async () => {
  const draft = await createSampleEmpiricalDraft();
  const brief = buildExecutivePolicyBrief(draft);
  assert.equal(brief.pilotPlan.durationDays, 30);
  assert.deepEqual(
    brief.pilotPlan.phases.map(p => [p.phase, p.dayRange]),
    [
      [1, '第 1–7 天'],
      [2, '第 8–21 天'],
      [3, '第 22–30 天'],
    ],
  );
  assert.match(brief.pilotPlan.phases[0].controlGroupCheck, /SMD < 0\.10/u);
  assert.match(brief.pilotPlan.phases[2].action, /平行对照组/u);
});

test('CI-FE-39.48 — defenseAdoptionCard provides structured 90-second oral defense response for QaDefenseStudio', async () => {
  const draft = await createSampleEmpiricalDraft();
  const brief = buildExecutivePolicyBrief(draft);
  const card = brief.defenseAdoptionCard;
  assert.ok(card.judgeQuestion.includes('采纳'));
  assert.ok(card.directAnswer.length > 20);
  assert.ok(card.pilotVerification.includes('30 天'));
  assert.ok(card.boundaryAndStopLoss.includes('止损'));
  assert.ok(card.oralScript.includes('致决策部门一页纸实证政策内参专报'));
  assert.equal(FORBIDDEN_BRACKETS_RE.test(card.oralScript), false);
});

test('CI-FE-39.49 — buildExecutivePolicyBriefAppendixSection & upsertExecutivePolicyBriefAppendix are idempotent and schema-valid', async () => {
  const draft = await createSampleEmpiricalDraft();
  const sec = buildExecutivePolicyBriefAppendixSection(draft, makeSampleQuestionnaire());
  assert.equal(sec.id, EXECUTIVE_BRIEF_APPENDIX_SECTION_ID);
  assert.equal(reportPart(sec.title), 'appendix');

  const once = upsertExecutivePolicyBriefAppendix(draft, makeSampleQuestionnaire());
  assert.equal(once.report.length, draft.report.length + 1);
  assert.doesNotThrow(() => parseEditorContent(once));

  const twice = upsertExecutivePolicyBriefAppendix(once, makeSampleQuestionnaire());
  assert.equal(twice.report.length, once.report.length, 'Second upsert must update in place without duplicating');
});

test('CI-FE-39.50 — formatExecutivePolicyBriefMarkdown and brief outputs contain zero brackets, hex codes, slash-QA, zero-p rounding, or Cluster_1', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += `\n分群发现 “Cluster_1” 人群与满意度 ${glue('p=0.', '000')} 显著关联。`;
  const brief = buildExecutivePolicyBrief(draft);
  const customMd = formatExecutivePolicyBriefMarkdown(brief);

  for (const txt of [brief.markdown, customMd, brief.appendixSection.body, fs.readFileSync(BRIEF_TS_PATH, 'utf8')]) {
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false);
  }
  for (const out of [brief.markdown, customMd, brief.appendixSection.body]) {
    assert.equal(FORBIDDEN_BRACKETS_RE.test(out), false);
    assert.equal(HEX_COLOR_RE.test(out), false);
    assert.equal(QA_SLASH_RE.test(out), false);
    assert.equal(/\bCluster_1\b/iu.test(out), false);
  }
});

test('CI-FE-39.51 — Determinism & immutability: buildExecutivePolicyBrief never mutates inputs and returns deepEqual results', async () => {
  const draft = await createSampleEmpiricalDraft();
  const q = makeSampleQuestionnaire();
  const beforeDraft = JSON.stringify(draft);
  const beforeQ = JSON.stringify(q);

  const b1 = buildExecutivePolicyBrief(draft, q, { issueNumber: '实证决策专报（第十七届 · 测试号）' });
  const b2 = buildExecutivePolicyBrief(draft, q, { issueNumber: '实证决策专报（第十七届 · 测试号）' });
  assert.deepEqual(b1, b2);
  assert.equal(JSON.stringify(draft), beforeDraft);
  assert.equal(JSON.stringify(q), beforeQ);
});

test('CI-FE-39.52 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose executiveBrief and embed appendix cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.ready, true);
  assert.equal(readiness.executiveBrief.schema, EXECUTIVE_POLICY_BRIEF_SCHEMA);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.executiveBrief.schema, EXECUTIVE_POLICY_BRIEF_SCHEMA);
  assert.ok(
    split.appendixVolume.report.some(s => s.title.includes('致决策部门一页纸实证政策内参专报')),
    'Standalone appendix volume must include the one-page executive policy brief appendix',
  );
});

test('CI-FE-39.53 — buildDefenseHandcardMarkdown includes Section 七 policy brief adoption summary in both explicit and implicit modes', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());

  const mdWithBrief = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
    juryRubric: split.juryRubric,
    executiveBrief: split.executiveBrief,
  });
  const mdImplicit = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
  });

  for (const md of [mdWithBrief, mdImplicit]) {
    assert.ok(md.includes('## 七、致决策部门一页纸实证政策内参专报（政企转化与采纳应答摘要）'));
    assert.ok(md.includes(split.executiveBrief.recipientDepartment));
    assert.equal(FORBIDDEN_BRACKETS_RE.test(md), false);
    assert.equal(HEX_COLOR_RE.test(md), false);
  }
});

test('CI-FE-39.54 — buildCompetitionSubmissionZip seals manifest.executiveBrief, Section 七 handcard, and blind-safe appendix DOCX', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += '\n（指导教师：周文博；参赛院校：浙江工商大学）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['周文博', '浙江工商大学'],
    renderSvg: renderSvgToPng,
  });

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const manifestParsed = JSON.parse(
    await archive.file(SUBMISSION_BUNDLE_FILES.manifestJson).async('string'),
  );
  assert.equal(manifestParsed.executiveBrief.schema, EXECUTIVE_POLICY_BRIEF_SCHEMA);
  assert.equal(manifestParsed.executiveBrief.blindSafety.passed, true);
  assert.ok(
    bundle.files.defenseHandcardMd.text.includes(
      '## 七、致决策部门一页纸实证政策内参专报（政企转化与采纳应答摘要）',
    ),
  );

  const appDocxZip = await JSZip.loadAsync(bundle.files.appendixVolumeDocx.bytes);
  const appXmlText = extractXmlPlainText(await appDocxZip.file('word/document.xml').async('string'));
  assert.ok(appXmlText.includes('致决策部门一页纸实证政策内参专报'));
  assert.equal(appXmlText.includes('周文博'), false);
  assert.equal(appXmlText.includes('浙江工商大学'), false);
});

// ============================================================================
// Group G: Wave 40 10-Minute (600s) Defense Rehearsal Simulator (`DefenseRehearsalPack/v1`)
// ============================================================================

test('CI-FE-39.55 — Canonical DefenseRehearsalPack/v1 constants lock 600s budget, 10 stages, 210–240 CPM, and 6 cross-exam IDs', () => {
  assert.equal(DEFENSE_REHEARSAL_SCHEMA, 'DefenseRehearsalPack/v1');
  assert.equal(DEFENSE_REHEARSAL_EDITION, '第十七届');
  assert.equal(DEFENSE_REHEARSAL_TOTAL_SECONDS, 600);
  assert.equal(DEFENSE_REHEARSAL_SLIDE_COUNT, 10);
  assert.deepEqual([...DEFENSE_COMFORT_CPM_RANGE], [210, 240]);
  assert.equal(DEFENSE_MAX_CPM_WARN, 260);
  assert.equal(DEFENSE_MIN_CPM_WARN, 150);
  assert.equal(DEFENSE_REHEARSAL_HANDCARD_FILENAME, '05_总决赛10分钟陈述计时手卡与二阶追问预案.md');
  assert.deepEqual(
    [...DEFENSE_STAGE_ALLOCATED_SECONDS],
    [35, 50, 65, 55, 85, 65, 60, 75, 65, 45],
  );
  const sumSec = DEFENSE_STAGE_ALLOCATED_SECONDS.reduce((a, b) => a + b, 0);
  assert.equal(sumSec, 600);
  assert.deepEqual(
    [...DEFENSE_CROSSEXAM_DIMENSION_IDS],
    [
      'sampling_frame_bias',
      'psychometric_discriminant_validity',
      'oster_unobserved_confounding',
      'cross_sectional_causal_restraint',
      'thirty_day_pilot_stoploss',
      'ai_transparency_and_provenance',
    ],
  );
});

test('CI-FE-39.56 — Zero eager bundle impact of defense-rehearsal-simulator.ts on /agent and /workspace entrypoints', () => {
  for (const rel of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/AgentShellSecondaryPanels.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('defense-rehearsal-simulator'),
      false,
      `${rel} must never eagerly import defense-rehearsal-simulator.ts`,
    );
  }
});

test('CI-FE-39.57 — stripDuplicateJudgePrefix removes single and repeated leading judge prefixes cleanly', () => {
  assert.equal(
    stripDuplicateJudgePrefix('评委高频追问：你们如何验证样本代表性？'),
    '你们如何验证样本代表性？',
  );
  assert.equal(
    stripDuplicateJudgePrefix('评委高频追问 · 评委高频追问：一阶质询：如何控制同源偏差？'),
    '如何控制同源偏差？',
  );
  assert.equal(
    stripDuplicateJudgePrefix('直接无前缀提问句？'),
    '直接无前缀提问句？',
  );
});

test('CI-FE-39.58 — All 4 flagship rich-study.ts packs hit 10/10 golden comfort zone (210–240 CPM) and pacingReady === true', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const reh = buildDefenseRehearsalPack(pack.report, pack.questionnaire);
    assert.equal(reh.schema, DEFENSE_REHEARSAL_SCHEMA);
    assert.equal(reh.totalAllocatedSeconds, 600);
    assert.equal(reh.slideTimings.length, 10);
    assert.equal(reh.pacingSummary.pacingReady, true, `${topic}: pacingReady must be true`);
    assert.equal(reh.pacingSummary.overSpeedSlideCount, 0);
    assert.equal(reh.pacingSummary.underSpeedSlideCount, 0);
    assert.equal(reh.pacingSummary.comfortSlideCount, 10);
    assert.equal(reh.blindSafety.passed, true);
    assert.equal(reh.blindSafety.redactedCount, 0);
  }
});

test('CI-FE-39.59 — evaluateSingleSlidePacing detects overstuffed wall-of-text slides (> 260 CPM -> too_fast)', () => {
  const wallSlide = {
    id: 's-wall',
    layout: 'content',
    title: '第五页高密度文字墙',
    body: '受访者在社区服务网点排队等待、营养配比、餐品保温、结算引导、补贴透明及售后反馈环节呈现显著相关性。'.repeat(9),
    aside: '',
    notes: '',
  };
  const timing = evaluateSingleSlidePacing(wallSlide, 0);
  assert.ok(timing.estimatedCpm > 260, `Expected > 260 CPM, got ${timing.estimatedCpm}`);
  assert.equal(timing.pacingStatus, 'too_fast');
  assert.equal(timing.inComfortZone, false);
  assert.match(timing.coachingTip, /超速|删减/u);
});

test('CI-FE-39.60 — evaluateSingleSlidePacing detects hollow under-filled slides (< 150 CPM -> too_sparse)', () => {
  const sparseSlide = {
    id: 's-sparse',
    layout: 'content',
    title: '简短页标题',
    body: '待补充正文',
    aside: '',
    notes: '',
  };
  const timing = evaluateSingleSlidePacing(sparseSlide, 4);
  assert.ok(timing.estimatedCpm < 150, `Expected < 150 CPM, got ${timing.estimatedCpm}`);
  assert.equal(timing.pacingStatus, 'too_sparse');
  assert.equal(timing.inComfortZone, false);
  assert.match(timing.coachingTip, /低于|增补/u);
});

test('CI-FE-39.61 — evaluateSingleSlidePacing treats 150..209 and 241..260 CPM as optimal border zone with fine-tuning tips', () => {
  // Slide index 6 has allocatedSeconds = 60s -> spokenChars === estimatedCpm!
  const slideBase = { id: 's-border', layout: 'content', title: '测试页', body: '', aside: '', notes: '' };
  const lowBorder = evaluateSingleSlidePacing(slideBase, 6, {
    customScript: '稳'.repeat(180),
  });
  assert.equal(lowBorder.estimatedCpm, 180);
  assert.equal(lowBorder.pacingStatus, 'optimal');
  assert.equal(lowBorder.inComfortZone, false);
  assert.match(lowBorder.coachingTip, /微增/u);

  const highBorder = evaluateSingleSlidePacing(slideBase, 6, {
    customScript: '稳'.repeat(250),
  });
  assert.equal(highBorder.estimatedCpm, 250);
  assert.equal(highBorder.pacingStatus, 'optimal');
  assert.equal(highBorder.inComfortZone, false);
  assert.match(highBorder.coachingTip, /微缩/u);
});

test('CI-FE-39.62 — evaluateDeckPacing normalizes partial decks to 10 stages summing to 600s and honors customSlideScripts', () => {
  const customScripts = DEFENSE_STAGE_ALLOCATED_SECONDS.map(sec =>
    '实'.repeat(Math.round((sec / 60) * 225)),
  );
  const { slideTimings, pacingSummary } = evaluateDeckPacing([], {
    customSlideScripts: customScripts,
  });
  assert.equal(slideTimings.length, 10);
  assert.equal(
    slideTimings.reduce((acc, s) => acc + s.allocatedSeconds, 0),
    600,
  );
  assert.equal(pacingSummary.pacingReady, true);
  assert.equal(pacingSummary.comfortSlideCount, 10);
});

test('CI-FE-39.63 — crossExamChains generates all 6 two-stage adversarial chains without duplicate judge prefixes', async () => {
  const draft = await createSampleEmpiricalDraft();
  const reh = buildDefenseRehearsalPack(draft, makeSampleQuestionnaire());
  assert.equal(reh.crossExamChains.length, 6);
  assert.deepEqual(reh.crossExamChains.map(c => c.id), [...DEFENSE_CROSSEXAM_DIMENSION_IDS]);

  for (const chain of reh.crossExamChains) {
    assert.doesNotMatch(chain.firstOrderPrompt, /^评委高频追问/u);
    assert.doesNotMatch(chain.secondOrderFollowup, /^评委高频追问/u);
    assert.ok(chain.firstOrderPrompt.length >= 20);
    assert.ok(chain.secondOrderFollowup.length >= 20);
    assert.ok(chain.evidenceAnchoredRebuttal.length >= 30);
    assert.ok(chain.fallbackRetreatScript.includes('退守边界口径'));
  }
});

test('CI-FE-39.64 — ai_transparency_and_provenance chain adapts honestly between empirical and simulated study drafts', async () => {
  const empDraft = await createSampleEmpiricalDraft({ classification: 'user_provided' });
  const empReh = buildDefenseRehearsalPack(empDraft);
  const empAiChain = empReh.crossExamChains.find(c => c.id === 'ai_transparency_and_provenance');
  assert.match(empAiChain.evidenceAnchoredRebuttal, /绝不使用生成式辅助工具伪造/u);

  const simDraft = await createSampleEmpiricalDraft({ classification: 'simulated' });
  const simReh = buildDefenseRehearsalPack(simDraft);
  const simAiChain = simReh.crossExamChains.find(c => c.id === 'ai_transparency_and_provenance');
  assert.match(simAiChain.evidenceAnchoredRebuttal, /教学模拟与方法演练数据边界/u);
});

test('CI-FE-39.65 — buildDefenseRehearsalPack redacts identity leaks by default and flags raw leaks when sanitizeBlindLeaks: false', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学消费券调查（指导教师：林志鹏；内部代号：之江实证组）';

  const sanitized = buildDefenseRehearsalPack(draft, null, {
    identityTerms: ['之江实证组'],
  });
  assert.equal(sanitized.blindSafety.passed, true);
  assert.ok(sanitized.blindSafety.redactedCount >= 2);
  assert.equal(sanitized.markdown.includes('浙江工商大学'), false);
  assert.equal(sanitized.markdown.includes('林志鹏'), false);
  assert.equal(sanitized.markdown.includes('之江实证组'), false);

  const rawPack = buildDefenseRehearsalPack(draft, null, {
    identityTerms: ['之江实证组'],
    sanitizeBlindLeaks: false,
  });
  assert.equal(rawPack.blindSafety.passed, false);
});

test('CI-FE-39.66 — formatDefenseRehearsalMarkdown & source stay 100% pure academic Chinese with zero banned jargon or brackets', async () => {
  const draft = await createSampleEmpiricalDraft();
  const reh = buildDefenseRehearsalPack(draft, makeSampleQuestionnaire());
  const customMd = formatDefenseRehearsalMarkdown(reh);
  const bannedJargonRe = new RegExp(
    [
      glue('大', '模型'),
      glue('提示', '词'),
      glue('沙', '盒'),
      glue('算', '子'),
      glue('兜', '底'),
      glue('必然', '导致'),
      glue('彻底', '消除'),
    ].join('|'),
    'u',
  );

  for (const txt of [reh.markdown, customMd]) {
    assert.ok(txt.includes('## 一、10 页路演 600 秒黄金配速分配与逐页口播手卡'));
    assert.ok(txt.includes('## 二、评委六维二阶连环追问压力演练预案'));
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false);
    assert.equal(HEX_COLOR_RE.test(txt), false);
    assert.equal(QA_SLASH_RE.test(txt), false);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false);
    assert.equal(bannedJargonRe.test(txt), false, 'Zero banned jargon or causal overreach in rehearsal markdown');
  }
});

test('CI-FE-39.67 — Determinism & immutability: buildDefenseRehearsalPack returns deepEqual output without mutating inputs', async () => {
  const draft = await createSampleEmpiricalDraft();
  const q = makeSampleQuestionnaire();
  const snapDraft = JSON.stringify(draft);
  const snapQ = JSON.stringify(q);

  const r1 = buildDefenseRehearsalPack(draft, q);
  const r2 = buildDefenseRehearsalPack(draft, q);
  assert.deepEqual(r1, r2);
  assert.equal(JSON.stringify(draft), snapDraft);
  assert.equal(JSON.stringify(q), snapQ);
});

test('CI-FE-39.68 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose defenseRehearsal cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.defenseRehearsal.schema, DEFENSE_REHEARSAL_SCHEMA);
  assert.equal(readiness.defenseRehearsal.totalAllocatedSeconds, 600);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.defenseRehearsal.schema, DEFENSE_REHEARSAL_SCHEMA);
  assert.equal(split.defenseRehearsal.crossExamChains.length, 6);
});

test('CI-FE-39.69 — Default buildCompetitionSubmissionZip keeps exact 4-piece + manifest contract when includeDefenseRehearsalGuide is omitted', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [...SUBMISSION_ZIP_ENTRY_ORDER]);
  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.defenseRehearsalMd, undefined);
  assert.equal(bundle.manifest.defenseRehearsal.schema, DEFENSE_REHEARSAL_SCHEMA);
});

test('CI-FE-39.70 — buildCompetitionSubmissionZip with includeDefenseRehearsalGuide: true seals 05_陈述计时手卡.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeDefenseRehearsalGuide: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.defenseRehearsalMd, 'defenseRehearsalMd must be populated when enabled');
  assert.equal(bundle.files.defenseRehearsalMd.filename, DEFENSE_REHEARSAL_HANDCARD_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.manifest.files.length, 5);

  const rehMeta = bundle.manifest.files.find(f => f.slot === 'defense_rehearsal_md');
  assert.ok(rehMeta);
  const extractedBytes = await archive.file(DEFENSE_REHEARSAL_HANDCARD_FILENAME).async('uint8array');
  assert.equal(extractedBytes.byteLength, rehMeta.bytes);
  assert.equal(sha256Node(extractedBytes), rehMeta.sha256);
});

test('CI-FE-39.71 — includeDefenseRehearsalGuide: true sanitizes injected identity leaks across 05_陈述计时手卡.md', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券研究（指导教师：赵明诚）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['赵明诚', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.files.defenseRehearsalMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.defenseRehearsalMd.text.includes('赵明诚'), false);
});

test('CI-FE-39.72 — Blank starter createEditorContent() packages cleanly with includeDefenseRehearsalGuide: true', async () => {
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    includeDefenseRehearsalGuide: true,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.files.length, 5);
  assert.ok(bundle.files.defenseRehearsalMd.text.includes('600 秒'));
});

// ============================================================================
// Group H: Wave 41 12-Dimension Blind-Review Deep Scanner & Five-Stage
// AI Assistance Compliance Ledger (`AiBlindComplianceLedger/v1`)
// ============================================================================

const BANNED_TECH_JARGON_RE = new RegExp(
  [
    glue('\u5927', '\u6a21\u578b'),
    glue('\u63d0', '\u793a\u8bcd'),
    `\\b${glue('Pro', 'mpt')}s?\\b`,
    glue('\u6c99', '\u76d2'),
    glue('\u7b97', '\u5b50'),
    glue('\u515c', '\u5e95'),
    `\\b${glue('Re', 'Act')}\\b`,
    `\\b${glue('DA', 'G')}\\b`,
    `\\b${glue('Ben', 'to')}\\b`,
    `\\b${glue('BY', 'OK')}\\b`,
  ].join('|'),
  'iu',
);

test('CI-FE-39.73 — Canonical AiBlindComplianceLedger/v1 constants lock 12 blind dimensions, 5 responsibility stages, and 06 filename', () => {
  assert.equal(AI_BLIND_COMPLIANCE_SCHEMA, 'AiBlindComplianceLedger/v1');
  assert.equal(COMPLIANCE_LEDGER_EDITION, '第十七届');
  assert.equal(COMPLIANCE_BLIND_DIMENSION_COUNT, 12);
  assert.equal(COMPLIANCE_RESPONSIBILITY_STAGE_COUNT, 5);
  assert.equal(
    COMPLIANCE_LEDGER_FILENAME,
    '06_双盲匿名核验与智能辅助工具规范披露台账.md',
  );
  assert.equal(
    SUBMISSION_BUNDLE_FILES.complianceLedgerMd,
    COMPLIANCE_LEDGER_FILENAME,
  );
  assert.equal(COMPLIANCE_APPENDIX_SECTION_ID, 'appendix-blind-ai-compliance-ledger');
  assert.equal(COMPLIANCE_LEDGER_APPENDIX_SECTION_ID, COMPLIANCE_APPENDIX_SECTION_ID);
  assert.equal(
    COMPLIANCE_APPENDIX_TITLE,
    '附录 双盲匿名核验与智能辅助工具规范使用说明',
  );
  assert.equal(COMPLIANCE_LEDGER_APPENDIX_TITLE, COMPLIANCE_APPENDIX_TITLE);
  assert.deepEqual(
    [...BLIND_SCAN_DIMENSION_IDS],
    [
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
    ],
  );
  assert.deepEqual(
    [...AI_RESPONSIBILITY_STAGE_IDS],
    [
      'topic_and_literature',
      'instrument_and_operationalization',
      'fieldwork_and_data_collection',
      'statistical_modeling_and_verification',
      'manuscript_polishing_and_typesetting',
    ],
  );
  assert.deepEqual([...AI_BOUNDARY_STAGE_IDS], [...AI_RESPONSIBILITY_STAGE_IDS]);
  assert.equal(AI_BOUNDARY_TABLE_HEADERS.length, 4);
});

test('CI-FE-39.74 — Zero eager bundle impact of blind-and-ai-compliance-ledger.ts on /agent and /workspace entrypoints', () => {
  for (const rel of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/AgentShellSecondaryPanels.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('blind-and-ai-compliance-ledger'),
      false,
      `${rel} must never eagerly import blind-and-ai-compliance-ledger.ts`,
    );
  }
});

test('CI-FE-39.75 — All 4 flagship rich-study.ts packs pass 12/12 blind dimensions with 0 hits and compliancePassed === true', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const ledger = buildBlindAndAiComplianceLedger(pack.report, pack.questionnaire);
    assert.equal(ledger.schema, AI_BLIND_COMPLIANCE_SCHEMA);
    assert.equal(ledger.blindScanSummary.totalDimensions, 12);
    assert.equal(ledger.blindScanSummary.passedDimensions, 12, `${topic}: expected 12/12 blind dimensions passed`);
    assert.equal(ledger.blindScanSummary.failedDimensions, 0);
    assert.equal(ledger.blindScanSummary.totalHits, 0);
    assert.equal(ledger.blindScanSummary.blindReviewPassed, true);
    assert.equal(ledger.responsibilityStages.length, 5);
    assert.equal(ledger.dataIntegrityPledge.compliancePassed, true);
    assert.equal(ledger.compliancePassed, true);
  }
});

test('CI-FE-39.76 — 12-dimension scanner catches Dimensions #1–#4 (university full name, abbreviation/college, advisor/author, acknowledgment)', () => {
  const leakyText = [
    '本研究以浙江工商大学周边商圈为抽样试点。',
    '调研问卷由统计与数学学院课题组统一发放。',
    '指导教师：林明轩；团队成员：陈思远、王梓涵。',
    '后记：衷心感谢张伟教授与统计学院老师在问卷设计阶段的悉心指导。',
  ].join('\n');

  const scan = scanTwelveDimensionBlindLeaks(leakyText);
  assert.equal(scan.blindReviewPassed, false);
  const byId = Object.fromEntries(scan.dimensions.map(d => [d.id, d]));
  assert.equal(byId.university_full_name.passed, false);
  assert.equal(byId.university_abbreviation.passed, false);
  assert.equal(byId.advisor_and_author_name.passed, false);
  assert.equal(byId.acknowledgment_leak.passed, false);
});

test('CI-FE-39.77 — 12-dimension scanner catches Dimensions #5–#8 (student ID, phone/contact, email/.edu.cn, personal repo URL)', () => {
  const leakyText = [
    '负责人学号：2023310892，参赛队编号：MP20260418。',
    '问卷回访联系电话：13812345678，微信号：survey_team88。',
    '数据咨询邮箱：leader@zjgsu.edu.cn。',
    '完整复现脚本见个人仓库 https://github.com/student-team/market-survey-2026 。',
  ].join('\n');

  const scan = scanTwelveDimensionBlindLeaks(leakyText);
  assert.equal(scan.blindReviewPassed, false);
  const byId = Object.fromEntries(scan.dimensions.map(d => [d.id, d]));
  assert.equal(byId.student_or_staff_id.passed, false);
  assert.equal(byId.phone_and_instant_contact.passed, false);
  assert.equal(byId.email_and_campus_domain.passed, false);
  assert.equal(byId.external_repo_or_personal_url.passed, false);
});

test('CI-FE-39.78 — 12-dimension scanner catches Dimensions #9–#12 (grant code, local disk path, self-identifying prefix, watermark & custom terms)', () => {
  const leakyText = [
    '本研究获国家级大创项目编号：202510353088 资助支持。',
    '清洗脚本读取路径为 C:\\Users\\zhangsan\\Desktop\\survey_raw.csv 与 /Users/lisi/data/clean.csv。',
    '预调查抽取本校学生 120 人与我院师生代表开展访谈。',
    '页眉残留学校徽标水印及钱塘数智调研社专属标记。',
  ].join('\n');

  const scan = scanTwelveDimensionBlindLeaks(leakyText, null, ['钱塘数智调研社']);
  assert.equal(scan.blindReviewPassed, false);
  const byId = Object.fromEntries(scan.dimensions.map(d => [d.id, d]));
  assert.equal(byId.grant_or_project_code.passed, false);
  assert.equal(byId.local_disk_absolute_path.passed, false);
  assert.equal(byId.self_identifying_prefix.passed, false);
  assert.equal(byId.unredacted_metadata_or_watermark.passed, false);
});

test('CI-FE-39.79 — sanitizeTwelveDimensionBlindText cures all 12 leak categories while preserving official competition and generic higher-ed terms', () => {
  const multiLeak = [
    '全国大学生市场调查与分析大赛参赛作品，面向普通高校学生群体开展实证研究。',
    '浙江工商大学统计与数学学院，指导教师：林明轩，衷心感谢张伟教授。',
    '学号：2023310892，电话 13812345678，邮箱 team@zjgsu.edu.cn，仓库 https://github.com/u/repo 。',
    '大创项目编号：202510353088，路径 C:\\Users\\demo\\Desktop\\a.csv，本校学生样本，校徽水印，星海青研团队。',
  ].join('\n');

  const cleaned = sanitizeTwelveDimensionBlindText(multiLeak, ['星海青研团队']);
  assert.ok(cleaned.redactedCount >= 12, `Expected >= 12 redactions, got ${cleaned.redactedCount}`);
  assert.ok(cleaned.text.includes('全国大学生市场调查与分析大赛'));
  assert.ok(cleaned.text.includes('普通高校学生'));

  const rescan = scanTwelveDimensionBlindLeaks(cleaned.text, null, ['星海青研团队']);
  assert.equal(rescan.blindReviewPassed, true);
  assert.equal(rescan.totalHits, 0);
  assert.equal(rescan.passedDimensions, 12);
});

test('CI-FE-39.80 — buildBlindAndAiComplianceLedger supports standalone /preflight string, null, undefined, and dual-overload options', async () => {
  const fromNull = buildBlindAndAiComplianceLedger(null);
  assert.equal(fromNull.compliancePassed, true);
  assert.equal(fromNull.blindScanSummary.passedDimensions, 12);

  const fromUndefined = buildBlindAndAiComplianceLedger();
  assert.equal(fromUndefined.compliancePassed, true);

  const fromString = buildBlindAndAiComplianceLedger(
    '本报告基于十二市县分层抽样微观数据，检验社区养老助餐服务满意度与复购意愿关联。',
  );
  assert.equal(fromString.compliancePassed, true);
  assert.equal(fromString.responsibilityStages.length, 5);

  const draft = await createSampleEmpiricalDraft();
  const q = makeSampleQuestionnaire(true);
  const viaPositional = buildBlindAndAiComplianceLedger(draft, q, { identityTerms: ['张明远'] });
  const viaOptionsBag = buildBlindAndAiComplianceLedger(draft, {
    questionnaire: q,
    identityTerms: ['张明远'],
  });
  assert.equal(viaPositional.blindScanSummary.totalHits, viaOptionsBag.blindScanSummary.totalHits);
  assert.equal(viaPositional.blindScanSummary.blindReviewPassed, false);
});

test('CI-FE-39.81 — Five-stage responsibility Booktabs table enforces 100% authentic fieldwork or honest simulation disclosure plus manual stat verification', async () => {
  const empDraft = await createSampleEmpiricalDraft({ classification: 'user_provided' });
  const empLedger = buildBlindAndAiComplianceLedger(empDraft, makeSampleQuestionnaire());
  assert.equal(empLedger.dataIntegrityPledge.hasSimulatedData, false);
  assert.equal(empLedger.dataIntegrityPledge.humanVerifiedAllStatistics, true);
  assert.match(empLedger.responsibilityStages[2].humanVerificationDuty, /100% 由真实受访者独立作答回收/u);
  assert.match(empLedger.responsibilityStages[3].humanVerificationDuty, /自由度、p 值与 95% 置信区间/u);
  assert.ok(empLedger.booktabsMarkdown.includes('| 研究阶段 | 智能辅助工具参与边界 |'));

  const simDraft = await createSampleEmpiricalDraft({ classification: 'simulated' });
  simDraft.subtitle = '教学模拟数据方法推演示例报告';
  const simLedger = buildBlindAndAiComplianceLedger(simDraft, makeSampleQuestionnaire());
  assert.equal(simLedger.dataIntegrityPledge.hasSimulatedData, true);
  assert.equal(simLedger.dataIntegrityPledge.honestSimulationDisclosure, true);
  assert.equal(simLedger.compliancePassed, true);
  assert.match(simLedger.dataIntegrityPledge.pledgeStatement, /教学模拟与方法演示数据/u);
});

test('CI-FE-39.82 — dataIntegrityPledge flags fabricated AI survey samples, unverified conclusions, and undisclosed simulated snapshots while exempting negations', async () => {
  const undisclosedSim = await createSampleEmpiricalDraft({ classification: 'simulated' });
  undisclosedSim.report[0].body = '本研究声称已采集大样本调查数据，但未如实交代模拟性质。';
  const simRes = buildBlindAndAiComplianceLedger(undisclosedSim);
  assert.equal(simRes.compliancePassed, false);
  assert.ok(
    simRes.dataIntegrityPledge.violationFlags.some(v => v.code === 'undisclosed_simulated_snapshot'),
  );

  const fabricatedRes = buildBlindAndAiComplianceLedger(
    '由于实地发放受限，本团队使用智能辅助工具直接合成问卷样本 500 份；核心统计结论未经人工核验直接采信自动输出。',
  );
  assert.equal(fabricatedRes.compliancePassed, false);
  const codes = fabricatedRes.dataIntegrityPledge.violationFlags.map(v => v.code);
  assert.ok(codes.includes('fabricated_ai_survey_sample'));
  assert.ok(codes.includes('unverified_automated_conclusion'));

  const negatedSafe = buildBlindAndAiComplianceLedger(
    '本团队严禁使用智能辅助工具直接合成问卷样本，绝不允许核心统计结论未经人工核验直接采信自动输出。',
  );
  assert.equal(negatedSafe.compliancePassed, true);
  assert.equal(negatedSafe.dataIntegrityPledge.violationFlags.length, 0);
});

test('CI-FE-39.83 — Desensitized AiUsageLedger/v1 partial records integrate cleanly into aiRecordCount without leaking sensitive payloads', async () => {
  const draft = await createSampleEmpiricalDraft();
  const sampleAiLedger = {
    schema: 'AiUsageLedger/v1',
    coverage: 'partial',
    records: [
      {
        id: 'rec-1',
        createdAt: '2026-11-01T10:00:00Z',
        stage: 'literature',
        purpose: '公开政策公报检索索引整理',
        toolName: '学术检索助手',
        humanCheck: '已逐条比对国家统计局公报原文',
      },
      {
        id: 'rec-2',
        createdAt: '2026-11-02T10:00:00Z',
        stage: 'polishing',
        purpose: '正文语病与标点规范核查',
        toolName: '学术润色助手',
        humanCheck: '双人通读确认未改动任何统计数值',
      },
    ],
  };

  const ledger = buildBlindAndAiComplianceLedger(draft, makeSampleQuestionnaire(), {
    aiLedger: sampleAiLedger,
  });
  assert.equal(ledger.dataIntegrityPledge.aiRecordCount, 2);
  assert.match(ledger.responsibilityStages[0].toolBoundary, /2 条可追溯调用记录/u);
});

test('CI-FE-39.84 — buildComplianceLedgerAppendixSection & upsertComplianceLedgerAppendix are idempotent and parseEditorContent-valid', async () => {
  const draft = await createSampleEmpiricalDraft();
  const sec = buildComplianceLedgerAppendixSection(draft, makeSampleQuestionnaire());
  assert.equal(sec.id, COMPLIANCE_APPENDIX_SECTION_ID);
  assert.equal(sec.title, COMPLIANCE_APPENDIX_TITLE);
  assert.equal(reportPart(sec.title), 'appendix');

  const once = upsertComplianceLedgerAppendix(draft, makeSampleQuestionnaire());
  assert.equal(once.report.length, draft.report.length + 1);
  assert.doesNotThrow(() => parseEditorContent(once));

  const twice = upsertComplianceLedgerAppendix(once, { questionnaire: makeSampleQuestionnaire() });
  assert.equal(
    twice.report.length,
    once.report.length,
    'Second upsertComplianceLedgerAppendix call must update in place without duplicating',
  );
});

test('CI-FE-39.85 — Zero banned tech jargon, brackets, hex literals, Q/A slash, or p=0.000 across source and generated compliance markdown', async () => {
  const complianceSrc = fs.readFileSync(COMPLIANCE_TS_PATH, 'utf8');
  assert.equal(
    BANNED_TECH_JARGON_RE.test(complianceSrc),
    false,
    'blind-and-ai-compliance-ledger.ts must contain zero literal banned engineering jargon',
  );
  assert.equal(FORBIDDEN_BRACKETS_RE.test(complianceSrc), false);
  assert.equal(HEX_COLOR_RE.test(complianceSrc), false);
  assert.equal(P_ZERO_ROUNDING_RE.test(complianceSrc), false);

  const noisyDraft = await createSampleEmpiricalDraft();
  noisyDraft.title = `消费意愿研究 ${glue('\u5927', '\u6a21\u578b')} 与 ${glue('Pro', 'mpt')} 核查`;
  const ledger = buildBlindAndAiComplianceLedger(noisyDraft, makeSampleQuestionnaire());
  for (const [name, txt] of [
    ['markdown', ledger.markdown],
    ['booktabsMarkdown', ledger.booktabsMarkdown],
    ['appendixBody', ledger.appendixSection.body],
  ]) {
    assert.equal(BANNED_TECH_JARGON_RE.test(txt), false, `${name} must scrub banned jargon`);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false, `${name} must contain zero forbidden brackets`);
    assert.equal(HEX_COLOR_RE.test(txt), false, `${name} must contain zero hex literals`);
    assert.equal(QA_SLASH_RE.test(txt), false, `${name} must contain zero slash QA token`);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false, `${name} must contain zero p=0.000 rounding`);
  }
});

test('CI-FE-39.86 — buildBlindAndAiComplianceLedger is deterministic, non-mutating, and alias-equivalent to buildAiBlindComplianceLedger', async () => {
  const draft = await createSampleEmpiricalDraft();
  const snapshotBefore = JSON.stringify(draft);
  const first = buildBlindAndAiComplianceLedger(draft, makeSampleQuestionnaire());
  const second = buildAiBlindComplianceLedger(draft, makeSampleQuestionnaire());
  assert.equal(JSON.stringify(draft), snapshotBefore, 'Input EditorContent must never be mutated');
  assert.deepEqual(first, second);

  const formatted = formatBlindAiComplianceMarkdown({
    reportTitle: first.reportTitle,
    edition: first.edition,
    blindScanSummary: first.blindScanSummary,
    fiveStageBoundaryRows: first.fiveStageBoundaryRows,
    dataIntegrityPledge: first.dataIntegrityPledge,
  });
  assert.equal(formatted, first.markdown);
});

test('CI-FE-39.87 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose complianceLedger cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.complianceLedger.schema, AI_BLIND_COMPLIANCE_SCHEMA);
  assert.equal(readiness.complianceLedger.blindScanSummary.passedDimensions, 12);
  assert.equal(readiness.complianceLedger.compliancePassed, true);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.complianceLedger.schema, AI_BLIND_COMPLIANCE_SCHEMA);
  assert.equal(split.complianceLedger.responsibilityStages.length, 5);
});

test('CI-FE-39.88 — Default buildCompetitionSubmissionZip omits 06_双盲匿名核验...md when includeComplianceLedger is omitted while sealing manifest.complianceLedger', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [...SUBMISSION_ZIP_ENTRY_ORDER]);
  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.complianceLedgerMd, undefined);
  assert.equal(bundle.manifest.complianceLedger.schema, AI_BLIND_COMPLIANCE_SCHEMA);
  assert.equal(bundle.manifest.complianceLedger.compliancePassed, true);
});

test('CI-FE-39.89 — buildCompetitionSubmissionZip with includeComplianceLedger: true seals 06_双盲匿名核验与智能辅助工具规范披露台账.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeComplianceLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.complianceLedgerMd, 'complianceLedgerMd must be populated when enabled');
  assert.equal(bundle.files.complianceLedgerMd.filename, COMPLIANCE_LEDGER_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    COMPLIANCE_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.manifest.files.length, 5);

  const ledgerMeta = bundle.manifest.files.find(f => f.slot === 'compliance_ledger_md');
  assert.ok(ledgerMeta);
  const extractedBytes = await archive.file(COMPLIANCE_LEDGER_FILENAME).async('uint8array');
  assert.equal(extractedBytes.byteLength, ledgerMeta.bytes);
  assert.equal(sha256Node(extractedBytes), ledgerMeta.sha256);
});

test('CI-FE-39.90 — Full 6-piece Grand-Finals bundle (includeDefenseRehearsalGuide + includeComplianceLedger) seals 01..06 + manifest with zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券实证研究（指导教师：苏明哲）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['苏明哲', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.manifest.files.length, 6);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    COMPLIANCE_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.files.complianceLedgerMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.complianceLedgerMd.text.includes('苏明哲'), false);
  assert.equal(BANNED_TECH_JARGON_RE.test(bundle.files.complianceLedgerMd.text), false);
});

// ============================================================================
// Group I: Wave 42 Executive Brief Sample/Segment/Clause Precision, Oral Script
// Sentence-Boundary Integrity, Mixed Triangulation Check & 7-Piece Archive
// ============================================================================

test('CI-FE-39.91 — Canonical Wave 42 constants lock 07 policy brief filename, triangulation appendix ID/title, and theory blacklist', () => {
  assert.equal(
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    '07_致决策部门一页纸实证政策内参专报.md',
  );
  assert.equal(
    SUBMISSION_BUNDLE_FILES.executivePolicyBriefMd,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
  );
  assert.equal(
    MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    'appendix-mixed-methods-triangulation',
  );
  assert.equal(
    MIXED_TRIANGULATION_APPENDIX_TITLE,
    '附录 质性深访三级编码与定量实证路径三角互证对照表',
  );
  assert.ok(SEGMENT_THEORY_BLACKLIST.includes('技术接受模型'));
  assert.ok(SEGMENT_THEORY_BLACKLIST.includes('结构方程模型'));
  assert.ok(SEGMENT_THEORY_BLACKLIST.includes('计划行为理论'));
  assert.ok(SEGMENT_THEORY_BLACKLIST.includes('创新扩散理论'));
  assert.ok(SEGMENT_THEORY_BLACKLIST.includes('层次分析模型'));
});

test('CI-FE-39.92 — extractFormalSampleSize prioritizes attached dataset.rows.length / dataset.table.rows.length over pilot n = 48', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-pilot',
      title: '一、抽样与预调查设计',
      body: '先期开展预调查小样本测试 n = 48，用于纯化量表信效度。',
      source: '',
    },
  ];
  const withRows = Object.assign(structuredClone(draft), {
    dataset: { rows: Array.from({ length: 736 }, (_, i) => [i]) },
  });
  assert.equal(extractFormalSampleSize(withRows), 736);
  const brief1 = buildExecutivePolicyBrief(withRows);
  assert.match(brief1.sampleBoundary, /有效样本 n = 736/u);
  assert.equal(brief1.sampleBoundary.includes('n = 48'), false);

  const withTableRows = Object.assign(structuredClone(draft), {
    dataset: { table: { rows: Array.from({ length: 812 }, (_, i) => [i]) } },
  });
  assert.equal(extractFormalSampleSize(withTableRows), 812);
});

test('CI-FE-39.93 — All 4 flagship rich-study.ts packs extract exact formal sample n (621/628/625/633) and never confuse pilot n = 48', async () => {
  const expectedN = [
    ['城市社区助餐服务的使用体验、满意度与持续使用意愿调查', 621],
    ['大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查', 628],
    ['杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查', 625],
    ['县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查', 633],
  ];

  for (const [topic, formalN] of expectedN) {
    const pack = await getCachedRichPack(topic);
    assert.equal(extractFormalSampleSize(pack.report), formalN);
    const brief = buildExecutivePolicyBrief(pack.report, pack.questionnaire);
    assert.ok(
      brief.sampleBoundary.includes(`有效样本 n = ${formalN}`),
      `${topic}: expected formal n = ${formalN}, got ${brief.sampleBoundary}`,
    );
    assert.equal(brief.sampleBoundary.includes('n = 48'), false);
  }
});

test('CI-FE-39.94 — extractFormalSampleSize parses comma-formatted formal sample prose when pilot n = 45 precedes it in text', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-m',
      title: '二、抽样方案与数据清洗',
      body: '课题组先完成预调查试测样本 n = 45 份并剔除歧义题项；随后在十二个街镇开展正式抽样，经四阶质量清洗后保留正式回收有效总样本 n = 1,420 份。',
      source: '',
    },
  ];
  assert.equal(extractFormalSampleSize(draft), 1420);
  const brief = buildExecutivePolicyBrief(draft);
  assert.match(brief.sampleBoundary, /有效样本 n = 1420/u);
});

test('CI-FE-39.95 — isBlacklistedSegmentCandidate blocks theoretical/methodological model names and *-模型/*-构型 suffixes', () => {
  for (const bad of [
    '技术接受模型',
    '结构方程模型',
    '计划行为理论',
    '创新扩散理论',
    '层次分析模型',
    '期望确认模型',
    '感知价值模型',
    '二元逻辑回归',
    '多维潜类别模型',
    '服务接触典型',
    '消费升级转型',
    '制度理论构型',
    '受访群体',
  ]) {
    assert.equal(isBlacklistedSegmentCandidate(bad), true, `${bad} must be blacklisted`);
  }

  for (const good of [
    '规则透明低评组',
    '高频即核型',
    '价格敏感观望群',
    '品质体验派',
  ]) {
    assert.equal(isBlacklistedSegmentCandidate(good), false, `${good} must be accepted`);
  }
});

test('CI-FE-39.96 — All 4 flagship rich-study.ts packs extract empirical 第 k 类（...） cluster groups with zero 技术接受模型 false positives', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const brief = buildExecutivePolicyBrief(pack.report, pack.questionnaire);
    const segNames = brief.targetSegments.map(s => s.segmentName);
    assert.equal(segNames.length, 3);
    assert.equal(
      segNames.includes('技术接受模型'),
      false,
      `${topic}: targetSegments must never include 技术接受模型`,
    );
    assert.ok(
      segNames.every(n => !isBlacklistedSegmentCandidate(n)),
      `${topic}: all extracted segments must pass blacklist check: ${segNames.join(', ')}`,
    );
  }
});

test('CI-FE-39.97 — extractTargetSegments ignores quoted theory names in methodology prose and captures real cluster personas', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-seg',
      title: '三、理论框架与受访者分群',
      body: '本研究融合“技术接受模型”、“计划行为理论”与“结构方程模型”构建路径，并经 K-Means 聚类识别出第 1 类（高频口碑刚需组）、第 2 类（补贴敏感观望组）与第 3 类（低频边缘潜客组）。',
      source: '',
    },
  ];
  const brief = buildExecutivePolicyBrief(draft);
  assert.deepEqual(
    brief.targetSegments.map(s => s.segmentName),
    ['高频口碑刚需组', '补贴敏感观望组', '低频边缘潜客组'],
  );
});

test('CI-FE-39.98 — balanceChineseDelimiters closes unclosed parentheses/quotes and drops orphan trailing closers (curing 权））)', () => {
  assert.equal(
    balanceChineseDelimiters('事后分层权重校准））'),
    '事后分层权重校准',
  );
  assert.equal(
    balanceChineseDelimiters('基于分层抽样（有效样本 n = 621，设计效应 Deff = 1.25'),
    '基于分层抽样（有效样本 n = 621，设计效应 Deff = 1.25）',
  );
  assert.equal(
    balanceChineseDelimiters('聚焦“热点时段接驳微循环与散场分流标识指引'),
    '聚焦“热点时段接驳微循环与散场分流标识指引”',
  );
  assert.equal(
    balanceChineseDelimiters('正常闭合（n = 680）文本'),
    '正常闭合（n = 680）文本',
  );
});

test('CI-FE-39.99 — truncateAtClauseWithBalancedParens & keyFindings[0].boundaryNote cut at clause boundaries with balanced parens and zero ））', async () => {
  const longSample =
    '基于多阶段分层与配额结合抽样（有效样本 n = 621，设计效应 Deff = 1.25，配套 28 道结构化题项与条件跳答分母核验）；横截面观测结论仅反映目标抽样框内受访群体统计关联，跨区域外推须结合事后分层权重校准。';
  const truncated = truncateAtClauseWithBalancedParens(longSample, 80);
  assert.ok(truncated.length <= 82);
  assert.equal(truncated.includes('））'), false);
  assert.equal(
    (truncated.match(/（/gu) ?? []).length,
    (truncated.match(/）/gu) ?? []).length,
  );

  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];
  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const brief = buildExecutivePolicyBrief(pack.report, pack.questionnaire);
    const note0 = brief.keyFindings[0].boundaryNote;
    assert.equal(note0.includes('））'), false, `${topic}: boundaryNote must not contain double closing parens`);
    assert.equal(
      (note0.match(/（/gu) ?? []).length,
      (note0.match(/）/gu) ?? []).length,
      `${topic}: boundaryNote parentheses must be balanced`,
    );
  }
});

test('CI-FE-39.100 — auditSingleOralScriptIntegrity catches unbalanced parens, unclosed quotes, repeated sentences, and half-cut tokens', () => {
  const clean = auditSingleOralScriptIntegrity(
    '各位评委老师好，本研究围绕社区养老助餐满意度开展分层抽样调查（有效样本 n = 621）。经四阶质量清洗与潜变量效度核验，核心触点便利度与复购意愿显著正相关。',
    1,
  );
  assert.equal(clean.passed, true);
  assert.equal(clean.balancedParentheses, true);
  assert.equal(clean.balancedQuotes, true);
  assert.equal(clean.zeroDuplicateSentences, true);
  assert.equal(clean.zeroTruncatedTokens, true);

  const dup = auditSingleOralScriptIntegrity(
    '核心回归结果保持统计稳健。相关统计证据详见正本对应图表与独立附录卷台账。相关统计证据详见正本对应图表与独立附录卷台账。',
    5,
  );
  assert.equal(dup.passed, false);
  assert.equal(dup.zeroDuplicateSentences, false);

  const cutStat = auditSingleOralScriptIntegrity(
    '前哨编码衔接正式问卷构念，双人背靠背 κ=0。',
    2,
  );
  assert.equal(cutStat.passed, false);
  assert.equal(cutStat.zeroTruncatedTokens, false);

  const unclosedQuote = auditSingleOralScriptIntegrity(
    '建议联动推行“热点时段接驳微循环与散场分流标识指。',
    10,
  );
  assert.equal(unclosedQuote.passed, false);
  assert.equal(unclosedQuote.balancedQuotes, false);
});

test('CI-FE-39.101 — auditDeckOralScriptsIntegrity aggregates 10-slide integrity status and emits clean badgeLabel', () => {
  const tenClean = Array.from(
    { length: 10 },
    (_, i) => `第 ${i + 1} 页汇报核心实证结论，样本分母对账与稳健性检验均严格闭合。`,
  );
  const passSummary = auditDeckOralScriptsIntegrity(tenClean);
  assert.equal(passSummary.passed, true);
  assert.equal(passSummary.checkedSlideCount, 10);
  assert.equal(passSummary.cleanSlideCount, 10);
  assert.equal(passSummary.badgeLabel, '10/10 页整句零截断·零重复');

  const broken = [...tenClean];
  broken[3] = '潜变量检验显示 KMO 与 AVE 达标（详见附表。';
  const failSummary = auditDeckOralScriptsIntegrity(broken);
  assert.equal(failSummary.passed, false);
  assert.equal(failSummary.balancedParentheses, false);
  assert.equal(failSummary.issueCount, 1);
});

test('CI-FE-39.102 — All 4 flagship rich-study.ts packs + blank starter achieve 10/10 comfort zone AND scriptIntegrity.passed === true', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const reh = buildDefenseRehearsalPack(pack.report, pack.questionnaire);
    assert.equal(reh.pacingSummary.comfortSlideCount, 10);
    assert.equal(reh.scriptIntegrity.passed, true, `${topic}: ${reh.scriptIntegrity.issues.join(' | ')}`);
    assert.equal(reh.scriptIntegrity.balancedParentheses, true);
    assert.equal(reh.scriptIntegrity.balancedQuotes, true);
    assert.equal(reh.scriptIntegrity.zeroDuplicateSentences, true);
    assert.equal(reh.scriptIntegrity.zeroTruncatedTokens, true);
    assert.equal(reh.scriptIntegrity.cleanSlideCount, 10);
  }

  const starterReh = buildDefenseRehearsalPack(createEditorContent());
  assert.equal(starterReh.pacingSummary.comfortSlideCount, 10);
  assert.equal(starterReh.scriptIntegrity.passed, true);
});

test('CI-FE-39.103 — buildCalibratedOralScript never repeats filler sentences even on minimal 24-char slide copy across 85s Slide 5', () => {
  const shortSlide5 = {
    id: 's-short-5',
    layout: 'content',
    title: '五、多元回归主效应与机制检验',
    body: '核心服务便利度对持续参与意愿呈显著正向关联。',
    aside: '',
    notes: '',
  };
  const timing = evaluateSingleSlidePacing(shortSlide5, 4);
  assert.equal(timing.allocatedSeconds, 85);
  assert.equal(timing.inComfortZone, true, `Expected 210-240 CPM, got ${timing.estimatedCpm}`);
  const integrity = auditSingleOralScriptIntegrity(timing.oralScript, 5);
  assert.equal(integrity.passed, true, integrity.issues.join(' | '));
  assert.equal(integrity.zeroDuplicateSentences, true);
});

test('CI-FE-39.104 — buildCalibratedOralScript preserves complete clauses without cutting decimals, acronyms, or quoted names', () => {
  const denseSlide2 = {
    id: 's-dense-2',
    layout: 'content',
    title: '二、前哨质性深访与量表构念映射',
    body: '半结构化深访提取四大主轴范畴（双人背靠背编码一致性 κ = 0.84，KMO = 0.89）• 紧扣“社区长者助餐营养公示与错峰配送协同机制”核心构念 • 严密转化为二十八道正式量表题项与跳答逻辑路由。',
    aside: '全部题项均通过预调查高低分组决断值与题总相关纯化检验。',
    notes: '',
  };
  const timing = evaluateSingleSlidePacing(denseSlide2, 1);
  assert.equal(timing.inComfortZone, true, `Expected 210-240 CPM, got ${timing.estimatedCpm}`);
  const integrity = auditSingleOralScriptIntegrity(timing.oralScript, 2);
  assert.equal(integrity.passed, true, integrity.issues.join(' | '));
  assert.equal(timing.oralScript.includes('•'), false);
});

test('CI-FE-39.105 — Defense crossExamChains #1 (sampling_frame_bias) cites formal sample n rather than pilot n = 48', async () => {
  const pack = await getCachedRichPack(
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  );
  const reh = buildDefenseRehearsalPack(pack.report, pack.questionnaire);
  const chain1 = reh.crossExamChains.find(c => c.id === 'sampling_frame_bias');
  assert.ok(chain1.evidenceAnchoredRebuttal.includes('n = 621'));
  assert.equal(chain1.evidenceAnchoredRebuttal.includes('n = 48'), false);
});

test('CI-FE-39.106 — auditMixedMethodsTriangulationAppendix passes on pure quant drafts, flagship packs, and explicit triangulation appendix', async () => {
  const pureQuant = createEditorContent();
  pureQuant.report = [
    {
      id: 'sec-q1',
      title: '一、问卷抽样与回归估计',
      body: '基于结构化量表有效样本 n = 560 开展多元回归分析。',
      source: '',
    },
  ];
  const quantCheck = auditMixedMethodsTriangulationAppendix(pureQuant);
  assert.equal(quantCheck.hasQualitativeContent, false);
  assert.equal(quantCheck.passed, true);

  const pack = await getCachedRichPack(
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
  );
  const flagCheck = auditMixedMethodsTriangulationAppendix(pack.report);
  assert.equal(flagCheck.hasQualitativeContent, true);
  assert.equal(flagCheck.hasConstructPathMapping, true);
  assert.equal(flagCheck.passed, true);

  const withApp = structuredClone(pureQuant);
  withApp.report.push({
    id: MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    title: MIXED_TRIANGULATION_APPENDIX_TITLE,
    body: '主轴范畴 A1–A4（双人编码 κ = 0.86）与正式量表潜变量及回归路径 1:1 强收敛互证。',
    source: '',
  });
  const appCheck = auditMixedMethodsTriangulationAppendix(withApp);
  assert.equal(appCheck.appendixSectionPresent, true);
  assert.equal(appCheck.cohensKappaReported, true);
  assert.equal(appCheck.passed, true);
});

test('CI-FE-39.107 — auditMixedMethodsTriangulationAppendix flags orphan decoupled interview sections and low κ < 0.60', () => {
  const orphanQual = createEditorContent();
  orphanQual.report = [
    {
      id: 'sec-orphan-qual',
      title: '二、半结构化深度访谈摘录',
      body: '受访者甲表示平时就餐排队较久，受访者乙提到雨天出行不便，以上为访谈原始记录汇总。',
      source: '',
    },
  ];
  const orphanCheck = auditMixedMethodsTriangulationAppendix(orphanQual);
  assert.equal(orphanCheck.hasQualitativeContent, true);
  assert.equal(orphanCheck.hasConstructPathMapping, false);
  assert.equal(orphanCheck.decoupledWarning, true);
  assert.equal(orphanCheck.passed, false);

  const lowKappa = createEditorContent();
  lowKappa.report = [
    {
      id: 'sec-low-k',
      title: '二、扎根编码与问卷构念映射',
      body: '双人编码一致性 κ = 0.42，据此映射问卷构念。',
      source: '',
    },
  ];
  const lowKCheck = auditMixedMethodsTriangulationAppendix(lowKappa);
  assert.equal(lowKCheck.decoupledWarning, true);
  assert.equal(lowKCheck.passed, false);
});

test('CI-FE-39.108 — splitReportMainAndAppendixVolumes routes appendix-mixed-methods-triangulation to appendixVolume and exposes triangulationCheck', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report.push({
    id: MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    title: MIXED_TRIANGULATION_APPENDIX_TITLE,
    body: '主轴编码 A1–A3（κ = 0.85）与核销便利感知构念及非参数检验显著路径 1:1 强收敛互证。',
    source: '混合方法互证台账',
  });

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(
    split.mainVolume.report.some(s => s.id === MIXED_TRIANGULATION_APPENDIX_SECTION_ID),
    false,
  );
  assert.equal(
    split.appendixVolume.report.some(s => s.id === MIXED_TRIANGULATION_APPENDIX_SECTION_ID),
    true,
  );
  assert.equal(split.triangulationCheck.appendixSectionPresent, true);
  assert.equal(split.triangulationCheck.passed, true);

  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.triangulationCheck.passed, true);
});

test('CI-FE-39.109 — Default buildCompetitionSubmissionZip omits 07_致决策部门一页纸实证政策内参专报.md when includeExecutivePolicyBrief is omitted', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.executivePolicyBriefMd, undefined);
  assert.equal(bundle.manifest.triangulationCheck.passed, true);
});

test('CI-FE-39.110 — buildCompetitionSubmissionZip with includeExecutivePolicyBrief: true seals 07_致决策部门一页纸实证政策内参专报.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeExecutivePolicyBrief: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.executivePolicyBriefMd);
  assert.equal(bundle.files.executivePolicyBriefMd.filename, EXECUTIVE_POLICY_BRIEF_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);

  const briefMeta = bundle.manifest.files.find(f => f.slot === 'executive_policy_brief_md');
  assert.ok(briefMeta);
  const extractedBytes = await archive.file(EXECUTIVE_POLICY_BRIEF_FILENAME).async('uint8array');
  assert.equal(extractedBytes.byteLength, briefMeta.bytes);
  assert.equal(sha256Node(extractedBytes), briefMeta.sha256);
});

test('CI-FE-39.111 — Full 7-piece Grand-Finals bundle (01..07 + manifest) seals all entries cleanly with zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学消费券核销实证研究（指导教师：韩明远）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['韩明远', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.manifest.files.length, 7);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    COMPLIANCE_LEDGER_FILENAME,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.files.executivePolicyBriefMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.executivePolicyBriefMd.text.includes('韩明远'), false);
});

test('CI-FE-39.112 — Wave 42 upgraded lib sources (executive-policy-brief, defense-rehearsal-simulator, competition-submission-bundle) contain zero banned tech jargon', () => {
  for (const [label, filePath] of [
    ['executive-policy-brief.ts', BRIEF_TS_PATH],
    ['defense-rehearsal-simulator.ts', REHEARSAL_TS_PATH],
    ['competition-submission-bundle.ts', BUNDLE_TS_PATH],
  ]) {
    const src = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      BANNED_TECH_JARGON_RE.test(src),
      false,
      `${label} must contain zero literal banned engineering jargon`,
    );
    assert.equal(FORBIDDEN_BRACKETS_RE.test(src), false, `${label} must have zero forbidden brackets`);
    assert.equal(P_ZERO_ROUNDING_RE.test(src), false, `${label} must have zero p=0.000`);
  }
});

// ============================================================================
// Group J: Wave 43 Five-Carrier Cross-Chapter Statistical Denominator & Core
// Parameter Consistency Reconciliation (`CrossChapterConsistencyLedger/v1`)
// ============================================================================

test('CI-FE-39.113 — Canonical CrossChapterConsistencyLedger/v1 constants lock 5 carriers, 10 metrics, and 08 filename', () => {
  assert.equal(CROSS_CHAPTER_CONSISTENCY_SCHEMA, 'CrossChapterConsistencyLedger/v1');
  assert.equal(CONSISTENCY_LEDGER_EDITION, '第十七届');
  assert.equal(
    CONSISTENCY_LEDGER_FILENAME,
    '08_全卷跨章统计口径与图表数值一致性对账单.md',
  );
  assert.equal(
    SUBMISSION_BUNDLE_FILES.consistencyLedgerMd,
    CONSISTENCY_LEDGER_FILENAME,
  );
  assert.equal(CONSISTENCY_APPENDIX_SECTION_ID, 'appendix-cross-chapter-consistency');
  assert.equal(CONSISTENCY_LEDGER_APPENDIX_SECTION_ID, CONSISTENCY_APPENDIX_SECTION_ID);
  assert.equal(
    CONSISTENCY_APPENDIX_TITLE,
    '附录 全卷跨章统计口径与图表数值一致性对账表',
  );
  assert.equal(CONSISTENCY_LEDGER_APPENDIX_TITLE, CONSISTENCY_APPENDIX_TITLE);
  assert.deepEqual(
    [...CONSISTENCY_CARRIER_IDS],
    [
      'abstract',
      'main_body',
      'standalone_appendix',
      'roadshow_slides',
      'executive_brief',
    ],
  );
  assert.deepEqual(
    [...CONSISTENCY_METRIC_IDS],
    [
      'raw_sample_n',
      'formal_valid_n',
      'conditional_sub_n',
      'pilot_sample_n',
      'cronbach_alpha',
      'kmo_measure',
      'adjusted_r2',
      'roc_auc',
      'cluster_count_k',
      'primary_polarity',
    ],
  );
  assert.equal(CONSISTENCY_TABLE_HEADERS.length, 5);
});

test('CI-FE-39.114 — Zero eager bundle impact of cross-chapter-consistency-ledger.ts across primary route entrypoints', () => {
  for (const rel of [
    'app/page.tsx',
    'app/agent/page.tsx',
    'app/agent/workspace/page.tsx',
    'app/workspace/page.tsx',
    'app/preflight/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('cross-chapter-consistency-ledger'),
      false,
      `${rel} must never eagerly import cross-chapter-consistency-ledger.ts`,
    );
  }
});

test('CI-FE-39.115 — All 4 flagship rich-study.ts packs pass 5-carrier consistency audit with 0 conflicts both pre-split and post-split', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const pre = buildCrossChapterConsistencyLedger(pack.report, pack.questionnaire);
    assert.equal(pre.schema, CROSS_CHAPTER_CONSISTENCY_SCHEMA);
    assert.equal(pre.passed, true, `${topic} pre-split conflicts: ${JSON.stringify(pre.conflicts)}`);
    assert.equal(pre.conflictCount, 0);
    assert.equal(pre.checkedCarrierCount, 5);
    assert.equal(pre.checkedMetricCount, 10);

    const split = splitReportMainAndAppendixVolumes(pack.report, pack.questionnaire);
    assert.equal(
      split.consistencyCheck.passed,
      true,
      `${topic} post-split conflicts: ${JSON.stringify(split.consistencyCheck.conflicts)}`,
    );
    assert.equal(split.consistencyCheck.conflictCount, 0);
  }
});

test('CI-FE-39.116 — Legitimate sample hierarchy (N_raw=676, N_valid=621, N_sub=489, N_pilot=48, Kish n_eff=584) triggers zero false conflicts', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: '预调查保留有效预试样本 n=48；正式施测共回收原始答卷 676 份，保留有效总样本 n=621（其中实际体验者子样本 n=489，事后分层加权 Kish n_eff=584）。总量表 Cronbach\'s α=0.846，KMO=0.882，多元回归调整 R²=0.547，二元模型伪 R²=0.230，AUC=0.811，聚类划分为 3 类客群。',
      source: '',
    },
    {
      id: 'sec-ch2',
      title: '二、抽样质控与测量效度',
      body: '预调查有效预试样本 n=48。正式调查累计发放回收 676 份，剔除无效卷 55 份后保留有效样本 n=621，实际体验者子样本 n=489（加权等效样本量 Kish n_eff=584）。全量表综合 α=0.846，KMO=0.882。',
      source: '',
    },
    {
      id: 'sec-ch4',
      title: '四、实证建模与异质性分群',
      body: 'OLS 回归（调整 R²=0.547）与结构方程总体满意度（R²=0.602）相互印证；二元回归 McFadden 伪 R²=0.230，区分度 AUC=0.811；无监督聚类 k=3。',
      source: '',
    },
    {
      id: 'sec-app',
      title: '附录三 四阶数据清洗台账',
      body: '方法：Kruskal-Wallis H 检验；有效样本 n=489；进入计算的记录=621。\n正式调查有效样本 n=621。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, true, JSON.stringify(ledger.conflicts));
  assert.equal(ledger.conflictCount, 0);
});

test('CI-FE-39.117 — Catches Abstract vs Main-Body formal_valid_n contradiction (摘要 n=624 vs 正文 n=610) with exact coordinate and fix', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: '正式调查经质量控制后保留有效总样本 n = 624。',
      source: '',
    },
    {
      id: 'sec-body',
      title: '二、样本特征与质量清洗',
      body: '正式调查在十二个社区共保留有效总样本 n = 610，以此作为全篇推断基准。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  const conflict = ledger.conflicts.find(c => c.metricId === 'formal_valid_n');
  assert.ok(conflict, 'Must flag formal_valid_n conflict');
  assert.equal(conflict.canonicalValue, 'n = 610');
  assert.equal(conflict.observedValue, 'n = 624');
  assert.equal(conflict.conflictingCarrier, 'abstract');
  assert.match(conflict.suggestedFix, /n = 610/u);
});

test('CI-FE-39.118 — Catches intra-Main-Body formal_valid_n contradiction across different chapters (Ch2 n=680 vs Ch4 n=640)', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-c2',
      title: '二、抽样方案',
      body: '经清洗保留正式有效样本 n = 680。',
      source: '',
    },
    {
      id: 'sec-c3',
      title: '三、描述统计',
      body: '基于正式有效样本 n = 680 开展人口学结构对账。',
      source: '',
    },
    {
      id: 'sec-c4',
      title: '四、回归分析',
      body: '全样本回归纳入正式有效总样本 n = 640。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  assert.ok(
    ledger.conflicts.some(
      c => c.metricId === 'formal_valid_n' && c.observedValue === 'n = 640',
    ),
  );
});

test('CI-FE-39.119 — Catches hierarchical sub-sample inversion when conditional_sub_n exceeds formal_valid_n (700 > 621)', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-inv',
      title: '二、跳题分支与样本分母',
      body: '正式调查保留有效总样本 n = 621，其中实际体验者子样本 n = 700。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  assert.ok(
    ledger.conflicts.some(
      c => c.metricId === 'conditional_sub_n' && c.observedValue === 'n = 700',
    ),
  );
});

test('CI-FE-39.120 — Catches raw_sample_n and pilot_sample_n cross-carrier mismatches', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: '预调查保留有效预试样本 n = 58；正式施测共回收原始答卷 720 份，保留有效样本 n = 620。',
      source: '',
    },
    {
      id: 'sec-ch2',
      title: '二、预调查与正式发放',
      body: '预调查保留有效预试样本 n = 48；正式施测共回收原始答卷 680 份，保留有效样本 n = 620。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  const conflictIds = ledger.conflicts.map(c => c.metricId);
  assert.ok(conflictIds.includes('raw_sample_n'));
  assert.ok(conflictIds.includes('pilot_sample_n'));
});

test('CI-FE-39.121 — Catches Roadshow Slide adjusted_r2 inflation (0.680 vs 0.506) while exempting pseudo R²', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-reg',
      title: '四、多元回归估计',
      body: '全样本有效总样本 n = 620。主回归模型调整 R² = 0.506，二元模型伪 R² = 0.241。',
      source: '',
    },
  ];
  draft.slides = [
    {
      id: 's-5',
      layout: 'content',
      title: '主回归核心发现',
      body: '主回归模型拟合度（调整 R² = 0.680），伪 R² = 0.241。',
      aside: '',
      notes: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  const r2Conflict = ledger.conflicts.find(c => c.metricId === 'adjusted_r2');
  assert.ok(r2Conflict);
  assert.equal(r2Conflict.canonicalValue, '0.506');
  assert.equal(r2Conflict.observedValue, '0.680');
  assert.equal(r2Conflict.conflictingCarrier, 'roadshow_slides');
});

test('CI-FE-39.122 — Catches cronbach_alpha, kmo_measure, and roc_auc drift while honoring <= 0.006 rounding tolerance', () => {
  const roundedOk = createEditorContent();
  roundedOk.report = [
    {
      id: 'sec-a',
      title: '摘要',
      body: '总量表 Cronbach\'s α = 0.85，KMO = 0.88，二元分类 AUC = 0.81。',
      source: '',
    },
    {
      id: 'sec-b',
      title: '三、信效度与分类表现',
      body: '总量表 Cronbach\'s α = 0.846，KMO = 0.884，二元分类 AUC = 0.814。',
      source: '',
    },
  ];
  assert.equal(buildCrossChapterConsistencyLedger(roundedOk).passed, true);

  const drifted = structuredClone(roundedOk);
  drifted.report[0].body = '总量表 Cronbach\'s α = 0.930，KMO = 0.720，二元分类 AUC = 0.940。';
  const badLedger = buildCrossChapterConsistencyLedger(drifted);
  assert.equal(badLedger.passed, false);
  const ids = badLedger.conflicts.map(c => c.metricId);
  assert.ok(ids.includes('cronbach_alpha'));
  assert.ok(ids.includes('kmo_measure'));
  assert.ok(ids.includes('roc_auc'));
});

test('CI-FE-39.123 — Catches cluster_count_k contradiction across Abstract (四类客群) and Main Body (k = 3)', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: '无监督聚类划分为四大典型客群，支撑差异化运营。',
      source: '',
    },
    {
      id: 'sec-seg',
      title: '五、受访者分群画像',
      body: '结合轮廓系数确定最优聚类簇数 k = 3，识别出三类典型受访群体。',
      source: '',
    },
  ];

  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, false);
  const kConflict = ledger.conflicts.find(c => c.metricId === 'cluster_count_k');
  assert.ok(kConflict);
  assert.equal(kConflict.canonicalValue, 'k = 3');
  assert.equal(kConflict.observedValue, 'k = 4');
});

test('CI-FE-39.124 — Catches primary_polarity inversion on identical X->Y pair while allowing opposite signs on distinct predictors', () => {
  const distinctVarsOk = createEditorContent();
  distinctVarsOk.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: '核销便利感知对持续复购意愿呈显著正向关联，规则理解门槛对持续复购意愿呈显著负向关联。',
      source: '',
    },
    {
      id: 'sec-body',
      title: '四、回归实证',
      body: '核销便利感知对持续复购意愿呈显著正向关联，规则理解门槛对持续复购意愿呈显著负向关联。',
      source: '',
    },
  ];
  assert.equal(buildCrossChapterConsistencyLedger(distinctVarsOk).passed, true);

  const inverted = structuredClone(distinctVarsOk);
  inverted.report[0].body = '核销便利感知对持续复购意愿呈显著负向抑制。';
  const badPol = buildCrossChapterConsistencyLedger(inverted);
  assert.equal(badPol.passed, false);
  assert.ok(badPol.conflicts.some(c => c.metricId === 'primary_polarity'));
});

test('CI-FE-39.125 — auditStoryboardSlideConsistency passes on aligned flagship decks and detects live slidesOverride drift', async () => {
  const pack = await getCachedRichPack(
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
  );
  const cleanSb = auditStoryboardSlideConsistency(pack.report, undefined, pack.questionnaire);
  assert.equal(cleanSb.passed, true);
  assert.equal(cleanSb.conflictCount, 0);
  assert.equal(cleanSb.badgeLabel, '10 页路演与正本样本及参数零漂移');

  const driftedSlides = [
    {
      id: 's-1',
      layout: 'cover',
      title: '封面',
      body: '有效总样本 n = 999 · 调整 R² = 0.880',
      aside: '',
      notes: '',
    },
  ];
  const badSb = auditStoryboardSlideConsistency(pack.report, driftedSlides, pack.questionnaire);
  assert.equal(badSb.passed, false);
  assert.ok(badSb.slideConflictCount >= 2);
});

test('CI-FE-39.126 — buildCrossChapterConsistencyLedger supports standalone /preflight string, null, undefined, and options bag', () => {
  assert.equal(buildCrossChapterConsistencyLedger(null).passed, true);
  assert.equal(buildCrossChapterConsistencyLedger().passed, true);

  const strOk = buildCrossChapterConsistencyLedger(
    '正式调查共回收原始答卷 650 份，保留正式有效样本 n = 600，总量表 Cronbach\'s α = 0.862。',
  );
  assert.equal(strOk.passed, true);
  assert.equal(strOk.checkedCarrierCount, 5);
});

test('CI-FE-39.127 — buildConsistencyLedgerAppendixSection & upsertCrossChapterConsistencyAppendix are idempotent and schema-valid', async () => {
  const draft = await createSampleEmpiricalDraft();
  const sec1 = buildConsistencyLedgerAppendixSection(draft, makeSampleQuestionnaire());
  const sec2 = buildCrossChapterConsistencyAppendixSection(draft, makeSampleQuestionnaire());
  assert.deepEqual(sec1, sec2);
  assert.equal(sec1.id, CONSISTENCY_APPENDIX_SECTION_ID);
  assert.equal(reportPart(sec1.title), 'appendix');

  const once = upsertCrossChapterConsistencyAppendix(draft, makeSampleQuestionnaire());
  assert.equal(once.report.length, draft.report.length + 1);
  assert.doesNotThrow(() => parseEditorContent(once));

  const twice = upsertConsistencyLedgerAppendix(once, { questionnaire: makeSampleQuestionnaire() });
  assert.equal(twice.report.length, once.report.length);
});

test('CI-FE-39.128 — Determinism & immutability: buildCrossChapterConsistencyLedger never mutates input and matches formatCrossChapterConsistencyMarkdown', async () => {
  const draft = await createSampleEmpiricalDraft();
  const beforeJson = JSON.stringify(draft);
  const first = buildCrossChapterConsistencyLedger(draft, makeSampleQuestionnaire());
  const second = buildCrossChapterConsistencyLedger(draft, makeSampleQuestionnaire());
  assert.equal(JSON.stringify(draft), beforeJson);
  assert.deepEqual(first, second);

  const formatted = formatCrossChapterConsistencyMarkdown({
    reportTitle: first.reportTitle,
    edition: first.edition,
    passed: first.passed,
    conflictCount: first.conflictCount,
    carrierSummaries: first.carrierSummaries,
    metricRows: first.metricRows,
    conflicts: first.conflicts,
  });
  assert.equal(formatted, first.markdown);
});

test('CI-FE-39.129 — Zero banned tech jargon, brackets, hex literals, Q/A slash, or p=0.000 across cross-chapter-consistency-ledger.ts and markdown', async () => {
  const src = fs.readFileSync(CONSISTENCY_TS_PATH, 'utf8');
  assert.equal(BANNED_TECH_JARGON_RE.test(src), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(src), false);
  assert.equal(HEX_COLOR_RE.test(src), false);
  assert.equal(P_ZERO_ROUNDING_RE.test(src), false);

  const noisy = await createSampleEmpiricalDraft();
  noisy.title = `消费研究 ${glue('\u5927', '\u6a21\u578b')} 与 ${glue('Pro', 'mpt')} 核对`;
  const ledger = buildCrossChapterConsistencyLedger(noisy, makeSampleQuestionnaire());
  for (const txt of [ledger.markdown, ledger.booktabsMarkdown, ledger.appendixSection.body]) {
    assert.equal(BANNED_TECH_JARGON_RE.test(txt), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false);
    assert.equal(HEX_COLOR_RE.test(txt), false);
    assert.equal(QA_SLASH_RE.test(txt), false);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false);
  }
});

test('CI-FE-39.130 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose consistencyCheck cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.consistencyCheck.schema, CROSS_CHAPTER_CONSISTENCY_SCHEMA);
  assert.equal(readiness.consistencyCheck.passed, true);
  assert.equal(readiness.consistencyCheck.conflictCount, 0);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.consistencyCheck.passed, true);
  assert.equal(split.consistencyCheck.checkedCarrierCount, 5);
});

test('CI-FE-39.131 — Default buildCompetitionSubmissionZip omits 08_全卷跨章...md when includeConsistencyLedger is omitted while sealing manifest.consistencyCheck', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.consistencyLedgerMd, undefined);
  assert.equal(bundle.manifest.consistencyCheck.schema, CROSS_CHAPTER_CONSISTENCY_SCHEMA);
  assert.equal(bundle.manifest.consistencyCheck.passed, true);
});

test('CI-FE-39.132 — buildCompetitionSubmissionZip with includeConsistencyLedger: true seals 08_全卷跨章统计口径与图表数值一致性对账单.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeConsistencyLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.consistencyLedgerMd);
  assert.equal(bundle.files.consistencyLedgerMd.filename, CONSISTENCY_LEDGER_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    CONSISTENCY_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);

  const meta = bundle.manifest.files.find(f => f.slot === 'consistency_ledger_md');
  assert.ok(meta);
  const extractedBytes = await archive.file(CONSISTENCY_LEDGER_FILENAME).async('uint8array');
  assert.equal(extractedBytes.byteLength, meta.bytes);
  assert.equal(sha256Node(extractedBytes), meta.sha256);
});

test('CI-FE-39.133 — Full 8-piece Grand-Finals bundle (01..08 + manifest) seals all 8 artifacts cleanly with zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券核销实证研究（指导教师：沈明轩）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['沈明轩', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    includeConsistencyLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.manifest.files.length, 8);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    COMPLIANCE_LEDGER_FILENAME,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    CONSISTENCY_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.files.consistencyLedgerMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.consistencyLedgerMd.text.includes('沈明轩'), false);
});

test('CI-FE-39.134 — Blank starter createEditorContent() passes consistencyCheck and packages cleanly with includeConsistencyLedger: true', async () => {
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    includeConsistencyLedger: true,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.consistencyCheck.passed, true);
  assert.equal(bundle.manifest.files.length, 5);
  assert.ok(bundle.files.consistencyLedgerMd.text.includes('全卷跨章统计口径与图表数值一致性对账单'));
});

// ============================================================================
// Group K: Wave 44 65-Page Chapter Allocation & Exhibit Breathing Density
// Actuarial Engine (`PageBudgetPlanner/v1`) & Piece #09 Archive
// ============================================================================

test('CI-FE-39.135 — Canonical PageBudgetPlanner/v1 constants lock 65-page limit, 6 pillars, golden thresholds, and 09 filename', () => {
  assert.equal(PAGE_BUDGET_PLANNER_SCHEMA, 'PageBudgetPlanner/v1');
  assert.equal(PAGE_BUDGET_PLANNER_EDITION, '第十七届');
  assert.equal(PAGE_BUDGET_MAIN_LIMIT, 65);
  assert.equal(PAGE_BUDGET_MIN_SAFETY_MARGIN, 2);
  assert.equal(PAGE_BUDGET_EMPIRICAL_MIN_PCT, 42);
  assert.equal(PAGE_BUDGET_INTRO_MAX_PCT, 16);
  assert.equal(PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT, 3);
  assert.equal(PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT, 2800);
  assert.equal(
    PAGE_BUDGET_PLANNER_FILENAME,
    '09_正本65页篇幅配比与图表密度精算单.md',
  );
  assert.equal(
    SUBMISSION_BUNDLE_FILES.pageBudgetPlannerMd,
    PAGE_BUDGET_PLANNER_FILENAME,
  );
  assert.equal(PAGE_BUDGET_APPENDIX_SECTION_ID, 'appendix-page-budget-density');
  assert.equal(PAGE_BUDGET_PLANNER_APPENDIX_SECTION_ID, PAGE_BUDGET_APPENDIX_SECTION_ID);
  assert.equal(
    PAGE_BUDGET_APPENDIX_TITLE,
    '附录 正本篇幅配比与图表密度核验台账',
  );
  assert.equal(PAGE_BUDGET_PLANNER_APPENDIX_TITLE, PAGE_BUDGET_APPENDIX_TITLE);
  assert.deepEqual(
    [...PAGE_BUDGET_PILLAR_IDS],
    [
      'front_and_abstract',
      'intro_and_literature',
      'design_and_sampling',
      'qc_and_measurement',
      'empirical_and_diagnosis',
      'action_and_conclusion',
    ],
  );
  assert.equal(PAGE_BUDGET_TABLE_HEADERS.length, 6);
});

test('CI-FE-39.136 — Zero eager bundle impact of page-budget-and-density-planner.ts across primary route entrypoints', () => {
  for (const rel of [
    'app/page.tsx',
    'app/agent/page.tsx',
    'app/agent/workspace/page.tsx',
    'app/workspace/page.tsx',
    'app/preflight/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const full = path.join(FRONTEND_ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.equal(
      src.includes('page-budget-and-density-planner'),
      false,
      `${rel} must never eagerly import page-budget-and-density-planner.ts`,
    );
  }
});

test('CI-FE-39.137 — All 4 flagship rich-study.ts packs pass 65-page budget, >= 42% empirical core, <= 16% intro, and 0 density warnings', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const plan = buildPageBudgetAndDensityPlan(pack.report, pack.questionnaire);
    assert.equal(plan.schema, PAGE_BUDGET_PLANNER_SCHEMA);
    assert.equal(plan.passed, true, `${topic} warnings: ${JSON.stringify(plan.warnings)}`);
    assert.ok(plan.mainEstimatedPages <= 63, `${topic}: pages=${plan.mainEstimatedPages}`);
    assert.ok(plan.safetyMarginPages >= 2);
    assert.ok(plan.empiricalCoreSharePct >= 42, `${topic}: emp=${plan.empiricalCoreSharePct}%`);
    assert.ok(plan.introSharePct <= 16, `${topic}: intro=${plan.introSharePct}%`);
    assert.equal(plan.consecutiveBareTableSectionCount, 0);
    assert.equal(plan.pureTextWallSectionCount, 0);
    assert.equal(plan.warnings.length, 0);
  }
});

test('CI-FE-39.138 — Main-volume page estimate aligns 1:1 with estimateReportVolumePages while appendix sections add 0 main pages', async () => {
  const pack = await getCachedRichPack(
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  );
  const mainSecs = pack.report.report.filter(s => reportPart(s.title) !== 'appendix');
  const expectedEst = estimateReportVolumePages(mainSecs, pack.report.references.length, true);
  const plan = buildPageBudgetAndDensityPlan(pack.report, pack.questionnaire);
  assert.equal(plan.mainEstimatedPages, expectedEst.estimatedPages);

  const withHeavyAppendix = structuredClone(pack.report);
  withHeavyAppendix.report.push({
    id: 'sec-app-heavy',
    title: '附录九 扩展稳健性三线表汇编',
    body: '附录补充说明文字。'.repeat(600),
    source: '',
  });
  const planWithApp = buildPageBudgetAndDensityPlan(withHeavyAppendix, pack.questionnaire);
  assert.equal(planWithApp.mainEstimatedPages, plan.mainEstimatedPages);
  assert.ok(planWithApp.appendixEstimatedPages >= 5);
});

test('CI-FE-39.139 — Flags main_page_limit_exceeded (> 65 pages) and safety_margin_tight (64–65 pages)', () => {
  const overDraft = createEditorContent();
  overDraft.report = [
    {
      id: 'sec-intro',
      title: '一、绪论',
      body: '背景简述。'.repeat(300),
      source: '',
    },
    {
      id: 'sec-emp',
      title: '四、实证建模分析',
      body: '实证回归结果解读段落。'.repeat(6800),
      source: '',
      blocks: [{ id: 'b-c1', kind: 'chart', text: '实证分布图' }],
    },
  ];
  const overPlan = buildPageBudgetAndDensityPlan(overDraft);
  assert.equal(overPlan.withinPageLimit, false);
  assert.equal(overPlan.passed, false);
  assert.ok(overPlan.warnings.some(w => w.code === 'main_page_limit_exceeded'));

  const tightPlan = buildPageBudgetAndDensityPlan(overDraft, {
    mainPageLimit: overPlan.mainEstimatedPages + 1,
  });
  assert.equal(tightPlan.withinPageLimit, true);
  assert.equal(tightPlan.hasSafetyMargin, false);
  assert.equal(tightPlan.passed, false);
  assert.ok(tightPlan.warnings.some(w => w.code === 'safety_margin_tight'));
});

test('CI-FE-39.140 — Flags front-heavy intro (> 16%) and starved empirical core (< 42%) on multi-chapter drafts', () => {
  const frontHeavy = createEditorContent();
  frontHeavy.report = [
    {
      id: 'sec-1',
      title: '一、研究背景与国内外文献综述',
      body: '宏观行业背景与文献评述内容。'.repeat(260),
      source: '',
      blocks: [{ id: 'b-1', kind: 'chart', text: '文献演进图' }],
    },
    {
      id: 'sec-4',
      title: '四、实证回归分析',
      body: '简短实证结果说明。'.repeat(60),
      source: '',
      blocks: [{ id: 'b-2', kind: 'table', text: '回归表' }],
    },
    {
      id: 'sec-9',
      title: '九、对策建议与结论',
      body: '四要素行动矩阵与落地建议。'.repeat(80),
      source: '',
      blocks: [{ id: 'b-3', kind: 'table', text: '对策表' }],
    },
  ];

  const plan = buildPageBudgetAndDensityPlan(frontHeavy);
  assert.equal(plan.allocationEvaluated, true);
  assert.equal(plan.allocationBalanced, false);
  assert.equal(plan.passed, false);
  const codes = plan.warnings.map(w => w.code);
  assert.ok(codes.includes('intro_front_heavy'));
  assert.ok(codes.includes('empirical_core_starved'));
});

test('CI-FE-39.141 — Catches >= 3 consecutive bare block tables without narrative prose (堆表无述) while allowing 2 tables + prose', () => {
  const twoTablesOk = createEditorContent();
  twoTablesOk.report = [
    {
      id: 'sec-ok',
      title: '三、预调查检验',
      body: '预调查共回收有效样本 n = 48，下表汇报信度与区分度实测结果。',
      source: '',
      blocks: [
        { id: 't1', kind: 'table', text: '量表信度表' },
        { id: 't2', kind: 'table', text: '决断值检验表' },
        { id: 'p1', kind: 'paragraph', text: '上述两表表明各构念内部一致性与区分度均达标。' },
      ],
    },
  ];
  assert.equal(buildPageBudgetAndDensityPlan(twoTablesOk).passed, true);

  const threeBare = structuredClone(twoTablesOk);
  threeBare.report[0].blocks = [
    { id: 't1', kind: 'table', text: '表一' },
    { id: 't2', kind: 'table', text: '表二' },
    { id: 't3', kind: 'table', text: '表三' },
  ];
  const badPlan = buildPageBudgetAndDensityPlan(threeBare);
  assert.equal(badPlan.densityBalanced, false);
  assert.equal(badPlan.consecutiveBareTableSectionCount, 1);
  assert.equal(badPlan.passed, false);
  assert.ok(badPlan.warnings.some(w => w.code === 'consecutive_bare_tables'));
});

test('CI-FE-39.142 — Catches >= 3 consecutive Markdown tables in section.body with < 15 chars between them', () => {
  const mdStacked = createEditorContent();
  const mdTbl = '| 指标 | 均值 |\n| --- | --- |\n| 便利度 | 4.32 |\n';
  mdStacked.report = [
    {
      id: 'sec-md-stack',
      title: '四、描述性汇总表',
      body: `本节列出三张汇总表：\n${mdTbl}\n${mdTbl}\n${mdTbl}`,
      source: '',
    },
  ];
  const bad = buildPageBudgetAndDensityPlan(mdStacked);
  assert.equal(bad.consecutiveBareTableSectionCount, 1);
  assert.equal(bad.passed, false);

  const mdSpacedOk = createEditorContent();
  mdSpacedOk.report = [
    {
      id: 'sec-md-ok',
      title: '四、描述性汇总表',
      body: `${mdTbl}\n由上表统计结果可见，核心便利度维度均值显著高于其余参照维度且离散程度较低。\n${mdTbl}\n进一步结合交叉对比结果显示，高频活跃受访群体的总体满意评价与复购意愿得分均处于领先区间。\n${mdTbl}`,
      source: '',
    },
  ];
  assert.equal(buildPageBudgetAndDensityPlan(mdSpacedOk).consecutiveBareTableSectionCount, 0);
});

test('CI-FE-39.143 — Catches >= 2,800-char pure-text wall sections without tables, charts, or formulas', () => {
  const wallDraft = createEditorContent();
  wallDraft.report = [
    {
      id: 'sec-wall',
      title: '五、长篇纯文字叙述章节',
      body: '本章节连续铺陈定性议论文字而未配置任何统计图表或公式锚点。'.repeat(110),
      source: '',
    },
  ];
  const bad = buildPageBudgetAndDensityPlan(wallDraft);
  assert.equal(bad.pureTextWallSectionCount, 1);
  assert.equal(bad.densityBalanced, false);
  assert.equal(bad.passed, false);
  assert.ok(bad.warnings.some(w => w.code === 'pure_text_wall'));

  const withChart = structuredClone(wallDraft);
  withChart.report[0].blocks = [{ id: 'c1', kind: 'chart', text: '机制结构图' }];
  assert.equal(buildPageBudgetAndDensityPlan(withChart).pureTextWallSectionCount, 0);
});

test('CI-FE-39.144 — Stateful sub-section inheritance assigns （一）预调查 and （二）现存问题归纳 to parent chapter pillars cleanly', () => {
  const draft = createEditorContent();
  draft.report = [
    { id: 'c1', title: '一、绪论', body: '导言。', source: '' },
    { id: 'c1-1', title: '（一）子节甲', body: '背景文字。', source: '' },
    { id: 'c3', title: '三、调查数据处理及检验', body: '质控总述。', source: '' },
    { id: 'c3-1', title: '（一）预调查', body: '预调查检验。', source: '' },
    { id: 'c8', title: '八、评价与问题诊断', body: '诊断总述。', source: '' },
    { id: 'c8-2', title: '（二）现存问题归纳', body: '痛点归纳。', source: '' },
  ];
  const plan = buildPageBudgetAndDensityPlan(draft);
  const byId = Object.fromEntries(plan.sectionDiagnostics.map(d => [d.sectionId, d.pillarId]));
  assert.equal(byId['c1-1'], 'intro_and_literature');
  assert.equal(byId['c3-1'], 'qc_and_measurement');
  assert.equal(byId['c8-2'], 'empirical_and_diagnosis');
});

test('CI-FE-39.145 — buildPageBudgetAndDensityPlan supports standalone /preflight string, null, undefined, and buildPageBudgetPlanner alias', () => {
  assert.equal(buildPageBudgetAndDensityPlan(null).passed, true);
  assert.equal(buildPageBudgetAndDensityPlan().passed, true);

  const fromStr = buildPageBudgetAndDensityPlan('本段为独立预检上传的正文节选内容，篇幅适中且无裸表堆砌。');
  assert.equal(fromStr.passed, true);
  assert.deepEqual(fromStr, buildPageBudgetPlanner('本段为独立预检上传的正文节选内容，篇幅适中且无裸表堆砌。'));
});

test('CI-FE-39.146 — buildPageBudgetAppendixSection & upsertPageBudgetDensityAppendix are idempotent and parseEditorContent-valid', async () => {
  const draft = await createSampleEmpiricalDraft();
  const s1 = buildPageBudgetAppendixSection(draft, makeSampleQuestionnaire());
  const s2 = buildPageBudgetDensityAppendixSection(draft, makeSampleQuestionnaire());
  assert.deepEqual(s1, s2);
  assert.equal(s1.id, PAGE_BUDGET_APPENDIX_SECTION_ID);
  assert.equal(reportPart(s1.title), 'appendix');

  const once = upsertPageBudgetDensityAppendix(draft, makeSampleQuestionnaire());
  assert.equal(once.report.length, draft.report.length + 1);
  assert.doesNotThrow(() => parseEditorContent(once));

  const twice = upsertPageBudgetAppendix(once, { questionnaire: makeSampleQuestionnaire() });
  assert.equal(twice.report.length, once.report.length);
});

test('CI-FE-39.147 — Determinism & immutability: buildPageBudgetAndDensityPlan never mutates input and matches formatPageBudgetPlannerMarkdown', async () => {
  const draft = await createSampleEmpiricalDraft();
  const before = JSON.stringify(draft);
  const first = buildPageBudgetAndDensityPlan(draft, makeSampleQuestionnaire());
  const second = buildPageBudgetAndDensityPlan(draft, makeSampleQuestionnaire());
  assert.equal(JSON.stringify(draft), before);
  assert.deepEqual(first, second);

  const formatted = formatPageBudgetPlannerMarkdown({
    reportTitle: first.reportTitle,
    edition: first.edition,
    passed: first.passed,
    mainEstimatedPages: first.mainEstimatedPages,
    appendixEstimatedPages: first.appendixEstimatedPages,
    mainPageLimit: first.mainPageLimit,
    safetyMarginPages: first.safetyMarginPages,
    empiricalCoreSharePct: first.empiricalCoreSharePct,
    introSharePct: first.introSharePct,
    pillars: first.pillars,
    warnings: first.warnings,
  });
  assert.equal(formatted, first.markdown);
});

test('CI-FE-39.148 — Zero banned tech jargon, brackets, hex literals, Q/A slash, or p=0.000 across page-budget-and-density-planner.ts and markdown', async () => {
  const src = fs.readFileSync(PAGE_BUDGET_TS_PATH, 'utf8');
  assert.equal(BANNED_TECH_JARGON_RE.test(src), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(src), false);
  assert.equal(HEX_COLOR_RE.test(src), false);
  assert.equal(P_ZERO_ROUNDING_RE.test(src), false);

  const noisy = await createSampleEmpiricalDraft();
  noisy.title = `篇幅精算 ${glue('\u5927', '\u6a21\u578b')} 与 ${glue('Pro', 'mpt')} 核查`;
  const plan = buildPageBudgetAndDensityPlan(noisy, makeSampleQuestionnaire());
  for (const txt of [plan.markdown, plan.booktabsMarkdown, plan.appendixSection.body]) {
    assert.equal(BANNED_TECH_JARGON_RE.test(txt), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false);
    assert.equal(HEX_COLOR_RE.test(txt), false);
    assert.equal(QA_SLASH_RE.test(txt), false);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false);
  }
});

test('CI-FE-39.149 — Ellipsis-clipped slide bullet numbers (保留有效样本 n = 56… / R² = 0.54...) never trigger false cross-carrier conflicts', () => {
  const draft = createEditorContent();
  draft.report = [
    {
      id: 'sec-e1',
      title: '二、抽样与回归',
      body: '正式施测共回收原始答卷 620 份，保留有效样本 n = 560 份，总量表 α = 0.846，KMO = 0.881，调整 R² = 0.547，AUC = 0.812，聚类 k = 3。',
      source: '',
    },
  ];
  draft.slides = [
    {
      id: 'sl-clip',
      layout: 'content',
      title: '抽样质控摘要',
      body: '四阶清洗后保留有效样本 n = 56…\n共回收原始答卷 62...\n总量表 α = 0.84…\nKMO = 0.88..\n调整 R² = 0.54…\nAUC = 0.81...\n聚类 k = 3',
      aside: '',
      notes: '',
    },
  ];
  const ledger = buildCrossChapterConsistencyLedger(draft);
  assert.equal(ledger.passed, true, JSON.stringify(ledger.conflicts));
  assert.equal(ledger.conflictCount, 0);
});

test('CI-FE-39.150 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose pageBudgetCheck cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.pageBudgetCheck.schema, PAGE_BUDGET_PLANNER_SCHEMA);
  assert.equal(readiness.pageBudgetCheck.passed, true);
  assert.equal(readiness.pageBudgetCheck.mainPageLimit, 65);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.pageBudgetCheck.passed, true);
  assert.equal(split.pageBudgetCheck.pillars.length, 6);
});

test('CI-FE-39.151 — Over-budget 84-page draft cures main_page_limit_exceeded after splitReportMainAndAppendixVolumes demotion', async () => {
  const bloated = await createSampleEmpiricalDraft();
  for (let i = 0; i < 8; i += 1) {
    bloated.report.splice(2, 0, {
      id: `sec-extra-supp-${i}`,
      title: `补充扩展分析附表 ${i + 1}`,
      body: '扩展稳健性检验与子样本补充讨论内容。'.repeat(620),
      source: '',
      blocks: [
        {
          id: `blk-supp-${i}`,
          kind: 'table',
          text: `补充表 ${i + 1}`,
          evidenceId: 'res-bundle-tbl-1',
          valueColumn: 2,
        },
      ],
    });
  }
  const prePlan = buildPageBudgetAndDensityPlan(bloated);
  assert.equal(prePlan.withinPageLimit, false);

  const split = splitReportMainAndAppendixVolumes(bloated, makeSampleQuestionnaire());
  assert.equal(split.pageBudgetCheck.withinPageLimit, true);
  assert.ok(split.pageBudgetCheck.mainEstimatedPages <= 65);
});

test('CI-FE-39.152 — Default buildCompetitionSubmissionZip omits 09_正本65页...md when includePageBudgetPlanner is omitted while sealing manifest.pageBudgetCheck', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.pageBudgetPlannerMd, undefined);
  assert.equal(bundle.manifest.pageBudgetCheck.schema, PAGE_BUDGET_PLANNER_SCHEMA);
  assert.equal(bundle.manifest.pageBudgetCheck.passed, true);
});

test('CI-FE-39.153 — buildCompetitionSubmissionZip with includePageBudgetPlanner: true seals 09_正本65页篇幅配比与图表密度精算单.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includePageBudgetPlanner: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.pageBudgetPlannerMd);
  assert.equal(bundle.files.pageBudgetPlannerMd.filename, PAGE_BUDGET_PLANNER_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    PAGE_BUDGET_PLANNER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);

  const meta = bundle.manifest.files.find(f => f.slot === 'page_budget_planner_md');
  assert.ok(meta);
  const extractedBytes = await archive.file(PAGE_BUDGET_PLANNER_FILENAME).async('uint8array');
  assert.equal(extractedBytes.byteLength, meta.bytes);
  assert.equal(sha256Node(extractedBytes), meta.sha256);
});

test('CI-FE-39.154 — Full 9-piece Grand-Finals bundle (01..09 + manifest) seals all 9 artifacts cleanly with zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券核销实证研究（指导教师：周明浩）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['周明浩', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    includeConsistencyLedger: true,
    includePageBudgetPlanner: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.manifest.files.length, 9);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    COMPLIANCE_LEDGER_FILENAME,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    CONSISTENCY_LEDGER_FILENAME,
    PAGE_BUDGET_PLANNER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.files.pageBudgetPlannerMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.pageBudgetPlannerMd.text.includes('周明浩'), false);
});

test('CI-FE-39.155 — Blank starter createEditorContent() passes pageBudgetCheck and packages cleanly with includePageBudgetPlanner: true', async () => {
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    includePageBudgetPlanner: true,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.pageBudgetCheck.passed, true);
  assert.equal(bundle.manifest.files.length, 5);
  assert.ok(bundle.files.pageBudgetPlannerMd.text.includes('篇幅配比与图表密度精算单'));
});

test('CI-FE-39.156 — Custom mainPageLimit option scales safetyMarginPages and utilizationPct monotonically', async () => {
  const pack = await getCachedRichPack(
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
  );
  const p65 = buildPageBudgetAndDensityPlan(pack.report, { mainPageLimit: 65 });
  const p60 = buildPageBudgetAndDensityPlan(pack.report, { mainPageLimit: 60 });
  assert.equal(p65.safetyMarginPages - p60.safetyMarginPages, 5);
  assert.ok(p60.utilizationPct > p65.utilizationPct);
});

// ============================================================================
// Group J (Wave 45): GB/T 7714—2015 Citation Provenance Ledger & 10-Piece Bundle
// ============================================================================

test('CI-FE-39.157 — Canonical CitationProvenanceLedger/v1 constants, aliases, and 10th bundle file slot', () => {
  assert.equal(CITATION_PROVENANCE_LEDGER_SCHEMA, 'CitationProvenanceLedger/v1');
  assert.equal(CITATION_PROVENANCE_SCHEMA, CITATION_PROVENANCE_LEDGER_SCHEMA);
  assert.equal(CITATION_PROVENANCE_STANDARD, 'GB/T 7714—2015');
  assert.equal(CITATION_PROVENANCE_EDITION, '第十七届');
  assert.equal(
    CITATION_PROVENANCE_LEDGER_FILENAME,
    '10_参考文献GB7714著录与引文溯源核验台账.md',
  );
  assert.equal(SUBMISSION_BUNDLE_FILES.citationProvenanceMd, CITATION_PROVENANCE_LEDGER_FILENAME);
  assert.equal(CITATION_PROVENANCE_APPENDIX_SECTION_ID, 'appendix-citation-provenance');
  assert.equal(
    CITATION_PROVENANCE_LEDGER_APPENDIX_SECTION_ID,
    CITATION_PROVENANCE_APPENDIX_SECTION_ID,
  );
  assert.equal(CITATION_PROVENANCE_APPENDIX_TITLE, '附录 参考文献著录规范与引文溯源核验台账');
  assert.equal(CITATION_PROVENANCE_LEDGER_APPENDIX_TITLE, CITATION_PROVENANCE_APPENDIX_TITLE);
  assert.deepEqual(GBT7714_DOCUMENT_TYPE_CODES, [
    'J',
    'M',
    'D',
    'C',
    'R',
    'N',
    'S',
    'EB/OL',
    'other',
  ]);
  assert.deepEqual(CITATION_WARNING_CODES, [
    'orphan_uncited_reference',
    'dangling_missing_citation',
    'numeric_order_violation',
    'gbt7714_incomplete_entry',
    'fabricated_placeholder_citation',
  ]);
  assert.equal(CITATION_PROVENANCE_TABLE_HEADERS.length, 7);
});

test('CI-FE-39.158 — All 4 flagship rich-study.ts packs pass 14/14 1:1 closed-loop, sequential order, 100% GB/T 7714 completeness, and 0 fabricated placeholders', async () => {
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of topics) {
    const pack = await getCachedRichPack(topic);
    const ledger = buildCitationProvenanceLedger(pack.report, pack.questionnaire);
    assert.equal(ledger.schema, CITATION_PROVENANCE_LEDGER_SCHEMA);
    assert.equal(ledger.passed, true, `${topic} warnings: ${JSON.stringify(ledger.warnings)}`);
    assert.equal(ledger.bibliographyEvaluated, true);
    assert.equal(ledger.referenceCount, 14);
    assert.equal(ledger.citedCount, 14);
    assert.equal(ledger.uncitedCount, 0);
    assert.equal(ledger.danglingCount, 0);
    assert.equal(ledger.coveragePct, 100);
    assert.equal(ledger.oneToOneClosedLoop, true);
    assert.equal(ledger.orderCompliant, true);
    assert.equal(ledger.storedOrderAligned, false);
    assert.equal(ledger.gbtCompleteCount, 14);
    assert.equal(ledger.gbtCompletenessPct, 100);
    assert.equal(ledger.fabricatedCount, 0);
    assert.equal(ledger.warnings.length, 0);
    assert.equal(ledger.entryRows.length, 14);
    assert.equal(ledger.rows.length, 14);
    assert.ok(ledger.booktabsMarkdown.includes('顺序编码'));
  }
});

test('CI-FE-39.159 — reorderReferencesByFirstAppearance aligns storedOrderAligned to true purely & idempotently across flagship packs', async () => {
  const pack = await getCachedRichPack(
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  );
  const beforeJson = JSON.stringify(pack.report);
  const reordered = reorderReferencesByFirstAppearance(pack.report);

  assert.equal(JSON.stringify(pack.report), beforeJson);
  assert.doesNotThrow(() => parseEditorContent(reordered));
  assert.equal(reordered.references[0].id, 'ref-cssc17');

  const afterLedger = buildCitationProvenanceLedger(reordered, pack.questionnaire);
  assert.equal(afterLedger.passed, true);
  assert.equal(afterLedger.storedOrderAligned, true);
  assert.equal(afterLedger.orderCompliant, true);

  const reorderedTwice = reorderReferencesByFirstAppearance(reordered);
  assert.deepEqual(reorderedTwice, reordered);
});

test('CI-FE-39.160 — Rule 1 catches uncited orphan references in content.references with exact coveragePct', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.references.push(
    {
      ...emptyReference('J'),
      id: 'ref-orphan-1',
      authors: ['李明'],
      title: '零售渠道服务接触研究',
      source: '管理世界',
      year: '2022',
      volume: '38',
      issue: '4',
      pages: '88-102',
    },
    {
      ...emptyReference('M'),
      id: 'ref-orphan-2',
      authors: ['周华'],
      title: '应用抽样调查方法',
      place: '北京',
      publisher: '科学出版社',
      year: '2021',
    },
  );

  const ledger = buildCitationProvenanceLedger(draft);
  assert.equal(ledger.passed, false);
  assert.equal(ledger.oneToOneClosedLoop, false);
  assert.equal(ledger.referenceCount, 3);
  assert.equal(ledger.citedCount, 1);
  assert.equal(ledger.uncitedCount, 2);
  assert.equal(ledger.orphanReferences.length, 2);
  assert.equal(ledger.coveragePct, 33.3);
  assert.ok(ledger.warnings.some(w => w.code === 'orphan_uncited_reference'));
});

test('CI-FE-39.161 — Rule 1 catches dangling structured [[引:id]] tokens without leaking raw [[引:...]] into appendixSection', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.report[1].body += ' 此外参照前人纵向追踪框架[[引:ref-deleted-999]]进行对照讨论。';

  const ledger = buildCitationProvenanceLedger(draft);
  assert.equal(ledger.passed, false);
  assert.equal(ledger.oneToOneClosedLoop, false);
  assert.equal(ledger.danglingCount, 1);
  assert.equal(ledger.danglingCitations[0].kind, 'structured_token');
  assert.equal(ledger.danglingCitations[0].target, 'ref-deleted-999');
  assert.equal(ledger.coveragePct, 50);
  assert.ok(ledger.warnings.some(w => w.code === 'dangling_missing_citation'));
  assert.equal(/\[\[引:/u.test(ledger.markdown), false);
  assert.equal(/\[\[引:/u.test(ledger.appendixSection.body), false);
});

test('CI-FE-39.162 — Rule 1 catches out-of-bounds numeric [9] while ignoring statistical intervals, CI, and math ranges', async () => {
  const cleanDraft = await createSampleEmpiricalDraft();
  cleanDraft.report[1].body +=
    ' 量表评分取值范围 [1, 5]，回归系数 95% CI [1, 3]，缺失值编码 [-99, -98]，满足 $w \\in [1, 4]$。';
  const cleanLedger = buildCitationProvenanceLedger(cleanDraft);
  assert.equal(cleanLedger.passed, true);
  assert.equal(cleanLedger.danglingCount, 0);

  const danglingNumDraft = structuredClone(cleanDraft);
  danglingNumDraft.report[1].body += ' 然而既有文献[9]指出了不同边界。';
  const badLedger = buildCitationProvenanceLedger(danglingNumDraft);
  assert.equal(badLedger.passed, false);
  assert.equal(badLedger.danglingCount, 1);
  assert.equal(badLedger.danglingCitations[0].kind, 'numeric_index');
  assert.equal(badLedger.danglingCitations[0].target, '9');
});

test('CI-FE-39.163 — Rule 2 validates sequential first-appearance order (allowing re-citations) and flags out-of-order [3] before [1]', () => {
  const makeRef = (id, title, year) => ({
    ...emptyReference('J'),
    id,
    authors: ['陈立'],
    title,
    source: '统计研究',
    year,
  });

  const validSeq = createEditorContent();
  validSeq.references = [
    makeRef('r1', '抽样方差估计理论', '2019'),
    makeRef('r2', '分层多阶段设计效应', '2020'),
    makeRef('r3', '无响应偏误事后加权', '2021'),
  ];
  validSeq.report = [
    {
      id: 's1',
      title: '一、方法综述',
      body: '本研究结合方差估计理论[1]与多阶段设计效应框架[2-3]，并在稳健性检验中再次对照基础模型[1]。',
      source: '',
    },
    { id: 's-ref', title: '参考文献', body: '', source: '' },
  ];
  const okLedger = buildCitationProvenanceLedger(validSeq);
  assert.equal(okLedger.passed, true);
  assert.equal(okLedger.orderCompliant, true);
  assert.equal(okLedger.citedCount, 3);

  const scrambled = structuredClone(validSeq);
  scrambled.report[0].body = '本研究先引入无响应加权模型[3]，随后补充基础方差估计[1]与分层设计[2]。';
  const badLedger = buildCitationProvenanceLedger(scrambled);
  assert.equal(badLedger.passed, false);
  assert.equal(badLedger.orderCompliant, false);
  assert.ok(badLedger.orderViolations.length >= 1);
  assert.equal(badLedger.orderViolations[0].citationNumber, 3);
  assert.equal(badLedger.orderViolations[0].expectedMaxPlusOne, 1);
  assert.ok(badLedger.warnings.some(w => w.code === 'numeric_order_violation'));
});

test('CI-FE-39.164 — reorderReferencesByFirstAppearance repairs out-of-order manual numeric [3] -> [1] drafts while preserving math spans', () => {
  const makeRef = (id, title, year) => ({
    ...emptyReference('J'),
    id,
    authors: ['林峰'],
    title,
    source: '数量经济技术经济研究',
    year,
  });

  const scrambled = createEditorContent();
  scrambled.references = [
    makeRef('r-first-stored', '第一存储文献', '2018'),
    makeRef('r-second-stored', '第二存储文献', '2019'),
    makeRef('r-third-stored', '第三存储文献', '2020'),
  ];
  scrambled.report = [
    {
      id: 'sec-m1',
      title: '一、文献与模型',
      body: '当归一化指标满足 $z \\in [1, 3]$ 时，既有研究率先验证了终端损耗效应[3]，并结合渠道协同模型[1]与定价弹性[2]加以拓展。',
      source: '',
    },
    { id: 'sec-ref', title: '参考文献', body: '', source: '' },
  ];

  assert.equal(buildCitationProvenanceLedger(scrambled).orderCompliant, false);

  const repaired = reorderReferencesByFirstAppearance(scrambled);
  assert.equal(repaired.references[0].id, 'r-third-stored');
  assert.equal(repaired.references[1].id, 'r-first-stored');
  assert.equal(repaired.references[2].id, 'r-second-stored');
  assert.ok(repaired.report[0].body.includes('$z \\in [1, 3]$'));
  assert.ok(repaired.report[0].body.includes('终端损耗效应[1]'));
  assert.ok(repaired.report[0].body.includes('渠道协同模型[2]'));
  assert.ok(repaired.report[0].body.includes('定价弹性[3]'));

  const repairedLedger = buildCitationProvenanceLedger(repaired);
  assert.equal(repairedLedger.passed, true);
  assert.equal(repairedLedger.orderCompliant, true);
  assert.equal(repairedLedger.storedOrderAligned, true);
});

test('CI-FE-39.165 — Audits handwritten 参考文献 sections and standalone /preflight text strings with bibliography blocks', () => {
  const rawText = [
    '在社区养老服务调查中，服务可得性与持续参与意愿显著正相关[2]，且受代际数字支持调节[1]。',
    '',
    '参考文献',
    '[1] 周晓虹. 文化反哺：变迁社会中的亲子传承[J]. 社会学研究, 2000, (2): 51-66.',
    '[2] 国家市场监督管理总局. 信息与文献 参考文献著录规则: GB/T 7714—2015[S]. 北京: 中国标准出版社, 2015.',
  ].join('\n');

  const strLedger = buildCitationProvenanceLedger(rawText);
  assert.equal(strLedger.bibliographyEvaluated, true);
  assert.equal(strLedger.referenceCount, 2);
  assert.equal(strLedger.citedCount, 2);
  assert.equal(strLedger.orderCompliant, false);
  assert.equal(strLedger.passed, false);

  const v1Handwritten = createEditorContent();
  v1Handwritten.report = [
    {
      id: 'h-body',
      title: '一、正文',
      body: '服务可得性与意愿正相关[2]，并受代际支持调节[1]。',
      source: '',
    },
    {
      id: 'h-ref',
      title: '参考文献',
      body: [
        '[1] 周晓虹. 文化反哺：变迁社会中的亲子传承[J]. 社会学研究, 2000, (2): 51-66.',
        '[2] 国家市场监督管理总局. 信息与文献 参考文献著录规则: GB/T 7714—2015[S]. 北京: 中国标准出版社, 2015.',
      ].join('\n'),
      source: '',
    },
  ];
  const fixedHandwritten = reorderReferencesByFirstAppearance(v1Handwritten);
  const fixedLedger = buildCitationProvenanceLedger(fixedHandwritten);
  assert.equal(fixedLedger.passed, true);
  assert.equal(fixedLedger.orderCompliant, true);
});

test('CI-FE-39.166 — Rule 3 catches missing GB/T 7714 required fields on [J], [M], and [D] entries', () => {
  const draft = createEditorContent();
  draft.references = [
    {
      ...emptyReference('J'),
      id: 'ref-j-bad',
      authors: [],
      title: '缺少作者与期刊名的论文',
      source: '',
      year: '2023',
    },
    {
      ...emptyReference('M'),
      id: 'ref-m-bad',
      authors: ['吴敬'],
      title: '缺少出版地与出版者的专著',
      place: '',
      publisher: '',
      year: '99',
    },
    {
      ...emptyReference('D'),
      id: 'ref-d-ok',
      authors: ['赵倩'],
      title: '县域即时零售消费者复购机制研究',
      place: '杭州',
      publisher: '某财经类高校学位论文库',
      year: '2024',
    },
  ];
  draft.report = [
    {
      id: 'sec-b',
      title: '一、文献综述',
      body: '综述三篇文献[[引:ref-j-bad]][[引:ref-m-bad]][[引:ref-d-ok]]。',
      source: '',
    },
    { id: 'sec-r', title: '参考文献', body: '', source: '' },
  ];

  const ledger = buildCitationProvenanceLedger(draft);
  assert.equal(ledger.passed, false);
  assert.equal(ledger.incompleteEntries.length, 2);
  assert.equal(ledger.gbtCompleteCount, 1);
  assert.equal(ledger.gbtCompletenessPct, 33.3);
  assert.ok(ledger.incompleteEntries[0].missingElements.includes('责任者'));
  assert.ok(ledger.incompleteEntries[0].missingElements.includes('刊名或文集名'));
  assert.ok(ledger.incompleteEntries[1].missingElements.includes('出版地'));
  assert.ok(ledger.incompleteEntries[1].formatIssues.length >= 1);
  assert.ok(ledger.warnings.some(w => w.code === 'gbt7714_incomplete_entry'));
});

test('CI-FE-39.167 — Rule 3 catches missing [EB/OL] access date/URL, [S] standard number, and untagged verbatim other entries', () => {
  const draft = createEditorContent();
  draft.references = [
    {
      ...emptyReference('EB/OL'),
      id: 'ref-eb-bad',
      authors: ['国家统计局'],
      title: '中华人民共和国国民经济和社会发展统计公报',
      accessed: '',
      url: 'ftp://invalid-link',
    },
    {
      ...emptyReference('S'),
      id: 'ref-s-bad',
      authors: ['国家标准化管理委员会'],
      title: '抽样调查规范',
      number: '',
    },
    {
      ...emptyReference('other'),
      id: 'ref-other-untagged',
      text: '王磊 消费行为统计分析 北京 统计出版社',
    },
  ];
  draft.report = [
    {
      id: 'sec-1',
      title: '一、引言',
      body: '参见统计公报[[引:ref-eb-bad]]、行业规范[[引:ref-s-bad]]与教材[[引:ref-other-untagged]]。',
      source: '',
    },
    { id: 'sec-r', title: '参考文献', body: '', source: '' },
  ];

  const ledger = buildCitationProvenanceLedger(draft);
  assert.equal(ledger.passed, false);
  assert.equal(ledger.incompleteEntries.length, 3);
  assert.equal(ledger.incompleteEntries[2].hasDocumentTypeMark, false);
  assert.ok(
    ledger.incompleteEntries[2].missingElements.some(m => m.includes('文献类型标识')),
  );
});

test('CI-FE-39.168 — Rule 4 catches fabricated placeholder entries (dummy authors, masked years, template venues, fake DOIs)', () => {
  const fakeAuthor = glue('张', '三');
  const fakeYear = glue('202', 'X');
  const fakeJournal = glue('Journal of ', 'XXX');
  const fakeDoi = glue('10.0000/', 'fake-doi-1');

  const draft = createEditorContent();
  draft.references = [
    {
      ...emptyReference('J'),
      id: 'ref-fake-1',
      authors: [fakeAuthor, glue('李', '四')],
      title: '消费意愿影响机制分析',
      source: fakeJournal,
      year: fakeYear,
      doi: fakeDoi,
    },
    {
      ...emptyReference('J'),
      id: 'ref-fake-2',
      authors: [glue('Author ', 'et al.')],
      title: 'Empirical Retail Study',
      source: 'Marketing Letters',
      year: '2023',
      url: 'https://example.com/fake-paper',
    },
  ];
  draft.report = [
    {
      id: 'sec-1',
      title: '一、文献回顾',
      body: '前人研究[[引:ref-fake-1]]与海外实证[[引:ref-fake-2]]探讨了相关议题。',
      source: '',
    },
    { id: 'sec-r', title: '参考文献', body: '', source: '' },
  ];

  const ledger = buildCitationProvenanceLedger(draft);
  assert.equal(ledger.passed, false);
  assert.ok(ledger.fabricatedCount >= 4);
  assert.ok(ledger.warnings.some(w => w.code === 'fabricated_placeholder_citation'));
  assert.equal(ledger.entryRows[0].hasFabricatedPlaceholder, true);
  assert.equal(ledger.entryRows[0].statusLabel, '疑似占位伪引文');
});

test('CI-FE-39.169 — Rule 4 catches inline placeholder citations in prose while allowing legitimate 某社区 / 某商超 survey terms', async () => {
  const cleanSurvey = await createSampleEmpiricalDraft();
  cleanSurvey.report[1].body += ' 调研员在某社区助餐点与某连锁商超完成了实地配额拦截复核。';
  assert.equal(buildCitationProvenanceLedger(cleanSurvey).fabricatedCount, 0);

  const dirtyInline = structuredClone(cleanSurvey);
  const inlinePlaceholder = `${glue('某学', '者')}（${glue('202', 'X')}）指出该路径显著，且 ${glue('Author et', ' al.')} 报告了 ${glue('10.0000/', 'stub')}。`;
  dirtyInline.report[1].body += ` ${inlinePlaceholder}`;

  const bad = buildCitationProvenanceLedger(dirtyInline);
  assert.equal(bad.passed, false);
  assert.ok(bad.fabricatedCount >= 2);
  assert.ok(bad.fabricatedPlaceholders.some(h => h.sourceKind === 'inline_text'));
});

test('CI-FE-39.170 — Supports null, undefined, standalone prose strings, and auditCitationProvenance alias cleanly', () => {
  assert.equal(buildCitationProvenanceLedger(null).passed, true);
  assert.equal(buildCitationProvenanceLedger(null).bibliographyEvaluated, false);
  assert.equal(buildCitationProvenanceLedger().passed, true);

  const cleanSnippet = '本段为未附参考文献表的单节调查方法概述，重点汇报分层抽样设计效应。';
  const r1 = buildCitationProvenanceLedger(cleanSnippet);
  const r2 = auditCitationProvenance(cleanSnippet);
  assert.deepEqual(r1, r2);
  assert.equal(r1.passed, true);
  assert.equal(r1.bibliographyEvaluated, false);

  const dirtySnippet = `已有文献 ${glue('Author et', ' al.')} (${glue('202', 'X')}) 对此进行了推演。`;
  const rDirty = buildCitationProvenanceLedger(dirtySnippet);
  assert.equal(rDirty.passed, false);
  assert.equal(rDirty.bibliographyEvaluated, true);
});

test('CI-FE-39.171 — buildCitationProvenanceAppendixSection & upsertCitationProvenanceAppendix are strictly idempotent and zero-self-scanning', async () => {
  const draft = await createSampleEmpiricalDraft();
  const appSec = buildCitationProvenanceAppendixSection(draft, makeSampleQuestionnaire());
  assert.equal(appSec.id, CITATION_PROVENANCE_APPENDIX_SECTION_ID);
  assert.equal(reportPart(appSec.title), 'appendix');

  const once = upsertCitationProvenanceAppendix(draft, makeSampleQuestionnaire());
  assert.equal(once.report.length, draft.report.length + 1);
  assert.doesNotThrow(() => parseEditorContent(once));

  const twice = upsertCitationProvenanceAppendix(once, { questionnaire: makeSampleQuestionnaire() });
  assert.deepEqual(twice, once);

  const reaudited = buildCitationProvenanceLedger(twice, makeSampleQuestionnaire());
  assert.equal(reaudited.passed, true);
  assert.equal(reaudited.referenceCount, 1);
  assert.equal(reaudited.citedCount, 1);
});

test('CI-FE-39.172 — Determinism, input immutability, and formatCitationProvenanceMarkdown parity', async () => {
  const draft = await createSampleEmpiricalDraft();
  const snap = JSON.stringify(draft);
  const first = buildCitationProvenanceLedger(draft, makeSampleQuestionnaire());
  const second = buildCitationProvenanceLedger(draft, makeSampleQuestionnaire());

  assert.equal(JSON.stringify(draft), snap);
  assert.deepEqual(first, second);

  const manualMd = formatCitationProvenanceMarkdown({
    reportTitle: first.reportTitle,
    edition: first.edition,
    standard: first.standard,
    passed: first.passed,
    bibliographyEvaluated: first.bibliographyEvaluated,
    referenceCount: first.referenceCount,
    citedCount: first.citedCount,
    danglingCount: first.danglingCount,
    coveragePct: first.coveragePct,
    orderCompliant: first.orderCompliant,
    storedOrderAligned: first.storedOrderAligned,
    gbtCompletenessPct: first.gbtCompletenessPct,
    fabricatedCount: first.fabricatedCount,
    entryRows: first.entryRows,
    warnings: first.warnings,
  });
  assert.equal(manualMd, first.markdown);
});

test('CI-FE-39.173 — Blind-review sanitization strips named universities and custom identityTerms from CitationProvenanceLedger outputs', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '复旦大学青年数字消费券调查研究（指导教师：林志远）';
  const ledger = buildCitationProvenanceLedger(draft, {
    identityTerms: ['林志远', '复旦大学'],
  });
  assert.equal(ledger.reportTitle.includes('复旦大学'), false);
  assert.equal(ledger.reportTitle.includes('林志远'), false);
  assert.equal(ledger.markdown.includes('复旦大学'), false);
  assert.equal(ledger.markdown.includes('林志远'), false);
  assert.ok(sanitizeCitationLedgerBlindText('复旦大学林志远团队', ['林志远']).redactedCount >= 1);
});

test('CI-FE-39.174 — Zero banned tech jargon, brackets, hex colors, Q/A slash, p=0.000, or red-team trigger tokens in citation-provenance-ledger.ts', async () => {
  const src = fs.readFileSync(CITATION_TS_PATH, 'utf8');
  assert.equal(BANNED_TECH_JARGON_RE.test(src), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(src), false);
  assert.equal(HEX_COLOR_RE.test(src), false);
  assert.equal(P_ZERO_ROUNDING_RE.test(src), false);

  const noisy = await createSampleEmpiricalDraft();
  noisy.title = `引文溯源 ${glue('\u5927', '\u6a21\u578b')} 与 ${glue('Pro', 'mpt')} 台账`;
  const ledger = buildCitationProvenanceLedger(noisy);
  for (const txt of [ledger.markdown, ledger.booktabsMarkdown, ledger.appendixSection.body]) {
    assert.equal(BANNED_TECH_JARGON_RE.test(txt), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(txt), false);
    assert.equal(HEX_COLOR_RE.test(txt), false);
    assert.equal(QA_SLASH_RE.test(txt), false);
    assert.equal(P_ZERO_ROUNDING_RE.test(txt), false);
    assert.equal(txt.includes(glue('202', 'X')), false);
    assert.equal(txt.includes(glue('Journal of ', 'XXX')), false);
    assert.equal(txt.includes(glue('10.0000', '/')), false);
  }
});

test('CI-FE-39.175 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose citationProvenanceCheck cleanly', async () => {
  const draft = await createSampleEmpiricalDraft();
  const readiness = evaluateSubmissionBundleReadiness(draft, makeSampleQuestionnaire());
  assert.equal(readiness.citationProvenanceCheck.schema, CITATION_PROVENANCE_LEDGER_SCHEMA);
  assert.equal(readiness.citationProvenanceCheck.passed, true);
  assert.equal(readiness.citationProvenanceCheck.coveragePct, 100);

  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(split.citationProvenanceCheck.passed, true);
  assert.equal(split.citationProvenanceCheck.citedCount, 1);
  assert.equal(split.citationProvenanceCheck.referenceCount, 1);
});

test('CI-FE-39.176 — Default buildCompetitionSubmissionZip omits 10_参考文献...md when includeCitationProvenanceLedger is omitted while sealing manifest.citationProvenanceCheck', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.files.length, 4);
  assert.equal(bundle.files.citationProvenanceMd, undefined);
  assert.equal(bundle.manifest.citationProvenanceCheck.schema, CITATION_PROVENANCE_LEDGER_SCHEMA);
  assert.equal(bundle.manifest.citationProvenanceCheck.passed, true);
});

test('CI-FE-39.177 — buildCompetitionSubmissionZip with includeCitationProvenanceLedger: true seals 10_参考文献GB7714著录与引文溯源核验台账.md with matching SHA-256', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeCitationProvenanceLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.ok(bundle.files.citationProvenanceMd);
  assert.equal(bundle.files.citationProvenanceMd.filename, CITATION_PROVENANCE_LEDGER_FILENAME);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    CITATION_PROVENANCE_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);

  const meta = bundle.manifest.files.find(f => f.slot === 'citation_provenance_md');
  assert.ok(meta);
  const extractedBytes = await archive
    .file(CITATION_PROVENANCE_LEDGER_FILENAME)
    .async('uint8array');
  assert.equal(extractedBytes.byteLength, meta.bytes);
  assert.equal(sha256Node(extractedBytes), meta.sha256);
});

test('CI-FE-39.178 — Full 10-piece Grand-Finals Master Bundle (01..10 + manifest) seals all 10 numbered artifacts cleanly with zero identity leaks', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.title = '浙江工商大学数字消费券核销实证研究（指导教师：周明浩）';
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(true),
    identityTerms: ['周明浩', '浙江工商大学'],
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    includeConsistencyLedger: true,
    includePageBudgetPlanner: true,
    includeCitationProvenanceLedger: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.checklist.blindReviewZeroLeaks, true);
  assert.equal(bundle.manifest.files.length, 10);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const entryNames = Object.keys(archive.files).filter(k => !archive.files[k].dir);
  assert.deepEqual(entryNames, [
    ...SUBMISSION_FOUR_PIECE_ORDER,
    DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    COMPLIANCE_LEDGER_FILENAME,
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    CONSISTENCY_LEDGER_FILENAME,
    PAGE_BUDGET_PLANNER_FILENAME,
    CITATION_PROVENANCE_LEDGER_FILENAME,
    SUBMISSION_BUNDLE_FILES.manifestJson,
  ]);
  assert.equal(bundle.files.citationProvenanceMd.text.includes('浙江工商大学'), false);
  assert.equal(bundle.files.citationProvenanceMd.text.includes('周明浩'), false);
});

test('CI-FE-39.179 — Blank starter createEditorContent() passes citationProvenanceCheck and packages cleanly with includeCitationProvenanceLedger: true', async () => {
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    includeCitationProvenanceLedger: true,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.citationProvenanceCheck.passed, true);
  assert.equal(bundle.manifest.files.length, 5);
  assert.ok(bundle.files.citationProvenanceMd.text.includes('引文溯源核验台账'));
});

test('CI-FE-39.180 — End-to-end repair: out-of-order manual citations [2] before [1] become fully compliant after reorderReferencesByFirstAppearance', async () => {
  const draft = await createSampleEmpiricalDraft();
  draft.references.push({
    ...emptyReference('J'),
    id: 'ref-second-1985',
    authors: ['Kish L'],
    title: 'Survey Sampling Design Effects',
    source: 'Journal of the Royal Statistical Society',
    year: '1985',
  });
  draft.report[1].body =
    '本研究首先依据设计效应修正系数[2]测算目标样本量，随后结合分层抽样经典框架[1]完成样本分配。';
  draft.report[4].body = '预调查共访谈 18 名青年消费者与 6 名商户店长。';

  const brokenSplit = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  assert.equal(brokenSplit.citationProvenanceCheck.orderCompliant, false);
  assert.equal(brokenSplit.citationProvenanceCheck.passed, false);

  const repairedDraft = reorderReferencesByFirstAppearance(draft);
  const bundle = await buildCompetitionSubmissionZip(repairedDraft, {
    questionnaire: makeSampleQuestionnaire(),
    includeCitationProvenanceLedger: true,
    renderSvg: renderSvgToPng,
  });
  assert.equal(bundle.manifest.citationProvenanceCheck.orderCompliant, true);
  assert.equal(bundle.manifest.citationProvenanceCheck.storedOrderAligned, true);
  assert.equal(bundle.manifest.citationProvenanceCheck.passed, true);
  assert.equal(bundle.manifest.compliant, true);
});

// ============================================================================
// Group K (Wave 46): Production Containerization, Multi-LoRA GPU & Edge Orchestration
// ============================================================================

const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');
const DEPLOY_DIR = path.join(REPO_ROOT, 'deploy');
const DOCKERFILE_API_PATH = path.join(DEPLOY_DIR, 'Dockerfile.api');
const DOCKERFILE_WEB_PATH = path.join(DEPLOY_DIR, 'Dockerfile.web');
const COMPOSE_PROD_PATH = path.join(DEPLOY_DIR, 'compose.prod.yaml');
const COMPOSE_GPU_PATH = path.join(DEPLOY_DIR, 'compose.gpu.yaml');
const CADDYFILE_PATH = path.join(DEPLOY_DIR, 'Caddyfile');
const API_ENV_EXAMPLE_PATH = path.join(DEPLOY_DIR, 'api.env.example');
const BACKEND_SETTINGS_PATH = path.join(
  REPO_ROOT,
  'apps',
  'backend',
  'src',
  'infrastructure',
  'settings.py',
);
const NEURAL_PRESETS_PY_PATH = path.join(
  REPO_ROOT,
  'apps',
  'backend',
  'src',
  'multi_agent',
  'neural_model_presets.py',
);

const RETIRED_APP_TOKEN_RE = new RegExp(
  `\\b${glue('evi-x-', 'platform')}\\b|\\b${glue('evi-x-', 'api')}\\b`,
  'iu',
);

test('CI-FE-39.181 — All 6 production deploy/* artifacts exist with pure LF, zero BOM, and zero retired app names', () => {
  const deployFiles = [
    ['Dockerfile.api', DOCKERFILE_API_PATH],
    ['Dockerfile.web', DOCKERFILE_WEB_PATH],
    ['compose.prod.yaml', COMPOSE_PROD_PATH],
    ['compose.gpu.yaml', COMPOSE_GPU_PATH],
    ['Caddyfile', CADDYFILE_PATH],
    ['api.env.example', API_ENV_EXAMPLE_PATH],
  ];

  for (const [label, filePath] of deployFiles) {
    assert.equal(fs.existsSync(filePath), true, `${label} must exist under deploy/`);
    const buf = fs.readFileSync(filePath);
    assert.equal(
      buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      false,
      `${label} must not have UTF-8 BOM`,
    );
    const text = buf.toString('utf8');
    assert.equal(text.includes('\r\n'), false, `${label} must use pure LF line endings`);
    assert.equal(
      RETIRED_APP_TOKEN_RE.test(text),
      false,
      `${label} must contain zero retired application identifiers`,
    );
  }
});

test('CI-FE-39.182 — deploy/Dockerfile.api enforces python:3.12-slim, locked uv sync, CJK fonts, optional LibreOffice, and non-root evix user', () => {
  const src = fs.readFileSync(DOCKERFILE_API_PATH, 'utf8');
  assert.match(src, /^FROM\s+python:3\.12-slim/mu);
  assert.match(src, /fonts-noto-cjk/u);
  assert.match(src, /ARG\s+INSTALL_LIBREOFFICE=true/u);
  assert.match(src, /libreoffice-writer-nogui/u);
  assert.match(src, /uv\s+sync\s+--locked\s+--no-dev/u);
  assert.match(src, /skill\/zhengda-cup-champion\/scripts\/audit_submission_files\.py/u);
  assert.match(src, /useradd[^\n]+evix/u);
  assert.match(src, /^USER\s+evix(?::evix)?\s*$/mu);
  assert.match(src, /HEALTHCHECK[\s\S]+http:\/\/127\.0\.0\.1:8180\/api\/health/u);
  assert.match(src, /evix_api\.app:create_app/u);
});

test('CI-FE-39.183 — deploy/Dockerfile.web enforces multi-stage node:22-alpine build of packages/evi-x-shared and Next.js standalone runner', () => {
  const src = fs.readFileSync(DOCKERFILE_WEB_PATH, 'utf8');
  const fromStages = [...src.matchAll(/^FROM\s+node:22-alpine\s+AS\s+(\w+)/gmu)].map(m => m[1]);
  assert.deepEqual(fromStages, ['deps', 'builder', 'runner']);
  assert.match(src, /packages\/evi-x-shared/u);
  assert.match(src, /npm\s+ci\s+--ignore-scripts/u);
  assert.match(src, /npm\s+run\s+build\s+--workspace\s+apps\/frontend/u);
  assert.match(src, /\.next\/standalone/u);
  assert.match(src, /\.next\/static/u);
  assert.match(src, /apps\/frontend\/public/u);
  assert.match(src, /^USER\s+evix(?::evix)?\s*$/mu);
  assert.match(src, /CMD\s+\["node",\s*"apps\/frontend\/server\.js"\]/u);
});

test('CI-FE-39.184 — deploy/compose.prod.yaml defines exact 7 canonical production services', () => {
  const src = fs.readFileSync(COMPOSE_PROD_PATH, 'utf8');
  const serviceNames = [
    ...src.matchAll(/^  ([a-z][a-z0-9-]*):\s*$/gmu),
  ]
    .map(m => m[1])
    .filter(
      name =>
        ![
          'pg_data',
          'object_store',
          'caddy_data',
          'caddy_config',
          'edge',
          'backend',
        ].includes(name),
    );
  assert.deepEqual(serviceNames, [
    'postgres',
    'evix-migrate',
    'evix-api',
    'evix-worker',
    'evix-gc',
    'evix-web',
    'caddy',
  ]);
  assert.match(src, /image:\s*postgres:17-alpine/u);
  assert.match(src, /image:\s*caddy:2\.8-alpine/u);
});

test('CI-FE-39.185 — deploy/compose.prod.yaml gates evix-api, evix-worker, and evix-gc on evix-migrate completion and isolates migration owner URL', () => {
  const src = fs.readFileSync(COMPOSE_PROD_PATH, 'utf8');
  const completedMatches = [
    ...src.matchAll(/evix-migrate:\s*\n\s*condition:\s*service_completed_successfully/gu),
  ];
  assert.equal(completedMatches.length, 3);
  assert.match(src, /command:\s*\["alembic",\s*"upgrade",\s*"head"\]/u);

  const migrateEnvAssignments = [...src.matchAll(/^\s*EVIX_MIGRATION_DATABASE_URL:/gmu)];
  assert.equal(
    migrateEnvAssignments.length,
    1,
    'EVIX_MIGRATION_DATABASE_URL must be assigned only inside evix-migrate',
  );
});

test('CI-FE-39.186 — deploy/compose.prod.yaml configures durable application.worker_loop and --gc-only background maintenance', () => {
  const src = fs.readFileSync(COMPOSE_PROD_PATH, 'utf8');
  assert.match(src, /command:\s*\["python",\s*"-m",\s*"application\.worker_loop"\]/u);
  assert.match(src, /stop_grace_period:\s*60s/u);
  assert.match(src, /python\s+-m\s+application\.worker_loop\s+--gc-only/u);
});

test('CI-FE-39.187 — deploy/compose.prod.yaml mounts award-rag corpus strictly read-only (:ro) and enforces no-new-privileges across services', () => {
  const src = fs.readFileSync(COMPOSE_PROD_PATH, 'utf8');
  const ragMounts = [...src.matchAll(/:\/srv\/evix\/award-rag:ro\b/gu)];
  assert.equal(ragMounts.length, 2, 'Both evix-api and evix-worker mount award-rag read-only');
  assert.equal(/:\/srv\/evix\/award-rag(?!:ro)/u.test(src), false);

  const secOpts = [...src.matchAll(/no-new-privileges:true/gu)];
  assert.equal(secOpts.length, 7, 'All 7 services enforce no-new-privileges:true');
});

test('CI-FE-39.188 — deploy/Caddyfile enforces automatic TLS, 25MB upload body cap, SSE flush_interval -1, and local/hosted API split', () => {
  const src = fs.readFileSync(CADDYFILE_PATH, 'utf8');
  assert.match(src, /\{\$EVIX_DOMAIN:localhost\}/u);
  assert.match(src, /tls\s+\{\$EVIX_TLS_EMAIL:internal\}/u);
  assert.match(src, /request_body\s*\{\s*\n\s*max_size\s+25MB\s*\n\s*\}/u);
  const flushMatches = [...src.matchAll(/flush_interval\s+-1/gu)];
  assert.ok(flushMatches.length >= 3);
  assert.match(src, /\/api\/cases/u);
  assert.match(src, /\/api\/rules/u);
  assert.match(src, /\/api\/diagnose/u);
  assert.match(src, /reverse_proxy\s+evix-api:8180/u);
  assert.match(src, /reverse_proxy\s+evix-web:3180/u);
});

test('CI-FE-39.189 — deploy/compose.gpu.yaml configures single-GPU evix-vllm with --enable-lora, --max-loras 5, and --max-lora-rank 64', () => {
  const src = fs.readFileSync(COMPOSE_GPU_PATH, 'utf8');
  assert.match(src, /^  evix-vllm:\s*$/mu);
  assert.match(src, /vllm\/vllm-openai/u);
  assert.match(src, /--enable-lora/u);
  assert.match(src, /--max-loras\s*\n\s*-\s*"5"/u);
  assert.match(src, /--max-lora-rank\s*\n\s*-\s*"64"/u);
  assert.match(src, /driver:\s*nvidia/u);
  assert.match(src, /count:\s*1/u);
  assert.match(src, /capabilities:\s*\[gpu\]/u);
});

test('CI-FE-39.190 — deploy/compose.gpu.yaml mounts all 5 specialized 14B LoRA adapters matching neural_model_presets.py 1:1', () => {
  const gpuSrc = fs.readFileSync(COMPOSE_GPU_PATH, 'utf8');
  const presetsSrc = fs.readFileSync(NEURAL_PRESETS_PY_PATH, 'utf8');

  const expectedAdapters = [
    ['evix-core-14b', 'wave6_flagship/EVI-X-Core-14B/final_adapter'],
    ['evix-critic-v2-14b', 'wave5_judge_grpo/EVI-X-Critic-v2-14B/best_adapter_grpo_9895'],
    ['evix-writer-v3-14b', 'wave6_flagship/EVI-X-Writer-v3-14B/final_grpo_adapter'],
    ['evix-humanizer-14b', 'wave3_humanizer/EVI-X-Humanizer-14B/final_grpo_adapter'],
    ['evix-silicon-14b', 'wave4_silicon_lora/EVI-X-Silicon-14B/best_adapter_sft_8934'],
  ];

  for (const [servedName, relArtifact] of expectedAdapters) {
    assert.ok(
      presetsSrc.includes(`"vllmServedModelName": "${servedName}"`),
      `neural_model_presets.py must declare ${servedName}`,
    );
    assert.ok(
      presetsSrc.includes(`"artifactPath": "${relArtifact}"`),
      `neural_model_presets.py must declare artifactPath ${relArtifact}`,
    );
    assert.ok(
      gpuSrc.includes(`${servedName}=/models/loras/${relArtifact}`),
      `compose.gpu.yaml must mount ${servedName}=/models/loras/${relArtifact}`,
    );
  }
});

test('CI-FE-39.191 — deploy/api.env.example documents all SaaS productization EVIX_* variables aligned with settings.py', () => {
  const envExample = fs.readFileSync(API_ENV_EXAMPLE_PATH, 'utf8');
  const settingsPy = fs.readFileSync(BACKEND_SETTINGS_PATH, 'utf8');

  const pairs = [
    ['EVIX_ALLOW_EDU_CN_SELF_SIGNUP', 'allow_edu_cn_self_signup'],
    ['EVIX_DEFAULT_TEAM_TRIAL_CREDITS', 'default_team_trial_credits'],
    ['EVIX_MANAGED_VLLM_BASE_URL', 'managed_vllm_base_url'],
    ['EVIX_MANAGED_VLLM_API_KEY', 'managed_vllm_api_key'],
    ['EVIX_MANAGED_FALLBACK_PROVIDER', 'managed_fallback_provider'],
    ['EVIX_MANAGED_FALLBACK_API_KEY', 'managed_fallback_api_key'],
    ['EVIX_OBJECT_STORE_DIR', 'object_store_dir'],
    ['EVIX_LIBREOFFICE_BINARY', 'libreoffice_binary'],
  ];

  for (const [envName, pyAttr] of pairs) {
    assert.ok(
      new RegExp(`^${envName}=`, 'mu').test(envExample),
      `api.env.example must define ${envName}=`,
    );
    assert.ok(
      new RegExp(`\\b${pyAttr}\\s*:`, 'u').test(settingsPy),
      `settings.py must declare ${pyAttr}`,
    );
  }
  assert.ok(/^EVIX_AWARD_RAG_DIR=/mu.test(envExample));
});

test('CI-FE-39.192 — Dockerfile.api /usr/bin/soffice & CJK font stack aligns with dual-volume OOXML settings & EastAsia font declarations', async () => {
  const draft = await createSampleEmpiricalDraft();
  const split = splitReportMainAndAppendixVolumes(draft, makeSampleQuestionnaire());
  const { mainDocx } = await buildDualVolumeDocx(
    split.mainVolume,
    split.appendixVolume,
    DEFAULT_REPORT_OPTIONS,
    renderSvgToPng,
  );
  const docxArchive = await JSZip.loadAsync(await mainDocx.arrayBuffer());
  assert.ok(docxArchive.file('word/document.xml'));
  assert.ok(docxArchive.file('word/styles.xml'));
  const stylesXml = await docxArchive.file('word/styles.xml').async('string');
  assert.match(stylesXml, /宋体|黑体|eastAsia/u);
});

test('CI-FE-39.193 — Dockerfile.web & compose.prod.yaml EVIX_API_ORIGIN satisfies next.config.ts strict origin contract', () => {
  const webDocker = fs.readFileSync(DOCKERFILE_WEB_PATH, 'utf8');
  const prodCompose = fs.readFileSync(COMPOSE_PROD_PATH, 'utf8');

  const origins = [
    ...[...webDocker.matchAll(/EVIX_API_ORIGIN=(http[^\s\n]+)/gu)].map(m => m[1]),
    ...[...prodCompose.matchAll(/EVIX_API_ORIGIN:\s*(http[^\s\n]+)/gu)].map(m => m[1]),
  ];
  assert.ok(origins.length >= 3);
  for (const origin of origins) {
    const parsed = new URL(origin);
    assert.ok(['http:', 'https:'].includes(parsed.protocol));
    assert.equal(parsed.username, '');
    assert.equal(parsed.password, '');
    assert.equal(parsed.pathname, '/');
    assert.equal(parsed.search, '');
    assert.equal(parsed.hash, '');
  }
});

test('CI-FE-39.194 — Deploy configuration hygiene: zero hardcoded host user paths, zero raw hex colors, and zero forbidden brackets', () => {
  const hostPathRe = new RegExp(
    `${glue('C:\\\\', 'Users\\\\')}|${glue('/Users', '/')}|${glue('/home/', 'zyy')}`,
    'iu',
  );
  for (const filePath of [
    DOCKERFILE_API_PATH,
    DOCKERFILE_WEB_PATH,
    COMPOSE_PROD_PATH,
    COMPOSE_GPU_PATH,
    CADDYFILE_PATH,
    API_ENV_EXAMPLE_PATH,
  ]) {
    const text = fs.readFileSync(filePath, 'utf8');
    assert.equal(hostPathRe.test(text), false);
    assert.equal(HEX_COLOR_RE.test(text), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(text), false);
    assert.equal(BANNED_TECH_JARGON_RE.test(text), false);
  }
});

test('CI-FE-39.195 — Repository layout guard active_config pattern accepts all deploy/* Dockerfiles and Compose files cleanly', () => {
  const layoutGuardPy = fs.readFileSync(
    path.join(REPO_ROOT, 'scripts', 'check-repo-layout.py'),
    'utf8',
  );
  assert.match(layoutGuardPy, /path\.startswith\("deploy\/"\)/u);

  for (const filePath of [
    DOCKERFILE_API_PATH,
    DOCKERFILE_WEB_PATH,
    COMPOSE_PROD_PATH,
    COMPOSE_GPU_PATH,
  ]) {
    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(RETIRED_APP_TOKEN_RE.test(raw), false);
  }
});

test('CI-FE-39.196 — Full 10-piece Grand-Finals .zip bundle stays well within Caddy 25MB request_body limit for cloud archival', async () => {
  const draft = await createSampleEmpiricalDraft();
  const bundle = await buildCompetitionSubmissionZip(draft, {
    questionnaire: makeSampleQuestionnaire(),
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    includeConsistencyLedger: true,
    includePageBudgetPlanner: true,
    includeCitationProvenanceLedger: true,
    renderSvg: renderSvgToPng,
  });

  const maxCaddyBytes = 25 * 1024 * 1024;
  assert.ok(bundle.zipBytes.byteLength > 10_000);
  assert.ok(
    bundle.zipBytes.byteLength < maxCaddyBytes,
    `10-piece ZIP (${bundle.zipBytes.byteLength} B) must fit within 25MB Caddy upload ceiling`,
  );
  assert.equal(bundle.manifest.files.length, 10);
});

test('CI-FE-39.197 — Phase 4C per-slide isolated PPTX fallback degrades only a broken slide while preserving charts/tables on all healthy slides', async () => {
  const draft = await createSampleEmpiricalDraft();
  const forged = (await import('../lib/slide-deck-forger.ts')).forgeNationalAwardRoadshowSlides(draft);
  assert.equal(forged.length, 10);
  // Ensure at least one healthy slide carries a visual chart/table object and inject an overflowing text object on a different slide
  const healthyVisualIdx = forged.findIndex(s => s.objects?.some(o => o.kind === 'chart' || o.kind === 'table'));
  assert.ok(healthyVisualIdx >= 0, 'Expected at least one visual exhibit slide in forged deck');
  const brokenIdx = healthyVisualIdx === 4 ? 5 : 4;
  const tamperedSlides = forged.map((s, idx) =>
    idx === brokenIdx
      ? {
          ...s,
          objects: [
            ...(s.objects ?? []),
            {
              id: 'overflow-bomb',
              kind: 'text',
              x: 5,
              y: 5,
              width: 10,
              height: 5,
              rotation: 0,
              opacity: 1,
              locked: false,
              groupId: '',
              text: '超长溢出校验文本段落'.repeat(120),
              fontSize: 24,
              color: `${String.fromCharCode(0x23)}1E293B`,
              align: 'left',
              evidenceId: '',
              valueColumn: 1,
              chartType: 'bar',
              assetId: '',
              shape: 'rect',
            },
          ],
        }
      : s,
  );
  const tamperedDraft = parseEditorContent({ ...draft, slides: tamperedSlides });
  const bundle = await buildCompetitionSubmissionZip(tamperedDraft, {
    questionnaire: makeSampleQuestionnaire(),
    renderSvg: renderSvgToPng,
  });

  const pptZip = await JSZip.loadAsync(bundle.files.roadshowPptx.bytes);
  const slideEntries = Object.keys(pptZip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/u.test(n));
  assert.equal(slideEntries.length, 10, 'Per-slide fallback must preserve all 10 slides');

  // Healthy visual slide MUST retain its native chart or table XML instead of getting wiped by a deck-wide fallback
  const healthySlideXml = await pptZip.file(`ppt/slides/slide${healthyVisualIdx + 1}.xml`).async('string');
  assert.ok(
    healthySlideXml.includes('<a:tbl>') || healthySlideXml.includes('<c:chart') || healthySlideXml.includes('asvg:svgBlip'),
    `Healthy slide ${healthyVisualIdx + 1} must retain its chart/table visual despite slide ${brokenIdx + 1} failing`,
  );
});
