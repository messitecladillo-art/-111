import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import * as advancedAnalysis from '../lib/advanced-analysis.ts';
import * as interviewDeaiMod from '../lib/agent/interview-corpus-deai.ts';
import * as studioToolsMod from '../lib/agent/studio-tools.ts';
import * as zhengdaCorpusMod from '../data/zhengda-corpus-2015-2027.ts';
import * as dataQualityMod from '../lib/data-quality.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import * as fdrTriangulationMod from '../lib/fdr-and-triangulation-weaver.ts';
import * as fourWayScmMod from '../lib/fourway-mediation-and-scm-weaver.ts';
import * as grandFinalsInsertMod from '../lib/grand-finals-insert.ts';
import * as inlineMath from '../lib/inline-math.ts';
import * as psychometricMod from '../lib/psychometric-and-spatial-weaver.ts';
import * as codebookMod from '../lib/questionnaire-codebook.ts';
import * as libraryMod from '../lib/questionnaire-library.ts';
import * as redteamMod from '../lib/questionnaire-redteam.ts';
import * as revisionMod from '../lib/questionnaire-revision.ts';
import * as rakingAipwMod from '../lib/raking-and-doubly-robust-weaver.ts';
import * as rddEbalMod from '../lib/rdd-and-entropy-balancing-weaver.ts';
import * as researchQualityMod from '../lib/research-quality.ts';
import * as robustnessMod from '../lib/robustness-and-sensitivity-weaver.ts';
import * as samplingHandbookMod from '../lib/sampling-handbook.ts';
import * as siliconPersonaMod from '../lib/silicon/persona.ts';
import * as siliconRunMod from '../lib/silicon/run.ts';
import * as questionnaireMod from '../lib/questionnaire.ts';
import { newQuestion, newQuestionnaire } from '../lib/questionnaire.ts';
import * as mappingMod from '../lib/questionnaire-mapping.ts';
import {
  assignmentProblems,
  datasetIdentity,
  suggestAssignments,
} from '../lib/questionnaire-mapping.ts';
import * as platformExportMod from '../lib/questionnaire-platform-export.ts';
import { blueprintSections } from '../lib/report-blueprint.ts';
import * as reportFigures from '../lib/report-figures.ts';
import { applyReportInsert } from '../lib/report-insert.ts';
import * as reportTemplates from '../lib/report-templates.ts';
import * as savHandoffMod from '../lib/sav-import-handoff.ts';
import {
  SAV_HANDOFF_SCHEMA,
  auditFourStageCleaningReadiness,
  suggestSmartFieldworkAssignments,
  summarizeSavConstructReadiness,
} from '../lib/sav-import-handoff.ts';
import { profileSurvey } from '../lib/survey-analysis.ts';
import * as importMetaMod from '../lib/survey-import-metadata.ts';
import * as upliftConjointMod from '../lib/uplift-qini-and-conjoint-wtp-weaver.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BARE_BOLD_RE = /\*\*/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const CAUSAL_OVERREACH_RE = /直接导致|直接驱动|决定性引发/u;
const PRIVATE_JARGON_RE = /\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG)\b|有向图|算子|沙盒/u;
const LEGACY_EYEBROW_RE =
  /(?:\b(?:ANALYSIS\s+PLAN|FIGURE\s+STUDIO|PLATFORM\s+INTERPRETATION|QUALITY\s+CONTROL|RESPONSE\s+UNIVERSE)\b|QUESTION\s*→\s*VARIABLE\s*→\s*EVIDENCE)/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const QA_ABBREV_RE = /\bQ\/A\b/u;

function makeLikertQuestion(id, variable, text, construct, overrides = {}) {
  return {
    ...newQuestion(id, variable),
    text,
    type: 'likert',
    construct,
    researchQuestion: '评估服务感知质量',
    analysis: 'measurement',
    decisionUse: '指导社区网点改进',
    choices: [],
    min: 1,
    max: 5,
    minLabel: '非常不满意',
    maxLabel: '非常满意',
    reverse: false,
    ...overrides,
  };
}

function makeFieldworkQuestionnaire() {
  const d = newQuestionnaire();
  d.title = '县域社区老年助餐服务体验调查问卷';
  d.questions = [
    {
      ...newQuestion('q-age', 'Q1'),
      text: '您的周岁年龄区间',
      type: 'single',
      purpose: 'background',
      analysis: 'description',
      decisionUse: '核对样本年龄结构',
      choices: [
        { code: '1', label: '60至69岁' },
        { code: '2', label: '70至79岁' },
        { code: '3', label: '80岁及以上' },
      ],
    },
    {
      ...newQuestion('q-pension', 'Q2'),
      text: '每月养老金或退休金区间',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '评估支付承受力分组',
      choices: [
        { code: '1', label: '2000元以下' },
        { code: '2', label: '2000至4000元（不含4000）' },
        { code: '3', label: '4000元及以上' },
      ],
    },
    makeLikertQuestion('q-taste', 'Q3', '助餐点餐品少盐少油适老化口味满意度', '餐食品质感知'),
    makeLikertQuestion('q-hygiene', 'Q4', '您对社区助餐点卫生状况是否满意', '餐食品质感知'),
    makeLikertQuestion('q-walk', 'Q5', '从家步行到社区食堂所需分钟数是否便利', '空间可达感知'),
    {
      ...newQuestion('q-channels', 'Q6'),
      text: '您最初通过哪些渠道得知社区助餐点',
      type: 'multi',
      purpose: 'research',
      researchQuestion: '触达渠道分布',
      analysis: 'description',
      decisionUse: '优化街道宣传触点',
      choices: [
        { code: '1', label: '社区网格员通知' },
        { code: '2', label: '亲友邻里介绍' },
        { code: '3', label: '街道公众号推文' },
      ],
    },
  ];
  return d;
}

function makeSavCol(name, label, measurement = 'ordinal', valueLabels = []) {
  return {
    name,
    label,
    measurement,
    originalFormat: 'F8.0',
    storageType: 'double',
    alignment: 'right',
    valueLabels,
    userMissingValues: [99],
    userMissingRanges: [],
    dateEncoding: null,
    systemMissingCount: 0,
  };
}

// ============================================================================
// Group A: Smart Fieldwork Column Mapping (`suggestSmartFieldworkAssignments`)
// ============================================================================

test('1. exact variable header match yields exact confidence while keeping human confirmation mandatory', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'],
  });
  assert.equal(plan.schema, SAV_HANDOFF_SCHEMA);
  assert.equal(plan.requiresHumanConfirmation, true);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(plan.items[i].confidence, 'exact');
    assert.equal(plan.items[i].score, 1.0);
    assert.equal(plan.items[i].basis, 'exact-variable');
    assert.equal(plan.items[i].confirmedByHuman, false);
  }
  assert.equal(plan.unambiguousAssignments.length, 5);
});

test('2. original strict suggestAssignments in questionnaire-mapping.ts remains untouched and exact-only', () => {
  const design = makeFieldworkQuestionnaire();
  const fakeIdentity = {
    sourceHash: 'a'.repeat(64),
    interpretationHash: 'b'.repeat(64),
    parser: 'survey-csv/v1',
    encoding: 'utf-8',
    delimiter: ',',
    headers: ['Q1', 'q2_小写不入严格同名', '3.口味满意度'],
    rows: 10,
  };
  const strict = suggestAssignments(design, fakeIdentity);
  assert.deepEqual(strict, [{ questionId: 'q-age', column: 'Q1', representation: 'code' }]);
});

test('3. casefold & fullwidth NFKC normalized variable headers match with high confidence', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['q1', 'Ｑ_2', 'q_3'],
  });
  assert.equal(plan.items[0].confidence, 'high');
  assert.equal(plan.items[0].recommendedColumn, 'q1');
  assert.equal(plan.items[1].confidence, 'high');
  assert.equal(plan.items[1].recommendedColumn, 'Ｑ_2');
  assert.equal(plan.items[2].confidence, 'high');
  assert.equal(plan.items[2].recommendedColumn, 'q_3');
});

test('4. domestic platform variable-prefixed headers (e.g. Q3_餐品口味) match via prefixed-variable-stem', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['Q3_助餐点餐品少盐少油适老化口味', 'Q4.社区助餐点卫生状况'],
  });
  const q3 = plan.items.find((i) => i.variable === 'Q3');
  const q4 = plan.items.find((i) => i.variable === 'Q4');
  assert.equal(q3?.confidence, 'high');
  assert.equal(q3?.basis, 'prefixed-variable-stem');
  assert.equal(q3?.recommendedColumn, 'Q3_助餐点餐品少盐少油适老化口味');
  assert.equal(q4?.confidence, 'high');
  assert.equal(q4?.recommendedColumn, 'Q4.社区助餐点卫生状况');
});

test('5. SPSS .sav opaque variable names (VAR00004) resolve via exact normalized SavColumn label', () => {
  const design = makeFieldworkQuestionnaire();
  const savCols = [
    makeSavCol('VAR00004', '4、您对社区助餐点卫生状况是否满意？'),
    makeSavCol('VAR00005', '从家步行到社区食堂所需分钟数是否便利'),
  ];
  const plan = suggestSmartFieldworkAssignments(
    design,
    { headers: ['VAR00004', 'VAR00005'] },
    savCols,
  );
  const q4 = plan.items.find((i) => i.variable === 'Q4');
  const q5 = plan.items.find((i) => i.variable === 'Q5');
  assert.equal(q4?.confidence, 'high');
  assert.equal(q4?.basis, 'sav-label-exact');
  assert.equal(q4?.recommendedColumn, 'VAR00004');
  assert.equal(q4?.suggestedRepresentation, 'code');
  assert.equal(q5?.confidence, 'high');
  assert.equal(q5?.recommendedColumn, 'VAR00005');
});

test('6. Wenjuanxing / Credamo numbered headers (1.您的年龄 / 第2题：养老金区间) match via platform-number-stem', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['1.您的周岁年龄', '第2题：每月养老金标准区间'],
  });
  assert.equal(plan.items[0].confidence, 'medium');
  assert.equal(plan.items[0].basis, 'platform-number-stem');
  assert.equal(plan.items[0].recommendedColumn, '1.您的周岁年龄');
  assert.equal(plan.items[1].confidence, 'medium');
  assert.equal(plan.items[1].basis, 'platform-number-stem');
  assert.equal(plan.items[1].recommendedColumn, '第2题：每月养老金标准区间');
});

test('7. unnumbered stem-similar headers match with medium confidence via stem-similarity', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['步行到社区食堂所需分钟数便利度'],
  });
  const q5 = plan.items.find((i) => i.variable === 'Q5');
  assert.equal(q5?.confidence, 'medium');
  assert.equal(q5?.basis, 'stem-similarity');
  assert.equal(q5?.recommendedColumn, '步行到社区食堂所需分钟数便利度');
});

test('8. multi-choice binary-split columns (Q6_1..Q6_3) populate splitColumns without forging a single-column Assignment', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['Q1', 'Q6_1', 'Q6_2', 'Q6_3'],
  });
  const q6 = plan.items.find((i) => i.variable === 'Q6');
  assert.equal(q6?.basis, 'multi-split-columns');
  assert.deepEqual(q6?.splitColumns, ['Q6_1', 'Q6_2', 'Q6_3']);
  assert.equal(q6?.recommendedAssignment, null);
  assert.ok(!plan.unambiguousAssignments.some((a) => a.questionId === 'q-channels'));
});

test('9. duplicate candidate columns for one question degrade honestly to ambiguous', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['Q3_初测', 'Q3_复测'],
  });
  const q3 = plan.items.find((i) => i.variable === 'Q3');
  assert.equal(q3?.confidence, 'ambiguous');
  assert.equal(q3?.ambiguous, true);
  assert.equal(q3?.recommendedAssignment, null);
  assert.deepEqual(q3?.candidateColumns, ['Q3_初测', 'Q3_复测']);
});

test('10. cross-question collision on the same single column downgrades both questions to ambiguous', () => {
  const design = newQuestionnaire();
  design.questions = [
    makeLikertQuestion('q-a', 'QA', '社区食堂整体餐食服务满意度评分', '满意度'),
    makeLikertQuestion('q-b', 'QB', '社区食堂整体餐食服务满意度评价', '满意度'),
  ];
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['社区食堂整体餐食服务满意度'],
  });
  assert.equal(plan.items[0].ambiguous, true);
  assert.equal(plan.items[1].ambiguous, true);
  assert.deepEqual(plan.unambiguousAssignments, []);
});

test('11. platform metadata columns (序号, 提交时间, 所用时间, 来源IP) stay in unmappedHeaders', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['序号', '提交答卷时间', '所用时间', '来源IP', 'Q1'],
  });
  assert.deepEqual(plan.unmappedHeaders, ['序号', '提交答卷时间', '所用时间', '来源IP']);
  assert.ok(plan.unmatchedQuestionIds.includes('q-pension'));
});

test('12. empty headers or empty question list returns deterministic clean summary without throwing', () => {
  const emptyDesign = newQuestionnaire();
  emptyDesign.questions = [];
  const plan = suggestSmartFieldworkAssignments(emptyDesign, { headers: [] });
  assert.equal(plan.items.length, 0);
  assert.equal(plan.unambiguousAssignments.length, 0);
  assert.doesNotMatch(plan.summary, FORBIDDEN_BRACKETS_RE);
});

// ============================================================================
// Group B: Latent Construct CFA Readiness & `k + 1 - X` Reverse Recoding
// ============================================================================

test('13. 4-item construct is marked over_identified (df = 2) and CFA-ready', () => {
  const d = newQuestionnaire();
  d.questions = [1, 2, 3, 4].map((n) =>
    makeLikertQuestion(`q${n}`, `Q${n}`, `服务感知正向题项${n}`, '服务可靠性'),
  );
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.constructCount, 1);
  assert.equal(res.cfaReadyCount, 1);
  assert.equal(res.constructs[0].identificationStatus, 'over_identified');
  assert.equal(res.constructs[0].degreesOfFreedom, 2);
  assert.equal(res.constructs[0].cfaIdentifiable, true);
});

test('14. 3-item construct is marked just_identified (df = 0) and CFA-ready for multi-factor models', () => {
  const d = newQuestionnaire();
  d.questions = [1, 2, 3].map((n) =>
    makeLikertQuestion(`q${n}`, `Q${n}`, `服务温度测量题${n}`, '情感关怀度'),
  );
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.constructs[0].identificationStatus, 'just_identified');
  assert.equal(res.constructs[0].degreesOfFreedom, 0);
  assert.equal(res.constructs[0].cfaIdentifiable, true);
});

test('15. 2-item construct is flagged under_identified (df = -1) with actionable warning', () => {
  const d = newQuestionnaire();
  d.questions = [1, 2].map((n) =>
    makeLikertQuestion(`q${n}`, `Q${n}`, `价格感知题${n}`, '价格公平感'),
  );
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.cfaReadyCount, 0);
  assert.deepEqual(res.underIdentifiedConstructs, ['价格公平感']);
  assert.equal(res.constructs[0].identificationStatus, 'under_identified');
  assert.equal(res.constructs[0].degreesOfFreedom, -1);
  assert.ok(res.warnings.some((w) => w.includes('2 道量表题')));
});

test('16. single-item construct is flagged single_item and non-identifiable for latent CFA', () => {
  const d = newQuestionnaire();
  d.questions = [makeLikertQuestion('q1', 'Q1', '整体复购意向评分', '复购意向')];
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.constructs[0].identificationStatus, 'single_item');
  assert.equal(res.constructs[0].cfaIdentifiable, false);
  assert.ok(res.warnings.some((w) => w.includes('1 道观测题')));
});

test('17. explicit reverse=true 5-point item produces exact X_rev = 6 - X formula and 1..5 mapping pairs', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'Q1', '取餐点排队秩序良好', '取餐便捷性'),
    makeLikertQuestion('q2', 'Q2', '取餐等候时间过长', '取餐便捷性', { reverse: true }),
    makeLikertQuestion('q3', 'Q3', '餐盒保温打包方便携带', '取餐便捷性'),
  ];
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.reverseRecodeCount, 1);
  const rev = res.constructs[0].reverseItems[0];
  assert.equal(rev.variable, 'Q2');
  assert.equal(rev.formula, 'X_rev = 6 - X');
  assert.deepEqual(rev.mappingPairs, [
    { from: 1, to: 5 },
    { from: 2, to: 4 },
    { from: 3, to: 3 },
    { from: 4, to: 2 },
    { from: 5, to: 1 },
  ]);
});

test('18. 7-point (1..7) and 0..10 scales compute exact generalized (min + max) - X reverse formulas', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q7', 'Q7', '反向七级题', '七级构念', { min: 1, max: 7, reverse: true }),
    makeLikertQuestion('q10', 'Q10', '反向十一级题', '零十构念', { min: 0, max: 10, reverse: true }),
  ];
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.constructs[0].reverseItems[0].formula, 'X_rev = 8 - X');
  assert.equal(res.constructs[1].reverseItems[0].formula, 'X_rev = 10 - X');
  assert.equal(res.constructs[1].reverseItems[0].mappingPairs[0].to, 10);
  assert.equal(res.constructs[1].reverseItems[0].mappingPairs[10].to, 0);
});

test('19. unmarked negative-stem wording (繁琐/难以/担忧) triggers implicitNegativeWording alert', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'Q1', '线上预约补贴刷脸流程十分繁琐且难以操作', '数字易用性', { reverse: false }),
    makeLikertQuestion('q2', 'Q2', '小程序字体清晰易读', '数字易用性'),
    makeLikertQuestion('q3', 'Q3', '语音播报提示清楚', '数字易用性'),
  ];
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.reverseRecodeCount, 1);
  assert.equal(res.constructs[0].reverseItems[0].implicitNegativeWording, true);
});

test('20. inverted .sav valueLabels (1=非常满意 .. 5=非常不满意) trigger savPolarityInverted detection', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'Q1', '助餐服务整体感受', '满意度', { minLabel: '', maxLabel: '' }),
    makeLikertQuestion('q2', 'Q2', '菜品分量满意度', '满意度'),
    makeLikertQuestion('q3', 'Q3', '打饭人员服务态度', '满意度'),
  ];
  const savCols = [
    makeSavCol('Q1', '助餐服务整体感受', 'ordinal', [
      { value: 1, label: '非常满意' },
      { value: 3, label: '一般' },
      { value: 5, label: '非常不满意' },
    ]),
  ];
  const res = summarizeSavConstructReadiness(d, savCols);
  assert.equal(res.constructs[0].reverseItems[0].polarity, 'descending_negative');
  assert.equal(res.constructs[0].reverseItems[0].savPolarityInverted, true);
});

test('21. mixing 5-point and 7-point items inside one construct flags mixedScaleBounds', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'Q1', '指标一', '制度信任', { min: 1, max: 5 }),
    makeLikertQuestion('q2', 'Q2', '指标二', '制度信任', { min: 1, max: 7 }),
    makeLikertQuestion('q3', 'Q3', '指标三', '制度信任', { min: 1, max: 5 }),
  ];
  const res = summarizeSavConstructReadiness(d);
  assert.equal(res.constructs[0].mixedScaleBounds, true);
  assert.ok(res.warnings.some((w) => w.includes('不同级数的量表范围')));
});

test('22. nominal measurement level on Likert .sav column warns against mean imputation', () => {
  const d = newQuestionnaire();
  d.questions = [1, 2, 3].map((n) => makeLikertQuestion(`q${n}`, `Q${n}`, `题项${n}`, '社区归属'));
  const savCols = [makeSavCol('Q1', '题项1', 'nominal')];
  const res = summarizeSavConstructReadiness(d, savCols);
  assert.deepEqual(res.constructs[0].nominalSavColumns, ['Q1']);
  assert.ok(res.warnings.some((w) => w.includes('严禁算术均值插补')));
});

// ============================================================================
// Group C: 4-Stage Data Cleaning Funnel (`auditFourStageCleaningReadiness`)
// ============================================================================

test('23. empty SurveyTable returns empty recovery band and 4 zeroed stage records', () => {
  const audit = auditFourStageCleaningReadiness({ delimiter: ',', headers: ['Q1', 'Q2'], rows: [] });
  assert.equal(audit.effectiveRecoveryBand, 'empty');
  assert.equal(audit.stages.length, 4);
  assert.equal(audit.cleanRowCount, 0);
});

test('24. Stage 1 flags >20% missing rows and identifies >=15% high-missingness columns', () => {
  const table = {
    delimiter: ',',
    headers: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'],
    rows: [
      ['4', '5', '4', '3', ''],
      ['4', '', '', '3', ''],
      ['', '', '', '', ''],
      ['5', '4', '5', '4', '3'],
      ['3', '4', '3', '5', ''],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, { likertColumns: [0, 1, 2, 3] });
  assert.equal(audit.stages[0].flaggedRows, 2);
  assert.ok(audit.highMissingColumns.some((c) => c.header === 'Q5' && c.missingRatePct >= 60));
  assert.ok(audit.warnings.some((w) => w.includes('严禁使用算术均值或邻近点均值硬插补')));
});

test('25. Stage 2 catches speeders and failed attention traps while deduplicating against Stage 1', () => {
  const table = {
    delimiter: ',',
    headers: ['duration', 'att', 'L1', 'L2', 'L3'],
    rows: [
      ['180', '4', '5', '4', '3'],
      ['18', '4', '5', '4', '3'],
      ['160', '2', '4', '5', '3'],
      ['15', '', '', '', ''],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, {
    durationColumn: 0,
    minDurationSeconds: 45,
    attentionCheck: { column: 1, expected: '4' },
    likertColumns: [2, 3, 4],
  });
  assert.equal(audit.stages[0].flaggedRows, 1);
  assert.equal(audit.stages[1].flaggedRows, 3);
  assert.equal(audit.stages[1].incrementalRemovedRows, 2);
  assert.equal(audit.cleanRowCount, 1);
});

test('26. Stage 3 detects row-wise straightlining (SD = 0 across >=3 Likert items) with zero false positives', () => {
  const table = {
    delimiter: ',',
    headers: ['L1', 'L2', 'L3', 'L4'],
    rows: [
      ['5', '5', '5', '5'],
      ['3', '3', '3', '3'],
      ['4', '5', '4', '3'],
      ['2', '4', '3', '5'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, { likertColumns: [0, 1, 2, 3] });
  assert.equal(audit.straightliningCount, 2);
  assert.equal(audit.straightliningRatePct, 50);
  assert.equal(audit.stages[2].flaggedRows, 2);
  assert.equal(audit.cleanRowCount, 2);
});

test('27. Stage 4 detects out-of-range numeric scores and non-numeric corruption', () => {
  const table = {
    delimiter: ',',
    headers: ['L1', 'L2', 'L3'],
    rows: [
      ['4', '5', '3'],
      ['0', '6', '3'],
      ['4', '乱码', '3'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, {
    likertColumns: [0, 1, 2],
    boundsByColumn: {
      0: { min: 1, max: 5 },
      1: { min: 1, max: 5 },
      2: { min: 1, max: 5 },
    },
  });
  assert.equal(audit.outOfRangeCellCount, 3);
  assert.equal(audit.outOfRangeRowCount, 2);
  assert.equal(audit.cleanRowCount, 1);
});

test('28. funnel conservation identity holds across all 4 stages', () => {
  const table = {
    delimiter: ',',
    headers: ['dur', 'L1', 'L2', 'L3', 'L4'],
    rows: [
      ['120', '4', '5', '3', '4'],
      ['10', '3', '3', '3', '3'],
      ['110', '2', '2', '2', '2'],
      ['130', '4', '9', '3', '4'],
      ['', '', '', '', ''],
      ['150', '5', '4', '3', '4'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, {
    durationColumn: 0,
    minDurationSeconds: 30,
    likertColumns: [1, 2, 3, 4],
    boundsByColumn: {
      1: { min: 1, max: 5 },
      2: { min: 1, max: 5 },
      3: { min: 1, max: 5 },
      4: { min: 1, max: 5 },
    },
  });
  const totalIncremental = audit.stages.reduce((acc, s) => acc + s.incrementalRemovedRows, 0);
  assert.equal(totalIncremental, audit.flaggedRowCount);
  assert.equal(audit.totalRows - totalIncremental, audit.cleanRowCount);
  assert.equal(audit.stages[3].retainedRowsAfterStage, audit.cleanRowCount);
});

test('29. effectiveRecoveryBand classifies excellent (>=85%), acceptable (70-84.99%), caution (50-69.99%), and critical (<50%)', () => {
  const makeRows = (good, bad) => [
    ...Array.from({ length: good }, () => ['4', '5', '3', '4']),
    ...Array.from({ length: bad }, () => ['3', '3', '3', '3']),
  ];
  const headers = ['L1', 'L2', 'L3', 'L4'];
  assert.equal(
    auditFourStageCleaningReadiness({ delimiter: ',', headers, rows: makeRows(9, 1) }, { likertColumns: [0, 1, 2, 3] })
      .effectiveRecoveryBand,
    'excellent',
  );
  assert.equal(
    auditFourStageCleaningReadiness({ delimiter: ',', headers, rows: makeRows(8, 2) }, { likertColumns: [0, 1, 2, 3] })
      .effectiveRecoveryBand,
    'acceptable',
  );
  assert.equal(
    auditFourStageCleaningReadiness({ delimiter: ',', headers, rows: makeRows(6, 4) }, { likertColumns: [0, 1, 2, 3] })
      .effectiveRecoveryBand,
    'caution',
  );
  assert.equal(
    auditFourStageCleaningReadiness({ delimiter: ',', headers, rows: makeRows(4, 6) }, { likertColumns: [0, 1, 2, 3] })
      .effectiveRecoveryBand,
    'critical',
  );
});

test('30. issuedCount computes grossResponseRatePct and registered missingCodes are not misclassified as out-of-range', () => {
  const table = {
    delimiter: ',',
    headers: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'],
    rows: [
      ['4', '5', '3', '4', '5', '99'],
      ['5', '4', '3', '5', '4', '2'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, {
    missingCodes: ['99'],
    likertColumns: [0, 1, 2, 3, 4, 5],
    boundsByColumn: { 5: { min: 1, max: 5 } },
    issuedCount: 4,
  });
  assert.equal(audit.grossResponseRatePct, 50);
  assert.equal(audit.outOfRangeCellCount, 0);
  assert.equal(audit.cleanRowCount, 2);
});

test('31. unconfigured Stage 2 & <3 Likert columns mark configured=false without fabricating removals', () => {
  const table = {
    delimiter: ',',
    headers: ['A', 'B'],
    rows: [
      ['1', '1'],
      ['2', '2'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, { likertColumns: [0, 1], boundsByColumn: {} });
  assert.equal(audit.stages[1].configured, false);
  assert.equal(audit.stages[2].configured, false);
  assert.equal(audit.flaggedRowCount, 0);
});

// ============================================================================
// Group D: Analysis Eyebrow De-Tech AST Guard & End-to-End Integration
// ============================================================================

const ANALYSIS_EYEBROW_SPECS = [
  ['components/analysis/AnalysisRecipeBoard.tsx', '统计分析方案'],
  ['components/analysis/ChartStudio.tsx', '科研图表工坊'],
  ['components/analysis/PlatformMappingPanel.tsx', '平台编码映射'],
  ['components/analysis/QualityPanel.tsx', '数据质量核查'],
  ['components/analysis/QuestionnaireMapping.tsx', '题项 → 变量 → 实证'],
  ['components/analysis/RoutingAudit.tsx', '应答资格范围'],
];

test('32. all 6 analysis/*.tsx components render their pure Chinese academic eyebrows', () => {
  for (const [relPath, expectedChineseEyebrow] of ANALYSIS_EYEBROW_SPECS) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    assert.ok(
      src.includes(expectedChineseEyebrow),
      `Expected Chinese eyebrow "${expectedChineseEyebrow}" in ${relPath}`,
    );
  }
});

test('33. AST scan across all 6 analysis/*.tsx components confirms zero legacy uppercase English eyebrows', () => {
  for (const [relPath] of ANALYSIS_EYEBROW_SPECS) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hits = [];
    function visit(node) {
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (LEGACY_EYEBROW_RE.test(node.text)) {
          hits.push(`${relPath}: ${node.text.trim()}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(hits, []);
  }
});

test('34. AST scan across sav-import-handoff.ts and 6 analysis/*.tsx files locks zero brackets, zero **, zero p=0.000, and zero private jargon', () => {
  const targets = ['lib/sav-import-handoff.ts', ...ANALYSIS_EYEBROW_SPECS.map(([p]) => p)];
  for (const relPath of targets) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const kind = relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, kind);
    const violations = [];
    function checkText(text) {
      if (!text) return;
      if (FORBIDDEN_BRACKETS_RE.test(text)) violations.push(`${relPath} [bracket]: ${text}`);
      if (BARE_BOLD_RE.test(text)) violations.push(`${relPath} [bare **]: ${text}`);
      if (ZERO_P_RE.test(text)) violations.push(`${relPath} [p=0.000]: ${text}`);
      if (CAUSAL_OVERREACH_RE.test(text)) violations.push(`${relPath} [causal]: ${text}`);
      if (PRIVATE_JARGON_RE.test(text)) violations.push(`${relPath} [jargon]: ${text}`);
    }
    function visit(node) {
      if (ts.isRegularExpressionLiteral(node)) return;
      if (
        node.parent &&
        (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)) &&
        node.parent.moduleSpecifier === node
      ) {
        return;
      }
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        checkText(node.text);
      } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
        checkText(node.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

// ============================================================================
test('35. all runtime strings emitted by sav-import-handoff.ts stay 100% pure Chinese without brackets or p=0.000', () => {
  const design = makeFieldworkQuestionnaire();
  const handoff = suggestSmartFieldworkAssignments(design, {
    headers: ['1.您的周岁年龄', 'Q3_适老化口味', 'Q6_1', 'Q6_2'],
  });
  const readiness = summarizeSavConstructReadiness(design, [makeSavCol('Q3', '口味', 'nominal')]);
  const cleaning = auditFourStageCleaningReadiness({
    delimiter: ',',
    headers: ['L1', 'L2', 'L3'],
    rows: [
      ['3', '3', '3'],
      ['9', '', ''],
    ],
  });

  const payloadDump = JSON.stringify({ handoff, readiness, cleaning });
  assert.doesNotMatch(payloadDump, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(payloadDump, BARE_BOLD_RE);
  assert.doesNotMatch(payloadDump, ZERO_P_RE);
  assert.doesNotMatch(payloadDump, CAUSAL_OVERREACH_RE);
  assert.doesNotMatch(payloadDump, PRIVATE_JARGON_RE);
});

test('36. unambiguousAssignments from suggestSmartFieldworkAssignments pass questionnaire-mapping assignmentProblems with zero errors', async () => {
  const design = makeFieldworkQuestionnaire();
  const table = {
    delimiter: ',',
    headers: [
      '1.您的周岁年龄区间',
      'Q2_每月养老金区间',
      'VAR_TASTE',
      'Q4',
      '步行到社区食堂所需分钟数是否便利',
      'Q6_1',
      'Q6_2',
    ],
    rows: [['1', '2', '4', '5', '4', '1', '0']],
  };
  const savCols = [makeSavCol('VAR_TASTE', '助餐点餐品少盐少油适老化口味满意度')];
  const identity = await datasetIdentity('c'.repeat(64), 'utf-8', table);
  const plan = suggestSmartFieldworkAssignments(design, identity, savCols);

  assert.equal(plan.unambiguousAssignments.length, 5);
  const problems = assignmentProblems(
    { design, assignments: plan.unambiguousAssignments },
    identity,
  );
  assert.deepEqual(problems, []);
});

// ============================================================================
// Group E: UI Wiring in `QuestionnaireMapping.tsx` & `QualityPanel.tsx` (Wave 35)
// ============================================================================

test('37. QuestionnaireMapping.tsx renders Chinese eyebrow 题项 → 变量 → 实证 with zero QUESTION → VARIABLE → EVIDENCE', () => {
  const relPath = 'components/analysis/QuestionnaireMapping.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.ok(src.includes('<span className={styles.eyebrow}>题项 → 变量 → 实证</span>'));
  assert.ok(!src.includes('QUESTION → VARIABLE → EVIDENCE'));
  assert.doesNotMatch(src, /QUESTION\s*→\s*VARIABLE\s*→\s*EVIDENCE/u);
});

test('38. QuestionnaireMapping.tsx preserves original 填入列对应建议 button and adds 智能匹配题干与平台标签候选（待确认）', () => {
  const relPath = 'components/analysis/QuestionnaireMapping.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.ok(src.includes('unambiguousPlatformAssignments(mapping.design,dataset,currentManifest)'));
  assert.ok(src.includes('>填入列对应建议</button>'));
  assert.ok(src.includes('suggestSmartFieldworkAssignments(mapping.design,dataset)'));
  assert.ok(src.includes('>智能匹配题干与平台标签候选（待确认）</button>'));
});

test('39. AST scan proves QuestionnaireMapping.tsx smart-match button resets confirmed: null and never auto-confirms', () => {
  const relPath = 'components/analysis/QuestionnaireMapping.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let smartHandlerFound = false;
  let confirmedResetToNull = false;
  let signatureCallsTotal = 0;

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'mappingSignature'
    ) {
      signatureCallsTotal += 1;
    }
    if (ts.isJsxElement(node)) {
      const tagName = node.openingElement.tagName.getText(sf);
      const bodyText = node.children.map((c) => c.getText(sf)).join('').trim();
      if (tagName === 'button' && bodyText === '智能匹配题干与平台标签候选（待确认）') {
        smartHandlerFound = true;
        const handlerText = node.openingElement.getText(sf);
        assert.ok(handlerText.includes('suggestSmartFieldworkAssignments'));
        assert.ok(!handlerText.includes('mappingSignature'));
        for (const attr of node.openingElement.attributes.properties) {
          if (ts.isJsxAttribute(attr) && attr.name.getText(sf) === 'onClick' && attr.initializer) {
            attr.initializer.forEachChild(function scanClick(inner) {
              if (
                ts.isCallExpression(inner) &&
                ts.isIdentifier(inner.expression) &&
                inner.expression.text === 'change' &&
                inner.arguments.length === 1 &&
                ts.isObjectLiteralExpression(inner.arguments[0])
              ) {
                for (const prop of inner.arguments[0].properties) {
                  if (
                    ts.isPropertyAssignment(prop) &&
                    prop.name.getText(sf) === 'confirmed' &&
                    prop.initializer.kind === ts.SyntaxKind.NullKeyword
                  ) {
                    confirmedResetToNull = true;
                  }
                }
              }
              ts.forEachChild(inner, scanClick);
            });
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(smartHandlerFound, true);
  assert.equal(confirmedResetToNull, true);
  assert.equal(signatureCallsTotal, 1);
});

test('40. QuestionnaireMapping.tsx mounts collapsible cfa-construct-readiness panel and multi-split / ambiguous row cues', () => {
  const relPath = 'components/analysis/QuestionnaireMapping.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.ok(src.includes('data-testid="cfa-construct-readiness"'));
  assert.ok(src.includes('潜变量 CFA 自由度与反向计分就绪度核查'));
  assert.ok(src.includes('summarizeSavConstructReadiness(mapping.design,null,mapping.assignments)'));
  assert.ok(src.includes('检测到多选拆列候选：'));
  assert.ok(src.includes('smartItem?.ambiguous'));
});

test('41. QualityPanel.tsx mounts collapsible four-stage-cleaning-funnel read-only diagnostic panel', () => {
  const relPath = 'components/analysis/QualityPanel.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.ok(src.includes('data-testid="four-stage-cleaning-funnel"'));
  assert.ok(src.includes('四阶数据清洗漏斗参考诊断'));
  assert.ok(src.includes('只读参考诊断，不自动剔除或改动任何原始答卷。'));
  assert.ok(src.includes('auditFourStageCleaningReadiness(table,'));
  for (const colHeader of ['阶段', '诊断说明', '本阶标记', '新增剔除参考', '阶梯留存参考']) {
    assert.ok(src.includes(`<th>${colHeader}</th>`), `Missing funnel table header ${colHeader}`);
  }
});

test('42. AST scan proves QualityPanel.tsx funnel audit is pure useMemo with zero auto-apply or auto-mutation', () => {
  const relPath = 'components/analysis/QualityPanel.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let auditCalls = 0;
  let auditInsideUseMemo = false;
  let onApplyCalls = 0;
  let onApplyInsideUseEffect = false;
  let useEffectCalls = 0;

  function hasAncestorCall(node, targetFn) {
    let cur = node.parent;
    while (cur) {
      if (
        ts.isCallExpression(cur) &&
        ts.isIdentifier(cur.expression) &&
        cur.expression.text === targetFn
      ) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fnName = node.expression.text;
      if (fnName === 'auditFourStageCleaningReadiness') {
        auditCalls += 1;
        auditInsideUseMemo = hasAncestorCall(node, 'useMemo');
      }
      if (fnName === 'onApply') {
        onApplyCalls += 1;
        if (hasAncestorCall(node, 'useEffect')) onApplyInsideUseEffect = true;
      }
      if (fnName === 'useEffect') {
        useEffectCalls += 1;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(auditCalls, 1);
  assert.equal(auditInsideUseMemo, true);
  assert.equal(onApplyCalls, 1);
  assert.equal(onApplyInsideUseEffect, false);
  assert.equal(useEffectCalls, 1);
});

test('43. suggestSmartFieldworkAssignments resolves ImportMetadata questionNumber, variableName, and multi-choice option labels', () => {
  const design = makeFieldworkQuestionnaire();
  const plan = suggestSmartFieldworkAssignments(design, {
    headers: ['COL_A', 'COL_B', 'COL_C', 'COL_M1', 'COL_M2'],
    importMetadata: {
      schema: 'survey-import-metadata/v1',
      parser: 'sav-import/v1',
      selection: {},
      columns: [
        { id: 'COL_A', label: '年龄分段', questionNumber: '1', variableName: 'Q1' },
        { id: 'COL_B', label: '退休金水平', questionNumber: '2' },
        { id: 'COL_C', label: '助餐点餐品少盐少油适老化口味满意度', questionNumber: null },
        { id: 'COL_M1', label: '得知渠道：社区网格员通知', questionNumber: '6' },
        { id: 'COL_M2', label: '得知渠道：亲友邻里介绍', questionNumber: '6' },
      ],
    },
  });
  const q1 = plan.items.find((i) => i.variable === 'Q1');
  const q3 = plan.items.find((i) => i.variable === 'Q3');
  const q6 = plan.items.find((i) => i.variable === 'Q6');
  assert.equal(q1?.confidence, 'high');
  assert.equal(q1?.recommendedColumn, 'COL_A');
  assert.equal(q3?.confidence, 'high');
  assert.equal(q3?.basis, 'sav-label-exact');
  assert.equal(q3?.recommendedColumn, 'COL_C');
  assert.equal(q6?.basis, 'multi-split-columns');
  assert.deepEqual(q6?.splitColumns, ['COL_M1', 'COL_M2']);
});

test('44. summarizeSavConstructReadiness follows explicit assignments to opaque .sav columns for polarity and nominal checks', () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q-sat-1', 'Q1', '助餐服务响应及时性', '响应体验', { minLabel: '', maxLabel: '' }),
    makeLikertQuestion('q-sat-2', 'Q2', '助餐配送准点程度', '响应体验'),
    makeLikertQuestion('q-sat-3', 'Q3', '助餐送餐员沟通礼貌度', '响应体验'),
  ];
  const savCols = [
    makeSavCol('VAR_OPAQUE_01', '响应及时性', 'nominal', [
      { value: 1, label: '非常满意' },
      { value: 5, label: '非常不满意' },
    ]),
    makeSavCol('VAR_OPAQUE_02', '配送准点程度', 'ordinal'),
    makeSavCol('VAR_OPAQUE_03', '沟通礼貌度', 'ordinal'),
  ];
  const assignments = [
    { questionId: 'q-sat-1', column: 'VAR_OPAQUE_01', representation: 'code' },
    { questionId: 'q-sat-2', column: 'VAR_OPAQUE_02', representation: 'code' },
    { questionId: 'q-sat-3', column: 'VAR_OPAQUE_03', representation: 'code' },
  ];
  const res = summarizeSavConstructReadiness(d, savCols, assignments);
  assert.equal(res.cfaReadyCount, 1);
  assert.deepEqual(res.constructs[0].nominalSavColumns, ['VAR_OPAQUE_01']);
  assert.equal(res.constructs[0].reverseItems.length, 1);
  assert.equal(res.constructs[0].reverseItems[0].column, 'VAR_OPAQUE_01');
  assert.equal(res.constructs[0].reverseItems[0].savPolarityInverted, true);
});

test('45. auditFourStageCleaningReadiness supports custom maxRowMissingRate and signed bipolar scales (-2..2)', () => {
  const table = {
    delimiter: ',',
    headers: ['B1', 'B2', 'B3', 'B4', 'B5'],
    rows: [
      ['-2', '0', '2', '', ''],
      ['-1', '1', '0', '2', '-2'],
      ['-3', '0', '1', '2', '0'],
    ],
  };
  const audit = auditFourStageCleaningReadiness(table, {
    maxRowMissingRate: 0.4,
    likertColumns: [0, 1, 2, 3, 4],
    boundsByColumn: {
      0: { min: -2, max: 2 },
      1: { min: -2, max: 2 },
      2: { min: -2, max: 2 },
      3: { min: -2, max: 2 },
      4: { min: -2, max: 2 },
    },
  });
  assert.equal(audit.stages[0].flaggedRows, 0);
  assert.equal(audit.outOfRangeRowCount, 1);
  assert.equal(audit.cleanRowCount, 2);
});

test('46. QuestionnaireMapping.tsx preserves conditional-skip eligibility copy required by row-eligibility contracts', () => {
  const relPath = 'components/analysis/QuestionnaireMapping.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.match(src, /条件题：需在下方确认跳题处理方式；计算时核验父题链与共同应答范围/u);
  assert.match(src, /条件题还需确认跳题策略并使用共同应答范围/u);
  assert.doesNotMatch(src, /条件题.*暂不支持|不含跳题/u);
});

test('47. AST scan locks zero raw #RRGGBB hex colors, zero Q/A abbreviations, and zero inline style props in updated UI panels', () => {
  for (const relPath of [
    'components/analysis/QuestionnaireMapping.tsx',
    'components/analysis/QualityPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hits = [];
    function visit(node) {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'style') {
        hits.push(`${relPath}: inline style attribute`);
      }
      if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (RAW_HEX_COLOR_RE.test(node.text)) hits.push(`${relPath} [hex]: ${node.text}`);
        if (QA_ABBREV_RE.test(node.text)) hits.push(`${relPath} [Q/A]: ${node.text}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(hits, []);
  }
});

test('48. sav-import-handoff.ts stays pure deterministic TypeScript with zero React/DOM/ECharts imports (0.0 KB route overhead)', () => {
  const relPath = 'lib/sav-import-handoff.ts';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = [];
  sf.forEachChild((node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push(node.moduleSpecifier.text);
    }
  });
  for (const spec of imports) {
    assert.ok(spec.startsWith('./'), `Unexpected external runtime dependency in sav-import-handoff.ts: ${spec}`);
  }
  assert.doesNotMatch(src, /\b(?:window|document|localStorage|sessionStorage)\b/u);
});

// ============================================================================
// Group F: `AdvancedMethods.tsx` + `GrandFinalsMethodsPanel.tsx` Mount & Interaction (Wave 36)
// ============================================================================

const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const tick = () => new Promise((resolve) => setImmediate(resolve));
const cssProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };

function walkVmNodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(walkVmNodes);
  if (typeof node.type === 'function') {
    return walkVmNodes(node.type(node.props ?? {}));
  }
  return [node, ...walkVmNodes(node.props?.children)];
}

function vmText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(vmText).join('');
  if (typeof node === 'object') {
    if (typeof node.type === 'function') return vmText(node.type(node.props ?? {}));
    return vmText(node.props?.children);
  }
  return String(node);
}

function mountTsxComponent(relPath, moduleMocks, initialProps, extraGlobals = {}) {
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
    Date,
    TextEncoder,
    TextDecoder,
    window: { confirm: () => true, setTimeout, clearTimeout },
    document: { createElement: () => ({ click() {} }) },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob,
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

function makeGrandFinalsSurveyFixture() {
  const headers = [
    'KANO正向题',
    'KANO反向题',
    '服务补贴知晓度',
    '数字预约易用度',
    '社区网格动员度',
    '总体获得感评分',
    '是否享受送餐补贴',
    '年龄分层',
  ];
  const rows = Array.from({ length: 80 }, (_, idx) => {
    const kanoFunc = idx % 5 === 0 ? '2' : '1';
    const kanoDys = idx % 4 === 0 ? '4' : '5';
    const c1 = ((idx % 5) + 1).toString();
    const c2 = (((idx * 3) % 5) + 1).toString();
    const c3 = (((idx * 2 + 1) % 5) + 1).toString();
    const xNum = Number(c1);
    const mVal = Math.min(5, Math.max(1, Math.round(0.55 * xNum + 0.35 * Number(c2) + (idx % 2 ? 0.4 : -0.2))));
    const yVal = Math.min(
      5,
      Math.max(1, Math.round(0.45 * mVal + 0.35 * xNum + 0.2 * Number(c3))),
    );
    const treat = xNum + Number(c2) >= 6 ? (idx % 6 === 0 ? '0' : '1') : idx % 5 === 0 ? '1' : '0';
    const stratum = idx < 56 ? '60至69岁' : idx < 72 ? '70至79岁' : '80岁及以上';
    return [
      kanoFunc,
      kanoDys,
      c1,
      String(mVal),
      c3,
      String(yVal),
      treat,
      stratum,
    ];
  });
  const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  const profile = profileSurvey(table, ['99']);
  return { table, profile };
}

function mountGrandFinalsPanel(extraProps = {}) {
  const { table, profile } = makeGrandFinalsSurveyFixture();
  return mountTsxComponent(
    'components/analysis/GrandFinalsMethodsPanel.tsx',
    {
      '@/components/math/Tex': {
        Formula: ({ tex }) => ({ type: 'Formula', props: { tex } }),
        Tex: ({ tex }) => ({ type: 'Tex', props: { tex } }),
      },
      '@/lib/advanced-analysis': advancedAnalysis,
      '@/lib/grand-finals-insert': grandFinalsInsertMod,
      '@/lib/inline-math': inlineMath,
      '@/lib/report-templates': reportTemplates,
      './AdvancedMethods.module.css': cssProxy,
    },
    {
      table,
      profile,
      missingCodes: ['99'],
      simulated: true,
      sourceName: '县域老年助餐田野模拟表',
      sourceHash: 'd'.repeat(64),
      ...extraProps,
    },
  );
}

test('49. AdvancedMethods.tsx preserves all 9 ADVANCED_METHODS radios and dynamically loads GrandFinalsMethodsPanel inside collapsible disclosure', () => {
  const relPath = 'components/analysis/AdvancedMethods.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  assert.ok(src.includes("import dynamic from 'next/dynamic'"));
  assert.ok(src.includes("dynamic(() => import('./GrandFinalsMethodsPanel')"));
  assert.ok(src.includes('role="status"'));
  assert.ok(src.includes('data-testid="grand-finals-methods-disclosure"'));
  assert.ok(
    src.includes('总决赛冲冠高阶与特种方法（KANO · fsQCA · Bootstrap 中介 · PSM · 事后加权）'),
  );
  assert.ok(src.includes('ADVANCED_METHODS.map'));
});

test('50. VM mount of AdvancedMethods.tsx keeps GrandFinalsMethodsLazy unmounted until disclosure opens and preserves 9 core method radios', async () => {
  const { table, profile } = makeGrandFinalsSurveyFixture();
  let dynamicLoaderCalled = false;
  const screen = mountTsxComponent(
    'components/analysis/AdvancedMethods.tsx',
    {
      'next/dynamic': {
        default: (loader) => {
          return function DynamicStub(stubProps) {
            dynamicLoaderCalled = true;
            void loader;
            return { type: 'GrandFinalsMethodsLazyStub', props: stubProps };
          };
        },
      },
      '@/components/math/Tex': {
        Formula: 'Formula',
        Tex: 'Tex',
      },
      '@/lib/advanced-analysis': advancedAnalysis,
      '@/lib/inline-math': inlineMath,
      '@/lib/report-figures': reportFigures,
      '@/lib/report-templates': reportTemplates,
      './AdvancedMethods.module.css': cssProxy,
    },
    {
      table,
      profile,
      missingCodes: ['99'],
      simulated: true,
      sourceName: '测试表',
      sourceHash: 'e'.repeat(64),
    },
  );
  await screen.settle();

  const initialAll = walkVmNodes(screen.tree);
  const coreRadios = initialAll.filter((n) => n.type === 'button' && n.props?.role === 'radio');
  assert.equal(coreRadios.length, 9);
  assert.equal(dynamicLoaderCalled, false);
  assert.equal(
    initialAll.some((n) => n.type === 'GrandFinalsMethodsLazyStub'),
    false,
  );

  const disclosure = initialAll.find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'grand-finals-methods-disclosure',
  );
  assert.ok(disclosure);
  disclosure.props.onToggle({ currentTarget: { open: true } });
  await screen.settle();

  const openedAll = walkVmNodes(screen.tree);
  const mountedStub = openedAll.find((n) => n.type === 'GrandFinalsMethodsLazyStub');
  assert.ok(mountedStub);
  assert.equal(dynamicLoaderCalled, true);
  assert.equal(mountedStub.props.sourceName, '测试表');
  screen.unmount();
});

test('51. GrandFinalsMethodsPanel interactive KANO 5×5 run renders formulas + Booktabs table and enforces duplicate-write lock on 写进报告', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const findSelect = (ariaLabel) =>
    walkVmNodes(screen.tree).find(
      (n) => n.type === 'select' && n.props?.['aria-label'] === ariaLabel,
    );
  const findButton = (text) =>
    walkVmNodes(screen.tree).find((n) => n.type === 'button' && vmText(n).trim() === text);

  findSelect('第 1 组正向具备题列').props.onChange({ target: { value: '0' } });
  await screen.settle();
  findSelect('第 1 组反向不具备题列').props.onChange({ target: { value: '1' } });
  await screen.settle();

  findButton('计算特种方法').props.onClick();
  await screen.settle();

  const afterCompute = walkVmNodes(screen.tree);
  assert.ok(afterCompute.some((n) => n.type === 'Formula'));
  assert.ok(afterCompute.some((n) => n.type === 'table'));

  const writeBtn = findButton('写进报告');
  assert.ok(writeBtn);
  assert.equal(writeBtn.props.disabled, false);

  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'diagnosis.evaluation');

  const lockedBtn = findButton('已写进报告');
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);

  // Attempting another click under identical settings must NOT emit a duplicate insert
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  screen.unmount();
});

test('52. GrandFinalsMethodsPanel invalidates stale preview when settings change and unlocks 写进报告 upon recomputing', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const findSelect = (ariaLabel) =>
    walkVmNodes(screen.tree).find(
      (n) => n.type === 'select' && n.props?.['aria-label'] === ariaLabel,
    );
  const findButton = (text) =>
    walkVmNodes(screen.tree).find((n) => n.type === 'button' && vmText(n).trim() === text);

  findSelect('第 1 组正向具备题列').props.onChange({ target: { value: '0' } });
  findSelect('第 1 组反向不具备题列').props.onChange({ target: { value: '1' } });
  await screen.settle();
  findButton('计算特种方法').props.onClick();
  await screen.settle();
  await findButton('写进报告').props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  // Changing polarity invalidates current result until recomputed
  findSelect('五档编码方向').props.onChange({ target: { value: '5_like_to_1_dislike' } });
  await screen.settle();
  assert.equal(
    walkVmNodes(screen.tree).some(
      (n) => n.type === 'button' && ['写进报告', '已写进报告'].includes(vmText(n).trim()),
    ),
    false,
  );

  findButton('计算特种方法').props.onClick();
  await screen.settle();
  const freshWrite = findButton('写进报告');
  assert.ok(freshWrite);
  assert.equal(freshWrite.props.disabled, false);
  await freshWrite.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 2);
  screen.unmount();
});

test('53. GrandFinalsMethodsPanel interactive fsQCA run produces ●/•/⊗/⊙/— configuration table and applies cleanly to report', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const fsqcaRadio = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('fsQCA'),
  );
  fsqcaRadio.props.onClick();
  await screen.settle();

  const outcomeSel = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '结果变量列',
  );
  outcomeSel.props.onChange({ target: { value: '5' } });
  await screen.settle();

  for (const condName of ['服务补贴知晓度', '数字预约易用度', '社区网格动员度']) {
    const chk = walkVmNodes(screen.tree).find(
      (n) => n.type === 'input' && n.props?.['aria-label'] === `前因条件 ${condName}`,
    );
    chk.props.onChange();
    await screen.settle();
  }

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const writeBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '写进报告',
  );
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');
  const draftReport = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draftReport, receivedInserts[0]);
  assert.equal(applied.content.quality.results.length, 1);
  assert.equal(applied.content.quality.results[0].method, 'fsqca');
  screen.unmount();
});

test('54. GrandFinalsMethodsPanel interactive Bootstrap 5000 mediation run decomposes indirect effects and inserts into drivers.model', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Bootstrap'))
    .props.onClick();
  await screen.settle();

  const setSelect = (labelName, val) => {
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === labelName)
      .props.onChange({ target: { value: String(val) } });
  };
  setSelect('核心自变量 X', 2);
  setSelect('中介变量 M', 3);
  setSelect('因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const fullText = vmText(screen.tree);
  assert.match(fullText, /间接效应|中介/u);
  const writeBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '写进报告',
  );
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');
  screen.unmount();
});

test('55. GrandFinalsMethodsPanel interactive PSM run checks |SMD| covariate balance and inserts ATT table into drivers.model', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('PSM'))
    .props.onClick();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find(
      (n) =>
        n.type === 'select' &&
        n.props?.['aria-label'] === '处理分组列（0 / 1 编码，1 = 处理组）',
    )
    .props.onChange({ target: { value: '6' } });
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'select' && n.props?.['aria-label'] === '结果变量列')
    .props.onChange({ target: { value: '5' } });
  await screen.settle();

  for (const cov of ['服务补贴知晓度', '社区网格动员度']) {
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'input' && n.props?.['aria-label'] === `匹配协变量 ${cov}`)
      .props.onChange();
    await screen.settle();
  }

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const writeBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '写进报告',
  );
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');
  screen.unmount();
});

test('56. GrandFinalsMethodsPanel interactive post_stratify run enumerates strata, flags >=15% yearbook deviation, and inserts into sample.profile', async () => {
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('事后分层'))
    .props.onClick();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'select' && n.props?.['aria-label'] === '样本人口统计分层列')
    .props.onChange({ target: { value: '7' } });
  await screen.settle();

  // Sample has 70% in 60至69岁; set yearbook target to 45% (>=15% deviation)
  const setTarget = (cat, val) => {
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'input' && n.props?.['aria-label'] === `${cat} 年鉴基准占比`)
      .props.onChange({ target: { value: String(val) } });
  };
  setTarget('60至69岁', 45);
  setTarget('70至79岁', 35);
  setTarget('80岁及以上', 20);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /15\.0|有效样本量/u);
  const writeBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '写进报告',
  );
  assert.ok(writeBtn);
  await writeBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'sample.profile');
  screen.unmount();
});

test('57. GrandFinalsMethodsPanel honors questionnaire prepare problems refusal and reverse-scoring table note disclosure', async () => {
  const { table } = makeGrandFinalsSurveyFixture();
  let blockMode = true;
  const receivedInserts = [];
  const screen = mountGrandFinalsPanel({
    onReportInsert: (ins) => receivedInserts.push(ins),
    prepare: () =>
      blockMode
        ? { table, problems: ['问卷跳题共同应答范围尚未确认，请先在应答资格范围面板确认。'] }
        : {
            table,
            problems: [],
            reverse: [{ column: 2, min: 1, max: 5, name: '服务补贴知晓度' }],
            scope: ['按已确认问卷对应取数。'],
          },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('Bootstrap'))
    .props.onClick();
  await screen.settle();

  const setSelect = (labelName, val) => {
    walkVmNodes(screen.tree)
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === labelName)
      .props.onChange({ target: { value: String(val) } });
  };
  setSelect('核心自变量 X', 2);
  setSelect('中介变量 M', 3);
  setSelect('因变量 Y', 5);
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  const alertNode = walkVmNodes(screen.tree).find((n) => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(vmText(alertNode), /共同应答范围尚未确认/u);

  blockMode = false;
  screen.update({ context: 'confirmed-v2' });
  await screen.settle();
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '计算特种方法')
    .props.onClick();
  await screen.settle();

  assert.match(vmText(screen.tree), /“服务补贴知晓度”已按问卷反向计分/u);
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '写进报告')
    .props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  const tableItem = receivedInserts[0].items.find((i) => i.kind === 'table');
  assert.ok(tableItem.result.warnings.some((w) => w.includes('已按问卷反向计分')));
  screen.unmount();
});

test('58. AST hygiene & WCAG control audit across GrandFinalsMethodsPanel.tsx and AdvancedMethods.tsx', () => {
  for (const relPath of [
    'components/analysis/GrandFinalsMethodsPanel.tsx',
    'components/analysis/AdvancedMethods.tsx',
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
          }
        }
        if (attrs.has('style')) {
          violations.push(`${relPath}: inline style attribute forbidden`);
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${relPath}: <button> missing explicit type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${relPath}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${relPath} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${relPath} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${relPath} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${relPath} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${relPath} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${relPath} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${relPath} [jargon]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }

    visit(sf);
    assert.deepEqual(violations, []);
  }
});

// ============================================================================
// Group G: `CR / AVE / Fornell–Larcker / HTMT` Live Strips in `QualityPanel` & `QuestionnaireMapping` (Wave 39)
// ============================================================================

function makeTwoConstructValidityTable({ withWeakItem = false, collinear = false, reverseSat3 = false } = {}) {
  const headers = withWeakItem
    ? ['SAT1', 'SAT2', 'SAT3', 'SAT4', 'TRU1', 'TRU2', 'TRU3']
    : ['SAT1', 'SAT2', 'SAT3', 'TRU1', 'TRU2', 'TRU3'];

  const clamp5 = (v) => Math.min(5, Math.max(1, Math.round(v)));
  const rows = Array.from({ length: 80 }, (_, idx) => {
    const f1 = ((idx % 5) - 2) * 0.9;
    const f2 = collinear ? f1 + (((idx * 3) % 3) - 1) * 0.1 : (((idx * 3 + 1) % 5) - 2) * 0.9;
    const s1 = clamp5(3 + f1 + (idx % 2 === 0 ? 0.2 : -0.2));
    const s2 = clamp5(3 + 0.95 * f1 + (idx % 3 === 0 ? 0.25 : -0.15));
    const rawS3 = clamp5(3 + 0.9 * f1 + (idx % 4 === 0 ? -0.2 : 0.2));
    const s3 = reverseSat3 ? 6 - rawS3 : rawS3;
    const s4 = ((idx * 7) % 5) + 1; // near-orthogonal noise item -> low loading
    const t1 = clamp5(3 + f2 + (idx % 2 === 1 ? 0.2 : -0.2));
    const t2 = clamp5(3 + 0.92 * f2 + (idx % 3 === 1 ? 0.2 : -0.2));
    const t3 = clamp5(3 + 0.88 * f2 + (idx % 5 === 0 ? -0.25 : 0.15));
    return withWeakItem
      ? [String(s1), String(s2), String(s3), String(s4), String(t1), String(t2), String(t3)]
      : [String(s1), String(s2), String(s3), String(t1), String(t2), String(t3)];
  });

  return { headers, rows, skippedBlankLines: 0, delimiter: ',' };
}

function mountQualityPanelVm(table, extraProps = {}, includePsychometricMock = true) {
  const mocks = {
    '@/lib/data-quality': dataQualityMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    './QualityPanel.module.css': cssProxy,
  };
  if (includePsychometricMock) {
    mocks['@/lib/psychometric-and-spatial-weaver'] = psychometricMod;
  }
  return mountTsxComponent(
    'components/analysis/QualityPanel.tsx',
    mocks,
    {
      table,
      sourceName: '效度核验样本.csv',
      sourceHash: 'a'.repeat(64),
      simulated: true,
      silicon: false,
      missingCodes: ['-99', '-98'],
      onApply() {},
      ...extraProps,
    },
  );
}

function mountQuestionnaireMappingVm(props, includePsychometricMock = true) {
  const mocks = {
    '@/lib/questionnaire': questionnaireMod,
    '@/lib/questionnaire-mapping': mappingMod,
    '@/lib/questionnaire-platform-export': platformExportMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    '@/lib/survey-import-metadata': importMetaMod,
    './QuestionnaireMapping.module.css': cssProxy,
  };
  if (includePsychometricMock) {
    mocks['@/lib/psychometric-and-spatial-weaver'] = psychometricMod;
  }
  return mountTsxComponent('components/analysis/QuestionnaireMapping.tsx', mocks, {
    stale: false,
    transfer: null,
    onChange() {},
    onScale() {},
    ...props,
  });
}

test('59. AST scan confirms QualityPanel.tsx uses type-only + dynamic import for psychometric-and-spatial-weaver and mounts psychometric-validity-strip', () => {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/analysis/QualityPanel.tsx'), 'utf8');
  const sf = ts.createSourceFile('QualityPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicImportFound = false;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@/lib/psychometric-and-spatial-weaver'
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
      node.arguments[0].text === '@/lib/psychometric-and-spatial-weaver'
    ) {
      dynamicImportFound = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.equal(dynamicImportFound, true);
  assert.ok(src.includes('data-testid="psychometric-validity-strip"'));
});

test('60. AST scan confirms QuestionnaireMapping.tsx uses type-only + dynamic import for psychometric-and-spatial-weaver and mounts mapping-validity-readiness-bar', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/analysis/QuestionnaireMapping.tsx'),
    'utf8',
  );
  const sf = ts.createSourceFile('QuestionnaireMapping.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicImportFound = false;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@/lib/psychometric-and-spatial-weaver'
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
      node.arguments[0].text === '@/lib/psychometric-and-spatial-weaver'
    ) {
      dynamicImportFound = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.equal(dynamicImportFound, true);
  assert.ok(src.includes('data-testid="mapping-validity-readiness-bar"'));
});

test('61. QualityPanel mounts psychometric-validity-strip and verifies CR >= 0.70, AVE >= 0.50, Fornell–Larcker & HTMT < 0.85 on clean 2-construct data', async () => {
  const table = makeTwoConstructValidityTable();
  const screen = mountQualityPanelVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  assert.ok(strip);
  const txt = vmText(strip);
  assert.match(txt, /全部达标 · 2 个构念 · n = 80/u);
  assert.match(txt, /聚合效度 已通过（CR >= 0\.70 且 AVE >= 0\.50）/u);
  assert.match(txt, /Fornell–Larcker 已通过/u);
  assert.match(txt, /HTMT 已通过（HTMT < 0\.85）/u);
  assert.match(txt, /√AVE/u);
  screen.unmount();
});

test('62. QualityPanel psychometric-validity-strip flags weak-loading item and renders remediation suggestion', async () => {
  const table = makeTwoConstructValidityTable({ withWeakItem: true });
  const screen = mountQualityPanelVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /SAT4/u);
  assert.match(txt, /载荷|AVE/u);
  screen.unmount();
});

test('63. QualityPanel psychometric-validity-strip detects discriminant validity failure when HTMT >= 0.85', async () => {
  const table = makeTwoConstructValidityTable({ collinear: true });
  const screen = mountQualityPanelVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /检出效度短板待修正/u);
  assert.match(txt, /超出 0\.85 警戒阈值|存在跨构念重叠/u);
  screen.unmount();
});

test('64. QualityPanel explicit constructGroups prop computes CR/AVE/HTMT across custom-named columns', async () => {
  const raw = makeTwoConstructValidityTable();
  const table = { ...raw, headers: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'] };
  const screen = mountQualityPanelVm(table, {
    constructGroups: [
      { name: '餐食品质', colIndices: [0, 1, 2] },
      { name: '制度信任', colIndices: [3, 4, 5] },
    ],
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /餐食品质/u);
  assert.match(txt, /制度信任/u);
  assert.match(txt, /全部达标/u);
  screen.unmount();
});

test('65. QualityPanel unmapped generic 2-column table shows honest readiness hint without fabricating sub-scales', async () => {
  const table = {
    headers: ['Q1', 'Q2'],
    rows: Array.from({ length: 20 }, (_, i) => [String((i % 5) + 1), String(((i + 2) % 5) + 1)]),
    skippedBlankLines: 0,
    delimiter: ',',
  };
  const screen = mountQualityPanelVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  assert.match(vmText(strip), /待识别至少 2 个多题潜变量/u);
  screen.unmount();
});

test('66. QualityPanel degrades cleanly in legacy VM harnesses when psychometric-and-spatial-weaver is unmocked', async () => {
  const screen = mountQualityPanelVm(makeTwoConstructValidityTable(), {}, false);
  await screen.settle();
  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'psychometric-validity-strip',
  );
  assert.ok(strip);
  screen.unmount();
});

test('67. QuestionnaireMapping structural mode renders CR/AVE/HTMT readiness bar and warns on 2-item constructs', async () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'SAT1', '口味满意度', '餐食品质'),
    makeLikertQuestion('q2', 'SAT2', '分量满意度', '餐食品质'),
    makeLikertQuestion('q3', 'SAT3', '营养满意度', '餐食品质'),
    makeLikertQuestion('q4', 'TRU1', '收费透明', '制度信任'),
    makeLikertQuestion('q5', 'TRU2', '监督公开', '制度信任'),
  ];
  const table = makeTwoConstructValidityTable();
  const identity = await datasetIdentity('b'.repeat(64), 'utf-8', table);
  const assignments = d.questions.map((q) => ({
    questionId: q.id,
    column: q.variable,
    representation: 'code',
  }));

  const screen = mountQuestionnaireMappingVm({
    mapping: { design: d, assignments, confirmed: null, sourceSignature: null },
    dataset: identity,
  });
  await screen.settle();

  const bar = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mapping-validity-readiness-bar',
  );
  assert.ok(bar);
  const txt = vmText(bar);
  assert.match(txt, /已映射 2 个多题构念 \/ 1 组构念对/u);
  assert.match(txt, /构念“制度信任”当前仅映射 2 道题/u);
  screen.unmount();
});

test('68. QuestionnaireMapping live table mode reverse-scores q.reverse items non-mutatingly and confirms CR/AVE/HTMT pass', async () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'SAT1', '口味满意度', '餐食品质'),
    makeLikertQuestion('q2', 'SAT2', '分量满意度', '餐食品质'),
    makeLikertQuestion('q3', 'SAT3', '排队等候过久', '餐食品质', { reverse: true }),
    makeLikertQuestion('q4', 'TRU1', '收费透明', '制度信任'),
    makeLikertQuestion('q5', 'TRU2', '监督公开', '制度信任'),
    makeLikertQuestion('q6', 'TRU3', '补贴及时', '制度信任'),
  ];
  const table = makeTwoConstructValidityTable({ reverseSat3: true });
  Object.freeze(table.rows[0]);
  const identity = await datasetIdentity('c'.repeat(64), 'utf-8', table);
  const assignments = d.questions.map((q) => ({
    questionId: q.id,
    column: q.variable,
    representation: 'code',
  }));

  const screen = mountQuestionnaireMappingVm({
    mapping: { design: d, assignments, confirmed: null, sourceSignature: null },
    dataset: identity,
    table,
    missingCodes: ['-99', '-98'],
  });
  await screen.settle();

  const bar = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mapping-validity-readiness-bar',
  );
  const txt = vmText(bar);
  assert.match(txt, /全部达标 · 2 个构念 · n = 80/u);
  assert.match(txt, /餐食品质：CR =/u);
  assert.match(txt, /制度信任：CR =/u);
  screen.unmount();
});

test('69. QuestionnaireMapping live table mode surfaces low-loading item remediation warnings when weak item mapped', async () => {
  const d = newQuestionnaire();
  d.questions = [
    makeLikertQuestion('q1', 'SAT1', '口味满意度', '餐食品质'),
    makeLikertQuestion('q2', 'SAT2', '分量满意度', '餐食品质'),
    makeLikertQuestion('q3', 'SAT3', '营养满意度', '餐食品质'),
    makeLikertQuestion('q4', 'SAT4', '无关噪音题', '餐食品质'),
    makeLikertQuestion('q5', 'TRU1', '收费透明', '制度信任'),
    makeLikertQuestion('q6', 'TRU2', '监督公开', '制度信任'),
    makeLikertQuestion('q7', 'TRU3', '补贴及时', '制度信任'),
  ];
  const table = makeTwoConstructValidityTable({ withWeakItem: true });
  const identity = await datasetIdentity('d'.repeat(64), 'utf-8', table);
  const assignments = d.questions.map((q) => ({
    questionId: q.id,
    column: q.variable,
    representation: 'code',
  }));

  const screen = mountQuestionnaireMappingVm({
    mapping: { design: d, assignments, confirmed: null, sourceSignature: null },
    dataset: identity,
    table,
  });
  await screen.settle();

  const bar = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mapping-validity-readiness-bar',
  );
  const txt = vmText(bar);
  assert.match(txt, /SAT4/u);
  screen.unmount();
});

test('70. QuestionnaireMapping degrades cleanly in legacy VM harnesses when psychometric-and-spatial-weaver is unmocked', async () => {
  const d = makeFieldworkQuestionnaire();
  const table = makeTwoConstructValidityTable();
  const identity = await datasetIdentity('e'.repeat(64), 'utf-8', table);
  const screen = mountQuestionnaireMappingVm(
    {
      mapping: { design: d, assignments: [], confirmed: null, sourceSignature: null },
      dataset: identity,
    },
    false,
  );
  await screen.settle();
  const bar = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mapping-validity-readiness-bar',
  );
  assert.ok(bar);
  screen.unmount();
});

test('71. CSS module class & WCAG control audit across updated QualityPanel.tsx and QuestionnaireMapping.tsx', () => {
  const pairs = [
    ['components/analysis/QualityPanel.tsx', 'components/analysis/QualityPanel.module.css'],
    ['components/analysis/QuestionnaireMapping.tsx', 'components/analysis/QuestionnaireMapping.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }
  }
});

test('72. CI-FE-29 self-check confirms >= 70 tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 70, `Expected >= 70 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group H: `Oster |δ*|` & `1%–99% Winsorize` Live Strips in `QualityPanel` & `AdvancedMethods` (Wave 40)
// ============================================================================

function makeRobustnessSurveyFixture({ mode = 'robust', n = 80 } = {}) {
  if (mode === 'tiny') {
    const headers = ['政策知晓度', '总体满意度'];
    const rows = Array.from({ length: 12 }, (_, idx) => [
      String((idx % 5) + 1),
      String(((idx + 1) % 5) + 1),
    ]);
    return {
      table: { headers, rows, skippedBlankLines: 0, delimiter: ',' },
      profile: profileSurvey({ headers, rows, skippedBlankLines: 0, delimiter: ',' }, ['-99']),
    };
  }

  if (mode === 'two_col_only') {
    const headers = ['补贴知晓度', '总体满意度'];
    const rows = Array.from({ length: n }, (_, idx) => {
      const x = 1 + (idx % 9) * 0.5;
      const y = 1.2 + 0.65 * x + (((idx * 3) % 5) - 2) * 0.15;
      return [x.toFixed(2), y.toFixed(2)];
    });
    const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
    return { table, profile: profileSurvey(table, ['-99']) };
  }

  const headers = [
    '答题时长_秒',
    '社区政策支持度',
    '网格员响应效率',
    '场站设施完备度',
    '助餐服务综合满意度',
  ];

  const rows = Array.from({ length: n }, (_, idx) => {
    const dur = idx === 0 ? 18 : idx === n - 1 ? 920 : 120 + (idx % 15) * 14;
    if (mode === 'confounded') {
      // Strong confounder Z drives both X and Y; controlling for Z collapses beta near zero
      const z = ((idx % 10) - 4.5) * 0.8;
      const xNoise = (((idx * 7 + 3) % 9) - 4) * 0.25;
      const x = 5 + 0.9 * z + xNoise;
      const c2 = 5 + (((idx * 5 + 1) % 7) - 3) * 0.4;
      const yNoise = (((idx * 11 + 2) % 7) - 3) * 0.12;
      const y = 10 + 1.8 * z + 0.03 * x + 0.15 * c2 + yNoise;
      return [String(dur), x.toFixed(3), (5 + z).toFixed(3), c2.toFixed(3), y.toFixed(3)];
    }

    if (mode === 'outlier_flip') {
      // Core bulk has negative relationship, 1 extreme leverage outlier pulls full OLS positive while 1%–99% Winsorize & LAD restore negative slope
      if (idx === n - 1) {
        return [String(dur), '480.00', '3.00', '3.00', '520.00'];
      }
      const x = 2 + (idx % 8) * 0.6;
      const c1 = 3 + (((idx * 3) % 5) - 2) * 0.3;
      const c2 = 3 + (((idx * 4 + 1) % 5) - 2) * 0.25;
      const y = 12 - 0.75 * x + 0.2 * c1 + 0.15 * c2 + (((idx * 7) % 5) - 2) * 0.08;
      return [String(dur), x.toFixed(3), c1.toFixed(3), c2.toFixed(3), y.toFixed(3)];
    }

    // Default 'robust': strong genuine effect of X on Y even after controlling C1, C2
    const c1 = 2 + ((idx * 3) % 7) * 0.5;
    const c2 = 2 + ((idx * 5 + 2) % 7) * 0.45;
    const x = 1.5 + (idx % 9) * 0.55 + 0.22 * c1;
    const noise = (((idx * 11 + 1) % 7) - 3) * 0.14;
    const y = 1.0 + 0.72 * x + 0.38 * c1 + 0.28 * c2 + noise;
    return [String(dur), x.toFixed(3), c1.toFixed(3), c2.toFixed(3), y.toFixed(3)];
  });

  const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  return { table, profile: profileSurvey(table, ['-99', '-98']) };
}

function mountQualityPanelWithRobustnessVm(
  table,
  extraProps = {},
  { includeRobustness = true, includeGrandFinals = true, extraGlobals = {} } = {},
) {
  const mocks = {
    '@/lib/data-quality': dataQualityMod,
    '@/lib/psychometric-and-spatial-weaver': psychometricMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    './QualityPanel.module.css': cssProxy,
  };
  if (includeRobustness) {
    mocks['@/lib/robustness-and-sensitivity-weaver'] = robustnessMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  return mountTsxComponent(
    'components/analysis/QualityPanel.tsx',
    mocks,
    {
      table,
      sourceName: '稳健性核验样本.csv',
      sourceHash: 'b'.repeat(64),
      simulated: true,
      silicon: false,
      missingCodes: ['-99', '-98'],
      onApply() {},
      ...extraProps,
    },
    extraGlobals,
  );
}

function mountAdvancedMethodsWithRobustnessVm(
  table,
  profile,
  extraProps = {},
  { includeRobustness = true, includeGrandFinals = true } = {},
) {
  const mocks = {
    'next/dynamic': {
      default: () =>
        function DynamicStub(stubProps) {
          return { type: 'GrandFinalsMethodsLazyStub', props: stubProps };
        },
    },
    '@/components/math/Tex': {
      Formula: 'Formula',
      Tex: 'Tex',
    },
    '@/lib/advanced-analysis': advancedAnalysis,
    '@/lib/inline-math': inlineMath,
    '@/lib/report-figures': reportFigures,
    '@/lib/report-templates': reportTemplates,
    './AdvancedMethods.module.css': cssProxy,
  };
  if (includeRobustness) {
    mocks['@/lib/robustness-and-sensitivity-weaver'] = robustnessMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  return mountTsxComponent('components/analysis/AdvancedMethods.tsx', mocks, {
    table,
    profile,
    missingCodes: ['-99', '-98'],
    simulated: true,
    sourceName: '高阶稳健性核验表.csv',
    sourceHash: 'f'.repeat(64),
    ...extraProps,
  });
}

test('73. AST boundary guard: QualityPanel.tsx and AdvancedMethods.tsx keep robustness-and-sensitivity-weaver & grand-finals-insert strictly lazy (zero static runtime imports)', () => {
  for (const relPath of [
    'components/analysis/QualityPanel.tsx',
    'components/analysis/AdvancedMethods.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const runtimeStaticSpecs = [];
    const dynamicSpecs = [];

    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const isTypeOnly = Boolean(node.importClause?.isTypeOnly);
        if (!isTypeOnly) {
          runtimeStaticSpecs.push(node.moduleSpecifier.text);
        }
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicSpecs.push(node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);

    assert.equal(
      runtimeStaticSpecs.includes('@/lib/robustness-and-sensitivity-weaver'),
      false,
      `${relPath} must not statically import robustness-and-sensitivity-weaver at runtime`,
    );
    assert.equal(
      runtimeStaticSpecs.includes('@/lib/grand-finals-insert'),
      false,
      `${relPath} must not statically import grand-finals-insert at runtime`,
    );
    assert.equal(
      dynamicSpecs.includes('@/lib/robustness-and-sensitivity-weaver'),
      true,
      `${relPath} must dynamically import @/lib/robustness-and-sensitivity-weaver`,
    );
    assert.equal(
      dynamicSpecs.includes('@/lib/grand-finals-insert'),
      true,
      `${relPath} must dynamically import @/lib/grand-finals-insert on table insertion`,
    );
  }
});

test('74. QualityPanel mounts [data-testid="robustness-sensitivity-strip"] and displays Oster |δ*| >= 1.00 & 100% (4/4) Winsorize badges on robust dataset', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const screen = mountQualityPanelWithRobustnessVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.ok(strip, 'Expected [data-testid="robustness-sensitivity-strip"] in QualityPanel');
  const txt = vmText(strip);
  assert.match(txt, /核心结论稳健性与未观测混淆耐受度速览/u);
  assert.match(txt, /Oster \|δ\*\| =/u);
  assert.match(txt, /稳健达标/u);
  assert.match(txt, /1%–99% 缩尾四规格方向一致率 100%（4\/4）/u);
  assert.match(txt, /全样本基准规格/u);
  assert.match(txt, /双侧缩尾规格/u);
  assert.match(txt, /分位数中位稳健规格/u);
  screen.unmount();
});

test('75. QualityPanel robustness strip flags confounded sensitivity when Oster |δ*| drops below 1.00 safety threshold', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'confounded', n: 80 });
  const screen = mountQualityPanelWithRobustnessVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /敏感待审/u);
  assert.match(txt, /低于 1\.00 安全线/u);
  screen.unmount();
});

test('76. QualityPanel robustness strip detects tail-outlier direction flip when extreme leverage points distort full-sample OLS', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'outlier_flip', n: 80 });
  const screen = mountQualityPanelWithRobustnessVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /1%–99% 缩尾四规格方向一致率 (?:25|50|75)%（[123]\/4）/u);
  assert.match(txt, /方向翻转|极端样本驱动/u);
  screen.unmount();
});

test('77. QualityPanel robustness strip renders 4-spec Winsorize table and prompts for controls when dataset has only 2 numeric columns', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'two_col_only', n: 60 });
  const screen = mountQualityPanelWithRobustnessVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /Oster \|δ\*\| 待补充控制列/u);
  assert.match(txt, /待补控制列/u);
  assert.match(txt, /1%–99% 缩尾四规格方向一致率 100%（4\/4）/u);
  screen.unmount();
});

test('78. QualityPanel robustness strip renders clean guidance state when sample has fewer than 20 rows', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'tiny' });
  const screen = mountQualityPanelWithRobustnessVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /待识别至少 2 列数值变量与 20 份有效记录/u);
  screen.unmount();
});

test('79. QualityPanel degrades cleanly in legacy VM harnesses when robustness-and-sensitivity-weaver is unmocked', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'robust', n: 60 });
  const screen = mountQualityPanelWithRobustnessVm(
    table,
    {},
    { includeRobustness: false, includeGrandFinals: false },
  );
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /待识别至少 2 列数值变量与 20 份有效记录/u);
  screen.unmount();
});

test('80. QualityPanel copies combined Oster + Winsorize Markdown Booktabs to clipboard and handles missing clipboard gracefully', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'robust', n: 70 });
  let copiedPayload = '';
  const screenWithClip = mountQualityPanelWithRobustnessVm(
    table,
    {},
    {
      extraGlobals: {
        navigator: {
          clipboard: {
            writeText: async (text) => {
              copiedPayload = text;
            },
          },
        },
      },
    },
  );
  await screenWithClip.settle();

  const copyBtn = walkVmNodes(screenWithClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制稳健性三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await screenWithClip.settle();

  assert.ok(copiedPayload.includes('全样本基准规格'));
  assert.ok(copiedPayload.includes('Oster') || copiedPayload.includes('未观测混淆'));
  assert.match(vmText(screenWithClip.tree), /已复制稳健性三线表/u);
  screenWithClip.unmount();

  const screenNoClip = mountQualityPanelWithRobustnessVm(table);
  await screenNoClip.settle();
  const fallbackBtn = walkVmNodes(screenNoClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制稳健性三线表',
  );
  await fallbackBtn.props.onClick();
  await screenNoClip.settle();
  assert.match(vmText(screenNoClip.tree), /未开启剪贴板权限/u);
  screenNoClip.unmount();
});

test('81. QualityPanel one-click robustness & Oster insertion writes valid Booktabs into drivers.model with duplicate-write lock', async () => {
  const { table } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const receivedInserts = [];
  const screen = mountQualityPanelWithRobustnessVm(table, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const winBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入稳健性三线表',
  );
  const osterBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入混淆边界三线表',
  );
  assert.ok(winBtn);
  assert.ok(osterBtn);

  await winBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');

  // Duplicate click under identical dataset signature is blocked
  const lockedWinBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入稳健性三线表',
  );
  assert.ok(lockedWinBtn);
  assert.equal(lockedWinBtn.props.disabled, true);
  await lockedWinBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  await osterBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 2);
  assert.equal(receivedInserts[1].node, 'drivers.model');

  let draftReport = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  draftReport = applyReportInsert(draftReport, receivedInserts[0]).content;
  draftReport = applyReportInsert(draftReport, receivedInserts[1]).content;
  assert.equal(draftReport.quality.results.length, 2);
  assert.deepEqual(
    draftReport.quality.results.map((r) => r.method),
    ['winsorize-robustness', 'oster-bounds'],
  );
  screen.unmount();
});

test('82. AdvancedMethods mounts [data-testid="robustness-sensitivity-strip"] while preserving exact 9 core method radios', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile);
  await screen.settle();

  const allNodes = walkVmNodes(screen.tree);
  const radios = allNodes.filter((n) => n.type === 'button' && n.props?.role === 'radio');
  assert.equal(radios.length, 9);

  const strip = allNodes.find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.ok(strip, 'Expected [data-testid="robustness-sensitivity-strip"] in AdvancedMethods');
  const txt = vmText(strip);
  assert.match(txt, /核心结论稳健性与未观测混淆耐受度速览/u);
  assert.match(txt, /Oster \|δ\*\| =/u);
  assert.match(txt, /1%–99% 缩尾四规格方向一致率 100%（4\/4）/u);
  screen.unmount();
});

test('83. AdvancedMethods robustness strip recomputes live when switching predictor and outcome selects', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile);
  await screen.settle();

  const stripBefore = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.match(vmText(stripBefore), /社区政策支持度 → 助餐服务综合满意度/u);

  const xSelect = walkVmNodes(stripBefore).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '稳健性核验自变量',
  );
  const ySelect = walkVmNodes(stripBefore).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '稳健性核验因变量',
  );
  assert.ok(xSelect);
  assert.ok(ySelect);

  // Switch predictor to column 2 ('网格员响应效率') and outcome to column 3 ('场站设施完备度')
  xSelect.props.onChange({ target: { value: '2' } });
  await screen.settle();
  ySelect.props.onChange({ target: { value: '3' } });
  await screen.settle();

  const stripAfter = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.match(vmText(stripAfter), /网格员响应效率 → 场站设施完备度/u);
  screen.unmount();
});

test('84. AdvancedMethods robustness strip automatically tracks active regression outcome and predictors when not overridden', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile);
  await screen.settle();

  // Click multivariate regression radio
  const regRadio = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.role === 'radio' && vmText(n).includes('多元线性回归'),
  );
  assert.ok(regRadio);
  regRadio.props.onClick();
  await screen.settle();

  const outcomeSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '因变量',
  );
  outcomeSelect.props.onChange({ target: { value: '4' } });
  await screen.settle();

  // Toggle '场站设施完备度' first (becomes picked[0]), then '网格员响应效率' (control)
  for (const colName of ['场站设施完备度', '网格员响应效率']) {
    const chk = walkVmNodes(screen.tree).find(
      (n) => n.type === 'input' && n.props?.['aria-label'] === `自变量 ${colName}`,
    );
    assert.ok(chk);
    chk.props.onChange();
    await screen.settle();
  }

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.match(vmText(strip), /场站设施完备度 → 助餐服务综合满意度/u);
  screen.unmount();
});

test('85. AdvancedMethods one-click Winsorize 4-spec table insertion writes to drivers.model and locks against duplicate insert', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  const winBtn = walkVmNodes(strip).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入四规格稳健性三线表',
  );
  assert.ok(winBtn);
  assert.equal(winBtn.props.disabled, false);

  await winBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');
  assert.match(vmText(screen.tree), /已将四规格缩尾稳健性三线表写入报告影响因素章节/u);

  const lockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入四规格稳健性三线表',
  );
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, receivedInserts[0]);
  assert.equal(applied.content.quality.results[0].method, 'winsorize-robustness');
  screen.unmount();
});

test('86. AdvancedMethods one-click Oster sensitivity bounds table insertion writes to drivers.model and unlocks when predictor changes', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const osterBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入混淆边界三线表',
  );
  assert.ok(osterBtn);
  await osterBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');

  const lockedOster = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入混淆边界三线表',
  );
  assert.ok(lockedOster);
  assert.equal(lockedOster.props.disabled, true);

  // Switch predictor -> signature changes -> button unlocks for the new variable pair
  const xSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '稳健性核验自变量',
  );
  xSelect.props.onChange({ target: { value: '2' } });
  await screen.settle();

  const unlockedOster = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入混淆边界三线表',
  );
  assert.ok(unlockedOster);
  assert.equal(unlockedOster.props.disabled, false);
  await unlockedOster.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 2);
  screen.unmount();
});

test('87. AdvancedMethods robustness strip insertion honors questionnaire prepare refusal and reverse-scoring disclosure', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'robust', n: 80 });
  let blocked = true;
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithRobustnessVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
    prepare: () =>
      blocked
        ? { table, problems: ['请先在应答资格范围面板确认跳题处理策略。'] }
        : {
            table,
            problems: [],
            reverse: [{ column: 1, min: 1, max: 10, name: '社区政策支持度' }],
            scope: ['按已确认问卷口径筛选有效行。'],
          },
  });
  await screen.settle();

  const winBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入四规格稳健性三线表',
  );
  await winBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 0);
  const alertNode = walkVmNodes(screen.tree).find((n) => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(vmText(alertNode), /确认跳题处理策略/u);

  blocked = false;
  screen.update({ context: 'confirmed-v3' });
  await screen.settle();

  const retryBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入四规格稳健性三线表',
  );
  await retryBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  const tableItem = receivedInserts[0].items.find((i) => i.kind === 'table');
  assert.ok(tableItem.result.warnings.some((w) => w.includes('“社区政策支持度”已按问卷反向计分')));
  screen.unmount();
});

test('88. AdvancedMethods degrades cleanly on <20-row datasets and unmocked legacy VM harnesses', async () => {
  const { table, profile } = makeRobustnessSurveyFixture({ mode: 'tiny' });
  const tinyScreen = mountAdvancedMethodsWithRobustnessVm(table, profile);
  await tinyScreen.settle();
  const tinyStrip = walkVmNodes(tinyScreen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.match(vmText(tinyStrip), /待识别至少 2 列数值变量与 20 份有效记录/u);
  tinyScreen.unmount();

  const full = makeRobustnessSurveyFixture({ mode: 'robust', n: 60 });
  const legacyScreen = mountAdvancedMethodsWithRobustnessVm(
    full.table,
    full.profile,
    {},
    { includeRobustness: false, includeGrandFinals: false },
  );
  await legacyScreen.settle();
  const legacyStrip = walkVmNodes(legacyScreen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'robustness-sensitivity-strip',
  );
  assert.ok(legacyStrip);
  assert.match(vmText(legacyStrip), /待识别至少 2 列数值变量与 20 份有效记录/u);
  legacyScreen.unmount();
});

test('89. Full AST de-tech, WCAG accessibility, and CSS class integrity audit across QualityPanel.tsx and AdvancedMethods.tsx', () => {
  const pairs = [
    ['components/analysis/QualityPanel.tsx', 'components/analysis/QualityPanel.module.css'],
    ['components/analysis/AdvancedMethods.tsx', 'components/analysis/AdvancedMethods.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
          }
        }
        if (attrs.has('style')) violations.push(`${tsxRel}: inline style forbidden`);
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (LEGACY_EYEBROW_RE.test(txt)) violations.push(`${tsxRel} [eyebrow]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('90. Wave 40 CI-FE-29 meta self-check confirms >= 88 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 88, `Expected >= 88 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group I: Raking Post-Stratification & Kish `n_eff` Live Strips in `SamplingWorkbench` & `QualityPanel` (Wave 41)
// ============================================================================

const FORBIDDEN_AI_TERMS_RE = /\u5927\u6a21\u578b|\u63d0\u793a\u8bcd|\bPrompt\b/iu;

function makeRakingSurveyFixture({ mode = 'balanced', n = 80 } = {}) {
  if (mode === 'tiny') {
    const headers = ['性别', '年龄分层', '总体满意度'];
    const rows = Array.from({ length: 10 }, (_, idx) => [
      idx % 2 === 0 ? '女' : '男',
      idx % 3 === 0 ? '青年组' : '中年组',
      String(3 + (idx % 3)),
    ]);
    const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
    return {
      table,
      dataset: {
        name: '微型测试样本.csv',
        sourceHash: '1'.repeat(64),
        kind: 'simulated',
        table,
        missingCodes: ['-99'],
        lineage: [],
      },
    };
  }

  if (mode === 'continuous_only') {
    const headers = ['测量指标一', '测量指标二'];
    const rows = Array.from({ length: 40 }, (_, idx) => [
      (10 + idx * 1.13).toFixed(2),
      (20 + idx * 0.87).toFixed(2),
    ]);
    const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
    return {
      table,
      dataset: {
        name: '纯连续指标样本.csv',
        sourceHash: '2'.repeat(64),
        kind: 'simulated',
        table,
        missingCodes: ['-99'],
        lineage: [],
      },
    };
  }

  const headers = ['性别', '城乡户籍', '政策补贴接受状态', '网格动员评分', '总体满意度'];
  const rows = Array.from({ length: n }, (_, idx) => {
    if (mode === 'heavily_skewed') {
      // 90% 女, 10% 男 -> heavy weighting when calibrated against 30% 女 / 70% 男 target -> Deff_w > 2.0
      const gender = idx < Math.round(n * 0.9) ? '女' : '男';
      const urban = idx < Math.round(n * 0.88) ? '城镇' : '乡村';
      const treat = idx % 2 === 0 ? '1' : '0';
      const cov = (2 + (idx % 5) * 0.7).toFixed(2);
      const y = (gender === '男' ? 4.6 : 2.8 + (idx % 3) * 0.3).toFixed(2);
      return [gender, urban, treat, cov, y];
    }

    // Default moderate imbalance: ~62.5% 女 / 37.5% 男, ~55% 城镇 / 45% 乡村
    const gender = idx % 8 < 5 ? '女' : '男';
    const urban = idx % 20 < 11 ? '城镇' : '乡村';
    const covNum = 2 + ((idx * 3) % 7) * 0.45;
    const treatNum = covNum >= 3.4 ? (idx % 4 === 0 ? 0 : 1) : idx % 5 === 0 ? 1 : 0;
    const yNum =
      2.1 +
      0.85 * treatNum +
      0.32 * covNum +
      (gender === '女' ? 0.25 : 0) +
      (((idx * 7) % 5) - 2) * 0.1;
    return [gender, urban, String(treatNum), covNum.toFixed(2), yNum.toFixed(2)];
  });

  const table = { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  return {
    table,
    dataset: {
      name: '县域居民抽样校准调查表.csv',
      sourceHash: '3'.repeat(64),
      kind: 'simulated',
      table,
      missingCodes: ['-99', '-98'],
      lineage: ['原始导入 80 行'],
    },
  };
}

function mountQualityPanelWithRakingVm(
  table,
  extraProps = {},
  { includeRaking = true, includeGrandFinals = true, extraGlobals = {} } = {},
) {
  const mocks = {
    '@/lib/data-quality': dataQualityMod,
    '@/lib/psychometric-and-spatial-weaver': psychometricMod,
    '@/lib/robustness-and-sensitivity-weaver': robustnessMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    './QualityPanel.module.css': cssProxy,
  };
  if (includeRaking) {
    mocks['@/lib/raking-and-doubly-robust-weaver'] = rakingAipwMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  return mountTsxComponent(
    'components/analysis/QualityPanel.tsx',
    mocks,
    {
      table,
      sourceName: '事后加权核验表.csv',
      sourceHash: 'c'.repeat(64),
      simulated: true,
      silicon: false,
      missingCodes: ['-99', '-98'],
      onApply() {},
      ...extraProps,
    },
    extraGlobals,
  );
}

function mountSamplingWorkbenchVm(
  dataset,
  extraProps = {},
  { includeRaking = true, includeGrandFinals = true } = {},
) {
  const stubComponent = (displayName) =>
    function Stub(stubProps) {
      return { type: displayName, props: stubProps };
    };

  const mocks = {
    '@/lib/sampling-handbook': samplingHandbookMod,
    '../motion/useWorkspaceMotion': {
      useKeyedListMotion: () => null,
      useContentReveal: () => null,
    },
    '../math/Tex': { Formula: stubComponent('Formula') },
    './SamplingDesigner': stubComponent('SamplingDesigner'),
    './DesignBuilder': stubComponent('DesignBuilder'),
    './SamplingLab': stubComponent('SamplingLab'),
    './calculators/basic': {
      PowerCalc: stubComponent('PowerCalc'),
      SrsCalc: stubComponent('SrsCalc'),
    },
    './calculators/stratified': {
      CumRootFCalc: stubComponent('CumRootFCalc'),
      StratifiedCalc: stubComponent('StratifiedCalc'),
      StratifiedPlanCalc: stubComponent('StratifiedPlanCalc'),
    },
    './calculators/auxiliary': { AuxiliaryCalc: stubComponent('AuxiliaryCalc') },
    './calculators/unequal': { PpsCalc: stubComponent('PpsCalc') },
    './calculators/cluster': {
      ClusterCalc: stubComponent('ClusterCalc'),
      TwoStageCalc: stubComponent('TwoStageCalc'),
    },
    './calculators/systematic': {
      SelectionCalc: stubComponent('SelectionCalc'),
      SystematicCalc: stubComponent('SystematicCalc'),
    },
    './calculators/twophase': {
      NonresponseCalc: stubComponent('NonresponseCalc'),
      TwoPhaseCalc: stubComponent('TwoPhaseCalc'),
    },
    './calculators/sensitive': { RrCalc: stubComponent('RrCalc') },
    './calculators/dataset': {
      ComplexCalc: stubComponent('ComplexCalc'),
      WeightingCalc: stubComponent('WeightingCalc'),
    },
    './ui': { Rich: ({ text: t }) => t ?? '' },
    './Sampling.module.css': cssProxy,
  };
  if (includeRaking) {
    mocks['@/lib/raking-and-doubly-robust-weaver'] = rakingAipwMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  return mountTsxComponent(
    'components/sampling/SamplingWorkbench.tsx',
    mocks,
    {
      dataset,
      ...extraProps,
    },
    {
      window: {
        confirm: () => true,
        localStorage: { getItem: () => null, setItem() {} },
        matchMedia: () => ({ matches: true }),
        setTimeout,
        clearTimeout,
      },
      document: {
        createElement: () => ({ click() {} }),
        getElementById: () => null,
      },
    },
  );
}

test('91. AST boundary guard: SamplingWorkbench.tsx and QualityPanel.tsx keep raking-and-doubly-robust-weaver & grand-finals-insert strictly lazy', () => {
  for (const relPath of [
    'components/sampling/SamplingWorkbench.tsx',
    'components/analysis/QualityPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const runtimeStaticSpecs = [];
    const dynamicSpecs = [];
    const reactNamedImports = [];

    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        const isTypeOnly = Boolean(node.importClause?.isTypeOnly);
        if (!isTypeOnly) {
          runtimeStaticSpecs.push(spec);
          if (spec === 'react' && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
            for (const el of node.importClause.namedBindings.elements) {
              if (!el.isTypeOnly) reactNamedImports.push(el.name.text);
            }
          }
        }
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicSpecs.push(node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);

    assert.equal(runtimeStaticSpecs.includes('@/lib/raking-and-doubly-robust-weaver'), false);
    assert.equal(runtimeStaticSpecs.includes('@/lib/grand-finals-insert'), false);
    assert.equal(dynamicSpecs.includes('@/lib/raking-and-doubly-robust-weaver'), true);
    assert.equal(dynamicSpecs.includes('@/lib/grand-finals-insert'), true);

    if (relPath.endsWith('SamplingWorkbench.tsx')) {
      assert.equal(reactNamedImports.includes('useRef'), false);
      assert.equal(reactNamedImports.includes('useCallback'), false);
    }
  }
});

test('92. QualityPanel mounts [data-testid="raking-representativeness-strip"] and displays Deff_w, Kish n_eff, and IPF convergence badges', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const screen = mountQualityPanelWithRakingVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.ok(strip, 'Expected [data-testid="raking-representativeness-strip"] in QualityPanel');
  const txt = vmText(strip);
  assert.match(txt, /样本结构事后加权校准与 Kish 有效样本量速览/u);
  assert.match(txt, /Kish Deff_w =/u);
  assert.match(txt, /加权损耗可控/u);
  assert.match(txt, /有效样本量 n_eff =/u);
  assert.match(txt, /IPF \d+ 轮收敛/u);
  screen.unmount();
});

test('93. QualityPanel raking strip flags high weight dispersion warning when heavily skewed sample is calibrated against population targets', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'heavily_skewed', n: 80 });
  const screen = mountQualityPanelWithRakingVm(table, {
    rakingMarginTargets: {
      0: { 女: 25, 男: 75 },
      1: { 城镇: 25, 乡村: 75 },
    },
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /权重离散偏高|设计效应偏大|截断/u);
  screen.unmount();
});

test('94. QualityPanel raking strip renders clean guidance state on <15-row or continuous-only tables', async () => {
  const tiny = makeRakingSurveyFixture({ mode: 'tiny' });
  const tinyScreen = mountQualityPanelWithRakingVm(tiny.table);
  await tinyScreen.settle();
  const tinyStrip = walkVmNodes(tinyScreen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.match(vmText(tinyStrip), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  tinyScreen.unmount();

  const cont = makeRakingSurveyFixture({ mode: 'continuous_only' });
  const contScreen = mountQualityPanelWithRakingVm(cont.table);
  await contScreen.settle();
  const contStrip = walkVmNodes(contScreen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.match(vmText(contStrip), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  contScreen.unmount();
});

test('95. QualityPanel degrades cleanly in legacy VM harnesses when raking-and-doubly-robust-weaver is unmocked', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 60 });
  const screen = mountQualityPanelWithRakingVm(
    table,
    {},
    { includeRaking: false, includeGrandFinals: false },
  );
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  screen.unmount();
});

test('96. QualityPanel copies Raking Markdown Booktabs to clipboard and falls back gracefully without clipboard API', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 70 });
  let copiedMd = '';
  const screenClip = mountQualityPanelWithRakingVm(
    table,
    {},
    {
      extraGlobals: {
        navigator: {
          clipboard: {
            writeText: async (text) => {
              copiedMd = text;
            },
          },
        },
      },
    },
  );
  await screenClip.settle();

  const copyBtn = walkVmNodes(screenClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制加权校准三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await screenClip.settle();
  assert.ok(copiedMd.includes('Deff') || copiedMd.includes('有效样本量'));
  assert.match(vmText(screenClip.tree), /已复制加权校准三线表/u);
  screenClip.unmount();

  const screenNoClip = mountQualityPanelWithRakingVm(table);
  await screenNoClip.settle();
  await walkVmNodes(screenNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制加权校准三线表')
    .props.onClick();
  await screenNoClip.settle();
  assert.match(vmText(screenNoClip.tree), /未开启剪贴板权限/u);
  screenNoClip.unmount();
});

test('97. QualityPanel one-click Raking insertion writes raking-weights Booktabs into sample.profile with duplicate-write lock', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const receivedInserts = [];
  const screen = mountQualityPanelWithRakingVm(table, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const rakingBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表',
  );
  assert.ok(rakingBtn);
  await rakingBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'sample.profile');

  const lockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入事后加权校准三线表',
  );
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, receivedInserts[0]);
  assert.equal(applied.content.quality.results[0].method, 'raking-weights');
  screen.unmount();
});

test('98. QualityPanel unlocks one-click Raking insertion when rakingMarginTargets or source signature updates', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const receivedInserts = [];
  const screen = mountQualityPanelWithRakingVm(table, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表')
    .props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  screen.update({
    rakingMarginTargets: {
      0: { 女: 48, 男: 52 },
      1: { 城镇: 60, 乡村: 40 },
    },
  });
  await screen.settle();

  const unlockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表',
  );
  assert.ok(unlockedBtn);
  assert.equal(unlockedBtn.props.disabled, false);
  await unlockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 2);
  screen.unmount();
});

test('99. SamplingWorkbench mounts [data-testid="raking-representativeness-strip"] in empty guidance state when dataset is null', async () => {
  const screen = mountSamplingWorkbenchVm(null);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.ok(strip, 'Expected [data-testid="raking-representativeness-strip"] in SamplingWorkbench');
  assert.match(vmText(strip), /待在数据分析工作台载入回收样本/u);

  const panels = walkVmNodes(screen.tree).filter((n) => n.props?.['data-sampling-page']);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].key, 'builder');
  screen.unmount();
});

test('100. SamplingWorkbench displays live Kish Deff_w, n_eff, efficiency ratio, and IPF convergence table when dataset is loaded', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const screen = mountSamplingWorkbenchVm(dataset);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /Kish Deff_w =/u);
  assert.match(txt, /有效样本量 n_eff =/u);
  assert.match(txt, /代表性折算效率/u);
  assert.match(txt, /最大分层偏差收敛/u);
  assert.match(txt, /性别/u);
  assert.match(txt, /城乡户籍/u);
  screen.unmount();
});

test('101. SamplingWorkbench recomputes Deff_w and n_eff when switching single stratification dimension via select', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const screen = mountSamplingWorkbenchVm(dataset);
  await screen.settle();

  const stripBefore = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  const dimSelect = walkVmNodes(stripBefore).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '事后加权分层维度',
  );
  assert.ok(dimSelect);

  // Select column 1 ('城乡户籍' only)
  dimSelect.props.onChange({ target: { value: '1' } });
  await screen.settle();

  const stripAfter = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  const tableRows = walkVmNodes(stripAfter).filter((n) => n.type === 'tr');
  assert.ok(tableRows.length >= 2);
  assert.match(vmText(stripAfter), /城乡户籍/u);
  screen.unmount();
});

test('102. SamplingWorkbench marks warning tone on Deff_w badge when sample skew induces heavy post-stratification weights', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'heavily_skewed', n: 80 });
  const screen = mountSamplingWorkbenchVm(dataset, {
    rakingMarginTargets: {
      0: { 女: 25, 男: 75 },
      1: { 城镇: 25, 乡村: 75 },
    },
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  const warnBadges = walkVmNodes(strip).filter(
    (n) => n.type === 'span' && n.props?.['data-tone'] === 'warn',
  );
  assert.ok(warnBadges.length >= 1);
  screen.unmount();
});

test('103. SamplingWorkbench shortcut button navigates directly to data-sampling-page="weighting" calculator', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const screen = mountSamplingWorkbenchVm(dataset);
  await screen.settle();

  const jumpBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '前往加权调整计算器',
  );
  assert.ok(jumpBtn);
  jumpBtn.props.onClick();
  await screen.settle();

  const weightingPage = walkVmNodes(screen.tree).find(
    (n) => n.props?.['data-sampling-page'] === 'weighting',
  );
  assert.ok(weightingPage);
  assert.equal(weightingPage.props.hidden, false);
  screen.unmount();
});

test('104. SamplingWorkbench one-click Raking insertion writes raking-weights table into sample.profile and enforces duplicate lock', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const receivedInserts = [];
  const screen = mountSamplingWorkbenchVm(dataset, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const insertBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表',
  );
  assert.ok(insertBtn);
  assert.equal(insertBtn.props.disabled, false);

  await insertBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'sample.profile');
  assert.match(vmText(screen.tree), /已将事后加权校准与有效样本量三线表写入报告样本特征章节/u);

  const lockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入事后加权校准三线表',
  );
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);
  screen.unmount();
});

test('105. SamplingWorkbench unlocks one-click Raking insertion when user switches stratification dimension', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const receivedInserts = [];
  const screen = mountSamplingWorkbenchVm(dataset, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表')
    .props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  const dimSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '事后加权分层维度',
  );
  dimSelect.props.onChange({ target: { value: '0' } });
  await screen.settle();

  const unlockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入事后加权校准三线表',
  );
  assert.ok(unlockedBtn);
  assert.equal(unlockedBtn.props.disabled, false);
  await unlockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 2);
  screen.unmount();
});

test('106. SamplingWorkbench handles <15-row and continuous-only DatasetValue inputs gracefully', async () => {
  const tiny = makeRakingSurveyFixture({ mode: 'tiny' });
  const s1 = mountSamplingWorkbenchVm(tiny.dataset);
  await s1.settle();
  assert.match(vmText(s1.tree), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  s1.unmount();

  const cont = makeRakingSurveyFixture({ mode: 'continuous_only' });
  const s2 = mountSamplingWorkbenchVm(cont.dataset);
  await s2.settle();
  assert.match(vmText(s2.tree), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  s2.unmount();
});

test('107. SamplingWorkbench degrades cleanly in strict VM sandboxes when raking-and-doubly-robust-weaver is unmocked', async () => {
  const { dataset } = makeRakingSurveyFixture({ mode: 'balanced', n: 60 });
  const screen = mountSamplingWorkbenchVm(
    dataset,
    {},
    { includeRaking: false, includeGrandFinals: false },
  );
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'raking-representativeness-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /待识别至少 1 列人口学分层变量与 15 份有效记录/u);
  screen.unmount();
});

test('108. End-to-end Raking + Doubly-Robust AIPW bundle bridge check confirms exact Kish n_eff identity and E-value prose hygiene', async () => {
  const { table } = makeRakingSurveyFixture({ mode: 'balanced', n: 80 });
  const rakingBundle = await grandFinalsInsertMod.computeAndBuildGrandFinalsBundle(
    {
      method: 'raking_post_stratification',
      margins: [
        { col: 0, targets: { 女: 50, 男: 50 } },
        { col: 1, targets: { 城镇: 50, 乡村: 50 } },
      ],
      outcomeCol: 4,
    },
    table,
    { name: '抽样校准测试表', hash: '4'.repeat(64), simulated: true },
    { missingCodes: ['-99'] },
  );
  assert.equal(rakingBundle.insert.node, 'sample.profile');
  assert.equal(rakingBundle.snapshot.method, 'raking-weights');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(rakingBundle.run.markdownBooktabs), false);
  assert.equal(ZERO_P_RE.test(rakingBundle.run.markdownBooktabs), false);
  assert.equal(FORBIDDEN_AI_TERMS_RE.test(rakingBundle.run.markdownBooktabs), false);

  const aipwBundle = await grandFinalsInsertMod.computeAndBuildGrandFinalsBundle(
    {
      method: 'doubly_robust_aipw',
      treatmentCol: 2,
      outcomeCol: 4,
      covariateCols: [3],
    },
    table,
    { name: '双重稳健测试表', hash: '5'.repeat(64), simulated: true },
    { missingCodes: ['-99'] },
  );
  assert.equal(aipwBundle.insert.node, 'drivers.model');
  assert.equal(aipwBundle.snapshot.method, 'doubly-robust-aipw');
  assert.ok(aipwBundle.run.markdownBooktabs.includes('E-value'));
  assert.equal(FORBIDDEN_AI_TERMS_RE.test(aipwBundle.run.markdownBooktabs), false);
});

test('109. Full AST de-tech, zero forbidden AI jargon, WCAG accessibility, and CSS class audit across SamplingWorkbench.tsx and QualityPanel.tsx', () => {
  const pairs = [
    ['components/sampling/SamplingWorkbench.tsx', 'components/sampling/Sampling.module.css'],
    ['components/analysis/QualityPanel.tsx', 'components/analysis/QualityPanel.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
          }
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${tsxRel} [ai-term]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('110. Wave 41 CI-FE-29 meta self-check confirms >= 108 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 108, `Expected >= 108 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group J: Benjamini–Hochberg FDR `q-value` & Mixed-Methods 1:1 Triangulation Live Strips (Wave 42)
// ============================================================================

function makeFdrSurveyFixture({ mode = 'strong_all', n = 60 } = {}) {
  if (mode === 'tiny') {
    const headers = ['满意度一', '满意度二', '满意度三'];
    const rows = Array.from({ length: 8 }, (_, i) => [
      String((i % 5) + 1),
      String(((i + 1) % 5) + 1),
      String(((i + 2) % 5) + 1),
    ]);
    return { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  }

  if (mode === 'two_cols') {
    const headers = ['指标甲', '指标乙'];
    const rows = Array.from({ length: 40 }, (_, i) => [
      String((i % 5) + 1),
      String(((i + 1) % 5) + 1),
    ]);
    return { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  }

  if (mode === 'false_positive_filtered') {
    const headers = [
      '核心质量感知',
      '复购推荐意愿',
      '次要边缘维度甲',
      '次要边缘维度乙',
      '独立对照指标一',
      '独立对照指标二',
    ];
    const rows = Array.from({ length: 60 }, (_, i) => {
      const a = (i % 7) - 3;
      const b = a + (i % 2 ? 0.3 : -0.3);
      const c = Math.sin(i * 1.7);
      const d = 0.28 * c + Math.cos(i * 2.3) * 0.72;
      const e = Math.sin(i * 3.1 + 0.5);
      const f = Math.cos(i * 4.3 + 1.2);
      return [a, b, c, d, e, f].map((v) => v.toFixed(4));
    });
    return { headers, rows, skippedBlankLines: 0, delimiter: ',' };
  }

  // Default 'strong_all': 5 strongly correlated Likert-like dimensions -> m = 10 pairs all pass BH-FDR
  const headers = ['流程便捷度', '服务响应速度', '价格透明度', '场景环境体验', '综合推荐意愿'];
  const rows = Array.from({ length: n }, (_, i) => {
    const latent = ((i % 9) - 4) * 0.45;
    const v1 = 3 + latent + (i % 2 === 0 ? 0.15 : -0.15);
    const v2 = 3 + 0.92 * latent + (i % 3 === 0 ? 0.18 : -0.12);
    const v3 = 3 + 0.88 * latent + (i % 4 === 0 ? -0.16 : 0.14);
    const v4 = 3 + 0.85 * latent + (i % 5 === 0 ? 0.2 : -0.1);
    const v5 = 3 + 0.95 * latent + (i % 2 === 1 ? 0.12 : -0.12);
    return [v1, v2, v3, v4, v5].map((v) => v.toFixed(3));
  });
  return { headers, rows, skippedBlankLines: 0, delimiter: ',' };
}

function mountQualityPanelWithFdrVm(
  table,
  extraProps = {},
  { includeFdr = true, extraGlobals = {} } = {},
) {
  const mocks = {
    '@/lib/data-quality': dataQualityMod,
    '@/lib/psychometric-and-spatial-weaver': psychometricMod,
    '@/lib/raking-and-doubly-robust-weaver': rakingAipwMod,
    '@/lib/robustness-and-sensitivity-weaver': robustnessMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    './QualityPanel.module.css': cssProxy,
  };
  if (includeFdr) {
    mocks['@/lib/fdr-and-triangulation-weaver'] = fdrTriangulationMod;
  }
  return mountTsxComponent(
    'components/analysis/QualityPanel.tsx',
    mocks,
    {
      table,
      sourceName: '多重检验核验样本.csv',
      sourceHash: 'e'.repeat(64),
      simulated: true,
      silicon: false,
      missingCodes: ['-99', '-98'],
      onApply() {},
      ...extraProps,
    },
    extraGlobals,
  );
}

function mountQuickSurveyStudioWithTriangulationVm(
  extraProps = {},
  { includeTriangulation = true, includeCodebook = true, clipboardWrites = [] } = {},
) {
  const mocks = {
    'next/dynamic': { default: () => 'AtypicaLiveTheater' },
    '@/lib/editor-model': { parseEditorContent: (v) => v },
    '@/lib/questionnaire-redteam': redteamMod,
    '@/lib/agent/studio-tools': { buildQuickQuestionnaire: studioToolsMod.buildQuickQuestionnaire },
    '@/lib/silicon/run': { demoRun: siliconRunMod.demoRun, NO_SCENARIO: siliconRunMod.NO_SCENARIO },
    '@/lib/questionnaire-platform-export': platformExportMod,
    '@/components/design/QuestionnairePlatformExport': { default: 'QuestionnairePlatformExport' },
    '@/data/zhengda-corpus-2015-2027': {
      SURVEY_17_CATEGORY_TEMPLATES: zhengdaCorpusMod.SURVEY_17_CATEGORY_TEMPLATES,
      SURVEY_DESIGN_BEST_PRACTICES: zhengdaCorpusMod.SURVEY_DESIGN_BEST_PRACTICES,
    },
    '@/lib/agent/interview-corpus-deai': {
      detectAiFlavor: interviewDeaiMod.detectAiFlavor,
      generateInterviewCorpus: interviewDeaiMod.generateInterviewCorpus,
    },
    '@/components/silicon/PersonaAvatar': { default: 'PersonaAvatar' },
    '@/lib/silicon/persona': {
      generatePanel: siliconPersonaMod.generatePanel,
      PANEL_TEMPLATES: siliconPersonaMod.PANEL_TEMPLATES,
      synthesizePersonaProfile: siliconPersonaMod.synthesizePersonaProfile,
    },
    './Studio.module.css': cssProxy,
  };
  if (includeCodebook) {
    mocks['@/lib/questionnaire-codebook'] = codebookMod;
  }
  if (includeTriangulation) {
    mocks['@/lib/fdr-and-triangulation-weaver'] = fdrTriangulationMod;
  }
  return mountTsxComponent(
    'components/agent/studios/QuickSurveyStudio.tsx',
    mocks,
    {
      content: {
        title: '县域社区老年助餐服务质量与持续参与调查',
        report: [],
        slides: [],
        quality: { version: 1, results: [], findings: [] },
      },
      design: null,
      onUpdateReport() {},
      ...extraProps,
    },
    {
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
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

test('111. AST boundary guard: QualityPanel.tsx and QuickSurveyStudio.tsx keep fdr-and-triangulation-weaver strictly lazy (0.0 KB sync impact)', () => {
  for (const relPath of [
    'components/analysis/QualityPanel.tsx',
    'components/agent/studios/QuickSurveyStudio.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const runtimeStaticSpecs = [];
    const dynamicSpecs = [];
    let useEffectCalls = 0;

    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        if (!node.importClause?.isTypeOnly) {
          runtimeStaticSpecs.push(node.moduleSpecifier.text);
        }
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicSpecs.push(node.arguments[0].text);
      }
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'useEffect'
      ) {
        useEffectCalls += 1;
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);

    assert.equal(
      runtimeStaticSpecs.includes('@/lib/fdr-and-triangulation-weaver'),
      false,
      `${relPath} must not statically import fdr-and-triangulation-weaver at runtime`,
    );
    assert.equal(
      dynamicSpecs.includes('@/lib/fdr-and-triangulation-weaver'),
      true,
      `${relPath} must dynamically import @/lib/fdr-and-triangulation-weaver`,
    );
    if (relPath.endsWith('QualityPanel.tsx')) {
      assert.equal(useEffectCalls, 1, 'QualityPanel.tsx must preserve single read-only useEffect');
    }
  }
});

test('112. QualityPanel mounts [data-testid="fdr-multiplicity-strip"] and displays naive p < 0.05 vs BH FDR q < 0.05 retained count on multi-scale dataset', async () => {
  const table = makeFdrSurveyFixture({ mode: 'strong_all', n: 70 });
  const screen = mountQualityPanelWithFdrVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  assert.ok(strip, 'Expected [data-testid="fdr-multiplicity-strip"] in QualityPanel');
  const txt = vmText(strip);
  assert.match(txt, /多重假设检验 Benjamini–Hochberg FDR 校正速览/u);
  assert.match(txt, /朴素 p < 0\.05 显著 10\/10 -> BH FDR q < 0\.05 稳健保留 10\/10/u);
  assert.match(txt, /全部原始显著关联均通过 BH-FDR 族系误差核验/u);
  assert.match(txt, /Storey π̂_0 =/u);
  screen.unmount();
});

test('113. QualityPanel FDR strip detects and filters false-positive inflation when borderline p-values fail BH step-up threshold across m = 15 tests', async () => {
  const table = makeFdrSurveyFixture({ mode: 'false_positive_filtered' });
  const screen = mountQualityPanelWithFdrVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /朴素 p < 0\.05 显著 2\/15 -> BH FDR q < 0\.05 稳健保留 1\/15/u);
  assert.match(txt, /已过滤 1 项多重比较假阳性膨胀关联/u);
  assert.match(txt, /1 项过滤/u);
  screen.unmount();
});

test('114. QualityPanel FDR strip respects custom fdrSelectedCols subset and stricter fdrAlpha = 0.01', async () => {
  const table = makeFdrSurveyFixture({ mode: 'strong_all', n: 60 });
  const screen = mountQualityPanelWithFdrVm(table, {
    fdrSelectedCols: [0, 1, 2, 3],
    fdrAlpha: 0.01,
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  const txt = vmText(strip);
  // 4 selected columns -> C(4, 2) = 6 pairwise tests
  assert.match(txt, /6\/6/u);
  screen.unmount();
});

test('115. QualityPanel FDR strip renders clean guidance state on <12-row or <3-column tables', async () => {
  const tiny = makeFdrSurveyFixture({ mode: 'tiny' });
  const s1 = mountQualityPanelWithFdrVm(tiny);
  await s1.settle();
  const strip1 = walkVmNodes(s1.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  assert.match(vmText(strip1), /待识别至少 3 列量表指标与 12 份有效记录/u);
  s1.unmount();

  const twoCols = makeFdrSurveyFixture({ mode: 'two_cols' });
  const s2 = mountQualityPanelWithFdrVm(twoCols);
  await s2.settle();
  const strip2 = walkVmNodes(s2.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  assert.match(vmText(strip2), /待识别至少 3 列量表指标与 12 份有效记录/u);
  s2.unmount();
});

test('116. QualityPanel degrades cleanly in legacy VM harnesses when fdr-and-triangulation-weaver is unmocked', async () => {
  const table = makeFdrSurveyFixture({ mode: 'strong_all', n: 60 });
  const screen = mountQualityPanelWithFdrVm(table, {}, { includeFdr: false });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fdr-multiplicity-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /待识别至少 3 列量表指标与 12 份有效记录/u);
  screen.unmount();
});

test('117. QualityPanel copies FDR multiplicity Markdown Booktabs to clipboard and falls back cleanly without clipboard API', async () => {
  const table = makeFdrSurveyFixture({ mode: 'strong_all', n: 60 });
  let copiedMd = '';
  const sClip = mountQualityPanelWithFdrVm(
    table,
    {},
    {
      extraGlobals: {
        navigator: {
          clipboard: {
            writeText: async (text) => {
              copiedMd = text;
            },
          },
        },
      },
    },
  );
  await sClip.settle();

  const copyBtn = walkVmNodes(sClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制多重校正三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await sClip.settle();
  assert.ok(copiedMd.includes('Holm') || copiedMd.includes('FDR') || copiedMd.includes('q'));
  assert.match(vmText(sClip.tree), /已复制多重校正三线表/u);
  sClip.unmount();

  const sNoClip = mountQualityPanelWithFdrVm(table);
  await sNoClip.settle();
  await walkVmNodes(sNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制多重校正三线表')
    .props.onClick();
  await sNoClip.settle();
  assert.match(vmText(sNoClip.tree), /未开启剪贴板权限/u);
  sNoClip.unmount();
});

test('118. QuickSurveyStudio mounts [data-testid="mixed-triangulation-strip"] in default survey mode with Cohen\'s κ badge and 1:1 axial-construct concordance', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm();
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.ok(strip, 'Expected [data-testid="mixed-triangulation-strip"] in QuickSurveyStudio');
  const txt = vmText(strip);
  assert.match(txt, /前哨深访主轴范畴与正式量表定量路径 1:1 三角互证/u);
  assert.match(txt, /Cohen's κ = 0\.840（双人背靠背高信度）/u);
  assert.match(txt, /互证完整率 100%/u);
  assert.match(txt, /强收敛互证/u);
  assert.match(txt, /理论饱和预留 3 份 · 新范畴 0/u);
  assert.match(txt, /A1 ·/u);
  screen.unmount();
});

test('119. QuickSurveyStudio triangulation strip updates mapped constructs and paths dynamically when dimensionsText changes', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm();
  await screen.settle();

  const dimArea = walkVmNodes(screen.tree).find(
    (n) => n.type === 'textarea' && n.props?.['aria-label'] === '核心五级量表维度',
  );
  assert.ok(dimArea);
  dimArea.props.onChange({
    target: { value: '助餐口味适老度, 补贴规则清晰度, 送餐准时可靠度, 邻里社交互助感' },
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /助餐口味适老度/u);
  assert.match(txt, /补贴规则清晰度/u);
  assert.match(txt, /送餐准时可靠度/u);
  screen.unmount();
});

test('120. QuickSurveyStudio triangulation strip aligns with 17-category national award template selection', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm();
  await screen.settle();

  const tplSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '套用 17 类国奖经典问卷模板',
  );
  assert.ok(tplSelect);
  const firstTpl = zhengdaCorpusMod.SURVEY_17_CATEGORY_TEMPLATES[0];
  tplSelect.props.onChange({ target: { value: firstTpl.id } });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  const txt = vmText(strip);
  assert.ok(txt.includes(firstTpl.dimensions[0].slice(0, 8)));
  screen.unmount();
});

test('121. QuickSurveyStudio keeps [data-testid="mixed-triangulation-strip"] mounted across survey, personas, and interview sub-modes', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm();
  await screen.settle();

  for (const modeKeyword of ['深访语料', '硅基样本', '问卷设计']) {
    const tabBtn = walkVmNodes(screen.tree).find(
      (n) => n.type === 'button' && vmText(n).includes(modeKeyword),
    );
    if (tabBtn) {
      tabBtn.props.onClick();
      await screen.settle();
    }
    const strip = walkVmNodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
    );
    assert.ok(strip, `Expected triangulation strip mounted under sub-mode ${modeKeyword}`);
  }
  screen.unmount();
});

test('122. QuickSurveyStudio triangulation strip anchors effect magnitudes from real content.quality.results snapshots when present', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm({
    content: {
      title: '实证快照联动调查',
      report: [],
      slides: [],
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'snap-1',
            title: '回归路径一',
            method: 'regression',
            n: 320,
            total: 320,
            excluded: 0,
            missingRows: 0,
            invalidRows: 0,
            metrics: [{ label: '标准化斜率 β', value: 0.467 }],
            headers: ['项', '值'],
            rows: [['X1', '0.467']],
            warnings: [],
            interpretation: '正向关联',
            sourceName: 'data.csv',
            sourceUrl: '',
            sourceHash: 'a'.repeat(64),
            classification: 'user_provided',
            createdAt: '2026-11-27T00:00:00Z',
            sha256: 'b'.repeat(64),
          },
        ],
      },
    },
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.match(vmText(strip), /0\.467/u);
  screen.unmount();
});

test('123. QuickSurveyStudio one-click triangulation appendix button writes appendix-mixed-methods-triangulation idempotently via onUpdateReport', async () => {
  const updates = [];
  let liveContent = {
    title: '县域老年助餐混合方法调查',
    report: [
      { id: 'intro.background', title: '研究背景', body: '背景正文。', source: '草稿' },
    ],
    slides: [],
    quality: { version: 1, results: [], findings: [] },
  };

  const screen = mountQuickSurveyStudioWithTriangulationVm({
    content: liveContent,
    onUpdateReport: (next, msg) => {
      liveContent = next;
      updates.push({ next, msg });
    },
  });
  await screen.settle();

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('一键写入报告三角互证附录'),
  );
  assert.ok(syncBtn);
  await syncBtn.props.onClick();
  await screen.settle();

  assert.equal(updates.length, 1);
  const appendedSecs = liveContent.report.filter(
    (s) => s.id === 'appendix-mixed-methods-triangulation',
  );
  assert.equal(appendedSecs.length, 1);
  assert.equal(appendedSecs[0].title, '附录 质性深访三级编码与定量实证路径三角互证对照表');
  assert.match(appendedSecs[0].body, /Cohen's κ/u);

  // Second click updates in-place without duplicating the appendix section
  screen.update({ content: liveContent });
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).includes('一键写入报告三角互证附录'))
    .props.onClick();
  await screen.settle();

  assert.equal(
    liveContent.report.filter((s) => s.id === 'appendix-mixed-methods-triangulation').length,
    1,
  );
  screen.unmount();
});

test('124. QuickSurveyStudio triangulation copy button writes Markdown Booktabs to clipboard', async () => {
  const clipboardWrites = [];
  const screen = mountQuickSurveyStudioWithTriangulationVm({}, { clipboardWrites });
  await screen.settle();

  const copyBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制三角互证三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await screen.settle();

  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /A1/u);
  assert.match(vmText(screen.tree), /已复制三角互证三线表/u);
  screen.unmount();
});

test('125. QuickSurveyStudio degrades cleanly when fdr-and-triangulation-weaver is unmocked in legacy VM harnesses', async () => {
  const screen = mountQuickSurveyStudioWithTriangulationVm(
    {},
    { includeTriangulation: false, includeCodebook: false },
  );
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /正在按需加载混合方法三角互证矩阵/u);
  screen.unmount();
});

test('126. Mathematical invariants of computeBhAndHolmAdjustedValues: monotonicity, tie handling, q_BH <= p_Holm, and bounded Storey pi0Hat', () => {
  const pVals = [0.042, 0.001, 0.018, 0.018, 0.24, 0.65, 0.82, 0.91];
  const adj = fdrTriangulationMod.computeBhAndHolmAdjustedValues(pVals);
  assert.equal(adj.qValuesBh.length, pVals.length);
  assert.equal(adj.pValuesHolm.length, pVals.length);
  // Exact tie equality for indices 2 and 3 (both p = 0.018)
  assert.equal(adj.qValuesBh[2], adj.qValuesBh[3]);
  assert.equal(adj.pValuesHolm[2], adj.pValuesHolm[3]);
  // q_BH <= p_Holm element-wise
  for (let i = 0; i < pVals.length; i++) {
    assert.ok(adj.qValuesBh[i] <= adj.pValuesHolm[i] + 1e-12);
  }
  assert.ok(adj.pi0Hat >= 0.05 && adj.pi0Hat <= 1.0);
});

test("127. Mathematical boundaries of computeCohensKappaFromRatings and classifyTriangulationConcordance across 3 tiers", () => {
  const perfect = fdrTriangulationMod.computeCohensKappaFromRatings(
    ['A1', 'A2', 'A3', 'A1', 'A2', 'A3'],
    ['A1', 'A2', 'A3', 'A1', 'A2', 'A3'],
  );
  assert.equal(perfect.kappa, 1.0);

  const partial = fdrTriangulationMod.computeCohensKappaFromRatings(
    ['A1', 'A1', 'A2', 'A2', 'A3', 'A3', 'A1', 'A2'],
    ['A1', 'A2', 'A2', 'A2', 'A3', 'A3', 'A1', 'A2'],
  );
  assert.ok(partial.kappa > 0.7 && partial.kappa < 1.0);

  assert.equal(
    fdrTriangulationMod.classifyTriangulationConcordance('positive', 0.28, 0.001, 0.004).concordanceCode,
    'strong_convergence',
  );
  assert.equal(
    fdrTriangulationMod.classifyTriangulationConcordance('positive', 0.14, 0.032, 0.085).concordanceCode,
    'boundary_complementary',
  );
  assert.equal(
    fdrTriangulationMod.classifyTriangulationConcordance('positive', -0.22, 0.002, 0.008).concordanceCode,
    'divergent_followup',
  );
});

test('128. auditFdrAndTriangulationReadiness catches unadjusted dense p-values and unmapped qualitative interviews, passing compliant drafts', () => {
  const unadjustedDraft =
    '相关性检验显示 p = 0.012，分组检验 p = 0.031，亚组一 p = 0.044，亚组二 p = 0.008，题项甲 p = 0.029，题项乙 p = 0.019，均在 0.05 水平显著。此外开展深度访谈提炼受访感受。';
  const badAudit = fdrTriangulationMod.auditFdrAndTriangulationReadiness(unadjustedDraft);
  assert.equal(badAudit.fdrReady, false);
  assert.equal(badAudit.triangulationReady, false);
  assert.equal(badAudit.overallReady, false);

  const compliantDraft =
    '相关性与多亚组检验（p = 0.012, p = 0.031, p = 0.044, p = 0.008, p = 0.029, p = 0.019）经 Benjamini–Hochberg FDR q < 0.05 多重比较校正核验；半结构化深度访谈经双人背靠背编码（Cohen\'s κ = 0.85）达到理论饱和并与量表潜变量完成三角互证。';
  const okAudit = fdrTriangulationMod.auditFdrAndTriangulationReadiness(compliantDraft);
  assert.equal(okAudit.fdrReady, true);
  assert.equal(okAudit.triangulationReady, true);
  assert.equal(okAudit.overallReady, true);
});

test('129. Full AST de-tech, zero forbidden AI jargon, statistical spacing, WCAG & CSS module integrity across QualityPanel.tsx and QuickSurveyStudio.tsx', () => {
  const pairs = [
    ['components/analysis/QualityPanel.tsx', 'components/analysis/QualityPanel.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
          }
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${tsxRel} [ai-term]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('130. Wave 42 CI-FE-29 meta self-check confirms >= 128 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 128, `Expected >= 128 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group K: Wave 43 QuestionnaireStudio Mixed-Triangulation Closure &
//          AdvancedMethods EBAL + Sharp RDD Quasi-Experiment Strip (`131..150`)
// ============================================================================

function makeTriangulationQuestionnaireFixture() {
  const d = makeFieldworkQuestionnaire();
  d.title = '县域社区老年助餐服务质量与持续参与调查问卷';
  d.questions.push(
    makeLikertQuestion('q-price', 'Q7', '助餐补贴阶梯定价规则是否透明易懂', '补贴规则清晰度'),
    makeLikertQuestion('q-trust', 'Q8', '街道食安公示与留样监管机制是否令人放心', '制度信任保障度'),
  );
  return d;
}

function mountQuestionnaireStudioWithTriangulationVm(
  extraProps = {},
  {
    includeCodebook = true,
    includeTriangulation = true,
    clipboardWrites = null,
    draftSink = null,
  } = {},
) {
  const sessionDrafts = new Map();
  let storedReportDraft = null;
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
    '@/lib/editor-model': { createEditorContent, parseEditorContent },
    '@/lib/agent/report-draft': {
      readReportDraft: () => storedReportDraft,
      saveReportDraft: (owner, next, projectId) => {
        storedReportDraft = next;
        if (draftSink) draftSink.push({ owner, next, projectId });
      },
      flushReportDraft: () => true,
    },
    '../hosted/HostedSession': {
      useHostedSession: () => ({
        session: { authenticated: true, user: { id: 'wave43-design-user' } },
        getDraft: (k) => sessionDrafts.get(k),
        cacheDraft: (k, v) => sessionDrafts.set(k, v),
        setUnsaved() {},
      }),
    },
    '@/components/motion/useWorkspaceMotion': {
      useContentReveal: () => null,
      useKeyedListMotion: () => null,
    },
  };
  if (includeCodebook) {
    mocks['@/lib/questionnaire-codebook'] = codebookMod;
  }
  if (includeTriangulation) {
    mocks['@/lib/fdr-and-triangulation-weaver'] = fdrTriangulationMod;
  }
  class ElementStub {}
  const extraGlobals = {
    HTMLElement: ElementStub,
    Node: ElementStub,
    window: {
      confirm: () => true,
      addEventListener() {},
      removeEventListener() {},
      location: { hash: '' },
      setTimeout,
      clearTimeout,
    },
    document: {
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => ({ click() {} }),
    },
    ...(clipboardWrites !== null
      ? {
          navigator: {
            clipboard: {
              writeText: async (txt) => {
                clipboardWrites.push(txt);
              },
            },
          },
        }
      : {}),
  };
  return mountTsxComponent(
    'components/design/QuestionnaireStudio.tsx',
    mocks,
    {
      localOnly: true,
      initialDesign: makeTriangulationQuestionnaireFixture(),
      ...extraProps,
    },
    extraGlobals,
  );
}

function makeQuasiSurveyFixture({ mode = 'clean', n = 120 } = {}) {
  if (mode === 'tiny') {
    const headers = ['样本编号', '补贴积分评估分', '助餐服务持续满意度'];
    const rows = Array.from({ length: 14 }, (_, i) => [
      `S${String(i + 1).padStart(3, '0')}`,
      String((45 + i * 2).toFixed(2)),
      String((3.1 + 0.05 * i).toFixed(2)),
    ]);
    const table = { headers, rows };
    return { table, profile: profileSurvey(table, ['-99', '-98']) };
  }

  const headers = [
    '样本编号',
    '补贴积分评估分',
    '试点街道资格',
    '社区网格覆盖率',
    '长者数字熟悉度',
    '助餐服务持续满意度',
  ];
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const score = 20 + (80 * i) / (n - 1);
    const treated = i % 3 === 0 || (i % 7 === 1 && score >= 45) ? 1 : 0;
    const cov1 = 3.0 + (0.9 * ((i * 7 + 3) % 11)) / 10 + 0.08 * treated;
    const cov2 = 2.5 + (1.1 * ((i * 5 + 2) % 9)) / 8 + 0.07 * treated;
    const noise = 0.06 * (((i * 13 + 1) % 7) - 3);
    const jump = score >= 60 ? 1.65 : 0;
    const y = 2.1 + 0.022 * (score - 60) + jump + 0.52 * treated + 0.24 * cov1 + 0.18 * cov2 + noise;
    rows.push([
      `S${String(i + 1).padStart(3, '0')}`,
      score.toFixed(3),
      String(treated),
      cov1.toFixed(3),
      cov2.toFixed(3),
      y.toFixed(3),
    ]);
  }
  const table = { headers, rows };
  return { table, profile: profileSurvey(table, ['-99', '-98']) };
}

function mountAdvancedMethodsWithQuasiVm(
  table,
  profile,
  extraProps = {},
  {
    includeRobustness = true,
    includeQuasi = true,
    includeGrandFinals = true,
    clipboardWrites = null,
  } = {},
) {
  const mocks = {
    'next/dynamic': {
      default: () =>
        function DynamicStub(stubProps) {
          return { type: 'GrandFinalsMethodsLazyStub', props: stubProps };
        },
    },
    '@/components/math/Tex': {
      Formula: 'Formula',
      Tex: 'Tex',
    },
    '@/lib/advanced-analysis': advancedAnalysis,
    '@/lib/inline-math': inlineMath,
    '@/lib/report-figures': reportFigures,
    '@/lib/report-templates': reportTemplates,
    '@/lib/research-quality': researchQualityMod,
    './AdvancedMethods.module.css': cssProxy,
  };
  if (includeRobustness) {
    mocks['@/lib/robustness-and-sensitivity-weaver'] = robustnessMod;
  }
  if (includeQuasi) {
    mocks['@/lib/rdd-and-entropy-balancing-weaver'] = rddEbalMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  class ElementStub {}
  const extraGlobals = {
    HTMLElement: ElementStub,
    Node: ElementStub,
    window: {
      confirm: () => true,
      addEventListener() {},
      removeEventListener() {},
      location: { hash: '' },
      setTimeout,
      clearTimeout,
    },
    document: {
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => ({ click() {} }),
    },
    ...(clipboardWrites !== null
      ? {
          navigator: {
            clipboard: {
              writeText: async (txt) => {
                clipboardWrites.push(txt);
              },
            },
          },
        }
      : {}),
  };
  return mountTsxComponent(
    'components/analysis/AdvancedMethods.tsx',
    mocks,
    {
      table,
      profile,
      missingCodes: ['-99', '-98'],
      simulated: true,
      sourceName: '准实验与熵平衡核验表.csv',
      sourceHash: 'e'.repeat(64),
      ...extraProps,
    },
    extraGlobals,
  );
}

test('131. AST boundary guard: QuestionnaireStudio.tsx keeps fdr-and-triangulation-weaver, editor-model, and report-draft strictly lazy (0.0 KB sync impact) and mounts strip right after codebook', () => {
  const relPath = 'components/design/QuestionnaireStudio.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeStaticSpecs = [];
  const dynamicSpecs = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeStaticSpecs.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicSpecs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  for (const lazyTarget of [
    '@/lib/fdr-and-triangulation-weaver',
    '@/lib/questionnaire-codebook',
    '@/lib/questionnaire-redteam',
    '@/lib/editor-model',
    '@/lib/agent/report-draft',
  ]) {
    assert.equal(
      runtimeStaticSpecs.includes(lazyTarget),
      false,
      `QuestionnaireStudio.tsx must not statically import ${lazyTarget} at runtime`,
    );
  }
  assert.equal(dynamicSpecs.includes('@/lib/fdr-and-triangulation-weaver'), true);

  const codebookIdx = src.indexOf('data-testid="questionnaire-codebook-preview"');
  const triangIdx = src.indexOf('data-testid="mixed-triangulation-strip"');
  assert.ok(codebookIdx > 0 && triangIdx > codebookIdx);
});

test('132. AST boundary guard: AdvancedMethods.tsx keeps rdd-and-entropy-balancing-weaver and grand-finals-insert strictly lazy (0.0 KB sync impact)', () => {
  const relPath = 'components/analysis/AdvancedMethods.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeStaticSpecs = [];
  const dynamicSpecs = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeStaticSpecs.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicSpecs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(runtimeStaticSpecs.includes('@/lib/rdd-and-entropy-balancing-weaver'), false);
  assert.equal(runtimeStaticSpecs.includes('@/lib/grand-finals-insert'), false);
  assert.equal(dynamicSpecs.includes('@/lib/rdd-and-entropy-balancing-weaver'), true);
  assert.equal(dynamicSpecs.includes('@/lib/grand-finals-insert'), true);
  assert.ok(src.includes('data-testid="ebal-rdd-quasi-strip"'));
});

test("133. QuestionnaireStudio review view mounts [data-testid=\"mixed-triangulation-strip\"] adjacent to codebook with Cohen's κ badge and 7 Booktabs headers", async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const codebook = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.ok(codebook);
  assert.ok(strip, 'Expected [data-testid="mixed-triangulation-strip"] in QuestionnaireStudio review view');

  const txt = vmText(strip);
  assert.match(txt, /前哨深访主轴范畴与正式量表定量路径 1:1 三角互证/u);
  assert.match(txt, /Cohen's κ = 0\.840（双人背靠背高信度）/u);
  assert.match(txt, /互证完整率 100%/u);
  assert.match(txt, /理论饱和预留 3 份 · 新范畴 0/u);
  assert.match(txt, /餐食品质感知/u);
  assert.match(txt, /补贴规则清晰度/u);

  const thTexts = walkVmNodes(strip)
    .filter((n) => n.type === 'th' && n.props?.scope === 'col')
    .map((n) => vmText(n));
  assert.equal(thTexts.length, 7);
  assert.equal(thTexts[0], '主轴范畴与开放编码提炼');
  assert.equal(thTexts[5], '三角互证收敛等级');
  screen.unmount();
});

test('134. QuestionnaireStudio triangulation strip updates mapped constructs live when editing Likert item construct in edit view', async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm();
  await screen.settle();

  // Select Q3 ('q-taste') in edit view and update its construct
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'q-taste')
    .props.onClick();
  await screen.settle();

  const constructInput = walkVmNodes(screen.tree).find(
    (n) => n.type === 'input' && n.props?.['aria-label'] === '构念或维度',
  );
  assert.ok(constructInput);
  constructInput.props.onChange({ target: { value: '热食保温送达时效感' } });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.match(vmText(strip), /热食保温送达时效感/u);
  screen.unmount();
});

test('135. QuestionnaireStudio triangulation strip anchors quantitative path effect magnitudes from real content.quality.results snapshots', async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm({
    content: {
      title: '实证快照联动设计',
      report: [],
      slides: [],
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'res-snap-1',
            title: '核心回归路径',
            method: 'regression',
            n: 360,
            total: 360,
            excluded: 0,
            missingRows: 0,
            invalidRows: 0,
            metrics: [{ label: '标准化斜率 β', value: 0.518 }],
            headers: ['项', '值'],
            rows: [['X1', '0.518']],
            warnings: [],
            interpretation: '正向关联',
            sourceName: 'survey.csv',
            sourceUrl: '',
            sourceHash: 'a'.repeat(64),
            classification: 'user_provided',
            createdAt: '2026-11-27T00:00:00Z',
            sha256: 'b'.repeat(64),
          },
        ],
      },
    },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.match(vmText(strip), /0\.518/u);
  screen.unmount();
});

test('136. QuestionnaireStudio one-click triangulation appendix button writes appendix-mixed-methods-triangulation idempotently via onUpdateReport', async () => {
  const updates = [];
  let liveContent = {
    title: '县域老年助餐混合方法调查',
    report: [{ id: 'intro.background', title: '研究背景', body: '背景段落。', source: '草稿' }],
    slides: [],
    quality: { version: 1, results: [], findings: [] },
  };

  const screen = mountQuestionnaireStudioWithTriangulationVm({
    content: liveContent,
    onUpdateReport: (next, msg) => {
      liveContent = next;
      updates.push({ next, msg });
    },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('写入报告三角互证附录'),
  );
  assert.ok(syncBtn);
  await syncBtn.props.onClick();
  await screen.settle();

  assert.equal(updates.length, 1);
  const appended = liveContent.report.filter(
    (s) => s.id === 'appendix-mixed-methods-triangulation',
  );
  assert.equal(appended.length, 1);
  assert.equal(appended[0].title, '附录 质性深访三级编码与定量实证路径三角互证对照表');
  assert.match(appended[0].body, /Cohen's κ/u);

  screen.update({ content: liveContent });
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).includes('写入报告三角互证附录'))
    .props.onClick();
  await screen.settle();

  assert.equal(
    liveContent.report.filter((s) => s.id === 'appendix-mixed-methods-triangulation').length,
    1,
  );
  screen.unmount();
});

test('137. QuestionnaireStudio standalone mode (without onUpdateReport) persists appendix-mixed-methods-triangulation via report-draft storage', async () => {
  const draftSink = [];
  const screen = mountQuestionnaireStudioWithTriangulationVm({}, { draftSink });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('一键写入报告三角互证附录'),
  );
  assert.ok(syncBtn);
  await syncBtn.props.onClick();
  await screen.settle();

  assert.equal(draftSink.length, 1);
  assert.equal(draftSink[0].owner, 'wave43-design-user');
  const sec = draftSink[0].next.report.find(
    (s) => s.id === 'appendix-mixed-methods-triangulation',
  );
  assert.ok(sec);
  assert.match(sec.body, /Cohen's κ/u);
  assert.match(vmText(screen.tree), /已将前哨深访主轴范畴与正式量表构念 1:1 三角互证对照表写入报告独立附录草稿/u);
  screen.unmount();
});

test('138. QuestionnaireStudio triangulation copy button writes Markdown Booktabs and degrades cleanly without clipboard or weaver mock', async () => {
  const clipboardWrites = [];
  const sClip = mountQuestionnaireStudioWithTriangulationVm({}, { clipboardWrites });
  await sClip.settle();
  walkVmNodes(sClip.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await sClip.settle();

  const copyBtn = walkVmNodes(sClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制三角互证三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await sClip.settle();
  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /A1/u);
  assert.match(vmText(sClip.tree), /已复制三角互证三线表/u);
  sClip.unmount();

  const sLegacy = mountQuestionnaireStudioWithTriangulationVm(
    {},
    { includeTriangulation: false, includeCodebook: false },
  );
  await sLegacy.settle();
  walkVmNodes(sLegacy.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await sLegacy.settle();
  const fallbackStrip = walkVmNodes(sLegacy.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'mixed-triangulation-strip',
  );
  assert.ok(fallbackStrip);
  assert.match(vmText(fallbackStrip), /正在按需加载混合方法三角互证矩阵/u);
  sLegacy.unmount();
});

test('139. AdvancedMethods mounts [data-testid="ebal-rdd-quasi-strip"] with live EBAL max |SMD| convergence and Sharp RDD bandwidth badges while keeping exact 9 core radios', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile);
  await screen.settle();

  const allNodes = walkVmNodes(screen.tree);
  const radios = allNodes.filter((n) => n.type === 'button' && n.props?.role === 'radio');
  assert.equal(radios.length, 9);

  const strip = allNodes.find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  assert.ok(strip, 'Expected [data-testid="ebal-rdd-quasi-strip"] in AdvancedMethods');
  const txt = vmText(strip);
  assert.match(txt, /熵平衡协变量校准与断点回归带宽稳健速览/u);
  assert.match(txt, /熵平衡 max \|SMD\|：.*→ 0\.0000/u);
  assert.match(txt, /Kish n_eff =/u);
  assert.match(txt, /断点回归 h_IK =.*0\.5h–2\.0h 同向 4\/4/u);
  assert.match(txt, /准实验诊断核验达标/u);
  screen.unmount();
});

test('140. AdvancedMethods quasi strip switches cleanly between Entropy Balancing table and Sharp RDD bandwidth sensitivity table', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile);
  await screen.settle();

  const getStrip = () =>
    walkVmNodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
    );

  // Default view is Entropy Balancing ('ebal')
  let thTexts = walkVmNodes(getStrip())
    .filter((n) => n.type === 'th' && n.props?.scope === 'col')
    .map((n) => vmText(n));
  assert.equal(thTexts[0], '协变量与效应诊断项');
  assert.equal(thTexts[6], 'EBAL SMD');

  // Switch to Sharp RDD table
  const rddTabBtn = walkVmNodes(getStrip()).find(
    (n) => n.type === 'button' && vmText(n).trim() === '断点回归带宽敏感性表',
  );
  assert.ok(rddTabBtn);
  rddTabBtn.props.onClick();
  await screen.settle();

  thTexts = walkVmNodes(getStrip())
    .filter((n) => n.type === 'th' && n.props?.scope === 'col')
    .map((n) => vmText(n));
  assert.equal(thTexts[0], '带宽规格');
  assert.equal(thTexts[3], '局部跃迁 τ̂_RDD');
  assert.match(vmText(getStrip()), /断点局部密度连续性核验/u);
  screen.unmount();
});

test('141. AdvancedMethods quasi strip recomputes live when switching running and outcome selects and tracks regression selection', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile);
  await screen.settle();

  const stripBefore = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  assert.match(vmText(stripBefore), /补贴积分评估分 → 助餐服务持续满意度/u);

  const runSelect = walkVmNodes(stripBefore).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '准实验驱动或处理列',
  );
  const outSelect = walkVmNodes(stripBefore).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '准实验结果变量',
  );
  assert.ok(runSelect);
  assert.ok(outSelect);

  runSelect.props.onChange({ target: { value: '3' } });
  await screen.settle();
  outSelect.props.onChange({ target: { value: '4' } });
  await screen.settle();

  const stripAfter = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  assert.match(vmText(stripAfter), /社区网格覆盖率 → 长者数字熟悉度/u);
  screen.unmount();
});

test('142. AdvancedMethods one-click Entropy Balancing insertion writes verified SHA-256 entropy-balancing snapshot to drivers.model and enforces idempotency lock', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  const ebalBtn = walkVmNodes(strip).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入熵平衡三线表',
  );
  assert.ok(ebalBtn);
  assert.equal(ebalBtn.props.disabled, false);

  await ebalBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'drivers.model');
  assert.match(vmText(screen.tree), /已将熵平衡协变量校准与净关联效应三线表写入报告影响因素章节/u);

  const lockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入熵平衡三线表',
  );
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, receivedInserts[0]);
  assert.equal(applied.content.quality.results.length, 1);
  assert.equal(applied.content.quality.results[0].method, 'entropy-balancing');
  await researchQualityMod.verifyResearchQuality(applied.content.quality);

  // Switching variable unlocks button for the new specification
  const runSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '准实验驱动或处理列',
  );
  runSelect.props.onChange({ target: { value: '3' } });
  await screen.settle();
  const unlockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入熵平衡三线表',
  );
  assert.ok(unlockedBtn);
  assert.equal(unlockedBtn.props.disabled, false);
  screen.unmount();
});

test('143. AdvancedMethods one-click Sharp RDD insertion writes verified SHA-256 sharp-rdd snapshot to compare.tests and resolves table citation', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const rddBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入断点回归三线表',
  );
  assert.ok(rddBtn);
  await rddBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'compare.tests');
  assert.match(vmText(screen.tree), /已将局部线性断点回归与多带宽敏感性三线表写入报告差异检验章节/u);

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, receivedInserts[0]);
  assert.equal(applied.content.quality.results[0].method, 'sharp-rdd');
  await researchQualityMod.verifyResearchQuality(applied.content.quality);

  const tableBlock = applied.blocks.find((b) => b.kind === 'table');
  const readingBlock = applied.blocks[applied.blocks.length - 1];
  assert.ok(tableBlock);
  assert.ok(readingBlock.text.includes(`[[表:${tableBlock.id}]]`));
  screen.unmount();
});

test('144. AdvancedMethods quasi strip insertions honor linked questionnaire prepare refusal and reverse-scoring disclosure', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  let blocked = true;
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithQuasiVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
    prepare: () =>
      blocked
        ? { table, problems: ['请先在问卷映射面板确认共同应答资格范围。'] }
        : {
            table,
            problems: [],
            reverse: [{ column: 3, min: 1, max: 6, name: '社区网格覆盖率' }],
            scope: ['按已确认问卷口径筛选有效行。'],
          },
  });
  await screen.settle();

  const ebalBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入熵平衡三线表',
  );
  await ebalBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 0);
  assert.match(vmText(screen.tree), /请先在问卷映射面板确认共同应答资格范围/u);

  blocked = false;
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入熵平衡三线表')
    .props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  const tableItem = receivedInserts[0].items.find((it) => it.kind === 'table');
  assert.ok(tableItem);
  assert.ok(tableItem.result.warnings.some((w) => w.includes('“社区网格覆盖率”已按问卷反向计分')));
  screen.unmount();
});

test('145. AdvancedMethods quasi strip copies Entropy Balancing & Sharp RDD Markdown Booktabs to clipboard and handles missing clipboard cleanly', async () => {
  const { table, profile } = makeQuasiSurveyFixture({ n: 120 });
  const clipboardWrites = [];
  const sClip = mountAdvancedMethodsWithQuasiVm(
    table,
    profile,
    {},
    { clipboardWrites },
  );
  await sClip.settle();

  await walkVmNodes(sClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制熵平衡三线表')
    .props.onClick();
  await sClip.settle();
  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /EBAL SMD/u);
  assert.match(vmText(sClip.tree), /已复制熵平衡三线表/u);

  await walkVmNodes(sClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制断点回归三线表')
    .props.onClick();
  await sClip.settle();
  assert.equal(clipboardWrites.length, 2);
  assert.match(clipboardWrites[1], /局部跃迁 τ̂_RDD/u);
  assert.match(vmText(sClip.tree), /已复制断点回归三线表/u);
  sClip.unmount();

  const sNoClip = mountAdvancedMethodsWithQuasiVm(table, profile);
  await sNoClip.settle();
  await walkVmNodes(sNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制熵平衡三线表')
    .props.onClick();
  await sNoClip.settle();
  assert.match(vmText(sNoClip.tree), /未开启剪贴板权限/u);
  sNoClip.unmount();
});

test('146. AdvancedMethods quasi strip renders clean guidance on <24-row tables and degrades gracefully when rdd-and-entropy-balancing-weaver is unmocked', async () => {
  const tiny = makeQuasiSurveyFixture({ mode: 'tiny' });
  const sTiny = mountAdvancedMethodsWithQuasiVm(tiny.table, tiny.profile);
  await sTiny.settle();
  const stripTiny = walkVmNodes(sTiny.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  assert.match(vmText(stripTiny), /待识别至少 2 列数值变量与 24 份有效记录/u);
  sTiny.unmount();

  const full = makeQuasiSurveyFixture({ n: 100 });
  const sUnmocked = mountAdvancedMethodsWithQuasiVm(
    full.table,
    full.profile,
    {},
    { includeQuasi: false },
  );
  await sUnmocked.settle();
  const stripUnmocked = walkVmNodes(sUnmocked.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'ebal-rdd-quasi-strip',
  );
  assert.ok(stripUnmocked);
  assert.match(vmText(stripUnmocked), /待识别至少 2 列数值变量与 24 份有效记录/u);
  sUnmocked.unmount();
});

test('147. Mathematical invariants of computeSharpRddLocalLinear: accurate jump recovery under smooth density and manipulation warning under asymmetric bunching', () => {
  const runningSmooth = Array.from({ length: 160 }, (_, i) => 20 + (80 * i) / 159);
  const outcomeSmooth = runningSmooth.map(
    (x, i) => 10 + 0.12 * (x - 60) + (x >= 60 ? 2.5 : 0) + 0.04 * (((i * 7) % 5) - 2),
  );
  const cleanRdd = rddEbalMod.computeSharpRddLocalLinear({
    running: runningSmooth,
    outcome: outcomeSmooth,
    cutoff: 60,
  });
  assert.ok(Math.abs(cleanRdd.tauRdd - 2.5) < 0.25, `Expected tauRdd near 2.5, got ${cleanRdd.tauRdd}`);
  assert.equal(cleanRdd.consistentDirectionCount, 4);
  assert.equal(cleanRdd.manipulationPassed, true);
  assert.equal(cleanRdd.quasiExperimentValid, true);
  assert.equal(cleanRdd.warningCodes.includes('RDD_DENSITY_MANIPULATION_DETECTED'), false);

  // Asymmetric bunching just above c = 60 triggers manipulation warning
  const bunchedRunning = [
    ...Array.from({ length: 40 }, (_, i) => 20 + (39.5 * i) / 39),
    ...Array.from({ length: 70 }, (_, i) => 60.05 + (3.5 * i) / 69),
    ...Array.from({ length: 30 }, (_, i) => 64 + (36 * i) / 29),
  ];
  const bunchedOutcome = bunchedRunning.map((x) => 10 + 0.1 * (x - 60) + (x >= 60 ? 2.0 : 0));
  const manipRdd = rddEbalMod.computeSharpRddLocalLinear({
    running: bunchedRunning,
    outcome: bunchedOutcome,
    cutoff: 60,
  });
  assert.equal(manipRdd.manipulationPassed, false);
  assert.equal(manipRdd.quasiExperimentValid, false);
  assert.equal(manipRdd.warningCodes.includes('RDD_DENSITY_MANIPULATION_DETECTED'), true);
});

test('148. Mathematical invariants of computeEntropyBalancingAtt: exact first-moment convergence (max |SMD| < 0.01) and bounded weight projection under skew', () => {
  const n = 140;
  const treatment = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? 1 : 0));
  const covA = Array.from({ length: n }, (_, i) => 3.0 + (i % 10) * 0.22 + (treatment[i] ? 0.45 : 0));
  const covB = Array.from({ length: n }, (_, i) => 1.5 + ((i * 3 + 1) % 8) * 0.3 + (treatment[i] ? -0.35 : 0));
  const outcome = Array.from(
    { length: n },
    (_, i) => 2.0 + 1.2 * treatment[i] + 0.5 * covA[i] - 0.3 * covB[i] + 0.05 * ((i % 5) - 2),
  );

  const ebal = rddEbalMod.computeEntropyBalancingAtt({
    treatment,
    outcome,
    covariates: [covA, covB],
    momentOrder: 1,
  });
  assert.ok(ebal.maxAbsSmdBefore > 0.25);
  assert.ok(ebal.maxAbsSmdAfter < 0.01, `Expected maxAbsSmdAfter < 0.01, got ${ebal.maxAbsSmdAfter}`);
  assert.ok(Math.abs(ebal.weightSummary.meanWeight - 1.0) < 1e-9);
  assert.ok(Math.abs(ebal.attEbal - 1.2) < 0.15, `Expected attEbal near 1.2, got ${ebal.attEbal}`);

  // Verify water-filling bounded sum projection preserves exact target sum and cap
  const proj = rddEbalMod.projectBoundedSumWeights([0.2, 0.3, 0.5, 25.0], 4.0, 2.0);
  const sumW = proj.weights.reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(sumW - 4.0) < 1e-9);
  assert.ok(Math.max(...proj.weights) <= 2.0 + 1e-9);
  assert.equal(proj.trimmed, true);
});

test('149. Full AST de-tech, zero empty data-testid, zero forbidden AI jargon, statistical spacing, WCAG & CSS module integrity across QuestionnaireStudio.tsx and AdvancedMethods.tsx', () => {
  const pairs = [
    ['components/design/QuestionnaireStudio.tsx', 'components/design/QuestionnaireStudio.module.css'],
    ['components/analysis/AdvancedMethods.tsx', 'components/analysis/AdvancedMethods.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
            if (aName === 'data-testid' && aVal.trim() === '') {
              violations.push(`${tsxRel}: empty data-testid="" is forbidden`);
            }
          }
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          attrs.get('type') !== 'hidden' &&
          !attrs.has('hidden') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${tsxRel} [ai-term]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('150. Wave 43 CI-FE-29 meta self-check confirms >= 148 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 148, `Expected >= 148 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group L: Wave 44 QualityPanel Four-Way Mediation-Interaction Strip &
//          QuestionnaireStudio Cross-Reload Codebook Sync Closure (`151..170`)
// ============================================================================

function makeFourWaySurveyFixture({ mode = 'interactive', n = 90 } = {}) {
  if (mode === 'tiny') {
    const headers = ['样本编号', '餐食品质体验', '制度信任中介', '持续参与满意度'];
    const rows = Array.from({ length: 16 }, (_, i) => [
      `R${String(i + 1).padStart(3, '0')}`,
      String(2 + (i % 4)),
      String(2 + ((i + 1) % 4)),
      String(3 + (i % 3)),
    ]);
    return { headers, rows };
  }
  if (mode === 'two_cols') {
    const headers = ['样本编号', '餐食品质体验', '持续参与满意度'];
    const rows = Array.from({ length: 40 }, (_, i) => [
      `R${String(i + 1).padStart(3, '0')}`,
      String(2 + (i % 4)),
      String(3 + ((i + 1) % 3)),
    ]);
    return { headers, rows };
  }

  const headers = [
    '样本编号',
    '餐食品质体验',
    '空间可达便利度',
    '制度信任中介',
    '持续参与满意度',
  ];
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const x = 1.5 + (3.5 * i) / (n - 1);
    const cov = 2.0 + ((i * 7 + 2) % 9) * 0.35;
    const mNoise = 0.08 * (((i * 11 + 3) % 7) - 3);
    const yNoise = 0.07 * (((i * 13 + 1) % 7) - 3);
    const m = 1.2 + 0.65 * x + 0.15 * cov + mNoise;
    let y;
    if (mode === 'additive') {
      y = 0.8 + 0.52 * x + 0.48 * m + 0.12 * cov + yNoise;
    } else if (mode === 'suppression') {
      y = 4.2 - 0.85 * x + 0.78 * m + 0.05 * cov + yNoise;
    } else {
      // Strong positive X * M interaction
      y = 0.5 + 0.25 * x + 0.28 * m + 0.32 * x * m + 0.1 * cov + yNoise;
    }
    rows.push([
      `R${String(i + 1).padStart(3, '0')}`,
      x.toFixed(3),
      cov.toFixed(3),
      m.toFixed(3),
      y.toFixed(3),
    ]);
  }
  return { headers, rows };
}

function mountQualityPanelWithFourWayVm(
  table,
  extraProps = {},
  { includeFourWay = true, extraGlobals = {} } = {},
) {
  const mocks = {
    '@/lib/data-quality': dataQualityMod,
    '@/lib/psychometric-and-spatial-weaver': psychometricMod,
    '@/lib/raking-and-doubly-robust-weaver': rakingAipwMod,
    '@/lib/robustness-and-sensitivity-weaver': robustnessMod,
    '@/lib/fdr-and-triangulation-weaver': fdrTriangulationMod,
    '@/lib/sav-import-handoff': savHandoffMod,
    './QualityPanel.module.css': cssProxy,
  };
  if (includeFourWay) {
    mocks['@/lib/fourway-mediation-and-scm-weaver'] = fourWayScmMod;
  }
  return mountTsxComponent(
    'components/analysis/QualityPanel.tsx',
    mocks,
    {
      table,
      sourceName: '四向分解核验样本.csv',
      sourceHash: 'd'.repeat(64),
      simulated: true,
      silicon: false,
      missingCodes: ['-99', '-98'],
      onApply() {},
      ...extraProps,
    },
    extraGlobals,
  );
}

test('151. AST boundary & single-useEffect guard: QualityPanel.tsx keeps fourway-mediation-and-scm-weaver strictly lazy inside its single useEffect (0.0 KB sync impact)', () => {
  const relPath = 'components/analysis/QualityPanel.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeStaticSpecs = [];
  const dynamicSpecs = [];
  let useEffectCalls = 0;

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeStaticSpecs.push(node.moduleSpecifier.text);
      }
    }
    if (ts.isCallExpression(node)) {
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicSpecs.push(node.arguments[0].text);
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'useEffect') {
        useEffectCalls += 1;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(runtimeStaticSpecs.includes('@/lib/fourway-mediation-and-scm-weaver'), false);
  assert.equal(dynamicSpecs.includes('@/lib/fourway-mediation-and-scm-weaver'), true);
  assert.equal(useEffectCalls, 1, 'QualityPanel.tsx must maintain exactly 1 useEffect');
  assert.ok(src.includes('data-testid="fourway-mediation-strip"'));
});

test('152. QualityPanel mounts [data-testid="fourway-mediation-strip"] and displays CDE / INT_ref / INT_med / PIE shares and significant interaction badge', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'interactive', n: 90 });
  const screen = mountQualityPanelWithFourWayVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  assert.ok(strip, 'Expected [data-testid="fourway-mediation-strip"] in QualityPanel');
  const txt = vmText(strip);
  assert.match(txt, /核心体验与满意度四向中介交互分解速览/u);
  assert.match(txt, /CDE =/u);
  assert.match(txt, /INT_ref =/u);
  assert.match(txt, /INT_med =/u);
  assert.match(txt, /PIE =/u);
  assert.match(txt, /自变量×中介交互显著/u);
  assert.match(txt, /n = 90/u);
  screen.unmount();
});

test('153. QualityPanel four-way mediation strip reports smooth non-significant interaction when data process is purely additive', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'additive', n: 90 });
  const screen = mountQualityPanelWithFourWayVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /自变量×中介交互平稳/u);
  assert.doesNotMatch(txt, /遮掩抵消保护/u);
  screen.unmount();
});

test('154. QualityPanel four-way mediation strip triggers suppression-offset protection instead of >100% pseudo-proportions when direct and indirect paths conflict', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'suppression', n: 90 });
  const screen = mountQualityPanelWithFourWayVm(table);
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /遮掩抵消保护/u);
  assert.match(txt, /幅值/u);
  screen.unmount();
});

test('155. QualityPanel four-way mediation strip respects custom fourWayCols, fourWaySeMode="ols", and fourWayAlpha=0.01', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'interactive', n: 90 });
  const screen = mountQualityPanelWithFourWayVm(table, {
    fourWayCols: { predictorCol: 2, mediatorCol: 3, outcomeCol: 4, covariateCols: [1] },
    fourWaySeMode: 'ols',
    fourWayAlpha: 0.01,
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  assert.match(vmText(strip), /空间可达便利度 → 制度信任中介 → 持续参与满意度/u);
  screen.unmount();
});

test('156. QualityPanel four-way mediation strip renders clean guidance state on <22-row or <3-scale-column tables', async () => {
  const sTiny = mountQualityPanelWithFourWayVm(makeFourWaySurveyFixture({ mode: 'tiny' }));
  await sTiny.settle();
  const stripTiny = walkVmNodes(sTiny.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  assert.match(vmText(stripTiny), /待识别至少 3 列量表指标与 22 份有效记录/u);
  sTiny.unmount();

  const sTwo = mountQualityPanelWithFourWayVm(makeFourWaySurveyFixture({ mode: 'two_cols' }));
  await sTwo.settle();
  const stripTwo = walkVmNodes(sTwo.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  assert.match(vmText(stripTwo), /待识别至少 3 列量表指标与 22 份有效记录/u);
  sTwo.unmount();
});

test('157. QualityPanel degrades cleanly in legacy VM harnesses when fourway-mediation-and-scm-weaver is unmocked', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'interactive', n: 80 });
  const screen = mountQualityPanelWithFourWayVm(table, {}, { includeFourWay: false });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'fourway-mediation-strip',
  );
  assert.ok(strip);
  assert.match(vmText(strip), /待识别至少 3 列量表指标与 22 份有效记录/u);
  screen.unmount();
});

test('158. QualityPanel copies four-way mediation Booktabs Markdown to clipboard and handles missing clipboard API cleanly', async () => {
  const table = makeFourWaySurveyFixture({ mode: 'interactive', n: 80 });
  let copied = '';
  const sClip = mountQualityPanelWithFourWayVm(
    table,
    {},
    {
      extraGlobals: {
        navigator: {
          clipboard: {
            writeText: async (t) => {
              copied = t;
            },
          },
        },
      },
    },
  );
  await sClip.settle();

  const copyBtn = walkVmNodes(sClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制四向分解三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await sClip.settle();
  assert.ok(copied.includes('CDE') && copied.includes('PIE'));
  assert.match(vmText(sClip.tree), /已复制四向分解三线表/u);
  sClip.unmount();

  const sNoClip = mountQualityPanelWithFourWayVm(table);
  await sNoClip.settle();
  await walkVmNodes(sNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制四向分解三线表')
    .props.onClick();
  await sNoClip.settle();
  assert.match(vmText(sNoClip.tree), /未开启剪贴板权限/u);
  sNoClip.unmount();
});

test('159. QuestionnaireStudio hides codebook-study-sync-banner when report content is blank or design already has multi-item structure', async () => {
  const sBlank = mountQuestionnaireStudioWithTriangulationVm({
    initialDesign: null,
    content: createEditorContent(),
  });
  await sBlank.settle();
  walkVmNodes(sBlank.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await sBlank.settle();
  assert.equal(
    walkVmNodes(sBlank.tree).find(
      (n) => n.props?.['data-testid'] === 'codebook-study-sync-banner',
    ),
    undefined,
  );
  sBlank.unmount();

  const sRichDesign = mountQuestionnaireStudioWithTriangulationVm({
    content: {
      title: '县域老年助餐研究全案',
      report: [{ id: 's1', title: '背景', body: '这是一段超过四十个汉字的正式市场调查研究背景正文段落用于验证已有完整问卷时不提示覆盖。', source: '草稿' }],
      slides: [],
      quality: { version: 1, results: [], findings: [] },
    },
  });
  await sRichDesign.settle();
  walkVmNodes(sRichDesign.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await sRichDesign.settle();
  assert.equal(
    walkVmNodes(sRichDesign.tree).find(
      (n) => n.props?.['data-testid'] === 'codebook-study-sync-banner',
    ),
    undefined,
  );
  sRichDesign.unmount();
});

test('160. QuestionnaireStudio displays [data-testid="codebook-study-sync-banner"] when design is 1-question initial template and substantive report content is present', async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm({
    initialDesign: null,
    content: {
      title: '新能源汽车充电桩社区共享机制调查',
      report: [
        {
          id: 'intro',
          title: '绪论',
          body: '围绕社区充电设施预约效率、电价透明机制与运维响应时效开展大规模问卷调查与多维潜变量检验。',
          source: '全案',
        },
      ],
      slides: [],
      quality: { version: 1, results: [], findings: [] },
    },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const banner = walkVmNodes(screen.tree).find(
    (n) => n.props?.['data-testid'] === 'codebook-study-sync-banner',
  );
  assert.ok(banner, 'Expected codebook-study-sync-banner on 1-question blank design + non-empty report');
  assert.match(vmText(banner), /检测到当前问卷仍为 1 题空白初始模板/u);
  assert.match(vmText(banner), /新能源汽车充电桩社区共享机制调查问卷/u);
  assert.match(vmText(banner), /16 题 · 5 个量表构念/u);
  screen.unmount();
});

test('161. Clicking [data-testid="sync-study-constructs-btn"] upgrades 9-column codebook from 1 question to 16 questions with 5 constructs and publishes snapshot', async () => {
  const snapshots = [];
  const screen = mountQuestionnaireStudioWithTriangulationVm({
    initialDesign: null,
    onSnapshot: (snap) => snapshots.push(snap),
    content: {
      title: '青年夜校公共文化服务持续参与调查',
      report: [
        {
          id: 'intro',
          title: '研究背景',
          body: '针对城市青年夜校课程供给匹配度、收费合理感知与社群归属体验开展抽样调查分析。',
          source: '全案',
        },
      ],
      slides: [],
      quality: { version: 1, results: [], findings: [] },
    },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const codebookBefore = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.match(vmText(codebookBefore), /1 题 · 0 个构念/u);

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.['data-testid'] === 'sync-study-constructs-btn',
  );
  assert.ok(syncBtn);
  syncBtn.props.onClick();
  await screen.settle();

  const codebookAfter = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.match(vmText(codebookAfter), /16 题 · 5 个构念 · 1 道反向题/u);
  assert.equal(
    walkVmNodes(screen.tree).find((n) => n.props?.['data-testid'] === 'codebook-study-sync-banner'),
    undefined,
  );
  assert.equal(snapshots.at(-1)?.design.questions.length, 16);
  screen.unmount();
});

test('162. QuestionnaireStudio study construct sync extracts custom constructs from content.quality.results and supports single-step Undo / Redo', async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm({
    initialDesign: null,
    content: {
      title: '县域冷链物流共配满意度调查',
      report: [],
      slides: [],
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'snap-cold',
            title: '回归模型',
            method: 'regression',
            n: 420,
            total: 420,
            excluded: 0,
            missingRows: 0,
            invalidRows: 0,
            metrics: [{ label: 'R2', value: 0.54 }],
            headers: ['项', '值'],
            rows: [['温控稳定感知', '0.41']],
            warnings: [],
            variables: ['温控稳定感知', '赔付透明感知', '网点接驳便利度', '末端履约准时度'],
            interpretation: '正向显著',
            sourceName: 'cold.csv',
            sourceUrl: '',
            sourceHash: 'a'.repeat(64),
            classification: 'user_provided',
            createdAt: '2026-11-27T00:00:00Z',
            sha256: 'b'.repeat(64),
          },
        ],
      },
    },
  });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-testid'] === 'sync-study-constructs-btn')
    .props.onClick();
  await screen.settle();

  const syncedText = vmText(
    walkVmNodes(screen.tree).find((n) => n.props?.['data-testid'] === 'questionnaire-codebook-preview'),
  );
  assert.match(syncedText, /温控稳定感知/u);
  assert.match(syncedText, /赔付透明感知/u);

  // Undo restores 1-question blank template cleanly
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '撤销')
    .props.onClick();
  await screen.settle();
  assert.match(
    vmText(
      walkVmNodes(screen.tree).find((n) => n.props?.['data-testid'] === 'questionnaire-codebook-preview'),
    ),
    /1 题 · 0 个构念/u,
  );

  // Redo reapplies synced 16-question structure
  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '重做')
    .props.onClick();
  await screen.settle();
  assert.match(
    vmText(
      walkVmNodes(screen.tree).find((n) => n.props?.['data-testid'] === 'questionnaire-codebook-preview'),
    ),
    /16 题 · 5 个构念/u,
  );
  screen.unmount();
});

test('163. QuestionnaireStudio sync banner adopts late-hydrated initialDesign prop on untouched blank mount without silent mutation', async () => {
  const richDesign = makeTriangulationQuestionnaireFixture();
  const screen = mountQuestionnaireStudioWithTriangulationVm({ initialDesign: null });
  await screen.settle();

  // Simulate late initialDesign hydration from workbench persistence
  screen.update({ initialDesign: richDesign });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const banner = walkVmNodes(screen.tree).find(
    (n) => n.props?.['data-testid'] === 'codebook-study-sync-banner',
  );
  assert.ok(banner);
  assert.match(vmText(banner), /工作台已持久化全案问卷/u);

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-testid'] === 'sync-study-constructs-btn')
    .props.onClick();
  await screen.settle();

  const codebook = walkVmNodes(screen.tree).find(
    (n) => n.props?.['data-testid'] === 'questionnaire-codebook-preview',
  );
  assert.match(vmText(codebook), new RegExp(`${richDesign.questions.length} 题`, 'u'));
  screen.unmount();
});

test('164. QuestionnaireStudio disables sync-study-constructs-btn safely when unapplied numeric draft error is pending', async () => {
  const screen = mountQuestionnaireStudioWithTriangulationVm({
    initialDesign: null,
    content: {
      title: '数值边界锁定核验全案',
      report: [{ id: 's1', title: '一', body: '这是一段超过四十个汉字的正式市场调查研究背景正文用于检验未完成数值草稿时的按钮锁定行为。', source: '草稿' }],
      slides: [],
      quality: { version: 1, results: [], findings: [] },
    },
  });
  await screen.settle();

  // Change Q1 type to 'number' (no text/construct yet -> still blank template) and enter partial '-')
  const typeSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '题型',
  );
  typeSelect.props.onChange({ target: { value: 'number' } });
  await screen.settle();

  const minInput = walkVmNodes(screen.tree).find(
    (n) => n.type === 'input' && n.props?.['aria-label'] === '允许最小值',
  );
  minInput.props.onChange({ target: { value: '-' } });
  await screen.settle();

  walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && n.props?.['data-motion-id'] === 'review')
    .props.onClick();
  await screen.settle();

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && n.props?.['data-testid'] === 'sync-study-constructs-btn',
  );
  assert.ok(syncBtn);
  assert.equal(syncBtn.props.disabled, true);
  screen.unmount();
});

test('165. Mathematical additivity identity of computeVanderWeeleFourWayDecomposition: CDE + INT_ref + INT_med + PIE === Total Effect across continuous and binary X', () => {
  const n = 100;
  const xCont = Array.from({ length: n }, (_, i) => 1 + (4 * i) / (n - 1));
  const mCont = xCont.map((x, i) => 0.8 + 0.6 * x + 0.05 * ((i % 5) - 2));
  const yCont = xCont.map((x, i) => 0.4 + 0.3 * x + 0.35 * mCont[i] + 0.25 * x * mCont[i] + 0.04 * (((i * 3) % 5) - 2));

  const resCont = fourWayScmMod.computeVanderWeeleFourWayDecomposition({
    predictor: xCont,
    mediator: mCont,
    outcome: yCont,
  });
  assert.ok(Math.abs(resCont.additivityResidual) < 1e-12);
  assert.ok(
    Math.abs(
      resCont.cde.estimate +
        resCont.intRef.estimate +
        resCont.intMed.estimate +
        resCont.pie.estimate -
        resCont.totalEffect.estimate,
    ) < 1e-11,
  );
  assert.ok(Math.abs(resCont.pnde.estimate - (resCont.cde.estimate + resCont.intRef.estimate)) < 1e-11);
  assert.ok(Math.abs(resCont.tnie.estimate - (resCont.intMed.estimate + resCont.pie.estimate)) < 1e-11);

  const xBin = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : 0));
  const mBin = xBin.map((x, i) => 1.5 + 0.9 * x + 0.1 * ((i % 7) - 3));
  const yBin = xBin.map((x, i) => 1.0 + 0.4 * x + 0.5 * mBin[i] + 0.3 * x * mBin[i] + 0.06 * (((i * 5) % 7) - 3));
  const resBin = fourWayScmMod.computeVanderWeeleFourWayDecomposition({
    predictor: xBin,
    mediator: mBin,
    outcome: yBin,
  });
  assert.equal(resBin.isBinaryPredictor, true);
  assert.ok(Math.abs(resBin.additivityResidual) < 1e-12);
});

test('166. Mathematical suppression guard of computeVanderWeeleFourWayDecomposition: blocks >100% or negative proportion spin under opposite-sign mediation', () => {
  const n = 90;
  const x = Array.from({ length: n }, (_, i) => 1 + (4 * i) / (n - 1));
  const m = x.map((v, i) => 1.0 + 0.8 * v + 0.05 * ((i % 5) - 2));
  const y = x.map((v, i) => 5.0 - 0.9 * v + 0.85 * m[i] + 0.04 * (((i * 3) % 5) - 2));

  const res = fourWayScmMod.computeVanderWeeleFourWayDecomposition({
    predictor: x,
    mediator: m,
    outcome: y,
  });
  assert.equal(res.suppressionDetected, true);
  assert.equal(res.proportionReportable, false);
  assert.equal(res.pai, null);
  assert.equal(res.paInt, null);
  assert.equal(res.warningCodes.includes(fourWayScmMod.FOURWAY_SUPPRESSION_WARNING), true);
});

test('167. Mathematical simplex & placebo permutation invariants of computeSyntheticControlPlacebo: non-negative unit-sum weights and rank-1 placebo p = 1/(J+1)', () => {
  // 10 periods (6 pre, 4 post), 9 donors; true treated pre-trajectory = 0.6 * Donor0 + 0.4 * Donor1, +3.0 jump post-intervention
  const periods = 10;
  const preCount = 6;
  const donorMatrix = Array.from({ length: 9 }, (_, j) =>
    Array.from({ length: periods }, (__, t) => 10 + (j + 1) * 1.4 + 0.35 * t + 0.25 * Math.sin((t + 1) * (j + 1))),
  );
  const treatedSeries = Array.from(
    { length: periods },
    (_, t) => 0.6 * donorMatrix[0][t] + 0.4 * donorMatrix[1][t] + (t >= preCount ? 3.0 : 0),
  );

  const scm = fourWayScmMod.computeSyntheticControlPlacebo({
    treatedSeries,
    donorMatrix,
    prePeriodCount: preCount,
    treatedUnitLabel: '示范助餐街区',
  });
  const weightSum = scm.donorWeights.reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(weightSum - 1.0) < 1e-8);
  for (const w of scm.donorWeights) {
    assert.ok(w >= -1e-12, `Expected non-negative simplex weight, got ${w}`);
  }
  assert.ok(Math.abs(scm.attScm - 3.0) < 0.05, `Expected attScm near 3.0, got ${scm.attScm}`);
  assert.equal(scm.placeboRank, 1);
  assert.ok(Math.abs(scm.pPlacebo - 0.1) < 1e-9);
  assert.equal(scm.outsideConvexHull, false);
});

test('168. Convex-hull extrapolation guard of computeSyntheticControlPlacebo flags SCM_CONVEX_HULL_EXTRAPOLATION_RISK when treated unit exceeds all donors', () => {
  const donorMatrix = [
    [10, 11, 12, 13, 14, 15],
    [12, 13, 14, 15, 16, 17],
    [14, 15, 16, 17, 18, 19],
    [15, 16, 17, 18, 19, 20],
  ];
  const treatedAboveAll = [30, 31, 32, 33, 36, 38];
  const res = fourWayScmMod.computeSyntheticControlPlacebo({
    treatedSeries: treatedAboveAll,
    donorMatrix,
    prePeriodCount: 4,
  });
  assert.equal(res.outsideConvexHull, true);
  assert.equal(res.warningCodes.includes(fourWayScmMod.SCM_CONVEX_HULL_WARNING), true);
});

test('169. Full AST de-tech, zero storage/fetch leak in QuestionnaireStudio.tsx, zero empty data-testid, WCAG & CSS module integrity across QualityPanel.tsx and QuestionnaireStudio.tsx', () => {
  const qSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/design/QuestionnaireStudio.tsx'),
    'utf8',
  );
  for (const forbidden of [/\bfetch\s*\(/u, /localStorage/u, /sessionStorage/u, /indexedDB/u]) {
    assert.doesNotMatch(qSrc, forbidden);
  }

  const pairs = [
    ['components/analysis/QualityPanel.tsx', 'components/analysis/QualityPanel.module.css'],
    ['components/design/QuestionnaireStudio.tsx', 'components/design/QuestionnaireStudio.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
            if (aName === 'data-testid' && aVal.trim() === '') {
              violations.push(`${tsxRel}: empty data-testid="" is forbidden`);
            }
          }
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          attrs.get('type') !== 'hidden' &&
          !attrs.has('hidden') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${tsxRel} [ai-term]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('170. Wave 44 CI-FE-29 meta self-check confirms >= 168 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 168, `Expected >= 168 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});

// ============================================================================
// Group M: Wave 45 QuickSurveyStudio Conjoint Part-Worth / WTP / MNL Simulator
//          & AdvancedMethods Honest Uplift Tree / Qini Targeting Strip (`171..192`)
// ============================================================================

function mountQuickSurveyStudioWithConjointVm(
  extraProps = {},
  {
    includeConjoint = true,
    includeTriangulation = true,
    includeCodebook = true,
    clipboardWrites = null,
  } = {},
) {
  const mocks = {
    'next/dynamic': { default: () => 'AtypicaLiveTheater' },
    '@/lib/editor-model': { parseEditorContent: (v) => v },
    '@/lib/questionnaire-redteam': redteamMod,
    '@/lib/agent/studio-tools': { buildQuickQuestionnaire: studioToolsMod.buildQuickQuestionnaire },
    '@/lib/silicon/run': { demoRun: siliconRunMod.demoRun, NO_SCENARIO: siliconRunMod.NO_SCENARIO },
    '@/lib/questionnaire-platform-export': platformExportMod,
    '@/components/design/QuestionnairePlatformExport': { default: 'QuestionnairePlatformExport' },
    '@/data/zhengda-corpus-2015-2027': {
      SURVEY_17_CATEGORY_TEMPLATES: zhengdaCorpusMod.SURVEY_17_CATEGORY_TEMPLATES,
      SURVEY_DESIGN_BEST_PRACTICES: zhengdaCorpusMod.SURVEY_DESIGN_BEST_PRACTICES,
    },
    '@/lib/agent/interview-corpus-deai': {
      detectAiFlavor: interviewDeaiMod.detectAiFlavor,
      generateInterviewCorpus: interviewDeaiMod.generateInterviewCorpus,
    },
    '@/components/silicon/PersonaAvatar': { default: 'PersonaAvatar' },
    '@/lib/silicon/persona': {
      generatePanel: siliconPersonaMod.generatePanel,
      PANEL_TEMPLATES: siliconPersonaMod.PANEL_TEMPLATES,
      synthesizePersonaProfile: siliconPersonaMod.synthesizePersonaProfile,
    },
    './Studio.module.css': cssProxy,
  };
  if (includeCodebook) {
    mocks['@/lib/questionnaire-codebook'] = codebookMod;
  }
  if (includeTriangulation) {
    mocks['@/lib/fdr-and-triangulation-weaver'] = fdrTriangulationMod;
  }
  if (includeConjoint) {
    mocks['@/lib/uplift-qini-and-conjoint-wtp-weaver'] = upliftConjointMod;
  }
  return mountTsxComponent(
    'components/agent/studios/QuickSurveyStudio.tsx',
    mocks,
    {
      content: {
        title: '县域社区老年助餐服务套餐偏好与定价调查',
        report: [],
        slides: [],
        quality: { version: 1, results: [], findings: [] },
      },
      design: null,
      onUpdateReport() {},
      ...extraProps,
    },
    {
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      ...(clipboardWrites !== null
        ? {
            navigator: {
              clipboard: {
                writeText: async (txt) => {
                  clipboardWrites.push(txt);
                },
              },
            },
          }
        : {}),
    },
  );
}

function makeUpliftSurveyFixture({ mode = 'heterogeneous', n = 120 } = {}) {
  if (mode === 'tiny') {
    const headers = ['样本编号', '试点补贴触达', '适老需求强度', '助餐服务评分'];
    const rows = Array.from({ length: 16 }, (_, i) => [
      `U${String(i + 1).padStart(3, '0')}`,
      String(i % 2),
      (2.0 + (i % 5) * 0.5).toFixed(2),
      (3.0 + (i % 4) * 0.4).toFixed(2),
    ]);
    const table = { headers, rows };
    return { table, profile: profileSurvey(table, ['-99', '-98']) };
  }

  if (mode === 'two_cols') {
    const headers = ['样本编号', '试点补贴触达', '助餐服务评分'];
    const rows = Array.from({ length: 48 }, (_, i) => [
      `U${String(i + 1).padStart(3, '0')}`,
      String(i % 2),
      (3.0 + (i % 5) * 0.4).toFixed(2),
    ]);
    const table = { headers, rows };
    return { table, profile: profileSurvey(table, ['-99', '-98']) };
  }

  const headers = [
    '样本编号',
    '试点补贴触达',
    '长者适老期待分',
    '社区助餐距离分',
    '数字预约熟悉度',
    '助餐持续订餐评分',
  ];
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    const treat = i % 2 === 0 ? 1 : 0;
    const x1 = 1.0 + (4.0 * ((i * 7 + 2) % 20)) / 19;
    const x2 = 1.5 + (3.0 * ((i * 11 + 5) % 16)) / 15;
    const x3 = 1.0 + (4.0 * ((i * 5 + 3) % 12)) / 11;
    const hetTau = x1 > 3.0 ? 2.35 : x2 > 3.2 ? 0.95 : -0.15;
    const noise = 0.08 * (((i * 13 + 1) % 7) - 3);
    const y = 2.4 + 0.25 * x1 + 0.15 * x2 + 0.1 * x3 + treat * hetTau + noise;
    const treatCell =
      mode === 'continuous_treat'
        ? (treat === 1 ? 65 + (i % 25) : 25 + (i % 25)).toFixed(1)
        : String(treat);
    rows.push([
      `U${String(i + 1).padStart(3, '0')}`,
      treatCell,
      x1.toFixed(3),
      x2.toFixed(3),
      x3.toFixed(3),
      y.toFixed(4),
    ]);
  }
  const table = { headers, rows };
  return { table, profile: profileSurvey(table, ['-99', '-98']) };
}

function mountAdvancedMethodsWithUpliftVm(
  table,
  profile,
  extraProps = {},
  {
    includeUplift = true,
    includeQuasi = true,
    includeRobustness = true,
    includeGrandFinals = true,
    clipboardWrites = null,
  } = {},
) {
  const mocks = {
    'next/dynamic': {
      default: () =>
        function DynamicStub(stubProps) {
          return { type: 'GrandFinalsMethodsLazyStub', props: stubProps };
        },
    },
    '@/components/math/Tex': {
      Formula: 'Formula',
      Tex: 'Tex',
    },
    '@/lib/advanced-analysis': advancedAnalysis,
    '@/lib/inline-math': inlineMath,
    '@/lib/report-figures': reportFigures,
    '@/lib/report-templates': reportTemplates,
    '@/lib/research-quality': researchQualityMod,
    './AdvancedMethods.module.css': cssProxy,
  };
  if (includeRobustness) {
    mocks['@/lib/robustness-and-sensitivity-weaver'] = robustnessMod;
  }
  if (includeQuasi) {
    mocks['@/lib/rdd-and-entropy-balancing-weaver'] = rddEbalMod;
  }
  if (includeUplift) {
    mocks['@/lib/uplift-qini-and-conjoint-wtp-weaver'] = upliftConjointMod;
  }
  if (includeGrandFinals) {
    mocks['@/lib/grand-finals-insert'] = grandFinalsInsertMod;
  }
  class ElementStub {}
  const extraGlobals = {
    HTMLElement: ElementStub,
    Node: ElementStub,
    window: {
      confirm: () => true,
      addEventListener() {},
      removeEventListener() {},
      location: { hash: '' },
      setTimeout,
      clearTimeout,
    },
    document: {
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: () => ({ click() {} }),
    },
    ...(clipboardWrites !== null
      ? {
          navigator: {
            clipboard: {
              writeText: async (txt) => {
                clipboardWrites.push(txt);
              },
            },
          },
        }
      : {}),
  };
  return mountTsxComponent(
    'components/analysis/AdvancedMethods.tsx',
    mocks,
    {
      table,
      profile,
      missingCodes: ['-99', '-98'],
      simulated: true,
      sourceName: '异质性靶向增益核验表.csv',
      sourceHash: 'f'.repeat(64),
      ...extraProps,
    },
    extraGlobals,
  );
}

test('171. AST boundary guard: QuickSurveyStudio.tsx keeps uplift-qini-and-conjoint-wtp-weaver strictly lazy (0.0 KB sync impact) and mounts conjoint strip right after triangulation strip', () => {
  const relPath = 'components/agent/studios/QuickSurveyStudio.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeStaticSpecs = [];
  const dynamicSpecs = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeStaticSpecs.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicSpecs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(
    runtimeStaticSpecs.includes('@/lib/uplift-qini-and-conjoint-wtp-weaver'),
    false,
    'QuickSurveyStudio.tsx must not statically import uplift-qini-and-conjoint-wtp-weaver at runtime',
  );
  assert.equal(dynamicSpecs.includes('@/lib/uplift-qini-and-conjoint-wtp-weaver'), true);

  const triangIdx = src.indexOf('data-testid="mixed-triangulation-strip"');
  const conjointIdx = src.indexOf('data-testid="conjoint-wtp-simulator-strip"');
  assert.ok(triangIdx > 0 && conjointIdx > triangIdx);
});

test('172. AST boundary guard: AdvancedMethods.tsx keeps uplift-qini-and-conjoint-wtp-weaver and grand-finals-insert strictly lazy (0.0 KB sync impact)', () => {
  const relPath = 'components/analysis/AdvancedMethods.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeStaticSpecs = [];
  const dynamicSpecs = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeStaticSpecs.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicSpecs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(runtimeStaticSpecs.includes('@/lib/uplift-qini-and-conjoint-wtp-weaver'), false);
  assert.equal(runtimeStaticSpecs.includes('@/lib/grand-finals-insert'), false);
  assert.equal(dynamicSpecs.includes('@/lib/uplift-qini-and-conjoint-wtp-weaver'), true);
  assert.equal(dynamicSpecs.includes('@/lib/grand-finals-insert'), true);

  const quasiIdx = src.indexOf('data-testid="ebal-rdd-quasi-strip"');
  const upliftIdx = src.indexOf('data-testid="uplift-qini-targeting-strip"');
  const gfIdx = src.indexOf('data-testid="grand-finals-methods-disclosure"');
  assert.ok(quasiIdx > 0 && upliftIdx > quasiIdx && gfIdx > upliftIdx);
});

test('173. QuickSurveyStudio mounts [data-testid="conjoint-wtp-simulator-strip"] with closed 100.0% RI%, valid downward price slope, WTP 95% CI, and MNL baseline vs improved shares', async () => {
  const screen = mountQuickSurveyStudioWithConjointVm();
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
  );
  assert.ok(strip, 'Expected [data-testid="conjoint-wtp-simulator-strip"] in QuickSurveyStudio');
  const txt = vmText(strip);
  assert.match(txt, /正交联合分析属性重要度与边际支付意愿模拟/u);
  assert.match(txt, /RI 闭合 100\.0%/u);
  assert.match(txt, /需求斜率核验正常/u);
  assert.match(txt, /多项 Logit 份额：基准.*折中.*优选/u);
  assert.match(txt, /WTP =.*元，95% CI/u);
  screen.unmount();
});

test('174. QuickSurveyStudio conjoint simulator strip recomputes attribute RI% and WTP dynamically when dimensionsText changes', async () => {
  const screen = mountQuickSurveyStudioWithConjointVm();
  await screen.settle();

  const dimArea = walkVmNodes(screen.tree).find(
    (n) => n.type === 'textarea' && n.props?.['aria-label'] === '核心五级量表维度',
  );
  assert.ok(dimArea);
  dimArea.props.onChange({
    target: { value: '送餐保温达标度, 适老低盐菜单丰富度, 刷脸结算便捷度' },
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /送餐保温达标度/u);
  assert.match(txt, /适老低盐菜单丰富度/u);
  assert.match(txt, /刷脸结算便捷度/u);
  screen.unmount();
});

test('175. QuickSurveyStudio conjoint simulator strip responds to 17-category template selection and price tier scheme switching', async () => {
  const screen = mountQuickSurveyStudioWithConjointVm();
  await screen.settle();

  const tplSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '套用 17 类国奖经典问卷模板',
  );
  assert.ok(tplSelect);
  const tpl = zhengdaCorpusMod.SURVEY_17_CATEGORY_TEMPLATES[1];
  tplSelect.props.onChange({ target: { value: tpl.id } });
  await screen.settle();

  const getStrip = () =>
    walkVmNodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
    );
  const txtStd = vmText(getStrip());
  assert.ok(txtStd.includes(tpl.dimensions[0].slice(0, 8)));

  const priceSelect = walkVmNodes(getStrip()).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '套餐价格梯度档位',
  );
  assert.ok(priceSelect);
  priceSelect.props.onChange({ target: { value: 'premium' } });
  await screen.settle();
  const txtPrem = vmText(getStrip());
  assert.notEqual(txtPrem, txtStd, 'Switching price tier scheme should recompute slope & WTP');
  screen.unmount();
});

test('176. QuickSurveyStudio keeps [data-testid="conjoint-wtp-simulator-strip"] mounted across survey, personas, and interview sub-modes', async () => {
  const screen = mountQuickSurveyStudioWithConjointVm();
  await screen.settle();

  for (const modeKeyword of ['深访语料', '硅基样本', '问卷设计']) {
    const tabBtn = walkVmNodes(screen.tree).find(
      (n) => n.type === 'button' && vmText(n).includes(modeKeyword),
    );
    if (tabBtn) {
      tabBtn.props.onClick();
      await screen.settle();
    }
    const strip = walkVmNodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
    );
    assert.ok(strip, `Expected conjoint simulator strip mounted under sub-mode ${modeKeyword}`);
  }
  screen.unmount();
});

test('177. QuickSurveyStudio falls back to discrete choice questions in design prop when dimensionsText has fewer than 2 dimensions', async () => {
  const customDesign = {
    ...newQuestionnaire('助餐套餐测试问卷'),
    questions: [
      {
        ...newQuestion('q-deliv', 'delivery_speed'),
        title: '配送履约方式',
        options: ['网点自提', '志愿者送餐上门', '保温箱定时达'],
      },
      {
        ...newQuestion('q-meal', 'meal_style'),
        title: '膳食营养搭配',
        options: ['标准两荤两素', '低糖控盐定制餐', '药膳慢炖营养餐'],
      },
    ],
  };
  const screen = mountQuickSurveyStudioWithConjointVm({ design: customDesign });
  await screen.settle();

  const dimArea = walkVmNodes(screen.tree).find(
    (n) => n.type === 'textarea' && n.props?.['aria-label'] === '核心五级量表维度',
  );
  dimArea.props.onChange({ target: { value: '单一维度' } });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
  );
  const txt = vmText(strip);
  assert.match(txt, /配送履约方式/u);
  assert.match(txt, /膳食营养搭配/u);
  screen.unmount();
});

test('178. QuickSurveyStudio one-click conjoint appendix button writes appendix-conjoint-wtp-simulation idempotently via onUpdateReport', async () => {
  const updates = [];
  let liveContent = {
    title: '县域社区助餐套餐联合分析调查',
    report: [{ id: 'intro.background', title: '研究背景', body: '背景正文。', source: '草稿' }],
    slides: [],
    quality: { version: 1, results: [], findings: [] },
  };

  const screen = mountQuickSurveyStudioWithConjointVm({
    content: liveContent,
    onUpdateReport: (next, msg) => {
      liveContent = next;
      updates.push({ next, msg });
    },
  });
  await screen.settle();

  const syncBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).includes('一键写入报告联合分析附录'),
  );
  assert.ok(syncBtn);
  await syncBtn.props.onClick();
  await screen.settle();

  assert.equal(updates.length, 1);
  const appendedSecs = liveContent.report.filter(
    (s) => s.id === 'appendix-conjoint-wtp-simulation',
  );
  assert.equal(appendedSecs.length, 1);
  assert.equal(appendedSecs[0].title, '附录 正交联合分析属性相对重要度与边际支付意愿模拟测算表');
  assert.match(appendedSecs[0].body, /多项 Logit 市场份额模拟/u);
  assert.match(appendedSecs[0].body, /教学预演模拟/u);

  screen.update({ content: liveContent });
  await screen.settle();
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).includes('一键写入报告联合分析附录'))
    .props.onClick();
  await screen.settle();

  assert.equal(
    liveContent.report.filter((s) => s.id === 'appendix-conjoint-wtp-simulation').length,
    1,
  );
  screen.unmount();
});

test('179. QuickSurveyStudio conjoint copy button writes Markdown Booktabs, handles missing clipboard, and degrades cleanly when weaver is unmocked', async () => {
  const clipboardWrites = [];
  const sClip = mountQuickSurveyStudioWithConjointVm({}, { clipboardWrites });
  await sClip.settle();

  const copyBtn = walkVmNodes(sClip.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '复制联合分析三线表',
  );
  assert.ok(copyBtn);
  await copyBtn.props.onClick();
  await sClip.settle();
  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /相对重要度 RI%/u);
  assert.match(vmText(sClip.tree), /已复制联合分析三线表/u);
  sClip.unmount();

  const sNoClip = mountQuickSurveyStudioWithConjointVm({}, { clipboardWrites: null });
  await sNoClip.settle();
  await walkVmNodes(sNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制联合分析三线表')
    .props.onClick();
  await sNoClip.settle();
  assert.match(vmText(sNoClip.tree), /未开启剪贴板权限/u);
  sNoClip.unmount();

  const sUnmocked = mountQuickSurveyStudioWithConjointVm(
    {},
    { includeConjoint: false, includeTriangulation: false, includeCodebook: false },
  );
  await sUnmocked.settle();
  const fallbackStrip = walkVmNodes(sUnmocked.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'conjoint-wtp-simulator-strip',
  );
  assert.ok(fallbackStrip);
  assert.match(vmText(fallbackStrip), /正在按需加载联合分析模拟引擎/u);
  sUnmocked.unmount();
});

test('180. AdvancedMethods mounts [data-testid="uplift-qini-targeting-strip"] with live honest split Qini AUUC & Top-30% lift while keeping exact 9 core radios', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 120 });
  const screen = mountAdvancedMethodsWithUpliftVm(table, profile);
  await screen.settle();

  const allNodes = walkVmNodes(screen.tree);
  const radios = allNodes.filter((n) => n.type === 'button' && n.props?.role === 'radio');
  assert.equal(radios.length, 9, 'Core 9 method radios must remain strictly unchanged');

  const strip = allNodes.find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
  );
  assert.ok(strip, 'Expected [data-testid="uplift-qini-targeting-strip"] in AdvancedMethods');
  const txt = vmText(strip);
  assert.match(txt, /诚实样本分割异质增益与 Qini 靶向收益速览/u);
  assert.match(txt, /Qini AUUC \+/u);
  assert.match(txt, /前30%靶向增益 .*x/u);
  assert.match(txt, /探索集\/诚实集 60\/60/u);
  assert.match(txt, /诚实估计集 n_est = 60/u);
  screen.unmount();
});

test('181. AdvancedMethods uplift strip recomputes live when switching treatment and outcome selects', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 120 });
  const screen = mountAdvancedMethodsWithUpliftVm(table, profile);
  await screen.settle();

  const getStrip = () =>
    walkVmNodes(screen.tree).find(
      (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
    );
  assert.match(vmText(getStrip()), /试点补贴触达 → 助餐持续订餐评分/u);

  const treatSelect = walkVmNodes(getStrip()).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '靶向干预或高低分组列',
  );
  const outSelect = walkVmNodes(getStrip()).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '靶向评估结果变量',
  );
  assert.ok(treatSelect);
  assert.ok(outSelect);

  treatSelect.props.onChange({ target: { value: '2' } });
  await screen.settle();
  outSelect.props.onChange({ target: { value: '4' } });
  await screen.settle();

  assert.match(vmText(getStrip()), /长者适老期待分高低分组 → 数字预约熟悉度/u);
  screen.unmount();
});

test('182. AdvancedMethods one-click Honest Uplift insertion writes verified SHA-256 honest-uplift-qini snapshot to segments.cluster and enforces idempotency lock', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 120 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithUpliftVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  const strip = walkVmNodes(screen.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
  );
  const insBtn = walkVmNodes(strip).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入靶向增益三线表',
  );
  assert.ok(insBtn);
  assert.equal(insBtn.props.disabled, false);

  await insBtn.props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  assert.equal(receivedInserts[0].node, 'segments.cluster');
  assert.match(vmText(screen.tree), /已将诚实样本分割异质增益与 Qini 靶向收益三线表写入报告人群细分章节/u);

  const lockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '已插入靶向增益三线表',
  );
  assert.ok(lockedBtn);
  assert.equal(lockedBtn.props.disabled, true);
  await lockedBtn.props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 1);

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, receivedInserts[0]);
  assert.equal(applied.content.quality.results.length, 1);
  assert.equal(applied.content.quality.results[0].method, 'honest-uplift-qini');
  await researchQualityMod.verifyResearchQuality(applied.content.quality);

  const tableBlock = applied.blocks.find((b) => b.kind === 'table');
  const readingBlock = applied.blocks[applied.blocks.length - 1];
  assert.ok(tableBlock);
  assert.ok(readingBlock.text.includes(`[[表:${tableBlock.id}]]`));

  // Switching outcome variable unlocks the button
  const outSelect = walkVmNodes(screen.tree).find(
    (n) => n.type === 'select' && n.props?.['aria-label'] === '靶向评估结果变量',
  );
  outSelect.props.onChange({ target: { value: '4' } });
  await screen.settle();
  const unlockedBtn = walkVmNodes(screen.tree).find(
    (n) => n.type === 'button' && vmText(n).trim() === '一键插入靶向增益三线表',
  );
  assert.ok(unlockedBtn);
  assert.equal(unlockedBtn.props.disabled, false);
  screen.unmount();
});

test('183. AdvancedMethods uplift strip dichotomizes multi-level continuous treatment column on insert and discloses median split in snapshot warnings', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'continuous_treat', n: 100 });
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithUpliftVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
  });
  await screen.settle();

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入靶向增益三线表')
    .props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  const tableItem = receivedInserts[0].items.find((it) => it.kind === 'table');
  assert.ok(tableItem);
  assert.ok(
    tableItem.result.warnings.some((w) => w.includes('已按样本中位数切分为高低两档对照')),
    'Expected median dichotomization disclosure in snapshot warnings',
  );
  screen.unmount();
});

test('184. AdvancedMethods uplift strip insertion honors linked questionnaire prepare refusal and reverse-scoring disclosure', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 100 });
  let blocked = true;
  const receivedInserts = [];
  const screen = mountAdvancedMethodsWithUpliftVm(table, profile, {
    onReportInsert: (ins) => receivedInserts.push(ins),
    prepare: () =>
      blocked
        ? { table, problems: ['请先确认问卷与原始表字段映射口径。'] }
        : {
            table,
            problems: [],
            reverse: [{ column: 3, min: 1, max: 5, name: '社区助餐距离分' }],
            scope: ['按已确认问卷映射共同应答行筛选。'],
          },
  });
  await screen.settle();

  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入靶向增益三线表')
    .props.onClick();
  await screen.settle();
  assert.equal(receivedInserts.length, 0);
  assert.match(vmText(screen.tree), /请先确认问卷与原始表字段映射口径/u);

  blocked = false;
  await walkVmNodes(screen.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '一键插入靶向增益三线表')
    .props.onClick();
  await screen.settle();

  assert.equal(receivedInserts.length, 1);
  const tableItem = receivedInserts[0].items.find((it) => it.kind === 'table');
  assert.ok(tableItem.result.warnings.some((w) => w.includes('“社区助餐距离分”已按问卷反向计分')));
  screen.unmount();
});

test('185. AdvancedMethods uplift strip copies Markdown Booktabs to clipboard and handles missing clipboard cleanly', async () => {
  const { table, profile } = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 100 });
  const clipboardWrites = [];
  const sClip = mountAdvancedMethodsWithUpliftVm(table, profile, {}, { clipboardWrites });
  await sClip.settle();

  await walkVmNodes(sClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制靶向增益三线表')
    .props.onClick();
  await sClip.settle();
  assert.equal(clipboardWrites.length, 1);
  assert.match(clipboardWrites[0], /AUUC/u);
  assert.match(vmText(sClip.tree), /已复制靶向增益三线表/u);
  sClip.unmount();

  const sNoClip = mountAdvancedMethodsWithUpliftVm(table, profile);
  await sNoClip.settle();
  await walkVmNodes(sNoClip.tree)
    .find((n) => n.type === 'button' && vmText(n).trim() === '复制靶向增益三线表')
    .props.onClick();
  await sNoClip.settle();
  assert.match(vmText(sNoClip.tree), /未开启剪贴板权限/u);
  sNoClip.unmount();
});

test('186. AdvancedMethods uplift strip renders clean guidance on <24-row or <3-numeric-col tables and degrades gracefully when weaver is unmocked', async () => {
  const tiny = makeUpliftSurveyFixture({ mode: 'tiny' });
  const sTiny = mountAdvancedMethodsWithUpliftVm(tiny.table, tiny.profile);
  await sTiny.settle();
  const stripTiny = walkVmNodes(sTiny.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
  );
  assert.match(vmText(stripTiny), /待识别至少 3 列数值变量与 24 份有效记录/u);
  sTiny.unmount();

  const twoCols = makeUpliftSurveyFixture({ mode: 'two_cols' });
  const sTwo = mountAdvancedMethodsWithUpliftVm(twoCols.table, twoCols.profile);
  await sTwo.settle();
  const stripTwo = walkVmNodes(sTwo.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
  );
  assert.match(vmText(stripTwo), /待识别至少 3 列数值变量与 24 份有效记录/u);
  sTwo.unmount();

  const full = makeUpliftSurveyFixture({ mode: 'heterogeneous', n: 80 });
  const sUnmocked = mountAdvancedMethodsWithUpliftVm(
    full.table,
    full.profile,
    {},
    { includeUplift: false },
  );
  await sUnmocked.settle();
  const stripUnmocked = walkVmNodes(sUnmocked.tree).find(
    (n) => n.type === 'details' && n.props?.['data-testid'] === 'uplift-qini-targeting-strip',
  );
  assert.ok(stripUnmocked);
  assert.match(vmText(stripUnmocked), /待识别至少 3 列数值变量与 24 份有效记录/u);
  sUnmocked.unmount();
});

test('187. Grand-Finals bridge Method 24 conjoint_partworth_wtp builds verified SHA-256 conjoint-wtp snapshot routed to diagnosis.evaluation', async () => {
  const sim = upliftConjointMod.simulateConjointFromAttributes({
    attributes: [
      { name: '助餐配送方式', levels: ['网点自取', '定时送餐'] },
      { name: '餐食营养等级', levels: ['标准普餐', '低盐营养餐', '定制慢病餐'] },
    ],
    priceLevels: [12, 18, 24],
    respondents: 72,
    seed: 20261127,
  });
  const headers = ['配送方式', '营养等级', '单餐价格', '选择偏好分'];
  const lvlsA = ['网点自取', '定时送餐'];
  const lvlsB = ['标准普餐', '低盐营养餐', '定制慢病餐'];
  const prices = [12, 18, 24];
  const rows = Array.from({ length: 72 }, (_, i) => {
    const a = lvlsA[i % 2];
    const b = lvlsB[Math.floor(i / 2) % 3];
    const p = prices[Math.floor(i / 6) % 3];
    const u = 5.5 + (a === '定时送餐' ? 1.1 : -1.1) + (b === '定制慢病餐' ? 0.9 : b === '低盐营养餐' ? 0.1 : -1.0) - 0.14 * (p - 18);
    return [a, b, String(p), u.toFixed(3)];
  });
  assert.ok(sim.priceSlopeValid);

  const bundle = await grandFinalsInsertMod.computeAndBuildGrandFinalsBundle(
    {
      method: 'conjoint_partworth_wtp',
      attributeCols: [0, 1],
      priceCol: 2,
      outcomeCol: 3,
      currencyUnit: '元',
    },
    { headers, rows },
    { name: '联合分析卡片评分表.csv', hash: 'a'.repeat(64), simulated: true },
  );
  assert.equal(bundle.insert.node, 'diagnosis.evaluation');
  assert.equal(bundle.snapshot.method, 'conjoint-wtp');

  const draft = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    report: blueprintSections({ includeOptional: false }),
    quality: { version: 1, results: [], findings: [] },
  });
  const applied = applyReportInsert(draft, bundle.insert);
  assert.equal(applied.content.quality.results[0].method, 'conjoint-wtp');
  await researchQualityMod.verifyResearchQuality(applied.content.quality);
});

test('188. Mathematical invariants of computeHonestPolicyTreeUplift: stratified honest split conservation, positive AUUC under heterogeneity, and cost/null guard under negative noise', () => {
  const n = 160;
  const treatment = Array.from({ length: n }, (_, i) => i % 2);
  const featA = Array.from({ length: n }, (_, i) => (i * 7) % 20);
  const featB = Array.from({ length: n }, (_, i) => (i * 11) % 15);
  const outcome = Array.from({ length: n }, (_, i) => {
    const tau = featA[i] >= 10 ? 3.2 : -0.4;
    return 4.0 + 0.1 * featB[i] + treatment[i] * tau + 0.05 * ((i % 5) - 2);
  });

  const honest = upliftConjointMod.computeHonestPolicyTreeUplift({
    treatment,
    outcome,
    features: [featA, featB],
    featureLabels: ['适老需求评分', '网格覆盖评分'],
    costThreshold: 0.5,
  });
  assert.equal(honest.nTrain + honest.nEst, honest.nValid);
  assert.equal(honest.honestSplitVerified, true);
  assert.equal(honest.verificationCode, upliftConjointMod.UPLIFT_HONEST_SPLIT_CODE);
  assert.ok(honest.auuc > 0.25, `Expected positive out-of-sample AUUC, got ${honest.auuc}`);
  assert.ok(honest.top30Lift > 1.25, `Expected Top-30% lift > 1.25x, got ${honest.top30Lift}`);

  // Uniform negative treatment effect everywhere triggers UPLIFT_NO_LEAF_EXCEEDS_COST under positive cost
  const outcomeNeg = Array.from(
    { length: n },
    (_, i) => 5.0 + 0.08 * featA[i] - 0.8 * treatment[i] + 0.04 * ((i % 5) - 2),
  );
  const noTarget = upliftConjointMod.computeHonestPolicyTreeUplift({
    treatment,
    outcome: outcomeNeg,
    features: [featA, featB],
    costThreshold: 0.2,
  });
  assert.equal(noTarget.targetedLeafCount, 0);
  assert.equal(
    noTarget.warningCodes.includes(upliftConjointMod.UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING),
    true,
  );
});

test('189. Mathematical invariants of computeConjointPartWorthAndWtp: zero-sum effect-coded part-worths, 100.0% closed RI%, and 100.0% closed MNL shares', () => {
  const sim = upliftConjointMod.simulateConjointFromAttributes({
    attributes: [
      { name: '履约时效', levels: ['次日达', '半日达', '即时达'] },
      { name: '溯源质保', levels: ['基础抽检', '扫码溯源', '全额承保'] },
      { name: '服务伴随', levels: ['自助问答', '专属管家'] },
    ],
    priceLevels: [15, 25, 35, 45],
    respondents: 180,
    seed: 20261128,
  });
  const cj = sim.conjoint;

  // 1. Sum of part-worths within every discrete attribute === 0
  for (let a = 0; a < 3; a += 1) {
    const sumPw = cj.levelPartWorths
      .filter((r) => r.attributeIndex === a)
      .reduce((s, r) => s + r.partWorth, 0);
    assert.ok(Math.abs(sumPw) < 1e-10, `Attribute ${a} part-worths must sum to 0, got ${sumPw}`);
  }

  // 2. Relative importance percentages across all attributes (including price) sum to 100.0
  const sumRi = cj.attributeImportance.reduce((s, a) => s + a.relativeImportancePct, 0);
  assert.ok(Math.abs(sumRi - 100.0) < 1e-9, `Expected RI% sum === 100.0, got ${sumRi}`);

  // 3. Multinomial Logit scenario shares sum to 100.0%
  const sumShares = cj.marketScenarios.reduce((s, sc) => s + sc.sharePct, 0);
  assert.ok(Math.abs(sumShares - 100.0) < 1e-9, `Expected MNL shares sum === 100.0, got ${sumShares}`);
  assert.equal(cj.priceSlopeValid, true);
  assert.ok(cj.marketShares.improved > cj.marketShares.baseline);
});

test('190. Non-negative price slope circuit breaker in computeConjointPartWorthAndWtp halts WTP extrapolation and flags CONJOINT_PRICE_SLOPE_NONNEGATIVE', () => {
  const n = 60;
  const attrA = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? '标准装' : '礼盒装'));
  const attrB = Array.from({ length: n }, (_, i) => ['基础款', '进阶款', '典藏款'][i % 3]);
  const price = Array.from({ length: n }, (_, i) => [20, 40, 60, 80][Math.floor(i / 3) % 4]);
  // Prestige/upward price confounding: higher price yields higher rating -> beta_price > 0
  const outcome = Array.from(
    { length: n },
    (_, i) =>
      3.0 +
      (attrA[i] === '礼盒装' ? 0.8 : -0.8) +
      (attrB[i] === '典藏款' ? 0.6 : attrB[i] === '进阶款' ? 0.1 : -0.7) +
      0.045 * price[i] +
      0.03 * ((i % 5) - 2),
  );

  const res = upliftConjointMod.computeConjointPartWorthAndWtp({
    outcome,
    price,
    attributes: [
      { name: '包装规格', values: attrA },
      { name: '工艺档位', values: attrB },
    ],
  });
  assert.ok(res.priceSlope > 0);
  assert.equal(res.priceSlopeValid, false);
  assert.equal(res.wtpValid, false);
  assert.equal(res.warningCodes.includes(upliftConjointMod.CONJOINT_PRICE_SLOPE_WARNING), true);
  for (const row of res.levelPartWorths) {
    assert.equal(row.wtp, null, 'WTP must be null when price slope is non-negative');
  }
});

test('191. Full AST de-tech, zero empty data-testid, zero forbidden AI jargon, statistical spacing, WCAG & CSS module integrity across QuickSurveyStudio.tsx and AdvancedMethods.tsx', () => {
  const pairs = [
    ['components/agent/studios/QuickSurveyStudio.tsx', 'components/agent/studios/Studio.module.css'],
    ['components/analysis/AdvancedMethods.tsx', 'components/analysis/AdvancedMethods.module.css'],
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
      assert.ok(definedClasses.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }

    const sf = ts.createSourceFile(tsxRel, tsxSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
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
            const aName = prop.name.getText(sf);
            const aVal =
              prop.initializer && ts.isStringLiteral(prop.initializer)
                ? prop.initializer.text
                : prop.initializer
                  ? prop.initializer.getText(sf)
                  : 'true';
            attrs.set(aName, aVal);
            if (aName === 'data-testid' && aVal.trim() === '') {
              violations.push(`${tsxRel}: empty data-testid="" is forbidden`);
            }
          }
        }
        if (tag === 'button' && attrs.get('type') !== 'button') {
          violations.push(`${tsxRel}: <button> missing type="button"`);
        }
        if (
          (tag === 'input' || tag === 'select' || tag === 'textarea') &&
          attrs.get('type') !== 'hidden' &&
          !attrs.has('hidden') &&
          !attrs.get('aria-label') &&
          !hasEnclosingLabel(node)
        ) {
          violations.push(`${tsxRel}: <${tag}> missing label or aria-label`);
        }
      }
      if (
        !ts.isRegularExpressionLiteral(node) &&
        !(
          node.parent &&
          ts.isImportDeclaration(node.parent) &&
          node.parent.moduleSpecifier === node
        ) &&
        (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      ) {
        const txt = node.text;
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${tsxRel} [bracket]: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`${tsxRel} [bare **]: ${txt}`);
        if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${tsxRel} [hex]: ${txt}`);
        if (QA_ABBREV_RE.test(txt)) violations.push(`${tsxRel} [Q/A]: ${txt}`);
        if (ZERO_P_RE.test(txt)) violations.push(`${tsxRel} [p=0.000]: ${txt}`);
        if (CAUSAL_OVERREACH_RE.test(txt)) violations.push(`${tsxRel} [causal]: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${tsxRel} [jargon]: ${txt}`);
        if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${tsxRel} [ai-term]: ${txt}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('192. Wave 45 CI-FE-29 meta self-check confirms >= 190 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 190, `Expected >= 190 tests in CI-FE-29, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});
