/**
 * Frontend Permanent CI Guard #42 (CI-FE-42):
 * Seventeenth National Competition Official 100-Point Five-Dimension Jury Rubric Scorer,
 * One-Vote Veto Gates, Top-5 Gap Prescriptions & Dual-Volume Bundle Integration
 * (`national-jury-rubric-scorer.ts` + `competition-submission-bundle.ts`).
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import sharp from 'sharp';
import ts from 'typescript';

import { ADVISORS } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import {
  COMPLIANCE_LEDGER_FILENAME,
  DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  EXECUTIVE_POLICY_BRIEF_FILENAME,
  MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  MIXED_TRIANGULATION_APPENDIX_TITLE,
  SUBMISSION_BUNDLE_FILES,
  SUBMISSION_MANIFEST_SCHEMA,
  auditMixedMethodsTriangulationAppendix,
  buildCompetitionSubmissionZip,
  buildDefenseHandcardMarkdown,
  evaluateSubmissionBundleReadiness,
  splitReportMainAndAppendixVolumes,
} from '../lib/competition-submission-bundle.ts';
import {
  DEFENSE_STAGE_ALLOCATED_SECONDS,
  auditDeckOralScriptsIntegrity,
  auditSingleOralScriptIntegrity,
  buildDefenseRehearsalPack,
} from '../lib/defense-rehearsal-simulator.ts';
import { createEditorContent, sectionProseText } from '../lib/editor-model.ts';
import {
  SEGMENT_THEORY_BLACKLIST,
  balanceChineseDelimiters,
  buildExecutivePolicyBrief,
  extractFormalSampleSize,
  isBlacklistedSegmentCandidate,
  truncateAtClauseWithBalancedParens,
} from '../lib/executive-policy-brief.ts';
import {
  JURY_AWARD_TIERS,
  JURY_AWARD_TIER_IDS,
  JURY_EDITION,
  JURY_FIRST_PRIZE_BENCHMARK,
  JURY_MAIN_PAGE_LIMIT,
  JURY_RUBRIC_DIMENSIONS,
  JURY_RUBRIC_DIMENSION_IDS,
  JURY_SUB_CRITERIA,
  JURY_TOTAL_MAX_POINTS,
  JURY_VETO_RULE_CODES,
  NATIONAL_JURY_RUBRIC_SCHEMA,
  ROADSHOW_SLIDE_RUBRIC_MAP,
  resolveRoadshowSlideRubric,
  scoreNationalJuryRubric,
  scoreNationalJuryRubricFromBenchmark,
} from '../lib/national-jury-rubric-scorer.ts';
import { benchmarkReport } from '../lib/report-benchmark.ts';
import { BLUEPRINT_MODULE_LABELS, blueprintNode } from '../lib/report-blueprint.ts';
import { reportPart } from '../lib/report-format.ts';
import { ROADSHOW_SLIDE_COUNT, ROADSHOW_STAGE_BLUEPRINTS } from '../lib/slide-deck-forger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const SCORER_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'national-jury-rubric-scorer.ts');
const BUNDLE_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'competition-submission-bundle.ts');
const BRIEF_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'executive-policy-brief.ts');
const REHEARSAL_TS_PATH = path.join(FRONTEND_ROOT, 'lib', 'defense-rehearsal-simulator.ts');

const glue = (left, right) => `${left}${right}`;
const HEX_COLOR_RE = new RegExp(`${glue('\\u00', '23')}[0-9A-Fa-f]{3,8}\\b`, 'u');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const P_ZERO_ROUNDING_RE = new RegExp(`\\b${glue('p\\s*=\\s*0\\.', '000+')}\\b`, 'iu');
const QA_SLASH_RE = new RegExp(`\\b${glue('Q/', 'A')}\\b`, 'u');

const renderSvgToPng = async svg =>
  new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());

function sha256Node(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

const FLAGSHIP_TOPICS = [
  '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
  '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
  '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
];

const packCache = new Map();
async function getFlagshipPack(index) {
  const topic = FLAGSHIP_TOPICS[index];
  if (!packCache.has(topic)) {
    packCache.set(topic, await buildRichDemoPack(topic));
  }
  return packCache.get(topic);
}

function collectStaticValueClosure(entryRelPath) {
  const visited = new Set();
  const queue = [path.join(FRONTEND_ROOT, entryRelPath)];

  const resolveLocalModule = (fromFile, spec) => {
    let base = null;
    if (spec.startsWith('@/')) {
      base = path.join(FRONTEND_ROOT, spec.slice(2));
    } else if (spec.startsWith('./') || spec.startsWith('../')) {
      base = path.resolve(path.dirname(fromFile), spec);
    } else {
      return null;
    }
    const candidates = [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, 'index.ts'),
      path.join(base, 'index.tsx'),
    ];
    return candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
  };

  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || visited.has(cur)) continue;
    visited.add(cur);
    const srcText = fs.readFileSync(cur, 'utf8');
    const sf = ts.createSourceFile(
      cur,
      srcText,
      ts.ScriptTarget.Latest,
      true,
      cur.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
        if (stmt.importClause?.isTypeOnly) continue;
        const named = stmt.importClause?.namedBindings;
        if (
          named &&
          ts.isNamedImports(named) &&
          !stmt.importClause?.name &&
          named.elements.length > 0 &&
          named.elements.every(el => el.isTypeOnly)
        ) {
          continue;
        }
        const resolved = resolveLocalModule(cur, stmt.moduleSpecifier.text);
        if (resolved && !visited.has(resolved)) queue.push(resolved);
      } else if (
        ts.isExportDeclaration(stmt) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        !stmt.isTypeOnly
      ) {
        const named = stmt.exportClause;
        if (
          named &&
          ts.isNamedExports(named) &&
          named.elements.length > 0 &&
          named.elements.every(el => el.isTypeOnly)
        ) {
          continue;
        }
        const resolved = resolveLocalModule(cur, stmt.moduleSpecifier.text);
        if (resolved && !visited.has(resolved)) queue.push(resolved);
      }
    }
  }

  return [...visited].map(p => path.relative(FRONTEND_ROOT, p).replace(/\\/gu, '/'));
}

test('CI-FE-42.01 — Canonical rubric schema, 17th edition, 100-point scale, 92-point benchmark, and 65-page limit', () => {
  assert.equal(NATIONAL_JURY_RUBRIC_SCHEMA, 'NationalJuryRubricScore/v1');
  assert.equal(JURY_EDITION, '第十七届');
  assert.equal(JURY_TOTAL_MAX_POINTS, 100);
  assert.equal(JURY_FIRST_PRIZE_BENCHMARK, 92);
  assert.equal(JURY_MAIN_PAGE_LIMIT, 65);
});

test('CI-FE-42.02 — Five official rubric dimensions lock exact IDs and 15 + 20 + 30 + 20 + 15 = 100 weights', () => {
  assert.deepEqual(
    [...JURY_RUBRIC_DIMENSION_IDS],
    [
      'topic_framing',
      'sampling_and_qc',
      'modeling_and_depth',
      'action_and_pilot',
      'formatting_and_compliance',
    ],
  );
  assert.equal(JURY_RUBRIC_DIMENSIONS.length, 5);
  assert.deepEqual(
    JURY_RUBRIC_DIMENSIONS.map(d => [d.id, d.maxPoints]),
    [
      ['topic_framing', 15],
      ['sampling_and_qc', 20],
      ['modeling_and_depth', 30],
      ['action_and_pilot', 20],
      ['formatting_and_compliance', 15],
    ],
  );
  const weightSum = JURY_RUBRIC_DIMENSIONS.reduce((acc, d) => acc + d.maxPoints, 0);
  assert.equal(weightSum, 100);
});

test('CI-FE-42.03 — All 15 sub-criteria partition cleanly into the 5 parent dimension maxPoints', () => {
  assert.equal(JURY_SUB_CRITERIA.length, 15);
  const uniqueIds = new Set(JURY_SUB_CRITERIA.map(s => s.id));
  assert.equal(uniqueIds.size, 15);

  for (const dim of JURY_RUBRIC_DIMENSIONS) {
    const subs = JURY_SUB_CRITERIA.filter(s => s.dimensionId === dim.id);
    assert.equal(subs.length, 3, `${dim.id} must have 3 sub-criteria`);
    const subSum = subs.reduce((acc, s) => acc + s.maxPoints, 0);
    assert.equal(subSum, dim.maxPoints, `${dim.id} sub-criteria must sum to ${dim.maxPoints}`);
  }
});

test('CI-FE-42.04 — Every checkId referenced in JURY_SUB_CRITERIA exists in benchmarkReport(content).checks', async () => {
  const pack = await getFlagshipPack(0);
  const bm = benchmarkReport(pack.report);
  const knownCheckIds = new Set(bm.checks.map(c => c.id));

  for (const sub of JURY_SUB_CRITERIA) {
    assert.ok(sub.checkIds.length >= 1, `${sub.id} must bind >= 1 benchmark check`);
    for (const cid of sub.checkIds) {
      assert.ok(
        knownCheckIds.has(cid),
        `Sub-criterion ${sub.id} references unknown benchmark checkId: ${cid}`,
      );
    }
  }
});

test('CI-FE-42.05 — Every blueprintNode in JURY_SUB_CRITERIA resolves cleanly in BLUEPRINT and workspaceModule is valid', () => {
  const validModules = new Set(Object.keys(BLUEPRINT_MODULE_LABELS));
  for (const sub of JURY_SUB_CRITERIA) {
    if (sub.blueprintNode !== undefined) {
      const node = blueprintNode(sub.blueprintNode);
      assert.equal(node.id, sub.blueprintNode);
    }
    if (sub.workspaceModule !== undefined) {
      assert.ok(
        validModules.has(sub.workspaceModule),
        `Invalid workspaceModule ${sub.workspaceModule} on ${sub.id}`,
      );
    }
  }
});

test('CI-FE-42.06 — Every advisorId in dimensions and sub-criteria maps 1:1 to ADVISORS specialists', () => {
  const advisorIds = new Set(ADVISORS.map(a => a.id));
  for (const dim of JURY_RUBRIC_DIMENSIONS) {
    assert.ok(advisorIds.has(dim.advisorId), `Unknown advisorId ${dim.advisorId} on ${dim.id}`);
  }
  for (const sub of JURY_SUB_CRITERIA) {
    assert.ok(advisorIds.has(sub.advisorId), `Unknown advisorId ${sub.advisorId} on ${sub.id}`);
  }
});

test('CI-FE-42.07 — Five award tiers cover contiguous 0..100 thresholds aligned with cross-stack contract', () => {
  assert.deepEqual(
    [...JURY_AWARD_TIER_IDS],
    [
      'national_first_contender',
      'national_first_ready',
      'national_second',
      'national_third',
      'needs_remediation',
    ],
  );
  assert.deepEqual(
    JURY_AWARD_TIERS.map(t => [t.id, t.label, t.minScore]),
    [
      ['national_first_contender', '国一冲冠基准', 92],
      ['national_first_ready', '国一稳健区间', 85],
      ['national_second', '国二竞争力区间', 75],
      ['national_third', '国三达标区间', 60],
      ['needs_remediation', '待整改补强', 0],
    ],
  );
});

test('CI-FE-42.08 — Three One-Vote Veto rule codes lock exact cross-stack identifiers', () => {
  assert.deepEqual(
    [...JURY_VETO_RULE_CODES],
    ['blind_review_leak', 'main_volume_page_overflow', 'severe_method_fabrication'],
  );
});

test('CI-FE-42.09 — 10-slide ROADSHOW_SLIDE_RUBRIC_MAP aligns 1:1 with ROADSHOW_STAGE_BLUEPRINTS and sums to 100', () => {
  assert.equal(ROADSHOW_SLIDE_RUBRIC_MAP.length, ROADSHOW_SLIDE_COUNT);
  const totalSlidePoints = ROADSHOW_SLIDE_RUBRIC_MAP.reduce((s, m) => s + m.slideRubricPoints, 0);
  assert.equal(totalSlidePoints, 100);

  ROADSHOW_SLIDE_RUBRIC_MAP.forEach((m, idx) => {
    assert.equal(m.slideIndex, idx + 1);
    assert.equal(m.stageId, ROADSHOW_STAGE_BLUEPRINTS[idx].stageId);
    assert.equal(m.stageLabel, ROADSHOW_STAGE_BLUEPRINTS[idx].stageLabel);
  });

  for (const dim of JURY_RUBRIC_DIMENSIONS) {
    const dimSlideSum = ROADSHOW_SLIDE_RUBRIC_MAP
      .filter(m => m.dimensionId === dim.id)
      .reduce((acc, m) => acc + m.slideRubricPoints, 0);
    assert.equal(dimSlideSum, dim.maxPoints, `Roadshow points for ${dim.id} must sum to ${dim.maxPoints}`);
  }
});

test('CI-FE-42.10 — resolveRoadshowSlideRubric resolves numeric indices, out-of-range bounds, and stageId strings', () => {
  assert.equal(resolveRoadshowSlideRubric(0).slideIndex, 1);
  assert.equal(resolveRoadshowSlideRubric(9).slideIndex, 10);
  assert.equal(resolveRoadshowSlideRubric(-5).slideIndex, 1);
  assert.equal(resolveRoadshowSlideRubric(99).slideIndex, 10);
  for (const bp of ROADSHOW_STAGE_BLUEPRINTS) {
    const mapped = resolveRoadshowSlideRubric(bp.stageId);
    assert.equal(mapped.stageId, bp.stageId);
  }
});

test('CI-FE-42.11 — Flagship Pack #1 (城市社区助餐服务) reaches >= 92 国一冲冠基准 with zero vetoes', async () => {
  const pack = await getFlagshipPack(0);
  const res = scoreNationalJuryRubric(pack.report, pack.questionnaire);
  assert.ok(res.totalScore >= 92, `Expected >= 92, got ${res.totalScore}`);
  assert.equal(res.tierId, 'national_first_contender');
  assert.equal(res.tierLabel, '国一冲冠基准');
  assert.equal(res.vetoTriggered, false);
  assert.equal(res.firstPrizeReady, true);
  assert.equal(res.gapToFirstPrize, 0);
});

test('CI-FE-42.12 — Flagship Pack #2 (大学生使用 AI 学习工具) reaches >= 92 国一冲冠基准 with zero vetoes', async () => {
  const pack = await getFlagshipPack(1);
  const res = scoreNationalJuryRubric(pack.report, pack.questionnaire);
  assert.ok(res.totalScore >= 92, `Expected >= 92, got ${res.totalScore}`);
  assert.equal(res.tierId, 'national_first_contender');
  assert.equal(res.vetoTriggered, false);
  assert.equal(res.firstPrizeReady, true);
});

test('CI-FE-42.13 — Flagship Pack #3 (杭州宋韵非遗文旅街区) reaches >= 92 国一冲冠基准 with zero vetoes', async () => {
  const pack = await getFlagshipPack(2);
  const res = scoreNationalJuryRubric(pack.report, pack.questionnaire);
  assert.ok(res.totalScore >= 92, `Expected >= 92, got ${res.totalScore}`);
  assert.equal(res.tierId, 'national_first_contender');
  assert.equal(res.vetoTriggered, false);
  assert.equal(res.firstPrizeReady, true);
});

test('CI-FE-42.14 — Flagship Pack #4 (县域即时零售闪电仓) reaches >= 92 国一冲冠基准 with zero vetoes', async () => {
  const pack = await getFlagshipPack(3);
  const res = scoreNationalJuryRubric(pack.report, pack.questionnaire);
  assert.ok(res.totalScore >= 92, `Expected >= 92, got ${res.totalScore}`);
  assert.equal(res.tierId, 'national_first_contender');
  assert.equal(res.vetoTriggered, false);
  assert.equal(res.firstPrizeReady, true);
});

test('CI-FE-42.15 — Blank starter createEditorContent() scores < 60 (needs_remediation) and outputs 5 gap prescriptions', () => {
  const starter = createEditorContent();
  const res = scoreNationalJuryRubric(starter);
  assert.ok(res.totalScore < 60, `Starter draft must score < 60, got ${res.totalScore}`);
  assert.equal(res.tierId, 'needs_remediation');
  assert.equal(res.tierLabel, '待整改补强');
  assert.equal(res.firstPrizeReady, false);
  assert.ok(res.gapToFirstPrize > 30);
  assert.equal(res.topPrescriptions.length, 5);
});

test('CI-FE-42.16 — Top-5 prescriptions are strictly ordered by isVetoFix, leverageRate desc, and potentialGain desc', () => {
  const starter = createEditorContent();
  const res = scoreNationalJuryRubric(starter);
  res.topPrescriptions.forEach((rx, idx) => {
    assert.equal(rx.rank, idx + 1);
    if (idx > 0) {
      const prev = res.topPrescriptions[idx - 1];
      if (prev.isVetoFix === rx.isVetoFix) {
        assert.ok(
          prev.leverageRate >= rx.leverageRate,
          `Expected leverageRate ${prev.leverageRate} >= ${rx.leverageRate}`,
        );
        assert.ok(
          prev.potentialGain >= rx.potentialGain,
          `Expected potentialGain ${prev.potentialGain} >= ${rx.potentialGain}`,
        );
      } else {
        assert.equal(prev.isVetoFix, true);
      }
    }
  });
});

test('CI-FE-42.17 — One-Vote Veto #1 (blind_review_leak) caps totalScore <= 59, preserves rawTotalScore, and ranks veto fix #1', async () => {
  const pack = await getFlagshipPack(0);
  const leaked = structuredClone(pack.report);
  leaked.report[1].body += '\n参赛院校：浙江工商大学统计与数学学院；指导教师：陈志远；联系邮箱：chenzy@zjgsu.edu.cn。';

  const res = scoreNationalJuryRubric(leaked, pack.questionnaire);
  assert.equal(res.vetoTriggered, true);
  assert.ok(res.vetoFlags.some(v => v.code === 'blind_review_leak'));
  assert.ok(res.rawTotalScore >= 92, `rawTotalScore must preserve underlying quality (${res.rawTotalScore})`);
  assert.ok(res.totalScore <= 59.0, `Veto must cap totalScore <= 59.0, got ${res.totalScore}`);
  assert.equal(res.tierId, 'needs_remediation');
  assert.equal(res.firstPrizeReady, false);
  assert.equal(res.topPrescriptions[0].id, 'veto_blind_review_leak');
  assert.equal(res.topPrescriptions[0].isVetoFix, true);
});

test('CI-FE-42.18 — Blind-review false-positive immunity on competition name, generic policy targets, and redacted markers', async () => {
  const pack = await getFlagshipPack(0);
  const clean = structuredClone(pack.report);
  clean.report[1].body +=
    '\n本研究对标全国大学生市场调查与分析大赛规范，面向普通高校教务处提出建议（指导教师：参赛调研团队；学号：匿名脱敏）。';

  const res = scoreNationalJuryRubric(clean, pack.questionnaire);
  assert.equal(res.vetoTriggered, false, `Unexpected vetoFlags: ${JSON.stringify(res.vetoFlags)}`);
});

test('CI-FE-42.19 — Custom identityTerms option detects caller-specified team or organization names', async () => {
  const pack = await getFlagshipPack(0);
  const customLeak = structuredClone(pack.report);
  customLeak.slides[0].notes += '\n内部项目组代号：星海数智课题组';

  const res = scoreNationalJuryRubric(customLeak, pack.questionnaire, {
    identityTerms: ['星海数智课题组'],
  });
  assert.equal(res.vetoTriggered, true);
  assert.ok(res.vetoFlags.some(v => v.code === 'blind_review_leak'));
});

test('CI-FE-42.20 — One-Vote Veto #2 (main_volume_page_overflow) triggers when main-body sections exceed 65 pages', async () => {
  const pack = await getFlagshipPack(0);
  const bloated = structuredClone(pack.report);
  const fillerParagraph = `${'受访居民在社区助餐网点排队等待、营养配比与数字结算环节呈现显著群体差异。'.repeat(120)}\n`;
  for (let i = 0; i < 16; i++) {
    bloated.report.splice(bloated.report.length - 1, 0, {
      id: `sec-overflow-extra-${i}`,
      title: `补充专题分析第 ${i + 1} 节`,
      body: fillerParagraph,
      source: '',
    });
  }

  const res = scoreNationalJuryRubric(bloated, pack.questionnaire);
  assert.equal(res.vetoTriggered, true);
  assert.ok(res.vetoFlags.some(v => v.code === 'main_volume_page_overflow'));
  assert.ok(res.totalScore <= 59.0);
  assert.equal(res.tierId, 'needs_remediation');
  assert.equal(res.topPrescriptions[0].id, 'veto_main_volume_page_overflow');
  assert.equal(res.topPrescriptions[0].blueprintNode, 'appendix.questionnaire');
});

test('CI-FE-42.21 — Standalone 附录 sections never inflate main-volume page count or trigger main_volume_page_overflow', async () => {
  const pack = await getFlagshipPack(0);
  const withHugeAppendix = structuredClone(pack.report);
  for (let i = 0; i < 12; i++) {
    withHugeAppendix.report.push({
      id: `sec-app-large-${i}`,
      title: `附录 ${i + 1} 补充原始编码与清洗核验详表`,
      body: '题项编码核验明细与缺失值规则对账记录。'.repeat(450),
      source: '',
    });
  }

  const res = scoreNationalJuryRubric(withHugeAppendix, pack.questionnaire);
  assert.equal(
    res.vetoFlags.some(v => v.code === 'main_volume_page_overflow'),
    false,
    'Appendix sections must not count toward the 65-page main-volume limit',
  );
});

test('CI-FE-42.22 — One-Vote Veto #3A (severe_method_fabrication) catches undisclosed simulated ResultSnapshot', async () => {
  const pack = await getFlagshipPack(0);
  const disguised = structuredClone(pack.report);
  disguised.title = '数字社区便民服务居民满意度调查报告';
  disguised.subtitle = '基于多阶段入户抽样的实地调查研究';
  disguised.report = disguised.report.map(sec => ({
    ...sec,
    title: sec.title.replace(/模拟|合成/gu, '实证'),
    body: sec.body.replace(/模拟数据|合成数据|教学模拟|模拟/gu, '实地样本'),
    source: sec.source.replace(/模拟数据|合成数据|教学模拟|模拟/gu, '实地样本'),
    blocks: sec.blocks?.map(blk => ({
      ...blk,
      ...(typeof blk.title === 'string'
        ? { title: blk.title.replace(/模拟|合成/gu, '实证') }
        : {}),
      ...(typeof blk.text === 'string'
        ? { text: blk.text.replace(/模拟数据|合成数据|教学模拟|模拟/gu, '实地样本') }
        : {}),
    })),
  }));

  if (disguised.quality) {
    disguised.quality.results = disguised.quality.results.map(r => ({
      ...r,
      classification: 'simulated',
    }));
  }

  const res = scoreNationalJuryRubric(disguised, pack.questionnaire);
  assert.equal(res.vetoTriggered, true);
  assert.ok(res.vetoFlags.some(v => v.code === 'severe_method_fabrication'));
  assert.ok(res.totalScore <= 59.0);
});

test('CI-FE-42.23 — One-Vote Veto #3B catches AI respondent fabrication while exempting negated compliance statements', async () => {
  const pack = await getFlagshipPack(0);
  const bad = structuredClone(pack.report);
  bad.report[2].body += '\n由于实地入户受限，本团队调用生成式工具模拟受访者问卷答卷共 500 份。';
  const badRes = scoreNationalJuryRubric(bad, pack.questionnaire);
  assert.ok(badRes.vetoFlags.some(v => v.code === 'severe_method_fabrication'));

  const negated = structuredClone(pack.report);
  negated.report[2].body += '\n质量控制声明：本研究严禁使用生成式工具虚构受访者样本或伪造问卷答卷。';
  const cleanRes = scoreNationalJuryRubric(negated, pack.questionnaire);
  assert.equal(cleanRes.vetoFlags.some(v => v.code === 'severe_method_fabrication'), false);
});

test('CI-FE-42.24 — One-Vote Veto #3C catches impossible α = 1.00 / R² = 1.000 metrics while exempting negated cautions', async () => {
  const pack = await getFlagshipPack(0);
  const impossible = structuredClone(pack.report);
  impossible.report[3].body += '\n信度检验显示总量表 Cronbach α = 1.000，主回归模型 R² = 1.000。';
  const badRes = scoreNationalJuryRubric(impossible, pack.questionnaire);
  assert.ok(badRes.vetoFlags.some(v => v.code === 'severe_method_fabrication'));

  const negated = structuredClone(pack.report);
  negated.report[3].body += '\n核验结果显示各子量表均未出现信度系数 = 1.00 或 R² = 1.000 等异常退化情形。';
  const cleanRes = scoreNationalJuryRubric(negated, pack.questionnaire);
  assert.equal(cleanRes.vetoFlags.some(v => v.code === 'severe_method_fabrication'), false);
});

test('CI-FE-42.25 — Compound multi-veto draft records all 3 vetoFlags and prioritizes severe_method_fabrication #1', async () => {
  const pack = await getFlagshipPack(0);
  const compound = structuredClone(pack.report);
  compound.report[1].body += '\n指导教师：王建国（北京大学）；本团队通过人工智能生成调查样本 600 份。';

  const res = scoreNationalJuryRubric(compound, pack.questionnaire, { mainPageLimit: 5 });
  assert.equal(res.vetoFlags.length, 3);
  assert.deepEqual(
    res.vetoFlags.map(v => v.code),
    ['blind_review_leak', 'main_volume_page_overflow', 'severe_method_fabrication'],
  );
  assert.equal(res.topPrescriptions[0].id, 'veto_severe_method_fabrication');
  assert.equal(res.topPrescriptions[0].isVetoFix, true);
  assert.equal(res.topPrescriptions[1].isVetoFix, true);
  assert.equal(res.topPrescriptions[2].isVetoFix, true);
});

test('CI-FE-42.26 — Monotonic score progression from starter (< 60) -> partial draft -> flagship contender (>= 92)', async () => {
  const starterScore = scoreNationalJuryRubric(createEditorContent()).totalScore;

  const pack = await getFlagshipPack(0);
  const trimmed = structuredClone(pack.report);
  // Strip references, findings, and half of body sections to simulate a mid-stage draft
  trimmed.references = [];
  if (trimmed.quality) trimmed.quality.findings = [];
  trimmed.report = trimmed.report.slice(0, 4);
  const midScore = scoreNationalJuryRubric(trimmed).totalScore;

  const flagshipScore = scoreNationalJuryRubric(pack.report, pack.questionnaire).totalScore;

  assert.ok(starterScore < midScore, `Expected starter (${starterScore}) < mid (${midScore})`);
  assert.ok(midScore < flagshipScore, `Expected mid (${midScore}) < flagship (${flagshipScore})`);
  assert.ok(flagshipScore >= 92);
});

test('CI-FE-42.27 — Stripping inline bold anchors from abstract deducts fc_gold_abstract points and surfaces guidance', async () => {
  const pack = await getFlagshipPack(0);
  const withBold = scoreNationalJuryRubric(pack.report, pack.questionnaire);

  const noBoldDraft = structuredClone(pack.report);
  const absSec = noBoldDraft.report.find(s => reportPart(s.title) === 'abstract');
  assert.ok(absSec, 'Flagship pack must have an abstract section');
  absSec.body = absSec.body.replace(/\*\*([^*]+)\*\*/gu, '$1');

  const withoutBold = scoreNationalJuryRubric(noBoldDraft, pack.questionnaire);
  const fmtWith = withBold.dimensions.find(d => d.id === 'formatting_and_compliance');
  const fmtWithout = withoutBold.dimensions.find(d => d.id === 'formatting_and_compliance');
  assert.ok(fmtWith.score > fmtWithout.score, 'Stripping bold scan anchors must reduce formatting_and_compliance score');
  assert.ok(
    withoutBold.topPrescriptions.some(p => p.id === 'fc_gold_abstract'),
    'fc_gold_abstract prescription must surface when bold anchors are missing',
  );
});

test('CI-FE-42.28 — Supplying a rich Questionnaire (>= 8 questions) maintains/improves sq_instrument_pilot cleanly', async () => {
  const pack = await getFlagshipPack(0);
  const partialDraft = structuredClone(pack.report);
  const pilotSec = partialDraft.report.find(s => /预调查/u.test(s.title));
  if (pilotSec) pilotSec.body = '本研究开展了小规模预测试。';

  const scoreWithoutQ = scoreNationalJuryRubric(partialDraft, null);
  const scoreWithQ = scoreNationalJuryRubric(partialDraft, pack.questionnaire);
  const dimWithout = scoreWithoutQ.dimensions.find(d => d.id === 'sampling_and_qc').score;
  const dimWith = scoreWithQ.dimensions.find(d => d.id === 'sampling_and_qc').score;
  assert.ok(dimWith >= dimWithout, `Expected score with questionnaire (${dimWith}) >= without (${dimWithout})`);
});

test('CI-FE-42.29 — Post-split 100/100 report still emits >= 3 Grand-Finals oral rehearsal polish prescriptions', async () => {
  const pack = await getFlagshipPack(0);
  const split = splitReportMainAndAppendixVolumes(pack.report, pack.questionnaire);
  assert.equal(split.juryRubric.totalScore, 100);
  assert.ok(
    split.juryRubric.topPrescriptions.length >= 3 && split.juryRubric.topPrescriptions.length <= 5,
    `Expected 3..5 polish prescriptions on 100/100 split volume, got ${split.juryRubric.topPrescriptions.length}`,
  );
  for (const rx of split.juryRubric.topPrescriptions) {
    if (rx.blueprintNode) {
      assert.equal(blueprintNode(rx.blueprintNode).id, rx.blueprintNode);
    }
  }
});

test('CI-FE-42.30 — scoreNationalJuryRubricFromBenchmark handles both null and live BenchmarkResult for Advisors fallback', async () => {
  const nullRes = scoreNationalJuryRubricFromBenchmark(null);
  assert.equal(nullRes.schema, NATIONAL_JURY_RUBRIC_SCHEMA);
  assert.equal(nullRes.totalScore, 0);
  assert.equal(nullRes.tierId, 'needs_remediation');
  assert.equal(nullRes.topPrescriptions.length, 5);

  const pack = await getFlagshipPack(0);
  const bm = benchmarkReport(pack.report);
  const bmRes = scoreNationalJuryRubricFromBenchmark(bm);
  assert.ok(bmRes.totalScore >= 92);
  assert.equal(bmRes.tierId, 'national_first_contender');
  assert.ok(bmRes.topPrescriptions.length >= 3);
});

test('CI-FE-42.31 — Every prescription consultPrompt names the specialist advisor in Chinese with zero banned tokens', async () => {
  const starterRes = scoreNationalJuryRubric(createEditorContent());
  const pack = await getFlagshipPack(0);
  const flagshipRes = scoreNationalJuryRubric(pack.report, pack.questionnaire);

  for (const rx of [...starterRes.topPrescriptions, ...flagshipRes.topPrescriptions]) {
    assert.ok(rx.consultPrompt.length >= 30, `consultPrompt too short on ${rx.id}`);
    assert.match(rx.consultPrompt, /顾问”视角/u);
    assert.equal(FORBIDDEN_BRACKETS_RE.test(rx.consultPrompt), false);
    assert.equal(HEX_COLOR_RE.test(rx.consultPrompt), false);
    assert.equal(QA_SLASH_RE.test(rx.consultPrompt), false);
    assert.equal(P_ZERO_ROUNDING_RE.test(rx.consultPrompt), false);
  }
});

test('CI-FE-42.32 — Determinism & immutability: repeated calls return deepEqual output and never mutate inputs', async () => {
  const pack = await getFlagshipPack(0);
  const contentCopy = structuredClone(pack.report);
  const qCopy = structuredClone(pack.questionnaire);
  const beforeContentJson = JSON.stringify(contentCopy);
  const beforeQJson = JSON.stringify(qCopy);

  const run1 = scoreNationalJuryRubric(contentCopy, qCopy);
  const run2 = scoreNationalJuryRubric(contentCopy, qCopy);

  assert.deepEqual(run1, run2);
  assert.equal(JSON.stringify(contentCopy), beforeContentJson);
  assert.equal(JSON.stringify(qCopy), beforeQJson);
});

test('CI-FE-42.33 — splitReportMainAndAppendixVolumes & evaluateSubmissionBundleReadiness expose juryRubric & juryScore', async () => {
  const pack = await getFlagshipPack(0);
  const readiness = evaluateSubmissionBundleReadiness(pack.report, pack.questionnaire);
  assert.equal(readiness.ready, true);
  assert.ok(readiness.juryScore >= 92);
  assert.equal(readiness.juryTierLabel, '国一冲冠基准');
  assert.equal(readiness.juryRubric.schema, NATIONAL_JURY_RUBRIC_SCHEMA);
});

test('CI-FE-42.34 — splitReportMainAndAppendixVolumes automatically cures pre-split blind_review_leak and page_overflow vetoes', async () => {
  const pack = await getFlagshipPack(0);
  const raw = structuredClone(pack.report);
  raw.report[1].body += '\n（参赛院校：浙江工商大学统计与数学学院；指导教师：张明远）';
  for (let i = 0; i < 14; i++) {
    raw.report.splice(raw.report.length - 1, 0, {
      id: `sec-pre-overflow-${i}`,
      title: `补充调查附表与访谈分节 ${i + 1}`,
      body: `${'补充调查交叉统计详表与社区居民长访谈记录摘编。'.repeat(115)}\n`,
      source: '',
    });
  }

  const preRes = scoreNationalJuryRubric(raw, pack.questionnaire);
  assert.equal(preRes.vetoTriggered, true);
  assert.ok(preRes.vetoFlags.some(v => v.code === 'blind_review_leak'));
  assert.ok(preRes.vetoFlags.some(v => v.code === 'main_volume_page_overflow'));

  const split = splitReportMainAndAppendixVolumes(raw, pack.questionnaire);
  assert.equal(split.juryRubric.vetoTriggered, false, `Post-split vetoes must be 0: ${JSON.stringify(split.juryRubric.vetoFlags)}`);
  assert.ok(split.juryRubric.totalScore >= 92);
});

test('CI-FE-42.35 — buildDefenseHandcardMarkdown renders Section 六 with 5 dimension scores and ranked prescriptions', async () => {
  const pack = await getFlagshipPack(0);
  const split = splitReportMainAndAppendixVolumes(pack.report, pack.questionnaire);

  const mdExplicit = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
    juryRubric: split.juryRubric,
  });
  const mdImplicit = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
  });

  for (const md of [mdExplicit, mdImplicit]) {
    assert.ok(md.includes('## 六、第十七届国赛 100 分制五维仿真评分与冲奖提升处方'));
    assert.ok(md.includes('### 冲一等优先补强与问辩加固处方（按提分杠杆率降序）'));
    for (const dim of JURY_RUBRIC_DIMENSIONS) {
      assert.ok(md.includes(dim.title), `Handcard Section 六 must include ${dim.title}`);
    }
    assert.equal(FORBIDDEN_BRACKETS_RE.test(md), false);
    assert.equal(HEX_COLOR_RE.test(md), false);
  }
});

test('CI-FE-42.36 — buildCompetitionSubmissionZip embeds manifest.juryRubric and Section 六 handcard with matching SHA-256', async () => {
  const pack = await getFlagshipPack(0);
  const bundle = await buildCompetitionSubmissionZip(pack.report, {
    questionnaire: pack.questionnaire,
    renderSvg: renderSvgToPng,
  });

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  const manifestText = await archive.file(SUBMISSION_BUNDLE_FILES.manifestJson).async('string');
  const parsedManifest = JSON.parse(manifestText);

  assert.equal(parsedManifest.schema, SUBMISSION_MANIFEST_SCHEMA);
  assert.equal(parsedManifest.juryRubric.schema, NATIONAL_JURY_RUBRIC_SCHEMA);
  assert.ok(parsedManifest.juryRubric.totalScore >= 92);
  assert.equal(parsedManifest.juryRubric.tierId, 'national_first_contender');

  const handcardBytes = await archive.file(SUBMISSION_BUNDLE_FILES.defenseHandcardMd).async('uint8array');
  const handcardEntryMeta = parsedManifest.files.find(
    f => f.filename === SUBMISSION_BUNDLE_FILES.defenseHandcardMd,
  );
  assert.equal(sha256Node(handcardBytes), handcardEntryMeta.sha256);

  const handcardText = new TextDecoder().decode(handcardBytes);
  assert.ok(handcardText.includes('## 六、第十七届国赛 100 分制五维仿真评分与冲奖提升处方'));
});

test('CI-FE-42.37 — Zero eager bundle impact: /agent and /workspace static value closures never reach rubric or bundle modules', () => {
  const agentClosure = collectStaticValueClosure('app/agent/page.tsx');
  const workspaceClosure = collectStaticValueClosure('app/workspace/page.tsx');

  for (const target of ['lib/national-jury-rubric-scorer.ts', 'lib/competition-submission-bundle.ts']) {
    assert.equal(
      agentClosure.includes(target),
      false,
      `/agent first-load closure must not statically import ${target}`,
    );
    assert.equal(
      workspaceClosure.includes(target),
      false,
      `/workspace first-load closure must not statically import ${target}`,
    );
  }
});

test('CI-FE-42.38 — Downstream UI consumers load national-jury-rubric-scorer lazily via dynamic import() with zero static value edge', () => {
  const benchmarkClosure = collectStaticValueClosure('components/editors/BenchmarkPanel.tsx');
  const advisorsClosure = collectStaticValueClosure('components/agent/Advisors.tsx');
  assert.equal(benchmarkClosure.includes('lib/national-jury-rubric-scorer.ts'), false);
  assert.equal(advisorsClosure.includes('lib/national-jury-rubric-scorer.ts'), false);

  const benchmarkSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'editors', 'BenchmarkPanel.tsx'),
    'utf8',
  );
  const advisorsSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components', 'agent', 'Advisors.tsx'),
    'utf8',
  );
  assert.match(benchmarkSrc, /import\(['"]@\/lib\/national-jury-rubric-scorer['"]\)/u);
  assert.match(advisorsSrc, /import\(['"]@\/lib\/national-jury-rubric-scorer['"]\)/u);
});

test('CI-FE-42.39 — Academic prose & de-tech hygiene across rubric specs, prescriptions, and runtime outputs', async () => {
  const pack = await getFlagshipPack(0);
  const res = scoreNationalJuryRubric(pack.report, pack.questionnaire);
  const starterRes = scoreNationalJuryRubric(createEditorContent());

  const proseCorpus = [
    res.headline,
    res.tierLabel,
    res.tierSummary,
    starterRes.headline,
    ...JURY_RUBRIC_DIMENSIONS.flatMap(d => [d.title, d.shortLabel, d.description]),
    ...JURY_SUB_CRITERIA.flatMap(s => [s.label, s.prescriptionTitle, s.prescriptionAction]),
    ...ROADSHOW_SLIDE_RUBRIC_MAP.map(m => m.badgeLabel),
    ...starterRes.topPrescriptions.flatMap(p => [p.title, p.gapDetail, p.action, p.consultPrompt]),
  ].join('\n');

  assert.equal(FORBIDDEN_BRACKETS_RE.test(proseCorpus), false, 'Zero forbidden CJK brackets');
  assert.equal(HEX_COLOR_RE.test(proseCorpus), false, 'Zero raw hex color literals');
  assert.equal(QA_SLASH_RE.test(proseCorpus), false, 'Zero Q/A slash shorthand');
  assert.equal(P_ZERO_ROUNDING_RE.test(proseCorpus), false, 'Zero p=0.000 rounding');
});

test('CI-FE-42.40 — CI-FE-42 guard self-hygiene: pure LF line endings, zero .only/.skip traps, zero hex literals, and >= 52 tests', () => {
  for (const p of [SCORER_TS_PATH, BUNDLE_TS_PATH, BRIEF_TS_PATH, REHEARSAL_TS_PATH, __filename]) {
    const raw = fs.readFileSync(p, 'utf8');
    assert.equal(raw.includes('\r\n'), false, `${path.basename(p)} must use pure LF line endings`);
  }

  const selfRaw = fs.readFileSync(__filename, 'utf8');
  assert.equal(/\btest\.(?:only|skip)\s*\(/u.test(selfRaw), false, 'Zero .only or .skip focus traps');
  assert.equal(HEX_COLOR_RE.test(selfRaw), false, 'Zero raw hex color literals in test file');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(selfRaw), false, 'Zero forbidden CJK brackets in test file');

  const testBlocks = [...selfRaw.matchAll(/^test\s*\(/gmu)];
  assert.ok(testBlocks.length >= 52, `Expected >= 52 test(...) blocks, found ${testBlocks.length}`);
  assert.equal(testBlocks.length, 54);

  // Also ensure sectionProseText is cleanly exercised so no unused import exists
  assert.equal(typeof sectionProseText({ id: 's', title: 't', body: 'ok', source: '' }), 'string');
});

// ============================================================================
// Wave 42 Cross-Module Precision Guards (CI-FE-42.41 .. CI-FE-42.54)
// ============================================================================

const BANNED_TECH_JARGON_RE = new RegExp(
  [
    glue('\u5927', '\u6a21\u578b'),
    glue('\u63d0', '\u793a\u8bcd'),
    `\\b${glue('Pro', 'mpt')}s?\\b`,
    glue('\u6c99', '\u76d2'),
    glue('\u7b97', '\u5b50'),
    glue('\u515c', '\u5e95'),
    `\\b${glue('Re', 'Act')}\\b`,
    `\\b${glue('DA', 'G')}\\b`,
    `\\b${glue('Ben', 'to')}\\b`,
    `\\b${glue('BY', 'OK')}\\b`,
  ].join('|'),
  'iu',
);

test('CI-FE-42.41 — All 4 flagship packs simultaneously pass >= 92 rubric score, formal n > 600 brief boundary, empirical segments, and 10/10 script integrity', async () => {
  const expectedFormalNs = [621, 628, 625, 633];
  for (let i = 0; i < 4; i += 1) {
    const pack = await getFlagshipPack(i);
    const split = splitReportMainAndAppendixVolumes(pack.report, pack.design?.questionnaire);
    assert.ok(split.juryRubric.totalScore >= JURY_FIRST_PRIZE_BENCHMARK);
    assert.equal(split.juryRubric.vetoTriggered, false);
    assert.ok(split.executiveBrief.sampleBoundary.includes(`有效样本 n = ${expectedFormalNs[i]}`));
    assert.equal(split.executiveBrief.sampleBoundary.includes('n = 48'), false);
    assert.equal(
      split.executiveBrief.targetSegments.some(s => s.segmentName === '技术接受模型'),
      false,
    );
    assert.equal(split.defenseRehearsal.pacingSummary.comfortSlideCount, 10);
    assert.equal(split.defenseRehearsal.scriptIntegrity.passed, true);
  }
});

test('CI-FE-42.42 — Draft with pilot n = 48 + formal n = 680 preserves formal n = 680 across executiveBrief and defenseRehearsal without false veto', () => {
  const draft = createEditorContent();
  draft.title = '社区健康驿站服务体验与持续参与意愿实证调查';
  draft.report = [
    {
      id: 'sec-1',
      title: '一、预调查与正式抽样方案',
      body: '先期开展预调查小样本测试 n = 48 份检验题项区分度；正式调查采用多阶段分层抽样，经四阶清洗后获得正式有效总样本 n = 680 份（设计效应 Deff = 1.24）。',
      source: '',
    },
    {
      id: 'sec-2',
      title: '二、实证分群与回归分析',
      body: '融合“技术接受模型”理论视角，经聚类识别出第 1 类（高频慢病刚需组）、第 2 类（时段敏感观望组）与第 3 类（预防保健潜客组）。',
      source: '',
    },
  ];

  const split = splitReportMainAndAppendixVolumes(draft);
  assert.equal(extractFormalSampleSize(draft), 680);
  assert.ok(split.executiveBrief.sampleBoundary.includes('有效样本 n = 680'));
  assert.deepEqual(
    split.executiveBrief.targetSegments.map(s => s.segmentName),
    ['高频慢病刚需组', '时段敏感观望组', '预防保健潜客组'],
  );
  assert.equal(split.juryRubric.vetoTriggered, false);
  const chain1 = split.defenseRehearsal.crossExamChains.find(c => c.id === 'sampling_frame_bias');
  assert.ok(chain1.evidenceAnchoredRebuttal.includes('n = 680'));
});

test('CI-FE-42.43 — Standalone appendix-mixed-methods-triangulation never triggers main_volume_page_overflow veto and marks appendixSectionPresent', async () => {
  const pack = await getFlagshipPack(0);
  const draft = structuredClone(pack.report);
  draft.report.push({
    id: MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    title: MIXED_TRIANGULATION_APPENDIX_TITLE,
    body: '半结构化深访主轴编码 A1–A4（双人编码 κ = 0.86）与正式量表潜变量构念及多元回归显著路径 1:1 强收敛互证。\n'.repeat(
      45,
    ),
    source: '混合方法互证台账',
  });

  const rubric = scoreNationalJuryRubric(draft, pack.design?.questionnaire);
  assert.equal(rubric.vetoFlags.some(v => v.code === 'main_volume_page_overflow'), false);

  const split = splitReportMainAndAppendixVolumes(draft, pack.design?.questionnaire);
  assert.equal(split.triangulationCheck.appendixSectionPresent, true);
  assert.equal(split.triangulationCheck.routedToStandaloneAppendix, true);
  assert.equal(split.triangulationCheck.passed, true);
});

test('CI-FE-42.44 — auditMixedMethodsTriangulationAppendix distinguishes decoupled orphan interviews from construct-mapped triangulation', () => {
  const decoupled = createEditorContent();
  decoupled.report = [
    {
      id: 'sec-qual-only',
      title: '二、半结构化深度访谈记录',
      body: '访谈对象提到周末门店排队时间偏长且停车位紧张，以上为现场原话整理。',
      source: '',
    },
  ];
  const badCheck = auditMixedMethodsTriangulationAppendix(decoupled);
  assert.equal(badCheck.decoupledWarning, true);
  assert.equal(badCheck.passed, false);

  const linked = structuredClone(decoupled);
  linked.report[0].body +=
    '上述主轴编码范畴 A1 直接映射至正式量表“等候时间感知”构念（双人编码一致性 κ = 0.83），并与多元回归显著路径收敛互证。';
  const goodCheck = auditMixedMethodsTriangulationAppendix(linked);
  assert.equal(goodCheck.decoupledWarning, false);
  assert.equal(goodCheck.cohensKappaReported, true);
  assert.equal(goodCheck.passed, true);
});

test('CI-FE-42.45 — ROADSHOW_SLIDE_RUBRIC_MAP aligns 1:1 with defenseRehearsal.slideTimings stage IDs, 600s budget, and 10/10 scriptIntegrity checks', async () => {
  const pack = await getFlagshipPack(1);
  const reh = buildDefenseRehearsalPack(pack.report, pack.design?.questionnaire);
  assert.equal(reh.slideTimings.length, ROADSHOW_SLIDE_COUNT);
  assert.equal(reh.scriptIntegrity.slideChecks.length, ROADSHOW_SLIDE_COUNT);

  const totalSec = reh.slideTimings.reduce((acc, s) => acc + s.allocatedSeconds, 0);
  assert.equal(totalSec, 600);

  for (let i = 0; i < ROADSHOW_SLIDE_COUNT; i += 1) {
    const mapEntry = resolveRoadshowSlideRubric(i);
    assert.equal(reh.slideTimings[i].stageId, mapEntry.stageId);
    assert.equal(reh.slideTimings[i].allocatedSeconds, DEFENSE_STAGE_ALLOCATED_SECONDS[i]);
    assert.equal(reh.scriptIntegrity.slideChecks[i].passed, true);
  }
});

test('CI-FE-42.46 — buildDefenseHandcardMarkdown Section 六 & 七 stay free of pilot n = 48 confusion, theory segment leaks, and double closing parens', async () => {
  const pack = await getFlagshipPack(2);
  const split = splitReportMainAndAppendixVolumes(pack.report, pack.design?.questionnaire);
  const handcard = buildDefenseHandcardMarkdown({
    mainVolume: split.mainVolume,
    appendixVolume: split.appendixVolume,
    roadshowSlides: split.roadshowSlides,
    pageLedger: split.pageLedger,
    blindReview: split.blindReview,
    dataHonesty: split.dataHonesty,
    juryRubric: split.juryRubric,
    executiveBrief: split.executiveBrief,
  });

  assert.ok(handcard.includes('## 六、第十七届国赛 100 分制五维仿真评分与冲奖提升处方'));
  assert.ok(handcard.includes('## 七、致决策部门一页纸实证政策内参专报（政企转化与采纳应答摘要）'));
  assert.equal(handcard.includes('））'), false);
  assert.equal(FORBIDDEN_BRACKETS_RE.test(handcard), false);
});

test('CI-FE-42.47 — evaluateSubmissionBundleReadiness exposes synchronized juryRubric, executiveBrief, defenseRehearsal.scriptIntegrity, complianceLedger, and triangulationCheck', async () => {
  const pack = await getFlagshipPack(3);
  const ready = evaluateSubmissionBundleReadiness(pack.report, pack.design?.questionnaire);
  assert.equal(ready.ready, true);
  assert.ok(ready.juryScore >= JURY_FIRST_PRIZE_BENCHMARK);
  assert.ok(ready.executiveBrief.sampleBoundary.includes('有效样本 n = 633'));
  assert.equal(ready.defenseRehearsal.scriptIntegrity.passed, true);
  assert.equal(ready.complianceLedger.compliancePassed, true);
  assert.equal(ready.triangulationCheck.passed, true);
});

test('CI-FE-42.48 — buildCompetitionSubmissionZip with includeExecutivePolicyBrief: true seals 07_致决策部门一页纸实证政策内参专报.md cleanly', async () => {
  const bundle = await buildCompetitionSubmissionZip(createEditorContent(), {
    includeExecutivePolicyBrief: true,
  });
  assert.equal(bundle.manifest.compliant, true);
  assert.equal(bundle.manifest.files.length, 5);
  assert.ok(bundle.files.executivePolicyBriefMd);
  assert.equal(bundle.files.executivePolicyBriefMd.filename, EXECUTIVE_POLICY_BRIEF_FILENAME);

  const meta = bundle.manifest.files.find(f => f.slot === 'executive_policy_brief_md');
  assert.ok(meta);
  assert.equal(sha256Node(bundle.files.executivePolicyBriefMd.bytes), meta.sha256);
});

test('CI-FE-42.49 — Full 7-piece buildCompetitionSubmissionZip on Flagship Pack #1 preserves >= 92 rubric score and verifies all 7 SHA-256 digests', async () => {
  const pack = await getFlagshipPack(0);
  const bundle = await buildCompetitionSubmissionZip(pack.report, {
    questionnaire: pack.design?.questionnaire,
    includeDefenseRehearsalGuide: true,
    includeComplianceLedger: true,
    includeExecutivePolicyBrief: true,
    renderSvg: renderSvgToPng,
  });

  assert.equal(bundle.manifest.schema, SUBMISSION_MANIFEST_SCHEMA);
  assert.equal(bundle.manifest.compliant, true);
  assert.ok(bundle.manifest.juryRubric.totalScore >= JURY_FIRST_PRIZE_BENCHMARK);
  assert.equal(bundle.manifest.files.length, 7);

  const archive = await JSZip.loadAsync(bundle.zipBytes);
  for (const entry of bundle.manifest.files) {
    const bytes = await archive.file(entry.filename).async('uint8array');
    assert.equal(bytes.byteLength, entry.bytes);
    assert.equal(sha256Node(bytes), entry.sha256);
  }
  assert.ok(archive.file(DEFENSE_REHEARSAL_HANDCARD_FILENAME));
  assert.ok(archive.file(COMPLIANCE_LEDGER_FILENAME));
  assert.ok(archive.file(EXECUTIVE_POLICY_BRIEF_FILENAME));
});

test('CI-FE-42.50 — Pre-split identity leak triggers <= 59 veto while post-split cures veto and preserves formal n = 860 across brief and rehearsal', () => {
  const draft = createEditorContent();
  draft.title = '浙江工商大学社区商业便民服务满意度调查（指导教师：陈远航）';
  draft.report = [
    {
      id: 'sec-leak-n',
      title: '一、抽样与质控',
      body: '预调查试测 n = 42 份；正式调查由统计与数学学院回收正式有效样本 n = 860 份。',
      source: '',
    },
  ];

  const preRubric = scoreNationalJuryRubric(draft, null, { identityTerms: ['陈远航'] });
  assert.equal(preRubric.vetoTriggered, true);
  assert.ok(preRubric.totalScore <= 59);

  const split = splitReportMainAndAppendixVolumes(draft, null, { identityTerms: ['陈远航'] });
  assert.equal(split.juryRubric.vetoTriggered, false);
  assert.ok(split.executiveBrief.sampleBoundary.includes('有效样本 n = 860'));
  assert.equal(split.executiveBrief.markdown.includes('浙江工商大学'), false);
  assert.equal(split.executiveBrief.markdown.includes('陈远航'), false);
  assert.equal(split.defenseRehearsal.markdown.includes('浙江工商大学'), false);
});

test('CI-FE-42.51 — balanceChineseDelimiters & truncateAtClauseWithBalancedParens guarantee balanced parens across all rubric prescriptions and brief findings', async () => {
  const pack = await getFlagshipPack(0);
  const rubric = scoreNationalJuryRubric(pack.report, pack.design?.questionnaire);
  const brief = buildExecutivePolicyBrief(pack.report, pack.design?.questionnaire);

  for (const p of rubric.topPrescriptions) {
    const trunc = truncateAtClauseWithBalancedParens(p.action, 56);
    assert.equal((trunc.match(/（/gu) ?? []).length, (trunc.match(/）/gu) ?? []).length);
  }
  for (const f of brief.keyFindings) {
    assert.equal(
      f.boundaryNote,
      balanceChineseDelimiters(f.boundaryNote),
      'Every finding boundaryNote must already have balanced delimiters',
    );
  }
  assert.ok(SEGMENT_THEORY_BLACKLIST.every(item => isBlacklistedSegmentCandidate(item)));
});

test('CI-FE-42.52 — auditSingleOralScriptIntegrity & auditDeckOralScriptsIntegrity validate clean scripts across starter and flagship decks while catching defects', async () => {
  const starterDeck = buildDefenseRehearsalPack(createEditorContent());
  assert.equal(auditDeckOralScriptsIntegrity(starterDeck.slideTimings).passed, true);

  const badCheck = auditSingleOralScriptIntegrity(
    '本页汇报异质性分群（K-Means 轮廓系数 0.51。相关统计证据详见附表。相关统计证据详见附表。',
    6,
  );
  assert.equal(badCheck.passed, false);
  assert.equal(badCheck.balancedParentheses, false);
  assert.equal(badCheck.zeroDuplicateSentences, false);
});

test('CI-FE-42.53 — Static value closures of /agent, /workspace, and /preflight have zero eager edges to rubric, brief, rehearsal, compliance, or bundle modules', () => {
  for (const routeEntry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'app/preflight/page.tsx',
  ]) {
    const closure = collectStaticValueClosure(routeEntry);
    for (const heavyTarget of [
      'lib/national-jury-rubric-scorer.ts',
      'lib/executive-policy-brief.ts',
      'lib/defense-rehearsal-simulator.ts',
      'lib/blind-and-ai-compliance-ledger.ts',
      'lib/competition-submission-bundle.ts',
    ]) {
      assert.equal(
        closure.includes(heavyTarget),
        false,
        `${routeEntry} must never eagerly import ${heavyTarget}`,
      );
    }
  }
});

test('CI-FE-42.54 — Zero literal banned engineering jargon across rubric, brief, rehearsal, bundle sources, and CI-FE-42 test file', () => {
  for (const [label, filePath] of [
    ['national-jury-rubric-scorer.ts', SCORER_TS_PATH],
    ['executive-policy-brief.ts', BRIEF_TS_PATH],
    ['defense-rehearsal-simulator.ts', REHEARSAL_TS_PATH],
    ['competition-submission-bundle.ts', BUNDLE_TS_PATH],
    ['CI-FE-42', __filename],
  ]) {
    const raw = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      BANNED_TECH_JARGON_RE.test(raw),
      false,
      `${label} must contain zero literal banned engineering jargon`,
    );
  }
});
