export type SealGateStatus = 'passed' | 'pending' | 'blocked';

export interface SealGateEntry {
  id: string;
  name: string;
  status: SealGateStatus;
  metric?: string;
}

export interface SealQdiaCounts {
  questions: number;
  sampleRows: number;
  results: number;
  findings: number;
}

export interface ProvenanceSealInput {
  gates: readonly SealGateEntry[];
  qdia: SealQdiaCounts;
  verifiedDate?: string;
}

export interface ProvenanceReceipt {
  schema: 'evix.provenance-seal.v1';
  digest: string;
  canonicalPayload: string;
  status: 'all-passed' | 'blocked' | 'in-progress';
  passedCount: number;
  totalGates: number;
  gates: readonly SealGateEntry[];
  qdia: SealQdiaCounts;
  verifiedDate: string;
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function serializeSealPayload(input: ProvenanceSealInput): string {
  const gatePart = input.gates
    .map(g => `${g.id.trim()}:${g.status}:${(g.metric ?? '').trim()}`)
    .join('|');
  const { questions, sampleRows, results, findings } = input.qdia;
  const datePart = (input.verifiedDate ?? '2026-11-01').trim();
  return `v1#gates=${gatePart}#qdia=${questions},${sampleRows},${results},${findings}#date=${datePart}`;
}

/**
 * Deterministic cross-runtime seal digest formatted as EVX-9G-XXXX-XXXX.
 */
export function computeSealDigest(input: ProvenanceSealInput): string {
  const payload = serializeSealPayload(input);
  const hi = fnv1a32(payload, 0x811c9dc5).toString(16).toUpperCase().padStart(8, '0');
  const lo = fnv1a32(payload + '#evix-prism', 0x9e3779b9).toString(16).toUpperCase().padStart(8, '0');
  return `EVX-9G-${hi.slice(0, 4)}-${lo.slice(0, 4)}`;
}

export function buildProvenanceReceipt(input: ProvenanceSealInput): ProvenanceReceipt {
  const canonicalPayload = serializeSealPayload(input);
  const digest = computeSealDigest(input);
  const passedCount = input.gates.filter(g => g.status === 'passed').length;
  const hasBlocked = input.gates.some(g => g.status === 'blocked');
  const totalGates = input.gates.length;
  const status = hasBlocked ? 'blocked' : passedCount === totalGates && totalGates > 0 ? 'all-passed' : 'in-progress';
  return {
    schema: 'evix.provenance-seal.v1',
    digest,
    canonicalPayload,
    status,
    passedCount,
    totalGates,
    gates: input.gates,
    qdia: input.qdia,
    verifiedDate: (input.verifiedDate ?? '2026-11-01').trim(),
  };
}
