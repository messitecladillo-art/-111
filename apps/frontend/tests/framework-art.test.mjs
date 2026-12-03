import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import sharp from 'sharp';
import { adoptFrameworkArt, frameworkArtPrompt, requestFrameworkArt } from '../lib/agent/framework-art.ts';
import { buildDiagramResultSnapshot, parseDiagramSpec } from '../lib/diagram-figures.ts';
import { buildDocx, buildPptx } from '../lib/editor-export.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { latexImages } from '../lib/latex-images.ts';
import { createLatexReport, latexCompileInput } from '../lib/latex-report.ts';
import { makeSlideObject } from '../lib/research-quality.ts';

const graph = {
  direction: 'LR',
  nodes: [{ id: 'a', label: '记录午餐排队', stage: '观察' }, { id: 'b', label: '比较错峰方案', sublabel: '课堂散场后' }],
  edges: [{ id: 'e', source: 'a', target: 'b', label: '用于比较', dashed: true }],
};
const title = '食堂午餐错峰研究路线';
const content = {
  ...createEditorContent(), version: 3, title: '模拟课题：校园食堂午间排队',
  figurePalette: { schema: 'FigurePalette/v1', source: 'cover', primary: '#683520', secondary: '#A4AC56', opposite: '#D57C3F' },
  report: [{ id: 'methods', title: '调查设计与研究框架', body: '保密访谈原文', source: '' }],
};
const prompt = frameworkArtPrompt(content, title, graph);
const request = { prompt, resultId: 'diagram-test', modelId: 'gpt-image-2', accent: content.accent, signal: new AbortController().signal };

test('framework brief encodes the real topic, palette, direction and exact diagram graph', async () => {
  assert.match(prompt, /#683520、#A4AC56、#D57C3F/u);
  assert.match(prompt, /从左到右/u);
  const brief = JSON.parse(prompt.split('\n').at(-1));
  assert.equal(brief.课题, content.title);
  assert.deepEqual(brief.节点, [[1, '观察', '记录午餐排队', ''], [2, '', '比较错峰方案', '课堂散场后']]);
  assert.deepEqual(brief.关系, [[1, 2, '用于比较', '虚线']]);
  assert.doesNotMatch(prompt, /保密访谈原文|KANO|Logit/u);
  const snapshot = await buildDiagramResultSnapshot({ id: request.resultId, title, spec: graph });
  assert.equal(frameworkArtPrompt(content, title, parseDiagramSpec(snapshot)), prompt);
  assert.throws(() => frameworkArtPrompt(content, title, { ...graph, edges: [{ source: 'missing', target: 'b' }] }), /端点/u);
  assert.throws(() => frameworkArtPrompt(content, title, { ...graph, nodes: [{ id: 'x', label: '字'.repeat(8000) }], edges: [] }), /精简/u);
});

test('framework generation rejects a local composite, missing pixels and misdeclared dimensions', async () => {
  const call = receipt => requestFrameworkArt(request, async () => Response.json(receipt));
  await assert.rejects(call({ ok: true, mode: 'data_bound_composite' }), /未发起在线生图/u);
  await assert.rejects(call({ ok: false, error: '没有配置凭据' }), /没有配置凭据/u);
  await assert.rejects(call({ ok: true, mode: 'live_api' }), /未返回可保存/u);
  const png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#fff' } }).png().toBuffer();
  await assert.rejects(call({ ok: true, mode: 'live_api', sectionArt: { mime: 'image/png', widthPx: 641, heightPx: 360, data: png.toString('base64') } }));
});

test('adopted provider pixels persist in the registered graph, Word, PPTX and LaTeX', async () => {
  const snapshot = await buildDiagramResultSnapshot({ id: request.resultId, title, spec: graph, classification: 'simulated' });
  // An explicitly synthetic provider response tests transport and exact-byte preservation offline.
  const png = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#A4AC56' } }).png().toBuffer();
  let calls = 0;
  const image = await requestFrameworkArt(request, async (url, init) => {
    calls++;
    assert.equal(url, '/api/agent/image-gen');
    const sent = JSON.parse(init.body);
    assert.equal(sent.task, 'research_framework');
    assert.equal(sent.prompt, prompt);
    assert.equal(sent.disableFallback, true);
    assert.equal(sent.allowDeterministicFallback, false);
    assert.equal(init.signal, request.signal);
    return Response.json({ ok: true, mode: 'live_api', resolvedModel: 'fixture-model',
      sectionArt: { mime: 'image/png', widthPx: 960, heightPx: 540, data: png.toString('base64') } });
  });
  assert.equal(calls, 1);
  assert.match(image.note, /AI 生成.*fixture-model/u);
  const adopted = adoptFrameworkArt(content, snapshot, image, 'methods');
  assert.equal(adopted.sectionId, 'methods');
  const updated = parseEditorContent({
    ...adopted.content,
    slides: [{ id: 'slide', title, body: '', aside: '', notes: '', layout: 'chart',
      objects: [makeSlideObject('chart', { evidenceId: snapshot.id, x: 5, y: 10, width: 80, height: 60 })] }],
  });
  assert.equal(updated.quality.results[0].classification, 'simulated');
  assert.deepEqual(updated.illustrations, [{ ...image, resultHash: snapshot.resultHash }]);
  const reapplied = adoptFrameworkArt(updated, snapshot, image, 'methods', true).content;
  assert.equal(reapplied.report[0].blocks.filter(b => b.evidenceId === snapshot.id && b.kind === 'chart').length, 1);
  assert.throws(() => adoptFrameworkArt(updated, { ...snapshot, resultHash: 'x' }, image, 'methods', true), /已经修改/u);
  assert.throws(() => adoptFrameworkArt(content, snapshot, image, 'methods', true), /已撤回/u);
  const checkOffice = async (blob, prefix) => {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const files = Object.values(zip.files).filter(f => !f.dir && f.name.startsWith(prefix));
    const media = await Promise.all(files.map(f => f.async('nodebuffer')));
    assert.ok(media.some(bytes => bytes.equals(png)), 'provider image survives in ' + prefix);
  };
  await checkOffice(await buildDocx(updated), 'word/media/');
  await checkOffice(await buildPptx(updated), 'ppt/media/');
  const latex = await createLatexReport(updated);
  const images = await latexImages(updated, latexCompileInput({ ...updated, latex }), async () => { throw Error('Unexpected redraw'); });
  assert.equal(images[0].data, image.data);
});
