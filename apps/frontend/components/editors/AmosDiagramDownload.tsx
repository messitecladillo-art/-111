'use client';

import { useState } from 'react';
import type { FigureInk } from '@/lib/figure-palette';
import type { ResultSnapshot } from '@/lib/research-quality';

export default function AmosDiagramDownload({ result, ink }: { result: ResultSnapshot; ink: FigureInk }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const [{ extractRamSemSpec }, { buildAmosDiagram }] = await Promise.all([
        import('@/lib/ram-sem-figure'), import('@/lib/native-amos-diagram'),
      ]);
      const spec = extractRamSemSpec(result);
      if (!spec) throw Error('该快照缺少结构路径定义。');
      const bytes = buildAmosDiagram({ ...spec, classification: result.classification }, ink, result);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = result.title.replace(/[<>:"/\\|?*]/gu, '-') + '.amw';
        anchor.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'AMOS 结构图导出失败。');
    } finally {
      setBusy(false);
    }
  }
  return <div data-paper-interactive>
    <button type="button" disabled={busy} onClick={download}>{busy ? '生成中…' : '在 AMOS 中绘图（下载 .amw）'}</button>
    {error && <span role="alert">{error}</span>}
  </div>;
}
