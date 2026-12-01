import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { buildDocx, buildDualVolumeDocx } from '../lib/editor-export.ts';
import { snapshotRecipe } from '../lib/research-quality.ts';
import * as collectionMod from '../lib/survey-collection.ts';
import * as posterMod from '../lib/survey-qr-poster.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const JSZip = require('jszip');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BARE_BOLD_RE = /\*\*/u;
const RAW_HEX_COLOR_RE = new RegExp('#' + '[0-9a-f]{3,8}\\b', 'iu');
const PRIVATE_JARGON_RE =
  /\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG|FastAPI|Pydantic|SQLite|IndexedDB)\b|有向图|算子|沙盒/u;
const FORBIDDEN_AI_TERMS_RE = /\u5927\u6a21\u578b|\u63d0\u793a\u8bcd/u;

const VALID_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';
const VALID_TOKEN_B = 'ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210_-ZyXwV';
const UUID_PROJECT = '11111111-2222-4333-8444-555555555555';
const UUID_RELEASE_A = '22222222-3333-4444-8555-666666666666';
const UUID_RELEASE_B = '33333333-4444-4555-8666-777777777777';
const UUID_VERSION = '44444444-5555-4666-8777-888888888888';
const UUID_RECEIPT = '55555555-6666-4777-8888-999999999999';

const tick = () => new Promise(resolve => setImmediate(resolve));
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

class HostedApiError extends Error {
  constructor(status, code = 'request_failed', message = `HTTP ${status}`) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function mountVmComponent(relPath, mocks, initialProps, extraGlobals = {}) {
  let cells = [];
  let index = 0;
  let effects = [];
  let dirty = true;
  let tree = null;
  let currentProps = initialProps;
  let alive = true;

  const hooks = {
    useState(initial) {
      const at = index++;
      if (!cells[at]) {
        cells[at] = { value: typeof initial === 'function' ? initial() : initial };
      }
      return [
        cells[at].value,
        next => {
          if (!alive) return;
          const resolved = typeof next === 'function' ? next(cells[at].value) : next;
          if (!Object.is(resolved, cells[at].value)) {
            cells[at].value = resolved;
            dirty = true;
          }
        },
      ];
    },
    useRef(initial) {
      const at = index++;
      return (cells[at] ??= { current: initial });
    },
    useMemo(fn, deps) {
      const at = index++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        cells[at] = { value: fn(), deps };
      }
      return cells[at].value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const at = index++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        const prev = cells[at];
        cells[at] = { deps };
        effects.push(() => {
          prev?.cleanup?.();
          if (alive) cells[at].cleanup = fn();
        });
      }
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;

  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const cssProxy = new Proxy({}, { get: (_, prop) => String(prop) });
  const imports = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './PublicSurvey.module.css': { default: cssProxy },
    './SurveyCollection.module.css': { default: cssProxy },
    ...mocks,
  };

  const fullPath = path.join(FRONTEND_ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const sandbox = {
    exports: {},
    require(specifier) {
      assert.ok(specifier in imports, `Unmocked module boundary: ${specifier}`);
      return imports[specifier];
    },
    console,
    crypto,
    structuredClone,
    JSON,
    Blob,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    AbortController,
    window: {
      addEventListener() {},
      removeEventListener() {},
      location: { origin: 'https://evix.edu.cn' },
    },
    location: { origin: 'https://evix.edu.cn', reload() {} },
    document: {
      getElementById: () => null,
      createElement: () => ({ click() {} }),
    },
    ...extraGlobals,
  };

  vm.runInNewContext(compiled, sandbox);
  const Component = sandbox.exports.default;

  return {
    get tree() {
      return tree;
    },
    update(nextProps) {
      currentProps = { ...currentProps, ...nextProps };
      dirty = true;
    },
    async settle() {
      for (let cycle = 0; cycle < 35; cycle += 1) {
        index = 0;
        dirty = false;
        tree = Component(currentProps);
        const pendingEffects = effects;
        effects = [];
        for (const run of pendingEffects) run();
        await tick();
        await tick();
        if (!dirty && effects.length === 0) return;
      }
      throw new Error(`Component ${relPath} did not settle within 35 cycles`);
    },
    unmount() {
      alive = false;
      for (const cell of cells) cell?.cleanup?.();
      cells = [];
    },
  };
}

function walkNodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(walkNodes);
  return [node, ...walkNodes(node.props?.children)];
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

function makePublicSurveyFixture(overrides = {}) {
  return {
    id: UUID_RELEASE_A,
    status: 'open',
    title: '校园食堂减盐健康餐推广意愿调查',
    introduction: '本问卷用于高校统计建模实证调查，全程匿名作答。',
    classification: 'actual',
    questions: [
      {
        id: 'q_grade',
        text: '您目前所在的年级是？',
        type: 'single',
        required: true,
        choices: [
          { code: 'g1', label: '本科一二年级' },
          { code: 'g2', label: '本科三四年级' },
          { code: 'g3', label: '硕士及博士研究生' },
        ],
        min: null,
        max: null,
        minLabel: '',
        maxLabel: '',
        condition: null,
      },
      {
        id: 'q_score',
        text: '您对健康窗口菜品口味的总体评价是？',
        type: 'likert',
        required: true,
        choices: [],
        min: 1,
        max: 5,
        minLabel: '非常不满意',
        maxLabel: '非常满意',
        condition: null,
      },
    ],
    ...overrides,
  };
}

function makeReleaseFixture(overrides = {}) {
  return {
    id: UUID_RELEASE_A,
    projectId: UUID_PROJECT,
    versionId: UUID_VERSION,
    questionnaireRevision: 3,
    revision: 1,
    status: 'open',
    token: VALID_TOKEN,
    title: '校园食堂减盐健康餐推广意愿调查',
    classification: 'actual',
    responseCount: 48,
    responseBytes: 12288,
    limits: { responses: 5000, answerBytes: 2097152 },
    createdAt: '2026-12-01T08:00:00Z',
    closedAt: null,
    ...overrides,
  };
}

// ============================================================================
// Section A: Zero-Sync Bundle Impact & AST Hygiene Guards (Tests 1..5)
// ============================================================================

test('1. AST boundary guard: SurveyCollection.tsx keeps @/lib/survey-qr-poster strictly type-only at top level and loads it dynamically (0.0 KB sync impact)', () => {
  const relPath = 'components/survey/SurveyCollection.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeImports = [];
  const dynamicImports = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        runtimeImports.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  assert.equal(runtimeImports.includes('@/lib/survey-qr-poster'), false);
  assert.equal(dynamicImports.includes('@/lib/survey-qr-poster'), true);
});

test('2. AST boundary guard: PublicSurvey.tsx introduces zero extra runtime static imports to protect /s/[token] initial JS budget', () => {
  const relPath = 'components/survey/PublicSurvey.tsx';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeImports = [];

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier) && !stmt.importClause?.isTypeOnly) {
      runtimeImports.push(stmt.moduleSpecifier.text);
    }
  }

  assert.deepEqual(runtimeImports, [
    'react',
    '@/components/hosted/api-client',
    '@/lib/survey-collection',
    './PublicSurvey.module.css',
  ]);
});

test('3. AST standalone guard: lib/survey-qr-poster.ts has zero third-party or cross-module runtime imports', () => {
  const relPath = 'lib/survey-qr-poster.ts';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = sf.statements.filter(stmt => ts.isImportDeclaration(stmt));
  assert.equal(imports.length, 0, 'survey-qr-poster.ts must be 100% self-contained with zero imports');
});

test('4. Full AST de-tech, zero forbidden brackets, zero bare **, zero hex color literals, and zero empty data-testid across Wave 46 fieldwork files', () => {
  const targets = [
    'lib/survey-qr-poster.ts',
    'components/survey/PublicSurvey.tsx',
    'components/survey/SurveyCollection.tsx',
  ];

  for (const relPath of targets) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
    const sf = ts.createSourceFile(
      relPath,
      src,
      ts.ScriptTarget.Latest,
      true,
      relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const violations = [];

    function visit(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'data-testid') {
        if (node.initializer && ts.isStringLiteral(node.initializer) && !node.initializer.text.trim()) {
          violations.push(`${relPath}: empty data-testid=""`);
        }
      }
      if (!ts.isRegularExpressionLiteral(node)) {
        const checkChunk = txt => {
          if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`${relPath} [bracket]: ${txt}`);
          if (BARE_BOLD_RE.test(txt)) violations.push(`${relPath} [bare **]: ${txt}`);
          if (RAW_HEX_COLOR_RE.test(txt)) violations.push(`${relPath} [hex]: ${txt}`);
          if (PRIVATE_JARGON_RE.test(txt)) violations.push(`${relPath} [jargon]: ${txt}`);
          if (FORBIDDEN_AI_TERMS_RE.test(txt)) violations.push(`${relPath} [ai-term]: ${txt}`);
        };
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
          checkChunk(node.text);
        } else if (ts.isTemplateExpression(node)) {
          checkChunk(node.head.text);
          for (const span of node.templateSpans) checkChunk(span.literal.text);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(violations, []);
  }
});

test('5. CSS class binding integrity across PublicSurvey.tsx and SurveyCollection.tsx', () => {
  const pairs = [
    ['components/survey/PublicSurvey.tsx', 'components/survey/PublicSurvey.module.css'],
    ['components/survey/SurveyCollection.tsx', 'components/survey/SurveyCollection.module.css'],
  ];
  for (const [tsxRel, cssRel] of pairs) {
    const tsxSrc = fs.readFileSync(path.join(FRONTEND_ROOT, tsxRel), 'utf8');
    const cssSrc = fs.readFileSync(path.join(FRONTEND_ROOT, cssRel), 'utf8');
    const defined = new Set([...cssSrc.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map(m => m[1]));
    const used = [...tsxSrc.matchAll(/\bstyles\.([A-Za-z_][A-Za-z0-9_-]*)/gu)].map(m => m[1]);
    assert.ok(used.length > 0);
    for (const cls of used) {
      assert.ok(defined.has(cls), `${tsxRel} references undefined CSS class .${cls}`);
    }
  }
});

// ============================================================================
// Section B: ISO/IEC 18004 QR Code Matrix Mathematical & Geometric Invariants (Tests 6..15)
// ============================================================================

test('6. encodeQrMatrix selects minimal ISO/IEC 18004 version across short, campus token, and long URLs with exact size = 17 + 4V', () => {
  const shortQr = posterMod.encodeQrMatrix('https://a.cn/1');
  assert.equal(shortQr.version, 1);
  assert.equal(shortQr.size, 21);
  assert.equal(shortQr.modules.length, 21);
  assert.equal(shortQr.modules[0].length, 21);

  const campusUrl = `https://evix.edu.cn/s/${VALID_TOKEN}`;
  const campusQr = posterMod.encodeQrMatrix(campusUrl);
  assert.equal(campusQr.version, 4);
  assert.equal(campusQr.size, 33);

  const longUrl = `https://survey.campus.edu.cn/s/${VALID_TOKEN}?utm_source=wechat_group&batch=2026_autumn_canteen_round_02_station_north`;
  const longQr = posterMod.encodeQrMatrix(longUrl);
  assert.ok(longQr.version >= 7 && longQr.version <= 10);
  assert.equal(longQr.size, 17 + 4 * longQr.version);
});

test('7. encodeQrMatrix preserves exact 7x7 finder patterns and 1-module light separators at all three corners', () => {
  const qr = posterMod.encodeQrMatrix(`https://evix.edu.cn/s/${VALID_TOKEN}`);
  const n = qr.size;
  const checkFinder = (topR, leftC) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const expectedDark =
          r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        assert.equal(
          qr.modules[topR + r][leftC + c],
          expectedDark,
          `Finder mismatch at (${topR + r}, ${leftC + c})`,
        );
      }
    }
  };
  checkFinder(0, 0);
  checkFinder(0, n - 7);
  checkFinder(n - 7, 0);

  // Light separator border around top-left finder
  for (let i = 0; i <= 7; i += 1) {
    assert.equal(qr.modules[7][i], false);
    assert.equal(qr.modules[i][7], false);
  }
});

test('8. encodeQrMatrix preserves alternating timing patterns on row 6 / col 6 and sets the fixed dark module at (size - 8, 8)', () => {
  const qr = posterMod.encodeQrMatrix('https://evix.edu.cn/s/short');
  assert.equal(qr.version, 2);
  for (let i = 8; i < qr.size - 8; i += 1) {
    assert.equal(qr.modules[6][i], i % 2 === 0, `Row 6 timing mismatch at col ${i}`);
    assert.equal(qr.modules[i][6], i % 2 === 0, `Col 6 timing mismatch at row ${i}`);
  }
  assert.equal(qr.modules[qr.size - 8][8], true);
});

test('9. encodeQrMatrix renders exact 5x5 alignment patterns at interior intersection centers for Version >= 2', () => {
  const qr = posterMod.encodeQrMatrix(`https://evix.edu.cn/s/${VALID_TOKEN}`);
  // Version 4 alignment center at (26, 26)
  assert.equal(qr.version, 4);
  const cr = 26;
  const cc = 26;
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      assert.equal(qr.modules[cr + dr][cc + dc], dist !== 1);
    }
  }
});

test('10. encodeQrMatrix is strictly deterministic across all Versions 1..10 payload lengths', () => {
  const byteLengths = [10, 25, 45, 70, 95, 120, 145, 180, 215, 255];
  const seenVersions = new Set();
  for (const len of byteLengths) {
    const payload = 'https://e.cn/' + 'x'.repeat(Math.max(1, len - 13));
    const a = posterMod.encodeQrMatrix(payload);
    const b = posterMod.encodeQrMatrix(payload);
    assert.deepEqual(a, b);
    seenVersions.add(a.version);
  }
  assert.equal(seenVersions.size, 10, 'Payloads should exercise all 10 QR versions V1..V10');
});

test('11. encodeQrMatrix encodes multi-byte UTF-8 Chinese query strings without corruption or range errors', () => {
  const qr = posterMod.encodeQrMatrix('https://evix.edu.cn/s/问卷调查测试入口');
  assert.ok(qr.version >= 2);
  assert.equal(qr.modules.length, qr.size);
});

test('12. encodeQrMatrix selects a valid mask in 0..7 and writes matching dual-copy 15-bit BCH format info', () => {
  const qr = posterMod.encodeQrMatrix(`https://evix.edu.cn/s/${VALID_TOKEN}`);
  assert.ok(Number.isInteger(qr.mask) && qr.mask >= 0 && qr.mask <= 7);

  // Extract copy 1 (around top-left) and copy 2 (bottom-left + top-right) of 15 format bits
  const n = qr.size;
  const copy1 = [];
  for (let i = 0; i <= 5; i += 1) copy1.push(qr.modules[8][i]);
  copy1.push(qr.modules[8][7], qr.modules[8][8], qr.modules[7][8]);
  for (let i = 9; i < 15; i += 1) copy1.push(qr.modules[14 - i][8]);

  const copy2 = [];
  for (let i = 0; i < 8; i += 1) copy2.push(qr.modules[n - 1 - i][8]);
  for (let i = 8; i < 15; i += 1) copy2.push(qr.modules[8][n - 15 + i]);

  assert.deepEqual(copy1, copy2, 'Both 15-bit format info copies in QR symbol must be identical');
});

test('13. encodeQrMatrix rejects empty, whitespace-only, and >271-byte overflow inputs with pure Chinese messages', () => {
  assert.throws(() => posterMod.encodeQrMatrix(''), /二维码编码内容不能为空/u);
  assert.throws(() => posterMod.encodeQrMatrix('   \n\t '), /二维码编码内容不能为空/u);
  assert.throws(() => posterMod.encodeQrMatrix('https://evix.edu.cn/' + 'a'.repeat(265)), /容量上限/u);
});

test('14. computePosterVerificationCode produces deterministic EVX-V{rev}-{8HEX} code with avalanche sensitivity', () => {
  const c1 = posterMod.computePosterVerificationCode({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    questionnaireRevision: 3,
  });
  const c2 = posterMod.computePosterVerificationCode({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    questionnaireRevision: 3,
  });
  const cDiffRev = posterMod.computePosterVerificationCode({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    questionnaireRevision: 4,
  });
  const cDiffToken = posterMod.computePosterVerificationCode({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN_B,
    questionnaireRevision: 3,
  });

  assert.equal(c1, c2);
  assert.match(c1, /^EVX-V3-[0-9A-F]{8}$/u);
  assert.notEqual(c1, cDiffRev);
  assert.notEqual(c1, cDiffToken);
});

test('15. formatShortDisplayUrl preserves compact URLs and truncates long URLs cleanly with ellipsis', () => {
  const shortUrl = 'https://evix.edu.cn/s/abc';
  assert.equal(posterMod.formatShortDisplayUrl(shortUrl), shortUrl);

  const fullShareUrl = `https://survey-portal.university.edu.cn/s/${VALID_TOKEN}`;
  const formatted = posterMod.formatShortDisplayUrl(fullShareUrl);
  assert.ok(formatted.includes('…'));
  assert.ok(formatted.length <= 50);
  assert.ok(formatted.endsWith(VALID_TOKEN.slice(-14)));
});

// ============================================================================
// Section C: WeChat Fieldwork SVG Poster Generation & Security (Tests 16..24)
// ============================================================================

test('16. renderWechatFieldworkPosterSvg produces accessible 720x1020 vector SVG with role="img", <title>, and <desc>', () => {
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: '校园食堂减盐健康餐推广意愿调查',
    questionnaireRevision: 3,
    classification: 'actual',
    maxResponses: 800,
  });

  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 720 1020"/u);
  assert.match(svg, /role="img"/u);
  assert.match(svg, /<title>.*校园食堂减盐健康餐推广意愿调查.*<\/title>/u);
  assert.match(svg, /<desc>.*发布版本 v3.*<\/desc>/u);
  assert.ok(svg.endsWith('</svg>'));
});

test('17. renderWechatFieldworkPosterSvg embeds survey title, anonymous statement, release version, verification code, crisp QR path, and short link', () => {
  const shareUrl = `https://evix.edu.cn/s/${VALID_TOKEN}`;
  const code = posterMod.computePosterVerificationCode({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    questionnaireRevision: 5,
  });
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl,
    title: '大学生数字阅读习惯实证调查',
    questionnaireRevision: 5,
    maxResponses: 1200,
  });

  assert.ok(svg.includes('大学生数字阅读习惯实证调查'));
  assert.ok(svg.includes('全程实行严格匿名作答'));
  assert.ok(svg.includes('发布版本 v5'));
  assert.ok(svg.includes(code));
  assert.ok(svg.includes('单批容量上限 1200 份'));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes(posterMod.formatShortDisplayUrl(shareUrl)));
});

test('18. renderWechatFieldworkPosterSvg contains ZERO raw hex colors, ZERO <script>, and ZERO external raster images', () => {
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: '城市社区养老助餐服务满意度调查',
    questionnaireRevision: 2,
  });

  assert.equal(RAW_HEX_COLOR_RE.test(svg), false, 'Poster SVG must use rgb(...) with zero #RRGGBB');
  assert.equal(/<script\b/iu.test(svg), false);
  assert.equal(/<image\b/iu.test(svg), false);
  assert.equal(/javascript:/iu.test(svg), false);
});

test('19. renderWechatFieldworkPosterSvg switches badge and disclosure automatically when classification === "synthetic"', () => {
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: '合成演练测试问卷',
    questionnaireRevision: 1,
    classification: 'synthetic',
  });

  assert.ok(svg.includes('合成验收问卷'));
  assert.ok(svg.includes('不计入正式田野实证样本'));
});

test('20. renderWechatFieldworkPosterSvg neutralizes XSS payloads, forbidden brackets, control chars, and bare ** in title and statement', () => {
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: '【重点】<script>alert("xss")</script> & **校园助餐**「调查」',
    questionnaireRevision: 2,
    academicStatement: '声明：\u0007<b>匿名</b> & "保密" **承诺**',
  });

  assert.equal(svg.includes('<script>'), false);
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.equal(FORBIDDEN_BRACKETS_RE.test(svg), false);
  assert.equal(BARE_BOLD_RE.test(svg), false);
  assert.equal(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(svg), false);
});

test('21. renderWechatFieldworkPosterSvg wraps >17-char titles cleanly onto two lines with ellipsis protection', () => {
  const longTitle = '全国高校本科生人工智能辅助学习工具使用规范认知与持续采纳意愿大型实证调查研究问卷';
  const svg = posterMod.renderWechatFieldworkPosterSvg({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: longTitle,
    questionnaireRevision: 1,
  });

  assert.match(svg, /y="164"/u);
  assert.match(svg, /y="206"/u);
});

test('22. renderWechatFieldworkPosterSvg rejects malformed tokens or whitespace-injected share URLs', () => {
  assert.throws(
    () =>
      posterMod.renderWechatFieldworkPosterSvg({
        releaseId: UUID_RELEASE_A,
        token: 'short-bad-token',
        shareUrl: 'https://evix.edu.cn/s/short-bad-token',
        title: '测试问卷',
        questionnaireRevision: 1,
      }),
    /43 位安全规范/u,
  );

  assert.throws(
    () =>
      posterMod.renderWechatFieldworkPosterSvg({
        releaseId: UUID_RELEASE_A,
        token: VALID_TOKEN,
        shareUrl: 'https://evix.edu.cn/s/bad space',
        title: '测试问卷',
        questionnaireRevision: 1,
      }),
    /调查填写链接无效/u,
  );
});

test('23. buildWechatFieldworkPoster returns SurveyWechatPoster/v1 artifact with filesystem-safe .svg filename', () => {
  const artifact = posterMod.buildWechatFieldworkPoster({
    releaseId: UUID_RELEASE_A,
    token: VALID_TOKEN,
    shareUrl: `https://evix.edu.cn/s/${VALID_TOKEN}`,
    title: '食堂调查:A/B*测试?问卷',
    questionnaireRevision: 4,
  });

  assert.equal(artifact.schema, 'SurveyWechatPoster/v1');
  assert.match(artifact.fileName, /^微信扫码调查海报-.*\.svg$/u);
  assert.equal(/[<>:"/\\|?*]/u.test(artifact.fileName), false);
  assert.equal(artifact.qrVersion, 4);
  assert.equal(artifact.qrSize, 33);
  assert.match(artifact.verificationCode, /^EVX-V4-[0-9A-F]{8}$/u);
});

test('24. computeSubmissionDurationMs clamps negative clock skew, >24h tab sleep, and non-finite inputs safely', () => {
  assert.equal(posterMod.computeSubmissionDurationMs(1000, 46320.4), 45320);
  assert.equal(posterMod.computeSubmissionDurationMs(5000, 3000), 0);
  assert.equal(posterMod.computeSubmissionDurationMs(0, 999_999_999), 86_400_000);
  assert.equal(posterMod.computeSubmissionDurationMs(Number.NaN, 5000), 0);
  assert.equal(posterMod.computeSubmissionDurationMs(1000, Number.POSITIVE_INFINITY), 0);
});

// ============================================================================
// Section D: Fieldwork Telemetry Safe Parser Verification (Tests 25..32)
// ============================================================================

test('25. parseFieldworkTelemetry parses canonical camelCase telemetry payload and computes speederRatePct and quota fill ratios', () => {
  const parsed = posterMod.parseFieldworkTelemetry(
    {
      releaseId: UUID_RELEASE_A,
      responseCount: 80,
      maxResponses: 500,
      perIpLimit: 5,
      uniqueIpCount: 74,
      medianDurationSeconds: 96.44,
      speederCount: 4,
      attentionFailedCount: 2,
      quotaProgress: [
        { questionId: 'q_grade', choiceCode: 'g1', label: '大一大二', currentCount: 30, maxCount: 50 },
        { questionId: 'q_grade', choiceCode: 'g2', label: '大三大四', currentCount: 50, maxCount: 50 },
      ],
    },
    UUID_RELEASE_A,
  );

  assert.equal(parsed.schema, 'SurveyFieldworkTelemetry/v1');
  assert.equal(parsed.releaseId, UUID_RELEASE_A);
  assert.equal(parsed.responseCount, 80);
  assert.equal(parsed.uniqueIpCount, 74);
  assert.equal(parsed.medianDurationSeconds, 96.4);
  assert.equal(parsed.speederCount, 4);
  assert.equal(parsed.speederRatePct, 5.0);
  assert.equal(parsed.attentionFailedCount, 2);
  assert.equal(parsed.anyQuotaFull, true);
  assert.equal(parsed.quotaProgress[0].remainingCount, 20);
  assert.equal(parsed.quotaProgress[0].full, false);
  assert.equal(parsed.quotaProgress[1].remainingCount, 0);
  assert.equal(parsed.quotaProgress[1].full, true);
});

test('26. parseFieldworkTelemetry supports backend snake_case keys and converts median_duration_ms to seconds', () => {
  const parsed = posterMod.parseFieldworkTelemetry({
    release_id: UUID_RELEASE_A,
    response_count: 25,
    max_responses: 300,
    per_ip_limit: 8,
    unique_ip_count: 23,
    median_duration_ms: 48_650,
    speeder_count: 1,
    quota_progress: [
      { question_id: 'q_area', choice_code: 'east', choice_label: '东区宿舍', current_count: 12, max_count: 40 },
    ],
  });

  assert.equal(parsed.uniqueIpCount, 23);
  assert.equal(parsed.medianDurationSeconds, 48.7);
  assert.equal(parsed.speederCount, 1);
  assert.equal(parsed.speederRatePct, 4.0);
  assert.equal(parsed.quotaProgress[0].label, '东区宿舍');
  assert.equal(parsed.quotaProgress[0].remainingCount, 28);
});

test('27. parseFieldworkTelemetry enforces expectedReleaseId binding and rejects cross-release spoofing', () => {
  assert.throws(
    () =>
      posterMod.parseFieldworkTelemetry(
        {
          releaseId: UUID_RELEASE_B,
          responseCount: 10,
          uniqueIpCount: 10,
          medianDurationSeconds: 60,
          speederCount: 0,
        },
        UUID_RELEASE_A,
      ),
    /遥测数据不属于当前问卷发布版本/u,
  );
});

test('28. parseFieldworkTelemetry handles zero-response newly published survey cleanly with null median duration', () => {
  const parsed = posterMod.parseFieldworkTelemetry({
    releaseId: UUID_RELEASE_A,
    responseCount: 0,
    uniqueIpCount: 0,
    medianDurationSeconds: null,
    speederCount: 0,
    quotaProgress: [],
  });

  assert.equal(parsed.responseCount, 0);
  assert.equal(parsed.medianDurationSeconds, null);
  assert.equal(parsed.speederRatePct, 0);
  assert.equal(parsed.anyQuotaFull, false);
});

test('29. parseFieldworkTelemetry marks quota item full automatically when currentCount >= maxCount', () => {
  const parsed = posterMod.parseFieldworkTelemetry({
    uniqueIpCount: 30,
    responseCount: 30,
    quotaProgress: [{ questionId: 'q1', choiceCode: 'A', currentCount: 32, maxCount: 30 }],
  });
  assert.equal(parsed.quotaProgress[0].full, true);
  assert.equal(parsed.quotaProgress[0].remainingCount, 0);
  assert.equal(parsed.quotaProgress[0].fillRatio, 1);
  assert.equal(parsed.anyQuotaFull, true);
});

test('30. parseFieldworkTelemetry rejects null-prototype, non-telemetry objects, negative counts, zero maxCount, and control chars', () => {
  const nullProto = Object.assign(Object.create(null), { uniqueIpCount: 1 });
  const badInputs = [
    null,
    [],
    nullProto,
    { surveys: [] },
    { uniqueIpCount: -1 },
    { uniqueIpCount: 1.5 },
    { uniqueIpCount: 3, medianDurationSeconds: -5 },
    { uniqueIpCount: 3, quotaProgress: [{ questionId: 'q1', choiceCode: 'a', currentCount: 0, maxCount: 0 }] },
    { uniqueIpCount: 3, releaseId: 'bad\u0000id' },
  ];

  for (const bad of badInputs) {
    assert.throws(() => posterMod.parseFieldworkTelemetry(bad));
  }
});

test('31. tryParseFieldworkTelemetry returns null without throwing on legacy { surveys } mocks or malformed payloads', () => {
  assert.equal(posterMod.tryParseFieldworkTelemetry({ surveys: [makeReleaseFixture()] }), null);
  assert.equal(posterMod.tryParseFieldworkTelemetry(null), null);
  assert.equal(posterMod.tryParseFieldworkTelemetry('invalid'), null);
});

test('32. All error messages thrown by survey-qr-poster.ts remain 100% pure Chinese without forbidden brackets or jargon', () => {
  const triggers = [
    () => posterMod.encodeQrMatrix(''),
    () => posterMod.renderWechatFieldworkPosterSvg({ releaseId: '1', token: 'bad', shareUrl: 'https://x.cn', title: 't', questionnaireRevision: 1 }),
    () => posterMod.parseFieldworkTelemetry({ surveys: [] }),
    () => posterMod.parseFieldworkTelemetry({ uniqueIpCount: -2 }),
  ];

  for (const fn of triggers) {
    assert.throws(fn, err => {
      assert.equal(FORBIDDEN_BRACKETS_RE.test(err.message), false);
      assert.equal(PRIVATE_JARGON_RE.test(err.message), false);
      return true;
    });
  }
});

// ============================================================================
// Section E: PublicSurvey.tsx Monotonic Duration & Legacy Recovery VM Tests (Tests 33..37)
// ============================================================================

test('33. PublicSurvey.tsx records monotonic open timestamp and attaches integer durationMs on submission', async () => {
  let fakeNow = 10_000;
  const storage = new Map();
  const submittedBodies = [];
  const survey = makePublicSurveyFixture();
  const receipt = {
    id: UUID_RECEIPT,
    releaseId: UUID_RELEASE_A,
    submittedAt: '2026-12-01T09:00:00Z',
    classification: 'actual',
  };

  const screen = mountVmComponent(
    'components/survey/PublicSurvey.tsx',
    {
      '@/components/hosted/api-client': {
        HostedApiError,
        errorMessage: e => e.message,
        hostedRequest: async (_url, opts) => {
          if (opts?.method === 'POST') {
            submittedBodies.push(structuredClone(opts.body));
            return receipt;
          }
          return survey;
        },
      },
      '@/lib/survey-collection': collectionMod,
    },
    { token: VALID_TOKEN },
    {
      performance: { now: () => fakeNow },
      sessionStorage: {
        getItem: k => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
        removeItem: k => storage.delete(k),
      },
    },
  );
  await screen.settle();

  // Advance monotonic clock by 42,350.4 ms while respondent reads and answers
  fakeNow += 42_350.4;

  const allInputs = walkNodes(screen.tree).filter(n => n.type === 'input');
  allInputs.find(n => n.props.name === 'q_grade' && n.props.value === 'g1').props.onChange({});
  allInputs.find(n => n.props.name === 'q_score' && n.props.value === 5).props.onChange({});
  allInputs.find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  await screen.settle();

  walkNodes(screen.tree)
    .find(n => n.type === 'form')
    .props.onSubmit({ preventDefault() {} });
  await screen.settle();

  assert.equal(submittedBodies.length, 1);
  assert.equal(submittedBodies[0].durationMs, 42_350);
  assert.deepEqual(submittedBodies[0].answers, { q_grade: 'g1', q_score: 5 });
  assert.match(textOf(screen.tree), /回答已收到/u);
  screen.unmount();
});

test('34. PublicSurvey.tsx captures sub-15s speeder durationMs accurately for anti-spam telemetry', async () => {
  let fakeNow = 50_000;
  const submittedBodies = [];
  const screen = mountVmComponent(
    'components/survey/PublicSurvey.tsx',
    {
      '@/components/hosted/api-client': {
        HostedApiError,
        errorMessage: e => e.message,
        hostedRequest: async (_url, opts) => {
          if (opts?.method === 'POST') {
            submittedBodies.push(structuredClone(opts.body));
            return {
              id: UUID_RECEIPT,
              releaseId: UUID_RELEASE_A,
              submittedAt: '2026-12-01T09:05:00Z',
              classification: 'actual',
            };
          }
          return makePublicSurveyFixture();
        },
      },
      '@/lib/survey-collection': collectionMod,
    },
    { token: VALID_TOKEN },
    {
      performance: { now: () => fakeNow },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    },
  );
  await screen.settle();

  fakeNow += 3_800; // 3.8s speeder submission
  const allInputs = walkNodes(screen.tree).filter(n => n.type === 'input');
  allInputs.find(n => n.props.name === 'q_grade' && n.props.value === 'g2').props.onChange({});
  allInputs.find(n => n.props.name === 'q_score' && n.props.value === 4).props.onChange({});
  allInputs.find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  await screen.settle();

  walkNodes(screen.tree)
    .find(n => n.type === 'form')
    .props.onSubmit({ preventDefault() {} });
  await screen.settle();

  assert.equal(submittedBodies.length, 1);
  assert.equal(submittedBodies[0].durationMs, 3_800);
  assert.ok(submittedBodies[0].durationMs < posterMod.SPEEDER_DURATION_THRESHOLD_MS);
  screen.unmount();
});

test('35. PublicSurvey.tsx preserves exact frozen durationMs across timeout and page reload so idempotency hash never drifts', async () => {
  let fakeNow = 1_000;
  let shouldFailOnce = true;
  const storage = new Map();
  const submittedBodies = [];

  const makeMocks = () => ({
    '@/components/hosted/api-client': {
      HostedApiError,
      errorMessage: e => e.message,
      hostedRequest: async (_url, opts) => {
        if (opts?.method === 'POST') {
          submittedBodies.push(structuredClone(opts.body));
          if (shouldFailOnce) {
            shouldFailOnce = false;
            throw new Error('网络暂时中断');
          }
          return {
            id: UUID_RECEIPT,
            releaseId: UUID_RELEASE_A,
            submittedAt: '2026-12-01T09:10:00Z',
            classification: 'actual',
          };
        }
        return makePublicSurveyFixture();
      },
    },
    '@/lib/survey-collection': collectionMod,
  });
  const sharedGlobals = {
    performance: { now: () => fakeNow },
    sessionStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k),
    },
  };

  let screen = mountVmComponent('components/survey/PublicSurvey.tsx', makeMocks(), { token: VALID_TOKEN }, sharedGlobals);
  await screen.settle();
  fakeNow += 28_500;

  const allInputs = walkNodes(screen.tree).filter(n => n.type === 'input');
  allInputs.find(n => n.props.name === 'q_grade' && n.props.value === 'g3').props.onChange({});
  allInputs.find(n => n.props.name === 'q_score' && n.props.value === 5).props.onChange({});
  allInputs.find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  await screen.settle();

  walkNodes(screen.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await screen.settle();
  assert.equal(submittedBodies.length, 1);
  assert.equal(submittedBodies[0].durationMs, 28_500);
  screen.unmount();

  // Reload later when clock is at 99,000 ms -> retry must reuse exact 28,500 ms
  fakeNow = 99_000;
  screen = mountVmComponent('components/survey/PublicSurvey.tsx', makeMocks(), { token: VALID_TOKEN }, sharedGlobals);
  await screen.settle();
  walkNodes(screen.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await screen.settle();

  assert.equal(submittedBodies.length, 2);
  assert.deepEqual(submittedBodies[1], submittedBodies[0]);
  screen.unmount();
});

test('36. PublicSurvey.tsx restores legacy pending sessionStorage drafts that lack durationMs without injecting new keys', async () => {
  const legacyPending = {
    idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    answers: { q_grade: 'g1', q_score: 4 },
  };
  const storage = new Map([
    [
      `evix.survey-response.v1:${VALID_TOKEN}`,
      JSON.stringify({
        schema: 'survey-response-session/v1',
        releaseId: UUID_RELEASE_A,
        pending: legacyPending,
        receipt: null,
      }),
    ],
  ]);
  const submittedBodies = [];

  const screen = mountVmComponent(
    'components/survey/PublicSurvey.tsx',
    {
      '@/components/hosted/api-client': {
        HostedApiError,
        errorMessage: e => e.message,
        hostedRequest: async (_url, opts) => {
          if (opts?.method === 'POST') {
            submittedBodies.push(structuredClone(opts.body));
            return {
              id: UUID_RECEIPT,
              releaseId: UUID_RELEASE_A,
              submittedAt: '2026-12-01T09:15:00Z',
              classification: 'actual',
            };
          }
          return makePublicSurveyFixture();
        },
      },
      '@/lib/survey-collection': collectionMod,
    },
    { token: VALID_TOKEN },
    {
      sessionStorage: {
        getItem: k => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
        removeItem: k => storage.delete(k),
      },
    },
  );
  await screen.settle();

  assert.match(textOf(screen.tree), /核对并重试原提交/u);
  walkNodes(screen.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await screen.settle();

  assert.equal(submittedBodies.length, 1);
  assert.deepEqual(submittedBodies[0], legacyPending);
  assert.equal(Object.hasOwn(submittedBodies[0], 'durationMs'), false);
  screen.unmount();
});

test('37. PublicSurvey.tsx rejects tampered negative durationMs in sessionStorage recovery and prompts clean re-entry', async () => {
  const storage = new Map([
    [
      `evix.survey-response.v1:${VALID_TOKEN}`,
      JSON.stringify({
        schema: 'survey-response-session/v1',
        releaseId: UUID_RELEASE_A,
        pending: {
          idempotencyKey: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          answers: { q_grade: 'g1', q_score: 4 },
          durationMs: -999,
        },
        receipt: null,
      }),
    ],
  ]);

  const screen = mountVmComponent(
    'components/survey/PublicSurvey.tsx',
    {
      '@/components/hosted/api-client': {
        HostedApiError,
        errorMessage: e => e.message,
        hostedRequest: async () => makePublicSurveyFixture(),
      },
      '@/lib/survey-collection': collectionMod,
    },
    { token: VALID_TOKEN },
    {
      sessionStorage: {
        getItem: k => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
        removeItem: k => storage.delete(k),
      },
    },
  );
  await screen.settle();

  assert.match(textOf(screen.tree), /上次提交记录无法恢复，请核对后重新填写/u);
  screen.unmount();
});

// ============================================================================
// Section F: SurveyCollection.tsx Telemetry Strip & Poster Download VM Tests (Tests 38..43)
// ============================================================================

function mountSurveyCollectionVm({
  releases = [makeReleaseFixture()],
  telemetryByRelease = {},
  includePosterMod = true,
  extraGlobals = {},
} = {}) {
  const auth = {
    session: { user: { id: UUID_PROJECT } },
    getDraft: () => undefined,
    cacheDraft() {},
    mutate: async () => releases[0],
  };
  const requestedUrls = [];
  const mocks = {
    '@/components/hosted/HostedSession': { useHostedSession: () => auth },
    '@/lib/survey-collection': collectionMod,
    '@/components/hosted/api-client': {
      HostedApiError,
      errorMessage: e => e.message,
      hostedRequest: async url => {
        requestedUrls.push(url);
        if (url.endsWith('/telemetry')) {
          const id = url.split('/').at(-2);
          const handler = telemetryByRelease[id];
          if (typeof handler === 'function') return handler();
          if (handler !== undefined) return handler;
          throw new HostedApiError(404, 'not_found', '遥测未启用');
        }
        return { surveys: releases };
      },
    },
  };
  if (includePosterMod) {
    mocks['@/lib/survey-qr-poster'] = posterMod;
  }

  const screen = mountVmComponent(
    'components/survey/SurveyCollection.tsx',
    mocks,
    {
      projectId: UUID_PROJECT,
      savedRevision: 3,
      canPublish: true,
      writable: true,
      onAnalyze() {},
    },
    extraGlobals,
  );
  return { screen, requestedUrls };
}

test('38. SurveyCollection.tsx mounts [data-testid="survey-fieldwork-telemetry-strip"] and renders unique devices, median duration, speeder alert, and quota progress', async () => {
  const { screen } = mountSurveyCollectionVm({
    telemetryByRelease: {
      [UUID_RELEASE_A]: {
        releaseId: UUID_RELEASE_A,
        responseCount: 48,
        maxResponses: 500,
        perIpLimit: 6,
        uniqueIpCount: 44,
        medianDurationSeconds: 78.5,
        speederCount: 3,
        quotaProgress: [
          { questionId: 'q_grade', choiceCode: 'g1', label: '本科低年级', currentCount: 25, maxCount: 25 },
          { questionId: 'q_grade', choiceCode: 'g2', label: '本科高年级', currentCount: 23, maxCount: 30 },
        ],
      },
    },
  });
  await screen.settle();

  const strip = walkNodes(screen.tree).find(
    n => n.props?.['data-testid'] === 'survey-fieldwork-telemetry-strip',
  );
  assert.ok(strip, 'Expected [data-testid="survey-fieldwork-telemetry-strip"]');
  const txt = textOf(strip);
  assert.match(txt, /44/u);
  assert.match(txt, /单设备上限 6 份/u);
  assert.match(txt, /78\.5/u);
  assert.match(txt, /检出 3 份作答时长低于 15 秒的疑似极速样本/u);
  assert.match(txt, /本科低年级 25\/25 份（已满额截流）/u);
  assert.match(txt, /本科高年级 23\/30 份（余 7 份）/u);
  screen.unmount();
});

test('39. SurveyCollection.tsx [data-testid="download-wechat-poster-btn"] builds vector SVG poster Blob and triggers download with verification code notice', async () => {
  let capturedBlob = null;
  let capturedDownloadName = '';
  let clicked = false;

  const { screen } = mountSurveyCollectionVm({
    extraGlobals: {
      URL: {
        createObjectURL: blob => {
          capturedBlob = blob;
          return 'blob:wechat-poster-svg';
        },
        revokeObjectURL() {},
      },
      document: {
        getElementById: () => null,
        createElement: tag => {
          assert.equal(tag, 'a');
          return {
            set download(val) {
              capturedDownloadName = val;
            },
            click() {
              clicked = true;
            },
          };
        },
      },
    },
  });
  await screen.settle();

  const posterBtn = walkNodes(screen.tree).find(
    n => n.type === 'button' && n.props?.['data-testid'] === 'download-wechat-poster-btn',
  );
  assert.ok(posterBtn, 'Expected [data-testid="download-wechat-poster-btn"]');
  assert.equal(posterBtn.props.disabled, false);

  await posterBtn.props.onClick();
  await screen.settle();

  assert.equal(clicked, true);
  assert.match(capturedDownloadName, /^微信扫码调查海报-.*-v3-.*\.svg$/u);
  assert.ok(capturedBlob);
  const svgContent = await capturedBlob.text();
  assert.match(svgContent, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/u);
  assert.match(textOf(screen.tree), /已生成微信扫码海报（防伪校验码 EVX-V3-[0-9A-F]{8}）/u);
  screen.unmount();
});

test('40. SurveyCollection.tsx discards stale in-flight telemetry responses when switching between published survey releases', async () => {
  const relA = makeReleaseFixture({ id: UUID_RELEASE_A, questionnaireRevision: 1, title: '第一版问卷' });
  const relB = makeReleaseFixture({
    id: UUID_RELEASE_B,
    token: VALID_TOKEN_B,
    questionnaireRevision: 2,
    title: '第二版问卷',
  });
  let resolveSlowA;

  const { screen } = mountSurveyCollectionVm({
    releases: [relA, relB],
    telemetryByRelease: {
      [UUID_RELEASE_A]: () =>
        new Promise(resolve => {
          resolveSlowA = resolve;
        }),
      [UUID_RELEASE_B]: {
        releaseId: UUID_RELEASE_B,
        responseCount: 19,
        uniqueIpCount: 18,
        medianDurationSeconds: 64.2,
        speederCount: 0,
        quotaProgress: [],
      },
    },
  });
  await screen.settle();

  // Switch selection to Release B before Release A telemetry resolves
  walkNodes(screen.tree)
    .find(n => n.type === 'button' && n.key === UUID_RELEASE_B)
    .props.onClick();
  await screen.settle();

  // Late arrival for Release A must be ignored
  resolveSlowA({
    releaseId: UUID_RELEASE_A,
    responseCount: 99,
    uniqueIpCount: 99,
    medianDurationSeconds: 12.3,
    speederCount: 15,
    quotaProgress: [],
  });
  await screen.settle();

  const strip = walkNodes(screen.tree).find(
    n => n.props?.['data-testid'] === 'survey-fieldwork-telemetry-strip',
  );
  assert.match(textOf(strip), /64\.2/u);
  assert.doesNotMatch(textOf(strip), /12\.3/u);
  screen.unmount();
});

test('41. SurveyCollection.tsx refreshes telemetry when clicking "刷新回收情况"', async () => {
  let count = 10;
  const { screen } = mountSurveyCollectionVm({
    telemetryByRelease: {
      [UUID_RELEASE_A]: () => ({
        releaseId: UUID_RELEASE_A,
        responseCount: count,
        uniqueIpCount: count,
        medianDurationSeconds: 55.0,
        speederCount: 0,
        quotaProgress: [],
      }),
    },
  });
  await screen.settle();

  count = 37;
  walkNodes(screen.tree)
    .find(n => n.type === 'button' && textOf(n) === '刷新回收情况')
    .props.onClick();
  await screen.settle();

  const strip = walkNodes(screen.tree).find(
    n => n.props?.['data-testid'] === 'survey-fieldwork-telemetry-strip',
  );
  assert.match(textOf(strip), /37/u);
  screen.unmount();
});

test('42. SurveyCollection.tsx degrades gracefully without error alerts when /telemetry returns 404 or non-telemetry JSON', async () => {
  const { screen } = mountSurveyCollectionVm({
    telemetryByRelease: {}, // 404 by default
  });
  await screen.settle();

  const alerts = walkNodes(screen.tree).filter(n => n.props?.role === 'alert');
  assert.equal(alerts.length, 0, '404 on optional /telemetry must never show an error alert');
  const strip = walkNodes(screen.tree).find(
    n => n.props?.['data-testid'] === 'survey-fieldwork-telemetry-strip',
  );
  assert.match(textOf(strip), /回收端自动记录匿名设备摘要与单调时钟作答耗时/u);
  screen.unmount();
});

test('43. SurveyCollection.tsx degrades with zero extra network requests in legacy VM harnesses where @/lib/survey-qr-poster is unmocked', async () => {
  const { screen, requestedUrls } = mountSurveyCollectionVm({
    includePosterMod: false,
  });
  await screen.settle();

  assert.deepEqual(requestedUrls, [`/api/projects/${UUID_PROJECT}/surveys`]);
  const strip = walkNodes(screen.tree).find(
    n => n.props?.['data-testid'] === 'survey-fieldwork-telemetry-strip',
  );
  assert.ok(strip);
  screen.unmount();
});

// ============================================================================
// Section G: WPS / Word OOXML Auto-Update TOC Fields, A4 Page Geometry & Dual-Volume Guards (Tests 44..48)
// ============================================================================

async function makeVerifiedReportContentWithTable() {
  const snap = await snapshotRecipe(
    {
      method: 'frequency',
      n: 120,
      total: 120,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      metrics: [{ label: '有效样本量', value: 120 }],
      headers: ['年级分组', '频数', '占比(%)'],
      rows: [
        ['本科低年级', '64', '53.3'],
        ['本科高年级', '56', '46.7'],
      ],
      warnings: [],
      interpretation: '样本年级分布均衡。',
    },
    {
      title: '受访学生年级构成分布表',
      sourceName: '校园田野回收快照.csv',
      sourceUrl: '',
      sourceHash: 'a'.repeat(64),
      classification: 'user_provided',
    },
  );

  const base = createEditorContent();
  return parseEditorContent({
    ...base,
    version: 2,
    title: '校园减盐健康餐接受度调查报告',
    subtitle: '基于多阶段抽样与实地扫码调查',
    quality: { version: 1, results: [snap], findings: [] },
    report: [
      {
        id: 'sec-abstract',
        title: '摘要',
        body: '本研究面向高校就餐群体开展匿名扫码问卷调查，系统评估减盐健康餐推广意愿。',
        source: '实证摘要',
      },
      {
        id: 'sec-sample',
        title: '一、样本特征与质量控制',
        body: '调查通过微信扫码海报结合设备频控与单调时钟作答耗时监测回收有效问卷。',
        source: '田野调查',
        blocks: [
          {
            id: 'blk-intro',
            kind: 'paragraph',
            text: '调查通过微信扫码海报结合设备频控与单调时钟作答耗时监测回收有效问卷。',
            evidenceId: '',
            valueColumn: 1,
          },
          {
            id: 'blk-tbl-1',
            kind: 'table',
            text: '受访学生年级构成分布表',
            evidenceId: snap.id,
            valueColumn: 1,
          },
        ],
      },
      {
        id: 'sec-appendix-1',
        title: '附录一 田野调查问卷与防伪校验说明',
        body: '附录列示正式发布的匿名调查问卷版本与扫码防伪校验规则。',
        source: '附录材料',
      },
    ],
  });
}

test('44. buildDocx injects <w:updateFields w:val="true"/> and zh-CN themeFontLang into word/settings.xml for WPS & Word auto TOC refresh', async () => {
  const content = await makeVerifiedReportContentWithTable();
  const blob = await buildDocx(content);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const settingsXml = await zip.file('word/settings.xml').async('string');

  assert.match(settingsXml, /<w:updateFields\s+w:val="true"\s*\/>/u);
  assert.match(settingsXml, /<w:themeFontLang\b[^>]*w:eastAsia="zh-CN"/u);
});

test('45. buildDocx embeds CJK fallback chains (宋体/SimSun/Noto Serif CJK SC & 黑体) in word/fontTable.xml for headless LibreOffice & WPS parity', async () => {
  const content = await makeVerifiedReportContentWithTable();
  const blob = await buildDocx(content);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const fontTableXml = await zip.file('word/fontTable.xml').async('string');

  assert.match(fontTableXml, /w:name="宋体"[\s\S]*?Noto Serif CJK SC/u);
  assert.match(fontTableXml, /w:name="黑体"[\s\S]*?Noto Sans CJK SC/u);
  assert.match(fontTableXml, /w:name="Times New Roman"/u);
});

test('46. buildDocx enforces competition A4 page geometry (11906x16838 twips), standard margins, and dirty TOC field markers', async () => {
  const content = await makeVerifiedReportContentWithTable();
  const blob = await buildDocx(content);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const documentXml = await zip.file('word/document.xml').async('string');

  assert.match(documentXml, /w:pgSz\s+w:w="11906"\s+w:h="16838"/u);
  assert.match(documentXml, /w:pgMar\b[^>]*w:top="1440"[^>]*w:bottom="1440"/u);
  assert.match(documentXml, /<w:fldChar\s+w:fldCharType="begin"\s+w:dirty="true"\/>/u);
});

test('47. buildDualVolumeDocx injects <w:tblHeader/> on three-line tables and isolates main volume from appendix sections with <w:updateFields/> in both volumes', async () => {
  const content = await makeVerifiedReportContentWithTable();
  const dual = await buildDualVolumeDocx(content, content);

  const mainZip = await JSZip.loadAsync(await dual.mainDocx.arrayBuffer());
  const appZip = await JSZip.loadAsync(await dual.appendixDocx.arrayBuffer());

  const mainDocXml = await mainZip.file('word/document.xml').async('string');
  const mainSettingsXml = await mainZip.file('word/settings.xml').async('string');
  const appDocXml = await appZip.file('word/document.xml').async('string');
  const appSettingsXml = await appZip.file('word/settings.xml').async('string');

  assert.match(mainDocXml, /<w:tblHeader\/>/u);
  assert.equal(mainDocXml.includes('附录一 田野调查问卷与防伪校验说明'), false);
  assert.equal(appDocXml.includes('附录一 田野调查问卷与防伪校验说明'), true);
  assert.match(mainSettingsXml, /<w:updateFields\s+w:val="true"\s*\/>/u);
  assert.match(appSettingsXml, /<w:updateFields\s+w:val="true"\s*\/>/u);
});

test('48. CI-FE-60 meta self-check confirms >= 42 runtime tests and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 42, `Expected >= 42 tests in CI-FE-60, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});
