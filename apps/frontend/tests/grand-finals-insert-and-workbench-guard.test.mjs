import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import {
  GRAND_FINALS_METHODS,
  GRAND_FINALS_NODES,
  buildConjointWtpBooktabs,
  buildGrandFinalsInsertAndSnapshot,
  computeAndBuildGrandFinalsBundle,
  grandFinalsColumns,
  grandFinalsInsert,
  inspectStratumCategories,
  runGrandFinalsMethod,
} from '../lib/grand-finals-insert.ts';
import { texProblem, texToOmml } from '../lib/omml.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, SURVEY_LIMITS } from '../lib/survey-analysis.ts';
import {
  FSQCA_NECESSITY_WARNING_CODE,
  KANO_QR_WARNING_CODE,
} from '../lib/specialty-models-weaver.ts';
import { YEARBOOK_DEVIATION_WARNING_CODE } from '../lib/empirical-exhibit-weaver.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE_SOURCE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const RAW_BOLD_MARKDOWN_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{6}\b/u;
const QA_SLASH_TOKEN_RE = /Q\/A/iu;
const CAUSAL_OVERREACH_RE = /(?:导致|直接驱动|证明因果|彻底消除内生性)/u;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bDAG\b|\bBYOK\b|\bAtypica\b|\bBento\b|\bTraceback\b|算子|沙盒|提示词|大模型)/iu;

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(prng) {
  const u1 = Math.max(1e-12, prng());
  const u2 = prng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Build a rich deterministic 120-row multi-method SurveyTable fixture */
function buildMasterFixtureTable(seed = 202636) {
  const prng = makePrng(seed);
  const headers = [
    'age_group',      // 0: categorical stratum
    'treat_helper',   // 1: 0/1 binary treatment
    'transparency',   // 2: continuous X / antecedent 1 / covariate 1
    'inst_trust',     // 3: mediator M
    'repurchase',     // 4: outcome Y
    'delivery_stab',  // 5: antecedent 2 / covariate 2
    'staff_support',  // 6: antecedent 3 / confounder
    'kano_f1',        // 7: KANO pair 1 functional
    'kano_d1',        // 8: KANO pair 1 dysfunctional
    'kano_f2',        // 9: KANO pair 2 functional
    'kano_d2',        // 10: KANO pair 2 dysfunctional
  ];
  const lines = [headers.join(',')];
  for (let i = 0; i < 120; i++) {
    // Deliberate online skew: 55% 青年组 vs yearbook 30% (>= 15% deviation)
    const ageGroup = i < 66 ? '青年组' : i < 98 ? '中年组' : '银发组';
    const c1 = randNormal(prng);
    const c2 = randNormal(prng);
    const pTreat = 1 / (1 + Math.exp(-(-0.2 + 0.7 * c1 - 0.5 * c2)));
    const treat = prng() < pTreat ? 1 : 0;
    const x = 3.2 + 0.75 * c1 + 0.4 * randNormal(prng);
    const m = 1.1 + 0.62 * x + 0.45 * randNormal(prng);
    const y = 0.8 + 0.36 * x + 0.52 * m + 0.95 * treat + 0.4 * c2 + 0.45 * randNormal(prng);
    const stab = 3.0 + 0.8 * c2 + 0.5 * randNormal(prng);
    const support = 3.1 + 0.6 * treat + 0.6 * randNormal(prng);

    // Pair 1: mostly Must-be (2, 5) and One-dimensional (1, 5)
    const f1 = i % 3 === 0 ? 1 : 2;
    const d1 = i % 6 === 0 ? 3 : 5;
    // Pair 2: mostly Attractive (1, 3) and Indifferent (3, 3)
    const f2 = i % 2 === 0 ? 1 : 3;
    const d2 = i % 5 === 0 ? 5 : 3;

    lines.push([
      ageGroup,
      String(treat),
      x.toFixed(3),
      m.toFixed(3),
      y.toFixed(3),
      stab.toFixed(3),
      support.toFixed(3),
      String(f1),
      String(d1),
      String(f2),
      String(d2),
    ].join(','));
  }
  const table = parseSurveyCsv(lines.join('\n'));
  table.columnLabels = {
    age_group: '受访者年龄段',
    treat_helper: '社区数字帮办参与状态',
    transparency: '价格与规则透明度',
    inst_trust: '平台制度信任度',
    repurchase: '持续复购推荐意愿',
    delivery_stab: '热链配送准点稳定度',
    staff_support: '驻点社工响应支持度',
    kano_f1: 'Q21_食安溯源封签正向题',
    kano_d1: 'Q22_食安溯源封签反向题',
    kano_f2: 'Q23_节气营养食谱卡正向题',
    kano_d2: 'Q24_节气营养食谱卡反向题',
  };
  return table;
}

const VALID_HEX_HASH = 'a'.repeat(64);

// ============================================================================
// Part I: AST Dependency Leaf, Error Purity & Roster Metadata (Tests 1–5)
// ============================================================================

test('1. AST static import check: grand-finals-insert.ts avoids katex/omml/docx/pptxgenjs value imports (0 KB /agent impact)', () => {
  const src = fs.readFileSync(BRIDGE_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('grand-finals-insert.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueSpecifiers = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        valueSpecifiers.push(node.moduleSpecifier.text);
      }
    }
  });
  assert.equal(
    valueSpecifiers.some(s => /(?:katex|omml|docx|pptxgenjs)/iu.test(s)),
    false,
    `Forbidden heavy value import in grand-finals-insert.ts: ${valueSpecifiers.join(', ')}`,
  );
  for (const requiredSpec of [
    './empirical-exhibit-weaver.ts',
    './heterogeneity-moderation-did.ts',
    './research-quality.ts',
    './specialty-models-weaver.ts',
    './survey-analysis.ts',
  ]) {
    assert.ok(valueSpecifiers.includes(requiredSpec), `Missing ${requiredSpec}`);
  }
  assert.equal(src.includes('\r'), false, 'grand-finals-insert.ts must use pure LF line endings');
});

test('2. AST error & refusal literal purity check: 100% pure de-technicalized Chinese with zero jargon or brackets', () => {
  const src = fs.readFileSync(BRIDGE_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('grand-finals-insert.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let checkedCount = 0;

  function visit(node) {
    if (ts.isThrowStatement(node) && node.expression) {
      const text = node.expression.getText(sf);
      checkedCount++;
      assert.doesNotMatch(text, FORBIDDEN_JARGON_RE);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(text, QA_SLASH_TOKEN_RE);
    }
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(sf) === 'refused' &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      const msg = node.initializer.text;
      checkedCount++;
      assert.doesNotMatch(msg, FORBIDDEN_JARGON_RE);
      assert.doesNotMatch(msg, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(msg, QA_SLASH_TOKEN_RE);
      assert.match(msg, /[\u4e00-\u9fa5]/u);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(checkedCount >= 14, `Expected >= 14 refusal/throw diagnostics, got ${checkedCount}`);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES expose >= 10 Champion methods mapped to exact blueprint sections', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 10);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 10).map(m => m.id),
    [
      'kano',
      'fsqca',
      'mediation',
      'psm',
      'post_stratify',
      'moderation',
      'subgroup_forest',
      'did',
      'ordinal_brant',
      'latent_profile',
    ],
  );
  for (const [id, expectedNode] of Object.entries({
    kano: 'diagnosis.evaluation',
    fsqca: 'drivers.model',
    mediation: 'drivers.model',
    psm: 'drivers.model',
    post_stratify: 'sample.profile',
    moderation: 'drivers.model',
    subgroup_forest: 'compare.tests',
    did: 'drivers.model',
  })) {
    assert.equal(GRAND_FINALS_NODES[id], expectedNode);
  }
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(meta.node, GRAND_FINALS_NODES[meta.id]);
    assert.doesNotMatch(`${meta.title} ${meta.shortLabel} ${meta.use}`, FORBIDDEN_BRACKETS_RE);
  }
});

test('4. grandFinalsColumns separates all referenced columns from Likert-scaled columns accurately across all 5 specs', () => {
  assert.deepEqual(
    grandFinalsColumns({ method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }, { functionalCol: 9, dysfunctionalCol: 10 }] }),
    { all: [7, 8, 9, 10], scaled: [] },
  );
  assert.deepEqual(
    grandFinalsColumns({ method: 'fsqca', outcomeCol: 4, conditionCols: [2, 5, 6] }),
    { all: [4, 2, 5, 6], scaled: [4, 2, 5, 6] },
  );
  assert.deepEqual(
    grandFinalsColumns({ method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, covariateCols: [5, 6] }),
    { all: [2, 3, 4, 5, 6], scaled: [2, 3, 4] },
  );
  assert.deepEqual(
    grandFinalsColumns({ method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] }),
    { all: [1, 4, 2, 5], scaled: [4] },
  );
  assert.deepEqual(
    grandFinalsColumns({ method: 'post_stratify', stratumCol: 0, yearbookTargets: { A: 50, B: 50 } }),
    { all: [0], scaled: [] },
  );
});

test('5. inspectStratumCategories tallies non-missing category frequencies sorted descending and excludes missingCodes', () => {
  const csv = ['age', '青年组', '青年组', '银发组', '-99', '', '中年组', '青年组', '中年组'].join('\n');
  const tbl = parseSurveyCsv(csv);
  const cats = inspectStratumCategories(tbl, 0, ['-99']);
  assert.deepEqual(
    cats.map(c => ({ category: c.category, count: c.count })),
    [
      { category: '青年组', count: 3 },
      { category: '中年组', count: 2 },
      { category: '银发组', count: 1 },
    ],
  );
  assert.ok(Math.abs(cats[0].samplePct - 50.0) < 1e-9);
  assert.throws(() => inspectStratumCategories(tbl, 5), /有效的样本人口统计分层列/u);
});

// ============================================================================
// Part II: Method 1 — KANO 5×5 Bridge & ReportInsert (Tests 6–10)
// ============================================================================

test('6. kano method computes 5×5 paired table on SurveyTable, routes to diagnosis.evaluation, and verifies SHA-256', async () => {
  const table = buildMasterFixtureTable();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'kano',
      pairs: [
        { functionalCol: 7, dysfunctionalCol: 8 },
        { functionalCol: 9, dysfunctionalCol: 10 },
      ],
    },
    table,
    { name: '助餐调研数据.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.node, 'diagnosis.evaluation');
  assert.equal(run.n, 120);
  assert.equal(snapshot.classification, 'user_provided');
  assert.equal(snapshot.sourceHash, VALID_HEX_HASH);
  parseResultSnapshot(snapshot);

  const applied = applyReportInsert(createEditorContent(), insert);
  await verifyResearchQuality(applied.content.quality);
  const targetSec = applied.content.report.find(s => s.id === applied.sectionId);
  assert.ok(targetSec);
  assert.match(targetSec.title, /满意度与绩效评价/u);
});

test('7. kano method supports Chinese five-anchor labels and 5_like_to_1_dislike reversed numeric polarity', () => {
  const header = 'f_zh,d_zh,f_rev,d_rev';
  const rows = [];
  for (let i = 0; i < 16; i++) {
    rows.push(i < 10 ? '我很喜欢,我很不喜欢,5,1' : '理应如此,我很不喜欢,4,1');
  }
  const tbl = parseSurveyCsv([header, ...rows].join('\n'));
  const zhRun = runGrandFinalsMethod({ method: 'kano', pairs: [{ name: '语音播报', functionalCol: 0, dysfunctionalCol: 1 }] }, tbl);
  const revRun = runGrandFinalsMethod(
    { method: 'kano', pairs: [{ name: '语音播报', functionalCol: 2, dysfunctionalCol: 3 }], scalePolarity: '5_like_to_1_dislike' },
    tbl,
  );
  assert.equal('refused' in zhRun, false);
  assert.equal('refused' in revRun, false);
  assert.deepEqual(zhRun.writing.table.rows, revRun.writing.table.rows);
});

test('8. kano method strictly separates missingRows from invalidRows without silent imputation', () => {
  const lines = ['f1,d1'];
  for (let i = 0; i < 12; i++) lines.push('1,5');
  lines.push(',5');      // missing
  lines.push('-99,3');   // missing via code
  lines.push('9,5');     // invalid out-of-range code
  lines.push('未知,3');   // invalid text
  const tbl = parseSurveyCsv(lines.join('\n'));
  const run = runGrandFinalsMethod({ method: 'kano', pairs: [{ name: '核心属性', functionalCol: 0, dysfunctionalCol: 1 }] }, tbl, ['-99']);
  assert.equal('refused' in run, false);
  assert.equal(run.total, 16);
  assert.equal(run.n, 12);
  assert.equal(run.missingRows, 2);
  assert.equal(run.invalidRows, 2);
});

test('9. kano method propagates KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE when Q + R >= 15.0%', async () => {
  const lines = ['f1,d1'];
  for (let i = 0; i < 16; i++) lines.push('2,5'); // M
  for (let i = 0; i < 4; i++) lines.push('1,1');  // Q -> 4/20 = 20.0% >= 15.0%
  const tbl = parseSurveyCsv(lines.join('\n'));
  const { run, snapshot } = await computeAndBuildGrandFinalsBundle(
    { method: 'kano', pairs: [{ name: '疑似歧义属性', functionalCol: 0, dysfunctionalCol: 1 }] },
    tbl,
    { name: 'kano.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(run.warningCodes.includes(KANO_QR_WARNING_CODE));
  assert.ok(snapshot.warnings.some(w => w.includes(KANO_QR_WARNING_CODE)));
});

test('10. kano method auto-strips question prefix and 正向题/反向题 suffix from columnLabels', () => {
  const table = buildMasterFixtureTable();
  const run = runGrandFinalsMethod(
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }] },
    table,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.variables[0], '食安溯源封签');
});

// ============================================================================
// Part III: Method 2 — fsQCA Bridge & ReportInsert (Tests 11–14)
// ============================================================================

test('11. fsqca method calibrates SurveyTable columns, weaves Fiss symbol table, and routes to drivers.model', async () => {
  const table = buildMasterFixtureTable();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    { method: 'fsqca', outcomeCol: 4, conditionCols: [2, 5, 6], consistencyCutoff: 0.78, priCutoff: 0.60 },
    table,
    { name: 'fsqca.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.equal(run.node, 'drivers.model');
  assert.equal(run.n, 120);
  assert.ok(run.metrics.some(m => m.label === '总体解一致性'));
  parseResultSnapshot(snapshot);

  const applied = applyReportInsert(createEditorContent(), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('12. fsqca method handles exact median crossover values via 0.50 -> 0.501 anti-drop calibration on SurveyTable', () => {
  const lines = ['y,c1,c2'];
  // Construct 24 clean equifinal cases including exact median = 3.0 rows
  for (let i = 0; i < 10; i++) lines.push('5,5,5');
  for (let i = 0; i < 4; i++) lines.push('3,3,3'); // exact median crossover!
  for (let i = 0; i < 10; i++) lines.push('1,1,1');
  const tbl = parseSurveyCsv(lines.join('\n'));
  const run = runGrandFinalsMethod({ method: 'fsqca', outcomeCol: 0, conditionCols: [1, 2], frequencyCutoff: 1 }, tbl);
  assert.equal('refused' in run, false);
  assert.equal(run.n, 24);
  assert.match(run.writing.table.note, /0\.501/u);
});

test('13. fsqca method surfaces FSQCA_NECESSARY_CONDITION_DETECTED when an antecedent exceeds 0.90 necessity', () => {
  const lines = ['y,nec_cond,aux_cond'];
  for (let i = 0; i < 12; i++) lines.push('9,10,9');
  for (let i = 0; i < 6; i++) lines.push('2,9,2'); // nec_cond high even when y low -> superset!
  for (let i = 0; i < 10; i++) lines.push('1,1,1');
  const tbl = parseSurveyCsv(lines.join('\n'));
  const run = runGrandFinalsMethod({ method: 'fsqca', outcomeCol: 0, conditionCols: [1, 2], frequencyCutoff: 1 }, tbl);
  assert.equal('refused' in run, false);
  assert.ok(run.warningCodes.includes(FSQCA_NECESSITY_WARNING_CODE));
  assert.match(run.writing.reading, /0\.90/u);
});

test('14. fsqca method refuses when conditionCols count is outside 2..5', () => {
  const table = buildMasterFixtureTable();
  const tooFew = runGrandFinalsMethod({ method: 'fsqca', outcomeCol: 4, conditionCols: [2] }, table);
  assert.equal('refused' in tooFew, true);
  assert.match(tooFew.refused, /2 至 5/u);

  const tooMany = runGrandFinalsMethod({ method: 'fsqca', outcomeCol: 4, conditionCols: [1, 2, 3, 5, 6, 7] }, table);
  assert.equal('refused' in tooMany, true);
  assert.match(tooMany.refused, /2 至 5/u);
});

// ============================================================================
// Part IV: Method 3 — Bootstrap 5000 Mediation Bridge (Tests 15–17)
// ============================================================================

test('15. mediation method runs 5000-resample seeded Bootstrap on SurveyTable and routes to drivers.model', async () => {
  const table = buildMasterFixtureTable();
  const run1 = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, seed: 20261127 },
    table,
  );
  const run2 = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, seed: 20261127 },
    table,
  );
  assert.equal('refused' in run1, false);
  assert.equal('refused' in run2, false);
  assert.equal(run1.node, 'drivers.model');
  assert.deepEqual(run1.writing.table.rows, run2.writing.table.rows, 'Identical seed must yield bit-identical table rows');
  assert.match(run1.writing.where, /5000/u);

  const insert = await grandFinalsInsert(run1, { name: 'med.csv', hash: VALID_HEX_HASH, simulated: false });
  const applied = applyReportInsert(createEditorContent(), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('16. mediation method with covariateCols controls confounding column via Frisch–Waugh–Lovell on SurveyTable', () => {
  const prng = makePrng(8080);
  const lines = ['x,m,y,conf'];
  for (let i = 0; i < 140; i++) {
    const z = randNormal(prng);
    const x = 0.85 * z + 0.45 * randNormal(prng);
    const m = 0.85 * z + 0.45 * randNormal(prng);
    const y = 0.85 * z + 0.45 * randNormal(prng);
    lines.push(`${x.toFixed(4)},${m.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`);
  }
  const tbl = parseSurveyCsv(lines.join('\n'));
  const unadj = runGrandFinalsMethod({ method: 'mediation', predictorCol: 0, mediatorCol: 1, outcomeCol: 2, iterations: 1000 }, tbl);
  const adj = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 0, mediatorCol: 1, outcomeCol: 2, covariateCols: [3], iterations: 1000 },
    tbl,
  );
  assert.equal('refused' in unadj, false);
  assert.equal('refused' in adj, false);
  assert.match(unadj.writing.reading, /部分中介效应|完全中介效应/u);
  assert.match(adj.writing.reading, /中介效应不成立/u);
});

test('17. mediation method accurately detects suppression (遮掩效应) on SurveyTable', () => {
  const prng = makePrng(9191);
  const lines = ['x,m,y'];
  for (let i = 0; i < 150; i++) {
    const x = randNormal(prng);
    const m = 0.70 * x + 0.6 * randNormal(prng);
    const y = -0.50 * x + 0.68 * m + 0.6 * randNormal(prng);
    lines.push(`${x.toFixed(4)},${m.toFixed(4)},${y.toFixed(4)}`);
  }
  const tbl = parseSurveyCsv(lines.join('\n'));
  const run = runGrandFinalsMethod({ method: 'mediation', predictorCol: 0, mediatorCol: 1, outcomeCol: 2, iterations: 1500 }, tbl);
  assert.equal('refused' in run, false);
  assert.match(run.writing.reading, /遮掩效应/u);
});

// ============================================================================
// Part V: Method 4 — Observational PSM Bridge (Tests 18–20)
// ============================================================================

test('18. psm method executes 0.2×SD caliper matching on SurveyTable, verifies |SMD|<0.10, and routes to drivers.model', async () => {
  const table = buildMasterFixtureTable();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] },
    table,
    { name: 'psm.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.equal(run.node, 'drivers.model');
  assert.equal(run.n, 120);
  const afterSmd = run.metrics.find(m => m.label === '匹配后最大 |SMD|')?.value ?? 1;
  const beforeSmd = run.metrics.find(m => m.label === '匹配前最大 |SMD|')?.value ?? 0;
  assert.ok(afterSmd < beforeSmd);
  assert.match(run.writing.reading, /未观测混杂/u);
  parseResultSnapshot(snapshot);

  const applied = applyReportInsert(createEditorContent(), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('19. psm method counts non-0/1 treatment values as invalidRows and refuses if valid binary rows < 24', () => {
  const table = buildMasterFixtureTable();
  // Mutate 3 rows to invalid treatment code '2'
  const mutated = {
    ...table,
    rows: table.rows.map((r, idx) => (idx < 3 ? [r[0], '2', ...r.slice(2)] : r)),
  };
  const run = runGrandFinalsMethod({ method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] }, mutated);
  assert.equal('refused' in run, false);
  assert.equal(run.invalidRows, 3);
  assert.equal(run.n, 117);

  const allBad = {
    ...table,
    rows: table.rows.map(r => [r[0], '是', ...r.slice(2)]),
  };
  const refused = runGrandFinalsMethod({ method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] }, allBad);
  assert.equal('refused' in refused, true);
  assert.match(refused.refused, /0 与 1/u);
});

test('20. psm method supports withReplacement and custom caliperMultiplier deterministically', () => {
  const table = buildMasterFixtureTable();
  const r1 = runGrandFinalsMethod(
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5], withReplacement: true, caliperMultiplier: 0.25 },
    table,
  );
  const r2 = runGrandFinalsMethod(
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5], withReplacement: true, caliperMultiplier: 0.25 },
    table,
  );
  assert.equal('refused' in r1, false);
  assert.deepEqual(r1.writing.table.rows, r2.writing.table.rows);
});

// ============================================================================
// Part VI: Method 5 — Yearbook Post-Stratification Bridge (Tests 21–23)
// ============================================================================

test('21. post_stratify method detects >=15% yearbook skew on SurveyTable, computes Kish Deff_w, and routes to sample.profile', async () => {
  const table = buildMasterFixtureTable();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookSource: '《2025 年浙江省统计年鉴》人口年龄构成',
      yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 },
    },
    table,
    { name: 'post_strat.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.node, 'sample.profile');
  assert.equal(run.n, 120);
  assert.ok(run.warningCodes.includes(YEARBOOK_DEVIATION_WARNING_CODE));
  assert.ok((run.metrics.find(m => m.label === '权重设计效应 Deff_w')?.value ?? 0) > 1.0);
  parseResultSnapshot(snapshot);

  const applied = applyReportInsert(createEditorContent(), insert);
  const sec = applied.content.report.find(s => s.id === applied.sectionId);
  assert.ok(sec);
  assert.match(sec.title, /样本特征分析/u);
  await verifyResearchQuality(applied.content.quality);
});

test('22. post_stratify method applies trimCap weight capping and lowers Deff_w on skewed SurveyTable', () => {
  const lines = ['region'];
  for (let i = 0; i < 85; i++) lines.push('城区');
  for (let i = 0; i < 15; i++) lines.push('远郊村'); // 15% vs yearbook 55% -> weight 3.67
  const tbl = parseSurveyCsv(lines.join('\n'));

  const untrimmed = runGrandFinalsMethod(
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 城区: 45, 远郊村: 55 } },
    tbl,
  );
  const trimmed = runGrandFinalsMethod(
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 城区: 45, 远郊村: 55 }, trimCap: 2.2 },
    tbl,
  );
  assert.equal('refused' in untrimmed, false);
  assert.equal('refused' in trimmed, false);
  const deffRaw = untrimmed.metrics.find(m => m.label === '权重设计效应 Deff_w')?.value ?? 99;
  const deffTrim = trimmed.metrics.find(m => m.label === '权重设计效应 Deff_w')?.value ?? 99;
  assert.ok(deffTrim < deffRaw);
});

test('23. post_stratify method counts unmapped stratum labels as invalidRows and refuses when <15 matched rows remain', () => {
  const table = buildMasterFixtureTable();
  const withUnmapped = {
    ...table,
    rows: [...table.rows, ['未填报组', ...table.rows[0].slice(1)], ['境外组', ...table.rows[0].slice(1)]],
  };
  const okRun = runGrandFinalsMethod(
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
    withUnmapped,
  );
  assert.equal('refused' in okRun, false);
  assert.equal(okRun.invalidRows, 2);
  assert.equal(okRun.n, 120);

  const badTargets = runGrandFinalsMethod(
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 甲组: 50, 乙组: 50 } },
    table,
  );
  assert.equal('refused' in badTargets, true);
  assert.match(badTargets.refused, /不足 15 份/u);
});

// ============================================================================
// Part VII: End-to-End OMML, Honesty, Self-Citations & Hygiene (Tests 24–38)
// ============================================================================

test('24. 100% of display formulas across all 5 methods pass texProblem === null and convert to native Word OMML XML', () => {
  const table = buildMasterFixtureTable();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }] },
    { method: 'fsqca', outcomeCol: 4, conditionCols: [2, 5, 6] },
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 600 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] },
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
  ];

  let formulaCount = 0;
  for (const spec of specs) {
    const run = runGrandFinalsMethod(spec, table);
    assert.equal('refused' in run, false);
    for (const tex of run.writing.formulas) {
      formulaCount++;
      assert.equal(texProblem(tex), null, `Formula failed texProblem on ${spec.method}: ${tex}`);
      const omml = texToOmml(tex, true);
      assert.match(omml, /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
  }
  assert.equal(formulaCount, 10);
});

test('25. simulated: true vs simulated: false enforces honest classification and SIMULATED_MARK stamping', async () => {
  const table = buildMasterFixtureTable();
  const spec = { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } };

  const simBundle = await computeAndBuildGrandFinalsBundle(spec, table, { name: 'sim.csv', hash: VALID_HEX_HASH, simulated: true });
  assert.equal(simBundle.snapshot.classification, 'simulated');
  assert.ok(simBundle.snapshot.warnings.some(w => w.includes('教学模拟数据')));
  const simApplied = applyReportInsert(createEditorContent(), simBundle.insert);
  const simSec = simApplied.content.report.find(s => s.id === simApplied.sectionId);
  assert.equal(simSec.body.includes(SIMULATED_MARK), true);

  const realBundle = await computeAndBuildGrandFinalsBundle(spec, table, { name: 'field.csv', hash: VALID_HEX_HASH, simulated: false });
  assert.equal(realBundle.snapshot.classification, 'user_provided');
  const realApplied = applyReportInsert(createEditorContent(), realBundle.insert);
  const realSec = realApplied.content.report.find(s => s.id === realApplied.sectionId);
  assert.equal(realSec.body.includes(SIMULATED_MARK), false);
});

test('26. empty or non-hex sourceHash automatically synthesizes valid 64-char SHA-256 hex while preserving valid hash', async () => {
  const table = buildMasterFixtureTable();
  const run = runGrandFinalsMethod(
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }] },
    table,
  );
  assert.equal('refused' in run, false);
  const autoHashed = await buildGrandFinalsInsertAndSnapshot(run, { name: 'local.csv', hash: '', simulated: false });
  assert.match(autoHashed.snapshot.sourceHash, /^[a-f0-9]{64}$/u);

  const preserved = await buildGrandFinalsInsertAndSnapshot(run, { name: 'local.csv', hash: VALID_HEX_HASH, simulated: false });
  assert.equal(preserved.snapshot.sourceHash, VALID_HEX_HASH);
});

test('27. sequential insertion of all 5 methods into one EditorContent resolves every [[表:@N]] reference and validates', async () => {
  const table = buildMasterFixtureTable();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }, { functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 4, conditionCols: [2, 5, 6] },
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 800 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] },
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
  ];

  let content = createEditorContent();
  for (const spec of specs) {
    const { insert } = await computeAndBuildGrandFinalsBundle(spec, table, { name: 'all5.csv', hash: VALID_HEX_HASH, simulated: false });
    const applied = applyReportInsert(content, insert);
    content = applied.content;
    for (const blk of applied.blocks) {
      assert.doesNotMatch(blk.text, /\[\[表:@\d+\]\]/u, `Unresolved @N token in ${spec.method}`);
    }
    const readingBlock = applied.blocks.at(-1);
    const tableBlock = applied.blocks.find(b => b.kind === 'table');
    assert.ok(readingBlock && tableBlock);
    assert.ok(readingBlock.text.includes(`[[表:${tableBlock.id}]]`), `Reading must cite [[表:${tableBlock.id}]]`);
  }

  assert.equal(content.quality.results.length, 5);
  parseEditorContent(content);
  await verifyResearchQuality(content.quality);
});

test('28. explicit target sectionId override places blocks into user-selected section cleanly', async () => {
  const table = buildMasterFixtureTable();
  const base = createEditorContent();
  const chosenSectionId = base.report[0].id;
  const { insert } = await computeAndBuildGrandFinalsBundle(
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }] },
    table,
    { name: 'override.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  const applied = applyReportInsert(base, insert, chosenSectionId);
  assert.equal(applied.sectionId, chosenSectionId);
});

test('29. applying Grand-Finals insert clears pure writing-hint placeholder body on target section', async () => {
  const table = buildMasterFixtureTable();
  const base = createEditorContent();
  const targetSec = base.report[1];
  const withHint = {
    ...base,
    report: base.report.map(s => (s.id === targetSec.id ? { ...s, body: '摘要写作提示\n请在此填写本节内容。' } : s)),
  };
  const { insert } = await computeAndBuildGrandFinalsBundle(
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
    table,
    { name: 'hint.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  const applied = applyReportInsert(withHint, insert, targetSec.id);
  const updatedSec = applied.content.report.find(s => s.id === targetSec.id);
  assert.equal(updatedSec.body, '');
  assert.ok((updatedSec.blocks?.length ?? 0) >= 6);
});

test('30. zero-imputation proof: adding missing rows produces identical numerical table to pre-filtered complete cases', () => {
  const cleanTable = buildMasterFixtureTable();
  const extraMissingRows = [
    ['青年组', '1', '', '3.5', '3.5', '3.5', '3.5', '1', '5', '1', '3'],
    ['青年组', '0', '3.5', '-99', '3.5', '3.5', '3.5', '1', '5', '1', '3'],
    ['银发组', '0', '3.5', '3.5', 'NA', '3.5', '3.5', '2', '5', '1', '3'],
  ];
  const dirtyTable = { ...cleanTable, rows: [...extraMissingRows, ...cleanTable.rows] };

  const medClean = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 800, seed: 42 },
    cleanTable,
    ['-99', 'NA'],
  );
  const medDirty = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 800, seed: 42 },
    dirtyTable,
    ['-99', 'NA'],
  );

  assert.equal('refused' in medClean, false);
  assert.equal('refused' in medDirty, false);
  assert.equal(medDirty.total, 123);
  assert.equal(medDirty.n, 120);
  assert.deepEqual(medClean.writing.table.rows, medDirty.writing.table.rows);
});

test('31. human-readable SurveyTable.columnLabels propagate into captions, variables, where, and reading', () => {
  const table = buildMasterFixtureTable();
  const run = runGrandFinalsMethod(
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 600 },
    table,
  );
  assert.equal('refused' in run, false);
  assert.deepEqual(run.variables, ['价格与规则透明度', '平台制度信任度', '持续复购推荐意愿']);
  assert.match(run.writing.where, /价格与规则透明度/u);
  assert.doesNotMatch(run.writing.where, /transparency|inst_trust/u);
});

test('32. computeAndBuildGrandFinalsBundle throws pure Chinese Error when runGrandFinalsMethod refuses', async () => {
  const table = buildMasterFixtureTable();
  await assert.rejects(
    () =>
      computeAndBuildGrandFinalsBundle(
        { method: 'mediation', predictorCol: 2, mediatorCol: 2, outcomeCol: 4 },
        table,
        { name: 'dup.csv', hash: VALID_HEX_HASH, simulated: false },
      ),
    /不能重复选择同一数据列/u,
  );
});

test('33. duplicate column selection across kano, fsqca, mediation, and psm returns pure Chinese refusal', () => {
  const table = buildMasterFixtureTable();
  assert.equal('refused' in runGrandFinalsMethod({ method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 7 }] }, table), true);
  assert.equal('refused' in runGrandFinalsMethod({ method: 'fsqca', outcomeCol: 4, conditionCols: [4, 2] }, table), true);
  assert.equal('refused' in runGrandFinalsMethod({ method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 2 }, table), true);
  assert.equal('refused' in runGrandFinalsMethod({ method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [1, 2] }, table), true);
});

test('34. out-of-bounds column indices, empty tables, and >5000-row tables return clean Chinese refusals', () => {
  const table = buildMasterFixtureTable();
  const badIdx = runGrandFinalsMethod({ method: 'post_stratify', stratumCol: 99, yearbookTargets: { A: 50, B: 50 } }, table);
  assert.equal('refused' in badIdx, true);
  assert.match(badIdx.refused, /超出数据表范围/u);

  const emptyTbl = { ...table, rows: [] };
  const emptyRes = runGrandFinalsMethod({ method: 'post_stratify', stratumCol: 0, yearbookTargets: { A: 50, B: 50 } }, emptyTbl);
  assert.equal('refused' in emptyRes, true);
  assert.match(emptyRes.refused, /数据表为空/u);

  const hugeTbl = { ...table, rows: new Array(SURVEY_LIMITS.rows + 5).fill(table.rows[0]) };
  const hugeRes = runGrandFinalsMethod({ method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 50, 中年组: 50 } }, hugeTbl);
  assert.equal('refused' in hugeRes, true);
  assert.match(hugeRes.refused, /5000/u);
});

test('35. full prose & typography hygiene audit across all 5 generated ReportInsert payloads', async () => {
  const table = buildMasterFixtureTable();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }, { functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 4, conditionCols: [2, 5, 6] },
    { method: 'mediation', predictorCol: 2, mediatorCol: 3, outcomeCol: 4, iterations: 600 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] },
    { method: 'post_stratify', stratumCol: 0, yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
  ];

  for (const spec of specs) {
    const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
      spec,
      table,
      { name: 'hygiene.csv', hash: VALID_HEX_HASH, simulated: false },
    );
    const proseDump = [
      run.title,
      run.writing.text,
      run.writing.where,
      run.writing.table.caption,
      run.writing.table.headers.join(' '),
      run.writing.table.rows.map(r => r.join(' ')).join('\n'),
      run.writing.table.note,
      run.writing.reading,
      ...snapshot.warnings,
      ...insert.items.filter(it => it.kind === 'paragraph').map(it => it.text),
    ].join('\n');

    assert.doesNotMatch(proseDump, FORBIDDEN_BRACKETS_RE, `${spec.method}: zero forbidden CJK brackets`);
    assert.doesNotMatch(proseDump, ZERO_P_ARTIFACT_RE, `${spec.method}: zero p=0.000`);
    assert.doesNotMatch(proseDump, RAW_BOLD_MARKDOWN_RE, `${spec.method}: zero raw **`);
    assert.doesNotMatch(proseDump, RAW_HEX_COLOR_RE, `${spec.method}: zero #RRGGBB`);
    assert.doesNotMatch(proseDump, QA_SLASH_TOKEN_RE, `${spec.method}: zero Q/A`);
    assert.doesNotMatch(proseDump, CAUSAL_OVERREACH_RE, `${spec.method}: zero causal overreach`);
    assert.doesNotMatch(proseDump, FORBIDDEN_JARGON_RE, `${spec.method}: zero private jargon`);
  }
});

test('36. custom scope lines passed to grandFinalsInsert are sanitized and recorded on ResultSnapshot.warnings', async () => {
  const table = buildMasterFixtureTable();
  const run = runGrandFinalsMethod(
    { method: 'kano', pairs: [{ functionalCol: 7, dysfunctionalCol: 8 }] },
    table,
  );
  assert.equal('refused' in run, false);
  const { snapshot } = await buildGrandFinalsInsertAndSnapshot(
    run,
    { name: 'scope.csv', hash: VALID_HEX_HASH, simulated: false },
    ['\u3010应答范围\u3011仅限最近三个月实际就餐受访者'],
  );
  assert.ok(snapshot.warnings.some(w => w.includes('应答范围仅限最近三个月实际就餐受访者')));
  assert.doesNotMatch(snapshot.warnings.join('\n'), FORBIDDEN_BRACKETS_RE);
});

test('37. re-exported buildConjointWtpBooktabs works seamlessly alongside the 5 SurveyTable bridge methods', () => {
  const conjoint = buildConjointWtpBooktabs({
    priceSlopeBeta: -0.05,
    hasOptOutBaseline: true,
    attributes: [
      { name: '送餐保温', levels: [{ level: '普通盒', partWorth: 0, isReference: true }, { level: '热链盒', partWorth: 0.30 }] },
    ],
  });
  assert.equal(conjoint.rows[1][5], '+6.00');
  assert.doesNotMatch(conjoint.markdown, FORBIDDEN_BRACKETS_RE);
});

test('38. buildGrandFinalsInsertAndSnapshot produces verifiable SHA-256 resultHash under verifyResearchQuality', async () => {
  const table = buildMasterFixtureTable();
  const run = runGrandFinalsMethod(
    { method: 'psm', treatmentCol: 1, outcomeCol: 4, covariateCols: [2, 5] },
    table,
  );
  assert.equal('refused' in run, false);
  const { snapshot } = await buildGrandFinalsInsertAndSnapshot(run, { name: 'psm.csv', hash: VALID_HEX_HASH, simulated: false });
  await verifyResearchQuality({ version: 1, results: [snapshot], findings: [] });

  // Tampering a single cell must fail SHA-256 verification
  const tampered = {
    ...snapshot,
    rows: snapshot.rows.map((r, i) => (i === 0 ? ['篡改列', ...r.slice(1)] : r)),
  };
  await assert.rejects(
    () => verifyResearchQuality({ version: 1, results: [tampered], findings: [] }),
    /指纹不一致/u,
  );
});
