'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import type { Service } from '@evix/shared';
import type { WorkKind } from '@/components/figures/report-workstation/ReportWorkstationLazy';
import type { Questionnaire } from '@/lib/questionnaire';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { EffectiveBrainSummary } from './AgentModelConfigModal';

const AgentModelConfigModal = dynamic(
  () => import('./AgentModelConfigModal').then(m => m.AgentModelConfigModal),
  { ssr: false, loading: () => <p role="status">正在准备模型连接设置</p> },
);

const AgentEmptyWorkbenchInner = dynamic(
  () => import('./AgentShellSecondaryPanels').then(m => m.AgentEmptyWorkbench),
  { ssr: false, loading: () => <p role="status">正在准备智能研究工作台</p> },
);

const AgentTheaterOverlayInner = dynamic(
  () => import('./AgentShellSecondaryPanels').then(m => m.AgentTheaterOverlay),
  { ssr: false, loading: () => <p role="status">正在准备硅基样本预演</p> },
);

export type AgentColdBrainModalProps = {
  chatService: Service | null;
  effectiveBrain: EffectiveBrainSummary;
  brainStatus: BrainStatus | null;
  customBrain: CustomBrainOverride | null;
  setCustomBrain: (next: CustomBrainOverride | null) => void;
  onOpenServices?: () => void;
  onClose: () => void;
};

export function AgentColdBrainModal({
  chatService,
  effectiveBrain,
  brainStatus,
  customBrain,
  setCustomBrain,
  onOpenServices,
  onClose,
}: AgentColdBrainModalProps) {
  const [brainPresetDraft, setBrainPresetDraft] = useState<BrainPresetId>('deepseek');
  const [brainModelDraft, setBrainModelDraft] = useState('');
  const [brainKeyDraft, setBrainKeyDraft] = useState('');

  return (
    <AgentModelConfigModal
      chatService={chatService}
      effectiveBrain={effectiveBrain}
      brainStatus={brainStatus}
      brainPresetDraft={brainPresetDraft}
      setBrainPresetDraft={setBrainPresetDraft}
      brainModelDraft={brainModelDraft}
      setBrainModelDraft={setBrainModelDraft}
      brainKeyDraft={brainKeyDraft}
      setBrainKeyDraft={setBrainKeyDraft}
      customBrain={customBrain}
      setCustomBrain={setCustomBrain}
      onOpenServices={onOpenServices}
      onClose={onClose}
    />
  );
}

type FullEmptyProps = ComponentProps<typeof import('./AgentShellSecondaryPanels')['AgentEmptyWorkbench']>;
export type AgentColdEmptyWorkbenchProps = Omit<FullEmptyProps, 'benchStation' | 'setBenchStation'>;

export function AgentColdEmptyWorkbench(props: AgentColdEmptyWorkbenchProps) {
  const [benchStation, setBenchStation] = useState<WorkKind>('survey');
  return <AgentEmptyWorkbenchInner {...props} benchStation={benchStation} setBenchStation={setBenchStation} />;
}

type FullTheaterProps = ComponentProps<typeof import('./AgentShellSecondaryPanels')['AgentTheaterOverlay']>;
export type AgentColdTheaterOverlayProps = Omit<
  FullTheaterProps,
  'theaterTopicDesign' | 'ensureTheaterTopicDesign'
>;

export function AgentColdTheaterOverlay(props: AgentColdTheaterOverlayProps) {
  const [theaterTopicDesign, setTheaterTopicDesign] = useState<{ topic: string; design: Questionnaire } | null>(null);
  const ensureTheaterTopicDesign = useCallback((rawTopic: string) => {
    void import('@/lib/agent/agent-shell-cold-bridge').then(m =>
      m.executeEnsureTheaterTopicDesignCold(rawTopic, built =>
        setTheaterTopicDesign(prev => (prev?.topic === built.topic ? prev : built)),
      ),
    );
  }, []);
  const { open, topic } = props.theaterConfig;
  useEffect(() => {
    if (open && topic) ensureTheaterTopicDesign(topic);
  }, [open, topic, ensureTheaterTopicDesign]);

  return (
    <AgentTheaterOverlayInner
      {...props}
      theaterTopicDesign={theaterTopicDesign}
      ensureTheaterTopicDesign={ensureTheaterTopicDesign}
    />
  );
}
