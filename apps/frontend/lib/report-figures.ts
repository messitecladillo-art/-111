/**
 * Report figures drawn from registered results with ECharts' server-side SVG renderer, so the same figure is
 * produced in the preview, the Word export and the tests.
 *
 * One hue per report: every colour is a shade or tint of the report accent, so figures never bring colours of their
 * own and stay distinguishable in greyscale print. The figure type follows the result — a short composition becomes a
 * ring, a crosstab becomes 100 % stacked bars of row shares (a heat map when it has many columns), group means carry
 * ±1 SD whiskers, a numeric variable becomes a five-number box — and the canvas height follows the content.
 */
import type { CustomSeriesOption, EChartsOption, SeriesOption } from 'echarts';
import type { ResultSnapshot } from './research-quality.ts';
import { assertTrueVector } from './svg-safety.ts';
import { diagramSnapshotSVG, isDiagramMethod } from './diagram-figures.ts';
import { canChart, conformalCalibrationPlot, forestPlot, ipaPlot, kanoQuadrantPlot, methodFigure, mirroredGroupComparePlot, psmLovePlot } from './method-figures.ts';
import { renderResourceLibraryReportSvg } from './resource-library/snapshot-vector-bridge.ts';
import type { FigureInk } from './figure-palette.ts';
import { categoryOrder, crosstabOrder, groupRows } from './report-tables.ts';
import { normalizeAcademicPunctuation } from './typography.ts';

/** Every figure is this wide; at the full text width (14.64 cm) 22 px text prints at about 9.5 pt. */
export const FIGURE_WIDTH = 960;
export const FONT = 'Times New Roman, SimSun, Songti SC, serif';
export const INK = '#1F2329', AXIS = '#3A4049', GRID = '#E3E6EA';

export type FigureKind = 'bars' | 'barsHorizontal' | 'ring' | 'stacked' | 'heatmap' | 'grouped' | 'means' | 'box' | 'coefficient'
  /** Figures of the advanced methods (lib/method-figures.ts). */
  | 'forest' | 'scree' | 'quadrant' | 'profile' | 'dots' | 'likert' | 'correlation' | 'radar' | 'pareto';
export type FigurePlan = { kind: FigureKind; height: number; option: EChartsOption };

export type OrganicSilhouetteKind =
  | 'bowl_steam'
  | 'medical_shield'
  | 'runner_arch_bridge'
  | 'scholar_ai_bulb'
  | 'eco_leaf_canopy'
  | 'governance_seal_shield'
  | 'guochao_pavilion_crown'
  | 'retail_bag_tag';

export type FigureInkInput =
  | FigureInk
  | {
      readonly primary: string;
      readonly secondary?: string;
      readonly opposite?: string;
      readonly tintBg?: string;
      readonly ruleLine?: string;
      readonly source?: 'cover' | 'manual';
    };

const toHex = (c: readonly number[]) =>
  `#${c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

export function parseColorToUpperHex(raw: string): string | null {
  const trimmed = String(raw ?? '').trim();
  if (/^#[0-9A-Fa-f]{6}$/u.test(trimmed)) return trimmed.toUpperCase();
  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/iu.exec(trimmed);
  if (rgbMatch) {
    const vals = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
    if (vals.every(v => v >= 0 && v <= 255)) return toHex(vals);
  }
  return null;
}

const channels = (color: string) => {
  const hex = parseColorToUpperHex(color) ?? '#0F766E';
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
};
const mix = (a: string, b: string, t: number) => { const x = channels(a), y = channels(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
/** k colours of the accent's hue, evenly spaced from a deep shade to a light tint. */
export function accentScale(accent: string, k: number): string[] {
  const baseHex = parseColorToUpperHex(accent) ?? accent.toUpperCase();
  if (k <= 1) return [baseHex];
  const dark = Math.min(0.35, 0.1 * (k - 1)), light = Math.min(0.75, 0.5 + 0.05 * (k - 2));
  return Array.from({ length: k }, (_, i) => {
    const t = -dark + (dark + light) * i / (k - 1);
    return t < 0 ? mix(baseHex, '#000000', -t) : mix(baseHex, '#FFFFFF', t);
  });
}
/** The main colour of an ink: the accent, or the palette's primary. */
export const inkPrimary = (ink: FigureInkInput): string => {
  const raw = typeof ink === 'string' ? ink : ink.primary;
  return parseColorToUpperHex(raw) ?? raw;
};
/** The secondary colour of an ink: the palette's secondary hue, or a warm-balanced accent companion. */
export const inkSecondary = (ink: FigureInkInput): string => {
  if (typeof ink === 'string') {
    const p = parseColorToUpperHex(ink) ?? '#0F766E';
    return mix(p, '#C8872E', 0.38);
  }
  if (ink.secondary) {
    const parsed = parseColorToUpperHex(ink.secondary);
    if (parsed) return parsed;
  }
  return '#C99A3E';
};
/** The other side of a scale with a real midpoint (disagreement, negative correlation). */
export const inkOpposite = (ink: FigureInkInput): string => {
  if (typeof ink === 'string') return '#A65A3A';
  if (ink.opposite) {
    const parsed = parseColorToUpperHex(ink.opposite);
    if (parsed) return parsed;
  }
  return '#A65A3A';
};
/** Normalize any string or CoverFrameVisualTheme / FigurePalette object into a canonical FigureInk. */
export function normalizeFigureInk(ink: FigureInkInput): FigureInk {
  if (typeof ink === 'string') {
    return parseColorToUpperHex(ink) ?? ink;
  }
  const primary = parseColorToUpperHex(ink.primary) ?? ink.primary;
  const secondary = inkSecondary(ink);
  const opposite = inkOpposite(ink);
  const source = 'source' in ink && ink.source === 'manual' ? 'manual' : 'cover';
  return { schema: 'FigurePalette/v1', primary, secondary, opposite, source };
}
/**
 * Colours of k categories. Ordered ones (a rating scale, numbered bands) are one hue's lightness ramp; unordered ones
 * take the palette's hues in turn, then their tints. With an accent alone every set is its ramp, as before.
 */
export function categoryColors(ink: FigureInkInput, k: number, ordinal: boolean): string[] {
  const primary = inkPrimary(ink);
  if (ordinal) return accentScale(primary, k).reverse();
  if (typeof ink === 'string') return accentScale(primary, k);
  const hues = [primary, inkSecondary(ink), inkOpposite(ink)];
  return Array.from({ length: k }, (_, i) => (i < hues.length ? hues[i] : mix(hues[i % hues.length], '#FFFFFF', Math.min(0.75, 0.4 + 0.2 * (Math.floor(i / hues.length) - 1)))));
}
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Ink or white, whichever contrasts more with a fill. */
export const onFill = (fill: string) => luminance(fill) > 0.21 ? INK : '#FFFFFF';

const numeric = (v: string | number | null): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const width = (s: string) => [...s].reduce((w, c) => w + (/[\u2e80-\uffef]/u.test(c) ? 2 : 1), 0);
const isPercent = (header: string) => /%|％|百分/.test(header);

const PROTECTED_CJK_COMPOUND_RE = new RegExp(
  [
    '无障碍', '长者码', '多模态', '检验单', '准确度', '清晰度', '互联网', '领物包', '号码布', '消费券', '一卡通', '无门槛',
    '满意度', '重要性', '显著性', '便利性', '可见性', '完整性', '配合度', '可达性', '遵从度', '完好性', '牢固性', '适宜性',
    '辨识度', '有效性', '可靠性', '稳定性', '衔接度', '匹配度',
    '适老', '慢病', '适配', '营养', '菜品', '热链', '动线', '准点', '阶梯', '补贴', '明示', '刷脸', '核销', '顺畅',
    '明厨', '亮灶', '食安', '公示', '软烂', '分级', '网格', '助老', '配送', '兜底', '识别', '通俗', '转译', '表现',
    '循证', '医学', '指南', '出处', '标注', '风险', '提示', '隐私', '脱敏', '存储', '三甲', '医院', '转诊', '衔接',
    '临床', '路径', '溯源', '急危', '重症', '红线', '拦截', '加密', '可控', '高铁', '接驳', '酒店', '延迟', '退房',
    '随行', '家属', '观赛', '非遗', '美食', '夜游', '专线', '景区', '免票', '商圈', '限价', '驿站', '行李', '托管',
    '均值', '评分', '得分', '倾向', '意愿', '感知', '认同', '系数', '方差', '权重', '占比', '比例', '频次', '服务',
    '协同', '保障', '透明', '管理', '消费', '转化', '体验', '质量',
    '[A-Za-z0-9.%+-]+',
    '.',
  ].join('|'),
  'gu',
);

const NATURAL_CONNECTOR_END_RE = /[与及和或对向在的·—－/、，]$/u;

function tokenizeNaturalLabel(text: string): string[] {
  const rawTokens = text.match(PROTECTED_CJK_COMPOUND_RE) ?? [text];
  // Attach single-char connectors (`与`, `及`, `和`, `的`, `·`) onto the preceding token so breaks happen cleanly AFTER the connector.
  const merged: string[] = [];
  for (const tok of rawTokens) {
    if (merged.length > 0 && /^[与及和或的·—－/、，]$/u.test(tok) && width(merged.at(-1)!) <= 18) {
      merged[merged.length - 1] += tok;
    } else {
      merged.push(tok);
    }
  }
  return merged;
}

function splitBalancedTwoLines(clean: string, maxUnits: number): [string, string] | null {
  const total = width(clean);
  if (total > maxUnits * 2 + 2) return null;
  const tokens = tokenizeNaturalLabel(clean);
  if (tokens.length < 2) return null;

  let bestIdx = -1;
  let bestCost = Infinity;
  let leftUnits = 0;
  for (let i = 0; i < tokens.length - 1; i++) {
    leftUnits += width(tokens[i]);
    const rightUnits = total - leftUnits;
    if (leftUnits < 4 || rightUnits < 4) continue;
    if (leftUnits > maxUnits + 2 || rightUnits > maxUnits + 2) continue;
    const imbalance = Math.abs(leftUnits - rightUnits);
    const connectorBonus = NATURAL_CONNECTOR_END_RE.test(tokens[i]) ? -5.5 : 0;
    const overflowPenalty = Math.max(0, leftUnits - maxUnits) * 6 + Math.max(0, rightUnits - maxUnits) * 6;
    const cost = imbalance + connectorBonus + overflowPenalty;
    if (cost < bestCost) {
      bestCost = cost;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) {
    return [tokens.slice(0, bestIdx + 1).join(''), tokens.slice(bestIdx + 1).join('')];
  }
  return null;
}

/**
 * Wrap CJK/mixed category labels into balanced natural compound-safe lines <= maxUnits (2 units = 1 CJK char;
 * callers passing <= 10 specify CJK character count directly, e.g. `wrapLabel(v, 10)` -> 20 units = 10 CJK chars)
 * without leaving 1-character orphans, truncating characters, or splitting disyllabic terms or "(n = ...)" suffixes.
 */
export function wrapLabel(raw: string, maxUnits: number): string {
  const effectiveUnits = maxUnits <= 10 ? Math.max(8, maxUnits * 2) : maxUnits;
  if (raw.includes('\n')) {
    return raw
      .split('\n')
      .map(part => (width(part.trim()) > effectiveUnits ? wrapLabel(part.trim(), effectiveUnits) : part.trim()))
      .filter(Boolean)
      .join('\n');
  }
  const clean = raw.trim();
  if (!clean || width(clean) <= effectiveUnits) return clean;

  const nMatch = /^(.*?)([（(]n\s*=\s*\d+[）)])$/u.exec(clean);
  if (nMatch) {
    const head = nMatch[1].trim(), tail = nMatch[2];
    if (width(head) <= effectiveUnits && width(tail) <= effectiveUnits) return `${head}\n${tail}`;
    const headLines = wrapLabel(head, effectiveUnits).split('\n');
    const last = headLines.at(-1)!;
    if (width(last) + width(tail) <= effectiveUnits + 2) {
      headLines[headLines.length - 1] = `${last}${tail}`;
      return headLines.join('\n');
    }
    return `${headLines.join('\n')}\n${tail}`;
  }

  const twoLine = splitBalancedTwoLines(clean, effectiveUnits);
  if (twoLine) {
    return `${twoLine[0]}\n${twoLine[1]}`;
  }

  if (width(clean) <= effectiveUnits * 2) {
    const suffixMatch = /^(.{2,}?)(清晰度均值|便利性均值|易读性均值|可见性均值|认同均值|适配均值|满意度|清晰度|便利性|可见性|完整性|配合度|可达性|遵从度|完好性|牢固性|适宜性|辨识度|衔接度|匹配度|认同|均值|评分|得分|倾向)$/u.exec(clean);
    if (suffixMatch && width(suffixMatch[1]) >= 4 && width(suffixMatch[1]) <= effectiveUnits && width(suffixMatch[2]) <= effectiveUnits) {
      return `${suffixMatch[1]}\n${suffixMatch[2]}`;
    }
  }

  const tokens = tokenizeNaturalLabel(clean);
  const total = width(clean), lineCount = Math.max(2, Math.ceil(total / effectiveUnits));
  const target = Math.min(effectiveUnits, Math.ceil(total / lineCount) + 2);
  const lines: string[] = [];
  let cur = '';
  for (const tok of tokens) {
    if (width(tok) > effectiveUnits) {
      // Rare oversized single token fallback: split character-by-character
      for (const ch of [...tok]) {
        if (cur && width(cur) + width(ch) > (lines.length < lineCount - 1 ? target : effectiveUnits)) {
          lines.push(cur);
          cur = ch;
        } else {
          cur += ch;
        }
      }
      continue;
    }
    const limit = lines.length < lineCount - 1 ? target : effectiveUnits;
    if (cur && width(cur) + width(tok) > limit) {
      lines.push(cur);
      cur = tok;
    } else {
      cur += tok;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length >= 2 && width(lines.at(-1)!) <= 2 && [...lines.at(-2)!].length >= 3) {
    const prevChars = [...lines[lines.length - 2]];
    const moved = prevChars.pop()!;
    lines[lines.length - 2] = prevChars.join('');
    lines[lines.length - 1] = moved + lines[lines.length - 1];
  }
  return lines.join('\n');
}

function niceUpperBound(high: number, ticks = 5): number {
  if (!(high > 0)) return 1;
  const raw = high / ticks, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(v => v >= raw * 0.999)!;
  return Number((Math.ceil(high / step) * step).toPrecision(12));
}
/** Axis titles in report style: "有效样本占比 (%)" → "占比（%）". */
const axisName = (header: string) => header.replace(/\s*[（(]\s*[%％]\s*[)）]/u, '（%）').replace(/^有效样本占比/u, '占比');
/** Negative numbers take a true minus sign, as in the text. */
export const minus = (s: string) => s.replace(/^-(?=\d)/, '−');
const format = (v: number, percent: boolean, integer: boolean) => minus(percent ? `${v.toFixed(1)}%` : integer ? String(Math.round(v)) : v.toFixed(2));
// Axis ticks without thousands commas (four-digit numbers stand unseparated) and free of binary noise such as 0.30000000000000004.
export const tickLabel = (v: number) => minus(String(Number(v.toPrecision(12))));
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(v)));
const rowsHeight = (rows: number, perRow: number, extra: number) => clamp(extra + perRow * rows, 300, 780);

export const text = { color: INK, fontFamily: FONT, fontSize: 22 };
export const small = { ...text, fontSize: 20 };
export const base = (): EChartsOption => ({ animation: false, backgroundColor: '#FFFFFF', textStyle: text, tooltip: { show: false } });
export const grid = (extra: Record<string, unknown> = {}) => {
  const widenedLeft = typeof extra.left === 'number' ? Math.max(36, extra.left) : 36;
  return {
    right: 40,
    top: 40,
    bottom: 28,
    outerBoundsMode: 'same' as const,
    outerBoundsContain: 'all' as const,
    ...extra,
    left: widenedLeft,
  };
};
export const legend = { top: 0, left: 'center', textStyle: small, itemWidth: 18, itemHeight: 12, itemGap: 20 };
export const valueAxis = (name: string, extra: Record<string, unknown> = {}) => ({
  type: 'value' as const, name, nameTextStyle: { ...small, padding: [0, 0, 4, 0] },
  axisLine: { show: true, lineStyle: { color: AXIS } }, axisTick: { show: true, lineStyle: { color: AXIS } },
  axisLabel: { ...small, formatter: tickLabel }, splitLine: { show: true, lineStyle: { color: GRID, type: 'dashed' as const } }, ...extra,
});
// Sample sizes in labels read "（n = 97）" with an italic n, spaced like every other "n = …" in the report.
const withItalicN = (v: string) => v.replace(/（n = /gu, '（{n|n} = ');
const italicN = { formatter: withItalicN, rich: { n: { ...small, fontStyle: 'italic' as const } } };
export const categoryAxis = (labels: string[], horizontal: boolean, maxHorizontalPx = 320) => {
  const slotPx = horizontal ? maxHorizontalPx : Math.max(76, Math.floor(760 / Math.max(1, labels.length)));
  // Enforce natural two-line wrapping whenever a label exceeds 10 CJK characters (20 units),
  // while keeping axisLabel.width wide enough that ECharts never re-breaks or clips our natural wrap.
  const maxUnits = horizontal
    ? Math.min(20, Math.max(12, Math.floor(slotPx / 13)))
    : Math.min(20, Math.max(10, Math.floor(slotPx / 11)));
  const renderBoxWidth = horizontal ? Math.max(slotPx + 72, 360) : Math.max(slotPx + 44, 260);
  return {
    type: 'category' as const,
    data: labels,
    axisLine: { show: true, onZero: false, lineStyle: { color: AXIS } },
    axisTick: { show: false },
    axisLabel: {
      ...small,
      lineHeight: 24,
      margin: horizontal ? 14 : 12,
      interval: 0,
      formatter: (v: string) => withItalicN(wrapLabel(v, maxUnits)),
      rich: italicN.rich,
      width: renderBoxWidth,
    },
    ...(horizontal ? { inverse: true } : {}),
  };
};
// Horizontal value axes carry their title underneath, clear of the value labels at the bar ends.
export const lowerTitle = { nameLocation: 'middle' as const, nameGap: 36 };
type Label = { value: unknown };

/** One series of bars in the accent; long or many labels lie horizontally so they stay readable. */
function bars(labels: string[], values: number[], header: string, ink: FigureInkInput): FigurePlan {
  const accent = inkPrimary(ink);
  const hasFullPalette = typeof ink !== 'string';
  const trackBg = hasFullPalette
    ? ('tintBg' in ink && ink.tintBg ? (parseColorToUpperHex(ink.tintBg) ?? mix(accent, '#FFFFFF', 0.93)) : mix(accent, '#FFFFFF', 0.93))
    : undefined;
  const meanGuideStroke = hasFullPalette ? mix(inkSecondary(ink), AXIS, 0.32) : AXIS;
  const percent = isPercent(header), integer = values.every(Number.isInteger);
  const horizontal = labels.length > 7 || Math.max(...labels.map(width)) > 12 || (percent && labels.length >= 4);
  const hasWrappedLabels = labels.some(l => width(l) > 20 || l.includes('\n'));
  const finite = values.filter(Number.isFinite);
  const avg = finite.length ? finite.reduce((s, v) => s + v, 0) / finite.length : 0;
  const maxVal = finite.length ? Math.max(0, ...finite) : 0, minVal = finite.length ? Math.min(0, ...finite) : 0;
  const hasSpread = finite.length >= 3 && Math.max(...finite) > Math.min(...finite);
  const radius = horizontal ? [6, 6, 6, 6] : [5, 5, 0, 0];
  const xHeadroom = horizontal && minVal >= 0 && maxVal > 0 ? { min: 0, max: niceUpperBound(maxVal * 1.18, 6) } : {};
  const series: SeriesOption[] = [{
    type: 'bar', data: values, barMaxWidth: horizontal ? 26 : 60, barCategoryGap: horizontal ? '42%' : '38%',
    showBackground: true,
    backgroundStyle: { color: trackBg ?? (horizontal ? '#EAEFF5' : '#F1F5F9'), borderRadius: radius },
    itemStyle: { color: accent, borderRadius: radius },
    label: { show: true, position: horizontal ? 'right' : 'top', distance: horizontal ? 8 : 5, ...small, formatter: (p: Label) => format(Number(p.value), percent, integer) },
  }];
  if (hasSpread) {
    const avgLabel = `均值 ${format(avg, percent, integer)}`;
    series.push({
      type: 'custom', clip: false, silent: true, z: 4, data: [[avg]],
      renderItem: (params, api) => {
        const area = (params as unknown as { coordSys: { x: number; y: number; width: number; height: number } }).coordSys;
        if (horizontal) {
          const px = api.coord([avg, 0])[0];
          return {
            type: 'group',
            children: [
              { type: 'line', shape: { x1: px, y1: area.y, x2: px, y2: area.y + area.height }, style: { stroke: meanGuideStroke, lineWidth: 1.5, lineDash: [5, 4], opacity: 0.78 } },
              { type: 'text', x: px, y: area.y - 8, style: { text: avgLabel, fill: meanGuideStroke, stroke: '#FFFFFF', lineWidth: 3, fontSize: 17, fontFamily: FONT, align: 'center', verticalAlign: 'bottom' } },
            ],
          } as unknown as ReturnType<NonNullable<CustomSeriesOption['renderItem']>>;
        }
        const py = api.coord([0, avg])[1];
        return {
          type: 'group',
          children: [
            { type: 'line', shape: { x1: area.x, y1: py, x2: area.x + area.width, y2: py }, style: { stroke: meanGuideStroke, lineWidth: 1.5, lineDash: [5, 4], opacity: 0.78 } },
            { type: 'text', x: area.x + area.width, y: py - 6, style: { text: avgLabel, fill: meanGuideStroke, stroke: '#FFFFFF', lineWidth: 3, fontSize: 17, fontFamily: FONT, align: 'right', verticalAlign: 'bottom' } },
          ],
        } as unknown as ReturnType<NonNullable<CustomSeriesOption['renderItem']>>;
      },
    });
  }
  return horizontal
    ? { kind: 'barsHorizontal', height: rowsHeight(labels.length, hasWrappedLabels ? 56 : 46, 126), option: { ...base(), grid: grid({ top: hasSpread ? 54 : 40, right: 48 }), xAxis: valueAxis(axisName(header), { ...lowerTitle, ...xHeadroom }), yAxis: categoryAxis(labels, true, 320), series } }
    : { kind: 'bars', height: hasWrappedLabels ? 484 : 460, option: { ...base(), grid: grid({ top: 56, right: 40, bottom: hasWrappedLabels ? 36 : 28 }), xAxis: categoryAxis(labels, false), yAxis: valueAxis(axisName(header)), series } };
}

/** A composition of two to four answers: a ring in shades of the accent, with the sample size at its centre. */
function ring(labels: string[], values: number[], shares: number[], total: number, ordinal: boolean, ink: FigureInkInput): FigurePlan {
  const longLabels = Math.max(0, ...labels.map(width)) > 28;
  const height = longLabels ? 440 : 430, colors = categoryColors(ink, labels.length, ordinal);
  const formatCount = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
  return { kind: 'ring', height, option: {
    ...base(), color: colors,
    series: [{
      type: 'pie', radius: longLabels ? ['36%', '58%'] : ['40%', '64%'], center: ['50%', '52%'], startAngle: 90, avoidLabelOverlap: true,
      itemStyle: { borderColor: '#FFFFFF', borderWidth: 3, borderRadius: 4 },
      label: {
        show: true, ...small, lineHeight: 26, overflow: 'break', width: 236,
        formatter: (p: { dataIndex: number }) => `${wrapLabel(labels[p.dataIndex], 22)}\n${shares[p.dataIndex].toFixed(1)}% (${formatCount(values[p.dataIndex])})`,
      },
      labelLine: { show: true, length: longLabels ? 14 : 18, length2: longLabels ? 18 : 24, lineStyle: { color: AXIS } },
      data: labels.map((name, i) => ({ name, value: values[i] })),
    }],
    graphic: [{ type: 'text', x: FIGURE_WIDTH / 2, y: height * 0.52, style: { text: `{n|n} = ${total}`, rich: { n: { fill: INK, fontSize: 24, fontFamily: FONT, fontStyle: 'italic' } }, fill: INK, fontSize: 24, fontFamily: FONT, align: 'center', verticalAlign: 'middle' } }],
  } };
}

function frequency(r: ResultSnapshot, column: number, ink: FigureInkInput): FigurePlan {
  const hasCounts = r.rows.every(row => numeric(row[1]) !== null);
  const readColumn = column === 2 && hasCounts ? 1 : column;
  const at = new Map(r.rows.map(row => [String(row[0]), numeric(row[readColumn])!]));
  const shareAt = column === 2 && hasCounts ? new Map(r.rows.map(row => [String(row[0]), numeric(row[2])])) : null;
  const order = at.size === r.rows.length ? categoryOrder([...at.keys()]) : { labels: r.rows.map(row => String(row[0])), ordinal: false };
  const values = order.labels.map(label => at.get(label)!), sum = values.reduce((a, b) => a + b, 0);
  const counts = r.rows.reduce((a, row) => a + (numeric(row[1]) ?? 0), 0);
  if (order.labels.length >= 2 && order.labels.length <= 3 && (column === 1 || column === 2) && sum > 0 && values.every(v => v >= 0)) {
    const shares = order.labels.map((label, i) => shareAt?.get(label) ?? (values[i] / sum * 100));
    return ring(order.labels, values.map(v => Math.round(v)), shares, Math.round(counts), order.ordinal, ink);
  }
  const barValues = column === 2 && hasCounts ? order.labels.map((label, i) => shareAt?.get(label) ?? values[i]) : values;
  return bars(order.labels, barValues, r.headers[column], ink);
}

type Cells = { rows: string[]; cols: string[]; colsOrdinal: boolean; at: Map<string, (string | number | null)[]>; rowTotals: number[] };
function crosstabCells(r: ResultSnapshot): Cells | null {
  const { rows, cols, colsOrdinal } = crosstabOrder(r);
  if (rows.length * cols.length !== r.rows.length || r.rows.length > 120) return null;
  const at = new Map(r.rows.map(row => [`${row[0]}\u0000${row[1]}`, row]));
  if (r.rows.some(row => numeric(row[2]) === null || numeric(row[3]) === null)) return null;
  const rowTotals = rows.map(row => cols.reduce((s, c) => s + (numeric(at.get(`${row}\u0000${c}`)![2]) ?? 0), 0));
  return { rows, cols, colsOrdinal, at, rowTotals };
}
const cell = (c: Cells, row: string, col: string, index: number) => numeric(c.at.get(`${row}\u0000${col}`)![index])!;
const withN = (c: Cells) => c.rows.map((row, i) => `${row}（n = ${c.rowTotals[i]}）`);

/** Row shares as 100 % stacked bars: each group's answers side by side, read against the same 0–100 scale. */
function stacked(c: Cells, ink: FigureInkInput): FigurePlan {
  const colors = categoryColors(ink, c.cols.length, c.colsOrdinal);
  const rowLabels = withN(c);
  const maxLines = Math.max(1, ...rowLabels.map(l => wrapLabel(l, 20).split('\n').length));
  const legendUnits = c.cols.reduce((s, col) => s + width(col) + 5, 0);
  const topPad = legendUnits > 72 ? 92 : 64;
  return { kind: 'stacked', height: rowsHeight(c.rows.length, maxLines > 1 ? 82 : 64, 150 + (topPad - 64)), option: {
    ...base(), color: colors, legend,
    grid: grid({ top: topPad, right: 32 }),
    xAxis: valueAxis('行内占比（%）', { ...lowerTitle, max: 100, interval: 20 }),
    yAxis: categoryAxis(rowLabels, true, 280),
    series: c.cols.map((col, j) => ({
      type: 'bar' as const, name: col, stack: 'share', barWidth: '58%', data: c.rows.map(row => cell(c, row, col, 3)),
      itemStyle: { color: colors[j], borderColor: '#FFFFFF', borderWidth: 1 },
      // Shares under 9 % have no room for a label; the table carries every value.
      label: { show: true, position: 'inside' as const, ...small, fontSize: 18, color: onFill(colors[j]), formatter: (p: Label) => Number(p.value) >= 9 ? `${Number(p.value).toFixed(1)}%` : '' },
    })),
  } };
}

/** A wide crosstab as a heat map of row shares on the accent's light-to-deep scale. */
function heatmap(c: Cells, accent: string): FigurePlan {
  const low = mix(accent, '#FFFFFF', 0.9), high = mix(accent, '#000000', 0.15);
  const values = c.rows.flatMap(row => c.cols.map(col => cell(c, row, col, 3))), max = Math.max(1, ...values);
  const shade = (v: number) => mix(low, high, v / max);
  // Column names wrap within their cell instead of slanting; the widest name decides how many lines to allow for.
  const cellWidth = Math.floor(680 / c.cols.length), lines = Math.max(1, ...c.cols.map(col => Math.ceil(width(col) * 9 / Math.max(40, cellWidth))));
  return { kind: 'heatmap', height: rowsHeight(c.rows.length, 52, 120 + 26 * lines), option: {
    ...base(),
    grid: grid({ top: 24, right: 24 }),
    xAxis: { type: 'category', data: c.cols, position: 'top', axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...small, fontSize: 18, interval: 0, overflow: 'breakAll', width: Math.max(40, cellWidth), lineHeight: 24 } },
    yAxis: { type: 'category', data: withN(c), inverse: true, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...small, ...italicN } },
    visualMap: { show: false, min: 0, max, dimension: 2, inRange: { color: [low, high] } },
    series: [{
      type: 'heatmap', data: c.rows.flatMap((row, i) => c.cols.map((col, j) => [j, i, cell(c, row, col, 3)])),
      itemStyle: { borderColor: '#FFFFFF', borderWidth: 2 },
      label: {
        show: true, ...small, fontSize: 18,
        formatter: (p: { value: unknown }) => { const v = Number((p.value as number[])[2]); return `{${onFill(shade(v)) === INK ? 'ink' : 'paper'}|${v.toFixed(1)}%}`; },
        rich: { ink: { ...small, fontSize: 18, color: INK }, paper: { ...small, fontSize: 18, color: '#FFFFFF' } },
      },
    }],
  } };
}

/** Counts (or expected counts) of a crosstab as grouped bars, one shade per column category. */
function grouped(c: Cells, ink: FigureInkInput, column: number, header: string): FigurePlan {
  const colors = categoryColors(ink, c.cols.length, c.colsOrdinal);
  const integer = c.rows.every(row => c.cols.every(col => Number.isInteger(cell(c, row, col, column))));
  return { kind: 'grouped', height: 480, option: {
    ...base(), color: colors, legend,
    grid: grid({ top: 72 }),
    xAxis: categoryAxis(c.rows, false), yAxis: valueAxis(axisName(header)),
    series: c.cols.map((col, j) => ({
      type: 'bar' as const, name: col, barMaxWidth: 30, data: c.rows.map(row => cell(c, row, col, column)), itemStyle: { color: colors[j] },
      // Whole counts fit above up to 24 bars; decimals (expected counts) only when the bars are few.
      label: { show: c.rows.length * c.cols.length <= (integer ? 24 : 12), position: 'top' as const, ...small, fontSize: 16, formatter: (p: Label) => integer ? format(Number(p.value), false, true) : minus(Number(p.value).toFixed(1)) },
    })),
  } };
}

/** A correlation coefficient on its −1…1 scale: the estimate, its 95 % interval when known, and the zero line. */
function coefficient(r: ResultSnapshot, ink: FigureInkInput): FigurePlan {
  const rank = r.method === 'spearman', get = (label: string) => num(r.metrics.find(m => m.label === label)?.value);
  const value = get(rank ? 'Spearman ρ' : 'Pearson r'), lo = get('95% CI 下限'), hi = get('95% CI 上限');
  if (value === null) throw Error(`“${r.title}”的相关系数不定义，无法作图。`);
  const pointColor = typeof ink !== 'string' && value < 0 ? inkOpposite(ink) : inkPrimary(ink);
  const symbol = rank ? 'ρ' : 'r', interval = lo !== null && hi !== null;
  const marks: CustomSeriesOption = {
    type: 'custom', silent: true, data: [[value, 0]],
    renderItem: (params, api) => {
      const area = (params as unknown as { coordSys: { x: number; y: number; width: number; height: number } }).coordSys;
      const zero = api.coord([0, 0]), point = api.coord([value, 0]), style = { stroke: pointColor, lineWidth: 3 };
      const children: object[] = [{ type: 'line', shape: { x1: zero[0], y1: area.y, x2: zero[0], y2: area.y + area.height }, style: { stroke: AXIS, lineWidth: 1.5, lineDash: [6, 5] } }];
      if (interval) {
        const a = api.coord([lo!, 0]), b = api.coord([hi!, 0]);
        children.push({ type: 'line', shape: { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, style }, { type: 'line', shape: { x1: a[0], y1: a[1] - 10, x2: a[0], y2: a[1] + 10 }, style }, { type: 'line', shape: { x1: b[0], y1: b[1] - 10, x2: b[0], y2: b[1] + 10 }, style });
      }
      children.push({ type: 'circle', shape: { cx: point[0], cy: point[1], r: 9 }, style: { fill: pointColor, stroke: '#FFFFFF', lineWidth: 2 } });
      children.push({ type: 'text', x: point[0], y: point[1] - 24, style: { text: `{i|${symbol}} = ${minus(value.toFixed(3))}`, rich: { i: { fontStyle: 'italic', fontSize: 22, fontFamily: FONT, fill: INK } }, fill: INK, fontSize: 22, fontFamily: FONT, align: 'center', verticalAlign: 'bottom' } });
      if (interval) children.push({ type: 'text', x: point[0], y: point[1] + 24, style: { text: `95% 置信区间 [${minus(lo!.toFixed(3))}, ${minus(hi!.toFixed(3))}]`, fill: INK, fontSize: 18, fontFamily: FONT, align: 'center', verticalAlign: 'top' } });
      return { type: 'group', children } as unknown as ReturnType<NonNullable<CustomSeriesOption['renderItem']>>;
    },
  };
  return { kind: 'coefficient', height: 260, option: {
    ...base(), grid: grid({ top: 24, bottom: 24, left: 48, right: 48 }),
    xAxis: valueAxis(rank ? 'Spearman 秩相关系数' : 'Pearson 相关系数', { ...lowerTitle, min: -1, max: 1, interval: 0.5 }),
    yAxis: { type: 'category', data: [''], axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false } },
    series: [marks],
  } };
}

/** Group means as bars with ±1 sample standard deviation whiskers; group sizes travel with the labels. */
function means(r: ResultSnapshot, column: number, ink: FigureInkInput): FigurePlan {
  const accent = inkPrimary(ink);
  const rows = groupRows(r), labels = rows.map(row => `${row[0]}（n = ${row[1]}）`), values = rows.map(row => numeric(row[column]) ?? 0);
  const plan = bars(labels, values, r.headers[column], ink);
  const sd = column === 2 ? rows.map(row => numeric(row[3])) : null;
  if (!sd || sd.some(v => v === null)) return plan;
  const horizontal = plan.kind === 'barsHorizontal', cap = 10;
  const whiskers: CustomSeriesOption = {
    type: 'custom', name: '±1 标准差', silent: true, z: 3,
    data: values.map((v, i) => [i, v - sd[i]!, v + sd[i]!]),
    renderItem: (_params, api) => {
      const at = (value: number) => api.coord(horizontal ? [value, api.value(0)] : [api.value(0), value]);
      const low = at(Number(api.value(1))), high = at(Number(api.value(2)));
      const tick = (p: number[]) => horizontal ? { x1: p[0], y1: p[1] - cap, x2: p[0], y2: p[1] + cap } : { x1: p[0] - cap, y1: p[1], x2: p[0] + cap, y2: p[1] };
      const style = { stroke: AXIS, lineWidth: 2 };
      return { type: 'group', children: [
        { type: 'line', shape: { x1: low[0], y1: low[1], x2: high[0], y2: high[1] }, style },
        { type: 'line', shape: tick(low), style }, { type: 'line', shape: tick(high), style },
      ] };
    },
  };
  const [firstBar] = plan.option.series as SeriesOption[];
  // Whiskers occupy the bar ends, so the mean labels sit inside the bars at their base; omit the overall-avg guide so whiskers stay clear.
  const barSeries = { ...firstBar, label: { ...(firstBar as { label: object }).label, position: horizontal ? 'insideLeft' : 'insideBottom', distance: 12, color: onFill(accent) } } as SeriesOption;
  const maxHigh = Math.max(0, ...values.map((v, i) => v + (sd[i] ?? 0)));
  const minLow = Math.min(0, ...values.map((v, i) => v - (sd[i] ?? 0)));
  const nextOption = horizontal && minLow >= 0 && maxHigh > 0
    ? { ...plan.option, grid: grid({ top: 40, right: 48 }), xAxis: { ...(plan.option.xAxis as object), min: 0, max: niceUpperBound(maxHigh * 1.08, 6) }, series: [barSeries, whiskers] }
    : { ...plan.option, series: [barSeries, whiskers] };
  return { ...plan, kind: 'means', option: nextOption };
}

/** One numeric variable as a five-number box (whiskers to the minimum and maximum) with the mean marked. */
function box(r: ResultSnapshot, accent: string): FigurePlan | null {
  const get = (label: string) => numeric(r.rows.find(row => row[0] === label)?.[1] ?? null);
  const five = ['最小值', 'Q1', '中位数', 'Q3', '最大值'].map(get), mean = get('均值');
  if (five.some(v => v === null)) return null;
  const [min, q1, median, q3, max] = five as number[];
  const integer = five.every(v => Number.isInteger(v));
  const show = (v: number) => minus(integer && Number.isInteger(v) ? String(v) : v.toFixed(2));
  // Two staggered rows above the box keep neighbouring numbers apart when quartiles lie close together.
  const marks: [string, number, number][] = [['最小值', min, 0], ['下四分位数', q1, 1], ['中位数', median, 0], ['上四分位数', q3, 1], ['最大值', max, 0]];
  const labels: CustomSeriesOption = {
    type: 'custom', silent: true, data: marks.map(([, v], i) => [v, 0, i]),
    renderItem: (_params, api) => {
      const [name, value, row] = marks[Number(api.value(2))], p = api.coord([value, 0]);
      return { type: 'text', x: p[0], y: p[1] - 48 - row * 28, style: { text: `${name} ${show(value)}`, fill: INK, fontSize: 18, fontFamily: FONT, align: 'center', verticalAlign: 'bottom' } };
    },
  };
  const series: SeriesOption[] = [
    { type: 'boxplot', data: [[min, q1, median, q3, max]], boxWidth: [44, 64], itemStyle: { color: mix(accent, '#FFFFFF', 0.82), borderColor: accent, borderWidth: 2 } },
    labels,
  ];
  if (mean !== null) series.push({ type: 'scatter', data: [[mean, 0]], symbol: 'diamond', symbolSize: 16, itemStyle: { color: accent, opacity: 1 }, z: 5,
    label: { show: true, position: 'bottom', distance: 44, ...small, fontSize: 18, opacity: 1, textBorderWidth: 0, formatter: () => `均值 ${show(mean)}` } });
  return { kind: 'box', height: 300, option: {
    ...base(), grid: grid({ top: 24, bottom: 24, left: 40, right: 48 }),
    xAxis: valueAxis(r.variables?.[0] ?? '数值', { ...lowerTitle, scale: true }),
    yAxis: { type: 'category', data: [''], axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false } },
    series,
  } };
}

// ============================================================================
// High-Density Organic Semantic Silhouette Word Cloud Renderer (`wordcloud`)
// ============================================================================

const WORDCLOUD_FONT = 'SimHei, Microsoft YaHei, PingFang SC, SimSun, sans-serif';

function xmlEsc(value: string): string {
  return normalizeAcademicPunctuation(
    value
      .replace(/[\u3010\u3011\u300C\u300D\u300E\u300F{}]/gu, '')
      .replace(/\s*&\s*/gu, '与')
      .replace(/\u2026+|\.{3,}/gu, '')
      .trim(),
  )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointInOrganicSilhouette(kind: OrganicSilhouetteKind, u: number, v: number): boolean {
  if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) return false;

  switch (kind) {
    case 'bowl_steam': {
      // Warm steaming bowl + angled chopsticks:
      // 1) Hemispherical soup/rice bowl body (v in 0.45..0.86) + flared rim + foot base
      const rimBand = v >= 0.43 && v <= 0.50 && Math.abs(u - 0.48) <= 0.40;
      const bowlT = Math.max(0, Math.min(1, (v - 0.48) / 0.37));
      const bowlHalfW = 0.39 * Math.sqrt(Math.max(0, 1 - 0.72 * bowlT * bowlT));
      const bowlBody = v >= 0.48 && v <= 0.85 && Math.abs(u - 0.48) <= bowlHalfW;
      const bowlFoot = v >= 0.83 && v <= 0.92 && Math.abs(u - 0.48) <= 0.19;
      // 2) Angled pair of chopsticks rising from right rim
      const chopstick1 = pointToSegmentDistance(u, v, 0.55, 0.47, 0.91, 0.16) <= 0.036;
      const chopstick2 = pointToSegmentDistance(u, v, 0.61, 0.48, 0.94, 0.25) <= 0.034;
      // 3) Three rising warm steam S-plumes above the bowl
      const steamPlume = (baseU: number, topV: number, phase: number) => {
        if (v < topV || v > 0.44) return false;
        const progress = (0.44 - v) / (0.44 - topV);
        const centerU = baseU + 0.045 * Math.sin(progress * Math.PI * 2 + phase);
        const halfThick = 0.052 + 0.024 * Math.sin(progress * Math.PI);
        return Math.abs(u - centerU) <= halfThick;
      };
      const steam =
        steamPlume(0.27, 0.10, 0.2) ||
        steamPlume(0.45, 0.05, 1.3) ||
        steamPlume(0.63, 0.12, 2.4);
      // Warm mound of rice/food crowning the rim center
      const foodDome = ((u - 0.46) / 0.31) ** 2 + ((v - 0.44) / 0.12) ** 2 <= 1 && v <= 0.48;
      return rimBand || bowlBody || bowlFoot || chopstick1 || chopstick2 || steam || foodDome;
    }

    case 'medical_shield': {
      // Medical heraldic shield + curved stethoscope loop & chestpiece:
      const su = (u - 0.45) / 0.36;
      let inShield = false;
      if (v >= 0.09 && v <= 0.90 && Math.abs(su) <= 1.0) {
        const topArch = 0.14 - 0.05 * Math.cos(su * Math.PI);
        if (v >= topArch) {
          if (v <= 0.46) {
            inShield = Math.abs(su) <= 0.98;
          } else {
            const taper = (v - 0.46) / 0.44;
            const halfW = Math.max(0, 0.98 * (1 - taper ** 1.48));
            inShield = Math.abs(su) <= halfW;
          }
        }
      }
      // Stethoscope tubing sweeping around right side to chestpiece disc
      const tubeArcDist = Math.abs(Math.hypot((u - 0.67) / 0.23, (v - 0.56) / 0.26) - 1);
      const inTube = u >= 0.64 && v >= 0.32 && v <= 0.83 && tubeArcDist <= 0.21;
      const chestpiece = Math.hypot(u - 0.84, v - 0.40) <= 0.095;
      const topCrossCrest = Math.abs(u - 0.45) <= 0.11 && v >= 0.05 && v <= 0.14;
      return inShield || inTube || chestpiece || topCrossCrest;
    }

    case 'runner_arch_bridge': {
      // Jiangnan arched stone bridge + dynamic forward-leaning marathon runner striding across crest:
      const deckTop = 0.54 + 0.17 * ((u - 0.50) / 0.46) ** 2;
      const archVault = 0.72 + 0.22 * ((u - 0.50) / 0.23) ** 2;
      const inBridge =
        u >= 0.04 &&
        u <= 0.96 &&
        v >= deckTop &&
        v <= 0.91 &&
        !(Math.abs(u - 0.50) < 0.22 && v > archVault);
      // Bridge balustrade posts
      const post1 = Math.abs(u - 0.24) <= 0.032 && v >= deckTop - 0.06 && v <= deckTop + 0.02;
      const post2 = Math.abs(u - 0.76) <= 0.032 && v >= deckTop - 0.06 && v <= deckTop + 0.02;

      // Dynamic runner silhouette above bridge crest
      const head = Math.hypot(u - 0.57, v - 0.12) <= 0.068;
      const torso = pointToSegmentDistance(u, v, 0.55, 0.19, 0.48, 0.37) <= 0.078;
      const frontArm =
        pointToSegmentDistance(u, v, 0.54, 0.23, 0.67, 0.28) <= 0.042 ||
        pointToSegmentDistance(u, v, 0.67, 0.28, 0.72, 0.19) <= 0.038;
      const backArm =
        pointToSegmentDistance(u, v, 0.52, 0.23, 0.38, 0.27) <= 0.042 ||
        pointToSegmentDistance(u, v, 0.38, 0.27, 0.33, 0.35) <= 0.038;
      const frontLeg =
        pointToSegmentDistance(u, v, 0.49, 0.37, 0.63, 0.45) <= 0.048 ||
        pointToSegmentDistance(u, v, 0.63, 0.45, 0.68, 0.56) <= 0.044;
      const backLeg =
        pointToSegmentDistance(u, v, 0.47, 0.37, 0.35, 0.47) <= 0.048 ||
        pointToSegmentDistance(u, v, 0.35, 0.47, 0.26, 0.53) <= 0.042;
      // Flowing marathon finish ribbon / wind trail
      const ribbon =
        pointToSegmentDistance(u, v, 0.44, 0.28, 0.21, 0.33) <= 0.042 ||
        pointToSegmentDistance(u, v, 0.60, 0.35, 0.80, 0.40) <= 0.040;

      return (
        inBridge ||
        post1 ||
        post2 ||
        head ||
        torso ||
        frontArm ||
        backArm ||
        frontLeg ||
        backLeg ||
        ribbon
      );
    }

    case 'scholar_ai_bulb': {
      // Mortarboard cap + luminous wisdom bulb silhouette
      const capDiamond = Math.abs(u - 0.50) / 0.40 + Math.abs(v - 0.17) / 0.11 <= 1;
      const tassel = pointToSegmentDistance(u, v, 0.83, 0.18, 0.86, 0.36) <= 0.032;
      const bulbGlobe = ((u - 0.50) / 0.33) ** 2 + ((v - 0.49) / 0.27) ** 2 <= 1;
      const bulbNeck = v >= 0.70 && v <= 0.86 && Math.abs(u - 0.50) <= 0.19;
      const bulbBase = v >= 0.85 && v <= 0.93 && Math.abs(u - 0.50) <= 0.13;
      return capDiamond || tassel || bulbGlobe || bulbNeck || bulbBase;
    }

    case 'eco_leaf_canopy': {
      // Diagonal botanical leaf + petiole stem
      const dx = u - 0.48;
      const dy = v - 0.48;
      const rotU = dx * 0.78 - dy * 0.62;
      const rotV = dx * 0.62 + dy * 0.78;
      const leafBody =
        Math.abs(rotV) <= 0.38 &&
        Math.abs(rotU) <= 0.33 * Math.cos((rotV / 0.40) * (Math.PI / 2)) * (1 + 0.15 * Math.sin(rotV * 9));
      const stem = pointToSegmentDistance(u, v, 0.25, 0.75, 0.11, 0.90) <= 0.036;
      const sideBud = ((u - 0.72) / 0.16) ** 2 + ((v - 0.70) / 0.10) ** 2 <= 1;
      return leafBody || stem || sideBud;
    }

    case 'governance_seal_shield': {
      const su = (u - 0.50) / 0.39;
      if (v < 0.08 || v > 0.92 || Math.abs(su) > 1) return false;
      const dome = v <= 0.44 ? Math.abs(su) <= Math.sqrt(Math.max(0, 1 - ((0.44 - v) / 0.38) ** 2 * 0.35)) : false;
      const lower = v > 0.44 ? Math.abs(su) <= Math.max(0, 1 - ((v - 0.44) / 0.48) ** 1.55) : false;
      return dome || lower;
    }

    case 'guochao_pavilion_crown': {
      // Upturned traditional flying eaves + palace hall silhouette
      const roofPeak = 0.10 + 0.24 * Math.abs(u - 0.50) * 1.6 - 0.07 * Math.max(0, Math.abs(u - 0.50) - 0.26) * 3.2;
      const inRoof = Math.abs(u - 0.50) <= 0.45 && v >= roofPeak && v <= 0.42;
      const inHall = Math.abs(u - 0.50) <= 0.34 && v >= 0.40 && v <= 0.80;
      const terrace = Math.abs(u - 0.50) <= 0.43 && v >= 0.78 && v <= 0.91;
      return inRoof || inHall || terrace;
    }

    case 'retail_bag_tag':
    default: {
      // Structured tote bag with arched top handle
      const handleDist = Math.hypot((u - 0.50) / 0.17, (v - 0.24) / 0.16);
      const handle = v <= 0.28 && handleDist >= 0.62 && handleDist <= 1.05;
      const t = Math.max(0, Math.min(1, (v - 0.26) / 0.65));
      const bagHalfW = 0.33 + 0.07 * t;
      const bagBody = v >= 0.26 && v <= 0.91 && Math.abs(u - 0.50) <= bagHalfW;
      return handle || bagBody;
    }
  }
}

/**
 * Automatically selects a high-recognizability organic silhouette mask from the word-cloud snapshot's
 * research title and top weighted terms (`碗筷暖烟` / `医疗盾牌听诊轮廓` / `奔跑拱桥剪影`, etc.).
 */
export function inferOrganicWordCloudSilhouette(
  r: Pick<ResultSnapshot, 'title' | 'rows'> & Partial<Pick<ResultSnapshot, 'sourceName' | 'variables'>>,
): OrganicSilhouetteKind {
  const topTerms = r.rows
    .slice(0, 32)
    .map(row => String(row[0] ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const corpus = `${r.title} ${r.sourceName ?? ''} ${(r.variables ?? []).join(' ')} ${topTerms}`;

  const rules: ReadonlyArray<{ kind: OrganicSilhouetteKind; titleRe: RegExp; termRe: RegExp; weight: number }> = [
    {
      kind: 'bowl_steam',
      titleRe: /助餐|食堂|热饭|餐饮|美食|膳食|菜品|外卖|茶饮|咖啡|火锅|夜宵|小龙虾|预制菜|浪费|档口|碗/iu,
      termRe: /助餐|食堂|热饭|送餐|菜品|低盐|低糖|软烂|膳食|口味|明厨亮灶|食安|就餐|用餐|食材|出餐/gu,
      weight: 1.3,
    },
    {
      kind: 'medical_shield',
      titleRe: /问诊|健康咨询|医疗|健康|医院|临床|慢病|医养|护理|康养|体检|药|患者|医生|卫生|睡眠|心理|诊断|转诊/iu,
      termRe: /问诊|健康|医疗|临床|指南|转诊|体检|检验单|慢病|幻觉|循证|三甲|医生|症状|隐私脱敏|急危重症/gu,
      weight: 1.28,
    },
    {
      kind: 'runner_arch_bridge',
      titleRe: /马拉松|奔跑|路跑|跑者|赛事|半马|全马|体育|运动|健身|文旅|旅游|景区|古镇|苏杭|苏州|江南|夜游|重游/iu,
      termRe: /马拉松|跑者|完赛|号码布|领物|接驳|延迟退房|过夜|伴游|景区|文旅|非遗|赛道|参赛|夜游|停留/gu,
      weight: 1.28,
    },
    {
      kind: 'eco_leaf_canopy',
      titleRe: /绿色|生态|低碳|环保|双碳|新能源|光伏|乡村|农业|茶园|林下|有机|无废|节能/iu,
      termRe: /绿色|生态|低碳|碳中和|节能|减排|有机|环保|可持续|茶园|乡村/gu,
      weight: 1.18,
    },
    {
      kind: 'guochao_pavilion_crown',
      titleRe: /国潮|文创|博物馆|汉服|戏曲|影视|动漫|游戏|潮玩|盲盒|谷子|皮影/iu,
      termRe: /国潮|文创|博物馆|汉服|戏曲|潮玩|盲盒|非遗技艺|票房/gu,
      weight: 1.15,
    },
    {
      kind: 'scholar_ai_bulb',
      titleRe: /高校|大学生|校园|研学|课堂|课程|教育|学习|考研|学术|人工智能|\bAI\b|数字素养/iu,
      termRe: /高校|大学生|课堂|学习|课程|研学|认知|算法|智能辅助/gu,
      weight: 1.1,
    },
    {
      kind: 'governance_seal_shield',
      titleRe: /治理|政策|监管|合规|防诈|反诈|法治|维权|政务|公共服务|垃圾分类/iu,
      termRe: /治理|监管|合规|防诈|反诈|政策|制度|保障|核验/gu,
      weight: 1.08,
    },
  ];

  let bestKind: OrganicSilhouetteKind = 'retail_bag_tag';
  let bestScore = 0;

  for (const rule of rules) {
    let s = 0;
    if (rule.titleRe.test(r.title)) s += 28 * rule.weight;
    const hits = corpus.match(rule.termRe);
    if (hits) s += hits.length * 6 * rule.weight;
    if (s > bestScore) {
      bestScore = s;
      bestKind = rule.kind;
    }
  }
  return bestKind;
}

type PackedCloudWord = {
  label: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: number;
  rotateDeg: 0 | -90;
  color: string;
  opacity: number;
  tier: number;
};

function packOrganicSilhouetteWords(params: {
  words: ReadonlyArray<{ label: string; weight: number }>;
  silhouette: OrganicSilhouetteKind;
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  palette: readonly string[];
  targetTotalWords: number;
  maxFont: number;
  minFont: number;
}): PackedCloudWord[] {
  const { words, silhouette, boxX, boxY, boxW, boxH, palette, targetTotalWords, maxFont, minFont } = params;
  const cellPx = 2;
  const gw = Math.max(32, Math.floor(boxW / cellPx));
  const gh = Math.max(32, Math.floor(boxH / cellPx));
  const mask = new Uint8Array(gw * gh);
  const dist = new Int16Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    const v = (gy + 0.5) / gh;
    for (let gx = 0; gx < gw; gx++) {
      const u = (gx + 0.5) / gw;
      const idx = gy * gw + gx;
      if (pointInOrganicSilhouette(silhouette, u, v)) {
        mask[idx] = 1;
        dist[idx] = 999;
      }
    }
  }

  // Two-pass Chamfer Manhattan distance transform to locate interior cores vs crisp silhouette edges
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const idx = gy * gw + gx;
      if (!mask[idx]) continue;
      let d = gy === 0 || gx === 0 || gy === gh - 1 || gx === gw - 1 ? 1 : dist[idx];
      if (gy > 0) d = Math.min(d, dist[(gy - 1) * gw + gx] + 1);
      if (gx > 0) d = Math.min(d, dist[gy * gw + (gx - 1)] + 1);
      dist[idx] = d;
    }
  }
  for (let gy = gh - 1; gy >= 0; gy--) {
    for (let gx = gw - 1; gx >= 0; gx--) {
      const idx = gy * gw + gx;
      if (!mask[idx]) continue;
      let d = dist[idx];
      if (gy + 1 < gh) d = Math.min(d, dist[(gy + 1) * gw + gx] + 1);
      if (gx + 1 < gw) d = Math.min(d, dist[gy * gw + (gx + 1)] + 1);
      dist[idx] = d;
    }
  }

  const occupied = new Uint8Array(gw * gh);
  const coreOrder: number[] = [];
  const edgeOrder: number[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    coreOrder.push(i);
    edgeOrder.push(i);
  }
  // Core order: deepest interior first (anchors Tier-1 headline words solidly inside the silhouette center)
  coreOrder.sort((a, b) => dist[b] - dist[a] || a - b);
  // Deterministic golden-ratio stride permutation for balanced multi-lobe coverage (steam, chopsticks, limbs, arch)
  const spreadOrder: number[] = [];
  if (edgeOrder.length > 0) {
    const step = 97; // coprime-like jump supplemented by visited check
    const seen = new Uint8Array(edgeOrder.length);
    let cursor = 0;
    for (let k = 0; k < edgeOrder.length; k++) {
      while (seen[cursor]) cursor = (cursor + 1) % edgeOrder.length;
      seen[cursor] = 1;
      spreadOrder.push(edgeOrder[cursor]);
      cursor = (cursor + step) % edgeOrder.length;
    }
  }

  const measureGlyphBox = (label: string, fs: number, rot: 0 | -90) => {
    const textW = [...label].reduce((s, ch) => s + (ch.charCodeAt(0) > 127 ? fs * 0.98 : fs * 0.56), 0) + 2;
    const textH = fs * 1.04;
    return rot === 0 ? { w: textW, h: textH } : { w: textH, h: textW };
  };

  const canPlaceAt = (cxCell: number, cyCell: number, wCells: number, hCells: number, allowSlightBleed: boolean): boolean => {
    const x0 = cxCell - (wCells >> 1);
    const y0 = cyCell - (hCells >> 1);
    const x1 = x0 + wCells;
    const y1 = y0 + hCells;
    if (x0 < 1 || y0 < 1 || x1 >= gw - 1 || y1 >= gh - 1) return false;

    // Check 4 corners + midpoint inside silhouette first for O(1) fast rejection
    const midY = (y0 + y1) >> 1;
    const midX = (x0 + x1) >> 1;
    if (!mask[midY * gw + midX]) return false;
    if (!allowSlightBleed) {
      if (
        !mask[y0 * gw + x0] ||
        !mask[y0 * gw + (x1 - 1)] ||
        !mask[(y1 - 1) * gw + x0] ||
        !mask[(y1 - 1) * gw + (x1 - 1)]
      ) {
        return false;
      }
    }

    let outsideCount = 0;
    const maxOutside = allowSlightBleed ? Math.max(2, Math.floor(wCells * hCells * 0.14)) : 0;
    for (let r = y0; r < y1; r++) {
      const rowBase = r * gw;
      for (let c = x0; c < x1; c++) {
        if (occupied[rowBase + c]) return false;
        if (!mask[rowBase + c]) {
          outsideCount++;
          if (outsideCount > maxOutside) return false;
        }
      }
    }
    return true;
  };

  const markOccupied = (cxCell: number, cyCell: number, wCells: number, hCells: number, padCells: number) => {
    const x0 = Math.max(0, cxCell - (wCells >> 1) - padCells);
    const y0 = Math.max(0, cyCell - (hCells >> 1) - padCells);
    const x1 = Math.min(gw, cxCell - (wCells >> 1) + wCells + padCells);
    const y1 = Math.min(gh, cyCell - (hCells >> 1) + hCells + padCells);
    for (let r = y0; r < y1; r++) {
      const rowBase = r * gw;
      for (let c = x0; c < x1; c++) {
        occupied[rowBase + c] = 1;
      }
    }
  };

  const wMax = Math.max(...words.map(w => w.weight), 1);
  const wMin = Math.min(...words.map(w => w.weight), wMax);
  const placed: PackedCloudWord[] = [];

  // Pass 1: Place 100% of unique empirical words with steep 5-tier font hierarchy
  for (let idx = 0; idx < words.length; idx++) {
    const item = words[idx];
    const norm = wMax > wMin ? (item.weight - wMin) / (wMax - wMin) : Math.max(0, 1 - idx / Math.max(1, words.length));
    const rankDecay = Math.pow(Math.max(0, 1 - idx / Math.max(12, words.length * 1.05)), 1.45);
    const blended = 0.58 * Math.pow(norm, 1.25) + 0.42 * rankDecay;
    const baseFs =
      idx === 0
        ? maxFont
        : idx === 1
          ? maxFont * 0.84
          : idx === 2
            ? maxFont * 0.74
            : minFont + (maxFont * 0.66 - minFont) * blended;

    const preferVert = idx >= 5 && item.label.length <= 5 && idx % 6 === 1;
    const orientations: ReadonlyArray<0 | -90> = preferVert ? [-90, 0] : [0, -90];
    const scaleMultipliers = [1, 0.84, 0.70, 0.58, 0.48, 0.40];
    const candidatePool = idx < 6 ? coreOrder : spreadOrder;
    const startOffset = idx < 6 ? 0 : (idx * 37) % Math.max(1, candidatePool.length);

    let success = false;
    for (const mult of scaleMultipliers) {
      if (success) break;
      const fs = Math.max(9.5, Number((baseFs * mult).toFixed(1)));
      for (const rot of orientations) {
        if (idx < 3 && rot !== 0 && mult > 0.6) continue;
        const box = measureGlyphBox(item.label, fs, rot);
        const wCells = Math.max(2, Math.ceil(box.w / cellPx));
        const hCells = Math.max(2, Math.ceil(box.h / cellPx));
        const allowBleed = mult <= 0.5;
        for (let stepIdx = 0; stepIdx < candidatePool.length; stepIdx += idx < 10 ? 1 : 2) {
          const cellIndex = candidatePool[(startOffset + stepIdx) % candidatePool.length];
          if (occupied[cellIndex]) continue;
          const cxCell = cellIndex % gw;
          const cyCell = Math.floor(cellIndex / gw);
          if (canPlaceAt(cxCell, cyCell, wCells, hCells, allowBleed)) {
            markOccupied(cxCell, cyCell, wCells, hCells, fs >= 24 ? 1 : 0);
            const tier = idx < 3 ? 1 : idx < 9 ? 2 : idx < 20 ? 3 : 4;
            placed.push({
              label: item.label,
              x: boxX + (cxCell + 0.5) * cellPx,
              y: boxY + (cyCell + 0.5) * cellPx,
              fontSize: fs,
              fontWeight: tier === 1 ? 800 : tier <= 3 ? 700 : 600,
              rotateDeg: rot,
              color: palette[idx % palette.length],
              opacity: tier === 1 ? 1 : tier === 2 ? 0.96 : 0.91,
              tier,
            });
            success = true;
            break;
          }
        }
        if (success) break;
      }
    }
  }

  // Pass 2: High-density silhouette contour micro-fill (mirroring `wordcloud(..., repeat=True, contour_width=0)`)
  // Prioritizes unfilled boundary/lobe cells so bowl steam, chopsticks, stethoscope, runner & arch bridge pop crisply!
  const shortWords = words.filter(w => w.label.length <= 6);
  const echoPool = shortWords.length >= 4 ? shortWords : words;
  const contourFirstOrder = [...spreadOrder].sort((a, b) => {
    const da = dist[a] <= 6 ? 0 : 1;
    const db = dist[b] <= 6 ? 0 : 1;
    return da - db;
  });

  const microSizes = [13.5, 11.5, 9.8];
  let echoCursor = 0;
  for (const fs of microSizes) {
    if (placed.length >= targetTotalWords) break;
    for (let k = 0; k < contourFirstOrder.length && placed.length < targetTotalWords; k++) {
      const cellIndex = contourFirstOrder[k];
      if (occupied[cellIndex]) continue;
      const cxCell = cellIndex % gw;
      const cyCell = Math.floor(cellIndex / gw);
      const echo = echoPool[echoCursor % echoPool.length];
      echoCursor++;
      const tryRot: ReadonlyArray<0 | -90> = echoCursor % 5 === 0 ? [-90, 0] : [0, -90];
      for (const rot of tryRot) {
        const box = measureGlyphBox(echo.label, fs, rot);
        const wCells = Math.max(2, Math.ceil(box.w / cellPx));
        const hCells = Math.max(2, Math.ceil(box.h / cellPx));
        if (canPlaceAt(cxCell, cyCell, wCells, hCells, false)) {
          markOccupied(cxCell, cyCell, wCells, hCells, 0);
          placed.push({
            label: echo.label,
            x: boxX + (cxCell + 0.5) * cellPx,
            y: boxY + (cyCell + 0.5) * cellPx,
            fontSize: fs,
            fontWeight: 600,
            rotateDeg: rot,
            color: palette[(placed.length + 1) % palette.length],
            opacity: fs >= 12 ? 0.86 : 0.78,
            tier: 5,
          });
          break;
        }
      }
    }
  }

  return placed;
}

/**
 * Renders a pure-white, borderless, high-density organic semantic silhouette word cloud SVG
 * (`FIGURE_WIDTH = 960`), automatically supporting paired Top-12 horizontal bar layout when
 * `并排词频条形联排 === 1` (`pairedWordCloud: true`).
 */
export function renderTopicSilhouetteWordCloudSVG(r: ResultSnapshot, ink: FigureInkInput): string {
  const primary = inkPrimary(ink);
  const secondary = typeof ink === 'string' ? mix(primary, '#1E3A8A', 0.38) : inkSecondary(ink);
  const opposite = inkOpposite(ink);
  const hasFullPalette = typeof ink !== 'string';
  const palette = [
    primary,
    mix(primary, '#0F172A', 0.30),
    secondary,
    opposite,
    mix(primary, secondary, 0.48),
    hasFullPalette ? mix(secondary, opposite, 0.45) : mix(opposite, '#1E293B', 0.28),
  ];

  const deduped = new Map<string, { label: string; weight: number }>();
  for (const row of r.rows) {
    const label = String(row[0] ?? '').trim();
    if (!label) continue;
    const norm = label.replace(/\s+/gu, '').toLowerCase();
    const w = typeof row[1] === 'number' && Number.isFinite(row[1]) ? Math.max(1, row[1]) : Number(row[1]) || 10;
    const prev = deduped.get(norm);
    if (!prev || w > prev.weight) {
      deduped.set(norm, { label: prev?.label ?? label, weight: w });
    }
  }
  const sortedWords = [...deduped.values()].sort((a, b) => b.weight - a.weight).slice(0, 80);
  if (!sortedWords.length) {
    sortedWords.push(
      { label: '核心调查构念', weight: 36 },
      { label: '服务感知质量', weight: 28 },
      { label: '持续参与意愿', weight: 24 },
      { label: '分层抽样核验', weight: 18 },
    );
  }

  const silhouette = inferOrganicWordCloudSilhouette(r);
  const isPairedBar =
    r.metrics.some(m => m.label === '并排词频条形联排' && m.value === 1) ||
    r.title.endsWith('词云与高频词分布联排图');

  const svgW = FIGURE_WIDTH;
  const svgH = isPairedBar ? 520 : 540;

  const packed = isPairedBar
    ? packOrganicSilhouetteWords({
        words: sortedWords,
        silhouette,
        boxX: 14,
        boxY: 16,
        boxW: 526,
        boxH: 488,
        palette,
        targetTotalWords: 145,
        maxFont: 42,
        minFont: 11,
      })
    : packOrganicSilhouetteWords({
        words: sortedWords,
        silhouette,
        boxX: 96,
        boxY: 14,
        boxW: 768,
        boxH: 512,
        palette,
        targetTotalWords: 175,
        maxFont: 50,
        minFont: 11.5,
      });

  const cloudTextsSvg = packed
    .map(w => {
      const style = `font-style:normal;font-weight:${w.fontWeight};font-size:${w.fontSize.toFixed(1)}px;font-family:${WORDCLOUD_FONT}`;
      if (w.rotateDeg === -90) {
        return `<text transform="translate(${w.x.toFixed(1)} ${w.y.toFixed(1)}) rotate(-90)" dy="${(w.fontSize * 0.34).toFixed(1)}" text-anchor="middle" fill="${w.color}" fill-opacity="${w.opacity.toFixed(2)}" style="${style}">${xmlEsc(w.label)}</text>`;
      }
      return `<text x="${w.x.toFixed(1)}" y="${(w.y + w.fontSize * 0.34).toFixed(1)}" text-anchor="middle" fill="${w.color}" fill-opacity="${w.opacity.toFixed(2)}" style="${style}">${xmlEsc(w.label)}</text>`;
    })
    .join('');

  if (!isPairedBar) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" aria-label="语义剪影词云：${silhouette}"><rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FFFFFF"/>${cloudTextsSvg}</svg>`;
  }

  // Paired Right Panel: Top-12 high-frequency words horizontal bar chart (x = 562..946)
  const topBars = sortedWords.slice(0, 12);
  const maxBarWVal = Math.max(...topBars.map(t => t.weight), 1);
  const barColors = accentScale(primary, topBars.length);
  const dividerStroke = hasFullPalette
    ? ('ruleLine' in ink && ink.ruleLine ? (parseColorToUpperHex(ink.ruleLine) ?? mix(primary, '#FFFFFF', 0.82)) : mix(primary, '#FFFFFF', 0.82))
    : '#E2E8F0';
  const trackFill = hasFullPalette
    ? ('tintBg' in ink && ink.tintBg ? (parseColorToUpperHex(ink.tintBg) ?? mix(primary, '#FFFFFF', 0.92)) : mix(primary, '#FFFFFF', 0.92))
    : '#EEF2F6';
  const headerFill = hasFullPalette ? primary : AXIS;
  const dividerX = 554;
  const labelRightX = 682;
  const barLeftX = 692;
  const barMaxPx = 198;
  const topY = 44;
  const rowPitch = Math.floor(452 / Math.max(1, topBars.length));

  const rightPanelSvg = [
    `<line x1="${dividerX}" y1="24" x2="${dividerX}" y2="${svgH - 24}" stroke="${dividerStroke}" stroke-width="1.2"/>`,
    `<text x="${barLeftX}" y="26" fill="${headerFill}" style="font-style:normal;font-weight:bold;font-size:15px;font-family:${FONT}">高频词元频次梯度（前 ${topBars.length} 项）</text>`,
    ...topBars.map((item, idx) => {
      const cy = topY + (idx + 0.5) * rowPitch;
      const barW = Math.max(6, Math.round((item.weight / maxBarWVal) * barMaxPx));
      const barH = Math.min(18, Math.max(12, Math.round(rowPitch * 0.50)));
      const fillCol = idx === 0 && hasFullPalette ? primary : idx === 1 && hasFullPalette ? mix(primary, secondary, 0.28) : (barColors[idx] ?? primary);
      const wrapped = wrapLabel(item.label, 14).split('\n');
      const labelEl =
        wrapped.length >= 2
          ? `<text transform="translate(${labelRightX} ${cy.toFixed(1)})" text-anchor="end" fill="${INK}" style="font-style:normal;font-weight:normal;font-size:13.5px;font-family:${FONT}"><tspan x="0" y="-7.5">${xmlEsc(wrapped[0])}</tspan><tspan x="0" y="7.5">${xmlEsc(wrapped.slice(1).join(''))}</tspan></text>`
          : `<text x="${labelRightX}" y="${(cy + 4.8).toFixed(1)}" text-anchor="end" fill="${INK}" style="font-style:normal;font-weight:normal;font-size:14px;font-family:${FONT}">${xmlEsc(item.label)}</text>`;
      const valStr = String(Math.round(item.weight));
      return (
        `${labelEl}` +
        `<rect x="${barLeftX}" y="${(cy - barH / 2).toFixed(1)}" width="${barMaxPx}" height="${barH}" rx="4" fill="${trackFill}"/>` +
        `<rect x="${barLeftX}" y="${(cy - barH / 2).toFixed(1)}" width="${barW}" height="${barH}" rx="4" fill="${fillCol}"/>` +
        `<text x="${barLeftX + barW + 8}" y="${(cy + 4.8).toFixed(1)}" text-anchor="start" fill="${INK}" style="font-style:normal;font-weight:bold;font-size:13.5px;font-family:${FONT}">${valStr}</text>`
      );
    }),
  ].join('');

  // Note: `data-silhouette` is omitted from root attributes because `vector-svg.ts` strict whitelist allows `id`/`aria-label`.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" aria-label="语义剪影词云：${silhouette}"><rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FFFFFF"/>${cloudTextsSvg}${rightPanelSvg}</svg>`;
}

/** The figure for a result and the value column the author picked. */
export function figurePlan(r: ResultSnapshot, column: number, rawInk: FigureInkInput): FigurePlan {
  const accent = inkPrimary(rawInk);
  if (!/^#[0-9A-Fa-f]{6}$/.test(accent)) throw Error('图表颜色无效。');
  const canonicalInk = normalizeFigureInk(rawInk);
  // An advanced method's result carries its own figure (lib/method-figures.ts), whatever column is picked.
  const method = methodFigure(r, canonicalInk);
  if (method) return method;
  if ((r.method === 'revised-ipa' || r.method === 'shapley_derived_ipa') && r.rows.length >= 2) {
    const parseLeadingNum = (cellVal: string | number | null): number | null => {
      if (typeof cellVal === 'number') return Number.isFinite(cellVal) ? cellVal : null;
      if (typeof cellVal !== 'string') return null;
      const m = /^[+-]?\d+(?:\.\d+)?/u.exec(cellVal.trim().replace(/^−/u, '-'));
      return m ? Number(m[0]) : null;
    };
    const perfIdx = r.headers.findIndex((h, idx) => idx >= 1 && /表现|绩效|均值/u.test(h));
    const impIdx = r.headers.findIndex((h, idx) => idx >= 1 && idx !== perfIdx && /重要度占比|重要|Shapley|权重|系数/iu.test(h));
    const cPerf = perfIdx >= 1 ? perfIdx : 1;
    const cImp = impIdx >= 1 ? impIdx : 2;
    const pts = r.rows
      .map(row => ({
        name: String(row[0] ?? ''),
        importance: parseLeadingNum(row[cImp]),
        performance: parseLeadingNum(row[cPerf]),
      }))
      .filter((p): p is { name: string; importance: number; performance: number } => Boolean(p.name) && p.importance !== null && p.performance !== null);
    if (pts.length >= 2) {
      const meanImp = pts.reduce((s, p) => s + p.importance, 0) / pts.length;
      const meanPerf = pts.reduce((s, p) => s + p.performance, 0) / pts.length;
      const axisTitle = r.method === 'shapley_derived_ipa' ? 'Shapley 衍生重要度占比（%）' : '隐性重要性（标准化系数）';
      return ipaPlot(pts, { importance: meanImp, performance: meanPerf }, canonicalInk, axisTitle);
    }
  }
  if ((r.method === 'group-compare' || r.method === 'two_part_hurdle_spend') && r.rows.length >= 3 && r.headers.length >= 3) {
    const extractMeanPrefix = (cellVal: string | number | null): number | null => {
      if (typeof cellVal === 'number') return Number.isFinite(cellVal) ? cellVal : null;
      if (typeof cellVal !== 'string') return null;
      const m = /^[+-]?\d+(?:\.\d+)?/u.exec(cellVal.trim().replace(/^−/u, '-'));
      return m ? Number(m[0]) : null;
    };
    const parsedRows = r.rows
      .map(row => ({
        dim: String(row[0] ?? ''),
        v0: extractMeanPrefix(row[1]),
        v1: extractMeanPrefix(row[2]),
        p: r.method === 'group-compare' && row.length >= 4 ? numeric(row[row.length - 1]) : null,
      }))
      .filter((x): x is { dim: string; v0: number; v1: number; p: number | null } => Boolean(x.dim) && x.v0 !== null && x.v1 !== null && x.v0 >= 0 && x.v1 >= 0);
    if (parsedRows.length >= 3) {
      const parseGroupHdr = (hdr: string) => {
        const nMatch = /n\s*=\s*(\d+)/iu.exec(hdr);
        const label = hdr.replace(/[（(][^）)]*n\s*=[^）)]*[）)]/giu, '').trim() || hdr;
        return { label, n: nMatch ? Number(nMatch[1]) : 0 };
      };
      const isPct = /%|％|占比|比例/u.test(`${r.headers[1]} ${r.headers[2]}`);
      return mirroredGroupComparePlot(
        parsedRows.map(x => x.dim),
        [parseGroupHdr(r.headers[1]), parseGroupHdr(r.headers[2])],
        parsedRows.map(x => [x.v0, x.v1]),
        canonicalInk,
        parsedRows.map(x => x.p),
        isPct,
      );
    }
  }
  const parseScalarCell = (cellVal: string | number | null): number | null => {
    if (typeof cellVal === 'number') return Number.isFinite(cellVal) ? cellVal : null;
    if (typeof cellVal !== 'string') return null;
    const cleaned = cellVal.trim().replace(/^−/u, '-').replace(/%$/u, '');
    return /^[+-]?\d+(?:\.\d+)?$/u.test(cleaned) ? Number(cleaned) : null;
  };
  if (r.method === 'van_westendorp_psm' && r.rows.length >= 4) {
    const priceIdx = r.headers.findIndex((h, i) => i >= 1 && /均衡价格|价格/u.test(h));
    const cPrice = priceIdx >= 1 ? priceIdx : 2;
    const items = r.rows
      .map(row => ({ label: String(row[0] ?? ''), val: parseScalarCell(row[cPrice]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (items.length >= 2) {
      return bars(items.map(x => x.label), items.map(x => x.val), r.headers[cPrice] ?? '均衡价格阈值', rawInk);
    }
  }
  if (r.method === 'subsidy_break_even' && r.rows.length >= 1) {
    const bepIdx = r.headers.findIndex((h, i) => i >= 1 && /盈亏平衡客流|平衡/u.test(h));
    const cBep = bepIdx >= 1 ? bepIdx : 4;
    const items = r.rows
      .map(row => ({ label: String(row[0] ?? ''), val: parseScalarCell(row[cBep]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (items.length >= 1) {
      return bars(items.map(x => x.label), items.map(x => x.val), r.headers[cBep] ?? '盈亏平衡客流（餐/日）', rawInk);
    }
  }
  if (r.method === 'conjoint_wtp' && r.rows.length >= 1) {
    const wtpIdx = r.headers.findIndex((h, i) => i >= 1 && /WTP|支付意愿/iu.test(h));
    const seIdx = r.headers.findIndex((h, i) => i >= 1 && /标准误|\bSE\b/iu.test(h));
    const cWtp = wtpIdx >= 1 ? wtpIdx : 2;
    const cSe = seIdx >= 1 ? seIdx : 3;
    const forestRows = r.rows
      .map(row => {
        const est = parseScalarCell(row[cWtp]);
        const se = parseScalarCell(row[cSe]);
        return est !== null && se !== null && se > 0
          ? { name: String(row[0] ?? ''), estimate: est, low: est - 1.96 * se, high: est + 1.96 * se }
          : null;
      })
      .filter((x): x is { name: string; estimate: number; low: number; high: number } => Boolean(x && x.name));
    if (forestRows.length >= 1) {
      return forestPlot(forestRows, { axis: `${r.headers[cWtp] ?? '边际支付意愿 WTP'}（95% 置信区间）`, reference: 0 }, accent);
    }
    const barItems = r.rows
      .map(row => ({ label: String(row[0] ?? ''), val: parseScalarCell(row[cWtp]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (barItems.length >= 1) {
      return bars(barItems.map(x => x.label), barItems.map(x => x.val), r.headers[cWtp] ?? '边际支付意愿 WTP', rawInk);
    }
  }
  if (r.method === 'qfd_house_of_quality' && r.rows.length >= 2) {
    const relIdx = r.headers.findIndex((h, i) => i >= 1 && /相对重要度|重要度占比/u.test(h));
    const absIdx = r.headers.findIndex((h, i) => i >= 1 && /绝对技术重要度|重要度/u.test(h));
    const cVal = relIdx >= 1 ? relIdx : absIdx >= 1 ? absIdx : 4;
    const items = r.rows
      .map(row => ({ label: String(row[0] ?? ''), val: parseScalarCell(row[cVal]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (items.length >= 2) {
      return bars(items.map(x => x.label), items.map(x => x.val), r.headers[cVal] ?? '工程特性相对重要度占比（%）', rawInk);
    }
  }
  if (r.method === 'kano' && r.rows.length >= 2) {
    const betterIdx = r.headers.findIndex((h, i) => i >= 1 && /Better/iu.test(h));
    const worseIdx = r.headers.findIndex((h, i) => i >= 1 && /Worse/iu.test(h));
    const domIdx = r.headers.findIndex((h, i) => i >= 1 && /主导|属性/u.test(h));
    const cBetter = betterIdx >= 1 ? betterIdx : 3;
    const cWorse = worseIdx >= 1 ? worseIdx : 4;
    const pts = r.rows
      .map(row => {
        const better = numeric(row[cBetter]);
        const worse = numeric(row[cWorse]);
        return better !== null && worse !== null
          ? {
              name: String(row[0] ?? ''),
              better,
              worseAbs: Math.abs(worse),
              dominant: domIdx >= 1 ? String(row[domIdx] ?? '') : '',
            }
          : null;
      })
      .filter((x): x is { name: string; better: number; worseAbs: number; dominant: string } => Boolean(x && x.name));
    if (pts.length >= 2) {
      return kanoQuadrantPlot(pts, canonicalInk);
    }
  }
  if (r.method === 'rdd' || r.method === 'cs-did') {
    const valRe = r.method === 'rdd' ? /τ|跳跃|效应/u : /ATT/iu;
    const valIdx = r.headers.findIndex((h, i) => i >= 1 && valRe.test(h));
    const seIdx = r.headers.findIndex((h, i) => i >= 1 && /\bSE\b|标准误/iu.test(h));
    const cVal = valIdx >= 1 ? valIdx : 2;
    const cSe = seIdx >= 1 ? seIdx : 3;
    const rows = r.rows
      .map(row => {
        const est = numeric(row[cVal]);
        const se = numeric(row[cSe]);
        return est !== null && se !== null && se > 0
          ? { name: String(row[0] ?? ''), estimate: est, low: est - 1.96 * se, high: est + 1.96 * se }
          : null;
      })
      .filter((x): x is { name: string; estimate: number; low: number; high: number } => Boolean(x && x.name));
    if (rows.length >= 1) {
      const axis = r.method === 'rdd'
        ? 'Sharp RDD 断点局部处理效应 τ（95% 置信区间）'
        : "Callaway-Sant'Anna 交错多期处理效应 ATT(g,t)（95% 置信区间）";
      return forestPlot(rows, { axis, reference: 0 }, accent);
    }
  }
  if (r.method === 'psm' && r.rows.length >= 1) {
    const befIdx = r.headers.findIndex((h, i) => i >= 1 && /匹配前/u.test(h));
    const aftIdx = r.headers.findIndex((h, i) => i >= 1 && /匹配后/u.test(h));
    const cBef = befIdx >= 1 ? befIdx : 1;
    const cAft = aftIdx >= 1 ? aftIdx : 2;
    const rows = r.rows
      .map(row => {
        const before = numeric(row[cBef]);
        const after = numeric(row[cAft]);
        return before !== null && after !== null
          ? { name: String(row[0] ?? ''), before, after }
          : null;
      })
      .filter((x): x is { name: string; before: number; after: number } => Boolean(x && x.name));
    if (rows.length >= 1) {
      return psmLovePlot(rows, canonicalInk);
    }
  }
  if (r.method === 'conformal') {
    const validMetrics = r.metrics
      .filter((m): m is { label: string; value: number } => typeof m.value === 'number' && Number.isFinite(m.value));
    if (validMetrics.length >= 1) {
      return conformalCalibrationPlot(validMetrics, canonicalInk);
    }
  }
  if (r.method === 'topsis' && r.rows.length >= 2) {
    const nameIdx = r.headers.findIndex(h => /对象|区域|城市|方案/u.test(h));
    const cName = nameIdx >= 0 ? nameIdx : 1;
    const valIdx = r.headers.findIndex((h, i) => i >= 1 && /贴近度|C_i/iu.test(h));
    const cVal = valIdx >= 1 ? valIdx : Math.min(4, r.headers.length - 1);
    const items = r.rows
      .map(row => ({ label: String(row[cName] ?? ''), val: numeric(row[cVal]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (items.length >= 2) {
      return bars(items.map(x => x.label), items.map(x => x.val), '相对贴近度 C_i', rawInk);
    }
  }
  if (r.method === 'iv' && r.rows.length >= 1) {
    const estIdx = r.headers.findIndex((h, i) => i >= 1 && /点估计|β|效应/u.test(h));
    const seIdx = r.headers.findIndex((h, i) => i >= 1 && /\bSE\b|标准误/iu.test(h));
    const cEst = estIdx >= 1 ? estIdx : 1;
    const cSe = seIdx >= 1 ? seIdx : 2;
    const rows = r.rows
      .map(row => {
        const est = numeric(row[cEst]);
        const se = numeric(row[cSe]);
        return est !== null && se !== null && se > 0
          ? { name: String(row[0] ?? ''), estimate: est, low: est - 1.96 * se, high: est + 1.96 * se }
          : null;
      })
      .filter((x): x is { name: string; estimate: number; low: number; high: number } => Boolean(x && x.name));
    if (rows.length >= 1) {
      return forestPlot(rows, { axis: 'IV-2SLS 局部效应 β 与 OLS 基准对照（95% 置信区间）', reference: 0 }, accent);
    }
  }
  if (r.method === 'ab' && r.rows.length >= 1) {
    const estIdx = r.headers.findIndex((h, i) => i >= 1 && /净提升|Δ|效应/u.test(h));
    const seIdx = r.headers.findIndex((h, i) => i >= 1 && /\bSE\b|标准误/iu.test(h));
    const cEst = estIdx >= 1 ? estIdx : 3;
    const cSe = seIdx >= 1 ? seIdx : 4;
    const rows = r.rows
      .map(row => {
        const est = numeric(row[cEst]);
        const se = numeric(row[cSe]);
        return est !== null && se !== null && se > 0
          ? { name: String(row[0] ?? ''), estimate: est, low: est - 1.96 * se, high: est + 1.96 * se }
          : null;
      })
      .filter((x): x is { name: string; estimate: number; low: number; high: number } => Boolean(x && x.name));
    if (rows.length >= 1) {
      return forestPlot(rows, { axis: '序贯 A/B 实验主指标与护栏净提升 Δ（95% 置信区间）', reference: 0 }, accent);
    }
  }
  if (r.method === 'survival' && r.rows.length >= 2) {
    const rmstIdx = r.headers.findIndex((h, i) => i >= 1 && /RMST|生存期/iu.test(h));
    const cVal = rmstIdx >= 1 ? rmstIdx : Math.min(5, r.headers.length - 1);
    const items = r.rows
      .map(row => ({ label: String(row[cVal] !== null ? (row[0] ?? '') : ''), val: numeric(row[cVal]) }))
      .filter((x): x is { label: string; val: number } => Boolean(x.label) && x.val !== null);
    if (items.length >= 2) {
      return bars(items.map(x => x.label), items.map(x => x.val), '限制平均生存时间 (RMST)', rawInk);
    }
  }
  if (r.method === 'meta' && r.rows.length >= 2) {
    const effIdx = r.headers.findIndex((h, i) => i >= 1 && /效应量|θ/u.test(h));
    const seIdx = r.headers.findIndex((h, i) => i >= 1 && /\bSE\b|标准误/iu.test(h));
    const cEff = effIdx >= 1 ? effIdx : 1;
    const cSe = seIdx >= 1 ? seIdx : 2;
    const rows = r.rows
      .map(row => {
        const est = numeric(row[cEff]);
        const se = numeric(row[cSe]);
        return est !== null && se !== null && se > 0
          ? { name: String(row[0] ?? ''), estimate: est, low: est - 1.96 * se, high: est + 1.96 * se }
          : null;
      })
      .filter((x): x is { name: string; estimate: number; low: number; high: number } => Boolean(x && x.name));
    if (rows.length >= 2) {
      return forestPlot(rows, { axis: '随机效应 Meta 合成森林图 θ_i（95% 置信区间）', reference: 0 }, accent);
    }
  }
  // An advanced result without its own figure (AHP, or one whose figure did not fit) is never drawn as bars of its table.
  if (!canChart(r)) throw Error(`“${r.title}”没有可画的图，请改用表格。`);
  if (column < 1 || column >= r.headers.length) throw Error('请选择有效数值列。');
  if (!r.rows.length) throw Error(`图“${r.title}”没有数据行，请重新计算或改用表格。`);
  if (r.method === 'pearson' || r.method === 'spearman') return coefficient(r, rawInk);
  if (r.method === 'crosstab' && r.headers[2] === '频数') {
    const cells = crosstabCells(r);
    // Counts and expected counts are drawn as they are; the row-share column (and the category column of older
    // blocks, which holds no numbers) shows row shares.
    if (cells && (column === 2 || column === 4)) {
      if (r.rows.some(row => numeric(row[column]) === null)) throw Error('图表所选列含缺失或非数值，请改用表格。');
      return grouped(cells, rawInk, column, r.headers[column]);
    }
    if (cells) return cells.cols.length > 6 ? heatmap(cells, accent) : stacked(cells, rawInk);
  }
  if (r.method === 'numeric') { const plan = box(r, accent); if (plan) return plan; throw Error(`“${r.title}”缺少五数概括，无法作箱线图，请改用表格。`); }
  const values = r.rows.map(row => numeric(row[column]));
  if (values.some(v => v === null)) throw Error('图表所选列含缺失或非数值，请改用表格。');
  if (values.length > 30 || values.some(v => Math.abs(v!) > 1e12)) throw Error('图表类别或数值范围过大，请分拆或转换计量单位。');
  if (r.method === 'groups' && r.headers[1] === 'n' && r.headers[2] === '均值') return means(r, column, rawInk);
  if (r.method === 'frequency' && r.headers[1] === '频数') return frequency(r, column, rawInk);
  return bars(r.rows.map(row => String(row[0])), values as number[], r.headers[column], rawInk);
}
export const figureOption = (r: ResultSnapshot, column: number, ink: FigureInkInput) => figurePlan(r, column, ink).option;

/** Width and height written on an SVG root, which Word and the preview use to keep the figure's proportions. */
export function svgSize(svg: string): { width: number; height: number } {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  const width = Number(/\bwidth="(\d+(?:\.\d+)?)"/.exec(root)?.[1]), height = Number(/\bheight="(\d+(?:\.\d+)?)"/.exec(root)?.[1]);
  if (!(width > 0) || !(height > 0)) throw Error('图形尺寸无效。');
  return { width, height };
}

/** Server-rendered SVG with ECharts' interaction styles removed, checked against the vector-asset rules. */
export async function figureSVG(r: ResultSnapshot, column: number, ink: FigureInkInput): Promise<string> {
  const canonicalInk = normalizeFigureInk(ink);
  const libSvg = renderResourceLibraryReportSvg(r, canonicalInk);
  if (libSvg) return libSvg;
  if (r.method === 'wordcloud') {
    return assertTrueVector(renderTopicSilhouetteWordCloudSVG(r, ink));
  }
  if (isDiagramMethod(r.method)) return assertTrueVector(diagramSnapshotSVG(r, canonicalInk));
  return planSVG(figurePlan(r, column, ink));
}

/**
 * Coalesce consecutive plain `<text>` lines emitted by ZRender at the exact same `transform="translate(X Y)"`
 * into a single `<text ...><tspan x="0" y="...">line1</tspan><tspan x="0" y="...">line2</tspan></text>` element,
 * while leaving rich inline multi-style runs (different translate X or stroke halos) completely untouched.
 */
function coalesceMultilineSvgTextNodes(svg: string): string {
  const textTagRe = /<text\b([^>]*)>([^<]*)<\/text>/g;
  type ParsedTextRun = {
    start: number;
    end: number;
    full: string;
    attrs: string;
    baseKey: string | null;
    outerAttrs: string;
    yVal: number;
    inner: string;
  };
  const runs: ParsedTextRun[] = [];
  for (const m of svg.matchAll(textTagRe)) {
    const attrs = m[1];
    const inner = m[2];
    const start = m.index!;
    const end = start + m[0].length;
    const hasStroke = /\bstroke=/.test(attrs);
    const hasExplicitX = /\bx="/.test(attrs);
    const tf = /\btransform="(translate\([^"]+\))"/.exec(attrs)?.[1] ?? null;
    if (hasStroke || hasExplicitX || !tf) {
      runs.push({ start, end, full: m[0], attrs, baseKey: null, outerAttrs: attrs, yVal: 0, inner });
      continue;
    }
    const yAttr = /\by="([+-]?\d+(?:\.\d+)?)"/.exec(attrs);
    const yVal = yAttr ? Number(yAttr[1]) : 0;
    const outerAttrs = attrs.replace(/\s*\by="[+-]?\d+(?:\.\d+)?"/g, '');
    const anchor = /\btext-anchor="([^"]*)"/.exec(outerAttrs)?.[1] ?? '';
    const fill = /\bfill="([^"]*)"/.exec(outerAttrs)?.[1] ?? '';
    const style = /\bstyle="([^"]*)"/.exec(outerAttrs)?.[1] ?? '';
    runs.push({
      start,
      end,
      full: m[0],
      attrs,
      baseKey: `${tf}|${anchor}|${fill}|${style}`,
      outerAttrs,
      yVal,
      inner,
    });
  }

  if (runs.length < 2) return svg;

  let out = '';
  let cursor = 0;
  let i = 0;
  while (i < runs.length) {
    const first = runs[i];
    out += svg.slice(cursor, first.start);
    if (!first.baseKey) {
      out += first.full;
      cursor = first.end;
      i++;
      continue;
    }
    let j = i + 1;
    while (
      j < runs.length &&
      runs[j].baseKey === first.baseKey &&
      svg.slice(runs[j - 1].end, runs[j].start).trim() === '' &&
      runs[j].yVal > runs[j - 1].yVal + 4
    ) {
      j++;
    }
    if (j - i >= 2) {
      const group = runs.slice(i, j);
      const tspans = group
        .map(item => `<tspan x="0" y="${Number(item.yVal.toFixed(2))}">${item.inner}</tspan>`)
        .join('');
      out += `<text${first.outerAttrs}>${tspans}</text>`;
      cursor = group[group.length - 1].end;
      i = j;
    } else {
      out += first.full;
      cursor = first.end;
      i++;
    }
  }
  out += svg.slice(cursor);
  return out;
}

/** Any figure plan as report SVG, through the same cleaning and vector check as a result's figure. */
export async function planSVG(plan: FigurePlan): Promise<string> {
  const { engine } = await import('./chart-engine.ts');
  const chart = engine.init(null, undefined, { renderer: 'svg', ssr: true, width: FIGURE_WIDTH, height: plan.height });
  try {
    chart.setOption(plan.option);
    const cleaned = chart.renderToSVGString()
      .replace(/<style\b[\s\S]*?<\/style>/g, '')
      // Interaction hooks and ECharts' own metadata draw nothing; without them the figure also passes the stricter
      // vector check of the PPT export (lib/vector-svg.ts).
      .replace(/\s(?:class|pointer-events|version|baseProfile|xml:space|ecmeta_[a-z_]+)="[^"]*"/g, '')
      // Word's SVG renderer ignores the CSS font shorthand ECharts writes for rich text; spell it out as properties.
      // Only style attributes inside tags change: chart text is escaped, so a label that reads like CSS stays as written.
      .replace(/<[^>]+>/g, tag => tag.replace(/(\sstyle=")([^"]*)"/g, (_s, open: string, css: string) => `${open}${css.replace(/font:\s*([^;"]*?)(\d+(?:\.\d+)?px)\s+([^;"]+)/g, (_m, lead: string, size: string, family: string) => {
        const words = lead.trim().split(/\s+/);
        const style = words.find(w => /^(?:italic|oblique)$/.test(w)) ?? 'normal', weight = words.find(w => /^(?:bold|bolder|lighter|\d{3})$/.test(w)) ?? 'normal';
        return `font-style:${style};font-weight:${weight};font-size:${size};font-family:${family.trim()}`;
      })}"`))
      // Word and strict SVG 1.1 validators (lib/vector-svg.ts) reject SVG2 paint-order="stroke"; expand stroked text into a halo <text> behind a crisp ink <text>.
      .replace(/<text\b([^>]*?\bpaint-order="stroke"[^>]*)>([\s\S]*?)<\/text>/g, (_full, attrs: string, inner: string) => {
        const strokeColor = /\bstroke="([^"]+)"/.exec(attrs)?.[1] ?? '#FFFFFF';
        const baseAttrs = attrs.replace(/\s*paint-order="[^"]*"/g, '');
        const haloAttrs = `${baseAttrs.replace(/\bfill="[^"]*"/, `fill="${strokeColor}"`)} stroke-linejoin="round"`;
        const inkAttrs = baseAttrs.replace(/\s*(?:stroke|stroke-width|stroke-opacity|stroke-miterlimit|stroke-linejoin)="[^"]*"/g, '');
        return `<text${haloAttrs}>${inner}</text><text${inkAttrs}>${inner}</text>`;
      });
    const withTspans = coalesceMultilineSvgTextNodes(cleaned)
      .replace(/(<(?:text|tspan|desc|title)\b[^>]*>)([^<]+)(<\/(?:text|tspan|desc|title)>)/g, (_full, open: string, inner: string, close: string) => `${open}${normalizeAcademicPunctuation(inner)}${close}`);
    return assertTrueVector(withTspans);
  } finally { chart.dispose(); }
}
