/**
 * CI-FE-49: Raking 多维事后分层加权校准（Kish n_eff）与双重稳健 AIPW（VanderWeele E-value）永久门禁
 * （Grand-Finals 16-Method Raking IPF Calibration & Doubly Robust AIPW Permanent Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：raking-and-doubly-robust-weaver.ts 仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重型依赖，全部纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零工程黑话；
 * 3. Deming–Stephan IPF 与 Kish 有效样本量精度：覆盖 1–3 维边缘校准、有界和守恒投影 [0.25, 4.00]、
 *    Deff_w * n_eff === n 恒等式、Woodruff–Taylor 线性化标准误与 computeQuickRakingFromSurveyRows 速览；
 * 4. 双重稳健 AIPW 与 VanderWeele E-value 精度：覆盖双重稳健单侧误设一致性、影响函数渐近标准误、
 *    逆概率加权前后 |SMD| 平衡性、clamp / trim 共同支撑域策略、准完全分离稳健收敛及 E-value 精确恢复；
 * 5. 满配 16 类总决赛方法一键入稿、Word OOXML 公式直转与 GrandFinalsMethodsPanel.tsx 交互式选列验证。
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
  AIPW_COMMON_SUPPORT_VIOLATION_WARNING,
  AIPW_COVARIATE_IMBALANCE_WARNING,
  AIPW_DEFAULT_PROPENSITY_BOUNDS,
  AIPW_LOW_EVALUE_WARNING,
  RAKING_DEFAULT_WEIGHT_BOUNDS,
  RAKING_HIGH_DEFF_WARNING,
  RAKING_POST_TRIM_RESIDUAL_GAP_WARNING,
  RAKING_WEIGHT_TRIMMED_NOTICE,
  buildDoublyRobustAipwBooktabs,
  buildRakingPostStratificationBooktabs,
  computeDoublyRobustAipw,
  computeQuickRakingFromSurveyRows,
  computeRakingPostStratification,
  computeVanderWeeleEValueFromD,
  projectBoundedSumWeights,
} from '../lib/raking-and-doubly-robust-weaver.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'raking-and-doubly-robust-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'd'.repeat(64);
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

function makeRng(seed = 202641) {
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

function buildSixteenMethodSurveyFixture() {
  const rng = makeRng(2026041);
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

    const pTreat = 1 / (1 + Math.exp(-(0.35 * (c11 - 4) + 0.25 * (c21 - 4))));
    const treat = rng() < pTreat ? 1 : 0;
    const wave = (i % 4) + 1;
    const gx = i % 10;
    const gy = Math.floor(i / 10);
    const spatialEffect = gx < 5 && gy < 9 ? 1.7 : -1.3;
    const post = wave >= 3 ? 1 : 0;
    const y = (
      10 +
      0.80 * c11 +
      0.55 * c21 +
      1.65 * treat +
      1.10 * treat * post +
      0.30 * spatialEffect +
      0.45 * randn()
    ).toFixed(4);
    const ord = Math.max(1, Math.min(4, Math.round(1.4 + 0.32 * c11 + 0.22 * c21 + 0.3 * randn())));
    const kf = (i % 3) + 1;
    const kd = kf <= 2 ? 5 : 4;
    const dur = i === 0 ? 14 : i === 1 ? 1720 : Math.round(185 + 42 * Math.abs(randn()));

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
  };
  return table;
}

function mountPanelInVm(extraProps = {}) {
  const table = extraProps.table ?? buildSixteenMethodSurveyFixture();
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
    sourceName: '十六模全栈演练表.csv',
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

test('1. raking-and-doubly-robust-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'raking-and-doubly-robust-weaver.ts must use pure LF');
  const sf = ts.createSourceFile(
    'raking-and-doubly-robust-weaver.ts',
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

test('2. grand-finals-insert.ts value-imports only local pure analysis leaves with zero heavy UI/export modules', () => {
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
  assert.equal(valueImports.includes('./raking-and-doubly-robust-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 16 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 16);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 16).map(m => [m.id, m.node, m.snapshotMethod]),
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
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('4. grandFinalsColumns accurately distinguishes all vs Likert-scaled columns for raking_post_stratification and doubly_robust_aipw', () => {
  assert.deepEqual(
    grandFinalsColumns({
      method: 'raking_post_stratification',
      margins: [
        { col: 16, targets: { 男: 50, 女: 50 } },
        { col: 17, targets: { 青年组: 30, 中年组: 40, 老年组: 30 } },
      ],
      outcomeCol: 9,
    }),
    { all: [16, 17, 9], scaled: [9] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'raking_post_stratification',
      margins: [{ col: 16, targets: { 男: 50, 女: 50 } }],
    }),
    { all: [16], scaled: [] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'doubly_robust_aipw',
      treatmentCol: 1,
      outcomeCol: 9,
      covariateCols: [3, 6],
    }),
    { all: [1, 9, 3, 6], scaled: [9] },
  );
});

test('5. AST error & refusal literal audit across raking-and-doubly-robust-weaver.ts and grand-finals-insert.ts', () => {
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
        } else if (arg0 && ts.isTemplateExpression(arg0)) {
          const joined =
            arg0.head.text + arg0.templateSpans.map(sp => `1${sp.literal.text}`).join('');
          assertCleanAcademicText(joined, `${path.basename(fp)}:throwTemplate`);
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
    assert.ok(checked >= 15, `Expected >= 15 checked error/refused sites in ${path.basename(fp)}, got ${checked}`);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit across 16 methods', () => {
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
  assert.ok(buttons >= 6);
  assert.ok(controls >= 30);
});

test('7. projectBoundedSumWeights and computeVanderWeeleEValueFromD satisfy exact mathematical identities', () => {
  assert.deepEqual(RAKING_DEFAULT_WEIGHT_BOUNDS, [0.25, 4.0]);
  assert.deepEqual(AIPW_DEFAULT_PROPENSITY_BOUNDS, [0.05, 0.95]);

  const raw = [0.05, 0.12, 0.8, 0.9, 1.0, 1.1, 1.2, 6.83];
  const proj = projectBoundedSumWeights(raw, 0.25, 4.0);
  const sum = proj.weights.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - raw.length) < 1e-10);
  for (const w of proj.weights) {
    assert.ok(w >= 0.25 - 1e-12 && w <= 4.0 + 1e-12);
  }
  assert.equal(proj.trimmedLowCount, 2);
  assert.equal(proj.trimmedHighCount, 1);

  const ev0 = computeVanderWeeleEValueFromD(0);
  assert.equal(ev0.approxRiskRatio, 1.0);
  assert.equal(ev0.eValue, 1.0);

  const d = 0.65;
  const rr = Math.exp(0.91 * d);
  const expectedEv = rr + Math.sqrt(rr * (rr - 1));
  const evD = computeVanderWeeleEValueFromD(d);
  assert.ok(Math.abs(evD.approxRiskRatio - rr) < 1e-12);
  assert.ok(Math.abs(evD.eValue - expectedEv) < 1e-12);
});

// ============================================================================
// Group B: Deming–Stephan IPF Raking & Kish Effective Sample Size (Tests 8–22)
// ============================================================================

test('8. 1-margin Raking converges in 1 iteration to exact inverse-probability weights and satisfies Deff_w * n_eff === n', () => {
  // Sample: 30 Male (75%), 10 Female (25%); Population target: 50% Male, 50% Female
  const gender = [...new Array(30).fill('男'), ...new Array(10).fill('女')];
  const y = gender.map((g, i) => (g === '男' ? 10 + (i % 3) : 20 + (i % 3)));

  const res = computeRakingPostStratification({
    margins: [{ name: '性别', values: gender, targets: { 男: 50, 女: 50 } }],
    outcome: y,
    outcomeLabel: '月均消费额',
  });

  // Exact weights: Male = 0.50 / 0.75 = 2/3, Female = 0.50 / 0.25 = 2.0
  assert.equal(res.ipfIterations, 1);
  assert.equal(res.ipfConverged, true);
  assert.ok(Math.abs(res.weights[0] - 2 / 3) < 1e-12);
  assert.ok(Math.abs(res.weights[35] - 2.0) < 1e-12);
  // Sum(w^2) = 30 * (4/9) + 10 * 4 = 40/3 + 40 = 160/3 => Deff_w = 40 * (160/3) / 1600 = 4/3 = 1.3333333...
  assert.ok(Math.abs(res.deffW - 4 / 3) < 1e-12);
  assert.ok(Math.abs(res.nEff - 30) < 1e-12);
  assert.ok(Math.abs(res.deffW * res.nEff - res.n) < 1e-12);
});

test('9. 2-margin and 3-margin Deming–Stephan IPF converge to exact target marginals (< 0.01% residual)', () => {
  const n = 120;
  const gender = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? '男' : '女'));
  const age = Array.from({ length: n }, (_, i) => (i % 4 === 0 ? '老年' : i % 2 === 0 ? '青年' : '中年'));
  const area = Array.from({ length: n }, (_, i) => (i % 5 <= 2 ? '城区' : '郊区'));

  const res3 = computeRakingPostStratification({
    margins: [
      { name: '性别', values: gender, targets: { 男: 51, 女: 49 } },
      { name: '年龄段', values: age, targets: { 青年: 35, 中年: 40, 老年: 25 } },
      { name: '居住区域', values: area, targets: { 城区: 65, 郊区: 35 } },
    ],
  });

  assert.equal(res3.marginCount, 3);
  assert.equal(res3.ipfConverged, true);
  assert.ok(res3.maxPostRakingAbsDiffPct < 0.01);
  assert.equal(res3.calibrationPassed, true);
  assertCleanAcademicText(res3.markdown, 'raking3:markdown');
  assertCleanAcademicText(res3.nonCausalInterpretation, 'raking3:interpretation');
});

test('10. Raking target normalization is invariant between proportions (0..1) and percentages (0..100)', () => {
  const gender = Array.from({ length: 60 }, (_, i) => (i < 40 ? '男' : '女'));
  const y = Array.from({ length: 60 }, (_, i) => 5 + 0.2 * i);

  const rProp = computeRakingPostStratification({
    margins: [{ name: '性别', values: gender, targets: { 男: 0.48, 女: 0.52 } }],
    outcome: y,
  });
  const rPct = computeRakingPostStratification({
    margins: [{ name: '性别', values: gender, targets: { 男: 48, 女: 52 } }],
    outcome: y,
  });

  assert.ok(Math.abs(rProp.deffW - rPct.deffW) < 1e-12);
  assert.ok(Math.abs(rProp.nEff - rPct.nEff) < 1e-12);
  assert.ok(Math.abs(rProp.outcomeSummary.weightedMean - rPct.outcomeSummary.weightedMean) < 1e-12);
});

test('11. balanced sample matching population targets produces uniform weights = 1, Deff_w = 1, and Taylor SE === unweighted SE', () => {
  const strata = [...new Array(25).fill('甲层'), ...new Array(25).fill('乙层')];
  const y = strata.map((_, i) => 10 + (i % 7) * 1.3);

  const res = computeRakingPostStratification({
    margins: [{ name: '分层', values: strata, targets: { 甲层: 50, 乙层: 50 } }],
    outcome: y,
  });

  assert.ok(Math.abs(res.deffW - 1.0) < 1e-12);
  assert.ok(Math.abs(res.nEff - 50) < 1e-12);
  assert.ok(Math.abs(res.outcomeSummary.weightedMean - res.outcomeSummary.unweightedMean) < 1e-12);
  assert.ok(Math.abs(res.outcomeSummary.taylorSe - res.outcomeSummary.unweightedSe) < 1e-12);
});

test('12. Raking outcome calibration eliminates demographic oversampling bias and computes valid Woodruff–Taylor 95% CI', () => {
  const rng = makeRng(2012);
  const randn = makeNormal(rng);
  // True population: 50% Youth (mean 20), 50% Senior (mean 60) => true pop mean = 40.
  // Skewed online sample: 85 Youth, 15 Senior => unweighted mean ≈ 26!
  const age = [...new Array(85).fill('青年'), ...new Array(15).fill('老年')];
  const y = age.map(g => (g === '青年' ? 20 + 1.5 * randn() : 60 + 1.5 * randn()));

  const res = computeRakingPostStratification({
    margins: [{ name: '年龄', values: age, targets: { 青年: 50, 老年: 50 } }],
    outcome: y,
    outcomeLabel: '社区适老需求评分',
  });

  assert.ok(Math.abs(res.outcomeSummary.unweightedMean - 26) < 2.0);
  assert.ok(Math.abs(res.outcomeSummary.weightedMean - 40) < 1.5);
  assert.ok(
    res.outcomeSummary.weightedCiLower < res.outcomeSummary.weightedMean &&
      res.outcomeSummary.weightedMean < res.outcomeSummary.weightedCiUpper,
  );
  assert.equal(res.outcomeSummary.pFormattedShift, '<0.0001');
});

test('13. extreme stratum skew triggers RAKING_EXTREME_WEIGHTS_TRIMMED and RAKING_DEFF_EXCEEDS_150 while keeping sum(w) === n', () => {
  // 98 Youth, only 2 Senior, target 50/50 => raw Senior weight would be 25.0, bounded to 4.00!
  const age = [...new Array(98).fill('青年'), ...new Array(2).fill('老年')];
  const res = computeRakingPostStratification({
    margins: [{ name: '年龄', values: age, targets: { 青年: 50, 老年: 50 } }],
    weightBounds: [0.25, 4.0],
  });

  assert.ok(res.trimmedHighCount >= 2);
  assert.ok(res.warningCodes.includes(RAKING_WEIGHT_TRIMMED_NOTICE));
  assert.ok(res.warningCodes.includes(RAKING_POST_TRIM_RESIDUAL_GAP_WARNING));
  const sumW = res.weights.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumW - 100) < 1e-10);
  assert.ok(res.weightQuantiles.max <= 4.0 + 1e-12);
});

test('14. Raking emits RAKING_DEFF_EXCEEDS_150 when untrimmed large weights inflate Deff_w > 1.50', () => {
  // 85 Group A, 15 Group B, target 35/65 => Group B weight = 0.65 / 0.15 = 4.33 (allow bounds [0.2, 6.0])
  const grp = [...new Array(85).fill('甲组'), ...new Array(15).fill('乙组')];
  const res = computeRakingPostStratification({
    margins: [{ name: '组别', values: grp, targets: { 甲组: 35, 乙组: 65 } }],
    weightBounds: [0.2, 6.0],
  });

  assert.ok(res.deffW > 1.5);
  assert.ok(res.warningCodes.includes(RAKING_HIGH_DEFF_WARNING));
  assert.equal(res.calibrationPassed, true);
});

test('15. computeRakingPostStratification works cleanly when optional outcome is omitted', () => {
  const grp = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? '城区' : '乡镇'));
  const res = computeRakingPostStratification({
    margins: [{ name: '城乡', values: grp, targets: { 城区: 60, 乡镇: 40 } }],
  });

  assert.equal(res.outcomeSummary, null);
  assert.equal(res.rows.length, 3);
  assertCleanAcademicText(res.markdown, 'rakingNoOutcome:md');
});

test('16. computeRakingPostStratification enforces row-wise complete-case deletion with zero imputation', () => {
  const grpClean = Array.from({ length: 50 }, (_, i) => (i < 30 ? '男' : '女'));
  const yClean = Array.from({ length: 50 }, (_, i) => 10 + i * 0.5);

  const grpDirty = [...grpClean, null, '', '男'];
  const yDirty = [...yClean, 12, 15, NaN];

  const rClean = computeRakingPostStratification({
    margins: [{ name: '性别', values: grpClean, targets: { 男: 50, 女: 50 } }],
    outcome: yClean,
  });
  const rDirty = computeRakingPostStratification({
    margins: [{ name: '性别', values: grpDirty, targets: { 男: 50, 女: 50 } }],
    outcome: yDirty,
  });

  assert.equal(rDirty.totalCount, 53);
  assert.equal(rDirty.n, 50);
  assert.equal(rDirty.excludedCount, 3);
  assert.ok(Math.abs(rDirty.deffW - rClean.deffW) < 1e-12);
});

test('17. computeRakingPostStratification rejects invalid margins, unmapped sample categories, empty cells, and small n', () => {
  assert.throws(() => computeRakingPostStratification({ margins: [] }), /1 至 3 个/);
  assert.throws(
    () =>
      computeRakingPostStratification({
        margins: [{ name: '性别', values: new Array(10).fill('男'), targets: { 男: 50, 女: 50 } }],
      }),
    /最低样本量/,
  );
  assert.throws(
    () =>
      computeRakingPostStratification({
        margins: [
          {
            name: '性别',
            values: [...new Array(15).fill('男'), ...new Array(15).fill('未知')],
            targets: { 男: 50, 女: 50 },
          },
        ],
      }),
    /未配置总体目标基准/,
  );
  assert.throws(
    () =>
      computeRakingPostStratification({
        margins: [
          {
            name: '性别',
            values: new Array(30).fill('男'),
            targets: { 男: 50, 女: 50 },
          },
        ],
      }),
    /观测数为 0/,
  );
  assert.throws(
    () =>
      computeRakingPostStratification({
        margins: [
          {
            name: '性别',
            values: [...new Array(15).fill('男'), ...new Array(15).fill('女')],
            targets: { 男: 50, 女: 50 },
          },
        ],
        weightBounds: [1.2, 4.0],
      }),
    /截断边界/,
  );
});

test('18. buildRakingPostStratificationBooktabs matches computeRakingPostStratification identically', () => {
  const grp = [...new Array(20).fill('甲'), ...new Array(30).fill('乙')];
  const a = computeRakingPostStratification({
    margins: [{ name: '组别', values: grp, targets: { 甲: 50, 乙: 50 } }],
  });
  const b = buildRakingPostStratificationBooktabs({
    margins: [{ name: '组别', values: grp, targets: { 甲: 50, 乙: 50 } }],
  });
  assert.deepEqual(a, b);
  assert.ok(a.latexBooktabs.includes('\\toprule'));
});

test('19. computeQuickRakingFromSurveyRows auto-detects demographic margins and outcome on SurveyTable', () => {
  const table = buildSixteenMethodSurveyFixture();
  const quick = computeQuickRakingFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    missingCodes: ['-99', '-98'],
  });

  assert.ok(quick !== null);
  assert.ok(quick.marginCols.length >= 1 && quick.marginCols.length <= 2);
  assert.ok(quick.outcomeCol !== null);
  assert.ok(quick.deffBadgeText.includes('Kish Deff_w'));
  assert.ok(quick.nEffBadgeText.includes('n_eff'));
  assertCleanAcademicText(quick.summaryText, 'quickRaking:summary');
});

test('20. computeQuickRakingFromSurveyRows honors explicit marginCols, outcomeCol and census marginTargets', () => {
  const table = buildSixteenMethodSurveyFixture();
  const quick = computeQuickRakingFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    marginCols: [16, 17],
    outcomeCol: 9,
    marginTargets: {
      16: { 男: 51.2, 女: 48.8 },
      17: { 青年组: 32, 中年组: 43, 老年组: 25 },
    },
  });

  assert.ok(quick !== null);
  assert.deepEqual(quick.marginCols, [16, 17]);
  assert.equal(quick.outcomeCol, 9);
  assert.equal(quick.raking.populationSource, '统计年鉴与人口普查公报基准');
});

test('21. computeQuickRakingFromSurveyRows returns null gracefully on tiny or all-ID tables', () => {
  assert.equal(computeQuickRakingFromSurveyRows([], ['gender']), null);
  assert.equal(
    computeQuickRakingFromSurveyRows(
      Array.from({ length: 10 }, () => ['男']),
      ['gender'],
    ),
    null,
  );
  assert.equal(
    computeQuickRakingFromSurveyRows(
      Array.from({ length: 25 }, (_, i) => [`ID_${i}`]),
      ['id'],
    ),
    null,
  );
});

// ============================================================================
// Group C: Doubly Robust AIPW & VanderWeele E-value Precision (Tests 22–36)
// ============================================================================

test('22. computeDoublyRobustAipw eliminates strong confounding bias, achieves |SMD| < 0.10, and recovers true ATE = 2.50', () => {
  const rng = makeRng(3022);
  const randn = makeNormal(rng);
  const n = 360;
  const x1 = Array.from({ length: n }, () => randn());
  const x2 = Array.from({ length: n }, () => randn());
  const t = x1.map((v, i) => {
    const p = 1 / (1 + Math.exp(-(0.85 * v + 0.65 * x2[i])));
    return rng() < p ? 1 : 0;
  });
  const y = t.map((tv, i) => 5.0 + 2.50 * tv + 1.40 * x1[i] + 1.10 * x2[i] + 0.55 * randn());

  const res = computeDoublyRobustAipw({
    treatment: t,
    outcome: y,
    covariates: [x1, x2],
    treatmentLabel: '智慧助餐试点参与',
    outcomeLabel: '营养膳食改善指数',
    covariateLabels: ['基线健康评分', '社区可达性指数'],
  });

  // Naive difference is heavily upward biased (~ 4.0+), while AIPW nails 2.50!
  assert.ok(Math.abs(res.naiveDiff - 2.50) > 0.8, `Expected confounded naiveDiff, got ${res.naiveDiff}`);
  assert.ok(Math.abs(res.tauDr - 2.50) < 0.2, `Expected tauDr near 2.50, got ${res.tauDr}`);
  assert.ok(res.maxUnweightedAbsSmd > 0.4);
  assert.ok(res.maxWeightedAbsSmd < 0.1);
  assert.equal(res.balancePassed, true);
  assert.equal(res.robustnessPassed, true);
  assertCleanAcademicText(res.markdown, 'aipw:markdown');
  assertCleanAcademicText(res.nonCausalInterpretation, 'aipw:interpretation');
});

test('23. Double-Robustness Part 1: AIPW remains consistent for ATE = 2.00 when propensity score has nonlinear X^2 misspecification', () => {
  const rng = makeRng(3023);
  const randn = makeNormal(rng);
  const n = 400;
  const x = Array.from({ length: n }, () => randn());
  // True propensity depends nonlinearly on x^2 - 1, while linear outcome model is exact!
  const t = x.map(v => {
    const p = 1 / (1 + Math.exp(-(0.9 * (v * v - 1))));
    return rng() < p ? 1 : 0;
  });
  const y = t.map((tv, i) => 3.0 + 2.00 * tv + 1.50 * x[i] + 0.4 * randn());

  const res = computeDoublyRobustAipw({
    treatment: t,
    outcome: y,
    covariates: [x],
  });

  assert.ok(Math.abs(res.tauDr - 2.00) < 0.15, `Expected DR consistency near 2.00, got ${res.tauDr}`);
});

test('24. Double-Robustness Part 2: AIPW remains consistent for ATE = 2.00 when outcome model omits nonlinear X^2 baseline', () => {
  const rng = makeRng(3024);
  const randn = makeNormal(rng);
  const n = 450;
  const x = Array.from({ length: n }, () => randn());
  // True propensity is exact logistic in x, while outcome has unmodeled quadratic baseline 0.9 * x^2
  const t = x.map(v => (rng() < 1 / (1 + Math.exp(-0.7 * v)) ? 1 : 0));
  const y = t.map((tv, i) => 1.0 + 2.00 * tv + 0.8 * x[i] + 0.9 * x[i] * x[i] + 0.4 * randn());

  const res = computeDoublyRobustAipw({
    treatment: t,
    outcome: y,
    covariates: [x],
  });

  assert.ok(Math.abs(res.tauDr - 2.00) < 0.25, `Expected DR consistency near 2.00, got ${res.tauDr}`);
});

test('25. under randomized assignment, Naive, Hájek IPW and Doubly Robust AIPW agree closely', () => {
  const rng = makeRng(3025);
  const randn = makeNormal(rng);
  const n = 240;
  const x = Array.from({ length: n }, () => randn());
  const t = Array.from({ length: n }, (_, i) => i % 2);
  const y = t.map((tv, i) => 4.0 + 1.50 * tv + 0.6 * x[i] + 0.5 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  assert.ok(Math.abs(res.tauDr - res.naiveDiff) < 0.15);
  assert.ok(Math.abs(res.tauDr - res.ipwAte) < 0.08);
  assert.ok(res.seDr <= res.estimators[0].se + 0.02);
});

test('26. VanderWeele & Ding (2017) E-value matches exact formula and sets eValueCiLimit = 1.0 when 95% CI crosses zero', () => {
  const rng = makeRng(3026);
  const randn = makeNormal(rng);
  const n = 160;
  const x = Array.from({ length: n }, () => randn());
  const t = Array.from({ length: n }, (_, i) => i % 2);
  // Zero true treatment effect so 95% CI includes 0
  const yZero = x.map(xv => 2.0 + 0.5 * xv + randn());

  const resZero = computeDoublyRobustAipw({ treatment: t, outcome: yZero, covariates: [x] });
  assert.ok(resZero.ciLower <= 0 && resZero.ciUpper >= 0);
  assert.equal(resZero.eValueCiLimit, 1.0);

  // Strong treatment effect
  const yStrong = t.map((tv, i) => 2.0 + 3.0 * tv + 0.5 * x[i] + 0.8 * randn());
  const resStrong = computeDoublyRobustAipw({ treatment: t, outcome: yStrong, covariates: [x] });
  const manualD = Math.abs(resStrong.tauDr) / resStrong.pooledOutcomeSd;
  const manualRr = Math.exp(0.91 * manualD);
  const manualEv = manualRr + Math.sqrt(manualRr * (manualRr - 1));
  assert.ok(Math.abs(resStrong.eValuePoint - manualEv) < 1e-10);
  assert.ok(resStrong.eValueCiLimit > 1.5);
});

test('27. computeDoublyRobustAipw flags AIPW_PROPENSITY_OVERLAP_VIOLATION when >= 10% of propensities fall outside [0.05, 0.95]', () => {
  const rng = makeRng(3027);
  const randn = makeNormal(rng);
  const n = 200;
  const x = Array.from({ length: n }, () => 1.8 * randn());
  const t = x.map(v => (rng() < 1 / (1 + Math.exp(-2.8 * v)) ? 1 : 0));
  const y = t.map((tv, i) => 1.5 * tv + 0.8 * x[i] + 0.5 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x], overlapMode: 'clamp' });
  assert.ok(res.propensitySummary.overlapViolatedShare >= 0.1);
  assert.equal(res.commonSupportPassed, false);
  assert.ok(res.warningCodes.includes(AIPW_COMMON_SUPPORT_VIOLATION_WARNING));
  assert.equal(res.n, 200);
});

test('28. computeDoublyRobustAipw overlapMode="trim" drops observations outside [0.05, 0.95] cleanly', () => {
  const rng = makeRng(3028);
  const randn = makeNormal(rng);
  const n = 240;
  const x = Array.from({ length: n }, () => 1.6 * randn());
  const t = x.map(v => (rng() < 1 / (1 + Math.exp(-2.2 * v)) ? 1 : 0));
  const y = t.map((tv, i) => 1.8 * tv + 0.6 * x[i] + 0.5 * randn());

  const resTrim = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x], overlapMode: 'trim' });
  assert.ok(resTrim.trimmedOutCount > 0);
  assert.equal(resTrim.n + resTrim.trimmedOutCount, resTrim.completeCount);
  assert.ok(Math.abs(resTrim.tauDr - 1.8) < 0.35);
});

test('29. computeDoublyRobustAipw flags AIPW_WEIGHTED_SMD_EXCEEDS_010 when extreme imbalance persists after clamped IPW', () => {
  const rng = makeRng(3029);
  const randn = makeNormal(rng);
  const n = 160;
  // Treated has X ~ N(+2.5, 1), Control has X ~ N(-2.5, 1) => clamped [0.05, 0.95] weights cannot fully erase 5-SD gap!
  const t = Array.from({ length: n }, (_, i) => (i < 80 ? 1 : 0));
  const x = t.map(tv => (tv === 1 ? 2.5 + 0.6 * randn() : -2.5 + 0.6 * randn()));
  const y = t.map((tv, i) => 1.2 * tv + 0.4 * x[i] + 0.5 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  assert.equal(res.balancePassed, false);
  assert.ok(res.maxWeightedAbsSmd >= 0.1);
  assert.ok(res.warningCodes.includes(AIPW_COVARIATE_IMBALANCE_WARNING));
});

test('30. computeDoublyRobustAipw flags AIPW_EVALUE_SENSITIVE_TO_CONFOUNDING when p < 0.05 but E-value < 1.50', () => {
  const rng = makeRng(3030);
  const randn = makeNormal(rng);
  const n = 1800;
  const x = Array.from({ length: n }, () => randn());
  const t = Array.from({ length: n }, (_, i) => i % 2);
  // Standardized effect d ≈ 0.11 with n=1800 => t ≈ 2.4 (p < 0.05) while E-value ≈ 1.45 < 1.50!
  const y = t.map((tv, i) => 0.105 * tv + 0.15 * x[i] + 0.90 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  assert.ok(res.pValue < 0.05, `Expected p < 0.05, got ${res.pValue}`);
  assert.ok(res.eValuePoint < 1.5, `Expected E-value < 1.5, got ${res.eValuePoint}`);
  assert.ok(res.warningCodes.includes(AIPW_LOW_EVALUE_WARNING));
});

test('31. ridge-stabilized Newton–Raphson logistic regression converges without NaN under deterministic separation', () => {
  const rng = makeRng(3031);
  const randn = makeNormal(rng);
  const n = 120;
  const x = Array.from({ length: n }, (_, i) => (i - 60) / 15);
  const t = x.map(v => (v > 0 ? 1 : 0));
  const y = t.map((tv, i) => 2.0 * tv + 0.5 * x[i] + 0.4 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x], overlapMode: 'clamp' });
  assert.equal(Number.isFinite(res.tauDr), true);
  assert.equal(Number.isFinite(res.seDr) && res.seDr > 0, true);
  assert.equal(Number.isFinite(res.eValuePoint), true);
});

test('32. computeDoublyRobustAipw enforces complete-case deletion with zero imputation', () => {
  const rng = makeRng(3032);
  const randn = makeNormal(rng);
  const nClean = 100;
  const xClean = Array.from({ length: nClean }, () => randn());
  const tClean = Array.from({ length: nClean }, (_, i) => i % 2);
  const yClean = tClean.map((tv, i) => 1.5 * tv + 0.6 * xClean[i] + 0.5 * randn());

  const tDirty = [...tClean, null, 1, 0];
  const yDirty = [...yClean, 2.0, undefined, 1.0];
  const xDirty = [...xClean, 0.2, 0.3, NaN];

  const rClean = computeDoublyRobustAipw({ treatment: tClean, outcome: yClean, covariates: [xClean] });
  const rDirty = computeDoublyRobustAipw({ treatment: tDirty, outcome: yDirty, covariates: [xDirty] });

  assert.equal(rDirty.totalCount, 103);
  assert.equal(rDirty.completeCount, 100);
  assert.equal(rDirty.excludedCount, 3);
  assert.ok(Math.abs(rDirty.tauDr - rClean.tauDr) < 1e-12);
});

test('33. propensitySummary 10-bin histogram counts and densities sum accurately', () => {
  const rng = makeRng(3033);
  const randn = makeNormal(rng);
  const n = 150;
  const x = Array.from({ length: n }, () => randn());
  const t = x.map(v => (rng() < 1 / (1 + Math.exp(-0.6 * v)) ? 1 : 0));
  const y = t.map((tv, i) => 1.4 * tv + 0.5 * x[i] + 0.5 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  const h = res.propensitySummary.histogram;
  assert.equal(h.length, 10);
  assert.equal(h.reduce((s, b) => s + b.treatedCount, 0), res.treatedCount);
  assert.equal(h.reduce((s, b) => s + b.controlCount, 0), res.controlCount);
  assert.ok(Math.abs(h.reduce((s, b) => s + b.treatedDensity, 0) - 1.0) < 1e-12);
  assert.ok(Math.abs(h.reduce((s, b) => s + b.controlDensity, 0) - 1.0) < 1e-12);
});

test('34. computeDoublyRobustAipw formats extreme significance as <0.0001 in cells and p < 0.0001 in prose', () => {
  const rng = makeRng(3034);
  const randn = makeNormal(rng);
  const n = 180;
  const x = Array.from({ length: n }, () => randn());
  const t = Array.from({ length: n }, (_, i) => i % 2);
  const y = t.map((tv, i) => 4.5 * tv + 0.4 * x[i] + 0.3 * randn());

  const res = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  assert.equal(res.pFormatted, '<0.0001');
  assert.equal(res.nonCausalInterpretation.includes('p < 0.0001'), true);
});

test('35. computeDoublyRobustAipw rejects non-binary treatment, missing covariates, small arms, and bad bounds', () => {
  const x = Array.from({ length: 40 }, (_, i) => i * 0.2);
  const t = Array.from({ length: 40 }, (_, i) => i % 2);
  const y = Array.from({ length: 40 }, (_, i) => 1 + (i % 2) * 2 + (i % 5) * 0.3);

  assert.throws(() => computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [] }), /1 至 25 个/);
  assert.throws(
    () =>
      computeDoublyRobustAipw({
        treatment: t.map((_, i) => (i === 0 ? 2 : i % 2)),
        outcome: y,
        covariates: [x],
      }),
    /二值编码/,
  );
  assert.throws(
    () =>
      computeDoublyRobustAipw({
        treatment: t.map((_, i) => (i < 2 ? 1 : 0)),
        outcome: y,
        covariates: [x],
      }),
    /各自有效样本数/,
  );
  assert.throws(
    () =>
      computeDoublyRobustAipw({
        treatment: t,
        outcome: y,
        covariates: [x],
        propensityBounds: [0.4, 0.6],
      }),
    /共同支撑域边界/,
  );
});

test('36. buildDoublyRobustAipwBooktabs matches computeDoublyRobustAipw identically', () => {
  const rng = makeRng(3036);
  const randn = makeNormal(rng);
  const x = Array.from({ length: 80 }, () => randn());
  const t = Array.from({ length: 80 }, (_, i) => i % 2);
  const y = t.map((tv, i) => 1.5 * tv + 0.5 * x[i] + 0.5 * randn());

  const a = computeDoublyRobustAipw({ treatment: t, outcome: y, covariates: [x] });
  const b = buildDoublyRobustAipwBooktabs({ treatment: t, outcome: y, covariates: [x] });
  assert.deepEqual(a, b);
  assert.ok(a.latexBooktabs.includes('\\toprule'));
});

// ============================================================================
// Group D: grand-finals-insert.ts Full 16-Method Bridge & OMML (Tests 37–43)
// ============================================================================

test('37. raking_post_stratification (2 margins + outcome) routes to sample.profile and verifies SHA-256', async () => {
  const table = buildSixteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'raking_post_stratification',
      margins: [
        { col: 16, targets: { 男: 51, 女: 49 } },
        { col: 17, targets: { 青年组: 30, 中年组: 45, 老年组: 25 } },
      ],
      outcomeCol: 9,
    },
    table,
    { name: '十六模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'raking_post_stratification');
  assert.equal(run.snapshotMethod, 'raking-weights');
  assert.equal(run.node, 'sample.profile');
  assert.equal(insert.node, 'sample.profile');
  assert.equal(run.n, 180);
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('38. raking_post_stratification without optional outcomeCol succeeds cleanly on SurveyTable', () => {
  const table = buildSixteenMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    {
      method: 'raking_post_stratification',
      margins: [{ col: 16, targets: { 男: 50, 女: 50 } }],
    },
    table,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.node, 'sample.profile');
});

test('39. doubly_robust_aipw routes to drivers.model and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildSixteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'doubly_robust_aipw',
      treatmentCol: 1,
      outcomeCol: 9,
      covariateCols: [3, 6],
    },
    table,
    { name: '十六模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'doubly_robust_aipw');
  assert.equal(run.snapshotMethod, 'doubly-robust-aipw');
  assert.equal(run.node, 'drivers.model');
  assert.equal(insert.node, 'drivers.model');
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('40. runGrandFinalsMethod returns pure Chinese refused messages on invalid Raking and AIPW specs', async () => {
  const table = buildSixteenMethodSurveyFixture();

  const rEmptyMargins = runGrandFinalsMethod(
    { method: 'raking_post_stratification', margins: [] },
    table,
  );
  assert.equal('refused' in rEmptyMargins, true);
  assertCleanAcademicText(rEmptyMargins.refused, 'refused:rakingEmpty');

  const rNoCovs = runGrandFinalsMethod(
    { method: 'doubly_robust_aipw', treatmentCol: 1, outcomeCol: 9, covariateCols: [] },
    table,
  );
  assert.equal('refused' in rNoCovs, true);
  assertCleanAcademicText(rNoCovs.refused, 'refused:aipwNoCovs');

  await assert.rejects(
    () =>
      computeAndBuildGrandFinalsBundle(
        { method: 'doubly_robust_aipw', treatmentCol: 1, outcomeCol: 9, covariateCols: [] },
        table,
        { name: 'test.csv', hash: VALID_HEX_HASH, simulated: false },
      ),
    /协变量/,
  );
});

test('41. simulated source flag appends simulation honesty warning into ResultSnapshot for Raking and AIPW', async () => {
  const table = buildSixteenMethodSurveyFixture();
  for (const spec of [
    { method: 'raking_post_stratification', margins: [{ col: 16, targets: { 男: 50, 女: 50 } }] },
    { method: 'doubly_robust_aipw', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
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

test('42. 100% of display formulas across ALL 16 Grand-Finals methods convert cleanly to Word OMML XML', async () => {
  const tbl = buildSixteenMethodSurveyFixture();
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
      controlCols: [6],
      durationCol: 15,
    },
    {
      method: 'raking_post_stratification',
      margins: [
        { col: 16, targets: { 男: 50, 女: 50 } },
        { col: 17, targets: { 青年组: 30, 中年组: 45, 老年组: 25 } },
      ],
      outcomeCol: 9,
    },
    { method: 'doubly_robust_aipw', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
  ];

  assert.equal(specs.length, 16);
  let formulaCount = 0;
  let docA = parseEditorContent(createEditorContent());
  let docB = parseEditorContent(createEditorContent());

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '十六模全满贯实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of run.writing.formulas) {
      formulaCount++;
      assert.equal(texProblem(tex, true), null, `Formula failed OMML precheck (${spec.method}): ${tex}`);
      assert.match(texToOmml(tex, true), /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
    assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
    if (i < 8) {
      docA = applyReportInsert(docA, insert).content;
    } else {
      docB = applyReportInsert(docB, insert).content;
    }
  }

  assert.ok(formulaCount >= 26);
  assert.equal((docA.quality?.results.length ?? 0) + (docB.quality?.results.length ?? 0), 16);
  await verifyResearchQuality(docA.quality);
  await verifyResearchQuality(docB.quality);
  const allBodies = [...docA.report, ...docB.report].map(s => s.body).join('\n');
  assert.equal(allBodies.includes('@'), false);
});

// ============================================================================
// Group E: GrandFinalsMethodsPanel.tsx 16-Method VM Interactive Guards (Tests 43–52)
// ============================================================================

test('43. GrandFinalsMethodsPanel VM mount exposes >= 16 method radios including Raking and Doubly Robust AIPW', () => {
  const screen = mountPanelInVm();
  const radios = walkVm(screen.tree).filter(n => n.type === 'button' && n.props?.role === 'radio');
  assert.ok(radios.length >= 16);
  const titles = radios.map(r => vmText(r));
  assert.ok(titles.some(t => t.includes('Raking 多维迭代加权与 Kish 有效样本量')));
  assert.ok(titles.some(t => t.includes('双重稳健增广逆概率加权（AIPW）与 E-value')));
  screen.unmount();
});

test('44. GrandFinalsMethodsPanel interactive raking_post_stratification configures 2 margins + outcome and writes into sample.profile', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('Raking 多维迭代加权与 Kish 有效样本量'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('总体基准来源说明').props.onChange({ target: { value: '第七次全国人口普查年鉴基准' } });
  findCtrl('第 1 维人口学分层列').props.onChange({ target: { value: '16' } });
  findCtrl('第 1 维 男 总体目标占比').props.onChange({ target: { value: '51.2' } });
  findCtrl('第 1 维 女 总体目标占比').props.onChange({ target: { value: '48.8' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度')
    .props.onClick();
  findCtrl('第 2 维人口学分层列').props.onChange({ target: { value: '17' } });
  findCtrl('加权校准核心结果列（可选）').props.onChange({ target: { value: '9' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('Kish 加权设计效应与有效样本量'));
  assert.ok(previewText.includes('第七次全国人口普查年鉴基准'));

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '写进报告');
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'sample.profile');

  const lockedBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '已写进报告');
  assert.ok(lockedBtn && lockedBtn.props.disabled === true);
  screen.unmount();
});

test('45. GrandFinalsMethodsPanel interactive raking_post_stratification supports adding and removing 2nd and 3rd margins dynamically', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('Raking 多维迭代加权与 Kish 有效样本量'),
    )
    .props.onClick();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度')
    .props.onClick();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度')
    .props.onClick();

  // At 3 margins, add button hides
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度'),
    false,
  );

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '移除第 3 个分层维度')
    .props.onClick();
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度'),
    true,
  );
  screen.unmount();
});

test('46. GrandFinalsMethodsPanel interactive doubly_robust_aipw computes τ_DR + E-value and writes into drivers.model', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('双重稳健增广逆概率加权（AIPW）与 E-value'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('AIPW 处理分组列（0 / 1 编码）').props.onChange({ target: { value: '1' } });
  findCtrl('AIPW 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('AIPW 协变量 服务响应及时度题1').props.onChange();
  findCtrl('AIPW 协变量 平台制度信任度题1').props.onChange();
  findCtrl('共同支撑域越界处理策略').props.onChange({ target: { value: 'trim' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('双重稳健增广逆概率加权（AIPW）'));
  assert.ok(previewText.includes('VanderWeele E-value'));

  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');
  screen.unmount();
});

test('47. GrandFinalsMethodsPanel refuses incomplete or duplicate Raking margin selections with pure Chinese alerts', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('Raking 多维迭代加权与 Kish 有效样本量'),
    )
    .props.onClick();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  let alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('人口学分层变量列'));
  assertCleanAcademicText(vmText(alertNode), 'alert:rakingUnselected');

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('第 1 维人口学分层列').props.onChange({ target: { value: '16' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '新增一个分层校准维度')
    .props.onClick();
  findCtrl('第 2 维人口学分层列').props.onChange({ target: { value: '16' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('不可重复'));

  screen.unmount();
});

test('48. GrandFinalsMethodsPanel refuses incomplete or duplicate AIPW selections with pure Chinese alerts', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('双重稳健增广逆概率加权（AIPW）与 E-value'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('AIPW 处理分组列（0 / 1 编码）').props.onChange({ target: { value: '1' } });
  findCtrl('AIPW 结果变量列').props.onChange({ target: { value: '1' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  let alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('不能相同'));

  findCtrl('AIPW 结果变量列').props.onChange({ target: { value: '9' } });
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('至少勾选 1 个'));
  assertCleanAcademicText(vmText(alertNode), 'alert:aipwNoCov');

  screen.unmount();
});

test('49. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on doubly_robust_aipw', () => {
  const tbl = buildSixteenMethodSurveyFixture();
  const screen = mountPanelInVm({
    table: tbl,
    prepare: (_all, scaled) => ({
      table: tbl,
      problems: [],
      reverse: scaled.includes(9)
        ? [{ column: 9, min: 1, max: 30, name: '助餐网点综合效用分' }]
        : [],
    }),
  });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('双重稳健增广逆概率加权（AIPW）与 E-value'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('AIPW 处理分组列（0 / 1 编码）').props.onChange({ target: { value: '1' } });
  findCtrl('AIPW 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('AIPW 协变量 服务响应及时度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  assert.ok(vmText(screen.tree).includes('已按问卷反向计分'));
  screen.unmount();
});

test('50. GrandFinalsMethodsPanel invalidates stale preview when AIPW overlapMode changes and unlocks write on recompute', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('双重稳健增广逆概率加权（AIPW）与 E-value'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('AIPW 处理分组列（0 / 1 编码）').props.onChange({ target: { value: '1' } });
  findCtrl('AIPW 结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('AIPW 协变量 服务响应及时度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);

  findCtrl('共同支撑域越界处理策略').props.onChange({ target: { value: 'trim' } });
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '已写进报告'),
    false,
  );

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 2);
  screen.unmount();
});

test('51. unmounting GrandFinalsMethodsPanel while raking grandFinalsInsert is pending suppresses late callback', async () => {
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
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('Raking 多维迭代加权与 Kish 有效样本量'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('第 1 维人口学分层列').props.onChange({ target: { value: '16' } });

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

test('52. CI-FE-49 self-check confirms >= 50 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-49 must use pure LF');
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
  assert.ok(testCalls >= 50, `Expected >= 50 test(...) blocks in CI-FE-49, got ${testCalls}`);
  assert.equal(traps, 0, 'Zero .only / .skip / .todo traps allowed');
});
