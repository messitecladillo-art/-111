/**
 * CI-FE-51: 多重假设检验 Benjamini–Hochberg FDR q 值校正与质性定量 1:1 混合方法三角互证永久门禁
 * （Grand-Finals 18-Method Multiplicity FDR Control & Mixed-Methods Triangulation Permanent Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：fdr-and-triangulation-weaver.ts 运行时仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重型依赖，全部纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零违禁工程词；
 * 3. Benjamini–Hochberg FDR 与 Holm–Bonferroni 精度：覆盖教科书基准序列、并列 p 值稳定破平局与等值约束、
 *    阶梯上升/下降单调截断、Storey π̂_0(λ=0.5) [0.05, 1.00] 有界估计、成对相关假设族与 QualityPanel 速览；
 * 4. 质性三级编码 × 定量实证路径 1:1 三角互证精度：覆盖双编码员 Cohen's κ、理论饱和度核验、三档收敛等级、
 *    Questionnaire 构念自动提取、独立附录幂等生成与预审完备度药丸核验；
 * 5. 满配 18 类总决赛方法一键入稿、Word OOXML 公式直转与 GrandFinalsMethodsPanel.tsx 交互式选列验证。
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
  FDR_ALL_NULL_RETAINED_NOTICE,
  FDR_DEFAULT_ALPHA,
  FDR_DEFAULT_STOREY_LAMBDA,
  FDR_FALSE_POSITIVE_FILTERED_WARNING,
  FDR_HIGH_TRUE_NULL_SHARE_NOTICE,
  FDR_PI0_BOUNDS,
  MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  MIXED_TRIANGULATION_APPENDIX_TITLE,
  TRIANGULATION_APPENDIX_SECTION_ID,
  TRIANGULATION_APPENDIX_TITLE,
  TRIANGULATION_DIVERGENCE_WARNING,
  TRIANGULATION_LOW_KAPPA_WARNING,
  TRIANGULATION_UNSATURATED_WARNING,
  auditFdrAndTriangulationReadiness,
  buildMixedMethodsTriangulationBooktabs,
  buildMixedTriangulationAppendixFromContent,
  buildMultiHypothesisFdrBooktabs,
  buildStudyTriangulationMatrix,
  classifyTriangulationConcordance,
  computeBhAndHolmAdjustedValues,
  computeCohensKappaFromRatings,
  computeMixedMethodsTriangulation,
  computeMultiHypothesisFdrControl,
  computePairwiseCorrelationFdrFromColumns,
  computeQuickFdrFromSurveyRows,
  upsertMixedTriangulationAppendix,
} from '../lib/fdr-and-triangulation-weaver.ts';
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
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'fdr-and-triangulation-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'e'.repeat(64);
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

function makeRng(seed = 202642) {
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

function buildEighteenMethodSurveyFixture() {
  const rng = makeRng(2026042);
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
      0.82 * c11 +
      0.58 * c21 +
      1.60 * treat +
      1.10 * treat * post +
      0.30 * spatialEffect +
      0.45 * randn()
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
  const table = extraProps.table ?? buildEighteenMethodSurveyFixture();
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
    sourceName: '十八模全栈演练表.csv',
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

test('1. fdr-and-triangulation-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'fdr-and-triangulation-weaver.ts must use pure LF');
  const sf = ts.createSourceFile(
    'fdr-and-triangulation-weaver.ts',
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
  assert.equal(valueImports.includes('./fdr-and-triangulation-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 18 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 18);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 18).map(m => [m.id, m.node, m.snapshotMethod]),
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
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('4. grandFinalsColumns separates all vs Likert-scaled columns accurately for fdr_multiplicity_control and mixed_methods_triangulation', () => {
  assert.deepEqual(
    grandFinalsColumns({
      method: 'fdr_multiplicity_control',
      variableCols: [3, 4, 6, 9],
    }),
    { all: [3, 4, 6, 9], scaled: [3, 4, 6, 9] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [
        { qualitativeDirection: 'positive', predictorCol: 3 },
        { qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    }),
    { all: [9, 3, 6], scaled: [9, 3, 6] },
  );
});

test('5. AST error & refusal literal audit across fdr-and-triangulation-weaver.ts and grand-finals-insert.ts', () => {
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
    assert.ok(checked >= 12, `Expected >= 12 checked error/refused sites in ${path.basename(fp)}, got ${checked}`);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit across 18 methods', () => {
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
  assert.ok(buttons >= 8);
  assert.ok(controls >= 35);
});

test("7. computeBhAndHolmAdjustedValues & computeCohensKappaFromRatings satisfy exact q_BH <= p_Holm <= Bonferroni and κ identities", () => {
  assert.equal(FDR_DEFAULT_ALPHA, 0.05);
  assert.equal(FDR_DEFAULT_STOREY_LAMBDA, 0.5);
  assert.deepEqual(FDR_PI0_BOUNDS, [0.05, 1.0]);

  const pVals = [0.04, 0.002, 0.25, 0.015, 0.72, 0.008];
  const adj = computeBhAndHolmAdjustedValues(pVals);
  for (let i = 0; i < pVals.length; i++) {
    assert.ok(adj.qValuesBh[i] <= adj.pValuesHolm[i] + 1e-12);
    assert.ok(adj.pValuesHolm[i] <= adj.pValuesBonferroni[i] + 1e-12);
  }

  const perfect = computeCohensKappaFromRatings(
    ['A1', 'A2', 'A3', 'A1', 'A2', 'A3'],
    ['A1', 'A2', 'A3', 'A1', 'A2', 'A3'],
  );
  assert.ok(Math.abs(perfect.kappa - 1.0) < 1e-12);

  // Hand-calculated 2x2 table: (A,A)=4, (A,B)=1, (B,A)=1, (B,B)=4 => n=10, p_o=0.8, p_e=0.5*0.5+0.5*0.5=0.5 => κ = 0.3/0.5 = 0.60
  const k60 = computeCohensKappaFromRatings(
    ['A', 'A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'B'],
    ['A', 'A', 'A', 'A', 'B', 'A', 'B', 'B', 'B', 'B'],
  );
  assert.ok(Math.abs(k60.kappa - 0.6) < 1e-12);
});

// ============================================================================
// Group B: Benjamini–Hochberg FDR, Holm–Bonferroni & Storey π̂_0 (Tests 8–22)
// ============================================================================

test('8. computeMultiHypothesisFdrControl matches Benjamini & Hochberg (1995, JRSS-B) 15-study benchmark exactly', () => {
  // Classic Benjamini & Hochberg (1995) Table 1 15 p-values:
  // At α = 0.05, largest i with p_(i) <= (i/15)*0.05 is i = 4 (p_(4) = 0.0095 <= 4/15 * 0.05 = 0.01333)
  const bh1995 = [
    0.0001, 0.0004, 0.0019, 0.0095, 0.0201,
    0.0278, 0.0298, 0.0344, 0.0459, 0.3240,
    0.4262, 0.5719, 0.6528, 0.7590, 1.0000,
  ];
  const res = computeMultiHypothesisFdrControl({
    hypotheses: bh1995.map((p, idx) => ({ label: `实验组比较 ${idx + 1}`, pValue: p, effectSize: 0.35 })),
    alpha: 0.05,
  });

  assert.equal(res.m, 15);
  assert.equal(res.naiveSignificantCount, 9);
  assert.equal(res.fdrSignificantCount, 4);
  assert.equal(res.bhLargestRejectedRank, 4);
  assert.equal(res.falsePositiveFilteredCount, 5);
  assert.ok(res.warningCodes.includes(FDR_FALSE_POSITIVE_FILTERED_WARNING));
  assertCleanAcademicText(res.markdown, 'bh1995:markdown');
  assertCleanAcademicText(res.nonCausalInterpretation, 'bh1995:interpretation');
});

test('9. tied p-values receive bit-for-bit identical q_BH and identical p_Holm regardless of input position', () => {
  const pVals = [0.50, 0.02, 0.005, 0.02, 0.02];
  const adj = computeBhAndHolmAdjustedValues(pVals);

  // Indices 1, 3, 4 all have p = 0.02 (ranks 2, 3, 4 out of m = 5):
  // q_BH = min((5/4)*0.02, 0.50) = 0.025 for all three!
  // p_Holm = max((5-1+1)*0.005=0.025, (5-2+1)*0.02=0.08) = 0.08 for all three!
  assert.ok(Math.abs(adj.qValuesBh[1] - 0.025) < 1e-12);
  assert.equal(adj.qValuesBh[1], adj.qValuesBh[3]);
  assert.equal(adj.qValuesBh[3], adj.qValuesBh[4]);

  assert.ok(Math.abs(adj.pValuesHolm[1] - 0.08) < 1e-12);
  assert.equal(adj.pValuesHolm[1], adj.pValuesHolm[3]);
  assert.equal(adj.pValuesHolm[3], adj.pValuesHolm[4]);
});

test('10. step-up backward minimum enforces strict non-decreasing q_BH across sorted ranks', () => {
  // m = 4: p = [0.01, 0.038, 0.040, 0.80]
  // raw (m/r)*p: r=1 -> 0.04; r=2 -> 0.076; r=3 -> (4/3)*0.04 = 0.053333; r=4 -> 0.80
  // backward min pulls r=2 down from 0.076 to 0.053333!
  const adj = computeBhAndHolmAdjustedValues([0.01, 0.038, 0.040, 0.80]);
  assert.ok(Math.abs(adj.qValuesBh[1] - (4 / 3) * 0.04) < 1e-12);
  assert.ok(Math.abs(adj.qValuesBh[2] - (4 / 3) * 0.04) < 1e-12);
  assert.ok(adj.qValuesBh[0] <= adj.qValuesBh[1]);
});

test('11. step-down forward maximum enforces strict non-decreasing p_Holm across sorted ranks', () => {
  // m = 4: p = [0.02, 0.021, 0.022, 0.50]
  // raw (m-r+1)*p: r=1 -> 4*0.02 = 0.08; r=2 -> 3*0.021 = 0.063; r=3 -> 2*0.022 = 0.044
  // forward max holds r=2 and r=3 at 0.08!
  const adj = computeBhAndHolmAdjustedValues([0.02, 0.021, 0.022, 0.50]);
  assert.ok(Math.abs(adj.pValuesHolm[0] - 0.08) < 1e-12);
  assert.ok(Math.abs(adj.pValuesHolm[1] - 0.08) < 1e-12);
  assert.ok(Math.abs(adj.pValuesHolm[2] - 0.08) < 1e-12);
});

test('12. all-null family emits FDR_ALL_NULL_RETAINED_NOTICE and FDR_HIGH_PI0_NULL_PROPORTION cleanly', () => {
  const nullP = [0.18, 0.34, 0.55, 0.62, 0.74, 0.83, 0.91, 0.96];
  const res = computeMultiHypothesisFdrControl({
    hypotheses: nullP.map((p, i) => ({ label: `零假设对 ${i + 1}`, pValue: p })),
  });

  assert.equal(res.fdrSignificantCount, 0);
  assert.equal(res.pi0Hat, 1.0);
  assert.ok(res.warningCodes.includes(FDR_ALL_NULL_RETAINED_NOTICE));
  assert.ok(res.warningCodes.includes(FDR_HIGH_TRUE_NULL_SHARE_NOTICE));
});

test('13. Storey π̂_0(λ=0.5) clamps cleanly at lower bound 0.05 when all p <= 0.5 and upper bound 1.00 when > 50% exceed 0.5', () => {
  const allStrong = computeBhAndHolmAdjustedValues([0.0001, 0.0002, 0.001, 0.004, 0.01, 0.02]);
  assert.equal(allStrong.pi0Raw, 0);
  assert.equal(allStrong.pi0Hat, 0.05);

  const mostlyLarge = computeBhAndHolmAdjustedValues([0.60, 0.70, 0.80, 0.90, 0.95, 0.12]);
  assert.ok(mostlyLarge.pi0Raw > 1.0);
  assert.equal(mostlyLarge.pi0Hat, 1.0);
});

test('14. stepUpVolcanoPoints exposes exact BH/Bonferroni critical lines and finite negLog10QBh for volcano plotting', () => {
  const res = computeMultiHypothesisFdrControl({
    hypotheses: [
      { label: '路径1', pValue: 0, effectSize: 0.62 },
      { label: '路径2', pValue: 0.012, effectSize: 0.31 },
      { label: '路径3', pValue: 0.24, effectSize: -0.09 },
    ],
    alpha: 0.05,
  });

  assert.equal(res.stepUpVolcanoPoints.length, 3);
  assert.equal(res.stepUpVolcanoPoints[0].negLog10QBh, 12);
  assert.ok(Math.abs(res.stepUpVolcanoPoints[1].bhCriticalThreshold - (2 / 3) * 0.05) < 1e-12);
  assert.ok(Math.abs(res.stepUpVolcanoPoints[0].bonferroniThreshold - 0.05 / 3) < 1e-12);
});

test('15. extreme tiny p-values format strictly as <0.0001 in cells with zero p=0.000 anywhere', () => {
  const res = computeMultiHypothesisFdrControl({
    hypotheses: [
      { label: '超显著路径甲', pValue: 1e-11, effectSize: 0.55 },
      { label: '超显著路径乙', pValue: 2e-9, effectSize: 0.48 },
    ],
  });
  assert.equal(res.resultsByRank[0].pFormatted, '<0.0001');
  assert.equal(res.resultsByRank[0].qFormattedBh, '<0.0001');
  assertCleanAcademicText(res.markdown, 'tinyP:markdown');
});

test('16. computePairwiseCorrelationFdrFromColumns generates C(5,2)=10 hypotheses on complete cases without imputation', () => {
  const rng = makeRng(4016);
  const randn = makeNormal(rng);
  const n = 90;
  const z = Array.from({ length: n }, () => randn());
  const c1 = z.map(v => 0.85 * v + 0.3 * randn());
  const c2 = z.map(v => 0.80 * v + 0.4 * randn());
  const c3 = z.map(v => -0.75 * v + 0.4 * randn());
  const c4 = Array.from({ length: n }, () => randn());
  const c5 = Array.from({ length: n }, () => randn());

  // Append 2 incomplete rows
  const colsDirty = [
    [...c1, null, 1.0],
    [...c2, 0.5, undefined],
    [...c3, 0.2, 0.3],
    [...c4, 0.1, 0.2],
    [...c5, 0.4, NaN],
  ];

  const out = computePairwiseCorrelationFdrFromColumns(colsDirty, ['指标A', '指标B', '指标C', '噪声D', '噪声E']);
  assert.equal(out.n, 90);
  assert.equal(out.excludedCount, 2);
  assert.equal(out.fdr.m, 10);
  assert.ok(out.fdr.fdrSignificantCount >= 3);
});

test('17. computeMultiHypothesisFdrControl and computePairwiseCorrelationFdrFromColumns reject invalid inputs cleanly', () => {
  assert.throws(() => computeMultiHypothesisFdrControl({ hypotheses: [{ label: '单条', pValue: 0.02 }] }), /至少须传入 2 项/);
  assert.throws(
    () =>
      computeMultiHypothesisFdrControl({
        hypotheses: [
          { label: '甲', pValue: -0.1 },
          { label: '乙', pValue: 0.2 },
        ],
      }),
    /原始 p 值无效/,
  );
  assert.throws(
    () =>
      computeMultiHypothesisFdrControl({
        hypotheses: [
          { label: '甲', pValue: 0.01 },
          { label: '乙', pValue: 0.02 },
        ],
        alpha: 0.5,
      }),
    /显著性水平/,
  );
  assert.throws(
    () => computePairwiseCorrelationFdrFromColumns([[1, 2, 3], [2, 3, 4]]),
    /3 至 15 个/,
  );
  assert.throws(
    () =>
      computePairwiseCorrelationFdrFromColumns([
        new Array(20).fill(5),
        Array.from({ length: 20 }, (_, i) => i),
        Array.from({ length: 20 }, (_, i) => i * 2),
      ]),
    /无取值变异/,
  );
});

test('18. buildMultiHypothesisFdrBooktabs is deterministically identical to computeMultiHypothesisFdrControl', () => {
  const input = {
    hypotheses: [
      { label: '路径一', pValue: 0.002, effectSize: 0.42 },
      { label: '路径二', pValue: 0.031, effectSize: 0.21 },
      { label: '路径三', pValue: 0.45, effectSize: 0.05 },
    ],
  };
  const a = computeMultiHypothesisFdrControl(input);
  const b = buildMultiHypothesisFdrBooktabs(input);
  assert.deepEqual(a, b);
  assert.ok(a.latexBooktabs.includes('\\toprule'));
});

test('19. computeQuickFdrFromSurveyRows auto-selects scale columns (m >= 6) and formats strip badges cleanly', () => {
  const table = buildEighteenMethodSurveyFixture();
  const quick = computeQuickFdrFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    missingCodes: ['-99', '-98'],
  });

  assert.ok(quick !== null);
  assert.ok(quick.m >= 6);
  assert.ok(quick.naiveVsBhBadgeText.includes('BH FDR q < 0.05'));
  assert.ok(quick.pi0BadgeText.includes('Storey'));
  assertCleanAcademicText(quick.summaryText, 'quickFdr:summary');
});

test('20. computeQuickFdrFromSurveyRows honors explicit selectedCols and returns null gracefully on tiny tables', () => {
  const table = buildEighteenMethodSurveyFixture();
  const explicit = computeQuickFdrFromSurveyRows(table.rows, table.headers, {
    selectedCols: [3, 4, 6, 9],
    alpha: 0.01,
  });
  assert.ok(explicit !== null);
  assert.equal(explicit.m, 6);
  assert.equal(explicit.fdr.alpha, 0.01);

  assert.equal(computeQuickFdrFromSurveyRows([], ['a', 'b', 'c']), null);
  assert.equal(
    computeQuickFdrFromSurveyRows(
      Array.from({ length: 8 }, () => ['1', '2', '3']),
      ['a', 'b', 'c'],
    ),
    null,
  );
});

// ============================================================================
// Group C: Qualitative 3-Level Coding x Quantitative Triangulation (Tests 21–35)
// ============================================================================

test('21. classifyTriangulationConcordance separates strong_convergence, boundary_complementary and divergent_followup accurately', () => {
  const strong = classifyTriangulationConcordance('positive', 0.34, 0.0002, 0.0008, 0.05);
  assert.equal(strong.concordanceCode, 'strong_convergence');
  assert.equal(strong.concordanceLabel, '强收敛互证');

  const comp = classifyTriangulationConcordance('negative', -0.14, 0.032, 0.078, 0.05);
  assert.equal(comp.concordanceCode, 'boundary_complementary');
  assert.equal(comp.concordanceLabel, '边界互补修正');

  const flipped = classifyTriangulationConcordance('positive', -0.29, 0.001, 0.003, 0.05);
  assert.equal(flipped.concordanceCode, 'divergent_followup');
  assert.equal(flipped.directionMatched, false);

  const nullEff = classifyTriangulationConcordance('positive', 0.02, 0.68, 0.82, 0.05);
  assert.equal(nullEff.concordanceCode, 'divergent_followup');
});

test('22. computeMixedMethodsTriangulation passes 100% concordance when κ >= 0.75, saturated, and paths align', () => {
  const res = computeMixedMethodsTriangulation({
    selectiveCoreTheme: '老年助餐信任—便捷双轮驱动机制',
    outcomeConstructName: '持续就餐意愿',
    cohensKappa: 0.86,
    saturationHoldoutCount: 3,
    saturationNewCodes: 0,
    links: [
      {
        axialCode: 'A1',
        openCodesSummary: '刷脸核销快、离家步行五分钟内',
        axialCategory: '空间与结算便捷感知',
        interviewMentionCount: 16,
        interviewTotalCount: 18,
        qualitativeDirection: 'positive',
        constructName: '服务流程便捷度',
        quantEffect: 0.41,
        effectMetric: 'beta',
        tStat: 6.92,
        pValue: 0.00001,
      },
      {
        axialCode: 'A2',
        openCodesSummary: '菜单油盐公示透明、补贴账单清楚',
        axialCategory: '膳食与补贴信息透明',
        interviewMentionCount: 15,
        interviewTotalCount: 18,
        qualitativeDirection: 'positive',
        constructName: '制度信息透明度',
        quantEffect: 0.33,
        effectMetric: 'beta',
        tStat: 5.14,
        pValue: 0.00008,
      },
      {
        axialCode: 'A3',
        openCodesSummary: '高峰期排队等候久削弱复购意愿',
        axialCategory: '排队拥挤履约阻力',
        interviewMentionCount: 12,
        interviewTotalCount: 18,
        qualitativeDirection: 'negative',
        constructName: '候餐拥挤感知',
        quantEffect: -0.24,
        effectMetric: 'beta',
        tStat: -3.65,
        pValue: 0.0004,
      },
    ],
  });

  assert.equal(res.strongConvergenceCount, 3);
  assert.equal(res.concordanceRate, 1.0);
  assert.equal(res.kappaPassed, true);
  assert.equal(res.theoreticalSaturationPassed, true);
  assert.equal(res.triangulationPassed, true);
  assert.equal(res.warningCodes.length, 0);
  assertCleanAcademicText(res.markdown, 'tri:markdown');
  assertCleanAcademicText(res.nonCausalInterpretation, 'tri:interpretation');
});

test('23. computeMixedMethodsTriangulation computes exact Cohen κ directly from coderARatings and coderBRatings', () => {
  const res = computeMixedMethodsTriangulation({
    coderARatings: ['A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A1', 'A2', 'A3', 'A1'],
    coderBRatings: ['A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A1', 'A2', 'A3', 'A2'],
    links: [
      { axialCategory: '便捷性', qualitativeDirection: 'positive', constructName: '便捷感知', quantEffect: 0.35, pValue: 0.001 },
      { axialCategory: '信任感', qualitativeDirection: 'positive', constructName: '信任感知', quantEffect: 0.28, pValue: 0.004 },
    ],
  });

  assert.ok(res.cohensKappa > 0.8 && res.cohensKappa < 1.0);
  assert.equal(res.kappaPassed, true);
});

test('24. computeMixedMethodsTriangulation flags TRIANGULATION_COHENS_KAPPA_BELOW_075 when κ < 0.75', () => {
  const res = computeMixedMethodsTriangulation({
    cohensKappa: 0.62,
    links: [
      { axialCategory: '范畴1', qualitativeDirection: 'positive', constructName: '构念1', quantEffect: 0.32, pValue: 0.001 },
      { axialCategory: '范畴2', qualitativeDirection: 'positive', constructName: '构念2', quantEffect: 0.29, pValue: 0.002 },
    ],
  });

  assert.equal(res.kappaPassed, false);
  assert.equal(res.triangulationPassed, false);
  assert.ok(res.warningCodes.includes(TRIANGULATION_LOW_KAPPA_WARNING));
});

test('25. computeMixedMethodsTriangulation flags TRIANGULATION_THEORETICAL_UNSATURATED when saturationNewCodes > 0', () => {
  const res = computeMixedMethodsTriangulation({
    cohensKappa: 0.85,
    saturationHoldoutCount: 3,
    saturationNewCodes: 2,
    links: [
      { axialCategory: '范畴1', qualitativeDirection: 'positive', constructName: '构念1', quantEffect: 0.32, pValue: 0.001 },
      { axialCategory: '范畴2', qualitativeDirection: 'positive', constructName: '构念2', quantEffect: 0.29, pValue: 0.002 },
    ],
  });

  assert.equal(res.theoreticalSaturationPassed, false);
  assert.equal(res.triangulationPassed, false);
  assert.ok(res.warningCodes.includes(TRIANGULATION_UNSATURATED_WARNING));
});

test('26. computeMixedMethodsTriangulation flags TRIANGULATION_QUAL_QUANT_DIVERGENCE on sign contradiction', () => {
  const res = computeMixedMethodsTriangulation({
    cohensKappa: 0.88,
    links: [
      { axialCategory: '价格补贴吸引', qualitativeDirection: 'positive', constructName: '补贴敏感度', quantEffect: 0.38, pValue: 0.0005 },
      { axialCategory: '社交陪伴动机', qualitativeDirection: 'positive', constructName: '社交拼桌偏好', quantEffect: -0.21, pValue: 0.008 },
    ],
  });

  assert.equal(res.divergentFollowupCount, 1);
  assert.equal(res.concordanceRate, 0.5);
  assert.equal(res.triangulationPassed, false);
  assert.ok(res.warningCodes.includes(TRIANGULATION_DIVERGENCE_WARNING));
});

test('27. computeMixedMethodsTriangulation and computeCohensKappaFromRatings reject malformed inputs with pure Chinese errors', () => {
  assert.throws(
    () =>
      computeMixedMethodsTriangulation({
        links: [{ axialCategory: '仅一条', qualitativeDirection: 'positive', constructName: '构念', quantEffect: 0.3, pValue: 0.01 }],
      }),
    /2 至 20 条/,
  );
  assert.throws(
    () => computeCohensKappaFromRatings(['A', 'B'], ['A', 'B']),
    /至少包含 5 条/,
  );
  assert.throws(
    () => computeCohensKappaFromRatings(['A', 'A', 'A', 'A', 'A'], ['A', 'A', 'A', 'A', 'A']),
    /不足 2 类/,
  );
});

test('28. buildMixedMethodsTriangulationBooktabs matches computeMixedMethodsTriangulation identically', () => {
  const inp = {
    links: [
      { axialCategory: '范畴甲', qualitativeDirection: 'positive', constructName: '构念甲', quantEffect: 0.31, pValue: 0.001 },
      { axialCategory: '范畴乙', qualitativeDirection: 'negative', constructName: '构念乙', quantEffect: -0.25, pValue: 0.004 },
    ],
  };
  assert.deepEqual(computeMixedMethodsTriangulation(inp), buildMixedMethodsTriangulationBooktabs(inp));
});

test('29. buildStudyTriangulationMatrix extracts q.construct from Likert Questionnaire items and skips attention checks', () => {
  const doc = parseEditorContent(createEditorContent());
  const mockDesign = {
    schema: 'questionnaire-design/v1',
    classification: 'proposed',
    title: '非遗街区文旅消费体验调查',
    objective: '探究游客重游驱动因素',
    population: '街区游客',
    geography: '华东历史文化街区',
    period: '2026年10月',
    recruitment: '线下拦截抽样',
    introduction: '您好，本问卷匿名作答。',
    pilotNotes: '预调查 n = 45',
    questions: [
      {
        id: 'q1',
        variable: 'exp_auth',
        text: '非遗技艺展示具有原真性',
        type: 'likert',
        required: true,
        purpose: 'research',
        researchQuestion: '原真性影响',
        construct: '文化原真感知',
        analysis: 'association',
        decisionUse: '展陈升级',
        source: '文献改编',
        choices: [],
        min: 1,
        max: 5,
        minLabel: '非常不同意',
        maxLabel: '非常同意',
        reverse: false,
        condition: null,
      },
      {
        id: 'q2',
        variable: 'att_trap',
        text: '本题为注意力核验题请直接选择4',
        type: 'likert',
        required: true,
        purpose: 'screening',
        researchQuestion: '',
        construct: '注意力核验题',
        analysis: 'routing',
        decisionUse: '清洗',
        source: '',
        choices: [],
        min: 1,
        max: 5,
        minLabel: '1',
        maxLabel: '5',
        reverse: false,
        condition: null,
      },
      {
        id: 'q3',
        variable: 'exp_price',
        text: '文创商品定价合理透明',
        type: 'likert',
        required: true,
        purpose: 'research',
        researchQuestion: '价值感知',
        construct: '价格公允感知',
        analysis: 'association',
        decisionUse: '定价规范',
        source: '深访提炼',
        choices: [],
        min: 1,
        max: 5,
        minLabel: '非常不同意',
        maxLabel: '非常同意',
        reverse: false,
        condition: null,
      },
    ],
  };

  const tri = buildStudyTriangulationMatrix(doc, mockDesign);
  const names = tri.evaluatedLinks.map(l => l.constructName);
  assert.equal(names.includes('文化原真感知'), true);
  assert.equal(names.includes('价格公允感知'), true);
  assert.equal(names.some(n => n.includes('注意力')), false);
});

test('30. buildMixedTriangulationAppendixFromContent and upsertMixedTriangulationAppendix mount appendix idempotently', () => {
  assert.equal(MIXED_TRIANGULATION_APPENDIX_SECTION_ID, TRIANGULATION_APPENDIX_SECTION_ID);
  assert.equal(MIXED_TRIANGULATION_APPENDIX_TITLE, TRIANGULATION_APPENDIX_TITLE);

  const doc0 = parseEditorContent(createEditorContent());
  const built = buildMixedTriangulationAppendixFromContent(doc0);
  assert.equal(built.appendixSection.id, 'appendix-mixed-methods-triangulation');
  assertCleanAcademicText(built.markdown, 'appendix:markdown');

  const doc1 = upsertMixedTriangulationAppendix(doc0);
  const count1 = doc1.report.filter(s => s.id === TRIANGULATION_APPENDIX_SECTION_ID).length;
  assert.equal(count1, 1);

  const doc2 = upsertMixedTriangulationAppendix(doc1, null, { cohensKappa: 0.89 });
  const count2 = doc2.report.filter(s => s.id === TRIANGULATION_APPENDIX_SECTION_ID).length;
  assert.equal(count2, 1);
  assert.ok(
    doc2.report
      .find(s => s.id === TRIANGULATION_APPENDIX_SECTION_ID)
      .body.includes("Cohen's κ = 0.890"),
  );
});

test('31. auditFdrAndTriangulationReadiness detects unadjusted dense p-values and decoupled qualitative prose', () => {
  const emptyAudit = auditFdrAndTriangulationReadiness(null);
  assert.equal(emptyAudit.overallReady, true);

  const unadjustedDense =
    '相关性检验显示路径1 p = 0.012，路径2 p = 0.024，路径3 p = 0.031，路径4 p = 0.041，路径5 p = 0.018，路径6 p = 0.044；前期开展半结构化访谈与开放式编码分析。';
  const badAudit = auditFdrAndTriangulationReadiness(unadjustedDense);
  assert.equal(badAudit.fdrReady, false);
  assert.equal(badAudit.triangulationReady, false);
  assert.equal(badAudit.overallReady, false);

  const compliantText = `${unadjustedDense} 经 Benjamini–Hochberg FDR 控制（q_BH < 0.05），并建立双人编码一致性 Cohen's κ = 0.85 与理论饱和三角互证矩阵。`;
  const goodAudit = auditFdrAndTriangulationReadiness(compliantText);
  assert.equal(goodAudit.fdrReady, true);
  assert.equal(goodAudit.triangulationReady, true);
  assert.equal(goodAudit.overallReady, true);
});

// ============================================================================
// Group D: grand-finals-insert.ts Full 18-Method Bridge & OMML (Tests 32–38)
// ============================================================================

test('32. fdr_multiplicity_control (SurveyTable columns) routes to compare.tests and verifies SHA-256', async () => {
  const table = buildEighteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'fdr_multiplicity_control',
      variableCols: [3, 4, 6, 9],
    },
    table,
    { name: '十八模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'fdr_multiplicity_control');
  assert.equal(run.snapshotMethod, 'fdr-multiplicity');
  assert.equal(run.node, 'compare.tests');
  assert.equal(insert.node, 'compare.tests');
  assert.equal(run.writing.table.rows.length, 7); // 6 pairs + 1 summary row
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('33. fdr_multiplicity_control (explicit hypotheses mode) routes to compare.tests and verifies SHA-256', async () => {
  const table = buildEighteenMethodSurveyFixture();
  const { run, snapshot } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'fdr_multiplicity_control',
      variableCols: [],
      hypotheses: [
        { label: '假设A', pValue: 0.001, effectSize: 0.41 },
        { label: '假设B', pValue: 0.018, effectSize: 0.27 },
        { label: '假设C', pValue: 0.044, effectSize: 0.15 },
      ],
    },
    table,
    { name: '十八模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.snapshotMethod, 'fdr-multiplicity');
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
});

test('34. mixed_methods_triangulation routes to data.testing and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildEighteenMethodSurveyFixture();
  const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      cohensKappa: 0.86,
      links: [
        { axialCategory: '服务响应敏捷性', qualitativeDirection: 'positive', predictorCol: 3 },
        { axialCategory: '平台制度可靠感', qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    },
    table,
    { name: '十八模总决赛实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );

  assert.equal(run.method, 'mixed_methods_triangulation');
  assert.equal(run.snapshotMethod, 'mixed-triangulation');
  assert.equal(run.node, 'data.testing');
  assert.equal(insert.node, 'data.testing');
  assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);

  const applied = applyReportInsert(parseEditorContent(createEditorContent()), insert);
  await verifyResearchQuality(applied.content.quality);
});

test('35. runGrandFinalsMethod returns pure Chinese refused messages on invalid FDR and Triangulation specs', async () => {
  const table = buildEighteenMethodSurveyFixture();

  const rTooFewCols = runGrandFinalsMethod(
    { method: 'fdr_multiplicity_control', variableCols: [3, 4] },
    table,
  );
  assert.equal('refused' in rTooFewCols, true);
  assertCleanAcademicText(rTooFewCols.refused, 'refused:fdrCols');

  const rTooFewLinks = runGrandFinalsMethod(
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [{ qualitativeDirection: 'positive', predictorCol: 3 }],
    },
    table,
  );
  assert.equal('refused' in rTooFewLinks, true);
  assertCleanAcademicText(rTooFewLinks.refused, 'refused:triLinks');

  await assert.rejects(
    () =>
      computeAndBuildGrandFinalsBundle(
        { method: 'fdr_multiplicity_control', variableCols: [3] },
        table,
        { name: 'test.csv', hash: VALID_HEX_HASH, simulated: false },
      ),
    /3 至 15 个/,
  );
});

test('36. simulated source flag appends simulation honesty warning into ResultSnapshot for FDR and Triangulation', async () => {
  const table = buildEighteenMethodSurveyFixture();
  for (const spec of [
    { method: 'fdr_multiplicity_control', variableCols: [3, 4, 6, 9] },
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [
        { qualitativeDirection: 'positive', predictorCol: 3 },
        { qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    },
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

test('37. 100% of display formulas across ALL 18 Grand-Finals methods convert cleanly to Word OMML XML and pass verifyResearchQuality', async () => {
  const tbl = buildEighteenMethodSurveyFixture();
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
    { method: 'fdr_multiplicity_control', variableCols: [3, 4, 6, 9] },
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [
        { qualitativeDirection: 'positive', predictorCol: 3 },
        { qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    },
  ];

  assert.equal(specs.length, 18);
  let formulaCount = 0;
  let docA = parseEditorContent(createEditorContent());
  let docB = parseEditorContent(createEditorContent());

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const { run, snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '十八模全满贯实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of run.writing.formulas) {
      formulaCount++;
      assert.equal(texProblem(tex, true), null, `Formula failed OMML precheck (${spec.method}): ${tex}`);
      assert.match(texToOmml(tex, true), /^<m:oMath>[\s\S]+<\/m:oMath>$/u);
    }
    assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
    if (i < 9) {
      docA = applyReportInsert(docA, insert).content;
    } else {
      docB = applyReportInsert(docB, insert).content;
    }
  }

  assert.ok(formulaCount >= 29);
  assert.equal((docA.quality?.results.length ?? 0) + (docB.quality?.results.length ?? 0), 18);
  await verifyResearchQuality(docA.quality);
  await verifyResearchQuality(docB.quality);
  const allBodies = [...docA.report, ...docB.report].map(s => s.body).join('\n');
  assert.equal(allBodies.includes('@'), false);
});

// ============================================================================
// Group E: GrandFinalsMethodsPanel.tsx 18-Method VM Interactive Guards (Tests 38–53)
// ============================================================================

test('38. GrandFinalsMethodsPanel VM mount exposes all 18 method radios including FDR and Mixed Triangulation', () => {
  const screen = mountPanelInVm();
  const radios = walkVm(screen.tree).filter(n => n.type === 'button' && n.props?.role === 'radio');
  assert.ok(radios.length >= 18);
  const titles = radios.map(r => vmText(r));
  assert.ok(titles.some(t => t.includes('多重检验 Benjamini–Hochberg FDR 与 Holm 校正')));
  assert.ok(titles.some(t => t.includes('质性三级编码 × 定量实证路径三角互证')));
  screen.unmount();
});

test('39. GrandFinalsMethodsPanel interactive fdr_multiplicity_control selects 4 variables, computes q_BH, and writes into compare.tests', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('多重检验 Benjamini–Hochberg FDR 与 Holm 校正'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('FDR 检验变量 服务响应及时度题1').props.onChange();
  findCtrl('FDR 检验变量 服务响应及时度题2').props.onChange();
  findCtrl('FDR 检验变量 平台制度信任度题1').props.onChange();
  findCtrl('FDR 检验变量 助餐网点综合效用分').props.onChange();
  findCtrl('族系显著性控制水平 α').props.onChange({ target: { value: '0.05' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('BH 校正 q_BH 值'));
  assert.ok(previewText.includes('族系汇总（共 m = 6 项检验）'));

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '写进报告');
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'compare.tests');

  const lockedBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n) === '已写进报告');
  assert.ok(lockedBtn && lockedBtn.props.disabled === true);
  screen.unmount();
});

test('40. GrandFinalsMethodsPanel interactive mixed_methods_triangulation configures 2 links + κ and writes into data.testing', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('质性三级编码 × 定量实证路径三角互证'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );

  findCtrl('三角互证定量结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('第 1 条质性主轴范畴名称').props.onChange({ target: { value: '即时响应敏捷感知' } });
  findCtrl('第 1 条深访质性作用极性').props.onChange({ target: { value: 'positive' } });
  findCtrl('第 1 条对应量表构念列').props.onChange({ target: { value: '3' } });

  findCtrl('第 2 条质性主轴范畴名称').props.onChange({ target: { value: '制度保障可信感知' } });
  findCtrl('第 2 条对应量表构念列').props.onChange({ target: { value: '6' } });
  findCtrl('双人独立编码一致性').props.onChange({ target: { value: '0.87' } });
  findCtrl('预留饱和检验访谈新析出范畴数').props.onChange({ target: { value: '0' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const previewText = vmText(screen.tree);
  assert.ok(previewText.includes('即时响应敏捷感知'));
  assert.ok(previewText.includes("Cohen's κ = 0.870"));

  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'data.testing');
  screen.unmount();
});

test('41. GrandFinalsMethodsPanel mixed_methods_triangulation supports adding up to 6 links and removing links dynamically', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('质性三级编码 × 定量实证路径三角互证'),
    )
    .props.onClick();

  for (let k = 0; k < 4; k++) {
    walkVm(screen.tree)
      .find(n => n.type === 'button' && vmText(n) === '新增一条构念互证链路')
      .props.onClick();
  }
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '新增一条构念互证链路'),
    false,
  );

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '移除第 6 条互证链路')
    .props.onClick();
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'button' && vmText(n) === '新增一条构念互证链路'),
    true,
  );
  screen.unmount();
});

test('42. GrandFinalsMethodsPanel refuses incomplete FDR selection (< 3 variables) with pure Chinese alert', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('多重检验 Benjamini–Hochberg FDR 与 Holm 校正'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('FDR 检验变量 服务响应及时度题1').props.onChange();
  findCtrl('FDR 检验变量 服务响应及时度题2').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  const alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('至少勾选 3 个'));
  assertCleanAcademicText(vmText(alertNode), 'alert:fdrMin3');
  screen.unmount();
});

test('43. GrandFinalsMethodsPanel refuses missing outcome or duplicate predictor in mixed_methods_triangulation', () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('质性三级编码 × 定量实证路径三角互证'),
    )
    .props.onClick();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  let alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('核心定量结果变量列'));

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('三角互证定量结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('第 1 条对应量表构念列').props.onChange({ target: { value: '3' } });
  findCtrl('第 2 条对应量表构念列').props.onChange({ target: { value: '3' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  alertNode = walkVm(screen.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode && vmText(alertNode).includes('互不重复'));
  assertCleanAcademicText(vmText(alertNode), 'alert:triDup');
  screen.unmount();
});

test('44. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on fdr_multiplicity_control', () => {
  const tbl = buildEighteenMethodSurveyFixture();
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
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('多重检验 Benjamini–Hochberg FDR 与 Holm 校正'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('FDR 检验变量 服务响应及时度题1').props.onChange();
  findCtrl('FDR 检验变量 服务响应及时度题2').props.onChange();
  findCtrl('FDR 检验变量 平台制度信任度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  assert.ok(vmText(screen.tree).includes('已按问卷反向计分'));
  screen.unmount();
});

test('45. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on mixed_methods_triangulation', () => {
  const tbl = buildEighteenMethodSurveyFixture();
  const screen = mountPanelInVm({
    table: tbl,
    prepare: (_all, scaled) => ({
      table: tbl,
      problems: [],
      reverse: scaled.includes(6)
        ? [{ column: 6, min: 1, max: 7, name: '平台制度信任度题1' }]
        : [],
    }),
  });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('质性三级编码 × 定量实证路径三角互证'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('三角互证定量结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('第 1 条对应量表构念列').props.onChange({ target: { value: '3' } });
  findCtrl('第 2 条对应量表构念列').props.onChange({ target: { value: '6' } });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();

  assert.ok(vmText(screen.tree).includes('已按问卷反向计分'));
  screen.unmount();
});

test('46. GrandFinalsMethodsPanel invalidates stale preview when FDR α changes and unlocks write on recompute', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(
      n =>
        n.type === 'button' &&
        n.props?.role === 'radio' &&
        vmText(n).includes('多重检验 Benjamini–Hochberg FDR 与 Holm 校正'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('FDR 检验变量 服务响应及时度题1').props.onChange();
  findCtrl('FDR 检验变量 服务响应及时度题2').props.onChange();
  findCtrl('FDR 检验变量 平台制度信任度题1').props.onChange();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '计算特种方法')
    .props.onClick();
  await walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);

  findCtrl('族系显著性控制水平 α').props.onChange({ target: { value: '0.01' } });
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

test('47. unmounting GrandFinalsMethodsPanel while triangulation grandFinalsInsert is pending suppresses late callback', async () => {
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
        vmText(n).includes('质性三级编码 × 定量实证路径三角互证'),
    )
    .props.onClick();

  const findCtrl = label =>
    walkVm(screen.tree).find(
      n => (n.type === 'select' || n.type === 'input') && n.props?.['aria-label'] === label,
    );
  findCtrl('三角互证定量结果变量列').props.onChange({ target: { value: '9' } });
  findCtrl('第 1 条对应量表构念列').props.onChange({ target: { value: '3' } });
  findCtrl('第 2 条对应量表构念列').props.onChange({ target: { value: '6' } });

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

test('48. permutation invariance of BH q-values: shuffling input hypothesis order preserves per-id qValueBh and pValueHolm identically', () => {
  const base = [
    { id: 'H1', label: '假设1', pValue: 0.004 },
    { id: 'H2', label: '假设2', pValue: 0.019 },
    { id: 'H3', label: '假设3', pValue: 0.037 },
    { id: 'H4', label: '假设4', pValue: 0.120 },
    { id: 'H5', label: '假设5', pValue: 0.640 },
    { id: 'H6', label: '假设6', pValue: 0.019 },
  ];
  const shuffled = [base[4], base[2], base[5], base[0], base[3], base[1]];

  const r1 = computeMultiHypothesisFdrControl({ hypotheses: base });
  const r2 = computeMultiHypothesisFdrControl({ hypotheses: shuffled });

  for (const h of base) {
    const a = r1.resultsInInputOrder.find(x => x.id === h.id);
    const b = r2.resultsInInputOrder.find(x => x.id === h.id);
    assert.ok(a && b);
    assert.ok(Math.abs(a.qValueBh - b.qValueBh) < 1e-12);
    assert.ok(Math.abs(a.pValueHolm - b.pValueHolm) < 1e-12);
  }
});

test('49. Bonferroni rejection subset is always contained in Holm rejection subset, which is contained in BH-FDR subset', () => {
  const rng = makeRng(4049);
  const hyps = Array.from({ length: 24 }, (_, i) => ({
    label: `随机假设_${i + 1}`,
    pValue: i < 8 ? 0.0005 * (i + 1) * (0.5 + rng()) : rng(),
  }));
  const res = computeMultiHypothesisFdrControl({ hypotheses: hyps, alpha: 0.05 });

  for (const r of res.resultsInInputOrder) {
    if (r.rejectedBonferroni) assert.equal(r.rejectedHolm, true);
    if (r.rejectedHolm) assert.equal(r.rejectedBh, true);
    if (r.rejectedBh) assert.equal(r.rejectedNaive, true);
  }
});

test('50. boundary_complementary classification triggers when direction aligns and effect >= 0.08 despite q_BH >= 0.05', () => {
  const res = computeMixedMethodsTriangulation({
    cohensKappa: 0.82,
    links: [
      { axialCategory: '强核心因素', qualitativeDirection: 'positive', constructName: '核心感知', quantEffect: 0.42, pValue: 0.0001 },
      { axialCategory: '弱情境因素A', qualitativeDirection: 'positive', constructName: '情境感知A', quantEffect: 0.11, pValue: 0.042 },
      { axialCategory: '弱情境因素B', qualitativeDirection: 'positive', constructName: '情境感知B', quantEffect: 0.09, pValue: 0.085 },
      { axialCategory: '噪音项', qualitativeDirection: 'positive', constructName: '无关感知', quantEffect: 0.01, pValue: 0.88 },
    ],
  });

  assert.equal(res.evaluatedLinks[0].concordanceCode, 'strong_convergence');
  assert.equal(res.evaluatedLinks[1].concordanceCode, 'boundary_complementary');
  assert.equal(res.evaluatedLinks[2].concordanceCode, 'boundary_complementary');
  assert.equal(res.evaluatedLinks[3].concordanceCode, 'divergent_followup');
  assert.equal(res.concordanceRate, 0.75);
});

test('51. auditFdrAndTriangulationReadiness recognizes structured fdr-multiplicity and mixed-triangulation ResultSnapshots', async () => {
  const tbl = buildEighteenMethodSurveyFixture();
  let doc = parseEditorContent(createEditorContent());
  doc.report[0].body =
    '本章汇报 p = 0.001，p = 0.002，p = 0.010，p = 0.015，p = 0.022，p = 0.031，并结合前期半结构化访谈与开放式编码。';

  assert.equal(auditFdrAndTriangulationReadiness(doc).overallReady, false);

  const bFdr = await computeAndBuildGrandFinalsBundle(
    { method: 'fdr_multiplicity_control', variableCols: [3, 4, 6, 9] },
    tbl,
    { name: '实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  doc = applyReportInsert(doc, bFdr.insert).content;

  const bTri = await computeAndBuildGrandFinalsBundle(
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 9,
      links: [
        { qualitativeDirection: 'positive', predictorCol: 3 },
        { qualitativeDirection: 'positive', predictorCol: 6 },
      ],
    },
    tbl,
    { name: '实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  doc = applyReportInsert(doc, bTri.insert).content;

  const auditAfter = auditFdrAndTriangulationReadiness(doc);
  assert.equal(auditAfter.fdrReady, true);
  assert.equal(auditAfter.triangulationReady, true);
  assert.equal(auditAfter.overallReady, true);
});

test('52. negative correlation in SurveyTable mixed_methods_triangulation matches negative qualitativeDirection as strong_convergence', () => {
  const rng = makeRng(4052);
  const randn = makeNormal(rng);
  const lines = ['pain_x,joy_x,outcome_y'];
  for (let i = 0; i < 90; i++) {
    const px = 4 + randn();
    const jx = 4 + randn();
    const y = 20 - 1.5 * px + 1.4 * jx + 0.5 * randn();
    lines.push(`${px.toFixed(3)},${jx.toFixed(3)},${y.toFixed(3)}`);
  }
  const tbl = parseSurveyCsv(lines.join('\n'));
  const run = runGrandFinalsMethod(
    {
      method: 'mixed_methods_triangulation',
      outcomeCol: 2,
      links: [
        { axialCategory: '排队摩擦痛点', qualitativeDirection: 'negative', predictorCol: 0 },
        { axialCategory: '服务温暖体验', qualitativeDirection: 'positive', predictorCol: 1 },
      ],
    },
    tbl,
  );
  assert.equal('refused' in run, false);
  const strongMetric = run.metrics.find(m => m.label === '强收敛互证维度数');
  assert.equal(strongMetric?.value, 2);
});

test('53. explicit qValueBh override in TriangulationLinkInput is respected without recomputation drift', () => {
  const res = computeMixedMethodsTriangulation({
    links: [
      {
        axialCategory: '范畴1',
        qualitativeDirection: 'positive',
        constructName: '构念1',
        quantEffect: 0.25,
        pValue: 0.01,
        qValueBh: 0.08, // explicitly above 0.05 -> boundary_complementary instead of strong_convergence!
      },
      {
        axialCategory: '范畴2',
        qualitativeDirection: 'positive',
        constructName: '构念2',
        quantEffect: 0.35,
        pValue: 0.001,
        qValueBh: 0.004,
      },
    ],
  });
  assert.equal(res.evaluatedLinks[0].qValueBh, 0.08);
  assert.equal(res.evaluatedLinks[0].concordanceCode, 'boundary_complementary');
  assert.equal(res.evaluatedLinks[1].concordanceCode, 'strong_convergence');
});

test('54. CI-FE-51 self-check confirms >= 52 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-51 must use pure LF');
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
  assert.ok(testCalls >= 52, `Expected >= 52 test(...) blocks in CI-FE-51, got ${testCalls}`);
  assert.equal(traps, 0, 'Zero .only / .skip / .todo traps allowed');
});
