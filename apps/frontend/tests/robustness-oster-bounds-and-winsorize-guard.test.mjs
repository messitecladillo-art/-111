/**
 * CI-FE-47: Oster (2019) 未观测混淆偏误边界与四规格缩尾/净样本/中位稳健性永久门禁
 * （Grand-Finals 14-Method Robustness & Sensitivity Permanent Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：robustness-and-sensitivity-weaver.ts 仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 仅引用纯分析轻量叶子模块，全纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零工程黑话；
 * 3. Oster (2019) 闭式解析精度：手算核对 β_0, R²_0, β̃, R̃², R_max = min(1, 1.3×R̃²), β*(1, R_max) 与 δ*，
 *    覆盖稳健达标、混淆击穿、反向选择增强、R_max 封顶、显式 rMaxOverride、零衰减封顶、尺度不变性与逐行完整案例删除；
 * 4. 四规格稳健性矩阵精度：覆盖全样本 OLS、1%–99% 线性分位缩尾（二值虚拟列免坍缩）、耗时裁剪/高杠杆裁剪净子样本、
 *    IRLS 中位数回归（LAD, τ=0.50，含离散量表残差同分位结稳健标准误），及 computeQuickRobustnessFromSurveyRows 速览桥接；
 * 5. 满配 14 类总决赛方法一键入稿与 GrandFinalsMethodsPanel.tsx 交互式选列计算、重复写入锁、反向计分及卸载竞态防护。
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
import { applyReportInsert } from '../lib/report-insert.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import {
  OSTER_DEFAULT_DELTA,
  OSTER_DEFAULT_RMAX_MULTIPLIER,
  OSTER_DELTA_BELOW_ONE_WARNING,
  OSTER_DELTA_CAP,
  OSTER_IDENTIFIED_SET_CROSSES_ZERO,
  OSTER_ROBUST_DELTA_THRESHOLD,
  OSTER_WEAK_CONTROL_R2_SHIFT_WARNING,
  WINSORIZE_DEFAULT_LOWER_QUANTILE,
  WINSORIZE_DEFAULT_UPPER_QUANTILE,
  WINSORIZE_DIRECTION_FLIP_WARNING,
  WINSORIZE_LARGE_SHIFT_WARNING,
  WINSORIZE_SIGNIFICANCE_LOSS_WARNING,
  buildOsterSensitivityBoundsBooktabs,
  buildWinsorizeSubsampleRobustnessBooktabs,
  computeOsterSensitivityBounds,
  computeQuickRobustnessFromSurveyRows,
  computeWinsorizeSubsampleRobustness,
  quantileLinear,
  winsorizeSeries,
} from '../lib/robustness-and-sensitivity-weaver.ts';
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'robustness-and-sensitivity-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'c'.repeat(64);
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BANNED_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|LangGraph|Traceback|TypeError|ValueError)\b|算子|沙盒|大模型|提示词|兜底|(?<!<)\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const CAUSAL_OVERREACH_RE = /必然导致|彻底消除|直接决定/u;

function assertCleanAcademicText(text, label = 'text') {
  assert.equal(typeof text, 'string', `${label} must be string`);
  assert.ok(text.length > 0, `${label} must be non-empty`);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(text), false, `${label} contains forbidden CJK brackets: ${text}`);
  assert.equal(text.includes('**'), false, `${label} contains raw markdown bold **: ${text}`);
  assert.equal(BANNED_JARGON_RE.test(text), false, `${label} contains banned jargon or p=0.000: ${text}`);
  assert.equal(CAUSAL_OVERREACH_RE.test(text), false, `${label} contains causal overreach: ${text}`);
}

function makeRng(seed = 202640) {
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

function buildFourteenMethodSurveyFixture() {
  const rng = makeRng(2026040);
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
  ];
  const lines = [header.join(',')];
  const districts = ['城东片区', '城西片区', '城南片区', '城北片区'];

  for (let i = 0; i < 160; i++) {
    const dist = districts[i % 4];
    const treat = i % 2 === 0 ? 1 : 0;
    const wave = (i % 4) + 1;
    const lat1 = (i % 3 === 0 ? -1.1 : i % 3 === 1 ? 0.1 : 1.2) + 0.3 * randn();
    const lat2 = 0.35 * lat1 + 0.85 * randn();
    const clampLikert = v => Math.max(1, Math.min(7, Math.round(4 + 1.25 * v)));
    const c11 = clampLikert(0.86 * lat1 + 0.35 * randn());
    const c12 = clampLikert(0.83 * lat1 + 0.38 * randn());
    const c13 = clampLikert(0.80 * lat1 + 0.42 * randn());
    const c21 = clampLikert(0.85 * lat2 + 0.36 * randn());
    const c22 = clampLikert(0.82 * lat2 + 0.39 * randn());
    const c23 = clampLikert(0.79 * lat2 + 0.43 * randn());

    const gx = i % 10;
    const gy = Math.floor(i / 10);
    const spatialEffect = gx < 5 && gy < 8 ? 1.8 : -1.4;
    const post = wave >= 3 ? 1 : 0;
    const y = (
      10 +
      0.85 * c11 +
      0.55 * c21 +
      1.35 * treat * post +
      0.35 * spatialEffect +
      0.45 * randn()
    ).toFixed(4);
    const ord = Math.max(1, Math.min(4, Math.round(1.4 + 0.32 * c11 + 0.22 * c21 + 0.3 * randn())));
    const kf = (i % 3) + 1;
    const kd = kf <= 2 ? 5 : 4;
    const dur = i === 0 ? 12 : i === 1 ? 1850 : Math.round(180 + 45 * Math.abs(randn()));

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
  };
  return table;
}

// Lightweight React VM harness for GrandFinalsMethodsPanel.tsx interactive verification
function mountPanelInVm(extraProps = {}) {
  const table = extraProps.table ?? buildFourteenMethodSurveyFixture();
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
    sourceName: '十四模全栈演练表.csv',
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
// Group A: Static AST, Bundle Hygiene & Pure Math Primitives (Tests 1–7)
// ============================================================================

test('1. robustness-and-sensitivity-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'robustness-and-sensitivity-weaver.ts must use pure LF');
  const sf = ts.createSourceFile(
    'robustness-and-sensitivity-weaver.ts',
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

test('2. grand-finals-insert.ts value-imports only lightweight pure analysis leaves (0 KB /agent sync impact)', () => {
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
  assert.equal(valueImports.includes('./robustness-and-sensitivity-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 14 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 14);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 14).map(m => [m.id, m.node, m.snapshotMethod]),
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
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('4. grandFinalsColumns separates all vs Likert-scaled columns accurately for oster_sensitivity_bounds and winsorize_subsample_robustness', () => {
  assert.deepEqual(
    grandFinalsColumns({
      method: 'oster_sensitivity_bounds',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [1, 2, 6],
    }),
    { all: [3, 9, 1, 2, 6], scaled: [3, 9] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'winsorize_subsample_robustness',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [1, 6],
      durationCol: 15,
    }),
    { all: [3, 9, 1, 6, 15], scaled: [3, 9] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'winsorize_subsample_robustness',
      predictorCol: 4,
      outcomeCol: 9,
    }),
    { all: [4, 9], scaled: [4, 9] },
  );
});

test('5. AST error & refusal literal audit across robustness-and-sensitivity-weaver.ts and grand-finals-insert.ts', () => {
  for (const fp of [WEAVER_PATH, BRIDGE_PATH]) {
    const src = fs.readFileSync(fp, 'utf8');
    const sf = ts.createSourceFile(path.basename(fp), src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let checked = 0;
    function visit(node) {
      if (ts.isThrowStatement(node) && node.expression && ts.isNewExpression(node.expression)) {
        const arg0 = node.expression.arguments?.[0];
        if (arg0 && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
          assertCleanAcademicText(arg0.text, `${path.basename(fp)}:throw`);
          checked++;
        }
      }
      if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(sf) === 'refused' &&
        (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))
      ) {
        assertCleanAcademicText(node.initializer.text, `${path.basename(fp)}:refused`);
        checked++;
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.ok(checked >= 10, `Expected >= 10 checked error/refused sites in ${path.basename(fp)}, got ${checked}`);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit', () => {
  const src = fs.readFileSync(PANEL_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'GrandFinalsMethodsPanel.tsx must use pure LF');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/u.test(src), false, 'Zero raw hex colors allowed');
  const cssSrc = fs.readFileSync(CSS_PATH, 'utf8');
  const cssClasses = new Set([...cssSrc.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/gu)].map(m => m[1]));

  const sf = ts.createSourceFile('GrandFinalsMethodsPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let buttons = 0;
  let controls = 0;
  function visit(node) {
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(sf) === 'styles') {
      assert.equal(cssClasses.has(node.name.text), true, `Missing CSS class styles.${node.name.text}`);
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop)) {
          attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
        }
      }
      assert.equal(attrs.has('style'), false, `<${tag}> must not use inline style`);
      if (tag === 'button') {
        buttons++;
        assert.equal(attrs.get('type'), '"button"', 'Every <button> must declare type="button"');
      }
      if (tag === 'input' || tag === 'select' || tag === 'textarea') {
        controls++;
        assert.equal(attrs.has('aria-label'), true, `<${tag}> must carry explicit aria-label`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(buttons >= 4);
  assert.ok(controls >= 25);
});

test('7. quantileLinear and winsorizeSeries match exact linear interpolation and preserve binary dummy columns', () => {
  assert.equal(WINSORIZE_DEFAULT_LOWER_QUANTILE, 0.01);
  assert.equal(WINSORIZE_DEFAULT_UPPER_QUANTILE, 0.99);
  const seq = [10, 20, 30, 40, 50];
  assert.equal(quantileLinear(seq, 0), 10);
  assert.equal(quantileLinear(seq, 0.25), 20);
  assert.equal(quantileLinear(seq, 0.5), 30);
  assert.equal(quantileLinear(seq, 0.75), 40);
  assert.equal(quantileLinear(seq, 1), 50);
  assert.ok(Math.abs(quantileLinear(seq, 0.1) - 14) < 1e-12);
  assert.equal(quantileLinear([42], 0.99), 42);

  assert.throws(() => quantileLinear([], 0.5), /分位数计算/);
  assert.throws(() => quantileLinear([1, 2], 1.2), /分位数水平/);

  const dummy = [0, 1, 0, 0, 1, 0, 0, 0, 0, 1];
  const winDummy = winsorizeSeries(dummy, 0.01, 0.99);
  assert.equal(winDummy.skippedBinary, true);
  assert.equal(winDummy.clippedLowCount, 0);
  assert.equal(winDummy.clippedHighCount, 0);
  assert.deepEqual(winDummy.values, dummy);

  const rawCont = Array.from({ length: 101 }, (_, i) => i);
  rawCont[0] = -500;
  rawCont[100] = 900;
  const winCont = winsorizeSeries(rawCont, 0.01, 0.99);
  assert.equal(winCont.skippedBinary, false);
  assert.equal(winCont.lowerBound, 1);
  assert.equal(winCont.upperBound, 99);
  assert.equal(winCont.clippedLowCount, 1);
  assert.equal(winCont.clippedHighCount, 1);
  assert.equal(winCont.values[0], 1);
  assert.equal(winCont.values[100], 99);
});

// ============================================================================
// Group B: Oster (2019) Sensitivity Bounds Precision & Edge Cases (Tests 8–22)
// ============================================================================

test('8. computeOsterSensitivityBounds matches hand-derived Oster (2019) closed-form β* and δ* to < 1e-10', () => {
  const rng = makeRng(1008);
  const randn = makeNormal(rng);
  const n = 180;
  const w1 = Array.from({ length: n }, () => randn());
  const w2 = Array.from({ length: n }, () => randn());
  const x = w1.map((v, i) => 0.35 * v + 0.25 * w2[i] + randn());
  const y = x.map((xv, i) => 2.0 + 1.25 * xv + 0.70 * w1[i] + 0.55 * w2[i] + 0.6 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w1, w2],
    predictorLabel: '数字支付便利度',
    outcomeLabel: '消费升级意愿',
    controlLabels: ['收入水平', '受教育年限'],
  });

  const b0 = res.uncontrolledModel.beta;
  const r0 = res.uncontrolledModel.rSquared;
  const bt = res.controlledModel.beta;
  const rt = res.controlledModel.rSquared;
  const expectedRMax = Math.min(1.0, OSTER_DEFAULT_RMAX_MULTIPLIER * rt);
  const expectedBetaStar = bt - OSTER_DEFAULT_DELTA * (b0 - bt) * ((expectedRMax - rt) / (rt - r0));
  const expectedDeltaStar = (bt * (rt - r0)) / ((b0 - bt) * (expectedRMax - rt));

  assert.ok(Math.abs(res.rMax - expectedRMax) < 1e-12);
  assert.ok(Math.abs(res.betaStar - expectedBetaStar) < 1e-10);
  assert.ok(Math.abs(res.deltaStar - expectedDeltaStar) < 1e-10);
  assert.ok(Math.abs(res.absDeltaStar - Math.abs(expectedDeltaStar)) < 1e-12);
  assert.equal(res.rMaxMultiplier, 1.3);
  assert.equal(res.deltaThreshold, OSTER_ROBUST_DELTA_THRESHOLD);
});

test('9. computeOsterSensitivityBounds passes robustness when |δ*| >= 1.00 and identified set excludes zero', () => {
  const rng = makeRng(1009);
  const randn = makeNormal(rng);
  const n = 200;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.20 * v + randn());
  const y = x.map((xv, i) => 1.5 + 1.40 * xv + 0.80 * w[i] + 0.5 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
    predictorLabel: '适老改造投入',
    outcomeLabel: '长者就餐频次',
    controlLabels: ['社区老年人口密度'],
  });

  assert.equal(res.passesDeltaThreshold, true);
  assert.equal(res.excludesZero, true);
  assert.equal(res.robustnessPassed, true);
  assert.ok(res.identifiedSet[0] > 0 && res.identifiedSet[1] > 0);
  assert.equal(res.warningCodes.length, 0);
  assertCleanAcademicText(res.caption, 'oster:caption');
  assertCleanAcademicText(res.note, 'oster:note');
  assertCleanAcademicText(res.nonCausalInterpretation, 'oster:interpretation');
});

test('10. computeOsterSensitivityBounds flags fragile specification when confounding drives |δ*| < 1.00 and crosses zero', () => {
  const rng = makeRng(1010);
  const randn = makeNormal(rng);
  const n = 220;
  const w = Array.from({ length: n }, () => randn());
  // X strongly correlates with W, true positive slope of X on Y is modest (0.28 > 0), so 0 < δ* < 1 and β*(1) < 0!
  const x = w.map(v => 1.40 * v + 0.50 * randn());
  const y = x.map((xv, i) => 0.28 * xv + 0.60 * w[i] + 1.00 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
  });

  assert.ok(res.controlledModel.beta > 0);
  assert.ok(res.betaStar < 0);
  assert.ok(res.absDeltaStar < 1.0, `Expected |delta*| < 1.0, got ${res.absDeltaStar}`);
  assert.equal(res.passesDeltaThreshold, false);
  assert.equal(res.excludesZero, false);
  assert.equal(res.robustnessPassed, false);
  assert.ok(res.warningCodes.includes(OSTER_DELTA_BELOW_ONE_WARNING));
  assert.ok(res.warningCodes.includes(OSTER_IDENTIFIED_SET_CROSSES_ZERO));
  assert.ok(res.warnings.length >= 2);
  for (const wMsg of res.warnings) assertCleanAcademicText(wMsg, 'oster:fragileWarning');
});

test('11. computeOsterSensitivityBounds handles negative suppressor selection (|β̃| > |β_0|) cleanly', () => {
  const rng = makeRng(1011);
  const randn = makeNormal(rng);
  const n = 200;
  const w = Array.from({ length: n }, () => randn());
  // Negative correlation between X and W while both positively relate to Y => adding W increases β̃ > β_0!
  const x = w.map(v => -0.55 * v + randn());
  const y = x.map((xv, i) => 1.10 * xv + 0.95 * w[i] + 0.55 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
  });

  assert.ok(res.controlledModel.beta > res.uncontrolledModel.beta);
  assert.ok(res.deltaStar < 0);
  assert.ok(res.absDeltaStar >= 1.0);
  assert.ok(res.betaStar > res.controlledModel.beta);
  assert.equal(res.excludesZero, true);
  assert.equal(res.robustnessPassed, true);
});

test('12. computeOsterSensitivityBounds clamps R_max = min(1.0, 1.3 * R̃²) at 1.00 when R̃² > 0.77', () => {
  const rng = makeRng(1012);
  const randn = makeNormal(rng);
  const n = 120;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.3 * v + randn());
  const y = x.map((xv, i) => 2.0 * xv + 1.5 * w[i] + 0.15 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
  });

  assert.ok(res.controlledModel.rSquared > 0.8);
  assert.equal(res.rMax, 1.0);
});

test('13. computeOsterSensitivityBounds honors valid rMaxOverride and rejects out-of-range overrides', () => {
  const rng = makeRng(1013);
  const randn = makeNormal(rng);
  const n = 120;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.3 * v + randn());
  const y = x.map((xv, i) => 0.9 * xv + 0.7 * w[i] + 1.1 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
    rMaxOverride: 0.85,
  });
  assert.equal(res.rMax, 0.85);

  assert.throws(
    () =>
      computeOsterSensitivityBounds({
        predictor: x,
        outcome: y,
        controls: [w],
        rMaxOverride: 0.01,
      }),
    /R_max/,
  );
  assert.throws(
    () =>
      computeOsterSensitivityBounds({
        predictor: x,
        outcome: y,
        controls: [w],
        rMaxOverride: 1.15,
      }),
    /R_max/,
  );
});

test('14. computeOsterSensitivityBounds caps unbounded δ* at OSTER_DELTA_CAP = 999 without Infinity or NaN', () => {
  const rng = makeRng(1014);
  const randn = makeNormal(rng);
  const n = 100;
  const w = Array.from({ length: n }, () => randn());
  const x = Array.from({ length: n }, () => randn());
  const y = x.map((xv, i) => 1.2 * xv + 0.8 * w[i] + 0.6 * randn());

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
    rMaxOverride: computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w] }).controlledModel
      .rSquared,
  });

  assert.equal(res.unboundedDelta, true);
  assert.equal(res.absDeltaStar, OSTER_DELTA_CAP);
  assert.equal(res.betaStar, res.controlledModel.beta);
  const serialized = JSON.stringify(res);
  assert.equal(serialized.includes('null'), false);
  assert.equal(serialized.includes('NaN'), false);
  assert.equal(serialized.includes('Infinity'), false);
});

test('15. computeOsterSensitivityBounds emits OSTER_WEAK_CONTROL_DELTA_R2 when controls add near-zero R²', () => {
  const rng = makeRng(1015);
  const randn = makeNormal(rng);
  const n = 160;
  const x = Array.from({ length: n }, (_, i) => (i - 80) / 25);
  // Construct W nearly orthogonal to Y residual so ΔR² < 1e-4
  const w = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : -1) + 1e-4 * randn());
  const y = x.map(xv => 1.5 * xv + (xv * xv - 3.4) * 0.2);

  const res = computeOsterSensitivityBounds({
    predictor: x,
    outcome: y,
    controls: [w],
  });

  assert.ok(res.rSquaredShiftObs < 1e-4);
  assert.ok(res.warningCodes.includes(OSTER_WEAK_CONTROL_R2_SHIFT_WARNING));
  assert.equal(Number.isFinite(res.betaStar), true);
  assert.equal(Number.isFinite(res.deltaStar), true);
});

test('16. computeOsterSensitivityBounds satisfies exact scale invariance of δ*, R² and Student t when X is scaled by 10,000', () => {
  const rng = makeRng(1016);
  const randn = makeNormal(rng);
  const n = 150;
  const w = Array.from({ length: n }, () => 5000 + 1200 * randn());
  const x = w.map(v => 0.002 * v + 10 * randn());
  const y = x.map((xv, i) => 3.0 + 0.45 * xv + 0.003 * w[i] + 4.0 * randn());

  const res1 = computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w] });
  const xScaled = x.map(v => v * 10000);
  const res2 = computeOsterSensitivityBounds({ predictor: xScaled, outcome: y, controls: [w] });

  assert.ok(Math.abs(res1.deltaStar - res2.deltaStar) < 1e-9);
  assert.ok(Math.abs(res1.rMax - res2.rMax) < 1e-12);
  assert.ok(Math.abs(res1.controlledModel.tStat - res2.controlledModel.tStat) < 1e-9);
  assert.ok(Math.abs(res1.betaStar - res2.betaStar * 10000) < 1e-9);
});

test('17. computeOsterSensitivityBounds enforces row-wise complete-case deletion with zero mean imputation', () => {
  const rng = makeRng(1017);
  const randn = makeNormal(rng);
  const nClean = 90;
  const wClean = Array.from({ length: nClean }, () => randn());
  const xClean = wClean.map(v => 0.4 * v + randn());
  const yClean = xClean.map((xv, i) => 1.1 * xv + 0.6 * wClean[i] + 0.5 * randn());

  const xDirty = [...xClean, null, 1.2, 0.5, NaN];
  const yDirty = [...yClean, 2.1, undefined, 0.8, 1.0];
  const wDirty = [...wClean, 0.4, 0.3, null, 0.2];

  const cleanRes = computeOsterSensitivityBounds({ predictor: xClean, outcome: yClean, controls: [wClean] });
  const dirtyRes = computeOsterSensitivityBounds({ predictor: xDirty, outcome: yDirty, controls: [wDirty] });

  assert.equal(dirtyRes.totalCount, 94);
  assert.equal(dirtyRes.n, 90);
  assert.equal(dirtyRes.excludedCount, 4);
  assert.ok(Math.abs(dirtyRes.betaStar - cleanRes.betaStar) < 1e-12);
  assert.ok(Math.abs(dirtyRes.deltaStar - cleanRes.deltaStar) < 1e-12);
});

test('18. computeOsterSensitivityBounds populates deltaCurve (8 points) and rMaxGrid (5 points) consistently', () => {
  const rng = makeRng(1018);
  const randn = makeNormal(rng);
  const n = 140;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.35 * v + randn());
  const y = x.map((xv, i) => 1.0 * xv + 0.7 * w[i] + 0.8 * randn());

  const res = computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w] });
  assert.equal(res.deltaCurve.length, 8);
  assert.equal(res.deltaCurve[0].delta, 0);
  assert.ok(Math.abs(res.deltaCurve[0].betaStar - res.controlledModel.beta) < 1e-5);
  const d1 = res.deltaCurve.find(p => p.delta === 1.0);
  assert.ok(d1 && Math.abs(d1.betaStar - res.betaStar) < 1e-5);

  assert.equal(res.rMaxGrid.length, 5);
  const g13 = res.rMaxGrid.find(g => g.multiplier === 1.3);
  assert.ok(g13 && Math.abs(g13.rMax - res.rMax) < 1e-5);
});

test('19. computeOsterSensitivityBounds formats extreme significance strictly as <0.0001 in cells and p < 0.0001 in prose', () => {
  const rng = makeRng(1019);
  const randn = makeNormal(rng);
  const n = 200;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.25 * v + randn());
  const y = x.map((xv, i) => 3.5 * xv + 1.2 * w[i] + 0.25 * randn());

  const res = computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w] });
  assert.equal(res.controlledModel.pFormatted, '<0.0001');
  assert.equal(res.markdown.includes('<0.0001'), true);
  assert.equal(res.nonCausalInterpretation.includes('p < 0.0001'), true);
  assertCleanAcademicText(res.markdown, 'oster:markdown');
});

test('20. computeOsterSensitivityBounds rejects missing controls, length mismatches, small n and invalid parameters', () => {
  assert.throws(
    () => computeOsterSensitivityBounds({ predictor: [1, 2, 3], outcome: [2, 4, 6], controls: [] }),
    /1 至 25 个已观测控制变量/,
  );
  assert.throws(
    () => computeOsterSensitivityBounds({ predictor: [1, 2, 3], outcome: [2, 4], controls: [[1, 2, 3]] }),
    /行数不一致/,
  );
  assert.throws(
    () =>
      computeOsterSensitivityBounds({
        predictor: Array.from({ length: 10 }, (_, i) => i),
        outcome: Array.from({ length: 10 }, (_, i) => 2 * i),
        controls: [Array.from({ length: 10 }, (_, i) => i % 3)],
      }),
    /低于未观测混淆边界检验所需的最低样本量/,
  );
  assert.throws(
    () =>
      computeOsterSensitivityBounds({
        predictor: Array.from({ length: 30 }, (_, i) => i),
        outcome: Array.from({ length: 30 }, (_, i) => 2 * i + (i % 3)),
        controls: [Array.from({ length: 30 }, (_, i) => i % 5)],
        rMaxMultiplier: 0.95,
      }),
    /倍乘系数/,
  );
});

test('21. computeOsterSensitivityBounds rejects zero-variance columns and exact multicollinearity cleanly', () => {
  const n = 40;
  const x = Array.from({ length: n }, (_, i) => i * 0.5);
  const y = Array.from({ length: n }, (_, i) => 1 + i * 0.8 + (i % 3) * 0.2);
  const w1 = Array.from({ length: n }, (_, i) => (i % 5) * 0.4);
  const wCollinear = x.map((xv, i) => 2 * xv - w1[i]);

  assert.throws(
    () => computeOsterSensitivityBounds({ predictor: new Array(n).fill(3), outcome: y, controls: [w1] }),
    /无取值变异/,
  );
  assert.throws(
    () => computeOsterSensitivityBounds({ predictor: x, outcome: new Array(n).fill(5), controls: [w1] }),
    /因变量.*无取值变异/,
  );
  assert.throws(
    () => computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w1, wCollinear] }),
    /多重共线性/,
  );
});

test('22. buildOsterSensitivityBoundsBooktabs is deterministically identical to computeOsterSensitivityBounds', () => {
  const rng = makeRng(1022);
  const randn = makeNormal(rng);
  const n = 80;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.3 * v + randn());
  const y = x.map((xv, i) => 0.9 * xv + 0.5 * w[i] + 0.5 * randn());

  const a = computeOsterSensitivityBounds({ predictor: x, outcome: y, controls: [w] });
  const b = buildOsterSensitivityBoundsBooktabs({ predictor: x, outcome: y, controls: [w] });
  assert.deepEqual(a, b);
  assert.ok(a.latexBooktabs.includes('\\toprule'));
  assert.ok(a.latexBooktabs.includes('\\bottomrule'));
});

// ============================================================================
// Group C: 4-Specification Winsorize / Subsample / Median Robustness (Tests 23–36)
// ============================================================================

test('23. computeWinsorizeSubsampleRobustness passes all 4 specifications on clean Gaussian DGP with duration column', () => {
  const rng = makeRng(2023);
  const randn = makeNormal(rng);
  const n = 200;
  const w = Array.from({ length: n }, () => randn());
  const x = w.map(v => 0.25 * v + randn());
  const y = x.map((xv, i) => 3.0 + 1.15 * xv + 0.45 * w[i] + 0.6 * randn());
  const dur = Array.from({ length: n }, () => 180 + 35 * randn());

  const res = computeWinsorizeSubsampleRobustness({
    predictor: x,
    outcome: y,
    controls: [w],
    duration: dur,
    predictorLabel: '社区助餐补贴力度',
    outcomeLabel: '月均复购次数',
    controlLabels: ['家庭可支配收入'],
    durationLabel: '问卷作答秒数',
  });

  assert.equal(res.specifications.length, 4);
  assert.equal(res.subsampleMode, 'duration_trimmed');
  assert.ok(res.subsampleRetainedCount >= 175 && res.subsampleRetainedCount <= 185);
  assert.equal(res.directionConsistentCount, 4);
  assert.equal(res.directionConsistencyRate, 1.0);
  assert.equal(res.allDirectionsConsistent, true);
  assert.equal(res.robustnessPassed, true);
  assert.ok(res.maxRelativeShiftPct < 15);
  for (const s of res.specifications) {
    assert.ok(Math.abs(s.beta - 1.15) < 0.2);
    assert.ok(s.ciLower < s.beta && s.beta < s.ciUpper);
  }
  assertCleanAcademicText(res.markdown, 'winsorize:markdown');
  assertCleanAcademicText(res.nonCausalInterpretation, 'winsorize:interpretation');
});

test('24. computeWinsorizeSubsampleRobustness falls back to extremity_trimmed cleanly when duration column is omitted', () => {
  const rng = makeRng(2024);
  const randn = makeNormal(rng);
  const n = 150;
  const x = Array.from({ length: n }, () => randn());
  const y = x.map(xv => 2.0 + 0.85 * xv + 0.5 * randn());

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  assert.equal(res.subsampleMode, 'extremity_trimmed');
  assert.equal(res.durationName, null);
  assert.ok(res.subsampleRetainedCount >= 132 && res.subsampleRetainedCount <= 138);
  assert.equal(res.allDirectionsConsistent, true);
  assert.equal(res.robustnessPassed, true);
});

test('25. Specs 2, 3, and 4 resist extreme outlier contamination that inflates Spec 1 OLS', () => {
  const rng = makeRng(2025);
  const randn = makeNormal(rng);
  const n = 200;
  const x = Array.from({ length: n }, () => randn());
  const y = x.map(xv => 1.0 + 0.80 * xv + 0.35 * randn());
  // Inject 1 massive outlier in Y at high X
  x[0] = 8.0;
  y[0] = 55.0;

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  const [s1, s2, s3, s4] = res.specifications;
  assert.ok(Math.abs(s1.beta - 0.80) > 0.45, `Expected contaminated OLS shift, got ${s1.beta}`);
  assert.ok(Math.abs(s2.beta - 0.80) < 0.25, `Winsorized beta=${s2.beta} should stay near 0.80`);
  assert.ok(Math.abs(s3.beta - 0.80) < 0.15, `Trimmed subsample beta=${s3.beta} should stay near 0.80`);
  assert.ok(Math.abs(s4.beta - 0.80) < 0.12, `Median LAD beta=${s4.beta} should stay near 0.80`);
});

test('26. computeWinsorizeSubsampleRobustness detects direction flip (WINSORIZE_DIRECTION_FLIP_WARNING)', () => {
  const rng = makeRng(2026);
  const randn = makeNormal(rng);
  const n = 160;
  const x = Array.from({ length: n }, () => randn());
  // Bulk of sample has negative slope -0.45, but one huge leverage point forces Spec 1 OLS positive!
  const y = x.map(xv => -0.45 * xv + 0.35 * randn());
  x[0] = 18.0;
  y[0] = 95.0;

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  assert.ok(res.specifications[0].beta > 0);
  assert.ok(res.specifications[3].beta < 0);
  assert.equal(res.allDirectionsConsistent, false);
  assert.ok(res.directionConsistencyRate < 1.0);
  assert.equal(res.robustnessPassed, false);
  assert.ok(res.warningCodes.includes(WINSORIZE_DIRECTION_FLIP_WARNING));
});

test('27. computeWinsorizeSubsampleRobustness detects > 50% relative shift without sign flip', () => {
  const rng = makeRng(2027);
  const randn = makeNormal(rng);
  const n = 180;
  const x = Array.from({ length: n }, () => randn());
  const y = x.map(xv => 0.40 * xv + 0.30 * randn());
  x[0] = 12.0;
  y[0] = 48.0;

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  assert.equal(res.allDirectionsConsistent, true);
  assert.ok(res.maxRelativeShiftPct > 50.0);
  assert.equal(res.robustnessPassed, false);
  assert.ok(res.warningCodes.includes(WINSORIZE_LARGE_SHIFT_WARNING));
});

test('28. computeWinsorizeSubsampleRobustness detects significance attenuation across alternative specs', () => {
  const rng = makeRng(2028);
  const randn = makeNormal(rng);
  const n = 150;
  const x = Array.from({ length: n }, () => randn());
  // Pure noise in bulk, single outlier creates spurious p < 0.05 in Spec 1 OLS only
  const y = Array.from({ length: n }, () => randn());
  x[0] = 9.5;
  y[0] = 9.5;

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  assert.equal(res.specifications[0].significantAt005, true);
  assert.ok(res.significanceConsistencyRate < 0.75);
  assert.ok(res.warningCodes.includes(WINSORIZE_SIGNIFICANCE_LOSS_WARNING));
});

test('29. computeWinsorizeSubsampleRobustness preserves rare binary 0/1 control dummy during 1%-99% Winsorization', () => {
  const rng = makeRng(2029);
  const randn = makeNormal(rng);
  const n = 120;
  // Rare binary dummy with only 1 occurrence would collapse if blindly clipped at 1%-99%, skippedBinary protects it!
  const rareDummy = Array.from({ length: n }, (_, i) => (i === 0 ? 1 : 0));
  const x = Array.from({ length: n }, () => randn());
  const y = x.map((xv, i) => 0.9 * xv + 0.5 * rareDummy[i] + 0.4 * randn());

  const res = computeWinsorizeSubsampleRobustness({
    predictor: x,
    outcome: y,
    controls: [rareDummy],
  });
  assert.equal(res.specifications.length, 4);
  assert.equal(Number.isFinite(res.specifications[1].beta), true);
});

test('30. Spec 4 IRLS Median Regression handles discrete 5-point Likert ties (MAD = 0 fallback) with finite positive SE', () => {
  const n = 120;
  const x = Array.from({ length: n }, (_, i) => (i % 5) + 1);
  // Over 60% of rows sit exactly on y = x so median absolute residual is 0, while remaining rows vary
  const y = x.map((xv, i) => (i % 5 === 0 ? Math.min(5, xv + 1) : i % 7 === 0 ? Math.max(1, xv - 1) : xv));

  const res = computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y });
  const lad = res.specifications[3];
  assert.ok(Number.isFinite(lad.beta) && Math.abs(lad.beta - 1.0) < 0.15);
  assert.ok(Number.isFinite(lad.se) && lad.se > 0);
  assert.ok(Number.isFinite(lad.tStat) && lad.tStat > 5);
  assert.equal(lad.pFormatted, '<0.0001');
  assert.equal(res.nonCausalInterpretation.includes('p < 0.0001'), true);
});

test('31. computeWinsorizeSubsampleRobustness enforces complete-case deletion without imputing missing values', () => {
  const rng = makeRng(2031);
  const randn = makeNormal(rng);
  const xClean = Array.from({ length: 80 }, () => randn());
  const yClean = xClean.map(xv => 0.75 * xv + 0.4 * randn());

  const xDirty = [...xClean, null, 0.5, undefined];
  const yDirty = [...yClean, 1.0, null, 0.2];

  const rClean = computeWinsorizeSubsampleRobustness({ predictor: xClean, outcome: yClean });
  const rDirty = computeWinsorizeSubsampleRobustness({ predictor: xDirty, outcome: yDirty });

  assert.equal(rDirty.totalCount, 83);
  assert.equal(rDirty.n, 80);
  assert.equal(rDirty.excludedCount, 3);
  assert.ok(Math.abs(rDirty.baselineBeta - rClean.baselineBeta) < 1e-12);
});

test('32. computeWinsorizeSubsampleRobustness validates quantile bounds, sample size, and row alignment', () => {
  const x = Array.from({ length: 40 }, (_, i) => i * 0.2);
  const y = Array.from({ length: 40 }, (_, i) => 1 + i * 0.3 + (i % 3) * 0.1);

  assert.throws(
    () => computeWinsorizeSubsampleRobustness({ predictor: x.slice(0, 10), outcome: y.slice(0, 10) }),
    /最低样本量/,
  );
  assert.throws(
    () => computeWinsorizeSubsampleRobustness({ predictor: x, outcome: y.slice(0, 39) }),
    /行数不一致/,
  );
  assert.throws(
    () =>
      computeWinsorizeSubsampleRobustness({
        predictor: x,
        outcome: y,
        winsorizeLowerQuantile: 0.30,
      }),
    /缩尾分位点/,
  );
  assert.throws(
    () =>
      computeWinsorizeSubsampleRobustness({
        predictor: x,
        outcome: y,
        duration: x.slice(0, 20),
      }),
    /作答耗时列/,
  );
});

test('33. buildWinsorizeSubsampleRobustnessBooktabs produces clean Markdown and LaTeX Booktabs exhibits', () => {
  const rng = makeRng(2033);
  const randn = makeNormal(rng);
  const x = Array.from({ length: 70 }, () => randn());
  const y = x.map(xv => 0.95 * xv + 0.5 * randn());

  const res = buildWinsorizeSubsampleRobustnessBooktabs({
    predictor: x,
    outcome: y,
    winsorizeLowerQuantile: 0.02,
    winsorizeUpperQuantile: 0.98,
  });
  assert.ok(res.rows[1][0].includes('2%–98%'));
  assert.ok(res.latexBooktabs.includes('\\toprule'));
  assert.ok(res.latexBooktabs.includes('\\midrule'));
  assert.ok(res.latexBooktabs.includes('\\bottomrule'));
  assertCleanAcademicText(res.markdown, 'winsorize:booktabsMarkdown');
});

test('34. computeQuickRobustnessFromSurveyRows auto-detects predictor, outcome, controls and duration on SurveyTable', () => {
  const table = buildFourteenMethodSurveyFixture();
  const quick = computeQuickRobustnessFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    missingCodes: ['-99', '-98'],
  });

  assert.ok(quick !== null);
  assert.equal(quick.durationCol, 15);
  assert.ok(quick.oster !== null);
  assert.equal(quick.winsorize.subsampleMode, 'duration_trimmed');
  assert.ok(quick.osterBadgeText.includes('Oster |δ*|'));
  assert.ok(quick.winsorizeBadgeText.includes('1%–99% 缩尾四规格方向一致率'));
  assertCleanAcademicText(quick.summaryText, 'quick:summaryText');
});

test('35. computeQuickRobustnessFromSurveyRows supports explicit column overrides and 2-column no-controls mode', () => {
  const rng = makeRng(2035);
  const randn = makeNormal(rng);
  const rows = Array.from({ length: 50 }, () => {
    const x = randn();
    const y = 1.2 * x + 0.4 * randn();
    return [x.toFixed(3), y.toFixed(3)];
  });
  const quick2 = computeQuickRobustnessFromSurveyRows(rows, ['x_var', 'y_var']);
  assert.ok(quick2 !== null);
  assert.equal(quick2.oster, null);
  assert.equal(quick2.winsorize.allDirectionsConsistent, true);
  assert.ok(quick2.osterBadgeText.includes('待补充控制列'));

  const table = buildFourteenMethodSurveyFixture();
  const quickExplicit = computeQuickRobustnessFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    predictorCol: 3,
    outcomeCol: 9,
    controlCols: [6, 1],
    durationCol: null,
  });
  assert.ok(quickExplicit !== null);
  assert.equal(quickExplicit.predictorCol, 3);
  assert.equal(quickExplicit.outcomeCol, 9);
  assert.deepEqual(quickExplicit.controlCols, [6, 1]);
  assert.equal(quickExplicit.winsorize.subsampleMode, 'extremity_trimmed');
});

test('36. computeQuickRobustnessFromSurveyRows returns null gracefully on tiny or non-numeric tables', () => {
  assert.equal(computeQuickRobustnessFromSurveyRows([], ['a', 'b']), null);
  assert.equal(
    computeQuickRobustnessFromSurveyRows(
      Array.from({ length: 10 }, () => ['1', '2']),
      ['a', 'b'],
    ),
    null,
  );
  assert.equal(
    computeQuickRobustnessFromSurveyRows(
      Array.from({ length: 30 }, () => ['甲', '乙']),
      ['a', 'b'],
    ),
    null,
  );
});

// ============================================================================
// Group D: grand-finals-insert.ts 14-Method End-to-End Bridge (Tests 37–43)
// ============================================================================

test('37. oster_sensitivity_bounds computes SHA-256 snapshot, routes to drivers.model, and passes verifyResearchQuality', async () => {
  const table = buildFourteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'oster_sensitivity_bounds',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [6, 1, 2],
    },
    table,
    { name: '总决赛十四模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'oster_sensitivity_bounds');
  assert.equal(run.snapshotMethod, 'oster-bounds');
  assert.equal(run.node, 'drivers.model');
  assert.equal(insert.node, 'drivers.model');
  assert.equal(run.n, 160);
  const parsed = parseResultSnapshot(snapshot);
  assert.match(parsed.resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('38. winsorize_subsample_robustness with controls + durationCol routes to drivers.model and verifies SHA-256', async () => {
  const table = buildFourteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'winsorize_subsample_robustness',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [6, 1],
      durationCol: 15,
    },
    table,
    { name: '总决赛十四模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'winsorize_subsample_robustness');
  assert.equal(run.snapshotMethod, 'winsorize-robustness');
  assert.equal(run.node, 'drivers.model');
  assert.equal(insert.node, 'drivers.model');
  assert.equal(run.writing.table.rows.length, 4);
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('39. winsorize_subsample_robustness succeeds cleanly without optional controlCols or durationCol', () => {
  const table = buildFourteenMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    {
      method: 'winsorize_subsample_robustness',
      predictorCol: 3,
      outcomeCol: 9,
    },
    table,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.n, 160);
  assert.equal(run.writing.table.rows.length, 4);
});

test('40. runGrandFinalsMethod returns pure Chinese refused messages on invalid Oster and Winsorize specs', async () => {
  const table = buildFourteenMethodSurveyFixture();

  const rNoCtrl = runGrandFinalsMethod(
    { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 9, controlCols: [] },
    table,
  );
  assert.equal('refused' in rNoCtrl, true);
  assertCleanAcademicText(rNoCtrl.refused, 'refused:noCtrl');

  const rDup = runGrandFinalsMethod(
    { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 3, controlCols: [6] },
    table,
  );
  assert.equal('refused' in rDup, true);
  assertCleanAcademicText(rDup.refused, 'refused:dup');

  const rOutOfRange = runGrandFinalsMethod(
    { method: 'winsorize_subsample_robustness', predictorCol: 3, outcomeCol: 99 },
    table,
  );
  assert.equal('refused' in rOutOfRange, true);
  assertCleanAcademicText(rOutOfRange.refused, 'refused:range');

  await assert.rejects(
    () =>
      computeAndBuildGrandFinalsBundle(
        { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 9, controlCols: [] },
        table,
        { name: 'test.csv', hash: VALID_HEX_HASH, simulated: false },
      ),
    /控制变量/,
  );
});

test('41. simulated source flag appends simulation honesty warning into ResultSnapshot for both new robustness methods', async () => {
  const table = buildFourteenMethodSurveyFixture();
  for (const spec of [
    { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 9, controlCols: [6] },
    { method: 'winsorize_subsample_robustness', predictorCol: 3, outcomeCol: 9, durationCol: 15 },
  ]) {
    const { snapshot } = await computeAndBuildGrandFinalsBundle(spec, table, {
      name: '模拟数据.csv',
      hash: '',
      simulated: true,
    });
    const parsed = parseResultSnapshot(snapshot);
    assert.equal(parsed.classification, 'simulated');
    assert.ok(parsed.warnings.some(w => w.includes('教学模拟数据')));
  }
});

test('42. all 14 Grand-Finals methods execute sequentially on unified SurveyTable and merge into ReportContent cleanly', async () => {
  const tbl = buildFourteenMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 13, dysfunctionalCol: 14 }] },
    { method: 'fsqca', outcomeCol: 9, conditionCols: [3, 4, 6] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 6, outcomeCol: 9, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 城东片区: 25, 城西片区: 25, 城南片区: 25, 城北片区: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 6, outcomeCol: 9 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 9, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 9, policyPeriod: 3 },
    { method: 'ordinal_brant', outcomeCol: 10, predictorCols: [3, 6] },
    { method: 'latent_profile', indicatorCols: [3, 4, 6], kRange: [2, 3] },
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应感知', itemCols: [3, 4, 5] },
        { name: '平台制度信任', itemCols: [6, 7, 8] },
      ],
    },
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12, unitLabelCol: 0, permutations: 199 },
    { method: 'oster_sensitivity_bounds', predictorCol: 3, outcomeCol: 9, controlCols: [6, 1, 2] },
    {
      method: 'winsorize_subsample_robustness',
      predictorCol: 3,
      outcomeCol: 9,
      controlCols: [6, 1],
      durationCol: 15,
    },
  ];

  assert.equal(specs.length, 14);
  let doc = parseEditorContent(createEditorContent());

  for (const spec of specs) {
    const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '十四模全满贯实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of run.writing.formulas) {
      assert.equal(texProblem(tex, true), null, `Formula failed OOXML precheck: ${tex}`);
      assert.match(texToOmml(tex, true), /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
    assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
    doc = applyReportInsert(doc, insert).content;
  }

  assert.equal(doc.quality?.results.length, 14);
  await verifyResearchQuality(doc.quality);
  const allBodies = doc.report.map(s => s.body).join('\n');
  assert.equal(allBodies.includes('@'), false);
});

// ============================================================================
// Group E: GrandFinalsMethodsPanel.tsx 14-Method VM Interactive Guards (Tests 43–50)
// ============================================================================

test('43. GrandFinalsMethodsPanel VM mount exposes >= 14 method radios including Oster bounds and Winsorize robustness', () => {
  const screen = mountPanelInVm();
  const radios = walkVm(screen.tree).filter(n => n.type === 'button' && n.props?.role === 'radio');
  assert.ok(radios.length >= 14);
  const titles = radios.map(r => vmText(r));
  assert.ok(titles.some(t => t.includes('Oster 未观测混淆偏误边界')));
  assert.ok(titles.some(t => t.includes('四规格缩尾与净样本稳健性矩阵')));
  screen.unmount();
});

test('44. GrandFinalsMethodsPanel interactive oster_sensitivity_bounds flow computes δ* and writes into drivers.model with duplicate-write lock', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Oster 未观测混淆偏误边界'))
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('Oster 核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('Oster 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('Oster 控制变量 平台制度信任度题1').props.onChange();
  findCtrl('Oster 控制变量 智慧服务试点组').props.onChange();
  findCtrl('最大可解释方差倍乘系数').props.onChange({ target: { value: '1.35' } });
  findCtrl('击穿选择比安全线阈值').props.onChange({ target: { value: '1.0' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('零效应击穿选择比阈值'));
  const formulas = walkVm(screen.tree).filter(n => n.type === 'Formula');
  assert.equal(formulas.length, 2);

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '写进报告');
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');

  const lockedBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '已写进报告');
  assert.ok(lockedBtn && lockedBtn.props.disabled === true);
  await lockedBtn.props.onClick();
  assert.equal(inserts.length, 1);
  screen.unmount();
});

test('45. GrandFinalsMethodsPanel interactive winsorize_subsample_robustness flow computes 4 specs and writes into drivers.model', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('四规格缩尾与净样本稳健性矩阵'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('稳健性核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('稳健性结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('作答耗时质量列（可选）').props.onChange({ target: { value: '15' } });
  findCtrl('稳健性控制变量 平台制度信任度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('(1) 全样本基准规格'));
  assert.ok(previewText.includes('(2) 1%–99% 双侧缩尾规格'));
  assert.ok(previewText.includes('(4) 分位数中位稳健规格'));

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '写进报告');
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');
  screen.unmount();
});

test('46. GrandFinalsMethodsPanel refuses incomplete or duplicate selections on Oster and Winsorize methods with pure Chinese alerts', () => {
  const screen = mountPanelInVm();

  // Oster with missing controls
  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Oster 未观测混淆偏误边界'))
    .props.onClick();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  let alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode);
  assertCleanAcademicText(vmText(alertNode), 'alert:osterEmpty');

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('Oster 核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('Oster 结果变量列').props.onChange({ target: { value: '9' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('至少勾选 1 个已观测控制变量列'));

  // Winsorize with identical predictor and outcome
  walkVm(screen.tree)
    .find(
      n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('四规格缩尾与净样本稳健性矩阵'),
    )
    .props.onClick();
  findCtrl('稳健性核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('稳健性结果变量列').props.onChange({ target: { value: '3' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('不能相同'));
  assertCleanAcademicText(vmText(alertNode), 'alert:winSame');

  screen.unmount();
});

test('47. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on oster_sensitivity_bounds', () => {
  const tbl = buildFourteenMethodSurveyFixture();
  const screen = mountPanelInVm({
    table: tbl,
    prepare: (_all, scaled) => ({
      table: tbl,
      problems: [],
      reverse: scaled.includes(3)
        ? [{ column: 3, min: 1, max: 7, name: '服务响应及时度题1' }]
        : [],
    }),
  });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Oster 未观测混淆偏误边界'))
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('Oster 核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('Oster 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('Oster 控制变量 平台制度信任度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  assert.ok(vmText(screen.tree).includes('已按问卷反向计分'));
  screen.unmount();
});

test('48. GrandFinalsMethodsPanel invalidates stale preview when Oster control selection changes and unlocks write on recompute', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Oster 未观测混淆偏误边界'))
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('Oster 核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('Oster 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('Oster 控制变量 平台制度信任度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);

  // Toggle an extra control -> preview invalidates until recompute
  findCtrl('Oster 控制变量 追踪调查轮次').props.onChange();
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '已写进报告'),
    false,
  );

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  const freshWrite = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '写进报告');
  assert.ok(freshWrite && freshWrite.props.disabled === false);
  await freshWrite.props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 2);
  screen.unmount();
});

test('49. unmounting GrandFinalsMethodsPanel while grandFinalsInsert is pending suppresses late onReportInsert callback', async () => {
  let resolveInsert = null;
  const inserts = [];
  const screen = mountPanelInVm({
    onReportInsert: ins => inserts.push(ins),
    __grandFinalsOverride: {
      ...grandFinalsInsertMod,
      grandFinalsInsert: (...args) =>
        new Promise(resolve => {
          resolveInsert = () => resolve(grandFinalsInsertMod.grandFinalsInsert(...args));
        }),
    },
  });

  walkVm(screen.tree)
    .find(
      n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('四规格缩尾与净样本稳健性矩阵'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('稳健性核心解释变量列').props.onChange({ target: { value: '3' } });
  findCtrl('稳健性结果变量列').props.onChange({ target: { value: '9' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const writePromise = walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  screen.unmount();
  resolveInsert();
  await writePromise;
  await screen.settle();
  assert.equal(inserts.length, 0);
});

test('50. CI-FE-47 self-check confirms >= 45 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-47 must use pure LF');
  const sf = ts.createSourceFile(path.basename(__filename), selfSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  let testCalls = 0;
  let traps = 0;
  function visit(node) {
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === 'test') {
        testCalls++;
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ['only', 'skip', 'todo'].includes(node.expression.name.text)
      ) {
        traps++;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(testCalls >= 45, `Expected >= 45 test(...) blocks in CI-FE-47, got ${testCalls}`);
  assert.equal(traps, 0, 'Zero .only / .skip / .todo traps allowed');
});
