import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWordCloudResultSnapshot } from '../lib/diagram-figures.ts';
import { figureSVG, parseColorToUpperHex } from '../lib/report-figures.ts';
import { figureInk } from '../lib/figure-palette.ts';
import { reportCloudObject, reportObjectMask } from '../lib/report-cloud-objects.ts';
import { generateDenseWordCloudArt } from '../lib/agent/image-gen-engine.ts';
import { assertTrueVector } from '../lib/vector-svg.ts';

const words = ['时段', '价格', '距离', '路线', '提醒'].map((word, i) => ({ word, weight: 24 - i * 3.5 }));
const colors = { primary: '#315D55', secondary: '#805433', accent: '#EA263E' };
const draft = { accent: 'blue', reportFrame: { status: 'approved', palette: colors } };
const sample = (topic, id) => buildWordCloudResultSnapshot({ title: '开放题建言', topic, id, words, classification: 'simulated' });

test('report exports retain theme, fill only with observed terms, and preserve the order of fractional weights', async () => {
  const renders = new Set();
  for (const [topic, name] of [['长者助餐服务', 'care_bowl'], ['校园夜间接驳', 'transit_bus'], ['博物馆导览', 'museum_arch'], ['川渝餐饮：火锅辣度选择', 'hotpot']]) {
    const result = await sample(topic, name);
    const saved = result.metrics.find(m => m.label === '词云轮廓编号').value;
    const design = reportCloudObject('', [], saved);
    assert.equal(design.name, name);
    assert.ok(reportObjectMask(design).bits.includes('0') && reportObjectMask(design).bits.includes('1'));
    const svg = await figureSVG(result, 1, figureInk(draft));
    assertTrueVector(svg);
    renders.add(svg);
    const fills = [...svg.matchAll(/fill="([^"]+)"/g)].map(match => parseColorToUpperHex(match[1]));
    assert.ok(fills.includes(colors.primary));
    assert.ok(!fills.includes(colors.accent));
    assert.deepEqual(result.rows.map(row => row[1]), words.map(w => w.weight));
    const sizes = [...svg.matchAll(/<text [^>]*font-size:([.\d]+)px[^>]*>([^<]+)<\/text>/g)].map(m => [+m[1], m[2]]);
    assert.deepEqual(sizes.map(entry => entry[1]), words.map(w => w.word));
    assert.ok(sizes.every(([size], i) => !i || sizes[i - 1][0] > size));
    assert.match(await figureSVG({ ...result, rows: [] }, 1, figureInk(draft)), /暂无可绘制的词频记录/);
  }
  assert.equal(renders.size, 4);
});

test('the paired exhibit uses exact source weights, keeps corpus size separate and respects a selected shape', async () => {
  const result = await buildWordCloudResultSnapshot({ id: 'ranking', title: '火锅偏好词云与高频词分布联排图',
    words: [{word:'鲜香&A',weight:8.5}, {word:'清汤',weight:2}], shape:'circle', documentCount:16 });
  assert.equal(result.n,16);
  assert.equal(result.metrics.find(row=>row.label==='词云轮廓编号').value,1);
  const svg=assertTrueVector(await figureSVG(result,1,figureInk(draft)));
  assert.match(svg,/高频词项与权重（前 2 项）/u);
  assert.match(svg,/>8\.5<\/text>/u);
  assert.equal((svg.match(/>鲜香&amp;A<\/text>/gu)??[]).length,2);
  assert.doesNotMatch(svg,/鸳鸯火锅|核心调查构念/u);
});

test('Python request carries the survey result, cover/frame colors and print mask; prior persona result and raw text cannot inflate it', async () => {
  const persona = await sample('长者助餐', 'rich-wordcloud-persona-dining');
  const result = await sample('长者助餐', 'rich-wordcloud-dining');
  const content = { ...draft, title: '长者助餐', quality: { results: [persona, result] } };
  let request;
  const fetchImpl = async (_url, init) => { request = JSON.parse(init.body); return new Response(null, { status: 503 }); };
  const outcome = await generateDenseWordCloudArt({ content, text: '额外重复语料', words:[{word:'无关词',weight:10}], fetchImpl });
  assert.equal(outcome.mode, 'deterministic_fallback');
  assert.equal(request.resultId, result.id);
  assert.deepEqual(request.words, words);
  assert.equal(request.text, undefined);
  assert.deepEqual(request.palette, { primary: colors.primary, secondary: colors.secondary });
  const png = Buffer.from(request.maskBase64, 'base64');
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), 960);
  request = null;
  await generateDenseWordCloudArt({ content, resultId: 'removed', fetchImpl });
  assert.equal(request, null);
  await generateDenseWordCloudArt({ content:{...content,quality:{results:[{...result,rows:[]}]}},text:'未登记文本',fetchImpl });
  assert.equal(request,null);
});

test('transparent frame decoration supplies only visible hues and keeps cover or manual overrides', async () => {
  const { frameDecorationColors } = await import('../lib/frame-cloud-palette.ts');
  const { wordCloudInk } = await import('../lib/figure-palette.ts');
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 0, 0, 255, 0, 0, 255, 255, 255, 255,
    41, 72, 112, 255, 41, 72, 112, 255, 151, 105, 60, 255,
  ]);
  assert.deepEqual(frameDecorationColors(rgba), { primary: '#294870', secondary: '#97693C', opposite: '#97693C' });
  assert.equal(frameDecorationColors(new Uint8ClampedArray([255, 255, 255, 0])), undefined);
  const frameImage = { data: 'unused-test-image' };
  for (const source of ['manual', 'cover']) {
    const figurePalette = { schema: 'FigurePalette/v1', source, primary: '#112233', secondary: '#443322', opposite: '#335522' };
    assert.equal(await wordCloudInk(figureInk({ ...draft, frameImage, figurePalette })), figurePalette);
  }
  const savedStyle = { schema: 'ProjectVisualStyle/v1', paletteId: 'teal', version: 1 };
  assert.deepEqual(await wordCloudInk(figureInk({ accent: 'blue', visualStyle: savedStyle, frameImage })), figureInk({ accent: 'blue', visualStyle: savedStyle }));
});

test('captions distinguish documents from terms and SEM participants from structural paths',async()=>{
 const {readingParagraph}=await import('../lib/report-templates.ts');
 const result=await buildWordCloudResultSnapshot({id:'caption',title:'反馈',words,documentCount:493,classification:'simulated'});
 assert.match(readingParagraph(result),/493 条有效文本，词表收录 5 个词项/);
 assert.doesNotMatch(readingParagraph(result),/493 个高频/);
 const structural={...result,method:'diagram',n:504,metrics:[{label:'结构路径数',value:8}]};
 assert.match(readingParagraph(structural),/8 条结构路径，分析样本为 504/);
 assert.doesNotMatch(readingParagraph(structural),/504 阶/);
});
