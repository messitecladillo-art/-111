'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { FormulaLazy as Formula } from '@/components/math/TexLazy';
import type { EditorContent } from '@/lib/editor-model';
import type { ArtifactRecord, ArtifactValue } from '@/lib/agent/artifact-library';
import ArtifactShelf, { type ArtifactShelfItem } from './ArtifactShelf';
import type { ArtifactImportMeta } from './useArtifactLibrary';

type ArtifactFigureOpsModule = typeof import('@/lib/agent/artifact-figure-ops');
let loadedFigureOpsMod: ArtifactFigureOpsModule | null = null;
let figureOpsPromise: Promise<ArtifactFigureOpsModule> | null = null;
function loadArtifactFigureOps(): Promise<ArtifactFigureOpsModule> {
  if (loadedFigureOpsMod) return Promise.resolve(loadedFigureOpsMod);
  if (!figureOpsPromise) {
    figureOpsPromise = import('@/lib/agent/artifact-figure-ops')
      .then(mod => {
        loadedFigureOpsMod = mod;
        return mod;
      })
      .catch(err => {
        figureOpsPromise = null;
        throw err;
      });
  }
  return figureOpsPromise;
}

type PaperDiffModule = typeof import('@/lib/agent/paper-diff');
let paperDiffPromise: Promise<PaperDiffModule> | null = null;
function loadPaperDiff(): Promise<PaperDiffModule> {
  if (!paperDiffPromise) {
    paperDiffPromise = import('@/lib/agent/paper-diff').catch(err => {
      paperDiffPromise = null;
      throw err;
    });
  }
  return paperDiffPromise;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : '素材操作未完成，请重试。');

const plainText = (value: ArtifactValue) =>
  value.type === 'text'
    ? [value.section.body, ...(value.section.blocks ?? []).filter(b => b.kind === 'paragraph').map(b => b.text)]
        .filter(Boolean)
        .join('\n')
    : value.type === 'block'
      ? value.block.text
      : '';

function renderTable(headers: string[], rows: (string | number | null)[][]) {
  return (
    <table>
      <thead>
        <tr>
          {headers.map((h, i) => (
            <th key={i} scope="col">{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j}>{cell === null ? '—' : String(cell)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* Local data URLs intentionally bypass remote image optimisation. */
/* eslint-disable @next/next/no-img-element */
function ArtifactSvgPreview({ value, alt }: { value: ArtifactValue; alt: string }) {
  const [ops, setOps] = useState<ArtifactFigureOpsModule | null>(() => loadedFigureOpsMod);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  useEffect(() => {
    if (ops) return;
    let alive = true;
    void loadArtifactFigureOps().then(
      resolved => {
        if (alive) setOps(resolved);
      },
      error => {
        if (alive) setLoadErr(errorText(error));
      },
    );
    return () => {
      alive = false;
    };
  }, [ops]);
  if (loadErr) return <p role="status">{loadErr}</p>;
  if (!ops) return <p role="status">正在准备矢量预览…</p>;
  let src: string | null = null;
  let renderError: string | null = null;
  try {
    src = ops.renderArtifactSvgDataUrl(value);
  } catch (error) {
    renderError = errorText(error);
  }
  if (renderError) return <p role="status">{renderError}</p>;
  return src ? <img src={src} alt={alt} /> : null;
}

export function renderArtifactPreviewValue(value: ArtifactValue): ReactNode {
  try {
    if (value.type === 'file') return <img src={value.dataUrl} alt={value.name} />;
    if (value.type === 'cover') {
      return (
        <section style={{ textAlign: 'center', padding: '24px 8px', overflowWrap: 'anywhere' }}>
          <h3>{value.title}</h3>
          <p>{value.subtitle}</p>
        </section>
      );
    }
    if (value.type === 'frame') return <ArtifactSvgPreview value={value} alt={value.frame.title} />;
    if (value.type === 'figure') {
      return value.figure.kind === 'table'
        ? renderTable(value.figure.table.headers, value.figure.table.rows)
        : <ArtifactSvgPreview value={value} alt={value.figure.title} />;
    }
    if (value.type === 'text') {
      return (
        <article>
          <h4>{value.section.title}</h4>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{plainText(value)}</p>
        </article>
      );
    }
    if (value.block.kind === 'formula') return <Formula tex={value.block.text} copyable compact />;
    if (value.result && value.block.kind === 'table') return renderTable(value.result.headers, value.result.rows);
    if (value.result && value.block.kind === 'chart') {
      return <ArtifactSvgPreview value={value} alt={value.block.text || value.result.title} />;
    }
    return <p style={{ whiteSpace: 'pre-wrap' }}>{value.block.text}</p>;
  } catch (error) {
    return <p role="status">{errorText(error)}</p>;
  }
}
/* eslint-enable @next/next/no-img-element */

export type ArtifactLibraryControllerHandle = {
  items: readonly ArtifactShelfItem[];
  selectedId: string | null;
  selectedRecord: ArtifactRecord | null;
  preview: ReactNode;
  busy: boolean;
  error: string | null;
  unavailableReason?: string;
  hasOfflineData?: boolean;
  readScope?: () => string | null;
  onSelect: (id: string) => void;
  onUse: (id: string) => void;
  onEdit: (id: string) => void;
  onRename?: (id: string, nextTitle: string) => void;
  onExport: (id: string) => void;
  onArchive: (id: string) => void;
  onCommand: (id: string, text: string) => void;
  onImport: (file: File, kind: 'cover' | 'diagram' | 'file', meta?: ArtifactImportMeta) => unknown;
  onCapture: () => void;
  recordOf: (id: string) => ArtifactRecord | null;
};

export type ArtifactLibraryDrawerProps = {
  artifacts: ArtifactLibraryControllerHandle;
  artifactNotice: string | null;
  setArtifactNotice: (notice: string | null) => void;
  readCurrentScope: () => string | null;
  offlineGuestActive?: boolean;
  onEnableOfflineGuest?: () => void;
  onToggleOfflineShelf?: () => void;
  paperContent: EditorContent;
  paperRef: RefObject<HTMLDivElement | null>;
  stage: 'chat' | 'paper' | 'advisors' | 'library';
  setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
  setPickedSection: (sectionId: string | null) => void;
  pickSection: (sectionId: string) => void;
  triggerXrefSynapse: (kind: 'xref' | 'cite', id: string, scroll: boolean) => void;
  onClose: () => void;
};

export default function ArtifactLibraryDrawer({
  artifacts,
  artifactNotice,
  setArtifactNotice,
  readCurrentScope,
  offlineGuestActive,
  onEnableOfflineGuest,
  onToggleOfflineShelf,
  paperContent,
  paperRef,
  stage,
  setStage,
  setPickedSection,
  pickSection,
  triggerXrefSynapse,
  onClose,
}: ArtifactLibraryDrawerProps) {
  const examplePending = useRef(false);

  const addInfographicExample = useCallback(async () => {
    const captured = readCurrentScope();
    if (!captured || examplePending.current) return;
    const existing = artifacts.items.find(item => item.origin === '内置示例');
    if (existing) {
      artifacts.onSelect(existing.id);
      return;
    }
    examplePending.current = true;
    setArtifactNotice(null);
    try {
      const response = await fetch('/research-visuals/respondent-profile-concept.png');
      if (!response.ok) throw Error('示例素材暂时无法读取。');
      const blob = await response.blob();
      if (readCurrentScope() !== captured) return;
      await artifacts.onImport(
        new File([blob], '湖北主题受访者画像图.png', { type: 'image/png' }),
        'diagram',
        { origin: '内置示例', classification: 'simulated' },
      );
    } catch (error) {
      if (readCurrentScope() === captured) {
        setArtifactNotice(error instanceof Error ? error.message : '示例素材未能加入。');
      }
    } finally {
      examplePending.current = false;
    }
  }, [artifacts, readCurrentScope, setArtifactNotice]);

  const locateArtifact = useCallback(
    (id: string) => {
      const record = artifacts.recordOf(id);
      if (!record) return;
      void loadPaperDiff().then(({ locateArtifactTarget }) => {
        const target = locateArtifactTarget(paperContent, record);
        if (!target.sectionId && !target.pageZero) {
          setArtifactNotice('该成果尚未嵌入当前报告正文，可先点击“用于报告”加入文档。');
          return;
        }
        setArtifactNotice(null);
        const jump = () => {
          if (target.xrefBlockId && target.sectionId) {
            const hasNode = !!paperRef.current?.querySelector(`[data-xref-target="${CSS.escape(target.xrefBlockId)}"]`);
            if (hasNode) {
              setPickedSection(target.sectionId);
              triggerXrefSynapse('xref', target.xrefBlockId, true);
            } else {
              pickSection(target.sectionId);
              triggerXrefSynapse('xref', target.xrefBlockId, false);
            }
          } else if (target.sectionId) {
            pickSection(target.sectionId);
          } else if (target.pageZero) {
            setPickedSection(null);
            paperRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
          }
        };
        if (stage !== 'paper') {
          setStage('paper');
          requestAnimationFrame(() => requestAnimationFrame(jump));
        } else {
          jump();
        }
      });
    },
    [artifacts, paperContent, paperRef, pickSection, setArtifactNotice, setPickedSection, setStage, stage, triggerXrefSynapse],
  );

  const resolvedPreview =
    artifacts.preview ?? (artifacts.selectedRecord ? renderArtifactPreviewValue(artifacts.selectedRecord.value) : null);

  const sendArtifactToChat = useCallback(
    (item: ArtifactShelfItem) => {
      void import('@/lib/agent/chat-attachments').then(mod => {
        const category =
          item.kind === 'file' && item.thumbnailUrl
            ? 'image'
            : item.kind === 'formula'
              ? 'text'
              : item.kind;
        mod.dispatchAttachToChat([
          {
            id: `artifact-${item.id}`,
            name: item.title,
            category,
            mime: item.thumbnailUrl?.startsWith('data:image/svg+xml')
              ? 'image/svg+xml'
              : item.thumbnailUrl?.startsWith('data:image/jpeg')
                ? 'image/jpeg'
                : item.thumbnailUrl?.startsWith('data:image/webp')
                  ? 'image/webp'
                  : item.thumbnailUrl
                    ? 'image/png'
                    : 'application/octet-stream',
            origin: '素材架',
            artifactId: item.id,
            artifactVersion: item.version,
            ...(item.fingerprint ? { artifactHash: item.fingerprint } : {}),
            ...(mod.isSafeLocalImageDataUrl(item.thumbnailUrl) ? { previewDataUrl: item.thumbnailUrl } : {}),
            ...(item.detail ? { excerpt: item.detail } : {}),
            ...(offlineGuestActive ? { ephemeral: true } : {}),
          },
        ]);
      });
    },
    [offlineGuestActive],
  );

  return (
    <ArtifactShelf
      items={artifacts.items}
      selectedId={artifacts.selectedId}
      preview={resolvedPreview}
      busy={artifacts.busy}
      error={artifacts.error ?? artifactNotice}
      unavailableReason={artifacts.unavailableReason}
      offlineGuestActive={offlineGuestActive}
      onEnableOfflineGuest={onEnableOfflineGuest}
      onToggleOfflineShelf={onToggleOfflineShelf}
      onSelect={artifacts.onSelect}
      onClose={onClose}
      onUse={artifacts.onUse}
      onEdit={artifacts.onEdit}
      onRename={artifacts.onRename}
      onSendToChat={sendArtifactToChat}
      onExport={artifacts.onExport}
      onArchive={artifacts.onArchive}
      onCommand={artifacts.onCommand}
      onImport={(file, kind) => {
        void artifacts.onImport(file, kind);
      }}
      onCapture={artifacts.onCapture}
      onExample={() => void addInfographicExample()}
      onLocate={locateArtifact}
    />
  );
}
