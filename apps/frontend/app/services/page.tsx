import type { Metadata } from 'next';
import Link from 'next/link';
import HostedFrame from '@/components/hosted/HostedFrame';
import HostedServicesLazy from '@/components/hosted/HostedServicesLazy';

export const metadata: Metadata = {
  title: '服务设置｜证见 EVI-X',
  description: '平台统一托管研究算力，免配置第三方密钥；管理赛队积分余额、充值激活码核销与消费账单明细。',
};

export default function ServicesPage() {
  return (
    <HostedFrame title="算力与积分中心" subtitle="平台统一托管研究算力，免配置第三方密钥；查看赛队可用积分、核销充值码与消费明细。">
      <HostedServicesLazy />
      <p className="hosted-small"><Link href="/invites">管理注册邀请码（管理员）→</Link></p>
    </HostedFrame>
  );
}
