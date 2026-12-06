import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import {
   DESIGN_LIMITS,
  designDictionary,
  parseQuestionnaire,
  questionnaireIssues,
  visibleQuestionIds,
} from '../lib/questionnaire.ts';
import { matchBlueprintNode, renumberHeadings } from '../lib/report-blueprint.ts';
import { outlineKind, reportHeadingLevel } from '../lib/report-format.ts';
import {
  OPTIONAL_SURVEY_MODULES,
  SCIENTIFIC_PLOT_KERNELS,
  STRUCTURAL_ARCHETYPES,
  STUDY_PLAN_DSL_SCHEMA,
  UNEVEN_LATENT_SHAPES,
  applyPolymorphicTopologyToReport,
  buildOrthogonalDceChoiceCards,
  compileCustomChapterTopology,
  compilePolymorphicQuestionnaire,
  computeDppSetDiversityScore,
  computeFingerprintHammingDistance,
  encodeStudyFingerprint,
  extractCoreSubjectNoun,
  extractGeographyFromTopic,
  formatStudyPlanPromptDirective,
  hashStudySeed,
  inferConfounderDomain,
  inferStudyArchetype,
  parseStudyFingerprint,
  sanitizeStudyText,
  selectAntiCollidingStudyPlan,
} from '../lib/agent/study-plan-dsl.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const THIS_FILE = fileURLToPath(import.meta.url);
const FRONTEND_ROOT = path.resolve(path.dirname(THIS_FILE), '..');
const DSL_PATH = path.join(FRONTEND_ROOT, 'lib', 'agent', 'study-plan-dsl.ts');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_HEX_COLOR_RE = new RegExp('#' + '[0-9a-f]{3,8}\\b', 'iu');
const PRIVATE_JARGON_RE =
  /\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG|FastAPI|Pydantic|SQLite|IndexedDB)\b|有向图|算子|沙盒/u;
const FORBIDDEN_AI_TERMS_RE = /\u5927\u6a21\u578b|\u63d0\u793a\u8bcd/u;
const STRONG_CAUSAL_RE = /导致了|决定了|直接引发了/u;
const MECHANICAL_BRIDGE_RE = /本章对.*进行了分析.*下一章我们将继续/u;

const TOPIC_HZ_ELDER = '杭州市社区老年助餐服务供需错配与可持续运营调查研究';
const TOPIC_WH_AI = '武汉市居民生成式人工智能健康咨询采纳边界与信任校准调查研究';
const TOPIC_SZ_MARATHON = '苏州市及长三角城市马拉松一日参赛向多日文旅消费转化机制研究';

// ============================================================================
// Section A: Source Hygiene, Layering & Zero-Bundle-Impact AST Locks (01–08)
// ============================================================================

test('[01/56] study-plan-dsl.ts and CI-FE-61 enforce UTF-8 no BOM, pure LF (crlf=0), and zero .only traps', () => {
  for (const filePath of [DSL_PATH, THIS_FILE]) {
    const raw = fs.readFileSync(filePath);
    assert.ok(raw.length >= 10_000, `Expected substantial module size for ${path.basename(filePath)}`);
    assert.equal(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf, false, 'UTF-8 BOM is forbidden');
    assert.equal(raw.includes(Buffer.from('\r\n')), false, `CRLF is forbidden in ${path.basename(filePath)}`);
    const text = raw.toString('utf8');
    assert.equal(/\b(?:test|it|describe)\.only\s*\(/u.test(text), false, 'Focus trap .only is forbidden');
  }
});

test('[02/56] study-plan-dsl.ts has zero heavy React/DOM/docx/chart imports (0.0 KB initial route impact)', () => {
  const src = fs.readFileSync(DSL_PATH, 'utf8');
  const sf = ts.createSourceFile(DSL_PATH, src, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const specifiers = [];
  sf.forEachChild(node => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
  });
  assert.deepEqual(
    specifiers.sort(),
    ['../editor-model.ts', '../questionnaire.ts'],
    'study-plan-dsl.ts must only import lightweight local schema contracts',
  );
});

test('[03/56] study-plan-dsl.ts passes full tsconfig TypeScript typecheck with 0 diagnostics', () => {
  const cfgPath = path.join(FRONTEND_ROOT, 'tsconfig.json');
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
  assert.equal(cfg.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, FRONTEND_ROOT);
  const prog = ts.createProgram([DSL_PATH], { ...parsed.options, incremental: false });
  const diags = ts.getPreEmitDiagnostics(prog, prog.getSourceFile(DSL_PATH));
  assert.equal(
    diags.length,
    0,
    diags.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'),
  );
});

test('[04/56] study-plan-dsl.ts contains zero raw #RRGGBB hex colors and zero p=0.000 strings', () => {
  const src = fs.readFileSync(DSL_PATH, 'utf8');
  assert.equal(RAW_HEX_COLOR_RE.test(src), false, 'Raw hex colors are forbidden');
  assert.equal(/p\s*=\s*0\.000\b/iu.test(src), false, 'p=0.000 formatting is forbidden');
});

test('[05/56] sanitizeStudyText purges forbidden brackets, AI buzzwords, and private engineering jargon', () => {
  const dirty = '【杭州市】「社区食堂」『适老改造』借助大模型提示词与ReAct有向图算子沙盒Pydantic分析';
  const cleaned = sanitizeStudyText(dirty);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(cleaned), false);
  assert.equal(PRIVATE_JARGON_RE.test(cleaned), false);
  assert.equal(FORBIDDEN_AI_TERMS_RE.test(cleaned), false);
  assert.ok(cleaned.includes('（杭州市）'));
  assert.ok(cleaned.includes('“社区食堂”'));
  assert.ok(cleaned.includes('生成式人工智能系统'));
  assert.ok(cleaned.includes('提问指令'));
});

test('[06/56] STRUCTURAL_ARCHETYPES locks exact 6 national-award archetypes M1..M6 with distinct codes', () => {
  const keys = Object.keys(STRUCTURAL_ARCHETYPES);
  assert.deepEqual(keys, [
    'M1_consumer_funnel',
    'M2_policy_public_service',
    'M3_bgc_dual_stakeholder',
    'M4_spatial_tourism',
    'M5_digital_ai_retention',
    'M6_opinion_triangulation',
  ]);
  const codes = keys.map(k => STRUCTURAL_ARCHETYPES[k].code);
  assert.deepEqual(codes, ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  for (const k of keys) {
    const spec = STRUCTURAL_ARCHETYPES[k];
    assert.ok(['teal', 'blue', 'burgundy'].includes(spec.accent));
    assert.ok(spec.tensionFormula.includes('×') && spec.tensionFormula.includes('→'));
    assert.ok(spec.antiPatterns.length >= 2);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(JSON.stringify(spec)), false);
  }
});

test('[07/56] SCIENTIFIC_PLOT_KERNELS locks exact 6 heterogeneous plot kernels and suspense bridges', () => {
  const keys = Object.keys(SCIENTIFIC_PLOT_KERNELS);
  assert.deepEqual(keys, [
    'inverted_u_threshold',
    'moderated_divergence',
    'two_stage_hurdle_split',
    'supply_demand_mismatch',
    'backfire_crowding_out',
    'necessary_condition_bottleneck',
  ]);
  for (const k of keys) {
    const spec = SCIENTIFIC_PLOT_KERNELS[k];
    assert.ok(spec.label.length >= 6);
    assert.ok(spec.narrativeArc.length >= 18);
    assert.ok(spec.bridgeSuspenseTemplate.length >= 25);
    assert.equal(MECHANICAL_BRIDGE_RE.test(spec.bridgeSuspenseTemplate), false);
  }
});

test('[08/56] UNEVEN_LATENT_SHAPES strictly bans uniform 3x3+3 clone grids', () => {
  assert.ok(UNEVEN_LATENT_SHAPES.length >= 6);
  for (const shape of UNEVEN_LATENT_SHAPES) {
    assert.ok(shape.length >= 3 && shape.length <= 4);
    assert.ok(shape.every(n => Number.isInteger(n) && n >= 3 && n <= 5));
    assert.ok(new Set(shape).size >= 2, `Latent shape ${shape.join('+')} must be uneven, not uniform`);
  }
});

// ============================================================================
// Section B: Archetype Routing, Substring Trap Defense & Domain Extraction (09–16)
// ============================================================================

test('[09/56] inferStudyArchetype routes Hangzhou elder-meal public service topic to M2_policy_public_service', () => {
  const arch = inferStudyArchetype(TOPIC_HZ_ELDER);
  assert.equal(arch, 'M2_policy_public_service');
  assert.equal(inferConfounderDomain(TOPIC_HZ_ELDER, arch), 'elder_care');
});

test('[10/56] inferStudyArchetype routes Wuhan AI health topic to M5_digital_ai_retention (immune to 居[民生]成式 trap)', () => {
  const arch = inferStudyArchetype(TOPIC_WH_AI);
  assert.equal(arch, 'M5_digital_ai_retention');
  assert.equal(inferConfounderDomain(TOPIC_WH_AI, arch), 'ai_health_digital');
});

test('[11/56] inferStudyArchetype routes Suzhou marathon tourism topic to M4_spatial_tourism', () => {
  const arch = inferStudyArchetype(TOPIC_SZ_MARATHON);
  assert.equal(arch, 'M4_spatial_tourism');
  assert.equal(inferConfounderDomain(TOPIC_SZ_MARATHON, arch), 'marathon_tourism');
});

test('[12/56] inferStudyArchetype routes FMCG new-retail repurchase topic to M1_consumer_funnel', () => {
  const topic = '上海市现制无糖茶饮单品尝鲜购买意愿与高频复购漏斗调查研究';
  const arch = inferStudyArchetype(topic);
  assert.equal(arch, 'M1_consumer_funnel');
  assert.equal(inferConfounderDomain(topic, arch), 'consumer_retail');
});

test('[13/56] inferStudyArchetype routes multi-stakeholder supply chain topic to M3_bgc_dual_stakeholder', () => {
  const topic = '成都市地理标志生鲜农品农户合作社与社区门店冷链履约双边供需对撞研究';
  const arch = inferStudyArchetype(topic);
  assert.equal(arch, 'M3_bgc_dual_stakeholder');
  assert.equal(inferConfounderDomain(topic, arch), 'bgc_supply_chain');
});

test('[14/56] inferStudyArchetype routes polarized online public opinion topic to M6_opinion_triangulation', () => {
  const topic = '北京市青年灵活就业网络舆情热搜极化、评论区幸存者偏差与线上线下认知研究';
  const arch = inferStudyArchetype(topic);
  assert.equal(arch, 'M6_opinion_triangulation');
});

test('[15/56] extractCoreSubjectNoun extracts clean domain subjects without half-cut disyllabic endings', () => {
  assert.equal(extractCoreSubjectNoun(TOPIC_HZ_ELDER), '社区老年助餐服务');
  assert.equal(extractCoreSubjectNoun(TOPIC_WH_AI), '生成式人工智能健康咨询');
  assert.equal(extractCoreSubjectNoun(TOPIC_SZ_MARATHON), '城市马拉松多日文旅消费');
  const dashTopic = '奔跑一座城——南京市夜间非遗街区游客体验与精准运营优化调查研究';
  const extracted = extractCoreSubjectNoun(dashTopic);
  assert.ok(extracted.includes('夜间非遗街区') && !extracted.endsWith('优') && !extracted.endsWith('服'));
});

test('[16/56] extractGeographyFromTopic handles prefecture cities, macro regions, explicit overrides, and fallbacks', () => {
  assert.equal(extractGeographyFromTopic(TOPIC_HZ_ELDER), '杭州市');
  assert.equal(extractGeographyFromTopic(TOPIC_WH_AI), '武汉市');
  assert.equal(extractGeographyFromTopic('长三角新能源汽车充电桩满意度调研'), '长三角重点城市');
  assert.equal(extractGeographyFromTopic('无地域前缀通用调研课题', '宁波市主城区'), '宁波市主城区');
  assert.equal(extractGeographyFromTopic('无地域前缀通用调研课题'), '重点样本城市主城区');
});

// ============================================================================
// Section C: Pluggable Dynamic Questionnaire Compiler (17–34)
// ============================================================================

test('[17/56] compilePolymorphicQuestionnaire enforces 24..38 variable question count across all 15 integers', () => {
  for (let target = 24; target <= 38; target++) {
    const plan = selectAntiCollidingStudyPlan({
      topic: TOPIC_HZ_ELDER,
      targetQuestionCount: target,
    });
    const compiled = compilePolymorphicQuestionnaire(plan);
    assert.ok(compiled.totalQuestions >= 24 && compiled.totalQuestions <= 38);
    assert.equal(compiled.totalQuestions, target, `Expected exact calibrated targetQuestionCount=${target}`);
    assert.equal(compiled.blockerCount, 0);
  }
});

test('[18/56] compiled introduction contains 4 mandatory ethical elements and zero university/PII leaks', () => {
  const compiled = compilePolymorphicQuestionnaire(TOPIC_HZ_ELDER);
  const intro = compiled.questionnaire.introduction;
  assert.ok(intro.includes('统计法'));
  assert.ok(intro.includes('匿名'));
  assert.ok(intro.includes('3–5 分钟'));
  assert.ok(intro.includes('本卷所称'));
  assert.equal(/大学|学院|202\d级|学号|填写您的姓名：/u.test(intro), false);
});

test('[19/56] hard screening & skip routing cleanly separate experienced (S2=1) from non-users (S2=2)', () => {
  const compiled = compilePolymorphicQuestionnaire(TOPIC_HZ_ELDER);
  const q = compiled.questionnaire;

  const terminatedVisible = visibleQuestionIds(q, { 'q-screen-geo': '2' });
  assert.deepEqual(terminatedVisible, ['q-screen-geo'], 'Ineligible respondents must exit after S1');

  const nonUserVisible = visibleQuestionIds(q, { 'q-screen-geo': '1', 'q-screen-exp': '2' });
  assert.ok(nonUserVisible.includes('q-nonuser-barrier'));
  assert.ok(nonUserVisible.includes('q-nonuser-trial'));
  for (const expId of compiled.skipRoutes.experiencedQuestionIds) {
    assert.equal(nonUserVisible.includes(expId), false, `Non-user must never see experienced item ${expId}`);
  }

  const expVisible = visibleQuestionIds(q, { 'q-screen-geo': '1', 'q-screen-exp': '1' });
  assert.equal(expVisible.includes('q-nonuser-barrier'), false);
  assert.equal(expVisible.includes('q-nonuser-trial'), false);
  for (const expId of compiled.skipRoutes.experiencedQuestionIds) {
    assert.ok(expVisible.includes(expId), `Experienced respondent must see ${expId}`);
  }
});

test('[20/56] elder_care confounder block injects living arrangement, chronic diseases, ADL mobility & 60+ age bands', () => {
  const compiled = compilePolymorphicQuestionnaire(TOPIC_HZ_ELDER);
  assert.equal(compiled.confounderDomain, 'elder_care');
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('LIVING_ARR')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('CHRONIC_CNT')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('ADL_MOBILITY')));
  const ageQ = compiled.questionnaire.questions.find(q => q.variable === 'D2_AGE_GROUP');
  assert.ok(ageQ);
  assert.ok(ageQ.choices.some(c => c.label.includes('60–69 周岁')));
  assert.ok(ageQ.choices.some(c => c.label.includes('80 周岁及以上')));
});

test('[21/56] marathon_tourism confounder block injects race group, HSR travel circle, and party size', () => {
  const compiled = compilePolymorphicQuestionnaire(TOPIC_SZ_MARATHON);
  assert.equal(compiled.confounderDomain, 'marathon_tourism');
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('RACE_GROUP')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('TRAVEL_CIRCLE')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('PARTY_SIZE')));
});

test('[22/56] ai_health_digital confounder block injects 6-tier MECE education, e-health literacy & clinic frequency', () => {
  const compiled = compilePolymorphicQuestionnaire(TOPIC_WH_AI);
  assert.equal(compiled.confounderDomain, 'ai_health_digital');
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('EDU_ATTAIN')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('EHEALTH_LIT')));
  assert.ok(compiled.confounderVariables.some(v => v.endsWith('CLINIC_FREQ')));
  const eduQ = compiled.questionnaire.questions.find(q => q.variable.endsWith('EDU_ATTAIN'));
  assert.equal(eduQ?.choices.length, 6);
});

test('[23/56] consumer_retail, bgc_supply_chain, and public_governance emit distinct domain confounders', () => {
  const cRetail = compilePolymorphicQuestionnaire('上海市现制咖啡复购意愿调查研究');
  const cBgc = compilePolymorphicQuestionnaire('成都市地标农品农户合作社与商户冷链履约研究');
  const cGov = compilePolymorphicQuestionnaire('南京市老旧社区垃圾分类基层治理响应研究');

  assert.equal(cRetail.confounderDomain, 'consumer_retail');
  assert.equal(cBgc.confounderDomain, 'bgc_supply_chain');
  assert.equal(cGov.confounderDomain, 'public_governance');
  assert.notDeepEqual(cRetail.confounderVariables, cBgc.confounderVariables);
  assert.notDeepEqual(cBgc.confounderVariables, cGov.confounderVariables);
});

test('[24/56] uneven latent construct blocks break rigid 3x3+3 symmetry and avoid double-barreled stems', () => {
  for (const customShape of [[4, 3, 4, 4], [4, 4, 3], [3, 4, 4, 3], [5, 3, 4]]) {
    const plan = selectAntiCollidingStudyPlan({
      topic: TOPIC_HZ_ELDER,
      latentBlockSizes: customShape,
      optionalModules: ['van_westendorp_psm'],
    });
    const compiled = compilePolymorphicQuestionnaire(plan);
    assert.deepEqual(compiled.latentBlockSizes, customShape);
    assert.ok(new Set(compiled.latentBlockSizes).size >= 2);
    assert.equal(compiled.latentConstructs.length, customShape.length);
    compiled.latentConstructs.forEach((lc, idx) => {
      assert.equal(lc.itemCount, customShape[idx]);
      assert.equal(lc.variables.length, customShape[idx]);
    });
    const doubleIssues = compiled.validationIssues.filter(i => i.code === 'double_possible');
    assert.equal(doubleIssues.length, 0, 'Zero double-barreled stems allowed');
  }
});

test('[25/56] Likert 5-point vs 7-point scales and 0–10 Reichheld NPS item obey exact integer bounds', () => {
  const q5 = compilePolymorphicQuestionnaire({ topic: TOPIC_HZ_ELDER, likertPoints: 5 });
  const q7 = compilePolymorphicQuestionnaire({ topic: TOPIC_HZ_ELDER, likertPoints: 7 });

  const lat5 = q5.questionnaire.questions.find(q => q.variable === 'NF1');
  const lat7 = q7.questionnaire.questions.find(q => q.variable === 'NF1');
  assert.equal(lat5?.min, 1);
  assert.equal(lat5?.max, 5);
  assert.equal(lat7?.min, 1);
  assert.equal(lat7?.max, 7);

  for (const compiled of [q5, q7]) {
    const nps = compiled.questionnaire.questions.find(q => q.variable === 'Y2_NPS_SCORE');
    assert.ok(nps);
    assert.equal(nps.min, 0);
    assert.equal(nps.max, 10);
  }
});

test('[26/56] van_westendorp_psm module compiles exact 4 numeric price-threshold items with domain bounds', () => {
  const compiled = compilePolymorphicQuestionnaire({
    topic: TOPIC_HZ_ELDER,
    optionalModules: ['van_westendorp_psm'],
  });
  assert.deepEqual(compiled.psmVariables, [
    'PSM_TOO_CHEAP',
    'PSM_CHEAP',
    'PSM_EXPENSIVE',
    'PSM_TOO_EXPENSIVE',
  ]);
  for (const v of compiled.psmVariables) {
    const q = compiled.questionnaire.questions.find(item => item.variable === v);
    assert.ok(q);
    assert.equal(q.type, 'number');
    assert.equal(q.min, 2);
    assert.equal(q.max, 45);
  }
});

test('[27/56] dce_conjoint module compiles 6–8 orthogonal paired cards with distinct A/B profiles & Opt-out C', () => {
  const compiled = compilePolymorphicQuestionnaire({
    topic: TOPIC_WH_AI,
    optionalModules: ['dce_conjoint'],
  });
  assert.ok(compiled.conjointCards.length >= 6 && compiled.conjointCards.length <= 8);
  assert.equal(compiled.conjointAttributes.length, 4);
  assert.ok(compiled.conjointAttributes.some(a => a.isPrice === true));

  for (const card of compiled.conjointCards) {
    for (const attr of compiled.conjointAttributes) {
      assert.notEqual(
        card.optionA[attr.id],
        card.optionB[attr.id],
        `Fold-over DCE card ${card.cardNumber} must contrast Option A vs Option B on ${attr.id}`,
      );
    }
    const q = compiled.questionnaire.questions.find(item => item.id === card.questionId);
    assert.ok(q);
    assert.equal(q.choices.length, 3);
    assert.ok(q.choices[2].label.includes('均不选择'));
  }

  // Also test direct 6, 7, and 8 card builder invocations
  for (const k of [6, 7, 8]) {
    const cards = buildOrthogonalDceChoiceCards(compiled.conjointAttributes, k, 42, 15);
    assert.equal(cards.length, k);
  }
});

test('[28/56] expenditure_breakdown compiles 5 tourism spend items and never leaks into non-tourism plans', () => {
  const marathonQ = compilePolymorphicQuestionnaire({
    topic: TOPIC_SZ_MARATHON,
    optionalModules: ['expenditure_breakdown'],
  });
  assert.deepEqual(marathonQ.expenditureVariables, [
    'EXP_FOOD',
    'EXP_LODGING',
    'EXP_TRANSPORT',
    'EXP_TICKET',
    'EXP_SHOPPING',
  ]);

  // Verify 6 anti-colliding AI health & elder plans never auto-inject tourism expenditure_breakdown
  const fps = [];
  for (let i = 0; i < 6; i++) {
    const aiPlan = selectAntiCollidingStudyPlan(TOPIC_WH_AI, fps);
    fps.push(aiPlan.structureFingerprint);
    assert.equal(aiPlan.optionalModules.includes('expenditure_breakdown'), false);
  }
});

test('[29/56] kano_pairs compiles matched positive & negative 5-level KANO pairs', () => {
  const compiled = compilePolymorphicQuestionnaire({
    topic: TOPIC_HZ_ELDER,
    optionalModules: ['kano_pairs'],
  });
  assert.ok(compiled.kanoPairs.length >= 2 && compiled.kanoPairs.length <= 3);
  for (const pair of compiled.kanoPairs) {
    const posQ = compiled.questionnaire.questions.find(q => q.variable === pair.positiveVar);
    const negQ = compiled.questionnaire.questions.find(q => q.variable === pair.negativeVar);
    assert.ok(posQ && negQ);
    assert.equal(posQ.choices.length, 5);
    assert.equal(negQ.choices.length, 5);
    assert.ok(posQ.text.includes('提供') && !posQ.text.includes('不提供'));
    assert.ok(negQ.text.includes('不提供'));
  }
});

test('[30/56] attentionCheck directed_choice mode scrambles choice codes (3,1,4,2,5) and records expectedCode', () => {
  const compiled = compilePolymorphicQuestionnaire({
    topic: TOPIC_HZ_ELDER,
    attentionCheckMode: 'directed_choice',
    seed: 2026,
  });
  assert.equal(compiled.attentionCheckMeta.mode, 'directed_choice');
  assert.ok(['2', '4'].includes(compiled.attentionCheckMeta.expectedCode));
  const attQ = compiled.questionnaire.questions[compiled.attentionCheckMeta.questionIndex];
  assert.equal(attQ.id, 'q-qc-attention');
  assert.deepEqual(
    attQ.choices.map(c => c.code),
    ['3', '1', '4', '2', '5'],
    'Choice codes must be scrambled to defeat positional clickers',
  );
});

test('[31/56] attentionCheck reverse_pair mode sets reverse=true and links pairedWithVariable', () => {
  const compiled = compilePolymorphicQuestionnaire({
    topic: TOPIC_WH_AI,
    attentionCheckMode: 'reverse_pair',
    seed: 99,
  });
  assert.equal(compiled.attentionCheckMeta.mode, 'reverse_pair');
  assert.equal(compiled.attentionCheckMeta.pairedWithVariable, 'ET1');
  const attQ = compiled.questionnaire.questions[compiled.attentionCheckMeta.questionIndex];
  assert.equal(attQ.reverse, true);
  assert.equal(attQ.type, 'likert');
});

test('[32/56] attention check position varies dynamically across seeds within mid-questionnaire zone', () => {
  const indices = new Set();
  for (let s = 1; s <= 16; s++) {
    const compiled = compilePolymorphicQuestionnaire({
      topic: TOPIC_HZ_ELDER,
      seed: s * 7919,
    });
    const idx = compiled.attentionCheckMeta.questionIndex;
    assert.ok(idx >= 7 && idx <= compiled.totalQuestions - 8, `Attention index ${idx} must sit in mid-scale zone`);
    indices.add(idx);
  }
  assert.ok(indices.size >= 3, 'Attention check must vary across multiple indices rather than a fixed slot');
});

test('[33/56] demographic age and income brackets are strictly MECE with zero boundary overlap', () => {
  for (const t of [TOPIC_HZ_ELDER, TOPIC_WH_AI, TOPIC_SZ_MARATHON]) {
    const compiled = compilePolymorphicQuestionnaire(t);
    const incomeQ = compiled.questionnaire.questions.find(q => q.variable === 'D3_MONTHLY_BUDGET');
    assert.deepEqual(
      incomeQ?.choices.map(c => c.label),
      ['2000 元及以下', '2001–4000 元', '4001–6000 元', '6001–10000 元', '10001 元及以上'],
    );
  }
});

test('[34/56] full 6x6 Cartesian grid (36 archetype x plotKernel plans) passes parseQuestionnaire & designDictionary with 0 blockers', () => {
  const archetypes = Object.keys(STRUCTURAL_ARCHETYPES);
  const kernels = Object.keys(SCIENTIFIC_PLOT_KERNELS);
  let count = 0;
  for (const arch of archetypes) {
    for (const kernel of kernels) {
      const plan = selectAntiCollidingStudyPlan({
        topic: `综合专题${count + 1}服务体验调查研究`,
        archetype: arch,
        plotKernel: kernel,
        seed: 100 + count,
      });
      const compiled = compilePolymorphicQuestionnaire(plan);
      const rawJson = JSON.stringify(compiled.questionnaire);
      const reparsed = parseQuestionnaire(rawJson);
      const reparsedIssues = questionnaireIssues(reparsed);
      const dict = designDictionary(reparsed);
      assert.equal(compiled.blockerCount, 0);
      assert.equal(reparsedIssues.filter(i => i.level === 'blocker').length, 0);
      assert.ok(compiled.totalQuestions >= 24 && compiled.totalQuestions <= 38);
      assert.equal(dict.variables.length, compiled.totalQuestions);
      assert.equal(FORBIDDEN_BRACKETS_RE.test(rawJson), false);
      assert.equal(PRIVATE_JARGON_RE.test(rawJson), false);
      assert.equal(FORBIDDEN_AI_TERMS_RE.test(rawJson), false);
      count++;
    }
  }
  assert.equal(count, 36);
});

// ============================================================================
// Section D: Custom Business-Tension Chapter Topology (35–45)
// ============================================================================

test('[35/56] compileCustomChapterTopology supports 6, 7, and 8 chapters and never emits 10-chapter boilerplate', () => {
  for (const chCount of [6, 7, 8]) {
    const topo = compileCustomChapterTopology({
      topic: TOPIC_HZ_ELDER,
      chapterCount: chCount,
    });
    assert.equal(topo.chapterCount, chCount);
    assert.equal(topo.chapters.length, chCount);
    assert.notEqual(topo.chapters.length, 10);
  }
});

test('[36/56] chapter and sub-section headings strictly obey 一、 -> （一） official Zhengda hierarchy', () => {
  const topo = compileCustomChapterTopology({ topic: TOPIC_WH_AI, chapterCount: 8 });
  for (const ch of topo.chapters) {
    assert.equal(reportHeadingLevel(ch.numberedTitle), 1);
    assert.equal(outlineKind(ch.numberedTitle), 'chapter');
    for (const sub of ch.subSections) {
      assert.equal(reportHeadingLevel(sub.numberedTitle), 2);
      assert.equal(outlineKind(sub.numberedTitle), 'section');
    }
  }
});

test('[37/56] 100% of compiled sections across 6, 7, and 8 chapter topologies match report-blueprint.ts nodes', () => {
  for (const chCount of [6, 7, 8]) {
    for (const topic of [TOPIC_HZ_ELDER, TOPIC_WH_AI, TOPIC_SZ_MARATHON]) {
      const topo = compileCustomChapterTopology({ topic, chapterCount: chCount });
      for (const sec of topo.sections) {
        const matched = matchBlueprintNode(sec.title);
        assert.ok(matched, `Expected matchBlueprintNode to recognize heading "${sec.title}"`);
      }
    }
  }
});

test('[38/56] chapter titles embed domain subject & business tension rather than bare textbook headings', () => {
  const topo = compileCustomChapterTopology(TOPIC_SZ_MARATHON);
  const bareTextbookSet = new Set(['一、绪论', '二、文献综述', '四、描述性统计分析', '五、回归分析', '七、结论与建议']);
  for (const ch of topo.chapters) {
    assert.equal(bareTextbookSet.has(ch.numberedTitle), false);
    assert.ok(ch.bareTitle.includes('：'), `Expected tension colon structure in "${ch.bareTitle}"`);
  }
});

test('[39/56] banDecorativeSummaryCards defaults to true and applyPolymorphicTopologyToReport strips summary-card art', () => {
  const plan = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER);
  assert.equal(plan.banDecorativeSummaryCards, true);

  const base = createEditorContent();
  const populatedBase = {
    ...base,
    report: [
      ...base.report,
      {
        id: 's-drivers-model',
        title: '（一）多元线性回归与驱动模型',
        body: '旧模板草稿。',
        source: '',
        blocks: [{ id: 'blk-reg-1', kind: 'formula', text: 'Y = \\beta_0 + \\beta_1 X', evidenceId: '', valueColumn: 0 }],
      },
      { id: 's-appendix-1', title: '附录一 调查问卷', body: '问卷全文。', source: '' },
    ],
  };
  assert.ok(populatedBase.report.length > 6, 'Precondition: input report already has > 6 sections');
  // Valid minimal 1x1 PNG base64 placeholder is not required when illustrations are stripped; verify filtering logic
  const withMockArt = {
    ...populatedBase,
    illustrations: [
      {
        schema: 'SectionIllustration/v1',
        id: 'ill-summary-card-ch1',
        resultId: 'res-1',
        mime: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        widthPx: 1024,
        heightPx: 768,
        note: '第一章核心要点卡',
      },
    ],
  };
  const updated = applyPolymorphicTopologyToReport(withMockArt, plan);
  assert.equal(updated.illustrations, undefined, 'Decorative summary cards must be stripped when banned');
  assert.ok(updated.report.length > 10);
  const appliedChapters = updated.report.filter(s => reportHeadingLevel(s.title) === 1);
  assert.equal(appliedChapters.length, plan.chapterCount, 'Polymorphic chapter topology must be applied even when report.length > 6');
  assert.ok(
    updated.report.some(s => (s.blocks ?? []).some(b => b.id === 'blk-reg-1')),
    'Attached evidence blocks must migrate cleanly onto matching polymorphic sections',
  );
  assert.ok(
    updated.report.some(s => s.id === 's-appendix-1'),
    'Existing appendices must be preserved after references',
  );
  const parsed = parseEditorContent(updated);
  assert.equal(parsed.accent, plan.accent);
});

test('[40/56] main-volume page budget strictly locks <= 65 pages across all 6 / 7 / 8 chapter topologies', () => {
  for (const chCount of [6, 7, 8]) {
    for (const absMode of ['single_page_960', 'double_page_1680']) {
      const topo = compileCustomChapterTopology({
        topic: TOPIC_SZ_MARATHON,
        chapterCount: chCount,
        abstractBudgetMode: absMode,
      });
      assert.equal(topo.pageBudget.hardCeilingPages, 65);
      const maxCombined = topo.pageBudget.frontmatterPages[1] + topo.pageBudget.bodyPagesRange[1];
      assert.ok(maxCombined <= 64, `Combined max pages ${maxCombined} must leave margin below 65-page ceiling`);
    }
  }
});

test('[41/56] abstract character window switches cleanly between single_page_960 and double_page_1680', () => {
  const singleTopo = compileCustomChapterTopology({
    topic: TOPIC_HZ_ELDER,
    abstractBudgetMode: 'single_page_960',
  });
  const doubleTopo = compileCustomChapterTopology({
    topic: TOPIC_HZ_ELDER,
    abstractBudgetMode: 'double_page_1680',
  });
  assert.deepEqual(singleTopo.abstractCharWindow, [900, 1020]);
  assert.deepEqual(doubleTopo.abstractCharWindow, [1500, 1850]);
});

test('[42/56] every non-final chapter includes a non-mechanical statistical suspense bridge', () => {
  const topo = compileCustomChapterTopology({ topic: TOPIC_WH_AI, chapterCount: 8 });
  topo.chapters.slice(0, -1).forEach(ch => {
    assert.ok(ch.closingSuspenseBridge.length >= 25);
    assert.equal(MECHANICAL_BRIDGE_RE.test(ch.closingSuspenseBridge), false);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(ch.closingSuspenseBridge), false);
  });
  assert.equal(topo.chapters.at(-1).closingSuspenseBridge, '');
});

test('[43/56] signatureModels stays lean (<= 5 models) and uses canonical domain-signature-models.ts IDs', () => {
  const validIds = new Set([
    'cronbach_efa_cfa',
    'ram_sem_mediation',
    'firth_penalized_logit',
    'kmeans_exogenous_profile',
    'van_westendorp_psm',
    'subsidy_break_even',
    'conjoint_wtp',
    'two_part_hurdle_spend',
    'shapley_derived_ipa',
    'qfd_house_of_quality',
    'kano_better_worse',
    'fsqca_necessary_bottleneck',
    'ism_micmac_hierarchy',
    'online_offline_triangulation',
  ]);
  for (const t of [TOPIC_HZ_ELDER, TOPIC_WH_AI, TOPIC_SZ_MARATHON]) {
    const plan = selectAntiCollidingStudyPlan(t);
    assert.ok(plan.signatureModels.length >= 3 && plan.signatureModels.length <= 5);
    for (const m of plan.signatureModels) {
      assert.ok(validIds.has(m), `Unexpected signature model ID: ${m}`);
    }
  }
});

test('[44/56] formatStudyPlanPromptDirective emits clean, bracket-free, causal-restraint Chinese guidance', () => {
  const plan = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER);
  const directive = formatStudyPlanPromptDirective(plan);
  assert.ok(directive.includes('研究母型锁定：M2'));
  assert.ok(directive.includes('科学剧情核：'));
  assert.ok(directive.includes('<= 65 页'));
  assert.ok(directive.includes('严禁生成圆角口号式章节总结卡片'));
  assert.equal(FORBIDDEN_BRACKETS_RE.test(directive), false);
  assert.equal(PRIVATE_JARGON_RE.test(directive), false);
  assert.equal(STRONG_CAUSAL_RE.test(directive), false);
});

test('[45/56] renumberHeadings confirms compiled topology headings are canonically numbered on first pass', () => {
  for (const chCount of [6, 7, 8]) {
    const topo = compileCustomChapterTopology({ topic: TOPIC_HZ_ELDER, chapterCount: chCount });
    const renumbered = renumberHeadings(topo.sections);
    assert.equal(renumbered.changed, 0);
  }
});

// ============================================================================
// Section E: Hamming Repulsion & DPP Anti-Collision Engine (46–56)
// ============================================================================

test('[46/56] encodeStudyFingerprint and parseStudyFingerprint round-trip all 9 structural dimensions', () => {
  const plan = selectAntiCollidingStudyPlan(TOPIC_WH_AI);
  const fp = encodeStudyFingerprint(plan);
  const parsedFromStr = parseStudyFingerprint(fp);
  const parsedFromObj = parseStudyFingerprint({ structureFingerprint: fp });
  assert.deepEqual(parsedFromStr, parsedFromObj);
  assert.equal(parsedFromStr.archetype, plan.archetype);
  assert.equal(parsedFromStr.plotKernel, plan.plotKernel);
  assert.equal(parsedFromStr.chapterCount, `ch${plan.chapterCount}`);
  assert.equal(parsedFromStr.latentShape, `L${plan.latentBlockSizes.join('-')}`);
  assert.equal(parsedFromStr.likertPoints, `pt${plan.likertPoints}`);
});

test('[47/56] computeFingerprintHammingDistance obeys identity, symmetry, and [0, 1] metric bounds', () => {
  const p1 = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER);
  const p2 = selectAntiCollidingStudyPlan(TOPIC_SZ_MARATHON);
  assert.equal(computeFingerprintHammingDistance(p1, p1), 0);
  const d12 = computeFingerprintHammingDistance(p1, p2);
  const d21 = computeFingerprintHammingDistance(p2, p1);
  assert.equal(d12, d21);
  assert.ok(d12 > 0.4 && d12 <= 1);
});

test('[48/56] computeDppSetDiversityScore penalizes clones near 0 and rewards diverse sets near 1', () => {
  const p1 = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER);
  const p2 = selectAntiCollidingStudyPlan(TOPIC_WH_AI, [p1]);
  const p3 = selectAntiCollidingStudyPlan(TOPIC_SZ_MARATHON, [p1, p2]);

  assert.equal(computeDppSetDiversityScore([p1]), 1);
  const cloneScore = computeDppSetDiversityScore([p1, p1]);
  const diverseScore = computeDppSetDiversityScore([p1, p2, p3]);
  assert.ok(cloneScore < 1e-6, `Expected near-zero DPP determinant on identical clones, got ${cloneScore}`);
  assert.ok(diverseScore > 0.85, `Expected high DPP determinant on diverse triad, got ${diverseScore}`);
});

test('[49/56] Same-University 6-Team Same-Topic Stress Test achieves 6/6 unique plot kernels & high Hamming distance', () => {
  const existing = [];
  const plans = [];
  for (let team = 0; team < 6; team++) {
    const plan = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER, existing);
    existing.push(plan.structureFingerprint);
    plans.push(plan);
  }

  const uniqueFingerprints = new Set(plans.map(p => p.structureFingerprint));
  const uniqueKernels = new Set(plans.map(p => p.plotKernel));
  const uniqueChapterCounts = new Set(plans.map(p => p.chapterCount));
  const uniqueLatentShapes = new Set(plans.map(p => p.latentBlockSizes.join('-')));

  assert.equal(uniqueFingerprints.size, 6, 'All 6 teams on identical topic must get unique fingerprints');
  assert.equal(uniqueKernels.size, 6, 'All 6 teams on identical topic must span all 6 plot kernels');
  assert.deepEqual([...uniqueChapterCounts].sort(), [6, 7, 8], 'Teams must span 6, 7, and 8 chapter topologies');
  assert.ok(uniqueLatentShapes.size >= 4, 'Teams must get diverse uneven latent item shapes');

  for (let i = 0; i < plans.length; i++) {
    for (let j = i + 1; j < plans.length; j++) {
      const dist = computeFingerprintHammingDistance(plans[i], plans[j]);
      assert.ok(dist >= 0.4, `Pair (${i}, ${j}) Hamming distance ${dist} below anti-collision floor 0.40`);
    }
  }
  assert.ok(computeDppSetDiversityScore(existing) > 0.55);
});

test('[50/56] Cross-Topic 6-Archetype Regional Cohort Test routes 6 distinct archetypes with high DPP diversity', () => {
  const cohortTopics = [
    '上海市现制无糖茶饮单品购买意愿与复购漏斗调查研究',
    TOPIC_HZ_ELDER,
    '成都市地标农品农户合作社与门店冷链履约双边供需对撞研究',
    TOPIC_SZ_MARATHON,
    TOPIC_WH_AI,
    '北京市青年灵活就业网络舆情热搜极化与评论区幸存者偏差调查研究',
  ];
  const fps = [];
  const archetypes = [];
  for (const t of cohortTopics) {
    const plan = selectAntiCollidingStudyPlan(t, fps);
    fps.push(plan.structureFingerprint);
    archetypes.push(plan.archetype);
  }
  assert.equal(new Set(archetypes).size, 6, '6 domain-distinct topics must cover all 6 archetypes M1..M6');
  assert.ok(computeDppSetDiversityScore(fps) > 0.65);
});

test('[51/56] Three Flagship Competition Packs (Hangzhou Elder / Wuhan AI / Suzhou Marathon) lock zero-collision triad', () => {
  const p1 = selectAntiCollidingStudyPlan(TOPIC_HZ_ELDER, []);
  const p2 = selectAntiCollidingStudyPlan(TOPIC_WH_AI, [p1]);
  const p3 = selectAntiCollidingStudyPlan(TOPIC_SZ_MARATHON, [p1, p2]);

  assert.equal(p1.archetype, 'M2_policy_public_service');
  assert.equal(p2.archetype, 'M5_digital_ai_retention');
  assert.equal(p3.archetype, 'M4_spatial_tourism');

  assert.equal(new Set([p1.plotKernel, p2.plotKernel, p3.plotKernel]).size, 3);
  assert.equal(new Set([p1.chapterCount, p2.chapterCount, p3.chapterCount]).size, 3);
  assert.ok(p1.signatureModels.includes('van_westendorp_psm'));
  assert.ok(p2.signatureModels.includes('conjoint_wtp'));
  assert.ok(p3.signatureModels.includes('two_part_hurdle_spend'));

  for (const p of [p1, p2, p3]) {
    assert.equal(p.schema, STUDY_PLAN_DSL_SCHEMA);
    const q = compilePolymorphicQuestionnaire(p);
    assert.equal(q.blockerCount, 0);
  }
});

test('[52/56] deterministic reproducibility: identical inputs yield identical StudyPlanDSL, Questionnaire & Topology', () => {
  const a = selectAntiCollidingStudyPlan(TOPIC_WH_AI, ['M2_policy_public_service|supply_demand_mismatch|ch7|L3-4-3|pt5|mod:kano_pairs|att:directed_choice|pal:ink_jade_civic|abs:single_page_960']);
  const b = selectAntiCollidingStudyPlan(TOPIC_WH_AI, ['M2_policy_public_service|supply_demand_mismatch|ch7|L3-4-3|pt5|mod:kano_pairs|att:directed_choice|pal:ink_jade_civic|abs:single_page_960']);
  assert.deepEqual(a, b);
  assert.deepEqual(compilePolymorphicQuestionnaire(a), compilePolymorphicQuestionnaire(b));
  assert.deepEqual(compileCustomChapterTopology(a), compileCustomChapterTopology(b));
  assert.equal(hashStudySeed(TOPIC_WH_AI), hashStudySeed(TOPIC_WH_AI));
});

test('[53/56] explicit StudyTopicInput overrides are honored cleanly without breaking schema contracts', () => {
  const plan = selectAntiCollidingStudyPlan({
    topic: TOPIC_HZ_ELDER,
    chapterCount: 8,
    likertPoints: 7,
    attentionCheckMode: 'reverse_pair',
    optionalModules: ['van_westendorp_psm'],
    targetQuestionCount: 28,
    banDecorativeSummaryCards: false,
  });
  assert.equal(plan.chapterCount, 8);
  assert.equal(plan.likertPoints, 7);
  assert.equal(plan.attentionCheckMode, 'reverse_pair');
  assert.equal(plan.banDecorativeSummaryCards, false);
  const q = compilePolymorphicQuestionnaire(plan);
  assert.equal(q.totalQuestions, 28);
  assert.ok(Object.keys(OPTIONAL_SURVEY_MODULES).includes('van_westendorp_psm'));
});

test('[54/56] adversarial dirty topic input leaves zero forbidden brackets/jargon across all compiled artifacts', () => {
  const dirtyTopic = '【武汉市】「智能医疗大模型」提示词ReAct有向图算子沙盒Pydantic采纳边界研究';
  const plan = selectAntiCollidingStudyPlan(dirtyTopic);
  const q = compilePolymorphicQuestionnaire(plan);
  const topo = compileCustomChapterTopology(plan);
  const directive = formatStudyPlanPromptDirective(plan, topo);

  for (const blob of [JSON.stringify(plan), JSON.stringify(q.questionnaire), JSON.stringify(topo), directive]) {
    assert.equal(FORBIDDEN_BRACKETS_RE.test(blob), false);
    assert.equal(PRIVATE_JARGON_RE.test(blob), false);
    assert.equal(FORBIDDEN_AI_TERMS_RE.test(blob), false);
  }
});

test('[55/56] formatted Questionnaire JSON stays strictly under @evix/shared 300 KB DESIGN_LIMITS ceiling', () => {
  const maxPlan = selectAntiCollidingStudyPlan({
    topic: TOPIC_SZ_MARATHON,
    targetQuestionCount: 38,
    optionalModules: ['dce_conjoint', 'expenditure_breakdown'],
  });
  const compiled = compilePolymorphicQuestionnaire(maxPlan);
  const bytes = new TextEncoder().encode(JSON.stringify(compiled.questionnaire, null, 2)).length;
  assert.ok(bytes < 80_000 && bytes < DESIGN_LIMITS.bytes, `Questionnaire JSON ${bytes} B must stay compact`);
});

test('[56/56] CI-FE-61 self-inventory confirms >= 45 runtime test blocks (56) and zero skip/todo markers', () => {
  const src = fs.readFileSync(THIS_FILE, 'utf8');
  const testCount = (src.match(/^test\(\s*'\[\d+\/56\]/gmu) || []).length;
  assert.ok(testCount >= 45, `Expected >= 45 tests in CI-FE-61, found ${testCount}`);
  assert.equal(testCount, 56);
  assert.equal(/\btest\.(?:skip|todo)\s*\(/u.test(src), false);
});
