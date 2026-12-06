/**
 * Universal chat attachment, safe click-to-rename, ephemeral File stash,
 * and cross-module drag-and-drop transport for EVI-X.
 */

export const EVIX_ASSET_DRAG_MIME = 'application/x-evix-asset';
export const EVIX_COMPOSER_CHIP_MIME = 'application/x-evix-composer-chip';
export const EVIX_ATTACH_TO_CHAT_EVENT = 'evix:attach-to-chat';
export const EVIX_OPEN_CHAT_FILE_EVENT = 'evix:open-chat-file';

export function reorderChatAttachments<T extends { id: string }>(
  list: readonly T[],
  fromId: string,
  toId: string,
  placeAfter = false,
): T[] {
  if (!fromId || !toId || fromId === toId) return list as T[];
  const fromIndex = list.findIndex(item => item.id === fromId);
  const initialToIndex = list.findIndex(item => item.id === toId);
  if (fromIndex < 0 || initialToIndex < 0) return list as T[];

  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  const targetIndex = next.findIndex(item => item.id === toId);
  if (targetIndex < 0) return list as T[];
  const insertAt = placeAfter ? targetIndex + 1 : targetIndex;
  if (insertAt === fromIndex) return list as T[];
  next.splice(insertAt, 0, moved);
  return next;
}

export type EvixAssetCategory =
  | 'image'
  | 'dataset'
  | 'document'
  | 'chart'
  | 'table'
  | 'cover'
  | 'frame'
  | 'diagram'
  | 'text'
  | 'file';

export type ThreadAttachment = {
  id: string;
  name: string;
  category: EvixAssetCategory;
  mime: string;
  sizeBytes?: number;
  origin: string;
  artifactId?: string;
  artifactVersion?: number;
  artifactHash?: string;
  previewDataUrl?: string;
  excerpt?: string;
  ephemeral?: boolean;
};

export type EvixChatAttachment = ThreadAttachment;

export type EvixDragAssetPayload = {
  name: string;
  category: EvixAssetCategory;
  mime?: string;
  sizeBytes?: number;
  origin: string;
  artifactId?: string;
  artifactVersion?: number;
  artifactHash?: string;
  previewDataUrl?: string;
  excerpt?: string;
  ephemeral?: boolean;
};

export type EvixOpenChatFileRoom = 'analysis' | 'diagnose' | 'preflight' | 'design';

export type EvixOpenChatFileDetail = {
  room: EvixOpenChatFileRoom;
  attachmentId: string;
  file: File;
};

const KNOWN_EXT_RE = /\.(png|jpe?g|webp|svg|csv|tsv|xlsx|sav|pdf|docx|pptx|txt|md|json)$/iu;
const FORBIDDEN_FILENAME_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const FORBIDDEN_TITLE_CHARS_RE = /[\u0000-\u001f\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/u;
const MAX_SAFE_IMAGE_URL_CHARS = 4_000_000;
const MAX_COMPACT_PREVIEW_CHARS = 120_000;
const MAX_STASH_ENTRIES = 64;
const MAX_FILENAME_CHARS = 140;
const PENDING_FILE_TTL_MS = 15_000;

const CATEGORY_LABELS: Record<EvixAssetCategory, string> = {
  image: '图片',
  dataset: '数据表',
  document: '文档',
  chart: '图表',
  table: '三线表',
  cover: '封面',
  frame: '页框',
  diagram: '示意图',
  text: '文稿',
  file: '文件',
};

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

const VALID_CATEGORIES = new Set<EvixAssetCategory>([
  'image',
  'dataset',
  'document',
  'chart',
  'table',
  'cover',
  'frame',
  'diagram',
  'text',
  'file',
]);

export function assetCategoryLabel(category: EvixAssetCategory): string {
  return CATEGORY_LABELS[category] ?? '文件';
}

export function splitFileStemAndExt(name: string): { stem: string; ext: string } {
  const clean = name.trim();
  const match = KNOWN_EXT_RE.exec(clean);
  if (!match || match.index === 0) {
    return { stem: clean, ext: '' };
  }
  return {
    stem: clean.slice(0, match.index),
    ext: clean.slice(match.index),
  };
}

export function applySafeFileRename(
  currentName: string,
  rawInput: string,
  options?: { lockExt?: boolean; maxLength?: number },
): string {
  const limit = Math.max(16, Math.min(options?.maxLength ?? MAX_FILENAME_CHARS, 180));
  const fallback = currentName.trim() || '未命名文件';
  const cleaned = rawInput
    .replace(FORBIDDEN_FILENAME_CHARS_RE, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!cleaned) return fallback;

  const { ext: originalExt } = splitFileStemAndExt(fallback);
  const { stem: inputStem, ext: inputExt } = splitFileStemAndExt(cleaned);

  let chosenStem: string;
  let chosenExt: string;

  if (options?.lockExt && originalExt) {
    chosenStem = inputExt ? inputStem.trim() : cleaned;
    chosenExt = originalExt;
  } else if (!inputExt && originalExt) {
    chosenStem = cleaned;
    chosenExt = originalExt;
  } else {
    chosenStem = inputExt ? inputStem.trim() : cleaned;
    chosenExt = inputExt;
  }

  chosenStem = chosenStem.replace(/^\.+|\.+$/gu, '').trim();
  if (!chosenStem) return fallback;

  const maxStemLen = Math.max(1, limit - chosenExt.length);
  return `${chosenStem.slice(0, maxStemLen).trimEnd()}${chosenExt}`;
}

export function sanitizeTitleRename(
  currentTitle: string,
  rawInput: string,
  maxLength = 120,
): string {
  const fallback = currentTitle.trim() || '未命名素材';
  const cleaned = rawInput
    .replace(FORBIDDEN_TITLE_CHARS_RE, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, Math.max(1, maxLength));
  return cleaned || fallback;
}

export function isSafeLocalImageDataUrl(url?: string): boolean {
  if (typeof url !== 'string' || !url || url.length > MAX_SAFE_IMAGE_URL_CHARS) return false;
  return SAFE_IMAGE_DATA_URL_RE.test(url);
}

const BENIGN_SVG_XMLNS_RE =
  /(?<=[\s])xmlns(?::(?:svg|xlink|xml))?\s*=\s*(?:"https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|XML\/1998\/namespace)"|'https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|XML\/1998\/namespace)')/gu;

export function svgToBase64DataUrl(svg: string): string | undefined {
  const trimmed = svg.replace(/^\uFEFF/u, '').trim();
  if (!/^<svg\b/iu.test(trimmed)) return undefined;
  const stripped = trimmed.replace(BENIGN_SVG_XMLNS_RE, '');
  if (
    /<(?:script|foreignObject|iframe|object|embed|applet|link|meta|base)\b/iu.test(stripped) ||
    /<!|<\?/u.test(stripped) ||
    /(?<=[\s<])on[a-z]+\s*=/iu.test(stripped) ||
    /(?:javascript|vbscript|data|file|https?)\s*:/iu.test(stripped) ||
    /(?:=\s*['"]?\s*\/\/|\burl\s*\(\s*['"]?\/\/|@import\b)/iu.test(stripped) ||
    /\burl\s*\(\s*(?!['"]?#[A-Za-z_][A-Za-z0-9_.-]*['"]?\s*\))/iu.test(stripped) ||
    /\b(?:xlink:)?href\s*=\s*['"]?\s*(?!#[A-Za-z_])/iu.test(stripped) ||
    /(?<=[\s<])src\s*=/iu.test(stripped)
  ) {
    return undefined;
  }
  try {
    const bytes = new TextEncoder().encode(trimmed);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    const url = `data:image/svg+xml;base64,${btoa(bin)}`;
    return url.length <= MAX_COMPACT_PREVIEW_CHARS && isSafeLocalImageDataUrl(url) ? url : undefined;
  } catch {
    return undefined;
  }
}

export function formatBytesCompact(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ============================================================================
// Ephemeral In-Memory File Stash (FIFO bounded at 64 entries)
// ============================================================================

const fileStash = new Map<string, File>();

export function stashAttachmentFile(id: string, file: File): void {
  if (!id || !file) return;
  if (fileStash.has(id)) fileStash.delete(id);
  fileStash.set(id, file);
  while (fileStash.size > MAX_STASH_ENTRIES) {
    const oldest = fileStash.keys().next().value;
    if (oldest !== undefined) fileStash.delete(oldest);
    else break;
  }
}

export function getStashedAttachmentFile(id: string): File | null {
  return fileStash.get(id) ?? null;
}

export function renameStashedAttachmentFile(id: string, nextName: string): File | null {
  const old = fileStash.get(id);
  if (!old) return null;
  const safe = applySafeFileRename(old.name, nextName);
  if (safe === old.name) return old;
  const renamed = new File([old], safe, {
    type: old.type,
    lastModified: old.lastModified,
  });
  stashAttachmentFile(id, renamed);
  return renamed;
}

// ============================================================================
// Cross-Module File Routing Queue + Window Event Bus
// ============================================================================

const pendingOpenFiles = new Map<EvixOpenChatFileRoom, { detail: EvixOpenChatFileDetail; at: number }>();

export function dispatchAttachToChat(items: readonly EvixChatAttachment[]): void {
  if (typeof window === 'undefined' || !items.length) return;
  window.dispatchEvent(
    new CustomEvent<EvixChatAttachment[]>(EVIX_ATTACH_TO_CHAT_EVENT, {
      detail: items.map(item => ({ ...item })),
    }),
  );
}

export function dispatchOpenFileInModule(detail: EvixOpenChatFileDetail): void {
  if (typeof window === 'undefined') return;
  pendingOpenFiles.set(detail.room, { detail, at: Date.now() });
  window.dispatchEvent(new CustomEvent<EvixOpenChatFileDetail>(EVIX_OPEN_CHAT_FILE_EVENT, { detail }));
}

export function consumePendingChatFileForRoom(room: EvixOpenChatFileRoom): EvixOpenChatFileDetail | null {
  const entry = pendingOpenFiles.get(room);
  if (!entry) return null;
  pendingOpenFiles.delete(room);
  if (Date.now() - entry.at > PENDING_FILE_TTL_MS) return null;
  return entry.detail;
}

// ============================================================================
// Drag & Drop Serialization / Parsing & File Inspection
// ============================================================================

function compactPreviewForTransfer(url?: string): string | undefined {
  if (!isSafeLocalImageDataUrl(url)) return undefined;
  return url!.length <= MAX_COMPACT_PREVIEW_CHARS ? url : undefined;
}

export function serializeEvixDragAsset(dt: DataTransfer | null, payload: EvixDragAssetPayload): void {
  if (!dt) return;
  const cleanName = sanitizeTitleRename('研究素材', payload.name, MAX_FILENAME_CHARS);
  const safePayload: EvixDragAssetPayload = {
    name: cleanName,
    category: VALID_CATEGORIES.has(payload.category) ? payload.category : 'file',
    ...(payload.mime ? { mime: payload.mime.slice(0, 80) } : {}),
    ...(typeof payload.sizeBytes === 'number' && Number.isFinite(payload.sizeBytes)
      ? { sizeBytes: payload.sizeBytes }
      : {}),
    origin: sanitizeTitleRename('工作台', payload.origin, 60),
    ...(payload.artifactId ? { artifactId: payload.artifactId } : {}),
    ...(typeof payload.artifactVersion === 'number' ? { artifactVersion: payload.artifactVersion } : {}),
    ...(payload.artifactHash ? { artifactHash: payload.artifactHash } : {}),
    ...(compactPreviewForTransfer(payload.previewDataUrl)
      ? { previewDataUrl: compactPreviewForTransfer(payload.previewDataUrl) }
      : {}),
    ...(payload.excerpt ? { excerpt: sanitizeTitleRename('', payload.excerpt, 160) } : {}),
    ...(payload.ephemeral ? { ephemeral: true } : {}),
  };
  try {
    dt.effectAllowed = 'copy';
    dt.setData(EVIX_ASSET_DRAG_MIME, JSON.stringify(safePayload));
    dt.setData('text/plain', cleanName);
  } catch {
    /* DataTransfer locked in restricted environment */
  }
}

export function hasEvixOrFileDrag(dt: DataTransfer | null): boolean {
  if (!dt?.types) return false;
  let found = false;
  for (let i = 0; i < dt.types.length; i += 1) {
    const t = dt.types[i];
    if (t === EVIX_COMPOSER_CHIP_MIME) return false;
    if (t === 'Files' || t === EVIX_ASSET_DRAG_MIME) found = true;
  }
  return found;
}

function classifyFile(file: File): { category: EvixAssetCategory; mime: string } {
  const { ext } = splitFileStemAndExt(file.name);
  const lowerExt = ext.toLowerCase();
  const type = (file.type || '').toLowerCase();

  if (lowerExt in IMAGE_MIME_BY_EXT || /^image\/(?:png|jpeg|webp|svg\+xml)$/u.test(type)) {
    return {
      category: 'image',
      mime: IMAGE_MIME_BY_EXT[lowerExt] ?? (type || 'image/png'),
    };
  }
  if (lowerExt === '.csv' || lowerExt === '.tsv' || lowerExt === '.xlsx' || lowerExt === '.sav') {
    const mimeMap: Record<string, string> = {
      '.csv': 'text/csv',
      '.tsv': 'text/tab-separated-values',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.sav': 'application/x-spss-sav',
    };
    return { category: 'dataset', mime: mimeMap[lowerExt] ?? (type || 'application/octet-stream') };
  }
  if (lowerExt === '.pdf' || type === 'application/pdf') {
    return { category: 'document', mime: 'application/pdf' };
  }
  if (lowerExt === '.docx' || lowerExt === '.pptx') {
    return {
      category: 'document',
      mime:
        type ||
        (lowerExt === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/vnd.openxmlformats-officedocument.presentationml.presentation'),
    };
  }
  if (lowerExt === '.txt' || lowerExt === '.md' || lowerExt === '.json' || type.startsWith('text/')) {
    return { category: 'text', mime: type || 'text/plain' };
  }
  return { category: 'file', mime: type || 'application/octet-stream' };
}

function sniffImageMime(bytes: Uint8Array): string {
  if (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 82 &&
    bytes[1] === 73 &&
    bytes[2] === 70 &&
    bytes[3] === 70 &&
    bytes[8] === 87 &&
    bytes[9] === 69 &&
    bytes[10] === 66 &&
    bytes[11] === 80
  ) {
    return 'image/webp';
  }
  try {
    const head = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/u, '').trim();
    if (/^<svg\b/iu.test(head)) return 'image/svg+xml';
  } catch {
    return '';
  }
  return '';
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

async function downscaleImagePreview(file: File, mime: string): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined') {
    return undefined;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });
    const maxEdge = 160;
    const scale = Math.min(1, maxEdge / Math.max(1, img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxEdge) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxEdge) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, width, height);
    const targetMime = mime === 'image/png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(targetMime, 0.82);
    return dataUrl.length <= MAX_COMPACT_PREVIEW_CHARS && isSafeLocalImageDataUrl(dataUrl) ? dataUrl : undefined;
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function buildSafeImagePreview(file: File): Promise<{ mime: string; previewDataUrl?: string }> {
  if (!file.size || file.size > 6_000_000) return { mime: file.type || 'image/png' };
  const headBytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const detectedMime = sniffImageMime(headBytes);
  if (!detectedMime) return { mime: file.type || 'application/octet-stream' };

  if (detectedMime === 'image/svg+xml') {
    if (file.size > 90_000) return { mime: detectedMime };
    const text = await file.text();
    return { mime: detectedMime, previewDataUrl: svgToBase64DataUrl(text) };
  }

  if (file.size <= 90_000) {
    const fullBytes = new Uint8Array(await file.arrayBuffer());
    const url = `data:${detectedMime};base64,${bytesToBase64(fullBytes)}`;
    if (url.length <= MAX_COMPACT_PREVIEW_CHARS && isSafeLocalImageDataUrl(url)) {
      return { mime: detectedMime, previewDataUrl: url };
    }
  }
  const thumb = await downscaleImagePreview(file, detectedMime);
  return { mime: detectedMime, ...(thumb ? { previewDataUrl: thumb } : {}) };
}

async function peekCsvHeaderExcerpt(file: File): Promise<string | undefined> {
  try {
    const raw = await file.slice(0, 4096).arrayBuffer();
    let decoded = '';
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    } catch {
      try {
        decoded = new TextDecoder('gb18030').decode(raw);
      } catch {
        decoded = new TextDecoder('utf-8').decode(raw);
      }
    }
    const firstLine = decoded.replace(/^\uFEFF/u, '').split(/\r?\n/u)[0]?.trim() ?? '';
    if (!firstLine) return undefined;
    const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
    const cols = firstLine
      .split(delimiter)
      .map(cell =>
        cell
          .replace(/^"+|"+$/gu, '')
          .replace(FORBIDDEN_TITLE_CHARS_RE, '')
          .trim()
          .slice(0, 24),
      )
      .filter(Boolean);
    if (!cols.length) return undefined;
    const shown = cols.slice(0, 8).join('、');
    return cols.length > 8 ? `表头列（共 ${cols.length} 列）：${shown} 等` : `表头列：${shown}`;
  } catch {
    return undefined;
  }
}

export async function attachmentsFromFiles(
  files: Iterable<File>,
  origin = '本地文件',
): Promise<EvixChatAttachment[]> {
  const list = Array.from(files).slice(0, 12);
  const out: EvixChatAttachment[] = [];

  for (const file of list) {
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const safeName = applySafeFileRename(file.name || '未命名文件', file.name || '未命名文件');
    const stashedFile = safeName === file.name ? file : new File([file], safeName, { type: file.type, lastModified: file.lastModified });
    stashAttachmentFile(id, stashedFile);

    const classified = classifyFile(stashedFile);
    let mime = classified.mime;
    let previewDataUrl: string | undefined;
    let excerpt: string | undefined;

    if (classified.category === 'image') {
      const preview = await buildSafeImagePreview(stashedFile);
      mime = preview.mime;
      previewDataUrl = preview.previewDataUrl;
    } else if (classified.category === 'dataset') {
      const lowerExt = splitFileStemAndExt(safeName).ext.toLowerCase();
      if (lowerExt === '.csv' || lowerExt === '.tsv') {
        excerpt = await peekCsvHeaderExcerpt(stashedFile);
      } else if (lowerExt === '.xlsx') {
        excerpt = 'Excel 调查数据表';
      } else if (lowerExt === '.sav') {
        excerpt = 'SPSS 原始编码数据';
      }
    } else if (classified.category === 'document') {
      const lowerExt = splitFileStemAndExt(safeName).ext.toLowerCase();
      excerpt = lowerExt === '.pdf' ? 'PDF 文献或报告文档' : lowerExt === '.docx' ? 'Word 研究文稿' : '演示文稿文件';
    }

    out.push({
      id,
      name: safeName,
      category: classified.category,
      mime,
      sizeBytes: stashedFile.size,
      origin,
      ...(previewDataUrl ? { previewDataUrl } : {}),
      ...(excerpt ? { excerpt } : {}),
    });
  }

  return out;
}

export async function extractDroppedChatAttachments(dt: DataTransfer | null): Promise<EvixChatAttachment[]> {
  if (!dt) return [];
  if (dt.types && Array.from(dt.types).includes(EVIX_COMPOSER_CHIP_MIME)) return [];
  try {
    const raw = dt.getData(EVIX_ASSET_DRAG_MIME);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<EvixDragAssetPayload> | null;
      if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) {
        const category: EvixAssetCategory =
          parsed.category && VALID_CATEGORIES.has(parsed.category) ? parsed.category : 'file';
        const preview = compactPreviewForTransfer(parsed.previewDataUrl);
        return [
          {
            id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `drag-${Date.now()}`,
            name: sanitizeTitleRename('研究素材', parsed.name, MAX_FILENAME_CHARS),
            category,
            mime: typeof parsed.mime === 'string' && parsed.mime ? parsed.mime.slice(0, 80) : 'application/octet-stream',
            ...(typeof parsed.sizeBytes === 'number' && Number.isFinite(parsed.sizeBytes)
              ? { sizeBytes: parsed.sizeBytes }
              : {}),
            origin: typeof parsed.origin === 'string' && parsed.origin ? sanitizeTitleRename('工作台', parsed.origin, 60) : '站内拖入',
            ...(typeof parsed.artifactId === 'string' ? { artifactId: parsed.artifactId } : {}),
            ...(typeof parsed.artifactVersion === 'number' ? { artifactVersion: parsed.artifactVersion } : {}),
            ...(typeof parsed.artifactHash === 'string' ? { artifactHash: parsed.artifactHash } : {}),
            ...(preview ? { previewDataUrl: preview } : {}),
            ...(typeof parsed.excerpt === 'string' && parsed.excerpt.trim()
              ? { excerpt: sanitizeTitleRename('', parsed.excerpt, 160) }
              : {}),
            ...(parsed.ephemeral === true ? { ephemeral: true } : {}),
          },
        ];
      }
    }
  } catch {
    /* Fall back to native FileList */
  }

  if (dt.files && dt.files.length > 0) {
    return attachmentsFromFiles(dt.files, '拖入文件');
  }
  return [];
}

export function formatAttachmentMessagePrompt(
  userText: string,
  attachments: readonly ThreadAttachment[],
): string {
  const cleanText = userText.trim();
  if (!attachments.length) return cleanText;
  const lines = attachments.map((att, index) => {
    const meta = [
      assetCategoryLabel(att.category),
      formatBytesCompact(att.sizeBytes),
      att.origin,
      att.excerpt,
    ].filter(Boolean);
    return `${index + 1}. ${att.name}${meta.length ? `（${meta.join(' · ')}）` : ''}`;
  });
  const header = `本次随附 ${attachments.length} 项研究文件（不含原始逐行答卷数据）：\n${lines.join('\n')}`;
  return cleanText ? `${cleanText}\n\n${header}` : header;
}
