/**
 * CI-FE-53: 精确断点回归（Sharp RDD）与熵平衡精确矩加权（Entropy Balancing）永久门禁
 * （Grand-Finals 20-Method Sharp Regression Discontinuity & Entropy Balancing Permanent Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：rdd-and-entropy-balancing-weaver.ts 运行时仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重型依赖，全部纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零违禁工程词；
 * 3. Sharp RDD 局部线性精度：一阶局部线性三角核/矩形核加权最小二乘、IK 插件最优带宽 h_IK、0.5h–2.0h 四档带宽敏感性、
 *    HC1/HC2 异方差稳健标准误、局部对称二项密度连续性反操纵检验 z_density、分箱散点与拟合曲线；
 * 4. Hainmueller 熵平衡精确矩校准精度：一阶均值与二阶方差对偶阻尼牛顿优化、单点权重上界注水投影、未加权/Logit-IPW/EBAL
 *    三态 |SMD| 收敛、Kish Deff_w 与有效样本量 n_eff 折减披露、双重平衡 τ̂_EBAL 与影响函数标准误；
 * 5. 满配 20 类总决赛方法一键入稿、Word OOXML 公式直转与 GrandFinalsMethodsPanel.tsx 交互式工作台全流程验证。
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

import * as advancedAnalysis from '../lib/advanced-analysis.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import * as grandFinalsInsertMod from '../lib/grand-finals-insert.ts';
import {
  GRAND_FINALS_METHODS,
  GRAND_FINALS_NODES,
  computeAndBuildGrandFinalsBundle,
  grandFinalsColumns,
  runGrandFinalsMethod,
} from '../lib/grand-finals-insert.ts';
import * as inlineMath from '../lib/inline-math.ts';
import { texProblem, texToOmml } from '../lib/omml.ts';
import {
  EBAL_DEFF_COLLAPSE_THRESHOLD,
  EBAL_DEFAULT_ALPHA,
  EBAL_DEFAULT_MAX_WEIGHT_RATIO,
  EBAL_EXTREME_WEIGHT_WARNING,
  EBAL_RESIDUAL_IMBALANCE_WARNING,
  EBAL_SAMPLE_COLLAPSE_WARNING,
  RDD_BANDWIDTH_FRAGILE_WARNING,
  RDD_DEFAULT_ALPHA,
  RDD_DEFAULT_BANDWIDTH_MULTIPLIERS,
  RDD_DENSITY_MANIPULATION_WARNING,
  RDD_IK_TRIANGULAR_CONSTANT,
  RDD_IK_UNIFORM_CONSTANT,
  RDD_SPARSE_WINDOW_NOTICE,
  buildEntropyBalancingBooktabs,
  buildSharpRddBooktabs,
  computeEntropyBalancingAtt,
  computeImbensKalyanaramanBandwidth,
  computeLocalDensityContinuityTest,
  computeQuickEbalAndRddFromSurveyRows,
  computeQuickQuasiFromSurveyRows,
  computeQuickQuasiStripFromSurveyRows,
  computeQuickRddAndEbalFromSurveyRows,
  computeSharpRddLocalLinear,
  projectBoundedSumWeights,
} from '../lib/rdd-and-entropy-balancing-weaver.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'rdd-and-entropy-balancing-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'f'.repeat(64);
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BANNED_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|LangGraph|Traceback|TypeError|ValueError|\x50rompt)\b|\u7b97\u5b50|\u6c99\u76d2|\u5927\u6a21\u578b|\u63d0\u793a\u8bcd|\u515c\u5e95|(?<!<)\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const CAUSAL_OVERREACH_RE = /必然导致|彻底消除|直接决定/u;

function assertCleanAcademicText(text, label = 'text') {
  assert.equal(typeof text, 'string', `${label} must be string`);
  assert.ok(text.length > 0, `${label} must be non-empty`);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(text), false, `${label} contains forbidden CJK brackets: ${text}`);
  assert.equal(text.includes('**'), false, `${label} contains raw markdown bold **: ${text}`);
  assert.equal(BANNED_JARGON_RE.test(text), false, `${label} contains banned jargon or p=0.000: ${text}`);
  assert.equal(CAUSAL_OVERREACH_RE.test(text), false, `${label} contains causal overreach: ${text}`);
}

function makeRng(seed = 202643) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNormal(rng) {
  return () => {
    const u1 = Math.max(1e-12, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

function buildTwentyMethodSurveyFixture() {
  const rng = makeRng(2026043);
  const randn = makeNormal(rng);
  const header = [
    'district_name',
    'treat_pilot',
    'survey_wave',
    'c1_item1',
    'c1_item2',
    'c1_item3',
    'c2_item1',
    'c2_item2',
    'c2_item3',
    'outcome_y',
    'ordinal_grade',
    'coord_x',
    'coord_y',
    'kano_f1',
    'kano_d1',
    'duration_sec',
    'gender_group',
    'age_stratum',
    'subsidy_score',
  ];
  const lines = [header.join(',')];
  const districts = ['城东片区', '城西片区', '城南片区', '城北片区'];
  const genders = ['男', '女'];
  const ages = ['青年组', '中年组', '老年组'];

  for (let i = 0; i < 180; i++) {
    const dist = districts[i % 4];
    const gender = i % 3 === 0 ? genders[0] : genders[1];
    const age = i % 5 === 0 ? ages[2] : i % 2 === 0 ? ages[0] : ages[1];
    const lat1 = (i % 3 === 0 ? -1.1 : i % 3 === 1 ? 0.1 : 1.2) + 0.3 * randn();
    const lat2 = 0.35 * lat1 + 0.85 * randn();
    const clampLikert = v => Math.max(1, Math.min(7, Math.round(4 + 1.25 * v)));
    const c11 = clampLikert(0.86 * lat1 + 0.35 * randn());
    const c12 = clampLikert(0.83 * lat1 + 0.38 * randn());
    const c13 = clampLikert(0.80 * lat1 + 0.42 * randn());
    const c21 = clampLikert(0.85 * lat2 + 0.36 * randn());
    const c22 = clampLikert(0.82 * lat2 + 0.39 * randn());
    const c23 = clampLikert(0.79 * lat2 + 0.43 * randn());

    const subsidyScore = Number((40 + (40 * i) / 179 + 0.8 * randn()).toFixed(3));
    const aboveSubsidy = subsidyScore >= 60 ? 1 : 0;
    const pTreat = 1 / (1 + Math.exp(-(0.35 * (c11 - 4) + 0.25 * (c21 - 4))));
    const treat = rng() < pTreat ? 1 : 0;
    const wave = (i % 4) + 1;
    const gx = i % 10;
    const gy = Math.floor(i / 10);
    const spatialEffect = gx < 5 && gy < 9 ? 1.7 : -1.3;
    const post = wave >= 3 ? 1 : 0;
    const y = (
      10 +
      0.75 * c11 +
      0.52 * c21 +
      1.55 * treat +
      1.05 * treat * post +
      1.85 * aboveSubsidy +
      0.04 * (subsidyScore - 60) +
      0.25 * spatialEffect +
      0.42 * randn()
    ).toFixed(4);
    const ord = Math.max(1, Math.min(4, Math.round(1.4 + 0.32 * c11 + 0.22 * c21 + 0.3 * randn())));
    const kf = (i % 3) + 1;
    const kd = kf <= 2 ? 5 : 4;
    const dur = i === 0 ? 15 : i === 1 ? 1680 : Math.round(185 + 42 * Math.abs(randn()));

    lines.push(
      [
        dist,
        treat,
        wave,
        c11,
        c12,
        c13,
        c21,
        c22,
        c23,
        y,
        ord,
        gx * 10,
        gy * 10,
        kf,
        kd,
        dur,
        gender,
        age,
        subsidyScore,
      ].join(','),
    );
  }

  const table = parseSurveyCsv(lines.join('\n'));
  table.columnLabels = {
    district_name: '所属片区网格',
    treat_pilot: '智慧服务试点组',
    survey_wave: '追踪调查轮次',
    c1_item1: '服务响应及时度题1',
    c1_item2: '服务响应及时度题2',
    c1_item3: '服务响应及时度题3',
    c2_item1: '平台制度信任度题1',
    c2_item2: '平台制度信任度题2',
    c2_item3: '平台制度信任度题3',
    outcome_y: '助餐网点综合效用分',
    ordinal_grade: '居民满意度四级评价',
    coord_x: '网格东向横坐标',
    coord_y: '网格北向纵坐标',
    kano_f1: 'Q20_方言语音播报正向题',
    kano_d1: 'Q21_方言语音播报反向题',
    duration_sec: '问卷作答耗时秒数',
    gender_group: '受访者性别',
    age_stratum: '受访者年龄分层',
    subsidy_score: '社区适老评估综合积分',
  };
  return table;
}

function mountPanelInVm(extraProps = {}) {
  const table = extraProps.table ?? buildTwentyMethodSurveyFixture();
  const profile = extraProps.profile ?? profileSurvey(table, ['-99', '-98']);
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
  const props = {
    table,
    profile,
    missingCodes: ['-99', '-98'],
    simulated: true,
    sourceName: '二十模全栈演练表.csv',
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
    '@/lib/grand-finals-insert': extraProps.__grandFinalsOverride ?? grandFinalsInsertMod,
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
      await new Promise(r => setTimeout(r, 15));
    },
    unmount() {
      while (cleanups.length > 0) {
        const fn = cleanups.pop();
        fn();
      }
    },
  };
}

function walkVm(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const c of node) walkVm(c, out);
    return out;
  }
  out.push(node);
  const children = node.props?.children;
  if (children !== undefined) walkVm(children, out);
  return out;
}

function vmText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(vmText).join('');
  if (typeof node === 'object') return vmText(node.props?.children);
  return '';
}

// ============================================================================
// Group A: Static AST, Pure Leaf Bundle Hygiene & De-Tech Purity (Tests 1–6)
// ============================================================================

test('1. rdd-and-entropy-balancing-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'rdd-and-entropy-balancing-weaver.ts must use pure LF');
  const sf = ts.createSourceFile(
    'rdd-and-entropy-balancing-weaver.ts',
    src,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) valueImports.push(node.moduleSpecifier.text);
    }
  });
  assert.deepEqual(valueImports.sort(), ['./empirical-exhibit-weaver.ts', './inference.ts']);
});

test('2. grand-finals-insert.ts value-imports only local pure analysis leaves including ./rdd-and-entropy-balancing-weaver.ts', () => {
  const src = fs.readFileSync(BRIDGE_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'grand-finals-insert.ts must use pure LF');
  const sf = ts.createSourceFile('grand-finals-insert.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) valueImports.push(node.moduleSpecifier.text);
    }
  });
  const bannedHeavyRe = /katex|omml|docx|pptxgenjs|chart-export|react|next/iu;
  for (const imp of valueImports) {
    assert.equal(imp.startsWith('./'), true, `Expected local pure leaf import, got: ${imp}`);
    assert.equal(bannedHeavyRe.test(imp), false, `Unexpected heavy import: ${imp}`);
  }
  assert.equal(valueImports.includes('./rdd-and-entropy-balancing-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 20 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 20);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 20).map(m => [m.id, m.node, m.snapshotMethod]),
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
      ['psychometric_validity', 'data.testing', 'psychometric-validity'],
      ['spatial_moran', 'compare.tests', 'spatial-moran'],
      ['oster_sensitivity_bounds', 'drivers.model', 'oster-bounds'],
      ['winsorize_subsample_robustness', 'drivers.model', 'winsorize-robustness'],
      ['raking_post_stratification', 'sample.profile', 'raking-weights'],
      ['doubly_robust_aipw', 'drivers.model', 'doubly-robust-aipw'],
      ['fdr_multiplicity_control', 'compare.tests', 'fdr-multiplicity'],
      ['mixed_methods_triangulation', 'data.testing', 'mixed-triangulation'],
      ['sharp_rdd_discontinuity', 'compare.tests', 'sharp-rdd'],
      ['entropy_balancing_att', 'drivers.model', 'entropy-balancing'],
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(meta.title, `${meta.id}:title`);
    assertCleanAcademicText(meta.use, `${meta.id}:use`);
  }
});

test('4. grandFinalsColumns separates all vs Likert-scaled columns accurately for sharp_rdd_discontinuity and entropy_balancing_att', () => {
  const cRdd = grandFinalsColumns({
    method: 'sharp_rdd_discontinuity',
    runningCol: 18,
    outcomeCol: 9,
  });
  assert.deepEqual(cRdd, { all: [18, 9], scaled: [9] });

  const cEbal = grandFinalsColumns({
    method: 'entropy_balancing_att',
    treatmentCol: 1,
    outcomeCol: 9,
    covariateCols: [3, 6, 3],
  });
  assert.deepEqual(cEbal, { all: [1, 9, 3, 6], scaled: [9] });
});

test('5. AST error & refusal literal audit across rdd-and-entropy-balancing-weaver.ts and grand-finals-insert.ts', () => {
  for (const filePath of [WEAVER_PATH, BRIDGE_PATH]) {
    const src = fs.readFileSync(filePath, 'utf8');
    const sf = ts.createSourceFile(path.basename(filePath), src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const messages = [];
    const extractChunks = expr => {
      if (ts.isStringLiteralLike(expr)) {
        messages.push(expr.text);
      } else if (ts.isTemplateExpression(expr)) {
        const joined = [expr.head.text, ...expr.templateSpans.map(s => s.literal.text)].join('0');
        messages.push(joined);
      }
    };
    const visit = node => {
      if (ts.isThrowStatement(node) && node.expression && ts.isNewExpression(node.expression)) {
        const arg0 = node.expression.arguments?.[0];
        if (arg0) extractChunks(arg0);
      }
      if (
        ts.isPropertyAssignment(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'refused'
      ) {
        extractChunks(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    assert.ok(messages.length >= 12, `Expected >= 12 error/refusal literals in ${path.basename(filePath)}`);
    for (const msg of messages) {
      assertCleanAcademicText(msg, `${path.basename(filePath)}:error`);
    }
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit across 20 methods', () => {
  const panelSrc = fs.readFileSync(PANEL_PATH, 'utf8');
  const cssSrc = fs.readFileSync(CSS_PATH, 'utf8');
  assert.equal(panelSrc.includes('\r'), false, 'GrandFinalsMethodsPanel.tsx must use pure LF');

  const definedClasses = new Set([...cssSrc.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map(m => m[1]));
  for (const match of panelSrc.matchAll(/styles\.([A-Za-z_][A-Za-z0-9_-]*)/gu)) {
    assert.equal(definedClasses.has(match[1]), true, `Missing CSS module class .${match[1]}`);
  }

  const sf = ts.createSourceFile('GrandFinalsMethodsPanel.tsx', panelSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = node => {
    if (ts.isJsxText(node)) {
      const t = node.getText(sf).trim();
      if (t) {
        assert.equal(FORBIDDEN_BRACKETS_RE.test(t), false, `JSX text has forbidden brackets: ${t}`);
        assert.equal(BANNED_JARGON_RE.test(t), false, `JSX text has banned jargon: ${t}`);
      }
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tag = node.tagName.getText(sf);
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        const hasAria = node.attributes.properties.some(
          p =>
            ts.isJsxAttribute(p) &&
            (p.name.getText(sf) === 'aria-label' || p.name.getText(sf) === 'aria-labelledby'),
        );
        assert.equal(hasAria, true, `<${tag}> at pos ${node.pos} missing aria-label`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
});

// ============================================================================
// Group B: Sharp RDD Mathematical Precision, IK Bandwidth & Continuity (Tests 7–20)
// ============================================================================

test('7. computeSharpRddLocalLinear recovers noiseless piecewise linear jump and heterogeneous slopes to 9 decimals', () => {
  const x = Array.from({ length: 140 }, (_, i) => -3.5 + (7.0 * i) / 139);
  const y = x.map(r => 2.0 + (r >= 0 ? 3.5 : 0) + (r < 0 ? 0.6 * r : 1.1 * r));
  const res = computeSharpRddLocalLinear({
    running: x,
    outcome: y,
    cutoff: 0,
    runningLabel: '适老评估得分',
    outcomeLabel: '服务获得感指数',
  });

  assert.equal(res.polynomialOrder, 1);
  assert.ok(Math.abs(res.tauRdd - 3.5) < 1e-9);
  assert.ok(Math.abs(res.interceptLeft - 2.0) < 1e-9);
  assert.ok(Math.abs(res.interceptRight - 5.5) < 1e-9);
  assert.ok(Math.abs(res.slopeLeft - 0.6) < 1e-9);
  assert.ok(Math.abs(res.slopeRight - 1.1) < 1e-9);
  assertCleanAcademicText(res.interpretation, 'rdd:interpretation');
});

test('8. treatmentAboveCutoff = false flips tauRdd sign while preserving left and right cutoff limits', () => {
  const x = Array.from({ length: 120 }, (_, i) => 40 + (40 * i) / 119);
  const y = x.map(v => {
    const r = v - 60;
    return 10.0 + (r < 0 ? 2.4 : 0) + (r < 0 ? 0.2 * r : 0.4 * r);
  });
  const res = computeSharpRddLocalLinear({
    running: x,
    outcome: y,
    cutoff: 60,
    treatmentAboveCutoff: false,
  });

  assert.ok(Math.abs(res.tauRdd - 2.4) < 1e-9);
  assert.ok(Math.abs(res.interceptLeft - 12.4) < 1e-9);
  assert.ok(Math.abs(res.interceptRight - 10.0) < 1e-9);
});

test('9. computeImbensKalyanaramanBandwidth satisfies exact triangular vs uniform kernel constant ratio', () => {
  const rng = makeRng(9001);
  const randn = makeNormal(rng);
  const r = Array.from({ length: 240 }, (_, i) => -4 + (8 * i) / 239);
  const y = r.map(v => 1 + (v >= 0 ? 1.5 : 0) + 0.5 * v + 0.28 * v * v + 0.35 * randn());

  const ikTri = computeImbensKalyanaramanBandwidth(r, y, 'triangular');
  const ikUni = computeImbensKalyanaramanBandwidth(r, y, 'uniform');
  assert.ok(ikTri.hIk > 0 && Number.isFinite(ikTri.hIk));
  assert.ok(ikUni.hIk > 0 && Number.isFinite(ikUni.hIk));
  const expectedRatio = RDD_IK_TRIANGULAR_CONSTANT / RDD_IK_UNIFORM_CONSTANT;
  assert.ok(Math.abs(ikTri.hIk / ikUni.hIk - expectedRatio) < 1e-9);
});

test('10. 0.5h..2.0h four-tier bandwidth grid has non-decreasing nEffective and passes robustness on genuine jump', () => {
  const rng = makeRng(9002);
  const randn = makeNormal(rng);
  const x = Array.from({ length: 220 }, (_, i) => 50 + (40 * i) / 219);
  const y = x.map(v => 5 + (v >= 70 ? 2.2 : 0) + 0.08 * (v - 70) + 0.35 * randn());

  const res = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 70 });
  assert.equal(res.bandwidthGrid.length, 4);
  assert.deepEqual(
    res.bandwidthGrid.map(g => g.multiplier),
    [...RDD_DEFAULT_BANDWIDTH_MULTIPLIERS],
  );
  for (let i = 1; i < res.bandwidthGrid.length; i += 1) {
    assert.ok(res.bandwidthGrid[i].nEffective >= res.bandwidthGrid[i - 1].nEffective);
  }
  assert.equal(res.consistentDirectionCount, 4);
  assert.equal(res.bandwidthRobustPassed, true);
  assert.equal(res.quasiExperimentValid, true);
});

test('11. smooth continuous polynomial without cutoff jump yields non-significant tauRdd without false positive', () => {
  const x = Array.from({ length: 200 }, (_, i) => -2 + (4 * i) / 199);
  const y = x.map((v, i) => 3.0 + 0.9 * v + 0.12 * v * v + 0.18 * Math.sin(i * 1.7));
  const res = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0 });
  assert.ok(Math.abs(res.tauRdd) < 0.25);
  assert.ok(res.pValue >= 0.05);
});

test('12. computeLocalDensityContinuityTest avoids boundary truncation bias on asymmetric cutoff domains', () => {
  // Uniform grid on [0, 100] with asymmetric cutoff at c = 78 (left span 78, right span 22)
  const x = Array.from({ length: 201 }, (_, i) => i * 0.5);
  const centered = x.map(v => v - 78);
  const dens = computeLocalDensityContinuityTest(centered, 60.0, RDD_DEFAULT_ALPHA);
  assert.ok(dens.windowRadius <= 22.000001);
  assert.equal(dens.manipulationPassed, true);
  assert.ok(dens.pDensity >= 0.5);
});

test('13. bunching manipulation right above cutoff triggers RDD_DENSITY_MANIPULATION_DETECTED and cautious prose', () => {
  const x = [
    ...Array.from({ length: 30 }, (_, i) => -5.0 + (4.2 * i) / 29), // sparse near cutoff on left (-0.8..0 has few)
    ...Array.from({ length: 55 }, (_, i) => 0.01 + (0.45 * i) / 54), // heavy bunching in [0.01, 0.46]
    ...Array.from({ length: 35 }, (_, i) => 0.5 + (4.5 * i) / 34),
  ];
  const y = x.map((r, idx) => 4.0 + (r >= 0 ? 1.8 : 0) + 0.2 * r + 0.1 * Math.sin(idx));
  const res = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0 });

  assert.equal(res.manipulationPassed, false);
  assert.equal(res.quasiExperimentValid, false);
  assert.equal(res.warningCodes.includes(RDD_DENSITY_MANIPULATION_WARNING), true);
  assert.ok(res.interpretation.includes('局部随机化前提未获满足'));
  assertCleanAcademicText(res.interpretation, 'rdd:manipulatedInterpretation');
});

test('14. sign reversal across narrow vs wide bandwidths triggers RDD_BANDWIDTH_FRAGILE', () => {
  const x = Array.from({ length: 160 }, (_, i) => -4 + (8 * i) / 159);
  // Near 0 jump is -0.9, then jumps high and slopes downward for r >= 0.45 so wide bandwidth intercept flips > 2.0
  const y = x.map(r => {
    if (r < 0) return 2.0 + 0.1 * r;
    if (r < 0.45) return 1.1 - 0.2 * r;
    return 8.5 - 3.2 * r;
  });
  const res = computeSharpRddLocalLinear({
    running: x,
    outcome: y,
    cutoff: 0,
    bandwidth: 1.4,
  });
  assert.equal(res.bandwidthRobustPassed, false);
  assert.equal(res.warningCodes.includes(RDD_BANDWIDTH_FRAGILE_WARNING), true);
});

test('15. sparse local window (nEffective < 30) emits RDD_SPARSE_EFFECTIVE_WINDOW notice cleanly', () => {
  const x = Array.from({ length: 40 }, (_, i) => -5 + (10 * i) / 39);
  const y = x.map((r, i) => 2 + (r >= 0 ? 1.5 : 0) + 0.3 * r + 0.1 * Math.cos(i));
  const res = computeSharpRddLocalLinear({
    running: x,
    outcome: y,
    cutoff: 0,
    bandwidth: 2.2,
  });
  assert.ok(res.baseline.nEffective < 30);
  assert.equal(res.warningCodes.includes(RDD_SPARSE_WINDOW_NOTICE), true);
  assertCleanAcademicText(res.warnings[0], 'rdd:sparseNotice');
});

test('16. HC1 and HC2 heteroskedasticity-robust standard errors are both positive and finite', () => {
  const rng = makeRng(9016);
  const randn = makeNormal(rng);
  const x = Array.from({ length: 150 }, (_, i) => -3 + (6 * i) / 149);
  const y = x.map(r => 3 + (r >= 0 ? 1.4 : 0) + 0.4 * r + (0.2 + 0.4 * Math.abs(r)) * randn());

  const hc1 = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0, seMode: 'hc1' });
  const hc2 = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0, seMode: 'hc2' });
  assert.ok(Math.abs(hc1.tauRdd - hc2.tauRdd) < 1e-12);
  assert.ok(hc1.seRobust > 0 && Number.isFinite(hc1.seRobust));
  assert.ok(hc2.seRobust > 0 && Number.isFinite(hc2.seRobust));
});

test('17. omitted cutoff automatically selects complete-case sample median', () => {
  const x = [null, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, undefined];
  const y = x.map(v => (typeof v === 'number' ? 1 + (v >= 105 ? 2 : 0) + 0.02 * v : null));
  const res = computeSharpRddLocalLinear({ running: x, outcome: y });
  assert.equal(res.cutoffAutoMedian, true);
  assert.equal(res.cutoff, 105);
  assert.equal(res.excludedMissingCount, 2);
});

test('18. binnedPoints and fittedCurveLeft/Right expose valid Plot #21 geometry', () => {
  const x = Array.from({ length: 160 }, (_, i) => -4 + (8 * i) / 159);
  const y = x.map((r, i) => 5 + (r >= 0 ? 2.1 : 0) + 0.5 * r + 0.15 * Math.sin(i));
  const res = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0, binCountPerSide: 8 });

  assert.equal(res.binnedPoints, res.binnedScatter);
  assert.ok(res.binnedPoints.some(b => b.side === 'left'));
  assert.ok(res.binnedPoints.some(b => b.side === 'right'));
  assert.equal(res.fittedCurveLeft.length, 15);
  assert.equal(res.fittedCurveRight.length, 15);

  const leftAtCutoff = res.fittedCurveLeft[res.fittedCurveLeft.length - 1];
  const rightAtCutoff = res.fittedCurveRight[0];
  assert.ok(Math.abs(rightAtCutoff.yHat - leftAtCutoff.yHat - res.tauRdd) < 1e-9);
});

test('19. buildSharpRddBooktabs formats extreme tiny p-values strictly as <0.0001 with zero p=0.000', () => {
  const x = Array.from({ length: 160 }, (_, i) => -3 + (6 * i) / 159);
  const y = x.map((r, i) => 2 + (r >= 0 ? 8.0 : 0) + 0.3 * r + 0.02 * Math.sin(i));
  const built = buildSharpRddBooktabs({ running: x, outcome: y, cutoff: 0 });
  assert.equal(built.rows.length, 5);
  assert.equal(built.rows[1][6], '<0.0001');
  assertCleanAcademicText(built.markdown, 'rdd:markdown');
  assertCleanAcademicText(built.caption, 'rdd:caption');
  assertCleanAcademicText(built.note, 'rdd:note');
});

test('20. computeSharpRddLocalLinear rejects malformed inputs with pure Chinese academic errors', () => {
  assert.throws(() => computeSharpRddLocalLinear({ running: [1, 2], outcome: [1] }), /样本总行数/);
  assert.throws(
    () =>
      computeSharpRddLocalLinear({
        running: Array.from({ length: 15 }, (_, i) => i),
        outcome: Array.from({ length: 15 }, (_, i) => i),
      }),
    /最低样本量/,
  );
  assert.throws(
    () =>
      computeSharpRddLocalLinear({
        running: Array.from({ length: 30 }, () => 5),
        outcome: Array.from({ length: 30 }, (_, i) => i),
      }),
    /常数/,
  );
  assert.throws(
    () =>
      computeSharpRddLocalLinear({
        running: Array.from({ length: 30 }, (_, i) => i),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        cutoff: 28,
      }),
    /至少包含 8 行/,
  );
  assert.throws(
    () =>
      computeSharpRddLocalLinear({
        running: Array.from({ length: 30 }, (_, i) => i),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        bandwidth: -1,
      }),
    /正有限实数/,
  );
});

// ============================================================================
// Group C: Entropy Balancing Exact Moment Calibration & ATT_EBAL (Tests 21–34)
// ============================================================================

test('21. computeEntropyBalancingAtt eliminates confounding bias and recovers noiseless ATT_EBAL to 9 decimals', () => {
  const n = 140;
  const t = Array.from({ length: n }, (_, i) => (i >= 85 ? 1 : 0));
  const x1 = Array.from({ length: n }, (_, i) => (i >= 85 ? 1.15 : 0.25) + Math.sin(i * 0.41) * 1.65);
  const x2 = Array.from({ length: n }, (_, i) => (i >= 85 ? (i % 2 === 0 ? 1 : 0) : i % 4 === 0 ? 1 : 0));
  const y = t.map((ti, i) => 2.0 + 2.25 * ti + 1.15 * x1[i] - 0.75 * x2[i]);

  const res = computeEntropyBalancingAtt({
    treatment: t,
    outcome: y,
    covariates: [x1, x2],
    treatmentLabel: '社区嵌入式助餐试点',
    outcomeLabel: '老年群体就餐幸福感',
    covariateLabels: ['日常出行便利度', '独居状态'],
  });

  assert.equal(res.converged, true);
  assert.ok(res.naiveDiff > 2.7, 'Naive difference should be strongly upward biased');
  assert.ok(res.maxAbsSmdBefore > 0.5);
  assert.ok(res.maxAbsSmdAfter < 1e-7);
  assert.equal(res.balancePassed001, true);
  assert.ok(Math.abs(res.attEbal - 2.25) < 1e-9);
  assertCleanAcademicText(res.interpretation, 'ebal:interpretation');
});

test('22. momentOrder = 2 calibrates both 1st-moment means and 2nd-moment variances while skipping binary covariates', () => {
  const rng = makeRng(2202);
  const randn = makeNormal(rng);
  const n = 220;
  const t = Array.from({ length: n }, (_, i) => (i >= 140 ? 1 : 0));
  const xCont = Array.from({ length: n }, (_, i) =>
    i >= 140 ? 1.0 + 0.75 * randn() : 0.4 + 1.15 * randn(),
  );
  const xBin = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0));
  const y = t.map((ti, i) => 3 + 1.5 * ti + 0.6 * xCont[i] + 0.2 * xCont[i] ** 2 + 0.4 * xBin[i] + 0.2 * randn());

  const res = computeEntropyBalancingAtt({
    treatment: t,
    outcome: y,
    covariates: [xCont, xBin],
    momentOrder: 2,
  });

  assert.equal(res.constraintCount, 3); // 2 first-moment + 1 continuous second-moment
  assert.equal(res.covariateBalance[0].secondMomentConstrained, true);
  assert.equal(res.covariateBalance[1].secondMomentConstrained, false);
  assert.ok(res.maxAbsSmdAfter < 1e-5);
  assert.ok(Math.abs(res.covariateBalance[0].varianceRatioEbal - 1.0) < 0.05);
});

test('23. projectBoundedSumWeights enforces exact target sum and upper cap via water-filling projection', () => {
  const mild = projectBoundedSumWeights([0.8, 1.2, 1.0, 1.0], 4, 3.0);
  assert.equal(mild.trimmed, false);
  assert.equal(mild.cappedCount, 0);

  const skewed = [18, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const proj = projectBoundedSumWeights(skewed, 10, 2.5);
  assert.equal(proj.trimmed, true);
  assert.ok(proj.cappedCount >= 1);
  const sum = proj.weights.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sum - 10) < 1e-10);
  for (const w of proj.weights) {
    assert.ok(w <= 2.5 + 1e-10 && w >= 0);
  }
});

test('24. tight maxWeightRatio cap triggers weightsTrimmed and doubly-balanced regression still removes linear bias', () => {
  const n = 130;
  const t = Array.from({ length: n }, (_, i) => (i >= 90 ? 1 : 0));
  const x1 = Array.from({ length: n }, (_, i) => (i >= 90 ? 2.2 : 0.0) + Math.sin(i * 0.5) * 1.1);
  const y = t.map((ti, i) => 1.0 + 1.75 * ti + 0.85 * x1[i]);

  const res = computeEntropyBalancingAtt({
    treatment: t,
    outcome: y,
    covariates: [x1],
    maxWeightRatio: 1.6,
    alpha: EBAL_DEFAULT_ALPHA,
  });

  assert.equal(res.weightsTrimmed, true);
  assert.ok(res.maxWeight <= 1.6 + 1e-9);
  assert.equal(res.warningCodes.includes(EBAL_RESIDUAL_IMBALANCE_WARNING), true);
  assert.ok(Math.abs(res.attEbal - 1.75) < 1e-6);
});

test('25. extreme weight concentration emits EBAL_EXTREME_WEIGHT_CONCENTRATION and UNREPORTED_KISH_NEFF_COLLAPSE', () => {
  const n = 120;
  const t = Array.from({ length: n }, (_, i) => (i >= 95 ? 1 : 0));
  // Only a few control units overlap high treated covariate values
  const x1 = Array.from({ length: n }, (_, i) => {
    if (i >= 95) return 3.0 + 0.2 * Math.sin(i);
    if (i < 4) return 3.2 + 0.1 * i;
    return -1.0 + 0.3 * Math.cos(i);
  });
  const y = t.map((ti, i) => 2 + 1.2 * ti + 0.5 * x1[i] + 0.1 * Math.sin(i));

  const res = computeEntropyBalancingAtt({
    treatment: t,
    outcome: y,
    covariates: [x1],
    maxWeightRatio: 25,
  });

  assert.ok(res.rawMaxWeight > EBAL_DEFAULT_MAX_WEIGHT_RATIO);
  assert.ok(res.deffWeight > EBAL_DEFF_COLLAPSE_THRESHOLD);
  assert.equal(res.warningCodes.includes(EBAL_EXTREME_WEIGHT_WARNING), true);
  assert.equal(res.warningCodes.includes(EBAL_SAMPLE_COLLAPSE_WARNING), true);
  assert.ok(res.interpretation.includes('如实披露'));
  assertCleanAcademicText(res.interpretation, 'ebal:collapseInterpretation');
});

test('26. covariateBalance exposes unweighted, Logit-IPW and EBAL SMDs for Plot #22 Love chart', () => {
  const table = buildTwentyMethodSurveyFixture();
  const b = runGrandFinalsMethod(
    {
      method: 'entropy_balancing_att',
      treatmentCol: 1,
      outcomeCol: 9,
      covariateCols: [3, 6, 18],
    },
    table,
  );
  assert.equal('refused' in b, false);
  const direct = computeEntropyBalancingAtt({
    treatment: table.rows.map(r => Number(r[1])),
    outcome: table.rows.map(r => Number(r[9])),
    covariates: [3, 6, 18].map(c => table.rows.map(r => Number(r[c]))),
  });
  assert.equal(direct.covariateBalance.length, 3);
  for (const row of direct.covariateBalance) {
    assert.ok(Number.isFinite(row.smdUnweighted));
    assert.ok(Number.isFinite(row.smdIpw));
    assert.ok(Math.abs(row.smdEbal) < 1e-5);
  }
  assert.ok(direct.maxAbsSmdAfter <= direct.maxAbsSmdBefore);
});

test('27. Kish effective sample size, Deff_w, retentionRatio and KL divergence satisfy exact mathematical identities', () => {
  const n = 100;
  const t = Array.from({ length: n }, (_, i) => (i >= 60 ? 1 : 0));
  const x = Array.from({ length: n }, (_, i) => (i >= 60 ? 0.8 : 0.1) + Math.cos(i * 0.29));
  const y = t.map((ti, i) => 1 + ti + 0.5 * x[i] + 0.1 * Math.sin(i));
  const res = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x] });

  const sumQ = res.controlProbWeights.reduce((s, q) => s + q, 0);
  const sumQ2 = res.controlProbWeights.reduce((s, q) => s + q * q, 0);
  assert.ok(Math.abs(sumQ - 1) < 1e-12);
  assert.ok(Math.abs(res.nEffControl - 1 / sumQ2) < 1e-10);
  assert.ok(Math.abs(res.deffWeight - res.nControl / res.nEffControl) < 1e-10);
  assert.ok(Math.abs(res.retentionRatioControl - 1 / res.deffWeight) < 1e-12);
  assert.ok(Math.abs(res.nEffTotal - (res.nTreated + res.nEffControl)) < 1e-10);
  assert.ok(res.weightSummary.klDivergence >= 0);
  assert.equal(res.weightSummary.meanWeight, 1.0);
});

test('28. row-wise missingness screening excludes incomplete records without imputation', () => {
  const n = 60;
  const t = Array.from({ length: n }, (_, i) => (i === 0 ? null : i >= 35 ? 1 : 0));
  const x = Array.from({ length: n }, (_, i) => (i === 1 ? Number.NaN : Math.sin(i * 0.4)));
  const y = Array.from({ length: n }, (_, i) => (i === 2 ? undefined : 2 + (i >= 35 ? 1.1 : 0)));
  const res = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x] });

  assert.equal(res.nTotal, 60);
  assert.equal(res.nValid, 57);
  assert.equal(res.excludedMissingCount, 3);
});

test('29. buildEntropyBalancingBooktabs matches computeEntropyBalancingAtt identically', () => {
  const n = 80;
  const t = Array.from({ length: n }, (_, i) => (i >= 45 ? 1 : 0));
  const x = Array.from({ length: n }, (_, i) => (i >= 45 ? 0.5 : -0.2) + Math.sin(i * 0.3));
  const y = t.map((ti, i) => 3 + 1.4 * ti + 0.6 * x[i] + 0.1 * Math.cos(i));
  const a = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x] });
  const b = buildEntropyBalancingBooktabs({ treatment: t, outcome: y, covariates: [x] });

  assert.equal(a.attEbal, b.attEbal);
  assert.equal(a.markdown, b.markdown);
  assertCleanAcademicText(b.markdown, 'ebal:markdown');
});

test('30. computeEntropyBalancingAtt rejects malformed inputs with pure Chinese errors', () => {
  assert.throws(
    () => computeEntropyBalancingAtt({ treatment: [0, 1], outcome: [1], covariates: [[1, 2]] }),
    /样本总行数/,
  );
  assert.throws(
    () => computeEntropyBalancingAtt({ treatment: [0, 1], outcome: [1, 2], covariates: [] }),
    /协变量维度/,
  );
  assert.throws(
    () =>
      computeEntropyBalancingAtt({
        treatment: Array.from({ length: 30 }, (_, i) => i % 3),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        covariates: [Array.from({ length: 30 }, (_, i) => i)],
      }),
    /二值 0\/1/,
  );
  assert.throws(
    () =>
      computeEntropyBalancingAtt({
        treatment: Array.from({ length: 30 }, (_, i) => (i >= 15 ? 1 : 0)),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        covariates: [Array.from({ length: 30 }, () => 7)],
      }),
    /常数/,
  );
});

test('31. covariate permutation invariance: reordering covariate columns preserves attEbal and seRobust identically', () => {
  const n = 110;
  const t = Array.from({ length: n }, (_, i) => (i >= 65 ? 1 : 0));
  const c1 = Array.from({ length: n }, (_, i) => (i >= 65 ? 0.7 : 0.1) + Math.sin(i * 0.27));
  const c2 = Array.from({ length: n }, (_, i) => (i >= 65 ? -0.3 : 0.2) + Math.cos(i * 0.51));
  const c3 = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0));
  const y = t.map((ti, i) => 4 + 1.6 * ti + 0.5 * c1[i] - 0.4 * c2[i] + 0.3 * c3[i] + 0.15 * Math.sin(i));

  const rA = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [c1, c2, c3] });
  const rB = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [c3, c1, c2] });
  assert.ok(Math.abs(rA.attEbal - rB.attEbal) < 1e-10);
  assert.ok(Math.abs(rA.seRobust - rB.seRobust) < 1e-10);
  assert.ok(Math.abs(rA.deffWeight - rB.deffWeight) < 1e-10);
});

test('32. computeQuickQuasiStripFromSurveyRows aliases support both (rows, headers) and (table) signatures', () => {
  assert.equal(computeQuickQuasiFromSurveyRows, computeQuickQuasiStripFromSurveyRows);
  assert.equal(computeQuickRddAndEbalFromSurveyRows, computeQuickQuasiStripFromSurveyRows);
  assert.equal(computeQuickEbalAndRddFromSurveyRows, computeQuickQuasiStripFromSurveyRows);

  const table = buildTwentyMethodSurveyFixture();
  const s1 = computeQuickQuasiStripFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
  });
  const s2 = computeQuickQuasiFromSurveyRows(table);
  assert.ok(s1 && s2);
  assert.equal(s1.summaryText, s2.summaryText);
  assert.ok(s1.rdd && s1.ebal);
  assertCleanAcademicText(s1.summaryText, 'quickStrip:summary');
  assertCleanAcademicText(s1.rddBooktabsMarkdown, 'quickStrip:rddMd');
  assertCleanAcademicText(s1.ebalBooktabsMarkdown, 'quickStrip:ebalMd');
});

test('33. computeQuickQuasiStripFromSurveyRows honors explicit column overrides and skips ID/duration headers', () => {
  const table = buildTwentyMethodSurveyFixture();
  const s = computeQuickQuasiStripFromSurveyRows(table, {
    runningCol: 18,
    treatmentCol: 1,
    outcomeCol: 9,
    covariateCols: [3, 6],
    cutoff: 60,
    momentOrder: 2,
  });
  assert.ok(s && s.rdd && s.ebal);
  assert.equal(s.rdd.cutoff, 60);
  assert.equal(s.ebal.momentOrder, 2);
  assert.equal(s.covariateCols.includes(15), false); // duration_sec excluded
});

test('34. computeQuickQuasiStripFromSurveyRows returns null gracefully on tiny or empty tables', () => {
  assert.equal(computeQuickQuasiStripFromSurveyRows([], []), null);
  assert.equal(
    computeQuickQuasiStripFromSurveyRows(
      Array.from({ length: 10 }, () => ['1', '2']),
      ['a', 'b'],
    ),
    null,
  );
});

// ============================================================================
// Group D: grand-finals-insert.ts Full 20-Method Bridge & OMML (Tests 35–42)
// ============================================================================

test('35. sharp_rdd_discontinuity routes to compare.tests and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'sharp_rdd_discontinuity',
      runningCol: 18,
      outcomeCol: 9,
      cutoff: 60,
    },
    table,
    { name: '二十模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'sharp_rdd_discontinuity');
  assert.equal(run.snapshotMethod, 'sharp-rdd');
  assert.equal(run.node, 'compare.tests');
  assert.equal(insert.node, 'compare.tests');
  assert.equal(run.writing.table.rows.length, 5);
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('36. entropy_balancing_att routes to drivers.model and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'entropy_balancing_att',
      treatmentCol: 1,
      outcomeCol: 9,
      covariateCols: [3, 6, 18],
    },
    table,
    { name: '二十模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'entropy_balancing_att');
  assert.equal(run.snapshotMethod, 'entropy-balancing');
  assert.equal(run.node, 'drivers.model');
  assert.equal(insert.node, 'drivers.model');
  assert.equal(run.writing.table.rows.length, 5); // 3 covariates + 2 summary rows
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('37. runGrandFinalsMethod returns pure Chinese refused messages on invalid RDD and EBAL specs', () => {
  const table = buildTwentyMethodSurveyFixture();
  const sameCol = runGrandFinalsMethod(
    { method: 'sharp_rdd_discontinuity', runningCol: 9, outcomeCol: 9 },
    table,
  );
  assert.equal('refused' in sameCol, true);
  assertCleanAcademicText(sameCol.refused, 'refused:sameRddCol');

  const emptyCov = runGrandFinalsMethod(
    { method: 'entropy_balancing_att', treatmentCol: 1, outcomeCol: 9, covariateCols: [] },
    table,
  );
  assert.equal('refused' in emptyCov, true);
  assertCleanAcademicText(emptyCov.refused, 'refused:emptyEbalCov');

  const nonBinaryTreat = runGrandFinalsMethod(
    { method: 'entropy_balancing_att', treatmentCol: 3, outcomeCol: 9, covariateCols: [6] },
    table,
  );
  assert.equal('refused' in nonBinaryTreat, true);
  assertCleanAcademicText(nonBinaryTreat.refused, 'refused:nonBinaryTreat');
});

test('38. simulated source flag appends honest simulation warning into ResultSnapshot for RDD and EBAL', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const bRdd = await computeAndBuildGrandFinalsBundle(
    { method: 'sharp_rdd_discontinuity', runningCol: 18, outcomeCol: 9 },
    table,
    { name: '模拟测试.csv', hash: VALID_HEX_HASH, simulated: true },
  );
  const snapRdd = parseResultSnapshot(bRdd.snapshot);
  assert.equal(snapRdd.classification, 'simulated');
  assert.ok(snapRdd.warnings.some(w => w.includes('教学模拟数据')));

  const bEbal = await computeAndBuildGrandFinalsBundle(
    { method: 'entropy_balancing_att', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    table,
    { name: '模拟测试.csv', hash: VALID_HEX_HASH, simulated: true },
  );
  const snapEbal = parseResultSnapshot(bEbal.snapshot);
  assert.equal(snapEbal.classification, 'simulated');
  assert.ok(snapEbal.warnings.some(w => w.includes('教学模拟数据')));
});

test('39. 100% of display formulas across ALL 20 Grand-Finals methods convert cleanly to Word OMML XML and pass verifyResearchQuality', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 13, dysfunctionalCol: 14 }] },
    { method: 'fsqca', outcomeCol: 9, conditionCols: [3, 4, 6] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 6, outcomeCol: 9, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    { method: 'post_stratify', stratumCol: 16, yearbookTargets: { 男: 48, 女: 52 } },
    { method: 'moderation', predictorCol: 3, moderatorCol: 6, outcomeCol: 9 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 9, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 9, policyPeriod: 3 },
    { method: 'ordinal_brant', outcomeCol: 10, predictorCols: [3, 6] },
    { method: 'latent_profile', indicatorCols: [3, 4, 6, 7], kRange: [2, 3] },
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应', itemCols: [3, 4, 5] },
        { name: '制度信任', itemCols: [6, 7, 8] },
      ],
    },
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12, permutations: 199 },
    { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 9, controlCols: [6, 7] },
    {
      method: 'winsorize_subsample_robustness',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [6],
      durationCol: 15,
    },
    {
      method: 'raking_post_stratification',
      margins: [
        { col: 16, targets: { 男: 48, 女: 52 } },
        { col: 17, targets: { 青年组: 35, 中年组: 40, 老年组: 25 } },
      ],
      outcomeCol: 9,
    },
    { method: 'doubly_robust_aipw', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    { method: 'fdr_multiplicity_control', variableCols: [3, 4, 6, 9] },
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [
        { qualitativeDirection: 'positive', predictorCol: 3 },
        { qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    },
    { method: 'sharp_rdd_discontinuity', runningCol: 18, outcomeCol: 9, cutoff: 60 },
    { method: 'entropy_balancing_att', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6, 18] },
  ];
  assert.equal(specs.length, 20);

  let docA = parseEditorContent(createEditorContent());
  let docB = parseEditorContent(createEditorContent());

  for (let i = 0; i < specs.length; i += 1) {
    const bundle = await computeAndBuildGrandFinalsBundle(specs[i], table, {
      name: '二十模大满贯实测.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of bundle.run.writing.formulas) {
      assert.equal(texProblem(tex), null, `${specs[i].method} formula problem: ${tex}`);
      const omml = texToOmml(tex);
      assert.ok(omml.includes('<m:r>') || omml.includes('<m:f>'));
    }
    if (i < 10) docA = applyReportInsert(docA, bundle.insert).content;
    else docB = applyReportInsert(docB, bundle.insert).content;
  }

  assert.equal((docA.quality?.results.length ?? 0) + (docB.quality?.results.length ?? 0), 20);
  await verifyResearchQuality(docA.quality);
  await verifyResearchQuality(docB.quality);
});

test('40. sharp_rdd_discontinuity uniform kernel and hc2 mode propagate cleanly through bundle builder', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const { run } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'sharp_rdd_discontinuity',
      runningCol: 18,
      outcomeCol: 9,
      cutoff: 60,
      kernel: 'uniform',
      seMode: 'hc2',
    },
    table,
    { name: '二十模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(run.writing.table.note.includes('矩形核'));
  assert.ok(run.writing.table.note.includes('HC2'));
});

test('41. entropy_balancing_att momentOrder = 2 and maxWeightRatio = 6 propagate cleanly through bundle builder', async () => {
  const table = buildTwentyMethodSurveyFixture();
  const { run } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'entropy_balancing_att',
      treatmentCol: 1,
      outcomeCol: 9,
      covariateCols: [3, 18],
      momentOrder: 2,
      maxWeightRatio: 6,
    },
    table,
    { name: '二十模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(run.writing.reading.includes('二阶方差'));
  assert.ok(run.writing.table.note.includes('6.0 倍均值'));
});

test('42. all generated RDD and EBAL prose, captions, notes and cells pass strict academic purity check', async () => {
  const table = buildTwentyMethodSurveyFixture();
  for (const spec of [
    { method: 'sharp_rdd_discontinuity', runningCol: 18, outcomeCol: 9, cutoff: 60 },
    { method: 'entropy_balancing_att', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
  ]) {
    const { run } = await computeAndBuildGrandFinalsBundle(spec, table, {
      name: '二十模总决赛实测.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    assertCleanAcademicText(run.writing.text, `${spec.method}:text`);
    assertCleanAcademicText(run.writing.where, `${spec.method}:where`);
    assertCleanAcademicText(run.writing.reading, `${spec.method}:reading`);
    assertCleanAcademicText(run.writing.table.caption, `${spec.method}:caption`);
    assertCleanAcademicText(run.writing.table.note, `${spec.method}:note`);
  }
});

// ============================================================================
// Group E: GrandFinalsMethodsPanel.tsx 20-Method Interactive VM Tests (Tests 43–52)
// ============================================================================

test('43. GrandFinalsMethodsPanel VM mount exposes all 20 method radios including Sharp RDD and EBAL', () => {
  const vmInst = mountPanelInVm();
  const radios = walkVm(vmInst.tree).filter(n => n.props?.role === 'radio');
  assert.ok(radios.length >= 20);
  const allLabels = radios.map(vmText).join(' | ');
  assert.ok(allLabels.includes('精确断点回归（Sharp RDD）'));
  assert.ok(allLabels.includes('熵平衡精确矩加权（EBAL）'));
  vmInst.unmount();
});

test('44. GrandFinalsMethodsPanel interactive sharp_rdd_discontinuity computes and writes into compare.tests', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  const rddRadio = walkVm(vmInst.tree).find(
    n => n.props?.role === 'radio' && vmText(n).includes('精确断点回归'),
  );
  rddRadio.props.onClick();

  const runningSel = walkVm(vmInst.tree).find(n => n.props?.['aria-label'] === '断点回归连续驱动变量列');
  const outcomeSel = walkVm(vmInst.tree).find(n => n.props?.['aria-label'] === '断点回归结果变量列');
  const cutoffInp = walkVm(vmInst.tree).find(n => n.props?.['aria-label'] === '准入或政策阈值');
  runningSel.props.onChange({ target: { value: '18' } });
  outcomeSel.props.onChange({ target: { value: '9' } });
  cutoffInp.props.onChange({ target: { value: '60' } });

  const computeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n).includes('计算特种方法'),
  );
  computeBtn.props.onClick();

  const previewText = vmText(vmInst.tree);
  assert.ok(previewText.includes('Imbens–Kalyanaraman'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'compare.tests');
  vmInst.unmount();
});

test('45. GrandFinalsMethodsPanel sharp_rdd_discontinuity supports blank median cutoff and uniform kernel toggle', () => {
  const vmInst = mountPanelInVm();
  const rddRadio = walkVm(vmInst.tree).find(
    n => n.props?.role === 'radio' && vmText(n).includes('精确断点回归'),
  );
  rddRadio.props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归连续驱动变量列')
    .props.onChange({ target: { value: '18' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '局部线性核函数')
    .props.onChange({ target: { value: 'uniform' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('矩形核'));
  vmInst.unmount();
});

test('46. GrandFinalsMethodsPanel interactive entropy_balancing_att selects 2 covariates, switches momentOrder = 2, and writes into drivers.model', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  const ebalRadio = walkVm(vmInst.tree).find(
    n => n.props?.role === 'radio' && vmText(n).includes('熵平衡精确矩加权'),
  );
  ebalRadio.props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡处理分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡结果变量列')
    .props.onChange({ target: { value: '9' } });

  const covChecks = walkVm(vmInst.tree).filter(
    n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('熵平衡协变量 '),
  );
  covChecks[0].props.onChange();
  covChecks[covChecks.length - 1].props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡矩匹配阶数')
    .props.onChange({ target: { value: '2' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('Hainmueller 熵平衡'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'drivers.model');
  vmInst.unmount();
});

test('47. GrandFinalsMethodsPanel refuses incomplete or malformed Sharp RDD inputs with pure Chinese alert', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('精确断点回归'))
    .props.onClick();

  const computeBtn = () =>
    walkVm(vmInst.tree).find(n => n.type === 'button' && vmText(n).includes('计算特种方法'));
  computeBtn().props.onClick();
  let alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assertCleanAcademicText(vmText(alertNode), 'alert:missingRddCols');

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归连续驱动变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归结果变量列')
    .props.onChange({ target: { value: '9' } });
  computeBtn().props.onClick();
  alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('不能相同'));

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归连续驱动变量列')
    .props.onChange({ target: { value: '18' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '准入或政策阈值')
    .props.onChange({ target: { value: 'not-a-number' } });
  computeBtn().props.onClick();
  alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('数值型准入阈值'));
  vmInst.unmount();
});

test('48. GrandFinalsMethodsPanel refuses missing covariates or identical treatment/outcome in entropy_balancing_att', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('熵平衡精确矩加权'))
    .props.onClick();

  const computeBtn = () =>
    walkVm(vmInst.tree).find(n => n.type === 'button' && vmText(n).includes('计算特种方法'));
  computeBtn().props.onClick();
  let alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assertCleanAcademicText(vmText(alertNode), 'alert:missingEbalCols');

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡处理分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡结果变量列')
    .props.onChange({ target: { value: '9' } });
  computeBtn().props.onClick();
  alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('至少勾选 1 个'));
  vmInst.unmount();
});

test('49. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on sharp_rdd_discontinuity', () => {
  const table = buildTwentyMethodSurveyFixture();
  const seenCalls = [];
  const vmInst = mountPanelInVm({
    table,
    prepare: (all, scaled) => {
      seenCalls.push({ all, scaled });
      return {
        table,
        problems: [],
        reverse: [{ column: 9, min: 1, max: 20, name: '助餐网点综合效用分' }],
        scope: ['已纳入正式达标受访样本池'],
      };
    },
  });

  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('精确断点回归'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归连续驱动变量列')
    .props.onChange({ target: { value: '18' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '断点回归结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0].scaled, [9]);
  vmInst.unmount();
});

test('50. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on entropy_balancing_att', () => {
  const table = buildTwentyMethodSurveyFixture();
  const seenCalls = [];
  const vmInst = mountPanelInVm({
    table,
    prepare: (all, scaled) => {
      seenCalls.push({ all, scaled });
      return {
        table,
        problems: [],
        reverse: [{ column: 9, min: 1, max: 20, name: '助餐网点综合效用分' }],
        scope: ['已纳入正式试点追踪样本'],
      };
    },
  });

  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('熵平衡精确矩加权'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡处理分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡结果变量列')
    .props.onChange({ target: { value: '9' } });
  const covCheck = walkVm(vmInst.tree).find(
    n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('熵平衡协变量 '),
  );
  covCheck.props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0].scaled, [9]);
  vmInst.unmount();
});

test('51. GrandFinalsMethodsPanel invalidates stale preview when EBAL maxWeightRatio changes and unlocks on recompute', () => {
  const vmInst = mountPanelInVm({ onReportInsert: () => {} });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('熵平衡精确矩加权'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡处理分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('熵平衡协变量 '))
    .props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'));

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '控制组权重峰值倍数上界')
    .props.onChange({ target: { value: '8' } });
  assert.equal(
    walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'),
    false,
  );
  vmInst.unmount();
});

test('52. unmounting GrandFinalsMethodsPanel while EBAL grandFinalsInsert is pending suppresses late callback', async () => {
  let resolveInsert;
  const lateCallbacks = [];
  const vmInst = mountPanelInVm({
    onReportInsert: ins => lateCallbacks.push(ins),
    __grandFinalsOverride: {
      ...grandFinalsInsertMod,
      grandFinalsInsert: () =>
        new Promise(res => {
          resolveInsert = res;
        }),
    },
  });

  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('熵平衡精确矩加权'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡处理分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '熵平衡结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('熵平衡协变量 '))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  const writePromise = walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  vmInst.unmount();
  resolveInsert({ id: 'late', node: 'drivers.model', source: 'test', items: [] });
  await writePromise;
  assert.equal(lateCallbacks.length, 0);
});

// ============================================================================
// Group F: Mathematical Invariants & Self-Audit Gate (Tests 53–58)
// ============================================================================

test('53. location-shift invariance of Sharp RDD: shifting X and cutoff c by +100 preserves tauRdd, SE and hIk identically', () => {
  const x = Array.from({ length: 120 }, (_, i) => -3 + (6 * i) / 119);
  const y = x.map((r, i) => 4 + (r >= 0 ? 1.9 : 0) + 0.35 * r + 0.2 * Math.sin(i * 0.9));
  const r1 = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0 });
  const r2 = computeSharpRddLocalLinear({
    running: x.map(v => v + 100),
    outcome: y,
    cutoff: 100,
  });

  assert.ok(Math.abs(r1.tauRdd - r2.tauRdd) < 1e-12);
  assert.ok(Math.abs(r1.seRobust - r2.seRobust) < 1e-12);
  assert.ok(Math.abs(r1.hIk - r2.hIk) < 1e-12);
  assert.ok(Math.abs(r1.zDensity - r2.zDensity) < 1e-12);
});

test('54. outcome scale equivariance of Sharp RDD: multiplying Y by 3 scales tauRdd and SE by 3 while preserving tStat and pValue', () => {
  const x = Array.from({ length: 120 }, (_, i) => -3 + (6 * i) / 119);
  const y = x.map((r, i) => 2 + (r >= 0 ? 1.5 : 0) + 0.4 * r + 0.25 * Math.cos(i * 0.7));
  const r1 = computeSharpRddLocalLinear({ running: x, outcome: y, cutoff: 0, bandwidth: 1.8 });
  const r3 = computeSharpRddLocalLinear({
    running: x,
    outcome: y.map(v => 3 * v),
    cutoff: 0,
    bandwidth: 1.8,
  });

  assert.ok(Math.abs(r3.tauRdd - 3 * r1.tauRdd) < 1e-11);
  assert.ok(Math.abs(r3.seRobust - 3 * r1.seRobust) < 1e-11);
  assert.ok(Math.abs(r3.tStat - r1.tStat) < 1e-11);
  assert.ok(Math.abs(r3.pValue - r1.pValue) < 1e-12);
});

test('55. affine invariance of Entropy Balancing covariates: X -> 10 + 2.5 X preserves weights, attEbal and Deff_w identically', () => {
  const n = 100;
  const t = Array.from({ length: n }, (_, i) => (i >= 60 ? 1 : 0));
  const x = Array.from({ length: n }, (_, i) => (i >= 60 ? 0.6 : -0.1) + Math.sin(i * 0.33));
  const y = t.map((ti, i) => 5 + 1.3 * ti + 0.7 * x[i] + 0.2 * Math.cos(i));

  const base = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x] });
  const affine = computeEntropyBalancingAtt({
    treatment: t,
    outcome: y,
    covariates: [x.map(v => 10 + 2.5 * v)],
  });

  assert.ok(Math.abs(base.attEbal - affine.attEbal) < 1e-10);
  assert.ok(Math.abs(base.seRobust - affine.seRobust) < 1e-10);
  assert.ok(Math.abs(base.deffWeight - affine.deffWeight) < 1e-10);
});

test('56. zero-treatment-effect null invariance: when Y is pure linear function of confounded X, attEbal is zero', () => {
  const n = 120;
  const t = Array.from({ length: n }, (_, i) => (i >= 70 ? 1 : 0));
  const x1 = Array.from({ length: n }, (_, i) => (i >= 70 ? 0.9 : -0.3) + Math.sin(i * 0.4) * 2.0);
  const x2 = Array.from({ length: n }, (_, i) => (i >= 70 ? 0.6 : 0.1) + Math.cos(i * 0.6) * 1.4);
  const y = x1.map((v, i) => 10 + 2.4 * v - 1.7 * x2[i]);

  const res = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x1, x2] });
  assert.ok(Math.abs(res.naiveDiff) > 1.5);
  assert.ok(Math.abs(res.attEbal) < 1e-8);
});

test('57. balanced baseline equivalence: identical treated and control means converge in 0 iterations with uniform weights and Deff_w = 1', () => {
  const baseVec = Array.from({ length: 40 }, (_, i) => Math.sin(i * 0.5));
  const t = [...Array.from({ length: 40 }, () => 0), ...Array.from({ length: 40 }, () => 1)];
  const x = [...baseVec, ...baseVec];
  const y = t.map((ti, i) => 2 + 1.5 * ti + 0.5 * x[i]);

  const res = computeEntropyBalancingAtt({ treatment: t, outcome: y, covariates: [x] });
  assert.equal(res.iterations, 0);
  assert.equal(res.converged, true);
  assert.ok(Math.abs(res.deffWeight - 1.0) < 1e-12);
  assert.ok(Math.abs(res.weightSummary.klDivergence) < 1e-12);
  assert.ok(Math.abs(res.attEbal - 1.5) < 1e-12);
});

test('58. CI-FE-53 self-check confirms >= 54 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-53 test file must use pure LF');
  const testBlocks = (selfSrc.match(/^\s*test\s*\(/gmu) || []).length;
  assert.ok(testBlocks >= 54, `Expected >= 54 runtime tests, found ${testBlocks}`);
  assert.equal(/\btest\.(?:only|skip|todo)\s*\(/u.test(selfSrc), false, 'Zero focus/skip traps allowed');
});
