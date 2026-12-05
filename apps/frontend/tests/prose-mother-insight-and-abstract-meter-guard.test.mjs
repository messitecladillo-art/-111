import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { SECTION_RHETORICAL_BLUEPRINTS } from '../data/zhengda-empirical-anatomy.ts';
import * as advisorsLib from '../lib/agent/advisors.ts';
import {
  TOP10_DEAI_SKILLS,
  buildDeAiPromptRules,
  detectAiFlavor,
  humanizeTextWithSkills,
} from '../lib/agent/interview-corpus-deai.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import * as editorModel from '../lib/editor-model.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import * as juryRubricMod from '../lib/national-jury-rubric-scorer.ts';
import * as auditorMod from '../lib/prose-mother-insight-auditor.ts';
import {
  ABSTRACT_BOLD_ANCHOR_RANGE,
  ABSTRACT_GOLD_ZONE_RANGE,
  ABSTRACT_KEYWORD_COUNT_RANGE,
  ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE,
  PROSE_MOTHER_INSIGHT_ENGINE,
  auditAbstractGoldZone,
  auditChapterSuspenseBridges,
  auditMotherInsightThreading,
  auditProseAndMotherInsight,
  countSpecAReadableChars,
} from '../lib/prose-mother-insight-auditor.ts';
import { benchmarkReport } from '../lib/report-benchmark.ts';
import * as reportBlueprint from '../lib/report-blueprint.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDITOR_LIB_PATH = path.join(FRONTEND_ROOT, 'lib', 'prose-mother-insight-auditor.ts');
const STEERING_STUDIO_PATH = path.join(
  FRONTEND_ROOT,
  'components',
  'agent',
  'studios',
  'SteeringAnnotationStudio.tsx',
);
const ADVISORS_COMPONENT_PATH = path.join(
  FRONTEND_ROOT,
  'components',
  'agent',
  'Advisors.tsx',
);
const SELF_TEST_PATH = fileURLToPath(import.meta.url);

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const FORBIDDEN_INTERNAL_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bBYOK\b|\bBento\b|\bAtypica\b|\bDAG\b|\bQ\/A\b|大模型|提示词|节点拓扑|算子|沙盒|本地开发密钥|离线演示引擎)/u;

const FOUR_BENCHMARK_TOPICS = [
  {
    domain: '养老助餐',
    topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  },
  {
    domain: 'AI 数字学习',
    topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
  },
  {
    domain: '文旅消费',
    topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
  },
  {
    domain: '新零售',
    topic: '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  },
];

let cachedPacksPromise = null;
function loadBenchmarkPacks() {
  if (!cachedPacksPromise) {
    cachedPacksPromise = Promise.all(
      FOUR_BENCHMARK_TOPICS.map(async (entry) => ({
        ...entry,
        pack: await buildRichDemoPack(entry.topic),
      })),
    );
  }
  return cachedPacksPromise;
}

function makeGoldAbstractWithLength(targetReadableChars, anchorCount = 11, kwLine = '关键词：社区老年助餐；营养配餐；补贴公示；分群治理；平行试点') {
  const anchors = Array.from({ length: anchorCount }, (_, i) => `**核心锚点${i + 1}**`).join('、');
  const core = `围绕基层社区助餐服务的现实张力与需求痛点，本研究采用多阶段分层随机抽样发放问卷并回收有效样本 n=512（Cronbach α=0.88，KMO=0.86），涵盖${anchors}。多元回归与结构方程检验显示餐品适老性与规则透明度呈显著正向关联（β=0.34，OR=2.18，95% CI），无监督聚类识别出三类差异化受众。据此衔接民政部门协同治理机制构建分层优化矩阵与30天平行对照止损方案，明确横截面统计推论边界。`;
  const baseReadable = countSpecAReadableChars(core);
  const padNeeded = Math.max(0, targetReadableChars - baseReadable);
  const fillerUnit = '实证数据进一步核验了不同年龄与消费频次受访群体在履约感知上的稳健分布特征。';
  let pad = '';
  while (pad.length < padNeeded + 40) pad += fillerUnit;
  const exactPad = pad.slice(0, padNeeded);
  return `${core}${exactPad}\n${kwLine}`;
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

function mountSteeringStudio(initialProps) {
  let props = initialProps;
  const cells = [];
  let index = 0;
  let effects = [];
  let dirty = true;
  let tree = null;

  const hooks = {
    Fragment: 'Fragment',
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

  const jsx = (type, p, key) => ({ type, props: p, key });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './Studio.module.css': stylesProxy,
    '@/lib/editor-model': editorModel,
    '@/lib/prose-mother-insight-auditor': auditorMod,
    '@/lib/report-blueprint': reportBlueprint,
    '@/data/zhengda-empirical-anatomy': { SECTION_RHETORICAL_BLUEPRINTS },
    '@/lib/agent/interview-corpus-deai': {
      buildDeAiPromptRules,
      detectAiFlavor,
      humanizeTextWithSkills,
      TOP10_DEAI_SKILLS,
    },
  };

  const compiled = ts.transpileModule(
    fs.readFileSync(STEERING_STUDIO_PATH, 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;

  const box = {
    exports: {},
    require: (name) => {
      assert.ok(name in mocks, `Unmocked module in SteeringAnnotationStudio VM: ${name}`);
      return mocks[name];
    },
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
    document: { documentElement: { dataset: {} } },
    window: { addEventListener() {}, removeEventListener() {} },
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
      throw new Error('SteeringAnnotationStudio effects did not settle');
    },
    unmount() {
      cells.forEach((c) => c?.cleanup?.());
    },
  };
}

// ============================================================================
// 1. Canonical Constants & Four Flagship Benchmark Packs (100/100 Pass)
// ============================================================================

test('CI-FE-35.01 canonical constants lock 900-1020 gold zone, 1051-1450 dead zone, 10-14 bold anchors, and 3-5 keywords', () => {
  assert.equal(PROSE_MOTHER_INSIGHT_ENGINE, 'prose-mother-insight-auditor/1');
  assert.deepEqual([...ABSTRACT_GOLD_ZONE_RANGE], [900, 1020]);
  assert.deepEqual([...ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE], [1051, 1450]);
  assert.deepEqual([...ABSTRACT_BOLD_ANCHOR_RANGE], [10, 14]);
  assert.deepEqual([...ABSTRACT_KEYWORD_COUNT_RANGE], [3, 5]);
  assert.equal(Object.isFrozen(ABSTRACT_GOLD_ZONE_RANGE), true);
  assert.equal(Object.isFrozen(ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE), true);
});

for (let i = 0; i < FOUR_BENCHMARK_TOPICS.length; i += 1) {
  const { domain } = FOUR_BENCHMARK_TOPICS[i];
  const codeNum = String(i + 2).padStart(2, '0');
  test(`CI-FE-35.${codeNum} flagship rich-study pack [${domain}] achieves 100/100 gold abstract, mother-insight threading, and zero robotic bridges`, async () => {
    const packs = await loadBenchmarkPacks();
    const { pack } = packs[i];
    const res = auditProseAndMotherInsight(pack.report);

    assert.equal(res.overallScore, 100, `${domain}: expected 100/100, got ${res.overallScore} (${JSON.stringify(res.jumpItems)})`);
    assert.equal(res.status, 'pass');
    assert.deepEqual(res.jumpItems, []);

    assert.equal(res.abstractMeter.inGoldZone, true);
    assert.equal(res.abstractMeter.inOverflowDeadZone, false);
    assert.ok(res.abstractMeter.readableChars >= 900 && res.abstractMeter.readableChars <= 1020);
    assert.ok(res.abstractMeter.boldAnchorCount >= 10 && res.abstractMeter.boldAnchorCount <= 14);
    assert.equal(res.abstractMeter.passedStepCount, 5);
    assert.ok(res.abstractMeter.keywords.length >= 3 && res.abstractMeter.keywords.length <= 5);
    assert.equal(res.abstractMeter.keywordDelimiterClean, true);

    assert.equal(res.motherInsight.status, 'pass');
    assert.equal(res.motherInsight.segmentActionConnected, true);
    assert.equal(res.motherInsight.orphanNlpSectionIds.length, 0);
    assert.equal(res.motherInsight.fourElementActionComplete, true);

    assert.equal(res.chapterBridges.status, 'pass');
    assert.equal(res.chapterBridges.roboticBridgeCount, 0);
    assert.ok(res.chapterBridges.suspenseBridgeCount >= 2);
  });
}

test('CI-FE-35.06 auditProseAndMotherInsight never mutates caller EditorContent across full suite execution', async () => {
  const packs = await loadBenchmarkPacks();
  const sample = structuredClone(packs[0].pack.report);
  const before = JSON.stringify(sample);
  const res = auditProseAndMotherInsight(sample);
  assert.equal(res.status, 'pass');
  assert.equal(JSON.stringify(sample), before);
});

// ============================================================================
// 2. auditAbstractGoldZone: Precision Zone, Anchor, 5-Step & Keyword Boundaries
// ============================================================================

test('CI-FE-35.07 auditAbstractGoldZone flags missing abstract as blocker with status fail', () => {
  const c = createEditorContent();
  c.report = c.report.filter((s) => s.title !== '摘要');
  const res = auditAbstractGoldZone(c);
  assert.equal(res.zone, 'missing');
  assert.equal(res.status, 'fail');
  assert.ok(res.issues.some((i) => i.code === 'abstract_missing' && i.level === 'blocker'));
});

test('CI-FE-35.08 auditAbstractGoldZone strips starter template hints on createEditorContent() and marks short real drafts under_length', () => {
  const starter = createEditorContent();
  const starterRes = auditAbstractGoldZone(starter);
  assert.equal(starterRes.readableChars, 0);
  assert.equal(starterRes.zone, 'missing');

  starter.report[0].body += '\n\n本研究面向社区老年助餐受访者发放问卷，初步汇总了就餐满意度分布。';
  const shortRes = auditAbstractGoldZone(starter);
  assert.equal(shortRes.zone, 'under_length');
  assert.ok(shortRes.readableChars > 10 && shortRes.readableChars < 900);
  assert.ok(shortRes.issues.some((i) => i.code === 'abstract_under_length'));
});

test('CI-FE-35.09 auditAbstractGoldZone passes exact 900-char lower bound and 1,020-char upper bound of Spec A gold zone', () => {
  for (const len of [900, 960, 1020]) {
    const text = makeGoldAbstractWithLength(len, 11);
    const res = auditAbstractGoldZone(text);
    assert.equal(res.readableChars, len);
    assert.equal(res.zone, 'gold_single_page');
    assert.equal(res.inGoldZone, true);
    assert.equal(res.inOverflowDeadZone, false);
    assert.equal(res.status, 'pass');
    assert.equal(res.score, 100);
  }
});

test('CI-FE-35.10 auditAbstractGoldZone flags 1,051-1,450 char cross-page dangling dead zone as blocker', () => {
  for (const deadLen of [1055, 1220, 1445]) {
    const text = makeGoldAbstractWithLength(deadLen, 11);
    const res = auditAbstractGoldZone(text);
    assert.equal(res.zone, 'overflow_dead_zone', `Expected overflow_dead_zone at ${deadLen} chars`);
    assert.equal(res.inOverflowDeadZone, true);
    assert.equal(res.status, 'fail');
    assert.ok(res.issues.some((i) => i.code === 'abstract_overflow_dead_zone' && i.level === 'blocker'));
  }
});

test('CI-FE-35.11 auditAbstractGoldZone distinguishes Spec B two-page executive abstract (1,500-1,850 chars) from dead zone and flags >1,850 over_length', () => {
  const specB = auditAbstractGoldZone(makeGoldAbstractWithLength(1580, 12));
  assert.equal(specB.zone, 'two_page_executive');
  assert.equal(specB.inOverflowDeadZone, false);
  assert.equal(specB.status, 'pass');

  const tooLong = auditAbstractGoldZone(makeGoldAbstractWithLength(1910, 12));
  assert.equal(tooLong.zone, 'over_length');
  assert.ok(tooLong.issues.some((i) => i.code === 'abstract_over_length'));
});

test('CI-FE-35.12 auditAbstractGoldZone enforces 10-14 inline bold scan anchors while ignoring statistical significance stars', () => {
  const tooFew = auditAbstractGoldZone(makeGoldAbstractWithLength(950, 4));
  assert.equal(tooFew.boldAnchorCount, 4);
  assert.equal(tooFew.anchorInTargetRange, false);
  assert.ok(tooFew.issues.some((i) => i.code === 'abstract_anchor_count_out_of_range'));

  const tooMany = auditAbstractGoldZone(makeGoldAbstractWithLength(950, 16));
  assert.equal(tooMany.boldAnchorCount, 16);
  assert.equal(tooMany.anchorInTargetRange, false);

  // Statistical significance stars (0.642***, 0.418**, **p < 0.01) must not count as scan anchors or unpaired **
  const withStatStars = makeGoldAbstractWithLength(950, 11).replace(
    'β=0.34',
    'β=0.342***，调节项 0.218**（**p < 0.01）',
  );
  const statRes = auditAbstractGoldZone(withStatStars);
  assert.equal(statRes.boldAnchorCount, 11);
  assert.equal(statRes.unpairedAsterisk, false);
  assert.equal(statRes.anchorInTargetRange, true);
});

test('CI-FE-35.13 auditAbstractGoldZone catches unpaired raw ** markers as blocker', () => {
  const broken = makeGoldAbstractWithLength(950, 11).replace('分层优化矩阵', '**未闭合加粗锚点分层优化矩阵');
  const res = auditAbstractGoldZone(broken);
  assert.equal(res.unpairedAsterisk, true);
  assert.equal(res.status, 'fail');
  assert.ok(res.issues.some((i) => i.code === 'abstract_unpaired_asterisk' && i.level === 'blocker'));
});

test('CI-FE-35.14 auditAbstractGoldZone flags missing 5-step elements and slogan endings', () => {
  // Missing empirical model parameters and ending with a slogan
  const anchors = Array.from({ length: 10 }, (_, i) => `**研究背景概念${i + 1}**`).join('、');
  const base = `围绕社会民生服务痛点与现实需求，涵盖${anchors}。${'各界群众对此高度关注并期待不断完善服务体系。'.repeat(38)}借时代春风绘就壮美蓝图！\n关键词：民生服务；社区治理；制度建设；满意体验`;
  const res = auditAbstractGoldZone(base);
  assert.equal(res.hasSloganEnding, true);
  assert.ok(res.passedStepCount < 5);
  assert.ok(res.issues.some((i) => i.code === 'abstract_slogan_ending'));
  assert.ok(res.issues.some((i) => i.code === 'abstract_missing_five_steps'));
});

test('CI-FE-35.15 auditAbstractGoldZone validates 3-5 full-width semicolon keywords and rejects commas, dunhao, duplicates, or missing line', () => {
  const commaKw = auditAbstractGoldZone(
    makeGoldAbstractWithLength(950, 11, '关键词：社区助餐，营养配餐，补贴公示，平行试点'),
  );
  assert.equal(commaKw.keywordDelimiterClean, false);
  assert.ok(commaKw.issues.some((i) => i.code === 'abstract_keyword_format_or_count'));

  const twoKw = auditAbstractGoldZone(makeGoldAbstractWithLength(950, 11, '关键词：社区助餐；营养配餐'));
  assert.equal(twoKw.keywordInTargetRange, false);

  const sixKw = auditAbstractGoldZone(
    makeGoldAbstractWithLength(950, 11, '关键词：词一；词二；词三；词四；词五；词六'),
  );
  assert.equal(sixKw.keywordInTargetRange, false);

  const dupKw = auditAbstractGoldZone(
    makeGoldAbstractWithLength(950, 11, '关键词：社区助餐；营养配餐；社区助餐；平行试点'),
  );
  assert.equal(dupKw.keywordInTargetRange, false);
});

test('CI-FE-35.16 auditAbstractGoldZone accepts ReportSection directly and preserves sectionId', () => {
  const sec = {
    id: 'sec-custom-abs',
    title: '执行摘要',
    body: makeGoldAbstractWithLength(940, 12),
    source: '',
  };
  const res = auditAbstractGoldZone(sec);
  assert.equal(res.sectionId, 'sec-custom-abs');
  assert.equal(res.status, 'pass');
});

// ============================================================================
// 3. auditMotherInsightThreading: Orphan NLP, Segment-Action Closure & Anchors
// ============================================================================

test('CI-FE-35.17 auditMotherInsightThreading catches standalone scraped NLP / wordcloud chapter that never maps to questionnaire constructs', async () => {
  const packs = await loadBenchmarkPacks();
  const content = structuredClone(packs[0].pack.report);
  // Remove construct-welding mention from design.content and insert an orphan web-scraping chapter
  for (const s of content.report) {
    s.body = s.body.replace(/前哨|舆情|词云/gu, '访谈');
  }
  content.report.splice(3, 0, {
    id: 's-orphan-nlp',
    title: '二、网络爬虫舆情情感与高频词云挖掘',
    body: '本团队使用 Python 爬虫爬取了小红书评论与微博评论共 18,600 条，绘制了高频词云分析与情感极性分析图，发现网友讨论热度持续上升。',
    source: '',
  });

  const res = auditMotherInsightThreading(content);
  assert.ok(res.orphanNlpSectionIds.includes('s-orphan-nlp'));
  const hit = res.findings.find((f) => f.code === 'orphan_nlp_or_wordcloud_section');
  assert.ok(hit);
  assert.equal(hit.parityBenchmarkId, 'orphanNlpOrWordcloud');
  assert.equal(hit.level, 'blocker');
  assert.equal(hit.sectionId, 's-orphan-nlp');
});

test('CI-FE-35.18 auditMotherInsightThreading exempts NLP pre-research chapter when explicitly welded to questionnaire constructs and item spans', async () => {
  const packs = await loadBenchmarkPacks();
  const content = structuredClone(packs[0].pack.report);
  content.report.splice(3, 0, {
    id: 's-welded-nlp',
    title: '二、网络舆情挖掘与问卷构念映射',
    body: '通过网络舆情评论挖掘提取出价格透明度、配送准时性与适老菜品三类高频痛点，据此设计正式问卷三大潜变量维度并一对一映射至题项 Q5–Q13。',
    source: '',
  });

  const res = auditMotherInsightThreading(content);
  assert.equal(res.orphanNlpSectionIds.includes('s-welded-nlp'), false);
  assert.equal(res.findings.filter((f) => f.code === 'orphan_nlp_or_wordcloud_section').length, 0);
});

test('CI-FE-35.19 auditMotherInsightThreading catches segment-to-action disconnect when cluster groups are ignored in countermeasures', async () => {
  const packs = await loadBenchmarkPacks();
  const content = structuredClone(packs[0].pack.report);
  // Strip all named cluster group mentions from plan.* and conclusion.* sections
  for (const sec of content.report) {
    if (sec.id.startsWith('s-plan') || sec.id.startsWith('s-conclusion')) {
      sec.body =
        '对策制定依据统计结果（见图5-1），由民政部门与社区服务中心协同推进厨房标准化改造规程，确保30天内投诉率下降15%并守住4.0%退订止损红线。';
      sec.blocks = [];
    }
  }

  const res = auditMotherInsightThreading(content);
  assert.equal(res.segmentActionConnected, false);
  assert.ok(res.discoveredSegments.length >= 2);
  const hit = res.findings.find((f) => f.code === 'recommendation_segment_disconnect');
  assert.ok(hit);
  assert.equal(hit.parityBenchmarkId, 'segmentActionDisconnect');
  assert.equal(hit.level, 'blocker');
});

test('CI-FE-35.20 auditMotherInsightThreading passes segment-to-action check when prose-defined“价格敏感观望群”is targeted in countermeasures', () => {
  const c = createEditorContent();
  c.report = [
    {
      id: 's-abstract',
      title: '摘要',
      body: makeGoldAbstractWithLength(940, 11),
      source: '',
    },
    {
      id: 's-intro',
      title: '一、研究背景与问题',
      body: '围绕“社区老年助餐”与“适老营养配餐”的供需落差开展调查。',
      source: '',
    },
    {
      id: 's-cluster',
      title: '六、聚类分析与受众分群画像',
      body: '基于六维标准化得分开展 K-means 聚类，识别出“价格敏感观望群”“高频刚需依赖群”与“品质体验优先群”三类典型受众，并围绕社区老年助餐与营养配餐开展外生核验。',
      source: '',
    },
    {
      id: 's-action',
      title: '八、靶向对策与实施方案',
      body: '紧扣图6-1显著断点，针对“价格敏感观望群”推出社区老年助餐阶梯补贴公示规程与营养配餐小份拼盘，由街道民政科与助餐运营专班执行，以30天复购率提升10%及退订率低于4%为量化止损指标。',
      source: '',
    },
  ];

  const res = auditMotherInsightThreading(c);
  assert.equal(res.segmentActionConnected, true);
  assert.ok(res.matchedActionSegments.includes('价格敏感观望群'));
  assert.equal(res.status, 'pass');
});

test('CI-FE-35.21 auditMotherInsightThreading flags mother_insight_empirical_drop and mother_insight_action_drop when chapters drift off topic', () => {
  const c = createEditorContent();
  c.report = [
    {
      id: 's-abstract',
      title: '摘要',
      body: makeGoldAbstractWithLength(
        940,
        11,
        '关键词：新能源汽车充电桩；里程焦虑；私桩共享；峰谷电价；老旧小区改造',
      ),
      source: '',
    },
    {
      id: 's-emp',
      title: '四、样本描述与回归模型分析',
      body: '校园食堂窗口排队时长与菜品花色品种的相关检验表明，午餐高峰拥挤程度与堂食意愿存在负向统计关联（r = -0.32, p < 0.0001）。',
      source: '',
    },
    {
      id: 's-act',
      title: '八、优化对策与治理建议',
      body: '依据表4-2显著断点，由后勤餐饮部推行错峰取餐预约通道规程，力争30天内候餐时长缩短25%。',
      source: '',
    },
  ];

  const res = auditMotherInsightThreading(c);
  assert.ok(res.findings.some((f) => f.code === 'mother_insight_empirical_drop'));
  assert.ok(res.findings.some((f) => f.code === 'mother_insight_action_drop'));
});

test('CI-FE-35.22 auditMotherInsightThreading flags vague countermeasure chapters missing the 4-element closure', () => {
  const c = createEditorContent();
  c.report = [
    {
      id: 's-abstract',
      title: '摘要',
      body: makeGoldAbstractWithLength(940, 11),
      source: '',
    },
    {
      id: 's-emp',
      title: '四、回归实证分析',
      body: '社区老年助餐与营养配餐、补贴公示及分群治理均在模型中呈现显著正向关联。',
      source: '',
    },
    {
      id: 's-act',
      title: '八、对策建议',
      body: '围绕社区老年助餐与营养配餐、补贴公示及分群治理，第一要不断提升服务质量并营造良好氛围，第二要持续加强宣传引导以提高居民知晓度与获得感，第三要多方携手共同推进可持续发展。',
      source: '',
    },
  ];

  const res = auditMotherInsightThreading(c);
  assert.equal(res.fourElementActionComplete, false);
  assert.ok(res.findings.some((f) => f.code === 'four_element_action_incomplete'));
});

// ============================================================================
// 4. auditChapterSuspenseBridges: Robotic Signposts vs Statistical Suspense
// ============================================================================

test('CI-FE-35.23 auditChapterSuspenseBridges flags >= 2 cross-chapter mechanical announcer bridges as fail (roboticChapterBridge parity)', () => {
  const c = createEditorContent();
  c.report = [
    { id: 's-abs', title: '摘要', body: makeGoldAbstractWithLength(940, 11), source: '' },
    {
      id: 's-desc',
      title: '四、样本描述性统计分析',
      body: '本章主要分析受访样本的人口统计学分布与总体满意度均值特征。以上分析了样本的基本现状，下一章将进一步探讨各变量之间的回归关系。',
      source: '',
    },
    {
      id: 's-reg',
      title: '五、多元回归模型分析',
      body: '上一章我们主要分析了样本基本现状，本章将重点介绍多元线性回归模型的估计结果。',
      source: '',
    },
  ];

  const res = auditChapterSuspenseBridges(c);
  assert.equal(res.parityBenchmarkId, 'roboticChapterBridge');
  assert.ok(res.roboticBridgeCount >= 2);
  assert.equal(res.status, 'fail');
  assert.ok(res.roboticBridges.some((b) => b.sectionId === 's-desc' && b.position === 'opening'));
  assert.ok(res.roboticBridges.some((b) => b.sectionId === 's-desc' && b.position === 'closing'));
  assert.ok(res.roboticBridges.some((b) => b.sectionId === 's-reg' && b.position === 'opening'));
});

test('CI-FE-35.24 auditChapterSuspenseBridges marks single mechanical bridge as warn and generates role-tailored suspense rewrite examples', () => {
  const c = createEditorContent();
  c.report = [
    { id: 's-abs', title: '摘要', body: makeGoldAbstractWithLength(940, 11), source: '' },
    {
      id: 's-clu',
      title: '六、K-means 聚类与人群画像',
      body: '全样本平均斜率之外仍潜藏受众分群异质性。本节完成了三类群体的外部效度检验。下一章将针对上述问题提出相应的对策建议。',
      source: '',
    },
  ];

  const res = auditChapterSuspenseBridges(c);
  assert.equal(res.roboticBridgeCount, 1);
  assert.equal(res.suspenseBridgeCount, 1);
  assert.equal(res.status, 'warn');
  assert.match(res.roboticBridges[0].suspenseRewriteExample, /具名责任主体|量化止损红线/u);
});

test('CI-FE-35.25 all tailored suspenseRewriteExamples across 5 chapter roles stay 100% pure Chinese without brackets or causal overreach', () => {
  const c = createEditorContent();
  c.report = [
    { id: 's-1', title: '二、调研方案设计', body: '本章主要介绍调查方案与抽样框设计。', source: '' },
    { id: 's-2', title: '四、样本描述统计', body: '本章主要分析样本分布现状。', source: '' },
    { id: 's-3', title: '五、差异交叉检验', body: '本章主要探讨组间差异显著性。', source: '' },
    { id: 's-4', title: '六、多元回归机理', body: '本章主要研究核心自变量回归系数。', source: '' },
    { id: 's-5', title: '七、聚类分群诊断', body: '本章主要围绕受众聚类画像展开。', source: '' },
  ];
  const res = auditChapterSuspenseBridges(c);
  assert.equal(res.roboticBridges.length, 5);
  const examples = new Set(res.roboticBridges.map((b) => b.suspenseRewriteExample));
  assert.equal(examples.size, 5, 'Each chapter role should receive a distinct tailored suspense rewrite exemplar');
  for (const ex of examples) {
    assert.doesNotMatch(ex, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(ex, FORBIDDEN_INTERNAL_JARGON_RE);
    assert.doesNotMatch(ex, /(?:导致|直接驱动|证明因果|彻底消除内生性)/u);
  }
});

// ============================================================================
// 5. Module Purity, SteeringAnnotationStudio AST & Live React VM Integration
// ============================================================================

test('CI-FE-35.26 lib/prose-mother-insight-auditor.ts is 100% pure, deterministic, side-effect-free, and free of bracket/hex/jargon tokens', () => {
  const source = fs.readFileSync(AUDITOR_LIB_PATH, 'utf8');
  assert.doesNotMatch(
    source,
    /\b(?:Date|crypto|fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\s*[.(]/u,
  );
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, ZERO_P_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);
});

test('CI-FE-35.27 SteeringAnnotationStudio.tsx wires 单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检 and passes strict AST hygiene', () => {
  const source = fs.readFileSync(STEERING_STUDIO_PATH, 'utf8');
  assert.match(source, /auditProseAndMotherInsight/u);
  assert.match(source, /单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检/u);
  assert.doesNotMatch(source, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(source, HEX_COLOR_RE);
  assert.doesNotMatch(source, FORBIDDEN_INTERNAL_JARGON_RE);

  const sf = ts.createSourceFile(STEERING_STUDIO_PATH, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
    assert.doesNotMatch(text, /^[A-Z][A-Z0-9\s→-]{4,}$/u);
  }
});

test('CI-FE-35.28 SteeringAnnotationStudio mounts cleanly on flagship rich-study pack showing 100/100 and 单页黄金带', async () => {
  const packs = await loadBenchmarkPacks();
  const content = packs[0].pack.report;

  const screen = mountSteeringStudio({
    content,
    pickedSectionId: null,
    steeringNotes: [],
    onAddSteering() {},
    onRemoveSteering() {},
    annotations: [],
    onAddAnnotation() {},
    onToggleAnnotationStatus() {},
    onRemoveAnnotation() {},
    onRewriteWithIdea() {},
    onJumpToSection() {},
  });
  await screen.settle();

  const panel = nodes(screen.tree).find(
    (n) =>
      n.type === 'details' &&
      n.props?.['aria-label'] === '单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检',
  );
  assert.ok(panel, 'Collapsible mother-insight & abstract meter panel must render');
  assert.equal(panel.props.open, false, 'Passing 100/100 report keeps diagnostic details collapsed by default');
  const txt = textOf(panel);
  assert.match(txt, /100\/100/u);
  assert.match(txt, /单页黄金带/u);
  assert.match(txt, /报幕过渡 0 处/u);
  screen.unmount();
});

test('CI-FE-35.29 SteeringAnnotationStudio auto-opens diagnostic panel on dead-zone abstract and supports one-click onJumpToSection', async () => {
  const c = createEditorContent();
  c.report[0] = {
    id: 'sec-abs',
    title: '摘要',
    body: makeGoldAbstractWithLength(1180, 6),
    source: '',
  };
  c.report.push({
    id: 'sec-orphan-nlp',
    title: '网络爬虫词云分析',
    body: '利用 Python 爬虫爬取了微博评论 9,000 条并绘制高频词云分析与情感极性分析。',
    source: '',
  });
  c.report.push({
    id: 'sec-robotic',
    title: '五、回归模型分析',
    body: '本章主要分析多元回归模型的参数结果。下一章将进一步探讨对策建议。',
    source: '',
  });

  const jumpedIds = [];
  const addedNotes = [];
  const screen = mountSteeringStudio({
    content: c,
    pickedSectionId: null,
    steeringNotes: [],
    onAddSteering: (note) => addedNotes.push(note),
    onRemoveSteering() {},
    annotations: [],
    onAddAnnotation() {},
    onToggleAnnotationStatus() {},
    onRemoveAnnotation() {},
    onRewriteWithIdea() {},
    onJumpToSection: (id) => jumpedIds.push(id),
  });
  await screen.settle();

  const panel = nodes(screen.tree).find(
    (n) =>
      n.type === 'details' &&
      n.props?.['aria-label'] === '单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检',
  );
  assert.ok(panel);
  assert.equal(panel.props.open, true, 'Failing diagnostic must auto-open panel');
  const panelText = textOf(panel);
  assert.match(panelText, /跨页悬空死区预警/u);
  assert.match(panelText, /凑页孤岛/u);
  assert.match(panelText, /机械报幕/u);

  const jumpOrphanBtn = nodes(panel).find(
    (n) => n.type === 'button' && n.props?.['aria-label'] === '定位至问题章节“网络爬虫词云分析”',
  );
  assert.ok(jumpOrphanBtn, 'Expected one-click jump button for orphan NLP chapter');
  jumpOrphanBtn.props.onClick();
  await screen.settle();

  assert.deepEqual(jumpedIds, ['sec-orphan-nlp']);
  const sectionSelect = nodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '选择要检测与批注的报告章节',
  );
  assert.equal(sectionSelect.props.value, 'sec-orphan-nlp');

  const addRuleBtn = nodes(panel).find(
    (n) =>
      n.type === 'button' &&
      n.props?.['aria-label'] === '将“五、回归模型分析”修改建议加入写作要求',
  );
  assert.ok(addRuleBtn);
  addRuleBtn.props.onClick();
  await screen.settle();
  assert.equal(addedNotes.length, 1);
  assert.match(addedNotes[0], /统计悬念衔接示范/u);

  screen.unmount();
});

test('CI-FE-35.30 countSpecAReadableChars normalizes citation tokens, exhibit tokens, LaTeX macros, and inline bold markers identically', () => {
  const sample = '样本有效量 **$n=512$**（Cronbach $\\alpha=0.89$，见[[表:tab-1]]与[[引:ref-1]]）。';
  const count = countSpecAReadableChars(sample);
  assert.ok(count > 20 && count < 40);
});

test('CI-FE-35.31 auditAbstractGoldZone near_gold_single_page buffer handles 1,021-1,050 readable chars without false dead-zone blocker', () => {
  const res = auditAbstractGoldZone(makeGoldAbstractWithLength(1032, 11));
  assert.equal(res.zone, 'near_gold_single_page');
  assert.equal(res.inOverflowDeadZone, false);
  assert.notEqual(res.status, 'fail');
});

test('CI-FE-35.32 auditMotherInsightThreading ignores appendix and reference sections so appendix wordclouds or notes never false-positive', async () => {
  const packs = await loadBenchmarkPacks();
  const content = structuredClone(packs[0].pack.report);
  content.report.push({
    id: 's-appendix-extra',
    title: '附录五 补充高频词云底表',
    body: '本附录汇总网络舆情高频词云分析原始词频底表。',
    source: '',
  });
  const res = auditMotherInsightThreading(content);
  assert.equal(res.orphanNlpSectionIds.length, 0);
  assert.equal(res.status, 'pass');
});

test('CI-FE-35.33 auditChapterSuspenseBridges ignores cover, table of contents, abstract, references, and appendices', () => {
  const c = createEditorContent();
  c.report = [
    { id: 's-cover', title: '封面', body: '本章主要分析封面。', source: '' },
    { id: 's-toc', title: '目录', body: '本章主要介绍目录。', source: '' },
    { id: 's-abs', title: '摘要', body: makeGoldAbstractWithLength(940, 11), source: '' },
    { id: 's-body', title: '四、实证检验', body: '控制人口学协变量后，核心自变量仍呈现稳健正向关联。', source: '' },
    { id: 's-ref', title: '参考文献', body: '本章主要介绍文献。', source: '' },
    { id: 's-app', title: '附录一 调查问卷', body: '本章主要介绍问卷。', source: '' },
  ];
  const res = auditChapterSuspenseBridges(c);
  assert.equal(res.inspectedSections, 1);
  assert.equal(res.roboticBridgeCount, 0);
  assert.equal(res.status, 'pass');
});

test('CI-FE-35.34 all diagnostic messages and suggestions emitted by auditProseAndMotherInsight stay 100% pure Chinese', () => {
  const c = createEditorContent();
  c.report[0].body = `${makeGoldAbstractWithLength(1150, 3, '关键词：词1,词2')}借时代春风绘就壮美蓝图！`;
  c.report.push({
    id: 's-nlp',
    title: '网络爬虫舆情词云',
    body: 'Python 爬虫爬取了微博评论 5,000 条做词云分析。',
    source: '',
  });
  c.report.push({
    id: 's-clu',
    title: '六、K-means 聚类分析',
    body: '聚类识别出“高潜活跃群”与“价格敏感群”。本章主要分析了聚类结果，下一章将分析对策。',
    source: '',
  });
  c.report.push({
    id: 's-act',
    title: '八、对策建议',
    body: '本章主要介绍建议。各方应加强宣传引导，不断提升服务意识与满意度。',
    source: '',
  });

  const res = auditProseAndMotherInsight(c);
  assert.equal(res.status, 'fail');
  assert.ok(res.jumpItems.length >= 6);
  for (const item of res.jumpItems) {
    assert.doesNotMatch(item.message, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(item.suggestion, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(item.message, HEX_COLOR_RE);
    assert.doesNotMatch(item.suggestion, HEX_COLOR_RE);
    assert.doesNotMatch(item.message, ZERO_P_RE);
    assert.doesNotMatch(item.suggestion, ZERO_P_RE);
    assert.doesNotMatch(item.message, FORBIDDEN_INTERNAL_JARGON_RE);
    assert.doesNotMatch(item.suggestion, FORBIDDEN_INTERNAL_JARGON_RE);
  }
});

test('CI-FE-35.35 SteeringAnnotationStudio updates diagnostic score dynamically when content prop repairs dead-zone abstract', async () => {
  const packs = await loadBenchmarkPacks();
  const goodContent = structuredClone(packs[1].pack.report);
  const badContent = structuredClone(goodContent);
  badContent.report[0].body = makeGoldAbstractWithLength(1190, 5);

  const screen = mountSteeringStudio({
    content: badContent,
    pickedSectionId: null,
    steeringNotes: [],
    onAddSteering() {},
    onRemoveSteering() {},
    annotations: [],
    onAddAnnotation() {},
    onToggleAnnotationStatus() {},
    onRemoveAnnotation() {},
    onRewriteWithIdea() {},
    onJumpToSection() {},
  });
  await screen.settle();

  const panel = () =>
    nodes(screen.tree).find(
      (n) =>
        n.type === 'details' &&
        n.props?.['aria-label'] === '单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检',
    );
  assert.match(textOf(panel()), /跨页悬空死区预警/u);

  screen.update({ content: goodContent });
  await screen.settle();
  assert.match(textOf(panel()), /100\/100/u);
  assert.match(textOf(panel()), /单页黄金带/u);
  screen.unmount();
});

test('CI-FE-35.36 CI-FE-35 guard self-check confirms >= 48 test cases and zero .only / .skip / .todo traps', () => {
  const selfSource = fs.readFileSync(SELF_TEST_PATH, 'utf8');
  assert.doesNotMatch(selfSource, /\b(?:test|it|describe)\.(?:only|skip|todo)\s*\(/u);
  // Two parameterized loops over FOUR_BENCHMARK_TOPICS: CI-FE-35.02..05 (4) + CI-FE-35.40..43 (4) = 8
  const loopTests = FOUR_BENCHMARK_TOPICS.length * 2;
  const staticTests = [...selfSource.matchAll(/\btest\s*\(\s*['"]CI-FE-35\.\d+/gu)].length;
  const totalCount = loopTests + staticTests;
  assert.ok(totalCount >= 48, `Expected >= 48 CI-FE-35 tests, found ${totalCount}`);
});

// ============================================================================
// 5. Wave 38: Advisors.tsx 100-Point Five-Dimension Jury Rubric & Dispatch
// ============================================================================

function mountAdvisors(initialProps, options = {}) {
  let props = initialProps;
  const cells = [];
  let index = 0;
  let effects = [];
  let dirty = true;
  let tree = null;
  let rubricLoadCount = 0;

  const hooks = {
    Fragment: 'Fragment',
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

  const jsx = (type, p, key) => ({ type, props: p ?? {}, key });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const rubricModule = options.rubricModOverride ?? juryRubricMod;

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './Advisors.module.css': stylesProxy,
    '@/lib/agent/advisors': advisorsLib,
  };

  const compiled = ts.transpileModule(fs.readFileSync(ADVISORS_COMPONENT_PATH, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const box = {
    exports: {},
    require: (name) => {
      if (name === '@/lib/national-jury-rubric-scorer') {
        rubricLoadCount += 1;
        return { __esModule: true, ...rubricModule };
      }
      assert.ok(name in mocks, `Unmocked module in Advisors VM: ${name}`);
      return mocks[name];
    },
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
  };

  vm.runInNewContext(compiled, box);

  function renderOnce() {
    index = 0;
    dirty = false;
    tree = box.exports.default(props);
    return tree;
  }

  return {
    exports: box.exports,
    get tree() {
      return tree;
    },
    get rubricLoadCount() {
      return rubricLoadCount;
    },
    renderOnce,
    update(next) {
      props = { ...props, ...next };
      dirty = true;
    },
    async settle() {
      for (let n = 0; n < 30; n += 1) {
        renderOnce();
        const queue = effects;
        effects = [];
        queue.forEach((fn) => fn());
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
        if (!dirty && !effects.length) return;
      }
      throw new Error('Advisors effects did not settle');
    },
    unmount() {
      cells.forEach((c) => c?.cleanup?.());
    },
  };
}

test('CI-FE-35.37 Advisors.tsx static AST guard enforces lazy rubric import, pure LF, zero hex literals, zero forbidden brackets, and explicit button types', () => {
  const src = fs.readFileSync(ADVISORS_COMPONENT_PATH, 'utf8');
  assert.equal(src.includes('\r\n'), false, 'Advisors.tsx must use pure LF');
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, 'Advisors.tsx must have zero literal forbidden brackets');
  assert.doesNotMatch(src, HEX_COLOR_RE, 'Advisors.tsx must have zero raw hex color literals');
  assert.doesNotMatch(src, ZERO_P_RE, 'Advisors.tsx must have zero p=0.000');
  assert.doesNotMatch(src, FORBIDDEN_INTERNAL_JARGON_RE, 'Advisors.tsx must have zero internal jargon');

  // Verify zero static value import of national-jury-rubric-scorer (type-only import allowed)
  const sf = ts.createSourceFile('Advisors.tsx', src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      const spec = stmt.moduleSpecifier.text;
      staticValueImports.push(spec);
    }
  }
  assert.equal(
    staticValueImports.some((s) => s.includes('national-jury-rubric-scorer')),
    false,
    `Advisors.tsx must lazy-load national-jury-rubric-scorer, got static imports: ${JSON.stringify(staticValueImports)}`,
  );
  assert.match(src, /import\(['"]@\/lib\/national-jury-rubric-scorer['"]\)/u);
  assert.match(src, /第十七届国赛 100 分制五维仿真合议卡/u);
  assert.match(src, /交由智能体补强/u);

  const buttonMatches = [...src.matchAll(/<button\b([^>]*)>/gu)];
  assert.ok(buttonMatches.length >= 3);
  for (const m of buttonMatches) {
    assert.match(m[1], /\btype=['"]button['"]/u, `<button> missing explicit type="button": ${m[0]}`);
  }
});

test('CI-FE-35.38 cleanAdvisorText sanitizes forbidden brackets, <=65页, 1+1克制配色, 生图模型, 树模型, and 网络舆情/NLP', () => {
  const screen = mountAdvisors({
    benchmark: null,
    hired: [],
    onHire() {},
  });
  const cleaned = screen.exports.cleanAdvisorText(
    '\u3010合规红线\u3011确保\u300c正文<=65页\u300d、1+1克制配色，结合生图模型、树模型与网络舆情/NLP 结果核验。',
  );
  assert.doesNotMatch(cleaned, FORBIDDEN_BRACKETS_RE);
  assert.match(cleaned, /（合规红线）/u);
  assert.match(cleaned, /“正文不超过 65 页”/u);
  assert.match(cleaned, /主次双色克制配色/u);
  assert.match(cleaned, /智能配图服务/u);
  assert.match(cleaned, /树方法/u);
  assert.match(cleaned, /公开文本语义分析/u);
  screen.unmount();
});

test('CI-FE-35.39 Advisors.tsx renders accessible role="status" placeholder before effect settlement and lazy-loads scorer exactly once on settle', async () => {
  const starter = createEditorContent();
  const screen = mountAdvisors({
    benchmark: benchmarkReport(starter),
    content: starter,
    hired: [],
    onHire() {},
  });

  // First synchronous pass before useEffect runs: 0 synchronous loads of national-jury-rubric-scorer
  screen.renderOnce();
  assert.equal(screen.rubricLoadCount, 0);
  const cardBefore = nodes(screen.tree).find(
    (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
  );
  assert.ok(cardBefore, 'Must render consensus card landmark immediately');
  assert.match(textOf(cardBefore), /正在核算第十七届国赛 100 分制五维仿真合议评分/u);

  // Settle async dynamic import inside useEffect
  await screen.settle();
  assert.equal(screen.rubricLoadCount, 1, 'Scorer module should be dynamically loaded once and cached');
  const cardAfter = nodes(screen.tree).find(
    (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
  );
  assert.match(textOf(cardAfter), /五维仿真合议总分/u);
  assert.match(textOf(cardAfter), /\/ 100 分/u);
  screen.unmount();
});

for (let i = 0; i < FOUR_BENCHMARK_TOPICS.length; i += 1) {
  const { domain } = FOUR_BENCHMARK_TOPICS[i];
  const codeNum = String(40 + i).padStart(2, '0');
  test(`CI-FE-35.${codeNum} Advisors.tsx mounts flagship rich-study pack [${domain}] at 国一冲冠基准 (>= 92/100) with 5 official dimensions and zero vetoes`, async () => {
    const packs = await loadBenchmarkPacks();
    const report = packs[i].pack.report;
    const bm = benchmarkReport(report);
    const screen = mountAdvisors({
      benchmark: bm,
      content: report,
      hired: ['modeling', 'writing'],
      onHire() {},
      onConsult() {},
    });
    await screen.settle();

    const consensus = nodes(screen.tree).find(
      (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
    );
    assert.ok(consensus);
    const cardText = textOf(consensus);
    assert.match(cardText, /国一冲冠基准/u, `${domain}: expected 国一冲冠基准 tier, got: ${cardText}`);
    assert.doesNotMatch(cardText, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(cardText, ZERO_P_RE);
    assert.doesNotMatch(cardText, FORBIDDEN_INTERNAL_JARGON_RE);

    // Zero one-vote veto alert on flagship packs
    const vetoAlert = nodes(consensus).find((n) => n.props?.['aria-label'] === '一票否决硬伤预警');
    assert.equal(vetoAlert, undefined, `${domain}: flagship pack must have zero veto alerts`);

    // Verify all 5 official dimensions (15 + 20 + 30 + 20 + 15 = 100) render accessible progressbars
    const progressBars = nodes(consensus).filter((n) => n.props?.role === 'progressbar');
    assert.equal(progressBars.length, 5);
    const maxSum = progressBars.reduce((acc, n) => acc + Number(n.props['aria-valuemax']), 0);
    const valSum = progressBars.reduce((acc, n) => acc + Number(n.props['aria-valuenow']), 0);
    assert.equal(maxSum, 100);
    assert.ok(valSum >= 92, `${domain}: expected 5-dimension sum >= 92, got ${valSum}`);

    // Verify all 6 specialist advisor cards still render below
    const articles = nodes(screen.tree).filter((n) => n.type === 'article');
    assert.equal(articles.length, 6);
    screen.unmount();
  });
}

test('CI-FE-35.44 Advisors.tsx benchmark-only fallback mode (content omitted) renders 15+20+30+20+15=100 rubric and Top-5 prescriptions', async () => {
  const starter = createEditorContent();
  const bm = benchmarkReport(starter);
  const screen = mountAdvisors({
    benchmark: bm,
    hired: [],
    onHire() {},
    onConsult() {},
  });
  await screen.settle();

  const consensus = nodes(screen.tree).find(
    (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
  );
  const progressBars = nodes(consensus).filter((n) => n.props?.role === 'progressbar');
  assert.deepEqual(
    progressBars.map((p) => Number(p.props['aria-valuemax'])),
    [15, 20, 30, 20, 15],
  );

  const rxItems = nodes(consensus).filter((n) =>
    String(n.props?.['data-testid'] ?? '').startsWith('jury-prescription-'),
  );
  assert.equal(rxItems.length, 5, 'Incomplete starter benchmark should yield Top-5 prescriptions');
  const dispatchBtns = nodes(consensus).filter(
    (n) => n.type === 'button' && textOf(n).includes('交由智能体补强'),
  );
  assert.equal(dispatchBtns.length, 5);
  screen.unmount();
});

test('CI-FE-35.45 clicking 交由智能体补强 on any Top-5 prescription auto-hires the specialist advisor and dispatches onConsult prompt', async () => {
  const starter = createEditorContent();
  const hiredLog = [];
  const consultedLog = [];
  const screen = mountAdvisors({
    benchmark: benchmarkReport(starter),
    content: starter,
    hired: [],
    onHire: (ids) => hiredLog.push(ids),
    onConsult: (advisor, prompt) => consultedLog.push({ advisor, prompt }),
  });
  await screen.settle();

  const consensus = nodes(screen.tree).find(
    (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
  );
  const dispatchBtns = nodes(consensus).filter(
    (n) => n.type === 'button' && textOf(n).includes('交由智能体补强'),
  );
  assert.equal(dispatchBtns.length, 5);

  // Click prescription #1's "交由智能体补强" button
  dispatchBtns[0].props.onClick();
  assert.equal(consultedLog.length, 1);
  assert.equal(hiredLog.length, 1);
  const { advisor, prompt } = consultedLog[0];
  assert.ok(advisorsLib.ADVISORS.some((a) => a.id === advisor.id));
  assert.deepEqual(Array.from(hiredLog[0]), [advisor.id]);
  assert.match(prompt, new RegExp(advisor.name, 'u'));
  assert.doesNotMatch(prompt, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(prompt, FORBIDDEN_INTERNAL_JARGON_RE);
  screen.unmount();
});

test('CI-FE-35.46 clicking 交由智能体补强 does not re-emit duplicate onHire when target advisor is already hired', async () => {
  const starter = createEditorContent();
  const allAdvisorIds = advisorsLib.ADVISORS.map((a) => a.id);
  let hireCalls = 0;
  const consulted = [];

  const screen = mountAdvisors({
    benchmark: benchmarkReport(starter),
    content: starter,
    hired: allAdvisorIds,
    onHire: () => {
      hireCalls += 1;
    },
    onConsult: (advisor, prompt) => consulted.push({ advisor, prompt }),
  });
  await screen.settle();

  const dispatchBtn = nodes(screen.tree).find(
    (n) => n.type === 'button' && textOf(n).includes('交由智能体补强'),
  );
  assert.ok(dispatchBtn);
  dispatchBtn.props.onClick();

  assert.equal(hireCalls, 0, 'Must not call onHire again if specialist advisor is already hired');
  assert.equal(consulted.length, 1);
  screen.unmount();
});

test('CI-FE-35.47 Advisors.tsx omits 交由智能体补强 and 对话会诊 buttons when onConsult prop is undefined', async () => {
  const starter = createEditorContent();
  const screen = mountAdvisors({
    benchmark: benchmarkReport(starter),
    content: starter,
    hired: [],
    onHire() {},
  });
  await screen.settle();

  const allBtns = nodes(screen.tree).filter((n) => n.type === 'button');
  assert.equal(
    allBtns.some((b) => textOf(b).includes('交由智能体补强')),
    false,
  );
  assert.equal(
    allBtns.some((b) => textOf(b).includes('对话会诊')),
    false,
  );
  assert.equal(
    allBtns.filter((b) => textOf(b).includes('请入顾问席')).length,
    6,
  );
  screen.unmount();
});

test('CI-FE-35.48 Advisors.tsx raises 一票否决硬伤预警 alert on blind-review identity leak and prioritizes veto fix at rank #1', async () => {
  const packs = await loadBenchmarkPacks();
  const leaked = structuredClone(packs[0].pack.report);
  leaked.report[0].body += '\n参赛院校：浙江大学统计学院；指导教师：陈明远；联系邮箱：chenmy@zju.edu.cn。';

  const consulted = [];
  const screen = mountAdvisors({
    benchmark: benchmarkReport(leaked),
    content: leaked,
    hired: [],
    onHire() {},
    onConsult: (advisor, prompt) => consulted.push({ advisor, prompt }),
  });
  await screen.settle();

  const consensus = nodes(screen.tree).find(
    (n) => n.props?.['aria-label'] === '第十七届国赛 100 分制五维仿真合议卡',
  );
  const vetoAlert = nodes(consensus).find((n) => n.props?.['aria-label'] === '一票否决硬伤预警');
  assert.ok(vetoAlert, 'Must render role="alert" veto banner when blind-review leak is detected');
  assert.equal(vetoAlert.props.role, 'alert');
  assert.match(textOf(consensus), /待整改补强/u);
  assert.match(textOf(consensus), /一票否决优先清零/u);

  const firstRx = nodes(consensus).find((n) => n.props?.['data-testid'] === 'jury-prescription-1');
  assert.ok(firstRx);
  assert.match(textOf(firstRx), /一票否决优先清零/u);

  const firstDispatchBtn = nodes(firstRx).find(
    (n) => n.type === 'button' && textOf(n).includes('交由智能体补强'),
  );
  firstDispatchBtn.props.onClick();
  assert.equal(consulted.length, 1);
  assert.equal(consulted[0].advisor.id, 'delivery');
  screen.unmount();
});

test('CI-FE-35.49 Advisors.tsx dynamically upgrades consensus tier from 待整改补强 to 国一冲冠基准 when content prop is repaired', async () => {
  const packs = await loadBenchmarkPacks();
  const cleanReport = structuredClone(packs[2].pack.report);
  const starter = createEditorContent();

  const screen = mountAdvisors({
    benchmark: benchmarkReport(starter),
    content: starter,
    hired: [],
    onHire() {},
    onConsult() {},
  });
  await screen.settle();

  const tierPill = () =>
    nodes(screen.tree).find((n) => n.props?.['aria-label'] === '国赛拟评档位预测');
  assert.equal(textOf(tierPill()), '待整改补强');

  screen.update({
    content: cleanReport,
    benchmark: benchmarkReport(cleanReport),
  });
  await screen.settle();
  assert.equal(textOf(tierPill()), '国一冲冠基准');
  screen.unmount();
});

test('CI-FE-35.50 Advisors.tsx preserves classic 6-advisor bench toggle and 对话会诊 consultation alongside jury consensus card', async () => {
  const starter = createEditorContent();
  starter.report = [
    {
      id: 's-or',
      title: '四、回归分析',
      body: '二元 Logistic 回归中优势比 OR = 2.4，即参与概率是参照组的 2.4 倍。',
      source: '',
    },
  ];
  const bm = benchmarkReport(starter);
  const hiredChanges = [];
  const consultCalls = [];

  const screen = mountAdvisors({
    benchmark: bm,
    content: starter,
    hired: ['modeling'],
    onHire: (ids) => hiredChanges.push(ids),
    onConsult: (adv, prompt) => consultCalls.push({ adv, prompt }),
  });
  await screen.settle();

  // Verify hired chip renders for 'modeling'
  const headerText = textOf(nodes(screen.tree).find((n) => n.type === 'header'));
  assert.match(headerText, /统计建模顾问/u);
  assert.match(headerText, /条待议/u);

  // Click '对话会诊 →' on the modeling advisor card
  const modelingArticle = nodes(screen.tree).find(
    (n) => n.type === 'article' && textOf(n).includes('统计建模顾问'),
  );
  assert.ok(modelingArticle);
  const consultBtn = nodes(modelingArticle).find(
    (n) => n.type === 'button' && textOf(n).includes('对话会诊'),
  );
  consultBtn.props.onClick();
  assert.equal(consultCalls.length, 1);
  assert.equal(consultCalls[0].adv.id, 'modeling');
  assert.match(consultCalls[0].prompt, /统计建模顾问/u);

  // Click '移出顾问席' on modeling advisor card
  const hireBtn = nodes(modelingArticle).find(
    (n) => n.type === 'button' && textOf(n).includes('移出顾问席'),
  );
  hireBtn.props.onClick();
  assert.deepEqual(hiredChanges[0], []);
  screen.unmount();
});

test('CI-FE-35.51 auditAbstractGoldZone flags standalone method-menu laundry lists and computes single-page occupancy %', () => {
  const cleanGold = makeGoldAbstractWithLength(955, 11);
  const cleanRes = auditAbstractGoldZone(cleanGold);
  assert.equal(cleanRes.hasStandaloneMethodMenu, false);
  assert.ok(cleanRes.estimatedPageOccupancyPct >= 85 && cleanRes.estimatedPageOccupancyPct <= 93);
  assert.equal(cleanRes.score, 100);

  const menuDraft =
    '在研究方法上，本研究综合运用描述性统计、交叉列联、K-means聚类、多元线性回归与结构方程模型等方法开展系统研究。\n' +
    cleanGold;
  const menuRes = auditAbstractGoldZone(menuDraft);
  assert.equal(menuRes.hasStandaloneMethodMenu, true);
  assert.ok(menuRes.issues.some((i) => i.code === 'abstract_method_menu_split' && i.level === 'warning'));
  assert.ok(menuRes.score < cleanRes.score);
});
