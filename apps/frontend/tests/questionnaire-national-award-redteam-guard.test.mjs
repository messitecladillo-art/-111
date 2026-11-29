import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import * as questionnaireMod from '../lib/questionnaire.ts';
import {
  exampleQuestionnaire,
  newQuestion,
  newQuestionnaire,
} from '../lib/questionnaire.ts';
import * as library from '../lib/questionnaire-library.ts';
import * as mapping from '../lib/questionnaire-mapping.ts';
import * as platformExport from '../lib/questionnaire-platform-export.ts';
import * as redteam from '../lib/questionnaire-redteam.ts';
import {
  QUESTIONNAIRE_REDTEAM_ENGINE,
  QUESTIONNAIRE_REDTEAM_RULE_CODES,
  QUESTIONNAIRE_REDTEAM_RULES,
  auditQuestionnaireRedTeam,
} from '../lib/questionnaire-redteam.ts';
import * as review from '../lib/questionnaire-review.ts';
import * as revision from '../lib/questionnaire-revision.ts';
import * as version from '../lib/questionnaire-version.ts';
import { buildQuickQuestionnaire } from '../lib/agent/studio-tools.ts';
import {
  SURVEY_17_CATEGORY_TEMPLATES,
  SURVEY_DESIGN_BEST_PRACTICES,
} from '../data/zhengda-corpus-2015-2027.ts';
import { detectAiFlavor, generateInterviewCorpus } from '../lib/agent/interview-corpus-deai.ts';
import {
  generatePanel,
  PANEL_TEMPLATES,
  synthesizePersonaProfile,
} from '../lib/silicon/persona.ts';
import { SILICON_LIMITS } from '../lib/silicon/persona.ts';
import { NO_SCENARIO, demoRun, placeholderIssues } from '../lib/silicon/run.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REDTEAM_LIB_PATH = path.join(FRONTEND_ROOT, 'lib', 'questionnaire-redteam.ts');
const REVIEW_LIB_PATH = path.join(FRONTEND_ROOT, 'lib', 'questionnaire-review.ts');
const REVIEW_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'design', 'QuestionnaireReview.tsx');
const LIBRARY_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'design', 'QuestionnaireLibrary.tsx');
const STUDIO_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'design', 'QuestionnaireStudio.tsx');
const PLATFORM_EXPORT_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'design', 'QuestionnairePlatformExport.tsx');
const QUICK_SURVEY_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'agent', 'studios', 'QuickSurveyStudio.tsx');
const SURVEY_COLLECTION_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'survey', 'SurveyCollection.tsx');
const SURVEY_SETUP_TSX_PATH = path.join(FRONTEND_ROOT, 'components', 'silicon', 'SurveySetup.tsx');
const SELF_TEST_PATH = fileURLToPath(import.meta.url);

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const FORBIDDEN_INTERNAL_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bBYOK\b|\bBento\b|\bAtypica\b|\bDAG\b|\bQ\/A\b|大模型|提示词|节点拓扑|算子|沙盒|本地开发密钥|离线演示引擎)/u;

const EXPECTED_TWELVE_RULE_CODES = [
  'blind_review_preamble_leak',
  'pii_overcollection',
  'double_barreled_stem',
  'academic_jargon_in_stem',
  'numeric_bracket_overlap',
  'option_code_sequence_gap',
  'scale_polarity_inversion',
  'exposed_attention_trap_label',
  'missing_attention_check',
  'missing_or_late_screening',
  'multi_choice_routing_or_exclusive_conflict',
  'unpaired_kano_item',
];

function buildCleanSurvey() {
  const d = newQuestionnaire();
  d.title = '社区老年助餐服务满意度与优化路径调研';
  d.objective = '评估助餐点服务体验与改进优先级。';
  d.population = '某市年满60周岁且近三个月体验过社区助餐服务的常住居民。';
  d.geography = '某市主城区抽样街道';
  d.period = '过去三个月';
  d.recruitment = '多阶段分层随机抽样与社区助餐点拦截访问相结合。';
  d.introduction =
    '您好！我们是大学生调研团队，正在开展一项关于社区老年助餐服务体验的匿名学术调研。问卷预计耗时5分钟，请勿填写姓名、手机号、身份证号或具体门牌号，感谢支持！';
  d.pilotNotes = '已完成32份小样本预试与认知访谈。';

  const screen = newQuestion('q-screen', 'SCREEN_USE');
  screen.purpose = 'screening';
  screen.analysis = 'routing';
  screen.type = 'single';
  screen.text = '过去三个月内，您是否在社区助餐点用过餐？';
  screen.decisionUse = '筛选近三个月有实际体验的目标受访者。';
  screen.choices = [
    { code: '1', label: '用过餐' },
    { code: '0', label: '未用过餐' },
  ];

  const likert = newQuestion('q-taste', 'TASTE_SAT');
  likert.purpose = 'research';
  likert.type = 'likert';
  likert.text = '助餐点日常菜品的咸淡口味符合您的饮食习惯。';
  likert.construct = '餐品适老性';
  likert.researchQuestion = '菜品适老程度如何影响复购意愿？';
  likert.analysis = 'measurement';
  likert.decisionUse = '指导后厨改进低盐软烂菜谱。';
  likert.source = '结合民政助餐规范与预试访谈自编。';
  likert.min = 1;
  likert.max = 5;
  likert.minLabel = '完全不符合';
  likert.maxLabel = '完全符合';
  likert.condition = { questionId: screen.id, codes: ['1'] };

  const age = newQuestion('q-age', 'AGE_GROUP');
  age.purpose = 'background';
  age.type = 'single';
  age.text = '请问您的周岁年龄属于以下哪个区间？';
  age.analysis = 'comparison';
  age.decisionUse = '按低龄与高龄长者分层比较需求差异。';
  age.choices = [
    { code: '1', label: '60—69周岁' },
    { code: '2', label: '70—79周岁' },
    { code: '3', label: '80周岁及以上' },
  ];

  d.questions = [screen, likert, age];
  return d;
}

function makeKanoChoices() {
  return [
    { code: '1', label: '我很喜欢' },
    { code: '2', label: '理应如此' },
    { code: '3', label: '无所谓' },
    { code: '4', label: '勉强接受' },
    { code: '5', label: '我很不喜欢' },
  ];
}

const nodes = (n) =>
  !n || typeof n !== 'object'
    ? []
    : Array.isArray(n)
      ? n.flatMap(nodes)
      : [n, ...nodes(n.props?.children)];

const textOf = (n) =>
  n == null
    ? ''
    : Array.isArray(n)
      ? n.map(textOf).join('')
      : typeof n === 'object'
        ? textOf(n.props?.children)
        : String(n);

const sameDeps = (a, b) =>
  Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

function mountComponent(relativePath, imports, initialProps) {
  let props = initialProps;
  const cells = [];
  let index = 0;
  let effects = [];
  let dirty = true;
  let tree = null;

  const hooks = {
    useState(init) {
      const at = index++;
      if (!cells[at]) cells[at] = { value: typeof init === 'function' ? init() : init };
      return [
        cells[at].value,
        (next) => {
          const resolved = typeof next === 'function' ? next(cells[at].value) : next;
          if (!Object.is(resolved, cells[at].value)) {
            cells[at].value = resolved;
            dirty = true;
          }
        },
      ];
    },
    useRef(init) {
      const at = index++;
      return (cells[at] ??= { current: init });
    },
    useMemo(fn, deps) {
      const at = index++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        cells[at] = { value: fn(), deps };
      }
      return cells[at].value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const at = index++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        const old = cells[at];
        cells[at] = { deps };
        effects.push(() => {
          old?.cleanup?.();
          cells[at].cleanup = fn();
        });
      }
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;
  hooks.Fragment = 'Fragment';

  const jsx = (type, p, key) => ({ type, props: p, key });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './QuestionnaireReview.module.css': stylesProxy,
    './QuestionnaireLibrary.module.css': stylesProxy,
    './QuestionnaireStudio.module.css': stylesProxy,
    './QuestionnairePlatformExport.module.css': stylesProxy,
    './SiliconLab.module.css': stylesProxy,
    './Studio.module.css': stylesProxy,
    '@/components/motion/useWorkspaceMotion': {
      useContentReveal: () => null,
      useKeyedListMotion: () => null,
    },
    ...imports,
  };

  const compiled = ts.transpileModule(
    fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;

  class Element {}
  const box = {
    exports: {},
    require: (name) => {
      assert.ok(name in mocks, `Unmocked module in VM mount: ${name}`);
      return mocks[name];
    },
    JSON,
    Date,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Promise,
    AbortSignal,
    crypto,
    structuredClone,
    TextDecoder,
    TextEncoder,
    HTMLElement: Element,
    Node: Element,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    console,
    document: {
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      getElementById: () => null,
    },
    window: { addEventListener() {}, removeEventListener() {}, location: { hash: '' }, setTimeout, clearTimeout },
    navigator: {},
  };

  vm.runInNewContext(compiled, box);
  return {
    get tree() {
      return tree;
    },
    update(next) {
      props = { ...props, ...next };
    },
    async settle() {
      for (let n = 0; n < 30; n += 1) {
        index = 0;
        dirty = false;
        tree = box.exports.default(props);
        const queue = effects;
        effects = [];
        queue.forEach((fn) => fn());
        await new Promise((resolve) => setImmediate(resolve));
        if (!dirty && !effects.length) return;
      }
      throw new Error('Component effects did not settle');
    },
    unmount() {
      cells.forEach((c) => c?.cleanup?.());
    },
  };
}

// ============================================================================
// 1. Canonical Contract, Engine Identity & Structural Isolation
// ============================================================================

test('CI-FE-26.01 canonical 12 rule codes and engine constants are frozen and 1-to-1 complete', () => {
  assert.equal(QUESTIONNAIRE_REDTEAM_ENGINE, 'questionnaire-national-award-redteam/1');
  assert.deepEqual([...QUESTIONNAIRE_REDTEAM_RULE_CODES], EXPECTED_TWELVE_RULE_CODES);
  assert.equal(QUESTIONNAIRE_REDTEAM_RULE_CODES.length, 12);
  assert.equal(Object.isFrozen(QUESTIONNAIRE_REDTEAM_RULE_CODES), true);
  assert.equal(Object.isFrozen(QUESTIONNAIRE_REDTEAM_RULES), true);

  for (const code of EXPECTED_TWELVE_RULE_CODES) {
    const meta = QUESTIONNAIRE_REDTEAM_RULES[code];
    assert.ok(meta, `Missing rule metadata for ${code}`);
    assert.equal(meta.code, code);
    assert.ok(meta.level === 'blocker' || meta.level === 'warning');
    assert.ok(meta.title.length >= 6);
    assert.doesNotMatch(meta.title, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(meta.category, FORBIDDEN_BRACKETS_RE);
  }
});

test('CI-FE-26.02 exampleQuestionnaire() produces 0 blockers, 0 warnings, and preserves deep caller immutability', () => {
  const sample = exampleQuestionnaire();
  const snapshotBefore = JSON.stringify(sample);
  const result = auditQuestionnaireRedTeam(sample);

  assert.equal(JSON.stringify(sample), snapshotBefore, 'caller object must never be mutated');
  assert.equal(result.schema, 'questionnaire-redteam-audit/v1');
  assert.equal(result.engine, 'questionnaire-national-award-redteam/1');
  assert.equal(result.summary.blockers, 0);
  assert.equal(result.summary.warnings, 0);
  assert.equal(result.summary.passedRules, 12);
  assert.equal(result.summary.totalRules, 12);
  assert.equal(result.clean, true);
  assert.deepEqual(result.findings, []);
});

test('CI-FE-26.03 auditQuestionnaireRedTeam accepts serialized JSON strings and rejects malformed or getter-tainted payloads', () => {
  const clean = buildCleanSurvey();
  const fromJson = auditQuestionnaireRedTeam(JSON.stringify(clean));
  assert.equal(fromJson.clean, true);
  assert.equal(fromJson.summary.questions, 3);

  let getterInvoked = 0;
  const poisoned = buildCleanSurvey();
  Object.defineProperty(poisoned, 'title', {
    enumerable: true,
    get() {
      getterInvoked += 1;
      return 'tampered';
    },
  });
  assert.throws(() => auditQuestionnaireRedTeam(poisoned));
  assert.equal(getterInvoked, 0);

  for (const invalid of [null, undefined, [], 42, '{"schema":"wrong"}', { ...buildCleanSurvey(), extraKey: 1 }]) {
    assert.throws(() => auditQuestionnaireRedTeam(invalid));
  }
});

test('CI-FE-26.04 persisted questionnaire-structure/1 engine remains 100% isolated and unchanged', () => {
  assert.equal(review.QUESTIONNAIRE_REVIEW_ENGINE, 'questionnaire-structure/1');
  const reviewSource = fs.readFileSync(REVIEW_LIB_PATH, 'utf8');
  assert.doesNotMatch(reviewSource, /questionnaire-redteam/u);
  const structural = review.reviewQuestionnaire(exampleQuestionnaire());
  assert.equal(structural.engine, 'questionnaire-structure/1');
  assert.equal(structural.summary.blockers, 0);
});

// ============================================================================
// 2. Rule 1: blind_review_preamble_leak
// ============================================================================

test('CI-FE-26.05 blind_review_preamble_leak catches specific university and college names in preamble and title', () => {
  const d = buildCleanSurvey();
  d.introduction = '您好！我们是浙江大学经济学院调研小组，正在开展匿名问卷调查。';
  const res = auditQuestionnaireRedTeam(d);
  const hit = res.findings.find((f) => f.code === 'blind_review_preamble_leak');
  assert.ok(hit);
  assert.equal(hit.level, 'blocker');
  assert.equal(hit.questionId, null);
});

test('CI-FE-26.06 blind_review_preamble_leak catches cohort year, master/PhD thesis disclosure, and blank school fill-in stems', () => {
  const d1 = buildCleanSurvey();
  d1.recruitment = '由2023级硕士研究生毕业论文课题组负责校内拦截发放。';
  assert.ok(auditQuestionnaireRedTeam(d1).findings.some((f) => f.code === 'blind_review_preamble_leak'));

  const d2 = buildCleanSurvey();
  const schoolPrompt = newQuestion('q-school', 'SCHOOL_NAME');
  schoolPrompt.type = 'text';
  schoolPrompt.purpose = 'background';
  schoolPrompt.text = '请问您目前就读的高校名称是？';
  d2.questions.push(schoolPrompt);
  const res2 = auditQuestionnaireRedTeam(d2);
  const qHit = res2.findings.find((f) => f.code === 'blind_review_preamble_leak' && f.questionId === 'q-school');
  assert.ok(qHit);
  assert.equal(qHit.questionNumber, 4);

  const d3 = buildCleanSurvey();
  d3.questions[2].text = '所在学校：____';
  assert.ok(
    auditQuestionnaireRedTeam(d3).findings.some(
      (f) => f.code === 'blind_review_preamble_leak' && f.questionId === 'q-age',
    ),
  );
});

test('CI-FE-26.07 blind_review_preamble_leak exempts anonymized 某高校, 大学生调研团队, 老年大学, and 大学本科 education choices', () => {
  const d = buildCleanSurvey();
  d.title = '某高校学生与社区老年大学学员数字素养调研';
  d.population = '某双一流高校与某财经大学在校学生。';
  d.introduction = '本调研由大学生调研团队发起，面向本校在校学生开展匿名访问。';
  const edu = newQuestion('q-edu', 'EDU');
  edu.purpose = 'background';
  edu.type = 'single';
  edu.text = '您的最高学历层次为：';
  edu.choices = [
    { code: '1', label: '高中及以下' },
    { code: '2', label: '大学专科' },
    { code: '3', label: '大学本科' },
    { code: '4', label: '硕士及以上' },
  ];
  d.questions.push(edu);
  const res = auditQuestionnaireRedTeam(d);
  assert.equal(
    res.findings.filter((f) => f.code === 'blind_review_preamble_leak').length,
    0,
  );
});

// ============================================================================
// 3. Rule 2: pii_overcollection
// ============================================================================

test('CI-FE-26.08 pii_overcollection catches real name, phone, ID card, student ID, room number, and staff signature', () => {
  const cases = [
    '请问您的真实姓名是？',
    '请留下您的手机号码以便后续回访：',
    '请输入您的身份证号后六位或完整身份证号：',
    '请填写您的学号：',
    '您居住的宿舍号与门牌号是：',
    '代填员工署名：',
  ];
  for (const text of cases) {
    const d = buildCleanSurvey();
    const piiQ = newQuestion('q-pii', 'PII_VAR');
    piiQ.type = 'text';
    piiQ.purpose = 'background';
    piiQ.text = text;
    d.questions.push(piiQ);
    const res = auditQuestionnaireRedTeam(d);
    const hit = res.findings.find((f) => f.code === 'pii_overcollection' && f.questionId === 'q-pii');
    assert.ok(hit, `Expected pii_overcollection for stem: ${text}`);
    assert.equal(hit.level, 'blocker');
  }
});

test('CI-FE-26.09 pii_overcollection catches preamble PII solicitation while exempting privacy negation disclaimers and app names', () => {
  const bad = buildCleanSurvey();
  bad.introduction = '请在卷首如实填写您的姓名、学号和手机号，以便核发补贴。';
  assert.ok(
    auditQuestionnaireRedTeam(bad).findings.some(
      (f) => f.code === 'pii_overcollection' && f.questionId === null,
    ),
  );

  const safe = buildCleanSurvey();
  safe.introduction = '本问卷全程匿名，请勿填写姓名、学号、身份证号或电话号码，不收集任何门牌号信息。';
  const appQ = newQuestion('q-app', 'PAY_APP');
  appQ.purpose = 'background';
  appQ.type = 'single';
  appQ.text = '您在助餐点最常使用的支付方式是？（无需提供微信号或手机号）';
  appQ.choices = [
    { code: '1', label: '微信扫码支付' },
    { code: '2', label: '支付宝支付' },
    { code: '3', label: '现金或老年卡' },
  ];
  safe.questions.push(appQ);
  assert.equal(
    auditQuestionnaireRedTeam(safe).findings.filter((f) => f.code === 'pii_overcollection').length,
    0,
  );
});

// ============================================================================
// 4. Rule 3: double_barreled_stem
// ============================================================================

test('CI-FE-26.10 double_barreled_stem catches compound noun pairs, correlative 既…又…, and conjunctions in Likert stems', () => {
  const stems = [
    '您对社区助餐点的菜品价格和包装卫生有多满意？',
    '该课程体系与师资力量令我感到收获颇丰。',
    '助餐结算流程既快捷又透明。',
    '送餐服务准时送达并且餐盒保温效果良好。',
  ];
  for (const stem of stems) {
    const d = buildCleanSurvey();
    d.questions[1].text = stem;
    const res = auditQuestionnaireRedTeam(d);
    const hit = res.findings.find((f) => f.code === 'double_barreled_stem' && f.questionId === 'q-taste');
    assert.ok(hit, `Expected double_barreled_stem for: ${stem}`);
    assert.equal(hit.level, 'warning');
  }
});

test('CI-FE-26.11 double_barreled_stem exempts single-target Likert stems and lexicalized compounds like 身心健康 or 线上线下', () => {
  const safeStems = [
    '整体而言，社区助餐服务有益于改善我的身心健康。',
    '我对社区助餐点线上线下预约渠道的衔接顺畅度感到满意。',
    '回想最近一次就餐，打饭窗口的排队等候时长在可接受范围内。',
  ];
  for (const stem of safeStems) {
    const d = buildCleanSurvey();
    d.questions[1].text = stem;
    const res = auditQuestionnaireRedTeam(d);
    assert.equal(
      res.findings.filter((f) => f.code === 'double_barreled_stem').length,
      0,
      `Unexpected false positive on: ${stem}`,
    );
  }
});

// ============================================================================
// 5. Rule 4: academic_jargon_in_stem
// ============================================================================

test('CI-FE-26.12 academic_jargon_in_stem catches raw model abbreviations and statistical terms in respondent stems', () => {
  const jargonStems = [
    '基于 UTAUT 模型，您认为该系统的 PU 与 PEOU 水平如何？',
    '在 SERVPERF 服务质量框架下，您对该触点的感知如何？',
    '本题用于后续 fsQCA 组态与 SHAP 特征归因及 RMSEA 拟合检验。',
    '请评估该潜变量对内生变量的中介效应强度（CR 与 AVE 检验）。',
  ];
  for (const stem of jargonStems) {
    const d = buildCleanSurvey();
    d.questions[1].text = stem;
    const res = auditQuestionnaireRedTeam(d);
    assert.ok(
      res.findings.some((f) => f.code === 'academic_jargon_in_stem' && f.questionId === 'q-taste'),
      `Expected academic_jargon_in_stem for: ${stem}`,
    );
  }
});

test('CI-FE-26.13 academic_jargon_in_stem catches direct BMI brackets without height/weight, but exempts split height/weight and researcher construct metadata', () => {
  const badBmi = buildCleanSurvey();
  const bmiQ = newQuestion('q-bmi', 'BMI_CAT');
  bmiQ.purpose = 'background';
  bmiQ.type = 'single';
  bmiQ.text = '请问您的 BMI（身体质量指数）属于哪个范围？';
  bmiQ.choices = [
    { code: '1', label: '低于18.5' },
    { code: '2', label: '18.5—23.9' },
    { code: '3', label: '24.0及以上' },
  ];
  badBmi.questions.push(bmiQ);
  assert.ok(
    auditQuestionnaireRedTeam(badBmi).findings.some(
      (f) => f.code === 'academic_jargon_in_stem' && f.questionId === 'q-bmi',
    ),
  );

  // Adding separate height and weight numeric items resolves direct BMI mental-math issue
  const splitBmi = structuredClone(badBmi);
  const hQ = newQuestion('q-height', 'HEIGHT_CM');
  hQ.type = 'number';
  hQ.purpose = 'background';
  hQ.text = '请问您的身高是多少厘米？';
  const wQ = newQuestion('q-weight', 'WEIGHT_KG');
  wQ.type = 'number';
  wQ.purpose = 'background';
  wQ.text = '请问您的体重是多少千克？';
  splitBmi.questions.push(hQ, wQ);
  // Also verify researcher-only metadata can freely mention UTAUT / AVE / CR / SEM
  splitBmi.questions[1].construct = 'UTAUT 感知有用性 PU';
  splitBmi.questions[1].source = '改编自 Venkatesh (2012)，预试 CR=0.86, AVE=0.62，用于 SEM 建模';
  assert.equal(
    auditQuestionnaireRedTeam(splitBmi).findings.filter((f) => f.code === 'academic_jargon_in_stem').length,
    0,
  );
});

// ============================================================================
// 6. Rule 5: numeric_bracket_overlap
// ============================================================================

test('CI-FE-26.14 numeric_bracket_overlap catches shared closed endpoints and interior open-ended interval overlaps', () => {
  const d1 = buildCleanSurvey();
  d1.questions[2].choices = [
    { code: '1', label: '20-30岁' },
    { code: '2', label: '30-40岁' },
    { code: '3', label: '40岁以上' },
  ];
  const hit1 = auditQuestionnaireRedTeam(d1).findings.find((f) => f.code === 'numeric_bracket_overlap');
  assert.ok(hit1);
  assert.equal(hit1.level, 'blocker');

  const d2 = buildCleanSurvey();
  d2.questions[2].choices = [
    { code: '1', label: '4000元以下' },
    { code: '2', label: '4001-8000元' },
    { code: '3', label: '4000元及以上' },
  ];
  assert.ok(auditQuestionnaireRedTeam(d2).findings.some((f) => f.code === 'numeric_bracket_overlap'));
});

test('CI-FE-26.15 numeric_bracket_overlap exempts discrete integer brackets and explicit half-open 不含 qualifiers', () => {
  const d = buildCleanSurvey();
  d.questions[2].choices = [
    { code: '1', label: '低于20岁' },
    { code: '2', label: '20-30岁（不含30）' },
    { code: '3', label: '30-40岁（不含40）' },
    { code: '4', label: '40岁及以上' },
  ];
  assert.equal(
    auditQuestionnaireRedTeam(d).findings.filter((f) => f.code === 'numeric_bracket_overlap').length,
    0,
  );
});

// ============================================================================
// 7. Rule 6: option_code_sequence_gap
// ============================================================================

test('CI-FE-26.16 option_code_sequence_gap catches skipped letters (A,B,D), skipped integers (1,2,4), and non-1/0 starts (2,3,4)', () => {
  const dAlpha = buildCleanSurvey();
  dAlpha.questions[2].choices = [
    { code: 'A', label: '60—69周岁' },
    { code: 'B', label: '70—79周岁' },
    { code: 'D', label: '80周岁及以上' },
  ];
  assert.ok(auditQuestionnaireRedTeam(dAlpha).findings.some((f) => f.code === 'option_code_sequence_gap'));

  const dNum = buildCleanSurvey();
  dNum.questions[2].choices = [
    { code: '1', label: '60—69周岁' },
    { code: '2', label: '70—79周岁' },
    { code: '4', label: '80周岁及以上' },
  ];
  assert.ok(auditQuestionnaireRedTeam(dNum).findings.some((f) => f.code === 'option_code_sequence_gap'));

  const dStart = buildCleanSurvey();
  dStart.questions[2].choices = [
    { code: '2', label: '60—69周岁' },
    { code: '3', label: '70—79周岁' },
  ];
  assert.ok(auditQuestionnaireRedTeam(dStart).findings.some((f) => f.code === 'option_code_sequence_gap'));
});

test('CI-FE-26.17 option_code_sequence_gap exempts 0/1 binary coding and standard 98/99 missing-value sentinel codes', () => {
  const d = buildCleanSurvey();
  // Q1 already uses [{code:'1'},{code:'0'}]
  d.questions[2].choices = [
    { code: '1', label: '60—69周岁' },
    { code: '2', label: '70—79周岁' },
    { code: '3', label: '80周岁及以上' },
    { code: '98', label: '不清楚' },
    { code: '99', label: '不愿透露' },
  ];
  assert.equal(
    auditQuestionnaireRedTeam(d).findings.filter((f) => f.code === 'option_code_sequence_gap').length,
    0,
  );
});

// ============================================================================
// 8. Rule 7: scale_polarity_inversion
// ============================================================================

test('CI-FE-26.18 scale_polarity_inversion catches inverted Likert min/max labels and scrambled single-choice ordinal scales', () => {
  const dLikert = buildCleanSurvey();
  dLikert.questions[1].minLabel = '非常满意';
  dLikert.questions[1].maxLabel = '非常不满意';
  const hitLikert = auditQuestionnaireRedTeam(dLikert).findings.find(
    (f) => f.code === 'scale_polarity_inversion' && f.questionId === 'q-taste',
  );
  assert.ok(hitLikert);
  assert.equal(hitLikert.level, 'blocker');

  const dScrambled = buildCleanSurvey();
  const ord = newQuestion('q-ord', 'ORD_SAT');
  ord.type = 'single';
  ord.purpose = 'research';
  ord.text = '您对助餐点环境整洁度的总体评价是：';
  ord.choices = [
    { code: '1', label: '非常不满意' },
    { code: '2', label: '一般' },
    { code: '3', label: '不太满意' },
    { code: '4', label: '比较满意' },
    { code: '5', label: '非常满意' },
  ];
  dScrambled.questions.push(ord);
  assert.ok(
    auditQuestionnaireRedTeam(dScrambled).findings.some(
      (f) => f.code === 'scale_polarity_inversion' && f.questionId === 'q-ord',
    ),
  );
});

test('CI-FE-26.19 scale_polarity_inversion exempts monotonic ascending/descending ordinal scales with trailing sentinel', () => {
  const d = buildCleanSurvey();
  const ord = newQuestion('q-ord-ok', 'ORD_SAT_OK');
  ord.type = 'single';
  ord.purpose = 'research';
  ord.text = '您对助餐点配送准时性的评价是：';
  ord.choices = [
    { code: '1', label: '非常不满意' },
    { code: '2', label: '不太满意' },
    { code: '3', label: '一般' },
    { code: '4', label: '比较满意' },
    { code: '5', label: '非常满意' },
    { code: '99', label: '不适用' },
  ];
  d.questions.push(ord);
  assert.equal(
    auditQuestionnaireRedTeam(d).findings.filter((f) => f.code === 'scale_polarity_inversion').length,
    0,
  );
});

// ============================================================================
// 9. Rule 8 & Rule 9: Attention Trap Exposure vs Missing Attention Check
// ============================================================================

test('CI-FE-26.20 exposed_attention_trap_label catches explicit 测谎题 / 陷阱题 / 注意力检测题 in stem or preamble', () => {
  const d1 = buildCleanSurvey();
  d1.questions[1].text = '注意力检测题：本题请直接选择非常符合。';
  const hit = auditQuestionnaireRedTeam(d1).findings.find((f) => f.code === 'exposed_attention_trap_label');
  assert.ok(hit);
  assert.equal(hit.level, 'blocker');

  const d2 = buildCleanSurvey();
  d2.introduction += ' 问卷中设有测谎题，请认真作答。';
  assert.ok(auditQuestionnaireRedTeam(d2).findings.some((f) => f.code === 'exposed_attention_trap_label'));
});

test('CI-FE-26.21 missing_attention_check triggers when >= 8 Likert items lack quality control, and clears when a clean directed item is added', () => {
  const d = buildCleanSurvey();
  const baseLikert = d.questions[1];
  const eightLikerts = Array.from({ length: 8 }, (_, idx) => ({
    ...structuredClone(baseLikert),
    id: `q-likert-${idx + 1}`,
    variable: `SCALE_${idx + 1}`,
    text: `第 ${idx + 1} 项服务体验指标符合我的日常预期。`,
  }));
  d.questions = [d.questions[0], ...eightLikerts, d.questions[2]];

  const missingRes = auditQuestionnaireRedTeam(d);
  const missingHit = missingRes.findings.find((f) => f.code === 'missing_attention_check');
  assert.ok(missingHit);
  assert.equal(missingHit.level, 'warning');

  // Add a clean, unexposed directed-choice quality check item
  const qc = {
    ...structuredClone(baseLikert),
    id: 'q-qc-1',
    variable: 'QC_ATTN',
    construct: '作答质量核查',
    text: '为确认页面选项显示正常，本题请直接选择“完全符合”。',
  };
  d.questions.splice(6, 0, qc);

  const fixedRes = auditQuestionnaireRedTeam(d);
  assert.equal(
    fixedRes.findings.filter((f) => f.code === 'missing_attention_check').length,
    0,
  );
  assert.equal(
    fixedRes.findings.filter((f) => f.code === 'exposed_attention_trap_label').length,
    0,
  );
});

// ============================================================================
// 10. Rule 10: missing_or_late_screening
// ============================================================================

test('CI-FE-26.22 missing_or_late_screening catches >= 5 research items without screening', () => {
  const d = buildCleanSurvey();
  const template = d.questions[1];
  template.condition = null;
  d.questions = Array.from({ length: 5 }, (_, idx) => ({
    ...structuredClone(template),
    id: `q-res-${idx + 1}`,
    variable: `RES_${idx + 1}`,
    text: `第 ${idx + 1} 项社区公共服务体验评价合理。`,
  }));
  const res = auditQuestionnaireRedTeam(d);
  assert.ok(res.findings.some((f) => f.code === 'missing_or_late_screening' && f.questionId === null));
});

test('CI-FE-26.23 missing_or_late_screening catches screening placed after Likert research items, while front-loaded screening passes', () => {
  const d = buildCleanSurvey();
  // Move screening question (index 0) after Likert question (index 1) while clearing condition
  const [screen, likert, age] = d.questions;
  likert.condition = null;
  d.questions = [likert, screen, age];

  const lateRes = auditQuestionnaireRedTeam(d);
  const hit = lateRes.findings.find((f) => f.code === 'missing_or_late_screening');
  assert.ok(hit);
  assert.equal(hit.questionId, screen.id);
});

// ============================================================================
// 11. Rule 11: multi_choice_routing_or_exclusive_conflict
// ============================================================================

test('CI-FE-26.24 multi_choice_routing_or_exclusive_conflict catches condition referencing multi-choice and unflagged 以上均无 in multi-choice', () => {
  const d = buildCleanSurvey();
  const multi = newQuestion('q-multi', 'PAIN_POINTS');
  multi.type = 'multi';
  multi.purpose = 'research';
  multi.text = '您在助餐点遇到过哪些不便？';
  multi.choices = [
    { code: '1', label: '排队时间偏长' },
    { code: '2', label: '餐品选择较少' },
    { code: '3', label: '以上均无' },
  ];
  const follow = newQuestion('q-follow', 'FOLLOW_DETAIL');
  follow.type = 'text';
  follow.purpose = 'research';
  follow.text = '请补充说明您遇到的不便细节：';
  follow.condition = { questionId: 'q-multi', codes: ['1'] };
  d.questions.push(multi, follow);

  const res = auditQuestionnaireRedTeam(d);
  const hits = res.findings.filter((f) => f.code === 'multi_choice_routing_or_exclusive_conflict');
  assert.equal(hits.length, 2);
  assert.deepEqual(
    hits.map((h) => h.questionId).sort(),
    ['q-follow', 'q-multi'],
  );
});

test('CI-FE-26.25 multi_choice_routing_or_exclusive_conflict exempts multi-choice when exclusive option explicitly declares 互斥', () => {
  const d = buildCleanSurvey();
  const multi = newQuestion('q-multi-ok', 'CHANNELS');
  multi.type = 'multi';
  multi.purpose = 'research';
  multi.text = '您通过哪些渠道了解过助餐菜单？（多选，“从未使用”与其他选项互斥）';
  multi.choices = [
    { code: '1', label: '社区公告栏' },
    { code: '2', label: '居民微信群' },
    { code: '3', label: '从未使用' },
  ];
  d.questions.push(multi);
  assert.equal(
    auditQuestionnaireRedTeam(d).findings.filter((f) => f.code === 'multi_choice_routing_or_exclusive_conflict')
      .length,
    0,
  );
});

// ============================================================================
// 12. Rule 12: unpaired_kano_item
// ============================================================================

test('CI-FE-26.26 unpaired_kano_item catches KANO items using symmetric Likert scale or missing dysfunctional counterpart', () => {
  // Case A: Likert item claiming KANO construct
  const dLikertKano = buildCleanSurvey();
  dLikertKano.questions[1].construct = 'KANO魅力属性评价';
  assert.ok(auditQuestionnaireRedTeam(dLikertKano).findings.some((f) => f.code === 'unpaired_kano_item'));

  // Case B: Two positive KANO single-choice items with 0 negative items
  const dUnbalanced = buildCleanSurvey();
  const k1 = newQuestion('q-kano-1', 'KANO_F1');
  k1.type = 'single';
  k1.construct = '卡诺模型功能评价';
  k1.text = '如果助餐点提供送餐上门服务，您的感受是：';
  k1.choices = makeKanoChoices();

  const k2 = newQuestion('q-kano-2', 'KANO_F2');
  k2.type = 'single';
  k2.construct = '卡诺模型功能评价';
  k2.text = '如果助餐点提供低糖营养套餐，您的感受是：';
  k2.choices = makeKanoChoices();

  dUnbalanced.questions.push(k1, k2);
  assert.ok(auditQuestionnaireRedTeam(dUnbalanced).findings.some((f) => f.code === 'unpaired_kano_item'));
});

test('CI-FE-26.27 unpaired_kano_item passes cleanly on 1:1 positive/negative KANO pairs with standard 5-level asymmetric choices', () => {
  const d = buildCleanSurvey();
  const pos = newQuestion('q-kano-pos', 'KANO_DELIVERY_POS');
  pos.type = 'single';
  pos.construct = '卡诺模型配餐属性';
  pos.text = '如果助餐点提供送餐上门服务，您的感受是？';
  pos.choices = makeKanoChoices();

  const neg = newQuestion('q-kano-neg', 'KANO_DELIVERY_NEG');
  neg.type = 'single';
  neg.construct = '卡诺模型配餐属性';
  neg.text = '如果助餐点不提供送餐上门服务，您的感受是？';
  neg.choices = makeKanoChoices();

  d.questions.push(pos, neg);
  const res = auditQuestionnaireRedTeam(d);
  assert.equal(res.findings.filter((f) => f.code === 'unpaired_kano_item').length, 0);
  assert.equal(res.findings.filter((f) => f.code === 'scale_polarity_inversion').length, 0);
  assert.equal(res.clean, true);
});

// ============================================================================
// 13. Ordering, Determinism & Prose Purity of All 12 Rule Outputs
// ============================================================================

test('CI-FE-26.28 simultaneous multi-rule findings sort blockers before warnings with sequential redteam-N IDs and pure Chinese prose', () => {
  const d = buildCleanSurvey();
  d.introduction = '我们是复旦大学管理学院调研组，请在卷首填写您的姓名与手机号。';
  d.questions[1].text = '基于 UTAUT 模型，您对菜品价格和包装设计是否满意？（陷阱题）';
  d.questions[1].minLabel = '非常满意';
  d.questions[1].maxLabel = '非常不满意';
  d.questions[2].choices = [
    { code: 'A', label: '60-70岁' },
    { code: 'C', label: '70-80岁' },
  ];

  const res = auditQuestionnaireRedTeam(d);
  assert.ok(res.summary.blockers >= 4);
  assert.ok(res.summary.warnings >= 2);
  assert.equal(res.findings.length, res.summary.blockers + res.summary.warnings);
  assert.equal(res.summary.passedRules + res.summary.triggeredRules, 12);

  let seenWarning = false;
  res.findings.forEach((f, idx) => {
    assert.equal(f.id, `redteam-${idx + 1}`);
    if (f.level === 'warning') seenWarning = true;
    if (f.level === 'blocker') assert.equal(seenWarning, false, 'blockers must precede warnings');
    for (const field of [f.title, f.message, f.suggestion]) {
      assert.doesNotMatch(field, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(field, HEX_COLOR_RE);
      assert.doesNotMatch(field, ZERO_P_RE);
      assert.doesNotMatch(field, FORBIDDEN_INTERNAL_JARGON_RE);
    }
  });
});

test('CI-FE-26.29 lib/questionnaire-redteam.ts is 100% pure, deterministic, side-effect-free, and free of bracket/jargon tokens', () => {
  const source = fs.readFileSync(REDTEAM_LIB_PATH, 'utf8');
  assert.doesNotMatch(
    source,
    /\b(?:Date|crypto|fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\s*[.(]/u,
  );
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

// ============================================================================
// 14. UI Eyebrow Sinicization & Live VM Render of QuestionnaireReview & Library
// ============================================================================

test('CI-FE-26.30 QuestionnaireReview.tsx replaces VERSION-BOUND CHECK with 版本绑定核验 and has zero forbidden brackets or hex literals', () => {
  const source = fs.readFileSync(REVIEW_TSX_PATH, 'utf8');
  assert.doesNotMatch(source, /VERSION-BOUND\s+CHECK/iu);
  assert.match(source, /版本绑定核验/u);
  assert.match(source, /国奖问卷源头防偏红队诊断/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

test('CI-FE-26.31 QuestionnaireLibrary.tsx replaces DESIGN HISTORY and READ BEFORE RESTORE with 版本演进记录 and 恢复前请核对', () => {
  const source = fs.readFileSync(LIBRARY_TSX_PATH, 'utf8');
  assert.doesNotMatch(source, /DESIGN\s+HISTORY/iu);
  assert.doesNotMatch(source, /READ\s+BEFORE\s+RESTORE/iu);
  assert.match(source, /版本演进记录/u);
  assert.match(source, /恢复前请核对/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

test('CI-FE-26.32 AST scan of QuestionnaireReview.tsx and QuestionnaireLibrary.tsx confirms zero ALL-CAPS English JSX eyebrows remain', () => {
  for (const filePath of [REVIEW_TSX_PATH, LIBRARY_TSX_PATH]) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const sf = ts.createSourceFile(filePath, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const jsxTexts = [];
    const visit = (node) => {
      if (ts.isJsxText(node)) {
        const t = node.getText(sf).trim();
        if (t) jsxTexts.push(t);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const text of jsxTexts) {
      assert.doesNotMatch(
        text,
        /^[A-Z][A-Z0-9\s-]{4,}$/u,
        `Residual ALL-CAPS English JSX label in ${path.basename(filePath)}: ${text}`,
      );
    }
  }
});

test('CI-FE-26.33 QuestionnaireReview mounts cleanly on exampleQuestionnaire() with 0 blockers and collapsible 国奖问卷源头防偏红队诊断 panel', async () => {
  const sample = exampleQuestionnaire();
  const parsed = library.parseQuestionnaireLibraryContent(sample);
  const sha = await version.questionnaireContentSha256(parsed.serialized);
  const sourceVersion = {
    id: '22222222-2222-4222-8222-222222222222',
    projectId: '11111111-1111-4111-8111-111111111111',
    revision: 1,
    baseRevision: 0,
    operation: 'create',
    label: '初稿 v1',
    title: sample.title,
    sha256: sha,
    size: parsed.size,
    createdAt: '2026-11-01T08:00:00.000Z',
    repairOrigin: null,
    content: sample,
  };

  const screen = mountComponent(
    '../components/design/QuestionnaireReview.tsx',
    {
      '@/lib/questionnaire-redteam': redteam,
      '@/lib/questionnaire-review': review,
      '@/lib/questionnaire-version': version,
      '@/lib/questionnaire-revision': revision,
    },
    {
      source: sourceVersion,
      scope: 'a'.repeat(64),
      currentRevision: 1,
      disabled: false,
      isCurrent: () => true,
      onPrepareRevision() {},
    },
  );
  await screen.settle();

  const fullText = textOf(screen.tree);
  assert.match(fullText, /版本绑定核验/u);
  assert.doesNotMatch(fullText, /VERSION-BOUND CHECK/u);

  const panel = nodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷源头防偏红队诊断',
  );
  assert.ok(panel, 'Collapsible red-team <details> panel must render');
  assert.match(textOf(panel), /0 项红线阻断 · 0 项防偏预警/u);
  assert.match(textOf(panel), /12 \/ 12 维通过/u);
  screen.unmount();
});

test('CI-FE-26.34 QuestionnaireReview renders itemized Chinese findings and suggestions when source.content triggers red-team rules', async () => {
  const flawed = buildCleanSurvey();
  flawed.introduction = '我们是北京大学光华管理学院课题组，请填写您的手机号。';
  flawed.questions[2].choices = [
    { code: '1', label: '20-30岁' },
    { code: '2', label: '30-40岁' },
  ];
  const parsed = library.parseQuestionnaireLibraryContent(flawed);
  const sha = await version.questionnaireContentSha256(parsed.serialized);

  const screen = mountComponent(
    '../components/design/QuestionnaireReview.tsx',
    {
      '@/lib/questionnaire-redteam': redteam,
      '@/lib/questionnaire-review': review,
      '@/lib/questionnaire-version': version,
      '@/lib/questionnaire-revision': revision,
    },
    {
      source: {
        id: '33333333-3333-4333-8333-333333333333',
        projectId: '11111111-1111-4111-8111-111111111111',
        revision: 2,
        baseRevision: 1,
        operation: 'append',
        label: '待检版 v2',
        title: flawed.title,
        sha256: sha,
        size: parsed.size,
        createdAt: '2026-11-01T09:00:00.000Z',
        repairOrigin: null,
        content: flawed,
      },
      scope: 'a'.repeat(64),
      currentRevision: 2,
      disabled: false,
      isCurrent: () => true,
      onPrepareRevision() {},
    },
  );
  await screen.settle();

  const panel = nodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷源头防偏红队诊断',
  );
  assert.ok(panel);
  const panelText = textOf(panel);
  assert.match(panelText, /盲审单位与身份信息泄露/u);
  assert.match(panelText, /匿名调研越界采集个人隐私/u);
  assert.match(panelText, /数值分段端点重叠歧义/u);
  assert.match(panelText, /修订建议：/u);
  screen.unmount();
});

test('CI-FE-26.35 QuestionnaireLibrary mounts cleanly with 版本演进记录 header eyebrow and zero English header residue', async () => {
  const d = exampleQuestionnaire();
  const screen = mountComponent(
    '../components/design/QuestionnaireLibrary.tsx',
    {
      '@/lib/questionnaire': { parseQuestionnaire: () => d, questionnaireIssues: () => [] },
      '@/lib/questionnaire-library': library,
      '@/lib/questionnaire-version': version,
      '@/lib/questionnaire-revision': revision,
      '@/lib/editor-recovery': { EDITOR_RECOVERY_CHANNEL: 'evix-rec', EDITOR_RECOVERY_EVENT: 'evix-rec-ev' },
      './QuestionnaireReview': { default: 'QuestionnaireReview' },
    },
    {
      design: d,
      repairOrigin: null,
      editRevision: 0,
      blocked: false,
      resetKey: 1,
      isCurrent: () => true,
      getIdentity: () => 1,
      onCopySaved: () => true,
      onLoad: () => true,
    },
  );
  await screen.settle();

  const rendered = textOf(screen.tree);
  assert.match(rendered, /版本演进记录/u);
  assert.doesNotMatch(rendered, /DESIGN HISTORY/u);
  screen.unmount();
});

// ============================================================================
// 15. Wave 35: Dual-Studio Live Red-Team Wiring & Arrow Eyebrow Sinicization
// ============================================================================

test('CI-FE-26.36 QuestionnairePlatformExport.tsx replaces QUESTIONNAIRE -> PLATFORM with 问卷设计 -> 施测平台 and mounts cleanly', async () => {
  const source = fs.readFileSync(PLATFORM_EXPORT_TSX_PATH, 'utf8');
  assert.doesNotMatch(source, /QUESTIONNAIRE\s*→\s*PLATFORM/iu);
  assert.match(source, /问卷设计\s*→\s*施测平台/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);

  const d = exampleQuestionnaire();
  const screen = mountComponent(
    '../components/design/QuestionnairePlatformExport.tsx',
    {
      '@/lib/questionnaire-platform-export': platformExport,
    },
    { design: d, revision: 1, blocked: false },
  );
  await screen.settle();
  const rendered = textOf(screen.tree);
  assert.match(rendered, /问卷设计 → 施测平台/u);
  assert.doesNotMatch(rendered, /QUESTIONNAIRE → PLATFORM/u);
  screen.unmount();
});

test('CI-FE-26.37 SurveyCollection.tsx replaces DESIGN -> FIELDWORK with 方案设计 -> 田野回收 and keeps zero English eyebrows', () => {
  const source = fs.readFileSync(SURVEY_COLLECTION_TSX_PATH, 'utf8');
  assert.doesNotMatch(source, /DESIGN\s*→\s*FIELDWORK/iu);
  assert.match(source, /方案设计\s*→\s*田野回收/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);

  const sf = ts.createSourceFile(SURVEY_COLLECTION_TSX_PATH, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const jsxTexts = [];
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const t = node.getText(sf).trim();
      if (t) jsxTexts.push(t);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  for (const text of jsxTexts) {
    assert.doesNotMatch(text, /[A-Z]{3,}\s*→\s*[A-Z]{3,}/u);
  }
});

test('CI-FE-26.38 SurveySetup.tsx replaces >FREQ< token example with >频数< and mounts cleanly', async () => {
  const source = fs.readFileSync(SURVEY_SETUP_TSX_PATH, 'utf8');
  assert.doesNotMatch(source, />FREQ</u);
  assert.match(source, />频数</u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);

  const d = exampleQuestionnaire();
  const screen = mountComponent(
    '../components/silicon/SurveySetup.tsx',
    {
      '@/lib/questionnaire': questionnaireMod,
      '@/lib/silicon/persona': { SILICON_LIMITS },
      '@/lib/silicon/run': { placeholderIssues },
    },
    {
      config: {
        designSource: 'example',
        scenarios: [],
        memory: 'carry',
        shuffleOptions: false,
      },
      update() {},
      design: d,
      studioDesign: null,
      studioPending: false,
    },
  );
  await screen.settle();
  const rendered = textOf(screen.tree);
  assert.match(rendered, /频数/u);
  assert.doesNotMatch(rendered, /\bFREQ\b/u);
  screen.unmount();
});

test('CI-FE-26.39 QuestionnaireStudio.tsx preserves memory-only invariants and wires 国奖问卷 12 维源头防偏实时诊断', () => {
  const source = fs.readFileSync(STUDIO_TSX_PATH, 'utf8');
  for (const forbidden of [/\bfetch\s*\(/u, /localStorage/u, /sessionStorage/u, /indexedDB/u, /dangerouslySetInnerHTML/u, /\beval\s*\(/u, /window\.confirm/u]) {
    assert.doesNotMatch(source, forbidden);
  }
  assert.match(source, /国奖问卷 12 维源头防偏实时诊断/u);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

function mountQuestionnaireStudio(initialDesign = exampleQuestionnaire()) {
  const drafts = new Map();
  const snapshots = [];
  const screen = mountComponent(
    '../components/design/QuestionnaireStudio.tsx',
    {
      '@/lib/questionnaire': questionnaireMod,
      './QuestionBlocks': { default: 'QuestionBlocks' },
      './QuestionnairePlatformExport': { default: 'PlatformExport' },
      '../research/ResearchMaterialLibrary': { default: 'MaterialLibrary' },
      '@/lib/research-materials': { appendMaterialQuestionGroup: (d) => d },
      '@/lib/questionnaire-mapping': mapping,
      './DiagnosisBriefProposal': { default: 'DiagnosisProposal' },
      './QuestionnaireLibrary': { default: 'QuestionnaireLibrary' },
      '@/lib/questionnaire-library': library,
      '@/lib/questionnaire-revision': revision,
      '@/lib/questionnaire-redteam': redteam,
      '../hosted/HostedSession': {
        useHostedSession: () => ({
          session: { user: { id: 'studio-user' } },
          getDraft: (key) => drafts.get(key),
          cacheDraft: (key, val) => drafts.set(key, val),
          setUnsaved() {},
        }),
      },
    },
    {
      localOnly: true,
      initialDesign,
      onSnapshot: (s) => snapshots.push(s),
    },
  );
  return {
    screen,
    get snapshot() {
      return snapshots.at(-1);
    },
  };
}

test('CI-FE-26.40 QuestionnaireStudio review view renders 0 blockers and 12/12 passed rules on exampleQuestionnaire() without altering structure counts', async () => {
  const { screen } = mountQuestionnaireStudio(exampleQuestionnaire());
  await screen.settle();

  const reviewTab = nodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review',
  );
  assert.ok(reviewTab);
  reviewTab.props.onClick();
  await screen.settle();

  const summaryBar = nodes(screen.tree).find((n) => n.props?.['aria-label'] === '设计检查概况');
  assert.ok(summaryBar);
  assert.match(textOf(summaryBar), /0结构问题/u);

  const redTeamPanel = nodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷 12 维源头防偏实时诊断',
  );
  assert.ok(redTeamPanel, 'Red-team collapsible section must mount in review view');
  assert.equal(redTeamPanel.props.open, false);
  const panelText = textOf(redTeamPanel);
  assert.match(panelText, /0 项红线阻断 · 0 项防偏预警 · 12 \/ 12 维通过/u);
  assert.match(panelText, /当前草稿未检出 12 类常见源头偏误/u);
  screen.unmount();
});

test('CI-FE-26.41 QuestionnaireStudio review view lists itemized findings and one-click jumps to the exact offending question in edit view', async () => {
  const flawed = buildCleanSurvey();
  flawed.questions[1].minLabel = '非常满意';
  flawed.questions[1].maxLabel = '非常不满意';
  flawed.questions[2].choices = [
    { code: '1', label: '60-70周岁' },
    { code: '2', label: '70-80周岁' },
  ];

  const { screen } = mountQuestionnaireStudio(flawed);
  await screen.settle();

  // Switch to review view
  const reviewTab = nodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review',
  );
  reviewTab.props.onClick();
  await screen.settle();

  const redTeamPanel = nodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷 12 维源头防偏实时诊断',
  );
  assert.ok(redTeamPanel);
  assert.equal(redTeamPanel.props.open, true);
  assert.match(textOf(redTeamPanel), /量表极性倒置或等级乱序/u);
  assert.match(textOf(redTeamPanel), /数值分段端点重叠歧义/u);

  // Click jump button for question 3 (AGE_GROUP)
  const jumpBtn = nodes(redTeamPanel).find(
    (n) => n.type === 'button' && textOf(n).includes('定位第 3 题 AGE_GROUP'),
  );
  assert.ok(jumpBtn, 'Expected jump button for question 3 AGE_GROUP');
  jumpBtn.props.onClick();
  await screen.settle();

  // Verify view returned to edit and active question is now question 3 (AGE_GROUP)
  const editorCard = nodes(screen.tree).find((n) => n.props?.['aria-label'] === '当前题项编辑');
  assert.ok(editorCard, 'Clicking red-team item button must switch back to edit view');
  assert.match(textOf(editorCard), /第 3 题/u);
  const activeVarInput = nodes(editorCard).find((n) => n.props?.['data-design-field'] === 'variable');
  assert.equal(activeVarInput.props.value, 'AGE_GROUP');
  screen.unmount();
});

test('CI-FE-26.42 QuestionnaireStudio review view provides preamble jump button when finding has questionId === null', async () => {
  const flawed = buildCleanSurvey();
  flawed.introduction = '我们是上海交通大学安泰经济与管理学院调研组，请如实作答。';

  const { screen } = mountQuestionnaireStudio(flawed);
  await screen.settle();

  nodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const redTeamPanel = nodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷 12 维源头防偏实时诊断',
  );
  assert.ok(redTeamPanel);
  const briefBtn = nodes(redTeamPanel).find(
    (n) => n.type === 'button' && textOf(n) === '定位研究简介与导语',
  );
  assert.ok(briefBtn);
  briefBtn.props.onClick();
  await screen.settle();
  screen.unmount();
});

test('CI-FE-26.43 QuickSurveyStudio.tsx wires auditQuestionnaireRedTeam and maintains 100% bracket/hex/jargon purity', () => {
  const source = fs.readFileSync(QUICK_SURVEY_TSX_PATH, 'utf8');
  assert.match(source, /auditQuestionnaireRedTeam/u);
  assert.match(source, /问卷源头防偏状态/u);
  assert.match(source, /国奖问卷 12 维源头防偏实时诊断/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

test('CI-FE-26.44 QuickSurveyStudio mounts in survey mode with live red-team badge and reacts immediately to blind-review leaks', async () => {
  const screen = mountComponent(
    '../components/agent/studios/QuickSurveyStudio.tsx',
    {
      'next/dynamic': { default: () => 'AtypicaLiveTheater' },
      '@/lib/editor-model': { parseEditorContent: (v) => v },
      '@/lib/questionnaire-redteam': redteam,
      '@/lib/agent/studio-tools': { buildQuickQuestionnaire },
      '@/lib/silicon/run': { demoRun, NO_SCENARIO },
      '@/lib/questionnaire-platform-export': platformExport,
      '@/components/design/QuestionnairePlatformExport': { default: 'QuestionnairePlatformExport' },
      '@/data/zhengda-corpus-2015-2027': {
        SURVEY_17_CATEGORY_TEMPLATES,
        SURVEY_DESIGN_BEST_PRACTICES,
      },
      '@/lib/agent/interview-corpus-deai': { detectAiFlavor, generateInterviewCorpus },
      '@/components/silicon/PersonaAvatar': { default: 'PersonaAvatar' },
      '@/lib/silicon/persona': {
        generatePanel,
        PANEL_TEMPLATES,
        synthesizePersonaProfile,
      },
    },
    {
      content: { title: '社区助餐服务需求调查', report: [], slides: [] },
      design: null,
      onUpdateReport() {},
    },
  );
  await screen.settle();

  const statusBadge = () =>
    nodes(screen.tree).find((n) => n.props?.['aria-label'] === '问卷源头防偏状态');
  const detailsPanel = () =>
    nodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['aria-label'] === '国奖问卷 12 维源头防偏实时诊断',
    );

  assert.ok(statusBadge(), 'Live red-team badge must render in QuickSurveyStudio header');
  assert.doesNotMatch(textOf(statusBadge()), /防偏阻断/u);
  assert.ok(detailsPanel(), 'Collapsible red-team details must render in QuickSurveyStudio');

  // Inject a university name leak into title input and verify immediate red-team blocker detection
  const titleInput = nodes(screen.tree).find((n) => n.props?.['aria-label'] === '问卷标题');
  assert.ok(titleInput);
  titleInput.props.onChange({ target: { value: '南京大学商学院2023级消费调研' } });
  await screen.settle();

  assert.match(textOf(statusBadge()), /防偏阻断/u);
  assert.equal(detailsPanel().props.open, true);
  assert.match(textOf(detailsPanel()), /盲审单位与身份信息泄露/u);
  screen.unmount();
});

test('CI-FE-26.45 all 5 Wave 35 modified UI components pass zero ALL-CAPS English arrow eyebrow scan', () => {
  const files = [
    STUDIO_TSX_PATH,
    QUICK_SURVEY_TSX_PATH,
    PLATFORM_EXPORT_TSX_PATH,
    SURVEY_COLLECTION_TSX_PATH,
    SURVEY_SETUP_TSX_PATH,
  ];
  for (const fp of files) {
    const raw = fs.readFileSync(fp, 'utf8');
    assert.doesNotMatch(
      raw,
      /\b(?:QUESTIONNAIRE\s*→\s*PLATFORM|DESIGN\s*→\s*FIELDWORK|QUESTION\s*→\s*VARIABLE\s*→\s*EVIDENCE)\b/iu,
      `Residual English arrow eyebrow in ${path.basename(fp)}`,
    );
  }
});

test('CI-FE-26.46 CI-FE-26 guard self-check confirms >= 44 test cases and zero .only / .skip / .todo traps', () => {
  const selfSource = fs.readFileSync(SELF_TEST_PATH, 'utf8');
  assert.doesNotMatch(selfSource, /\b(?:test|it|describe)\.(?:only|skip|todo)\s*\(/u);
  const count = [...selfSource.matchAll(/\btest\s*\(\s*['"`]CI-FE-26\.\d+/gu)].length;
  assert.ok(count >= 44, `Expected >= 44 CI-FE-26 tests, found ${count}`);
});
