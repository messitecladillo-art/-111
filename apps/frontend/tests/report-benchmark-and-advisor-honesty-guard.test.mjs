import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADVISORS,
  advisorForNode,
  advisorReading,
  exhibitAdvisor,
  hiredAdvisors,
  SECTION_CHECKS,
  sectionIssues,
} from '../lib/agent/advisors.ts';
import {
  canPublishStudioResult,
  citationEvidenceReady,
  sameWorkspaceIdentity,
} from '../lib/agent/integration-safety.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { folio, MAIN_PAGE_LIMIT, PAGE, paginate } from '../lib/paper-layout.ts';
import { newProjectReport } from '../lib/project-report.ts';
import { emptyReference } from '../lib/references.ts';
import {
  BENCHMARK_DIMENSIONS,
  BENCHMARK_TARGETS,
  benchmarkReport,
} from '../lib/report-benchmark.ts';
import {
  DEFAULT_REPORT_OPTIONS,
  outlineKind,
  REPORT_FORMAT,
  reportExportOptions,
  reportPart,
} from '../lib/report-format.ts';
import { SIMULATED_MARK } from '../lib/report-placement.ts';
import {
  chartData,
  confirmFinding,
  defaultFinding,
  findingNeedsReview,
  makeSlideObject,
  parseResearchQuality,
  parseResultSnapshot,
  QUALITY_LIMITS,
  snapshotRecipe,
  verifyResearchQuality,
} from '../lib/research-quality.ts';

const glue = (left, right) => `${left}${right}`;

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const INTERNAL_JARGON_RE = new RegExp(
  `\\b(?:${[
    glue('Re', 'Act'),
    glue('Epistemic', 'Graph'),
    glue('BY', 'OK'),
    glue('DA', 'G'),
    `${glue('Tra', 'ck')}\\s*[12]`,
  ].join('|')})\\b`,
  'u',
);

const GLUED_STAT_TOKENS = [
  glue('Mann-Whitney', 'U'),
  glue("Cliff's", 'δ'),
  glue('Kruskal-Wallis', 'H'),
  glue("Cronbach's", 'α'),
  glue('Spearman', 'ρ'),
  glue("Cohen's", 'd'),
  glue("Cramér's", 'V'),
];

function assertUserVisibleHygiene(text, context) {
  assert.equal(typeof text, 'string', `${context}: expected string`);
  assert.doesNotMatch(
    text,
    FORBIDDEN_BRACKETS_RE,
    `${context}: must contain zero forbidden brackets: "${text}"`,
  );
  assert.doesNotMatch(
    text,
    INTERNAL_JARGON_RE,
    `${context}: must contain zero internal engineering jargon: "${text}"`,
  );
  assert.doesNotMatch(
    text,
    /\bp\s*=\s*0\.000\b/iu,
    `${context}: must contain zero p=0.000 rounding artifact: "${text}"`,
  );
  for (const token of GLUED_STAT_TOKENS) {
    assert.equal(
      text.includes(token),
      false,
      `${context}: must contain zero glued statistical symbol (${token}): "${text}"`,
    );
  }
}

function makeSection(id, title, body = '', extra = {}) {
  return { id, title, body, source: '', ...extra };
}

function findCheck(benchmark, id) {
  const found = benchmark.checks.find(c => c.id === id);
  assert.ok(found, `Expected benchmark check "${id}" to exist`);
  return found;
}

test('all 6 expert advisors partition 100% of benchmark checks cleanly and uphold pure academic Chinese hygiene', () => {
  assert.deepEqual(
    ADVISORS.map(a => a.id),
    ['design', 'evidence', 'modeling', 'figures', 'writing', 'delivery'],
  );
  assert.deepEqual(
    ADVISORS.map(a => a.glyph),
    ['设', '证', '统', '图', '写', '交'],
  );

  for (const advisor of ADVISORS) {
    assert.ok(advisor.skill.startsWith('market-research-'), advisor.id);
    assert.ok(advisor.checks.length >= 5, `${advisor.id} should cover >= 5 checks`);
    assert.ok(advisor.rules.length >= 3, `${advisor.id} should carry >= 3 working rules`);
    assertUserVisibleHygiene(advisor.name, `ADVISORS[${advisor.id}].name`);
    assertUserVisibleHygiene(advisor.glyph, `ADVISORS[${advisor.id}].glyph`);
    assertUserVisibleHygiene(advisor.line, `ADVISORS[${advisor.id}].line`);
    for (const [idx, rule] of advisor.rules.entries()) {
      assertUserVisibleHygiene(rule, `ADVISORS[${advisor.id}].rules[${idx}]`);
    }
  }

  for (const [dimId, dimLabel] of Object.entries(BENCHMARK_DIMENSIONS)) {
    assertUserVisibleHygiene(dimLabel, `BENCHMARK_DIMENSIONS.${dimId}`);
  }
  assert.deepEqual(BENCHMARK_TARGETS.abstract, [800, 2000]);
  assert.deepEqual(BENCHMARK_TARGETS.keywords, [3, 8]);

  // Verify strict 1-to-1 bijection between ADVISORS[].checks and all benchmarkReport check IDs
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap(doc => benchmarkReport(doc).checks.map(c => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap(a => a.checks);
  assert.equal(new Set(advisorOwnedIds).size, advisorOwnedIds.length);
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());

  // Verify blueprint node routing to exact specialist advisor
  assert.equal(advisorForNode('intro.literature')?.id, 'evidence');
  assert.equal(advisorForNode('references')?.id, 'evidence');
  assert.equal(advisorForNode('design.sampling')?.id, 'design');
  assert.equal(advisorForNode('data.pilot')?.id, 'design');
  assert.equal(advisorForNode('data.cleaning')?.id, 'modeling');
  assert.equal(advisorForNode('compare.groups')?.id, 'modeling');
  assert.equal(advisorForNode('drivers.regression')?.id, 'modeling');
  assert.equal(advisorForNode('diagnosis.evaluation')?.id, 'modeling');
  assert.equal(advisorForNode('sample.profile')?.id, 'figures');
  assert.equal(advisorForNode('appendix')?.id, 'delivery');
  assert.equal(advisorForNode('appendix.ai')?.id, 'delivery');
  assert.equal(advisorForNode('abstract')?.id, 'writing');
  assert.equal(advisorForNode('conclusion.suggestions')?.id, 'writing');
  assert.equal(advisorForNode(null), null);
  assert.equal(advisorForNode('unknown.custom'), null);
  assert.equal(exhibitAdvisor().id, 'figures');
  assert.deepEqual(
    hiredAdvisors(['delivery', 'nonexistent', 'design', 'modeling']).map(a => a.id),
    ['design', 'modeling', 'delivery'],
  );
  for (const secCheck of SECTION_CHECKS) {
    assert.ok(allBenchmarkIds.includes(secCheck), `SECTION_CHECKS "${secCheck}" must exist`);
  }
});

test('benchmarkReport and evidence/modeling advisors catch undeclared simulated data, simulated findings, simulation-as-robustness, and unverified references', async () => {
  const simResult = await snapshotRecipe(
    {
      method: 'frequency',
      interpretation: '教学模拟频数分布',
      n: 200,
      total: 200,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      headers: ['偏好', '频数'],
      rows: [
        ['线上预约', 120],
        ['线下窗口', 80],
      ],
      metrics: [],
      warnings: [],
    },
    {
      title: '模拟偏好分布',
      sourceName: '合成教学演练样本',
      sourceUrl: '',
      sourceHash: 'a'.repeat(64),
      classification: 'simulated',
    },
    'sim-res-1',
  );

  const quality = { version: 1, results: [simResult], findings: [] };
  const confirmedSimFinding = confirmFinding(
    {
      ...defaultFinding(simResult),
      title: '线上预约偏好更高',
      question: '居民更偏好哪种办理渠道？',
      interpretation: '多数受访者倾向线上预约。',
      alternatives: '可能受年龄结构影响。',
      action: '由政务中心牵头优化预约入口，按月监测办理完成率。',
    },
    quality,
  );
  quality.findings.push(confirmedSimFinding);

  const unverifiedRef = {
    ...emptyReference('J'),
    id: 'ref-unverified',
    authors: ['王华'],
    title: '基层政务数字化服务满意度研究',
    source: '公共管理评论',
    year: '2025',
    volume: '7',
    issue: '2',
    pages: '45-58',
    verification: 'metadata_only',
  };
  const rejectedRef = {
    ...emptyReference('J'),
    id: 'ref-rejected',
    authors: ['赵敏'],
    title: '撤稿或失实样本分析',
    source: '某刊',
    year: '2024',
    volume: '1',
    issue: '1',
    pages: '1-5',
    verification: 'rejected',
  };

  const doc = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    title: '城市社区政务服务体验调查报告',
    subtitle: '实证研究',
    quality,
    references: [unverifiedRef, rejectedRef],
    report: [
      makeSection(
        'sec-body',
        '一、实证分析与稳健性检验',
        '如图 1-1 所示，线上预约占比较高[[引:ref-unverified]][[引:ref-rejected]]。进一步通过模拟数据开展稳健性检验，模拟结果十分稳健可靠。',
        {
          blocks: [
            {
              id: 'blk-sim-chart',
              kind: 'chart',
              text: '图 1-1 预约渠道分布',
              evidenceId: simResult.id,
              valueColumn: 1,
            },
          ],
        },
      ),
    ],
  });

  const bench = benchmarkReport(doc);
  assert.equal(findCheck(bench, 'simulated').status, 'fail');
  assert.equal(findCheck(bench, 'findingEvidence').status, 'fail');
  assert.equal(findCheck(bench, 'simulationRobust').status, 'fail');
  assert.equal(findCheck(bench, 'referenceVerification').status, 'fail');

  const evidenceAdvisor = ADVISORS.find(a => a.id === 'evidence');
  const evidenceReading = advisorReading(evidenceAdvisor, bench);
  const evidenceIssueIds = new Set(evidenceReading.issues.map(c => c.id));
  assert.ok(evidenceIssueIds.has('simulated'));
  assert.ok(evidenceIssueIds.has('findingEvidence'));
  assert.ok(evidenceIssueIds.has('referenceVerification'));

  const modelingAdvisor = ADVISORS.find(a => a.id === 'modeling');
  const modelingReading = advisorReading(modelingAdvisor, bench);
  assert.ok(modelingReading.issues.some(c => c.id === 'simulationRobust'));

  // Declaring SIMULATED_MARK, marking report as simulation demo, negating simulation robustness, and verifying reference resolves all four
  const honestDoc = parseEditorContent({
    ...doc,
    subtitle: '教学模拟演示稿',
    references: [{ ...unverifiedRef, verification: 'verified' }],
    report: [
      makeSection(
        'sec-body',
        '一、方法演示',
        `${SIMULATED_MARK}\n如图 1-1 所示，本节仅演示图表流程[[引:ref-unverified]]。需要注意，模拟数据不能当作真实样本的稳健性检验。`,
        { blocks: doc.report[0].blocks },
      ),
    ],
  });
  const honestBench = benchmarkReport(honestDoc);
  assert.equal(findCheck(honestBench, 'simulated').status, 'pass');
  assert.equal(findCheck(honestBench, 'findingEvidence').status, 'pass');
  assert.equal(findCheck(honestBench, 'simulationRobust').status, 'na');
  assert.equal(findCheck(honestBench, 'referenceVerification').status, 'pass');
});

test('benchmarkReport and sectionIssues catch cross-sectional causal overclaims and all 6 statistical misreading traps without penalizing negated disclaimers', () => {
  const overclaimDoc = createEditorContent();
  overclaimDoc.report = [
    makeSection(
      'sec-misuse',
      '四、统计推断与模型解释',
      [
        '社区养老驿站可达性与居民主观幸福感显著相关，这导致老年居民幸福感大幅提升。',
        '基于本次单期横截面问卷，模型刻画了居民养老意愿的长期动态演化与状态转移过程。',
        '二元 Logistic 回归显示知晓政策组的 OR 为 2.65，说明该组参保概率是未知晓组的 2.65 倍。',
        'Mann-Whitney U 秩和检验显著（p < 0.01），直接证明城乡两组老年人的服务开支中位数存在差异。',
        '不同性别在满意度上的差异不显著（p > 0.05），这表明男女受访者之间不存在差异。',
        '采用 K-means 聚类划分三类人群后，对参与聚类的四个原始维度做单因素方差分析（ANOVA）均呈显著差异，证明聚类效果良好且区分度合理。',
      ].join('\n'),
    ),
    makeSection(
      'sec-sampling',
      '（二）抽样设计',
      '本次调查通过问卷星线上发放与社区微信群朋友圈转发收集自愿作答问卷，严格采用多阶段分层随机抽样方法保证代表性。',
    ),
  ];

  const bench = benchmarkReport(overclaimDoc);
  for (const trapId of [
    'causal',
    'dynamicClaim',
    'oddsRatio',
    'rankMedian',
    'nullResult',
    'clusterCircular',
    'samplingWording',
  ]) {
    assert.notEqual(
      findCheck(bench, trapId).status,
      'pass',
      `Expected ${trapId} to flag methodological overclaim`,
    );
    assert.notEqual(findCheck(bench, trapId).status, 'na');
  }

  const secMisuseIssues = sectionIssues(overclaimDoc, 'sec-misuse', benchmarkReport);
  const secIssuePairs = secMisuseIssues.map(item => `${item.check.id}:${item.advisor.id}`);
  for (const expectedPair of [
    'causal:writing',
    'dynamicClaim:modeling',
    'oddsRatio:modeling',
    'rankMedian:modeling',
    'nullResult:modeling',
    'clusterCircular:modeling',
  ]) {
    assert.ok(secIssuePairs.includes(expectedPair), `Missing section issue ${expectedPair}`);
  }

  const secSamplingIssues = sectionIssues(overclaimDoc, 'sec-sampling', benchmarkReport);
  assert.ok(
    secSamplingIssues.some(i => i.check.id === 'samplingWording' && i.advisor.id === 'design'),
  );

  // Negated methodological cautions must NOT be penalized
  const cautiousDoc = createEditorContent();
  cautiousDoc.report = [
    makeSection(
      'sec-cautious',
      '四、统计推断与模型解释',
      [
        '可达性与幸福感存在显著正相关，但横截面观测关联不能说明这导致了幸福感变化。',
        '由于本研究并非纵向面板数据，下文机制图仅作为横截面路径假设与情境推演，不声称动态演化。',
        '知晓政策组的参保优势（odds）是对照组的 2.65 倍（OR = 2.65），注意优势比并非概率倍数。',
        'Mann-Whitney U 检验反映两组分布位置存在显著偏移，在分布形态不同时不宜简单等同于中位数差异。',
        '组间差异未达到显著水平（p > 0.05），说明当前样本量尚不足以排除零差异，95% 置信区间为 [-0.12, 0.18]。',
      ].join('\n'),
    ),
    makeSection(
      'sec-honest-sampling',
      '（二）抽样设计',
      '问卷通过线上链接与社群转发开展便利与配额招募，不借用随机抽样、分层抽样或整群抽样的名称，并在局限部分交代覆盖偏倚。',
    ),
  ];

  const cautiousBench = benchmarkReport(cautiousDoc);
  assert.equal(findCheck(cautiousBench, 'causal').status, 'pass');
  for (const cleanTrap of ['dynamicClaim', 'oddsRatio', 'rankMedian', 'nullResult', 'samplingWording']) {
    assert.equal(
      findCheck(cautiousBench, cleanTrap).status,
      'na',
      `Cautious methodological prose must not fail ${cleanTrap}`,
    );
  }
});

test('missing sample/reliability/citation/action defects are caught across all 6 advisors and dummy method stuffing never inflates score', () => {
  const legacyAlphaWithoutReceipt = parseResultSnapshot({
    id: 'alpha-no-receipt',
    title: '满意度量表信度结果',
    sourceName: '调查数据',
    sourceUrl: '',
    sourceHash: '1'.repeat(64),
    resultHash: '2'.repeat(64),
    classification: 'user_provided',
    method: 'alpha',
    n: 150,
    total: 160,
    headers: ['量表', '系数'],
    rows: [['总体满意度', 0.86]],
    metrics: [{ label: "Cronbach's α", value: 0.86 }],
    warnings: [],
  });

  const defectiveDoc = parseEditorContent({
    ...createEditorContent(),
    version: 2,
    quality: { version: 1, results: [legacyAlphaWithoutReceipt], findings: [] },
    report: [
      makeSection('ab', '摘要', '本研究开展社区调查。\n关键词：'),
      makeSection('d1', '（一）调查目的', '旨在了解社区助餐需求与定价接受程度。'),
      makeSection('d2', '（二）抽样设计', ''),
      makeSection('d3', '（一）预调查', '正式发放前开展了小范围预调查，修改了题干措辞。'),
      makeSection('d4', '（二）正式调查数据处理', '正式回收有效问卷 312 份，未交代发放总量与有效回收率。'),
      makeSection(
        'an',
        '四、实证分析',
        '本节展示了信度表，但正文中既未引用表号，也未登记量表题项计分计算凭据。',
        {
          blocks: [
            {
              id: 'tbl-untitled',
              kind: 'table',
              text: '',
              evidenceId: 'alpha-no-receipt',
              valueColumn: 1,
            },
          ],
        },
      ),
      makeSection('sg', '（一）对策建议', '建议进一步加强宣传引导，提升服务温度。'),
      makeSection('rf', '参考文献', '1. 缺少文献类型标识与年份的不规范条目\n2. 张三. 社区治理研究[J]. 社会学刊, 2024, 10(2): 12-20.'),
    ],
  });

  const bench = benchmarkReport(defectiveDoc);
  assert.equal(findCheck(bench, 'keywords').status, 'fail');
  assert.equal(findCheck(bench, 'objectives').status, 'partial');
  assert.equal(findCheck(bench, 'sampling').status, 'fail');
  assert.equal(findCheck(bench, 'pilot').status, 'partial');
  assert.equal(findCheck(bench, 'validRate').status, 'partial');
  assert.equal(findCheck(bench, 'reliability').status, 'fail');
  assert.equal(findCheck(bench, 'denominators').status, 'fail');
  assert.equal(findCheck(bench, 'captions').status, 'fail');
  assert.equal(findCheck(bench, 'figureReferences').status, 'fail');
  assert.equal(findCheck(bench, 'findings').status, 'fail');
  assert.equal(findCheck(bench, 'executable').status, 'fail');
  assert.equal(findCheck(bench, 'limitations').status, 'fail');
  assert.equal(findCheck(bench, 'referenceFormat').status, 'partial');
  assert.equal(findCheck(bench, 'citations').status, 'fail');
  assert.equal(findCheck(bench, 'questionnaire').status, 'fail');
  assert.equal(findCheck(bench, 'aiDisclosure').status, 'fail');
  assert.equal(findCheck(bench, 'reproducible').status, 'fail');

  // Every single one of the 6 advisors must surface domain-specific issues on this defective report
  for (const advisor of ADVISORS) {
    const reading = advisorReading(advisor, bench);
    assert.ok(
      reading.issues.length >= 1,
      `Advisor "${advisor.id}" (${advisor.name}) must report >= 1 issue on defective draft`,
    );
  }

  // Anti-gaming: stuffing 10 fancy model names and 15 unreferenced formulas/tables must NOT raise score
  const baselineScore = bench.score;
  const stuffedDoc = structuredClone(defectiveDoc);
  stuffedDoc.report[5].body +=
    '\n此外还提及结构方程 SEM、随机森林、XGBoost、神经网络、层次分析法 AHP、TOPSIS 与 LDA 主题模型。';
  for (let i = 0; i < 15; i += 1) {
    stuffedDoc.report[5].blocks.push({
      id: `extra-eq-${i}`,
      kind: 'formula',
      text: `y_${i} = x_${i}`,
      evidenceId: '',
      valueColumn: 0,
    });
  }
  const stuffedBench = benchmarkReport(stuffedDoc);
  assert.ok(
    stuffedBench.score <= baselineScore,
    `Method/formula stuffing must never increase benchmark score (before=${baselineScore}, after=${stuffedBench.score})`,
  );
});

test('delivery 65-page main-volume rule, REPORT_FORMAT spec, and paper-layout paginate accurately distinguish <=65-page compliance from >65-page breaches', () => {
  assert.equal(MAIN_PAGE_LIMIT, 65);
  const deliveryAdvisor = ADVISORS.find(a => a.id === 'delivery');
  assert.ok(deliveryAdvisor);
  assert.ok(
    deliveryAdvisor.rules.some(rule => rule.includes('<=65页')),
    'delivery advisor must explicitly state the <=65-page combined main-volume rule',
  );
  assert.match(REPORT_FORMAT.verified.parts, /不超过 65 页/u);
  assertUserVisibleHygiene(REPORT_FORMAT.verified.parts, 'REPORT_FORMAT.verified.parts');

  const buildMainVolumeFlowBoxes = pageCount => {
    const step = PAGE.contentHeight * 0.92;
    return Array.from({ length: pageCount }, (_, index) => ({
      top: index * step,
      height: step,
      breakBefore: index > 0,
      keepNext: false,
    }));
  };

  // 1. Compliant main volume: 1 cover + 2 front-matter (abstract + TOC) + 60 body pages = 63 pages <= 65
  const compliantSlices = paginate(buildMainVolumeFlowBoxes(63), PAGE.contentHeight);
  assert.equal(compliantSlices.length, 63);
  assert.ok(compliantSlices.length <= MAIN_PAGE_LIMIT);
  assert.equal(folio('cover', 1), '');
  assert.equal(folio('front', 1), 'I');
  assert.equal(folio('front', 2), 'II');
  assert.equal(folio('body', 60), '60');

  // 2. Breaching main volume: 1 cover + 2 front-matter + 66 body pages = 69 pages > MAIN_PAGE_LIMIT (65)
  const breachingSlices = paginate(buildMainVolumeFlowBoxes(69), PAGE.contentHeight);
  assert.equal(breachingSlices.length, 69);
  assert.ok(
    breachingSlices.length > MAIN_PAGE_LIMIT,
    `Expected 69-page main volume to exceed MAIN_PAGE_LIMIT=${MAIN_PAGE_LIMIT}`,
  );

  // Appendices are separated into the standalone appendix volume so they do not breach the 65-page main limit
  assert.equal(reportPart('附录1 调查问卷'), 'appendix');
  assert.equal(outlineKind('附录1 调查问卷'), 'back');
  assert.equal(reportExportOptions(DEFAULT_REPORT_OPTIONS, 'main').part, 'main');
  assert.equal(reportExportOptions(DEFAULT_REPORT_OPTIONS, 'appendix').part, 'appendix');
});

test('integration-safety and research-quality guards prevent cross-project/stale overwrites, unverified citations, and tampered result hashes', async () => {
  const baseIdentity = {
    owner: 'user-alpha',
    epoch: 3,
    thread: 'thread-main',
    project: 'proj-elder-care',
  };
  assert.equal(sameWorkspaceIdentity(baseIdentity, { ...baseIdentity }), true);
  assert.equal(
    sameWorkspaceIdentity({ ...baseIdentity, owner: null }, { ...baseIdentity, owner: null }),
    false,
    'unauthenticated null owner must never match workspace identity',
  );
  for (const mutated of [
    { ...baseIdentity, owner: 'user-beta' },
    { ...baseIdentity, epoch: 4 },
    { ...baseIdentity, thread: 'thread-other' },
    { ...baseIdentity, project: 'proj-other' },
  ]) {
    assert.equal(sameWorkspaceIdentity(baseIdentity, mutated), false);
  }

  const pubState = {
    ...baseIdentity,
    sourceKey: 'sec-4:v2',
    previewKey: 'cand-9',
    pending: false,
  };
  assert.equal(canPublishStudioResult(pubState, { ...pubState }), true);
  assert.equal(canPublishStudioResult(pubState, { ...pubState, pending: true }), false);
  assert.equal(canPublishStudioResult({ ...pubState, pending: true }, pubState), false);
  assert.equal(canPublishStudioResult(pubState, { ...pubState, sourceKey: 'sec-4:v3' }), false);
  assert.equal(canPublishStudioResult(pubState, { ...pubState, previewKey: 'cand-10' }), false);

  // citationEvidenceReady: requires checked=true, valid 4-digit year, non-empty locator, and clean http/https URL without credentials
  const validCitation = {
    title: '中国城市社区养老服务可及性实证研究',
    authors: '李明, 陈静',
    year: '2025',
    source: '中国人口科学',
    url: 'https://example.org/papers/elder-care-2025',
    locator: '第 34 页第 2 段',
    checked: true,
  };
  assert.equal(citationEvidenceReady(validCitation), true);
  assert.equal(citationEvidenceReady({ ...validCitation, checked: false }), false);
  assert.equal(citationEvidenceReady({ ...validCitation, locator: '   ' }), false);
  assert.equal(citationEvidenceReady({ ...validCitation, year: '25' }), false);
  assert.equal(citationEvidenceReady({ ...validCitation, url: 'javascript:alert(1)' }), false);
  assert.equal(citationEvidenceReady({ ...validCitation, url: 'file:///etc/passwd' }), false);
  assert.equal(
    citationEvidenceReady({ ...validCitation, url: 'https://user:secret@example.org/paper' }),
    false,
  );

  // research-quality tamper & correlation-chart misuse guards
  assert.deepEqual(QUALITY_LIMITS, { results: 120, findings: 40 });
  const corrResult = await snapshotRecipe(
    {
      method: 'spearman',
      interpretation: '秩相关检验',
      n: 260,
      total: 260,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      headers: ['指标', '数值'],
      rows: [
        ['ρ', 0.54],
        ['p', 0.0002],
      ],
      metrics: [{ label: 'ρ', value: 0.54 }],
      warnings: [],
    },
    {
      title: '满意度秩相关',
      sourceName: '调查库',
      sourceUrl: 'https://example.org/data',
      sourceHash: 'e'.repeat(64),
      classification: 'user_provided',
    },
    'res-spearman',
  );

  const quality = parseResearchQuality({ version: 1, results: [corrResult], findings: [] });
  const confirmed = confirmFinding(
    {
      ...defaultFinding(corrResult),
      question: '可达性与满意度是否正相关？',
      interpretation: '呈中等强度正相关。',
      alternatives: '受年龄混杂影响。',
      action: '优先加密老旧小区助餐网点。',
    },
    quality,
  );
  quality.findings.push(confirmed);
  await verifyResearchQuality(quality);
  assert.equal(findingNeedsReview(confirmed, quality), false);

  // Mutating a result row invalidates verifyResearchQuality, and rehashing marks prior confirmed finding as needing review
  const tamperedQuality = structuredClone(quality);
  tamperedQuality.results[0].rows[0][1] = 0.99;
  await assert.rejects(
    verifyResearchQuality(tamperedQuality),
    err => {
      assert.ok(err instanceof Error);
      assertUserVisibleHygiene(err.message, 'verifyResearchQuality-tamper-error');
      return true;
    },
  );

  const updatedResult = await snapshotRecipe(
    {
      method: 'spearman',
      interpretation: '重算后的秩相关检验',
      n: 265,
      total: 265,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      headers: ['指标', '数值'],
      rows: [
        ['ρ', 0.51],
        ['p', 0.0003],
      ],
      metrics: [{ label: 'ρ', value: 0.51 }],
      warnings: [],
    },
    {
      title: '满意度秩相关',
      sourceName: '调查库',
      sourceUrl: 'https://example.org/data',
      sourceHash: 'e'.repeat(64),
      classification: 'user_provided',
    },
    'res-spearman',
  );
  assert.equal(
    findingNeedsReview(confirmed, { version: 1, results: [updatedResult], findings: [confirmed] }),
    true,
  );

  assert.throws(
    () => chartData(corrResult, 1),
    err => {
      assert.ok(err instanceof Error);
      assertUserVisibleHygiene(err.message, 'chartData-correlation-guard');
      return true;
    },
  );
  assert.equal(makeSlideObject('text', { text: '匿名答辩要点' }).kind, 'text');
});

test('100% of benchmarkReport checks, dimension labels, and fix prompts across blank, skeleton, defective, and complete states uphold strict string hygiene', () => {
  const structuredRef = {
    ...emptyReference('J'),
    id: 'ref-1',
    authors: ['周楠'],
    title: '分层抽样调查方法实务',
    source: '统计与信息论坛',
    year: '2025',
    volume: '40',
    issue: '3',
    pages: '18-29',
    verification: 'verified',
  };

  const corpusStates = [
    ['blank', createEditorContent()],
    ['skeleton', newProjectReport('社区公共服务调查')],
    [
      'referenced-draft',
      parseEditorContent({
        ...createEditorContent(),
        references: [structuredRef, { ...structuredRef, id: 'ref-2', verification: 'rejected' }],
        report: [
          makeSection(
            's1',
            '一、引言与分析',
            '前期文献讨论了分层指标[[引:ref-1]][[引:ref-2]]。相关性导致满意度变化，且 OR 为 2.1 说明概率是 2.1 倍。',
          ),
        ],
      }),
    ],
  ];

  for (const [stateName, doc] of corpusStates) {
    const result = benchmarkReport(doc);
    for (const dim of result.dimensions) {
      assertUserVisibleHygiene(dim.label, `${stateName}:dimension:${dim.id}`);
    }
    for (const check of result.checks) {
      assertUserVisibleHygiene(check.label, `${stateName}:check:${check.id}:label`);
      assertUserVisibleHygiene(check.detail, `${stateName}:check:${check.id}:detail`);
      for (const [fIdx, fix] of check.fixes.entries()) {
        assertUserVisibleHygiene(fix.label, `${stateName}:check:${check.id}:fix[${fIdx}]`);
      }
    }
    for (const advisor of ADVISORS) {
      const reading = advisorReading(advisor, result);
      for (const issue of reading.issues) {
        assertUserVisibleHygiene(issue.detail, `${stateName}:advisor:${advisor.id}:${issue.id}`);
      }
    }
  }
});

test('National-Award Red-Team #1 (abstractPageLock -> writing): flags 1,051–1,450-char orphan-spill zone while exempting <=1,050 single-page (including **bold** anchors) and >1,450 full-two-page abstracts', () => {
  const writingAdvisor = ADVISORS.find(a => a.id === 'writing');
  assert.ok(writingAdvisor?.checks.includes('abstractPageLock'));

  const buildDocWithAbstract = (abstractBody) => ({
    ...createEditorContent(),
    report: [
      makeSection('abs', '摘要', `${abstractBody}\n关键词：分层抽样；社区助餐；结构方程；满意度`),
      makeSection('s1', '一、研究背景', '本研究围绕社区养老助餐可持续运营展开实证调查。'),
    ],
  });

  // 1. Clean 960-char single-page abstract -> status 'na' (zero score penalty)
  const singlePage = benchmarkReport(buildDocWithAbstract('本研究采用三阶段分层抽样方法。'.repeat(64)));
  assert.equal(findCheck(singlePage, 'abstractPageLock').status, 'na');

  // 2. 1,014 visible chars + 12 **bold** scan anchors (+48 raw asterisks = 1,062 raw chars, 1,014 layout chars <= 1,050) -> status 'na'
  const anchoredAbstract =
    Array.from({ length: 12 }, (_, i) => `本研究结合**关键锚点${String(i + 1).padStart(2, '0')}**检验服务可及性与复购意愿关联。`).join('')
    + '实证样本覆盖六个城区街道。'.repeat(54);
  const visibleLen = anchoredAbstract.replace(/\*\*([^*\r\n]{1,60}?)\*\*/gu, '$1').length;
  assert.ok(visibleLen > 900 && visibleLen <= 1050, `Expected visibleLen in (900, 1050], got ${visibleLen}`);
  assert.ok(anchoredAbstract.length > 1050, 'Raw length with ** markers exceeds 1050');
  const anchoredRes = benchmarkReport(buildDocWithAbstract(anchoredAbstract));
  assert.equal(findCheck(anchoredRes, 'abstractPageLock').status, 'na');

  // 3. 1,200-char abstract inside 1,051–1,450 orphan-spill dead zone -> status 'fail' routed to writing advisor
  const spillRes = benchmarkReport(buildDocWithAbstract('本研究面向城市社区常住老年群体开展问卷调查。'.repeat(60)));
  const spillCheck = findCheck(spillRes, 'abstractPageLock');
  assert.equal(spillCheck.status, 'fail');
  assert.match(spillCheck.detail, /900–1,020/u);
  assert.match(spillCheck.detail, /1,500–1,850/u);
  assertUserVisibleHygiene(spillCheck.detail, 'abstractPageLock:fail');
  assert.ok(advisorReading(writingAdvisor, spillRes).issues.some(c => c.id === 'abstractPageLock'));

  // 4. 1,620-char dense two-page abstract (> 1,450) -> status 'na'
  const twoPageRes = benchmarkReport(buildDocWithAbstract('本研究面向城市社区常住老年群体开展多阶段分层抽样调查。'.repeat(65)));
  assert.equal(findCheck(twoPageRes, 'abstractPageLock').status, 'na');
});

test('National-Award Red-Team #2 (heywoodAndSemFit -> modeling & SECTION_CHECKS): catches Heywood |β|>1.0 pathological loadings and RMSEA>0.08 / CFI<0.90 / TLI<0.90 good-fit spin', () => {
  const modelingAdvisor = ADVISORS.find(a => a.id === 'modeling');
  assert.ok(modelingAdvisor?.checks.includes('heywoodAndSemFit'));
  assert.ok(SECTION_CHECKS.includes('heywoodAndSemFit'));

  for (const badBody of [
    '结构方程模型估计显示，服务感知到持续意愿的标准化路径系数 = 1.14（p < 0.001），影响较强。',
    '验证性因子分析中，题项三的标准化因子载荷为 1.06，测量误差方差为 -0.05。',
    '结构方程模型整体拟合良好（RMSEA = 0.112，SRMR = 0.065），能够较好解释潜变量关系。',
    '模型适配指标显示 CFI = 0.842、TLI = 0.831，各项指标拟合达标。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('sem-bad', '四、结构方程分析', badBody)] };
    const bench = benchmarkReport(doc);
    const chk = findCheck(bench, 'heywoodAndSemFit');
    assert.equal(chk.status, 'fail', `Expected fail for: ${badBody}`);
    assertUserVisibleHygiene(chk.detail, 'heywoodAndSemFit:fail');
    assert.ok(advisorReading(modelingAdvisor, bench).issues.some(c => c.id === 'heywoodAndSemFit'));
    const secIssues = sectionIssues(doc, 'sem-bad', benchmarkReport);
    assert.ok(secIssues.some(x => x.check.id === 'heywoodAndSemFit' && x.advisor.id === 'modeling'));
  }

  for (const goodBody of [
    '结构方程模型整体拟合良好（χ²/df = 2.18，RMSEA = 0.046，CFI = 0.964，TLI = 0.955，SRMR = 0.038），各题项标准化因子载荷均在 0.68–0.86 之间，未出现大于 1 的越界情形。',
    '初始模型 RMSEA = 0.105、CFI = 0.872，尚未达到拟合良好标准，故结合理论删除高共线题项后重新估计。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('sem-ok', '四、结构方程分析', goodBody)] };
    assert.equal(findCheck(benchmarkReport(doc), 'heywoodAndSemFit').status, 'na', `Expected na for: ${goodBody}`);
  }
});

test('National-Award Red-Team #3 (completeSeparation -> modeling & SECTION_CHECKS): catches unmitigated Logit/Probit SE>15 or OR>500 explosions while exempting Firth/L2/merged-cell remedies', () => {
  const modelingAdvisor = ADVISORS.find(a => a.id === 'modeling');
  assert.ok(modelingAdvisor?.checks.includes('completeSeparation'));
  assert.ok(SECTION_CHECKS.includes('completeSeparation'));

  for (const badLogit of [
    '二元 Logistic 回归结果显示，高补贴知晓组的回归系数 B = 19.42，标准误 = 482.6，p = 0.968。',
    '在多因素 Logit 模型中，高频触达变量的 OR = 845.2（SE = 24.3），作用极为突出。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('logit-bad', '五、回归模型分析', badLogit)] };
    const bench = benchmarkReport(doc);
    const chk = findCheck(bench, 'completeSeparation');
    assert.equal(chk.status, 'fail', `Expected fail for: ${badLogit}`);
    assert.match(chk.detail, /Firth/u);
    assertUserVisibleHygiene(chk.detail, 'completeSeparation:fail');
    assert.ok(advisorReading(modelingAdvisor, bench).issues.some(c => c.id === 'completeSeparation'));
    assert.ok(sectionIssues(doc, 'logit-bad', benchmarkReport).some(x => x.check.id === 'completeSeparation'));
  }

  for (const cleanLogit of [
    '二元 Logistic 回归显示，服务便利性的优势比 OR = 2.46（标准误 = 0.31，95% CI 1.34–4.52，p = 0.004）。',
    '初始非惩罚 Logit 因稀疏格出现 OR = 620.0 与标准误膨胀，故合并稀疏类别并改用 Firth 惩罚似然重新估计，修正后 OR = 3.18（标准误 = 0.42）。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('logit-ok', '五、回归模型分析', cleanLogit)] };
    assert.equal(findCheck(benchmarkReport(doc), 'completeSeparation').status, 'na', `Expected na for: ${cleanLogit}`);
  }
});

test('National-Award Red-Team #4 (likertMeanImpute -> modeling & SECTION_CHECKS): flags adjacent/arithmetic mean imputation on ordinal Likert scales while exempting sound handling', () => {
  const modelingAdvisor = ADVISORS.find(a => a.id === 'modeling');
  assert.ok(modelingAdvisor?.checks.includes('likertMeanImpute'));
  assert.ok(SECTION_CHECKS.includes('likertMeanImpute'));

  for (const badImpute of [
    '针对五级李克特量表题的少量缺失值，本研究采用序列均值插补补齐后进入因子分析。',
    '对于满意度量表题缺失观测，使用邻近点均值填补以保持样本量完整。',
    '对于问卷中的有序态度题缺失值，本研究采用算术均值法填补后再纳入统计模型。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('clean-bad', '三、数据清洗', badImpute)] };
    const bench = benchmarkReport(doc);
    const chk = findCheck(bench, 'likertMeanImpute');
    assert.equal(chk.status, 'fail', `Expected fail for: ${badImpute}`);
    assertUserVisibleHygiene(chk.detail, 'likertMeanImpute:fail');
    assert.ok(advisorReading(modelingAdvisor, bench).issues.some(c => c.id === 'likertMeanImpute'));
    assert.ok(sectionIssues(doc, 'clean-bad', benchmarkReport).some(x => x.check.id === 'likertMeanImpute'));
  }

  for (const goodImpute of [
    '有序李克特量表题严格避免使用算术均值插补，对缺失率低于 2% 的个案采用有效成对观测并辅以多重插补敏感性核验。',
    '连续型月均支出变量在中位数稳健对比下保持一致，定序量表题不采用邻近均值填补。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('clean-ok', '三、数据清洗', goodImpute)] };
    assert.equal(findCheck(benchmarkReport(doc), 'likertMeanImpute').status, 'na', `Expected na for: ${goodImpute}`);
  }
});

test('National-Award Red-Team #5 (sampleExtrapolation -> writing & SECTION_CHECKS): catches convenience-sample market-share extrapolation, duplicate-word typos, and hollow slogan endings without compound false positives', () => {
  const writingAdvisor = ADVISORS.find(a => a.id === 'writing');
  assert.ok(writingAdvisor?.checks.includes('sampleExtrapolation'));
  assert.ok(SECTION_CHECKS.includes('sampleExtrapolation'));

  for (const badWriting of [
    '本次线上便利抽样中愿意付费者占 64.2%，据此直接推算全市市场规模达 320 万人。',
    '第三章针对乡村旅游旅游消费频次与服务痛点展开交叉检验。',
    '课题组围绕受访者受访者的用餐时段偏好与调查调查结果进行了复核。',
    '面向银发经济新阶段，让我们携手共进，共创美好未来！',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('write-bad', '六、结论与建议', badWriting)] };
    const bench = benchmarkReport(doc);
    const chk = findCheck(bench, 'sampleExtrapolation');
    assert.equal(chk.status, 'fail', `Expected fail for: ${badWriting}`);
    assertUserVisibleHygiene(chk.detail, 'sampleExtrapolation:fail');
    assert.ok(advisorReading(writingAdvisor, bench).issues.some(c => c.id === 'sampleExtrapolation'));
    assert.ok(sectionIssues(doc, 'write-bad', benchmarkReport).some(x => x.check.id === 'sampleExtrapolation'));
  }

  for (const cleanWriting of [
    '本研究研究生与本科生受访群体占比较高，本次调查调查员均经统一培训，旨在引导理性消费消费者权益保护。',
    '鉴于线上便利样本存在年龄结构偏倚，样本占比不能直接外推为全市总体市场份额。',
    '基于 PPS 抽样权重与第七次全国人口普查年龄性别边际开展 Raking 加权校准后，估计城区助餐潜在需求率区间为 28.4%–33.6%。',
  ]) {
    const doc = { ...createEditorContent(), report: [makeSection('write-ok', '六、结论与建议', cleanWriting)] };
    assert.equal(findCheck(benchmarkReport(doc), 'sampleExtrapolation').status, 'na', `Expected na for: ${cleanWriting}`);
  }
});

test('National-Award Red-Team #6 (rawSoftwareToken -> figures & SECTION_CHECKS): catches Cluster_1, 聚类类别_1, VOSviewer & VAR00001 across body prose, captions, and exhibit titles', () => {
  const figuresAdvisor = ADVISORS.find(a => a.id === 'figures');
  assert.ok(figuresAdvisor?.checks.includes('rawSoftwareToken'));
  assert.ok(SECTION_CHECKS.includes('rawSoftwareToken'));

  const badProseCases = [
    makeSection('fig-bad-1', '五、受众分群', '表 5-1 显示聚类类别_1 与 Cluster_2 在复购频率上差异显著。'),
    makeSection('fig-bad-2', '一、文献综述', '图 1-2 基于 VOSviewer 导出的研究热点共现图'),
    makeSection('fig-bad-3', '四、描述统计', '如图 4-1 所示，不同特征受访者评分存在分层。', {
      blocks: [{ id: 'b1', kind: 'table', text: '表 4-1 VAR00001 与 VAR00002 交叉汇总', evidenceId: '', valueColumn: 0 }],
    }),
  ];

  for (const badSec of badProseCases) {
    const doc = { ...createEditorContent(), report: [badSec] };
    const bench = benchmarkReport(doc);
    const chk = findCheck(bench, 'rawSoftwareToken');
    assert.equal(chk.status, 'fail', `Expected fail for section ${badSec.id}`);
    assertUserVisibleHygiene(chk.detail, 'rawSoftwareToken:fail');
    assert.ok(advisorReading(figuresAdvisor, bench).issues.some(c => c.id === 'rawSoftwareToken'));
    assert.ok(sectionIssues(doc, badSec.id, benchmarkReport).some(x => x.check.id === 'rawSoftwareToken' && x.advisor.id === 'figures'));
  }

  const cleanDoc = {
    ...createEditorContent(),
    report: [
      makeSection('fig-clean', '五、受众分群', '将三类受访群体分别命名为高频刚需型、价格敏感型与观望体验型（严禁保留软件原始标签 Cluster_1 或 聚类类别_1）。', {
        blocks: [{ id: 'b-ok', kind: 'table', text: '表 5-1 三类老年受访群体特征对比', evidenceId: '', valueColumn: 0 }],
      }),
    ],
  };
  assert.equal(findCheck(benchmarkReport(cleanDoc), 'rawSoftwareToken').status, 'na');
});
