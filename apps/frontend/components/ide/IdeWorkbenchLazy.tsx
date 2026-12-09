'use client';

import dynamic from 'next/dynamic';

const IdeWorkbenchShell = dynamic(() => import('./IdeWorkbenchShell'), {
  ssr: false,
  loading: () => (
    <main role="status" aria-live="polite" aria-busy="true" style={{ padding: 24, fontSize: 13 }}>
      <p>正在载入智能实证调研工作台…</p>
    </main>
  ),
});

export default function IdeWorkbenchLazy() {
  return <IdeWorkbenchShell />;
}
