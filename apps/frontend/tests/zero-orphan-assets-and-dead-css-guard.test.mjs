import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function walkFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, acc);
    } else if (entry.isFile()) {
      acc.push(fullPath);
    }
  }
  return acc;
}

function toRelPosix(fullPath) {
  return path.relative(FRONTEND_ROOT, fullPath).replace(/\\/gu, '/');
}

function resolveCssModuleSpecifier(fromRelFile, specifier) {
  if (!specifier.endsWith('.module.css')) return null;
  if (specifier.startsWith('@/')) {
    return path.posix.normalize(specifier.slice(2));
  }
  if (specifier.startsWith('.')) {
    const fromDir = path.posix.dirname(fromRelFile);
    return path.posix.normalize(path.posix.join(fromDir, specifier));
  }
  return null;
}

function collectImportsAndArtFromTsSource(relFile, sourceText) {
  const kind = relFile.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(relFile, sourceText, ts.ScriptTarget.Latest, true, kind);
  const cssImports = new Set();
  const artPaths = new Set();

  function recordArtCandidate(rawText) {
    for (const match of rawText.matchAll(/\/art\/[A-Za-z0-9._/-]+\.(?:png|jpg|jpeg|webp|svg|gif)/gu)) {
      artPaths.add(match[0]);
    }
  }

  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const resolved = resolveCssModuleSpecifier(relFile, node.moduleSpecifier.text);
      if (resolved) cssImports.add(resolved);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const resolved = resolveCssModuleSpecifier(relFile, node.arguments[0].text);
      if (resolved) cssImports.add(resolved);
    }

    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      recordArtCandidate(node.text);
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { cssImports, artPaths };
}

test('self-test: AST CSS module resolver and /art/ asset detector accurately resolve relative and @/ specifiers', () => {
  const sample = [
    "import styles from './Panel.module.css';",
    "import shellStyles from '@/components/agent/AgentShell.module.css';",
    "const lazyCss = () => import('../shared/Card.module.css');",
    "const cover = '/art/cover-silver-illustrated.png';",
    'const cand = `/art/candidates/cover-cand-a.png`;',
  ].join('\n');

  const { cssImports, artPaths } = collectImportsAndArtFromTsSource('components/editors/Panel.tsx', sample);
  assert.deepEqual(
    [...cssImports].sort(),
    [
      'components/agent/AgentShell.module.css',
      'components/editors/Panel.module.css',
      'components/shared/Card.module.css',
    ],
  );
  assert.deepEqual(
    [...artPaths].sort(),
    ['/art/candidates/cover-cand-a.png', '/art/cover-silver-illustrated.png'],
  );
});

test('100% of .module.css files under app/ and components/ are explicitly imported by production .ts/.tsx modules (zero dead CSS)', () => {
  for (const removedOrphan of [
    'components/AgentServiceStudio.module.css',
    'components/agent/WorkflowTaskPanel.module.css',
  ]) {
    assert.equal(
      fs.existsSync(path.join(FRONTEND_ROOT, removedOrphan)),
      false,
      `Historical orphan stylesheet must stay deleted: ${removedOrphan}`,
    );
  }

  const allCssModules = [
    ...walkFiles(path.join(FRONTEND_ROOT, 'app')),
    ...walkFiles(path.join(FRONTEND_ROOT, 'components')),
  ]
    .filter(fullPath => fullPath.endsWith('.module.css'))
    .map(toRelPosix)
    .sort();

  assert.ok(
    allCssModules.length >= 100,
    `Expected >= 100 active .module.css stylesheets under app/ and components/, found ${allCssModules.length}`,
  );

  const prodCodeFiles = [
    ...walkFiles(path.join(FRONTEND_ROOT, 'app')),
    ...walkFiles(path.join(FRONTEND_ROOT, 'components')),
    ...walkFiles(path.join(FRONTEND_ROOT, 'lib')),
  ].filter(fullPath => /\.(?:ts|tsx)$/u.test(fullPath));

  const importedCssModules = new Set();
  for (const fullPath of prodCodeFiles) {
    const relPath = toRelPosix(fullPath);
    const src = fs.readFileSync(fullPath, 'utf8');
    const { cssImports } = collectImportsAndArtFromTsSource(relPath, src);
    for (const cssRel of cssImports) {
      importedCssModules.add(cssRel);
    }
  }

  const orphanModules = allCssModules.filter(cssRel => !importedCssModules.has(cssRel));
  assert.deepEqual(
    orphanModules,
    [],
    `Every .module.css under app/ and components/ must be imported by at least one production .ts/.tsx module. Orphans: ${orphanModules.join(', ')}`,
  );
});

test('100% of /art/... static image references across app/, components/, lib/, and data/ exist and are non-empty in public/art/', () => {
  const sourceRoots = ['app', 'components', 'lib', 'data'];
  const referencedArt = new Map();

  for (const rootName of sourceRoots) {
    for (const fullPath of walkFiles(path.join(FRONTEND_ROOT, rootName))) {
      const relFile = toRelPosix(fullPath);
      if (/\.(?:ts|tsx)$/u.test(fullPath)) {
        const { artPaths } = collectImportsAndArtFromTsSource(relFile, fs.readFileSync(fullPath, 'utf8'));
        for (const artUrl of artPaths) {
          if (!referencedArt.has(artUrl)) referencedArt.set(artUrl, []);
          referencedArt.get(artUrl).push(relFile);
        }
      } else if (/\.(?:css|json)$/u.test(fullPath)) {
        const raw = fs.readFileSync(fullPath, 'utf8');
        for (const match of raw.matchAll(/\/art\/[A-Za-z0-9._/-]+\.(?:png|jpg|jpeg|webp|svg|gif)/gu)) {
          const artUrl = match[0];
          if (!referencedArt.has(artUrl)) referencedArt.set(artUrl, []);
          referencedArt.get(artUrl).push(relFile);
        }
      }
    }
  }

  assert.ok(
    referencedArt.size >= 30,
    `Expected >= 30 referenced /art/... static assets across frontend source/data, found ${referencedArt.size}`,
  );

  const publicArtRoot = path.resolve(FRONTEND_ROOT, 'public', 'art');
  const brokenAssets = [];

  for (const [artUrl, callers] of [...referencedArt.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const diskPath = path.resolve(FRONTEND_ROOT, 'public', artUrl.slice(1));
    if (!diskPath.startsWith(publicArtRoot + path.sep)) {
      brokenAssets.push(`${artUrl} (escaped public/art boundary, referenced in ${callers[0]})`);
      continue;
    }
    if (!fs.existsSync(diskPath) || !fs.statSync(diskPath).isFile()) {
      brokenAssets.push(`${artUrl} (missing file on disk, referenced in ${callers.join(', ')})`);
      continue;
    }
    const stat = fs.statSync(diskPath);
    if (stat.size <= 0) {
      brokenAssets.push(`${artUrl} (0-byte empty file, referenced in ${callers.join(', ')})`);
      continue;
    }
    if (artUrl.toLowerCase().endsWith('.png')) {
      const fd = fs.openSync(diskPath, 'r');
      const header = Buffer.alloc(8);
      try {
        fs.readSync(fd, header, 0, 8, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (!header.equals(PNG_MAGIC)) {
        brokenAssets.push(`${artUrl} (invalid PNG header signature, referenced in ${callers[0]})`);
      }
    }
  }

  assert.deepEqual(
    brokenAssets,
    [],
    `Broken or missing /art/... static assets detected: ${brokenAssets.join(' | ')}`,
  );
});

test('app/, components/, lib/, data/, and public/art/ contain zero .bak/.orig/.tmp/.rej/.swp residual artifacts', () => {
  const strayPattern = /\.(?:bak|orig|tmp|rej|swp|swo)$|~$|^(?:Thumbs\.db|\.DS_Store)$/iu;
  const dirsToCheck = ['app', 'components', 'lib', 'data', path.join('public', 'art')];
  const strayFiles = [];

  for (const sub of dirsToCheck) {
    for (const fullPath of walkFiles(path.join(FRONTEND_ROOT, sub))) {
      const base = path.basename(fullPath);
      if (strayPattern.test(base)) {
        strayFiles.push(toRelPosix(fullPath));
      }
    }
  }

  assert.deepEqual(
    strayFiles,
    [],
    `Found residual backup/temp/reject files in production directories: ${strayFiles.join(', ')}`,
  );
});

const FRONTEND_PERMANENT_CI_GUARDS = [
  'apps/frontend/tests/ui-de-tech-and-typography-guard.test.mjs',
  'apps/frontend/tests/ui-accessibility-and-focus-guard.test.mjs',
  'apps/frontend/tests/bundle-lazy-boundary-guard.test.mjs',
  'apps/frontend/tests/css-responsive-and-motion-guard.test.mjs',
  'apps/frontend/tests/router-heavy-actions.test.mjs',
  'apps/frontend/tests/route-metadata-and-headers-guard.test.mjs',
  'apps/frontend/tests/print-media-and-pdf-hygiene-guard.test.mjs',
  'apps/frontend/tests/tex-lazy-and-global-boundaries.test.mjs',
  'apps/frontend/tests/statistical-symbol-spacing.test.mjs',
  'apps/frontend/tests/docx-and-pptx-export-hygiene-guard.test.mjs',
  'apps/frontend/tests/zero-orphan-assets-and-dead-css-guard.test.mjs',
  'apps/frontend/tests/latex-and-csv-export-hygiene-guard.test.mjs',
  'apps/frontend/tests/submission-preflight-and-anonymity-guard.test.mjs',
  'apps/frontend/tests/svg-chart-and-palette-hygiene-guard.test.mjs',
  'apps/frontend/tests/transcript-and-artifact-export-hygiene-guard.test.mjs',
  'apps/frontend/tests/nextjs-api-routes-security-and-hygiene-guard.test.mjs',
  'apps/frontend/tests/public-survey-and-collection-safety-guard.test.mjs',
  'apps/frontend/tests/report-benchmark-and-advisor-honesty-guard.test.mjs',
  'apps/frontend/tests/statistical-inference-and-sampling-honesty-guard.test.mjs',
  'apps/frontend/tests/canvas-workflow-and-recovery-integrity-guard.test.mjs',
  'apps/frontend/tests/frontend-lib-prose-and-error-purity-guard.test.mjs',
  'apps/frontend/tests/topic-advisor-and-gazetteer-integrity-guard.test.mjs',
  'apps/frontend/tests/national-award-typesetting-and-bold-anchor-guard.test.mjs',
  'apps/frontend/tests/national-award-rich-study-and-storyline-guard.test.mjs',
  'apps/frontend/tests/desktop-pet-and-companion-hygiene-guard.test.mjs',
  'apps/frontend/tests/questionnaire-national-award-redteam-guard.test.mjs',
  'apps/frontend/tests/roadshow-pptx-and-defense-notes-guard.test.mjs',
  'apps/frontend/tests/empirical-exhibit-and-weighting-guard.test.mjs',
  'apps/frontend/tests/sav-fieldwork-handoff-and-cleaning-guard.test.mjs',
  'apps/frontend/tests/studio-tools-and-defense-docx-hygiene-guard.test.mjs',
  'apps/frontend/tests/specialty-models-kano-fsqca-wtp-psm-guard.test.mjs',
  'apps/frontend/tests/report-benchmark-grand-finals-pitfalls-guard.test.mjs',
  'apps/frontend/tests/grand-finals-insert-and-workbench-guard.test.mjs',
  'apps/frontend/tests/paper-pages-virtualization-and-print-guard.test.mjs',
  'apps/frontend/tests/prose-mother-insight-and-abstract-meter-guard.test.mjs',
  'apps/frontend/tests/narrative-coherence-and-bridge-benchmark-guard.test.mjs',
  'apps/frontend/tests/heterogeneity-moderation-did-and-insert-guard.test.mjs',
  'apps/frontend/tests/questionnaire-codebook-and-eight-methods-ui-guard.test.mjs',
  'apps/frontend/tests/competition-submission-bundle-and-dual-volume-guard.test.mjs',
  'apps/frontend/tests/econometric-moderation-did-and-volume-benchmark-guard.test.mjs',
  'apps/frontend/tests/ordinal-brant-and-latent-profile-guard.test.mjs',
  'apps/frontend/tests/national-jury-rubric-and-gap-prescription-guard.test.mjs',
  'apps/frontend/tests/ordinal-lpa-and-ipa-benchmark-guard.test.mjs',
  'apps/frontend/tests/agent-bridge-hydration-stability-and-sub1000kb-guard.test.mjs',
  'apps/frontend/tests/psychometric-ave-htmt-and-spatial-moran-guard.test.mjs',
  'apps/frontend/tests/competition-100-guard-century-benchmark-guard.test.mjs',
  'apps/frontend/tests/robustness-oster-bounds-and-winsorize-guard.test.mjs',
  'apps/frontend/tests/robustness-and-defense-bijection-73-guard.test.mjs',
  'apps/frontend/tests/raking-weights-and-doubly-robust-aipw-guard.test.mjs',
  'apps/frontend/tests/raking-aipw-and-compliance-bijection-76-guard.test.mjs',
  'apps/frontend/tests/fdr-qvalue-and-mixed-triangulation-guard.test.mjs',
  'apps/frontend/tests/fdr-triangulation-and-79-bijection-guard.test.mjs',
  'apps/frontend/tests/rdd-cutoff-and-entropy-balancing-guard.test.mjs',
  'apps/frontend/tests/rdd-ebal-consistency-and-82-bijection-guard.test.mjs',
  'apps/frontend/tests/fourway-mediation-and-synthetic-control-guard.test.mjs',
  'apps/frontend/tests/fourway-scm-budget-and-85-bijection-guard.test.mjs',
  'apps/frontend/tests/uplift-qini-and-conjoint-wtp-guard.test.mjs',
  'apps/frontend/tests/uplift-conjoint-citation-and-88-bijection-guard.test.mjs',
  'apps/frontend/tests/neural-presets-credit-wallet-and-edu-auth-guard.test.mjs',
  'apps/frontend/tests/wechat-fieldwork-poster-and-wps-page-guard.test.mjs',
  'apps/frontend/tests/polymorphic-study-dsl-and-dehomogenization-guard.test.mjs',
  'apps/frontend/tests/ram-sem-and-signature-models-guard.test.mjs',
  'apps/frontend/tests/cover-frame-design-system-guard.test.mjs',
  'apps/frontend/tests/go-live-performance-seo-and-resilience-guard.test.mjs',
];

const BACKEND_PERMANENT_CI_GUARDS = [
  'apps/backend/tests/test_outbound_de_tech_and_prose_guard.py',
  'apps/backend/tests/test_api_error_hygiene.py',
  'apps/backend/tests/test_llm_error_hygiene.py',
  'apps/backend/tests/test_security_and_tenant_isolation_guard.py',
  'apps/backend/tests/test_public_art_assets_integrity.py',
  'apps/backend/tests/test_api_performance_headers.py',
  'apps/backend/tests/test_api_user_message_purity.py',
  'apps/backend/tests/test_protected_assets_sha256_guard.py',
  'apps/backend/tests/test_production_surface_lockdown.py',
  'apps/backend/tests/test_svg_and_latex_export_contracts.py',
  'apps/backend/tests/test_sse_and_streaming_hygiene.py',
  'apps/backend/tests/test_cross_stack_contract_parity.py',
  'apps/backend/tests/test_alembic_and_schema_integrity_guard.py',
  'apps/backend/tests/test_deterministic_seed_and_reproducibility.py',
  'apps/backend/tests/test_upload_and_archive_security_guard.py',
  'apps/backend/tests/test_idempotency_and_concurrency_guard.py',
  'apps/backend/tests/test_openapi_and_export_headers_guard.py',
  'apps/backend/tests/test_csrf_and_origin_enforcement_guard.py',
  'apps/backend/tests/test_audit_log_and_secret_redaction_guard.py',
  'apps/backend/tests/test_agent_tool_bus_and_hitl_guard.py',
  'apps/backend/tests/test_http_method_and_content_type_matrix_guard.py',
  'apps/backend/tests/test_epistemic_memory_and_grounding_guard.py',
  'apps/backend/tests/test_csv_formula_injection_and_export_safety_guard.py',
  'apps/backend/tests/test_team_rbac_and_invite_lifecycle_guard.py',
  'apps/backend/tests/test_plot_and_stat_sandbox_ast_security_guard.py',
  'apps/backend/tests/test_session_cookie_and_auth_lifecycle_guard.py',
  'apps/backend/tests/test_latex_and_report_compile_security_guard.py',
  'apps/backend/tests/test_model_services_and_ssrf_encryption_guard.py',
  'apps/backend/tests/test_questionnaires_and_proposals_integrity_guard.py',
  'apps/backend/tests/test_topics_and_topic_projects_security_guard.py',
  'apps/backend/tests/test_survey_runs_and_silicon_simulation_guard.py',
  'apps/backend/tests/test_knowledge_and_system_endpoints_guard.py',
  'apps/backend/tests/test_projects_and_agent_chat_lifecycle_guard.py',
  'apps/backend/tests/test_workflow_tasks_and_grants_security_guard.py',
  'apps/backend/tests/test_autonomous_routes_and_sse_contract_guard.py',
  'apps/backend/tests/test_cover_and_wordcloud_visual_services_guard.py',
  'apps/backend/tests/test_pre_submission_gate_and_ai_usage_guard.py',
  'apps/backend/tests/test_statistical_isa_and_epistemic_graph_guard.py',
  'apps/backend/tests/test_national_award_writing_and_guidance_guard.py',
  'apps/backend/tests/test_national_award_plot_and_exhibit_guard.py',
  'apps/backend/tests/test_uploads_sav_and_submission_adversarial_guard.py',
  'apps/backend/tests/test_questionnaire_redteam_and_anti_bias_guard.py',
  'apps/backend/tests/test_fieldwork_cleaning_and_sav_handoff_guard.py',
  'apps/backend/tests/test_specialty_models_kano_fsqca_wtp_psm_guard.py',
  'apps/backend/tests/test_grand_finals_method_pitfalls_redteam_guard.py',
  'apps/backend/tests/test_exports_reports_and_drafts_concurrency_guard.py',
  'apps/backend/tests/test_mother_insight_and_orphan_section_redteam_guard.py',
  'apps/backend/tests/test_roadshow_defense_and_rebuttal_service_guard.py',
  'apps/backend/tests/test_heterogeneity_moderation_and_did_guard.py',
  'apps/backend/tests/test_econometric_moderation_did_and_bundle_redteam_guard.py',
  'apps/backend/tests/test_ordinal_parallel_and_latent_profile_guard.py',
  'apps/backend/tests/test_national_jury_rubric_and_scoring_guard.py',
  'apps/backend/tests/test_ordinal_lpa_and_ipa_pitfalls_redteam_guard.py',
  'apps/backend/tests/test_fornell_larcker_ave_and_spatial_moran_guard.py',
  'apps/backend/tests/test_executive_brief_and_reproducible_appendix_guard.py',
  'apps/backend/tests/test_psychometric_ave_htmt_and_spatial_redteam_guard.py',
  'apps/backend/tests/test_oster_bounds_and_winsorize_robustness_guard.py',
  'apps/backend/tests/test_defense_rehearsal_pacing_and_crossexam_guard.py',
  'apps/backend/tests/test_robustness_omitted_variable_and_rehearsal_redteam_guard.py',
  'apps/backend/tests/test_ten_thousand_tests_competition_readiness_guard.py',
  'apps/backend/tests/test_raking_weights_and_doubly_robust_aipw_guard.py',
  'apps/backend/tests/test_blind_anonymity_and_ai_compliance_ledger_guard.py',
  'apps/backend/tests/test_unweighted_skew_aipw_overlap_and_compliance_redteam_guard.py',
  'apps/backend/tests/test_grand_finals_16_methods_18_plots_bijection_guard.py',
  'apps/backend/tests/test_fdr_multiplicity_and_mixed_triangulation_guard.py',
  'apps/backend/tests/test_brief_rehearsal_precision_and_triangulation_appendix_guard.py',
  'apps/backend/tests/test_fdr_multiplicity_and_qual_quant_decoupling_redteam_guard.py',
  'apps/backend/tests/test_120_guards_18_methods_20_plots_readiness_guard.py',
  'apps/backend/tests/test_sharp_rdd_and_entropy_balancing_guard.py',
  'apps/backend/tests/test_cross_chapter_number_and_slide_consistency_guard.py',
  'apps/backend/tests/test_rdd_ebal_and_cross_chapter_contradiction_redteam_guard.py',
  'apps/backend/tests/test_sub900kb_20_methods_22_plots_13000_tests_guard.py',
  'apps/backend/tests/test_fourway_decomposition_and_synthetic_control_guard.py',
  'apps/backend/tests/test_page_budget_allocation_and_exhibit_density_guard.py',
  'apps/backend/tests/test_fourway_scm_and_chapter_imbalance_redteam_guard.py',
  'apps/backend/tests/test_132_guards_22_methods_24_plots_14000_tests_guard.py',
  'apps/backend/tests/test_honest_uplift_qini_and_conjoint_wtp_guard.py',
  'apps/backend/tests/test_gbt7714_citation_provenance_and_order_guard.py',
  'apps/backend/tests/test_uplift_conjoint_wtp_and_citation_fabrication_redteam_guard.py',
  'apps/backend/tests/test_80be_138_guards_24_methods_26_plots_15500_tests_guard.py',
  'apps/backend/tests/test_saas_credit_ledger_and_edu_signup_guard.py',
  'apps/backend/tests/test_report_section_cas_merge_and_advisor_comments_guard.py',
  'apps/backend/tests/test_durable_worker_object_store_and_gc_guard.py',
  'apps/backend/tests/test_wechat_fieldwork_antispam_quota_and_page_verifier_guard.py',
  'apps/backend/tests/test_study_diversity_and_dpp_anticollision_guard.py',
  'apps/backend/tests/test_ram_sem_and_signature_models_guard.py',
  'apps/backend/tests/test_go_live_proxy_sse_and_readiness_guard.py',
];

function detectFocusOnlyLeaks(relPath, sourceText) {
  const leaks = [];
  if (relPath.endsWith('.mjs') || relPath.endsWith('.ts')) {
    const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const runnerTargets = new Set(['test', 'describe', 'it']);
    function visit(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'only' &&
        ts.isIdentifier(node.expression.expression) &&
        runnerTargets.has(node.expression.expression.text)
      ) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        leaks.push(`${relPath}:${line} (${node.expression.getText(sf)})`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  } else {
    const stripped = sourceText
      .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/gu, '""')
      .replace(/(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gu, '""')
      .replace(/#[^\n]*/gu, '');
    const pyOnlyRe = /\b(?:pytest\.mark\.only|(?:test|describe|it)\.only\s*\()/gu;
    for (const match of stripped.matchAll(pyOnlyRe)) {
      leaks.push(`${relPath} (${match[0].trim()})`);
    }
  }
  return leaks;
}

test('151/151 permanent CI guard milestone meta-registry lock (64 Frontend + 87 Backend): all 151 suites exist, >= 1,000 bytes, pure LF, and zero .only focus traps', () => {
  // Self-check focus-leak detector on positive and comment-safe fixtures
  assert.equal(detectFocusOnlyLeaks('sample.mjs', '// comment about focused runner\ntest("ok", () => {});').length, 0);
  assert.equal(detectFocusOnlyLeaks('trap.mjs', ['test', '.only("leak", () => {});'].join('')).length, 1);
  assert.equal(detectFocusOnlyLeaks('trap2.mjs', ['describe', '.only("suite", () => {});'].join('')).length, 1);
  assert.equal(detectFocusOnlyLeaks('trap3.mjs', ['it', '.only("case", () => {});'].join('')).length, 1);
  assert.equal(detectFocusOnlyLeaks('trap.py', ['@pytest.mark', '.only\ndef test_x(): pass'].join('')).length, 1);

  assert.equal(FRONTEND_PERMANENT_CI_GUARDS.length, 64, 'Expected exact 64 Frontend Permanent CI Guards');
  assert.equal(BACKEND_PERMANENT_CI_GUARDS.length, 87, 'Expected exact 87 Backend Permanent CI Guards');

  const all151Guards = [...FRONTEND_PERMANENT_CI_GUARDS, ...BACKEND_PERMANENT_CI_GUARDS];
  assert.equal(new Set(all151Guards).size, 151, 'Expected exact 151 unique Permanent CI Guard files');

  const missingOrUndersized = [];
  const crlfOrBomLeaks = [];
  const focusLeaks = [];

  for (const relPath of all151Guards) {
    const fullPath = path.join(REPO_ROOT, ...relPath.split('/'));
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      missingOrUndersized.push(`${relPath} (missing on disk)`);
      continue;
    }
    const rawBuf = fs.readFileSync(fullPath);
    if (rawBuf.length < 1000) {
      missingOrUndersized.push(`${relPath} (only ${rawBuf.length} bytes, expected >= 1,000 bytes)`);
    }
    if (rawBuf.includes(0x0d)) {
      crlfOrBomLeaks.push(`${relPath} (contains CRLF)`);
    }
    if (rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf) {
      crlfOrBomLeaks.push(`${relPath} (contains UTF-8 BOM)`);
    }
    const raw = rawBuf.toString('utf8');
    focusLeaks.push(...detectFocusOnlyLeaks(relPath, raw));
  }

  assert.deepEqual(
    missingOrUndersized,
    [],
    `All 151/151 permanent CI guard suites must exist on disk and be >= 1,000 bytes: ${missingOrUndersized.join(', ')}`,
  );
  assert.deepEqual(
    crlfOrBomLeaks,
    [],
    `All 151/151 permanent CI guard suites must enforce UTF-8 BOM-free pure LF: ${crlfOrBomLeaks.join(', ')}`,
  );
  assert.deepEqual(
    focusLeaks,
    [],
    `Zero .only focus-leak traps allowed in any of the 151 permanent CI guard suites: ${focusLeaks.join(', ')}`,
  );
});

test('Wave 48 GlobalAgentDockPanel, AgentShellColdOverlays, sitemap.ts, and tightened route budgets enforce zero-orphan wiring and pure LF', () => {
  const wave48Files = [
    'components/agent/GlobalAgentDockPanel.tsx',
    'components/agent/AgentShellColdOverlays.tsx',
    'app/sitemap.ts',
  ];
  for (const rel of wave48Files) {
    const abs = path.join(FRONTEND_ROOT, ...rel.split('/'));
    assert.equal(fs.existsSync(abs), true, `Missing Wave 48 file: ${rel}`);
    const buf = fs.readFileSync(abs);
    assert.ok(buf.length > 200, `Unexpectedly small Wave 48 file: ${rel}`);
    assert.equal(buf.includes(0x0d), false, `${rel} must enforce pure LF without CRLF`);
    assert.equal(
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      false,
      `${rel} must not contain UTF-8 BOM`,
    );
  }

  const dockSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components', 'agent', 'GlobalAgentDock.tsx'), 'utf8');
  assert.match(dockSrc, /GlobalAgentDockPanel/u, 'GlobalAgentDock.tsx must dynamically wire GlobalAgentDockPanel');

  const shellSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components', 'agent', 'AgentShell.tsx'), 'utf8');
  assert.match(shellSrc, /AgentShellColdOverlays/u, 'AgentShell.tsx must dynamically wire AgentShellColdOverlays');

  const sitemapSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app', 'sitemap.ts'), 'utf8');
  assert.match(sitemapSrc, /export\s+default\s+function\s+sitemap\b/u, 'app/sitemap.ts must export default sitemap()');

  const robotsSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'public', 'robots.txt'), 'utf8');
  assert.match(robotsSrc, /^Sitemap:\s+/mu, 'public/robots.txt must advertise Sitemap directive');

  const readinessAbs = path.join(REPO_ROOT, 'scripts', 'check-go-live-readiness.py');
  assert.equal(fs.existsSync(readinessAbs), true, 'Missing scripts/check-go-live-readiness.py');
  assert.equal(fs.readFileSync(readinessAbs).includes(0x0d), false, 'check-go-live-readiness.py must enforce pure LF');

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
  assert.equal(budgets.size, 17);
  for (const [route, kb] of budgets.entries()) {
    assert.ok(kb <= 825.0, `Route ${route} budget ${kb} KB exceeds Wave 48 825.0 KB ceiling`);
    if (route !== '/agent') {
      assert.ok(kb <= 670.0, `Non-agent route ${route} budget ${kb} KB exceeds Wave 48 670.0 KB ceiling`);
    }
  }
});

test('editor-export buildDocx & buildDualVolumeDocx enforce WPS/Word <w:updateFields w:val="true"/>, zh-CN themeFontLang, CJK fontTable fallback, and dirty TOC/PAGE fields', async () => {
  const { default: JSZip } = await import('jszip');
  const { createEditorContent } = await import('../lib/editor-model.ts');
  const { buildDualVolumeDocx } = await import('../lib/editor-export.ts');

  const content = createEditorContent();
  content.report.push({
    id: 'appendix-q1',
    title: '附录一 调查问卷与编码表',
    body: '本附录汇总调查问卷题项与变量编码说明。',
    source: '课题组整理',
  });

  const dual = await buildDualVolumeDocx(content, content, {
    includeCover: true,
    includeToc: true,
    firstLineChars: 2,
    numberPages: true,
  });

  for (const [volLabel, blob] of [
    ['mainDocx', dual.mainDocx],
    ['appendixDocx', dual.appendixDocx],
  ]) {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const settingsXml = await zip.file('word/settings.xml').async('string');
    assert.match(
      settingsXml,
      /<w:updateFields w:val="true"\/>/u,
      `${volLabel} word/settings.xml must contain explicit <w:updateFields w:val="true"/> for WPS & Word auto-TOC refresh`,
    );
    assert.match(
      settingsXml,
      /<w:themeFontLang w:val="en-US" w:eastAsia="zh-CN"\/>/u,
      `${volLabel} word/settings.xml must declare East Asian zh-CN themeFontLang`,
    );

    const fontTableXml = await zip.file('word/fontTable.xml').async('string');
    assert.match(fontTableXml, /<w:font w:name="宋体">[\s\S]*?SimSun[\s\S]*?Noto Serif CJK SC/u);
    assert.match(fontTableXml, /<w:font w:name="黑体">[\s\S]*?SimHei[\s\S]*?Noto Sans CJK SC/u);
    assert.match(fontTableXml, /<w:font w:name="Times New Roman">/u);

    const docXml = await zip.file('word/document.xml').async('string');
    assert.match(docXml, /<w:pgSz w:w="11906" w:h="16838"/u);
    assert.match(docXml, /<w:pgMar [^>]*w:top="1440"[^>]*w:right="1803"[^>]*w:bottom="1440"[^>]*w:left="1803"/u);
    assert.doesNotMatch(docXml, /<w:fldChar\s+w:fldCharType="begin"\s*\/>/u, `${volLabel} fields must carry w:dirty="true"`);
    if (volLabel === 'mainDocx') {
      assert.match(docXml, /<w:docPartGallery w:val="Table of Contents"\/>/u);
      assert.match(docXml, /TOC \\h \\o &quot;1-3&quot;/u);
    }

    const footerNames = Object.keys(zip.files).filter((n) => /^word\/footer\d+\.xml$/u.test(n));
    assert.ok(footerNames.length >= 1);
    for (const fName of footerNames) {
      const fXml = await zip.file(fName).async('string');
      if (fXml.includes('PAGE')) {
        assert.match(fXml, /<w:fldChar w:fldCharType="begin" w:dirty="true"\/>/u);
      }
    }
  }
});
