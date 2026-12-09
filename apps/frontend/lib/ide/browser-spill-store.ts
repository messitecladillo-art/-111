/**
 * Deterministic SHA-256 content-addressed large-table spill store for the EviX Research IDE.
 * Supports synchronous local table archiving (producing `spill://sha256-<16hex>` URIs)
 * and paginated querying across both browser memory and `/api/ide/spills`.
 */

export type IdeSpillDescriptor = {
  uri: string;
  title: string;
  toolName: string;
  snapshotId?: string;
  totalRows: number;
  byteLength: number;
  source: 'local' | 'backend';
};

export type IdeSpillPage = {
  uri: string;
  title: string;
  snapshotId?: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  rowOffset: number;
  rowLimit: number;
  totalRows: number;
  hasMore: boolean;
  summary: string;
  diagnostics?: string[];
};

export type PutLocalSpillTableInput = {
  title: string;
  toolName: string;
  snapshotId?: string;
  headers: readonly string[];
  rows: ReadonlyArray<ReadonlyArray<string | number | null>>;
  summary: string;
  diagnostics?: readonly string[];
};

type LocalSpillEntry = {
  descriptor: IdeSpillDescriptor;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  summary: string;
  diagnostics?: string[];
};

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Pure synchronous FIPS 180-4 SHA-256 over UTF-8 bytes so deterministic content addressing
 * runs identically in browsers, SSR, and Node unit tests without async or Node-only APIs.
 */
export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(totalLen - 8, highBits, false);
  view.setUint32(totalLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(word => word.toString(16).padStart(8, '0'))
    .join('');
}

const MAX_SPILL_STORE_ENTRIES = 64;
const localSpillStore = new Map<string, LocalSpillEntry>();
const descriptorRegistry = new Map<string, IdeSpillDescriptor>();

function evictOldestIfNeeded(): void {
  while (localSpillStore.size > MAX_SPILL_STORE_ENTRIES) {
    const oldestKey = localSpillStore.keys().next().value;
    if (!oldestKey) break;
    localSpillStore.delete(oldestKey);
  }
  while (descriptorRegistry.size > MAX_SPILL_STORE_ENTRIES * 2) {
    const oldestKey = descriptorRegistry.keys().next().value;
    if (!oldestKey) break;
    descriptorRegistry.delete(oldestKey);
  }
}

export function putLocalSpillTable(input: PutLocalSpillTableInput): IdeSpillDescriptor {
  const headers = input.headers.map(h => String(h));
  const rows = input.rows.map(row =>
    row.map(cell => (cell === undefined ? null : cell)),
  );
  const canonicalPayload = JSON.stringify({
    toolName: input.toolName,
    snapshotId: input.snapshotId ?? '',
    headers,
    rows,
  });
  const byteLength = new TextEncoder().encode(canonicalPayload).length;
  const hash16 = sha256HexSync(canonicalPayload).slice(0, 16);
  const uri = `spill://sha256-${hash16}`;

  const descriptor: IdeSpillDescriptor = {
    uri,
    title: input.title.trim() || '统计归档详表',
    toolName: input.toolName,
    ...(input.snapshotId ? { snapshotId: input.snapshotId } : {}),
    totalRows: rows.length,
    byteLength,
    source: 'local',
  };

  const entry: LocalSpillEntry = {
    descriptor,
    headers,
    rows,
    summary: input.summary,
    ...(input.diagnostics?.length ? { diagnostics: [...input.diagnostics] } : {}),
  };

  localSpillStore.delete(uri);
  localSpillStore.set(uri, entry);
  descriptorRegistry.set(uri, descriptor);
  evictOldestIfNeeded();

  return descriptor;
}

export function registerBackendSpillRef(desc: IdeSpillDescriptor): IdeSpillDescriptor {
  if (!desc.uri || !desc.uri.startsWith('spill://')) {
    throw new Error('归档详表地址格式无效。');
  }
  const normalized: IdeSpillDescriptor = {
    uri: desc.uri,
    title: desc.title?.trim() || '长表无损归档详表',
    toolName: desc.toolName || 'harness_spill',
    ...(desc.snapshotId ? { snapshotId: desc.snapshotId } : {}),
    totalRows: Math.max(0, Math.trunc(desc.totalRows || 0)),
    byteLength: Math.max(0, Math.trunc(desc.byteLength || 0)),
    source: localSpillStore.has(desc.uri) ? 'local' : desc.source || 'backend',
  };
  descriptorRegistry.set(normalized.uri, normalized);
  evictOldestIfNeeded();
  return normalized;
}

export function getSpillDescriptor(uri: string): IdeSpillDescriptor | null {
  return descriptorRegistry.get(uri) ?? localSpillStore.get(uri)?.descriptor ?? null;
}

export function listSpillDescriptors(): IdeSpillDescriptor[] {
  return [...descriptorRegistry.values()];
}

export function clearSpillStoreForTests(): void {
  localSpillStore.clear();
  descriptorRegistry.clear();
}

function filterRowsByQuery(
  rows: ReadonlyArray<ReadonlyArray<string | number | null>>,
  filterQuery: string,
): Array<Array<string | number | null>> {
  const q = filterQuery.trim().toLowerCase();
  if (!q) return rows.map(r => [...r]);
  return rows
    .filter(row =>
      row.some(cell => cell !== null && cell !== undefined && String(cell).toLowerCase().includes(q)),
    )
    .map(r => [...r]);
}

function normalizeCell(cell: unknown): string | number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell === 'boolean') return cell ? '是' : '否';
  return String(cell);
}

export async function fetchSpillPage(
  uri: string,
  options?: { rowOffset?: number; rowLimit?: number; filterQuery?: string },
): Promise<IdeSpillPage> {
  if (!uri || !uri.startsWith('spill://')) {
    throw new Error('归档详表地址格式无效。');
  }
  const rowOffset = Math.max(0, Math.trunc(options?.rowOffset ?? 0));
  const rowLimit = Math.min(500, Math.max(1, Math.trunc(options?.rowLimit ?? 50)));
  const filterQuery = (options?.filterQuery ?? '').trim();

  const localEntry = localSpillStore.get(uri);
  if (localEntry) {
    const filtered = filterRowsByQuery(localEntry.rows, filterQuery);
    const paged = filtered.slice(rowOffset, rowOffset + rowLimit);
    return {
      uri,
      title: localEntry.descriptor.title,
      ...(localEntry.descriptor.snapshotId ? { snapshotId: localEntry.descriptor.snapshotId } : {}),
      headers: [...localEntry.headers],
      rows: paged,
      rowOffset,
      rowLimit,
      totalRows: filtered.length,
      hasMore: rowOffset + paged.length < filtered.length,
      summary: localEntry.summary,
      ...(localEntry.diagnostics ? { diagnostics: [...localEntry.diagnostics] } : {}),
    };
  }

  if (typeof fetch !== 'function') {
    throw new Error('当前环境暂不支持远端归档详表读取。');
  }

  const reqOffset = filterQuery ? 0 : rowOffset;
  const reqLimit = filterQuery ? 500 : rowLimit;
  const url = `/api/ide/spills?spill_uri=${encodeURIComponent(uri)}&row_offset=${reqOffset}&row_limit=${reqLimit}`;
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });

  if (!res.ok) {
    throw new Error('未能读取归档详表数据，请确认会话有效后重试。');
  }

  const raw = (await res.json()) as Record<string, unknown>;
  const knownDesc = descriptorRegistry.get(uri);
  const headers = Array.isArray(raw.headers) ? raw.headers.map(h => String(h)) : [];
  const rawRows = Array.isArray(raw.rows)
    ? raw.rows.map(r => (Array.isArray(r) ? r.map(normalizeCell) : [normalizeCell(r)]))
    : [];

  const title =
    (typeof raw.title === 'string' && raw.title.trim()) ||
    knownDesc?.title ||
    '长表无损归档详表';
  const snapshotId =
    (typeof raw.snapshotId === 'string' && raw.snapshotId.trim()) ||
    (typeof raw.snapshot_id === 'string' && raw.snapshot_id.trim()) ||
    knownDesc?.snapshotId;
  const summary =
    (typeof raw.summary === 'string' && raw.summary.trim()) ||
    `共归档 ${Number(raw.totalRows ?? raw.total_rows ?? rawRows.length)} 行完整统计核查记录。`;
  const diagnostics = Array.isArray(raw.diagnostics)
    ? raw.diagnostics.map(d => String(d))
    : undefined;

  if (filterQuery) {
    const filtered = filterRowsByQuery(rawRows, filterQuery);
    const paged = filtered.slice(rowOffset, rowOffset + rowLimit);
    return {
      uri,
      title,
      ...(snapshotId ? { snapshotId } : {}),
      headers,
      rows: paged,
      rowOffset,
      rowLimit,
      totalRows: filtered.length,
      hasMore: rowOffset + paged.length < filtered.length,
      summary,
      ...(diagnostics ? { diagnostics } : {}),
    };
  }

  const totalRows = Number(raw.totalRows ?? raw.total_rows ?? rawRows.length);
  const hasMore =
    typeof raw.hasMore === 'boolean'
      ? raw.hasMore
      : typeof raw.has_more === 'boolean'
        ? raw.has_more
        : rowOffset + rawRows.length < totalRows;

  return {
    uri,
    title,
    ...(snapshotId ? { snapshotId } : {}),
    headers,
    rows: rawRows,
    rowOffset,
    rowLimit,
    totalRows: Number.isFinite(totalRows) ? totalRows : rawRows.length,
    hasMore,
    summary,
    ...(diagnostics ? { diagnostics } : {}),
  };
}
