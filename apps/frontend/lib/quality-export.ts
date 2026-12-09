import { currentSectionIllustration } from './page-art-schema.ts';
import {figureInk,resolveFrameInk,slideObjectInk} from './figure-palette.ts';
import {chartData, resultFor, verifyResearchQuality, findingNeedsReview, findingSignature, type ReportBlock, type ResultSnapshot, type SlideObject} from './research-quality.ts';
import type {EditorContent} from './editor-model.ts';
import {getVectorPrimitives} from './vector-assets.ts';
import {assertTrueVector} from './vector-svg.ts';
import {blockLabel, numberedCaption, referenceSegments, resolveReferences, type BlockLabel} from './report-numbering.ts';
import {columnWeights, figureCountLabel, isExhibitNote, isLongProseColumn, isShortNumericColumn, presentResult, sectionNotes, sourceLine, tableSpans} from './report-tables.ts';
import {splitInlineBold, stripInlineBold} from './inline-emphasis.ts';
import {splitInlineMath} from './inline-math.ts';
import {figureFor,reportFigureSVG,assertFormalFigureCapacity,reportSeriesColors,defaultProjectVisualStyle,percentSeries,type ReportFigure} from './report-figure.ts';
import {reportPart} from './report-format.ts';
import {sectionIllustrationBytes, sectionIllustrationDataUrl} from './page-art.ts';
import {normalizeAcademicPunctuation, normalizePaperProse} from './typography.ts';
import type PptxGenJS from 'pptxgenjs';
export {assertTrueVector};
const METHOD_COLON_LEAD_RE=/^(?:（[0-9一二三四五六七八九十]+）\s*)?((?:Cronbach(?:'s)?\s*α\s*)?(?:信度(?:检验|分析)|效度(?:检验|分析)|探索性因子分析|验证性因子分析|结构方程模型|多元线性回归|二元\s*Logistic\s*回归|多分类\s*Logistic\s*回归|有序\s*Logistic\s*回归|Logistic\s*回归|卡方检验|独立样本\s*t\s*检验|单因素方差分析|Kruskal[-–—]Wallis(?:\s*H)?\s*检验|Mann[-–—]Whitney(?:\s*U)?\s*检验|Spearman\s*秩相关(?:分析)?|Pearson\s*相关(?:分析)?|K[-–—]?means\s*聚类(?:分析)?|系统聚类(?:分析)?|潜在剖面分析|IPA\s*(?:四象限|重要性[—－-]绩效)?分析|KANO\s*模型(?:分析)?|熵权\s*TOPSIS\s*(?:分析|评价)|层次分析法))[：:]\s*(?=\S)/iu;
const HEX_COLOR_TOKEN_RE=/#[0-9A-Fa-f]{3,8}\b/gu;
export const smoothBodyMethodLead=(line:string)=>line.replace(METHOD_COLON_LEAD_RE,(_whole,method:string)=>`结合${method.trim()}结果，`);
export function sanitizeExportAltText(raw:string,fallback='统计图表'):string{
 const cleaned=normalizeAcademicPunctuation(stripInlineBold(raw)).replace(HEX_COLOR_TOKEN_RE,'').replace(/\([\s/／·、,，;；:：|+—–-]*\)|（[\s/／·、,，;；:：|+—–-]*）/gu,'').replace(/\s+/gu,' ').replace(/^[；;，,：:·\s]+|[；;，,：:\s]+$/gu,'').trim();
 if(cleaned)return cleaned;
 return normalizeAcademicPunctuation(stripInlineBold(fallback)).replace(HEX_COLOR_TOKEN_RE,'').trim()||'统计图表';
}
const unescapeXmlAttr=(v:string)=>v.replace(/&(?:quot|apos|lt|gt|amp);/g,m=>({'&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>','&amp;':'&'})[m]!);
export function ensureXmlDescr(xmlText:string,kind:'docx'|'pptx',altByObjectName?:ReadonlyMap<string,string>):string{
 if(kind==='docx'){
  return xmlText.replace(/<wp:docPr\b([^>]*?)(\/?>)/g,(_full,attrs:string,close:string)=>{
   const existing=/\bdescr="([^"]*)"/.exec(attrs);
   const titleAttr=/\btitle="([^"]*)"/.exec(attrs);
   const nameAttr=/\bname="([^"]*)"/.exec(attrs);
   const fallback=titleAttr?.[1]?unescapeXmlAttr(titleAttr[1]):nameAttr?.[1]==='cover-image'?'调查研究报告封面':nameAttr?.[1]==='frame-image'?'页面四周的装饰页框':'报告统计配图';
   const clean=xml(sanitizeExportAltText(existing?unescapeXmlAttr(existing[1]):'',fallback));
   const nextAttrs=existing?attrs.replace(/\bdescr="[^"]*"/,`descr="${clean}"`):`${attrs} descr="${clean}"`;
   return `<wp:docPr${nextAttrs}${close}`;
  });
 }
 return xmlText.replace(/<p:(nvPicPr|nvGraphicFramePr|nvSpPr|nvGrpSpPr)>(\s*)<p:cNvPr\b([^>]*?)(\/?>)/g,(_full,parentTag:string,ws:string,attrs:string,close:string)=>{
  const nameMatch=/\bname="([^"]*)"/.exec(attrs);
  const existing=/\bdescr="([^"]*)"/.exec(attrs);
  const objName=nameMatch?unescapeXmlAttr(nameMatch[1]):'';
  const tagFallback=parentTag==='nvPicPr'?'幻灯片统计配图':parentTag==='nvGraphicFramePr'?'幻灯片统计图表与数据表':parentTag==='nvGrpSpPr'?'幻灯片版面画布':'幻灯片版式图形元素';
  const rawCandidate=altByObjectName?.get(objName)||(existing?unescapeXmlAttr(existing[1]):'');
  const clean=xml(sanitizeExportAltText(rawCandidate,tagFallback));
  const nextAttrs=existing?attrs.replace(/\bdescr="[^"]*"/,`descr="${clean}"`):`${attrs} descr="${clean}"`;
  return `<p:${parentTag}>${ws}<p:cNvPr${nextAttrs}${close}`;
 });
}
export const evidenceLabel=(r:ResultSnapshot)=>normalizeAcademicPunctuation(r.method==='ahp'?`数据源自${r.sourceName}（${r.n} 项准则）`:r.method==='sampling-frame'?`依据本研究抽样设计${r.warnings.length?'；'+r.warnings.join('；'):''}`:`数据源自${r.sourceName}${r.sourceUrl?' · '+r.sourceUrl:''}，${figureCountLabel(r) ?? `有效样本 n=${r.n} / ${r.total}`}（${r.classification==='simulated'?'模拟数据':r.classification==='public'?'公开数据':'用户提供数据'}）${r.warnings.length?'；'+r.warnings.join('；'):''}`);
export const valueText=(v:string|number|null)=>v===null?'—':typeof v==='number'?String(Number(v.toFixed(3))):v;
export const chartNumberFormat=(values:number[])=>values.every(Number.isInteger)?'0':'0.000';
export function assertTableRows(r:ResultSnapshot){if(!r.rows.length)throw Error(`表格“${normalizeAcademicPunctuation(r.title)}”没有数据行，请调整筛选或共同应答范围后重新计算，或移除该表格。`);}
export function assertFindingReferences(c:EditorContent){for(const section of c.report)for(const id of section.findingIds??[]){const finding=c.quality?.findings.find(f=>f.id===id);if(!finding)throw Error(`章节引用的研究发现（${id}）不存在。`);if(!c.quality||findingNeedsReview(finding,c.quality))throw Error(`章节引用的研究发现（${id}）尚待复核。`);if(section.findingSnapshots?.[id]!==findingSignature(finding))throw Error('发现内容已更新，请核对章节并更新关联。');}}
export async function validateQuality(c:EditorContent){if(c.quality)await verifyResearchQuality(c.quality);for(const figure of c.figures??[])figureFor(c,figure.id);}
const figureCell=(value:string|number|null,figure?:ReportFigure|null)=>typeof value==='number'&&figure?String(Number(value.toFixed(figure.style.decimals))):valueText(value);
const xml=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]!);
const b64=(bytes:Uint8Array)=>btoa(Array.from(bytes,v=>String.fromCharCode(v)).join(''));
export const svgURI=(svg:string)=>`data:image/svg+xml;base64,${b64(new TextEncoder().encode(assertTrueVector(svg)))}`;
export function chartSVG(r:ResultSnapshot,column:number,color='#255D87'){
 if(!/^#[a-fA-F0-9]{6}$/.test(color))throw Error('图表颜色无效。');const {labels,values}=chartData(r,column);if(labels.length>16||values.some(v=>Math.abs(v)>1e12))throw Error('图表类别或数值范围过大，请分拆或转换计量单位。');const min=Math.min(0,...values),max=Math.max(0,...values),span=max-min||1,slot=840/labels.length;
 const y=(v:number)=>40+(max-v)/span*510;
 const parts=['<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700"><rect width="1000" height="700" fill="white"/>','<path d="M110 40V550H970" stroke="#334155" fill="none"/>'];
 for(let i=0;i<=4;i++){const v=min+span*i/4;parts.push(`<text x="96" y="${y(v)+7}" font-family="sans-serif" font-size="30" text-anchor="end">${xml(valueText(v))}</text>`);}
 labels.forEach((label,i)=>{const x=110+slot*(i+.5);parts.push(`<rect x="${110+slot*(i+.15)}" y="${Math.min(y(values[i]),y(0))}" width="${slot*.7}" height="${Math.abs(y(values[i])-y(0))}" fill="${color}"/><text x="${x}" y="${y(values[i])-10}" font-family="sans-serif" font-size="30" text-anchor="middle">${xml(valueText(values[i]))}</text><text x="${x}" y="582" font-family="sans-serif" font-size="28" text-anchor="middle" transform="rotate(-35 ${x} 582)">${xml(normalizeAcademicPunctuation(label))}</text>`);});
 return assertTrueVector(parts.join('')+'</svg>');
}
export type SvgPreviewRenderer=(svg:string)=>Promise<Uint8Array>;
async function preview(svg:string){
 // SVG remains authoritative; compatibility previews must be genuinely rendered at the figure's own size.
 if(typeof document==='undefined')throw Error('SVG 兼容预览需要渲染器，请在浏览器导出或提供 SVG 渲染器。');
 const size=/<svg\b[^>]*?\bwidth="(\d+(?:\.\d+)?)"[^>]*?\bheight="(\d+(?:\.\d+)?)"/.exec(svg),width=Math.round(Number(size?.[1]??1000)),height=Math.round(Number(size?.[2]??700));
 const image=new Image();image.src=svgURI(svg);await image.decode();const canvas=document.createElement('canvas');canvas.width=width*2;canvas.height=height*2;const ctx=canvas.getContext('2d');if(!ctx)throw Error('兼容预览生成失败。');ctx.drawImage(image,0,0,width*2,height*2);return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
}

/** Office Math cannot be built through docx's API; formulas travel as placeholder runs and are swapped in after packing. */
export type MathSlot={omml:string;display:boolean};
export const mathPlaceholder=(index:number)=>`§§OMML${index}§§`;
/** `section` is the ID of the section being written; captions look their numbers up by section and block. */
export type WordContext={labels:Map<string,BlockLabel>;math:MathSlot[];where:string;section:string;citations:ReadonlyMap<string,number>;usedResults?:ResultSnapshot[];deferNotes?:boolean};
/** A4 text width (210 mm − 2 × 31.8 mm) in twentieths of a point, and in pixels for images. */
export const TEXT_WIDTH={twips:8300,px:553} as const;
/** Matches PaperPages.module.css:109 `max-block-size: 98mm` at 96 CSS px/in (~370 px). */
const MAX_WORD_FIGURE_HEIGHT_PX=Math.round((98/25.4)*96);
function fitWordFigurePx(intrinsicWidth:number,intrinsicHeight:number):{width:number;height:number}{
 const safeW=Math.max(1,intrinsicWidth),safeH=Math.max(1,intrinsicHeight);
 let width:number=TEXT_WIDTH.px;
 let height=Math.max(1,Math.round(TEXT_WIDTH.px*safeH/safeW));
 if(height>MAX_WORD_FIGURE_HEIGHT_PX){
  height=MAX_WORD_FIGURE_HEIGHT_PX;
  width=Math.max(1,Math.round(height*safeW/safeH));
 }
 return {width,height};
}
type ReportFigureSvgRenderer=(
 value:ReportFigure,
 style:ReturnType<typeof defaultProjectVisualStyle>,
 projectInk?:ReturnType<typeof figureInk>,
 options?:{omitTitle?:boolean},
)=>string;
const renderReportFigureSvg:ReportFigureSvgRenderer=reportFigureSVG;
export {splitInlineMath, splitInlineBold};
const BOLD_BODY_FONT={ascii:'Times New Roman',hAnsi:'Times New Roman',eastAsia:'宋体',cs:'Times New Roman',hint:'eastAsia'} as const;

const PPTX_SUPERSCRIPTS:Record<string,string>={'0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾',n:'ⁿ',i:'ⁱ',T:'ᵀ','*':'*'};
const PPTX_SUBSCRIPTS:Record<string,string>={'0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'⁶','7':'⁷','8':'⁸','9':'₉','+':'₊','-':'₋','=':'₌','(':'₍',')':'₎',a:'ₐ',e:'ₑ',h:'ₕ',i:'ᵢ',j:'ⱼ',k:'ₖ',l:'ₗ',m:'ₘ',n:'ₙ',o:'ₒ',p:'ₚ',r:'ᵣ',s:'ₛ',t:'ₜ',u:'ᵤ',v:'ᵥ',x:'ₓ'};
const PPTX_GREEK_RULES:ReadonlyArray<[RegExp,string]>=[
 [/\\alpha(?![A-Za-z])/gu,'α'],[/\\beta(?![A-Za-z])/gu,'β'],[/\\gamma(?![A-Za-z])/gu,'γ'],[/\\Gamma(?![A-Za-z])/gu,'Γ'],
 [/\\delta(?![A-Za-z])/gu,'δ'],[/\\Delta(?![A-Za-z])/gu,'Δ'],[/\\varepsilon(?![A-Za-z])|\\epsilon(?![A-Za-z])/gu,'ε'],[/\\zeta(?![A-Za-z])/gu,'ζ'],
 [/\\eta(?![A-Za-z])/gu,'η'],[/\\vartheta(?![A-Za-z])|\\theta(?![A-Za-z])/gu,'θ'],[/\\Theta(?![A-Za-z])/gu,'Θ'],[/\\iota(?![A-Za-z])/gu,'ι'],
 [/\\kappa(?![A-Za-z])/gu,'κ'],[/\\lambda(?![A-Za-z])/gu,'λ'],[/\\Lambda(?![A-Za-z])/gu,'Λ'],[/\\mu(?![A-Za-z])/gu,'μ'],
 [/\\nu(?![A-Za-z])/gu,'ν'],[/\\xi(?![A-Za-z])/gu,'ξ'],[/\\Xi(?![A-Za-z])/gu,'Ξ'],[/\\pi(?![A-Za-z])/gu,'π'],[/\\Pi(?![A-Za-z])/gu,'Π'],
 [/\\varrho(?![A-Za-z])|\\rho(?![A-Za-z])/gu,'ρ'],[/\\varsigma(?![A-Za-z])|\\sigma(?![A-Za-z])/gu,'σ'],[/\\Sigma(?![A-Za-z])/gu,'Σ'],
 [/\\tau(?![A-Za-z])/gu,'τ'],[/\\upsilon(?![A-Za-z])/gu,'υ'],[/\\varphi(?![A-Za-z])|\\phi(?![A-Za-z])/gu,'φ'],[/\\Phi(?![A-Za-z])/gu,'Φ'],
 [/\\chi(?![A-Za-z])/gu,'χ'],[/\\psi(?![A-Za-z])/gu,'ψ'],[/\\Psi(?![A-Za-z])/gu,'Ψ'],[/\\omega(?![A-Za-z])/gu,'ω'],[/\\Omega(?![A-Za-z])/gu,'Ω'],
 [/\\ell(?![A-Za-z])/gu,'ℓ'],
];
const PPTX_OP_RULES:ReadonlyArray<[RegExp,string]>=[
 [/\\leqslant(?![A-Za-z])|\\leq?(?![A-Za-z])/gu,'≤'],[/\\geqslant(?![A-Za-z])|\\geq?(?![A-Za-z])/gu,'≥'],[/\\neq?(?![A-Za-z])/gu,'≠'],
 [/\\approx(?![A-Za-z])/gu,'≈'],[/\\equiv(?![A-Za-z])/gu,'≡'],[/\\thicksim(?![A-Za-z])|\\sim(?![A-Za-z])/gu,'~'],
 [/\\pm(?![A-Za-z])/gu,'±'],[/\\mp(?![A-Za-z])/gu,'∓'],[/\\times(?![A-Za-z])/gu,'×'],[/\\div(?![A-Za-z])/gu,'÷'],
 [/\\cdot(?![A-Za-z])/gu,'·'],[/\\ast(?![A-Za-z])/gu,'*'],[/\\notin(?![A-Za-z])/gu,'∉'],[/\\in(?![A-Za-z])/gu,'∈'],
 [/\\subseteq(?![A-Za-z])/gu,'⊆'],[/\\subset(?![A-Za-z])/gu,'⊂'],
 [/\\longrightarrow(?![A-Za-z])|\\rightarrow(?![A-Za-z])|\\to(?![A-Za-z])/gu,'→'],[/\\leftarrow(?![A-Za-z])/gu,'←'],
 [/\\Leftrightarrow(?![A-Za-z])|\\leftrightarrow(?![A-Za-z])/gu,'↔'],[/\\Rightarrow(?![A-Za-z])/gu,'⇒'],
 [/\\infty(?![A-Za-z])/gu,'∞'],[/\\partial(?![A-Za-z])/gu,'∂'],[/\\nabla(?![A-Za-z])/gu,'∇'],
 [/\\sum(?![A-Za-z])/gu,'∑'],[/\\prod(?![A-Za-z])/gu,'∏'],[/\\mid(?![A-Za-z])/gu,'|'],
 [/\\%/gu,'%'],[/\\‰/gu,'‰'],[/\\_/gu,'_'],
 [/\\(?:,|;|:|!|quad(?![A-Za-z])|qquad(?![A-Za-z]))/gu,' '],
];

export function texToSlideUnicode(tex:string):string{
 let out=tex.trim().replace(/\\(?:left|right|[bB]igl|[bB]igr|[bB]ig)(?![A-Za-z])/gu,'');
 const wrapperRe=/\\(?:text|mathrm|mathbf|mathit|mathsf|mathcal|mathbbm?|mathfrak|operatorname|boldsymbol)\{([^{}]*)\}/gu;
 while(wrapperRe.test(out)){wrapperRe.lastIndex=0;out=out.replace(wrapperRe,'$1');}
 for(const [re,rep] of PPTX_GREEK_RULES)out=out.replace(re,rep);
 out=out.replace(/\\(?:widehat|hat)\{\s*([A-Za-z\u0370-\u03ffℓ])\s*\}/gu,'$1\u0302');
 out=out.replace(/\\(?:overline|bar)\{\s*([A-Za-z\u0370-\u03ffℓ])\s*\}/gu,'$1\u0304');
 out=out.replace(/\\(?:widetilde|tilde)\{\s*([A-Za-z\u0370-\u03ffℓ])\s*\}/gu,'$1\u0303');
 out=out.replace(/\\sqrt\{([^{}]+)\}/gu,(_,inner:string)=>{const t=inner.trim();return /^[A-Za-z0-9\u0370-\u03ff]+$/u.test(t)?`√${t}`:`√(${t})`;});
 const fracRe=/\\frac\{([^{}]+)\}\{([^{}]+)\}/gu;
 while(fracRe.test(out)){
  fracRe.lastIndex=0;
  out=out.replace(fracRe,(_,a:string,b:string)=>/^[A-Za-z0-9.\u0370-\u03ff]+$/u.test(a.trim())&&/^[A-Za-z0-9.\u0370-\u03ff]+$/u.test(b.trim())?`${a.trim()}/${b.trim()}`:`(${a.trim()})/(${b.trim()})`);
 }
 for(const [re,rep] of PPTX_OP_RULES)out=out.replace(re,rep);
 out=out.replace(/\^\{\s*([0-9+\-=()niT*]+)\s*\}/gu,(_,s:string)=>[...s].map(ch=>PPTX_SUPERSCRIPTS[ch]??ch).join(''));
 out=out.replace(/\^([0-9+\-=niT*])/gu,(_,ch:string)=>PPTX_SUPERSCRIPTS[ch]??`^${ch}`);
 out=out.replace(/_\{\s*([0-9+\-=()aehijklmnoprstuvx]+)\s*\}/gu,(_,s:string)=>[...s].map(ch=>PPTX_SUBSCRIPTS[ch]??ch).join(''));
 out=out.replace(/_\{\s*([^{}]+?)\s*\}/gu,'($1)');
 out=out.replace(/_([0-9aehijklmnoprstuvx])/gu,(_,ch:string)=>PPTX_SUBSCRIPTS[ch]??`_${ch}`);
 out=out.replace(/[{}]/gu,'').replace(/\\([A-Za-z]+)/gu,'$1');
 out=out.replace(/\s*(<=|>=|!=|[=≤≥≠≈<>])\s*/gu,(_,op:string)=>{
  const mapped=op==='<='?'≤':op==='>='?'≥':op==='!='?'≠':op;
  return ` ${mapped} `;
 });
 return out.replace(/\$/gu,'').replace(/\s+/gu,' ').trim();
}

export function formatPptxInlineMath(raw:string):string{
 if(!raw)return '';
 const displayCleaned=raw.replace(/\$\$([\s\S]+?)\$\$/gu,(_,tex:string)=>texToSlideUnicode(tex));
 const parts=splitInlineMath(displayCleaned);
 return parts.map(p=>p.math?texToSlideUnicode(p.text):p.text.replace(/\$/gu,'')).join('');
}

const STAT_LEADING_SEP_RE=/^[,，;；。:：!！?？、)）\]｝》”’]/u;
const STAT_P_SIG_RE=/^[pP]\s*(?:[<≤=＜]|&lt;|值\s*[<≤=＜])/u;
const STAT_TRAILING_DEC_RE=/\d\.\d+%?$/u;
const STAT_TRAILING_NUM_RE=/\d%?$/u;
const MEANINGFUL_BOLD_CHAR_RE=/[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF\u4E00-\u9FFF]/u;

function stripNonStatisticalOrphanDoubleStars(plain:string):string{
 if(!plain.includes('**'))return plain;
 let out='',i=0;
 while(i<plain.length){
  if(plain[i]!=='*'){out+=plain[i++];continue;}
  let end=i;while(end<plain.length&&plain[end]==='*')end++;
  const count=end-i;
  if(count===2){
   const before=plain.slice(Math.max(0,i-16),i);
   const after=plain.slice(end,end+16).trimStart();
   if(STAT_TRAILING_NUM_RE.test(before)||STAT_P_SIG_RE.test(after)){out+='**';}
  }else{
   out+=plain.slice(i,end);
  }
  i=end;
 }
 return out;
}

export type CrossMathBoldToken=
 |{kind:'plain';text:string;bold:boolean}
 |{kind:'math';tex:string;bold:boolean}
 |{kind:'cite';text:string;bold:boolean};

type StreamAtom=
 |{type:'char';ch:string}
 |{type:'math';tex:string}
 |{type:'cite';text:string};

/**
 * State-machine tokenizer tracking balanced `**...**` emphasis across `$...$` inline math
 * and `[[引:...]]` citation tokens while preserving regression significance stars (`0.362***`, `0.158**`, `**p < 0.01`).
 */
export function splitCrossMathBoldTokens(segments:readonly {text:string;cite?:boolean}[]):CrossMathBoldToken[]{
 const items:StreamAtom[]=[];
 for(const seg of segments){
  if(seg.cite){items.push({type:'cite',text:seg.text});continue;}
  const displayCleaned=seg.text.replace(/\$\$([^\n]+?)\$\$/gu,'$$$1$$');
  for(const part of splitInlineMath(displayCleaned)){
   if(part.math)items.push({type:'math',tex:part.text});
   else for(const ch of part.text)items.push({type:'char',ch});
  }
 }

 const plainBefore=(idx:number):string=>{
  let acc='';
  for(let k=idx-1;k>=0&&acc.length<16;k--){
   const it=items[k];
   if(it.type!=='char'||it.ch==='\n'||it.ch==='\r')break;
   acc=it.ch+acc;
  }
  return acc;
 };
 const plainAfter=(idx:number):string=>{
  let acc='';
  for(let k=idx;k<items.length&&acc.length<16;k++){
   const it=items[k];
   if(it.type!=='char'||it.ch==='\n'||it.ch==='\r')break;
   acc+=it.ch;
  }
  return acc;
 };

 const rawOut:CrossMathBoldToken[]=[];
 const pushPlain=(txt:string,bold:boolean)=>{
  const cleaned=stripNonStatisticalOrphanDoubleStars(txt);
  if(!cleaned)return;
  const last=rawOut.at(-1);
  if(last&&last.kind==='plain'&&last.bold===bold){last.text+=cleaned;return;}
  rawOut.push({kind:'plain',text:cleaned,bold});
 };
 const emitRange=(from:number,to:number,bold:boolean)=>{
  let buf='';
  for(let k=from;k<to;k++){
   const it=items[k];
   if(it.type==='char'){buf+=it.ch;}
   else{
    if(buf){pushPlain(buf,bold);buf='';}
    if(it.type==='math')rawOut.push({kind:'math',tex:it.tex,bold});
    else rawOut.push({kind:'cite',text:it.text,bold});
   }
  }
  if(buf)pushPlain(buf,bold);
 };

 let plainStart=0,i=0;
 while(i<items.length){
  const cur=items[i];
  if(cur.type!=='char'||cur.ch!=='*'){i++;continue;}
  let starEnd=i;
  while(starEnd<items.length&&items[starEnd].type==='char'&&(items[starEnd] as {type:'char';ch:string}).ch==='*')starEnd++;
  const starCount=starEnd-i;
  if(starCount!==2){i=starEnd;continue;}

  const nextItem=items[i+2];
  const beforeStr=plainBefore(i);
  const afterStr=plainAfter(i+2);
  const invalidOpener=
   !nextItem||
   (nextItem.type==='char'&&(/^[\s\r\n]/u.test(nextItem.ch)||STAT_LEADING_SEP_RE.test(nextItem.ch)))||
   (nextItem.type==='char'&&STAT_P_SIG_RE.test(afterStr))||
   STAT_TRAILING_DEC_RE.test(beforeStr)||
   (STAT_TRAILING_NUM_RE.test(beforeStr)&&nextItem.type==='char'&&/^[（(]/u.test(nextItem.ch));

  if(invalidOpener){i+=2;continue;}

  const contentStart=i+2;
  const maxEnd=Math.min(items.length,contentStart+120);
  let j=contentStart,matchedClose=-1,hasMeaningful=false;

  while(j<maxEnd){
   const it=items[j];
   if(it.type==='char'&&(it.ch==='\r'||it.ch==='\n'))break;
   if(it.type==='math'||it.type==='cite'){hasMeaningful=true;j++;continue;}
   if(it.ch==='*'){
    let closeEnd=j;
    while(closeEnd<items.length&&items[closeEnd].type==='char'&&(items[closeEnd] as {type:'char';ch:string}).ch==='*')closeEnd++;
    const cCount=closeEnd-j;
    if(cCount!==2){
     const prevBeforeStar=plainBefore(j);
     if(STAT_TRAILING_NUM_RE.test(prevBeforeStar)){j=closeEnd;continue;}
     break;
    }
    const prevItem=items[j-1];
    const prevIsWs=prevItem.type==='char'&&/\s/u.test(prevItem.ch);
    const afterCloseStr=plainAfter(closeEnd);
    if(!prevIsWs&&hasMeaningful&&!STAT_P_SIG_RE.test(afterCloseStr)){
     matchedClose=j;
    }
    break;
   }
   if(MEANINGFUL_BOLD_CHAR_RE.test(it.ch))hasMeaningful=true;
   j++;
  }

  if(matchedClose!==-1){
   if(i>plainStart)emitRange(plainStart,i,false);
   emitRange(contentStart,matchedClose,true);
   i=matchedClose+2;
   plainStart=i;
  }else{
   i+=2;
  }
 }
 if(plainStart<items.length)emitRange(plainStart,items.length,false);
 return rawOut;
}

export function buildPptxRichSpans(rawText:string):{text:string;bold:boolean}[]{
 const normalized=normalizePaperProse(rawText);
 const tokens=splitCrossMathBoldTokens([{text:normalized}]);
 const spans:{text:string;bold:boolean}[]=[];
 const append=(txt:string,bold:boolean)=>{
  if(!txt)return;
  const last=spans.at(-1);
  if(last&&last.bold===bold){last.text+=txt;return;}
  spans.push({text:txt,bold});
 };
 for(const tok of tokens){
  if(tok.kind==='math')append(texToSlideUnicode(tok.tex),tok.bold);
  else append(tok.text.replace(/\$/gu,''),tok.bold);
 }
 return spans;
}
/**
 * Characters that Word, under the East Asian font hint Chinese text carries, would set in the Chinese face although they
 * belong to Latin type: accented letters, Greek, superscripts, °, ±, ×, ÷, the en dash, the minus and comparison signs.
 * They get runs of their own in Times New Roman, so "Cramér", "α", "χ²" and "2×2" keep their Western shapes;
 * Chinese quotation marks and dashes keep the Chinese face.
 */
const LATIN=/[\u00B0-\u00B3\u00B5\u00B9\u00C0-\u024F\u0370-\u03FF\u2013\u2070-\u209F\u2212\u2248\u2260\u2264\u2265]+/gu;
export function fontSegments(text:string):{text:string;latin:boolean}[]{
 const out:{text:string;latin:boolean}[]=[];let last=0;
 for(const m of text.matchAll(LATIN)){if(m.index>last)out.push({text:text.slice(last,m.index),latin:false});out.push({text:m[0],latin:true});last=m.index+m[0].length;}
 if(last<text.length||!out.length)out.push({text:text.slice(last),latin:false});
 return out;
}
/** Runs of one text, its Latin-only characters set in Times New Roman whatever the paragraph's Chinese face. */
export function textRuns(TextRun:typeof import('docx').TextRun,text:string,run:Record<string,unknown>={}){
 const font=run.font&&typeof run.font==='object'?run.font:{};
 return fontSegments(text).map(s=>new TextRun({...run,text:s.text,...(s.latin?{font:{...font,eastAsia:'Times New Roman',hint:'default'}}:{})}));
}
/** Text runs with figure references resolved, citations as superscript marks, `**…**` scan anchors bolded (including across `$…$`), and `$…$` turned into inline equations. */
export async function richRuns(text:string,ctx:WordContext,run:Record<string,unknown>={}){
 const {TextRun}=await import('docx');const {texProblem,texToOmml}=await import('./omml.ts');
 resolveReferences(text,ctx.labels,ctx.where,ctx.citations);
 const groups:{text:string;cite?:boolean}[]=[];
 for(const segment of referenceSegments(text,ctx.labels,ctx.citations)){const last=groups.at(-1);if(last&&!last.cite&&!segment.cite)last.text+=segment.text;else groups.push({text:segment.text,cite:segment.cite});}
 const normalizedGroups=groups.map(g=>g.cite?g:{text:normalizePaperProse(g.text)});
 const tokens=splitCrossMathBoldTokens(normalizedGroups);
 if(!tokens.length)return textRuns(TextRun,'',run);
 return tokens.flatMap(tok=>{
  if(tok.kind==='cite'){
   return [new TextRun({...run,...(tok.bold?{bold:true}:{}),text:tok.text,superScript:true})];
  }
  if(tok.kind==='math'){
   if(texProblem(tok.tex)!==null){
    return textRuns(TextRun,texToSlideUnicode(tok.tex),tok.bold?{font:BOLD_BODY_FONT,...run,bold:true}:run);
   }
   ctx.math.push({omml:texToOmml(tok.tex,false),display:false});
   return [new TextRun({...run,...(tok.bold?{bold:true}:{}),text:mathPlaceholder(ctx.math.length-1)})];
  }
  return textRuns(TextRun,tok.text,tok.bold?{font:BOLD_BODY_FONT,...run,bold:true}:run);
 });
}
/** Caption runs: resolves references, bolds `**…**` anchors (including across `$…$`), and typesets valid `$…$` inline equations, stripping unsupported `$` cleanly. */
async function captionRuns(text:string,ctx:WordContext,run:Record<string,unknown>={}){
 const {TextRun}=await import('docx');const {texProblem,texToOmml}=await import('./omml.ts');
 resolveReferences(text,ctx.labels,ctx.where,ctx.citations);
 const groups:{text:string;cite?:boolean}[]=[];
 for(const segment of referenceSegments(text,ctx.labels,ctx.citations)){const last=groups.at(-1);if(last&&!last.cite&&!segment.cite)last.text+=segment.text;else groups.push({text:segment.text,cite:segment.cite});}
 const normalizedGroups=groups.map(g=>g.cite?g:{text:normalizeAcademicPunctuation(g.text)});
 const tokens=splitCrossMathBoldTokens(normalizedGroups);
 if(!tokens.length)return textRuns(TextRun,'',run);
 return tokens.flatMap(tok=>{
  if(tok.kind==='cite'){
   return [new TextRun({...run,...(tok.bold?{bold:true}:{}),text:tok.text,superScript:true})];
  }
  if(tok.kind==='math'){
   if(texProblem(tok.tex)!==null){
    return textRuns(TextRun,texToSlideUnicode(tok.tex),tok.bold?{font:BOLD_BODY_FONT,...run,bold:true}:run);
   }
   ctx.math.push({omml:texToOmml(tok.tex,false),display:false});
   return [new TextRun({...run,...(tok.bold?{bold:true}:{}),text:mathPlaceholder(ctx.math.length-1)})];
  }
  return textRuns(TextRun,tok.text,tok.bold?{font:BOLD_BODY_FONT,...run,bold:true}:run);
 });
}

export type GfmColAlignment='left'|'center'|'right'|null;
export type MarkdownFlowSegment=
 |{kind:'line';line:string;lineIndex:number}
 |{kind:'heading';level:2|3|4;text:string;lineIndex:number}
 |{kind:'table';headers:string[];alignments:GfmColAlignment[];rows:string[][];startLineIndex:number;endLineIndex:number};

export function splitGfmTableRowCells(rawLine:string):string[]{
 let s=rawLine.trim();
 if(s.startsWith('|'))s=s.slice(1);
 if(s.endsWith('|')&&!s.endsWith('\\|'))s=s.slice(0,-1);
 const cells:string[]=[];
 let buf='',inMath=false;
 for(let i=0;i<s.length;i++){
  const ch=s[i];
  if(ch==='\\'&&i+1<s.length){
   const nx=s[i+1];
   if(nx==='|'){buf+='|';i++;continue;}
   buf+=ch+nx;i++;continue;
  }
  if(ch==='$'){inMath=!inMath;buf+=ch;continue;}
  if(ch==='|'&&!inMath){cells.push(buf.trim());buf='';continue;}
  buf+=ch;
 }
 cells.push(buf.trim());
 return cells;
}

function parseGfmDelimiterAlignments(rawLine:string,expectedCols:number):GfmColAlignment[]|null{
 const trimmed=rawLine.trim();
 if(!trimmed.includes('|'))return null;
 const cells=splitGfmTableRowCells(trimmed);
 if(cells.length!==expectedCols||(expectedCols<2&&!/^\|.*\|$/u.test(trimmed)))return null;
 if(!cells.every(c=>/^:?-{2,}:?$/u.test(c)))return null;
 return cells.map(c=>c.startsWith(':')&&c.endsWith(':')?'center':c.endsWith(':')?'right':c.startsWith(':')?'left':null);
}

export function parseMarkdownFlowSegments(rawLines:readonly string[]):MarkdownFlowSegment[]{
 const out:MarkdownFlowSegment[]=[];
 const hasMarkdownStructure=rawLines.some((l,idx)=>{
  const t=l.trim();
  if(/^#{1,4}\s+\S/u.test(t))return true;
  if(!t.includes('|')||idx+1>=rawLines.length)return false;
  const hCells=splitGfmTableRowCells(t);
  return hCells.length>=1&&parseGfmDelimiterAlignments(rawLines[idx+1],hCells.length)!==null;
 });

 let i=0;
 while(i<rawLines.length){
  const line=rawLines[i];
  const trimmed=line.trim();

  if(!trimmed){
   if(!hasMarkdownStructure)out.push({kind:'line',line,lineIndex:i});
   i++;
   continue;
  }

  const headingMatch=/^\s*(#{1,4})\s+(.+?)\s*#*$/u.exec(line);
  if(headingMatch){
   const hashes=headingMatch[1].length;
   const level=(hashes<=2?2:hashes===3?3:4) as 2|3|4;
   out.push({kind:'heading',level,text:headingMatch[2].trim(),lineIndex:i});
   i++;
   continue;
  }

  if(trimmed.includes('|')&&i+1<rawLines.length){
   const headerCells=splitGfmTableRowCells(trimmed);
   const alignments=headerCells.length>=1?parseGfmDelimiterAlignments(rawLines[i+1],headerCells.length):null;
   if(alignments&&headerCells.some(c=>c.length>0)){
    const colCount=headerCells.length;
    const dataRows:string[][]=[];
    let k=i+2;
    while(k<rawLines.length){
     const rowTrim=rawLines[k].trim();
     if(!rowTrim||/^#{1,6}\s+/u.test(rowTrim))break;
     if(!rowTrim.includes('|'))break;
     if(!rowTrim.startsWith('|')&&splitGfmTableRowCells(rowTrim).length!==colCount)break;
     if(parseGfmDelimiterAlignments(rowTrim,colCount)!==null){k++;continue;}
     const rawCells=splitGfmTableRowCells(rowTrim);
     const normalizedRow=
      rawCells.length===colCount
       ?rawCells
       :rawCells.length<colCount
        ?[...rawCells,...Array.from({length:colCount-rawCells.length},()=>'')]
        :[...rawCells.slice(0,colCount-1),rawCells.slice(colCount-1).join(' ｜ ')];
     dataRows.push(normalizedRow);
     k++;
    }
    out.push({
     kind:'table',
     headers:headerCells,
     alignments,
     rows:dataRows,
     startLineIndex:i,
     endLineIndex:k-1,
    });
    i=k;
    continue;
   }
  }

  out.push({kind:'line',line,lineIndex:i});
  i++;
 }
 return out;
}

function estTableVisualLines(rows:readonly (readonly unknown[])[],widths:readonly number[],fontHalfPt:number,hMarginTwips:number){
 const emTwips=Math.max(140,fontHalfPt*10);
 const budgets=widths.map(w=>Math.max(2,Math.floor(Math.max(240,w-hMarginTwips)/emTwips)));
 return rows.reduce((total,row)=>total+Math.max(1,...row.map((cell,col)=>{
  const txt=String(cell??'').trim();
  if(!txt)return 1;
  const cjkUnits=Array.from(txt).reduce((sum,ch)=>sum+(/[\u3000-\uffff]/u.test(ch)?1:.55),0);
  return Math.max(1,Math.ceil(cjkUnits/(budgets[col]??6)));
 })),0);
}

export async function buildMarkdownBooktabsWordTable(
 seg:Extract<MarkdownFlowSegment,{kind:'table'}>,
 ctx:WordContext,
){
 const {Table,TableRow,TableCell,Paragraph,AlignmentType,BorderStyle,WidthType,VerticalAlign}=await import('docx');
 const cols=seg.headers.length;
 const wideTable=cols>=6;
 const tableLike={headers:seg.headers,rows:seg.rows,note:''};
 const numericCol=seg.headers.map((_,c)=>isShortNumericColumn(tableLike,c));
 const proseCol=seg.headers.map((_,c)=>isLongProseColumn(tableLike,c));
 const weights=columnWeights(tableLike);
 const totalWeight=weights.reduce((a,v)=>a+v,0)||cols;
 const minColWidth=Math.max(420,Math.min(620,Math.floor(TEXT_WIDTH.twips/Math.max(cols,1)*0.55)));
 const widths=weights.map((w,c)=>{
  const raw=Math.round(TEXT_WIDTH.twips*w/totalWeight);
  return numericCol[c]?Math.max(minColWidth,raw):Math.max(420,raw);
 });
 const sumW=widths.reduce((a,v)=>a+v,0);
 if(sumW!==TEXT_WIDTH.twips){
  const flexIdx=widths.reduce((best,w,idx)=>(!numericCol[idx]&&w>widths[best]?idx:w>widths[best]?idx:best),0);
  widths[flexIdx]=Math.max(380,widths[flexIdx]+(TEXT_WIDTH.twips-sumW));
 }

 const cellMargins=wideTable?{top:18,bottom:18,left:32,right:32}:{top:24,bottom:24,left:48,right:48};
 const cellRunBase=wideTable?{size:18,sizeComplexScript:18}:{size:21,sizeComplexScript:21};
 const none={style:BorderStyle.NONE,size:0,color:'FFFFFF'};
 const rule=(sz:number)=>({style:BorderStyle.SINGLE,size:sz,color:'000000'});

 const allRows=[seg.headers,...seg.rows];
 const estVisualLines=estTableVisualLines(allRows,widths,wideTable?18:21,cellMargins.left+cellMargins.right);
 const small=allRows.length<=5&&estVisualLines<=8;
 const wordRows=await Promise.all(allRows.map(async(row,rowIdx)=>{
  const isHeader=rowIdx===0;
  const isLast=rowIdx===allRows.length-1;
  const cells=await Promise.all(row.map(async(cellText,colIdx)=>{
   const explicitAlign=seg.alignments[colIdx];
   const alignment=isHeader
    ?AlignmentType.CENTER
    :explicitAlign==='left'
     ?AlignmentType.LEFT
     :explicitAlign==='right'
      ?AlignmentType.RIGHT
      :explicitAlign==='center'
       ?AlignmentType.CENTER
       :proseCol[colIdx]
        ?AlignmentType.LEFT
        :AlignmentType.CENTER;
   const runs=await richRuns(cellText,ctx,{...cellRunBase,...(isHeader?{bold:true}:{})});
   return new TableCell({
    width:{size:widths[colIdx],type:WidthType.DXA},
    margins:cellMargins,
    verticalAlign:VerticalAlign.CENTER,
    borders:{
     top:isHeader?rule(12):none,
     bottom:isHeader?(isLast?rule(12):rule(6)):isLast?rule(12):none,
     left:none,
     right:none,
    },
    children:[
     new Paragraph({
      style:'ReportTableText',
      alignment,
      keepNext:small?rowIdx<allRows.length-1:isHeader,
      keepLines:true,
      children:runs,
     }),
    ],
   });
  }));
  return new TableRow({
   tableHeader:isHeader,
   cantSplit:true,
   children:cells,
  });
 }));

 return new Table({
  width:{size:TEXT_WIDTH.twips,type:WidthType.DXA},
  columnWidths:widths,
  margins:cellMargins,
  rows:wordRows,
  borders:{
   top:none,
   bottom:none,
   left:none,
   right:none,
   insideHorizontal:none,
   insideVertical:none,
  },
 });
}
/** Swaps every math placeholder run in document.xml for its equation. */
export function insertMath(documentXml:string,math:readonly MathSlot[]):string{
 return documentXml.replace(/<w:r>(?:(?!<\/w:r>)[\s\S])*?§§OMML(\d+)§§(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g,(_match,index:string)=>{
  const slot=math[Number(index)];if(!slot)throw Error('公式占位与公式数量不一致。');
  return slot.display?`<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${slot.omml}</m:oMathPara>`:slot.omml;
 });
}
export async function buildSectionNoteParagraph(used:ResultSnapshot[],ctx:WordContext){
 const notes=sectionNotes(used);
 if(!notes)return null;
 const {Paragraph}=await import('docx');
 return new Paragraph({style:'ReportNote',children:await captionRuns(notes,ctx)});
}
export async function wordBlocks(blocks:ReportBlock[],c:EditorContent,renderSvg:SvgPreviewRenderer=preview,context?:WordContext){
 const {Paragraph,TextRun,Table,TableRow,TableCell,AlignmentType,BorderStyle,WidthType,ImageRun,VerticalAlign,VerticalMergeType,EmptyElement}=await import('docx');
 const {figureSVG,svgSize}=await import('./report-figures.ts');
 const {texToOmml}=await import('./omml.ts');
 const ctx:WordContext=context??{labels:(await import('./report-numbering.ts')).reportLabels(c.report),math:[],where:'内容块',section:'',citations:(await import('./references.ts')).referenceNumbers(c).numbers};
 const ownerSection=c.report.find(s=>s.id===ctx.section)||c.report.find(s=>s.blocks===blocks);
 const sectionId=ctx.section||ownerSection?.id||'';
 const isAbstract=ownerSection?reportPart(ownerSection.title)==='abstract':false;
 const splitBlockLines=(text:string)=>{const raw=text.split(/\r\n|\r|\n/),kept=raw.filter(l=>l.trim().length>0);return kept.length?kept:[raw[0]??''];};
 const out:(InstanceType<typeof Paragraph>|InstanceType<typeof Table>)[]=[];
 const none={style:BorderStyle.NONE,size:0,color:'FFFFFF'},rule=(size:number)=>({style:BorderStyle.SINGLE,size,color:'000000'});
 const used:ResultSnapshot[]=ctx.usedResults??[];
 for(const [index,b] of blocks.entries()){
  if(b.kind==='formula'){
   // Display equation: a borderless three-cell row [1050, 6200, 1050] (~109mm center, 18.5mm noWrap side label) keeps Word display style & single-line right-aligned number.
   const label=blockLabel(ctx.labels,sectionId,b.id)?.label??'';
   let equationRuns:InstanceType<typeof TextRun>[];
   try{
    ctx.math.push({omml:texToOmml(b.text,true),display:true});
    equationRuns=[new TextRun(mathPlaceholder(ctx.math.length-1))];
   }catch(err){
    const msg=err instanceof Error?err.message:String(err);
    // Malformed brace/argument TeX still fails fast; exotic/unsupported macros degrade safely to readable Unicode math runs.
    if(/Expected\s+['"}a-z]|Got group|Extra\s+\}|公式为空/iu.test(msg))throw err;
    equationRuns=textRuns(TextRun,texToSlideUnicode(b.text),{font:{ascii:'Cambria Math',hAnsi:'Cambria Math',eastAsia:'宋体',cs:'Cambria Math',hint:'default'}});
   }
   const side=1050,middle=TEXT_WIDTH.twips-2*side;
   const eqMargins={top:0,bottom:0,left:0,right:0};
   const cell=(width:number,children:InstanceType<typeof Paragraph>[],noWrap=false)=>{
    const tc=new TableCell({width:{size:width,type:WidthType.DXA},margins:eqMargins,verticalAlign:VerticalAlign.CENTER,borders:{top:none,bottom:none,left:none,right:none},children});
    if(noWrap){
     const tcPr=(tc as unknown as {root?:Array<{rootKey?:string;root?:unknown[]}>}).root?.[0];
     if(tcPr?.rootKey==='w:tcPr'&&Array.isArray(tcPr.root)){
      const marIdx=tcPr.root.findIndex(item=>(item as {rootKey?:string})?.rootKey==='w:tcMar');
      tcPr.root.splice(marIdx>=0?marIdx:tcPr.root.length,0,new EmptyElement('w:noWrap'));
     }
    }
    return tc;
   };
   out.push(new Table({width:{size:TEXT_WIDTH.twips,type:WidthType.DXA},columnWidths:[side,middle,side],margins:eqMargins,borders:{top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none},rows:[new TableRow({cantSplit:true,children:[
    cell(side,[new Paragraph({style:'ReportEquation'})]),
    cell(middle,[new Paragraph({style:'ReportEquation',alignment:AlignmentType.CENTER,children:equationRuns})]),
    cell(side,[new Paragraph({style:'ReportEquation',alignment:AlignmentType.RIGHT,keepLines:true,children:[new TextRun(label)]})],true),
   ]})]}));
   continue;
  }
  if(isExhibitNote(blocks,index)){
   // The exhibit's note, formulas typeset.
   for(const line of splitBlockLines(b.text)){
    out.push(new Paragraph({style:'ReportSource',children:await richRuns(line,ctx)}));
   }
   continue;
  }
  if(b.kind!=='chart'&&b.kind!=='table'){
   const style=b.kind==='citation'?'ReportReference':'Normal';
   const isBodySection=ownerSection?reportPart(ownerSection.title)==='body':true;
   const rawLines=b.text.split(/\r\n|\r|\n/);
   const flow=b.kind==='paragraph'?parseMarkdownFlowSegments(rawLines):splitBlockLines(b.text).map((line,lineIndex)=>({kind:'line' as const,line,lineIndex}));
   const effectiveFlow=flow.length?flow:[{kind:'line' as const,line:rawLines[0]??'',lineIndex:0}];
   for(const seg of effectiveFlow){
    if(seg.kind==='heading'){
     out.push(new Paragraph({style:`Heading${seg.level}`,keepNext:true,keepLines:true,children:await richRuns(seg.text,ctx)}));
    }else if(seg.kind==='table'){
     out.push(await buildMarkdownBooktabsWordTable(seg,ctx));
    }else{
     const line=seg.line;
     const kw=b.kind==='paragraph'?(isAbstract||/^关键词[:：]/u.test(line.trimStart()))?/^(关键词[:：])\s*/u.exec(line.trimStart()):null:null;
     const cleanedLine=b.kind==='paragraph'&&isBodySection&&!kw&&!/写作提示/u.test(line)?smoothBodyMethodLead(line):line;
     const runs=kw?[new TextRun({text:kw[1],bold:true,font:{ascii:'Times New Roman',hAnsi:'Times New Roman',eastAsia:'黑体',cs:'Times New Roman',hint:'eastAsia'}}),...await richRuns(line.trimStart().slice(kw[0].length),ctx)]:await richRuns(cleanedLine,ctx);
     out.push(new Paragraph({style,children:runs}));
    }
   }
   continue;
  }
  const r=resultFor(c.quality,b.evidenceId),figure=b.figureId?figureFor(c,b.figureId,b.evidenceId):null;
  if(figure&&((b.kind==='table')!==(figure.kind==='table')))throw Error('图形与内容块类型不一致，请重新选择。');
  if(figure)assertFormalFigureCapacity(figure);
  if(!used.includes(r))used.push(r);
  // No source line under a figure or table: where the data came from is told once, in the text and the appendix.
  const noted=isExhibitNote(blocks,index+1);
  const rawCaption=numberedCaption(blockLabel(ctx.labels,sectionId,b.id),b.text||r.title);
  const plainCaption=normalizeAcademicPunctuation(splitInlineMath(resolveReferences(rawCaption,ctx.labels,ctx.where,ctx.citations)).map(p=>p.text).join(''));
  if(b.kind==='chart'){
   const illustration=!figure?currentSectionIllustration(c.illustrations, r):undefined;
   if(illustration){
    const bytes=sectionIllustrationBytes(illustration);
    const {width,height}=fitWordFigurePx(illustration.widthPx,illustration.heightPx);
    const illTitle=sanitizeExportAltText(plainCaption,'专题统计配图');
    const illDescr=sanitizeExportAltText(`${plainCaption}（${sourceLine(r)}；${illustration.note}）`,'专题统计配图');
    out.push(new Paragraph({style:'ReportFigure',keepNext:true,keepLines:true,children:[new ImageRun({type:illustration.mime==='image/jpeg'?'jpg':'png',data:bytes,transformation:{width,height},altText:{title:illTitle,description:illDescr,name:b.id}})]}));
    out.push(new Paragraph({style:'ReportFigureCaption',keepNext:noted||!!figure?.note,keepLines:true,children:await captionRuns(rawCaption,ctx)}));
   }else{
    const svg=figure?renderReportFigureSvg(figure,c.visualStyle??defaultProjectVisualStyle(),figureInk(c),{omitTitle:true}):await figureSVG(r,b.valueColumn,figureInk(c));
    // Figures cap proportionally at 98mm (~370px) matching PaperPages.module.css:109 while keeping true aspect ratio.
    const size=svgSize(svg),{width,height}=fitWordFigurePx(size.width,size.height);
    const figTitle=sanitizeExportAltText(plainCaption,'统计矢量图表');
    const figDescr=sanitizeExportAltText(`${plainCaption}（${sourceLine(r)}）`,'统计矢量图表');
    out.push(new Paragraph({style:'ReportFigure',keepNext:true,keepLines:true,children:[new ImageRun({type:'svg',data:new TextEncoder().encode(svg),fallback:{type:'png',data:await renderSvg(svg)},transformation:{width,height},altText:{title:figTitle,description:figDescr,name:b.id}})]}));
    out.push(new Paragraph({style:'ReportFigureCaption',keepNext:noted||!!figure?.note,keepLines:true,children:await captionRuns(rawCaption,ctx)}));
   }
  }else{
   const table=figure?{headers:figure.table.headers,rows:figure.table.rows.map(row=>row.map(cell=>figureCell(cell,figure))),note:figure.note}:presentResult(r);
   assertTableRows({...r,rows:table.rows});
   if(table.headers.length>10)throw Error('表格超过 10 列，请分拆后导出 Word。');
   const cols=table.headers.length,wideTable=cols>=7;
   const numericCol=table.headers.map((_,c)=>isShortNumericColumn(table,c));
   const proseCol=table.headers.map((_,c)=>isLongProseColumn(table,c));
   const weights=columnWeights(table),total=weights.reduce((a,v)=>a+v,0);
   const widths=weights.map((w,c)=>{
    const raw=Math.round(TEXT_WIDTH.twips*w/total);
    return numericCol[c]?Math.max(cols>=9?580:640,raw):raw;
   });
   const sumW=widths.reduce((a,v)=>a+v,0);
   if(sumW!==TEXT_WIDTH.twips){
    const flexIdx=widths.reduce((best,w,idx)=>(!numericCol[idx]&&w>widths[best]?idx:best),0);
    widths[flexIdx]=Math.max(480,widths[flexIdx]+(TEXT_WIDTH.twips-sumW));
   }
   const cellMargins=wideTable?{top:18,bottom:18,left:32,right:32}:{top:24,bottom:24,left:42,right:42};
   const cellRunBase=wideTable?{size:18,sizeComplexScript:18}:{};
   out.push(new Paragraph({style:'ReportTableCaption',keepNext:true,keepLines:true,children:await captionRuns(rawCaption,ctx)}));
   const all=[table.headers,...table.rows];
   // Only compact tables (<=5 rows and <=8 visual lines) glue all rows together; taller tables split cleanly with repeated <w:tblHeader/>.
   const estVisualLines=estTableVisualLines(all,widths,wideTable?18:21,cellMargins.left+cellMargins.right);
   const small=all.length<=5&&estVisualLines<=8,follows=noted||!!table.note;
   // A parent unit repeated on its children's rows (a sampling frame) is one vertically merged cell; covered cells stay empty.
   const spans=figure?null:tableSpans(r,table),span=(i:number,col:number)=>i===0||!spans?1:spans[i-1][col];
   const rowMergesDown=(i:number)=>i+1<all.length&&all[i].some((_,col)=>span(i+1,col)===0);
   const rows=await Promise.all(all.map(async(row,i)=>new TableRow({tableHeader:i===0,cantSplit:true,children:await Promise.all(row.map(async(cell,col)=>new TableCell({width:{size:widths[col],type:WidthType.DXA},margins:cellMargins,verticalAlign:VerticalAlign.CENTER,...(span(i,col)===0?{verticalMerge:VerticalMergeType.CONTINUE}:span(i,col)>1?{verticalMerge:VerticalMergeType.RESTART}:{}),borders:{top:i===0?rule(12):none,bottom:i===0?rule(6):i===all.length-1?rule(12):none,left:none,right:none},children:[new Paragraph({style:'ReportTableText',alignment:i>0&&proseCol[col]?AlignmentType.LEFT:AlignmentType.CENTER,keepNext:small?i<all.length-1||follows:i===0||rowMergesDown(i),keepLines:true,children:span(i,col)===0?[]:await richRuns(String(cell),ctx,{...cellRunBase,...(i===0?{bold:true}:{})})})]})))})));
   out.push(new Table({width:{size:TEXT_WIDTH.twips,type:WidthType.DXA},columnWidths:widths,margins:cellMargins,rows,borders:{top:none,bottom:none,left:none,right:none,insideHorizontal:none,insideVertical:none}}));
   if(table.note)out.push(new Paragraph({style:'ReportSource',keepNext:noted,children:await captionRuns(table.note,ctx)}));
  }
  if(b.kind==='chart'&&figure?.note)out.push(new Paragraph({style:'ReportSource',keepNext:noted,children:await captionRuns(figure.note,ctx)}));
 }
 if(!ctx.deferNotes){
  const notes=sectionNotes(used);
  if(notes)out.push(new Paragraph({style:'ReportNote',children:await captionRuns(notes,ctx)}));
 }
 return out;
}
/** One line of at most the width a box holds, shortened with an ellipsis; CJK characters take a full em, others about half. */
export function oneLine(text:string,w:number,fs:number){const slots=Math.max(1,Math.floor(w*72/fs));let used=0,out='';for(const c of text){const width=/[\u3000-\uffff]/.test(c)?1:.55;if(used+width>slots-1){return out+'…';}used+=width;out+=c;}return out;}
function textLines(text:string,w:number,fs:number){
 const slots=Math.max(1,Math.floor(w*72/fs));
 return text.split(/\r?\n/).reduce((count,line)=>{
  const width=Array.from(line).reduce((sum,character)=>sum+(/[\u3000-\uffff]/.test(character)?1:.55),0);
  return count+Math.max(1,Math.ceil(width/slots));
 },0);
}
function fitText(text:string,w:number,h:number,fs:number){if(textLines(text,w,fs)*fs*1.22>h*72)throw Error('文本超出对象尺寸，请扩大对象或分拆幻灯片。');}
async function addSvgFigure(slide:PptxGenJS.Slide,svg:string,box:{x:number;y:number;w:number;h:number;objectName:string},renderSvg:SvgPreviewRenderer,altText='统计矢量图表'){
 const png=await renderSvg(svg);if(png.length<8||![137,80,78,71,13,10,26,10].every((v,i)=>png[i]===v))throw Error('SVG 兼容预览不是有效 PNG。');
 // Preserve intrinsic SVG aspect ratio via centered letterbox inside `box` (leaving PNG raster dimensions untouched).
 const {svgSize}=await import('./report-figures.ts');
 const intrinsic=svgSize(svg);
 const fit=Math.min(box.w/Math.max(1,intrinsic.width),box.h/Math.max(1,intrinsic.height));
 const fittedW=Math.max(0.1,intrinsic.width*fit),fittedH=Math.max(0.1,intrinsic.height*fit);
 const fittedBox={...box,x:box.x+(box.w-fittedW)/2,y:box.y+(box.h-fittedH)/2,w:fittedW,h:fittedH};
 // PptxGenJS4's Node path otherwise substitutes IMG_BROKEN. Patch only the
 // newly created preview relation, retaining its authoritative SVG relation.
 const media=(slide as unknown as {_relsMedia?:{isSvgPng?:boolean;type?:string;data?:string}[]})._relsMedia;
 if(!media)throw Error('PPT SVG 兼容层不可用。');const offset=media.length;
 slide.addImage({...fittedBox,data:svgURI(svg),altText:sanitizeExportAltText(altText,'统计矢量图表')});
 const fallback=media.slice(offset).find(rel=>rel.isSvgPng&&rel.type==='image/png');
 if(!fallback)throw Error('PPT SVG 兼容层未生成预览关系。');fallback.data=`data:image/png;base64,${b64(png)}`;fallback.isSvgPng=false;
}
export async function addQualityObjects(slide:PptxGenJS.Slide,pptx:PptxGenJS,objects:SlideObject[],c:EditorContent,renderSvg:SvgPreviewRenderer=preview,altMap?:Map<string,string>){
 const evidence=new Map<string,ResultSnapshot>();
 const figureNotes=new Set<string>();
 const plainPptText=(v:string)=>buildPptxRichSpans(v).map(s=>s.text).join('');
 const projectInk=await resolveFrameInk(figureInk(c));
 for(const raw of objects){const o=slideObjectInk(raw, projectInk);const box={x:o.x/100*13.333333,y:o.y/100*7.5,w:o.width/100*13.333333,h:o.height/100*7.5,rotate:o.rotation,objectName:o.id};
  if(o.kind==='text'){const rawLines=o.text.split(/\r?\n/),lineSpanMatrix=rawLines.map(l=>buildPptxRichSpans(l)),hasBold=lineSpanMatrix.some(ls=>ls.some(s=>s.bold)),visibleText=lineSpanMatrix.map(ls=>ls.map(s=>s.text).join('')).join('\n');fitText(visibleText,box.w,box.h,o.fontSize);const snippet=oneLine(visibleText.replace(/\s+/gu,' '),3.2,14);altMap?.set(o.id,sanitizeExportAltText(snippet?`幻灯片文本“${snippet}”`:'幻灯片文本内容块','幻灯片文本内容块'));const textArg=hasBold?lineSpanMatrix.flatMap((ls,lIdx)=>{const isLastLine=lIdx===lineSpanMatrix.length-1;if(!ls.length)return [{text:'',options:{bold:Boolean(o.bold),...(isLastLine?{}:{breakLine:true})}}];return ls.map((s,sIdx)=>({text:s.text,options:{bold:Boolean(o.bold||s.bold),...(!isLastLine&&sIdx===ls.length-1?{breakLine:true}:{})}}));}):visibleText;slide.addText(textArg,{...box,fontFace:'Microsoft YaHei',lang:'zh-CN',fontSize:o.fontSize,color:o.color.slice(1),align:o.align,bold:o.bold??false,valign:'top',margin:0,transparency:(1-o.opacity)*100});}
  else if(o.kind==='shape'){altMap?.set(o.id,'幻灯片版式分隔与强调图形');slide.addShape(pptx.ShapeType[o.shape],{...box,line:{color:o.color.slice(1),transparency:(1-o.opacity)*100,width:1},fill:{color:o.color.slice(1),transparency:(1-o.opacity)*100}});}
  else if(o.kind==='vector'){
   const scale=Math.min(box.w/320,box.h/240),dx=box.x+(box.w-320*scale)/2,dy=box.y+(box.h-240*scale)/2,angle=o.rotation*Math.PI/180,cx=box.x+box.w/2,cy=box.y+box.h/2;
   getVectorPrimitives(o.assetId,o.color).forEach((p,i)=>{
    const centerX=dx+(p.x+p.width/2)*scale,centerY=dy+(p.y+p.height/2)*scale;
    const x=cx+(centerX-cx)*Math.cos(angle)-(centerY-cy)*Math.sin(angle),y=cy+(centerX-cx)*Math.sin(angle)+(centerY-cy)*Math.cos(angle),w=Math.abs(p.width)*scale,h=Math.abs(p.height)*scale;
    const transparency=(1-o.opacity*(p.opacity??1))*100;
    const primName=o.id+'.'+i;altMap?.set(primName,'幻灯片版式装饰矢量几何图形');
    slide.addShape(pptx.ShapeType[p.shape],{x:x-w/2,y:y-h/2,w,h,rotate:((o.rotation+(p.rotation??0))%360+360)%360,flipH:p.width<0,flipV:p.height<0,objectName:primName,...(p.shape==='roundRect'?{rectRadius:7*scale}:{}),fill:p.fill?{color:p.fill.slice(1),transparency}:{color:'FFFFFF',transparency:100},line:p.stroke?{color:p.stroke.slice(1),width:(p.lineWidth??1)*scale*72,transparency}:{color:'FFFFFF',width:0,transparency:100}});
   });
  }
  else{if(o.rotation!==0||o.opacity!==1)throw Error('原生图表和表格暂不支持旋转或透明度，请恢复为 0° 和完全不透明。');const sourceResult=resultFor(c.quality,o.evidenceId),figure=o.figureId?figureFor(c,o.figureId,o.evidenceId):null;const r=figure?.kind==='table'?{...sourceResult,...figure.table}:sourceResult;evidence.set(sourceResult.id,sourceResult);
   const countLabel = figureCountLabel(sourceResult);
   const countDetail = countLabel ?? `有效样本 n=${r.n}`;
   if(figure&&((o.kind==='table')!==(figure.kind==='table')))throw Error('图形与对象类型不一致，请重新选择。');if(figure?.note)figureNotes.add(plainPptText(normalizeAcademicPunctuation(`关于“${figure.title}”，${figure.note}`)));
   if(figure)assertFormalFigureCapacity(figure);
   if(o.kind==='chart'&&figure){
    if(box.h<1.5||box.w<3)throw Error('图表对象过小，请扩大图表。');
    const figAlt=sanitizeExportAltText(`统计图表“${plainPptText(figure.title)}”，${countLabel ?? `有效样本 n=${figure.n}`}`,'统计图表');altMap?.set(o.id,figAlt);
    const colors=reportSeriesColors(c.visualStyle??defaultProjectVisualStyle(),figureInk(c)),native=['bar','horizontal_bar','grouped_bar','percent_stacked'].includes(figure.kind)&&figure.series.every(s=>s.values.every(v=>v!==null));
    if(native){const series=figure.kind==='percent_stacked'?percentSeries(figure):figure.series;const format=figure.kind==='percent_stacked'?'0'+(figure.style.decimals?'.'+'0'.repeat(figure.style.decimals):'')+'"%"':'0'+(figure.style.decimals?'.'+'0'.repeat(figure.style.decimals):'');const cleanLabels=figure.labels.map(l=>plainPptText(normalizeAcademicPunctuation(l)));
     slide.addChart(pptx.ChartType.bar,series.map(s=>({name:plainPptText(normalizeAcademicPunctuation(s.name)),labels:cleanLabels,values:s.values as number[]})),{...box,h:box.h-.4,altText:figAlt,barDir:figure.kind==='horizontal_bar'?'bar':'col',barGrouping:figure.kind==='percent_stacked'?'stacked':'clustered',showLegend:series.length>1,showValue:figure.style.showLabels,showTitle:false,chartColors:colors.map(color=>color.slice(1)),catAxisLabelFontFace:'Microsoft YaHei',catAxisLabelFontSize:16,valAxisLabelFontSize:16,dataLabelFontFace:'Microsoft YaHei',dataLabelFontSize:16,dataLabelColor:'263D4D',legendFontSize:16,dataLabelFormatCode:format,dataLabelPosition:figure.kind==='percent_stacked'?'ctr':'outEnd',catAxisLabelPos:'low',valAxisLabelFormatCode:figure.kind==='percent_stacked'?'0"%"':undefined,valAxisMinVal:figure.kind==='percent_stacked'?0:undefined,valAxisMaxVal:figure.kind==='percent_stacked'?100:undefined,catAxisTitle:figure.xLabel?plainPptText(normalizeAcademicPunctuation(figure.xLabel)):figure.xLabel,valAxisTitle:figure.yLabel?plainPptText(normalizeAcademicPunctuation(figure.yLabel)):figure.yLabel,catAxisLineShow:figure.style.showBorder,valAxisLineShow:figure.style.showBorder,valGridLine:{style:figure.style.showGrid?'solid':'none',color:'E4E9EC',size:1}});
    }else await addSvgFigure(slide,reportFigureSVG(figure,c.visualStyle??defaultProjectVisualStyle(),figureInk(c)),{...box,h:box.h-.4},renderSvg,figAlt);
   }
   else if(o.kind==='chart'&&currentSectionIllustration(c.illustrations, sourceResult)){
    if(box.h<1.5||box.w<3)throw Error('图表对象过小，请扩大图表。');
    const ill=currentSectionIllustration(c.illustrations, sourceResult)!;
    const illAlt=sanitizeExportAltText(`统计配图“${plainPptText(r.title)}”，${countDetail}，${ill.note.replace(/[：:]/gu,'，')}`,'统计配图');altMap?.set(o.id,illAlt);
    const availableHeight = box.h - .4;
    const fit = Math.min(box.w / ill.widthPx, availableHeight / ill.heightPx);
    const w = ill.widthPx * fit, h = ill.heightPx * fit;
    slide.addImage({x:box.x+(box.w-w)/2,y:box.y+(availableHeight-h)/2,w,h,data:sectionIllustrationDataUrl(ill),altText:illAlt});
   }
   else if(o.kind==='chart'&&(await import('./method-figures.ts')).carriesFigure(r)){
    if(box.h<1.5||box.w<3)throw Error('图表对象过小，请扩大图表。');
    const methodAlt=sanitizeExportAltText(r.method==='sampling-frame'?`抽样设计图“${plainPptText(r.title)}”`:r.method==='ahp'?`层次分析权重图“${plainPptText(r.title)}”（${r.n} 项准则）`:`统计图表“${plainPptText(r.title)}”，数据源自${r.sourceName}，${countDetail}`,'统计矢量图表');altMap?.set(o.id,methodAlt);
    const {figureSVG}=await import('./report-figures.ts');
    const reportInk = figureInk(c);
    const ink = typeof reportInk === 'string' ? o.color : reportInk;
    await addSvgFigure(slide,await figureSVG(r,o.valueColumn,ink),{...box,h:box.h-.4},renderSvg,methodAlt);
   }
   else if(o.kind==='chart'&&!(await import('./method-figures.ts')).canChart(r))throw Error(`“${normalizeAcademicPunctuation(r.title)}”没有可画的图，请在幻灯片中改用表格。`);
   else if(o.kind==='chart'){const {labels,values}=chartData(r,o.valueColumn);if(o.chartType==='pie'&&(values.some(v=>v<0)||values.reduce((a,b)=>a+b,0)<=0))throw Error('饼图需要非负且总和大于零的数值。');if(box.h<1.5||box.w<3)throw Error('图表对象过小，请扩大图表。');const chartAlt=sanitizeExportAltText(`统计图表“${plainPptText(r.title)}”，数据源自${r.sourceName}，${countLabel ?? `有效样本 n=${r.n}（共 ${r.total}）`}`,'统计图表');altMap?.set(o.id,chartAlt);const palette=figureInk(c);const colors=typeof palette==='string'?[o.color,'#4C83A8','#78A8B9','#B6CED6','#E0EBEE']:reportSeriesColors(c.visualStyle??defaultProjectVisualStyle(),palette);slide.addChart(pptx.ChartType[o.chartType],[{name:plainPptText(normalizeAcademicPunctuation(r.headers[o.valueColumn])),labels:labels.map(l=>plainPptText(normalizeAcademicPunctuation(l))),values}],{...box,h:box.h-.4,altText:chartAlt,barDir:'col',showLegend:o.chartType==='pie',showValue:true,showTitle:false,chartColors:colors.map(color=>color.slice(1)),catAxisLabelFontFace:'Microsoft YaHei',catAxisLabelFontSize:14,valAxisLabelFontSize:14,dataLabelFontFace:'Microsoft YaHei',dataLabelFontSize:16,dataLabelColor:o.chartType==='bar'?'FFFFFF':'243849',legendFontSize:16,dataLabelFormatCode:chartNumberFormat(values),dataLabelPosition:o.chartType==='bar'?'ctr':o.chartType==='line'?'t':'bestFit',catAxisLabelPos:'low'});}
   else {
    assertTableRows(r);
    const tblAlt=sanitizeExportAltText(r.method==='sampling-frame'?`抽样设计三线表“${plainPptText(r.title)}”`:`统计三线表“${plainPptText(r.title)}”，共 ${r.rows.length} 行数据，${countDetail}`,'统计数据表');altMap?.set(o.id,tblAlt);
    const rows=[r.headers,...r.rows].map(row=>row.map(cell=>plainPptText(normalizeAcademicPunctuation(figureCell(cell,figure)))));
    const fs=Math.max(14,o.fontSize), cellWidth=box.w/r.headers.length-.1;
    const rowH=rows.map(row=>Math.max(fs*1.45,Math.max(...row.map(cell=>textLines(cell,cellWidth,fs)))*fs*1.22+4)/72);
    if(rows.length>15||r.headers.length>8||cellWidth<=0||rowH.reduce((sum,height)=>sum+height,0)>box.h-.35)throw Error('表格容量超出幻灯片，请分拆表格或扩大对象。');
    const none={type:'solid' as const,pt:0,color:'FFFFFF'};
    const rule=(pt:number)=>({type:'solid' as const,pt,color:'000000'});
    const cells=rows.map((row,i)=>row.map(text=>({text,options:{bold:i===0,color:i===0?o.color.slice(1):'1E293B',align:'center' as const,
      border:[i===0?rule(1.5):none,none,i===0?rule(.75):i===rows.length-1?rule(1.5):none,none] as [PptxGenJS.BorderProps,PptxGenJS.BorderProps,PptxGenJS.BorderProps,PptxGenJS.BorderProps]}})));
    slide.addTable(cells,{...box,h:box.h-.35,fontSize:fs,fontFace:'Microsoft YaHei',color:'1E293B',align:'center',valign:'middle',margin:2,autoPage:false,rowH,border:none});
   }
   const caption=oneLine(plainPptText(r.method==='sampling-frame'?`${normalizeAcademicPunctuation(r.title)} · 本研究抽样设计`:r.method==='ahp'?`${normalizeAcademicPunctuation(r.title)} · ${normalizeAcademicPunctuation(r.sourceName)}`:`${countLabel ?? `n=${r.n} / ${r.total}`} · ${normalizeAcademicPunctuation(r.sourceName)}`),box.w,13);fitText(caption,box.w,.27,13);
   const capName=`${o.id}.caption`;altMap?.set(capName,sanitizeExportAltText(`图表题注“${caption}”`,'幻灯片图表题注'));
   slide.addText(caption,{objectName:capName,x:box.x,y:box.y+box.h-.28,w:box.w,h:.27,fontFace:'Microsoft YaHei',fontSize:13,color:'64748B',margin:0});
  }
 }return [...[...evidence.values()].map(evidenceLabel),...figureNotes].join('\n');
}
