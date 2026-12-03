'use client';

import { useEffect, useRef, useState } from 'react';
import type { EditorContent } from '@/lib/editor-model';
import { buildDiagramResultSnapshot, parseDiagramSpec, type DiagramGraphSpec } from '@/lib/diagram-figures';
import { IMAGE_GEN_MODELS } from '@/lib/agent/image-gen-engine';
import { adoptFrameworkArt, frameworkArtPrompt, requestFrameworkArt } from '@/lib/agent/framework-art';
import { sectionIllustrationDataUrl, type SectionIllustration } from '@/lib/page-art-schema';
import { browserFrameColors } from '@/lib/frame-cloud-palette';
import type { ResultSnapshot } from '@/lib/research-quality';
import styles from './Studio.module.css';

type Props = {
  content: EditorContent;
  canvas?: { title: string; graph: DiagramGraphSpec; original?: ResultSnapshot };
  sectionId?: string;
  onUpdateReport: (content: EditorContent, message: string) => void;
};

export default function FrameworkArtPanel({ content, canvas, sectionId, onUpdateReport }: Props) {
  const registered = (content.quality?.results ?? []).filter(r => r.method === 'framework' && r.rows.length);
  const [choice, setChoice] = useState(canvas ? '' : registered[0]?.id ?? '');
  const [destinations, setDestinations] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    const check = new AbortController();
    void fetch('/api/agent/image-gen?purpose=research_framework', { signal: check.signal, cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(status => { if (!check.signal.aborted) setDestinations(status?.localGenerationEnabled ? status.destinations ?? {} : {}); })
      .catch(() => { if (!check.signal.aborted) setDestinations({}); });
    return () => check.abort();
  }, []);
  const legacyFrame = !content.figurePalette && !content.frameImage?.palette ? content.frameImage : undefined;
  const [sampledFrame, setSampledFrame] = useState<string>();
  useEffect(() => {
    if (!legacyFrame) return;
    let current = true;
    void browserFrameColors(legacyFrame).then(() => { if (current) setSampledFrame(legacyFrame.data); });
    return () => { current = false; };
  }, [legacyFrame]);
  const selected = registered.find(r => r.id === choice) ?? (!canvas ? registered[0] : undefined);
  const graph = selected ? parseDiagramSpec(selected) : canvas?.graph;
  const title = selected?.title ?? canvas?.title;
  if (!graph || title === undefined) return null;
  let prompt = '';
  let errorMessage = '';
  let source = selected;
  try {
    prompt = frameworkArtPrompt(content, title, graph);
    if (!selected && canvas?.original && !choice) {
      const original = canvas.original;
      const originalGraph = parseDiagramSpec(original);
      if (frameworkArtPrompt(content, original.title, originalGraph) === prompt) source = original;
    }
  } catch (error) { errorMessage = error instanceof Error ? error.message : '无法读取框图。'; }
  return <section className={styles.panel} aria-label="研究框架生图">
    <h4>按课题绘制研究框架</h4>
    {registered.length > 0 && <label className={styles.field}>框图来源
      <select className={styles.select} value={selected?.id ?? ''} onChange={e => setChoice(e.target.value)}>
        {canvas && <option value="">当前画布</option>}
        {registered.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
      </select>
    </label>}
    {errorMessage ? <p role="status">{errorMessage}</p> : (!destinations || (legacyFrame && sampledFrame !== legacyFrame.data)) ? <p role="status">正在读取报告色板与绘图通道…</p> :
      !Object.values(destinations).some(Boolean) ? <p role="status">当前工作台的在线绘图通道未启用。请在启用了本地绘图网关的预览中打开本项目。</p> :
      <GenerationForm key={JSON.stringify([prompt, source?.resultHash, sectionId])}
        destinations={destinations} content={content} title={title} graph={graph} selected={source} prompt={prompt} sectionId={sectionId} onUpdateReport={onUpdateReport}/>}
  </section>;
}

function GenerationForm({ content, title, graph, selected, prompt, sectionId, onUpdateReport, destinations }:
  Pick<Props, 'content' | 'sectionId' | 'onUpdateReport'> & {
    title: string; graph: DiagramGraphSpec; selected?: ResultSnapshot; prompt: string; destinations: Record<string, string>;
  }) {
  const [model, setModel] = useState('gpt-image-2');
  const [apiKey, setApiKey] = useState('');
  const [candidate, setCandidate] = useState<{ snapshot: ResultSnapshot; image: SectionIllustration } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const generate = async () => {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setBusy(true); setCandidate(null); setMessage('正在生成框架图…');
    try {
      const snapshot = selected ?? await buildDiagramResultSnapshot({
        id: crypto.randomUUID(), title, spec: graph, sourceName: '团队核对的框架画布',
        classification: content.quality?.results.length && content.quality.results.every(r => r.classification === 'simulated') ? 'simulated' : 'user_provided',
      });
      const image = await requestFrameworkArt({ prompt, modelId: model, resultId: snapshot.id, accent: content.accent,
        apiKey, signal: AbortSignal.any([active.signal, AbortSignal.timeout(125000)]) });
      if (!active.signal.aborted) {
        setCandidate({ snapshot, image });
        setMessage('请核对图中文字、连线和方向后采纳。');
      }
    } catch (error) {
      if (!active.signal.aborted) setMessage(error instanceof Error ? error.message : '生图失败，请检查服务连接。');
    } finally {
      controller.current = null;
      if (!active.signal.aborted) setBusy(false);
    }
  };
  const accept = () => {
    if (!candidate) return;
    try {
      const applied = adoptFrameworkArt(content, candidate.snapshot, candidate.image, sectionId, Boolean(selected));
      const section = applied.content.report.find(s => s.id === applied.sectionId);
      const note = `已将“${title}”的生成图采纳到“${section?.title ?? '研究框架'}”。`;
      onUpdateReport(applied.content, note); setCandidate(null); setMessage(note);
    } catch (error) { setMessage(error instanceof Error ? error.message : '无法将生成图写入报告。'); }
  };
  const models = IMAGE_GEN_MODELS.filter(m => ['gpt-image-2', 'gpt-image-1.5', 'gemini-3-pro-image'].includes(m.id));
  const destination = destinations[models.find(m => m.id === model)?.provider ?? ''];
  return <>
    <details><summary>查看将发送的图文（{graph.nodes.length} 个节点，{graph.edges.length} 条关系）</summary>
      <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{prompt}</pre>
    </details>
    <label className={styles.field}>绘图服务
      <select className={styles.select} value={model} disabled={busy} onChange={e => {setModel(e.target.value); setCandidate(null); setApiKey(''); setMessage('');}}>
        {models.map(m => <option key={m.id} value={m.id}>{m.provider === 'gemini' ? 'Google' : 'OpenAI'} · {m.apiModel}</option>)}
      </select>
    </label>
    <details><summary>本次使用个人绘图密钥</summary>
      <label className={styles.field}>所选服务的 API Key
        <input type="password" className={styles.input} autoComplete="off" value={apiKey} disabled={busy}
          onChange={e => setApiKey(e.target.value)} placeholder="留空使用本地网关已配置的密钥"/>
      </label>
    </details>
    <p className={styles.muted}>{destination ? `将向 ${destination} 发送上方图文与配色，由所用密钥的账户计费。` : '所选服务的地址无效，请检查本地绘图配置。'}</p>
    <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy || !destination} onClick={() => void generate()}>
      {busy ? '生成中…' : '确认图文并调用生图'}
    </button>
    {candidate && <>
      {/* The bytes were checked against the dimensions and MIME of the persisted SectionIllustration. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={sectionIllustrationDataUrl(candidate.image)} alt={title + ' · 生图预览'} style={{ width: '100%', height: 'auto' }}/>
      <a className={styles.btn} href={sectionIllustrationDataUrl(candidate.image)} download={title + (candidate.image.mime === 'image/png' ? '.png' : '.jpg')}>下载原图核对</a>
      <button type="button" className={styles.btn} onClick={accept}>已核对图文，采纳到报告</button>
    </>}
    {message && <p role="status">{message}</p>}
  </>;
}
