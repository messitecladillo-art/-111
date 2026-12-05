import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sniffCsvDelimiter, sniffTextEncoding } from '../lib/survey-analysis.ts';
import { WORKSPACE_MOTION } from '../lib/workspace-motion.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..', '..');

function readRel(repoRel) {
  return fs.readFileSync(path.join(REPO_ROOT, repoRel), 'utf8').replace(/\r\n/g, '\n');
}

function walkCss(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCss(full, out);
    else if (entry.name.endsWith('.css')) out.push(full);
  }
  return out;
}

const ALL_CSS = [
  ...walkCss(path.join(FRONTEND_ROOT, 'app')),
  ...walkCss(path.join(FRONTEND_ROOT, 'components')),
];

// ============================================================================
// Group 1: Canonical DESIGN.md & Unified Apple Motion Vocabulary (W54-01..W54-10)
// ============================================================================

test('W54-01: root DESIGN.md exists, uses pure LF, and documents canonical motion tokens and UX principles', () => {
  const src = readRel('DESIGN.md');
  assert.ok(src.length >= 2500, 'DESIGN.md must be a substantive design truth source');
  assert.ok(!src.includes('\r'), 'DESIGN.md must use pure LF line endings');
  for (const token of [
    'instant: "95ms"',
    'fast: "150ms"',
    'base: "220ms"',
    'spatial: "280ms"',
    'appleSpring: "cubic-bezier(0.22, 1, 0.36, 1)"',
    'fluidSheet: "cubic-bezier(0.32, 0.72, 0, 1)"',
    'exit: "cubic-bezier(0.4, 0, 1, 1)"',
    'prefers-reduced-motion',
    'pointer: coarse',
    'tabular-nums',
  ]) {
    assert.ok(src.includes(token), `DESIGN.md missing canonical token/rule: ${token}`);
  }
});

test('W54-02: app/globals.css defines canonical :root Apple motion tokens and aliases brand durations', () => {
  const css = readRel('apps/frontend/app/globals.css');
  assert.ok(!css.includes('\r'), 'globals.css must use pure LF');
  for (const decl of [
    '--motion-instant: 95ms',
    '--motion-fast: 150ms',
    '--motion-base: 220ms',
    '--motion-spatial: 280ms',
    '--motion-slow: 300ms',
    '--ease-apple-spring: cubic-bezier(0.22, 1, 0.36, 1)',
    '--ease-fluid: cubic-bezier(0.32, 0.72, 0, 1)',
    '--ease-exit: cubic-bezier(0.4, 0, 1, 1)',
    '--evix-dur-micro: var(--motion-instant)',
    '--evix-dur-ray: var(--motion-fast)',
    '--evix-dur-ink: var(--motion-base)',
    '--evix-dur-stage: var(--motion-spatial)',
  ]) {
    assert.ok(css.includes(decl), `globals.css missing canonical declaration: ${decl}`);
  }
});

test('W54-03: app/globals.css collapses motion tokens under prefers-reduced-motion and enforces coarse pointer 44px targets', () => {
  const css = readRel('apps/frontend/app/globals.css');
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)[\s\S]*--motion-instant:\s*0\.01ms/);
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)[\s\S]*--motion-spatial:\s*0\.01ms/);
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)[\s\S]*\.evix-route-stage\s*\{\s*animation:\s*none\s*!important/);
  assert.match(css, /@media\s*\(\s*pointer:\s*coarse\s*\)[\s\S]*min-width:\s*44px[\s\S]*min-height:\s*44px/);
});

test('W54-04: app/globals.css defines non-blocking view transitions, no-preference tactile press, alerts, and tabular-nums', () => {
  const css = readRel('apps/frontend/app/globals.css');
  assert.match(css, /::view-transition\s*\{\s*pointer-events:\s*none;/);
  assert.ok(css.includes('@keyframes evixPopoverIn'));
  assert.ok(css.includes('@keyframes evixAlertSettle'));
  assert.ok(css.includes('[role="alert"]'));
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*no-preference\s*\)[\s\S]*scale\(0\.978\)/);
  assert.ok(css.includes('font-variant-numeric: tabular-nums'));
});

test('W54-05: WORKSPACE_MOTION aligns with Apple spring curve and crisp liquid cadence', () => {
  assert.equal(WORKSPACE_MOTION.easing, 'cubic-bezier(0.22, 1, 0.36, 1)');
  assert.ok(WORKSPACE_MOTION.liquid <= 250 && WORKSPACE_MOTION.liquid >= 180);
  assert.ok(WORKSPACE_MOTION.reveal <= 220 && WORKSPACE_MOTION.reveal >= 150);
});

test('W54-06: zero transition: all declarations exist across all 105+ frontend CSS stylesheets', () => {
  assert.ok(ALL_CSS.length >= 100, `Expected >= 100 CSS files, found ${ALL_CSS.length}`);
  const offenders = [];
  for (const file of ALL_CSS) {
    const clean = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of clean.matchAll(/(?<![a-zA-Z0-9_-])transition\s*:\s*([^;{}]+);/g)) {
      if (/\ball\b/.test(m[1])) offenders.push(`${path.relative(FRONTEND_ROOT, file)}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(offenders, [], `Forbidden transition: all detected: ${offenders.join(' | ')}`);
});

test('W54-07: >= 92% of non-none CSS transitions across app/ and components/ use canonical motion tokens', () => {
  let total = 0;
  let tokenized = 0;
  for (const file of ALL_CSS) {
    const clean = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of clean.matchAll(/(?<![a-zA-Z0-9_-])transition\s*:\s*([^;{}]+);/g)) {
      const val = m[1].trim();
      if (/^none(\s*!important)?$/i.test(val)) continue;
      total++;
      if (/var\(--(motion-|evix-dur-|wb-fast|wb-med|wb-motion-|dur-fast|t-hover|t-select|t-morph|t-press-|t-group)/.test(val)) {
        tokenized++;
      }
    }
  }
  const ratio = total ? tokenized / total : 1;
  assert.ok(
    ratio >= 0.92,
    `Expected >= 92% tokenized CSS transitions, got ${(ratio * 100).toFixed(1)}% (${tokenized}/${total})`,
  );
});

test('W54-08: workbench.css uses pure-opacity wb-panel reveal, 220ms ThemeToggle icon transition, and sliding nav marker', () => {
  const css = readRel('apps/frontend/app/workbench.css');
  assert.ok(css.includes('.wb-panel:not([hidden]) { animation: wb-fade var(--motion-fast) var(--ease-arrive) both; }'));
  assert.ok(!css.includes('transition: transform 0.6s'), 'Sluggish 0.6s ThemeToggle icon transition must be removed');
  assert.ok(css.includes('.wb-nav-marker'));
  assert.ok(css.includes('transform var(--motion-base) var(--ease-apple-spring)'));
});

test('W54-09: Canvas.module.css and AgentShell.module.css alias local motion tokens and use CSS-Module-scoped shellPopoverIn', () => {
  const canvasCss = readRel('apps/frontend/components/canvas/Canvas.module.css');
  assert.ok(canvasCss.includes('--t-hover: var(--motion-fast)'));
  assert.ok(canvasCss.includes('--cv-ease: var(--ease-apple-spring)'));
  const shellCss = readRel('apps/frontend/components/agent/AgentShell.module.css');
  assert.ok(shellCss.includes('--c-ease: var(--ease-apple-spring'));
  assert.ok(shellCss.includes('@keyframes shellPopoverIn'));
  assert.ok(shellCss.includes('animation: shellPopoverIn var(--motion-fast) var(--ease-apple-spring) both'));
  assert.ok(!shellCss.includes('animation: evixPopoverIn'), 'CSS Modules must not reference unscoped global keyframes');
  assert.ok(shellCss.includes('[data-dragging="true"] .panel'));
});

test('W54-10: EditingStudio segmented switchers and SurveyLab use scoped surveyPopoverIn and dragover highlight', () => {
  const studioTsx = readRel('apps/frontend/components/editors/EditingStudio.tsx');
  assert.equal((studioTsx.match(/data-motion-variant="pill"/g) || []).length, 2);
  const labCss = readRel('apps/frontend/components/analysis/SurveyLab.module.css');
  assert.ok(labCss.includes('.importPanel[data-dragover="true"]'));
  assert.ok(labCss.includes('@keyframes surveyPopoverIn'));
  assert.ok(labCss.includes('animation: surveyPopoverIn var(--motion-fast) var(--ease-apple-spring) both'));
  assert.ok(!labCss.includes('animation: evixPopoverIn'), 'SurveyLab.module.css must not reference unscoped global keyframes');
});

// ============================================================================
// Group 2: Goal 1 UX — System Handles Complexity, Not User (W54-11..W54-20)
// ============================================================================

test('W54-11: sniffTextEncoding keeps auto-detection per file so GBK never corrupts a subsequent BOM-less UTF-8 import', () => {
  const gbkBytes = new Uint8Array([
    0xce, 0xca, 0xbe, 0xed, 0x2c, 0x51, 0x31, 0x0a,
    0xd0, 0xa3, 0xd4, 0xb0, 0x2c, 0x35,
  ]);
  const rGbk = sniffTextEncoding(gbkBytes.buffer, 'auto');
  assert.equal(rGbk.encoding, 'gb18030');
  assert.equal(rGbk.autoSwitched, true);
  assert.ok(rGbk.text.includes('问卷,Q1'));

  const bomlessUtf8 = new TextEncoder().encode('姓名,地区\n甲,北京\n');
  const rUtf8 = sniffTextEncoding(bomlessUtf8.buffer, 'auto');
  assert.equal(rUtf8.encoding, 'utf-8');
  assert.equal(rUtf8.autoSwitched, false);
  assert.ok(rUtf8.text.includes('姓名,地区'), `BOM-less UTF-8 must never mojibake: ${rUtf8.text}`);

  const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...bomlessUtf8]);
  const rBom = sniffTextEncoding(bomBytes.buffer, 'auto');
  assert.equal(rBom.encoding, 'utf-8');
  assert.equal(rBom.autoSwitched, false);
  assert.ok(rBom.text.includes('姓名,地区'));
});

test('W54-12: sniffTextEncoding strictly enforces explicit encoding overrides instead of silently switching', () => {
  const gbkBytes = new Uint8Array([
    0xce, 0xca, 0xbe, 0xed, 0x2c, 0x51, 0x31, 0x0a,
    0xd0, 0xa3, 0xd4, 0xb0, 0x2c, 0x35,
  ]);
  assert.throws(() => sniffTextEncoding(gbkBytes.buffer, 'utf-8'), /无法按所选编码/);
  const explicitGbk = sniffTextEncoding(gbkBytes.buffer, 'gb18030');
  assert.equal(explicitGbk.encoding, 'gb18030');
  assert.equal(explicitGbk.autoSwitched, false);
  assert.ok(explicitGbk.text.includes('校园,5'));
});

test('W54-13: sniffCsvDelimiter auto-detects delimiters in auto mode and strictly honors explicit overrides', () => {
  assert.equal(sniffCsvDelimiter('A,B,C\n1,2,3', 'auto').delimiter, ',');
  const tsv = sniffCsvDelimiter('渠道\tQ1\tQ2\n校园\t4\t5', 'auto');
  assert.equal(tsv.delimiter, '\t');
  assert.equal(tsv.autoSwitched, true);
  const semi = sniffCsvDelimiter('渠道;Q1;Q2\n"杭州,西湖";4;5', 'auto');
  assert.equal(semi.delimiter, ';');
  assert.equal(semi.autoSwitched, true);

  // Explicit comma override must parse strictly once as 1 column instead of silently switching to semicolon
  const forcedComma = sniffCsvDelimiter('题号;题干\nQ1;是否满意', ',');
  assert.equal(forcedComma.delimiter, ',');
  assert.equal(forcedComma.autoSwitched, false);
  assert.deepEqual(forcedComma.table.headers, ['题号;题干']);
  assert.deepEqual(forcedComma.table.rows, [['Q1;是否满意']]);
});

test('W54-14: zero blocking window.confirm calls remain in refactored UX components', () => {
  const refactored = [
    'apps/frontend/components/analysis/SurveyLab.tsx',
    'apps/frontend/components/analysis/QuestionnaireMapping.tsx',
    'apps/frontend/components/hosted/HostedServices.tsx',
    'apps/frontend/components/hosted/HostedMembers.tsx',
    'apps/frontend/components/hosted/HostedInvites.tsx',
    'apps/frontend/components/defense/PitchRehearsal.tsx',
    'apps/frontend/components/editors/ReferencesPanel.tsx',
    'apps/frontend/components/silicon/PanelDesigner.tsx',
    'apps/frontend/components/agent/AgentWorkspace.tsx',
  ];
  for (const rel of refactored) {
    const src = readRel(rel);
    assert.ok(!src.includes('window.confirm('), `Unexpected blocking window.confirm in ${rel}`);
    assert.ok(!src.includes('\r'), `${rel} must use pure LF line endings`);
  }
});

test('W54-15: SurveyLab wires unified cross-format drop/route handler, undo restore, and 1-click scale prefill', () => {
  const src = readRel('apps/frontend/components/analysis/SurveyLab.tsx');
  assert.ok(src.includes('routeSelectedFile'));
  assert.ok(src.includes('sniffTextEncoding'));
  assert.ok(src.includes('sniffCsvDelimiter'));
  assert.ok(src.includes('restorePreviousDataset'));
  assert.ok(src.includes('恢复上一份数据'));
  assert.ok(src.includes('确认清空'));
});

test('W54-16: QuestionnaireMapping auto-prefills unambiguous mappings and provides 1-click undo', () => {
  const src = readRel('apps/frontend/components/analysis/QuestionnaireMapping.tsx');
  assert.ok(src.includes('unambiguousPlatformAssignments'));
  assert.ok(src.includes('撤回上次对应'));
  assert.ok(src.includes('确认解除'));
});

test('W54-17: LoginClient auto-focuses OTP input, extracts 6-digit code onPaste, and auto-submits', () => {
  const src = readRel('apps/frontend/app/login/LoginClient.tsx');
  assert.ok(src.includes('data-testid="edu-cn-admission-banner"'));
  assert.ok(src.includes('data-testid="academic-integrity-pledge"'));
  assert.ok(src.includes('codeInputRef'));
  assert.ok(src.includes('onPaste={'));
  assert.ok(src.includes('autoSubmittedKey'));
});

test('W54-18: HostedProjects hides single-team select noise and focuses title input on empty state', () => {
  const src = readRel('apps/frontend/components/hosted/HostedProjects.tsx');
  assert.ok(src.includes('editableTeams.length === 1'));
  assert.ok(src.includes('titleInput'));
});

test('W54-19: PanelDesigner offers instant undo on template switch without blocking modal confirm', () => {
  const src = readRel('apps/frontend/components/silicon/PanelDesigner.tsx');
  assert.ok(src.includes('previousTemplate'));
  assert.ok(src.includes('撤回上次模板切换'));
});

test('W54-20: AgentWorkspace switches projects cleanly with 1-click return to previous session and inline delete confirm', () => {
  const src = readRel('apps/frontend/components/agent/AgentWorkspace.tsx');
  assert.ok(src.includes('previousSessionId'));
  assert.ok(src.includes('返回上一段会话'));
  assert.ok(src.includes('confirmDeleteId'));
  assert.ok(src.includes('确认删除'));
});

// ============================================================================
// Group 3: Platform Parity, Direct Manipulation & Zero Regressions (W54-21..W54-26)
// ============================================================================

test('W54-21: shell-kit exports SSR-safe usePlatformModKey and WorkbenchShell/Sidebar/AgentShell unify modifier labels', () => {
  const kit = readRel('apps/frontend/components/workbench/shell-kit.tsx');
  const wb = readRel('apps/frontend/components/WorkbenchShell.tsx');
  const shell = readRel('apps/frontend/components/agent/AgentShell.tsx');
  const side = readRel('apps/frontend/components/agent/Sidebar.tsx');
  assert.ok(kit.includes('export function usePlatformModKey'));
  assert.ok(wb.includes('usePlatformModKey'));
  assert.ok(!wb.includes('<kbd>⌘ K</kbd>'), 'WorkbenchShell must not hardcode macOS ⌘ K');
  assert.ok(!kit.includes('<kbd>Ctrl K</kbd>'), 'WorkbenchSidebar must not hardcode Ctrl K');
  assert.ok(!shell.includes('展开侧栏（Ctrl B）'), 'AgentShell must use platform modifier for sidebar toggle');
  assert.ok(!side.includes('收起侧栏（Ctrl B）'), 'Agent Sidebar must use platform modifier for collapse toggle');
});

test('W54-22: AgentShell suppresses alarming blind-spot badge on untouched blank sessions and supports toggle-to-close', () => {
  const shell = readRel('apps/frontend/components/agent/AgentShell.tsx');
  assert.ok(shell.includes('!(light.overall === 0 && messages.length === 0 && !projectId)'));
  assert.ok(shell.includes("panel === 'overview' ? closePanel() : go('overview')"));
  assert.ok(shell.includes("panel === 'services' ? closePanel() : go('services')"));
});

test('W54-23: Composer hides slash command hint during normal prose entry', () => {
  const src = readRel('apps/frontend/components/agent/Composer.tsx');
  assert.ok(src.includes('value.length > 20'));
});

test('W54-24: AgentShell panel resize syncs --panel-w + --dock-panel in RAF, hides on fixed modes, and computes dynamic reset', () => {
  const shell = readRel('apps/frontend/components/agent/AgentShell.tsx');
  const deferred = readRel('apps/frontend/components/agent/ComposerDeferredControls.tsx');
  assert.ok(shell.includes('setPointerCapture'));
  assert.ok(shell.includes('onDoubleClick={resetResize}'));
  assert.ok(shell.includes('!artifactOpen && !inspecting'));
  assert.ok(shell.includes('defPanelW'));
  assert.ok(deferred.includes("panelEl.style.setProperty('--panel-w'"));
  assert.ok(deferred.includes("resolvedShell.style.setProperty('--dock-panel'"));
  assert.ok(deferred.includes('if (!moved) return;'));
  assert.ok(deferred.includes('window.requestAnimationFrame'));
  assert.ok(deferred.includes("window.addEventListener('pointercancel'"));
  assert.ok(deferred.includes('export function resetShellPanelResizeWidth'));
});

test('W54-25: docs/frontend-motion.md documents canonical Wave 54 tokens, RAF resize, and reduced-motion collapse', () => {
  const doc = readRel('docs/frontend-motion.md');
  assert.ok(doc.includes('DESIGN.md'));
  assert.ok(doc.includes('--motion-spatial'));
  assert.ok(doc.includes('requestAnimationFrame'));
  assert.ok(doc.includes('0.01ms'));
});

test('W54-26: GPT audit hardening locks atomic undo, non-expiring keyboard confirmations, theme cleanup ownership, and touch targets', () => {
  const lab = readRel('apps/frontend/components/analysis/SurveyLab.tsx');
  assert.ok(lab.includes('previousSnapshot'));
  assert.ok(lab.includes('interpretationHash'));
  assert.ok(!lab.includes('综合量表构念'), 'Unlinked reliability helper must not fabricate construct names');
  assert.ok(lab.includes('scaleSuggestions(mapping, dataset.identity)'));

  const xlsx = readRel('apps/frontend/components/analysis/SpreadsheetImportPanel.tsx');
  const sav = readRel('apps/frontend/components/analysis/SavImportPanel.tsx');
  assert.ok(xlsx.includes('queueMicrotask') && xlsx.includes('openRef'));
  assert.ok(sav.includes('queueMicrotask') && sav.includes('chooseRef'));

  for (const rel of [
    'apps/frontend/components/analysis/SurveyLab.tsx',
    'apps/frontend/components/analysis/QuestionnaireMapping.tsx',
    'apps/frontend/components/hosted/HostedMembers.tsx',
    'apps/frontend/components/hosted/HostedInvites.tsx',
    'apps/frontend/components/hosted/HostedServices.tsx',
    'apps/frontend/components/defense/PitchRehearsal.tsx',
    'apps/frontend/components/agent/AgentWorkspace.tsx',
  ]) {
    const src = readRel(rel);
    assert.ok(!src.includes(', 4500)'), `Inline confirmation in ${rel} must not auto-expire after 4.5s`);
  }

  const kit = readRel('apps/frontend/components/workbench/shell-kit.tsx');
  assert.ok(kit.includes('if (activeThemeTransition === transition) { activeThemeTransition = null; delete root.dataset.themeTransition; }'));
  assert.ok(kit.includes('nav.addEventListener("animationend", sync)'));

  const designer = readRel('apps/frontend/components/silicon/PanelDesigner.tsx');
  assert.ok(designer.includes('setPreviousTemplate(null); update({ attributes })'));

  const wsCss = readRel('apps/frontend/components/agent/AgentWorkspace.module.css');
  assert.match(wsCss, /@media\s*\(\s*pointer:\s*coarse\s*\)[\s\S]*\.sessionConfirmDanger,\s*\.sessionConfirmCancel[\s\S]*min-height:\s*44px/);
});

test('W54-27: Wave 54 guard self-lock verifies >= 27 tests and zero focus traps', () => {
  const self = readRel('apps/frontend/tests/apple-motion-and-ux-simplicity-guard.test.mjs');
  const count = (self.match(/\btest\(/g) || []).length;
  assert.ok(count >= 27, `Expected >= 27 test blocks, found ${count}`);
  assert.ok(!/\btest\.(?:only|skip)\b/.test(self), 'Zero .only/.skip focus traps permitted');
});
