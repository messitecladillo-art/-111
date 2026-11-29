/** Metadata provenance only. This reference contains neither a literature corpus nor proof of fulltext review. */
export type LiteratureEvidenceReference = {
  schema: 'literature-evidence/v1';
  classification: 'metadata_analysis';
  corpusHash: string;
  parameterHash: string;
  snapshotHash: string;
  sourceIds: string[];
  selectedTerms: string[];
};

export type LiteratureEvidenceSnapshotInput = {
  corpus: {
    lists: ReadonlyArray<ReadonlyArray<{ title: string; year: number | null; doi: string }>>;
  } | null;
  settings: {
    basket: readonly string[];
  };
  corpusHash: string;
  parameterHash: string;
  snapshotHash: string;
};

export const MAX_LITERATURE_EVIDENCE_REFERENCE_BYTES = 1024 * 1024;
const KEYS = ['schema', 'classification', 'corpusHash', 'parameterHash', 'snapshotHash', 'sourceIds', 'selectedTerms'];
const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function fail(): never { throw Error('文献证据引用格式、大小或版本无效。'); }
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/u.test(value)) fail();
  return value;
}
function list(value: unknown, max: number, length: number): string[] {
  if (!Array.isArray(value) || value.length > max || Reflect.ownKeys(value).length !== value.length + 1) fail();
  const result = Array.from({ length: value.length }, (_, i) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail();
    return text(descriptor.value, length);
  });
  if (new Set(result).size !== result.length) fail();
  return result;
}

export function literatureEvidenceReference(snapshot: LiteratureEvidenceSnapshotInput): LiteratureEvidenceReference {
  const seen = new Set<string>();
  const sourceIds: string[] = [];
  if (snapshot.corpus) {
    for (const group of snapshot.corpus.lists) {
      for (const r of group) {
        const keys = [r.doi ? 'doi:' + r.doi : '', 't:' + titleKey(r.title) + ':' + (r.year ?? '')].filter(Boolean);
        if (keys.some(k => seen.has(k))) continue;
        keys.forEach(k => seen.add(k));
        sourceIds.push(`p${sourceIds.length}`);
      }
    }
  }
  return {
    schema: 'literature-evidence/v1',
    classification: 'metadata_analysis',
    corpusHash: snapshot.corpusHash,
    parameterHash: snapshot.parameterHash,
    snapshotHash: snapshot.snapshotHash,
    sourceIds,
    selectedTerms: [...snapshot.settings.basket],
  };
}

export function parseLiteratureEvidenceReference(value: unknown): LiteratureEvidenceReference {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) fail();
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== KEYS.length || Reflect.ownKeys(fields).some(key => typeof key !== 'string' || !KEYS.includes(key) || !fields[key].enumerable || !Object.hasOwn(fields[key], 'value'))) fail();
  const raw = value as Record<string, unknown>;
  if (raw.schema !== 'literature-evidence/v1' || raw.classification !== 'metadata_analysis') fail();
  const hash = (value: unknown): string => { const result = text(value, 64); if (!/^[a-f0-9]{64}$/u.test(result)) fail(); return result; };
  const result: LiteratureEvidenceReference = { schema: 'literature-evidence/v1', classification: 'metadata_analysis',
    corpusHash: hash(raw.corpusHash), parameterHash: hash(raw.parameterHash), snapshotHash: hash(raw.snapshotHash),
    sourceIds: list(raw.sourceIds, 100000, 160), selectedTerms: list(raw.selectedTerms, 2000, 240) };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > MAX_LITERATURE_EVIDENCE_REFERENCE_BYTES) fail();
  return result;
}

export function literatureEvidenceReferencesEqual(left: unknown, right: unknown): boolean {
  try { return JSON.stringify(parseLiteratureEvidenceReference(left)) === JSON.stringify(parseLiteratureEvidenceReference(right)); }
  catch { return false; }
}
