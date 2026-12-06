import type { ReactNode } from 'react';
import type { EditorContent } from '../editor-model.ts';
import {
  approveArtifactFrame,
  artifactFigureCommand as runFigureTweakCommand,
  exportArtifactSvgMarkup,
  parseEditedArtifactFigure,
  parseEditedArtifactFrame,
} from './artifact-figure-ops.ts';
import {
  ARTIFACT_LIMITS,
  artifactImageMime,
  collectReportArtifacts,
  type ArtifactLibrary,
  type ArtifactRecord,
  type ArtifactSeed,
  type ArtifactValue,
} from './artifact-library.ts';

export type ArtifactImportMeta = Pick<ArtifactSeed, 'origin' | 'classification'>;

export type ArtifactEditDraft = {
  record: ArtifactRecord;
  title: string;
  text: string;
  decimals: number;
  labels: boolean;
  grid: boolean;
  border: boolean;
  lineWidth: number;
  density: number;
  strength: number;
  layout: 'none' | 'corners' | 'open' | 'closed';
};

export type CreateElementFn = (
  type: string,
  props: Record<string, unknown> | null,
  ...children: ReactNode[]
) => ReactNode;

const ALLOWED_IMAGE_EXTENSIONS: Record<string, RegExp> = {
  'image/png': /\.png$/iu,
  'image/jpeg': /\.jpe?g$/iu,
  'image/webp': /\.webp$/iu,
  'image/svg+xml': /\.svg$/iu,
};

export function artifactSafeFilename(title: string): string {
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_').trim().slice(0, 100) || '素材';
}

export function artifactPlainText(value: ArtifactValue): string {
  if (value.type === 'text') {
    return [
      value.section.body,
      ...(value.section.blocks ?? []).filter(block => block.kind === 'paragraph').map(block => block.text),
    ]
      .filter(Boolean)
      .join('\n');
  }
  return value.type === 'block' ? value.block.text : '';
}

/** Inspect actual local bytes; declared MIME or filename alone never establishes an image. */
export async function readArtifactImageFile(file: File): Promise<Extract<ArtifactValue, { type: 'file' }>> {
  if (!file.size || file.size > ARTIFACT_LIMITS.fileBytes) {
    throw Error('请选择不超过 6 兆字节的本地图片。');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size) {
    throw Error('图片读取不完整，请重新选择。');
  }
  const mime = artifactImageMime(bytes);
  if (!mime || (file.type && file.type.toLowerCase() !== mime) || !ALLOWED_IMAGE_EXTENSIONS[mime].test(file.name)) {
    throw Error('图片内容与文件后缀类型不一致，请重新选择。');
  }
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return {
    type: 'file',
    name: file.name.slice(0, 180),
    mime,
    dataUrl: `data:${mime};base64,${btoa(binary)}`,
  };
}

/** Validate and assemble a batch of local image files into immutable library seeds. */
export async function readArtifactImageBatch(
  files: Iterable<File>,
  kind: 'cover' | 'diagram' | 'file',
  meta?: ArtifactImportMeta,
): Promise<ArtifactSeed[]> {
  const list = [...files];
  if (!list.length) return [];
  if (list.length > 24) {
    throw Error('单次批量导入最多支持 24 张图片，请分批导入。');
  }
  const seeds: ArtifactSeed[] = [];
  for (const file of list) {
    const value = await readArtifactImageFile(file);
    seeds.push({
      familyId: `import:${crypto.randomUUID()}`,
      kind,
      title: value.name,
      origin: meta?.origin ?? '本地图片导入',
      status: 'stored',
      classification: meta?.classification ?? 'unclassified',
      value,
    });
  }
  return seeds;
}

/** Assemble report or builtin sample seeds on demand without pulling editor schemas into the shell bundle. */
export function assembleSampleArtifactSeeds(
  content: EditorContent,
  origin = '内置示例',
  status: ArtifactSeed['status'] = 'stored',
  includeText = true,
): ArtifactSeed[] {
  return collectReportArtifacts(content, origin, status, includeText);
}

/** Canonical formatted JSON serialization of an artifact library snapshot. */
export function serializeArtifactLibraryJson(library: ArtifactLibrary): string {
  return JSON.stringify(library, null, 2);
}

/** Serialize an individual artifact record into a downloadable Blob and safe filename. */
export function serializeArtifactDownload(record: ArtifactRecord): { blob: Blob; filename: string } {
  const value = record.value;
  let blob: Blob;
  let extension = 'json';
  if (value.type === 'file') {
    const encoded = value.dataUrl.split(',')[1] ?? '';
    const binary = atob(encoded);
    blob = new Blob([Uint8Array.from(binary, ch => ch.charCodeAt(0))], { type: value.mime });
    extension = value.name.split('.').at(-1) ?? 'bin';
  } else {
    const svgMarkup = exportArtifactSvgMarkup(value);
    if (svgMarkup !== null) {
      blob = new Blob([svgMarkup], { type: 'image/svg+xml' });
      extension = 'svg';
    } else if (value.type === 'text' || (value.type === 'block' && value.block.kind === 'formula')) {
      blob = new Blob([artifactPlainText(value)], { type: 'text/plain;charset=utf-8' });
      extension = value.type === 'text' ? 'txt' : 'tex';
    } else {
      blob = new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' });
    }
  }
  const safeBase = artifactSafeFilename(record.title);
  const extRe = /^jpe?g$/iu.test(extension)
    ? /\.jpe?g$/iu
    : new RegExp(`\\.${extension.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'iu');
  const stem = safeBase.replace(extRe, '').trim() || safeBase;
  return {
    blob,
    filename: `${stem}-v${record.version}.${extension}`,
  };
}

export function buildArtifactEditDraft(record: ArtifactRecord): ArtifactEditDraft {
  const value = record.value;
  const figure = value.type === 'figure' ? value.figure : null;
  const frame = value.type === 'frame' ? value.frame : null;
  return {
    record: structuredClone(record),
    title: value.type === 'cover' ? value.title : record.title,
    text: value.type === 'cover' ? value.subtitle : artifactPlainText(value),
    decimals: figure?.style.decimals ?? 2,
    labels: figure?.style.showLabels ?? true,
    grid: figure?.style.showGrid ?? true,
    border: figure?.style.showBorder ?? false,
    lineWidth: frame?.lineWidthPt ?? 0.85,
    density: frame?.density ?? 0.4,
    strength: frame?.strength ?? 0.6,
    layout: frame?.layout ?? 'corners',
  };
}

export async function buildEditedArtifactSeed(record: ArtifactRecord, draft: ArtifactEditDraft): Promise<ArtifactSeed> {
  const value = structuredClone(record.value);
  const title = draft.title.trim();
  if (!title || title.length > 150) {
    throw Error('素材标题需为 1–150 字。');
  }
  if (value.type === 'cover') {
    value.title = title;
    value.subtitle = draft.text;
  } else if (value.type === 'frame') {
    value.frame = parseEditedArtifactFrame(value.frame, {
      title,
      lineWidth: draft.lineWidth,
      density: draft.density,
      strength: draft.strength,
      layout: draft.layout,
    });
  } else if (value.type === 'figure') {
    value.figure = parseEditedArtifactFigure(value.figure, {
      title,
      decimals: draft.decimals,
      labels: draft.labels,
      grid: draft.grid,
      border: draft.border,
    });
  } else if (value.type === 'text') {
    value.section = {
      ...value.section,
      title,
      body: draft.text,
      blocks: value.section.blocks?.filter(block => block.kind !== 'paragraph'),
    };
  } else if (value.type === 'block') {
    value.block = {
      ...value.block,
      id: crypto.randomUUID(),
      text: value.block.kind === 'formula' ? draft.text : title,
    };
  } else {
    const ext = value.name.split('.').at(-1) ?? 'bin';
    value.name = title.endsWith(`.${ext}`) ? title : `${title}.${ext}`;
  }
  return {
    familyId: record.familyId,
    kind: record.kind,
    title,
    origin: '素材手动编辑',
    status: 'stored',
    classification: record.classification,
    value,
  };
}

export async function approveFrameArtifactSeed(record: ArtifactRecord, owner: string): Promise<ArtifactSeed> {
  if (record.value.type !== 'frame') {
    throw Error('当前记录并非报告页框素材。');
  }
  const frame = await approveArtifactFrame(record.value.frame, owner);
  return {
    familyId: record.familyId,
    kind: record.kind,
    title: record.title,
    origin: record.origin,
    classification: record.classification,
    value: { type: 'frame', frame },
    status: 'stored',
  };
}

export function runArtifactFigureCommand(record: ArtifactRecord, raw: string): ArtifactSeed | null {
  return runFigureTweakCommand(record, raw);
}

/** Render type-specific edit controls only when the user opens the drawer edit form. */
export function renderArtifactEditFields(
  h: CreateElementFn,
  edit: ArtifactEditDraft,
  busy: boolean,
  changeEdit: (change: Partial<ArtifactEditDraft>) => void,
  onReplaceFile: (file: File) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const val = edit.record.value;
  if (val.type === 'cover' || val.type === 'text' || (val.type === 'block' && val.block.kind === 'formula')) {
    nodes.push(
      h(
        'label',
        { key: 'text' },
        val.type === 'cover' ? '副标题' : '正文',
        h('textarea', {
          'aria-label': '素材正文',
          value: edit.text,
          maxLength: 12000,
          rows: 5,
          disabled: busy,
          onChange: (event: { target: { value: string } }) => changeEdit({ text: event.target.value }),
        }),
      ),
    );
  }
  if (val.type === 'figure') {
    nodes.push(
      h(
        'label',
        { key: 'decimals' },
        '小数位',
        h(
          'select',
          {
            'aria-label': '素材小数位',
            value: edit.decimals,
            disabled: busy,
            onChange: (event: { target: { value: string } }) => changeEdit({ decimals: Number(event.target.value) }),
          },
          ...[0, 1, 2, 3, 4, 5, 6].map(n => h('option', { key: n, value: n }, String(n))),
        ),
      ),
    );
    const flags = [
      ['labels', '数值标签'],
      ['grid', '网格线'],
      ['border', '边框'],
    ] as const;
    for (const [key, label] of flags) {
      nodes.push(
        h(
          'label',
          { key },
          h('input', {
            type: 'checkbox',
            checked: edit[key],
            disabled: busy,
            onChange: (event: { target: { checked: boolean } }) => changeEdit({ [key]: event.target.checked }),
          }),
          label,
        ),
      );
    }
  }
  if (val.type === 'frame') {
    const layouts = [
      ['none', '无框'],
      ['corners', '边角'],
      ['open', '开放框'],
      ['closed', '闭合框'],
    ] as const;
    nodes.push(
      h(
        'label',
        { key: 'layout' },
        '框线',
        h(
          'select',
          {
            value: edit.layout,
            disabled: busy,
            onChange: (event: { target: { value: string } }) =>
              changeEdit({ layout: event.target.value as ArtifactEditDraft['layout'] }),
          },
          ...layouts.map(([v, label]) => h('option', { key: v, value: v }, label)),
        ),
      ),
    );
    const sliders = [
      ['lineWidth', '线宽', 0.25, 2, 0.05],
      ['density', '密度', 0, 1, 0.05],
      ['strength', '颜色强度', 0, 1, 0.05],
    ] as const;
    for (const [key, label, min, max, step] of sliders) {
      nodes.push(
        h(
          'label',
          { key },
          label,
          h('input', {
            'aria-label': `素材${label}`,
            type: 'range',
            min,
            max,
            step,
            value: edit[key],
            disabled: busy,
            onChange: (event: { target: { value: string } }) => changeEdit({ [key]: Number(event.target.value) }),
          }),
        ),
      );
    }
  }
  if (val.type === 'file') {
    nodes.push(
      h(
        'label',
        { key: 'file' },
        '替换图片',
        h('input', {
          type: 'file',
          accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
          disabled: busy,
          onChange: (event: { currentTarget: { files?: FileList | null; value: string } }) => {
            const file = event.currentTarget.files?.[0];
            if (file) onReplaceFile(file);
            event.currentTarget.value = '';
          },
        }),
      ),
    );
  }
  return nodes;
}
