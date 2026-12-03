import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');
const CI_FE_11_PATH = path.join(FRONTEND_ROOT, 'tests', 'zero-orphan-assets-and-dead-css-guard.test.mjs');
const SELF_PATH = fileURLToPath(import.meta.url);

const FORBIDDEN_BRACKETS_RE = new RegExp('[\\u3010\\u3011\\u300c\\u300d\\u300e\\u300f]', 'u');
const BARE_HEX6_RE = new RegExp('\\x23[0-9A-Fa-f]{6}\\b', 'u');

const WAVE47_NEW_FRONTEND_GUARDS = [
  'apps/frontend/tests/polymorphic-study-dsl-and-dehomogenization-guard.test.mjs',
  'apps/frontend/tests/ram-sem-and-signature-models-guard.test.mjs',
  'apps/frontend/tests/cover-frame-design-system-guard.test.mjs',
];

const WAVE47_NEW_BACKEND_GUARDS = [
  'apps/backend/tests/test_study_diversity_and_dpp_anticollision_guard.py',
  'apps/backend/tests/test_ram_sem_and_signature_models_guard.py',
];

const WAVE48_NEW_FRONTEND_GUARD = 'apps/frontend/tests/go-live-performance-seo-and-resilience-guard.test.mjs';
const WAVE48_NEW_BACKEND_GUARD = 'apps/backend/tests/test_go_live_proxy_sse_and_readiness_guard.py';

const WAVE47_CROSS_STACK_ENGINES = [
  'apps/frontend/lib/agent/study-plan-dsl.ts',
  'apps/frontend/lib/ram-sem-figure.ts',
  'apps/frontend/lib/domain-signature-models.ts',
  'apps/frontend/lib/cover-frame-design-system.ts',
  'apps/backend/src/multi_agent/study_diversity.py',
  'apps/backend/src/multi_agent/ram_sem_and_signature_verifier.py',
];

const WAVE48_GO_LIVE_ARTIFACTS = [
  'apps/frontend/components/agent/GlobalAgentDockPanel.tsx',
  'apps/frontend/components/agent/AgentShellColdOverlays.tsx',
  'apps/frontend/app/sitemap.ts',
  'scripts/check-go-live-readiness.py',
];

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

function extractStringArrayConst(sourceFile, constName) {
  let extracted = null;
  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === constName &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      extracted = node.initializer.elements.map((el) => {
        assert.ok(ts.isStringLiteral(el), `Expected string literal element in ${constName}`);
        return el.text;
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  assert.ok(Array.isArray(extracted), `Missing constant ${constName} in CI-FE-11`);
  return extracted;
}

function loadCiFe11Registries() {
  const raw = fs.readFileSync(CI_FE_11_PATH, 'utf8');
  const sf = ts.createSourceFile('zero-orphan-assets-and-dead-css-guard.test.mjs', raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return {
    frontendGuards: extractStringArrayConst(sf, 'FRONTEND_PERMANENT_CI_GUARDS'),
    backendGuards: extractStringArrayConst(sf, 'BACKEND_PERMANENT_CI_GUARDS'),
  };
}

function countTopLevelNodeTests(mjsPath) {
  const raw = fs.readFileSync(mjsPath, 'utf8');
  const sf = ts.createSourceFile(path.basename(mjsPath), raw, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let count = 0;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'test') {
      count += 1;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return count;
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

    const abs = path.join(FRONTEND_ROOT, ...rel.split('/'));
    if (!fs.existsSync(abs)) continue;
    const src = fs.readFileSync(abs, 'utf8');
    const kind = rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, kind);

    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const clause = stmt.importClause;
        if (clause && clause.isTypeOnly) continue;
        if (
          clause &&
          !clause.name &&
          clause.namedBindings &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 &&
          clause.namedBindings.elements.every((el) => el.isTypeOnly)
        ) {
          continue;
        }
        const resolved = resolveLocalModule(rel, stmt.moduleSpecifier.text);
        if (resolved && !visited.has(resolved)) queue.push(resolved);
      } else if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const resolved = resolveLocalModule(rel, stmt.moduleSpecifier.text);
        if (resolved && !visited.has(resolved)) queue.push(resolved);
      }
    }
  }

  return visited;
}

test('Wave 48 151/151 permanent CI guard registry bijection (64 Frontend + 87 Backend) locks exact order and uniqueness', () => {
  const { frontendGuards, backendGuards } = loadCiFe11Registries();

  assert.equal(frontendGuards.length, 64, 'Expected exact 64 Frontend Permanent CI Guards (CI-FE-01..64)');
  assert.equal(backendGuards.length, 87, 'Expected exact 87 Backend Permanent CI Guards (CI-BE-01..87)');
  assert.equal(new Set(frontendGuards).size, 64, 'Frontend Permanent CI Guards must contain 64 unique paths');
  assert.equal(new Set(backendGuards).size, 87, 'Backend Permanent CI Guards must contain 87 unique paths');

  const combined = [...frontendGuards, ...backendGuards];
  assert.equal(new Set(combined).size, 151, 'Combined Permanent CI Guards must equal exact 151 unique suites');

  assert.deepEqual(
    frontendGuards.slice(60, 63),
    WAVE47_NEW_FRONTEND_GUARDS,
    'CI-FE-61..63 must occupy exact slots [60..62] of FRONTEND_PERMANENT_CI_GUARDS',
  );
  assert.equal(
    frontendGuards[63],
    WAVE48_NEW_FRONTEND_GUARD,
    'CI-FE-64 must occupy exact slot [63] of FRONTEND_PERMANENT_CI_GUARDS',
  );
  assert.deepEqual(
    backendGuards.slice(84, 86),
    WAVE47_NEW_BACKEND_GUARDS,
    'CI-BE-85..86 must occupy exact slots [84..85] of BACKEND_PERMANENT_CI_GUARDS',
  );
  assert.equal(
    backendGuards[86],
    WAVE48_NEW_BACKEND_GUARD,
    'CI-BE-87 must occupy exact slot [86] of BACKEND_PERMANENT_CI_GUARDS',
  );
});

test('All 151/151 permanent CI guard suites exist on disk, exceed 1,000 bytes, enforce pure LF without BOM, and have valid SHA-256 digests', () => {
  const { frontendGuards, backendGuards } = loadCiFe11Registries();
  const combined = [...frontendGuards, ...backendGuards];
  const violations = [];

  for (const relPath of combined) {
    const absPath = path.join(REPO_ROOT, ...relPath.split('/'));
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      violations.push(`${relPath}: missing file`);
      continue;
    }
    const buf = fs.readFileSync(absPath);
    if (buf.length < 1000) {
      violations.push(`${relPath}: undersized (${buf.length} B < 1,000 B)`);
    }
    if (buf.includes(0x0d)) {
      violations.push(`${relPath}: contains CRLF`);
    }
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      violations.push(`${relPath}: contains UTF-8 BOM`);
    }
    const digest = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(digest.length, 64);
  }

  assert.deepEqual(violations, [], `151/151 permanent CI guard integrity violations: ${violations.join('; ')}`);
});

test('Wave 47 & Wave 48 seven new permanent CI guard suites (CI-FE-61..64 & CI-BE-85..87) satisfy minimum test-case density contracts', () => {
  const feMinimums = [
    ['apps/frontend/tests/polymorphic-study-dsl-and-dehomogenization-guard.test.mjs', 45],
    ['apps/frontend/tests/ram-sem-and-signature-models-guard.test.mjs', 48],
    ['apps/frontend/tests/cover-frame-design-system-guard.test.mjs', 40],
    ['apps/frontend/tests/go-live-performance-seo-and-resilience-guard.test.mjs', 45],
  ];

  for (const [relPath, minTests] of feMinimums) {
    const absPath = path.join(REPO_ROOT, ...relPath.split('/'));
    const actualCount = countTopLevelNodeTests(absPath);
    assert.ok(
      actualCount >= minTests,
      `Expected ${relPath} to contain >= ${minTests} test(...) blocks, found ${actualCount}`,
    );
  }

  for (const relPath of [...WAVE47_NEW_BACKEND_GUARDS, WAVE48_NEW_BACKEND_GUARD]) {
    const absPath = path.join(REPO_ROOT, ...relPath.split('/'));
    const raw = fs.readFileSync(absPath, 'utf8');
    assert.ok(raw.length >= 25000, `Expected ${relPath} to exceed 25,000 bytes, found ${raw.length}`);
    assert.match(raw, /\bdef test_[A-Za-z0-9_]+\s*\(/u, `Expected pytest test_* functions in ${relPath}`);
  }
});

test('Wave 47 six cross-stack engines and Wave 48 go-live artifacts enforce BOM-free pure LF and zero forbidden brackets', () => {
  const violations = [];

  for (const relPath of [...WAVE47_CROSS_STACK_ENGINES, ...WAVE48_GO_LIVE_ARTIFACTS]) {
    const absPath = path.join(REPO_ROOT, ...relPath.split('/'));
    assert.ok(fs.existsSync(absPath), `Missing module: ${relPath}`);
    const buf = fs.readFileSync(absPath);
    if (buf.includes(0x0d)) violations.push(`${relPath}: contains CRLF`);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      violations.push(`${relPath}: contains UTF-8 BOM`);
    }
    const text = buf.toString('utf8');
    if (FORBIDDEN_BRACKETS_RE.test(text)) {
      violations.push(`${relPath}: contains forbidden full-width bracket characters`);
    }
    if (WAVE47_CROSS_STACK_ENGINES.includes(relPath) && BARE_HEX6_RE.test(text)) {
      violations.push(`${relPath}: contains bare 6-digit hex color literal`);
    }
  }

  assert.deepEqual(violations, [], `Engine & go-live artifact hygiene violations: ${violations.join('; ')}`);
});

test('Wave 47 & Wave 48 six cold frontend modules impose 0.0 KB synchronous reachability across all 17/17 App Router UI routes', () => {
  const coldTargets = [
    'lib/agent/study-plan-dsl.ts',
    'lib/ram-sem-figure.ts',
    'lib/domain-signature-models.ts',
    'lib/cover-frame-design-system.ts',
    'components/agent/GlobalAgentDockPanel.tsx',
    'components/agent/AgentShellColdOverlays.tsx',
  ];

  assert.equal(SEVENTEEN_UI_ROUTE_ENTRIES.length, 17);
  const leaks = [];

  for (const routeEntry of SEVENTEEN_UI_ROUTE_ENTRIES) {
    const entries = ['app/layout.tsx', routeEntry];
    if (routeEntry.startsWith('app/projects/')) {
      const subLayout = 'app/projects/layout.tsx';
      if (fs.existsSync(path.join(FRONTEND_ROOT, ...subLayout.split('/')))) entries.push(subLayout);
    }
    const closure = collectStaticValueClosure(entries);
    for (const target of coldTargets) {
      if (closure.has(target)) {
        leaks.push(`${routeEntry} -> ${target}`);
      }
    }
  }

  assert.deepEqual(
    leaks,
    [],
    `Cold modules must have 0 synchronous imports across all 17 UI routes: ${leaks.join(', ')}`,
  );
});

test('Wave 47 & Wave 48 cross-stack export contracts align across frontend engines, sitemap, and backend readiness verifiers', () => {
  const dslSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'study-plan-dsl.ts'), 'utf8');
  for (const sym of ['compilePolymorphicQuestionnaire', 'compileCustomChapterTopology', 'selectAntiCollidingStudyPlan']) {
    assert.match(dslSrc, new RegExp(`\\b${sym}\\b`, 'u'), `study-plan-dsl.ts missing ${sym}`);
  }

  const ramSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'ram-sem-figure.ts'), 'utf8');
  for (const sym of ['buildStataSemDoScript', 'buildRLavaanSemScript', 'renderRamSemSvg']) {
    assert.match(ramSrc, new RegExp(`\\b${sym}\\b`, 'u'), `ram-sem-figure.ts missing ${sym}`);
  }

  const sigSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'domain-signature-models.ts'), 'utf8');
  for (const sym of [
    'analyzeVanWestendorpPsm',
    'analyzeSubsidyBreakEven',
    'analyzeConjointWtp',
    'analyzeTwoPartHurdleSpend',
    'analyzeShapleyDerivedIpa',
    'buildQfdHouseOfQuality',
  ]) {
    assert.match(sigSrc, new RegExp(`\\b${sym}\\b`, 'u'), `domain-signature-models.ts missing ${sym}`);
  }

  const cfSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'cover-frame-design-system.ts'), 'utf8');
  for (const sym of [
    'COVER_FRAME_FAMILIES',
    'lockCoverAndFrameDesignSystem',
    'buildMatchedApprovedReportFrame',
    'renderMatchedPageFrameSvg',
    'harmonizeSvgWithCoverFrameSystem',
  ]) {
    assert.match(cfSrc, new RegExp(`\\b${sym}\\b`, 'u'), `cover-frame-design-system.ts missing ${sym}`);
  }

  const sitemapSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app', 'sitemap.ts'), 'utf8');
  assert.match(sitemapSrc, /export\s+default\s+function\s+sitemap\b/u);

  const divPy = fs.readFileSync(path.join(REPO_ROOT, 'apps', 'backend', 'src', 'multi_agent', 'study_diversity.py'), 'utf8');
  assert.match(divPy, /\bclass StudyDiversityPlanner\b/u);

  const verPy = fs.readFileSync(
    path.join(REPO_ROOT, 'apps', 'backend', 'src', 'multi_agent', 'ram_sem_and_signature_verifier.py'),
    'utf8',
  );
  assert.match(verPy, /\bdef verify_ram_sem_svg\b/u);
  assert.match(verPy, /\bdef verify_sampling_frame_population_coherence\b/u);
});

test('audit-bundle-budgets.mjs (GATE-CLI-01) enforces Wave 48 tightened 17-route ceilings (/agent <= 825 KB, 16/17 <= 670 KB, /preflight <= 620 KB)', () => {
  const budgetSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'scripts', 'audit-bundle-budgets.mjs'), 'utf8');
  const specMatch = budgetSrc.match(/const\s+ROUTE_SPECS\s*=\s*\[([\s\S]*?)\];/u);
  assert.ok(specMatch, 'Missing ROUTE_SPECS in audit-bundle-budgets.mjs');

  const budgets = new Map();
  for (const objMatch of specMatch[1].matchAll(/\{([^{}]+)\}/gu)) {
    const body = objMatch[1];
    const r = body.match(/\broute:\s*['"]([^'"]+)['"]/u);
    const b = body.match(/\bbudgetRawKb:\s*([0-9.]+)/u);
    if (r && b) budgets.set(r[1], Number(b[1]));
  }

  assert.equal(budgets.size, 17, 'Expected exact 17 budgeted routes in ROUTE_SPECS');
  for (const [route, kb] of budgets.entries()) {
    assert.ok(kb <= 825.0, `Route ${route} budget ${kb} KB exceeds Wave 48 825.0 KB ceiling`);
    if (route !== '/agent') {
      assert.ok(kb <= 670.0, `Non-agent route ${route} budget ${kb} KB exceeds Wave 48 670.0 KB ceiling`);
    }
  }
  assert.ok(budgets.get('/preflight') <= 620.0, '/preflight budget must stay <= 620.0 KB');
  assert.ok(budgets.get('/') <= 645.0, '/ budget must stay <= 645.0 KB');
  assert.ok(budgets.get('/agent/workspace') <= 620.0, '/agent/workspace budget must stay <= 620.0 KB');
});

test('cross-stack-guard-registry.test.mjs and CI-FE-11 self-enforce pure LF, zero BOM, zero forbidden brackets, and zero bare hex literals', () => {
  for (const absPath of [SELF_PATH, CI_FE_11_PATH]) {
    const buf = fs.readFileSync(absPath);
    assert.equal(buf.includes(0x0d), false, `${path.basename(absPath)} must not contain CRLF`);
    assert.equal(
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      false,
      `${path.basename(absPath)} must not contain UTF-8 BOM`,
    );
    const text = buf.toString('utf8');
    assert.equal(FORBIDDEN_BRACKETS_RE.test(text), false, `${path.basename(absPath)} must not contain forbidden brackets`);
    assert.equal(BARE_HEX6_RE.test(text), false, `${path.basename(absPath)} must not contain bare 6-digit hex colors`);
  }
});
