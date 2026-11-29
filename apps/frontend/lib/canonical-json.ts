/**
 * Zero-dependency deterministic canonical JSON serializer and SHA-256 value digest.
 * Extracted as a pure leaf so `/workspace` and `/agent` never pull `questionnaire-mapping`
 * or `survey-analysis` into their initial synchronous bundles.
 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function hashValue(value: unknown): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value))))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
