import assert from 'node:assert/strict';
import test from 'node:test';
import {buildCooccurrenceResultSnapshot,vosviewerNetworkSVG} from '../lib/diagram-figures.ts';
import {vosviewerFile} from '../lib/cooccurrence-figure.ts';
import {assertTrueVector} from '../lib/vector-svg.ts';
import {verifyResearchQuality} from '../lib/research-quality.ts';
import {readingParagraph} from '../lib/report-templates.ts';
import {suggestedNode} from '../lib/report-placement.ts';

const words=['送餐','步行','餐券','午餐','库存','窗口'].map((word,i)=>({word,weight:24-i}));
const snapshot=(links,extra={})=>buildCooccurrenceResultSnapshot({id:'network',title:'测试语料共现',documentCount:36,
  sourceName:'模拟的逐条关键词组合',classification:'simulated',words,links,...extra});
const edge=(source,target,strength)=>({source,target,strength});
const svg=r=>assertTrueVector(vosviewerNetworkSVG(r,'#285E57'));

test('sparse inputs preserve the measured pair, raw weights and isolated items for both report and VOSviewer',async()=>{
 const result=await snapshot([edge('送餐','步行',17),edge('步行','送餐',17),edge('餐券','餐券',2),edge('库存','缺词',9),edge('餐券','午餐',0)]);
 await verifyResearchQuality({version:1,results:[result],findings:[]});
 const {network}=vosviewerFile(result);
 assert.equal(result.n,36);
 assert.equal(network.items.length,6);
 assert.deepEqual(network.links,[{source_id:1,target_id:2,strength:17}]);
 for(const item of network.items.slice(2)) assert.equal(item.cluster,undefined);
 assert.equal(network.items[0].weights.Occurrences,24);
 assert.equal(network.items[0].weights['Total link strength'],17);
 assert.equal((svg(result).match(/stroke-opacity=/g)??[]).length,1);
 assert.match(svg(result),/模拟语料/u);
 assert.match(readingParagraph(result),/36 条.*6 个词项及 1 对共现关系.*共现权重为 17/u);
 assert.equal(suggestedNode(result),'sample.descriptive');
 assert.equal(suggestedNode({...result,sourceName:'所引文献题名'}),'intro.literature');
});

test('single-term, frequency-only and historical maps do not acquire network edges or substitute themes',async()=>{
 for(const n of [0,1,3,6]){
  const r=await snapshot([],{words:words.slice(0,n)});
  assert.doesNotMatch(svg(r),/技术接受机制|核心调查对象|stroke-opacity=/);
  if(n)assert.equal(vosviewerFile(r).network.items.length,n);
 }
 const old=await snapshot([edge('送餐','步行',5)]);
 old.rows[0][5]=JSON.stringify({c:0,e:[[1,.9]]});
 assert.match(svg(old),/旧版网络缺少可核验/u);
 assert.match(readingParagraph(old),/待复核/u);
 assert.doesNotMatch(readingParagraph(old),/4 个|缺口/u);
 assert.throws(()=>vosviewerFile(old),/重新生成/u);
});

test('stronger input links change the layout and stay distinct in the interchange file',async()=>{
 const links=[edge('送餐','步行',6),edge('步行','餐券',4),edge('餐券','送餐',2),edge('送餐','窗口',1)];
 const normal=await snapshot(links);
 const changed=await snapshot([edge('送餐','步行',24),...links.slice(1)]);
 const file=vosviewerFile(normal);
 assert.deepEqual(file,vosviewerFile(normal));
 assert.deepEqual(file.network.links.map(e=>e.strength).sort((a,b)=>a-b),[1,2,4,6]);
 assert.notDeepEqual(file.network.items.map(n=>[n.x,n.y]),vosviewerFile(changed).network.items.map(n=>[n.x,n.y]));
});

test('dense display discloses its drawing limit while the VOS file preserves every positive measured pair',async()=>{
 const terms=Array.from({length:33},(_,i)=>({word:'词项'+i,weight:50-i}));
 terms[0].word='问卷<A&B>';
 const links=terms.flatMap((a,i)=>terms.slice(i+1).map(b=>edge(a.word,b.word,1)));
 const r=await snapshot(links,{words:terms});const file=vosviewerFile(r).network;
 assert.equal(file.links.length,528);
 assert.equal(file.items[0].label,'问卷<A&B>');
 assert.match(svg(r),/图中显示 100 条/u);
 assert.doesNotMatch(svg(r),/<A&B>/);
 assert.deepEqual(new Set(file.items.map(n=>n.cluster)).size,1);
});

test('disconnected components and long terms keep original labels in the VOS file and accessible SVG titles',async()=>{
 const long='社区长者预约送餐与高峰时段的营养搭配及到户服务体验';
 const r=await snapshot([edge(long,'其他词',4),edge('独立甲','独立乙',3)],{words:[long,'其他词','独立甲','独立乙'].map(word=>({word,weight:5}))});
 assert.equal(vosviewerFile(r).network.links.length,2);
 assert.equal(vosviewerFile(r).network.items.some(n=>n.label===long),true);
 assert.match(svg(r),new RegExp('<title>'+long+'</title>'));
 assert.match(svg(r),/…<\/text>/);
});
