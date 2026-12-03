import { rejectDuplicateMembers } from '@evix/shared';

export class HostedApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;
  constructor(status: number, code: string, message: string, retryAfterSeconds: number | null = null) {
    super(message); this.name = 'HostedApiError'; this.status = status; this.code = code; this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function parseRetryAfterSeconds(
  raw: string | Headers | { get(name: string): string | null } | null | undefined,
  nowMs: number = Date.now(),
): number | null {
  const s = typeof raw === 'string' ? raw : raw && typeof raw === 'object' && typeof raw.get === 'function' ? raw.get('Retry-After') : null;
  const t = typeof s === 'string' ? s.trim() : '';
  if (!t) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/u.test(t)) {
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.min(86_400, Math.max(1, Math.ceil(n))) : null;
  }
  if (!/[A-Za-z]{3}/u.test(t) && !/^\d{4}-\d{2}-\d{2}T/u.test(t)) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? Math.min(86_400, Math.max(1, Math.ceil((ms - nowMs) / 1000))) : null;
}

const sleepAbortable = (ms: number, sig: AbortSignal) =>
  sig.aborted
    ? Promise.reject(sig.reason ?? Error('Aborted'))
    : new Promise<void>((res, rej) => {
        const abort = () => { clearTimeout(id); rej(sig.reason ?? Error('Aborted')); };
        const id = setTimeout(() => { sig.removeEventListener('abort', abort); res(); }, ms);
        sig.addEventListener('abort', abort, { once: true });
      });

const UNKNOWN_NET_MSG = '连接未完成，操作结果尚不明确。当前内容已保留，请核对后再操作。';
const rateMsg = (sec: number | null, base = '') =>
  sec !== null ? (base && base.includes(`${sec}`) ? base : `请求频率过高，请约 ${sec} 秒后再试。`) : base || '请求频率过高，请稍后再试。';

export async function hostedRequest(
  path: string,
  options: { method?: string; body?: unknown; csrfToken?: string; signal?: AbortSignal; timeoutMs?: number; maxBytes?: number } = {},
): Promise<unknown> {
  if (!path.startsWith('/api/') || path.includes('://')) throw Error('不支持的接口。');
  const maxBytes = options.maxBytes ?? 1_000_000, timeoutMs = options.timeoutMs ?? 45_000;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * 1024 * 1024) throw Error('接口读取上限无效。');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw Error('接口等待上限无效。');
  const method = (options.method || 'GET').toUpperCase();
  const canRetry = (method === 'GET' || method === 'HEAD') && options.body === undefined;
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const headers = new Headers({ accept: 'application/json' });
  if (options.body !== undefined) headers.set('content-type', 'application/json');
  if (options.csrfToken) headers.set('X-CSRF-Token', options.csrfToken);
  const init: RequestInit = { method, credentials: 'same-origin', cache: 'no-store', headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }), signal };

  let response: Response;
  try { response = await fetch(path, init); }
  catch {
    if (!canRetry || signal.aborted || options.signal?.aborted || deadline.aborted) throw new HostedApiError(0, 'network_outcome_unknown', UNKNOWN_NET_MSG);
    try { await sleepAbortable(300, signal); response = await fetch(path, init); }
    catch { throw new HostedApiError(0, 'network_outcome_unknown', UNKNOWN_NET_MSG); }
  }
  if (response.status === 204) return undefined;
  const retrySec = response.status === 429 ? parseRetryAfterSeconds(response.headers) : null;

  let value: unknown;
  try {
    const reader = response.body?.getReader(), chunks: Uint8Array[] = []; let length = 0;
    if (reader) {
      try { while (true) { const item = await reader.read(); if (item.done) break; length += item.value.byteLength; if (length > maxBytes) { void reader.cancel().catch(() => {}); throw Error(); } chunks.push(item.value); } }
      finally { reader.releaseLock(); }
    }
    const bytes = new Uint8Array(length); let pos = 0;
    for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.byteLength; }
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes); value = JSON.parse(raw); rejectDuplicateMembers(raw);
  } catch {
    if (response.status === 429) throw new HostedApiError(429, 'rate_limited', rateMsg(retrySec), retrySec);
    throw new HostedApiError(response.status, 'invalid_server_receipt', '未收到可核对的服务回执。当前内容已保留，请稍后核对。');
  }
  if (!response.ok) {
    const err = (value as { error?: { code?: unknown; message?: unknown } })?.error;
    const code = typeof err?.code === 'string' && /^[a-z0-9_]{1,80}$/.test(err.code) ? err.code : response.status === 429 ? 'rate_limited' : 'request_failed';
    if (response.status === 429) {
      const base = typeof err?.message === 'string' && err.message.trim().length > 0 && err.message.length <= 360 ? err.message.trim() : '';
      throw new HostedApiError(429, code, rateMsg(retrySec, base), retrySec);
    }
    throw new HostedApiError(response.status, code, typeof err?.message === 'string' && err.message.length <= 400 ? err.message : '操作未完成，请核对当前状态。');
  }
  return value;
}
export function errorMessage(error: unknown): string { return error instanceof Error ? error.message : '操作未完成，当前内容已保留。'; }
export function downloadQuestionnaire(design: unknown, filename = '问卷设计备份.json'): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(design, null, 2)], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
