'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { shouldShowGlobalDock } from '@/lib/agent/dock';

const GlobalAgentDockPanel = dynamic(() => import('./GlobalAgentDockPanel'), {
  ssr: false,
});

export default function GlobalAgentDock() {
  const pathname = usePathname();
  if (!shouldShowGlobalDock(pathname)) return null;
  return <GlobalAgentDockPanel />;
}
