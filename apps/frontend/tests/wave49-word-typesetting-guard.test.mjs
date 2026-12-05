import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { buildDocx } from '../lib/editor-export.ts';
import {
  COVER_FRAME_FAMILY_IDS,
  buildMatchedApprovedReportFrameSync,
  renderMatchedPageFrameSvg,
} from '../lib/cover-frame-design-system.ts';
import { approveReportFrame, createReportFrame } from '../lib/report-frame.ts';
import { CHART_THEMES } from '../lib/chart-palettes.ts';

function extractStyle(xml, id) {
  const matches = [...xml.matchAll(/<w:style\b[\s\S]*?<\/w:style>/g)]
    .map(m => m[0])
    .filter(s => new RegExp(`w:styleId="${id}"`).test(s));
  assert.equal(matches.length, 1, `Expected single style definition for ${id}`);
  return matches[0];
}

function makeMinimalValidA4PngBase64(widthPx = 840, heightPx = 1188) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = buf => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(widthPx, 0);
  ihdr.writeUInt32BE(heightPx, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(Buffer.from([0, 0, 0, 0, 0]));
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

test('CI-FE-65.1 — Normal body paragraphs are justified (both), Heading2-5 left-aligned, TOC1-3 use 10.5pt with 8300-twip dot-leader tab stops', async () => {
  const zip = await JSZip.loadAsync(await (await buildDocx(createEditorContent())).arrayBuffer());
  const styles = await zip.file('word/styles.xml').async('string');

  const normal = extractStyle(styles, 'Normal');
  assert.match(normal, /<w:jc w:val="both"\/>/);

  for (const level of [2, 3, 4, 5]) {
    const heading = extractStyle(styles, `Heading${level}`);
    assert.match(heading, /<w:jc w:val="left"\/>/);
  }

  for (const level of [1, 2, 3]) {
    const tocStyle = extractStyle(styles, `TOC${level}`);
    assert.match(tocStyle, /<w:sz w:val="21"\/>/);
    assert.match(tocStyle, /<w:tab\b[^>]*w:val="right"[^>]*w:pos="8300"[^>]*w:leader="dot"\/>/);
    assert.match(tocStyle, /w:beforeLines="0"/);
  }
});

test('CI-FE-65.2 — ReportReferenceItem uses compact 10.5pt single-spaced justified hanging layout for single-page references', async () => {
  const zip = await JSZip.loadAsync(await (await buildDocx(createEditorContent())).arrayBuffer());
  const styles = await zip.file('word/styles.xml').async('string');

  const refItem = extractStyle(styles, 'ReportReferenceItem');
  assert.match(refItem, /<w:sz w:val="21"\/>/);
  assert.match(refItem, /<w:jc w:val="both"\/>/);
  assert.match(refItem, /w:line="240"/);
  assert.match(refItem, /w:hanging="567"/);
  assert.match(refItem, /w:beforeLines="0"/);
  assert.match(refItem, /<w:keepLines\/>/);
});

test('CI-FE-65.3 — parseEditorContent & buildDocx enforce single page frame (never stacking VML reportFrame over raster frameImage)', async () => {
  const visualStyle = { schema: 'ProjectVisualStyle/v1', paletteId: CHART_THEMES[0].id, version: 1 };
  const approvedVml = await approveReportFrame(createReportFrame(visualStyle, 'finance-grid'), '排版核验');
  const frameImg = {
    schema: 'FrameImage/v1',
    mime: 'image/png',
    data: makeMinimalValidA4PngBase64(840, 1188),
    widthPx: 840,
    heightPx: 1188,
    note: '测试页框',
  };
  const base = createEditorContent();

  // Model rejects both frames set together
  assert.throws(
    () => parseEditorContent({ ...base, version: 3, visualStyle, reportFrame: approvedVml, frameImage: frameImg }),
    /只用一种页框/u,
  );

  // VML reportFrame alone injects headerReportFrame.xml
  const onlyVml = parseEditorContent({ ...base, version: 3, visualStyle, reportFrame: approvedVml });
  const zipVml = await JSZip.loadAsync(await (await buildDocx(onlyVml)).arrayBuffer());
  assert.ok(zipVml.file('word/headerReportFrame.xml'), 'VML reportFrame must be injected when frameImage is absent');

  // Raster frameImage alone never injects headerReportFrame.xml
  const onlyImg = parseEditorContent({ ...base, version: 3, frameImage: frameImg });
  const zipImg = await JSZip.loadAsync(await (await buildDocx(onlyImg)).arrayBuffer());
  assert.equal(zipImg.file('word/headerReportFrame.xml'), null, 'VML reportFrame must not stack on top of frameImage');
});

test('CI-FE-65.4 — All 3 cover-frame families default to clean outer-corner layout outside margins with guardMm >= 5.5', () => {
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(id);
    assert.equal(frame.layout, 'corners', `${id} must default to corners layout without vertical side walls`);
    assert.ok(frame.guardMm >= 5.5, `${id} guardMm must keep outer corners clear of crop marks`);
    assert.ok(frame.lineWidthPt <= 0.7, `${id} corner hairlines must stay restrained`);
    const svg = renderMatchedPageFrameSvg(frame, id);
    assert.match(svg, /viewBox="0 0 210 297"/);
  }
});
