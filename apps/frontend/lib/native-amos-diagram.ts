import type { FigureInk } from './figure-palette.ts';
import type { RamSemSpec } from './ram-sem-figure.ts';
import type { ResultSnapshot } from './research-quality.ts';

// Amos Graphics reads these named fields in order for each path-diagram object.
// Element references are 1-based and refer to other objects in this same document.
const fields: Record<string, number> = {
  o_type: 4, originx: 5, originy: 5, termx: 5, termy: 5,
  p_fontsize: 4, p_fontbold: 3, p_fontitalic: 3, pp_fontsize: 4, pp_fontbold: 3,
  pp_fontitalic: 3, pp_tilt: 3, penwidth: 4, obj1: 4, obj2: 4,
  phi: 5, curvature: 5, value1: 2, value2: 2, value_position: 5,
  title_position: 5, label: 1, styles: 1, position1: 5, position2: 5,
  link: 4, allgroups: 4, fillcolor: 6, bordercolor: 6, textcolor: 6,
  parametercolor: 6, fillstyle: 4, longlabel: 1, invisiblepicture: 3, invisiblename: 3,
  invisibleparameters: 3, fillcolor2: 6, bordercolor2: 6, fillangle: 5, borderangle: 5,
  FillLinearOrRadial: 4, RandomSizeAndLocation: 3, custom: 1,
};

type NativeObject = Record<string, number | string>;
const white = '#FFFFFFFF';
const inkColor = '#FF17232C';

function color(hex: string, fallback: string): string {
  return /^#[a-f\d]{6}$/iu.test(hex) ? '#FF' + hex.slice(1).toUpperCase() : fallback;
}

// User text is data. Amos section separators and multiline caption controls never enter object records.
function label(text: string): string {
  return text.replace(/[\u0000-\u001f\\]/gu, ' ').replace(/!@!|;;;/gu, ' ').trim();
}

interface NodePosition { index: number; x: number; y: number; w: number; h: number }

/** Editable structural diagram. Values shown as annotations leave every model parameter free to estimate. */
export function buildAmosDiagram(
  spec: RamSemSpec,
  ink: FigureInk,
  evidence?: Pick<ResultSnapshot, 'id' | 'resultHash' | 'sourceHash'>,
): Uint8Array<ArrayBuffer> {
  const primary = color(typeof ink === 'string' ? ink : ink.primary, '#FF304858');
  const secondary = color(typeof ink === 'string' ? ink : ink.secondary, primary);
  const objects: NativeObject[] = [];
  const nodes = new Map<string, NodePosition>();
  const nRows = Math.max(1, spec.exogenous.length, spec.outcomes.length);
  const constructs = [...spec.exogenous, spec.mediator, ...spec.outcomes];
  const rowGap = Math.max(1.8, ...constructs.map(c => (c.indicators?.length ?? 0) * 0.48 + 0.3));
  const height = Math.max(8.0, nRows * rowGap + 3.0);
  function addNode(id: string, text: string, x: number, y: number, fill: string) {
    if (!id || nodes.has(id)) throw Error('AMOS 构念编号为空或重复。');
    const w = 2.75, h = 0.73;
    const index = objects.push({ o_type: 2, originx: x, originy: y, termx: x+w/2, termy: y+h/2,
      label: 'Factor'+(nodes.size+1), longlabel: label(text), fillcolor: fill, fillcolor2: fill,
      bordercolor: fill, bordercolor2: fill, textcolor: white, p_fontsize: 12 });
    nodes.set(id, { index, x, y, w, h });
  }
  const caption = (text: string, x: number, y: number, size: number, color: string) => {
    objects.push({ o_type: 16, originx: x, originy: y, termx: x, termy: y, label: label(text),
      textcolor: color, p_fontsize: size });
  };
  const rowY = (i: number, count: number) => height/2 + (i-(count-1)/2)*rowGap;
  for (const [i, ex] of spec.exogenous.entries()) addNode(ex.id, ex.label, 4.35, rowY(i,spec.exogenous.length), primary);
  addNode(spec.mediator.id, spec.mediator.label, 9.4, height/2, secondary);
  for (const [i, out] of spec.outcomes.entries()) addNode(out.id, out.label, 14.45, rowY(i,spec.outcomes.length), primary);
  for (const construct of constructs) {
    const center = nodes.get(construct.id)!;
    const items = construct.indicators ?? [];
    for (const [i, item] of items.entries()) {
      const mid = construct.id === spec.mediator.id;
      const toLeft = center.x < 9;
      const x = mid ? center.x + (i - (items.length-1)/2) * 1.62 : center.x + (toLeft ? -3.1 : 3.1);
      const y = mid ? center.y + 1.4 : center.y + (i - (items.length-1)/2) * 0.48;
      const manifest = objects.push({ o_type: 1, originx:x, originy:y, termx:x+0.78, termy:y+0.19,
        label:label(item.code), longlabel:label(item.label || item.code), fillcolor:white, fillcolor2:white,
        textcolor:inkColor, bordercolor:secondary, bordercolor2:secondary, p_fontsize:9 });
      objects.push({ o_type:4, obj1:center.index, obj2:manifest, originx:center.x, originy:center.y,
        termx:x, termy:y, position1:mid ? 0.75 : toLeft ? 0.5 : 0, position2:mid ? 0.25 : toLeft ? 0 : 0.5,
        bordercolor:secondary, bordercolor2:secondary });
    }
  }
  for (const covariance of spec.covariances ?? []) {
    const a = nodes.get(covariance.sourceId), b = nodes.get(covariance.targetId);
    if (!a || !b || !Number.isFinite(covariance.r)) throw Error('协方差未绑定到有效构念或估计结果。');
    objects.push({ o_type: 8, obj1:a.index, obj2:b.index, originx:a.x, originy:a.y, termx:b.x, termy:b.y,
      position1:0.40, position2:0.60, curvature:0.22, bordercolor:secondary, bordercolor2:secondary });
  }
  const notes: string[] = [];
  function path(sourceId: string, targetId: string, code: string, beta: number, p: number, curvature = 0) {
    const a = nodes.get(sourceId), b = nodes.get(targetId);
    if (!a || !b || !Number.isFinite(beta) || !Number.isFinite(p) || p < 0 || p > 1) {
      throw Error('路径未绑定到有效构念或统计结果。');
    }
    objects.push({ o_type: 4, obj1: a.index, obj2: b.index, originx: a.x+a.w/2, originy: a.y,
      termx: b.x-b.w/2, termy: b.y, position1: 0, position2: 0.5, curvature,
      bordercolor: primary, bordercolor2: primary });
    caption(code, a.x+(b.x-a.x)*(curvature ? 0.54 : 0.43), a.y+(b.y-a.y)*0.43-0.16+(curvature ? curvature*2.4 : 0), 9, inkColor);
    notes.push(label(code)+'  β='+beta.toFixed(3)+'  '+(p<0.001?'p<0.001':'p='+Number(p.toPrecision(3))));
  }
  for (const ex of spec.exogenous) path(ex.id,spec.mediator.id,ex.pathCode,ex.betaToMediator,ex.pToMediator);
  for (const out of spec.outcomes) path(spec.mediator.id,out.id,out.pathCode,out.betaFromMediator,out.pFromMediator);
  for (const [i, dp] of (spec.directPaths ?? []).entries()) path(dp.sourceId,dp.targetId,dp.pathCode,dp.beta,dp.p, i%2 ? 0.28 : -0.28);
  caption((spec.classification === 'simulated' ? '模拟数据 · ' : '')+spec.title, 9.4, 0.6, 15, primary);
  notes.forEach((line, i) => caption(line, 3.3+(i%3)*6.15, height-0.8+Math.floor(i/3)*0.3, 10, inkColor));
  const props = ['DisplayVariableLabels=True','vs_typeface=Microsoft YaHei','ps_typeface=Microsoft YaHei',
    'ts_typeface=Microsoft YaHei','vp_typeface=Microsoft YaHei','pp_typeface=Microsoft YaHei','tp_typeface=Microsoft YaHei',
    'page_width=19','page_height='+(height+Math.ceil(notes.length/3)*0.3),'top_margin=0.2','left_margin=0.2', 'right_margin=0.2','bottom_margin=0.2'];
  const defaults: NativeObject = { label:'',longlabel:'',p_fontsize:12,pp_fontsize:10,
    value1:'\u0002',value2:'\u0002',fillcolor:white,fillcolor2:white,bordercolor:primary,bordercolor2:primary,
    textcolor:inkColor,parametercolor:inkColor,fillstyle:1,value_position:0.5,styles:'',custom:'',fillangle:45,borderangle:135 };
  const names = Object.keys(fields);
  const now = new Date();
  const timestamp = [now.getUTCFullYear(), now.getUTCMonth()+1, now.getUTCDate(), now.getUTCHours(),
    now.getUTCMinutes(), now.getUTCSeconds(), now.getUTCMilliseconds()].join('-');
  const titleLines = [label(spec.title)];
  if (evidence) {
    titleLines.push('result='+label(evidence.id), 'resultHash='+label(evidence.resultHash), 'sourceHash='+label(evidence.sourceHash));
  }
  const lines = ['!@!!Please do not edit this file','!@!pr',...props,'endpr','!@!ee',
    '!@!dollar','$ml','$model','Default model','','EndDollar','!@!ee','!@!da',timestamp,timestamp,timestamp,'!@!ee','!@!ti',...titleLines,'!@!ee',
    '!@!ng','1','!@!at',String(names.length),...names.map(name=>name+','+fields[name]),'!@!ee',
    '!@!version','2800','!@!ob',String(objects.length),
    ...objects.flatMap(object=>names.map(name=>String(object[name] ?? defaults[name] ?? 0))),
    '!@!ee','!@!tx','','!@!ee','!@!dbname','....','!@!dbtype','1','!@!dbconnect','dBase IV','!@!dbtable','...',
    '!@!dbgvarname','','!@!dbgvartype','0','!@!dbgvaluedex','0','!@!dbgvaluen','0','!@!dbgvaluec','',
    '!@!gn','Group number 1','!@!xx',''];
  const content = '\uFEFF'+lines.join('\r\n');
  const bytes = new Uint8Array(content.length*2);
  for(let i=0; i<content.length; i++){ const char=content.charCodeAt(i); bytes[i*2]=char & 0xff; bytes[i*2+1]=char>>>8; }
  return bytes;
}
