'use client';

import dynamic from 'next/dynamic';
import type { EditorContent } from '@/lib/editor-model';

export interface SubmissionPreflightLazyProps {
  standalone?: boolean;
  content?: EditorContent | null;
  onUpdateReport?: (next: EditorContent, message?: string) => void;
}

const SubmissionPreflight = dynamic<SubmissionPreflightLazyProps>(() => import('./SubmissionPreflight'), {
  ssr: false,
  loading: () => (
    <main
      id="preflight-main"
      tabIndex={-1}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="preflight-lazy-loading"
    >
      <p>正在载入提交前体检…</p>
    </main>
  ),
});

export default function SubmissionPreflightLazy(props: SubmissionPreflightLazyProps) {
  return <SubmissionPreflight {...props} />;
}
