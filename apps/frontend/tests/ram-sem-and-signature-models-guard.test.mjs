import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildSemDiagramResultSnapshot } from '../lib/diagram-figures.ts';
import {
  CONJOINT_PRICE_SLOPE_NONNEGATIVE_WARNING,
  DOMAIN_SIGNATURE_MODELS_SCHEMA,
  HURDLE_FIVE_SPEND_CATEGORIES,
  PSM_NONMONOTONIC_ROWS_FILTERED_WARNING,
  SHAPLEY_IPA_QUADRANT_LABELS,
  SIGNATURE_DESIGN_FAMILY_IDS,
  SIGNATURE_DESIGN_FAMILY_PRESETS,
  SIGNATURE_MODEL_IDS,
  SIGNATURE_MOTIF_IDS,
  SUBSIDY_MARGIN_DEFICIT_WARNING,
  analyzeConjointWtp,
  analyzeShapleyDerivedIpa,
  analyzeSubsidyBreakEven,
  analyzeTwoPartHurdleSpend,
  analyzeVanWestendorpPsm,
  buildConjointWtpResultSnapshot,
  buildQfdHouseOfQuality,
  buildQfdHouseOfQualityResultSnapshot,
  buildShapleyIpaResultSnapshot,
  buildSignatureModelResultSnapshot,
  buildSubsidyBreakEvenResultSnapshot,
  buildTwoPartHurdleResultSnapshot,
  buildVanWestendorpResultSnapshot,
  formatAcademicPValue,
  generateOrthogonalConjointCards,
  normalizeSignatureRgbColor,
  renderConjointWtpSvg,
  renderQfdHouseOfQualitySvg,
  renderShapleyDerivedIpaSvg,
  renderSubsidyBreakEvenSvg,
  renderTwoPartHurdleSpendSvg,
  renderVanWestendorpPsmSvg,
  splitBalancedTwoLines,
} from '../lib/domain-signature-models.ts';
import {
  RAM_SEM_SCHEMA,
  buildRLavaanSemScript,
  buildRamSemResultSnapshot,
  buildStataSemDoScript,
  extractRamSemSpec,
  hasRamSemSpec,
  normalizeRamSemSpec,
  renderRamSemSnapshotSvg,
  renderRamSemSvg,
  splitCompleteConstructLines,
} from '../lib/ram-sem-figure.ts';
import { parseResultSnapshot, verifyResearchQuality } from '../lib/research-quality.ts';
import { assertTrueVector as assertSafeSvg } from '../lib/svg-safety.ts';
import { assertTrueVector as assertStrictOfficeSvg } from '../lib/vector-svg.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIGNATURE_MODELS_PATH = path.join(FRONTEND_ROOT, 'lib', 'domain-signature-models.ts');
const RAM_SEM_PATH = path.join(FRONTEND_ROOT, 'lib', 'ram-sem-figure.ts');
const SELF_GUARD_PATH = fileURLToPath(import.meta.url);

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bBYOK\b|\bBento\b|\bAtypica\b|\bDAG\b|\bQ\/A\b|大模型|提示词|节点拓扑|算子|沙盒|兜底)/u;
const CAUSAL_OVERREACH_RE = /(?:直接决定|必然导致|完全证实了因果|100%消除)/u;

function assertDualVectorValid(svg, label) {
  assert.equal(typeof svg, 'string', `${label}: SVG 必须为字符串`);
  assert.ok(svg.length > 300, `${label}: SVG 长度过短`);
  assert.doesNotMatch(svg, RAW_HEX_COLOR_RE, `${label}: SVG 严禁包含裸十六进制色值`);
  assert.doesNotMatch(svg, FORBIDDEN_BRACKETS_RE, `${label}: SVG 严禁包含违禁括号`);
  assert.doesNotMatch(svg, ZERO_P_RE, `${label}: SVG 严禁出现 p=0.000`);
  assertSafeSvg(svg);
  assertStrictOfficeSvg(svg);
}

// ============================================================================
// 板块一：模块静态纯度、零外部重依赖与首屏包体隔离 AST 门禁（01..05）
// ============================================================================

test('CI-FE-62.01 — domain-signature-models.ts 静态纯度门禁：纯 LF、无 BOM、零裸十六进制色值、零违禁括号与零工程黑话', () => {
  const raw = fs.readFileSync(SIGNATURE_MODELS_PATH);
  assert.equal(
    raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf,
    false,
    'domain-signature-models.ts 严禁带 UTF-8 BOM',
  );
  const src = raw.toString('utf8');
  assert.equal(src.includes('\r\n'), false, 'domain-signature-models.ts 必须保持纯 LF 行尾');
  assert.doesNotMatch(src, RAW_HEX_COLOR_RE, 'domain-signature-models.ts 严禁出现裸十六进制色值');
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, 'domain-signature-models.ts 严禁出现违禁括号');
  assert.doesNotMatch(src, FORBIDDEN_JARGON_RE, 'domain-signature-models.ts 严禁出现内部工程黑话');
  assert.doesNotMatch(src, ZERO_P_RE, 'domain-signature-models.ts 严禁出现 p=0.000');
});

test('CI-FE-62.02 — ram-sem-figure.ts 静态纯度门禁：纯 LF、无 BOM、零裸十六进制色值与零违禁括号', () => {
  const raw = fs.readFileSync(RAM_SEM_PATH);
  assert.equal(
    raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf,
    false,
    'ram-sem-figure.ts 严禁带 UTF-8 BOM',
  );
  const src = raw.toString('utf8');
  assert.equal(src.includes('\r\n'), false, 'ram-sem-figure.ts 必须保持纯 LF 行尾');
  assert.doesNotMatch(src, RAW_HEX_COLOR_RE, 'ram-sem-figure.ts 严禁出现裸十六进制色值');
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, 'ram-sem-figure.ts 严禁出现违禁括号');
});

test('CI-FE-62.03 — AST 同步导入隔离门禁：domain-signature-models.ts 仅依赖纯本地叶子模块，且全站 App Router 页面零顶层静态导入', () => {
  const src = fs.readFileSync(SIGNATURE_MODELS_PATH, 'utf8');
  const sf = ts.createSourceFile('domain-signature-models.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const valueImports = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly && ts.isStringLiteral(stmt.moduleSpecifier)) {
      valueImports.push(stmt.moduleSpecifier.text);
    }
  }
  assert.deepEqual(
    valueImports.sort(),
    ['./inference.ts', './research-quality.ts', './svg-safety.ts'],
    'domain-signature-models.ts 运行时仅允许导入轻量纯叶子模块',
  );

  const appDir = path.join(FRONTEND_ROOT, 'app');
  const pageFiles = [];
  function collectPages(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collectPages(full);
      else if (/^(?:page|layout|error)\.tsx$/u.test(entry.name)) pageFiles.push(full);
    }
  }
  collectPages(appDir);
  assert.ok(pageFiles.length >= 17);
  for (const pf of pageFiles) {
    const pSrc = fs.readFileSync(pf, 'utf8');
    assert.equal(pSrc.includes('domain-signature-models'), false, `${pf} 严禁顶层引入 domain-signature-models`);
    assert.equal(pSrc.includes('ram-sem-figure'), false, `${pf} 严禁顶层引入 ram-sem-figure`);
  }
});

test('CI-FE-62.04 — Schema 与模型枚举契约锁：DOMAIN_SIGNATURE_MODELS_SCHEMA、SIGNATURE_MODEL_IDS 与 RAM_SEM_SCHEMA', () => {
  assert.equal(DOMAIN_SIGNATURE_MODELS_SCHEMA, 'DomainSignatureModels/v1');
  assert.equal(RAM_SEM_SCHEMA, 'RamSemModel/v1');
  assert.deepEqual(
    [...SIGNATURE_MODEL_IDS],
    [
      'van_westendorp_psm',
      'subsidy_break_even',
      'conjoint_wtp',
      'two_part_hurdle_spend',
      'shapley_derived_ipa',
      'qfd_house_of_quality',
    ],
  );
  assert.equal(formatAcademicPValue(0), '< 0.0001');
  assert.equal(formatAcademicPValue(0.00003), '< 0.0001');
  assert.equal(formatAcademicPValue(0.0241), '0.024');
});

test('CI-FE-62.05 — 长中文标签双行自然断词契约：splitBalancedTwoLines 与 splitCompleteConstructLines 零截字、零省略号', () => {
  const labelA = '菜品适老营养与慢病适配感知';
  const linesA = splitBalancedTwoLines(labelA, 9);
  assert.equal(linesA.length, 2);
  assert.equal(linesA.join(''), labelA, '双行合并后必须逐字还原原始中文构念名');
  assert.equal(linesA.some((l) => l.includes('…') || l.includes('...')), false);

  const labelB = '循证临床路径溯源与人工转诊衔接认同';
  const ramLines = splitCompleteConstructLines(labelB);
  assert.ok(ramLines.length >= 1 && ramLines.length <= 3);
  assert.equal(ramLines.join(''), labelB, 'RAM 椭圆双行断词严禁丢失任何汉字');
});

// ============================================================================
// 板块二：Van Westendorp 价格敏感度模型（PSM）精确插值与四曲线 SVG 门禁（06..13）
// ============================================================================

const HANGZHOU_PSM_RECORDS = Array.from({ length: 60 }, (_, idx) => {
  const shift = (idx % 5) * 0.5 - 1.0;
  return {
    tooCheap: 6.5 + shift * 0.6,
    cheap: 9.0 + shift * 0.8,
    expensive: 12.5 + shift * 0.9,
    tooExpensive: 15.5 + shift * 1.0,
  };
});

test('CI-FE-62.06 — 杭州社区老年助餐 Van Westendorp PSM 实证解算：严格满足 PMC <= min(OPP, IPP) <= max(OPP, IPP) <= PME', () => {
  const res = analyzeVanWestendorpPsm({
    records: HANGZHOU_PSM_RECORDS,
    currencyUnit: '元/餐',
    subjectLabel: '杭州社区老年食堂一荤两素标准套餐',
  });

  assert.equal(res.validSampleCount, 60);
  assert.equal(res.filteredNonMonotonicCount, 0);
  assert.ok(res.pmc >= 6.0 && res.pmc <= 9.5, `PMC 应在合理区间，实得 ${res.pmc}`);
  assert.ok(res.opp >= res.pmc, `OPP (${res.opp}) 必须 >= PMC (${res.pmc})`);
  assert.ok(res.ipp >= res.pmc, `IPP (${res.ipp}) 必须 >= PMC (${res.pmc})`);
  assert.ok(res.pme >= Math.max(res.opp, res.ipp), `PME (${res.pme}) 必须 >= max(OPP, IPP)`);
  assert.deepEqual(res.acceptableRange, [res.pmc, res.pme]);
  assert.equal(res.acceptableRangeWidth, Number((res.pme - res.pmc).toFixed(2)));
});

test('CI-FE-62.07 — Van Westendorp 线性插值解析真值核验：对称均匀价格分布下精确命中理论中点 OPP = IPP', () => {
  // 构造 21 条严格对称均匀样本：tooCheap ∈ [5..9], cheap ∈ [8..12], expensive ∈ [9..13], tooExpensive ∈ [12..16]
  // 对称中心：tooCheap 与 tooExpensive 关于 10.5 对称 -> OPP = 10.50；cheap 与 expensive 关于 10.5 对称 -> IPP = 10.50
  const symRecords = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    return {
      tooCheap: 5 + 4 * t,
      cheap: 8 + 4 * t,
      expensive: 9 + 4 * t,
      tooExpensive: 12 + 4 * t,
    };
  });
  const res = analyzeVanWestendorpPsm({ records: symRecords, currencyUnit: '元' });
  assert.ok(Math.abs(res.opp - 10.5) <= 0.06, `对称样本 OPP 应精确命中 10.50，实得 ${res.opp}`);
  assert.ok(Math.abs(res.ipp - 10.5) <= 0.06, `对称样本 IPP 应精确命中 10.50，实得 ${res.ipp}`);
  assert.ok(Math.abs(res.pmc + res.pme - 21.0) <= 0.12, '对称样本 PMC 与 PME 应关于 10.5 对称');
});

test('CI-FE-62.08 — Van Westendorp 双输入模式等价性：records 数组与四列数组输出字节级完全一致', () => {
  const fromRecords = analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS, currencyUnit: '元/餐' });
  const fromColumns = analyzeVanWestendorpPsm({
    tooCheap: HANGZHOU_PSM_RECORDS.map((r) => r.tooCheap),
    cheap: HANGZHOU_PSM_RECORDS.map((r) => r.cheap),
    expensive: HANGZHOU_PSM_RECORDS.map((r) => r.expensive),
    tooExpensive: HANGZHOU_PSM_RECORDS.map((r) => r.tooExpensive),
    currencyUnit: '元/餐',
  });
  assert.equal(fromRecords.pmc, fromColumns.pmc);
  assert.equal(fromRecords.opp, fromColumns.opp);
  assert.equal(fromRecords.ipp, fromColumns.ipp);
  assert.equal(fromRecords.pme, fromColumns.pme);
  assert.equal(fromRecords.svg, fromColumns.svg);
});

test('CI-FE-62.09 — Van Westendorp 非单调倒挂观测自动清洗与透明告警机制验证', () => {
  const noisy = [
    ...HANGZHOU_PSM_RECORDS.slice(0, 12),
    { tooCheap: 18, cheap: 10, expensive: 12, tooExpensive: 15 },
    { tooCheap: 7, cheap: 14, expensive: 11, tooExpensive: 16 },
  ];
  const cleaned = analyzeVanWestendorpPsm({ records: noisy });
  assert.equal(cleaned.rawTotalCount, 14);
  assert.equal(cleaned.validSampleCount, 12);
  assert.equal(cleaned.filteredNonMonotonicCount, 2);
  assert.ok(cleaned.warnings.some((w) => w.includes(PSM_NONMONOTONIC_ROWS_FILTERED_WARNING)));

  const unfiltered = analyzeVanWestendorpPsm({ records: noisy, enforceMonotonicRowFilter: false });
  assert.equal(unfiltered.validSampleCount, 14);
  assert.equal(unfiltered.filteredNonMonotonicCount, 0);
});

test('CI-FE-62.10 — Van Westendorp 经验累积曲线单调性与互补恒等式数学不变量验证', () => {
  const res = analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS });
  const pts = res.gridPoints;
  assert.ok(pts.length >= 80);
  for (let i = 0; i < pts.length; i += 1) {
    assert.ok(Math.abs(pts[i].cheapPct + pts[i].notCheapPct - 100) < 1e-3);
    assert.ok(Math.abs(pts[i].expensivePct + pts[i].notExpensivePct - 100) < 1e-3);
    if (i > 0) {
      assert.ok(pts[i].tooCheapPct <= pts[i - 1].tooCheapPct + 1e-6, '太便宜曲线随价格递增单调不增');
      assert.ok(pts[i].cheapPct <= pts[i - 1].cheapPct + 1e-6, '便宜曲线随价格递增单调不增');
      assert.ok(pts[i].expensivePct >= pts[i - 1].expensivePct - 1e-6, '偏贵曲线随价格递增单调不降');
      assert.ok(pts[i].tooExpensivePct >= pts[i - 1].tooExpensivePct - 1e-6, '太贵曲线随价格递增单调不降');
    }
  }
});

test('CI-FE-62.11 — renderVanWestendorpPsmSvg 真矢量图双重校验与关键价格锚点视觉标注完整性', () => {
  const res = analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS, currencyUnit: '元/餐' });
  assertDualVectorValid(res.svg, 'VanWestendorpPsmSvg');
  assert.match(res.svg, /PMC/u);
  assert.match(res.svg, /OPP/u);
  assert.match(res.svg, /IPP/u);
  assert.match(res.svg, /PME/u);
  assert.match(res.svg, /可接受价格带/u);
});

test('CI-FE-62.12 — buildVanWestendorpResultSnapshot 通过 parseResultSnapshot 与 verifyResearchQuality 哈希审计', async () => {
  const snap = await buildVanWestendorpResultSnapshot(
    { records: HANGZHOU_PSM_RECORDS, currencyUnit: '元/餐' },
    { id: 'res-psm-hangzhou' },
  );
  const parsed = parseResultSnapshot(snap);
  assert.equal(parsed.id, 'res-psm-hangzhou');
  assert.equal(parsed.method, 'van_westendorp_psm');
  await verifyResearchQuality({ version: 1, results: [parsed], findings: [] });
});

test('CI-FE-62.13 — analyzeVanWestendorpPsm 异常样本规模与全倒挂数据防御性拦截', () => {
  assert.throws(() => analyzeVanWestendorpPsm({ records: [{ tooCheap: 5, cheap: 8, expensive: 10, tooExpensive: 12 }] }), /至少需要 4 条/u);
  assert.throws(
    () =>
      analyzeVanWestendorpPsm({
        records: Array.from({ length: 5 }, () => ({ tooCheap: 20, cheap: 15, expensive: 10, tooExpensive: 5 })),
      }),
    /有效样本不足 3 条/u,
  );
});

// ============================================================================
// 板块三：公共服务 / 社区食堂成本结构与阶梯财政补贴盈亏平衡模拟器门禁（14..20）
// ============================================================================

test('CI-FE-62.14 — 杭州社区老年食堂单餐成本与盈亏平衡点 Q_BEP 闭式精确验证', () => {
  // 固定日成本 = 145 + 420 + 175 = 740 元/日
  // 可变成本 = 6.10 * (1 + 0.08) + 1.412 = 6.588 + 1.412 = 8.00 元/餐
  // 老人自付 10.00 + 综合补贴 2.00 = 12.00 元/餐 -> 边际贡献 = 4.00 元/餐 -> Q_BEP = 740 / 4 = 185 餐/日！
  const res = analyzeSubsidyBreakEven({
    kitchenDepreciationDaily: 145,
    staffWageDaily: 420,
    utilitiesRentDaily: 175,
    variableIngredientCost: 6.1,
    thermalChainLossRate: 0.08,
    packagingDeliveryUnitCost: 1.412,
    elderOutOfPocketPrice: 10.0,
    baseSubsidyPerMeal: 2.0,
    currentDailyVolume: 210,
    maxDailyCapacity: 320,
    facilityLabel: '杭州上城区社区老年食堂',
  });

  assert.equal(res.fixedDailyCost, 740);
  assert.equal(res.unitVariableCost, 8.0);
  assert.equal(res.unitTotalRevenue, 12.0);
  assert.equal(res.unitContributionMargin, 4.0);
  assert.equal(res.bepExactMeals, 185);
  assert.equal(res.bepMeals, 185);
  assert.equal(res.subsidyLeverageRatio, 6.0);
  assert.ok(res.currentDailyNetSurplus > 0);
});

test('CI-FE-62.15 — 分龄失能阶梯差异化补贴加权核算与财政撬动杠杆率验证', () => {
  const res = analyzeSubsidyBreakEven({
    fixedDailyCost: 900,
    variableIngredientCost: 7.5,
    thermalChainLossRate: 0.1,
    packagingDeliveryUnitCost: 0.75,
    elderOutOfPocketPrice: 10.0,
    ageTierSubsidies: [
      { tierLabel: '60–69 周岁普惠长者', shareWeight: 0.4, subsidyPerMeal: 2.0 },
      { tierLabel: '70–79 周岁高龄长者', shareWeight: 0.4, subsidyPerMeal: 3.5 },
      { tierLabel: '80 周岁及以上失能半失能长者', shareWeight: 0.2, subsidyPerMeal: 5.0 },
    ],
    currentDailyVolume: 220,
  });
  // 加权综合补贴 = 0.4*2 + 0.4*3.5 + 0.2*5 = 0.8 + 1.4 + 1.0 = 3.20 元/餐
  assert.equal(res.effectiveSubsidyPerMeal, 3.2);
  assert.equal(res.unitTotalRevenue, 13.2);
  assert.equal(res.subsidyLeverageRatio, Number((13.2 / 3.2).toFixed(3)));
});

test('CI-FE-62.16 — 四情景对照矩阵单调性：引入全龄错峰堂食分摊固定折旧显著下探盈亏平衡门槛', () => {
  const res = analyzeSubsidyBreakEven({
    fixedDailyCost: 840,
    variableIngredientCost: 7.8,
    thermalChainLossRate: 0.08,
    packagingDeliveryUnitCost: 0.6,
    elderOutOfPocketPrice: 9.0,
    baseSubsidyPerMeal: 3.0,
    sharedCommercialOffsetDaily: 240,
    currentDailyVolume: 200,
  });

  assert.equal(res.scenarios.length, 4);
  const [, baseSubScenario, expandedSubScenario, sharedSpaceScenario] = res.scenarios;
  assert.ok(expandedSubScenario.bepMeals < baseSubScenario.bepMeals, '扩面补贴情景 Q_BEP 应低于基准补贴情景');
  assert.ok(sharedSpaceScenario.bepMeals < baseSubScenario.bepMeals, '错峰共享分摊固定折旧情景 Q_BEP 应显著下降');
});

test('CI-FE-62.17 — 边际倒挂预警测试：当餐标加补贴未覆盖可变成本时自动触发 SUBSIDY_MARGIN_DEFICIT', () => {
  const deficit = analyzeSubsidyBreakEven({
    fixedDailyCost: 800,
    variableIngredientCost: 9.5,
    thermalChainLossRate: 0.1,
    packagingDeliveryUnitCost: 1.0,
    elderOutOfPocketPrice: 8.0,
    baseSubsidyPerMeal: 2.0,
    currentDailyVolume: 200,
  });
  // unitVariableCost = 9.5 * 1.1 + 1.0 = 11.45 > unitTotalRevenue 10.00
  assert.equal(deficit.bepMeals, null);
  assert.equal(deficit.bepExactMeals, null);
  assert.ok(deficit.warnings.some((w) => w.includes(SUBSIDY_MARGIN_DEFICIT_WARNING)));
  // 达到 200 餐平衡至少需补贴：11.45 + 800/200 - 8.0 = 7.45 元/餐
  assert.equal(deficit.minRequiredSubsidyAtCurrentVolume, 7.45);
});

test('CI-FE-62.18 — 现况单餐全口径成本、日均净结余与安全边际率代数恒等验证', () => {
  const res = analyzeSubsidyBreakEven({
    fixedDailyCost: 600,
    variableIngredientCost: 7.0,
    thermalChainLossRate: 0.0,
    packagingDeliveryUnitCost: 1.0,
    elderOutOfPocketPrice: 10.0,
    baseSubsidyPerMeal: 2.0,
    currentDailyVolume: 200,
    maxDailyCapacity: 250,
  });
  // AC(200) = 600/200 + 8 = 11.00; Net = (12 - 8)*200 - 600 = +200; BEP = 600/4 = 150; MOS = (200-150)/200 = 25%
  assert.equal(res.currentFullCostPerMeal, 11.0);
  assert.equal(res.currentDailyNetSurplus, 200.0);
  assert.equal(res.bepMeals, 150);
  assert.equal(res.marginOfSafetyPct, 25.0);
  assert.equal(res.capacityUtilizationPct, 80.0);
});

test('CI-FE-62.19 — renderSubsidyBreakEvenSvg 双轴真矢量图通过双重校验并包含 Q_BEP 胶囊标注', () => {
  const res = analyzeSubsidyBreakEven({
    fixedDailyCost: 740,
    variableIngredientCost: 6.5,
    elderOutOfPocketPrice: 10.0,
    baseSubsidyPerMeal: 3.0,
    currentDailyVolume: 210,
  });
  assertDualVectorValid(res.svg, 'SubsidyBreakEvenSvg');
  assert.match(res.svg, /Q_BEP/u);
  assert.match(res.svg, /TC\(Q\)/u);
  assert.match(res.svg, /TR\(Q\)/u);
});

test('CI-FE-62.20 — buildSubsidyBreakEvenResultSnapshot 通过 verifyResearchQuality 核验', async () => {
  const snap = await buildSubsidyBreakEvenResultSnapshot(
    {
      fixedDailyCost: 740,
      variableIngredientCost: 6.5,
      elderOutOfPocketPrice: 10.0,
      baseSubsidyPerMeal: 3.0,
    },
    { id: 'res-subsidy-bep' },
  );
  await verifyResearchQuality({ version: 1, results: [snap], findings: [] });
});

// ============================================================================
// 板块四：正交离散选择实验（DCE）/ 联合分析支付意愿 WTP 引擎门禁（21..29）
// ============================================================================

const AI_HEALTH_CONJOINT_ATTRS = [
  { name: 'evidence', label: '循证临床指南溯源', levels: ['无出处摘要', '三甲临床路径卡'] },
  { name: 'privacy', label: '健康档案脱敏方式', levels: ['云端默认留存', '本地端侧加密'] },
  { name: 'triage', label: '急危重症转诊衔接', levels: ['普通文字提示', '红线强拦直连挂号'] },
];

test('CI-FE-62.21 — generateOrthogonalConjointCards 主效应平衡性与列间正交核验', () => {
  const cards2 = generateOrthogonalConjointCards(AI_HEALTH_CONJOINT_ATTRS, {
    priceLevels: [0, 15],
  });
  assert.equal(cards2.length, 8, '2 水平属性组默认匹配 L8 正交表');

  for (const attr of AI_HEALTH_CONJOINT_ATTRS) {
    const counts = new Map();
    for (const c of cards2) {
      counts.set(c.attributes[attr.name], (counts.get(c.attributes[attr.name]) ?? 0) + 1);
    }
    assert.equal(counts.get(attr.levels[0]), 4, `${attr.name} 水平 0 频次必须精确平衡为 4`);
    assert.equal(counts.get(attr.levels[1]), 4, `${attr.name} 水平 1 频次必须精确平衡为 4`);
  }

  // 验证 3 水平属性组自动匹配 L9 正交表
  const cards3 = generateOrthogonalConjointCards([
    { name: 'a1', levels: ['L1', 'L2', 'L3'] },
    { name: 'a2', levels: ['M1', 'M2', 'M3'] },
    { name: 'a3', levels: ['N1', 'N2', 'N3'] },
  ]);
  assert.equal(cards3.length, 9);
});

function buildSyntheticAiHealthDceTasks(taskCount = 96) {
  const cards = generateOrthogonalConjointCards(AI_HEALTH_CONJOINT_ATTRS, { priceLevels: [5, 15, 25, 35] });
  const tasks = [];
  for (let i = 0; i < taskCount; i += 1) {
    const c1 = cards[i % cards.length];
    const c2 = cards[(i * 3 + 1) % cards.length];
    const p1 = 6 + (i % 4) * 6;
    const p2 = 10 + ((i + 2) % 4) * 6;
    const u1 =
      (c1.attributes.evidence === '三甲临床路径卡' ? 1.4 : 0) +
      (c1.attributes.privacy === '本地端侧加密' ? 1.1 : 0) +
      (c1.attributes.triage === '红线强拦直连挂号' ? 0.9 : 0) -
      0.12 * p1;
    const u2 =
      (c2.attributes.evidence === '三甲临床路径卡' ? 1.4 : 0) +
      (c2.attributes.privacy === '本地端侧加密' ? 1.1 : 0) +
      (c2.attributes.triage === '红线强拦直连挂号' ? 0.9 : 0) -
      0.12 * p2;
    const prob1 = 1 / (1 + Math.exp(-(u1 - u2)));
    const deterministicNoise = ((i * 17 + 5) % 100) / 100;
    const chooseFirst = deterministicNoise < prob1;
    tasks.push({
      taskId: `T-${i + 1}`,
      alternatives: [
        { attributes: c1.attributes, price: p1, chosen: chooseFirst ? 1 : 0 },
        { attributes: c2.attributes, price: p2, chosen: chooseFirst ? 0 : 1 },
      ],
    });
  }
  return tasks;
}

test('CI-FE-62.22 — 武汉 AI 健康咨询 DCE 条件 Logit 极大似然估计：收敛找回负价格斜率与正向核心效用', () => {
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(96),
    priceUnit: '元/月',
  });
  assert.equal(res.estimatorUsed, 'conditional_logit');
  assert.equal(res.priceSlopeValid, true);
  assert.equal(res.wtpValid, true);
  assert.ok(res.priceBeta < -0.02, `条件 Logit 价格斜率必须显著为负，实得 ${res.priceBeta}`);
  assert.ok(res.modelFitR2 > 0.05);

  const evidenceWtp = res.wtpEstimates.find((w) => w.attributeName === 'evidence');
  assert.ok(evidenceWtp && evidenceWtp.wtp !== null && evidenceWtp.wtp > 2);
});

test('CI-FE-62.23 — 零和效应编码组内代数和恒零定律验证', () => {
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(80),
  });
  for (const attr of AI_HEALTH_CONJOINT_ATTRS) {
    const sumPw = res.partWorths
      .filter((pw) => pw.attributeName === attr.name)
      .reduce((s, pw) => s + pw.partWorth, 0);
    assert.ok(Math.abs(sumPw) < 1e-3, `属性 ${attr.name} 各水平分值效用之和必须严格为 0，实得 ${sumPw}`);
  }
});

test('CI-FE-62.24 — 全属性相对重要度严格闭合 100.00% 定律验证', () => {
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(80),
  });
  const sumImp = Number(res.attributeImportance.reduce((s, r) => s + r.importancePct, 0).toFixed(2));
  assert.equal(sumImp, 100.0);
});

test('CI-FE-62.25 — 多元解析 Delta 法边际支付意愿 WTP 标准误与 95% 置信区间核验', () => {
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(120),
    priceUnit: '元/月',
  });
  for (const w of res.wtpEstimates) {
    assert.ok(w.wtp !== null && w.se !== null && w.ciLow !== null && w.ciHigh !== null);
    assert.ok(w.se > 0);
    assert.ok(w.ciLow < w.wtp && w.wtp < w.ciHigh, '95% 置信区间必须严格包裹点估计 WTP');
  }
});

test('CI-FE-62.26 — 评分型联合分析 ols_hc1 估计器精确还原真值边际支付意愿 WTP = -Δβ / β_price', () => {
  // 真值：evidence 升级效用差 +3.0，privacy 升级效用差 +2.0，triage 升级效用差 +1.0，price 斜率 -0.5 -> 真值 WTP 依次为 6.0, 4.0, 2.0 元！
  const cards = generateOrthogonalConjointCards(AI_HEALTH_CONJOINT_ATTRS);
  const profiles = [];
  for (const price of [8, 12, 16, 20]) {
    for (const c of cards) {
      const rating =
        10 +
        (c.attributes.evidence === '三甲临床路径卡' ? 3.0 : 0) +
        (c.attributes.privacy === '本地端侧加密' ? 2.0 : 0) +
        (c.attributes.triage === '红线强拦直连挂号' ? 1.0 : 0) -
        0.5 * price +
        ((c.cardNumber % 3) - 1) * 0.02;
      profiles.push({ attributes: c.attributes, price, rating });
    }
  }

  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    ratingProfiles: profiles,
    estimator: 'ols_hc1',
    priceUnit: '元',
  });
  assert.equal(res.estimatorUsed, 'ols_hc1');
  const wEv = res.wtpEstimates.find((w) => w.attributeName === 'evidence').wtp;
  const wPr = res.wtpEstimates.find((w) => w.attributeName === 'privacy').wtp;
  const wTr = res.wtpEstimates.find((w) => w.attributeName === 'triage').wtp;
  assert.ok(Math.abs(wEv - 6.0) < 0.15, `evidence WTP 应逼近 6.0，实得 ${wEv}`);
  assert.ok(Math.abs(wPr - 4.0) < 0.15, `privacy WTP 应逼近 4.0，实得 ${wPr}`);
  assert.ok(Math.abs(wTr - 2.0) < 0.15, `triage WTP 应逼近 2.0，实得 ${wTr}`);
});

test('CI-FE-62.27 — 反常正价格斜率（β_price >= 0）防除零熔断保护验证（对齐红队 #33）', () => {
  const cards = generateOrthogonalConjointCards(AI_HEALTH_CONJOINT_ATTRS);
  const invertedProfiles = cards.flatMap((c) =>
    [10, 20].map((price) => ({
      attributes: c.attributes,
      price,
      rating: 2 + 0.25 * price + (c.attributes.evidence === '三甲临床路径卡' ? 1 : 0),
    })),
  );
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    ratingProfiles: invertedProfiles,
  });
  assert.equal(res.priceSlopeValid, false);
  assert.equal(res.wtpValid, false);
  assert.ok(res.warnings.some((w) => w.includes(CONJOINT_PRICE_SLOPE_NONNEGATIVE_WARNING)));
  for (const w of res.wtpEstimates) {
    assert.equal(w.wtp, null);
    assert.equal(w.ciLow, null);
    assert.equal(w.ciHigh, null);
  }
  assertDualVectorValid(res.svg, 'ConjointWtpInvertedSlopeSvg');
  assert.match(res.svg, /熔断保护/u);
});

test('CI-FE-62.28 — renderConjointWtpSvg 正常森林条形图（含 p < 0.0001 XML 转义）通过双重矢量校验', () => {
  const res = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(120),
    priceUnit: '元/月',
  });
  assertDualVectorValid(res.svg, 'ConjointWtpForestSvg');
  assert.match(res.svg, /100\.0%/u);
});

test('CI-FE-62.29 — buildConjointWtpResultSnapshot 通过 verifyResearchQuality 核验', async () => {
  const snap = await buildConjointWtpResultSnapshot(
    {
      attributes: AI_HEALTH_CONJOINT_ATTRS,
      choiceTasks: buildSyntheticAiHealthDceTasks(60),
    },
    { id: 'res-conjoint-wuhan' },
  );
  await verifyResearchQuality({ version: 1, results: [snap], findings: [] });
});

// ============================================================================
// 板块五：Cragg 两阶段 Hurdle、2^K Shapley 衍生 IPA 与 QFD 质量屋门禁（30..42）
// ============================================================================

function buildSuzhouMarathonHurdleSample(count = 80) {
  return Array.from({ length: count }, (_, idx) => {
    const distanceKm = (idx % 5) * 80 + 30;
    const withFamily = idx % 3 === 0 ? 1 : 0;
    const shuttleScore = 2.5 + (idx % 4) * 0.6;
    const latentStay = -1.6 + 0.008 * distanceKm + 0.9 * withFamily + 0.35 * shuttleScore;
    const stayed = latentStay > 0.2 ? 1 : 0;
    if (stayed === 1) {
      const dining = 260 + distanceKm * 0.3 + withFamily * 120;
      const lodging = 480 + distanceKm * 0.4 + withFamily * 180;
      const transport = 220 + distanceKm * 0.5;
      const sightseeing = 160 + shuttleScore * 30;
      const shopping = 140 + withFamily * 80;
      return {
        participated: 1,
        features: [distanceKm / 100, withFamily, shuttleScore],
        breakdown: { dining, lodging, transport, sightseeing, shopping },
      };
    }
    return {
      participated: 0,
      features: [distanceKm / 100, withFamily, shuttleScore],
      breakdown: {
        dining: 95 + (idx % 4) * 12,
        lodging: 0,
        transport: 110 + distanceKm * 0.25,
        sightseeing: 35,
        shopping: 40,
      },
    };
  });
}

test('CI-FE-62.30 — 苏州马拉松文旅转化 Cragg 两阶段 Hurdle 实算：分离驻留概率与过夜消费强度', () => {
  const res = analyzeTwoPartHurdleSpend({
    observations: buildSuzhouMarathonHurdleSample(80),
    featureLabels: ['客源地百公里距离', '携亲友同行', '赛后接驳与延迟退房便利度'],
    participantScale: 25000,
    companionPerParticipant: 0.72,
    ioMultiplier: 1.92,
    eventLabel: '苏州马拉松赛事文旅转化',
  });

  assert.equal(res.sampleCount, 80);
  assert.ok(res.stayerCount > 20 && res.stayerCount < 75);
  assert.ok(res.stage1PseudoR2 > 0.1, `第一阶段驻留模型伪 R² 应显著大于 0.1，实得 ${res.stage1PseudoR2}`);
  assert.ok(res.stage2R2 > 0.4, `第二阶段对数消费回归 R² 应大于 0.4，实得 ${res.stage2R2}`);
  assert.ok(res.stayerMeanSpend > res.daytripperMeanSpend * 2.5, '过夜驻留跑者人均支出应显著高于当日往返跑者');
});

test('CI-FE-62.31 — Duan (1983) Smearing 重变换因子詹森不等式性质验证（φ >= 1.0）', () => {
  const res = analyzeTwoPartHurdleSpend({
    observations: buildSuzhouMarathonHurdleSample(80),
    featureLabels: ['距离', '同行', '接驳'],
  });
  assert.ok(
    res.duanSmearingFactor >= 1.0,
    `由凸函数詹森不等式 E[exp(e)] >= exp(E[e]) = 1，Smearing 因子必须 >= 1.0，实得 ${res.duanSmearingFactor}`,
  );
});

test('CI-FE-62.32 — 食住行游购五维消费拆解与城市投入产出乘数代数恒等验证', () => {
  const res = analyzeTwoPartHurdleSpend({
    observations: buildSuzhouMarathonHurdleSample(60),
    participantScale: 20000,
    companionPerParticipant: 0.6,
    companionSpendFactor: 0.5,
    ioMultiplier: 1.85,
  });

  assert.equal(res.categoryBreakdown.length, HURDLE_FIVE_SPEND_CATEGORIES.length);
  const shareSum = res.categoryBreakdown.reduce((s, c) => s + c.stayerSharePct, 0);
  assert.ok(Math.abs(shareSum - 100) <= 0.3, `过夜五维占比之和应闭合 100%，实得 ${shareSum}`);

  const econ = res.economicMultiplierSummary;
  assert.equal(
    Number((econ.directParticipantSpend + econ.directCompanionSpend).toFixed(2)),
    econ.directTotalSpend,
  );
  assert.equal(
    Number((econ.directTotalSpend * econ.ioMultiplier).toFixed(2)),
    econ.totalEconomicImpact,
  );
  assert.equal(
    Number((econ.totalEconomicImpact - econ.directTotalSpend).toFixed(2)),
    econ.indirectInducedSpend,
  );
});

test('CI-FE-62.33 — renderTwoPartHurdleSpendSvg 与 buildTwoPartHurdleResultSnapshot 校验', async () => {
  const res = analyzeTwoPartHurdleSpend({ observations: buildSuzhouMarathonHurdleSample(60) });
  assertDualVectorValid(res.svg, 'TwoPartHurdleSpendSvg');
  const snap = await buildTwoPartHurdleResultSnapshot(res, { id: 'res-hurdle-suzhou' });
  await verifyResearchQuality({ version: 1, results: [snap], findings: [] });
});

function buildShapleySyntheticSample(n = 120) {
  const x1 = [];
  const x2 = [];
  const x3 = [];
  const x4 = [];
  const y = [];
  for (let i = 0; i < n; i += 1) {
    // x1：高重要度但低绩效痛点（均值约 2.6，强驱动权重 0.65）
    const v1 = 1.8 + ((i * 7) % 17) * 0.1;
    // x2：高重要度且高绩效优势项（与 x1 存在共线性，均值约 4.1，强驱动权重 0.55）
    const v2 = 3.5 + 0.25 * (v1 - 2.6) + ((i * 11) % 13) * 0.1;
    // x3：低重要度低绩效次要项（均值约 2.8，弱权重 0.08）
    const v3 = 2.1 + ((i * 5) % 15) * 0.1;
    // x4：低重要度高绩效过度投入项（均值约 4.3，极弱权重 0.04）
    const v4 = 3.8 + ((i * 3) % 11) * 0.1;
    const noise = (((i * 19) % 23) - 11) * 0.02;
    x1.push(v1);
    x2.push(v2);
    x3.push(v3);
    x4.push(v4);
    y.push(0.5 + 0.65 * v1 + 0.55 * v2 + 0.08 * v3 + 0.04 * v4 + noise);
  }
  return {
    behavioralOutcome: y,
    predictors: [
      { id: 'dim_shuttle', label: '延迟退房与赛后接驳协同', values: x1 },
      { id: 'dim_track', label: '赛道补给与安全医疗保障', values: x2 },
      { id: 'dim_expo', label: '赛前博览会衍生展位丰富度', values: x3 },
      { id: 'dim_decor', label: '起跑拱门灯光视觉装饰', values: x4 },
    ],
  };
}

test('CI-FE-62.34 — Shapley 值 R² 分解可加性守恒定律（Exact Efficiency）：∑Shapley_j === R²_full（误差 < 1e-10）', () => {
  const sample = buildShapleySyntheticSample(120);
  const res = analyzeShapleyDerivedIpa({
    ...sample,
    outcomeLabel: '下届重游参赛与亲友推荐持续倾向',
  });

  assert.equal(res.subsetCountEvaluated, 16, 'K=4 必须精确枚举 2^4 = 16 个子集');
  assert.ok(
    res.decompositionExactError < 1e-10,
    `Shapley 值之和必须严格等于全模型 R²，误差实得 ${res.decompositionExactError}`,
  );
  const shareSum = Number(res.dimensions.reduce((s, d) => s + d.shapleySharePct, 0).toFixed(2));
  assert.equal(shareSum, 100.0, '隐性重要度相对占比之和必须严格闭合 100.0%');

  // 再测 K=6（2^6 = 64 子集）
  const extraPreds = [
    ...sample.predictors,
    { id: 'dim_5', label: '景区联票核销顺畅度', values: sample.predictors[0].values.map((v, i) => v * 0.4 + (i % 5) * 0.3) },
    { id: 'dim_6', label: '夜游餐饮延长营业衔接', values: sample.predictors[1].values.map((v, i) => v * 0.3 + (i % 4) * 0.4) },
  ];
  const res6 = analyzeShapleyDerivedIpa({
    behavioralOutcome: sample.behavioralOutcome,
    predictors: extraPreds,
  });
  assert.equal(res6.subsetCountEvaluated, 64);
  assert.ok(res6.decompositionExactError < 1e-10);
});

test('CI-FE-62.35 — Shapley 衍生 IPA 根治前后打架验证：OLS 头号正向驱动项绝不落入第四象限过度投入区', () => {
  const res = analyzeShapleyDerivedIpa(buildShapleySyntheticSample(120));
  assert.equal(res.topDriverAlignedWithIpa, true, '全模型头号显著驱动维度必须稳居高隐性重要度上半区');
  const topRankDim = res.dimensions.find((d) => d.rankByImportance === 1);
  assert.ok(topRankDim.quadrant === 'Q1_keep_up' || topRankDim.quadrant === 'Q2_concentrate_here');
});

test('CI-FE-62.36 — Shapley 衍生 IPA 四象限精准归类：识别 Q2 核心攻坚区、Q1 优势保持区、Q3 次要区与 Q4 调配区', () => {
  const res = analyzeShapleyDerivedIpa(buildShapleySyntheticSample(120));
  const byId = Object.fromEntries(res.dimensions.map((d) => [d.id, d]));

  assert.equal(byId.dim_shuttle.quadrant, 'Q2_concentrate_here', '高重要低绩效痛点必归入 Q2 核心攻坚改进区');
  assert.equal(byId.dim_track.quadrant, 'Q1_keep_up', '高重要高绩效优势项必归入 Q1 优势保持区');
  assert.equal(byId.dim_expo.quadrant, 'Q3_low_priority', '低重要低绩效项必归入 Q3 次要观察区');
  assert.equal(byId.dim_decor.quadrant, 'Q4_possible_overkill', '低重要高绩效项必归入 Q4 资源适度调配区');
  assert.equal(byId.dim_shuttle.quadrantLabel, SHAPLEY_IPA_QUADRANT_LABELS.Q2_concentrate_here);
});

test('CI-FE-62.37 — Shapley 衍生 IPA 支持 median / 数值自定义十字分割线且真矢量 SVG 通过双重校验', () => {
  const resMedian = analyzeShapleyDerivedIpa({
    ...buildShapleySyntheticSample(100),
    performanceThreshold: 'median',
    importanceThreshold: 'median',
  });
  assertDualVectorValid(resMedian.svg, 'ShapleyDerivedIpaSvg');
  assert.match(resMedian.svg, /核心攻坚改进区/u);
});

test('CI-FE-62.38 — QFD 质量屋矩阵：二维数组与键值映射双格式等价且工程特性相对重要度闭合 100.0%', () => {
  const whats = [
    { id: 'w1', label: '延迟退房洗漱休整顺畅', weight: 42, currentScore: 2.7, targetScore: 4.3 },
    { id: 'w2', label: '完赛至高铁景区接驳准点', weight: 35, currentScore: 3.0, targetScore: 4.4 },
    { id: 'w3', label: '平江路非遗夜游联票核销', weight: 23, currentScore: 3.4, targetScore: 4.2 },
  ];
  const hows = [
    { id: 'h1', label: '分波次预约延迟退房调度', direction: 'maximize', targetSpec: '全马延至15:00退房' },
    { id: 'h2', label: '完赛区直达古城区循环专线', direction: 'minimize', targetSpec: '发车间隔<=5分钟' },
    { id: 'h3', label: '赛事号码布一码通兑景区券', direction: 'maximize', targetSpec: '扫码响应<=1.5秒' },
  ];

  const qfdArr = buildQfdHouseOfQuality({
    whats,
    hows,
    relationships: [
      [9, 1, 0],
      [3, 9, 3],
      [0, 3, 9],
    ],
    roofCorrelations: [{ howIdA: 'h1', howIdB: 'h2', correlation: '+' }],
  });

  const qfdMap = buildQfdHouseOfQuality({
    whats,
    hows,
    relationships: {
      w1: { h1: 9, h2: 1, h3: 0 },
      w2: { h1: 3, h2: 9, h3: 3 },
      w3: { h1: 0, h2: 3, h3: 9 },
    },
    roofCorrelations: [{ howIdA: 'h1', howIdB: 'h2', correlation: '+' }],
  });

  assert.deepEqual(
    qfdArr.hows.map((h) => h.relativeImportancePct),
    qfdMap.hows.map((h) => h.relativeImportancePct),
  );
  const sumRel = Number(qfdArr.hows.reduce((s, h) => s + h.relativeImportancePct, 0).toFixed(2));
  assert.equal(sumRel, 100.0);
});

test('CI-FE-62.39 — Shapley 衍生 IPA -> QFD 质量屋无缝串联闭环：头号痛点驱动首要工程技术指标 P1', () => {
  const ipa = analyzeShapleyDerivedIpa(buildShapleySyntheticSample(100));
  const qfd = buildQfdHouseOfQuality({
    whats: ipa.dimensions.map((d) => ({
      id: d.id,
      label: d.label,
      weight: d.shapleySharePct,
      currentScore: d.performanceMean,
      targetScore: Math.max(d.performanceMean + 0.3, 4.3),
    })),
    hows: [
      { id: 'eng_checkout', label: '官方合作酒店分波次延迟退房激励', direction: 'maximize', targetSpec: '覆盖率>=85%' },
      { id: 'eng_medical', label: '赛道AED与移动医疗补给站配置', direction: 'maximize', targetSpec: '每1.5km一处' },
      { id: 'eng_stage', label: '起跑区景观灯光桁架布置', direction: 'target', targetSpec: '标准节俭配置' },
    ],
    relationships: [
      [9, 1, 0],
      [1, 9, 1],
      [3, 0, 1],
      [0, 0, 9],
    ],
  });

  const p1How = qfd.hows.find((h) => h.priorityRank === 1);
  assert.equal(p1How.id, 'eng_checkout', '承接 Q2 头号痛点的延迟退房工程举措必须跃居 P1 首要优先级');
});

test('CI-FE-62.40 — renderQfdHouseOfQualitySvg 斜屋顶工程权衡矩阵与 9/3/1 几何符号双重真矢量校验', () => {
  const qfd = buildQfdHouseOfQuality({
    whats: [
      { id: 'w1', label: '热链送餐中心温度达标', weight: 55, currentScore: 2.9, targetScore: 4.5 },
      { id: 'w2', label: '绿叶蔬菜翠绿脆嫩口感', weight: 45, currentScore: 3.1, targetScore: 4.3 },
    ],
    hows: [
      { id: 'h1', label: '双层相变蓄热保温配送箱', direction: 'maximize', targetSpec: '入户中心温>=65℃' },
      { id: 'h2', label: '分槽透气防焖黄餐盒结构', direction: 'minimize', targetSpec: '水汽凝结率<=5%' },
    ],
    relationships: [
      [9, 3],
      [3, 9],
    ],
    roofCorrelations: [{ howIdA: 'h1', howIdB: 'h2', correlation: '-' }],
  });

  assertDualVectorValid(qfd.svg, 'QfdHouseOfQualitySvg');
  assert.match(qfd.svg, /受访者痛点需求（Whats）/u);
  assert.match(qfd.svg, /量化工程技术目标值（Hows）/u);
});

test('CI-FE-62.41 — buildShapleyIpaResultSnapshot 与 buildQfdHouseOfQualityResultSnapshot 联合通过 verifyResearchQuality', async () => {
  const ipa = analyzeShapleyDerivedIpa(buildShapleySyntheticSample(90));
  const qfd = buildQfdHouseOfQuality({
    whats: ipa.dimensions.slice(0, 3).map((d) => ({ id: d.id, label: d.label, weight: d.shapleySharePct })),
    hows: [
      { id: 'h1', label: '延迟退房分时预约系统', targetSpec: '15:00分批退房' },
      { id: 'h2', label: '地铁景区接驳专线加密', targetSpec: '间隔<=5分钟' },
    ],
    relationships: [
      [9, 9],
      [1, 3],
      [3, 1],
    ],
  });
  const s1 = await buildShapleyIpaResultSnapshot(ipa, { id: 'res-shapley-ipa' });
  const s2 = await buildQfdHouseOfQualityResultSnapshot(qfd, { id: 'res-qfd-hoq' });
  await verifyResearchQuality({ version: 1, results: [s1, s2], findings: [] });
});

test('CI-FE-62.42 — 六大专属模型 Booktabs markdownTable 与 academicSummary 学术纯洁度总检', () => {
  const allResults = [
    analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS }),
    analyzeSubsidyBreakEven({ variableIngredientCost: 7.2, elderOutOfPocketPrice: 10, baseSubsidyPerMeal: 3 }),
    analyzeConjointWtp({ attributes: AI_HEALTH_CONJOINT_ATTRS, choiceTasks: buildSyntheticAiHealthDceTasks(60) }),
    analyzeTwoPartHurdleSpend({ observations: buildSuzhouMarathonHurdleSample(50) }),
    analyzeShapleyDerivedIpa(buildShapleySyntheticSample(80)),
    buildQfdHouseOfQuality({
      whats: [
        { id: 'w1', label: '营养低盐适配', weight: 60 },
        { id: 'w2', label: '补贴公示透明', weight: 40 },
      ],
      hows: [
        { id: 'h1', label: '定量控盐配餐标准', targetSpec: '每餐钠<=1.5g' },
        { id: 'h2', label: '双屏实时账目公示', targetSpec: '日结公示率100%' },
      ],
      relationships: [
        [9, 1],
        [1, 9],
      ],
    }),
  ];

  for (const res of allResults) {
    assert.match(res.markdownTable, /^\|.+\|\n\| :[-]+ \|/u, `${res.modelId} 必须生成标准管道三线表`);
    assert.doesNotMatch(res.markdownTable, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(res.academicSummary, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(res.academicSummary, FORBIDDEN_JARGON_RE);
    assert.doesNotMatch(res.academicSummary, CAUSAL_OVERREACH_RE);
    assert.doesNotMatch(res.academicSummary, ZERO_P_RE);
  }
});

// ============================================================================
// 板块六：顶刊标准 McArdle-McDonald RAM / LISREL 结构方程模型深度联测门禁（43..54）
// ============================================================================

function buildSampleRamSemSpec(overrides = {}) {
  return {
    id: 'sem-wuhan-ai-health',
    title: '生成式健康咨询助手多维感知、信任校准与持续采纳意愿 RAM 结构方程路径图',
    exogenous: [
      {
        id: 'exo_translate',
        symbol: 'ξ1',
        label: '多模态识别与通俗转译感知',
        ave: 0.684,
        cr: 0.866,
        betaToMediator: 0.284,
        pToMediator: 0.0002,
        pathCode: 'H1',
      },
      {
        id: 'exo_evidence',
        symbol: 'ξ2',
        label: '循证临床路径溯源与风险提示',
        ave: 0.708,
        cr: 0.879,
        betaToMediator: 0.362,
        pToMediator: 0.0001,
        pathCode: 'H2',
      },
      {
        id: 'exo_privacy',
        symbol: 'ξ3',
        label: '本地端侧脱敏与人工转诊衔接',
        ave: 0.692,
        cr: 0.871,
        betaToMediator: 0.246,
        pToMediator: 0.0015,
        pathCode: 'H3',
      },
    ],
    mediator: {
      id: 'med_trust',
      symbol: 'η1',
      label: '人机协同信任校准认同',
      r2: 0.492,
      ave: 0.695,
      cr: 0.872,
    },
    outcomes: [
      {
        id: 'out_reuse',
        symbol: 'η2',
        label: '持续健康咨询复用倾向',
        r2: 0.548,
        ave: 0.701,
        cr: 0.875,
        betaFromMediator: 0.381,
        pFromMediator: 0.0001,
        pathCode: 'H4',
      },
    ],
    directPaths: [
      {
        pathCode: 'H5',
        sourceId: 'exo_evidence',
        targetId: 'out_reuse',
        beta: 0.268,
        p: 0.0004,
      },
      {
        pathCode: 'H6',
        sourceId: 'exo_privacy',
        targetId: 'out_reuse',
        beta: 0.215,
        p: 0.0021,
      },
    ],
    covariances: [
      { sourceId: 'exo_translate', targetId: 'exo_evidence', r: 0.42, p: 0.001 },
      { sourceId: 'exo_evidence', targetId: 'exo_privacy', r: 0.38, p: 0.001 },
      { sourceId: 'exo_translate', targetId: 'exo_privacy', r: 0.35, p: 0.002 },
    ],
    fit: {
      n: 498,
      chi2: 122.76,
      df: 66,
      chi2Df: 1.86,
      rmsea: 0.042,
      cfi: 0.978,
      tli: 0.971,
      srmr: 0.028,
    },
    ...overrides,
  };
}

test('CI-FE-62.43 — normalizeRamSemSpec 心理测量图元补齐：观测指标因子载荷 λ、测量残差 e = 1 - λ² 与协方差', () => {
  const norm = normalizeRamSemSpec(buildSampleRamSemSpec());
  assert.equal(norm.schema, RAM_SEM_SCHEMA);
  assert.equal(norm.exogenous.length, 3);
  assert.equal(norm.outcomes.length, 1);

  for (const exo of norm.exogenous) {
    assert.ok(exo.indicators.length >= 3, `${exo.id} 至少应配齐 3 个反射型观测指标`);
    for (const ind of exo.indicators) {
      assert.ok(ind.loading > 0.5 && ind.loading < 0.99);
      assert.ok(Math.abs(ind.errorVar - (1 - ind.loading * ind.loading)) < 0.02);
    }
  }
});

test('CI-FE-62.44 — RAM-SEM 视觉悖论根治门禁：当结果潜变量 R² >= 0.15 而中介路径不显著时必有显著直接入边', () => {
  const paradoxSpec = buildSampleRamSemSpec({
    outcomes: [
      {
        id: 'out_sat',
        label: '持续采纳行为结果',
        r2: 0.53,
        betaFromMediator: 0.042,
        pFromMediator: 0.562,
        pathCode: 'H4',
      },
    ],
    directPaths: undefined,
  });

  const norm = normalizeRamSemSpec(paradoxSpec);
  const incomingToOut = norm.allPaths.filter((p) => p.targetId === 'out_sat');
  assert.ok(
    incomingToOut.some((p) => p.significant),
    'R² = 0.53 的内生结果变量必须至少拥有一条显著直接入边，严禁出现仅有虚线入边的视觉悖论',
  );
});

test('CI-FE-62.45 — renderRamSemSvg 国际心理测量学标准图元完备性：潜变量椭圆、直角观测框、残差圆圈、双向协方差弧与拟合底栏', () => {
  const svg = renderRamSemSvg(buildSampleRamSemSpec());
  assert.match(svg, /<ellipse\b[^>]*id="ram-latent-/u, '潜变量必须使用标准 <ellipse>');
  assert.match(svg, /<rect\b[^>]*id="ram-manifest-[^>]*rx="0"/u, '观测指标必须使用直角矩形 <rect rx="0">');
  assert.match(svg, /<circle\b[^>]*id="ram-error-/u, '测量误差项必须使用独立小圆圈 <circle>');
  assert.match(svg, /<circle\b[^>]*id="ram-disturbance-/u, '内生结构扰动项必须使用独立小圆圈 <circle>');
  assert.match(svg, /<path\b[^>]*id="ram-cov-/u, '外生潜变量之间必须绘制双向曲率协方差弧');
  assert.match(svg, /<g\b[^>]*id="ram-fit-bar"/u, '底部必须挂载通栏拟合优度指标条');
});

test('CI-FE-62.46 — renderRamSemSvg 通过 svg-safety.ts 与 vector-svg.ts 双重真矢量严苛校验', () => {
  const svg = renderRamSemSvg(buildSampleRamSemSpec());
  assertDualVectorValid(svg, 'RamSemSvg');
});

test('CI-FE-62.47 — renderRamSemSvg 潜变量椭圆内长中文构念双行完整显示零截断核验', () => {
  const svg = renderRamSemSvg(buildSampleRamSemSpec());
  for (const fullPhrase of [
    '多模态识别',
    '通俗转译感知',
    '循证临床路径溯源',
    '本地端侧脱敏',
    '人机协同信任校准认同',
    '持续健康咨询复用倾向',
  ]) {
    const plainText = svg.replace(/<[^>]+>/gu, '');
    assert.ok(plainText.includes(fullPhrase), `RAM-SEM 图内严禁截断中文构念词组：${fullPhrase}`);
  }
  assert.equal(svg.includes('...'), false, 'RAM-SEM 图内严禁出现截断省略号 ...');
});

test('CI-FE-62.48 — renderRamSemSvg 显著实线与不显著虚线区分暨直接效应路径（H5/H6）全呈现', () => {
  const spec = buildSampleRamSemSpec({
    outcomes: [
      {
        id: 'out_reuse',
        label: '持续健康咨询复用倾向',
        r2: 0.548,
        betaFromMediator: 0.038,
        pFromMediator: 0.61,
        pathCode: 'H4',
      },
    ],
  });
  const svg = renderRamSemSvg(spec);
  assert.match(svg, /H4/u);
  assert.match(svg, /H5/u);
  assert.match(svg, /H6/u);
  assert.match(svg, /stroke-dasharray=/u, '不显著路径 H4 必须采用虚线区分');
  assert.match(svg, /fill="rgb\(255,\s*255,\s*255\)"/u, '路径系数标签必须配纯白不透明衬底遮罩防穿线');
});

test('CI-FE-62.49 — renderRamSemSvg 拟合优度底栏齐备五大顶刊指标（χ²/df, RMSEA, CFI, TLI, SRMR）', () => {
  const svg = renderRamSemSvg(buildSampleRamSemSpec());
  const plain = svg.replace(/<[^>]+>/gu, ' ');
  assert.match(plain, /RMSEA\s*=\s*0\.042/u);
  assert.match(plain, /CFI\s*=\s*0\.978/u);
  assert.match(plain, /TLI\s*=\s*0\.971/u);
  assert.match(plain, /SRMR\s*=\s*0\.028/u);
  assert.match(plain, /1\.86/u);
});

test('CI-FE-62.50 — buildRamSemResultSnapshot、hasRamSemSpec、extractRamSemSpec 与 renderRamSemSnapshotSvg 往返无损闭环', async () => {
  const spec = buildSampleRamSemSpec();
  const snap = await buildRamSemResultSnapshot(spec);
  assert.equal(hasRamSemSpec(snap), true);
  const extracted = extractRamSemSpec(snap);
  assert.ok(extracted);
  assert.equal(extracted.id, spec.id);

  const reRenderedSvg = renderRamSemSnapshotSvg(snap);
  assertDualVectorValid(reRenderedSvg, 'RamSemSnapshotReRenderedSvg');
  await verifyResearchQuality({ version: 1, results: [snap], findings: [] });
});

test('CI-FE-62.51 — diagram-figures.ts buildSemDiagramResultSnapshot 向后兼容联测：保持 method="diagram" 并承载 RAM 规格', async () => {
  const snap = await buildSemDiagramResultSnapshot({
    id: 'sem-legacy-compat',
    title: '社区老年助餐满意度与复购意愿结构方程模型',
    exogenous: [
      { id: 'ex1', stage: '外生维度', label: '适老营养配餐', sublabel: 'AVE=0.68 CR=0.86', betaToMediator: 0.35, pToMediator: 0.001, pathCode: 'H1' },
      { id: 'ex2', stage: '外生维度', label: '补贴账目透明', sublabel: 'AVE=0.71 CR=0.88', betaToMediator: 0.29, pToMediator: 0.002, pathCode: 'H2' },
    ],
    mediator: { id: 'med', stage: '中介机制', label: '制度信任感知', r2: 0.46, ave: 0.69 },
    outcomes: [
      { id: 'out1', stage: '行为结果', label: '持续助餐意愿', r2: 0.52, betaFromMediator: 0.41, pFromMediator: 0.0002, pathCode: 'H3' },
    ],
  });
  assert.equal(snap.method, 'diagram');
  await verifyResearchQuality({ version: 1, results: [snap], findings: [] });
});

test('CI-FE-62.52 — buildStataSemDoScript 导出可复现 Stata 17/18 .do 语法完备性校验', () => {
  const doScript = buildStataSemDoScript(buildSampleRamSemSpec(), 'wuhan_ai_health_n498.csv');
  assert.match(doScript, /import delimited "wuhan_ai_health_n498\.csv"/u);
  assert.match(doScript, /\bsem\b/u);
  assert.match(doScript, /vce\(robust\)/u);
  assert.match(doScript, /estat gof,\s*stats\(all\)/u);
  assert.match(doScript, /estat teffects,\s*standardized/u);
  assert.doesNotMatch(doScript, FORBIDDEN_BRACKETS_RE);
});

test('CI-FE-62.53 — buildRLavaanSemScript 导出可复现 R lavaan + semPlot RAM 语法完备性校验', () => {
  const rScript = buildRLavaanSemScript(buildSampleRamSemSpec(), 'wuhan_ai_health_n498.csv');
  assert.match(rScript, /library\(lavaan\)/u);
  assert.match(rScript, /=~/u, '必须包含潜变量测量方程 =~');
  assert.match(rScript, /:=/u, '必须包含中介间接效应与总效应定义 :=');
  assert.match(rScript, /estimator\s*=\s*"MLR"/u);
  assert.match(rScript, /style\s*=\s*"ram"/u);
  assert.doesNotMatch(rScript, FORBIDDEN_BRACKETS_RE);
});

test('CI-FE-62.54 — 三大旗舰赛题专属模型与 RAM-SEM 七快照同卷并发注册 verifyResearchQuality 零冲突总联测', async () => {
  const snapshots = await Promise.all([
    buildVanWestendorpResultSnapshot({ records: HANGZHOU_PSM_RECORDS }, { id: 'pack-1-psm' }),
    buildSubsidyBreakEvenResultSnapshot(
      { fixedDailyCost: 740, variableIngredientCost: 6.5, elderOutOfPocketPrice: 10, baseSubsidyPerMeal: 3 },
      { id: 'pack-1-bep' },
    ),
    buildConjointWtpResultSnapshot(
      { attributes: AI_HEALTH_CONJOINT_ATTRS, choiceTasks: buildSyntheticAiHealthDceTasks(72) },
      { id: 'pack-2-dce' },
    ),
    buildRamSemResultSnapshot(buildSampleRamSemSpec({ id: 'pack-2-ram-sem' })),
    buildTwoPartHurdleResultSnapshot({ observations: buildSuzhouMarathonHurdleSample(64) }, { id: 'pack-3-hurdle' }),
    buildShapleyIpaResultSnapshot(buildShapleySyntheticSample(96), { id: 'pack-3-shapley' }),
    buildQfdHouseOfQualityResultSnapshot(
      {
        whats: [
          { id: 'w1', label: '延迟退房衔接', weight: 55 },
          { id: 'w2', label: '完赛轨交接驳', weight: 45 },
        ],
        hows: [
          { id: 'h1', label: '分波次退房预约机制', targetSpec: '15:00分批退房' },
          { id: 'h2', label: '赛场直达古城区接驳巴士', targetSpec: '发车间隔<=5分钟' },
        ],
        relationships: [
          [9, 3],
          [1, 9],
        ],
      },
      { id: 'pack-3-qfd' },
    ),
  ]);

  assert.equal(snapshots.length, 7);
  assert.equal(new Set(snapshots.map((s) => s.id)).size, 7);
  assert.equal(new Set(snapshots.map((s) => s.resultHash)).size, 7);
  await verifyResearchQuality({ version: 1, results: snapshots, findings: [] });
});

// ============================================================================
// 板块七：异常边界防御与 CI-FE-62 自身纯度总锁（55..56）
// ============================================================================

test('CI-FE-62.55 — 专属模型库异常输入纯中文防御性拦截矩阵', () => {
  assert.throws(() => generateOrthogonalConjointCards([]), /至少需要定义 1 个属性/u);
  assert.throws(
    () => analyzeConjointWtp({ attributes: [{ name: 'bad', levels: ['单一水平'] }], ratingProfiles: [] }),
    /至少需要包含 2 个水平/u,
  );
  assert.throws(() => analyzeTwoPartHurdleSpend({ observations: [] }), /至少需要 8 条/u);
  assert.throws(
    () => analyzeShapleyDerivedIpa({ behavioralOutcome: [1, 2, 3], predictors: [{ id: 'only1', label: '单维', values: [1, 2, 3] }] }),
    /支持 2 至 10 个核心构念维度/u,
  );
  assert.throws(
    () => buildQfdHouseOfQuality({ whats: [{ id: 'w1', label: '单痛点', weight: 100 }], hows: [], relationships: [] }),
    /至少需要定义 2 项/u,
  );
  // 统一入口 buildSignatureModelResultSnapshot 支持直接传入解算结果
  const psmRes = analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS });
  assert.ok(buildSignatureModelResultSnapshot(psmRes));
});

test('CI-FE-62.56 — CI-FE-62 自身纯 LF、零违禁括号、零裸色值、零焦点陷阱与 >= 60 项测试规模自锁门禁', () => {
  const selfSrc = fs.readFileSync(SELF_GUARD_PATH, 'utf8');
  const focusToken = ['.', 'on', 'ly'].join('');
  const skipToken = ['.', 'sk', 'ip'].join('');
  const todoToken = ['.', 'to', 'do'].join('');

  assert.equal(selfSrc.includes('\r\n'), false, 'CI-FE-62 必须保持纯 LF 行尾');
  assert.doesNotMatch(selfSrc, FORBIDDEN_BRACKETS_RE, 'CI-FE-62 严禁包含违禁括号');
  assert.doesNotMatch(selfSrc, RAW_HEX_COLOR_RE, 'CI-FE-62 严禁包含裸十六进制色值');
  assert.equal(selfSrc.includes(focusToken), false);
  assert.equal(selfSrc.includes(skipToken), false);
  assert.equal(selfSrc.includes(todoToken), false);

  const testBlockCount = (selfSrc.match(/^\s*test\s*\(/gmu) || []).length;
  assert.ok(testBlockCount >= 60, `CI-FE-62 必须包含 >= 60 项独立 test(...)（契约下限 48），实得 ${testBlockCount}`);
});

// ============================================================================
// 板块八：封面 × 页框锁定视觉系统全模型继承与角标母题切换门禁（57..60）
// ============================================================================

function buildSixSignatureBaseResults() {
  const psm = analyzeVanWestendorpPsm({ records: HANGZHOU_PSM_RECORDS });
  const bep = analyzeSubsidyBreakEven({
    fixedDailyCost: 760,
    variableIngredientCost: 6.4,
    elderOutOfPocketPrice: 10,
    baseSubsidyPerMeal: 3,
    currentDailyVolume: 185,
  });
  const conjoint = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(60),
  });
  const hurdle = analyzeTwoPartHurdleSpend({
    observations: buildSuzhouMarathonHurdleSample(56),
  });
  const shapley = analyzeShapleyDerivedIpa(buildShapleySyntheticSample(84));
  const qfd = buildQfdHouseOfQuality({
    whats: [
      { id: 'w1', label: '延迟退房衔接', weight: 46, currentScore: 2.9, targetScore: 4.5 },
      { id: 'w2', label: '完赛轨交接驳', weight: 34, currentScore: 3.1, targetScore: 4.4 },
      { id: 'w3', label: '古镇夜游联票', weight: 20, currentScore: 3.4, targetScore: 4.2 },
    ],
    hows: [
      { id: 'h1', label: '分波次退房预约机制', direction: 'maximize', targetSpec: '15:00分批退房' },
      { id: 'h2', label: '赛场直达古城区接驳巴士', direction: 'minimize', targetSpec: '发车间隔<=5分钟' },
      { id: 'h3', label: '凭号码布景区免预约通兑', direction: 'maximize', targetSpec: '72小时一码通' },
    ],
    relationships: [
      [9, 1, 3],
      [1, 9, 3],
      [3, 3, 9],
    ],
    roofCorrelations: [
      { howIdA: 'h1', howIdB: 'h3', correlation: '++' },
      { howIdA: 'h1', howIdB: 'h2', correlation: '-' },
    ],
  });

  return [
    { name: 'van_westendorp_psm', res: psm, render: renderVanWestendorpPsmSvg },
    { name: 'subsidy_break_even', res: bep, render: renderSubsidyBreakEvenSvg },
    { name: 'conjoint_wtp', res: conjoint, render: renderConjointWtpSvg },
    { name: 'two_part_hurdle_spend', res: hurdle, render: renderTwoPartHurdleSpendSvg },
    { name: 'shapley_derived_ipa', res: shapley, render: renderShapleyDerivedIpaSvg },
    { name: 'qfd_house_of_quality', res: qfd, render: renderQfdHouseOfQualitySvg },
  ];
}

test('CI-FE-62.57 — 十六进制色值自动转 rgb(r, g, b) 安全净化与未传 palette 向后兼容零改动验证', () => {
  const hashChar = String.fromCharCode(35);
  assert.equal(normalizeSignatureRgbColor(`${hashChar}234E52`, 'rgb(0, 0, 0)'), 'rgb(35, 78, 82)');
  assert.equal(normalizeSignatureRgbColor(`${hashChar}163a5f`, 'rgb(0, 0, 0)'), 'rgb(22, 58, 95)');
  assert.equal(normalizeSignatureRgbColor(`${hashChar}FA0`, 'rgb(0, 0, 0)'), 'rgb(255, 170, 0)');
  assert.equal(normalizeSignatureRgbColor('invalid-color', 'rgb(12, 34, 56)'), 'rgb(12, 34, 56)');

  const hexPalette = {
    primary: `${hashChar}234E52`,
    primaryLight: `${hashChar}E4EFEE`,
    secondary: `${hashChar}B86B35`,
    secondaryLight: `${hashChar}FAEDE2`,
    accent: `${hashChar}9C4221`,
    accentLight: `${hashChar}F8E5DD`,
    ink: `${hashChar}182426`,
    panelBg: `${hashChar}FAF7F0`,
    motif: 'jiangnan_fret',
  };

  for (const item of buildSixSignatureBaseResults()) {
    // 1. 未传 options 时与默认 analyze* 渲染输出逐字符恒等，且无额外角标组
    const defaultSvg = item.render(item.res);
    assert.equal(defaultSvg, item.res.svg, `${item.name}: 未传 palette 时必须 100% 沿用默认 PALETTE`);
    assert.equal(defaultSvg.includes('id="sig-motif-'), false, `${item.name}: 默认输出不应注入封面角标组`);

    // 2. 传入十六进制调色板时自动转为标准 rgb(...)，零裸十六进制且通过双重纯矢量门禁
    const themedSvg = item.render(item.res, { palette: hexPalette });
    assertDualVectorValid(themedSvg, `${item.name}[hex->rgb]`);
    assert.ok(themedSvg.includes('rgb(35, 78, 82)'), `${item.name}: 主色必须转换为 rgb(35, 78, 82)`);
    assert.ok(themedSvg.includes('rgb(184, 107, 53)'), `${item.name}: 辅色必须转换为 rgb(184, 107, 53)`);
    assert.ok(themedSvg.includes('rgb(250, 247, 240)'), `${item.name}: 底衬色必须转换为 rgb(250, 247, 240)`);
    assert.ok(themedSvg.includes('id="sig-motif-jiangnan_fret"'), `${item.name}: 必须挂载江南轩窗回折角花`);
  }
});

test('CI-FE-62.58 — 三大标杆封面色系（song_celadon_hearth / swiss_optical_prism / jiangnan_arch_ribbon）在全部 6 款专属模型 SVG 中主辅色与角标装饰真实响应切换', () => {
  assert.deepEqual(SIGNATURE_DESIGN_FAMILY_IDS, [
    'song_celadon_hearth',
    'swiss_optical_prism',
    'jiangnan_arch_ribbon',
  ]);
  assert.deepEqual(SIGNATURE_MOTIF_IDS, [
    'jiangnan_fret',
    'optical_crosshair',
    'track_arc_ribbon',
  ]);

  const models = buildSixSignatureBaseResults();

  for (const item of models) {
    const renderedByFamily = new Map();

    for (const familyId of SIGNATURE_DESIGN_FAMILY_IDS) {
      const preset = SIGNATURE_DESIGN_FAMILY_PRESETS[familyId];
      const svg = item.render(item.res, {
        palette: {
          primary: preset.primary,
          primaryLight: preset.primaryLight,
          secondary: preset.secondary,
          secondaryLight: preset.secondaryLight,
          accent: preset.accent,
          accentLight: preset.accentLight,
          ink: preset.ink,
          panelBg: preset.panelBg,
          motif: preset.motif,
        },
      });
      assertDualVectorValid(svg, `${item.name}[${familyId}]`);
      assert.ok(svg.includes(preset.primary), `${item.name}[${familyId}] 必须包含主色 ${preset.primary}`);
      assert.ok(svg.includes(preset.secondary), `${item.name}[${familyId}] 必须包含辅色 ${preset.secondary}`);
      assert.ok(svg.includes(preset.panelBg), `${item.name}[${familyId}] 必须包含面板衬色 ${preset.panelBg}`);
      assert.ok(
        svg.includes(`id="sig-motif-${preset.motif}"`),
        `${item.name}[${familyId}] 必须渲染专属角标 id="sig-motif-${preset.motif}"`,
      );
      for (const otherMotif of SIGNATURE_MOTIF_IDS) {
        if (otherMotif !== preset.motif) {
          assert.equal(
            svg.includes(`id="sig-motif-${otherMotif}"`),
            false,
            `${item.name}[${familyId}] 严禁混入其他色系角标 ${otherMotif}`,
          );
        }
      }
      renderedByFamily.set(familyId, svg);
    }

    assert.notEqual(
      renderedByFamily.get('song_celadon_hearth'),
      renderedByFamily.get('swiss_optical_prism'),
    );
    assert.notEqual(
      renderedByFamily.get('swiss_optical_prism'),
      renderedByFamily.get('jiangnan_arch_ribbon'),
    );
    assert.notEqual(
      renderedByFamily.get('song_celadon_hearth'),
      renderedByFamily.get('jiangnan_arch_ribbon'),
    );
  }
});

test('CI-FE-62.59 — 6 个顶层 analyze*/buildQfd 输入 palette 直传与 CoverFrameVisualTheme 超集桥接验证', () => {
  const swissPreset = SIGNATURE_DESIGN_FAMILY_PRESETS.swiss_optical_prism;
  const suzhouVisualTheme = {
    familyId: 'jiangnan_arch_ribbon',
    primary: 'rgb(27, 42, 74)',
    secondary: 'rgb(200, 135, 46)',
    opposite: 'rgb(168, 66, 50)',
    tintBg: 'rgb(245, 247, 251)',
    ruleLine: 'rgb(203, 210, 224)',
    cornerMotif: 'track_arc_ribbon',
  };

  const psmThemed = analyzeVanWestendorpPsm({
    records: HANGZHOU_PSM_RECORDS,
    palette: { familyId: 'song_celadon_hearth' },
  });
  assertDualVectorValid(psmThemed.svg, 'psm[input.palette]');
  assert.ok(psmThemed.svg.includes('rgb(35, 78, 82)'));
  assert.ok(psmThemed.svg.includes('id="sig-motif-jiangnan_fret"'));

  const bepThemed = analyzeSubsidyBreakEven({
    fixedDailyCost: 760,
    variableIngredientCost: 6.4,
    elderOutOfPocketPrice: 10,
    baseSubsidyPerMeal: 3,
    palette: swissPreset,
  });
  assertDualVectorValid(bepThemed.svg, 'bep[input.palette]');
  assert.ok(bepThemed.svg.includes(swissPreset.primary));
  assert.ok(bepThemed.svg.includes('id="sig-motif-optical_crosshair"'));

  const dceThemed = analyzeConjointWtp({
    attributes: AI_HEALTH_CONJOINT_ATTRS,
    choiceTasks: buildSyntheticAiHealthDceTasks(54),
    palette: swissPreset,
  });
  assertDualVectorValid(dceThemed.svg, 'dce[input.palette]');
  assert.ok(dceThemed.svg.includes(swissPreset.primary));
  assert.ok(dceThemed.svg.includes(swissPreset.secondary));
  assert.ok(dceThemed.svg.includes('id="sig-motif-optical_crosshair"'));

  const hurdleThemed = analyzeTwoPartHurdleSpend({
    observations: buildSuzhouMarathonHurdleSample(56),
    palette: suzhouVisualTheme,
  });
  assertDualVectorValid(hurdleThemed.svg, 'hurdle[visualTheme]');
  assert.ok(hurdleThemed.svg.includes(suzhouVisualTheme.primary));
  assert.ok(hurdleThemed.svg.includes(suzhouVisualTheme.secondary));
  assert.ok(hurdleThemed.svg.includes(suzhouVisualTheme.opposite));
  assert.ok(hurdleThemed.svg.includes('id="sig-motif-track_arc_ribbon"'));

  const shapleyThemed = analyzeShapleyDerivedIpa({
    ...buildShapleySyntheticSample(80),
    palette: suzhouVisualTheme,
  });
  assertDualVectorValid(shapleyThemed.svg, 'shapley[visualTheme]');
  assert.ok(shapleyThemed.svg.includes(suzhouVisualTheme.primary));
  assert.ok(shapleyThemed.svg.includes('id="sig-motif-track_arc_ribbon"'));

  const qfdThemed = buildQfdHouseOfQuality({
    whats: [
      { id: 'w1', label: '延迟退房衔接', weight: 55 },
      { id: 'w2', label: '完赛轨交接驳', weight: 45 },
    ],
    hows: [
      { id: 'h1', label: '分波次退房预约机制', targetSpec: '15:00分批退房' },
      { id: 'h2', label: '赛场直达古城区接驳巴士', targetSpec: '发车间隔<=5分钟' },
    ],
    relationships: [
      [9, 3],
      [3, 9],
    ],
    palette: suzhouVisualTheme,
  });
  assertDualVectorValid(qfdThemed.svg, 'qfd[visualTheme]');
  assert.ok(qfdThemed.svg.includes(suzhouVisualTheme.primary));
  assert.ok(qfdThemed.svg.includes(suzhouVisualTheme.secondary));
  assert.ok(qfdThemed.svg.includes('id="sig-motif-track_arc_ribbon"'));
});

test('CI-FE-62.60 — RAM-SEM 图与专属计量模型在三大封面视觉母体下跨引擎主辅色同步响应联测', () => {
  const ramSpec = buildSampleRamSemSpec();
  const svgs = SIGNATURE_DESIGN_FAMILY_IDS.map((familyId) => {
    const preset = SIGNATURE_DESIGN_FAMILY_PRESETS[familyId];
    const svg = renderRamSemSvg(ramSpec, undefined, {
      familyId,
      primary: preset.primary,
      secondary: preset.secondary,
      opposite: preset.accent,
      tintBg: preset.panelBg,
      ruleLine: preset.border,
      cornerMotif: preset.motif,
    });
    assertDualVectorValid(svg, `ram_sem[${familyId}]`);
    assert.ok(svg.includes(preset.primary), `RAM-SEM [${familyId}] 必须响应主色 ${preset.primary}`);
    assert.ok(svg.includes(preset.secondary), `RAM-SEM [${familyId}] 必须响应辅色 ${preset.secondary}`);
    return svg;
  });
  assert.equal(new Set(svgs).size, 3, '三大封面色系下的 RAM-SEM 矢量图必须各具专属色彩与母题几何');
});
