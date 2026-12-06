'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PaperAnnotation } from '@/components/editors/PaperPages';
import type { AiBlindComplianceLedger } from '@/lib/blind-and-ai-compliance-ledger';
import type { CitationProvenanceLedger } from '@/lib/citation-provenance-ledger';
import type { PageBudgetAndDensityPlan } from '@/lib/page-budget-and-density-planner';
import { parseEditorContent, sectionProseText, type EditorContent } from '@/lib/editor-model';
import { auditProseAndMotherInsight } from '@/lib/prose-mother-insight-auditor';
import { matchBlueprintNode } from '@/lib/report-blueprint';
import { SECTION_RHETORICAL_BLUEPRINTS } from '@/data/zhengda-empirical-anatomy';
import {
  buildDeAiPromptRules,
  detectAiFlavor,
  humanizeTextWithSkills,
  TOP10_DEAI_SKILLS,
} from '@/lib/agent/interview-corpus-deai';
import styles from './Studio.module.css';

type BlindComplianceLedgerModule = typeof import('@/lib/blind-and-ai-compliance-ledger');
type PageBudgetPlannerModule = typeof import('@/lib/page-budget-and-density-planner');
type CitationProvenanceModule = typeof import('@/lib/citation-provenance-ledger');

let cachedSteeringLedgerPromise: Promise<BlindComplianceLedgerModule | null> | null = null;
function loadSteeringComplianceLedger(): Promise<BlindComplianceLedgerModule | null> {
  if (!cachedSteeringLedgerPromise) {
    cachedSteeringLedgerPromise = import('@/lib/blind-and-ai-compliance-ledger').catch(() => null);
  }
  return cachedSteeringLedgerPromise;
}

let cachedSteeringPageBudgetPromise: Promise<PageBudgetPlannerModule | null> | null = null;
function loadSteeringPageBudgetPlanner(): Promise<PageBudgetPlannerModule | null> {
  if (!cachedSteeringPageBudgetPromise) {
    cachedSteeringPageBudgetPromise = import('@/lib/page-budget-and-density-planner').catch(
      () => null,
    );
  }
  return cachedSteeringPageBudgetPromise;
}

let cachedSteeringCitationPromise: Promise<CitationProvenanceModule | null> | null = null;
function loadSteeringCitationProvenance(): Promise<CitationProvenanceModule | null> {
  if (!cachedSteeringCitationPromise) {
    cachedSteeringCitationPromise = import('@/lib/citation-provenance-ledger').catch(
      () => null,
    );
  }
  return cachedSteeringCitationPromise;
}

const STEERING_STATIC_SIX_PILLAR_PREVIEW: ReadonlyArray<{
  id: string;
  label: string;
  estimatedPagesText: string;
  sharePctText: string;
  goldenRangeText: string;
  statusLabel: string;
}> = [
  {
    id: 'front_and_abstract',
    label: '01 前置封面目录、摘要与参考文献',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '4%–18%',
    statusLabel: '待载入核验',
  },
  {
    id: 'intro_and_literature',
    label: '02 绪论背景与文献综述',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '<= 16%',
    statusLabel: '待载入核验',
  },
  {
    id: 'design_and_sampling',
    label: '03 调查方案设计与抽样实施',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '5%–18%',
    statusLabel: '待载入核验',
  },
  {
    id: 'qc_and_measurement',
    label: '04 数据清洗质控与信效度检验',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '6%–22%',
    statusLabel: '待载入核验',
  },
  {
    id: 'empirical_and_diagnosis',
    label: '05 实证建模、异质性分群与问题诊断',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '>= 42%',
    statusLabel: '待载入核验',
  },
  {
    id: 'action_and_conclusion',
    label: '06 四要素对策矩阵、试点评估与研究结论',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '6%–24%',
    statusLabel: '待载入核验',
  },
];

const STEERING_STATIC_FIVE_STAGE_PREVIEW: ReadonlyArray<{
  id: string;
  stageLabel: string;
  toolBoundary: string;
  humanVerificationDuty: string;
  complianceStatus: string;
}> = [
  {
    id: 'topic_and_literature',
    stageLabel: '（1）选题界定与文献脉络梳理',
    toolBoundary: '仅限公开学术文献检索线索汇总与结构化笔记归纳，不直接生成未核实引文',
    humanVerificationDuty: '团队逐篇核对原始期刊与统计公报出处，确认顺序编码序号与正文引用一一对应',
    complianceStatus: '合规受控',
  },
  {
    id: 'instrument_and_operationalization',
    stageLabel: '（2）问卷设计与量表构念操作化',
    toolBoundary: '辅助检查题干双管提问、引导性措辞及跳答条件完备性，量表构念由研究团队独立定义',
    humanVerificationDuty: "开展小样本预调查实测 Cronbach's α 与题项区分度，人工审定 9 列变量编码簿",
    complianceStatus: '合规受控',
  },
  {
    id: 'sampling_and_field_collection',
    stageLabel: '（3）实地抽样与原始数据采集',
    toolBoundary: '智能辅助工具零介入答卷填报；仅用于整理抽样框分配表格式与清洗规则脚本结构',
    humanVerificationDuty: '强制声明 100% 由真实受访者独立作答回收，执行时长、注意力题、直线作答与游程四阶清洗',
    complianceStatus: '合规受控',
  },
  {
    id: 'statistical_modeling_and_verification',
    stageLabel: '（4）统计建模与参数自由度核验',
    toolBoundary: '辅助检查分析脚本语法与前提检验清单，全部参数估计由确定性统计计算引擎独立输出',
    humanVerificationDuty: '双人交叉复核全部样本分母、检验统计量、自由度、p 值与 95% 置信区间',
    complianceStatus: '合规受控',
  },
  {
    id: 'prose_polishing_and_exhibit_typesetting',
    stageLabel: '（5）正文学术润色与三线表排版',
    toolBoundary: '辅助排查语病错字、规范化三线表边框格式及压缩路演口播字数配速',
    humanVerificationDuty: '人工审校横截面非强因果措辞、清零 12 维双盲身份线索并确认正本控制在 65 页内',
    complianceStatus: '合规受控',
  },
];

type SteeringGlyphKind = 'spark' | 'shield' | 'ruler' | 'target' | 'clarity' | 'award' | 'pin';

function SteeringStudioGlyph({ kind }: { kind: SteeringGlyphKind }) {
  const tealFill = 'var(--evix-icon-teal-fill, rgba(15, 118, 110, 0.22))';
  const teal = 'var(--evix-icon-teal, currentColor)';
  const gold = 'var(--evix-icon-gold, currentColor)';
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
      style={{ flex: 'none' }}
    >
      {kind === 'spark' && (
        <>
          <path d="M12 3.8 14.8 9.2 20.2 12l-5.4 2.8L12 20.2l-2.8-5.4L3.8 12l5.4-2.8L12 3.8Z" fill={tealFill} />
          <path d="M12 6.8v10.4M6.8 12h10.4" stroke={teal} />
          <circle cx="12" cy="12" r="1.3" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'shield' && (
        <>
          <path d="M12 3.8 18.6 6.4v5.2c0 4.2-2.8 7.2-6.6 8.6-3.8-1.4-6.6-4.4-6.6-8.6V6.4L12 3.8Z" fill={tealFill} />
          <path d="m9.2 12.1 2 2 3.8-4.2" stroke={teal} />
          <circle cx="17.2" cy="16.8" r="1.2" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'ruler' && (
        <>
          <path d="M4.6 19.4V4.8l14.6 14.6H4.6Z" fill={tealFill} />
          <path d="M7.6 16.4v-5.2l5.2 5.2H7.6Z" stroke={teal} />
          <circle cx="14.2" cy="16.4" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'target' && (
        <>
          <circle cx="12" cy="12" r="8" fill={tealFill} />
          <circle cx="12" cy="12" r="4.4" stroke={teal} />
          <circle cx="12" cy="12" r="1.45" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'clarity' && (
        <>
          <path d="M19.2 4.6c-4.6.4-9 3.2-11.2 7.8L6.2 17.8l5.4-1.8c4.6-2.2 7.4-6.6 7.6-11.4Z" fill={tealFill} />
          <path d="m4.8 19.2 9.4-9.4M13.5 16.5h5.2" stroke={teal} />
          <circle cx="15" cy="9" r="1.2" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'award' && (
        <>
          <circle cx="12" cy="9.4" r="5" fill={tealFill} />
          <path d="M9.2 13.8 8 20l4-2.2L16 20l-1.2-6.2" stroke={teal} />
          <circle cx="12" cy="9.4" r="1.45" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'pin' && (
        <>
          <path d="M6.4 4.2h11.2v15.4L12 16l-5.6 3.6V4.2Z" fill={tealFill} />
          <path d="M9.2 8.2h5.6" stroke={teal} />
          <circle cx="12" cy="11.6" r="1.3" fill={gold} stroke="none" />
        </>
      )}
    </svg>
  );
}

const QUICK_OPERATORS: Array<{ icon: SteeringGlyphKind; label: string; directive: string }> = [
  {
    icon: 'spark',
    label: '精炼学术表达',
    directive: '采用标准计量实证学术句式重写，压缩口语与空泛过渡词，保留核心统计检验结论。',
  },
  {
    icon: 'shield',
    label: '学术降重与去套话',
    directive: '禁用“综上所述/值得注意的是/赋能/抓手”等套话，打散机械对称排比，转为结论前置、证据紧跟的写法。',
  },
  {
    icon: 'ruler',
    label: '三线表互文强化',
    directive: '正文严格与三线表相互指代，重点解释显著因子方向与效应量，避免流水账报数。',
  },
  {
    icon: 'target',
    label: '痛点—主体—量化指标对策',
    directive: '对策回溯前文关键改进项与群体断点，明确执行举措、协同责任主体与评估指标。',
  },
];

const RHETORIC_LIST = Object.values(SECTION_RHETORICAL_BLUEPRINTS);

function cleanRhetoricBlueprintCopy(raw: string): string {
  return raw
    .replace(/（(?:详?见|参见)?\{G\d+\}）/gu, '（见对应图表）')
    .replace(/\{G\d+\}/gu, '对应图表')
    .replace(/\{R\d+\}/gu, '')
    .replace(/\{F\d+\}/gu, '实证指标')
    .replace(/[\u3010\u300c]/gu, '“')
    .replace(/[\u3011\u300d]/gu, '”');
}

export type ExaggeratedRoiFinding = {
  id: string;
  code: 'zero_cost_miracle' | 'unbounded_hundred_percent_or_doubling';
  sectionId: string;
  sectionTitle: string;
  excerpt: string;
  message: string;
  remediation: string;
};

export type ExaggeratedRoiAuditResult = {
  clean: boolean;
  inspectedCount: number;
  findingCount: number;
  statusLabel: string;
  findings: ExaggeratedRoiFinding[];
};

const ACTION_SECTION_TITLE_RE =
  /对策|建议|方案|行动|落地|转化|优化|改进|闭环|试点|处方|治理|策略|路径|结论/u;
const SKIP_NON_BODY_TITLE_RE = /^(?:封面|目录|参考文献|附录)/u;
const ROI_NEGATION_GUARD_RE =
  /(?:严禁|切勿|避免|杜绝|不追求|不能指望|不可轻信|不承诺|而非|并非|不切实际|拍脑袋|警惕|防止|脱离实际)[^。；！？!?\n]{0,28}/gu;
const ZERO_COST_CUE_RE =
  /(?:零成本|零预算|零投入|零资金|零费用|无需(?:任何|额外)?(?:成本|预算|投入|资金)|不花一分钱|零边际成本)(?:投入|改造|运营|推广|落地)?/u;
const MIRACLE_OUTCOME_CUE_RE =
  /(?:100\s*%|百分之百)\s*(?:的)?[\u4e00-\u9fa5]{0,4}(?:转化率?|满意度|复购率?|复购转化|留存率?|采纳率?|好评率?|解决)|(?:销量|业绩|营收|利润|客流|复购率?|单量|收益)\s*(?:直接|立即|迅速|短期内|全面)?(?:翻[倍番]|倍增|暴增|激增|暴涨)|立竿见影|彻底消除(?:全部|一切)?(?:痛点|流失|不满)/u;
const UNBOUNDED_MIRACLE_DIRECT_RE =
  /(?:实现|达成|确保|保证|带来|承诺)\s*[^。；！？!?\n]{0,12}(?:100\s*%|百分之百)\s*(?:的)?[\u4e00-\u9fa5]{0,4}(?:转化率?|满意度|复购率?|复购转化|留存率?|净推荐值)|(?:转化率?|满意度|复购率?|留存率?)\s*(?:直接|迅速|必将|即可)?(?:达到|升至|提升至|突破)\s*100\s*%|(?:短期内|一周内|当月即?可?|零风险)[^。；！？!?\n]{0,14}(?:实现|确保|保证)?(?:销量|业绩|营收|利润|客流|复购)(?:直接)?(?:翻[倍番]|暴涨|增长\s*[2-9]\d{2}\s*%)|(?:投资回报率|回报率|\bROI\b)[^。；！？!?\n]{0,10}(?:高达|超过|突破|达到)\s*(?:[5-9]\d{2}|\d{4,})\s*%/iu;

export function auditActionExaggeratedRoi(content: EditorContent): ExaggeratedRoiAuditResult {
  const sections = content.report ?? [];
  const candidateSections = sections.filter(sec => {
    const title = sec.title.trim();
    if (SKIP_NON_BODY_TITLE_RE.test(title) || /^(?:s-appendix|appendix)/iu.test(sec.id)) {
      return false;
    }
    const bpNode = matchBlueprintNode(title)?.id ?? '';
    return (
      ACTION_SECTION_TITLE_RE.test(title) ||
      bpNode.startsWith('plan.') ||
      bpNode.startsWith('conclusion.')
    );
  });

  const findings: ExaggeratedRoiFinding[] = [];
  for (const sec of candidateSections) {
    const rawProse = sectionProseText(sec);
    if (!rawProse.trim()) continue;
    const sentences = rawProse
      .split(/[。！？!?\n]+/u)
      .map(s => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      const scrubbed = sentence.replace(ROI_NEGATION_GUARD_RE, '');
      if (!scrubbed.trim()) continue;

      const hasZeroCostMiracle =
        ZERO_COST_CUE_RE.test(scrubbed) && MIRACLE_OUTCOME_CUE_RE.test(scrubbed);
      const hasUnboundedMiracle =
        !hasZeroCostMiracle && UNBOUNDED_MIRACLE_DIRECT_RE.test(scrubbed);

      if (!hasZeroCostMiracle && !hasUnboundedMiracle) continue;

      const excerpt = sentence.length > 76 ? `${sentence.slice(0, 76)}…` : sentence;
      if (hasZeroCostMiracle) {
        findings.push({
          id: `roi-zero-cost-${sec.id}-${findings.length + 1}`,
          code: 'zero_cost_miracle',
          sectionId: sec.id,
          sectionTitle: sec.title,
          excerpt,
          message:
            '对策表述同时出现“零成本/零预算”与“100% 转化或业绩翻倍”等理想化承诺，国赛评委易质疑缺乏管理常识与边际成本核算。',
          remediation:
            '请交代人力协同或存量资源调配成本，并将预期效果改写为基于回归边际效应的审慎区间（如“在 30 天小范围平行对照试点内预计带动核心指标温和改善 5–8 个百分点，未达阈值即启动止损复盘”）。',
        });
      } else {
        findings.push({
          id: `roi-unbounded-${sec.id}-${findings.length + 1}`,
          code: 'unbounded_hundred_percent_or_doubling',
          sectionId: sec.id,
          sectionTitle: sec.title,
          excerpt,
          message:
            '对策章出现“100% 转化/满意度”或短期业绩翻倍等拍脑袋收益承诺，横截面调查难以支撑绝对化商业回报断言。',
          remediation:
            '建议结合前文显著变量效应量与置信区间，改为分阶段可考核的目标区间（如“试点周期内复访意愿提升 6%–10%”）并补充预算上限与止损红线。',
        });
      }
      break;
    }
  }

  return {
    clean: findings.length === 0,
    inspectedCount: candidateSections.length,
    findingCount: findings.length,
    statusLabel:
      findings.length === 0
        ? '未见拍脑袋夸张承诺'
        : `温和预警 ${findings.length} 处待审慎校准`,
    findings,
  };
}

export type AdvisorCommentRole = 'advisor' | 'reviewer' | 'editor' | 'owner' | 'viewer';

export type AdvisorSectionComment = {
  id: string;
  projectId: string | null;
  sectionId: string;
  body: string;
  resolved: boolean;
  authorRole: AdvisorCommentRole;
  authorLabel: string;
  createdAt: string;
  source: 'cloud' | 'local';
};

export const ADVISOR_COMMENT_ROLE_LABELS: Record<AdvisorCommentRole, string> = {
  advisor: '指导教师',
  reviewer: '数据审校',
  editor: '撰稿建模',
  owner: '赛队队长',
  viewer: '只读观摩',
};

function cleanAdvisorCommentCopy(raw: string): string {
  return raw
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/\u3010([^\u3011]*)\u3011/gu, '（$1）')
    .replace(/[\u3010\u3011]/gu, '')
    .replace(/[{}]/gu, '')
    .trim()
    .slice(0, 2000);
}

function parseAdvisorRole(value: unknown): AdvisorCommentRole {
  if (
    value === 'advisor' ||
    value === 'reviewer' ||
    value === 'editor' ||
    value === 'owner' ||
    value === 'viewer'
  ) {
    return value;
  }
  return 'advisor';
}

function makeCommentRandomKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function detectCloudProjectIdForComments(explicitProjectId?: string | null): string | null {
  const candidates: Array<string | null | undefined> = [explicitProjectId];
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.evixProjectId) {
    candidates.push(document.documentElement.dataset.evixProjectId);
  }
  if (typeof window !== 'undefined' && typeof window.location?.pathname === 'string') {
    const m = window.location.pathname.match(/^\/projects\/([A-Za-z0-9][A-Za-z0-9_-]{1,127})(?:\/|$)/u);
    if (m?.[1]) candidates.push(m[1]);
  }
  for (const cand of candidates) {
    if (typeof cand !== 'string') continue;
    const trimmed = cand.trim();
    if (!trimmed || trimmed.length > 128) continue;
    if (/^(?:local|demo|guest|temp|draft)(?:[-:_]|$)/iu.test(trimmed)) continue;
    if (/^[A-Za-z0-9][A-Za-z0-9_-]{1,127}$/u.test(trimmed)) return trimmed;
  }
  return null;
}

export function normalizeAdvisorSectionComment(
  raw: unknown,
  fallbackSectionId = 'intro.background',
  defaultSource: 'cloud' | 'local' = 'cloud',
): AdvisorSectionComment | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const outer = raw as Record<string, unknown>;
  const rec =
    outer.comment && typeof outer.comment === 'object' && !Array.isArray(outer.comment)
      ? (outer.comment as Record<string, unknown>)
      : outer;

  const rawBody = typeof rec.body === 'string' ? cleanAdvisorCommentCopy(rec.body) : '';
  if (!rawBody) return null;

  const id =
    typeof rec.id === 'string' && rec.id.trim()
      ? rec.id.trim()
      : makeCommentRandomKey('comment');
  const sectionId =
    typeof rec.sectionId === 'string' && rec.sectionId.trim()
      ? rec.sectionId.trim()
      : typeof rec.section_id === 'string' && rec.section_id.trim()
        ? rec.section_id.trim()
        : fallbackSectionId;
  const projectId =
    typeof rec.projectId === 'string' && rec.projectId.trim()
      ? rec.projectId.trim()
      : typeof rec.project_id === 'string' && rec.project_id.trim()
        ? rec.project_id.trim()
        : null;
  const resolved = rec.resolved === true || rec.resolved === 1;
  const authorRole = parseAdvisorRole(rec.authorRole ?? rec.author_role ?? rec.role);
  const rawAuthor =
    typeof rec.authorLabel === 'string' && rec.authorLabel.trim()
      ? rec.authorLabel.trim()
      : typeof rec.authorEmail === 'string' && rec.authorEmail.trim()
        ? rec.authorEmail.trim().split('@')[0] || ADVISOR_COMMENT_ROLE_LABELS[authorRole]
        : typeof rec.userEmail === 'string' && rec.userEmail.trim()
          ? rec.userEmail.trim().split('@')[0] || ADVISOR_COMMENT_ROLE_LABELS[authorRole]
          : ADVISOR_COMMENT_ROLE_LABELS[authorRole];
  const createdAt =
    typeof rec.createdAt === 'string' && rec.createdAt.trim()
      ? rec.createdAt.trim()
      : typeof rec.created_at === 'string' && rec.created_at.trim()
        ? rec.created_at.trim()
        : new Date().toISOString();
  const source = rec.source === 'local' ? 'local' : rec.source === 'cloud' ? 'cloud' : defaultSource;

  return {
    id,
    projectId,
    sectionId,
    body: rawBody,
    resolved,
    authorRole,
    authorLabel: cleanAdvisorCommentCopy(rawAuthor) || ADVISOR_COMMENT_ROLE_LABELS[authorRole],
    createdAt,
    source,
  };
}

export function parseAdvisorSectionCommentsPayload(
  payload: unknown,
  fallbackSectionId = 'intro.background',
): AdvisorSectionComment[] {
  let list: unknown[] = [];
  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    if (Array.isArray(rec.comments)) list = rec.comments;
    else if (Array.isArray(rec.items)) list = rec.items;
    else if (Array.isArray(rec.data)) list = rec.data;
  }
  const normalized: AdvisorSectionComment[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const parsed = normalizeAdvisorSectionComment(item, fallbackSectionId, 'cloud');
    if (parsed && !seen.has(parsed.id)) {
      seen.add(parsed.id);
      normalized.push(parsed);
    }
  }
  return normalized;
}

export function formatAdvisorCommentDirective(
  comment: Pick<AdvisorSectionComment, 'authorRole' | 'body'>,
  sectionTitleText: string,
): string {
  const roleLabel = ADVISOR_COMMENT_ROLE_LABELS[comment.authorRole] ?? '指导教师';
  const cleanTitle = cleanAdvisorCommentCopy(sectionTitleText) || '目标章节';
  const cleanBody = cleanAdvisorCommentCopy(comment.body);
  return `${cleanTitle}（${roleLabel}审阅意见）：${cleanBody}`;
}

export default function SteeringAnnotationStudio({
  content,
  pickedSectionId,
  onUpdateReport,
  steeringNotes,
  onAddSteering,
  onRemoveSteering,
  annotations,
  onAddAnnotation,
  onToggleAnnotationStatus,
  onRemoveAnnotation,
  onRewriteWithIdea,
  onJumpToSection,
  projectId,
  signedIn,
  currentUserEmail,
  currentUserRole,
  csrfToken,
  initialAdvisorComments,
}: {
  content: EditorContent;
  pickedSectionId?: string | null;
  onUpdateReport?: (next: EditorContent, message: string) => void;
  steeringNotes: string[];
  onAddSteering: (note: string) => void;
  onRemoveSteering: (idx: number) => void;
  annotations: PaperAnnotation[];
  onAddAnnotation: (ann: Omit<PaperAnnotation, 'id' | 'status'>) => void;
  onToggleAnnotationStatus: (id: string) => void;
  onRemoveAnnotation: (id: string) => void;
  onRewriteWithIdea: (sectionId: string, quote: string, idea: string) => void;
  onJumpToSection: (sectionId: string) => void;
  projectId?: string | null;
  signedIn?: boolean;
  currentUserEmail?: string;
  currentUserRole?: AdvisorCommentRole;
  csrfToken?: string;
  initialAdvisorComments?: AdvisorSectionComment[];
}) {
  const [noteInput, setNoteInput] = useState('');
  const [targetSectionId, setTargetSectionId] = useState(() => {
    const domPicked = typeof document !== 'undefined' ? document.documentElement.dataset.evixPickedSection : undefined;
    const candidateId = pickedSectionId || domPicked;
    if (candidateId && content.report.some(s => s.id === candidateId && !/^(?:封面|目录)/u.test(s.title))) {
      return candidateId;
    }
    return content.report.find(s => !/^(?:封面|目录)/u.test(s.title))?.id ?? content.report[0]?.id ?? 'intro.background';
  });
  const [manualQuote, setManualQuote] = useState('');
  const [manualIdea, setManualIdea] = useState('');
  const [rhetoricNodeId, setRhetoricNodeId] = useState<string>(() => {
    const matched = content.report.find(s => s.id === targetSectionId && !/^(?:封面|目录)/u.test(s.title));
    const bpId = matched
      ? SECTION_RHETORICAL_BLUEPRINTS[matched.id]
        ? matched.id
        : matchBlueprintNode(matched.title)?.id
      : undefined;
    return bpId && SECTION_RHETORICAL_BLUEPRINTS[bpId]
      ? bpId
      : (RHETORIC_LIST[0]?.nodeId ?? 'intro.background');
  });
  const [deAiStatus, setDeAiStatus] = useState('已内置 10 项学术表达润色规范，可检测当前章节或直接去除正文套话。');

  const syncTargetSection = useCallback((sectionId: string | null | undefined) => {
    if (!sectionId) return;
    const matched = content.report.find(s => s.id === sectionId && !/^(?:封面|目录)/u.test(s.title));
    if (!matched) return;
    setTargetSectionId(matched.id);
    const bpId = SECTION_RHETORICAL_BLUEPRINTS[matched.id]
      ? matched.id
      : matchBlueprintNode(matched.title)?.id;
    if (bpId && SECTION_RHETORICAL_BLUEPRINTS[bpId]) {
      setRhetoricNodeId(bpId);
    }
  }, [content.report]);

  const [lastPickedSectionId, setLastPickedSectionId] = useState<string | null | undefined>(pickedSectionId);
  if (pickedSectionId !== lastPickedSectionId) {
    setLastPickedSectionId(pickedSectionId);
    if (pickedSectionId) {
      const matched = content.report.find(s => s.id === pickedSectionId && !/^(?:封面|目录)/u.test(s.title));
      if (matched) {
        setTargetSectionId(matched.id);
        const bpId = SECTION_RHETORICAL_BLUEPRINTS[matched.id]
          ? matched.id
          : matchBlueprintNode(matched.title)?.id;
        if (bpId && SECTION_RHETORICAL_BLUEPRINTS[bpId]) {
          setRhetoricNodeId(bpId);
        }
      }
    }
  }

  const [lastAnnotationCount, setLastAnnotationCount] = useState(annotations.length);
  if (annotations.length !== lastAnnotationCount) {
    const grew = annotations.length > lastAnnotationCount;
    setLastAnnotationCount(annotations.length);
    if (grew && annotations[0]?.sectionId) {
      const matched = content.report.find(s => s.id === annotations[0].sectionId && !/^(?:封面|目录)/u.test(s.title));
      if (matched) {
        setTargetSectionId(matched.id);
        const bpId = SECTION_RHETORICAL_BLUEPRINTS[matched.id]
          ? matched.id
          : matchBlueprintNode(matched.title)?.id;
        if (bpId && SECTION_RHETORICAL_BLUEPRINTS[bpId]) {
          setRhetoricNodeId(bpId);
        }
      }
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPicked = (event: Event) => {
      const detail = (event as CustomEvent<string | null>).detail;
      if (detail) syncTargetSection(detail);
    };
    window.addEventListener('evix:picked-section', onPicked);
    return () => window.removeEventListener('evix:picked-section', onPicked);
  }, [syncTargetSection]);

  const activeBlueprint = SECTION_RHETORICAL_BLUEPRINTS[rhetoricNodeId] ?? RHETORIC_LIST[0];
  const targetSection = content.report.find(s => s.id === targetSectionId) ?? content.report[0];
  const targetProse = useMemo(() => (targetSection ? sectionProseText(targetSection) : ''), [targetSection]);
  const aiAudit = useMemo(() => detectAiFlavor(targetProse), [targetProse]);
  const motherAudit = useMemo(() => auditProseAndMotherInsight(content), [content]);
  const roiAudit = useMemo(() => auditActionExaggeratedRoi(content), [content]);
  const [ledgerMod, setLedgerMod] = useState<BlindComplianceLedgerModule | null>(null);
  const [pageBudgetMod, setPageBudgetMod] = useState<PageBudgetPlannerModule | null>(null);
  const [citationMod, setCitationMod] = useState<CitationProvenanceModule | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadSteeringComplianceLedger().then(mod => {
      if (!cancelled && mod) {
        setLedgerMod(() => mod);
      }
    });
    void loadSteeringPageBudgetPlanner().then(mod => {
      if (!cancelled && mod) {
        setPageBudgetMod(() => mod);
      }
    });
    void loadSteeringCitationProvenance().then(mod => {
      if (!cancelled && mod) {
        setCitationMod(() => mod);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const complianceLedger = useMemo<AiBlindComplianceLedger | null>(
    () => (ledgerMod ? ledgerMod.buildBlindAndAiComplianceLedger(content) : null),
    [ledgerMod, content],
  );

  const pageBudgetPlan = useMemo<PageBudgetAndDensityPlan | null>(
    () => (pageBudgetMod ? pageBudgetMod.buildPageBudgetAndDensityPlan(content) : null),
    [pageBudgetMod, content],
  );

  const citationLedger = useMemo<CitationProvenanceLedger | null>(
    () => (citationMod ? citationMod.buildCitationProvenanceLedger(content) : null),
    [citationMod, content],
  );

  const pillarRows = pageBudgetPlan
    ? pageBudgetPlan.pillars.map(pillar => ({
        id: pillar.id,
        label: `${String(pillar.index).padStart(2, '0')} ${pillar.label}`,
        estimatedPagesText: `${pillar.estimatedPages.toFixed(1)} 页`,
        sharePctText: `${pillar.sharePct.toFixed(1)}%`,
        goldenRangeText: pillar.goldenRangeText,
        statusLabel: pillar.statusLabel,
      }))
    : STEERING_STATIC_SIX_PILLAR_PREVIEW;

  const boundaryRows = complianceLedger
    ? complianceLedger.fiveStageBoundaryRows.map(stage => ({
        id: stage.id,
        stageLabel: `（${stage.stageNumber}）${stage.stageLabel}`,
        toolBoundary: stage.toolBoundary,
        humanVerificationDuty: stage.humanVerificationDuty,
        complianceStatus: stage.complianceStatus,
      }))
    : STEERING_STATIC_FIVE_STAGE_PREVIEW;

  const findSectionIdForLeakLocation = (location: string): string | null => {
    for (const sec of content.report) {
      const trimmedTitle = sec.title.trim();
      if (trimmedTitle && location.includes(trimmedTitle)) {
        return sec.id;
      }
    }
    return null;
  };

  const resolveSteeringLedgerNow = async (): Promise<AiBlindComplianceLedger | null> => {
    if (complianceLedger) return complianceLedger;
    const mod = await loadSteeringComplianceLedger();
    if (!mod) return null;
    setLedgerMod(() => mod);
    return mod.buildBlindAndAiComplianceLedger(content);
  };

  const handleSanitizeAllBlindLeaks = async () => {
    const mod = ledgerMod ?? (await loadSteeringComplianceLedger());
    if (!mod) {
      setDeAiStatus('双盲深扫模块暂未就绪，请稍后重试。');
      return;
    }
    if (!ledgerMod) setLedgerMod(() => mod);
    let totalRedacted = 0;
    const scrub = (raw: string) => {
      const res = mod.sanitizeTwelveDimensionBlindText(raw);
      totalRedacted += res.redactedCount;
      return res.text;
    };
    const nextTitle = scrub(content.title);
    const nextSubtitle = scrub(content.subtitle);
    const nextReport = content.report.map(sec => ({
      ...sec,
      title: scrub(sec.title),
      body: scrub(sec.body),
      source: scrub(sec.source),
      ...(content.version !== 1 && sec.blocks
        ? {
            blocks: sec.blocks.map(block =>
              block.text ? { ...block, text: scrub(block.text) } : block,
            ),
          }
        : {}),
    }));
    const nextSlides = content.slides.map(slide => {
      const { objects: rawObjects, ...restSlide } = slide;
      return {
        ...restSlide,
        title: scrub(slide.title),
        body: scrub(slide.body),
        aside: scrub(slide.aside),
        notes: scrub(slide.notes),
        ...(content.version !== 1 && rawObjects
          ? {
              objects: rawObjects.map(obj => ({
                ...obj,
                text: scrub(obj.text),
              })),
            }
          : {}),
      };
    });
    if (totalRedacted === 0) {
      setDeAiStatus('当前全稿 12 维双盲深扫已全部通过，未见需脱敏的身份残留。');
      return;
    }
    if (onUpdateReport) {
      const nextContent = parseEditorContent({
        ...content,
        title: nextTitle,
        subtitle: nextSubtitle,
        report: nextReport,
        slides: nextSlides,
      });
      onUpdateReport(
        nextContent,
        `已执行全稿 12 维双盲匿名脱敏，共清理 ${totalRedacted} 处身份线索。`,
      );
    }
    setDeAiStatus(`✓ 已完成全稿 12 维双盲匿名脱敏，共清理 ${totalRedacted} 处敏感身份线索。`);
  };

  const copyComplianceLedgerMarkdown = async () => {
    const current = await resolveSteeringLedgerNow();
    if (!current) {
      setDeAiStatus('披露台账模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setDeAiStatus(`✓ 已复制《${current.ledgerFileName}》全文。`);
      } else {
        setDeAiStatus(
          `当前环境暂不支持直接写入剪贴板，请点击“下载披露台账 .md”保存《${current.ledgerFileName}》。`,
        );
      }
    } catch {
      setDeAiStatus(
        `当前环境暂不支持直接写入剪贴板，请点击“下载披露台账 .md”保存《${current.ledgerFileName}》。`,
      );
    }
  };

  const downloadComplianceLedgerMarkdown = async () => {
    const current = await resolveSteeringLedgerNow();
    if (!current) {
      setDeAiStatus('披露台账模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setDeAiStatus('当前环境不支持直接下载文件，请点击“复制披露台账 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.ledgerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDeAiStatus(`✓ 已下载《${current.ledgerFileName}》，可随独立附录卷一并归档。`);
  };

  const resolveSteeringPageBudgetNow = async (): Promise<PageBudgetAndDensityPlan | null> => {
    if (pageBudgetPlan) return pageBudgetPlan;
    const mod = await loadSteeringPageBudgetPlanner();
    if (!mod) return null;
    setPageBudgetMod(() => mod);
    return mod.buildPageBudgetAndDensityPlan(content);
  };

  const copyPageBudgetMarkdown = async () => {
    const current = await resolveSteeringPageBudgetNow();
    if (!current) {
      setDeAiStatus('篇幅精算模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setDeAiStatus(`✓ 已复制《${current.plannerFileName}》全文。`);
      } else {
        setDeAiStatus(
          `当前环境暂不支持直接写入剪贴板，请点击“下载篇幅精算单 .md”保存《${current.plannerFileName}》。`,
        );
      }
    } catch {
      setDeAiStatus(
        `当前环境暂不支持直接写入剪贴板，请点击“下载篇幅精算单 .md”保存《${current.plannerFileName}》。`,
      );
    }
  };

  const downloadPageBudgetMarkdown = async () => {
    const current = await resolveSteeringPageBudgetNow();
    if (!current) {
      setDeAiStatus('篇幅精算模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setDeAiStatus('当前环境不支持直接下载文件，请点击“复制篇幅精算单 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.plannerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDeAiStatus(`✓ 已下载《${current.plannerFileName}》，可随独立附录卷一并归档。`);
  };

  const resolveSteeringCitationNow = async (): Promise<CitationProvenanceLedger | null> => {
    if (citationLedger) return citationLedger;
    const mod = await loadSteeringCitationProvenance();
    if (!mod) return null;
    setCitationMod(() => mod);
    return mod.buildCitationProvenanceLedger(content);
  };

  const handleSteeringReorderReferences = async () => {
    if (!onUpdateReport) {
      setDeAiStatus('当前视图为只读预览，绑定报告更新回调后可一键重排参考文献著录表。');
      return;
    }
    const mod = citationMod ?? (await loadSteeringCitationProvenance());
    if (!mod) {
      setDeAiStatus('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    if (!citationMod) setCitationMod(() => mod);
    const nextContent = mod.reorderReferencesByFirstAppearance(content);
    onUpdateReport(nextContent, '已按正文首次引用顺序一键重排参考文献著录表。');
    setDeAiStatus('✓ 已按正文首次引用顺序一键重排参考文献著录表。');
  };

  const copyCitationLedgerMarkdown = async () => {
    const current = await resolveSteeringCitationNow();
    if (!current) {
      setDeAiStatus('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setDeAiStatus(`✓ 已复制《${current.ledgerFileName}》全文。`);
      } else {
        setDeAiStatus(
          `当前环境暂不支持直接写入剪贴板，请点击“下载引文溯源台账 .md”保存《${current.ledgerFileName}》。`,
        );
      }
    } catch {
      setDeAiStatus(
        `当前环境暂不支持直接写入剪贴板，请点击“下载引文溯源台账 .md”保存《${current.ledgerFileName}》。`,
      );
    }
  };

  const downloadCitationLedgerMarkdown = async () => {
    const current = await resolveSteeringCitationNow();
    if (!current) {
      setDeAiStatus('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setDeAiStatus('当前环境不支持直接下载文件，请点击“复制引文溯源台账 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.ledgerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDeAiStatus(`✓ 已下载《${current.ledgerFileName}》，可随独立附录卷一并归档。`);
  };

  const submitSteering = () => {
    const clean = noteInput.trim();
    if (!clean) return;
    onAddSteering(clean);
    setNoteInput('');
  };

  const handleDeAiSectionBody = () => {
    if (!targetSection) return;
    const beforeScore = detectAiFlavor(sectionProseText(targetSection)).score;
    const bodyRes = targetSection.body.trim()
      ? humanizeTextWithSkills(targetSection.body, 'academic_clean')
      : { rewritten: targetSection.body, changes: [] as string[] };
    let blockChanges = 0;
    let blocksChanged = false;
    const nextBlocks = targetSection.blocks?.map(block => {
      if (!['paragraph', 'callout', 'citation'].includes(block.kind) || !block.text.trim()) return block;
      const cleaned = humanizeTextWithSkills(block.text, 'academic_clean');
      blockChanges += cleaned.changes.length;
      if (cleaned.rewritten !== block.text.trim()) {
        blocksChanged = true;
        return { ...block, text: cleaned.rewritten };
      }
      return block;
    });
    const bodyChanged = bodyRes.rewritten !== targetSection.body.trim();
    if (!bodyChanged && !blocksChanged) {
      setDeAiStatus(`“${targetSection.title}”当前套话指数为 ${beforeScore}/100，未见需清理的高频套话。`);
      return;
    }
    const updatedSection = {
      ...targetSection,
      ...(bodyChanged ? { body: bodyRes.rewritten } : {}),
      ...(nextBlocks ? { blocks: nextBlocks } : {}),
    };
    const afterScore = detectAiFlavor(sectionProseText(updatedSection)).score;
    const totalChanges = bodyRes.changes.length + blockChanges;
    if (onUpdateReport) {
      const next = parseEditorContent({
        ...content,
        report: content.report.map(s => (s.id === targetSection.id ? updatedSection : s)),
      });
      onUpdateReport(
        next,
        `已按学术文风润色规范优化“${targetSection.title}”，套话指数由 ${beforeScore} 降至 ${afterScore}。`,
      );
    }
    setDeAiStatus(`✓ 已改写“${targetSection.title}”（套话指数 ${beforeScore} → ${afterScore}），共清理 ${totalChanges} 处套话。`);
    onJumpToSection(targetSection.id);
  };

  const injectDeAiRulesToPrompt = () => {
    onAddSteering(buildDeAiPromptRules('academic_clean'));
    setDeAiStatus('✓ 已将学术去套话要求加入后续写作指令。');
  };

  const submitManualAnnotation = () => {
    if (!manualIdea.trim()) return;
    onAddAnnotation({
      sectionId: targetSectionId,
      quote: manualQuote.trim() || '整节表述优化',
      note: manualIdea.trim(),
    });
    setManualQuote('');
    setManualIdea('');
  };

  const sectionTitle = (id: string) => content.report.find(s => s.id === id)?.title ?? id;

  const editableSections = useMemo(
    () => content.report.filter(s => !/^(?:封面|目录)/u.test(s.title)),
    [content.report],
  );
  const resolvedCloudProjectId = useMemo(
    () => detectCloudProjectIdForComments(projectId),
    [projectId],
  );
  const [advisorComments, setAdvisorComments] = useState<AdvisorSectionComment[]>(
    () => initialAdvisorComments ?? [],
  );
  const [commentFilterSectionId, setCommentFilterSectionId] = useState<string>('__all__');
  const [commentDraftSectionId, setCommentDraftSectionId] = useState<string>(() => targetSectionId);
  const [commentAuthorRole, setCommentAuthorRole] = useState<AdvisorCommentRole>(() =>
    currentUserRole && currentUserRole !== 'viewer' ? currentUserRole : 'advisor',
  );
  const [commentBodyInput, setCommentBodyInput] = useState<string>('');
  const [commentSyncMode, setCommentSyncMode] = useState<'cloud' | 'local'>(() =>
    resolvedCloudProjectId && signedIn !== false ? 'cloud' : 'local',
  );
  const [commentBusy, setCommentBusy] = useState<'loading' | 'submitting' | 'resolving' | null>(null);
  const [commentError, setCommentError] = useState<string>('');
  const csrfTokenCacheRef = useRef<string>('');

  const [lastSyncedTargetForComment, setLastSyncedTargetForComment] = useState<string>(targetSectionId);
  if (targetSectionId !== lastSyncedTargetForComment) {
    setLastSyncedTargetForComment(targetSectionId);
    setCommentDraftSectionId(targetSectionId);
  }

  const resolveCommentCsrfToken = useCallback(async (): Promise<string> => {
    if (csrfToken) return csrfToken;
    if (csrfTokenCacheRef.current) return csrfTokenCacheRef.current;
    if (typeof fetch !== 'function') return '';
    try {
      const res = await fetch('/api/session', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
      });
      if (!res || !res.ok) return '';
      const raw = (await res.json()) as { csrfToken?: unknown; authenticated?: unknown };
      if (raw?.authenticated && typeof raw.csrfToken === 'string' && raw.csrfToken.trim()) {
        csrfTokenCacheRef.current = raw.csrfToken.trim();
        return csrfTokenCacheRef.current;
      }
    } catch {
      /* Offline or local-only workspace session; degrade gracefully. */
    }
    return '';
  }, [csrfToken]);

  const refreshAdvisorComments = useCallback(
    async (explicitPid?: string | null) => {
      const pid = explicitPid ?? resolvedCloudProjectId;
      if (!pid || signedIn === false || typeof fetch !== 'function') {
        setCommentSyncMode('local');
        return;
      }
      setCommentBusy('loading');
      setCommentError('');
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(pid)}/report/comments`,
          {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json' },
          },
        );
        if (!res || !res.ok) {
          setCommentSyncMode('local');
          return;
        }
        const payload = await res.json();
        const remoteList = parseAdvisorSectionCommentsPayload(
          payload,
          editableSections[0]?.id ?? 'intro.background',
        );
        setAdvisorComments(prev => {
          const localUnsynced = prev.filter(
            item => item.source === 'local' && !remoteList.some(r => r.id === item.id),
          );
          return [...remoteList, ...localUnsynced];
        });
        setCommentSyncMode('cloud');
      } catch {
        setCommentSyncMode('local');
      } finally {
        setCommentBusy(null);
      }
    },
    [resolvedCloudProjectId, signedIn, editableSections],
  );

  useEffect(() => {
    let cancelled = false;
    if (!resolvedCloudProjectId || signedIn === false || typeof fetch !== 'function') {
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(resolvedCloudProjectId)}/report/comments`,
          {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { accept: 'application/json' },
          },
        );
        if (cancelled) return;
        if (!res || !res.ok) {
          setCommentSyncMode('local');
          return;
        }
        const payload = await res.json();
        if (cancelled) return;
        const remoteList = parseAdvisorSectionCommentsPayload(
          payload,
          content.report.find(s => !/^(?:封面|目录)/u.test(s.title))?.id ?? 'intro.background',
        );
        setAdvisorComments(prev => {
          const localUnsynced = prev.filter(
            item => item.source === 'local' && !remoteList.some(r => r.id === item.id),
          );
          return [...remoteList, ...localUnsynced];
        });
        setCommentSyncMode('cloud');
      } catch {
        if (!cancelled) setCommentSyncMode('local');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resolvedCloudProjectId, signedIn, content.report]);

  const appendLocalAdvisorComment = (secId: string, cleanBody: string, fallbackHint?: string) => {
    const localAuthor =
      currentUserEmail && currentUserEmail.trim()
        ? currentUserEmail.trim().split('@')[0] || ADVISOR_COMMENT_ROLE_LABELS[commentAuthorRole]
        : ADVISOR_COMMENT_ROLE_LABELS[commentAuthorRole];
    const entry: AdvisorSectionComment = {
      id: makeCommentRandomKey('local-comment'),
      projectId: resolvedCloudProjectId,
      sectionId: secId,
      body: cleanBody,
      resolved: false,
      authorRole: commentAuthorRole,
      authorLabel: localAuthor,
      createdAt: new Date().toISOString(),
      source: 'local',
    };
    setAdvisorComments(prev => [entry, ...prev]);
    setCommentBodyInput('');
    setCommentSyncMode('local');
    const secName = sectionTitle(secId);
    setDeAiStatus(
      fallbackHint ?? `✓ 已记录“${secName}”的${ADVISOR_COMMENT_ROLE_LABELS[commentAuthorRole]}分章审阅意见（本地暂存）。`,
    );
  };

  const handleSubmitAdvisorComment = async () => {
    const cleanBody = cleanAdvisorCommentCopy(commentBodyInput);
    if (!cleanBody) return;
    const activeSecId =
      editableSections.some(s => s.id === commentDraftSectionId)
        ? commentDraftSectionId
        : (editableSections[0]?.id ?? targetSectionId);
    setCommentError('');

    if (currentUserRole === 'viewer') {
      const denyMsg = '只读观摩角色暂不支持写入章节审阅批注，请切换为指导教师或撰稿审校身份。';
      setCommentError(denyMsg);
      setDeAiStatus(denyMsg);
      return;
    }

    if (resolvedCloudProjectId && signedIn !== false && typeof fetch === 'function') {
      setCommentBusy('submitting');
      try {
        const activeCsrf = await resolveCommentCsrfToken();
        const headers: Record<string, string> = {
          accept: 'application/json',
          'content-type': 'application/json',
        };
        if (activeCsrf) headers['X-CSRF-Token'] = activeCsrf;
        const res = await fetch(
          `/api/projects/${encodeURIComponent(resolvedCloudProjectId)}/report/comments`,
          {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
            body: JSON.stringify({
              sectionId: activeSecId,
              body: cleanBody,
              idempotencyKey: makeCommentRandomKey('comment-idem'),
            }),
          },
        );
        if (res && (res.status === 200 || res.status === 201)) {
          const payload = await res.json();
          const saved =
            normalizeAdvisorSectionComment(payload, activeSecId, 'cloud') ?? {
              id: makeCommentRandomKey('cloud-comment'),
              projectId: resolvedCloudProjectId,
              sectionId: activeSecId,
              body: cleanBody,
              resolved: false,
              authorRole: commentAuthorRole,
              authorLabel: ADVISOR_COMMENT_ROLE_LABELS[commentAuthorRole],
              createdAt: new Date().toISOString(),
              source: 'cloud' as const,
            };
          const enriched: AdvisorSectionComment = {
            ...saved,
            authorRole:
              payload &&
              typeof payload === 'object' &&
              ('role' in (payload as Record<string, unknown>) ||
                'authorRole' in (payload as Record<string, unknown>))
                ? saved.authorRole
                : commentAuthorRole,
          };
          setAdvisorComments(prev => [enriched, ...prev.filter(item => item.id !== enriched.id)]);
          setCommentBodyInput('');
          setCommentSyncMode('cloud');
          setDeAiStatus(`✓ 已同步保存“${sectionTitle(activeSecId)}”的分章审阅批注至云端项目。`);
          return;
        }
        if (res && res.status === 403) {
          let errMsg = '当前账号角色无权写入章节批注，输入内容已为您保留。';
          try {
            const errJson = (await res.json()) as { error?: { message?: unknown } };
            if (typeof errJson?.error?.message === 'string' && errJson.error.message.trim()) {
              errMsg = cleanAdvisorCommentCopy(errJson.error.message);
            }
          } catch {
            /* keep default message */
          }
          setCommentError(errMsg);
          setDeAiStatus(errMsg);
          return;
        }
        appendLocalAdvisorComment(
          activeSecId,
          cleanBody,
          `✓ 云端批注服务暂未连接，已将“${sectionTitle(activeSecId)}”的审阅意见优雅降级保存至本地工作台。`,
        );
      } catch {
        appendLocalAdvisorComment(
          activeSecId,
          cleanBody,
          `✓ 当前处于离线审阅状态，已将“${sectionTitle(activeSecId)}”的审阅意见保存至本地工作台。`,
        );
      } finally {
        setCommentBusy(null);
      }
      return;
    }

    appendLocalAdvisorComment(activeSecId, cleanBody);
  };

  const handleToggleResolveAdvisorComment = async (item: AdvisorSectionComment) => {
    setCommentError('');
    if (currentUserRole === 'viewer') {
      const denyMsg = '只读观摩角色暂不支持更改审阅批注解决状态。';
      setCommentError(denyMsg);
      setDeAiStatus(denyMsg);
      return;
    }

    const nextResolved = !item.resolved;
    if (
      item.source === 'cloud' &&
      resolvedCloudProjectId &&
      signedIn !== false &&
      typeof fetch === 'function'
    ) {
      setCommentBusy('resolving');
      try {
        const activeCsrf = await resolveCommentCsrfToken();
        const headers: Record<string, string> = {
          accept: 'application/json',
          'content-type': 'application/json',
        };
        if (activeCsrf) headers['X-CSRF-Token'] = activeCsrf;
        const res = await fetch(
          `/api/projects/${encodeURIComponent(resolvedCloudProjectId)}/report/comments/${encodeURIComponent(item.id)}/resolve`,
          {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
            body: JSON.stringify({
              resolved: nextResolved,
              idempotencyKey: makeCommentRandomKey('resolve-idem'),
            }),
          },
        );
        if (res && res.ok) {
          const payload = await res.json().catch(() => null);
          const parsed = payload
            ? normalizeAdvisorSectionComment(payload, item.sectionId, 'cloud')
            : null;
          setAdvisorComments(prev =>
            prev.map(c =>
              c.id === item.id
                ? {
                    ...c,
                    resolved: parsed ? parsed.resolved : nextResolved,
                  }
                : c,
            ),
          );
          setDeAiStatus(
            nextResolved
              ? `✓ 已在云端将“${sectionTitle(item.sectionId)}”的审阅意见标记为已解决。`
              : `✓ 已重新打开“${sectionTitle(item.sectionId)}”的审阅意见。`,
          );
          return;
        }
        if (res && res.status === 403) {
          let errMsg = '当前账号角色无权标记批注解决状态。';
          try {
            const errJson = (await res.json()) as { error?: { message?: unknown } };
            if (typeof errJson?.error?.message === 'string' && errJson.error.message.trim()) {
              errMsg = cleanAdvisorCommentCopy(errJson.error.message);
            }
          } catch {
            /* keep default */
          }
          setCommentError(errMsg);
          setDeAiStatus(errMsg);
          return;
        }
      } catch {
        setCommentSyncMode('local');
      } finally {
        setCommentBusy(null);
      }
    }

    setAdvisorComments(prev =>
      prev.map(c => (c.id === item.id ? { ...c, resolved: nextResolved } : c)),
    );
    setDeAiStatus(
      nextResolved
        ? `✓ 已将“${sectionTitle(item.sectionId)}”的审阅意见标记为已解决。`
        : `✓ 已重新打开“${sectionTitle(item.sectionId)}”的审阅意见。`,
    );
  };

  const handleConvertAdvisorCommentToSteering = (item: AdvisorSectionComment) => {
    const secName = sectionTitle(item.sectionId);
    const directive = formatAdvisorCommentDirective(item, secName);
    onAddSteering(directive);
    syncTargetSection(item.sectionId);
    setDeAiStatus(`✓ 已将“${secName}”的${ADVISOR_COMMENT_ROLE_LABELS[item.authorRole]}审阅意见一键转为写作修订要求。`);
  };

  const filteredAdvisorComments = useMemo(() => {
    if (commentFilterSectionId === '__all__') return advisorComments;
    if (commentFilterSectionId === '__current__') {
      return advisorComments.filter(c => c.sectionId === targetSectionId);
    }
    return advisorComments.filter(c => c.sectionId === commentFilterSectionId);
  }, [advisorComments, commentFilterSectionId, targetSectionId]);

  const unresolvedAdvisorCount = useMemo(
    () => advisorComments.filter(c => !c.resolved).length,
    [advisorComments],
  );
  const resolvedAdvisorCount = advisorComments.length - unresolvedAdvisorCount;

  return (
    <div className={styles.studio}>
      <div className={styles.studioHeader}>
        <h4>学术文风润色与批注精修</h4>
        <span className={styles.monoTag}>
          学术润色规范 · 待办 {steeringNotes.length}
        </span>
      </div>

      {/* 1. 学术文风与去套话实时检测与章节去味 */}
      <div className={styles.panel}>
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <SteeringStudioGlyph kind="clarity" />
            <span>学术文风与去套话审查</span>
          </strong>
          <span className={styles.badge}>
            套话指数 {aiAudit.score}/100（{aiAudit.level === 'clean' ? '自然' : aiAudit.level === 'mild' ? '轻度' : '偏高'}）
          </span>
        </div>

        <select
          className={styles.select}
          aria-label="选择要检测与批注的报告章节"
          value={targetSectionId}
          onChange={e => syncTargetSection(e.target.value)}
        >
          {content.report
            .filter(s => !/^(?:封面|目录)/u.test(s.title))
            .map(s => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
        </select>

        {aiAudit.hits.length > 0 && (
          <div className={styles.row}>
            {aiAudit.hits.slice(0, 5).map(h => (
              <span key={h.phrase} className={styles.hitMark} title={h.reason}>
                {h.phrase}
              </span>
            ))}
          </div>
        )}

        <div className={styles.row}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={handleDeAiSectionBody}>
            <SteeringStudioGlyph kind="clarity" />
            <span>一键润色本节文风</span>
          </button>
          <button type="button" className={styles.btn} onClick={injectDeAiRulesToPrompt}>
            + 写入下轮写作要求
          </button>
        </div>

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
            查看内置学术文风润色规范 ({TOP10_DEAI_SKILLS.length} 项)
          </summary>
          <ul className={styles.list} style={{ marginTop: 8 }}>
            {TOP10_DEAI_SKILLS.map(sk => (
              <li key={sk.id} className={styles.itemCard} style={{ padding: '6px 8px' }}>
                <div className={styles.heroHead}>
                  <strong style={{ fontSize: 11.5 }}>
                    <span className={styles.monoTag}>{sk.rank}</span> {sk.name}
                  </strong>
                  <span className={styles.badge}>{sk.tag}</span>
                </div>
                <p className={styles.muted}>{sk.summary}</p>
              </li>
            ))}
          </ul>
        </details>
      </div>

      {/* 1B. 单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检 */}
      <details
        className={styles.panel}
        aria-label="单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检"
        open={motherAudit.status !== 'pass'}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          单页黄金摘要 · 母洞察主线 · 章末过渡桥实时体检（{motherAudit.overallScore}/100）
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={styles.badge}>
              摘要 {motherAudit.abstractMeter.readableChars} 字 ·{' '}
              {motherAudit.abstractMeter.inGoldZone
                ? '单页黄金带'
                : motherAudit.abstractMeter.inOverflowDeadZone
                  ? '跨页悬空死区预警'
                  : motherAudit.abstractMeter.zone === 'under_length'
                    ? '待充实至 900–1,020 字'
                    : motherAudit.abstractMeter.zone === 'missing'
                      ? '缺少摘要'
                      : '字数待调优'}
            </span>
            <span className={styles.badge}>
              扫视锚点 {motherAudit.abstractMeter.boldAnchorCount} 处（目标 10–14）
            </span>
            <span className={styles.badge}>
              关键词 {motherAudit.abstractMeter.keywords.length} 个（目标 3–5）
            </span>
            <span className={styles.badge}>
              报幕过渡 {motherAudit.chapterBridges.roboticBridgeCount} 处 · 悬念衔接{' '}
              {motherAudit.chapterBridges.suspenseBridgeCount} 处
            </span>
          </div>

          <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
            母洞察实证复现率 {Math.round(motherAudit.motherInsight.empiricalCoverageRatio * 100)}% ·
            对策呼应率 {Math.round(motherAudit.motherInsight.actionCoverageRatio * 100)}% ·{' '}
            {motherAudit.chapterBridges.summaryMessage}
          </p>

          {motherAudit.jumpItems.length === 0 ? (
            <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
              当前全稿摘要已锁定 900–1,020 字单页黄金带，母洞察跨章主线与章末统计悬念桥全部贯通无脱节。
            </p>
          ) : (
            <ul className={styles.list}>
              {motherAudit.jumpItems.map(item => (
                <li key={item.id} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                  <div className={styles.heroHead}>
                    <strong>
                      {item.level === 'blocker' ? '红线阻断' : '精修提示'} · {item.category} ·{' '}
                      {item.sectionTitle}
                    </strong>
                    <div className={styles.row} style={{ gap: 4 }}>
                      {item.sectionId && (
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          aria-label={`定位至问题章节“${item.sectionTitle}”`}
                          onClick={() => {
                            if (!item.sectionId) return;
                            syncTargetSection(item.sectionId);
                            onJumpToSection(item.sectionId);
                          }}
                        >
                          定位章节
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.btn}
                        aria-label={`将“${item.sectionTitle}”修改建议加入写作要求`}
                        onClick={() => onAddSteering(`${item.sectionTitle}：${item.suggestion}`)}
                      >
                        + 加入要求
                      </button>
                    </div>
                  </div>
                  <p style={{ margin: '2px 0' }}>{item.message}</p>
                  <p className={styles.muted} style={{ margin: 0 }}>
                    示范与建议：{item.suggestion}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {/* 1C. 对策章成本收益与目标合理性温和预警 */}
      <details
        className={styles.panel}
        aria-label="对策章成本收益与目标合理性温和预警"
        open={!roiAudit.clean}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          对策章成本收益与目标合理性温和预警 · {roiAudit.statusLabel}
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {roiAudit.clean ? (
            <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
              已核查 {roiAudit.inspectedCount} 节对策与结论文本，未见“零成本实现 100% 转化”或“短期业绩翻倍”等违背管理常识的拍脑袋收益承诺。
            </p>
          ) : (
            <ul className={styles.list}>
              {roiAudit.findings.map(item => (
                <li key={item.id} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                  <div className={styles.heroHead}>
                    <strong>温和预警 · {item.sectionTitle}</strong>
                    <div className={styles.row} style={{ gap: 4 }}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        aria-label={`定位至对策预警章节“${item.sectionTitle}”`}
                        onClick={() => {
                          syncTargetSection(item.sectionId);
                          onJumpToSection(item.sectionId);
                        }}
                      >
                        定位章节
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        aria-label={`将“${item.sectionTitle}”成本收益审慎改写要求加入列表`}
                        onClick={() => onAddSteering(`${item.sectionTitle}：${item.remediation}`)}
                      >
                        + 加入要求
                      </button>
                    </div>
                  </div>
                  <p className={styles.hitMark} style={{ margin: '2px 0' }}>
                    “{item.excerpt}”
                  </p>
                  <p style={{ margin: '2px 0' }}>{item.message}</p>
                  <p className={styles.muted} style={{ margin: 0 }}>
                    建议改写：{item.remediation}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {/* 1D. 双盲零泄露 12 维深扫与智能辅助责任边界核定卡 */}
      <details
        className={styles.panel}
        data-testid="blind-ai-compliance-card"
        aria-label="双盲零泄露 12 维深扫与智能辅助责任边界核定卡"
        open={Boolean(complianceLedger && !complianceLedger.overallCompliant)}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          双盲零泄露 12 维深扫与智能辅助责任边界核定卡（
          {complianceLedger
            ? `${complianceLedger.blindScanSummary.passedDimensionCount}/${complianceLedger.blindScanSummary.totalDimensions} 维通过`
            : '12 维核验就绪'}
          ）
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={styles.badge} data-testid="blind-scan-pass-badge">
              12 维盲审{' '}
              {complianceLedger
                ? `${complianceLedger.blindScanSummary.passedDimensionCount}/${complianceLedger.blindScanSummary.totalDimensions} 维通过`
                : '12/12 维核验就绪'}
            </span>
            <span className={styles.badge}>
              敏感线索 {complianceLedger ? complianceLedger.blindScanSummary.totalHitCount : 0} 处
            </span>
            <span className={styles.badge}>
              五阶段权责{' '}
              {complianceLedger
                ? complianceLedger.integrityDeclaration.compliancePassed
                  ? '5/5 合规受控'
                  : `待复核 ${complianceLedger.integrityDeclaration.violationFlags.length} 项`
                : '5/5 规范就绪'}
            </span>
          </div>

          <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
            {complianceLedger
              ? complianceLedger.headline
              : '正在按需载入第十七届 12 维双盲匿名深扫规则与五阶段智能辅助工具使用权责边界核定表…'}
          </p>

          {complianceLedger && complianceLedger.blindScanSummary.hits.length > 0 && (
            <>
              <ul className={styles.list} data-testid="blind-leak-hit-list">
                {complianceLedger.blindScanSummary.hits.slice(0, 8).map((hit, idx) => {
                  const matchedSecId = findSectionIdForLeakLocation(hit.location);
                  return (
                    <li
                      key={`${hit.dimensionId}-${hit.location}-${idx}`}
                      className={styles.itemCard}
                      style={{ fontSize: 11.5 }}
                    >
                      <div className={styles.heroHead}>
                        <strong>
                          待脱敏 · {hit.dimensionLabel} · {hit.location}
                        </strong>
                        <div className={styles.row} style={{ gap: 4 }}>
                          {matchedSecId && (
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnPrimary}`}
                              aria-label={`定位至盲审线索所在位置“${hit.location}”`}
                              onClick={() => {
                                syncTargetSection(matchedSecId);
                                onJumpToSection(matchedSecId);
                              }}
                            >
                              定位章节
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.btn}
                            aria-label={`将“${hit.dimensionLabel}”脱敏要求加入写作列表`}
                            onClick={() =>
                              onAddSteering(
                                `${hit.location}：将敏感线索脱敏替换为“${hit.replacementSuggestion}”。`,
                              )
                            }
                          >
                            + 加入要求
                          </button>
                        </div>
                      </div>
                      <p className={styles.hitMark} style={{ margin: '2px 0' }}>
                        “{hit.matchedSnippet}”
                      </p>
                      <p className={styles.muted} style={{ margin: 0 }}>
                        建议替换为：“{hit.replacementSuggestion}”
                      </p>
                    </li>
                  );
                })}
              </ul>
              {onUpdateReport && (
                <div className={styles.row}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    onClick={() => void handleSanitizeAllBlindLeaks()}
                  >
                    <SteeringStudioGlyph kind="shield" />
                    <span>一键全稿 12 维匿名脱敏</span>
                  </button>
                </div>
              )}
            </>
          )}

          {complianceLedger && complianceLedger.integrityDeclaration.violationFlags.length > 0 && (
            <ul className={styles.list} data-testid="ai-boundary-violation-list">
              {complianceLedger.integrityDeclaration.violationFlags.map(flag => (
                <li key={flag.code} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                  <div className={styles.heroHead}>
                    <strong>红线复核 · {flag.title}</strong>
                    <button
                      type="button"
                      className={styles.btn}
                      aria-label={`将“${flag.title}”整改要求加入列表`}
                      onClick={() => onAddSteering(flag.remediation)}
                    >
                      + 加入要求
                    </button>
                  </div>
                  <p style={{ margin: '2px 0' }}>{flag.detail}</p>
                  <p className={styles.muted} style={{ margin: 0 }}>
                    整改要求：{flag.remediation}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <div className={styles.itemCard} style={{ fontSize: 11, overflowX: 'auto' }}>
            <strong style={{ display: 'block', marginBottom: 4 }}>
              五阶段人机权责边界核定表
            </strong>
            <table
              aria-label="五阶段人机权责边界核定表"
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              <thead>
                <tr>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    研究阶段
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    智能辅助工具参与边界
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    研究团队主导职责与人工核验动作
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    红线合规状态
                  </th>
                </tr>
              </thead>
              <tbody>
                {boundaryRows.map(stage => (
                  <tr key={stage.id}>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{stage.stageLabel}</td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{stage.toolBoundary}</td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {stage.humanVerificationDuty}
                    </td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {stage.complianceStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void copyComplianceLedgerMarkdown()}
            >
              复制披露台账 .md
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => void downloadComplianceLedgerMarkdown()}
            >
              下载披露台账 .md
            </button>
          </div>
        </div>
      </details>

      {/* 1E. 正本 65 页篇幅配比与图表呼吸密度精算卡 */}
      <details
        className={styles.panel}
        data-testid="page-budget-density-card"
        aria-label="正本 65 页篇幅配比与图表呼吸密度精算卡"
        open={Boolean(pageBudgetPlan && !pageBudgetPlan.passed)}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          正本 65 页篇幅配比与图表呼吸密度精算卡（
          {pageBudgetPlan ? pageBudgetPlan.statusLabel : '65 页精算就绪'}）
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={styles.badge} data-testid="page-budget-status-badge">
              {pageBudgetPlan
                ? `正本水位 ${pageBudgetPlan.mainEstimatedPages} / ${pageBudgetPlan.mainPageLimit} 页`
                : '正本水位 <= 65 页核验就绪'}
            </span>
            <span className={styles.badge}>
              {pageBudgetPlan
                ? `安全余量 ${pageBudgetPlan.safetyMarginPages >= 0 ? `+${pageBudgetPlan.safetyMarginPages}` : pageBudgetPlan.safetyMarginPages} 页`
                : '安全余量 >= 2 页'}
            </span>
            <span className={styles.badge}>
              {pageBudgetPlan
                ? `核心实证 ${pageBudgetPlan.empiricalCoreSharePct.toFixed(1)}% · 绪论 ${pageBudgetPlan.introSharePct.toFixed(1)}%`
                : '实证 >= 42% · 绪论 <= 16%'}
            </span>
          </div>

          <progress
            data-testid="page-budget-water-bar"
            aria-label="正本 65 页容量水位条"
            max={pageBudgetPlan ? pageBudgetPlan.mainPageLimit : 65}
            value={
              pageBudgetPlan
                ? Math.min(pageBudgetPlan.mainEstimatedPages, pageBudgetPlan.mainPageLimit)
                : 0
            }
            style={{ width: '100%' }}
          />

          <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
            {pageBudgetPlan
              ? pageBudgetPlan.summaryText
              : '正在按需载入第十七届正本 65 页版心折算与六大板块图文密度精算引擎…'}
          </p>

          {pageBudgetPlan && pageBudgetPlan.warnings.length > 0 && (
            <ul className={styles.list} data-testid="page-budget-warning-list">
              {pageBudgetPlan.warnings.slice(0, 8).map((warn, idx) => {
                const matchedSecId = findSectionIdForLeakLocation(warn.location);
                return (
                  <li
                    key={`${warn.code}-${warn.location}-${idx}`}
                    className={styles.itemCard}
                    style={{ fontSize: 11.5 }}
                  >
                    <div className={styles.heroHead}>
                      <strong>
                        {warn.code === 'consecutive_bare_tables'
                          ? '连表无述预警'
                          : warn.code === 'pure_text_wall'
                            ? '纯文过长预警'
                            : '篇幅配比预警'}{' '}
                        · {warn.location}
                      </strong>
                      <div className={styles.row} style={{ gap: 4 }}>
                        {matchedSecId && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            aria-label={`定位至篇幅或密度预警章节“${warn.location}”`}
                            onClick={() => {
                              syncTargetSection(matchedSecId);
                              onJumpToSection(matchedSecId);
                            }}
                          >
                            定位章节
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.btn}
                          aria-label={`将“${warn.location}”篇幅或图表密度调优建议加入写作列表`}
                          onClick={() => onAddSteering(`${warn.location}：${warn.remediation}`)}
                        >
                          + 加入要求
                        </button>
                      </div>
                    </div>
                    <p style={{ margin: '2px 0' }}>{warn.detail}</p>
                    <p className={styles.muted} style={{ margin: 0 }}>
                      整改建议：{warn.remediation}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}

          <div className={styles.itemCard} style={{ fontSize: 11, overflowX: 'auto' }}>
            <strong style={{ display: 'block', marginBottom: 4 }}>
              正本六大板块篇幅黄金配比对照表
            </strong>
            <table
              aria-label="正本六大板块篇幅黄金配比对照表"
              style={{ width: '100%', borderCollapse: 'collapse' }}
            >
              <thead>
                <tr>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    正本六大结构板块
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    折算页数
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    实际占比
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    国一黄金配比基准
                  </th>
                  <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                    配比状态
                  </th>
                </tr>
              </thead>
              <tbody>
                {pillarRows.map(pillar => (
                  <tr key={pillar.id}>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{pillar.label}</td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {pillar.estimatedPagesText}
                    </td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {pillar.sharePctText}
                    </td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {pillar.goldenRangeText}
                    </td>
                    <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                      {pillar.statusLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.row}>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void copyPageBudgetMarkdown()}
            >
              复制篇幅精算单 .md
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => void downloadPageBudgetMarkdown()}
            >
              下载篇幅精算单 .md
            </button>
          </div>
        </div>
      </details>

      {/* 1F. 参考文献 GB/T 7714—2015 著录与引文溯源核验卡 */}
      <details
        className={styles.panel}
        data-testid="citation-provenance-card"
        aria-label="参考文献 GB/T 7714—2015 著录与引文溯源核验卡"
        open={Boolean(citationLedger && !citationLedger.passed)}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          参考文献 GB/T 7714—2015 著录与引文溯源核验卡（
          {citationLedger ? citationLedger.statusLabel : 'GB/T 7714 核验就绪'}）
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={styles.badge} data-testid="citation-coverage-pill">
              {citationLedger
                ? citationLedger.bibliographyEvaluated
                  ? `引文 1:1 覆盖 ${citationLedger.citedCount}/${citationLedger.referenceCount} 篇（${citationLedger.coveragePct.toFixed(1)}%）`
                  : '暂未录入参考文献条目'
                : '引文 1:1 闭环核验就绪'}
            </span>
            <span className={styles.badge} data-testid="citation-order-pill">
              {citationLedger
                ? citationLedger.orderCompliant
                  ? citationLedger.storedOrderAligned
                    ? '首次引用顺序编码单调对齐'
                    : '成稿顺次合规（底层顺序可一键对齐）'
                  : `顺序编码乱序 ${citationLedger.orderViolations.length} 处`
                : '顺序编码单调核验就绪'}
            </span>
            <span className={styles.badge} data-testid="citation-gbt-pill">
              {citationLedger
                ? `GB/T 7714 要素齐备 ${citationLedger.gbtCompletenessPct.toFixed(1)}% · 伪引文 ${citationLedger.fabricatedCount} 处`
                : 'GB/T 7714—2015 要素核验就绪'}
            </span>
          </div>

          <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
            {citationLedger
              ? citationLedger.summaryText
              : '正在按需载入第十七届 GB/T 7714—2015 顺序编码零孤儿闭环与防伪造占位引文核验引擎…'}
          </p>

          {citationLedger && citationLedger.warnings.length > 0 && (
            <ul className={styles.list} data-testid="citation-warning-list">
              {citationLedger.warnings.slice(0, 8).map((warn, idx) => {
                const matchedSecId =
                  (warn.sectionId &&
                  content.report.some(
                    s => s.id === warn.sectionId && !/^(?:封面|目录)/u.test(s.title),
                  )
                    ? warn.sectionId
                    : null) ?? findSectionIdForLeakLocation(warn.location);
                return (
                  <li
                    key={`${warn.code}-${warn.location}-${idx}`}
                    className={styles.itemCard}
                    style={{ fontSize: 11.5 }}
                  >
                    <div className={styles.heroHead}>
                      <strong>
                        {warn.code === 'orphan_uncited_reference'
                          ? '孤儿文献预警'
                          : warn.code === 'dangling_missing_citation'
                            ? '悬空引文预警'
                            : warn.code === 'numeric_order_violation'
                              ? '顺序乱序预警'
                              : warn.code === 'fabricated_placeholder_citation'
                                ? '占位伪引文阻断'
                                : '著录缺项预警'}{' '}
                        · {warn.location}
                      </strong>
                      <div className={styles.row} style={{ gap: 4 }}>
                        {matchedSecId && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            aria-label={`定位至引文预警位置“${warn.location}”`}
                            onClick={() => {
                              syncTargetSection(matchedSecId);
                              onJumpToSection(matchedSecId);
                            }}
                          >
                            定位章节
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.btn}
                          aria-label={`将“${warn.location}”引文整改建议加入写作列表`}
                          onClick={() => onAddSteering(`${warn.location}：${warn.remediation}`)}
                        >
                          + 加入要求
                        </button>
                      </div>
                    </div>
                    <p style={{ margin: '2px 0' }}>{warn.detail}</p>
                    <p className={styles.muted} style={{ margin: 0 }}>
                      整改建议：{warn.remediation}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}

          {citationLedger && citationLedger.entryRows.length > 0 && (
            <div className={styles.itemCard} style={{ fontSize: 11, overflowX: 'auto' }}>
              <strong style={{ display: 'block', marginBottom: 4 }}>
                参考文献 GB/T 7714—2015 溯源核验明细表
              </strong>
              <table
                aria-label="参考文献 GB/T 7714—2015 溯源核验明细表"
                style={{ width: '100%', borderCollapse: 'collapse' }}
              >
                <thead>
                  <tr>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      顺序编码
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      文献标识与类型
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      责任者与题名摘录
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      首次引用章节
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      GB/T 7714 要素核验
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '4px 6px' }}>
                      溯源状态
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {citationLedger.entryRows.slice(0, 10).map(entry => (
                    <tr key={`${entry.id}-${entry.number}`}>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                        {entry.numberLabel}
                      </td>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>{entry.typeTag}</td>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                        {entry.authorTitleExcerpt}
                      </td>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                        {entry.firstSectionTitle}
                      </td>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                        {entry.gbtStatusText}
                      </td>
                      <td style={{ padding: '4px 6px', verticalAlign: 'top' }}>
                        {entry.statusLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className={styles.row} style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={styles.btn}
              data-testid="reorder-references-btn"
              onClick={() => void handleSteeringReorderReferences()}
            >
              按首次引用顺序重排文献
            </button>
            <button
              type="button"
              className={styles.btn}
              onClick={() => void copyCitationLedgerMarkdown()}
            >
              复制引文溯源台账 .md
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() => void downloadCitationLedgerMarkdown()}
            >
              下载引文溯源台账 .md
            </button>
          </div>
        </div>
      </details>

      {/* 2. 本章写作补充要求 + 国奖修辞模板 */}
      <div className={styles.panel}>
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12 }}>本章写作补充要求（{steeringNotes.length}）</strong>
          <small className={styles.muted}>下轮生成优先遵循</small>
        </div>
        <div className={styles.row}>
          <input
            className={styles.input}
            aria-label="本章写作补充要求"
            style={{ flex: 1, minWidth: 110 }}
            value={noteInput}
            onChange={e => setNoteInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitSteering();
              }
            }}
            placeholder="补充受访青年群体差异对比，精简过渡段落…"
          />
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!noteInput.trim()} onClick={submitSteering}>
            + 加入要求
          </button>
        </div>
        <div className={styles.row}>
          {QUICK_OPERATORS.map(op => (
            <button
              key={op.label}
              type="button"
              className={styles.btn}
              onClick={() => {
                onAddSteering(op.directive);
                setManualIdea(prev => (prev.trim() ? prev : op.directive));
              }}
            >
              <SteeringStudioGlyph kind={op.icon} />
              <span>{op.label}</span>
            </button>
          ))}
        </div>

        {steeringNotes.length > 0 && (
          <ul className={styles.list}>
            {steeringNotes.map((note, idx) => (
              <li key={`${idx}-${note.slice(0, 10)}`} className={styles.itemCard}>
                <div className={styles.heroHead}>
                  <span style={{ fontSize: 11.5, overflowWrap: 'anywhere', flex: 1 }}>{idx + 1}. {note}</span>
                  <button
                    type="button"
                    className={styles.btn}
                    aria-label={`撤除第 ${idx + 1} 条写作补充要求`}
                    onClick={() => onRemoveSteering(idx)}
                  >
                    撤除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <details>
          <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
              <SteeringStudioGlyph kind="award" />
              <span>国奖 28 节点修辞骨架参考</span>
            </span>
          </summary>
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            <select
              className={styles.select}
              aria-label="选择国奖章节修辞模板"
              value={rhetoricNodeId}
              onChange={e => setRhetoricNodeId(e.target.value)}
            >
              {RHETORIC_LIST.map(bp => (
                <option key={bp.nodeId} value={bp.nodeId}>
                  {bp.chapterGroup} · {bp.sectionName}
                </option>
              ))}
            </select>
            {activeBlueprint && (
              <div className={styles.itemCard} style={{ fontSize: 11.5 }}>
                <div><b>论证脉络</b> · {cleanRhetoricBlueprintCopy(activeBlueprint.structuralArc)}</div>
                <div><b>开篇参考</b> · {cleanRhetoricBlueprintCopy(activeBlueprint.openingMove)}</div>
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => onAddSteering(`${activeBlueprint.sectionName}写作规范，${cleanRhetoricBlueprintCopy(activeBlueprint.recommendedNotes)}`)}
                >
                  + 加入该节写作规范
                </button>
              </div>
            )}
          </div>
        </details>
      </div>

      {/* 2B. 指导教师与赛队分章审阅批注工作台 */}
      <details
        className={styles.panel}
        data-testid="advisor-section-comments-card"
        aria-label="指导教师与赛队分章审阅批注工作台"
        open={unresolvedAdvisorCount > 0}
      >
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
          指导教师与赛队分章审阅批注工作台（待处理 {unresolvedAdvisorCount} 条 · 已解决{' '}
          {resolvedAdvisorCount} 条）
        </summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className={styles.badge} data-testid="advisor-comments-sync-badge">
              {commentSyncMode === 'cloud' && resolvedCloudProjectId
                ? '云端项目实时同步'
                : '本地离线审阅模式'}
            </span>
            <span className={styles.badge}>
              待处理 {unresolvedAdvisorCount} 条 · 已解决 {resolvedAdvisorCount} 条
            </span>
            {resolvedCloudProjectId && signedIn !== false && (
              <button
                type="button"
                className={styles.btn}
                data-testid="advisor-comments-refresh-btn"
                disabled={commentBusy !== null}
                onClick={() => void refreshAdvisorComments()}
              >
                {commentBusy === 'loading' ? '正在同步批注…' : '同步云端批注'}
              </button>
            )}
          </div>

          <p className={styles.muted} style={{ margin: 0, fontSize: 11.5 }}>
            支持指导教师、数据审校与撰稿队员按章节留存审阅批注，可一键转化为本章写作修订要求；已关联云端项目时自动同步服务端审阅库，离线环境自动无损暂存至本地工作台。
          </p>

          <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
            <select
              className={styles.select}
              data-testid="advisor-comments-section-filter"
              aria-label="按报告章节筛选审阅意见"
              style={{ flex: 1, minWidth: 150 }}
              value={commentFilterSectionId}
              onChange={e => setCommentFilterSectionId(e.target.value)}
            >
              <option value="__all__">筛选：全部报告章节（{advisorComments.length}）</option>
              <option value="__current__">
                筛选：当前选中章节（{sectionTitle(targetSectionId)}）
              </option>
              {editableSections.map(sec => (
                <option key={sec.id} value={sec.id}>
                  {sec.title}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
              <select
                className={styles.select}
                data-testid="advisor-comment-target-section"
                aria-label="选择审阅意见归属章节"
                style={{ flex: 2, minWidth: 140 }}
                value={commentDraftSectionId}
                onChange={e => setCommentDraftSectionId(e.target.value)}
              >
                {editableSections.map(sec => (
                  <option key={sec.id} value={sec.id}>
                    归属章节：{sec.title}
                  </option>
                ))}
              </select>
              <select
                className={styles.select}
                data-testid="advisor-comment-role-select"
                aria-label="选择审阅人角色"
                style={{ flex: 1, minWidth: 110 }}
                value={commentAuthorRole}
                onChange={e => setCommentAuthorRole(parseAdvisorRole(e.target.value))}
              >
                <option value="advisor">指导教师</option>
                <option value="reviewer">数据审校</option>
                <option value="editor">撰稿建模</option>
                <option value="owner">赛队队长</option>
              </select>
            </div>
            <textarea
              className={styles.textarea}
              data-testid="advisor-comment-body-input"
              aria-label="填写指导教师或队友分章审阅意见"
              value={commentBodyInput}
              onChange={e => setCommentBodyInput(e.target.value)}
              placeholder="填写指导教师或队友审阅意见（如：补充异质性稳健检验标准误说明，并将强因果表述收敛为统计关联）…"
            />
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              data-testid="advisor-comment-submit-btn"
              disabled={!commentBodyInput.trim() || commentBusy === 'submitting'}
              onClick={() => void handleSubmitAdvisorComment()}
            >
              {commentBusy === 'submitting' ? '正在提交审阅意见…' : '提交分章审阅意见'}
            </button>
          </div>

          {commentError && (
            <div className={styles.itemCard} role="alert" data-testid="advisor-comment-error">
              <strong style={{ fontSize: 11.5 }}>审阅权限提示</strong>
              <p style={{ margin: '2px 0 0', fontSize: 11.5 }}>{commentError}</p>
            </div>
          )}

          {filteredAdvisorComments.length === 0 ? (
            <div
              className={styles.itemCard}
              role="note"
              data-testid="advisor-comments-empty"
              style={{ fontSize: 11.5 }}
            >
              <strong>当前筛选范围暂无分章审阅意见</strong>
              <p className={styles.muted} style={{ margin: '2px 0 0' }}>
                指导教师或赛队成员可在上方选择目标章节填写审阅意见，提交后支持一键转化为本章修订要求并追踪解决进度。
              </p>
            </div>
          ) : (
            <ul className={styles.list} data-testid="advisor-comments-list">
              {filteredAdvisorComments.map((item, idx) => {
                const secName = sectionTitle(item.sectionId);
                const roleLabel = ADVISOR_COMMENT_ROLE_LABELS[item.authorRole] ?? '指导教师';
                return (
                  <li
                    key={item.id}
                    className={styles.itemCard}
                    data-testid="advisor-comment-item"
                    style={{ fontSize: 11.5 }}
                  >
                    <div className={styles.heroHead}>
                      <strong>
                        {roleLabel} · {secName}
                      </strong>
                      <span className={styles.badge}>
                        {item.resolved ? '✓ 已解决' : '待修订'} ·{' '}
                        {item.source === 'cloud' ? '云端' : '本地'}
                      </span>
                    </div>
                    <p style={{ margin: '4px 0', fontSize: 12 }}>{item.body}</p>
                    <div className={styles.row} style={{ flexWrap: 'wrap', gap: 4 }}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        data-testid="advisor-comment-to-steering-btn"
                        aria-label={`将第 ${idx + 1} 条审阅意见转为“${secName}”写作修订要求`}
                        onClick={() => handleConvertAdvisorCommentToSteering(item)}
                      >
                        + 一键转为修订要求
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        data-testid="advisor-comment-resolve-btn"
                        disabled={commentBusy === 'resolving'}
                        aria-label={`${item.resolved ? '重新打开' : '标记已解决'}第 ${idx + 1} 条审阅意见（${secName}）`}
                        onClick={() => void handleToggleResolveAdvisorComment(item)}
                      >
                        {item.resolved ? '重新打开' : '标记已解决'}
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        aria-label={`定位至第 ${idx + 1} 条审阅意见所在章节“${secName}”`}
                        onClick={() => {
                          syncTargetSection(item.sectionId);
                          onJumpToSection(item.sectionId);
                        }}
                      >
                        定位章节
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </details>

      {/* 3. 正文划词批注 */}
      <div className={styles.panel}>
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12 }}>正文选区批注（{annotations.length}）</strong>
          <small className={styles.muted}>划词直连</small>
        </div>
        <div className={styles.field}>
          <input
            className={styles.input}
            aria-label="摘录待修改正文片段"
            value={manualQuote}
            onChange={e => setManualQuote(e.target.value)}
            placeholder="摘录待修改片段（或在中间纸面划词自动带入）"
          />
          <textarea
            className={styles.textarea}
            aria-label="章节修改思路"
            value={manualIdea}
            onChange={e => setManualIdea(e.target.value)}
            placeholder="填写修改思路（例如删掉套话并补充统计检验置信边界）"
          />
          <button type="button" className={styles.btn} disabled={!manualIdea.trim()} onClick={submitManualAnnotation}>
            <SteeringStudioGlyph kind="pin" />
            <span>添加批注</span>
          </button>
        </div>

        {annotations.length === 0 ? (
          <div className={styles.itemCard} role="note" style={{ fontSize: 11.5 }}>
            <strong>暂无正文批注</strong>
            <p className={styles.muted} style={{ margin: '2px 0 0' }}>
              可在中间报告纸面划选句子自动带入，或在上方填写摘录片段与修改思路后添加批注。
            </p>
          </div>
        ) : (
          <ul className={styles.list}>
            {annotations.map((ann, idx) => {
              const secName = sectionTitle(ann.sectionId);
              return (
                <li key={ann.id} className={styles.itemCard}>
                  <div className={styles.heroHead}>
                    <strong style={{ fontSize: 11.5 }}>{secName}</strong>
                    <span className={styles.badge}>{ann.status === 'applied' ? '✓ 已改写' : '待精修'}</span>
                  </div>
                  {ann.quote && <p className={styles.hitMark} style={{ margin: 0 }}>“{ann.quote}”</p>}
                  <p style={{ margin: 0, fontSize: 12 }}>{ann.note}</p>
                  <div className={styles.row}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary}`}
                      aria-label={`按第 ${idx + 1} 条批注重写“${secName}”`}
                      onClick={() => onRewriteWithIdea(ann.sectionId, ann.quote, ann.note)}
                    >
                      <SteeringStudioGlyph kind="spark" />
                      <span>按此重写</span>
                    </button>
                    <button
                      type="button"
                      className={styles.btn}
                      aria-label={`定位至第 ${idx + 1} 条批注所在章节“${secName}”`}
                      onClick={() => onJumpToSection(ann.sectionId)}
                    >
                      定位
                    </button>
                    <button
                      type="button"
                      className={styles.btn}
                      aria-label={`${ann.status === 'applied' ? '重新打开' : '标记完成'}第 ${idx + 1} 条批注`}
                      onClick={() => onToggleAnnotationStatus(ann.id)}
                    >
                      {ann.status === 'applied' ? '重开' : '完成'}
                    </button>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnDanger}`}
                      aria-label={`删除第 ${idx + 1} 条正文批注（${secName}）`}
                      onClick={() => onRemoveAnnotation(ann.id)}
                    >
                      删
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={styles.statusBar} role="status" aria-live="polite">{deAiStatus}</div>
    </div>
  );
}
