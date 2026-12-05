'use client';

import dynamic from 'next/dynamic';

const HostedServices = dynamic(() => import('./HostedServices'), {
  ssr: false,
  loading: () => (
    <p className="hosted-empty" role="status" aria-live="polite" aria-busy="true">
      正在读取服务设置…
    </p>
  ),
});

export default function HostedServicesLazy() {
  return <HostedServices />;
}
