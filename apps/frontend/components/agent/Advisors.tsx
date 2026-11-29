'use client';

import { useEffect, useMemo, useState } from 'react';
import { ADVISORS, ADVISOR_TONES, advisorReading, type Advisor } from '@/lib/agent/advisors';
import type { EditorContent } from '@/lib/editor-model';
import type {
  JuryGapPrescription,
  NationalJuryRubricResult,
} from '@/lib/national-jury-rubric-scorer';
import type { Questionnaire } from '@/lib/questionnaire';
import type { BenchmarkResult } from '@/lib/report-benchmark';
import styles from './Advisors.module.css';

type JuryRubricModule = typeof import('@/lib/national-jury-rubric-scorer');

let cachedJuryRubricModule: JuryRubricModule | null = null;
let juryRubricModulePromise: Promise<JuryRubricModule> | null = null;

function loadJuryRubricModule(): Promise<JuryRubricModule> {
  if (cachedJuryRubricModule) return Promise.resolve(cachedJuryRubricModule);
  if (!juryRubricModulePromise) {
    juryRubricModulePromise = import('@/lib/national-jury-rubric-scorer').then(mod => {
      cachedJuryRubricModule = mod;
      return mod;
    });
  }
  return juryRubricModulePromise;
}

const ADVISOR_DOMAIN_LABEL: Record<string, string> = {
  design: '调查设计',
  evidence: '证据核验',
  modeling: '统计建模',
  figures: '图表呈现',
  writing: '报告撰写',
  delivery: '合规交付',
};

function advisorDomainLabel(advisor: Advisor): string {
  return ADVISOR_DOMAIN_LABEL[advisor.id] ?? advisor.name;
}

export function cleanAdvisorText(raw: string): string {
  return raw
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/生图模型/gu, '智能配图服务')
    .replace(/树模型/gu, '树方法')
    .replace(/网络舆情\/NLP\s*/gu, '公开文本语义分析')
    .replace(/<=65页/gu, '不超过 65 页')
    .replace(/1\+1克制配色/gu, '主次双色克制配色');
}

/**
 * The advisors a team can bring into the EVI-X Agent bench: balanced optical plates showing each specialist's checks,
 * live open issues, rules, toggle to attach to the report inspector, Official 17th-Edition 100-Point Five-Dimension
 * Jury Rubric Consensus Card, and one-click prescription dispatch to the Agent Brain.
 */
export default function Advisors({
  benchmark,
  content = null,
  questionnaire = null,
  hired,
  onHire,
  onConsult,
}: {
  benchmark: BenchmarkResult | null;
  content?: EditorContent | null;
  questionnaire?: Questionnaire | null;
  hired: string[];
  onHire: (ids: string[]) => void;
  onConsult?: (advisor: Advisor, prompt: string) => void;
}) {
  const [rubricMod, setRubricMod] = useState<JuryRubricModule | null>(
    () => cachedJuryRubricModule,
  );

  useEffect(() => {
    if (rubricMod) return;
    let alive = true;
    void loadJuryRubricModule()
      .then(mod => {
        if (alive) setRubricMod(() => mod);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [rubricMod]);

  const juryRubric: NationalJuryRubricResult | null = useMemo(() => {
    if (!rubricMod) return null;
    return content
      ? rubricMod.scoreNationalJuryRubric(content, questionnaire)
      : rubricMod.scoreNationalJuryRubricFromBenchmark(benchmark);
  }, [rubricMod, content, questionnaire, benchmark]);

  const toggle = (advisor: Advisor) =>
    onHire(
      hired.includes(advisor.id)
        ? hired.filter(id => id !== advisor.id)
        : [...hired, advisor.id],
    );

  const consult = (advisor: Advisor) => {
    const reading = advisorReading(advisor, benchmark);
    const domain = advisorDomainLabel(advisor);
    const issueSummary = reading.issues
      .slice(0, 4)
      .map(issue => `“${cleanAdvisorText(issue.label)}”`)
      .join('、');
    const rulesSummary = advisor.rules.map(cleanAdvisorText).join('；');
    const prompt = reading.issues.length
      ? `请以“${advisor.name}”视角，结合当前项目已核查结果逐项诊断${issueSummary}等 ${reading.issues.length} 项待改进问题，并结合“${domain}”评审要点给出可执行修改建议。`
      : `请以“${advisor.name}”视角，结合“${domain}”评审规范（${rulesSummary}）核查当前项目是否达标。`;
    if (!hired.includes(advisor.id)) onHire([...hired, advisor.id]);
    onConsult?.(advisor, prompt);
  };

  const dispatchPrescription = (rx: JuryGapPrescription) => {
    const targetAdvisor = ADVISORS.find(a => a.id === rx.advisorId) ?? ADVISORS[0];
    if (!hired.includes(targetAdvisor.id)) {
      onHire([...hired, targetAdvisor.id]);
    }
    onConsult?.(targetAdvisor, cleanAdvisorText(rx.consultPrompt));
  };

  const card = (advisor: Advisor, index: number) => {
    const reading = advisorReading(advisor, benchmark);
    const on = hired.includes(advisor.id);
    const tone = ADVISOR_TONES[advisor.id] ?? 'var(--c-accent)';
    const hasIssues = reading.issues.length > 0;
    return (
      <article
        key={advisor.id}
        className={styles.card}
        data-hired={on}
        style={{ ['--i' as string]: index, ['--tone' as string]: tone }}
      >
        <span className={styles.watermarkGlyph} aria-hidden="true">
          {advisor.glyph}
        </span>
        <div className={styles.cardTop}>
          <div className={styles.cardTitleGroup}>
            <span className={styles.skillTag}>{advisorDomainLabel(advisor)}</span>
            <div className={styles.statusRibbon}>
              <span className={styles.ribbonStat}>负责 {advisor.checks.length} 项</span>
              <span className={styles.ribbonDot} aria-hidden="true">
                ·
              </span>
              <span className={styles.ribbonStat} data-pass="true">
                通过 {reading.passed}
              </span>
              <span className={styles.ribbonDot} aria-hidden="true">
                ·
              </span>
              <span className={styles.ribbonStat} data-alert={hasIssues}>
                {hasIssues ? `${reading.issues.length} 待处理` : '全部通过'}
              </span>
            </div>
            <h3>{advisor.name}</h3>
          </div>
          <span className={styles.statePill} data-active={on}>
            {on ? '已就位' : '待命'}
          </span>
        </div>

        <p className={styles.line}>{cleanAdvisorText(advisor.line)}</p>

        <ul className={styles.rules}>
          {advisor.rules.map(rule => (
            <li key={rule}>{cleanAdvisorText(rule)}</li>
          ))}
        </ul>

        <div className={styles.cardActions}>
          <button
            type="button"
            className={styles.hireBtn}
            data-active={on}
            onClick={() => toggle(advisor)}
            aria-pressed={on}
          >
            {on ? '移出顾问席' : '请入顾问席'}
          </button>
          {onConsult && (
            <button
              type="button"
              className={styles.consultBtn}
              onClick={() => consult(advisor)}
            >
              对话会诊 →
            </button>
          )}
        </div>
      </article>
    );
  };

  const mine = ADVISORS.filter(a => hired.includes(a.id));
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div className={styles.eyebrow}>专家审阅与质量核查席</div>
        <div className={styles.headRow}>
          <h2>
            研究审阅专家顾问 <small>{ADVISORS.length}</small>
          </h2>
          {mine.length > 0 && (
            <div className={styles.hiredInline}>
              {mine.map(a => (
                <span
                  key={a.id}
                  className={styles.hiredChip}
                  style={{ ['--tone' as string]: ADVISOR_TONES[a.id] ?? 'var(--c-accent)' }}
                >
                  <b aria-hidden="true">{a.glyph}</b>
                  {a.name}
                  <small>{advisorReading(a, benchmark).issues.length} 条待议</small>
                </span>
              ))}
            </div>
          )}
        </div>
        <p>
          覆盖调研全流程六大评审维度。每位专家直接读取当前项目实测体检与待改进项，可请入右侧成文检查席，或点击“对话会诊”展开深度核查。
        </p>
      </header>

      <section
        aria-label="第十七届国赛 100 分制五维仿真合议卡"
        data-testid="national-jury-rubric-consensus-card"
        style={{ maxWidth: 1120, margin: '0 auto 20px', display: 'grid', gap: 12 }}
      >
        <div className={styles.card} style={{ ['--i' as string]: 0 }}>
          <div className={styles.cardTop}>
            <div className={styles.cardTitleGroup}>
              <span className={styles.eyebrow}>第十七届国赛 100 分制五维仿真合议卡</span>
              <h3>
                {juryRubric
                  ? `五维仿真合议总分 ${juryRubric.totalScore} / ${juryRubric.maxTotalScore} 分`
                  : '第十七届国赛 100 分制五维仿真合议'}
              </h3>
            </div>
            {juryRubric && (
              <span
                className={styles.statePill}
                data-active={juryRubric.firstPrizeReady}
                aria-label="国赛拟评档位预测"
              >
                {juryRubric.tierLabel}
              </span>
            )}
          </div>

          {!juryRubric ? (
            <p className={styles.line} role="status">
              正在核算第十七届国赛 100 分制五维仿真合议评分与冲奖提分处方…
            </p>
          ) : (
            <>
              <p className={styles.line}>{cleanAdvisorText(juryRubric.headline)}</p>

              {juryRubric.vetoTriggered && juryRubric.vetoFlags.length > 0 && (
                <div
                  role="alert"
                  aria-label="一票否决硬伤预警"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: '1px solid var(--c-border-strong)',
                    background: 'var(--c-surface)',
                    display: 'grid',
                    gap: 6,
                    fontSize: 12,
                  }}
                >
                  <strong>
                    检出 {juryRubric.vetoFlags.length} 项一票否决硬伤（原始实力{' '}
                    {juryRubric.rawTotalScore} 分已触发合规锁档）
                  </strong>
                  <ul className={styles.rules} style={{ paddingTop: 4 }}>
                    {juryRubric.vetoFlags.map(flag => (
                      <li key={flag.code}>
                        <b>{cleanAdvisorText(flag.title)}</b>：{cleanAdvisorText(flag.detail)}（整改：
                        {cleanAdvisorText(flag.remedy)}）
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div
                aria-label="五维评审仿真分项得分"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: 10,
                }}
              >
                {juryRubric.dimensions.map(dim => {
                  const dimAdvisor = ADVISORS.find(a => a.id === dim.advisorId) ?? ADVISORS[0];
                  const dimTone = ADVISOR_TONES[dim.advisorId] ?? 'var(--c-accent)';
                  return (
                    <div
                      key={dim.id}
                      style={{
                        ['--tone' as string]: dimTone,
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: '1px solid var(--c-border)',
                        background: 'var(--c-elev)',
                        display: 'grid',
                        gap: 6,
                      }}
                    >
                      <div className={styles.statusRibbon} style={{ justifyContent: 'space-between' }}>
                        <span className={styles.skillTag}>
                          维度 {dim.index} · {dim.shortLabel}
                        </span>
                        <span
                          className={styles.ribbonStat}
                          data-pass={dim.level === 'strong'}
                          data-alert={dim.level === 'weak'}
                        >
                          {dim.score} / {dim.maxPoints} 分
                        </span>
                      </div>
                      <strong style={{ fontSize: 13 }}>{dim.title}</strong>
                      <div
                        role="progressbar"
                        aria-label={`${dim.title}得分进度`}
                        aria-valuenow={dim.score}
                        aria-valuemin={0}
                        aria-valuemax={dim.maxPoints}
                        style={{
                          height: 6,
                          borderRadius: 999,
                          background: 'var(--c-border)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.max(0, Math.min(100, dim.percentage))}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: 'var(--tone)',
                          }}
                        />
                      </div>
                      <p className={styles.line} style={{ fontSize: 11.5 }}>
                        主审：{dimAdvisor.name} · {cleanAdvisorText(dim.summary)}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div
                aria-label="冲一等前列提分处方"
                style={{
                  borderTop: '1px solid var(--c-border)',
                  paddingTop: 10,
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div className={styles.statusRibbon} style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>
                    冲国一高杠杆提分处方（前 {juryRubric.topPrescriptions.length} 项）
                  </strong>
                  <span className={styles.ribbonStat}>
                    {juryRubric.firstPrizeReady
                      ? `已达国一冲冠基准（>= ${juryRubric.firstPrizeBenchmark} 分）`
                      : `距国一冲冠基准 ${juryRubric.firstPrizeBenchmark} 分差 ${juryRubric.gapToFirstPrize} 分`}
                  </span>
                </div>

                {juryRubric.topPrescriptions.length === 0 ? (
                  <p className={styles.line} role="status">
                    当前五维采分要素全部达标，无待补强短板，可直接生成双卷四件套开展路演答辩预演。
                  </p>
                ) : (
                  <ol
                    style={{
                      margin: 0,
                      padding: 0,
                      listStyle: 'none',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    {juryRubric.topPrescriptions.map(rx => {
                      const targetAdvisor =
                        ADVISORS.find(a => a.id === rx.advisorId) ?? ADVISORS[0];
                      const rxTone = ADVISOR_TONES[rx.advisorId] ?? 'var(--c-accent)';
                      return (
                        <li
                          key={rx.id}
                          data-testid={`jury-prescription-${rx.rank}`}
                          style={{
                            ['--tone' as string]: rxTone,
                            padding: '10px 12px',
                            borderRadius: 12,
                            border: '1px solid var(--c-border)',
                            background: 'var(--c-elev)',
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                          }}
                        >
                          <div style={{ flex: '1 1 420px', minWidth: 0, display: 'grid', gap: 4 }}>
                            <div className={styles.statusRibbon}>
                              <span className={styles.skillTag}>处方 #{rx.rank}</span>
                              <span className={styles.ribbonDot} aria-hidden="true">
                                ·
                              </span>
                              <span className={styles.ribbonStat}>{rx.dimensionTitle}</span>
                              <span className={styles.ribbonDot} aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={styles.ribbonStat}
                                data-pass={!rx.isVetoFix}
                                data-alert={rx.isVetoFix}
                              >
                                {rx.isVetoFix
                                  ? '一票否决优先清零'
                                  : `预计提分 +${rx.potentialGain} 分`}
                              </span>
                              <span className={styles.ribbonDot} aria-hidden="true">
                                ·
                              </span>
                              <span className={styles.ribbonStat}>主审：{targetAdvisor.name}</span>
                            </div>
                            <strong style={{ fontSize: 13 }}>
                              {cleanAdvisorText(rx.title)}
                            </strong>
                            <p className={styles.line} style={{ fontSize: 12 }}>
                              {cleanAdvisorText(rx.gapDetail)}。建议动作：
                              {cleanAdvisorText(rx.action)}
                            </p>
                          </div>

                          {onConsult && (
                            <button
                              type="button"
                              className={styles.consultBtn}
                              style={{ marginLeft: 0 }}
                              aria-label={`将第 ${rx.rank} 条处方“${cleanAdvisorText(rx.title)}”交由智能体补强`}
                              onClick={() => dispatchPrescription(rx)}
                            >
                              交由智能体补强
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      <div className={styles.grid}>{ADVISORS.map(card)}</div>
    </div>
  );
}
