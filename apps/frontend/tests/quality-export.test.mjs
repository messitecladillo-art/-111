import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import JSZip from 'jszip';
import sharp from 'sharp';
import {getVectorPrimitives} from '../lib/vector-assets.ts';
import {buildCooccurrenceResultSnapshot,buildDiagramResultSnapshot,buildWordCloudResultSnapshot} from '../lib/diagram-figures.ts';
import {createEditorContent,parseEditorContent} from '../lib/editor-model.ts';
import {splitInlineBold} from '../lib/inline-emphasis.ts';
import {makeSlideObject,resultPayload,digestText,confirmFinding,findingSignature} from '../lib/research-quality.ts';
import {buildDocx,buildPptx} from '../lib/editor-export.ts';
import {createLatexReport,generateLatexBody,latexReportKey,buildLatexSource} from '../lib/latex-report.ts';
import {assertTrueVector,chartSVG,sanitizeExportAltText} from '../lib/quality-export.ts';
import {inspectOfficePackage} from '../lib/office-package.ts';
const renderSvg=async svg=>new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
const word=c=>buildDocx(c,undefined,renderSvg);

test('Word and PowerPoint distinguish terms, documents and framework nodes from respondents',async()=>{
 const words=[{word:'送餐',weight:7},{word:'取餐',weight:4}];
 const results=await Promise.all([
  buildCooccurrenceResultSnapshot({id:'net',title:'模拟共现',words,documentCount:36,links:[{source:'送餐',target:'取餐',strength:3}]}),
  buildWordCloudResultSnapshot({id:'cloud',title:'助餐词云',words}),
  buildDiagramResultSnapshot({id:'frame',title:'研究设计',spec:{direction:'LR',nodes:[{id:'a',label:'研究问题'},{id:'b',label:'调查设计'},{id:'c',label:'实施试点'}],edges:[{source:'a',target:'b'},{source:'b',target:'c'}]}}),
 ]);
 const c=await fixture();
 c.quality.results=results;
 c.report=results.map((r,i)=>({id:'section'+i,title:r.title,body:'',source:'',blocks:[{id:'chart'+i,kind:'chart',evidenceId:r.id,valueColumn:1,text:r.title}]}));
 c.slides=results.map((r,i)=>({...c.slides[0],id:'slide'+i,objects:[makeSlideObject('chart',{evidenceId:r.id,x:5,y:5,width:90,height:85})]}));
 const doc=await JSZip.loadAsync(await(await word(c)).arrayBuffer());
 const slides=await JSZip.loadAsync(await(await buildPptx(c,renderSvg)).arrayBuffer());
 const documentXml=await doc.file('word/document.xml').async('string');
 const labels=[/36 条语料 · 2 个词项/u,/2 个词项/u,/3 个节点/u];
 for (const [i,expected] of labels.entries()){
  const slide=await slides.file(`ppt/slides/slide${i+1}.xml`).async('string');
  const notes=await slides.file(`ppt/notesSlides/notesSlide${i+1}.xml`).async('string');
  assert.match(documentXml,expected);
  assert.match(slide.match(/<a:t>[^<]+<\/a:t>/gu).join(' '),expected);
  assert.match(slide.match(/descr="[^"]+"/gu).join(' '),expected);
  assert.match(notes,expected);
  assert.doesNotMatch(slide+notes,/有效样本|\bn\s*=/u);
 }
 assert.doesNotMatch(documentXml,/有效样本|\bn\s*=/u);
});
async function fixture(){
 const r={id:'freq',title:'公开参考结果',sourceName:'公开资料',sourceUrl:'https://example.org/data',sourceHash:'a'.repeat(64),resultHash:'0'.repeat(64),classification:'public',method:'frequency',n:8,total:10,headers:['类别','人数','比例'],rows:[['甲',3,.375],['乙',5,.625]],metrics:[],warnings:[]};r.resultHash=await digestText(JSON.stringify(resultPayload(r)));
 const c=createEditorContent();c.version=2;c.quality={version:1,results:[r],findings:[]};
 c.report=[{id:'s',title:'研究结果',body:'保留正文',source:'原始说明',blocks:[{id:'t',kind:'table',text:'比较表',evidenceId:'freq',valueColumn:1},{id:'g',kind:'chart',text:'分类人数',evidenceId:'freq',valueColumn:1}]}];
 c.slides=[{id:'slide',title:'研究结果',body:'',aside:'',notes:'原始讲稿',layout:'chart',objects:[makeSlideObject('vector',{assetId:'mosaic-edge',x:80,y:0,width:20,height:20}),makeSlideObject('chart',{evidenceId:'freq',x:5,y:22,width:50,height:65}),makeSlideObject('table',{evidenceId:'freq',x:58,y:22,width:38,height:60,fontSize:16}),makeSlideObject('text',{text:'研究结果',x:5,y:5,width:70,height:10,fontSize:28})]}];return c;
}
test('Word uses native centered three-line table and authoritative SVG chart',async()=>{
 const zip=await JSZip.loadAsync(await (await word(await fixture())).arrayBuffer()),doc=await zip.file('word/document.xml').async('string');
 assert.match(doc,/<w:tbl>/);assert.match(doc,/w:sz="12"/);assert.match(doc,/w:sz="6"/);assert.match(doc,/w:pStyle w:val="ReportTableText"/);assert.match(doc,/3/);assert.match(doc,/0.375/);assert.match(doc,/有效样本 n = 8（共 10）/);assert.match(doc,/asvg:svgBlip/);
 const styles=await zip.file('word/styles.xml').async('string');assert.match(styles.match(/<w:style\b[^>]*w:styleId="ReportTableText"[\s\S]*?<\/w:style>/)[0],/<w:jc w:val="center"\/>/);
 const files=Object.values(zip.files).filter(f=>f.name.endsWith('.svg'));assert.equal(files.length,1);const svg=await files[0].async('string');assert.match(svg,/<path/);assert.doesNotMatch(svg,/<image|data:image|href=|<style/);assert.match(svg,/>5</);
});
test('PPT has native chart workbook, editable centered table, text and vector shapes',async()=>{
 const zip=await JSZip.loadAsync(await (await buildPptx(await fixture())).arrayBuffer());const slide=await zip.file('ppt/slides/slide1.xml').async('string');
 assert.match(slide,/<c:chart/);assert.match(slide,/<a:tbl>/);assert.match(slide,/w="19050"/);assert.match(slide,/w="9525"/);assert.match(slide,/algn="ctr"/);assert.doesNotMatch(slide,/svgBlip|<p:pic>/);assert.match(slide,/研究结果/);
 const chart=await zip.file('ppt/charts/chart1.xml').async('string');assert.match(chart,/<c:v>3<\/c:v>/);assert.match(chart,/<c:v>5<\/c:v>/);assert.match(chart,/externalData/);assert.ok(Object.keys(zip.files).some(n=>n.includes('embeddings')&&n.endsWith('.xlsx')));
 const notes=await zip.file('ppt/notesSlides/notesSlide1.xml').async('string');assert.match(notes,/原始讲稿/);assert.match(notes,/n=8 \/ 10/);assert.equal(Object.keys(zip.files).filter(n=>/^ppt\/media\//.test(n)&&!n.endsWith('/')).length,0);assert.ok([...slide.matchAll(/<a:prstGeom prst="rect"/g)].length>=6);
});
test('LaTeX exports the complete table and embeds the chart as the product rendering',async()=>{
 const c=await fixture(),draft=await createLatexReport(c),body=draft.body;assert.match(body,/\\toprule\[1.5bp\]/);assert.match(body,/\\midrule\[0.75bp\]/);assert.match(body,/\\bottomrule\[1.5bp\]/);assert.match(body,/\\begin\{tabular\}\{ccc\}/);assert.match(body,/\\ResearchImage\{0\}/);assert.doesNotMatch(body,/\\begin\{axis\}/);assert.match(body,/0.375/);assert.match(body,/保留正文/);
 const full=buildLatexSource({title:c.title,subtitle:c.subtitle,body,options:{part:'main',includeCover:true,includeToc:true,firstLineChars:2,numberPages:true},figureImages:['chart']});assert.match(full,/\\usepackage\{graphicx\}/);assert.doesNotMatch(full,/\\usepackage\{pgfplots\}/);
 assert.throws(()=>buildLatexSource({title:c.title,subtitle:c.subtitle,body,options:{part:'main',includeCover:true,includeToc:true,firstLineChars:2,numberPages:true}}),/图表引用不在/,'a chart needs its image');
 const before=latexReportKey(c);c.report[0].blocks[0].text='新表题';assert.notEqual(latexReportKey(c),before);
});
test('tampered result hash prevents every async output',async()=>{const c=await fixture();c.quality.results[0].rows[0][1]=300;await assert.rejects(word(c),/指纹/);await assert.rejects(buildPptx(c),/指纹/);await assert.rejects(createLatexReport(c),/指纹/);});
test('missing references and overflowing objects fail instead of silently dropping content',async()=>{const c=await fixture();c.slides[0].objects[1].evidenceId='missing';await assert.rejects(buildPptx(c),/不存在/);c.slides[0].objects=[makeSlideObject('text',{text:'正文'.repeat(800),width:10,height:5})];await assert.rejects(buildPptx(c),/分拆/);c.report[0].blocks=[{id:'math',kind:'formula',text:'x^2',evidenceId:'',valueColumn:1}];const math=await JSZip.loadAsync(await (await word(c)).arrayBuffer());assert.match(await math.file('word/document.xml').async('string'),/<m:oMathPara>[\s\S]*<m:sSup>/);assert.match(generateLatexBody(c),/x\^2/);c.report[0].blocks[0].text='\\frac{x';await assert.rejects(word(c),/公式无法解析/);});
test('true SVG rejects disguised bitmap, scripts, external resources and unsafe formula commands',async()=>{for(const svg of ['<svg><image href="x"/></svg>','<svg><script/></svg>','<svg><path href="https://bad"/></svg>','<svg><filter/></svg>'])assert.throws(()=>assertTrueVector(svg));const c=await fixture();assert.match(chartSVG(c.quality.results[0],1),/>3</);c.report[0].blocks=[{id:'bad',kind:'formula',text:'\\input{secret}',evidenceId:'',valueColumn:1}];assert.throws(()=>generateLatexBody(c),/非数学/);});

test('unsupported native transforms and overfull LaTeX tables require explicit adjustment',async()=>{const c=await fixture();c.slides[0].objects[1].rotation=25;await assert.rejects(buildPptx(c),/旋转/);c.report[0].blocks=[c.report[0].blocks[0]];c.quality.results[0].rows=Array.from({length:26},(_,i)=>['类别'+i,i,i]);assert.match(generateLatexBody(c),/\\begin\{longtable\}/);c.quality.results[0].rows=Array.from({length:121},(_,i)=>['类别'+i,i,i]);assert.throws(()=>generateLatexBody(c),/分拆/);c.report[0].blocks=[{id:'f',kind:'formula',text:'\\write18{command}',evidenceId:'',valueColumn:1}];assert.throws(()=>generateLatexBody(c),/非数学/);assert.throws(()=>assertTrueVector('<svg onload="alert(1)"><rect/></svg>'));});


test('explicit empty object page stays blank instead of resurrecting legacy content',async()=>{const c=await fixture();c.slides[0]={...c.slides[0],objects:[],title:'已删除标题',body:'已删除正文'};const zip=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer());const xml=await zip.file('ppt/slides/slide1.xml').async('string');assert.doesNotMatch(xml,/已删除标题|已删除正文|<a:t>|<c:chart|<a:tbl>/);});
test('scope and missing-value context survive Word, PPT notes and LaTeX',async()=>{const c=await fixture(),r=c.quality.results[0];r.warnings=['原表10行，筛选后9行，共同应答范围8行','缺失编码：99'];r.resultHash=await digestText(JSON.stringify(resultPayload(r)));const doc=await JSZip.loadAsync(await (await word(c)).arrayBuffer());const ppt=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer());for(const text of [await doc.file('word/document.xml').async('string'),await ppt.file('ppt/notesSlides/notesSlide1.xml').async('string'),generateLatexBody(c)]){assert.match(text,/共同应答范围8行/);assert.match(text,/缺失编码：99/);}});
test('missing or stale chapter findings prevent every export',async()=>{const c=await fixture();c.quality.findings=[confirmFinding({id:'f',title:'分类差异',question:'哪类更多',evidenceIds:['freq'],interpretation:'乙为5，甲为3',alternatives:'仅描述统计',scope:'公开数据8条',action:'进一步检验',status:'draft',confirmedHashes:{}},c.quality)];c.report[0].findingIds=['f'];c.report[0].findingSnapshots={f:findingSignature(c.quality.findings[0])};await word(c);await buildPptx(c);generateLatexBody(c);c.quality.findings[0].status='draft';await assert.rejects(word(c),/待复核/);await assert.rejects(buildPptx(c),/待复核/);assert.throws(()=>generateLatexBody(c),/待复核/);c.quality.findings[0].status='confirmed';c.quality.results[0].n=7;c.quality.results[0].resultHash=await digestText(JSON.stringify(resultPayload(c.quality.results[0])));await assert.rejects(word(c),/待复核/);await assert.rejects(buildPptx(c),/待复核/);assert.throws(()=>generateLatexBody(c),/待复核/);c.report[0].findingIds=['missing'];await assert.rejects(word(c),/不存在/);await assert.rejects(buildPptx(c),/不存在/);assert.throws(()=>generateLatexBody(c),/不存在/);});
test('display uses three decimals while native chart data retains full precision',async()=>{const c=await fixture(),r=c.quality.results[0];r.rows[0][1]=1/3;r.resultHash=await digestText(JSON.stringify(resultPayload(r)));const zip=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer());assert.match(await Object.values(zip.files).find(f=>/^ppt\/charts\/chart\d+\.xml$/.test(f.name)).async('string'),/<c:v>0.3333333333333333<\/c:v>/);assert.match(await zip.file('ppt/slides/slide1.xml').async('string'),/>0.333</);assert.match(generateLatexBody(c),/0\.333/);});


test('valid zero-row table snapshots are rejected consistently before native export',async()=>{
 const c=await fixture(),r=c.quality.results[0];r.rows=[];r.n=0;r.resultHash=await digestText(JSON.stringify(resultPayload(r)));c.report[0].blocks=[c.report[0].blocks[0]];c.slides[0].objects=[c.slides[0].objects[2]];
 const parsed=parseEditorContent(c);assert.equal(parsed.quality.results[0].rows.length,0);
 const actionable=/没有数据行.*调整筛选或共同应答范围.*重新计算.*移除/;
 await assert.rejects(word(parsed),actionable);await assert.rejects(buildPptx(parsed),actionable);await assert.rejects(createLatexReport(parsed),actionable);assert.throws(()=>generateLatexBody(parsed),actionable);
 r.rows=[['甲',0,0]];r.resultHash=await digestText(JSON.stringify(resultPayload(r)));const doc=await JSZip.loadAsync(await (await word(c)).arrayBuffer());const xml=await doc.file('word/document.xml').async('string');assert.match(xml,/>0</);assert.equal([...xml.matchAll(/<w:bottom\b(?=[^>]*w:val="single")(?=[^>]*w:sz="12")[^>]*\/>/g)].length,3);await buildPptx(c);assert.match(generateLatexBody(c),/甲 & 0 & 0/);
});
test('zero-row charts cannot produce empty SVG, native PPT chart or PGF plot',async()=>{
 const c=await fixture(),r=c.quality.results[0];r.rows=[];r.n=0;r.resultHash=await digestText(JSON.stringify(resultPayload(r)));c.report[0].blocks=[c.report[0].blocks[1]];c.slides[0].objects=[c.slides[0].objects[1]];
 assert.throws(()=>chartSVG(r,1),/1–50 个有效类别/);await assert.rejects(word(c),/没有数据行.*改用表格/);await assert.rejects(buildPptx(c),/1–50 个有效类别/);await assert.rejects(createLatexReport(c),/1–50 个有效类别/);
});

test('edited and reconfirmed finding requires renewing the chapter snapshot in every export',async()=>{
 const c=await fixture();const finding=confirmFinding({id:'f',title:'分类差异',question:'哪类更多',evidenceIds:['freq'],interpretation:'乙为5，甲为3',alternatives:'仅描述统计',scope:'公开数据8条',action:'进一步检验',status:'draft',confirmedHashes:{}},c.quality);c.quality.findings=[finding];c.report[0].findingIds=['f'];c.report[0].findingSnapshots={f:findingSignature(finding)};
 await word(c);await buildPptx(c);await createLatexReport(c);
 const keyBefore=latexReportKey(c);c.quality.findings[0]=confirmFinding({...finding,interpretation:'经重新审阅后的解释：乙更多，但不能推断因果'},c.quality);
 const stale=/发现内容已更新.*核对章节.*更新关联/;await assert.rejects(word(c),stale);await assert.rejects(buildPptx(c),stale);await assert.rejects(createLatexReport(c),stale);assert.throws(()=>generateLatexBody(c),stale);
 c.report[0].findingSnapshots.f=findingSignature(c.quality.findings[0]);assert.notEqual(latexReportKey(c),keyBefore);await word(c);await buildPptx(c);await createLatexReport(c);
});

test('finding-only chapters still verify result payload hashes in all async exports',async()=>{
 const c=await fixture();const f=confirmFinding({id:'f',title:'分类差异',question:'哪类更多',evidenceIds:['freq'],interpretation:'乙为5，甲为3',alternatives:'仅描述统计',scope:'公开数据8条',action:'进一步检验',status:'draft',confirmedHashes:{}},c.quality);c.quality.findings=[f];c.report[0].blocks=[];c.report[0].findingIds=['f'];c.report[0].findingSnapshots={f:findingSignature(f)};c.slides[0].objects=[];
 c.quality.results[0].rows[0][1]=300;
 await assert.rejects(word(c),/指纹/);await assert.rejects(buildPptx(c),/指纹/);await assert.rejects(createLatexReport(c),/指纹/);
});
test('native chart labels use explicit placement and avoid optional decimal point artifacts',async()=>{
 const c=await fixture();let zip=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer());let xml=await Object.values(zip.files).find(f=>/^ppt\/charts\/chart\d+\.xml$/.test(f.name)).async('string');assert.match(xml,/formatCode="0"/);assert.match(xml,/<c:dLblPos val="ctr"/);
 const r=c.quality.results[0];r.rows[0][1]=1/3;r.resultHash=await digestText(JSON.stringify(resultPayload(r)));zip=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer());xml=await Object.values(zip.files).find(f=>/^ppt\/charts\/chart\d+\.xml$/.test(f.name)).async('string');assert.match(xml,/formatCode="0.000"/);assert.match(xml,/<c:v>0.3333333333333333<\/c:v>/);
});
test('Word chart and captions remain a local group without binding the whole report',async()=>{
 const zip=await JSZip.loadAsync(await (await word(await fixture())).arrayBuffer()),xml=await zip.file('word/document.xml').async('string');const paragraphs=[...xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(m=>m[0]);assert.match(paragraphs.find(p=>p.includes('asvg:svgBlip')),/<w:keepNext\/>/);assert.doesNotMatch(paragraphs.find(p=>p.includes('ReportFigureCaption')&&p.includes('分类人数')),/<w:keepNext\/>/,'nothing follows a caption now that no source line is printed');assert.doesNotMatch(paragraphs.find(p=>p.includes('保留正文')),/<w:keepNext\/>/);
});

test('native decorative geometry preserves vector shapes, negative line direction and transforms',async()=>{
 const c=await fixture();const assets=['mosaic-edge','focus-loop','path-ribbon'];c.slides[0].objects=assets.map((assetId,i)=>makeSlideObject('vector',{assetId,x:5+i*30,y:10,width:25,height:65,rotation:25,opacity:.8}));const zip=await JSZip.loadAsync(await (await buildPptx(c)).arrayBuffer()),xml=await zip.file('ppt/slides/slide1.xml').async('string');
 assert.doesNotMatch(xml,/<p:pic>|svgBlip/);assert.equal(Object.keys(zip.files).filter(n=>/^ppt\/media\//.test(n)&&!n.endsWith('/')).length,0);
 const expected=assets.reduce((n,id)=>n+getVectorPrimitives(id).length,0);assert.equal([...xml.matchAll(/<p:sp>/g)].length,expected);assert.match(xml,/flipV="1"/);assert.match(xml,/rot="1500000"/);assert.match(xml,/prst="ellipse"/);assert.match(xml,/prst="roundRect"/);assert.match(xml,/<a:alpha val=/);
});
test('headless Word chart requires a real renderer and supplied preview contains chart pixels',async()=>{
 const c=await fixture();await assert.rejects(buildDocx(c),/兼容预览需要渲染器/);const zip=await JSZip.loadAsync(await (await word(c)).arrayBuffer()),file=Object.values(zip.files).find(f=>/^word\/media\/.*\.png$/.test(f.name));assert.ok(file);
 const png=await file.async('nodebuffer'),metadata=await sharp(png).metadata(),stats=await sharp(png).stats();const svg=await Object.values(zip.files).find(f=>/^word\/media\/.*\.svg$/.test(f.name)).async('string');assert.equal(metadata.width,960);assert.equal(metadata.height,Number(/<svg[^>]*?\bheight="(\d+)"/.exec(svg)[1]),'the preview keeps the figure’s own height');assert.ok(stats.channels.some(channel=>channel.stdev>10));assert.match(await zip.file('word/document.xml').async('string'),/asvg:svgBlip/);
});

test('DOCX wp:docPr and PPTX p:cNvPr write non-empty sanitized Chinese descr without hex colors or brackets',async()=>{
 assert.equal(sanitizeExportAltText('「智」守【分布】{表} (#0F766E / #234E80)'), '“智”守分布表');
 assert.equal(sanitizeExportAltText('#0F766E', '统计图表'), '统计图表');

 const pngBytes=await sharp({create:{width:840,height:1188,channels:3,background:{r:245,g:248,b:250}}}).png().toBuffer();
 const b64Png=pngBytes.toString('base64');
 const c=await fixture();
 c.version=3;
 c.title='银发「智」守【研究】{主卷} #0F766E';
 c.subtitle='『社区』智能终端调查 #234E80';
 c.coverImage={schema:'CoverImage/v1',mime:'image/png',data:b64Png,widthPx:840,heightPx:1188,note:'题名字形在图中 #0F766E'};
 c.frameImage={schema:'FrameImage/v1',mime:'image/png',data:b64Png,widthPx:840,heightPx:1188,note:'装饰页框 #8A3449'};
 const r=c.quality.results[0];
 r.title='「智」守【分类】结果 #0F766E';
 r.sourceName='【公开】样本库{v1} #234E80';
 r.resultHash=await digestText(JSON.stringify(resultPayload(r)));
 c.report[0].blocks[1].text='「智」守【分类】人数{图} #0F766E';
 c.slides.push({id:'layout-two',title:'「银发」核心发现 #0F766E',body:'样本分布稳健。',aside:'「侧栏」说明 #234E80',notes:'备注说明',layout:'two-column'});

 const docxBytes=new Uint8Array(await (await word(c)).arrayBuffer());
 const pptxBytes=new Uint8Array(await (await buildPptx(c,renderSvg)).arrayBuffer());
 assert.equal(inspectOfficePackage(docxBytes,'docx').kind,'docx');
 assert.equal(inspectOfficePackage(pptxBytes,'pptx').kind,'pptx');

 const docZip=await JSZip.loadAsync(docxBytes);
 let docPrCount=0;
 for(const name of Object.keys(docZip.files).filter(n=>/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(n))){
  const xml=await docZip.file(name).async('string');
  for(const m of xml.matchAll(/<wp:docPr\b([^>]*?)\/?>/g)){
   docPrCount++;
   const descr=/\bdescr="([^"]*)"/.exec(m[1])?.[1]??'';
   assert.ok(descr.trim().length>0,`${name} wp:docPr must carry non-empty descr`);
   assert.match(descr,/[\u4e00-\u9fff]/u,`${name} wp:docPr descr must contain Chinese`);
   assert.doesNotMatch(descr,/[【】「」『』{}]|#[0-9A-Fa-f]{3,8}\b/u,`${name} wp:docPr descr must be clean: ${descr}`);
  }
 }
 assert.ok(docPrCount>=3,'cover image, header frame image, and SVG chart all carry wp:docPr descr');

 const pptZip=await JSZip.loadAsync(pptxBytes);
 let cNvPrCount=0;
 for(const name of Object.keys(pptZip.files).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n))){
  const xml=await pptZip.file(name).async('string');
  for(const m of xml.matchAll(/<p:cNvPr\b([^>]*?)\/?>/g)){
   cNvPrCount++;
   const descr=/\bdescr="([^"]*)"/.exec(m[1])?.[1]??'';
   assert.ok(descr.trim().length>0,`${name} p:cNvPr must carry non-empty descr`);
   assert.match(descr,/[\u4e00-\u9fff]/u,`${name} p:cNvPr descr must contain Chinese`);
   assert.doesNotMatch(descr,/[【】「」『』{}]|#[0-9A-Fa-f]{3,8}\b/u,`${name} p:cNvPr descr must be clean: ${descr}`);
  }
 }
 assert.ok(cNvPrCount>=10,'all PPTX charts, tables, vector primitives, shapes, and text frames carry p:cNvPr descr');
});

test('Phase 4C DOCX fidelity: 98mm figure cap, OMML+bold in ResultTable, [1050,6200,1050] noWrap equation + exotic macro fallback, inline block weaving, tight table spacing, <=8-char noWrap, body frame headers, and cover eyebrow/team',async()=>{
 const c=await fixture();
 c.version=3;
 const richRes={
  id:'rich-reg',title:'多元回归与拟合优度结果',sourceName:'田野调查库',sourceUrl:'',sourceHash:'d'.repeat(64),resultHash:'0'.repeat(64),
  classification:'user_provided',method:'custom',n:420,total:450,
  headers:['模型指标','$R^2$ / $\\chi^2$','显著性','95% 置信区间'],
  rows:[
   ['**核心路径**','0.418','<0.001','[0.312, 0.524]'],
   ['稳健对照','$p < 0.001$','0.375','[0.210, 0.440]'],
  ],
  metrics:[],warnings:[],
 };
 richRes.resultHash=await digestText(JSON.stringify(resultPayload(richRes)));
 const tallSvgSnap={...c.quality.results[0],id:'tall-fig'};
 tallSvgSnap.resultHash=await digestText(JSON.stringify(resultPayload(tallSvgSnap)));
 const pngBytes=await sharp({create:{width:840,height:1188,channels:4,background:{r:15,g:118,b:110,alpha:0.2}}}).png().toBuffer();
 c.frameImage={schema:'FrameImage/v1',mime:'image/png',data:pngBytes.toString('base64'),widthPx:840,heightPx:1188,note:'透明装饰页框'};
 c.quality.results=[c.quality.results[0],richRes,tallSvgSnap];
 c.report=[
  {id:'abs',title:'摘要',body:'本研究开展分层实证调查。',source:''},
  {
   id:'sec-main',
   title:'一、回归建模与核心发现',
   body:'第一段先引用 [[表:tbl-rich]] 展示回归系数。\n第二段随后讨论后续发现与 [[式:eq-exotic]] 表达式。',
   source:'',
   blocks:[
    {id:'tbl-rich',kind:'table',text:'多元回归模型结果表',evidenceId:'rich-reg',valueColumn:1},
    {id:'eq-exotic',kind:'formula',text:'\\mathbbm{1}_{A} + \\beta_1 X_i',evidenceId:'',valueColumn:1},
    {id:'fig-tall',kind:'chart',text:'分类分布比例图',evidenceId:'tall-fig',valueColumn:1},
   ],
  },
 ];
 const zip=await JSZip.loadAsync(await (await buildDocx(parseEditorContent(c),undefined,renderSvg)).arrayBuffer());
 const docXml=await zip.file('word/document.xml').async('string');
 const stylesXml=await zip.file('word/styles.xml').async('string');

 // 1. Honest cover metadata: plain cover with NO confirmed competition/team fields omits them cleanly (zero fabrication!)
 assert.doesNotMatch(docXml,/益普索杯|正大杯|第十七届/u,'plain cover without confirmed competitionName must omit competition eyebrow');
 assert.doesNotMatch(docXml,/参赛团队：/u,'plain cover without confirmed teamName must omit fabricated team signature');

 // 1b. Cover with explicitly supplied confirmed competition/team fields renders exact confirmed metadata cleanly
 const confirmedPlainZip=await JSZip.loadAsync(await (await buildDocx(
  {...parseEditorContent(c),coverTypography:{competitionName:'第十六届全国大学生市场调查与分析大赛',teamName:'寻脉实证调研队'}},
  undefined,
  renderSvg,
 )).arrayBuffer());
 const confirmedPlainXml=await confirmedPlainZip.file('word/document.xml').async('string');
 assert.match(confirmedPlainXml,/第十六届全国大学生市场调查与分析大赛/u,'confirmed competitionName must render verbatim');
 assert.doesNotMatch(confirmedPlainXml,/益普索杯|第十七届/u,'confirmed earlier edition must never be overwritten with 17th edition');
 assert.match(confirmedPlainXml,/参赛团队：寻脉实证调研队/u,'confirmed blind-safe teamName must render cleanly');

 // 1c. Non-embedded coverImage with NO metadata omits eyebrow/team while retaining cover image; unsafe institution teamName is omitted cleanly
 const nonEmbeddedCoverPng=await sharp({create:{width:840,height:1188,channels:3,background:{r:244,g:248,b:250}}}).png().toBuffer();
 const withNonEmbeddedCover={
  ...parseEditorContent(c),
  coverImage:{schema:'CoverImage/v1',mime:'image/png',data:nonEmbeddedCoverPng.toString('base64'),widthPx:840,heightPx:1188,note:'简洁底图封面'},
 };
 const noMetaArtZip=await JSZip.loadAsync(await (await buildDocx(withNonEmbeddedCover,undefined,renderSvg)).arrayBuffer());
 const noMetaArtXml=await noMetaArtZip.file('word/document.xml').async('string');
 assert.match(noMetaArtXml,/cover-image/u,'non-embedded cover artwork must still be embedded when eyebrow is omitted');
 assert.doesNotMatch(noMetaArtXml,/益普索杯|正大杯|第十七届|参赛团队：/u,'non-embedded cover without metadata must not fabricate competition or team');

 const unsafeTeamArtZip=await JSZip.loadAsync(await (await buildDocx(
  {...withNonEmbeddedCover,coverMeta:{competitionName:'“益普索杯”第十七届全国大学生市场调查与分析大赛',teamName:'某某大学调研队'}},
  undefined,
  renderSvg,
 )).arrayBuffer());
 const unsafeTeamArtXml=await unsafeTeamArtZip.file('word/document.xml').async('string');
 assert.match(unsafeTeamArtXml,/“益普索杯”第十七届全国大学生市场调查与分析大赛/u,'confirmed coverMeta competitionName renders on non-embedded cover');
 assert.doesNotMatch(unsafeTeamArtXml,/参赛团队：|某某大学/u,'blind-unsafe teamName must be omitted instead of fabricating a replacement');

 // 2. Heading1..3 are bold; ReportTableText uses compact before=10 after=10
 for(const h of ['Heading1','Heading2','Heading3']){
  const st=stylesXml.match(new RegExp(`<w:style\\b[^>]*w:styleId="${h}"[\\s\\S]*?<\\/w:style>`))?.[0]??'';
  assert.match(st,/<w:b\/>/,`${h} must be bold`);
 }
 const tblStyle=stylesXml.match(/<w:style\b[^>]*w:styleId="ReportTableText"[\s\S]*?<\/w:style>/)?.[0]??'';
 assert.match(tblStyle,/w:before="10"/);
 assert.match(tblStyle,/w:after="10"/);

 // 3. Anchor-aware inline block weaving: tbl-rich appears AFTER paragraph 1 and BEFORE paragraph 2 (skip front-matter 表目录 entry)
 const p1Pos=docXml.indexOf('第一段先引用');
 const tblPos=docXml.indexOf('多元回归模型结果表',p1Pos);
 const p2Pos=docXml.indexOf('第二段随后讨论');
 assert.ok(p1Pos>0&&tblPos>p1Pos&&p2Pos>tblPos,'cited table must weave right after first referencing paragraph');

 // 4. ResultTable renders real OMML math ($R^2$, $\chi^2$, $p < 0.001$) and **bold** inside <w:tbl>
 const dataTable=[...docXml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(m=>m[0]).find(t=>t.includes('ReportTableText'));
 assert.ok(dataTable,'expected ResultTable');
 assert.match(dataTable,/<m:oMath>/,'ResultTable must render inline TeX as real OMML');
 assert.match(dataTable,/<w:b\/>[\s\S]*?核心路径/,'ResultTable must render **bold** runs');

 // 5. <w:noWrap/> applied to <=8-char numeric cell (0.375) but NEVER to wide [lo, hi] CI bracket cell
 const ciCell=[...dataTable.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]).find(tc=>tc.includes('[0.312, 0.524]'));
 const shortNumCell=[...dataTable.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]).find(tc=>tc.includes('>0.375<'));
 assert.ok(ciCell&&!ciCell.includes('<w:noWrap/>'),'CI bracket cell must not get <w:noWrap/>');
 assert.ok(shortNumCell&&shortNumCell.includes('<w:noWrap/>'),'short <=8-char numeric cell keeps <w:noWrap/>');

 // 6. Display equation uses [1050, 6200, 1050] with <w:noWrap/> on the right label cell, and exotic macro falls back cleanly to Unicode without crashing
 const eqTable=[...docXml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(m=>m[0]).find(t=>t.includes('ReportEquation'));
 assert.ok(eqTable,'expected display equation table');
 assert.match(eqTable,/w:w="6200"/);
 assert.match(eqTable,/w:w="1050"/);
 const eqCells=[...eqTable.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(m=>m[0]);
 assert.equal(eqCells.length,3,'display equation table must keep 3 balanced cells');
 assert.match(eqCells[2],/<w:noWrap\/>/,'right equation number cell must emit <w:noWrap/> so labels like （8-1） or （10-12） never wrap');
 assert.match(eqCells[2],/<w:keepLines\/>/,'right equation number paragraph must set <w:keepLines/>');
 assert.match(eqTable.replace(/<[^>]+>/gu,''),/β₁/u);

 // 7. Embedded Word figure height capped at <= 98mm (~370px = 3,524,250 EMU)
 const inlineExtents=[...docXml.matchAll(/<wp:inline\b[\s\S]*?<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)];
 assert.ok(inlineExtents.length>=1);
 for(const ext of inlineExtents){
  const cyPx=Math.round(Number(ext[2])/9525);
  assert.ok(cyPx<=370,`Word inline figure height ${cyPx}px must be <= 370px (98mm)`);
 }

 // 8. Body section explicitly carries headerReference when frameImage is set
 const sectPrs=[...docXml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g)].map(m=>m[0]);
 assert.ok(sectPrs.length>=3);
 assert.doesNotMatch(sectPrs[0],/<w:headerReference/);
 assert.match(sectPrs[1],/<w:headerReference/);
 assert.match(sectPrs.at(-1),/<w:headerReference/,'body section must explicitly retain headerReference for WPS/LibreOffice');
});

test('Phase 4C PPTX fidelity: addSvgFigure preserves wide aspect ratio via centered letterbox and table body rows use dark neutral 1E293B',async()=>{
 const c=await fixture();
 const wideRes=await buildDiagramResultSnapshot({
  id:'wide-flow',title:'五阶段宽幅调查流程',
  spec:{direction:'LR',nodes:[{id:'a',label:'样本界定'},{id:'b',label:'抽样框构建'},{id:'c',label:'预调查净化'},{id:'d',label:'田野回访'},{id:'e',label:'模型验证'}],edges:[{source:'a',target:'b'},{source:'b',target:'c'},{source:'c',target:'d'},{source:'d',target:'e'}]},
 });
 c.quality.results.push(wideRes);
 c.slides=[{
  id:'s-aspect',title:'宽幅图与中性表测试',body:'',aside:'',notes:'',layout:'chart',
  objects:[
   makeSlideObject('chart',{evidenceId:'wide-flow',x:4,y:15,width:50,height:75}),
   makeSlideObject('table',{evidenceId:'freq',x:56,y:15,width:40,height:60,fontSize:16,color:'#0F766E'}),
  ],
 }];
 const zip=await JSZip.loadAsync(await (await buildPptx(c,renderSvg)).arrayBuffer());
 const slideXml=await zip.file('ppt/slides/slide1.xml').async('string');
 // Wide LR diagram SVG (~996x242, ratio ~4.12) inside tall box (50%x75%, ratio ~1.28) must preserve aspect via letterbox
 const picExt=/<p:pic>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(slideXml);
 assert.ok(picExt,'expected SVG figure pic element');
 const aspectRatio=Number(picExt[1])/Number(picExt[2]);
 assert.ok(aspectRatio>3.8&&aspectRatio<4.5,`Wide SVG figure must preserve intrinsic ~4.12 aspect via letterbox, got ${aspectRatio.toFixed(2)}`);
 // Native table body cells use crisp dark neutral 1E293B instead of accent color
 const tblXml=/<a:tbl>[\s\S]*?<\/a:tbl>/.exec(slideXml)?.[0]??'';
 const trList=[...tblXml.matchAll(/<a:tr\b[\s\S]*?<\/a:tr>/g)].map(m=>m[0]);
 assert.ok(trList.length>=2);
 assert.match(trList[1],/val="1E293B"/,'table body row must render in dark neutral 1E293B');
});

test('Phase 4 PPT web slide preview renders **...** inline bold segments without raw asterisk leaks while preserving line breaks and statistical stars',()=>{
 const sample='**主效应与机制**：数字化协同对采纳意愿呈正向关联（0.418**，**p < 0.01）。\n**异质性发现**：老年群体效应量达 0.642***，满足 $R^2 = 0.54$。';
 const segments=splitInlineBold(sample);
 const boldTexts=segments.filter(s=>s.bold).map(s=>s.text);
 assert.deepEqual(boldTexts,['主效应与机制','异质性发现']);
 const joined=segments.map(s=>s.text).join('');
 assert.ok(joined.includes('\n'),'line breaks must remain intact for white-space: pre-wrap slide blocks');
 assert.ok(joined.includes('0.418**'),'regression coefficient significance ** must remain intact');
 assert.ok(joined.includes('**p < 0.01'),'p-value significance ** must remain intact');
 assert.ok(joined.includes('0.642***'),'triple significance *** must remain intact');
 assert.doesNotMatch(joined,/\*\*主效应与机制\*\*|\*\*异质性发现\*\*/u,'raw ** delimiters around bold scan anchors must never leak');

 const qualityStudioSrc=fs.readFileSync(new URL('../components/editors/QualityStudio.tsx',import.meta.url),'utf8');
 const editingStudioSrc=fs.readFileSync(new URL('../components/editors/EditingStudio.tsx',import.meta.url),'utf8');
 assert.match(qualityStudioSrc,/object\.kind==='text'[\s\S]*?renderSlideInlineBold\(object\.text\)/u,'QualityGraphic must render text objects through renderSlideInlineBold');
 assert.match(editingStudioSrc,/import\s*\{[^}]*splitInlineBold[^}]*\}\s*from\s*['"]@\/lib\/inline-emphasis['"]/u,'EditingStudio must import splitInlineBold from @/lib/inline-emphasis');
 assert.match(editingStudioSrc,/<p>\{renderSlideInlineBold\(slide\.body\)\}<\/p>[\s\S]*?<aside>\{renderSlideInlineBold\(slide\.aside\)\}<\/aside>/u,'SlidePreview fallback canvas must render slide.body and slide.aside via renderSlideInlineBold');
});
