/**
 * CI-FE-41 — 定序回归平行线核验、潜在剖面（LPA BIC/Entropy）优选与满配 10 类冲冠方法工作台永久护栏
 * （Ordinal Proportional-Odds Brant Check, Latent Profile BIC/Entropy & 10-Method Workbench Guard）
 *
 * 锁死以下核心契约：
 * 1. AST 纯叶子与零首屏包冲击：ordinal-and-latent-profile.ts 仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重依赖，GrandFinalsMethodsPanel.tsx 100% WCAG 合规；
 * 2. 定序回归平行线核验（computeOrdinalParallelCheck）：3–7 级有序因变量拟合累积优势 Logit
 *    P(Y <= c_m | x) = σ(τ_m - x'β)（β > 0 代表倾向更高等级），Brant 跨切点渐近协方差检验 χ²_parallel，
 *    当 p_parallel < 0.05 自动触发 ORDINAL_PARALLEL_LINES_VIOLATED 并输出分阈值稳健优势比三线表；
 * 3. 潜在剖面优选（computeLatentProfileSelection）：Z-score 标准化确定性等分位初始化 + 高斯对角协方差 EM，
 *    核算 LL、AIC、BIC、aBIC、Entropy 与最小类占比，自动优选 BIC 最小且 Entropy >= 0.80、最小类 >= 5.0% 的 K*，
 *    自动拦截 < 5% 离群伪类并对低熵模糊分类发出方法学警示；
 * 4. 满配 10 类方法端到端闭环：全部 10 类方法 20 条独立公式通过 texProblem === null 与 Word OMML 转换，
 *    GrandFinalsMethodsPanel 渲染满配 10 个单选按钮并支持交互式选列计算与一键入稿。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import * as advancedAnalysis from '../lib/advanced-analysis.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import * as grandFinalsInsertMod from '../lib/grand-finals-insert.ts';
import {
  GRAND_FINALS_METHODS,
  GRAND_FINALS_NODES,
  computeAndBuildGrandFinalsBundle,
  grandFinalsColumns,
  grandFinalsInsert,
  runGrandFinalsMethod,
} from '../lib/grand-finals-insert.ts';
import * as inlineMath from '../lib/inline-math.ts';
import { texProblem, texToOmml } from '../lib/omml.ts';
import {
  LPA_LOW_ENTROPY_WARNING,
  LPA_SPURIOUS_REJECTED_WARNING,
  LPA_TINY_CLASS_WARNING,
  ORDINAL_PARALLEL_VIOLATED_WARNING,
  buildLatentProfileBooktabs,
  buildOrdinalParallelBooktabs,
  computeLatentProfileSelection,
  computeOrdinalParallelCheck,
} from '../lib/ordinal-and-latent-profile.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORDINAL_LPA_PATH = path.join(FRONTEND_ROOT, 'lib', 'ordinal-and-latent-profile.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const RAW_BOLD_MARKDOWN_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{6}\b/u;
const QA_SLASH_TOKEN_RE = /Q\/A/iu;
const CAUSAL_OVERREACH_RE = /(?:导致|直接驱动|引起|诱发|证明因果|确立因果|彻底消除内生性)/u;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bDAG\b|\bBYOK\b|\bAtypica\b|\bBento\b|\bTraceback\b|算子|沙盒|提示词|大模型)/iu;

const VALID_HEX_HASH = 'f'.repeat(64);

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

function randLogistic(prng) {
  const u = Math.min(1 - 1e-9, Math.max(1e-9, prng()));
  return Math.log(u / (1 - u));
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

/** 构造覆盖全部 10 类总决赛方法的多维调查数据表（150 行，含清晰 3 类潜在剖面与 4 级定序评价） */
function buildTenMethodSurveyFixture(seed = 202638) {
  const prng = makePrng(seed);
  const headers = [
    'city_tier', // 0: 分层列
    'treat_pilot', // 1: 0/1 处理组
    'survey_wave', // 2: 观测期 1..4
    'lpa_price_sens', // 3: LPA 指标 1 / 自变量 X
    'lpa_quality_exp', // 4: LPA 指标 2 / 调节变量 W
    'lpa_digital_hab', // 5: LPA 指标 3 / 中介变量 M
    'satisfaction_cont', // 6: 连续因变量 Y
    'ordinal_grade', // 7: 4 级定序因变量（1, 2, 3, 4）
    'commute_cov', // 8: 控制协变量
    'kano_f1', // 9: KANO 正向题
    'kano_d1', // 10: KANO 反向题
  ];

  const lines = [headers.join(',')];
  for (let i = 0; i < 150; i++) {
    const cityTier = i < 65 ? '主城区' : i < 126 ? '近郊新城' : '远郊村镇';
    const wave = (i % 4) + 1;
    const cov = 2.5 + 0.65 * randNormal(prng);
    const pTreat = 1 / (1 + Math.exp(-(-0.1 + 0.5 * (cov - 2.5))));
    const treat = i < 8 ? i % 2 : prng() < pTreat ? 1 : 0;

    // 3 well-separated latent profiles (50 rows each: Low / Medium / High)
    const profCluster = i < 50 ? 0 : i < 100 ? 1 : 2;
    const centers = [
      [1.6, 1.8, 1.5],
      [3.1, 3.2, 3.0],
      [4.6, 4.5, 4.7],
    ][profCluster];
    const ind1 = centers[0] + 0.22 * randNormal(prng);
    const ind2 = centers[1] + 0.22 * randNormal(prng);
    const ind3 = centers[2] + 0.22 * randNormal(prng);

    const post = wave >= 3 ? 1 : 0;
    const yCont =
      1.0 +
      0.48 * ind1 +
      0.32 * ind2 +
      0.35 * (ind1 - 3.1) * (ind2 - 3.2) +
      0.3 * ind3 +
      1.15 * treat * post +
      0.2 * cov +
      0.3 * randNormal(prng);

    // 4-level proportional odds ordinal outcome
    const latentOrd = 0.9 * (ind1 - 3.1) + 0.55 * (cov - 2.5) + randLogistic(prng);
    const ordGrade = latentOrd < -1.1 ? 1 : latentOrd < 0.1 ? 2 : latentOrd < 1.2 ? 3 : 4;

    const kf1 = i % 3 === 0 ? 1 : 2;
    const kd1 = i % 5 === 0 ? 4 : 5;

    lines.push(
      [
        cityTier,
        String(treat),
        String(wave),
        ind1.toFixed(4),
        ind2.toFixed(4),
        ind3.toFixed(4),
        yCont.toFixed(4),
        String(ordGrade),
        cov.toFixed(4),
        String(kf1),
        String(kd1),
      ].join(','),
    );
  }

  const table = parseSurveyCsv(lines.join('\n'));
  table.columnLabels = {
    city_tier: '居住圈层类别',
    treat_pilot: '补贴政策试点组',
    survey_wave: '追踪调查轮次',
    lpa_price_sens: '价格敏感与实惠诉求',
    lpa_quality_exp: '膳食营养品质期待',
    lpa_digital_hab: '线上点餐使用习惯',
    satisfaction_cont: '综合持续就餐意愿',
    ordinal_grade: '服务推荐意愿四级定序档位',
    commute_cov: '社区步行可达便利度',
    kano_f1: 'Q18_无糖低盐专窗正向题',
    kano_d1: 'Q19_无糖低盐专窗反向题',
  };
  return table;
}

// Lightweight React VM harness for GrandFinalsMethodsPanel.tsx interactive verification
function mountPanelInVm(extraProps = {}) {
  const table = buildTenMethodSurveyFixture();
  const profile = profileSurvey(table, ['-99', '-98']);
  const compiled = ts.transpileModule(fs.readFileSync(PANEL_PATH, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const states = [];
  const memos = [];
  const refs = [];
  const cleanups = [];
  let cursor = { state: 0, memo: 0, ref: 0 };
  let props = {
    table,
    profile,
    missingCodes: ['-99', '-98'],
    simulated: true,
    sourceName: '十模全栈演练表.csv',
    sourceHash: VALID_HEX_HASH,
    ...extraProps,
  };
  let tree = null;
  const pendingEffects = [];

  const reactMock = {
    Fragment: Symbol.for('react.fragment'),
    useState(init) {
      const idx = cursor.state++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      const setState = next => {
        states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        render();
      };
      return [states[idx], setState];
    },
    useMemo(factory, deps) {
      const idx = cursor.memo++;
      const prev = memos[idx];
      const same =
        prev &&
        Array.isArray(deps) &&
        Array.isArray(prev.deps) &&
        deps.length === prev.deps.length &&
        deps.every((d, i) => Object.is(d, prev.deps[i]));
      if (same) return prev.value;
      const value = factory();
      memos[idx] = { value, deps };
      return value;
    },
    useRef(init) {
      const idx = cursor.ref++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useEffect(fn) {
      pendingEffects.push(fn);
    },
  };

  const jsxRuntime = {
    Fragment: reactMock.Fragment,
    jsx(type, p, key) {
      if (typeof type === 'function') return type({ ...p, ...(key !== undefined ? { key } : {}) });
      return { type, props: p || {}, key };
    },
    jsxs(type, p, key) {
      if (typeof type === 'function') return type({ ...p, ...(key !== undefined ? { key } : {}) });
      return { type, props: p || {}, key };
    },
  };

  const cssProxy = new Proxy({}, { get: (_, k) => String(k) });
  const moduleMap = {
    react: reactMock,
    'react/jsx-runtime': jsxRuntime,
    '@/components/math/Tex': {
      Formula: ({ tex }) => ({ type: 'Formula', props: { tex } }),
      Tex: ({ tex }) => ({ type: 'Tex', props: { tex } }),
    },
    '@/lib/advanced-analysis': advancedAnalysis,
    '@/lib/grand-finals-insert': grandFinalsInsertMod,
    '@/lib/inline-math': inlineMath,
    '@/lib/report-templates': reportTemplates,
    './AdvancedMethods.module.css': cssProxy,
  };

  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require(spec) {
      if (spec in moduleMap) return moduleMap[spec];
      throw new Error(`Unexpected import in VM harness: ${spec}`);
    },
    console,
    crypto,
  };
  vm.runInNewContext(compiled, sandbox, { filename: PANEL_PATH });
  const Component = mod.exports.default;

  function render() {
    cursor = { state: 0, memo: 0, ref: 0 };
    tree = Component(props);
    while (pendingEffects.length > 0) {
      const eff = pendingEffects.shift();
      const cleanup = eff();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
  }
  render();

  return {
    get tree() {
      return tree;
    },
    async settle() {
      await new Promise(r => setTimeout(r, 0));
      render();
    },
    unmount() {
      while (cleanups.length > 0) cleanups.pop()();
    },
  };
}

function walkVm(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) walkVm(child, out);
    return out;
  }
  out.push(node);
  if (node.props && node.props.children !== undefined) {
    walkVm(node.props.children, out);
  }
  return out;
}

function vmText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(vmText).join('');
  if (typeof node === 'object' && node.props) return vmText(node.props.children);
  return '';
}

// ============================================================================
// Part I: AST 纯叶子边界、满配 10 类方法清单与 WCAG 门禁（Tests 1–6）
// ============================================================================

test('1. ordinal-and-latent-profile.ts is a pure mathematical leaf with zero heavy dependencies and pure LF', () => {
  const src = fs.readFileSync(ORDINAL_LPA_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'ordinal-and-latent-profile.ts must use pure LF');
  const sf = ts.createSourceFile('ordinal-and-latent-profile.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) valueImports.push(node.moduleSpecifier.text);
    }
  });
  assert.deepEqual(valueImports.sort(), ['./empirical-exhibit-weaver.ts', './inference.ts']);
});

test('2. grand-finals-insert.ts value-imports only lightweight pure analysis leaves (0 KB /agent sync impact)', () => {
  const src = fs.readFileSync(BRIDGE_PATH, 'utf8');
  assert.equal(src.includes('\r'), false);
  const sf = ts.createSourceFile('grand-finals-insert.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) valueImports.push(node.moduleSpecifier.text);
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
    './ordinal-and-latent-profile.ts',
    './research-quality.ts',
    './specialty-models-weaver.ts',
    './survey-analysis.ts',
  ]) {
    assert.ok(valueImports.includes(requiredSpec), `Missing ${requiredSpec}`);
  }
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 10 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 10);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 10).map(m => [m.id, m.node, m.snapshotMethod]),
    [
      ['kano', 'diagnosis.evaluation', 'kano'],
      ['fsqca', 'drivers.model', 'fsqca'],
      ['mediation', 'drivers.model', 'mediation'],
      ['psm', 'drivers.model', 'psm'],
      ['post_stratify', 'sample.profile', 'post-stratify'],
      ['moderation', 'drivers.model', 'moderation-slopes'],
      ['subgroup_forest', 'compare.tests', 'subgroup-forest'],
      ['did', 'drivers.model', 'did-quasi-exp'],
      ['ordinal_brant', 'drivers.model', 'ordinal-parallel'],
      ['latent_profile', 'segments.cluster', 'latent-profile'],
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('4. grandFinalsColumns accurately distinguishes all vs Likert-scaled columns for ordinal_brant and latent_profile', () => {
  assert.deepEqual(
    grandFinalsColumns({ method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] }),
    { all: [7, 3, 8], scaled: [7] },
  );
  assert.deepEqual(
    grandFinalsColumns({ method: 'latent_profile', indicatorCols: [3, 4, 5] }),
    { all: [3, 4, 5], scaled: [3, 4, 5] },
  );
});

test('5. AST error & refusal literal audit across ordinal-and-latent-profile.ts and grand-finals-insert.ts', () => {
  for (const fp of [ORDINAL_LPA_PATH, BRIDGE_PATH]) {
    const src = fs.readFileSync(fp, 'utf8');
    const sf = ts.createSourceFile(path.basename(fp), src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let checked = 0;
    function visit(node) {
      if (ts.isThrowStatement(node) && node.expression) {
        const txt = node.expression.getText(sf);
        checked++;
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
        checked++;
        assert.match(msg, /[\u4e00-\u9fa5]/u);
        assert.doesNotMatch(msg, FORBIDDEN_BRACKETS_RE);
        assert.doesNotMatch(msg, FORBIDDEN_JARGON_RE);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.ok(checked >= 10, `Expected >= 10 throw checks in ${path.basename(fp)}, got ${checked}`);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene & WCAG control audit passes with zero inline styles, zero hex, and full labels', () => {
  const src = fs.readFileSync(PANEL_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'GrandFinalsMethodsPanel.tsx must use pure LF');
  const sf = ts.createSourceFile('GrandFinalsMethodsPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations = [];

  function hasParentLabel(node) {
    let cur = node.parent;
    while (cur) {
      if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
      cur = cur.parent;
    }
    return false;
  }

  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop)) {
          attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
        }
      }
      if (attrs.has('style')) violations.push('inline style forbidden');
      if (tag === 'button' && attrs.get('type') !== '"button"') violations.push('button missing type="button"');
      if ((tag === 'input' || tag === 'select' || tag === 'textarea') && !attrs.has('aria-label') && !hasParentLabel(node)) {
        violations.push(`${tag} missing label / aria-label`);
      }
    }
    if (
      !ts.isRegularExpressionLiteral(node) &&
      !(node.parent && ts.isImportDeclaration(node.parent)) &&
      (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ) {
      const txt = node.text;
      if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`bracket: ${txt}`);
      if (RAW_BOLD_MARKDOWN_RE.test(txt)) violations.push(`bold: ${txt}`);
      if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`hex: ${txt}`);
      if (QA_SLASH_TOKEN_RE.test(txt)) violations.push(`Q/A: ${txt}`);
      if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`causal: ${txt}`);
      if (FORBIDDEN_JARGON_RE.test(txt)) violations.push(`jargon: ${txt}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.deepEqual(violations, []);
});

// ============================================================================
// Part II: 定序回归与 Brant 平行线核验（computeOrdinalParallelCheck）（Tests 7–18）
// ============================================================================

test('7. computeOrdinalParallelCheck recovers positive cumulative log-odds (OR > 1) and passes Brant test under true proportional odds', () => {
  const prng = makePrng(7001);
  const n = 240;
  const x1 = Array.from({ length: n }, () => randNormal(prng));
  const x2 = Array.from({ length: n }, () => randNormal(prng));
  // Latent Y* = 1.15 * x1 - 0.65 * x2 + logistic_noise, cutpoints [-1.2, 0.0, 1.2] -> 4 ordered levels
  const y = x1.map((v1, i) => {
    const latent = 1.15 * v1 - 0.65 * x2[i] + randLogistic(prng);
    return latent <= -1.2 ? 1 : latent <= 0.0 ? 2 : latent <= 1.2 ? 3 : 4;
  });

  const res = computeOrdinalParallelCheck({
    outcome: y,
    predictors: [x1, x2],
    outcomeName: '市民满意度四级评价',
    predictorNames: ['服务响应及时性', '排队等候耗时'],
  });

  assert.equal(res.categories.length, 4);
  assert.equal(res.cutpointCount, 3);
  assert.equal(res.dfParallel, 4); // (4 - 2) * 2
  assert.equal(res.parallelPassed, true);
  assert.ok(res.pParallel >= 0.05, `Expected Brant p >= 0.05 under true PO, got ${res.pParallel}`);
  assert.equal(res.recommendedSpecification, 'proportional_odds_ologit');

  const [t1, t2] = res.proportionalOddsTerms;
  assert.ok(t1.beta > 0.7 && t1.oddsRatio > 2.0);
  assert.ok(t2.beta < -0.3 && t2.oddsRatio < 0.8);
  assert.ok(res.cutpoints[0].tau < res.cutpoints[1].tau && res.cutpoints[1].tau < res.cutpoints[2].tau);
});

test('8. computeOrdinalParallelCheck detects violated parallel lines (p_parallel < 0.05) and switches to threshold-specific robust OR rows', () => {
  const prng = makePrng(8002);
  const n = 220;
  const x = Array.from({ length: n }, () => randNormal(prng));
  // Directional slope reversal across thresholds:
  // Y=1 vs >1 has negative slope on z, while Y<=3 vs 4 has strong positive slope on z!
  const z = Array.from({ length: n }, (_, i) => (i / n) * 4 - 2);
  const yNonParallel = z.map(zv => {
    const u = prng();
    if (zv < -0.5) {
      return u < 0.08 ? 1 : u < 0.58 ? 2 : u < 0.96 ? 3 : 4;
    }
    if (zv > 0.5) {
      return u < 0.45 ? 1 : u < 0.50 ? 2 : u < 0.54 ? 3 : 4;
    }
    return u < 0.25 ? 1 : u < 0.60 ? 2 : u < 0.85 ? 3 : 4;
  });

  const res = computeOrdinalParallelCheck({
    outcome: yNonParallel,
    predictors: [z, x],
    outcomeName: '补贴档位定序偏好',
    predictorNames: ['家庭收入分层得分', '社区宣传触达度'],
  });

  assert.equal(res.parallelPassed, false);
  assert.ok(res.pParallel < 0.05, `Expected Brant p < 0.05 under slope reversal, got ${res.pParallel}`);
  assert.ok(res.warningCodes.includes(ORDINAL_PARALLEL_VIOLATED_WARNING));
  assert.equal(res.recommendedSpecification, 'generalized_threshold_logit');

  // Table must contain threshold-specific generalized robust OR rows!
  assert.ok(res.rows.some(r => r[0].includes('分阈值稳健（Y > 1）')));
  assert.ok(res.rows.some(r => r[0].includes('分阈值稳健（Y > 3）')));
  assert.ok(res.thresholdModels[0].terms[0].oddsRatio < 1.0);
  assert.ok(res.thresholdModels[2].terms[0].oddsRatio > 1.5);
});

test('9. Brant chiSquareParallel and pParallel are strictly invariant to affine linear rescaling of predictors', () => {
  const prng = makePrng(9003);
  const x = Array.from({ length: 120 }, () => randNormal(prng));
  const y = x.map(xv => {
    const latent = 0.8 * xv + randLogistic(prng);
    return latent < -0.8 ? 1 : latent < 0.8 ? 2 : 3;
  });
  const xRescaled = x.map(v => 100 + 25 * v);

  const r1 = computeOrdinalParallelCheck({ outcome: y, predictors: [x] });
  const r2 = computeOrdinalParallelCheck({ outcome: y, predictors: [xRescaled] });

  assert.ok(Math.abs(r1.chiSquareParallel - r2.chiSquareParallel) < 1e-7);
  assert.ok(Math.abs(r1.pParallel - r2.pParallel) < 1e-7);
  assert.ok(Math.abs(r1.logLikelihood - r2.logLikelihood) < 1e-7);
  // Slope scales inversely by 25: beta_2 * 25 === beta_1
  assert.ok(Math.abs(r2.proportionalOddsTerms[0].beta * 25 - r1.proportionalOddsTerms[0].beta) < 1e-5);
});

test('10. computeOrdinalParallelCheck supports all 3-level through 7-level ordered scales cleanly', () => {
  const prng = makePrng(1004);
  for (const numLevels of [3, 5, 7]) {
    const n = 160;
    const x = Array.from({ length: n }, () => randNormal(prng));
    const y = x.map((xv, i) => {
      if (i < numLevels * 3) return (i % numLevels) + 1; // guarantee >= 3 per level
      const raw = Math.floor(((xv + 2.5) / 5) * numLevels) + 1;
      return Math.max(1, Math.min(numLevels, raw));
    });
    const res = computeOrdinalParallelCheck({ outcome: y, predictors: [x] });
    assert.equal(res.categories.length, numLevels);
    assert.equal(res.cutpointCount, numLevels - 1);
    assert.equal(res.dfParallel, numLevels - 2);
  }
});

test('11. computeOrdinalParallelCheck rejects <3 levels (binary) and >7 levels with clear Chinese guidance', () => {
  const x = Array.from({ length: 50 }, (_, i) => (i % 5) + 1);
  const yBin = Array.from({ length: 50 }, (_, i) => i % 2);
  assert.throws(
    () => computeOrdinalParallelCheck({ outcome: yBin, predictors: [x] }),
    /3 至 7 个有序等级.*二元 Logistic 回归/u,
  );
  const yEight = Array.from({ length: 80 }, (_, i) => (i % 8) + 1);
  const x80 = Array.from({ length: 80 }, (_, i) => (i % 7) * 0.4 + 1);
  assert.throws(
    () => computeOrdinalParallelCheck({ outcome: yEight, predictors: [x80] }),
    /3 至 7 个有序等级/u,
  );
});

test('12. computeOrdinalParallelCheck enforces row-wise complete-case deletion with zero mean imputation', () => {
  const prng = makePrng(1206);
  const x = Array.from({ length: 90 }, () => 3 + randNormal(prng));
  const y = x.map(xv => (xv < 2.5 ? 1 : xv < 3.5 ? 2 : 3));
  // Add stochasticity so no separation
  for (let i = 0; i < 90; i += 5) y[i] = ((i / 5) % 3) + 1;

  const xDirty = [...x];
  const yDirty = [...y];
  xDirty[4] = null;
  yDirty[18] = Number.NaN;
  xDirty[55] = undefined;

  const keep = Array.from({ length: 90 }, (_, i) => i).filter(i => ![4, 18, 55].includes(i));
  const cleanRes = computeOrdinalParallelCheck({
    outcome: keep.map(i => y[i]),
    predictors: [keep.map(i => x[i])],
  });
  const dirtyRes = computeOrdinalParallelCheck({
    outcome: yDirty,
    predictors: [xDirty],
  });

  assert.equal(dirtyRes.n, 87);
  assert.equal(dirtyRes.excludedCount, 3);
  assert.equal(dirtyRes.chiSquareParallel, cleanRes.chiSquareParallel);
  assert.equal(dirtyRes.proportionalOddsTerms[0].oddsRatio, cleanRes.proportionalOddsTerms[0].oddsRatio);
});

test('13. computeOrdinalParallelCheck stabilizes quasi-complete separation without SE explosion (SE < 50)', () => {
  const x = Array.from({ length: 60 }, (_, i) => i / 10);
  // Almost deterministic threshold jump at x = 2.0 and x = 4.0
  const y = x.map(v => (v < 2.0 ? 1 : v < 4.0 ? 2 : 3));
  const res = computeOrdinalParallelCheck({ outcome: y, predictors: [x] });
  assert.ok(Number.isFinite(res.proportionalOddsTerms[0].se));
  assert.ok(res.proportionalOddsTerms[0].se < 50, `SE exploded: ${res.proportionalOddsTerms[0].se}`);
  assert.ok(Number.isFinite(res.chiSquareParallel));
});

test('14. computeOrdinalParallelCheck rejects sparse category (<2 cases), constant predictor, and tiny n', () => {
  const x = Array.from({ length: 40 }, (_, i) => (i % 5) + 1);
  const ySparse = [1, ...new Array(19).fill(2), ...new Array(20).fill(3)]; // category 1 has only 1 case!
  assert.throws(
    () => computeOrdinalParallelCheck({ outcome: ySparse, predictors: [x] }),
    /仅含 1 份样本/u,
  );
  const yOk = [...new Array(13).fill(1), ...new Array(13).fill(2), ...new Array(14).fill(3)];
  assert.throws(
    () => computeOrdinalParallelCheck({ outcome: yOk, predictors: [new Array(40).fill(5)] }),
    /标准差为零/u,
  );
  assert.throws(
    () => computeOrdinalParallelCheck({ outcome: [1, 1, 2, 2, 3, 3], predictors: [[1, 2, 3, 4, 5, 6]] }),
    /完整有效观测不足/u,
  );
});

test('15. buildOrdinalParallelBooktabs renders valid Markdown & LaTeX Booktabs and explicitly distinguishes OR from probability ratio', () => {
  const tbl = buildTenMethodSurveyFixture();
  const ex = buildOrdinalParallelBooktabs({
    outcome: tbl.rows.map(r => Number(r[7])),
    predictors: [tbl.rows.map(r => Number(r[3])), tbl.rows.map(r => Number(r[8]))],
    outcomeName: '服务推荐意愿四级定序档位',
    predictorNames: ['价格敏感与实惠诉求', '社区步行可达便利度'],
  });
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\midrule[\s\S]*\\bottomrule/u);
  assert.match(ex.nonCausalInterpretation, /累积发生比之比而非直接发生概率倍数/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'ordinalBooktabs');
});

test('16. ordinal LR chi-square and McFadden pseudo R² are positive when predictor strongly predicts ordered outcome', () => {
  const tbl = buildTenMethodSurveyFixture();
  const ex = computeOrdinalParallelCheck({
    outcome: tbl.rows.map(r => Number(r[7])),
    predictors: [tbl.rows.map(r => Number(r[3])), tbl.rows.map(r => Number(r[8]))],
  });
  assert.ok(ex.logLikelihood > ex.nullLogLikelihood);
  assert.ok(ex.lrChiSquare > 15);
  assert.ok(ex.mcfaddenPseudoR2 > 0.04 && ex.mcfaddenPseudoR2 < 1.0);
});

test('17. per-predictor Brant decomposition has df = J - 2 and flags specific non-parallel predictor', () => {
  const prng = makePrng(1701);
  const n = 200;
  const xBad = Array.from({ length: n }, (_, i) => (i / n) * 4 - 2);
  const xGood = Array.from({ length: n }, () => randNormal(prng));
  const y = xBad.map((zv, i) => {
    const u = 1 / (1 + Math.exp(-(0.4 * xGood[i] + 0.5 * randNormal(prng))));
    if (zv < -0.5) return u < 0.06 ? 1 : u < 0.55 ? 2 : u < 0.95 ? 3 : 4;
    if (zv > 0.5) return u < 0.45 ? 1 : u < 0.50 ? 2 : u < 0.55 ? 3 : 4;
    return u < 0.25 ? 1 : u < 0.60 ? 2 : u < 0.85 ? 3 : 4;
  });
  const res = computeOrdinalParallelCheck({
    outcome: y,
    predictors: [xBad, xGood],
    predictorNames: ['非平行变量', '平行协变量'],
  });
  assert.equal(res.proportionalOddsTerms[0].brantDf, 2);
  assert.equal(res.proportionalOddsTerms[0].violatesParallel, true);
});

test('18. custom parallelAlpha parameter adjusts parallel-lines rejection threshold deterministically', () => {
  const tbl = buildTenMethodSurveyFixture();
  const resStrict = computeOrdinalParallelCheck({
    outcome: tbl.rows.map(r => Number(r[7])),
    predictors: [tbl.rows.map(r => Number(r[3]))],
    parallelAlpha: 0.9999, // virtually guaranteed to flag
  });
  assert.equal(resStrict.parallelPassed, false);
});

// ============================================================================
// Part III: 潜在剖面高斯对角 EM 与 BIC / Entropy 优选（computeLatentProfileSelection）（Tests 19–30）
// ============================================================================

test('19. computeLatentProfileSelection recovers exact K* = 3 on 3 well-separated profiles with Entropy > 0.90 and minClassPct ~ 33%', () => {
  const tbl = buildTenMethodSurveyFixture();
  const res = computeLatentProfileSelection({
    indicators: [
      tbl.rows.map(r => Number(r[3])),
      tbl.rows.map(r => Number(r[4])),
      tbl.rows.map(r => Number(r[5])),
    ],
    indicatorNames: ['价格敏感诉求', '营养品质期待', '线上点餐习惯'],
  });

  assert.deepEqual(res.kRange, [2, 3, 4, 5]);
  assert.equal(res.selectedK, 3);
  assert.equal(res.selectionRule, 'qualified_min_bic');
  assert.ok(res.selectedModel.entropy > 0.9, `Expected Entropy > 0.90, got ${res.selectedModel.entropy}`);
  assert.ok(res.selectedModel.minClassPct > 28 && res.selectedModel.minClassPct < 38);
  assert.equal(res.selectedModel.profiles.length, 3);
  // Profiles are ordered ascending by composite Z mean: Profile 1 < Profile 2 < Profile 3
  assert.ok(res.selectedModel.profiles[0].rawMeans[0] < res.selectedModel.profiles[1].rawMeans[0]);
  assert.ok(res.selectedModel.profiles[1].rawMeans[0] < res.selectedModel.profiles[2].rawMeans[0]);
});

test('20. computeLatentProfileSelection rejects raw-min-BIC model containing a <5% outlier spurious class (LPA_SPURIOUS_TINY_OR_FUZZY_CLASS_REJECTED)', () => {
  const prng = makePrng(2020);
  const ind1 = [];
  const ind2 = [];
  const ind3 = [];
  // 2 main balanced clusters (58 cases each = 116) + 3 extreme outlier cases (2.5% < 5.0% spurious cluster!)
  for (let i = 0; i < 58; i++) {
    ind1.push(2.0 + 0.22 * randNormal(prng));
    ind2.push(2.1 + 0.22 * randNormal(prng));
    ind3.push(1.9 + 0.22 * randNormal(prng));
  }
  for (let i = 0; i < 58; i++) {
    ind1.push(4.2 + 0.22 * randNormal(prng));
    ind2.push(4.3 + 0.22 * randNormal(prng));
    ind3.push(4.1 + 0.22 * randNormal(prng));
  }
  // 3 extreme outliers at +15! K=3 will get much lower BIC because of huge variance reduction,
  // YET its smallest class is 3/119 = 2.52% < 5.0%, so K* MUST reject K=3 and pick K* = 2!
  for (let i = 0; i < 3; i++) {
    ind1.push(15.0 + 0.05 * i);
    ind2.push(15.2 + 0.05 * i);
    ind3.push(14.8 + 0.05 * i);
  }

  const res = computeLatentProfileSelection({
    indicators: [ind1, ind2, ind3],
    kRange: [2, 3, 4],
  });

  assert.ok(res.rawMinBicK >= 3, `Expected raw min BIC at K>=3 due to extreme outliers, got ${res.rawMinBicK}`);
  assert.equal(res.selectedK, 2, `Expected qualified selection to reject <5% spurious class and pick K*=2, got ${res.selectedK}`);
  assert.equal(res.spuriousMinBicRejected, true);
  assert.ok(res.warningCodes.includes(LPA_SPURIOUS_REJECTED_WARNING));
});

test('21. computeLatentProfileSelection emits LPA_LOW_ENTROPY_LT_080 warning when clusters are heavily overlapping single-Gaussian noise', () => {
  const prng = makePrng(2121);
  // Pure unimodal isotropic Gaussian noise -> low classification certainty
  const ind1 = Array.from({ length: 120 }, () => 3.0 + randNormal(prng));
  const ind2 = Array.from({ length: 120 }, () => 3.0 + randNormal(prng));

  const res = computeLatentProfileSelection({
    indicators: [ind1, ind2],
    entropyThreshold: 0.92, // high bar guaranteed to trigger low-entropy caution on unimodal cloud
  });
  assert.ok(res.warningCodes.includes(LPA_LOW_ENTROPY_WARNING));
  assert.match(res.warnings.join(' '), /分类熵|硬分群/u);
});

test('22. computeLatentProfileSelection emits LPA_TINY_SPURIOUS_CLASS_LT_5PCT when minClassPctThreshold cannot be met by any K', () => {
  const prng = makePrng(2222);
  // 98 cases in one tight cluster + 2 extreme outliers (2.0% < 5%) -> even K=2 puts the 2 outliers in class 2 (2% < 5%)!
  const ind1 = [
    ...Array.from({ length: 98 }, () => 2.5 + 0.15 * randNormal(prng)),
    25.0,
    25.2,
  ];
  const ind2 = [
    ...Array.from({ length: 98 }, () => 2.5 + 0.15 * randNormal(prng)),
    25.1,
    25.3,
  ];

  const res = computeLatentProfileSelection({
    indicators: [ind1, ind2],
    kRange: [2, 3],
  });
  assert.ok(res.selectedModel.minClassPct < 5.0);
  assert.ok(res.warningCodes.includes(LPA_TINY_CLASS_WARNING));
});

test('23. computeLatentProfileSelection recovers anti-correlated orthogonal profiles ((+2, -2) vs (-2, +2)) cleanly via Gonzalez fallback', () => {
  const prng = makePrng(2323);
  const ind1 = [];
  const ind2 = [];
  // Row-mean Z is ~0 for BOTH groups! Tests deterministic saddle-point escape!
  for (let i = 0; i < 50; i++) {
    const eps = 0.15 * randNormal(prng);
    ind1.push(2.0 + eps);
    ind2.push(-2.0 - eps);
  }
  for (let i = 0; i < 50; i++) {
    const eps = 0.15 * randNormal(prng);
    ind1.push(-2.0 + eps);
    ind2.push(2.0 - eps);
  }

  const res = computeLatentProfileSelection({
    indicators: [ind1, ind2],
    kRange: [2, 3],
  });
  assert.equal(res.selectedK, 2);
  assert.ok(res.selectedModel.entropy > 0.95);
  assert.equal(res.selectedModel.minClassCount, 50);
});

test('24. computeLatentProfileSelection is 100% deterministic across repeated invocations (zero PRNG drift)', () => {
  const tbl = buildTenMethodSurveyFixture();
  const cols = [
    tbl.rows.map(r => Number(r[3])),
    tbl.rows.map(r => Number(r[4])),
    tbl.rows.map(r => Number(r[5])),
  ];
  const runA = computeLatentProfileSelection({ indicators: cols });
  const runB = computeLatentProfileSelection({ indicators: cols });

  assert.equal(runA.selectedK, runB.selectedK);
  assert.deepEqual(
    runA.candidates.map(c => [c.k, c.logLikelihood, c.bic, c.abic, c.entropy, c.minClassPct]),
    runB.candidates.map(c => [c.k, c.logLikelihood, c.bic, c.abic, c.entropy, c.minClassPct]),
  );
});

test('25. computeLatentProfileSelection exact AIC, BIC, aBIC, and parameter count p_K = 2KD + K - 1 identities hold', () => {
  const tbl = buildTenMethodSurveyFixture();
  const res = computeLatentProfileSelection({
    indicators: [
      tbl.rows.map(r => Number(r[3])),
      tbl.rows.map(r => Number(r[4])),
      tbl.rows.map(r => Number(r[5])),
      tbl.rows.map(r => Number(r[8])),
    ],
  });
  const n = res.n;
  const D = 4;
  for (const c of res.candidates) {
    assert.equal(c.numParams, 2 * c.k * D + (c.k - 1));
    assert.ok(Math.abs(c.aic - (-2 * c.logLikelihood + 2 * c.numParams)) < 1e-9);
    assert.ok(Math.abs(c.bic - (-2 * c.logLikelihood + c.numParams * Math.log(n))) < 1e-9);
    assert.ok(Math.abs(c.abic - (-2 * c.logLikelihood + c.numParams * Math.log((n + 2) / 24))) < 1e-9);
    assert.ok(c.entropy >= 0 && c.entropy <= 1);
  }
});

test('26. computeLatentProfileSelection enforces row-wise complete-case deletion with zero mean imputation', () => {
  const tbl = buildTenMethodSurveyFixture();
  const c1 = tbl.rows.map(r => Number(r[3]));
  const c2 = tbl.rows.map(r => Number(r[4]));
  const c3 = tbl.rows.map(r => Number(r[5]));

  const c1Dirty = [...c1];
  const c2Dirty = [...c2];
  const c3Dirty = [...c3];
  c1Dirty[0] = null;
  c2Dirty[49] = Number.NaN;
  c3Dirty[112] = undefined;

  const keep = Array.from({ length: c1.length }, (_, i) => i).filter(i => ![0, 49, 112].includes(i));
  const cleanRes = computeLatentProfileSelection({
    indicators: [keep.map(i => c1[i]), keep.map(i => c2[i]), keep.map(i => c3[i])],
  });
  const dirtyRes = computeLatentProfileSelection({
    indicators: [c1Dirty, c2Dirty, c3Dirty],
  });

  assert.equal(dirtyRes.n, 147);
  assert.equal(dirtyRes.excludedCount, 3);
  assert.equal(dirtyRes.selectedK, cleanRes.selectedK);
  assert.equal(dirtyRes.selectedModel.bic, cleanRes.selectedModel.bic);
});

test('27. computeLatentProfileSelection supports kRange up to K = 6 cleanly', () => {
  const tbl = buildTenMethodSurveyFixture();
  const res = computeLatentProfileSelection({
    indicators: [tbl.rows.map(r => Number(r[3])), tbl.rows.map(r => Number(r[4]))],
    kRange: [2, 3, 4, 5, 6],
  });
  assert.equal(res.candidates.length, 5);
  assert.equal(res.candidates[4].k, 6);
});

test('28. computeLatentProfileSelection rejects <2 indicators, >12 indicators, invalid kRange, constant column, and small n', () => {
  const col = Array.from({ length: 60 }, (_, i) => (i % 5) + 1);
  assert.throws(() => computeLatentProfileSelection({ indicators: [col] }), /至少需要选择 2 个/u);
  assert.throws(
    () => computeLatentProfileSelection({ indicators: new Array(13).fill(col) }),
    /最多支持 12 个/u,
  );
  assert.throws(
    () => computeLatentProfileSelection({ indicators: [col, col], kRange: [1, 2] }),
    /2 至 6 之间/u,
  );
  assert.throws(
    () => computeLatentProfileSelection({ indicators: [col, new Array(60).fill(3)] }),
    /标准差为零/u,
  );
  assert.throws(
    () => computeLatentProfileSelection({ indicators: [[1, 2, 3, 4], [2, 3, 4, 5]] }),
    /完整有效样本不少于/u,
  );
});

test('29. buildLatentProfileBooktabs renders 9-column Markdown & LaTeX Booktabs with zero hygiene violations', () => {
  const tbl = buildTenMethodSurveyFixture();
  const ex = buildLatentProfileBooktabs({
    indicators: [
      tbl.rows.map(r => Number(r[3])),
      tbl.rows.map(r => Number(r[4])),
      tbl.rows.map(r => Number(r[5])),
    ],
    indicatorNames: ['价格敏感诉求', '膳食营养期待', '线上点餐习惯'],
  });
  assert.equal(ex.headers.length, 9);
  assert.equal(ex.rows.length, 4);
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\bottomrule/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'lpaBooktabs');
});

test('30. modalAssignments length equals complete-case n and sums exactly to classCounts', () => {
  const tbl = buildTenMethodSurveyFixture();
  const res = computeLatentProfileSelection({
    indicators: [tbl.rows.map(r => Number(r[3])), tbl.rows.map(r => Number(r[4]))],
  });
  assert.equal(res.selectedModel.modalAssignments.length, res.n);
  const sumCounts = res.selectedModel.classCounts.reduce((a, b) => a + b, 0);
  assert.equal(sumCounts, res.n);
});

// ============================================================================
// Part IV: 满配 10 类方法 OMML、工作台 VM 交互与一键入稿闭环（Tests 31–42）
// ============================================================================

test('31. runGrandFinalsMethod executes ordinal_brant on SurveyTable and routes to drivers.model', () => {
  const tbl = buildTenMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    { method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'ordinal_brant');
  assert.equal(run.snapshotMethod, 'ordinal-parallel');
  assert.equal(run.node, 'drivers.model');
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'ordinalRun',
  );
});

test('32. runGrandFinalsMethod executes latent_profile on SurveyTable and routes to segments.cluster', () => {
  const tbl = buildTenMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    { method: 'latent_profile', indicatorCols: [3, 4, 5] },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'latent_profile');
  assert.equal(run.snapshotMethod, 'latent-profile');
  assert.equal(run.node, 'segments.cluster');
  assert.equal(run.metrics[0].value, 3); // K* = 3
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'lpaRun',
  );
});

test('33. 100% of display formulas across ALL 10 Grand-Finals methods (20 formulas) pass texProblem === null and convert to Word OMML XML', () => {
  const tbl = buildTenMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 6, conditionCols: [3, 4, 5] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 5, outcomeCol: 6, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 6, covariateCols: [3, 8] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 主城区: 35, 近郊新城: 40, 远郊村镇: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6, covariateCols: [8] },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0, covariateCols: [8] },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3, covariateCols: [8] },
    { method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] },
    { method: 'latent_profile', indicatorCols: [3, 4, 5] },
  ];

  let formulaCount = 0;
  for (const spec of specs) {
    const run = runGrandFinalsMethod(spec, tbl);
    assert.equal('refused' in run, false, `Method ${spec.method} unexpectedly refused`);
    assert.equal(run.writing.formulas.length, 2);
    for (const tex of run.writing.formulas) {
      formulaCount++;
      assert.equal(texProblem(tex), null, `texProblem in ${spec.method}: ${tex}`);
      const omml = texToOmml(tex, true);
      assert.match(omml, /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
  }
  assert.equal(formulaCount, 20);
});

test('34. sequential insertion of ALL 10 Grand-Finals methods into one EditorContent resolves every [[表:@N]] reference and passes verifyResearchQuality', async () => {
  const tbl = buildTenMethodSurveyFixture();
  let doc = parseEditorContent(createEditorContent());
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 9, dysfunctionalCol: 10 }] },
    { method: 'fsqca', outcomeCol: 6, conditionCols: [3, 4, 5] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 5, outcomeCol: 6, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 6, covariateCols: [3, 8] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 主城区: 35, 近郊新城: 40, 远郊村镇: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 4, outcomeCol: 6 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 6, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 6, policyPeriod: 3 },
    { method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] },
    { method: 'latent_profile', indicatorCols: [3, 4, 5] },
  ];

  for (const spec of specs) {
    const { snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '十模全栈实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
    doc = applyReportInsert(doc, insert).content;
  }

  assert.equal(doc.quality?.results.length, 10);
  await verifyResearchQuality(doc.quality);
  const allBodies = doc.report.map(s => s.body).join('\n');
  assert.equal(allBodies.includes('@'), false);
});

test('35. GrandFinalsMethodsPanel VM mount exposes >= 10 method radios including ordinal_brant and latent_profile', async () => {
  const screen = mountPanelInVm();
  const radios = walkVm(screen.tree).filter(n => n.type === 'button' && n.props?.role === 'radio');
  assert.ok(radios.length >= 10);
  const radioTitles = radios.map(r => vmText(r));
  assert.ok(radioTitles.some(t => t.includes('定序回归与平行线核验')));
  assert.ok(radioTitles.some(t => t.includes('潜在剖面（LPA）优选')));
  screen.unmount();
});

test('36. GrandFinalsMethodsPanel interactive ordinal_brant flow computes Brant check and writes into drivers.model with duplicate-write lock', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('定序回归与平行线核验'))
    .props.onClick();
  await screen.settle();

  walkVm(screen.tree)
    .find(n => n.type === 'select' && n.props?.['aria-label'] === '定序结果变量列（3–7 级有序编码）')
    .props.onChange({ target: { value: '7' } });
  await screen.settle();

  walkVm(screen.tree)
    .find(n => n.type === 'input' && n.props?.['aria-label'] === '定序解释变量 价格敏感与实惠诉求')
    .props.onChange();
  await screen.settle();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /Brant 平行线联合检验/u);

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n).trim() === '写进报告');
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');

  const lockedBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n).trim() === '已写进报告');
  assert.ok(lockedBtn && lockedBtn.props.disabled === true);
  screen.unmount();
});

test('37. GrandFinalsMethodsPanel interactive latent_profile flow selects K* = 3 and writes into segments.cluster', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('潜在剖面（LPA）优选'))
    .props.onClick();
  await screen.settle();

  for (const label of [
    '潜在剖面指标 价格敏感与实惠诉求',
    '潜在剖面指标 膳食营养品质期待',
    '潜在剖面指标 线上点餐使用习惯',
  ]) {
    walkVm(screen.tree)
      .find(n => n.type === 'input' && n.props?.['aria-label'] === label)
      .props.onChange();
    await screen.settle();
  }

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /K = 3（最优）/u);

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n).trim() === '写进报告');
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'segments.cluster');
  screen.unmount();
});

test('38. GrandFinalsMethodsPanel refuses incomplete ordinal_brant and latent_profile selections with pure Chinese alerts', async () => {
  const screen = mountPanelInVm();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('定序回归与平行线核验'))
    .props.onClick();
  await screen.settle();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  assert.match(vmText(walkVm(screen.tree).find(n => n.props?.role === 'alert')), /定序结果变量列/u);

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('潜在剖面（LPA）优选'))
    .props.onClick();
  await screen.settle();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  assert.match(vmText(walkVm(screen.tree).find(n => n.props?.role === 'alert')), /2 至 12 个/u);
  screen.unmount();
});

test('39. simulated: true marks ResultSnapshot.classification === simulated and injects SIMULATED_MARK for ordinal_brant and latent_profile', async () => {
  const tbl = buildTenMethodSurveyFixture();
  for (const spec of [
    { method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] },
    { method: 'latent_profile', indicatorCols: [3, 4, 5] },
  ]) {
    const run = runGrandFinalsMethod(spec, tbl);
    assert.equal('refused' in run, false);
    const ins = await grandFinalsInsert(run, { name: '演练表.csv', hash: '', simulated: true });
    const doc = applyReportInsert(parseEditorContent(createEditorContent()), ins).content;
    assert.equal(doc.quality?.results[0]?.classification, 'simulated');
    assert.ok(doc.report.some(s => s.body.includes(SIMULATED_MARK)));
  }
});

test('40. SurveyTable missingCodes (-99 / -98) are excluded row-wise without imputation in ordinal_brant and latent_profile', () => {
  const base = buildTenMethodSurveyFixture();
  const dirtyRows = base.rows.map(r => [...r]);
  dirtyRows[2][7] = '-99'; // ordinal outcome
  dirtyRows[14][3] = '-98'; // lpa indicator 1 / predictor
  dirtyRows[28][4] = 'bad'; // invalid numeric in lpa indicator 2
  const dirtyTbl = { ...base, rows: dirtyRows };

  const ordRun = runGrandFinalsMethod({ method: 'ordinal_brant', outcomeCol: 7, predictorCols: [3, 8] }, dirtyTbl, ['-99', '-98']);
  assert.equal('refused' in ordRun, false);
  assert.equal(ordRun.missingRows, 2);
  assert.equal(ordRun.n, 148);

  const lpaRun = runGrandFinalsMethod({ method: 'latent_profile', indicatorCols: [3, 4, 5] }, dirtyTbl, ['-99', '-98']);
  assert.equal('refused' in lpaRun, false);
  assert.equal(lpaRun.missingRows, 1);
  assert.equal(lpaRun.invalidRows, 1);
  assert.equal(lpaRun.n, 148);
});

test('41. runGrandFinalsMethod refuses invalid column counts for ordinal_brant (0 predictors) and latent_profile (1 indicator)', () => {
  const tbl = buildTenMethodSurveyFixture();
  const r1 = runGrandFinalsMethod({ method: 'ordinal_brant', outcomeCol: 7, predictorCols: [] }, tbl);
  assert.ok('refused' in r1 && /1 至 12 个/u.test(r1.refused));

  const r2 = runGrandFinalsMethod({ method: 'latent_profile', indicatorCols: [3] }, tbl);
  assert.ok('refused' in r2 && /2 至 12 个/u.test(r2.refused));
});

test('42. CI-FE-41 self-check: >= 36 tests, pure LF, and zero .only / .skip / .todo traps', () => {
  const selfPath = fileURLToPath(import.meta.url);
  const selfSrc = fs.readFileSync(selfPath, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-41 must use pure LF');
  const count = (selfSrc.match(/^test\(/gmu) ?? []).length;
  assert.ok(count >= 36, `Expected >= 36 tests in CI-FE-41, got ${count}`);
  for (const forbidden of [['test', 'only'], ['test', 'skip'], ['test', 'todo']]) {
    assert.equal(selfSrc.includes(forbidden.join('.')), false);
  }
});
