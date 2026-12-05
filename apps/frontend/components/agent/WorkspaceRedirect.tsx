'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function WorkspaceRedirect() {
  const router = useRouter();

  useEffect(() => {
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    const target = `/agent${search}${hash}`;
    router.replace(target);
  }, [router]);

  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: 'var(--wb-bg, #f7f8fa)',
        color: 'var(--wb-text, #111827)',
      }}
    >
      <div style={{ textAlign: 'center', maxWidth: '420px' }}>
        <p style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 600 }}>证见 EVI-X 智能研究台</p>
        <p style={{ margin: '0 0 16px', fontSize: '13px', opacity: 0.72 }}>
          所有研究模块已统一迁入智能研究台，正在自动跳转…
        </p>
        <Link href="/agent" style={{ fontSize: '13px', fontWeight: 600 }}>
          立即进入智能研究台 →
        </Link>
      </div>
    </main>
  );
}
