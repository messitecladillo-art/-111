import type { ResultSnapshot } from './research-quality.ts';
import { digestText, parseResultSnapshot, resultPayload } from './research-quality.ts';
import { forceLayout, louvain } from './topic-lab/network.ts';
import { mixColorCss } from './ram-sem-figure.ts';

export type CooccurrenceEntry = { word: string; weight: number; category?: string; cluster?: number };
export type CooccurrenceLink = { source: string; target: string; strength: number };
type Node = { label: string; weight: number; cluster: number };
type Edge = [number, number, number];
type Network = { nodes: Node[]; edges: Edge[] };
type Palette = { primary: string; secondary: string; opposite: string };
const MAX_TERMS = 48;
const key = (word: string) => word.trim().normalize('NFKC').toLowerCase().replace(/\s+/gu,' ');
const escape = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const FONT = 'Microsoft YaHei, Noto Sans CJK SC, Arial, sans-serif';

export async function buildCooccurrenceResultSnapshot(params: {
  id: string; title: string; words: readonly CooccurrenceEntry[]; links?: readonly CooccurrenceLink[];
  clusterLabels?: readonly string[]; classification?: ResultSnapshot['classification']; sourceName?: string;
  sourceHash?: string; documentCount?: number;
}): Promise<ResultSnapshot> {
  const unique = new Map<string, CooccurrenceEntry>();
  for (const entry of params.words) {
    const k = key(entry.word);
    if (k && Number.isFinite(entry.weight) && entry.weight > (unique.get(k)?.weight ?? 0)) unique.set(k,entry);
  }
  const words = [...unique.values()].sort((a,b)=>b.weight-a.weight || key(a.word).localeCompare(key(b.word),'zh-CN')).slice(0,MAX_TERMS);
  const ids = new Map(words.map((w,i)=>[key(w.word),i]));
  const pairs = new Map<number,Edge>();
  for (const link of params.links ?? []) {
    const i=ids.get(key(link.source)), j=ids.get(key(link.target));
    if (i===undefined || j===undefined || i===j || !Number.isFinite(link.strength) || link.strength<=0) continue;
    const a=Math.min(i,j), b=Math.max(i,j), id=a*MAX_TERMS+b;
    // The caller supplies an aggregate for an unordered pair, so a reverse copy is not a second observation.
    if (link.strength>(pairs.get(id)?.[2] ?? 0)) pairs.set(id,[a,b,link.strength]);
  }
  const edges=[...pairs.values()].sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  const groups=louvain(words.length,edges);
  const neighbors=words.map(()=>[] as Array<[number,number]>);
  for(const [a,b,w] of edges){neighbors[a].push([b,w]);neighbors[b].push([a,w]);}
  const rows=words.map((word,i)=>{
    const explicit=word.cluster;
    const c=neighbors[i].length ? (Number.isInteger(explicit) && explicit! >= 0 && explicit! < 1000 ? explicit! : groups[i]) : -1;
    const adjacent=neighbors[i].sort((a,b)=>b[1]-a[1] || a[0]-b[0]);
    return [word.word.trim(),word.weight,adjacent.reduce((s,p)=>s+p[1],0), c<0?'无实测连线':(params.clusterLabels?.[c] || '词群 '+(c+1)),
      adjacent.slice(0,3).map(p=>words[p[0]].word).join('、'),JSON.stringify({v:2,c,e:adjacent.filter(p=>p[0]>i)})];
  });
  const clusterCount=new Set(rows.filter((_,i)=>neighbors[i].length).map(row=>JSON.parse(String(row[5])).c)).size;
  const metrics=[{label:'共现节点数',value:words.length},{label:'共现连边数',value:edges.length},{label:'主题聚类数',value:clusterCount}];
  if (params.documentCount!==undefined && Number.isSafeInteger(params.documentCount) && params.documentCount>=0)
    metrics.push({label:'语料条数',value:params.documentCount});
  const warnings=['连线只包含已登记词对。节点权重与连线权重的口径见来源说明。'];
  if (!edges.length) warnings.push('当前只有词项权重，缺少可定位的共现词对。');
  if (unique.size>words.length) warnings.push('保留权重最高的 '+words.length+' 个词及其内部连线。');
  const sourceHash=params.sourceHash ?? await digestText(JSON.stringify({rows,metrics}));
  const sample=params.documentCount ?? words.length;
  const unsigned=parseResultSnapshot({id:params.id,title:params.title,method:'cooccurrence',sourceName:params.sourceName??'导入的词项与词对',
    sourceUrl:'',sourceHash,resultHash:'0'.repeat(64),classification:params.classification??'user_provided',n:sample,total:sample,
    headers:['词项','出现权重','总连线权重','词群','主要共现词','拓扑结构'],rows,metrics,warnings});
  return {...unsigned,resultHash:await digestText(JSON.stringify(resultPayload(unsigned)))};
}

export function readCooccurrenceNetwork(result:ResultSnapshot):Network|null {
  if(result.method!=='cooccurrence' || result.rows.length>MAX_TERMS)return null;
  const nodes:Node[]=[], edges:Edge[]=[];
  for(const [i,row] of result.rows.entries()) {
    let meta;
    try{meta=JSON.parse(String(row[5]));}catch{return null;}
    if(meta?.v!==2 || !Number.isInteger(meta.c) || meta.c< -1 || meta.c>=1000 || !Array.isArray(meta.e) ||
      typeof row[0]!=='string' || typeof row[1]!=='number' || row[1]<=0)return null;
    nodes.push({label:row[0],weight:row[1],cluster:meta.c});
    for(const pair of meta.e) {
      if(!Array.isArray(pair)||pair.length!==2)return null;
      const [j,w]=pair;
      if(!Number.isInteger(j)||j<=i||j>=result.rows.length||!Number.isFinite(w)||w<=0)return null;
      edges.push([i,j,w]);
    }
  }
  return {nodes,edges};
}

function position(network:Network) {
  const {nodes,edges}=network;
  const groupIds=[...new Set(nodes.map(n=>n.cluster))];
  const groups=nodes.map(n=>groupIds.indexOf(n.cluster));
  return forceLayout(nodes.length,edges,groups,13,270);
}

/** Lossless VOSviewer Online JSON. No remote upload is needed to create the file. */
export function vosviewerFile(result:ResultSnapshot) {
  const network=readCooccurrenceNetwork(result);
  if(!network || !network.nodes.length)throw Error('请先用有来源的词项和词对重新生成网络。');
  const positions=position(network);
  const totals=network.nodes.map(()=>0);
  for(const [a,b,w] of network.edges){totals[a]+=w;totals[b]+=w;}
  const title = (result.classification === 'simulated' ? '模拟语料 · ' : '') + result.title;
  const description = '来源：' + escape(result.sourceName);
  return {info: {title, description}, network:{items:network.nodes.map((node,i)=>({id:i+1,label:node.label,
    x:positions[i].x-.5,y:.5-positions[i].y,...(node.cluster>=0?{cluster:node.cluster+1}:{}),
    weights:{Occurrences:node.weight,'Total link strength':totals[i]}})),
    links:network.edges.map(([a,b,w])=>({source_id:a+1,target_id:b+1,strength:w}))}};
}

function labelWidth(text:string,font:number) {
  return [...text].reduce((w,ch)=>w+(/[\x20-\x7E]/u.test(ch)?0.62:1),0)*font;
}
function displayLabel(value:string,font:number,budget:number) {
  if(labelWidth(value,font)<=budget)return value;
  let text='', width=font;
  for(const ch of value){
    width+=labelWidth(ch,font);
    if(width>budget)break;
    text+=ch;
  }
  return text+'…';
}
type Box={x:number;y:number;w:number;h:number};
const overlaps=(a:Box,b:Box)=>Math.abs(a.x-b.x)*2<a.w+b.w && Math.abs(a.y-b.y)*2<a.h+b.h;

/** Local weighted force layout, independent of the VOSviewer executable. */
export function renderCooccurrenceNetwork(result:ResultSnapshot,ink:Palette) {
  const graph=readCooccurrenceNetwork(result);
  const start='<svg xmlns="http://www.w3.org/2000/svg" width="996" height="560" viewBox="0 0 996 560"><rect width="996" height="560" fill="#FFFFFF"/>';
  const text=(x:number,y:number,value:string,size:number,color:string,anchor='start',bold=false)=>
    '<text x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" fill="'+color+'" text-anchor="'+anchor+'" style="font-family:'+FONT+';font-size:'+size+'px;font-weight:'+(bold?700:400)+'">'+escape(value)+'</text>';
  if(!graph || !graph.nodes.length) {
    return start+text(498,278,graph?'当前语料没有可绘制的词项':'旧版网络缺少可核验的连线来源',22,'#364751','middle')+
      text(498,313,'请导入逐条语料或已核对的词项与词对，重新计算。',17,'#536471','middle')+'</svg>';
  }
  const {nodes,edges}=graph, pos=position(graph);
  const max=Math.max(...nodes.map(n=>n.weight)), maxLink=Math.max(1,...edges.map(e=>e[2]));
  const anchors = [ink.primary, ink.secondary, ink.opposite];
  const colors = [...anchors, ...anchors.map(c => mixColorCss(c,'#FFFFFF',.26)), ...anchors.map(c => mixColorCss(c,'#121212',.33))];
  const labelInk = mixColorCss(ink.primary,'#121212',.58);
  const neutral = mixColorCss(ink.primary,'#929292',.7);
  const clusterIds=[...new Set(nodes.filter(n=>n.cluster>=0).map(n=>n.cluster))];
  const color=(c:number)=>c<0?neutral:colors[clusterIds.indexOf(c)%colors.length];
  const p=nodes.map((n,i)=>({x:94+pos[i].x*808,y:62+pos[i].y*387,r:5+13*Math.sqrt(n.weight/max)}));
  const body:string[]=[];
  const sortedEdges=edges.slice().sort((a,b)=>b[2]-a[2]||a[0]-b[0]||a[1]-b[1]);
  const draw=sortedEdges.slice(0,Math.max(100,3*nodes.length));
  for(const [a,b,w] of draw.slice().reverse()) {
    const u=p[a],v=p[b],t=Math.sqrt(w/maxLink), same=nodes[a].cluster===nodes[b].cluster;
    const mx=(u.x+v.x)/2-(v.y-u.y)*.055,my=(u.y+v.y)/2+(v.x-u.x)*.055;
    body.push('<path d="M'+u.x.toFixed(1)+' '+u.y.toFixed(1)+' Q'+mx.toFixed(1)+' '+my.toFixed(1)+' '+v.x.toFixed(1)+' '+v.y.toFixed(1)+'" fill="none" stroke="'+(same?color(nodes[a].cluster):neutral)+'" stroke-width="'+(.6+2.6*t).toFixed(2)+'" stroke-opacity="'+(.15+.38*t).toFixed(2)+'"><title>'+escape(nodes[a].label+' × '+nodes[b].label+' · 共现权重 '+w)+'</title></path>');
  }
  for(const [i,n] of nodes.entries()){
    const {x,y,r}=p[i];
    body.push('<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="'+r.toFixed(1)+'" fill="'+color(n.cluster)+'" fill-opacity=".89" stroke="#FFFFFF" stroke-width="1.5"><title>'+escape(n.label+' · 权重 '+n.weight)+'</title></circle>');
  }
  const occupied=p.map(n=>({x:n.x,y:n.y,w:n.r*2+2,h:n.r*2+2}));
  let shown=0;
  for(const [i,n] of nodes.entries()){
    const point=p[i],font=Math.round(14+6*Math.sqrt(n.weight/max));
    const label=displayLabel(n.label,font,nodes.length>24?175:230);
    const width=labelWidth(label,font)+8,h=font+7;
    const dx=point.r+width/2+3, dy=point.r+h/2+2;
    const spots=[[0,-dy],[0,dy],[dx,0],[-dx,0],[dx*.75,-dy],[-dx*.75,-dy],[dx*.75,dy],[-dx*.75,dy]];
    const box=spots.map(([x,y])=>({x:point.x+x,y:point.y+y,w:width,h})).find(b=>b.x>=b.w/2+8&&b.x<=988-b.w/2&&b.y>=b.h/2+8&&b.y<482-b.h/2&&!occupied.some(o=>overlaps(b,o)));
    if(!box)continue;
    occupied.push(box);shown++;
    const y=box.y+font*.32;
    body.push('<g><title>'+escape(n.label)+'</title><text x="'+box.x.toFixed(1)+'" y="'+y.toFixed(1)+'" text-anchor="middle" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round" style="font-family:'+FONT+';font-size:'+font+'px;font-weight:'+(i<4?700:400)+'">'+escape(label)+'</text>'+
      text(box.x,y,label,font,labelInk,'middle',i<4)+'</g>');
  }
  body.push('<path d="M28 504 H968" fill="none" stroke="'+mixColorCss(ink.primary,'#FFFFFF',.78)+'" stroke-width="1"/>');
  const counts=(result.classification==='simulated'?'模拟语料  ·  ':'')+nodes.length+' 个词  ·  '+edges.length+' 条共现关系'+(draw.length<edges.length?'（图中显示 '+draw.length+' 条）':'')+(shown<nodes.length?'  ·  标注 '+shown+' 个词':'');
  body.push(text(30,536,counts,16,labelInk,'start',true));
  body.push(text(966,536,edges.length?'点大小表示权重，线宽表示共现强度，颜色区分词群':'尚无实测词对，当前仅显示独立词项',15,labelInk,'end'));
  return start+body.join('')+'</svg>';
}
