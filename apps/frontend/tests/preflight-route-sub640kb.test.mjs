import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { createEditorContent } from '../lib/editor-model.ts';
import {
  PREFLIGHT_FILE_BYTES,
  preflightFormat,
  validatePreflightFile,
} from '../lib/preflight-upload.ts';
import {
  PREFLIGHT_LIMITS,
  normalizeIdentityTerms,
  rejectDuplicateJsonMembers,
} from '../lib/submission-preflight-schema.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PAGE_REL = 'app/preflight/page.tsx';
const LAZY_REL = 'components/preflight/SubmissionPreflightLazy.tsx';
const PREFLIGHT_REL = 'components/preflight/SubmissionPreflight.tsx';
const WORKBENCH_REL = 'components/useWorkbenchModules.tsx';
const AGENT_WORKSPACE_PAGE_REL = 'app/agent/workspace/page.tsx';
const SELF_REL = 'tests/preflight-route-sub640kb.test.mjs';

const pageSrc = fs.readFileSync(path.join(FRONTEND_ROOT, PAGE_REL), 'utf8');
const lazySrc = fs.readFileSync(path.join(FRONTEND_ROOT, LAZY_REL), 'utf8');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const TECH_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|Q\/A|Track\s*[12]|Prompt)\b|算子|沙盒|提示词|大模型|兜底/u;
const ZERO_P_RE = /\bp\s*=\s*0\.0+\b/iu;

function collectStaticValueImports(relPath, sourceText) {
  const sf = ts.createSourceFile(
    relPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const clause = stmt.importClause;
      if (!clause) {
        out.push(stmt.moduleSpecifier.text);
        continue;
      }
      if (clause.isTypeOnly) continue;
      const hasDefault = Boolean(clause.name);
      let hasNamed = false;
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) hasNamed = true;
        else if (ts.isNamedImports(clause.namedBindings)) {
          hasNamed = clause.namedBindings.elements.some(el => !el.isTypeOnly);
        }
      }
      if (hasDefault || hasNamed) out.push(stmt.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      !stmt.isTypeOnly
    ) {
      let hasValue = true;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        hasValue = stmt.exportClause.elements.some(el => !el.isTypeOnly);
      }
      if (hasValue) out.push(stmt.moduleSpecifier.text);
    }
  }
  return out;
}

function resolveLocalModule(fromRelPath, specifier) {
  let base = null;
  if (specifier.startsWith('@/')) {
    base = path.join(FRONTEND_ROOT, specifier.slice(2));
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = path.resolve(path.dirname(path.join(FRONTEND_ROOT, fromRelPath)), specifier);
  } else {
    return null;
  }
  for (const suffix of ['', '.ts', '.tsx', '.js', '.mjs', '.json', '.css', '/index.ts', '/index.tsx']) {
    const cand = `${base}${suffix}`;
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      const rel = path.relative(FRONTEND_ROOT, cand).replace(/\\/gu, '/');
      if (!rel.startsWith('..')) return rel;
    }
  }
  return null;
}

function traceClosure(entryRel) {
  const seen = new Set();
  const externalPackages = new Set();
  const queue = [entryRel];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (seen.has(cur)) continue;
    seen.add(cur);
    if (cur.endsWith('.css') || cur.endsWith('.json')) continue;
    const text = fs.readFileSync(path.join(FRONTEND_ROOT, cur), 'utf8');
    for (const spec of collectStaticValueImports(cur, text)) {
      const resolved = resolveLocalModule(cur, spec);
      if (resolved) {
        if (!seen.has(resolved)) queue.push(resolved);
      } else if (!spec.startsWith('.') && !spec.startsWith('@/')) {
        externalPackages.add(spec);
      }
    }
  }
  return { localFiles: seen, externalPackages };
}

function transpileTsx(relPath) {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  return ts.transpileModule(src, {
    fileName: relPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
}

function createPreflightVmHarness() {
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key: key ?? null });
  const dynamicCalls = [];
  let loaderCalls = 0;
  let resolvedChunkLoaded = false;

  function StubSubmissionPreflight(props) {
    return { type: 'SubmissionPreflightResolved', props, key: null };
  }

  const nextDynamicMock = {
    __esModule: true,
    default(loader, options = {}) {
      dynamicCalls.push({ loader, options });
      return function DynamicSubmissionPreflightWrapper(props) {
        if (!resolvedChunkLoaded) {
          return options.loading ? options.loading() : null;
        }
        return jsx(StubSubmissionPreflight, props);
      };
    },
  };

  const moduleCache = new Map();
  function customRequire(spec) {
    if (spec === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (spec === 'next/dynamic') return nextDynamicMock;
    if (spec === './SubmissionPreflight') {
      loaderCalls += 1;
      return { __esModule: true, default: StubSubmissionPreflight };
    }
    if (spec === '@/components/preflight/SubmissionPreflightLazy') {
      if (!moduleCache.has(LAZY_REL)) {
        const box = { exports: {}, require: customRequire };
        vm.runInNewContext(transpileTsx(LAZY_REL), box);
        moduleCache.set(LAZY_REL, box.exports);
      }
      return moduleCache.get(LAZY_REL);
    }
    throw new Error(`Unexpected synchronous dependency in preflight route harness: ${spec}`);
  }

  const pageBox = { exports: {}, require: customRequire };
  vm.runInNewContext(transpileTsx(PAGE_REL), pageBox);
  const lazyExports = customRequire('@/components/preflight/SubmissionPreflightLazy');

  return {
    pageExports: pageBox.exports,
    lazyExports,
    dynamicCalls,
    get loaderCalls() {
      return loaderCalls;
    },
    async resolveDynamicChunk() {
      assert.equal(dynamicCalls.length, 1, 'Expected exactly one dynamic() registration');
      const mod = await dynamicCalls[0].loader();
      resolvedChunkLoaded = true;
      return mod;
    },
    renderTree(el) {
      let cur = el;
      for (let depth = 0; depth < 6 && cur && typeof cur.type === 'function'; depth += 1) {
        cur = cur.type(cur.props ?? {});
      }
      return cur;
    },
  };
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

// ============================================================================
// Group 1: Server Component Metadata & Sub-625 KB Cold Closure Guards
// ============================================================================

test('Preflight-01: app/preflight/page.tsx remains a pure Server Component with Chinese metadata and renders <SubmissionPreflightLazy standalone />', () => {
  assert.doesNotMatch(pageSrc, /^['"]use client['"]/mu, 'app/preflight/page.tsx must stay a Server Component');
  assert.match(pageSrc, /title:\s*'提交前体检｜证见 EVI-X'/u);
  assert.match(pageSrc, /description:\s*'检查 Word、PowerPoint、PDF 文件中的身份信息与编辑残留，定位问题并下载检查记录。'/u);
  assert.match(pageSrc, /<SubmissionPreflightLazy\s+standalone\s*\/>/u);
});

test('Preflight-02: app/preflight/page.tsx has only @/components/preflight/SubmissionPreflightLazy as its runtime value import', () => {
  const imports = collectStaticValueImports(PAGE_REL, pageSrc);
  assert.deepEqual(imports, ['@/components/preflight/SubmissionPreflightLazy']);
  assert.doesNotMatch(pageSrc, /['"]@\/components\/preflight\/SubmissionPreflight['"]/u);
});

test('Preflight-03: SubmissionPreflightLazy.tsx is a minimal client dynamic boundary (< 1.2 KB) with zero local static value imports', () => {
  assert.match(lazySrc, /^'use client';/u, 'SubmissionPreflightLazy.tsx must start with use client');
  const runtimeImports = collectStaticValueImports(LAZY_REL, lazySrc);
  assert.deepEqual(runtimeImports, ['next/dynamic'], 'Only next/dynamic may be value-imported at top level');
  const byteSize = fs.statSync(path.join(FRONTEND_ROOT, LAZY_REL)).size;
  assert.ok(byteSize > 200 && byteSize < 1200, `Expected compact wrapper (< 1,200 B), found ${byteSize} B`);
});

test('Preflight-04: app/preflight/page.tsx synchronous local closure shrinks to exactly 2 files (< 1.5 KB total TS/TSX source)', () => {
  const { localFiles, externalPackages } = traceClosure(PAGE_REL);
  assert.deepEqual(
    [...localFiles].sort(),
    [PAGE_REL, LAZY_REL].sort(),
    'Synchronous local closure of /preflight must contain strictly page.tsx and SubmissionPreflightLazy.tsx',
  );
  const totalBytes = [...localFiles].reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  assert.ok(totalBytes < 1500, `Expected < 1,500 B synchronous TS/TSX source on /preflight, got ${totalBytes} B`);
  assert.equal(externalPackages.has('pako'), false);
  assert.equal(externalPackages.has('sax'), false);
  assert.equal(externalPackages.has('katex'), false);
});

test('Preflight-05: /preflight severs synchronous reachability to SubmissionPreflight, HostedSession, shell-kit, upload/schema, and all 5 preflight ledgers', () => {
  const deferredModules = [
    'components/preflight/SubmissionPreflight.tsx',
    'components/preflight/SubmissionPreflight.module.css',
    'components/hosted/HostedSession.tsx',
    'components/hosted/api-client.ts',
    'components/workbench/shell-kit.tsx',
    'lib/preflight-upload.ts',
    'lib/submission-preflight-schema.ts',
    'lib/submission-preflight.ts',
    'lib/questionnaire.ts',
    'lib/blind-and-ai-compliance-ledger.ts',
    'lib/fdr-and-triangulation-weaver.ts',
    'lib/cross-chapter-consistency-ledger.ts',
    'lib/page-budget-and-density-planner.ts',
    'lib/citation-provenance-ledger.ts',
    'data/control-plane-contract.generated.ts',
  ];
  for (const entry of [PAGE_REL, LAZY_REL]) {
    const { localFiles } = traceClosure(entry);
    const leaked = deferredModules.filter(target => localFiles.has(target));
    assert.deepEqual(leaked, [], `${entry} must not synchronously reach deferred preflight modules: ${leaked.join(', ')}`);
  }
});

// ============================================================================
// Group 2: Dynamic Loader, SSR-Safe Accessible Fallback & Prop Forwarding Contract
// ============================================================================

test('Preflight-06: SubmissionPreflightLazy registers next/dynamic with ssr: false and accessible loading factory', () => {
  const harness = createPreflightVmHarness();
  assert.equal(harness.dynamicCalls.length, 1);
  assert.equal(harness.dynamicCalls[0].options.ssr, false);
  assert.equal(typeof harness.dynamicCalls[0].options.loading, 'function');
  assert.equal(harness.loaderCalls, 0, 'Evaluating page.tsx and SubmissionPreflightLazy.tsx must not eagerly load SubmissionPreflight');
});

test('Preflight-07: dynamic() loader factory imports ./SubmissionPreflight strictly on demand', async () => {
  const harness = createPreflightVmHarness();
  assert.equal(harness.loaderCalls, 0);
  const loaded = await harness.resolveDynamicChunk();
  assert.equal(harness.loaderCalls, 1);
  assert.equal(typeof loaded.default, 'function');
});

test('Preflight-08: loading() placeholder renders <main id="preflight-main" tabIndex={-1} role="status" aria-live="polite" aria-busy="true">', () => {
  const harness = createPreflightVmHarness();
  const fallback = harness.dynamicCalls[0].options.loading();
  assert.equal(fallback.type, 'main');
  assert.equal(fallback.props.id, 'preflight-main');
  assert.equal(fallback.props.tabIndex, -1);
  assert.equal(fallback.props.role, 'status');
  assert.equal(fallback.props['aria-live'], 'polite');
  assert.equal(fallback.props['aria-busy'], 'true');
  assert.equal(fallback.props['data-testid'], 'preflight-lazy-loading');
  assert.equal(textOf(fallback), '正在载入提交前体检…');
});

test('Preflight-09: PreflightPage() renders SSR-safe accessible status landmark without window/document globals before chunk loads', () => {
  const harness = createPreflightVmHarness();
  const pageEl = harness.pageExports.default();
  assert.equal(pageEl.props.standalone, true);
  const rendered = harness.renderTree(pageEl);
  assert.equal(rendered.type, 'main');
  assert.equal(rendered.props.id, 'preflight-main');
  assert.equal(rendered.props.role, 'status');
  assert.equal(harness.loaderCalls, 0);
});

test('Preflight-10: PreflightPage() forwards standalone={true} verbatim to resolved SubmissionPreflight after chunk loads', async () => {
  const harness = createPreflightVmHarness();
  await harness.resolveDynamicChunk();
  const rendered = harness.renderTree(harness.pageExports.default());
  assert.equal(rendered.type, 'SubmissionPreflightResolved');
  assert.equal(rendered.props.standalone, true);
  assert.equal(rendered.props.content, undefined);
});

test('Preflight-11: SubmissionPreflightLazy forwards standalone, content, and onUpdateReport 1:1 and propagates report updates', async () => {
  const harness = createPreflightVmHarness();
  await harness.resolveDynamicChunk();
  const draft = { ...createEditorContent(), title: '正大杯全国总决赛提交前核验正本' };
  const calls = [];
  const onUpdateReport = (next, message) => calls.push({ next, message });

  const el = harness.lazyExports.default({
    standalone: false,
    content: draft,
    onUpdateReport,
  });
  const rendered = harness.renderTree(el);
  assert.equal(rendered.type, 'SubmissionPreflightResolved');
  assert.equal(rendered.props.standalone, false);
  assert.equal(rendered.props.content, draft);
  assert.equal(rendered.props.onUpdateReport, onUpdateReport);

  const updated = { ...draft, title: '写入独立附录后的正本' };
  rendered.props.onUpdateReport(updated, '已同步核验台账附录');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].next.title, '写入独立附录后的正本');
  assert.equal(calls[0].message, '已同步核验台账附录');
});

test('Preflight-12: Re-rendering SubmissionPreflightLazy across prop transitions reuses resolved module without re-importing', async () => {
  const harness = createPreflightVmHarness();
  await harness.resolveDynamicChunk();
  assert.equal(harness.loaderCalls, 1);

  const reportA = { ...createEditorContent(), title: '初稿甲' };
  const reportB = { ...createEditorContent(), title: '定稿乙' };
  const first = harness.renderTree(harness.lazyExports.default({ standalone: true, content: reportA }));
  const second = harness.renderTree(harness.lazyExports.default({ standalone: false, content: reportB }));

  assert.equal(first.props.standalone, true);
  assert.equal(first.props.content.title, '初稿甲');
  assert.equal(second.props.standalone, false);
  assert.equal(second.props.content.title, '定稿乙');
  assert.equal(harness.loaderCalls, 1, 'Dynamic import factory must not re-fire across renders');
});

// ============================================================================
// Group 3: Cross-Workbench Parity, Upload/Schema Invariants & Source Reduction Budget
// ============================================================================

test('Preflight-13: useWorkbenchModules.tsx preserves dynamic SubmissionPreflight loading with role="status" and live content bridge', () => {
  const wbSrc = fs.readFileSync(path.join(FRONTEND_ROOT, WORKBENCH_REL), 'utf8');
  assert.match(wbSrc, /import\('@\/components\/preflight\/SubmissionPreflight'\)/u);
  assert.match(wbSrc, /loading:\s*\(\)\s*=>\s*<p role="status">正在载入提交前体检…<\/p>/u);
  assert.match(wbSrc, /preflight:\s*<SubmissionPreflight\s+content=\{sharedContent\}\s+onUpdateReport=\{sharedUpdateReport\}\s*\/>/u);
});

test('Preflight-14: preflight-upload.ts enforces 20 MiB ceiling and Word/PowerPoint/PDF extension validation with Chinese messages', () => {
  assert.equal(PREFLIGHT_FILE_BYTES, 20 * 1024 * 1024);
  assert.equal(preflightFormat('决赛正本.DOCX'), 'docx');
  assert.equal(preflightFormat('路演展示.Pptx'), 'pptx');
  assert.equal(preflightFormat('终版盲审卷.pdf'), 'pdf');
  assert.throws(() => preflightFormat('原始表格.xlsx'), /Word、PowerPoint 或 PDF/u);

  const dummyBuf = async () => new ArrayBuffer(8);
  assert.doesNotThrow(() => validatePreflightFile({ name: '正本.docx', size: 1024, arrayBuffer: dummyBuf }));
  assert.throws(
    () => validatePreflightFile({ name: '超限正本.pdf', size: PREFLIGHT_FILE_BYTES + 1, arrayBuffer: dummyBuf }),
    /20 MiB/u,
  );
  assert.throws(
    () => validatePreflightFile({ name: '空文件.docx', size: 0, arrayBuffer: dummyBuf }),
    /20 MiB/u,
  );
});

test('Preflight-15: submission-preflight-schema.ts normalizes NFKC identity terms, deduplicates, and rejects duplicate JSON receipt keys', () => {
  assert.equal(PREFLIGHT_LIMITS.terms, 128);
  assert.deepEqual(
    normalizeIdentityTerms(['  某财经大学 ', '某财经大学', '張三教授', '']),
    ['某财经大学', '張三教授'.toLowerCase()],
  );
  assert.throws(
    () => normalizeIdentityTerms(Array.from({ length: 129 }, (_, i) => `词条${i}`)),
    /128/u,
  );
  assert.doesNotThrow(() => rejectDuplicateJsonMembers('{"schema":"submission-preflight/v1","status":"incomplete"}'));
  assert.throws(
    () => rejectDuplicateJsonMembers('{"status":"incomplete","status":"no_issues_in_checked_scope"}'),
    /重复字段/u,
  );
});

test('Preflight-16: SubmissionPreflight.tsx preserves EDITION17_MAIN_PAGE_LIMIT = 65 and standalone #preflight-main skip-link anchor', () => {
  const preflightSrc = fs.readFileSync(path.join(FRONTEND_ROOT, PREFLIGHT_REL), 'utf8');
  assert.match(preflightSrc, /export const EDITION17_MAIN_PAGE_LIMIT\s*=\s*65\b/u);
  assert.match(preflightSrc, /export function evaluateEdition17DualVolumePreflightRows\b/u);
  assert.match(preflightSrc, /href="#preflight-main"/u);
  assert.match(preflightSrc, /<main\b[^>]*\bid="preflight-main"[^>]*\btabIndex=\{-1\}/u);
});

test('Preflight-17: /preflight and /agent/workspace share the exact Server-Metadata + Client-Lazy-Wrapper <= 2-file closure pattern', () => {
  const preflightClosure = traceClosure(PAGE_REL).localFiles;
  const agentWsClosure = traceClosure(AGENT_WORKSPACE_PAGE_REL).localFiles;
  assert.equal(preflightClosure.size, 2);
  assert.equal(agentWsClosure.size, 2);
});

test('Preflight-18: Severing SubmissionPreflight.tsx synchronous graph cuts >= 85 KB of route-synchronous local source (> 98% source reduction)', () => {
  const newRouteSourceBytes = [...traceClosure(PAGE_REL).localFiles].reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  const deferredGraphBytes = [...traceClosure(PREFLIGHT_REL).localFiles].reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  const savedBytes = deferredGraphBytes - newRouteSourceBytes;
  assert.ok(
    savedBytes >= 85 * 1024,
    `Expected >= 85 KB synchronous source reduction on /preflight, achieved ${(savedBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    newRouteSourceBytes / deferredGraphBytes < 0.02,
    `Expected > 98% reduction in /preflight local source closure, ratio=${(newRouteSourceBytes / deferredGraphBytes).toFixed(4)}`,
  );
});

test('Preflight-19: Runtime metadata exported by app/preflight/page.tsx matches exact Chinese title and clean description', () => {
  const harness = createPreflightVmHarness();
  const { metadata } = harness.pageExports;
  assert.ok(metadata && typeof metadata === 'object');
  assert.deepEqual(Object.keys(metadata).sort(), ['description', 'title']);
  assert.equal(metadata.title, '提交前体检｜证见 EVI-X');
  assert.equal(metadata.description, '检查 Word、PowerPoint、PDF 文件中的身份信息与编辑残留，定位问题并下载检查记录。');
  assert.equal(metadata.title.trim(), metadata.title);
  assert.equal(metadata.description.trim(), metadata.description);
});

// ============================================================================
// Group 4: Academic & De-Tech Purity, Encoding, TypeScript & Self-Count Guards
// ============================================================================

test('Preflight-20: Zero forbidden brackets, raw hex colors, p=0.000, or internal tech jargon in /preflight route & lazy wrapper', () => {
  for (const [rel, src] of [
    [PAGE_REL, pageSrc],
    [LAZY_REL, lazySrc],
  ]) {
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} contains forbidden brackets`);
    assert.doesNotMatch(src, HEX_COLOR_RE, `${rel} contains raw hex color`);
    assert.doesNotMatch(src, TECH_JARGON_RE, `${rel} contains forbidden engineering jargon`);
    assert.doesNotMatch(src, ZERO_P_RE, `${rel} contains forbidden p=0.000 notation`);
  }
});

test('Preflight-21: All data-testid attributes in /preflight route & lazy wrapper are non-empty kebab-case identifiers', () => {
  for (const [rel, src] of [
    [PAGE_REL, pageSrc],
    [LAZY_REL, lazySrc],
  ]) {
    assert.doesNotMatch(src, /data-testid\s*=\s*["']\s*["']/u, `${rel} must never declare empty data-testid=""`);
    for (const m of src.matchAll(/data-testid="([^"]+)"/gu)) {
      assert.match(m[1], /^[a-z0-9]+(?:-[a-z0-9]+)*$/u, `${rel} invalid data-testid="${m[1]}"`);
    }
  }
  assert.match(lazySrc, /data-testid="preflight-lazy-loading"/u);
});

test('Preflight-22: Pure UTF-8 without BOM and pure LF line endings across all 3 Wave 45 preflight files', () => {
  for (const rel of [PAGE_REL, LAZY_REL, SELF_REL]) {
    const buf = fs.readFileSync(path.join(FRONTEND_ROOT, rel));
    const text = buf.toString('utf8');
    assert.equal(text.charCodeAt(0) === 0xfeff, false, `${rel} must not contain UTF-8 BOM`);
    assert.equal(text.includes('\r'), false, `${rel} must use pure LF line endings (crlf=false)`);
  }
});

test('Preflight-23: TypeScript compiler reports 0 syntactic/semantic diagnostics for app/preflight/page.tsx and SubmissionPreflightLazy.tsx', () => {
  const configPath = path.join(FRONTEND_ROOT, 'tsconfig.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, FRONTEND_ROOT);
  const targets = [PAGE_REL, LAZY_REL].map(rel => path.resolve(FRONTEND_ROOT, rel));
  const program = ts.createProgram(targets, { ...parsed.options, noEmit: true });
  const diags = [];
  for (const file of targets) {
    const sf = program.getSourceFile(file);
    assert.ok(sf, `SourceFile must load for ${file}`);
    diags.push(...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf));
  }
  assert.equal(
    diags.length,
    0,
    diags.map(d => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`).join('; '),
  );
});

test('Preflight-24: Suite self-lock guarantees >= 20 runtime test(...) blocks and zero focus/skip modifiers', () => {
  const selfSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SELF_REL), 'utf8');
  assert.equal(/^\s*test\s*\.\s*(?:only|skip)\s*\(/mu.test(selfSrc), false, 'Suite must not contain focus/skip traps');
  const testCount = [...selfSrc.matchAll(/^\s*test\s*\(/gmu)].length;
  assert.ok(testCount >= 24, `Expected >= 24 tests (>= 20 requirement), found ${testCount}`);
});
