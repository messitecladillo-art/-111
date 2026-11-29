'use client';

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { EditorContent } from '@/lib/editor-model';
import type {
  JuryGapPrescription,
  NationalJuryRubricResult,
} from '@/lib/national-jury-rubric-scorer';
import type { PageBudgetAndDensityPlan } from '@/lib/page-budget-and-density-planner';
import {
  BENCHMARK_DIMENSIONS,
  benchmarkReport,
  type BenchmarkDimension,
  type BenchmarkFix,
} from '@/lib/report-benchmark';
import {
  BLUEPRINT_MODULE_LABELS,
  blueprintSections,
  DEFAULT_REPORT_TYPE,
  LEGACY_SECTION_IDS,
  REPORT_TYPES,
  reportType,
  type BlueprintModule,
} from '@/lib/report-blueprint';
import { normalizeAcademicPunctuation } from '@/lib/typography';
import styles from './BenchmarkPanel.module.css';

export const EDITION17_FIVE_RUBRIC_WEIGHTS = [
  { id: 'topic_framing', title: '选题价值与问题界定', maxPoints: 15 },
  { id: 'sampling_and_qc', title: '方案设计与抽样质控', maxPoints: 20 },
  { id: 'modeling_and_depth', title: '统计建模与实证深度', maxPoints: 30 },
  { id: 'action_and_pilot', title: '对策落地与试行验证', maxPoints: 20 },
  { id: 'formatting_and_compliance', title: '学术排版与双卷合规', maxPoints: 15 },
] as const;

export const EDITION17_PAGE_BUDGET_STATIC_PILLARS = [
  { id: 'front_and_abstract', label: '前置与摘要参考', targetText: '4%–18%' },
  { id: 'intro_and_literature', label: '绪论背景与文献', targetText: '<= 16%' },
  { id: 'design_and_sampling', label: '方案与抽样实施', targetText: '5%–18%' },
  { id: 'qc_and_measurement', label: '质控与信效度检验', targetText: '6%–22%' },
  { id: 'empirical_and_diagnosis', label: '实证建模与分群诊断', targetText: '>= 42%' },
  { id: 'action_and_conclusion', label: '四要素对策与结论', targetText: '6%–24%' },
] as const;

type ScorerModule = typeof import('@/lib/national-jury-rubric-scorer');
let cachedScorerModule: ScorerModule | null = null;

type PageBudgetModule = typeof import('@/lib/page-budget-and-density-planner');
let cachedPageBudgetModule: PageBudgetModule | null = null;

type Props = {
  content: EditorContent;
  disabled?: boolean;
  onInsert: (nodeId: string) => void;
  /** Rebuilds the outline from the frame plus the chosen analysis modules. */
  onApplyBlueprint: (nodes: readonly string[]) => void;
  /** Present only where the other workspace modules are reachable. */
  onNavigate?: (module: BlueprintModule) => void;
  onOpenFindings: () => void;
};

const PRIORITY = 6;
const level = (score: number | null) =>
  score === null ? 'na' : score >= 0.85 ? 'strong' : score >= 0.6 ? 'fair' : 'weak';

/** Observable evidence completeness; optional writing references do not become score thresholds. */
export default function BenchmarkPanel({
  content,
  disabled,
  onInsert,
  onApplyBlueprint,
  onNavigate,
  onOpenFindings,
}: Props) {
  const id = useId();
  const deferred = useDeferredValue(content);
  const result = useMemo(() => benchmarkReport(deferred), [deferred]);
  const [focus, setFocus] = useState<BenchmarkDimension | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typeId, setTypeId] = useState(DEFAULT_REPORT_TYPE);
  const [scorerReady, setScorerReady] = useState(() => cachedScorerModule !== null);
  const [scorerLoading, setScorerLoading] = useState(false);
  const [scorerError, setScorerError] = useState('');
  const [budgetReady, setBudgetReady] = useState(() => cachedPageBudgetModule !== null);
  const [budgetLoading, setBudgetLoading] = useState(false);
  const [budgetError, setBudgetError] = useState('');
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const juryRubric = useMemo<NationalJuryRubricResult | null>(() => {
    if (!scorerReady || !cachedScorerModule) return null;
    return cachedScorerModule.scoreNationalJuryRubric(deferred);
  }, [deferred, scorerReady]);

  const pageBudgetPlan = useMemo<PageBudgetAndDensityPlan | null>(() => {
    if (!budgetReady || !cachedPageBudgetModule) return null;
    return cachedPageBudgetModule.buildPageBudgetAndDensityPlan(deferred);
  }, [deferred, budgetReady]);

  async function activateJuryRubricScorer() {
    if (scorerLoading) return;
    if (cachedScorerModule) {
      setScorerReady(true);
      setScorerError('');
      return;
    }
    setScorerLoading(true);
    setScorerError('');
    try {
      const loaded = await import('@/lib/national-jury-rubric-scorer');
      cachedScorerModule = loaded;
      if (aliveRef.current) setScorerReady(true);
    } catch (err) {
      if (aliveRef.current) {
        setScorerError(err instanceof Error ? err.message : '仿真评审组件加载未完成，请稍后重试。');
      }
    } finally {
      if (aliveRef.current) setScorerLoading(false);
    }
  }

  async function activatePageBudgetPlanner() {
    if (budgetLoading) return;
    if (cachedPageBudgetModule) {
      setBudgetReady(true);
      setBudgetError('');
      return;
    }
    setBudgetLoading(true);
    setBudgetError('');
    try {
      const loaded = await import('@/lib/page-budget-and-density-planner');
      cachedPageBudgetModule = loaded;
      if (aliveRef.current) setBudgetReady(true);
    } catch (err) {
      if (aliveRef.current) {
        setBudgetError(err instanceof Error ? err.message : '篇幅与密度精算组件加载未完成，请稍后重试。');
      }
    } finally {
      if (aliveRef.current) setBudgetLoading(false);
    }
  }

  function applyPrescriptionAction(prescription: JuryGapPrescription) {
    if (prescription.blueprintNode) {
      onInsert(prescription.blueprintNode);
    } else if (prescription.workspaceModule && onNavigate) {
      onNavigate(prescription.workspaceModule);
    } else {
      onOpenFindings();
    }
  }

  const gaps = result.checks.filter((c) => c.status === 'fail' || c.status === 'partial');
  // Missing items before thin ones; within each, the furthest from the line first.
  const ranked = [...gaps].sort((a, b) =>
    a.status === b.status ? a.score - b.score : a.status === 'fail' ? -1 : 1,
  );
  const listed = focus
    ? ranked.filter((c) => c.dimension === focus)
    : showAll
      ? ranked
      : ranked.slice(0, PRIORITY);
  const applicable = result.checks.filter((c) => c.status !== 'na');
  const passed = applicable.filter((c) => c.status === 'pass').length;
  const replacement = useMemo(
    () => blueprintSections({ nodes: reportType(typeId).nodes }),
    [typeId],
  );
  const replacementIds = new Set(replacement.map((s) => s.id));
  const orphaned = content.slides.filter(
    (slide) =>
      slide.reportLink &&
      !replacementIds.has(
        LEGACY_SECTION_IDS[slide.reportLink.sectionId] ?? slide.reportLink.sectionId,
      ),
  ).length;
  const act = (fix: BenchmarkFix) => {
    if (fix.insert) onInsert(fix.insert);
    else if (fix.module) onNavigate?.(fix.module);
    else if (fix.findings) onOpenFindings();
  };

  const juryScoreLevel = juryRubric
    ? juryRubric.vetoTriggered
      ? 'weak'
      : juryRubric.firstPrizeReady
        ? 'strong'
        : juryRubric.totalScore >= 75
          ? 'fair'
          : 'weak'
    : 'na';

  return (
    <details className={styles.panel}>
      <summary className={styles.summary}>
        <span className={styles.title}>证据完整度</span>
        <span className={styles.score} data-level={level(result.score / 100)}>
          <b>{result.score}</b>%
        </span>
        <span className={styles.meta}>
          {passed} / {applicable.length} 项完成<span aria-hidden="true"> · </span>
          {gaps.length} 项待补
        </span>
      </summary>
      <div className={styles.content}>
        <div
          role="region"
          aria-label="第十七届国赛100分制五维评审仿真与提分处方"
          style={{
            display: 'grid',
            gap: '10px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--wb-line)',
            background: 'var(--wb-surface)',
          }}
        >
          <div className={styles.listHead} style={{ paddingTop: 0, flexWrap: 'wrap' }}>
            <div>
              <h4>第十七届国赛 100 分制五维仿真评审单（15 + 20 + 30 + 20 + 15 = 100 分）</h4>
              <p className={styles.note} style={{ marginTop: '3px' }}>
                {juryRubric
                  ? normalizeAcademicPunctuation(juryRubric.headline)
                  : '对标第十七届五大官方评审维度实算得分、核查三类一票否决硬伤，并按杠杆率输出前 5 项冲一等提分处方。'}
              </p>
            </div>
            <div className={styles.actions}>
              {juryRubric && (
                <span className={styles.score} data-level={juryScoreLevel}>
                  <b>{juryRubric.totalScore}</b> / {juryRubric.maxTotalScore} 分 ·{' '}
                  {normalizeAcademicPunctuation(juryRubric.tierLabel)}
                </span>
              )}
              {!juryRubric && (
                <button
                  type="button"
                  disabled={scorerLoading}
                  onClick={() => void activateJuryRubricScorer()}
                >
                  {scorerLoading ? '正在载入仿真评审…' : '运行 100 分制仿真评审'}
                </button>
              )}
            </div>
          </div>

          {scorerError && (
            <p className={styles.warn} role="alert">
              {scorerError}
            </p>
          )}

          {juryRubric ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                  gap: '8px',
                }}
                role="group"
                aria-label="五维仿真评审得分条"
              >
                {juryRubric.dimensions.map((dim) => (
                  <div
                    key={dim.id}
                    className={styles.tile}
                    data-level={dim.level}
                    style={{ cursor: 'default' }}
                  >
                    <span className={styles.tileLabel}>
                      {normalizeAcademicPunctuation(dim.title)}
                    </span>
                    <span className={styles.tileScore}>
                      {dim.score} <small style={{ fontSize: '12px', fontWeight: 500 }}>/ {dim.maxPoints}</small>
                    </span>
                    <span className={styles.track} aria-hidden="true">
                      <span
                        data-level={dim.level}
                        style={{ inlineSize: `${Math.max(2, dim.percentage)}%` }}
                      />
                    </span>
                    <span className={styles.tileMeta}>
                      {dim.percentage}% ·{' '}
                      {dim.lostPoints > 0 ? `可提 ${dim.lostPoints} 分` : '采分齐备'}
                    </span>
                  </div>
                ))}
              </div>

              {juryRubric.vetoTriggered && juryRubric.vetoFlags.length > 0 && (
                <div className={styles.confirm} role="alert">
                  <strong className={styles.warn}>
                    触发 {juryRubric.vetoFlags.length} 项一票否决硬伤（总分已按规则封顶待整改）：
                  </strong>
                  {juryRubric.vetoFlags.map((flag) => (
                    <p key={flag.code}>
                      {normalizeAcademicPunctuation(flag.title)}：
                      {normalizeAcademicPunctuation(flag.detail)}（修复建议：
                      {normalizeAcademicPunctuation(flag.remedy)}）
                    </p>
                  ))}
                </div>
              )}

              <div className={styles.listHead}>
                <h4>
                  冲一等高杠杆提分处方（前 {juryRubric.topPrescriptions.length} 项）
                </h4>
                <span className={styles.hint}>
                  国一冲冠基准 &gt;= {juryRubric.firstPrizeBenchmark} 分
                </span>
              </div>
              {juryRubric.topPrescriptions.length > 0 ? (
                <ul className={styles.gaps} aria-label="第十七届冲一等Top-5提分处方">
                  {juryRubric.topPrescriptions.map((item) => (
                    <li
                      key={item.id}
                      data-status={item.isVetoFix ? 'fail' : 'partial'}
                    >
                      <span className={styles.dot} aria-hidden="true" />
                      <div className={styles.text}>
                        <strong>
                          处方 {String(item.rank).padStart(2, '0')} ·{' '}
                          {normalizeAcademicPunctuation(item.title)}
                          <span className={styles.dimension}>
                            {normalizeAcademicPunctuation(item.dimensionTitle)} ·{' '}
                            {item.isVetoFix
                              ? '优先清零硬伤'
                              : `预计 +${item.potentialGain} 分`}
                          </span>
                        </strong>
                        <p>
                          差距定位：{normalizeAcademicPunctuation(item.gapDetail)}；整改动作：
                          {normalizeAcademicPunctuation(item.action)}
                        </p>
                      </div>
                      {(item.blueprintNode || (item.workspaceModule && onNavigate)) && (
                        <div className={styles.actions}>
                          <button
                            type="button"
                            disabled={disabled && Boolean(item.blueprintNode)}
                            onClick={() => applyPrescriptionAction(item)}
                          >
                            {item.blueprintNode ? '补齐对应章节' : '前往对应模块'}
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.done}>
                  当前报告五维采分点与双卷盲审指标已全部齐备，保持国一冲冠状态。
                </p>
              )}
            </>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                gap: '8px',
              }}
              aria-label="五维评审权重概览"
            >
              {EDITION17_FIVE_RUBRIC_WEIGHTS.map((w) => (
                <div key={w.id} className={styles.tile} data-level="na" style={{ cursor: 'default' }}>
                  <span className={styles.tileLabel}>{w.title}</span>
                  <span className={styles.tileScore}>{w.maxPoints} 分</span>
                  <span className={styles.track} aria-hidden="true">
                    <span data-level="strong" style={{ inlineSize: `${w.maxPoints}%` }} />
                  </span>
                  <span className={styles.tileMeta}>占总分 {w.maxPoints}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          role="region"
          aria-label="正本65页篇幅配比与图表密度精算条"
          data-testid="benchmark-page-budget-strip"
          style={{
            display: 'grid',
            gap: '10px',
            marginTop: '10px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--wb-line)',
            background: 'var(--wb-surface)',
          }}
        >
          <div className={styles.listHead} style={{ paddingTop: 0, flexWrap: 'wrap' }}>
            <div>
              <h4>第十七届正本 65 页篇幅配比与图表呼吸密度精算条</h4>
              <p className={styles.note} style={{ marginTop: '3px' }}>
                {pageBudgetPlan
                  ? normalizeAcademicPunctuation(pageBudgetPlan.summaryText)
                  : '按 A4 版心折算正本总页数（严控 <= 65 页且安全余量 >= 2 页）、对标国一六大板块黄金配比（核心实证 >= 42%、绪论 <= 16%），并拦截连排裸表无述或纯文疲劳墙。'}
              </p>
            </div>
            <div className={styles.actions}>
              {pageBudgetPlan ? (
                <span
                  className={styles.score}
                  data-level={
                    !pageBudgetPlan.withinPageLimit
                      ? 'weak'
                      : pageBudgetPlan.passed
                        ? 'strong'
                        : 'fair'
                  }
                >
                  {normalizeAcademicPunctuation(pageBudgetPlan.statusLabel)}
                </span>
              ) : (
                <button
                  type="button"
                  disabled={budgetLoading}
                  onClick={() => void activatePageBudgetPlanner()}
                >
                  {budgetLoading ? '正在精算版心与密度…' : '精算 65 页篇幅配比与图表密度'}
                </button>
              )}
            </div>
          </div>

          {budgetError && (
            <p className={styles.warn} role="alert">
              {budgetError}
            </p>
          )}

          {pageBudgetPlan ? (
            <>
              <div
                aria-label="正本65页版心水位条"
                style={{ display: 'grid', gap: '4px', fontSize: '12px' }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '6px' }}>
                  <span>
                    正本折算 <b>{pageBudgetPlan.mainEstimatedPages}</b> / {pageBudgetPlan.mainPageLimit} 页（使用率{' '}
                    {pageBudgetPlan.utilizationPct.toFixed(1)}% · 安全余量{' '}
                    {pageBudgetPlan.safetyMarginPages >= 0
                      ? `+${pageBudgetPlan.safetyMarginPages}`
                      : pageBudgetPlan.safetyMarginPages}{' '}
                    页 · 独立附录约 {pageBudgetPlan.appendixEstimatedPages} 页）
                  </span>
                  <span>
                    核心实证 <b>{pageBudgetPlan.empiricalCoreSharePct.toFixed(1)}%</b> · 绪论{' '}
                    <b>{pageBudgetPlan.introSharePct.toFixed(1)}%</b> · 表 {pageBudgetPlan.totalMainTables} / 图{' '}
                    {pageBudgetPlan.totalMainCharts}
                  </span>
                </div>
                <span className={styles.track} aria-hidden="true">
                  <span
                    data-level={
                      !pageBudgetPlan.withinPageLimit
                        ? 'weak'
                        : pageBudgetPlan.passed
                          ? 'strong'
                          : 'fair'
                    }
                    style={{
                      inlineSize: `${Math.min(100, Math.max(3, Math.round(pageBudgetPlan.utilizationPct)))}%`,
                    }}
                  />
                </span>
              </div>

              <div
                role="group"
                aria-label="六大板块篇幅配比精算条"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
                  gap: '8px',
                }}
              >
                {pageBudgetPlan.pillars.map((pillar) => (
                  <div
                    key={pillar.id}
                    className={styles.tile}
                    data-pillar-id={pillar.id}
                    data-pillar-status={pillar.status}
                    data-level={
                      pillar.status === 'optimal'
                        ? 'strong'
                        : pillar.status === 'not_applicable'
                          ? 'na'
                          : 'weak'
                    }
                    style={{ cursor: 'default' }}
                  >
                    <span className={styles.tileLabel}>
                      {normalizeAcademicPunctuation(pillar.label)}
                    </span>
                    <span className={styles.tileScore}>
                      {pillar.estimatedPages.toFixed(1)}{' '}
                      <small style={{ fontSize: '12px', fontWeight: 500 }}>
                        页 · {pillar.sharePct.toFixed(1)}%
                      </small>
                    </span>
                    <span className={styles.tileMeta}>
                      基准 {pillar.goldenRangeText} · {pillar.statusLabel}
                    </span>
                  </div>
                ))}
              </div>

              {pageBudgetPlan.warnings.length > 0 && (
                <div
                  className={styles.confirm}
                  role="alert"
                  aria-label="篇幅配比与图文密度整改预警"
                >
                  <strong className={styles.warn}>
                    检出 {pageBudgetPlan.warnings.length} 项篇幅配比或图文呼吸密度待调优点：
                  </strong>
                  {pageBudgetPlan.warnings.map((warnItem, idx) => (
                    <p key={`${warnItem.code}-${idx}`}>
                      {normalizeAcademicPunctuation(warnItem.location)}：
                      {normalizeAcademicPunctuation(warnItem.detail)}（调优建议：
                      {normalizeAcademicPunctuation(warnItem.remediation)}）
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div
              aria-label="六大板块黄金配比静态概览"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                gap: '8px',
              }}
            >
              {EDITION17_PAGE_BUDGET_STATIC_PILLARS.map((item) => (
                <div key={item.id} className={styles.tile} data-level="na" style={{ cursor: 'default' }}>
                  <span className={styles.tileLabel}>{item.label}</span>
                  <span className={styles.tileScore} style={{ fontSize: '14px' }}>
                    {item.targetText}
                  </span>
                  <span className={styles.tileMeta}>国一黄金配比基准</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.tiles} role="group" aria-label="按维度查看待补项">
          {result.dimensions.map((d) => {
            const open = gaps.filter((c) => c.dimension === d.id).length;
            return (
              <button
                key={d.id}
                type="button"
                className={styles.tile}
                data-level={level(d.score)}
                aria-pressed={focus === d.id}
                onClick={() => {
                  setFocus(focus === d.id ? null : d.id);
                  setShowAll(false);
                }}
              >
                <span className={styles.tileLabel}>{d.label}</span>
                <span className={styles.tileScore}>
                  {d.score === null ? '—' : Math.round(d.score * 100)}
                </span>
                <span className={styles.track} aria-hidden="true">
                  <span
                    data-level={level(d.score)}
                    style={{
                      inlineSize: `${d.score === null ? 0 : Math.max(2, Math.round(d.score * 100))}%`,
                    }}
                  />
                </span>
                <span className={styles.tileMeta}>
                  {d.score === null ? '尚不适用' : open ? `${open} 项待补` : '已记录完整'}
                </span>
              </button>
            );
          })}
        </div>
        <div className={styles.listHead}>
          <h4>
            {focus
              ? `${BENCHMARK_DIMENSIONS[focus]}的待补项`
              : showAll
                ? `全部待补项 · ${gaps.length}`
                : '优先处理'}
          </h4>
          {focus ? (
            <button type="button" className={styles.link} onClick={() => setFocus(null)}>
              返回优先项
            </button>
          ) : (
            gaps.length > PRIORITY && (
              <button
                type="button"
                className={styles.link}
                onClick={() => setShowAll(!showAll)}
              >
                {showAll ? '只看优先项' : `查看全部 ${gaps.length} 项`}
              </button>
            )
          )}
        </div>
        {listed.length ? (
          <ul className={styles.gaps} aria-label="待补项">
            {listed.map((check) => {
              const fixes = check.fixes.filter((f) => !f.module || onNavigate);
              const offline = check.fixes.filter((f) => f.module && !onNavigate);
              return (
                <li key={check.id} data-status={check.status}>
                  <span className={styles.dot} aria-hidden="true" />
                  <div className={styles.text}>
                    <strong>
                      {normalizeAcademicPunctuation(check.label)}
                      {!focus && (
                        <span className={styles.dimension}>
                          {BENCHMARK_DIMENSIONS[check.dimension]}
                        </span>
                      )}
                    </strong>
                    <p>{normalizeAcademicPunctuation(check.detail)}</p>
                  </div>
                  {(fixes.length > 0 || offline.length > 0) && (
                    <div className={styles.actions}>
                      {fixes.map((fix) => (
                        <button
                          key={fix.label}
                          type="button"
                          disabled={disabled && !fix.module}
                          onClick={() => act(fix)}
                        >
                          {normalizeAcademicPunctuation(fix.label)}
                        </button>
                      ))}
                      {offline.map((fix) => (
                        <span key={fix.label} className={styles.hint}>
                          在“{BLUEPRINT_MODULE_LABELS[fix.module!]}”完成
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.done}>
            {focus ? '这一维度的适用记录已完整。' : '当前适用记录已完整。'}
          </p>
        )}
        <div className={styles.footer}>
          <p className={styles.note}>
            按已使用的证据检查数据版本、计算口径、发现确认与成果引用。章节、图表和方法由研究需要决定。
          </p>
          {confirming ? (
            <div className={styles.confirm} role="region" aria-label="重建骨架确认">
              <p>
                选择与研究问题相符的报告类型，将当前 {content.report.length} 个章节替换为对应骨架（
                {replacement.length} 节）？PPT、LaTeX 与研究发现保留，替换后可撤销；之后仍可从体检或写作指引中增删分析模块。
                {orphaned > 0 && (
                  <strong className={styles.warn}>
                    有 {orphaned} 页 PPT 关联的章节不在骨架中，替换后会标记为“关联章节已移除”，导出前需重新选择依据。
                  </strong>
                )}
              </p>
              <fieldset className={styles.types}>
                <legend>报告类型</legend>
                {REPORT_TYPES.map((type) => (
                  <label key={type.id} htmlFor={`${id}-${type.id}`}>
                    <input
                      id={`${id}-${type.id}`}
                      type="radio"
                      name={`${id}-type`}
                      checked={typeId === type.id}
                      onChange={() => setTypeId(type.id)}
                    />
                    <span>
                      <b>{type.label}</b>
                      <small>{type.summary}</small>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className={styles.confirmActions}>
                <button type="button" onClick={() => setConfirming(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={disabled}
                  onClick={() => {
                    onApplyBlueprint(reportType(typeId).nodes);
                    setConfirming(false);
                  }}
                >
                  替换为“{reportType(typeId).label}”骨架
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={styles.rebuild}
              disabled={disabled}
              onClick={() => setConfirming(true)}
            >
              按研究类型重建骨架
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
