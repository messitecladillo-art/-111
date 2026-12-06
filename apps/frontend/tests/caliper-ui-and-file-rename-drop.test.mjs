import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as chatAttachments from '../lib/agent/chat-attachments.ts';
import {
  EVIX_ASSET_DRAG_MIME,
  applySafeFileRename,
  attachmentsFromFiles,
  consumePendingChatFileForRoom,
  extractDroppedChatAttachments,
  getStashedAttachmentFile,
  isSafeLocalImageDataUrl,
  renameStashedAttachmentFile,
  serializeEvixDragAsset,
  splitFileStemAndExt,
  svgToBase64DataUrl,
} from '../lib/agent/chat-attachments.ts';
import {
  artifactHash,
  emptyArtifactLibrary,
  mergeArtifacts,
  renameArtifactInLibrary,
  renameArtifactRecord,
  updateArtifactLibrary,
  validateArtifactLibrary,
  verifyArtifactLibrary,
} from '../lib/agent/artifact-library.ts';
import { serializeArtifactDownload } from '../lib/agent/artifact-library-ops.ts';
import * as threadsMod from '../components/agent/threads.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8').replace(/\r\n/g, '\n');
}

// 1×1 valid transparent PNG bytes
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('Caliper-Seal design grammar is codified in DESIGN.md, globals.css, CaliperSeal, MirrorRoom, and ResearchRouteBar', () => {
  const designMd = readRepo('DESIGN.md');
  assert.ok(!designMd.includes('\r'), 'DESIGN.md must stay pure LF');
  for (const marker of ['以证定宽', '以序定位', '以距定时', 'Caliper-Seal', '--evix-caliper-step']) {
    assert.ok(designMd.includes(marker), `DESIGN.md missing Caliper-Seal rule: ${marker}`);
  }

  const globals = readRepo('apps/frontend/app/globals.css');
  for (const decl of [
    '--font-editorial-serif:',
    '--evix-caliper-gap:',
    '--evix-caliper-step: 28ms',
    '--evix-mat-dot:',
    '--evix-caliper-step: 0.01ms',
  ]) {
    assert.ok(globals.includes(decl), `globals.css missing Caliper-Seal declaration: ${decl}`);
  }

  const caliperTsx = readRepo('apps/frontend/components/motion/CaliperSeal.tsx');
  assert.ok(caliperTsx.includes('export function measureCaliperSpan'));
  assert.ok(caliperTsx.includes('export function caliperSpring'));
  assert.ok(caliperTsx.includes('prefers-reduced-motion: reduce'));

  const caliperCss = readRepo('apps/frontend/components/motion/CaliperSeal.module.css');
  assert.match(caliperCss, /@media\s*\(\s*forced-colors:\s*active\s*\)/);
  assert.match(caliperCss, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);

  const mirrorTsx = readRepo('apps/frontend/components/agent/MirrorRoom.tsx');
  assert.ok(mirrorTsx.includes('CaliperSeal'), 'MirrorRoom must render the CaliperSeal apparatus');
  assert.ok(!mirrorTsx.includes('+--------------------------------+'), 'Legacy ASCII box must be replaced');

  const routeTsx = readRepo('apps/frontend/components/agent/ResearchRouteBar.tsx');
  assert.ok(routeTsx.includes('groupIndex'), 'ResearchRouteBar must show tabular-mono stage indices');
});

test('chat-attachments splitFileStemAndExt and applySafeFileRename preserve extensions and block path traversal', () => {
  assert.deepEqual(splitFileStemAndExt('受访者画像.png'), { stem: '受访者画像', ext: '.png' });
  assert.deepEqual(splitFileStemAndExt('社区调查表.CSV'), { stem: '社区调查表', ext: '.CSV' });
  assert.deepEqual(splitFileStemAndExt('无后缀标题'), { stem: '无后缀标题', ext: '' });

  assert.equal(applySafeFileRename('问卷配图.png', '武汉样本分布'), '武汉样本分布.png');
  assert.equal(applySafeFileRename('问卷配图.png', '武汉样本分布.png'), '武汉样本分布.png');
  assert.equal(
    applySafeFileRename('survey.csv', '../非法:路径/样本*主表'),
    '非法路径样本主表.csv',
  );
  assert.equal(applySafeFileRename('report.pdf', '   '), 'report.pdf');
  assert.equal(
    applySafeFileRename('cover.png', '新封面.jpg', { lockExt: true }),
    '新封面.jpg.png'.replace(/\.jpg\.png$/u, '.png'),
  );
  assert.equal(isSafeLocalImageDataUrl(`data:image/png;base64,${TINY_PNG_BASE64}`), true);
  assert.equal(isSafeLocalImageDataUrl('https://example.invalid/pic.png'), false);
});

test('chat-attachments parses OS file drops, in-system EVIX drag payloads, and renames stashed Files cleanly', async () => {
  const csvFile = new File(['性别,年龄,满意度\n女,24,5\n男,31,4\n'], 'raw_survey.csv', {
    type: 'text/csv',
  });
  const pngBytes = Uint8Array.from(atob(TINY_PNG_BASE64), c => c.charCodeAt(0));
  const pngFile = new File([pngBytes], 'chart_01.png', { type: 'image/png' });

  const list = await attachmentsFromFiles([csvFile, pngFile], '本地拖入');
  assert.equal(list.length, 2);
  assert.equal(list[0].category, 'dataset');
  assert.match(list[0].excerpt ?? '', /性别.*年龄.*满意度/);
  assert.equal(list[1].category, 'image');
  assert.equal(isSafeLocalImageDataUrl(list[1].previewDataUrl), true);

  const renamedFile = renameStashedAttachmentFile(list[0].id, '武汉市民有效样本.csv');
  assert.ok(renamedFile);
  assert.equal(renamedFile.name, '武汉市民有效样本.csv');
  assert.equal(getStashedAttachmentFile(list[0].id)?.name, '武汉市民有效样本.csv');

  // Verify in-system drag payload serialization + extraction
  const store = new Map();
  const fakeDt = {
    types: [],
    files: [],
    setData(type, val) {
      store.set(type, val);
      if (!this.types.includes(type)) this.types.push(type);
    },
    getData(type) {
      return store.get(type) ?? '';
    },
  };
  serializeEvixDragAsset(fakeDt, {
    name: '湖北主题封面.png',
    category: 'cover',
    origin: '素材架',
    artifactId: 'art-123',
    artifactVersion: 2,
    previewDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
  });
  assert.ok(fakeDt.types.includes(EVIX_ASSET_DRAG_MIME));
  const dropped = await extractDroppedChatAttachments(fakeDt);
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].name, '湖北主题封面.png');
  assert.equal(dropped[0].category, 'cover');
  assert.equal(dropped[0].artifactId, 'art-123');
});

test('renameArtifactRecord preserves validated image extensions and passes SHA-256 verifyArtifactLibrary', async () => {
  const fileValue = {
    type: 'file',
    name: '初始配图.png',
    mime: 'image/png',
    dataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
  };
  const coverValue = {
    type: 'cover',
    title: '旧封面标题',
    subtitle: '副标题',
    accent: 'teal',
  };
  const lib = mergeArtifacts(
    emptyArtifactLibrary(),
    [
      {
        seed: {
          familyId: 'import:img-1',
          kind: 'file',
          title: '初始配图.png',
          origin: '本地图片导入',
          status: 'stored',
          classification: 'user_provided',
          value: fileValue,
        },
        hash: await artifactHash(fileValue),
      },
      {
        seed: {
          familyId: 'cover:main',
          kind: 'cover',
          title: '旧封面标题',
          origin: '当前报告',
          status: 'adopted',
          classification: 'user_provided',
          value: coverValue,
        },
        hash: await artifactHash(coverValue),
      },
    ],
    '2026-12-06T12:00:00.000Z',
  );

  const imgRec = lib.records.find(r => r.familyId === 'import:img-1');
  const covRec = lib.records.find(r => r.familyId === 'cover:main');
  assert.ok(imgRec && covRec);

  const renamedImgLib = await renameArtifactRecord(lib, imgRec.id, '武汉调研总览图');
  const renamedImg = renamedImgLib.records.find(r => r.id === imgRec.id);
  assert.equal(renamedImg?.title, '武汉调研总览图.png');
  assert.equal(renamedImg?.hash, imgRec.hash, 'rename must preserve immutable artifact SHA-256 hash');
  assert.equal(
    renamedImg?.value.type === 'file' ? renamedImg.value.name : '',
    '初始配图.png',
    'rename must preserve immutable artifact value payload',
  );
  assert.equal(renamedImgLib.revision, lib.revision + 1);
  validateArtifactLibrary(renamedImgLib);
  await verifyArtifactLibrary(renamedImgLib);

  const exportedImg = serializeArtifactDownload(renamedImg);
  assert.equal(
    exportedImg.filename,
    '武汉调研总览图-v1.png',
    'export filename must strip trailing matching extension to avoid double extension',
  );

  const renamedBothLib = await renameArtifactRecord(renamedImgLib, covRec.id, '城市更新实证研究报告');
  const renamedCov = renamedBothLib.records.find(r => r.id === covRec.id);
  assert.equal(renamedCov?.title, '城市更新实证研究报告');
  assert.equal(renamedCov?.hash, covRec.hash, 'cover rename must preserve immutable artifact SHA-256 hash');
  assert.equal(
    renamedCov?.value.type === 'cover' ? renamedCov.value.title : '',
    '旧封面标题',
    'cover rename must preserve immutable cover value payload',
  );
  validateArtifactLibrary(renamedBothLib);
  await verifyArtifactLibrary(renamedBothLib);
});

test('renameArtifactInLibrary preserves concurrent status and archived updates atomically', async () => {
  const data = new Map();
  const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: {
      open() {
        const req = {};
        queueMicrotask(() => {
          req.result = {
            close() {},
            transaction() {
              let aborted = false;
              const pending = new Map();
              const tx = {
                abort() { aborted = true; },
                objectStore() {
                  return {
                    put(val, key) { pending.set(key, structuredClone(val)); },
                    get(key) {
                      const get = {};
                      queueMicrotask(() => {
                        get.result = structuredClone(data.get(key));
                        get.onsuccess?.();
                        queueMicrotask(() => {
                          if (aborted) return tx.onabort?.();
                          for (const [k, v] of pending) data.set(k, v);
                          tx.oncomplete?.();
                        });
                      });
                      return get;
                    },
                  };
                },
              };
              return tx;
            },
          };
          req.onsuccess?.();
        });
        return req;
      },
    },
  });

  try {
    const scope = JSON.stringify(['artifact-library/v1', 'u-rename-test', 'p-1']);
    const fileValue = {
      type: 'file',
      name: '样本结构图.png',
      mime: 'image/png',
      dataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
    };
    const initialHash = await artifactHash(fileValue);
    const seedLib = mergeArtifacts(
      emptyArtifactLibrary(),
      [
        {
          seed: {
            familyId: 'import:concurrent-1',
            kind: 'file',
            title: '样本结构图.png',
            origin: '本地图片导入',
            status: 'stored',
            classification: 'user_provided',
            value: fileValue,
          },
          hash: initialHash,
        },
      ],
      '2026-12-06T12:00:00.000Z',
    );
    const targetId = seedLib.records[0].id;
    data.set(scope, structuredClone(seedLib));

    // Simulate concurrent tab promoting status to 'adopted' and marking archived before rename commits
    await updateArtifactLibrary(scope, before => ({
      ...before,
      revision: before.revision + 1,
      records: before.records.map(r => (r.id === targetId ? { ...r, status: 'adopted', archived: true } : r)),
    }));

    const afterRename = await renameArtifactInLibrary(scope, targetId, '武汉样本结构总览图');
    const liveRec = afterRename.records.find(r => r.id === targetId);
    assert.ok(liveRec);
    assert.equal(liveRec.title, '武汉样本结构总览图.png');
    assert.equal(liveRec.hash, initialHash);
    assert.equal(liveRec.status, 'adopted', 'rename must preserve concurrent status: adopted update');
    assert.equal(liveRec.archived, true, 'rename must preserve concurrent archived flag');
    await verifyArtifactLibrary(afterRename);
  } finally {
    if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
    else delete globalThis.indexedDB;
  }
});

test('svgToBase64DataUrl allows standard W3C SVG namespaces while blocking external URLs and active SVG content', async () => {
  const benignSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 120 80"><defs><linearGradient id="g1"><stop offset="0%" stop-color="#0f766e"/></linearGradient></defs><rect width="120" height="80" fill="url(#g1)"/></svg>';
  const preview = svgToBase64DataUrl(benignSvg);
  assert.ok(preview && isSafeLocalImageDataUrl(preview), 'standard xmlns SVG must produce a valid base64 preview');

  const svgFile = new File([benignSvg], 'figure_01.svg', { type: 'image/svg+xml' });
  const [svgAtt] = await attachmentsFromFiles([svgFile], '本地拖入');
  assert.equal(svgAtt.category, 'image');
  assert.ok(svgAtt.previewDataUrl && isSafeLocalImageDataUrl(svgAtt.previewDataUrl));

  const maliciousSvgs = [
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.test/x.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="//evil.test/x.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body onload="alert(1)"/></foreignObject></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.test/p.svg#a)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
    '<svg xmlns="https://evil.test/2000/svg"><rect width="10" height="10"/></svg>',
  ];
  for (const bad of maliciousSvgs) {
    assert.equal(svgToBase64DataUrl(bad), undefined, `malicious SVG must be blocked: ${bad}`);
  }
});

function loadColdOverlaysForTest() {
  const src = readRepo('apps/frontend/components/agent/AgentShellColdOverlays.tsx');
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const exports = {};
  const jsx = (type, props, key) => ({ type, props, key });
  const dynamic = () => () => null;
  vm.runInNewContext(compiled, {
    exports,
    require: id => {
      if (id === 'next/dynamic') return { default: dynamic, __esModule: true };
      if (id === 'react') return { useCallback: f => f, useEffect() {}, useState: v => [v, () => {}] };
      if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
      if (id === '@/lib/agent/chat-attachments') return chatAttachments;
      if (id === './threads') return threadsMod;
      throw new Error(`Unexpected require in AgentShellColdOverlays test harness: ${id}`);
    },
    Promise,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Date,
    encodeURIComponent,
    decodeURIComponent,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
  });
  return exports;
}

test('executeSendWithAttachmentsCold blocks secrets, enforces scope binding, distinguishes metadata-only drags, and dispatches single user turns', async () => {
  const cold = loadColdOverlaysForTest();
  const prevWindow = globalThis.window;
  const dispatchedEvents = [];
  const memStorage = () => {
    const store = new Map();
    return {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    };
  };
  globalThis.window = {
    localStorage: memStorage(),
    sessionStorage: memStorage(),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
      return true;
    },
  };

  try {
    const owner = 'owner-cold-track2';
    threadsMod.threads.bind(owner);
    threadsMod.threads.draft('proj-alpha');

    const pngBytes = Uint8Array.from(atob(TINY_PNG_BASE64), c => c.charCodeAt(0));
    const pngFile = new File([pngBytes], 'cover_secret_test.png', { type: 'image/png' });
    const [pngAtt] = await attachmentsFromFiles([pngFile], '本地拖入');

    // 1. Secret key guard blocks BEFORE storage/import/dispatch
    const sayCalls = [];
    const goCalls = [];
    const imported = [];
    const dispatched = [];
    await cold.executeSendWithAttachmentsCold({
      text: 'sk-testsecretkey1234567890',
      attachments: [pngAtt],
      chatMode: 'model',
      canDispatchModel: true,
      owner,
      say: line => sayCalls.push(line),
      go: room => goCalls.push(room),
      isStillSameScope: () => true,
      onArtifactImport: f => imported.push(f),
      dispatchPrompt: p => dispatched.push(p),
      openCopilot() {},
    });
    assert.equal(sayCalls.length, 1);
    assert.match(sayCalls[0][0].text, /检测到可能的服务密钥/);
    assert.deepEqual(goCalls, ['services']);
    assert.equal(imported.length, 0, 'secret turn must not import image artifacts');
    assert.equal(dispatched.length, 0, 'secret turn must not dispatch prompt');
    assert.equal(threadsMod.threads.view(owner).threads.length, 0, 'secret turn must not persist user message');

    // 2. Scope switch guard prevents leaking messages or imports into another thread/project
    let scopeStillSame = false;
    await cold.executeSendWithAttachmentsCold({
      text: '下一步做什么',
      attachments: [pngAtt],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      say: line => sayCalls.push(line),
      go: room => goCalls.push(room),
      isStillSameScope: () => scopeStillSame,
      onArtifactImport: f => imported.push(f),
      dispatchPrompt: p => dispatched.push(p),
      openCopilot() {},
    });
    assert.equal(imported.length, 0, 'stale scope must not import image artifacts');
    assert.equal(dispatched.length, 0, 'stale scope must not dispatch prompt');
    assert.equal(threadsMod.threads.view(owner).threads.length, 0, 'stale scope must not append thread messages');

    // 3. Metadata-only dataset drag must NOT offer file-loading chip ("载入")
    scopeStillSame = true;
    const metadataOnlyDataset = {
      id: 'meta-only-ds-1',
      name: '工作台样本数据.csv',
      category: 'dataset',
      mime: 'text/csv',
      origin: '数据分析',
    };
    await cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [metadataOnlyDataset],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      say: line => sayCalls.push(line),
      go: room => goCalls.push(room),
      isStillSameScope: () => true,
      onArtifactImport: f => imported.push(f),
      dispatchPrompt: p => dispatched.push(p),
      openCopilot() {},
    });
    const metaThread = threadsMod.threads.view(owner).threads[0];
    assert.ok(metaThread);
    assert.equal(metaThread.messages.filter(m => m.role === 'user').length, 1);
    const metaReceipt = metaThread.messages.find(m => m.role === 'agent');
    assert.ok(metaReceipt && metaReceipt.role === 'agent');
    const metaChips = metaReceipt.turn.chips ?? [];
    assert.equal(
      metaChips.some(c => c.label.includes('载入') || (c.action.type === 'href' && c.action.href.startsWith('#evix-file/analysis/'))),
      false,
      'metadata-only dataset must never offer a file-loading chip',
    );
    assert.ok(
      metaChips.some(c => c.label === '打开数据分析' && c.action.type === 'open' && c.action.room === 'analysis'),
      'metadata-only dataset should offer honest panel navigation',
    );

    // 4. Single-dispatch routing: /帮助 + live CSV -> 1 user message (with attachments) + help reply + file load chip
    threadsMod.threads.draft('proj-beta');
    const liveCsv = new File(['性别,满意度\n女,5\n男,4\n'], 'wuhan_survey.csv', { type: 'text/csv' });
    const [liveCsvAtt] = await attachmentsFromFiles([liveCsv], '本地拖入');
    const dispatchedPrompts = [];
    await cold.executeSendWithAttachmentsCold({
      text: '/帮助',
      attachments: [liveCsvAtt],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      say: line => sayCalls.push(line),
      go: room => goCalls.push(room),
      isStillSameScope: () => true,
      onArtifactImport: f => imported.push(f),
      dispatchPrompt: prompt => {
        dispatchedPrompts.push(prompt);
        threadsMod.threads.append([
          { ...threadsMod.stamp(), role: 'user', text: prompt },
          { ...threadsMod.stamp(), role: 'agent', turn: { lines: [[{ text: '工作台帮助卡片' }]] } },
        ]);
      },
      openCopilot() {},
    });
    assert.deepEqual(dispatchedPrompts, ['/帮助']);
    const helpThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
    assert.ok(helpThread);
    const helpUsers = helpThread.messages.filter(m => m.role === 'user');
    assert.equal(helpUsers.length, 1, '/帮助 + attachment must append exactly 1 user message');
    assert.equal(helpUsers[0].text, '/帮助');
    assert.equal(helpUsers[0].attachments?.length, 1);
    assert.equal(helpUsers[0].attachments?.[0].id, liveCsvAtt.id);
    const helpAgents = helpThread.messages.filter(m => m.role === 'agent');
    assert.equal(helpAgents.length, 2, 'should contain /帮助 reply plus attachment action receipt');
    assert.ok(helpAgents[1].turn.chips?.some(c => c.label.includes('在数据分析中载入')));

    // 5. Natural-language command mode prompt ("下一步做什么") + live DOCX -> dispatched once + preflight handoff chip
    threadsMod.threads.draft('proj-gamma');
    const liveDocx = new File([new Uint8Array([80, 75, 3, 4])], '匿名正本稿.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const [liveDocxAtt] = await attachmentsFromFiles([liveDocx], '本地拖入');
    const nlPrompts = [];
    await cold.executeSendWithAttachmentsCold({
      text: '下一步做什么',
      attachments: [liveDocxAtt],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      say: line => sayCalls.push(line),
      go: room => goCalls.push(room),
      isStillSameScope: () => true,
      onArtifactImport: f => imported.push(f),
      dispatchPrompt: prompt => {
        nlPrompts.push(prompt);
        threadsMod.threads.append([
          { ...threadsMod.stamp(), role: 'user', text: prompt },
          { ...threadsMod.stamp(), role: 'agent', turn: { lines: [[{ text: '建议先完成数据清洗与信效度检验' }]] } },
        ]);
      },
      openCopilot() {},
    });
    assert.deepEqual(nlPrompts, ['下一步做什么']);
    const nlThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
    assert.ok(nlThread);
    assert.equal(nlThread.messages.filter(m => m.role === 'user').length, 1);
    const preflightChip = nlThread.messages
      .filter(m => m.role === 'agent')
      .flatMap(m => m.turn.chips ?? [])
      .find(c => c.action.type === 'href' && c.action.href.startsWith('#evix-file/preflight/'));
    assert.ok(preflightChip, 'live .docx attachment must offer preflight handoff chip');

    // 6. executeOpenChatFileActionCold delivers live preflight file & blocks stale/refreshed handle cleanly
    const navRooms = [];
    const staleNotices = [];
    const openedLive = await cold.executeOpenChatFileActionCold(preflightChip.action.href, {
      go: r => navRooms.push(r),
      openArtifactShelf() {},
      setStage() {},
      say: line => staleNotices.push(line),
    });
    assert.equal(openedLive, true);
    assert.deepEqual(navRooms, ['preflight']);
    const queuedPreflight = consumePendingChatFileForRoom('preflight');
    assert.equal(queuedPreflight?.file.name, '匿名正本稿.docx');

    navRooms.length = 0;
    const openedMissing = await cold.executeOpenChatFileActionCold('#evix-file/analysis/missing-after-refresh', {
      go: r => navRooms.push(r),
      openArtifactShelf() {},
      setStage() {},
      say: line => staleNotices.push(line),
    });
    assert.equal(openedMissing, true);
    assert.deepEqual(navRooms, [], 'expired file handle must not silently navigate pretending it loaded');
    assert.equal(staleNotices.length, 1);
    assert.match(staleNotices[0][0].text, /该本地文件句柄在刷新后已释放/);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('Composer, AgentShell, ArtifactShelf, SurveyLab, LiteratureStudyPanel, ImageWorkshopStudio, and Transcript expose rename and drag-to-chat hooks within byte budgets', () => {
  const composerSrc = readRepo('apps/frontend/components/agent/Composer.tsx');
  const shellSrc = readRepo('apps/frontend/components/agent/AgentShell.tsx');
  assert.ok(
    Buffer.byteLength(composerSrc, 'utf8') < 11_500,
    `Composer.tsx exceeded 11,500 B budget: ${Buffer.byteLength(composerSrc, 'utf8')} B`,
  );
  assert.ok(
    Buffer.byteLength(shellSrc, 'utf8') < 166_500,
    `AgentShell.tsx exceeded 166,500 B budget: ${Buffer.byteLength(shellSrc, 'utf8')} B`,
  );
  assert.ok(composerSrc.includes('onDrop'), 'Composer must accept drag-and-drop');
  assert.ok(composerSrc.includes('onPaste'), 'Composer must accept clipboard paste');

  for (const [rel, tokens] of [
    ['apps/frontend/components/agent/ArtifactShelf.tsx', ['onRename', 'draggable', 'application/x-evix-asset']],
    ['apps/frontend/components/agent/Transcript.tsx', ['onRenameAttachment', 'UserAttachmentChip']],
    ['apps/frontend/components/analysis/SurveyLab.tsx', ['draggable', 'commitDatasetRename', 'evix:open-chat-file']],
    ['apps/frontend/components/agent/LiteratureStudyPanel.tsx', ['onDrop', 'draggable', 'commitPaperRename', 'evix:open-chat-file']],
    ['apps/frontend/components/preflight/SubmissionPreflight.tsx', ['evix:open-chat-file', 'consumePendingChatFileForRoom']],
    ['apps/frontend/components/agent/studios/ImageWorkshopStudio.tsx', ['draggable', 'renamingAssetKey', 'serializeEvixDragAsset']],
    ['apps/frontend/components/agent/Sidebar.tsx', ['draggable', 'application/x-evix-asset']],
  ]) {
    const src = readRepo(rel);
    for (const token of tokens) {
      assert.ok(src.includes(token), `${rel} missing expected rename/drag wiring token: ${token}`);
    }
  }
});
