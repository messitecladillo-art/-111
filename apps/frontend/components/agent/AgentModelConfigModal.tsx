'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react';
import type { Service } from '@evix/shared';
import type { Questionnaire } from '@/lib/questionnaire';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { SiliconTemplateKey } from '@/lib/agent/studios-lite';
import type { AtypicaFlowBlueprint } from '@/lib/silicon/live-flow';
import type { DatasetHandoff } from '@/components/silicon/ResultsBoard';
import type { PersonaAttribute } from '@/lib/silicon/persona';
import type { RunSettings } from '@/lib/silicon/run';
import { Icon } from './icons';
import styles from './AgentShell.module.css';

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
  onClose: () => void;
};

export function AgentModelConfigModal({
  chatService,
  effectiveBrain,
  brainStatus,
  brainPresetDraft,
  setBrainPresetDraft,
  brainModelDraft,
  setBrainModelDraft,
  brainKeyDraft,
  setBrainKeyDraft,
  customBrain,
  setCustomBrain,
  onClose,
}: AgentModelConfigModalProps) {
  return (
    <div
      className={styles.brainModalBackdrop}
      role="presentation"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => { if (event.key === 'Escape') onClose(); }}
    >
      <section className={styles.brainModal} role="dialog" aria-modal="true" aria-label="模型连接与助手设置">
        <header className={styles.brainModalHead}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AnatomyPrismMark size={54} running={effectiveBrain.available} />
            <div>
              <h2>模型连接设置</h2>
            </div>
          </div>
          <button type="button" autoFocus className={styles.iconButton} aria-label="关闭设置" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className={styles.brainModalBody}>
          <div className={styles.brainEngineBox}>
            <div className={styles.brainEngineRow}>
              <div>
                <strong className={styles.brainEngineTitle}>
                  {chatService
                    ? `${chatService.label}（${chatService.model}）`
                    : effectiveBrain.available
                      ? `${effectiveBrain.provider} · ${effectiveBrain.model}`
                      : '当前使用基础向导模式'}
                </strong>
                <p className={styles.brainEngineSub}>
                  {chatService
                    ? '已选定在线对话服务，支持全程研究协作与报告辅助。'
                    : effectiveBrain.source === 'custom'
                      ? '正在使用当前会话专属服务连接，关闭或刷新页面后自动失效。'
                      : effectiveBrain.available
                        ? '在线研究助手已就绪，可直接协助选题构思、数据分析、配图与成文撰写。'
                        : '如需开启自然语言深度协作，可在下方填写当前会话连接信息，或登录后在“模型设置”中保存常用服务。'}
                </p>
              </div>
              <span className={styles.brainEngineBadge} data-online={effectiveBrain.available ? 'true' : 'false'}>
                {effectiveBrain.available ? '已连接' : '未连接'}
              </span>
            </div>

            {!chatService && (
              <div className={styles.brainByokForm}>
                <div className={styles.brainByokFields}>
                  <label>
                    <span>服务商预设</span>
                    <select value={brainPresetDraft} onChange={e => setBrainPresetDraft(e.target.value as BrainPresetId)}>
                      <option value="deepseek">DeepSeek（deepseek-chat / deepseek-reasoner）</option>
                      <option value="openai">OpenAI（gpt-4o-mini / gpt-4.1）</option>
                      <option value="qwen">通义千问（qwen-plus / qwen-max）</option>
                    </select>
                  </label>
                  <label>
                    <span>指定模型名称（选填）</span>
                    <input
                      type="text"
                      value={brainModelDraft}
                      onChange={e => setBrainModelDraft(e.target.value)}
                      placeholder={brainPresetDraft === 'openai' ? 'gpt-4o-mini' : brainPresetDraft === 'qwen' ? 'qwen-plus' : 'deepseek-chat'}
                    />
                  </label>
                  <label>
                    <span>当前会话访问凭证（仅本次有效，不保存至本地磁盘）</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={brainKeyDraft}
                      onChange={e => setBrainKeyDraft(e.target.value)}
                      placeholder={brainStatus?.available ? '留空则沿用已配置服务' : '输入服务商访问凭证'}
                    />
                  </label>
                </div>
                <div className={styles.brainByokActions}>
                  {brainPresetDraft === 'deepseek' && (
                    <>
                      <button type="button" className={styles.chip} onClick={() => setBrainModelDraft('deepseek-chat')}>deepseek-chat</button>
                      <button type="button" className={styles.chip} onClick={() => setBrainModelDraft('deepseek-reasoner')}>deepseek-reasoner（深度思考）</button>
                    </>
                  )}
                  <span className={styles.spacer} />
                  {customBrain && (
                    <button
                      type="button"
                      className={styles.chip}
                      onClick={() => { setCustomBrain(null); setBrainModelDraft(''); setBrainKeyDraft(''); }}
                    >
                      恢复默认设置
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${styles.chip} ${styles.chipPrimary}`}
                    onClick={() => {
                      const cleanModel = brainModelDraft.trim() || undefined;
                      const cleanKey = brainKeyDraft.trim() || undefined;
                      if (!cleanModel && !cleanKey) setCustomBrain(null);
                      else setCustomBrain({ preset: brainPresetDraft, ...(cleanModel ? { model: cleanModel } : {}), ...(cleanKey ? { apiKey: cleanKey } : {}) });
                      onClose();
                    }}
                  >
                    应用至当前会话
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={styles.brainToolsSection}>
            <div className={styles.brainToolsHead}>
              <strong>研究助手核心能力</strong>
            </div>

            <div className={styles.brainToolGrid}>
              {[
                {
                  title: '选题与问卷设计',
                  summary: '梳理研究背景、构建概念与题项映射矩阵，并核查地区田野调研参考资料。',
                },
                {
                  title: '深度数据分析',
                  summary: '自动核查样本质量、规避统计陷阱，检验人群差异并提炼核心实证发现。',
                },
                {
                  title: '图表与素材制作',
                  summary: '生成学术三线表与高清统计配图，支持一键收存至素材架并规范插入报告。',
                },
                {
                  title: '文献核验与报告撰写',
                  summary: '核对真实学术文献信息，按章节规范生成严谨报告初稿并给出答辩审阅建议。',
                },
              ].map((cap, index) => (
                <div key={cap.title} className={styles.brainToolCard} style={{ '--stagger-i': index } as CSSProperties}>
                  <strong>{cap.title}</strong>
                  <p>{cap.summary}</p>
                </div>
              ))}
            </div>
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
              <Link href="/workspace#silicon" className={styles.theaterRibbonBtn} onClick={closeSiliconTheater}>
                去“硅基样本”↗
              </Link>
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
