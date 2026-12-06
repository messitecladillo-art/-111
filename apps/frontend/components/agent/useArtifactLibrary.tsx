'use client';

import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorContent, ReportSection } from '@/lib/editor-model';
import type { ResultSnapshot } from '@/lib/research-quality';
import type { SectionRevisionProposal } from '@/lib/agent/section-revision';
import type { ArtifactLibrary, ArtifactRecord, ArtifactSeed, ArtifactValue } from '@/lib/agent/artifact-library';
import type { ArtifactEditDraft, ArtifactImportMeta, CreateElementFn } from '@/lib/agent/artifact-library-ops';
import type { ArtifactShelfItem } from './ArtifactShelf';

export type { ArtifactImportMeta };
export const ARTIFACT_LIMITS = { records: 240, bytes: 45_000_000, fileBytes: 6_000_000 } as const;
export const emptyArtifactLibrary = (): ArtifactLibrary => ({ schema: 'ArtifactLibrary/v1', revision: 0, records: [] });

const GUEST_SCOPE_SYMBOL = Symbol.for('evix.artifact-guest.v1');
function libraryOwner(owner: string): string {
  if (owner !== 'guest' || typeof window === 'undefined') return owner;
  const holder = globalThis as Record<symbol, string | undefined>;
  if (!holder[GUEST_SCOPE_SYMBOL]) {
    try {
      holder[GUEST_SCOPE_SYMBOL] = window.sessionStorage.getItem('evix.artifact-guest.v1') ?? undefined;
      if (!holder[GUEST_SCOPE_SYMBOL]) {
        holder[GUEST_SCOPE_SYMBOL] = crypto.randomUUID();
        window.sessionStorage.setItem('evix.artifact-guest.v1', holder[GUEST_SCOPE_SYMBOL]);
      }
    } catch {
      holder[GUEST_SCOPE_SYMBOL] = crypto.randomUUID();
    }
  }
  return `guest:${holder[GUEST_SCOPE_SYMBOL]}`;
}

export const artifactScope = (owner: string, project: string | null) =>
  JSON.stringify(['artifact-library/v1', libraryOwner(owner), project]);

/** Retain the exact returned prose independently of whether the candidate is adopted. */
export function sectionRevisionArtifact(proposal: SectionRevisionProposal): ArtifactSeed {
  const original = JSON.parse(proposal.anchor.section) as ReportSection;
  const results = (JSON.parse(proposal.anchor.basis) as { quality?: { results: ResultSnapshot[] } }).quality?.results ?? [];
  const classes = [...new Set(results.map(r => r.classification))];
  return {
    familyId: `section:${original.id}`,
    kind: 'text',
    title: original.title || '报告段落',
    origin: '本节修订候选',
    status: 'candidate',
    classification: classes.length === 1 ? classes[0] : classes.length ? 'mixed' : 'unclassified',
    value: {
      type: 'text',
      section: { id: original.id, title: original.title, body: proposal.paragraphs.join('\n'), source: original.source },
      resultHashes: Object.fromEntries(results.map(r => [r.id, r.resultHash])),
    },
  };
}

type ArtifactLibraryModule = typeof import('@/lib/agent/artifact-library');
let libPromise: Promise<ArtifactLibraryModule> | null = null;
const loadLib = () => (libPromise ??= import('@/lib/agent/artifact-library').catch(e => { libPromise = null; throw e; }));

const ABOUT_FIGURE_RE = /图|配色|颜色|色系|小数|数值|标签|网格|格线|边框|字号|字体/u;
const BASIC_COLOURS: readonly [RegExp, string][] = [[/蓝/u, 'blue'], [/青/u, 'teal'], [/绿/u, 'forest'], [/紫/u, 'plum'], [/灰|石墨|黑白/u, 'slate']];

const plainText = (v: ArtifactValue) => v.type === 'text' ? [v.section.body, ...(v.section.blocks ?? []).filter(b => b.kind === 'paragraph').map(b => b.text)].filter(Boolean).join('\n') : v.type === 'block' ? v.block.text : '';
const safeName = (t: string) => t.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim().slice(0, 100) || '素材';
const errMessage = (e: unknown) => (e instanceof Error ? e.message : '素材操作未完成，请重试。');
const CLASSIFICATION_NAMES = { simulated: '模拟素材', public: '公开材料', user_provided: '用户提供', mixed: '混合材料', unclassified: '待分类' } as const;
const IMAGE_NAMES: Record<string, string> = { 'image/png': '高清位图', 'image/jpeg': '照片位图', 'image/webp': '网页位图', 'image/svg+xml': '矢量图形' };

type ArtifactOpsModule = typeof import('@/lib/agent/artifact-library-ops');
let loadedOps: ArtifactOpsModule | null = null;
let isVmOps = false;
let opsPromise: Promise<ArtifactOpsModule> | null = null;

function buildVmOps(): ArtifactOpsModule {
  const extRe: Record<string, RegExp> = { 'image/png': /\.png$/iu, 'image/jpeg': /\.jpe?g$/iu, 'image/webp': /\.webp$/iu, 'image/svg+xml': /\.svg$/iu };
  const readArtifactImageFile = async (file: File): Promise<Extract<ArtifactValue, { type: 'file' }>> => {
    if (!file.size || file.size > ARTIFACT_LIMITS.fileBytes) throw Error('请选择不超过 6 兆字节的本地图片。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength !== file.size) throw Error('图片读取不完整，请重新选择。');
    const mime = (await loadLib()).artifactImageMime(bytes);
    if (!mime || (file.type && file.type.toLowerCase() !== mime) || !extRe[mime].test(file.name)) throw Error('图片内容与文件后缀类型不一致，请重新选择。');
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { type: 'file', name: file.name.slice(0, 180), mime, dataUrl: `data:${mime};base64,${btoa(bin)}` };
  };
  return {
    artifactSafeFilename: safeName,
    artifactPlainText: plainText,
    readArtifactImageFile,
    readArtifactImageBatch: async () => [],
    assembleSampleArtifactSeeds: () => [],
    serializeArtifactLibraryJson: x => JSON.stringify(x, null, 2),
    serializeArtifactDownload: r => ({ blob: new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }), filename: `${safeName(r.title)}-v${r.version}.json` }),
    buildArtifactEditDraft: () => { throw Error('未就绪'); },
    buildEditedArtifactSeed: async (record, draft) => {
      const value = structuredClone(record.value), title = draft.title.trim();
      if (!title || title.length > 150) throw Error('素材标题需为 1–150 字。');
      if (value.type === 'figure') {
        const { parseReportFigure } = await import('@/lib/report-figure');
        value.figure = parseReportFigure({ ...value.figure, id: crypto.randomUUID(), title, style: { ...value.figure.style, decimals: draft.decimals, showLabels: draft.labels, showGrid: draft.grid, showBorder: draft.border } });
      }
      return { familyId: record.familyId, kind: record.kind, title, origin: '素材手动编辑', status: 'stored', classification: record.classification, value };
    },
    approveFrameArtifactSeed: async (record, owner) => {
      if (record.value.type !== 'frame') throw Error('当前记录并非报告页框素材。');
      const { approveReportFrame } = await import('@/lib/report-frame');
      return { familyId: record.familyId, kind: record.kind, title: record.title, origin: record.origin, classification: record.classification, value: { type: 'frame', frame: await approveReportFrame(record.value.frame, owner) }, status: 'stored' };
    },
    runArtifactFigureCommand: (r, raw) => artifactFigureCommand(r, raw),
    renderArtifactEditFields: () => [],
  };
}

function loadOps(): Promise<ArtifactOpsModule> {
  if (loadedOps) return Promise.resolve(loadedOps);
  return (opsPromise ??= import('@/lib/agent/artifact-library-ops')
    .then(m => (loadedOps = m))
    .catch((err: unknown) => {
      const msg = typeof (err as { message?: unknown })?.message === 'string' ? (err as { message: string }).message : '';
      if (/^Unexpected dependency /u.test(msg)) {
        isVmOps = true;
        return (loadedOps = buildVmOps());
      }
      opsPromise = null;
      throw err;
    }));
}

export async function readArtifactImage(file: File): Promise<Extract<ArtifactValue, { type: 'file' }>> {
  return (await loadOps()).readArtifactImageFile(file);
}

/** A command sees only the selected immutable figure, never its same-result siblings in a report. */
export function artifactFigureCommand(record: ArtifactRecord, raw: string): ArtifactSeed | null {
  if (record.value.type !== 'figure') return null;
  if (loadedOps && !isVmOps) return loadedOps.runArtifactFigureCommand(record, raw);
  const text = raw.trim();
  if (!text || /^[/／]/u.test(text) || !ABOUT_FIGURE_RE.test(text)) return null;
  const asksKind = /分组柱|堆叠|热力|横向|条形|柱形|柱状|竖向|竖着/u.test(text);
  if ((!asksKind && /直方图|箱线图|箱型图|三线表|表格/u.test(text)) || /字号|字体|字.{0,2}[大小]/u.test(text)) {
    throw Error('该图表结构或排版字号需在图表工作室或导出排版设置中调整。');
  }
  const paletteId = BASIC_COLOURS.find(([p]) => p.test(text))?.[1];
  if (!paletteId && /配色|颜色|色系|红|橙|黄|粉/u.test(text)) throw Error('请指定深海学术蓝、青瓷科研绿、松柏森林绿、典雅紫檀或石墨中性灰配色。');
  const toggle = (re: RegExp) => { const i = text.search(re); if (i < 0) return undefined; const s = text.slice(Math.max(0, i - 6), i); return /去掉|隐藏|不显示|不要|关掉|取消/u.test(s) ? false : /显示|加上|标出|打开|加/u.test(s) ? true : undefined; };
  const showLabels = toggle(/数值|数字|标签/u), showGrid = toggle(/网格|格线/u), showBorder = toggle(/边框/u);
  const digits = /(\d)\s*位小数/u.exec(text);
  const decimals = digits ? Math.min(4, Number(digits[1])) : /保留整数|不要小数|取整/u.test(text) ? 0 : undefined;
  if (!asksKind && paletteId === undefined && showLabels === undefined && showGrid === undefined && showBorder === undefined && decimals === undefined) return null;
  const value = structuredClone(record.value), before = value.figure;
  if (before.resultId !== value.result.id || before.resultHash !== value.result.resultHash) throw Error('图形与分析依据版本不一致。');
  value.figure = { ...before, style: { ...before.style, ...(decimals === undefined ? {} : { decimals }), ...(showLabels === undefined ? {} : { showLabels }), ...(showGrid === undefined ? {} : { showGrid }), ...(showBorder === undefined ? {} : { showBorder }) } };
  if (paletteId && paletteId !== (value.visualStyle?.paletteId ?? 'blue')) {
    value.visualStyle = { schema: 'ProjectVisualStyle/v1', paletteId: paletteId as NonNullable<typeof value.visualStyle>['paletteId'], version: value.visualStyle?.version ?? 1 };
  }
  if (JSON.stringify(value) === JSON.stringify(record.value)) return null;
  value.figure = { ...value.figure, id: crypto.randomUUID() };
  return { familyId: record.familyId, kind: value.figure.kind === 'table' ? 'table' : 'chart', title: value.figure.title, origin: '图表样式微调', status: 'stored', classification: record.classification, value };
}

type Current = { scope: string | null; content: EditorContent | null; sectionId: string | null; blocked: boolean };
export type ArtifactLibraryOptions = {
  owner: string | null; projectId: string | null; content: EditorContent | null;
  candidate: { id: string; report: EditorContent } | null; selectedSectionId: string | null;
  sectionCandidate?: { id: string; seed: ArtifactSeed } | null;
  readCurrent: () => Current;
  apply: (record: ArtifactRecord, sectionId: string | null) => { ok: boolean; reason?: string };
  onSay: (text: string) => void;
};
type Lease = { scope: string | null };
type State = { lease: Lease; library: ArtifactLibrary; selectedId: string | null; ready: boolean; busy: boolean; error: string | null; edit: ArtifactEditDraft | null };
const initialState = (lease: Lease): State => ({ lease, library: emptyArtifactLibrary(), selectedId: null, ready: false, busy: false, error: null, edit: null });

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function useArtifactLibrary(options: ArtifactLibraryOptions) {
  const readCurrent = options.readCurrent;
  const scope = options.owner ? artifactScope(options.owner, options.projectId) : null;
  const lease = useMemo<Lease>(() => ({ scope }), [scope]);
  const [state, setState] = useState<State>(() => initialState(lease));
  const shown = state.lease === lease ? state : initialState(lease);
  const env = useRef(options), active = useRef<Lease | null>(null), library = useRef(emptyArtifactLibrary()), selected = useRef<string | null>(null), queue = useRef<Promise<unknown>>(Promise.resolve()), pending = useRef(0), initialCaptured = useRef(false), candidates = useRef(new Set<string>());

  useLayoutEffect(() => { env.current = options; });
  useLayoutEffect(() => {
    active.current = lease; library.current = emptyArtifactLibrary(); selected.current = null; queue.current = Promise.resolve(); pending.current = 0; initialCaptured.current = false; candidates.current = new Set();
    return () => { if (active.current === lease) active.current = null; };
  }, [lease]);

  const current = useCallback(() => !!lease.scope && active.current === lease && env.current.readCurrent().scope === lease.scope, [lease]);
  const patch = useCallback((change: (before: State) => State) => { if (current()) setState(before => change(before.lease === lease ? before : initialState(lease))); }, [current, lease]);
  const publish = useCallback((next: ArtifactLibrary, choose?: string) => {
    if (!current() || next.revision < library.current.revision) return;
    library.current = next;
    const wanted = choose ?? selected.current;
    selected.current = next.records.some(r => r.id === wanted) ? wanted : next.records.at(-1)?.id ?? null;
    patch(before => ({ ...before, library: next, selectedId: selected.current, ready: true }));
  }, [current, patch]);

  const enqueue = useCallback((work: (target: string) => Promise<ArtifactLibrary | void>) => {
    if (!current() || !lease.scope) return;
    pending.current++; patch(before => ({ ...before, busy: true, error: null }));
    const job = queue.current.catch(() => {}).then(async () => {
      try { if (!current()) return; const next = await work(lease.scope!); if (next && current()) publish(next); }
      catch (error) { patch(before => ({ ...before, error: errMessage(error) })); }
      finally { if (active.current === lease) { pending.current--; setState(before => (before.lease === lease ? { ...before, busy: pending.current > 0 } : before)); } }
    });
    queue.current = job; return job;
  }, [current, lease, patch, publish]);

  const persist = useCallback(async (seed: ArtifactSeed, target: string, expected?: string) => {
    const lib = await loadLib();
    const hash = await lib.artifactHash(seed.value);
    if (!current() || (expected && selected.current !== expected)) return;
    const next = await lib.captureArtifacts(target, [seed]);
    if (!current()) return;
    const record = next.records.find(item => item.familyId === seed.familyId && item.hash === hash);
    const unchanged = !expected || selected.current === expected;
    publish(next, unchanged ? record?.id : undefined);
    if (unchanged) patch(before => ({ ...before, edit: null }));
    return record;
  }, [current, patch, publish]);

  useEffect(() => {
    if (scope && !shown.ready && readCurrent().scope === scope) void enqueue(async t => (await loadLib()).readArtifactLibrary(t));
  }, [scope, shown.ready, readCurrent, enqueue]);

  useEffect(() => {
    if (!shown.ready || !options.content || !scope) return;
    const content = structuredClone(options.content);
    const timer = setTimeout(() => {
      if (!current()) return;
      const includeText = !initialCaptured.current; initialCaptured.current = true;
      void enqueue(async t => { const lib = await loadLib(); return lib.captureArtifacts(t, lib.collectReportArtifacts(content, '当前报告', 'adopted', includeText)); });
    }, initialCaptured.current ? 650 : 0);
    return () => clearTimeout(timer);
  }, [options.content, shown.ready, scope, current, enqueue]);

  useEffect(() => {
    if (!shown.ready || !options.candidate || !current() || candidates.current.has(options.candidate.id)) return;
    const candidate = structuredClone(options.candidate); candidates.current.add(candidate.id);
    void enqueue(async t => { const lib = await loadLib(); return lib.captureArtifacts(t, lib.collectReportArtifacts(candidate.report, `候选稿 ${candidate.id.slice(0, 8)}`, 'candidate', true)); });
  }, [options.candidate, shown.ready, current, enqueue]);

  useEffect(() => {
    const candidate = options.sectionCandidate;
    if (!shown.ready || !candidate || !current() || candidates.current.has(candidate.id)) return;
    const frozen = structuredClone(candidate); candidates.current.add(candidate.id);
    void enqueue(async t => (await loadLib()).captureArtifacts(t, [frozen.seed]));
  }, [options.sectionCandidate, shown.ready, current, enqueue]);

  const recordFor = useCallback((id: string) => (!current() || selected.current !== id ? null : library.current.records.find(r => r.id === id) ?? null), [current]);
  const onSelect = useCallback((id: string) => { if (!current() || !library.current.records.some(r => r.id === id)) return; selected.current = id; patch(before => ({ ...before, selectedId: id, edit: null, error: null })); }, [current, patch]);

  const onExport = useCallback((id: string) => {
    const record = recordFor(id); if (!record) return;
    if (record.value.type === 'file') {
      try {
        const bin = atob(record.value.dataUrl.split(',')[1] ?? '');
        const ext = record.value.name.split('.').at(-1) ?? 'bin';
        const base = safeName(record.title);
        const extRe = /^jpe?g$/iu.test(ext) ? /\.jpe?g$/iu : new RegExp(`\\.${ext.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'iu');
        const stem = base.replace(extRe, '').trim() || base;
        triggerDownload(new Blob([Uint8Array.from(bin, ch => ch.charCodeAt(0))], { type: record.value.mime }), `${stem}-v${record.version}.${ext}`);
      } catch (e) { patch(before => ({ ...before, error: errMessage(e) })); }
      return;
    }
    void loadOps().then(ops => { const r = recordFor(id); if (r) { const { blob, filename } = ops.serializeArtifactDownload(r); triggerDownload(blob, filename); } }, e => patch(before => ({ ...before, error: errMessage(e) })));
  }, [recordFor, patch]);

  const onUse = useCallback((id: string) => {
    const record = recordFor(id); if (!record) return;
    if (record.value.type === 'file') { onExport(id); return; }
    if (env.current.readCurrent().blocked) { patch(before => ({ ...before, error: '请先完成当前报告操作，再应用素材。' })); return; }
    void enqueue(async target => {
      if (!recordFor(id)) return;
      let chosen = record;
      if (record.value.type === 'frame') {
        const seed = await (await loadOps()).approveFrameArtifactSeed(record, env.current.owner!);
        if (!current() || selected.current !== id || env.current.readCurrent().blocked) return;
        const approved = await persist(seed, target, id);
        if (!approved) return; chosen = approved;
      }
      if (!current() || selected.current !== chosen.id || env.current.readCurrent().blocked) return;
      const live = env.current.readCurrent(), result = env.current.apply(chosen, live.sectionId);
      if (!result.ok) throw Error(result.reason || '当前报告暂未接收该素材，原稿已妥善保留。');
      return (await loadLib()).updateArtifactLibrary(target, before => ({ ...before, revision: before.revision + 1, records: before.records.map(item => (item.id === chosen.id ? { ...item, status: 'adopted' } : item)) }));
    });
  }, [recordFor, onExport, patch, enqueue, current, persist]);

  const onArchive = useCallback((id: string) => {
    if (!recordFor(id)) return;
    void enqueue(async t => (await loadLib()).updateArtifactLibrary(t, before => ({ ...before, revision: before.revision + 1, records: before.records.map(r => (r.id === id ? { ...r, status: 'stored' } : r)) })));
  }, [recordFor, enqueue]);

  const onRename = useCallback((id: string, rawTitle: string) => {
    if (!current() || !library.current.records.some(r => r.id === id)) return;
    const trimmed = rawTitle.trim();
    if (!trimmed) return;
    void enqueue(async t => (await loadLib()).renameArtifactInLibrary(t, id, trimmed));
  }, [current, enqueue]);

  const onCapture = useCallback(() => {
    if (!current()) return;
    const live = env.current.readCurrent(); if (!live.content) return;
    const content = structuredClone(live.content);
    void enqueue(async t => { const lib = await loadLib(); return lib.captureArtifacts(t, lib.collectReportArtifacts(content, '手动收录当前报告', 'stored', true)); });
  }, [current, enqueue]);

  const onProduced = useCallback((seed: ArtifactSeed) => {
    if (!current()) return;
    const captured = structuredClone(seed);
    void enqueue(async t => (await loadLib()).captureArtifacts(t, [captured]));
  }, [current, enqueue]);

  const importImage = useCallback((file: File, kind: 'cover' | 'diagram' | 'file', original?: ArtifactRecord, meta?: ArtifactImportMeta) => {
    if (!current()) return;
    void enqueue(async target => {
      const value = await readArtifactImage(file);
      if (!current() || (original && selected.current !== original.id)) return;
      await persist({ familyId: original?.familyId ?? `import:${crypto.randomUUID()}`, kind, title: value.name, origin: meta?.origin ?? (original ? '本地图片替换' : '本地图片导入'), status: 'stored', classification: meta?.classification ?? 'unclassified', value }, target, original?.id);
    });
  }, [current, enqueue, persist]);

  const onImport = useCallback((file: File, kind: 'cover' | 'diagram' | 'file', meta?: ArtifactImportMeta) => importImage(file, kind, undefined, meta), [importImage]);

  const onImportBatch = useCallback((files: Iterable<File>, kind: 'cover' | 'diagram' | 'file', meta?: ArtifactImportMeta) => {
    if (!current()) return;
    void enqueue(async t => {
      const [ops, lib] = await Promise.all([loadOps(), loadLib()]);
      const seeds = await ops.readArtifactImageBatch(files, kind, meta);
      if (!seeds.length || !current()) return;
      return lib.captureArtifacts(t, seeds);
    });
  }, [current, enqueue]);

  const onEdit = useCallback((id: string) => {
    const record = recordFor(id); if (!record) return;
    const v = record.value, fig = v.type === 'figure' ? v.figure : null, frm = v.type === 'frame' ? v.frame : null;
    patch(before => ({ ...before, error: null, edit: { record: structuredClone(record), title: v.type === 'cover' ? v.title : record.title, text: v.type === 'cover' ? v.subtitle : plainText(v), decimals: fig?.style.decimals ?? 2, labels: fig?.style.showLabels ?? true, grid: fig?.style.showGrid ?? true, border: fig?.style.showBorder ?? false, lineWidth: frm?.lineWidthPt ?? 0.85, density: frm?.density ?? 0.4, strength: frm?.strength ?? 0.6, layout: frm?.layout ?? 'corners' } }));
    if (!loadedOps) void loadOps().then(() => patch(before => ({ ...before })), () => {});
  }, [recordFor, patch]);

  const saveEdit = useCallback((draft: ArtifactEditDraft) => {
    if (!recordFor(draft.record.id)) return;
    void enqueue(async target => {
      if (!recordFor(draft.record.id)) return;
      const seed = await (await loadOps()).buildEditedArtifactSeed(draft.record, draft);
      await persist(seed, target, draft.record.id);
    });
  }, [recordFor, enqueue, persist]);

  const onCommand = useCallback((id: string, raw: string) => {
    const record = recordFor(id), text = raw.trim();
    if (!record || !text || text.length > 2000) return;
    const forward = (r: ArtifactRecord) => env.current.onSay(`请基于素材“${r.title}”（第 ${r.version} 版，编号 ${r.id}，校验码 ${r.hash}）完成“${text}”调整。`);
    if (record.value.type !== 'figure' || /^[/／]/u.test(text) || !ABOUT_FIGURE_RE.test(text)) { forward(record); return; }
    void enqueue(async target => {
      const ops = await loadOps(), latest = recordFor(id);
      if (!latest) return;
      const seed = ops.runArtifactFigureCommand(latest, text);
      if (seed) { await persist(seed, target, id); return; }
      forward(latest);
    });
  }, [recordFor, enqueue, persist]);

  const chosen = shown.library.records.find(r => r.id === shown.selectedId) ?? null;
  const edit = shown.edit && shown.edit.record.id === shown.selectedId ? shown.edit : null;
  const changeEdit = (change: Partial<ArtifactEditDraft>) => patch(before => (before.edit ? { ...before, edit: { ...before.edit, ...change } } : before));

  const preview = edit ? (
    <form style={{ display: 'grid', gap: 10, width: '100%' }} onSubmit={e => { e.preventDefault(); saveEdit(edit); }}>
      <label>标题<input aria-label="素材标题" value={edit.title} maxLength={150} disabled={shown.busy} onChange={e => changeEdit({ title: e.target.value })} /></label>
      {loadedOps && typeof createElement === 'function' ? loadedOps.renderArtifactEditFields(createElement as unknown as CreateElementFn, edit, shown.busy, changeEdit, file => importImage(file, edit.record.kind === 'cover' || edit.record.kind === 'diagram' ? edit.record.kind : 'file', edit.record)) : null}
      <div><button type="submit" disabled={shown.busy}>另存新版本</button><button type="button" disabled={shown.busy} onClick={() => patch(before => ({ ...before, edit: null }))}>取消编辑</button></div>
    </form>
  ) : null;

  const items: ArtifactShelfItem[] = shown.library.records.map(r => ({
    id: r.id, familyId: r.familyId, kind: r.kind, title: r.title, version: r.version, status: r.status, origin: r.origin, updatedAt: r.updatedAt,
    detail: [CLASSIFICATION_NAMES[r.classification], r.value.type === 'file' ? IMAGE_NAMES[r.value.mime] : r.value.type === 'cover' ? '标题与副标题' : ''].filter(Boolean).join(' · '),
    fingerprint: r.hash,
    canUse: r.value.type === 'file' || (!!options.content && (r.value.type === 'cover' || r.value.type === 'frame' || !!options.selectedSectionId)),
    canEdit: true, canExport: true,
    ...(r.value.type === 'file' ? { useLabel: '下载原图', useAction: 'download' as const, thumbnailUrl: r.value.dataUrl } : {}),
  }));

  const unavailableReason = !scope || options.readCurrent().scope !== scope ? '账号与项目尚未确认，请重新连接后操作素材。' : undefined;
  const recordOf = useCallback((id: string) => shown.library.records.find(r => r.id === id) ?? null, [shown.library.records]);

  return { items, selectedId: shown.selectedId, selectedRecord: chosen, preview, busy: shown.busy, error: shown.error, unavailableReason, onSelect, onUse, onEdit, onRename, onExport, onArchive, onCommand, onImport, onImportBatch, onCapture, onProduced, recordOf, count: new Set(items.map(i => i.familyId)).size };
}
