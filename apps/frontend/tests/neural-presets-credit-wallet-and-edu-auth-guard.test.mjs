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
const BRAIN_ROUTE_REL = 'app/api/agent/brain/route.ts';
const SELF_REL = 'tests/neural-presets-credit-wallet-and-edu-auth-guard.test.mjs';

const servicesSrc = fs.readFileSync(path.join(FRONTEND_ROOT, SERVICES_REL), 'utf8');
const servicesCss = fs.readFileSync(path.join(FRONTEND_ROOT, SERVICES_CSS_REL), 'utf8');
const loginSrc = fs.readFileSync(path.join(FRONTEND_ROOT, LOGIN_REL), 'utf8');
const membersSrc = fs.readFileSync(path.join(FRONTEND_ROOT, MEMBERS_REL), 'utf8');
const brainRouteSrc = fs.readFileSync(path.join(FRONTEND_ROOT, BRAIN_ROUTE_REL), 'utf8');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const BANNED_JARGON_RE =
  /\b(?:ReAct|DAG|EpistemicGraph|BYOK|Bento|Atypica|Q\/A|Track\s*[12]|Prompt)\b|算子|沙盒|提示词|大模型|兜底/u;
const ZERO_LORA_LEAKAGE_RE =
  /(\blora\b|multilora|多适配器|evix-(?:core|critic|writer|humanizer|silicon)|(?:core|silicon|humanizer)-14b|critic-v2|writer-v3)/iu;

const USER_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
const ADVISOR_USER_ID = '55555555-5555-4555-8555-555555555555';
const TEAM_A = '11111111-1111-4111-8111-111111111111';
const TEAM_B = '22222222-2222-4222-8222-222222222222';
const SVC_FRONTIER = '66666666-6666-4666-8666-666666666666';
const SVC_MANAGED_STD = '77777777-7777-4777-8777-777777777777';
const SVC_MANAGED_FLAGSHIP = '88888888-8888-4888-8888-888888888888';
const SVC_LAB_NODE = '99999999-9999-4999-8999-999999999999';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const sameDeps = (a, b) => Boolean(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

class HostedApiError extends Error {
  constructor(status, code = 'request_failed', message = `HTTP ${status}`) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const cssProxy = new Proxy({}, { get: (_, prop) => (prop === '__esModule' ? false : String(prop)) });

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

function loadBrainRoute({ env = {}, fetchImpl } = {}) {
  const code = compileTsx(BRAIN_ROUTE_REL);
  const routeExports = {};
  const routeImports = {
    'next/server': {
      NextResponse: {
        json(data, init = {}) {
          return new Response(JSON.stringify(data), {
            status: init.status ?? 200,
            headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
          });
        },
      },
    },
    '@/lib/agent/tools-schema': {
      AGENT_TOOL_SPECS: [],
      toOpenAiToolDefinitions: () => [],
      validateToolAction: () => null,
    },
    '@/lib/agent/local-gateway-policy': {
      localGatewayAllowed: () => true,
      boundedGatewayJson: async req => req.json(),
    },
  };
  const routeRequire = spec => {
    assert.ok(spec in routeImports, `Unexpected require(${spec}) in ${BRAIN_ROUTE_REL}`);
    return routeImports[spec];
  };
  const fn = new Function('exports', 'require', 'process', 'fetch', code);
  fn(routeExports, routeRequire, { env }, fetchImpl ?? (async () => { throw new Error('Unexpected fetch'); }));
  return routeExports;
}

// ============================================================================
// Group 1: Pure SaaS Parsers, Sanitizers & Schema Contracts (W46-01..W46-12)
// ============================================================================

test('W46-01: HostedServices removes 5-adapter preset/hybrid exports and exposes opaque managed-compute & wallet parsers', () => {
  const exp = servicesExports.exports;
  assert.equal('FALLBACK_NEURAL_PRESETS' in exp, false);
  assert.equal('parseNeuralPresetsPayload' in exp, false);
  assert.equal('parseHybridPlanPayload' in exp, false);
  assert.equal(typeof exp.sanitizePresetCopy, 'function');
  assert.equal(typeof exp.parseManagedStatusPayload, 'function');
  assert.equal(typeof exp.parseTeamsPayload, 'function');
  assert.equal(typeof exp.parseCreditWalletPayload, 'function');
});

test('W46-02: sanitizePresetCopy strips forbidden brackets and normalizes private engineering terms', () => {
  const { sanitizePresetCopy } = servicesExports.exports;
  const cleaned = sanitizePresetCopy('【测试】大模型腔分类器 · 提示词与兜底 BYOK');
  assert.doesNotMatch(cleaned, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(cleaned, BANNED_JARGON_RE);
  assert.match(cleaned, /生成式模型/u);
});

test('W46-03: brain/route.ts defaults managed vLLM upstream to evix-core-14b, masks only isManagedGateway responses, and preserves custom user models verbatim', async () => {
  assert.match(brainRouteSrc, /export\s+const\s+runtime\s*=\s*['"]nodejs['"]/u);
  assert.equal(brainRouteSrc.includes('publicModelLabel'), false, 'Substring-based publicModelLabel must be removed');

  // 1. Default managed vLLM (only BASE_URL + API_KEY): GET masks to evix-managed-standard,
  //    POST sends real evix-core-14b upstream while returning evix-managed-standard publicly.
  let defaultUpstreamUrl = '';
  let defaultUpstreamModel = '';
  const defaultRoute = loadBrainRoute({
    env: {
      EVIX_MANAGED_VLLM_BASE_URL: 'https://vllm.evix.edu.cn/v1',
      EVIX_MANAGED_VLLM_API_KEY: 'sk-vllm',
    },
    fetchImpl: async (url, init) => {
      defaultUpstreamUrl = String(url);
      defaultUpstreamModel = JSON.parse(String(init.body)).model;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '方法核查完成。' } }], usage: { prompt_tokens: 12, completion_tokens: 9 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  const defaultGet = await (await defaultRoute.GET(new Request('http://127.0.0.1:3180/api/agent/brain'))).json();
  assert.equal(defaultGet.available, true);
  assert.equal(defaultGet.model, 'evix-managed-standard');

  const defaultPostRes = await defaultRoute.POST(
    new Request('http://127.0.0.1:3180/api/agent/brain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: '核查抽样框设计', context: { stage: 'design' } }),
    }),
  );
  const defaultPostBody = await defaultPostRes.json();
  assert.equal(defaultPostBody.ok, true);
  assert.equal(defaultUpstreamUrl, 'https://vllm.evix.edu.cn/v1/chat/completions');
  assert.equal(defaultUpstreamModel, 'evix-core-14b');
  assert.equal(defaultPostBody.model, 'evix-managed-standard');

  // 2. Explicit custom user model containing the substring "lora" (floral-survey) must NEVER be masked.
  let customUpstreamUrl = '';
  let customUpstreamModel = '';
  const customRoute = loadBrainRoute({
    env: {
      EVIX_MANAGED_VLLM_BASE_URL: 'https://vllm.evix.edu.cn/v1',
      EVIX_MANAGED_VLLM_API_KEY: 'sk-vllm',
    },
    fetchImpl: async (url, init) => {
      customUpstreamUrl = String(url);
      customUpstreamModel = JSON.parse(String(init.body)).model;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '花卉调研问卷检验通过。' } }], usage: { prompt_tokens: 10, completion_tokens: 8 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  const customPostRes = await customRoute.POST(
    new Request('http://127.0.0.1:3180/api/agent/brain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: '校验花卉市场调研问卷信度',
        context: { stage: 'design' },
        custom: {
          apiKey: 'sk-user-key',
          preset: 'openai',
          model: 'ft:gpt-4o-mini:org:floral-survey:1',
        },
      }),
    }),
  );
  const customPostBody = await customPostRes.json();
  assert.equal(customPostBody.ok, true);
  assert.equal(customUpstreamUrl, 'https://api.openai.com/v1/chat/completions');
  assert.equal(customUpstreamModel, 'ft:gpt-4o-mini:org:floral-survey:1');
  assert.equal(customPostBody.model, 'ft:gpt-4o-mini:org:floral-survey:1');

  // 3. Explicit managed vLLM override still sends real configured model upstream while masking public responses.
  for (const internalModel of ['evix-core-14b', 'evix-critic-v2-14b', 'qwen-14b-lora-adapter']) {
    let upstreamModel = '';
    const maskedRoute = loadBrainRoute({
      env: {
        EVIX_MANAGED_VLLM_BASE_URL: 'https://vllm.evix.edu.cn/v1',
        EVIX_MANAGED_VLLM_API_KEY: 'sk-vllm',
        EVIX_MANAGED_VLLM_MODEL: internalModel,
      },
      fetchImpl: async (_url, init) => {
        upstreamModel = JSON.parse(String(init.body)).model;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '方法核查完成。' } }], usage: { prompt_tokens: 10, completion_tokens: 8 } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    const getBody = await (await maskedRoute.GET(new Request('http://127.0.0.1:3180/api/agent/brain'))).json();
    assert.equal(getBody.model, 'evix-managed-standard', `GET must mask ${internalModel}`);

    const postRes = await maskedRoute.POST(
      new Request('http://127.0.0.1:3180/api/agent/brain', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: '核查抽样框设计', context: { stage: 'design' } }),
      }),
    );
    const postBody = await postRes.json();
    assert.equal(postBody.ok, true);
    assert.equal(postBody.model, 'evix-managed-standard', `POST must mask ${internalModel}`);
    assert.equal(upstreamModel, internalModel, 'Upstream gateway call still receives real configured model');
  }

  // 4. Non-managed fallback/provider branches report their real provider model unmasked.
  const directProviderRoute = loadBrainRoute({
    env: {
      DEEPSEEK_API_KEY: 'sk-deepseek-direct',
      EVIX_BRAIN_MODEL: 'deepseek-chat',
    },
  });
  const directGet = await (await directProviderRoute.GET(new Request('http://127.0.0.1:3180/api/agent/brain'))).json();
  assert.equal(directGet.available, true);
  assert.equal(directGet.model, 'deepseek-chat');
});

test('W46-04: HostedServices uses inline EVI-X editorial duotone SVGs without importing EvixIcons or raw glyph symbols', () => {
  const staticImports = collectStaticValueImports(SERVICES_REL, servicesSrc);
  assert.equal(staticImports.some(spec => spec.includes('EvixIcons') || spec.includes('agent/icons')), false);
  assert.equal(servicesSrc.includes('⚡'), false, 'HostedServices must not render raw lightning emoji');
  assert.equal(servicesSrc.includes('>→<'), false, 'HostedServices must replace raw right arrow text with inline SVG');
  assert.equal(servicesSrc.includes('>↗<'), false, 'HostedServices must replace raw diagonal arrow text with inline SVG');
  assert.match(servicesSrc, /function ProviderGlyph\(/u);
  assert.match(servicesSrc, /color-mix\(in srgb, var\(--wb-accent\) 18%, transparent\)/u);
  assert.match(servicesSrc, /var\(--wb-gold-text, currentColor\)/u);
});

test('W46-05: parseManagedStatusPayload returns opaque managed compute status, preserves activeMode/vllmCircuitOpen, and strips legacy adapter/URL fields', () => {
  const { parseManagedStatusPayload } = servicesExports.exports;
  const parsed = parseManagedStatusPayload({
    schema: 'ManagedComputeStatus/v2',
    managedVllmConfigured: true,
    managedVllmBaseUrl: 'https://internal-vllm.evix.edu.cn/v1',
    fallbackConfigured: true,
    multiLoraEnabled: true,
    availablePresets: ['evix-core-14b'],
    managedPoolReady: true,
    isOperator: true,
    defaultTrialCredits: 240,
  });
  assert.deepEqual(parsed, {
    vllmConfigured: true,
    fallbackConfigured: true,
    managedPoolReady: true,
    activeMode: '',
    vllmCircuitOpen: false,
    isOperator: true,
    defaultTrialCredits: 240,
  });
  assert.equal('multiLoraEnabled' in parsed, false);
  assert.equal('managedVllmBaseUrl' in parsed, false);
  assert.equal('availablePresets' in parsed, false);

  const degraded = parseManagedStatusPayload({
    managedVllmConfigured: true,
    vllmCircuitOpen: true,
    activeMode: 'degraded_vllm_cooldown',
    fallbackConfigured: false,
  });
  assert.equal(degraded.vllmConfigured, true);
  assert.equal(degraded.vllmCircuitOpen, true);
  assert.equal(degraded.activeMode, 'degraded_vllm_cooldown');
  assert.equal(degraded.fallbackConfigured, false);

  const snake = parseManagedStatusPayload({
    status: {
      managed_vllm_configured: false,
      fallback_configured: true,
      active_mode: 'fallback_pool',
      vllm_circuit_open: true,
      is_operator: false,
      default_trial_credits: 180,
    },
  });
  assert.deepEqual(snake, {
    vllmConfigured: false,
    fallbackConfigured: true,
    managedPoolReady: true,
    activeMode: 'fallback_pool',
    vllmCircuitOpen: true,
    isOperator: false,
    defaultTrialCredits: 180,
  });
  assert.deepEqual(parseManagedStatusPayload(null), {
    vllmConfigured: false,
    fallbackConfigured: false,
    managedPoolReady: false,
    activeMode: '',
    vllmCircuitOpen: false,
    isOperator: false,
    defaultTrialCredits: 0,
  });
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

test('W46-13: HostedServices degrades silently with 0 alerts on 404, omits removed preset/hybrid cards, and never calls legacy preset endpoints', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      throw new HostedApiError(404, 'not_found', '接口未启用');
    },
  });
  await host.settle();
  assert.ok(byTestId(host.tree, 'team-credit-wallet-card'));
  assert.equal(byTestId(host.tree, 'hybrid-plan-card'), null);
  assert.equal(byTestId(host.tree, 'neural-presets-shelf'), null);
  const paths = host.requests.map(r => r.path);
  assert.equal(paths.includes('/api/services/neural-presets'), false);
  assert.equal(paths.includes('/api/services/hybrid-plan'), false);
  assert.ok(paths.includes('/api/services/managed-status'));
  assert.ok(paths.includes('/api/teams'));
  const alerts = nodes(host.tree).filter(n => n.props?.role === 'alert');
  assert.equal(alerts.length, 0, '404 on optional SaaS discovery endpoints must not raise error alerts');
  host.unmount();
});

test('W46-14: HostedServices hydrates managed-status, teams, and credits wallet with opaque cluster copy and zero legacy requests', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/services/managed-status') {
        return {
          managedVllmConfigured: true,
          fallbackConfigured: true,
          managedPoolReady: true,
          isOperator: false,
          defaultTrialCredits: 200,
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

  const paths = host.requests.map(r => r.path);
  assert.equal(paths.includes('/api/services/neural-presets'), false);
  assert.equal(paths.includes('/api/services/hybrid-plan'), false);

  const walletCard = byTestId(host.tree, 'team-credit-wallet-card');
  assert.match(textOf(walletCard), /185/u);
  assert.match(textOf(walletCard), /200/u);
  assert.match(textOf(walletCard), /15/u);
  const fullText = textOf(host.tree);
  assert.match(fullText, /平台统一研究算力集群在线/u);
  assert.doesNotMatch(fullText, ZERO_LORA_LEAKAGE_RE);
  host.unmount();
});

test('W46-15: One-click managed compute provisioning posts /api/services/managed-provision and renders bespoke prism SVG card', async () => {
  const provisioned = [
    {
      id: SVC_MANAGED_STD,
      label: '平台标准研究算力',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'evix-managed-standard',
      maxOutputTokens: 2048,
      capabilities: ['research', 'questionnaire', 'report', 'defense'],
      revision: 1,
    },
    {
      id: SVC_MANAGED_FLAGSHIP,
      label: '平台国赛旗舰算力',
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'evix-managed-flagship',
      maxOutputTokens: 4096,
      capabilities: ['research', 'questionnaire', 'report', 'defense'],
      revision: 1,
    },
  ];
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/services/managed-status') return { vllmConfigured: true, managedPoolReady: true };
      throw new HostedApiError(404);
    },
    onMutate(urlPath) {
      if (urlPath === '/api/services/managed-provision') return { services: provisioned };
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const enableBtn = nodes(host.tree).find(n => n.type === 'button' && textOf(n).includes('一键启用平台托管算力'));
  assert.ok(enableBtn);
  await enableBtn.props.onClick();
  await host.settle();

  assert.equal(host.mutations[0]?.path, '/api/services/managed-provision');
  assert.ok(host.dispatchedEvents.some(ev => ev.type === 'evix:model-services-updated'));
  assert.match(textOf(host.tree), /已启用平台统一托管算力/u);
  assert.equal(nodes(host.tree).some(n => n.type === 'button' && textOf(n).includes('一键启用平台托管算力')), false);
  const marks = nodes(host.tree).filter(n => n.type === 'span' && n.props?.className === 'providerMark');
  assert.equal(marks.length, 2);
  for (const mark of marks) {
    assert.ok(nodes(mark).some(n => n.type === 'svg'), 'Managed service mark must render bespoke inline prism SVG');
    assert.equal(textOf(mark), '', 'Provider mark must not contain plain text or emoji characters');
  }
  host.unmount();
});

test('W46-16: Managed status displays cluster-online, pool-online, degraded-reconnecting, and wallet-ready copy accurately', async () => {
  for (const [payload, expectedPattern, forbiddenPattern] of [
    [{ managedVllmConfigured: true, fallbackConfigured: false }, /平台统一研究算力集群在线/u, null],
    [{ managedVllmConfigured: false, fallbackConfigured: true }, /平台统一算力池在线/u, /集群在线/u],
    [{ managedVllmConfigured: false, fallbackConfigured: false, managedPoolReady: true }, /平台统一算力池在线/u, /集群在线/u],
    [{ managedVllmConfigured: true, vllmCircuitOpen: true, fallbackConfigured: true }, /平台统一算力池在线/u, /集群在线/u],
    [
      { managedVllmConfigured: true, vllmCircuitOpen: true, activeMode: 'degraded_vllm_cooldown', fallbackConfigured: false },
      /平台研究算力节点正在重连恢复中/u,
      /集群在线/u,
    ],
    [{ managedVllmConfigured: false, fallbackConfigured: false, managedPoolReady: false }, /赛队算力钱包与按需计费已就绪/u, /集群在线/u],
  ]) {
    const host = mountHosted(SERVICES_REL, {
      onRequest(urlPath) {
        if (urlPath === '/api/services') return { services: [] };
        if (urlPath === '/api/services/managed-status') return payload;
        throw new HostedApiError(404);
      },
    });
    await host.settle();
    const rendered = textOf(host.tree);
    assert.match(rendered, expectedPattern);
    if (forbiddenPattern) assert.doesNotMatch(rendered, forbiddenPattern);
    assert.doesNotMatch(rendered, ZERO_LORA_LEAKAGE_RE);
    host.unmount();
  }
});

test('W46-17: Operator credit studio renders exclusively when isOperator is true and mints 12-digit vouchers', async () => {
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: [] };
      if (urlPath === '/api/services/managed-status') return { managedPoolReady: true, isOperator: true };
      if (urlPath === '/api/services/credit-vouchers') return { vouchers: [] };
      if (urlPath === '/api/teams') return { teams: [{ id: TEAM_A, name: '国赛一队', role: 'owner' }] };
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body) {
      if (urlPath === '/api/services/credit-vouchers') {
        assert.equal(body.creditsAmount, 1000);
        return { code: 'EVIX-2026-GOLD' };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  assert.match(textOf(host.tree), /发放充值激活码与赛队直接充值/u);
  const operatorSection = nodes(host.tree).find(n => n.props?.['aria-labelledby'] === 'operator-credit-studio-heading');
  const mintForm = nodes(operatorSection).find(n => n.type === 'form');
  await mintForm.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.match(textOf(host.tree), /EVIX-2026-GOLD/u);
  assert.match(textOf(host.tree), /已生成 1000 积分充值码/u);
  host.unmount();
});

test('W46-18: Institutional private-node form validates missing key, saves compatible node, and renders inline provider SVG glyphs', async () => {
  const saved = [];
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: saved };
      throw new HostedApiError(404);
    },
    onMutate(urlPath, body, method) {
      if (urlPath === '/api/services' && method === 'POST') {
        const row = {
          id: SVC_LAB_NODE,
          label: body.label,
          provider: body.provider,
          baseUrl: body.baseUrl,
          model: body.model,
          maxOutputTokens: body.maxOutputTokens,
          capabilities: body.capabilities,
          revision: 1,
        };
        saved.push(row);
        return row;
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const connPanel = nodes(host.tree).find(n => n.props?.id === 'model-connections-panel');
  const providerSelect = nodes(connPanel).find(n => n.type === 'select');
  providerSelect.props.onChange({ target: { value: 'compatible' } });
  await host.settle();

  const panelAfterSelect = nodes(host.tree).find(n => n.props?.id === 'model-connections-panel');
  const inputs = nodes(panelAfterSelect).filter(n => n.type === 'input' && n.props.type !== 'checkbox');
  inputs[0].props.onChange({ target: { value: '学院统计实验室节点' } });
  inputs[1].props.onChange({ target: { value: 'qwen-plus' } });
  inputs[3].props.onChange({ target: { value: 'https://lab.pku.edu.cn/v1' } });
  await host.settle();

  // Submitting without API key surfaces validation alert
  const formMissingKey = nodes(nodes(host.tree).find(n => n.props?.id === 'model-connections-panel')).find(n => n.type === 'form');
  await formMissingKey.props.onSubmit({ preventDefault() {} });
  await host.settle();
  assert.match(textOf(nodes(host.tree).find(n => n.props?.role === 'alert')), /首次保存需要填写访问密钥/u);

  // Supply API key and submit cleanly
  const inputsWithKey = nodes(nodes(host.tree).find(n => n.props?.id === 'model-connections-panel')).filter(
    n => n.type === 'input' && n.props.type !== 'checkbox',
  );
  inputsWithKey[2].props.onChange({ target: { value: 'sk-lab-node-secret' } });
  await host.settle();

  const formReady = nodes(nodes(host.tree).find(n => n.props?.id === 'model-connections-panel')).find(n => n.type === 'form');
  await formReady.props.onSubmit({ preventDefault() {} });
  await host.settle();

  assert.equal(saved.length, 1);
  assert.equal(saved[0].baseUrl, 'https://lab.pku.edu.cn/v1');
  const marks = nodes(host.tree).filter(n => n.type === 'span' && n.props?.className === 'providerMark');
  assert.equal(marks.length, 1);
  assert.ok(nodes(marks[0]).some(n => n.type === 'svg'));
  assert.equal(textOf(marks[0]), '');
  host.unmount();
});

test('W46-19: Credit ledger renders sanitized entries and tab switching opens ModelRoutingSettings for saved services', async () => {
  const savedServices = [
    { id: SVC_FRONTIER, label: 'DeepSeek 主干', provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', maxOutputTokens: 2048, capabilities: ['research', 'questionnaire', 'report', 'defense'], revision: 1 },
    { id: SVC_MANAGED_STD, label: '平台标准研究算力', provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'evix-managed-standard', maxOutputTokens: 2048, capabilities: ['research', 'questionnaire', 'report', 'defense'], revision: 1 },
  ];
  const host = mountHosted(SERVICES_REL, {
    onRequest(urlPath) {
      if (urlPath === '/api/services') return { services: savedServices };
      if (urlPath === '/api/teams') return { teams: [{ id: TEAM_A, name: '国赛一队', role: 'owner' }] };
      if (urlPath === `/api/teams/${TEAM_A}/credits`) {
        return {
          wallet: { teamId: TEAM_A, planTier: 'season_pass', balanceCredits: 1185, reservedCredits: 0, availableCredits: 1185 },
          recentEntries: [
            { id: 'led-1', kind: 'redeem', deltaCredits: 1000, note: '【季卡】核销充值', createdAt: '2026-05-01T08:00:00Z' },
            { id: 'led-2', kind: 'settle', deltaCredits: -15, note: '预测试模拟结算', createdAt: '2026-05-01T09:00:00Z' },
          ],
        };
      }
      throw new HostedApiError(404);
    },
  });
  await host.settle();

  const fullText = textOf(host.tree);
  assert.match(fullText, /\+1000/u);
  assert.match(fullText, /-15/u);
  assert.match(fullText, /季卡核销充值/u);
  assert.doesNotMatch(fullText, FORBIDDEN_BRACKETS_RE);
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

test('W46-38: HostedServices.module.css enforces zero hex colors, zero transition:all, provider SVG sizing, prefers-reduced-motion, and forced-colors high-contrast rules', () => {
  assert.doesNotMatch(servicesCss, HEX_COLOR_RE, 'HostedServices.module.css must not use raw hex colors');
  assert.doesNotMatch(servicesCss, /transition\s*:\s*all\b/iu, 'HostedServices.module.css must not use transition: all');
  assert.match(servicesCss, /\.providerMark\s+svg\s*\{[^}]*width:\s*18px;[^}]*height:\s*18px;/u);
  assert.match(servicesCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u);
  assert.match(servicesCss, /@media\s*\(forced-colors:\s*active\)/u);
  for (const cls of ['.saasCard', '.priceBoard', '.advancedGate', '.tierBadge', '.planTable']) {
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

test('W46-42: Pure UTF-8 without BOM and pure LF line endings across all owned Wave 46/59 files', () => {
  for (const rel of [SERVICES_REL, SERVICES_CSS_REL, LOGIN_REL, MEMBERS_REL, BRAIN_ROUTE_REL, SELF_REL]) {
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

test('W46-46: Repo-wide Zero-LoRA-Leakage CI guard verifies zero adapter/14B identifiers across client/UI modules in apps/frontend/{app,components,lib}', () => {
  const walk = (dir, acc = []) => {
    if (!fs.existsSync(dir)) return acc;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, acc);
      else if (entry.isFile() && /\.(?:ts|tsx|css|mjs|js)$/u.test(entry.name)) acc.push(full);
    }
    return acc;
  };
  const files = ['app', 'components', 'lib'].flatMap(sub => walk(path.join(FRONTEND_ROOT, sub)));
  assert.ok(files.length >= 100, `Expected >= 100 frontend source files, scanned ${files.length}`);
  const leaks = [];
  for (const full of files) {
    const rel = path.relative(FRONTEND_ROOT, full).replace(/\\/gu, '/');
    if (rel === BRAIN_ROUTE_REL) continue;
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (ZERO_LORA_LEAKAGE_RE.test(lines[i])) {
        leaks.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(leaks, [], `Zero-LoRA-Leakage guard caught forbidden identifiers:\n${leaks.join('\n')}`);
});

test('W46-47: Degraded vLLM-only circuit-open status preserves activeMode/vllmCircuitOpen and renders reconnecting copy instead of cluster online', async () => {
  const { parseManagedStatusPayload } = servicesExports.exports;
  const payload = {
    managedVllmConfigured: true,
    vllmCircuitOpen: true,
    activeMode: 'degraded_vllm_cooldown',
    fallbackConfigured: false,
  };
  const parsed = parseManagedStatusPayload(payload);
  assert.equal(parsed.activeMode, 'degraded_vllm_cooldown');
  assert.equal(parsed.vllmCircuitOpen, true);
  assert.equal(parsed.vllmConfigured, true);
  assert.equal(parsed.fallbackConfigured, false);

  for (const statusBody of [
    payload,
    { managedVllmConfigured: true, vllmCircuitOpen: true, fallbackConfigured: false },
  ]) {
    const host = mountHosted(SERVICES_REL, {
      onRequest(urlPath) {
        if (urlPath === '/api/services') return { services: [] };
        if (urlPath === '/api/services/managed-status') return statusBody;
        throw new HostedApiError(404);
      },
    });
    await host.settle();
    const rendered = textOf(host.tree);
    assert.match(rendered, /平台研究算力节点正在重连恢复中/u);
    assert.equal(rendered.includes('集群在线'), false, 'Degraded circuit-open state must not display 集群在线');
    assert.doesNotMatch(rendered, ZERO_LORA_LEAKAGE_RE);
    host.unmount();
  }
});

test('W46-48: POST /api/agent/brain masks managed vLLM 4xx/5xx error messages (zero internal model ID leak) while preserving custom user error diagnostics', async () => {
  for (const [status, expectedCode, expectedMsg] of [
    [404, 'provider_rejected', '平台研究算力通道暂时繁忙或维护中，请稍后重试。'],
    [401, 'authentication_failed', '平台研究算力鉴权维护中，请稍后重试或联系管理员。'],
    [403, 'authentication_failed', '平台研究算力鉴权维护中，请稍后重试或联系管理员。'],
    [429, 'rate_limited', '当前平台研究算力请求较忙，请稍候片刻再试。'],
    [503, 'provider_outcome_unknown', '平台研究算力通道暂时繁忙或维护中，请稍后重试。'],
  ]) {
    const route = loadBrainRoute({
      env: {
        EVIX_MANAGED_VLLM_BASE_URL: 'https://vllm.evix.edu.cn/v1',
        EVIX_MANAGED_VLLM_API_KEY: 'sk-vllm-secret',
      },
      fetchImpl: async () => new Response(
        JSON.stringify({ error: { message: 'The model evix-core-14b does not exist' } }),
        { status, headers: { 'content-type': 'application/json' } },
      ),
    });
    const res = await route.POST(
      new Request('http://127.0.0.1:3180/api/agent/brain', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: '检验问卷抽样框', context: { stage: 'design' } }),
      }),
    );
    assert.equal(res.status, 502);
    const rawText = await res.text();
    assert.equal(rawText.includes('evix-core-14b'), false, `Managed HTTP ${status} error must not leak evix-core-14b`);
    assert.equal(rawText.includes('sk-vllm-secret'), false, `Managed HTTP ${status} error must not leak API key`);
    const body = JSON.parse(rawText);
    assert.equal(body.ok, false);
    assert.equal(body.code, expectedCode);
    assert.equal(body.error, expectedMsg);
  }

  // Non-managed custom user service preserves scrubbed upstream error message for debugging
  const customRoute = loadBrainRoute({
    env: {
      EVIX_MANAGED_VLLM_BASE_URL: 'https://vllm.evix.edu.cn/v1',
      EVIX_MANAGED_VLLM_API_KEY: 'sk-vllm-secret',
    },
    fetchImpl: async () => new Response(
      JSON.stringify({ error: { message: 'Model my-custom-model rejected for sk-user-debug-key' } }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    ),
  });
  const customRes = await customRoute.POST(
    new Request('http://127.0.0.1:3180/api/agent/brain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        message: '检验问卷抽样框',
        context: { stage: 'design' },
        custom: { apiKey: 'sk-user-debug-key', preset: 'openai', model: 'my-custom-model' },
      }),
    }),
  );
  assert.equal(customRes.status, 502);
  const customBody = await customRes.json();
  assert.equal(customBody.ok, false);
  assert.equal(customBody.code, 'provider_rejected');
  assert.match(customBody.error, /my-custom-model/u);
  assert.match(customBody.error, /已脱敏/u);
  assert.equal(customBody.error.includes('sk-user-debug-key'), false);
});
