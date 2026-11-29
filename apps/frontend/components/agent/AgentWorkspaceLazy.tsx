'use client';

import dynamic from 'next/dynamic';

const AgentWorkspace = dynamic(() => import('./AgentWorkspace'), {
  ssr: false,
  loading: () => (
    <main role="status" aria-live="polite" aria-busy="true">
      <p>正在载入对话工作区…</p>
    </main>
  ),
});

export default function AgentWorkspaceLazy() {
  return <AgentWorkspace />;
}
