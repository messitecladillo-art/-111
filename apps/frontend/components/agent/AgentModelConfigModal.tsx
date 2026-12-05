'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import type { Service } from '@evix/shared';
import type { Questionnaire } from '@/lib/questionnaire';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { SiliconTemplateKey } from '@/lib/agent/studios-lite';
import type { AtypicaFlowBlueprint } from '@/lib/silicon/live-flow';
import type { DatasetHandoff } from '@/components/silicon/ResultsBoard';
import type { PersonaAttribute } from '@/lib/silicon/persona';
import type { RunSettings } from '@/lib/silicon/run';
import { errorMessage, hostedRequest } from '@/components/hosted/api-client';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { MODEL_SERVICES_UPDATED } from '@/lib/agent/model-routing';
import { Icon } from './icons';
import styles from './AgentShell.module.css';
import mStyles from './AgentModelConfigModal.module.css';

const AnatomyPrismMark = dynamic(
  () => import('@/components/figures/report-workstation/AnatomyPrismMark'),
  { ssr: false },
);

const AtypicaLiveTheater = dynamic(() => import('@/components/silicon/AtypicaLiveTheater'), {
  ssr: false,
  loading: () => <div className={styles.theaterLoading} role="status">正在准备硅基样本预测试流程</div>,
});

export type EffectiveBrainSummary = {
  available: boolean;
  provider: string;
  model: string;
  preset: BrainPresetId;
  source: 'env' | 'custom' | 'offline';
};

export type AgentModelConfigModalProps = {
  chatService: Service | null;
  effectiveBrain: EffectiveBrainSummary;
  brainStatus: BrainStatus | null;
  brainPresetDraft: BrainPresetId;
  setBrainPresetDraft: (preset: BrainPresetId) => void;
  brainModelDraft: string;
  setBrainModelDraft: (model: string) => void;
  brainKeyDraft: string;
  setBrainKeyDraft: (key: string) => void;
  customBrain: CustomBrainOverride | null;
  setCustomBrain: (override: CustomBrainOverride | null) => void;
  onOpenServices?: () => void;
  onClose: () => void;
};

type QuickWalletState = {
  teamId: string;
  teamName: string;
  planLabel: string;
  balanceCredits: number;
  reservedCredits: number;
};

const CREDIT_SCHEDULE_ITEMS = [
  { label: '本地统计检验与三线表绘图', cost: '0 积分', note: '永久免费' },
  { label: '智能研究对话与方法追问', cost: '1–2 积分', note: '每轮' },
  { label: '智能起草结构化调查问卷', cost: '5 积分', note: '每次' },
  { label: '单章学术精修与摘要重铸', cost: '8 积分', note: '每节' },
  { label: '硅基受访者预测试模拟', cost: '15 积分', note: '每轮' },
  { label: '整稿并发锻造与红队审校', cost: '约 80 积分', note: '全稿封顶' },
] as const;

const CAPABILITY_ITEMS = [
  {
    title: '选题与问卷设计',
    summary: '梳理研究背景、构建构念与题项映射矩阵，并核查地区田野调研参考资料。',
  },
  {
    title: '深度实证分析',
    summary: '自动核查样本质量、规避统计陷阱，检验人群差异并提炼核心实证发现。',
  },
  {
    title: '学术图表与素材架',
    summary: '生成学术三线表与高清统计配图，支持一键收存至素材架并规范插入正文。',
  },
  {
    title: '文献核验与全稿锻造',
    summary: '核对真实学术文献信息，按国赛规范生成严谨章节初稿并给出答辩建议。',
  },
] as const;

export function AgentModelConfigModal({
  chatService,
  effectiveBrain,
  customBrain,
  setCustomBrain,
  onOpenServices,
  onClose,
}: AgentModelConfigModalProps) {
  const auth = useHostedSession();
  const signedIn = Boolean(auth.session?.authenticated && auth.session.user?.id);
  const [wallet, setWallet] = useState<QuickWalletState | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [busyAction, setBusyAction] = useState<'redeem' | 'provision' | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const selectedTier: 'standard' | 'flagship' =
    chatService?.model === 'evix-managed-flagship' || customBrain?.model === 'deepseek-reasoner'
      ? 'flagship'
      : 'standard';

  const loadWallet = useCallback(async () => {
    if (!signedIn) {
      setWallet(null);
      return;
    }
    setWalletLoading(true);
    try {
      const teamsRaw = (await hostedRequest('/api/teams')) as { teams?: Array<{ id?: string; name?: string; role?: string }> };
      const teams = Array.isArray(teamsRaw?.teams) ? teamsRaw.teams.filter(t => t?.id) : [];
      const primary = teams.find(t => t.role === 'owner' || t.role === 'editor') ?? teams[0];
      if (!primary?.id) {
        setWallet(null);
        return;
      }
      const creditsRaw = (await hostedRequest(`/api/teams/${primary.id}/credits`)) as {
        wallet?: { planLabel?: string; planTier?: string; balanceCredits?: number; reservedCredits?: number };
        planLabel?: string;
        planTier?: string;
        balanceCredits?: number;
        reservedCredits?: number;
      };
      const w = creditsRaw.wallet ?? creditsRaw;
      const tierLabel =
        w.planLabel || (w.planTier === 'season_pass' ? '国赛冲奖季卡' : '高校体验版');
      setWallet({
        teamId: primary.id,
        teamName: primary.name || '当前研究团队',
        planLabel: tierLabel,
        balanceCredits: Number(w.balanceCredits ?? 0),
        reservedCredits: Number(w.reservedCredits ?? 0),
      });
    } catch {
      setWallet(null);
    } finally {
      setWalletLoading(false);
    }
  }, [signedIn]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadWallet();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadWallet]);

  async function handleRedeem() {
    const clean = redeemCode.trim();
    if (!clean || !wallet) return;
    setBusyAction('redeem');
    setNotice(null);
    try {
      const res = (await auth.mutate(`/api/teams/${wallet.teamId}/credits/redeem`, {
        code: clean,
        idempotencyKey: crypto.randomUUID(),
      })) as { wallet?: { balanceCredits?: number; reservedCredits?: number; planLabel?: string; planTier?: string }; redeemedCredits?: number };
      const next = res.wallet;
      setWallet(prev =>
        prev && next
          ? {
              ...prev,
              balanceCredits: Number(next.balanceCredits ?? prev.balanceCredits),
              reservedCredits: Number(next.reservedCredits ?? prev.reservedCredits),
              planLabel: next.planLabel || (next.planTier === 'season_pass' ? '国赛冲奖季卡' : prev.planLabel),
            }
          : prev,
      );
      setRedeemCode('');
      setNotice({
        tone: 'ok',
        text: `充值码兑换成功${res.redeemedCredits ? `，已到账 +${res.redeemedCredits} 积分` : ''}。`,
      });
    } catch (err) {
      setNotice({ tone: 'err', text: errorMessage(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSelectTier(tier: 'standard' | 'flagship') {
    setNotice(null);
    if (signedIn && !chatService) {
      setBusyAction('provision');
      try {
        await auth.mutate('/api/services/managed-provision', {});
        window.dispatchEvent(
          new CustomEvent(MODEL_SERVICES_UPDATED, {
            detail: { ownerId: auth.session?.user?.id, identityEpoch: auth.identityEpoch },
          }),
        );
      } catch {
        // Optional endpoint fallback.
      } finally {
        setBusyAction(null);
      }
    }
    setCustomBrain(
      tier === 'flagship'
        ? { preset: 'deepseek', model: 'deepseek-reasoner' }
        : null,
    );
    setNotice({
      tone: 'ok',
      text: tier === 'flagship' ? '已切换至国赛旗舰精修算力档位。' : '已切换至标准极速研究算力档位。',
    });
  }

  const computeOnline = Boolean(chatService || effectiveBrain.available || signedIn);

  return (
    <div
      className={styles.brainModalBackdrop}
      role="presentation"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') onClose(); }}
    >
      <section className={styles.brainModal} role="dialog" aria-modal="true" aria-label="研究算力与积分中心">
        <header className={styles.brainModalHead}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AnatomyPrismMark size={48} running={computeOnline} />
            <div>
              <span className={styles.brainModalEyebrow}>PLATFORM MANAGED COMPUTE</span>
              <h2>证见研究算力与积分中心</h2>
            </div>
          </div>
          <button type="button" autoFocus className={styles.iconButton} aria-label="关闭算力与积分中心" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className={styles.brainModalBody}>
          <div className={mStyles.creditHero}>
            <div className={mStyles.creditHeroTop}>
              <div>
                <span className={mStyles.creditKicker}>
                  {signedIn ? `${wallet?.teamName ?? '当前研究团队'} · ${wallet?.planLabel ?? '平台托管算力'}` : '免配密钥 · 平台统一算力池'}
                </span>
                <div className={mStyles.creditMetricRow}>
                  {signedIn ? (
                    <>
                      <strong className={mStyles.creditNumber}>
                        {walletLoading ? '…' : wallet ? wallet.balanceCredits : 200}
                      </strong>
                      <span className={mStyles.creditUnit}>可用算力积分</span>
                      {wallet && wallet.reservedCredits > 0 && (
                        <span className={mStyles.creditReservedTag}>执行预扣 {wallet.reservedCredits}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <strong className={mStyles.creditNumber}>200</strong>
                      <span className={mStyles.creditUnit}>高校新队免费体验积分</span>
                    </>
                  )}
                </div>
                <p className={styles.brainEngineSub}>
                  所有研究对话、问卷起草、硅基预测试与整稿精修均由平台统一算力池驱动，无需自备第三方服务密钥。
                </p>
              </div>
              <div className={mStyles.creditBadgeCol}>
                <span className={styles.brainEngineBadge} data-online={computeOnline ? 'true' : 'false'}>
                  {computeOnline ? '算力就绪' : '待登录激活'}
                </span>
                <span className={mStyles.creditGuarantee}>中断或失败自动退回</span>
              </div>
            </div>

            {signedIn ? (
              <div className={mStyles.creditRedeemRow}>
                <input
                  type="text"
                  aria-label="输入 12 位积分充值码"
                  className={mStyles.creditRedeemInput}
                  value={redeemCode}
                  onChange={e => setRedeemCode(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleRedeem();
                    }
                  }}
                  placeholder="输入 12 位充值码（如 EVIX-XXXX-XXXX-XXXX）"
                  disabled={busyAction !== null || !wallet}
                />
                <button
                  type="button"
                  className={`${styles.chip} ${styles.chipPrimary}`}
                  disabled={busyAction !== null || !redeemCode.trim() || !wallet}
                  onClick={() => void handleRedeem()}
                >
                  {busyAction === 'redeem' ? '核销中…' : '立即兑换积分'}
                </button>
              </div>
            ) : (
              <div className={mStyles.creditGuestActions}>
                <Link href="/login?next=/agent" className={`${styles.chip} ${styles.chipPrimary}`} onClick={onClose}>
                  邮箱登录领取 200 体验积分 ↗
                </Link>
                <span className={mStyles.creditGuestHint}>支持高校 .edu.cn 邮箱免邀请码直接注册</span>
              </div>
            )}

            {notice && (
              <p className={mStyles.creditNotice} data-tone={notice.tone} role={notice.tone === 'err' ? 'alert' : 'status'}>
                {notice.text}
              </p>
            )}
          </div>

          <div className={styles.brainToolsSection}>
            <div className={styles.brainToolsHead}>
              <strong>选择算力档位</strong>
              <span className={mStyles.brainToolsHint}>按研究任务实时切换，无需配置任何接口参数</span>
            </div>
            <div className={mStyles.creditTierGrid}>
              <button
                type="button"
                className={mStyles.creditTierCard}
                data-selected={selectedTier === 'standard' ? 'true' : 'false'}
                disabled={busyAction !== null}
                onClick={() => void handleSelectTier('standard')}
              >
                <div className={mStyles.creditTierTop}>
                  <strong>标准极速算力</strong>
                  <span className={mStyles.creditTierCost}>1 积分 / 轮</span>
                </div>
                <p>响应迅速，适合选题探讨、问卷初稿、方法答疑与日常统计解读。</p>
              </button>
              <button
                type="button"
                className={mStyles.creditTierCard}
                data-selected={selectedTier === 'flagship' ? 'true' : 'false'}
                disabled={busyAction !== null}
                onClick={() => void handleSelectTier('flagship')}
              >
                <div className={mStyles.creditTierTop}>
                  <strong>国赛旗舰精修</strong>
                  <span className={mStyles.creditTierCost}>2 积分 / 轮</span>
                </div>
                <p>深度逻辑推理与学术润色，适合摘要重铸、实证机理分析与整稿冲奖打磨。</p>
              </button>
            </div>
          </div>

          <div className={styles.brainToolsSection}>
            <div className={styles.brainToolsHead}>
              <strong>透明积分消耗标准</strong>
              <span className={mStyles.brainToolsHint}>所有本地统计计算、图表重绘与格式导出永久 0 积分</span>
            </div>
            <div className={mStyles.creditScheduleGrid}>
              {CREDIT_SCHEDULE_ITEMS.map(item => (
                <div key={item.label} className={mStyles.creditScheduleItem}>
                  <span className={mStyles.creditScheduleName}>{item.label}</span>
                  <strong className={mStyles.creditScheduleCost}>
                    {item.cost}
                    <small>{item.note}</small>
                  </strong>
                </div>
              ))}
            </div>
          </div>

          <div className={styles.brainToolsSection}>
            <div className={styles.brainToolsHead}>
              <strong>研究助手核心能力</strong>
            </div>
            <div className={styles.brainToolGrid}>
              {CAPABILITY_ITEMS.map((cap, index) => (
                <div key={cap.title} className={styles.brainToolCard} style={{ '--stagger-i': index } as CSSProperties}>
                  <strong>{cap.title}</strong>
                  <p>{cap.summary}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={mStyles.creditModalFoot}>
            <button
              type="button"
              className={styles.chip}
              onClick={() => {
                onClose();
                if (onOpenServices) onOpenServices();
                else window.location.assign('/agent#services');
              }}
            >
              打开赛队积分与账单面板 →
            </button>
            <button type="button" className={`${styles.chip} ${styles.chipPrimary}`} onClick={onClose}>
              完成
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export type SiliconTheaterModalConfig = {
  open: boolean;
  topic: string;
  templateKey: SiliconTemplateKey;
  size: number;
  seed: number;
  customDesign: Questionnaire | null;
  playKey: number;
};

export type LiveTheaterModalBundle = {
  design: Questionnaire;
  sourceLabel: string;
  attrs: PersonaAttribute[];
  panel: ReturnType<typeof import('@/lib/silicon/persona').generatePanel>;
  runSettings: RunSettings;
  run: ReturnType<typeof import('@/lib/silicon/run').demoRun>;
};

export type AgentSiliconTheaterModalProps = {
  theaterConfig: SiliconTheaterModalConfig;
  setTheaterConfig: Dispatch<SetStateAction<SiliconTheaterModalConfig>>;
  liveTheaterBundle: LiveTheaterModalBundle | null;
  design: Questionnaire | null;
  projectId: string | null;
  effectiveBrainAvailable: boolean;
  ensureTheaterTopicDesign: (topic: string) => void;
  closeSiliconTheater: () => void;
  onSendDatasetToAnalysis: (handoff: DatasetHandoff, responseCount: number) => void;
  onApplyTheaterReport: (bp: AtypicaFlowBlueprint, activeDesign: Questionnaire) => void;
};

export function AgentSiliconTheaterModal({
  theaterConfig,
  setTheaterConfig,
  liveTheaterBundle,
  design,
  projectId,
  effectiveBrainAvailable,
  ensureTheaterTopicDesign,
  closeSiliconTheater,
  onSendDatasetToAnalysis,
  onApplyTheaterReport,
}: AgentSiliconTheaterModalProps) {
  const [mobileTheaterControls, setMobileTheaterControls] = useState(false);
  return (
    <div
      className={styles.theaterModalBackdrop}
      role="presentation"
      onClick={event => { if (event.target === event.currentTarget) closeSiliconTheater(); }}
      onKeyDown={event => { if (event.key === 'Escape') closeSiliconTheater(); }}
    >
      <section className={styles.theaterModalShell} role="dialog" aria-modal="true" aria-label="硅基预测试内置流程">
        <header className={styles.theaterModalHead}>
          <div className={styles.theaterModalTopRow}>
            <div className={styles.theaterRibbonMeta}>
              <span className={styles.theaterSourcePill}>
                {liveTheaterBundle ? `${liveTheaterBundle.sourceLabel} · ${liveTheaterBundle.design.questions.length} 题` : '正在准备课题构念'}
              </span>
              <span className={styles.theaterHonestTag}>硅基模拟 · 与真实调查分开</span>
            </div>
            <div className={styles.theaterModalPrimaryActions}>
              <button
                type="button"
                className={`${styles.theaterRibbonBtn} ${styles.mobileControlsBtn}`}
                aria-expanded={mobileTheaterControls}
                onClick={() => setMobileTheaterControls(v => !v)}
              >
                {mobileTheaterControls ? '收起 ▴' : '队列 ▾'}
              </button>
              <button
                type="button"
                className={styles.theaterRibbonBtn}
                onClick={() => {
                  closeSiliconTheater();
                  window.location.hash = 'silicon';
                }}
              >
                去“硅基样本”↗
              </button>
              <button type="button" autoFocus className={styles.theaterCloseBtn} aria-label="关闭硅基推演窗口" onClick={closeSiliconTheater}>
                <Icon name="close" />
              </button>
            </div>
          </div>
          <div className={styles.theaterRibbonControls} data-mobile-open={mobileTheaterControls ? 'true' : 'false'}>
            <select
              aria-label="选择硅基受访人群模板"
              className={styles.theaterRibbonSelect}
              value={theaterConfig.templateKey}
              onChange={e =>
                setTheaterConfig(prev => ({
                  ...prev,
                  templateKey: e.target.value as SiliconTemplateKey,
                  playKey: prev.playKey + 1,
                }))
              }
            >
              <option value="residents">城市与社区居民</option>
              <option value="students">高校大学生</option>
              <option value="seniors">银发高龄群体</option>
            </select>
            <select
              aria-label="选择硅基推演样本量"
              className={styles.theaterRibbonSelect}
              value={String(theaterConfig.size)}
              onChange={e =>
                setTheaterConfig(prev => ({
                  ...prev,
                  size: Number(e.target.value) || 24,
                  playKey: prev.playKey + 1,
                }))
              }
            >
              <option value="12">12 位人设</option>
              <option value="24">24 位人设</option>
              <option value="36">36 位人设</option>
            </select>
            <button
              type="button"
              className={styles.theaterRibbonBtn}
              onClick={() =>
                setTheaterConfig(prev => ({
                  ...prev,
                  seed: prev.seed + 1,
                  playKey: prev.playKey + 1,
                }))
              }
            >
              换一批受访者
            </button>
            {theaterConfig.customDesign && (
              <button
                type="button"
                className={styles.theaterRibbonBtn}
                onClick={() => {
                  if (!design && theaterConfig.topic.trim()) {
                    ensureTheaterTopicDesign(theaterConfig.topic.trim());
                  }
                  setTheaterConfig(prev => ({
                    ...prev,
                    customDesign: null,
                    playKey: prev.playKey + 1,
                  }));
                }}
              >
                恢复项目问卷
              </button>
            )}
          </div>
        </header>

        <div className={styles.theaterMountInner}>
          {liveTheaterBundle ? (
            <AtypicaLiveTheater
              key={`${theaterConfig.templateKey}:${theaterConfig.size}:${theaterConfig.seed}:${theaterConfig.playKey}:${liveTheaterBundle.design.title}`}
              design={liveTheaterBundle.design}
              attributes={liveTheaterBundle.attrs}
              personas={liveTheaterBundle.panel}
              settings={liveTheaterBundle.runSettings}
              run={liveTheaterBundle.run}
              autoPlay
              modalMode
              canCallBrain={Boolean(projectId) && effectiveBrainAvailable}
              reportActionLabel="写入“报告”方案节"
              onClose={closeSiliconTheater}
              onSendToAnalysis={(handoff: DatasetHandoff) => {
                onSendDatasetToAnalysis(handoff, liveTheaterBundle.run.responses.length);
              }}
              onOpenReportAction={(bp: AtypicaFlowBlueprint) => {
                onApplyTheaterReport(bp, liveTheaterBundle.design);
              }}
            />
          ) : (
            <div className={styles.theaterLoading} role="status">正在准备硅基样本预测试流程</div>
          )}
        </div>
      </section>
    </div>
  );
}

export default AgentModelConfigModal;
