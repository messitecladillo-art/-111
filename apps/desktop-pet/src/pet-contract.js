/**
 * Skin-pack, IPC envelope & telemetry contract shared by Browser Preview, Tauri v2, and PySide6 hosts.
 * Zero framework dependencies; ES2022 standard library only.
 */

export const PET_STATES = Object.freeze([
  'idle',
  'thinking',
  'working',
  'awaiting_approval',
  'redteam_alert',
  'error',
  'done',
  'dragging',
]);

export const COMPANION_IPC_CHANNEL = 'evix:desktop-pet:v1';
export const MAX_IPC_PAYLOAD_BYTES = 65_536;

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const SECRET_TOKEN_RE =
  /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|re_[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{10,})/giu;
const INTERNAL_JARGON_RULES = [
  [/\bReAct\b/giu, '多步实证'],
  [/\bEpistemicGraph\b/giu, '论证链路'],
  [/\bRunLease\b/giu, '运行配额'],
  [/\bBYOK\b/giu, '专属服务'],
  [/\bAtypica\b/giu, '深度访谈'],
  [/\bBento\b/giu, '复合信息图'],
  [/\bDAG\b|有向无环图|有向图/gu, '研究流程'],
  [/算子/gu, '统计方法'],
  [/沙盒/gu, '隔离环境'],
  [/大模型|大语言模型/gu, '生成模型'],
  [/提示词/gu, '研究指令'],
  [/\bAgent\b/gu, '研究助手'],
];
const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/u;
const DANGEROUS_FRAME_SCHEME_RE = /^(?:javascript|vbscript|file|ws|wss):|^data:(?!image\/(?:png|webp|gif|jpeg);base64,)/iu;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Default fallback dialogue when a custom persona omits an event key. */
export const DEFAULT_LINES = Object.freeze({
  idle: ['在桌角候命，有调研卡壳随时敲我。'],
  thinking: ['正在对齐核心母洞察与抽样边界……'],
  working: ['研究任务正在稳步推进，我先替你盯着。'],
  awaiting_approval: ['停在人工确认环节了，批不批给句话。'],
  redteam_alert: ['先别急着导出，质控审阅发现这里有硬伤。'],
  error: ['上游连接受阻或触发限流了，等冷却还是查回执？'],
  done: ['这一阶段跑通收工，记得抽查盲审脱敏。'],
  dragging: ['轻点拎，思路都快被晃散了。'],
  headpat: ['少摸头，多核对几个控制变量。'],
  poke: ['我只是桌宠兼审稿搭档，不是许愿池。'],
  fileDrop: ['已收到拖入文件，准备送去预检入口扫一遍吗？'],
});

export function sanitizeCompanionText(raw, maxLen = 220) {
  let text = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, ' ')
    .replace(FORBIDDEN_BRACKETS_RE, '')
    .replace(SECRET_TOKEN_RE, '已脱敏密钥');
  for (const [pattern, replacement] of INTERNAL_JARGON_RULES) {
    text = text.replace(pattern, replacement);
  }
  text = text
    .replace(/\bp\s*=\s*0\.0{3,}\b/giu, 'p < 0.0001')
    .replace(/\bp=([0-9]+\.[0-9]+)/giu, 'p = $1')
    .replace(/^([\u4e00-\u9fa5A-Za-z0-9]{2,10})：\s*/u, '$1，')
    .replace(/\s+/gu, ' ')
    .trim();
  return text.slice(0, maxLen);
}

export function isSafeFrameSpecifier(specifier) {
  if (typeof specifier !== 'string') return false;
  const trimmed = specifier.trim().replaceAll('\\', '/');
  if (!trimmed || trimmed.length > 512) return false;
  if (/[\u0000-\u001f\u007f"'<>]/u.test(trimmed)) return false;
  if (DANGEROUS_FRAME_SCHEME_RE.test(trimmed)) return false;
  const segments = trimmed.split('/');
  if (segments.includes('..')) return false;
  return true;
}

function sanitizePaletteColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return SAFE_HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function clampCanvasDimension(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(64, Math.min(1024, Math.round(num)));
}

function hasForbiddenProtoKey(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 8) return depth > 8;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) return true;
    if (hasForbiddenProtoKey(obj[key], depth + 1)) return true;
  }
  return false;
}

export function validateSkinManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('皮肤清单必须为有效的 JSON 对象。');
  }
  if (hasForbiddenProtoKey(raw)) {
    throw new Error('皮肤清单包含受禁原型属性字段。');
  }
  if (raw.schema !== 'evix-pet-skin/v1') {
    throw new Error('不支持的皮肤清单协议版本。');
  }
  if (typeof raw.id !== 'string' || !/^[a-z0-9-]{1,64}$/u.test(raw.id)) {
    throw new Error('皮肤标识仅允许小写字母、数字与短横线。');
  }
  if (raw.renderer !== 'vector-rig' && raw.renderer !== 'sprite-frames') {
    throw new Error('不支持的皮肤渲染模式。');
  }
  if (raw.palette !== undefined) {
    if (!raw.palette || typeof raw.palette !== 'object' || Array.isArray(raw.palette)) {
      throw new Error('皮肤色板定义必须为对象。');
    }
    for (const colorVal of Object.values(raw.palette)) {
      if (typeof colorVal !== 'string' || !SAFE_HEX_COLOR_RE.test(colorVal.trim())) {
        throw new Error('皮肤色板仅允许标准十六进制色值。');
      }
    }
  }
  if (raw.renderer === 'sprite-frames') {
    if (!raw.states || typeof raw.states !== 'object' || Array.isArray(raw.states)) {
      throw new Error('序列帧皮肤必须提供状态帧映射表。');
    }
    for (const [key, spec] of Object.entries(raw.states)) {
      if (!PET_STATES.includes(key)) {
        throw new Error(`皮肤清单包含未知状态名称（${sanitizeCompanionText(key, 32)}）。`);
      }
      if (
        !spec ||
        !Array.isArray(spec.frames) ||
        spec.frames.length === 0 ||
        spec.frames.length > 120 ||
        spec.frames.some((f) => !isSafeFrameSpecifier(f))
      ) {
        throw new Error(`状态 ${key} 的序列帧路径无效或包含不安全协议与目录穿越。`);
      }
    }
  }
  return raw;
}

/**
 * Merge a custom skin manifest & persona onto the built-in vector-rig defaults.
 * Missing sprite-frame states gracefully fall back to the vector skeleton.
 */
export function resolvePetSkin(manifest, persona = {}) {
  const valid = validateSkinManifest(manifest);
  const safePersona =
    persona && typeof persona === 'object' && !Array.isArray(persona) && !hasForbiddenProtoKey(persona)
      ? persona
      : {};
  const lines = {};
  for (const key of Object.keys(DEFAULT_LINES)) {
    const custom = safePersona?.lines?.[key];
    const cleaned = Array.isArray(custom)
      ? custom.map((line) => sanitizeCompanionText(line, 200)).filter(Boolean)
      : [];
    lines[key] = cleaned.length > 0 ? cleaned : [...DEFAULT_LINES[key]];
  }
  const defaultPalette = {
    outline: '#18181B',
    fur: '#F8FAFC',
    furShadow: '#E2E8F0',
    muzzle: '#FFFFFF',
    nose: '#1E293B',
    collar: '#0F766E',
    tag: '#F59E0B',
    accent: '#10B981',
    alert: '#DC2626',
    glasses: '#18181B',
  };
  const mergedPalette = { ...defaultPalette };
  if (valid.palette && typeof valid.palette === 'object') {
    for (const [key, fallback] of Object.entries(defaultPalette)) {
      if (valid.palette[key] !== undefined) {
        mergedPalette[key] = sanitizePaletteColor(valid.palette[key], fallback);
      }
    }
  }

  return {
    id: valid.id,
    name: sanitizeCompanionText(valid.name || valid.id, 80) || valid.id,
    renderer: valid.renderer,
    copyrightNotice: sanitizeCompanionText(valid.copyrightNotice || 'local-custom-pack', 120) || 'local-custom-pack',
    canvasSize: {
      width: clampCanvasDimension(valid.canvasSize?.width, 220),
      height: clampCanvasDimension(valid.canvasSize?.height, 240),
    },
    features: {
      glasses: valid.features?.glasses !== false,
      collar: valid.features?.collar !== false,
      boldComicInk: valid.features?.boldComicInk !== false,
    },
    palette: mergedPalette,
    states: valid.states || {},
    persona: {
      displayName:
        sanitizeCompanionText(safePersona?.displayName || valid.name || valid.id, 80) || valid.id,
      tagline: sanitizeCompanionText(safePersona?.tagline || '', 160),
      lines,
    },
  };
}

/**
 * Validate an incoming host IPC / postMessage envelope with strict origin allowlist,
 * byte-size cap, anti-prototype-pollution, and secret redaction.
 */
export function validateHostIpcEnvelope(messageEvent, { allowedOrigins = [] } = {}) {
  if (!messageEvent || typeof messageEvent !== 'object') {
    return { ok: false, reason: '消息事件格式无效。' };
  }
  const origins = Array.isArray(allowedOrigins) ? allowedOrigins.filter(Boolean) : [];
  if (origins.length === 0 || origins.includes('*')) {
    return { ok: false, reason: '桌面伴侣通信必须显式配置受信任来源白名单。' };
  }
  const origin = String(messageEvent.origin || '');
  if (!origins.includes(origin)) {
    return { ok: false, reason: '已拒绝未授权来源的跨窗口消息。' };
  }
  const data = messageEvent.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: '跨窗口载荷必须为结构化对象。' };
  }
  if (hasForbiddenProtoKey(data)) {
    return { ok: false, reason: '跨窗口载荷包含受禁原型属性。' };
  }
  if (data.channel !== COMPANION_IPC_CHANNEL) {
    return { ok: false, reason: '非桌面伴侣协议通道消息已忽略。' };
  }
  let serialized = '';
  try {
    serialized = JSON.stringify(data);
  } catch {
    return { ok: false, reason: '跨窗口载荷无法序列化。' };
  }
  if (serialized.length > MAX_IPC_PAYLOAD_BYTES) {
    return { ok: false, reason: '跨窗口消息体积超出安全上限。' };
  }
  if (data.type !== 'agent_event' && data.type !== 'set_state' && data.type !== 'say') {
    return { ok: false, reason: '不支持的桌面伴侣消息类型。' };
  }
  const rawPayload = data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload) ? data.payload : {};
  return {
    ok: true,
    type: data.type,
    payload: {
      ...rawPayload,
      summary: rawPayload.summary ? sanitizeCompanionText(rawPayload.summary, 220) : '',
      detail: rawPayload.detail ? sanitizeCompanionText(rawPayload.detail, 220) : '',
      text: rawPayload.text ? sanitizeCompanionText(rawPayload.text, 220) : '',
    },
  };
}

/**
 * Map an EVI-X backend workflow snapshot / frontend full-report progress event
 * into a deterministic pet visual state + bubble payload.
 */
export function mapAgentEventToPetState(event) {
  if (!event || typeof event !== 'object') {
    return { state: 'idle', summary: '', quickActions: [] };
  }
  const status = String(event.status || '').toLowerCase();
  const detail = sanitizeCompanionText(event.detail || event.summary || '', 200);
  const redteamHits = Array.isArray(event.redteamIssues) ? event.redteamIssues : [];
  const redteamCount =
    typeof event.redteamIssues === 'number' && Number.isFinite(event.redteamIssues)
      ? event.redteamIssues
      : redteamHits.length;

  if (status === 'dragging') {
    return { state: 'dragging', summary: detail, quickActions: [] };
  }
  if (redteamCount > 0 || status === 'redteam_alert') {
    const firstHit = redteamHits.length > 0 ? sanitizeCompanionText(redteamHits[0], 180) : '';
    return {
      state: 'redteam_alert',
      summary: detail || firstHit || `检测到 ${redteamCount} 处质控风险待修正`,
      quickActions: [
        { id: 'open_blind', label: '定位设计盲区', command: '/blind' },
        { id: 'audit', label: '执行合规复检', command: '/audit' },
      ],
    };
  }
  if (status === 'awaiting_approval' || status === 'needs_input' || event.awaitingApproval) {
    const approvalTarget =
      typeof event.awaitingApproval === 'string' && event.awaitingApproval.trim()
        ? sanitizeCompanionText(event.awaitingApproval, 80)
        : '下一步研究环节';
    return {
      state: 'awaiting_approval',
      summary: detail || `正在等待确认${approvalTarget}`,
      quickActions: [
        { id: 'approve', label: '批准继续', command: '/approve' },
        { id: 'inspect', label: '查看详情', command: '/next' },
      ],
    };
  }
  if (status === 'failed' || status === 'blocked' || status === 'outcome_unknown' || status === 'error') {
    return {
      state: 'error',
      summary: detail || '上游执行中断或状态待核实',
      quickActions: [
        { id: 'retry_hint', label: '查看下一步', command: '/next' },
      ],
    };
  }
  if (status === 'completed' || status === 'ready' || status === 'done') {
    return {
      state: 'done',
      summary: detail || '当前阶段已跑通',
      quickActions: [
        { id: 'audit', label: '做交稿体检', command: '/audit' },
      ],
    };
  }
  if (status === 'thinking' || status === 'planning' || event.role === 'research') {
    return { state: 'thinking', summary: detail || '梳理研究框架中…', quickActions: [] };
  }
  if (status === 'running' || status === 'working' || status === 'streaming' || status === 'drafting') {
    return { state: 'working', summary: detail || '研究任务正在持续生成中…', quickActions: [] };
  }
  return { state: 'idle', summary: detail, quickActions: [] };
}

export const SLASH_COMMANDS = Object.freeze([
  { cmd: '/next', hint: '询问当前最该推进的下一步' },
  { cmd: '/blind', hint: '查看研究设计与数据质控盲区' },
  { cmd: '/audit', hint: '扫描当前草稿合规问题（因果/套话/页数）' },
  { cmd: '/approve', hint: '放行当前等待确认的审批环节' },
  { cmd: '/draft', hint: '按现有需求草拟问卷或补写当前章节' },
  { cmd: '/simulate', hint: '一键用教学模拟数据跑通全链路演示' },
]);
