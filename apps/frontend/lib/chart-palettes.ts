import type { ChartThemeId } from './chart-types.ts';
import { RESEARCH_PALETTES } from './chart-palette-reserve.ts';

/** CSS uses 96 pixels per inch; physical table-rule points use 72 per inch. */
export const POINT_TO_CSS_PIXEL = 96 / 72;
export const THREE_LINE_TABLE_RULES = Object.freeze({
  outerPt: 1.5,
  headerPt: 0.75,
  outerPx: 1.5 * POINT_TO_CSS_PIXEL,
  headerPx: 0.75 * POINT_TO_CSS_PIXEL,
});

const BASE_THEMES: { id: ChartThemeId; title: string; colors: string[] }[] = [
  { id: 'blue', title: '研究蓝', colors: ['#255D87', '#3C779E', '#5492B2', '#77ADC6', '#A0C8D7', '#C4E0E8'] },
  { id: 'teal', title: '洞见青', colors: ['#156B6B', '#278582', '#459C94', '#6CB5A7', '#9BCDBE', '#C6E2D4'] },
  { id: 'forest', title: '山林绿', colors: ['#38604A', '#527A59', '#709365', '#94AC80', '#B8C6A0', '#D5DEC2'] },
  { id: 'plum', title: '墨紫', colors: ['#615174', '#7D638C', '#997DA5', '#B49ABB', '#CDB9D0', '#E1D7E3'] },
  { id: 'slate', title: '石墨', colors: ['#364A5A', '#526574', '#74838D', '#95A1A8', '#B7C0C5', '#D9DFE2'] },
];

// Nominal category hues must not become a misleading numeric heatmap ramp.
function continuousRamp(colors: readonly string[]): string[] {
  const channels = (hex: string) => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  const luminance = (hex: string) =>
    channels(hex).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  const darkest = [...colors].sort((a, b) => luminance(a) - luminance(b))[0];
  const rgb = channels(darkest);
  return [0.92, 0.6, 0.3, 0].map(
    (white) =>
      '#' +
      rgb
        .map((value) => Math.round(value * (1 - white) + 255 * white).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase(),
  );
}

export const CHART_THEMES: { id: ChartThemeId; title: string; colors: string[]; continuous: string[] }[] = [
  ...BASE_THEMES.map((theme) => ({ ...theme, continuous: [theme.colors.at(-1)!, theme.colors[0]] })),
  ...RESEARCH_PALETTES.map((palette) => ({
    id: palette.id,
    title: palette.title,
    colors: [...palette.colors],
    continuous: palette.kind === 'sequential' ? [...palette.colors] : continuousRamp(palette.colors),
  })),
];

/** Category identity, never its current rank or index, determines its color. */
export function themeColor(key: string, theme: ChartThemeId, accent: string | null = null): string {
  if (accent) return accent;
  const colors = CHART_THEMES.find((t) => t.id === theme)?.colors ?? CHART_THEMES[0].colors;
  let hash = 2166136261;
  for (const point of key) {
    hash ^= point.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return colors[(hash >>> 0) % colors.length];
}
