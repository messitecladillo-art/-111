import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Extract all top-level static value import/re-export module specifiers from a TS/TSX file.
 * Pure `import type ...` and `import { type A, type B } ...` are excluded because TypeScript
 * erases them completely at compile time; dynamic `import('...')` calls are also excluded
 * because bundlers split them into async chunks.
 */
function collectStaticValueModuleSpecifiers(filename, sourceText) {
  const kind = filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filename, sourceText, ts.ScriptTarget.Latest, true, kind);
  const staticValueImports = [];

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const specifier = stmt.moduleSpecifier.text;
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
      const clause = stmt.importClause;

      // Bare side-effect import: `import 'pkg';`
      if (!clause) {
        staticValueImports.push({ specifier, line, text: stmt.getText(sf).trim() });
        continue;
      }
      if (clause.isTypeOnly) {
        continue;
      }

      const hasDefaultValue = Boolean(clause.name);
      let hasNamedValue = false;
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          hasNamedValue = true;
        } else if (ts.isNamedImports(clause.namedBindings)) {
          hasNamedValue = clause.namedBindings.elements.some(el => !el.isTypeOnly);
        }
      }

      if (hasDefaultValue || hasNamedValue) {
        staticValueImports.push({ specifier, line, text: stmt.getText(sf).trim() });
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      !stmt.isTypeOnly
    ) {
      const specifier = stmt.moduleSpecifier.text;
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
      let hasValueExport = true;
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        hasValueExport = stmt.exportClause.elements.some(el => !el.isTypeOnly);
      }
      if (hasValueExport) {
        staticValueImports.push({ specifier, line, text: stmt.getText(sf).trim() });
      }
    }
  }

  return staticValueImports;
}

function readStaticImports(relPath) {
  const sourceText = fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
  return collectStaticValueModuleSpecifiers(relPath, sourceText);
}

test('AST static-value-import detector distinguishes runtime imports from erased type imports and dynamic import()', () => {
  const sample = [
    "import type { AgentTurn, Span } from '@/lib/agent/router';",
    "import { type DemoPack } from '@/lib/agent/demo-study';",
    "import { matchCommands } from '@/lib/agent/commands';",
    "import 'katex/dist/katex.min.css';",
    "import { Document, type Paragraph } from 'docx';",
    "export type { Command } from './commands';",
    "export { COMMANDS } from './commands';",
    "async function load() { return import('@/lib/agent/router'); }",
  ].join('\n');

  const found = collectStaticValueModuleSpecifiers('sample.tsx', sample);
  assert.deepEqual(
    found.map(item => item.specifier),
    ['@/lib/agent/commands', 'katex/dist/katex.min.css', 'docx', './commands'],
  );
});

test('(a) root layout & GlobalAgentDock never statically pull @/lib/agent/router into initial shell bundle', () => {
  for (const relPath of ['app/layout.tsx', 'components/agent/GlobalAgentDock.tsx']) {
    const imports = readStaticImports(relPath);
    const forbidden = imports.filter(item => /(?:^|\/)agent\/router(?:\.ts)?$/u.test(item.specifier));
    assert.deepEqual(
      forbidden,
      [],
      `${relPath} must not statically value-import agent/router (use import type + async import() or @/lib/agent/commands)`,
    );
  }

  // Also ensure the extracted lightweight commands module never pulls heavy graph/catalog modules
  if (fs.existsSync(new URL('../lib/agent/commands.ts', import.meta.url))) {
    const cmdImports = readStaticImports('lib/agent/commands.ts');
    const heavy = cmdImports.filter(item => !/^\.\/rooms(?:\.ts)?$/u.test(item.specifier));
    assert.deepEqual(
      heavy,
      [],
      'lib/agent/commands.ts must remain a lightweight leaf depending only on ./rooms',
    );
  }
});

test('(b) KnowledgeProvider defers KnowledgeEntryView, catalog JSON, and katex out of non-knowledge initial bundles', () => {
  const imports = readStaticImports('components/knowledge/KnowledgeProvider.tsx');
  const forbidden = imports.filter(item =>
    /(?:^|\/)(?:KnowledgeEntryView|KnowledgeGuideView|KnowledgeLookupPanel|KnowledgeProjectReferences|catalog|knowledge-bundle|research-materials|research-method-guide|worker-client)(?:\.tsx?)?$|^katex(?:\/|$)|(?:^|\/)math\/Tex(?:\.tsx)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbidden,
    [],
    'KnowledgeProvider.tsx must lazy-load KnowledgeEntryView, catalog/knowledge-bundle, and KaTeX instead of top-level static value imports',
  );
});

test('(c) studio-tools loads docx asynchronously on export instead of top-level static import', () => {
  const imports = readStaticImports('lib/agent/studio-tools.ts');
  const forbidden = imports.filter(item => /^docx(?:\/|$)/u.test(item.specifier));
  assert.deepEqual(
    forbidden,
    [],
    'lib/agent/studio-tools.ts must dynamically await import("docx") inside export helpers',
  );
});

test('(d) EviXPlatform defers @/lib/agent/demo-study to on-demand sample generation', () => {
  const imports = readStaticImports('components/EviXPlatform.tsx');
  const forbidden = imports.filter(item => /(?:^|\/)demo-study(?:\.ts)?$/u.test(item.specifier));
  assert.deepEqual(
    forbidden,
    [],
    'EviXPlatform.tsx must only import type from @/lib/agent/demo-study at top level and await import() on click',
  );
});

test('(e) AgentShell defers demo-study and non-default heavy stage panels out of /agent initial synchronous bundle', () => {
  const imports = readStaticImports('components/agent/AgentShell.tsx');
  const forbidden = imports.filter(item =>
    /(?:^|\/)(?:demo-study|StudioPanel|ResourceLibraryStudio|AutonomousAgentTheater|Advisors|ResearchWorkspace|AgentRunReview)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbidden,
    [],
    'AgentShell.tsx must not top-level value-import demo-study or deferred stage panels',
  );
});

test('(f) ReportPaper never top-level value-imports LatexWorkbench, ReportFormatPanel, or ReportFramePanel', () => {
  const imports = readStaticImports('components/editors/ReportPaper.tsx');
  const forbidden = imports.filter(item =>
    /(?:^|\/)(?:LatexWorkbench|ReportFormatPanel|ReportFramePanel|quality-export|editor-export|latex-report)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbidden,
    [],
    'ReportPaper.tsx must keep heavy formatting/workbench modals and exporters out of synchronous paper imports',
  );
});

test('(g) EviXPlatform never top-level value-imports 1.1MB topic-advisor catalog.json or TopicModelProposal', () => {
  const imports = readStaticImports('components/EviXPlatform.tsx');
  const forbidden = imports.filter(item =>
    /(?:^|\/)(?:topic-advisor\/catalog(?:\.json)?|TopicModelProposal(?:\.tsx?)?)$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbidden,
    [],
    'EviXPlatform.tsx must lazy-load TopicModelProposal and content/topic-advisor/catalog.json instead of top-level static value imports',
  );
});

test('(h) router, AgentShell, GlobalAgentDock, and dock defer 3.8MB county gazetteer, 4-catalog recommender, and dagre to async chunks', () => {
  const heavyResourcePattern =
    /(?:^|\/)(?:router-heavy-actions|china-county-gazetteer|landmark-illustrations|regions\.catalog|smart-recommender|chart-catalog|table-catalog|diagram-catalog|visual-catalog|diagram-figures|chart-example-renderer|bento-infographic-renderer)(?:\.(?:ts|tsx|json))?$|^@dagrejs\/dagre(?:\/|$)/u;

  for (const relPath of [
    'lib/agent/router.ts',
    'components/agent/AgentShell.tsx',
    'components/agent/GlobalAgentDock.tsx',
    'lib/agent/dock.ts',
  ]) {
    const imports = readStaticImports(relPath);
    const forbidden = imports.filter(item => heavyResourcePattern.test(item.specifier));
    assert.deepEqual(
      forbidden,
      [],
      `${relPath} must not top-level value-import router-heavy-actions, county gazetteer, resource catalogs, or @dagrejs/dagre`,
    );
  }

  // Also ensure router-heavy-actions.ts keeps county gazetteer and smart-recommender behind per-branch dynamic import()
  const heavyResolverImports = readStaticImports('lib/agent/router-heavy-actions.ts');
  const eagerInResolver = heavyResolverImports.filter(item =>
    /(?:^|\/)(?:china-county-gazetteer|landmark-illustrations|regions\.catalog|smart-recommender|chart-catalog|table-catalog|diagram-catalog|visual-catalog|diagram-figures)(?:\.(?:ts|tsx|json))?$|^@dagrejs\/dagre(?:\/|$)/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    eagerInResolver,
    [],
    'lib/agent/router-heavy-actions.ts must load china-county-gazetteer and smart-recommender via dynamic import() per branch',
  );
});

test('(i) ReportWorkspace, topic-lab/workspace, and questionnaire-repository sever parallel static chains into latex-report and 1.4MB regions.catalog.json', () => {
  const reportWorkspaceImports = readStaticImports('components/agent/ReportWorkspace.tsx');
  const forbiddenReportWorkspace = reportWorkspaceImports.filter(item =>
    /(?:^|\/)(?:latex-report|editor-export|quality-export|method-figures|snapshot-vector-bridge|china-county-gazetteer|landmark-illustrations|smart-recommender|chart-catalog|table-catalog|diagram-catalog|visual-catalog|diagram-figures)(?:\.(?:ts|tsx|json))?$|^@dagrejs\/dagre(?:\/|$)/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenReportWorkspace,
    [],
    'ReportWorkspace.tsx must load latex-report and heavy export/figure bridges lazily via dynamic import()',
  );

  const topicLabWorkspaceImports = readStaticImports('lib/topic-lab/workspace.ts');
  const forbiddenTopicLab = topicLabWorkspaceImports.filter(item =>
    /(?:^|\/)(?:topic-advisor\/|regions\.catalog)/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenTopicLab,
    [],
    'lib/topic-lab/workspace.ts must not value-import topic-advisor/* (which pulls 1.4MB regions.catalog.json into /workspace and /agent)',
  );

  const questionnaireRepoImports = readStaticImports('components/hosted/questionnaire-repository.ts');
  const forbiddenQuestionnaireRepo = questionnaireRepoImports.filter(item =>
    /(?:^|\/)(?:topic-questionnaire-api|topic-project|topic-advisor\/|regions\.catalog)(?:\.(?:ts|tsx|json))?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenQuestionnaireRepo,
    [],
    'components/hosted/questionnaire-repository.ts must import type TopicBindingReceipt at top level and await import("@/lib/topic-questionnaire-api") inside bindingFor()',
  );
});

const parsedStaticSpecifierCache = new Map();

function getCachedStaticSpecifiers(relPath) {
  let cached = parsedStaticSpecifierCache.get(relPath);
  if (!cached) {
    const fullPath = path.join(FRONTEND_ROOT, relPath);
    const sourceText = fs.readFileSync(fullPath, 'utf8');
    cached = collectStaticValueModuleSpecifiers(relPath, sourceText);
    parsedStaticSpecifierCache.set(relPath, cached);
  }
  return cached;
}

function resolveFrontendLocalModule(fromRelPath, specifier) {
  let candidateBase = null;
  if (specifier.startsWith('@/')) {
    candidateBase = path.join(FRONTEND_ROOT, specifier.slice(2));
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    candidateBase = path.resolve(path.dirname(path.join(FRONTEND_ROOT, fromRelPath)), specifier);
  } else {
    return null;
  }

  const suffixes = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '.css', '/index.ts', '/index.tsx', '/index.js'];
  for (const suffix of suffixes) {
    const full = `${candidateBase}${suffix}`;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      const rel = path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/');
      if (!rel.startsWith('..')) {
        return rel;
      }
    }
  }

  if (/\.(?:js|mjs)$/u.test(candidateBase)) {
    const stem = candidateBase.replace(/\.(?:js|mjs)$/u, '');
    for (const ext of ['.ts', '.tsx']) {
      const full = `${stem}${ext}`;
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        const rel = path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/');
        if (!rel.startsWith('..')) {
          return rel;
        }
      }
    }
  }

  return null;
}

function traceStaticValueClosure(entryRelPath) {
  const parentByModule = new Map([[entryRelPath, null]]);
  const externalPackages = new Map();
  const queue = [entryRelPath];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!/\.(?:ts|tsx|js|mjs)$/u.test(current)) {
      continue;
    }
    for (const edge of getCachedStaticSpecifiers(current)) {
      const resolvedLocal = resolveFrontendLocalModule(current, edge.specifier);
      if (resolvedLocal) {
        if (!parentByModule.has(resolvedLocal)) {
          parentByModule.set(resolvedLocal, current);
          queue.push(resolvedLocal);
        }
      } else if (!externalPackages.has(edge.specifier)) {
        externalPackages.set(edge.specifier, current);
      }
    }
  }

  function formatChainTo(leafRelOrPkg, viaRel) {
    const chain = [leafRelOrPkg];
    let cur = viaRel;
    while (cur !== null && cur !== undefined) {
      chain.push(cur);
      cur = parentByModule.get(cur) ?? null;
    }
    return chain.reverse().join(' -> ');
  }

  return { parentByModule, externalPackages, formatChainTo };
}

test('(j) recursive static value-import closure from AgentShell, KnowledgeIndex, and all 10 core UI routes never reaches katex, Tex.tsx, omml.ts, report-insert.ts, or ReportPaper.tsx', () => {
  const forbiddenLocalModules = [
    'components/math/Tex.tsx',
    'lib/omml.ts',
    'lib/report-insert.ts',
    'components/editors/ReportPaper.tsx',
  ];

  const guardedEntries = [
    'components/agent/AgentShell.tsx',
    'components/knowledge/KnowledgeIndex.tsx',
    'app/layout.tsx',
    'app/error.tsx',
    'app/global-error.tsx',
    'app/not-found.tsx',
    'app/page.tsx',
    'app/login/page.tsx',
    'app/explore/page.tsx',
    'app/services/page.tsx',
    'app/projects/page.tsx',
    'app/projects/[projectId]/page.tsx',
    'app/preflight/page.tsx',
    'app/knowledge/page.tsx',
    'app/workspace/page.tsx',
    'app/agent/page.tsx',
    'app/agent/workspace/page.tsx',
    'app/chronicle/page.tsx',
    'app/invites/page.tsx',
    'app/s/[token]/page.tsx',
  ];

  for (const entry of ['components/agent/AgentShell.tsx', 'components/knowledge/KnowledgeIndex.tsx']) {
    const closure = traceStaticValueClosure(entry);
    assert.ok(
      closure.parentByModule.size >= 5,
      `Expected ${entry} static closure to resolve multiple modules, got ${closure.parentByModule.size}`,
    );
  }

  for (const entry of guardedEntries) {
    const closure = traceStaticValueClosure(entry);
    const katexHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^katex(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      katexHits,
      [],
      `${entry} synchronous static value-import closure must never reach katex: ${katexHits.join(' | ')}`,
    );

    const localViolations = forbiddenLocalModules
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      localViolations,
      [],
      `${entry} synchronous static value-import closure must never reach eager math/paper modules: ${localViolations.join(' | ')}`,
    );
  }
});

test('(k) recursive static value-import closure keeps /knowledge free of published.json & catalog.ts and keeps /agent & /workspace free of LifecycleWarRoom, zhengda-empirical-anatomy, AnatomyStageCard, and silicon runtimes', () => {
  const knowledgeForbidden = [
    'content/knowledge/published.json',
    'components/knowledge/catalog.ts',
  ];

  for (const entry of [
    'app/knowledge/page.tsx',
    'components/knowledge/KnowledgeIndex.tsx',
    'components/knowledge/KnowledgeEntryView.tsx',
    'app/layout.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = knowledgeForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach 465KB published.json or catalog.ts: ${hits.join(' | ')}`,
    );
  }

  const workbenchForbidden = [
    'components/LifecycleWarRoom.tsx',
    'data/zhengda-empirical-anatomy.ts',
    'components/figures/report-workstation/AnatomyStageCard.tsx',
    'lib/silicon/example.ts',
    'lib/silicon/persona.ts',
    'lib/silicon/run.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/workspace/ProjectPortal.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = workbenchForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach heavy anatomy/war-room/silicon modules: ${hits.join(' | ')}`,
    );
  }
});

test('(l) recursive static value-import closure keeps /agent & AgentShell below 2.0MB by deferring ReportWorkspace, ReportLiveTheater, SectionRevision, OutputPanel, PaperBlocks, submission-preflight, and page-art', () => {
  const agentSub2MbForbidden = [
    'components/agent/ReportWorkspace.tsx',
    'components/agent/ReportLiveTheater.tsx',
    'components/agent/SectionRevision.tsx',
    'components/agent/OutputPanel.tsx',
    'components/editors/PaperBlocks.tsx',
    'lib/submission-preflight.ts',
    'lib/page-art.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/useLiveReportChoreography.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = agentSub2MbForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach deferred paper/drawer/preflight/page-art modules: ${hits.join(' | ')}`,
    );
  }

  // Also ensure /workspace stays free of lib/page-art.ts via page-art-schema.ts split
  const workspaceClosure = traceStaticValueClosure('app/workspace/page.tsx');
  if (workspaceClosure.parentByModule.has('lib/page-art.ts')) {
    assert.fail(
      `app/workspace/page.tsx synchronously reaches lib/page-art.ts: ${workspaceClosure.formatChainTo('lib/page-art.ts', workspaceClosure.parentByModule.get('lib/page-art.ts'))}`,
    );
  }
});

test('(m) recursive static value-import closure keeps /workspace below 1.0MB (9/10 routes sub-1MB) and /agent free of ReportCaseLibrary, DiagnosisActions, ProjectPortal, and WorkbenchShell', () => {
  const sharedDeferredPanels = [
    'components/cases/ReportCaseLibrary.tsx',
    'components/DiagnosisActions.tsx',
    'components/workspace/ProjectPortal.tsx',
  ];

  for (const entry of [
    'app/workspace/page.tsx',
    'components/EviXPlatform.tsx',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = sharedDeferredPanels
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach ReportCaseLibrary (252.9KB), DiagnosisActions, or ProjectPortal: ${hits.join(' | ')}`,
    );
  }

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/workbench/nav-context.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    if (closure.parentByModule.has('components/WorkbenchShell.tsx')) {
      assert.fail(
        `${entry} synchronously reaches components/WorkbenchShell.tsx: ${closure.formatChainTo('components/WorkbenchShell.tsx', closure.parentByModule.get('components/WorkbenchShell.tsx'))}`,
      );
    }
  }
});

test('(n) recursive static value-import closure keeps all 10 core UI routes, editor-model, and topic-lab/workspace free of report-storyboard.ts and cloud-shapes.ts', () => {
  const deferredHeavyGenerators = [
    'lib/report-storyboard.ts',
    'lib/topic-lab/cloud-shapes.ts',
  ];

  const guardedEntries = [
    'app/workspace/page.tsx',
    'components/EviXPlatform.tsx',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/editor-model.ts',
    'lib/topic-lab/workspace.ts',
    'lib/report-storyboard-schema.ts',
    'lib/topic-lab/cloud-appearance-schema.ts',
    'app/page.tsx',
    'app/login/page.tsx',
    'app/explore/page.tsx',
    'app/services/page.tsx',
    'app/projects/page.tsx',
    'app/preflight/page.tsx',
    'app/not-found.tsx',
    'app/knowledge/page.tsx',
  ];

  for (const entry of guardedEntries) {
    const closure = traceStaticValueClosure(entry);
    const hits = deferredHeavyGenerators
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach report-storyboard.ts (33.2KB) or cloud-shapes.ts (24.9KB): ${hits.join(' | ')}`,
    );
  }
});

test('(p) recursive static value-import closure keeps /explore free of CorpusObservatory and 291.6KB empirical corpus archives while retaining LandingDemo SSR', () => {
  const exploreDeferredCorpusModules = [
    'components/landing/CorpusObservatory.tsx',
    'data/zhengda-empirical-anatomy.ts',
    'data/zhengda-corpus-2015-2027.ts',
    'data/zhengda-award-archive-2015-2025.json',
  ];

  for (const entry of ['app/explore/page.tsx', 'components/landing/CorpusObservatoryLazy.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = exploreDeferredCorpusModules
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach CorpusObservatory or empirical corpus archives: ${hits.join(' | ')}`,
    );
  }

  const exploreClosure = traceStaticValueClosure('app/explore/page.tsx');
  assert.ok(
    exploreClosure.parentByModule.has('components/landing/LandingDemo.tsx'),
    'app/explore/page.tsx must retain synchronous LandingDemo import for SSR check-landing-routes parity',
  );
});

test('(q) recursive static value-import closure keeps /agent & AgentShell free of 90.8KB lib/agent/autonomous-agent.ts', () => {
  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'app/workspace/page.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    if (closure.parentByModule.has('lib/agent/autonomous-agent.ts')) {
      assert.fail(
        `${entry} synchronously reaches lib/agent/autonomous-agent.ts: ${closure.formatChainTo('lib/agent/autonomous-agent.ts', closure.parentByModule.get('lib/agent/autonomous-agent.ts'))}`,
      );
    }
  }
});

test('(r) recursive static value-import closure keeps home route (/) & LandingPage free of analysis-recipes, survey-analysis, inference, and silicon/persona runtimes', () => {
  const homeForbiddenModules = [
    'lib/analysis-recipes.ts',
    'lib/survey-analysis.ts',
    'lib/inference.ts',
    'lib/silicon/persona.ts',
  ];

  for (const entry of [
    'app/page.tsx',
    'components/landing/LandingPage.tsx',
    'lib/analysis-blocks-meta.ts',
    'lib/silicon/limits.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = homeForbiddenModules
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach heavy analysis/persona runtimes: ${hits.join(' | ')}`,
    );
  }
});

test('(s) recursive static value-import closure keeps /preflight main thread free of submission-preflight.ts, questionnaire.ts, and pako', () => {
  const preflightForbiddenLocal = [
    'lib/submission-preflight.ts',
    'lib/questionnaire.ts',
  ];

  for (const entry of [
    'app/preflight/page.tsx',
    'components/preflight/SubmissionPreflight.tsx',
    'lib/preflight-upload.ts',
    'lib/submission-preflight-schema.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const localHits = preflightForbiddenLocal
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      localHits,
      [],
      `${entry} synchronous static value-import closure must never reach submission-preflight.ts or questionnaire.ts: ${localHits.join(' | ')}`,
    );

    const archivePkgHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^(?:pako|sax)(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      archivePkgHits,
      [],
      `${entry} synchronous static value-import closure must never reach pako/sax on main thread: ${archivePkgHits.join(' | ')}`,
    );
  }
});

test('(t) /agent & AgentShell sever synchronous reachability to transcript-export, report-appendices, and paper-diff plus top-level figure-tweak value imports', () => {
  const agentDeferredActionModules = [
    'lib/agent/transcript-export.ts',
    'lib/report-appendices.ts',
    'lib/agent/paper-diff.ts',
  ];

  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = agentDeferredActionModules
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach action-only export/appendix/diff helpers: ${hits.join(' | ')}`,
    );
  }

  const agentShellTopImports = readStaticImports('components/agent/AgentShell.tsx');
  const forbiddenTop = agentShellTopImports.filter(item =>
    /(?:^|\/)(?:transcript-export|report-appendices|paper-diff|figure-tweak)(?:\.ts)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenTop,
    [],
    'AgentShell.tsx must have zero top-level static value imports of transcript-export, report-appendices, paper-diff, and figure-tweak',
  );
});

test('(u) /examples/bank-marketing & QualityExample sever synchronous reachability to EditingStudio, quality-example.json, and katex (100% 14/14 route zero-sync katex)', () => {
  const exampleForbiddenLocal = [
    'components/editors/EditingStudio.tsx',
    'data/quality-example.json',
    'components/math/Tex.tsx',
    'lib/omml.ts',
  ];

  for (const entry of [
    'app/examples/bank-marketing/page.tsx',
    'components/editors/QualityExample.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const localHits = exampleForbiddenLocal
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      localHits,
      [],
      `${entry} synchronous static value-import closure must never reach EditingStudio.tsx, quality-example.json, Tex.tsx, or omml.ts: ${localHits.join(' | ')}`,
    );

    const katexHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^katex(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      katexHits,
      [],
      `${entry} synchronous static value-import closure must never reach katex: ${katexHits.join(' | ')}`,
    );
  }
});

test('(v) /projects/[projectId] & HostedProjectLazy sever 1.8+ MB synchronous reachability to HostedProject, TopicQuestionnaireProposal, and 1.4MB regions.catalog.json', () => {
  const projectDetailForbidden = [
    'components/hosted/HostedProject.tsx',
    'components/topic-advisor/TopicQuestionnaireProposal.tsx',
    'lib/topic-advisor/regions.ts',
    'content/topic-advisor/regions.catalog.json',
  ];

  for (const entry of [
    'app/projects/[projectId]/page.tsx',
    'components/hosted/HostedProjectLazy.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = projectDetailForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach HostedProject or 1.4MB regions.catalog.json: ${hits.join(' | ')}`,
    );
  }
});

test('(w) /agent, AgentShell, and StudioCards sever synchronous reachability to StudioCardsImpl, Lobby, CursorTrail, tools-schema, and full-report-client (< 1.7 MB breakthrough)', () => {
  const agentSub1700KbForbidden = [
    'components/agent/StudioCardsImpl.tsx',
    'components/agent/Lobby.tsx',
    'components/agent/CursorTrail.tsx',
    'lib/agent/tools-schema.ts',
    'components/agent/full-report-client.ts',
    'data/corpus-reserve-summary.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/StudioCards.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = agentSub1700KbForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach deferred studio/lobby/trail/schema modules: ${hits.join(' | ')}`,
    );
  }
});

function discoverAllAppRouterPageEntries(dir = path.join(FRONTEND_ROOT, 'app'), acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      discoverAllAppRouterPageEntries(full, acc);
    } else if (entry.isFile() && entry.name === 'page.tsx') {
      acc.push(path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/'));
    }
  }
  return acc.sort();
}

test('(x) 100% of all 17/17 Next.js App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to katex, pako, Tex.tsx, and omml.ts', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(
    uiRouteEntries.length >= 17,
    `Expected >= 17 App Router UI page entries (15 page.tsx + not-found.tsx + global-error.tsx), found ${uiRouteEntries.length}`,
  );

  const forbiddenLocal = ['components/math/Tex.tsx', 'lib/omml.ts'];
  const allGuardedEntries = [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx'];

  for (const entry of allGuardedEntries) {
    const closure = traceStaticValueClosure(entry);

    const localHits = forbiddenLocal
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      localHits,
      [],
      `${entry} synchronous static value-import closure must never reach Tex.tsx or omml.ts: ${localHits.join(' | ')}`,
    );

    const pkgHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^(?:katex|pako)(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      pkgHits,
      [],
      `${entry} synchronous static value-import closure must never reach katex or pako: ${pkgHits.join(' | ')}`,
    );
  }
});

test('(y) root layout, KnowledgeProvider, and GlobalAgentDock sever synchronous reachability to KnowledgeDrawerPortal, Knowledge.module.css, agent/icons, and EvixIcons', () => {
  const rootLayoutForbidden = [
    'components/knowledge/KnowledgeDrawerPortal.tsx',
    'components/knowledge/Knowledge.module.css',
    'components/agent/icons.tsx',
    'components/icons/EvixIcons.tsx',
  ];

  for (const entry of [
    'app/layout.tsx',
    'components/knowledge/KnowledgeProvider.tsx',
    'components/agent/GlobalAgentDock.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = rootLayoutForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach KnowledgeDrawerPortal, Knowledge.module.css, or icon libraries: ${hits.join(' | ')}`,
    );
  }
});

test('(z) /workspace, EviXPlatform, and /agent sever synchronous reachability to topic-lab runtime graph and diagnosis-actions (< 900.0 KB workbench breakthrough)', () => {
  const workbenchForbidden = [
    'lib/topic-lab/workspace.ts',
    'lib/topic-lab/parse.ts',
    'lib/topic-lab/terms.ts',
    'lib/topic-lab/network.ts',
    'lib/topic-lab/papers.ts',
    'lib/diagnosis-actions.ts',
  ];

  for (const entry of [
    'app/workspace/page.tsx',
    'components/EviXPlatform.tsx',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/topic-lab/evidence-reference.ts',
    'lib/diagnosis-brief-source.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = workbenchForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach topic-lab graph or diagnosis-actions: ${hits.join(' | ')}`,
    );
  }
});

test('(aa) all 15 non-/agent App Router UI routes achieve ZERO synchronous reachability to 21.2KB components/icons/EvixIcons.tsx', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const nonAgentUiRoutes = [
    ...pageFiles.filter(entry => entry !== 'app/agent/page.tsx' && entry !== 'app/agent/workspace/page.tsx'),
    'app/not-found.tsx',
    'app/global-error.tsx',
  ];
  assert.equal(
    nonAgentUiRoutes.length,
    15,
    `Expected exactly 15 non-/agent UI route entries, found ${nonAgentUiRoutes.length}`,
  );

  for (const entry of [...nonAgentUiRoutes, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    if (closure.parentByModule.has('components/icons/EvixIcons.tsx')) {
      assert.fail(
        `${entry} synchronously reaches components/icons/EvixIcons.tsx: ${closure.formatChainTo('components/icons/EvixIcons.tsx', closure.parentByModule.get('components/icons/EvixIcons.tsx'))}`,
      );
    }
  }
});

test('(ab) root layout, KnowledgeProvider, and useKnowledgeAccount sever synchronous reachability to account-sync and api-contracts', () => {
  const accountSyncForbidden = [
    'lib/knowledge/account-sync.ts',
    'lib/knowledge/api-contracts.ts',
  ];

  for (const entry of [
    'app/layout.tsx',
    'components/knowledge/KnowledgeProvider.tsx',
    'components/knowledge/useKnowledgeAccount.ts',
    'lib/knowledge/account-empty.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = accountSyncForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach account-sync.ts or api-contracts.ts: ${hits.join(' | ')}`,
    );
  }
});

test('(ac) /agent, AgentShell, and Transcript sever synchronous reachability to 3D iso-kit, ReportWorkstation, AnatomyPrismMark, and ArtifactShelf (< 1.6 MB breakthrough)', () => {
  const agentSub1600KbForbidden = [
    'components/figures/report-workstation/vendor/iso-kit.ts',
    'components/figures/report-workstation/geometry.ts',
    'components/figures/report-workstation/ReportWorkstation.tsx',
    'components/figures/report-workstation/AnatomyPrismMark.tsx',
    'components/figures/report-workstation/ReportWorkstation.module.css',
    'components/agent/ArtifactShelf.tsx',
    'components/agent/ArtifactShelf.module.css',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/Transcript.tsx',
    'components/figures/report-workstation/ReportWorkstationLazy.tsx',
    'components/agent/ArtifactShelfButton.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = agentSub1600KbForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach 3D iso-kit/ReportWorkstation or ArtifactShelf: ${hits.join(' | ')}`,
    );
  }
});

test('(ad) 100% of all 17/17 Next.js App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to 37.7KB vendor/iso-kit.ts', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(
    uiRouteEntries.length >= 17,
    `Expected >= 17 App Router UI page entries, found ${uiRouteEntries.length}`,
  );

  const isoKitPath = 'components/figures/report-workstation/vendor/iso-kit.ts';
  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    if (closure.parentByModule.has(isoKitPath)) {
      assert.fail(
        `${entry} synchronously reaches ${isoKitPath}: ${closure.formatChainTo(isoKitPath, closure.parentByModule.get(isoKitPath))}`,
      );
    }
  }
});

test('(ae) EviXPlatform, /workspace, /agent, and AgentShell sever synchronous reachability to WorkbenchOverviewStack, EvidenceFlight, CompetitionCalendar, and ResearchPipeline', () => {
  const overviewForbidden = [
    'components/overview/WorkbenchOverviewStack.tsx',
    'components/EvidenceFlight.tsx',
    'components/EvidenceFlight.module.css',
    'components/CompetitionCalendar.tsx',
    'components/ResearchPipeline.tsx',
    'components/overview/Overview.module.css',
    'lib/evidence-flight.ts',
    'data/edition17-calendar.ts',
  ];

  for (const entry of [
    'components/EviXPlatform.tsx',
    'app/workspace/page.tsx',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = overviewForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach WorkbenchOverviewStack or overview sub-islands: ${hits.join(' | ')}`,
    );
  }
});

test('(af) /agent, AgentShell, Composer, useArtifactLibrary, studios-lite, and provenance-seal-digest sever synchronous reachability to vector-svg, provenance-seal, artifact-library, artifact-figure-ops, and figure-tweak (< 1.5 MB breakthrough)', () => {
  const agentSub1500KbForbidden = [
    'lib/vector-svg.ts',
    'lib/provenance-seal.ts',
    'lib/agent/artifact-library.ts',
    'lib/agent/artifact-figure-ops.ts',
    'lib/agent/figure-tweak.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/Composer.tsx',
    'components/agent/useArtifactLibrary.tsx',
    'lib/agent/studios-lite.ts',
    'lib/provenance-seal-digest.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const localHits = agentSub1500KbForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      localHits,
      [],
      `${entry} synchronous static value-import closure must never reach vector-svg, provenance-seal, artifact-library, artifact-figure-ops, or figure-tweak: ${localHits.join(' | ')}`,
    );

    const saxHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^(?:sax|readable-stream|string_decoder)(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      saxHits,
      [],
      `${entry} synchronous static value-import closure must never reach external sax/stream polyfills: ${saxHits.join(' | ')}`,
    );
  }

  const useArtifactImports = readStaticImports('components/agent/useArtifactLibrary.tsx');
  const forbiddenArtifactImports = useArtifactImports.filter(item =>
    /(?:^|\/)(?:report-figure|report-frame|editor-model|figure-tweak|artifact-library|artifact-figure-ops)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenArtifactImports,
    [],
    'useArtifactLibrary.tsx must defer report-figure, report-frame, editor-model, figure-tweak, artifact-library, and artifact-figure-ops via async import()',
  );

  const agentShellImports = readStaticImports('components/agent/AgentShell.tsx');
  const forbiddenShellImports = agentShellImports.filter(item =>
    /(?:^|\/)agent\/(?:studios|artifact-library)(?:\.ts)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenShellImports,
    [],
    'AgentShell.tsx must import lightweight helpers from @/lib/agent/studios-lite and ./useArtifactLibrary instead of top-level studios.ts or artifact-library.ts',
  );

  const composerImports = readStaticImports('components/agent/Composer.tsx');
  const forbiddenComposerImports = composerImports.filter(item =>
    /(?:^|\/)agent\/router(?:\.ts)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenComposerImports,
    [],
    'Composer.tsx must import matchCommands from @/lib/agent/commands instead of statically value-importing @/lib/agent/router',
  );

  const routerImports = readStaticImports('lib/agent/router.ts');
  const forbiddenRouterImports = routerImports.filter(item =>
    /(?:^|\/)provenance-seal(?:\.ts)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenRouterImports,
    [],
    'lib/agent/router.ts must import computeSealDigest from provenance-seal-digest.ts instead of provenance-seal.ts',
  );

  assert.deepEqual(
    readStaticImports('lib/provenance-seal-digest.ts'),
    [],
    'lib/provenance-seal-digest.ts must remain a pure zero-import deterministic digest leaf',
  );
});

test('(ag) 100% of all 17/17 Next.js App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to lib/vector-svg.ts and external sax XML parser (eliminating 120.6KB stream/buffer polyfills)', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(
    uiRouteEntries.length >= 17,
    `Expected >= 17 App Router UI page entries, found ${uiRouteEntries.length}`,
  );

  const vectorSvgPath = 'lib/vector-svg.ts';
  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    if (closure.parentByModule.has(vectorSvgPath)) {
      assert.fail(
        `${entry} synchronously reaches ${vectorSvgPath}: ${closure.formatChainTo(vectorSvgPath, closure.parentByModule.get(vectorSvgPath))}`,
      );
    }

    const saxHits = [...closure.externalPackages.entries()]
      .filter(([spec]) => /^(?:sax|readable-stream|string_decoder)(?:\/|$)/u.test(spec))
      .map(([spec, from]) => closure.formatChainTo(spec, from));
    assert.deepEqual(
      saxHits,
      [],
      `${entry} synchronously reaches external sax/stream package: ${saxHits.join(' | ')}`,
    );
  }
});

test('(ah) Sidebar, /agent, AgentShell, and studio-hubs-meta sever synchronous reachability to StudioPanel, Studio.module.css, and 8 studio panel islands', () => {
  const studioForbidden = [
    'components/agent/studios/StudioPanel.tsx',
    'components/agent/studios/Studio.module.css',
    'components/agent/studios/TopicStudioPanel.tsx',
    'components/agent/studios/QuestionnaireStudioPanel.tsx',
    'components/agent/studios/SiliconStudioPanel.tsx',
    'components/agent/studios/AnalysisStudioPanel.tsx',
    'components/agent/studios/ChartStudioPanel.tsx',
    'components/agent/studios/CodeStudioPanel.tsx',
    'components/agent/studios/WritingStudioPanel.tsx',
    'components/agent/studios/DefenseStudioPanel.tsx',
  ];

  for (const entry of [
    'components/agent/Sidebar.tsx',
    'components/agent/studios/studio-hubs-meta.ts',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = studioForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach StudioPanel.tsx, Studio.module.css, or studio islands: ${hits.join(' | ')}`,
    );
  }

  assert.deepEqual(
    readStaticImports('components/agent/studios/studio-hubs-meta.ts'),
    [],
    'components/agent/studios/studio-hubs-meta.ts must remain a pure zero-import metadata leaf',
  );
});

test('(ai) /agent and AgentShell sever all 4 parallel incoming edges into 57.8KB report-benchmark, advisors, illumination, report-plan, draft, draft-client, useSectionRevision, section-revision, and full-report-request (< 1,385 KB breakthrough)', () => {
  const benchmarkChainForbidden = [
    'lib/report-benchmark.ts',
    'lib/agent/advisors.ts',
    'lib/agent/illumination.ts',
    'lib/agent/report-plan.ts',
    'lib/agent/draft.ts',
    'components/agent/draft-client.ts',
    'components/agent/useSectionRevision.ts',
    'lib/agent/section-revision.ts',
    'lib/agent/full-report-request.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/draft-lite.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = benchmarkChainForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach report-benchmark, advisors, section-revision, or draft chains: ${hits.join(' | ')}`,
    );
  }

  const shellImports = readStaticImports('components/agent/AgentShell.tsx');
  const forbiddenDirectShell = shellImports.filter(item =>
    /(?:^|\/)(?:report-benchmark|advisors|illumination|report-plan|draft|draft-client|useSectionRevision|section-revision|full-report-request)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenDirectShell,
    [],
    'AgentShell.tsx must defer report-benchmark, advisors, section-revision, draft-client, and full-report-request via async import() or *-lite leaves',
  );
});

test('(aj) /agent, AgentShell, router, report-eval-lite, and draft-lite sever synchronous reachability to 51.3KB report-templates, report-placement, and provenance', () => {
  const placementTemplatesForbidden = [
    'lib/report-templates.ts',
    'lib/report-placement.ts',
    'lib/agent/provenance.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/agent/router.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/draft-lite.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = placementTemplatesForbidden
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach report-templates.ts, report-placement.ts, or provenance.ts: ${hits.join(' | ')}`,
    );
  }

  const routerImports = readStaticImports('lib/agent/router.ts');
  const forbiddenRouter = routerImports.filter(item =>
    /(?:^|\/)report-placement(?:\.ts)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenRouter,
    [],
    'lib/agent/router.ts must import METHOD_LABELS and suggestedNode from ./report-eval-lite.ts instead of ../report-placement.ts',
  );
});

test('(ak) 100% of all 17/17 Next.js App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to report-benchmark, advisors, report-templates, report-placement, and StudioPanel', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(
    uiRouteEntries.length >= 17,
    `Expected >= 17 App Router UI page entries, found ${uiRouteEntries.length}`,
  );

  const globalHeavyTargets = [
    'lib/report-benchmark.ts',
    'lib/agent/advisors.ts',
    'lib/report-templates.ts',
    'lib/report-placement.ts',
    'components/agent/studios/StudioPanel.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = globalHeavyTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously reaches deferred report/advisor/studio module: ${hits.join(' | ')}`,
    );
  }
});

test('(al) report-eval-lite and draft-lite preserve 100% deterministic behavioral parity with illumination, report-plan, provenance, report-placement, report-templates, section-revision, and frozen draft', async () => {
  const [
    evalLite,
    draftLite,
    illuminationMod,
    planMod,
    provenanceMod,
    placementMod,
    templatesMod,
    benchmarkMod,
    revisionMod,
    frozenDraftMod,
    editorModelMod,
    questionnaireMod,
    qualityMod,
  ] = await Promise.all([
    import('../lib/agent/report-eval-lite.ts'),
    import('../lib/agent/draft-lite.ts'),
    import('../lib/agent/illumination.ts'),
    import('../lib/agent/report-plan.ts'),
    import('../lib/agent/provenance.ts'),
    import('../lib/report-placement.ts'),
    import('../lib/report-templates.ts'),
    import('../lib/report-benchmark.ts'),
    import('../lib/agent/section-revision.ts'),
    import('../lib/agent/draft.ts'),
    import('../lib/editor-model.ts'),
    import('../lib/questionnaire.ts'),
    import('../lib/research-quality.ts'),
  ]);

  assert.deepEqual(evalLite.METHOD_LABELS, placementMod.METHOD_LABELS);
  assert.deepEqual([...draftLite.SYNTHESIS_NODES], [...frozenDraftMod.SYNTHESIS_NODES]);
  assert.equal(evalLite.literalText('[[图:a]] $x_1$'), templatesMod.literalText('[[图:a]] $x_1$'));
  assert.equal(evalLite.captionText('[[表:b]] $y_2$'), templatesMod.captionText('[[表:b]] $y_2$'));

  const blankReport = editorModelMod.createEditorContent();
  const design = questionnaireMod.newQuestionnaire();
  const blankView = { design, dataset: null, report: blankReport, resultPending: false };
  assert.deepEqual(evalLite.illuminateLite(blankView, null), illuminationMod.illuminate(blankView));

  const snap = await qualityMod.snapshotRecipe(
    {
      method: 'frequency',
      interpretation: '样本年龄结构分布均衡。',
      n: 120,
      total: 120,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      headers: ['组别', '频数', '占比(%)'],
      rows: [['青年组', 72, 60.0], ['中老年组', 48, 40.0]],
      metrics: [{ label: '有效样本', value: 120 }],
      warnings: [],
    },
    {
      title: '受访者年龄分组分布',
      sourceName: '测试数据集',
      sourceUrl: '',
      sourceHash: 'c'.repeat(64),
      classification: 'simulated',
    },
    'res-age-freq',
  );
  assert.equal(evalLite.suggestedNode(snap), placementMod.suggestedNode(snap));

  const authored = editorModelMod.parseEditorContent({
    ...blankReport,
    version: 2,
    title: '城市社区助餐服务调查报告',
    quality: { version: 1, results: [snap], findings: [] },
    report: blankReport.report.map((sec, idx) =>
      idx === 1
        ? {
            ...sec,
            body: '\u3010教学模拟数据，不能作为真实调查证据\u3011\n本研究围绕社区助餐可及性与满意度展开调查。\n注：样本量 n = 120。',
            blocks: [
              { id: 'blk-chart-1', kind: 'chart', text: '年龄分组分布图', evidenceId: snap.id, valueColumn: 1 },
              { id: 'blk-para-1', kind: 'paragraph', text: '青年与中老年受访者在就餐时段上呈现差异。', evidenceId: '', valueColumn: 1 },
            ],
          }
        : sec,
    ),
  });

  const authoredView = {
    design,
    dataset: { name: 'survey.csv', rows: 120, simulated: true, hash: 'c'.repeat(64), screened: true },
    report: authored,
    resultPending: false,
  };
  const lightLite = evalLite.illuminateLite(authoredView, benchmarkMod.benchmarkReport);
  const lightFull = illuminationMod.illuminate(authoredView);
  assert.deepEqual(lightLite, lightFull);

  const nodes = [evalLite.suggestedNode(snap)];
  assert.deepEqual(
    evalLite.reportPlanLite(authored, lightLite.benchmark, nodes),
    planMod.reportPlan(authored, lightFull.benchmark, nodes),
  );
  assert.deepEqual(
    evalLite.traceExhibitsLite(authored, design),
    provenanceMod.traceExhibits(authored, design),
  );
  assert.deepEqual(
    evalLite.revisionProseLite(authored.report[1]),
    revisionMod.revisionProse(authored.report[1]),
  );
  assert.equal(
    evalLite.resultPlacedLite(authored, snap, placementMod.resultPlaced),
    placementMod.resultPlaced(authored, snap),
  );

  const held = { results: [snap], findings: [], pending: false, placed: [snap.id] };
  const liteFacts = draftLite.draftFacts(held, 'sample.profile');
  const fullFacts = frozenDraftMod.draftFacts(held, 'sample.profile');
  assert.deepEqual(liteFacts, fullFacts);
  assert.equal(draftLite.sectionText(authored, 'intro.background'), frozenDraftMod.sectionText(authored, 'intro.background'));
  assert.deepEqual(draftLite.reportOutline(authored, 'abstract'), frozenDraftMod.reportOutline(authored, 'abstract'));

  const para = { text: '有效样本共 {F1} 份。', facts: ['F1'] };
  assert.deepEqual(draftLite.draftLine(para, liteFacts), frozenDraftMod.draftLine(para, fullFacts));
  assert.equal(draftLite.draftText(para, liteFacts), frozenDraftMod.draftText(para, fullFacts));
});
test('(am) /agent and AgentShell sever synchronous reachability to AgentModelConfigModal, shell-chat-executors, brain-client, AnatomyPrismMark, and AtypicaLiveTheater', () => {
  const wave35DeferredTargets = [
    'components/agent/AgentModelConfigModal.tsx',
    'lib/agent/shell-chat-executors.ts',
    'lib/agent/brain-client.ts',
    'components/figures/report-workstation/AnatomyPrismMark.tsx',
    'components/silicon/AtypicaLiveTheater.tsx',
  ];

  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave35DeferredTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach Wave 35 deferred modal/executor modules: ${hits.join(' | ')}`,
    );
  }

  const shellImports = readStaticImports('components/agent/AgentShell.tsx');
  const forbiddenDirect = shellImports.filter(item =>
    /(?:^|\/)(?:AgentModelConfigModal|shell-chat-executors|brain-client|references|tools-schema|AnatomyPrismMark|AtypicaLiveTheater)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenDirect,
    [],
    'AgentShell.tsx must lazy-load AgentModelConfigModal and shell-chat-executors instead of top-level static value imports',
  );
});

test('(an) Pillar 4A Transcript, Composer, and /agent sever synchronous reachability to TranscriptExtras, ComposerMenus, and StudioCards', () => {
  const pillar4aDeferredTargets = [
    'components/agent/TranscriptExtras.tsx',
    'components/agent/ComposerMenus.tsx',
    'components/agent/StudioCards.tsx',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/Transcript.tsx',
    'components/agent/Composer.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = pillar4aDeferredTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach TranscriptExtras, ComposerMenus, or StudioCards: ${hits.join(' | ')}`,
    );
  }

  const composerImports = readStaticImports('components/agent/Composer.tsx');
  const forbiddenComposer = composerImports.filter(item =>
    /(?:^|\/)(?:ComposerMenus|commands)(?:\.tsx?)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenComposer,
    [],
    'Composer.tsx must defer ComposerMenus and @/lib/agent/commands out of synchronous initial mount',
  );
});

test('(ao) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to shell-chat-executors, AgentModelConfigModal, TranscriptExtras, and ComposerMenus', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(uiRouteEntries.length >= 17);

  const deferredIslands = [
    'lib/agent/shell-chat-executors.ts',
    'components/agent/AgentModelConfigModal.tsx',
    'components/agent/TranscriptExtras.tsx',
    'components/agent/ComposerMenus.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = deferredIslands
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously reaches Wave 35 deferred chat/modal/popover island: ${hits.join(' | ')}`,
    );
  }
});

test('(ap) AgentShell deduplicates SHELL_TOPIC_TEMPLATES via studios-topic-seed (deferred through agent-shell-deferred) and enforces compact source budget (< 190 KB)', () => {
  const shellPath = path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx');
  const shellSrc = fs.readFileSync(shellPath, 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');

  assert.ok(
    shellBytes < 190_000,
    `AgentShell.tsx source size (${shellBytes} B) exceeded 190,000 B budget; keep heavy executors and secondary panels in lazy islands`,
  );
  assert.ok(
    !/\bSHELL_TOPIC_TEMPLATES\b|\bSHELL_REGIONS\b|\bfunction\s+decomposeShellTopic\b/u.test(shellSrc),
    'AgentShell.tsx must delegate topic decomposition to @/lib/agent/studios-topic-seed instead of duplicating SHELL_TOPIC_TEMPLATES',
  );
  const shellImports = readStaticImports('components/agent/AgentShell.tsx');
  assert.equal(
    shellImports.some(item => /(?:^|\/)(?:studios-topic-seed|studios-lite)(?:\.ts)?$/u.test(item.specifier)),
    false,
    'AgentShell.tsx must not statically value-import studios-topic-seed or studios-lite on first paint',
  );
  const deferredImports = readStaticImports('lib/agent/agent-shell-deferred.ts');
  assert.ok(
    deferredImports.some(item => /(?:^|\/)studios-topic-seed(?:\.ts)?$/u.test(item.specifier)),
    'lib/agent/agent-shell-deferred.ts must import topic seed helpers from studios-topic-seed',
  );
});

test('(aq) AgentModelConfigModal enforces lazy sub-islands, WCAG 2.1 AA dialog attributes, Escape dismissal, and explicit button types', () => {
  const modalRel = 'components/agent/AgentModelConfigModal.tsx';
  const modalImports = readStaticImports(modalRel);
  const forbiddenModalStatic = modalImports.filter(item =>
    /(?:^|\/)(?:AnatomyPrismMark|AtypicaLiveTheater)(?:\.tsx?)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenModalStatic,
    [],
    'AgentModelConfigModal.tsx must load AnatomyPrismMark and AtypicaLiveTheater via next/dynamic instead of static imports',
  );

  const modalSrc = fs.readFileSync(path.join(FRONTEND_ROOT, modalRel), 'utf8');
  const sf = ts.createSourceFile(modalRel, modalSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dialogCount = 0;
  let buttonCount = 0;
  const exportedFns = new Set();

  function walk(node) {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      exportedFns.add(node.name.text);
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop) && prop.name) {
          attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
        }
      }
      if (attrs.get('role') === '"dialog"') {
        dialogCount += 1;
        assert.equal(attrs.get('aria-modal'), '"true"', 'Every dialog in AgentModelConfigModal.tsx must set aria-modal="true"');
        assert.ok(attrs.has('aria-label'), 'Every dialog in AgentModelConfigModal.tsx must provide aria-label');
      }
      if (tag === 'button') {
        buttonCount += 1;
        assert.equal(attrs.get('type'), '"button"', 'Every <button> in AgentModelConfigModal.tsx must declare type="button"');
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);

  assert.ok(exportedFns.has('AgentModelConfigModal') && exportedFns.has('AgentSiliconTheaterModal'));
  assert.equal(dialogCount, 2, 'Expected exactly 2 accessible dialog shells in AgentModelConfigModal.tsx');
  assert.ok(buttonCount >= 8, `Expected >= 8 explicit buttons in AgentModelConfigModal.tsx, found ${buttonCount}`);
  assert.match(modalSrc, /event\.key === 'Escape'/u);
});

test('(ar) shell-chat-executors preserves deterministic questionnaire builder, guest draft gate, and studios-lite topic decomposition parity', async () => {
  const [execMod, studiosLiteMod] = await Promise.all([
    import('../lib/agent/shell-chat-executors.ts'),
    import('../lib/agent/studios-lite.ts'),
  ]);

  const gate = execMod.buildGuestDraftGateTurn('新能源汽车充电桩满意度调查', 'DeepSeek', 'deepseek-chat');
  assert.equal(gate.cards?.length, 1);
  assert.equal(gate.cards[0].kind, 'confirm');
  assert.deepEqual(gate.cards[0].confirm.action, {
    type: 'draftLocalQuestionnaire',
    brief: '新能源汽车充电桩满意度调查',
  });

  const structuredReply = [
    '```json',
    JSON.stringify({
      title: '高校图书馆自习空间使用体验调查问卷',
      objective: '评估高校自习空间供给质量与改进优先级',
      population: '全日制在校本科生与研究生',
      introduction: '您好！本调查仅用于学术统计分析，严格匿名保密。',
      questions: [
        {
          text: '您本学期是否使用过本校图书馆自习空间？',
          type: 'single',
          purpose: 'screening',
          construct: '经历甄别',
          analysis: 'routing',
          choices: ['每周使用', '偶尔使用', '从未使用'],
        },
        {
          text: '座位预约系统的响应速度与规则透明度令我满意。',
          type: 'likert',
          purpose: 'research',
          construct: '预约体验',
          analysis: 'measurement',
        },
      ],
    }),
    '```',
  ].join('\n');

  const parsedDesign = execMod.buildLocalQuestionnaireFromReply('高校图书馆自习空间', structuredReply);
  assert.equal(parsedDesign.title, '高校图书馆自习空间使用体验调查问卷');
  assert.equal(parsedDesign.questions.length, 2);
  assert.equal(parsedDesign.questions[0].purpose, 'screening');
  assert.equal(parsedDesign.questions[0].choices.length, 3);
  assert.equal(parsedDesign.questions[1].type, 'likert');
  assert.equal(parsedDesign.questions[1].min, 1);
  assert.equal(parsedDesign.questions[1].max, 5);

  const fallbackDesign = execMod.buildLocalQuestionnaireFromReply('县域非遗文创消费意愿调查', 'not-valid-json');
  assert.equal(fallbackDesign.questions.length, 5);
  assert.equal(fallbackDesign.questions[0].purpose, 'screening');
  assert.equal(fallbackDesign.questions[4].type, 'text');

  const bpElderly = studiosLiteMod.decomposeStudioTopic('杭州市社区长者食堂助餐满意度调查');
  assert.equal(bpElderly.region, '杭州');
  assert.equal(bpElderly.domainLabel, '社区养老与助餐服务');
  assert.ok(bpElderly.dimensions.length >= 3);
});
test('(as) /agent, AgentShell, chat.ts, draft-lite.ts, and router-exec.ts sever synchronous reachability to 168KB router + studios + report-tables + sampling + inference subgraph', () => {
  const wave36RouterSubgraphTargets = [
    'lib/agent/router.ts',
    'lib/agent/studios.ts',
    'lib/report-tables.ts',
    'lib/sampling-selection.ts',
    'lib/sampling-core.ts',
    'lib/inference.ts',
    'lib/agent/commands.ts',
    'lib/provenance-seal-digest.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/agent/chat.ts',
    'lib/agent/draft-lite.ts',
    'lib/agent/router-exec.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave36RouterSubgraphTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach router.ts / studios.ts subgraph: ${hits.join(' | ')}`,
    );
  }

  for (const rel of ['components/agent/AgentShell.tsx', 'lib/agent/chat.ts', 'lib/agent/draft-lite.ts']) {
    const directRouter = readStaticImports(rel).filter(item =>
      /(?:^|\/)router(?:\.ts)?$/u.test(item.specifier),
    );
    assert.deepEqual(
      directRouter,
      [],
      `${rel} must use router-exec.ts + import type + async import() instead of statically value-importing router.ts`,
    );
  }
});

test('(at) Pillar 4A generation.tsx, Glyphs.tsx, and /agent sever synchronous reachability to generation-cards and 5 questionnaire repositories (plus Glyphs decoupling from TexLazy & typography)', () => {
  const pillar4aW36Targets = [
    'components/agent/generation-cards.tsx',
    'components/hosted/questionnaire-repository.ts',
    'components/hosted/questionnaire-proposal-repository.ts',
    'lib/questionnaire-proposals.ts',
    'lib/questionnaire-persistence.ts',
    'lib/questionnaire-library.ts',
  ];

  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/generation.tsx',
    'components/agent/Glyphs.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = pillar4aW36Targets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach generation-cards or questionnaire repositories: ${hits.join(' | ')}`,
    );
  }

  const glyphsClosure = traceStaticValueClosure('components/agent/Glyphs.tsx');
  for (const deferredGlyphDep of ['components/math/TexLazy.tsx', 'lib/typography.ts']) {
    assert.equal(
      glyphsClosure.parentByModule.has(deferredGlyphDep),
      false,
      `Glyphs.tsx must not synchronously pull ${deferredGlyphDep}`,
    );
  }
});

test('(au) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to router.ts, studios.ts, generation-cards.tsx, and AgentPaperStage.tsx', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(uiRouteEntries.length >= 17);

  const forbiddenGlobalTargets = [
    'lib/agent/router.ts',
    'lib/agent/studios.ts',
    'components/agent/generation-cards.tsx',
    'components/agent/AgentPaperStage.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenGlobalTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously reaches Wave 36 deferred router/studio/paper-stage module: ${hits.join(' | ')}`,
    );
  }
});

test('(av) router-exec.ts stays an ultra-lightweight pure leaf (< 3,000 B, <= 2 imports) and preserves 100% reference & behavioral parity with router.ts', async () => {
  const execRel = 'lib/agent/router-exec.ts';
  const execSrc = fs.readFileSync(path.join(FRONTEND_ROOT, execRel), 'utf8');
  const execBytes = Buffer.byteLength(execSrc, 'utf8');
  assert.ok(
    execBytes < 3000,
    `lib/agent/router-exec.ts (${execBytes} B) must stay < 3,000 B pure leaf`,
  );

  const execImports = readStaticImports(execRel).map(i => i.specifier).sort();
  assert.deepEqual(
    execImports,
    ['../research-quality.ts', './report-eval-lite.ts'],
    'lib/agent/router-exec.ts must depend solely on ./report-eval-lite.ts and ../research-quality.ts',
  );

  const [routerExec, routerMod, qualityMod] = await Promise.all([
    import('../lib/agent/router-exec.ts'),
    import('../lib/agent/router.ts'),
    import('../lib/research-quality.ts'),
  ]);

  assert.equal(routerExec.figure, routerMod.figure);
  assert.equal(routerExec.isFrame, routerMod.isFrame);
  assert.equal(routerExec.methodName, routerMod.methodName);
  assert.equal(routerExec.standingFindings, routerMod.standingFindings);
  assert.equal(routerExec.CHART_KIND_LABEL_ZH, routerMod.CHART_KIND_LABEL_ZH);

  assert.equal(routerExec.figure(120), '120');
  assert.equal(routerExec.figure(0.123456), '0.1235');
  assert.equal(routerExec.figure(1234.5678), '1234.568');

  const snap = await qualityMod.snapshotRecipe(
    {
      method: 'frequency',
      interpretation: '性别比例均衡。',
      n: 100,
      total: 100,
      excluded: 0,
      missingRows: 0,
      invalidRows: 0,
      headers: ['类别', '频数'],
      rows: [['男', 50], ['女', 50]],
      metrics: [{ label: '有效样本', value: 100 }],
      warnings: [],
    },
    {
      title: '性别分布',
      sourceName: '样本表',
      sourceUrl: '',
      sourceHash: 'a'.repeat(64),
      classification: 'simulated',
    },
    'snap-gender',
  );
  assert.equal(routerExec.isFrame(snap), false);
  assert.equal(routerExec.isFrame({ ...snap, method: 'sampling-frame' }), true);
  assert.equal(routerExec.methodName(snap), '频数分析');
});

test('(aw) AgentPaperStage enforces next/dynamic lazy boundaries for PaperToolbar, AgentRunReview, ReportLiveTheater, and ReportPaper with accessible status fallbacks', () => {
  const paperStageRel = 'components/agent/AgentPaperStage.tsx';
  const paperStageImports = readStaticImports(paperStageRel);
  const forbiddenStatic = paperStageImports.filter(item =>
    /(?:^|\/)(?:AgentRunReview|ReportPaper|ReportLiveTheater|ReportWorkspace)(?:\.tsx?)?$/u.test(item.specifier),
  );
  assert.deepEqual(
    forbiddenStatic,
    [],
    'AgentPaperStage.tsx must load PaperToolbar, AgentRunReview, ReportLiveTheater, and ReportPaper via next/dynamic',
  );

  const src = fs.readFileSync(path.join(FRONTEND_ROOT, paperStageRel), 'utf8');
  const loadingMatches = [...src.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n;]+)/gu)];
  assert.ok(loadingMatches.length >= 3, 'AgentPaperStage.tsx must declare >= 3 accessible dynamic() loading placeholders');
  for (const [, snippet] of loadingMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  assert.match(src, /role="region"\s+aria-label="报告实时排版"/u);
});

test('(ax) /agent synchronous local source closure stays <= 85 modules and < 1,150 KB (< 1,200 KB bundle breakthrough guard)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  for (const rel of localModules) {
    totalBytes += fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
  }
  assert.ok(
    localModules.length <= 85,
    `Expected <= 85 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 1150 * 1024,
    `Expected /agent synchronous local source closure < 1,150 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
});
test('(ay) /agent and AgentShell sever synchronous reachability to EviXPlatform, rule-corpus, competition-update, ChoiceGroup, ArtifactLibraryDrawer, and ArtifactShelf (< 1,100 KB breakthrough)', () => {
  const wave37AgentDeferred = [
    'components/EviXPlatform.tsx',
    'data/rule-corpus.generated.ts',
    'data/competition-update.ts',
    'components/ChoiceGroup.tsx',
    'components/agent/ArtifactLibraryDrawer.tsx',
    'components/agent/ArtifactShelf.tsx',
  ];

  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave37AgentDeferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach EviXPlatform, rule-corpus, ChoiceGroup, or ArtifactLibraryDrawer: ${hits.join(' | ')}`,
    );
  }

  const shellImports = readStaticImports('components/agent/AgentShell.tsx');
  assert.ok(
    shellImports.some(item => item.specifier === '@/components/useWorkbenchModules'),
    'AgentShell.tsx must import useWorkbenchModules directly from @/components/useWorkbenchModules',
  );
  assert.equal(
    shellImports.some(item => /(?:^|\/)EviXPlatform(?:\.tsx)?$/u.test(item.specifier)),
    false,
    'AgentShell.tsx must not statically value-import @/components/EviXPlatform',
  );
});

test('(az) canonical-json.ts severs synchronous reachability of /workspace, EviXPlatform, /agent, AgentShell, and report-run.ts to 45.4KB questionnaire-mapping + survey-analysis + row-eligibility + routing-evidence subgraph', async () => {
  const mappingSubgraphTargets = [
    'lib/questionnaire-mapping.ts',
    'lib/survey-analysis.ts',
    'lib/row-eligibility.ts',
    'lib/routing-evidence.ts',
  ];

  for (const entry of [
    'app/workspace/page.tsx',
    'components/EviXPlatform.tsx',
    'components/useWorkbenchModules.tsx',
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'lib/agent/report-run.ts',
    'lib/canonical-json.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = mappingSubgraphTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach questionnaire-mapping / survey-analysis subgraph: ${hits.join(' | ')}`,
    );
  }

  assert.deepEqual(
    readStaticImports('lib/canonical-json.ts'),
    [],
    'lib/canonical-json.ts must remain a zero-dependency pure leaf',
  );

  const [canonicalMod, mappingMod] = await Promise.all([
    import('../lib/canonical-json.ts'),
    import('../lib/questionnaire-mapping.ts'),
  ]);
  assert.equal(canonicalMod.canonical, mappingMod.canonical);
  assert.equal(canonicalMod.hashValue, mappingMod.hashValue);
  assert.equal(canonicalMod.canonical({ b: 2, a: 1 }), '{"a":1,"b":2}');
});

test('(ba) useArtifactLibrary.tsx decouples TexLazy.tsx and preview JSX, achieving 17/17 route zero reachability to ArtifactLibraryDrawer & ArtifactShelf and 16/17 non-knowledge zero reachability to TexLazy', () => {
  assert.deepEqual(
    readStaticImports('components/agent/useArtifactLibrary.tsx').map(i => i.specifier),
    ['react'],
    'useArtifactLibrary.tsx must depend solely on react at top-level runtime',
  );

  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(uiRouteEntries.length >= 17);

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const drawerHits = ['components/agent/ArtifactLibraryDrawer.tsx', 'components/agent/ArtifactShelf.tsx']
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      drawerHits,
      [],
      `${entry} synchronously reaches ArtifactLibraryDrawer or ArtifactShelf: ${drawerHits.join(' | ')}`,
    );

    if (entry !== 'app/knowledge/page.tsx') {
      assert.equal(
        closure.parentByModule.has('components/math/TexLazy.tsx'),
        false,
        `${entry} must not synchronously pull components/math/TexLazy.tsx`,
      );
    }
  }
});

test('(bb) ArtifactLibraryDrawer defers artifact-figure-ops & paper-diff asynchronously and renders cover, text, file, and table previews cleanly', () => {
  const drawerRel = 'components/agent/ArtifactLibraryDrawer.tsx';
  const drawerImports = readStaticImports(drawerRel);
  const forbiddenDrawerStatic = drawerImports.filter(item =>
    /(?:^|\/)(?:artifact-figure-ops|paper-diff|report-figure|report-frame|figure-tweak)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenDrawerStatic,
    [],
    'ArtifactLibraryDrawer.tsx must load artifact-figure-ops and paper-diff via dynamic import()',
  );

  const drawerSrc = fs.readFileSync(path.join(FRONTEND_ROOT, drawerRel), 'utf8');
  assert.match(drawerSrc, /role="status"/u);

  const compiled = ts.transpileModule(drawerSrc, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stubs = {
    react: { useCallback: fn => fn, useEffect: () => {}, useRef: v => ({ current: v }), useState: v => [typeof v === 'function' ? v() : v, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/components/math/TexLazy': { FormulaLazy: 'FormulaLazy' },
    './ArtifactShelf': { default: 'ArtifactShelf' },
  };
  const modExports = {};
  vm.runInNewContext(compiled, {
    exports: modExports,
    require: id => {
      assert.ok(stubs[id], `Unexpected static dependency in ArtifactLibraryDrawer.tsx: ${id}`);
      return stubs[id];
    },
  });

  const coverNode = modExports.renderArtifactPreviewValue({
    type: 'cover',
    title: '城市社区助餐服务满意度调查',
    subtitle: '基于多阶段分层抽样的实证研究',
  });
  assert.equal(coverNode.type, 'section');

  const textNode = modExports.renderArtifactPreviewValue({
    type: 'text',
    section: { id: 'intro', title: '研究背景', body: '人口老龄化背景下社区助餐需求持续增长。', source: '' },
    resultHashes: {},
  });
  assert.equal(textNode.type, 'article');

  const fileNode = modExports.renderArtifactPreviewValue({
    type: 'file',
    name: 'chart.png',
    mime: 'image/png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII=',
  });
  assert.equal(fileNode.type, 'img');
});

test('(bc) Wave 37 specialty econometric, codebook, and dual-volume submission bundle modules impose 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];

  const wave37SpecialtyTargets = [
    'lib/grand-finals-insert.ts',
    'lib/specialty-models-weaver.ts',
    'lib/heterogeneity-moderation-did.ts',
    'lib/questionnaire-codebook.ts',
    'lib/competition-submission-bundle.ts',
    'components/analysis/GrandFinalsMethodsPanel.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave37SpecialtyTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously pulls Wave 37 on-demand econometric/codebook/bundle module: ${hits.join(' | ')}`,
    );
  }
});

test('(bd) useWorkbenchModules.tsx stays free of EviXPlatform shell UI and preserves reference parity with EviXPlatform re-export', () => {
  const hookClosure = traceStaticValueClosure('components/useWorkbenchModules.tsx');
  const forbiddenInHook = [
    'components/EviXPlatform.tsx',
    'components/WorkbenchShell.tsx',
    'components/cases/ReportCaseLibrary.tsx',
    'components/workspace/ProjectPortal.tsx',
    'components/diagnosis/DiagnosisActions.tsx',
    'data/rule-corpus.generated.ts',
    'data/competition-update.ts',
    'components/ChoiceGroup.tsx',
  ];
  const hits = forbiddenInHook
    .filter(target => hookClosure.parentByModule.has(target))
    .map(target => hookClosure.formatChainTo(target, hookClosure.parentByModule.get(target)));
  assert.deepEqual(
    hits,
    [],
    `components/useWorkbenchModules.tsx must never reach EviXPlatform shell UI modules: ${hits.join(' | ')}`,
  );

  const evixSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/EviXPlatform.tsx'), 'utf8');
  assert.match(evixSrc, /useWorkbenchModules/u, 'EviXPlatform.tsx must continue re-exporting useWorkbenchModules');
});

test('(be) /workspace synchronous local source closure stays <= 58 modules and < 560 KB (< 818 KB bundle breakthrough guard)', () => {
  const closure = traceStaticValueClosure('app/workspace/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  for (const rel of localModules) {
    totalBytes += fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
  }
  assert.ok(
    localModules.length <= 58,
    `Expected <= 58 synchronous local modules in /workspace closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 560 * 1024,
    `Expected /workspace synchronous local source closure < 560 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
});

test('(bf) /agent synchronous local source closure drops further to <= 76 modules and < 1,035 KB (< 1,100 KB bundle breakthrough guard)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  for (const rel of localModules) {
    totalBytes += fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
  }
  assert.ok(
    localModules.length <= 76,
    `Expected <= 76 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 1035 * 1024,
    `Expected /agent synchronous local source closure < 1,035 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
});

test('(bg) /agent and AgentShell sever synchronous reachability to studios-lite, useLiveReportChoreography, and AgentShellSecondaryPanels (< 1,024 KB Sub-1.0MB milestone)', () => {
  const wave38AgentDeferred = [
    'lib/agent/studios-lite.ts',
    'components/agent/useLiveReportChoreography.ts',
    'components/agent/AgentShellSecondaryPanels.tsx',
  ];

  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave38AgentDeferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach studios-lite, useLiveReportChoreography, or AgentShellSecondaryPanels: ${hits.join(' | ')}`,
    );
  }
});

test('(bh) studios-topic-seed.ts stays a zero-runtime-import pure leaf (< 4,200 B) and preserves inferSiliconTemplate, seedTopicBlueprint, and decomposeShellTopicAsync parity', async () => {
  const seedRel = 'lib/agent/studios-topic-seed.ts';
  const seedSrc = fs.readFileSync(path.join(FRONTEND_ROOT, seedRel), 'utf8');
  const seedBytes = Buffer.byteLength(seedSrc, 'utf8');
  assert.ok(seedBytes < 4200, `lib/agent/studios-topic-seed.ts (${seedBytes} B) must stay < 4,200 B`);
  assert.deepEqual(
    readStaticImports(seedRel),
    [],
    'lib/agent/studios-topic-seed.ts must have zero top-level runtime value imports',
  );

  const [seedMod, studiosLiteMod, qMod] = await Promise.all([
    import('../lib/agent/studios-topic-seed.ts'),
    import('../lib/agent/studios-lite.ts'),
    import('../lib/questionnaire.ts'),
  ]);

  for (const sample of [
    '城市社区老年助餐食堂满意度调查',
    '高校本科生人工智能学习工具使用机制研究',
    '县域新能源汽车充电设施配套调查',
  ]) {
    assert.equal(seedMod.inferSiliconTemplate(sample), studiosLiteMod.inferSiliconTemplate(sample));
    const asyncBp = await seedMod.decomposeShellTopicAsync(sample);
    const syncBp = studiosLiteMod.decomposeStudioTopic(sample);
    assert.deepEqual(asyncBp, syncBp);
  }

  const customQ = qMod.newQuestionnaire();
  customQ.title = '数字文旅夜游消费体验调查';
  customQ.questions = [
    {
      id: 'q-likert-1',
      text: '景区夜间导览标识清晰易懂。',
      type: 'likert',
      purpose: 'research',
      construct: '导览清晰度',
      analysis: 'measurement',
      required: true,
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不同意',
      maxLabel: '非常同意',
    },
  ];
  const seeded = seedMod.seedTopicBlueprint('', customQ);
  assert.equal(seeded.title, '数字文旅夜游消费体验调查');
  assert.equal(seeded.dimensions.length, 5);
  assert.equal(seeded.dimensions[0].code, 'Q3');
  assert.equal(seeded.dimensions[0].short, '导览清晰度');
});

test('(bi) Pillar 4A chart-palettes.ts and report-figure-schema.ts sever synchronous reachability of /workspace and /agent to 51.5KB SVG chart & typography subgraph', async () => {
  const svgSubgraphTargets = [
    'lib/report-figure.ts',
    'lib/chart-theme.ts',
    'lib/chart-registry.ts',
    'lib/typography.ts',
    'lib/quality-layouts.ts',
  ];

  for (const entry of [
    'app/workspace/page.tsx',
    'app/agent/page.tsx',
    'components/EviXPlatform.tsx',
    'components/useWorkbenchModules.tsx',
    'components/agent/AgentShell.tsx',
    'lib/editor-model.ts',
    'lib/report-frame.ts',
    'lib/result-registration.ts',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = svgSubgraphTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach 51.5KB SVG chart/typography subgraph: ${hits.join(' | ')}`,
    );
  }

  const paletteClosure = [...traceStaticValueClosure('lib/chart-palettes.ts').parentByModule.keys()].sort();
  assert.deepEqual(paletteClosure, ['lib/chart-palette-reserve.ts', 'lib/chart-palettes.ts']);

  const schemaClosure = [...traceStaticValueClosure('lib/report-figure-schema.ts').parentByModule.keys()].sort();
  assert.deepEqual(schemaClosure, [
    'lib/chart-palette-reserve.ts',
    'lib/chart-palettes.ts',
    'lib/report-figure-schema.ts',
  ]);

  const [palettesMod, themeMod, schemaMod, figureMod] = await Promise.all([
    import('../lib/chart-palettes.ts'),
    import('../lib/chart-theme.ts'),
    import('../lib/report-figure-schema.ts'),
    import('../lib/report-figure.ts'),
  ]);
  assert.equal(palettesMod.CHART_THEMES, themeMod.CHART_THEMES);
  assert.equal(palettesMod.themeColor, themeMod.themeColor);
  assert.equal(schemaMod.normalizeReportFigure, figureMod.normalizeReportFigure);
  assert.equal(schemaMod.validateReportFigure, figureMod.validateReportFigure);
});

test('(bj) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to studios-lite, useLiveReportChoreography, and AgentShellSecondaryPanels', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(uiRouteEntries.length >= 17);

  const forbiddenTargets = [
    'lib/agent/studios-lite.ts',
    'components/agent/useLiveReportChoreography.ts',
    'components/agent/AgentShellSecondaryPanels.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously reaches Wave 38 deferred agent secondary/choreo/studios-lite module: ${hits.join(' | ')}`,
    );
  }
});

test('(bk) Wave 38 specialty ordinal/LPA econometric and 100-point jury rubric scorer modules impose 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];

  const wave38SpecialtyTargets = [
    'lib/ordinal-and-latent-profile.ts',
    'lib/national-jury-rubric-scorer.ts',
    'components/agent/Advisors.tsx',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave38SpecialtyTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously pulls Wave 38 on-demand econometric or jury-rubric module: ${hits.join(' | ')}`,
    );
  }
});

test('(bl) AgentShellSecondaryPanels enforces next/dynamic boundaries for all 12 heavy sub-views, role=status fallbacks, WCAG dialog Escape handling, and explicit button types', () => {
  const rel = 'components/agent/AgentShellSecondaryPanels.tsx';
  const staticImports = readStaticImports(rel);
  const forbiddenStatic = staticImports.filter(item =>
    /(?:^|\/)(?:Lobby|AnatomyStageCard|StudioPanel|ResourceLibraryStudio|AutonomousAgentTheater|Advisors|ReportWorkspace|SectionRevision|OutputPanel|AgentModelConfigModal|AgentPaperStage)(?:\.tsx?)?$/u.test(
      item.specifier,
    ),
  );
  assert.deepEqual(
    forbiddenStatic,
    [],
    'AgentShellSecondaryPanels.tsx must load all 12 sub-views via next/dynamic instead of top-level static value imports',
  );

  const src = fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');
  const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let dynamicCount = 0;
  let statusFallbackCount = 0;
  let dialogCount = 0;
  let buttonCount = 0;

  function walk(node) {
    if (ts.isCallExpression(node) && node.expression.getText(sf) === 'dynamic') {
      dynamicCount += 1;
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop) && prop.name) {
          attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
        }
      }
      if (attrs.get('role') === '"status"') {
        statusFallbackCount += 1;
      }
      if (attrs.get('role') === '"dialog"') {
        dialogCount += 1;
        assert.equal(attrs.get('aria-modal'), '"true"');
        assert.ok(attrs.has('aria-label'));
      }
      if (tag === 'button') {
        buttonCount += 1;
        assert.equal(
          attrs.get('type'),
          '"button"',
          `Every <button> in AgentShellSecondaryPanels.tsx must declare type="button"`,
        );
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);

  assert.equal(dynamicCount, 12, `Expected 12 next/dynamic islands in AgentShellSecondaryPanels.tsx, found ${dynamicCount}`);
  assert.ok(statusFallbackCount >= 11, `Expected >= 11 role="status" loading fallbacks, found ${statusFallbackCount}`);
  assert.equal(dialogCount, 1, 'Expected accessible modules launcher dialog in AgentShellSecondaryPanels.tsx');
  assert.ok(buttonCount >= 12, `Expected >= 12 explicit buttons in AgentShellSecondaryPanels.tsx, found ${buttonCount}`);
  assert.match(src, /event\.key === 'Escape'/u);
});

test('(bm) AgentStageSecondaryView forwards live paperContent and questionnaire design into Advisors for 100-point national jury rubric evaluation', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/AgentShellSecondaryPanels.tsx'),
    'utf8',
  );
  assert.match(
    src,
    /<Advisors[\s\S]*?benchmark=\{paperBenchmark\}[\s\S]*?content=\{paperContent\}[\s\S]*?questionnaire=\{design\}/u,
    'AgentStageSecondaryView must pass benchmark, content={paperContent}, and questionnaire={design} to <Advisors />',
  );
});

test('(bn) AgentShell enforces Wave 38 ultra-compact source budget (< 186,000 B) and accessible dynamic loading status indicators', () => {
  const shellRel = 'components/agent/AgentShell.tsx';
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, shellRel), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(
    shellBytes < 186_000,
    `AgentShell.tsx (${shellBytes} B) must stay < 186,000 B after Wave 38 secondary island extraction`,
  );
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(
    statusMatches.length >= 8,
    `Expected >= 8 accessible dynamic() loading fallbacks in AgentShell.tsx, found ${statusMatches.length}`,
  );
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
});

test('(bo) /workspace synchronous local source closure drops to <= 42 modules and < 340 KB (< 800 KB bundle guard)', () => {
  const closure = traceStaticValueClosure('app/workspace/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  for (const rel of localModules) {
    totalBytes += fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
  }
  assert.ok(
    localModules.length <= 42,
    `Expected <= 42 synchronous local modules in /workspace closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 340 * 1024,
    `Expected /workspace synchronous local source closure < 340 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
});

test('(bp) /agent synchronous local source closure drops to <= 72 modules, < 910 KB total, and < 765 KB pure TS/TSX (< 1,024 KB all-17-routes sub-1MB guard)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
    }
  }
  assert.ok(
    localModules.length <= 72,
    `Expected <= 72 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 910 * 1024,
    `Expected /agent synchronous local source closure < 910 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    tsBytes < 765 * 1024,
    `Expected /agent synchronous pure TS/TSX closure < 765 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('(bq) /agent and AgentShell sever synchronous reachability to Sidebar, studio-hubs-meta, ResearchRouteBar, ResearchRouteBar.module.css, and AgentPaperStage (< 995 KB three-digit era)', () => {
  const wave39Deferred = [
    'components/agent/Sidebar.tsx',
    'components/agent/studios/studio-hubs-meta.ts',
    'components/agent/ResearchRouteBar.tsx',
    'components/agent/ResearchRouteBar.module.css',
    'components/agent/AgentPaperStage.tsx',
    'lib/report-appendices.ts',
  ];

  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave39Deferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronous static value-import closure must never reach Sidebar, studio-hubs-meta, ResearchRouteBar, or AgentPaperStage: ${hits.join(' | ')}`,
    );
  }
});

test('(br) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to Sidebar, ResearchRouteBar, and studio-hubs-meta', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];
  assert.ok(uiRouteEntries.length >= 17);

  const forbiddenTargets = [
    'components/agent/Sidebar.tsx',
    'components/agent/ResearchRouteBar.tsx',
    'components/agent/studios/studio-hubs-meta.ts',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously reaches Sidebar, ResearchRouteBar, or studio-hubs-meta: ${hits.join(' | ')}`,
    );
  }
});

test('(bs) Wave 39 psychometric CR/AVE/HTMT, spatial Moran/LISA, and executive policy brief engines impose 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];

  const wave39DomainTargets = [
    'lib/psychometric-and-spatial-weaver.ts',
    'lib/executive-policy-brief.ts',
  ];

  for (const entry of [...uiRouteEntries, 'app/layout.tsx', 'app/error.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave39DomainTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} synchronously pulls Wave 39 on-demand psychometric/spatial or policy-brief module: ${hits.join(' | ')}`,
    );
  }
});

test('(bt) Pillar 4A KnowledgeProvider and useArtifactLibrary keep zero synchronous reachability to lazy KnowledgeSyncRuntime and artifact-library-ops across all 17/17 UI routes', () => {
  const pageFiles = discoverAllAppRouterPageEntries();
  const uiRouteEntries = [...pageFiles, 'app/not-found.tsx', 'app/global-error.tsx'];

  const lazyOpsTargets = [
    'components/knowledge/KnowledgeSyncRuntime.tsx',
    'lib/agent/artifact-library-ops.ts',
  ];

  for (const entry of [
    ...uiRouteEntries,
    'app/layout.tsx',
    'app/error.tsx',
    'components/knowledge/KnowledgeProvider.tsx',
    'components/agent/useArtifactLibrary.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = lazyOpsTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must load KnowledgeSyncRuntime and artifact-library-ops asynchronously: ${hits.join(' | ')}`,
    );
  }
});

test('(bu) AgentPaperStageMount in AgentShellSecondaryPanels encapsulates report-appendices, canAcceptReportCandidate, and mergeReportCandidate out of AgentShell', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.equal(
    /\bloadReportAppendices\b|\bcanAcceptReportCandidate\b|\bmergeReportCandidate\b/u.test(shellSrc),
    false,
    'AgentShell.tsx must delegate report-appendices and candidate merge/acceptance logic to AgentPaperStageMount',
  );
  const secondarySrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/AgentShellSecondaryPanels.tsx'),
    'utf8',
  );
  assert.match(secondarySrc, /export function AgentPaperStageMount\b/u);
  assert.match(secondarySrc, /\bcanAcceptReportCandidate\b/u);
  assert.match(secondarySrc, /\bmergeReportCandidate\b/u);
  assert.match(secondarySrc, /\bloadReportAppendices\b/u);
});

test('(bv) LiveChoreographyBridge and LazySectionRevisionBridge enforce primitive signature guards and never place raw choreo/rev objects in layout-effect dependency arrays', () => {
  const secondarySrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/AgentShellSecondaryPanels.tsx'),
    'utf8',
  );
  assert.match(secondarySrc, /export function computeChoreoStateSignature\b/u);
  assert.match(secondarySrc, /export function computeRevisionStateSignature\b/u);
  assert.match(secondarySrc, /export const IDLE_CHOREO_SIGNATURE\b/u);
  assert.match(secondarySrc, /export const IDLE_REVISION_SIGNATURE\b/u);
  assert.equal(
    /\[\s*choreo\s*,\s*onSync\s*\]/u.test(secondarySrc),
    false,
    'LiveChoreographyBridge must never place raw choreo object literal in useLayoutEffect deps',
  );
  assert.equal(
    /\[\s*onSync\s*,\s*rev\b/u.test(secondarySrc),
    false,
    'LazySectionRevisionBridge must never place raw rev object literal in useLayoutEffect deps',
  );
});

test('(bw) AgentShell enforces tightened Wave 39 source budget (< 180,000 B) and >= 10 accessible dynamic loading status indicators', () => {
  const shellRel = 'components/agent/AgentShell.tsx';
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, shellRel), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(
    shellBytes < 180_000,
    `AgentShell.tsx (${shellBytes} B) must stay < 180,000 B in Wave 39`,
  );
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(
    statusMatches.length >= 10,
    `Expected >= 10 accessible dynamic() loading fallbacks in AgentShell.tsx, found ${statusMatches.length}`,
  );
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
});

test('(bx) /agent synchronous local source closure drops further to <= 67 modules, < 870 KB total, and < 720 KB pure TS/TSX (< 995 KB all-17-routes sub-1000KB three-digit milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
    }
  }
  assert.ok(
    localModules.length <= 67,
    `Expected <= 67 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 870 * 1024,
    `Expected /agent synchronous local source closure < 870 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    tsBytes < 720 * 1024,
    `Expected /agent synchronous pure TS/TSX closure < 720 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

// ============================================================================
// Wave 40 (Phase 59 · Section 107 · Sub-975KB All-Routes & 10,000+ Tests)
// ============================================================================

test('(by) /agent and AgentShell sever synchronous reachability to Transcript, Transcript.module.css, ReportWorkstationLazy, and Glyphs', () => {
  const forbiddenTargets = [
    'components/agent/Transcript.tsx',
    'components/agent/Transcript.module.css',
    'components/figures/report-workstation/ReportWorkstationLazy.tsx',
    'components/agent/Glyphs.tsx',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must lazy-load Transcript and inline 4-cell LightBar without synchronous Glyphs reachability: ${hits.join(' | ')}`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /const Transcript = dynamic\(\(\) => import\('\.\/Transcript'\)/u);
});

test('(bz) /agent and AgentShell sever synchronous reachability to draft-lite, chat-client, studios-topic-seed, dock, and integration-safety', () => {
  const deferredLeaves = [
    'lib/agent/draft-lite.ts',
    'components/agent/chat-client.ts',
    'lib/agent/studios-topic-seed.ts',
    'lib/agent/dock.ts',
    'lib/agent/integration-safety.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = deferredLeaves
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer draft-lite, chat-client, studios-topic-seed, dock, and integration-safety via async import(): ${hits.join(' | ')}`,
    );
  }
});

test('(ca) AgentShellDeferredModals encapsulates secondary overlays, menus, and quick-start chrome behind next/dynamic with explicit button types and role="status" loading hygiene', () => {
  const modalsRel = 'components/agent/AgentShellDeferredModals.tsx';
  const modalsPath = path.join(FRONTEND_ROOT, modalsRel);
  assert.ok(fs.existsSync(modalsPath), 'AgentShellDeferredModals.tsx must exist');
  const modalsSrc = fs.readFileSync(modalsPath, 'utf8');
  for (const exportedName of [
    'AgentModelConfigModalMount',
    'AgentTopMoreMenuBody',
    'AgentResearchDrawerChrome',
    'AgentCanvasReturnBar',
    'AgentOverlayMiniBar',
    'AgentCopilotHeader',
  ]) {
    assert.match(modalsSrc, new RegExp(`export function ${exportedName}\\b`, 'u'));
  }
  assert.match(modalsSrc, /loading\s*:\s*\(\)\s*=>\s*<p role="status">/u);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(modalsSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(modalsSrc), false);
  const sf = ts.createSourceFile(modalsRel, modalsSrc, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let buttonCount = 0;
  function walk(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(sf) === 'button') {
      buttonCount += 1;
      const typeAttr = node.attributes.properties.find(p => p.name?.getText(sf) === 'type');
      assert.equal(typeAttr?.initializer?.text, 'button', 'Every <button> in AgentShellDeferredModals must specify type="button"');
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  assert.ok(buttonCount >= 8, `Expected >= 8 buttons in AgentShellDeferredModals, found ${buttonCount}`);
});

test('(cb) agent-shell-deferred.ts stays isolated from /agent and /workspace synchronous closures while preserving deterministic helper contracts', async () => {
  for (const entry of ['app/agent/page.tsx', 'app/workspace/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('lib/agent/agent-shell-deferred.ts'),
      false,
      `${entry} must never synchronously value-import lib/agent/agent-shell-deferred.ts`,
    );
  }
  const deferredMod = await import('../lib/agent/agent-shell-deferred.ts');
  assert.equal(deferredMod.AGENT_HANDOFF_STORAGE_KEY, 'evix.agent.handoff.v1');
  const gateTurn = deferredMod.buildGuestDraftGateTurn('校园低碳消费行为调查', 'DeepSeek', 'deepseek-chat');
  assert.equal(gateTurn.cards?.[0]?.kind, 'confirm');
  assert.equal(gateTurn.cards?.[0]?.confirm.action.type, 'draftLocalQuestionnaire');
  assert.equal(deferredMod.resolveSectionInsertNodeId('研究背景'), 'intro.background');
});

test('(cc) /workspace and EviXPlatform sever synchronous reachability to questionnaire.ts, report-run.ts, report-draft-versions.ts, ChoiceGroup.tsx, and canonical-json.ts (< 772 KB milestone)', () => {
  const workspaceDeferred = [
    'lib/questionnaire.ts',
    'lib/agent/report-run.ts',
    'lib/agent/report-draft-versions.ts',
    'components/ChoiceGroup.tsx',
    'components/ChoiceGroup.module.css',
    'lib/canonical-json.ts',
  ];
  for (const entry of ['app/workspace/page.tsx', 'components/EviXPlatform.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = workspaceDeferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer questionnaire, report-run, report-draft-versions, ChoiceGroup, and canonical-json out of cold-load synchronous closure: ${hits.join(' | ')}`,
    );
  }
  const wsClosure = traceStaticValueClosure('app/workspace/page.tsx');
  const wsLocal = [...wsClosure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  assert.ok(wsLocal.length <= 32, `Expected <= 32 synchronous local modules in /workspace, found ${wsLocal.length}`);
});

test('(cd) report-draft.ts defers report-draft-versions.ts via async import() while preserving zero synchronous reachability on /agent and /workspace', () => {
  const draftImports = readStaticImports('lib/agent/report-draft.ts');
  assert.equal(
    draftImports.some(item => /(?:^|\/)report-draft-versions(?:\.ts)?$/u.test(item.specifier)),
    false,
    'lib/agent/report-draft.ts must not statically value-import report-draft-versions.ts',
  );
  const draftSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/report-draft.ts'), 'utf8');
  assert.match(draftSrc, /import\('\.\/report-draft-versions\.ts'\)/u);
});

test('(ce) Wave 40 Grand-Finals specialty engines (robustness-and-sensitivity-weaver and defense-rehearsal-simulator) maintain zero synchronous reachability from /agent and /workspace', () => {
  const wave40Specialty = [
    'lib/robustness-and-sensitivity-weaver.ts',
    'lib/defense-rehearsal-simulator.ts',
  ];
  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/EviXPlatform.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave40Specialty
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must load Wave 40 robustness and defense-rehearsal engines strictly on demand: ${hits.join(' | ')}`,
    );
  }
});

test('(cf) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to Wave 40 deferred shell, draft-version, robustness, and rehearsal modules', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  assert.ok(entries.length >= 19, `Expected >= 19 App Router UI entries, found ${entries.length}`);
  const wave40Deferred = [
    'components/agent/AgentShellDeferredModals.tsx',
    'lib/agent/agent-shell-deferred.ts',
    'components/agent/Transcript.tsx',
    'lib/agent/draft-lite.ts',
    'lib/agent/report-draft-versions.ts',
    'lib/robustness-and-sensitivity-weaver.ts',
    'lib/defense-rehearsal-simulator.ts',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave40Deferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must have zero synchronous reachability to Wave 40 deferred modules: ${hits.join(' | ')}`,
    );
  }
});

test('(cg) AgentShell enforces tightened Wave 40 source budget (< 174,500 B), >= 12 accessible dynamic loading status indicators, and intact Transcript/ResearchWorkspace/Composer AST bindings', () => {
  const shellRel = 'components/agent/AgentShell.tsx';
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, shellRel), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(
    shellBytes < 174_500,
    `AgentShell.tsx (${shellBytes} B) must stay < 174,500 B in Wave 40`,
  );
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(
    statusMatches.length >= 12,
    `Expected >= 12 accessible dynamic() loading fallbacks in AgentShell.tsx, found ${statusMatches.length}`,
  );
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  assert.match(shellSrc, /<Transcript\b[\s\S]{1,350}workInPaper=/u);
  assert.match(shellSrc, /<ResearchWorkspace\b[\s\S]{1,120}key=/u);
  assert.match(shellSrc, /<Composer\b/u);
});

test('(ch) /agent synchronous local source closure drops further to <= 58 modules, < 800 KB total, and < 650 KB pure TS/TSX (< 970 KB sub-975KB all-17-routes milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
    }
  }
  assert.ok(
    localModules.length <= 58,
    `Expected <= 58 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 800 * 1024,
    `Expected /agent synchronous local source closure < 800 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    tsBytes < 650 * 1024,
    `Expected /agent synchronous pure TS/TSX closure < 650 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

// ============================================================================
// Wave 41 (Phase 60 · Section 108 · Sub-955KB /agent & 11,000+ Tests Milestone)
// ============================================================================

test('(ci) /agent and AgentShell sever synchronous reachability to generation.tsx (18.9 KB) via LazyGenerationBridge and LazyGenerationProviderScope', () => {
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('components/agent/generation.tsx'),
      false,
      `${entry} must defer components/agent/generation.tsx via LazyGenerationBridge: ${
        closure.parentByModule.has('components/agent/generation.tsx')
          ? closure.formatChainTo('components/agent/generation.tsx', closure.parentByModule.get('components/agent/generation.tsx'))
          : ''
      }`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /const LazyGenerationBridge = dynamic\(/u);
  assert.match(shellSrc, /const LazyGenerationProviderScope = dynamic\(/u);
});

test('(cj) /agent and AgentShell sever synchronous reachability to useArtifactLibrary.tsx (26.3 KB) and ArtifactLibraryDrawer.tsx via LazyArtifactLibraryBridge', () => {
  const forbiddenArtifactTargets = [
    'components/agent/useArtifactLibrary.tsx',
    'components/agent/ArtifactLibraryDrawer.tsx',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenArtifactTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer useArtifactLibrary.tsx and ArtifactLibraryDrawer.tsx via LazyArtifactLibraryBridge: ${hits.join(' | ')}`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /const LazyArtifactLibraryBridge = dynamic\(/u);
});

test('(ck) Composer.tsx severs synchronous reachability to ComposerDeferredControls, ComposerMenus, and commands (< 11,500 B compact source)', () => {
  const composerRel = 'components/agent/Composer.tsx';
  const composerSrc = fs.readFileSync(path.join(FRONTEND_ROOT, composerRel), 'utf8');
  const composerBytes = Buffer.byteLength(composerSrc, 'utf8');
  assert.ok(
    composerBytes < 11_500,
    `Composer.tsx (${composerBytes} B) must stay < 11,500 B in Wave 41`,
  );

  const closure = traceStaticValueClosure(composerRel);
  for (const deferred of [
    'components/agent/ComposerDeferredControls.tsx',
    'components/agent/ComposerMenus.tsx',
    'lib/agent/commands.ts',
  ]) {
    assert.equal(
      closure.parentByModule.has(deferred),
      false,
      `Composer.tsx must load ${deferred} asynchronously on interaction`,
    );
  }

  const staticImports = readStaticImports(composerRel);
  const reactImport = staticImports.find(item => item.specifier === 'react');
  assert.ok(reactImport, 'Composer.tsx must import hooks from react');
  assert.equal(
    /\buseMemo\b|\buseCallback\b/u.test(composerSrc),
    false,
    'Composer.tsx must use only core hooks compatible with artifact-composer harness',
  );
});

test('(cl) ComposerDeferredControls.tsx encapsulates deferred Composer overlays, LazyGenerationBridge, and LazyArtifactLibraryBridge with role="status" loading and strict prose hygiene', () => {
  const controlsRel = 'components/agent/ComposerDeferredControls.tsx';
  const controlsPath = path.join(FRONTEND_ROOT, controlsRel);
  assert.ok(fs.existsSync(controlsPath), 'ComposerDeferredControls.tsx must exist');
  const controlsSrc = fs.readFileSync(controlsPath, 'utf8');

  for (const exportedName of [
    'preloadComposerMenus',
    'peekComposerMenus',
    'matchSlashCommandsIfLoaded',
    'completeSlashCommand',
    'handleComposerDeferredKeyDown',
    'ComposerTopOverlays',
    'ComposerAttachMenuMount',
    'ComposerModelMenuMount',
    'buildFallbackGenerationStartTurn',
    'extractGenerationSnapshot',
    'computeGenerationStateSignature',
    'LazyGenerationBridge',
    'LazyGenerationProviderScope',
    'LazyArtifactLibraryBridge',
  ]) {
    assert.match(controlsSrc, new RegExp(`export function ${exportedName}\\b`, 'u'));
  }
  assert.match(controlsSrc, /loading\s*:\s*\(\)\s*=>\s*<p role="status">/u);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(controlsSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(controlsSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(controlsSrc), false);
});

test('(cm) AgentShell.tsx has zero runtime value imports of @evix/shared so project/service validators stay out of /agent cold-load bundle', () => {
  const shellImports = readStaticImports('components/agent/AgentShell.tsx');
  assert.equal(
    shellImports.some(item => item.specifier === '@evix/shared'),
    false,
    'AgentShell.tsx must only use `import type` from @evix/shared so runtime collection parsers are deferred to LazyGenerationBridge',
  );
});

test('(cn) LazyGenerationBridge and LazyArtifactLibraryBridge enforce primitive signature/count guards and never place raw hook objects in layout-effect dependency arrays', () => {
  const controlsSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/ComposerDeferredControls.tsx'),
    'utf8',
  );
  assert.match(controlsSrc, /export const IDLE_GENERATION_SIGNATURE\b/u);
  assert.match(controlsSrc, /if\s*\(\s*lastSigRef\.current\s*===\s*nextSig\s*\)\s*return/u);
  assert.match(controlsSrc, /if\s*\(\s*lastCountRef\.current\s*!==\s*artifacts\.count\s*\)/u);
  assert.equal(
    /\[\s*gen\b/u.test(controlsSrc),
    false,
    'LazyGenerationBridge must never place raw gen object in useLayoutEffect deps',
  );
  assert.equal(
    /\[\s*artifacts\b/u.test(controlsSrc),
    false,
    'LazyArtifactLibraryBridge must never place raw artifacts object in useLayoutEffect deps',
  );
});

test('(co) Wave 41 Grand-Finals specialty & compliance engines (raking-and-doubly-robust-weaver and blind-and-ai-compliance-ledger) maintain zero synchronous reachability from /agent, /workspace, and /preflight', () => {
  const wave41Specialty = [
    'lib/raking-and-doubly-robust-weaver.ts',
    'lib/blind-and-ai-compliance-ledger.ts',
  ];
  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'app/preflight/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/EviXPlatform.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave41Specialty
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must load Wave 41 raking/AIPW and compliance-ledger engines strictly on demand: ${hits.join(' | ')}`,
    );
  }
});

test('(cp) /workspace and /agent maintain zero synchronous reachability to editor-model-legacy.ts and result-registration.ts while /workspace also severs editor-model.ts and report-draft.ts', () => {
  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/EviXPlatform.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    for (const sharedDeferred of ['lib/editor-model-legacy.ts', 'lib/result-registration.ts']) {
      assert.equal(
        closure.parentByModule.has(sharedDeferred),
        false,
        `${entry} must defer ${sharedDeferred} out of cold-load synchronous closure`,
      );
    }
  }

  const wsClosure = traceStaticValueClosure('app/workspace/page.tsx');
  for (const wsDeferred of [
    'lib/editor-model.ts',
    'lib/agent/report-draft.ts',
    'lib/research-quality.ts',
    'lib/references.ts',
  ]) {
    assert.equal(
      wsClosure.parentByModule.has(wsDeferred),
      false,
      `/workspace must defer ${wsDeferred} out of cold-load synchronous closure`,
    );
  }
});

test('(cq) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to Wave 41 deferred Composer, generation, artifact-library, raking, and compliance modules', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  assert.ok(entries.length >= 19, `Expected >= 19 App Router UI entries, found ${entries.length}`);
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
    const closure = traceStaticValueClosure(entry);
    const hits = wave41Deferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must have zero synchronous reachability to Wave 41 deferred modules: ${hits.join(' | ')}`,
    );
  }
});

test('(cr) AgentShell enforces tightened Wave 41 source budget (< 173,500 B), >= 13 accessible dynamic loading status indicators, and intact Transcript/ResearchWorkspace/Composer AST bindings', () => {
  const shellRel = 'components/agent/AgentShell.tsx';
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, shellRel), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(
    shellBytes < 173_500,
    `AgentShell.tsx (${shellBytes} B) must stay < 173,500 B in Wave 41`,
  );
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(
    statusMatches.length >= 13,
    `Expected >= 13 accessible dynamic() loading fallbacks in AgentShell.tsx, found ${statusMatches.length}`,
  );
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  assert.match(shellSrc, /<Transcript\b[\s\S]{1,350}workInPaper=/u);
  assert.match(shellSrc, /<ResearchWorkspace\b[\s\S]{1,120}key=/u);
  assert.match(shellSrc, /<Composer\b/u);
});

test('(cs) /workspace synchronous local source closure drops further to <= 20 modules and < 150 KB pure TS/TSX (< 748 KB sub-752KB milestone)', () => {
  const wsClosure = traceStaticValueClosure('app/workspace/page.tsx');
  const localModules = [...wsClosure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const tsBytes = localModules
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(
    localModules.length <= 20,
    `Expected <= 20 synchronous local modules in /workspace closure, found ${localModules.length}`,
  );
  assert.ok(
    tsBytes < 150 * 1024,
    `Expected /workspace synchronous pure TS/TSX closure < 150 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('(ct) /agent synchronous local source closure drops further to <= 54 modules, < 750 KB total, and < 595 KB pure TS/TSX (< 955 KB sub-960KB all-17-routes milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  let tsCount = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
      tsCount += 1;
    }
  }
  assert.ok(
    localModules.length <= 54,
    `Expected <= 54 synchronous local modules in /agent closure, found ${localModules.length}`,
  );
  assert.ok(
    tsCount <= 52,
    `Expected <= 52 synchronous TS/TSX modules in /agent closure, found ${tsCount}`,
  );
  assert.ok(
    totalBytes < 750 * 1024,
    `Expected /agent synchronous local source closure < 750 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    tsBytes < 595 * 1024,
    `Expected /agent synchronous pure TS/TSX closure < 595 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

// ============================================================================
// Wave 42 (Phase 61 · Section 109 · Sub-942KB /agent, Sub-700KB /agent/workspace & 12,000+ Tests)
// ============================================================================

test('(cu) /agent, AgentShell, and Composer sever synchronous reachability to 21.7KB EvixIcons.tsx and agent/icons.tsx via inline decorative stroke SVGs', () => {
  const iconTargets = [
    'components/icons/EvixIcons.tsx',
    'components/agent/icons.tsx',
  ];
  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/agent/Composer.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = iconTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must inline minimal chrome glyphs and defer 32-icon EvixIcons.tsx out of cold-load bundle: ${hits.join(' | ')}`,
    );
  }
});

test('(cv) 100% of all 17/17 App Router UI page entries (including /agent, layout, and error.tsx) achieve ZERO synchronous reachability to 21.7KB EvixIcons.tsx and agent/icons.tsx', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  assert.ok(entries.length >= 19);
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    for (const target of ['components/icons/EvixIcons.tsx', 'components/agent/icons.tsx']) {
      assert.equal(
        closure.parentByModule.has(target),
        false,
        `${entry} must have zero synchronous reachability to ${target}: ${
          closure.parentByModule.has(target)
            ? closure.formatChainTo(target, closure.parentByModule.get(target))
            : ''
        }`,
      );
    }
  }
});

test('(cw) /agent and AgentShell sever synchronous reachability to useEvixMotion, useWorkspaceMotion, and 13.0KB workspace-motion via LazyShellMotionBridge', () => {
  const motionSubgraph = [
    'components/agent/useEvixMotion.ts',
    'components/motion/useWorkspaceMotion.ts',
    'lib/workspace-motion.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = motionSubgraph
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer FLIP pill motion and illumination pulse via LazyShellMotionBridge: ${hits.join(' | ')}`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /const LazyShellMotionBridge = dynamic\(/u);
});

test('(cx) /agent and AgentShell sever synchronous reachability to report-run.ts, canonical-json.ts, and ArtifactShelfButton.tsx', () => {
  const targets = [
    'lib/agent/report-run.ts',
    'lib/canonical-json.ts',
    'components/agent/ArtifactShelfButton.tsx',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = targets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer report-run, canonical-json, and ShelfLauncherBtn out of cold-load closure: ${hits.join(' | ')}`,
    );
  }
});

test('(cy) /agent and useWorkbenchModules sever synchronous reachability to report-draft.ts and RuleWorkbenchPanel.tsx', () => {
  for (const entry of [
    'app/agent/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/useWorkbenchModules.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    for (const target of ['lib/agent/report-draft.ts', 'components/workbench/RuleWorkbenchPanel.tsx']) {
      assert.equal(
        closure.parentByModule.has(target),
        false,
        `${entry} must load ${target} asynchronously on demand`,
      );
    }
  }
});

test('(cz) /agent/workspace severs 247.2KB session/questionnaire/analysis runtime via AgentWorkspaceLazy (<= 4 local modules, < 2 KB closure -> < 700 KB milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/workspace/page.tsx');
  const forbidden = [
    'components/agent/AgentWorkspace.tsx',
    'components/agent/MirrorRoom.tsx',
    'lib/agent-workspace.ts',
    'components/hosted/questionnaire-repository.ts',
    'lib/questionnaire.ts',
    'lib/survey-analysis.ts',
  ];
  for (const target of forbidden) {
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `app/agent/workspace/page.tsx must defer ${target} behind AgentWorkspaceLazy`,
    );
  }
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const totalBytes = localModules.reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  assert.ok(localModules.length <= 4, `Expected <= 4 local modules in /agent/workspace, found ${localModules.length}`);
  assert.ok(totalBytes < 2048, `Expected < 2048 B local closure in /agent/workspace, found ${totalBytes} B`);
});

test('(da) /workspace and EviXPlatform sever synchronous reachability to RuleWorkbenchPanel, research-navigation, rooms, and research-stages (<= 15 modules, < 115 KB TS/TSX)', () => {
  const wsForbidden = [
    'components/workbench/RuleWorkbenchPanel.tsx',
    'lib/agent/research-navigation.ts',
    'lib/agent/rooms.ts',
    'lib/agent/research-stages.ts',
  ];
  for (const entry of ['app/workspace/page.tsx', 'components/EviXPlatform.tsx']) {
    const closure = traceStaticValueClosure(entry);
    for (const target of wsForbidden) {
      assert.equal(
        closure.parentByModule.has(target),
        false,
        `${entry} must defer ${target} out of /workspace synchronous bundle`,
      );
    }
  }
  const wsClosure = traceStaticValueClosure('app/workspace/page.tsx');
  const localModules = [...wsClosure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const tsBytes = localModules
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(localModules.length <= 15, `Expected <= 15 synchronous local modules in /workspace, found ${localModules.length}`);
  assert.ok(tsBytes < 115 * 1024, `Expected /workspace pure TS/TSX closure < 115 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

test('(db) Wave 42 FDR & mixed-methods triangulation engine (fdr-and-triangulation-weaver) and precision brief/rehearsal engines maintain zero synchronous reachability from /agent, /workspace, /agent/workspace, and /preflight', () => {
  const wave42Engines = [
    'lib/fdr-and-triangulation-weaver.ts',
    'lib/executive-policy-brief.ts',
    'lib/defense-rehearsal-simulator.ts',
  ];
  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'app/agent/workspace/page.tsx',
    'app/preflight/page.tsx',
    'components/agent/AgentShell.tsx',
    'components/EviXPlatform.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave42Engines
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must load Wave 42 FDR/triangulation and brief/rehearsal engines strictly on demand: ${hits.join(' | ')}`,
    );
  }
});

test('(dc) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to Wave 42 deferred modules', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  const wave42Deferred = [
    'lib/fdr-and-triangulation-weaver.ts',
    'components/workbench/RuleWorkbenchPanel.tsx',
    'components/agent/AgentWorkspace.tsx',
    'components/agent/MirrorRoom.tsx',
    'lib/agent/report-run.ts',
    'lib/agent/report-draft.ts',
    'components/agent/useEvixMotion.ts',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave42Deferred
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must have zero synchronous reachability to Wave 42 deferred modules: ${hits.join(' | ')}`,
    );
  }
});

test('(dd) AgentShell inline ShellGlyph and Composer inline glyph SVGs enforce focusable="false", aria-hidden="true", zero bare #RRGGBB, and zero forbidden brackets', () => {
  for (const rel of ['components/agent/AgentShell.tsx', 'components/agent/Composer.tsx']) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');
    assert.match(src, /<svg[^>]*focusable="false"[^>]*aria-hidden="true"/u);
    assert.equal(/#[0-9a-fA-F]{6}\b/u.test(src), false, `${rel} must contain zero bare #RRGGBB literals`);
    assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(src), false, `${rel} must contain zero forbidden brackets`);
  }
});

test('(de) ComposerDeferredControls.tsx exports LazyShellMotionBridge, computeStageDirection, dispatchStudioInsertAction, beginShellPanelResizeDrag, and ShelfLauncherBtn with pure prose hygiene', () => {
  const controlsSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/ComposerDeferredControls.tsx'),
    'utf8',
  );
  for (const fnName of [
    'computeStageDirection',
    'LazyShellMotionBridge',
    'dispatchStudioInsertAction',
    'beginShellPanelResizeDrag',
    'ShelfLauncherBtn',
  ]) {
    assert.match(controlsSrc, new RegExp(`export function ${fnName}\\b`, 'u'));
  }
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(controlsSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(controlsSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(controlsSrc), false);
});

test('(df) AgentWorkspaceLazy.tsx enforces ssr: false dynamic boundary with accessible role="status" loading landmark while page.tsx preserves static metadata', () => {
  const lazySrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/agent/AgentWorkspaceLazy.tsx'),
    'utf8',
  );
  assert.match(lazySrc, /ssr\s*:\s*false/u);
  assert.match(lazySrc, /role="status"/u);
  const pageSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app/agent/workspace/page.tsx'),
    'utf8',
  );
  assert.equal(/['"]use client['"]/u.test(pageSrc), false);
  assert.match(pageSrc, /export const metadata\b/u);
});

test('(dg) AgentShell enforces Wave 42 source budget (< 173,000 B), >= 14 accessible dynamic loading status indicators, and intact Transcript/ResearchWorkspace/Composer AST bindings', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(shellBytes < 173_000, `AgentShell.tsx (${shellBytes} B) must stay < 173,000 B in Wave 42`);
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(
    statusMatches.length >= 14,
    `Expected >= 14 accessible dynamic() loading fallbacks in AgentShell.tsx, found ${statusMatches.length}`,
  );
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  assert.match(shellSrc, /<Transcript\b[\s\S]{1,350}workInPaper=/u);
  assert.match(shellSrc, /<ResearchWorkspace\b[\s\S]{1,120}key=/u);
  assert.match(shellSrc, /<Composer\b/u);
});

test('(dh) /agent synchronous local source closure drops further to <= 45 modules, < 690 KB total, and < 535 KB pure TS/TSX (< 942 KB sub-946KB all-17-routes milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  let tsCount = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
      tsCount += 1;
    }
  }
  assert.ok(localModules.length <= 45, `Expected <= 45 synchronous local modules in /agent closure, found ${localModules.length}`);
  assert.ok(tsCount <= 44, `Expected <= 44 synchronous TS/TSX modules in /agent closure, found ${tsCount}`);
  assert.ok(totalBytes < 690 * 1024, `Expected /agent synchronous local source closure < 690 KB, found ${(totalBytes / 1024).toFixed(1)} KB`);
  assert.ok(tsBytes < 535 * 1024, `Expected /agent synchronous pure TS/TSX closure < 535 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

// ============================================================================
// Wave 43 (Phase 62 · Section 110 · Historic All-17-Routes < 900.0 KB
// [/agent < 895.0 KB & 16/17 < 700.0 KB] & 126/126 Permanent CI Guards)
// ============================================================================

test('(di) /agent and AgentShell sever synchronous reachability to 28.4KB report-blueprint, 22.2KB questionnaire, 21.4KB report-eval-lite, and 6.9KB report-numbering via agent-shell-cold-bridge', () => {
  const evalAndBlueprintCascade = [
    'lib/report-blueprint.ts',
    'lib/questionnaire.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/report-numbering.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = evalAndBlueprintCascade
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer report-blueprint, questionnaire, report-eval-lite, and report-numbering behind agent-shell-cold-bridge: ${hits.join(' | ')}`,
    );
  }
});

test('(dj) /agent and AgentShell sever synchronous reachability to 16.8KB agent/chat, router-exec, report-work, and glyphs (103.2KB 8-module domino cascade)', () => {
  const chatAndWorkCascade = [
    'lib/agent/chat.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/report-work.ts',
    'lib/agent/glyphs.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = chatAndWorkCascade
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer chat, router-exec, report-work, and glyphs out of synchronous /agent bundle: ${hits.join(' | ')}`,
    );
  }
});

test('(dk) AgentShell loads agent-shell-cold-bridge strictly via cached dynamic import() and pre-warms it on mount and chat/draft/router boundaries', () => {
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('lib/agent/agent-shell-cold-bridge.ts'),
      false,
      `${entry} must never statically value-import lib/agent/agent-shell-cold-bridge.ts`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /cachedLoader\(\(\) => import\('@\/lib\/agent\/agent-shell-cold-bridge'\)/u);
  assert.match(shellSrc, /Promise\.all\(\[loadChatClient\(\), loadColdBridge\(\)\]\)/u);
  assert.match(shellSrc, /Promise\.all\(\[loadDraftClient\(\), loadColdBridge\(\)\]\)/u);
});

test('(dl) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to Wave 43 severed 8-module /agent cascade and cold bridge', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  assert.ok(entries.length >= 19);
  const wave43Severed = [
    'lib/report-blueprint.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/chat.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/report-work.ts',
    'lib/agent/glyphs.ts',
    'lib/report-numbering.ts',
    'lib/agent/agent-shell-cold-bridge.ts',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    const hits = wave43Severed
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must achieve zero synchronous reachability to all 8 Wave 43 severed /agent modules: ${hits.join(' | ')}`,
    );
    if (entry !== 'app/explore/page.tsx' && entry !== 'app/s/[token]/page.tsx') {
      assert.equal(
        closure.parentByModule.has('lib/questionnaire.ts'),
        false,
        `${entry} must achieve zero synchronous reachability to 22.2KB lib/questionnaire.ts`,
      );
    }
  }
});

test('(dm) Core research workbenches (/agent, /workspace, /agent/workspace, /, /preflight) achieve zero synchronous reachability to questionnaire, survey-analysis, and report-benchmark', () => {
  const heavyResearchRuntime = [
    'lib/questionnaire.ts',
    'lib/survey-analysis.ts',
    'lib/report-benchmark.ts',
    'lib/report-templates.ts',
    'lib/report-placement.ts',
  ];
  for (const entry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'app/agent/workspace/page.tsx',
    'app/page.tsx',
    'app/preflight/page.tsx',
  ]) {
    const closure = traceStaticValueClosure(entry);
    const hits = heavyResearchRuntime
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must keep heavy questionnaire, survey-analysis, and benchmark engines out of cold-load closure: ${hits.join(' | ')}`,
    );
  }
});

test('(dn) Wave 43 Sharp RDD & Hainmueller Entropy Balancing engine (rdd-and-entropy-balancing-weaver) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('lib/rdd-and-entropy-balancing-weaver.ts'),
      false,
      `${entry} must load lib/rdd-and-entropy-balancing-weaver.ts strictly on demand`,
    );
  }
});

test('(do) Wave 43 five-carrier Cross-Chapter Consistency Ledger (cross-chapter-consistency-ledger) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('lib/cross-chapter-consistency-ledger.ts'),
      false,
      `${entry} must load lib/cross-chapter-consistency-ledger.ts strictly on demand`,
    );
  }
});

test('(dp) / landing route (app/page.tsx) severs below-the-fold tour and case catalog via LandingBelowFold (<= 12 modules, < 115 KB total, < 50 KB TS/TSX -> < 695 KB milestone)', () => {
  const closure = traceStaticValueClosure('app/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) tsBytes += size;
  }
  assert.ok(
    localModules.length <= 12,
    `Expected <= 12 synchronous local modules in / closure, found ${localModules.length}`,
  );
  assert.ok(
    totalBytes < 115 * 1024,
    `Expected / synchronous local source closure < 115 KB, found ${(totalBytes / 1024).toFixed(1)} KB`,
  );
  assert.ok(
    tsBytes < 50 * 1024,
    `Expected / synchronous pure TS/TSX closure < 50 KB, found ${(tsBytes / 1024).toFixed(1)} KB`,
  );
});

test('(dq) / landing route achieves zero synchronous reachability to all 14 below-the-fold and atmosphere modules', () => {
  const closure = traceStaticValueClosure('app/page.tsx');
  const deferredLanding = [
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
  const hits = deferredLanding
    .filter(target => closure.parentByModule.has(target))
    .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
  assert.deepEqual(
    hits,
    [],
    `app/page.tsx must defer all 14 below-the-fold and decorative landing modules: ${hits.join(' | ')}`,
  );
});

test('(dr) LandingPage.tsx enforces ssr: false dynamic boundary with accessible role="status" loading indicator for LandingBelowFold while preserving HeroShowcase SSR', () => {
  const landingSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'components/landing/LandingPage.tsx'),
    'utf8',
  );
  assert.match(landingSrc, /const LandingBelowFold = dynamic\(\(\) => import\('\.\/LandingBelowFold'\)[\s\S]{1,160}ssr:\s*false[\s\S]{1,160}role="status"/u);
  assert.match(landingSrc, /import HeroShowcase from '\.\/HeroShowcase'/u);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(landingSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(landingSrc), false);
});

test('(ds) agent-shell-cold-bridge.ts exports complete eval-lite, blueprint, chat, router-exec, and figure-restyle helpers with strict de-tech prose hygiene', () => {
  const bridgeSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'lib/agent/agent-shell-cold-bridge.ts'),
    'utf8',
  );
  for (const sym of [
    'EMPTY_BENCHMARK_RESULT',
    'METHOD_LABELS',
    'illuminateLite',
    'reportPlanLite',
    'reportWritten',
    'resultPlacedLite',
    'roomLight',
    'suggestedNode',
    'traceExhibitsLite',
    'BLUEPRINT',
    'blueprintNode',
    'CHAT_ERRORS',
    'HISTORY_LIMIT',
    'MAX_STEPS',
    'TEXT_LIMIT',
    'chatContext',
    'chatHistory',
    'isDefiniteChatRejection',
    'isResultTool',
    'replyLines',
    'spanText',
    'turnText',
    'usageText',
    'standingFindings',
    'executeShellFigureRestyle',
  ]) {
    assert.match(bridgeSrc, new RegExp(`\\b${sym}\\b`, 'u'), `agent-shell-cold-bridge.ts must export ${sym}`);
  }
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(bridgeSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(bridgeSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(bridgeSrc), false);
});

test('(dt) AgentShell enforces Wave 43 source budget (< 173,000 B), >= 14 accessible dynamic loading status indicators, and intact 4-bridge mounts', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(shellBytes < 173_000, `AgentShell.tsx (${shellBytes} B) must stay < 173,000 B in Wave 43`);
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(statusMatches.length >= 14, `Expected >= 14 accessible dynamic() loading fallbacks, found ${statusMatches.length}`);
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  for (const bridgeName of [
    'LazyShellMotionBridge',
    'LazyGenerationBridge',
    'LiveChoreographyBridge',
    'LazySectionRevisionBridge',
  ]) {
    assert.match(shellSrc, new RegExp(`<${bridgeName}\\b`, 'u'));
  }
});

test('(du) /agent synchronous local source closure plunges to <= 37 total modules (<= 36 TS/TSX), < 590 KB total, and < 440 KB pure TS/TSX (< 895.0 KB historic all-17-routes sub-900KB milestone)', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  let tsCount = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
      tsCount += 1;
    }
  }
  assert.ok(localModules.length <= 37, `Expected <= 37 synchronous local modules in /agent closure, found ${localModules.length}`);
  assert.ok(tsCount <= 36, `Expected <= 36 synchronous TS/TSX modules in /agent closure, found ${tsCount}`);
  assert.ok(totalBytes < 590 * 1024, `Expected /agent synchronous local source closure < 590 KB, found ${(totalBytes / 1024).toFixed(1)} KB`);
  assert.ok(tsBytes < 440 * 1024, `Expected /agent synchronous pure TS/TSX closure < 440 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

test('(dv) Wave 43 four-flagship-route budget lock (/agent < 440 KB, / < 50 KB, /workspace < 115 KB, /agent/workspace < 2 KB pure TS/TSX -> 17/17 < 900 KB & 16/17 < 700 KB)', () => {
  const routeCaps = [
    ['app/agent/page.tsx', 37, 440 * 1024],
    ['app/page.tsx', 12, 50 * 1024],
    ['app/workspace/page.tsx', 15, 115 * 1024],
    ['app/agent/workspace/page.tsx', 4, 2 * 1024],
  ];
  for (const [entry, maxMods, maxTsBytes] of routeCaps) {
    const closure = traceStaticValueClosure(entry);
    const localModules = [...closure.parentByModule.keys()].filter(rel =>
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
    );
    const tsBytes = localModules
      .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
      .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
    assert.ok(localModules.length <= maxMods, `${entry} exceeded ${maxMods} local modules (${localModules.length})`);
    assert.ok(tsBytes < maxTsBytes, `${entry} exceeded ${(maxTsBytes / 1024).toFixed(0)} KB TS/TSX (${(tsBytes / 1024).toFixed(1)} KB)`);
  }
});

// ============================================================================
// Wave 44 (Phase 63 · Section 111 · Sub-852KB /agent & 6-Module Cold Cascade)
// ============================================================================

test('(dw) /agent and AgentShell sever synchronous reachability to 14.4KB threads.ts and 12.9KB model-routing.ts via agent-shell-cold-bridge', () => {
  const forbiddenTargets = [
    'components/agent/threads.ts',
    'lib/agent/model-routing.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer threads.ts and model-routing.ts via agent-shell-cold-bridge.ts: ${hits.join(' | ')}`,
    );
  }
});

test('(dx) /agent and AgentShell sever synchronous reachability to rooms.ts, research-stages.ts, code-view.ts, and research-navigation.ts (41.7KB 6-module Wave 44 cascade)', () => {
  const forbiddenTargets = [
    'lib/agent/rooms.ts',
    'lib/agent/research-stages.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must sever rooms.ts, research-stages.ts, code-view.ts, and research-navigation.ts: ${hits.join(' | ')}`,
    );
  }
});

test('(dy) 100% of all 17/17 App Router UI page entries achieve ZERO synchronous reachability to threads.ts, code-view.ts, research-navigation.ts, and rooms.ts', () => {
  const pageEntries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/error.tsx',
  ];
  assert.ok(pageEntries.length >= 18, `Expected >= 18 App Router page/error entries, found ${pageEntries.length}`);
  const zeroPageTargets = [
    'components/agent/threads.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
    'lib/agent/rooms.ts',
  ];
  for (const entry of pageEntries) {
    const closure = traceStaticValueClosure(entry);
    const hits = zeroPageTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must have zero synchronous reachability to ${zeroPageTargets.join(', ')}: ${hits.join(' | ')}`,
    );
    if (entry !== 'app/services/page.tsx') {
      for (const nonServicesDeferred of ['lib/agent/model-routing.ts', 'lib/agent/research-stages.ts']) {
        assert.equal(
          closure.parentByModule.has(nonServicesDeferred),
          false,
          `${entry} must not synchronously reach ${nonServicesDeferred}`,
        );
      }
    }
  }
});

test('(dz) Wave 44 VanderWeele Four-Way Mediation & Abadie Synthetic Control engine (fourway-mediation-and-scm-weaver) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/fourway-mediation-and-scm-weaver.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(ea) Wave 44 Edition-17 65-Page Budget & Exhibit Density Planner (page-budget-and-density-planner) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/page-budget-and-density-planner.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(eb) QualityPanel, SubmissionPreflight, SteeringAnnotationStudio, BenchmarkPanel, and OfficeFileLibrary enforce zero static value imports to Wave 44 specialty engines', () => {
  const hostComponents = [
    'components/analysis/QualityPanel.tsx',
    'components/preflight/SubmissionPreflight.tsx',
    'components/agent/studios/SteeringAnnotationStudio.tsx',
    'components/editors/BenchmarkPanel.tsx',
    'components/editors/OfficeFileLibrary.tsx',
  ];
  for (const hostRel of hostComponents) {
    const closure = traceStaticValueClosure(hostRel);
    for (const heavyEngine of [
      'lib/fourway-mediation-and-scm-weaver.ts',
      'lib/page-budget-and-density-planner.ts',
    ]) {
      assert.equal(
        closure.parentByModule.has(heavyEngine),
        false,
        `${hostRel} must only use import type + dynamic import() for ${heavyEngine}`,
      );
    }
  }
});

test('(ec) useWorkbenchModules.tsx preserves zero synchronous reachability to questionnaire.ts, report-draft.ts, and survey-analysis.ts while persisting questionnaire drafts', () => {
  const wbClosure = traceStaticValueClosure('components/useWorkbenchModules.tsx');
  for (const deferredTarget of [
    'lib/questionnaire.ts',
    'lib/agent/report-draft.ts',
    'lib/agent/report-run.ts',
    'lib/result-registration.ts',
    'lib/survey-analysis.ts',
    'lib/fourway-mediation-and-scm-weaver.ts',
    'lib/page-budget-and-density-planner.ts',
  ]) {
    assert.equal(
      wbClosure.parentByModule.has(deferredTarget),
      false,
      `useWorkbenchModules.tsx must keep ${deferredTarget} strictly async`,
    );
  }
  const wbSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/useWorkbenchModules.tsx'), 'utf8');
  assert.match(wbSrc, /export function questionnaireStorageKey\b/u);
});

test('(ed) agent-shell-cold-bridge.ts exports complete Wave 44 model-routing, threads, journey-route, section-scroll, and cold studio/theater/benchmark executors with strict de-tech prose hygiene', () => {
  const bridgeSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/agent-shell-cold-bridge.ts'), 'utf8');
  for (const sym of [
    'eligibleModelServices',
    'getServerStageModelPreferences',
    'getStageModelPreferences',
    'matchesModelConsent',
    'resolveStageModelRoute',
    'setDefaultModelPreference',
    'setStageModelPreference',
    'subscribeModelPreferences',
    'stamp',
    'threads',
    'tidyTitle',
    'buildJourneyModelRoutes',
    'scrollPickedPaperSection',
    'resolveEffectiveBrainState',
    'dedupeProjectChoices',
    'executeHeavyRoutedTurn',
    'executeHeavyRoutedLocal',
    'executeGuestDraftGateCold',
    'executeLoadBenchmarkCold',
    'executeStudioReportCommitCold',
    'executeStudioSvgSaveCold',
    'executeSiliconTheaterLaunchCold',
    'executeAutonomousCommitCold',
    'executePendingKnowledgeLookupCold',
  ]) {
    assert.match(bridgeSrc, new RegExp(`\\b${sym}\\b`, 'u'), `agent-shell-cold-bridge.ts must export ${sym}`);
  }
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(bridgeSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(bridgeSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(bridgeSrc), false);
  assert.equal(/\bp\s*=\s*0\.0+\b/iu.test(bridgeSrc), false);
});

test('(ee) AgentShell delegates threads and stagePreferences useSyncExternalStore subscriptions through activeColdBridge while preserving chatService and Composer contracts', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /activeColdBridge\.threads\.subscribe/u);
  assert.match(shellSrc, /activeColdBridge\.subscribeModelPreferences/u);
  assert.match(shellSrc, /const chatService = resolveStageModelRoute\('research\.conversation'/u);
  assert.match(shellSrc, /const reportService = resolveStageModelRoute\('report\.revision'/u);
  assert.match(shellSrc, /setStageModelPreference\(owner,\s*'research\.conversation'/u);
});

test('(ef) AgentShell enforces Wave 44 tightened source budget (< 172,500 B), >= 14 accessible dynamic loading status indicators, and intact 4-bridge mounts', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(shellBytes < 172_500, `AgentShell.tsx (${shellBytes} B) must stay < 172,500 B in Wave 44`);
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(statusMatches.length >= 14, `Expected >= 14 accessible dynamic() loading fallbacks, found ${statusMatches.length}`);
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  const idempotentEnvelopes = [...shellSrc.matchAll(/prev\.sig === nextSig \? prev/gu)];
  assert.equal(idempotentEnvelopes.length, 3, 'AgentShell must retain all 3 idempotent bridge envelope checks');
});

test('(eg) /agent page-exclusive synchronous TS/TSX closure (minus root layout) drops to <= 24 modules and < 375 KB (< 852.0 KB Raw JS milestone)', () => {
  const agentClosure = traceStaticValueClosure('app/agent/page.tsx');
  const layoutClosure = traceStaticValueClosure('app/layout.tsx');
  const exclusiveTs = [...agentClosure.parentByModule.keys()].filter(
    rel =>
      !layoutClosure.parentByModule.has(rel) &&
      /\.(?:ts|tsx|js|mjs)$/u.test(rel) &&
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const exclusiveBytes = exclusiveTs.reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  assert.ok(
    exclusiveTs.length <= 24,
    `Expected <= 24 /agent-exclusive synchronous TS/TSX modules, found ${exclusiveTs.length}`,
  );
  assert.ok(
    exclusiveBytes < 375 * 1024,
    `Expected /agent-exclusive synchronous TS/TSX < 375 KB, found ${(exclusiveBytes / 1024).toFixed(1)} KB`,
  );
});

test('(eh) /agent total synchronous local source closure plunges to <= 30 total modules (<= 29 TS/TSX), < 555 KB total, and < 405 KB pure TS/TSX', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  let tsCount = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
      tsCount += 1;
    }
  }
  assert.ok(localModules.length <= 30, `Expected <= 30 synchronous local modules in /agent closure, found ${localModules.length}`);
  assert.ok(tsCount <= 29, `Expected <= 29 synchronous TS/TSX modules in /agent closure, found ${tsCount}`);
  assert.ok(totalBytes < 555 * 1024, `Expected /agent synchronous local source closure < 555 KB, found ${(totalBytes / 1024).toFixed(1)} KB`);
  assert.ok(tsBytes < 405 * 1024, `Expected /agent synchronous pure TS/TSX closure < 405 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

test('(ei) Cumulative Wave 43-44 14-module cold-bridge isolation lock on /agent and AgentShell.tsx', () => {
  const allFourteenSevered = [
    'lib/report-blueprint.ts',
    'lib/questionnaire.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/chat.ts',
    'lib/report-numbering.ts',
    'lib/agent/report-work.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/glyphs.ts',
    'components/agent/threads.ts',
    'lib/agent/model-routing.ts',
    'lib/agent/rooms.ts',
    'lib/agent/research-stages.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
    'lib/agent/agent-shell-cold-bridge.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const leaks = allFourteenSevered.filter(target => closure.parentByModule.has(target));
    assert.deepEqual(leaks, [], `${entry} leaked severed cold modules: ${leaks.join(', ')}`);
  }
});

test('(ej) Wave 44 flagship multi-route budget lock (/agent <= 30 mods < 405 KB, / <= 12 mods < 50 KB, /workspace <= 15 mods < 115 KB, /agent/workspace <= 4 mods < 2 KB TS/TSX)', () => {
  const routeCaps = [
    ['app/agent/page.tsx', 30, 405 * 1024],
    ['app/page.tsx', 12, 50 * 1024],
    ['app/workspace/page.tsx', 15, 115 * 1024],
    ['app/agent/workspace/page.tsx', 4, 2 * 1024],
  ];
  for (const [entry, maxMods, maxTsBytes] of routeCaps) {
    const closure = traceStaticValueClosure(entry);
    const localModules = [...closure.parentByModule.keys()].filter(rel =>
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
    );
    const tsBytes = localModules
      .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
      .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
    assert.ok(localModules.length <= maxMods, `${entry} exceeded ${maxMods} local modules (${localModules.length})`);
    assert.ok(tsBytes < maxTsBytes, `${entry} exceeded ${(maxTsBytes / 1024).toFixed(0)} KB TS/TSX (${(tsBytes / 1024).toFixed(1)} KB)`);
  }
});

// ============================================================================
// Wave 45 (Phase 64 · Section 112 · Sub-838KB /agent & Sub-625KB /preflight)
// ============================================================================

test('(ek) /agent and AgentShell sever synchronous reachability to 13.6KB workbench/shell-kit.tsx and BrandMark.tsx via on-demand loadShellKit()', () => {
  const forbiddenTargets = [
    'components/workbench/shell-kit.tsx',
    'components/brand/BrandMark.tsx',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const hits = forbiddenTargets
      .filter(target => closure.parentByModule.has(target))
      .map(target => closure.formatChainTo(target, closure.parentByModule.get(target)));
    assert.deepEqual(
      hits,
      [],
      `${entry} must defer shell-kit.tsx and BrandMark.tsx until workbench panels mount: ${hits.join(' | ')}`,
    );
  }
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /cachedLoader\(\(\) => import\('@\/components\/workbench\/shell-kit'\)/u);
});

test('(el) /preflight (app/preflight/page.tsx) severs 61.7KB SubmissionPreflight.tsx and shell-kit.tsx via SubmissionPreflightLazy (<= 2 modules, < 1.5 KB TS/TSX -> < 625 KB milestone)', () => {
  const preflightClosure = traceStaticValueClosure('app/preflight/page.tsx');
  for (const deferred of [
    'components/preflight/SubmissionPreflight.tsx',
    'components/workbench/shell-kit.tsx',
    'components/hosted/HostedSession.tsx',
    'lib/preflight-upload.ts',
    'lib/submission-preflight-schema.ts',
  ]) {
    assert.equal(
      preflightClosure.parentByModule.has(deferred),
      false,
      `/preflight must not synchronously reach ${deferred}`,
    );
  }
  const localModules = [...preflightClosure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const tsBytes = localModules
    .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
    .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
  assert.ok(localModules.length <= 2, `Expected <= 2 synchronous local modules in /preflight, found ${localModules.length}`);
  assert.ok(tsBytes < 1536, `Expected /preflight pure TS/TSX < 1.5 KB, found ${tsBytes} B`);
});

test('(em) 100% of all 17/17 App Router UI page entries (plus layout and error.tsx) achieve ZERO synchronous reachability to 61.7KB SubmissionPreflight.tsx', () => {
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  assert.ok(entries.length >= 19);
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has('components/preflight/SubmissionPreflight.tsx'),
      false,
      `${entry} must not synchronously reach SubmissionPreflight.tsx`,
    );
  }
});

test('(en) Wave 45 Honest Uplift Qini & Conjoint WTP engine (uplift-qini-and-conjoint-wtp-weaver) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/uplift-qini-and-conjoint-wtp-weaver.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(eo) Wave 45 GB/T 7714-2015 Citation Provenance & Order Ledger (citation-provenance-ledger) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/citation-provenance-ledger.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(ep) QuickSurveyStudio, AdvancedMethods, SubmissionPreflight, SteeringAnnotationStudio, EvidenceAppendicesPanel, and OfficeFileLibrary enforce zero static value imports to Wave 45 specialty engines', () => {
  const hostComponents = [
    'components/agent/studios/QuickSurveyStudio.tsx',
    'components/analysis/AdvancedMethods.tsx',
    'components/preflight/SubmissionPreflight.tsx',
    'components/agent/studios/SteeringAnnotationStudio.tsx',
    'components/editors/EvidenceAppendicesPanel.tsx',
    'components/editors/OfficeFileLibrary.tsx',
  ];
  for (const hostRel of hostComponents) {
    const closure = traceStaticValueClosure(hostRel);
    for (const heavyEngine of [
      'lib/uplift-qini-and-conjoint-wtp-weaver.ts',
      'lib/citation-provenance-ledger.ts',
    ]) {
      assert.equal(
        closure.parentByModule.has(heavyEngine),
        false,
        `${hostRel} must only use import type + dynamic import() for ${heavyEngine}`,
      );
    }
  }
});

test('(eq) SubmissionPreflightLazy.tsx enforces ssr: false dynamic boundary with accessible role="status" loading landmark while app/preflight/page.tsx preserves static metadata', () => {
  const lazySrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/preflight/SubmissionPreflightLazy.tsx'), 'utf8');
  assert.match(lazySrc, /'use client'/u);
  assert.match(lazySrc, /dynamic(?:\s*<[^>]+>)?\(\s*\(\)\s*=>\s*import\('\.\/SubmissionPreflight'\)/u);
  assert.match(lazySrc, /ssr\s*:\s*false/u);
  assert.match(lazySrc, /role="status"/u);
  const pageSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app/preflight/page.tsx'), 'utf8');
  assert.equal(/'use client'/u.test(pageSrc), false, 'app/preflight/page.tsx must stay a Server Component');
  assert.match(pageSrc, /export const metadata\b/u);
});

test('(er) agent-shell-cold-bridge.ts exports complete Wave 45 draft-settlement, adoption, failure-recovery, handoff, artifact-prefill, and blocked-notice executors with strict de-tech prose hygiene', () => {
  const bridgeSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/agent-shell-cold-bridge.ts'), 'utf8');
  for (const sym of [
    'buildStartGenerationTurnCold',
    'draftErrorTextCold',
    'executeChatFailCold',
    'executeSettleDraftCold',
    'executeDraftFailCold',
    'executeCheckDraftCold',
    'executeAdoptSectionCold',
    'executePlaceResultsCold',
    'executeSetApiKeyNoticeCold',
    'consumeInitialAgentHandoffCold',
    'executePrefillArtifactCommandCold',
    'executeInsertIntoSectionCold',
    'executeRewriteSectionWithIdeaCold',
    'executePaperEditGuardCold',
    'executeEnsureTheaterTopicDesignCold',
    'executeAskFallbackNoticeCold',
    'executeAskDraftBlockedNoticeCold',
  ]) {
    assert.match(bridgeSrc, new RegExp(`export (?:async )?function ${sym}\\b`, 'u'), `agent-shell-cold-bridge.ts must export ${sym}`);
  }
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(bridgeSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(bridgeSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(bridgeSrc), false);
  assert.equal(/\bp\s*=\s*0\.0+\b/iu.test(bridgeSrc), false);
});

test('(es) AgentShell preserves stable WorkbenchNavProvider root without conditional root swapping while wrapping workbench panels in deferred activeShellKit.ThemeProvider', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /return <WorkbenchNavProvider value=\{nav\}>/u);
  assert.match(shellSrc, /activeShellKit && <activeShellKit\.ThemeProvider value=\{theme\}>/u);
});

test('(et) AgentShell enforces Wave 45 tightened source budget (< 166,500 B), >= 14 accessible dynamic loading status indicators, and intact 4-bridge mounts', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(shellBytes < 166_500, `AgentShell.tsx (${shellBytes} B) must stay < 166,500 B in Wave 45`);
  const statusMatches = [...shellSrc.matchAll(/loading\s*:\s*\(\)\s*=>\s*(<[^\n}]+)/gu)];
  assert.ok(statusMatches.length >= 14, `Expected >= 14 accessible dynamic() loading fallbacks, found ${statusMatches.length}`);
  for (const [, snippet] of statusMatches) {
    assert.match(snippet, /\brole="status"/u);
  }
  const idempotentEnvelopes = [...shellSrc.matchAll(/prev\.sig === nextSig \? prev/gu)];
  assert.equal(idempotentEnvelopes.length, 3);
});

test('(eu) /agent page-exclusive synchronous TS/TSX closure (minus root layout) drops to <= 22 modules and < 352 KB (< 838.0 KB Raw JS milestone)', () => {
  const agentClosure = traceStaticValueClosure('app/agent/page.tsx');
  const layoutClosure = traceStaticValueClosure('app/layout.tsx');
  const exclusiveTs = [...agentClosure.parentByModule.keys()].filter(
    rel =>
      !layoutClosure.parentByModule.has(rel) &&
      /\.(?:ts|tsx|js|mjs)$/u.test(rel) &&
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  const exclusiveBytes = exclusiveTs.reduce(
    (sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size,
    0,
  );
  assert.ok(exclusiveTs.length <= 22, `Expected <= 22 /agent-exclusive synchronous TS/TSX modules, found ${exclusiveTs.length}`);
  assert.ok(
    exclusiveBytes < 352 * 1024,
    `Expected /agent-exclusive synchronous TS/TSX < 352 KB, found ${(exclusiveBytes / 1024).toFixed(1)} KB`,
  );
});

test('(ev) /agent total synchronous local source closure plunges to <= 28 total modules (<= 27 TS/TSX), < 530 KB total, and < 380 KB pure TS/TSX', () => {
  const closure = traceStaticValueClosure('app/agent/page.tsx');
  const localModules = [...closure.parentByModule.keys()].filter(rel =>
    fs.existsSync(path.join(FRONTEND_ROOT, rel)),
  );
  let totalBytes = 0;
  let tsBytes = 0;
  let tsCount = 0;
  for (const rel of localModules) {
    const size = fs.statSync(path.join(FRONTEND_ROOT, rel)).size;
    totalBytes += size;
    if (/\.(?:ts|tsx|js|mjs)$/u.test(rel)) {
      tsBytes += size;
      tsCount += 1;
    }
  }
  assert.ok(localModules.length <= 28, `Expected <= 28 synchronous local modules in /agent closure, found ${localModules.length}`);
  assert.ok(tsCount <= 27, `Expected <= 27 synchronous TS/TSX modules in /agent closure, found ${tsCount}`);
  assert.ok(totalBytes < 530 * 1024, `Expected /agent synchronous local source closure < 530 KB, found ${(totalBytes / 1024).toFixed(1)} KB`);
  assert.ok(tsBytes < 380 * 1024, `Expected /agent synchronous pure TS/TSX closure < 380 KB, found ${(tsBytes / 1024).toFixed(1)} KB`);
});

test('(ew) Cumulative Wave 43-45 16-module cold isolation lock on /agent and AgentShell.tsx', () => {
  const allSixteenSevered = [
    'lib/report-blueprint.ts',
    'lib/questionnaire.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/chat.ts',
    'lib/report-numbering.ts',
    'lib/agent/report-work.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/glyphs.ts',
    'components/agent/threads.ts',
    'lib/agent/model-routing.ts',
    'lib/agent/rooms.ts',
    'lib/agent/research-stages.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
    'components/workbench/shell-kit.tsx',
    'components/brand/BrandMark.tsx',
    'lib/agent/agent-shell-cold-bridge.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const leaks = allSixteenSevered.filter(target => closure.parentByModule.has(target));
    assert.deepEqual(leaks, [], `${entry} leaked severed cold modules: ${leaks.join(', ')}`);
  }
});

test('(ex) Wave 45 five-flagship-route budget lock (/agent <= 28 mods < 380 KB, /preflight <= 2 mods < 2 KB, / <= 12 mods < 50 KB, /workspace <= 15 mods < 115 KB, /agent/workspace <= 4 mods < 2 KB TS/TSX)', () => {
  const routeCaps = [
    ['app/agent/page.tsx', 28, 380 * 1024],
    ['app/preflight/page.tsx', 2, 2 * 1024],
    ['app/page.tsx', 12, 50 * 1024],
    ['app/workspace/page.tsx', 15, 115 * 1024],
    ['app/agent/workspace/page.tsx', 4, 2 * 1024],
  ];
  for (const [entry, maxMods, maxTsBytes] of routeCaps) {
    const closure = traceStaticValueClosure(entry);
    const localModules = [...closure.parentByModule.keys()].filter(rel =>
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
    );
    const tsBytes = localModules
      .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
      .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
    assert.ok(localModules.length <= maxMods, `${entry} exceeded ${maxMods} local modules (${localModules.length})`);
    assert.ok(tsBytes < maxTsBytes, `${entry} exceeded ${(maxTsBytes / 1024).toFixed(0)} KB TS/TSX (${(tsBytes / 1024).toFixed(1)} KB)`);
  }
});

// ============================================================================
// Wave 46 (Phase 65 · SaaS Productization · 144 Guards · CloudProjectClaim/v1)
// ============================================================================

test('(ey) Wave 46 Cloud Project Convergence & Guest-Draft Claim engine (lib/agent/cloud-project-claim.ts) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/agent/cloud-project-claim.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(ez) Wave 46 WeChat Fieldwork QR Poster & Telemetry engine (lib/survey-qr-poster.ts) imposes 0.0 KB synchronous impact across all 17/17 App Router UI routes', () => {
  const target = 'lib/survey-qr-poster.ts';
  assert.ok(fs.existsSync(path.join(FRONTEND_ROOT, target)), `${target} must exist on disk`);
  const entries = [
    ...discoverAllAppRouterPageEntries(),
    'app/not-found.tsx',
    'app/global-error.tsx',
    'app/layout.tsx',
    'app/error.tsx',
  ];
  for (const entry of entries) {
    const closure = traceStaticValueClosure(entry);
    assert.equal(
      closure.parentByModule.has(target),
      false,
      `${entry} must not synchronously pull ${target} into cold-load bundle`,
    );
  }
});

test('(fa) AgentShell.tsx and OfficeFileLibrary.tsx enforce zero static value imports to cloud-project-claim.ts', () => {
  for (const hostRel of [
    'components/agent/AgentShell.tsx',
    'components/editors/OfficeFileLibrary.tsx',
  ]) {
    const closure = traceStaticValueClosure(hostRel);
    assert.equal(
      closure.parentByModule.has('lib/agent/cloud-project-claim.ts'),
      false,
      `${hostRel} must load lib/agent/cloud-project-claim.ts strictly on demand`,
    );
  }
});

test('(fb) SurveyCollection.tsx and PublicSurvey.tsx enforce zero static value imports to survey-qr-poster.ts', () => {
  for (const hostRel of [
    'components/survey/SurveyCollection.tsx',
    'components/survey/PublicSurvey.tsx',
  ]) {
    const closure = traceStaticValueClosure(hostRel);
    assert.equal(
      closure.parentByModule.has('lib/survey-qr-poster.ts'),
      false,
      `${hostRel} must load lib/survey-qr-poster.ts strictly on demand`,
    );
  }
});

test('(fc) cloud-project-claim.ts exports complete CloudProjectClaim/v1 convergence and section-merge claim APIs with strict de-tech prose hygiene', () => {
  const claimSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/cloud-project-claim.ts'), 'utf8');
  for (const sym of [
    'CLOUD_PROJECT_CLAIM_SCHEMA',
    'LOCAL_AUTONOMOUS_GATEWAY_ENDPOINT',
    'LOOPBACK_HOSTNAMES',
    'isLoopbackHostname',
    'isRealCloudProjectId',
    'resolveAutonomousDispatchTarget',
    'canonicalClaimJson',
    'deriveClaimIdempotencyKey',
    'isClaimableQuestionnaire',
    'isClaimableReport',
    'summarizeGuestDraftForClaim',
    'hasClaimableGuestDraft',
    'claimGuestDraftIntoCloudProject',
  ]) {
    assert.match(claimSrc, new RegExp(`export (?:const|(?:async )?function) ${sym}\\b`, 'u'), `cloud-project-claim.ts must export ${sym}`);
  }
  assert.match(claimSrc, /allowSectionMerge:\s*true/u);
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(claimSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(claimSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(claimSrc), false);
  assert.equal(/\bp\s*=\s*0\.0+\b/iu.test(claimSrc), false);
});

test('(fd) agent-shell-cold-bridge.ts re-exports CloudProjectClaim/v1 APIs and exposes guardPublicAutonomous503Cold + executeShellCloudProjectClaimCold with pure prose hygiene', () => {
  const bridgeSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/agent/agent-shell-cold-bridge.ts'), 'utf8');
  for (const sym of [
    'CLOUD_PROJECT_CLAIM_SCHEMA',
    'resolveAutonomousDispatchTarget',
    'claimGuestDraftIntoCloudProject',
    'guardPublicAutonomous503Cold',
    'executeShellCloudProjectClaimCold',
  ]) {
    assert.match(bridgeSrc, new RegExp(`\\b${sym}\\b`, 'u'), `agent-shell-cold-bridge.ts must expose ${sym}`);
  }
  assert.equal(/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(bridgeSrc), false);
  assert.equal(/#[0-9a-fA-F]{6}\b/u.test(bridgeSrc), false);
  assert.equal(/\b(?:ReAct|DAG|BYOK|Bento|Track\s*[12])\b/u.test(bridgeSrc), false);
});

test('(fe) AgentShell.tsx wires guardPublicAutonomous503Cold and executeShellCloudProjectClaimCold (evix:claim-guest-draft) while staying < 166,500 B with intact 4-bridge mounts', () => {
  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/AgentShell.tsx'), 'utf8');
  const shellBytes = Buffer.byteLength(shellSrc, 'utf8');
  assert.ok(shellBytes < 166_500, `AgentShell.tsx (${shellBytes} B) must stay < 166,500 B in Wave 46`);
  assert.match(shellSrc, /guardPublicAutonomous503Cold/u);
  assert.match(shellSrc, /executeShellCloudProjectClaimCold/u);
  assert.match(shellSrc, /evix:claim-guest-draft/u);
  for (const bridgeName of [
    'LazyShellMotionBridge',
    'LazyGenerationBridge',
    'LiveChoreographyBridge',
    'LazySectionRevisionBridge',
  ]) {
    assert.match(shellSrc, new RegExp(`<${bridgeName}\\b`, 'u'));
  }
});

test('(ff) /services and /preflight preserve zero synchronous reachability to cloud-project-claim.ts, survey-qr-poster.ts, questionnaire.ts, and SubmissionPreflight.tsx', () => {
  for (const entry of ['app/services/page.tsx', 'app/preflight/page.tsx']) {
    const closure = traceStaticValueClosure(entry);
    for (const deferred of [
      'lib/agent/cloud-project-claim.ts',
      'lib/survey-qr-poster.ts',
      'lib/questionnaire.ts',
      'components/preflight/SubmissionPreflight.tsx',
    ]) {
      assert.equal(
        closure.parentByModule.has(deferred),
        false,
        `${entry} must not synchronously reach ${deferred}`,
      );
    }
  }
});

test('(fg) Cumulative Wave 43-46 18-module cold isolation lock on /agent and AgentShell.tsx', () => {
  const allEighteenSevered = [
    'lib/report-blueprint.ts',
    'lib/questionnaire.ts',
    'lib/agent/report-eval-lite.ts',
    'lib/agent/chat.ts',
    'lib/report-numbering.ts',
    'lib/agent/report-work.ts',
    'lib/agent/router-exec.ts',
    'lib/agent/glyphs.ts',
    'components/agent/threads.ts',
    'lib/agent/model-routing.ts',
    'lib/agent/rooms.ts',
    'lib/agent/research-stages.ts',
    'components/agent/code-view.ts',
    'lib/agent/research-navigation.ts',
    'components/workbench/shell-kit.tsx',
    'components/brand/BrandMark.tsx',
    'lib/agent/cloud-project-claim.ts',
    'lib/survey-qr-poster.ts',
    'lib/agent/agent-shell-cold-bridge.ts',
  ];
  for (const entry of ['app/agent/page.tsx', 'components/agent/AgentShell.tsx']) {
    const closure = traceStaticValueClosure(entry);
    const leaks = allEighteenSevered.filter(target => closure.parentByModule.has(target));
    assert.deepEqual(leaks, [], `${entry} leaked severed cold modules: ${leaks.join(', ')}`);
  }
});

test('(fh) Wave 46 SaaS productization 5-route budget lock (/agent <= 28 mods < 380 KB, /preflight <= 2 mods < 2 KB, / <= 12 mods < 50 KB, /workspace <= 15 mods < 115 KB, /agent/workspace <= 4 mods < 2 KB TS/TSX)', () => {
  const routeCaps = [
    ['app/agent/page.tsx', 28, 380 * 1024],
    ['app/preflight/page.tsx', 2, 2 * 1024],
    ['app/page.tsx', 12, 50 * 1024],
    ['app/workspace/page.tsx', 15, 115 * 1024],
    ['app/agent/workspace/page.tsx', 4, 2 * 1024],
  ];
  for (const [entry, maxMods, maxTsBytes] of routeCaps) {
    const closure = traceStaticValueClosure(entry);
    const localModules = [...closure.parentByModule.keys()].filter(rel =>
      fs.existsSync(path.join(FRONTEND_ROOT, rel)),
    );
    const tsBytes = localModules
      .filter(rel => /\.(?:ts|tsx|js|mjs)$/u.test(rel))
      .reduce((sum, rel) => sum + fs.statSync(path.join(FRONTEND_ROOT, rel)).size, 0);
    assert.ok(localModules.length <= maxMods, `${entry} exceeded ${maxMods} local modules (${localModules.length})`);
    assert.ok(tsBytes < maxTsBytes, `${entry} exceeded ${(maxTsBytes / 1024).toFixed(0)} KB TS/TSX (${(tsBytes / 1024).toFixed(1)} KB)`);
  }
});
