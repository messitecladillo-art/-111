/**
 * CI-FE-55: VanderWeele 四向中介—交互效应分解与 Abadie 合成控制法空间安慰剂置换永久门禁
 * （Grand-Finals 22-Method Four-Way Mediation Decomposition & Synthetic Control Placebo Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：fourway-mediation-and-scm-weaver.ts 运行时仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重型依赖，全部纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零违禁工程词；
 * 3. VanderWeele (2014) 四向分解精度：CDE + INT_ref + INT_med + PIE === TE 恒等式、θ_3 = 0 退化至传统中介、
 *    多元解析 Delta 法渐近标准误、P10–P90 中介分位条件直接效应序列、正负遮掩抵消防超 100% 伪占比保护；
 * 4. Abadie (2010) 合成控制法精度：Duchi 精确凸单纯形欧氏投影、自适应重启 FISTA 求解器、零负权重凸包包络定理、
 *    凸包越界与事前拟合失真预警、排除真实处理单元的全捐赠池空间安慰剂精确排位概率 p_placebo；
 * 5. 满配 22 类总决赛方法一键入稿、Word OOXML 公式直转与 GrandFinalsMethodsPanel.tsx 交互式工作台全流程验证。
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
import {
  FOURWAY_DEFAULT_ALPHA,
  FOURWAY_INTERACTION_WARNING,
  FOURWAY_SUPPRESSION_WARNING,
  FOURWAY_WEAK_TOTAL_WARNING,
  SCM_CONVEX_HULL_WARNING,
  SCM_DEFAULT_PLACEBO_ALPHA,
  SCM_PLACEBO_INSIGNIFICANT_WARNING,
  SCM_POOR_PRE_FIT_WARNING,
  buildFourWayMediationBooktabs,
  buildSyntheticControlBooktabs,
  computeFourWayMediationDecomposition,
  computeQuickFourWayFromSurveyRows,
  computeQuickFourWayMediationFromSurveyRows,
  computeQuickFourwayFromSurveyRows,
  computeSyntheticControlPlacebo,
  computeVanderWeeleFourWayDecomposition,
  extractBalancedPanelFromSurveyRows,
  projectOntoUnitSimplex,
  solveSimplexQuadraticProgram,
} from '../lib/fourway-mediation-and-scm-weaver.ts';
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
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'fourway-mediation-and-scm-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'a'.repeat(64);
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

function makeRng(seed = 202644) {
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

/**
 * 180-row unified fixture: 5 districts × 6 waves × 6 respondents/cell = balanced panel for SCM + DID + all 22 methods!
 */
function buildTwentyTwoMethodSurveyFixture() {
  const rng = makeRng(2026044);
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
  const districts = ['中心试点区', '城东片区', '城西片区', '城南片区', '城北片区'];
  const districtBase = [0.0, -1.2, 1.4, -0.5, 0.8];
  const genders = ['男', '女'];
  const ages = ['青年组', '中年组', '老年组'];

  let rowIdx = 0;
  for (let dIdx = 0; dIdx < districts.length; dIdx += 1) {
    for (let wave = 1; wave <= 6; wave += 1) {
      for (let rep = 0; rep < 6; rep += 1) {
        const i = rowIdx++;
        const dist = districts[dIdx];
        const gender = i % 3 === 0 ? genders[0] : genders[1];
        const age = i % 5 === 0 ? ages[2] : i % 2 === 0 ? ages[0] : ages[1];
        const lat1 = (i % 3 === 0 ? -1.1 : i % 3 === 1 ? 0.1 : 1.2) + 0.3 * randn();
        const lat2 = 0.42 * lat1 + 0.78 * randn();
        const clampLikert = v => Math.max(1, Math.min(7, Math.round(4 + 1.25 * v)));
        const c11 = clampLikert(0.86 * lat1 + 0.35 * randn());
        const c12 = clampLikert(0.83 * lat1 + 0.38 * randn());
        const c13 = clampLikert(0.80 * lat1 + 0.42 * randn());
        const c21 = clampLikert(0.85 * lat2 + 0.36 * randn());
        const c22 = clampLikert(0.82 * lat2 + 0.39 * randn());
        const c23 = clampLikert(0.79 * lat2 + 0.43 * randn());

        const subsidyScore = Number((40 + (40 * i) / 179 + 0.7 * randn()).toFixed(3));
        const aboveSubsidy = subsidyScore >= 60 ? 1 : 0;
        const treat = dIdx === 0 || (dIdx === 2 && rep < 2) ? 1 : 0;
        const gx = i % 10;
        const gy = Math.floor(i / 10);
        const spatialEffect = gx < 5 && gy < 9 ? 1.5 : -1.1;
        const post = wave >= 5 ? 1 : 0;
        const scmPilotShock = dIdx === 0 && post === 1 ? 3.2 : 0;

        const y = (
          10 +
          districtBase[dIdx] +
          0.35 * wave +
          0.65 * c11 +
          0.48 * c21 +
          0.14 * c11 * c21 +
          1.35 * treat +
          0.95 * treat * post +
          scmPilotShock +
          1.60 * aboveSubsidy +
          0.22 * spatialEffect +
          0.32 * randn()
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
    }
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
  const table = extraProps.table ?? buildTwentyTwoMethodSurveyFixture();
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
    sourceName: '二十二模全栈演练表.csv',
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

test('1. fourway-mediation-and-scm-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'fourway-mediation-and-scm-weaver.ts must use pure LF');
  const sf = ts.createSourceFile(
    'fourway-mediation-and-scm-weaver.ts',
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

test('2. grand-finals-insert.ts value-imports only local pure analysis leaves including ./fourway-mediation-and-scm-weaver.ts', () => {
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
  assert.equal(valueImports.includes('./fourway-mediation-and-scm-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 22 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 22);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 22).map(m => [m.id, m.node, m.snapshotMethod]),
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
      ['fourway_mediation_decomposition', 'drivers.model', 'fourway-decomposition'],
      ['synthetic_control_placebo', 'compare.tests', 'synthetic-control'],
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(meta.title, `${meta.id}:title`);
    assertCleanAcademicText(meta.use, `${meta.id}:use`);
  }
});

test('4. grandFinalsColumns separates all vs Likert-scaled columns accurately for fourway_mediation_decomposition and synthetic_control_placebo', () => {
  const cFw = grandFinalsColumns({
    method: 'fourway_mediation_decomposition',
    predictorCol: 3,
    mediatorCol: 6,
    outcomeCol: 9,
    covariateCols: [18, 3],
  });
  assert.deepEqual(cFw, { all: [3, 6, 9, 18], scaled: [3, 6, 9] });

  const cScmPanel = grandFinalsColumns({
    method: 'synthetic_control_placebo',
    unitCol: 0,
    timeCol: 2,
    outcomeCol: 9,
  });
  assert.deepEqual(cScmPanel, { all: [0, 2, 9], scaled: [9] });

  const cScmExplicit = grandFinalsColumns({
    method: 'synthetic_control_placebo',
    unitCol: 0,
    timeCol: 2,
    outcomeCol: 9,
    treatedSeries: [1, 2, 3, 4, 5],
    donorMatrix: [
      [1, 2, 3, 4, 5],
      [2, 3, 4, 5, 6],
      [0, 1, 2, 3, 4],
    ],
    prePeriodCount: 3,
  });
  assert.deepEqual(cScmExplicit, { all: [], scaled: [] });
});

test('5. AST error & refusal literal audit across fourway-mediation-and-scm-weaver.ts and grand-finals-insert.ts', () => {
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
    assert.ok(messages.length >= 14, `Expected >= 14 error/refusal literals in ${path.basename(filePath)}`);
    for (const msg of messages) {
      assertCleanAcademicText(msg, `${path.basename(filePath)}:error`);
    }
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit across 22 methods', () => {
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
// Group B: VanderWeele (2014) Four-Way Decomposition Precision (Tests 7–21)
// ============================================================================

test('7. computeVanderWeeleFourWayDecomposition recovers noiseless 4-way components to 9 decimals with zero additivity residual', () => {
  const x = Array.from({ length: 120 }, (_, i) => (i >= 60 ? 1 : 0));
  // Make residual of M strictly orthogonal to X across each group so beta0 = 1.5, beta1 = 0.8 exactly!
  const m = x.map((xi, i) => 1.5 + 0.8 * xi + (i % 2 === 0 ? 0.4 : -0.4));
  const y = x.map((xi, i) => 2.0 + 1.2 * xi + 0.6 * m[i] + 0.5 * xi * m[i]);

  const res = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
    x0: 0,
    x1: 1,
    mStar: 1.3,
    alpha: FOURWAY_DEFAULT_ALPHA,
  });

  // Exact analytical values:
  // CDE = (1.2 + 0.5 * 1.3) * 1 = 1.85
  // INT_ref = 0.5 * (1.5 - 1.3) * 1 = 0.10
  // INT_med = 0.5 * 0.8 * 1 = 0.40
  // PIE = (0.6 + 0.5 * 0) * 0.8 * 1 = 0.48
  // TE = 1.85 + 0.10 + 0.40 + 0.48 = 2.83
  assert.ok(Math.abs(res.cde.estimate - 1.85) < 1e-9);
  assert.ok(Math.abs(res.intRef.estimate - 0.10) < 1e-9);
  assert.ok(Math.abs(res.intMed.estimate - 0.40) < 1e-9);
  assert.ok(Math.abs(res.pie.estimate - 0.48) < 1e-9);
  assert.ok(Math.abs(res.totalEffect.estimate - 2.83) < 1e-9);
  assert.ok(res.additivityResidual < 1e-12);
  assertCleanAcademicText(res.interpretation, 'fourway:interpretation');
});

test('8. when exposure-mediator interaction theta3 = 0, INT_ref and INT_med vanish and CDE/PIE match Baron-Kenny identically', () => {
  const x = Array.from({ length: 100 }, (_, i) => (i >= 50 ? 1 : 0));
  const m = x.map((xi, i) => 2.0 + 0.75 * xi + (i % 2 === 0 ? 0.3 : -0.3));
  const y = x.map((xi, i) => 1.0 + 0.9 * xi + 0.8 * m[i]); // theta3 = 0

  const res = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  assert.ok(Math.abs(res.intRef.estimate) < 1e-12);
  assert.ok(Math.abs(res.intMed.estimate) < 1e-12);
  assert.ok(Math.abs(res.cde.estimate - 0.9) < 1e-10);
  assert.ok(Math.abs(res.pie.estimate - 0.6) < 1e-10);
  assert.ok(Math.abs(res.totalEffect.estimate - 1.5) < 1e-10);
});

test('9. when exposure does not shift mediator (beta1 = 0), INT_med and PIE vanish while INT_ref captures pure moderation', () => {
  const x = Array.from({ length: 100 }, (_, i) => (i >= 50 ? 1 : 0));
  const m = Array.from({ length: 100 }, (_, i) => 2.5 + (i % 2 === 0 ? 0.5 : -0.5)); // beta1 = 0, beta0 = 2.5
  const y = x.map((xi, i) => 1.0 + 0.5 * xi + 0.4 * m[i] + 0.8 * xi * m[i]);

  const res = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
    mStar: 2.0,
  });
  assert.ok(Math.abs(res.intMed.estimate) < 1e-12);
  assert.ok(Math.abs(res.pie.estimate) < 1e-12);
  // INT_ref = 0.8 * (2.5 - 2.0) = 0.40
  assert.ok(Math.abs(res.intRef.estimate - 0.4) < 1e-10);
});

test('10. setting reference mediator mStar = beta0 + beta1 * x0 sets INT_ref identically to zero', () => {
  const x = Array.from({ length: 100 }, (_, i) => (i >= 50 ? 1 : 0));
  const m = x.map((xi, i) => 1.8 + 0.6 * xi + (i % 2 === 0 ? 0.35 : -0.35));
  const y = x.map((xi, i) => 2.0 + 0.7 * xi + 0.5 * m[i] + 0.4 * xi * m[i]);

  const res = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
    x0: 0,
    x1: 1,
    mStar: 1.8,
  });
  assert.ok(Math.abs(res.intRef.estimate) < 1e-12);
});

test('11. binary {0,1} predictor defaults to deltaX = 1 while continuous predictor defaults to 1-SD shift', () => {
  const xBin = Array.from({ length: 80 }, (_, i) => (i >= 40 ? 1 : 0));
  const xCont = Array.from({ length: 80 }, (_, i) => 2.0 + 0.05 * i);
  const m = Array.from({ length: 80 }, (_, i) => 3.0 + 0.03 * i + 0.2 * Math.sin(i));
  const y = Array.from({ length: 80 }, (_, i) => 4.0 + 0.06 * i + 0.2 * Math.cos(i));

  const rBin = computeVanderWeeleFourWayDecomposition({ predictor: xBin, mediator: m, outcome: y });
  assert.equal(rBin.isBinaryPredictor, true);
  assert.equal(rBin.x0, 0);
  assert.equal(rBin.x1, 1);
  assert.equal(rBin.deltaX, 1);

  const rCont = computeVanderWeeleFourWayDecomposition({ predictor: xCont, mediator: m, outcome: y });
  assert.equal(rCont.isBinaryPredictor, false);
  assert.ok(Math.abs(rCont.x0 - rCont.meanX) < 1e-12);
  assert.ok(Math.abs(rCont.deltaX - rCont.sdX) < 1e-12);
});

test('12. covariate shift invariance: shifting control covariates by +50 leaves all 4 components and SEs invariant', () => {
  const rng = makeRng(1212);
  const randn = makeNormal(rng);
  const n = 120;
  const c1 = Array.from({ length: n }, () => randn());
  const x = Array.from({ length: n }, (_, i) => 0.4 * c1[i] + randn() + (i % 2));
  const m = Array.from({ length: n }, (_, i) => 1.0 + 0.6 * x[i] + 0.3 * c1[i] + 0.4 * randn());
  const y = Array.from({ length: n }, (_, i) => 2.0 + 0.5 * x[i] + 0.7 * m[i] + 0.25 * x[i] * m[i] - 0.4 * c1[i] + 0.4 * randn());

  const r1 = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y, covariates: [c1] });
  const r2 = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
    covariates: [c1.map(v => v + 50)],
  });

  assert.ok(Math.abs(r1.cde.estimate - r2.cde.estimate) < 1e-10);
  assert.ok(Math.abs(r1.intRef.estimate - r2.intRef.estimate) < 1e-10);
  assert.ok(Math.abs(r1.intMed.estimate - r2.intMed.estimate) < 1e-10);
  assert.ok(Math.abs(r1.pie.estimate - r2.pie.estimate) < 1e-10);
  assert.ok(Math.abs(r1.totalEffect.seDelta - r2.totalEffect.seDelta) < 1e-10);
});

test('13. significant X * M interaction triggers FOURWAY_XM_INTERACTION_SIGNIFICANT warning', () => {
  const rng = makeRng(1313);
  const randn = makeNormal(rng);
  const n = 160;
  const x = Array.from({ length: n }, (_, i) => (i >= 80 ? 1 : 0));
  const m = x.map(xi => 1.2 + 0.9 * xi + 0.35 * randn());
  const y = x.map((xi, i) => 2.0 + 0.5 * xi + 0.6 * m[i] + 0.85 * xi * m[i] + 0.25 * randn());

  const res = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  assert.equal(res.interactionSignificant, true);
  assert.equal(res.warningCodes.includes(FOURWAY_INTERACTION_WARNING), true);
  assertCleanAcademicText(res.warnings[0], 'fourway:intWarning');
});

test('14. opposite-sign suppression triggers FOURWAY_SUPPRESSOR_OPPOSITE_SIGN and never reports > 100% proportion', () => {
  const rng = makeRng(1414);
  const randn = makeNormal(rng);
  const n = 150;
  const x = Array.from({ length: n }, (_, i) => (i >= 75 ? 1 : 0));
  const m = x.map(xi => 1.0 + 1.2 * xi + 0.25 * randn());
  // Direct effect is negative (-0.5), indirect effect is positive (+1.2 * 0.8 = +0.96), so TE = +0.46 and naive PAI = 208%!
  const y = x.map((xi, i) => 3.0 - 0.5 * xi + 0.8 * m[i] + 0.2 * randn());

  const res = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  assert.equal(res.suppressionDetected, true);
  assert.equal(res.proportionReportable, false);
  assert.equal(res.pai, null);
  assert.equal(res.warningCodes.includes(FOURWAY_SUPPRESSION_WARNING), true);
  assert.ok(res.rows[3][6].startsWith('幅值 '));
  assert.equal(
    /(?:100\.[1-9]|10[1-9]\.\d|1[1-9]\d\.\d|[2-9]\d{2}\.\d)%/u.test(res.markdown),
    false,
    'Must never print >100% proportion',
  );
  assertCleanAcademicText(res.interpretation, 'fourway:suppressionProse');
});

test('15. near-zero non-significant Total Effect with significant internal pathways emits FOURWAY_TOTAL_EFFECT_NEAR_ZERO', () => {
  const rng = makeRng(1515);
  const randn = makeNormal(rng);
  const n = 160;
  const x = Array.from({ length: n }, (_, i) => (i >= 80 ? 1 : 0));
  const m = x.map(xi => 1.0 + 1.0 * xi + 0.2 * randn());
  // Direct -0.80 cancels indirect +0.80 -> TE ≈ 0 (non-significant) while CDE and PIE are both highly significant!
  const y = x.map((xi, i) => 2.0 - 0.8 * xi + 0.8 * m[i] + 0.2 * randn());

  const res = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  assert.equal(res.cde.significant, true);
  assert.equal(res.pie.significant, true);
  assert.equal(res.totalEffect.significant, false);
  assert.equal(res.warningCodes.includes(FOURWAY_WEAK_TOTAL_WARNING), true);
});

test('16. HC1 and OLS Delta-method SEs are positive and finite with exact PNDE and TNIE subtotals', () => {
  const rng = makeRng(1616);
  const randn = makeNormal(rng);
  const n = 140;
  const x = Array.from({ length: n }, () => randn());
  const m = x.map(xi => 1 + 0.5 * xi + (0.3 + 0.2 * Math.abs(xi)) * randn());
  const y = x.map((xi, i) => 2 + 0.4 * xi + 0.6 * m[i] + 0.2 * xi * m[i] + 0.3 * randn());

  const hc1 = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y, seMode: 'hc1' });
  const ols = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y, seMode: 'ols' });
  assert.ok(Math.abs(hc1.pnde.estimate - (hc1.cde.estimate + hc1.intRef.estimate)) < 1e-12);
  assert.ok(Math.abs(hc1.tnie.estimate - (hc1.intMed.estimate + hc1.pie.estimate)) < 1e-12);
  assert.ok(hc1.totalEffect.seDelta > 0 && ols.totalEffect.seDelta > 0);
});

test('17. conditionalDirectSlopes and conditionalCdeCurve expose 5 quantile points for Plot #23', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const res = computeVanderWeeleFourWayDecomposition({
    predictor: table.rows.map(r => Number(r[3])),
    mediator: table.rows.map(r => Number(r[6])),
    outcome: table.rows.map(r => Number(r[9])),
  });
  assert.equal(res.conditionalDirectSlopes, res.conditionalCdeCurve);
  assert.equal(res.conditionalDirectSlopes.length, 5);
  for (let i = 1; i < 5; i += 1) {
    assert.ok(res.conditionalDirectSlopes[i].mValue >= res.conditionalDirectSlopes[i - 1].mValue);
  }
});

test('18. row-wise missingness screening excludes incomplete records without imputation', () => {
  const n = 60;
  const x = Array.from({ length: n }, (_, i) => (i === 0 ? null : i % 2));
  const m = Array.from({ length: n }, (_, i) => (i === 1 ? Number.NaN : 1 + 0.5 * (i % 2) + 0.2 * Math.sin(i)));
  const y = Array.from({ length: n }, (_, i) => (i === 2 ? undefined : 2 + (i % 2) + 0.3 * Math.cos(i)));
  const res = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  assert.equal(res.nTotal, 60);
  assert.equal(res.nValid, 57);
  assert.equal(res.excludedMissingCount, 3);
});

test('19. buildFourWayMediationBooktabs and alias match computeVanderWeeleFourWayDecomposition identically', () => {
  assert.equal(computeFourWayMediationDecomposition, computeVanderWeeleFourWayDecomposition);
  const x = Array.from({ length: 90 }, (_, i) => (i >= 45 ? 1 : 0));
  const m = x.map((xi, i) => 1 + 0.8 * xi + 0.1 * Math.sin(i));
  const y = x.map((xi, i) => 2 + 3.0 * xi + 1.5 * m[i] + 0.8 * xi * m[i] + 0.05 * Math.cos(i));
  const built = buildFourWayMediationBooktabs({ predictor: x, mediator: m, outcome: y });
  assert.equal(built.rows[6][4], '<0.0001');
  assertCleanAcademicText(built.markdown, 'fourway:markdown');
});

test('20. computeVanderWeeleFourWayDecomposition rejects invalid inputs with pure Chinese errors', () => {
  assert.throws(
    () => computeVanderWeeleFourWayDecomposition({ predictor: [1, 2], mediator: [1], outcome: [1, 2] }),
    /行数/,
  );
  assert.throws(
    () =>
      computeVanderWeeleFourWayDecomposition({
        predictor: Array.from({ length: 12 }, (_, i) => i),
        mediator: Array.from({ length: 12 }, (_, i) => i),
        outcome: Array.from({ length: 12 }, (_, i) => i),
      }),
    /最低样本量/,
  );
  assert.throws(
    () =>
      computeVanderWeeleFourWayDecomposition({
        predictor: Array.from({ length: 30 }, (_, i) => i),
        mediator: Array.from({ length: 30 }, (_, i) => i * 0.5 + Math.sin(i)),
        outcome: Array.from({ length: 30 }, (_, i) => i + Math.cos(i)),
        x0: 2,
        x1: 2,
      }),
    /不能相等/,
  );
  assert.throws(
    () =>
      computeVanderWeeleFourWayDecomposition({
        predictor: Array.from({ length: 30 }, () => 3),
        mediator: Array.from({ length: 30 }, (_, i) => i),
        outcome: Array.from({ length: 30 }, (_, i) => i),
      }),
    /方差为零/,
  );
});

test('21. computeQuickFourwayFromSurveyRows aliases support both (table) and (rows, headers) signatures', () => {
  assert.equal(computeQuickFourwayFromSurveyRows, computeQuickFourWayFromSurveyRows);
  assert.equal(computeQuickFourWayMediationFromSurveyRows, computeQuickFourWayFromSurveyRows);

  const table = buildTwentyTwoMethodSurveyFixture();
  const s1 = computeQuickFourwayFromSurveyRows(table);
  const s2 = computeQuickFourWayFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
  });
  assert.ok(s1 && s2);
  assert.equal(s1.summaryText, s2.summaryText);
  assertCleanAcademicText(s1.summaryText, 'quickFourway:summary');
  assertCleanAcademicText(s1.booktabsMarkdown, 'quickFourway:md');
  assert.equal(computeQuickFourwayFromSurveyRows([], []), null);
});

// ============================================================================
// Group C: Abadie Synthetic Control (SCM) Simplex QP & Placebo (Tests 22–36)
// ============================================================================

test('22. projectOntoUnitSimplex produces strictly non-negative weights summing to 1.0 on arbitrary vectors', () => {
  for (const vec of [
    [-5, 2, 0.5, -1],
    [0.25, 0.25, 0.25, 0.25],
    [100, -100, -50],
    [-10, -20, -5, -8],
  ]) {
    const p = projectOntoUnitSimplex(vec);
    assert.equal(p.length, vec.length);
    const sum = p.reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - 1) < 1e-12);
    for (const w of p) assert.ok(w >= 0 && w <= 1 + 1e-12);
  }
});

test('23. solveSimplexQuadraticProgram recovers exact interior convex combination weights to 6+ decimals', () => {
  const d1 = [10, 12, 15, 19];
  const d2 = [20, 23, 25, 28];
  const d3 = [8, 11, 13, 14];
  const d4 = [30, 32, 37, 41];
  const target = d1.map((v, t) => 0.6 * v + 0.4 * d2[t]);

  const solved = solveSimplexQuadraticProgram(target, [d1, d2, d3, d4]);
  assert.equal(solved.converged, true);
  assert.ok(Math.abs(solved.weights[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(solved.weights[1] - 0.4) < 1e-6);
  assert.ok(solved.weights[2] < 1e-6);
  assert.ok(solved.weights[3] < 1e-6);
});

test('24. computeSyntheticControlPlacebo recovers exact post-intervention gap and achieves rank 1 placebo p = 1/(J+1)', () => {
  // Exact 3-factor Abadie linear factor DGP across J = 9 donors and T = 7 periods (T0 = 4, T1 = 3)
  const commonFactor = [0.2, -0.3, 0.5, -0.1, 0.4, -0.2, 0.3];
  const donors = Array.from({ length: 9 }, (_, j) =>
    Array.from(
      { length: 7 },
      (__, t) => 10 + 3 * j + (1.2 + 0.2 * j) * t + (j % 3 - 1) * commonFactor[t],
    ),
  );
  // Treated unit = 0.5 * donor[2] + 0.5 * donor[5], plus +6.0 jump in post periods t = 4, 5, 6
  const treated = Array.from(
    { length: 7 },
    (_, t) => 0.5 * donors[2][t] + 0.5 * donors[5][t] + (t >= 4 ? 6.0 : 0),
  );

  const res = computeSyntheticControlPlacebo({
    treatedSeries: treated,
    donorMatrix: donors,
    prePeriodCount: 4,
    alpha: SCM_DEFAULT_PLACEBO_ALPHA,
  });

  assert.ok(Math.abs(res.attScm - 6.0) < 1e-7);
  assert.ok(res.rmspePre < 1e-7);
  assert.equal(res.placeboRank, 1);
  assert.ok(Math.abs(res.pPlacebo - 0.1) < 1e-12); // 1 / (9 + 1) = 0.10
  assert.equal(res.placeboSignificant, true);
  assert.equal(res.quasiExperimentValid, true);
  assertCleanAcademicText(res.interpretation, 'scm:interpretation');
});

test('25. treated unit is excluded from placebo donor pools so large real shocks never contaminate donor placebos', () => {
  const donors = [
    [10, 11, 13, 14, 15, 16],
    [14, 16, 17, 19, 21, 22],
    [18, 20, 22, 24, 26, 28],
    [22, 24, 27, 29, 31, 33],
  ];
  const trSmall = donors[1].map((v, t) => 0.5 * donors[0][t] + 0.5 * v + (t >= 4 ? 2.0 : 0));
  const trHuge = donors[1].map((v, t) => 0.5 * donors[0][t] + 0.5 * v + (t >= 4 ? 500.0 : 0));

  const rSmall = computeSyntheticControlPlacebo({ treatedSeries: trSmall, donorMatrix: donors, prePeriodCount: 4 });
  const rHuge = computeSyntheticControlPlacebo({ treatedSeries: trHuge, donorMatrix: donors, prePeriodCount: 4 });

  for (let j = 1; j <= 4; j += 1) {
    assert.ok(Math.abs(rSmall.placeboUnits[j].rmspePost - rHuge.placeboUnits[j].rmspePost) < 1e-12);
  }
});

test('26. treated unit above all donors triggers SCM_OUTSIDE_CONVEX_HULL while maintaining strictly non-negative weights', () => {
  const donors = [
    [10, 11, 12, 13, 14, 15],
    [12, 13, 14, 15, 16, 17],
    [14, 15, 16, 17, 18, 19],
  ];
  const treated = [25, 26, 27, 28, 32, 34]; // strictly outside convex hull in all pre-periods

  const res = computeSyntheticControlPlacebo({
    treatedSeries: treated,
    donorMatrix: donors,
    prePeriodCount: 4,
  });
  assert.equal(res.outsideConvexHull, true);
  assert.equal(res.quasiExperimentValid, false);
  assert.equal(res.warningCodes.includes(SCM_CONVEX_HULL_WARNING), true);
  for (const w of res.donorWeights) assert.ok(w >= 0 && w <= 1 + 1e-12);
});

test('27. erratic pre-intervention trajectory within donor bounds triggers SCM_POOR_PRE_TREATMENT_FIT', () => {
  const donors = [
    [5, 5, 5, 5, 5, 5, 5],
    [25, 25, 25, 25, 25, 25, 25],
    [15, 15, 15, 15, 15, 15, 15],
  ];
  // Oscillates violently between 8 and 22 inside [5, 25], while donors are flat constants -> high preNrmse!
  const treated = [8, 22, 8, 22, 15, 24, 24];

  const res = computeSyntheticControlPlacebo({
    treatedSeries: treated,
    donorMatrix: donors,
    prePeriodCount: 5,
  });
  assert.equal(res.outsideConvexHull, false);
  assert.equal(res.preFitPoor, true);
  assert.equal(res.warningCodes.includes(SCM_POOR_PRE_FIT_WARNING), true);
});

test('28. zero post-intervention shock triggers SCM_PLACEBO_RANK_NOT_SIGNIFICANT with exploratory prose', () => {
  const donors = [
    [10, 12, 14, 16, 18, 20],
    [20, 22, 24, 26, 28, 30],
    [12, 15, 17, 21, 26, 31],
    [18, 19, 21, 22, 21, 20],
  ];
  // Treated = 0.5 * d0 + 0.5 * d1 across ALL periods (zero post gap!), while d2/d3 have non-zero placebo gaps
  const treated = donors[0].map((v, t) => 0.5 * v + 0.5 * donors[1][t]);

  const res = computeSyntheticControlPlacebo({
    treatedSeries: treated,
    donorMatrix: donors,
    prePeriodCount: 4,
  });
  assert.equal(res.placeboSignificant, false);
  assert.equal(res.warningCodes.includes(SCM_PLACEBO_INSIGNIFICANT_WARNING), true);
  assert.ok(res.interpretation.includes('探索性对比参考'));
});

test('29. donor column permutation invariance preserves syntheticSeries, attScm and pPlacebo identically', () => {
  const d0 = [10, 12, 15, 18, 20, 22];
  const d1 = [18, 21, 23, 27, 30, 33];
  const d2 = [13, 14, 17, 19, 22, 24];
  const d3 = [24, 26, 29, 31, 35, 38];
  const tr = [14, 16.5, 19, 22.5, 29, 32];

  const rA = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: [d0, d1, d2, d3], prePeriodCount: 4 });
  const rB = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: [d3, d2, d0, d1], prePeriodCount: 4 });

  assert.ok(Math.abs(rA.attScm - rB.attScm) < 1e-9);
  assert.ok(Math.abs(rA.rmspePre - rB.rmspePre) < 1e-9);
  assert.equal(rA.placeboRank, rB.placeboRank);
  assert.equal(rA.pPlacebo, rB.pPlacebo);
});

test('30. trajectory and placeboUnits expose valid Plot #24 fields', () => {
  const d0 = [10, 12, 14, 16, 18, 20];
  const d1 = [20, 22, 24, 26, 28, 30];
  const d2 = [14, 16, 19, 21, 23, 25];
  const tr = [15, 17, 19, 21, 27, 29];
  const res = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: [d0, d1, d2], prePeriodCount: 4 });

  assert.equal(res.trajectory, res.trajectoryRows);
  assert.equal(res.trajectory.length, 6);
  assert.equal(res.placeboUnits.length, 4);
  assert.equal(res.placeboUnits[0].isTreated, true);
});

test('31. effectiveDonorCount satisfies 1 <= effectiveDonorCount <= J', () => {
  const d0 = [10, 12, 14, 16, 18, 20];
  const d1 = [20, 22, 24, 26, 28, 30];
  const d2 = [15, 17, 19, 21, 23, 25];
  const tr = [15, 17, 19, 21, 26, 28];
  const res = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: [d0, d1, d2], prePeriodCount: 4 });
  assert.ok(res.effectiveDonorCount >= 1 - 1e-12 && res.effectiveDonorCount <= 3 + 1e-12);
});

test('32. extractBalancedPanelFromSurveyRows aggregates multi-respondent cells and honors treatedUnit & interventionTime', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const panel = extractBalancedPanelFromSurveyRows(table.rows, 0, 2, 9, {
    treatedUnit: '中心试点区',
    interventionTime: 5,
  });
  assert.equal(panel.treatedUnitLabel, '中心试点区');
  assert.equal(panel.donorMatrix.length, 4);
  assert.equal(panel.periodValues.length, 6);
  assert.equal(panel.prePeriodCount, 4);
  assert.equal(panel.nValidRows, 180);
});

test('33. extractBalancedPanelFromSurveyRows rejects insufficient periods, units or unknown treatedUnit cleanly', () => {
  const shortRows = [
    ['A', '1', '10'],
    ['B', '2', '12'],
  ];
  assert.throws(() => extractBalancedPanelFromSurveyRows(shortRows, 0, 1, 2), /5 个完整观测时期/);

  const table = buildTwentyTwoMethodSurveyFixture();
  assert.throws(
    () => extractBalancedPanelFromSurveyRows(table.rows, 0, 2, 9, { treatedUnit: '不存在的片区' }),
    /不在完整平衡面板/,
  );
  assert.throws(
    () => extractBalancedPanelFromSurveyRows(table.rows, 0, 2, 9, { interventionTime: 1 }),
    /切分后需满足/,
  );
});

test('34. buildSyntheticControlBooktabs matches computeSyntheticControlPlacebo identically', () => {
  const donors = [
    [10, 12, 14, 16, 18, 20],
    [20, 22, 24, 26, 28, 30],
    [14, 17, 19, 22, 24, 27],
  ];
  const tr = [15, 17, 19, 21, 28, 31];
  const a = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: donors, prePeriodCount: 4 });
  const b = buildSyntheticControlBooktabs({ treatedSeries: tr, donorMatrix: donors, prePeriodCount: 4 });
  assert.equal(a.attScm, b.attScm);
  assert.equal(a.markdown, b.markdown);
  assertCleanAcademicText(b.markdown, 'scm:markdown');
});

test('35. computeSyntheticControlPlacebo rejects malformed panel dimensions and missing values with pure Chinese errors', () => {
  assert.throws(
    () =>
      computeSyntheticControlPlacebo({
        treatedSeries: [1, 2, 3, 4],
        donorMatrix: [
          [1, 2, 3, 4],
          [2, 3, 4, 5],
          [3, 4, 5, 6],
        ],
        prePeriodCount: 2,
      }),
    /至少包含 3 期/,
  );
  assert.throws(
    () =>
      computeSyntheticControlPlacebo({
        treatedSeries: [1, 2, 3, 4, 5],
        donorMatrix: [
          [1, 2, 3, 4, 5],
          [2, 3, 4, 5, 6],
        ],
        prePeriodCount: 3,
      }),
    /3 至 80 个/,
  );
  assert.throws(
    () =>
      computeSyntheticControlPlacebo({
        treatedSeries: [1, 2, Number.NaN, 4, 5],
        donorMatrix: [
          [1, 2, 3, 4, 5],
          [2, 3, 4, 5, 6],
          [3, 4, 5, 6, 7],
        ],
        prePeriodCount: 3,
      }),
    /缺失/,
  );
});

test('36. location-shift invariance of SCM: adding +100 to all unit series preserves donorWeights and attScm identically', () => {
  const donors = [
    [10, 12, 15, 19, 22, 25],
    [20, 23, 25, 28, 31, 34],
    [8, 11, 13, 14, 16, 17],
    [30, 32, 37, 41, 45, 49],
  ];
  const tr = [14, 16.4, 19, 22.6, 29, 32];

  const r1 = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: donors, prePeriodCount: 4 });
  const r2 = computeSyntheticControlPlacebo({
    treatedSeries: tr.map(v => v + 100),
    donorMatrix: donors.map(dj => dj.map(v => v + 100)),
    prePeriodCount: 4,
  });

  assert.ok(Math.abs(r1.attScm - r2.attScm) < 1e-8);
  assert.ok(Math.abs(r1.rmspePre - r2.rmspePre) < 1e-8);
  assert.equal(r1.placeboRank, r2.placeboRank);
});

// ============================================================================
// Group D: grand-finals-insert.ts Full 22-Method Bridge & OMML (Tests 37–44)
// ============================================================================

test('37. fourway_mediation_decomposition routes to drivers.model and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'fourway_mediation_decomposition',
      predictorCol: 3,
      mediatorCol: 6,
      outcomeCol: 9,
      covariateCols: [18],
    },
    table,
    { name: '二十二模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'fourway_mediation_decomposition');
  assert.equal(run.snapshotMethod, 'fourway-decomposition');
  assert.equal(run.node, 'drivers.model');
  assert.equal(insert.node, 'drivers.model');
  assert.equal(run.writing.table.rows.length, 7);
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('38. synthetic_control_placebo (SurveyTable panel columns) routes to compare.tests and verifies SHA-256', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'synthetic_control_placebo',
      unitCol: 0,
      timeCol: 2,
      outcomeCol: 9,
      treatedUnit: '中心试点区',
      interventionTime: 5,
    },
    table,
    { name: '二十二模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'synthetic_control_placebo');
  assert.equal(run.snapshotMethod, 'synthetic-control');
  assert.equal(run.node, 'compare.tests');
  assert.equal(insert.node, 'compare.tests');
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('39. synthetic_control_placebo (explicit series mode) routes to compare.tests and verifies SHA-256', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const { run, snapshot } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'synthetic_control_placebo',
      unitCol: 0,
      timeCol: 2,
      outcomeCol: 9,
      treatedSeries: [12, 14, 16, 18, 24, 27],
      donorMatrix: [
        [10, 12, 14, 16, 18, 20],
        [14, 16, 18, 20, 22, 24],
        [8, 10, 12, 14, 16, 18],
      ],
      prePeriodCount: 4,
      treatedUnitLabel: '示范社区食堂',
    },
    table,
    { name: '二十二模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.snapshotMethod, 'synthetic-control');
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
});

test('40. runGrandFinalsMethod returns pure Chinese refused messages on invalid Four-Way and SCM specs', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const dupFw = runGrandFinalsMethod(
    { method: 'fourway_mediation_decomposition', predictorCol: 3, mediatorCol: 3, outcomeCol: 9 },
    table,
  );
  assert.equal('refused' in dupFw, true);
  assertCleanAcademicText(dupFw.refused, 'refused:dupFw');

  const dupScm = runGrandFinalsMethod(
    { method: 'synthetic_control_placebo', unitCol: 0, timeCol: 0, outcomeCol: 9 },
    table,
  );
  assert.equal('refused' in dupScm, true);
  assertCleanAcademicText(dupScm.refused, 'refused:dupScm');
});

test('41. simulated source flag appends honest simulation warning into ResultSnapshot for Four-Way and SCM', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const bFw = await computeAndBuildGrandFinalsBundle(
    { method: 'fourway_mediation_decomposition', predictorCol: 3, mediatorCol: 6, outcomeCol: 9 },
    table,
    { name: '模拟测试.csv', hash: VALID_HEX_HASH, simulated: true },
  );
  assert.equal(parseResultSnapshot(bFw.snapshot).classification, 'simulated');

  const bScm = await computeAndBuildGrandFinalsBundle(
    { method: 'synthetic_control_placebo', unitCol: 0, timeCol: 2, outcomeCol: 9 },
    table,
    { name: '模拟测试.csv', hash: VALID_HEX_HASH, simulated: true },
  );
  assert.equal(parseResultSnapshot(bScm.snapshot).classification, 'simulated');
});

test('42. 100% of display formulas across ALL 22 Grand-Finals methods convert cleanly to Word OMML XML and pass verifyResearchQuality', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 13, dysfunctionalCol: 14 }] },
    { method: 'fsqca', outcomeCol: 9, conditionCols: [3, 4, 6] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 6, outcomeCol: 9, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    { method: 'post_stratify', stratumCol: 16, yearbookTargets: { 男: 48, 女: 52 } },
    { method: 'moderation', predictorCol: 3, moderatorCol: 6, outcomeCol: 9 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 9, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 9, policyPeriod: 4 },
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
    { method: 'fourway_mediation_decomposition', predictorCol: 3, mediatorCol: 6, outcomeCol: 9 },
    { method: 'synthetic_control_placebo', unitCol: 0, timeCol: 2, outcomeCol: 9, treatedUnit: '中心试点区' },
  ];
  assert.equal(specs.length, 22);

  let docA = parseEditorContent(createEditorContent());
  let docB = parseEditorContent(createEditorContent());
  let docC = parseEditorContent(createEditorContent());

  for (let i = 0; i < specs.length; i += 1) {
    const bundle = await computeAndBuildGrandFinalsBundle(specs[i], table, {
      name: '二十二模大满贯实测.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of bundle.run.writing.formulas) {
      assert.equal(texProblem(tex), null, `${specs[i].method} formula problem: ${tex}`);
      const omml = texToOmml(tex);
      assert.ok(omml.includes('<m:r>') || omml.includes('<m:f>'));
    }
    if (i < 8) docA = applyReportInsert(docA, bundle.insert).content;
    else if (i < 15) docB = applyReportInsert(docB, bundle.insert).content;
    else docC = applyReportInsert(docC, bundle.insert).content;
  }

  const totalSnapshots =
    (docA.quality?.results.length ?? 0) +
    (docB.quality?.results.length ?? 0) +
    (docC.quality?.results.length ?? 0);
  assert.equal(totalSnapshots, 22);
  await verifyResearchQuality(docA.quality);
  await verifyResearchQuality(docB.quality);
  await verifyResearchQuality(docC.quality);
});

test('43. custom reference levels and ols mode propagate cleanly through Four-Way bundle builder', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const { run } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'fourway_mediation_decomposition',
      predictorCol: 3,
      mediatorCol: 6,
      outcomeCol: 9,
      x0: 2.0,
      x1: 5.0,
      mStar: 4.0,
      seMode: 'ols',
    },
    table,
    { name: '二十二模实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(run.writing.table.note.includes('OLS'));
  assert.ok(run.writing.table.note.includes('x_0 = 2.000'));
});

test('44. all generated Four-Way and SCM prose, captions, notes and cells pass strict academic purity check', async () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  for (const spec of [
    { method: 'fourway_mediation_decomposition', predictorCol: 3, mediatorCol: 6, outcomeCol: 9 },
    { method: 'synthetic_control_placebo', unitCol: 0, timeCol: 2, outcomeCol: 9 },
  ]) {
    const { run } = await computeAndBuildGrandFinalsBundle(spec, table, {
      name: '二十二模实测.csv',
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
// Group E: GrandFinalsMethodsPanel.tsx 22-Method Interactive VM Tests (Tests 45–54)
// ============================================================================

test('45. GrandFinalsMethodsPanel VM mount exposes all 22 method radios including Four-Way and SCM', () => {
  const vmInst = mountPanelInVm();
  const radios = walkVm(vmInst.tree).filter(n => n.props?.role === 'radio');
  assert.ok(radios.length >= 22);
  const allLabels = radios.map(vmText).join(' | ');
  assert.ok(allLabels.includes('VanderWeele 四向中介'));
  assert.ok(allLabels.includes('合成控制法（SCM）'));
  vmInst.unmount();
});

test('46. GrandFinalsMethodsPanel interactive fourway_mediation_decomposition computes and writes into drivers.model', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('VanderWeele 四向中介'))
    .props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解核心自变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解中介变量列')
    .props.onChange({ target: { value: '6' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解结果变量列')
    .props.onChange({ target: { value: '9' } });

  const covCheck = walkVm(vmInst.tree).find(
    n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('四向分解协变量 '),
  );
  covCheck.props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('受控直接效应'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'drivers.model');
  vmInst.unmount();
});

test('47. GrandFinalsMethodsPanel fourway_mediation_decomposition supports switching seMode to ols', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('VanderWeele 四向中介'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解核心自变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解中介变量列')
    .props.onChange({ target: { value: '6' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解标准误模式')
    .props.onChange({ target: { value: 'ols' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(vmText(vmInst.tree).includes('OLS 协方差矩阵'));
  vmInst.unmount();
});

test('48. GrandFinalsMethodsPanel interactive synthetic_control_placebo selects unit/time/outcome and writes into compare.tests', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('合成控制法（SCM）'))
    .props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制单元标识列')
    .props.onChange({ target: { value: '0' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制观测时期列')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制结果指标列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '试点干预单元')
    .props.onChange({ target: { value: '中心试点区' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '政策介入起始期')
    .props.onChange({ target: { value: '5' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('中心试点区'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'compare.tests');
  vmInst.unmount();
});

test('49. GrandFinalsMethodsPanel refuses missing or duplicate columns in fourway_mediation_decomposition', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('VanderWeele 四向中介'))
    .props.onClick();

  const computeBtn = () =>
    walkVm(vmInst.tree).find(n => n.type === 'button' && vmText(n).includes('计算特种方法'));
  computeBtn().props.onClick();
  let alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assertCleanAcademicText(vmText(alertNode), 'alert:missingFw');

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解核心自变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解中介变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解结果变量列')
    .props.onChange({ target: { value: '9' } });
  computeBtn().props.onClick();
  alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('互不相同'));
  vmInst.unmount();
});

test('50. GrandFinalsMethodsPanel refuses missing or duplicate columns in synthetic_control_placebo', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('合成控制法（SCM）'))
    .props.onClick();

  const computeBtn = () =>
    walkVm(vmInst.tree).find(n => n.type === 'button' && vmText(n).includes('计算特种方法'));
  computeBtn().props.onClick();
  let alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assertCleanAcademicText(vmText(alertNode), 'alert:missingScm');

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制单元标识列')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制观测时期列')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制结果指标列')
    .props.onChange({ target: { value: '9' } });
  computeBtn().props.onClick();
  alertNode = walkVm(vmInst.tree).find(n => n.props?.role === 'alert');
  assert.ok(vmText(alertNode).includes('互不相同'));
  vmInst.unmount();
});

test('51. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on fourway_mediation_decomposition', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const seenCalls = [];
  const vmInst = mountPanelInVm({
    table,
    prepare: (all, scaled) => {
      seenCalls.push({ all, scaled });
      return {
        table,
        problems: [],
        reverse: [{ column: 6, min: 1, max: 7, name: '平台制度信任度题1' }],
        scope: ['已纳入正式受访者有效记录'],
      };
    },
  });

  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('VanderWeele 四向中介'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解核心自变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解中介变量列')
    .props.onChange({ target: { value: '6' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解结果变量列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0].scaled, [3, 6, 9]);
  vmInst.unmount();
});

test('52. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on synthetic_control_placebo', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const seenCalls = [];
  const vmInst = mountPanelInVm({
    table,
    prepare: (all, scaled) => {
      seenCalls.push({ all, scaled });
      return {
        table,
        problems: [],
        reverse: [{ column: 9, min: 1, max: 25, name: '助餐网点综合效用分' }],
        scope: ['已纳入多轮追踪完整片区'],
      };
    },
  });

  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('合成控制法（SCM）'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制单元标识列')
    .props.onChange({ target: { value: '0' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制观测时期列')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制结果指标列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0].scaled, [9]);
  vmInst.unmount();
});

test('53. GrandFinalsMethodsPanel invalidates stale preview when SCM treatedUnit changes', () => {
  const vmInst = mountPanelInVm({ onReportInsert: () => {} });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('合成控制法（SCM）'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制单元标识列')
    .props.onChange({ target: { value: '0' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制观测时期列')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '合成控制结果指标列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'));

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '试点干预单元')
    .props.onChange({ target: { value: '城东片区' } });
  assert.equal(
    walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'),
    false,
  );
  vmInst.unmount();
});

test('54. unmounting GrandFinalsMethodsPanel while Four-Way grandFinalsInsert is pending suppresses late callback', async () => {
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
    .find(n => n.props?.role === 'radio' && vmText(n).includes('VanderWeele 四向中介'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解核心自变量列')
    .props.onChange({ target: { value: '3' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解中介变量列')
    .props.onChange({ target: { value: '6' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '四向分解结果变量列')
    .props.onChange({ target: { value: '9' } });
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
// Group F: Mathematical Invariants & Self-Audit Gate (Tests 55–60)
// ============================================================================

test('55. outcome scale equivariance of Four-Way Decomposition: Y -> 4*Y scales all 4 components and SEs by 4 while preserving PAI and p-values', () => {
  const rng = makeRng(5500);
  const randn = makeNormal(rng);
  const n = 120;
  const x = Array.from({ length: n }, (_, i) => (i >= 60 ? 1 : 0));
  const m = x.map(xi => 1.5 + 0.8 * xi + 0.3 * randn());
  const y = x.map((xi, i) => 2.0 + 0.9 * xi + 0.7 * m[i] + 0.4 * xi * m[i] + 0.3 * randn());

  const r1 = computeVanderWeeleFourWayDecomposition({ predictor: x, mediator: m, outcome: y });
  const r4 = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y.map(v => 4 * v),
  });

  assert.ok(Math.abs(r4.cde.estimate - 4 * r1.cde.estimate) < 1e-10);
  assert.ok(Math.abs(r4.intRef.estimate - 4 * r1.intRef.estimate) < 1e-10);
  assert.ok(Math.abs(r4.intMed.estimate - 4 * r1.intMed.estimate) < 1e-10);
  assert.ok(Math.abs(r4.pie.estimate - 4 * r1.pie.estimate) < 1e-10);
  assert.ok(Math.abs(r4.totalEffect.seDelta - 4 * r1.totalEffect.seDelta) < 1e-10);
  assert.ok(Math.abs(r4.totalEffect.pValue - r1.totalEffect.pValue) < 1e-12);
  if (r1.pai !== null && r4.pai !== null) {
    assert.ok(Math.abs(r4.pai - r1.pai) < 1e-12);
  }
});

test('56. mediator translation invariance: shifting M and mStar by +10 preserves CDE, INT_ref, INT_med, PIE and TE identically', () => {
  const rng = makeRng(5600);
  const randn = makeNormal(rng);
  const n = 120;
  const x = Array.from({ length: n }, (_, i) => (i >= 60 ? 1 : 0));
  const m = x.map(xi => 1.0 + 0.7 * xi + 0.35 * randn());
  const y = x.map((xi, i) => 3.0 + 0.6 * xi + 0.5 * m[i] + 0.3 * xi * m[i] + 0.25 * randn());

  const r1 = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
    mStar: 1.2,
  });
  const r2 = computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m.map(v => v + 10),
    outcome: y,
    mStar: 11.2,
  });

  assert.ok(Math.abs(r1.cde.estimate - r2.cde.estimate) < 1e-10);
  assert.ok(Math.abs(r1.intRef.estimate - r2.intRef.estimate) < 1e-10);
  assert.ok(Math.abs(r1.intMed.estimate - r2.intMed.estimate) < 1e-10);
  assert.ok(Math.abs(r1.pie.estimate - r2.pie.estimate) < 1e-10);
  assert.ok(Math.abs(r1.totalEffect.estimate - r2.totalEffect.estimate) < 1e-10);
});

test('57. positive scale equivariance of SCM: multiplying all series by 2.5 scales attScm by 2.5 while preserving rmspeRatio and pPlacebo', () => {
  const donors = [
    [10, 12, 15, 19, 22, 25],
    [20, 23, 25, 28, 31, 34],
    [8, 11, 13, 14, 16, 17],
    [30, 32, 37, 41, 45, 49],
  ];
  const tr = [14, 16.4, 19, 22.6, 29, 32];

  const r1 = computeSyntheticControlPlacebo({ treatedSeries: tr, donorMatrix: donors, prePeriodCount: 4 });
  const rS = computeSyntheticControlPlacebo({
    treatedSeries: tr.map(v => 2.5 * v),
    donorMatrix: donors.map(dj => dj.map(v => 2.5 * v)),
    prePeriodCount: 4,
  });

  assert.ok(Math.abs(rS.attScm - 2.5 * r1.attScm) < 1e-7);
  assert.equal(rS.placeboRank, r1.placeboRank);
  assert.equal(rS.pPlacebo, r1.pPlacebo);
});

test('58. convex hull envelope theorem of SCM: donorMin <= syntheticOutcome <= donorMax at every period', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const panel = extractBalancedPanelFromSurveyRows(table.rows, 0, 2, 9);
  const res = computeSyntheticControlPlacebo({
    treatedSeries: panel.treatedSeries,
    donorMatrix: panel.donorMatrix,
    prePeriodCount: panel.prePeriodCount,
  });

  for (const pt of res.trajectory) {
    assert.ok(pt.syntheticOutcome >= pt.donorMin - 1e-9);
    assert.ok(pt.syntheticOutcome <= pt.donorMax + 1e-9);
  }
});

test('59. computeQuickFourwayFromSurveyRows honors explicit predictorCol, mediatorCol, outcomeCol and seMode = ols', () => {
  const table = buildTwentyTwoMethodSurveyFixture();
  const s = computeQuickFourwayFromSurveyRows(table, {
    predictorCol: 3,
    mediatorCol: 6,
    outcomeCol: 9,
    covariateCols: [18],
    seMode: 'ols',
  });
  assert.ok(s);
  assert.equal(s.predictorCol, 3);
  assert.equal(s.mediatorCol, 6);
  assert.equal(s.outcomeCol, 9);
  assert.equal(s.fourWay.seMode, 'ols');
  assert.equal(s.covariateCols.includes(15), false);
});

test('60. CI-FE-55 self-check confirms >= 56 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-55 test file must use pure LF');
  const testBlocks = (selfSrc.match(/^\s*test\s*\(/gmu) || []).length;
  assert.ok(testBlocks >= 56, `Expected >= 56 runtime tests, found ${testBlocks}`);
  assert.equal(/\btest\.(?:only|skip|todo)\s*\(/u.test(selfSrc), false, 'Zero focus/skip traps allowed');
});
