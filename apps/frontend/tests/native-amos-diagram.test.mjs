import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAmosDiagram } from '../lib/native-amos-diagram.ts';
import { buildRamSemResultSnapshot, extractRamSemSpec, renderRamSemSnapshotSvg } from '../lib/ram-sem-figure.ts';

const spec = {
  id: 'test-native-sem', title: '夜间接驳 · 模拟测试', classification: 'simulated', preserveRawPaths: true,
  exogenous: [{ id: 'wait', label: '候车时间', betaToMediator: -0.24, pToMediator: 0.051, pathCode: 'H1',
    indicators: [{code:'W1',loading:-0.58}] }],
  mediator: { id: 'sat', label: '乘车满意度', r2: 0 },
  outcomes: [{ id:'return', label:'再次乘坐意愿', r2:0.007, betaFromMediator:0.09, pFromMediator:0.04999, pathCode:'H2' }],
  fit: { n:39, rmsea:0.18, cfi:0.61, tli:0.53, srmr:0.12 },
};

test('原始估计的负载荷、边界 p 值、欠佳拟合与实际样本数保留在快照和图中', async () => {
  const r = await buildRamSemResultSnapshot(spec);
  const v = extractRamSemSpec(r);
  assert.equal(r.n,39);
  assert.equal(v.fit.cfi,0.61);
  assert.equal(v.fit.rmsea,0.18);
  assert.equal(v.exogenous[0].indicators[0].loading,-0.58);
  assert.equal(v.exogenous[0].indicators[0].p,undefined);
  assert.equal(v.exogenous[0].betaToMediator,-0.24);
  assert.equal(v.outcomes[0].pFromMediator,0.04999);
  assert.deepEqual(v.directPaths,[]);
  assert.deepEqual(v.covariances,[]);
  const svg = renderRamSemSnapshotSvg(r);
  assert.match(svg,/RMSEA = 0\.180/u);
  assert.match(svg,/CFI = 0\.610/u);
  assert.doesNotMatch(svg,/NaN|λ=-0\.58\*|Q29|H7:/u);
});

test('用户或公开资料缺少样本时拒绝生成估计快照，显式来源不需要额外开关', async () => {
  for (const classification of ['user_provided', 'public']) {
    const measured = { ...spec, classification, preserveRawPaths: false };
    const result = await buildRamSemResultSnapshot(measured);
    assert.equal(extractRamSemSpec(result).fit.rmsea, 0.18);
    await assert.rejects(buildRamSemResultSnapshot({ ...measured, fit: {} }), /样本数/u);
  }
});

test('AMOS 文件含主题色、UTF-16 字符与独立的估计注释，数据不改为模型约束', () => {
  const bytes = buildAmosDiagram(spec,{primary:'#714926',secondary:'#235441',opposite:'#693342'});
  assert.deepEqual([...bytes.slice(0,2)],[0xff,0xfe]);
  const text = new TextDecoder('utf-16le').decode(bytes);
  for(const token of ['!@!ob','候车时间','乘车满意度','模拟','β=-0.240','#FF714926','#FF235441']) assert.ok(text.includes(token),token);
  assert.ok(!text.includes('\u0001-0.24'));
  assert.doesNotMatch(text,/Q29|H7|NaN/u);
  assert.throws(()=>buildAmosDiagram({...spec,exogenous:[spec.exogenous[0],spec.exogenous[0]]},'#304858'));
});

test('采纳的原生图仅供匹配 id 和计算哈希的报告、演示文稿及印刷导出使用', async () => {
  const { currentSectionIllustration, parseSectionIllustration } = await import('../lib/page-art-schema.ts');
  const { sectionIllustrationFromBlob } = await import('../lib/page-art.ts');
  const r = await buildRamSemResultSnapshot(spec);
  const png = Buffer.alloc(24);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
  png.writeUInt32BE(13,8);
  png.write('IHDR',12);
  png.writeUInt32BE(640,16);
  png.writeUInt32BE(400,20);
  const image = await sectionIllustrationFromBlob(new Blob([png],{type:'image/png'}),r.id,'AMOS 原图回归占位');
  const approved = parseSectionIllustration({...image,resultHash:r.resultHash,nativeSource:'AMOS'});
  assert.equal(currentSectionIllustration([approved],r),approved);
  assert.equal(currentSectionIllustration([approved],{...r,resultHash:'f'.repeat(64)}),undefined);
  assert.equal(currentSectionIllustration([approved],{...r,id:'another-result'}),undefined);
  assert.equal(currentSectionIllustration([approved],undefined),undefined);
  assert.throws(()=>parseSectionIllustration({...image,nativeSource:'AMOS'}));
  const generated = parseSectionIllustration({...image,resultHash:r.resultHash});
  assert.equal(currentSectionIllustration([generated],r),generated);
  assert.equal(currentSectionIllustration([generated],{...r,resultHash:'e'.repeat(64)}),undefined);
  assert.throws(()=>parseSectionIllustration({...image,nativeSource:'unknown',resultHash:r.resultHash}));
  assert.equal(currentSectionIllustration([image],r),image);
});

test('Word、PPT 和 PDF 编译输入逐字节使用采纳原图，并同时撤下过期版本', async () => {
  const { default: sharp } = await import('sharp');
  const { default: JSZip } = await import('jszip');
  const { buildDocx, buildPptx } = await import('../lib/editor-export.ts');
  const { applySectionIllustration, createEditorContent } = await import('../lib/editor-model.ts');
  const { latexImages } = await import('../lib/latex-images.ts');
  const { sectionIllustrationFromBlob } = await import('../lib/page-art.ts');
  const { makeSlideObject } = await import('../lib/research-quality.ts');
  const png = await sharp({ create: { width: 640, height: 400, channels: 3, background: '#456151' } }).png().toBuffer();
  const r = await buildRamSemResultSnapshot(spec);
  const content = createEditorContent();
  content.quality = { version: 1, results: [r], findings: [] };
  content.report = [{ id: 'sem-section', title: '模拟路径', body: '', source: '',
    blocks: [{ id: 'sem-chart', kind: 'chart', evidenceId: r.id, text: '路径图', valueColumn: 1 }] }];
  content.slides = [{ ...content.slides[0], layout: 'chart', objects: [
    makeSlideObject('chart', { id: 'sem-slide-chart', evidenceId: r.id, x: 5, y: 10, width: 90, height: 75 }),
  ] }];
  const art = await sectionIllustrationFromBlob(new Blob([png], { type: 'image/png' }), r.id, '测试用占位图');
  const adopted = applySectionIllustration(content, { ...art, resultHash: r.resultHash, nativeSource: 'AMOS' });
  const revised = await buildRamSemResultSnapshot({ ...spec, fit: { ...spec.fit, cfi: 0.55 } });
  const stale = { ...adopted, quality: { ...adopted.quality, results: [revised] } };
  const raster = async svg => new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
  async function packageIncludesOriginal(blob) {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    for (const item of Object.values(zip.files)) {
      if (item.name.includes('/media/') && !item.dir && Buffer.from(await item.async('uint8array')).equals(png)) return true;
    }
    return false;
  }
  for (const [candidate, expected] of [[adopted, true], [stale, false]]) {
    assert.equal(await packageIncludesOriginal(await buildDocx(candidate, undefined, raster)), expected, 'Word');
    assert.equal(await packageIncludesOriginal(await buildPptx(candidate, raster)), expected, 'PowerPoint');
    const [image] = await latexImages(candidate, { figureImages: [r.id + '#1'] }, async svg => {
      const { data, info } = await sharp(Buffer.from(svg)).png().toBuffer({resolveWithObject:true});
      return { bytes:data, width:info.width, height:info.height };
    });
    assert.equal(Buffer.from(image.data, 'base64').equals(png), expected, 'PDF 编译输入');
  }
});
