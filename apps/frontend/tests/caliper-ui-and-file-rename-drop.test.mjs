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
  EVIX_COMPOSER_CHIP_MIME,
  applySafeFileRename,
  attachmentsFromFiles,
  consumePendingChatFileForRoom,
  extractDroppedChatAttachments,
  getStashedAttachmentFile,
  hasEvixOrFileDrag,
  isSafeLocalImageDataUrl,
  renameStashedAttachmentFile,
  reorderChatAttachments,
  serializeEvixDragAsset,
  splitFileStemAndExt,
  svgToBase64DataUrl,
} from '../lib/agent/chat-attachments.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import {
  artifactHash,
  artifactScope,
  captureArtifacts,
  emptyArtifactLibrary,
  isOfflineGuestScope,
  mergeArtifacts,
  readArtifactLibrary,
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

    // 7. Honest receipt messaging & chip gating for async queued-offline, overflow-offline, invalid-file, storage-failed, and rejected image imports
    const outcomePngBytes = Uint8Array.from(atob(TINY_PNG_BASE64), c => c.charCodeAt(0));
    const outcomes = [
      ['queued-offline', /暂存在本页内存中/, true],
      ['overflow-offline', /超出离线暂存上限/, false],
      ['invalid-file', /超过 6 MB 单文件上限/, false],
      ['storage-failed', /格式校验或素材架容量限制/, false],
      ['rejected', /当前账号或项目未确认/, false],
    ];
    for (const [outcome, expectedRe, expectViewChip] of outcomes) {
      threadsMod.threads.draft(`proj-${outcome}`);
      const imgFile = new File([outcomePngBytes], `sample_${outcome}.png`, { type: 'image/png' });
      const [imgAtt] = await attachmentsFromFiles([imgFile], '本地拖入');
      await cold.executeSendWithAttachmentsCold({
        text: '',
        attachments: [imgAtt],
        chatMode: 'command',
        canDispatchModel: false,
        owner,
        say: () => {},
        go: () => {},
        isStillSameScope: () => true,
        onArtifactImport: async () => outcome,
        dispatchPrompt: () => {},
        openCopilot() {},
      });
      const latestThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
      const agentMsg = latestThread?.messages.find(m => m.role === 'agent');
      const joined = (agentMsg?.turn.lines ?? []).flat().map(s => s.text).join('');
      assert.match(joined, expectedRe, `outcome ${outcome} must surface honest receipt copy`);
      assert.doesNotMatch(joined, /已按当前文件名收存至素材架/, `outcome ${outcome} must not falsely claim saved`);
      if (outcome === 'invalid-file' || outcome === 'storage-failed') {
        assert.doesNotMatch(joined, /当前账号或项目未确认/, `outcome ${outcome} must not blame unconfirmed identity`);
      }
      const hasShelfViewChip = (agentMsg?.turn.chips ?? []).some(c => c.label.includes('在素材架中查看'));
      assert.equal(
        hasShelfViewChip,
        expectViewChip,
        `outcome ${outcome} shelf-view chip visibility must be ${expectViewChip}`,
      );
    }

    // 8. Slow archival while a fast follow-up changes scope must NEVER drop the initial user turn or attachments
    threadsMod.threads.draft('proj-fast-followup');
    const slowImgFile = new File([outcomePngBytes], 'slow_archival.png', { type: 'image/png' });
    const [slowImgAtt] = await attachmentsFromFiles([slowImgFile], '本地拖入');
    let followupScopeSame = true;
    let resolveArchival;
    const archivalGate = new Promise(resolve => {
      resolveArchival = resolve;
    });
    const sendPromise = cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [slowImgAtt],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      say: () => {},
      go: () => {},
      isStillSameScope: () => followupScopeSame,
      onArtifactImport: async () => archivalGate,
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    // Yield microtasks so dynamic imports finish and initial turn is recorded BEFORE archival settles
    await new Promise(resolve => setTimeout(resolve, 10));
    const midThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
    assert.ok(midThread, 'user turn must be recorded before awaiting slow archival');
    assert.equal(midThread.messages[0].role, 'user');
    assert.equal(midThread.messages[0].attachments?.[0].name, 'slow_archival.png');
    assert.match(
      (midThread.messages[1].turn.lines ?? []).flat().map(s => s.text).join(''),
      /正在将 1 张图片核验并同步至素材架/,
    );
    // Simulate a fast follow-up changing scope while archival is still in flight
    followupScopeSame = false;
    threadsMod.threads.append([{ ...threadsMod.stamp(), role: 'user', text: '紧随其后的追问' }]);
    // Verify persisted storage copy rewrites in-progress archival span AND strips previewDataUrl while archival is pending
    const persistedJson = globalThis.window.localStorage.getItem(`evix.agent.threads.v1:${owner}`);
    assert.ok(persistedJson && persistedJson.includes('页面刷新时图片同步未完成'), 'persisted receipt during in-flight archival must rewrite progress text for reload safety');
    assert.equal(persistedJson.includes('正在将 1 张图片核验并同步至素材架'), false, 'persisted storage must not retain permanent in-progress receipt text');
    const persistedPending = JSON.parse(persistedJson ?? 'null');
    const persistedPendingAtt = persistedPending?.threads?.find(t => t.id === midThread.id)?.messages?.[0]?.attachments?.[0];
    assert.equal(persistedPendingAtt?.ephemeral, true, 'in-flight image attachment must stay ephemeral until durable archival settles');
    assert.equal(persistedPendingAtt?.previewDataUrl, undefined, 'persisted storage must not write previewDataUrl while image archival is still pending');

    resolveArchival('accepted');
    await sendPromise;
    const afterThread = threadsMod.threads.view(owner).threads.find(t => t.id === midThread.id);
    const patchedReceipt = afterThread?.messages.find(m => m.id === midThread.messages[1].id);
    assert.match(
      (patchedReceipt?.turn.lines ?? []).flat().map(s => s.text).join(''),
      /其中 1 张图片已按当前文件名收存至素材架/,
      'slow archival completion must patch the original turn receipt in place',
    );
    const persistedSettled = JSON.parse(globalThis.window.localStorage.getItem(`evix.agent.threads.v1:${owner}`) ?? 'null');
    const persistedSettledAtt = persistedSettled?.threads?.find(t => t.id === midThread.id)?.messages?.[0]?.attachments?.[0];
    assert.equal(persistedSettledAtt?.ephemeral, undefined, 'durable accepted image must clear ephemeral flag');
    assert.ok(persistedSettledAtt?.previewDataUrl, 'durable accepted image may persist previewDataUrl after archival settles');

    // 9. Multi-image send captures originating expectedScope ONCE and forwards it on every iteration
    threadsMod.threads.draft('proj-a');
    const [imgA1, imgA2] = await attachmentsFromFiles(
      [
        new File([outcomePngBytes], 'a1.png', { type: 'image/png' }),
        new File([outcomePngBytes], 'a2.png', { type: 'image/png' }),
      ],
      '本地拖入',
    );
    const seenExpectedScopes = [];
    const originScope = JSON.stringify(['artifact-library/v1', owner, 'proj-a']);
    let activeProjectScope = originScope;
    await cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [imgA1, imgA2],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      expectedScope: originScope,
      say: () => {},
      go: () => {},
      isStillSameScope: () => true,
      onArtifactImport: async (_f, _k, _m, expScope) => {
        seenExpectedScopes.push(expScope);
        if (expScope !== activeProjectScope) return 'rejected';
        // Switch project right after first image commits
        activeProjectScope = JSON.stringify(['artifact-library/v1', owner, 'proj-b']);
        return 'accepted';
      },
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    assert.deepEqual(seenExpectedScopes, [originScope, originScope], 'every image in a multi-image send must receive the originating expectedScope');
    const multiThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
    const multiReceipt = (multiThread?.messages[1]?.turn.lines ?? []).flat().map(s => s.text).join('');
    assert.match(multiReceipt, /其中 1 张图片已按当前文件名收存至素材架/);
    assert.match(multiReceipt, /其中 1 张图片暂未写入素材架/);

    // 10. Memory-only offline receipt expires cleanly in persisted storage (stripping #evix-file/shelf/ chips & previewDataUrl), deferred drain updates live receipt, and threads.bind(signedIn) strips guest ephemeral previews
    threadsMod.threads.bind('guest');
    threadsMod.threads.draft(null);
    const [ephAtt] = await attachmentsFromFiles([new File([outcomePngBytes], 'ephemeral_mem.png', { type: 'image/png' })], '本地拖入');
    let deferredNotify = null;
    await cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [ephAtt],
      chatMode: 'command',
      canDispatchModel: false,
      owner: 'guest',
      expectedScope: 'offline-guest',
      say: () => {},
      go: () => {},
      isStillSameScope: () => true,
      onArtifactImport: async (_f, _k, _m, _es, onDeferred) => {
        deferredNotify = onDeferred ?? null;
        return 'queued-offline';
      },
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    const ephThread = threadsMod.threads.view('guest').threads.find(t => t.id === threadsMod.threads.view('guest').active);
    const liveEphUser = ephThread?.messages[0];
    const liveEphReceipt = ephThread?.messages[1];
    assert.ok(liveEphUser?.attachments?.[0]?.previewDataUrl, 'live in-memory guest message keeps thumbnail preview during current tab');
    assert.ok(liveEphReceipt?.turn.chips?.some(c => c.label.includes('在素材架中查看')), 'live queued-offline receipt keeps shelf shortcut');
    const storedAfterEph = JSON.parse(globalThis.window.sessionStorage.getItem('evix.agent.threads.v1:guest') ?? 'null');
    const storedEphThread = storedAfterEph?.threads?.find(t => t.id === ephThread.id);
    assert.equal(storedEphThread?.messages?.[0]?.attachments?.[0]?.previewDataUrl, undefined, 'persisted guest thread must NEVER store ephemeral offline previewDataUrl bytes');
    const storedEphMsg = storedEphThread?.messages?.[1];
    const storedEphText = (storedEphMsg?.turn?.lines ?? []).flat().map(s => s.text).join('');
    assert.match(storedEphText, /本页临时内存中的图片随页面刷新已清空/, 'persisted memory-only receipt must expire on reload');
    assert.equal(
      (storedEphMsg?.turn?.chips ?? []).some(c => c.action?.href?.startsWith('#evix-file/shelf')),
      false,
      'persisted memory-only receipt must strip dead #evix-file/shelf-temp/ view links',
    );
    // Simulate terminal drain failure -> live receipt updates in place and strips the shelf shortcut
    assert.equal(typeof deferredNotify, 'function');
    deferredNotify('storage-failed');
    const updatedEphMsg = threadsMod.threads.find(liveEphReceipt.id);
    assert.match(
      (updatedEphMsg?.turn?.lines ?? []).flat().map(s => s.text).join(''),
      /格式校验或素材架容量限制/,
      'deferred drain failure must patch the previously queued receipt',
    );
    assert.equal(
      (updatedEphMsg?.turn?.chips ?? []).some(c => c.label.includes('在素材架中查看')),
      false,
      'deferred drain failure must remove dead 在素材架中查看 chip',
    );
    // Signing in from guest must strip live in-memory ephemeral previewDataUrl from carried-over guest messages
    threadsMod.threads.bind('signed-in-u2');
    const carriedEphThread = threadsMod.threads.view('signed-in-u2').threads.find(t => t.id === ephThread.id);
    assert.equal(
      carriedEphThread?.messages?.[0]?.attachments?.[0]?.previewDataUrl,
      undefined,
      'binding to a signed-in account must strip ephemeral guest image previews',
    );

    // 11. isBatchAlive cancels remaining images on A -> B -> A switch or shell unmount
    threadsMod.threads.bind(owner);
    threadsMod.threads.draft('proj-cancel');
    const [cancelImg1, cancelImg2] = await attachmentsFromFiles(
      [
        new File([outcomePngBytes], 'cancel_1.png', { type: 'image/png' }),
        new File([outcomePngBytes], 'cancel_2.png', { type: 'image/png' }),
      ],
      '本地拖入',
    );
    let batchAlive = true;
    let cancelImportCalls = 0;
    await cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [cancelImg1, cancelImg2],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      expectedScope: JSON.stringify(['artifact-library/v1', owner, 'proj-cancel']),
      isBatchAlive: () => batchAlive,
      say: () => {},
      go: () => {},
      isStillSameScope: () => true,
      onArtifactImport: async () => {
        cancelImportCalls += 1;
        batchAlive = false;
        return 'accepted';
      },
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    assert.equal(cancelImportCalls, 1, 'isBatchAlive=false must halt remaining image imports in the batch');
    const cancelThread = threadsMod.threads.view(owner).threads.find(t => t.id === threadsMod.threads.view(owner).active);
    const cancelReceipt = (cancelThread?.messages?.[1]?.turn?.lines ?? []).flat().map(s => s.text).join('');
    assert.match(cancelReceipt, /其中 1 张图片已按当前文件名收存至素材架/);
    assert.match(cancelReceipt, /其中 1 张图片暂未写入素材架/);

    // 12. Metadata-only reference dragged from temporary shelf expires its #evix-file/shelf/ chip in persisted storage
    threadsMod.threads.bind('guest');
    threadsMod.threads.draft(null);
    const tempShelfRef = {
      id: 'temp-shelf-ref-1',
      name: '临时样本配图.png',
      category: 'image',
      mime: 'image/png',
      origin: '素材架',
      artifactId: 'art-temp-1',
      previewDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      ephemeral: true,
    };
    await cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [tempShelfRef],
      chatMode: 'command',
      canDispatchModel: false,
      owner: 'guest',
      expectedScope: 'offline-guest',
      say: () => {},
      go: () => {},
      isStillSameScope: () => true,
      onArtifactImport: async () => 'accepted',
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    const refThread = threadsMod.threads.view('guest').threads.find(t => t.id === threadsMod.threads.view('guest').active);
    assert.ok(
      refThread?.messages?.[1]?.turn?.chips?.some(c => c.action?.href === '#evix-file/shelf-temp/temp-shelf-ref-1'),
      'live in-tab temporary shelf ref routes to #evix-file/shelf-temp/',
    );
    const storedRefBook = JSON.parse(globalThis.window.sessionStorage.getItem('evix.agent.threads.v1:guest') ?? 'null');
    const storedRefThread = storedRefBook?.threads?.find(t => t.id === refThread.id);
    assert.equal(storedRefThread?.messages?.[0]?.attachments?.[0]?.previewDataUrl, undefined, 'persisted temporary shelf ref must strip previewDataUrl');
    assert.equal(
      (storedRefThread?.messages?.[1]?.turn?.chips ?? []).some(c => c.action?.href?.startsWith('#evix-file/shelf')),
      false,
      'persisted metadata-only temporary shelf ref must strip dead #evix-file/shelf-temp/ chip',
    );
    assert.match(
      (storedRefThread?.messages?.[1]?.turn?.lines ?? []).flat().map(s => s.text).join(''),
      /本页临时素材架中的图片引用随页面刷新已失效/,
    );

    // 13. Mixed durable shelf ref + pending upload preserves durable #evix-file/shelf/ link across reload
    threadsMod.threads.bind(owner);
    threadsMod.threads.draft('proj-mixed');
    const durableShelfRef = {
      id: 'durable-ref-1',
      name: '正式封面.png',
      category: 'cover',
      mime: 'image/png',
      origin: '素材架',
      artifactId: 'art-durable-1',
    };
    const [pendingMixedImg] = await attachmentsFromFiles([new File([outcomePngBytes], 'mixed_pending.png', { type: 'image/png' })], '本地拖入');
    let releaseMixed;
    const mixedGate = new Promise(r => { releaseMixed = r; });
    const mixedSend = cold.executeSendWithAttachmentsCold({
      text: '',
      attachments: [durableShelfRef, pendingMixedImg],
      chatMode: 'command',
      canDispatchModel: false,
      owner,
      expectedScope: JSON.stringify(['artifact-library/v1', owner, 'proj-mixed']),
      say: () => {},
      go: () => {},
      isStillSameScope: () => true,
      onArtifactImport: async () => mixedGate,
      dispatchPrompt: () => {},
      openCopilot() {},
    });
    await new Promise(r => setTimeout(r, 10));
    const mixedActiveId = threadsMod.threads.view(owner).active;
    const storedMixedPending = JSON.parse(globalThis.window.localStorage.getItem(`evix.agent.threads.v1:${owner}`) ?? 'null');
    const storedMixedMsg = storedMixedPending?.threads?.find(t => t.id === mixedActiveId)?.messages?.[1];
    assert.ok(
      (storedMixedMsg?.turn?.chips ?? []).some(c => c.action?.href === '#evix-file/shelf/durable-ref-1'),
      'persisted receipt during pending upload must preserve durable shelf links for already-persisted references',
    );
    releaseMixed('accepted');
    await mixedSend;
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

test('reorderChatAttachments moves chips before/after target and preserves reference on self/unknown/adjacent no-op', async () => {
  const list = [
    { id: 'a', name: '图1.png' },
    { id: 'b', name: '表2.csv' },
    { id: 'c', name: '文3.pdf' },
    { id: 'd', name: '稿4.docx' },
  ];

  // Move before
  assert.deepEqual(
    reorderChatAttachments(list, 'c', 'a', false).map(x => x.id),
    ['c', 'a', 'b', 'd'],
  );
  assert.deepEqual(
    reorderChatAttachments(list, 'a', 'c', false).map(x => x.id),
    ['b', 'a', 'c', 'd'],
  );

  // Move after
  assert.deepEqual(
    reorderChatAttachments(list, 'a', 'c', true).map(x => x.id),
    ['b', 'c', 'a', 'd'],
  );
  assert.deepEqual(
    reorderChatAttachments(list, 'a', 'd', true).map(x => x.id),
    ['b', 'c', 'd', 'a'],
  );
  assert.deepEqual(
    reorderChatAttachments(list, 'd', 'a', true).map(x => x.id),
    ['a', 'd', 'b', 'c'],
  );

  // Self, unknown, and already-in-position no-ops return original array unchanged
  assert.equal(reorderChatAttachments(list, 'b', 'b', false), list);
  assert.equal(reorderChatAttachments(list, 'missing', 'a', false), list);
  assert.equal(reorderChatAttachments(list, 'a', 'missing', true), list);
  assert.equal(reorderChatAttachments(list, 'a', 'b', false), list);
  assert.equal(reorderChatAttachments(list, 'b', 'a', true), list);

  // Internal chip drag MIME is ignored by external drop detectors so reordering never duplicates chips
  const chipDt = {
    types: [EVIX_ASSET_DRAG_MIME, EVIX_COMPOSER_CHIP_MIME, 'text/plain'],
    files: [],
    getData(type) {
      if (type === EVIX_COMPOSER_CHIP_MIME) return 'a';
      if (type === EVIX_ASSET_DRAG_MIME) return JSON.stringify({ name: '图1.png', category: 'image', origin: '本地文件' });
      return '';
    },
  };
  assert.equal(hasEvixOrFileDrag(chipDt), false);
  assert.deepEqual(await extractDroppedChatAttachments(chipDt), []);
});

test('artifactScope isolates offline-guest in pure tab-lifetime memory with zero sessionStorage or IndexedDB persistence', async () => {
  const prevWindow = globalThis.window;
  const prevIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const offlineSym = Symbol.for('evix.artifact-offline-guest.v1');
  const offlineStoreSym = Symbol.for('evix.artifact-offline-guest-store.v1');
  const guestSym = Symbol.for('evix.artifact-guest.v1');
  const prevOfflineSymVal = globalThis[offlineSym];
  const prevOfflineStoreVal = globalThis[offlineStoreSym];
  const prevGuestSymVal = globalThis[guestSym];

  try {
    // SSR / no-window isolation
    delete globalThis.window;
    delete globalThis[offlineSym];
    delete globalThis[offlineStoreSym];
    const ssrOffline = artifactScope('offline-guest', null);
    const ssrGuest = artifactScope('guest', null);
    const ssrAcct = artifactScope('user-42', null);
    assert.notEqual(ssrOffline, ssrGuest);
    assert.notEqual(ssrOffline, ssrAcct);
    assert.notEqual(ssrGuest, ssrAcct);
    assert.equal(isOfflineGuestScope(ssrOffline), true);
    assert.equal(isOfflineGuestScope(ssrGuest), false);

    // Browser isolation: offline-guest NEVER uses sessionStorage or IndexedDB
    delete globalThis[offlineSym];
    delete globalThis[offlineStoreSym];
    delete globalThis[guestSym];
    const store = new Map();
    globalThis.window = {
      sessionStorage: {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      },
    };
    let idbOpened = 0;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: {
        open() {
          idbOpened += 1;
          throw new Error('indexedDB must never be touched for offline-guest');
        },
      },
    });

    const browserOffline = artifactScope('offline-guest', null);
    const browserGuest = artifactScope('guest', null);
    const browserAcct = artifactScope('user-42', null);
    assert.notEqual(browserOffline, browserGuest);
    assert.notEqual(browserOffline, browserAcct);
    assert.equal(store.has('evix.artifact-offline-guest.v1'), false, 'offline-guest must not write sessionStorage');
    assert.equal(store.has('evix.artifact-guest.v1'), true);
    assert.equal(artifactScope('offline-guest', null), browserOffline);

    const fileValue = {
      type: 'file',
      name: '离线样本图.png',
      mime: 'image/png',
      dataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
    };
    const captured = await captureArtifacts(browserOffline, [
      {
        familyId: 'import:offline-mem-1',
        kind: 'file',
        title: '离线样本图.png',
        origin: '对话拖入',
        status: 'stored',
        classification: 'user_provided',
        value: fileValue,
      },
    ]);
    assert.equal(captured.records.length, 1);
    const renamed = await renameArtifactInLibrary(browserOffline, captured.records[0].id, '离线重命名图');
    assert.equal(renamed.records[0].title, '离线重命名图.png');
    const reread = await readArtifactLibrary(browserOffline);
    assert.equal(reread.records[0].title, '离线重命名图.png');
    assert.equal(idbOpened, 0, 'offline-guest read/capture/rename must never touch IndexedDB');

    // Simulating a duplicated/new tab realm creates a fresh isolated UUID with an empty shelf
    delete globalThis[offlineSym];
    const duplicatedTabScope = artifactScope('offline-guest', null);
    assert.notEqual(duplicatedTabScope, browserOffline);
    const duplicatedLib = await readArtifactLibrary(duplicatedTabScope);
    assert.equal(duplicatedLib.records.length, 0, 'duplicated tab must never inherit offline-guest records');
    assert.equal(idbOpened, 0);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevIdb) Object.defineProperty(globalThis, 'indexedDB', prevIdb);
    else delete globalThis.indexedDB;
    if (prevOfflineSymVal === undefined) delete globalThis[offlineSym];
    else globalThis[offlineSym] = prevOfflineSymVal;
    if (prevOfflineStoreVal === undefined) delete globalThis[offlineStoreSym];
    else globalThis[offlineStoreSym] = prevOfflineStoreVal;
    if (prevGuestSymVal === undefined) delete globalThis[guestSym];
    else globalThis[guestSym] = prevGuestSymVal;
  }
});

test('ArtifactShelf optional onEnableOfflineGuest stays locked until explicitly clicked, shows offline badge when active, and supports F2 rename', async () => {
  const React = (await import('react')).default;
  const shelfSrc = readRepo('apps/frontend/components/agent/ArtifactShelf.tsx');
  const compiled = ts.transpileModule(shelfSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const walk = node =>
    !node || typeof node !== 'object'
      ? []
      : [node, ...React.Children.toArray(node.props?.children).flatMap(walk)];
  const nodeText = node =>
    typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : !node
        ? ''
        : React.Children.toArray(node.props?.children).map(nodeText).join('');

  const slots = [];
  let cursor = 0;
  let tree;
  const hooks = {
    useId: () => `shelf-w61-${cursor++}`,
    useRef: v => ({ current: v }),
    useMemo: fn => fn(),
    useState(initial) {
      const idx = cursor++;
      if (!(idx in slots)) slots[idx] = typeof initial === 'function' ? initial() : initial;
      return [
        slots[idx],
        val => {
          slots[idx] = typeof val === 'function' ? val(slots[idx]) : val;
        },
      ];
    },
  };
  const exports = {};
  const jsx = (type, props, key) => React.createElement(type, { ...props, key });
  vm.runInNewContext(compiled, {
    exports,
    Intl,
    Date,
    require: id =>
      id === 'react'
        ? hooks
        : id === 'react/jsx-runtime'
          ? { jsx, jsxs: jsx }
          : id === './icons'
            ? { Icon: 'svg' }
            : { default: new Proxy({}, { get: (_t, k) => k }) },
  });

  let enabledClicks = 0;
  const renamed = [];
  const item = {
    id: 'img-1',
    familyId: 'import:img-1',
    kind: 'file',
    version: 1,
    title: '武汉样本配图.png',
    status: 'stored',
    origin: '对话拖入',
    detail: '用户提供 · 高清位图',
    updatedAt: '2026-12-06T12:00:00Z',
    canUse: true,
    canEdit: true,
    canExport: true,
  };
  const renderShelf = props => {
    cursor = 0;
    tree = exports.default({
      items: [item],
      selectedId: item.id,
      preview: '预览',
      busy: false,
      error: null,
      onSelect() {},
      onClose() {},
      onUse() {},
      onEdit() {},
      onRename: (id, next) => renamed.push([id, next]),
      onExport() {},
      onArchive() {},
      onCommand() {},
      onImport() {},
      onCapture() {},
      ...props,
    });
    return tree;
  };

  // Locked before user opt-in; button fires onEnableOfflineGuest
  renderShelf({
    unavailableReason: '账号与项目尚未确认，请重新连接后操作素材。',
    onEnableOfflineGuest: () => {
      enabledClicks += 1;
    },
  });
  const importBtnLocked = walk(tree).find(n => n.type === 'button' && nodeText(n) === '导入素材');
  assert.equal(importBtnLocked?.props.disabled, true, 'mutations stay disabled before explicit opt-in');
  const enableBtn = walk(tree).find(
    n => n.type === 'button' && nodeText(n).includes('启用本页本地临时素材架'),
  );
  assert.ok(enableBtn, 'opt-in offline guest action button must render under unavailableReason');
  enableBtn.props.onClick();
  assert.equal(enabledClicks, 1);

  // Active offline local-tab mode unlocks controls, renders badge, and activates F2 inline rename
  renderShelf({ unavailableReason: undefined, offlineGuestActive: true });
  assert.ok(
    walk(tree).some(n => n.type === 'span' && nodeText(n) === '本地临时空间'),
    'active offline guest shelf must display 本地临时空间 badge',
  );
  const importBtnUnlocked = walk(tree).find(n => n.type === 'button' && nodeText(n) === '导入素材');
  assert.equal(importBtnUnlocked?.props.disabled, false);

  const titleBtn = walk(tree).find(
    n => n.type === 'button' && n.props.className === 'titleRenameButton',
  );
  assert.ok(titleBtn, 'selected artifact title button must exist');
  let prevented = false;
  titleBtn.props.onKeyDown({
    key: 'F2',
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  renderShelf({ unavailableReason: undefined, offlineGuestActive: true });
  const renameInput = walk(tree).find(
    n => n.type === 'input' && n.props.className === 'titleRenameInput',
  );
  assert.ok(renameInput, 'pressing F2 on title button must enter inline rename mode');
  renameInput.props.onKeyDown({
    key: 'Enter',
    nativeEvent: { isComposing: false },
    preventDefault() {},
    currentTarget: { value: '武汉更新配图' },
  });
  assert.deepEqual(renamed, [['img-1', '武汉更新配图']]);
});

test('Universal F2 keyboard rename and composer chip drag-sort are wired across all six interactive surfaces', () => {
  const surfaces = [
    [
      'apps/frontend/components/agent/Composer.tsx',
      ["'application/x-evix-composer-chip'", 'const ic=(d:DataTransfer|null)=>'],
    ],
    [
      'apps/frontend/components/agent/AgentShell.tsx',
      ['artifactHandleRef.current?.readScope?.()', "'offline-guest'"],
    ],
    [
      'apps/frontend/components/agent/ComposerAttachmentBar.tsx',
      ['F2', 'EVIX_COMPOSER_CHIP_MIME', 'reorderChatAttachments', 'data-sort-over', 'serializeEvixDragAsset', 'moveChipByKey', 'ArrowLeft', 'ArrowRight'],
    ],
    [
      'apps/frontend/components/agent/ComposerDeferredControls.tsx',
      ['application/x-evix-composer-chip', 'offlineGuestEnabled', 'onEnableOfflineGuest', 'offlineGuestActive', 'onToggleOfflineShelf'],
    ],
    [
      'apps/frontend/components/agent/ArtifactShelf.tsx',
      ['F2', 'onEnableOfflineGuest', 'offlineGuestActive', '启用本页本地临时素材架', '本地临时空间', '查看本页临时素材', '返回正式素材架'],
    ],
    ['apps/frontend/components/agent/Transcript.tsx', ["e.key === 'F2'", 'startEdit']],
    ['apps/frontend/components/analysis/SurveyLab.tsx', ['event.key === "F2"', 'setRenamingDataset(true)']],
    ['apps/frontend/components/agent/LiteratureStudyPanel.tsx', ["event.key === 'F2'", 'setRenamingPaper(true)']],
    ['apps/frontend/components/agent/Sidebar.tsx', ["event.key === 'F2'", 'startRename(thread)']],
  ];
  for (const [rel, tokens] of surfaces) {
    const src = readRepo(rel);
    for (const token of tokens) {
      assert.ok(src.includes(token), `${rel} missing Wave 61 token: ${token}`);
    }
  }
  assert.equal(
    readRepo('apps/frontend/lib/agent/chat-attachments.ts').includes('isComposerChipDragActive'),
    false,
    'chat-attachments.ts must not keep leaky module-global chip drag flag',
  );
});

test('useArtifactLibrary queues pre-opt-in offline image imports and flushes them into isolated offline-guest scope once consented', async () => {
  const artifactLibMod = await import('../lib/agent/artifact-library.ts');
  const hookSrc = readRepo('apps/frontend/components/agent/useArtifactLibrary.tsx');
  const compiled = ts.transpileModule(hookSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const slots = [];
  const layouts = [];
  const effects = [];
  const stores = new Map();
  const capturedScopes = [];
  let cursor = 0;
  let api;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [
        slots[i],
        next => {
          slots[i] = typeof next === 'function' ? next(slots[i]) : next;
        },
      ];
    },
    useRef(initial) {
      const i = cursor++;
      return (slots[i] ??= { current: initial });
    },
    useMemo(create, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { value: create(), deps };
      return slots[i].value;
    },
    useCallback(cb, deps) {
      return hooks.useMemo(() => cb, deps);
    },
  };
  for (const [name, q] of [
    ['useLayoutEffect', layouts],
    ['useEffect', effects],
  ]) {
    hooks[name] = (effect, deps) => {
      const i = cursor++;
      const prev = slots[i];
      if (!prev || !same(prev.deps, deps)) {
        q.push(() => {
          prev?.cleanup?.();
          slots[i] = { deps, cleanup: effect() };
        });
      }
    };
  }
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const modules = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/lib/agent/artifact-library': {
      ...artifactLibMod,
      readArtifactLibrary: async scope => stores.get(scope) ?? artifactLibMod.emptyArtifactLibrary(),
      captureArtifacts: async (scope, seeds) => {
        capturedScopes.push(scope);
        const before = stores.get(scope) ?? artifactLibMod.emptyArtifactLibrary();
        const next = artifactLibMod.mergeArtifacts(
          before,
          await Promise.all(
            seeds.map(async seed => ({ seed, hash: await artifactLibMod.artifactHash(seed.value) })),
          ),
          '2026-12-06T12:00:00Z',
        );
        stores.set(scope, next);
        return next;
      },
      updateArtifactLibrary: async (scope, update) => {
        const next = update(stores.get(scope) ?? artifactLibMod.emptyArtifactLibrary());
        stores.set(scope, next);
        return next;
      },
    },
  };

  const vmSandbox = {
    exports: {},
    require: id => {
      if (modules[id]) return modules[id];
      throw new Error(`Unexpected dependency ${id}`);
    },
    crypto: globalThis.crypto,
    structuredClone,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Blob,
    File,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
  };
  const vmCtx = vm.createContext(vmSandbox);
  vm.runInContext("globalThis[Symbol.for('evix.artifact-offline-guest-store.v1')] = __offlineStore;", Object.assign(vmCtx, { __offlineStore: { map: stores, tail: new Map() } }));
  vm.runInContext(compiled, vmCtx);
  const exports = vmSandbox.exports;

  const live = { scope: null, content: null, sectionId: null, blocked: false };
  let props = {
    owner: 'guest',
    projectId: null,
    content: null,
    candidate: null,
    selectedSectionId: null,
    offlineGuestEnabled: false,
    readCurrent: () => live,
    apply: () => ({ ok: true }),
    onSay: () => {},
  };
  const render = next => {
    if (next) props = { ...props, ...next };
    cursor = 0;
    layouts.length = 0;
    effects.length = 0;
    api = exports.useArtifactLibrary(props);
    for (const fn of layouts.splice(0)) fn();
    for (const fn of effects.splice(0)) fn();
    return api;
  };
  const settle = async () => {
    for (let i = 0; i < 60; i += 1) {
      await new Promise(done => setTimeout(done, 1));
      render();
      if (i >= 5 && !api.busy) return api;
    }
    return api;
  };

  // 1. Offline before consent -> oversized/0-byte images fail with invalid-file WITHOUT consuming any of the 16 queue slots
  render();
  assert.ok(api.unavailableReason, 'offline guest must stay blocked until explicit user opt-in');
  const pngBytes = Uint8Array.from(atob(TINY_PNG_BASE64), c => c.charCodeAt(0));
  assert.equal(
    await api.onImport(new File([new Uint8Array(6_100_000)], 'pre_oversized.png', { type: 'image/png' }), 'file'),
    'invalid-file',
    'oversized image must fail pre-check before reserving an offline queue slot',
  );
  assert.equal(
    await api.onImport(new File([], 'empty.png', { type: 'image/png' }), 'file'),
    'invalid-file',
    'zero-byte image must fail pre-check before reserving an offline queue slot',
  );
  const earlyImage = new File([pngBytes], '武汉样本配图.png', { type: 'image/png' });
  assert.equal(
    await api.onImport(earlyImage, 'file', { origin: '对话拖入', classification: 'user_provided' }),
    'queued-offline',
  );
  for (let n = 2; n <= 16; n += 1) {
    assert.equal(
      await api.onImport(new File([pngBytes], `extra_${n}.png`, { type: 'image/png' }), 'file'),
      'queued-offline',
    );
  }
  assert.equal(
    await api.onImport(new File([pngBytes], 'overflow_17.png', { type: 'image/png' }), 'file'),
    'overflow-offline',
    '17th pre-opt-in offline import must return overflow-offline instead of silently evicting item 1',
  );
  await settle();
  assert.equal(capturedScopes.length, 0, 'pre-opt-in import must not write to storage yet');
  assert.equal(api.items.length, 0);
  assert.equal(api.hasOfflineData, true, 'queued offline imports must mark temporary data recoverable');

  // 2. User explicitly enables offline local-tab shelf with valid EditorContent -> queued images flush & report cover auto-captures with error=null
  let applyCalls = 0;
  const offlineReport = { ...createEditorContent(), title: '自定义离线报告标题', subtitle: '离线副标题' };
  render({
    offlineGuestEnabled: true,
    content: offlineReport,
    apply: () => {
      applyCalls += 1;
      return { ok: false, reason: 'no session' };
    },
  });
  await settle();
  assert.equal(api.unavailableReason, undefined);
  assert.equal(api.error, null, 'valid EditorContent capture must succeed without parse errors');
  assert.ok(api.items.some(item => item.title === '武汉样本配图.png'), 'item 1 must not be evicted by overflow');
  assert.equal(api.items.some(item => item.title === 'overflow_17.png'), false, 'overflow item 17 must not be imported');
  assert.equal(capturedScopes[0], exports.artifactScope('offline-guest', null));
  assert.equal(isOfflineGuestScope(capturedScopes[0]), true);
  assert.notEqual(capturedScopes[0], exports.artifactScope('guest', null));

  // Oversized (> 6 MB) resolves 'invalid-file' AND surfaces visible error on active shelf; corrupted PNG resolves 'storage-failed'
  const oversizedPng = new File([new Uint8Array(6_100_000)], 'huge.png', { type: 'image/png' });
  assert.equal(await api.onImport(oversizedPng, 'file'), 'invalid-file');
  render();
  assert.match(api.error ?? '', /6 兆字节/, 'direct shelf picker oversized import must set visible shelf error');
  const corruptPng = new File([new Uint8Array([1, 2, 3, 4, 5])], 'corrupt.png', { type: 'image/png' });
  const corruptPromise = api.onImport(corruptPng, 'file');
  await settle();
  assert.equal(await corruptPromise, 'storage-failed', 'corrupted image must resolve storage-failed instead of rejected');

  // Non-file records automatically captured while offline must keep canUse=false and refuse onUse without calling apply
  const nonFile = api.items.find(item => item.kind === 'cover');
  assert.ok(nonFile, 'cover artifact from valid offline EditorContent must be auto-captured');
  assert.equal(nonFile.canUse, false, 'non-file artifacts must not offer report application while offline');
  api.onSelect(nonFile.id);
  render();
  api.onUse(nonFile.id);
  await settle();
  assert.equal(applyCalls, 0, 'offline onUse must not invoke apply');
  assert.match(api.error ?? '', /暂不可直接写入报告/);

  // 3. Reconnecting as the same anonymous guest preserves recoverability across same-tab remount AND retains interrupted mid-flush entries
  const verifiedGuestScope = exports.artifactScope('guest', null);
  live.scope = verifiedGuestScope;
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false });
  await settle();
  assert.equal(api.hasOfflineData, true, 'reconnected anonymous guest must retain recoverability of temporary shelf');
  // Simulate full component unmount & fresh remount in the same tab (slots reset -> offlineDataHint starts false)
  slots.length = 0;
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false });
  assert.equal(api.hasOfflineData, true, 'same-tab remount must still detect tab-scoped offline records immediately');
  await settle();

  const countBeforeOfflineBound = capturedScopes.filter(sc => sc === verifiedGuestScope).length;
  const offlineBoundOutcome = await api.onImport(
    new File([pngBytes], 'bound_offline_only.png', { type: 'image/png' }),
    'file',
    undefined,
    'offline-guest',
  );
  await settle();
  assert.equal(offlineBoundOutcome, 'queued-offline', 'offline-guest bound import must never cross into persistent guest scope');
  assert.equal(
    capturedScopes.filter(sc => sc === verifiedGuestScope).length,
    countBeforeOfflineBound,
    'persistent guest scope must not receive offline-bound deferred imports',
  );

  // Interrupt mid-flush: toggle offline on, immediately switch back to live guest before flush settles -> queued entry must stay in tab queue!
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: true });
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false });
  await settle();
  const remainingQueue = vm.runInContext("globalThis[Symbol.for('evix.artifact-offline-guest-queue.v1')] ?? []", vmCtx);
  assert.ok(
    remainingQueue.some(e => e.file.name === 'bound_offline_only.png'),
    'interrupted mid-flush entry must remain in tab queue for retry',
  );

  // Reopening offline shelf cleanly retries and recovers both existing and interrupted queued images (with idempotent familyId, zero duplicates)
  const liveConnectedReport = { ...createEditorContent(), title: '连接态实时新封面', subtitle: '正式副标题' };
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: true, content: liveConnectedReport });
  await settle();
  assert.ok(api.items.some(item => item.title === '武汉样本配图.png'), 'temporary shelf items must remain recoverable after guest reconnect');
  assert.equal(
    api.items.filter(item => item.title === 'bound_offline_only.png').length,
    1,
    'interrupted queued entry must retry and flush exactly once into offline-guest scope',
  );
  assert.equal(api.items.find(item => item.kind === 'cover')?.canUse, false, 'viewing temporary shelf after reconnect must still keep report apply disabled');
  assert.ok(
    (stores.get(verifiedGuestScope)?.records ?? []).some(r => r.kind === 'cover' && r.title.includes('连接态实时新封面')),
    'live report versions must keep capturing into verifiedGuestScope while viewing temporary assets',
  );
  // Direct image pick inside temporary shelf still finishes cleanly even if user closes the drawer (toggling back to live guest view)
  const drawerCloseImport = api.onImport(
    new File([pngBytes], 'close_drawer_finish.png', { type: 'image/png' }),
    'file',
  );
  // Immediately close temporary view -> switch back to live guest shelf before read finishes
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false, content: liveConnectedReport });
  await settle();
  assert.equal(await drawerCloseImport, 'accepted', 'direct temporary-shelf import must finish cleanly when only drawer view toggles back to live guest');
  assert.ok(
    (stores.get(exports.artifactScope('offline-guest', null))?.records ?? []).some(r => r.title === 'close_drawer_finish.png'),
    'direct temporary-shelf import must land in offline-guest store after drawer closes',
  );
  assert.ok(
    api.items.some(item => item.kind === 'cover' && item.title.includes('连接态实时新封面')),
    'returning from temporary view to live guest shelf must display live-captured cover',
  );

  // 4. Switching to a signed-in account with a valid signed-in report captures ONLY signed-in records, AND canCommitScope allows first-thread import even while live.scope transiently dips null
  const signedInReport = { ...createEditorContent(), title: '已登录正式项目报告', subtitle: '正式副标题' };
  const signedScope = exports.artifactScope('user-signed-in', 'proj-1');
  live.scope = signedScope;
  let projectMatchesOrigin = true;
  render({
    owner: 'user-signed-in',
    projectId: 'proj-1',
    offlineGuestEnabled: false,
    content: signedInReport,
    canCommitScope: sc => projectMatchesOrigin && sc === signedScope,
  });
  await settle();
  // Simulate first-message threads.append transiently flipping readCurrent().scope to null on the SAME project
  live.scope = null;
  const firstMsgPromise = api.onImport(
    new File([pngBytes], 'first_thread_img.png', { type: 'image/png' }),
    'file',
    { origin: '对话拖入', classification: 'user_provided' },
    signedScope,
  );
  await settle();
  assert.equal(await firstMsgPromise, 'accepted', 'first-thread import with confirmed expectedScope must succeed when project stays unchanged');
  assert.ok(
    api.items.some(item => item.title === 'first_thread_img.png'),
    'first-thread same-project import must refresh already-ready shelf immediately without requiring remount',
  );
  // Failed drain of a pre-queued corrupt image invokes onDeferredOutcome('storage-failed') before removing entry
  live.scope = null;
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false });
  const deferredOutcomes = [];
  assert.equal(
    await api.onImport(
      new File([new Uint8Array([9, 9, 9, 9])], 'bad_queued.png', { type: 'image/png' }),
      'file',
      undefined,
      'offline-guest',
      o => deferredOutcomes.push(o),
    ),
    'queued-offline',
  );
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: true });
  await settle();
  assert.deepEqual(deferredOutcomes, ['storage-failed'], 'corrupted queued offline image must report storage-failed to receipt callback on drain');

  // Queued offline image discarded on sign-in must settle its receipt callback with 'rejected'
  const signInDiscardOutcomes = [];
  render({ owner: 'guest', projectId: null, offlineGuestEnabled: false });
  assert.equal(
    await api.onImport(
      new File([pngBytes], 'discard_on_signin.png', { type: 'image/png' }),
      'file',
      undefined,
      'offline-guest',
      o => signInDiscardOutcomes.push(o),
    ),
    'queued-offline',
  );

  // Restore signed-in scope to verify discard notification, project-switch rejection, and full isolation
  live.scope = signedScope;
  render({
    owner: 'user-signed-in',
    projectId: 'proj-1',
    offlineGuestEnabled: false,
    content: signedInReport,
    canCommitScope: sc => projectMatchesOrigin && sc === signedScope,
  });
  await settle();
  assert.deepEqual(signInDiscardOutcomes, ['rejected'], 'discarding queued offline images on sign-in must settle pending receipt callbacks with rejected');
  // Switching project mid-send must reject remaining imports bound to signedScope
  projectMatchesOrigin = false;
  assert.equal(
    await api.onImport(new File([pngBytes], 'wrong_proj.png', { type: 'image/png' }), 'file', undefined, signedScope),
    'rejected',
    'import bound to originating project must reject once user switches project',
  );
  projectMatchesOrigin = true;
  live.scope = signedScope;
  await settle();
  assert.equal(api.error, null, 'signed-in report capture must succeed cleanly');
  assert.equal(api.hasOfflineData, false, 'signed-in account must never see guest offline toggle');
  const signedCover = api.items.find(item => item.kind === 'cover');
  assert.ok(signedCover && signedCover.title.includes('已登录正式项目报告'), 'signed-in shelf must capture valid signed-in cover');
  assert.equal(signedCover.canUse, true, 'signed-in cover must be applicable to live report');
  assert.equal(api.items.some(item => item.title === '武汉样本配图.png'), false, 'signed-in shelf must never contain offline-guest images');
  assert.equal(api.items.some(item => item.title.includes('自定义离线报告标题')), false, 'signed-in shelf must never contain offline-guest covers');
});
