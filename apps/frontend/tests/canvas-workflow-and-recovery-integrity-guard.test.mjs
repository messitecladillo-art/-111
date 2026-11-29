/**
 * Permanent Frontend CI Guard #20 (CI-FE-20):
 * Canvas workflow graph/execution/scope integrity, editor crash-recovery key hygiene,
 * OOXML Office package structural screening, and user-facing string purity guard.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import ts from 'typescript';

import {
  CATEGORIES,
  GROUP_DEF,
  NODE_DEFS,
  STAT_KINDS,
  STAT_ROLES,
  isKind,
  isStat,
  nodeDef,
  searchCatalog,
} from '../lib/canvas/catalog.ts';
import { columnSummary, hash53, planFor, reviewKey, runCanvas } from '../lib/canvas/execute.ts';
import {
  CANVAS_LIMITS,
  CANVAS_SCHEMA,
  REL_IN,
  REL_OUT,
  TYPE_LABELS,
  connectionProblem,
  defaultConfig,
  downstreamOf,
  emptyDoc,
  isRunnable,
  newId,
  outputType,
  parseConfig,
  parseDoc,
  partitionScope,
  preflight,
  runScope,
  serializeDoc,
  topoOrder,
  upstreamOf,
} from '../lib/canvas/graph.ts';
import { HISTORY_LIMIT, emptyHistory, record, redo, snapshotOf, undo } from '../lib/canvas/history.ts';
import { autoLayout } from '../lib/canvas/layout.ts';
import { applyPositions, cloneSelection, deleteSelection, pasteSelection, positionsChanged } from '../lib/canvas/operations.ts';
import {
  ANONYMOUS_CANVAS_SESSION,
  LOCAL_CANVAS_WORKSPACE,
  anonymousCanvasIdentity,
  canvasScopeKey,
  clearAnonymousCanvasIdentity,
} from '../lib/canvas/scope.ts';
import { canvasScopeLifetime, scopedCanvasStorage } from '../lib/canvas/storage.ts';
import { FLOW_TEMPLATES, buildTemplate } from '../lib/canvas/templates.ts';
import { buildDocx, buildPptx } from '../lib/editor-export.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import {
  EDITOR_RECOVERY_CHANNEL,
  EDITOR_RECOVERY_EVENT,
  createRecoveryKey,
  parseRecoveryKey,
} from '../lib/editor-recovery.ts';
import { OFFICE_PACKAGE_LIMITS, inspectOfficePackage } from '../lib/office-package.ts';
import { DEMO_SURVEY_CSV, parseSurveyCsv } from '../lib/survey-analysis.ts';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BANNED_BRACKET_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_HEX_COLOR_RE = /#[0-9A-Fa-f]{3,8}\b/u;
const INTERNAL_JARGON_RE = new RegExp(
  [
    '\\b(?:DAG|ReAct|EpistemicGraph|BYOK)\\b',
    '\\bQ\\/A\\b',
    '\u6709\u5411\u56fe',
    '\u7b97\u5b50',
    '\u63d0\u793a\u8bcd',
    '\u5927\u6a21\u578b',
    '\u6c99\u76d2',
  ].join('|'),
  'iu',
);

function assertCleanChineseMessage(message, context = '') {
  assert.equal(typeof message, 'string', `${context} message must be a string`);
  assert.ok(message.trim().length > 0, `${context} message must be non-empty`);
  assert.match(message, /[\u4e00-\u9fff]/u, `${context} message must contain Chinese prose: ${message}`);
  assert.doesNotMatch(message, BANNED_BRACKET_RE, `${context} contains banned CJK brackets: ${message}`);
  assert.doesNotMatch(message, RAW_HEX_COLOR_RE, `${context} contains raw hex literal: ${message}`);
  assert.doesNotMatch(message, INTERNAL_JARGON_RE, `${context} leaks internal tech jargon: ${message}`);
}

const demoTable = parseSurveyCsv(DEMO_SURVEY_CSV);
const demoSha = createHash('sha256').update(DEMO_SURVEY_CSV).digest('hex');
const demoDataset = {
  name: '示例调查数据',
  sourceHash: demoSha,
  kind: 'simulated',
  table: demoTable,
  missingCodes: ['99'],
  lineage: [],
};

function makeNode(id, kind, config = {}, title, position = { x: 0, y: 0 }, parent = null) {
  return {
    id,
    kind,
    title: title ?? nodeDef(kind).title,
    position,
    parent,
    config: { ...defaultConfig(kind), ...config },
  };
}

function makeDataEdge(id, source, target, sourcePort, targetPort) {
  return {
    id,
    kind: 'data',
    source: source.id,
    target: target.id,
    sourcePort: sourcePort ?? nodeDef(source.kind).outputs[0].id,
    targetPort: targetPort ?? nodeDef(target.kind).inputs[0].id,
  };
}

function makeDoc(nodes, edges = [], title = '画布门禁测试') {
  return { ...emptyDoc(title), nodes, edges };
}

function sameCanvasIdentity(a, b) {
  return Boolean(a && b && a.kind === b.kind && a.id === b.id);
}

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function crc32Bytes(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let i = 0; i < 8; i += 1) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildSyntheticZip(entries, { method = 8, prefix = Buffer.alloc(0), trailer = Buffer.alloc(0) } = {}) {
  const locals = [];
  const centrals = [];
  let offset = prefix.length;

  for (const item of entries) {
    const rawBody = Buffer.isBuffer(item.body) ? item.body : Buffer.from(item.body ?? '', 'utf8');
    const nameBuf = Buffer.from(item.name, 'utf8');
    const entryMethod = item.method ?? method;
    const packed = item.packed ?? (entryMethod === 8 ? deflateRawSync(rawBody) : rawBody);
    const flags = item.flags ?? 0x0800;
    const declaredSize = item.size ?? rawBody.length;
    const check = item.crc ?? crc32Bytes(rawBody);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(entryMethod, 8);
    local.writeUInt32LE(check, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(declaredSize, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(entryMethod, 10);
    central.writeUInt32LE(check, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(declaredSize, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(item.attrs ?? 0, 38);
    central.writeUInt32LE(offset, 42);

    locals.push(local, nameBuf, packed);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([prefix, ...locals, centralDir, eocd, trailer]);
}

const OOXML_NS = {
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  office: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
};

function minimalOoxmlParts(kind = 'docx', overrides = {}) {
  const mainPath = kind === 'docx' ? 'word/document.xml' : 'ppt/presentation.xml';
  const mainType =
    kind === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
      : 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
  const mainXml =
    kind === 'docx'
      ? `<w:document xmlns:w="${OOXML_NS.w}"><w:body><w:p><w:r><w:t>研究报告正文</w:t></w:r></w:p></w:body></w:document>`
      : `<p:presentation xmlns:p="${OOXML_NS.p}"/>`;

  const base = [
    {
      name: '[Content_Types].xml',
      body:
        `<Types xmlns="${OOXML_NS.ct}">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/${mainPath}" ContentType="${mainType}"/>` +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      body:
        `<Relationships xmlns="${OOXML_NS.rel}">` +
        `<Relationship Id="rId1" Type="${OOXML_NS.office}" Target="${mainPath}"/>` +
        '</Relationships>',
    },
    { name: mainPath, body: mainXml },
  ];

  return base.map((part) => ({
    ...part,
    body: Object.hasOwn(overrides, part.name) ? overrides[part.name] : part.body,
  }));
}

test('canvas graph cycle detection, topological ordering, and typed connection validation reject loops and port mismatches', () => {
  const ds = makeNode('ds', 'dataset');
  const fA = makeNode('fA', 'filter', { column: '渠道', values: ['校园'] });
  const fB = makeNode('fB', 'missing');
  const fC = makeNode('fC', 'filter', { column: '渠道', values: ['线上'] });
  const tail = makeNode('tail', 'frequency', { x: '渠道' });
  const cleanStat = makeNode('cleanStat', 'numeric', { x: '推荐意愿' });

  // Build a 3-node cycle (fA -> fB -> fC -> fA) feeding `tail`, alongside an acyclic branch (ds -> cleanStat).
  const cyclicDoc = makeDoc(
    [ds, cleanStat, fA, fB, fC, tail],
    [
      makeDataEdge('e-clean', ds, cleanStat),
      makeDataEdge('e-ab', fA, fB),
      makeDataEdge('e-bc', fB, fC),
      makeDataEdge('e-ca', fC, fA),
      makeDataEdge('e-ctail', fC, tail),
    ],
  );

  const { order, cyclic } = topoOrder(cyclicDoc);
  assert.deepEqual(order, ['ds', 'cleanStat'], 'acyclic branch must remain stably ordered');
  assert.deepEqual(new Set(cyclic), new Set(['fA', 'fB', 'fC', 'tail']), 'cycle members and downstream must be flagged');

  const cycleIssues = preflight(cyclicDoc, ['ds', 'cleanStat', 'fA', 'fB', 'fC', 'tail']);
  for (const cid of ['fA', 'fB', 'fC', 'tail']) {
    const hit = cycleIssues.find((i) => i.nodeId === cid && /循环/.test(i.message));
    assert.ok(hit, `expected cycle preflight error for ${cid}`);
    assertCleanChineseMessage(hit.message, `cycle issue ${cid}`);
  }

  // Interactive connection guard checks: self-loop, missing node, port mismatch, duplicate, single-input collision, cycle creation, relation rules.
  const chart = makeNode('chart', 'chart');
  const review = makeNode('review', 'review');
  const note = makeNode('note', 'note');
  const acyclicDoc = makeDoc(
    [ds, fA, cleanStat, chart, review, note],
    [makeDataEdge('e1', ds, fA), makeDataEdge('e2', fA, cleanStat), makeDataEdge('e3', cleanStat, review)],
  );

  assert.equal(outputType(acyclicDoc, 'review', 'output'), 'result', 'review passthrough must resolve upstream output type');
  assert.equal(
    connectionProblem(acyclicDoc, { source: 'review', sourcePort: 'output', target: 'chart', targetPort: 'result' }),
    null,
  );

  const rejectedConnections = [
    [{ source: 'ds', sourcePort: 'data', target: 'ds', targetPort: 'data' }, /自身/],
    [{ source: 'ds', sourcePort: 'data', target: 'ghost', targetPort: 'data' }, /不存在/],
    [{ source: 'ds', sourcePort: 'wrong', target: 'fA', targetPort: 'data' }, /输出端口/],
    [{ source: 'ds', sourcePort: 'data', target: 'fA', targetPort: 'wrong' }, /输入端口/],
    [{ source: 'ds', sourcePort: 'data', target: 'chart', targetPort: 'result' }, /类型不匹配/],
    [{ source: 'ds', sourcePort: 'data', target: 'fA', targetPort: 'data' }, /已存在/],
    [{ source: 'fA', sourcePort: 'data', target: 'cleanStat', targetPort: 'data' }, /已存在/],
    [{ source: 'ds', sourcePort: 'data', target: 'cleanStat', targetPort: 'data' }, /已有输入/],
    [{ source: 'fA', sourcePort: 'data', target: 'ds', targetPort: 'data' }, /输入端口|循环/],
    [{ source: 'fB', sourcePort: 'data', target: 'fA', targetPort: 'data' }, /不存在/],
    [{ source: 'note', sourcePort: REL_OUT, target: 'ds', targetPort: 'data' }, /关联点/],
  ];
  for (const [conn, pattern] of rejectedConnections) {
    const reason = connectionProblem(acyclicDoc, conn);
    assert.ok(reason !== null, `connection ${JSON.stringify(conn)} must be rejected`);
    assert.match(reason, pattern);
    assertCleanChineseMessage(reason, 'connectionProblem');
  }

  // Creating a multi-hop cycle f2 -> f1 when f1 -> f2 already exists must be refused.
  const f1 = makeNode('f1', 'filter', { column: '渠道', values: ['校园'] });
  const f2 = makeNode('f2', 'missing');
  const twoHop = makeDoc([f1, f2], [makeDataEdge('e12', f1, f2)]);
  const loopReason = connectionProblem(twoHop, { source: 'f2', sourcePort: 'data', target: 'f1', targetPort: 'data' });
  assert.match(loopReason ?? '', /循环/);
  assertCleanChineseMessage(loopReason, 'two-hop cycle');

  // Relation edges never affect upstream/downstream data reachability or runnable scope.
  const withRel = makeDoc(
    [note, ds, cleanStat],
    [
      { id: 'rel-1', kind: 'relation', source: 'note', target: 'ds', sourcePort: REL_OUT, targetPort: REL_IN },
      makeDataEdge('d-1', ds, cleanStat),
    ],
  );
  assert.equal(upstreamOf(withRel, ['cleanStat']).has('note'), false);
  assert.equal(downstreamOf(withRel, ['note']).size, 0);
  assert.deepEqual(runScope(withRel, ['cleanStat']), ['ds', 'cleanStat']);
  const dupRel = connectionProblem(withRel, {
    source: 'ds',
    sourcePort: REL_OUT,
    target: 'note',
    targetPort: REL_IN,
  });
  assert.match(dupRel ?? '', /已有说明连线/);
  assertCleanChineseMessage(dupRel, 'duplicate relation');
});

test('canvas preflight and partitionScope isolate disconnected or misconfigured branches while preserving healthy branches', () => {
  const ds = makeNode('ds', 'dataset');
  const okFreq = makeNode('okFreq', 'frequency', { x: '渠道' });
  const okChart = makeNode('okChart', 'chart');
  const disconnectedStat = makeNode('disconnectedStat', 'numeric', { x: '推荐意愿' });
  const disconnectedChart = makeNode('disconnectedChart', 'chart');
  const badAlpha = makeNode('badAlpha', 'alpha', { columns: ['体验清晰'], construct: '' });
  const badFilter = makeNode('badFilter', 'filter', { column: '', values: [] });
  const unchosenFile = makeNode('unchosenFile', 'dataset', { source: 'file', fileName: '', fileHash: '' });
  const pendingReview = makeNode('pendingReview', 'review');

  const doc = makeDoc(
    [ds, okFreq, okChart, pendingReview, disconnectedStat, disconnectedChart, badAlpha, badFilter, unchosenFile],
    [
      makeDataEdge('e-ok1', ds, okFreq),
      makeDataEdge('e-ok2', okFreq, okChart),
      makeDataEdge('e-rev', okChart, pendingReview),
      makeDataEdge('e-disc', disconnectedStat, disconnectedChart),
      makeDataEdge('e-alpha', ds, badAlpha),
      makeDataEdge('e-filt', ds, badFilter),
    ],
  );

  const scope = runScope(doc, null);
  const issues = preflight(doc, scope);
  for (const issue of issues) {
    assertCleanChineseMessage(issue.message, `preflight ${issue.nodeId}`);
  }

  assert.ok(issues.some((i) => i.nodeId === 'disconnectedStat' && i.level === 'error' && /缺少输入/.test(i.message)));
  assert.ok(issues.some((i) => i.nodeId === 'badAlpha' && i.level === 'error' && /至少需要 2 个题项/.test(i.message)));
  assert.ok(issues.some((i) => i.nodeId === 'badAlpha' && i.level === 'error' && /构念/.test(i.message)));
  assert.ok(issues.some((i) => i.nodeId === 'badFilter' && i.level === 'error' && /筛选变量/.test(i.message)));
  assert.ok(issues.some((i) => i.nodeId === 'unchosenFile' && i.level === 'error' && /CSV/.test(i.message)));
  assert.ok(issues.some((i) => i.nodeId === 'pendingReview' && i.level === 'warning' && /暂停/.test(i.message)));

  const partitioned = partitionScope(doc, scope, issues);
  assert.deepEqual(partitioned.run, ['ds', 'okFreq', 'okChart', 'pendingReview']);
  assert.equal(partitioned.skipped.has('disconnectedStat'), true);
  assert.equal(partitioned.skipped.has('badAlpha'), true);
  assert.equal(partitioned.skipped.has('badFilter'), true);
  assert.equal(partitioned.skipped.has('unchosenFile'), true);
  assert.equal(partitioned.blocked.has('disconnectedChart'), true);
  assertCleanChineseMessage(partitioned.blocked.get('disconnectedChart'), 'blocked downstream');
});

test('canvas parseDoc and serializeDoc strip raw respondent fields and enforce strict structural and size limits', () => {
  const grp = makeNode('grp-1', 'group', { width: 640, height: 380 }, '研究设计编组', { x: 20, y: 30 });
  const child = makeNode(
    'ds-1',
    'dataset',
    { source: 'file', fileName: 'survey.csv', fileHash: demoSha },
    '样本数据',
    { x: 10, y: 15 },
    'grp-1',
  );

  // Place child BEFORE parent in raw input and inject forbidden raw-respondent properties into config.
  const rawShuffled = {
    schema: CANVAS_SCHEMA,
    title: '严谨解析画布',
    palette: 'teal',
    nodes: [
      {
        ...child,
        config: {
          ...child.config,
          rawRespondentRows: [['张三', '13900001111']],
          secretToken: 'sk-should-be-dropped',
        },
      },
      grp,
    ],
    edges: [],
  };

  const parsed = parseDoc(rawShuffled);
  assert.deepEqual(
    parsed.nodes.map((n) => n.id),
    ['grp-1', 'ds-1'],
    'parseDoc must reorder parent groups before children for React Flow safety',
  );
  assert.equal(Object.hasOwn(parsed.nodes[1].config, 'rawRespondentRows'), false);
  assert.equal(Object.hasOwn(parsed.nodes[1].config, 'secretToken'), false);
  assert.equal(parsed.nodes[1].config.fileHash, demoSha);

  const roundTrip = parseDoc(JSON.parse(serializeDoc(parsed)));
  assert.deepEqual(roundTrip, parsed);

  const invalidDocs = [
    [null, /格式/],
    [[], /格式/],
    [{ ...rawShuffled, schema: 'research-canvas/v0' }, /版本/],
    [
      {
        ...rawShuffled,
        nodes: Array.from({ length: CANVAS_LIMITS.nodes + 1 }, (_, i) => makeNode(`n-${i}`, 'note')),
      },
      /最多 200 个节点/,
    ],
    [{ ...rawShuffled, nodes: [{ ...grp, id: '../bad-id' }] }, /节点格式/],
    [{ ...rawShuffled, nodes: [grp, { ...grp }] }, /节点 ID 重复/],
    [{ ...rawShuffled, nodes: [{ ...grp, parent: 'grp-1' }] }, /自身编组/],
    [
      {
        ...rawShuffled,
        nodes: [grp, { ...makeNode('grp-2', 'group'), parent: 'grp-1' }],
      },
      /编组不支持嵌套/,
    ],
    [{ ...rawShuffled, nodes: [{ ...child, parent: 'missing-group' }] }, /编组不存在/],
    [{ ...rawShuffled, nodes: [{ ...grp, position: { x: Number.NaN, y: 0 } }] }, /有效数字/],
    [
      {
        ...rawShuffled,
        edges: [{ id: 'e-bad', kind: 'data', source: 'grp-1', sourcePort: 'a', target: 'ghost', targetPort: 'b' }],
      },
      /不存在的节点/,
    ],
  ];

  for (const [candidate, expectedPattern] of invalidDocs) {
    assert.throws(
      () => parseDoc(candidate),
      (err) => {
        assert.match(err.message, expectedPattern);
        assertCleanChineseMessage(err.message, 'parseDoc rejection');
        return true;
      },
    );
  }

  assert.throws(
    () => parseConfig('dataset', { source: 'remote_database' }),
    (err) => {
      assertCleanChineseMessage(err.message, 'parseConfig dataset source');
      return /数据来源无效/.test(err.message);
    },
  );

  // Exceeding the 1 MB serialized byte ceiling must fail closed.
  const heavyNodes = Array.from({ length: 195 }, (_, idx) =>
    makeNode(`note-${idx}`, 'note', { text: '研'.repeat(2000) }, `备注${idx}`),
  );
  const heavyDoc = makeDoc(heavyNodes);
  assert.throws(
    () => serializeDoc(heavyDoc),
    (err) => {
      assertCleanChineseMessage(err.message, 'serializeDoc 1MB cap');
      return /1 MB/.test(err.message);
    },
  );
});

test('canvas execution engine enforces topological order, review approval gates, layout-invariant caching, and abort safety', async () => {
  const ds = makeNode('ds', 'dataset');
  const filt = makeNode('filt', 'filter', { column: '渠道', values: ['校园'] });
  const freq = makeNode('freq', 'frequency', { x: '渠道', question: '校园受访者构成' });
  const chart = makeNode('chart', 'chart', { title: '渠道分布图' });
  const alpha = makeNode('alpha', 'alpha', {
    columns: ['体验清晰', '操作方便', '遇到困难_反向'],
    reverse: ['遇到困难_反向'],
    min: 1,
    max: 5,
    construct: '服务易用性',
  });
  const review = makeNode('review', 'review');
  const report = makeNode('report', 'report');
  const join = makeNode('join', 'join');
  const concl = makeNode('concl', 'conclusion');

  const edges = [
    makeDataEdge('e1', ds, filt),
    makeDataEdge('e2', filt, freq),
    makeDataEdge('e3', freq, chart),
    makeDataEdge('e4', ds, alpha),
    makeDataEdge('e5', alpha, review),
    makeDataEdge('e6', review, report),
    makeDataEdge('e7', chart, join, 'chart', 'items'),
    makeDataEdge('e8', alpha, join, 'result', 'items'),
    makeDataEdge('e9', join, concl, 'bundle', 'evidence'),
  ];
  const workflow = makeDoc([concl, report, join, review, chart, alpha, freq, filt, ds], edges);
  const scope = runScope(workflow, null);

  // Verify every data edge points strictly forward in `scope`.
  const indexInScope = new Map(scope.map((nid, idx) => [nid, idx]));
  for (const e of edges) {
    assert.ok(
      indexInScope.get(e.source) < indexInScope.get(e.target),
      `topological violation: ${e.source} must precede ${e.target}`,
    );
  }

  const cache = new Map();
  const events = [];
  const firstStates = await runCanvas(workflow, scope, { workspace: demoDataset, files: new Map() }, {
    cache,
    onEvent: (ev) => events.push(ev),
  });

  // Event sequence numbers strictly increase by 1 and every `running` occurs after upstream `done`.
  assert.deepEqual(
    events.map((e) => e.seq),
    Array.from({ length: events.length }, (_, i) => i + 1),
  );
  const doneSeq = new Map(events.filter((e) => e.type === 'done').map((e) => [e.nodeId, e.seq]));
  const runningSeq = new Map(events.filter((e) => e.type === 'running').map((e) => [e.nodeId, e.seq]));
  for (const e of edges) {
    if (runningSeq.has(e.target)) {
      assert.ok(
        doneSeq.get(e.source) < runningSeq.get(e.target),
        `${e.target} started before upstream ${e.source} finished`,
      );
    }
  }

  // Unapproved review pauses in `waiting` and blocks `report`, while parallel `join -> concl` completes!
  assert.equal(firstStates.get('review').status, 'waiting');
  assertCleanChineseMessage(firstStates.get('review').message, 'review waiting');
  assert.equal(firstStates.get('report').status, 'blocked');
  assertCleanChineseMessage(firstStates.get('report').message, 'report blocked');
  assert.equal(firstStates.get('concl').status, 'done');
  assert.equal(firstStates.get('concl').output.type, 'facts');
  assert.ok(firstStates.get('concl').output.value.length >= 2);
  for (const fact of firstStates.get('concl').output.value) {
    assert.equal(fact.simulated, true);
    assertCleanChineseMessage(fact.text, 'conclusion fact');
  }

  // Approve review using `reviewKey`, move node positions & rename titles, then re-run: cache must hit!
  const requiredApproval = reviewKey(workflow, 'review', firstStates);
  assert.equal(typeof requiredApproval, 'string');
  assert.equal(requiredApproval.length, 14);

  const approvedDoc = {
    ...workflow,
    nodes: workflow.nodes.map((n) =>
      n.id === 'review'
        ? { ...n, position: { x: 520, y: 180 }, config: { ...n.config, approvedHash: requiredApproval, note: '复核通过' } }
        : { ...n, title: `${n.title}（改名不破缓存）`, position: { x: n.position.x + 100, y: n.position.y + 40 } },
    ),
  };

  const secondStates = await runCanvas(approvedDoc, runScope(approvedDoc, null), { workspace: demoDataset, files: new Map() }, {
    cache,
  });
  assert.equal(secondStates.get('review').status, 'done');
  assert.equal(secondStates.get('report').status, 'done');
  assert.equal(secondStates.get('report').output.type, 'report');
  assert.equal(secondStates.get('report').output.value.sections.length, 1);
  assert.equal(secondStates.get('freq').cached, true, 'unchanged computation must reuse cache across layout/title edits');
  assert.equal(secondStates.get('alpha').cached, true);
  assertCleanChineseMessage(secondStates.get('freq').message, 'cached status message');

  // File dataset hash mismatch must fail closed with a clear Chinese diagnostic.
  const fileNode = makeNode('fileDs', 'dataset', { source: 'file', fileName: 'tampered.csv', fileHash: '0'.repeat(64) });
  const fileDoc = makeDoc([fileNode]);
  const mismatchStates = await runCanvas(
    fileDoc,
    ['fileDs'],
    { workspace: null, files: new Map([['fileDs', demoDataset]]) },
  );
  assert.equal(mismatchStates.get('fileDs').status, 'failed');
  assert.match(mismatchStates.get('fileDs').message, /指纹不符/);
  assertCleanChineseMessage(mismatchStates.get('fileDs').message, 'file hash mismatch');

  // AbortSignal cancellation mid-run keeps finished nodes and marks remaining queued nodes idle.
  const abortController = new AbortController();
  const cancelledEvents = [];
  const abortStates = await runCanvas(
    approvedDoc,
    runScope(approvedDoc, null),
    { workspace: demoDataset, files: new Map() },
    {
      signal: abortController.signal,
      onEvent: (ev) => {
        cancelledEvents.push(ev);
        if (ev.nodeId === 'ds' && ev.type === 'done') {
          abortController.abort();
        }
      },
    },
  );
  assert.equal(abortStates.get('ds').status, 'done');
  assert.equal(abortStates.get('concl').status, 'idle');
  const cancelEv = cancelledEvents.find((e) => e.type === 'cancelled');
  assert.ok(cancelEv, 'must emit cancelled event on abort');
  assertCleanChineseMessage(cancelEv.message, 'abort cancelled message');

  assert.equal(hash53('deterministic-canvas-seed'), hash53('deterministic-canvas-seed'));
  assert.match(columnSummary(demoDataset), /行 × .* 列/);
  assert.throws(() => planFor(makeNode('bad-alpha', 'alpha', { columns: ['体验清晰', '操作方便'], reverse: ['渠道'], construct: '体验' }), demoTable), /反向题/);
});

test('canvas node catalog and all six flow templates build valid, acyclic, type-safe workflows', () => {
  assert.equal(CATEGORIES.length, 8);
  assert.equal(STAT_KINDS.length, 7);
  assert.ok(NODE_DEFS.length >= 25);
  assert.equal(isKind('group'), true);
  assert.equal(isKind('unknown-node-kind'), false);

  for (const def of [...NODE_DEFS, GROUP_DEF]) {
    assertCleanChineseMessage(def.title, `nodeDef(${def.kind}).title`);
    assertCleanChineseMessage(def.summary, `nodeDef(${def.kind}).summary`);
    if (def.boundary) {
      assertCleanChineseMessage(def.boundary, `nodeDef(${def.kind}).boundary`);
    }
    if (def.capability === 'reference') {
      assert.ok(def.section, `reference node ${def.kind} must declare target workbench section`);
      assert.equal(isRunnable(def.kind), false);
    }
    if (isStat(def.kind)) {
      assert.ok(def.boundary && def.boundary.length > 5, `stat node ${def.kind} must declare methodological boundary`);
    }
  }

  assert.equal(searchCatalog('   ').length, NODE_DEFS.length);
  assert.ok(searchCatalog('Cronbach').some((d) => d.kind === 'alpha'));
  assert.equal(FLOW_TEMPLATES.length, 6);

  let seq = 0;
  const nextId = (prefix) => `${prefix}-tpl-${++seq}`;
  for (const tpl of FLOW_TEMPLATES) {
    assertCleanChineseMessage(tpl.title, `template ${tpl.id} title`);
    assertCleanChineseMessage(tpl.description, `template ${tpl.id} description`);

    const built = buildTemplate(tpl.id, nextId, { x: 120, y: 80 });
    const extraBranchFilters = tpl.id.startsWith('plan-')
      ? built.nodes.filter((n) => n.kind === 'filter').length
      : 0;
    assert.equal(
      built.nodes.length,
      tpl.nodes + extraBranchFilters,
      `template ${tpl.id} node count must equal base steps plus synthesized branch filters`,
    );

    const parsed = parseDoc({
      schema: CANVAS_SCHEMA,
      title: tpl.title,
      palette: 'blue',
      nodes: built.nodes,
      edges: built.edges,
    });
    const { cyclic } = topoOrder(parsed);
    assert.deepEqual(cyclic, [], `template ${tpl.id} must be strictly acyclic`);

    for (const edge of parsed.edges) {
      const problem = connectionProblem(parsed, edge, edge.id);
      assert.equal(problem, null, `template ${tpl.id} edge ${edge.id} invalid: ${problem}`);
    }
    for (const n of parsed.nodes) {
      assert.ok(Number.isFinite(n.position.x) && Number.isFinite(n.position.y));
    }

    const relaid = autoLayout(parsed, { rankdir: 'LR' });
    assert.equal(relaid.size, parsed.nodes.length);
  }

  assert.throws(
    () => buildTemplate('non-existent-template', nextId, { x: 0, y: 0 }),
    (err) => {
      assertCleanChineseMessage(err.message, 'missing template');
      return /不存在/.test(err.message);
    },
  );
});

test('canvas scope keys, LOCAL_CANVAS_WORKSPACE, anonymous session rotation, and lifetime fences isolate accounts and workspaces', () => {
  assert.equal(LOCAL_CANVAS_WORKSPACE, 'local-workspace');
  assert.equal(ANONYMOUS_CANVAS_SESSION, 'evix.canvas.anonymous-session.v1');

  const idAccountA = { kind: 'account', id: 'user-alpha-0001' };
  const idAnonSameRaw = { kind: 'anonymous', id: 'user-alpha-0001' };
  const idAccountB = { kind: 'account', id: 'user-beta-0002' };

  assert.equal(sameCanvasIdentity(idAccountA, { kind: 'account', id: 'user-alpha-0001' }), true);
  assert.equal(sameCanvasIdentity(idAccountA, idAnonSameRaw), false, 'account and anonymous identities must never collide');
  assert.equal(sameCanvasIdentity(idAccountA, idAccountB), false);

  // Tuple encoding must prevent delimiter collisions even with adversarial colons/brackets/quotes.
  const scopeMatrix = [
    { identity: idAccountA, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: idAnonSameRaw, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: idAccountA, projectId: 'project-hosted-1' },
    { identity: idAccountB, projectId: 'project-hosted-1' },
    { identity: { kind: 'account', id: 'a","b' }, projectId: 'c' },
    { identity: { kind: 'account', id: 'a' }, projectId: 'b","c' },
    { identity: { kind: 'account', id: 'u:1' }, projectId: 'p:2' },
    { identity: { kind: 'account', id: 'u' }, projectId: '1:p:2' },
  ];
  const encodedKeys = scopeMatrix.map((s) => canvasScopeKey(s));
  assert.equal(new Set(encodedKeys).size, scopeMatrix.length, 'every distinct (kind, id, projectId) tuple must produce a unique storage key');

  for (const badScope of [
    null,
    undefined,
    { identity: { kind: 'invalid', id: 'abc' }, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: { kind: 'account', id: '   ' }, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: { kind: 'account', id: 'user\u0000null' }, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: { kind: 'account', id: 'user\nnewline' }, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: { kind: 'account', id: 'x'.repeat(161) }, projectId: LOCAL_CANVAS_WORKSPACE },
    { identity: idAccountA, projectId: '' },
  ]) {
    assert.throws(
      () => canvasScopeKey(badScope),
      (err) => {
        assertCleanChineseMessage(err.message, 'invalid canvasScopeKey');
        return /归属/.test(err.message);
      },
    );
  }

  // Anonymous guest session rotation & corrupt session-token rejection.
  const sessionStore = createMemoryStorage();
  sessionStore.setItem(ANONYMOUS_CANVAS_SESSION, 'short_bad_id!');
  const guest1 = anonymousCanvasIdentity(sessionStore, () => 'guest-token-00000001');
  assert.deepEqual(guest1, { kind: 'anonymous', id: 'guest-token-00000001' });
  assert.deepEqual(
    anonymousCanvasIdentity(sessionStore, () => 'should-not-regenerate-0002'),
    guest1,
  );
  clearAnonymousCanvasIdentity(sessionStore);
  const guest2 = anonymousCanvasIdentity(sessionStore, () => 'guest-token-00000002');
  assert.equal(sameCanvasIdentity(guest1, guest2), false);

  assert.throws(
    () => anonymousCanvasIdentity(createMemoryStorage(), () => 'bad!id'),
    (err) => {
      assertCleanChineseMessage(err.message, 'bad anonymous generator');
      return /匿名画布会话/.test(err.message);
    },
  );

  // Scoped storage isolation, lifetime fencing, and corrupt payload resilience.
  const localStore = createMemoryStorage();
  localStore.setItem('evix.canvas.v1', JSON.stringify(emptyDoc('无主旧版遗留画布')));

  let activeOwner = 'user-alpha-0001';
  const lifeA = canvasScopeLifetime(() => activeOwner === 'user-alpha-0001');
  const storeA = scopedCanvasStorage(
    { identity: idAccountA, projectId: LOCAL_CANVAS_WORKSPACE },
    localStore,
    lifeA.isCurrent,
  );
  const storeGuest = scopedCanvasStorage(
    { identity: guest1, projectId: LOCAL_CANVAS_WORKSPACE },
    localStore,
    () => true,
  );

  assert.equal(storeA.writeDocument(emptyDoc('账号甲私有画布')), true);
  assert.equal(storeA.writeViewport({ x: 120, y: -45, zoom: 1.25 }), true);
  assert.equal(storeGuest.readDocument().title, '研究画布', 'guest in LOCAL_CANVAS_WORKSPACE must never read account draft');
  assert.equal(storeGuest.readViewport(), undefined);

  // Switch active identity -> stale callback must fail closed without overwriting saved data.
  activeOwner = 'user-beta-0002';
  assert.equal(storeA.writeDocument(emptyDoc('切号后的晚到脏写')), false);
  assert.equal(storeA.writeViewport({ x: 0, y: 0, zoom: 0.5 }), false);

  activeOwner = 'user-alpha-0001';
  assert.equal(storeA.readDocument().title, '账号甲私有画布');
  lifeA.deactivate();
  assert.equal(storeA.writeDocument(emptyDoc('卸载后的脏写')), false);
  lifeA.activate();

  // Corrupt JSON or out-of-bounds viewports are rejected cleanly without throwing.
  localStore.setItem(storeGuest.documentKey, '{"schema":"research-canvas/v1","nodes":"corrupt"}');
  localStore.setItem(storeGuest.viewportKey, '{"x":0,"y":0,"zoom":99}');
  assert.deepEqual(storeGuest.readDocument(), emptyDoc());
  assert.equal(storeGuest.readViewport(), undefined);
  assert.equal(storeGuest.writeViewport({ x: 0, y: 0, zoom: 0.05 }), false);
});

test('canvas immutable operations and history preserve parent-first order, clear pasted review approvals, and cap history', () => {
  const grp = makeNode('g1', 'group', { width: 500, height: 320 }, '分析编组', { x: 100, y: 60 });
  const rev = makeNode('r1', 'review', { approvedHash: 'abcdef01234567', approvedAt: '2026-11-26T00:00:00Z' }, '复核点', { x: 20, y: 30 }, 'g1');
  const baseDoc = makeDoc([grp, rev]);

  const clip = cloneSelection(baseDoc, ['g1']);
  assert.equal(clip.nodes.length, 2);
  let pasteSeq = 0;
  const pasted = pasteSelection(baseDoc, clip, { x: 50, y: 40 }, (p) => `${p}-pasted-${++pasteSeq}`);
  const pastedReview = pasted.doc.nodes.find((n) => n.id !== 'r1' && n.kind === 'review');
  assert.ok(pastedReview);
  assert.equal(pastedReview.config.approvedHash, '', 'pasted review node must not inherit prior approval');
  assert.equal(pastedReview.config.approvedAt, '');

  // Deleting a group preserves unselected child at its absolute canvas coordinate.
  const afterGroupDelete = deleteSelection(baseDoc, ['g1']);
  assert.equal(afterGroupDelete.nodes.length, 1);
  assert.equal(afterGroupDelete.nodes[0].id, 'r1');
  assert.equal(afterGroupDelete.nodes[0].parent, null);
  assert.deepEqual(afterGroupDelete.nodes[0].position, { x: 120, y: 90 });

  // History deduplicates identical consecutive states, supports undo/redo, and caps at HISTORY_LIMIT.
  let hist = emptyHistory();
  const snap0 = snapshotOf(baseDoc);
  hist = record(hist, '初始状态', snap0);
  hist = record(hist, '重复状态不重复入栈', snap0);
  assert.equal(hist.past.length, 1);

  const moved = applyPositions(baseDoc, new Map([['g1', { x: 240, y: 160 }]]));
  assert.equal(positionsChanged(baseDoc, moved), true);
  const undone = undo(hist, snapshotOf(moved));
  assert.ok(undone);
  assert.deepEqual(undone.snap, snap0);
  const redone = redo(undone.history, undone.snap);
  assert.ok(redone);
  assert.deepEqual(redone.snap, snapshotOf(moved));

  for (let i = 0; i < HISTORY_LIMIT + 15; i += 1) {
    hist = record(hist, `步骤-${i}`, snapshotOf(applyPositions(baseDoc, new Map([['g1', { x: i, y: i }]]))));
  }
  assert.equal(hist.past.length, HISTORY_LIMIT);
  assert.match(newId('n'), /^n-[A-Za-z0-9_-]+$/u);
});

test('editor crash-recovery keys enforce 256-bit base64url alignment and reject corrupt or pasted payloads without echoing input', () => {
  assert.equal(EDITOR_RECOVERY_EVENT, 'evix-editor-identity-transition-v1');
  assert.equal(EDITOR_RECOVERY_CHANNEL, 'evix-editor-identity-transition-v1');

  const generated = new Set();
  for (let i = 0; i < 64; i += 1) {
    const key = createRecoveryKey();
    assert.equal(key.length, 48, 'evxr_ (5) + 43 base64url chars = 48 chars');
    assert.match(key, /^evxr_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u);
    assert.equal(parseRecoveryKey(key), key);
    generated.add(key);
  }
  assert.equal(generated.size, 64, '256-bit CSPRNG recovery keys must be collision-free');

  const secretCanaryDoc = '{"version":2,"title":"机密未发表调查报告草稿","secret":"canary-998877"}';
  const malformedPayloads = [
    null,
    undefined,
    42,
    {},
    '',
    'evxr_short',
    `evx_${'A'.repeat(43)}`,
    `evxr_${'A'.repeat(42)}`,
    `evxr_${'A'.repeat(44)}`,
    // Non-zero trailing padding bits in the 43rd base64url character (not in AEIMQUYcgkosw048):
    `evxr_${'A'.repeat(42)}B`,
    `evxr_${'A'.repeat(42)}Z`,
    `evxr_${'A'.repeat(42)}9`,
    // Standard base64 chars (+, /, =) or whitespace injection:
    `evxr_${'A'.repeat(41)}+A`,
    `evxr_${'A'.repeat(41)}/A`,
    ` evxr_${'A'.repeat(43)}`,
    `evxr_${'A'.repeat(43)}\n`,
    secretCanaryDoc,
    '<w:document><w:body>误粘贴的XML文档内容</w:body></w:document>',
  ];

  for (const bad of malformedPayloads) {
    assert.throws(
      () => parseRecoveryKey(bad),
      (err) => {
        assertCleanChineseMessage(err.message, 'parseRecoveryKey');
        if (typeof bad === 'string' && bad.trim().length > 5) {
          assert.equal(err.message.includes(bad), false, 'error message must never echo submitted secret/payload');
        }
        return /恢复密钥格式无效/.test(err.message);
      },
    );
  }
});

test('office-package structural screener accepts clean DOCX/PPTX exports and rejects traversal, XXE/DTD, macros, spoofing, and zip bombs', async () => {
  const editorContent = createEditorContent();
  for (const [kind, builder] of [
    ['docx', buildDocx],
    ['pptx', buildPptx],
  ]) {
    const blob = await builder(editorContent);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const digestBefore = createHash('sha256').update(bytes).digest('hex');
    const verdict = inspectOfficePackage(bytes, kind);
    assert.equal(verdict.kind, kind);
    assert.ok(verdict.entries >= 3);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digestBefore, 'screener must not mutate input bytes');
  }

  for (const kind of ['docx', 'pptx']) {
    assert.deepEqual(inspectOfficePackage(buildSyntheticZip(minimalOoxmlParts(kind)), kind), { kind, entries: 3 });
  }

  const adversarialArchives = [
    [() => inspectOfficePackage(new Uint8Array([1, 2, 3, 4]), 'docx'), /过短/],
    [() => inspectOfficePackage(buildSyntheticZip(minimalOoxmlParts('docx'), { prefix: Buffer.from('MZ') }), 'docx'), /前缀/],
    [() => inspectOfficePackage(buildSyntheticZip(minimalOoxmlParts('docx'), { trailer: Buffer.from('extra') }), 'docx'), /尾随/],
    [() => inspectOfficePackage(buildSyntheticZip(minimalOoxmlParts('pptx')), 'docx'), /不是 DOCX/],
    [() => inspectOfficePackage(buildSyntheticZip(minimalOoxmlParts('docx')), 'pptx'), /不是 PPTX/],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip([...minimalOoxmlParts('docx'), { name: '../escape.xml', body: '<x/>' }]),
          'docx',
        ),
      /路径|部件/,
    ],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip([
            ...minimalOoxmlParts('docx'),
            { name: 'word/vbaProject.bin', body: 'macro' },
          ]),
          'docx',
        ),
      /缺少内容类型|宏/,
    ],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip(
            minimalOoxmlParts('docx', {
              'word/document.xml': '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document/>',
            }),
          ),
          'docx',
        ),
      /DTD|实体/,
    ],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip(
            minimalOoxmlParts('docx', {
              'word/document.xml': `<w:document xmlns:w="${OOXML_NS.w}"><w:body>\u0000</w:body></w:document>`,
            }),
          ),
          'docx',
        ),
      /控制字符/,
    ],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip(
            minimalOoxmlParts('docx', {
              '_rels/.rels':
                `<Relationships xmlns="${OOXML_NS.rel}">` +
                `<Relationship Id="rId1" Type="${OOXML_NS.office}" Target="https://evil.example/doc.xml" TargetMode="External"/>` +
                '</Relationships>',
            }),
          ),
          'docx',
        ),
      /内部主文档/,
    ],
    [
      () =>
        inspectOfficePackage(
          buildSyntheticZip([
            ...minimalOoxmlParts('docx'),
            { name: 'word/bomb.xml', body: 'x', size: OFFICE_PACKAGE_LIMITS.entry + 1 },
          ]),
          'docx',
        ),
      /32 MiB/,
    ],
    [
      () => inspectOfficePackage(minimalOoxmlParts('docx')[0].body, 'xlsx'),
      /仅支持 DOCX 或 PPTX/,
    ],
  ];

  for (const [invoke, pattern] of adversarialArchives) {
    assert.throws(
      invoke,
      (err) => {
        assert.match(err.message, /Office 文件结构检查未通过/);
        assert.match(err.message, pattern);
        assertCleanChineseMessage(err.message, 'inspectOfficePackage');
        return true;
      },
    );
  }
});

test('TypeScript AST and runtime user-facing strings across canvas, editor-recovery, and office-package contain zero banned brackets, raw hex colors, or tech jargon', () => {
  const guardedModules = [
    'lib/canvas/graph.ts',
    'lib/canvas/execute.ts',
    'lib/canvas/catalog.ts',
    'lib/canvas/templates.ts',
    'lib/canvas/scope.ts',
    'lib/canvas/storage.ts',
    'lib/canvas/operations.ts',
    'lib/canvas/history.ts',
    'lib/canvas/layout.ts',
    'lib/editor-recovery.ts',
    'lib/office-package.ts',
  ];

  let scannedLiterals = 0;
  for (const relPath of guardedModules) {
    const absPath = path.join(FRONTEND_ROOT, relPath);
    const source = fs.readFileSync(absPath, 'utf8');
    const sf = ts.createSourceFile(relPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

    const visit = (node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        scannedLiterals += 1;
        const val = node.text;
        assert.doesNotMatch(val, BANNED_BRACKET_RE, `${relPath} contains banned CJK bracket in literal: ${val}`);
        assert.doesNotMatch(val, RAW_HEX_COLOR_RE, `${relPath} contains raw #RRGGBB color literal: ${val}`);
        assert.doesNotMatch(val, INTERNAL_JARGON_RE, `${relPath} leaks internal tech jargon in literal: ${val}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.ok(scannedLiterals >= 250, `expected >= 250 AST string literals scanned, got ${scannedLiterals}`);

  // Runtime exported tables sanity check:
  for (const label of Object.values(TYPE_LABELS)) {
    assertCleanChineseMessage(label, 'TYPE_LABELS');
  }
  for (const roleList of Object.values(STAT_ROLES)) {
    for (const role of roleList) {
      assertCleanChineseMessage(role, 'STAT_ROLES');
    }
  }
});
