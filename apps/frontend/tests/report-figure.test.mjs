import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import sharp from 'sharp';
import PptxGenJS from 'pptxgenjs';
import {createEditorContent,parseEditorContent} from '../lib/editor-model.ts';
import {snapshotRecipe,makeSlideObject} from '../lib/research-quality.ts';
import {createPlanNode,runPlanNode} from '../lib/analysis-plan.ts';
import {parseSurveyCsv} from '../lib/survey-analysis.ts';
import {buildChartSnapshot} from '../lib/chart-data.ts';
import {defaultChartStyle,CHART_THEMES} from '../lib/chart-theme.ts';
import {addQualityObjects,assertTrueVector} from '../lib/quality-export.ts';
import {buildDocx} from '../lib/editor-export.ts';
import {REPORT_FIGURE_KINDS,figureFromSnapshot,figureFromResult,figuresFromRegistration,figureFor,parseReportFigure,projectPalette,reportFigureChoices,reportFigureSVG,percentSeries,niceScale} from '../lib/report-figure.ts';
import {figurePlan,figureSVG} from '../lib/report-figures.ts';

const visual={schema:'ProjectVisualStyle/v1',paletteId:'forest',version:1};
const source={title:'公开测试摘要',sourceName:'合成回归用例',sourceUrl:'',sourceHash:'a'.repeat(64),classification:'simulated'};
const render=async svg=>new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
async function compute(raw,method,x=0,y=null){
 const table=parseSurveyCsv(raw),node={...createPlanNode(method,'test'),x,y},value=runPlanNode(table,node,[]);
 const snapshot=buildChartSnapshot(table,node,value,[],{dataHash:source.sourceHash,signature:'test-only',computedAt:'2026-10-17T00:00:00Z'});
 return {value,snapshot,result:await snapshotRecipe(value,source)};
}
const fixture=(result,figure)=>({...createEditorContent(),version:3,visualStyle:visual,figures:[figure],quality:{version:1,results:[result],findings:[]},report:[{id:'section',title:'数值结果',body:'保留正文',source:'',blocks:[{id:'block',kind:figure.kind==='table'?'table':'chart',text:figure.title,evidenceId:result.id,valueColumn:1,figureId:figure.id}]}],slides:[{id:'slide',title:'数值结果',body:'',aside:'',notes:'',layout:'chart',objects:[makeSlideObject(figure.kind==='table'?'table':'chart',{figureId:figure.id,evidenceId:result.id,x:5,y:10,width:90,height:80,fontSize:16})]}]});
async function ppt(content,renderer=render){const p=new PptxGenJS();p.layout='LAYOUT_WIDE';const s=p.addSlide();await addQualityObjects(s,p,content.slides[0].objects,content,renderer);return JSZip.loadAsync(await p.write({outputType:'arraybuffer'}));}

test('all eight formal kinds use exact retained aggregates or registered result columns',async()=>{
 const frequency=await compute('类型\n甲\n乙\n甲\n丙\n甲\n乙','frequency');
 const cross=await compute('人群,选择\n甲,是\n甲,否\n乙,是\n乙,是\n乙,否','crosstab',0,1);
 const numeric=await compute('数值\n0\n1\n2\n3\n100','numeric');
 const covered=new Set();
 for(const input of [frequency,cross,numeric])for(const kind of REPORT_FIGURE_KINDS){try{const figure=figureFromSnapshot(input.snapshot,kind,{id:`f-${kind}`,resultId:input.result.id,resultHash:input.result.resultHash,title:input.result.title});assertTrueVector(reportFigureSVG(figure,visual));assert.equal(figure.n,input.result.n);covered.add(kind);}catch(error){assert.match(error.message,/图形定义/);}}
 assert.deepEqual([...covered].sort(),[...REPORT_FIGURE_KINDS].sort());
});

test('histogram conserves actual count and does not persist observations or outlier values',async()=>{
 const {snapshot,result}=await compute('数值\n0\n1\n2\n3\n100','numeric');
 const f=figureFromSnapshot(snapshot,'histogram',{id:'hist',resultId:result.id,resultHash:result.resultHash,title:'分布'});
 assert.equal(f.bins.reduce((a,b)=>a+b.count,0),5);assert.deepEqual(f.bins,snapshot.distributions[0].bins);
 assert.ok(!Object.hasOwn(f,'values'));assert.ok(!Object.hasOwn(f,'pairs'));assert.ok(!Object.hasOwn(f.boxes[0],'outliers'));
 const b=figureFromSnapshot(snapshot,'boxplot',{id:'box',resultId:result.id,resultHash:result.resultHash,title:'箱须'});
 assert.deepEqual(b.boxes,[{label:'数值',low:0,q1:1,median:2,q3:3,high:3}]);
 const broken=structuredClone(f);broken.bins[0].count++;assert.throws(()=>parseReportFigure(broken));
});

test('constant single-bin histogram keeps true endpoints without inventing interval width',async()=>{
 const {snapshot,result}=await compute('数值\n7\n7\n7','numeric');const f=figureFromSnapshot(snapshot,'histogram',{id:'constant',resultId:result.id,resultHash:result.resultHash,title:'常量'});
 assert.deepEqual(f.bins,[{start:7,end:7,count:3}]);assert.doesNotThrow(()=>reportFigureSVG(f,visual));
});

test('percent stacks normalize each row denominator, preserve raw frequencies and reject zero denominators',async()=>{
 const {result}=await compute('人群,选择\n甲,是\n甲,否\n乙,是\n乙,是\n乙,否','crosstab',0,1);
 const f=figureFromResult(result,'percent_stacked',2,'percent'),before=JSON.stringify(f.series),s=percentSeries(f);
 assert.deepEqual(f.labels,['甲','乙']);assert.equal(s[0].values[0],50);assert.equal(s[0].values[1],200/3);
 assert.equal(s.reduce((sum,item)=>sum+item.values[1],0),100);assert.equal(JSON.stringify(f.series),before);
 const invalid=structuredClone(f);invalid.series.forEach(item=>item.values[0]=0);assert.throws(()=>parseReportFigure(invalid));
 const svg=reportFigureSVG(f,visual);assert.match(svg,/>50%<|>66.67%</);
});

test('grouped comparisons use requested mean column and do not revive an older count plot',async()=>{
 const {result}=await compute('组,值\n甲,2\n甲,4\n乙,5\n乙,7','groups',0,1);
 const count=figureFromResult(result,'bar',1,'count'),mean=reportFigureChoices(result,[count],2).find(c=>c.kind==='bar').figure;
 assert.deepEqual(count.series[0].values,[2,2]);assert.deepEqual(mean.series[0].values,[3,6]);
 assert.equal(reportFigureChoices(result).find(c=>c.kind==='histogram').available,false);
 assert.throws(()=>figureFromResult(result,'histogram'),/不能.*推测/);
});

test('registry binds exact result version and keeps old documents free from implicit migration',async()=>{
 const {result}=await compute('类\n甲\n乙\n甲','frequency'),figure=figureFromResult(result,'bar',1,'figure');
 const content=fixture(result,figure);assert.equal(figureFor(content,figure.id,result.id).resultHash,result.resultHash);
 const old=createEditorContent();assert.deepEqual(parseEditorContent(old),old);assert.equal(old.figures,undefined);
 content.quality.results[0]={...result,resultHash:'b'.repeat(64)};assert.throws(()=>figureFor(content,figure.id),/版本已变化/);
});

test('registration keeps selected palette and format but excludes raw pairs and observations',async()=>{
 const {snapshot,result}=await compute('数值\n1\n2\n3\n4','numeric'),settings={kind:'histogram',style:{...defaultChartStyle('分析中编辑的标题'),decimals:1,showLabels:true,showGrid:false,note:'自定义图注'}};
 const figures=figuresFromRegistration(result,{snapshot,settings,theme:'forest'});
 assert.ok(figures.some(f=>f.kind==='histogram'));assert.ok(figures.some(f=>f.kind==='boxplot'));assert.ok(figures.every(f=>f.title==='分析中编辑的标题'&&f.note==='自定义图注'&&f.style.decimals===1&&!f.style.showGrid));
 for(const f of figures)assert.ok(!JSON.stringify(f).includes('outliers'));
 const changed=structuredClone(snapshot);changed.binding.dataHash='b'.repeat(64);assert.throws(()=>figuresFromRegistration(result,{snapshot:changed,settings,theme:'forest'}),/来源.*不一致/);
});

test('palette and textual labels are shared, safe and remain vector in SVG',async()=>{
 const {result}=await compute('类\n甲\n乙\n甲','frequency'),f=figureFromResult(result,'horizontal_bar',1,'figure');
 f.title='<img onerror="x"> & 中文';f.style.showBorder=true;
 const svg=reportFigureSVG(f,visual);assert.match(svg,/#38604A/);assert.match(svg,/&lt;img onerror=&quot;x&quot;&gt; &amp; 中文/);assert.doesNotMatch(svg,/<image|<script|href=/);assert.match(svg,/width="996"/);
 assert.deepEqual(projectPalette(visual),CHART_THEMES.find(t=>t.id==='forest'));
});

test('style controls change presentation while keeping precise aggregate data',async()=>{
 const {result}=await compute('类\n甲\n乙\n甲','frequency'),f=figureFromResult(result,'bar',1,'figure');
 f.series[0].values[0]=1/3;const values=structuredClone(f.series);f.style={decimals:3,showLabels:false,showGrid:false,showBorder:false};
 const a=reportFigureSVG(f,visual);f.style={...f.style,decimals:1,showLabels:true,showGrid:true,showBorder:true};const b=reportFigureSVG(f,visual);
 assert.deepEqual(f.series,values);assert.notEqual(a,b);assert.doesNotMatch(a,/>0.333</);assert.match(b,/>0.3</);
});

test('Word retains native centered three-line tables and registered SVG palette',async()=>{
 const {result}=await compute('类\n甲\n乙\n甲','frequency'),chart=figureFromResult(result,'horizontal_bar',1,'f-chart'),table=figureFromResult(result,'table',1,'f-table'),content=fixture(result,chart);
 content.figures.push(table);content.report[0].blocks.push({id:'table',kind:'table',text:'表',evidenceId:result.id,valueColumn:1,figureId:table.id});
 const zip=await JSZip.loadAsync(await (await buildDocx(content,undefined,render)).arrayBuffer()),xml=await zip.file('word/document.xml').async('string');
 assert.match(xml,/w:sz="12"/);assert.match(xml,/w:sz="6"/);assert.match(xml,/w:jc w:val="center"/);
 const file=Object.values(zip.files).find(f=>f.name.endsWith('.svg'));assert.match(await file.async('string'),/#38604A/);assert.match(xml,/asvg:svgBlip/);
});

test('native PPT supports horizontal, grouped and row-percentage charts with exact palette/data',async()=>{
 const {result}=await compute('人群,选择\n甲,是\n甲,否\n乙,是\n乙,是\n乙,否','crosstab',0,1);
 for(const kind of ['horizontal_bar','grouped_bar','percent_stacked']){
  const f=figureFromResult(result,kind,2,kind),zip=await ppt(fixture(result,f)),chart=await Object.values(zip.files).find(file=>/^ppt\/charts\/chart\d+\.xml$/.test(file.name)).async('string');
  assert.match(chart,/<c:chart/);assert.match(chart,/38604A/);assert.match(chart,kind==='horizontal_bar'?/<c:barDir val="bar"/:/<c:barDir val="col"/);
  if(kind==='percent_stacked'){assert.match(chart,/<c:grouping val="stacked"/);assert.match(chart,/<c:v>66.66666666666667<\/c:v>/);}else assert.match(chart,/<c:v>2<\/c:v>/);
 }
});

test('the cover palette overrides a chart preset in SVG, Word and editable PowerPoint charts', async () => {
 const {result}=await compute('类\n甲\n乙\n甲','frequency');
 const chart=figureFromResult(result,'bar',1,'chart'), content=fixture(result,chart);
 const palette={schema:'FigurePalette/v1',source:'cover',primary:'#7A3226',secondary:'#745631',opposite:'#24514B'};
 content.figurePalette=palette;
 assert.ok(reportFigureSVG(chart,visual,palette).includes(palette.primary));
 const document=await JSZip.loadAsync(await (await buildDocx(content,undefined,render)).arrayBuffer());
 const svg=Object.values(document.files).find(file=>file.name.endsWith('.svg'));
 assert.ok((await svg.async('string')).includes(palette.primary));
 const deck=await ppt(content);
 const nativeChart=Object.values(deck.files).find(file=>/^ppt\/charts\/chart\d+\.xml$/.test(file.name));
 assert.match(await nativeChart.async('string'), /7A3226/);
});

test('complex PPT retains real SVG plus genuinely rendered compatibility PNG',async()=>{
 const {result}=await compute('人群,选择\n甲,是\n甲,否\n乙,是\n乙,是\n乙,否','crosstab',0,1),figure=figureFromResult(result,'heatmap',2,'heat');
 const zip=await ppt(fixture(result,figure)),xml=await zip.file('ppt/slides/slide1.xml').async('string'),svg=Object.values(zip.files).find(f=>/^ppt\/media\/.*\.svg$/.test(f.name)),png=Object.values(zip.files).find(f=>/^ppt\/media\/.*\.png$/.test(f.name));
 assert.ok(svg);assert.ok(png);assert.match(xml,/asvg:svgBlip/);assert.match(await svg.async('string'),/#38604A/);
 const bytes=await png.async('nodebuffer'),meta=await sharp(bytes).metadata(),stats=await sharp(bytes).stats();assert.equal(meta.width,1000);assert.equal(meta.height,700);assert.ok(stats.channels.some(c=>c.stdev>10));
 await assert.rejects(ppt(fixture(result,figure),async()=>new Uint8Array([1,2,3])),/有效 PNG/);
});

test('invalid rows, bounds, unsafe properties and stale references fail before export',async()=>{
 const {result}=await compute('类\n甲\n乙\n甲','frequency'),f=figureFromResult(result,'bar',1,'figure');
 for(const patch of [{kind:'scatter'},{series:[{name:'bad',values:[1]}]},{bins:[{start:0,end:-1,count:3}]},{style:{...f.style,decimals:8}}])assert.throws(()=>parseReportFigure({...f,...patch}));
 assert.throws(()=>parseReportFigure({...f,rawRows:[['secret']]}));
 const c=fixture(result,f);c.figures[0]={...f,resultHash:'b'.repeat(64)};await assert.rejects(ppt(c),/版本已变化/);
});

test('SVG XML validation supports genuine local clips and gradients while rejecting namespace and reference tricks',()=>{
 const safe='<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="area"><rect x="0" y="0" width="20" height="20"/></clipPath><linearGradient id="colour"><stop offset="0%" stop-color="#38604A"/><stop offset="100%" stop-color="#B8C6A0"/></linearGradient></defs><rect x="0" y="0" width="40" height="40" clip-path="url(#area)" fill="url(#colour)"/></svg>';
 assert.equal(assertTrueVector(safe),safe);
 const invalid=[
  safe.replace('url(#area)','url(https://example.org/x)'),safe.replace('url(#area)','url(#missing)'),safe.replace('url(#area)','url(#colour)'),
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:v="http://www.w3.org/2000/svg"><v:image/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><path style="filter:blur(1px)"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><g id="same"/><g id="same"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><rect x="1e999"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><use href="#x"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="loop"><rect clip-path="url(#loop)"/></clipPath></defs></svg>',
 ];for(const svg of invalid)assert.throws(()=>assertTrueVector(svg));
});

test('axes count in whole steps a reader can follow',()=>{
 assert.deepEqual(niceScale(0,58.33),{min:0,max:60,ticks:[0,20,40,60]});
 assert.deepEqual(niceScale(0,4.17).ticks,[0,1,2,3,4,5]);
 assert.deepEqual(niceScale(-3.2,11).ticks,[-5,0,5,10,15]);
 assert.deepEqual(niceScale(0,0.37).ticks,[0,0.1,0.2,0.3,0.4],'no floating residue such as 0.30000000000000004');
 assert.deepEqual(niceScale(12,13.4).ticks,[12,12.5,13,13.5]);
 assert.deepEqual(niceScale(0,0),{min:0,max:1,ticks:[0,1]},'a constant series still has an axis');
 for(const [a,b] of [[0,7],[0,123456],[-0.004,0.019],[3,3.0001]]){const s=niceScale(a,b);assert.ok(s.min<=a&&s.max>=b&&s.ticks.length>=2&&s.ticks.length<=7,JSON.stringify([a,b,s]));}
});
test('a bar figure labels its axis at whole steps, whatever its decimals',()=>{
 const figure=parseReportFigure({schema:'ReportFigure/v1',id:'f',resultId:'r',resultHash:'b'.repeat(64),kind:'bar',title:'渠道',xLabel:'渠道',yLabel:'占比 (%)',note:'',n:12,
  labels:['校园','社区'],series:[{name:'占比 (%)',values:[58.33,41.67]}],bins:[],boxes:[],table:{headers:['渠道','占比 (%)'],rows:[['校园',58.33],['社区',41.67]]},style:{decimals:0,showLabels:true,showGrid:true,showBorder:false}});
 const svg=reportFigureSVG(figure,visual),ticks=[...svg.matchAll(/text-anchor="end" fill="#263D4D">([^<]+)</g)].map(m=>m[1]).filter(t=>!t.startsWith('n ='));
 assert.deepEqual(ticks,['0','20','40','60']);
 assert.ok(!/14\.58|29\.17/.test(svg));
 assert.match(svg,/>58</,'data labels still follow the figure decimals');
});

test('reportFigureSVG uses academic serif font stack, omitTitle option, ellipsis truncation, and vertical axis anti-collision (wrap + -28° rotation)', async () => {
 const base = {
  schema:'ReportFigure/v1',id:'f-dense',resultId:'r',resultHash:'b'.repeat(64),kind:'bar',
  title:'各服务场景满意度得分比较',xLabel:'服务评价维度（这是一段刻意超过六十个字符阈值的横轴完整说明文字用于验证自动省略截断功能是否以中文省略号优雅收尾而不是生硬腰斩文字）',
  yLabel:'满意度均值',note:'样本来源与质量控制补充说明：全量有效样本均经四重规则核验并通过逻辑一致性复查与重复填答剔除，所有统计量均严格按已登记结果原值直接输出不作任何插补或二次估算处理。',n:320,
  labels:Array.from({length:12},(_,i)=>`服务体验维度${i+1}综合质量详细评价`),
  series:[{name:'综合均值',values:Array.from({length:12},(_,i)=>3.2+i*0.12)}],
  bins:[],boxes:[],table:{headers:['维度','均值'],rows:[['甲',4.1]]},
  style:{decimals:2,showLabels:true,showGrid:true,showBorder:false},
 };
 const denseFig = parseReportFigure(base);
 const standaloneSvg = assertTrueVector(reportFigureSVG(denseFig, visual));
 assert.doesNotMatch(standaloneSvg, /font-family="sans-serif"/u);
 assert.match(standaloneSvg, /font-family="'Times New Roman', 'SimSun', 'Songti SC', serif"/u);
 assert.match(standaloneSvg, /font-size="28"[^>]*>各服务场景满意度得分比较</u);
 assert.match(standaloneSvg, />n = 320</u);
 assert.match(standaloneSvg, /transform="rotate\(-28 /u, '12 categories rotate -28° so labels never collide');
 assert.match(standaloneSvg, /…/u, 'overlong note/axis/category uses clean ellipsis truncation');
 assert.match(standaloneSvg, /服务体验维度1综合质量…/u, 'overlong rotated category label truncates cleanly with ellipsis');
 assert.match(standaloneSvg, /y="685"[^>]*>[^<]+不作任何插补或二…</u, 'overlong rendered note is truncated cleanly with ellipsis while <desc> keeps full text');
 const png = await render(standaloneSvg);
 assert.equal((await sharp(png).metadata()).width, 1000);

 const embeddedSvg = assertTrueVector(reportFigureSVG(denseFig, visual, null, { omitTitle: true }));
 assert.doesNotMatch(embeddedSvg, /font-size="28"/u, 'omitTitle suppresses redundant top-left title');
 assert.match(embeddedSvg, /aria-label="各服务场景满意度得分比较"/u, 'accessible label stays intact');
 assert.match(embeddedSvg, />n = 320</u, 'sample size badge stays visible when omitTitle is true');

 const longFourFig = parseReportFigure({
  ...base, id:'f-wrap', labels:['智能健康监测终端','社区助餐送餐服务','家庭医生签约协同','适老化无障碍改造'],
  series:[{name:'综合均值',values:[4.1,3.9,4.3,3.7]}],
 });
 const wrapSvg = assertTrueVector(reportFigureSVG(longFourFig, visual));
 assert.match(wrapSvg, /<tspan\b[^>]*>智能健康<\/tspan><tspan\b[^>]*>监测终端<\/tspan>/u, 'long labels with <7 categories wrap into 2 crisp <tspan> lines');
});

test('Van Westendorp plot requires genuine curve crossing or contact before labeling OPP/IDP/PMC/PME thresholds', async () => {
 const baseSnap = {
  id: 'vw-non-cross',
  title: '定价敏感度未相交边界核验',
  sourceName: 'unit-test',
  sourceUrl: '',
  sourceHash: 'a'.repeat(64),
  resultHash: 'b'.repeat(64),
  classification: 'simulated',
  method: 'van_westendorp_psm',
  n: 260,
  total: 260,
  headers: ['价格（元）', '太便宜（%）', '便宜（%）', '偏贵（%）', '太贵（%）'],
  // All pairs stay strictly separated across observed prices (minimum gap = 4 <= 12) without touching or crossing
  rows: [
   [10, 96, 98, 2, 1],
   [15, 84, 88, 12, 6],
   [20, 72, 78, 24, 16],
   [25, 58, 66, 36, 28],
   [30, 52, 56, 44, 48],
  ],
  metrics: [],
  warnings: [],
 };
 assert.equal(figurePlan(baseSnap, 1, '#0F766E').kind, 'vanWestendorp');
 const nonCrossSvg = assertTrueVector(await figureSVG(baseSnap, 1, '#0F766E'));
 assert.doesNotMatch(nonCrossSvg, /OPP\s*=/u, 'non-crossing curves must not render fake OPP threshold');
 assert.doesNotMatch(nonCrossSvg, /IDP\s*=/u, 'non-crossing curves must not render fake IDP threshold');
 assert.doesNotMatch(nonCrossSvg, /可接受价格带/u, 'non-crossing curves must not render fake acceptable price band');

 // Curves that genuinely cross render accurate OPP/IDP labels
 const crossSnap = {
  ...baseSnap,
  id: 'vw-cross',
  rows: [
   [10, 92, 96, 4, 1],
   [15, 68, 82, 18, 6],
   [20, 32, 54, 46, 24],
   [25, 10, 22, 78, 56],
   [30, 2, 6, 94, 88],
  ],
 };
 const crossSvg = assertTrueVector(await figureSVG(crossSnap, 1, '#0F766E'));
 assert.match(crossSvg, /OPP\s*=/u, 'crossing curves must label OPP');
 assert.match(crossSvg, /IDP\s*=/u, 'crossing curves must label IDP');
});

test('Survival curve plot selects exact Log-Rank p-value rather than chi-square test statistic', async () => {
 const makeKmSnap = (id, metrics) => ({
  id,
  title: '用户十二个月持续留存曲线',
  sourceName: 'unit-test',
  sourceUrl: '',
  sourceHash: 'a'.repeat(64),
  resultHash: 'b'.repeat(64),
  classification: 'simulated',
  method: 'survival',
  n: 240,
  total: 240,
  headers: ['随访月份', '优化服务组生存概率', '常规对照组生存概率'],
  rows: [
   [0, 1.0, 1.0],
   [3, 0.93, 0.84],
   [6, 0.83, 0.66],
   [9, 0.74, 0.49],
   [12, 0.65, 0.37],
  ],
  metrics,
  warnings: [],
 });

 // Case 1: chi-square < 1 (0.42) precedes two-sided p-value (0.003) -> must render p = 0.003, NOT p = 0.420
 const svgSmallChi = assertTrueVector(
  await figureSVG(
   makeKmSnap('km-small-chi', [
    { label: 'Log-Rank χ²', value: 0.42 },
    { label: '双侧 p 值', value: 0.003 },
   ]),
   1,
   '#0F766E',
  ),
 );
 assert.match(svgSmallChi, /Log-Rank p = 0\.003/u, 'must select two-sided p-value instead of small chi-square statistic');
 assert.doesNotMatch(svgSmallChi, /0\.420/u, 'must never render chi-square statistic as p-value');

 // Case 2: chi-square > 1 (8.75) precedes two-sided p-value (0.003) -> must NOT suppress badge, must render p = 0.003
 const svgLargeChi = assertTrueVector(
  await figureSVG(
   makeKmSnap('km-large-chi', [
    { label: 'Log-Rank χ²', value: 8.75 },
    { label: '双侧 p 值', value: 0.003 },
   ]),
   1,
   '#0F766E',
  ),
 );
 assert.match(svgLargeChi, /Log-Rank p = 0\.003/u, 'large chi-square statistic must not shadow valid p-value');

 // Case 3: ONLY chi-square statistic present (no p-value) -> omit p-value badge cleanly
 const svgChiOnly = assertTrueVector(
  await figureSVG(
   makeKmSnap('km-chi-only', [
    { label: 'Log-Rank χ²', value: 0.42 },
   ]),
   1,
   '#0F766E',
  ),
 );
 assert.doesNotMatch(svgChiOnly, /Log-Rank p/u, 'must not fabricate p-value badge from chi-square statistic');
});
