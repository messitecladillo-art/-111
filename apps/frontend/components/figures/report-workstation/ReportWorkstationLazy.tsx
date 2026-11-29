'use client';

import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';
import type ReportWorkstationType from './ReportWorkstation';
import type { WorkKind, WorkstationTelemetry } from './ReportWorkstation';

export type { WorkKind, WorkstationTelemetry };
export type ReportWorkstationProps = ComponentProps<typeof ReportWorkstationType>;

const ReportWorkstationLazy = dynamic<ReportWorkstationProps>(
  () => import('./ReportWorkstation'),
  {
    ssr: false,
    loading: () => <div role="status" aria-live="polite">正在准备研究工作台视图…</div>,
  },
);

export default ReportWorkstationLazy;
