import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as shared from '../../../packages/evi-x-shared/src/index.ts';
import * as questionnaireMod from '../lib/questionnaire.ts';
import * as questionnaireLibrary from '../lib/questionnaire-library.ts';
import * as resultRegistration from '../lib/result-registration.ts';
import * as mapping from '../lib/questionnaire-mapping.ts';
import * as reportRun from '../lib/agent/report-run.ts';
import * as editorModel from '../lib/editor-model.ts';
import { parseDiagnosisBriefSource } from '../lib/diagnosis-actions.ts';
import { externalStoreHook, workbenchHookModule } from './helpers/workbench-test-harness.mjs';
import { questionnaireRepositoryModule, questionnairePersistence } from './helpers/questionnaire-repository.mjs';
import { questionnaireProposalRepositoryModule, questionnaireProposalContract } from './helpers/questionnaire-proposals.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
const nodes = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(nodes) : [node, ...nodes(node.props?.children)];
const label = node => node == null ? '' : Array.isArray(node) ? node.map(label).join('') : typeof node === 'object' ? label(node.props?.children) : String(node);
const moduleStub = name => ({ __esModule: true, default: name });
const projectA = '11111111-1111-4111-8111-111111111111';
const projectB = '22222222-2222-4222-8222-222222222222';
const ownerA = '33333333-3333-4333-8333-333333333333';
const ownerB = '44444444-4444-4444-8444-444444444444';
const versionId = '55555555-5555-4555-8555-555555555555';
const timestamp = '2026-10-20T08:00:00Z';

/**
 * Executes complete production host modules, their actual hook, and the actual
 * store. Child editors and network I/O are bounded at their public interfaces.
 * React DOM reconciliation, focus, and undo retention need browser acceptance.
 */
function mount(relative, { mocks = {}, props = {}, internal, globals = {}, windowExtras = {}, fallback = false } = {}) {
  let cells = [], cursor = 0, queued = [], dirty = true, tree, alive = true;
  const hooks = {
    useState(initial) {
      const at = cursor++;
      if (!cells[at]) cells[at] = { value: typeof initial === 'function' ? initial() : initial };
      return [cells[at].value, next => {
        if (!alive) return;
        next = typeof next === 'function' ? next(cells[at].value) : next;
        if (!Object.is(next, cells[at].value)) { cells[at].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const at = cursor++; return cells[at] ??= { current: initial }; },
    useMemo(fn, deps) { const at = cursor++; if (!cells[at] || !sameDeps(cells[at].deps, deps)) cells[at] = { value: fn(), deps }; return cells[at].value; },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
    useEffect(fn, deps) {
      const at = cursor++;
      if (!cells[at] || !sameDeps(cells[at].deps, deps)) {
        const previous = cells[at]; cells[at] = { deps };
        queued.push(() => { previous?.cleanup?.(); cells[at].cleanup = fn(); });
      }
    },
    cloneElement:(element,props)=>({...element,props:{...element.props,...props},key:props.key??element.key}),
    createContext: () => ({ Provider: 'ContextProvider' }),
    useContext: () => null,
  };
  hooks.useLayoutEffect = hooks.useEffect;
  hooks.useSyncExternalStore = externalStoreHook(hooks, () => { if (alive) dirty = true; });
  const jsx = (type, values, key) => ({ type, props: values ?? {}, key });
  const navContextMod = {
    WorkbenchNavProvider: 'ContextProvider',
    useWorkbenchNav: () => {
      const value = hooks.useContext(null);
      if (!value) throw Error('useWorkbenchNav must be used inside WorkbenchShell');
      return value;
    },
  };
  const imports = {
    '@/lib/result-registration': resultRegistration,
    '@/lib/agent/report-run':reportRun,
    '@/lib/editor-model':editorModel,
    '@/lib/agent/report-draft':{readReportDraft:()=>null,readReportVersions:()=>[],saveReportDraft(){},flushReportDraft:()=>true,archiveReportDraft:()=>true},
    react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/link': moduleStub('Link'),
    'next/dynamic': { __esModule: true, default: loader => {
      const path = loader.toString().match(/(?:require|import)\(["']([^"']+)["']\)/)?.[1];
      assert.ok(path, 'dynamic module path must be preserved');
      return path.split('/').at(-1);
    } },
    '@/components/workbench/useWorkbenchHandoffs': workbenchHookModule(hooks),
    './workbench/nav-context': navContextMod,
    '@/components/workbench/nav-context': navContextMod,
    ...mocks,
  };
  if (relative.endsWith('/HostedProject.tsx')) { imports['./questionnaire-repository'] = questionnaireRepositoryModule({ contract: imports['@/lib/topic-questionnaire-api'] }); imports['@/lib/questionnaire-persistence'] = questionnairePersistence; imports['./questionnaire-proposal-repository'] = questionnaireProposalRepositoryModule(); imports['@/lib/questionnaire-proposals'] = questionnaireProposalContract; }
  const window = { location: { pathname: props.projectId ? '/projects/' + props.projectId : '/workspace', hash: '' }, confirm: () => true, addEventListener() {}, removeEventListener() {}, scrollTo() {}, ...windowExtras };
  const code = ts.transpileModule(fs.readFileSync(new URL(relative, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const box = { exports: {}, require(name) {
    if (name in imports) return imports[name];
    assert.ok(fallback, `Unmocked host dependency: ${name}`);
    return moduleStub(name);
  }, window, console, crypto, structuredClone, JSON, queueMicrotask, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, document: { getElementById: () => null }, location: { reload() {} }, ...globals };
  vm.runInNewContext(code + (internal ? `\nexports.tested = ${internal};` : ''), box);
  const component = internal ? box.exports.tested : box.exports.default;
  return {
    get tree() { return tree; }, get window() { return box.window; },
    update(next) { props = { ...props, ...next }; },
    async settle() {
      for (let cycle = 0; cycle < 40; cycle++) {
        assert.ok(alive); cursor = 0; dirty = false; tree = component(props);
        const effects = queued; queued = []; effects.forEach(fn => fn()); await tick();
        if (!dirty && !queued.length) return;
      }
      throw Error('Host did not settle within 40 cycles');
    },
    unmount() { cells.forEach(cell => cell.cleanup?.()); alive = false; },
  };
}

function session() {
  const auth = { session: { user: { id: ownerA }, mode: 'local_test' }, identityEpoch: 1, getDraft() {}, cacheDraft() {}, setUnsaved() {}, mutate() { throw Error('Handoffs must not write to the cloud'); } };
  auth.isCurrentAccount = (id, epoch) => id === auth.session.user.id && epoch === auth.identityEpoch;
  return auth;
}
function platform(auth = session()) {
  return mount('../components/EviXPlatform.tsx', { fallback: true, mocks: {
    '@/components/hosted/HostedSession': { useHostedSession: () => auth },
    '@/data/control-plane-contract.generated': { PROJECT_STAGES: [], GATE_NAMES: [] },
  } });
}
function hosted({ auth = session(), projectId = projectA, role = 'owner', wrapper = false } = {}) {
  const design = shared.newQuestionnaire();
  const head = { id: versionId, projectId, revision: 1, design, updatedAt: timestamp };
  const requests = [];
  const screen = mount('../components/hosted/HostedProject.tsx', { fallback: true, internal: wrapper ? undefined : 'ProjectEditor', props: { projectId }, mocks: {
    '@evix/shared': shared, '@/lib/questionnaire-library': questionnaireLibrary, '@/lib/questionnaire-mapping': mapping,
    '@/lib/topic-questionnaire-api': { verifyTopicBindingReceipt: async value => value },
    './HostedSession': { useHostedSession: () => auth }, './HostedFrame': { LoginRequired: 'LoginRequired' },
    './silicon-runner': { serviceNames: () => new Map(), createSiliconRunner: () => null },
    '@/components/motion/useWorkspaceMotion': { useContentReveal: () => null, useKeyedListMotion: () => null },
    './api-client': { errorMessage: error => error.message, HostedApiError: class extends Error {}, hostedRequest: async path => {
      requests.push(path);
      if (path === '/api/services') return { services: [] };
      if (path.endsWith('/questionnaire')) return { questionnaire: head };
      if (path.endsWith('/topic-binding')) return { versionId, binding: null };
      if (path.endsWith('/questionnaire/versions')) return { versions: [], nextBeforeRevision: null };
      if (path.endsWith('/proposals')) return { proposals: [] };
      if (path.endsWith('/silicon-runs')) return {};
      return { project: { id: projectId, title: '合成边界验收', teamId: projectId, revision: 1, createdAt: timestamp }, membershipRole: role };
    } },
  } });
  return { screen, requests, auth, design };
}
function child(screen, type) {
  const found = nodes(screen.tree).find(node => node.type === type);
  assert.ok(found, `Missing ${type}`); return found;
}
async function open(screen, text) {
  const button = nodes(screen.tree).find(node => node.type === 'button' && label(node) === text);
  assert.ok(button, `Missing tab ${text}`); button.props.onClick(); await screen.settle();
}
const result = (id = 'same-business-id', title = '合成结果') => ({
  id, title, sourceName: '合成数据', sourceUrl: '', sourceHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
  classification: 'simulated', method: 'frequency', n: 2, total: 2, headers: ['类别', '频数'], rows: [['A', 2]], metrics: [], warnings: ['仅用于合成验收'],
});
const brief = title => ({ id: 'same-brief-id', input: { title, problem: '拟调查问题', decisionOwner: '拟联系负责人', population: '拟联系对象', geography: '武汉', stage: 'problem_framing', evidenceStatus: 'proposed' } });
const section = title => ({ id: 'same-section-id', title, body: '合成统计段落', source: '合成测试来源' });
const dataset = () => ({ id: 'same-dataset-id', name: '合成数据.csv', csv: '类别,频数\nA,2', origin: { kind: 'silicon' } });

test('local host keeps a newer result when a retained acknowledgement arrives, including repeated business IDs', async () => {
  const screen = platform(); await screen.settle();
  let panels = screen.tree.props.panels;
  panels.analysis.props.onResultSnapshot(result()); await screen.settle();
  const acknowledgeA = screen.tree.props.panels.editor.props.onResultHandled;
  const sent = result('same-business-id', '第二次发送');
  const figures=[{id:'shared-figure',series:[{values:[2]}]}],visualStyle={schema:'ProjectVisualStyle/v1',paletteId:'forest',version:3};
  screen.tree.props.panels.analysis.props.onResultSnapshot(sent,figures,visualStyle); await screen.settle();
  acknowledgeA(); await screen.settle();
  panels = screen.tree.props.panels;
  assert.equal(panels.editor.props.resultProposal.title, '第二次发送');
  assert.equal(screen.window.location.hash, 'editor');
  assert.deepEqual(panels.editor.props.resultFigures,figures);assert.deepEqual(panels.editor.props.resultVisualStyle,visualStyle);
  figures[0].series[0].values[0]=99;visualStyle.paletteId='blue';
  assert.equal(panels.editor.props.resultFigures[0].series[0].values[0],2);assert.equal(panels.editor.props.resultVisualStyle.paletteId,'forest');
  sent.rows[0][1] = 99;
  assert.equal(panels.editor.props.resultProposal.rows[0][1], 2);
  panels.editor.props.onResultHandled(); await screen.settle();
  assert.equal(screen.tree.props.panels.editor.props.resultProposal ?? null, null);
  acknowledgeA(); await screen.settle();
  assert.equal(screen.tree.props.panels.editor.props.resultProposal ?? null, null);
  screen.unmount();
});

test('diagnostic brief acknowledgement and invalidation are bound to the rendered delivery', async () => {
  const screen = platform(); await screen.settle();
  screen.tree.props.panels.diagnose.props.onBriefSource(brief('第一版')); await screen.settle();
  const oldConsume = screen.tree.props.panels.design.props.onBriefHandled;
  const oldSource = screen.tree.props.panels.diagnose.props.onBriefSource;
  const newer = brief('第二版');
  oldSource(newer); await screen.settle();
  oldConsume(); oldSource(null); await screen.settle();
  assert.equal(screen.tree.props.panels.design.props.briefSource.input.title, '第二版');
  newer.input.title = '发送后修改';
  assert.equal(screen.tree.props.panels.design.props.briefSource.input.title, '第二版');
  screen.tree.props.panels.diagnose.props.onBriefSource(null); await screen.settle();
  assert.equal(screen.tree.props.panels.design.props.briefSource ?? null, null);
  screen.unmount();
});

test('local design and dataset snapshots detach nested data and remain independent of pending messages', async () => {
  const screen = platform(); await screen.settle();
  const design = { design: shared.newQuestionnaire(), pending: false };
  screen.tree.props.panels.design.props.onSnapshot(design);
  screen.tree.props.panels.design.props.onAnalyze(design);
  const data = dataset();
  screen.tree.props.panels.silicon.props.onSendToAnalysis(data);
  const workspace = { name: '画布数据', sourceHash: 'c'.repeat(64), kind: 'simulated', table: { headers: ['x'], rows: [['2']] }, missingCodes: [], lineage: ['合成验收'] };
  screen.tree.props.panels.analysis.props.onDatasetChange(workspace); await screen.settle();
  design.design.title = '外部修改'; data.name = '被修改'; workspace.table.rows[0][0] = '99';
  let panels = screen.tree.props.panels;
  assert.notEqual(panels.analysis.props.designSnapshot.design.title, '外部修改');
  assert.notEqual(panels.analysis.props.designTransfer.snapshot.design.title, '外部修改');
  assert.equal(panels.analysis.props.datasetTransfer.name, '合成数据.csv');
  assert.equal(panels.sampling.props.dataset.table.rows[0][0], '2');
  assert.equal(panels.canvas.props.dataset, panels.sampling.props.dataset);
  assert.equal(panels.canvas.props.design, panels.silicon.props.designSnapshot);
  assert.equal(screen.window.location.hash, 'analysis');
  const pendingDesign = panels.analysis.props.designTransfer;
  const nextDesign = { ...design, design: { ...design.design, title: '新编辑但未重发' }, pending: true };
  panels.design.props.onSnapshot(nextDesign); panels.analysis.props.onDatasetChange(null); await screen.settle();
  panels = screen.tree.props.panels;
  assert.equal(panels.analysis.props.designSnapshot.pending, true);
  assert.equal(panels.analysis.props.designTransfer, pendingDesign);
  assert.equal(panels.sampling.props.dataset, null);
  assert.equal(panels.analysis.props.datasetTransfer.name, '合成数据.csv');
  screen.unmount();
});

test('local account scope change clears all previous exchanges and old callbacks cannot affect the new store', async () => {
  const auth = session(), screen = platform(auth); await screen.settle();
  const oldProducer = screen.tree.props.panels.analysis.props.onResultSnapshot;
  oldProducer(result());
  screen.tree.props.panels.diagnose.props.onBriefSource(brief('旧账户'));
  screen.tree.props.panels.design.props.onAnalyze({ design: shared.newQuestionnaire(), pending: false });
  screen.tree.props.panels.silicon.props.onSendToAnalysis(dataset());
  screen.tree.props.panels.analysis.props.onDatasetChange({ name: '旧数据', sourceHash: 'c'.repeat(64), kind: 'simulated', table: { headers: ['x'], rows: [['2']] }, missingCodes: [], lineage: [] });
  await screen.settle();
  const oldReceipt = screen.tree.props.panels.editor.props.onResultHandled;
  auth.session = { ...auth.session, user: { id: ownerB } }; auth.identityEpoch++;
  await screen.settle();
  const panels = screen.tree.props.panels;
  assert.equal(panels.editor.props.resultProposal ?? null, null);
  assert.equal(panels.design.props.briefSource ?? null, null);
  assert.equal(panels.analysis.props.designTransfer ?? null, null);
  assert.equal(panels.analysis.props.datasetTransfer ?? null, null);
  assert.equal(panels.analysis.props.designSnapshot, null);
  assert.equal(panels.sampling.props.dataset, null);
  screen.tree.props.panels.analysis.props.onResultSnapshot(result('same-business-id', '新账户'));
  oldProducer(result('late-old', '旧账户迟到')); oldReceipt(); await screen.settle();
  assert.equal(screen.tree.props.panels.editor.props.resultProposal.title, '新账户');
  auth.session = { ...auth.session, user: { id: ownerA } }; auth.identityEpoch++; await screen.settle();
  assert.equal(screen.tree.props.panels.editor.props.resultProposal ?? null, null);
  screen.unmount();
});

test('hosted analysis routes result and section independently and retains newer same-ID deliveries', async () => {
  const { screen, requests } = hosted(); await screen.settle(); await open(screen, '数据分析');
  child(screen, 'SurveyLab').props.onResultSnapshot(result()); await screen.settle();
  const oldResult = child(screen, 'HostedReport').props.onResultHandled;
  child(screen, 'SurveyLab').props.onEvidenceProposal(section('第一段')); await screen.settle();
  const oldSection = child(screen, 'HostedReport').props.onProposalConsumed;
  const latest = section('第二段');
  child(screen, 'SurveyLab').props.onResultSnapshot(result('same-business-id', '第二个结果'));
  child(screen, 'SurveyLab').props.onEvidenceProposal(latest); await screen.settle();
  oldResult(); oldSection(); await screen.settle();
  let report = child(screen, 'HostedReport');
  assert.equal(report.props.resultProposal.title, '第二个结果');
  assert.equal(report.props.proposal.section.title, '第二段');
  latest.title = '外部修改';
  assert.equal(report.props.proposal.section.title, '第二段');
  report.props.onResultHandled(); await screen.settle(); report = child(screen, 'HostedReport');
  assert.equal(report.props.resultProposal ?? null, null);
  assert.equal(report.props.proposal.section.title, '第二段');
  report.props.onProposalConsumed(); await screen.settle();
  assert.equal(child(screen, 'HostedReport').props.proposal, null);
  assert.ok(requests.every(path => !path.includes('/report')), 'handoff does not save or reload report data');
  screen.unmount();
});

test('hosted design, silicon and collection routes keep frozen transfers while panels stay present', async () => {
  const { screen } = hosted(); await screen.settle();
  const design = { design: shared.newQuestionnaire(), pending: false };
  const initialStudio = child(screen, 'QuestionnaireStudio');
  initialStudio.props.onAnalyze(design); await screen.settle();
  design.design.questions[0].text = '外部修改';
  assert.notEqual(child(screen, 'SurveyLab').props.designTransfer.snapshot.design.questions[0].text, '外部修改');
  await open(screen, '硅基样本');
  const data = dataset(); child(screen, 'SiliconLab').props.onSendToAnalysis(data); await screen.settle();
  data.origin.kind = 'changed';
  assert.equal(child(screen, 'SurveyLab').props.datasetTransfer.origin.kind, 'silicon');
  await open(screen, '发布与回收');
  assert.equal(screen.window.location.hash, '#collection');
  const collection = { ...dataset(), name: '回收数据.csv', origin: { kind: 'collection', projectId: projectA, releaseId: versionId, versionId, questionnaireRevision: 1, classification: 'synthetic', snapshotHash: 'a'.repeat(64), generatedAt: timestamp, design: shared.newQuestionnaire() } };
  child(screen, 'SurveyCollection').props.onAnalyze(collection); await screen.settle();
  collection.origin.design.title = '外部改写来源';
  assert.equal(child(screen, 'SurveyLab').props.datasetTransfer.name, '回收数据.csv');
  assert.notEqual(child(screen, 'SurveyLab').props.datasetTransfer.origin.design.title, '外部改写来源');
  await open(screen, '报告与 PPT');
  for (const name of ['QuestionnaireStudio', 'SurveyLab', 'SiliconLab', 'SurveyCollection', 'HostedReport']) child(screen, name);
  const designPanel = nodes(screen.tree).find(node => node.type === 'div' && node.props.hidden === true && nodes(node.props.children).some(n => n.type === 'QuestionnaireStudio'));
  assert.ok(designPanel, 'the questionnaire subtree remains rendered when another tab is active');
  assert.equal(child(screen, 'QuestionnaireStudio').key, initialStudio.key, 'handoff must not assign a per-delivery editor key');
  screen.unmount();
});

test('hosted project and account identities select separate stores and preserve the remount boundary', async () => {
  const auth = session(), wrapper = hosted({ auth, wrapper: true }).screen; await wrapper.settle();
  const firstKey = wrapper.tree.props.children.key;
  wrapper.update({ projectId: projectB }); await wrapper.settle();
  assert.notEqual(wrapper.tree.props.children.key, firstKey);
  const projectKey = wrapper.tree.props.children.key;
  auth.identityEpoch++; await wrapper.settle();
  assert.notEqual(wrapper.tree.props.children.key, projectKey);
  wrapper.unmount();
  const first = hosted({ auth, projectId: projectA }).screen;
  await first.settle(); await open(first, '数据分析');
  const oldProducer = child(first, 'SurveyLab').props.onResultSnapshot;
  oldProducer(result()); await first.settle();
  const oldReceipt = child(first, 'HostedReport').props.onResultHandled;
  first.unmount();
  auth.session = { ...auth.session, user: { id: ownerB } }; auth.identityEpoch++;
  const second = hosted({ auth, projectId: projectB }).screen;
  await second.settle(); await open(second, '报告与 PPT');
  assert.equal(child(second, 'HostedReport').props.resultProposal ?? null, null);
  await open(second, '数据分析');
  child(second, 'SurveyLab').props.onResultSnapshot(result('same-business-id', '另一个项目'));
  oldProducer(result('late-old', '旧项目')); oldReceipt(); await second.settle();
  assert.equal(child(second, 'HostedReport').props.resultProposal.title, '另一个项目');
  second.unmount();
});

test('hosted viewer has no report/result producer callbacks', async () => {
  const { screen } = hosted({ role: 'viewer' }); await screen.settle(); await open(screen, '数据分析');
  assert.equal(child(screen, 'SurveyLab').props.onResultSnapshot, undefined);
  assert.equal(child(screen, 'SurveyLab').props.onEvidenceProposal, undefined);
  screen.unmount();
});

test('workbench shell retains visited panel subtrees and stable keys across navigation', async () => {
  const names = ['overview', 'design', 'analysis', 'editor', 'canvas'];
  const panels = Object.fromEntries(names.map(name => [name, { type: `${name}-editor`, props: { children: 'existing draft' } }]));
  const shellKit = { NAV_ITEMS: names.map(id => ({ id, group: 'test', title: id, description: '' })), useThemePreference: () => 'light', usePlatformModKey: () => 'Ctrl' };
  for (const name of ['NavIcon', 'PageHeading', 'ThemeProvider', 'ThemeToggle', 'WorkbenchFooter', 'WorkbenchSidebar']) shellKit[name] = name;
  const screen = mount('../components/WorkbenchShell.tsx', { props: { panels }, mocks: {
    './knowledge/KnowledgeProvider': { useKnowledge: () => ({ openSearch() {} }) },
    './hosted/HostedFrame': { AccountStatus: 'AccountStatus' }, './canvas/ViewSwitch': moduleStub('ViewSwitch'),
    './workbench/shell-kit': shellKit,
  } });
  await screen.settle();
  for (const name of ['design', 'analysis', 'editor', 'canvas', 'design']) {
    screen.window.location.hash = `#${name}`; await screen.settle();
  }
  const rendered = nodes(screen.tree).filter(node => node.props?.['data-workbench-panel']);
  assert.deepEqual(rendered.map(node => node.key).sort(), [...names].sort());
  for (const node of rendered) {
    assert.equal(node.props.children, panels[node.key]);
    assert.equal(node.props.hidden, node.key !== 'design');
  }
  screen.unmount();
});

function agentModules(){
  const auth=session();auth.session.authenticated=true;auth.loading=false;
  const drafts=new Map(),archives=[],write={allowed:true};let pending;
  const key=(owner,project)=>JSON.stringify([owner,project]);
  const screen=mount('../components/EviXPlatform.tsx',{fallback:true,internal:'({projectId})=>useWorkbenchModules(true,projectId)',props:{projectId:projectA},mocks:{
    '@/lib/diagnosis-actions':{parseDiagnosisBriefSource},
    '@/lib/diagnosis-brief-source':{parseDiagnosisBriefSource},
    '@/components/hosted/HostedSession':{useHostedSession:()=>auth},
    '@/data/control-plane-contract.generated':{PROJECT_STAGES:[],GATE_NAMES:[]},
    '@/lib/agent/report-draft':{
      readReportDraft:(owner,project)=>drafts.get(key(owner,project))??null,readReportVersions:()=>[],
      archiveReportDraft:(owner,project,content)=>{if(!write.allowed)return false;archives.push({owner,project,content});return true;},
      saveReportDraft:(owner,content,project)=>{pending={owner,project,content};},
      flushReportDraft:()=>{if(!write.allowed)return false;if(pending)drafts.set(key(pending.owner,pending.project),pending.content);pending=null;return true;},
    },
  }});
  return {screen,auth,drafts,archives,write};
}
test('agent project A/B/A preserves research sources and never reactivates a callback from the earlier visit',async()=>{
  const {screen}=agentModules();await screen.settle();
  const oldResult=screen.tree.panels.analysis.props.onResultSnapshot;
  const oldData=screen.tree.panels.analysis.props.onDatasetChange;
  const design={design:{...shared.newQuestionnaire(),title:'A的问卷'},pending:false};
  const data={name:'A.csv',sourceHash:'a'.repeat(64),kind:'user_provided',table:{headers:['x'],rows:[['2']],delimiter:',',skippedBlankLines:0},missingCodes:[],lineage:[]};
  screen.tree.panels.design.props.onSnapshot(design);oldData(data);await screen.settle();
  const stableData=screen.tree.panels.analysis.props.onDatasetChange,stableDesign=screen.tree.panels.design.props.onSnapshot;
  screen.tree.setLiveReport({...editorModel.createEditorContent(),title:'A的原稿'});await screen.settle();
  assert.equal(screen.tree.panels.analysis.props.onDatasetChange,stableData);assert.equal(screen.tree.panels.design.props.onSnapshot,stableDesign,'publishing a report must not churn child snapshot effects');
  screen.update({projectId:projectB});await screen.settle();assert.equal(screen.tree.reportSource.dataset,null);
  screen.update({projectId:projectA});await screen.settle();
  assert.equal(screen.tree.reportSource.design.title,'A的问卷');assert.equal(screen.tree.reportSource.dataset.name,'A.csv');assert.equal(screen.tree.reportSource.report.title,'A的原稿');
  oldResult(result('stale-result'));oldData({...data,name:'过时数据'});await screen.settle();
  assert.equal(screen.tree.view.resultPending,false);assert.equal(screen.tree.reportSource.dataset.name,'A.csv');screen.unmount();
});
test('handled data deliveries do not replay on a later project visit and old acknowledgements cannot clear new deliveries',async()=>{
  const {screen}=agentModules();await screen.settle();
  screen.tree.panels.silicon.props.onSendToAnalysis(dataset());await screen.settle();
  const firstId=screen.tree.panels.analysis.props.datasetTransfer.id,oldAck=screen.tree.panels.analysis.props.onDatasetTransferHandled;
  assert.equal(screen.tree.reportSource.inputPending,true);
  screen.tree.panels.silicon.props.onSendToAnalysis(dataset());await screen.settle();
  assert.notEqual(screen.tree.panels.analysis.props.datasetTransfer.id,firstId);
  oldAck();await screen.settle();assert.ok(screen.tree.panels.analysis.props.datasetTransfer);
  screen.tree.panels.analysis.props.onDatasetTransferHandled();await screen.settle();assert.equal(screen.tree.reportSource.inputPending,false);
  screen.update({projectId:projectB});await screen.settle();screen.update({projectId:projectA});await screen.settle();assert.equal(screen.tree.panels.analysis.props.datasetTransfer,null);screen.unmount();
});
test('retracting a research topic clears only its own unconsumed brief and diagnosis input',async()=>{
  const {screen}=agentModules();await screen.settle();
  const first={...brief('旧选题'),id:'topic-first'},current={...brief('当前选题'),id:'topic-current'};
  screen.tree.research.topic(first);await screen.settle();
  screen.tree.research.topic(current);await screen.settle();
  screen.tree.research.retractTopic(first.id);await screen.settle();
  assert.equal(screen.tree.panels.design.props.briefSource.id,current.id);
  assert.equal(screen.tree.panels.diagnose.props.incomingSource.id,current.id);
  screen.tree.research.retractTopic(current.id);await screen.settle();
  assert.equal(screen.tree.panels.design.props.briefSource??null,null);
  assert.equal(screen.tree.panels.diagnose.props.incomingSource,null);
  screen.unmount();
});
test('candidate adoption saves an original and rejects conflicts/storage failure before changing research state',async()=>{
  const {screen,archives,write}=agentModules();await screen.settle();
  const expected=screen.tree.reportSource;
  const pack={design:shared.newQuestionnaire(),dataset:null,report:{...editorModel.createEditorContent(),title:'新候选稿'}};
  write.allowed=false;assert.equal(screen.tree.applyCandidate(pack,expected),'storage_failed');await screen.settle();assert.notEqual(screen.tree.reportSource.report.title,'新候选稿');
  write.allowed=true;assert.equal(screen.tree.applyCandidate(pack,expected),'applied');await screen.settle();
  assert.equal(archives.length,1);assert.equal(archives[0].content.title,expected.report.title);
  assert.equal(screen.tree.reportSource.report.title,'新候选稿');assert.equal(screen.tree.applyCandidate(pack,expected),'conflict');
  const latest=screen.tree.reportSource;assert.equal(screen.tree.restoreReportVersion(expected.report,latest),'applied');await screen.settle();assert.equal(screen.tree.reportSource.report.title,expected.report.title);assert.equal(screen.tree.reportSource.design.title,pack.design.title);screen.unmount();
});

test('queued report inserts and figure edits block candidate adoption until the editor consumes them',async()=>{
  const {screen}=agentModules();await screen.settle();
  const before=screen.tree.reportSource,pack={design:shared.newQuestionnaire(),dataset:null,report:before.report};
  screen.tree.sendToReport({id:'queued-insert',section:section('用户补充段落')});await screen.settle();
  assert.equal(screen.tree.reportSource.inputPending,true);assert.equal(screen.tree.applyCandidate(pack,before),'conflict');
  screen.tree.panels.editor.props.onReportInsertHandled();await screen.settle();assert.equal(screen.tree.reportSource.inputPending,false);
  screen.tree.tweakFigure({id:'queued-figure'});await screen.settle();
  assert.equal(screen.tree.reportSource.inputPending,true);assert.equal(screen.tree.applyCandidate(pack,before),'conflict');
  screen.tree.panels.editor.props.onFigureTweakHandled();await screen.settle();assert.equal(screen.tree.reportSource.inputPending,false);screen.unmount();
});

// ============================================================================
// Wave 44: Cross-Reload Questionnaire Persistence, Scope Isolation & 3-Panel Content Bridge
// ============================================================================

function createWebStorage({ allowWrite = true } = {}) {
  const store = new Map();
  return {
    store,
    get length() { return store.size; },
    key(index) { return [...store.keys()][index] ?? null; },
    getItem(k) { return store.has(String(k)) ? store.get(String(k)) : null; },
    setItem(k, v) {
      if (!allowWrite) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(String(k), String(v));
    },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); },
  };
}

function loadWorkbenchExports({ localStorage = createWebStorage(), sessionStorage = createWebStorage() } = {}) {
  const code = ts.transpileModule(
    fs.readFileSync(new URL('../components/useWorkbenchModules.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    },
  ).outputText;
  const jsx = (type, values, key) => ({ type, props: values ?? {}, key });
  const stubModules = {
    react: {
      cloneElement: x => x,
      useCallback: () => {},
      useEffect: () => {},
      useLayoutEffect: () => {},
      useMemo: () => {},
      useRef: () => ({}),
      useState: () => [],
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/link': moduleStub('Link'),
    'next/dynamic': { __esModule: true, default: () => 'DynamicComponent' },
    '@/lib/questionnaire': questionnaireMod,
  };
  const box = {
    exports: {},
    require: name => stubModules[name] ?? moduleStub(name),
    window: { localStorage, sessionStorage },
    console,
    crypto,
    JSON,
  };
  vm.runInNewContext(code, box);
  return box.exports;
}

const { questionnaireStorageKey, isBlankDefaultQuestionnaire } = loadWorkbenchExports();

function build32Question4ConstructDesign(title = '城市社区助餐服务调查问卷') {
  const constructs = ['服务可及性', '餐食质量感知', '价格公平感知', '持续就餐意愿'];
  const base = shared.newQuestionnaire();
  const questions = Array.from({ length: 32 }, (_, idx) => {
    const qNum = idx + 1;
    const construct = idx < 24 ? constructs[idx % constructs.length] : '';
    const isScale = idx < 24;
    return {
      ...questionnaireMod.newQuestion(`q-item-${qNum}`, `Q${qNum}`),
      text: isScale ? `关于${construct}的第 ${qNum} 项测度陈述` : `受访者背景特征第 ${qNum} 题`,
      type: isScale ? 'likert' : 'single',
      required: true,
      purpose: isScale ? 'research' : 'background',
      researchQuestion: isScale ? 'RQ1 社区助餐服务体验与持续意愿关联' : '',
      construct,
      analysis: isScale ? 'measurement' : 'description',
      decisionUse: isScale ? '识别核心服务短板优先级' : '样本结构事后分层校准',
      source: isScale ? '预调查量表纯化（n = 48）' : '人口统计标准口径',
      choices: isScale
        ? [
            { code: '1', label: '非常不同意' },
            { code: '2', label: '比较不同意' },
            { code: '3', label: '一般' },
            { code: '4', label: '比较同意' },
            { code: '5', label: '非常同意' },
          ]
        : [
            { code: '1', label: '选项甲' },
            { code: '2', label: '选项乙' },
          ],
    };
  });
  return {
    ...base,
    title,
    objective: '评估社区老年助餐服务质量、满意度与持续就餐意愿的条件关联',
    population: '项目所在城区 60 周岁及以上常住居民',
    geography: '杭州市主城区街道社区',
    period: '2026年10月至2026年11月',
    recruitment: '街道社区网格多阶段分层抽样',
    introduction: '本调查严格匿名，仅用于学术统计研究。',
    pilotNotes: '已完成 n = 48 预试纯化。',
    questions,
  };
}

function countDistinctConstructs(design) {
  return new Set(
    (design?.questions ?? []).map(q => q.construct.trim()).filter(Boolean),
  ).size;
}

function mountWorkbenchHook({
  observeReport = true,
  projectId = projectA,
  authenticated = true,
  userId = ownerA,
  loading = false,
  localStorage = createWebStorage(),
  sessionStorage = createWebStorage(),
  draftStore = new Map(),
  archives = [],
  writeAllowed = { current: true },
  fetchImpl = undefined,
} = {}) {
  const auth = session();
  auth.loading = loading;
  auth.session = authenticated
    ? { authenticated: true, user: { id: userId }, mode: 'local_test' }
    : { authenticated: false, user: null, mode: 'local_test' };
  auth.isCurrentAccount = (id, epoch) =>
    Boolean(auth.session?.authenticated && id === auth.session.user?.id && epoch === auth.identityEpoch);
  auth.isCurrentIdentity = (id, epoch) =>
    (auth.session?.authenticated ? id === auth.session.user?.id : id === null) && epoch === auth.identityEpoch;

  let pendingReport = null;
  const rKey = (owner, proj) => JSON.stringify([owner, proj]);

  const screen = mount('../components/useWorkbenchModules.tsx', {
    fallback: true,
    internal: '({observeReport, projectId}) => useWorkbenchModules(observeReport, projectId)',
    props: { observeReport, projectId },
    windowExtras: { localStorage, sessionStorage },
    globals: fetchImpl ? { fetch: fetchImpl } : {},
    mocks: {
      '@/lib/questionnaire': questionnaireMod,
      '@/lib/diagnosis-brief-source': { parseDiagnosisBriefSource },
      '@/lib/topic-lab/evidence-reference': {
        literatureEvidenceReference: s => s?.reference,
        literatureEvidenceReferencesEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      },
      '@/components/hosted/HostedSession': { useHostedSession: () => auth },
      '@/lib/agent/report-draft': {
        readReportDraft: (owner, proj) => draftStore.get(rKey(owner, proj)) ?? null,
        readReportVersions: () => [],
        archiveReportDraft: (owner, proj, content) => {
          if (!writeAllowed.current) return false;
          archives.push({ owner, project: proj, content });
          return true;
        },
        saveReportDraft: (owner, content, proj) => {
          pendingReport = { owner, proj, content };
          if (writeAllowed.current) draftStore.set(rKey(owner, proj), content);
        },
        flushReportDraft: () => {
          if (!writeAllowed.current) return false;
          if (pendingReport) draftStore.set(rKey(pendingReport.owner, pendingReport.proj), pendingReport.content);
          pendingReport = null;
          return true;
        },
      },
    },
  });

  return { screen, auth, localStorage, sessionStorage, draftStore, archives, writeAllowed };
}

test('W44-15: SubmissionPreflight, DefenseStudio, and QuestionnaireStudio receive live report content and onUpdateReport in observeReport mode', async () => {
  const { screen } = mountWorkbenchHook({ observeReport: true });
  await screen.settle();

  const customReport = { ...editorModel.createEditorContent(), title: '正大杯全国总决赛正本草稿' };
  screen.tree.setLiveReport(customReport);
  await screen.settle();

  for (const panelKey of ['preflight', 'defense', 'design']) {
    const panel = screen.tree.panels[panelKey];
    assert.equal(panel.props.content?.title, '正大杯全国总决赛正本草稿', `${panelKey} must receive live report content`);
    assert.equal(typeof panel.props.onUpdateReport, 'function', `${panelKey} must receive onUpdateReport callback`);
  }
  screen.unmount();
});

test('W44-16: Invoking onUpdateReport from SubmissionPreflight, DefenseStudio, or QuestionnaireStudio updates report across all panels and persists draft', async () => {
  const { screen, draftStore } = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA });
  await screen.settle();

  for (const [panelKey, nextTitle] of [
    ['preflight', '经体检面板同步附录后的报告'],
    ['defense', '经答辩面板校准后的报告'],
    ['design', '经问卷编码簿写入三角互证附录后的报告'],
  ]) {
    const updated = { ...editorModel.createEditorContent(), title: nextTitle };
    screen.tree.panels[panelKey].props.onUpdateReport(updated);
    await screen.settle();

    assert.equal(screen.tree.reportSource.report.title, nextTitle);
    assert.equal(screen.tree.panels.preflight.props.content.title, nextTitle);
    assert.equal(screen.tree.panels.defense.props.content.title, nextTitle);
    assert.equal(screen.tree.panels.design.props.content.title, nextTitle);
    assert.equal(draftStore.get(JSON.stringify([ownerA, projectA]))?.title, nextTitle);
  }
  screen.unmount();
});

test('W44-17: Non-observing /workspace mode (observeReport = false) passes content: null and onUpdateReport: undefined to all three studios', async () => {
  const { screen, localStorage, sessionStorage } = mountWorkbenchHook({ observeReport: false, projectId: null });
  await screen.settle();

  for (const panelKey of ['preflight', 'defense', 'design']) {
    assert.equal(screen.tree.panels[panelKey].props.content, null);
    assert.equal(screen.tree.panels[panelKey].props.onUpdateReport, undefined);
  }
  assert.equal(localStorage.length, 0);
  assert.equal(sessionStorage.length, 0);
  screen.unmount();
});

test('W44-18: applyCandidate persists 32-question 4-construct pack and restores all 32 questions & 4 constructs across full browser reload', async () => {
  const sharedLocal = createWebStorage();
  const sharedSession = createWebStorage();
  const sharedDrafts = new Map();

  // Tab 1 before reload: load flagship 32-question 4-construct candidate pack
  const first = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: sharedLocal,
    sessionStorage: sharedSession,
    draftStore: sharedDrafts,
  });
  await first.screen.settle();

  const design32 = build32Question4ConstructDesign();
  assert.equal(design32.questions.length, 32);
  assert.equal(countDistinctConstructs(design32), 4);

  const pack = {
    design: design32,
    dataset: null,
    report: { ...editorModel.createEditorContent(), title: '社区老年助餐实证报告（含32题问卷）' },
  };
  assert.equal(first.screen.tree.applyCandidate(pack, first.screen.tree.reportSource), 'applied');
  await first.screen.settle();
  first.screen.unmount();

  // Tab 2 after full browser F5 reload: fresh VM, empty in-memory handoffs, same localStorage
  const reloaded = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: sharedLocal,
    sessionStorage: sharedSession,
    draftStore: sharedDrafts,
  });
  await reloaded.screen.settle();

  const restoredDesign = reloaded.screen.tree.panels.design.props.initialDesign;
  assert.ok(restoredDesign, 'Reloaded QuestionnaireStudio must receive persisted initialDesign');
  assert.equal(restoredDesign.questions.length, 32, 'Must preserve all 32 questions across browser reload');
  assert.equal(countDistinctConstructs(restoredDesign), 4, 'Must preserve all 4 constructs across browser reload');
  assert.equal(reloaded.screen.tree.panels.editor.props.questionnaire?.questions.length, 32);
  assert.equal(reloaded.screen.tree.panels.analysis.props.designSnapshot?.design.questions.length, 32);
  assert.equal(reloaded.screen.tree.panels.silicon.props.designSnapshot?.design.questions.length, 32);
  assert.equal(reloaded.screen.tree.panels.canvas.props.design?.design.questions.length, 32);
  assert.equal(reloaded.screen.tree.view.design?.questions.length, 32);
  assert.equal(reloaded.screen.tree.reportSource.design?.questions.length, 32);
  assert.equal(reloaded.screen.tree.panels.design.props.content?.title, '社区老年助餐实证报告（含32题问卷）');
  reloaded.screen.unmount();
});

test('W44-19: Cold-mount 1-question blank default emitted by QuestionnaireStudio never clobbers persisted 32-question 4-construct design', async () => {
  const sharedLocal = createWebStorage();
  const design32 = build32Question4ConstructDesign();
  sharedLocal.setItem(questionnaireStorageKey(ownerA, projectA), JSON.stringify(design32));

  const { screen } = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: sharedLocal,
  });
  await screen.settle();

  // Simulate QuestionnaireStudio firing onSnapshot with 1-question blank default before user touches anything
  screen.tree.panels.design.props.onSnapshot({ design: shared.newQuestionnaire(), pending: false });
  await screen.settle();

  assert.equal(screen.tree.reportSource.design?.questions.length, 32, '1-question blank template must never overwrite restored 32-question design');
  assert.equal(countDistinctConstructs(screen.tree.reportSource.design), 4);
  const persistedAfter = JSON.parse(sharedLocal.getItem(questionnaireStorageKey(ownerA, projectA)));
  assert.equal(persistedAfter.questions.length, 32, 'localStorage must retain all 32 questions');
  screen.unmount();
});

test('W44-20: User edits via QuestionnaireStudio onSnapshot persist to scoped storage and survive browser reload', async () => {
  const sharedLocal = createWebStorage();
  const first = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA, localStorage: sharedLocal });
  await first.screen.settle();

  const authored = { ...shared.newQuestionnaire(), title: '青年夜校消费需求专项问卷' };
  first.screen.tree.panels.design.props.onSnapshot({ design: authored, pending: false });
  await first.screen.settle();
  first.screen.unmount();

  const second = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA, localStorage: sharedLocal });
  await second.screen.settle();
  assert.equal(second.screen.tree.panels.design.props.initialDesign?.title, '青年夜校消费需求专项问卷');
  assert.equal(second.screen.tree.reportSource.design?.title, '青年夜校消费需求专项问卷');
  second.screen.unmount();
});

test('W44-21: QuestionnaireStudio onAnalyze persists non-blank questionnaire design and publishes handoff delivery', async () => {
  const sharedLocal = createWebStorage();
  const { screen } = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA, localStorage: sharedLocal });
  await screen.settle();

  const design32 = build32Question4ConstructDesign('县域即时零售履约体验调查');
  screen.tree.panels.design.props.onAnalyze({ design: design32, pending: false });
  await screen.settle();

  assert.equal(screen.tree.panels.analysis.props.designTransfer?.snapshot.design.questions.length, 32);
  const raw = sharedLocal.getItem(questionnaireStorageKey(ownerA, projectA));
  assert.ok(raw);
  assert.equal(JSON.parse(raw).title, '县域即时零售履约体验调查');
  screen.unmount();
});

test('W44-22: Strict project scope isolation ((ownerA, projectA) vs (ownerA, projectB) vs (ownerA, null)) prevents cross-project bleed', async () => {
  const sharedLocal = createWebStorage();
  const { screen } = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA, localStorage: sharedLocal });
  await screen.settle();

  const designA = build32Question4ConstructDesign('项目A专属32题问卷');
  screen.tree.panels.design.props.onSnapshot({ design: designA, pending: false });
  await screen.settle();

  // Switch to projectB (empty)
  screen.update({ projectId: projectB });
  await screen.settle();
  assert.equal(screen.tree.reportSource.design, null);
  assert.equal(screen.tree.panels.design.props.initialDesign, null);

  // Switch to unfiled null project (empty)
  screen.update({ projectId: null });
  await screen.settle();
  assert.equal(screen.tree.reportSource.design, null);
  screen.unmount();

  // Fresh reload directly into projectB stays empty, then switching to projectA restores all 32 questions
  const reloaded = mountWorkbenchHook({ observeReport: true, projectId: projectB, userId: ownerA, localStorage: sharedLocal });
  await reloaded.screen.settle();
  assert.equal(reloaded.screen.tree.reportSource.design, null);

  reloaded.screen.update({ projectId: projectA });
  await reloaded.screen.settle();
  assert.equal(reloaded.screen.tree.reportSource.design?.title, '项目A专属32题问卷');
  assert.equal(reloaded.screen.tree.reportSource.design?.questions.length, 32);
  reloaded.screen.unmount();
});

test('W44-23: Strict account scope isolation ((ownerA, projectA) vs (ownerB, projectA)) prevents cross-user questionnaire leakage', async () => {
  const sharedLocal = createWebStorage();
  const first = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerA, localStorage: sharedLocal });
  await first.screen.settle();
  first.screen.tree.panels.design.props.onSnapshot({
    design: build32Question4ConstructDesign('账户甲保密问卷'),
    pending: false,
  });
  await first.screen.settle();
  first.screen.unmount();

  const otherUser = mountWorkbenchHook({ observeReport: true, projectId: projectA, userId: ownerB, localStorage: sharedLocal });
  await otherUser.screen.settle();
  assert.equal(otherUser.screen.tree.reportSource.design, null);
  assert.equal(otherUser.screen.tree.panels.design.props.initialDesign, null);
  otherUser.screen.unmount();
});

test('W44-24: Guest mode persists questionnaire strictly in sessionStorage and never writes to localStorage', async () => {
  const sharedLocal = createWebStorage();
  const sharedSession = createWebStorage();

  const guest = mountWorkbenchHook({
    observeReport: true,
    projectId: null,
    authenticated: false,
    localStorage: sharedLocal,
    sessionStorage: sharedSession,
  });
  await guest.screen.settle();

  const design32 = build32Question4ConstructDesign('访客临时演练32题问卷');
  guest.screen.tree.panels.design.props.onSnapshot({ design: design32, pending: false });
  await guest.screen.settle();
  assert.equal(sharedLocal.length, 0, 'Guest must never write questionnaire drafts to localStorage');
  assert.ok(sharedSession.getItem(questionnaireStorageKey('guest', null)));
  guest.screen.unmount();

  // Same-tab guest reload restores from sessionStorage
  const guestReload = mountWorkbenchHook({
    observeReport: true,
    projectId: null,
    authenticated: false,
    localStorage: sharedLocal,
    sessionStorage: sharedSession,
  });
  await guestReload.screen.settle();
  assert.equal(guestReload.screen.tree.panels.design.props.initialDesign?.questions.length, 32);
  assert.equal(sharedLocal.length, 0);
  guestReload.screen.unmount();
});

test('W44-25: Deferred session hydration (loading: true -> false) restores 32-question design and keeps QuestionnaireStudio key stable across edits', async () => {
  const sharedLocal = createWebStorage();
  sharedLocal.setItem(questionnaireStorageKey(ownerA, projectA), JSON.stringify(build32Question4ConstructDesign()));

  const { screen, auth } = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    loading: true,
    localStorage: sharedLocal,
  });
  await screen.settle();
  assert.equal(screen.tree.reportSource.design, null);

  // Auth finishes loading
  auth.loading = false;
  await screen.settle();
  assert.equal(screen.tree.panels.design.props.initialDesign?.questions.length, 32);
  const settledKey = screen.tree.panels.design.key;

  // Subsequent live edits must NOT churn QuestionnaireStudio key
  const edited = build32Question4ConstructDesign('修改标题后不重建组件');
  screen.tree.panels.design.props.onSnapshot({ design: edited, pending: false });
  await screen.settle();
  assert.equal(screen.tree.panels.design.key, settledKey, 'Live edits must not remount QuestionnaireStudio');
  assert.equal(screen.tree.reportSource.design?.title, '修改标题后不重建组件');
  screen.unmount();
});

test('W44-26: Corrupted JSON, invalid schema, duplicate question IDs, and blank templates fail closed cleanly', () => {
  assert.equal(isBlankDefaultQuestionnaire(null), true);
  assert.equal(isBlankDefaultQuestionnaire(shared.newQuestionnaire()), true);
  assert.equal(isBlankDefaultQuestionnaire({ ...shared.newQuestionnaire(), title: '有标题问卷' }), false);
  assert.equal(isBlankDefaultQuestionnaire(build32Question4ConstructDesign()), false);

  const mockLocal = createWebStorage();
  const mockSession = createWebStorage();
  const { readStoredQuestionnaire, writeStoredQuestionnaire } = loadWorkbenchExports({
    localStorage: mockLocal,
    sessionStorage: mockSession,
  });

  const k = questionnaireStorageKey(ownerA, projectA);
  mockLocal.setItem(k, '{broken-json');
  assert.equal(readStoredQuestionnaire(ownerA, projectA), null);

  mockLocal.setItem(k, JSON.stringify({ schema: 'wrong/v1', classification: 'proposed' }));
  assert.equal(readStoredQuestionnaire(ownerA, projectA), null);

  const dup = build32Question4ConstructDesign();
  dup.questions[1] = { ...dup.questions[1], id: dup.questions[0].id };
  assert.equal(writeStoredQuestionnaire(ownerA, projectA, dup), false);
});

test('W44-27: QuotaExceededError on questionnaire storage degrades gracefully without throwing or blocking applyCandidate', async () => {
  const readOnlyLocal = createWebStorage({ allowWrite: false });
  const { screen } = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: readOnlyLocal,
  });
  await screen.settle();

  const pack = {
    design: build32Question4ConstructDesign(),
    dataset: null,
    report: { ...editorModel.createEditorContent(), title: '配额受限仍可在内存应用' },
  };
  assert.equal(screen.tree.applyCandidate(pack, screen.tree.reportSource), 'applied');
  await screen.settle();
  assert.equal(screen.tree.reportSource.design?.questions.length, 32);
  screen.unmount();
});

test('W44-28: sourceMatches and applyCandidate conflict checks align with restored 32-question design after reload', async () => {
  const sharedLocal = createWebStorage();
  sharedLocal.setItem(questionnaireStorageKey(ownerA, projectA), JSON.stringify(build32Question4ConstructDesign('第一版全案问卷')));

  const { screen } = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: sharedLocal,
  });
  await screen.settle();

  const staleExpected = { ...screen.tree.reportSource, design: null };
  const nextPack = {
    design: build32Question4ConstructDesign('第二版全案问卷'),
    dataset: null,
    report: { ...editorModel.createEditorContent(), title: '第二版全案报告' },
  };
  assert.equal(screen.tree.applyCandidate(nextPack, staleExpected), 'conflict', 'Must reject stale expected source with null design');
  assert.equal(screen.tree.applyCandidate(nextPack, screen.tree.reportSource), 'applied');
  await screen.settle();
  assert.equal(screen.tree.reportSource.design?.title, '第二版全案问卷');
  screen.unmount();
});

test('W44-29: Cloud /api/projects/:id/questionnaire hydration preserves existing local 32-question draft and hydrates when local is empty', async () => {
  const cloudDesign = build32Question4ConstructDesign('云端同步32题问卷');
  const fetchCloud = async url => ({
    ok: true,
    json: async () => (String(url).endsWith('/questionnaire') ? { questionnaire: { design: cloudDesign } } : null),
  });

  // 1. Local storage already has user's newer 32-question draft -> cloud must NOT overwrite it
  const localWithDraft = createWebStorage();
  localWithDraft.setItem(
    questionnaireStorageKey(ownerA, projectA),
    JSON.stringify(build32Question4ConstructDesign('本地最新修订32题问卷')),
  );
  const withLocal = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: localWithDraft,
    fetchImpl: fetchCloud,
  });
  await withLocal.screen.settle();
  assert.equal(withLocal.screen.tree.reportSource.design?.title, '本地最新修订32题问卷');
  withLocal.screen.unmount();

  // 2. Local storage empty -> cloud hydrates and persists to localStorage
  const emptyLocal = createWebStorage();
  const fromCloud = mountWorkbenchHook({
    observeReport: true,
    projectId: projectA,
    userId: ownerA,
    localStorage: emptyLocal,
    fetchImpl: fetchCloud,
  });
  await fromCloud.screen.settle();
  assert.equal(fromCloud.screen.tree.reportSource.design?.title, '云端同步32题问卷');
  assert.equal(JSON.parse(emptyLocal.getItem(questionnaireStorageKey(ownerA, projectA))).questions.length, 32);
  fromCloud.screen.unmount();
});

test('W44-30: useWorkbenchModules.tsx maintains zero top-level runtime value imports of heavy questionnaire/draft/run/registration modules', () => {
  const src = fs.readFileSync(new URL('../components/useWorkbenchModules.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('useWorkbenchModules.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const runtimeSpecifiers = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const clause = stmt.importClause;
      if (!clause) {
        runtimeSpecifiers.push(stmt.moduleSpecifier.text);
        continue;
      }
      if (clause.isTypeOnly) continue;
      const hasDefault = Boolean(clause.name);
      const hasNamed =
        clause.namedBindings &&
        (ts.isNamespaceImport(clause.namedBindings) ||
          (ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.some(e => !e.isTypeOnly)));
      if (hasDefault || hasNamed) runtimeSpecifiers.push(stmt.moduleSpecifier.text);
    }
  }
  for (const forbidden of [
    '@/lib/questionnaire',
    '@/lib/agent/report-draft',
    '@/lib/agent/report-run',
    '@/lib/result-registration',
    '@/components/EviXPlatform',
  ]) {
    assert.equal(
      runtimeSpecifiers.includes(forbidden),
      false,
      `useWorkbenchModules.tsx must not top-level value-import ${forbidden}`,
    );
  }
});
