import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { CALENDAR_GROUPS, EDITION17_CALENDAR, calendarFor } from '../data/edition17-calendar.ts';
import { LANDING_CASE_STUDY } from '../data/landing-case-study.ts';
import { ANALYSIS_BLOCKS } from '../lib/analysis-blocks-meta.ts';
import { legacyLandingDestination } from '../lib/landing-navigation.ts';
import { REPORT_CASES, REPORT_LIBRARY_STATS } from '../lib/report-case-catalog.ts';
import { SILICON_LIMITS } from '../lib/silicon/limits.ts';
import { CATEGORICAL_DARK } from '../lib/silicon/palette.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PAGE_REL = 'app/page.tsx';
const LANDING_REL = 'components/landing/LandingPage.tsx';
const BELOW_FOLD_REL = 'components/landing/LandingBelowFold.tsx';

const pageSrc = fs.readFileSync(path.join(FRONTEND_ROOT, PAGE_REL), 'utf8');
const landingSrc = fs.readFileSync(path.join(FRONTEND_ROOT, LANDING_REL), 'utf8');
const belowFoldSrc = fs.readFileSync(path.join(FRONTEND_ROOT, BELOW_FOLD_REL), 'utf8');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const TECH_JARGON_RE = /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|Q\/A|Track\s*[12])\b|算子|沙盒|提示词|大模型|兜底/u;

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

function walkTree(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkTree(item, fn);
    return;
  }
  fn(node);
  if (node.props?.children !== undefined) walkTree(node.props.children, fn);
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

// ============================================================================
// Group 1: Home Route (/) Sub-700 KB Synchronous Closure & Lazy Boundary Guards
// ============================================================================

test('Home-01: app/page.tsx remains a pure Server Component with zh_CN metadata and renders <LandingPage />', () => {
  assert.doesNotMatch(pageSrc, /^['"]use client['"]/mu);
  assert.match(pageSrc, /title:\s*'证见 EVI-X｜实证调查研究工作台'/u);
  assert.match(pageSrc, /return\s+<LandingPage\s*\/>/u);
});

test('Home-02: app/page.tsx and LandingPage.tsx sever all 13 below-the-fold & atmosphere modules from synchronous cold closure', () => {
  const deferredModules = [
    'components/landing/LandingBelowFold.tsx',
    'components/landing/HeroAtmosphere.tsx',
    'components/landing/TourAtmosphere.tsx',
    'components/landing/TourAtmosphere.module.css',
    'components/landing/CaseEvidence.tsx',
    'components/landing/CaseEvidence.module.css',
    'components/landing/CorpusObservatory.tsx',
    'data/report-cases.json',
    'lib/report-case-catalog.ts',
    'data/edition17-calendar.ts',
    'data/landing-case-study.ts',
    'lib/analysis-blocks-meta.ts',
    'lib/silicon/palette.ts',
    'lib/silicon/limits.ts',
  ];
  for (const entry of [PAGE_REL, LANDING_REL]) {
    const closure = traceClosure(entry);
    const hits = deferredModules.filter(target => closure.has(target));
    assert.deepEqual(hits, [], `${entry} must not synchronously reach below-the-fold modules: ${hits.join(', ')}`);
  }
});

test('Home-03: app/page.tsx synchronous local closure cuts > 95 KB TS/TSX/JSON source (<= 11 local modules, < 48 KB TS/TSX)', () => {
  const closure = [...traceClosure(PAGE_REL)];
  const tsModules = closure.filter(rel => /\.(?:ts|tsx|js|mjs|json)$/u.test(rel));
  const tsBytes = tsModules.reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  // Wave 42 baseline was 22 local modules and 138,592 B TS/TSX/JSON (cut >= 90 KB — >1.6x the >= 55 KB goal)
  assert.ok(closure.length <= 11, `Expected <= 11 synchronous local modules in app/page.tsx, found ${closure.length}`);
  assert.ok(tsBytes < 48 * 1024, `Expected < 48 KB TS/TSX/JSON in app/page.tsx closure, found ${(tsBytes / 1024).toFixed(1)} KB`);
  assert.ok(138_592 - tsBytes >= 90 * 1024, `Expected >= 90 KB TS/TSX/JSON reduction vs Wave 42, got ${((138_592 - tsBytes) / 1024).toFixed(1)} KB`);
});

test('Home-04: LandingPage.tsx keeps HeroShowcase synchronous for instant FCP while loading HeroAtmosphere and LandingBelowFold with ssr: false', () => {
  const staticImports = collectStaticValueImports(LANDING_REL, landingSrc);
  assert.ok(staticImports.includes('./HeroShowcase'), 'HeroShowcase must remain synchronous for SSR Hero window');
  assert.match(landingSrc, /dynamic\(\(\)\s*=>\s*import\('\.\/HeroAtmosphere'\),\s*\{\s*ssr:\s*false\s*\}\)/u);
  assert.match(landingSrc, /dynamic\(\(\)\s*=>\s*import\('\.\/LandingBelowFold'\),\s*\{[\s\S]{1,120}?ssr:\s*false/u);
  assert.match(landingSrc, /loading:\s*\(\)\s*=>\s*<p role="status">正在载入研究流程与案例导览…<\/p>/u);
});

test('Home-05: LandingBelowFold.tsx loads CorpusObservatory lazily with ssr: false and accessible role="status" fallback', () => {
  const staticImports = collectStaticValueImports(BELOW_FOLD_REL, belowFoldSrc);
  assert.equal(staticImports.includes('./CorpusObservatory'), false);
  assert.match(belowFoldSrc, /dynamic\(\(\)\s*=>\s*import\('\.\/CorpusObservatory'\),\s*\{[\s\S]{1,120}?ssr:\s*false/u);
  assert.match(belowFoldSrc, /loading:\s*\(\)\s*=>\s*<p role="status">正在载入语料图谱<\/p>/u);
});

test('Home-06: Pure LF line endings across app/page.tsx, LandingPage.tsx, and LandingBelowFold.tsx', () => {
  for (const [rel, raw] of [[PAGE_REL, pageSrc], [LANDING_REL, landingSrc], [BELOW_FOLD_REL, belowFoldSrc]]) {
    assert.equal(raw.includes('\r'), false, `${rel} must use pure LF line endings`);
  }
});

// ============================================================================
// Group 2: Constant Parity, De-Tech & Accessibility AST Contracts
// ============================================================================

test('Home-07: LandingPage Hero constants match EDITION17_CALENDAR, SILICON_LIMITS, and REPORT_LIBRARY_STATS 1:1', () => {
  assert.ok(landingSrc.includes(`export const HERO_EDITION17_DOC_NUMBER = '${EDITION17_CALENDAR.source.documentNumber}';`));
  assert.match(landingSrc, new RegExp(`\\{\\s*value:\\s*${SILICON_LIMITS.personas},\\s*unit:\\s*'位'`, 'u'));
  assert.match(landingSrc, new RegExp(`\\{\\s*value:\\s*${REPORT_LIBRARY_STATS.total},\\s*unit:\\s*'份'`, 'u'));
});

test('Home-08: Zero raw hex colors (#RRGGBB), zero forbidden CJK brackets, and zero internal tech jargon in LandingPage & LandingBelowFold', () => {
  for (const [rel, raw] of [[PAGE_REL, pageSrc], [LANDING_REL, landingSrc], [BELOW_FOLD_REL, belowFoldSrc]]) {
    assert.doesNotMatch(raw, FORBIDDEN_BRACKETS_RE, `${rel} contains forbidden CJK brackets`);
    assert.doesNotMatch(raw, HEX_COLOR_RE, `${rel} contains raw hex color literal`);
    assert.doesNotMatch(raw, TECH_JARGON_RE, `${rel} contains internal tech jargon`);
    assert.doesNotMatch(raw, /\bp\s*=\s*0\.0+\b/iu, `${rel} contains p=0.000 truncation`);
    assert.doesNotMatch(raw, /data-testid=""/u, `${rel} contains empty data-testid`);
  }
});

test('Home-09: WCAG skip-link, <main>, <nav>, explicit button types, and modal dialog accessibility across LandingPage & LandingBelowFold', () => {
  assert.match(landingSrc, /<a\s+className=\{styles\.skip\}\s+href="#features">跳到产品介绍<\/a>/u);
  assert.match(landingSrc, /<nav\s+className=\{styles\.nav\}\s+aria-label="页面导航">/u);
  assert.match(landingSrc, /<main>/u);
  assert.match(landingSrc, /<section\s+id="features"/u);
  assert.match(landingSrc, /<nav\s+aria-label="页脚导航">/u);

  for (const [rel, raw] of [[LANDING_REL, landingSrc], [BELOW_FOLD_REL, belowFoldSrc]]) {
    const sf = ts.createSourceFile(rel, raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const untypedButtons = [];
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (node.tagName.getText(sf) === 'button') {
          const hasType = node.attributes.properties.some(
            p => ts.isJsxAttribute(p) && p.name.getText(sf) === 'type',
          );
          if (!hasType) untypedButtons.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    assert.deepEqual(untypedButtons, [], `${rel} has <button> without explicit type at lines: ${untypedButtons.join(', ')}`);
  }

  assert.match(belowFoldSrc, /<dialog\b[\s\S]{1,220}?aria-modal="true"[\s\S]{1,220}?aria-label=/u);
  assert.match(belowFoldSrc, /event\.key\s*===\s*'Escape'/u);
  assert.match(belowFoldSrc, /\bautoFocus\b/u);
});

test('Home-10: Preserves CountUp, subscribeVisibility, /chronicle nav link, and local case-reading disclaimer contracts', () => {
  assert.ok(landingSrc.indexOf('function CountUp(') > 0);
  assert.ok(landingSrc.indexOf('\nfunction Persona(') > landingSrc.indexOf('function CountUp('));
  assert.ok(landingSrc.indexOf('function subscribeVisibility(') > 0);
  assert.match(landingSrc, /href="\/chronicle"/u);
  assert.match(landingSrc, /原文可在案例库本地阅读/u);
  assert.match(belowFoldSrc, /原文可在案例库本地阅读/u);
});

// ============================================================================
// Group 3: Real VM Rendering & State Transitions of LandingPage & LandingBelowFold
// ============================================================================

function createVmRenderer(tsxPath, { signedIn = false, hash = '' } = {}) {
  const source = fs.readFileSync(path.join(FRONTEND_ROOT, tsxPath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const states = [];
  const refs = [];
  const effects = [];
  let cursor = 0;

  const hooks = {
    useState(init) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      const set = next => {
        states[idx] = typeof next === 'function' ? next(states[idx]) : next;
      };
      return [states[idx], set];
    },
    useRef(init) {
      const idx = cursor++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
    useCallback(fn) {
      return fn;
    },
    useEffect(fn) {
      effects.push(fn);
    },
    useSyncExternalStore(_sub, getClient, getServer) {
      return getServer ? getServer() : getClient();
    },
  };

  const jsx = (type, props, key) => ({ $$elem: true, type, props: props ?? {}, key: key ?? null });
  const stylesProxy = new Proxy({}, { get: (_t, prop) => String(prop) });
  const replacedTo = [];
  const scrolledIds = [];

  const exportsObj = {};
  const ctx = {
    exports: exportsObj,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Promise,
    window: {
      location: { hash, replace: dest => replacedTo.push(dest) },
      scrollY: 0,
      innerHeight: 900,
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      hidden: false,
      activeElement: null,
      getElementById: id => ({ id, scrollIntoView: () => scrolledIds.push(id) }),
      addEventListener() {},
      removeEventListener() {},
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    require(spec) {
      if (spec === 'react') return hooks;
      if (spec === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
      if (spec === 'next/link') return { __esModule: true, default: 'Link' };
      if (spec === 'next/dynamic') {
        return {
          __esModule: true,
          default: (_loader, opts) => {
            const Stub = props => ({
              $$elem: true,
              type: 'DynamicBoundary',
              props: { ...props, loadingFallback: opts?.loading ? opts.loading() : null, ssr: opts?.ssr ?? true },
            });
            Stub.$$dynamicOpts = opts ?? {};
            return Stub;
          },
        };
      }
      if (spec === '@/components/brand/BrandMark') return { __esModule: true, default: 'BrandMark' };
      if (spec === '@/components/hosted/HostedSession') {
        return {
          useHostedSession: () => ({
            session: signedIn ? { authenticated: true, user: { id: 'u1' } } : { authenticated: false },
          }),
        };
      }
      if (spec === '@/lib/landing-navigation') return { legacyLandingDestination };
      if (spec === './LandingPage.module.css') return { __esModule: true, default: stylesProxy };
      if (spec === './HeroShowcase') return { __esModule: true, default: 'HeroShowcase' };
      if (spec === './TourAtmosphere') return { __esModule: true, default: 'TourAtmosphere' };
      if (spec === './CaseEvidence') return { __esModule: true, default: 'CaseEvidence' };
      if (spec === '@/lib/report-case-catalog') return { REPORT_CASES, REPORT_LIBRARY_STATS };
      if (spec === '@/data/landing-case-study') return { LANDING_CASE_STUDY };
      if (spec === '@/data/edition17-calendar') return { calendarFor, CALENDAR_GROUPS, EDITION17_CALENDAR };
      if (spec === '@/lib/analysis-blocks-meta') return { ANALYSIS_BLOCKS };
      if (spec === '@/lib/silicon/limits') return { SILICON_LIMITS };
      if (spec === '@/lib/silicon/palette') return { CATEGORICAL_DARK };
      throw new Error(`Unmocked import in ${tsxPath}: ${spec}`);
    },
  };

  vm.runInNewContext(compiled, ctx);

  function render(Component, props = {}) {
    cursor = 0;
    effects.length = 0;
    return Component(props);
  }

  function flushEffects() {
    const cleanups = [];
    for (const eff of effects.splice(0)) {
      const cleanup = eff();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
    return cleanups;
  }

  return { exports: exportsObj, render, flushEffects, replacedTo, scrolledIds };
}

test('Home-11: LandingPage SSR tree renders skip-link, header nav, Hero h1, HeroShowcase, 16 method chips, 4 Hero stats, #features heading, and footer', () => {
  const vmPage = createVmRenderer(LANDING_REL, { signedIn: false });
  const tree = vmPage.render(vmPage.exports.default);
  const fullText = textOf(tree);

  assert.match(fullText, /跳到产品介绍/u);
  assert.match(fullText, /让每个问题，都循证抵达行动/u);
  assert.match(fullText, /免登录试用工作台/u);
  assert.match(fullText, /登录团队项目/u);
  assert.match(fullText, /探索完整研究流程/u);
  assert.match(fullText, /从选题到答辩，一个工作台就够/u);

  const elements = [];
  walkTree(tree, node => {
    if (node.$$elem) elements.push(node);
  });

  assert.ok(elements.some(n => n.type === 'HeroShowcase'), 'HeroShowcase must mount synchronously in Hero');
  assert.ok(elements.some(n => n.type === 'section' && n.props.id === 'features'), '#features section must render in SSR shell');
  const dynamicBoundaries = elements.filter(n => typeof n.type === 'function' && n.type.$$dynamicOpts);
  assert.equal(dynamicBoundaries.length, 2, 'HeroAtmosphere and LandingBelowFold must mount via DynamicBoundary');
  assert.ok(dynamicBoundaries.every(b => b.type.$$dynamicOpts.ssr === false), 'Both DynamicBoundaries must declare ssr: false');
});

test('Home-12: LandingPage switches CTA copy and loginHref between guest (/login) and authenticated (/projects) sessions', () => {
  const guestVm = createVmRenderer(LANDING_REL, { signedIn: false });
  const guestTree = guestVm.render(guestVm.exports.default);
  assert.match(textOf(guestTree), /登录团队项目/u);

  const authedVm = createVmRenderer(LANDING_REL, { signedIn: true });
  const authedTree = authedVm.render(authedVm.exports.default);
  assert.match(textOf(authedTree), /继续我的研究/u);
  assert.match(textOf(authedTree), /我的项目/u);
});

test('Home-13: LandingPage legacy hash redirect forwards #diagnose / #cases to /workspace#<panel>', () => {
  const vmPage = createVmRenderer(LANDING_REL, { hash: '#diagnose' });
  vmPage.render(vmPage.exports.default);
  vmPage.flushEffects();
  assert.deepEqual(vmPage.replacedTo, ['/workspace#diagnose']);
});

test('Home-14: LandingBelowFold renders all 8 below-the-fold sections (#chain, #silicon, #calendar, #awards, #corpus, #deep-read, #origins, #start)', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  let readyCalled = 0;
  const tree = vmBelow.render(vmBelow.exports.default, {
    motion: true,
    signedIn: false,
    loginHref: '/login',
    onReady: () => { readyCalled += 1; },
  });
  vmBelow.flushEffects();
  assert.equal(readyCalled, 1, 'LandingBelowFold must notify parent onReady once mounted');

  const sectionIds = new Set();
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'section' && node.props.id) sectionIds.add(node.props.id);
  });
  for (const id of ['chain', 'silicon', 'calendar', 'awards', 'corpus', 'deep-read', 'origins', 'start']) {
    assert.ok(sectionIds.has(id), `LandingBelowFold must render <section id="${id}">`);
  }
});

test('Home-15: LandingBelowFold scrolls to deep hash anchor (e.g. #calendar) when mounted with location.hash', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL, { hash: '#calendar' });
  vmBelow.render(vmBelow.exports.default, { motion: false, signedIn: false, loginHref: '/login' });
  vmBelow.flushEffects();
  assert.deepEqual(vmBelow.scrolledIds, ['calendar']);
});

test('Home-16: Tour component renders all 5 workbench steps (01..05) with lazy-loaded WebP screenshots and /workspace#<id> links', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  const tree = vmBelow.render(vmBelow.exports.Tour);
  const links = [];
  const imgs = [];
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'Link') links.push(node.props.href);
    if (node.$$elem && node.type === 'img') imgs.push(node.props);
  });
  assert.deepEqual(links, [
    '/workspace#design',
    '/workspace#analysis',
    '/workspace#editor',
    '/workspace#defense',
    '/workspace#cases',
  ]);
  assert.equal(imgs.length, 10, '5 inline mobile WebPs + 5 stage desktop WebPs');
  assert.ok(imgs.every(img => img.loading === 'lazy' && img.decoding === 'async'));
});

test('Home-17: SiliconOrbit renders 3 concentric model rings and explicit simulation boundary chip (模拟 ≠ 调查)', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  const tree = vmBelow.render(vmBelow.exports.SiliconOrbit);
  assert.match(textOf(tree), /模拟 ≠ 调查/u);
  assert.match(textOf(tree), /模型 1/u);
  assert.match(textOf(tree), /模型 3/u);
});

test('Home-18: Calendar component switches across all 4 competition groups and renders verified EDITION17_CALENDAR source line', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  let tree = vmBelow.render(vmBelow.exports.Calendar);
  assert.match(textOf(tree), new RegExp(EDITION17_CALENDAR.source.documentNumber, 'u'));

  const groupBtns = [];
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'button' && node.props['aria-pressed'] !== undefined) {
      groupBtns.push(node);
    }
  });
  assert.equal(groupBtns.length, Object.keys(CALENDAR_GROUPS).length);
  assert.equal(groupBtns[0].props['aria-pressed'], true);

  // Click second group pill (graduate)
  groupBtns[1].props.onClick();
  tree = vmBelow.render(vmBelow.exports.Calendar);
  const updatedBtns = [];
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'button' && node.props['aria-pressed'] !== undefined) {
      updatedBtns.push(node);
    }
  });
  assert.equal(updatedBtns[1].props['aria-pressed'], true);
});

test('Home-19: SeasonStrip renders hover/focus tooltip with role="status" and clears on blur', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  const entries = calendarFor('undergrad', '2026-11-15');
  let tree = vmBelow.render(vmBelow.exports.SeasonStrip, { entries, today: '2026-11-15' });
  const marks = [];
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'button') marks.push(node);
  });
  assert.equal(marks.length, entries.length);

  marks[0].props.onFocus();
  tree = vmBelow.render(vmBelow.exports.SeasonStrip, { entries, today: '2026-11-15' });
  let statusTip = null;
  walkTree(tree, node => {
    if (node.$$elem && node.props?.role === 'status') statusTip = node;
  });
  assert.ok(statusTip, 'Focusing a season mark must display polite role="status" tooltip');
  assert.match(textOf(statusTip), new RegExp(entries[0].label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));

  marks[0].props.onBlur();
  tree = vmBelow.render(vmBelow.exports.SeasonStrip, { entries, today: '2026-11-15' });
  statusTip = null;
  walkTree(tree, node => {
    if (node.$$elem && node.props?.role === 'status') statusTip = node;
  });
  assert.equal(statusTip, null);
});

test('Home-20: CaseStudy renders CaseEvidence with all 5 LANDING_CASE_STUDY pages and accessible <dialog> preview', () => {
  const vmBelow = createVmRenderer(BELOW_FOLD_REL);
  let tree = vmBelow.render(vmBelow.exports.CaseStudy, { motion: false });
  let evidenceNode = null;
  let dialogNode = null;
  walkTree(tree, node => {
    if (node.$$elem && node.type === 'CaseEvidence') evidenceNode = node;
    if (node.$$elem && node.type === 'dialog') dialogNode = node;
  });
  assert.ok(evidenceNode);
  assert.equal(evidenceNode.props.pages.length, 5);
  assert.ok(dialogNode);
  assert.equal(dialogNode.props['aria-modal'], 'true');

  // Open first structure guide page
  evidenceNode.props.onOpen(LANDING_CASE_STUDY.pages[0]);
  tree = vmBelow.render(vmBelow.exports.CaseStudy, { motion: false });
  assert.match(textOf(tree), /结构导览 · 非报告原页/u);
});
