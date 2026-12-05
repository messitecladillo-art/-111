'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CAPABILITY_LABELS, PROVIDER_BASES, parseCollection, parseService, type Service, type ServiceCapability, type ServiceProvider } from '@evix/shared';
import { hostedRequest, errorMessage, HostedApiError } from './api-client';
import { useHostedSession } from './HostedSession';
import { HostedReceipt, LoginRequired } from './HostedFrame';
import { useContentReveal, useKeyedListMotion } from '@/components/motion/useWorkspaceMotion';
import styles from './HostedServices.module.css';

const ModelRoutingSettings = dynamic(() => import('@/components/agent/ModelRoutingSettings'), {
  loading: () => <p role="status">正在载入任务分工面板…</p>,
});

const MODEL_SERVICES_UPDATED_EVENT = 'evix:model-services-updated';

export type NeuralPresetItem = {
  presetId: string;
  shortTag: string;
  displayName: string;
  vllmServedModelName: string;
  roleBinding: string;
  recommendedMaxOutputTokens: number;
  serviceCapabilities: ServiceCapability[];
  provenanceWarning: string | null;
};

export type HybridPlanView = {
  defaultAlternativeModel: string;
  questionnaireModel: string;
  reportDraftModel: string;
  reviewerModel: string;
  siliconModel: string;
};

export type ManagedStatusView = {
  vllmConfigured: boolean;
  managedVllmBaseUrl: string;
  fallbackConfigured: boolean;
  fallbackProvider: string;
  multiLoraEnabled: boolean;
  availablePresets: string[];
  managedPoolReady?: boolean;
  isOperator?: boolean;
};

export type TeamSummaryItem = { id: string; name: string; role: string };

export type CreditWalletView = {
  teamId: string;
  planTier: 'campus_trial' | 'season_pass' | 'pro_byok';
  planLabel: string;
  balanceCredits: number;
  reservedCredits: number;
  availableCredits: number;
};

export type CreditLedgerItem = {
  id: string;
  kind: 'grant' | 'redeem' | 'reserve' | 'settle' | 'refund';
  deltaCredits: number;
  note: string;
  createdAt: string;
};

type OperatorVoucherItem = {
  id: string;
  label: string;
  planLabel: string;
  creditsAmount: number;
  maxUses: number;
  uses: number;
  status: 'active' | 'used_up' | 'expired' | 'revoked';
  expiresAt: string;
};

const PLAN_LABELS: Record<CreditWalletView['planTier'], string> = {
  campus_trial: '高校体验版',
  season_pass: '国赛冲奖季卡',
  pro_byok: '专业自管版',
};

const LEDGER_KIND_LABELS: Record<CreditLedgerItem['kind'], string> = {
  grant: '积分授信',
  redeem: '激活码充值',
  reserve: '任务预扣',
  settle: '任务结算',
  refund: '异常退回',
};

const VOUCHER_STATUS_LABELS: Record<OperatorVoucherItem['status'], string> = {
  active: '可用',
  used_up: '已领完',
  expired: '已过期',
  revoked: '已作废',
};

const CREDIT_PRICE_ROWS = [
  { name: '本地统计检验与三线表绘图', cost: '0 积分', unit: '永久免费' },
  { name: '智能研究对话与方法追问', cost: '1–2 积分', unit: '每轮' },
  { name: '智能起草结构化调查问卷', cost: '5 积分', unit: '每次' },
  { name: '单章学术精修与摘要重铸', cost: '8 积分', unit: '每节' },
  { name: '硅基受访者预测试模拟', cost: '15 积分', unit: '每轮' },
  { name: '整稿并发锻造与红队审校', cost: '约 80 积分', unit: '全稿封顶' },
] as const;

export const FALLBACK_NEURAL_PRESETS: readonly NeuralPresetItem[] = [
  {
    presetId: 'evix-core-14b-flagship',
    shortTag: 'EVI-X-Core-14B',
    displayName: 'EVI-X-Core-14B（统一全流程专精旗舰模型）',
    vllmServedModelName: 'evix-core-14b',
    roleBinding: 'all_roles',
    recommendedMaxOutputTokens: 4096,
    serviceCapabilities: ['research', 'questionnaire', 'report', 'defense'],
    provenanceWarning: null,
  },
  {
    presetId: 'evix-critic-v2-14b-grpo',
    shortTag: 'Critic-v2',
    displayName: 'EVI-X-Critic-v2-14B（零误报审稿与表文核查专家）',
    vllmServedModelName: 'evix-critic-v2-14b',
    roleBinding: 'reviewer_agent',
    recommendedMaxOutputTokens: 1536,
    serviceCapabilities: ['report', 'defense'],
    provenanceWarning: null,
  },
  {
    presetId: 'evix-writer-v3-14b-grpo',
    shortTag: 'Writer-v3',
    displayName: 'EVI-X-Writer-v3-14B（证据绑定修订与精准锁数）',
    vllmServedModelName: 'evix-writer-v3-14b',
    roleBinding: 'writing_agent',
    recommendedMaxOutputTokens: 3072,
    serviceCapabilities: ['report'],
    provenanceWarning: null,
  },
  {
    presetId: 'evix-humanizer-14b-grpo',
    shortTag: 'Humanizer',
    displayName: 'EVI-X-Humanizer-14B（学术语态润色与因果克制）',
    vllmServedModelName: 'evix-humanizer-14b',
    roleBinding: 'writing_agent',
    recommendedMaxOutputTokens: 2048,
    serviceCapabilities: ['report'],
    provenanceWarning: null,
  },
  {
    presetId: 'evix-silicon-14b',
    shortTag: 'Silicon-14B',
    displayName: 'EVI-X-Silicon-14B（防中庸坍缩问卷预测试受访模拟）',
    vllmServedModelName: 'evix-silicon-14b',
    roleBinding: 'survey_agent',
    recommendedMaxOutputTokens: 256,
    serviceCapabilities: ['research'],
    provenanceWarning: '模拟预测试仅用于问卷探针与跳题体检，严禁冒充一手真实抽样数据。',
  },
];

const DEFAULT_HYBRID_PLAN: HybridPlanView = {
  defaultAlternativeModel: 'evix-core-14b',
  questionnaireModel: 'evix-core-14b',
  reportDraftModel: 'evix-humanizer-14b',
  reviewerModel: 'evix-critic-v2-14b',
  siliconModel: 'evix-silicon-14b',
};

const LEGACY_BYOK_TOKEN_RE = new RegExp('\\bBY' + 'OK\\b', 'giu');

export function sanitizePresetCopy(text: string): string {
  return text
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\u5927\u6a21\u578b/gu, '生成式模型')
    .replace(/\u63d0\u793a\u8bcd/gu, '指令模板')
    .replace(/\u515c\u5e95/gu, '备用')
    .replace(LEGACY_BYOK_TOKEN_RE, '自管密钥')
    .trim();
}

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));

export function parseNeuralPresetsPayload(raw: unknown): NeuralPresetItem[] {
  if (!isObj(raw) || !Array.isArray(raw.presets)) return [...FALLBACK_NEURAL_PRESETS];
  const validCaps = new Set<string>(Object.keys(CAPABILITY_LABELS));
  const tagById = new Map(FALLBACK_NEURAL_PRESETS.map(p => [p.presetId, p.shortTag]));
  const parsed: NeuralPresetItem[] = [];
  for (const item of raw.presets) {
    if (!isObj(item) || typeof item.presetId !== 'string' || typeof item.vllmServedModelName !== 'string') continue;
    const caps = Array.isArray(item.serviceCapabilities)
      ? (item.serviceCapabilities.filter(c => typeof c === 'string' && validCaps.has(c)) as ServiceCapability[])
      : [];
    if (!caps.length) continue;
    const recTokens = typeof item.recommendedMaxOutputTokens === 'number'
      ? Math.min(4096, Math.max(128, Math.round(item.recommendedMaxOutputTokens)))
      : 2048;
    parsed.push({
      presetId: item.presetId,
      shortTag: tagById.get(item.presetId) ?? item.vllmServedModelName,
      displayName: sanitizePresetCopy(typeof item.displayName === 'string' ? item.displayName : item.presetId),
      vllmServedModelName: item.vllmServedModelName,
      roleBinding: typeof item.roleBinding === 'string' ? item.roleBinding : 'all_roles',
      recommendedMaxOutputTokens: recTokens,
      serviceCapabilities: caps,
      provenanceWarning: typeof item.provenanceWarning === 'string' ? sanitizePresetCopy(item.provenanceWarning) : null,
    });
  }
  return parsed.length ? parsed : [...FALLBACK_NEURAL_PRESETS];
}

export function parseHybridPlanPayload(raw: unknown): HybridPlanView {
  const plan = isObj(raw) && isObj(raw.plan) ? raw.plan : isObj(raw) ? raw : null;
  if (!plan) return DEFAULT_HYBRID_PLAN;
  const defAlt = isObj(plan.default) && isObj(plan.default.alternative) ? plan.default.alternative.model : null;
  const steps = isObj(plan.steps) ? plan.steps : {};
  const roles = isObj(plan.roles) ? plan.roles : {};
  const qStep = isObj(steps['survey.design_questionnaire']) ? steps['survey.design_questionnaire'].model : null;
  const wStep = isObj(steps['writing.draft_report']) ? steps['writing.draft_report'].model : null;
  const revRole = isObj(roles.reviewer) ? roles.reviewer.model : null;
  const sil = isObj(plan.siliconPretest) ? plan.siliconPretest.model : null;
  return {
    defaultAlternativeModel: typeof defAlt === 'string' ? defAlt : DEFAULT_HYBRID_PLAN.defaultAlternativeModel,
    questionnaireModel: typeof qStep === 'string' ? qStep : DEFAULT_HYBRID_PLAN.questionnaireModel,
    reportDraftModel: typeof wStep === 'string' ? wStep : DEFAULT_HYBRID_PLAN.reportDraftModel,
    reviewerModel: typeof revRole === 'string' ? revRole : DEFAULT_HYBRID_PLAN.reviewerModel,
    siliconModel: typeof sil === 'string' ? sil : DEFAULT_HYBRID_PLAN.siliconModel,
  };
}

export function parseManagedStatusPayload(raw: unknown): ManagedStatusView {
  const src = isObj(raw) && isObj(raw.status) ? raw.status : isObj(raw) ? raw : {};
  const presetsRaw = Array.isArray(src.availablePresets) ? src.availablePresets : Array.isArray(src.presets) ? src.presets : [];
  return {
    vllmConfigured: Boolean(src.managedVllmConfigured ?? src.vllmConfigured ?? src.managed_vllm_configured),
    managedVllmBaseUrl: typeof src.managedVllmBaseUrl === 'string' && src.managedVllmBaseUrl.startsWith('https://') ? src.managedVllmBaseUrl : '',
    fallbackConfigured: Boolean(src.fallbackConfigured ?? src.managedFallbackConfigured ?? src.fallback_configured),
    fallbackProvider: typeof src.fallbackProvider === 'string' ? src.fallbackProvider : '',
    multiLoraEnabled: Boolean(src.multiLoraEnabled ?? src.multi_lora_enabled ?? true),
    availablePresets: presetsRaw.filter((p): p is string => typeof p === 'string'),
    managedPoolReady: Boolean(src.managedPoolReady),
    isOperator: Boolean(src.isOperator),
  };
}

export function parseTeamsPayload(raw: unknown): TeamSummaryItem[] {
  if (!isObj(raw) || !Array.isArray(raw.teams)) return [];
  return raw.teams
    .filter((t): t is Record<string, unknown> => isObj(t) && typeof t.id === 'string' && typeof t.name === 'string')
    .map(t => ({ id: t.id as string, name: t.name as string, role: typeof t.role === 'string' ? t.role : 'viewer' }));
}

export function parseCreditWalletPayload(raw: unknown, fallbackTeamId = ''): CreditWalletView | null {
  const src = isObj(raw) && isObj(raw.wallet) ? raw.wallet : isObj(raw) ? raw : null;
  if (!src) return null;
  const tierRaw = src.planTier ?? src.plan_tier;
  const planTier: CreditWalletView['planTier'] =
    tierRaw === 'season_pass' || tierRaw === 'pro_byok' || tierRaw === 'campus_trial' ? tierRaw : 'campus_trial';
  const bal = src.balanceCredits ?? src.balance_credits;
  const res = src.reservedCredits ?? src.reserved_credits;
  if (typeof bal !== 'number' || !Number.isFinite(bal)) return null;
  const balanceCredits = Math.max(0, Math.floor(bal));
  const reservedCredits = typeof res === 'number' && Number.isFinite(res) ? Math.max(0, Math.floor(res)) : 0;
  const avail = src.availableCredits ?? src.available_credits;
  const availableCredits = typeof avail === 'number' && Number.isFinite(avail)
    ? Math.max(0, Math.floor(avail))
    : Math.max(0, balanceCredits - reservedCredits);
  const rawPlanLabel = typeof src.planLabel === 'string' ? sanitizePresetCopy(src.planLabel) : '';
  return {
    teamId: typeof (src.teamId ?? src.team_id) === 'string' ? String(src.teamId ?? src.team_id) : fallbackTeamId,
    planTier,
    planLabel: rawPlanLabel || PLAN_LABELS[planTier],
    balanceCredits,
    reservedCredits,
    availableCredits,
  };
}

function parseLedgerEntries(raw: unknown): CreditLedgerItem[] {
  if (!isObj(raw) || !Array.isArray(raw.recentEntries)) return [];
  const validKinds = new Set<string>(['grant', 'redeem', 'reserve', 'settle', 'refund']);
  const out: CreditLedgerItem[] = [];
  for (const item of raw.recentEntries) {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.kind !== 'string' || !validKinds.has(item.kind)) continue;
    const delta = typeof item.deltaCredits === 'number' && Number.isFinite(item.deltaCredits) ? Math.trunc(item.deltaCredits) : 0;
    out.push({
      id: item.id,
      kind: item.kind as CreditLedgerItem['kind'],
      deltaCredits: delta,
      note: sanitizePresetCopy(typeof item.note === 'string' ? item.note : ''),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
    });
  }
  return out;
}

function parseVouchers(raw: unknown): OperatorVoucherItem[] {
  if (!isObj(raw) || !Array.isArray(raw.vouchers)) return [];
  const out: OperatorVoucherItem[] = [];
  for (const item of raw.vouchers) {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.label !== 'string') continue;
    const status = item.status === 'active' || item.status === 'used_up' || item.status === 'expired' || item.status === 'revoked'
      ? item.status
      : 'active';
    out.push({
      id: item.id,
      label: sanitizePresetCopy(item.label),
      planLabel: sanitizePresetCopy(typeof item.planLabel === 'string' ? item.planLabel : '国赛冲奖季卡'),
      creditsAmount: typeof item.creditsAmount === 'number' ? item.creditsAmount : 0,
      maxUses: typeof item.maxUses === 'number' ? item.maxUses : 1,
      uses: typeof item.uses === 'number' ? item.uses : 0,
      status,
      expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : '',
    });
  }
  return out;
}

function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

type Form = { label: string; provider: ServiceProvider; baseUrl: string; model: string; maxOutputTokens: string; capabilities: ServiceCapability[] };
const blank = (): Form => ({ label: '', provider: 'openai', baseUrl: PROVIDER_BASES.openai, model: '', maxOutputTokens: '1024', capabilities: ['questionnaire', 'research', 'report', 'defense'] });
const providers: Record<ServiceProvider, { label: string; mark: string }> = {
  openai: { label: 'OpenAI', mark: 'O' }, anthropic: { label: 'Anthropic · Claude', mark: 'A' },
  gemini: { label: 'Google · Gemini', mark: 'G' }, deepseek: { label: 'DeepSeek', mark: 'D' },
  qwen: { label: '千问', mark: 'Q' }, compatible: { label: '其他兼容服务', mark: '+' },
};

function ServiceIcon({ kind }: { kind: 'key' | 'route' | 'refresh' | 'lock' | 'plus' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === 'key' ? <><circle cx="8.5" cy="8.5" r="4.5"/><path d="m12 12 8 8m-4-4 2-2m-5-1 2-2"/></>
      : kind === 'route' ? <><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="14" width="6" height="6" rx="1.5"/><path d="M9 7h6a3 3 0 0 1 3 3v4M6 10v7h9"/></>
        : kind === 'refresh' ? <><path d="M20 8a8 8 0 1 0 .2 7M20 3v5h-5"/></>
          : kind === 'lock' ? <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>
            : <path d="M12 5v14M5 12h14"/>}
  </svg>;
}

export default function HostedServices() { return <LoginRequired><ServicePanel/></LoginRequired>; }

function ServiceSummary({ service }: { service: Service }) {
  const summary = useContentReveal<HTMLDivElement>({ token: `${service.id}:${service.revision}` });
  const isManaged = service.model === 'evix-managed-standard' || service.model === 'evix-managed-flagship';
  return <div ref={summary}>
    <div className={styles.serviceHeading}>
      <span className={styles.providerMark} aria-hidden="true">{isManaged ? '⚡' : providers[service.provider].mark}</span>
      <div><p className={styles.providerName}>{isManaged ? '平台统一托管算力' : providers[service.provider].label}</p><h3>{service.label}</h3></div>
      <span className={styles.revision}>v{service.revision}</span>
    </div>
    <p className={styles.modelId}>{service.model}</p>
    <div className={styles.tags}>{service.capabilities.map(c => <span key={c}>{CAPABILITY_LABELS[c]}</span>)}</div>
  </div>;
}

function ServicePanel() {
  const nameInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'routing' | 'connections' | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const auth = useHostedSession();
  const [services, setServices] = useState<Service[]>([]);
  const [form, setForm] = useState<Form>(blank);
  const [editing, setEditing] = useState<Service | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [presets, setPresets] = useState<NeuralPresetItem[]>(() => [...FALLBACK_NEURAL_PRESETS]);
  const [hybridPlan, setHybridPlan] = useState<HybridPlanView>(DEFAULT_HYBRID_PLAN);
  const [managedStatus, setManagedStatus] = useState<ManagedStatusView | null>(null);
  const [teams, setTeams] = useState<TeamSummaryItem[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [wallet, setWallet] = useState<CreditWalletView | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<CreditLedgerItem[]>([]);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [provisionBusy, setProvisionBusy] = useState(false);

  // Operator credit & voucher studio states (rendered only when managedStatus.isOperator is true)
  const [vouchers, setVouchers] = useState<OperatorVoucherItem[]>([]);
  const [voucherLabel, setVoucherLabel] = useState('国赛冲奖赛季卡');
  const [voucherAmount, setVoucherAmount] = useState('1000');
  const [voucherMaxUses, setVoucherMaxUses] = useState('1');
  const [voucherDays, setVoucherDays] = useState('90');
  const [freshVoucher, setFreshVoucher] = useState<{ code: string; label: string; creditsAmount: number } | null>(null);
  const [grantAmount, setGrantAmount] = useState('500');
  const [grantNote, setGrantNote] = useState('管理员定向充值积分');
  const [operatorBusy, setOperatorBusy] = useState(false);

  const activeTab = tab ?? (loading || !services.length ? 'connections' : 'routing');
  const hasManagedServices = services.some(s => s.model === 'evix-managed-standard' || s.model === 'evix-managed-flagship');
  const changed = () => {
    const ownerId = auth.session?.user?.id;
    if (ownerId) window.dispatchEvent(new CustomEvent(MODEL_SERVICES_UPDATED_EVENT, { detail: { ownerId, identityEpoch: auth.identityEpoch } }));
  };
  const epoch = useRef(0), pending = useRef<{ method: string; path: string; body: Record<string, unknown> } | null>(null);
  const directory = useKeyedListMotion<HTMLElement>({ ids: services.map(service => service.id), activeId: editing?.id, enabled: !loading });

  const loadWalletForTeam = useCallback(async (teamId: string, guardEpoch: number) => {
    if (!teamId) return;
    try {
      const raw = await hostedRequest(`/api/teams/${encodeURIComponent(teamId)}/credits`);
      const parsed = parseCreditWalletPayload(raw, teamId);
      if (guardEpoch === epoch.current && parsed) {
        setWallet(parsed);
        setLedgerEntries(parseLedgerEntries(raw));
      }
    } catch { /* Optional SaaS wallet endpoint degrades silently when unavailable */ }
  }, []);

  const loadOperatorVouchers = useCallback(async (guardEpoch: number) => {
    try {
      const raw = await hostedRequest('/api/services/credit-vouchers');
      if (guardEpoch === epoch.current) setVouchers(parseVouchers(raw));
    } catch { /* Non-operator or optional endpoint degrades silently */ }
  }, []);

  const reload = useCallback(async () => {
    const n = ++epoch.current;
    setLoading(true);
    try {
      const rows = parseCollection(await hostedRequest('/api/services'), 'services', parseService, 8);
      if (n === epoch.current) setServices(rows);
    } catch (e) {
      if (n === epoch.current) setError(errorMessage(e));
    } finally {
      if (n === epoch.current) setLoading(false);
    }
    const [pRes, hRes, mRes, tRes] = await Promise.allSettled([
      hostedRequest('/api/services/neural-presets'),
      hostedRequest('/api/services/hybrid-plan'),
      hostedRequest('/api/services/managed-status'),
      hostedRequest('/api/teams'),
    ]);
    if (n !== epoch.current) return;
    if (pRes.status === 'fulfilled') setPresets(parseNeuralPresetsPayload(pRes.value));
    if (hRes.status === 'fulfilled') setHybridPlan(parseHybridPlanPayload(hRes.value));
    if (mRes.status === 'fulfilled') {
      const parsedStatus = parseManagedStatusPayload(mRes.value);
      setManagedStatus(parsedStatus);
      if (parsedStatus.isOperator) void loadOperatorVouchers(n);
    }
    if (tRes.status === 'fulfilled') {
      const list = parseTeamsPayload(tRes.value);
      setTeams(list);
      const targetTeam = list[0]?.id ?? '';
      setSelectedTeamId(prev => (prev && list.some(t => t.id === prev) ? prev : targetTeam));
      if (targetTeam) void loadWalletForTeam(targetTeam, n);
    }
  }, [loadWalletForTeam, loadOperatorVouchers]);

  useEffect(() => {
    const counter = epoch;
    pending.current = null;
    const timer = setTimeout(() => void reload(), 0);
    return () => {
      clearTimeout(timer);
      counter.current++;
      pending.current = null;
    };
  }, [reload, auth.identityEpoch]);

  function focusForm() { nameInput.current?.focus({ preventScroll: true }); nameInput.current?.scrollIntoView({ block: 'center', behavior: 'auto' }); }
  function edit(service: Service) { if (busy || uncertain) return; setAdvancedOpen(true); setEditing(service); setForm({ ...service, maxOutputTokens: String(service.maxOutputTokens) }); setKey(''); setError(''); setNotice('密钥留空会保留原密钥；更换服务商或地址需重新填写。'); focusForm(); }
  function provider(value: ServiceProvider) { setForm(f => ({ ...f, provider: value, baseUrl: value === 'compatible' ? '' : PROVIDER_BASES[value] })); }

  async function enableManagedCompute() {
    if (provisionBusy || busy) return;
    setProvisionBusy(true);
    setError('');
    try {
      const res = await auth.mutate('/api/services/managed-provision', {});
      if (isObj(res) && Array.isArray(res.services)) {
        setServices(parseCollection(res, 'services', parseService, 8));
      }
      if (selectedTeamId) await loadWalletForTeam(selectedTeamId, epoch.current);
      setNotice('已启用平台统一托管算力（标准极速与国赛旗舰两档），可直接在对话与报告写作中使用。');
      changed();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProvisionBusy(false);
    }
  }

  async function selectPreset(preset: NeuralPresetItem) {
    if (busy || uncertain) return;
    setError('');
    setEditing(null);
    setAdvancedOpen(true);
    setTab('connections');
    const currentBase = form.provider === 'compatible' && form.baseUrl.trim().startsWith('https://')
      ? form.baseUrl.trim()
      : managedStatus?.managedVllmBaseUrl || '';
    if (currentBase) {
      try {
        const res = await auth.mutate('/api/services/neural-presets/config', {
          presetId: preset.presetId,
          baseUrl: currentBase,
          maxOutputTokens: preset.recommendedMaxOutputTokens,
        });
        if (isObj(res) && isObj(res.serviceConfig)) {
          const cfg = res.serviceConfig;
          setForm({
            label: sanitizePresetCopy(typeof cfg.label === 'string' ? cfg.label : preset.shortTag),
            provider: 'compatible',
            baseUrl: typeof cfg.baseUrl === 'string' ? cfg.baseUrl : currentBase,
            model: typeof cfg.model === 'string' ? cfg.model : preset.vllmServedModelName,
            maxOutputTokens: String(typeof cfg.maxOutputTokens === 'number' ? cfg.maxOutputTokens : preset.recommendedMaxOutputTokens),
            capabilities: Array.isArray(cfg.capabilities) ? (cfg.capabilities as ServiceCapability[]) : preset.serviceCapabilities,
          });
          setNotice(`已校验并载入 ${preset.shortTag} 推荐参数${preset.provenanceWarning ? `。${preset.provenanceWarning}` : '，填写访问密钥即可加密保存。'}`);
          focusForm();
          return;
        }
      } catch { /* Fall back to local preset template when endpoint URL is not yet operator-allowlisted */ }
    }
    setForm({
      label: preset.shortTag,
      provider: 'compatible',
      baseUrl: currentBase,
      model: preset.vllmServedModelName,
      maxOutputTokens: String(preset.recommendedMaxOutputTokens),
      capabilities: preset.serviceCapabilities,
    });
    setNotice(`已填入 ${preset.shortTag}（${preset.vllmServedModelName}）参数${preset.provenanceWarning ? `。${preset.provenanceWarning}` : '，请核对服务地址与访问密钥后保存。'}`);
    focusForm();
  }

  async function applyHybridPlan() {
    const ownerId = auth.session?.user?.id ?? null;
    if (!ownerId || !services.length) {
      setAdvancedOpen(true);
      setTab('connections');
      setNotice('请先在服务接入页保存至少一项模型服务，再一键应用混合推荐分工。');
      return;
    }
    const routing = await import('@/lib/agent/model-routing');
    const byModel = (m: string, cap: ServiceCapability) =>
      services.find(s => s.capabilities.includes(cap) && s.model.toLowerCase().includes(m.toLowerCase()));
    const frontier = services.find(s => s.provider !== 'compatible') ?? byModel(hybridPlan.defaultAlternativeModel, 'research') ?? services[0];
    let applied = 0;
    if (frontier) { routing.setDefaultModelPreference(ownerId, frontier.id); applied++; }
    const qSvc = byModel(hybridPlan.questionnaireModel, 'questionnaire');
    if (qSvc) { routing.setStageModelPreference(ownerId, 'survey.questionnaire', qSvc.id); applied++; }
    const dSvc = byModel(hybridPlan.reportDraftModel, 'report') ?? byModel(hybridPlan.defaultAlternativeModel, 'report');
    if (dSvc) { routing.setStageModelPreference(ownerId, 'report.draft', dSvc.id); applied++; }
    const rSvc = byModel('writer-v3', 'report') ?? byModel(hybridPlan.reviewerModel, 'report') ?? dSvc;
    if (rSvc) { routing.setStageModelPreference(ownerId, 'report.revision', rSvc.id); applied++; }
    setAdvancedOpen(true);
    setTab('routing');
    setError('');
    setNotice(`已按前沿主干与专精微调方案更新 ${applied} 项模型分工设置。`);
  }

  async function submitRedeem(e: FormEvent) {
    e.preventDefault();
    const cleaned = redeemCode.trim();
    if (!selectedTeamId || !cleaned || redeemBusy) return;
    setRedeemBusy(true);
    setError('');
    try {
      const receipt = await auth.mutate(`/api/teams/${encodeURIComponent(selectedTeamId)}/credits/redeem`, {
        code: cleaned,
        idempotencyKey: crypto.randomUUID(),
      });
      const updated = parseCreditWalletPayload(receipt, selectedTeamId);
      if (updated) {
        setWallet(updated);
        const entries = parseLedgerEntries(receipt);
        if (entries.length) setLedgerEntries(entries);
      } else {
        await loadWalletForTeam(selectedTeamId, epoch.current);
      }
      setRedeemCode('');
      setNotice('赛季激活码核销成功，赛队可用研究额度已实时更新。');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRedeemBusy(false);
    }
  }

  async function mintOperatorVoucher(e: FormEvent) {
    e.preventDefault();
    const amt = Number(voucherAmount);
    const uses = Number(voucherMaxUses);
    const days = Number(voucherDays);
    if (!voucherLabel.trim() || !Number.isInteger(amt) || amt < 1 || !Number.isInteger(uses) || uses < 1 || !Number.isInteger(days) || days < 1) {
      setError('请填写完整的充值码说明、积分数、可用次数与有效天数。');
      return;
    }
    setOperatorBusy(true);
    setError('');
    try {
      const created = await auth.mutate('/api/services/credit-vouchers', {
        label: voucherLabel.trim(),
        creditsAmount: amt,
        planTier: amt >= 1000 ? 'season_pass' : 'campus_trial',
        maxUses: uses,
        days,
      });
      if (isObj(created) && typeof created.code === 'string') {
        setFreshVoucher({ code: created.code, label: voucherLabel.trim(), creditsAmount: amt });
        setNotice(`已生成 ${amt} 积分充值码，请立即复制发送给对应赛队。`);
      }
      await loadOperatorVouchers(epoch.current);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOperatorBusy(false);
    }
  }

  async function grantCreditsDirectly(e: FormEvent) {
    e.preventDefault();
    const amt = Number(grantAmount);
    if (!selectedTeamId || !Number.isInteger(amt) || amt < 1) {
      setError('请先选择目标赛队并填写有效的充值积分数。');
      return;
    }
    setOperatorBusy(true);
    setError('');
    try {
      const receipt = await auth.mutate(`/api/teams/${encodeURIComponent(selectedTeamId)}/credits/ledger`, {
        kind: 'grant',
        amount: amt,
        idempotencyKey: crypto.randomUUID(),
        note: grantNote.trim() || '管理员定向充值积分',
      });
      const updated = parseCreditWalletPayload(receipt, selectedTeamId);
      if (updated) {
        setWallet(updated);
        setLedgerEntries(parseLedgerEntries(receipt));
      }
      setNotice(`已为当前赛队直接充入 +${amt} 积分。`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOperatorBusy(false);
    }
  }

  async function revokeVoucher(id: string) {
    setOperatorBusy(true);
    setError('');
    try {
      await auth.mutate(`/api/services/credit-vouchers/${encodeURIComponent(id)}/revoke`, {});
      setNotice('该批次充值码已作废。');
      await loadOperatorVouchers(epoch.current);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOperatorBusy(false);
    }
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault(); setError('');
    if (!pending.current) {
      const maxOutputTokens = Number(form.maxOutputTokens);
      if (!form.label.trim() || !form.model.trim() || !form.capabilities.length || !Number.isInteger(maxOutputTokens) || maxOutputTokens < 128 || maxOutputTokens > 4096) { setError('请填写名称、模型、至少一项能力，以及128–4096的整数输出上限。'); return; }
      if (!editing && !key) { setError('首次保存需要填写访问密钥。'); return; }
      if (editing && (editing.provider !== form.provider || editing.baseUrl !== form.baseUrl) && !key) { setError('更换服务商或地址需要重新填写访问密钥。'); return; }
      pending.current = { method: editing ? 'PUT' : 'POST', path: editing ? `/api/services/${editing.id}` : '/api/services', body: { label: form.label.trim(), provider: form.provider, baseUrl: form.baseUrl, model: form.model.trim(), maxOutputTokens, capabilities: form.capabilities, ...(key ? { apiKey: key } : {}), ...(editing ? { expectedRevision: editing.revision } : {}), idempotencyKey: crypto.randomUUID() } };
    }
    setBusy(true);
    try { const operation = pending.current; parseService(await auth.mutate(operation.path, operation.body, operation.method)); pending.current = null; setUncertain(false); setEditing(null); setForm(blank()); setNotice('服务配置已保存。各研究步骤可以选择这个命名服务。'); await reload(); changed(); }
    catch (e) { setError(errorMessage(e)); if(e instanceof HostedApiError && e.status>=400 && e.status<500){pending.current=null;setUncertain(false);if(e.status===409)void reload();}else setUncertain(true); }
    finally { setKey(''); setBusy(false); }
  }
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const removeCancelRef = useRef<HTMLButtonElement>(null);
  const removeTriggerRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  useEffect(() => {
    if (!confirmRemoveId) return;
    removeCancelRef.current?.focus();
    const id = confirmRemoveId;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmRemoveId(null);
        queueMicrotask(() => removeTriggerRefs.current.get(id)?.focus());
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('keydown', onKey);
    return () => { if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('keydown', onKey); };
  }, [confirmRemoveId]);
  async function remove(service: Service) {
    const nextServiceId = services.find(item => item.id !== service.id)?.id ?? null;
    setConfirmRemoveId(null); setBusy(true); setError('');
    try {
      await auth.mutate(`/api/services/${service.id}`, { expectedRevision: service.revision, idempotencyKey: crypto.randomUUID() }, 'DELETE');
      if (editing?.id === service.id) { setEditing(null); setForm(blank()); setKey(''); }
      setNotice('服务配置已移除。'); await reload(); changed();
      queueMicrotask(() => {
        if (nextServiceId && removeTriggerRefs.current.get(nextServiceId)) removeTriggerRefs.current.get(nextServiceId)?.focus();
        else nameInput.current?.focus();
      });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  const managedText = managedStatus?.vllmConfigured
    ? `平台托管专精多适配器节点在线${managedStatus.fallbackConfigured ? ' · 前沿备用通道就绪' : ''}`
    : managedStatus?.fallbackConfigured || managedStatus?.managedPoolReady
      ? '平台统一算力池在线 · 按积分即开即用，免配密钥'
      : '赛队算力钱包与按需计费已就绪';

  return <div className={styles.services} data-self-styled>
    <section className={`${styles.saasCard} ${styles.walletHero}`} data-testid="team-credit-wallet-card" aria-labelledby="team-wallet-heading">
      <div className={styles.saasHeader}>
        <div>
          <span className={styles.heroKicker}>平台统一算力池 · 免配第三方密钥</span>
          <h2 id="team-wallet-heading">赛队算力钱包与积分中心</h2>
          <p>{managedText}。任务中断或调用失败自动全额退回预扣积分。</p>
        </div>
        <div className={styles.heroHeaderRight}>
          <span className={styles.tierBadge}>{wallet?.planLabel ?? '高校体验版'}</span>
          {!hasManagedServices && (
            <button type="button" className={styles.primary} disabled={provisionBusy || loading} onClick={() => void enableManagedCompute()}>
              {provisionBusy ? '正在启用…' : '一键启用平台托管算力'}
            </button>
          )}
        </div>
      </div>

      <div className={styles.walletGrid}>
        <div className={styles.walletLeft}>
          {teams.length > 0 && (
            <label>
              当前关联赛队
              <select
                value={selectedTeamId}
                onChange={e => {
                  const nextId = e.target.value;
                  setSelectedTeamId(nextId);
                  void loadWalletForTeam(nextId, epoch.current);
                }}
              >
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <div className={styles.walletMetrics}>
            <div className={styles.walletMetricHighlight}><span>可用积分</span><strong>{wallet ? wallet.availableCredits : '—'}</strong></div>
            <div><span>账面总额</span><strong>{wallet ? wallet.balanceCredits : '—'}</strong></div>
            <div><span>运行预扣冻结</span><strong>{wallet ? wallet.reservedCredits : 0}</strong></div>
          </div>
          <form className={styles.redeemForm} onSubmit={submitRedeem}>
            <label>
              赛季充值激活码
              <input
                data-testid="redeem-code-input"
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                placeholder="输入 12 位学校团购码或充值激活码"
                value={redeemCode}
                disabled={redeemBusy || !selectedTeamId}
                onChange={e => setRedeemCode(e.target.value)}
              />
            </label>
            <button type="submit" className={styles.primary} data-testid="redeem-code-submit" disabled={redeemBusy || !selectedTeamId || !redeemCode.trim()}>
              {redeemBusy ? '正在核销…' : '立即兑换积分'}
            </button>
          </form>
        </div>

        <div className={styles.priceBoard} aria-label="透明积分消耗价目表">
          <div className={styles.priceBoardHead}>
            <strong>透明积分消耗标准</strong>
            <span>本地统计与导出永久 0 积分</span>
          </div>
          <div className={styles.priceList}>
            {CREDIT_PRICE_ROWS.map(row => (
              <div key={row.name} className={styles.priceRow}>
                <span>{row.name}</span>
                <strong>{row.cost}<small>{row.unit}</small></strong>
              </div>
            ))}
          </div>
        </div>
      </div>

      <HostedReceipt text={error} tone="alert"/>
      <HostedReceipt text={notice}/>
    </section>

    {ledgerEntries.length > 0 && (
      <section className={styles.saasCard} aria-labelledby="credit-ledger-heading">
        <div className={styles.saasHeader}>
          <div>
            <h2 id="credit-ledger-heading">最近算力积分账单明细</h2>
            <p>每笔充值、任务扣减与异常退回均有不可篡改账本流水记录。</p>
          </div>
        </div>
        <div className={styles.planTableWrap}>
          <table className={styles.planTable} aria-label="最近算力积分账单明细">
            <thead>
              <tr><th>操作说明</th><th>类型</th><th>积分变动</th><th>时间</th></tr>
            </thead>
            <tbody>
              {ledgerEntries.slice(0, 12).map(entry => (
                <tr key={entry.id}>
                  <td>{entry.note || LEDGER_KIND_LABELS[entry.kind]}</td>
                  <td><span className={styles.ledgerKind}>{LEDGER_KIND_LABELS[entry.kind]}</span></td>
                  <td>
                    <span className={styles.ledgerDelta} data-sign={entry.deltaCredits > 0 ? 'plus' : entry.deltaCredits < 0 ? 'minus' : 'zero'}>
                      {entry.deltaCredits > 0 ? `+${entry.deltaCredits}` : entry.deltaCredits}
                    </span>
                  </td>
                  <td>{formatShortDate(entry.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )}

    {managedStatus?.isOperator && (
      <section className={styles.saasCard} aria-labelledby="operator-credit-studio-heading">
        <div className={styles.saasHeader}>
          <div>
            <span className={styles.heroKicker}>平台运营管理员专属</span>
            <h2 id="operator-credit-studio-heading">发放充值激活码与赛队直接充值</h2>
            <p>支持批量签发 12 位积分激活码发给参赛队，或直接向当前选中赛队充入积分。</p>
          </div>
        </div>
        <div className={styles.operatorGrid}>
          <form className={styles.operatorBox} onSubmit={mintOperatorVoucher}>
            <h3>生成 12 位积分充值码</h3>
            <div className={styles.quickAmtRow}>
              {[
                { label: '+200 体验卡', amt: '200' },
                { label: '+1000 省赛卡', amt: '1000' },
                { label: '+3000 国赛冲金卡', amt: '3000' },
              ].map(preset => (
                <button key={preset.amt} type="button" className={styles.secondary} onClick={() => { setVoucherAmount(preset.amt); setVoucherLabel(preset.label.replace(/^\+\d+\s*/u, '')); }}>
                  {preset.label}
                </button>
              ))}
            </div>
            <label>用途备注<input value={voucherLabel} maxLength={80} required disabled={operatorBusy} onChange={e => setVoucherLabel(e.target.value)}/></label>
            <div className={styles.operatorTriple}>
              <label>面额积分<input type="number" min={1} max={1000000} value={voucherAmount} required disabled={operatorBusy} onChange={e => setVoucherAmount(e.target.value)}/></label>
              <label>可领队数<input type="number" min={1} max={1000} value={voucherMaxUses} required disabled={operatorBusy} onChange={e => setVoucherMaxUses(e.target.value)}/></label>
              <label>有效天数<input type="number" min={1} max={365} value={voucherDays} required disabled={operatorBusy} onChange={e => setVoucherDays(e.target.value)}/></label>
            </div>
            <button type="submit" className={styles.primary} disabled={operatorBusy || !voucherLabel.trim()}>
              {operatorBusy ? '正在签发…' : '签发新充值码'}
            </button>
            {freshVoucher && (
              <div className={styles.freshCodeBox} role="status">
                <span>“{freshVoucher.label}”（+{freshVoucher.creditsAmount} 积分，仅显示一次）</span>
                <div>
                  <code>{freshVoucher.code}</code>
                  <button type="button" className={styles.secondary} onClick={() => { void navigator.clipboard?.writeText(freshVoucher.code); setNotice('已复制充值激活码。'); }}>
                    复制充值码
                  </button>
                </div>
              </div>
            )}
          </form>

          <form className={styles.operatorBox} onSubmit={grantCreditsDirectly}>
            <h3>为当前选中赛队直接充值</h3>
            <p className={styles.fieldHelp}>无需发送激活码，直接向“{teams.find(t => t.id === selectedTeamId)?.name ?? '未选择赛队'}”的钱包入账积分。</p>
            <label>直接充入积分数<input type="number" min={1} max={1000000} value={grantAmount} required disabled={operatorBusy || !selectedTeamId} onChange={e => setGrantAmount(e.target.value)}/></label>
            <label>入账说明<input value={grantNote} maxLength={120} disabled={operatorBusy || !selectedTeamId} onChange={e => setGrantNote(e.target.value)}/></label>
            <button type="submit" className={styles.secondary} disabled={operatorBusy || !selectedTeamId}>
              {operatorBusy ? '正在入账…' : '确认直接充值'}
            </button>
          </form>
        </div>

        {vouchers.length > 0 && (
          <div className={styles.planTableWrap}>
            <table className={styles.planTable} aria-label="已签发积分充值码批次">
              <thead><tr><th>用途备注</th><th>面额</th><th>已领 / 上限</th><th>状态</th><th>到期时间</th><th>操作</th></tr></thead>
              <tbody>
                {vouchers.slice(0, 12).map(v => (
                  <tr key={v.id}>
                    <td>{v.label}</td>
                    <td><code>+{v.creditsAmount}</code></td>
                    <td>{v.uses} / {v.maxUses}</td>
                    <td><span className={styles.ledgerKind}>{VOUCHER_STATUS_LABELS[v.status]}</span></td>
                    <td>{formatShortDate(v.expiresAt)}</td>
                    <td>
                      {v.status === 'active'
                        ? <button type="button" className={styles.removeButton} disabled={operatorBusy} onClick={() => void revokeVoucher(v.id)}>作废</button>
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )}

    <details
      className={styles.advancedGate}
      open={advancedOpen}
      onToggle={event => setAdvancedOpen(event.currentTarget.open)}
    >
      <summary className={styles.advancedGateSummary}>
        <div>
          <strong>高级选项：机构私有算力节点接入与分阶段分工</strong>
          <span>普通参赛队无需配置，直接使用上方平台统一积分即可；仅高校实验室自建节点或定制分工时展开。</span>
        </div>
        <span className={styles.accountScope}><ServiceIcon kind="lock"/>{services.length} 项服务</span>
      </summary>

      <div className={styles.advancedGateBody}>
        <div className={styles.navigation}>
          <div className={styles.tabs} role="tablist" aria-label="模型设置" onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'connections' : event.key === 'End' ? 'routing' : activeTab === 'connections' ? 'routing' : 'connections';
            setTab(next); document.getElementById(`model-${next}-tab`)?.focus();
          }}>
            <button type="button" role="tab" id="model-connections-tab" aria-selected={activeTab === 'connections'} aria-controls="model-connections-panel" tabIndex={activeTab === 'connections' ? 0 : -1} onClick={() => setTab('connections')}><ServiceIcon kind="key"/>服务接入</button>
            <button type="button" role="tab" id="model-routing-tab" aria-selected={activeTab === 'routing'} aria-controls="model-routing-panel" tabIndex={activeTab === 'routing' ? 0 : -1} onClick={() => setTab('routing')}><ServiceIcon kind="route"/>任务分工</button>
          </div>
        </div>

        <div className={styles.saasDeck}>
          <section className={styles.saasCard} data-testid="hybrid-plan-card" aria-labelledby="hybrid-plan-heading">
            <div className={styles.saasHeader}>
              <div>
                <h2 id="hybrid-plan-heading">前沿主干与专精微调推荐分工</h2>
                <p>通用规划走前沿服务，问卷、润色、审稿与预测试交由专精微调模型。</p>
              </div>
              <button type="button" className={styles.secondary} data-testid="apply-hybrid-plan-btn" onClick={() => void applyHybridPlan()}>
                一键应用推荐分工
              </button>
            </div>
            <div className={styles.planTableWrap}>
              <table className={styles.planTable} aria-label="前沿主干与专精微调角色推荐分工表">
                <thead><tr><th>研究环节</th><th>推荐模型标识</th><th>职责定位</th></tr></thead>
                <tbody>
                  <tr><td>全局研究规划主干</td><td><code>{hybridPlan.defaultAlternativeModel}</code></td><td>选题推演与跨章调度</td></tr>
                  <tr><td>问卷变量与题项起草</td><td><code>{hybridPlan.questionnaireModel}</code></td><td>构念分解与跳题约束</td></tr>
                  <tr><td>章节拟稿与学术语态</td><td><code>{hybridPlan.reportDraftModel}</code></td><td>锁数改写与因果克制</td></tr>
                  <tr><td>审稿复核与预测试探针</td><td><code>{hybridPlan.reviewerModel}</code> / <code>{hybridPlan.siliconModel}</code></td><td>表文核查与问卷探针</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.presetShelf} data-testid="neural-presets-shelf" aria-labelledby="neural-presets-heading">
            <div className={styles.saasHeader}>
              <div>
                <h2 id="neural-presets-heading">证见专精微调模型预设架</h2>
                <p>一键填入经过国奖基准评测验证的专精模型名称、输出上限与能力标签。</p>
              </div>
            </div>
            <div className={styles.presetGrid}>
              {presets.map(preset => (
                <article key={preset.presetId} className={styles.presetItem}>
                  <div>
                    <strong>{preset.shortTag}</strong>
                    <p>{preset.displayName}</p>
                    <small>{preset.vllmServedModelName} · 上限 {preset.recommendedMaxOutputTokens} 词元</small>
                  </div>
                  <button
                    type="button"
                    className={styles.secondary}
                    data-testid={`preset-apply-${preset.presetId}`}
                    disabled={busy || uncertain}
                    onClick={() => void selectPreset(preset)}
                  >
                    一键选填参数
                  </button>
                </article>
              ))}
            </div>
          </section>
        </div>

        <div id="model-routing-panel" role="tabpanel" aria-labelledby="model-routing-tab" hidden={activeTab !== 'routing'}>
          <ModelRoutingSettings owner={auth.session?.user?.id ?? null} services={services} loading={loading} onManageServices={() => setTab('connections')}/>
        </div>
        <div id="model-connections-panel" role="tabpanel" aria-labelledby="model-connections-tab" hidden={activeTab !== 'connections'}>
          <div className={styles.layout}>
            <section className={styles.formCard} aria-labelledby="service-form-title">
              <header className={styles.formHeader}>
                <span className={styles.headerIcon}><ServiceIcon kind={editing ? 'key' : 'plus'}/></span>
                <div><h2 id="service-form-title">{editing ? `修改 ${editing.label}` : '接入私有研究节点'}</h2><p>{editing ? '更新配置后，后续调用使用新版本。' : '仅面向自建实验室节点的团队，普通用户直接使用平台积分即可。'}</p></div>
              </header>
              <form onSubmit={submit}>
                <fieldset disabled={busy || uncertain || loading}>
                  <div className={styles.fieldGrid}>
                    <label>配置名称<input ref={nameInput} required maxLength={80} placeholder="例如学院实验室节点" value={form.label} onChange={e => setForm(f => ({ ...f, label: e.target.value }))}/></label>
                    <label>服务商<select value={form.provider} onChange={e => provider(e.target.value as ServiceProvider)}>{(Object.keys(providers) as ServiceProvider[]).map(value => <option key={value} value={value}>{providers[value].label}</option>)}</select></label>
                  </div>
                  <label>服务模型名称<input required maxLength={120} placeholder="填写服务商提供的服务模型名称" value={form.model} onChange={e => setForm(f => ({ ...f, model: e.target.value }))}/></label>
                  <label><span className={styles.labelRow}>访问密钥<span>{editing ? '留空保留原密钥' : '加密保存，不回显'}</span></span><input type="password" autoComplete="off" data-lpignore="true" spellCheck={false} maxLength={512} value={key} placeholder="输入访问密钥" onChange={e => setKey(e.target.value)}/></label>
                  <fieldset className={styles.capabilities}><legend>可用任务</legend><div>{(Object.keys(CAPABILITY_LABELS) as ServiceCapability[]).map(c => <label key={c} data-checked={form.capabilities.includes(c)}><input type="checkbox" checked={form.capabilities.includes(c)} onChange={e => setForm(f => ({ ...f, capabilities: e.target.checked ? [...f.capabilities, c] : f.capabilities.filter(x => x !== c) }))}/>{CAPABILITY_LABELS[c]}</label>)}</div></fieldset>
                  <details className={styles.advanced} open={form.provider === 'compatible'}>
                    <summary>高级设置<span>服务地址与输出上限</span></summary>
                    <label>服务地址<input required maxLength={512} value={form.baseUrl} readOnly={form.provider !== 'compatible'} onChange={e => setForm(f => ({ ...f, baseUrl: e.target.value }))}/></label>
                    <p className={styles.fieldHelp}>兼容地址须经服务器管理员批准，不含密钥、账号参数或本机地址。</p>
                    <label>单次输出上限（词元）<input type="number" min={128} max={4096} step={1} required value={form.maxOutputTokens} onChange={e => setForm(f => ({ ...f, maxOutputTokens: e.target.value }))}/></label>
                  </details>
                  <div className={styles.formActions}>
                    <button type="submit" className={styles.primary} disabled={!editing && services.length >= 8}>{busy ? '正在保存…' : editing ? '保存修改' : '加密保存配置'}<span aria-hidden="true">→</span></button>
                    {editing && <button type="button" className={styles.secondary} onClick={() => { setEditing(null); setForm(blank()); setKey(''); focusForm(); }}>取消修改</button>}
                  </div>
                  {!editing && services.length >= 8 && <p className={styles.fieldHelp}>已达 8 项上限，移除一项后可继续添加。</p>}
                </fieldset>
              </form>
              {uncertain && <div className="hosted-notice" role="status"><p>保存状态待核对。重试沿用原请求、原密钥和原内容。</p><div className={styles.receiptActions}><button type="button" className={styles.secondary} disabled={busy} onClick={() => void submit()}>核对并重试原保存</button><button type="button" className={styles.secondary} disabled={busy} onClick={() => { pending.current = null; setUncertain(false); setKey(''); void reload(); }}>取消重试，刷新列表</button></div></div>}
              {busy && <p className="hosted-pending-status" role="status"><span aria-hidden="true"/>正在处理配置请求…</p>}
              <p className={styles.privacy}><ServiceIcon kind="lock"/><span>密钥不存入浏览器，仅你本人可用。</span></p>
            </section>
            <section className={styles.directory} ref={directory} aria-busy={loading} aria-labelledby="service-directory-title">
              <i className="hosted-step-marker" data-motion-marker aria-hidden="true" hidden/>
              <header className={styles.directoryHeader}><div><h2 id="service-directory-title">已启用的算力与服务</h2><span className={styles.count}>{services.length}<span> / 8</span></span></div><button type="button" className={styles.refresh} aria-label="刷新服务列表" data-pending={loading || undefined} disabled={loading || busy} onClick={() => void reload()}><ServiceIcon kind="refresh"/>刷新</button></header>
              {loading ? <div className={styles.loading} role="status"><span/>正在读取配置…</div>
                : !services.length ? <div className={styles.empty}>
                  <div className={styles.emptyIllustration} aria-hidden="true"><span>Q</span><span>D</span><span>I</span><span>A</span><ServiceIcon kind="route"/></div>
                  <h3>推荐使用平台统一托管算力</h3><p>点击上方“一键启用平台托管算力”，免配密钥按积分即开即用。</p>
                  <button type="button" className={styles.secondary} disabled={busy || uncertain} onClick={() => nameInput.current?.focus()}><ServiceIcon kind="plus"/>添加私有节点</button>
                </div>
                  : <div className={styles.serviceList}>{services.map(s => {
                    const isManaged = s.model === 'evix-managed-standard' || s.model === 'evix-managed-flagship';
                    return <article key={s.id} data-motion-id={s.id} className={styles.serviceCard} data-selected={editing?.id === s.id}>
                      <ServiceSummary service={s}/>
                      <footer className={styles.cardActions}>
                        {!isManaged
                          ? <button type="button" className={styles.editButton} disabled={busy || uncertain} aria-label={`修改 ${s.label} 的配置`} onClick={() => edit(s)}>修改配置<span aria-hidden="true">↗</span></button>
                          : <span className={styles.fieldHelp}>平台统一维护 · 按积分计费</span>}
                        {confirmRemoveId === s.id ? <span role="group" aria-label={`确认移除 ${s.label}`} style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}><span className={styles.fieldHelp}>移除后可随时重新启用</span><button type="button" className={styles.removeButton} disabled={busy || uncertain} aria-label={`确认移除 ${s.label}`} onClick={() => void remove(s)}>确认移除</button><button ref={removeCancelRef} type="button" className={styles.secondary} onClick={() => { setConfirmRemoveId(null); queueMicrotask(() => removeTriggerRefs.current.get(s.id)?.focus()); }}>取消</button></span> : <button ref={el => { removeTriggerRefs.current.set(s.id, el); }} type="button" className={styles.removeButton} disabled={busy || uncertain} aria-label={`移除 ${s.label}`} onClick={() => setConfirmRemoveId(s.id)}>移除</button>}
                      </footer>
                    </article>;
                  })}</div>}
            </section>
          </div>
        </div>
      </div>
    </details>
  </div>;
}
