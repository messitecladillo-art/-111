/**
 * CI-FE-57: Athey–Imbens 诚实样本分割异质性增益树（Qini AUUC）与正交联合分析边际支付意愿（WTP / MNL）永久门禁
 * （Grand-Finals 24-Method Honest Uplift Policy Tree & Conjoint Part-Worth / WTP / MNL Guard）
 *
 * 覆盖维度：
 * 1. 静态导入与零首屏包体积卫生：uplift-qini-and-conjoint-wtp-weaver.ts 运行时仅依赖 ./inference.ts 与
 *    ./empirical-exhibit-weaver.ts，grand-finals-insert.ts 零重型依赖，全部纯 LF 换行；
 * 2. 学术规范与去技术化审计：AST 全量扫描异常与拒绝文案，零禁用括号、零裸星号、零 p=0.000、零违禁工程词；
 * 3. 第 23 法诚实增益树精度：分层确定性诚实样本分割、S_tr 建树与 S_est 独立估计零重代入泄漏、常值效应 AUUC === 0、
 *    无偏样本外 Qini 曲线与前 30% 增益倍数、边际成本阈值最优干预规则 π*(x) = I(τ̂_est > c) 及双重退化告警；
 * 4. 第 24 法正交联合分析精度：零和效应编码（∑_l β̂_{a,l} === 0）、全属性相对重要度 RI% 严格闭合 100.0%、
 *    多元解析 Delta 法 WTP 标准误与数值 Jacobian 对齐、价格斜率反常（β̂_price >= -10^-6）自动熔断防除零爆炸、
 *    多项 Logit（MNL）多套餐份额模拟闭合 100.0%，以及问卷维度教学模拟预演器；
 * 5. 满配 24 类总决赛方法一键入稿、Word OOXML 公式直转与 GrandFinalsMethodsPanel.tsx 交互式工作台全流程验证。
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
import { parseSurveyCsv, profileSurvey } from '../lib/survey-analysis.ts';
import {
  CONJOINT_DEFAULT_ALPHA,
  CONJOINT_LOW_FIT_WARNING,
  CONJOINT_PRICE_SLOPE_EPS,
  CONJOINT_PRICE_SLOPE_WARNING,
  UPLIFT_DEFAULT_ALPHA,
  UPLIFT_DEFAULT_COST_THRESHOLD,
  UPLIFT_DEFAULT_MAX_LEAVES,
  UPLIFT_DEFAULT_MIN_LEAF_PER_ARM,
  UPLIFT_DEFAULT_SPLIT_RATIO,
  UPLIFT_HONEST_SPLIT_CODE,
  UPLIFT_NONPOSITIVE_AUUC_WARNING,
  UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING,
  UPLIFT_SINGLE_ROOT_WARNING,
  buildConjointPartWorthBooktabs,
  buildHonestUpliftBooktabs,
  computeConjointPartWorthAndWtp,
  computeConjointPartworthWtp,
  computeHonestPolicyTreeUplift,
  computeHonestUpliftQiniPolicy,
  computeQuickConjointWtpFromDesign,
  computeQuickUpliftFromSurveyRows,
  computeQuickUpliftQiniFromSurveyRows,
  simulateConjointFromAttributes,
} from '../lib/uplift-qini-and-conjoint-wtp-weaver.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const WEAVER_PATH = path.join(FRONTEND_ROOT, 'lib', 'uplift-qini-and-conjoint-wtp-weaver.ts');
const BRIDGE_PATH = path.join(FRONTEND_ROOT, 'lib', 'grand-finals-insert.ts');
const PANEL_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'GrandFinalsMethodsPanel.tsx');
const CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'analysis', 'AdvancedMethods.module.css');

const VALID_HEX_HASH = 'b'.repeat(64);
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BANNED_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|LangGraph|Traceback|TypeError|ValueError|\x50rompt)\b|\u7b97\u5b50|\u6c99\u76d2|\u5927\u6a21\u578b|\u63d0\u793a\u8bcd|\u515c\u5e95|(?<!<)\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const CAUSAL_OVERREACH_RE = /必然导致|彻底消除|直接决定/u;

function assertCleanAcademicText(text, label = 'text') {
  assert.equal(typeof text, 'string', `${label} must be string`);
  assert.ok(text.length > 0, `${label} must be non-empty`);
  assert.equal(
    FORBIDDEN_BRACKETS_RE.test(text),
    false,
    `${label} contains forbidden CJK brackets: ${text}`,
  );
  assert.equal(text.includes('**'), false, `${label} contains raw markdown bold **: ${text}`);
  assert.equal(
    BANNED_JARGON_RE.test(text),
    false,
    `${label} contains banned jargon or p=0.000: ${text}`,
  );
  assert.equal(
    CAUSAL_OVERREACH_RE.test(text),
    false,
    `${label} contains causal overreach: ${text}`,
  );
}

function makeRng(seed = 202645) {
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
 * 180-row unified fixture supporting ALL 24 Grand-Finals methods (5 districts × 6 waves × 6 reps).
 */
function buildTwentyFourMethodSurveyFixture() {
  const rng = makeRng(2026045);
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
    'pkg_speed',
    'pkg_trace',
    'pkg_price',
  ];
  const lines = [header.join(',')];
  const districts = ['中心试点区', '城东片区', '城西片区', '城南片区', '城北片区'];
  const districtBase = [0.0, -1.2, 1.4, -0.5, 0.8];
  const genders = ['男', '女'];
  const ages = ['青年组', '中年组', '老年组'];
  const speeds = ['标准次日达', '同城半日达', '即时30分钟达'];
  const traces = ['基础抽检', '全链溯源'];
  const prices = [15, 25, 35, 45];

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
        const treat = i % 2 === 0 ? 1 : 0;
        const gx = i % 10;
        const gy = Math.floor(i / 10);
        const spatialEffect = gx < 5 && gy < 9 ? 1.5 : -1.1;
        const post = wave >= 5 ? 1 : 0;
        const scmPilotShock = dIdx === 0 && post === 1 ? 3.2 : 0;

        const speedIdx = (i + wave) % 3;
        const traceIdx = i % 3 === 0 ? 0 : 1;
        const priceVal = prices[(i + dIdx) % 4];
        const upliftHet = treat * (c11 >= 4 ? 2.4 : 0.25);

        const y = (
          12 +
          districtBase[dIdx] +
          0.32 * wave +
          0.55 * c11 +
          0.42 * c21 +
          0.12 * c11 * c21 +
          upliftHet +
          0.85 * treat * post +
          scmPilotShock +
          1.45 * aboveSubsidy +
          0.85 * speedIdx +
          0.65 * traceIdx -
          0.09 * (priceVal - 30) +
          0.2 * spatialEffect +
          0.28 * randn()
        ).toFixed(4);
        const rawOrd = Math.max(
          1,
          Math.min(4, Math.round(1.4 + 0.32 * c11 + 0.22 * c21 + 0.3 * randn())),
        );
        const ord = i < 20 ? (i % 4) + 1 : rawOrd;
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
            speeds[speedIdx],
            traces[traceIdx],
            priceVal,
          ].join(','),
        );
      }
    }
  }

  const table = parseSurveyCsv(lines.join('\n'));
  table.columnLabels = {
    district_name: '所属片区网格',
    treat_pilot: '靶向补贴干预组',
    survey_wave: '追踪调查轮次',
    c1_item1: '服务响应及时度题1',
    c1_item2: '服务响应及时度题2',
    c1_item3: '服务响应及时度题3',
    c2_item1: '平台制度信任度题1',
    c2_item2: '平台制度信任度题2',
    c2_item3: '平台制度信任度题3',
    outcome_y: '套餐综合效用评分',
    ordinal_grade: '居民满意度四级评价',
    coord_x: '网格东向横坐标',
    coord_y: '网格北向纵坐标',
    kano_f1: 'Q20_方言语音播报正向题',
    kano_d1: 'Q21_方言语音播报反向题',
    duration_sec: '问卷作答耗时秒数',
    gender_group: '受访者性别',
    age_stratum: '受访者年龄分层',
    subsidy_score: '社区适老评估综合积分',
    pkg_speed: '履约配送时效档位',
    pkg_trace: '品质溯源保障档位',
    pkg_price: '月度服务套餐价格',
  };
  return table;
}

function mountPanelInVm(extraProps = {}) {
  const table = extraProps.table ?? buildTwentyFourMethodSurveyFixture();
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
    sourceName: '二十四模全栈演练表.csv',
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
  if (typeof node === 'object') {
    if (node.type === 'Formula' || node.type === 'Tex') return `$${node.props?.tex ?? ''}$`;
    return vmText(node.props?.children);
  }
  return '';
}

function buildHeterogeneousUpliftFixture(n = 160) {
  const rng = makeRng(20264501);
  const randn = makeNormal(rng);
  const treatment = [];
  const x1 = [];
  const x2 = [];
  const outcome = [];
  for (let i = 0; i < n; i += 1) {
    const w = Math.floor(i / 2) % 2 === i % 2 ? 1 : 0;
    const f1 = Number((((Math.floor(i / 2) % 16) - 7.5) * 0.4 + 0.08 * randn()).toFixed(4));
    const f2 = Number((((Math.floor(i / 16) % 10) - 4.5) * 0.5).toFixed(4));
    const trueTau = f1 > 0.5 ? 4.2 : f2 > 0 ? 1.5 : -0.4;
    const y = Number((5.0 + 0.4 * f1 + 0.25 * f2 + w * trueTau + 0.22 * randn()).toFixed(5));
    treatment.push(w);
    x1.push(f1);
    x2.push(f2);
    outcome.push(y);
  }
  return { treatment, features: [x1, x2], outcome };
}

function buildOrthogonalConjointFixture(noiseScale = 0) {
  const rng = makeRng(20264502);
  const randn = makeNormal(rng);
  const speedLevels = ['标准达', '半日达', '即时达'];
  const speedTruePw = [-0.9, 0.1, 0.8]; // sum === 0
  const packLevels = ['简装', '精装'];
  const packTruePw = [-0.5, 0.5]; // sum === 0
  const priceTiers = [10, 20, 30, 40];
  const truePriceSlope = -0.16;
  const trueInterceptAtMean25 = 6.0;

  const speedVals = [];
  const packVals = [];
  const priceVals = [];
  const outcome = [];

  for (let rep = 0; rep < 4; rep += 1) {
    for (let s = 0; s < speedLevels.length; s += 1) {
      for (let k = 0; k < packLevels.length; k += 1) {
        for (let p = 0; p < priceTiers.length; p += 1) {
          const pr = priceTiers[p];
          const u =
            trueInterceptAtMean25 +
            speedTruePw[s] +
            packTruePw[k] +
            truePriceSlope * (pr - 25) +
            noiseScale * randn();
          speedVals.push(speedLevels[s]);
          packVals.push(packLevels[k]);
          priceVals.push(pr);
          outcome.push(u);
        }
      }
    }
  }

  return {
    outcome,
    price: priceVals,
    attributes: [
      { name: '配送速度', values: speedVals, levels: speedLevels },
      { name: '包装规格', values: packVals, levels: packLevels },
    ],
    speedTruePw,
    packTruePw,
    truePriceSlope,
  };
}

// ============================================================================
// Group A: Static Import Graph, Zero-Bundle-Impact, Pure LF & AST Hygiene (1–6)
// ============================================================================

test('1. uplift-qini-and-conjoint-wtp-weaver.ts value-imports only ./empirical-exhibit-weaver.ts and ./inference.ts with pure LF', () => {
  const raw = fs.readFileSync(WEAVER_PATH, 'utf8');
  assert.equal(raw.includes('\r'), false, 'weaver file must use pure LF');
  const sf = ts.createSourceFile(WEAVER_PATH, raw, ts.ScriptTarget.Latest, true);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      const named = node.importClause?.namedBindings;
      const hasValueElement =
        !named ||
        !ts.isNamedImports(named) ||
        named.elements.some(el => !el.isTypeOnly);
      if (hasValueElement) {
        valueImports.push(node.moduleSpecifier.text);
      }
    }
  });
  assert.deepEqual(
    valueImports.sort(),
    ['./empirical-exhibit-weaver.ts', './inference.ts'],
    `Unexpected runtime value imports: ${JSON.stringify(valueImports)}`,
  );
});

test('2. grand-finals-insert.ts value-imports only local pure analysis leaves including ./uplift-qini-and-conjoint-wtp-weaver.ts', () => {
  const raw = fs.readFileSync(BRIDGE_PATH, 'utf8');
  assert.equal(raw.includes('\r'), false, 'grand-finals-insert.ts must use pure LF');
  const sf = ts.createSourceFile(BRIDGE_PATH, raw, ts.ScriptTarget.Latest, true);
  const valueImports = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      valueImports.push(node.moduleSpecifier.text);
    }
  });
  assert.ok(valueImports.includes('./uplift-qini-and-conjoint-wtp-weaver.ts'));
  for (const spec of valueImports) {
    assert.ok(spec.startsWith('./'), `Forbidden external/React import in bridge: ${spec}`);
  }
});

test('3. GRAND_FINALS_METHODS and GRAND_FINALS_NODES lock >= 24 Champion methods and snapshotMethod codes', () => {
  assert.ok(GRAND_FINALS_METHODS.length >= 24);
  const m23 = GRAND_FINALS_METHODS.find(m => m.id === 'honest_uplift_qini_policy');
  const m24 = GRAND_FINALS_METHODS.find(m => m.id === 'conjoint_partworth_wtp');
  assert.ok(m23, 'honest_uplift_qini_policy must be registered');
  assert.ok(m24, 'conjoint_partworth_wtp must be registered');
  assert.equal(m23.snapshotMethod, 'honest-uplift-qini');
  assert.equal(m24.snapshotMethod, 'conjoint-wtp');
  assert.equal(GRAND_FINALS_NODES.honest_uplift_qini_policy, 'segments.cluster');
  assert.equal(GRAND_FINALS_NODES.conjoint_partworth_wtp, 'diagnosis.evaluation');
  assert.equal(UPLIFT_DEFAULT_ALPHA, 0.05);
  assert.equal(UPLIFT_DEFAULT_SPLIT_RATIO, 0.5);
  assert.equal(UPLIFT_DEFAULT_MAX_LEAVES, 4);
  assert.equal(UPLIFT_DEFAULT_MIN_LEAF_PER_ARM, 4);
  assert.equal(UPLIFT_DEFAULT_COST_THRESHOLD, 0);
  assert.equal(CONJOINT_DEFAULT_ALPHA, 0.05);
  assert.equal(CONJOINT_PRICE_SLOPE_EPS, -1e-6);
});

test('4. grandFinalsColumns separates all vs Likert-scaled columns accurately for honest_uplift_qini_policy and conjoint_partworth_wtp', () => {
  const c23 = grandFinalsColumns({
    method: 'honest_uplift_qini_policy',
    treatmentCol: 1,
    outcomeCol: 9,
    featureCols: [3, 6, 18],
  });
  assert.deepEqual(c23.all, [1, 9, 3, 6, 18]);
  assert.deepEqual(c23.scaled, [9]);

  const c24 = grandFinalsColumns({
    method: 'conjoint_partworth_wtp',
    attributeCols: [19, 20],
    priceCol: 21,
    outcomeCol: 9,
  });
  assert.deepEqual(c24.all, [19, 20, 21, 9]);
  assert.deepEqual(c24.scaled, [9]);
});

test('5. AST error & refusal literal audit across uplift-qini-and-conjoint-wtp-weaver.ts and grand-finals-insert.ts', () => {
  for (const filePath of [WEAVER_PATH, BRIDGE_PATH]) {
    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(FORBIDDEN_BRACKETS_RE.test(raw), false, `${filePath} has forbidden CJK brackets`);
    const sf = ts.createSourceFile(filePath, raw, ts.ScriptTarget.Latest, true);
    const checkNode = node => {
      if (ts.isThrowStatement(node) && node.expression && ts.isNewExpression(node.expression)) {
        const arg = node.expression.arguments?.[0];
        if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
          assertCleanAcademicText(arg.text, `${path.basename(filePath)}:throw`);
        }
      }
      node.forEachChild(checkNode);
    };
    sf.forEachChild(checkNode);
  }
});

test('6. GrandFinalsMethodsPanel.tsx AST hygiene, CSS module class existence & WCAG control audit across 24 methods', () => {
  const panelRaw = fs.readFileSync(PANEL_PATH, 'utf8');
  const cssRaw = fs.readFileSync(CSS_PATH, 'utf8');
  assert.equal(panelRaw.includes('\r'), false, 'GrandFinalsMethodsPanel.tsx must use pure LF');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(panelRaw), false);

  const definedClasses = new Set(
    Array.from(cssRaw.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/gu), m => m[1]),
  );
  for (const m of panelRaw.matchAll(/styles\.([A-Za-z_][A-Za-z0-9_-]*)/gu)) {
    assert.ok(definedClasses.has(m[1]), `Missing CSS class .${m[1]} in AdvancedMethods.module.css`);
  }

  const sf = ts.createSourceFile(
    'GrandFinalsMethodsPanel.tsx',
    panelRaw,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const visit = node => {
    if (ts.isJsxText(node)) {
      const txt = node.text.trim();
      if (txt) assert.equal(BANNED_JARGON_RE.test(txt), false, `JSX text jargon: ${txt}`);
    }
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'refused' &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      assertCleanAcademicText(node.initializer.text, 'panel:refused');
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
});

// ============================================================================
// Group B: Method 23 — Honest Sample-Splitting Uplift Tree & Qini Curve (7–23)
// ============================================================================

test('7. stratified honest sample split partitions W=1 and W=0 deterministically into disjoint 50%/50% S_tr and S_est', () => {
  const fix = buildHeterogeneousUpliftFixture(160);
  const res = computeHonestPolicyTreeUplift({
    ...fix,
    featureLabels: ['响应评分', '活跃指数'],
    treatmentLabel: '定向券发放',
    outcomeLabel: '月复购频次',
  });
  assert.equal(res.nValid, 160);
  assert.equal(res.nTrain, 80);
  assert.equal(res.nEst, 80);
  assert.equal(res.nTrainTreated, 40);
  assert.equal(res.nTrainControl, 40);
  assert.equal(res.nEstTreated, 40);
  assert.equal(res.nEstControl, 40);
  assert.equal(res.honestSplitVerified, true);
  assert.equal(res.verificationCode, UPLIFT_HONEST_SPLIT_CODE);
  const sumLeafEst = res.leaves.reduce((s, l) => s + l.nEstTotal, 0);
  const sumLeafTr = res.leaves.reduce((s, l) => s + l.nTrainTotal, 0);
  assert.equal(sumLeafEst, res.nEst);
  assert.equal(sumLeafTr, res.nTrain);
});

test('8. heterogeneous treatment DGP recovers ranked leaves, positive AUUC > 0, and top30Lift > 1.3', () => {
  const fix = buildHeterogeneousUpliftFixture(160);
  const res = computeHonestPolicyTreeUplift(fix);
  assert.ok(res.leafCount >= 2 && res.leafCount <= 4);
  assert.ok(res.auuc > 0.18, `Expected positive AUUC > 0.18, got ${res.auuc}`);
  assert.ok(res.top30Lift > 1.35, `Expected top30Lift > 1.35, got ${res.top30Lift}`);
  assert.equal(res.top30Lift, res.top30UpliftGain);
  assert.ok(res.leaves[0].tauEst > res.leaves[res.leaves.length - 1].tauEst);
  assert.deepEqual(res.warningCodes, []);
});

test('9. honest out-of-sample protection: perturbing S_est outcomes leaves tree split conditions 100% unchanged', () => {
  const fix = buildHeterogeneousUpliftFixture(120);
  const base = computeHonestPolicyTreeUplift(fix);

  // Identify odd-ranked arm rows (which belong strictly to S_est when splitRatio = 0.5)
  let seen1 = 0;
  let seen0 = 0;
  const perturbedY = fix.outcome.map((y, idx) => {
    const w = fix.treatment[idx];
    const armRank = w === 1 ? seen1++ : seen0++;
    return armRank % 2 === 1 ? y + (w === 1 ? 1.5 : -0.5) : y;
  });

  const pert = computeHonestPolicyTreeUplift({ ...fix, outcome: perturbedY });
  assert.deepEqual(
    pert.leaves.map(l => l.conditions),
    base.leaves.map(l => l.conditions),
    'Tree structure must depend ONLY on S_tr, never on S_est outcomes',
  );
  assert.deepEqual(
    pert.leaves.map(l => l.tauTrain),
    base.leaves.map(l => l.tauTrain),
  );
  assert.notDeepEqual(
    pert.leaves.map(l => l.tauEst),
    base.leaves.map(l => l.tauEst),
  );
});

test('10. constant homogeneous treatment effect yields tauEst === 2.5 across leaves, AUUC === 0 and top30Lift === 1.0', () => {
  const treatment = [];
  const x1 = [];
  const outcome = [];
  for (let i = 0; i < 120; i += 1) {
    const w = i % 2 === 0 ? 1 : 0;
    const f = (i % 15) - 7;
    // Slight heterogeneity ONLY on train rows vs exact constant 2.5 on est rows
    treatment.push(w);
    x1.push(f);
    outcome.push(10 + 0.5 * f + 2.5 * w);
  }
  const res = computeHonestPolicyTreeUplift({
    treatment,
    features: [x1],
    outcome,
  });
  assert.ok(Math.abs(res.overallAteEst - 2.5) < 1e-9);
  assert.ok(Math.abs(res.auuc) < 1e-11, `Expected AUUC === 0, got ${res.auuc}`);
  assert.ok(Math.abs(res.top30Lift - 1.0) < 1e-9);
});

test('11. inverted out-of-sample uplift ranking triggers UPLIFT_QINI_AUUC_NONPOSITIVE warning with restrained prose', () => {
  const treatment = [];
  const x1 = [];
  const outcome = [];
  let c1 = 0;
  let c0 = 0;
  for (let i = 0; i < 120; i += 1) {
    const w = i % 2 === 0 ? 1 : 0;
    const armRank = w === 1 ? c1++ : c0++;
    const isTrain = armRank % 2 === 0;
    const f = i < 60 ? -1 : 1;
    // Train sees positive uplift on f > 0, while Est has inverted uplift so out-of-sample Qini < random
    const tau = isTrain ? (f > 0 ? 3.0 : 0.2) : f > 0 ? -0.5 : 2.5;
    treatment.push(w);
    x1.push(f + (i % 5) * 0.01);
    outcome.push(5 + w * tau + (i % 3) * 0.05);
  }
  const res = computeHonestPolicyTreeUplift({ treatment, features: [x1], outcome });
  assert.ok(res.auuc <= 0);
  assert.ok(res.warningCodes.includes(UPLIFT_NONPOSITIVE_AUUC_WARNING));
  assert.ok(res.nonCausalInterpretation.includes('不宜强推'));
});

test('12. high marginal costThreshold exceeding all leaf tauEst triggers UPLIFT_NO_LEAF_EXCEEDS_COST', () => {
  const fix = buildHeterogeneousUpliftFixture(120);
  const res = computeHonestPolicyTreeUplift({ ...fix, costThreshold: 25.0 });
  assert.ok(res.warningCodes.includes(UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING));
  assert.equal(res.targetedLeafCount, 0);
  assert.equal(res.targetedPopShare, 0);
  assert.equal(res.policyNetValue, 0);
  assert.ok(res.treatAllNetValue < 0);
  assert.ok(res.policyGainOverTreatAll > 0);
});

test('13. intermediate costThreshold targets only tauEst > c leaves and guarantees policyGainOverTreatAll >= 0', () => {
  const fix = buildHeterogeneousUpliftFixture(160);
  const res = computeHonestPolicyTreeUplift({ ...fix, costThreshold: 1.0 });
  assert.ok(res.targetedLeafCount >= 1 && res.targetedLeafCount < res.leafCount);
  assert.ok(res.targetedPopShare > 0 && res.targetedPopShare < 1);
  assert.ok(res.policyGainOverTreatAll >= 0);
  for (const lf of res.leaves) {
    assert.equal(lf.recommendTarget, lf.tauEst > 1.0);
    assert.ok(Math.abs(lf.netGainAfterCost - (lf.tauEst - 1.0)) < 1e-12);
  }
});

test('14. maxLeaves parameter (2, 3, 4) strictly caps leaf count while enforcing minLeafPerArm in both S_tr and S_est', () => {
  const fix = buildHeterogeneousUpliftFixture(160);
  for (const maxLeaves of [2, 3, 4]) {
    const res = computeHonestPolicyTreeUplift({ ...fix, maxLeaves, minLeafPerArm: 5 });
    assert.ok(res.leafCount <= maxLeaves);
    for (const lf of res.leaves) {
      assert.ok(lf.nTrainTreated >= 5 && lf.nTrainControl >= 5);
      assert.ok(lf.nEstTreated >= 5 && lf.nEstControl >= 5);
    }
  }
});

test('15. unsplittable constant feature emits UPLIFT_SINGLE_ROOT_NO_SPLIT cleanly without throwing', () => {
  const treatment = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 1 : 0));
  const constFeat = new Array(40).fill(3.0);
  const outcome = treatment.map((w, i) => 4.0 + 1.5 * w + (i % 5) * 0.2);
  const res = computeHonestPolicyTreeUplift({
    treatment,
    features: [constFeat],
    outcome,
  });
  assert.equal(res.leafCount, 1);
  assert.ok(res.warningCodes.includes(UPLIFT_SINGLE_ROOT_WARNING));
});

test('16. outcome shift invariance: adding +50 to all Y leaves tauTrain, tauEst, seWelch, auuc and top30Lift invariant', () => {
  const fix = buildHeterogeneousUpliftFixture(120);
  const base = computeHonestPolicyTreeUplift(fix);
  const shifted = computeHonestPolicyTreeUplift({
    ...fix,
    outcome: fix.outcome.map(y => y + 50),
  });
  assert.ok(Math.abs(shifted.auuc - base.auuc) < 1e-10);
  assert.ok(Math.abs(shifted.top30Lift - base.top30Lift) < 1e-10);
  for (let i = 0; i < base.leaves.length; i += 1) {
    assert.ok(Math.abs(shifted.leaves[i].tauEst - base.leaves[i].tauEst) < 1e-10);
    assert.ok(Math.abs(shifted.leaves[i].seWelch - base.leaves[i].seWelch) < 1e-10);
  }
});

test('17. positive outcome scale equivariance: scaling Y and costThreshold by 3.0 scales tauEst, seWelch, auuc and policyNetValue by 3.0', () => {
  const fix = buildHeterogeneousUpliftFixture(120);
  const base = computeHonestPolicyTreeUplift({ ...fix, costThreshold: 0.8 });
  const scaled = computeHonestPolicyTreeUplift({
    ...fix,
    outcome: fix.outcome.map(y => y * 3.0),
    costThreshold: 2.4,
  });
  assert.ok(Math.abs(scaled.auuc - 3.0 * base.auuc) < 1e-9);
  assert.ok(Math.abs(scaled.policyNetValue - 3.0 * base.policyNetValue) < 1e-9);
  assert.ok(Math.abs(scaled.top30Lift - base.top30Lift) < 1e-9);
  assert.ok(Math.abs(scaled.leaves[0].pValue - base.leaves[0].pValue) < 1e-9);
});

test('18. string binary treatment labels and boolean treatment values match {0,1} encoding identically', () => {
  const fix = buildHeterogeneousUpliftFixture(80);
  const numRes = computeHonestPolicyTreeUplift(fix);
  const boolRes = computeHonestPolicyTreeUplift({
    ...fix,
    treatment: fix.treatment.map(w => w === 1),
  });
  const strRes = computeHonestPolicyTreeUplift({
    ...fix,
    treatment: fix.treatment.map(w => (w === 1 ? 'B_干预组' : 'A_对照组')),
  });
  assert.ok(Math.abs(boolRes.auuc - numRes.auuc) < 1e-12);
  assert.ok(Math.abs(strRes.auuc - numRes.auuc) < 1e-12);
});

test('19. Qini curve boundary and grid properties: starts at (0,0), ends at (1, overallAteEst), contains 0.3 decile', () => {
  const fix = buildHeterogeneousUpliftFixture(120);
  const res = computeHonestPolicyTreeUplift(fix);
  assert.equal(res.qiniCurve[0].targetedFraction, 0);
  assert.equal(res.qiniCurve[0].cumulativeGain, 0);
  const last = res.qiniCurve[res.qiniCurve.length - 1];
  assert.equal(last.targetedFraction, 1);
  assert.ok(Math.abs(last.cumulativeGain - res.overallAteEst) < 1e-12);
  assert.ok(Math.abs(last.netOverRandom) < 1e-12);
  const pt30 = res.qiniCurve.find(pt => Math.abs(pt.targetedFraction - 0.3) < 1e-9);
  assert.ok(pt30, 'qiniCurve must include p = 0.30 knot');
  assert.ok(Math.abs(pt30.cumulativeGain - res.qiniAt30) < 1e-12);
});

test('20. row-wise missingness screening excludes incomplete records without imputation', () => {
  const fix = buildHeterogeneousUpliftFixture(90);
  const dirtyT = [...fix.treatment, null, 1];
  const dirtyY = [...fix.outcome, 5.2, Number.NaN];
  const dirtyF0 = [...fix.features[0], 0.5, 0.2];
  const dirtyF1 = [...fix.features[1], 0.1, null];
  const cleanRes = computeHonestPolicyTreeUplift(fix);
  const dirtyRes = computeHonestPolicyTreeUplift({
    treatment: dirtyT,
    outcome: dirtyY,
    features: [dirtyF0, dirtyF1],
  });
  assert.equal(dirtyRes.nTotal, 92);
  assert.equal(dirtyRes.nValid, 90);
  assert.equal(dirtyRes.excludedMissingCount, 2);
  assert.equal(dirtyRes.auuc, cleanRes.auuc);
});

test('21. computeHonestUpliftQiniPolicy and buildHonestUpliftBooktabs aliases match computeHonestPolicyTreeUplift identically', () => {
  const fix = buildHeterogeneousUpliftFixture(80);
  const r1 = computeHonestPolicyTreeUplift(fix);
  const r2 = computeHonestUpliftQiniPolicy(fix);
  const r3 = buildHonestUpliftBooktabs(fix);
  assert.equal(r1.markdown, r2.markdown);
  assert.equal(r1.latexBooktabs, r3.latexBooktabs);
});

test('22. computeHonestPolicyTreeUplift rejects malformed inputs with pure Chinese errors', () => {
  for (const badFn of [
    () => computeHonestPolicyTreeUplift({ treatment: [0, 1], outcome: [1, 2], features: [[1, 2]] }),
    () =>
      computeHonestPolicyTreeUplift({
        treatment: new Array(30).fill(1),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        features: [Array.from({ length: 30 }, (_, i) => i)],
      }),
    () =>
      computeHonestPolicyTreeUplift({
        treatment: Array.from({ length: 30 }, (_, i) => i % 3),
        outcome: Array.from({ length: 30 }, (_, i) => i),
        features: [Array.from({ length: 30 }, (_, i) => i)],
      }),
    () =>
      computeHonestPolicyTreeUplift({
        treatment: Array.from({ length: 30 }, (_, i) => i % 2),
        outcome: new Array(30).fill(5),
        features: [Array.from({ length: 30 }, (_, i) => i)],
      }),
    () =>
      computeHonestPolicyTreeUplift({
        ...buildHeterogeneousUpliftFixture(60),
        alpha: 0.8,
      }),
  ]) {
    assert.throws(badFn, err => {
      assertCleanAcademicText(err.message, 'uplift-error');
      return /[\u4e00-\u9fa5]/u.test(err.message);
    });
  }
});

test('23. computeQuickUpliftQiniFromSurveyRows supports both (table) and (rows, headers) plus median dichotomization', () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const s1 = computeQuickUpliftQiniFromSurveyRows(table, {
    treatmentCol: 1,
    outcomeCol: 9,
    featureCols: [3, 6],
  });
  const s2 = computeQuickUpliftFromSurveyRows(table.rows, table.headers, {
    columnLabels: table.columnLabels,
    treatmentCol: 1,
    outcomeCol: 9,
    featureCols: [3, 6],
  });
  assert.ok(s1 && s2);
  assert.equal(s1.dichotomizedTreatment, false);
  assert.equal(s1.auuc, s2.auuc);
  assertCleanAcademicText(s1.summaryText, 'quick-uplift-summary');

  // Likert-only table with zero binary columns -> auto median dichotomization
  const likertHeaders = ['q1', 'q2', 'q3', 'q4'];
  const likertRows = Array.from({ length: 60 }, (_, i) => [
    String((i % 5) + 1),
    String(((i * 2) % 5) + 1),
    String(((i * 3) % 5) + 1),
    String((2 + 0.6 * ((i % 5) + 1) + 0.3 * (i % 4)).toFixed(2)),
  ]);
  const sMed = computeQuickUpliftQiniFromSurveyRows(likertRows, likertHeaders);
  assert.ok(sMed);
  assert.equal(sMed.dichotomizedTreatment, true);
  assert.equal(computeQuickUpliftQiniFromSurveyRows([], []), null);
});

// ============================================================================
// Group C: Method 24 — Conjoint Part-Worth, RI%, WTP & MNL Shares (24–40)
// ============================================================================

test('24. noiseless orthogonal conjoint DGP recovers exact zero-sum part-worths, priceSlope and WTP to 9+ decimals', () => {
  const fix = buildOrthogonalConjointFixture(0);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.equal(res.nValid, 96);
  assert.ok(Math.abs(res.rSquared - 1.0) < 1e-10);
  assert.ok(Math.abs(res.priceSlope - fix.truePriceSlope) < 1e-10);
  assert.equal(res.priceSlopeValid, true);
  assert.equal(res.wtpValid, true);

  const speedPws = res.levelPartWorths.filter(r => r.attributeIndex === 0).map(r => r.partWorth);
  const packPws = res.levelPartWorths.filter(r => r.attributeIndex === 1).map(r => r.partWorth);
  for (let i = 0; i < 3; i += 1) {
    assert.ok(Math.abs(speedPws[i] - fix.speedTruePw[i]) < 1e-10);
  }
  for (let i = 0; i < 2; i += 1) {
    assert.ok(Math.abs(packPws[i] - fix.packTruePw[i]) < 1e-10);
  }

  // Upgrade from '标准达' (-0.9) to '即时达' (+0.8): Δu = 1.7, WTP = -1.7 / (-0.16) = 10.625
  const topSpeed = res.levelPartWorths.find(
    r => r.attributeName === '配送速度' && r.levelLabel === '即时达',
  );
  assert.ok(topSpeed && topSpeed.wtp !== null);
  assert.ok(Math.abs(topSpeed.wtp - 10.625) < 1e-9);
});

test('25. zero-sum constraint holds across every discrete attribute including omitted -1 effect-coded base row', () => {
  const fix = buildOrthogonalConjointFixture(0.25);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  for (let a = 0; a < fix.attributes.length; a += 1) {
    const lvls = res.levelPartWorths.filter(r => r.attributeIndex === a);
    const sumPw = lvls.reduce((s, r) => s + r.partWorth, 0);
    assert.ok(Math.abs(sumPw) < 1e-11, `Expected zero sum for attr ${a}, got ${sumPw}`);
    assert.equal(lvls[lvls.length - 1].isEffectBaseRow, true);
    assert.ok(lvls[lvls.length - 1].sePartWorth > 0);
  }
});

test('26. attribute Relative Importance RI% across discrete attributes + price sums strictly to 100.0%', () => {
  const fix = buildOrthogonalConjointFixture(0.2);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const sumRi = res.attributeImportance.reduce((s, a) => s + a.relativeImportancePct, 0);
  assert.ok(Math.abs(sumRi - 100.0) < 1e-10);
  const sumNonPriceRi = res.attributeImportance
    .filter(a => !a.isPrice)
    .reduce((s, a) => s + (a.nonPriceImportancePct ?? 0), 0);
  assert.ok(Math.abs(sumNonPriceRi - 100.0) < 1e-10);
});

test('27. positive price slope triggers CONJOINT_PRICE_SLOPE_NONNEGATIVE circuit breaker with wtp = null', () => {
  const fix = buildOrthogonalConjointFixture(0.1);
  // Flip price effect upward so higher price artificially increases score
  const upwardOutcome = fix.outcome.map((y, idx) => y + 0.45 * (fix.price[idx] - 25));
  const res = computeConjointPartWorthAndWtp({
    outcome: upwardOutcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.ok(res.priceSlope > 0);
  assert.equal(res.priceSlopeValid, false);
  assert.equal(res.wtpValid, false);
  assert.ok(res.warningCodes.includes(CONJOINT_PRICE_SLOPE_WARNING));
  for (const rw of res.levelPartWorths) {
    assert.equal(rw.wtp, null);
    assert.equal(rw.seWtp, null);
  }
  assert.ok(res.nonCausalInterpretation.includes('熔断'));
});

test('28. zero price sensitivity (beta_price === 0) triggers CONJOINT_PRICE_SLOPE_NONNEGATIVE without division by zero', () => {
  const fix = buildOrthogonalConjointFixture(0);
  const flatPriceOutcome = fix.outcome.map((y, idx) => y - fix.truePriceSlope * (fix.price[idx] - 25));
  const res = computeConjointPartWorthAndWtp({
    outcome: flatPriceOutcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.ok(Math.abs(res.priceSlope) < 1e-10);
  assert.equal(res.priceSlopeValid, false);
  assert.ok(res.warningCodes.includes(CONJOINT_PRICE_SLOPE_WARNING));
  assert.ok(res.levelPartWorths.every(r => r.wtp === null));
});

test('29. custom referenceLevel shifts deltaFromRef and wtp cleanly while preserving partWorth and RI%', () => {
  const fix = buildOrthogonalConjointFixture(0.15);
  const rDefault = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const rMidRef = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: [
      { ...fix.attributes[0], referenceLevel: '半日达' },
      fix.attributes[1],
    ],
  });
  assert.deepEqual(
    rMidRef.levelPartWorths.map(r => r.partWorth),
    rDefault.levelPartWorths.map(r => r.partWorth),
  );
  const midRow = rMidRef.levelPartWorths.find(r => r.levelLabel === '半日达');
  assert.equal(midRow.isReference, true);
  assert.equal(midRow.wtp, 0);
});

test('30. currency rescaling equivariance: scaling price by 10 divides priceSlope by 10 and scales WTP by 10', () => {
  const fix = buildOrthogonalConjointFixture(0.2);
  const base = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const scaled = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price.map(p => p * 10),
    attributes: fix.attributes,
  });
  assert.ok(Math.abs(scaled.priceSlope * 10 - base.priceSlope) < 1e-10);
  assert.ok(Math.abs(scaled.marketShares.improved - base.marketShares.improved) < 1e-10);
  for (let i = 0; i < base.levelPartWorths.length; i += 1) {
    assert.ok(Math.abs((scaled.levelPartWorths[i].wtp ?? 0) - 10 * (base.levelPartWorths[i].wtp ?? 0)) < 1e-8);
    assert.ok(Math.abs((scaled.levelPartWorths[i].seWtp ?? 0) - 10 * (base.levelPartWorths[i].seWtp ?? 0)) < 1e-8);
  }
});

test('31. outcome shift invariance: adding +20 to preference ratings leaves partWorth, priceSlope, WTP, RI% and MNL shares invariant', () => {
  const fix = buildOrthogonalConjointFixture(0.2);
  const base = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const shifted = computeConjointPartWorthAndWtp({
    outcome: fix.outcome.map(y => y + 20),
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.ok(Math.abs(shifted.interceptAtMeanPrice - (base.interceptAtMeanPrice + 20)) < 1e-9);
  assert.ok(Math.abs(shifted.priceSlope - base.priceSlope) < 1e-10);
  assert.ok(Math.abs(shifted.marketShares.improved - base.marketShares.improved) < 1e-10);
  for (let i = 0; i < base.levelPartWorths.length; i += 1) {
    assert.ok(Math.abs((shifted.levelPartWorths[i].wtp ?? 0) - (base.levelPartWorths[i].wtp ?? 0)) < 1e-9);
  }
});

test('32. HC1 and OLS Delta-method SEs for WTP are positive and finite on noisy conjoint data', () => {
  const fix = buildOrthogonalConjointFixture(0.35);
  const rHc1 = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
    seMode: 'hc1',
  });
  const rOls = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
    seMode: 'ols',
  });
  for (const rw of rHc1.levelPartWorths) {
    if (!rw.isReference) {
      assert.ok((rw.seWtp ?? 0) > 0 && Number.isFinite(rw.seWtp));
      assert.ok((rw.ciLowerWtp ?? 0) < (rw.wtp ?? 0) && (rw.wtp ?? 0) < (rw.ciUpperWtp ?? 0));
    }
  }
  for (const rw of rOls.levelPartWorths) {
    if (!rw.isReference) {
      assert.ok((rw.seWtp ?? 0) > 0 && Number.isFinite(rw.seWtp));
    }
  }
});

test('33. MNL market share simulation across default 3 scenarios sums strictly to 100.0% with improved > baseline', () => {
  const fix = buildOrthogonalConjointFixture(0.15);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.equal(res.marketScenarios.length, 3);
  const sumShare = res.marketScenarios.reduce((s, sc) => s + sc.sharePct, 0);
  assert.ok(Math.abs(sumShare - 100.0) < 1e-10);
  assert.ok(res.marketShares.improved > res.marketShares.balanced);
  assert.ok(res.marketShares.balanced > res.marketShares.baseline);
  assert.ok(res.marketShares.netGainPct > 25);
});

test('34. custom multi-package scenarios input computes exact softmax MNL shares summing to 100.0%', () => {
  const fix = buildOrthogonalConjointFixture(0);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
    scenarios: [
      {
        name: '普惠引流款',
        role: 'baseline',
        attributeLevels: { 配送速度: '标准达', 包装规格: '简装' },
        price: 12,
      },
      {
        name: '旗舰尊享款',
        role: 'improved',
        attributeLevels: { 配送速度: '即时达', 包装规格: '精装' },
        price: 22,
      },
    ],
  });
  assert.equal(res.marketScenarios.length, 2);
  assert.ok(Math.abs(res.marketShares.baseline + res.marketShares.improved - 100.0) < 1e-10);
  // ΔU = (0.8 - (-0.9)) + (0.5 - (-0.5)) + (-0.16)*(22 - 12) = 1.7 + 1.0 - 1.6 = +1.1 > 0
  const expectedImproved = (100 * Math.exp(1.1)) / (1 + Math.exp(1.1));
  assert.ok(Math.abs(res.marketShares.improved - expectedImproved) < 1e-8);
});

test('35. high-noise low-R2 conjoint dataset emits CONJOINT_LOW_EXPLANATORY_FIT warning cleanly', () => {
  const fix = buildOrthogonalConjointFixture(60.0);
  const res = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  assert.ok(res.rSquared < 0.1);
  assert.ok(res.warningCodes.includes(CONJOINT_LOW_FIT_WARNING));
});

test('36. row-wise missingness screening in computeConjointPartWorthAndWtp drops incomplete cards without imputation', () => {
  const fix = buildOrthogonalConjointFixture(0.1);
  const cleanRes = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const dirtyRes = computeConjointPartWorthAndWtp({
    outcome: [...fix.outcome, null, 5.5],
    price: [...fix.price, 20, Number.NaN],
    attributes: [
      { ...fix.attributes[0], values: [...fix.attributes[0].values, '标准达', ''] },
      { ...fix.attributes[1], values: [...fix.attributes[1].values, '简装', '精装'] },
    ],
  });
  assert.equal(dirtyRes.nTotal, 98);
  assert.equal(dirtyRes.nValid, 96);
  assert.equal(dirtyRes.excludedMissingCount, 2);
  assert.equal(dirtyRes.priceSlope, cleanRes.priceSlope);
});

test('37. computeConjointPartworthWtp and buildConjointPartWorthBooktabs aliases match identically', () => {
  const fix = buildOrthogonalConjointFixture(0.2);
  const inp = { outcome: fix.outcome, price: fix.price, attributes: fix.attributes };
  const r1 = computeConjointPartWorthAndWtp(inp);
  const r2 = computeConjointPartworthWtp(inp);
  const r3 = buildConjointPartWorthBooktabs(inp);
  assert.equal(r1.markdown, r2.markdown);
  assert.equal(r1.latexBooktabs, r3.latexBooktabs);
});

test('38. computeConjointPartWorthAndWtp rejects malformed inputs with pure Chinese errors', () => {
  const fix = buildOrthogonalConjointFixture(0.1);
  for (const badFn of [
    () =>
      computeConjointPartWorthAndWtp({
        outcome: [1, 2, 3],
        price: [10, 20, 30],
        attributes: [{ name: '速度', values: ['快', '慢', '快'] }],
      }),
    () =>
      computeConjointPartWorthAndWtp({
        outcome: fix.outcome,
        price: new Array(fix.outcome.length).fill(25),
        attributes: fix.attributes,
      }),
    () =>
      computeConjointPartWorthAndWtp({
        outcome: fix.outcome,
        price: fix.price,
        attributes: [{ name: '单一水平', values: new Array(fix.outcome.length).fill('固定档') }],
      }),
    () =>
      computeConjointPartWorthAndWtp({
        outcome: fix.outcome,
        price: fix.price,
        attributes: [fix.attributes[0], { name: '完全共线副本', values: fix.attributes[0].values }],
      }),
  ]) {
    assert.throws(badFn, err => {
      assertCleanAcademicText(err.message, 'conjoint-error');
      return /[\u4e00-\u9fa5]/u.test(err.message);
    });
  }
});

test('39. simulateConjointFromAttributes produces deterministic downward priceSlope < 0 and closed 100% RI%', () => {
  const sim1 = simulateConjointFromAttributes({
    attributes: [
      { name: '响应速度', levels: ['次日', '当日', '小时达'] },
      { name: '售后保障', levels: ['7天退换', '365天只换不修'] },
    ],
    priceLevels: [19, 29, 39],
    seed: 202645,
    respondents: 120,
  });
  const sim2 = simulateConjointFromAttributes({
    attributes: [
      { name: '响应速度', levels: ['次日', '当日', '小时达'] },
      { name: '售后保障', levels: ['7天退换', '365天只换不修'] },
    ],
    priceLevels: [19, 29, 39],
    seed: 202645,
    respondents: 120,
  });
  assert.equal(sim1.simulated, true);
  assert.equal(sim1.priceSlopeValid, true);
  assert.ok(sim1.priceSlope < 0);
  assert.equal(sim1.priceSlope, sim2.priceSlope);
  const sumRi = sim1.relativeImportance.reduce((s, r) => s + r.riPct, 0);
  assert.ok(Math.abs(sumRi - 100.0) < 1e-9);
  assert.ok(sim1.note.includes('教学预演模拟'));
  assertCleanAcademicText(sim1.summaryText, 'sim-conjoint-summary');
});

test('40. computeQuickConjointWtpFromDesign handles dimension arrays, questionnaires, and undefined fallback cleanly', () => {
  const fromStrings = computeQuickConjointWtpFromDesign(['冷链时效', '溯源认证', '社群团长服务']);
  const fromQuestions = computeQuickConjointWtpFromDesign({
    questions: [
      { title: '您偏好的助餐配送方式', options: ['站点自提', '楼道集中送', '入户送餐'] },
      { title: '您关注的营养配比服务', options: ['常规家常菜', '低糖低盐定制餐'] },
    ],
  });
  const fromEmpty = computeQuickConjointWtpFromDesign(undefined);
  for (const res of [fromStrings, fromQuestions, fromEmpty]) {
    assert.equal(res.priceSlopeValid, true);
    assert.ok(res.marketShares.improved > res.marketShares.baseline);
    assertCleanAcademicText(res.summaryText, 'design-conjoint-summary');
  }
});

// ============================================================================
// Group D: 24-Method grand-finals-insert.ts Bridge, OMML & Snapshots (41–49)
// ============================================================================

test('41. honest_uplift_qini_policy routes to segments.cluster and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const { run, insert, snapshot } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'honest_uplift_qini_policy',
      treatmentCol: 1,
      outcomeCol: 9,
      featureCols: [3, 6, 18],
    },
    table,
    { name: '二十四法实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.equal(run.snapshotMethod, 'honest-uplift-qini');
  assert.equal(run.node, 'segments.cluster');
  assert.equal(snapshot.method, 'honest-uplift-qini');
  assert.ok(parseResultSnapshot(snapshot));

  let doc = parseEditorContent(createEditorContent());
  doc = applyReportInsert(doc, insert).content;
  await verifyResearchQuality(doc.quality);
});

test('42. conjoint_partworth_wtp routes to diagnosis.evaluation and verifies SHA-256 ResultSnapshot', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const { run, insert, snapshot } = await computeAndBuildGrandFinalsBundle(
    {
      method: 'conjoint_partworth_wtp',
      attributeCols: [19, 20],
      priceCol: 21,
      outcomeCol: 9,
    },
    table,
    { name: '二十四法实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.equal(run.snapshotMethod, 'conjoint-wtp');
  assert.equal(run.node, 'diagnosis.evaluation');
  assert.equal(snapshot.method, 'conjoint-wtp');
  assert.ok(parseResultSnapshot(snapshot));

  let doc = parseEditorContent(createEditorContent());
  doc = applyReportInsert(doc, insert).content;
  await verifyResearchQuality(doc.quality);
});

test('43. runGrandFinalsMethod returns pure Chinese refused messages on invalid Uplift and Conjoint specs', () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const badSpecs = [
    { method: 'honest_uplift_qini_policy', treatmentCol: 1, outcomeCol: 9, featureCols: [] },
    { method: 'honest_uplift_qini_policy', treatmentCol: 9, outcomeCol: 9, featureCols: [3] },
    { method: 'conjoint_partworth_wtp', attributeCols: [], priceCol: 21, outcomeCol: 9 },
    { method: 'conjoint_partworth_wtp', attributeCols: [18], priceCol: 21, outcomeCol: 9 }, // col 18 has > 10 continuous values!
  ];
  for (const spec of badSpecs) {
    const out = runGrandFinalsMethod(spec, table, ['-99']);
    assert.ok('refused' in out, `Expected refused for ${JSON.stringify(spec)}`);
    assertCleanAcademicText(out.refused, 'refused-msg');
  }
});

test('44. simulated source flag appends honest simulation warning into ResultSnapshot for Uplift and Conjoint', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
  for (const spec of [
    { method: 'honest_uplift_qini_policy', treatmentCol: 1, outcomeCol: 9, featureCols: [3, 6] },
    { method: 'conjoint_partworth_wtp', attributeCols: [19, 20], priceCol: 21, outcomeCol: 9 },
  ]) {
    const { snapshot } = await computeAndBuildGrandFinalsBundle(spec, table, {
      name: '模拟数据.csv',
      hash: VALID_HEX_HASH,
      simulated: true,
    });
    assert.ok(snapshot.warnings.some(w => w.includes('模拟')));
  }
});

test('45. 100% of display formulas across ALL 24 Grand-Finals methods convert cleanly to Word OMML XML and pass verifyResearchQuality', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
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
    { method: 'honest_uplift_qini_policy', treatmentCol: 1, outcomeCol: 9, featureCols: [3, 6, 18] },
    { method: 'conjoint_partworth_wtp', attributeCols: [19, 20], priceCol: 21, outcomeCol: 9 },
  ];
  assert.equal(specs.length, 24);

  const docs = [
    parseEditorContent(createEditorContent()),
    parseEditorContent(createEditorContent()),
    parseEditorContent(createEditorContent()),
    parseEditorContent(createEditorContent()),
  ];

  for (let i = 0; i < specs.length; i += 1) {
    const bundle = await computeAndBuildGrandFinalsBundle(specs[i], table, {
      name: '二十四模大满贯实测.csv',
      hash: VALID_HEX_HASH,
      simulated: false,
    });
    for (const tex of bundle.run.writing.formulas) {
      assert.equal(texProblem(tex), null, `${specs[i].method} formula problem: ${tex}`);
      const omml = texToOmml(tex);
      assert.ok(omml.includes('<m:r>') || omml.includes('<m:f>'));
    }
    const bucket = Math.floor(i / 6);
    docs[bucket] = applyReportInsert(docs[bucket], bundle.insert).content;
  }

  const totalSnapshots = docs.reduce((acc, d) => acc + (d.quality?.results.length ?? 0), 0);
  assert.equal(totalSnapshots, 24);
  for (const d of docs) {
    await verifyResearchQuality(d.quality);
  }
});

test('46. custom maxLeaves, costThreshold, seMode = ols and currencyUnit propagate cleanly through bundle builder', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const up = await computeAndBuildGrandFinalsBundle(
    {
      method: 'honest_uplift_qini_policy',
      treatmentCol: 1,
      outcomeCol: 9,
      featureCols: [3, 6],
      maxLeaves: 2,
      costThreshold: 0.35,
    },
    table,
    { name: '二十四法实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(up.run.writing.table.note.includes('c = 0.3500'));

  const cj = await computeAndBuildGrandFinalsBundle(
    {
      method: 'conjoint_partworth_wtp',
      attributeCols: [19, 20],
      priceCol: 21,
      outcomeCol: 9,
      seMode: 'ols',
      currencyUnit: '港元',
    },
    table,
    { name: '二十四法实测.csv', hash: VALID_HEX_HASH, simulated: false },
  );
  assert.ok(cj.run.writing.table.note.includes('OLS'));
  assert.ok(cj.run.writing.table.headers.some(h => h.includes('港元')));
});

test('47. all generated Uplift and Conjoint prose, captions, notes and cells pass strict academic purity check', async () => {
  const table = buildTwentyFourMethodSurveyFixture();
  for (const spec of [
    { method: 'honest_uplift_qini_policy', treatmentCol: 1, outcomeCol: 9, featureCols: [3, 6] },
    { method: 'conjoint_partworth_wtp', attributeCols: [19, 20], priceCol: 21, outcomeCol: 9 },
  ]) {
    const { run } = await computeAndBuildGrandFinalsBundle(spec, table, {
      name: '二十四法实测.csv',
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

test('48. re-exported symbols from grand-finals-insert.ts expose all Wave 45 constants and builders cleanly', () => {
  assert.equal(typeof grandFinalsInsertMod.computeHonestPolicyTreeUplift, 'function');
  assert.equal(typeof grandFinalsInsertMod.computeConjointPartWorthAndWtp, 'function');
  assert.equal(typeof grandFinalsInsertMod.computeQuickUpliftQiniFromSurveyRows, 'function');
  assert.equal(typeof grandFinalsInsertMod.simulateConjointFromAttributes, 'function');
  assert.equal(typeof grandFinalsInsertMod.computeQuickConjointWtpFromDesign, 'function');
  assert.equal(grandFinalsInsertMod.UPLIFT_HONEST_SPLIT_CODE, 'UPLIFT_HONEST_SPLIT_VERIFIED');
  assert.equal(grandFinalsInsertMod.CONJOINT_PRICE_SLOPE_WARNING, 'CONJOINT_PRICE_SLOPE_NONNEGATIVE');
});

test('49. categorical 2-level text treatment column executes honest_uplift_qini_policy cleanly via runGrandFinalsMethod', () => {
  const table = buildTwentyFourMethodSurveyFixture();
  // Column 16 is gender_group ('男' / '女' 2 levels)
  const out = runGrandFinalsMethod(
    {
      method: 'honest_uplift_qini_policy',
      treatmentCol: 16,
      outcomeCol: 9,
      featureCols: [3, 6],
    },
    table,
    ['-99'],
  );
  assert.equal('refused' in out, false);
  assert.equal(out.n, 180);
});

// ============================================================================
// Group E: GrandFinalsMethodsPanel.tsx 24-Method Interactive VM Tests (50–60)
// ============================================================================

test('50. GrandFinalsMethodsPanel VM mount exposes all 24 method radios including Honest Uplift and Conjoint WTP', () => {
  const vmInst = mountPanelInVm();
  const radios = walkVm(vmInst.tree).filter(n => n.props?.role === 'radio');
  assert.ok(radios.length >= 24);
  const allLabels = radios.map(vmText).join(' | ');
  assert.ok(allLabels.includes('诚实样本分割异质性增益树'));
  assert.ok(allLabels.includes('正交联合分析分值效用'));
  vmInst.unmount();
});

test('51. GrandFinalsMethodsPanel interactive honest_uplift_qini_policy computes and writes into segments.cluster', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });

  const featCheck = walkVm(vmInst.tree).find(
    n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('增益树特征 '),
  );
  featCheck.props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('Qini'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'segments.cluster');
  vmInst.unmount();
});

test('52. GrandFinalsMethodsPanel honest_uplift_qini_policy supports switching maxLeaves and costThreshold', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('增益树特征 '))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '诚实策略树最大叶节点数')
    .props.onChange({ target: { value: '2' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '边际投放成本阈值')
    .props.onChange({ target: { value: '0.45' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('0.4500'));
  vmInst.unmount();
});

test('53. GrandFinalsMethodsPanel interactive conjoint_partworth_wtp computes and writes into diagnosis.evaluation', async () => {
  const inserted = [];
  const vmInst = mountPanelInVm({ onReportInsert: ins => inserted.push(ins) });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('正交联合分析分值效用'))
    .props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析偏好评分结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析连续价格列')
    .props.onChange({ target: { value: '21' } });

  const attrChecks = walkVm(vmInst.tree).filter(
    n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('联合分析属性 '),
  );
  // Select pkg_speed and pkg_trace checkboxes
  const speedBox = attrChecks.find(n => String(n.props['aria-label']).includes('履约配送时效档位'));
  const traceBox = attrChecks.find(n => String(n.props['aria-label']).includes('品质溯源保障档位'));
  speedBox.props.onChange();
  traceBox.props.onChange();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('相对重要度'));

  const writeBtn = walkVm(vmInst.tree).find(
    n => n.type === 'button' && vmText(n) === '写进报告',
  );
  await writeBtn.props.onClick();
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].node, 'diagnosis.evaluation');
  vmInst.unmount();
});

test('54. GrandFinalsMethodsPanel conjoint_partworth_wtp supports switching seMode to ols and custom currencyUnit', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('正交联合分析分值效用'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析偏好评分结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析连续价格列')
    .props.onChange({ target: { value: '21' } });
  walkVm(vmInst.tree)
    .find(n => String(n.props?.['aria-label'] || '').includes('履约配送时效档位'))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析标准误模式')
    .props.onChange({ target: { value: 'ols' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '价格货币单位')
    .props.onChange({ target: { value: '澳元' } });

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  assert.ok(vmText(vmInst.tree).includes('OLS'));
  assert.ok(vmText(vmInst.tree).includes('澳元'));
  vmInst.unmount();
});

test('55. GrandFinalsMethodsPanel refuses missing or duplicate columns and non-numeric cost in honest_uplift_qini_policy', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();

  // Missing selections
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(walkVm(vmInst.tree).some(n => n.props?.role === 'alert'));

  // Duplicate treatment & outcome
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(vmText(vmInst.tree).includes('不能相同'));
  vmInst.unmount();
});

test('56. GrandFinalsMethodsPanel refuses missing or duplicate columns in conjoint_partworth_wtp', () => {
  const vmInst = mountPanelInVm();
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('正交联合分析分值效用'))
    .props.onClick();

  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(walkVm(vmInst.tree).some(n => n.props?.role === 'alert'));

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析偏好评分结果列')
    .props.onChange({ target: { value: '21' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析连续价格列')
    .props.onChange({ target: { value: '21' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(vmText(vmInst.tree).includes('不能相同'));
  vmInst.unmount();
});

test('57. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on honest_uplift_qini_policy', () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const vmInst = mountPanelInVm({
    prepare: () => ({
      table,
      problems: [],
      reverse: [{ column: 9, min: 1, max: 25, name: '反向计分结果项' }],
    }),
  });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('增益树特征 '))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(vmText(vmInst.tree).includes('反向计分结果项'));
  vmInst.unmount();
});

test('58. GrandFinalsMethodsPanel honors prepare reverse-scoring disclosure on conjoint_partworth_wtp', () => {
  const table = buildTwentyFourMethodSurveyFixture();
  const vmInst = mountPanelInVm({
    prepare: () => ({
      table,
      problems: [],
      reverse: [{ column: 9, min: 1, max: 30, name: '反向偏好得分' }],
    }),
  });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('正交联合分析分值效用'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析偏好评分结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '联合分析连续价格列')
    .props.onChange({ target: { value: '21' } });
  walkVm(vmInst.tree)
    .find(n => String(n.props?.['aria-label'] || '').includes('履约配送时效档位'))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.ok(vmText(vmInst.tree).includes('反向偏好得分'));
  vmInst.unmount();
});

test('59. GrandFinalsMethodsPanel invalidates stale preview when Uplift costThreshold changes', () => {
  const vmInst = mountPanelInVm({ onReportInsert: () => {} });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('增益树特征 '))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();
  assert.equal(
    walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'),
    true,
  );

  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '边际投放成本阈值')
    .props.onChange({ target: { value: '1.25' } });
  assert.equal(
    walkVm(vmInst.tree).some(n => n.type === 'button' && vmText(n) === '写进报告'),
    false,
  );
  vmInst.unmount();
});

test('60. unmounting GrandFinalsMethodsPanel while Uplift grandFinalsInsert is pending suppresses late callback', async () => {
  let resolveInsert;
  const inserted = [];
  const vmInst = mountPanelInVm({
    onReportInsert: ins => inserted.push(ins),
    __grandFinalsOverride: {
      ...grandFinalsInsertMod,
      grandFinalsInsert: () =>
        new Promise(res => {
          resolveInsert = res;
        }),
    },
  });
  walkVm(vmInst.tree)
    .find(n => n.props?.role === 'radio' && vmText(n).includes('诚实样本分割异质性增益树'))
    .props.onClick();
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树干预分组列（0 / 1 编码）')
    .props.onChange({ target: { value: '1' } });
  walkVm(vmInst.tree)
    .find(n => n.props?.['aria-label'] === '增益树目标结果列')
    .props.onChange({ target: { value: '9' } });
  walkVm(vmInst.tree)
    .find(n => n.type === 'input' && String(n.props?.['aria-label'] || '').startsWith('增益树特征 '))
    .props.onChange();
  walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n).includes('计算特种方法'))
    .props.onClick();

  const writePromise = walkVm(vmInst.tree)
    .find(n => n.type === 'button' && vmText(n) === '写进报告')
    .props.onClick();
  vmInst.unmount();
  resolveInsert({ node: 'segments.cluster', items: [] });
  await writePromise;
  assert.equal(inserted.length, 0);
});

// ============================================================================
// Group F: Extra Algebraic & Cross-Property Invariants + Self-Audit (61–64)
// ============================================================================

test('61. feature column order permutation invariance of computeHonestPolicyTreeUplift', () => {
  const fix = buildHeterogeneousUpliftFixture(140);
  const rA = computeHonestPolicyTreeUplift({
    treatment: fix.treatment,
    outcome: fix.outcome,
    features: [fix.features[0], fix.features[1]],
    featureLabels: ['特征A', '特征B'],
  });
  const rB = computeHonestPolicyTreeUplift({
    treatment: fix.treatment,
    outcome: fix.outcome,
    features: [fix.features[1], fix.features[0]],
    featureLabels: ['特征B', '特征A'],
  });
  assert.ok(Math.abs(rA.auuc - rB.auuc) < 1e-12);
  assert.ok(Math.abs(rA.top30Lift - rB.top30Lift) < 1e-12);
});

test('62. attribute order permutation invariance of computeConjointPartWorthAndWtp preserves RI%, WTP and MNL shares', () => {
  const fix = buildOrthogonalConjointFixture(0.2);
  const r1 = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: [fix.attributes[0], fix.attributes[1]],
  });
  const r2 = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: [fix.attributes[1], fix.attributes[0]],
  });
  const imp1Speed = r1.attributeImportance.find(a => a.attributeName === '配送速度');
  const imp2Speed = r2.attributeImportance.find(a => a.attributeName === '配送速度');
  assert.ok(Math.abs(imp1Speed.relativeImportancePct - imp2Speed.relativeImportancePct) < 1e-10);
  assert.ok(Math.abs(r1.marketShares.improved - r2.marketShares.improved) < 1e-10);
});

test('63. positive outcome scaling in Conjoint (Y -> 2.5 * Y) leaves RI% and WTP (-Δu / β_price) 100% invariant', () => {
  const fix = buildOrthogonalConjointFixture(0.18);
  const base = computeConjointPartWorthAndWtp({
    outcome: fix.outcome,
    price: fix.price,
    attributes: fix.attributes,
  });
  const scaled = computeConjointPartWorthAndWtp({
    outcome: fix.outcome.map(y => 2.5 * y),
    price: fix.price,
    attributes: fix.attributes,
  });
  for (let i = 0; i < base.attributeImportance.length; i += 1) {
    assert.ok(
      Math.abs(
        scaled.attributeImportance[i].relativeImportancePct -
          base.attributeImportance[i].relativeImportancePct,
      ) < 1e-10,
    );
  }
  for (let i = 0; i < base.levelPartWorths.length; i += 1) {
    assert.ok(
      Math.abs((scaled.levelPartWorths[i].wtp ?? 0) - (base.levelPartWorths[i].wtp ?? 0)) < 1e-9,
    );
  }
});

test('64. CI-FE-57 self-check confirms >= 62 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfRaw = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfRaw.includes('\r'), false, 'CI-FE-57 test file must use pure LF');
  const testCount = Array.from(selfRaw.matchAll(/^test\s*\(/gmu)).length;
  assert.ok(testCount >= 62, `Expected >= 62 tests in CI-FE-57, found ${testCount}`);
  assert.equal(/\btest\.(?:only|skip|todo)\b/u.test(selfRaw), false);
});
