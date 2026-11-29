import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import * as advancedAnalysis from '../lib/advanced-analysis.ts';
import {
  SURVEY_17_CATEGORY_TEMPLATES,
  SURVEY_DESIGN_BEST_PRACTICES,
} from '../data/zhengda-corpus-2015-2027.ts';
import { detectAiFlavor, generateInterviewCorpus } from '../lib/agent/interview-corpus-deai.ts';
import { buildQuickQuestionnaire } from '../lib/agent/studio-tools.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import * as grandFinalsInsertMod from '../lib/grand-finals-insert.ts';
import * as inlineMath from '../lib/inline-math.ts';
import * as questionnaireMod from '../lib/questionnaire.ts';
import {
  exampleQuestionnaire,
  newQuestion,
  newQuestionnaire,
} from '../lib/questionnaire.ts';
import * as codebookMod from '../lib/questionnaire-codebook.ts';
import {
  CODEBOOK_HEADERS,
  DEFAULT_MISSING_CODES,
  QUESTIONNAIRE_CODEBOOK_SCHEMA,
  buildQuestionnaireCodebook,
  renderBlindSafeCodebookAppendix,
  renderCodebookMarkdownBooktabs,
} from '../lib/questionnaire-codebook.ts';
import * as libraryMod from '../lib/questionnaire-library.ts';
import { parseQuestionnaireLibraryContent } from '../lib/questionnaire-library.ts';
import * as mappingMod from '../lib/questionnaire-mapping.ts';
import * as platformExportMod from '../lib/questionnaire-platform-export.ts';
import * as redteamMod from '../lib/questionnaire-redteam.ts';
import * as reviewMod from '../lib/questionnaire-review.ts';
import * as revisionMod from '../lib/questionnaire-revision.ts';
import * as versionMod from '../lib/questionnaire-version.ts';
import { blueprintSections } from '../lib/report-blueprint.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import { danglingReferences } from '../lib/report-numbering.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import {
  PANEL_TEMPLATES,
  generatePanel,
  synthesizePersonaProfile,
} from '../lib/silicon/persona.ts';
import { NO_SCENARIO, demoRun } from '../lib/silicon/run.ts';
import { profileSurvey } from '../lib/survey-analysis.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BARE_BOLD_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const QA_ABBREV_RE = /\bQ\/A\b/iu;
const CAUSAL_OVERREACH_RE = /直接导致|直接驱动|决定性引发|彻底消除内生性/u;
const PRIVATE_JARGON_RE = /\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG)\b|算子|沙盒/u;

const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const tick = () => new Promise((resolve) => setImmediate(resolve));
const cssProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };

export function walkVmNodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(walkVmNodes);
  if (typeof node.type === 'function') {
    return walkVmNodes(node.type(node.props ?? {}));
  }
  return [node, ...walkVmNodes(node.props?.children)];
}

export function vmText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(vmText).join('');
  if (typeof node === 'object') {
    if (typeof node.type === 'function') return vmText(node.type(node.props ?? {}));
    return vmText(node.props?.children);
  }
  return String(node);
}

export function mountTsxComponent(relPath, moduleMocks, initialProps, extraGlobals = {}) {
  let props = initialProps;
  const cells = [];
  let index = 0;
  let effects = [];
  let dirty = true;
  let tree;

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
      if (!cells[at]) cells[at] = { current: init };
      return cells[at];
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
        const prev = cells[at];
        cells[at] = { deps };
        effects.push(() => {
          prev?.cleanup?.();
          cells[at].cleanup = fn();
        });
      }
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;

  const jsx = (type, jsxProps, key) => ({ type, props: jsxProps ?? {}, key });
  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    ...moduleMocks,
  };

  const fullPath = path.join(FRONTEND_ROOT, relPath);
  const compiled = ts.transpileModule(fs.readFileSync(fullPath, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  class FakeElement {}
  const sandbox = {
    exports: {},
    require: (spec) => {
      assert.ok(spec in mocks, `Unmocked dependency in ${relPath}: ${spec}`);
      return mocks[spec];
    },
    JSON,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Error,
    Promise,
    TextEncoder,
    TextDecoder,
    Node: FakeElement,
    HTMLElement: FakeElement,
    document: {
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      getElementById: () => null,
    },
    window: {
      confirm: () => true,
      addEventListener() {},
      removeEventListener() {},
      location: { hash: '' },
      setTimeout,
      clearTimeout,
    },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    crypto,
    structuredClone,
    console,
    setTimeout,
    clearTimeout,
    ...extraGlobals,
  };
  vm.runInNewContext(compiled, sandbox);

  return {
    get tree() {
      return tree;
    },
    update(nextProps) {
      props = { ...props, ...nextProps };
      dirty = true;
    },
    async settle() {
      for (let round = 0; round < 40; round += 1) {
        index = 0;
        dirty = false;
        tree = sandbox.exports.default(props);
        const queued = effects;
        effects = [];
        for (const eff of queued) eff();
        await tick();
        await tick();
        if (!dirty && effects.length === 0) return;
      }
      throw new Error(`Unstable effects in ${relPath}`);
    },
    unmount() {
      for (const cell of cells) cell?.cleanup?.();
    },
  };
}

function makeRichCodebookQuestionnaire() {
  const d = newQuestionnaire();
  d.title = '社区适老化助餐服务可持续运营调查问卷';
  d.questions = [
    {
      ...newQuestion('q-screen', 'S1'),
      text: '您过去半年是否在本地社区居住满三个月',
      type: 'single',
      purpose: 'screening',
      analysis: 'routing',
      required: true,
      decisionUse: '筛选常住目标受访对象',
      choices: [
        { code: '1', label: '是（继续作答）' },
        { code: '2', label: '否（终止作答）' },
      ],
    },
    {
      ...newQuestion('q-age', 'Q1'),
      text: '您的周岁年龄分段',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      required: true,
      decisionUse: '对照统计年鉴执行事后分层与多亚组异质性检验',
      choices: [
        { code: '1', label: '60至69岁' },
        { code: '2', label: '70至79岁' },
        { code: '3', label: '80岁及以上' },
      ],
    },
    {
      ...newQuestion('q-channels', 'Q2'),
      text: '您了解社区助餐补贴政策的渠道',
      type: 'multi',
      purpose: 'research',
      researchQuestion: '信息触达覆盖',
      analysis: 'description',
      required: true,
      decisionUse: '优化社区宣传触点',
      choices: [
        { code: '1', label: '社区公告栏' },
        { code: '2', label: '网格员入户' },
        { code: '3', label: '子女微信转发' },
      ],
    },
    {
      ...newQuestion('q-sat-1', 'Q3'),
      text: '助餐点低盐低糖适老菜品搭配合理',
      type: 'likert',
      purpose: 'research',
      construct: '餐食品质感知',
      researchQuestion: '衡量餐食适老品质',
      analysis: 'measurement',
      required: true,
      decisionUse: '改进菜单营养结构',
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不同意',
      maxLabel: '非常同意',
      reverse: false,
    },
    {
      ...newQuestion('q-sat-2', 'Q4'),
      text: '助餐点取餐排队流程繁琐且耗费体力',
      type: 'likert',
      purpose: 'research',
      construct: '餐食品质感知',
      researchQuestion: '衡量就餐便捷体验',
      analysis: 'association',
      required: true,
      decisionUse: '简化刷脸核销环节',
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不同意',
      maxLabel: '非常同意',
      reverse: true,
    },
    {
      ...newQuestion('q-sat-3', 'Q5'),
      text: '助餐点餐具消毒与留样公示令人放心',
      type: 'likert',
      purpose: 'research',
      construct: '餐食品质感知',
      researchQuestion: '衡量食安信任',
      analysis: 'association',
      required: true,
      decisionUse: '强化明厨亮灶监督',
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不同意',
      maxLabel: '非常同意',
      reverse: false,
    },
    {
      ...newQuestion('q-sub-follow', 'Q6'),
      text: '若社区提供上门送餐服务时的满意态度',
      type: 'single',
      purpose: 'research',
      researchQuestion: 'KANO 正向需求判别',
      analysis: 'description',
      required: false,
      decisionUse: '识别魅力型与必备型配送属性',
      choices: [
        { code: '1', label: '我很喜欢' },
        { code: '2', label: '理应如此' },
        { code: '3', label: '无所谓' },
        { code: '4', label: '勉强接受' },
        { code: '5', label: '我很不喜欢' },
      ],
      condition: { questionId: 'q-age', codes: ['2', '3'] },
    },
    {
      ...newQuestion('q-spend', 'Q7'),
      text: '您每餐愿意自付的最高金额（元）',
      type: 'number',
      purpose: 'research',
      researchQuestion: '测算自付意愿区间',
      analysis: 'association',
      required: false,
      decisionUse: '制定阶梯补贴定价',
      choices: [],
      min: 0,
      max: 50,
    },
    {
      ...newQuestion('q-open', 'Q8'),
      text: '您对社区食堂改进还有哪些具体建议',
      type: 'text',
      purpose: 'research',
      researchQuestion: '收集开放改进诉求',
      analysis: 'coding',
      required: false,
      decisionUse: '提炼典型高频痛点',
      choices: [],
    },
  ];
  return d;
}

// ============================================================================
// Group A: `questionnaire-codebook.ts` Edition-17 Variable Codebook Engine
// ============================================================================

test('1. buildQuestionnaireCodebook emits canonical 9 Edition-17 headers and schema identifier', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  assert.equal(cb.schema, QUESTIONNAIRE_CODEBOOK_SCHEMA);
  assert.deepEqual(cb.headers, [...CODEBOOK_HEADERS]);
  assert.equal(cb.headers.length, 9);
  assert.deepEqual(DEFAULT_MISSING_CODES, ['-99', '-98']);
  assert.equal(cb.entries.length, 9);
  assert.equal(cb.rows.length, 9);
  for (const row of cb.rows) {
    assert.equal(row.length, 9);
  }
});

test('2. 5-point reverse Likert item derives exact 6 - x reverse recoding formula', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  const q4 = cb.entries.find((e) => e.variable === 'Q4');
  assert.ok(q4);
  assert.equal(q4.reverse, true);
  assert.equal(q4.reverseFormula, '6 - x');
  assert.match(q4.reverseFormulaDisplay, /6 - x/u);

  const q3 = cb.entries.find((e) => e.variable === 'Q3');
  assert.equal(q3?.reverse, false);
  assert.equal(q3?.reverseFormula, null);
  assert.equal(q3?.reverseFormulaDisplay, '正向计分（无需反向）');
});

test('3. 7-point (1..7) and 0..10 reverse Likert scales generalize to 8 - x and 10 - x', () => {
  const d = newQuestionnaire();
  d.questions = [
    {
      ...newQuestion('q7', 'L7'),
      text: '七级反向题',
      type: 'likert',
      construct: '服务阻力',
      min: 1,
      max: 7,
      minLabel: '完全不同意',
      maxLabel: '完全同意',
      reverse: true,
      choices: [],
    },
    {
      ...newQuestion('q10', 'L10'),
      text: '零至十反向题',
      type: 'likert',
      construct: '退订倾向',
      min: 0,
      max: 10,
      minLabel: '绝不可能',
      maxLabel: '极其可能',
      reverse: true,
      choices: [],
    },
  ];
  const cb = buildQuestionnaireCodebook(d);
  assert.equal(cb.entries[0].reverseFormula, '8 - x');
  assert.equal(cb.entries[1].reverseFormula, '10 - x');
});

test('4. missing value convention distinguishes -99 skip/system missing and -98 refusal/uncertain missing', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  const conditionalQ = cb.entries.find((e) => e.variable === 'Q6');
  const optionalQ = cb.entries.find((e) => e.variable === 'Q8');
  assert.match(conditionalQ.missingCodeSpec, /-99/u);
  assert.match(conditionalQ.missingCodeSpec, /-98/u);
  assert.match(optionalQ.missingCodeSpec, /-98/u);
  assert.match(cb.note, /-99.*-98/u);
});

test('5. conditional skip routing resolves parent variable and choice labels cleanly', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  const q6 = cb.entries.find((e) => e.variable === 'Q6');
  assert.match(q6.skipCondition, /Q1/u);
  assert.match(q6.skipCondition, /70至79岁/u);
  assert.match(q6.skipCondition, /80岁及以上/u);
  assert.match(q6.skipCondition, /-99/u);

  const screenQ = cb.entries.find((e) => e.variable === 'S1');
  assert.match(screenQ.skipCondition, /前置必答/u);
});

test('6. orphan parent condition degrades honestly without throwing', () => {
  const d = newQuestionnaire();
  d.questions[0].condition = { questionId: 'deleted-parent', codes: ['1'] };
  const cb = buildQuestionnaireCodebook(d);
  assert.match(cb.entries[0].skipCondition, /deleted-parent/u);
  assert.match(cb.entries[0].skipCondition, /-99/u);
});

test('7. measurement scale & valid coding domain cover single, ordered-single, multi, likert, number, and text', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  const byVar = Object.fromEntries(cb.entries.map((e) => [e.variable, e]));
  assert.equal(byVar.S1.measurementScale, '名义定类尺度');
  assert.equal(byVar.Q1.measurementScale, '定序分类尺度');
  assert.match(byVar.Q2.measurementScale, /多选 0\/1 二元拆列/u);
  assert.match(byVar.Q2.validCodingDomain, /0 = 未勾选，1 = 勾选/u);
  assert.match(byVar.Q3.measurementScale, /5 级李克特/u);
  assert.match(byVar.Q3.validCodingDomain, /1\.\.5 连续整数/u);
  assert.equal(byVar.Q7.measurementScale, '连续定距或比率尺度');
  assert.match(byVar.Q7.validCodingDomain, /\[0, 50\]/u);
  assert.equal(byVar.Q8.measurementScale, '定性开放文本编码');
});

test('8. construct operationalization summary computes CFA degrees of freedom and reverse item list', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  assert.equal(cb.summary.constructCount, 1);
  assert.equal(cb.constructs[0].construct, '餐食品质感知');
  assert.equal(cb.constructs[0].itemCount, 3);
  assert.equal(cb.constructs[0].degreesOfFreedom, 0);
  assert.deepEqual(cb.constructs[0].variables, ['Q3', 'Q4', 'Q5']);
  assert.deepEqual(cb.constructs[0].reverseVariables, ['Q4']);
  assert.match(cb.constructs[0].cfaReadinessLabel, /恰好识别/u);
});

test('9. plannedStatisticalModel maps screening, background, KANO, Likert construct, multi, number, and text items', () => {
  const cb = buildQuestionnaireCodebook(makeRichCodebookQuestionnaire());
  const byVar = Object.fromEntries(cb.entries.map((e) => [e.variable, e]));
  assert.match(byVar.S1.plannedStatisticalModel, /四阶数据清洗纳排漏斗/u);
  assert.match(byVar.Q1.plannedStatisticalModel, /事后分层加权与多亚组异质性/u);
  assert.match(byVar.Q2.plannedStatisticalModel, /多重响应/u);
  assert.match(byVar.Q3.plannedStatisticalModel, /Cronbach α/u);
  assert.match(byVar.Q4.plannedStatisticalModel, /调节简单斜率与 fsQCA/u);
  assert.match(byVar.Q6.plannedStatisticalModel, /KANO 5×5/u);
  assert.match(byVar.Q7.plannedStatisticalModel, /双重差分（DID）/u);
  assert.match(byVar.Q8.plannedStatisticalModel, /定性交叉印证/u);
});

test('10. blind-review sanitizer scrubs university names, advisor metadata, phone, and email while preserving 全国大学生', () => {
  const d = makeRichCodebookQuestionnaire();
  d.title = '浙江大学公共管理学院课题组老年助餐问卷（指导教师：张某某 13800138000 test@zju.edu.cn）';
  d.questions[0].text = '全国大学生市场调查参赛调研：感谢参与复旦大学社会学系调研';
  const cb = buildQuestionnaireCodebook(d);

  assert.ok(cb.summary.blindRedactionsCount >= 4);
  assert.doesNotMatch(cb.blindSafeAppendixBlock, /浙江大学|复旦大学|张某某|13800138000|zju\.edu\.cn/u);
  assert.match(cb.blindSafeAppendixBlock, /全国大学生市场调查与分析大赛/u);
  assert.match(cb.entries[0].stemSummary, /全国大学生市场调查/u);
});

test('11. markdownBooktabs, latexBooktabs, and blindSafeAppendixBlock stay 100% bracket/bold/p=0.000/jargon clean', () => {
  const cb = buildQuestionnaireCodebook(exampleQuestionnaire());
  const md = renderCodebookMarkdownBooktabs(cb);
  const app = renderBlindSafeCodebookAppendix(exampleQuestionnaire());
  assert.equal(md, cb.markdownBooktabs);
  assert.equal(app, cb.blindSafeAppendixBlock);
  assert.match(cb.latexBooktabs, /\\toprule/u);
  assert.match(cb.latexBooktabs, /\\midrule/u);
  assert.match(cb.latexBooktabs, /\\bottomrule/u);

  for (const text of [cb.markdownBooktabs, cb.latexBooktabs, cb.blindSafeAppendixBlock, cb.note]) {
    assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(text, BARE_BOLD_RE);
    assert.doesNotMatch(text, ZERO_P_RE);
    assert.doesNotMatch(text, QA_ABBREV_RE);
    assert.doesNotMatch(text, CAUSAL_OVERREACH_RE);
    assert.doesNotMatch(text, PRIVATE_JARGON_RE);
  }
});

test('12. custom missing codes option overrides -99/-98 deterministically and invalid input throws Chinese error', () => {
  const cb = buildQuestionnaireCodebook(exampleQuestionnaire(), {
    systemOrSkipMissingCode: '-999',
    refusalMissingCode: '-888',
  });
  assert.match(cb.note, /-999\/-888/u);
  assert.throws(() => buildQuestionnaireCodebook(null), /问卷设计对象无效/u);
});

test('13. QuestionnaireReview.tsx mounts collapsible codebook preview and copies Markdown & blind-safe appendix blocks', async () => {
  const design = makeRichCodebookQuestionnaire();
  const parsed = parseQuestionnaireLibraryContent(design);
  const sha = createHash('sha256').update(parsed.serialized).digest('hex');
  const clipboardWrites = [];

  const screen = mountTsxComponent(
    'components/design/QuestionnaireReview.tsx',
    {
      '@/lib/questionnaire-codebook': codebookMod,
      '@/lib/questionnaire-redteam': redteamMod,
      '@/lib/questionnaire-review': reviewMod,
      '@/lib/questionnaire-version': versionMod,
      '@/lib/questionnaire-revision': revisionMod,
      './QuestionnaireReview.module.css': cssProxy,
    },
    {
      source: {
        id: '22222222-2222-4222-8222-222222222222',
        projectId: '11111111-1111-4111-8111-111111111111',
        revision: 3,
        baseRevision: 2,
        operation: 'append',
        label: '定稿版 v3',
        title: design.title,
        sha256: sha,
        size: parsed.size,
        createdAt: '2026-11-27T00:00:00.000Z',
        repairOrigin: null,
        content: design,
      },
      scope: 'a'.repeat(64),
      currentRevision: 3,
      disabled: false,
      isCurrent: () => true,
      onPrepareRevision() {},
    },
    {
      navigator: {
        clipboard: {
          writeText: async (txt) => {
            clipboardWrites.push(txt);
          },
        },
      },
    },
  );
  await screen.settle();

  const detailsNode = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.ok(detailsNode, 'Collapsible questionnaire codebook <details> must render');
  const panelText = vmText(detailsNode);
  assert.match(panelText, /调查问卷变量编码簿与构念操作化对照表 · 9 题 · 1 个构念 · 1 道反向题/u);
  assert.match(panelText, /6 - x/u);

  const copyMdBtn = walkVmNodes(detailsNode).find(
    (n) => n.type === 'button' && vmText(n).includes('复制三线表 Markdown'),
  );
  assert.ok(copyMdBtn);
  await copyMdBtn.props.onClick();
  await screen.settle();
  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /\| 题号 \| 变量名 \| 测量尺度 \|/u);

  const copyAppBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('复制盲审安全附录块'),
  );
  assert.ok(copyAppBtn);
  await copyAppBtn.props.onClick();
  await screen.settle();
  assert.equal(clipboardWrites.length, 2);
  assert.match(clipboardWrites[1], /第十七届全国大学生市场调查与分析大赛/u);
  screen.unmount();
});

test('14. questionnaire-codebook.ts has zero React/DOM/ECharts runtime dependencies (0.0 KB initial bundle impact)', () => {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/questionnaire-codebook.ts'), 'utf8');
  const sf = ts.createSourceFile('questionnaire-codebook.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  sf.forEachChild((node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      assert.equal(node.moduleSpecifier.text, './questionnaire.ts');
    }
  });
  assert.doesNotMatch(src, /\b(?:window|document|localStorage|sessionStorage)\b/u);
  assert.doesNotMatch(src, RAW_HEX_COLOR_RE);
});

// ============================================================================
// Group B: Full 8-Method `GrandFinalsMethodsPanel.tsx` Workbench & Edge Guards
// ============================================================================

function makeEightMethodSurveyFixture() {
  const headers = [
    'KANO正向题',
    'KANO反向题',
    '政策知晓度X',
    '数字素养调节W',
    '服务可及度M',
    '综合满意度Y',
    '试点社区分组',
    '调查轮次期数',
    '年龄亚组分层',
    '家庭规模控制C',
  ];
  const rows = Array.from({ length: 120 }, (_, idx) => {
    const kanoFunc = idx % 5 === 0 ? '2' : '1';
    const kanoDys = idx % 4 === 0 ? '4' : '5';
    const x = ((idx % 5) + 1);
    const w = (((idx * 3 + 1) % 5) + 1);
    const c = (((idx * 2) % 4) + 1);
    const m = Math.min(5, Math.max(1, Number((0.48 * x + 0.32 * w + (idx % 3) * 0.25).toFixed(2))));
    const treat = x + c >= 6 ? (idx % 5 === 0 ? 0 : 1) : idx % 4 === 0 ? 1 : 0;
    const period = (idx % 4) + 1; // periods 1, 2, 3, 4 (pre: 1,2; post: 3,4)
    const post = period >= 3 ? 1 : 0;
    const subgroup = idx < 55 ? '低龄老年组' : idx < 100 ? '中龄老年组' : '高龄探索组'; // 55, 45, 20 (<30!)
    const subBoost = subgroup === '低龄老年组' ? 0.35 * x : subgroup === '中龄老年组' ? 0.15 * x : -0.05 * x;
    const y = Number(
      (
        1.5 +
        0.35 * x +
        0.22 * w +
        0.18 * (x - 3) * (w - 3) +
        0.3 * m +
        0.12 * c +
        0.25 * treat +
        0.15 * period +
        0.85 * treat * post +
        subBoost +
        ((idx % 7) - 3) * 0.08
      ).toFixed(3),
    );
    return [
      kanoFunc,
      kanoDys,
      String(x),
      String(w),
      String(m),
      String(y),
      String(treat),
      String(period),
      subgroup,
      String(c),
    ];
  });
  const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  const profile = profileSurvey(table, ['-99', '-98']);
  return { table, profile };
}

function mountEightMethodPanel(extraProps = {}, customGrandFinalsMod = grandFinalsInsertMod) {
  const { table, profile } = makeEightMethodSurveyFixture();
  return mountTsxComponent(
    'components/analysis/GrandFinalsMethodsPanel.tsx',
    {
      '@/components/math/Tex': {
        Formula: ({ tex }) => ({ type: 'Formula', props: { tex } }),
        Tex: ({ tex }) => ({ type: 'Tex', props: { tex } }),
      },
      '@/lib/advanced-analysis': advancedAnalysis,
      '@/lib/grand-finals-insert': customGrandFinalsMod,
      '@/lib/inline-math': inlineMath,
      '@/lib/report-templates': reportTemplates,
      './AdvancedMethods.module.css': cssProxy,
    },
    {
      table,
      profile,
      missingCodes: ['-99', '-98'],
      simulated: true,
      sourceName: '多期老年助餐追踪模拟调查表',
      sourceHash: 'f'.repeat(64),
      ...extraProps,
    },
  );
}

test('15. GRAND_FINALS_METHODS and GrandFinalsMethodsPanel expose >= 8 Grand-Finals methods with stable core 8 ordering', async () => {
  assert.deepEqual(
    grandFinalsInsertMod.GRAND_FINALS_METHODS.slice(0, 8).map((m) => m.id),
    ['kano', 'fsqca', 'mediation', 'psm', 'post_stratify', 'moderation', 'subgroup_forest', 'did'],
  );
  const screen = mountEightMethodPanel();
  await screen.settle();
  const radios = walkVmNodes(screen.tree).filter(
    (n) => n.type === 'button' && n.props?.role === 'radio',
  );
  assert.ok(radios.length >= 8);
  screen.unmount();
});

test('16. interactive moderation run computes mean-centered VIF & -1SD/Mean/+1SD simple slopes and locks 写进报告', async () => {
  const inserts = [];
  const screen = mountEightMethodPanel({ onReportInsert: (ins) => inserts.push(ins) });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('调节与简单斜率'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });

  setSel('调节模型自变量 X', 2);
  setSel('调节变量 W（自动均值中心化）', 3);
  setSel('调节模型因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'input' && n.props?.['aria-label'] === '调节控制变量 家庭规模控制C')
    .props.onChange();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const previewText = vmText(screen.tree);
  assert.match(previewText, /中心化|简单斜率|VIF/u);
  assert.ok(walkVmNodes(screen.tree).some((n) => n.type === 'Formula'));
  assert.ok(walkVmNodes(screen.tree).some((n) => n.type === 'table'));

  const writeBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '写进报告',
  );
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');
  const tableItem = inserts[0].items.find((i) => i.kind === 'table');
  assert.equal(tableItem.result.method, 'moderation-slopes');

  const locked = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已写进报告',
  );
  assert.ok(locked);
  assert.equal(locked.props.disabled, true);
  await locked.props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);
  screen.unmount();
});

test('17. switching moderation SE mode (hc1 -> ols) invalidates preview and unlocks 写进报告 after recomputing', async () => {
  const inserts = [];
  const screen = mountEightMethodPanel({ onReportInsert: (ins) => inserts.push(ins) });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('调节与简单斜率'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('调节模型自变量 X', 2);
  setSel('调节变量 W（自动均值中心化）', 3);
  setSel('调节模型因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);

  setSel('标准误估计方式', 'ols');
  await screen.settle();
  assert.equal(
    walkVmNodes(screen.tree).some(
      (n) => n.type === 'button' && ['写进报告', '已写进报告'].includes(vmText(n).trim()),
    ),
    false,
  );

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 2);
  screen.unmount();
});

test('18. incomplete moderation selection refuses cleanly with Chinese alert', async () => {
  const screen = mountEightMethodPanel();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('调节与简单斜率'))
    .props.onClick();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  const alertNode = walkVmNodes(screen.tree).find((n) => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(vmText(alertNode), /调节变量 W/u);
  screen.unmount();
});

test('19. interactive subgroup_forest run estimates subgroup slopes, flags n_g < 30, and inserts into compare.tests', async () => {
  const inserts = [];
  const screen = mountEightMethodPanel({ onReportInsert: (ins) => inserts.push(ins) });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('多亚组异质性'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('亚组预测变量 X', 2);
  setSel('亚组结果变量 Y', 5);
  setSel('亚组人口学或情境分层列', 8);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'input' && n.props?.['aria-label'] === '亚组控制变量 家庭规模控制C')
    .props.onChange();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const previewText = vmText(screen.tree);
  assert.match(previewText, /高龄探索组/u);
  assert.match(previewText, /30|异质性|交互/u);

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'compare.tests');
  const tableItem = inserts[0].items.find((i) => i.kind === 'table');
  assert.equal(tableItem.result.method, 'subgroup-forest');
  screen.unmount();
});

test('20. incomplete subgroup_forest selection refuses cleanly with Chinese alert', async () => {
  const screen = mountEightMethodPanel();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('多亚组异质性'))
    .props.onClick();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  const alertNode = walkVmNodes(screen.tree).find((n) => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(vmText(alertNode), /分层列/u);
  screen.unmount();
});

test('21. interactive DID run inspects multi-period column, checks parallel trend p_pre, and inserts into drivers.model', async () => {
  const inserts = [];
  const screen = mountEightMethodPanel({ onReportInsert: (ins) => inserts.push(ins) });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('DID'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('处理组标识列（0 / 1 编码，1 = 干预组）', 6);
  setSel('观测时期或轮次数值列', 7);
  setSel('双重差分结果变量列', 5);
  await screen.settle();

  // Policy period selector must appear automatically once multi-period timeCol is selected
  const policySel = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '政策干预起始期',
  );
  assert.ok(policySel);

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const previewText = vmText(screen.tree);
  assert.match(previewText, /平行趋势|双重差分/u);

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].node, 'drivers.model');
  const tableItem = inserts[0].items.find((i) => i.kind === 'table');
  assert.equal(tableItem.result.method, 'did-quasi-exp');
  screen.unmount();
});

test('22. explicit policyPeriod selection in DID updates specification and runs cleanly', async () => {
  const inserts = [];
  const screen = mountEightMethodPanel({ onReportInsert: (ins) => inserts.push(ins) });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('DID'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('处理组标识列（0 / 1 编码，1 = 干预组）', 6);
  setSel('观测时期或轮次数值列', 7);
  setSel('双重差分结果变量列', 5);
  await screen.settle();

  setSel('政策干预起始期', '3');
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'input' && n.props?.['aria-label'] === '双重差分控制变量 家庭规模控制C')
    .props.onChange();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);
  screen.unmount();
});

test('23. incomplete DID selection refuses cleanly with Chinese alert', async () => {
  const screen = mountEightMethodPanel();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('DID'))
    .props.onClick();
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();
  const alertNode = walkVmNodes(screen.tree).find((n) => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(vmText(alertNode), /时期数值列/u);
  screen.unmount();
});

test('24. questionnaire prepare reverse-scoring integrates cleanly with moderation simple slopes', async () => {
  const { table } = makeEightMethodSurveyFixture();
  const inserts = [];
  const screen = mountEightMethodPanel({
    onReportInsert: (ins) => inserts.push(ins),
    prepare: () => ({
      table,
      problems: [],
      reverse: [{ column: 2, min: 1, max: 5, name: '政策知晓度X' }],
      scope: ['按已确认问卷对应取数。'],
    }),
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('调节与简单斜率'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('调节模型自变量 X', 2);
  setSel('调节变量 W（自动均值中心化）', 3);
  setSel('调节模型因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /“政策知晓度X”已按问卷反向计分/u);
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(inserts.length, 1);
  screen.unmount();
});

test('25. all 8 Grand-Finals methods apply sequentially into one EditorContent report with zero dangling references', async () => {
  const { table } = makeEightMethodSurveyFixture();
  const specs = [
    { method: 'kano', pairs: [{ functionalCol: 0, dysfunctionalCol: 1 }] },
    { method: 'fsqca', outcomeCol: 5, conditionCols: [2, 3, 4] },
    { method: 'mediation', predictorCol: 2, mediatorCol: 4, outcomeCol: 5 },
    { method: 'psm', treatmentCol: 6, outcomeCol: 5, covariateCols: [2, 9] },
    {
      method: 'post_stratify',
      stratumCol: 8,
      yearbookTargets: { 低龄老年组: 45, 中龄老年组: 35, 高龄探索组: 20 },
    },
    { method: 'moderation', predictorCol: 2, moderatorCol: 3, outcomeCol: 5, covariateCols: [9] },
    { method: 'subgroup_forest', predictorCol: 2, outcomeCol: 5, subgroupCol: 8 },
    { method: 'did', treatmentCol: 6, timeCol: 7, outcomeCol: 5, policyPeriod: 3 },
  ];

  let content = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });

  for (const spec of specs) {
    const bundle = await grandFinalsInsertMod.computeAndBuildGrandFinalsBundle(
      spec,
      table,
      { name: '八方法综合验收表', hash: 'a'.repeat(64), simulated: true },
      { missingCodes: ['-99', '-98'] },
    );
    content = applyReportInsert(content, bundle.insert).content;
  }

  assert.equal(content.quality.results.length, 8);
  assert.deepEqual(danglingReferences(content), []);
});

test('26. buildQuestionnaireCodebook classifies 4-item over-identified (df=2) and 2-item under-identified (df=-1) constructs', () => {
  const d = newQuestionnaire();
  d.questions = [
    ...[1, 2, 3, 4].map((n) => ({
      ...newQuestion(`q-over-${n}`, `A${n}`),
      text: `四题构念题${n}`,
      type: 'likert',
      construct: '制度信任',
      min: 1,
      max: 5,
      minLabel: '低',
      maxLabel: '高',
      choices: [],
    })),
    ...[1, 2].map((n) => ({
      ...newQuestion(`q-under-${n}`, `B${n}`),
      text: `双题构念题${n}`,
      type: 'likert',
      construct: '感知成本',
      min: 1,
      max: 5,
      minLabel: '低',
      maxLabel: '高',
      choices: [],
    })),
  ];
  const cb = buildQuestionnaireCodebook(d);
  assert.equal(cb.constructs[0].degreesOfFreedom, 2);
  assert.match(cb.constructs[0].cfaReadinessLabel, /过识别/u);
  assert.equal(cb.constructs[1].degreesOfFreedom, -1);
  assert.match(cb.constructs[1].cfaReadinessLabel, /欠识别/u);
});

test('27. questionnaire without multi-item Likert constructs emits clear guidance in blindSafeAppendixBlock', () => {
  const d = newQuestionnaire();
  d.questions[0].text = '受访者所在城市类型';
  const cb = buildQuestionnaireCodebook(d);
  assert.equal(cb.constructs.length, 0);
  assert.match(cb.blindSafeAppendixBlock, /至少配置 3 道/u);
});

test('28. single-choice (>6 options) and multi-choice (>4 options) format concise coding summaries', () => {
  const d = newQuestionnaire();
  d.questions = [
    {
      ...newQuestion('q-many-single', 'Q1'),
      text: '七分类单选题',
      type: 'single',
      choices: Array.from({ length: 7 }, (_, i) => ({ code: String(i + 1), label: `类别${i + 1}` })),
    },
    {
      ...newQuestion('q-many-multi', 'Q2'),
      text: '六选项多选题',
      type: 'multi',
      choices: Array.from({ length: 6 }, (_, i) => ({ code: String(i + 1), label: `渠道${i + 1}` })),
    },
  ];
  const cb = buildQuestionnaireCodebook(d);
  assert.match(cb.entries[0].validCodingDomain, /等共 7 项/u);
  assert.match(cb.entries[1].validCodingDomain, /共 6 项/u);
});

test('29. numeric questions with lower-only, upper-only, and unbounded domains format accurately', () => {
  const d = newQuestionnaire();
  d.questions = [
    { ...newQuestion('n1', 'N1'), text: '下限题', type: 'number', min: 0, max: null, choices: [] },
    { ...newQuestion('n2', 'N2'), text: '上限题', type: 'number', min: null, max: 100, choices: [] },
    { ...newQuestion('n3', 'N3'), text: '无界题', type: 'number', min: null, max: null, choices: [] },
  ];
  const cb = buildQuestionnaireCodebook(d);
  assert.match(cb.entries[0].validCodingDomain, />= 0/u);
  assert.match(cb.entries[1].validCodingDomain, /<= 100/u);
  assert.equal(cb.entries[2].validCodingDomain, '非缺失有限实数域');
});

test('30. QuestionnaireReview.tsx remains resilient when clipboard API is absent', async () => {
  const design = exampleQuestionnaire();
  const parsed = parseQuestionnaireLibraryContent(design);
  const sha = createHash('sha256').update(parsed.serialized).digest('hex');
  const screen = mountTsxComponent(
    'components/design/QuestionnaireReview.tsx',
    {
      '@/lib/questionnaire-codebook': codebookMod,
      '@/lib/questionnaire-redteam': redteamMod,
      '@/lib/questionnaire-review': reviewMod,
      '@/lib/questionnaire-version': versionMod,
      '@/lib/questionnaire-revision': revisionMod,
      './QuestionnaireReview.module.css': cssProxy,
    },
    {
      source: {
        id: '22222222-2222-4222-8222-222222222222',
        projectId: '11111111-1111-4111-8111-111111111111',
        revision: 1,
        baseRevision: 0,
        operation: 'append',
        label: 'v1',
        title: design.title,
        sha256: sha,
        size: parsed.size,
        createdAt: '2026-11-27T00:00:00.000Z',
        repairOrigin: null,
        content: design,
      },
      scope: 'a'.repeat(64),
      currentRevision: 1,
      disabled: false,
      isCurrent: () => true,
      onPrepareRevision() {},
    },
  );
  await screen.settle();
  const copyBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('复制三线表 Markdown'),
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await screen.settle();
  screen.unmount();
});

test('31. QuestionnaireReview.tsx recomputes codebook summary when source version content updates', async () => {
  const v1 = newQuestionnaire();
  v1.questions[0].text = '初始单题';
  const v2 = makeRichCodebookQuestionnaire();
  const mkSource = (content, rev) => {
    const parsed = parseQuestionnaireLibraryContent(content);
    return {
      id: `22222222-2222-4222-8222-22222222222${rev}`,
      projectId: '11111111-1111-4111-8111-111111111111',
      revision: rev,
      baseRevision: rev - 1,
      operation: 'append',
      label: `v${rev}`,
      title: content.title,
      sha256: createHash('sha256').update(parsed.serialized).digest('hex'),
      size: parsed.size,
      createdAt: '2026-11-27T00:00:00.000Z',
      repairOrigin: null,
      content,
    };
  };

  const screen = mountTsxComponent(
    'components/design/QuestionnaireReview.tsx',
    {
      '@/lib/questionnaire-codebook': codebookMod,
      '@/lib/questionnaire-redteam': redteamMod,
      '@/lib/questionnaire-review': reviewMod,
      '@/lib/questionnaire-version': versionMod,
      '@/lib/questionnaire-revision': revisionMod,
      './QuestionnaireReview.module.css': cssProxy,
    },
    {
      source: mkSource(v1, 1),
      scope: 'a'.repeat(64),
      currentRevision: 2,
      disabled: false,
      isCurrent: () => true,
      onPrepareRevision() {},
    },
  );
  await screen.settle();
  assert.match(vmText(screen.tree), /调查问卷变量编码簿与构念操作化对照表 · 1 题/u);

  screen.update({ source: mkSource(v2, 2) });
  await screen.settle();
  assert.match(vmText(screen.tree), /调查问卷变量编码簿与构念操作化对照表 · 9 题/u);
  screen.unmount();
});

test('32. AST scan confirms QuestionnaireReview.tsx uses type-only + dynamic import for questionnaire-codebook', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/design/QuestionnaireReview.tsx'),
    'utf8',
  );
  const sf = ts.createSourceFile('QuestionnaireReview.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasDynamicCodebookImport = false;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@/lib/questionnaire-codebook'
    ) {
      assert.equal(Boolean(node.importClause?.isTypeOnly), true);
    }
  });
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === '@/lib/questionnaire-codebook'
    ) {
      hasDynamicCodebookImport = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.equal(hasDynamicCodebookImport, true);
});

test('33. WCAG control audit on GrandFinalsMethodsPanel.tsx and QuestionnaireReview.tsx: 100% typed buttons & labeled controls', () => {
  for (const relPath of [
    'components/analysis/GrandFinalsMethodsPanel.tsx',
    'components/design/QuestionnaireReview.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const violations = [];

    function hasEnclosingLabel(node) {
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
            const name = prop.name.getText(sf);
            const val =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(name, val);
          }
        }
        if (attrs.has('style')) violations.push(`${relPath}: inline style attribute forbidden`);
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${relPath}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${relPath}: <${tag}> missing label or aria-label`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('34. AST de-tech & typography scan across questionnaire-codebook.ts, QuestionnaireReview.tsx, and GrandFinalsMethodsPanel.tsx', () => {
  for (const relPath of [
    'lib/questionnaire-codebook.ts',
    'components/design/QuestionnaireReview.tsx',
    'components/analysis/GrandFinalsMethodsPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const kind = relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, kind);
    const hits = [];

    function visit(node) {
      if (ts.isRegularExpressionLiteral(node)) return;
      if (
        node.parent &&
        ts.isImportDeclaration(node.parent) &&
        node.parent.moduleSpecifier === node
      ) {
        return;
      }
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) hits.push(`${relPath} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) hits.push(`${relPath} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) hits.push(`${relPath} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) hits.push(`${relPath} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) hits.push(`${relPath} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) hits.push(`${relPath} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) hits.push(`${relPath} [jargon]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(hits, []);
  }
});

test('35. runtime strings produced by moderation, subgroup_forest, and did stay free of brackets, bare **, p=0.000, and causal overreach', () => {
  const { table } = makeEightMethodSurveyFixture();
  for (const spec of [
    { method: 'moderation', predictorCol: 2, moderatorCol: 3, outcomeCol: 5 },
    { method: 'subgroup_forest', predictorCol: 2, outcomeCol: 5, subgroupCol: 8 },
    { method: 'did', treatmentCol: 6, timeCol: 7, outcomeCol: 5, policyPeriod: 3 },
  ]) {
    const run = grandFinalsInsertMod.runGrandFinalsMethod(spec, table, ['-99', '-98']);
    assert.ok(!('refused' in run));
    const serialized = JSON.stringify(run.writing);
    assert.doesNotMatch(serialized, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(serialized, BARE_BOLD_RE);
    assert.doesNotMatch(serialized, ZERO_P_RE);
    assert.doesNotMatch(serialized, CAUSAL_OVERREACH_RE);
    assert.doesNotMatch(serialized, PRIVATE_JARGON_RE);
  }
});

test('36. CSS module classes referenced in GrandFinalsMethodsPanel.tsx and QuestionnaireReview.tsx all exist in their stylesheets', () => {
  const pairs = [
    ['components/analysis/GrandFinalsMethodsPanel.tsx', 'components/analysis/AdvancedMethods.module.css'],
    ['components/design/QuestionnaireReview.tsx', 'components/design/QuestionnaireReview.module.css'],
  ];
  for (const [tsxRel, cssRel] of pairs) {
    const tsxSrc = fs.readFileSync(path.join(FRONTEND_ROOT, tsxRel), 'utf8');
    const cssSrc = fs.readFileSync(path.join(FRONTEND_ROOT, cssRel), 'utf8');
    const definedClasses = new Set(
      [...cssSrc.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map((m) => m[1]),
    );
    const usedClasses = [...tsxSrc.matchAll(/\bstyles\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map(
      (m) => m[1],
    );
    assert.ok(usedClasses.length > 0);
    for (const cls of usedClasses) {
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls} in ${cssRel}`);
    }
  }
});

test('37. unmounting GrandFinalsMethodsPanel while grandFinalsInsert is pending suppresses late onReportInsert callback', async () => {
  let resolvePending;
  const delayedMod = {
    ...grandFinalsInsertMod,
    grandFinalsInsert: () =>
      new Promise((resolve) => {
        resolvePending = resolve;
      }),
  };
  const inserts = [];
  const screen = mountEightMethodPanel(
    { onReportInsert: (ins) => inserts.push(ins) },
    delayedMod,
  );
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('调节与简单斜率'))
    .props.onClick();
  await screen.settle();

  const setSel = (aria, val) =>
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === aria)
      .props.onChange({ target: { value: String(val) } });
  setSel('调节模型自变量 X', 2);
  setSel('调节变量 W（自动均值中心化）', 3);
  setSel('调节模型因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const writePromise = walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  screen.unmount();
  resolvePending({ id: 'late-insert', node: 'drivers.model', source: 'test', items: [] });
  await writePromise;
  assert.equal(inserts.length, 0);
});

// ============================================================================
// Group C: Dual-Studio Direct 9-Column Codebook Wiring (`QuestionnaireStudio` & `QuickSurveyStudio`, Wave 38)
// ============================================================================

function mountDesignStudioForCodebook(initialDesign = makeRichCodebookQuestionnaire(), includeCodebookMock = true, clipboardWrites = []) {
  const drafts = new Map();
  const mocks = {
    '@/lib/questionnaire': questionnaireMod,
    './QuestionnaireStudio.module.css': cssProxy,
    './QuestionBlocks': { default: 'QuestionBlocks' },
    './QuestionnairePlatformExport': { default: 'QuestionnairePlatformExport' },
    '../research/ResearchMaterialLibrary': { default: 'ResearchMaterialLibrary' },
    '@/lib/research-materials': { appendMaterialQuestionGroup: (d) => d },
    '@/lib/questionnaire-mapping': mappingMod,
    './DiagnosisBriefProposal': { default: 'DiagnosisBriefProposal' },
    './QuestionnaireLibrary': { default: 'QuestionnaireLibrary' },
    '@/lib/questionnaire-library': libraryMod,
    '@/lib/questionnaire-revision': revisionMod,
    '@/lib/questionnaire-redteam': redteamMod,
    '../hosted/HostedSession': {
      useHostedSession: () => ({
        session: { user: { id: 'codebook-user' } },
        getDraft: (k) => drafts.get(k),
        cacheDraft: (k, v) => drafts.set(k, v),
        setUnsaved() {},
      }),
    },
    '@/components/motion/useWorkspaceMotion': {
      useContentReveal: () => null,
      useKeyedListMotion: () => null,
    },
  };
  if (includeCodebookMock) {
    mocks['@/lib/questionnaire-codebook'] = codebookMod;
  }
  return mountTsxComponent(
    'components/design/QuestionnaireStudio.tsx',
    mocks,
    { localOnly: true, initialDesign },
    {
      navigator: {
        clipboard: {
          writeText: async (txt) => {
            clipboardWrites.push(txt);
          },
        },
      },
    },
  );
}

function mountQuickStudioForCodebook(clipboardWrites = [], includeCodebookMock = true) {
  const mocks = {
    'next/dynamic': { default: () => 'AtypicaLiveTheater' },
    '@/lib/editor-model': { parseEditorContent: (v) => v },
    '@/lib/questionnaire-redteam': redteamMod,
    '@/lib/agent/studio-tools': { buildQuickQuestionnaire },
    '@/lib/silicon/run': { demoRun, NO_SCENARIO },
    '@/lib/questionnaire-platform-export': platformExportMod,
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
    './Studio.module.css': cssProxy,
  };
  if (includeCodebookMock) {
    mocks['@/lib/questionnaire-codebook'] = codebookMod;
  }
  return mountTsxComponent(
    'components/agent/studios/QuickSurveyStudio.tsx',
    mocks,
    {
      content: { title: '县域社区助餐服务调查', report: [], slides: [] },
      design: null,
      onUpdateReport() {},
    },
    {
      navigator: {
        clipboard: {
          writeText: async (txt) => {
            clipboardWrites.push(txt);
          },
        },
      },
    },
  );
}

test('39. AST scan confirms QuestionnaireStudio.tsx uses type-only + dynamic import for questionnaire-codebook and mounts codebook preview adjacent to red-team panel', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/design/QuestionnaireStudio.tsx'),
    'utf8',
  );
  const sf = ts.createSourceFile('QuestionnaireStudio.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicImportFound = false;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@/lib/questionnaire-codebook'
    ) {
      assert.equal(Boolean(node.importClause?.isTypeOnly), true);
    }
  });
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === '@/lib/questionnaire-codebook'
    ) {
      dynamicImportFound = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.equal(dynamicImportFound, true);
  const redTeamIdx = src.indexOf('aria-label="国奖问卷 12 维源头防偏实时诊断"');
  const codebookIdx = src.indexOf('data-testid="questionnaire-codebook-preview"');
  assert.ok(redTeamIdx > 0 && codebookIdx > redTeamIdx);
});

test('40. AST scan confirms QuickSurveyStudio.tsx uses type-only + dynamic import for questionnaire-codebook and mounts codebook preview adjacent to red-team panel', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/studios/QuickSurveyStudio.tsx'),
    'utf8',
  );
  const sf = ts.createSourceFile('QuickSurveyStudio.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicImportFound = false;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@/lib/questionnaire-codebook'
    ) {
      assert.equal(Boolean(node.importClause?.isTypeOnly), true);
    }
  });
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === '@/lib/questionnaire-codebook'
    ) {
      dynamicImportFound = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.equal(dynamicImportFound, true);
  const redTeamIdx = src.indexOf('aria-label="国奖问卷 12 维源头防偏实时诊断"');
  const codebookIdx = src.indexOf('data-testid="questionnaire-codebook-preview"');
  assert.ok(redTeamIdx > 0 && codebookIdx > redTeamIdx);
});

test('41. QuestionnaireStudio review view mounts 9-column codebook table with 6 - x reverse recoding, -99/-98 missing codes, and CFA df summary', async () => {
  const screen = mountDesignStudioForCodebook(makeRichCodebookQuestionnaire());
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const details = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.ok(details, 'QuestionnaireStudio must render data-testid="questionnaire-codebook-preview"');
  const txt = vmText(details);
  assert.match(txt, /9 题 · 1 个构念 · 1 道反向题/u);
  assert.match(txt, /6 - x/u);
  assert.match(txt, /-99.*-98/u);
  assert.match(txt, /恰好识别/u);

  const thTexts = walkVmNodes(details)
    .filter((n) => n.type === 'th' && n.props?.scope === 'col')
    .map((n) => vmText(n));
  assert.deepEqual(thTexts, [...CODEBOOK_HEADERS]);
  screen.unmount();
});

test('42. QuestionnaireStudio codebook copy buttons write Markdown Booktabs and blind-safe appendix blocks to clipboard', async () => {
  const writes = [];
  const screen = mountDesignStudioForCodebook(makeRichCodebookQuestionnaire(), true, writes);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const mdBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制三线表 Markdown',
  );
  assert.ok(mdBtn);
  await mdBtn.props.onClick();
  await screen.settle();
  assert.equal(writes.length, 1);
  assert.match(writes[0], /\| 题号 \| 变量名 \| 测量尺度 \|/u);
  assert.match(vmText(screen.tree), /已复制三线表 Markdown/u);

  const appBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制盲审安全附录块',
  );
  assert.ok(appBtn);
  await appBtn.props.onClick();
  await screen.settle();
  assert.equal(writes.length, 2);
  assert.match(writes[1], /第十七届全国大学生市场调查与分析大赛/u);
  screen.unmount();
});

test('43. QuestionnaireStudio codebook reacts immediately when user toggles reverse scoring on a Likert item', async () => {
  const d = makeRichCodebookQuestionnaire();
  // Initially only Q4 is reverse=true (1 reverse item)
  const screen = mountDesignStudioForCodebook(d);
  await screen.settle();

  // Select Q3 (index 3) and toggle reverse=true
  const q3NavBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.['data-motion-id'] === 'q-sat-1',
  );
  q3NavBtn.props.onClick();
  await screen.settle();

  const revCheckbox = walkVmNodes(screen.tree).find(
    (n) => n.type === 'input' && n.props?.['aria-label'] === '反向计分',
  );
  revCheckbox.props.onChange({ target: { checked: true } });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const details = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.match(vmText(details), /2 道反向题/u);
  screen.unmount();
});

test('44. QuestionnaireStudio degrades gracefully in legacy VM harnesses where questionnaire-codebook is unmocked', async () => {
  const screen = mountDesignStudioForCodebook(exampleQuestionnaire(), false);
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();
  const details = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.ok(details);
  screen.unmount();
});

test('45. QuickSurveyStudio mounts collapsible 9-column codebook table in survey mode with all 9 headers and CFA summary', async () => {
  const screen = mountQuickStudioForCodebook();
  await screen.settle();

  const details = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.ok(details, 'QuickSurveyStudio must render data-testid="questionnaire-codebook-preview"');
  const txt = vmText(details);
  assert.match(txt, /调查问卷变量编码簿与构念操作化对照表/u);
  assert.match(txt, /-99.*-98/u);

  const thTexts = walkVmNodes(details)
    .filter((n) => n.type === 'th' && n.props?.scope === 'col')
    .map((n) => vmText(n));
  assert.deepEqual(thTexts, [...CODEBOOK_HEADERS]);
  screen.unmount();
});

test('46. QuickSurveyStudio codebook copy buttons write Markdown Booktabs and blind-safe appendix blocks to clipboard', async () => {
  const writes = [];
  const screen = mountQuickStudioForCodebook(writes);
  await screen.settle();

  const mdBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制三线表 Markdown',
  );
  assert.ok(mdBtn);
  await mdBtn.props.onClick();
  await screen.settle();
  assert.equal(writes.length, 1);
  assert.match(writes[0], /\| 题号 \| 变量名 \| 测量尺度 \|/u);
  assert.match(vmText(screen.tree), /已复制三线表 Markdown/u);

  const appBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制盲审安全附录块',
  );
  assert.ok(appBtn);
  await appBtn.props.onClick();
  await screen.settle();
  assert.equal(writes.length, 2);
  assert.match(writes[1], /第十七届全国大学生市场调查与分析大赛/u);
  screen.unmount();
});

test('47. QuickSurveyStudio codebook updates question count immediately when dimensionsText changes', async () => {
  const screen = mountQuickStudioForCodebook();
  await screen.settle();

  const getSummary = () =>
    vmText(
      walkVmNodes(screen.tree).find(
        (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
      ),
    );
  const before = getSummary();

  const dimTextarea = walkVmNodes(screen.tree).find(
    (n) => n.type === 'textarea' && n.props?.['aria-label'] === '核心五级量表维度',
  );
  dimTextarea.props.onChange({ target: { value: '维度一, 维度二, 维度三' } });
  await screen.settle();

  const after = getSummary();
  assert.notEqual(after, before);
  assert.match(after, /维度一/u);
  screen.unmount();
});

test('48. QuickSurveyStudio blind-safe appendix copy scrubs university leak from title automatically', async () => {
  const writes = [];
  const screen = mountQuickStudioForCodebook(writes);
  await screen.settle();

  const titleInput = walkVmNodes(screen.tree).find(
    (n) => n.type === 'input' && n.props?.['aria-label'] === '问卷标题',
  );
  titleInput.props.onChange({ target: { value: '北京大学光华管理学院课题组消费调查' } });
  await screen.settle();

  const appBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制盲审安全附录块',
  );
  await appBtn.props.onClick();
  await screen.settle();

  assert.equal(writes.length, 1);
  assert.doesNotMatch(writes[0], /北京大学/u);
  assert.match(writes[0], /匿名参赛调研团队/u);
  screen.unmount();
});

test('49. QuickSurveyStudio degrades gracefully in legacy VM harnesses where questionnaire-codebook is unmocked', async () => {
  const screen = mountQuickStudioForCodebook([], false);
  await screen.settle();
  const details = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.ok(details);
  screen.unmount();
});

test('50. CSS module classes referenced in QuestionnaireStudio.tsx and QuickSurveyStudio.tsx all exist in their stylesheets', () => {
  const pairs = [
    ['components/design/QuestionnaireStudio.tsx', 'components/design/QuestionnaireStudio.module.css'],
    ['components/agent/studios/QuickSurveyStudio.tsx', 'components/agent/studios/Studio.module.css'],
  ];
  for (const [tsxRel, cssRel] of pairs) {
    const tsxSrc = fs.readFileSync(path.join(FRONTEND_ROOT, tsxRel), 'utf8');
    const cssSrc = fs.readFileSync(path.join(FRONTEND_ROOT, cssRel), 'utf8');
    const definedClasses = new Set(
      [...cssSrc.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map((m) => m[1]),
    );
    const usedClasses = [...tsxSrc.matchAll(/\bstyles\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map(
      (m) => m[1],
    );
    assert.ok(usedClasses.length > 0);
    for (const cls of usedClasses) {
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls} in ${cssRel}`);
    }
  }
});

test('51. WCAG control audit on QuestionnaireStudio.tsx and QuickSurveyStudio.tsx: 100% typed buttons & labeled controls', () => {
  for (const relPath of [
    'components/design/QuestionnaireStudio.tsx',
    'components/agent/studios/QuickSurveyStudio.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const violations = [];

    function hasEnclosingLabel(node) {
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
            const name = prop.name.getText(sf);
            const val =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(name, val);
          }
        }
        if (tag === 'button' && !['button', 'submit', 'reset'].includes(attrs.get('type') ?? '')) {
          violations.push(`${relPath}: <button> missing explicit type`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          attrs.get('type') !== 'hidden' &&
          !attrs.has('hidden') &&
          !attrs.get('aria-label') &&
          !attrs.get('aria-labelledby') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${relPath}: <${tag}> missing label or aria-label`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('52. AST de-tech & typography scan across QuestionnaireStudio.tsx and QuickSurveyStudio.tsx', () => {
  for (const relPath of [
    'components/design/QuestionnaireStudio.tsx',
    'components/agent/studios/QuickSurveyStudio.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hits = [];

    function visit(node) {
      if (ts.isRegularExpressionLiteral(node)) return;
      if (
        node.parent &&
        ts.isImportDeclaration(node.parent) &&
        node.parent.moduleSpecifier === node
      ) {
        return;
      }
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) hits.push(`${relPath} [bracket]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) hits.push(`${relPath} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) hits.push(`${relPath} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) hits.push(`${relPath} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) hits.push(`${relPath} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) hits.push(`${relPath} [jargon]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(hits, []);
  }
});

test('53. 3-surface codebook contract parity across QuestionnaireReview.tsx, QuestionnaireStudio.tsx, and QuickSurveyStudio.tsx', () => {
  for (const relPath of [
    'components/design/QuestionnaireReview.tsx',
    'components/design/QuestionnaireStudio.tsx',
    'components/agent/studios/QuickSurveyStudio.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    assert.ok(src.includes('data-testid="questionnaire-codebook-preview"'), `${relPath} missing testid`);
    assert.ok(src.includes('调查问卷变量编码簿与构念操作化对照表'), `${relPath} missing title`);
    assert.ok(src.includes('复制三线表 Markdown'), `${relPath} missing Markdown copy label`);
    assert.ok(src.includes('复制盲审安全附录块'), `${relPath} missing blind-safe appendix copy label`);
  }
});

test('54. CI-FE-38 self-check confirms >= 50 tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 50, `Expected >= 50 tests in CI-FE-38, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});
