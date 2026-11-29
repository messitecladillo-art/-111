import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  CONJOINT_CARD_FATIGUE_WARNING_CODE,
  CONJOINT_MISSING_OPTOUT_WARNING_CODE,
  CONJOINT_POSITIVE_PRICE_WARNING_CODE,
  FSQCA_CROSSOVER_EPSILON,
  FSQCA_DEFAULT_CONSISTENCY_CUTOFF,
  FSQCA_DEFAULT_PRI_CUTOFF,
  FSQCA_NECESSITY_THRESHOLD,
  FSQCA_NECESSITY_WARNING_CODE,
  FSQCA_SYMBOLS,
  KANO_5X5_MATRIX,
  KANO_QR_THRESHOLD_PCT,
  KANO_QR_WARNING_CODE,
  PSM_DEFAULT_CALIPER_MULTIPLIER,
  PSM_IMBALANCE_WARNING_CODE,
  PSM_LOW_SUPPORT_WARNING_CODE,
  PSM_SMD_BALANCE_THRESHOLD,
  analyzeConjointUtilitiesAndWtp,
  analyzeFsqcaConfigurations,
  analyzeKanoDemandPairs,
  analyzePsmObservationalBalance,
  buildConjointWtpBooktabs,
  buildFsqcaBooktabs,
  buildKanoDemandBooktabs,
  buildPsmBalanceBooktabs,
  calibrateFuzzySetDirect,
  classifyKano5x5Cell,
} from '../lib/specialty-models-weaver.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPECIALTY_SOURCE_PATH = path.join(FRONTEND_ROOT, 'lib', 'specialty-models-weaver.ts');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const ZERO_P_ARTIFACT_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const RAW_BOLD_MARKDOWN_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{6}\b/u;
const QA_SLASH_TOKEN_RE = /Q\/A/iu;
const CAUSAL_OVERREACH_RE = /(?:导致|直接驱动|证明因果|彻底消除内生性)/u;
const FORBIDDEN_JARGON_RE =
  /(?:\bReAct\b|\bEpistemicGraph\b|\bDAG\b|\bBYOK\b|\bAtypica\b|\bBento\b|\bTraceback\b|算子|沙盒|提示词|大模型)/iu;

function assertSpecialtyExhibitHygiene(exhibit, label) {
  const combined = [
    exhibit.title,
    exhibit.caption,
    exhibit.headers.join(' '),
    exhibit.rows.map(r => r.join(' ')).join('\n'),
    exhibit.note,
    exhibit.markdown,
    exhibit.latexBooktabs,
    exhibit.warnings.join('\n'),
  ].join('\n');

  assert.doesNotMatch(combined, FORBIDDEN_BRACKETS_RE, `${label}: zero forbidden brackets`);
  assert.doesNotMatch(combined, ZERO_P_ARTIFACT_RE, `${label}: zero p=0 / p=0.000`);
  assert.doesNotMatch(combined, RAW_BOLD_MARKDOWN_RE, `${label}: zero raw **`);
  assert.doesNotMatch(combined, RAW_HEX_COLOR_RE, `${label}: zero #RRGGBB`);
  assert.doesNotMatch(combined, QA_SLASH_TOKEN_RE, `${label}: zero Q/A token`);
  assert.doesNotMatch(combined, CAUSAL_OVERREACH_RE, `${label}: zero causal overreach`);
  assert.doesNotMatch(combined, FORBIDDEN_JARGON_RE, `${label}: zero private jargon`);
  assert.match(exhibit.latexBooktabs, /\\toprule/u);
  assert.match(exhibit.latexBooktabs, /\\midrule/u);
  assert.match(exhibit.latexBooktabs, /\\bottomrule/u);
  assert.doesNotMatch(exhibit.latexBooktabs, /\\begin\{tabular\}\{[^}]*\|[^}]*\}/u);
}

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(prng) {
  const u1 = Math.max(1e-12, prng());
  const u2 = prng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// ============================================================================
// Part I: AST Dependency Leaf & Source Purity Checks (Tests 1–4)
// ============================================================================

test('1. AST static import check: specialty-models-weaver.ts depends solely on pure leaf modules (0 KB /agent impact)', () => {
  const src = fs.readFileSync(SPECIALTY_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('specialty-models-weaver.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const specifiers = [];
  sf.forEachChild(node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
  });
  assert.deepEqual(specifiers.sort(), ['./empirical-exhibit-weaver.ts', './inference.ts']);
  assert.equal(src.includes('\r'), false, 'specialty-models-weaver.ts must use pure LF line endings');
});

test('2. AST error literal purity check: 100% of throw sites in specialty-models-weaver.ts are pure de-technicalized Chinese', () => {
  const src = fs.readFileSync(SPECIALTY_SOURCE_PATH, 'utf8');
  const sf = ts.createSourceFile('specialty-models-weaver.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const throws = [];
  function visit(node) {
    if (ts.isThrowStatement(node) && node.expression) {
      const text = node.expression.getText(sf);
      throws.push(text);
      assert.doesNotMatch(text, FORBIDDEN_JARGON_RE);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(text, ZERO_P_ARTIFACT_RE);
      assert.doesNotMatch(text, QA_SLASH_TOKEN_RE);
      assert.match(text, /[\u4e00-\u9fa5]/u);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.ok(throws.length >= 24, `Expected >= 24 validation throw sites, got ${throws.length}`);
});

test('3. exported cross-stack constants and warning codes match Wave 35 Champion contract', () => {
  assert.equal(KANO_QR_THRESHOLD_PCT, 15.0);
  assert.equal(KANO_QR_WARNING_CODE, 'KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE');
  assert.equal(FSQCA_CROSSOVER_EPSILON, 0.001);
  assert.equal(FSQCA_NECESSITY_THRESHOLD, 0.90);
  assert.equal(FSQCA_DEFAULT_CONSISTENCY_CUTOFF, 0.80);
  assert.equal(FSQCA_DEFAULT_PRI_CUTOFF, 0.70);
  assert.equal(FSQCA_NECESSITY_WARNING_CODE, 'FSQCA_NECESSARY_CONDITION_DETECTED');
  assert.deepEqual(FSQCA_SYMBOLS, {
    corePresent: '●',
    peripheralPresent: '•',
    coreAbsent: '⊗',
    peripheralAbsent: '⊙',
    dontCare: '—',
  });
  assert.equal(CONJOINT_POSITIVE_PRICE_WARNING_CODE, 'CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY');
  assert.equal(CONJOINT_MISSING_OPTOUT_WARNING_CODE, 'CONJOINT_MISSING_OPTOUT_BASELINE');
  assert.equal(PSM_SMD_BALANCE_THRESHOLD, 0.10);
  assert.equal(PSM_DEFAULT_CALIPER_MULTIPLIER, 0.2);
  assert.equal(PSM_IMBALANCE_WARNING_CODE, 'PSM_COVARIATE_IMBALANCE_DETECTED');
});

test('4. full source scan of specialty-models-weaver.ts has zero Q/A, zero #RRGGBB, and zero banned causal claims', () => {
  const src = fs.readFileSync(SPECIALTY_SOURCE_PATH, 'utf8');
  assert.doesNotMatch(src, QA_SLASH_TOKEN_RE);
  assert.doesNotMatch(src, RAW_HEX_COLOR_RE);
  assert.doesNotMatch(src, CAUSAL_OVERREACH_RE);
  assert.doesNotMatch(src, ZERO_P_ARTIFACT_RE);
});

// ============================================================================
// Part II: M09 KANO 5×5 Demand Pairs & Better–Worse Booktabs (Tests 5–13)
// ============================================================================

test('5. classifyKano5x5Cell verifies all 25 cells of the canonical Berger/Kano 5×5 matrix', () => {
  const expected = [
    ['Q', 'A', 'A', 'A', 'O'],
    ['R', 'I', 'I', 'I', 'M'],
    ['R', 'I', 'I', 'I', 'M'],
    ['R', 'I', 'I', 'I', 'M'],
    ['R', 'R', 'R', 'R', 'Q'],
  ];
  assert.deepEqual(KANO_5X5_MATRIX, expected);
  for (let f = 1; f <= 5; f++) {
    for (let d = 1; d <= 5; d++) {
      assert.equal(classifyKano5x5Cell(f, d), expected[f - 1][d - 1]);
    }
  }
});

test('6. analyzeKanoDemandPairs computes exact M/O/A/I/R/Q counts, Better, and Worse from paired 1..5 answers', () => {
  // 20 responses: 8 Must-be (2,5), 5 One-dimensional (1,5), 4 Attractive (1,3), 2 Indifferent (3,3), 1 Reverse (4,1)
  const functional = [
    2, 2, 2, 2, 2, 2, 2, 2,
    1, 1, 1, 1, 1,
    1, 1, 1, 1,
    3, 3,
    4,
  ];
  const dysfunctional = [
    5, 5, 5, 5, 5, 5, 5, 5,
    5, 5, 5, 5, 5,
    3, 3, 3, 3,
    3, 3,
    1,
  ];
  const res = analyzeKanoDemandPairs({
    items: [{ name: '明厨亮灶食安溯源', functional, dysfunctional }],
  });
  const it = res.items[0];
  assert.equal(it.validN, 20);
  assert.deepEqual(it.counts, { M: 8, O: 5, A: 4, I: 2, R: 1, Q: 0 });
  assert.equal(it.dominantCategory, 'M');
  // denom = A+O+M+I = 19; Better = (4+5)/19 = 9/19; Worse = -(5+8)/19 = -13/19
  assert.ok(Math.abs(it.better - 9 / 19) < 1e-12);
  assert.ok(Math.abs(it.worse - (-13 / 19)) < 1e-12);
  assert.equal(it.qrRatePct, 5.0);
  assert.equal(res.warningCodes.length, 0);
});

test('7. scalePolarity 5_like_to_1_dislike maps reversed 5..1 numeric coding to identical KANO classification', () => {
  const f15 = [1, 1, 1, 1, 2, 2, 2, 3, 3, 3];
  const d15 = [5, 5, 3, 3, 5, 5, 3, 3, 3, 3];
  const f51 = f15.map(v => 6 - v);
  const d51 = d15.map(v => 6 - v);

  const a = analyzeKanoDemandPairs({ items: [{ name: '属性甲', functional: f15, dysfunctional: d15 }] });
  const b = analyzeKanoDemandPairs({
    items: [{ name: '属性甲', functional: f51, dysfunctional: d51, scalePolarity: '5_like_to_1_dislike' }],
  });
  assert.deepEqual(a.items[0].counts, b.items[0].counts);
  assert.equal(a.items[0].better, b.items[0].better);
  assert.equal(a.items[0].worse, b.items[0].worse);
});

test('8. Chinese five-anchor KANO verbal labels (with or without numeric prefixes) parse cleanly', () => {
  const functional = [
    '1. 我很喜欢', '非常喜欢', '喜欢', '2、理应如此', '理所当然',
    '3. 无所谓', '中立', '4. 勉强接受', '可以忍受', '我很不喜欢',
  ];
  const dysfunctional = [
    '5. 我很不喜欢', '不喜欢', '无所谓', '我很不喜欢', '不满意',
    '无所谓', '一般', '无所谓', '勉强接受', '我很喜欢',
  ];
  const res = analyzeKanoDemandPairs({
    items: [{ name: '方言语音播报引导', functional, dysfunctional }],
  });
  assert.equal(res.items[0].validN, 10);
  assert.equal(res.items[0].counts.O, 2);
  assert.equal(res.items[0].counts.A, 1);
  assert.equal(res.items[0].counts.M, 2);
  assert.equal(res.items[0].counts.I, 4);
  assert.equal(res.items[0].counts.R, 1);
});

test('9. pre-tallied counts mode matches paired micro-data mode identically', () => {
  const counts = { M: 30, O: 25, A: 20, I: 20, R: 3, Q: 2 };
  const res = analyzeKanoDemandPairs({
    items: [{ name: '夜间延时取货柜', counts }],
  });
  assert.equal(res.items[0].validN, 100);
  assert.equal(res.items[0].dominantCategory, 'M');
  assert.ok(Math.abs(res.items[0].better - 45 / 95) < 1e-12);
  assert.ok(Math.abs(res.items[0].worse - (-55 / 95)) < 1e-12);
});

test('10. Q + R >= 15.0% exact boundary triggers KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE while 14.0% stays clean', () => {
  const at15 = analyzeKanoDemandPairs({
    items: [{ name: '问题题干属性', counts: { M: 25, O: 20, A: 20, I: 20, R: 9, Q: 6 } }], // 15 / 100 = 15.0%
  });
  assert.equal(at15.items[0].exceedsQrThreshold, true);
  assert.ok(at15.warningCodes.includes(KANO_QR_WARNING_CODE));

  const at14 = analyzeKanoDemandPairs({
    items: [{ name: '合规题干属性', counts: { M: 26, O: 20, A: 20, I: 20, R: 8, Q: 6 } }], // 14 / 100 = 14.0%
  });
  assert.equal(at14.items[0].exceedsQrThreshold, false);
  assert.equal(at14.warningCodes.length, 0);
});

test('11. Better–Worse four-quadrant partitioning classifies Must-be, One-dimensional, Attractive, and Indifferent attributes', () => {
  const res = analyzeKanoDemandPairs({
    items: [
      { name: '食安封签完好', counts: { M: 65, O: 10, A: 5, I: 18, R: 1, Q: 1 } },
      { name: '准点履约保障', counts: { M: 25, O: 50, A: 10, I: 13, R: 1, Q: 1 } },
      { name: '节气养生小卡片', counts: { M: 5, O: 15, A: 55, I: 23, R: 1, Q: 1 } },
      { name: '外袋配色定制', counts: { M: 5, O: 5, A: 10, I: 78, R: 1, Q: 1 } },
    ],
  });
  assert.match(res.items[0].quadrantLabel, /必备底线象限/u);
  assert.match(res.items[1].quadrantLabel, /关键期望象限/u);
  assert.match(res.items[2].quadrantLabel, /魅力增值象限/u);
  assert.match(res.items[3].quadrantLabel, /无差异次要象限/u);
});

test('12. buildKanoDemandBooktabs weaves 10-column Markdown and LaTeX Booktabs cleanly', () => {
  const tbl = buildKanoDemandBooktabs({
    items: [
      { name: '一键人工客服兜底', counts: { M: 42, O: 28, A: 14, I: 12, R: 2, Q: 2 } },
      { name: '家属异常读数提醒', counts: { M: 18, O: 36, A: 28, I: 15, R: 2, Q: 1 } },
    ],
  });
  assert.equal(tbl.headers.length, 10);
  assert.equal(tbl.rows.length, 2);
  assert.match(tbl.note, /严禁以单向李克特量表均值替代双向配对判别/u);
  assertSpecialtyExhibitHygiene(tbl, 'KANO Booktabs');
});

test('13. invalid KANO inputs throw pure Chinese validation errors', () => {
  assert.throws(() => classifyKano5x5Cell(0, 3), /1 至 5/u);
  assert.throws(() => analyzeKanoDemandPairs({ items: [] }), /至少提供一项/u);
  assert.throws(
    () => analyzeKanoDemandPairs({ items: [{ name: '样本过少项', counts: { M: 2, O: 2, A: 1, I: 1, R: 0, Q: 0 } }] }),
    /不足 10 份/u,
  );
  assert.throws(
    () => analyzeKanoDemandPairs({ items: [{ name: '错位项', functional: [1, 2, 3], dysfunctional: [4, 5] }] }),
    /长度不一致/u,
  );
});

// ============================================================================
// Part III: M14 fsQCA Direct Calibration & Configurational Booktabs (Tests 14–23)
// ============================================================================

test('14. calibrateFuzzySetDirect executes 0.95/0.50/0.05 log-odds calibration and nudges exact 0.50 crossover to 0.501', () => {
  const cal = calibrateFuzzySetDirect([1, 2, 3, 4, 5], {
    fullMembership: 5,
    crossover: 3,
    fullNonMembership: 1,
  });
  assert.ok(Math.abs(cal.memberships[4] - 0.95) < 1e-6);
  assert.ok(Math.abs(cal.memberships[0] - 0.05) < 1e-6);
  assert.equal(cal.memberships[2], 0.501, 'Exact crossover 3 -> raw 0.50 must be nudged to 0.501');
  assert.equal(cal.adjustedCrossoverCount, 1);
  assert.equal(cal.memberships.some(m => Math.abs(m - 0.5) < 1e-9), false);
});

test('15. calibrateFuzzySetDirect auto-derives 95%/50%/5% quantile anchors monotonically when anchors are omitted', () => {
  const raw = Array.from({ length: 41 }, (_, i) => i * 2.5);
  const cal = calibrateFuzzySetDirect(raw);
  assert.ok(cal.anchors.fullMembership > cal.anchors.crossover);
  assert.ok(cal.anchors.crossover > cal.anchors.fullNonMembership);
  for (let i = 1; i < cal.memberships.length; i++) {
    if (Math.abs(cal.memberships[i - 1] - 0.501) > 1e-6 && Math.abs(cal.memberships[i] - 0.501) > 1e-6) {
      assert.ok(cal.memberships[i] >= cal.memberships[i - 1]);
    }
  }
  assert.equal(cal.memberships.some(m => Math.abs(m - 0.5) < 1e-9), false);
});

test('16. alreadyCalibrated fuzzy inputs also nudge exact 0.50 to 0.501 so sum of truth-table frequencies equals n', () => {
  const c1 = [0.9, 0.5, 0.85, 0.1, 0.2, 0.9, 0.8, 0.15, 0.5, 0.92, 0.88, 0.12];
  const c2 = [0.85, 0.5, 0.9, 0.2, 0.15, 0.88, 0.82, 0.1, 0.2, 0.9, 0.86, 0.18];
  const y = [0.92, 0.6, 0.88, 0.15, 0.12, 0.91, 0.85, 0.14, 0.25, 0.93, 0.89, 0.16];

  const res = analyzeFsqcaConfigurations({
    outcomeName: '高复购采纳',
    outcomeValues: y,
    outcomeAlreadyCalibrated: true,
    conditions: [
      { name: '规则透明', values: c1, alreadyCalibrated: true },
      { name: '人工兜底', values: c2, alreadyCalibrated: true },
    ],
  });
  assert.equal(res.totalCrossoverAdjusted, 3);
  const totalAssigned = res.truthTable.reduce((acc, r) => acc + r.frequency, 0);
  assert.equal(totalAssigned, c1.length, 'Every respondent must belong (>0.5) to exactly one truth-table row');
});

test('17. necessity analysis (>= 0.90) triggers FSQCA_NECESSARY_CONDITION_DETECTED when a condition is a superset of Y', () => {
  const n = 30;
  // C1 is always >= Y -> min(C1, Y) === Y -> necessity consistency === 1.00 >= 0.90
  const y = Array.from({ length: n }, (_, i) => (i < 15 ? 0.85 : 0.15));
  const c1 = Array.from({ length: n }, (_, i) => (i < 22 ? 0.92 : 0.25));
  const c2 = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 0.88 : 0.18));

  const res = analyzeFsqcaConfigurations({
    outcomeName: '持续留存高水平集合',
    outcomeValues: y,
    outcomeAlreadyCalibrated: true,
    conditions: [
      { name: '食安信任底线', values: c1, alreadyCalibrated: true },
      { name: '社区补贴力度', values: c2, alreadyCalibrated: true },
    ],
  });
  assert.ok(res.necessaryConditions.includes('食安信任底线'));
  assert.ok(res.warningCodes.includes(FSQCA_NECESSITY_WARNING_CODE));
});

test('18. truth table PRI gate (>= 0.70) filters out simultaneous-subset ambiguous rows even when rawConsistency >= 0.80', () => {
  // Construct cases in corner (1, 1) where cornerMem = 0.45 and Y = 0.501 (1-Y = 0.499),
  // plus high cornerMem = 0.55 where Y = 0.49, producing high min(X,Y)/X yet low PRI!
  const c1 = new Array(20).fill(0.55);
  const c2 = new Array(20).fill(0.55);
  const y = new Array(20).fill(0.48); // min(0.55, 0.48) = 0.48 -> rawCons = 0.48/0.55 = 0.873 >= 0.80, but min(X,Y,1-Y)=0.48 -> PRI = 0!

  const res = analyzeFsqcaConfigurations({
    outcomeValues: y,
    outcomeAlreadyCalibrated: true,
    conditions: [
      { name: '条件甲', values: c1, alreadyCalibrated: true },
      { name: '条件乙', values: c2, alreadyCalibrated: true },
    ],
  });
  const corner11 = res.truthTable.find(r => r.cornerKey === '11');
  assert.ok(corner11);
  assert.ok(corner11.rawConsistency >= 0.80);
  assert.ok(corner11.pri < 0.70);
  assert.equal(corner11.included, false, 'PRI < 0.70 must reject ambiguous simultaneous subset corner');
});

test('19. Boolean minimization recovers equifinal configurations (S1, S2) with valid coverage & consistency bounds', () => {
  // Two equifinal paths to high Y: Path 1 = C1 * C2 (regardless of C3); Path 2 = ~C1 * C3 * ~C2
  const rows = [];
  // 8 cases of (1, 1, 1) -> Y high
  for (let i = 0; i < 8; i++) rows.push({ c1: 0.92, c2: 0.90, c3: 0.88, y: 0.94 });
  // 8 cases of (1, 1, 0) -> Y high (merges with 111 to eliminate C3 -> C1 * C2!)
  for (let i = 0; i < 8; i++) rows.push({ c1: 0.91, c2: 0.89, c3: 0.12, y: 0.92 });
  // 8 cases of (0, 0, 1) -> Y high
  for (let i = 0; i < 8; i++) rows.push({ c1: 0.08, c2: 0.10, c3: 0.93, y: 0.91 });
  // 12 cases of (0, 0, 0) -> Y low
  for (let i = 0; i < 12; i++) rows.push({ c1: 0.10, c2: 0.12, c3: 0.09, y: 0.08 });

  const tbl = buildFsqcaBooktabs({
    outcomeName: '高满意度转化',
    outcomeValues: rows.map(r => r.y),
    outcomeAlreadyCalibrated: true,
    frequencyCutoff: 2,
    conditions: [
      { name: '流程便捷', values: rows.map(r => r.c1), alreadyCalibrated: true },
      { name: '规则透明', values: rows.map(r => r.c2), alreadyCalibrated: true },
      { name: '社工帮办', values: rows.map(r => r.c3), alreadyCalibrated: true },
    ],
  });

  assert.equal(tbl.configurations.length, 2);
  assert.ok(tbl.solutionConsistency >= 0.85);
  assert.ok(tbl.solutionCoverage >= 0.75);
  // Path covering C1*C2 must mark 社工帮办 as '—' (dontCare)
  const pathC1C2 = tbl.configurations.find(c => c.roles['社工帮办'] === 'dontCare');
  assert.ok(pathC1C2, 'Quine-McCluskey must simplify (1,1,1)+(1,1,0) into C1*C2 with C3 = —');
  assert.equal(pathC1C2.symbols['流程便捷'], '●');
  assert.equal(pathC1C2.symbols['社工帮办'], '—');
  for (const cfg of tbl.configurations) {
    assert.ok(cfg.uniqueCoverage <= cfg.rawCoverage + 1e-9);
    assert.ok(cfg.rawCoverage <= tbl.solutionCoverage + 1e-9);
  }
  assertSpecialtyExhibitHygiene(tbl, 'fsQCA raw Booktabs');
});

test('20. buildFsqcaBooktabs precomputed mode renders all 5 standard Fiss symbols (● / • / ⊗ / ⊙ / —)', () => {
  const tbl = buildFsqcaBooktabs({
    mode: 'precomputed',
    outcomeName: '县域闪电仓高频复购',
    conditionNames: ['温控完好', '夜间供给', '运费补贴', '缺货预警'],
    configurations: [
      {
        pathId: '品质主导型 S1',
        roles: { 温控完好: 'corePresent', 夜间供给: 'peripheralPresent', 运费补贴: 'coreAbsent', 缺货预警: 'dontCare' },
        consistency: 0.892,
        rawCoverage: 0.418,
        uniqueCoverage: 0.215,
      },
      {
        pathId: '夜急补位型 S2',
        roles: { 温控完好: 'dontCare', 夜间供给: 'corePresent', 运费补贴: 'peripheralAbsent', 缺货预警: 'corePresent' },
        consistency: 0.864,
        rawCoverage: 0.362,
        uniqueCoverage: 0.159,
      },
    ],
    solutionConsistency: 0.879,
    solutionCoverage: 0.577,
  });

  const md = tbl.markdown;
  for (const sym of ['●', '•', '⊗', '⊙', '—']) {
    assert.ok(md.includes(sym), `Expected Fiss symbol ${sym} in fsQCA table`);
  }
  assertSpecialtyExhibitHygiene(tbl, 'fsQCA precomputed Booktabs');
});

test('21. buildFsqcaBooktabs precomputed mode with necessaryConditions emits FSQCA_NECESSARY_CONDITION_DETECTED', () => {
  const tbl = buildFsqcaBooktabs({
    mode: 'precomputed',
    outcomeName: '高留存',
    conditionNames: ['食品安全', '配送速度'],
    necessaryConditions: ['食品安全'],
    configurations: [
      { roles: { 食品安全: 'corePresent', 配送速度: 'peripheralPresent' }, consistency: 0.91, rawCoverage: 0.62, uniqueCoverage: 0.62 },
    ],
    solutionConsistency: 0.91,
    solutionCoverage: 0.62,
  });
  assert.ok(tbl.warningCodes.includes(FSQCA_NECESSITY_WARNING_CODE));
});

test('22. fsQCA footnote explains 0.501 anti-drop calibration and asymmetric equifinality without causal overreach', () => {
  const tbl = buildFsqcaBooktabs({
    mode: 'precomputed',
    outcomeName: '高采纳',
    conditionNames: ['易用感知', '亲属支持'],
    configurations: [
      { roles: { 易用感知: 'corePresent', 亲属支持: 'corePresent' }, consistency: 0.88, rawCoverage: 0.54, uniqueCoverage: 0.54 },
    ],
    solutionConsistency: 0.88,
    solutionCoverage: 0.54,
  });
  assert.match(tbl.note, /0\.501/u);
  assert.match(tbl.note, /殊途同归/u);
  assert.doesNotMatch(tbl.note, CAUSAL_OVERREACH_RE);
});

test('23. invalid fsQCA calibration and truth-table thresholds throw pure Chinese errors', () => {
  assert.throws(() => calibrateFuzzySetDirect([1, 2, 3]), /至少包含 5 个/u);
  assert.throws(
    () => calibrateFuzzySetDirect([1, 2, 3, 4, 5], { fullMembership: 2, crossover: 3, fullNonMembership: 1 }),
    /完全隶属阈值 > 交叉点阈值 > 完全不隶属阈值/u,
  );
  assert.throws(
    () =>
      analyzeFsqcaConfigurations({
        outcomeValues: new Array(15).fill(0.8),
        outcomeAlreadyCalibrated: true,
        consistencyCutoff: 0.65,
        conditions: [
          { name: 'A', values: new Array(15).fill(0.7), alreadyCalibrated: true },
          { name: 'B', values: new Array(15).fill(0.6), alreadyCalibrated: true },
        ],
      }),
    /不低于 0\.75/u,
  );
});

// ============================================================================
// Part IV: M10 Conjoint Part-Worths, Relative Importance & WTP (Tests 24–31)
// ============================================================================

test('24. analyzeConjointUtilitiesAndWtp computes exact 100.0% relative importances and WTP = -β_attr / β_price', () => {
  const res = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: -0.08,
    currencyUnit: '元/餐',
    hasOptOutBaseline: true,
    optOutUtility: -0.42,
    attributes: [
      {
        name: '配餐保温方式',
        levels: [
          { level: '普通餐盒（参照）', partWorth: 0, isReference: true },
          { level: '恒温热链锁鲜盒', partWorth: 0.48, se: 0.06 }, // range = 0.48, WTP = +6.00
        ],
      },
      {
        name: '营养配比标识',
        levels: [
          { level: '无专项标识（参照）', partWorth: 0, isReference: true },
          { level: '低盐低糖定量标识', partWorth: 0.32, se: 0.05 }, // range = 0.32, WTP = +4.00
        ],
      },
    ],
  });

  // Total range = 0.48 + 0.32 = 0.80 -> importances = 60.0% and 40.0%
  assert.ok(Math.abs(res.totalImportancePct - 100.0) < 1e-12);
  assert.ok(Math.abs(res.attributes[0].relativeImportancePct - 60.0) < 1e-12);
  assert.ok(Math.abs(res.attributes[1].relativeImportancePct - 40.0) < 1e-12);
  assert.ok(Math.abs((res.attributes[0].levels[1].wtp ?? 0) - 6.0) < 1e-12);
  assert.ok(Math.abs((res.attributes[1].levels[1].wtp ?? 0) - 4.0) < 1e-12);
  assert.equal(res.warningCodes.length, 0);
});

test('25. zero-centered effects-coded part-worths with explicit isReference compute differential WTP relative to baseline', () => {
  const res = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: -0.10,
    hasOptOutBaseline: true,
    attributes: [
      {
        name: '配送时效',
        levels: [
          { level: '45分钟送达', partWorth: -0.30, isReference: true },
          { level: '25分钟准时达', partWorth: 0.30 }, // diff = +0.60 -> WTP = +6.00
        ],
      },
    ],
  });
  assert.ok(Math.abs((res.attributes[0].levels[1].wtp ?? 0) - 6.0) < 1e-12);
  assert.equal(res.attributes[0].levels[0].wtp, 0);
});

test('26. positive or zero price slope triggers CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY and guards division by zero', () => {
  const posPrice = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: 0.04,
    hasOptOutBaseline: true,
    attributes: [
      { name: '包装材质', levels: [{ level: '基础装', partWorth: 0 }, { level: '礼盒装', partWorth: 0.4 }] },
    ],
  });
  assert.equal(posPrice.priceSlopeAnomaly, true);
  assert.ok(posPrice.warningCodes.includes(CONJOINT_POSITIVE_PRICE_WARNING_CODE));

  const zeroPrice = buildConjointWtpBooktabs({
    priceSlopeBeta: 0,
    hasOptOutBaseline: true,
    attributes: [
      { name: '包装材质', levels: [{ level: '基础装', partWorth: 0 }, { level: '礼盒装', partWorth: 0.4 }] },
    ],
  });
  assert.ok(zeroPrice.warningCodes.includes(CONJOINT_POSITIVE_PRICE_WARNING_CODE));
  assert.equal(zeroPrice.analysis.attributes[0].levels[1].wtp, null);
  assert.match(zeroPrice.markdown, /斜率异常不适用/u);
});

test('27. omitting opt-out baseline triggers CONJOINT_MISSING_OPTOUT_BASELINE warning', () => {
  const noOpt = buildConjointWtpBooktabs({
    priceSlopeBeta: -0.05,
    hasOptOutBaseline: false,
    attributes: [
      { name: '售后退换', levels: [{ level: '到店退换', partWorth: 0 }, { level: '上门免运费退换', partWorth: 0.35 }] },
    ],
  });
  assert.ok(noOpt.warningCodes.includes(CONJOINT_MISSING_OPTOUT_WARNING_CODE));
  assert.match(noOpt.note, /CONJOINT_MISSING_OPTOUT_BASELINE/u);
  assertSpecialtyExhibitHygiene(noOpt, 'Conjoint missing opt-out Booktabs');
});

test('28. supplying optOutUtility automatically sets hasOptOutBaseline = true with zero opt-out warning', () => {
  const withOptUtil = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: -0.06,
    optOutUtility: -0.25,
    attributes: [
      { name: '预约渠道', levels: [{ level: '电话预约', partWorth: 0 }, { level: '小程序一键续订', partWorth: 0.3 }] },
    ],
  });
  assert.equal(withOptUtil.hasOptOutBaseline, true);
  assert.equal(withOptUtil.warningCodes.includes(CONJOINT_MISSING_OPTOUT_WARNING_CODE), false);
});

test('29. cardsPerRespondent > 15 triggers CONJOINT_CARD_FATIGUE_RISK while <= 15 stays clean', () => {
  const fatigued = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: -0.05,
    hasOptOutBaseline: true,
    cardsPerRespondent: 18,
    attributes: [
      { name: '属性A', levels: [{ level: 'L1', partWorth: 0 }, { level: 'L2', partWorth: 0.25 }] },
    ],
  });
  assert.ok(fatigued.warningCodes.includes(CONJOINT_CARD_FATIGUE_WARNING_CODE));

  const clean = analyzeConjointUtilitiesAndWtp({
    priceSlopeBeta: -0.05,
    hasOptOutBaseline: true,
    cardsPerRespondent: 12,
    attributes: [
      { name: '属性A', levels: [{ level: 'L1', partWorth: 0 }, { level: 'L2', partWorth: 0.25 }] },
    ],
  });
  assert.equal(clean.warningCodes.length, 0);
});

test('30. buildConjointWtpBooktabs renders clean 6-column Markdown and LaTeX Booktabs with continuous price row', () => {
  const tbl = buildConjointWtpBooktabs({
    n: 540,
    priceSlopeBeta: -0.0625,
    priceSlopeSe: 0.0082,
    currencyUnit: '元/单',
    hasOptOutBaseline: true,
    attributes: [
      {
        name: '冷链温控签',
        levels: [
          { level: '普通封签', partWorth: 0, se: 0, isReference: true },
          { level: '变色温控溯源签', partWorth: 0.375, se: 0.041 },
        ],
      },
      {
        name: '超时赔付机制',
        levels: [
          { level: '人工申诉赔付', partWorth: 0, se: 0, isReference: true },
          { level: '超时自动退券', partWorth: 0.250, se: 0.038 },
        ],
      },
    ],
  });
  assert.equal(tbl.headers.length, 6);
  assert.equal(tbl.rows.length, 5); // 2 + 2 + price row
  assert.equal(tbl.rows[1][5], '+6.00');
  assert.equal(tbl.rows[3][5], '+4.00');
  assertSpecialtyExhibitHygiene(tbl, 'Conjoint clean Booktabs');
});

test('31. invalid Conjoint inputs throw pure Chinese errors', () => {
  assert.throws(() => analyzeConjointUtilitiesAndWtp({ attributes: [], priceSlopeBeta: -0.1 }), /至少需要包含 1 个/u);
  assert.throws(
    () =>
      analyzeConjointUtilitiesAndWtp({
        priceSlopeBeta: -0.1,
        attributes: [{ name: '单水平属性', levels: [{ level: '唯一水平', partWorth: 0.2 }] }],
      }),
    /至少需要包含 2 个属性水平/u,
  );
  assert.throws(
    () =>
      analyzeConjointUtilitiesAndWtp({
        priceSlopeBeta: -0.1,
        attributes: [{ name: '零极差属性', levels: [{ level: '甲', partWorth: 0 }, { level: '乙', partWorth: 0 }] }],
      }),
    /极差均为零/u,
  );
});

// ============================================================================
// Part V: M15 Observational PSM Caliper Matching & |SMD| < 0.10 (Tests 32–40)
// ============================================================================

test('32. analyzePsmObservationalBalance reduces confounded |SMD| below 0.10 and recovers true ATT on micro-data', () => {
  const prng = makePrng(202635);
  const n = 340;
  const z1 = [];
  const z2 = [];
  const treatment = [];
  const outcome = [];

  for (let i = 0; i < n; i++) {
    const c1 = randNormal(prng);
    const c2 = randNormal(prng);
    const logitP = -0.3 + 0.85 * c1 - 0.65 * c2;
    const p = 1 / (1 + Math.exp(-logitP));
    const t = prng() < p ? 1 : 0;
    // True conditional ATT = +1.50, while confounders c1 (+1.2) and c2 (-0.9) bias naive difference upwards!
    const y = 2.0 + 1.50 * t + 1.20 * c1 - 0.90 * c2 + 0.6 * randNormal(prng);
    z1.push(c1);
    z2.push(c2);
    treatment.push(t);
    outcome.push(y);
  }

  const res = analyzePsmObservationalBalance({
    treatmentName: '参与社区长者数字帮办',
    outcomeName: '独立操作准确度评分',
    treatment,
    outcome,
    covariates: [
      { name: '受教育年限标准化分', values: z1 },
      { name: '基础慢病数量指数', values: z2 },
    ],
  });

  assert.ok(res.maxAbsSmdBefore > 0.45, `Expected strong pre-matching bias, got ${res.maxAbsSmdBefore}`);
  assert.ok(res.maxAbsSmdAfter < 0.10, `Expected post-matching |SMD| < 0.10, got ${res.maxAbsSmdAfter}`);
  assert.equal(res.allCovariatesBalanced, true);
  assert.equal(res.warningCodes.includes(PSM_IMBALANCE_WARNING_CODE), false);
  // Matched ATT should be much closer to true 1.50 than naive unmatched difference
  assert.ok(Math.abs(res.att.estimate - 1.50) < Math.abs(res.unmatchedDiff.estimate - 1.50));
  assert.ok(Math.abs(res.att.estimate - 1.50) < 0.35);
});

test('33. PSM withReplacement option and caliperMultiplier parameter operate deterministically', () => {
  const prng = makePrng(7788);
  const n = 160;
  const cov = Array.from({ length: n }, () => randNormal(prng));
  const treatment = cov.map(x => (prng() < 1 / (1 + Math.exp(-(0.6 * x))) ? 1 : 0));
  const outcome = cov.map((x, i) => 1.0 * treatment[i] + 0.8 * x + 0.5 * randNormal(prng));

  const r1 = analyzePsmObservationalBalance({
    treatment,
    outcome,
    covariates: [{ name: '收入水平', values: cov }],
    withReplacement: true,
    caliperMultiplier: 0.25,
  });
  const r2 = analyzePsmObservationalBalance({
    treatment,
    outcome,
    covariates: [{ name: '收入水平', values: cov }],
    withReplacement: true,
    caliperMultiplier: 0.25,
  });
  assert.deepEqual(r1.att, r2.att);
  assert.ok(r1.commonSupportRatePct > 50 && r1.commonSupportRatePct <= 100);
});

test('34. residual post-matching |SMD| >= 0.10 triggers PSM_COVARIATE_IMBALANCE_DETECTED warning', () => {
  const imbalanced = buildPsmBalanceBooktabs({
    mode: 'summary',
    treatmentName: '高频会员订阅',
    outcomeName: '月均消费额',
    nTreated: 120,
    nControl: 180,
    nMatchedPairs: 105,
    commonSupportRatePct: 88.5,
    covariateBalance: [
      {
        name: '年龄',
        treatedMeanBefore: 31.2,
        controlMeanBefore: 38.6,
        treatedMeanAfter: 33.4,
        controlMeanAfter: 33.8,
        smdBefore: -0.68,
        smdAfter: -0.04,
        biasReductionPct: 94.1,
        balanced: true,
      },
      {
        name: '既往网购年限',
        treatedMeanBefore: 6.8,
        controlMeanBefore: 4.1,
        treatedMeanAfter: 6.2,
        controlMeanAfter: 5.7,
        smdBefore: 0.82,
        smdAfter: 0.145, // >= 0.10!
        biasReductionPct: 82.3,
        balanced: false,
      },
    ],
    unmatchedDiff: { estimate: 48.5, se: 6.2 },
    att: { estimate: 26.4, se: 5.8 },
  });

  assert.equal(imbalanced.analysis.allCovariatesBalanced, false);
  assert.deepEqual(imbalanced.analysis.imbalancedCovariates, ['既往网购年限']);
  assert.ok(imbalanced.warningCodes.includes(PSM_IMBALANCE_WARNING_CODE));
  assert.match(imbalanced.markdown, /未达平衡/u);
  assertSpecialtyExhibitHygiene(imbalanced, 'PSM imbalanced summary Booktabs');
});

test('35. commonSupportRatePct < 70.0% triggers PSM_LOW_COMMON_SUPPORT_RATE warning', () => {
  const lowSup = analyzePsmObservationalBalance({
    mode: 'summary',
    treatmentName: '试点接触',
    outcomeName: '满意度',
    nTreated: 80,
    nControl: 120,
    nMatchedPairs: 48,
    commonSupportRatePct: 62.4,
    covariateBalance: [
      {
        name: '教育程度',
        treatedMeanBefore: 3.5,
        controlMeanBefore: 2.9,
        treatedMeanAfter: 3.2,
        controlMeanAfter: 3.18,
        smdBefore: 0.55,
        smdAfter: 0.02,
        biasReductionPct: 96.4,
        balanced: true,
      },
    ],
    unmatchedDiff: { estimate: 0.62, se: 0.11 },
    att: { estimate: 0.38, se: 0.12 },
  });
  assert.ok(lowSup.warningCodes.includes(PSM_LOW_SUPPORT_WARNING_CODE));
});

test('36. summary-mode buildPsmBalanceBooktabs renders complete 7-column balance & ATT rows', () => {
  const tbl = buildPsmBalanceBooktabs({
    mode: 'summary',
    treatmentName: '适老语音导览使用',
    outcomeName: '重游意愿评分',
    nTreated: 150,
    nControl: 210,
    nMatchedPairs: 138,
    commonSupportRatePct: 91.2,
    covariateBalance: [
      {
        name: '周岁年龄',
        treatedMeanBefore: 66.4,
        controlMeanBefore: 70.2,
        treatedMeanAfter: 67.8,
        controlMeanAfter: 68.1,
        smdBefore: -0.52,
        smdAfter: -0.041,
        biasReductionPct: 92.1,
        balanced: true,
      },
    ],
    unmatchedDiff: { estimate: 0.74, se: 0.09, p: 1e-11 },
    att: { estimate: 0.46, se: 0.085, ci95: [0.293, 0.627], p: 1e-7 },
  });

  assert.equal(tbl.headers.length, 7);
  assert.equal(tbl.rows.length, 3); // 1 covariate + unmatched diff + matched ATT
  assert.match(tbl.rows[2][0], /匹配后平均净差异 ATT/u);
  assert.equal(tbl.rows[2][6], 'p < 0.0001');
  assertSpecialtyExhibitHygiene(tbl, 'PSM clean summary Booktabs');
});

test('37. tiny p-values in PSM unmatchedDiff and ATT strictly render p < 0.0001 without p=0.000 underflow', () => {
  const res = analyzePsmObservationalBalance({
    mode: 'summary',
    treatmentName: 'T',
    outcomeName: 'Y',
    nTreated: 200,
    nControl: 200,
    nMatchedPairs: 180,
    commonSupportRatePct: 94.0,
    covariateBalance: [
      { name: 'X1', treatedMeanBefore: 1, controlMeanBefore: 0, treatedMeanAfter: 0.5, controlMeanAfter: 0.49, smdBefore: 0.8, smdAfter: 0.01, biasReductionPct: 98.7, balanced: true },
    ],
    unmatchedDiff: { estimate: 2.5, se: 0.1, p: 0 },
    att: { estimate: 1.8, se: 0.1, p: 0 },
  });
  assert.equal(res.unmatchedDiff.pFormatted, 'p < 0.0001');
  assert.equal(res.att.pFormatted, 'p < 0.0001');
});

test('38. PSM unobservedConfoundingNote explicitly documents unobserved confounding boundary with zero causal overreach', () => {
  const tbl = buildPsmBalanceBooktabs({
    mode: 'summary',
    treatmentName: '前置仓会员卡',
    outcomeName: '月下单频次',
    nTreated: 140,
    nControl: 190,
    nMatchedPairs: 128,
    commonSupportRatePct: 89.0,
    covariateBalance: [
      { name: '家庭人口数', treatedMeanBefore: 3.4, controlMeanBefore: 2.8, treatedMeanAfter: 3.1, controlMeanAfter: 3.07, smdBefore: 0.48, smdAfter: 0.025, biasReductionPct: 94.8, balanced: true },
    ],
    unmatchedDiff: { estimate: 3.2, se: 0.4 },
    att: { estimate: 1.9, se: 0.42 },
  });
  assert.match(tbl.analysis.unobservedConfoundingNote, /未观测混杂/u);
  assert.doesNotMatch(tbl.analysis.unobservedConfoundingNote, CAUSAL_OVERREACH_RE);
  assert.doesNotMatch(tbl.note, CAUSAL_OVERREACH_RE);
});

test('39. buildPsmBalanceBooktabs on raw micro-data renders complete Markdown and LaTeX Booktabs cleanly', () => {
  const prng = makePrng(9090);
  const n = 140;
  const x = Array.from({ length: n }, () => randNormal(prng));
  const t = x.map(v => (prng() < 1 / (1 + Math.exp(-(0.5 * v))) ? 1 : 0));
  const y = x.map((v, i) => 1.2 * t[i] + 0.7 * v + 0.5 * randNormal(prng));

  const tbl = buildPsmBalanceBooktabs({
    treatmentName: '助餐补贴资格使用',
    outcomeName: '周均助餐次数',
    treatment: t,
    outcome: y,
    covariates: [{ name: '步行可达距离分钟数', values: x }],
    tableLabel: 'tab:psm-balance',
  });
  assert.match(tbl.latexBooktabs, /\\label\{tab:psm-balance\}/u);
  assertSpecialtyExhibitHygiene(tbl, 'PSM raw micro-data Booktabs');
});

test('40. invalid PSM inputs (too few cases, non-binary treatment, constant covariate, invalid caliper) throw pure Chinese errors', () => {
  assert.throws(
    () => analyzePsmObservationalBalance({ treatment: [0, 1], outcome: [1, 2], covariates: [{ name: 'X', values: [1, 2] }] }),
    /不少于 20/u,
  );
  assert.throws(
    () =>
      analyzePsmObservationalBalance({
        treatment: new Array(30).fill(0).map((_, i) => (i < 15 ? 2 : 0)),
        outcome: new Array(30).fill(1),
        covariates: [{ name: 'X', values: Array.from({ length: 30 }, (_, i) => i) }],
      }),
    /0 或 1/u,
  );
  assert.throws(
    () =>
      analyzePsmObservationalBalance({
        treatment: new Array(30).fill(0).map((_, i) => (i < 15 ? 1 : 0)),
        outcome: Array.from({ length: 30 }, (_, i) => i * 0.5),
        covariates: [{ name: '常数列', values: new Array(30).fill(5) }],
      }),
    /零方差常数列/u,
  );
  assert.throws(
    () =>
      analyzePsmObservationalBalance({
        treatment: new Array(30).fill(0).map((_, i) => (i < 15 ? 1 : 0)),
        outcome: Array.from({ length: 30 }, (_, i) => i * 0.5),
        covariates: [{ name: 'X', values: Array.from({ length: 30 }, (_, i) => i) }],
        caliperMultiplier: 3.5,
      }),
    /\(0, 2\]/u,
  );
});
