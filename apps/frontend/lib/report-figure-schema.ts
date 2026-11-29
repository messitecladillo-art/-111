import { CHART_THEMES } from './chart-palettes.ts';
import type { ChartSnapshot, ChartThemeId, FigureSettings } from './chart-types.ts';
import type { ResultSnapshot } from './research-quality.ts';

export const REPORT_FIGURE_KINDS = [
  'bar',
  'horizontal_bar',
  'grouped_bar',
  'percent_stacked',
  'heatmap',
  'histogram',
  'boxplot',
  'table',
] as const;
export type ReportFigureKind = (typeof REPORT_FIGURE_KINDS)[number];
export type ProjectVisualStyle = { schema: 'ProjectVisualStyle/v1'; paletteId: ChartThemeId; version: number };
/** Aggregate-only portable figure. No record pairs, strips or outlier identities. */
export type ReportFigure = {
  schema: 'ReportFigure/v1';
  id: string;
  resultId: string;
  resultHash: string;
  kind: ReportFigureKind;
  title: string;
  xLabel: string;
  yLabel: string;
  note: string;
  n: number;
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
  bins: { start: number; end: number; count: number }[];
  boxes: { label: string; low: number; q1: number; median: number; q3: number; high: number }[];
  table: { headers: string[]; rows: (string | number | null)[][] };
  style: { decimals: number; showLabels: boolean; showGrid: boolean; showBorder: boolean };
};
export type FigureContext = {
  figures?: ReportFigure[];
  visualStyle?: ProjectVisualStyle;
  quality?: { results: Pick<ResultSnapshot, 'id' | 'resultHash'>[] };
};
/** Browser-only source; only figuresFromRegistration's aggregate output persists. */
export type ChartRegistrationContext = { snapshot: ChartSnapshot; settings: FigureSettings; theme: ChartThemeId };
export const REPORT_FIGURE_LABELS: Record<ReportFigureKind, string> = {
  bar: '柱形图',
  horizontal_bar: '条形图',
  grouped_bar: '分组柱形图',
  percent_stacked: '百分比堆叠图',
  heatmap: '热力图',
  histogram: '直方图',
  boxplot: '箱线图',
  table: '三线表',
};
export const REPORT_FIGURE_FAMILIES = [
  { title: '比较与构成', kinds: ['bar', 'horizontal_bar', 'grouped_bar', 'percent_stacked'] },
  { title: '分布与结构', kinds: ['heatmap', 'histogram', 'boxplot'] },
  { title: '精确数值', kinds: ['table'] },
] as const;
export const defaultProjectVisualStyle = (): ProjectVisualStyle => ({
  schema: 'ProjectVisualStyle/v1',
  paletteId: 'blue',
  version: 1,
});

const fail = (): never => {
  throw Error('图形定义无效或与当前结果不一致。');
};
function record(v: unknown, keys: string[]) {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(v)) ||
    Reflect.ownKeys(v).some(
      (k) => typeof k !== 'string' || !keys.includes(k) || !('value' in Object.getOwnPropertyDescriptor(v, k)!),
    )
  ) {
    return fail();
  }
  return v as Record<string, unknown>;
}
const text = (v: unknown, max = 300): string =>
  typeof v === 'string' && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\p{Surrogate}]/u.test(v)
    ? v
    : fail();
const num = (v: unknown, min = -1e12, max = 1e12): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail();
const list = <T>(v: unknown, max: number, parse: (v: unknown) => T): T[] =>
  Array.isArray(v) && v.length <= max ? v.map(parse) : fail();

export function parseProjectVisualStyle(v: unknown): ProjectVisualStyle {
  const x = record(v, ['schema', 'paletteId', 'version']);
  if (
    x.schema !== 'ProjectVisualStyle/v1' ||
    !CHART_THEMES.some((t) => t.id === x.paletteId) ||
    !Number.isSafeInteger(x.version) ||
    Number(x.version) < 1
  ) {
    return fail();
  }
  return { schema: x.schema, paletteId: x.paletteId as ChartThemeId, version: x.version as number };
}

export function projectPalette(style: ProjectVisualStyle) {
  return CHART_THEMES.find((t) => t.id === parseProjectVisualStyle(style).paletteId)!;
}

export function parseReportFigure(value: unknown): ReportFigure {
  const x = record(value, [
    'schema',
    'id',
    'resultId',
    'resultHash',
    'kind',
    'title',
    'xLabel',
    'yLabel',
    'note',
    'n',
    'labels',
    'series',
    'bins',
    'boxes',
    'table',
    'style',
  ]);
  if (
    x.schema !== 'ReportFigure/v1' ||
    !REPORT_FIGURE_KINDS.includes(x.kind as ReportFigureKind) ||
    typeof x.resultHash !== 'string' ||
    !/^\w{64}$/.test(x.resultHash) ||
    !/^[a-f0-9]{64}$/.test(x.resultHash)
  ) {
    return fail();
  }
  const labels = list(x.labels, 50, (v) => text(v, 160));
  const series = list(x.series, 20, (v) => {
    const s = record(v, ['name', 'values']);
    return { name: text(s.name, 160), values: list(s.values, 50, (item) => (item === null ? null : num(item))) };
  });
  if (series.some((s) => s.values.length !== labels.length)) return fail();
  const bins = list(x.bins, 50, (v) => {
    const b = record(v, ['start', 'end', 'count']);
    const start = num(b.start),
      end = num(b.end),
      count = num(b.count, 0, 5000);
    if (end < start || !Number.isInteger(count)) return fail();
    return { start, end, count };
  });
  if (bins.length > 1 && bins.some((b) => b.start === b.end)) return fail();
  const boxes = list(x.boxes, 20, (v) => {
    const b = record(v, ['label', 'low', 'q1', 'median', 'q3', 'high']);
    const result = {
      label: text(b.label, 160),
      low: num(b.low),
      q1: num(b.q1),
      median: num(b.median),
      q3: num(b.q3),
      high: num(b.high),
    };
    if ([result.low, result.q1, result.median, result.q3, result.high].some((val, i, a) => i > 0 && val < a[i - 1])) {
      return fail();
    }
    return result;
  });
  const t = record(x.table, ['headers', 'rows']),
    headers = list(t.headers, 30, (v) => text(v, 160));
  const rows = list(t.rows, 400, (v) => {
    const row = list(v, 30, (c) => (c === null ? null : typeof c === 'number' ? num(c) : text(c, 2000)));
    if (row.length !== headers.length) return fail();
    return row;
  });
  const s = record(x.style, ['decimals', 'showLabels', 'showGrid', 'showBorder']);
  if (
    !Number.isInteger(s.decimals) ||
    Number(s.decimals) < 0 ||
    Number(s.decimals) > 6 ||
    ['showLabels', 'showGrid', 'showBorder'].some((k) => typeof s[k] !== 'boolean')
  ) {
    return fail();
  }
  const kind = x.kind as ReportFigureKind,
    n = num(x.n, 0, 5000);
  if (!Number.isInteger(n)) return fail();
  if (
    kind === 'histogram' &&
    (!bins.length || bins.some((b, i) => i > 0 && b.start !== bins[i - 1].end) || bins.reduce((a, b) => a + b.count, 0) !== n)
  ) {
    return fail();
  }
  if (kind === 'boxplot' && !boxes.length) return fail();
  if (kind === 'table' && (!headers.length || !rows.length)) return fail();
  if (
    !['histogram', 'boxplot', 'table'].includes(kind) &&
    (!labels.length || !series.length || !series.some((ser) => ser.values.some((v) => v !== null)))
  ) {
    return fail();
  }
  if (
    kind === 'percent_stacked' &&
    (series.some((ser) => ser.values.some((v) => v === null || v < 0)) ||
      labels.some((_, i) => series.reduce((sum, ser) => sum + (ser.values[i] ?? 0), 0) <= 0))
  ) {
    return fail();
  }
  if (!text(x.id, 80).trim() || !text(x.resultId, 80).trim() || !text(x.title).trim()) return fail();
  return {
    schema: 'ReportFigure/v1',
    id: text(x.id, 80),
    resultId: text(x.resultId, 80),
    resultHash: x.resultHash,
    kind,
    title: text(x.title),
    xLabel: text(x.xLabel),
    yLabel: text(x.yLabel),
    note: text(x.note, 2000),
    n,
    labels,
    series,
    bins,
    boxes,
    table: { headers, rows },
    style: s as ReportFigure['style'],
  };
}

export function figureFor(context: FigureContext, id: string, evidenceId?: string): ReportFigure {
  const value = context.figures?.find((f) => f.id === id);
  if (!value) throw Error('引用的共享图形不存在，请重新选择图形。');
  const figure = parseReportFigure(value),
    result = context.quality?.results.find((r) => r.id === figure.resultId);
  if (!result || result.resultHash !== figure.resultHash || (evidenceId !== undefined && figure.resultId !== evidenceId)) {
    throw Error('共享图形对应的结果版本已变化，请核对后重新登记图形。');
  }
  return figure;
}
