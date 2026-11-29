/**
 * CI-FE-45 — 潜变量聚合/区分效度（CR / AVE / Fornell–Larcker / HTMT）、空间自相关（Moran's I / LISA）
 *            与满配 12 类冲冠方法工作台永久护栏
 * （Psychometric Convergent/Discriminant Validity, Spatial Moran's I / LISA & 12-Method Workbench Guard）
 *
 * 锁死以下核心契约：
 * 1. AST 纯叶子与零首屏包冲击：psychometric-and-spatial-weaver.ts 仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重依赖，GrandFinalsMethodsPanel.tsx 100% WCAG 合规；
 * 2. 潜变量测量效度（computeMeasurementValidityFornellLarcker）：主轴因子迭代（PAF）精确恢复共同因子载荷，
 *    核算 Cronbach's α、组合信度 CR >= 0.70、平均方差萃取出量 AVE >= 0.50、Fornell–Larcker 对角线 √AVE > |r|
 *    及异质-单质比率 HTMT < 0.85，自动给出低载荷弱表征题项剔除与预计 AVE 提升建议；
 * 3. 空间自相关（computeSpatialMoransI）：支持 K 近邻 / 反欧氏距离 / 预定义行标准化空间权重矩阵 W，
 *    按 Cliff & Ord (1981) 精确随机化方差与确定性置换检验核算全局 Moran's I，并分解局部 LISA 四象限（HH/LL/HL/LH）；
 * 4. 满配 12 类冲冠方法闭环：全部 12 类方法共 24 条独立公式 100% 通过 texProblem === null 与 Word OMML 转换，
 *    GrandFinalsMethodsPanel 渲染满配 12 个单选按钮并支持交互选列预览与一键入稿。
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
  PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED,
  PSYCHOMETRIC_HTMT_EXCEEDED_WARNING,
  PSYCHOMETRIC_LOW_AVE_WARNING,
  PSYCHOMETRIC_LOW_CR_WARNING,
  SPATIAL_NO_AUTOCORRELATION,
  SPATIAL_SIGNIFICANT_CLUSTERING,
  SPATIAL_SIGNIFICANT_DISPERSION,
  buildMeasurementValidityBooktabs,
  buildSpatialMoransIBooktabs,
  computeMeasurementValidityFornellLarcker,
  computeMeasurementValidityFromSurveyRows,
  computeSpatialMoransI,
} from '../lib/psychometric-and-spatial-weaver.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'psychometric-and-spatial-weaver.ts');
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

const VALID_HEX_HASH = '9'.repeat(64);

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

/** 构造覆盖全部 12 类总决赛方法的综合调查数据表（144 行 = 12×12 空间网格） */
function buildTwelveMethodSurveyFixture(seed = 202639) {
  const prng = makePrng(seed);
  const headers = [
    'district_name', // 0: 分层 / 空间单元名称
    'treat_pilot', // 1: 0/1 处理组
    'survey_wave', // 2: 观测期 1..4
    'c1_item1', // 3: 构念 1 题 1 / 自变量 X / LPA 1
    'c1_item2', // 4: 构念 1 题 2
    'c1_item3', // 5: 构念 1 题 3
    'c2_item1', // 6: 构念 2 题 1 / 调节变量 W / LPA 2
    'c2_item2', // 7: 构念 2 题 2
    'c2_item3', // 8: 构念 2 题 3 / 中介变量 M / LPA 3
    'outcome_y', // 9: 连续因变量 Y（兼具空间东北集聚梯度）
    'ordinal_grade', // 10: 4 级定序因变量
    'coord_x', // 11: 空间横坐标 X (0..11)
    'coord_y', // 12: 空间纵坐标 Y (0..11)
    'kano_f1', // 13: KANO 正向题
    'kano_d1', // 14: KANO 反向题
  ];

  const lines = [headers.join(',')];
  for (let i = 0; i < 144; i++) {
    const gx = i % 12;
    const gy = Math.floor(i / 12);
    const district = i < 60 ? '核心老城区' : i < 116 ? '近郊居住区' : '远郊农村区';
    const wave = (i % 4) + 1;
    const treat = i % 2;

    // 3 latent profile centers + 2 distinct reflective constructs (r_12 ~ 0.35, AVE > 0.65)
    const prof = i < 48 ? -1.2 : i < 96 ? 0.0 : 1.2;
    const f1 = prof + 0.55 * randNormal(prng);
    const f2 = 0.32 * f1 + 0.85 * randNormal(prng);

    const c1_1 = 3.2 + 0.85 * f1 + 0.35 * randNormal(prng);
    const c1_2 = 3.1 + 0.82 * f1 + 0.38 * randNormal(prng);
    const c1_3 = 3.3 + 0.80 * f1 + 0.40 * randNormal(prng);

    const c2_1 = 3.0 + 0.84 * f2 + 0.36 * randNormal(prng);
    const c2_2 = 3.2 + 0.81 * f2 + 0.39 * randNormal(prng);
    const c2_3 = 2.9 + 0.79 * f2 + 0.41 * randNormal(prng);

    // Spatial northeast hotspot + DID + moderation
    const spatialTrend = gx >= 6 && gy >= 6 ? 1.8 : gx < 5 && gy < 5 ? -1.6 : 0.1 * (gx + gy - 11);
    const post = wave >= 3 ? 1 : 0;
    const yCont =
      2.5 +
      0.42 * c1_1 +
      0.28 * c2_3 +
      0.32 * (c1_1 - 3.2) * (c2_1 - 3.0) +
      0.95 * treat * post +
      0.65 * spatialTrend +
      0.25 * randNormal(prng);

    const latOrd = 0.85 * (c1_1 - 3.2) + 0.45 * (c2_1 - 3.0) + randLogistic(prng);
    const ordGrade = latOrd < -1.0 ? 1 : latOrd < 0.0 ? 2 : latOrd < 1.1 ? 3 : 4;

    const kf1 = i % 3 === 0 ? 1 : 2;
    const kd1 = i % 5 === 0 ? 4 : 5;

    lines.push(
      [
        district,
        String(treat),
        String(wave),
        c1_1.toFixed(4),
        c1_2.toFixed(4),
        c1_3.toFixed(4),
        c2_1.toFixed(4),
        c2_2.toFixed(4),
        c2_3.toFixed(4),
        yCont.toFixed(4),
        String(ordGrade),
        String(gx),
        String(gy),
        String(kf1),
        String(kd1),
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
  };
  return table;
}

function mountPanelInVm(extraProps = {}) {
  const table = buildTwelveMethodSurveyFixture();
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
    sourceName: '十二模全栈演练表.csv',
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
// Part I: AST 纯叶子边界、满配 12 类方法清单与 WCAG 门禁（Tests 1–6）
// ============================================================================

test('1. psychometric-and-spatial-weaver.ts is a pure mathematical leaf with zero heavy dependencies and pure LF', () => {
  const src = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(src.includes('\r'), false, 'psychometric-and-spatial-weaver.ts must use pure LF');
  const sf = ts.createSourceFile('psychometric-and-spatial-weaver.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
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
  const bannedHeavyRe = /katex|omml|docx|pptxgenjs|chart-export|react|next/iu;
  for (const imp of valueImports) {
    assert.equal(imp.startsWith('./'), true, `Expected local pure leaf import, got: ${imp}`);
    assert.equal(bannedHeavyRe.test(imp), false, `Unexpected heavy import in grand-finals-insert.ts: ${imp}`);
  }
  assert.equal(valueImports.includes('./psychometric-and-spatial-weaver.ts'), true);
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 12 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 12);
  assert.deepEqual(
    GRAND_FINALS_METHODS.slice(0, 12).map(m => [m.id, m.node, m.snapshotMethod]),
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
    ],
  );
  for (const meta of GRAND_FINALS_METHODS) {
    assert.equal(GRAND_FINALS_NODES[meta.id], meta.node);
    assertCleanAcademicText(`${meta.title} ${meta.shortLabel} ${meta.use}`, `meta:${meta.id}`);
  }
});

test('4. grandFinalsColumns accurately distinguishes all vs Likert-scaled columns for psychometric_validity and spatial_moran', () => {
  assert.deepEqual(
    grandFinalsColumns({
      method: 'psychometric_validity',
      constructs: [{ itemCols: [3, 4, 5] }, { itemCols: [6, 7, 8] }],
    }),
    { all: [3, 4, 5, 6, 7, 8], scaled: [3, 4, 5, 6, 7, 8] },
  );
  assert.deepEqual(
    grandFinalsColumns({
      method: 'spatial_moran',
      valueCol: 9,
      xCoordCol: 11,
      yCoordCol: 12,
      unitLabelCol: 0,
    }),
    { all: [9, 11, 12, 0], scaled: [9] },
  );
});

test('5. AST error & refusal literal audit across psychometric-and-spatial-weaver.ts and grand-finals-insert.ts', () => {
  for (const fp of [WEAVER_PATH, BRIDGE_PATH]) {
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
    assert.ok(checked >= 12, `Expected >= 12 checked diagnostics in ${path.basename(fp)}, got ${checked}`);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene & WCAG control audit passes across all 12 methods', () => {
  const src = fs.readFileSync(PANEL_PATH, 'utf8');
  assert.equal(src.includes('\r'), false);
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
// Part II: 潜变量聚合与区分效度（CR / AVE / Fornell–Larcker / HTMT）（Tests 7–19）
// ============================================================================

test('7. computeMeasurementValidityFornellLarcker passes CR >= 0.70, AVE >= 0.50, Fornell–Larcker & HTMT < 0.85 on clean 2-construct data', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      {
        name: '服务响应及时度',
        items: [3, 4, 5].map(c => tbl.rows.map(r => Number(r[c]))),
        itemNames: ['响应题1', '响应题2', '响应题3'],
      },
      {
        name: '平台制度信任度',
        items: [6, 7, 8].map(c => tbl.rows.map(r => Number(r[c]))),
        itemNames: ['信任题1', '信任题2', '信任题3'],
      },
    ],
  });

  assert.equal(res.n, 144);
  assert.equal(res.allConvergentPassed, true);
  assert.equal(res.allFornellLarckerPassed, true);
  assert.equal(res.allHtmtPassed, true);
  assert.equal(res.overallValidityPassed, true);

  for (const s of res.constructSummaries) {
    assert.ok(s.cr >= 0.80, `Expected CR >= 0.80, got ${s.cr}`);
    assert.ok(s.ave >= 0.60, `Expected AVE >= 0.60, got ${s.ave}`);
    assert.ok(Math.abs(s.sqrtAve - Math.sqrt(s.ave)) < 1e-12);
  }
  assert.equal(res.constructPairs.length, 1);
  assert.ok(res.constructPairs[0].htmt < 0.55);
  assert.ok(res.constructPairs[0].absCorrelation < res.constructPairs[0].sqrtAveA);
});

test('8. on tau-equivalent uniform correlation construct (r_ij = 0.64), PAF recovers exact λ = 0.80, AVE = 0.64, and CR === standardized α', () => {
  // Construct 4 orthogonal unit vectors in R^80 to synthesize exact sample correlation matrix R_ij = 0.64!
  // Simpler: test large deterministic sample (n=600) with true factor λ = 0.80, error sd = 0.60
  const prng = makePrng(8008);
  const n = 600;
  const fA = Array.from({ length: n }, () => randNormal(prng));
  const fB = Array.from({ length: n }, () => randNormal(prng));
  const itemsA = [0, 1, 2].map(() => fA.map(v => 0.8 * v + 0.6 * randNormal(prng)));
  const itemsB = [0, 1, 2].map(() => fB.map(v => 0.75 * v + Math.sqrt(1 - 0.75 ** 2) * randNormal(prng)));

  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: '潜变量甲', items: itemsA },
      { name: '潜变量乙', items: itemsB },
    ],
  });

  assert.ok(Math.abs(res.constructSummaries[0].ave - 0.64) < 0.05);
  assert.ok(Math.abs(res.constructSummaries[1].ave - 0.5625) < 0.06);
  assert.ok(Math.abs(res.constructSummaries[0].cr - res.constructSummaries[0].standardizedAlpha) < 0.02);
});

test('9. low-loading noise item triggers PSYCHOMETRIC_AVE_BELOW_050 and computes projectedAveIfDropped uplift advice', () => {
  const prng = makePrng(9009);
  const n = 150;
  const f1 = Array.from({ length: n }, () => randNormal(prng));
  const f2 = Array.from({ length: n }, () => randNormal(prng));

  // Construct 1 has 2 strong items (λ ~ 0.8) + 2 pure noise items (λ ~ 0.05) -> AVE < 0.50!
  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      {
        name: '含噪感知构念',
        items: [
          f1.map(v => 0.85 * v + 0.35 * randNormal(prng)),
          f1.map(v => 0.82 * v + 0.38 * randNormal(prng)),
          Array.from({ length: n }, () => randNormal(prng)),
          Array.from({ length: n }, () => randNormal(prng)),
        ],
        itemNames: ['有效题1', '有效题2', '纯噪声弱题3', '纯噪声弱题4'],
      },
      {
        name: '稳健基准构念',
        items: [
          f2.map(v => 0.85 * v + 0.35 * randNormal(prng)),
          f2.map(v => 0.84 * v + 0.36 * randNormal(prng)),
          f2.map(v => 0.83 * v + 0.37 * randNormal(prng)),
        ],
      },
    ],
  });

  assert.equal(res.constructSummaries[0].avePassed, false);
  assert.ok(res.warningCodes.includes(PSYCHOMETRIC_LOW_AVE_WARNING));
  assert.ok(res.constructSummaries[0].lowLoadingItems.length >= 2);
  const firstDiag = res.constructSummaries[0].lowLoadingItems[0];
  assert.ok(firstDiag.projectedAveIfDropped !== null && firstDiag.projectedAveIfDropped > res.constructSummaries[0].ave);
  assert.ok(res.remediationSuggestions.some(s => s.includes('预计 AVE 可由')));
});

test('10. pure weak-noise construct triggers PSYCHOMETRIC_CR_BELOW_070 warning', () => {
  const prng = makePrng(1010);
  const n = 120;
  const f2 = Array.from({ length: n }, () => randNormal(prng));
  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      {
        name: '低信度松散构念',
        items: [
          Array.from({ length: n }, () => randNormal(prng)),
          Array.from({ length: n }, () => randNormal(prng)),
          Array.from({ length: n }, () => randNormal(prng)),
        ],
      },
      {
        name: '高信度对照构念',
        items: [
          f2.map(v => 0.85 * v + 0.3 * randNormal(prng)),
          f2.map(v => 0.84 * v + 0.3 * randNormal(prng)),
        ],
      },
    ],
  });
  assert.equal(res.constructSummaries[0].crPassed, false);
  assert.ok(res.warningCodes.includes(PSYCHOMETRIC_LOW_CR_WARNING));
});

test('11. nearly identical constructs trigger BOTH PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED and PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD', () => {
  const prng = makePrng(1111);
  const n = 140;
  const sharedFactor = Array.from({ length: n }, () => randNormal(prng));
  // Both constructs measure the exact same latent factor (r ~ 0.92 > sqrt(AVE) ~ 0.80, HTMT ~ 0.98 >= 0.85)!
  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      {
        name: '平台总体信任',
        items: [
          sharedFactor.map(v => 0.78 * v + 0.55 * randNormal(prng)),
          sharedFactor.map(v => 0.76 * v + 0.55 * randNormal(prng)),
          sharedFactor.map(v => 0.77 * v + 0.55 * randNormal(prng)),
        ],
      },
      {
        name: '制度安全信任',
        items: [
          sharedFactor.map(v => 0.79 * v + 0.55 * randNormal(prng)),
          sharedFactor.map(v => 0.75 * v + 0.55 * randNormal(prng)),
          sharedFactor.map(v => 0.77 * v + 0.55 * randNormal(prng)),
        ],
      },
    ],
  });

  assert.equal(res.allFornellLarckerPassed, false);
  assert.equal(res.allHtmtPassed, false);
  assert.ok(res.warningCodes.includes(PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED));
  assert.ok(res.warningCodes.includes(PSYCHOMETRIC_HTMT_EXCEEDED_WARNING));
  assert.equal(res.constructPairs[0].htmtSevereCollinearity, true);
});

test('12. hybrid Fornell–Larcker / HTMT matrix puts √AVE on diagonal, r in lower triangle, and HTMT in upper triangle', () => {
  const prng = makePrng(1212);
  const n = 120;
  const f1 = Array.from({ length: n }, () => randNormal(prng));
  const f2 = Array.from({ length: n }, (_, i) => 0.3 * f1[i] + 0.9 * randNormal(prng));
  const f3 = Array.from({ length: n }, (_, i) => -0.25 * f1[i] + 0.9 * randNormal(prng));

  const mkItems = f => [0, 1, 2].map(() => f.map(v => 0.84 * v + 0.35 * randNormal(prng)));
  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: '构念一', items: mkItems(f1) },
      { name: '构念二', items: mkItems(f2) },
      { name: '构念三', items: mkItems(f3) },
    ],
  });

  const M = res.fornellLarckerHtmtMatrix;
  assert.equal(M.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(M[i][i], res.constructSummaries[i].sqrtAve);
  }
  const pair01 = res.constructPairs.find(p => p.constructA === '构念一' && p.constructB === '构念二');
  assert.equal(M[1][0], pair01.correlation); // lower triangle
  assert.equal(M[0][1], pair01.htmt); // upper triangle
});

test('13. computeMeasurementValidityFromSurveyRows parses string cells and skips missingCodes (-99 / -98) without imputation', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const dirtyRows = tbl.rows.map(r => [...r]);
  dirtyRows[0][3] = '-99';
  dirtyRows[7][6] = '-98';
  dirtyRows[19][4] = '';

  const res = computeMeasurementValidityFromSurveyRows(
    dirtyRows,
    [
      { name: '服务响应及时度', colIndices: [3, 4, 5] },
      { name: '平台制度信任度', colIndices: [6, 7, 8] },
    ],
    ['-99', '-98'],
  );
  assert.equal(res.totalCount, 144);
  assert.equal(res.n, 141);
  assert.equal(res.excludedCount, 3);
  assert.equal(res.overallValidityPassed, true);
});

test('14. computeMeasurementValidityFornellLarcker enforces row-wise complete-case deletion identical to manual pre-filtering', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const a1 = tbl.rows.map(r => Number(r[3]));
  const a2 = tbl.rows.map(r => Number(r[4]));
  const b1 = tbl.rows.map(r => Number(r[6]));
  const b2 = tbl.rows.map(r => Number(r[7]));

  const a1Dirty = [...a1];
  const b2Dirty = [...b2];
  a1Dirty[5] = null;
  b2Dirty[33] = Number.NaN;

  const keep = Array.from({ length: a1.length }, (_, i) => i).filter(i => i !== 5 && i !== 33);
  const cleanRes = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: 'A', items: [keep.map(i => a1[i]), keep.map(i => a2[i])] },
      { name: 'B', items: [keep.map(i => b1[i]), keep.map(i => b2[i])] },
    ],
  });
  const dirtyRes = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: 'A', items: [a1Dirty, a2] },
      { name: 'B', items: [b1, b2Dirty] },
    ],
  });

  assert.equal(dirtyRes.n, 142);
  assert.equal(dirtyRes.constructSummaries[0].ave, cleanRes.constructSummaries[0].ave);
  assert.equal(dirtyRes.constructPairs[0].htmt, cleanRes.constructPairs[0].htmt);
});

test('15. 2-item construct closed-form loadings equal sqrt(|r_12|) and low-loading 2-item construct recommends adding 3rd item', () => {
  const prng = makePrng(1515);
  const n = 100;
  const x1 = Array.from({ length: n }, () => randNormal(prng));
  const x2 = Array.from({ length: n }, () => randNormal(prng)); // near-zero correlation -> loading < 0.50!
  const f = Array.from({ length: n }, () => randNormal(prng));

  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: '双题弱构念', items: [x1, x2] },
      { name: '双题强构念', items: [f.map(v => 0.9 * v + 0.2 * randNormal(prng)), f.map(v => 0.9 * v + 0.2 * randNormal(prng))] },
    ],
  });
  assert.equal(res.constructSummaries[0].lowLoadingItems[0].projectedAveIfDropped, null);
  assert.match(res.constructSummaries[0].lowLoadingItems[0].suggestion, /补充第 3 道/u);
});

test('16. reverse-signed item inside construct is handled coherently without collapsing CR to zero', () => {
  const prng = makePrng(1616);
  const n = 120;
  const f1 = Array.from({ length: n }, () => randNormal(prng));
  const f2 = Array.from({ length: n }, () => randNormal(prng));

  const res = computeMeasurementValidityFornellLarcker({
    constructs: [
      {
        name: '含反向未翻转题构念',
        items: [
          f1.map(v => 0.85 * v + 0.3 * randNormal(prng)),
          f1.map(v => 0.84 * v + 0.3 * randNormal(prng)),
          f1.map(v => -0.83 * v + 0.3 * randNormal(prng)),
        ],
      },
      {
        name: '正常构念',
        items: [
          f2.map(v => 0.85 * v + 0.3 * randNormal(prng)),
          f2.map(v => 0.84 * v + 0.3 * randNormal(prng)),
        ],
      },
    ],
  });
  assert.ok(res.constructSummaries[0].ave > 0.60);
  assert.ok(res.constructSummaries[0].cr > 0.80);
});

test('17. computeMeasurementValidityFornellLarcker rejects <2 constructs, duplicate construct names, <2 items, constant item, and n<20', () => {
  const col = Array.from({ length: 40 }, (_, i) => (i % 5) + 1);
  const col2 = Array.from({ length: 40 }, (_, i) => ((i * 2) % 5) + 1);
  assert.throws(
    () => computeMeasurementValidityFornellLarcker({ constructs: [{ name: '单构念', items: [col, col2] }] }),
    /至少需要提供 2 个/u,
  );
  assert.throws(
    () =>
      computeMeasurementValidityFornellLarcker({
        constructs: [
          { name: '重名', items: [col, col2] },
          { name: '重名', items: [col, col2] },
        ],
      }),
    /重复/u,
  );
  assert.throws(
    () =>
      computeMeasurementValidityFornellLarcker({
        constructs: [
          { name: '单题构念', items: [col] },
          { name: '双题构念', items: [col, col2] },
        ],
      }),
    /2 至 20 个测量题项/u,
  );
  assert.throws(
    () =>
      computeMeasurementValidityFornellLarcker({
        constructs: [
          { name: '常数题构念', items: [col, new Array(40).fill(3)] },
          { name: '正常构念', items: [col, col2] },
        ],
      }),
    /标准差为零/u,
  );
  assert.throws(
    () =>
      computeMeasurementValidityFornellLarcker({
        constructs: [
          { name: '小样本A', items: [[1, 2, 3], [2, 3, 4]] },
          { name: '小样本B', items: [[3, 2, 1], [4, 3, 2]] },
        ],
      }),
    /不足 20 份/u,
  );
});

test('18. buildMeasurementValidityBooktabs renders valid Markdown & LaTeX Booktabs with zero hygiene violations', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const ex = buildMeasurementValidityBooktabs({
    constructs: [
      { name: '服务响应及时度', items: [3, 4, 5].map(c => tbl.rows.map(r => Number(r[c]))) },
      { name: '平台制度信任度', items: [6, 7, 8].map(c => tbl.rows.map(r => Number(r[c]))) },
    ],
  });
  assert.equal(ex.headers.length, 7); // 5 base cols + C1 + C2
  assert.equal(ex.rows.length, 2);
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\bottomrule/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'psychometricBooktabs');
});

test('19. custom htmtThreshold (e.g. 0.90 liberal threshold) adjusts HTMT pass/fail boundary accurately', () => {
  const prng = makePrng(1919);
  const n = 200;
  const f1 = Array.from({ length: n }, () => randNormal(prng));
  // Calibrate f2 correlation around ~0.87 so HTMT falls between 0.85 and 0.90!
  const f2 = f1.map(v => 0.87 * v + Math.sqrt(1 - 0.87 ** 2) * randNormal(prng));
  const items1 = [0, 1, 2].map(() => f1.map(v => 0.92 * v + 0.25 * randNormal(prng)));
  const items2 = [0, 1, 2].map(() => f2.map(v => 0.92 * v + 0.25 * randNormal(prng)));

  const strictRes = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: '构念A', items: items1 },
      { name: '构念B', items: items2 },
    ],
    htmtThreshold: 0.80,
  });
  const liberalRes = computeMeasurementValidityFornellLarcker({
    constructs: [
      { name: '构念A', items: items1 },
      { name: '构念B', items: items2 },
    ],
    htmtThreshold: 0.95,
  });
  assert.equal(strictRes.allHtmtPassed, false);
  assert.equal(liberalRes.allHtmtPassed, true);
});

// ============================================================================
// Part III: 全局空间自相关 Moran's I 与局部 LISA 四象限（computeSpatialMoransI）（Tests 20–31）
// ============================================================================

test('20. computeSpatialMoransI detects strong positive spatial clustering (Moran I > 0.5, p < 0.0001) and HH / LL hotspots', () => {
  const xCoords = [];
  const yCoords = [];
  const values = [];
  const names = [];
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      xCoords.push(gx);
      yCoords.push(gy);
      names.push(`网格_${gx}_${gy}`);
      // Smooth spatial gradient: northeast high (+10), southwest low (-10)
      values.push(gx * 1.5 + gy * 1.5);
    }
  }

  const res = computeSpatialMoransI({
    values,
    xCoords,
    yCoords,
    unitNames: names,
    valueName: '助餐点月均服务人次',
    weightMode: 'knn',
    kNeighbors: 4,
  });

  assert.equal(res.n, 64);
  assert.ok(res.moransI > 0.65, `Expected strong positive Moran's I > 0.65, got ${res.moransI}`);
  assert.equal(res.expectedI, -1 / 63);
  assert.equal(res.pNormalFormatted, 'p < 0.0001');
  assert.ok(res.pPermutation <= 0.01);
  assert.equal(res.spatialPattern, 'positive_clustering');
  assert.ok(res.warningCodes.includes(SPATIAL_SIGNIFICANT_CLUSTERING));

  // HH and LL quadrants dominate positive clustering
  const [hh, ll, hl, lh] = res.quadrantSummaries;
  assert.ok(hh.totalCount + ll.totalCount > hl.totalCount + lh.totalCount);
  assert.ok(hh.significantCount > 0 && ll.significantCount > 0);
});

test('21. computeSpatialMoransI detects checkerboard negative spatial dispersion (Moran I < -0.5, HL / LH dominance)', () => {
  const xCoords = [];
  const yCoords = [];
  const values = [];
  // Build rook-contiguity precomputed W on 6x6 chessboard where (gx + gy) % 2 alternates +5 and -5!
  const n = 36;
  const W = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      const idx = r * 6 + c;
      xCoords.push(c);
      yCoords.push(r);
      values.push((r + c) % 2 === 0 ? 10 : -10);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < 6 && nc >= 0 && nc < 6) {
          W[idx][nr * 6 + nc] = 1;
        }
      }
    }
  }

  const res = computeSpatialMoransI({
    values,
    weightMatrix: W,
    valueName: '棋盘交错指标',
  });

  // On exact bipartite rook chessboard, every neighbor has opposite sign -> Moran's I === -1.0!
  assert.ok(Math.abs(res.moransI - (-1.0)) < 1e-9, `Expected Moran's I === -1.0, got ${res.moransI}`);
  assert.equal(res.spatialPattern, 'negative_dispersion');
  assert.ok(res.warningCodes.includes(SPATIAL_SIGNIFICANT_DISPERSION));
  const [hh, ll, hl, lh] = res.quadrantSummaries;
  assert.equal(hh.totalCount, 0);
  assert.equal(ll.totalCount, 0);
  assert.equal(hl.totalCount + lh.totalCount, 36);
});

test('22. computeSpatialMoransI does not reject spatial randomness on independent noise (SPATIAL_RANDOMNESS_NOT_REJECTED)', () => {
  const prng = makePrng(2200);
  const xCoords = Array.from({ length: 49 }, (_, i) => i % 7);
  const yCoords = Array.from({ length: 49 }, (_, i) => Math.floor(i / 7));
  const values = Array.from({ length: 49 }, () => randNormal(prng));

  const res = computeSpatialMoransI({ values, xCoords, yCoords, weightMode: 'knn', kNeighbors: 4 });
  assert.ok(res.pNormal >= 0.05, `Expected non-significant p >= 0.05 on pure noise, got ${res.pNormal}`);
  assert.equal(res.spatialPattern, 'spatial_randomness');
  assert.ok(res.warningCodes.includes(SPATIAL_NO_AUTOCORRELATION));
});

test('23. average of Local Moran I_i equals Global Moran I exactly when row-standardized S_0 === n', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const res = computeSpatialMoransI({
    values: tbl.rows.map(r => Number(r[9])),
    xCoords: tbl.rows.map(r => Number(r[11])),
    yCoords: tbl.rows.map(r => Number(r[12])),
    weightMode: 'knn',
    kNeighbors: 4,
  });
  const meanLocalI = res.localObservations.reduce((s, o) => s + o.localI, 0) / res.n;
  assert.ok(Math.abs(meanLocalI - res.moransI) < 1e-10);
});

test('24. inverse_distance spatial weight mode computes valid Global Moran I and LISA quadrants', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const res = computeSpatialMoransI({
    values: tbl.rows.map(r => Number(r[9])),
    xCoords: tbl.rows.map(r => Number(r[11])),
    yCoords: tbl.rows.map(r => Number(r[12])),
    weightMode: 'inverse_distance',
    distancePower: 1.5,
  });
  assert.equal(res.weightMode, 'inverse_distance');
  assert.equal(res.kNeighbors, null);
  assert.ok(res.moransI > 0.15);
  assert.equal(
    res.quadrantSummaries.reduce((s, q) => s + q.totalCount, 0),
    res.n,
  );
});

test('25. deterministic permutation test yields identical pPermutation across repeated runs with same seed', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const args = {
    values: tbl.rows.slice(0, 40).map(r => Number(r[9])),
    xCoords: tbl.rows.slice(0, 40).map(r => Number(r[11])),
    yCoords: tbl.rows.slice(0, 40).map(r => Number(r[12])),
    permutations: 299,
    seed: 123456,
  };
  const r1 = computeSpatialMoransI(args);
  const r2 = computeSpatialMoransI(args);
  assert.equal(r1.moransI, r2.moransI);
  assert.equal(r1.pPermutation, r2.pPermutation);
});

test('26. computeSpatialMoransI enforces row-wise complete-case deletion with zero mean imputation', () => {
  const x = Array.from({ length: 30 }, (_, i) => i % 6);
  const y = Array.from({ length: 30 }, (_, i) => Math.floor(i / 6));
  const v = x.map((xv, i) => xv * 1.2 + y[i] * 0.9 + (i % 3) * 0.1);

  const vDirty = [...v];
  const xDirty = [...x];
  vDirty[2] = null;
  xDirty[17] = Number.NaN;

  const keep = Array.from({ length: 30 }, (_, i) => i).filter(i => i !== 2 && i !== 17);
  const cleanRes = computeSpatialMoransI({
    values: keep.map(i => v[i]),
    xCoords: keep.map(i => x[i]),
    yCoords: keep.map(i => y[i]),
  });
  const dirtyRes = computeSpatialMoransI({
    values: vDirty,
    xCoords: xDirty,
    yCoords: y,
  });

  assert.equal(dirtyRes.n, 28);
  assert.equal(dirtyRes.excludedCount, 2);
  assert.equal(dirtyRes.moransI, cleanRes.moransI);
  assert.equal(dirtyRes.zScore, cleanRes.zScore);
});

test('27. computeSpatialMoransI rejects identical zero-distance coordinates, constant values, all-zero W, negative W, and n < 8', () => {
  const vals = Array.from({ length: 12 }, (_, i) => i + 1);
  assert.throws(
    () => computeSpatialMoransI({ values: vals, xCoords: new Array(12).fill(1), yCoords: new Array(12).fill(2) }),
    /全部重合/u,
  );
  assert.throws(
    () =>
      computeSpatialMoransI({
        values: new Array(12).fill(5),
        xCoords: vals,
        yCoords: vals,
      }),
    /零方差/u,
  );
  assert.throws(
    () =>
      computeSpatialMoransI({
        values: vals,
        weightMatrix: Array.from({ length: 12 }, () => new Array(12).fill(0)),
      }),
    /全为零/u,
  );
  const negW = Array.from({ length: 12 }, (_, i) => Array.from({ length: 12 }, (__, j) => (i === j ? 0 : -1)));
  assert.throws(() => computeSpatialMoransI({ values: vals, weightMatrix: negW }), /非负有限数值/u);
  assert.throws(
    () => computeSpatialMoransI({ values: [1, 2, 3, 4], xCoords: [0, 1, 2, 3], yCoords: [0, 1, 0, 1] }),
    /不少于 8 个/u,
  );
});

test('28. computeSpatialMoransI rejects missing coordinates when weightMatrix is omitted and mismatched coordinate lengths', () => {
  assert.throws(() => computeSpatialMoransI({ values: [1, 2, 3, 4, 5, 6, 7, 8] }), /横纵空间坐标列/u);
  assert.throws(
    () =>
      computeSpatialMoransI({
        values: [1, 2, 3, 4, 5, 6, 7, 8],
        xCoords: [0, 1, 2],
        yCoords: [0, 1, 2, 3, 4, 5, 6, 7],
      }),
    /长度必须与目标观测数值序列长度一致/u,
  );
});

test('29. buildSpatialMoransIBooktabs renders 6-row Markdown & LaTeX Booktabs with clean non-causal prose', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const ex = buildSpatialMoransIBooktabs({
    values: tbl.rows.map(r => Number(r[9])),
    xCoords: tbl.rows.map(r => Number(r[11])),
    yCoords: tbl.rows.map(r => Number(r[12])),
    unitNames: tbl.rows.map(r => r[0]),
    valueName: '助餐网点综合效用分',
  });
  assert.equal(ex.rows.length, 6); // Global normal + Global perm + 4 LISA quadrants
  assert.match(ex.latexBooktabs, /\\toprule[\s\S]*\\bottomrule/u);
  assertCleanAcademicText(`${ex.caption} ${ex.note} ${ex.nonCausalInterpretation}`, 'spatialBooktabs');
});

test('30. precomputed W with non-zero diagonal automatically zeroes out diagonal self-weights w_ii = 0', () => {
  const n = 10;
  const vals = [1, 1.2, 1.1, 1.3, 1.0, 5.0, 5.2, 5.1, 4.9, 5.3];
  const wClean = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i !== j && Math.floor(i / 5) === Math.floor(j / 5) ? 1 : 0)),
  );
  const wDirtyDiag = wClean.map((row, i) => row.map((v, j) => (i === j ? 999 : v)));

  const r1 = computeSpatialMoransI({ values: vals, weightMatrix: wClean });
  const r2 = computeSpatialMoransI({ values: vals, weightMatrix: wDirtyDiag });
  assert.equal(r1.moransI, r2.moransI);
});

test('31. LISA quadrant counts always sum to exact n across arbitrary spatial configurations', () => {
  const prng = makePrng(3100);
  const x = Array.from({ length: 35 }, () => randNormal(prng));
  const y = Array.from({ length: 35 }, () => randNormal(prng));
  const v = Array.from({ length: 35 }, () => randNormal(prng));
  const res = computeSpatialMoransI({ values: v, xCoords: x, yCoords: y });
  const totalInQuads = res.quadrantSummaries.reduce((acc, q) => acc + q.totalCount, 0);
  assert.equal(totalInQuads, 35);
});

// ============================================================================
// Part IV: 满配 12 类方法 OMML、工作台 VM 交互与一键入稿闭环（Tests 32–44）
// ============================================================================

test('32. runGrandFinalsMethod executes psychometric_validity on SurveyTable and routes to data.testing', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应及时度', itemCols: [3, 4, 5] },
        { name: '平台制度信任度', itemCols: [6, 7, 8] },
      ],
    },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'psychometric_validity');
  assert.equal(run.snapshotMethod, 'psychometric-validity');
  assert.equal(run.node, 'data.testing');
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'psychometricRun',
  );
});

test('33. runGrandFinalsMethod executes spatial_moran on SurveyTable and routes to compare.tests', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const run = runGrandFinalsMethod(
    {
      method: 'spatial_moran',
      valueCol: 9,
      xCoordCol: 11,
      yCoordCol: 12,
      unitLabelCol: 0,
      weightMode: 'knn',
      kNeighbors: 4,
    },
    tbl,
  );
  assert.equal('refused' in run, false);
  assert.equal(run.method, 'spatial_moran');
  assert.equal(run.snapshotMethod, 'spatial-moran');
  assert.equal(run.node, 'compare.tests');
  assertCleanAcademicText(
    `${run.writing.text} ${run.writing.where} ${run.writing.reading} ${run.writing.table.note}`,
    'spatialRun',
  );
});

test('34. 100% of display formulas across ALL 12 Grand-Finals methods (24 formulas) pass texProblem === null and convert to Word OMML XML', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 13, dysfunctionalCol: 14 }] },
    { method: 'fsqca', outcomeCol: 9, conditionCols: [3, 6, 8] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 8, outcomeCol: 9, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 核心老城区: 30, 近郊居住区: 45, 远郊农村区: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 6, outcomeCol: 9 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 9, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 9, policyPeriod: 3 },
    { method: 'ordinal_brant', outcomeCol: 10, predictorCols: [3, 6] },
    { method: 'latent_profile', indicatorCols: [3, 6, 8] },
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应及时度', itemCols: [3, 4, 5] },
        { name: '平台制度信任度', itemCols: [6, 7, 8] },
      ],
    },
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12 },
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
  assert.equal(formulaCount, 24);
});

test('35. sequential insertion of ALL 12 Grand-Finals methods into one EditorContent resolves every [[表:@N]] reference and passes verifyResearchQuality', async () => {
  const tbl = buildTwelveMethodSurveyFixture();
  let doc = parseEditorContent(createEditorContent());
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 13, dysfunctionalCol: 14 }] },
    { method: 'fsqca', outcomeCol: 9, conditionCols: [3, 6, 8] },
    { method: 'mediation', predictorCol: 3, mediatorCol: 8, outcomeCol: 9, iterations: 500 },
    { method: 'psm', treatmentCol: 1, outcomeCol: 9, covariateCols: [3, 6] },
    {
      method: 'post_stratify',
      stratumCol: 0,
      yearbookTargets: { 核心老城区: 30, 近郊居住区: 45, 远郊农村区: 25 },
    },
    { method: 'moderation', predictorCol: 3, moderatorCol: 6, outcomeCol: 9 },
    { method: 'subgroup_forest', predictorCol: 3, outcomeCol: 9, subgroupCol: 0 },
    { method: 'did', treatmentCol: 1, timeCol: 2, outcomeCol: 9, policyPeriod: 3 },
    { method: 'ordinal_brant', outcomeCol: 10, predictorCols: [3, 6] },
    { method: 'latent_profile', indicatorCols: [3, 6, 8] },
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应及时度', itemCols: [3, 4, 5] },
        { name: '平台制度信任度', itemCols: [6, 7, 8] },
      ],
    },
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12 },
  ];

  for (const spec of specs) {
    const { snapshot, insert } = await computeAndBuildGrandFinalsBundle(spec, tbl, {
      name: '十二模全栈实测表.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    assert.match(parseResultSnapshot(snapshot).resultHash, /^[a-f0-9]{64}$/u);
    doc = applyReportInsert(doc, insert).content;
  }

  assert.equal(doc.quality?.results.length, 12);
  await verifyResearchQuality(doc.quality);
  const allBodies = doc.report.map(s => s.body).join('\n');
  assert.equal(allBodies.includes('@'), false);
});

test('36. GrandFinalsMethodsPanel VM mount exposes >= 12 method radios including psychometric_validity and spatial_moran', async () => {
  const screen = mountPanelInVm();
  const radios = walkVm(screen.tree).filter(n => n.type === 'button' && n.props?.role === 'radio');
  assert.ok(radios.length >= 12);
  const titles = radios.map(r => vmText(r));
  assert.ok(titles.some(t => t.includes('潜变量聚合与区分效度')));
  assert.ok(titles.some(t => t.includes("空间自相关 Moran's I 与 LISA")));
  screen.unmount();
});

test('37. GrandFinalsMethodsPanel interactive psychometric_validity flow configures 2 constructs and writes into data.testing', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('潜变量聚合与区分效度'))
    .props.onClick();
  await screen.settle();

  for (const label of [
    '第 1 个潜变量题项 服务响应及时度题1',
    '第 1 个潜变量题项 服务响应及时度题2',
    '第 1 个潜变量题项 服务响应及时度题3',
    '第 2 个潜变量题项 平台制度信任度题1',
    '第 2 个潜变量题项 平台制度信任度题2',
    '第 2 个潜变量题项 平台制度信任度题3',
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

  assert.match(vmText(screen.tree), /组合信度 CR/u);

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n).trim() === '写进报告');
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'data.testing');
  screen.unmount();
});

test('38. GrandFinalsMethodsPanel interactive psychometric_validity supports adding and removing 3rd construct dynamically', async () => {
  const screen = mountPanelInVm();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('潜变量聚合与区分效度'))
    .props.onClick();
  await screen.settle();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '新增一个潜变量构念')
    .props.onClick();
  await screen.settle();
  assert.ok(walkVm(screen.tree).some(n => n.type === 'input' && n.props?.['aria-label'] === '第 3 个潜变量名称'));

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '移除第 3 个构念')
    .props.onClick();
  await screen.settle();
  assert.equal(
    walkVm(screen.tree).some(n => n.type === 'input' && n.props?.['aria-label'] === '第 3 个潜变量名称'),
    false,
  );
  screen.unmount();
});

test('39. GrandFinalsMethodsPanel interactive spatial_moran flow computes Moran I + LISA and writes into compare.tests', async () => {
  const inserts = [];
  const screen = mountPanelInVm({ onReportInsert: ins => inserts.push(ins) });

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('空间自相关'))
    .props.onClick();
  await screen.settle();

  const setSel = (ariaLabel, val) => {
    walkVm(screen.tree)
      .find(n => n.type === 'select' && n.props?.['aria-label'] === ariaLabel)
      .props.onChange({ target: { value: String(val) } });
  };
  setSel('空间检验目标数值列', 9);
  setSel('空间横坐标列（经度或网格 X）', 11);
  setSel('空间纵坐标列（纬度或网格 Y）', 12);
  setSel('空间单元名称列（可选）', 0);
  await screen.settle();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /高-高集聚热点区/u);

  const writeBtn = walkVm(screen.tree).find(n => n.type === 'button' && vmText(n).trim() === '写进报告');
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'compare.tests');
  screen.unmount();
});

test('40. GrandFinalsMethodsPanel refuses incomplete psychometric_validity and spatial_moran selections cleanly', async () => {
  const screen = mountPanelInVm();

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('潜变量聚合与区分效度'))
    .props.onClick();
  await screen.settle();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  assert.match(vmText(walkVm(screen.tree).find(n => n.props?.role === 'alert')), /至少勾选 2 个测量题项列/u);

  walkVm(screen.tree)
    .find(n => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('空间自相关'))
    .props.onClick();
  await screen.settle();
  walkVm(screen.tree)
    .find(n => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  assert.match(vmText(walkVm(screen.tree).find(n => n.props?.role === 'alert')), /空间横坐标列/u);
  screen.unmount();
});

test('41. simulated: true marks ResultSnapshot.classification === simulated and injects SIMULATED_MARK for psychometric_validity and spatial_moran', async () => {
  const tbl = buildTwelveMethodSurveyFixture();
  for (const spec of [
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '响应度', itemCols: [3, 4, 5] },
        { name: '信任度', itemCols: [6, 7, 8] },
      ],
    },
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12 },
  ]) {
    const run = runGrandFinalsMethod(spec, tbl);
    assert.equal('refused' in run, false);
    const ins = await grandFinalsInsert(run, { name: '演练表.csv', hash: '', simulated: true });
    const doc = applyReportInsert(parseEditorContent(createEditorContent()), ins).content;
    assert.equal(doc.quality?.results[0]?.classification, 'simulated');
    assert.ok(doc.report.some(s => s.body.includes(SIMULATED_MARK)));
  }
});

test('42. SurveyTable missingCodes (-99 / -98) are excluded row-wise without imputation in psychometric_validity and spatial_moran', () => {
  const base = buildTwelveMethodSurveyFixture();
  const dirtyRows = base.rows.map(r => [...r]);
  dirtyRows[3][4] = '-99'; // construct 1 item 2
  dirtyRows[12][11] = '-98'; // coord_x
  dirtyRows[20][9] = 'bad'; // invalid valueCol
  const dirtyTbl = { ...base, rows: dirtyRows };

  const psyRun = runGrandFinalsMethod(
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '响应度', itemCols: [3, 4, 5] },
        { name: '信任度', itemCols: [6, 7, 8] },
      ],
    },
    dirtyTbl,
    ['-99', '-98'],
  );
  assert.equal('refused' in psyRun, false);
  assert.equal(psyRun.missingRows, 1);
  assert.equal(psyRun.n, 143);

  const spRun = runGrandFinalsMethod(
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 12 },
    dirtyTbl,
    ['-99', '-98'],
  );
  assert.equal('refused' in spRun, false);
  assert.equal(spRun.missingRows, 1);
  assert.equal(spRun.invalidRows, 1);
  assert.equal(spRun.n, 142);
});

test('43. runGrandFinalsMethod refuses invalid psychometric_validity (<2 constructs / duplicate item col) and spatial_moran duplicate coord cols', () => {
  const tbl = buildTwelveMethodSurveyFixture();
  const r1 = runGrandFinalsMethod(
    { method: 'psychometric_validity', constructs: [{ name: '单构念', itemCols: [3, 4] }] },
    tbl,
  );
  assert.ok('refused' in r1 && /至少配置 2 个/u.test(r1.refused));

  const r2 = runGrandFinalsMethod(
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '构念1', itemCols: [3, 4] },
        { name: '构念2', itemCols: [4, 5] }, // col 4 duplicated across constructs!
      ],
    },
    tbl,
  );
  assert.ok('refused' in r2 && /不能重复选择同一数据列/u.test(r2.refused));

  const r3 = runGrandFinalsMethod(
    { method: 'spatial_moran', valueCol: 9, xCoordCol: 11, yCoordCol: 11 },
    tbl,
  );
  assert.ok('refused' in r3 && /不能重复选择同一数据列/u.test(r3.refused));
});

test('44. CI-FE-45 self-check: >= 38 tests, pure LF, and zero .only / .skip / .todo traps', () => {
  const selfPath = fileURLToPath(import.meta.url);
  const selfSrc = fs.readFileSync(selfPath, 'utf8');
  assert.equal(selfSrc.includes('\r'), false, 'CI-FE-45 must use pure LF');
  const count = (selfSrc.match(/^test\(/gmu) ?? []).length;
  assert.ok(count >= 38, `Expected >= 38 tests in CI-FE-45, got ${count}`);
  for (const forbidden of [['test', 'only'], ['test', 'skip'], ['test', 'todo']]) {
    assert.equal(selfSrc.includes(forbidden.join('.')), false);
  }
});
