'use client';

import { useState } from 'react';
import { applySectionIllustration, removeSectionIllustration, type EditorContent } from '@/lib/editor-model';
import { figureInk } from '@/lib/figure-palette';
import { sectionIllustrationFromBlob, type SectionIllustration } from '@/lib/page-art';
import type { ResultSnapshot } from '@/lib/research-quality';
import AmosDiagramDownload from './AmosDiagramDownload';

type Props = { result: ResultSnapshot; content: EditorContent; disabled: boolean; onChange: (next: EditorContent) => boolean };

export default function NativeSemImageInput({ result, content, disabled, onChange }: Props) {
  const [source, setSource] = useState<'AMOS' | 'Stata'>('AMOS');
  const [draft, setDraft] = useState<SectionIllustration>();
  const [message, setMessage] = useState('');
  const bound = content.illustrations?.find(image => image.resultId === result.id && image.nativeSource);
  const current = bound?.resultHash === result.resultHash;
  async function prepare(file?: File) {
    setDraft(undefined);
    setMessage('');
    if (!file) return;
    try {
      if (file.size > 12_000_000 || file.type !== 'image/png') throw Error('请选择不超过 12 MB 的原生 PNG。');
      const image = await sectionIllustrationFromBlob(file, result.id, '团队核对并采纳的 ' + source + ' 原生路径图');
      setDraft({ ...image, nativeSource: source, resultHash: result.resultHash });
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : '图片读取失败。'); }
  }
  function adopt() {
    if (!draft || draft.nativeSource !== source) return;
    try {
      if (onChange(applySectionIllustration(content, draft))) {
        setDraft(undefined);
        setMessage('原图已采纳，预览和导出将使用当前版本。');
      }
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : '原图采纳失败。'); }
  }
  return <div>
    <AmosDiagramDownload result={result} ink={figureInk(content)}/>
    <label>原图软件 <select value={source} disabled={disabled} onChange={e => { setSource(e.target.value === 'Stata' ? 'Stata' : 'AMOS'); setDraft(undefined); }}>
      <option>AMOS</option><option>Stata</option>
    </select></label>
    <label> 导入软件导出的路径图 <input type="file" accept="image/png" disabled={disabled}
      onChange={e => { void prepare(e.target.files?.[0]); e.target.value = ''; }}/></label>
    {draft && <div>
      {/* eslint-disable-next-line @next/next/no-img-element -- local validated raster for human review */}
      <img src={'data:' + draft.mime + ';base64,' + draft.data} alt="待核对的原生图" style={{ maxWidth: '100%', maxHeight: 260 }}/>
      <button type="button" disabled={disabled || draft.resultHash !== result.resultHash || draft.nativeSource !== source}
        onClick={adopt}>已核对构念、路径系数和显著性，采纳原图</button>
    </div>}
    {bound && <p>{current ? '已采纳 ' + bound.nativeSource + ' 原图。' : '先前原图对应的结果已变更，请重新核对并导入。'}
      <button type="button" disabled={disabled} onClick={() => onChange(removeSectionIllustration(content, result.id))}>移除原图</button></p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
