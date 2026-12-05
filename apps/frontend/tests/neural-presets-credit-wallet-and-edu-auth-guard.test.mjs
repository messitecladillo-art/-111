import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import * as shared from '../../../packages/evi-x-shared/src/index.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SERVICES_REL = 'components/hosted/HostedServices.tsx';
const SERVICES_CSS_REL = 'components/hosted/HostedServices.module.css';
const LOGIN_REL = 'components/hosted/HostedLogin.tsx';
const MEMBERS_REL = 'components/hosted/HostedMembers.tsx';
const SERVICES_PAGE_REL = 'app/services/page.tsx';
const SELF_REL = 'tests/neural-presets-credit-wallet-and-edu-auth-guard.test.mjs';

const servicesSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SERVICES_REL), 'utf8');
const servicesCss = fs.readFileSync(path.join(FRONTEND_ROOT, SERVICES_CSS_REL), 'utf8');
const loginSrc = fs.readFileSync(path.join(FRONTEND_ROOT, LOGIN_REL), 'utf8');
const membersSrc = fs.readFileSync(path.join(FRONTEND_ROOT, MEMBERS_REL), 'utf8');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const BANNED_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|Q\/A|Track\s*[12]|Prompt)\b|算子|沙盒|提示词|大模型|兜底/u;

const USER_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
const ADVISOR_USER_ID = '55555555-5555-4555-8555-555555555555';
const TEAM_A = '11111111-1111-4111-8111-111111111111';
const TEAM_B = '22222222-2222-4222-8222-222222222222';
const SVC_FRONTIER = '66666666-6666-4666-8666-666666666666';
const SVC_CORE = '77777777-7777-4777-8777-777777777777';
const SVC_HUMANIZER = '88888888-8888-4888-8888-888888888888';
const SVC_CRITIC = '99999999-9999-4999-8999-999999999999';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const sameDeps = (a, b) => Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

class HostedApiError extends Error {
  constructor(status, code = 'request_failed', message = `HTTP ${status}`) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const cssProxy = new Proxy({}, { get: (_, prop) => String(prop) });

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(nodes);
  return [node, ...nodes(node.props?.children)];
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

function byTestId(tree, id) {
  return nodes(tree).find(n => n.props?.['data-testid'] === id) ?? null;
}

function compileTsx(relPath) {
  const raw = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  return ts.transpileModule(raw, {
    fileName: relPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
}

function mountHosted(relPath, { props = {}, onRequest, onMutate, routingMock, sessionUser = { id: USER_ID, email: 'leader@pku.edu.cn' }, confirmResult = true } = {}) {
  let cells = [];
  let cursor = 0;
  let queued = [];
  let dirty = true;
  let tree = null;
  let alive = true;
  const timers = new Set();
  const dispatchedEvents = [];
  const navigated = [];

  const hooks = {
    useState(initial) {
      const at = cursor++;
      if (!cells[at]) cells[at] = { value: typeof initial === 'function' ? initial() : initial };
      return [
        cells[at].value,
        next => {
          if (!alive) return;
          const val = typeof next === 'function' ? next(cells[at].value) : next;
          if (!Object.is(val, cells[at].value)) {
            cells[at].value = val;
            dirty = true;
          }
        },
      ];
    },
    useRef(initial) {
      const at = cursor++;
      return (cells[at] ??= { current: initial });
    },
    useMemo(fn, deps) {
      const at = cursor++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        cells[at] = { value: fn(), deps };
      }
      return cells[at].value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const at = cursor++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        const prev = cells[at];
        cells[at] = { deps };
        queued.push(() => {
          prev?.cleanup?.();
          cells[at].cleanup = fn();
        });
      }
    },
  };
  hooks.useLayoutEffect = hooks.useEffect;

  const jsx = (type, values, key) => ({ type, props: values ?? {}, key: key ?? null });
  const requests = [];
  const mutations = [];
  const focusCalls = [];

  const auth = {
    session: sessionUser
      ? { authenticated: true, user: sessionUser, csrfToken: 'csrf-tok-1', mode: 'local_test' }
      : { authenticated: false, mode: 'local_test' },
    loading: false,
    error: '',
    identityEpoch: 1,
    accept(nextSession) {
      auth.session = nextSession;
      dirty = true;
    },
    async refresh() {
      return auth.session;
    },
    announce() {},
    navigate(target) {
      navigated.push(target);
      return true;
    },
    async mutate(urlPath, body, method = 'POST') {
      mutations.push({ path: urlPath, body, method });
      if (onMutate) return onMutate(urlPath, body, method);
      throw new HostedApiError(404, 'not_found', '未配置模拟写接口');
    },
  };

  const apiClientMock = {
    HostedApiError,
    errorMessage: err => (err instanceof Error ? err.message : '请求失败'),
    async hostedRequest(urlPath, options = {}) {
      requests.push({ path: urlPath, options });
      if (onRequest) return onRequest(urlPath, options);
      throw new HostedApiError(404, 'not_found', '未找到资源');
    },
  };

  const hostedFrameMock = {
    LoginRequired: ({ children }) => children,
    HostedReceipt: ({ text, tone }) => (text ? jsx('p', { role: tone === 'alert' ? 'alert' : 'status', 'data-receipt': tone || 'info', children: text }) : null),
  };

  const defaultRoutingMock = routingMock ?? {
    defaultService: null,
    stagePrefs: {},
    setDefaultModelPreference(owner, svcId) {
      defaultRoutingMock.defaultService = { owner, svcId };
    },
    setStageModelPreference(owner, step, svcId) {
      defaultRoutingMock.stagePrefs[step] = { owner, svcId };
    },
  };

  const imports = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/dynamic': {
      __esModule: true,
      default: (_loader, opts) => {
        const Comp = p => jsx('ModelRoutingSettingsStub', p);
        Comp.loading = opts?.loading;
        return Comp;
      },
    },
    '@evix/shared': shared,
    './api-client': apiClientMock,
    './HostedSession': { useHostedSession: () => auth },
    './HostedFrame': hostedFrameMock,
    './HostedServices.module.css': cssProxy,
    '@/components/motion/useWorkspaceMotion': {
      useContentReveal: () => ({ current: null }),
      useKeyedListMotion: () => ({ current: null }),
    },
    '@/lib/agent/model-routing': defaultRoutingMock,
  };

  const customSetTimeout = (fn, ms = 0) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const customClearTimeout = id => {
    timers.delete(id);
    clearTimeout(id);
  };

  const boxExports = {};
  const boxRequire = spec => {
    assert.ok(spec in imports, `Unexpected require(${spec}) in ${relPath}`);
    return imports[spec];
  };
  const boxWindow = {
    confirm: () => confirmResult,
    dispatchEvent(ev) {
      dispatchedEvents.push(ev);
    },
  };
  const boxDocument = {
    getElementById(id) {
      return {
        id,
        focus() {
          focusCalls.push(id);
        },
      };
    },
  };
  class BoxCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const evaluator = new Function(
    'exports',
    'require',
    'window',
    'document',
    'CustomEvent',
    'setTimeout',
    'clearTimeout',
    compileTsx(relPath),
  );
  evaluator(boxExports, boxRequire, boxWindow, boxDocument, BoxCustomEvent, customSetTimeout, customClearTimeout);
  const Component = boxExports.default;

  function expand(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') {
      return expand(node.type(node.props ?? {}));
    }
    if (node.props?.children !== undefined) {
      return { ...node, props: { ...node.props, children: expand(node.props.children) } };
    }
    return node;
  }

  return {
    exports: boxExports,
    auth,
    requests,
    mutations,
    dispatchedEvents,
    navigated,
    focusCalls,
    routingMock: defaultRoutingMock,
    get tree() {
      return tree;
    },
    update(nextProps) {
      props = { ...props, ...nextProps };
      dirty = true;
    },
    async settle() {
      for (let cycle = 0; cycle < 35; cycle += 1) {
        cursor = 0;
        dirty = false;
        tree = expand(Component(props));
        const effects = queued;
        queued = [];
        for (const run of effects) run();
        await tick();
        if (!dirty && queued.length === 0 && timers.size === 0) return;
      }
    },
    unmount() {
      alive = false;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      for (const c of cells) c?.cleanup?.();
    },
  };
}

const servicesExports = mountHosted(SERVICES_REL);
servicesExports.unmount();
const loginExports = mountHosted(LOGIN_REL);
loginExports.unmount();
const membersExports = mountHosted(MEMBERS_REL, { props: { teamId: TEAM_A, role: 'viewer' } });
membersExports.unmount();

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
    }
  }
  return out;
}

function resolveLocalModule(fromRelPath, specifier) {
  let base = null;
  if (specifier.startsWith('@/')) base = path.join(FRONTEND_ROOT, specifier.slice(2));
  else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    base = path.resolve(path.dirname(path.join(FRONTEND_ROOT, fromRelPath)), specifier);
  } else return null;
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

// ============================================================================
// Group 1: Pure SaaS Parsers, Sanitizers & Schema Contracts (W46-01..W46-12)
// ============================================================================

test('W46-01: FALLBACK_NEURAL_PRESETS defines all 5 verified EVI-X specialist models with valid ServiceCapabilities', () => {
  const { FALLBACK_NEURAL_PRESETS } = servicesExports.exports;
  assert.equal(FALLBACK_NEURAL_PRESETS.length, 5);
  assert.deepEqual(
    FALLBACK_NEURAL_PRESETS.map(p => p.shortTag),
    ['EVI-X-Core-14B', 'Critic-v2', 'Writer-v3', 'Humanizer', 'Silicon-14B'],
  );
  for (const p of FALLBACK_NEURAL_PRESETS) {
    assert.ok(p.serviceCapabilities.length >= 1);
    assert.ok(p.recommendedMaxOutputTokens >= 128 && p.recommendedMaxOutputTokens <= 4096);
  }
});

test('W46-02: sanitizePresetCopy strips forbidden brackets and normalizes private engineering terms', () => {
  const { sanitizePresetCopy } = servicesExports.exports;
  const cleaned = sanitizePresetCopy('【测试】大模型腔分类器 · 提示词与兜底 BYOK');
  assert.doesNotMatch(cleaned, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(cleaned, BANNED_JARGON_RE);
  assert.match(cleaned, /生成式模型/u);
});

test('W46-03: parseNeuralPresetsPayload parses EvixNeuralModelPresets/v1, filters zero-capability scorers, and clamps tokens', () => {
  const { parseNeuralPresetsPayload } = servicesExports.exports;
  const parsed = parseNeuralPresetsPayload({
    schema: 'EvixNeuralModelPresets/v1',
    presets: [
      {
        presetId: 'evix-core-14b-flagship',
        displayName: 'EVI-X-Core-14B 旗舰',
        vllmServedModelName: 'evix-core-14b',
        roleBinding: 'all_roles',
        recommendedMaxOutputTokens: 8192,
        serviceCapabilities: ['research', 'questionnaire', 'report', 'defense'],
        provenanceWarning: null,
      },
      {
        presetId: 'evix-reranker-v2-m3',
        displayName: '精排器',
        vllmServedModelName: 'evix-reranker-v2-m3',
        serviceCapabilities: [],
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].shortTag, 'EVI-X-Core-14B');
  assert.equal(parsed[0].recommendedMaxOutputTokens, 4096);
  assert.equal(parseNeuralPresetsPayload(null).length, 5);
});

test('W46-04: parseHybridPlanPayload extracts frontier + specialist role bindings and falls back cleanly', () => {
  const { parseHybridPlanPayload } = servicesExports.exports;
  const parsed = parseHybridPlanPayload({
    plan: {
      default: { alternative: { model: 'evix-core-14b' } },
      roles: { reviewer: { model: 'evix-critic-v2-14b' } },
      steps: {
        'survey.design_questionnaire': { model: 'evix-core-14b' },
        'writing.draft_report': { model: 'evix-humanizer-14b' },
      },
      siliconPretest: { model: 'evix-silicon-14b' },
    },
  });
  assert.equal(parsed.defaultAlternativeModel, 'evix-core-14b');
  assert.equal(parsed.questionnaireModel, 'evix-core-14b');
  assert.equal(parsed.reportDraftModel, 'evix-humanizer-14b');
  assert.equal(parsed.reviewerModel, 'evix-critic-v2-14b');
  assert.equal(parsed.siliconModel, 'evix-silicon-14b');
  assert.equal(parseHybridPlanPayload('invalid').reviewerModel, 'evix-critic-v2-14b');
});

test('W46-05: parseManagedStatusPayload enforces https:// on managedVllmBaseUrl and reads fallback status', () => {
  const { parseManagedStatusPayload } = servicesExports.exports;
  const secure = parseManagedStatusPayload({
    schema: 'ManagedComputeStatus/v1',
    managedVllmConfigured: true,
    managedVllmBaseUrl: 'https://vllm.evix.edu.cn/v1',
    fallbackConfigured: true,
    fallbackProvider: 'deepseek',
    multiLoraEnabled: true,
    availablePresets: ['evix-core-14b', 'evix-critic-v2-14b'],
  });
  assert.equal(secure.vllmConfigured, true);
  assert.equal(secure.managedVllmBaseUrl, 'https://vllm.evix.edu.cn/v1');
  assert.equal(secure.fallbackConfigured, true);
  assert.equal(secure.availablePresets.length, 2);

  const insecure = parseManagedStatusPayload({ managedVllmConfigured: true, managedVllmBaseUrl: 'http://127.0.0.1:8000/v1' });
  assert.equal(insecure.managedVllmBaseUrl, '', 'Non-HTTPS base URL must not be auto-populated');
});

test('W46-06: parseTeamsPayload accepts all 5 team roles including advisor without throwing', () => {
  const { parseTeamsPayload } = servicesExports.exports;
  const teams = parseTeamsPayload({
    teams: [
      { id: TEAM_A, name: '正大杯一队', role: 'owner' },
      { id: TEAM_B, name: '指导项目组', role: 'advisor' },
    ],
  });
  assert.equal(teams.length, 2);
  assert.equal(teams[1].role, 'advisor');
});

test('W46-07: parseCreditWalletPayload parses nested and flat wallet payloads and computes availableCredits', () => {
  const { parseCreditWalletPayload } = servicesExports.exports;
  const w1 = parseCreditWalletPayload(
    { wallet: { team_id: TEAM_A, plan_tier: 'season_pass', balance_credits: 1200, reserved_credits: 150 } },
    TEAM_A,
  );
  assert.equal(w1.planTier, 'season_pass');
  assert.equal(w1.planLabel, '国赛冲奖季卡');
  assert.equal(w1.balanceCredits, 1200);
  assert.equal(w1.reservedCredits, 150);
  assert.equal(w1.availableCredits, 1050);
  assert.equal(parseCreditWalletPayload({ planTier: 'campus_trial' }, TEAM_A), null);
});

test('W46-08: isEduCnEmail validates Chinese university .edu.cn domains and blocks domain spoofing', () => {
  const { isEduCnEmail } = loginExports.exports;
  assert.equal(isEduCnEmail('student@pku.edu.cn'), true);
  assert.equal(isEduCnEmail('  Team2026@Mail.Tsinghua.EDU.CN '), true);
  assert.equal(isEduCnEmail('prof@edu.cn'), true);
  assert.equal(isEduCnEmail('attacker@edu.cn.evil.com'), false);
  assert.equal(isEduCnEmail('attacker@notedu.cn'), false);
  assert.equal(isEduCnEmail('@pku.edu.cn'), false);
  assert.equal(isEduCnEmail('bad space@pku.edu.cn'), false);
});

test('W46-09: parseAdmissionPolicy handles camelCase, snake_case, and fail-closed defaults', () => {
  const { parseAdmissionPolicy } = loginExports.exports;
  assert.deepEqual(parseAdmissionPolicy({ allowEduCnSelfSignup: true, defaultTrialCredits: 200 }), {
    allowEduCnSelfSignup: true,
    defaultTrialCredits: 200,
  });
  assert.deepEqual(parseAdmissionPolicy({ allow_edu_cn_self_signup: 1, default_team_trial_credits: 300 }), {
    allowEduCnSelfSignup: true,
    defaultTrialCredits: 300,
  });
  assert.deepEqual(parseAdmissionPolicy(null), { allowEduCnSelfSignup: false, defaultTrialCredits: 0 });
});

test('W46-10: parseTeamMember validates advisor role using strict @evix/shared invariants while rejecting invalid records', () => {
  const { parseTeamMember } = membersExports.exports;
  const advisor = parseTeamMember({ userId: ADVISOR_USER_ID, email: 'prof@zju.edu.cn', role: 'advisor' });
  assert.deepEqual(advisor, { userId: ADVISOR_USER_ID, email: 'prof@zju.edu.cn', role: 'advisor' });
  const editor = parseTeamMember({ userId: OTHER_USER_ID, email: 'member@zju.edu.cn', role: 'editor' });
  assert.equal(editor.role, 'editor');
  assert.throws(() => parseTeamMember({ userId: 'not-a-uuid', email: 'prof@zju.edu.cn', role: 'advisor' }));
  assert.throws(() => parseTeamMember({ userId: ADVISOR_USER_ID, email: 'prof@zju.edu.cn', role: 'superadmin' }));
  assert.throws(() => parseTeamMember({ userId: ADVISOR_USER_ID, email: 'prof@zju.edu.cn', role: 'advisor', extra: 1 }));
});

test('W46-11: parseTeamMembersResponse accepts both { members } and { members, maxMembers: 6 } receipts', () => {
  const { parseTeamMembersResponse } = membersExports.exports;
  const rowsA = parseTeamMembersResponse({
    members: [{ userId: USER_ID, email: 'owner@pku.edu.cn', role: 'owner' }],
  });
  assert.equal(rowsA.length, 1);
  const rowsB = parseTeamMembersResponse({
    members: [
      { userId: USER_ID, email: 'owner@pku.edu.cn', role: 'owner' },
      { userId: ADVISOR_USER_ID, email: 'advisor@pku.edu.cn', role: 'advisor' },
    ],
    maxMembers: 6,
  });
  assert.equal(rowsB.length, 2);
  assert.equal(rowsB[1].role, 'advisor');
  assert.throws(() => parseTeamMembersResponse({ members: [], maxMembers: 0 }));
});

test('W46-12: EXTENDED_ROLE_LABELS maps advisor to 指导教师 and preserves all 4 @evix/shared labels', () => {
  const { EXTENDED_ROLE_LABELS } = membersExports.exports;
  assert.equal(EXTENDED_ROLE_LABELS.owner, '负责人');
  assert.equal(EXTENDED_ROLE_LABELS.editor, '编辑成员');
  assert.equal(EXTENDED_ROLE_LABELS.reviewer, '复核成员');
  assert.equal(EXTENDED_ROLE_LABELS.viewer, '只读成员');
  assert.equal(EXTENDED_ROLE_LABELS.advisor, '指导教师');
});

// ============================================================================
// Group 2: HostedServices.tsx VM Interactive Execution (W46-13..W46-24)
// ============================================================================

test('W46-13: HostedServices degrades silently with 0 alerts when optional SaaS endpoints return 404', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404, 'not_found', '接口未启用');
    },
  });
  await host.settle();
  assert.ok(byTestId(host.tree, 'team-credit-wallet-card'));
  assert.ok(byTestId(host.tree, 'hybrid-plan-card'));
  assert.ok(byTestId(host.tree, 'neural-presets-shelf'));
  const alerts = nodes(host.tree).filter(n => n.props?.role === 'alert');
  assert.equal(alerts.length, 0, '404 on optional SaaS discovery endpoints must not raise error alerts');
  host.unmount();
});

test('W46-14: HostedServices hydrates neural-presets, hybrid-plan, managed-status, teams, and credits wallet', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/services/neural-presets') {
        return {
          schema: 'EvixNeuralModelPresets/v1',
          presets: servicesExports.exports.FALLBACK_NEURAL_PRESETS,
        };
      }
      if (urlPath === '/api/services/hybrid-plan') {
        return {
          plan: {
            default: { alternative: { model: 'evix-core-14b' } },
            roles: { reviewer: { model: 'evix-critic-v2-14b' } },
            steps: {
              'survey.design_questionnaire': { model: 'evix-core-14b' },
              'writing.draft_report': { model: 'evix-humanizer-14b' },
            },
            siliconPretest: { model: 'evix-silicon-14b' },
          },
        };
      }
      if (urlPath === '/api/services/managed-status') {
        return {
          managedVllmConfigured: true,
          managedVllmBaseUrl: 'https://vllm.evix.edu.cn/v1',
          fallbackConfigured: true,
        };
      }
      if (urlPath === '/api/teams') {
        return { teams: [{ id: TEAM_A, name: '华东赛区一队', role: 'owner' }] };
      }
      if (urlPath === `/api/teams/${TEAM_A}/credits`) {
        return {
          wallet: {
            teamId: TEAM_A,
            planTier: 'campus_trial',
            balanceCredits: 200,
            reservedCredits: 15,
            availableCredits: 185,
          },
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const walletCard = byTestId(host.tree, 'team-credit-wallet-card');
  assert.match(textOf(walletCard), /185/u);
  assert.match(textOf(walletCard), /200/u);
  assert.match(textOf(walletCard), /15/u);
  assert.match(textOf(host.tree), /平台托管专精多适配器节点在线/u);
  host.unmount();
});

test('W46-15: Selecting EVI-X-Core-14B preset calls POST /api/services/neural-presets/config and populates compatible service form', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/services/managed-status') {
        return { managedVllmConfigured: true, managedVllmBaseUrl: 'https://vllm.evix.edu.cn/v1' };
      }
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body) {
      if (urlPath === '/api/services/neural-presets/config') {
        return {
          presetId: body.presetId,
          serviceConfig: {
            label: 'EVI-X-Core-14B 专精旗舰',
            provider: 'compatible',
            baseUrl: body.baseUrl,
            model: 'evix-core-14b',
            maxOutputTokens: 4096,
            capabilities: ['research', 'questionnaire', 'report', 'defense'],
          },
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const btn = byTestId(host.tree, 'preset-apply-evix-core-14b-flagship');
  assert.ok(btn);
  await btn.props.onClick();
  await host.settle();

  assert.equal(host.mutations.length, 1);
  assert.equal(host.mutations[0].path, '/api/services/neural-presets/config');
  assert.equal(host.mutations[0].body.presetId, 'evix-core-14b-flagship');
  const inputs = nodes(host.tree).filter(n => n.type === 'input');
  assert.ok(inputs.some(i => i.props.value === 'EVI-X-Core-14B 专精旗舰'));
  assert.ok(inputs.some(i => i.props.value === 'evix-core-14b'));
  assert.ok(inputs.some(i => i.props.value === 'https://vllm.evix.edu.cn/v1'));
  host.unmount();
});

test('W46-16: Selecting Critic-v2, Writer-v3, and Humanizer presets populates exact model IDs & token caps even offline', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  for (const [presetId, expectedModel, expectedTokens] of [
    ['evix-critic-v2-14b-grpo', 'evix-critic-v2-14b', '1536'],
    ['evix-writer-v3-14b-grpo', 'evix-writer-v3-14b', '3072'],
    ['evix-humanizer-14b-grpo', 'evix-humanizer-14b', '2048'],
  ]) {
    await byTestId(host.tree, `preset-apply-${presetId}`).props.onClick();
    await host.settle();
    const inputs = nodes(host.tree).filter(n => n.type === 'input');
    assert.ok(inputs.some(i => i.props.value === expectedModel), `Expected model ${expectedModel}`);
    assert.ok(inputs.some(i => i.props.value === expectedTokens), `Expected tokens ${expectedTokens}`);
  }
  host.unmount();
});

test('W46-17: Selecting Silicon-14B preset populates 256-token pretest profile and displays provenance warning', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  await byTestId(host.tree, 'preset-apply-evix-silicon-14b').props.onClick();
  await host.settle();

  const inputs = nodes(host.tree).filter(n => n.type === 'input');
  assert.ok(inputs.some(i => i.props.value === 'evix-silicon-14b'));
  assert.ok(inputs.some(i => i.props.value === '256'));
  assert.match(textOf(host.tree), /严禁冒充一手真实抽样数据/u);
  host.unmount();
});

test('W46-18: Clicking apply-hybrid-plan-btn with zero saved services prompts user on connections tab without throwing', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  await byTestId(host.tree, 'apply-hybrid-plan-btn').props.onClick();
  await host.settle();
  assert.match(textOf(host.tree), /请先在服务接入页保存至少一项模型服务/u);
  host.unmount();
});

test('W46-19: Clicking apply-hybrid-plan-btn binds frontier default and specialist stage preferences and switches to routing tab', async () => {
  const savedServices = [
    { id: SVC_FRONTIER, label: 'DeepSeek 主干', provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', maxOutputTokens: 2048, capabilities: ['research', 'questionnaire', 'report', 'defense'], revision: 1 },
    { id: SVC_CORE, label: 'Core-14B', provider: 'compatible', baseUrl: 'https://vllm.evix.edu.cn/v1', model: 'evix-core-14b', maxOutputTokens: 4096, capabilities: ['research', 'questionnaire', 'report', 'defense'], revision: 1 },
    { id: SVC_HUMANIZER, label: 'Humanizer-14B', provider: 'compatible', baseUrl: 'https://vllm.evix.edu.cn/v1', model: 'evix-humanizer-14b', maxOutputTokens: 2048, capabilities: ['report'], revision: 1 },
    { id: SVC_CRITIC, label: 'Critic-v2', provider: 'compatible', baseUrl: 'https://vllm.evix.edu.cn/v1', model: 'evix-critic-v2-14b', maxOutputTokens: 1536, capabilities: ['report', 'defense'], revision: 1 },
  ];
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: savedServices };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  await byTestId(host.tree, 'apply-hybrid-plan-btn').props.onClick();
  await host.settle();

  assert.equal(host.routingMock.defaultService?.svcId, SVC_FRONTIER);
  assert.equal(host.routingMock.stagePrefs['survey.questionnaire']?.svcId, SVC_CORE);
  assert.equal(host.routingMock.stagePrefs['report.draft']?.svcId, SVC_HUMANIZER);
  assert.equal(host.routingMock.stagePrefs['report.revision']?.svcId, SVC_CRITIC);
  const routingPanel = nodes(host.tree).find(n => n.props?.id === 'model-routing-panel');
  assert.equal(routingPanel.props.hidden, false);
  host.unmount();
});

test('W46-20: Switching selected team in wallet card reloads /api/teams/:id/credits for the target team', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/teams') {
        return {
          teams: [
            { id: TEAM_A, name: '一队', role: 'owner' },
            { id: TEAM_B, name: '二队', role: 'editor' },
          ],
        };
      }
      if (urlPath === `/api/teams/${TEAM_A}/credits`) {
        return { teamId: TEAM_A, planTier: 'campus_trial', balanceCredits: 200, reservedCredits: 0 };
      }
      if (urlPath === `/api/teams/${TEAM_B}/credits`) {
        return { teamId: TEAM_B, planTier: 'season_pass', balanceCredits: 1500, reservedCredits: 50 };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();
  assert.match(textOf(byTestId(host.tree, 'team-credit-wallet-card')), /200/u);

  const teamSelect = nodes(byTestId(host.tree, 'team-credit-wallet-card')).find(n => n.type === 'select');
  teamSelect.props.onChange({ target: { value: TEAM_B } });
  await host.settle();

  assert.match(textOf(byTestId(host.tree, 'team-credit-wallet-card')), /1450/u);
  assert.match(textOf(byTestId(host.tree, 'team-credit-wallet-card')), /国赛冲奖季卡/u);
  host.unmount();
});

test('W46-21: Redeeming a season pass voucher posts { code, idempotencyKey }, updates wallet tier & credits, and clears input', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/teams') return { teams: [{ id: TEAM_A, name: '冲金赛队', role: 'owner' }] };
      if (urlPath === `/api/teams/${TEAM_A}/credits`) {
        return { teamId: TEAM_A, planTier: 'campus_trial', balanceCredits: 200, reservedCredits: 0 };
      }
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body) {
      if (urlPath === `/api/teams/${TEAM_A}/credits/redeem`) {
        assert.equal(body.code, 'SEASON-2026-GOLD');
        assert.equal(typeof body.idempotencyKey, 'string');
        return {
          wallet: {
            teamId: TEAM_A,
            planTier: 'season_pass',
            balanceCredits: 2200,
            reservedCredits: 0,
            availableCredits: 2200,
          },
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  byTestId(host.tree, 'redeem-code-input').props.onChange({ target: { value: '  SEASON-2026-GOLD  ' } });
  await host.settle();

  const redeemForm = nodes(byTestId(host.tree, 'team-credit-wallet-card')).find(n => n.type === 'form');
  await redeemForm.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.equal(byTestId(host.tree, 'redeem-code-input').props.value, '');
  assert.match(textOf(byTestId(host.tree, 'team-credit-wallet-card')), /2200/u);
  assert.match(textOf(byTestId(host.tree, 'team-credit-wallet-card')), /国赛冲奖季卡/u);
  assert.match(textOf(host.tree), /赛季激活码核销成功/u);
  host.unmount();
});

test('W46-22: Failed voucher redemption surfaces alert receipt and preserves typed code for correction', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/teams') return { teams: [{ id: TEAM_A, name: '冲金赛队', role: 'owner' }] };
      if (urlPath === `/api/teams/${TEAM_A}/credits`) {
        return { teamId: TEAM_A, planTier: 'campus_trial', balanceCredits: 200, reservedCredits: 0 };
      }
      throw new HostedApiError(404);
    },
    onMutate() {
      throw new HostedApiError(422, 'invalid_redeem_code', '激活码无效或已过期。');
    },
  });
  await host.settle();

  byTestId(host.tree, 'redeem-code-input').props.onChange({ target: { value: 'EXPIRED-CODE' } });
  await host.settle();

  const redeemForm = nodes(byTestId(host.tree, 'team-credit-wallet-card')).find(n => n.type === 'form');
  await redeemForm.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.equal(byTestId(host.tree, 'redeem-code-input').props.value, 'EXPIRED-CODE');
  const alertNode = nodes(host.tree).find(n => n.props?.role === 'alert');
  assert.match(textOf(alertNode), /激活码无效或已过期/u);
  host.unmount();
});

test('W46-23: Saving a personal model service dispatches evix:model-services-updated without breaking existing CRUD', async () => {
  const servicesList = [];
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: servicesList };
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body, method) {
      if (urlPath === '/api/services' && method === 'POST') {
        const created = {
          id: SVC_FRONTIER,
          label: body.label,
          provider: body.provider,
          baseUrl: body.baseUrl,
          model: body.model,
          maxOutputTokens: body.maxOutputTokens,
          capabilities: body.capabilities,
          revision: 1,
        };
        servicesList.push(created);
        return created;
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const connPanel = nodes(host.tree).find(n => n.props?.id === 'model-connections-panel');
  const inputs = nodes(connPanel).filter(n => n.type === 'input');
  inputs[0].props.onChange({ target: { value: '个人研究服务' } });
  inputs[1].props.onChange({ target: { value: 'gpt-4o-mini' } });
  inputs[2].props.onChange({ target: { value: 'sk-secret-test-key' } });
  await host.settle();

  const freshConnPanel = nodes(host.tree).find(n => n.props?.id === 'model-connections-panel');
  const mainForm = nodes(freshConnPanel).find(n => n.type === 'form');
  await mainForm.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.equal(servicesList.length, 1);
  assert.ok(host.dispatchedEvents.some(ev => ev.type === 'evix:model-services-updated'));
  host.unmount();
});

test('W46-24: WAI-ARIA tablist keyboard navigation switches between connections and routing tabs and moves focus', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const tablist = nodes(host.tree).find(n => n.props?.role === 'tablist');
  tablist.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  await host.settle();
  assert.ok(host.focusCalls.includes('model-routing-tab'));

  const nextTablist = nodes(host.tree).find(n => n.props?.role === 'tablist');
  nextTablist.props.onKeyDown({ key: 'Home', preventDefault() {} });
  await host.settle();
  assert.ok(host.focusCalls.includes('model-connections-tab'));
  host.unmount();
});

// ============================================================================
// Group 3: HostedLogin.tsx & HostedMembers.tsx VM Interactive Execution (W46-25..W46-34)
// ============================================================================

test('W46-25: HostedLogin renders academic-integrity-pledge by default and hides edu banner when self-signup is disabled', async () => {
  const host = mountHosted(LOGIN_REL, {
    sessionUser: null,
    onRequest() {
      return { allowEduCnSelfSignup: false, defaultTrialCredits: 0 };
    },
  });
  await host.settle();

  assert.ok(byTestId(host.tree, 'academic-integrity-pledge'));
  assert.equal(byTestId(host.tree, 'edu-cn-admission-banner'), null);
  assert.match(textOf(byTestId(host.tree, 'academic-integrity-pledge')), /绝不冒充真实受访者一手抽样数据/u);
  host.unmount();
});

test('W46-26: HostedLogin displays edu-cn-admission-banner and trial credits when allowEduCnSelfSignup is enabled', async () => {
  const host = mountHosted(LOGIN_REL, {
    sessionUser: null,
    onRequest(urlPath) {
      if (urlPath === '/api/auth/admission-policy') {
        return { allowEduCnSelfSignup: true, defaultTrialCredits: 200 };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const banner = byTestId(host.tree, 'edu-cn-admission-banner');
  assert.ok(banner);
  assert.match(textOf(banner), /\.edu\.cn/u);
  assert.match(textOf(banner), /200/u);
  host.unmount();
});

test('W46-27: Entering a .edu.cn email under self-signup policy omits inviteCode and shows campus OTP notice', async () => {
  const host = mountHosted(LOGIN_REL, {
    sessionUser: null,
    onRequest(urlPath, opts) {
      if (urlPath === '/api/auth/admission-policy') {
        return { allowEduCnSelfSignup: true, defaultTrialCredits: 200 };
      }
      if (urlPath === '/api/auth/code' && opts.method === 'POST') {
        assert.deepEqual(opts.body, { email: 'captain@fudan.edu.cn' });
        return { challengeId: 'chal-edu-1' };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const emailInput = nodes(host.tree).find(n => n.type === 'input' && n.props.type === 'email');
  emailInput.props.onChange({ target: { value: 'Captain@Fudan.edu.cn' } });
  await host.settle();
  assert.match(textOf(host.tree), /已识别 \.edu\.cn 高校邮箱，可免填/u);

  const sendForm = nodes(host.tree).find(n => n.type === 'form');
  await sendForm.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.match(textOf(host.tree), /已识别高校 \.edu\.cn 邮箱，验证码已发送/u);
  host.unmount();
});

test('W46-28: Non-.edu.cn email login sends inviteCode and completes 6-digit OTP verification to /projects', async () => {
  const host = mountHosted(LOGIN_REL, {
    sessionUser: null,
    onRequest(urlPath, opts) {
      if (urlPath === '/api/auth/admission-policy') return { allowEduCnSelfSignup: true, defaultTrialCredits: 200 };
      if (urlPath === '/api/auth/code') {
        assert.deepEqual(opts.body, { email: 'guest@example.com', inviteCode: 'INV-2026-ABCD' });
        return { challengeId: 'chal-std-2' };
      }
      if (urlPath === '/api/auth/verify') {
        assert.deepEqual(opts.body, { challengeId: 'chal-std-2', code: '654321' });
        return {
          authenticated: true,
          mode: 'local_test',
          csrfToken: 'csrf-verified',
          user: { id: USER_ID, email: 'guest@example.com' },
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const textInputs = nodes(host.tree).filter(n => n.type === 'input' && n.props.type !== 'checkbox');
  textInputs[0].props.onChange({ target: { value: 'guest@example.com' } });
  textInputs[1].props.onChange({ target: { value: 'INV-2026-ABCD' } });
  await host.settle();

  await nodes(host.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await host.settle();

  const forms = nodes(host.tree).filter(n => n.type === 'form');
  assert.equal(forms.length, 2);
  const otpInput = nodes(forms[1]).find(n => n.type === 'input');
  otpInput.props.onChange({ target: { value: '654321' } });
  await host.settle();

  const updatedForms = nodes(host.tree).filter(n => n.type === 'form');
  await updatedForms[1].props.onSubmit({ preventDefault() {} });
  await host.settle();
  assert.deepEqual(host.navigated, ['/projects']);
  host.unmount();
});

test('W46-29: Unchecking academic-integrity-pledge disables code request and blocks submission with alert', async () => {
  const host = mountHosted(LOGIN_REL, { sessionUser: null });
  await host.settle();

  const emailInput = nodes(host.tree).find(n => n.type === 'input' && n.props.type === 'email');
  emailInput.props.onChange({ target: { value: 'student@pku.edu.cn' } });
  const pledgeCheckbox = nodes(byTestId(host.tree, 'academic-integrity-pledge')).find(n => n.type === 'input' && n.props.type === 'checkbox');
  pledgeCheckbox.props.onChange({ target: { checked: false } });
  await host.settle();

  const submitBtn = nodes(host.tree).find(n => n.type === 'button' && n.props.type === 'submit');
  assert.equal(submitBtn.props.disabled, true);

  await nodes(host.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await host.settle();
  const alertNode = nodes(host.tree).find(n => n.props?.role === 'alert');
  assert.match(textOf(alertNode), /学术诚信与一手数据真实性承诺/u);
  host.unmount();
});

test('W46-30: HostedMembers renders advisor role label 指导教师 from { members, maxMembers: 6 } receipt', async () => {
  const host = mountHosted(MEMBERS_REL, {
    props: { teamId: TEAM_A, role: 'owner' },
    onRequest(urlPath) {
      if (urlPath === `/api/teams/${TEAM_A}/members`) {
        return {
          maxMembers: 6,
          members: [
            { userId: USER_ID, email: 'leader@pku.edu.cn', role: 'owner' },
            { userId: ADVISOR_USER_ID, email: 'advisor@pku.edu.cn', role: 'advisor' },
          ],
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  assert.match(textOf(host.tree), /团队成员（2\/6 席）/u);
  assert.match(textOf(host.tree), /advisor@pku\.edu\.cn/u);
  assert.match(textOf(host.tree), /指导教师/u);
  host.unmount();
});

test('W46-31: HostedMembers allows owner to add a faculty advisor (role="advisor") via POST /api/teams/:id/members', async () => {
  const memberRows = [{ userId: USER_ID, email: 'leader@pku.edu.cn', role: 'owner' }];
  const host = mountHosted(MEMBERS_REL, {
    props: { teamId: TEAM_A, role: 'owner' },
    onRequest(urlPath) {
      if (urlPath === `/api/teams/${TEAM_A}/members`) return { members: memberRows, maxMembers: 6 };
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body, method) {
      if (urlPath === `/api/teams/${TEAM_A}/members` && method === 'POST') {
        assert.deepEqual(body, { email: 'prof.wang@tsinghua.edu.cn', role: 'advisor' });
        const added = { userId: ADVISOR_USER_ID, email: body.email, role: 'advisor' };
        memberRows.push(added);
        return added;
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const roleSelect = nodes(host.tree).find(n => n.type === 'select');
  const optionValues = nodes(roleSelect).filter(n => n.type === 'option').map(o => o.props.value);
  assert.ok(optionValues.includes('advisor'), 'Role select must include advisor option');

  const emailInput = nodes(host.tree).find(n => n.type === 'input' && n.props.type === 'email');
  emailInput.props.onChange({ target: { value: 'Prof.Wang@Tsinghua.edu.cn' } });
  roleSelect.props.onChange({ target: { value: 'advisor' } });
  await host.settle();

  await nodes(host.tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.equal(memberRows.length, 2);
  assert.match(textOf(host.tree), /已添加指导教师权限/u);
  host.unmount();
});

test('W46-32: HostedMembers rendered for role="advisor" displays non-owner notice and issues zero member list requests', async () => {
  const host = mountHosted(MEMBERS_REL, {
    props: { teamId: TEAM_A, role: 'advisor' },
  });
  await host.settle();

  assert.equal(host.requests.length, 0);
  assert.match(textOf(host.tree), /你的角色是指导教师/u);
  host.unmount();
});

test('W46-33: HostedMembers enforces 6-member ceiling and disables form controls when full', async () => {
  const sixMembers = Array.from({ length: 6 }, (_, idx) => ({
    userId: `${idx + 1}1111111-1111-4111-8111-111111111111`,
    email: `m${idx}@pku.edu.cn`,
    role: idx === 0 ? 'owner' : idx === 5 ? 'advisor' : 'editor',
  }));
  const host = mountHosted(MEMBERS_REL, {
    props: { teamId: TEAM_A, role: 'owner' },
    onRequest() {
      return { members: sixMembers, maxMembers: 6 };
    },
  });
  await host.settle();

  const submitBtn = nodes(host.tree).find(n => n.type === 'button' && n.props.type === 'submit');
  assert.equal(submitBtn.props.disabled, true);
  assert.match(textOf(submitBtn), /已达 6 人上限/u);
  host.unmount();
});

test('W46-34: HostedMembers revokes advisor seat via DELETE while keeping owner seat protected', async () => {
  let rows = [
    { userId: USER_ID, email: 'leader@pku.edu.cn', role: 'owner' },
    { userId: ADVISOR_USER_ID, email: 'advisor@pku.edu.cn', role: 'advisor' },
  ];
  const host = mountHosted(MEMBERS_REL, {
    props: { teamId: TEAM_A, role: 'owner' },
    onRequest() {
      return { members: rows, maxMembers: 6 };
    },
    onMutate(urlPath, _body, method) {
      if (urlPath === `/api/teams/${TEAM_A}/members/${ADVISOR_USER_ID}` && method === 'DELETE') {
        rows = rows.filter(r => r.userId !== ADVISOR_USER_ID);
        return undefined;
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const revokeBtns = nodes(host.tree).filter(n => n.type === 'button' && textOf(n) === '撤销权限');
  assert.equal(revokeBtns.length, 1, 'Owner row must not render a revoke button');
  await revokeBtns[0].props.onClick();
  await host.settle();
  assert.equal(rows.length, 2, 'First click arms inline two-step confirmation without revoking immediately');
  const confirmBtns = nodes(host.tree).filter(n => n.type === 'button' && textOf(n) === '确认撤销');
  assert.equal(confirmBtns.length, 1, 'Inline confirm button appears after first click');
  await confirmBtns[0].props.onClick();
  await host.settle();
  assert.equal(rows.length, 1);
  host.unmount();
});

// ============================================================================
// Group 4: Bundle Closure, WCAG, CSS Forced-Colors, TypeScript & Hygiene Guards (W46-35..W46-44)
// ============================================================================

test('W46-35: /services severs synchronous reachability to ModelRoutingSettings, model-routing.ts, and research-stages.ts', () => {
  const closure = traceClosure(SERVICES_PAGE_REL);
  for (const deferred of [
    'components/agent/ModelRoutingSettings.tsx',
    'lib/agent/model-routing.ts',
    'lib/agent/research-stages.ts',
  ]) {
    assert.equal(
      closure.has(deferred),
      false,
      `/services must load ${deferred} asynchronously to keep route bundle well below 682 KB`,
    );
  }
});

test('W46-36: Core routes (/agent, /workspace, /preflight, /) incur 0.0 KB synchronous impact from HostedServices/Login/Members', () => {
  for (const routeEntry of [
    'app/agent/page.tsx',
    'app/workspace/page.tsx',
    'app/preflight/page.tsx',
    'app/page.tsx',
  ]) {
    const closure = traceClosure(routeEntry);
    for (const hostedTarget of [SERVICES_REL, LOGIN_REL, MEMBERS_REL]) {
      assert.equal(closure.has(hostedTarget), false, `${routeEntry} must not synchronously reach ${hostedTarget}`);
    }
  }
});

test('W46-37: All form controls and buttons across HostedServices, HostedLogin, and HostedMembers enforce WCAG labels and explicit button types', () => {
  for (const [rel, src] of [
    [SERVICES_REL, servicesSrc],
    [LOGIN_REL, loginSrc],
    [MEMBERS_REL, membersSrc],
  ]) {
    const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node, insideLabel) {
      let nextInsideLabel = insideLabel;
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(sf) === 'label') {
        nextInsideLabel = true;
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        if (tag === 'button') {
          assert.ok(
            attrs.get('type') === '"button"' || attrs.get('type') === '"submit"',
            `${rel} <button> must declare explicit type="button" or type="submit"`,
          );
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          assert.ok(
            nextInsideLabel || attrs.has('aria-label') || attrs.has('aria-labelledby'),
            `${rel} <${tag}> must be wrapped in <label> or declare aria-label`,
          );
        }
      }
      ts.forEachChild(node, child => visit(child, nextInsideLabel));
    }
    visit(sf, false);
  }
});

test('W46-38: HostedServices.module.css enforces zero hex colors, prefers-reduced-motion, and forced-colors high-contrast rules', () => {
  assert.doesNotMatch(servicesCss, HEX_COLOR_RE, 'HostedServices.module.css must not use raw hex colors');
  assert.match(servicesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u);
  assert.match(servicesCss, /@media\s*\(forced-colors:\s*active\)/u);
  for (const cls of ['.saasCard', '.presetShelf', '.presetItem', '.tierBadge', '.planTable']) {
    const idx = servicesCss.indexOf('@media (forced-colors: active)');
    assert.ok(idx > 0 && servicesCss.slice(idx).includes(cls), `forced-colors block must cover ${cls}`);
  }
});

test('W46-39: Every styles.<className> referenced in HostedServices.tsx exists in HostedServices.module.css', () => {
  const definedClasses = new Set([...servicesCss.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)\b/gu)].map(m => m[1]));
  const usedClasses = [...servicesSrc.matchAll(/\bstyles\.([a-zA-Z][a-zA-Z0-9_-]*)\b/gu)].map(m => m[1]);
  assert.ok(usedClasses.length >= 25);
  for (const cls of usedClasses) {
    assert.equal(definedClasses.has(cls), true, `Missing .${cls} in HostedServices.module.css`);
  }
});

test('W46-40: Zero forbidden brackets, raw hex colors, empty data-testid, or private tech jargon across all 4 production files', () => {
  for (const [rel, src] of [
    [SERVICES_REL, servicesSrc],
    [SERVICES_CSS_REL, servicesCss],
    [LOGIN_REL, loginSrc],
    [MEMBERS_REL, membersSrc],
  ]) {
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} contains forbidden brackets`);
    assert.doesNotMatch(src, HEX_COLOR_RE, `${rel} contains raw hex color`);
    assert.doesNotMatch(src, BANNED_JARGON_RE, `${rel} contains banned engineering jargon`);
    assert.doesNotMatch(src, /data-testid\s*=\s*["']\s*["']/u, `${rel} contains empty data-testid`);
    assert.doesNotMatch(src, /\bp\s*=\s*0\.0+\b/iu, `${rel} contains p=0.000`);
  }
});

test('W46-41: Frozen @evix/shared ROLE_LABELS remains 4-role pristine while HostedMembers extends advisor at component boundary', () => {
  assert.deepEqual(Object.keys(shared.ROLE_LABELS).sort(), ['editor', 'owner', 'reviewer', 'viewer']);
  assert.equal('advisor' in membersExports.exports.EXTENDED_ROLE_LABELS, true);
});

test('W46-42: Pure UTF-8 without BOM and pure LF line endings across all 5 Wave 46 files', () => {
  for (const rel of [SERVICES_REL, SERVICES_CSS_REL, LOGIN_REL, MEMBERS_REL, SELF_REL]) {
    const buf = fs.readFileSync(path.join(FRONTEND_ROOT, rel));
    const text = buf.toString('utf8');
    assert.equal(text.charCodeAt(0) === 0xfeff, false, `${rel} must not contain BOM`);
    assert.equal(text.includes('\r'), false, `${rel} must use pure LF (crlf=false)`);
  }
});

test('W46-43: TypeScript compiler reports 0 syntactic/semantic diagnostics across HostedServices, HostedLogin, and HostedMembers', () => {
  const configPath = path.join(FRONTEND_ROOT, 'tsconfig.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, FRONTEND_ROOT);
  const targets = [SERVICES_REL, LOGIN_REL, MEMBERS_REL].map(rel => path.resolve(FRONTEND_ROOT, rel));
  // CI runs this before Next generates next-env.d.ts. Load the framework's ambient types from tsconfig.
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

test('W46-44: CI-FE-59 self-lock guarantees >= 40 runtime test(...) blocks and zero focus/skip modifiers', () => {
  const selfSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SELF_REL), 'utf8');
  assert.equal(/^\s*test\s*\.\s*(?:only|skip)\s*\(/mu.test(selfSrc), false, 'Suite must not contain focus/skip modifiers');
  const count = [...selfSrc.matchAll(/^\s*test\s*\(/gmu)].length;
  assert.ok(count >= 45, `Expected >= 45 tests (>= 40 requirement), found ${count}`);
});

test('W46-45: Live /login LoginClient.tsx and /agent StudioPanel.tsx forward .edu.cn admission, integrity pledge, and advisor comment cloud props', () => {
  const loginClientSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app/login/LoginClient.tsx'), 'utf8');
  assert.match(loginClientSrc, /data-testid="edu-cn-admission-banner"/u);
  assert.match(loginClientSrc, /data-testid="academic-integrity-pledge"/u);
  assert.match(loginClientSrc, /\/api\/auth\/admission-policy/u);
  assert.doesNotMatch(loginClientSrc, FORBIDDEN_BRACKETS_RE);
  assert.equal(loginClientSrc.includes('\r'), false, 'LoginClient.tsx must use pure LF');

  const studioPanelSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'components/agent/studios/StudioPanel.tsx'), 'utf8');
  assert.match(studioPanelSrc, /<SteeringAnnotationStudio[\s\S]*?projectId=\{projectId\}[\s\S]*?signedIn=\{signedIn\}[\s\S]*?csrfToken=\{csrfToken\}/u);
  assert.equal(studioPanelSrc.includes('\r'), false, 'StudioPanel.tsx must use pure LF');
});
