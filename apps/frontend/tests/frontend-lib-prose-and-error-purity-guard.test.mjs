import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { errorMessage, hostedRequest } from '../components/hosted/api-client.ts';
import { buildAiDisclosureLines, formatAiDisclosureMarkdown } from '../lib/agent/ai-disclosure.ts';
import {
  prepareSandboxSvgForArtifact,
  sandboxSvgToDataUri,
  sanitizeAdvisorDisplayText,
} from '../lib/agent/autonomous-agent.ts';
import {
  FullReportInputError,
  sanitizeModelParagraph,
  validateFullReportBase,
} from '../lib/agent/full-report-pipeline.ts';
import { conversationMarkdown, sanitizeTranscriptText } from '../lib/agent/transcript-export.ts';
import { allocatePitch, EMPTY_DEFENSE_DRAFT, reviewDefenseDraft } from '../lib/defense-training.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { formatCoefficient, formatP, formatStat } from '../lib/inference.ts';
import { cleanChineseChartLabel, niceLogBounds } from '../lib/method-figures.ts';
import { deriveBlindSafeTeamName, sanitizeBlindSafeTeamName } from '../lib/page-art.ts';
import { parsePreflightReceipt, validatePreflightFile } from '../lib/preflight-upload.ts';
import { ensureXmlDescr, sanitizeExportAltText, smoothBodyMethodLead } from '../lib/quality-export.ts';
import { emptyReference, formatReference, parseReferences, referenceProblems } from '../lib/references.ts';
import { formatSlideInlineMath } from '../lib/report-storyboard.ts';
import { formatCell } from '../lib/report-tables.ts';
import { describeDesign, designEstimate } from '../lib/sampling-variance.ts';
import { normalizeIdentityTerms, rejectDuplicateJsonMembers } from '../lib/submission-preflight-schema.ts';
import { buildTopicFirstWeekPlan, sanitizeTopicDisplayText } from '../lib/topic-agent/research.ts';
import {
  normalizeAcademicPunctuation,
  normalizeAcademicPunctuationKeepingBraces,
  normalizePaperProse,
  normalizePaperProseKeepingBraces,
} from '../lib/typography.ts';
import { newQuestionnaire } from '../lib/questionnaire.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB_DIR = path.join(FRONTEND_ROOT, 'lib');
const EVIDENCE_FLIGHT_PATH = path.join(FRONTEND_ROOT, 'components', 'EvidenceFlight.tsx');

const FORBIDDEN_ERROR_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bBYOK\b|\bAtypica\b|\bBento\b|本地开发密钥|离线演示引擎|\bTraceback\b)/iu;
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const GLUED_STAT_SYMBOLS_RE =
  /(?:Mann[-–—]WhitneyU|Cliff['’]s(?:δ|Delta)|Kruskal[-–—]WallisH|WilcoxonW|Student['’]st|Welch['’]st|Cohen['’]sd|Cram[eé]r['’]?s?V|Cronbach['’]?s?α|Spearman['’]?s?ρ)/u;
const HOST_FILESYSTEM_PATH_RE = /(?:[A-Za-z]:\\Users\\|\/Users\/[A-Za-z0-9_-]+\/|\/home\/[A-Za-z0-9_-]+\/)/u;

function discoverAllLibTsFiles(dir = LIB_DIR) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverAllLibTsFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      results.push(path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/'));
    }
  }
  return results.sort();
}

function collectStringChunksFromExpression(expr) {
  const chunks = [];
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      chunks.push(node.text);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      chunks.push(node.head.text);
      for (const span of node.templateSpans) {
        chunks.push(span.literal.text);
      }
      return;
    }
    if (ts.isRegularExpressionLiteral(node)) {
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(expr);
  return chunks;
}

function auditLibSourceErrorLiterals(filename, sourceText) {
  const sf = ts.createSourceFile(filename, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const errorSites = [];
  const jargonViolations = [];
  const statOrPathViolations = [];

  const inspectErrorArgs = (node, args) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const chunks = args.flatMap(collectStringChunksFromExpression);
    errorSites.push({ filename, line, chunks });
    for (const chunk of chunks) {
      if (FORBIDDEN_ERROR_JARGON_RE.test(chunk)) {
        jargonViolations.push(`${filename}:${line} -> ${chunk}`);
      }
      if (ZERO_P_ARTIFACT_RE.test(chunk) || GLUED_STAT_SYMBOLS_RE.test(chunk) || HOST_FILESYSTEM_PATH_RE.test(chunk)) {
        statOrPathViolations.push(`${filename}:${line} -> ${chunk}`);
      }
    }
  };

  const visit = (node) => {
    if (ts.isNewExpression(node) && node.arguments?.length) {
      const callee = node.expression.getText(sf);
      if (/(?:^|\.)[A-Za-z0-9_]*Error$/u.test(callee)) {
        inspectErrorArgs(node, node.arguments);
      }
    } else if (ts.isCallExpression(node) && node.arguments.length) {
      const callee = node.expression.getText(sf);
      if (callee === 'Error' || callee === 'TypeError' || callee === 'RangeError' || callee === 'fail') {
        inspectErrorArgs(node, node.arguments);
      }
    } else if (ts.isThrowStatement(node) && node.expression && ts.isStringLiteralLike(node.expression)) {
      inspectErrorArgs(node, [node.expression]);
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return { errorSites, jargonViolations, statOrPathViolations };
}

function assertCleanProse(text, label) {
  assert.doesNotMatch(text, FORBIDDEN_ERROR_JARGON_RE, `${label}: zero private engineering jargon`);
  assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${label}: zero forbidden CJK brackets`);
  assert.doesNotMatch(text, ZERO_P_ARTIFACT_RE, `${label}: zero p=0.000 artifact`);
  assert.doesNotMatch(text, GLUED_STAT_SYMBOLS_RE, `${label}: zero glued statistical symbols`);
}

const ALL_LIB_TS_FILES = discoverAllLibTsFiles();

test('1. auto-discovers >= 120 TypeScript modules across apps/frontend/lib/**/*.ts covering all domain subdirectories', () => {
  assert.ok(ALL_LIB_TS_FILES.length >= 120, `Expected >= 120 lib/*.ts modules, got ${ALL_LIB_TS_FILES.length}`);
  for (const requiredPrefix of [
    'lib/agent/',
    'lib/canvas/',
    'lib/knowledge/',
    'lib/resource-library/',
    'lib/silicon/',
    'lib/topic-advisor/',
    'lib/topic-agent/',
    'lib/topic-lab/',
  ]) {
    assert.ok(
      ALL_LIB_TS_FILES.some((rel) => rel.startsWith(requiredPrefix)),
      `Expected auto-discovery to cover ${requiredPrefix}`,
    );
  }
});

test('2. AST error-literal scanner catches synthetic ReAct/EpistemicGraph/BYOK/Atypica/Bento/Traceback/p=0.000 leaks while ignoring regex literals', () => {
  const badSource = [
    'const rx = /ReAct|BYOK|EpistemicGraph/u;',
    'export function bad1() { throw new Error("ReAct loop aborted with Traceback"); }',
    'export function bad2() { throw Error(`请填写本地开发密钥或启用 BYOK 服务`); }',
    'export function bad3() { throw new CustomInputError("bad", "离线演示引擎与 Atypica Bento 冲突"); }',
    'export function bad4() { throw new Error("Mann-WhitneyU 检验 p=0.000 异常"); }',
  ].join('\n');
  const report = auditLibSourceErrorLiterals('synthetic-bad.ts', badSource);
  assert.equal(report.errorSites.length, 4);
  assert.equal(report.jargonViolations.length, 3);
  assert.equal(report.statOrPathViolations.length, 1);

  const cleanSource = 'export function good() { const re = /ReAct/u; if (re.test("x")) throw new Error("分析输入未通过核验，请重试。"); }';
  const cleanReport = auditLibSourceErrorLiterals('synthetic-good.ts', cleanSource);
  assert.equal(cleanReport.errorSites.length, 1);
  assert.deepEqual(cleanReport.jargonViolations, []);
  assert.deepEqual(cleanReport.statOrPathViolations, []);
});

test('3. 100% of auto-discovered lib/**/*.ts error constructors & throw sites contain zero private engineering jargon', () => {
  let totalErrorSites = 0;
  const allJargonViolations = [];
  for (const relPath of ALL_LIB_TS_FILES) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const { errorSites, jargonViolations } = auditLibSourceErrorLiterals(relPath, src);
    totalErrorSites += errorSites.length;
    allJargonViolations.push(...jargonViolations);
  }
  assert.ok(totalErrorSites >= 1000, `Expected >= 1000 audited error sites across lib/, got ${totalErrorSites}`);
  assert.deepEqual(allJargonViolations, []);
});

test('4. 100% of auto-discovered lib/**/*.ts error literals contain zero p=0.000, zero glued stat symbols, and zero host paths', () => {
  const allStatOrPathViolations = [];
  for (const relPath of ALL_LIB_TS_FILES) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const { statOrPathViolations } = auditLibSourceErrorLiterals(relPath, src);
    allStatOrPathViolations.push(...statOrPathViolations);
  }
  assert.deepEqual(allStatOrPathViolations, []);
});

test('5. EvidenceFlight.tsx renders pure Chinese 循证交互沙盘 with zero Evidence playground, zero 沙盒, and intact test landmarks', () => {
  const src = fs.readFileSync(EVIDENCE_FLIGHT_PATH, 'utf8');
  assert.doesNotMatch(src, /Evidence\s+playground/iu, 'EvidenceFlight.tsx must not contain English "Evidence playground"');
  assert.match(src, /循证交互沙盘/u, 'EvidenceFlight.tsx must display pure Chinese wordmark "循证交互沙盘"');
  assert.doesNotMatch(src, /沙盒/u, 'EvidenceFlight.tsx must not use engineering term 沙盒');
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE);
  assert.match(src, /data-testid="evidence-flight"/u);
  assert.match(src, /data-phase=\{phase\}/u);
  assert.match(src, /data-stage=\{STAGES\[active\]\.code\}/u);
});

test('6. normalizeAcademicPunctuation eliminates forbidden CJK brackets and stray braces while preserving $...$ and $$...$$ TeX math', () => {
  const raw = '\u3010核心结论\u3011受访者对\u300c社区助餐\u300d与\u300e适老改造\u300f满意度较高 {冗余花括号}，拟合度 $R^{2} = 0.724$，独立公式 $$\\chi^{2}_{(2)} = 18.42$$。';
  const out = normalizeAcademicPunctuation(raw);
  assertCleanProse(out, 'normalizeAcademicPunctuation brackets/math');
  assert.match(out, /“社区助餐”/u);
  assert.match(out, /“适老改造”/u);
  assert.equal(out.includes('冗余花括号') && !out.includes('{冗余花括号}'), true);
  assert.equal(out.includes('$R^{2} = 0.724$'), true);
  assert.equal(out.includes('$$\\chi^{2}_{(2)} = 18.42$$'), true);
});

test('7. normalizeAcademicPunctuation retains the original precision of rounded zero p-values and rho= to ρ= without mutating non-zero p-values', () => {
  const raw = '秩相关检验显示 rho=0.618（p=0.000），稳健子群 P = 0.0000，对照变量 p = 0.042 且 $p = 0.008$。';
  const out = normalizeAcademicPunctuation(raw);
  assertCleanProse(out, 'normalizeAcademicPunctuation p-value');
  assert.match(out, /ρ=0\.618/u);
  assert.match(out, /p 值按原精度显示为 0\.000/u);
  assert.match(out, /p = 0\.042/u);
  assert.equal(out.includes('$p = 0.008$'), true);
});

test('8. normalizeAcademicPunctuation spaces all 11 glued statistical test symbol families cleanly', () => {
  const gluedSamples = [
    ['Mann-WhitneyU 检验', 'Mann-Whitney U'],
    ["Cliff'sδ 效应量", "Cliff's δ"],
    ["Cliff'sDelta 效应量", "Cliff's δ"],
    ['Kruskal-WallisH 检验', 'Kruskal-Wallis H'],
    ['WilcoxonW 统计量', 'Wilcoxon W'],
    ["Student'st 检验", "Student's t"],
    ["Welch'st 检验", "Welch's t"],
    ["Cohen'sd 指标", "Cohen's d"],
    ["Cramér'sV 系数", "Cramér's V"],
    ['CramérV 系数', 'Cramér V'],
    ["Cronbach'sα 系数", "Cronbach's α"],
    ['Cronbachα 系数', 'Cronbach α'],
    ["Spearman'sρ 相关", "Spearman's ρ"],
    ['Spearmanρ 相关', 'Spearman ρ'],
  ];
  for (const [input, expected] of gluedSamples) {
    const out = normalizeAcademicPunctuation(input);
    assertCleanProse(out, `glued symbol ${input}`);
    assert.ok(out.includes(expected), `Expected "${out}" to contain "${expected}"`);
  }
});

test('9. normalizePaperProse & KeepingBraces variants smooth dictionary-colon method leads and preserve {F}/{G}/{R} tokens', () => {
  const raw = "如表 4-1 所示，Mann-WhitneyU 与 Cliff'sDelta结果显示：养老服务意愿显著提升（p=0.000），详见 {F1} 与 {G2}。";
  const kept = normalizePaperProseKeepingBraces(raw);
  assertCleanProse(kept, 'normalizePaperProseKeepingBraces');
  assert.match(kept, /采用 Mann-Whitney U 与 Cliff's δ 检验/u);
  assert.match(kept, /\{F1\}/u);
  assert.match(kept, /\{G2\}/u);

  const plainKept = normalizeAcademicPunctuationKeepingBraces('\u3010小结\u3011样本量 {F3} 达标（p=0.000）。');
  assertCleanProse(plainKept, 'normalizeAcademicPunctuationKeepingBraces');
  assert.match(plainKept, /\{F3\}/u);

  const proseStripped = normalizePaperProse('数据质量与核心机制核查结论：计算 Spearman 秩相关：ρ=0.52（p=0.000）。');
  assertCleanProse(proseStripped, 'normalizePaperProse');
  assert.doesNotMatch(proseStripped, /数据质量与核心机制核查结论：/u);
});

test('10. formatP, formatStat & formatCoefficient (lib/inference.ts) never emit p=0.000 or NaN and format decimals cleanly', () => {
  for (const tiny of [0, 1e-15, 0.00001, 0.0009]) {
    const formatted = formatP(tiny);
    assertCleanProse(formatted, `formatP(${tiny})`);
    assert.equal(formatted, 'p < .001');
  }
  const midP = formatP(0.0345);
  assertCleanProse(midP, 'formatP(0.0345)');
  assert.match(midP, /035/u);

  const negStat = formatStat(-2.3456);
  assert.equal(negStat, '-2.35');
  const negCoef = formatCoefficient(-0.4182);
  assert.equal(negCoef, '-.42');
  assert.doesNotMatch(formatStat(Number.NaN), /NaN/u);
});

test('11. formatCell (lib/report-tables.ts) formats tiny p-values as <0.001 and masks non-finite numbers cleanly', () => {
  assert.equal(formatCell(0, 'p值'), '<0.001');
  assert.equal(formatCell(0.00004, '显著性 p'), '<0.001');
  assert.equal(formatCell(0.0246, 'p'), '0.025');
  assert.equal(formatCell(68.46, '占比%'), '68.5');
  assert.equal(formatCell(Number.NaN, '均值'), '—');
  assert.equal(formatCell(Number.POSITIVE_INFINITY, '标准差'), '—');
  assert.equal(formatCell(null, '频数'), '—');
});

test('12. sanitizeAdvisorDisplayText strips ReAct, EpistemicGraph, DAG, 沙盒, 算子, SHA-256 & snap_* tokens cleanly', () => {
  const dirty = [
    '动态认知图谱演化 (record_pivot): 已通过 mutate_epistemic_graph 完成 ReAct 轨迹与 EpistemicGraph 有向图复核',
    '［证据 snap_01abcdef］受控算子在科研绘图沙盒核验所有 SHA-256 回执一致，living_mode 与 digital_literacy 关联稳健（n=412，p < 0.0001）。',
  ].join('；');
  const cleaned = sanitizeAdvisorDisplayText(dirty);
  assertCleanProse(cleaned, 'sanitizeAdvisorDisplayText');
  assert.doesNotMatch(cleaned, /snap_[0-9a-f]+|mutate_epistemic_graph|record_pivot|沙盒|算子|有向图|\bDAG\b|SHA-256/iu);
  assert.match(cleaned, /居住方式/u);
  assert.match(cleaned, /数字素养/u);
  assert.match(cleaned, /412/u);
});

test('13. sandboxSvgToDataUri & prepareSandboxSvgForArtifact reject empty or XSS vectors with pure Chinese errors', () => {
  for (const badSvg of [
    '',
    '   ',
    '<div>not an svg</div>',
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject>x</foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"/></svg>',
  ]) {
    assert.throws(
      () => sandboxSvgToDataUri(badSvg),
      (err) => {
        assert.ok(err instanceof Error);
        assertCleanProse(err.message, 'sandboxSvgToDataUri error');
        return /SVG/u.test(err.message);
      },
    );
  }
  const cleanSvg = prepareSandboxSvgForArtifact(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 100 60"><rect width="100" height="60" fill="none"/></svg>',
  );
  assert.match(cleanSvg, /^<svg\b/u);
  assert.doesNotMatch(cleanSvg, /\bversion=/u);
});

test('14. sanitizeTranscriptText & conversationMarkdown clean glued symbols, brackets, p=0.000 & XSS while keeping LaTeX math', () => {
  const raw = '\u3010检验汇报\u3011Mann-WhitneyU 与 Cronbachα 显示 p=0.000，<script>alert(1)</script> [恶意](javascript:alert(1))，公式 $\\beta_{1} = 0.38$。';
  const cleaned = sanitizeTranscriptText(raw);
  assertCleanProse(cleaned, 'sanitizeTranscriptText');
  assert.doesNotMatch(cleaned, /<script>|javascript:/iu);
  assert.equal(cleaned.includes('$\\beta_{1} = 0.38$'), true);

  const md = conversationMarkdown({
    id: 't1',
    title: '\u300c社区助餐调查\u300d讨论记录',
    updatedAt: '2026-11-26T10:00:00Z',
    messages: [
      { id: 'm1', role: 'user', text: raw },
      { id: 'm2', role: 'agent', turn: { lines: [[{ text: raw }]], cards: [] } },
    ],
  });
  assertCleanProse(md, 'conversationMarkdown');
  assert.doesNotMatch(md, /<script>|javascript:/iu);
});

test('15. sanitizeModelParagraph rewrites Q1..Q45, RQ1..RQ9, H1..H9, 3W1H, χ2 & raw figure refs while keeping {F}/{G}/{R}', () => {
  const raw = '（1）针对 RQ2 与 H3，基于 Q12 的 5级量表测量，χ2 检验（见图3-1与表4-2）表明服务可及性每提高 1 个单位，满意度提升 {F12}，行动路径遵循 3W1H 原则 {R2}。';
  const out = sanitizeModelParagraph(raw);
  assertCleanProse(out, 'sanitizeModelParagraph');
  assert.match(out, /研究问题二/u);
  assert.match(out, /假设三/u);
  assert.match(out, /题十二/u);
  assert.match(out, /五级量表/u);
  assert.match(out, /χ²/u);
  assert.match(out, /文中对应统计图/u);
  assert.match(out, /文中对应统计表/u);
  assert.match(out, /四维执行框架/u);
  assert.match(out, /\{F12\}/u);
  assert.match(out, /\{R2\}/u);
});

test('16. validateFullReportBase throws pure Chinese FullReportInputError messages across all guard branches', async () => {
  const validBase = { design: newQuestionnaire(), dataset: null, report: createEditorContent() };
  const cases = [
    () => validateFullReportBase(validBase, 'invalid_mode'),
    () => validateFullReportBase(undefined, 'plan'),
    () => validateFullReportBase(validBase, 'demonstration'),
    () => validateFullReportBase(validBase, 'empirical', { projectId: 'local', runId: 'r1', inputRevision: 'rev1' }),
    () => validateFullReportBase(validBase, 'empirical', { projectId: 'proj-real-1', runId: 'r1', inputRevision: 'rev1' }),
  ];

  for (const runCase of cases) {
    await assert.rejects(runCase, (err) => {
      assert.ok(err instanceof FullReportInputError);
      assertCleanProse(err.message, `FullReportInputError(${err.code})`);
      assert.ok(/[\u4e00-\u9fff]/u.test(err.message));
      return true;
    });
  }
});

test('17. buildAiDisclosureLines & formatAiDisclosureMarkdown produce pure Chinese compliance disclosures without jargon', () => {
  const content = createEditorContent();
  content.title = '社区养老助餐服务满意度实证调查';
  const unavailableLines = buildAiDisclosureLines({
    content,
    ledger: null,
    workflowReceipts: [],
  });
  assert.ok(unavailableLines.length > 0);
  for (const line of unavailableLines) assertCleanProse(line, 'aiDisclosure unavailable');

  const md = formatAiDisclosureMarkdown({
    content,
    projectId: 'proj-demo-1',
    generatedAt: '2026-11-26T12:00:00Z',
    ledger: null,
    workflowReceipts: [],
  });
  assertCleanProse(md, 'formatAiDisclosureMarkdown');
  assert.doesNotMatch(md, /大模型|提示词|\bQ\/A\b/u);
});

test('18. sanitizeTopicDisplayText & buildTopicFirstWeekPlan generate clean <=300-char Chinese fieldwork steps', () => {
  const cleaned = sanitizeTopicDisplayText('\u3010重点\u3011访谈\u300c社区食堂\u300d与\u300e老年助餐点\u300f {备注}');
  assertCleanProse(cleaned, 'sanitizeTopicDisplayText');
  assert.equal(cleaned, '重点访谈“社区食堂”与‘老年助餐点’ 备注');

  const steps = buildTopicFirstWeekPlan(
    {
      region: '330100',
      city: '杭州市',
      school: '',
      discipline: '统计学',
      teamSize: 4,
      days: 21,
      budgetYuan: 800,
      access: ['community'],
      domains: ['society'],
    },
    {
      id: 'p-elder-meal',
      domain: 'society',
      title: '社区助餐点可持续运营研究',
      question: '\u300c助餐补贴\u300d如何影响老年人复购率',
      population: '辖区 60 岁以上常住居民',
      decisionOwner: '街道养老服务办',
      decision: '优化菜品定价与配送时段',
      accessNeeds: ['community'],
      minimumEvidence: ['民政助餐点台账', '实地菜单价目表'],
      methods: ['分层抽样', '二元选择模型'],
      pitfalls: ['便利样本外推'],
    },
  );
  assert.equal(steps.length, 5);
  for (const step of steps) {
    assert.ok(step.length <= 300);
    assertCleanProse(step, 'buildTopicFirstWeekPlan step');
  }
});

test('19. normalizeIdentityTerms & rejectDuplicateJsonMembers throw pure Chinese errors on blind-review & JSON violations', () => {
  for (const badTerms of [
    'not-an-array',
    [123],
    Array.from({ length: 129 }, (_, i) => `词${i}`),
    ['校'.repeat(65)],
    Array.from({ length: 120 }, (_, i) => '校'.repeat(30) + i),
  ]) {
    assert.throws(
      () => normalizeIdentityTerms(badTerms),
      (err) => {
        assert.ok(err instanceof Error);
        assertCleanProse(err.message, 'normalizeIdentityTerms error');
        return true;
      },
    );
  }

  for (const badJson of [
    '{"a":1,"a":2}',
    '{"nested":{"k":true,"k":false}}',
    '{'.repeat(17) + '}'.repeat(17),
  ]) {
    assert.throws(
      () => rejectDuplicateJsonMembers(badJson),
      (err) => {
        assert.ok(err instanceof Error);
        assertCleanProse(err.message, 'rejectDuplicateJsonMembers error');
        return true;
      },
    );
  }
});

test('20. validatePreflightFile & parsePreflightReceipt emit pure Chinese errors on invalid formats, sizes & uncleaned receipts', () => {
  for (const badFile of [
    { name: '启用宏文稿.docm', size: 1024, arrayBuffer: async () => new ArrayBuffer(8) },
    { name: 'bad\u0000name.docx', size: 1024, arrayBuffer: async () => new ArrayBuffer(8) },
    { name: '空文件.docx', size: 0, arrayBuffer: async () => new ArrayBuffer(0) },
    { name: '超大文件.pdf', size: 25 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(8) },
  ]) {
    assert.throws(
      () => validatePreflightFile(badFile),
      (err) => {
        assert.ok(err instanceof Error);
        assertCleanProse(err.message, 'validatePreflightFile error');
        return true;
      },
    );
  }

  const expected = { name: '报告.docx', format: 'docx', bytes: 16, sha256: 'a'.repeat(64), termsHash: 'b'.repeat(64) };
  assert.throws(
    () => parsePreflightReceipt(JSON.stringify({ schema: 'submission-preflight/v1', scope: 'server-deep', ...expected }), expected),
    (err) => {
      assert.ok(err instanceof Error);
      assertCleanProse(err.message, 'parsePreflightReceipt error');
      return /清理/u.test(err.message);
    },
  );
});

test('21. smoothBodyMethodLead, sanitizeExportAltText & ensureXmlDescr clean method colons, hex tokens, and OOXML alt-text', () => {
  const smoothed = smoothBodyMethodLead('（1）Kruskal-Wallis H 检验：不同年龄组满意度存在显著差异。');
  assertCleanProse(smoothed, 'smoothBodyMethodLead');
  assert.equal(smoothed, '结合Kruskal-Wallis H 检验结果，不同年龄组满意度存在显著差异。');

  const alt = sanitizeExportAltText('\u3010图 4-1\u3011社区满意度分布 #0F766E () （）', '默认统计配图');
  assertCleanProse(alt, 'sanitizeExportAltText');
  assert.doesNotMatch(alt, /#[0-9A-Fa-f]{3,8}\b/u);

  const docxXml = ensureXmlDescr('<wp:docPr id="1" name="cover-image"/>', 'docx');
  assert.match(docxXml, /descr="调查研究报告封面"/u);
  assertCleanProse(docxXml, 'ensureXmlDescr docx');

  const pptxXml = ensureXmlDescr('<p:nvPicPr><p:cNvPr id="2" name="pic-1" descr="\u3010配图\u3011#123456"/></p:nvPicPr>', 'pptx');
  assert.match(pptxXml, /descr="配图"/u);
  assertCleanProse(pptxXml, 'ensureXmlDescr pptx');
});

test('22. deriveBlindSafeTeamName & sanitizeBlindSafeTeamName strip university, institute, and personal-name leaks', () => {
  const fromTopic = deriveBlindSafeTeamName('银发“智”守：浙江工商大学统计学院老年助餐满意度市场调查与统计分析报告');
  assertCleanProse(fromTopic, 'deriveBlindSafeTeamName');
  assert.doesNotMatch(fromTopic, /大学|学院|统计分析报告/u);
  assert.match(fromTopic, /调研队$/u);

  for (const candidate of [
    '参赛团队：某某财经大学统计与数据科学学院数智调研队',
    '张三',
    '\u3010测试数据\u3011模拟样本小分队',
    '',
  ]) {
    const safeName = sanitizeBlindSafeTeamName(candidate, '社区嵌入式养老供需匹配研究');
    assertCleanProse(safeName, `sanitizeBlindSafeTeamName(${candidate})`);
    assert.doesNotMatch(safeName, /大学|学院|张三|测试|模拟/u);
    assert.ok(safeName.length >= 3);
  }
});

test('23. cleanChineseChartLabel strips variable prefixes & code parens while niceLogBounds throws pure Chinese error', () => {
  const cleaned = cleanChineseChartLabel('[Q14_trust] Q14_trust_score: 社区服务信任度 (trust_score) & 复购意愿...');
  assertCleanProse(cleaned, 'cleanChineseChartLabel');
  assert.equal(cleaned, '社区服务信任度与复购意愿');

  assert.throws(
    () => niceLogBounds(0, 100),
    (err) => {
      assert.ok(err instanceof Error);
      assertCleanProse(err.message, 'niceLogBounds error');
      assert.equal(err.message, '对数轴需要正的取值范围。');
      return true;
    },
  );
});

test('24. hostedRequest & errorMessage (components/hosted/api-client.ts) enforce pure Chinese boundary and receipt errors', async () => {
  await assert.rejects(() => hostedRequest('https://attacker.example/api/projects'), (err) => {
    assertCleanProse(err.message, 'hostedRequest external path');
    return err.message === '不支持的接口。';
  });
  await assert.rejects(() => hostedRequest('/api/projects', { maxBytes: 0 }), (err) => {
    assertCleanProse(err.message, 'hostedRequest maxBytes');
    return /上限无效/u.test(err.message);
  });
  await assert.rejects(() => hostedRequest('/api/projects', { timeoutMs: 999_999 }), (err) => {
    assertCleanProse(err.message, 'hostedRequest timeoutMs');
    return /上限无效/u.test(err.message);
  });

  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('{"dup":1,"dup":2}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    await assert.rejects(() => hostedRequest('/api/projects'), (err) => {
      assertCleanProse(err.message, 'hostedRequest duplicate JSON receipt');
      return err.code === 'invalid_server_receipt';
    });
  } finally {
    globalThis.fetch = prevFetch;
  }

  assertCleanProse(errorMessage('raw non-error value'), 'errorMessage fallback');
});

test('25. describeDesign & designEstimate (lib/sampling-variance.ts) throw pure Chinese errors on degenerate survey designs', () => {
  const badScenarios = [
    () => describeDesign([{ y: 1, w: 1, stratum: 'S1', psu: 'P1' }]),
    () => describeDesign([{ y: Number.NaN, w: 1, stratum: 'S1', psu: 'P1' }, { y: 2, w: 1, stratum: 'S1', psu: 'P2' }]),
    () => describeDesign([{ y: 1, w: 0, stratum: 'S1', psu: 'P1' }, { y: 2, w: 1, stratum: 'S1', psu: 'P2' }]),
    () => describeDesign([{ y: 1, w: 1, stratum: '城东街道', psu: 'P1' }, { y: 2, w: 1, stratum: '城东街道', psu: 'P1' }]),
    () => designEstimate(
      [
        { y: 10, w: 1, stratum: 'S1', psu: 'P1' },
        { y: 12, w: 1, stratum: 'S1', psu: 'P2' },
        { y: 14, w: 1, stratum: 'S1', psu: 'P3' },
      ],
      { statistic: 'mean', confidence: 0.95, method: 'brr' },
    ),
  ];

  for (const fn of badScenarios) {
    assert.throws(fn, (err) => {
      assert.ok(err instanceof Error);
      assertCleanProse(err.message, 'sampling-variance error');
      return true;
    });
  }
});

test('26. parseReferences, formatReference & referenceProblems (lib/references.ts) produce pure Chinese GB/T 7714 diagnostics', () => {
  const incomplete = emptyReference('EB/OL');
  incomplete.url = 'ftp://bad link';
  incomplete.accessed = '2026/11/26';
  const problems = referenceProblems(incomplete);
  assert.ok(problems.length >= 3);
  for (const p of problems) assertCleanProse(p, 'referenceProblems');

  const valid = emptyReference('J');
  valid.id = 'ref-1';
  valid.authors = ['李明', '王芳', '陈晨', '赵雪'];
  valid.title = '城市社区嵌入式养老服务需求层次调查';
  valid.source = '统计研究';
  valid.year = '2025';
  valid.volume = '42';
  valid.issue = '3';
  valid.pages = '45-58';
  const formatted = formatReference(valid);
  assertCleanProse(formatted, 'formatReference');
  assert.match(formatted, /等\./u);

  assert.throws(() => parseReferences([{ ...valid, verification: 'hacked' }]), (err) => {
    assertCleanProse(err.message, 'parseReferences error');
    return /核验状态/u.test(err.message);
  });
});

test('27. reviewDefenseDraft & allocatePitch (lib/defense-training.ts) emit de-technicalized Chinese coaching & timing errors', () => {
  const review = reviewDefenseDraft({
    ...EMPTY_DEFENSE_DRAFT,
    answer: '本研究信度与代表性良好，R² 较高。',
    evidenceState: 'proposed',
  });
  assert.equal(review.verified, false);
  assert.ok(review.warnings.length >= 3);
  for (const w of review.warnings) {
    assertCleanProse(w, 'reviewDefenseDraft warning');
    assert.doesNotMatch(w, /\bQ\/A\b|提示词|大模型/u);
  }

  for (const badArgs of [
    [60, 10, [12, 18, 40, 24, 6]],
    [300, 10, [0, 18, 40, 24, 6]],
  ]) {
    assert.throws(
      () => allocatePitch(badArgs[0], badArgs[1], badArgs[2]),
      (err) => {
        assertCleanProse(err.message, 'allocatePitch error');
        return true;
      },
    );
  }
});

test('28. formatSlideInlineMath (lib/report-storyboard.ts) renders clean Unicode slide math with zero raw TeX or p=0.000', () => {
  const raw = '模型整体显著（$\\chi^{2} = 24.6, p < 0.001$），决定系数 $R^{2} = 0.618$，信度 $\\alpha = 0.892$，均值 $\\bar{x} \\pm s = 4.12 \\pm 0.63$。';
  const out = formatSlideInlineMath(raw);
  assertCleanProse(out, 'formatSlideInlineMath');
  assert.doesNotMatch(out, /\$|\\chi|\\alpha|\\bar|\\pm/u);
  assert.match(out, /χ² = 24\.6/u);
  assert.match(out, /p < 0\.001/u);
  assert.match(out, /R² = 0\.618/u);
  assert.match(out, /α = 0\.892/u);
});
