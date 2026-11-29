import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createLatexReport } from '../lib/latex-report.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import { evidenceSection } from '../lib/research-flow.ts';
import { CHART_CATALOG, renderChartPreviewSvg } from '../lib/resource-library/chart-catalog.ts';
import { DIAGRAM_CATALOG, renderDiagramPreviewSvg } from '../lib/resource-library/diagram-catalog.ts';
import { TABLE_CATALOG, renderTablePreviewSvg } from '../lib/resource-library/table-catalog.ts';
import {
  VISUAL_CATALOG,
  VISUAL_FILTER_LABELS,
  renderPaletteBoardSvg,
  renderVisualSpecSvg,
} from '../lib/resource-library/visual-catalog.ts';
import {
  normalizeAcademicPunctuation,
  normalizeAcademicPunctuationKeepingBraces,
  normalizePaperProse,
  normalizePaperProseKeepingBraces,
} from '../lib/typography.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN_BRACKETS_RE = /[【】「」『』]/u;
const WAVE34_BANNED_EYEBROW_PATTERNS = [
  { name: 'VERSION-BOUND CHECK', re: /\bVERSION-BOUND\s+CHECK\b/iu },
  { name: 'ANALYSIS PLAN', re: /\bANALYSIS\s+PLAN\b/iu },
  { name: 'FIGURE STUDIO', re: /\bFIGURE\s+STUDIO\b/iu },
  { name: 'PLATFORM INTERPRETATION', re: /\bPLATFORM\s+INTERPRETATION\b/iu },
  { name: 'QUALITY CONTROL', re: /\bQUALITY\s+CONTROL\b/iu },
  { name: 'RESPONSE UNIVERSE', re: /\bRESPONSE\s+UNIVERSE\b/iu },
  { name: 'DESIGN HISTORY', re: /\bDESIGN\s+HISTORY\b/iu },
  { name: 'READ BEFORE RESTORE', re: /\bREAD\s+BEFORE\s+RESTORE\b/iu },
  { name: 'PROJECT FIGURES', re: /\bPROJECT\s+FIGURES\b/iu },
  { name: 'KNOWLEDGE PRACTICE', re: /\bKNOWLEDGE\s+PRACTICE\b/iu },
  { name: 'SAMPLING DESIGN', re: /\bSAMPLING\s+DESIGN\b/iu },
  { name: 'RESEARCH DIRECTION', re: /\bRESEARCH\s+DIRECTION\b/iu },
  { name: '01 / RESEARCH BRIEF', re: /01\s*\/\s*RESEARCH\s+BRIEF/iu },
  { name: 'A CLEAR NEXT STEP', re: /\bA\s+CLEAR\s+NEXT\s+STEP\b/iu },
  { name: '03 / FIELD VALIDATION', re: /03\s*\/\s*FIELD\s+VALIDATION/iu },
  { name: 'Evidence playground', re: /\bEvidence\s+playground\b/iu },
];

const WAVE35_BANNED_ARROW_EYEBROW_PATTERNS = [
  {
    name: 'QUESTION → VARIABLE → EVIDENCE',
    re: /\bQUESTION\s*(?:→|->)\s*VARIABLE\s*(?:→|->)\s*EVIDENCE\b/iu,
  },
  {
    name: 'QUESTIONNAIRE → PLATFORM',
    re: /\bQUESTIONNAIRE\s*(?:→|->)\s*PLATFORM\b/iu,
  },
  {
    name: 'DESIGN → FIELDWORK',
    re: /\bDESIGN\s*(?:→|->)\s*FIELDWORK\b/iu,
  },
  {
    name: 'EVI-X STUDIO · VECTOR ASSET',
    re: /EVI-X\s+STUDIO\s*[·•]\s*VECTOR\s+ASSET/iu,
  },
];

const CORE_PRIVATE_JARGON_PATTERNS = [
  { name: 'ReAct', re: /\bReAct\b/u },
  { name: 'EpistemicGraph', re: /\bEpistemicGraph\b/u },
  { name: '有向图', re: /有向图/u },
  { name: '算子', re: /算子/u },
  { name: '沙盒', re: /沙盒/u },
  { name: 'BYOK', re: /\bBYOK\b/iu },
  { name: 'Bento', re: /\bBento\b/iu },
  { name: 'Atypica', re: /\bAtypica\b/iu },
  { name: '本地开发密钥', re: /本地开发密钥/u },
  { name: '自定义模型ID', re: /自定义模型\s*ID/iu },
  { name: '去AI味', re: /去\s*AI\s*味/iu },
  { name: '离线演示引擎', re: /离线演示引擎/u },
  { name: 'FILE CHECK', re: /\bFILE\s+CHECK\b/iu },
  { name: 'EVI-X / EXAMPLE PROJECT', re: /EVI-X\s*\/\s*EXAMPLE\s+PROJECT/iu },
  { name: 'CASE STUDY / EVIDENCE ATLAS', re: /CASE\s+STUDY\s*\/\s*EVIDENCE\s+ATLAS/iu },
  { name: 'PENROSE MIRROR ROOM', re: /PENROSE\s+MIRROR\s+ROOM/iu },
  { name: '矢量卡片兜底', re: /矢量卡片兜底/u },
  { name: '保存回调', re: /保存回调/u },
  { name: '并使用我的 API 额度', re: /并使用我的\s*API\s*额度/iu },
  ...WAVE34_BANNED_EYEBROW_PATTERNS,
  ...WAVE35_BANNED_ARROW_EYEBROW_PATTERNS,
];

const REPO_WIDE_TSX_DE_TECH_PATTERNS = [
  { name: 'Q/A', re: /\bQ\/A\b/u },
  { name: '提示词', re: /提示词/u },
  { name: '大模型', re: /大模型/u },
  { name: '节点拓扑', re: /节点拓扑/u },
  { name: 'DAG', re: /\bDAG\b/u },
  ...CORE_PRIVATE_JARGON_PATTERNS,
];

const NON_USER_FACING_JSX_ATTRS = new Set([
  'className',
  'd',
  'viewBox',
  'stroke',
  'fill',
  'points',
  'transform',
  'clipPath',
  'mask',
  'filter',
  'id',
  'htmlFor',
  'name',
  'href',
  'src',
]);

const INTENTIONAL_SENTINEL_STRING_PATTERNS = [
  /^【教学模拟数据[^】]*】?$/u,
  /^写作提示】$/u,
];

const CORE_UI_FILES = [
  'app/layout.tsx',
  'app/page.tsx',
  'components/agent/AgentShell.tsx',
  'components/agent/MirrorRoom.tsx',
  'components/agent/Sidebar.tsx',
  'components/agent/GlobalAgentDock.tsx',
  'components/agent/WorkflowExecutionPanel.tsx',
  'components/agent/ReportWorkspace.tsx',
  'components/agent/studios/StudioPanel.tsx',
  'components/agent/studios/QuickSurveyStudio.tsx',
  'components/agent/studios/ImageWorkshopStudio.tsx',
  'components/agent/studios/ResourceLibraryStudio.tsx',
  'components/agent/studios/CrossRefStudio.tsx',
  'components/editors/OnlyOfficeEditor.tsx',
  'components/editors/OfficeFileLibrary.tsx',
  'components/editors/AppendixHelper.tsx',
  'components/figures/report-workstation/ReportWorkstation.tsx',
  'components/hosted/HostedProject.tsx',
  'components/knowledge/KnowledgeProvider.tsx',
  'components/knowledge/KnowledgeDrawerPortal.tsx',
  'components/preflight/SubmissionPreflight.tsx',
  'components/landing/CaseEvidence.tsx',
  'components/landing/LandingDemo.tsx',
  'components/landing/LandingPage.tsx',
  'components/landing/CorpusObservatory.tsx',
  'components/silicon/SiliconLab.tsx',
  'components/silicon/RunConsole.tsx',
  'components/design/QuestionnaireReview.tsx',
  'components/design/QuestionnaireLibrary.tsx',
  'components/analysis/AnalysisRecipeBoard.tsx',
  'components/analysis/ChartStudio.tsx',
  'components/analysis/PlatformMappingPanel.tsx',
  'components/analysis/QualityPanel.tsx',
  'components/analysis/RoutingAudit.tsx',
  'components/editors/ReportFigureStudio.tsx',
  'components/exam/NetExamStudio.tsx',
  'components/sampling/SamplingDesigner.tsx',
  'components/hosted/HostedTopic.tsx',
  'components/analysis/QuestionnaireMapping.tsx',
  'components/design/QuestionnairePlatformExport.tsx',
  'components/survey/SurveyCollection.tsx',
  'components/silicon/SurveySetup.tsx',
];

function discoverAllRepoTsxFiles() {
  const found = [];
  function walk(absDir) {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
        found.push(path.relative(FRONTEND_ROOT, fullPath).replace(/\\/gu, '/'));
      }
    }
  }
  walk(path.join(FRONTEND_ROOT, 'app'));
  walk(path.join(FRONTEND_ROOT, 'components'));
  return found.sort();
}

function isNonUserFacingTsxStringNode(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) {
    return parent.moduleSpecifier === node;
  }
  if (ts.isLiteralTypeNode(parent)) {
    return true;
  }
  if (ts.isCallExpression(parent)) {
    if (
      parent.arguments[0] === node &&
      (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(parent.expression) &&
          (parent.expression.text === 'require' || parent.expression.text === 'RegExp')))
    ) {
      return true;
    }
    if (
      ts.isPropertyAccessExpression(parent.expression) &&
      (parent.expression.name.text === 'replace' || parent.expression.name.text === 'replaceAll') &&
      parent.arguments[0] === node
    ) {
      return true;
    }
  }
  if (ts.isNewExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === 'RegExp') {
    return true;
  }
  if (ts.isJsxAttribute(parent) && NON_USER_FACING_JSX_ATTRS.has(parent.name.getText())) {
    return true;
  }
  return false;
}

function scanTsxSourceForUiLeaks(filename, sourceText, patterns = REPO_WIDE_TSX_DE_TECH_PATTERNS) {
  const sf = ts.createSourceFile(filename, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const bracketHits = [];
  const jargonHits = [];
  let textNodesChecked = 0;

  function inspectText(node, rawText) {
    if (!rawText) return;
    textNodesChecked += 1;
    if (INTENTIONAL_SENTINEL_STRING_PATTERNS.some((re) => re.test(rawText.trim()))) {
      return;
    }
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const snippet = rawText.replace(/\s+/gu, ' ').trim().slice(0, 80);
    if (FORBIDDEN_BRACKETS_RE.test(rawText)) {
      bracketHits.push(`${filename}:${line} -> ${snippet}`);
    }
    for (const { name, re } of patterns) {
      if (re.test(rawText)) {
        jargonHits.push(`${filename}:${line} [${name}] -> ${snippet}`);
      }
    }
  }

  function visit(node) {
    // Skip regex literals (including the 2 intentional simulation/writing-hint sentinel regexes and sanitizer patterns).
    if (ts.isRegularExpressionLiteral(node)) return;
    if (ts.isJsxText(node)) {
      inspectText(node, node.text);
    } else if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      !isNonUserFacingTsxStringNode(node)
    ) {
      inspectText(node, node.text);
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      inspectText(node, node.text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { bracketHits, jargonHits, textNodesChecked };
}

function stripMathSegments(text) {
  return text.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/gu, '');
}

test('typography & provenance guard: sanitizes brackets, non-math braces, p=0.0, and method colons while preserving $...$ math and simulation sentinel', () => {
  const dirtyAcademic =
    '【核心实证发现】受访者对「智能健康手环」与『远程守护』在{情境}下的态度显著分化（rho = 0.418, p = 0.000, Cliff\'s Delta = 0.34），且满足 $H(2) = 75.56, \\mathrm{KMO} = 0.825$ 与 $$\\hat{\\beta}_{1} = \\frac{\\sum_{i=1}^{n} x_i y_i}{\\sum_{i=1}^{n} x_i^2}$$。';
  const cleanedPlain = normalizeAcademicPunctuation(dirtyAcademic);

  assert.doesNotMatch(cleanedPlain, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(stripMathSegments(cleanedPlain), /[{}]/u);
  assert.match(cleanedPlain, /“智能健康手环”/u);
  assert.match(cleanedPlain, /“远程守护”/u);
  assert.match(cleanedPlain, /ρ=\s*0\.418/u);
  assert.match(cleanedPlain, /p 值按原精度显示为 0\.000/u);
  assert.match(cleanedPlain, /Cliff's δ = 0\.34/u);
  assert.ok(cleanedPlain.includes('$H(2) = 75.56, \\mathrm{KMO} = 0.825$'));
  assert.ok(cleanedPlain.includes('$$\\hat{\\beta}_{1} = \\frac{\\sum_{i=1}^{n} x_i y_i}{\\sum_{i=1}^{n} x_i^2}$$'));
  assert.equal(normalizeAcademicPunctuation('检验得 p = 0.004，未触发零截断。'), '检验得 p = 0.004，未触发零截断。');

  const dirtyProse = [
    '【Spearman 秩相关稳健矩阵】两核心维度呈稳健正相关（rho=0.52, p=0.0）。',
    '如表 5-2 所示，Mann-Whitney U 与 Cliff\'s Delta结果显示：高频组评分更高（适用边界：横截面调查样本）。',
    '数据质量与核心机制核查结论：经四步筛查后保留有效样本 610 份。统计修正要点：稳健标准误校准。',
  ].join('\n');
  const cleanedProse = normalizePaperProse(dirtyProse);

  assert.doesNotMatch(cleanedProse, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(cleanedProse, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu);
  assert.doesNotMatch(cleanedProse, /\brho\s*=/iu);
  assert.match(cleanedProse, /采用 Spearman 秩相关稳健矩阵 检验，/u);
  assert.match(cleanedProse, /采用 Mann-Whitney U 与 Cliff's δ 检验，/u);
  assert.match(cleanedProse, /本次核查经四步筛查后保留有效样本 610 份/u);
  assert.match(cleanedProse, /需要说明的是，横截面调查样本/u);

  const keptPlain = normalizeAcademicPunctuationKeepingBraces('「测试」{F1} 与 $\\alpha_{1}$');
  const keptProse = normalizePaperProseKeepingBraces('Spearman 秩相关稳健矩阵：「测试」{G1}');
  assert.equal(keptPlain, '“测试”{F1} 与 $\\alpha_{1}$');
  assert.match(keptProse, /“测试”\{G1\}/u);

  assert.match(SIMULATED_MARK, /^【教学模拟数据/u);
  const baseAggregate = {
    version: 1,
    sourceHash: 'a'.repeat(64),
    question: '样本渠道分布如何？',
    variables: ['渠道'],
    missingCodes: [],
    total: 20,
    n: 20,
    calculation: { method: 'frequency', counts: [12, 8], column: 0 },
  };
  const simEvidence = evidenceSection({ ...baseAggregate, classification: 'simulated' }, 'guard-sim');
  const userEvidence = evidenceSection({ ...baseAggregate, classification: 'user_provided' }, 'guard-user');
  assert.match(simEvidence.body, /【教学模拟数据/u, 'simulated evidence must preserve /【教学模拟数据/ sentinel');
  assert.doesNotMatch(
    simEvidence.body.replace(/【教学模拟数据[^】]*】/gu, ''),
    FORBIDDEN_BRACKETS_RE,
  );
  assert.doesNotMatch(userEvidence.body, FORBIDDEN_BRACKETS_RE);
});

test('core UI AST guard: zero visible forbidden brackets and zero private engineering jargon across shell, studios, and landing views', () => {
  const syntheticCheck = scanTsxSourceForUiLeaks(
    'synthetic.tsx',
    [
      "import dynamic from 'next/dynamic';",
      "const View = dynamic(() => import('@/components/silicon/AtypicaLiveTheater'));",
      'export function Bad() { return <div title="ReAct 算子">【违规】「引号」</div>; }',
    ].join('\n'),
  );
  assert.equal(syntheticCheck.bracketHits.length, 1, 'AST scanner must detect JSX bracket leaks');
  assert.equal(syntheticCheck.jargonHits.length, 2, 'AST scanner must detect prop jargon while ignoring import() paths');

  for (const relPath of CORE_UI_FILES) {
    const fullUrl = new URL(`../${relPath}`, import.meta.url);
    const sourceText = fs.readFileSync(fullUrl, 'utf8');
    const { bracketHits, jargonHits } = scanTsxSourceForUiLeaks(relPath, sourceText);
    assert.deepEqual(bracketHits, [], `Forbidden brackets found in ${relPath}`);
    assert.deepEqual(jargonHits, [], `Private tech jargon found in ${relPath}`);
  }
});

test('repo-wide 100% .tsx AST auto-discovery guard: zero Q/A, zero 提示词/大模型, zero English engineering eyebrows, zero private jargon, and zero forbidden brackets across all 215+ app/ and components/ TSX files', () => {
  // 1. Verify safe technical contexts (imports, RegExp constructors, .replace search args, SVG attrs, and the 2 sentinel regexes) produce zero false positives.
  const allowedSynthetic = scanTsxSourceForUiLeaks(
    'allowed-synthetic.tsx',
    [
      "import { BentoHelper } from '@/components/silicon/AtypicaLiveTheater';",
      "export { BentoHelper } from '@/components/silicon/AtypicaLiveTheater';",
      "type InternalKind = 'BYOK' | 'Q/A';",
      "const stripRe = new RegExp('[【】「」『』]', 'gu');",
      "const stripRe2 = RegExp('提示词|大模型', 'u');",
      "const sanitize = (raw: string) => raw.replace('【旧标签】', '“新标签”').replaceAll('大模型', '文本生成工具');",
      "const isSimSentinel = (line: string) => /^【教学模拟数据[^】]*】$/u.test(line) || /写作提示】/u.test(line);",
      'export function SafeIcon() {',
      '  return <svg className="bento-Atypica" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 6 18 18" /></svg>;',
      '}',
    ].join('\n'),
  );
  assert.deepEqual(allowedSynthetic.bracketHits, [], 'Safe technical AST positions must not trigger bracket false positives');
  assert.deepEqual(allowedSynthetic.jargonHits, [], 'Safe technical AST positions must not trigger jargon false positives');

  // 2. Verify Q/A, 提示词, 大模型, English engineering eyebrows, private jargon, and forbidden brackets are caught across JsxText, props, constants, templates, and .replace output args.
  const dirtySynthetic = scanTsxSourceForUiLeaks(
    'dirty-synthetic.tsx',
    [
      "const BAD_TAG = `ANATOMY · Q/A`;",
      "const badReplace = (s: string) => s.replace('plain', '「替换泄漏」');",
      'export function DirtyView({ step }: { step: number }) {',
      '  const msg = `第 ${step} 步解析视觉提示词与有向图`;',
      '  return <section aria-label={msg}><span className="eyebrow">VERSION-BOUND CHECK</span><p>ANALYSIS PLAN · PROJECT FIGURES</p><input placeholder="如：某大模型 4.0" /><span>【待办】Q/A 问答待命</span></section>;',
      '}',
    ].join('\n'),
  );
  assert.equal(dirtySynthetic.bracketHits.length, 2, 'AST scanner must catch brackets in .replace replacement and JsxText');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[Q/A]')), 'AST scanner must catch Q/A');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[提示词]')), 'AST scanner must catch 提示词');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[大模型]')), 'AST scanner must catch 大模型');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[有向图]')), 'AST scanner must catch 有向图');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[VERSION-BOUND CHECK]')), 'AST scanner must catch VERSION-BOUND CHECK');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[ANALYSIS PLAN]')), 'AST scanner must catch ANALYSIS PLAN');
  assert.ok(dirtySynthetic.jargonHits.some((hit) => hit.includes('[PROJECT FIGURES]')), 'AST scanner must catch PROJECT FIGURES');

  // 3. Auto-discover 100% of .tsx files under apps/frontend/app/ and apps/frontend/components/ (>= 215 files).
  const allTsxFiles = discoverAllRepoTsxFiles();
  assert.ok(
    allTsxFiles.length >= 215,
    `Expected >= 215 auto-discovered .tsx files across app/ and components/, got ${allTsxFiles.length}`,
  );
  assert.ok(allTsxFiles.includes('app/layout.tsx'));
  assert.ok(allTsxFiles.includes('app/global-error.tsx'));
  assert.ok(allTsxFiles.includes('components/knowledge/KnowledgeDrawerPortal.tsx'));
  assert.ok(allTsxFiles.includes('components/figures/report-workstation/ReportWorkstation.tsx'));
  assert.ok(allTsxFiles.includes('components/editors/AppendixHelper.tsx'));
  assert.ok(allTsxFiles.includes('components/design/QuestionnaireReview.tsx'));
  assert.ok(allTsxFiles.includes('components/design/QuestionnaireLibrary.tsx'));
  assert.ok(allTsxFiles.includes('components/analysis/AnalysisRecipeBoard.tsx'));
  assert.ok(allTsxFiles.includes('components/editors/ReportFigureStudio.tsx'));
  assert.ok(allTsxFiles.includes('components/sampling/SamplingDesigner.tsx'));
  assert.ok(allTsxFiles.includes('components/hosted/HostedTopic.tsx'));

  const repoBracketViolations = [];
  const repoJargonViolations = [];
  let totalAstTextNodes = 0;

  for (const relPath of allTsxFiles) {
    const absPath = path.join(FRONTEND_ROOT, relPath);
    const sourceText = fs.readFileSync(absPath, 'utf8');
    const { bracketHits, jargonHits, textNodesChecked } = scanTsxSourceForUiLeaks(
      relPath,
      sourceText,
      REPO_WIDE_TSX_DE_TECH_PATTERNS,
    );
    totalAstTextNodes += textNodesChecked;
    repoBracketViolations.push(...bracketHits);
    repoJargonViolations.push(...jargonHits);
  }

  assert.ok(
    totalAstTextNodes >= 10000,
    `Expected >= 10000 AST text/literal nodes audited across ${allTsxFiles.length} .tsx files, got ${totalAstTextNodes}`,
  );
  assert.deepEqual(
    repoBracketViolations,
    [],
    `Forbidden brackets [【】「」『』] found in .tsx components:\n${repoBracketViolations.join('\n')}`,
  );
  assert.deepEqual(
    repoJargonViolations,
    [],
    `Technical jargon / Q/A / 提示词 / 大模型 found in .tsx components:\n${repoJargonViolations.join('\n')}`,
  );
});

test('rich-study report guard: cross-domain generated reports have zero forbidden brackets, zero non-math braces, zero p=0.000/rho=, and zero dictionary-colon paragraph leads', async () => {
  const topics = [
    '城市老年人智能健康监测设备采纳意愿与家庭代际数字反哺机制',
    '县域特色农产品品牌溢价与消费复购意愿',
  ];

  for (const topic of topics) {
    const pack = await buildRichDemoPack(topic);
    const { report } = pack;
    assert.ok(report.report.length >= 20, `Expected full multi-chapter report for ${topic}`);

    for (const headerText of [report.title, report.subtitle ?? '']) {
      assert.doesNotMatch(headerText, FORBIDDEN_BRACKETS_RE, `Bracket residue in report header: ${headerText}`);
      assert.doesNotMatch(stripMathSegments(headerText), /[{}]/u, `Non-math braces in report header: ${headerText}`);
    }

    for (const sec of report.report) {
      assert.doesNotMatch(sec.title, FORBIDDEN_BRACKETS_RE, `Bracket residue in section title: ${sec.title}`);
      const bodyWithoutSentinel = (sec.body ?? '').replace(/【教学模拟数据[^】]*】/gu, '');
      assert.doesNotMatch(bodyWithoutSentinel, FORBIDDEN_BRACKETS_RE, `Bracket residue in section ${sec.title}`);
      assert.doesNotMatch(
        stripMathSegments(bodyWithoutSentinel),
        /[{}]/u,
        `Non-math literal braces in section ${sec.title}`,
      );
      assert.doesNotMatch(
        bodyWithoutSentinel,
        /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu,
        `Unbounded zero p-value in section ${sec.title}`,
      );
      assert.doesNotMatch(bodyWithoutSentinel, /\brho\s*=/iu, `Bare ASCII rho= in section ${sec.title}`);

      for (const paragraph of bodyWithoutSentinel.split(/\r?\n+/u)) {
        const trimmed = paragraph.trim();
        if (!trimmed || /^注[：:]/u.test(trimmed) || /^关键词[：:]/u.test(trimmed) || /^\[\[.*\]\]$/u.test(trimmed)) {
          continue;
        }
        assert.doesNotMatch(
          trimmed,
          /^[\u4e00-\u9fa5A-Za-z0-9]{1,10}[：:]/u,
          `Dictionary-colon paragraph opening in ${sec.title}: ${trimmed.slice(0, 60)}`,
        );
      }

      for (const block of sec.blocks ?? []) {
        const blockTexts = [
          block.title ?? '',
          block.caption ?? '',
          block.note ?? '',
          ...(block.table ? [...block.table.headers, ...block.table.rows.flat()] : []),
        ];
        for (const cell of blockTexts) {
          const cleanCell = String(cell).replace(/【教学模拟数据[^】]*】/gu, '');
          assert.doesNotMatch(cleanCell, FORBIDDEN_BRACKETS_RE, `Bracket residue in exhibit of ${sec.title}: ${cell}`);
          assert.doesNotMatch(
            stripMathSegments(cleanCell),
            /[{}]/u,
            `Non-math braces in exhibit of ${sec.title}: ${cell}`,
          );
          assert.doesNotMatch(
            cleanCell,
            /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu,
            `Unbounded zero p-value in exhibit of ${sec.title}: ${cell}`,
          );
        }
      }
    }

    const latex = await createLatexReport(report);
    assert.doesNotMatch(
      latex.body.replace(/【教学模拟数据[^】]*】/gu, ''),
      FORBIDDEN_BRACKETS_RE,
      `Bracket residue in exported LaTeX for ${topic}`,
    );
  }
});

test('resource-library 503-item catalog guard: all text fields and preview SVGs across chart, table, diagram, and visual catalogs stay 100% clean', () => {
  const catalogJargonRe = /\b(?:ReAct|EpistemicGraph)\b|算子|沙盒|大模型/u;
  const zeroPRe = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
  const bareRhoRe = /\brho\s*=/iu;

  function collectCatalogViolations(value, path, out) {
    if (typeof value === 'string') {
      out.stringsChecked += 1;
      if (FORBIDDEN_BRACKETS_RE.test(value)) out.issues.push(`${path} [bracket]: ${value.slice(0, 80)}`);
      if (/[{}]/u.test(stripMathSegments(value))) out.issues.push(`${path} [brace]: ${value.slice(0, 80)}`);
      if (catalogJargonRe.test(value)) out.issues.push(`${path} [jargon]: ${value.slice(0, 80)}`);
      if (zeroPRe.test(value)) out.issues.push(`${path} [p=0.0]: ${value.slice(0, 80)}`);
      if (bareRhoRe.test(value)) out.issues.push(`${path} [rho=]: ${value.slice(0, 80)}`);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((entry, idx) => collectCatalogViolations(entry, `${path}[${idx}]`, out));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) {
        collectCatalogViolations(entry, `${path}.${key}`, out);
      }
    }
  }

  const probe = { stringsChecked: 0, issues: [] };
  collectCatalogViolations(
    { title: '「测试」', note: '算子与大模型（rho = 0.31, p = 0.000）', formula: '$\\alpha_{1} = 0.85$' },
    'probe',
    probe,
  );
  assert.equal(probe.issues.length, 4, 'Catalog guard helper must flag bracket, jargon, p=0.000, and rho= while sparing $...$ math braces');

  const catalogSuites = [
    ['chart-catalog', CHART_CATALOG],
    ['table-catalog', TABLE_CATALOG],
    ['diagram-catalog', DIAGRAM_CATALOG],
    ['visual-catalog', VISUAL_CATALOG],
  ];

  const totalCatalogItems = catalogSuites.reduce((sum, [, items]) => sum + items.length, 0);
  assert.ok(totalCatalogItems >= 503, `Expected >=503 catalog entries, got ${totalCatalogItems}`);

  const audit = { stringsChecked: 0, issues: [] };
  for (const [suiteName, items] of catalogSuites) {
    items.forEach((item, idx) => {
      collectCatalogViolations(item, `${suiteName}[${idx}:${item.id}]`, audit);
    });
  }
  collectCatalogViolations(VISUAL_FILTER_LABELS, 'visual-catalog.VISUAL_FILTER_LABELS', audit);

  assert.ok(audit.stringsChecked >= 14000, `Expected >=14000 catalog text fields audited, got ${audit.stringsChecked}`);
  assert.deepEqual(audit.issues, []);

  const svgIssues = [];
  const checkSvg = (label, svg) => {
    if (FORBIDDEN_BRACKETS_RE.test(svg)) svgIssues.push(`${label} [bracket]`);
    if (catalogJargonRe.test(svg)) svgIssues.push(`${label} [jargon]`);
    if (zeroPRe.test(svg)) svgIssues.push(`${label} [p=0.0]`);
    if (bareRhoRe.test(svg)) svgIssues.push(`${label} [rho=]`);
  };

  for (const ch of CHART_CATALOG) checkSvg(`chart:${ch.id}`, renderChartPreviewSvg(ch, '#0F766E'));
  for (const tb of TABLE_CATALOG) checkSvg(`table:${tb.id}`, renderTablePreviewSvg(tb, '#0F766E'));
  for (const dg of DIAGRAM_CATALOG) checkSvg(`diagram:${dg.id}`, renderDiagramPreviewSvg(dg, '#0F766E'));
  for (const vs of VISUAL_CATALOG) {
    checkSvg(`visual:${vs.id}`, vs.kind === 'palette_board' ? renderPaletteBoardSvg(vs) : renderVisualSpecSvg(vs));
  }
  assert.deepEqual(svgIssues, []);
});

test('Wave 34 English engineering eyebrow AST lock: all 16 banned eyebrow patterns trigger AST detection and all 12 localized TSX components preserve Chinese academic headings', () => {
  assert.equal(WAVE34_BANNED_EYEBROW_PATTERNS.length, 16);

  // 1. Every single banned eyebrow pattern must be caught across JSX text, attribute props, and template literals.
  for (const { name } of WAVE34_BANNED_EYEBROW_PATTERNS) {
    const jsxScan = scanTsxSourceForUiLeaks(
      'eyebrow-jsx-probe.tsx',
      `export function Probe() { return <header><span className="eyebrow">${name}</span></header>; }`,
    );
    assert.ok(
      jsxScan.jargonHits.some((hit) => hit.includes(`[${name}]`)),
      `AST JSX scan failed to catch banned English eyebrow: ${name}`,
    );

    const attrScan = scanTsxSourceForUiLeaks(
      'eyebrow-attr-probe.tsx',
      `export function ProbeAttr() { const label = \`Section · ${name}\`; return <section aria-label={label} />; }`,
    );
    assert.ok(
      attrScan.jargonHits.some((hit) => hit.includes(`[${name}]`)),
      `AST template/attribute scan failed to catch banned English eyebrow: ${name}`,
    );
  }

  // 2. Verify all 12 localized Wave 34 component files retain pure Chinese academic headings and zero banned eyebrows.
  const localizedComponentContracts = [
    ['components/design/QuestionnaireReview.tsx', ['版本绑定核验', '国奖问卷源头防偏红队诊断']],
    ['components/design/QuestionnaireLibrary.tsx', ['版本演进记录', '恢复前请核对']],
    ['components/analysis/AnalysisRecipeBoard.tsx', ['统计分析方案']],
    ['components/analysis/ChartStudio.tsx', ['科研图表工坊']],
    ['components/analysis/PlatformMappingPanel.tsx', ['平台编码映射']],
    ['components/analysis/QualityPanel.tsx', ['数据质量核查']],
    ['components/analysis/RoutingAudit.tsx', ['应答资格范围']],
    ['components/editors/ReportFigureStudio.tsx', ['项目图表库']],
    ['components/exam/NetExamStudio.tsx', ['方法实训题库']],
    ['components/sampling/SamplingDesigner.tsx', ['抽样方案设计']],
    ['components/hosted/HostedTopic.tsx', ['研究选题方向', '下一步推进建议']],
    ['components/landing/LandingPage.tsx', ['发问', '观测', '研判', '施策', '样本预演']],
  ];

  for (const [relPath, expectedChineseHeadings] of localizedComponentContracts) {
    const absPath = path.join(FRONTEND_ROOT, relPath);
    const sourceText = fs.readFileSync(absPath, 'utf8');
    const { bracketHits, jargonHits } = scanTsxSourceForUiLeaks(relPath, sourceText);
    assert.deepEqual(bracketHits, [], `Unexpected forbidden brackets in ${relPath}`);
    assert.deepEqual(jargonHits, [], `Unexpected English eyebrow or private jargon in ${relPath}`);
    for (const heading of expectedChineseHeadings) {
      assert.ok(
        sourceText.includes(heading),
        `Expected localized Chinese heading "${heading}" in ${relPath}`,
      );
    }
  }
});

test('Wave 35 arrow-eyebrow AST lock: bans QUESTION → VARIABLE → EVIDENCE, QUESTIONNAIRE → PLATFORM, DESIGN → FIELDWORK & EVI-X STUDIO · VECTOR ASSET while preserving Q → D → I → A', () => {
  assert.equal(WAVE35_BANNED_ARROW_EYEBROW_PATTERNS.length, 4);

  // 1. Positive AST interception across JSX text and template/attribute positions (both Unicode → and ASCII ->)
  for (const { name } of WAVE35_BANNED_ARROW_EYEBROW_PATTERNS) {
    const jsxScan = scanTsxSourceForUiLeaks(
      'wave35-eyebrow-jsx.tsx',
      `export function BadArrow() { return <span className="eyebrow">${name}</span>; }`,
    );
    assert.ok(
      jsxScan.jargonHits.some((hit) => hit.includes(`[${name}]`)),
      `AST JSX scan must catch Wave 35 banned arrow eyebrow: ${name}`,
    );

    const asciiVariant = name.replace(/→/gu, '->');
    const attrScan = scanTsxSourceForUiLeaks(
      'wave35-eyebrow-attr.tsx',
      `export function BadArrowAttr() { const tag = \`${asciiVariant}\`; return <div aria-label={tag} />; }`,
    );
    assert.ok(
      attrScan.jargonHits.some((hit) => hit.includes(`[${name}]`)),
      `AST attribute scan must catch ASCII arrow variant for: ${name}`,
    );
  }

  // 2. Preserve landing-chronicle.test.mjs locked emblem "Q → D → I → A" with zero false positives
  const chronicleSafe = scanTsxSourceForUiLeaks(
    'chronicle-safe.tsx',
    'export function ChronicleBadge() { return <span>Q → D → I → A</span>; }',
  );
  assert.deepEqual(chronicleSafe.bracketHits, []);
  assert.deepEqual(chronicleSafe.jargonHits, [], 'Q → D → I → A must remain exempted for landing-chronicle contract');

  // 3. Verify all 4 Wave 35 localized TSX components carry pure Chinese replacements and zero banned eyebrows
  const wave35LocalizedContracts = [
    ['components/analysis/QuestionnaireMapping.tsx', ['题项 → 变量 → 实证']],
    ['components/design/QuestionnairePlatformExport.tsx', ['问卷设计 → 施测平台']],
    ['components/survey/SurveyCollection.tsx', ['方案设计 → 田野回收']],
    ['components/silicon/SurveySetup.tsx', ['频数']],
  ];

  for (const [relPath, expectedChineseTerms] of wave35LocalizedContracts) {
    const absPath = path.join(FRONTEND_ROOT, relPath);
    const sourceText = fs.readFileSync(absPath, 'utf8');
    const { bracketHits, jargonHits } = scanTsxSourceForUiLeaks(relPath, sourceText);
    assert.deepEqual(bracketHits, [], `Unexpected forbidden brackets in ${relPath}`);
    assert.deepEqual(jargonHits, [], `Unexpected banned arrow eyebrow or jargon in ${relPath}`);
    for (const term of expectedChineseTerms) {
      assert.ok(
        sourceText.includes(term),
        `Expected localized Chinese label "${term}" in ${relPath}`,
      );
    }
  }
});



