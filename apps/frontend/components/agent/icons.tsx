import type { ReactNode } from 'react';
import {
  EvixIcon,
  isEvixIconId,
  type EvixIconId,
  type EvixIconVariant,
} from '@/components/icons/EvixIcons';
import type { RoomId } from '@/lib/agent/rooms';

export { EvixIcon, EVIX_ICON_IDS, EVIX_ICON_LABELS, isEvixIconId, type EvixIconId, type EvixIconVariant } from '@/components/icons/EvixIcons';

export const ROOM_EVIX_ICON: Record<RoomId, EvixIconId> = {
  overview: 'overview',
  diagnose: 'literature',
  rules: 'compliance',
  design: 'questionnaire',
  sampling: 'sampling',
  analysis: 'modeling',
  canvas: 'cooccurrence',
  editor: 'editorial',
  defense: 'defense',
  cases: 'page-grid',
  silicon: 'silicon',
  exam: 'causal-scale',
  preflight: 'blind-mask',
  workspace: 'cloud-sync',
  services: 'prism',
};

export const STUDIO_HUB_EVIX_ICON: Record<'visual' | 'data_collect' | 'writing' | 'defense' | 'library', EvixIconId> = {
  visual: 'chart-studio',
  data_collect: 'questionnaire',
  writing: 'polish',
  defense: 'judge-qa',
  library: 'page-grid',
};

const SEMANTIC_EVIX_BRIDGE: Partial<Record<string, EvixIconId>> = {
  spark: 'prism',
  grid: 'overview',
  book: 'literature',
  chart: 'modeling',
  cloud: 'cloud-sync',
  lamp: 'causal-scale',
};

type ChromePalette = {
  ink: string;
  tealFill: string;
  teal: string;
  gold: string;
  goldSoft: string;
  duotone: boolean;
};

function resolveChromePalette(variant: EvixIconVariant): ChromePalette {
  if (variant === 'outline') {
    return {
      ink: 'currentColor',
      tealFill: 'none',
      teal: 'currentColor',
      gold: 'currentColor',
      goldSoft: 'none',
      duotone: false,
    };
  }
  return {
    ink: 'currentColor',
    tealFill: 'var(--evix-icon-teal-fill, rgba(15, 118, 110, 0.22))',
    teal: 'var(--evix-icon-teal, currentColor)',
    gold: 'var(--evix-icon-gold, currentColor)',
    goldSoft: 'var(--evix-icon-gold-soft, rgba(196, 147, 63, 0.24))',
    duotone: true,
  };
}

/** Bespoke 24×24 Editorial Duotone chrome & micro-tool glyphs paired with the 32-icon EvixIcons system. */
const CHROME_PATHS: Record<string, (p: ChromePalette) => ReactNode> = {
  chat: p => (
    <>
      <path d="M4.2 5.5A2.3 2.3 0 0 1 6.5 3.2h11a2.3 2.3 0 0 1 2.3 2.3v8a2.3 2.3 0 0 1-2.3 2.3h-7.2L5.8 19.8v-4h-.1a1.5 1.5 0 0 1-1.5-1.5V5.5Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M8 8.2h8M8 11.4h5.2" stroke={p.teal} />
      {p.duotone && <circle cx="15.6" cy="11.4" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  edit: p => (
    <>
      <path d="M4.5 19.5h3.8L19 8.8l-3.8-3.8L4.5 15.7v3.8Z" fill={p.tealFill} stroke={p.ink} />
      <path d="m13.4 6.8 3.8 3.8M11.5 19.5h8" stroke={p.teal} />
      {p.duotone && <circle cx="7.4" cy="16.6" r="1" fill={p.gold} stroke="none" />}
    </>
  ),
  search: p => (
    <>
      <circle cx="10.5" cy="10.5" r="6" fill={p.tealFill} stroke={p.ink} />
      <path d="m15 15 4.8 4.8" stroke={p.ink} />
      <path d="M8.4 10.5h4.2M10.5 8.4v4.2" stroke={p.teal} />
      {p.duotone && <circle cx="10.5" cy="10.5" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  folder: p => (
    <>
      <path d="M3.5 6.8h4.2v12.7H5.5a2 2 0 0 1-2-2V6.8Z" fill={p.tealFill} stroke="none" />
      <path d="M3.5 6.5a2 2 0 0 1 2-2h3.8l1.8 2.2h7.4a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5Z" stroke={p.ink} />
      <path d="M7.7 6.8v12.7M11 11.4h5.6" stroke={p.teal} />
      {p.duotone && <circle cx="16.6" cy="15.2" r="1.2" fill={p.gold} stroke="none" />}
    </>
  ),
  monitor: p => (
    <>
      <rect x="6.4" y="7" width="8.2" height="6.6" rx="0.8" fill={p.tealFill} stroke="none" />
      <rect x="2.8" y="4.8" width="18.4" height="11.4" rx="1.8" stroke={p.ink} />
      <path d="M8.8 19.6h6.4M12 16.2v3.4" stroke={p.ink} />
      <path d="M6.8 9.2h6M6.8 11.8h4.2" stroke={p.teal} />
      {p.duotone && <circle cx="17.2" cy="10.5" r="1.15" fill={p.gold} stroke="none" />}
    </>
  ),
  plus: p => (
    <>
      {p.duotone && <circle cx="12" cy="12" r="7.5" fill={p.tealFill} stroke={p.teal} />}
      <path d="M12 6.8v10.4M6.8 12h10.4" stroke={p.ink} />
      {p.duotone && <circle cx="12" cy="12" r="1.1" fill={p.gold} stroke="none" />}
    </>
  ),
  info: p => (
    <>
      <path d="M8.5 3.8h7l4.7 4.7v7l-4.7 4.7h-7l-4.7-4.7v-7l4.7-4.7Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M12 11.4v4.8" stroke={p.teal} />
      <circle cx="12" cy="8.2" r="1.1" fill={p.gold} stroke="none" />
    </>
  ),
  bolt: p => (
    <>
      <path d="M14.4 9.6h5.8L12 20l2.4-10.4Z" fill={p.tealFill} stroke="none" />
      <path d="M7.4 4.5h9.2l3.6 5.1L12 20 3.8 9.6l3.6-5.1ZM3.8 9.6h16.4" stroke={p.ink} />
      <path d="M7.4 4.5 9.6 9.6 12 20l2.4-10.4 2.2-5.1" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12.2" r="1.15" fill={p.gold} stroke="none" />}
    </>
  ),
  up: p => (
    <>
      <path d="M12 4.2 17.4 12.6 12 15.8 6.6 12.6 12 4.2Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M12 15.8V20" stroke={p.ink} />
      <path d="M12 4.2v7.2" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="11.8" r="1.1" fill={p.gold} stroke="none" />}
    </>
  ),
  down: p => (
    <>
      {p.duotone && <path d="M7.2 9.4h9.6L12 15 7.2 9.4Z" fill={p.tealFill} stroke="none" />}
      <path d="m6.8 9.4 5.2 5.4 5.2-5.4" stroke={p.ink} />
      {p.duotone && <circle cx="12" cy="9.2" r="0.95" fill={p.gold} stroke="none" />}
    </>
  ),
  close: p => (
    <>
      {p.duotone && <circle cx="12" cy="12" r="7.5" fill={p.tealFill} stroke="none" />}
      <path d="m7 7 10 10M17 7 7 17" stroke={p.ink} />
      {p.duotone && <circle cx="12" cy="12" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  external: p => (
    <>
      <rect x="4" y="8" width="12" height="12" rx="2" fill={p.tealFill} stroke="none" />
      <path d="M14 4h6v6M20 4l-9 9" stroke={p.teal} />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" stroke={p.ink} />
      {p.duotone && <circle cx="19.6" cy="4.4" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  sun: p => (
    <>
      <circle cx="12" cy="12" r="4.2" fill={p.goldSoft} stroke={p.ink} />
      <path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M5.5 18.5l1.6-1.6M16.9 7.1l1.6-1.6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12" r="1.3" fill={p.gold} stroke="none" />}
    </>
  ),
  moon: p => (
    <>
      <path d="M19.8 14.4A7.8 7.8 0 0 1 9.6 4.2a7.8 7.8 0 1 0 10.2 10.2Z" fill={p.tealFill} stroke={p.ink} />
      {p.duotone && <circle cx="16.8" cy="7.2" r="1.15" fill={p.gold} stroke="none" />}
    </>
  ),
  sidebar: p => (
    <>
      <path d="M5.5 4.5h4v15h-4a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z" fill={p.tealFill} stroke="none" />
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke={p.ink} />
      <path d="M9.5 4.5v15" stroke={p.teal} />
      {p.duotone && <circle cx="6.5" cy="9" r="0.95" fill={p.gold} stroke="none" />}
    </>
  ),
  panel: p => (
    <>
      <path d="M14.5 4.5h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-4v-15Z" fill={p.tealFill} stroke="none" />
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke={p.ink} />
      <path d="M14.5 4.5v15" stroke={p.teal} />
      {p.duotone && <circle cx="17.5" cy="9" r="0.95" fill={p.gold} stroke="none" />}
    </>
  ),
  download: p => (
    <>
      <path d="M7.5 11.2h9L12 16l-4.5-4.8Z" fill={p.tealFill} stroke="none" />
      <path d="M12 4.2v11.2M7.2 10.8 12 15.6l4.8-4.8" stroke={p.ink} />
      <path d="M5 19.6h14" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="19.6" r="1.1" fill={p.gold} stroke="none" />}
    </>
  ),
  expand: p => (
    <>
      <rect x="8.2" y="8.2" width="7.6" height="7.6" rx="1.2" fill={p.tealFill} stroke="none" />
      <path d="M14 4.2h5.8V10M10 19.8H4.2V14" stroke={p.ink} />
      <path d="m19.8 4.2-6 6M4.2 19.8l6-6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  shrink: p => (
    <>
      <rect x="8.2" y="8.2" width="7.6" height="7.6" rx="1.2" fill={p.tealFill} stroke="none" />
      <path d="M4.2 14H10v5.8M19.8 10H14V4.2" stroke={p.ink} />
      <path d="m19.8 4.2-5.8 5.8M4.2 19.8l5.8-5.8" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  code: p => (
    <>
      {p.duotone && <rect x="8.8" y="6.2" width="6.4" height="11.6" rx="1.6" fill={p.tealFill} stroke="none" />}
      <path d="m8.2 7.2-4.6 4.8 4.6 4.8M15.8 7.2l4.6 4.8-4.6 4.8" stroke={p.ink} />
      <path d="m13.4 6.2-2.8 11.6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  check: p => (
    <>
      {p.duotone && <circle cx="12" cy="12" r="8" fill={p.tealFill} stroke="none" />}
      <path d="m5.2 12.4 4.4 4.4L18.8 7.6" stroke={p.ink} />
      {p.duotone && <circle cx="18.8" cy="7.6" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  home: p => (
    <>
      <path d="M4.2 10.6 12 4.2l7.8 6.4v8.2a1.6 1.6 0 0 1-1.6 1.6H5.8a1.6 1.6 0 0 1-1.6-1.6v-8.2Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M9.5 20.4v-6h5v6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="9.2" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  more: p => (
    <>
      <circle cx="6.2" cy="12" r="1.4" fill={p.ink} stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill={p.duotone ? p.gold : p.ink} stroke="none" />
      <circle cx="17.8" cy="12" r="1.4" fill={p.duotone ? p.teal : p.ink} stroke="none" />
    </>
  ),
  'arrow-right': p => (
    <>
      <path d="M5 12h13.6" stroke={p.ink} />
      <path d="m13.4 6.8 5.4 5.2-5.4 5.2" stroke={p.teal} />
      {p.duotone && <circle cx="5.2" cy="12" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  'arrow-up-right': p => (
    <>
      <path d="M6.8 17.2 17.2 6.8" stroke={p.ink} />
      <path d="M9.4 6.8h7.8v7.8" stroke={p.teal} />
      {p.duotone && <circle cx="6.8" cy="17.2" r="1.05" fill={p.gold} stroke="none" />}
    </>
  ),
  pin: p => (
    <>
      <path d="M6.4 4.2h11.2v15.4L12 16l-5.6 3.6V4.2Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M9.2 8.2h5.6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="11.6" r="1.25" fill={p.gold} stroke="none" />}
    </>
  ),
  quill: p => (
    <>
      <path d="M19.2 4.6c-4.6.4-9 3.2-11.2 7.8L6.2 17.8l5.4-1.8c4.6-2.2 7.4-6.6 7.6-11.4Z" fill={p.tealFill} stroke={p.ink} />
      <path d="m4.8 19.2 9.4-9.4" stroke={p.teal} />
      {p.duotone && <circle cx="14.8" cy="9.2" r="1.15" fill={p.gold} stroke="none" />}
    </>
  ),
  clarity: p => (
    <>
      <path d="M12 3.8 15.2 9l5.2 3-5.2 3-3.2 5.2L8.8 15l-5.2-3 5.2-3L12 3.8Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M12 6.5v11M6.5 12h11" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="12" r="1.3" fill={p.gold} stroke="none" />}
    </>
  ),
  shield: p => (
    <>
      <path d="M12 3.8 18.6 6.4v5.2c0 4.2-2.8 7.2-6.6 8.6-3.8-1.4-6.6-4.4-6.6-8.6V6.4L12 3.8Z" fill={p.tealFill} stroke={p.ink} />
      <path d="m9.2 12.1 2 2 3.8-4.2" stroke={p.teal} />
      {p.duotone && <circle cx="17.2" cy="16.8" r="1.2" fill={p.gold} stroke="none" />}
    </>
  ),
  mic: p => (
    <>
      <rect x="8.8" y="3.8" width="6.4" height="10.2" rx="3.2" fill={p.tealFill} stroke={p.ink} />
      <path d="M6.2 11.2a5.8 5.8 0 0 0 11.6 0M12 17v3.2M9 20.2h6" stroke={p.teal} />
      {p.duotone && <circle cx="12" cy="8.2" r="1.1" fill={p.gold} stroke="none" />}
    </>
  ),
  dice: p => (
    <>
      <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3" fill={p.tealFill} stroke={p.ink} />
      <circle cx="8.8" cy="8.8" r="1.1" fill={p.ink} stroke="none" />
      <circle cx="15.2" cy="8.8" r="1.1" fill={p.teal} stroke="none" />
      <circle cx="12" cy="12" r="1.25" fill={p.gold} stroke="none" />
      <circle cx="8.8" cy="15.2" r="1.1" fill={p.teal} stroke="none" />
      <circle cx="15.2" cy="15.2" r="1.1" fill={p.ink} stroke="none" />
    </>
  ),
  target: p => (
    <>
      <circle cx="12" cy="12" r="8" fill={p.tealFill} stroke={p.ink} />
      <circle cx="12" cy="12" r="4.4" stroke={p.teal} />
      <circle cx="12" cy="12" r="1.5" fill={p.gold} stroke="none" />
    </>
  ),
  megaphone: p => (
    <>
      <path d="M5.2 10.2h4.2l8.6-4.2v12l-8.6-4.2H5.2a1.6 1.6 0 0 1-1.6-1.6v-.4a1.6 1.6 0 0 1 1.6-1.6Z" fill={p.tealFill} stroke={p.ink} />
      <path d="M8.6 13.8 9.8 19h2.2l-1-5.2" stroke={p.teal} />
      {p.duotone && <circle cx="19.6" cy="12" r="1.2" fill={p.gold} stroke="none" />}
    </>
  ),
  palette: p => (
    <>
      <path d="M12 4.2a7.8 7.8 0 1 0 0 15.6h1.3a1.9 1.9 0 0 0 1.4-3.2 1.8 1.8 0 0 1 1.3-3h1.8A3.8 3.8 0 0 0 19.8 10 7.6 7.6 0 0 0 12 4.2Z" fill={p.tealFill} stroke={p.ink} />
      <circle cx="8.5" cy="10.2" r="1.05" fill={p.teal} stroke="none" />
      <circle cx="11.5" cy="7.8" r="1.15" fill={p.gold} stroke="none" />
      <circle cx="15.2" cy="9.4" r="1.05" fill={p.ink} stroke="none" />
    </>
  ),
};

function sanitizeChromeTitle(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[{}]/gu, '')
    .trim();
  return cleaned || undefined;
}

export function Icon({
  name,
  variant = 'duotone',
  size = 16,
  className,
  title,
}: {
  name: EvixIconId | keyof typeof CHROME_PATHS | string;
  variant?: EvixIconVariant;
  size?: number;
  className?: string;
  title?: string;
}) {
  const cleanTitle = sanitizeChromeTitle(title);
  if (isEvixIconId(name)) {
    return <EvixIcon name={name} variant={variant} size={size} className={className} title={cleanTitle} />;
  }
  const bridged = SEMANTIC_EVIX_BRIDGE[name];
  if (bridged) {
    return <EvixIcon name={bridged} variant={variant} size={size} className={className} title={cleanTitle} />;
  }
  const renderGlyph = CHROME_PATHS[name] ?? CHROME_PATHS.more;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={size <= 16 ? '1.85' : '1.75'}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      focusable="false"
      role={cleanTitle ? 'img' : undefined}
      aria-label={cleanTitle}
      aria-hidden={cleanTitle ? undefined : 'true'}
    >
      {cleanTitle ? <title>{cleanTitle}</title> : null}
      {renderGlyph(resolveChromePalette(variant))}
    </svg>
  );
}
