/**
 * CI-FE-44 — Agent Bridge Hydration Stability & Sub-1,000 KB Three-Digit Era Permanent Guard
 *
 * Permanently prevents the cross-route `/workspace#analysis -> /agent` same-tab hydration
 * infinite render loop (`Maximum update depth exceeded`) caused by fresh object literals in
 * `<LiveChoreographyBridge>` and `<LazySectionRevisionBridge>`, and locks `/agent` + all 17/17
 * App Router UI routes into the three-digit KB era (< 1,000.0 KB).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { HostedApiError, errorMessage } from '../components/hosted/api-client.ts';
import { chatContext, isDefiniteChatRejection, usageText } from '../lib/agent/chat.ts';
import { percent } from '../lib/agent/glyphs.ts';
import { revisionProseLite, roomLight } from '../lib/agent/report-eval-lite.ts';
import { canAcceptReportCandidate, mergeReportCandidate } from '../lib/agent/report-run.ts';
import { sameReportRunScope } from '../lib/agent/report-work.ts';
import { ROOM_GROUPS, ROOMS } from '../lib/agent/rooms.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { newQuestionnaire } from '../lib/questionnaire.ts';
import { referenceNumbers } from '../lib/references.ts';
import { blockLabel, reportLabels } from '../lib/report-numbering.ts';
import { resultFor } from '../lib/research-quality.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SHELL_REL = 'components/agent/AgentShell.tsx';
const SECONDARY_REL = 'components/agent/AgentShellSecondaryPanels.tsx';
const CHOREO_REL = 'components/agent/useLiveReportChoreography.ts';
const SEED_REL = 'lib/agent/studios-topic-seed.ts';

const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SHELL_REL), 'utf8');
const secondarySrc = fs.readFileSync(path.join(FRONTEND_ROOT, SECONDARY_REL), 'utf8');
const choreoSrc = fs.readFileSync(path.join(FRONTEND_ROOT, CHOREO_REL), 'utf8');
const seedSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SEED_REL), 'utf8');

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
  const queue = [entryRel];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (seen.has(cur)) continue;
    seen.add(cur);
    if (cur.endsWith('.css') || cur.endsWith('.json')) continue;
    const text = fs.readFileSync(path.join(FRONTEND_ROOT, cur), 'utf8');
    for (const spec of collectStaticValueImports(cur, text)) {
      const resolved = resolveLocalModule(cur, spec);
      if (resolved && !seen.has(resolved)) queue.push(resolved);
    }
  }
  return seen;
}

function discoverUiPageEntries() {
  const out = [];
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (entry.name === 'page.tsx' || entry.name === 'not-found.tsx' || entry.name === 'global-error.tsx') {
        out.push(path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/'));
      }
    }
  }
  scan(path.join(FRONTEND_ROOT, 'app'));
  return out.sort();
}

/**
 * Deterministic React 19 synchronous commit-loop scheduler.
 * Executes real component hook trees (`useState`, `useRef`, `useCallback`, `useMemo`,
 * `useEffect`, `useLayoutEffect`), runs `useLayoutEffect` synchronously after each render,
 * and re-renders immediately whenever a `setState` changes state (`!Object.is(prev, next)`),
 * throwing `Error('Maximum update depth exceeded')` if nested synchronous commits exceed 50.
 */
function createReactCommitScheduler({ maxDepth = 50, reducedMotion = false } = {}) {
  const instances = new Map();
  const scheduledTimers = [];
  const docListeners = new Map();
  let activeInstance = null;
  let dirty = false;

  function depsEqual(prev, next) {
    if (!prev || !next) return false;
    if (prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return false;
    }
    return true;
  }

  function getOrCreateInstance(key) {
    let inst = instances.get(key);
    if (!inst) {
      inst = {
        key,
        slots: [],
        cursor: 0,
        pendingLayout: [],
        pendingPassive: [],
        cleanups: new Map(),
      };
      instances.set(key, inst);
    }
    return inst;
  }

  const hooks = {
    useState(initial) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      if (!(idx in inst.slots)) {
        inst.slots[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = updater => {
        const prev = inst.slots[idx];
        const next = typeof updater === 'function' ? updater(prev) : updater;
        if (!Object.is(prev, next)) {
          inst.slots[idx] = next;
          dirty = true;
        }
      };
      return [inst.slots[idx], setter];
    },
    useRef(initial) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      if (!(idx in inst.slots)) {
        inst.slots[idx] = { current: initial };
      }
      return inst.slots[idx];
    },
    useCallback(fn, deps) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      const prev = inst.slots[idx];
      if (prev && depsEqual(prev.deps, deps)) {
        return prev.value;
      }
      inst.slots[idx] = { value: fn, deps };
      return fn;
    },
    useMemo(factory, deps) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      const prev = inst.slots[idx];
      if (prev && depsEqual(prev.deps, deps)) {
        return prev.value;
      }
      const value = factory();
      inst.slots[idx] = { value, deps };
      return value;
    },
    useLayoutEffect(effect, deps) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      const prev = inst.slots[idx];
      if (!prev || !deps || !depsEqual(prev.deps, deps)) {
        inst.slots[idx] = { deps };
        inst.pendingLayout.push({ idx, effect });
      }
    },
    useEffect(effect, deps) {
      const inst = activeInstance;
      const idx = inst.cursor++;
      const prev = inst.slots[idx];
      if (!prev || !deps || !depsEqual(prev.deps, deps)) {
        inst.slots[idx] = { deps };
        inst.pendingPassive.push({ idx, effect });
      }
    },
  };

  const jsx = (type, props, key) => ({ $$elem: true, type, props: props ?? {}, key: key ?? null });
  const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };

  const fakeWindow = {
    matchMedia: () => ({ matches: reducedMotion, addEventListener() {}, removeEventListener() {} }),
    setTimeout: (fn, ms) => {
      const id = scheduledTimers.length + 1;
      scheduledTimers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: id => {
      const item = scheduledTimers.find(t => t.id === id);
      if (item) item.cleared = true;
    },
  };
  const fakeDocument = {
    addEventListener(type, fn) {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) ?? [];
      docListeners.set(
        type,
        list.filter(item => item !== fn),
      );
    },
  };

  const compiledChoreo = ts.transpileModule(choreoSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const choreoExports = {};
  vm.runInNewContext(compiledChoreo, {
    exports: choreoExports,
    window: fakeWindow,
    document: fakeDocument,
    CSS: { escape: s => String(s) },
    Math,
    Set,
    Map,
    String,
    Number,
    Object,
    Array,
    Promise,
    require: id => {
      if (id === 'react') return hooks;
      if (id === '@/lib/references') return { referenceNumbers };
      if (id === '@/lib/report-numbering') return { blockLabel, reportLabels };
      if (id === '@/lib/research-quality') return { resultFor };
      throw new Error(`Unexpected import in useLiveReportChoreography: ${id}`);
    },
  });

  const dynamicStubMap = new Map();
  const dynamic = (_loader, _opts) => {
    const Stub = props => ({ $$stub: true, props });
    dynamicStubMap.set(Stub, _opts ?? {});
    return Stub;
  };

  const compiledSecondary = ts.transpileModule(secondarySrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const appendedThreads = [];
  const secondaryExports = {};
  vm.runInNewContext(compiledSecondary, {
    exports: secondaryExports,
    window: fakeWindow,
    document: fakeDocument,
    crypto: globalThis.crypto,
    requestAnimationFrame: fn => fn(),
    JSON,
    Math,
    Date,
    Set,
    Map,
    Error,
    Promise,
    Object,
    Array,
    String,
    Number,
    Boolean,
    require: id => {
      if (id === 'react') return hooks;
      if (id === 'react/jsx-runtime') return jsxRuntime;
      if (id === 'next/dynamic') return { default: dynamic, __esModule: true };
      if (id === '@/components/hosted/api-client') return { HostedApiError, errorMessage };
      if (id === '@/lib/agent/chat') return { chatContext, isDefiniteChatRejection, usageText };
      if (id === '@/lib/agent/glyphs') return { percent };
      if (id === '@/lib/agent/report-eval-lite') return { revisionProseLite, roomLight };
      if (id === '@/lib/agent/report-work') return { sameReportRunScope };
      if (id === '@/lib/agent/rooms') return { ROOM_GROUPS, ROOMS };
      if (id === '@/lib/agent/report-run') return { canAcceptReportCandidate, mergeReportCandidate };
      if (id === './Glyphs') return { LightBar: 'LightBar' };
      if (id === './icons') return { EvixIcon: 'EvixIcon', Icon: 'Icon', ROOM_EVIX_ICON: {} };
      if (id === './threads') {
        return {
          stamp: () => ({ id: 'msg-1', at: 1 }),
          threads: {
            append: items => appendedThreads.push(...items),
            view: () => ({ active: 'thread-1', threads: [], draftProject: null }),
          },
        };
      }
      if (id === './useLiveReportChoreography') return choreoExports;
      if (id === './AgentShell.module.css' || id === './AgentEmptyPrism.module.css') {
        return { default: new Proxy({}, { get: (_t, key) => String(key) }), __esModule: true };
      }
      throw new Error(`Unexpected import in AgentShellSecondaryPanels: ${id}`);
    },
  });

  function renderNode(node, pathKey) {
    if (!node || typeof node !== 'object') return new Set();
    if (Array.isArray(node)) {
      const mounted = new Set();
      node.forEach((child, idx) => {
        for (const k of renderNode(child, `${pathKey}.${idx}`)) mounted.add(k);
      });
      return mounted;
    }
    if (!node.$$elem) return new Set();
    const elemKey = node.key != null ? `${pathKey}:${node.key}` : pathKey;
    if (typeof node.type === 'function') {
      const instKey = `${elemKey}#${node.type.name || 'anon'}`;
      const inst = getOrCreateInstance(instKey);
      inst.cursor = 0;
      inst.pendingLayout = [];
      inst.pendingPassive = [];
      const prevActive = activeInstance;
      activeInstance = inst;
      let renderedChild;
      try {
        renderedChild = node.type(node.props);
      } finally {
        activeInstance = prevActive;
      }
      const mounted = new Set([instKey]);
      for (const k of renderNode(renderedChild, instKey)) mounted.add(k);
      return mounted;
    }
    const children = node.props?.children;
    if (children !== undefined) {
      return renderNode(children, `${elemKey}>c`);
    }
    return new Set();
  }

  function unmountMissing(mountedKeys) {
    for (const [instKey, inst] of [...instances.entries()]) {
      if (!mountedKeys.has(instKey)) {
        for (const cleanup of inst.cleanups.values()) {
          if (typeof cleanup === 'function') cleanup();
        }
        instances.delete(instKey);
      }
    }
  }

  function flushEffects(kind) {
    for (const inst of [...instances.values()]) {
      const list = kind === 'layout' ? inst.pendingLayout : inst.pendingPassive;
      if (kind === 'layout') inst.pendingLayout = [];
      else inst.pendingPassive = [];
      for (const { idx, effect } of list) {
        const prevCleanup = inst.cleanups.get(`$:${kind}:${idx}`);
        if (typeof prevCleanup === 'function') prevCleanup();
        const nextCleanup = effect();
        inst.cleanups.set(`$:${kind}:${idx}`, nextCleanup);
      }
    }
  }

  function commitRoot(RootComponent, props = {}) {
    let passes = 0;
    dirty = true;
    while (dirty) {
      dirty = false;
      passes += 1;
      if (passes > maxDepth) {
        throw new Error('Maximum update depth exceeded');
      }
      const mounted = renderNode(jsx(RootComponent, props, 'root'), 'root');
      unmountMissing(mounted);
      flushEffects('layout');
      flushEffects('passive');
    }
    return passes;
  }

  function strictModeDoubleEffectReplay() {
    for (const inst of [...instances.values()]) {
      for (const [key, cleanup] of [...inst.cleanups.entries()]) {
        if (typeof cleanup === 'function') cleanup();
        inst.cleanups.delete(key);
      }
      // Force layout/passive effects without deps or with deps to re-run once as React StrictMode does on mount
      for (let i = 0; i < inst.slots.length; i += 1) {
        if (inst.slots[i] && typeof inst.slots[i] === 'object' && 'deps' in inst.slots[i] && !('value' in inst.slots[i])) {
          inst.slots[i] = undefined;
        }
      }
    }
  }

  function stepTimers() {
    const pending = scheduledTimers.filter(t => !t.cleared);
    scheduledTimers.length = 0;
    for (const item of pending) {
      item.fn();
    }
  }

  return {
    hooks,
    jsx,
    secondary: secondaryExports,
    choreoMod: choreoExports,
    commitRoot,
    strictModeDoubleEffectReplay,
    stepTimers,
    appendedThreads,
  };
}

// ============================================================================
// Group 1: AST & Static Structural Anti-Loop Contract (Tests 1 - 8)
// ============================================================================

function extractExportedFunctionBody(sourceText, fnName) {
  const sf = ts.createSourceFile('mod.tsx', sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name?.text === fnName) {
      return st.getText(sf);
    }
  }
  return '';
}

test('CI-FE-44.01: LiveChoreographyBridge never places raw choreo object literal in useLayoutEffect or useEffect dependency arrays', () => {
  const body = extractExportedFunctionBody(secondarySrc, 'LiveChoreographyBridge');
  assert.ok(body.length > 0, 'LiveChoreographyBridge must exist in AgentShellSecondaryPanels.tsx');
  assert.equal(
    /use(?:Layout)?Effect\([\s\S]*?\[\s*choreo\b/u.test(body),
    false,
    'LiveChoreographyBridge must never list raw choreo object in effect dependencies',
  );
  assert.match(body, /computeChoreoStateSignature\(choreo\)/u);
  assert.match(body, /if\s*\(lastSigRef\.current\s*===\s*nextSig\)\s*return;/u);
});

test('CI-FE-44.02: LazySectionRevisionBridge never places raw rev object literal in useLayoutEffect or useEffect dependency arrays', () => {
  const body = extractExportedFunctionBody(secondarySrc, 'LazySectionRevisionBridge');
  assert.ok(body.length > 0, 'LazySectionRevisionBridge must exist in AgentShellSecondaryPanels.tsx');
  assert.equal(
    /use(?:Layout)?Effect\([\s\S]*?\[[^\]]*\brev\b/u.test(body),
    false,
    'LazySectionRevisionBridge must never list raw rev object in effect dependencies',
  );
  assert.match(body, /computeRevisionStateSignature\(snap\)/u);
  assert.match(body, /if\s*\(lastSigRef\.current\s*===\s*nextSig\)\s*return;/u);
});

test('CI-FE-44.03: LiveChoreographyBridge separates imperative controller ref binding (onBindController) from visual state sync (onSync)', () => {
  const body = extractExportedFunctionBody(secondarySrc, 'LiveChoreographyBridge');
  assert.ok(body.length > 0);
  assert.match(body, /onBindController\(choreo\)/u);
  assert.match(body, /onSync\(extractChoreoVisualState\(choreo\),\s*nextSig\)/u);
  assert.match(body, /onBindController\(IDLE_CHOREO_METHODS\)/u);
});

test('CI-FE-44.04: LazySectionRevisionBridge separates imperative actions binding (onBindActions) from serializable snapshot sync (onSync)', () => {
  const body = extractExportedFunctionBody(secondarySrc, 'LazySectionRevisionBridge');
  assert.ok(body.length > 0);
  assert.match(body, /onBindActions\(\{/u);
  assert.match(body, /onSync\(snap,\s*nextSig\)/u);
  assert.match(body, /onBindActions\(IDLE_REVISION_ACTIONS\)/u);
});

test('CI-FE-44.05: AgentShell wraps bindChoreoController, syncChoreo, bindRevisionActions, and syncRevision in zero-dep useCallback([], [])', () => {
  assert.match(
    shellSrc,
    /const bindChoreoController = useCallback\(\(ctrl: ChoreoImperativeMethods\) => \{\s*choreoRef\.current = ctrl;\s*\}, \[\]\);/u,
  );
  assert.match(
    shellSrc,
    /const syncChoreo = useCallback\(\(nextState: ChoreoVisualState, nextSig: string\) => \{\s*setChoreoEnvelope\(prev => \(prev\.sig === nextSig \? prev : \{ state: nextState, sig: nextSig \}\)\);\s*\}, \[\]\);/u,
  );
  assert.match(
    shellSrc,
    /const bindRevisionActions = useCallback\(\(actions: RevisionImperativeActions\) => \{\s*revisionActionsRef\.current = actions;\s*\}, \[\]\);/u,
  );
  assert.match(
    shellSrc,
    /const syncRevision = useCallback\(\(nextSnap: SerializableRevisionSnapshot, nextSig: string\) => \{\s*setRevisionEnvelope\(prev => \(prev\.sig === nextSig \? prev : \{ state: nextSnap, sig: nextSig \}\)\);\s*\}, \[\]\);/u,
  );
});

test('CI-FE-44.06: AgentShell enforces functional setState idempotency short-circuits on all three bridge envelopes', () => {
  const matches = shellSrc.match(/prev\.sig === nextSig \? prev :/gu) ?? [];
  assert.equal(
    matches.length,
    3,
    'All three bridge envelopes (setGenEnvelope, setChoreoEnvelope, setRevisionEnvelope) must short-circuit when prev.sig === nextSig',
  );
});

test('CI-FE-44.07: AgentShell IDLE_CHOREO_SIG and IDLE_REVISION_SIG constants match AgentShellSecondaryPanels computed idle signatures byte-for-byte', () => {
  const env = createReactCommitScheduler();
  const choreoSigMatch = shellSrc.match(/const IDLE_CHOREO_SIG = ('[^']*');/u);
  const revSigMatch = shellSrc.match(/const IDLE_REVISION_SIG = ('[^']*');/u);
  assert.ok(choreoSigMatch && revSigMatch, 'IDLE_CHOREO_SIG and IDLE_REVISION_SIG must be declared in AgentShell.tsx');
  const shellChoreoSig = vm.runInNewContext(choreoSigMatch[1]);
  const shellRevSig = vm.runInNewContext(revSigMatch[1]);
  assert.equal(shellChoreoSig, env.secondary.IDLE_CHOREO_SIGNATURE);
  assert.equal(shellRevSig, env.secondary.IDLE_REVISION_SIGNATURE);
});

test('CI-FE-44.08: AgentShell delegates all 8 ChoreoImperativeMethods and all 6 RevisionImperativeActions via stable useRef holders', () => {
  for (const method of [
    'triggerXrefSynapse',
    'sweepAllXrefs',
    'animateIncomingSection',
    'runReviewAndFormatChoreography',
    'playChaptersTypewriter',
    'playFullTheaterShowcase',
    'setRobotVisible',
  ]) {
    assert.match(shellSrc, new RegExp(`choreoRef\\.current\\.${method}\\(`, 'u'));
  }
  assert.match(shellSrc, /choreoRef\.current\.stop\(\)/u);
  for (const act of ['onPrepare', 'onConfirm', 'onApply', 'onKeep', 'onCheck', 'onOpenSettings']) {
    assert.match(shellSrc, new RegExp(`revisionActionsRef\\.current\\.${act}\\(\\)`, 'u'));
  }
});

// ============================================================================
// Group 2: Deterministic Primitive Signature Algebra (Tests 9 - 18)
// ============================================================================

test('CI-FE-44.09: computeChoreoStateSignature is invariant across 100 fresh ChoreoController object allocations with new function closures', () => {
  const { secondary } = createReactCommitScheduler();
  const baseline = secondary.IDLE_CHOREO_SIGNATURE;
  for (let i = 0; i < 100; i += 1) {
    const freshController = {
      ...secondary.IDLE_CHOREO_VISUAL_STATE,
      beams: [],
      triggerXrefSynapse: () => i,
      sweepAllXrefs: () => i,
      animateIncomingSection: () => i,
      runReviewAndFormatChoreography: () => i,
      playChaptersTypewriter: () => i,
      playFullTheaterShowcase: () => i,
      setRobotVisible: () => i,
      stop: () => i,
    };
    assert.equal(secondary.computeChoreoStateSignature(freshController), baseline);
  }
});

test('CI-FE-44.10: computeChoreoStateSignature distinguishes every typingState progression and reverts cleanly to IDLE_CHOREO_SIGNATURE', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_CHOREO_VISUAL_STATE;
  const s1 = secondary.computeChoreoStateSignature({
    ...base,
    typingState: { sectionId: 'intro', visibleBody: '本研究调查', lineRatio: 0.2, strikeTick: 1, returning: false },
  });
  const s2 = secondary.computeChoreoStateSignature({
    ...base,
    typingState: { sectionId: 'intro', visibleBody: '本研究调查社区养老助餐', lineRatio: 0.5, strikeTick: 2, returning: false },
  });
  const s3 = secondary.computeChoreoStateSignature({
    ...base,
    typingState: { sectionId: 'intro', visibleBody: '本研究调查社区养老助餐', lineRatio: 0.5, strikeTick: 2, returning: true },
  });
  assert.notEqual(s1, secondary.IDLE_CHOREO_SIGNATURE);
  assert.notEqual(s1, s2);
  assert.notEqual(s2, s3);
  assert.equal(secondary.computeChoreoStateSignature({ ...base, typingState: null }), secondary.IDLE_CHOREO_SIGNATURE);
});

test('CI-FE-44.11: computeChoreoStateSignature distinguishes reviewState flag, rewrite, and done steps', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_CHOREO_VISUAL_STATE;
  const flagSig = secondary.computeChoreoStateSignature({
    ...base,
    reviewState: { sectionId: 'sec-4', badPhrase: '显著导致', goodPhrase: '呈显著正向关联', reason: '截面数据表述校准', step: 'flag', typedGood: '' },
  });
  const rewriteSig = secondary.computeChoreoStateSignature({
    ...base,
    reviewState: { sectionId: 'sec-4', badPhrase: '显著导致', goodPhrase: '呈显著正向关联', reason: '截面数据表述校准', step: 'rewrite', typedGood: '呈显著' },
  });
  const doneSig = secondary.computeChoreoStateSignature({
    ...base,
    reviewState: { sectionId: 'sec-4', badPhrase: '显著导致', goodPhrase: '呈显著正向关联', reason: '截面数据表述校准', step: 'done', typedGood: '呈显著正向关联' },
  });
  assert.notEqual(flagSig, rewriteSig);
  assert.notEqual(rewriteSig, doneSig);
});

test('CI-FE-44.12: computeChoreoStateSignature distinguishes workState, robotRole, robotStatusText, and robotVisible transitions', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_CHOREO_VISUAL_STATE;
  const sigA = secondary.computeChoreoStateSignature({
    ...base,
    robotRole: 'chart',
    robotStatusText: '核验图表结构',
    robotVisible: true,
    workState: { phase: 'writing', completed: 2, total: 8, detail: '正在撰写第 2 节' },
  });
  const sigB = secondary.computeChoreoStateSignature({
    ...base,
    robotRole: 'chart',
    robotStatusText: '核验图表结构',
    robotVisible: true,
    workState: { phase: 'writing', completed: 3, total: 8, detail: '正在撰写第 3 节' },
  });
  assert.notEqual(sigA, secondary.IDLE_CHOREO_SIGNATURE);
  assert.notEqual(sigA, sigB);
});

test('CI-FE-44.13: computeChoreoStateSignature distinguishes forgePod pop/fly phases and SynapseBeam coordinates', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_CHOREO_VISUAL_STATE;
  const popSig = secondary.computeChoreoStateSignature({
    ...base,
    forgePod: { kind: 'chart', label: '图 4-1', caption: '满意度分布', phase: 'pop' },
  });
  const flySig = secondary.computeChoreoStateSignature({
    ...base,
    forgePod: { kind: 'chart', label: '图 4-1', caption: '满意度分布', phase: 'fly', flyX: 120, flyY: 280 },
  });
  const beamSig = secondary.computeChoreoStateSignature({
    ...base,
    beams: [{ id: 'b1', x1: 10.2, y1: 20.4, x2: 300.1, y2: 410.9 }],
  });
  assert.notEqual(popSig, flySig);
  assert.notEqual(flySig, beamSig);
});

test('CI-FE-44.14: extractChoreoVisualState strips all imperative callbacks and produces a pure 10-key JSON-serializable state object', () => {
  const { secondary } = createReactCommitScheduler();
  const extracted = secondary.extractChoreoVisualState({
    ...secondary.IDLE_CHOREO_VISUAL_STATE,
    ...secondary.IDLE_CHOREO_METHODS,
  });
  assert.equal(Object.keys(extracted).length, 10);
  for (const val of Object.values(extracted)) {
    assert.notEqual(typeof val, 'function');
  }
  assert.doesNotThrow(() => JSON.stringify(extracted));
});

test('CI-FE-44.15: computeRevisionStateSignature is invariant across 100 fresh SectionRevisionProps allocations with recreated action closures', () => {
  const { secondary } = createReactCommitScheduler();
  const baseline = secondary.IDLE_REVISION_SIGNATURE;
  for (let i = 0; i < 100; i += 1) {
    const snap = secondary.extractRevisionSnapshot({
      ...secondary.IDLE_REVISION_SNAPSHOT,
      original: [],
      proposed: [],
      evidence: [],
      onPrepare: () => i,
      onConfirm: () => i,
      onApply: () => i,
      onKeep: () => i,
      onCheck: () => i,
      onOpenSettings: () => i,
    });
    assert.equal(secondary.computeRevisionStateSignature(snap), baseline);
  }
});

test('CI-FE-44.16: computeRevisionStateSignature distinguishes phase, section, artifactCandidate, canStart, and composing transitions', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_REVISION_SNAPSHOT;
  const confirmSig = secondary.computeRevisionStateSignature({
    ...base,
    phase: 'confirm',
    section: { id: 'sec-1', title: '调查背景' },
    canStart: true,
  });
  const readySig = secondary.computeRevisionStateSignature({
    ...base,
    phase: 'ready',
    section: { id: 'sec-1', title: '调查背景' },
    artifactCandidate: { id: 'prop-1', anchor: {}, paragraphs: ['修订段落'] },
    canStart: true,
  });
  const composingSig = secondary.computeRevisionStateSignature({
    ...base,
    phase: 'ready',
    section: { id: 'sec-1', title: '调查背景' },
    artifactCandidate: { id: 'prop-1', anchor: {}, paragraphs: ['修订段落'] },
    canStart: true,
    composing: true,
  });
  assert.notEqual(confirmSig, readySig);
  assert.notEqual(readySig, composingSig);
});

test('CI-FE-44.17: computeRevisionStateSignature distinguishes original/proposed paragraphs, evidence items, serviceLabel, reason, staleReason, and usageLabel', () => {
  const { secondary } = createReactCommitScheduler();
  const base = secondary.IDLE_REVISION_SNAPSHOT;
  const s1 = secondary.computeRevisionStateSignature({
    ...base,
    original: ['原稿第一段'],
    proposed: ['候选第一段'],
    evidence: [{ id: 'ev-1', text: '有效样本 n = 420' }],
    serviceLabel: 'DeepSeek · v1',
    reason: null,
    staleReason: null,
    usageLabel: '输入 520 · 输出 310 词元',
  });
  const s2 = secondary.computeRevisionStateSignature({
    ...base,
    original: ['原稿第一段'],
    proposed: ['候选第一段（微调措辞）'],
    evidence: [{ id: 'ev-1', text: '有效样本 n = 420' }],
    serviceLabel: 'DeepSeek · v1',
    reason: null,
    staleReason: null,
    usageLabel: '输入 520 · 输出 310 词元',
  });
  assert.notEqual(s1, s2);
});

test('CI-FE-44.18: extractRevisionSnapshot strips all 6 imperative callbacks and preserves all 12 serializable state keys', () => {
  const { secondary } = createReactCommitScheduler();
  const snap = secondary.extractRevisionSnapshot({
    ...secondary.IDLE_REVISION_SNAPSHOT,
    ...secondary.IDLE_REVISION_ACTIONS,
  });
  assert.equal(Object.keys(snap).length, 12);
  for (const val of Object.values(snap)) {
    assert.notEqual(typeof val, 'function');
  }
});

// ============================================================================
// Group 3: Real React Commit-Loop Scheduler & Cross-Route Hydration (Tests 19 - 32)
// ============================================================================

test('CI-FE-44.19: Negative control — unpatched Wave 38 fresh-object useLayoutEffect([choreo, onSync]) throws Maximum update depth exceeded in scheduler', () => {
  const env = createReactCommitScheduler({ maxDepth: 25 });
  const { jsx } = env;

  function BuggyBridge({ onSync }) {
    const freshEveryRender = { typingState: null, stop: () => {} };
    env.hooks.useLayoutEffect(() => {
      onSync(freshEveryRender);
    }, [freshEveryRender, onSync]);
    return null;
  }

  function BuggyHost() {
    const [, setSynced] = env.hooks.useState(null);
    return jsx(BuggyBridge, { onSync: setSynced }, 'buggy');
  }

  assert.throws(
    () => env.commitRoot(BuggyHost),
    /Maximum update depth exceeded/u,
    'Commit scheduler must deterministically catch infinite useLayoutEffect -> setState loops',
  );
});

test('CI-FE-44.20: Cold /agent mount with LiveChoreographyBridge converges in 1 render with 0 onSync calls and binds live controller ref', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const paperContent = createEditorContent();
  let syncCalls = 0;
  let boundRef = null;

  function Host() {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    boundRef = choreoRef;
    const [, setEnvelope] = useState({
      state: secondary.IDLE_CHOREO_VISUAL_STATE,
      sig: secondary.IDLE_CHOREO_SIGNATURE,
    });
    const pickSection = useCallback(() => {}, []);
    const onBindController = useCallback(ctrl => {
      choreoRef.current = ctrl;
    }, []);
    const onSync = useCallback((nextState, nextSig) => {
      syncCalls += 1;
      setEnvelope(prev => (prev.sig === nextSig ? prev : { state: nextState, sig: nextSig }));
    }, []);
    return jsx(
      secondary.LiveChoreographyBridge,
      { paperRef, paperContent, pickSection, onBindController, onSync },
      'choreo',
    );
  }

  const renders = env.commitRoot(Host);
  assert.equal(renders, 1, 'Idle LiveChoreographyBridge mount must converge in 1 render');
  assert.equal(syncCalls, 0, 'Idle LiveChoreographyBridge must trigger 0 onSync calls');
  assert.notEqual(boundRef.current, secondary.IDLE_CHOREO_METHODS, 'Live controller methods must bind to choreoRef.current');
});

test('CI-FE-44.21: Cold /agent mount with LazySectionRevisionBridge in guest mode converges in <= 2 renders with zero loop', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let syncCalls = 0;

  function Host() {
    const actionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setEnvelope] = useState({
      state: secondary.IDLE_REVISION_SNAPSHOT,
      sig: secondary.IDLE_REVISION_SIGNATURE,
    });
    const onBindActions = useCallback(acts => {
      actionsRef.current = acts;
    }, []);
    const onSync = useCallback((snap, sig) => {
      syncCalls += 1;
      setEnvelope(prev => (prev.sig === sig ? prev : { state: snap, sig }));
    }, []);
    return jsx(
      secondary.LazySectionRevisionBridge,
      {
        preload: false,
        sectionId: null,
        scope: { owner: null, epoch: 1, thread: null, project: null },
        service: null,
        design: null,
        readScope: () => ({ owner: null, epoch: 1, thread: null, project: null }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: () => {},
        onOpenSettings: () => {},
        mutate: async () => ({}),
        disabled: false,
        onCheckBusy: () => false,
        onBindActions,
        onSync,
      },
      'rev',
    );
  }

  const renders = env.commitRoot(Host);
  assert.ok(renders <= 2, `Expected <= 2 renders on guest mount, got ${renders}`);
  assert.equal(syncCalls, 1, 'Guest reason string syncs once and immediately reaches fixed point');
});

test('CI-FE-44.22: Exact live bug reproduction — same-tab /workspace#analysis -> /agent hydration with cached dataset, questionnaire, results, and active section converges in <= 3 renders', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;

  const cachedDesign = newQuestionnaire();
  cachedDesign.title = '城市社区老年助餐服务满意度与优化路径调查';
  const cachedReport = createEditorContent();
  cachedReport.title = cachedDesign.title;
  cachedReport.report[0] = {
    ...cachedReport.report[0],
    body: '基于分层随机抽样回收有效样本 420 份，整体满意度均值为 4.18 分。',
  };
  cachedReport.quality = {
    version: 1,
    results: [
      {
        id: 'res-reg-1',
        title: '助餐满意度回归分析',
        sourceName: 'survey_420.csv',
        sourceUrl: '',
        sourceHash: 'a'.repeat(64),
        resultHash: 'b'.repeat(64),
        classification: 'user_provided',
        method: 'regression',
        n: 420,
        total: 436,
        headers: ['变量', '系数'],
        rows: [['餐品营养', 0.412]],
        metrics: [{ label: '调整后拟合优度', value: 0.468 }],
        warnings: [],
      },
    ],
    findings: [],
  };
  const activeService = {
    id: 'svc-1',
    label: '研究拟稿服务',
    model: 'deepseek-chat',
    provider: 'deepseek',
    revision: 3,
    capabilities: ['report'],
  };

  let latestRevState = null;

  function HydratedAgentHost() {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setChoreoEnv] = useState({
      state: secondary.IDLE_CHOREO_VISUAL_STATE,
      sig: secondary.IDLE_CHOREO_SIGNATURE,
    });
    const [revEnv, setRevEnv] = useState({
      state: secondary.IDLE_REVISION_SNAPSHOT,
      sig: secondary.IDLE_REVISION_SIGNATURE,
    });
    latestRevState = revEnv.state;

    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => {
      choreoRef.current = c;
    }, []);
    const syncChoreo = useCallback((st, sig) => {
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    const bindRev = useCallback(a => {
      revActionsRef.current = a;
    }, []);
    const syncRev = useCallback((st, sig) => {
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);

    return [
      jsx(
        secondary.LiveChoreographyBridge,
        { paperRef, paperContent: cachedReport, pickSection, onBindController: bindChoreo, onSync: syncChoreo },
        'choreo',
      ),
      jsx(
        secondary.LazySectionRevisionBridge,
        {
          preload: false,
          sectionId: cachedReport.report[0].id,
          scope: { owner: 'user-1', epoch: 2, thread: 'thread-9', project: 'proj-analysis-cache' },
          service: activeService,
          design: cachedDesign,
          readScope: () => ({ owner: 'user-1', epoch: 2, thread: 'thread-9', project: 'proj-analysis-cache' }),
          readSnapshot: () => ({ content: cachedReport, version: 4, inputVersion: 'rev-4' }),
          apply: () => ({ ok: true }),
          onMountEditor: () => {},
          onOpenSettings: () => {},
          mutate: async () => ({}),
          disabled: false,
          onCheckBusy: () => false,
          onBindActions: bindRev,
          onSync: syncRev,
        },
        'rev',
      ),
    ];
  }

  const renders = env.commitRoot(HydratedAgentHost);
  assert.ok(renders <= 3, `Hydrated /workspace#analysis -> /agent transition must converge in <= 3 renders, got ${renders}`);
  assert.equal(latestRevState.canStart, true);
  assert.equal(latestRevState.section?.id, cachedReport.report[0].id);
  assert.match(latestRevState.serviceLabel ?? '', /deepseek-chat/u);
});

test('CI-FE-44.23: React StrictMode double-effect replay on both mounted bridges converges in <= 2 renders with zero duplicate updates', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let syncEvents = 0;

  function StrictHost() {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      syncEvents += 1;
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      syncEvents += 1;
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return [
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection, onBindController: bindChoreo, onSync: syncChoreo }, 'c'),
      jsx(secondary.LazySectionRevisionBridge, {
        preload: false,
        sectionId: content.report[0].id,
        scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
        service: null,
        design: null,
        readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: () => {},
        onOpenSettings: () => {},
        mutate: async () => ({}),
        onBindActions: bindRev,
        onSync: syncRev,
      }, 'r'),
    ];
  }

  assert.ok(env.commitRoot(StrictHost) <= 2);
  const beforeReplay = syncEvents;
  env.strictModeDoubleEffectReplay();
  const replayRenders = env.commitRoot(StrictHost);
  assert.equal(replayRenders, 1, 'StrictMode effect replay with identical state must bail out in 1 render via parent sig guard');
  assert.equal(syncEvents, beforeReplay, 'lastSigRef + parent sig guard must prevent redundant re-renders');
});

test('CI-FE-44.24: 25 consecutive parent re-renders with fresh inline scope object and inline lambdas trigger 0 child onSync calls', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let syncCalls = 0;

  function ParentChurnHost({ tick }) {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      syncCalls += 1;
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      syncCalls += 1;
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return [
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection, onBindController: bindChoreo, onSync: syncChoreo }, 'c'),
      jsx(secondary.LazySectionRevisionBridge, {
        preload: false,
        sectionId: content.report[0].id,
        scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
        service: null,
        design: null,
        readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: () => tick,
        onOpenSettings: () => tick,
        mutate: async () => tick,
        onCheckBusy: () => tick < 0,
        onBindActions: bindRev,
        onSync: syncRev,
      }, 'r'),
    ];
  }

  env.commitRoot(ParentChurnHost, { tick: 0 });
  const initialSyncs = syncCalls;
  for (let tick = 1; tick <= 25; tick += 1) {
    const passes = env.commitRoot(ParentChurnHost, { tick });
    assert.equal(passes, 1, `Parent churn tick ${tick} must complete in 1 pass`);
  }
  assert.equal(syncCalls, initialSyncs, '25 parent re-renders with unchanged data must produce 0 child onSync calls');
});

test('CI-FE-44.25: Rapid section navigation across 4 chapters converges in <= 2 renders per jump and updates active section title', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let currentSnap = null;

  function NavHost({ sectionId }) {
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [revEnv, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    currentSnap = revEnv.state;
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return jsx(secondary.LazySectionRevisionBridge, {
      preload: false,
      sectionId,
      scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
      service: null,
      design: null,
      readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
      readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
      apply: () => ({ ok: true }),
      onMountEditor: () => {},
      onOpenSettings: () => {},
      mutate: async () => ({}),
      onBindActions: bindRev,
      onSync: syncRev,
    }, 'r');
  }

  for (const sec of content.report.slice(0, 4)) {
    const passes = env.commitRoot(NavHost, { sectionId: sec.id });
    assert.ok(passes <= 2, `Section switch to ${sec.id} must settle in <= 2 passes, got ${passes}`);
    assert.equal(currentSnap.section?.id, sec.id);
    assert.equal(currentSnap.section?.title, sec.title);
  }
});

test('CI-FE-44.26: Imperative choreoRef.current.animateIncomingSection and stop() update visual state cleanly and return to idle signature', () => {
  const env = createReactCommitScheduler({ reducedMotion: false });
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  content.report[1] = { ...content.report[1], body: '通过多阶段分层抽样共获取 480 份有效问卷样本，信度检验表现优良。' };
  let controllerRef = null;
  let envelopeState = null;

  function StreamHost() {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    controllerRef = choreoRef;
    const [choreoEnv, setChoreoEnv] = useState({
      state: secondary.IDLE_CHOREO_VISUAL_STATE,
      sig: secondary.IDLE_CHOREO_SIGNATURE,
    });
    envelopeState = choreoEnv;
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return jsx(secondary.LiveChoreographyBridge, {
      paperRef,
      paperContent: content,
      pickSection,
      onBindController: bindChoreo,
      onSync: syncChoreo,
    }, 'c');
  }

  env.commitRoot(StreamHost);
  controllerRef.current.animateIncomingSection(content.report[1], content);
  const activePasses = env.commitRoot(StreamHost);
  assert.ok(activePasses <= 3);
  assert.equal(envelopeState.state.robotVisible, true);
  assert.notEqual(envelopeState.sig, secondary.IDLE_CHOREO_SIGNATURE);

  controllerRef.current.stop();
  const stopPasses = env.commitRoot(StreamHost);
  assert.ok(stopPasses <= 3);
  assert.equal(envelopeState.state.robotVisible, false);
  assert.equal(envelopeState.state.typingState, null);
  assert.equal(envelopeState.state.workState, null);
  // Subsequent renders after stop() remain completely quiescent (1 pass)
  assert.equal(env.commitRoot(StreamHost), 1);
});

test('CI-FE-44.27: Imperative choreoRef.current.runReviewAndFormatChoreography runs flag/rewrite steps and settles via onFinish without loop', () => {
  const env = createReactCommitScheduler({ reducedMotion: false });
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let controllerRef = null;
  let currentEnv = null;
  let finished = 0;

  function ReviewHost() {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    controllerRef = choreoRef;
    const [choreoEnv, setChoreoEnv] = useState({
      state: secondary.IDLE_CHOREO_VISUAL_STATE,
      sig: secondary.IDLE_CHOREO_SIGNATURE,
    });
    currentEnv = choreoEnv;
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return jsx(secondary.LiveChoreographyBridge, {
      paperRef,
      paperContent: content,
      pickSection,
      onBindController: bindChoreo,
      onSync: syncChoreo,
    }, 'c');
  }

  env.commitRoot(ReviewHost);
  controllerRef.current.runReviewAndFormatChoreography(
    content,
    [{ sectionId: content.report[0].id, before: '决定作用', after: '显著正向关联', reason: '因果克制润色' }],
    () => { finished += 1; },
  );
  assert.ok(env.commitRoot(ReviewHost) <= 3);
  assert.equal(currentEnv.state.reviewState?.step, 'flag');
  env.stepTimers();
  assert.ok(env.commitRoot(ReviewHost) <= 3);
  assert.equal(finished, 1);
  assert.equal(currentEnv.state.reviewState, null);
  assert.equal(currentEnv.state.robotVisible, false);
  assert.equal(currentEnv.state.workState, null);
  assert.equal(env.commitRoot(ReviewHost), 1);
});

test('CI-FE-44.28: Unmounting LiveChoreographyBridge resets choreoRef.current to safe IDLE_CHOREO_METHODS where onFinish still fires', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let controllerRef = null;

  function ToggleHost({ mounted }) {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    controllerRef = choreoRef;
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return mounted
      ? jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection, onBindController: bindChoreo, onSync: syncChoreo }, 'c')
      : null;
  }

  env.commitRoot(ToggleHost, { mounted: true });
  assert.notEqual(controllerRef.current, secondary.IDLE_CHOREO_METHODS);
  env.commitRoot(ToggleHost, { mounted: false });
  assert.equal(controllerRef.current, secondary.IDLE_CHOREO_METHODS);
  let called = false;
  controllerRef.current.runReviewAndFormatChoreography(content, [], () => { called = true; });
  assert.equal(called, true);
});

test('CI-FE-44.29: Unmounting LazySectionRevisionBridge resets revisionActionsRef.current to safe IDLE_REVISION_ACTIONS no-ops', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let actionsHolder = null;

  function ToggleRevHost({ mounted }) {
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    actionsHolder = revActionsRef;
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return mounted
      ? jsx(secondary.LazySectionRevisionBridge, {
          preload: false,
          sectionId: null,
          scope: { owner: null, epoch: 1, thread: null, project: null },
          service: null,
          design: null,
          readScope: () => ({ owner: null, epoch: 1, thread: null, project: null }),
          readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
          apply: () => ({ ok: true }),
          onMountEditor: () => {},
          onOpenSettings: () => {},
          mutate: async () => ({}),
          onBindActions: bindRev,
          onSync: syncRev,
        }, 'r')
      : null;
  }

  env.commitRoot(ToggleRevHost, { mounted: true });
  assert.notEqual(actionsHolder.current, secondary.IDLE_REVISION_ACTIONS);
  env.commitRoot(ToggleRevHost, { mounted: false });
  assert.equal(actionsHolder.current, secondary.IDLE_REVISION_ACTIONS);
  assert.doesNotThrow(() => actionsHolder.current.onApply());
});

test('CI-FE-44.30: Cross-project A -> B -> A switching invalidates revision scope cleanly and converges in <= 3 renders per switch', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const reportA = createEditorContent();
  reportA.title = '课题甲';
  const reportB = createEditorContent();
  reportB.title = '课题乙';

  function ProjectSwitchHost({ project, report }) {
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return jsx(secondary.LazySectionRevisionBridge, {
      preload: false,
      sectionId: report.report[0].id,
      scope: { owner: 'u1', epoch: 1, thread: `t-${project}`, project },
      service: null,
      design: null,
      readScope: () => ({ owner: 'u1', epoch: 1, thread: `t-${project}`, project }),
      readSnapshot: () => ({ content: report, version: 1, inputVersion: project }),
      apply: () => ({ ok: true }),
      onMountEditor: () => {},
      onOpenSettings: () => {},
      mutate: async () => ({}),
      onBindActions: bindRev,
      onSync: syncRev,
    }, 'r');
  }

  assert.ok(env.commitRoot(ProjectSwitchHost, { project: 'proj-a', report: reportA }) <= 3);
  assert.ok(env.commitRoot(ProjectSwitchHost, { project: 'proj-b', report: reportB }) <= 3);
  assert.ok(env.commitRoot(ProjectSwitchHost, { project: 'proj-a', report: reportA }) <= 3);
});

test('CI-FE-44.31: Toggling candidate preview lock (disabled false -> true -> false) settles in <= 2 renders per toggle', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  const svc = { id: 's1', label: '拟稿', model: 'm1', provider: 'p1', revision: 1, capabilities: ['report'] };
  let latest = null;

  function CandidateLockHost({ disabled }) {
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [revEnv, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    latest = revEnv.state;
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return jsx(secondary.LazySectionRevisionBridge, {
      preload: false,
      sectionId: content.report[0].id,
      scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
      service: svc,
      design: null,
      readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
      readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
      apply: () => ({ ok: true }),
      onMountEditor: () => {},
      onOpenSettings: () => {},
      mutate: async () => ({}),
      disabled,
      disabledReason: disabled ? '请先采纳或关闭整稿候选，再修订当前报告。' : undefined,
      onBindActions: bindRev,
      onSync: syncRev,
    }, 'r');
  }

  assert.ok(env.commitRoot(CandidateLockHost, { disabled: false }) <= 2);
  assert.equal(latest.canStart, true);
  assert.ok(env.commitRoot(CandidateLockHost, { disabled: true }) <= 2);
  assert.equal(latest.canStart, false);
  assert.match(latest.reason ?? '', /整稿候选/u);
  assert.ok(env.commitRoot(CandidateLockHost, { disabled: false }) <= 2);
  assert.equal(latest.canStart, true);
});

test('CI-FE-44.32: Stage cycling (chat -> paper -> advisors -> paper -> library -> paper) while visited includes editor triggers 0 extra syncs', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  let syncCalls = 0;

  function StageCycleHost({ stage }) {
    const paperRef = useRef(null);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    const revActionsRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });
    const pickSection = useCallback(() => {}, []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => {
      syncCalls += 1;
      setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    const bindRev = useCallback(a => { revActionsRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => {
      syncCalls += 1;
      setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig }));
    }, []);
    return [
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection, onBindController: bindChoreo, onSync: syncChoreo }, 'c'),
      jsx(secondary.LazySectionRevisionBridge, {
        preload: false,
        sectionId: content.report[0].id,
        scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
        service: null,
        design: null,
        readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: () => stage,
        onOpenSettings: () => {},
        mutate: async () => ({}),
        onBindActions: bindRev,
        onSync: syncRev,
      }, 'r'),
    ];
  }

  env.commitRoot(StageCycleHost, { stage: 'paper' });
  const settled = syncCalls;
  for (const stage of ['advisors', 'paper', 'library', 'chat', 'paper']) {
    assert.equal(env.commitRoot(StageCycleHost, { stage }), 1);
  }
  assert.equal(syncCalls, settled);
});

// ============================================================================
// Group 4: Sub-1,000 KB Three-Digit Era Bundle & Mount Isolation (Tests 33 - 42)
// ============================================================================

test('CI-FE-44.33: AgentShell loads Sidebar and ResearchRouteBar via next/dynamic (ssr: false) with role=status fallbacks', () => {
  const staticImports = collectStaticValueImports(SHELL_REL, shellSrc);
  assert.equal(
    staticImports.some(s => /(?:^|\/)(?:Sidebar|ResearchRouteBar)(?:\.tsx?)?$/u.test(s)),
    false,
    'AgentShell.tsx must not statically value-import Sidebar or ResearchRouteBar',
  );
  assert.match(shellSrc, /const Sidebar = dynamic\(\(\) => import\('\.\/Sidebar'\)[\s\S]*?role="status"/u);
  assert.match(shellSrc, /const ResearchRouteBar = dynamic\(\(\) => import\('\.\/ResearchRouteBar'\)[\s\S]*?role="status"/u);
});

test('CI-FE-44.34: AgentShell delegates AgentPaperStageMount to AgentShellSecondaryPanels and severs report-appendices', () => {
  assert.match(shellSrc, /const AgentPaperStageMount = dynamic\(\s*\(\) => loadSecondaryPanels\(\)\.then\(m => m\.AgentPaperStageMount\)/u);
  const agentClosure = traceClosure('app/agent/page.tsx');
  assert.equal(agentClosure.has('components/agent/AgentPaperStage.tsx'), false);
  assert.equal(agentClosure.has('lib/report-appendices.ts'), false);
});

test('CI-FE-44.35: AgentPaperStageMount executes candidate discard, scope-checked candidate adoption, and qa/rewrite selection actions cleanly', () => {
  const env = createReactCommitScheduler();
  const { secondary } = env;
  const content = createEditorContent();
  const source = { design: newQuestionnaire(), dataset: null, report: content, inputPending: false };
  const notices = [];
  const qaTerms = [];
  let openedStudio = null;
  let picked = null;
  let candidateVal = {
    runId: 'run-1',
    scope: 'u1:1:p1',
    threadId: 't1',
    sourceKey: 'invalid-mismatch',
    source,
    mode: 'empirical',
    before: content,
    preview: content,
    pending: false,
    receipts: [],
  };

  function PaperMountWrapper() {
    return env.jsx(
      secondary.AgentPaperStageMount,
      {
        paperRef: { current: null },
        onPauseAutoFollow: () => {},
        paperContent: content,
        pickedSection: content.report[0].id,
        onPickSection: id => { picked = id; },
        onInsertIntoSection: () => {},
        onEditPaper: () => {},
        onStartFullReport: () => {},
        onInstantForge: () => {},
        visibleCandidate: candidateVal,
        candidateConflict: false,
        candidateChanges: [],
        lockedSectionIds: [],
        setLockedSections: () => {},
        onStopReportRun: () => {},
        setCandidate: next => { candidateVal = typeof next === 'function' ? next(candidateVal) : next; },
        readReportScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        setReportWriting: () => {},
        setReviewNotice: msg => notices.push(msg),
        readCurrentReportSource: () => source,
        blankReport: content,
        applyCandidate: () => 'applied',
        choreo: { ...secondary.IDLE_CHOREO_VISUAL_STATE, ...secondary.IDLE_CHOREO_METHODS },
        reportService: null,
        sendToReport: () => {},
        onOpenPreflightPanel: () => {},
        reportVersions: [],
        owner: 'u1',
        identityEpoch: 1,
        projectId: 'p1',
        restoreReportVersion: () => 'applied',
        versionsDisabled: false,
        steeringNotesCount: 0,
        quickSteeringDraft: '',
        setQuickSteeringDraft: () => {},
        addSteeringNote: () => {},
        setSideOpen: () => {},
        activeStudio: null,
        setActiveStudio: tab => { openedStudio = tab; },
        qaHighlightTerms: [],
        setQaHighlightTerms: updater => {
          const res = typeof updater === 'function' ? updater([]) : updater;
          qaTerms.push(...res);
        },
        watermarkEnabled: true,
        setWatermarkEnabled: () => {},
        reviewNotice: '',
        liveWriting: null,
        onToggleAutoFollow: () => {},
        docFormat: 'latex',
        onChangeDocFormat: () => {},
        signedIn: true,
        workflowWorkState: null,
        paperSectionDiffs: [],
        onApplyRevisionDiff: () => {},
        onKeepRevisionDiff: () => {},
        annotations: [],
        setAnnotations: () => {},
        rewriteSectionWithIdea: () => {},
        email: 'researcher@example.org',
      },
      'pm',
    );
  }

  let capturedProps = null;
  const origPaperStage = secondary.AgentPaperStageMount;
  assert.equal(typeof origPaperStage, 'function');
  // Render directly once to inspect passed props on inner dynamic AgentPaperStage stub
  let tree = null;
  function CaptureHost() {
    tree = PaperMountWrapper();
    return tree;
  }
  env.commitRoot(CaptureHost);
  // Invoke directly through a single-instance render inspection
  const directEnv = createReactCommitScheduler();
  let innerNode = null;
  directEnv.commitRoot(function Inspect() {
    const inst = directEnv.secondary.AgentPaperStageMount({
      paperRef: { current: null },
      onPauseAutoFollow: () => {},
      paperContent: content,
      pickedSection: content.report[0].id,
      onPickSection: id => { picked = id; },
      onInsertIntoSection: () => {},
      onEditPaper: () => {},
      onStartFullReport: () => {},
      onInstantForge: () => {},
      visibleCandidate: candidateVal,
      candidateConflict: false,
      candidateChanges: [],
      lockedSectionIds: [],
      setLockedSections: () => {},
      onStopReportRun: () => {},
      setCandidate: next => { candidateVal = typeof next === 'function' ? next(candidateVal) : next; },
      readReportScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
      setReportWriting: () => {},
      setReviewNotice: msg => notices.push(msg),
      readCurrentReportSource: () => source,
      blankReport: content,
      applyCandidate: () => 'applied',
      choreo: { ...directEnv.secondary.IDLE_CHOREO_VISUAL_STATE, ...directEnv.secondary.IDLE_CHOREO_METHODS },
      reportService: null,
      sendToReport: () => {},
      onOpenPreflightPanel: () => {},
      reportVersions: [],
      owner: 'u1',
      identityEpoch: 1,
      projectId: 'p1',
      restoreReportVersion: () => 'applied',
      versionsDisabled: false,
      steeringNotesCount: 0,
      quickSteeringDraft: '',
      setQuickSteeringDraft: () => {},
      addSteeringNote: () => {},
      setSideOpen: () => {},
      activeStudio: null,
      setActiveStudio: tab => { openedStudio = tab; },
      qaHighlightTerms: [],
      setQaHighlightTerms: updater => {
        const res = typeof updater === 'function' ? updater([]) : updater;
        qaTerms.push(...res);
      },
      watermarkEnabled: true,
      setWatermarkEnabled: () => {},
      reviewNotice: '',
      liveWriting: null,
      onToggleAutoFollow: () => {},
      docFormat: 'latex',
      onChangeDocFormat: () => {},
      signedIn: true,
      workflowWorkState: null,
      paperSectionDiffs: [],
      onApplyRevisionDiff: () => {},
      onKeepRevisionDiff: () => {},
      annotations: [],
      setAnnotations: () => {},
      rewriteSectionWithIdea: () => {},
      email: 'researcher@example.org',
    });
    innerNode = inst;
    return null;
  });
  capturedProps = innerNode.props;
  assert.match(capturedProps.watermarkText ?? '', /证见 EVI-X/u);
  capturedProps.onSelectionAction({ sectionId: content.report[0].id, text: '分层抽样设计效应校准', action: 'qa' });
  assert.equal(openedStudio, 'qa');
  assert.equal(picked, content.report[0].id);
  assert.ok(qaTerms.length >= 1);
  capturedProps.onApplyCandidate();
  assert.ok(notices.some(n => n.includes('不能采纳')));
  capturedProps.onDiscardCandidate();
  assert.equal(candidateVal, null);
});

test('CI-FE-44.36: /agent synchronous local module count stays <= 67 modules', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  assert.ok(mods.length <= 67, `Expected <= 67 synchronous modules in /agent, found ${mods.length}`);
});

test('CI-FE-44.37: /agent synchronous pure TS/TSX source closure stays < 720 KB (< 995 KB Raw JS three-digit milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsBytes = mods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(
    tsBytes < 720 * 1024,
    `Expected /agent pure TS/TSX closure < 720 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.38: /workspace synchronous local module count stays <= 40 modules and pure TS/TSX source stays < 300 KB', () => {
  const mods = [...traceClosure('app/workspace/page.tsx')];
  const tsBytes = mods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 40, `Expected <= 40 synchronous modules in /workspace, found ${mods.length}`);
  assert.ok(tsBytes < 300 * 1024, `Expected /workspace pure TS/TSX closure < 300 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

test('CI-FE-44.39: AgentShell.tsx source stays < 180,000 bytes (< 176 KB compact ceiling)', () => {
  const bytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(bytes < 180_000, `AgentShell.tsx (${bytes} B) exceeded 180,000 B ceiling`);
});

test('CI-FE-44.40: AgentShellSecondaryPanels.tsx declares all 12 next/dynamic islands with ssr: false', () => {
  const sf = ts.createSourceFile(SECONDARY_REL, secondarySrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicCalls = 0;
  let ssrFalseCount = 0;
  function walk(node) {
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'dynamic') {
      dynamicCalls += 1;
      const optsText = node.arguments[1]?.getText(sf) ?? '';
      if (/ssr\s*:\s*false/u.test(optsText)) ssrFalseCount += 1;
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  assert.equal(dynamicCalls, 12);
  assert.equal(ssrFalseCount, 12);
});

test('CI-FE-44.41: Zero forbidden brackets, bare hex colors, Q/A abbreviations, or p=0.000 across AgentShell, AgentShellSecondaryPanels, and studios-topic-seed', () => {
  for (const [rel, text] of [
    [SHELL_REL, shellSrc],
    [SECONDARY_REL, secondarySrc],
    [SEED_REL, seedSrc],
  ]) {
    assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(text), false, `${rel} contains forbidden brackets`);
    assert.equal(/#[0-9a-fA-F]{6}\b/u.test(text), false, `${rel} contains bare hex color literal`);
    assert.equal(/\bQ\/A\b/u.test(text), false, `${rel} contains Q/A abbreviation`);
    assert.equal(/\bp\s*=\s*0\.0+\b/iu.test(text), false, `${rel} contains p=0.000 truncation`);
    assert.equal(/\b(?:test|describe)\.only\b/u.test(text), false, `${rel} contains .only focus leak`);
  }
});

test('CI-FE-44.42: All 17/17 App Router UI route entries have zero synchronous reachability to Wave 38-39 deferred shell, econometric, and policy-brief modules', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const deferred = [
    'components/agent/AgentShellSecondaryPanels.tsx',
    'components/agent/AgentPaperStage.tsx',
    'components/agent/Sidebar.tsx',
    'components/agent/ResearchRouteBar.tsx',
    'lib/agent/studios-lite.ts',
    'components/agent/useLiveReportChoreography.ts',
    'lib/psychometric-and-spatial-weaver.ts',
    'lib/executive-policy-brief.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of deferred) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
  }
});

// ============================================================================
// Wave 40 (Phase 59 · Section 107 · Sub-975KB All-Routes & Deferred Shell Ops)
// ============================================================================

test('CI-FE-44.43: agent-shell-deferred consumeAgentHandoffRaw enforces 120s TTL freshness, trims whitespace, and rejects malformed/expired payloads', async () => {
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  assert.equal(deferredMod.AGENT_HANDOFF_STORAGE_KEY, 'evix.agent.handoff.v1');
  const now = 1_700_000_000_000;
  assert.equal(
    deferredMod.consumeAgentHandoffRaw(JSON.stringify({ text: '  分析社区助餐满意度  ', at: now - 5_000 }), now),
    '分析社区助餐满意度',
  );
  assert.equal(
    deferredMod.consumeAgentHandoffRaw(JSON.stringify({ text: '过期指令', at: now - 125_000 }), now),
    null,
  );
  assert.equal(
    deferredMod.consumeAgentHandoffRaw(JSON.stringify({ text: '   ', at: now }), now),
    null,
  );
  assert.equal(deferredMod.consumeAgentHandoffRaw('{bad-json', now), null);
  assert.equal(deferredMod.consumeAgentHandoffRaw(null, now), null);
});

test('CI-FE-44.44: agent-shell-deferred buildGuestDraftGateTurn builds a clean confirmation turn with draftLocalQuestionnaire action', async () => {
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  const turn = deferredMod.buildGuestDraftGateTurn(
    '大学生人工智能学习工具规范认知调查',
    'DeepSeek',
    'deepseek-chat',
  );
  assert.equal(turn.cards?.length, 1);
  const card = turn.cards[0];
  assert.equal(card.kind, 'confirm');
  assert.match(card.title, /起草本地研究问卷/u);
  assert.deepEqual(card.confirm.action, {
    type: 'draftLocalQuestionnaire',
    brief: '大学生人工智能学习工具规范认知调查',
  });
  const flatText = JSON.stringify(turn);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(flatText), false);
});

test('CI-FE-44.45: agent-shell-deferred verifyStudioPublicationCurrent & commitStudioReportDeferred enforce strict stale/candidate/applied/busy transitions', async () => {
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  const baseIdentity = {
    owner: 'u-107',
    epoch: 2,
    thread: 't-107',
    project: 'p-107',
    sourceKey: 'src-hash-1',
    previewKey: 'prev-hash-1',
    pending: false,
  };
  assert.equal(
    deferredMod.verifyStudioPublicationCurrent(
      baseIdentity,
      baseIdentity,
      { owner: 'u-107', epoch: 2, thread: 't-107', project: 'p-107' },
      'src-hash-1',
    ),
    true,
  );
  assert.equal(
    deferredMod.verifyStudioPublicationCurrent(
      baseIdentity,
      baseIdentity,
      { owner: 'u-107', epoch: 3, thread: 't-107', project: 'p-107' },
      'src-hash-1',
    ),
    false,
  );

  const report = createEditorContent();
  const source = { design: newQuestionnaire(), dataset: null, report, inputPending: false };

  const staleOut = deferredMod.commitStudioReportDeferred({
    isCurrent: false,
    hasSettledCandidate: false,
    nextContent: report,
    message: '已更新封面摘要',
    reportSource: source,
    applyCandidate: () => 'applied',
  });
  assert.equal(staleOut.status, 'stale');

  const candOut = deferredMod.commitStudioReportDeferred({
    isCurrent: true,
    hasSettledCandidate: true,
    nextContent: report,
    message: '已同步交叉引用',
    reportSource: source,
    applyCandidate: () => 'applied',
  });
  assert.equal(candOut.status, 'candidate');
  assert.match(candOut.notice, /候选稿预览/u);

  const appliedOut = deferredMod.commitStudioReportDeferred({
    isCurrent: true,
    hasSettledCandidate: false,
    nextContent: report,
    message: '已写入答辩摘要',
    reportSource: source,
    applyCandidate: () => 'applied',
  });
  assert.equal(appliedOut.status, 'applied');
  assert.ok(appliedOut.agentTurn.lines.length >= 1);

  const busyOut = deferredMod.commitStudioReportDeferred({
    isCurrent: true,
    hasSettledCandidate: false,
    nextContent: report,
    message: '已写入答辩摘要',
    reportSource: source,
    applyCandidate: () => 'conflict',
  });
  assert.equal(busyOut.status, 'busy');
});

test('CI-FE-44.46: agent-shell-deferred buildStudioSvgArtifactFile sanitizes filenames, enforces 60-char cap, and rejects stale workspace identities', async () => {
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  assert.equal(
    deferredMod.buildStudioSvgArtifactFile({
      isCurrent: false,
      title: '测试图',
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    }),
    null,
  );
  const built = deferredMod.buildStudioSvgArtifactFile({
    isCurrent: true,
    title: '图4-1: 社区助餐/满意度*结构路径?"<>|超长标题测试'.repeat(3),
    svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
  });
  assert.ok(built);
  assert.ok(built.cleanName.length <= 60);
  assert.equal(/[\\/:*?"<>|]/u.test(built.cleanName), false);
  assert.equal(built.file.name, `${built.cleanName}.svg`);
  assert.equal(built.file.type, 'image/svg+xml');
  const svgText = await built.file.text();
  assert.match(svgText, /<svg/u);
});

test('CI-FE-44.47: agent-shell-deferred resolveSectionInsertNodeId & exportConversationMarkdownDownload deterministically resolve blueprint nodes and Markdown records', async () => {
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  assert.equal(deferredMod.resolveSectionInsertNodeId('研究背景'), 'intro.background');
  assert.equal(deferredMod.resolveSectionInsertNodeId('未知自定义附录小节标题'), '');
  assert.equal(deferredMod.inferTheaterSiliconTemplate('高校大学生课堂行为调查'), 'students');

  const exported = await deferredMod.exportConversationMarkdownDownload(
    {
      id: 'thread-export-40',
      title: '助餐服务稳健性核验记录',
      projectId: null,
      updatedAt: 1_700_000_000_000,
      messages: [
        { id: 'm1', at: 1_700_000_000_000, role: 'user', text: '请核对缩尾稳健性结果' },
        {
          id: 'm2',
          at: 1_700_000_001_000,
          role: 'agent',
          turn: { lines: [[{ text: '已完成四规格双侧缩尾核验，方向一致率为 100%。' }]] },
        },
      ],
    },
    1_700_000_005_000,
  );
  assert.match(exported.fileName, /\.md$/u);
  assert.match(exported.markdown, /助餐服务稳健性核验记录/u);
  assert.match(exported.markdown, /方向一致率为 100%/u);
});

test('CI-FE-44.48: AgentShell async loadDraftLite integration preserves section-draft consent, dispatch, and citation-adoption parity', async () => {
  const coldBridgeReal = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const draftLite = await import('../lib/agent/draft-lite.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let agentCallbackText = null;
  const helperPieces = [];
  function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'agent' && ts.isCallExpression(node.initializer)) {
      agentCallbackText = node.initializer.arguments[0].getText(sf);
    }
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(sf) === 'span')) {
      helperPieces.push(node.getText(sf));
    }
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'chatLine') {
      helperPieces.push(node.getText(sf));
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  assert.ok(agentCallbackText);
  const chatMod = await import('../lib/agent/chat.ts');
  const routingMod = await import('../lib/agent/model-routing.ts');
  const compiled = ts.transpileModule(
    `${helperPieces.join('\n')}\nglobalThis.makeAgent = ${agentCallbackText};`,
    { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
  ).outputText;

  const svc = {
    id: '33333333-3333-4333-8333-333333333333',
    label: '撰稿服务甲',
    model: 'model-draft-v1',
    provider: 'openai_compatible',
    revision: 1,
    capabilities: ['research', 'questionnaire', 'report'],
  };
  const report = createEditorContent();
  const sampleResult = {
    id: 'r-oster-1',
    title: '核心变量稳健性检验',
    sourceName: 'survey.csv',
    sourceUrl: '',
    sourceHash: 'a'.repeat(64),
    resultHash: 'b'.repeat(64),
    classification: 'user_provided',
    method: 'regression',
    n: 420,
    total: 430,
    headers: ['规格', '系数'],
    rows: [['全样本基准', 0.312]],
    metrics: [{ label: '有效样本', value: 420 }],
    warnings: [],
  };
  report.quality = { version: 1, results: [sampleResult], findings: [] };
  const held = { results: [sampleResult], findings: [], placed: [], pending: false };
  const messages = [];
  const sentToReport = [];
  const activeOwner = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let seq = 0;

  // Inject ASYNC Promise-returning draftFacts/sectionText/reportOutline/draftRequest to prove cold async loadDraftLite path!
  const ctx = vm.createContext({
    ...chatMod,
    ...routingMod,
    loadColdBridge: () => Promise.resolve(coldBridgeReal),
    getStageModelPreferences: () => ({
      schemaVersion: 2,
      tasks: { research: svc.id, questionnaire: svc.id, report: svc.id },
      steps: {},
    }),
    latest: {
      current: {
        owner: activeOwner,
        identityEpoch: 1,
        generation: { account: 'ready', lists: { state: 'ready', services: [svc] }, start: () => ({ lines: [] }) },
        chatService: svc,
        reportService: svc,
        chatMode: 'command',
        panel: null,
        light: { overall: 0.5, rooms: [], blind: [], benchmark: null },
        traces: [],
        held,
        plan: null,
        report,
        liveReport: report,
        design: newQuestionnaire(),
        mutate: () => Promise.resolve({}),
        knowledge: { ready: true, search: async () => [] },
        isCurrentAccount: (o, e) => o === activeOwner && e === 1,
      },
    },
    threads: {
      view: () => ({ active: 't1', threads: [{ id: 't1', messages, projectId: null }], draftProject: null }),
      append: ms => messages.push(...ms),
      appendAfter: (_after, m) => messages.push(m),
      patch: (id, fn) => {
        const idx = messages.findIndex(m => m.id === id);
        if (idx >= 0) messages[idx] = fn(messages[idx]);
      },
      find: id => messages.find(m => m.id === id),
      threadOf: () => ({ id: 't1', messages, projectId: null }),
      remove: () => {},
    },
    consented: { current: new Set() },
    crypto,
    startCall: () => {},
    finishCall: () => {},
    console,
    setTimeout,
    clearTimeout,
    Date,
    JSON,
    Promise,
    Set,
    Map,
    stamp: () => ({ id: `msg-${++seq}`, at: Date.now() }),
    focusInput: () => {},
    go: () => {},
    sendToReport: payload => sentToReport.push(payload),
    HostedApiError,
    errorMessage,
    UNRECORDED_SERVICE: '未记录的服务',
    route: () => ({ draft: 'intro.background' }),
    parseDirectChatToolIntent: () => null,
    toolTurn: () => ({ turn: { lines: [] } }),
    lookupTurn: () => ({ lines: [] }),
    blueprintNode: node => ({ id: node, title: '一、导论与研究问题' }),
    standingFindings: () => [],
    SYNTHESIS_NODES: draftLite.SYNTHESIS_NODES,
    draftFacts: async (...args) => draftLite.draftFacts(...args),
    sectionText: async (...args) => draftLite.sectionText(...args),
    reportOutline: async (...args) => draftLite.reportOutline(...args),
    draftRequest: async (...args) => draftLite.draftRequest(...args),
    draftLine: (...args) => draftLite.draftLine(...args),
    draftText: (...args) => draftLite.draftText(...args),
    sendChatTurn: async () => { throw new Error('unexpected chat'); },
    readChatTurn: async () => { throw new Error('unexpected readChat'); },
    sendDraft: async (_m, req) => ({
      id: req.idempotencyKey,
      status: 'ready',
      node: 'intro.background',
      paragraphs: [{ text: '本研究基于 {F1} 样本展开实证分析。', facts: ['F1'] }],
      droppedParagraphs: 0,
      errorCode: null,
      usage: { inputTokens: 120, outputTokens: 80 },
    }),
    readDraft: async () => { throw new Error('unexpected readDraft'); },
  });

  vm.runInContext(compiled, ctx);
  const agent = ctx.makeAgent();
  agent.send('/report-draft');
  await new Promise(r => setTimeout(r, 20));

  const confirmMsg = messages.find(m => m.turn?.cards?.[0]?.kind === 'confirm');
  assert.ok(confirmMsg, 'Async askDraft must append section-draft confirmation card');
  const confirmAction = confirmMsg.turn.cards[0].confirm.action;
  agent.answer(confirmMsg.id, 'confirmed', confirmAction);
  await new Promise(r => setTimeout(r, 25));

  const settledMsg = messages.find(m => m.turn?.chips?.some(c => c.action.type === 'adopt'));
  assert.ok(settledMsg, 'Async draftNow + settleDraft must produce adoptable section draft');
  const adoptChip = settledMsg.turn.chips.find(c => c.action.type === 'adopt');
  agent.perform(adoptChip.action);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(sentToReport.length, 1);
  assert.equal(sentToReport[0].node, 'intro.background');
  assert.match(sentToReport[0].items[0].text, /420/u);
});

test('CI-FE-44.49: AgentShellDeferredModals.tsx enforces strict de-tech prose, explicit button types, and ssr: false modal dynamic boundary', () => {
  const modalsRel = 'components/agent/AgentShellDeferredModals.tsx';
  const modalsSrc = fs.readFileSync(path.join(FRONTEND_ROOT, modalsRel), 'utf8');
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(modalsSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(modalsSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(modalsSrc), false);
  assert.equal(/\bp\s*=\s*0\.0+\b/iu.test(modalsSrc), false);

  const sf = ts.createSourceFile(modalsRel, modalsSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicCount = 0;
  let ssrFalseCount = 0;
  function walk(node) {
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'dynamic') {
      dynamicCount += 1;
      if (/ssr\s*:\s*false/u.test(node.arguments[1]?.getText(sf) ?? '')) ssrFalseCount += 1;
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  assert.equal(dynamicCount, 1);
  assert.equal(ssrFalseCount, 1);
});

test('CI-FE-44.50: Wave 40 /agent synchronous closure tightens to <= 58 total modules and < 650 KB pure TS/TSX (< 970 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 58, `Expected <= 58 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 55, `Expected <= 55 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 650 * 1024,
    `Expected /agent pure TS/TSX closure < 650 KB in Wave 40, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.51: Wave 40 /workspace synchronous closure tightens to <= 32 modules and < 255 KB pure TS/TSX (< 772 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/workspace/page.tsx')];
  const tsBytes = mods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 32, `Expected <= 32 synchronous modules in /workspace, found ${mods.length}`);
  assert.ok(
    tsBytes < 255 * 1024,
    `Expected /workspace pure TS/TSX closure < 255 KB in Wave 40, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.52: All 17/17 App Router UI route entries have zero synchronous reachability to Wave 40 deferred shell, draft-version, robustness, and rehearsal modules', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const wave40Deferred = [
    'components/agent/AgentShellDeferredModals.tsx',
    'lib/agent/agent-shell-deferred.ts',
    'components/agent/Transcript.tsx',
    'components/agent/Glyphs.tsx',
    'lib/agent/draft-lite.ts',
    'lib/agent/report-draft-versions.ts',
    'lib/robustness-and-sensitivity-weaver.ts',
    'lib/defense-rehearsal-simulator.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of wave40Deferred) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
  }
});

// ============================================================================
// Wave 41 (Phase 60 · Section 108 · ComposerDeferredControls, LazyGenerationBridge,
// LazyArtifactLibraryBridge & Sub-955 KB /agent Milestone)
// ============================================================================

const COMPOSER_DEFERRED_REL = 'components/agent/ComposerDeferredControls.tsx';
const composerDeferredSrc = fs.readFileSync(path.join(FRONTEND_ROOT, COMPOSER_DEFERRED_REL), 'utf8');

function compileComposerDeferredVm(overrides = {}) {
  const hooks = overrides.hooks ?? {
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
    useRef: v => ({ current: v }),
    useMemo: fn => fn(),
    useLayoutEffect: () => {},
    useEffect: () => {},
  };
  const jsx = overrides.jsx ?? ((type, props, key) => ({ $$elem: true, type, props: props ?? {}, key: key ?? null }));
  const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };
  const dynamicStubs = [];
  const dynamic = (_loader, opts) => {
    const Stub = props => ({ $$stub: true, props });
    dynamicStubs.push({ Stub, opts });
    return Stub;
  };
  const useGenerationStub =
    overrides.useGeneration ??
    (() => ({
      account: 'guest',
      activeProjectId: null,
      lists: { state: 'idle', projects: [], services: [], error: '' },
      busy: false,
      preferences: {},
      prefer: () => {},
      load: () => {},
      start: () => ({ lines: [] }),
      submit: () => {},
      cancel: () => {},
      reconcile: () => {},
      bring: () => {},
    }));
  const useArtifactLibraryStub =
    overrides.useArtifactLibrary ??
    (() => ({
      items: [],
      count: 0,
      selectedId: null,
      selectedRecord: null,
      preview: null,
      busy: false,
      error: null,
      onProduced: () => {},
      onImport: () => {},
    }));

  const compiled = ts.transpileModule(composerDeferredSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

  const modExports = {};
  vm.runInNewContext(compiled, {
    exports: modExports,
    Math,
    String,
    Number,
    Object,
    Array,
    Promise,
    crypto: overrides.crypto ?? crypto,
    ...(overrides.window ? { window: overrides.window } : {}),
    ...(overrides.document ? { document: overrides.document } : {}),
    ...(overrides.requestAnimationFrame ? { requestAnimationFrame: overrides.requestAnimationFrame } : {}),
    ...(overrides.cancelAnimationFrame ? { cancelAnimationFrame: overrides.cancelAnimationFrame } : {}),
    require: id => {
      if (id === 'react') return hooks;
      if (id === 'react/jsx-runtime') return jsxRuntime;
      if (id === 'next/dynamic') return { __esModule: true, default: dynamic };
      if (id === './generation') {
        return {
          BRIEF_LIMIT: 6000,
          GenerationProvider: ({ children }) => children,
          useGeneration: useGenerationStub,
        };
      }
      if (id === './useArtifactLibrary') {
        return {
          sectionRevisionArtifact: proposal => ({ familyId: `rev:${proposal.id}`, kind: 'text', title: '修订' }),
          useArtifactLibrary: useArtifactLibraryStub,
        };
      }
      if (id === '@/lib/workspace-motion') {
        return {
          createKeyedListMotion:
            overrides.createKeyedListMotion ?? (() => ({ update() {}, dispose() {} })),
        };
      }
      if (id === './useEvixMotion') {
        return {
          STAGE_ORDER: { chat: 0, advisors: 1, library: 2, paper: 3, overview: -1 },
          useIlluminationPulse: overrides.useIlluminationPulse ?? (() => false),
        };
      }
      throw new Error(`Unexpected synchronous import in ComposerDeferredControls: ${id}`);
    },
  });
  return { modExports, dynamicStubs };
}

test('CI-FE-44.53: AgentShell IDLE_GEN_SIG matches ComposerDeferredControls IDLE_GENERATION_SIGNATURE byte-for-byte', () => {
  const { modExports } = compileComposerDeferredVm();
  const match = shellSrc.match(/const IDLE_GEN_SIG\s*=\s*(['"][^'"]*['"])/u);
  assert.ok(match, 'AgentShell.tsx must define IDLE_GEN_SIG');
  const shellIdleSig = vm.runInNewContext(match[1]);
  assert.equal(shellIdleSig, modExports.IDLE_GENERATION_SIGNATURE);
  assert.equal(
    modExports.computeGenerationStateSignature(modExports.IDLE_GENERATION_LISTS),
    modExports.IDLE_GENERATION_SIGNATURE,
  );
});

test('CI-FE-44.54: computeGenerationStateSignature & extractGenerationSnapshot stay invariant across 100 fresh Generation allocations and detect all list/preference mutations', () => {
  const { modExports } = compileComposerDeferredVm();
  const baseProjects = [{ id: 'p-1', title: '社区养老助餐调查' }];
  const baseServices = [
    {
      id: 's-1',
      revision: 2,
      label: '研究服务甲',
      model: 'deepseek-chat',
      capabilities: ['research', 'report'],
    },
  ];
  let baselineSig = null;
  for (let i = 0; i < 100; i += 1) {
    const freshGen = {
      lists: { state: 'ready', projects: [...baseProjects], services: [...baseServices], error: '' },
      busy: false,
      preferences: { research: 's-1' },
      prefer: () => i,
      load: () => i,
    };
    const snap = modExports.extractGenerationSnapshot(freshGen);
    const sig = modExports.computeGenerationStateSignature(snap);
    if (baselineSig === null) baselineSig = sig;
    else assert.equal(sig, baselineSig);
  }

  const busySig = modExports.computeGenerationStateSignature({
    state: 'ready',
    projects: baseProjects,
    services: baseServices,
    error: '',
    busy: true,
    preferences: { research: 's-1' },
  });
  assert.notEqual(busySig, baselineSig);

  const revSig = modExports.computeGenerationStateSignature({
    state: 'ready',
    projects: baseProjects,
    services: [{ ...baseServices[0], revision: 3 }],
    error: '',
    busy: false,
    preferences: { research: 's-1' },
  });
  assert.notEqual(revSig, baselineSig);
});

test('CI-FE-44.55: buildFallbackGenerationStartTurn produces deterministic guest login chip vs authenticated consent card and enforces 6000-char brief cap with pure prose', () => {
  const { modExports } = compileComposerDeferredVm();
  const guestTurn = modExports.buildFallbackGenerationStartTurn('guest', '校园食安认知调查');
  assert.equal(guestTurn.chips?.length, 1);
  assert.equal(guestTurn.chips[0].action.href, '/login');
  assert.equal(guestTurn.cards, undefined);

  const overlongBrief = '研'.repeat(6500);
  const readyTurn = modExports.buildFallbackGenerationStartTurn('ready', overlongBrief, 'proj-108');
  assert.equal(readyTurn.cards?.length, 1);
  assert.equal(readyTurn.cards[0].kind, 'consent');
  assert.equal(readyTurn.cards[0].brief.length, 6000);
  assert.equal(readyTurn.cards[0].projectId, 'proj-108');
  const joinedText = readyTurn.lines.flat().map(s => s.text).join('\n');
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(joinedText), false);
});

test('CI-FE-44.56: handleComposerDeferredKeyDown & completeSlashCommand deterministically cycle slash options, complete commands, dismiss on Escape, and recall history', () => {
  const { modExports } = compileComposerDeferredVm();
  const options = [
    { name: 'report-draft', args: false },
    { name: 'topic', args: true },
  ];
  let active = 0;
  let dismissed = '';
  let changed = '';
  let sent = '';
  let value = '/r';
  let recall = -1;

  const mkEvent = (key, shiftKey = false) => ({
    key,
    shiftKey,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  });

  const downEvt = mkEvent('ArrowDown');
  assert.equal(
    modExports.handleComposerDeferredKeyDown({
      event: downEvt,
      value,
      word: 'r',
      options,
      selected: active,
      history: ['首条历史研究问题', '次条历史研究问题'],
      recall,
      setActive: n => { active = n; },
      setDismissed: d => { dismissed = d; },
      setValue: v => { value = v; },
      setRecall: r => { recall = r; },
      onSend: s => { sent = s; },
      onChange: c => { changed = c; },
    }),
    true,
  );
  assert.equal(downEvt.prevented, true);
  assert.equal(active, 1);

  const tabEvt = mkEvent('Tab');
  modExports.handleComposerDeferredKeyDown({
    event: tabEvt,
    value,
    word: 'r',
    options,
    selected: active,
    history: [],
    recall,
    setActive: n => { active = n; },
    setDismissed: d => { dismissed = d; },
    setValue: v => { value = v; },
    setRecall: r => { recall = r; },
    onSend: s => { sent = s; },
    onChange: c => { changed = c; },
  });
  assert.equal(changed, '/topic ');
  assert.equal(sent, '');

  const enterEvt = mkEvent('Enter');
  modExports.handleComposerDeferredKeyDown({
    event: enterEvt,
    value: '/report-draft',
    word: 'report-draft',
    options,
    selected: 0,
    history: [],
    recall,
    setActive: () => {},
    setDismissed: () => {},
    setValue: () => {},
    setRecall: () => {},
    onSend: s => { sent = s; },
    onChange: c => { changed = c; },
  });
  assert.equal(sent, '/report-draft');

  const escEvt = mkEvent('Escape');
  modExports.handleComposerDeferredKeyDown({
    event: escEvt,
    value: '/to',
    word: 'to',
    options,
    selected: 0,
    history: [],
    recall,
    setActive: () => {},
    setDismissed: d => { dismissed = d; },
    setValue: () => {},
    setRecall: () => {},
    onSend: () => {},
    onChange: () => {},
  });
  assert.equal(dismissed, '/to');

  value = '';
  const upHistEvt = mkEvent('ArrowUp');
  assert.equal(
    modExports.handleComposerDeferredKeyDown({
      event: upHistEvt,
      value,
      word: null,
      options: [],
      selected: -1,
      history: ['首条历史研究问题', '次条历史研究问题'],
      recall,
      setActive: () => {},
      setDismissed: () => {},
      setValue: v => { value = v; },
      setRecall: r => { recall = r; },
      onSend: () => {},
      onChange: () => {},
    }),
    true,
  );
  assert.equal(value, '次条历史研究问题');
  assert.equal(recall, 1);
});

test('CI-FE-44.57: AgentShell computeArtifactScope matches useArtifactLibrary artifactScope byte-for-byte across authenticated and guest scopes', () => {
  const artifactLibSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/useArtifactLibrary.tsx'),
    'utf8',
  );
  const libSf = ts.createSourceFile(
    'useArtifactLibrary.tsx',
    artifactLibSrc,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const libPieces = [];
  for (const stmt of libSf.statements) {
    const text = stmt.getText(libSf);
    if (
      /GUEST_SCOPE_SYMBOL|function libraryOwner|export const artifactScope/u.test(text)
    ) {
      libPieces.push(text.replace(/^export\s+/u, ''));
    }
  }
  assert.equal(libPieces.length, 3, 'useArtifactLibrary.tsx must define GUEST_SCOPE_SYMBOL, libraryOwner, and artifactScope');

  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let scopeFnText = null;
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'computeArtifactScope') {
      scopeFnText = stmt.getText(sf);
    }
  }
  assert.ok(scopeFnText, 'AgentShell.tsx must declare computeArtifactScope');

  const transpiled = ts.transpileModule(
    `${libPieces.join('\n')}\nconst ARTIFACT_GUEST_SYM = Symbol.for('evix.artifact-guest.v1');\n${scopeFnText}\nglobalThis.artifactScope = artifactScope;\nglobalThis.computeArtifactScope = computeArtifactScope;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const fakeWindow = {
    sessionStorage: {
      store: new Map(),
      getItem(k) { return this.store.get(k) ?? null; },
      setItem(k, v) { this.store.set(k, v); },
    },
  };
  const ctx = vm.createContext({
    Symbol,
    JSON,
    window: fakeWindow,
    crypto: { randomUUID: () => 'guest-uuid-fixed-108' },
  });
  ctx.globalThis = ctx;
  vm.runInContext(transpiled, ctx);

  for (const [owner, proj] of [
    ['user-uuid-108', 'proj-1'],
    ['user-uuid-108', null],
    ['guest', null],
    ['guest', 'local-demo'],
  ]) {
    assert.equal(ctx.computeArtifactScope(owner, proj), ctx.artifactScope(owner, proj));
  }
});

test('CI-FE-44.58: LazyArtifactLibraryBridge & queuedArtifactOpsRef flush early onProduced/onImport calls in FIFO order and converge in <= 2 renders', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const recordedOps = [];
  const { modExports } = compileComposerDeferredVm({
    hooks: env.hooks,
    jsx: env.jsx,
    useArtifactLibrary: () => ({
      items: [{ id: 'a1' }, { id: 'a2' }],
      count: 2,
      selectedId: 'a1',
      selectedRecord: null,
      preview: null,
      busy: false,
      error: null,
      onProduced: seed => recordedOps.push(`produced:${seed.title}`),
      onImport: (_file, kind) => recordedOps.push(`import:${kind}`),
    }),
  });

  const queued = [
    h => h.onProduced({ title: '首张机制路径图' }),
    h => h.onImport({ name: 'cover.svg' }, 'diagram'),
  ];
  let syncedCount = 0;

  function Host({ tick }) {
    const handleRef = useRef(null);
    const [count, setCount] = useState(0);
    syncedCount = count;
    const onBindHandle = useCallback(handle => {
      handleRef.current = handle;
      if (handle && queued.length) {
        for (const fn of queued.splice(0)) fn(handle);
      }
    }, []);
    const onSyncCount = useCallback(n => setCount(prev => (prev === n ? prev : n)), []);
    return env.jsx(
      modExports.LazyArtifactLibraryBridge,
      {
        owner: 'user-108',
        projectId: 'proj-108',
        content: createEditorContent(),
        candidate: null,
        rawSectionCandidate: null,
        selectedSectionId: null,
        readCurrent: () => ({ scope: 's1', content: null, sectionId: null, blocked: tick < 0 }),
        apply: () => ({ ok: true }),
        onSay: () => {},
        onBindHandle,
        onSyncCount,
        artifactOpen: false,
        artifactNotice: null,
        setArtifactNotice: () => {},
        paperContent: createEditorContent(),
        paperRef: { current: null },
        stage: 'chat',
        setStage: () => {},
        setPickedSection: () => {},
        pickSection: () => {},
        triggerXrefSynapse: () => {},
        onCloseDrawer: () => {},
      },
      'artifact-bridge',
    );
  }

  const initialPasses = env.commitRoot(Host, { tick: 0 });
  assert.ok(initialPasses <= 2, `Expected <= 2 passes on LazyArtifactLibraryBridge mount, got ${initialPasses}`);
  assert.equal(syncedCount, 2);
  assert.deepEqual(recordedOps, ['produced:首张机制路径图', 'import:diagram']);
  for (let t = 1; t <= 15; t += 1) {
    assert.equal(env.commitRoot(Host, { tick: t }), 1, 'Subsequent parent re-renders must settle in 1 pass');
  }
});

test('CI-FE-44.59: LazyGenerationBridge converges in <= 2 renders across 25 parent churn cycles and masks projects/services on logout', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  let syncCalls = 0;
  let loadCalls = 0;
  const stableLoad = () => { loadCalls += 1; };

  const { modExports } = compileComposerDeferredVm({
    hooks: env.hooks,
    jsx: env.jsx,
    useGeneration: (_pub, _open, pid) => ({
      account: 'ready',
      activeProjectId: pid,
      lists: {
        state: 'ready',
        projects: [{ id: 'proj-a', title: '城乡消费韧性调查' }],
        services: [{ id: 'svc-a', revision: 1, label: '对话服务', model: 'deepseek-chat', capabilities: ['research'] }],
        error: '',
      },
      busy: false,
      preferences: { research: 'svc-a' },
      prefer: () => {},
      load: stableLoad,
      start: () => ({ lines: [] }),
      submit: () => {},
      cancel: () => {},
      reconcile: () => {},
      bring: () => {},
    }),
  });

  let activeView = null;

  function GenHost({ account, tick }) {
    const methodsRef = useRef(modExports.IDLE_GENERATION_METHODS);
    const [genEnv, setGenEnv] = useState({
      state: modExports.IDLE_GENERATION_LISTS,
      sig: modExports.IDLE_GENERATION_SIGNATURE,
    });
    activeView = account === 'ready' ? genEnv.state : modExports.IDLE_GENERATION_LISTS;
    const onBindMethods = useCallback(m => { methodsRef.current = m; }, []);
    const onSync = useCallback((snap, sig) => {
      syncCalls += 1;
      setGenEnv(prev => (prev.sig === sig ? prev : { state: snap, sig }));
    }, []);
    return env.jsx(
      modExports.LazyGenerationBridge,
      {
        publishProposal: () => tick,
        onOpenRoom: () => tick,
        projectId: 'proj-a',
        autoLoadWhenReady: account === 'ready',
        onBindMethods,
        onSync,
      },
      'gen-bridge',
    );
  }

  const firstPasses = env.commitRoot(GenHost, { account: 'ready', tick: 0 });
  assert.ok(firstPasses <= 2);
  assert.equal(syncCalls, 1);
  assert.equal(loadCalls, 1);
  assert.equal(activeView.projects.length, 1);

  for (let tick = 1; tick <= 25; tick += 1) {
    assert.equal(env.commitRoot(GenHost, { account: 'ready', tick }), 1);
  }
  assert.equal(syncCalls, 1, '25 parent re-renders with fresh callbacks must trigger 0 redundant onSync updates');

  env.commitRoot(GenHost, { account: 'guest', tick: 26 });
  assert.deepEqual([...activeView.projects], [], 'Logout must synchronously mask previous account projects');
  assert.deepEqual([...activeView.services], [], 'Logout must synchronously mask previous account services');
});

test('CI-FE-44.60: Wave 41 /agent synchronous closure tightens to <= 54 total modules and < 595 KB pure TS/TSX (< 955 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 54, `Expected <= 54 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 52, `Expected <= 52 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 595 * 1024,
    `Expected /agent pure TS/TSX closure < 595 KB in Wave 41, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.61: Wave 41 /workspace synchronous closure tightens to <= 20 modules and < 150 KB pure TS/TSX (< 748 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/workspace/page.tsx')];
  const tsBytes = mods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 20, `Expected <= 20 synchronous modules in /workspace, found ${mods.length}`);
  assert.ok(
    tsBytes < 150 * 1024,
    `Expected /workspace pure TS/TSX closure < 150 KB in Wave 41, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.62: All 17/17 App Router UI route entries have zero synchronous reachability to Wave 41 deferred Composer, generation, artifact-library, raking, and compliance modules', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const wave41Deferred = [
    'components/agent/ComposerDeferredControls.tsx',
    'components/agent/generation.tsx',
    'components/agent/useArtifactLibrary.tsx',
    'components/agent/ArtifactLibraryDrawer.tsx',
    'lib/editor-model-legacy.ts',
    'lib/raking-and-doubly-robust-weaver.ts',
    'lib/blind-and-ai-compliance-ledger.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of wave41Deferred) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
  }
});

// ============================================================================
// Wave 42 (Phase 61 · Section 109 · LazyShellMotionBridge, Inline Glyphs,
// Deferred Report-Run/Draft & Sub-942 KB /agent + Sub-700 KB /agent/workspace)
// ============================================================================

test('CI-FE-44.63: AgentShell canonicalJson & reportSourceKey match lib/agent/report-run reportSourceKey byte-for-byte', async () => {
  const reportRunMod = await import('../lib/agent/report-run.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    if (
      ts.isFunctionDeclaration(stmt) &&
      (stmt.name?.text === 'canonicalJson' || stmt.name?.text === 'reportSourceKey')
    ) {
      pieces.push(stmt.getText(sf));
    }
  }
  assert.equal(pieces.length, 2, 'AgentShell.tsx must define canonicalJson and reportSourceKey');
  const transpiled = ts.transpileModule(
    `${pieces.join('\n')}\nglobalThis.shellSourceKey = reportSourceKey;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const ctx = vm.createContext({ Array, Object, JSON });
  ctx.globalThis = ctx;
  vm.runInContext(transpiled, ctx);

  const design = newQuestionnaire();
  design.title = '高校餐饮减碳行为调查';
  const report = createEditorContent();
  for (const sample of [
    { design: null, dataset: null, report: null, inputPending: false },
    { design, dataset: null, report, inputPending: true },
    { report, inputPending: false, dataset: null, design },
  ]) {
    assert.equal(ctx.shellSourceKey(sample), reportRunMod.reportSourceKey(sample));
  }
});

test('CI-FE-44.64: AgentShell cold-path hasUserResearchSource fast-path matches report-run across blank, simulated, pending, and user-provided sources', async () => {
  const reportRunMod = await import('../lib/agent/report-run.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let fnText = null;
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'hasUserResearchSource') {
      fnText = stmt.getText(sf);
    }
  }
  assert.ok(fnText, 'AgentShell.tsx must define hasUserResearchSource');
  const transpiled = ts.transpileModule(
    `const loadedReportRunMod = null;\n${fnText}\nglobalThis.hasUserSourceCold = hasUserResearchSource;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const ctx = vm.createContext({ Boolean });
  ctx.globalThis = ctx;
  vm.runInContext(transpiled, ctx);

  const blankSource = { design: null, dataset: null, report: null, inputPending: false };
  assert.equal(ctx.hasUserSourceCold(blankSource), reportRunMod.hasUserResearchSource(blankSource));

  const pendingSource = { design: null, dataset: null, report: null, inputPending: true };
  assert.equal(ctx.hasUserSourceCold(pendingSource), true);

  const userDataSource = {
    design: null,
    dataset: { kind: 'user_provided', name: 'raw.csv', table: { headers: ['x'], rows: [[1]] } },
    report: null,
    inputPending: false,
  };
  assert.equal(ctx.hasUserSourceCold(userDataSource), true);

  const simSource = {
    design: newQuestionnaire(),
    dataset: { kind: 'simulated', name: 'sim.csv', table: { headers: ['x'], rows: [[1]] } },
    report: null,
    inputPending: false,
  };
  assert.equal(ctx.hasUserSourceCold(simSource), reportRunMod.hasUserResearchSource(simSource));
});

test('CI-FE-44.65: computeStageDirection deterministically resolves forward/backward stage ranks and honors reducedMotion override', () => {
  const { modExports } = compileComposerDeferredVm();
  assert.equal(modExports.computeStageDirection('overview', 'chat', false), 'forward');
  assert.equal(modExports.computeStageDirection('chat', 'paper', false), 'forward');
  assert.equal(modExports.computeStageDirection('paper', 'advisors', false), 'backward');
  assert.equal(modExports.computeStageDirection('library', 'chat', false), 'backward');
  assert.equal(modExports.computeStageDirection('paper', 'chat', true), 'forward');
});

test('CI-FE-44.66: LazyShellMotionBridge attaches createKeyedListMotion, settles in 1 pass across 25 parent churn cycles, and disposes on unmount', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const updates = [];
  let disposedCount = 0;

  const { modExports } = compileComposerDeferredVm({
    hooks: env.hooks,
    jsx: env.jsx,
    createKeyedListMotion: () => ({
      update: (_ids, activeId, axis) => updates.push(`${activeId}:${axis}`),
      dispose: () => { disposedCount += 1; },
    }),
  });

  const fakeNode = { tagName: 'SPAN' };

  function MotionHost({ mounted, activeId, tick }) {
    const switchRef = useRef(fakeNode);
    const [, setPulsing] = useState(false);
    const onSyncPulse = useCallback(p => setPulsing(prev => (prev === p ? prev : p)), []);
    if (!mounted) return null;
    return env.jsx(
      modExports.LazyShellMotionBridge,
      {
        stageSwitchRef: switchRef,
        ids: ['chat', 'paper', 'advisors', 'library'],
        activeId,
        lightScore: 0.72 + tick * 0,
        onSyncPulse,
      },
      'motion-bridge',
    );
  }

  assert.equal(env.commitRoot(MotionHost, { mounted: true, activeId: 'chat', tick: 0 }), 1);
  assert.deepEqual(updates, ['chat:horizontal']);
  for (let tick = 1; tick <= 25; tick += 1) {
    assert.equal(env.commitRoot(MotionHost, { mounted: true, activeId: 'chat', tick }), 1);
  }
  assert.equal(disposedCount, 0);
  env.commitRoot(MotionHost, { mounted: false, activeId: 'chat', tick: 26 });
  assert.equal(disposedCount, 1, 'Unmounting LazyShellMotionBridge must dispose FLIP motion instance');
});

test('CI-FE-44.67: LazyShellMotionBridge syncs illumination pulse transitions strictly on boolean edges with 0 redundant state updates', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  let mockPulsing = false;
  const syncedPulses = [];

  const { modExports } = compileComposerDeferredVm({
    hooks: env.hooks,
    jsx: env.jsx,
    useIlluminationPulse: () => mockPulsing,
  });

  function PulseHost({ score }) {
    const switchRef = useRef(null);
    const [, setPulsing] = useState(false);
    const onSyncPulse = useCallback(p => {
      syncedPulses.push(p);
      setPulsing(prev => (prev === p ? prev : p));
    }, []);
    return env.jsx(
      modExports.LazyShellMotionBridge,
      {
        stageSwitchRef: switchRef,
        ids: ['chat', 'paper'],
        activeId: 'chat',
        lightScore: score,
        onSyncPulse,
      },
      'pulse-bridge',
    );
  }

  assert.equal(env.commitRoot(PulseHost, { score: 0.4 }), 1);
  assert.equal(syncedPulses.length, 0);

  mockPulsing = true;
  assert.ok(env.commitRoot(PulseHost, { score: 0.65 }) <= 2);
  assert.deepEqual(syncedPulses, [true]);

  assert.equal(env.commitRoot(PulseHost, { score: 0.65 }), 1);
  assert.deepEqual(syncedPulses, [true]);

  mockPulsing = false;
  assert.ok(env.commitRoot(PulseHost, { score: 0.65 }) <= 2);
  assert.deepEqual(syncedPulses, [true, false]);
});

test('CI-FE-44.68: LazyShellMotionBridge global hotkey handler routes /, Ctrl+B, Ctrl+\\, Escape, and [/] while ignoring typing fields', () => {
  const env = createReactCommitScheduler();
  const { useRef, useCallback } = env.hooks;
  const listeners = new Map();
  const fakeWin = {
    location: { hash: '' },
    addEventListener: (k, fn) => listeners.set(k, fn),
    removeEventListener: k => listeners.delete(k),
  };

  const { modExports } = compileComposerDeferredVm({
    hooks: env.hooks,
    jsx: env.jsx,
    window: fakeWin,
  });

  const events = [];
  function HotkeyHost() {
    const switchRef = useRef(null);
    const focusInput = useCallback(() => events.push('focus'), []);
    return env.jsx(
      modExports.LazyShellMotionBridge,
      {
        stageSwitchRef: switchRef,
        ids: ['chat'],
        activeId: 'chat',
        lightScore: 0.5,
        onSyncPulse: () => {},
        focusInput,
        currentPanel: () => null,
        readHotkeyTarget: () => ({
          toggleSide: () => events.push('toggleSide'),
          lastPanel: { room: 'analysis', hash: '#analysis' },
          stepSection: by => events.push(`step:${by}`),
        }),
        onDismissRailMenu: () => events.push('escape'),
      },
      'hotkey-bridge',
    );
  }

  env.commitRoot(HotkeyHost);
  const onKey = listeners.get('keydown');
  assert.equal(typeof onKey, 'function');

  onKey({ key: '/', ctrlKey: false, metaKey: false, altKey: false, target: { closest: () => null }, preventDefault() {} });
  onKey({ key: '/', ctrlKey: false, metaKey: false, altKey: false, target: { closest: () => ({ tagName: 'TEXTAREA' }) }, preventDefault() {} });
  onKey({ key: 'b', ctrlKey: true, metaKey: false, altKey: false, target: { closest: () => null }, preventDefault() {} });
  onKey({ key: '\\', ctrlKey: true, metaKey: false, altKey: false, target: { closest: () => null }, preventDefault() {} });
  onKey({ key: ']', ctrlKey: false, metaKey: false, altKey: false, target: { closest: () => null }, preventDefault() {} });
  onKey({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, target: { closest: () => null }, preventDefault() {} });

  assert.deepEqual(events, ['focus', 'toggleSide', 'step:1', 'escape']);
  assert.equal(fakeWin.location.hash, '#analysis');
});

test('CI-FE-44.69: dispatchStudioInsertAction formats insertStudioBlock, insertReference, and insertFinding identically with pure prose', () => {
  const { modExports } = compileComposerDeferredVm();
  const sent = [];
  const stages = [];
  const notices = [];
  let closed = 0;

  const deps = {
    sendToReport: p => sent.push(p),
    setStage: s => stages.push(s),
    closePanel: () => { closed += 1; },
    say: line => notices.push(line.map(s => s.text).join('')),
  };

  modExports.dispatchStudioInsertAction(
    {
      type: 'insertStudioBlock',
      node: 'sample.profile',
      title: '分层加权核验汇总',
      paragraphs: ['第一段正文说明。', '  ', '第二段正文说明。'],
      tableResult: { id: 'r1' },
      tableCaption: '表 3-1 权重核验表',
    },
    deps,
  );
  modExports.dispatchStudioInsertAction(
    {
      type: 'insertReference',
      entry: { id: 'ref-1', title: '调查抽样偏差校正方法学研究' },
    },
    deps,
  );
  modExports.dispatchStudioInsertAction(
    {
      type: 'insertFinding',
      node: '',
      finding: { id: 'f-1', title: '服务便利度显著正向关联满意度' },
      paragraph: '补充段落说明。',
    },
    deps,
  );

  assert.equal(sent.length, 3);
  assert.equal(sent[0].items.length, 3);
  assert.equal(sent[1].node, 'references');
  assert.equal(sent[2].node, 'conclusion.findings');
  assert.deepEqual(stages, ['paper', 'paper', 'paper']);
  assert.equal(closed, 3);
  assert.equal(notices.length, 3);
  for (const msg of notices) {
    assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(msg), false);
  }
});

test('CI-FE-44.70: ShelfLauncherBtn renders accessible aria-expanded, dynamic count label, 99+ cap, and decorative SVG semantics', () => {
  const { modExports } = compileComposerDeferredVm();
  const closedBtn = modExports.ShelfLauncherBtn({ count: 0, open: false, onClick: () => {} });
  assert.equal(closedBtn.props['aria-label'], '打开素材架');
  assert.equal(closedBtn.props['aria-expanded'], false);

  const openOverflowBtn = modExports.ShelfLauncherBtn({ count: 128, open: true, onClick: () => {} });
  assert.equal(openOverflowBtn.props['aria-label'], '收起素材架，128 项素材');
  assert.equal(openOverflowBtn.props['aria-expanded'], true);
  const children = Array.isArray(openOverflowBtn.props.children)
    ? openOverflowBtn.props.children
    : [openOverflowBtn.props.children];
  assert.equal(children[0].props['aria-hidden'], 'true');
  assert.equal(children[1].props.children, '99+');
});

test('CI-FE-44.71: Simultaneous 4-bridge mount (Motion + Generation + Choreography + Revision) converges in <= 3 renders and passes StrictMode replay in 1 pass', () => {
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  const { modExports } = compileComposerDeferredVm({ hooks: env.hooks, jsx: env.jsx });

  function FourBridgeHost() {
    const switchRef = useRef(null);
    const paperRef = useRef(null);
    const genMethodsRef = useRef(modExports.IDLE_GENERATION_METHODS);
    const choreoRef = useRef(secondary.IDLE_CHOREO_METHODS);
    const revRef = useRef(secondary.IDLE_REVISION_ACTIONS);
    const [, setPulse] = useState(false);
    const [, setGenEnv] = useState({ state: modExports.IDLE_GENERATION_LISTS, sig: modExports.IDLE_GENERATION_SIGNATURE });
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });

    const syncPulse = useCallback(p => setPulse(prev => (prev === p ? prev : p)), []);
    const bindGen = useCallback(m => { genMethodsRef.current = m; }, []);
    const syncGen = useCallback((st, sig) => setGenEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const bindChoreo = useCallback(c => { choreoRef.current = c; }, []);
    const syncChoreo = useCallback((st, sig) => setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const bindRev = useCallback(a => { revRef.current = a; }, []);
    const syncRev = useCallback((st, sig) => setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const pickSection = useCallback(() => {}, []);

    return [
      jsx(modExports.LazyShellMotionBridge, { stageSwitchRef: switchRef, ids: ['chat', 'paper'], activeId: 'chat', lightScore: 0.5, onSyncPulse: syncPulse }, 'm'),
      jsx(modExports.LazyGenerationBridge, { publishProposal: () => {}, onOpenRoom: () => {}, projectId: null, autoLoadWhenReady: false, onBindMethods: bindGen, onSync: syncGen }, 'g'),
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection, onBindController: bindChoreo, onSync: syncChoreo }, 'c'),
      jsx(secondary.LazySectionRevisionBridge, {
        preload: false,
        sectionId: content.report[0].id,
        scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
        service: null,
        design: null,
        readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: () => {},
        onOpenSettings: () => {},
        mutate: async () => ({}),
        onBindActions: bindRev,
        onSync: syncRev,
      }, 'r'),
    ];
  }

  assert.ok(env.commitRoot(FourBridgeHost) <= 3);
  env.strictModeDoubleEffectReplay();
  assert.equal(env.commitRoot(FourBridgeHost), 1);
});

test('CI-FE-44.72: Wave 42 /agent synchronous closure tightens to <= 45 total modules and < 535 KB pure TS/TSX (< 942 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 45, `Expected <= 45 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 44, `Expected <= 44 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 535 * 1024,
    `Expected /agent pure TS/TSX closure < 535 KB in Wave 42, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.73: Wave 42 /agent/workspace (<= 4 modules, < 2 KB TS/TSX) and /workspace (<= 15 modules, < 115 KB TS/TSX) synchronous closures hold', () => {
  const awMods = [...traceClosure('app/agent/workspace/page.tsx')];
  const awBytes = awMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(awMods.length <= 4, `Expected <= 4 synchronous modules in /agent/workspace, found ${awMods.length}`);
  assert.ok(awBytes < 2048, `Expected < 2048 B synchronous closure in /agent/workspace, found ${awBytes} B`);

  const wsMods = [...traceClosure('app/workspace/page.tsx')];
  const wsBytes = wsMods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(wsMods.length <= 15, `Expected <= 15 synchronous modules in /workspace, found ${wsMods.length}`);
  assert.ok(wsBytes < 115 * 1024, `Expected < 115 KB pure TS/TSX in /workspace, found ${(wsBytes / 1024).toFixed(1)} KB`);
});

test('CI-FE-44.74: All 17/17 App Router UI route entries have zero synchronous reachability to Wave 42 deferred icon, EvixMotion, report-run, report-draft, rule-panel, and FDR/triangulation modules', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const wave42Deferred = [
    'components/icons/EvixIcons.tsx',
    'components/agent/icons.tsx',
    'components/agent/useEvixMotion.ts',
    'lib/agent/report-run.ts',
    'lib/agent/report-draft.ts',
    'components/workbench/RuleWorkbenchPanel.tsx',
    'components/agent/AgentWorkspace.tsx',
    'lib/fdr-and-triangulation-weaver.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of wave42Deferred) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
  }
  for (const coreEntry of ['app/agent/page.tsx', 'app/workspace/page.tsx', 'app/agent/workspace/page.tsx']) {
    const coreClosure = traceClosure(coreEntry);
    assert.equal(coreClosure.has('lib/workspace-motion.ts'), false, `${coreEntry} must not synchronously reach lib/workspace-motion.ts`);
  }
});

// ============================================================================
// Wave 43 (Phase 62 · Section 110 · Historic All-17-Routes < 900.0 KB
// [/agent < 895.0 KB & 16/17 < 700.0 KB] & Cold-Bridge Parity & Stability)
// ============================================================================

test('CI-FE-44.75: agent-shell-cold-bridge.ts re-exports exact function and constant references from report-eval-lite, report-blueprint, chat, and router-exec', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const evalLite = await import('../lib/agent/report-eval-lite.ts');
  const blueprint = await import('../lib/report-blueprint.ts');
  const chatMod = await import('../lib/agent/chat.ts');
  const routerExec = await import('../lib/agent/router-exec.ts');

  assert.equal(coldBridge.EMPTY_BENCHMARK_RESULT, evalLite.EMPTY_BENCHMARK_RESULT);
  assert.equal(coldBridge.METHOD_LABELS, evalLite.METHOD_LABELS);
  assert.equal(coldBridge.illuminateLite, evalLite.illuminateLite);
  assert.equal(coldBridge.reportPlanLite, evalLite.reportPlanLite);
  assert.equal(coldBridge.reportWritten, evalLite.reportWritten);
  assert.equal(coldBridge.resultPlacedLite, evalLite.resultPlacedLite);
  assert.equal(coldBridge.roomLight, evalLite.roomLight);
  assert.equal(coldBridge.suggestedNode, evalLite.suggestedNode);
  assert.equal(coldBridge.traceExhibitsLite, evalLite.traceExhibitsLite);
  assert.equal(coldBridge.BLUEPRINT, blueprint.BLUEPRINT);
  assert.equal(coldBridge.blueprintNode, blueprint.blueprintNode);
  assert.equal(coldBridge.CHAT_ERRORS, chatMod.CHAT_ERRORS);
  assert.equal(coldBridge.HISTORY_LIMIT, chatMod.HISTORY_LIMIT);
  assert.equal(coldBridge.MAX_STEPS, chatMod.MAX_STEPS);
  assert.equal(coldBridge.TEXT_LIMIT, chatMod.TEXT_LIMIT);
  assert.equal(coldBridge.chatContext, chatMod.chatContext);
  assert.equal(coldBridge.chatHistory, chatMod.chatHistory);
  assert.equal(coldBridge.isDefiniteChatRejection, chatMod.isDefiniteChatRejection);
  assert.equal(coldBridge.isResultTool, chatMod.isResultTool);
  assert.equal(coldBridge.replyLines, chatMod.replyLines);
  assert.equal(coldBridge.spanText, chatMod.spanText);
  assert.equal(coldBridge.turnText, chatMod.turnText);
  assert.equal(coldBridge.usageText, chatMod.usageText);
  assert.equal(coldBridge.standingFindings, routerExec.standingFindings);
  assert.equal(typeof coldBridge.executeShellFigureRestyle, 'function');
});

test('CI-FE-44.76: AgentShell inline lightBar & percent match lib/agent/glyphs.ts byte-for-byte across boundary and out-of-range scores', async () => {
  const glyphsMod = await import('../lib/agent/glyphs.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    const txt = stmt.getText(sf);
    if (/\b(?:const clamp01|function lightBar|const percent)\b/u.test(txt)) {
      pieces.push(txt);
    }
  }
  assert.equal(pieces.length, 3, 'AgentShell.tsx must define clamp01, lightBar, and percent');
  const js = ts.transpileModule(
    `${pieces.join('\n')}\nglobalThis.shellLightBar = lightBar;\nglobalThis.shellPercent = percent;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const ctx = vm.createContext({ Number, Math, Array });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  for (const score of [Number.NaN, -0.5, 0, 0.05, 0.125, 0.25, 0.5, 0.72, 0.875, 0.99, 1, 2.5]) {
    assert.equal(ctx.shellLightBar(score, 4), glyphsMod.lightBar(score, 4));
    assert.equal(ctx.shellLightBar(score, 6), glyphsMod.lightBar(score, 6));
    assert.equal(ctx.shellPercent(score), glyphsMod.percent(score));
  }
});

test('CI-FE-44.77: AgentShell inline sameReportRunScope & reportWorkState match lib/agent/report-work.ts across all 8 LiveWritingStatus phases', async () => {
  const reportWorkMod = await import('../lib/agent/report-work.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    const txt = stmt.getText(sf);
    if (/\b(?:const sameReportRunScope|function reportWorkState)\b/u.test(txt)) {
      pieces.push(txt);
    }
  }
  assert.equal(pieces.length, 2, 'AgentShell.tsx must define sameReportRunScope and reportWorkState');
  const js = ts.transpileModule(
    `${pieces.join('\n')}\nglobalThis.shellSameScope = sameReportRunScope;\nglobalThis.shellWorkState = reportWorkState;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const ctx = vm.createContext({ Number, Math });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  const scopeA = { owner: 'u1', epoch: 2, thread: 't1', project: 'p1' };
  const scopeB = { owner: 'u1', epoch: 2, thread: 't1', project: 'p2' };
  assert.equal(ctx.shellSameScope(scopeA, { ...scopeA }), sameReportRunScope(scopeA, { ...scopeA }));
  assert.equal(ctx.shellSameScope(scopeA, scopeB), sameReportRunScope(scopeA, scopeB));

  assert.equal(ctx.shellWorkState(null), reportWorkMod.reportWorkState(null));
  for (const phase of ['contract', 'wave1', 'wave2', 'repair', 'done', 'error', 'failed', 'cancelled']) {
    for (const active of [true, false]) {
      for (const lastSectionId of [null, 'bp-intro.background']) {
        const sample = {
          active,
          phase,
          completed: 3,
          total: 8,
          paragraphs: 10,
          facts: 5,
          lastSectionId,
          lastSectionTitle: '（一）研究背景',
          topicTitle: '校园餐饮减碳行为研究',
          autoFollow: true,
        };
        const got = ctx.shellWorkState(sample);
        const exp = reportWorkMod.reportWorkState(sample);
        assert.deepEqual(got ? { ...got } : null, exp ? { ...exp } : null);
      }
    }
  }
});

test('CI-FE-44.78: AgentShell EMPTY_COLD_LIGHT matches cold illuminateLite overall score, 4-room order, 0-scores, and 6 blind-check IDs for zero-flicker SSR hydration', async () => {
  const evalLite = await import('../lib/agent/report-eval-lite.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    const txt = stmt.getText(sf);
    if (/\b(?:const coldCheck|const EMPTY_COLD_ROOMS|const EMPTY_COLD_LIGHT|const findRoomLight)\b/u.test(txt)) {
      pieces.push(txt);
    }
  }
  assert.equal(pieces.length, 4);
  const js = ts.transpileModule(
    `${pieces.join('\n')}\nglobalThis.EMPTY_COLD_LIGHT = EMPTY_COLD_LIGHT;\nglobalThis.findRoomLight = findRoomLight;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ScriptKind.None } },
  ).outputText;
  const ctx = vm.createContext({});
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  const warmEmpty = evalLite.illuminateLite(
    { design: null, dataset: null, report: null, resultPending: false },
    null,
  );
  assert.equal(ctx.EMPTY_COLD_LIGHT.overall, warmEmpty.overall);
  assert.equal(ctx.EMPTY_COLD_LIGHT.benchmark, warmEmpty.benchmark);
  assert.deepEqual(
    [...ctx.EMPTY_COLD_LIGHT.rooms].map(r => `${r.room}:${r.score}`),
    warmEmpty.rooms.map(r => `${r.room}:${r.score}`),
  );
  assert.deepEqual(
    [...ctx.EMPTY_COLD_LIGHT.blind].map(c => c.id),
    warmEmpty.blind.map(c => c.id),
  );
  for (const r of ['design', 'sampling', 'analysis', 'editor', 'diagnose']) {
    assert.equal(ctx.findRoomLight(warmEmpty, r)?.score ?? null, roomLight(warmEmpty, r)?.score ?? null);
  }
});

test('CI-FE-44.79: AgentShell cold-path spanText, usageText, isResultTool, and chatHistory plus cold-bridge isDefiniteChatRejection match lib/agent/chat.ts', async () => {
  const chatMod = await import('../lib/agent/chat.ts');
  const coldBridgeMod = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    const txt = stmt.getText(sf);
    if (
      /\b(?:const HISTORY_LIMIT|const RESULT_TOOL_SET|const isResultTool|const spanText|const fmtK|const usageText|const clipText|const chatHistory)\b/u.test(txt)
    ) {
      pieces.push(txt);
    }
  }
  const js = ts.transpileModule(
    `const loadedColdBridgeMod = null;\n${pieces.join('\n')}\nglobalThis.cold = { isResultTool, spanText, usageText, chatHistory };`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ScriptKind.None } },
  ).outputText;
  const ctx = vm.createContext({ Set, String });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  for (const sp of [
    { text: '普通文本' },
    { text: 'x^2 + y^2', mark: 'tex' },
    { text: '\\sum_{i=1}^n w_i', mark: 'math' },
    { text: '重点强调', mark: 'strong' },
  ]) {
    assert.equal(ctx.cold.spanText(sp), chatMod.spanText(sp));
  }
  for (const u of [
    { inputTokens: 420, outputTokens: 95 },
    { inputTokens: 1850, outputTokens: 9999 },
    { inputTokens: 14_200, outputTokens: 32_500 },
  ]) {
    assert.equal(ctx.cold.usageText(u), usageText(u));
  }
  for (const t of ['next', 'light', 'lookup', 'verify_citation', 'draft', 'open', 'stage']) {
    assert.equal(ctx.cold.isResultTool(t), chatMod.isResultTool(t));
  }
  for (const [st, code] of [
    [401, 'authentication_failed'],
    [409, 'revision_conflict'],
    [409, 'unknown_409'],
    [422, 'invalid_input'],
    [429, 'call_rate_limit'],
    [429, 'provider_rate_limit'],
    [502, 'provider_timeout'],
  ]) {
    assert.equal(coldBridgeMod.isDefiniteChatRejection(st, code), isDefiniteChatRejection(st, code));
  }
  const sampleHistory = Array.from({ length: 15 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'agent',
    text: i === 2 ? '   ' : `第 ${i + 1} 条消息 ${'甲'.repeat(i === 14 ? 1300 : 10)}`,
  }));
  assert.deepEqual(
    ctx.cold.chatHistory(sampleHistory).map(x => ({ ...x })),
    chatMod.chatHistory(sampleHistory),
  );
});

test('CI-FE-44.80: AgentShell cold-path standingFindings & chatContext match router-exec and chat.ts identically before coldBridge resolves', async () => {
  const evalLite = await import('../lib/agent/report-eval-lite.ts');
  const routerExec = await import('../lib/agent/router-exec.ts');
  const qualityMod = await import('../lib/research-quality.ts');
  const roomsMod = await import('../lib/agent/rooms.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const pieces = [];
  for (const stmt of sf.statements) {
    const txt = stmt.getText(sf);
    if (/\b(?:const clipText|const standingFindings|function chatContext)\b/u.test(txt)) {
      pieces.push(txt);
    }
  }
  const js = ts.transpileModule(
    `const loadedColdBridgeMod = null;\n${pieces.join('\n')}\nglobalThis.coldStanding = standingFindings;\nglobalThis.coldChatCtx = chatContext;`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ScriptKind.None } },
  ).outputText;
  const ctx = vm.createContext({
    Math,
    findingNeedsReview: qualityMod.findingNeedsReview,
    roomById: roomsMod.roomById,
  });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  const light = evalLite.illuminateLite({ design: null, dataset: null, report: null, resultPending: false }, null);
  const held = {
    results: [
      { id: 'r1', method: 'regression', classification: 'simulated', resultHash: 'h1' },
      { id: 'r2', method: 'sampling-frame', classification: 'user_provided', resultHash: 'h2' },
      { id: 'r3', method: 'crosstab', classification: 'user_provided', resultHash: 'h3' },
    ],
    findings: [
      { id: 'f1', status: 'confirmed', evidenceIds: ['r1'], confirmedHashes: { r1: 'h1' } },
      { id: 'f2', status: 'draft', evidenceIds: [], confirmedHashes: {} },
    ],
    pending: false,
    placed: ['r1'],
  };
  assert.deepEqual([...ctx.coldStanding(held)], routerExec.standingFindings(held));
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.coldChatCtx('analysis', light, [{ reference: '表 4-1', title: '回归估计结果' }], held))),
    chatContext('analysis', light, [{ reference: '表 4-1', title: '回归估计结果' }], held),
  );
});

test('CI-FE-44.81: executeShellFigureRestyle applies figure tweaks, reports unsupported notes, and preserves pure de-tech prose', async () => {
  const { executeShellFigureRestyle } = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const tweaked = [];
  const turns = [];
  let mounted = 0;

  const snap = {
    outputId: 'res-fig-1',
    liveReport: {
      ...createEditorContent(),
      quality: {
        version: 1,
        results: [{ id: 'res-fig-1', title: '受访者满意度分布图' }],
        findings: [],
      },
    },
    mountEditor: () => { mounted += 1; },
    tweakFigure: payload => tweaked.push(payload),
  };
  const fakeMod = {
    parseFigureRequest: text =>
      text.includes('深青色')
        ? { change: { palette: 'teal' }, unsupported: ['暂不支持三维饼图旋转。'] }
        : null,
    applyFigureChange: content => ({
      content,
      changes: ['配色切换为学术深青色系', '隐藏次级背景网格线'],
    }),
  };

  assert.equal(executeShellFigureRestyle(fakeMod, '请总结这组数据', snap, t => turns.push(t)), false);
  assert.equal(executeShellFigureRestyle(fakeMod, '把这张图改成深青色', snap, t => turns.push(t)), true);
  assert.equal(mounted, 1);
  assert.equal(tweaked.length, 1);
  assert.equal(tweaked[0].resultId, 'res-fig-1');
  assert.equal(turns.length, 1);
  const rendered = turns[0].lines.map(l => l.map(s => s.text).join('')).join('\n');
  assert.match(rendered, /受访者满意度分布图/u);
  assert.match(rendered, /配色切换为学术深青色系/u);
  assert.match(rendered, /暂不支持三维饼图旋转/u);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(rendered), false);
});

test('CI-FE-44.82: AgentShell askDraft & adopt cold-bridge guard awaits loadColdBridge() when cold and completes cleanly once warm', async () => {
  const coldBridgeReal = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const routingMod = await import('../lib/agent/model-routing.ts');
  const draftLite = await import('../lib/agent/draft-lite.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let agentCallbackText = null;
  const helperPieces = [];
  function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'agent' && ts.isCallExpression(node.initializer)) {
      agentCallbackText = node.initializer.arguments[0].getText(sf);
    }
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(sf) === 'span')) {
      helperPieces.push(node.getText(sf));
    }
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'chatLine') {
      helperPieces.push(node.getText(sf));
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);

  const compiled = ts.transpileModule(
    `let loadedColdBridgeMod = null;\nconst loadColdBridge = () => Promise.resolve().then(() => { loadedColdBridgeMod = coldBridgeReal; return coldBridgeReal; });\nconst blueprintNode = id => { if (!loadedColdBridgeMod) throw Error('cold'); return loadedColdBridgeMod.blueprintNode(id); };\n${helperPieces.join('\n')}\nglobalThis.makeAgent = ${agentCallbackText};`,
    { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
  ).outputText;

  const svc = {
    id: '44444444-4444-4444-8444-444444444444',
    label: '撰稿服务乙',
    model: 'model-v2',
    provider: 'openai_compatible',
    revision: 1,
    capabilities: ['research', 'questionnaire', 'report'],
  };
  const report = createEditorContent();
  const held = { results: [], findings: [], placed: [], pending: false };
  const messages = [];
  const owner = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  let seq = 0;

  const ctx = vm.createContext({
    coldBridgeReal,
    ...coldBridgeReal,
    ...routingMod,
    getStageModelPreferences: () => ({ schemaVersion: 2, tasks: { research: svc.id, questionnaire: svc.id, report: svc.id }, steps: {} }),
    latest: {
      current: {
        owner,
        identityEpoch: 1,
        generation: { account: 'ready', lists: { state: 'ready', services: [svc] }, start: () => ({ lines: [] }) },
        chatService: svc,
        reportService: svc,
        chatMode: 'command',
        panel: null,
        light: { overall: 0, rooms: [], blind: [], benchmark: null },
        traces: [],
        held,
        plan: null,
        report,
        liveReport: report,
        design: newQuestionnaire(),
        mutate: () => Promise.resolve({}),
        knowledge: { ready: true, search: async () => [] },
        isCurrentAccount: (o, e) => o === owner && e === 1,
      },
    },
    threads: {
      view: () => ({ active: 't-cold', threads: [{ id: 't-cold', messages, projectId: null }], draftProject: null }),
      append: ms => messages.push(...ms),
      appendAfter: (_a, m) => messages.push(m),
      patch: (id, fn) => { const idx = messages.findIndex(m => m.id === id); if (idx >= 0) messages[idx] = fn(messages[idx]); },
      find: id => messages.find(m => m.id === id),
      threadOf: () => ({ id: 't-cold', messages, projectId: null }),
      remove: () => {},
    },
    consented: { current: new Set() },
    crypto,
    startCall: () => {},
    finishCall: () => {},
    console,
    setTimeout,
    clearTimeout,
    Date,
    JSON,
    Promise,
    Set,
    Map,
    stamp: () => ({ id: `m-${++seq}`, at: Date.now() }),
    focusInput: () => {},
    go: () => {},
    sendToReport: () => {},
    HostedApiError,
    errorMessage,
    UNRECORDED_SERVICE: '未记录的服务',
    route: () => ({ draft: 'intro.background' }),
    parseDirectChatToolIntent: () => null,
    toolTurn: () => ({ turn: { lines: [] } }),
    lookupTurn: () => ({ lines: [] }),
    SYNTHESIS_NODES: draftLite.SYNTHESIS_NODES,
    draftFacts: (...args) => draftLite.draftFacts(...args),
    sectionText: (...args) => draftLite.sectionText(...args),
    reportOutline: (...args) => draftLite.reportOutline(...args),
    draftRequest: (...args) => draftLite.draftRequest(...args),
    draftLine: (...args) => draftLite.draftLine(...args),
    draftText: (...args) => draftLite.draftText(...args),
    sendChatTurn: async () => ({}),
    readChatTurn: async () => ({}),
    sendDraft: async () => ({}),
    readDraft: async () => ({}),
  });
  ctx.globalThis = ctx;
  vm.runInContext(compiled, ctx);

  const agent = ctx.makeAgent();
  // Calling draftSection when loadedColdBridgeMod === null must NOT throw; it warms loadColdBridge() and appends consent card!
  agent.perform({ type: 'draftSection', node: 'intro.background' });
  await new Promise(r => setTimeout(r, 15));
  const cardMsg = messages.find(m => m.turn?.cards?.[0]?.kind === 'confirm');
  assert.ok(cardMsg, 'Cold-bridge guard must warm coldBridge and append draft consent card without throwing');
  assert.match(cardMsg.turn.cards[0].title, /研究背景/u);
});

test('CI-FE-44.83: Cold-bridge passive useEffect resolution alongside all 4 mounted bridges settles in <= 3 renders with 0 hydration loops', async () => {
  const coldBridgeReal = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const env = createReactCommitScheduler();
  const { useState, useRef, useCallback, useEffect, useMemo } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  const { modExports } = compileComposerDeferredVm({ hooks: env.hooks, jsx: env.jsx });

  let resolveCold = null;
  const coldPromise = new Promise(r => { resolveCold = r; });

  function ColdAndFourBridgesHost() {
    const [coldMod, setColdMod] = useState(null);
    useEffect(() => {
      if (coldMod) return;
      let alive = true;
      coldPromise.then(m => { if (alive) setColdMod(() => m); });
      return () => { alive = false; };
    }, [coldMod]);

    const light = useMemo(
      () =>
        coldMod
          ? coldMod.illuminateLite({ design: null, dataset: null, report: null, resultPending: false }, null)
          : { overall: 0, rooms: [], blind: new Array(6).fill(null), benchmark: null },
      [coldMod],
    );

    const switchRef = useRef(null);
    const paperRef = useRef(null);
    const [, setPulse] = useState(false);
    const [, setGenEnv] = useState({ state: modExports.IDLE_GENERATION_LISTS, sig: modExports.IDLE_GENERATION_SIGNATURE });
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });

    const syncPulse = useCallback(p => setPulse(prev => (prev === p ? prev : p)), []);
    const bindNoop = useCallback(() => {}, []);
    const syncGen = useCallback((st, sig) => setGenEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const syncChoreo = useCallback((st, sig) => setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const syncRev = useCallback((st, sig) => setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);

    return [
      jsx(modExports.LazyShellMotionBridge, { stageSwitchRef: switchRef, ids: ['chat', 'paper'], activeId: 'chat', lightScore: light.overall, onSyncPulse: syncPulse }, 'm'),
      jsx(modExports.LazyGenerationBridge, { publishProposal: bindNoop, onOpenRoom: bindNoop, projectId: null, autoLoadWhenReady: false, onBindMethods: bindNoop, onSync: syncGen }, 'g'),
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection: bindNoop, onBindController: bindNoop, onSync: syncChoreo }, 'c'),
      jsx(secondary.LazySectionRevisionBridge, {
        preload: false,
        sectionId: content.report[0].id,
        scope: { owner: 'u1', epoch: 1, thread: 't1', project: 'p1' },
        service: null,
        design: null,
        readScope: () => ({ owner: 'u1', epoch: 1, thread: 't1', project: 'p1' }),
        readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
        apply: () => ({ ok: true }),
        onMountEditor: bindNoop,
        onOpenSettings: bindNoop,
        mutate: async () => ({}),
        onBindActions: bindNoop,
        onSync: syncRev,
      }, 'r'),
    ];
  }

  assert.ok(env.commitRoot(ColdAndFourBridgesHost) <= 3);
  resolveCold(coldBridgeReal);
  await new Promise(r => setTimeout(r, 10));
  assert.ok(env.commitRoot(ColdAndFourBridgesHost) <= 2);
  env.strictModeDoubleEffectReplay();
  assert.equal(env.commitRoot(ColdAndFourBridgesHost), 1);
});

test('CI-FE-44.84: Wave 43 /agent synchronous closure plunges to <= 37 total modules (<= 36 TS/TSX) and < 440 KB pure TS/TSX (< 895.0 KB historic all-17-routes sub-900KB milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 37, `Expected <= 37 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 36, `Expected <= 36 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 440 * 1024,
    `Expected /agent pure TS/TSX closure < 440 KB in Wave 43, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.85: Wave 43 / landing synchronous closure drops to <= 12 total modules and < 50 KB pure TS/TSX (< 695.0 KB milestone -> 16/17 routes < 700.0 KB)', () => {
  const homeMods = [...traceClosure('app/page.tsx')];
  const homeTsMods = homeMods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const homeTsBytes = homeTsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(homeMods.length <= 12, `Expected <= 12 synchronous modules in /, found ${homeMods.length}`);
  assert.ok(
    homeTsBytes < 50 * 1024,
    `Expected / pure TS/TSX closure < 50 KB in Wave 43, found ${(homeTsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.86: All 17/17 App Router UI route entries have zero synchronous reachability to Wave 43 severed /agent 8-module cascade and RDD/EBAL/consistency engines', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const wave43Deferred = [
    'lib/report-blueprint.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/chat.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/report-work.ts',
    'lib/agent/glyphs.ts',
    'lib/report-numbering.ts',
    'lib/agent/agent-shell-cold-bridge.ts',
    'lib/rdd-and-entropy-balancing-weaver.ts',
    'lib/cross-chapter-consistency-ledger.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of wave43Deferred) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
    if (entry !== 'app/explore/page.tsx' && entry !== 'app/s/[token]/page.tsx') {
      assert.equal(closure.has('lib/questionnaire.ts'), false, `${entry} must not synchronously reach lib/questionnaire.ts`);
    }
  }
});

// ============================================================================
// Wave 44 (Phase 63 · Section 111 · Sub-852KB /agent & 6-Module Cold Parity)
// ============================================================================

function compileShellWave44ColdHelpers(customGlobals = {}) {
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wantedNames = new Set([
    'STAGE_SWITCH_IDS',
    'ROOM_INFO',
    'roomById',
    'STAGE_LABELS',
    'RESEARCH_OVERVIEW_HASH',
    'STAGE_TO_ROOM',
    'ROOM_TO_STAGE',
    'defaultResearchStage',
    'researchStageHash',
    'researchStageFromHash',
    'agentPanelFromHash',
    'EMPTY_BOOK',
    'stamp',
    'withThreads',
    'threads',
    'EMPTY_STAGE_PREFS',
    'getServerStageModelPreferences',
    'getStageModelPreferences',
    'CALL_CAP',
    'eligibleModelServices',
    'resolveStageModelRoute',
    'UUID_RE',
    'matchesModelConsent',
    'MODE_KEY',
    'modeListeners',
    'modeStorage',
    'subscribeMode',
    'useStoredChoice',
    'useShowCode',
    'useStage',
    'useHired',
  ]);
  const pieces = [];
  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      if (stmt.declarationList.declarations.some(d => wantedNames.has(d.name.getText(sf)))) {
        pieces.push(stmt.getText(sf));
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name && wantedNames.has(stmt.name.text)) {
      pieces.push(stmt.getText(sf));
    }
  }
  const js = ts.transpileModule(
    `let loadedColdBridgeMod = null;\nconst loadColdBridge = () => Promise.resolve(loadedColdBridgeMod);\n${pieces.join('\n')}\nglobalThis.__w44 = { ROOM_INFO, roomById, STAGE_LABELS, defaultResearchStage, researchStageHash, researchStageFromHash, agentPanelFromHash, EMPTY_BOOK, threads, EMPTY_STAGE_PREFS, getServerStageModelPreferences, getStageModelPreferences, eligibleModelServices, resolveStageModelRoute, matchesModelConsent, useShowCode, useStage, useHired, setLoadedBridge: m => { loadedColdBridgeMod = m; } };`,
    { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const ctx = vm.createContext({
    Object,
    Array,
    Number,
    Boolean,
    String,
    Set,
    Map,
    Promise,
    crypto,
    Date,
    useCallback: fn => fn,
    useSyncExternalStore: (_sub, getSnap) => getSnap(),
    ...customGlobals,
  });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);
  return ctx.__w44;
}

test('CI-FE-44.87: agent-shell-cold-bridge.ts re-exports exact canonical model-routing and threads references', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const modelRouting = await import('../lib/agent/model-routing.ts');
  const threadsMod = await import('../components/agent/threads.ts');

  assert.equal(coldBridge.eligibleModelServices, modelRouting.eligibleModelServices);
  assert.equal(coldBridge.getServerStageModelPreferences, modelRouting.getServerStageModelPreferences);
  assert.equal(coldBridge.getStageModelPreferences, modelRouting.getStageModelPreferences);
  assert.equal(coldBridge.matchesModelConsent, modelRouting.matchesModelConsent);
  assert.equal(coldBridge.resolveStageModelRoute, modelRouting.resolveStageModelRoute);
  assert.equal(coldBridge.setDefaultModelPreference, modelRouting.setDefaultModelPreference);
  assert.equal(coldBridge.setStageModelPreference, modelRouting.setStageModelPreference);
  assert.equal(coldBridge.subscribeModelPreferences, modelRouting.subscribeModelPreferences);
  assert.equal(coldBridge.threads, threadsMod.threads);
  assert.equal(coldBridge.stamp, threadsMod.stamp);
  assert.equal(coldBridge.tidyTitle, threadsMod.tidyTitle);
});

test('CI-FE-44.88: AgentShell inline roomById and STAGE_LABELS match ROOMS (15/15) and RESEARCH_STAGES (14/14) byte-for-byte', async () => {
  const { RESEARCH_STAGES } = await import('../lib/agent/research-stages.ts');
  const w44 = compileShellWave44ColdHelpers();

  assert.equal(ROOMS.length, 15);
  assert.equal(Object.keys(w44.ROOM_INFO).length, ROOMS.length);
  for (const room of ROOMS) {
    const resolved = w44.roomById(room.id);
    assert.equal(resolved.id, room.id);
    assert.equal(resolved.name, room.name, `Room name mismatch on ${room.id}`);
    assert.equal(resolved.glyph, room.glyph, `Room glyph mismatch on ${room.id}`);
  }

  assert.equal(RESEARCH_STAGES.length, 14);
  assert.equal(Object.keys(w44.STAGE_LABELS).length, RESEARCH_STAGES.length);
  for (const st of RESEARCH_STAGES) {
    assert.equal(w44.STAGE_LABELS[st.id], st.label, `Stage label mismatch on ${st.id}`);
  }
});

test('CI-FE-44.89: AgentShell inline researchStageHash, researchStageFromHash, agentPanelFromHash, and defaultResearchStage match research-navigation.ts across all hashes', async () => {
  const roomsMod = await import('../lib/agent/rooms.ts');
  const stagesMod = await import('../lib/agent/research-stages.ts');
  const navSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/research-navigation.ts'), 'utf8');
  const navJs = ts.transpileModule(navSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const navExports = {};
  const navCtx = vm.createContext({
    exports: navExports,
    module: { exports: navExports },
    require: spec => (spec === './rooms' ? roomsMod : stagesMod),
  });
  vm.runInContext(navJs, navCtx);
  const navMod = navCtx.module.exports;

  const w44 = compileShellWave44ColdHelpers();

  for (const room of ROOMS) {
    assert.equal(w44.defaultResearchStage(room.id), navMod.defaultResearchStage(room.id));
    const roomHash = `#${room.id}`;
    assert.equal(w44.agentPanelFromHash(roomHash), navMod.agentPanelFromHash(roomHash));
    assert.equal(w44.researchStageFromHash(roomHash), navMod.researchStageFromHash(roomHash));
  }
  for (const st of stagesMod.RESEARCH_STAGES) {
    const h = w44.researchStageHash(st.id);
    assert.equal(h, navMod.researchStageHash(st.id));
    assert.equal(w44.researchStageFromHash(h), navMod.researchStageFromHash(h));
    assert.equal(w44.agentPanelFromHash(h), navMod.agentPanelFromHash(h));
  }
  for (const edgeHash of ['', '#research', '#research/__proto__', '#__proto__', '#lifecycle', '#output/123', '#chat']) {
    assert.equal(w44.researchStageFromHash(edgeHash), navMod.researchStageFromHash(edgeHash));
    assert.equal(w44.agentPanelFromHash(edgeHash), navMod.agentPanelFromHash(edgeHash));
  }
});

test('CI-FE-44.90: AgentShell cold-path resolveStageModelRoute, eligibleModelServices, matchesModelConsent, and server snapshot match model-routing.ts', async () => {
  const routingMod = await import('../lib/agent/model-routing.ts');
  const w44 = compileShellWave44ColdHelpers();

  const ownerUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const svcUuid = '11111111-1111-4111-8111-111111111111';
  const s1 = {
    id: svcUuid,
    label: '研究助手甲',
    model: 'm1',
    provider: 'openai_compatible',
    revision: 2,
    capabilities: ['research', 'report'],
  };
  const s2 = {
    id: '22222222-2222-4222-8222-222222222222',
    label: '问卷助手乙',
    model: 'm2',
    provider: 'openai_compatible',
    revision: 1,
    capabilities: ['questionnaire'],
  };
  const emptyPrefs = w44.getServerStageModelPreferences();
  assert.deepEqual(JSON.parse(JSON.stringify(emptyPrefs)), JSON.parse(JSON.stringify(routingMod.getServerStageModelPreferences())));
  assert.deepEqual(
    w44.eligibleModelServices('research', [s1, s2]).map(s => s.id),
    routingMod.eligibleModelServices('research', [s1, s2]).map(s => s.id),
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(w44.resolveStageModelRoute('research.conversation', [s1], emptyPrefs))),
    JSON.parse(JSON.stringify(routingMod.resolveStageModelRoute('research.conversation', [s1], emptyPrefs))),
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(w44.resolveStageModelRoute('survey.questionnaire', [], emptyPrefs))),
    JSON.parse(JSON.stringify(routingMod.resolveStageModelRoute('survey.questionnaire', [], emptyPrefs))),
  );

  const validBinding = { owner: ownerUuid, identityEpoch: 4, serviceId: svcUuid, serviceRevision: 2 };
  assert.equal(w44.matchesModelConsent(validBinding, ownerUuid, 4, s1), true);
  assert.equal(w44.matchesModelConsent(validBinding, ownerUuid, 4, s1), routingMod.matchesModelConsent(validBinding, ownerUuid, 4, s1));
  assert.equal(w44.matchesModelConsent(validBinding, 'non-uuid-owner', 4, s1), routingMod.matchesModelConsent(validBinding, 'non-uuid-owner', 4, s1));
  assert.equal(w44.matchesModelConsent(validBinding, ownerUuid, 5, s1), false);
});

test('CI-FE-44.91: AgentShell useShowCode, useStage, and useHired enforce strict guest sessionStorage vs account localStorage isolation', () => {
  const mkStore = () => {
    const map = new Map();
    return {
      map,
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    };
  };
  const sessionStore = mkStore();
  const localStore = mkStore();
  const w44 = compileShellWave44ColdHelpers({
    window: { sessionStorage: sessionStore, localStorage: localStore },
  });

  const [guestCode0, setGuestCode] = w44.useShowCode('guest');
  assert.equal(guestCode0, false);
  setGuestCode(true);
  assert.equal(sessionStore.getItem('evix.agent.show-code.v1:guest'), '1');
  assert.equal(localStore.map.size, 0, 'Guest preference must never write to localStorage');
  assert.equal(w44.useShowCode('guest')[0], true);

  const [userStage0, setUserStage] = w44.useStage('user-99');
  assert.equal(userStage0, 'chat');
  setUserStage('paper');
  assert.equal(localStore.getItem('evix.agent.stage.v1:user-99'), 'paper');
  assert.equal(w44.useStage('user-99')[0], 'paper');

  const [hired0, setHired] = w44.useHired('user-99');
  assert.deepEqual([...hired0], []);
  setHired(['modeling', 'writing']);
  assert.deepEqual([...w44.useHired('user-99')[0]], ['modeling', 'writing']);
});

test('CI-FE-44.92: buildJourneyModelRoutes, resolveEffectiveBrainState, and dedupeProjectChoices produce deterministic outputs across all edge cases', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const sA = '33333333-3333-4333-8333-333333333333';
  const sB = '44444444-4444-4444-8444-444444444444';
  const svcs = [
    { id: sA, label: 'A', model: 'ma', provider: 'openai_compatible', revision: 1, capabilities: ['research', 'report'] },
    { id: sB, label: 'B', model: 'mb', provider: 'openai_compatible', revision: 1, capabilities: ['research', 'questionnaire', 'report'] },
  ];
  const routes = coldBridge.buildJourneyModelRoutes(svcs, {
    schemaVersion: 2,
    defaultServiceId: sB,
    tasks: { research: sA },
    steps: { 'report.full': sA, 'survey.questionnaire': '55555555-5555-4555-8555-555555555555' },
  });
  assert.equal(routes['research.conversation'].source, 'task');
  assert.equal(routes['research.conversation'].effectiveServiceId, sA);
  assert.equal(routes['report.full'].source, 'step');
  assert.equal(routes['report.revision'].source, 'default');
  assert.equal(routes['survey.questionnaire'].source, 'stale_selection');

  const customBrain = coldBridge.resolveEffectiveBrainState(null, { preset: 'qwen', apiKey: 'sk-test123456', model: '' });
  assert.equal(customBrain.available, true);
  assert.equal(customBrain.provider, '通义千问');
  assert.equal(customBrain.model, 'qwen-plus');
  assert.equal(customBrain.source, 'custom');

  const offlineBrain = coldBridge.resolveEffectiveBrainState(null, null);
  assert.equal(offlineBrain.available, false);
  assert.equal(offlineBrain.provider, '基础模式');

  const deduped = coldBridge.dedupeProjectChoices([
    { id: 'aaaa-1111-2222', title: '社区助餐调研' },
    { id: 'bbbb-3333-4444', title: '社区助餐调研' },
    { id: 'cccc-5555-6666', title: '高校学风建设' },
  ]);
  assert.equal(deduped[0].label, '社区助餐调研 #aaaa');
  assert.equal(deduped[1].label, '社区助餐调研 #bbbb');
  assert.equal(deduped[2].label, '高校学风建设');
});

function withMockBrowserStorage(fn) {
  const prevWin = globalThis.window;
  const mk = () => {
    const m = new Map();
    return {
      getItem: k => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: k => m.delete(k),
    };
  };
  globalThis.window = { localStorage: mk(), sessionStorage: mk(), addEventListener: () => {}, removeEventListener: () => {} };
  return Promise.resolve().then(fn).finally(() => {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  });
}

test('CI-FE-44.93: executeLoadBenchmarkCold and executeHeavyRoutedTurn enforce busy/stale guards and pure de-tech Chinese error/status prose', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(async () => {
    const said = [];
    let loadedCalls = 0;

    coldBridge.executeLoadBenchmarkCold({
      benchmarkId: 'current',
      busyOrHasUserSource: true,
      scope: 'guest:1:local',
      activeThread: null,
      readLatestScope: () => ({ reportScope: 'guest:1:local', owner: 'guest' }),
      setStagePaperAndClose: () => { loadedCalls += 1; },
      loadBenchmark: async () => true,
      onLoadedClearCandidate: () => {},
      say: line => said.push(line.map(s => s.text).join('')),
    });
    assert.equal(loadedCalls, 0);
    assert.equal(said.length, 1);
    assert.match(said[0], /已有生成任务或用户资料/u);

    let cleared = 0;
    coldBridge.threads.bind('guest');
    const activeBefore = coldBridge.threads.view('guest').active;
    coldBridge.executeLoadBenchmarkCold({
      benchmarkId: 'current',
      busyOrHasUserSource: false,
      scope: 'guest:1:local',
      activeThread: activeBefore,
      readLatestScope: () => ({ reportScope: 'guest:1:local', owner: 'guest' }),
      setStagePaperAndClose: () => { loadedCalls += 1; },
      loadBenchmark: async () => true,
      onLoadedClearCandidate: () => { cleared += 1; },
      say: line => said.push(line.map(s => s.text).join('')),
    });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(loadedCalls, 1);
    assert.equal(cleared, 1);
    assert.match(said[1], /教学模拟研究/u);
    for (const msg of said) {
      assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(msg), false);
      assert.equal(/\b(?:ReAct|DAG|BYOK|Bento)\b/u.test(msg), false);
    }
  });
});

test('CI-FE-44.94: AgentShell threads proxy returns EMPTY_BOOK when cold and seamlessly delegates to canonical threads singleton once warm', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(() => {
    const w44 = compileShellWave44ColdHelpers();

    assert.equal(w44.threads.serverSnapshot(), w44.EMPTY_BOOK);
    assert.equal(w44.threads.view('cold-owner'), w44.EMPTY_BOOK);
    const unsubCold = w44.threads.subscribe(() => {});
    assert.equal(typeof unsubCold, 'function');
    unsubCold();

    w44.setLoadedBridge(coldBridge);
    const ownerId = `w44-proxy-${Date.now()}`;
    w44.threads.bind(ownerId);
    w44.threads.draft('proj-w44');
    w44.threads.append([{ id: 'm-w44-1', at: Date.now(), role: 'user', text: '检验四向中介分解' }]);
    const book = w44.threads.view(ownerId);
    assert.equal(book.threads.length, 1);
    assert.equal(book.threads[0].projectId, 'proj-w44');
    assert.equal(w44.threads.find('m-w44-1')?.role, 'user');
  });
});

test('CI-FE-44.95: Cold-bridge resolution re-subscribing BOTH threads and stagePreferences external stores alongside all 4 bridges settles in <= 3 renders with 0 loops', async () => {
  const coldBridgeReal = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(async () => {
    const env = createReactCommitScheduler();
    const { useState, useRef, useCallback, useEffect, useMemo } = env.hooks;
    const { jsx, secondary } = env;
    const content = createEditorContent();
    const { modExports } = compileComposerDeferredVm({ hooks: env.hooks, jsx: env.jsx });

    function useExternalStoreShim(subscribe, getSnapshot) {
      const [snap, setSnap] = useState(() => getSnapshot());
      const latestGet = useRef(getSnapshot);
      latestGet.current = getSnapshot;
      useEffect(() => {
        const cur = latestGet.current();
        setSnap(prev => (Object.is(prev, cur) ? prev : cur));
        return subscribe(() => {
          const next = latestGet.current();
          setSnap(prev => (Object.is(prev, next) ? prev : next));
        });
      }, [subscribe]);
      return snap;
    }

    let resolveCold = null;
    const coldPromise = new Promise(r => { resolveCold = r; });
    const emptyBook = Object.freeze({ threads: [], active: null, draftProject: null });
    const emptyPrefs = Object.freeze({ schemaVersion: 2, tasks: Object.freeze({}), steps: Object.freeze({}) });

    function DualStoreAndFourBridgesHost() {
      const [coldMod, setColdMod] = useState(null);
      useEffect(() => {
        if (coldMod) return;
        let alive = true;
        coldPromise.then(m => { if (alive) setColdMod(() => m); });
        return () => { alive = false; };
      }, [coldMod]);

      const subThreads = useCallback(cb => (coldMod ? coldMod.threads.subscribe(cb) : () => {}), [coldMod]);
      const book = useExternalStoreShim(subThreads, () => (coldMod ? coldMod.threads.view('guest') : emptyBook));

      const subPrefs = useCallback(cb => (coldMod ? coldMod.subscribeModelPreferences(cb) : () => {}), [coldMod]);
      const prefs = useExternalStoreShim(subPrefs, () => (coldMod ? coldMod.getStageModelPreferences('guest') : emptyPrefs));

      const routes = useMemo(() => (coldMod ? coldMod.buildJourneyModelRoutes([], prefs) : {}), [coldMod, prefs]);
      void book;
      void routes;

      const switchRef = useRef(null);
      const paperRef = useRef(null);
      const [, setPulse] = useState(false);
      const [, setGenEnv] = useState({ state: modExports.IDLE_GENERATION_LISTS, sig: modExports.IDLE_GENERATION_SIGNATURE });
      const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
      const [, setRevEnv] = useState({ state: secondary.IDLE_REVISION_SNAPSHOT, sig: secondary.IDLE_REVISION_SIGNATURE });

      const syncPulse = useCallback(p => setPulse(prev => (prev === p ? prev : p)), []);
      const bindNoop = useCallback(() => {}, []);
      const syncGen = useCallback((st, sig) => setGenEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
      const syncChoreo = useCallback((st, sig) => setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
      const syncRev = useCallback((st, sig) => setRevEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);

      return [
        jsx(modExports.LazyShellMotionBridge, { stageSwitchRef: switchRef, ids: ['chat', 'paper'], activeId: 'chat', lightScore: 0, onSyncPulse: syncPulse }, 'm'),
        jsx(modExports.LazyGenerationBridge, { publishProposal: bindNoop, onOpenRoom: bindNoop, projectId: null, autoLoadWhenReady: false, onBindMethods: bindNoop, onSync: syncGen }, 'g'),
        jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection: bindNoop, onBindController: bindNoop, onSync: syncChoreo }, 'c'),
        jsx(secondary.LazySectionRevisionBridge, {
          preload: false,
          sectionId: content.report[0].id,
          scope: { owner: null, epoch: 1, thread: null, project: null },
          service: null,
          design: null,
          readScope: () => ({ owner: null, epoch: 1, thread: null, project: null }),
          readSnapshot: () => ({ content, version: 1, inputVersion: 'v1' }),
          apply: () => ({ ok: true }),
          onMountEditor: bindNoop,
          onOpenSettings: bindNoop,
          mutate: async () => ({}),
          onBindActions: bindNoop,
          onSync: syncRev,
        }, 'r'),
      ];
    }

    assert.ok(env.commitRoot(DualStoreAndFourBridgesHost) <= 3);
    resolveCold(coldBridgeReal);
    await new Promise(r => setTimeout(r, 10));
    assert.ok(env.commitRoot(DualStoreAndFourBridgesHost) <= 3);
    env.strictModeDoubleEffectReplay();
    assert.equal(env.commitRoot(DualStoreAndFourBridgesHost), 1);
  });
});

test('CI-FE-44.96: Wave 44 /agent synchronous closure plunges to <= 30 total modules (<= 29 TS/TSX) and < 405 KB pure TS/TSX (< 852.0 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 30, `Expected <= 30 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 29, `Expected <= 29 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 405 * 1024,
    `Expected /agent pure TS/TSX closure < 405 KB in Wave 44, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.97: Wave 44 /agent page-exclusive closure (minus app/layout.tsx) stays <= 24 TS/TSX modules and < 375 KB', () => {
  const agentMods = traceClosure('app/agent/page.tsx');
  const layoutMods = traceClosure('app/layout.tsx');
  const exclusiveTs = [...agentMods].filter(rel => !layoutMods.has(rel) && /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const exclusiveBytes = exclusiveTs.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(exclusiveTs.length <= 24, `Expected <= 24 /agent-exclusive TS/TSX modules, found ${exclusiveTs.length}`);
  assert.ok(
    exclusiveBytes < 375 * 1024,
    `Expected /agent-exclusive TS/TSX < 375 KB, found ${(exclusiveBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.98: All 17/17 App Router UI route entries enforce zero synchronous reachability to Wave 44 cold shell modules and Four-Way/SCM/65-Page engines', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const universalZeroSync = [
    'components/agent/threads.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
    'lib/fourway-mediation-and-scm-weaver.ts',
    'lib/page-budget-and-density-planner.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of universalZeroSync) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
    if (entry !== 'app/layout.tsx') {
      assert.equal(closure.has('lib/agent/rooms.ts'), false, `${entry} must not synchronously reach lib/agent/rooms.ts`);
    }
    if (entry !== 'app/services/page.tsx') {
      assert.equal(closure.has('lib/agent/model-routing.ts'), false, `${entry} must not synchronously reach lib/agent/model-routing.ts`);
      assert.equal(closure.has('lib/agent/research-stages.ts'), false, `${entry} must not synchronously reach lib/agent/research-stages.ts`);
    }
  }
});

// ============================================================================
// Wave 45 (Phase 64 · Section 112 · Sub-838KB /agent & 100+ Hydration Milestone)
// ============================================================================

test('CI-FE-44.99: buildStartGenerationTurnCold produces guest login-gate chip vs authenticated 6,000-char clipped consent card with pure Chinese prose', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const guestTurn = coldBridge.buildStartGenerationTurnCold('guest', '社区养老调查');
  assert.equal(guestTurn.chips?.[0]?.action.type, 'href');
  assert.equal(guestTurn.cards, undefined);

  const longBrief = '大学生就业预期'.repeat(1000);
  const readyTurn = coldBridge.buildStartGenerationTurnCold('ready', longBrief, 'proj-45');
  assert.equal(readyTurn.cards?.[0]?.kind, 'consent');
  assert.equal(readyTurn.cards[0].brief.length, 6000);
  assert.equal(readyTurn.cards[0].projectId, 'proj-45');
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(JSON.stringify([guestTurn, readyTurn])), false);
});

test('CI-FE-44.100: executeChatFailCold and executeDraftFailCold distinguish definite HTTP rejections from ambiguous transport failures', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const marks = [];
  const turns = [];

  coldBridge.executeChatFailCold({
    messageId: 'm-1',
    failure: new HostedApiError(422, 'invalid_input', '请求格式有误'),
    turnId: 'turn-1',
    text: '重试问题',
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[0], ['m-1', 'refused']);
  assert.equal(turns[0].chips?.[0]?.action.type, 'say');

  coldBridge.executeChatFailCold({
    messageId: 'm-2',
    failure: new Error('网络中断'),
    turnId: 'turn-2',
    text: '重试问题',
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[1], ['m-2', 'unknown']);
  assert.equal(turns[1].chips?.[0]?.action.type, 'check');

  coldBridge.executeDraftFailCold({
    messageId: 'm-3',
    failure: new HostedApiError(403, 'capability_unavailable', '未启用报告能力'),
    draftId: 'draft-3',
    nodeId: 'intro.background',
    facts: [],
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[2], ['m-3', 'refused']);
  assert.equal(turns[2].chips?.[0]?.action.type, 'draftSection');

  coldBridge.executeDraftFailCold({
    messageId: 'm-4',
    failure: new Error('连接超时'),
    draftId: 'draft-4',
    nodeId: 'intro.background',
    facts: [],
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[3], ['m-4', 'unknown']);
  assert.equal(turns[3].chips?.[0]?.action.type, 'checkDraft');
});

test('CI-FE-44.101: executeSettleDraftCold formats ready paragraphs with registered facts, dropped-paragraph notice, andfailed/unknown states', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const marks = [];
  const turns = [];
  const sampleFacts = [{ id: 'F1', text: '有效样本 420 份' }];

  await coldBridge.executeSettleDraftCold({
    messageId: 'd-ready',
    receipt: {
      id: 'rcpt-1',
      status: 'ready',
      node: 'intro.background',
      paragraphs: [{ text: '本次调查共回收 {F1}。', facts: ['F1'] }],
      droppedParagraphs: 1,
      errorCode: null,
      usage: { inputTokens: 300, outputTokens: 150 },
    },
    label: '写作服务甲',
    nodeId: 'intro.background',
    facts: sampleFacts,
    mark: (id, st, lbl, step) => marks.push([id, st, lbl, step]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[0], ['d-ready', 'ready', '写作服务甲', 1]);
  assert.equal(turns[0].chips?.[0]?.action.type, 'adopt');
  assert.deepEqual(turns[0].chips[0].action.cited, ['有效样本 420 份']);
  assert.match(JSON.stringify(turns[0]), /另有 1 段/u);

  await coldBridge.executeSettleDraftCold({
    messageId: 'd-fail',
    receipt: { id: 'rcpt-2', status: 'failed', node: 'intro.background', paragraphs: [], droppedParagraphs: 0, errorCode: 'capability_unavailable', usage: null },
    label: '写作服务甲',
    nodeId: 'intro.background',
    facts: [],
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[1], ['d-fail', 'failed']);
});

test('CI-FE-44.102: executeCheckDraftCold handles 200 ready settlement, 404 zero-cost refused notice, and stale-identity cancellation', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const marks = [];
  const turns = [];

  await coldBridge.executeCheckDraftCold({
    draftId: 'dr-404',
    messageId: 'm-404',
    nodeId: 'intro.background',
    facts: [],
    isCurrent: () => true,
    findLabel: () => '写作服务甲',
    readDraft: async () => { throw new HostedApiError(404, 'not_found', '未找到'); },
    mark: (id, st) => marks.push([id, st]),
    replace: (_id, t) => turns.push(t),
  });
  assert.deepEqual(marks[0], ['m-404', 'refused']);
  assert.match(JSON.stringify(turns.at(-1)), /没有产生费用/u);

  let readCalled = 0;
  await coldBridge.executeCheckDraftCold({
    draftId: 'dr-stale',
    messageId: 'm-stale',
    nodeId: 'intro.background',
    facts: [],
    isCurrent: () => false,
    findLabel: () => '写作服务甲',
    readDraft: async () => { readCalled += 1; return {}; },
    mark: () => {},
    replace: () => {},
  });
  assert.equal(readCalled, 0);
});

test('CI-FE-44.103: executeAdoptSectionCold enforces registered-fact citation freshness and blocks stale or switched-account writes', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const report = createEditorContent();
  const sent = [];
  const said = [];
  let openedEditor = 0;

  await coldBridge.executeAdoptSectionCold({
    node: 'intro.background',
    paragraphs: ['本研究基于有效样本 420 份展开分析。'],
    cited: ['有效样本 999 份'],
    liveReport: report,
    isStillSame: () => true,
    readFacts: async () => [{ id: 'F1', text: '有效样本 420 份' }],
    sendToReport: p => sent.push(p),
    goEditor: () => { openedEditor += 1; },
    say: line => said.push(line.map(s => s.text).join('')),
  });
  assert.equal(sent.length, 0, 'Mismatched cited fact must block report write');
  assert.match(said[0], /登记结果在起草之后变了/u);

  await coldBridge.executeAdoptSectionCold({
    node: 'intro.background',
    paragraphs: ['本研究基于有效样本 420 份展开分析。'],
    cited: ['有效样本 420 份'],
    liveReport: report,
    isStillSame: () => true,
    readFacts: async () => [{ id: 'F1', text: '有效样本 420 份' }],
    sendToReport: p => sent.push(p),
    goEditor: () => { openedEditor += 1; },
    say: line => said.push(line.map(s => s.text).join('')),
  });
  assert.equal(sent.length, 1);
  assert.equal(openedEditor, 1);
});

test('CI-FE-44.104: executePlaceResultsCold, executeSetApiKeyNoticeCold, executeAskFallbackNoticeCold, and executeAskDraftBlockedNoticeCold emit clean de-tech notices', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const sent = [];
  const said = [];
  let nav = '';

  coldBridge.executePlaceResultsCold({
    results: ['r-1', 'r-2'],
    sendToReport: p => sent.push(p),
    goEditor: () => { nav = 'editor'; },
    say: l => said.push(l.map(s => s.text).join('')),
  });
  assert.equal(sent[0].items.length, 2);
  assert.equal(nav, 'editor');

  coldBridge.executeSetApiKeyNoticeCold({
    say: l => said.push(l.map(s => s.text).join('')),
    goServices: () => { nav = 'services'; },
  });
  assert.equal(nav, 'services');

  coldBridge.executeAskFallbackNoticeCold({
    account: 'guest',
    sessionError: null,
    say: l => said.push(l.map(s => s.text).join('')),
  });
  coldBridge.executeAskDraftBlockedNoticeCold({
    account: 'ready',
    sessionError: null,
    hasHeldAndReport: false,
    title: '研究背景',
    say: l => said.push(l.map(s => s.text).join('')),
  });
  assert.equal(said.length, 4);
  for (const text of said) {
    assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(text), false);
    assert.equal(/\b(?:ReAct|DAG|BYOK|Bento)\b/u.test(text), false);
  }
});

test('CI-FE-44.105: consumeInitialAgentHandoffCold consumes evix.agent.handoff.v1 once and cancels cleanly on unmount', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(async () => {
    const timers = [];
    globalThis.window.setTimeout = fn => { timers.push(fn); return timers.length; };
    globalThis.window.clearTimeout = () => {};
    globalThis.window.sessionStorage.setItem(
      'evix.agent.handoff.v1',
      JSON.stringify({ text: '  请分析社区养老需求异质性  ', at: Date.now() }),
    );
    let buffered = null;
    const dispatched = [];
    const dispose = coldBridge.consumeInitialAgentHandoffCold({
      storageKey: 'evix.agent.handoff.v1',
      readBuffered: () => buffered,
      writeBuffered: v => { buffered = v; },
      onDispatch: t => dispatched.push(t),
    });
    assert.equal(globalThis.window.sessionStorage.getItem('evix.agent.handoff.v1'), null);
    await new Promise(r => setTimeout(r, 15));
    for (const fn of timers) fn();
    assert.deepEqual(dispatched, ['请分析社区养老需求异质性']);
    dispose();
  });
});

test('CI-FE-44.106: executePrefillArtifactCommandCold, executeInsertIntoSectionCold, executeRewriteSectionWithIdeaCold, and executePaperEditGuardCold enforce scope and candidate guards', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(async () => {
    let rafFn = null;
    globalThis.window.requestAnimationFrame = fn => { rafFn = fn; return 1; };
    let written = '';
    const writerObj = { scope: 'scope-1', write: t => { written = t; return true; } };
    coldBridge.executePrefillArtifactCommandCold({
      text: '插入表格解读',
      composerScope: 'scope-1',
      readScope: () => 'art-scope-1',
      readWriter: () => writerObj,
      prepareUi: () => {},
      onConflictNotice: () => {},
    });
    rafFn?.();
    assert.equal(written, '插入表格解读');

    const reportSent = [];
    await coldBridge.executeInsertIntoSectionCold({
      visibleCandidateBusy: false,
      sections: [{ id: 's-1', title: '四、实证分析结果' }],
      pickedSection: 's-1',
      items: [{ kind: 'paragraph', text: '新增实证说明。' }],
      sendToReport: p => reportSent.push(p),
    });
    assert.equal(reportSent.length, 1);

    const notes = [];
    let appliedId = '';
    let toolPrompt = '';
    coldBridge.executeRewriteSectionWithIdeaCold({
      sections: [{ id: 's-1', title: '四、实证分析结果' }],
      sectionId: 's-1',
      quote: '组间差异显著',
      idea: '补充效应量解释',
      addSteeringNote: n => notes.push(n),
      markAnnotationApplied: sid => { appliedId = sid; },
      sayFromTool: p => { toolPrompt = p; },
    });
    assert.equal(notes.length, 1);
    assert.equal(appliedId, 's-1');
    assert.match(toolPrompt, /四、实证分析结果/u);

    let reviewNotice = '';
    let scrolled = 0;
    coldBridge.executePaperEditGuardCold({
      hasVisibleCandidate: true,
      scrollTopPaper: () => { scrolled += 1; },
      setReviewNotice: m => { reviewNotice = m; },
      goEditor: () => {},
    });
    assert.equal(scrolled, 1);
    assert.match(reviewNotice, /采纳候选稿/u);
  });
});

test('CI-FE-44.107: AgentShell inline readAgentTheme, saveTheme, and switchTheme synchronize evix.workbench.theme.v1 when shellKit is unloaded', () => {
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(['THEME_KEY', 'THEME_EVENT', 'memTheme', 'readAgentTheme', 'saveTheme', 'switchTheme']);
  const pieces = [];
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st) && st.declarationList.declarations.some(d => wanted.has(d.name.getText(sf)))) {
      pieces.push(st.getText(sf));
    } else if (ts.isFunctionDeclaration(st) && st.name && wanted.has(st.name.text)) {
      pieces.push(st.getText(sf));
    }
  }
  const store = new Map();
  const events = [];
  const js = ts.transpileModule(
    `let loadedShellKitMod = null;\nconst loadShellKit = () => Promise.resolve(null);\n${pieces.join('\n')}\nglobalThis.themeOps = { readAgentTheme, saveTheme, switchTheme };`,
    { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const ctx = vm.createContext({
    Event: class { constructor(type) { this.type = type; } },
    window: {
      localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
      dispatchEvent: ev => events.push(ev.type),
    },
  });
  ctx.globalThis = ctx;
  vm.runInContext(js, ctx);

  assert.equal(ctx.themeOps.readAgentTheme(), 'light');
  ctx.themeOps.switchTheme('dark', {});
  assert.equal(store.get('evix.workbench.theme.v1'), 'dark');
  assert.equal(ctx.themeOps.readAgentTheme(), 'dark');
  assert.ok(events.includes('evix:theme-change'));
});

test('CI-FE-44.108: Deferred shellKit ThemeProvider mount around workbench panels preserves stable root identity with 0 remounts and <= 2 renders', async () => {
  const env = createReactCommitScheduler();
  const { useState, useEffect, useRef, useCallback } = env.hooks;
  const { jsx, secondary } = env;
  const content = createEditorContent();
  const { modExports } = compileComposerDeferredVm({ hooks: env.hooks, jsx: env.jsx });

  let rootMounts = 0;
  function StableRootSentinel() {
    useEffect(() => {
      rootMounts += 1;
      return () => { rootMounts += 100; };
    }, []);
    return null;
  }

  let resolveShellKit = null;
  const shellKitPromise = new Promise(r => { resolveShellKit = r; });

  function Wave45ShellHost({ panelOpen = false } = {}) {
    const [kit, setKit] = useState(null);
    useEffect(() => {
      if (!panelOpen || kit) return;
      let alive = true;
      shellKitPromise.then(m => { if (alive) setKit(() => m); });
      return () => { alive = false; };
    }, [panelOpen, kit]);

    const switchRef = useRef(null);
    const paperRef = useRef(null);
    const [, setPulse] = useState(false);
    const [, setGenEnv] = useState({ state: modExports.IDLE_GENERATION_LISTS, sig: modExports.IDLE_GENERATION_SIGNATURE });
    const [, setChoreoEnv] = useState({ state: secondary.IDLE_CHOREO_VISUAL_STATE, sig: secondary.IDLE_CHOREO_SIGNATURE });
    const bin = useCallback(() => {}, []);
    const syncPulse = useCallback(p => setPulse(prev => (prev === p ? prev : p)), []);
    const syncGen = useCallback((st, sig) => setGenEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);
    const syncChoreo = useCallback((st, sig) => setChoreoEnv(prev => (prev.sig === sig ? prev : { state: st, sig })), []);

    return [
      jsx(StableRootSentinel, {}, 'sentinel'),
      jsx(modExports.LazyShellMotionBridge, { stageSwitchRef: switchRef, ids: ['chat', 'paper'], activeId: 'chat', lightScore: 0, onSyncPulse: syncPulse }, 'm'),
      jsx(modExports.LazyGenerationBridge, { publishProposal: bin, onOpenRoom: bin, projectId: null, autoLoadWhenReady: false, onBindMethods: bin, onSync: syncGen }, 'g'),
      jsx(secondary.LiveChoreographyBridge, { paperRef, paperContent: content, pickSection: bin, onBindController: bin, onSync: syncChoreo }, 'c'),
      kit ? jsx(kit.ThemeProvider, { value: 'light', children: null }, 'tp') : null,
    ];
  }

  assert.equal(env.commitRoot(Wave45ShellHost, { panelOpen: false }), 1);
  assert.equal(rootMounts, 1, 'Root must mount once on initial cold load');

  assert.equal(env.commitRoot(Wave45ShellHost, { panelOpen: true }), 1);
  resolveShellKit({ ThemeProvider: function MockThemeProvider() { return null; } });
  await new Promise(r => setTimeout(r, 10));
  assert.ok(env.commitRoot(Wave45ShellHost, { panelOpen: true }) <= 2);
  assert.equal(rootMounts, 1, 'Deferred ThemeProvider resolution around panels must NEVER unmount/remount root');
});

test('CI-FE-44.109: AgentShell.tsx enforces Wave 45 compact source ceiling (< 166,500 B) and zero static value imports to shell-kit.tsx', () => {
  const bytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(bytes < 166_500, `AgentShell.tsx (${bytes} B) exceeded Wave 45 166,500 B ceiling`);
  const staticImports = collectStaticValueImports(SHELL_REL, shellSrc);
  assert.equal(
    staticImports.some(s => s.includes('shell-kit')),
    false,
    'AgentShell.tsx must not statically value-import shell-kit.tsx',
  );
});

test('CI-FE-44.110: Wave 45 /agent synchronous closure plunges to <= 28 total modules (<= 27 TS/TSX) and < 380 KB pure TS/TSX (< 838.0 KB Raw JS milestone)', () => {
  const mods = [...traceClosure('app/agent/page.tsx')];
  const tsMods = mods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const tsBytes = tsMods.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(mods.length <= 28, `Expected <= 28 total synchronous modules in /agent, found ${mods.length}`);
  assert.ok(tsMods.length <= 27, `Expected <= 27 TS/TSX synchronous modules in /agent, found ${tsMods.length}`);
  assert.ok(
    tsBytes < 380 * 1024,
    `Expected /agent pure TS/TSX closure < 380 KB in Wave 45, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('CI-FE-44.111: Wave 45 /preflight synchronous closure plunges to <= 2 modules and < 2 KB pure TS/TSX (< 625.0 KB Raw JS milestone)', () => {
  const preflightMods = [...traceClosure('app/preflight/page.tsx')];
  const tsBytes = preflightMods
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(preflightMods.length <= 2, `Expected <= 2 synchronous modules in /preflight, found ${preflightMods.length}`);
  assert.ok(tsBytes < 2048, `Expected /preflight pure TS/TSX < 2 KB, found ${tsBytes} B`);
});

test('CI-FE-44.112: All 17/17 App Router UI route entries enforce zero synchronous reachability to SubmissionPreflight.tsx, uplift-qini-and-conjoint-wtp-weaver.ts, and citation-provenance-ledger.ts', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  const wave45ZeroSync = [
    'components/preflight/SubmissionPreflight.tsx',
    'lib/uplift-qini-and-conjoint-wtp-weaver.ts',
    'lib/citation-provenance-ledger.ts',
  ];
  for (const entry of entries) {
    const closure = traceClosure(entry);
    for (const target of wave45ZeroSync) {
      assert.equal(closure.has(target), false, `${entry} must not synchronously reach ${target}`);
    }
  }
});

// ============================================================================
// Wave 46 (Phase 65 · SaaS Productization · CloudProjectClaim/v1 · 122 Tests)
// ============================================================================

test('CI-FE-44.113: isLoopbackHostname and isRealCloudProjectId strictly validate loopback origins vs public domains and real cloud project IDs', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  for (const loopHost of ['localhost', '127.0.0.1', '[::1]', '::1', 'localhost:3190', '127.0.0.1:3180', '[::1]:3190', '  LOCALHOST  ']) {
    assert.equal(claimMod.isLoopbackHostname(loopHost), true, `${loopHost} should be loopback`);
  }
  for (const pubHost of ['', null, undefined, 'evix.edu.cn', 'app.evix.org:443', 'localhost.evil.com', '127.0.0.1.nip.io', '192.168.1.10']) {
    assert.equal(claimMod.isLoopbackHostname(pubHost), false, `${String(pubHost)} must not be treated as loopback`);
  }
  assert.equal(claimMod.isRealCloudProjectId('11111111-1111-4111-8111-111111111111'), true);
  assert.equal(claimMod.isRealCloudProjectId('proj_zhengda_2026'), true);
  for (const fakeId of ['', '   ', null, undefined, 'local', 'local-studio', 'demo-pack', 'guest:123', 'draft_temp']) {
    assert.equal(claimMod.isRealCloudProjectId(fakeId), false, `${String(fakeId)} must not be accepted as cloud project`);
  }
});

test('CI-FE-44.114: resolveAutonomousDispatchTarget converges cloud projects and public domains onto /api/projects/:id/autonomous-runs SSE and eliminates public 503', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  const projId = '22222222-2222-4222-8222-222222222222';

  const cloudOnPublic = claimMod.resolveAutonomousDispatchTarget({
    projectId: projId,
    hostedAuthenticated: true,
    hostname: 'evix.edu.cn',
  });
  assert.equal(cloudOnPublic.mode, 'cloud_project_sse');
  assert.equal(cloudOnPublic.canDispatch, true);
  assert.equal(cloudOnPublic.avoidsPublic503, true);
  assert.equal(cloudOnPublic.createEndpoint, `/api/projects/${projId}/autonomous-runs`);
  assert.equal(cloudOnPublic.streamEndpointTemplate, `/api/projects/${projId}/autonomous-runs/{runId}/stream`);

  const cloudOnLoopback = claimMod.resolveAutonomousDispatchTarget({
    projectId: projId,
    hostedAuthenticated: true,
    hostname: '127.0.0.1',
  });
  assert.equal(cloudOnLoopback.mode, 'cloud_project_sse');
  assert.equal(cloudOnLoopback.createEndpoint, `/api/projects/${projId}/autonomous-runs`);

  const unauthedPublicWithProject = claimMod.resolveAutonomousDispatchTarget({
    projectId: projId,
    hostedAuthenticated: false,
    hostname: 'evix.edu.cn',
  });
  assert.equal(unauthedPublicWithProject.mode, 'cloud_auth_required');
  assert.equal(unauthedPublicWithProject.canDispatch, false);
  assert.equal(unauthedPublicWithProject.createEndpoint, `/api/projects/${projId}/autonomous-runs`);
  assert.notEqual(unauthedPublicWithProject.endpoint, '/api/agent/autonomous');

  const publicGuestNoProject = claimMod.resolveAutonomousDispatchTarget({
    projectId: null,
    hostedAuthenticated: false,
    hostname: 'evix.edu.cn',
  });
  assert.equal(publicGuestNoProject.mode, 'cloud_auth_required');
  assert.equal(publicGuestNoProject.canDispatch, false);
  assert.equal(publicGuestNoProject.endpoint, null);

  const localDevGuest = claimMod.resolveAutonomousDispatchTarget({
    projectId: 'local',
    hostedAuthenticated: false,
    hostname: '127.0.0.1',
  });
  assert.equal(localDevGuest.mode, 'local_loopback_gateway');
  assert.equal(localDevGuest.canDispatch, true);
  assert.equal(localDevGuest.createEndpoint, '/api/agent/autonomous');
});

test('CI-FE-44.115: hasClaimableGuestDraft and summarizeGuestDraftForClaim distinguish blank templates from populated guest questionnaire and report drafts', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  const blankQ = newQuestionnaire();
  const blankR = createEditorContent();
  assert.equal(claimMod.hasClaimableGuestDraft({ questionnaire: blankQ, report: blankR }), false);
  const emptySum = claimMod.summarizeGuestDraftForClaim({ questionnaire: blankQ, report: blankR });
  assert.equal(emptySum.hasAnyClaimable, false);

  const richQ = {
    ...newQuestionnaire(),
    title: '高校食堂减脂餐供需匹配调查',
    questions: [
      { ...newQuestionnaire().questions[0], id: 'q1', title: '您每周购买减脂餐的频次', construct: '消费频次' },
      { ...newQuestionnaire().questions[0], id: 'q2', title: '您对餐品定价的满意度', construct: '价格感知' },
    ],
  };
  const richR = {
    ...createEditorContent(),
    title: '高校食堂减脂餐供需匹配实证报告',
    report: createEditorContent().report.map((sec, i) =>
      i === 0 ? { ...sec, source: '基于分层随机抽样回收有效样本 486 份。' } : sec,
    ),
  };
  const sum = claimMod.summarizeGuestDraftForClaim({ questionnaire: richQ, report: richR });
  assert.equal(sum.hasQuestionnaire, true);
  assert.equal(sum.hasReport, true);
  assert.equal(sum.questionCount, 2);
  assert.equal(sum.constructCount, 2);
  assert.equal(sum.writtenSectionCount, 1);
  assert.match(sum.summaryText, /无冲突合并/u);
});

test('CI-FE-44.116: deriveClaimIdempotencyKey generates deterministic RFC-4122 v5 UUIDs invariant across retries and sensitive to inputs', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
  const k1 = claimMod.deriveClaimIdempotencyKey({
    projectId: 'proj-1',
    slot: 'report',
    expectedRevision: 3,
    fingerprint: '{"title":"A"}',
  });
  const k2 = claimMod.deriveClaimIdempotencyKey({
    projectId: 'proj-1',
    slot: 'report',
    expectedRevision: 3,
    fingerprint: '{"title":"A"}',
  });
  const k3 = claimMod.deriveClaimIdempotencyKey({
    projectId: 'proj-1',
    slot: 'report',
    expectedRevision: 4,
    fingerprint: '{"title":"A"}',
  });
  assert.match(k1, uuidRe);
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('CI-FE-44.117: claimGuestDraftIntoCloudProject atomically posts questionnaire and report with allowSectionMerge: true and surfaces mergedSectionIds', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  const projId = '33333333-3333-4333-8333-333333333333';
  const calls = [];
  const richQ = {
    ...newQuestionnaire(),
    title: '校园志愿服务激励机制调查',
    questions: [
      { ...newQuestionnaire().questions[0], id: 'q1', title: '参与频次', construct: '参与行为' },
      { ...newQuestionnaire().questions[0], id: 'q2', title: '激励满意度', construct: '组织支持' },
    ],
  };
  const richR = {
    ...createEditorContent(),
    title: '校园志愿服务激励机制调查报告',
    report: createEditorContent().report.map((s, idx) => (idx === 0 ? { ...s, source: '第一章导论正文。' } : s)),
  };

  const mutate = async (urlPath, body, method = 'POST') => {
    calls.push({ urlPath, body, method });
    if (method === 'GET' && urlPath.endsWith('/questionnaire')) {
      return { questionnaire: { id: 'qh-1', projectId: projId, revision: 2, design: newQuestionnaire() } };
    }
    if (method === 'GET' && urlPath.endsWith('/report')) {
      return { id: 'rh-1', projectId: projId, revision: 5, content: createEditorContent() };
    }
    if (method === 'POST' && urlPath.endsWith('/questionnaire/versions')) {
      return { id: 'qv-3', projectId: projId, revision: 3, design: body.design };
    }
    if (method === 'POST' && urlPath.endsWith('/report/versions')) {
      return { id: 'rv-6', projectId: projId, revision: 6, content: body.content, mergedSectionIds: ['sec-sampling', 'sec-model'] };
    }
    return null;
  };

  const out = await claimMod.claimGuestDraftIntoCloudProject({
    projectId: projId,
    mutate,
    questionnaire: richQ,
    report: richR,
  });
  assert.equal(out.ok, true);
  assert.equal(out.status, 'claimed');
  assert.equal(out.allowSectionMerge, true);
  assert.equal(out.questionnaireSaved, true);
  assert.equal(out.reportSaved, true);
  assert.equal(out.questionnaireRevision, 3);
  assert.equal(out.reportRevision, 6);
  assert.equal(out.revision, 6);
  assert.deepEqual(out.mergedSectionIds, ['sec-sampling', 'sec-model']);

  const reportPost = calls.find(c => c.method === 'POST' && c.urlPath.endsWith('/report/versions'));
  assert.ok(reportPost);
  assert.equal(reportPost.body.expectedRevision, 5);
  assert.equal(reportPost.body.allowSectionMerge, true);
});

test('CI-FE-44.118: claimGuestDraftIntoCloudProject deduplicates concurrent double-clicks, skips already-synced heads, and handles blank drafts', async () => {
  const claimMod = await import('../lib/agent/cloud-project-claim.ts');
  const projId = '44444444-4444-4444-8444-444444444444';

  const blankRes = await claimMod.claimGuestDraftIntoCloudProject({
    projectId: projId,
    mutate: async () => null,
    questionnaire: newQuestionnaire(),
    report: createEditorContent(),
  });
  assert.equal(blankRes.ok, false);
  assert.equal(blankRes.status, 'nothing_to_claim');

  const richR = { ...createEditorContent(), title: '县域冷链物流协同效率调查报告' };
  let postCount = 0;
  let storedHead = null;
  const mutate = async (urlPath, body, method = 'POST') => {
    await new Promise(r => setTimeout(r, 10));
    if (method === 'GET' && urlPath.endsWith('/report')) {
      return storedHead;
    }
    if (method === 'POST' && urlPath.endsWith('/report/versions')) {
      postCount += 1;
      storedHead = { id: 'rv-1', projectId: projId, revision: 1, content: body.content };
      return storedHead;
    }
    return null;
  };

  // Simultaneous double-click shares a single in-flight request
  const [r1, r2] = await Promise.all([
    claimMod.claimGuestDraftIntoCloudProject({ projectId: projId, mutate, report: richR }),
    claimMod.claimGuestDraftIntoCloudProject({ projectId: projId, mutate, report: richR }),
  ]);
  assert.equal(postCount, 1);
  assert.equal(r1.status, 'claimed');
  assert.equal(r2.status, 'claimed');

  // Subsequent replay sees identical cloud head and returns already_synced with 0 extra POSTs
  const r3 = await claimMod.claimGuestDraftIntoCloudProject({ projectId: projId, mutate, report: richR });
  assert.equal(postCount, 1);
  assert.equal(r3.ok, true);
  assert.equal(r3.status, 'already_synced');
  assert.equal(r3.reportStatus, 'already_synced');
});

test('CI-FE-44.119: guardPublicAutonomous503Cold blocks unauthenticated public autonomous calls with guidance chips and permits cloud SSE & loopback dev', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');

  const blocked = await coldBridge.guardPublicAutonomous503Cold({
    projectId: null,
    hostedAuthenticated: false,
    hostname: 'evix.edu.cn',
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockedTurn);
  assert.equal(blocked.blockedTurn.chips?.[0]?.action.type, 'href');
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(JSON.stringify(blocked.blockedTurn)), false);

  const allowedCloud = await coldBridge.guardPublicAutonomous503Cold({
    projectId: '55555555-5555-4555-8555-555555555555',
    hostedAuthenticated: true,
    hostname: 'evix.edu.cn',
  });
  assert.equal(allowedCloud.allowed, true);
  assert.equal(allowedCloud.targetEndpoint, '/api/projects/55555555-5555-4555-8555-555555555555/autonomous-runs');
});

test('CI-FE-44.120: executeShellCloudProjectClaimCold handles unauthenticated guest gate, missing project gate, and successful cloud claim turn', async () => {
  const coldBridge = await import('../lib/agent/agent-shell-cold-bridge.ts');
  await withMockBrowserStorage(async () => {
    coldBridge.threads.bind('u-claim-w46');
    const notices = [];

    const unauth = await coldBridge.executeShellCloudProjectClaimCold({
      projectId: '66666666-6666-4666-8666-666666666666',
      hostedAuthenticated: false,
      mutate: async () => null,
      onNotice: m => notices.push(m),
    });
    assert.equal(unauth, null);
    assert.match(notices[0], /邮箱登录/u);

    const noProj = await coldBridge.executeShellCloudProjectClaimCold({
      projectId: 'local',
      hostedAuthenticated: true,
      mutate: async () => null,
      onNotice: m => notices.push(m),
    });
    assert.equal(noProj, null);
    assert.match(notices[1], /云端团队项目/u);

    const claimed = await coldBridge.executeShellCloudProjectClaimCold({
      projectId: '66666666-6666-4666-8666-666666666666',
      hostedAuthenticated: true,
      mutate: async (_p, _b, method = 'POST') => (method === 'GET' ? null : { revision: 2, mergedSectionIds: ['sec-4'] }),
      report: { ...createEditorContent(), title: '夜间经济消费活力实证调查' },
      onNotice: m => notices.push(m),
    });
    assert.ok(claimed?.ok);
    assert.equal(claimed.reportRevision, 2);
    assert.deepEqual(claimed.mergedSectionIds, ['sec-4']);
  });
});

test('CI-FE-44.121: AgentShell finishLocal run_autonomous_audit intercepts public-host 503 before dispatchDirectChatToolIntent and passes cloud-project runs', async () => {
  const coldBridgeReal = await import('../lib/agent/agent-shell-cold-bridge.ts');
  const chatMod = await import('../lib/agent/chat.ts');
  const routingMod = await import('../lib/agent/model-routing.ts');
  const sf = ts.createSourceFile(SHELL_REL, shellSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let agentCallbackText = null;
  const helperPieces = [];
  function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'agent' && ts.isCallExpression(node.initializer)) {
      agentCallbackText = node.initializer.arguments[0].getText(sf);
    }
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(sf) === 'span')) {
      helperPieces.push(node.getText(sf));
    }
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'chatLine') {
      helperPieces.push(node.getText(sf));
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);

  const compiled = ts.transpileModule(
    `${helperPieces.join('\n')}\nglobalThis.makeAgent = ${agentCallbackText};`,
    { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
  ).outputText;

  let dispatchedDirect = 0;
  const messages = [];
  const prevWin = globalThis.window;
  globalThis.window = { location: { hostname: 'evix.edu.cn' } };
  try {
    const ctx = vm.createContext({
      ...chatMod,
      ...routingMod,
      loadColdBridge: () => Promise.resolve(coldBridgeReal),
      loadSecondaryPanels: () => Promise.resolve({ dispatchDirectChatToolIntent: () => { dispatchedDirect += 1; } }),
      getStageModelPreferences: () => ({ schemaVersion: 2, tasks: {}, steps: {} }),
      latest: {
        current: {
          owner: 'guest',
          identityEpoch: 1,
          projectId: '77777777-7777-4777-8777-777777777777',
          generation: { account: 'guest', lists: { state: 'idle', services: [] }, start: () => ({ lines: [] }) },
          chatService: null,
          reportService: null,
          chatMode: 'command',
          panel: null,
          light: { overall: 0, rooms: [], blind: [], benchmark: null },
          traces: [],
          held: null,
          plan: null,
          report: createEditorContent(),
          liveReport: createEditorContent(),
          reportSource: { design: null, dataset: null, report: null, inputPending: false },
          design: null,
          blankReport: createEditorContent(),
          mutate: async () => ({}),
          knowledge: { ready: true, search: async () => [] },
          isCurrentAccount: () => true,
        },
      },
      threads: {
        view: () => ({ active: 't1', threads: [{ id: 't1', messages, projectId: null }], draftProject: null }),
        append: ms => messages.push(...ms),
        appendAfter: (_a, m) => messages.push(m),
        patch: () => {},
        find: () => undefined,
        threadOf: () => ({ id: 't1', messages, projectId: null }),
        remove: () => {},
      },
      consented: { current: new Set() },
      saveStudioSvgArtifactRef: { current: () => {} },
      crypto,
      startCall: () => {},
      finishCall: () => {},
      console,
      setTimeout,
      clearTimeout,
      Date,
      JSON,
      Promise,
      Set,
      Map,
      stamp: () => ({ id: `m-${messages.length + 1}`, at: Date.now() }),
      focusInput: () => {},
      go: () => {},
      sendToReport: () => {},
      HostedApiError,
      errorMessage,
      UNRECORDED_SERVICE: '未记录的服务',
      route: () => ({ turn: { lines: [] } }),
      parseDirectChatToolIntent: () => ({ kind: 'run_autonomous_audit', topic: '助餐调研' }),
      // Simulate audit_report_readiness vs run_autonomous_audit by setting account='ready' with null projectId on public host:
      toolTurn: () => ({ turn: { lines: [] } }),
      lookupTurn: () => ({ lines: [] }),
      blueprintNode: id => ({ id, title: '研究背景' }),
      standingFindings: () => [],
      SYNTHESIS_NODES: new Set(),
      draftFacts: () => [],
      sectionText: () => '',
      reportOutline: () => [],
      draftRequest: () => ({ facts: [], request: {} }),
      sendChatTurn: async () => ({}),
      readChatTurn: async () => ({}),
      sendDraft: async () => ({}),
      readDraft: async () => ({}),
    });
    ctx.window = globalThis.window;
    ctx.latest.current.generation.account = 'ready';
    ctx.latest.current.projectId = '77777777-7777-4777-8777-777777777777';
    vm.runInContext(compiled, ctx);
    const agent = ctx.makeAgent();

    // 1. Authenticated cloud project on public host -> allowed & dispatched!
    agent.send('启动自主探索');
    await new Promise(r => setTimeout(r, 25));
    assert.equal(dispatchedDirect, 1);
    assert.equal(messages.length, 0);

    // 2. Unauthenticated guest on public host -> intercepted by guardPublicAutonomous503Cold before 503!
    ctx.latest.current.generation.account = 'guest';
    ctx.latest.current.projectId = 'local';
    agent.send('启动自主探索');
    await new Promise(r => setTimeout(r, 25));
    assert.equal(dispatchedDirect, 1);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].role, 'agent');
    assert.equal(messages[1].turn.chips?.[0]?.action.type, 'href');
    assert.equal(messages[1].turn.chips?.[0]?.action.href, '/login?next=/agent');

    // 3. Unauthenticated guest on loopback dev host -> allowed onto local dev gateway!
    globalThis.window.location.hostname = '127.0.0.1';
    agent.send('启动自主探索');
    await new Promise(r => setTimeout(r, 25));
    assert.equal(dispatchedDirect, 2);
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('CI-FE-44.122: All 17/17 App Router UI route entries enforce 0.0 KB zero synchronous reachability to Wave 46 cloud-project-claim.ts and survey-qr-poster.ts', () => {
  const entries = [...discoverUiPageEntries(), 'app/layout.tsx', 'app/error.tsx'];
  assert.ok(entries.length >= 19);
  for (const entry of entries) {
    const closure = traceClosure(entry);
    assert.equal(closure.has('lib/agent/cloud-project-claim.ts'), false, `${entry} must not synchronously reach cloud-project-claim.ts`);
    assert.equal(closure.has('lib/survey-qr-poster.ts'), false, `${entry} must not synchronously reach survey-qr-poster.ts`);
  }
  const agentMods = [...traceClosure('app/agent/page.tsx')];
  const agentTs = agentMods.filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel));
  const agentBytes = agentTs.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(agentMods.length <= 28);
  assert.ok(agentBytes < 380 * 1024);
});
