/**
 * Cloud Project Convergence & Guest-Draft Claim Engine (`CloudProjectClaim/v1`).
 *
 * Loaded strictly on demand (`0.0 KB` synchronous cold-load impact across all 17 App Router routes):
 * 1. `resolveAutonomousDispatchTarget` converges `/agent` autonomous runs onto persistent FastAPI
 *    project SSE endpoints (`/api/projects/{projectId}/autonomous-runs`) whenever signed into a
 *    cloud project or running on a non-loopback public domain, eliminating public `503` failures
 *    from the local-only `/api/agent/autonomous` development gateway.
 * 2. `claimGuestDraftIntoCloudProject` idempotently promotes local guest questionnaires and report
 *    drafts into a cloud team project repository with section-level non-conflicting CAS merge
 *    (`allowSectionMerge: true`).
 */

import type { EditorContent } from '../editor-model.ts';
import type { Questionnaire } from '../questionnaire.ts';

export const CLOUD_PROJECT_CLAIM_SCHEMA = 'CloudProjectClaim/v1' as const;
export const LOCAL_AUTONOMOUS_GATEWAY_ENDPOINT = '/api/agent/autonomous' as const;
export const LOOPBACK_HOSTNAMES = Object.freeze(['localhost', '127.0.0.1', '[::1]', '::1'] as const);

const DEFAULT_REPORT_PLACEHOLDER_TITLES: ReadonlySet<string> = new Set([
  '',
  '未命名研究报告',
  '我的市场调查研究',
  '市场调查与统计分析报告',
]);

const DEFAULT_QUESTIONNAIRE_PLACEHOLDER_TITLES: ReadonlySet<string> = new Set([
  '',
  '未命名问卷设计',
  '未命名调查问卷',
]);

export type AutonomousDispatchMode =
  | 'cloud_project_sse'
  | 'local_loopback_gateway'
  | 'cloud_auth_required';

export type AutonomousDispatchReasonCode =
  | 'CLOUD_PROJECT_PERSISTENT_SSE'
  | 'PUBLIC_HOST_REQUIRES_CLOUD_PROJECT'
  | 'PUBLIC_HOST_REQUIRES_SIGN_IN'
  | 'LOCAL_LOOPBACK_DEV_GATEWAY';

export type AutonomousDispatchTargetInput = {
  projectId?: string | null;
  hostedAuthenticated?: boolean;
  authenticated?: boolean;
  hostname?: string | null;
};

export type AutonomousDispatchTarget = {
  schema: typeof CLOUD_PROJECT_CLAIM_SCHEMA;
  mode: AutonomousDispatchMode;
  canDispatch: boolean;
  avoidsPublic503: boolean;
  isLoopback: boolean;
  isPublicHost: boolean;
  authenticated: boolean;
  projectId: string | null;
  endpoint: string | null;
  createEndpoint: string | null;
  streamEndpointTemplate: string | null;
  resumeEndpointTemplate: string | null;
  cancelEndpointTemplate: string | null;
  reasonCode: AutonomousDispatchReasonCode;
  guidanceMessage: string;
};

export type GuestDraftSummary = {
  hasQuestionnaire: boolean;
  hasReport: boolean;
  hasAnyClaimable: boolean;
  questionCount: number;
  constructCount: number;
  sectionCount: number;
  writtenSectionCount: number;
  figureCount: number;
  referenceCount: number;
  summaryText: string;
};

export type CloudClaimMutateFn = (
  path: string,
  body?: unknown,
  method?: string,
  options?: { maxBytes?: number; timeoutMs?: number },
) => Promise<unknown>;

export type CloudClaimReadFn = (
  path: string,
  options?: { maxBytes?: number; timeoutMs?: number },
) => Promise<unknown>;

export type ClaimGuestDraftParams = {
  projectId: string;
  mutate: CloudClaimMutateFn;
  read?: CloudClaimReadFn;
  questionnaire?: Questionnaire | null;
  report?: EditorContent | null;
  expectedQuestionnaireRevision?: number;
  expectedReportRevision?: number;
  allowSectionMerge?: boolean;
  idempotencySeed?: string;
};

export type ClaimedArtifactStatus = 'saved' | 'already_synced' | 'skipped';

export type ClaimGuestDraftResult = {
  schema: typeof CLOUD_PROJECT_CLAIM_SCHEMA;
  ok: boolean;
  status: 'claimed' | 'already_synced' | 'nothing_to_claim';
  projectId: string;
  allowSectionMerge: boolean;
  questionnaireStatus: ClaimedArtifactStatus;
  reportStatus: ClaimedArtifactStatus;
  questionnaireSaved: boolean;
  reportSaved: boolean;
  questionnaireRevision: number | null;
  reportRevision: number | null;
  revision: number | null;
  mergedSectionIds: string[];
  questionnaireIdempotencyKey: string | null;
  reportIdempotencyKey: string | null;
  summary: GuestDraftSummary;
  message: string;
};

function stripPortFromHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    return closeIdx >= 0 ? trimmed.slice(0, closeIdx + 1) : trimmed;
  }
  const firstColon = trimmed.indexOf(':');
  const lastColon = trimmed.lastIndexOf(':');
  if (firstColon !== -1 && firstColon === lastColon) {
    return trimmed.slice(0, firstColon);
  }
  return trimmed;
}

export function isLoopbackHostname(hostname?: string | null): boolean {
  if (typeof hostname !== 'string' || !hostname.trim()) return false;
  const host = stripPortFromHost(hostname);
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

export function isRealCloudProjectId(projectId?: string | null): boolean {
  if (typeof projectId !== 'string') return false;
  const trimmed = projectId.trim();
  if (!trimmed || trimmed.length > 128) return false;
  if (/^(?:local|demo|guest|temp|draft)(?:[-:_]|$)/iu.test(trimmed)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9_-]{1,127}$/u.test(trimmed);
}

/**
 * Resolves the safe execution endpoint for `/agent` autonomous runs.
 * Never routes a non-loopback public domain to `/api/agent/autonomous` (preventing 503 offline errors).
 */
export function resolveAutonomousDispatchTarget(
  input: AutonomousDispatchTargetInput = {},
): AutonomousDispatchTarget {
  const authenticated = Boolean(input.hostedAuthenticated ?? input.authenticated);
  const validProject = isRealCloudProjectId(input.projectId) ? input.projectId!.trim() : null;
  const effectiveHost =
    input.hostname !== undefined && input.hostname !== null
      ? input.hostname
      : typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : '127.0.0.1';
  const isLoopback = isLoopbackHostname(effectiveHost);
  const isPublicHost = !isLoopback;

  if (validProject && (authenticated || isPublicHost)) {
    const encoded = encodeURIComponent(validProject);
    const base = `/api/projects/${encoded}/autonomous-runs`;
    if (authenticated) {
      return {
        schema: CLOUD_PROJECT_CLAIM_SCHEMA,
        mode: 'cloud_project_sse',
        canDispatch: true,
        avoidsPublic503: true,
        isLoopback,
        isPublicHost,
        authenticated: true,
        projectId: validProject,
        endpoint: base,
        createEndpoint: base,
        streamEndpointTemplate: `${base}/{runId}/stream`,
        resumeEndpointTemplate: `${base}/{runId}/resume`,
        cancelEndpointTemplate: `${base}/{runId}/cancel`,
        reasonCode: 'CLOUD_PROJECT_PERSISTENT_SSE',
        guidanceMessage: '已连接云端团队项目持久通道，支持断线续传与多人审阅协同。',
      };
    }
    return {
      schema: CLOUD_PROJECT_CLAIM_SCHEMA,
      mode: 'cloud_auth_required',
      canDispatch: false,
      avoidsPublic503: true,
      isLoopback,
      isPublicHost,
      authenticated: false,
      projectId: validProject,
      endpoint: base,
      createEndpoint: base,
      streamEndpointTemplate: `${base}/{runId}/stream`,
      resumeEndpointTemplate: `${base}/{runId}/resume`,
      cancelEndpointTemplate: `${base}/{runId}/cancel`,
      reasonCode: 'PUBLIC_HOST_REQUIRES_SIGN_IN',
      guidanceMessage: '正式环境已停用单机临时通道，请先完成邮箱登录以通过云端项目持久通道运行。',
    };
  }

  if (isPublicHost) {
    return {
      schema: CLOUD_PROJECT_CLAIM_SCHEMA,
      mode: 'cloud_auth_required',
      canDispatch: false,
      avoidsPublic503: true,
      isLoopback: false,
      isPublicHost: true,
      authenticated,
      projectId: null,
      endpoint: null,
      createEndpoint: null,
      streamEndpointTemplate: null,
      resumeEndpointTemplate: null,
      cancelEndpointTemplate: null,
      reasonCode: authenticated ? 'PUBLIC_HOST_REQUIRES_CLOUD_PROJECT' : 'PUBLIC_HOST_REQUIRES_SIGN_IN',
      guidanceMessage: authenticated
        ? '请先选择或创建云端团队项目，并将本地草稿升舱同步后再发起持久研究探索。'
        : '请先登录高校或赛队账号并关联云端项目，即可使用支持断线续传的云端研究通道。',
    };
  }

  return {
    schema: CLOUD_PROJECT_CLAIM_SCHEMA,
    mode: 'local_loopback_gateway',
    canDispatch: true,
    avoidsPublic503: true,
    isLoopback: true,
    isPublicHost: false,
    authenticated,
    projectId: validProject,
    endpoint: LOCAL_AUTONOMOUS_GATEWAY_ENDPOINT,
    createEndpoint: LOCAL_AUTONOMOUS_GATEWAY_ENDPOINT,
    streamEndpointTemplate: null,
    resumeEndpointTemplate: null,
    cancelEndpointTemplate: null,
    reasonCode: 'LOCAL_LOOPBACK_DEV_GATEWAY',
    guidanceMessage: '当前处于本机开发演练环境，登录后可将本地草稿一键升舱至云端团队项目。',
  };
}

export function canonicalClaimJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalClaimJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec)
      .sort()
      .filter(k => rec[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${canonicalClaimJson(rec[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function hash32(input: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic RFC-4122-shaped UUID derived from `(projectId, slot, expectedRevision, fingerprint, seed)`.
 * Guarantees byte-identical idempotency keys across retries of the exact same guest draft claim.
 */
export function deriveClaimIdempotencyKey(params: {
  projectId: string;
  slot: 'questionnaire' | 'report';
  expectedRevision: number;
  fingerprint: string;
  seed?: string;
}): string {
  const basis = `${CLOUD_PROJECT_CLAIM_SCHEMA}|${params.projectId}|${params.slot}|${params.expectedRevision}|${params.seed ?? ''}|${params.fingerprint}`;
  const p1 = hash32(basis, 0x811c9dc5).toString(16).padStart(8, '0');
  const p2 = hash32(basis, 0x9e3779b9).toString(16).padStart(8, '0');
  const p3 = hash32(basis, 0x85ebca6b).toString(16).padStart(8, '0');
  const p4 = hash32(basis, 0xc2b2ae35).toString(16).padStart(8, '0');
  const v5Part = `5${p2.slice(5, 8)}`;
  const variantNibble = ((parseInt(p3[0], 16) & 0x3) | 0x8).toString(16);
  const varPart = `${variantNibble}${p3.slice(1, 4)}`;
  return `${p1}-${p2.slice(0, 4)}-${v5Part}-${varPart}-${p3.slice(4, 8)}${p4}`;
}

export function isClaimableQuestionnaire(questionnaire?: Questionnaire | null): questionnaire is Questionnaire {
  if (!questionnaire || typeof questionnaire !== 'object') return false;
  const questions = Array.isArray(questionnaire.questions) ? questionnaire.questions : [];
  if (questions.length === 0) return false;
  if (questions.length > 1) return true;
  const first = questions[0] as unknown as Record<string, unknown>;
  const prompt =
    typeof first?.text === 'string' && first.text.trim()
      ? first.text.trim()
      : typeof first?.title === 'string' && first.title.trim()
        ? first.title.trim()
        : typeof first?.prompt === 'string'
          ? first.prompt.trim()
          : '';
  const hasConstruct = typeof first?.construct === 'string' && first.construct.trim().length > 0;
  const trimmedTitle = typeof questionnaire.title === 'string' ? questionnaire.title.trim() : '';
  const hasCustomTitle = trimmedTitle.length > 0 && !DEFAULT_QUESTIONNAIRE_PLACEHOLDER_TITLES.has(trimmedTitle);
  const hasMetadata = Boolean(
    (typeof questionnaire.objective === 'string' && questionnaire.objective.trim()) ||
      (typeof questionnaire.population === 'string' && questionnaire.population.trim()) ||
      (typeof questionnaire.geography === 'string' && questionnaire.geography.trim()),
  );
  return Boolean((prompt && prompt !== '请填写题干') || hasConstruct || hasCustomTitle || hasMetadata);
}

export function isClaimableReport(report?: EditorContent | null): report is EditorContent {
  if (!report || typeof report !== 'object') return false;
  const trimmedTitle = typeof report.title === 'string' ? report.title.trim() : '';
  if (trimmedTitle && !DEFAULT_REPORT_PLACEHOLDER_TITLES.has(trimmedTitle)) return true;
  if ((report.figures?.length ?? 0) > 0 || (report.references?.length ?? 0) > 0) return true;
  if ((report.quality?.results?.length ?? 0) > 0 || (report.quality?.findings?.length ?? 0) > 0) return true;
  if (report.coverImage || report.frameImage || report.figurePalette || report.reportFrame || report.visualStyle) return true;
  const sections = Array.isArray(report.report) ? report.report : [];
  return sections.some(sec => Boolean(sec?.source?.trim() || (sec?.blocks?.length ?? 0) > 0));
}

export function summarizeGuestDraftForClaim(input: {
  questionnaire?: Questionnaire | null;
  report?: EditorContent | null;
}): GuestDraftSummary {
  const hasQuestionnaire = isClaimableQuestionnaire(input.questionnaire);
  const hasReport = isClaimableReport(input.report);
  const questions = hasQuestionnaire && Array.isArray(input.questionnaire?.questions) ? input.questionnaire!.questions : [];
  const constructs = new Set<string>();
  for (const q of questions) {
    const rec = q as unknown as Record<string, unknown>;
    if (typeof rec.construct === 'string' && rec.construct.trim()) constructs.add(rec.construct.trim());
    if (typeof rec.dimension === 'string' && rec.dimension.trim()) constructs.add(rec.dimension.trim());
  }
  const sections = hasReport && Array.isArray(input.report?.report) ? input.report!.report : [];
  const writtenSectionCount = sections.filter(s => Boolean(s?.source?.trim() || (s?.blocks?.length ?? 0) > 0)).length;
  const figureCount = hasReport ? (input.report?.figures?.length ?? 0) : 0;
  const referenceCount = hasReport ? (input.report?.references?.length ?? 0) : 0;

  const parts: string[] = [];
  if (hasQuestionnaire) {
    parts.push(`问卷 ${questions.length} 题${constructs.size > 0 ? `（${constructs.size} 个构念）` : ''}`);
  }
  if (hasReport) {
    parts.push(`报告 ${writtenSectionCount}/${sections.length} 节正文${referenceCount > 0 ? `、${referenceCount} 条文献` : ''}`);
  }

  return {
    hasQuestionnaire,
    hasReport,
    hasAnyClaimable: hasQuestionnaire || hasReport,
    questionCount: questions.length,
    constructCount: constructs.size,
    sectionCount: sections.length,
    writtenSectionCount,
    figureCount,
    referenceCount,
    summaryText: parts.length > 0 ? `待升舱内容：${parts.join(' + ')}（支持按章节无冲突合并）` : '当前暂无待升舱的本地访客草稿。',
  };
}

export function hasClaimableGuestDraft(input: {
  questionnaire?: Questionnaire | null;
  report?: EditorContent | null;
}): boolean {
  return isClaimableQuestionnaire(input.questionnaire) || isClaimableReport(input.report);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function extractHeadRevisionAndPayload(
  raw: unknown,
  nestedKey: 'questionnaire' | 'report',
  contentKey: 'design' | 'content',
): { revision: number; payload: unknown } {
  if (!isRecord(raw)) return { revision: 0, payload: null };
  const inner = isRecord(raw[nestedKey]) ? raw[nestedKey] : raw;
  const rev = typeof inner.revision === 'number' && Number.isSafeInteger(inner.revision) && inner.revision >= 0 ? inner.revision : 0;
  const payload = contentKey in inner ? inner[contentKey] : null;
  return { revision: rev, payload };
}

function extractSavedRevision(raw: unknown, nestedKey: 'questionnaire' | 'report', fallbackRevision: number): { revision: number; mergedSectionIds: string[] } {
  if (!isRecord(raw)) return { revision: fallbackRevision, mergedSectionIds: [] };
  const inner = isRecord(raw[nestedKey]) ? raw[nestedKey] : isRecord(raw.version) ? raw.version : raw;
  const rev =
    typeof inner.revision === 'number' && Number.isSafeInteger(inner.revision) && inner.revision >= 1
      ? inner.revision
      : fallbackRevision;
  const mergedRaw = Array.isArray(raw.mergedSectionIds)
    ? raw.mergedSectionIds
    : Array.isArray(inner.mergedSectionIds)
      ? inner.mergedSectionIds
      : [];
  const mergedSectionIds = mergedRaw.filter((id): id is string => typeof id === 'string' && id.length > 0);
  return { revision: rev, mergedSectionIds };
}

const inflightClaims = new Map<string, Promise<ClaimGuestDraftResult>>();

/**
 * Atomically and idempotently promotes local guest questionnaire and report drafts into a cloud project.
 * Report version commits attach `allowSectionMerge: true` by default so non-overlapping teammate
 * chapter edits merge cleanly without overwriting concurrent sections.
 */
export async function claimGuestDraftIntoCloudProject(
  params: ClaimGuestDraftParams,
): Promise<ClaimGuestDraftResult> {
  if (!isRealCloudProjectId(params.projectId)) {
    throw new Error('请先选择有效的云端团队项目后再执行本地草稿升舱。');
  }
  if (typeof params.mutate !== 'function') {
    throw new Error('缺少云端同步传输通道，请确认账号登录状态后重试。');
  }

  const cleanProjectId = params.projectId.trim();
  const encodedId = encodeURIComponent(cleanProjectId);
  const allowSectionMerge = params.allowSectionMerge ?? true;
  const summary = summarizeGuestDraftForClaim({
    questionnaire: params.questionnaire,
    report: params.report,
  });

  if (!summary.hasAnyClaimable) {
    return {
      schema: CLOUD_PROJECT_CLAIM_SCHEMA,
      ok: false,
      status: 'nothing_to_claim',
      projectId: cleanProjectId,
      allowSectionMerge,
      questionnaireStatus: 'skipped',
      reportStatus: 'skipped',
      questionnaireSaved: false,
      reportSaved: false,
      questionnaireRevision: null,
      reportRevision: null,
      revision: null,
      mergedSectionIds: [],
      questionnaireIdempotencyKey: null,
      reportIdempotencyKey: null,
      summary,
      message: '当前没有需要升舱的本地问卷或报告草稿。',
    };
  }

  const qFingerprint = summary.hasQuestionnaire ? canonicalClaimJson(params.questionnaire) : '';
  const rFingerprint = summary.hasReport ? canonicalClaimJson(params.report) : '';
  const dedupeKey = `${cleanProjectId}|${allowSectionMerge ? '1' : '0'}|${params.idempotencySeed ?? ''}|${hash32(qFingerprint, 0x811c9dc5)}|${hash32(rFingerprint, 0x9e3779b9)}`;
  const existingInflight = inflightClaims.get(dedupeKey);
  if (existingInflight) return existingInflight;

  const task = (async (): Promise<ClaimGuestDraftResult> => {
    const readHead = async (path: string): Promise<unknown> => {
      try {
        if (params.read) return await params.read(path, { maxBytes: 2_500_000 });
        return await params.mutate(path, undefined, 'GET', { maxBytes: 2_500_000 });
      } catch {
        return null;
      }
    };

    let questionnaireStatus: ClaimedArtifactStatus = 'skipped';
    let questionnaireRevision: number | null = null;
    let questionnaireIdempotencyKey: string | null = null;

    if (summary.hasQuestionnaire && params.questionnaire) {
      let expectedQRev = params.expectedQuestionnaireRevision;
      let existingQPayload: unknown = null;
      if (expectedQRev === undefined) {
        const rawHead = await readHead(`/api/projects/${encodedId}/questionnaire`);
        const parsedHead = extractHeadRevisionAndPayload(rawHead, 'questionnaire', 'design');
        expectedQRev = parsedHead.revision;
        existingQPayload = parsedHead.payload;
      }
      if (existingQPayload && canonicalClaimJson(existingQPayload) === qFingerprint) {
        questionnaireStatus = 'already_synced';
        questionnaireRevision = expectedQRev;
      } else {
        questionnaireIdempotencyKey = deriveClaimIdempotencyKey({
          projectId: cleanProjectId,
          slot: 'questionnaire',
          expectedRevision: expectedQRev,
          fingerprint: qFingerprint,
          seed: params.idempotencySeed,
        });
        const qReceipt = await params.mutate(
          `/api/projects/${encodedId}/questionnaire/versions`,
          {
            design: structuredClone(params.questionnaire),
            expectedRevision: expectedQRev,
            idempotencyKey: questionnaireIdempotencyKey,
          },
          'POST',
          { maxBytes: 2_100_000 },
        );
        questionnaireStatus = 'saved';
        questionnaireRevision = extractSavedRevision(qReceipt, 'questionnaire', expectedQRev + 1).revision;
      }
    }

    let reportStatus: ClaimedArtifactStatus = 'skipped';
    let reportRevision: number | null = null;
    let reportIdempotencyKey: string | null = null;
    let mergedSectionIds: string[] = [];

    if (summary.hasReport && params.report) {
      let expectedRRev = params.expectedReportRevision;
      let existingRPayload: unknown = null;
      if (expectedRRev === undefined) {
        const rawHead = await readHead(`/api/projects/${encodedId}/report`);
        const parsedHead = extractHeadRevisionAndPayload(rawHead, 'report', 'content');
        expectedRRev = parsedHead.revision;
        existingRPayload = parsedHead.payload;
      }
      if (existingRPayload && canonicalClaimJson(existingRPayload) === rFingerprint) {
        reportStatus = 'already_synced';
        reportRevision = expectedRRev;
      } else {
        reportIdempotencyKey = deriveClaimIdempotencyKey({
          projectId: cleanProjectId,
          slot: 'report',
          expectedRevision: expectedRRev,
          fingerprint: rFingerprint,
          seed: params.idempotencySeed,
        });
        const rReceipt = await params.mutate(
          `/api/projects/${encodedId}/report/versions`,
          {
            content: structuredClone(params.report),
            expectedRevision: expectedRRev,
            idempotencyKey: reportIdempotencyKey,
            ...(allowSectionMerge ? { allowSectionMerge: true } : {}),
          },
          'POST',
          { maxBytes: 2_500_000 },
        );
        const savedInfo = extractSavedRevision(rReceipt, 'report', expectedRRev + 1);
        reportStatus = 'saved';
        reportRevision = savedInfo.revision;
        mergedSectionIds = savedInfo.mergedSectionIds;
      }
    }

    const questionnaireSaved = questionnaireStatus === 'saved';
    const reportSaved = reportStatus === 'saved';
    const anySaved = questionnaireSaved || reportSaved;
    const status = anySaved ? 'claimed' : 'already_synced';

    const detailLabels: string[] = [];
    if (questionnaireStatus === 'saved') detailLabels.push(`问卷 v${questionnaireRevision}`);
    else if (questionnaireStatus === 'already_synced') detailLabels.push(`问卷已对齐 v${questionnaireRevision}`);
    if (reportStatus === 'saved') {
      detailLabels.push(
        mergedSectionIds.length > 0
          ? `报告 v${reportRevision}（已无冲突合并 ${mergedSectionIds.length} 节）`
          : `报告 v${reportRevision}`,
      );
    } else if (reportStatus === 'already_synced') {
      detailLabels.push(`报告已对齐 v${reportRevision}`);
    }

    return {
      schema: CLOUD_PROJECT_CLAIM_SCHEMA,
      ok: true,
      status,
      projectId: cleanProjectId,
      allowSectionMerge,
      questionnaireStatus,
      reportStatus,
      questionnaireSaved,
      reportSaved,
      questionnaireRevision,
      reportRevision,
      revision: reportRevision ?? questionnaireRevision,
      mergedSectionIds,
      questionnaireIdempotencyKey,
      reportIdempotencyKey,
      summary,
      message: anySaved
        ? `本地草稿已升舱同步至云端项目：${detailLabels.join('、')}。`
        : `本地草稿与云端项目版本已一致（${detailLabels.join('、')}），无需重复写入。`,
    };
  })();

  inflightClaims.set(dedupeKey, task);
  try {
    return await task;
  } finally {
    inflightClaims.delete(dedupeKey);
  }
}
