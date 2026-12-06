'use client';

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useKeyedListMotion } from '@/components/motion/useWorkspaceMotion';
import { RESEARCH_STAGES, type ResearchStageId } from '@/lib/agent/research-stages';
import { EvixIcon, Icon, type EvixIconId } from './icons';
import styles from './ResearchRouteBar.module.css';

const ROUTE_GROUPS: ReadonlyArray<{ id: string; label: string; icon: EvixIconId; steps: readonly ResearchStageId[] }> = [
  { id: 'topic', label: '选题与文献', icon: 'literature', steps: ['topic', 'diagnosis', 'literature'] },
  { id: 'design', label: '调查设计', icon: 'questionnaire', steps: ['questionnaire', 'sampling', 'pilot'] },
  { id: 'data', label: '数据与分析', icon: 'modeling', steps: ['collection', 'quality', 'analysis'] },
  { id: 'report', label: '报告与发现', icon: 'editorial', steps: ['findings', 'report'] },
  { id: 'delivery', label: '审查与交付', icon: 'blind-mask', steps: ['review', 'export'] },
  { id: 'defense', label: '答辩', icon: 'defense', steps: ['defense'] },
];

const ROUTE_MOTION_IDS = ['overview', ...ROUTE_GROUPS.map(g => g.id)] as const;

type ResearchRouteBarProps = {
  current: ResearchStageId | null;
  overviewActive: boolean;
  onSelect: (id: ResearchStageId) => void;
  onOverview: () => void;
};

export default function ResearchRouteBar({ current, overviewActive, onSelect, onOverview }: ResearchRouteBarProps) {
  const routeId = useId();
  const nav = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const currentStep = current ? RESEARCH_STAGES.find(step => step.id === current) : undefined;
  const activeRouteId = overviewActive
    ? 'overview'
    : ROUTE_GROUPS.find(g => !!currentStep && g.steps.includes(currentStep.id))?.id ?? null;
  const indexRef = useKeyedListMotion<HTMLDivElement>({
    ids: ROUTE_MOTION_IDS,
    activeId: activeRouteId,
    markerAxis: 'horizontal',
  });

  useEffect(() => {
    if (!openGroup) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpenGroup(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [openGroup]);

  return (
    <nav
      ref={nav}
      className={styles.route}
      aria-label="研究流程导航"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpenGroup(null);
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !openGroup) return;
        event.preventDefault();
        event.stopPropagation();
        trigger.current?.focus();
        setOpenGroup(null);
      }}
    >
      <div ref={indexRef} className={styles.index}>
        <span data-motion-marker className={styles.routeMarker} aria-hidden="true" hidden />
        <button
          type="button"
          className={styles.overview}
          data-motion-id="overview"
          aria-current={overviewActive ? 'page' : undefined}
          onClick={() => {
            setOpenGroup(null);
            onOverview();
          }}
        >
          <Icon name="grid" />
          概览
        </button>
        {ROUTE_GROUPS.map((group, idx) => {
          const active = !!currentStep && group.steps.includes(currentStep.id);
          const expanded = openGroup === group.id;
          const panelId = `${routeId}-${group.id}`;
          return (
            <div key={group.id} className={styles.group}>
              <button
                type="button"
                className={styles.groupButton}
                data-motion-id={group.id}
                data-active={active}
                aria-label={group.label}
                aria-describedby={active ? `${panelId}-current` : undefined}
                aria-expanded={expanded}
                aria-controls={expanded ? panelId : undefined}
                onClick={event => {
                  trigger.current = event.currentTarget;
                  setOpenGroup(expanded ? null : group.id);
                }}
              >
                <span className={styles.groupIndex} aria-hidden="true">{String(idx + 1).padStart(2, '0')}</span>
                <EvixIcon name={group.icon} size={14} className={styles.groupIcon} />
                <span className={styles.groupText}>
                  <span>{group.label}</span>
                  {active && <span className={styles.current} id={`${panelId}-current`}>{currentStep.label}</span>}
                </span>
                <Icon name="down" />
              </button>
              {expanded && (
                <ul className={styles.steps} id={panelId}>
                  {RESEARCH_STAGES.filter(step => group.steps.includes(step.id)).map((step, stepIdx) => (
                    <li key={step.id} style={{ '--step-i': stepIdx } as CSSProperties}>
                      <button
                        type="button"
                        className={styles.step}
                        aria-current={current === step.id ? 'step' : undefined}
                        onClick={() => {
                          trigger.current?.focus();
                          setOpenGroup(null);
                          onSelect(step.id);
                        }}
                      >
                        {step.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
