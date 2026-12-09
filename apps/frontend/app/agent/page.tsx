import type { Metadata } from 'next';
import IdeWorkbenchLazy from '@/components/ide/IdeWorkbenchLazy';

export const metadata: Metadata = {
  title: '证见 EVI-X｜智能实证调研工作台',
  description: '在一段对话中贯通问卷设计、抽样核验、统计分析与报告成文，自动排查尚待补齐的实证盲区。',
};

export default function AgentPage() {
  return <IdeWorkbenchLazy />;
}
