import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_BOOTSTRAP_ITERATIONS,
  MEDIATION_EFFECT_TYPES,
  MODEL_PK_CANONICAL_MODELS,
  MODEL_PK_LEAKAGE_WARNING_CODE,
  SPARSE_EXPECTED_WARNING_CODE,
  YEARBOOK_DEVIATION_THRESHOLD_PCT,
  YEARBOOK_DEVIATION_WARNING_CODE,
  buildMediationBootstrapBooktabs,
  buildModelPkBooktabs,
  buildPostStratificationBooktabs,
  classifyMediationEffect,
  computeBinaryFoldMetrics,
  diagnoseYearbookRepresentativeness,
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
} from '../lib/empirical-exhibit-weaver.ts';
import { chiSquareUpper } from '../lib/inference.ts';
import { kish } from '../lib/sampling-weights.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEAVER_SOURCE_PATH = path.join(FRONTEND_ROOT, 'lib', 'empirical-exhibit-weaver.ts');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const RAW_BOLD_MARKDOWN_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{6}\b/u;
const CAUSAL_OVERREACH_RE = /(?:导致|直接驱动|决定)/u;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bDAG\b|\bBYOK\b|\bAtypica\b|\bBento\b|\bTraceback\b|算子|沙盒|提示词|大模型)/iu;

function assertNationalAwardExhibitHygiene(exhibit, label) {
  const bundle = [
    exhibit.title,
    exhibit.caption,
    exhibit.headers.join(' '),
    exhibit.rows.map(r => r.join(' ')).join('\n'),
    exhibit.note,
    exhibit.markdown,
    exhibit.latexBooktabs,
    exhibit.warnings.join('\n'),
  ].join('\n');

  assert.doesNotMatch(bundle, FORBIDDEN_BRACKETS_RE, `${label}: zero forbidden CJK brackets`);
  assert.doesNotMatch(bundle, ZERO_P_ARTIFACT_RE, `${label}: zero p=0 / p=0.000 truncation`);
  assert.doesNotMatch(bundle, RAW_BOLD_MARKDOWN_RE, `${label}: zero raw ** residual`);
  assert.doesNotMatch(bundle, RAW_HEX_COLOR_RE, `${label}: zero raw #RRGGBB hex literal`);
  assert.doesNotMatch(bundle, CAUSAL_OVERREACH_RE, `${label}: zero cross-sectional causal overreach`);
  assert.doesNotMatch(bundle, FORBIDDEN_JARGON_RE, `${label}: zero private engineering jargon`);
}

function makeSeededPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStandardNormal(prng) {
  const u1 = Math.max(1e-12, prng());
  const u2 = prng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// ============================================================================
// Part I: Formatting, Booktabs Structure & Source AST Hygiene (Tests 1–6)
// ============================================================================

test('1. formatEmpiricalP enforces strict p < 0.0001 lower bound and never emits p=0.0 or p=0.000', () => {
  assert.equal(formatEmpiricalP(0, true), 'p < 0.0001');
  assert.equal(formatEmpiricalP(0, false), '<0.0001');
  assert.equal(formatEmpiricalP(1e-9, true), 'p < 0.0001');
  assert.equal(formatEmpiricalP(0.00009, true), 'p < 0.0001');
  assert.equal(formatEmpiricalP(0.00042, true), 'p = 0.0004');
  assert.equal(formatEmpiricalP(0.00042, false), '0.0004');
  assert.equal(formatEmpiricalP(0.0384, true), 'p = 0.038');
  assert.equal(formatEmpiricalP(0.412, false), '0.412');
  assert.equal(formatEmpiricalP(null, true), 'p 不定义');
  assert.equal(formatEmpiricalP(Number.NaN, false), '—');
});

test('2. renderMarkdownBooktabs builds aligned three-line pipe tables, cleans brackets, and normalizes p=0.000 in notes', () => {
  const md = renderMarkdownBooktabs(
    '\u3010表 4-1\u3011样本结构对比',
    ['分层|类别', '样本数', '占比（%）'],
    [['青年组', '180', '45.0'], ['中老年组', '220', '55.0']],
    '卡方检验 p=0.000，显示显著偏离。',
  );
  assert.doesNotMatch(md, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(md, ZERO_P_ARTIFACT_RE);
  assert.match(md, /\| 分层｜类别 \| 样本数 \| 占比（%） \|/u);
  assert.match(md, /\| :--- \| ---: \| ---: \|/u);
  assert.match(md, /^注：卡方检验 p 值按原精度显示为 0\.000/mu);
});

test('3. renderLatexBooktabs emits authentic toprule/midrule/bottomrule Booktabs without vertical bars and escapes TeX specials', () => {
  const tex = renderLatexBooktabs(
    '多模型 95% 效能对比_总表',
    ['模型 & 类别', 'AUC（均值±SD）', '较基线 ΔAUC'],
    [['二元 Logistic 回归', '0.782±0.019', '解释基线'], ['梯度提升树 #1', '0.846±0.015', '+0.064']],
    '注：χ²(2) = 18.40，显著性 p < 0.0001，覆盖率 ≥ 95%。',
    'tab:model-pk',
  );
  assert.match(tex, /\\begin\{table\}\[htbp\]/u);
  assert.match(tex, /\\caption\{多模型 95\\% 效能对比\\_总表\}/u);
  assert.match(tex, /\\label\{tab:model-pk\}/u);
  assert.match(tex, /\\begin\{tabular\}\{lrr\}/u);
  assert.match(tex, /\\toprule/u);
  assert.match(tex, /\\midrule/u);
  assert.match(tex, /\\bottomrule/u);
  assert.doesNotMatch(tex, /\\begin\{tabular\}\{[^}]*\|[^}]*\}/u, 'Booktabs must never contain vertical | rules');
  assert.match(tex, /\\pm/u);
  assert.match(tex, /\\Delta/u);
  assert.match(tex, /\\chi\^\{2\}/u);
});

test('4. AST static import check: empirical-exhibit-weaver.ts depends solely on ./inference.ts and ./sampling-weights.ts', () => {
  const src = fs.readFileSync(WEAVER_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('empirical-exhibit-weaver.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const specifiers = [];
  sf.forEachChild(node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
  });
  assert.deepEqual(specifiers.sort(), ['./inference.ts', './sampling-weights.ts']);
  assert.equal(src.includes('\r'), false, 'empirical-exhibit-weaver.ts must use pure LF line endings');
});

test('5. AST error literal purity check: 100% of throw sites in empirical-exhibit-weaver.ts are pure Chinese with zero jargon', () => {
  const src = fs.readFileSync(WEAVER_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('empirical-exhibit-weaver.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const thrownChunks = [];
  function visit(node) {
    if (ts.isThrowStatement(node) && node.expression) {
      const text = node.expression.getText(sf);
      thrownChunks.push(text);
      assert.doesNotMatch(text, FORBIDDEN_JARGON_RE);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(text, ZERO_P_ARTIFACT_RE);
      assert.match(text, /[\u4e00-\u9fa5]/u, `Expected Chinese error text in: ${text}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(thrownChunks.length >= 18, `Expected >= 18 defensive validation throw sites, got ${thrownChunks.length}`);
});

test('6. exported cross-stack constants lock 15.0% yearbook threshold, 5000 Bootstrap resamples, 3 canonical PK models, and 4 mediation types', () => {
  assert.equal(YEARBOOK_DEVIATION_THRESHOLD_PCT, 15.0);
  assert.equal(YEARBOOK_DEVIATION_WARNING_CODE, 'YEARBOOK_DEVIATION_15PCT');
  assert.equal(DEFAULT_BOOTSTRAP_ITERATIONS, 5000);
  assert.deepEqual(MODEL_PK_CANONICAL_MODELS, ['二元 Logistic 回归（解释基线）', '随机森林', '梯度提升树']);
  assert.deepEqual(MEDIATION_EFFECT_TYPES, ['完全中介效应', '部分中介效应', '遮掩效应', '中介效应不成立']);
});

// ============================================================================
// Part II: Yearbook Goodness-of-Fit & Post-Stratification Weighting (Tests 7–17)
// ============================================================================

test('7. balanced sample close to yearbook benchmark yields non-significant chi-square, zero 15% warning, and Deff_w near 1.00', () => {
  const result = buildPostStratificationBooktabs({
    dimensionName: '年龄分层',
    yearbookSource: '《2025 年浙江省统计年鉴》常住人口年龄构成',
    categories: [
      { category: '18–29岁', sampleCount: 156, yearbookTarget: 30.0 },
      { category: '30–49岁', sampleCount: 224, yearbookTarget: 45.0 },
      { category: '50岁及以上', sampleCount: 120, yearbookTarget: 25.0 },
    ],
  });

  assert.equal(result.diagnosis.n, 500);
  assert.equal(result.diagnosis.df, 2);
  const expectedChi2 =
    ((156 - 150) ** 2) / 150 +
    ((224 - 225) ** 2) / 225 +
    ((120 - 125) ** 2) / 125;
  assert.ok(Math.abs(result.diagnosis.chiSquare - expectedChi2) < 1e-10);
  assert.ok(Math.abs(result.diagnosis.pValue - chiSquareUpper(expectedChi2, 2)) < 1e-12);
  assert.equal(result.diagnosis.hasSevereDeviation, false);
  assert.equal(result.warningCodes.includes(YEARBOOK_DEVIATION_WARNING_CODE), false);
  assert.ok(result.deffW >= 1.0 && result.deffW < 1.01);
  assert.ok(result.kishSummary.nEff > 495);
  assertNationalAwardExhibitHygiene(result, 'balanced post-stratification');
});

test('8. convenience sample with >= 15.0% age skew triggers YEARBOOK_DEVIATION_15PCT, formats p < 0.0001, and restores exact yearbook shares', () => {
  const result = buildPostStratificationBooktabs({
    dimensionName: '年龄结构',
    yearbookSource: '《中国统计年鉴》城镇居民年龄分布',
    categories: [
      { category: '18–29岁', sampleCount: 260, yearbookTarget: 28.0 }, // 52.0% vs 28.0% -> +24.0% (>= 15%)
      { category: '30–49岁', sampleCount: 170, yearbookTarget: 42.0 }, // 34.0% vs 42.0% -> -8.0%
      { category: '50岁及以上', sampleCount: 70, yearbookTarget: 30.0 }, // 14.0% vs 30.0% -> -16.0% (>= 15%)
    ],
  });

  assert.equal(result.diagnosis.hasSevereDeviation, true);
  assert.deepEqual(result.diagnosis.deviatedCategories, ['18–29岁', '50岁及以上']);
  assert.ok(result.warningCodes.includes(YEARBOOK_DEVIATION_WARNING_CODE));
  assert.equal(result.diagnosis.pFormatted, 'p < 0.0001');
  assert.match(result.note, /p < 0\.0001/u);
  assert.match(result.note, /YEARBOOK_DEVIATION_15PCT/u);
  assert.match(result.note, /Deff_w = 1 \+ CV²/u);

  // Calibrated shares must match yearbook benchmark exactly
  for (const summary of result.categorySummaries) {
    assert.ok(Math.abs(summary.afterPct - summary.yearbookPct) < 1e-9);
  }
  assertNationalAwardExhibitHygiene(result, 'skewed post-stratification');
});

test('9. exact 15.0 percentage-point boundary triggers YEARBOOK_DEVIATION_15PCT while 14.8 percentage-point deviation stays below threshold', () => {
  const at15 = diagnoseYearbookRepresentativeness({
    categories: [
      { category: '青年群体', sampleCount: 450, yearbookTarget: 30.0 }, // 45.0% vs 30.0% -> +15.0%
      { category: '中老年群体', sampleCount: 550, yearbookTarget: 70.0 }, // 55.0% vs 70.0% -> -15.0%
    ],
  });
  assert.equal(at15.hasSevereDeviation, true);
  assert.ok(at15.warningCodes.includes(YEARBOOK_DEVIATION_WARNING_CODE));

  const below15 = diagnoseYearbookRepresentativeness({
    categories: [
      { category: '青年群体', sampleCount: 448, yearbookTarget: 30.0 }, // 44.8% vs 30.0% -> +14.8%
      { category: '中老年群体', sampleCount: 552, yearbookTarget: 70.0 },
    ],
  });
  assert.equal(below15.hasSevereDeviation, false);
  assert.equal(below15.warningCodes.includes(YEARBOOK_DEVIATION_WARNING_CODE), false);
});

test('10. yearbookTarget scale invariance: proportions (0..1), percentages (0..100), and population counts yield identical weights & Kish Deff_w', () => {
  const counts = [180, 210, 110];
  const asProp = buildPostStratificationBooktabs({
    categories: [
      { category: '高职专科', sampleCount: counts[0], yearbookTarget: 0.25 },
      { category: '普通本科', sampleCount: counts[1], yearbookTarget: 0.55 },
      { category: '硕士及以上', sampleCount: counts[2], yearbookTarget: 0.20 },
    ],
  });
  const asPct = buildPostStratificationBooktabs({
    categories: [
      { category: '高职专科', sampleCount: counts[0], yearbookTarget: 25 },
      { category: '普通本科', sampleCount: counts[1], yearbookTarget: 55 },
      { category: '硕士及以上', sampleCount: counts[2], yearbookTarget: 20 },
    ],
  });
  const asPop = buildPostStratificationBooktabs({
    categories: [
      { category: '高职专科', sampleCount: counts[0], yearbookTarget: 125000 },
      { category: '普通本科', sampleCount: counts[1], yearbookTarget: 275000 },
      { category: '硕士及以上', sampleCount: counts[2], yearbookTarget: 100000 },
    ],
  });

  assert.ok(Math.abs(asProp.diagnosis.chiSquare - asPct.diagnosis.chiSquare) < 1e-12);
  assert.ok(Math.abs(asProp.diagnosis.chiSquare - asPop.diagnosis.chiSquare) < 1e-12);
  assert.ok(Math.abs(asProp.kishSummary.nEff - asPop.kishSummary.nEff) < 1e-12);
  assert.ok(Math.abs(asProp.deffW - asPop.deffW) < 1e-12);
});

test('11. Kish effective sample size n_eff and Deff_w = 1 + CV² match ./sampling-weights.ts kish() to machine precision', () => {
  const res = buildPostStratificationBooktabs({
    categories: [
      { category: '城区核心街道', sampleCount: 320, yearbookTarget: 40 },
      { category: '近郊新城街道', sampleCount: 120, yearbookTarget: 35 },
      { category: '远郊乡镇片区', sampleCount: 60, yearbookTarget: 25 },
    ],
  });
  const directKish = kish(res.weights);
  assert.equal(res.weights.length, 500);
  assert.ok(Math.abs(res.weights.reduce((a, b) => a + b, 0) - 500) < 1e-9);
  assert.ok(Math.abs(res.kishSummary.nEff - directKish.nEff) < 1e-12);
  assert.ok(Math.abs(res.deffW - directKish.deff) < 1e-12);
  assert.ok(Math.abs(res.deffW - (1 + res.kishSummary.cv ** 2)) < 1e-12);
  assert.ok(Math.abs(res.kishSummary.nEff - 500 / res.deffW) < 1e-10);
});

test('12. respondent-level sampleCells + yearbookTargets + unequal baseWeights calibrates cleanly', () => {
  const sampleCells = [
    ...new Array(50).fill('独居长者'),
    ...new Array(150).fill('与配偶或子女同住'),
  ];
  const baseWeights = sampleCells.map((_, i) => (i < 50 ? 1.2 : 0.95));
  const res = buildPostStratificationBooktabs({
    dimensionName: '居住方式',
    sampleCells,
    yearbookTargets: { 独居长者: 35, 与配偶或子女同住: 65 },
    baseWeights,
  });
  assert.equal(res.calibrationMethod, 'postStratify');
  assert.equal(res.weights.length, 200);
  assert.ok(Math.abs(res.categorySummaries[0].afterPct - 35.0) < 1e-9);
  assert.ok(Math.abs(res.categorySummaries[1].afterPct - 65.0) < 1e-9);
  assertNationalAwardExhibitHygiene(res, 'respondent-level postStratify');
});

test('13. multi-margin Raking (IPF via ./sampling-weights.ts rake) simultaneously calibrates gender and age margins', () => {
  const ageCells = [
    ...new Array(80).fill('青年组'),
    ...new Array(70).fill('中年组'),
    ...new Array(50).fill('银发组'),
  ];
  const genderCells = ageCells.map((_, idx) => (idx % 5 < 3 ? '女性' : '男性'));

  const res = buildPostStratificationBooktabs({
    dimensionName: '年龄组',
    sampleCells: ageCells,
    yearbookTargets: { 青年组: 30, 中年组: 45, 银发组: 25 },
    rakeMargins: [
      { name: '年龄组', values: ageCells, targets: { 青年组: 30, 中年组: 45, 银发组: 25 } },
      { name: '性别', values: genderCells, targets: { 女性: 49, 男性: 51 } },
    ],
  });

  assert.equal(res.calibrationMethod, 'rake');
  assert.equal(res.weights.length, 200);
  const totalW = res.weights.reduce((a, b) => a + b, 0);
  const femaleShare = res.weights.reduce((acc, w, i) => acc + (genderCells[i] === '女性' ? w : 0), 0) / totalW;
  assert.ok(Math.abs(femaleShare - 0.49) < 1e-6);
  assert.ok(Math.abs(res.categorySummaries[0].afterPct - 30.0) < 1e-5);
  assert.match(res.note, /多维迭代比例拟合（Raking）/u);
  assertNationalAwardExhibitHygiene(res, 'multi-margin rake');
});

test('14. extreme weight trimming (trimCap via ./sampling-weights.ts trimWeights) caps max weight, preserves total, and lowers Deff_w', () => {
  const spec = {
    dimensionName: '区域层级',
    categories: [
      { category: '中心城区', sampleCount: 380, yearbookTarget: 40 },
      { category: '县城驻地', sampleCount: 100, yearbookTarget: 35 },
      { category: '偏远行政村', sampleCount: 20, yearbookTarget: 25 }, // raw weight = 25 / 4 = 6.25
    ],
  };
  const untrimmed = buildPostStratificationBooktabs(spec);
  const trimmed = buildPostStratificationBooktabs({ ...spec, trimCap: 3.0 });

  assert.ok(untrimmed.weightRange[1] > 6.0);
  assert.ok(trimmed.weightRange[1] <= 3.0 + 1e-9);
  assert.equal(trimmed.trimmedCount, 20);
  assert.ok(Math.abs(trimmed.weights.reduce((a, b) => a + b, 0) - 500) < 1e-8);
  assert.ok(trimmed.deffW < untrimmed.deffW, 'Trimming extreme weights must reduce variance inflation Deff_w');
  assert.ok(trimmed.kishSummary.nEff > untrimmed.kishSummary.nEff);
  assert.match(trimmed.note, /保总截尾平滑/u);
});

test('15. census-scale (>50,000) category counts use exact frequency-weighted Kish formula cleanly and fast', () => {
  const large = buildPostStratificationBooktabs({
    dimensionName: '大规模线上样本',
    categories: [
      { category: '华东片区', sampleCount: 35000, yearbookTarget: 32 },
      { category: '华南片区', sampleCount: 25000, yearbookTarget: 28 },
      { category: '中西部片区', sampleCount: 20000, yearbookTarget: 40 },
    ],
  });
  assert.equal(large.diagnosis.n, 80000);
  assert.ok(large.deffW > 1.0 && large.deffW < 1.25);
  assert.ok(Math.abs(large.kishSummary.nEff - 80000 / large.deffW) < 1e-6);
});

test('16. sparse expected counts (< 5 in > 20% of strata) trigger SPARSE_EXPECTED_CELLS warning', () => {
  const sparse = diagnoseYearbookRepresentativeness({
    categories: [
      { category: '主力人群', sampleCount: 36, yearbookTarget: 92 },
      { category: '高龄独居亚组', sampleCount: 4, yearbookTarget: 8 }, // expected = 40 * 0.08 = 3.2 < 5 (50% of cells)
    ],
  });
  assert.equal(sparse.expectedLt5Count, 1);
  assert.equal(sparse.expectedLt5Pct, 50);
  assert.ok(sparse.warningCodes.includes(SPARSE_EXPECTED_WARNING_CODE));
});

test('17. invalid yearbook inputs reject with pure Chinese error messages', () => {
  assert.throws(
    () => diagnoseYearbookRepresentativeness({ categories: [{ category: '单一组', sampleCount: 100, yearbookTarget: 100 }] }),
    /至少需要两个/u,
  );
  assert.throws(
    () =>
      diagnoseYearbookRepresentativeness({
        categories: [
          { category: '同名组', sampleCount: 50, yearbookTarget: 50 },
          { category: '同名组', sampleCount: 50, yearbookTarget: 50 },
        ],
      }),
    /重复出现/u,
  );
  assert.throws(
    () =>
      diagnoseYearbookRepresentativeness({
        categories: [
          { category: '正常组', sampleCount: 100, yearbookTarget: 60 },
          { category: '空样本组', sampleCount: 0, yearbookTarget: 40 },
        ],
      }),
    /样本频数须为正数/u,
  );
  assert.throws(
    () =>
      buildPostStratificationBooktabs({
        categories: [
          { category: '甲组', sampleCount: 60, yearbookTarget: 50 },
          { category: '乙组', sampleCount: 40, yearbookTarget: 50 },
        ],
        trimCap: 0.9,
      }),
    /大于 1/u,
  );
});

// ============================================================================
// Part III: Multi-Model Predictive Benchmark PK Booktabs (Tests 18–26)
// ============================================================================

test('18. computeBinaryFoldMetrics computes exact Mann-Whitney ROC AUC (with ties), macroF1, accuracy, and Brier score', () => {
  const yTrue = [0, 0, 0, 1, 1, 1];
  const yProb = [0.1, 0.3, 0.5, 0.5, 0.8, 0.9];
  const m = computeBinaryFoldMetrics(yTrue, yProb, 0.5);
  // Pairs: pos vs neg -> (0.5 vs 0.1,0.3 win=2, vs 0.5 tie=0.5) + (0.8 vs all 3 win=3) + (0.9 vs all 3 win=3) = 8.5 / 9
  assert.ok(Math.abs(m.auc - 8.5 / 9) < 1e-12);
  // At threshold >= 0.5: preds = [0, 0, 1, 1, 1, 1] -> TP=3, FP=1, TN=2, FN=0
  assert.ok(Math.abs(m.accuracy - 5 / 6) < 1e-12);
  const expectedF1Pos = 6 / 7;
  const expectedF1Neg = 4 / 5;
  assert.ok(Math.abs(m.macroF1 - (expectedF1Pos + expectedF1Neg) / 2) < 1e-12);
  const expectedBrier = (0.01 + 0.09 + 0.25 + 0.25 + 0.04 + 0.01) / 6;
  assert.ok(Math.abs(m.brier - expectedBrier) < 1e-12);
});

test('19. buildModelPkBooktabs weaves 5-fold mean±SD table for Logistic baseline vs Random Forest vs GBDT', () => {
  const pk = buildModelPkBooktabs({
    outcomeLabel: '社区助餐持续复购意愿',
    n: 816,
    cvFolds: 5,
    models: [
      {
        modelName: '二元 Logistic 回归（解释基线）',
        auc: [0.778, 0.791, 0.784, 0.772, 0.785],
        macroF1: [0.721, 0.735, 0.728, 0.719, 0.732],
        accuracy: [0.742, 0.756, 0.749, 0.738, 0.750],
        brier: [0.186, 0.179, 0.183, 0.189, 0.182],
      },
      {
        modelName: '随机森林',
        auc: [0.821, 0.834, 0.828, 0.816, 0.831],
        macroF1: [0.764, 0.776, 0.771, 0.758, 0.772],
        accuracy: [0.781, 0.794, 0.788, 0.775, 0.789],
        brier: [0.161, 0.154, 0.158, 0.165, 0.157],
      },
      {
        modelName: '梯度提升树',
        auc: [0.842, 0.856, 0.849, 0.838, 0.850],
        macroF1: [0.786, 0.798, 0.791, 0.780, 0.795],
        accuracy: [0.802, 0.815, 0.808, 0.796, 0.811],
        brier: [0.148, 0.141, 0.145, 0.152, 0.144],
      },
    ],
    shapTopFeatures: [
      { feature: '价格与补贴规则透明度', meanAbsShap: 0.412, inflectionNote: '评分跨越 3.8 分后边际正向贡献显著跃升' },
      { feature: '热链配送准点稳定性', meanAbsShap: 0.329, inflectionNote: '准点率低于 85% 区间呈陡峭负向惩罚' },
    ],
  });

  assert.equal(pk.baselineModelName, '二元 Logistic 回归（解释基线）');
  assert.equal(pk.bestAucModelName, '梯度提升树');
  assert.equal(pk.rows.length, 3);
  assert.equal(pk.rows[0][5], '解释基线');
  assert.equal(pk.rows[2][5], '+0.065');
  assert.match(pk.headers[1], /五折均值±SD/u);
  assert.match(pk.shapInterpretation, /SHAP/u);
  assert.match(pk.shapInterpretation, /价格与补贴规则透明度/u);
  assert.equal(pk.warningCodes.length, 0);
  assertNationalAwardExhibitHygiene(pk, '3-model PK Booktabs');
});

test('20. canonicalizeModelName maps English shorthand (Logit / RF / XGBoost) to Chinese canonical names and respects preserveCustomModelNames', () => {
  const mapped = buildModelPkBooktabs({
    n: 420,
    models: [
      {
        modelName: 'Binary Logit',
        auc: { mean: 0.76, sd: 0.02 },
        macroF1: { mean: 0.71, sd: 0.02 },
        accuracy: { mean: 0.73, sd: 0.02 },
        brier: { mean: 0.19, sd: 0.01 },
      },
      {
        modelName: 'Random Forest',
        auc: { mean: 0.81, sd: 0.02 },
        macroF1: { mean: 0.75, sd: 0.02 },
        accuracy: { mean: 0.77, sd: 0.02 },
        brier: { mean: 0.17, sd: 0.01 },
      },
      {
        modelName: 'XGBoost',
        auc: { mean: 0.83, sd: 0.018 },
        macroF1: { mean: 0.77, sd: 0.019 },
        accuracy: { mean: 0.79, sd: 0.017 },
        brier: { mean: 0.155, sd: 0.009 },
      },
    ],
  });
  assert.deepEqual(
    mapped.models.map(m => m.canonicalName),
    ['二元 Logistic 回归（解释基线）', '随机森林', '梯度提升树'],
  );

  const custom = buildModelPkBooktabs({
    n: 420,
    preserveCustomModelNames: true,
    models: [
      {
        modelName: 'Firth 惩罚 Logistic 基线',
        auc: { mean: 0.76, sd: 0.02 },
        macroF1: { mean: 0.71, sd: 0.02 },
        accuracy: { mean: 0.73, sd: 0.02 },
        brier: { mean: 0.19, sd: 0.01 },
      },
      {
        modelName: '轻量梯度提升机',
        auc: { mean: 0.82, sd: 0.02 },
        macroF1: { mean: 0.76, sd: 0.02 },
        accuracy: { mean: 0.78, sd: 0.02 },
        brier: { mean: 0.16, sd: 0.01 },
      },
    ],
  });
  assert.equal(custom.models[0].canonicalName, 'Firth 惩罚 Logistic 基线');
});

test('21. end-to-end 5-fold out-of-fold prediction evaluation chains cleanly into buildModelPkBooktabs', () => {
  const prng = makeSeededPrng(20260501);
  const logitAuc = [];
  const logitF1 = [];
  const logitAcc = [];
  const logitBrier = [];
  const gbdtAuc = [];
  const gbdtF1 = [];
  const gbdtAcc = [];
  const gbdtBrier = [];

  for (let fold = 0; fold < 5; fold++) {
    const yTrue = [];
    const pLogit = [];
    const pGbdt = [];
    for (let i = 0; i < 60; i++) {
      const x1 = makeStandardNormal(prng);
      const x2 = makeStandardNormal(prng);
      const latent = 0.8 * x1 + 0.5 * (x2 * x2 - 1) + 0.3 * makeStandardNormal(prng);
      const y = latent > 0 ? 1 : 0;
      yTrue.push(y);
      pLogit.push(1 / (1 + Math.exp(-(0.75 * x1))));
      pGbdt.push(1 / (1 + Math.exp(-(0.8 * x1 + 0.45 * (x2 * x2 - 1)))));
    }
    const mL = computeBinaryFoldMetrics(yTrue, pLogit);
    const mG = computeBinaryFoldMetrics(yTrue, pGbdt);
    logitAuc.push(mL.auc);
    logitF1.push(mL.macroF1);
    logitAcc.push(mL.accuracy);
    logitBrier.push(mL.brier);
    gbdtAuc.push(mG.auc);
    gbdtF1.push(mG.macroF1);
    gbdtAcc.push(mG.accuracy);
    gbdtBrier.push(mG.brier);
  }

  const pk = buildModelPkBooktabs({
    n: 300,
    models: [
      { modelName: '二元 Logistic 回归（解释基线）', auc: logitAuc, macroF1: logitF1, accuracy: logitAcc, brier: logitBrier },
      { modelName: '梯度提升树', auc: gbdtAuc, macroF1: gbdtF1, accuracy: gbdtAcc, brier: gbdtBrier },
    ],
  });
  assert.equal(pk.bestAucModelName, '梯度提升树');
  assert.ok(pk.models[1].deltaAucVsBaseline > 0);
  assert.ok(pk.models[1].deltaBrierVsBaseline < 0);
});

test('22. SHAP marginal inflection narrative works both with and without shapTopFeatures while staying strictly non-causal', () => {
  const withoutFeatures = buildModelPkBooktabs({
    n: 500,
    models: [
      { modelName: '二元 Logistic 回归（解释基线）', auc: { mean: 0.75, sd: 0.02 }, macroF1: { mean: 0.70, sd: 0.02 }, accuracy: { mean: 0.72, sd: 0.02 }, brier: { mean: 0.20, sd: 0.01 } },
      { modelName: '梯度提升树', auc: { mean: 0.81, sd: 0.02 }, macroF1: { mean: 0.76, sd: 0.02 }, accuracy: { mean: 0.78, sd: 0.02 }, brier: { mean: 0.16, sd: 0.01 } },
    ],
  });
  assert.match(withoutFeatures.shapInterpretation, /PDP/u);
  assert.doesNotMatch(withoutFeatures.shapInterpretation, CAUSAL_OVERREACH_RE);
  assertNationalAwardExhibitHygiene(withoutFeatures, 'PK without explicit SHAP list');
});

test('23. near-1.000 tree accuracy/AUC triggers MODEL_PK_CIRCULAR_LEAKAGE_SUSPECT warning (catching KMeans+GBDT circularity)', () => {
  const leaked = buildModelPkBooktabs({
    n: 600,
    models: [
      { modelName: '二元 Logistic 回归（解释基线）', auc: { mean: 0.78, sd: 0.02 }, macroF1: { mean: 0.73, sd: 0.02 }, accuracy: { mean: 0.75, sd: 0.02 }, brier: { mean: 0.18, sd: 0.01 } },
      { modelName: '梯度提升树', auc: { mean: 0.999, sd: 0.001 }, macroF1: { mean: 0.998, sd: 0.002 }, accuracy: { mean: 0.998, sd: 0.002 }, brier: { mean: 0.001, sd: 0.001 } },
    ],
  });
  assert.ok(leaked.warningCodes.includes(MODEL_PK_LEAKAGE_WARNING_CODE));
  assert.match(leaked.warnings[0], /循环自证泄露/u);
});

test('24. summary { mean, sd } input matches fold-array input identically when mean and sample SD agree', () => {
  const folds = [0.78, 0.80, 0.82, 0.79, 0.81];
  const mean = 0.8;
  const sd = Math.sqrt(folds.reduce((acc, v) => acc + (v - mean) ** 2, 0) / 4);
  const fromArray = buildModelPkBooktabs({
    n: 400,
    models: [
      { modelName: 'Logistic', auc: folds, macroF1: folds, accuracy: folds, brier: [0.18, 0.18, 0.18, 0.18, 0.18] },
      { modelName: 'RF', auc: [0.83, 0.83, 0.83, 0.83, 0.83], macroF1: folds, accuracy: folds, brier: [0.16, 0.16, 0.16, 0.16, 0.16] },
    ],
  });
  const fromSummary = buildModelPkBooktabs({
    n: 400,
    models: [
      { modelName: 'Logistic', auc: { mean, sd }, macroF1: { mean, sd }, accuracy: { mean, sd }, brier: { mean: 0.18, sd: 0 } },
      { modelName: 'RF', auc: { mean: 0.83, sd: 0 }, macroF1: { mean, sd }, accuracy: { mean, sd }, brier: { mean: 0.16, sd: 0 } },
    ],
  });
  assert.deepEqual(fromArray.rows, fromSummary.rows);
});

test('25. omitting parametric Logistic baseline throws pure Chinese guard error', () => {
  assert.throws(
    () =>
      buildModelPkBooktabs({
        n: 300,
        models: [
          { modelName: '随机森林', auc: { mean: 0.81, sd: 0.02 }, macroF1: { mean: 0.75, sd: 0.02 }, accuracy: { mean: 0.77, sd: 0.02 }, brier: { mean: 0.17, sd: 0.01 } },
          { modelName: '梯度提升树', auc: { mean: 0.83, sd: 0.02 }, macroF1: { mean: 0.77, sd: 0.02 }, accuracy: { mean: 0.79, sd: 0.02 }, brier: { mean: 0.15, sd: 0.01 } },
        ],
      }),
    /二元 Logistic 回归（解释基线）/u,
  );
});

test('26. invalid buildModelPkBooktabs and computeBinaryFoldMetrics inputs throw pure Chinese errors', () => {
  assert.throws(() => computeBinaryFoldMetrics([0, 1], [0.2, 0.8]), /至少包含 4 条样本/u);
  assert.throws(() => computeBinaryFoldMetrics([1, 1, 1, 1], [0.6, 0.7, 0.8, 0.9]), /同时包含正类/u);
  assert.throws(
    () =>
      buildModelPkBooktabs({
        n: 12,
        models: [
          { modelName: 'Logistic', auc: { mean: 0.75, sd: 0.02 }, macroF1: { mean: 0.7, sd: 0.02 }, accuracy: { mean: 0.7, sd: 0.02 }, brier: { mean: 0.2, sd: 0.01 } },
          { modelName: 'RF', auc: { mean: 0.8, sd: 0.02 }, macroF1: { mean: 0.75, sd: 0.02 }, accuracy: { mean: 0.75, sd: 0.02 }, brier: { mean: 0.18, sd: 0.01 } },
        ],
      }),
    /不小于 20/u,
  );
  assert.throws(
    () =>
      buildModelPkBooktabs({
        n: 200,
        models: [
          { modelName: 'Logistic', auc: { mean: 1.2, sd: 0.02 }, macroF1: { mean: 0.7, sd: 0.02 }, accuracy: { mean: 0.7, sd: 0.02 }, brier: { mean: 0.2, sd: 0.01 } },
          { modelName: 'RF', auc: { mean: 0.8, sd: 0.02 }, macroF1: { mean: 0.75, sd: 0.02 }, accuracy: { mean: 0.75, sd: 0.02 }, brier: { mean: 0.18, sd: 0.01 } },
        ],
      }),
    /0 至 1/u,
  );
});

// ============================================================================
// Part IV: Bootstrap 5000 Mediation Decomposition Booktabs (Tests 27–36)
// ============================================================================

test('27. raw micro-data 5000-resample Bootstrap identifies Partial Mediation (部分中介效应) and satisfies exact c = c\' + a×b', () => {
  const prng = makeSeededPrng(101);
  const n = 220;
  const x = [];
  const m = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const xi = makeStandardNormal(prng);
    const mi = 0.62 * xi + 0.7 * makeStandardNormal(prng);
    const yi = 0.38 * xi + 0.55 * mi + 0.7 * makeStandardNormal(prng);
    x.push(xi);
    m.push(mi);
    y.push(yi);
  }

  const res = buildMediationBootstrapBooktabs({
    predictorName: '规则透明度感知',
    mediatorName: '平台制度信任',
    outcomeName: '持续使用意愿',
    x,
    m,
    y,
  });

  assert.equal(res.iterations, 5000);
  assert.equal(res.n, 220);
  assert.equal(res.mediationType, '部分中介效应');
  assert.equal(res.indirectEffectAB.significant, true);
  assert.ok(res.indirectEffectAB.ci95[0] > 0);
  assert.ok(Math.abs(res.totalEffectC.estimate - (res.directEffectCPrime.estimate + res.indirectEffectAB.estimate)) < 1e-12);
  assert.ok(res.effectRatio !== null && res.effectRatio > 0.2 && res.effectRatio < 0.8);
  assert.match(res.effectRatioLabel, /^中介占比 \d+\.\d%$/u);
  assertNationalAwardExhibitHygiene(res, 'Bootstrap 5000 partial mediation');
});

test('28. raw micro-data 5000-resample Bootstrap identifies Full Mediation (完全中介效应) when direct path c\' is null', () => {
  const prng = makeSeededPrng(202);
  const n = 220;
  const x = [];
  const m = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const xi = makeStandardNormal(prng);
    const mi = 0.72 * xi + 0.65 * makeStandardNormal(prng);
    const yi = 0.01 * xi + 0.68 * mi + 0.75 * makeStandardNormal(prng);
    x.push(xi);
    m.push(mi);
    y.push(yi);
  }

  const res = buildMediationBootstrapBooktabs({
    predictorName: '界面适老清晰度',
    mediatorName: '操作自我效能感',
    outcomeName: '独立使用意愿',
    x,
    m,
    y,
  });

  assert.equal(res.iterations, 5000);
  assert.equal(res.mediationType, '完全中介效应');
  assert.equal(res.indirectEffectAB.significant, true);
  assert.ok(res.directEffectCPrime.ci95[0] <= 0 && res.directEffectCPrime.ci95[1] >= 0);
  assertNationalAwardExhibitHygiene(res, 'Bootstrap 5000 full mediation');
});

test('29. raw micro-data 5000-resample Bootstrap identifies Suppression / Competitive Mediation (遮掩效应) when ab and c\' have opposite signs', () => {
  const prng = makeSeededPrng(303);
  const n = 240;
  const x = [];
  const m = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const xi = makeStandardNormal(prng);
    const mi = 0.68 * xi + 0.65 * makeStandardNormal(prng);
    const yi = -0.46 * xi + 0.64 * mi + 0.65 * makeStandardNormal(prng);
    x.push(xi);
    m.push(mi);
    y.push(yi);
  }

  const res = buildMediationBootstrapBooktabs({
    predictorName: '高频算法弹窗提醒',
    mediatorName: '关键节点知晓度',
    outcomeName: '用户长期留存评分',
    x,
    m,
    y,
  });

  assert.equal(res.mediationType, '遮掩效应');
  assert.ok(res.indirectEffectAB.estimate > 0);
  assert.ok(res.directEffectCPrime.estimate < 0);
  assert.match(res.effectRatioLabel, /^遮掩比 \|ab\/c'\| = \d+\.\d%$/u);
  assert.match(res.note, /遮掩效应/u);
  assertNationalAwardExhibitHygiene(res, 'Bootstrap 5000 suppression mediation');
});

test('30. raw micro-data 5000-resample Bootstrap identifies Null Mediation (中介效应不成立) when path a is near zero', () => {
  const prng = makeSeededPrng(404);
  const n = 200;
  const x = [];
  const m = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const xi = makeStandardNormal(prng);
    const mi = makeStandardNormal(prng); // independent of x
    const yi = 0.52 * xi + 0.40 * mi + 0.7 * makeStandardNormal(prng);
    x.push(xi);
    m.push(mi);
    y.push(yi);
  }

  const res = buildMediationBootstrapBooktabs({
    predictorName: '餐品口味评价',
    mediatorName: '无关外部天气感知',
    outcomeName: '复购意愿',
    x,
    m,
    y,
  });

  assert.equal(res.mediationType, '中介效应不成立');
  assert.equal(res.indirectEffectAB.significant, false);
  assert.ok(res.indirectEffectAB.ci95[0] <= 0 && res.indirectEffectAB.ci95[1] >= 0);
  assertNationalAwardExhibitHygiene(res, 'Bootstrap 5000 null mediation');
});

test('31. fixed PRNG seed guarantees bit-for-bit reproducible 5000-resample Bootstrap SE and 95% CI across runs', () => {
  const prng = makeSeededPrng(505);
  const x = Array.from({ length: 120 }, () => makeStandardNormal(prng));
  const m = x.map(v => 0.55 * v + 0.7 * makeStandardNormal(prng));
  const y = x.map((v, i) => 0.3 * v + 0.5 * m[i] + 0.7 * makeStandardNormal(prng));

  const run1 = buildMediationBootstrapBooktabs({ x, m, y, seed: 20261127 });
  const run2 = buildMediationBootstrapBooktabs({ x, m, y, seed: 20261127 });
  const run3 = buildMediationBootstrapBooktabs({ x, m, y, seed: 99999999 });

  assert.deepEqual(run1.indirectEffectAB, run2.indirectEffectAB);
  assert.equal(run1.markdown, run2.markdown);
  assert.equal(run1.latexBooktabs, run2.latexBooktabs);
  // Point estimate is sample-invariant while Monte Carlo SE shifts slightly under a different seed
  assert.equal(run1.indirectEffectAB.estimate, run3.indirectEffectAB.estimate);
  assert.notEqual(run1.indirectEffectAB.bootSe, run3.indirectEffectAB.bootSe);
});

test('32. Frisch-Waugh-Lovell covariate adjustment removes confounding bias in mediation decomposition', () => {
  const prng = makeSeededPrng(606);
  const n = 260;
  const confounder = Array.from({ length: n }, () => makeStandardNormal(prng));
  // True x->m is 0, m->y is 0, all apparent correlation comes from confounder!
  const x = confounder.map(z => 0.85 * z + 0.5 * makeStandardNormal(prng));
  const m = confounder.map(z => 0.85 * z + 0.5 * makeStandardNormal(prng));
  const y = confounder.map(z => 0.85 * z + 0.5 * makeStandardNormal(prng));

  const unadjusted = buildMediationBootstrapBooktabs({ x, m, y, iterations: 1500 });
  const adjusted = buildMediationBootstrapBooktabs({ x, m, y, covariates: [confounder], iterations: 1500 });

  assert.equal(unadjusted.indirectEffectAB.significant, true, 'Unadjusted confounded mediation falsely appears significant');
  assert.equal(adjusted.indirectEffectAB.significant, false, 'Covariate-adjusted mediation removes spurious indirect path');
  assert.equal(adjusted.mediationType, '中介效应不成立');
});

test('33. summary-mode buildMediationBootstrapBooktabs & classifyMediationEffect cover all 4 verdicts and sub-5000 warning', () => {
  const partial = buildMediationBootstrapBooktabs({
    predictorName: '前置仓温控完好度',
    mediatorName: '生鲜品质信任',
    outcomeName: '月度高频复购',
    n: 640,
    iterations: 1000, // < 5000 triggers recommendation warning
    totalEffectC: { estimate: 0.482, se: 0.052, ci95: [0.380, 0.584], p: 1e-12 },
    directEffectCPrime: { estimate: 0.270, se: 0.055, ci95: [0.162, 0.378], p: 0.00001 },
    indirectEffectAB: { estimate: 0.212, bootSe: 0.038, ci95: [0.141, 0.290] },
    pathA: { estimate: 0.530, se: 0.048, p: 1e-14 },
    pathB: { estimate: 0.400, se: 0.051, p: 1e-11 },
  });

  assert.equal(partial.mediationType, '部分中介效应');
  assert.equal(partial.rows.length, 5, 'Includes c, a, b, c\', and a×b rows when pathA & pathB are provided');
  assert.equal(partial.warnings.length, 1);
  assert.match(partial.warnings[0], /5000/u);
  assertNationalAwardExhibitHygiene(partial, 'summary-mode mediation');

  const fullVerdict = classifyMediationEffect({
    totalC: 0.35,
    directCPrime: 0.04,
    directCi95: [-0.06, 0.14],
    directP: 0.42,
    indirectAB: 0.31,
    indirectCi95: [0.21, 0.42],
  });
  assert.equal(fullVerdict.mediationType, '完全中介效应');
});

test('34. nonCausalInterpretation across mediation and SHAP interpretation across model PK contain zero causal overreach or raw **', () => {
  const med = buildMediationBootstrapBooktabs({
    predictorName: '导览清晰度',
    mediatorName: '游览沉浸感',
    outcomeName: '重游推荐意愿',
    n: 512,
    totalEffectC: { estimate: 0.410, se: 0.049, ci95: [0.314, 0.506], p: 1e-10 },
    directEffectCPrime: { estimate: 0.220, se: 0.052, ci95: [0.118, 0.322], p: 0.0002 },
    indirectEffectAB: { estimate: 0.190, bootSe: 0.034, ci95: [0.126, 0.260] },
  });
  assert.doesNotMatch(med.nonCausalInterpretation, CAUSAL_OVERREACH_RE);
  assert.doesNotMatch(med.nonCausalInterpretation, RAW_BOLD_MARKDOWN_RE);
  assert.doesNotMatch(med.nonCausalInterpretation, FORBIDDEN_BRACKETS_RE);
  assert.match(med.nonCausalInterpretation, /5000/u);
});

test('35. extreme chi-square and t-statistics never underflow to p = 0.000 in table cells or footnotes', () => {
  const hugeSkew = buildPostStratificationBooktabs({
    categories: [
      { category: '甲类', sampleCount: 900, yearbookTarget: 20 },
      { category: '乙类', sampleCount: 100, yearbookTarget: 80 },
    ],
  });
  assert.equal(hugeSkew.diagnosis.pValue, 0);
  assert.equal(hugeSkew.diagnosis.pFormatted, 'p < 0.0001');
  assert.doesNotMatch(hugeSkew.markdown + hugeSkew.latexBooktabs, ZERO_P_ARTIFACT_RE);

  const hugeMed = buildMediationBootstrapBooktabs({
    predictorName: 'X',
    mediatorName: 'M',
    outcomeName: 'Y',
    n: 1000,
    totalEffectC: { estimate: 0.95, se: 0.02, ci95: [0.91, 0.99], p: 0 },
    directEffectCPrime: { estimate: 0.45, se: 0.02, ci95: [0.41, 0.49], p: 0 },
    indirectEffectAB: { estimate: 0.50, bootSe: 0.02, ci95: [0.46, 0.54] },
  });
  assert.doesNotMatch(hugeMed.markdown + hugeMed.latexBooktabs, ZERO_P_ARTIFACT_RE);
  assert.match(hugeMed.markdown, /p < 0\.0001/u);
});

test('36. malformed or collinear mediation inputs throw pure Chinese errors cleanly', () => {
  assert.throws(
    () => buildMediationBootstrapBooktabs({ x: [1, 2, 3], m: [1, 2, 3], y: [1, 2, 3] }),
    /不少于 20/u,
  );
  const constVec = new Array(30).fill(5);
  const seqVec = Array.from({ length: 30 }, (_, i) => i + 1);
  assert.throws(
    () => buildMediationBootstrapBooktabs({ x: constVec, m: seqVec, y: seqVec }),
    /方差为零或完全共线/u,
  );
  assert.throws(
    () =>
      buildMediationBootstrapBooktabs({
        predictorName: 'X',
        mediatorName: 'M',
        outcomeName: 'Y',
        n: 200,
        iterations: 100,
        totalEffectC: { estimate: 0.4, se: 0.05, ci95: [0.3, 0.5] },
        directEffectCPrime: { estimate: 0.2, se: 0.05, ci95: [0.1, 0.3] },
        indirectEffectAB: { estimate: 0.2, bootSe: 0.04, ci95: [0.12, 0.28] },
      }),
    /500 至 50000/u,
  );
  assert.throws(
    () =>
      buildMediationBootstrapBooktabs({
        predictorName: 'X',
        mediatorName: 'M',
        outcomeName: 'Y',
        n: 200,
        totalEffectC: { estimate: 0.4, se: 0.05, ci95: [0.6, 0.2] },
        directEffectCPrime: { estimate: 0.2, se: 0.05, ci95: [0.1, 0.3] },
        indirectEffectAB: { estimate: 0.2, bootSe: 0.04, ci95: [0.12, 0.28] },
      }),
    /格式无效/u,
  );
});
