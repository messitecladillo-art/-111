import type { MetadataRoute } from 'next';

const DEFAULT_SITE_ORIGIN = 'https://evix.ac.cn';

function resolvePublicSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !parsed.username &&
        !parsed.password &&
        !/^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/iu.test(parsed.hostname)
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall back to canonical public domain
    }
  }
  return DEFAULT_SITE_ORIGIN;
}

const PUBLIC_SITEMAP_ENTRIES: ReadonlyArray<{
  readonly path: string;
  readonly changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;
  readonly priority: number;
}> = [
  { path: '/', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/explore', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/knowledge', changeFrequency: 'weekly', priority: 0.85 },
  { path: '/chronicle', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/examples/bank-marketing', changeFrequency: 'monthly', priority: 0.8 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = resolvePublicSiteOrigin();
  return PUBLIC_SITEMAP_ENTRIES.map((entry) => ({
    url: entry.path === '/' ? `${origin}/` : `${origin}${entry.path}`,
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
  }));
}
