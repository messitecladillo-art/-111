import { type FigureInk } from './figure-palette.ts';
import type { ChartSnapshot } from './chart-types.ts';
import type { ResultSnapshot } from './research-quality.ts';
import {
  REPORT_FIGURE_FAMILIES,
  REPORT_FIGURE_KINDS,
  REPORT_FIGURE_LABELS,
  defaultProjectVisualStyle,
  figureFor,
  parseProjectVisualStyle,
  parseReportFigure,
  projectPalette,
  type ChartRegistrationContext,
  type FigureContext,
  type ProjectVisualStyle,
  type ReportFigure,
  type ReportFigureKind,
} from './report-figure-schema.ts';
import { normalizeAcademicPunctuation } from './typography.ts';

export {
  REPORT_FIGURE_FAMILIES,
  REPORT_FIGURE_KINDS,
  REPORT_FIGURE_LABELS,
  defaultProjectVisualStyle,
  figureFor,
  parseProjectVisualStyle,
  parseReportFigure,
  projectPalette,
  type ChartRegistrationContext,
  type FigureContext,
  type ProjectVisualStyle,
  type ReportFigure,
  type ReportFigureKind,
};

const fail=():never=>{throw Error('图形定义无效或与当前结果不一致。');};
/** Reconstruct only aggregate forms justified by an existing registered summary. */
export function figureFromResult(result:ResultSnapshot,kind:ReportFigureKind,valueColumn=1,id=crypto.randomUUID()):ReportFigure {
 const base={schema:'ReportFigure/v1',id,resultId:result.id,resultHash:result.resultHash,kind,title:result.title,xLabel:result.headers[0],yLabel:result.headers[valueColumn]??'',note:'',n:result.n,labels:[] as string[],series:[] as ReportFigure['series'],bins:[],boxes:[],table:{headers:result.headers,rows:result.rows},style:{decimals:2,showLabels:true,showGrid:true,showBorder:false}};
 if(kind==='table')return parseReportFigure(base);
 if(kind==='histogram'||kind==='boxplot')throw Error('需要登记计算时的分箱或箱须摘要，不能从描述统计表推测原始分布。');
 if(['grouped_bar','percent_stacked','heatmap'].includes(kind)){
  if(result.method!=='crosstab')throw Error('该图形需要交叉表的分类频数。');
  const labels=[...new Set(result.rows.map(row=>String(row[0])))],columns=[...new Set(result.rows.map(row=>String(row[1])))],cells=new Map<string,number>();
  for(const row of result.rows){if(typeof row[2]!=='number'||row[2]<0||!Number.isInteger(row[2]))return fail();const key=JSON.stringify([row[0],row[1]]);if(cells.has(key))return fail();cells.set(key,row[2]);}
  if([...cells.values()].reduce((a,b)=>a+b,0)!==result.n)return fail();
  return parseReportFigure({...base,xLabel:kind==='heatmap'?result.headers[1]:result.headers[0],yLabel:kind==='heatmap'?result.headers[0]:kind==='percent_stacked'?'行内占比 (%)':'频数',labels,series:columns.map(column=>({name:column,values:labels.map(label=>cells.get(JSON.stringify([label,column]))??0)})),note:kind==='percent_stacked'?'各行内构成按该行全部分类频数计，各行合计 100%。':''});
 }
 if(!Number.isInteger(valueColumn)||valueColumn<1||valueColumn>=result.headers.length)throw Error('请选择有效数值列。');
 if(result.rows.some(row=>typeof row[valueColumn]!=='number'))throw Error('所选列含缺失或非数值，请使用三线表。');
 return parseReportFigure({...base,labels:result.rows.map(row=>result.method==='crosstab'?String(row[0])+' · '+String(row[1]):String(row[0])),series:[{name:result.headers[valueColumn],values:result.rows.map(row=>row[valueColumn] as number)}]});
}
export function reportFigureChoices(result:ResultSnapshot,retained:ReportFigure[]=[],valueColumn=1){return REPORT_FIGURE_KINDS.map(kind=>{const saved=['histogram','boxplot'].includes(kind)?retained.find(f=>f.kind===kind&&f.resultId===result.id&&f.resultHash===result.resultHash):undefined;try{const figure=saved?parseReportFigure(saved):figureFromResult(result,kind,valueColumn,'candidate');return {kind,title:REPORT_FIGURE_LABELS[kind],available:true,reason:'',figure};}catch(error){return {kind,title:REPORT_FIGURE_LABELS[kind],available:false,reason:(error as Error).message,figure:null};}});}
export function percentSeries(value:ReportFigure):ReportFigure['series']{const f=parseReportFigure(value);if(f.kind!=='percent_stacked')throw Error('当前图形不是百分比堆叠图。');return f.series.map(s=>({...s,values:s.values.map((value,i)=>100*(value??0)/f.series.reduce((sum,item)=>sum+(item.values[i]??0),0))}));}
export function assertFormalFigureCapacity(figure:ReportFigure):void {
 if(figure.kind==='table'){if(figure.table.rows.length>25||figure.table.headers.length>10)throw Error('正式表格最多25行、10列，请分拆后导出。');return;}
 if(figure.labels.length>20||figure.series.length>10||figure.boxes.length>12||figure.bins.length>20)throw Error('正式图形过密，请分拆为不超过20类、10系列或12组箱线；直方图最多20箱。');
}
export function figureFromSnapshot(snapshot:ChartSnapshot,kind:ReportFigureKind,binding:{id:string;resultId:string;resultHash:string;title:string}):ReportFigure {
  const cross=snapshot.cross;
  const matrix=cross?cross.columns.map(column=>({name:column,values:cross.rows.map(row=>cross.cells.find(c=>c.row===row&&c.column===column)?.count??0)})):[];
  const categorySeries=[{name:snapshot.yLabel,values:snapshot.categories.map(c=>c.count)}];
  return parseReportFigure({schema:'ReportFigure/v1',...binding,kind,xLabel:kind==='heatmap'?snapshot.yLabel:kind==='histogram'&&snapshot.method==='groups'?snapshot.yLabel:snapshot.xLabel,yLabel:kind==='heatmap'?snapshot.xLabel:kind==='percent_stacked'?'行内占比 (%)':kind==='histogram'||cross?'频数':kind==='boxplot'&&snapshot.method==='numeric'?snapshot.xLabel:snapshot.yLabel,n:snapshot.n,note:snapshot.statistics.join('；'),labels:cross?cross.rows:snapshot.categories.map(c=>c.label),series:cross?matrix:categorySeries,bins:snapshot.distributions.length===1?snapshot.distributions[0].bins:[],boxes:snapshot.distributions.map(d=>({label:d.label,low:d.box.low,q1:d.box.q1,median:d.box.median,q3:d.box.q3,high:d.box.high})),table:snapshot.table,style:{decimals:2,showLabels:true,showGrid:true,showBorder:false}});
}
export function figuresFromRegistration(result:ResultSnapshot,context:ChartRegistrationContext):ReportFigure[]{
 if(context.snapshot.n!==result.n||context.snapshot.binding.dataHash!==result.sourceHash)throw Error('图形来源与结果样本不一致，请重新计算。');
 return REPORT_FIGURE_KINDS.flatMap(kind=>{try{const figure=figureFromSnapshot(context.snapshot,kind,{id:crypto.randomUUID(),resultId:result.id,resultHash:result.resultHash,title:context.settings.style.title||result.title}),style=context.settings.style;return [parseReportFigure({...figure,xLabel:style.xLabel||figure.xLabel,yLabel:style.yLabel||figure.yLabel,note:style.note||figure.note,style:{decimals:style.decimals,showLabels:style.showLabels,showGrid:style.showGrid,showBorder:style.showBorder}})];}catch{return [];}});
}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]!);
/** Deterministic SVG shared by editor and Office. PDF uses these same aggregate values. */
/**
 * An axis a reader can count along: ticks at 1, 2, 2.5 or 5 times a power of ten, the range widened to whole steps,
 * at most `most` intervals. A constant series still gets one step either side of zero.
 */
export function niceScale(low:number,high:number,most=5):{min:number;max:number;ticks:number[]} {
  const lo=Math.min(low,high),hi=Math.max(low,high),raw=(hi-lo)/most||Math.abs(hi)/most||1;
  const power=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(m=>m*power).find(v=>v>=raw*(1-1e-12))!;
  const clean=(v:number)=>Number(v.toPrecision(12));
  const min=clean(Math.floor(lo/step+1e-9)*step),max=clean(Math.max(Math.ceil(hi/step-1e-9)*step,min+step));
  return {min,max,ticks:Array.from({length:Math.round((max-min)/step)+1},(_,i)=>clean(min+i*step))};
}
export type ReportFigureRenderOptions = { omitTitle?: boolean };

const ACADEMIC_FONT = "'Times New Roman', 'SimSun', 'Songti SC', serif";

function truncateWithEllipsis(str: string, max: number): string {
  const chars = Array.from(str.trim());
  if (max <= 0) return '';
  if (chars.length <= max) return chars.join('');
  if (max === 1) return '…';
  return chars.slice(0, max - 1).join('') + '…';
}

function splitTwoLines(str: string, maxPerLine: number): [string, string] | null {
  const chars = Array.from(str.trim());
  if (chars.length <= maxPerLine) return null;
  const splitAt = Math.min(maxPerLine, Math.ceil(chars.length / 2));
  const line1 = chars.slice(0, splitAt).join('');
  const line2 = truncateWithEllipsis(chars.slice(splitAt).join(''), maxPerLine);
  return [line1, line2];
}

export function reportSeriesColors(style: ProjectVisualStyle, ink?: FigureInk | null): readonly string[] {
  if (!ink || typeof ink === 'string') return projectPalette(style).colors;
  const base = [ink.primary, ink.secondary, ink.opposite];
  const tints = base.map(color => '#' + [1, 3, 5].map(start => {
    const value = parseInt(color.slice(start, start + 2), 16);
    return Math.round(value + (255 - value) * 0.42).toString(16).padStart(2, '0');
  }).join('').toUpperCase());
  return [...base, ...tints];
}

export function reportFigureSVG(
  fInput: ReportFigure,
  visual: ProjectVisualStyle = defaultProjectVisualStyle(),
  palette?: FigureInk | null,
  options?: ReportFigureRenderOptions,
): string {
  const f = parseReportFigure(fInput), colors = reportSeriesColors(visual, palette), ink = '#263D4D', mutedInk = '#475569';
  assertFormalFigureCapacity(f);
  const omitTitle = Boolean(options?.omitTitle);
  const cleanTitle = normalizeAcademicPunctuation(f.title), cleanNote = normalizeAcademicPunctuation(f.note);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700" width="1000" height="700" role="img" aria-label="${escape(cleanTitle)}"><desc>${escape(cleanNote)}</desc><rect width="1000" height="700" fill="#FFFFFF"/>`];
  const label = (s: string, x: number, y: number, size = 20, anchor = 'middle', fill = ink) =>
    out.push(`<text x="${x}" y="${y}" font-family="${ACADEMIC_FONT}" font-size="${size}" text-anchor="${anchor}" fill="${fill}">${escape(normalizeAcademicPunctuation(s))}</text>`);
  const line = (x1: number, y1: number, x2: number, y2: number, color = ink, width = 1) =>
    out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${width}"/>`);
  const rect = (x: number, y: number, w: number, h: number, fill: string) =>
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`);
  const fmt = (n: number | null) => n === null ? '—' : String(Number(n.toFixed(f.style.decimals)));
  const renderVerticalCatLabel = (rawCat: string, cx: number, baseY: number, count: number, rotate: boolean, wrap: boolean) => {
    const cleanCat = normalizeAcademicPunctuation(rawCat);
    if (rotate) {
      const catSize = count >= 14 ? 13 : count >= 10 ? 14 : 15;
      const shortCat = truncateWithEllipsis(cleanCat, count >= 12 ? 12 : 16);
      const rx = cx.toFixed(1), ry = (baseY + 18).toFixed(1);
      out.push(`<text x="${rx}" y="${ry}" font-family="${ACADEMIC_FONT}" font-size="${catSize}" text-anchor="end" fill="#334155" transform="rotate(-28 ${rx} ${ry})">${escape(shortCat)}</text>`);
      return;
    }
    if (wrap) {
      const pair = splitTwoLines(cleanCat, 6);
      if (pair) {
        const tx = cx.toFixed(1);
        out.push(`<text x="${tx}" y="${baseY + 24}" font-family="${ACADEMIC_FONT}" font-size="16" text-anchor="middle" fill="${ink}"><tspan x="${tx}" dy="0">${escape(pair[0])}</tspan><tspan x="${tx}" dy="20">${escape(pair[1])}</tspan></text>`);
        return;
      }
    }
    label(cleanCat, cx, baseY + 32, 18);
  };

  if (!omitTitle) {
    const titleLen = Array.from(cleanTitle).length;
    label(truncateWithEllipsis(cleanTitle, 56), 50, 40, titleLen > 32 ? 22 : 28, 'start');
  }
  label(`n = ${f.n}`, 950, omitTitle ? 32 : 40, 18, 'end', mutedInk);

  const horizontal = f.kind === 'horizontal_bar', hist = f.kind === 'histogram';
  const catList = f.kind === 'boxplot'
    ? f.boxes.map(b => b.label)
    : f.kind === 'heatmap'
      ? f.series.map(s => s.name)
      : hist
        ? f.bins.map(b => `${fmt(b.start)}–${fmt(b.end)}`)
        : f.labels;
  const maxCatLen = Math.max(0, ...catList.map(c => Array.from(normalizeAcademicPunctuation(c)).length));
  const rotateCats = !horizontal && f.kind !== 'table' && (catList.length >= 7 || (catList.length >= 5 && maxCatLen > 8));
  const wrapCats = !horizontal && f.kind !== 'table' && !rotateCats && maxCatLen > 6;

  const top = omitTitle ? 62 : 95;
  const bottom = rotateCats ? (f.series.length > 1 ? 452 : 476) : wrapCats ? 486 : 500;
  const left = horizontal ? 250 : 100, right = 950, w = right - left, h = bottom - top;

  if (f.kind === 'table') {
    if (f.table.rows.length > 18 || f.table.headers.length > 10) throw Error('表格需分页或分拆后预览。');
    const tableTop = omitTitle ? 58 : 90;
    const cw = 850 / f.table.headers.length, rh = Math.min(30, 450 / (f.table.rows.length + 1));
    // 1000px preview represents a 6.08 inch report figure: pt are scaled physically.
    const pt = 1000 / (146.4 / 25.4 * 72);
    line(75, tableTop, 925, tableTop, ink, 1.5 * pt);
    line(75, tableTop + rh, 925, tableTop + rh, ink, .75 * pt);
    [f.table.headers, ...f.table.rows].forEach((row, i) => row.forEach((v, j) => label(typeof v === 'number' ? fmt(v) : v ?? '—', 75 + (j + .5) * cw, tableTop + (i + .72) * rh, 18)));
    line(75, tableTop + (f.table.rows.length + 1) * rh, 925, tableTop + (f.table.rows.length + 1) * rh, ink, 1.5 * pt);
  } else if (f.kind === 'boxplot') {
    const scale = niceScale(Math.min(...f.boxes.map(b => b.low)), Math.max(...f.boxes.map(b => b.high))), min = scale.min, span = scale.max - scale.min, y = (v: number) => bottom - (v - min) / span * h;
    for (const value of scale.ticks) { if (f.style.showGrid) line(left, y(value), right, y(value), '#E4E9EC'); label(String(value), left - 12, y(value) + 6, 20, 'end'); }
    f.boxes.forEach((b, i) => {
      const x = left + w * (i + .5) / f.boxes.length, bw = Math.min(80, w / f.boxes.length * .5);
      line(x, y(b.low), x, y(b.high), colors[0], 2);
      line(x - bw / 3, y(b.low), x + bw / 3, y(b.low));
      line(x - bw / 3, y(b.high), x + bw / 3, y(b.high));
      rect(x - bw / 2, y(b.q3), bw, y(b.q1) - y(b.q3), colors[4 % colors.length]);
      line(x - bw / 2, y(b.median), x + bw / 2, y(b.median), colors[0], 3);
      renderVerticalCatLabel(b.label, x, bottom, f.boxes.length, rotateCats, wrapCats);
    });
    label('箱须采用已登记摘要 · 不显示逐条离群值', left, 615, 18, 'start', mutedInk);
  } else if (f.kind === 'heatmap') {
    const all = f.series.flatMap(s => s.values.filter((v): v is number => v !== null)), min = Math.min(...all), max = Math.max(...all), span = max - min || 1;
    const cw = w / f.series.length, ch = h / f.labels.length;
    f.labels.forEach((r, i) => {
      label(truncateWithEllipsis(normalizeAcademicPunctuation(r), 10), left - 10, top + (i + .6) * ch, 17, 'end');
      f.series.forEach((s, j) => {
        const v = s.values[i];
        const opacity = v === null ? 0 : .15 + .85 * (v - min) / span;
        out.push(`<rect x="${left + j * cw}" y="${top + i * ch}" width="${cw}" height="${ch}" fill="${colors[0]}" fill-opacity="${opacity}"/>`);
        if (f.style.showLabels) label(fmt(v), left + (j + .5) * cw, top + (i + .6) * ch, 18, 'middle', opacity > .6 ? '#FFFFFF' : ink);
      });
    });
    f.series.forEach((s, j) => renderVerticalCatLabel(s.name, left + (j + .5) * cw, bottom, f.series.length, rotateCats, wrapCats));
    label(`${fmt(min)} — ${fmt(max)}`, right, 615, 18, 'end', mutedInk);
  } else {
    const labels = hist ? f.bins.map(b => `${fmt(b.start)}–${fmt(b.end)}`) : f.labels;
    let series = hist ? [{ name: '频数', values: f.bins.map(b => b.count) }] : f.series;
    if (f.kind === 'percent_stacked') series = percentSeries(f);
    const values = series.flatMap(s => s.values.filter((v): v is number => v !== null));
    // Bars start at zero; a percentage stack spans exactly 0–100.
    const scale = f.kind === 'percent_stacked' ? { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] } : niceScale(Math.min(0, ...values), Math.max(0, ...values));
    const min = scale.min, span = scale.max - scale.min;
    const y = (v: number) => bottom - (v - min) / span * h, x = (v: number) => left + (v - min) / span * w;
    for (const v of scale.ticks) {
      if (horizontal) {
        if (f.style.showGrid) line(x(v), top, x(v), bottom, '#E4E9EC');
        label(String(v), x(v), bottom + 28, 17);
      } else {
        if (f.style.showGrid) line(left, y(v), right, y(v), '#E4E9EC');
        label(String(v), left - 12, y(v) + 6, 17, 'end');
      }
    }
    labels.forEach((cat, i) => {
      const slot = (horizontal ? h : w) / labels.length;
      if (horizontal) label(truncateWithEllipsis(normalizeAcademicPunctuation(cat), 12), left - 15, top + slot * (i + .62), 18, 'end');
      else renderVerticalCatLabel(cat, left + slot * (i + .5), bottom, labels.length, rotateCats, wrapCats);
      let stacked = 0;
      series.forEach((s, j) => {
        const v = s.values[i];
        if (v === null) return;
        const fill = colors[j % colors.length];
        if (f.kind === 'percent_stacked') {
          rect(left + slot * (i + .16), y(stacked + v), slot * .68, v / span * h, fill);
          if (f.style.showLabels && v >= 7) label(fmt(v) + '%', left + slot * (i + .5), y(stacked + v / 2) + 6, 18, 'middle', j < 3 ? '#FFFFFF' : ink);
          stacked += v;
        } else if (horizontal) {
          const rh = slot * .7 / series.length;
          rect(Math.min(x(v), x(0)), top + slot * (i + .15) + j * rh, Math.abs(x(v) - x(0)), rh * .95, fill);
          if (f.style.showLabels) label(fmt(v), x(v) + (v < 0 ? -8 : 8), top + slot * (i + .15) + (j + .7) * rh, 16, v < 0 ? 'end' : 'start');
        } else {
          const constant = hist && f.bins[0].start === f.bins.at(-1)!.end, binRange = hist ? f.bins.at(-1)!.end - f.bins[0].start : 1;
          const bw = hist ? (constant ? w : (f.bins[i].end - f.bins[i].start) / binRange * w) : slot * .7 / series.length;
          const px = hist ? (constant ? left : left + (f.bins[i].start - f.bins[0].start) / binRange * w) : left + slot * (i + .15) + j * bw;
          rect(px, Math.min(y(v), y(0)), bw * (hist ? 1 : .95), Math.abs(y(v) - y(0)), fill);
          if (f.style.showLabels) label(fmt(v), px + bw * .5, y(v) + (v < 0 ? 22 : -8), 16);
        }
      });
    });
    line(left, bottom, right, bottom);
    if (series.length > 1) {
      const lCols = series.some(s => Array.from(normalizeAcademicPunctuation(s.name)).length > 8) ? 3 : 5, lMax = lCols === 3 ? 14 : 8;
      const legendTop = rotateCats ? 566 : 560;
      series.forEach((s, i) => {
        const cleanName = normalizeAcademicPunctuation(s.name), lx = left + (i % lCols) * w / lCols, ly = legendTop + Math.floor(i / lCols) * 22;
        const short = truncateWithEllipsis(cleanName, lMax);
        rect(lx, ly - 12, 12, 12, colors[i % colors.length]);
        out.push(`<text x="${lx + 18}" y="${ly}" font-family="${ACADEMIC_FONT}" font-size="16" fill="${ink}"><title>${escape(cleanName)}</title>${escape(short)}</text>`);
      });
    }
  }
  if (f.style.showBorder) out.push(`<rect x="2" y="2" width="996" height="696" fill="none" stroke="${ink}"/>`);
  const xAxisTitle = normalizeAcademicPunctuation(horizontal ? f.yLabel : f.xLabel);
  const yAxisTitle = normalizeAcademicPunctuation(horizontal ? f.xLabel : f.yLabel);
  if (xAxisTitle) label(truncateWithEllipsis(xAxisTitle, 60), 525, 654, 18);
  if (f.yLabel) label(truncateWithEllipsis(yAxisTitle, 60), 50, omitTitle ? 44 : 75, 18, 'start');
  if (cleanNote) label(truncateWithEllipsis(cleanNote, 75), 50, 685, 15, 'start', mutedInk);
  return out.join('') + '</svg>';
}
