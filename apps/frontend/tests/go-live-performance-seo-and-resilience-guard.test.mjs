import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import sitemap from '../app/sitemap.ts';
import {
  errorMessage,
  HostedApiError,
  hostedRequest,
  parseRetryAfterSeconds,
} from '../components/hosted/api-client.ts';
import {
  AGENT_HANDOFF_KEY,
  buildHandoffPayload,
  parseHandoffPayload,
  shouldShowGlobalDock,
} from '../lib/agent/dock.ts';
import nextConfig from '../next.config.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const SELF_PATH = fileURLToPath(import.meta.url);
const FRONTEND_ROOT = path.resolve(path.dirname(SELF_PATH), '..');
const APP_DIR = path.join(FRONTEND_ROOT, 'app');
const BUDGET_SCRIPT_PATH = path.join(FRONTEND_ROOT, 'scripts', 'audit-bundle-budgets.mjs');

const FORBIDDEN_BRACKETS_RE = new RegExp('[\\u3010\\u3011\\u300c\\u300d\\u300e\\u300f]', 'u');
const BARE_HEX6_RE = new RegExp('\\x23[0-9A-Fa-f]{6}\\b', 'u');
const CJK_RE = /[\u4e00-\u9fff]/u;

const SEVENTEEN_UI_ROUTE_ENTRIES = [
  'app/page.tsx',
  'app/login/page.tsx',
  'app/explore/page.tsx',
  'app/services/page.tsx',
  'app/projects/page.tsx',
  'app/projects/[projectId]/page.tsx',
  'app/knowledge/page.tsx',
  'app/preflight/page.tsx',
  'app/chronicle/page.tsx',
  'app/invites/page.tsx',
  'app/examples/bank-marketing/page.tsx',
  'app/s/[token]/page.tsx',
  'app/not-found.tsx',
  'app/global-error.tsx',
  'app/agent/workspace/page.tsx',
  'app/workspace/page.tsx',
  'app/agent/page.tsx',
];

function readFrontendText(relPosix) {
  return fs.readFileSync(path.join(FRONTEND_ROOT, ...relPosix.split('/')), 'utf8');
}

function parseSourceFile(relPosix) {
  const source = readFrontendText(relPosix);
  const kind = relPosix.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(relPosix, source, ts.ScriptTarget.Latest, true, kind);
  return { source, sf };
}

function collectStaticValueImports(relPosix) {
  const { sf } = parseSourceFile(relPosix);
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
      let hasNamedValue = false;
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          hasNamedValue = true;
        } else if (ts.isNamedImports(clause.namedBindings)) {
          hasNamedValue = clause.namedBindings.elements.some((el) => !el.isTypeOnly);
        }
      }
      if (hasDefault || hasNamedValue) {
        out.push(stmt.moduleSpecifier.text);
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      !stmt.isTypeOnly &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      let hasValue = true;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        hasValue = stmt.exportClause.elements.some((el) => !el.isTypeOnly);
      }
      if (hasValue) out.push(stmt.moduleSpecifier.text);
    }
  }
  return out;
}

function resolveLocalModule(fromRelPosix, specifier) {
  let baseRel = null;
  if (specifier.startsWith('@/')) {
    baseRel = path.posix.normalize(specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    baseRel = path.posix.normalize(path.posix.join(path.posix.dirname(fromRelPosix), specifier));
  } else {
    return null;
  }
  const candidates = [
    baseRel,
    `${baseRel}.ts`,
    `${baseRel}.tsx`,
    `${baseRel}.mjs`,
    `${baseRel}/index.ts`,
    `${baseRel}/index.tsx`,
  ];
  for (const cand of candidates) {
    const abs = path.join(FRONTEND_ROOT, ...cand.split('/'));
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return cand;
    }
  }
  return null;
}

function collectStaticValueClosure(entryRelPosixList) {
  const visited = new Set();
  const queue = [...entryRelPosixList];
  while (queue.length > 0) {
    const rel = queue.shift();
    if (!rel || visited.has(rel)) continue;
    visited.add(rel);
    if (!/\.(?:ts|tsx|mjs)$/u.test(rel)) continue;
    for (const spec of collectStaticValueImports(rel)) {
      const resolved = resolveLocalModule(rel, spec);
      if (resolved && !visited.has(resolved)) queue.push(resolved);
    }
  }
  return visited;
}

async function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function withSiteUrlEnv(nextVal, fn) {
  const hadKey = Object.prototype.hasOwnProperty.call(process.env, 'NEXT_PUBLIC_SITE_URL');
  const prevVal = process.env.NEXT_PUBLIC_SITE_URL;
  if (nextVal === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = nextVal;
  }
  try {
    return fn();
  } finally {
    if (hadKey) {
      process.env.NEXT_PUBLIC_SITE_URL = prevVal;
    } else {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    }
  }
}

function makeJsonResponse(bodyObj, status = 200, headersInit = {}) {
  return new Response(JSON.stringify(bodyObj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headersInit },
  });
}

function evalResolveMetadataBase(siteUrlEnv) {
  const { sf } = parseSourceFile('app/layout.tsx');
  let fnText = '';
  let defaultConstText = '';
  for (const stmt of sf.statements) {
    const raw = stmt.getText(sf);
    if (ts.isVariableStatement(stmt) && raw.includes('DEFAULT_SITE_URL')) {
      defaultConstText = raw;
    }
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'resolveMetadataBase') {
      fnText = raw;
    }
  }
  assert.ok(defaultConstText && fnText, 'app/layout.tsx must define DEFAULT_SITE_URL and resolveMetadataBase()');
  const transpiled = ts.transpileModule(`${defaultConstText}\n${fnText}\nresolveMetadataBase();`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const env = siteUrlEnv === undefined ? {} : { NEXT_PUBLIC_SITE_URL: siteUrlEnv };
  const result = vm.runInNewContext(transpiled, { URL, process: { env } });
  return result.href;
}

// ============================================================================
// Part I · GlobalAgentDock 极轻路径门卫与 GlobalAgentDockPanel 按需挂载 (01..06)
// ============================================================================

test('01. GlobalAgentDock.tsx remains an ultra-lightweight client route gate with minimal runtime imports', () => {
  const raw = readFrontendText('components/agent/GlobalAgentDock.tsx');
  const lines = raw.trimEnd().split('\n');
  assert.match(raw, /^['"]use client['"];/u);
  assert.ok(Buffer.byteLength(raw, 'utf8') <= 600, `GlobalAgentDock.tsx must stay <= 600 B, got ${Buffer.byteLength(raw, 'utf8')} B`);
  assert.ok(lines.length <= 25, `GlobalAgentDock.tsx must stay <= 25 lines, got ${lines.length}`);

  const runtimeImports = collectStaticValueImports('components/agent/GlobalAgentDock.tsx');
  assert.deepEqual(
    runtimeImports,
    ['next/dynamic', 'next/navigation', '@/lib/agent/dock'],
    'GlobalAgentDock.tsx must only value-import next/dynamic, next/navigation, and @/lib/agent/dock',
  );
});

test('02. GlobalAgentDock.tsx mounts GlobalAgentDockPanel via next/dynamic({ ssr: false }) behind shouldShowGlobalDock', () => {
  const { source } = parseSourceFile('components/agent/GlobalAgentDock.tsx');
  assert.match(
    source,
    /dynamic\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/GlobalAgentDockPanel['"]\s*\)\s*,\s*\{\s*ssr:\s*false\s*,?\s*\}\s*\)/u,
    'GlobalAgentDock.tsx must dynamically import ./GlobalAgentDockPanel with { ssr: false }',
  );
  assert.match(
    source,
    /if\s*\(\s*!shouldShowGlobalDock\(\s*pathname\s*\)\s*\)\s*return\s+null\s*;/u,
    'GlobalAgentDock.tsx must short-circuit to null before rendering GlobalAgentDockPanel on hidden routes',
  );
});

test('03. shouldShowGlobalDock enforces exact hidden-prefix short-circuit without false-positive prefix collisions', () => {
  for (const hiddenRoute of [
    '',
    null,
    undefined,
    '/agent',
    '/agent/workspace',
    '/login',
    '/login/verify',
    '/invites',
    '/invites/redeem',
    '/s',
    '/s/respondent_token_43_chars_long_example_0001',
  ]) {
    assert.equal(
      shouldShowGlobalDock(hiddenRoute),
      false,
      `shouldShowGlobalDock(${JSON.stringify(hiddenRoute)}) must return false`,
    );
  }

  for (const visibleRoute of [
    '/',
    '/explore',
    '/knowledge',
    '/chronicle',
    '/services',
    '/projects',
    '/projects/proj-1234',
    '/preflight',
    '/workspace',
    '/examples/bank-marketing',
  ]) {
    assert.equal(
      shouldShowGlobalDock(visibleRoute),
      true,
      `shouldShowGlobalDock(${JSON.stringify(visibleRoute)}) must return true (note /services must not collide with /s)`,
    );
  }
});

test('04. GlobalAgentDockPanel.tsx encapsulates heavy dock UI, BrandMark, commands, and CSS Module off the root shell', () => {
  const panelImports = collectStaticValueImports('components/agent/GlobalAgentDockPanel.tsx');
  for (const expectedSpec of [
    '@/components/brand/BrandMark',
    '@/components/knowledge/KnowledgeProvider',
    '@/lib/agent/commands',
    '@/lib/agent/dock',
    './GlobalAgentDock.module.css',
  ]) {
    assert.ok(
      panelImports.includes(expectedSpec),
      `GlobalAgentDockPanel.tsx should own ${expectedSpec} so GlobalAgentDock.tsx stays minimal`,
    );
  }
  assert.equal(
    panelImports.some((spec) => /(?:^|\/)agent\/router(?:\.ts)?$/u.test(spec)),
    false,
    'GlobalAgentDockPanel.tsx must keep @/lib/agent/router as import type + on-demand async import()',
  );
});

test('05. dock.ts handoff payload round-trips within TTL, trims whitespace, and rejects stale or malformed JSON', () => {
  assert.equal(AGENT_HANDOFF_KEY, 'evix.agent.handoff.v1');
  const now = 1_765_000_000_000;
  const payload = buildHandoffPayload('  检验中介效应显著性  ', now);
  assert.equal(parseHandoffPayload(payload, now + 500), '检验中介效应显著性');
  assert.equal(parseHandoffPayload(payload, now - 2_000), '检验中介效应显著性');
  assert.equal(parseHandoffPayload(payload, now + 120_001), null, 'Expired handoff (>120s) must return null');
  assert.equal(parseHandoffPayload(payload, now - 6_000), null, 'Far-future timestamp skew must return null');
  assert.equal(parseHandoffPayload(buildHandoffPayload('   ', now), now), null);
  assert.equal(parseHandoffPayload('{broken', now), null);
  assert.equal(parseHandoffPayload(null, now), null);
});

test('06. GlobalAgentDockPanel.tsx has 0 synchronous static reachability across all 17/17 App Router UI routes', () => {
  const leaks = [];
  for (const routeEntry of SEVENTEEN_UI_ROUTE_ENTRIES) {
    const closure = collectStaticValueClosure(['app/layout.tsx', routeEntry]);
    if (closure.has('components/agent/GlobalAgentDockPanel.tsx')) {
      leaks.push(routeEntry);
    }
  }
  assert.deepEqual(
    leaks,
    [],
    `GlobalAgentDockPanel.tsx must never enter synchronous initial route closures: ${leaks.join(', ')}`,
  );
});

// ============================================================================
// Part II · KnowledgeProvider 非阻塞空闲预热、清理与交互立即响应 (07..12)
// ============================================================================

test('07. KnowledgeProvider.tsx lazy-loads KnowledgeSyncRuntime and keeps knowledge-bundle off top-level imports', () => {
  const runtimeImports = collectStaticValueImports('components/knowledge/KnowledgeProvider.tsx');
  assert.equal(
    runtimeImports.some((spec) => /knowledge-bundle|KnowledgeSyncRuntime|catalog|katex/u.test(spec)),
    false,
    `KnowledgeProvider.tsx must not statically value-import heavy knowledge modules: ${runtimeImports.join(', ')}`,
  );
  const { source } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  assert.match(source, /lazy\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/KnowledgeSyncRuntime['"]\s*\)\s*\)/u);
  assert.match(source, /import\(\s*['"]\.\/knowledge-bundle['"]\s*\)/u);
});

test('08. KnowledgeProvider.tsx defers search client warmup via requestIdleCallback({ timeout: 2500 }) with cancelIdleCallback cleanup', () => {
  const { source } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  assert.match(
    source,
    /requestIdleCallback\(\s*warmOnIdle\s*,\s*\{\s*timeout:\s*2500\s*\}\s*\)/u,
    'KnowledgeProvider.tsx must schedule warmOnIdle via requestIdleCallback with { timeout: 2500 }',
  );
  assert.match(
    source,
    /cancelled\s*=\s*true\s*;\s*idleHost\.cancelIdleCallback\?\.\(\s*handle\s*\)/su,
    'KnowledgeProvider.tsx must mark cancelled = true and invoke cancelIdleCallback(handle) on cleanup',
  );
});

test('09. KnowledgeProvider.tsx provides a 600ms setTimeout fallback with clearTimeout cleanup when requestIdleCallback is absent', () => {
  const { source } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  assert.match(
    source,
    /window\.setTimeout\(\s*warmOnIdle\s*,\s*600\s*\)/u,
    'KnowledgeProvider.tsx must fall back to window.setTimeout(warmOnIdle, 600)',
  );
  assert.match(
    source,
    /cancelled\s*=\s*true\s*;\s*window\.clearTimeout\(\s*timer\s*\)/su,
    'KnowledgeProvider.tsx fallback branch must mark cancelled = true and clearTimeout(timer) on cleanup',
  );
});

test('10. KnowledgeProvider.tsx disposes searchClient on unmount while open/openSearch/search respond immediately without waiting for idle', () => {
  const { source } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  assert.match(
    source,
    /useEffect\(\s*\(\)\s*=>\s*\(\)\s*=>\s*\{\s*searchClient\.current\?\.dispose\(\)\s*;/su,
    'KnowledgeProvider.tsx must dispose searchClient.current on provider unmount',
  );
  // Verify user-triggered open, openSearch, and search invoke ensureSearchClient directly
  assert.match(source, /const\s+search\s*=\s*useCallback\([\s\S]*?await\s+ensureSearchClient\(\)/u);
  assert.match(source, /const\s+open\s*=\s*useCallback\([\s\S]*?void\s+ensureSearchClient\(\)[\s\S]*?setRuntimeRequested\(\s*true\s*\)/u);
  assert.match(source, /const\s+openSearch\s*=\s*useCallback\([\s\S]*?void\s+ensureSearchClient\(\)[\s\S]*?setRuntimeRequested\(\s*true\s*\)/u);
});

test('11. Behavioral simulation of KnowledgeProvider idle warmup scheduling verifies zero eager call, idle execution, and unmount cancellation', () => {
  const { source, sf } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  // Extract the exact idle-warmup effect body from KnowledgeProvider AST
  let idleEffectBody = null;
  function findIdleEffect(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'useEffect' &&
      node.arguments.length >= 2
    ) {
      const text = node.arguments[0].getText(sf);
      if (text.includes('requestIdleCallback') && text.includes('warmOnIdle')) {
        idleEffectBody = text;
      }
    }
    ts.forEachChild(node, findIdleEffect);
  }
  findIdleEffect(sf);
  assert.ok(idleEffectBody, 'Must locate requestIdleCallback warmup useEffect callback in KnowledgeProvider.tsx');
  assert.ok(source.includes('!visible || searchClient.current'));

  const jsFactory = ts.transpileModule(`const effectFn = ${idleEffectBody}; effectFn;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  // Case A: requestIdleCallback available — 0 synchronous calls on mount, 1 call on idle fire, 0 after cancel
  let ensureCallsA = 0;
  let scheduledIdleCb = null;
  let scheduledOpts = null;
  let cancelledHandle = null;
  const effectA = vm.runInNewContext(jsFactory, {
    visible: true,
    searchClient: { current: null },
    ensureSearchClient: () => {
      ensureCallsA += 1;
      return Promise.resolve();
    },
    window: {
      requestIdleCallback: (cb, opts) => {
        scheduledIdleCb = cb;
        scheduledOpts = opts;
        return 77;
      },
      cancelIdleCallback: (h) => {
        cancelledHandle = h;
      },
      setTimeout: () => {
        throw new Error('setTimeout should not run when requestIdleCallback exists');
      },
      clearTimeout: () => {},
    },
  });

  const cleanupA = effectA();
  assert.equal(ensureCallsA, 0, 'Mount must not synchronously call ensureSearchClient()');
  assert.equal(scheduledOpts?.timeout, 2500);
  cleanupA();
  assert.equal(cancelledHandle, 77, 'Cleanup must call cancelIdleCallback with the registered handle');
  scheduledIdleCb();
  assert.equal(ensureCallsA, 0, 'Cancelled idle callback must be a no-op even if invoked late');

  // Case B: Fallback setTimeout when requestIdleCallback is unavailable, firing normally when still mounted
  let ensureCallsB = 0;
  let timerCb = null;
  let timerDelay = null;
  let clearedTimer = null;
  const effectB = vm.runInNewContext(jsFactory, {
    visible: true,
    searchClient: { current: null },
    ensureSearchClient: () => {
      ensureCallsB += 1;
      return Promise.resolve();
    },
    window: {
      setTimeout: (cb, ms) => {
        timerCb = cb;
        timerDelay = ms;
        return 91;
      },
      clearTimeout: (id) => {
        clearedTimer = id;
      },
    },
  });
  const cleanupB = effectB();
  assert.equal(ensureCallsB, 0, 'Fallback mount must also remain non-blocking');
  assert.equal(timerDelay, 600);
  timerCb();
  assert.equal(ensureCallsB, 1, 'Idle fallback timer must warm searchClient once');
  cleanupB();
  assert.equal(clearedTimer, 91);
});

test('12. KnowledgeProvider.tsx skips idle warmup completely on non-research routes such as / and /login', () => {
  const { source } = parseSourceFile('components/knowledge/KnowledgeProvider.tsx');
  assert.match(
    source,
    /\[\s*['"]\/workspace['"]\s*,\s*['"]\/agent['"]\s*,\s*['"]\/knowledge['"]\s*,\s*['"]\/services['"]\s*,\s*['"]\/preflight['"]\s*\]\.includes\(\s*pathname\s*\)/u,
  );
  assert.match(source, /if\s*\(\s*!visible\s*\|\|\s*searchClient\.current\s*\)\s*return\s*;/u);
});

// ============================================================================
// Part III · AgentShell Composer 与 AgentShellColdOverlays 按需懒加载 (13..18)
// ============================================================================

test('13. AgentShell.tsx never top-level value-imports Composer, AgentShellColdOverlays, AgentModelConfigModal, or AgentShellSecondaryPanels', () => {
  const imports = collectStaticValueImports('components/agent/AgentShell.tsx');
  const forbidden = imports.filter((spec) =>
    /(?:^|\/)(?:Composer|AgentShellColdOverlays|AgentModelConfigModal|AgentShellSecondaryPanels|ComposerDeferredControls|AgentShellDeferredModals)(?:\.tsx?)?$/u.test(
      spec,
    ),
  );
  assert.deepEqual(
    forbidden,
    [],
    `AgentShell.tsx must keep Composer and cold overlay islands out of top-level value imports: ${forbidden.join(', ')}`,
  );
});

test('14. AgentShell.tsx mounts Composer via next/dynamic({ ssr: false }) with accessible Chinese role="status" placeholder', () => {
  const { source } = parseSourceFile('components/agent/AgentShell.tsx');
  assert.match(
    source,
    /const\s+Composer\s*=\s*dynamic\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/Composer['"]\s*\)\s*,\s*\{\s*ssr:\s*false\s*,\s*loading:\s*\(\)\s*=>\s*<div\s+role=["']status["']>\s*正在准备对话输入框\s*<\/div>\s*\}\s*\)/su,
    'AgentShell.tsx must dynamically load ./Composer with { ssr: false } and role="status" Chinese placeholder',
  );
});

test('15. AgentShell.tsx loads AgentShellColdOverlays via cachedLoader and dynamic({ ssr: false }) for all 3 cold islands', () => {
  const { source } = parseSourceFile('components/agent/AgentShell.tsx');
  assert.match(source, /const\s+loadColdOverlays\s*=\s*cachedLoader\(\s*\(\)\s*=>\s*import\(\s*['"]\.\/AgentShellColdOverlays['"]\s*\)\s*\)/u);
  for (const [localSym, exportedSym] of [
    ['AgentEmptyWorkbench', 'AgentColdEmptyWorkbench'],
    ['AgentTheaterOverlay', 'AgentColdTheaterOverlay'],
    ['AgentColdBrainModal', 'AgentColdBrainModal'],
  ]) {
    assert.match(
      source,
      new RegExp(
        `const\\s+${localSym}\\s*=\\s*dynamic\\(\\s*\\(\\)\\s*=>\\s*loadColdOverlays\\(\\)\\.then\\(\\s*m\\s*=>\\s*m\\.${exportedSym}\\s*\\)\\s*,\\s*\\{\\s*ssr:\\s*false`,
        'u',
      ),
      `AgentShell.tsx must bind ${localSym} via loadColdOverlays().then(m => m.${exportedSym}) with ssr: false`,
    );
  }
});

test('16. AgentShellColdOverlays.tsx isolates modal/workbench/theater local states and wraps inner views with dynamic({ ssr: false })', () => {
  const { source } = parseSourceFile('components/agent/AgentShellColdOverlays.tsx');
  assert.match(source, /^['"]use client['"];/u);

  const staticImports = collectStaticValueImports('components/agent/AgentShellColdOverlays.tsx');
  assert.deepEqual(
    staticImports,
    ['next/dynamic', 'react'],
    'AgentShellColdOverlays.tsx must only value-import next/dynamic and react at top level',
  );

  for (const sym of ['AgentColdBrainModal', 'AgentColdEmptyWorkbench', 'AgentColdTheaterOverlay']) {
    assert.match(source, new RegExp(`export\\s+function\\s+${sym}\\b`, 'u'));
  }
  assert.match(source, /import\(\s*['"]\.\/AgentModelConfigModal['"]\s*\)\.then\(\s*m\s*=>\s*m\.AgentModelConfigModal\s*\)/u);
  assert.match(source, /import\(\s*['"]\.\/AgentShellSecondaryPanels['"]\s*\)\.then\(\s*m\s*=>\s*m\.AgentEmptyWorkbench\s*\)/u);
  assert.match(source, /import\(\s*['"]\.\/AgentShellSecondaryPanels['"]\s*\)\.then\(\s*m\s*=>\s*m\.AgentTheaterOverlay\s*\)/u);
  assert.match(source, /import\(\s*['"]@\/lib\/agent\/agent-shell-cold-bridge['"]\s*\)/u);
});

test('17. AgentShell.tsx conditionally mounts AgentColdBrainModal, AgentTheaterOverlay, and AgentEmptyWorkbench only when active', () => {
  const { source } = parseSourceFile('components/agent/AgentShell.tsx');
  assert.match(
    source,
    /brainModalOpen\s*&&\s*<AgentColdBrainModal\b/u,
    'AgentColdBrainModal must only mount when brainModalOpen is true',
  );
  assert.match(
    source,
    /theaterConfig\.open\s*&&\s*<AgentTheaterOverlay\b/u,
    'AgentTheaterOverlay must only mount when theaterConfig.open is true',
  );
  assert.match(
    source,
    /!messages\.length\s*&&\s*!researchOpen\s*&&\s*\(\s*<AgentEmptyWorkbench\b/su,
    'AgentEmptyWorkbench must only mount when thread is empty and research drawer is closed',
  );
});

test('18. /agent synchronous route closure excludes Composer, AgentShellColdOverlays, AgentModelConfigModal, and AgentShellSecondaryPanels', () => {
  const agentClosure = collectStaticValueClosure(['app/layout.tsx', 'app/agent/page.tsx']);
  for (const deferredTarget of [
    'components/agent/Composer.tsx',
    'components/agent/AgentShellColdOverlays.tsx',
    'components/agent/AgentModelConfigModal.tsx',
    'components/agent/AgentShellSecondaryPanels.tsx',
  ]) {
    assert.equal(
      agentClosure.has(deferredTarget),
      false,
      `/agent initial synchronous closure must not contain ${deferredTarget}`,
    );
  }
});

// ============================================================================
// Part IV · api-client.ts 幂等单次重试、写操作零重试、AbortSignal 与 429 冷却提示 (19..33)
// ============================================================================

test('19. HostedApiError preserves status, code, message, and optional retryAfterSeconds alongside errorMessage helper', () => {
  const defaultErr = new HostedApiError(500, 'request_failed', '操作未完成，请核对当前状态。');
  assert.equal(defaultErr.name, 'HostedApiError');
  assert.equal(defaultErr.status, 500);
  assert.equal(defaultErr.code, 'request_failed');
  assert.equal(defaultErr.retryAfterSeconds, null);
  assert.equal(errorMessage(defaultErr), '操作未完成，请核对当前状态。');

  const rateErr = new HostedApiError(429, 'rate_limited', '请求频率过高，请约 12 秒后再试。', 12);
  assert.equal(rateErr.retryAfterSeconds, 12);
  assert.equal(errorMessage('non-error-value'), '操作未完成，当前内容已保留。');
});

test('20. parseRetryAfterSeconds parses integer and fractional seconds with ceiling rounding and 1s minimum clamp', () => {
  assert.equal(parseRetryAfterSeconds('1'), 1);
  assert.equal(parseRetryAfterSeconds('15'), 15);
  assert.equal(parseRetryAfterSeconds('  42  '), 42);
  assert.equal(parseRetryAfterSeconds('2.1'), 3);
  assert.equal(parseRetryAfterSeconds('0.05'), 1);
  assert.equal(parseRetryAfterSeconds('0'), 1);
  assert.equal(parseRetryAfterSeconds('+9'), 9);
});

test('21. parseRetryAfterSeconds rejects negative/garbage strings and clamps extreme values to 86400s (24h)', () => {
  assert.equal(parseRetryAfterSeconds('-1'), null);
  assert.equal(parseRetryAfterSeconds('-0.5'), null);
  assert.equal(parseRetryAfterSeconds(''), null);
  assert.equal(parseRetryAfterSeconds('   '), null);
  assert.equal(parseRetryAfterSeconds(null), null);
  assert.equal(parseRetryAfterSeconds(undefined), null);
  assert.equal(parseRetryAfterSeconds('not-a-date-or-number'), null);
  assert.equal(parseRetryAfterSeconds('1234567'), 86_400);
});

test('22. parseRetryAfterSeconds parses RFC 9110 HTTP-date and ISO-8601 timestamps with past/max clamping', () => {
  const nowMs = Date.parse('Wed, 02 Dec 2026 14:00:00 GMT');
  assert.equal(parseRetryAfterSeconds('Wed, 02 Dec 2026 14:00:25 GMT', nowMs), 25);
  assert.equal(parseRetryAfterSeconds('2026-12-02T14:00:08.200Z', nowMs), 9);
  // Already-past HTTP-date clamps to 1 second instead of negative or null
  assert.equal(parseRetryAfterSeconds('Wed, 02 Dec 2026 13:59:40 GMT', nowMs), 1);
  // Far-future HTTP-date (> 24h) clamps to 86,400 seconds
  assert.equal(parseRetryAfterSeconds('Sat, 05 Dec 2026 14:00:00 GMT', nowMs), 86_400);
  assert.equal(parseRetryAfterSeconds('Wed, 99 Dec 2026 99:99:99 GMT', nowMs), null);
});

test('23. parseRetryAfterSeconds extracts Retry-After from native Headers and custom header-like readers', () => {
  const nativeHeaders = new Headers({ 'retry-after': '19' });
  assert.equal(parseRetryAfterSeconds(nativeHeaders), 19);
  assert.equal(parseRetryAfterSeconds(new Headers()), null);

  const customReader = {
    get(name) {
      return name.toLowerCase() === 'retry-after' ? '33' : null;
    },
  };
  assert.equal(parseRetryAfterSeconds(customReader), 33);
});

test('24. hostedRequest automatically retries idempotent GET once on transient network rejection and succeeds on 2nd attempt', async () => {
  const calls = [];
  const startedAt = Date.now();
  const payload = await withMockFetch(
    async (url, init) => {
      calls.push({ url, method: init?.method });
      if (calls.length === 1) {
        throw new TypeError('network socket hang up');
      }
      return makeJsonResponse({ ok: true, items: ['p1', 'p2'] }, 200);
    },
    () => hostedRequest('/api/projects'),
  );
  const elapsedMs = Date.now() - startedAt;
  assert.equal(calls.length, 2, 'Idempotent GET must retry exactly once on transient network error');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[1].method, 'GET');
  assert.ok(elapsedMs >= 240, `Expected ~300ms backoff before single retry, measured ${elapsedMs}ms`);
  assert.deepEqual(payload, { ok: true, items: ['p1', 'p2'] });
});

test('25. hostedRequest automatically retries idempotent HEAD once on transient network rejection and returns undefined on 204', async () => {
  let attempts = 0;
  const result = await withMockFetch(
    async (_url, init) => {
      attempts += 1;
      assert.equal(init?.method, 'HEAD');
      if (attempts === 1) {
        throw new TypeError('transient DNS reset');
      }
      return new Response(null, { status: 204 });
    },
    () => hostedRequest('/api/health', { method: 'head' }),
  );
  assert.equal(attempts, 2, 'Idempotent HEAD must retry once and recover');
  assert.equal(result, undefined);
});

test('26. hostedRequest stops after 1 retry (2 total attempts) when idempotent GET fails twice consecutively', async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      withMockFetch(
        async () => {
          attempts += 1;
          throw new TypeError('persistent offline failure');
        },
        () => hostedRequest('/api/session'),
      ),
    (err) => {
      assert.ok(err instanceof HostedApiError);
      assert.equal(err.status, 0);
      assert.equal(err.code, 'network_outcome_unknown');
      assert.match(err.message, /连接未完成，操作结果尚不明确/u);
      return true;
    },
  );
  assert.equal(attempts, 2, 'Idempotent GET must stop after 1 retry (exact 2 attempts total)');
});

test('27. hostedRequest enforces STRICT 0 automatic retries for mutating POST, PUT, PATCH, and DELETE requests', async () => {
  for (const writeMethod of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    let attempts = 0;
    await assert.rejects(
      () =>
        withMockFetch(
          async (_url, init) => {
            attempts += 1;
            assert.equal(init?.method, writeMethod);
            throw new TypeError(`network drop during ${writeMethod}`);
          },
          () =>
            hostedRequest('/api/projects', {
              method: writeMethod,
              body: writeMethod === 'DELETE' ? undefined : { name: '调研项目' },
              csrfToken: 'csrf-tok-1',
            }),
        ),
      (err) => {
        assert.ok(err instanceof HostedApiError);
        assert.equal(err.status, 0);
        assert.equal(err.code, 'network_outcome_unknown');
        assert.match(err.message, /当前内容已保留/u);
        return true;
      },
    );
    assert.equal(attempts, 1, `Mutating ${writeMethod} must NEVER auto-retry (expected 1 call, got ${attempts})`);
  }
});

test('28. hostedRequest treats any request carrying a body as non-idempotent with 0 automatic retries', async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      withMockFetch(
        async () => {
          attempts += 1;
          throw new TypeError('dropped connection');
        },
        () => hostedRequest('/api/projects', { method: 'GET', body: { probe: 1 } }),
      ),
    (err) => err instanceof HostedApiError && err.code === 'network_outcome_unknown',
  );
  assert.equal(attempts, 1, 'Requests with payload body must never auto-retry');
});

test('29. hostedRequest performs 0 retries when caller AbortSignal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort(new Error('caller cancelled'));
  let attempts = 0;
  const startedAt = Date.now();
  await assert.rejects(
    () =>
      withMockFetch(
        async (_url, init) => {
          attempts += 1;
          if (init?.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          return makeJsonResponse({ unexpected: true });
        },
        () => hostedRequest('/api/projects', { method: 'GET', signal: controller.signal }),
      ),
    (err) => err instanceof HostedApiError && err.code === 'network_outcome_unknown',
  );
  assert.equal(attempts, 1);
  assert.ok(Date.now() - startedAt < 180, 'Pre-aborted GET must not enter 300ms retry sleep');
});

test('30. hostedRequest immediately aborts backoff timer with 0 second fetch when AbortSignal fires mid-wait', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const startedAt = Date.now();
  const abortTimer = setTimeout(() => controller.abort(new Error('user navigated away')), 40);
  try {
    await assert.rejects(
      () =>
        withMockFetch(
          async () => {
            attempts += 1;
            throw new TypeError('initial transient error');
          },
          () => hostedRequest('/api/projects', { method: 'GET', signal: controller.signal }),
        ),
      (err) => err instanceof HostedApiError && err.code === 'network_outcome_unknown',
    );
  } finally {
    clearTimeout(abortTimer);
  }
  assert.equal(attempts, 1, 'Aborting during 300ms backoff must prevent the 2nd fetch call');
  assert.ok(Date.now() - startedAt < 250, 'AbortSignal must interrupt backoff sleep immediately');
});

test('31. hostedRequest surfaces retryAfterSeconds and Chinese cooldown copy on 429 JSON responses', async () => {
  await assert.rejects(
    () =>
      withMockFetch(
        async () =>
          makeJsonResponse(
            { error: { code: 'auth_rate_limited', message: '发送过于频繁' } },
            429,
            { 'Retry-After': '18' },
          ),
        () => hostedRequest('/api/auth/code', { method: 'POST', body: { email: 'team@evix.ac.cn' } }),
      ),
    (err) => {
      assert.ok(err instanceof HostedApiError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'auth_rate_limited');
      assert.equal(err.retryAfterSeconds, 18);
      assert.equal(err.message, '请求频率过高，请约 18 秒后再试。');
      return true;
    },
  );

  // Preserve custom server Chinese message when it already embeds the exact retryAfterSeconds number
  await assert.rejects(
    () =>
      withMockFetch(
        async () =>
          makeJsonResponse(
            { error: { code: 'rate_limited', message: '验证码请求过快，请等待 25 秒后重试。' } },
            429,
            { 'Retry-After': '25' },
          ),
        () => hostedRequest('/api/auth/code', { method: 'POST', body: { email: 'team@evix.ac.cn' } }),
      ),
    (err) => {
      assert.ok(err instanceof HostedApiError);
      assert.equal(err.status, 429);
      assert.equal(err.retryAfterSeconds, 25);
      assert.equal(err.message, '验证码请求过快，请等待 25 秒后重试。');
      return true;
    },
  );
});

test('32. hostedRequest handles non-JSON / gateway 429 responses cleanly with and without Retry-After header', async () => {
  await assert.rejects(
    () =>
      withMockFetch(
        async () => new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '7' } }),
        () => hostedRequest('/api/projects'),
      ),
    (err) => {
      assert.ok(err instanceof HostedApiError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'rate_limited');
      assert.equal(err.retryAfterSeconds, 7);
      assert.equal(err.message, '请求频率过高，请约 7 秒后再试。');
      return true;
    },
  );

  await assert.rejects(
    () =>
      withMockFetch(
        async () => new Response('', { status: 429 }),
        () => hostedRequest('/api/projects'),
      ),
    (err) => {
      assert.ok(err instanceof HostedApiError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'rate_limited');
      assert.equal(err.retryAfterSeconds, null);
      assert.equal(err.message, '请求频率过高，请稍后再试。');
      return true;
    },
  );
});

test('33. hostedRequest enforces path origin guards, maxBytes ceiling, and duplicate-member JSON rejection', async () => {
  await assert.rejects(() => hostedRequest('https://evil.example/api/projects'), /不支持的接口/u);
  await assert.rejects(() => hostedRequest('/projects'), /不支持的接口/u);
  await assert.rejects(() => hostedRequest('/api/projects', { maxBytes: 0 }), /接口读取上限无效/u);
  await assert.rejects(() => hostedRequest('/api/projects', { timeoutMs: 0 }), /接口等待上限无效/u);

  // Oversized response body (> maxBytes)
  await assert.rejects(
    () =>
      withMockFetch(
        async () => new Response(JSON.stringify({ pad: 'x'.repeat(512) }), { status: 200 }),
        () => hostedRequest('/api/projects', { maxBytes: 64 }),
      ),
    (err) => err instanceof HostedApiError && err.code === 'invalid_server_receipt',
  );

  // Duplicate JSON key rejection via @evix/shared rejectDuplicateMembers
  await assert.rejects(
    () =>
      withMockFetch(
        async () => new Response('{"role":"viewer","role":"admin"}', { status: 200 }),
        () => hostedRequest('/api/projects'),
      ),
    (err) => err instanceof HostedApiError && err.code === 'invalid_server_receipt',
  );
});

// ============================================================================
// Part V · SEO metadataBase / sitemap / robots、追踪排除与首屏预算门禁 (34..48)
// ============================================================================

test('34. app/layout.tsx exports metadata.metadataBase wired to resolveMetadataBase() with canonical default https://evix.ac.cn', () => {
  const { source } = parseSourceFile('app/layout.tsx');
  assert.match(source, /const\s+DEFAULT_SITE_URL\s*=\s*['"]https:\/\/evix\.ac\.cn['"]/u);
  assert.match(source, /metadataBase:\s*resolveMetadataBase\(\)/u);
});

test('35. resolveMetadataBase() in app/layout.tsx normalizes valid public origins and rejects credentials or unsafe schemes', () => {
  assert.equal(evalResolveMetadataBase(undefined), 'https://evix.ac.cn/');
  assert.equal(evalResolveMetadataBase('   '), 'https://evix.ac.cn/');
  assert.equal(
    evalResolveMetadataBase('https://survey.example.edu.cn/sub/path?ref=1'),
    'https://survey.example.edu.cn/',
  );
  assert.equal(
    evalResolveMetadataBase('https://admin:secret@survey.example.edu.cn'),
    'https://evix.ac.cn/',
    'resolveMetadataBase() must reject embedded URL credentials',
  );
  assert.equal(evalResolveMetadataBase('javascript:alert(1)'), 'https://evix.ac.cn/');
  assert.equal(evalResolveMetadataBase('not a valid url'), 'https://evix.ac.cn/');
});

test('36. app/sitemap.ts exports exact 5 public routes with canonical domain and Descending Priority Hierarchy', () => {
  const entries = withSiteUrlEnv(undefined, () => sitemap());
  assert.equal(entries.length, 5, 'sitemap() must expose exact 5 public routes');
  assert.deepEqual(
    entries.map((e) => e.url),
    [
      'https://evix.ac.cn/',
      'https://evix.ac.cn/explore',
      'https://evix.ac.cn/knowledge',
      'https://evix.ac.cn/chronicle',
      'https://evix.ac.cn/examples/bank-marketing',
    ],
  );
  assert.deepEqual(
    entries.map((e) => e.priority),
    [1.0, 0.9, 0.85, 0.8, 0.8],
  );
  for (const item of entries) {
    assert.ok(['weekly', 'monthly'].includes(item.changeFrequency));
  }
});

test('37. app/sitemap.ts leaks zero private workspace, respondent survey, auth, or API routes', () => {
  const entries = withSiteUrlEnv(undefined, () => sitemap());
  const urls = entries.map((e) => new URL(e.url).pathname);
  const forbiddenPrefixes = [
    '/agent',
    '/workspace',
    '/projects',
    '/services',
    '/preflight',
    '/invites',
    '/login',
    '/s',
    '/api',
    '/_next',
  ];
  for (const pathname of urls) {
    for (const prefix of forbiddenPrefixes) {
      assert.equal(
        pathname === prefix || pathname.startsWith(`${prefix}/`),
        false,
        `sitemap() must never expose private path ${pathname} (matched ${prefix})`,
      );
    }
  }
});

test('38. app/sitemap.ts honors valid public NEXT_PUBLIC_SITE_URL while rejecting localhost/loopback and credentialed URLs', () => {
  const custom = withSiteUrlEnv('https://evix.edu.cn/nested?ignored=1', () => sitemap());
  assert.equal(custom[0].url, 'https://evix.edu.cn/');
  assert.equal(custom[4].url, 'https://evix.edu.cn/examples/bank-marketing');

  for (const unsafeOrigin of [
    'http://localhost:3190',
    'http://127.0.0.1:3190',
    'http://0.0.0.0:3000',
    'http://[::1]:3000',
    'https://user:pw@evix.edu.cn',
    'ftp://evix.edu.cn',
  ]) {
    const fallback = withSiteUrlEnv(unsafeOrigin, () => sitemap());
    assert.equal(
      fallback[0].url,
      'https://evix.ac.cn/',
      `sitemap() must reject ${unsafeOrigin} and fall back to https://evix.ac.cn/`,
    );
  }
});

test('39. public/robots.txt declares Sitemap: https://evix.ac.cn/sitemap.xml, 5 Allow + 10 Disallow rules, and zero app/robots.* conflict', () => {
  for (const conflictName of ['robots.ts', 'robots.tsx', 'robots.js', 'robots.mjs', 'robots.txt']) {
    assert.equal(
      fs.existsSync(path.join(APP_DIR, conflictName)),
      false,
      `app/${conflictName} must not coexist with public/robots.txt`,
    );
  }

  const robotsRaw = readFrontendText('public/robots.txt');
  assert.match(
    robotsRaw,
    /^Sitemap:\s*https:\/\/evix\.ac\.cn\/sitemap\.xml\s*$/mu,
    'public/robots.txt must declare Sitemap: https://evix.ac.cn/sitemap.xml',
  );

  const lines = robotsRaw
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const allows = lines.filter((l) => /^Allow:/iu.test(l)).map((l) => l.replace(/^Allow:\s*/iu, ''));
  const disallows = lines.filter((l) => /^Disallow:/iu.test(l)).map((l) => l.replace(/^Disallow:\s*/iu, ''));

  assert.deepEqual(allows, ['/', '/explore', '/knowledge', '/chronicle', '/examples']);
  assert.deepEqual(disallows, [
    '/api/',
    '/agent/',
    '/workspace/',
    '/projects/',
    '/services/',
    '/preflight/',
    '/invites/',
    '/s/',
    '/login/',
    '/_next/',
  ]);
});

test('40. next.config.ts configures outputFileTracingExcludes to block backend, .pytest_cache, .venv, and __pycache__ tracing', () => {
  assert.equal(nextConfig.output, 'standalone');
  assert.ok(
    nextConfig.outputFileTracingExcludes && typeof nextConfig.outputFileTracingExcludes === 'object',
    'nextConfig.outputFileTracingExcludes must be configured',
  );
  const wildcardExcludes = nextConfig.outputFileTracingExcludes['*'];
  assert.ok(Array.isArray(wildcardExcludes), 'outputFileTracingExcludes["*"] must be an array of glob patterns');
  for (const requiredGlob of [
    '**/apps/backend/**',
    '**/.pytest_cache/**',
    '**/.venv/**',
    '**/__pycache__/**',
  ]) {
    assert.ok(
      wildcardExcludes.includes(requiredGlob),
      `outputFileTracingExcludes["*"] must exclude "${requiredGlob}"`,
    );
  }
});

test('41. next.config.ts preserves headers(), rewrites(), and client webpack IgnorePlugin alongside outputFileTracingExcludes', async () => {
  assert.equal(typeof nextConfig.headers, 'function');
  assert.equal(typeof nextConfig.rewrites, 'function');
  assert.equal(typeof nextConfig.webpack, 'function');

  const rules = await nextConfig.headers();
  assert.equal(rules.length, 3);
  const rewrites = await nextConfig.rewrites();
  assert.equal(rewrites.afterFiles.length, 1);
  assert.match(rewrites.afterFiles[0].source, /\(\?!cases\(/u);

  const clientPlugins = [];
  class MockIgnorePlugin {
    constructor(opts) {
      this.opts = opts;
    }
  }
  nextConfig.webpack({ plugins: clientPlugins }, { isServer: false, webpack: { IgnorePlugin: MockIgnorePlugin } });
  assert.equal(clientPlugins.length, 1);
  assert.ok(clientPlugins[0].opts.resourceRegExp.test('node:fs'));
  assert.ok(clientPlugins[0].opts.resourceRegExp.test('node:https'));
});

test('42. audit-bundle-budgets.mjs tightens all 17 Wave 48 route ceilings (<= 825 KB overall, <= 670 KB non-agent, <= 620 KB /preflight & /agent/workspace)', () => {
  const budgetSrc = fs.readFileSync(BUDGET_SCRIPT_PATH, 'utf8');
  const specMatch = budgetSrc.match(/const\s+ROUTE_SPECS\s*=\s*\[([\s\S]*?)\];/u);
  assert.ok(specMatch, 'Missing ROUTE_SPECS in audit-bundle-budgets.mjs');

  const expectedCeilings = new Map([
    ['/', 645.0],
    ['/login', 650.0],
    ['/explore', 670.0],
    ['/services', 670.0],
    ['/projects', 650.0],
    ['/projects/[projectId]', 660.0],
    ['/knowledge', 655.0],
    ['/preflight', 620.0],
    ['/chronicle', 655.0],
    ['/invites', 650.0],
    ['/examples/bank-marketing', 620.0],
    ['/s/[token]', 670.0],
    ['/_not-found', 620.0],
    ['/_global-error', 586.0],
    ['/agent/workspace', 620.0],
    ['/workspace', 670.0],
    ['/agent', 825.0],
  ]);

  const actualCeilings = new Map();
  for (const objMatch of specMatch[1].matchAll(/\{([^{}]+)\}/gu)) {
    const body = objMatch[1];
    const r = body.match(/\broute:\s*['"]([^'"]+)['"]/u);
    const b = body.match(/\bbudgetRawKb:\s*([0-9.]+)/u);
    if (r && b) actualCeilings.set(r[1], Number(b[1]));
  }

  assert.equal(actualCeilings.size, 17);
  for (const [route, expectedKb] of expectedCeilings.entries()) {
    assert.equal(
      actualCeilings.get(route),
      expectedKb,
      `Route ${route} budgetRawKb expected ${expectedKb} KB, got ${actualCeilings.get(route)} KB`,
    );
  }
});

test('43. audit-bundle-budgets.mjs records Wave 48 measured baselines strictly below tightened budgets across all 17 routes', () => {
  const budgetSrc = fs.readFileSync(BUDGET_SCRIPT_PATH, 'utf8');
  const specMatch = budgetSrc.match(/const\s+ROUTE_SPECS\s*=\s*\[([\s\S]*?)\];/u);
  assert.ok(specMatch);

  let parsedCount = 0;
  for (const objMatch of specMatch[1].matchAll(/\{([^{}]+)\}/gu)) {
    const body = objMatch[1];
    const r = body.match(/\broute:\s*['"]([^'"]+)['"]/u)?.[1];
    const w45 = body.match(/\bwave45BaselineRawKb:\s*([0-9.]+)/u)?.[1];
    const w48 = body.match(/\bwave48BaselineRawKb:\s*([0-9.]+)/u)?.[1];
    const budget = body.match(/\bbudgetRawKb:\s*([0-9.]+)/u)?.[1];
    assert.ok(r && w45 && w48 && budget, `Route entry missing wave45/wave48/budget fields: ${body}`);
    const w48Num = Number(w48);
    const budgetNum = Number(budget);
    assert.ok(w48Num < budgetNum, `Route ${r} wave48BaselineRawKb (${w48Num}) must be < budgetRawKb (${budgetNum})`);
    if (r !== '/agent') {
      assert.ok(w48Num < 660.0, `Non-agent route ${r} Wave 48 baseline (${w48Num}) must be < 660.0 KB`);
    } else {
      assert.ok(w48Num < 825.0, `/agent Wave 48 baseline (${w48Num}) must be < 825.0 KB`);
    }
    parsedCount += 1;
  }
  assert.equal(parsedCount, 17);
});

test('44. audit-bundle-budgets.mjs --self-test passes and preserves both Wave 48 and legacy summary flags', () => {
  const stdout = execFileSync(process.execPath, [BUDGET_SCRIPT_PATH, '--self-test'], {
    encoding: 'utf8',
  });
  const out = JSON.parse(stdout);
  assert.equal(out.status, 'pass');
  assert.equal(out.mode, 'self-test');
  assert.equal(out.routeCount, 17);
  assert.equal(out.crmCoverageComplete, true);

  // New Wave 48 tightened flags
  for (const w48Flag of [
    'allSeventeenRoutesSub825Kb',
    'agentSub825Kb',
    'preflightSub620Kb',
    'homeSub645Kb',
    'agentWorkspaceSub620Kb',
    'workspaceSub670Kb',
    'sixteenOfSeventeenSub660Kb',
    'sixteenOfSeventeenSub670Kb',
  ]) {
    assert.equal(out[w48Flag], true, `--self-test must output ${w48Flag}: true`);
  }

  // Backward-compatible historical flags
  for (const legacyFlag of [
    'allSeventeenRoutesSub844Kb',
    'allSeventeenRoutesSub860Kb',
    'allSeventeenRoutesSub900Kb',
    'agentSub844Kb',
    'agentSub860Kb',
    'preflightSub635Kb',
    'preflightSub645Kb',
    'homeSub658Kb',
    'agentWorkspaceSub630Kb',
    'workspaceSub682Kb',
    'sixteenOfSeventeenSub682Kb',
    'sixteenOfSeventeenSub700Kb',
  ]) {
    assert.equal(out[legacyFlag], true, `--self-test must preserve historical flag ${legacyFlag}: true`);
  }
});

test('45. live .next build (when present) satisfies all tightened Wave 48 bundle budgets with 0 violations', () => {
  const buildManifestPath = path.join(FRONTEND_ROOT, '.next', 'build-manifest.json');
  if (!fs.existsSync(buildManifestPath)) {
    return;
  }
  const stdout = execFileSync(process.execPath, [BUDGET_SCRIPT_PATH], { encoding: 'utf8' });
  const report = JSON.parse(stdout);
  assert.equal(report.status, 'pass');
  assert.equal(report.routeCount, 17);
  assert.equal(report.allSeventeenRoutesSub825Kb, true);
  assert.equal(report.agentSub825Kb, true);
  assert.equal(report.sixteenOfSeventeenSub660Kb, true);
  assert.equal(report.sixteenOfSeventeenSub670Kb, true);
  assert.equal(report.homeSub645Kb, true);
  assert.equal(report.preflightSub620Kb, true);
  assert.equal(report.agentWorkspaceSub620Kb, true);
  assert.equal(report.workspaceSub670Kb, true);
  assert.equal(report.allSeventeenRoutesSub844Kb, true);
  assert.equal(report.sixteenOfSeventeenSub682Kb, true);
  assert.deepEqual(report.violations, []);
});

test('46. Wave 48 performance, SEO, and resilience modules enforce BOM-free pure LF and clean Chinese user copy', () => {
  const checkedRelPaths = [
    'next.config.ts',
    'scripts/audit-bundle-budgets.mjs',
    'components/agent/GlobalAgentDock.tsx',
    'components/agent/GlobalAgentDockPanel.tsx',
    'components/knowledge/KnowledgeProvider.tsx',
    'components/agent/AgentShellColdOverlays.tsx',
    'components/hosted/api-client.ts',
    'app/layout.tsx',
    'app/sitemap.ts',
    'public/robots.txt',
  ];

  for (const rel of checkedRelPaths) {
    const buf = fs.readFileSync(path.join(FRONTEND_ROOT, ...rel.split('/')));
    assert.equal(buf.includes(0x0d), false, `${rel} must use pure LF line endings (crlf=false)`);
    assert.equal(
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      false,
      `${rel} must not contain UTF-8 BOM`,
    );
    const text = buf.toString('utf8');
    assert.equal(FORBIDDEN_BRACKETS_RE.test(text), false, `${rel} must not contain forbidden literal brackets`);
    assert.equal(BARE_HEX6_RE.test(text), false, `${rel} must not contain bare 6-digit hex color literals`);
  }

  // User-facing messages in api-client.ts and AgentShellColdOverlays.tsx must be Chinese
  const overlaysSrc = readFrontendText('components/agent/AgentShellColdOverlays.tsx');
  for (const match of overlaysSrc.matchAll(/<p\s+role=["']status["']>([^<]+)<\/p>/gu)) {
    assert.match(match[1], CJK_RE);
  }
});

test('47. CI-FE-64 guard file self-enforces BOM-free pure LF, zero bare hex literals, zero forbidden brackets, and zero .only/.skip/.todo', () => {
  const buf = fs.readFileSync(SELF_PATH);
  assert.equal(buf.includes(0x0d), false, 'CI-FE-64 must use pure LF without CRLF');
  assert.equal(
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
    false,
    'CI-FE-64 must not contain UTF-8 BOM',
  );
  const src = buf.toString('utf8');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(src), false, 'CI-FE-64 must not contain literal forbidden brackets');
  assert.equal(BARE_HEX6_RE.test(src), false, 'CI-FE-64 must not contain bare 6-digit hex color literals');
  assert.doesNotMatch(src, /\b(?:test|it|describe)\.(?:only|skip|todo)\s*\(/u);
});

test('48. CI-FE-64 locks >= 48 independent top-level test(...) blocks (exceeding the >= 40 minimum contract)', () => {
  const src = fs.readFileSync(SELF_PATH, 'utf8');
  const sf = ts.createSourceFile(path.basename(SELF_PATH), src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let topLevelTests = 0;
  for (const stmt of sf.statements) {
    if (
      ts.isExpressionStatement(stmt) &&
      ts.isCallExpression(stmt.expression) &&
      ts.isIdentifier(stmt.expression.expression) &&
      stmt.expression.expression.text === 'test'
    ) {
      topLevelTests += 1;
    }
  }
  assert.ok(topLevelTests >= 48, `Expected >= 48 top-level test(...) blocks in CI-FE-64, found ${topLevelTests}`);
});
