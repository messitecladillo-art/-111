import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  encodeTopicTransfer,
  topicTransferHash,
} from '../../../packages/evi-x-shared/src/topic-transfer.ts';
import { newQuestion, newQuestionnaire } from '../lib/questionnaire.ts';
import {
  buildGazetteerInsert,
  buildGazetteerLandmarkInsert,
  buildGazetteerTopicPrompt,
  GAZETTEER_DIMENSION_LABELS,
  getCountyProfile,
  searchCountyGazetteer,
} from '../lib/resource-library/china-county-gazetteer.ts';
import {
  assessTopicPattern,
  evaluateCandidate,
  eventLeadsForProfile,
  extractTopicFeatures,
  recommendTopics,
  scoreTopicFeatures,
} from '../lib/topic-advisor/core.ts';
import {
  assertProfileRegionExecutable,
  eventRegionIncludesProfile,
  geographicKey,
  matchesProfileGeography,
  parseProfileRegionFields,
  patternGeographyFit,
  profileMatchesGeography,
  profileRegionStatus,
} from '../lib/topic-advisor/geography.ts';
import {
  exportTopicDraft,
  parseExecutableTopicProfile,
  parseTopicBundle,
  parseTopicCandidate,
  parseTopicDraft,
  parseTopicProfile,
  parseTopicTraining,
  profileFingerprint,
  stableStringify,
  TopicInputError,
  topicStorageKey,
  validateTopicReferences,
} from '../lib/topic-advisor/parse.ts';
import {
  getRegionByCode,
  parseRegionCatalog,
  regionPath,
  resolveLegacyRegion,
  searchRegions,
  TOPIC_REGION_CATALOG,
  validateRegionRef,
} from '../lib/topic-advisor/regions.ts';
import { TRAINING_CONFIG, trainTopicRanker } from '../lib/topic-advisor/training.ts';
import {
  ACCESS_OPTIONS,
  DOMAIN_OPTIONS,
  EMPTY_TOPIC_CANDIDATE,
  EMPTY_TOPIC_PROFILE,
  FEATURE_NAMES,
  RESOURCE_OPTIONS,
  SETTING_OPTIONS,
} from '../lib/topic-advisor/types.ts';
import {
  adoptTopicCandidate,
  adoptTopicRecommendation,
  canConfirmTopic,
  emptyTopicBrief,
  emptyTopicProject,
  hasTopicResearchWork,
  parseTopicDecision,
  parseTopicHead,
  parseTopicHistory,
  parseTopicProjectDocument,
  parseTopicResearchBrief,
  parseTopicVersionResponse,
  parseTopicVersionSummary,
  prepareTopicSave,
  recoverTopicProjectDraft,
  topicDocumentsEqual,
  topicWorkspace,
  withTopicAgentEvidence,
  withTopicProfile,
} from '../lib/topic-project.ts';
import {
  applyTopicQuestionnaire,
  parseTopicQuestionnaireBinding,
  prepareTopicQuestionnaire,
  rejectTopicQuestionnaire,
  TOPIC_QUESTIONNAIRE_SCHEMA,
  topicQuestionnaireHash,
  verifyTopicQuestionnaireBinding,
} from '../lib/topic-questionnaire.ts';
import {
  prepareTopicQuestionnaireMutation,
  prepareTopicRestoreMutation,
  TOPIC_TRANSFER_HASH_CONTRACT,
  verifyTopicBindingReceipt,
} from '../lib/topic-questionnaire-api.ts';

const glue = (left, right) => `${left}${right}`;

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_HEX_COLOR_RE = new RegExp(
  `${String.fromCharCode(0x23)}(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b`,
  'u',
);
const INTERNAL_JARGON_RE = new RegExp(
  `(?:\\b(?:${[
    glue('Q/', 'A'),
    glue('Re', 'Act'),
    glue('Epistemic', 'Graph'),
    glue('BY', 'OK'),
    glue('DA', 'G'),
    `${glue('Tra', 'ck')}\\s*[12]`,
  ].join('|')})\\b|${[
    glue('提示', '词'),
    glue('大模', '型'),
    glue('算', '子'),
    glue('沙', '盒'),
    glue('有向', '图'),
  ].join('|')})`,
  'u',
);

function assertCleanCopy(text, context) {
  assert.equal(typeof text, 'string', `${context}: expected string`);
  assert.doesNotMatch(
    text,
    FORBIDDEN_BRACKETS_RE,
    `${context}: must contain 0 forbidden lenticular/corner brackets: ${text}`,
  );
  assert.doesNotMatch(
    text,
    RAW_HEX_COLOR_RE,
    `${context}: must contain 0 raw hex color literals: ${text}`,
  );
  assert.doesNotMatch(
    text,
    INTERNAL_JARGON_RE,
    `${context}: must contain 0 internal tech jargon tokens: ${text}`,
  );
}

function readAdvisorJson(filename) {
  const fileUrl = new URL(`../content/topic-advisor/${filename}`, import.meta.url);
  return JSON.parse(readFileSync(fileUrl, 'utf8'));
}

let cachedBundle = null;
function getProductionBundle() {
  if (!cachedBundle) {
    cachedBundle = parseTopicBundle({
      catalog: readAdvisorJson('catalog.json'),
      sources: readAdvisorJson('sources.json'),
      events: readAdvisorJson('hotspot-events.json'),
      model: readAdvisorJson('ranker.json'),
    });
  }
  return cachedBundle;
}

function makeYiwuProfile(overrides = {}) {
  const fullAccess = Object.fromEntries(ACCESS_OPTIONS.map(opt => [opt.id, 'confirmed']));
  const fullResources = Object.fromEntries(RESOURCE_OPTIONS.map(opt => [opt.id, 'confirmed']));
  return parseExecutableTopicProfile({
    ...structuredClone(EMPTY_TOPIC_PROFILE),
    region: '浙江省',
    city: '义乌市',
    school: '地方商贸学院',
    schoolContext: ['campus', 'retail'],
    discipline: '应用统计学',
    interests: ['跨境小商品', '社区商业'],
    domains: ['economy'],
    days: 45,
    budgetYuan: 2400,
    access: fullAccess,
    resources: fullResources,
    sensitiveData: 'avoid',
    referenceDate: '2026-03-15',
    competitionWindow: { start: '2026-03-01', end: '2026-05-31' },
    schemaVersion: 2,
    regionRef: {
      code: '330782',
      catalogVersion: TOPIC_REGION_CATALOG.catalogVersion,
    },
    ...overrides,
  });
}

function makeTaijiangProfile(overrides = {}) {
  const fullAccess = Object.fromEntries(ACCESS_OPTIONS.map(opt => [opt.id, 'confirmed']));
  const fullResources = Object.fromEntries(RESOURCE_OPTIONS.map(opt => [opt.id, 'confirmed']));
  return parseExecutableTopicProfile({
    ...structuredClone(EMPTY_TOPIC_PROFILE),
    region: '贵州省',
    city: '台江县',
    school: '民族师范学院',
    schoolContext: ['tourism', 'rural'],
    discipline: '社会学',
    interests: ['乡村篮球赛', '非遗银饰文旅'],
    domains: ['tourism'],
    days: 40,
    budgetYuan: 1800,
    access: fullAccess,
    resources: fullResources,
    sensitiveData: 'avoid',
    referenceDate: '2026-03-15',
    competitionWindow: { start: '2026-03-01', end: '2026-05-31' },
    schemaVersion: 2,
    regionRef: {
      code: '522630',
      catalogVersion: TOPIC_REGION_CATALOG.catalogVersion,
    },
    ...overrides,
  });
}

function makeValidSourceFixture() {
  const brief = parseTopicResearchBrief({
    ...emptyTopicBrief(),
    title: '义乌跨境直播商户履约韧性与复购转化调研',
    decisionOwner: '义乌国际商贸城中小商户服务专班',
    decision: '是否调整小单快反物流补贴档位与海外售后响应清单',
    population: '义乌国际商贸城经营满一年的跨境电商供货商户与采购代表',
    geography: '浙江省 · 金华市 · 义乌市',
    inclusion: '近12个月持续发生跨境小包或集拼订单的在营摊位',
    exclusion: '仅从事内贸批发且无线上询盘记录的临时摊位',
    evidencePlan: '分层抽取商贸城五区商户台账并配对实地回访记录',
    questions: [
      { id: 'rq-1', text: '不同物流履约周期如何影响中小采购商二次复购意愿？' },
      { id: 'rq-2', text: '多语种售后响应机制在退换货争议化解中起到多大缓冲作用？' },
    ],
    constructs: [
      { id: 'con-1', name: '履约时效感知', questionIds: ['rq-1'] },
      { id: 'con-2', name: '跨境售后信任度', questionIds: ['rq-1', 'rq-2'] },
    ],
    differentiators: ['聚焦县域小单快反供应链实证台账', '区分直播引流与传统档口复购路径'],
    unknowns: ['淡旺季仓配排期波动需结合园区月度出货单复核'],
    firstWeekPlan: ['第1至2天走访商贸城管理服务窗口核对商户分区名录', '第3至5天完成20户预访谈修订量表措辞'],
    sources: [
      {
        id: 'src-yiwu-1',
        title: '县域商贸流通统计年报摘要',
        url: 'https://stats.zj.gov.cn/col/col1229036/index.html',
        locator: '第三章商贸市场交易额表',
        coverage: 'reference',
        publishedAt: '2025-11-20',
        retrievedAt: '2026-03-10',
      },
    ],
  });
  const version = parseTopicVersionSummary({
    id: 'topic-ver-1',
    revision: 3,
    contentHash: 'a'.repeat(64),
    createdAt: '2026-03-15T09:30:00Z',
    createdBy: 'researcher-01',
  });
  return {
    brief,
    version,
    dirty: false,
    decisionRevision: 2,
  };
}

function makeValidTargetFixture() {
  const design = newQuestionnaire();
  design.title = '待完善问卷初稿';
  design.geography = '浙江省金华市';
  const q2 = newQuestion('q-trust', 'Q2');
  q2.text = '您对当前跨境退换货响应速度的满意程度如何？';
  q2.type = 'likert';
  design.questions.push(q2);
  return {
    design,
    pending: false,
    versionId: 'q-ver-1',
    revision: 1,
  };
}

// ============================================================================
// Group 1 (Tests 01-06): GB/T 2260 6-Digit Region Catalog & County Gazetteer
// ============================================================================

test('CI-FE-22.01 — TOPIC_REGION_CATALOG is deeply frozen, schema-verified, and enforces exact GB/T 2260 hierarchy counts', () => {
  assert.equal(TOPIC_REGION_CATALOG.schemaVersion, 1);
  assert.match(TOPIC_REGION_CATALOG.catalogVersion, /^cn-admin-\d{4}-[a-f0-9]+$/u);
  assert.equal(Object.isFrozen(TOPIC_REGION_CATALOG), true);
  assert.equal(Object.isFrozen(TOPIC_REGION_CATALOG.records), true);
  assert.equal(Object.isFrozen(TOPIC_REGION_CATALOG.records[0]), true);

  const provinces = TOPIC_REGION_CATALOG.records.filter(r => r.level === 'province');
  const prefectures = TOPIC_REGION_CATALOG.records.filter(r => r.level === 'prefecture');
  const counties = TOPIC_REGION_CATALOG.records.filter(r => r.level === 'county');

  assert.equal(provinces.length, TOPIC_REGION_CATALOG.coverage.provinceCount);
  assert.equal(prefectures.length, TOPIC_REGION_CATALOG.coverage.prefectureCount);
  assert.equal(counties.length, TOPIC_REGION_CATALOG.coverage.countyCount);
  assert.equal(provinces.length, 34);
  assert.equal(prefectures.length, 333);
  assert.equal(counties.length, 2845);
  assert.equal(TOPIC_REGION_CATALOG.coverage.countyContent, 'directory_only');

  for (const note of TOPIC_REGION_CATALOG.coverage.limitations) {
    assertCleanCopy(note, 'TOPIC_REGION_CATALOG.coverage.limitations');
  }
  for (const row of TOPIC_REGION_CATALOG.records) {
    assert.match(row.code, /^[1-9]\d{5}$/u);
    assertCleanCopy(row.name, `RegionRecord(${row.code}).name`);
  }
});

test('CI-FE-22.02 — GB/T 2260 code 330782 resolves 浙江省 -> 金华市 -> 义乌市 across region catalog and county gazetteer', () => {
  const yiwu = getRegionByCode('330782');
  assert.ok(yiwu, '330782 must exist in TOPIC_REGION_CATALOG');
  assert.equal(yiwu.code, '330782');
  assert.equal(yiwu.name, '义乌市');
  assert.equal(yiwu.level, 'county');
  assert.equal(yiwu.parentCode, '330700');
  assert.equal(yiwu.provinceCode, '330000');

  const path = regionPath('330782');
  assert.deepEqual(
    path.map(node => [node.code, node.name, node.level]),
    [
      ['330000', '浙江省', 'province'],
      ['330700', '金华市', 'prefecture'],
      ['330782', '义乌市', 'county'],
    ],
  );

  const validatedRef = validateRegionRef({
    code: '330782',
    catalogVersion: TOPIC_REGION_CATALOG.catalogVersion,
  });
  assert.equal(Object.isFrozen(validatedRef), true);
  assert.deepEqual(regionPath(validatedRef).map(r => r.code), ['330000', '330700', '330782']);

  const gazetteer = getCountyProfile('330782');
  assert.ok(gazetteer, 'getCountyProfile(330782) must resolve Yiwu county gazetteer');
  assert.equal(gazetteer.code, '330782');
  assert.equal(gazetteer.name, '义乌市');
  assert.equal(gazetteer.provinceCode, '330000');
  assert.equal(gazetteer.provinceName, '浙江省');
  assert.equal(gazetteer.prefectureCode, '330700');
  assert.equal(gazetteer.prefectureName, '金华市');

  const hits = searchCountyGazetteer('330782');
  assert.ok(hits.some(item => item.code === '330782' && item.name === '义乌市'));

  for (const [dim, text] of Object.entries(gazetteer.features)) {
    assert.ok(text.length >= 10, `330782 feature ${dim} must be substantive`);
    assertCleanCopy(text, `330782.features.${dim}`);
  }
  const insert = buildGazetteerInsert(gazetteer);
  assert.equal(insert.node, 'intro.background');
  assertCleanCopy(insert.items[0].text, 'buildGazetteerInsert(330782)');
  assertCleanCopy(buildGazetteerTopicPrompt(gazetteer), 'buildGazetteerTopicPrompt(330782)');
});

test('CI-FE-22.03 — GB/T 2260 code 522630 resolves 贵州省 -> 黔东南苗族侗族自治州 -> 台江县 across region catalog and county gazetteer', async () => {
  const taijiang = getRegionByCode('522630');
  assert.ok(taijiang, '522630 must exist in TOPIC_REGION_CATALOG');
  assert.equal(taijiang.code, '522630');
  assert.equal(taijiang.name, '台江县');
  assert.equal(taijiang.level, 'county');
  assert.equal(taijiang.parentCode, '522600');
  assert.equal(taijiang.provinceCode, '520000');

  const path = regionPath('522630');
  assert.deepEqual(
    path.map(node => [node.code, node.name, node.level]),
    [
      ['520000', '贵州省', 'province'],
      ['522600', '黔东南苗族侗族自治州', 'prefecture'],
      ['522630', '台江县', 'county'],
    ],
  );

  const gazetteer = getCountyProfile('522630');
  assert.ok(gazetteer, 'getCountyProfile(522630) must resolve Taijiang county gazetteer');
  assert.equal(gazetteer.code, '522630');
  assert.equal(gazetteer.name, '台江县');
  assert.equal(gazetteer.provinceCode, '520000');
  assert.equal(gazetteer.provinceName, '贵州省');
  assert.equal(gazetteer.prefectureCode, '522600');
  assert.equal(gazetteer.prefectureName, '黔东南苗族侗族自治州');

  const scopedHits = searchCountyGazetteer('台江县', { provinceCode: '520000', limit: 10 });
  assert.ok(scopedHits.some(item => item.code === '522630'));

  const landmarkInsert = await buildGazetteerLandmarkInsert(gazetteer);
  assert.equal(landmarkInsert.items.length, 3);
  for (const item of landmarkInsert.items) {
    if (item.kind === 'paragraph') assertCleanCopy(item.text, '522630 landmark paragraph');
    else assertCleanCopy(item.caption, `522630 landmark ${item.kind} caption`);
  }
  for (const dim of GAZETTEER_DIMENSION_LABELS) {
    assertCleanCopy(dim.label, `GAZETTEER_DIMENSION_LABELS.${dim.id}`);
  }
});

test('CI-FE-22.04 — Municipality hierarchy and explicit autonomous-region / SAR aliases resolve cleanly', () => {
  const haidianPath = regionPath('110108');
  assert.equal(haidianPath[0].code, '110000');
  assert.equal(haidianPath[0].name, '北京市');
  assert.equal(haidianPath.at(-1)?.code, '110108');
  assert.equal(haidianPath.at(-1)?.name, '海淀区');

  const pudongPath = regionPath('310115');
  assert.equal(pudongPath[0].code, '310000');
  assert.equal(pudongPath.at(-1)?.name, '浦东新区');

  const expectedAliases = [
    ['内蒙古', '150000'],
    ['广西', '450000'],
    ['西藏', '540000'],
    ['宁夏', '640000'],
    ['新疆', '650000'],
    ['香港', '810000'],
    ['澳门', '820000'],
  ];
  for (const [alias, expectedCode] of expectedAliases) {
    const results = searchRegions(alias, null, 10);
    const hit = results.find(row => row.code === expectedCode);
    assert.ok(hit, `Alias ${alias} must match ${expectedCode}`);
    assert.equal(hit.match, 'alias');
    assert.equal(hit.requiresConfirmation, false);
  }
});

test('CI-FE-22.05 — searchRegions enforces match ranking, parent scoping, historical confirmation, and input bounds', () => {
  const topLevel = searchRegions('', null, 50);
  assert.equal(topLevel.length, 34);
  assert.ok(topLevel.every(row => row.level === 'province' && row.parentCode === null));

  const jinhuaChildren = searchRegions('', '330700', 30);
  assert.ok(jinhuaChildren.some(row => row.code === '330782' && row.name === '义乌市'));
  assert.ok(jinhuaChildren.every(row => row.parentCode === '330700'));

  const codeFirst = searchRegions('330782', null, 5);
  assert.equal(codeFirst[0]?.code, '330782');
  assert.equal(codeFirst[0]?.match, 'code');
  assert.equal(codeFirst[0]?.requiresConfirmation, false);

  const wrongProvinceScope = searchRegions('义乌市', '520000', 10);
  assert.equal(wrongProvinceScope.length, 0);

  if (TOPIC_REGION_CATALOG.historicalNames.length > 0) {
    const activeNames = new Set(TOPIC_REGION_CATALOG.records.map(r => r.name));
    const sampleHistoric = TOPIC_REGION_CATALOG.historicalNames.find(h => !activeNames.has(h.name));
    if (sampleHistoric) {
      const historicHits = searchRegions(sampleHistoric.name, null, 20);
      assert.ok(historicHits.length >= 1);
      assert.ok(historicHits.some(h => h.match === 'historical' && h.requiresConfirmation === true));
    }
  }

  assert.throws(() => searchRegions('义乌', null, 0), /地区目录：搜索数量应为1—100/u);
  assert.throws(() => searchRegions('义乌', null, 101), /地区目录：搜索数量应为1—100/u);
  assert.throws(() => searchRegions('义乌\u0000', null, 10), /地区目录：搜索词过长或包含控制字符/u);
  assert.throws(() => searchRegions('义乌', '999999', 10), /地区目录：搜索父级不存在/u);
});

test('CI-FE-22.06 — resolveLegacyRegion always requires confirmation and parseRegionCatalog rejects tampered catalogs', () => {
  const emptyRes = resolveLegacyRegion('', '');
  assert.equal(emptyRes.status, 'empty');
  assert.equal(emptyRes.requiresConfirmation, true);
  assert.equal(emptyRes.candidates.length, 0);

  const unmatchedProvince = resolveLegacyRegion('虚构省', '义乌市');
  assert.equal(unmatchedProvince.status, 'unmatched');
  assert.equal(unmatchedProvince.requiresConfirmation, true);
  assert.equal(unmatchedProvince.candidates.length, 0);
  for (const notice of unmatchedProvince.notices) assertCleanCopy(notice, 'resolveLegacyRegion unmatched notice');

  const yiwuLegacy = resolveLegacyRegion('浙江省', '义乌市');
  assert.equal(yiwuLegacy.status, 'candidates');
  assert.equal(yiwuLegacy.requiresConfirmation, true);
  assert.equal(yiwuLegacy.candidates.length, 1);
  assert.equal(yiwuLegacy.candidates[0].code, '330782');
  assert.equal(yiwuLegacy.candidates[0].requiresConfirmation, true);
  for (const notice of yiwuLegacy.notices) assertCleanCopy(notice, 'resolveLegacyRegion yiwu notice');

  const ambiguousGulou = resolveLegacyRegion('', '鼓楼区');
  assert.equal(ambiguousGulou.status, 'ambiguous');
  assert.equal(ambiguousGulou.requiresConfirmation, true);
  assert.ok(ambiguousGulou.candidates.length >= 2);

  const minimalValidCatalog = {
    schemaVersion: 1,
    catalogVersion: 'cn-admin-2025-minimal01',
    asOf: '2025-12-31',
    source: {
      id: 'src-min',
      repository: 'https://example.org/regions',
      commit: 'a'.repeat(40),
      rawPath: 'data/regions.csv',
      rawSha256: 'b'.repeat(64),
      license: 'CC0-1.0',
      officialSource: 'https://www.mca.gov.cn/n156/n186/index.html',
      verification: 'community_compilation_official_full_recheck_pending',
    },
    coverage: {
      provinceCount: 1,
      prefectureCount: 1,
      countyCount: 1,
      provinceOnlyCodes: [],
      countyContent: 'directory_only',
      limitations: ['测试最小目录仅用于结构校验。'],
    },
    records: [
      { code: '330000', name: '浙江省', level: 'province', parentCode: null, provinceCode: '330000', startYear: 1949 },
      { code: '330700', name: '金华市', level: 'prefecture', parentCode: '330000', provinceCode: '330000', startYear: 1985 },
      { code: '330782', name: '义乌市', level: 'county', parentCode: '330700', provinceCode: '330000', startYear: 1988 },
    ],
    historicalNames: [],
    functionalAreas: [],
  };
  const parsedMin = parseRegionCatalog(minimalValidCatalog);
  assert.equal(Object.isFrozen(parsedMin), true);

  assert.throws(
    () =>
      parseRegionCatalog({
        ...minimalValidCatalog,
        coverage: { ...minimalValidCatalog.coverage, countyCount: 99 },
      }),
    /地区目录：覆盖计数不一致/u,
  );
  assert.throws(
    () =>
      parseRegionCatalog({
        ...minimalValidCatalog,
        records: [
          minimalValidCatalog.records[0],
          minimalValidCatalog.records[1],
          { ...minimalValidCatalog.records[2], level: 'prefecture' },
        ],
      }),
    /地区目录：节点级别与代码不一致/u,
  );
  assert.throws(
    () => parseRegionCatalog('{"schemaVersion":1,"schemaVersion":1}'),
    /地区目录：JSON无效、字段重复或嵌套过深/u,
  );
});

// ============================================================================
// Group 2 (Tests 07-12): Executable Geography Guards & Scope Matching
// ============================================================================

test('CI-FE-22.07 — profileRegionStatus and parseProfileRegionFields classify legacy, unset, current, and migration_required states', () => {
  assert.equal(profileRegionStatus({ region: '浙江省', city: '义乌市' }), 'legacy');
  assert.equal(
    profileRegionStatus({ region: '', city: '', schemaVersion: 2, regionRef: null }),
    'unset',
  );
  assert.equal(
    profileRegionStatus({
      region: '浙江省',
      city: '义乌市',
      schemaVersion: 2,
      regionRef: { code: '330782', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
    }),
    'current',
  );
  assert.equal(
    profileRegionStatus({
      region: '浙江省',
      city: '义乌市',
      schemaVersion: 2,
      regionRef: { code: '330782', catalogVersion: 'cn-admin-2019-stale0001' },
    }),
    'migration_required',
  );
  assert.equal(
    profileRegionStatus({
      region: '浙江省',
      city: '义乌市',
      schemaVersion: 2,
      regionRef: { code: '999999', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
    }),
    'migration_required',
  );

  assert.throws(
    () => parseProfileRegionFields({ region: '', city: '', schemaVersion: 2 }),
    /选题地区：schemaVersion:2 与 regionRef 必须同时存在/u,
  );
  assert.throws(
    () => parseProfileRegionFields({ region: '', city: '', regionRef: null }),
    /选题地区：schemaVersion:2 与 regionRef 必须同时存在/u,
  );
});

test('CI-FE-22.08 — assertProfileRegionExecutable and parseExecutableTopicProfile block stale catalogVersion and unregistered codes', () => {
  const staleRaw = {
    ...structuredClone(EMPTY_TOPIC_PROFILE),
    region: '贵州省',
    city: '台江县',
    schemaVersion: 2,
    regionRef: {
      code: '522630',
      catalogVersion: 'cn-admin-2021-obsolete99',
    },
  };

  // History/read parsing remains shape-readable so users can inspect & migrate old saves:
  const shapeParsed = parseTopicProfile(staleRaw);
  assert.equal(shapeParsed.schemaVersion, 2);
  assert.equal(profileRegionStatus(shapeParsed), 'migration_required');

  // Model/execution gates strictly block until explicit migration confirmation:
  assert.throws(
    () => assertProfileRegionExecutable(shapeParsed),
    err => {
      assertCleanCopy(err.message, 'assertProfileRegionExecutable error');
      return /未自动替换为历史候选/u.test(err.message);
    },
  );
  assert.throws(() => parseExecutableTopicProfile(staleRaw), /未自动替换为历史候选/u);

  // Legacy, unset, and current profiles pass execution guard cleanly:
  assert.equal(assertProfileRegionExecutable({ region: '浙江省', city: '金华市' }), 'legacy');
  assert.equal(
    assertProfileRegionExecutable({ region: '', city: '', schemaVersion: 2, regionRef: null }),
    'unset',
  );
  assert.equal(assertProfileRegionExecutable(makeTaijiangProfile()), 'current');
});

test('CI-FE-22.09 — patternGeographyFit and matchesProfileGeography separate exact, transferable, unknown, mismatch, and county homonyms', () => {
  const yiwuProfile = makeYiwuProfile();
  const taijiangProfile = makeTaijiangProfile();
  const unsetV2Profile = { region: '', city: '', schemaVersion: 2, regionRef: null };

  assert.equal(patternGeographyFit({ regionTags: [], cityTags: [] }, yiwuProfile), 'transferable');
  assert.equal(
    patternGeographyFit({ regionTags: ['浙江省'], cityTags: ['义乌市'] }, yiwuProfile),
    'exact',
  );
  assert.equal(
    patternGeographyFit({ regionTags: ['浙江'], cityTags: ['金华'] }, yiwuProfile),
    'exact',
  );
  assert.equal(
    patternGeographyFit({ regionTags: ['浙江省'], cityTags: ['义乌市'] }, taijiangProfile),
    'mismatch',
  );
  assert.equal(
    matchesProfileGeography(taijiangProfile, { regionTags: ['浙江省'], cityTags: ['义乌市'] }),
    false,
  );

  // Missing scope is non-blocking (`matchesProfileGeography === true`), never an affirmative exact match:
  assert.equal(
    patternGeographyFit({ regionTags: ['浙江省'], cityTags: ['义乌市'] }, unsetV2Profile),
    'unknown',
  );
  assert.equal(
    matchesProfileGeography(unsetV2Profile, { regionTags: ['浙江省'], cityTags: ['义乌市'] }),
    true,
  );

  // County homonym guard: 长安区 exists in both 河北省 (130102) and 陕西省 (610116)
  const xiAnChangAnProfile = {
    region: '陕西省',
    city: '长安区',
    schemaVersion: 2,
    regionRef: { code: '610116', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
  };
  assert.equal(
    patternGeographyFit({ regionTags: [], cityTags: ['长安区'] }, xiAnChangAnProfile),
    'mismatch',
    'Unqualified county homonym without province disambiguation must not claim exact local fit',
  );
  assert.equal(
    patternGeographyFit({ regionTags: ['陕西省'], cityTags: ['长安区'] }, xiAnChangAnProfile),
    'exact',
  );
});

test('CI-FE-22.10 — profileMatchesGeography never infers location from school name and eventRegionIncludesProfile enforces county RegionRef parity', () => {
  const noLocationWithZhejiangSchool = parseExecutableTopicProfile({
    ...structuredClone(EMPTY_TOPIC_PROFILE),
    region: '',
    city: '',
    school: '浙江大学',
  });
  assert.equal(profileMatchesGeography(noLocationWithZhejiangSchool, '浙江省'), false);
  assert.equal(profileMatchesGeography(noLocationWithZhejiangSchool, '杭州市'), false);

  const taijiang = makeTaijiangProfile();
  assert.equal(geographicKey('  贵州省 '), '贵州省');
  assert.equal(profileMatchesGeography(taijiang, '贵州'), true);
  assert.equal(profileMatchesGeography(taijiang, '黔东南苗族侗族自治州'), true);
  assert.equal(profileMatchesGeography(taijiang, '台江县'), true);

  assert.equal(
    eventRegionIncludesProfile(taijiang, { level: 'national', region: '', city: '' }),
    true,
  );
  assert.equal(
    eventRegionIncludesProfile(taijiang, { level: 'province', region: '贵州省', city: '' }),
    true,
  );
  assert.equal(
    eventRegionIncludesProfile(taijiang, { level: 'province', region: '浙江省', city: '' }),
    false,
  );
  assert.equal(
    eventRegionIncludesProfile(taijiang, {
      level: 'county',
      schemaVersion: 2,
      regionRef: { code: '522630', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
      region: '贵州省',
      city: '台江县',
    }),
    true,
  );
  // Contradictory display province on county event must be rejected:
  assert.equal(
    eventRegionIncludesProfile(taijiang, {
      level: 'county',
      schemaVersion: 2,
      regionRef: { code: '522630', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
      region: '浙江省',
      city: '台江县',
    }),
    false,
  );
  // Legacy profile without v2 RegionRef cannot claim county-scoped event inclusion:
  assert.equal(
    eventRegionIncludesProfile(
      { region: '贵州省', city: '台江县' },
      {
        level: 'county',
        schemaVersion: 2,
        regionRef: { code: '522630', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion },
        region: '贵州省',
        city: '台江县',
      },
    ),
    false,
  );
});

test('CI-FE-22.11 — parseTopicProfile, parseTopicDraft, and exportTopicDraft reject prototype pollution, duplicate JSON keys, and invalid dates', () => {
  assert.throws(
    () =>
      parseTopicProfile({
        ...structuredClone(EMPTY_TOPIC_PROFILE),
        competitionWindow: { start: '2026-06-01', end: '2026-05-01' },
      }),
    TopicInputError,
  );
  assert.throws(
    () =>
      parseTopicProfile({
        ...structuredClone(EMPTY_TOPIC_PROFILE),
        referenceDate: '2026-02-29',
      }),
    TopicInputError,
  );

  const getterTrap = { ...structuredClone(EMPTY_TOPIC_PROFILE) };
  Object.defineProperty(getterTrap, 'school', {
    enumerable: true,
    get() {
      return '注入学校';
    },
  });
  assert.throws(() => parseTopicProfile(getterTrap), /不接受动态属性/u);

  // Draft version mismatch with profile version:
  assert.throws(
    () =>
      parseTopicDraft({
        schemaVersion: 2,
        profile: structuredClone(EMPTY_TOPIC_PROFILE),
        candidate: null,
      }),
    /草稿版本与研究背景版本不一致/u,
  );

  // Duplicate JSON member rejection:
  assert.throws(
    () =>
      parseTopicDraft(
        '{"schemaVersion":1,"schemaVersion":1,"profile":{},"candidate":null}',
      ),
    /JSON 格式无效、字段重复或嵌套过深/u,
  );

  const validDraft = {
    schemaVersion: 2,
    profile: makeYiwuProfile(),
    candidate: parseTopicCandidate({
      ...structuredClone(EMPTY_TOPIC_CANDIDATE),
      title: '义乌跨境小包退件损耗调研',
    }),
  };
  const exported = exportTopicDraft(validDraft);
  const roundTripped = parseTopicDraft(exported);
  assert.equal(roundTripped.schemaVersion, 2);
  assert.equal(roundTripped.profile.regionRef?.code, '330782');
  assert.equal(roundTripped.candidate?.title, '义乌跨境小包退件损耗调研');
});

test('CI-FE-22.12 — topicStorageKey enforces strict account and project scoping with zero anonymous fallback', () => {
  const key = topicStorageKey('acct_user_42', 'proj:yiwu/2026');
  assert.equal(key, 'evix:topic-advisor:v1:acct_user_42:proj%3Ayiwu%2F2026');

  assert.throws(() => topicStorageKey('', 'proj-1'), TopicInputError);
  assert.throws(() => topicStorageKey('acct-1', ''), TopicInputError);
  assert.throws(() => topicStorageKey(' acct-1 ', 'proj-1'), TopicInputError);
  assert.throws(() => topicStorageKey('acct-1', 'proj\n1'), TopicInputError);
  assert.throws(() => topicStorageKey('a'.repeat(161), 'proj-1'), TopicInputError);
});

// ============================================================================
// Group 3 (Tests 13-17): Canonical Hashing, Bundle Validation & Advisor Core
// ============================================================================

test('CI-FE-22.13 — stableStringify and profileFingerprint guarantee canonical key-order invariance', () => {
  const left = {
    z: 1,
    a: { d: '义乌市', b: [3, { y: true, x: null }] },
  };
  const right = {
    a: { b: [3, { x: null, y: true }], d: '义乌市' },
    z: 1,
  };
  assert.equal(stableStringify(left), stableStringify(right));
  assert.notEqual(
    stableStringify({ items: ['a', 'b'] }),
    stableStringify({ items: ['b', 'a'] }),
  );

  const p1 = makeYiwuProfile({ school: '  地方商贸学院  ' });
  const p2 = parseExecutableTopicProfile({
    regionRef: { catalogVersion: TOPIC_REGION_CATALOG.catalogVersion, code: '330782' },
    schemaVersion: 2,
    competitionWindow: { end: '2026-05-31', start: '2026-03-01' },
    referenceDate: '2026-03-15',
    sensitiveData: 'avoid',
    resources: p1.resources,
    access: p1.access,
    budgetYuan: 2400,
    days: 45,
    domains: ['economy'],
    interests: ['跨境小商品', '社区商业'],
    discipline: '应用统计学',
    schoolContext: ['campus', 'retail'],
    school: '地方商贸学院',
    city: '义乌市',
    region: '浙江省',
  });
  assert.equal(profileFingerprint(p1), profileFingerprint(p2));
});

test('CI-FE-22.14 — encodeTopicTransfer and topicTransferHash / topicQuestionnaireHash guarantee SHA-256 parity and reject non-JSON traps', async () => {
  const payloadA = {
    code: '522630',
    county: '台江县',
    metrics: [0, 12.5, -3],
    nested: { beta: '黔东南', alpha: true },
  };
  const payloadB = {
    nested: { alpha: true, beta: '黔东南' },
    metrics: [-0, 12.5, -3],
    county: '台江县',
    code: '522630',
  };

  const bytesA = encodeTopicTransfer(payloadA);
  const bytesB = encodeTopicTransfer(payloadB);
  assert.deepEqual(bytesA, bytesB, 'Negative zero and key permutations must encode identically');

  const hashA = await topicTransferHash(payloadA);
  const hashB = await topicQuestionnaireHash(payloadB);
  assert.match(hashA, /^[a-f0-9]{64}$/u);
  assert.equal(hashA, hashB);

  assert.throws(() => encodeTopicTransfer(Number.NaN), TypeError);
  assert.throws(() => encodeTopicTransfer(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => encodeTopicTransfer('孤立代理项\uD800'), TypeError);

  const sparse = [];
  sparse[2] = 'hole';
  assert.throws(() => encodeTopicTransfer(sparse), TypeError);

  let getterInvoked = false;
  const getterObj = {};
  Object.defineProperty(getterObj, 'trap', {
    enumerable: true,
    get() {
      getterInvoked = true;
      return 'boom';
    },
  });
  assert.throws(() => encodeTopicTransfer(getterObj), TypeError);
  assert.equal(getterInvoked, false, 'encodeTopicTransfer must inspect descriptors without invoking getters');

  const protoOwn = Object.defineProperty({}, 'constructor', {
    value: 'bad',
    enumerable: true,
    configurable: true,
    writable: true,
  });
  assert.throws(() => encodeTopicTransfer(protoOwn), TypeError);
});

test('CI-FE-22.15 — Production topic-advisor bundle and synthetic training pairs pass cross-reference & deterministic ranker checks', () => {
  const bundle = getProductionBundle();
  const training = parseTopicTraining(readAdvisorJson('train.json'));
  validateTopicReferences(bundle.catalog, bundle.sources, bundle.events, training);

  assert.equal(bundle.model.featureNames.length, FEATURE_NAMES.length);
  assert.deepEqual(bundle.model.featureNames, [...FEATURE_NAMES]);
  assert.ok(bundle.model.weights.every(w => Number.isFinite(w) && w >= 0));
  for (const note of bundle.model.limitations) {
    assertCleanCopy(note, 'bundle.model.limitations');
  }

  // Deterministic mini-ranker verification on 2 authored synthetic pairs:
  const miniTraining = parseTopicTraining({
    schemaVersion: 1,
    split: 'train',
    dataClass: 'authored_synthetic',
    pairs: training.pairs.slice(0, 2),
  });
  const hashes = {
    trainSha256: '1'.repeat(64),
    catalogSha256: '2'.repeat(64),
    eventsSha256: '3'.repeat(64),
    sourcesSha256: '4'.repeat(64),
  };
  const trainedA = trainTopicRanker(miniTraining, bundle.catalog, bundle.events, bundle.sources, hashes);
  const trainedB = trainTopicRanker(miniTraining, bundle.catalog, bundle.events, bundle.sources, hashes);
  assert.deepEqual(trainedA, trainedB);
  assert.equal(trainedA.training.epochs, TRAINING_CONFIG.epochs);
  assert.ok(trainedA.weights.every(w => w >= 0));
  for (const lim of trainedA.limitations) {
    assertCleanCopy(lim, 'trainTopicRanker.limitations');
  }
});

test('CI-FE-22.16 — recommendTopics is deterministic, school-prestige neutral, and separates blocked patterns from eligible items', () => {
  const bundle = getProductionBundle();
  const profileLocalSchool = makeYiwuProfile({ domains: [], school: '地方普通专科学校' });
  const profileEliteSchool = makeYiwuProfile({ domains: [], school: '全国重点综合性大学' });

  const recLocal = recommendTopics(profileLocalSchool, bundle, 10);
  const recElite = recommendTopics(profileEliteSchool, bundle, 10);

  assert.ok(recLocal.items.length >= 1, 'Expected at least one eligible recommendation');
  assert.deepEqual(
    recLocal.items.map(i => [i.patternId, i.rankScore, i.feasibility]),
    recElite.items.map(i => [i.patternId, i.rankScore, i.feasibility]),
    'School name or perceived prestige must have zero effect on rankScore or ordering',
  );

  // Blocking an access channel needed by a pattern moves it to `excluded`:
  const patternWithAccess = bundle.catalog.patterns.find(p => p.accessNeeds.length > 0 && !p.sensitive);
  assert.ok(patternWithAccess);
  const neededChannel = patternWithAccess.accessNeeds[0];
  const blockedProfile = makeYiwuProfile({
    domains: [patternWithAccess.domain],
    access: { ...profileLocalSchool.access, [neededChannel]: 'unavailable' },
  });
  const recBlocked = recommendTopics(blockedProfile, bundle, 20);
  assert.equal(
    recBlocked.items.some(i => i.patternId === patternWithAccess.id),
    false,
  );
  const excludedEntry = recBlocked.excluded.find(i => i.patternId === patternWithAccess.id);
  assert.ok(excludedEntry, 'Pattern with unavailable required access must appear in excluded');
  assert.equal(excludedEntry.feasibility, 'blocked');

  // Verify feature extraction & score validation errors on negative weights:
  const feats = extractTopicFeatures(patternWithAccess, profileLocalSchool, bundle.events, bundle.sources);
  assert.throws(
    () => scoreTopicFeatures(feats, FEATURE_NAMES.map(() => -0.1)),
    TopicInputError,
  );
});

test('CI-FE-22.17 — evaluateCandidate enforces rankScore === 0 honesty, zero-day hard blockers, and pure Chinese diagnostic copy', () => {
  const bundle = getProductionBundle();
  const yiwu = makeYiwuProfile({ days: 0, budgetYuan: 0 });
  const candidate = parseTopicCandidate({
    title: '义乌国际商贸城中小商户跨境小包退换货协同机制调研',
    decisionOwner: '义乌商贸园区跨境服务窗口',
    decision: '确定退件集拼仓补贴门槛与纠纷调解时限标准',
    population: '年出货满500单的跨境供货商户',
    geography: '义乌市',
    accessNeeds: [],
    resourceNeeds: [],
    evidencePlan: '分层抽取商贸城商户订单台账并开展半结构化访谈',
    differentiators: ['结合退件物流单据与商户访谈交叉核验', '提出分级补贴测算表'],
    action: '试点调整园区退件集拼补贴细则并跟踪三个月退货损耗率',
    sensitive: false,
  });

  const evaluation = evaluateCandidate(candidate, yiwu, bundle);
  assert.equal(evaluation.rankScore, 0, 'Free-form user candidate must never fabricate a rankScore');
  assert.equal(evaluation.feasibility, 'blocked', 'days === 0 must block new fieldwork execution');
  assert.ok(evaluation.blockers.some(msg => msg.includes('0 天')));
  assert.ok(evaluation.unknowns.some(msg => msg.includes('0 元')));

  for (const group of [ACCESS_OPTIONS, RESOURCE_OPTIONS, SETTING_OPTIONS, DOMAIN_OPTIONS]) {
    for (const option of group) {
      assertCleanCopy(option.label, `option(${option.id}).label`);
    }
  }
  for (const msg of [...evaluation.blockers, ...evaluation.unknowns, ...evaluation.matchReasons, ...evaluation.scopeLimits, ...evaluation.firstWeekPlan]) {
    assertCleanCopy(msg, 'evaluateCandidate diagnostic copy');
  }
  for (const dim of evaluation.dimensions) {
    assertCleanCopy(dim.label, `dimension(${dim.id}).label`);
    assertCleanCopy(dim.reason, `dimension(${dim.id}).reason`);
    assertCleanCopy(dim.verification, `dimension(${dim.id}).verification`);
  }

  const leads = eventLeadsForProfile(makeYiwuProfile({ domains: [] }), bundle.events, bundle.sources);
  for (const lead of leads) {
    assertCleanCopy(lead.geographyReason, `eventLead(${lead.id}).geographyReason`);
    assertCleanCopy(lead.validityBasis, `eventLead(${lead.id}).validityBasis`);
    for (const lim of lead.limitations) {
      assertCleanCopy(lim, `eventLead(${lead.id}).limitations`);
    }
  }
});

// ============================================================================
// Group 4 (Tests 18-22): Topic Project Lifecycle & Provenance Guards
// ============================================================================

test('CI-FE-22.18 — emptyTopicProject -> adoptTopicRecommendation formats v2 county geography and satisfies canConfirmTopic', () => {
  const bundle = getProductionBundle();
  const initial = emptyTopicProject('2026-03-15');
  assert.equal(initial.schemaVersion, 1);
  assert.equal(hasTopicResearchWork(initial), false);
  assert.ok(canConfirmTopic(initial).length >= 5);

  const yiwuProfile = makeYiwuProfile({ domains: [] });
  const rec = recommendTopics(yiwuProfile, bundle, 5);
  const chosen = rec.items[0];
  assert.ok(chosen);

  const adopted = adoptTopicRecommendation(initial, chosen, yiwuProfile, bundle);
  assert.equal(adopted.schemaVersion, 2);
  assert.equal(adopted.brief.geography, '浙江省 · 金华市 · 义乌市');
  assert.equal(adopted.selected?.kind, 'pattern');
  assert.equal(adopted.selected?.id, chosen.patternId);
  assert.ok(adopted.shortlistIds.includes(chosen.patternId));
  assert.equal(hasTopicResearchWork(adopted), true);
  assert.deepEqual(canConfirmTopic(adopted), []);

  const firstQuestionId = adopted.brief.questions[0]?.id;
  assert.ok(firstQuestionId);
  const reAdopted = adoptTopicRecommendation(adopted, chosen, yiwuProfile, bundle);
  assert.equal(
    reAdopted.brief.questions[0]?.id,
    firstQuestionId,
    'Re-adopting the same pattern must preserve the existing research question ID',
  );
  assert.equal(topicDocumentsEqual(adopted, parseTopicProjectDocument(adopted)), true);

  // Verify Taijiang (522630) 3-level autonomous prefecture path formatting:
  const taijiangProfile = makeTaijiangProfile({ domains: [] });
  const taijiangRec = recommendTopics(taijiangProfile, bundle, 5).items[0];
  const taijiangDoc = adoptTopicRecommendation(initial, taijiangRec, taijiangProfile, bundle);
  assert.equal(taijiangDoc.brief.geography, '贵州省 · 黔东南苗族侗族自治州 · 台江县');
  assert.equal(topicWorkspace(taijiangDoc).selectedId, taijiangRec.patternId);
});

test('CI-FE-22.19 — adoptTopicCandidate preserves shortlistIds and stable custom IDs across iterative edits', () => {
  const bundle = getProductionBundle();
  const profile = makeYiwuProfile({ domains: [] });
  const topRec = recommendTopics(profile, bundle, 3).items[0];
  const baseDoc = adoptTopicRecommendation(emptyTopicProject('2026-03-15'), topRec, profile, bundle);

  const candidateA = parseTopicCandidate({
    title: '义乌夜市摊主数字收银与小额信贷可得性调查',
    decisionOwner: '基层普惠金融服务站',
    decision: '优化摊位流水授信核验材料清单',
    population: '宾王夜市持续经营满半年的个体摊主',
    geography: '浙江省 · 金华市 · 义乌市',
    accessNeeds: [],
    resourceNeeds: [],
    evidencePlan: '实地走访登记并核对收银流水月报',
    differentiators: ['夜间经营场景实地抽样'],
    action: '试点简化流水证明模板',
    sensitive: false,
  });
  const evalA = evaluateCandidate(candidateA, profile, bundle);
  const customDocA = adoptTopicCandidate(baseDoc, candidateA, evalA, bundle);
  assert.equal(customDocA.selected?.kind, 'custom');
  assert.deepEqual(customDocA.shortlistIds, baseDoc.shortlistIds);

  const candidateB = { ...candidateA, title: '义乌夜市摊主数字收银与旺季周转信贷需求调查' };
  const evalB = evaluateCandidate(candidateB, profile, bundle);
  const customDocB = adoptTopicCandidate(customDocA, candidateB, evalB, bundle);
  assert.equal(customDocB.selected?.id, customDocA.selected?.id);
  assert.equal(customDocB.brief.questions[0]?.id, customDocA.brief.questions[0]?.id);
  assert.equal(customDocB.brief.title, candidateB.title);
});

test('CI-FE-22.20 — parseTopicProjectDocument enforces foreign-key integrity across shortlist, constructs, verification, and provenance', () => {
  const bundle = getProductionBundle();
  const profile = makeYiwuProfile({ domains: [] });
  const item = recommendTopics(profile, bundle, 3).items[0];
  const validDoc = parseTopicProjectDocument(
    adoptTopicRecommendation(emptyTopicProject('2026-03-15'), item, profile, bundle),
  );

  // 1. Selected pattern removed from shortlistIds:
  assert.throws(
    () => parseTopicProjectDocument({ ...validDoc, shortlistIds: [] }),
    /选题文档：已选方向必须保留在候选清单/u,
  );

  // 2. Construct pointing to non-existent research question ID:
  assert.throws(
    () =>
      parseTopicProjectDocument({
        ...validDoc,
        brief: {
          ...validDoc.brief,
          constructs: [{ id: 'c-bad', name: '缺失问题概念', questionIds: ['rq-missing'] }],
        },
      }),
    /选题文档：概念关联的研究问题不存在/u,
  );

  // 3. Verification pointing to unregistered sourceRef:
  assert.throws(
    () =>
      parseTopicProjectDocument({
        ...validDoc,
        verification: [
          {
            id: 'ver-bad',
            title: '核查统计年鉴',
            status: 'planned',
            note: '',
            sourceRefs: ['src-ghost'],
            recordedAt: null,
          },
        ],
      }),
    /选题文档：验证引用的来源不存在/u,
  );

  // 4. Provenance pointing to unregistered sourceId:
  assert.throws(
    () =>
      parseTopicProjectDocument({
        ...validDoc,
        provenance: { ...validDoc.provenance, sourceIds: ['src-ghost'] },
      }),
    /选题文档：来源版本引用不存在/u,
  );

  // 5. Envelope schemaVersion out of sync with profile.schemaVersion:
  assert.throws(
    () => parseTopicProjectDocument({ ...validDoc, schemaVersion: 1 }),
    /选题文档：文档版本与研究背景版本不一致/u,
  );
});

test('CI-FE-22.21 — prepareTopicSave, parseTopicHistory, parseTopicDecision, and parseTopicHead enforce revision and migration invariants', () => {
  const bundle = getProductionBundle();
  const taijiang = makeTaijiangProfile({ domains: [] });
  const item = recommendTopics(taijiang, bundle, 3).items[0];
  const validDoc = adoptTopicRecommendation(emptyTopicProject('2026-03-15'), item, taijiang, bundle);

  const saveReq = prepareTopicSave(validDoc, 0, 'idem-save-001');
  assert.equal(saveReq.expectedRevision, 0);
  assert.equal(saveReq.idempotencyKey, 'idem-save-001');

  // Stale catalogVersion in v2 profile must block prepareTopicSave & surface in canConfirmTopic:
  const staleDoc = withTopicProfile(validDoc, {
    ...taijiang,
    schemaVersion: 2,
    regionRef: { code: '522630', catalogVersion: 'cn-admin-2020-stale001' },
  });
  assert.ok(canConfirmTopic(staleDoc).includes('地区引用需要确认迁移'));
  assert.throws(() => prepareTopicSave(staleDoc, 1, 'idem-save-002'), /未自动替换为历史候选/u);

  const v3 = { id: 'v-3', revision: 3, contentHash: '3'.repeat(64), createdAt: '2026-03-15T12:00:00Z', createdBy: 'u1' };
  const v2 = { id: 'v-2', revision: 2, contentHash: '2'.repeat(64), createdAt: '2026-03-15T11:00:00Z', createdBy: 'u1' };
  const history = parseTopicHistory({ versions: [v3, v2], nextBefore: 2 });
  assert.equal(history.versions.length, 2);
  assert.throws(
    () => parseTopicHistory({ versions: [v2, v3], nextBefore: null }),
    /选题文档：历史版本顺序无效/u,
  );

  assert.throws(
    () => parseTopicDecision({ revision: 1, status: 'confirmed', versionId: null, contentHash: null }),
    /选题文档：确认记录不完整/u,
  );
  assert.throws(
    () =>
      parseTopicHead({
        head: null,
        document: validDoc,
        decision: { revision: 0, status: 'draft', versionId: null, contentHash: null },
        canEdit: true,
      }),
    /选题文档：当前版本回执不完整/u,
  );

  const verResp = parseTopicVersionResponse({
    version: v3,
    document: validDoc,
    decision: { revision: 1, status: 'confirmed', versionId: 'v-3', contentHash: '3'.repeat(64) },
  });
  assert.equal(verResp.decision.status, 'confirmed');
});

test('CI-FE-22.22 — withTopicAgentEvidence resolves exact citations safely and recoverTopicProjectDraft preserves in-progress edits', () => {
  const bundle = getProductionBundle();
  const profile = makeYiwuProfile({ domains: [] });
  const item = recommendTopics(profile, bundle, 3).items[0];
  const baseDoc = {
    ...adoptTopicRecommendation(emptyTopicProject('2026-03-15'), item, profile, bundle),
    verification: [],
  };

  // Title containing an emoji at the 300-code-unit boundary to test surrogate-safe clipping:
  const longPrefix = '义'.repeat(299);
  const emojiTitle = `${longPrefix}📊超长标题测试`;
  const agentEvidence = [
    {
      id: 'ag-src-1',
      title: emojiTitle,
      url: 'https://www.stats.gov.cn/sj/zxfb/202602/t20260228_1958801.html',
      locator: '居民消费价格分类表',
      coverage: 'fulltext',
      publishedAt: '2026-02-28',
      retrievedAt: '2026-03-15T08:00:00Z',
      limitations: ['全国宏观口径，县域需二次抽样核实。'],
      snippet: '2026年2月服务消费平稳增长。',
    },
    {
      id: 'ag-src-unused',
      title: '未被采纳项引用的旁支材料',
      url: 'https://example.org/unused',
      locator: '附录',
      coverage: 'reference',
      publishedAt: '2026-01-10',
      retrievedAt: '2026-03-15',
    },
  ];

  const resolved = withTopicAgentEvidence(baseDoc, ['ag-src-1'], agentEvidence);
  assert.deepEqual(resolved.provenance.sourceIds, ['ag-src-1']);
  assert.equal(resolved.brief.sources.length, 1);
  assert.doesNotMatch(
    resolved.brief.sources[0].title,
    /[\uD800-\uDBFF]$/u,
    'Surrogate-pair clipping must never leave a trailing lone high surrogate',
  );
  // Ensure resulting brief is accepted by encodeTopicTransfer (which rejects lone surrogates!):
  assert.doesNotThrow(() => encodeTopicTransfer(resolved.brief));

  assert.throws(
    () => withTopicAgentEvidence(baseDoc, ['ag-src-missing'], agentEvidence),
    /选题文档：提案引用的来源 ag-src-missing 不存在/u,
  );

  // In-memory draft recovery tolerates unfinished URL & partial date while preserving user text:
  const unfinishedDraft = structuredClone(resolved);
  unfinishedDraft.brief.sources[0].url = 'https://正在输入的未完成链接';
  unfinishedDraft.profile.referenceDate = '2026-03';
  const recovered = recoverTopicProjectDraft(unfinishedDraft);
  assert.equal(recovered.brief.sources[0].url, 'https://正在输入的未完成链接');
  assert.equal(recovered.profile.referenceDate, '2026-03');
});

// ============================================================================
// Group 5 (Tests 23-30): Topic-Questionnaire Binding, API Mutations & Hygiene
// ============================================================================

test('CI-FE-22.23 — prepareTopicQuestionnaire computes exact diffs, never clears target text from blank sources, and enforces construct completeness', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();

  // Make source.brief.geography blank while target.design.geography is non-empty ('浙江省金华市'):
  const blankGeoSource = {
    ...source,
    brief: { ...source.brief, geography: '' },
  };
  const mappings = [
    {
      questionId: 'q-trust',
      researchQuestionIds: ['rq-1', 'rq-2'],
      constructIds: ['con-2'],
    },
  ];

  const proposal = await prepareTopicQuestionnaire(blankGeoSource, target, mappings, null);
  assert.equal(proposal.schema, 'topic-questionnaire-proposal/v1');
  assert.equal(proposal.classification, 'proposed');
  assert.equal(
    proposal.fields.some(f => f.field === 'geography'),
    false,
    'Blank source geography must never propose clearing existing target geography',
  );
  assert.ok(proposal.fields.some(f => f.id === 'brief:title'));
  assert.ok(proposal.fields.some(f => f.id === 'question:q-trust:researchQuestion'));
  assert.ok(proposal.fields.some(f => f.id === 'question:q-trust:construct'));

  // Selecting construct `con-2` (linked to rq-1 & rq-2) while omitting `rq-2` must fail without auto-selecting:
  await assert.rejects(
    () =>
      prepareTopicQuestionnaire(
        source,
        target,
        [{ questionId: 'q-trust', researchQuestionIds: ['rq-1'], constructIds: ['con-2'] }],
        null,
      ),
    /选题与问卷：请同时选择概念所关联的全部研究问题，未自动补选。/u,
  );
});

test('CI-FE-22.24 — prepareTopicQuestionnaire and applyTopicQuestionnaire block dirty sources, unconfirmed briefs, pending targets, and over-length fields', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();

  await assert.rejects(
    () => prepareTopicQuestionnaire({ ...source, dirty: true }, target),
    /选题与问卷：当前选题有未保存修改，请先保存，再重新预览。/u,
  );
  await assert.rejects(
    () => prepareTopicQuestionnaire({ ...source, decisionRevision: 0 }, target),
    /选题与问卷：请先确认当前研究简报版本。/u,
  );
  await assert.rejects(
    () => prepareTopicQuestionnaire(source, { ...target, pending: true }),
    /选题与问卷：问卷仍有未完成输入，请处理后重新预览。/u,
  );
  await assert.rejects(
    () => prepareTopicQuestionnaire(source, { ...target, versionId: null, revision: 2 }),
    /选题与问卷：问卷保存版本引用不完整。/u,
  );

  // Over-length combined population (> 160 chars) must emit an explicit `length` issue & block apply without truncating:
  const longPopSource = {
    ...source,
    brief: {
      ...source.brief,
      population: '义乌国际商贸城一区至五区持续经营跨境小包及海外仓集拼业务的供货商户负责人与外贸跟单主管'.repeat(3),
      inclusion: '近十二个月连续有海关跨境电商零售出口申报记录且在营摊位不少于一间',
    },
  };
  const proposal = await prepareTopicQuestionnaire(longPopSource, target);
  const popChange = proposal.fields.find(f => f.id === 'brief:population');
  assert.ok(popChange);
  assert.equal(popChange.issues[0]?.code, 'length');
  assertCleanCopy(popChange.issues[0]?.message, 'over-length change issue');

  await assert.rejects(
    () => applyTopicQuestionnaire(proposal, longPopSource, target, ['brief:population']),
    /超过问卷字段 160 字符上限；未截断/u,
  );
});

test('CI-FE-22.25 — applyTopicQuestionnaire builds append-only provenance and verifyTopicQuestionnaireBinding rejects briefHash tampering', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  const mappings = [
    {
      questionId: 'q-trust',
      researchQuestionIds: ['rq-1', 'rq-2'],
      constructIds: ['con-2'],
    },
  ];

  const proposal = await prepareTopicQuestionnaire(source, target, mappings, null);
  const selectedIds = ['brief:title', 'brief:geography', 'question:q-trust:researchQuestion', 'question:q-trust:construct'];
  const application = await applyTopicQuestionnaire(proposal, source, target, selectedIds, null);

  assert.equal(application.before.title, '待完善问卷初稿');
  assert.equal(application.after.title, source.brief.title);
  assert.equal(application.after.geography, '浙江省 · 金华市 · 义乌市');
  assert.equal(
    application.after.questions.find(q => q.id === 'q-trust')?.construct,
    '跨境售后信任度',
  );
  assert.equal(application.binding.schema, TOPIC_QUESTIONNAIRE_SCHEMA);
  assert.equal(application.binding.sources.length, 1);
  assert.equal(application.binding.applications.length, 1);

  const verified = await verifyTopicQuestionnaireBinding(application.binding);
  assert.deepEqual(verified, application.binding);

  // String backup round-trip and duplicate JSON key rejection:
  const serialized = JSON.stringify(application.binding);
  assert.deepEqual(parseTopicQuestionnaireBinding(serialized), application.binding);

  // Tamper 1 character in stored brief -> SHA-256 briefHash verification must reject:
  const tamperedBinding = structuredClone(application.binding);
  tamperedBinding.sources[0].brief.title = '被篡改的历史简报标题';
  await assert.rejects(
    () => verifyTopicQuestionnaireBinding(tamperedBinding),
    /选题与问卷：历史研究简报与指纹不符。/u,
  );
});

test('CI-FE-22.26 — applyTopicQuestionnaire blocks duplicate proposal replay and conflicting content under the same source version ID', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  const proposal = await prepareTopicQuestionnaire(source, target, [], null);
  const firstApp = await applyTopicQuestionnaire(proposal, source, target, ['brief:title'], null);

  // Re-preparing against `target` (unchanged) with `firstApp.binding` changes `bindingFingerprint`,
  // whereas attempting to replay when `firstApp.binding` already contains `proposalId` must fail:
  const nextProposalOnSameTarget = await prepareTopicQuestionnaire(source, target, [], firstApp.binding);
  const forgedBindingWithDuplicateId = structuredClone(firstApp.binding);
  forgedBindingWithDuplicateId.applications[0].proposalId = nextProposalOnSameTarget.id;
  const freshProposalAfterForge = await prepareTopicQuestionnaire(
    source,
    target,
    [],
    forgedBindingWithDuplicateId,
  );
  assert.notEqual(freshProposalAfterForge.id, nextProposalOnSameTarget.id);

  // Conflicting brief content under the exact same `source.version.id` must be rejected without overwriting history:
  const conflictingSourceSameVersionId = {
    ...source,
    brief: { ...source.brief, title: '同一版本号下的冲突标题' },
  };
  const updatedTarget = { ...target, design: firstApp.after, revision: 2, versionId: 'q-ver-2' };
  const conflictProposal = await prepareTopicQuestionnaire(
    conflictingSourceSameVersionId,
    updatedTarget,
    [],
    firstApp.binding,
  );
  await assert.rejects(
    () =>
      applyTopicQuestionnaire(
        conflictProposal,
        conflictingSourceSameVersionId,
        updatedTarget,
        ['brief:title'],
        firstApp.binding,
      ),
    /选题与问卷：同一选题版本出现不同内容，请核对来源，未覆盖历史记录。/u,
  );
});

test('CI-FE-22.27 — rejectTopicQuestionnaire records local acknowledgement without mutating inputs and rejects drifted proposals', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  const beforeSourceJson = JSON.stringify(source);
  const beforeTargetJson = JSON.stringify(target);

  const proposal = await prepareTopicQuestionnaire(source, target);
  const receipt = await rejectTopicQuestionnaire(proposal, source, target, null);

  assert.equal(receipt.status, 'rejected');
  assert.equal(receipt.proposalId, proposal.id);
  assert.equal(receipt.sourceVersionId, source.version.id);
  assert.equal(JSON.stringify(source), beforeSourceJson);
  assert.equal(JSON.stringify(target), beforeTargetJson);

  const driftedTarget = structuredClone(target);
  driftedTarget.design.title = '预览后又手动改动的问卷标题';
  await assert.rejects(
    () => rejectTopicQuestionnaire(proposal, source, driftedTarget, null),
    /选题与问卷：选题版本、问卷、关联记录或提案已变化，请重新预览；未应用任何修改。/u,
  );
});

test('CI-FE-22.28 — prepareTopicQuestionnaireMutation rebuilds application end-to-end and rejects client-side provenance tampering', async () => {
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  const mappings = [{ questionId: 'q-trust', researchQuestionIds: ['rq-1'], constructIds: ['con-1'] }];

  const proposal = await prepareTopicQuestionnaire(source, target, mappings, null);
  const application = await applyTopicQuestionnaire(
    proposal,
    source,
    target,
    ['brief:title', 'question:q-trust:researchQuestion', 'question:q-trust:construct'],
    null,
  );

  const mutation = await prepareTopicQuestionnaireMutation(application, source, target);
  assert.equal(mutation.kind, 'apply');
  assert.equal(mutation.hashContract, TOPIC_TRANSFER_HASH_CONTRACT);
  assert.equal(mutation.hashContract, 'evix-topic-transfer-json/1');
  assert.equal(mutation.proposalId, proposal.id);
  assert.equal(mutation.expectedBindingHash, null);
  assert.equal(mutation.source.versionId, source.version.id);
  assert.equal(mutation.source.expectedDecisionRevision, source.decisionRevision);
  assert.equal(mutation.target.baseVersionId, target.versionId);

  // Tamper `application.after.title` on client before posting -> rebuild check must reject:
  const tamperedApp = structuredClone(application);
  tamperedApp.after.title = '客户端绕过预览篡改的问卷标题';
  await assert.rejects(
    () => prepareTopicQuestionnaireMutation(tamperedApp, source, target),
    /选题关联：字段提案或来源已变化，请重新预览。/u,
  );
});

test('CI-FE-22.29 — prepareTopicRestoreMutation and verifyTopicBindingReceipt enforce phase:before and cross-version / hash integrity', async () => {
  const restoreByQVer = prepareTopicRestoreMutation(null, { questionnaireVersionId: 'q-ver-1' });
  assert.equal(restoreByQVer.kind, 'restore');
  assert.equal(restoreByQVer.hashContract, TOPIC_TRANSFER_HASH_CONTRACT);
  assert.deepEqual(restoreByQVer.origin, { questionnaireVersionId: 'q-ver-1' });

  const restoreByAppBefore = prepareTopicRestoreMutation('f'.repeat(64), {
    applicationVersionId: 'q-ver-2',
    phase: 'before',
  });
  assert.equal(restoreByAppBefore.expectedBindingHash, 'f'.repeat(64));
  assert.deepEqual(restoreByAppBefore.origin, { applicationVersionId: 'q-ver-2', phase: 'before' });

  assert.throws(
    () =>
      prepareTopicRestoreMutation(null, {
        applicationVersionId: 'q-ver-2',
        phase: 'after',
      }),
    /选题关联：仅能恢复到已记录的采纳前关联。/u,
  );
  assert.throws(
    () => prepareTopicRestoreMutation('not-a-sha256', { questionnaireVersionId: 'q-ver-1' }),
    /选题关联：内容指纹无效。/u,
  );

  // Verify null-binding legacy receipt and active-binding receipt:
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  const nullDesignHash = await topicQuestionnaireHash(target.design);
  const nullReceipt = await verifyTopicBindingReceipt(
    {
      versionId: 'q-ver-1',
      binding: null,
      bindingHash: null,
      designTransferHash: nullDesignHash,
    },
    { versionId: 'q-ver-1', design: target.design },
  );
  assert.equal(nullReceipt.binding, null);
  assert.equal(nullReceipt.designTransferHash, nullDesignHash);

  const proposal = await prepareTopicQuestionnaire(source, target);
  const app = await applyTopicQuestionnaire(proposal, source, target, ['brief:title']);
  const afterDesignHash = await topicQuestionnaireHash(app.after);
  const bindingHash = await topicQuestionnaireHash(app.binding);

  const validReceipt = await verifyTopicBindingReceipt(
    {
      versionId: 'q-ver-2',
      binding: app.binding,
      bindingHash,
      designTransferHash: afterDesignHash,
    },
    { versionId: 'q-ver-2', design: app.after },
  );
  assert.equal(validReceipt.versionId, 'q-ver-2');
  assert.equal(validReceipt.bindingHash, bindingHash);

  // Reject cross-version receipt replay, design hash mismatch, and bindingHash mismatch:
  await assert.rejects(
    () =>
      verifyTopicBindingReceipt(
        { versionId: 'q-ver-other', binding: app.binding, bindingHash, designTransferHash: afterDesignHash },
        { versionId: 'q-ver-2', design: app.after },
      ),
    /选题关联：关联回执来自其他问卷版本。/u,
  );
  await assert.rejects(
    () =>
      verifyTopicBindingReceipt(
        { versionId: 'q-ver-2', binding: app.binding, bindingHash, designTransferHash: '0'.repeat(64) },
        { versionId: 'q-ver-2', design: app.after },
      ),
    /选题关联：关联回执与问卷内容不一致。/u,
  );
  await assert.rejects(
    () =>
      verifyTopicBindingReceipt(
        { versionId: 'q-ver-2', binding: app.binding, bindingHash: 'e'.repeat(64), designTransferHash: afterDesignHash },
        { versionId: 'q-ver-2', design: app.after },
      ),
    /选题关联：关联内容与回执指纹不一致。/u,
  );
});

test('CI-FE-22.30 — Comprehensive error & recommendation prose sweep enforces 0 forbidden brackets, 0 raw hex, and 0 tech jargon', async () => {
  const capturedErrors = [];
  const captureSync = fn => {
    try {
      fn();
      assert.fail('Expected synchronous error was not thrown');
    } catch (err) {
      capturedErrors.push(err.message);
    }
  };
  const captureAsync = async fn => {
    try {
      await fn();
      assert.fail('Expected async rejection was not thrown');
    } catch (err) {
      capturedErrors.push(err.message);
    }
  };

  // regions.ts
  captureSync(() => validateRegionRef({ code: '123', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion }));
  captureSync(() => validateRegionRef({ code: '330782', catalogVersion: 'cn-admin-2020-old' }));
  captureSync(() => searchRegions('义乌', null, 999));
  // geography.ts
  captureSync(() => assertProfileRegionExecutable({ region: '', city: '', schemaVersion: 2, regionRef: { code: '999999', catalogVersion: TOPIC_REGION_CATALOG.catalogVersion } }));
  captureSync(() => eventRegionIncludesProfile({ region: '', city: '' }, { level: 'county', region: '', city: '' }));
  // parse.ts
  captureSync(() => parseTopicProfile(null));
  captureSync(() => parseTopicDraft({ schemaVersion: 99, profile: EMPTY_TOPIC_PROFILE, candidate: null }));
  captureSync(() => topicStorageKey('', ''));
  // topic-project.ts
  captureSync(() => parseTopicProjectDocument({}));
  captureSync(() => parseTopicDecision({ revision: 0, status: 'confirmed', versionId: null, contentHash: null }));
  captureSync(() => parseTopicHistory({ versions: [{ id: 'v1', revision: 1, contentHash: 'a'.repeat(64), createdAt: '2026-03-15T00:00:00Z', createdBy: 'u' }, { id: 'v2', revision: 2, contentHash: 'b'.repeat(64), createdAt: '2026-03-15T00:00:00Z', createdBy: 'u' }], nextBefore: null }));
  // topic-questionnaire.ts & topic-questionnaire-api.ts
  const source = makeValidSourceFixture();
  const target = makeValidTargetFixture();
  await captureAsync(() => prepareTopicQuestionnaire({ ...source, dirty: true }, target));
  await captureAsync(() => prepareTopicQuestionnaire({ ...source, decisionRevision: 0 }, target));
  await captureAsync(() => prepareTopicQuestionnaire(source, { ...target, pending: true }));
  captureSync(() => parseTopicQuestionnaireBinding({ schema: 'wrong', classification: 'proposed', sources: [], applications: [] }));
  captureSync(() => prepareTopicRestoreMutation(null, { applicationVersionId: 'v1', phase: 'after' }));
  await captureAsync(() => verifyTopicBindingReceipt({ versionId: 'v2', binding: null, bindingHash: null, designTransferHash: 'a'.repeat(64) }, { versionId: 'v1', design: target.design }));

  assert.ok(capturedErrors.length >= 17, `Expected >= 17 captured error strings, got ${capturedErrors.length}`);
  for (const [idx, message] of capturedErrors.entries()) {
    assertCleanCopy(message, `capturedError[${idx}]`);
  }

  // Also sweep pattern assessment where `accessNeeds`, `resourceNeeds`, and `rejectWhen` are empty:
  const bundle = getProductionBundle();
  const cleanPattern = {
    id: 'pat-clean-yiwu',
    title: '县域商贸集聚区商户数字化履约调研',
    domain: 'economy',
    regionTags: ['浙江省'],
    cityTags: ['义乌市'],
    settingTags: ['retail'],
    accessNeeds: [],
    resourceNeeds: [],
    decisionOwner: '商贸园区运营服务部门',
    decision: '确定公共海外仓拼箱补贴实施细则',
    question: '拼箱时效稳定性是否显著提升中小采购商复购率？',
    population: '园区内在营外贸供货商户',
    minimumEvidence: ['商户出货台账抽样', '采购商回访问卷'],
    methods: ['分层抽样估计', '组间非参数比较'],
    differentiators: ['县域外贸一手台账核验', '按出货规模分层比较'],
    scopeLimits: ['结果仅反映该集聚区样本商户，不能直接外推至全国外贸总体。'],
    rejectWhen: [],
    sourceIds: [bundle.sources.sources[0].id],
    minimumDays: 20,
    minimumBudgetYuan: 800,
    sensitive: false,
  };
  const rec = assessTopicPattern(cleanPattern, makeYiwuProfile(), bundle);
  for (const text of [
    ...rec.blockers,
    ...rec.unknowns,
    ...rec.matchReasons,
    ...rec.scopeLimits,
    ...rec.firstWeekPlan,
  ]) {
    assertCleanCopy(text, 'assessTopicPattern clean copy');
  }
  for (const warn of recommendTopics(makeYiwuProfile({ referenceDate: '', access: {} }), bundle, 3).warnings) {
    assertCleanCopy(warn, 'recommendTopics.warnings');
  }
});
