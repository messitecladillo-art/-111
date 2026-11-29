/**
 * CI-FE-37 — 调节简单斜率、多亚组异质性、准自然实验双重差分（DID）与 8 类高阶入稿永久护栏
 * （Heterogeneity, Moderated Simple Slopes, Quasi-Experimental DID & 8-Method Insert Guard）
 *
 * 锁死以下核心契约：
 * 1. AST 纯叶子依赖与零首屏污染：heterogeneity-moderation-did.ts 仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 绝不值导入 katex/omml/docx/pptxgenjs；
 * 2. 逐行缺失剔除（零均值插补）：NaN / null / undefined 与自定义缺失码严格逐行剔除并披露剔除行数，
 *    与手工预过滤完整案例结果逐位完全相等；
 * 3. 调节简单斜率（Aiken & West, 1991）：强制均值中心化（Xc, Wc）大幅压降非本质共线性 VIF，
 *    输出中心化前后 VIF 对比、ΔR² 增量 F 检验及 -1 SD / Mean / +1 SD 三档简单斜率与 95% 置信区间；
 * 4. 多亚组异质性：分亚组估计关联斜率 β_g、95% CI、n_g，自动触发 n_g < 30 小样本警示，
 *    并核算跨组交互增量 F 检验 p_interaction 与 Cochran Q / I²；
 * 5. 准自然实验 DID：HC1 稳健标准误估计 Treat × Post 净关联 δ_DID，拒绝单期纯横截面硬套 DID，
 *    支持多期事前平行趋势联合检验 p_pre 与虚拟干预期 / 安慰剂结果变量证伪核验；
 * 6. 8 类方法全栈入稿闭环：16 条独立公式 100% 通过 texProblem === null 与 Word 原生 OMML 转换，
 *    全量通过 applyReportInsert、verifyResearchQuality、模拟数据诚实标注及学术散文零越界审查。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import {
  DID_PARALLEL_TREND_VIOLATED_WARNING,
  DID_PLACEBO_SIGNIFICANT_WARNING,
  DID_SINGLE_PRE_PERIOD_WARNING,
  MODERATION_POST_CENTERING_VIF_WARNING,
  MODERATION_PRE_CENTERING_VIF_RESOLVED,
  SUBGROUP_INTERACTION_SIGNIFICANT,
  SUBGROUP_SMALL_SAMPLE_WARNING,
  buildDidQuasiExperimentBooktabs,
  buildModeratedSimpleSlopesBooktabs,
  buildSubgroupHeterogeneityBooktabs,
  computeDidQuasiExperiment,
  computeModeratedSimpleSlopes,
  computePredictorVifs,
  computeSubgroupHeterogeneity,
} from '../lib/heterogeneity-moderation-did.ts';
import {
  GRAND_FINALS_METHODS,
  GRAND_FINALS_NODES,
  computeAndBuildGrandFinalsBundle,
  grandFinalsColumns,
  grandFinalsInsert,
  inspectNumericPeriods,
  inspectStratumCategories,
  runGrandFinalsMethod,
} from '../lib/grand-finals-insert.ts';
import { texProblem, texToOmml } from '../lib/omml.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, SURVEY_LIMITS } from '../lib/survey-analysis.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE_PATH = path.join(FRONTEND_ROOT, 'lib', 'heterogeneity-moderation-did.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const RAW_BOLD_MARKDOWN_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{6}\b/u;
const QA_SLASH_TOKEN_RE = /Q\/A/iu;
const CAUSAL_OVERREACH_RE = /(?:导致|直接驱动|引起|诱发|证明因果|确立因果|彻底消除内生性)/u;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bDAG\b|\bBYOK\b|\bAtypica\b|\bBento\b|\bTraceback\b|算子|沙盒|提示词|大模型)/iu;

const VALID_HEX_HASH = 'c'.repeat(64);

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

/** 构造覆盖全部 8 类总决赛方法的多期多维确定性调查数据表（160 行） */
function buildEightMethodSurveyFixture(seed = 202637) {
  const prng = makePrng(seed);
  const headers = [
    'city_tier', // 0: 分层列（一线城市 n=70 / 二线城市 n=68 / 县域乡镇 n=22 < 30 小样本）
    'treat_pilot', // 1: 0/1 处理组
    'survey_wave', // 2: 观测期 1, 2, 3, 4（分界期 = 3）
    'service_clarity', // 3: 核心自变量 X（均值约 3.8，正偏以制造未中心化高 VIF）
    'digital_literacy', // 4: 调节变量 W（均值约 3.6）
    'inst_trust', // 5: 中介变量 M
    'satisfaction_y', // 6: 核心因变量 Y
    'commute_cov', // 7: 控制协变量 C1
    'placebo_unrelated', // 8: 安慰剂结果变量（与政策交互无关）
    'kano_f1', // 9: KANO 正向题
    'kano_d1', // 10: KANO 反向题
  ];

  const lines = [headers.join(',')];
  for (let i = 0; i < 160; i++) {
    const cityTier = i < 70 ? '一线城市' : i < 138 ? '二线城市' : '县域乡镇';
    const wave = (i % 4) + 1;
    const cov = 2.5 + 0.7 * randNormal(prng);
    const pTreat = 1 / (1 + Math.exp(-(-0.15 + 0.55 * (cov - 2.5))));
    const treat = i < 8 ? (i % 2) : prng() < pTreat ? 1 : 0;

    const x = 3.8 + 0.65 * randNormal(prng);
    const w = 3.6 + 0.7 * randNormal(prng);
    const m = 1.0 + 0.58 * x + 0.22 * cov + 0.35 * randNormal(prng);

    const post = wave >= 3 ? 1 : 0;
    const tierSlopeBoost = cityTier === '一线城市' ? 0.55 : cityTier === '二线城市' ? 0.15 : -0.35;
    const y =
      1.2 +
      (0.42 + tierSlopeBoost) * (x - 3.8) +
      0.28 * (w - 3.6) +
      0.52 * (x - 3.8) * (w - 3.6) +
      0.38 * m +
      0.45 * treat +
      0.25 * wave +
      1.25 * treat * post +
      0.2 * cov +
      0.32 * randNormal(prng);

    const placeboY = 3.0 + 0.22 * treat + 0.12 * wave + 0.18 * cov + 0.45 * randNormal(prng);
    const kf1 = i % 3 === 0 ? 1 : 2;
    const kd1 = i % 5 === 0 ? 4 : 5;

    lines.push(
      [
        cityTier,
        String(treat),
        String(wave),
        x.toFixed(4),
        w.toFixed(4),
        m.toFixed(4),
        y.toFixed(4),
        cov.toFixed(4),
        placeboY.toFixed(4),
        String(kf1),
        String(kd1),
      ].join(','),
    );
  }

  const table = parseSurveyCsv(lines.join('\n'));
  table.columnLabels = {
    city_tier: '常住城市层级',
    treat_pilot: '智慧助餐试点社区',
    survey_wave: '追踪调查期次',
    service_clarity: '餐品公示清晰度',
    digital_literacy: '受访者数字素养',
    inst_trust: '社区治理信任度',
    satisfaction_y: '助餐综合满意度',
    commute_cov: '步行可达便利度',
    placebo_unrelated: '社区绿化无关评分',
    kano_f1: 'Q15_热链保温配送正向题',
    kano_d1: 'Q16_热链保温配送反向题',
  };
  return table;
}

function assertCleanAcademicText(text, label) {
  assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${label} contains forbidden brackets`);
  assert.doesNotMatch(text, ZERO_P_ARTIFACT_RE, `${label} contains p=0.000 artifact`);
  assert.doesNotMatch(text, RAW_BOLD_MARKDOWN_RE, `${label} contains raw **`);
  assert.doesNotMatch(text, RAW_HEX_COLOR_RE, `${label} contains raw hex color`);
  assert.doesNotMatch(text, QA_SLASH_TOKEN_RE, `${label} contains Q/A token`);
  assert.doesNotMatch(text, CAUSAL_OVERREACH_RE, `${label} contains causal overreach`);
  assert.doesNotMatch(text, FORBIDDEN_JARGON_RE, `${label} contains internal jargon`);
}

// ============================================================================
// Part I: AST 零重依赖叶子边界、纯 LF 与去技术化诊断纯度（Tests 1–6）
// ============================================================================

test('1. heterogeneity-moderation-did.ts is a pure mathematical leaf with zero heavy dependencies and pure LF', () => {
  const src = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'heterogeneity-moderation-did.ts must use pure LF');
  const sf = ts.createSourceFile('heterogeneity-moderation-did.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        valueImports.push(node.moduleSpecifier.text);
      }
    }
  });
  assert.deepEqual(valueImports.sort(), ['./empirical-exhibit-weaver.ts', './inference.ts']);
});

test('2. grand-finals-insert.ts avoids katex/omml/docx/pptxgenjs value imports and uses pure LF', () => {
  const src = fs.readFileSync(BRIDGE_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'grand-finals-insert.ts must use pure LF');
  const sf = ts.createSourceFile('grand-finals-insert.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        valueImports.push(node.moduleSpecifier.text);
      }
    }
  });
  assert.equal(
    valueImports.some(s => /(?:katex|omml|docx|pptxgenjs)/iu.test(s)),
    false,
    `Forbidden heavy value import in grand-finals-insert.ts: ${valueImports.join(', ')}`,
  );
  for (const requiredSpec of [
    './empirical-exhibit-weaver.ts',
    './heterogeneity-moderation-did.ts',
    './research-quality.ts',
    './specialty-models-weaver.ts',
    './survey-analysis.ts',
  ]) {
    assert.ok(valueImports.includes(requiredSpec), `Missing ${requiredSpec}`);
  }
});

test('3. AST error & refusal literal audit across both files guarantees 100% pure Chinese diagnostics', () => {
  for (const filePath of [ENGINE_PATH, BRIDGE_PATH]) {
    const src = fs.readFileSync(filePath, 'utf8');
    const sf = ts.createSourceFile(path.basename(filePath), src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let count = 0;
    function visit(node) {
      if (ts.isThrowStatement(node) && node.expression) {
        const txt = node.expression.getText(sf);
        count++;
        assert.doesNotMatch(txt, FORBIDDEN_BRACKETS_RE);
        assert.doesNotMatch(txt, FORBIDDEN_JARGON_RE);
        assert.doesNotMatch(txt, QA_SLASH_TOKEN_RE);
      }
      if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(sf) === 'refused' &&
        ts.isStringLiteralLike(node.initializer)
      ) {
        const msg = node.initializer.text;
        count++;
        assert.match(msg, /[\u4e00-\u9fa5]/u);
        assert.doesNotMatch(msg, FORBIDDEN_BRACKETS_RE);
        assert.doesNotMatch(msg, FORBIDDEN_JARGON_RE);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.ok(count >= 12, `Expected >= 12 checked diagnostics in ${path.basename(filePath)}, got ${count}`);
  }
});

test('4. GRAND_FINALS_METHODS and GRAND_FINALS_NODES expose >= 8 methods with aligned snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 8);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 8).map(m => [m.id, m.node, m.snapshotMethod]),
    [
      ['kano', 'diagnosis.evaluation', 'kano'],
      ['fsqca', 'drivers.model', 'fsqca'],
      ['mediation', 'drivers.model', 'mediation'],
      ['psm', 'drivers.model', 'psm'],
      ['post_stratify', 'sample.profile', 'post-stratify'],
      ['moderation', 'drivers.model', 'moderation-slopes'],
      ['subgroup_forest', 'compare.tests', 'subgroup-forest'],
      ['did', 'drivers.model', 'did-quasi-exp'],
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('5. grandFinalsColumns accurately distinguishes all columns vs Likert-scaled columns for moderation, subgroup_forest, and did', () => {
  assert.deepEqual(
    grandFinalsColumns({
      method: 'moderation',
      predictorCol: 3,
      moderatorCol: 4,
      outcomeCol: 6,
      covariateCols: [7],
    }),
    { all: [3, 4, 6, 7], scaled: [3, 4, 6] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'subgroup_forest',
      predictorCol: 3,
      outcomeCol: 6,
      subgroupCol: 0,
      covariateCols: [7],
    }),
    { all: [3, 6, 0, 7], scaled: [3, 6] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'did',
      treatmentCol: 1,
      timeCol: 2,
      outcomeCol: 6,
      covariateCols: [7],
      placeboOutcomeCol: 8,
    }),
    { all: [1, 2, 6, 7, 8], scaled: [6, 8] },
  );
});

test('6. inspectNumericPeriods extracts sorted distinct numeric waves and skips missing or non-numeric entries', () => {
  const csv = ['wave', '2024', '2022', '-99', '', '2023', '2022', '2025', 'invalid', '2024'].join('\n');
  const tbl = parseSurveyCsv(csv);
  const periods = inspectNumericPeriods(tbl, 0, ['-99']);
  assert.deepEqual(periods, [
    { period: 2022, count: 2 },
    { period: 2023, count: 1 },
    { period: 2024, count: 2 },
    { period: 2025, count: 1 },
  ]);
  assert.throws(() => inspectNumericPeriods(tbl, 5), /观测时期/u);
});

// ============================================================================
// Part II: 调节简单斜率（computeModeratedSimpleSlopes）数学与共线性契约（Tests 7–15）
// ============================================================================

test('7. computePredictorVifs returns 1.0 for orthogonal predictors and detects severe uncentered product collinearity', () => {
  const x = [-2, -1, 0, 1, 2, -2, -1, 0, 1, 2];
  const w = [-1, 1, 0, -1, 1, 1, -1, 0, 1, -1];
  const vifsOrtho = computePredictorVifs([x, w]);
  assert.ok(Math.abs(vifsOrtho[0] - 1.0) < 1e-9);
  assert.ok(Math.abs(vifsOrtho[1] - 1.0) < 1e-9);

  const xShifted = x.map(v => v + 10);
  const wShifted = w.map(v => v + 10);
  const prodRaw = xShifted.map((v, i) => v * wShifted[i]);
  const vifsRaw = computePredictorVifs([xShifted, wShifted, prodRaw]);
  assert.ok(vifsRaw[2] > 50, `Expected uncentered product VIF > 50, got ${vifsRaw[2]}`);
});

test('8. computeModeratedSimpleSlopes collapses high uncentered VIF (< 2 after mean-centering) and recovers exact noiseless slopes', () => {
  const prng = makePrng(7788);
  const n = 100;
  const x = Array.from({ length: n }, () => 4.2 + 0.6 * randNormal(prng));
  const w = Array.from({ length: n }, () => 3.9 + 0.7 * randNormal(prng));
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const mw = w.reduce((a, b) => a + b, 0) / n;
  const sw = Math.sqrt(w.reduce((s, v) => s + (v - mw) ** 2, 0) / (n - 1));

  // True model: Y = 2.5 + 0.60 * Xc + 0.35 * Wc + 0.40 * (Xc * Wc) + tiny noise
  const y = x.map(
    (xv, i) => 2.5 + 0.6 * (xv - mx) + 0.35 * (w[i] - mw) + 0.4 * (xv - mx) * (w[i] - mw) + 1e-5 * randNormal(prng),
  );

  const res = computeModeratedSimpleSlopes({
    outcome: y,
    predictor: x,
    moderator: w,
    outcomeName: '持续使用意愿',
    predictorName: '界面信息清晰度',
    moderatorName: '数字健康素养',
  });

  assert.ok(res.vifBeforeCentering.maxVif > 20, `Expected pre-centering VIF > 20, got ${res.vifBeforeCentering.maxVif}`);
  assert.ok(res.vifAfterCentering.maxVif < 2.0, `Expected post-centering VIF < 2.0, got ${res.vifAfterCentering.maxVif}`);
  assert.ok(res.warningCodes.includes(MODERATION_PRE_CENTERING_VIF_RESOLVED));

  assert.ok(Math.abs(res.interactionTerm.estimate - 0.4) < 1e-4);
  assert.ok(res.deltaRSquared > 0.05);
  assert.equal(res.pDeltaFormatted, 'p < 0.0001');

  const [low, mid, high] = res.simpleSlopes;
  assert.ok(Math.abs(low.slope - (0.6 - 0.4 * sw)) < 1e-4);
  assert.ok(Math.abs(mid.slope - 0.6) < 1e-4);
  assert.ok(Math.abs(high.slope - (0.6 + 0.4 * sw)) < 1e-4);
  assert.ok(low.ciLower < low.slope && low.slope < low.ciUpper);
  assert.ok(high.ciLower < high.slope && high.slope < high.ciUpper);
});

test('9. computeModeratedSimpleSlopes enforces row-wise complete-case deletion with zero mean imputation', () => {
  const prng = makePrng(9911);
  const x = Array.from({ length: 45 }, () => 3.5 + randNormal(prng));
  const w = Array.from({ length: 45 }, () => 3.0 + randNormal(prng));
  const c = Array.from({ length: 45 }, () => 2.0 + randNormal(prng));
  const y = x.map((xv, i) => 1.0 + 0.5 * xv + 0.3 * w[i] + 0.25 * (xv - 3.5) * (w[i] - 3.0) + 0.2 * c[i] + 0.2 * randNormal(prng));

  const xDirty = [...x];
  const wDirty = [...w];
  const cDirty = [...c];
  const yDirty = [...y];
  xDirty[2] = null;
  wDirty[9] = Number.NaN;
  cDirty[17] = undefined;
  yDirty[30] = Number.POSITIVE_INFINITY;

  const keepIdx = Array.from({ length: 45 }, (_, i) => i).filter(i => ![2, 9, 17, 30].includes(i));
  const cleanRes = computeModeratedSimpleSlopes({
    outcome: keepIdx.map(i => y[i]),
    predictor: keepIdx.map(i => x[i]),
    moderator: keepIdx.map(i => w[i]),
    covariates: [keepIdx.map(i => c[i])],
  });
  const dirtyRes = computeModeratedSimpleSlopes({
    outcome: yDirty,
    predictor: xDirty,
    moderator: wDirty,
    covariates: [cDirty],
  });

  assert.equal(dirtyRes.totalCount, 45);
  assert.equal(dirtyRes.n, 41);
  assert.equal(dirtyRes.excludedCount, 4);
  assert.equal(dirtyRes.interactionTerm.estimate, cleanRes.interactionTerm.estimate);
  assert.equal(dirtyRes.simpleSlopes[0].slope, cleanRes.simpleSlopes[0].slope);
  assert.equal(dirtyRes.simpleSlopes[2].se, cleanRes.simpleSlopes[2].se);
});

test('10. computeModeratedSimpleSlopes supports both HC1 robust SE and classical OLS SE modes consistently', () => {
  const prng = makePrng(31415);
  const x = Array.from({ length: 60 }, () => 3 + randNormal(prng));
  const w = Array.from({ length: 60 }, () => 3 + randNormal(prng));
  const y = x.map((xv, i) => 1 + 0.45 * xv + 0.35 * (xv - 3) * (w[i] - 3) + (0.1 + 0.3 * Math.abs(xv - 3)) * randNormal(prng));

  const resHc1 = computeModeratedSimpleSlopes({ outcome: y, predictor: x, moderator: w, seType: 'hc1' });
  const resOls = computeModeratedSimpleSlopes({ outcome: y, predictor: x, moderator: w, seType: 'ols' });

  assert.equal(resHc1.interactionTerm.estimate, resOls.interactionTerm.estimate);
  assert.equal(resHc1.simpleSlopes[2].slope, resOls.simpleSlopes[2].slope);
  assert.equal(resHc1.simpleSlopes[2].se, resHc1.simpleSlopes[2].hc1Se);
  assert.equal(resOls.simpleSlopes[2].se, resOls.simpleSlopes[2].olsSe);
  assert.match(resHc1.headers[2], /稳健标准误/u);
  assert.equal(resOls.headers[2], '标准误 SE');
});

test('11. computeModeratedSimpleSlopes flags MODERATION_POST_CENTERING_HIGH_VIF when covariates are near-collinear', () => {
  const prng = makePrng(4242);
  const x = Array.from({ length: 50 }, () => 3 + randNormal(prng));
  const w = Array.from({ length: 50 }, () => 3 + randNormal(prng));
  const cNearX = x.map((v, i) => v + 0.02 * ((i % 5) - 2));
  const y = x.map((xv, i) => 2 + 0.4 * xv + 0.3 * w[i] + 0.3 * (xv - 3) * (w[i] - 3) + 0.2 * randNormal(prng));

  const res = computeModeratedSimpleSlopes({
    outcome: y,
    predictor: x,
    moderator: w,
    covariates: [cNearX],
    covariateNames: ['高度重叠控制项'],
  });
  assert.ok(res.vifAfterCentering.maxVif >= 10);
  assert.ok(res.warningCodes.includes(MODERATION_POST_CENTERING_VIF_WARNING));
});

test('12. computeModeratedSimpleSlopes when interaction is null (b3 ≈ 0) yields parallel simple slopes and non-significant verdict', () => {
  const prng = makePrng(5151);
  const x = Array.from({ length: 80 }, () => 3 + randNormal(prng));
  const w = Array.from({ length: 80 }, () => 3 + randNormal(prng));
  const y = x.map((xv, i) => 1.5 + 0.7 * xv + 0.2 * w[i] + 0.35 * randNormal(prng));

  const res = computeModeratedSimpleSlopes({ outcome: y, predictor: x, moderator: w });
  assert.ok(res.interactionTerm.pValue >= 0.05);
  assert.match(res.nonCausalInterpretation, /未达 0\.05 统计显著性门槛/u);
  assert.ok(Math.abs(res.simpleSlopes[2].slope - res.simpleSlopes[0].slope) < 0.35);
});

test('13. computeModeratedSimpleSlopes rejects constant variables, mismatched array lengths, and tiny samples (< 14)', () => {
  assert.throws(
    () => computeModeratedSimpleSlopes({ outcome: [1, 2], predictor: [1], moderator: [1, 2] }),
    /长度必须完全一致/u,
  );
  assert.throws(
    () =>
      computeModeratedSimpleSlopes({
        outcome: Array.from({ length: 10 }, (_, i) => i),
        predictor: Array.from({ length: 10 }, (_, i) => i * 0.5),
        moderator: Array.from({ length: 10 }, (_, i) => (i % 3) + 1),
      }),
    /完整观测不少于/u,
  );
  assert.throws(
    () =>
      computeModeratedSimpleSlopes({
        outcome: Array.from({ length: 30 }, (_, i) => i + 1),
        predictor: new Array(30).fill(3),
        moderator: Array.from({ length: 30 }, (_, i) => (i % 5) + 1),
      }),
    /非零方差/u,
  );
});

test('14. buildModeratedSimpleSlopesBooktabs renders valid Markdown & LaTeX Booktabs with 6 rows and clean prose', () => {
  const tbl = buildEightMethodSurveyFixture();
  const x = tbl.rows.map(r => Number(r[3]));
  const w = tbl.rows.map(r => Number(r[4]));
  const y = tbl.rows.map(r => Number(r[6]));
  const ex = buildModeratedSimpleSlopesBooktabs({
    outcome: y,
    predictor: x,
    moderator: w,
    outcomeName: '助餐综合满意度',
    predictorName: '餐品公示清晰度',
    moderatorName: '受访者数字素养',
  });
  assert.equal(ex.rows.length, 6);
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\midrule[\s\S]*\\bottomrule/u);
  assert.match(ex.markdown, /简单斜率：低调节水平（-1 SD）/u);
  assert.match(ex.markdown, /简单斜率：高调节水平（\+1 SD）/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'moderationBooktabs');
});

test('15. incremental F-test on ΔR² equals classical OLS t² of the centered interaction term to 1e-9 precision', () => {
  const prng = makePrng(6262);
  const x = Array.from({ length: 70 }, () => 3.4 + randNormal(prng));
  const w = Array.from({ length: 70 }, () => 2.9 + randNormal(prng));
  const y = x.map((xv, i) => 1 + 0.5 * xv + 0.4 * (xv - 3.4) * (w[i] - 2.9) + 0.4 * randNormal(prng));
  const res = computeModeratedSimpleSlopes({ outcome: y, predictor: x, moderator: w, seType: 'ols' });
  const tSquaredOls = res.interactionTerm.tStat ** 2;
  assert.ok(Math.abs(res.fDeltaRSquared - tSquaredOls) < 1e-8);
  assert.ok(Math.abs(res.pDeltaRSquared - res.interactionTerm.pValue) < 1e-8);
});

// ============================================================================
// Part III: 多亚组异质性（computeSubgroupHeterogeneity）数学与小样本警示（Tests 16–23）
// ============================================================================

test('16. computeSubgroupHeterogeneity detects divergent subgroup slopes, computes exact p_interaction, and flags sign reversal', () => {
  const prng = makePrng(8080);
  const grp = [];
  const x = [];
  const y = [];
  for (let i = 0; i < 120; i++) {
    const g = i < 45 ? '青年数字原住民' : i < 95 ? '中年兼顾群体' : '高龄触网困难组';
    const xv = 3.0 + 0.8 * randNormal(prng);
    const slope = g === '青年数字原住民' ? 0.85 : g === '中年兼顾群体' ? 0.25 : -0.65;
    const yv = 2.5 + slope * (xv - 3.0) + 0.25 * randNormal(prng);
    grp.push(g);
    x.push(xv);
    y.push(yv);
  }

  const res = computeSubgroupHeterogeneity({
    outcome: y,
    predictor: x,
    subgroup: grp,
    outcomeName: '线上预约采纳度',
    predictorName: '自助界面复杂度',
    subgroupName: '受访者代际分组',
  });

  assert.equal(res.subgroups.length, 3);
  assert.ok(res.pInteraction < 0.0001);
  assert.equal(res.pInteractionFormatted, 'p < 0.0001');
  assert.ok(res.warningCodes.includes(SUBGROUP_INTERACTION_SIGNIFICANT));
  assert.equal(res.hasSignReversal, true);
  assert.ok(res.iSquaredPct > 80);

  // 高龄触网困难组 n = 25 < 30 triggers small sample alert
  assert.equal(res.hasSmallSampleWarning, true);
  assert.deepEqual(res.smallSampleGroups, ['高龄触网困难组']);
  assert.ok(res.warningCodes.includes(SUBGROUP_SMALL_SAMPLE_WARNING));
});

test('17. computeSubgroupHeterogeneity yields non-significant p_interaction (> 0.05) when all subgroups share identical slope', () => {
  const prng = makePrng(9090);
  const grp = Array.from({ length: 105 }, (_, i) => (i < 35 ? '东部' : i < 70 ? '中部' : '西部'));
  const x = Array.from({ length: 105 }, () => 3 + randNormal(prng));
  const noise = Array.from({ length: 105 }, () => 0.35 * randNormal(prng));
  // Center noise per group slightly to avoid fluke random interaction
  const y = x.map((xv, i) => 1.5 + 0.5 * xv + (grp[i] === '东部' ? 0.4 : 0) + noise[i] * 0.2);

  const res = computeSubgroupHeterogeneity({ outcome: y, predictor: x, subgroup: grp });
  assert.ok(res.pInteraction > 0.05, `Expected non-significant interaction, got p=${res.pInteraction}`);
  assert.equal(res.hasSmallSampleWarning, false);
  assert.match(res.nonCausalInterpretation, /未达显著性门槛/u);
});

test('18. computeSubgroupHeterogeneity automatically drops covariates collinear with subgroup dummies without singular matrix crash', () => {
  const prng = makePrng(1212);
  const grp = Array.from({ length: 70 }, (_, i) => (i < 35 ? '组别甲' : '组别乙'));
  // Covariate 0 is identical to subgroup indicator (constant within each subgroup!)
  const covCollinear = grp.map(g => (g === '组别甲' ? 1 : 0));
  const covVarying = Array.from({ length: 70 }, () => 2 + randNormal(prng));
  const x = Array.from({ length: 70 }, () => 3 + randNormal(prng));
  const y = x.map((xv, i) => 1 + (grp[i] === '组别甲' ? 0.7 : 0.2) * xv + 0.3 * covVarying[i] + 0.25 * randNormal(prng));

  const res = computeSubgroupHeterogeneity({
    outcome: y,
    predictor: x,
    subgroup: grp,
    covariates: [covCollinear, covVarying],
    covariateNames: ['组别同构哑变量', '个体收入水平'],
  });
  assert.equal(res.subgroups.length, 2);
  assert.ok(Number.isFinite(res.fInteraction));
  assert.ok(res.subgroups.every(s => Number.isFinite(s.beta) && Number.isFinite(s.se)));
});

test('19. computeSubgroupHeterogeneity suppresses ultra-sparse cells (n_g < 5) and reports them in suppressedGroups', () => {
  const prng = makePrng(1313);
  const grp = [
    ...new Array(40).fill('主力客群'),
    ...new Array(38).fill('次主力客群'),
    ...new Array(3).fill('极少数离群组'),
  ];
  const x = Array.from({ length: 81 }, () => 3 + randNormal(prng));
  const y = x.map(xv => 1 + 0.5 * xv + 0.3 * randNormal(prng));

  const res = computeSubgroupHeterogeneity({ outcome: y, predictor: x, subgroup: grp });
  assert.equal(res.subgroups.length, 2);
  assert.deepEqual(res.suppressedGroups, [{ group: '极少数离群组', n: 3 }]);
  assert.equal(res.n, 78);
});

test('20. computeSubgroupHeterogeneity enforces row-wise complete-case deletion with zero mean imputation', () => {
  const prng = makePrng(1414);
  const grp = Array.from({ length: 66 }, (_, i) => (i < 33 ? '城内' : '郊区'));
  const x = Array.from({ length: 66 }, () => 3 + randNormal(prng));
  const y = x.map((xv, i) => 1 + (grp[i] === '城内' ? 0.6 : 0.2) * xv + 0.25 * randNormal(prng));

  const grpDirty = [...grp];
  const xDirty = [...x];
  const yDirty = [...y];
  grpDirty[0] = '';
  xDirty[15] = null;
  yDirty[44] = Number.NaN;

  const keep = Array.from({ length: 66 }, (_, i) => i).filter(i => ![0, 15, 44].includes(i));
  const cleanRes = computeSubgroupHeterogeneity({
    outcome: keep.map(i => y[i]),
    predictor: keep.map(i => x[i]),
    subgroup: keep.map(i => grp[i]),
  });
  const dirtyRes = computeSubgroupHeterogeneity({
    outcome: yDirty,
    predictor: xDirty,
    subgroup: grpDirty,
  });

  assert.equal(dirtyRes.n, 63);
  assert.equal(dirtyRes.excludedCount, 3);
  assert.equal(dirtyRes.overall.beta, cleanRes.overall.beta);
  assert.equal(dirtyRes.fInteraction, cleanRes.fInteraction);
});

test('21. computeSubgroupHeterogeneity rejects single-subgroup or >15-subgroup inputs with clear Chinese errors', () => {
  const x = Array.from({ length: 30 }, (_, i) => (i % 5) + 1);
  const y = x.map((v, i) => v * 0.5 + (i % 3) * 0.2);
  assert.throws(
    () => computeSubgroupHeterogeneity({ outcome: y, predictor: x, subgroup: new Array(30).fill('唯一组') }),
    /亚组不足 2 个/u,
  );
  const tooManyGroups = Array.from({ length: 96 }, (_, i) => `组_${i % 16}`);
  const x96 = Array.from({ length: 96 }, (_, i) => (i % 6) + 1 + (i % 7) * 0.1);
  const y96 = x96.map((v, i) => 1 + 0.4 * v + (i % 5) * 0.2);
  assert.throws(
    () => computeSubgroupHeterogeneity({ outcome: y96, predictor: x96, subgroup: tooManyGroups }),
    /上限 15 个/u,
  );
});

test('22. buildSubgroupHeterogeneityBooktabs renders Overall baseline + subgroup rows with valid Booktabs and clean prose', () => {
  const tbl = buildEightMethodSurveyFixture();
  const ex = buildSubgroupHeterogeneityBooktabs({
    outcome: tbl.rows.map(r => Number(r[6])),
    predictor: tbl.rows.map(r => Number(r[3])),
    subgroup: tbl.rows.map(r => r[0]),
    outcomeName: '助餐综合满意度',
    predictorName: '餐品公示清晰度',
    subgroupName: '常住城市层级',
  });
  assert.equal(ex.rows.length, 4); // 1 Overall + 3 city tiers
  assert.match(ex.rows[0][0], /全样本基准/u);
  assert.match(ex.latexBooktabs, /\\begin\{table\}/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'subgroupBooktabs');
});

test('23. preserveGroupOrder option keeps caller appearance order instead of sorting by subgroup sample size', () => {
  const prng = makePrng(1717);
  const grp = [
    ...new Array(32).fill('先出现小样本组'),
    ...new Array(50).fill('后出现大样本组'),
  ];
  const x = Array.from({ length: 82 }, () => 3 + randNormal(prng));
  const y = x.map(v => 1 + 0.4 * v + 0.3 * randNormal(prng));

  const sortedRes = computeSubgroupHeterogeneity({ outcome: y, predictor: x, subgroup: grp });
  assert.equal(sortedRes.subgroups[0].group, '后出现大样本组');

  const preservedRes = computeSubgroupHeterogeneity({
    outcome: y,
    predictor: x,
    subgroup: grp,
    preserveGroupOrder: true,
  });
  assert.equal(preservedRes.subgroups[0].group, '先出现小样本组');
});

// ============================================================================
// Part IV: 准自然实验 DID（computeDidQuasiExperiment）平行趋势与安慰剂契约（Tests 24–32）
// ============================================================================

test('24. computeDidQuasiExperiment without covariates matches exact 2×2 difference-in-means rawDid and passes parallel trend + placebo', () => {
  const prng = makePrng(2424);
  const treat = [];
  const time = [];
  const y = [];
  // 4 waves (1, 2 pre; 3, 4 post), parallel pre-trends, true δ_DID = 1.50
  for (const wave of [1, 2, 3, 4]) {
    for (const tr of [0, 1]) {
      for (let k = 0; k < 25; k++) {
        const post = wave >= 3 ? 1 : 0;
        const val = 2.0 + 0.6 * tr + 0.35 * wave + 1.5 * tr * post + 0.22 * randNormal(prng);
        treat.push(tr);
        time.push(wave);
        y.push(val);
      }
    }
  }

  const res = computeDidQuasiExperiment({
    outcome: y,
    treatment: treat,
    time,
    policyPeriod: 3,
    outcomeName: '月均助餐消费频次',
    treatmentName: '智慧食堂补贴试点',
    timeName: '调查季度',
  });

  // Without covariates, OLS δ_DID equals rawDid to machine precision
  assert.ok(Math.abs(res.deltaDid - res.cellMeans.rawDid) < 1e-10);
  assert.ok(Math.abs(res.deltaDid - 1.5) < 0.15);
  assert.equal(res.pFormatted, '<0.0001');

  assert.equal(res.parallelTrend.identifiable, true);
  assert.equal(res.parallelTrend.prePeriodCount, 2);
  assert.equal(res.parallelTrend.passed, true);
  assert.ok((res.parallelTrend.pPre ?? 0) >= 0.05);

  assert.equal(res.placebo.mode, 'in_time_fake_cutoff');
  assert.equal(res.placebo.fakeCutoffPeriod, 2);
  assert.equal(res.placebo.passed, true);
  assert.ok(res.placebo.pValue >= 0.05);
});

test('25. computeDidQuasiExperiment detects violated pre-treatment parallel trends (p_pre < 0.05) and emits DID_PARALLEL_TREND_VIOLATED', () => {
  const prng = makePrng(2525);
  const treat = [];
  const time = [];
  const y = [];
  // Treated group already surging rapidly between wave 1 and wave 2 BEFORE policyPeriod = 3!
  for (const wave of [1, 2, 3, 4]) {
    for (const tr of [0, 1]) {
      for (let k = 0; k < 25; k++) {
        const preSurge = tr === 1 && wave === 2 ? 1.35 : 0;
        const post = wave >= 3 ? 1 : 0;
        const val = 2.0 + 0.4 * tr + 0.2 * wave + preSurge + 1.8 * tr * post + 0.18 * randNormal(prng);
        treat.push(tr);
        time.push(wave);
        y.push(val);
      }
    }
  }

  const res = computeDidQuasiExperiment({ outcome: y, treatment: treat, time, policyPeriod: 3 });
  assert.equal(res.parallelTrend.identifiable, true);
  assert.equal(res.parallelTrend.passed, false);
  assert.ok((res.parallelTrend.pPre ?? 1) < 0.01);
  assert.ok(res.warningCodes.includes(DID_PARALLEL_TREND_VIOLATED_WARNING));
  assert.ok(res.warningCodes.includes(DID_PLACEBO_SIGNIFICANT_WARNING));
});

test('26. computeDidQuasiExperiment hard-refuses single-period cross-sectional data (all post=0 or single wave)', () => {
  const y = Array.from({ length: 40 }, (_, i) => 3 + (i % 5) * 0.3);
  const treat = Array.from({ length: 40 }, (_, i) => i % 2);
  const singleWave = new Array(40).fill(2025);
  assert.throws(
    () => computeDidQuasiExperiment({ outcome: y, treatment: treat, time: singleWave }),
    /至少 2 个观测时期维度.*严禁在无时期维度的纯单期横截面数据上硬套 DID/u,
  );
  assert.throws(
    () => computeDidQuasiExperiment({ outcome: y, treatment: treat, post: new Array(40).fill(1) }),
    /至少 2 个观测时期维度/u,
  );
});

test('27. computeDidQuasiExperiment on pure 2-period data honestly marks DID_SINGLE_PRE_PERIOD_LIMITATION and runs in-space placebo', () => {
  const prng = makePrng(2727);
  const treat = Array.from({ length: 80 }, (_, i) => (i < 40 ? 0 : 1));
  const post = Array.from({ length: 80 }, (_, i) => i % 2);
  const y = treat.map((tr, i) => 2.5 + 0.3 * tr + 0.4 * post[i] + 1.1 * tr * post[i] + 0.25 * randNormal(prng));

  const res = computeDidQuasiExperiment({ outcome: y, treatment: treat, post });
  assert.equal(res.parallelTrend.identifiable, false);
  assert.equal(res.parallelTrend.pPre, null);
  assert.ok(res.warningCodes.includes(DID_SINGLE_PRE_PERIOD_WARNING));
  assert.equal(res.placebo.mode, 'in_space_control_split');
  assert.equal(res.placebo.passed, true);
});

test('28. computeDidQuasiExperiment supports dedicated placeboOutcome falsification column', () => {
  const tbl = buildEightMethodSurveyFixture();
  const res = computeDidQuasiExperiment({
    outcome: tbl.rows.map(r => Number(r[6])),
    treatment: tbl.rows.map(r => Number(r[1])),
    time: tbl.rows.map(r => Number(r[2])),
    policyPeriod: 3,
    covariates: [tbl.rows.map(r => Number(r[7]))],
    placeboOutcome: tbl.rows.map(r => Number(r[8])),
    placeboOutcomeName: '社区绿化无关评分',
  });
  assert.equal(res.placebo.mode, 'placebo_outcome');
  assert.match(res.placebo.label, /社区绿化无关评分/u);
  assert.equal(res.placebo.passed, true);
});

test('29. computeDidQuasiExperiment enforces row-wise complete-case deletion with zero mean imputation', () => {
  const prng = makePrng(2929);
  const treat = Array.from({ length: 80 }, (_, i) => i % 2);
  const time = Array.from({ length: 80 }, (_, i) => (i % 4) + 1);
  const y = treat.map((tr, i) => 2 + 0.4 * tr + 0.2 * time[i] + 1.2 * tr * (time[i] >= 3 ? 1 : 0) + 0.2 * randNormal(prng));

  const yDirty = [...y];
  const tDirty = [...treat];
  const tmDirty = [...time];
  yDirty[3] = null;
  tDirty[22] = undefined;
  tmDirty[61] = Number.NaN;

  const keep = Array.from({ length: 80 }, (_, i) => i).filter(i => ![3, 22, 61].includes(i));
  const cleanRes = computeDidQuasiExperiment({
    outcome: keep.map(i => y[i]),
    treatment: keep.map(i => treat[i]),
    time: keep.map(i => time[i]),
    policyPeriod: 3,
  });
  const dirtyRes = computeDidQuasiExperiment({
    outcome: yDirty,
    treatment: tDirty,
    time: tmDirty,
    policyPeriod: 3,
  });

  assert.equal(dirtyRes.n, 77);
  assert.equal(dirtyRes.excludedCount, 3);
  assert.equal(dirtyRes.deltaDid, cleanRes.deltaDid);
  assert.equal(dirtyRes.seRobust, cleanRes.seRobust);
});

test('30. computeDidQuasiExperiment rejects non-binary treatment (e.g. 2) and out-of-range policyPeriod', () => {
  const y = Array.from({ length: 40 }, (_, i) => 2 + i * 0.1);
  const badTreat = Array.from({ length: 40 }, (_, i) => i % 3); // contains 2!
  const time = Array.from({ length: 40 }, (_, i) => (i % 4) + 1);
  assert.throws(
    () => computeDidQuasiExperiment({ outcome: y, treatment: badTreat, time }),
    /0 \/ 1 二值编码/u,
  );
  const goodTreat = Array.from({ length: 40 }, (_, i) => i % 2);
  assert.throws(
    () => computeDidQuasiExperiment({ outcome: y, treatment: goodTreat, time, policyPeriod: 99 }),
    /政策分界期/u,
  );
});

test('31. multi-lead pre-trend test (3 pre-periods: waves 1, 2, 3 before policyPeriod = 4) computes joint dfNum = 2 F-test', () => {
  const prng = makePrng(3131);
  const treat = [];
  const time = [];
  const y = [];
  for (const wave of [1, 2, 3, 4, 5]) {
    for (const tr of [0, 1]) {
      for (let k = 0; k < 18; k++) {
        const post = wave >= 4 ? 1 : 0;
        treat.push(tr);
        time.push(wave);
        y.push(1.8 + 0.5 * tr + 0.25 * wave + 1.3 * tr * post + 0.2 * randNormal(prng));
      }
    }
  }
  const res = computeDidQuasiExperiment({ outcome: y, treatment: treat, time, policyPeriod: 4 });
  assert.equal(res.parallelTrend.prePeriodCount, 3);
  assert.equal(res.parallelTrend.dfNum, 2);
  assert.equal(res.parallelTrend.leadEstimates.length, 2);
  assert.equal(res.parallelTrend.passed, true);
});

test('32. buildDidQuasiExperimentBooktabs renders 5-row Booktabs exhibit with clean non-causal prose', () => {
  const tbl = buildEightMethodSurveyFixture();
  const ex = buildDidQuasiExperimentBooktabs({
    outcome: tbl.rows.map(r => Number(r[6])),
    treatment: tbl.rows.map(r => Number(r[1])),
    time: tbl.rows.map(r => Number(r[2])),
    policyPeriod: 3,
    outcomeName: '助餐综合满意度',
    treatmentName: '智慧助餐试点社区',
    timeName: '追踪调查期次',
  });
  assert.equal(ex.rows.length, 5);
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\bottomrule/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'didBooktabs');
});

// ============================================================================
// Part V: grand-finals-insert.ts 全量 8 类方法 OMML、入稿与质量验证闭环（Tests 33–42）
// ============================================================================

test('33. runGrandFinalsMethod executes moderation on SurveyTable and routes to drivers.model', () => {
  const tbl = buildEightMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6, covariateCols: [7] },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'moderation');
  assert.equal(run.snapshotMethod, 'moderation-slopes');
  assert.equal(run.node, 'drivers.model');
  assert.equal(run.n, 160);
  assert.equal(run.writing.table.rows.length, 6);
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'moderationRun',
  );
});

test('34. runGrandFinalsMethod executes subgroup_forest on SurveyTable, flags n_g < 30, and routes to compare.tests', () => {
  const tbl = buildEightMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0, covariateCols: [7] },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'subgroup_forest');
  assert.equal(run.snapshotMethod, 'subgroup-forest');
  assert.equal(run.node, 'compare.tests');
  assert.ok(run.warningCodes.includes(SUBGROUP_SMALL_SAMPLE_WARNING));
  assert.ok(run.warningCodes.includes(SUBGROUP_INTERACTION_SIGNIFICANT));
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'subgroupRun',
  );
});

test('35. runGrandFinalsMethod executes did on SurveyTable (default & explicit policyPeriod + placeboOutcomeCol) and routes to drivers.model', () => {
  const tbl = buildEightMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    {
      method: 'did',
      treatmentCol: 1,
      timeCol: 2,
      outcomeCol: 6,
      covariateCols: [7],
      placeboOutcomeCol: 8,
    },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'did');
  assert.equal(run.snapshotMethod, 'did-quasi-exp');
  assert.equal(run.node, 'drivers.model');
  assert.equal(run.writing.table.rows.length, 5);
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'didRun',
  );
});

test('36. 100% of display formulas across ALL 8 Grand-Finals methods (16 formulas) pass texProblem === null and convert to native Word OMML XML', () => {
  const tbl = buildEightMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 6, conditionCols: [3, 4, 5] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 5, outcomeCol: 6, covariateCols: [7], iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 6, covariateCols: [3, 7] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 一线城市: 30, 二线城市: 45, 县域乡镇: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6, covariateCols: [7] },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0, covariateCols: [7] },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3, covariateCols: [7] },
  ];

  let totalFormulas = 0;
  for (const spec of specs) {
    const run = runGrandFinalsMethod(spec, tbl);
    assert.equal('refused' in run, false, `Method ${spec.method} unexpectedly refused`);
    assert.ok(run.writing.formulas.length >= 2);
    for (const tex of run.writing.formulas) {
      totalFormulas++;
      assert.equal(texProblem(tex), null, `texProblem detected in ${spec.method}: ${tex}`);
      const omml = texToOmml(tex, true);
      assert.match(omml, /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
  }
  assert.equal(totalFormulas, 16);
});

test('37. sequential insertion of all 8 Grand-Finals methods into one EditorContent resolves every [[表:@N]] token and passes verifyResearchQuality', async () => {
  const tbl = buildEightMethodSurveyFixture();
  let doc = parseEditorContent(createEditorContent());
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 6, conditionCols: [3, 4, 5] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 5, outcomeCol: 6, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 6, covariateCols: [3, 7] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 一线城市: 30, 二线城市: 45, 县域乡镇: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6, covariateCols: [7] },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0, covariateCols: [7] },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3, covariateCols: [7] },
  ];

  for (const spec of specs) {
    const { snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '总决赛八模联合实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    const parsedSnap = parseResultSnapshot(snapshot);
    assert.match(parsedSnap.resultHash, /^[a-f0-9]{64}$/u);
    assert.equal(parsedSnap.classification, 'user_provided');
    doc = applyReportInsert(doc, insert).content;
  }

  assert.equal(doc.quality?.results.length, 8);
  await verifyResearchQuality(doc.quality);

  const combinedBody = doc.report.map(s => s.body).join('\n');
  assert.equal(combinedBody.includes('@'), false, 'All [[表:@N]] placeholders must be resolved to concrete table IDs');
});

test('38. simulated: true marks ResultSnapshot.classification === simulated and injects SIMULATED_MARK into report body for all 3 new methods', async () => {
  const tbl = buildEightMethodSurveyFixture();
  for (const spec of [
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3 },
  ]) {
    const run = runGrandFinalsMethod(spec, tbl);
    assert.equal('refused' in run, false);
    const ins = await grandFinalsInsert(run, {
      name: '教学演练模拟表.csv',
      hash: '',
      simulated: true,
    });
    const doc = applyReportInsert(parseEditorContent(createEditorContent()), ins).content;
    assert.equal(doc.quality?.results[0]?.classification, 'simulated');
    assert.ok(doc.quality?.results[0]?.warnings.some(w => w.includes('模拟数据')));
    const targetSec = doc.report.find(s => s.body.includes(SIMULATED_MARK));
    assert.ok(targetSec, `Expected SIMULATED_MARK in section for ${spec.method}`);
  }
});

test('39. SurveyTable missingCodes (-99 / -98) are excluded row-wise without imputation across moderation, subgroup_forest, and did', () => {
  const base = buildEightMethodSurveyFixture();
  const dirtyRows = base.rows.map(r => [...r]);
  dirtyRows[1][3] = '-99'; // predictorCol
  dirtyRows[5][4] = '-98'; // moderatorCol
  dirtyRows[11][0] = '-99'; // subgroupCol
  dirtyRows[19][2] = '-98'; // timeCol
  dirtyRows[25][6] = 'N/A'; // invalid numeric in outcomeCol
  const dirtyTable = { ...base, rows: dirtyRows };

  const modRun = runGrandFinalsMethod(
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6 },
    dirtyTable,
    ['-99', '-98'],
  );
  assert.equal('refused' in modRun, false);
  assert.equal(modRun.missingRows, 2);
  assert.equal(modRun.invalidRows, 1);
  assert.equal(modRun.n, 157);

  const subRun = runGrandFinalsMethod(
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0 },
    dirtyTable,
    ['-99', '-98'],
  );
  assert.equal('refused' in subRun, false);
  assert.equal(subRun.missingRows, 2);
  assert.equal(subRun.invalidRows, 1);
  assert.equal(subRun.n, 157);

  const didRun = runGrandFinalsMethod(
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3 },
    dirtyTable,
    ['-99', '-98'],
  );
  assert.equal('refused' in didRun, false);
  assert.equal(didRun.missingRows, 1);
  assert.equal(didRun.invalidRows, 1);
  assert.equal(didRun.n, 158);
});

test('40. runGrandFinalsMethod returns clean Chinese { refused } for duplicate columns, >10 covariates, out-of-bounds indices, and >SURVEY_LIMITS.rows', () => {
  const tbl = buildEightMethodSurveyFixture();
  const dup = runGrandFinalsMethod({ method: 'moderation', predictorCol: 3, moderatorCol: 3, outcomeCol: 6 }, tbl);
  assert.ok('refused' in dup && /重复选择同一数据列/u.test(dup.refused));

  const oob = runGrandFinalsMethod({ method: 'subgroup_forest', predictorCol: 3, outcomeCol: 99, subgroupCol: 0 }, tbl);
  assert.ok('refused' in oob && /超出数据表范围/u.test(oob.refused));

  const tooManyCovs = runGrandFinalsMethod(
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, covariateCols: [0, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13] },
    tbl,
  );
  assert.ok('refused' in tooManyCovs && /最多支持 10 列/u.test(tooManyCovs.refused));

  const hugeTable = { ...tbl, rows: new Array(SURVEY_LIMITS.rows + 1).fill(tbl.rows[0]) };
  const overLimit = runGrandFinalsMethod({ method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6 }, hugeTable);
  assert.ok('refused' in overLimit && /上限/u.test(overLimit.refused));
});

test('41. inspectStratumCategories works seamlessly with subgroup_forest column inspection', () => {
  const tbl = buildEightMethodSurveyFixture();
  const strata = inspectStratumCategories(tbl, 0);
  assert.deepEqual(
    strata.map(s => [s.category, s.count]),
    [
      ['一线城市', 70],
      ['二线城市', 68],
      ['县域乡镇', 22],
    ],
  );
});

test('42. test suite hygiene: zero .only traps and pure LF line endings in CI-FE-37', () => {
  const selfPath = fileURLToPath(import.meta.url);
  const selfSrc = fs.readFileSync(selfPath, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-37 must use pure LF');
  const forbiddenOnly = ['test', 'only'].join('.');
  assert.equal(selfSrc.includes(forbiddenOnly), false, 'CI-FE-37 must not contain focused test traps');
});
