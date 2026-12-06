'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorContent } from '@/lib/editor-model';
import { parseEditorContent } from '@/lib/editor-model';
import type { MixedMethodsTriangulationResult } from '@/lib/fdr-and-triangulation-weaver';
import type { Questionnaire } from '@/lib/questionnaire';
import type { QuestionnaireCodebook } from '@/lib/questionnaire-codebook';
import type { QuickConjointSimulationSummary } from '@/lib/uplift-qini-and-conjoint-wtp-weaver';
import { auditQuestionnaireRedTeam } from '@/lib/questionnaire-redteam';
import { buildQuickQuestionnaire } from '@/lib/agent/studio-tools';
import { demoRun, NO_SCENARIO } from '@/lib/silicon/run';

import { reviewWjxExport } from '@/lib/questionnaire-platform-export';
import QuestionnairePlatformExport from '@/components/design/QuestionnairePlatformExport';
import {
  SURVEY_17_CATEGORY_TEMPLATES,
  SURVEY_DESIGN_BEST_PRACTICES,
} from '@/data/zhengda-corpus-2015-2027';
import { detectAiFlavor, generateInterviewCorpus } from '@/lib/agent/interview-corpus-deai';
import PersonaAvatar from '@/components/silicon/PersonaAvatar';
import {
  generatePanel,
  PANEL_TEMPLATES,
  synthesizePersonaProfile,
  type Persona,
  type PersonaProfile,
} from '@/lib/silicon/persona';
import styles from './Studio.module.css';

const AtypicaLiveTheater = dynamic(() => import('@/components/silicon/AtypicaLiveTheater'), {
  ssr: false,
});

let cachedQuickCodebookBuilder: ((value: Questionnaire) => QuestionnaireCodebook) | null = null;
type BuildTriangulationFn = typeof import('@/lib/fdr-and-triangulation-weaver')['buildStudyTriangulationMatrix'];
type UpsertTriangulationFn = typeof import('@/lib/fdr-and-triangulation-weaver')['upsertMixedTriangulationAppendix'];
type QuickConjointFromDesignFn = typeof import('@/lib/uplift-qini-and-conjoint-wtp-weaver')['computeQuickConjointWtpFromDesign'];
type MatchBlueprintNodeFn = typeof import('@/lib/report-blueprint')['matchBlueprintNode'];
let cachedBuildTriangulation: BuildTriangulationFn | null = null;
let cachedUpsertTriangulation: UpsertTriangulationFn | null = null;
let cachedQuickConjointFromDesign: QuickConjointFromDesignFn | null = null;
let cachedMatchBlueprintNode: MatchBlueprintNodeFn | null = null;

const CONJOINT_PRICE_SCHEMES: Record<'standard' | 'economy' | 'premium', readonly number[]> = {
  standard: [15, 25, 35, 45],
  economy: [9, 15, 21, 27],
  premium: [29, 49, 69, 89],
};

interface RoundtableTurn {
  code: string;
  alias: string;
  archetype: string;
  reply: string;
  aiFlavorScore: number;
  nextAlias?: string;
  cueReason?: string;
}

type SurveyGlyphKind = 'survey' | 'personas' | 'mic' | 'dice' | 'flame' | 'bolt' | 'folder' | 'book' | 'spark';

function SurveyStudioGlyph({ kind }: { kind: SurveyGlyphKind }) {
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
      {kind === 'survey' && (
        <>
          <rect x="4.2" y="4" width="11.6" height="16" rx="2" fill={tealFill} />
          <path d="m7 8.4 1.3 1.3 2.3-2.3M7.2 12.6h6M7.2 16h4.2" stroke={teal} />
          <circle cx="18.2" cy="16.5" r="1.4" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'personas' && (
        <>
          <circle cx="9.2" cy="8.8" r="2.6" fill={tealFill} />
          <path d="M4.6 18.2a4.6 4.6 0 0 1 9.2 0" />
          <circle cx="16.4" cy="9.6" r="2.1" stroke={teal} />
          <path d="M14.8 18.2a3.8 3.8 0 0 1 5.2-2.8" stroke={teal} />
          <circle cx="16.4" cy="5.4" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'mic' && (
        <>
          <rect x="8.8" y="3.8" width="6.4" height="10.2" rx="3.2" fill={tealFill} />
          <path d="M6.2 11.2a5.8 5.8 0 0 0 11.6 0M12 17v3.2M9 20.2h6" stroke={teal} />
          <circle cx="12" cy="8.2" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'dice' && (
        <>
          <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="3" fill={tealFill} />
          <circle cx="8.8" cy="8.8" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="15.2" cy="8.8" r="1.1" fill={teal} stroke="none" />
          <circle cx="12" cy="12" r="1.25" fill={gold} stroke="none" />
          <circle cx="8.8" cy="15.2" r="1.1" fill={teal} stroke="none" />
          <circle cx="15.2" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
        </>
      )}
      {kind === 'flame' && (
        <>
          <path d="M12.2 3.8c1.2 3 4.8 4.4 4.8 8.8a5 5 0 1 1-10 0c0-2.4 1.3-4.6 3-6.2.3 1.4 1 2.2 2.2 2.4-.5-1.7-.6-3.4 0-5Z" fill={tealFill} />
          <path d="M12 11.4c1.3 1.4 2 2.5 2 3.7a2 2 0 1 1-4 0c0-1.2.7-2.3 2-3.7Z" stroke={teal} />
          <circle cx="12" cy="15.2" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'bolt' && (
        <>
          <path d="M14.4 9.6h5.8L12 20l2.4-10.4Z" fill={tealFill} stroke="none" />
          <path d="M7.4 4.5h9.2l3.6 5.1L12 20 3.8 9.6l3.6-5.1ZM3.8 9.6h16.4" />
          <path d="M7.4 4.5 9.6 9.6 12 20l2.4-10.4 2.2-5.1" stroke={teal} />
          <circle cx="12" cy="12.2" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'folder' && (
        <>
          <path d="M3.5 6.8h4.2v12.7H5.5a2 2 0 0 1-2-2V6.8Z" fill={tealFill} stroke="none" />
          <path d="M3.5 6.5a2 2 0 0 1 2-2h3.8l1.8 2.2h7.4a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5Z" />
          <path d="M7.7 6.8v12.7M11 11.4h5.6" stroke={teal} />
          <circle cx="16.6" cy="15.2" r="1.2" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'book' && (
        <>
          <path d="M12 6.2c2.5-1.5 5.3-1.5 8-.7v12.6c-2.7-.8-5.5-.8-8 .7V6.2Z" fill={tealFill} stroke="none" />
          <path d="M12 6.2c-2.5-1.5-5.3-1.5-8-.7v12.6c2.7-.8 5.5-.8 8 .7 2.5-1.5 5.3-1.5 8-.7V5.5c-2.7-.8-5.5-.8-8 .7Z" />
          <path d="M12 6.2v12.6" stroke={teal} />
          <circle cx="16.2" cy="11.5" r="1.2" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'spark' && (
        <>
          <path d="M12 3.8 14.8 9.2 20.2 12l-5.4 2.8L12 20.2l-2.8-5.4L3.8 12l5.4-2.8L12 3.8Z" fill={tealFill} />
          <path d="M12 6.8v10.4M6.8 12h10.4" stroke={teal} />
          <circle cx="12" cy="12" r="1.3" fill={gold} stroke="none" />
        </>
      )}
    </svg>
  );
}

export default function QuickSurveyStudio({
  content,
  design,
  onUpdateReport,
  onOpenMainTheater,
}: {
  content: EditorContent;
  design: Questionnaire | null;
  onSaveDesign?: (next: Questionnaire) => Promise<void> | void;
  onUpdateReport: (next: EditorContent, message: string, nextDesign?: Questionnaire | null) => void;
  onOpenMainTheater?: (payload: {
    design: Questionnaire;
    templateKey: 'residents' | 'students' | 'seniors';
    seed: number;
    population: string;
  }) => void;
}) {
  const [subMode, setSubMode] = useState<'survey' | 'personas' | 'interview'>('survey');
  const [templateKey, setTemplateKey] = useState<'residents' | 'students' | 'seniors'>('residents');
  const [personaSeed, setPersonaSeed] = useState(2026);
  const [selectedPersonaId, setSelectedPersonaId] = useState<string>('');
  const [roundtableTopic, setRoundtableTopic] = useState('');
  const [roundtableBusy, setRoundtableBusy] = useState(false);
  const [liveRoundtable, setLiveRoundtable] = useState<RoundtableTurn[] | null>(null);
  const [liveTheaterModalOpen, setLiveTheaterModalOpen] = useState(false);
  const [theaterNotice, setTheaterNotice] = useState('');
  const theaterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeLiveTheaterModal = useCallback(() => {
    setLiveTheaterModalOpen(false);
    setTheaterNotice('');
    const prev = theaterTriggerRef.current;
    theaterTriggerRef.current = null;
    if (prev) requestAnimationFrame(() => prev.focus());
  }, []);
  const [title, setTitle] = useState(design?.title || content.title || '专题实证调查问卷');
  const [population, setPopulation] = useState(design?.population || '目标受访青年与常住居民群体');
  const [groupQuestion, setGroupQuestion] = useState('您的主要使用/参与频率属于？');
  const [groupChoicesText, setGroupChoicesText] = useState('每周3次及以上高频, 偶尔参与(月1-3次), 暂未参与(潜在群体)');
  const [dimensionsText, setDimensionsText] = useState('流程便捷度, 服务响应速度, 价格/信息透明度, 场景环境体验, 总体推荐意愿');
  const [includeAttention, setIncludeAttention] = useState(true);
  const [revision, setRevision] = useState(1);
  const [selectedCatId, setSelectedCatId] = useState('');
  const [status, setStatus] = useState('选择研究维度即刻生成定量问卷，或切换上方生成自然口语润色定性深访语料。');

  const activeCategory = useMemo(
    () => SURVEY_17_CATEGORY_TEMPLATES.find(c => c.id === selectedCatId) ?? null,
    [selectedCatId],
  );

  const dims = useMemo(
    () => dimensionsText.split(/[,，、\n]+/u).map(s => s.trim()).filter(Boolean),
    [dimensionsText],
  );
  const groupChoices = useMemo(
    () => groupChoicesText.split(/[,，、\n]+/u).map(s => s.trim()).filter(Boolean),
    [groupChoicesText],
  );

  const applyCategoryTemplate = (catId: string) => {
    setSelectedCatId(catId);
    const tpl = SURVEY_17_CATEGORY_TEMPLATES.find(c => c.id === catId);
    if (!tpl) return;
    setTitle(tpl.title);
    setPopulation(tpl.population);
    setGroupQuestion(tpl.groupQuestion);
    setGroupChoicesText(tpl.groupChoices.join(', '));
    setDimensionsText(tpl.dimensions.join(', '));
    setStatus(`已载入“${tpl.category}”经典模板（共 ${tpl.dimensions.length} 维量表）。`);
  };

  const quickDesign = useMemo(
    () =>
      buildQuickQuestionnaire({
        title,
        objective: `定量测度“${title}”核心影响维度与总体满意度的条件关联强度`,
        population,
        groupQuestion,
        groupChoices,
        dimensions: dims,
        includeAttentionCheck: includeAttention,
        includeReverseItem: dims.length >= 4,
      }),
    [title, population, groupQuestion, groupChoices, dims, includeAttention],
  );

  const interviewCorpus = useMemo(
    () =>
      generateInterviewCorpus({
        topic: title,
        population,
        dimensions: dims,
        groupChoices,
      }),
    [title, population, dims, groupChoices],
  );

  const exportReview = useMemo(() => reviewWjxExport(quickDesign), [quickDesign]);
  const redTeamAudit = useMemo(() => auditQuestionnaireRedTeam(quickDesign), [quickDesign]);
  const [codebookReady, setCodebookReady] = useState(() => cachedQuickCodebookBuilder !== null);
  const [copiedCodebookKind, setCopiedCodebookKind] = useState<'markdown' | 'appendix' | null>(null);
  const [triangulationReady, setTriangulationReady] = useState(() => cachedBuildTriangulation !== null);
  const [copiedTriangulation, setCopiedTriangulation] = useState(false);
  const [conjointReady, setConjointReady] = useState(() => cachedQuickConjointFromDesign !== null);
  const [conjointPriceScheme, setConjointPriceScheme] = useState<'standard' | 'economy' | 'premium'>('standard');
  const [copiedConjoint, setCopiedConjoint] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!cachedQuickCodebookBuilder) {
      import('@/lib/questionnaire-codebook')
        .then(mod => {
          cachedQuickCodebookBuilder = mod.buildQuestionnaireCodebook;
          if (!cancelled) setCodebookReady(true);
        })
        .catch(() => {});
    }
    if (!cachedBuildTriangulation || !cachedUpsertTriangulation) {
      import('@/lib/fdr-and-triangulation-weaver')
        .then(mod => {
          cachedBuildTriangulation = mod.buildStudyTriangulationMatrix;
          cachedUpsertTriangulation = mod.upsertMixedTriangulationAppendix;
          if (!cancelled) setTriangulationReady(true);
        })
        .catch(() => {});
    }
    if (!cachedQuickConjointFromDesign) {
      import('@/lib/uplift-qini-and-conjoint-wtp-weaver')
        .then(mod => {
          cachedQuickConjointFromDesign = mod.computeQuickConjointWtpFromDesign;
          if (!cancelled) setConjointReady(true);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);
  const quickCodebook = useMemo(() => {
    if (!codebookReady || !cachedQuickCodebookBuilder) return null;
    try {
      return cachedQuickCodebookBuilder(quickDesign);
    } catch {
      return null;
    }
  }, [codebookReady, quickDesign]);
  const activeTriangulationDesign = dims.length > 0 ? quickDesign : design ?? quickDesign;
  const triangulationMatrix = useMemo<MixedMethodsTriangulationResult | null>(() => {
    if (!triangulationReady || !cachedBuildTriangulation) return null;
    try {
      return cachedBuildTriangulation(content, activeTriangulationDesign);
    } catch {
      return null;
    }
  }, [triangulationReady, content, activeTriangulationDesign]);
  const copyTriangulationTable = async () => {
    if (!triangulationMatrix) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(triangulationMatrix.markdown);
        setCopiedTriangulation(true);
        setStatus('已复制质性深访三级编码与定量路径 1:1 三角互证三线表。');
      }
    } catch {}
  };
  const syncTriangulationAppendix = async () => {
    try {
      let upsertFn = cachedUpsertTriangulation;
      if (!upsertFn) {
        const mod = await import('@/lib/fdr-and-triangulation-weaver');
        cachedBuildTriangulation = mod.buildStudyTriangulationMatrix;
        cachedUpsertTriangulation = mod.upsertMixedTriangulationAppendix;
        upsertFn = mod.upsertMixedTriangulationAppendix;
      }
      const nextContent = upsertFn(content, activeTriangulationDesign);
      onUpdateReport(nextContent, '已更新附录质性深访三级编码与定量实证路径三角互证对照表。');
      setStatus('已将质性深访三级编码与定量实证路径 1:1 三角互证对照表写入报告独立附录。');
    } catch {}
  };
  const conjointTarget = dims.length >= 2 ? dims : design ?? quickDesign;
  const conjointSimulation = useMemo<QuickConjointSimulationSummary | null>(() => {
    if (!conjointReady || !cachedQuickConjointFromDesign) return null;
    try {
      return cachedQuickConjointFromDesign(conjointTarget, {
        priceLevels: CONJOINT_PRICE_SCHEMES[conjointPriceScheme],
        seed: 20261127 + revision,
        currencyUnit: '元',
      });
    } catch {
      return null;
    }
  }, [conjointReady, conjointTarget, conjointPriceScheme, revision]);
  const copyConjointTable = async () => {
    if (!conjointSimulation) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(conjointSimulation.booktabsMarkdown);
        setCopiedConjoint(true);
        setStatus('已复制设计阶段偏好权重预估（待实测联合选择卡标定）三线表。');
      } else {
        setStatus('当前环境未开启剪贴板权限，请使用一键写入报告按钮保存设计阶段偏好权重预估表。');
      }
    } catch {}
  };
  const syncConjointAppendix = async () => {
    try {
      let sim = conjointSimulation;
      if (!sim) {
        const mod = await import('@/lib/uplift-qini-and-conjoint-wtp-weaver');
        cachedQuickConjointFromDesign = mod.computeQuickConjointWtpFromDesign;
        sim = mod.computeQuickConjointWtpFromDesign(conjointTarget, {
          priceLevels: CONJOINT_PRICE_SCHEMES[conjointPriceScheme],
          seed: 20261127 + revision,
          currencyUnit: '元',
        });
      }
      const appendixId = 'appendix-conjoint-wtp-simulation';
      const appendixTitle = '附录 正交联合分析属性相对重要度与边际支付意愿模拟测算表';
      const appendixBody = `设计阶段偏好权重预估（待实测联合选择卡标定）\n\n${sim.summaryText}\n\n${sim.booktabsMarkdown}\n\n注：本附录表属于设计阶段偏好权重预估（待实测联合选择卡标定），基于问卷维度正交轮廓轮换生成教学预演模拟评分，仅用于方案设计阶段的价格梯度与属性权衡预演，不得替代实测离散选择实验结论。`;
      const exists = content.report.some(sec => sec.id === appendixId);
      const nextReport = exists
        ? content.report.map(sec =>
            sec.id === appendixId
              ? { ...sec, title: appendixTitle, body: appendixBody, source: '问卷工坊 · 设计阶段偏好权重预估' }
              : sec,
          )
        : [
            ...content.report,
            {
              id: appendixId,
              title: appendixTitle,
              body: appendixBody,
              source: '问卷工坊 · 设计阶段偏好权重预估',
            },
          ];
      onUpdateReport(
        { ...content, report: nextReport },
        '已更新附录设计阶段偏好权重预估（待实测联合选择卡标定）模拟测算表。',
      );
      setStatus('已将设计阶段偏好权重预估（待实测联合选择卡标定）三线表写入报告独立附录。');
    } catch {}
  };
  const copyQuickCodebook = async (kind: 'markdown' | 'appendix') => {
    if (!quickCodebook) return;
    const payload =
      kind === 'markdown' ? quickCodebook.markdownBooktabs : quickCodebook.blindSafeAppendixBlock;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload);
        setCopiedCodebookKind(kind);
        setStatus(
          kind === 'markdown'
            ? '已复制 9 列变量编码簿三线表 Markdown。'
            : '已复制第十七届盲审安全编码簿附录块。',
        );
      }
    } catch {}
  };

  const activeTemplate = PANEL_TEMPLATES[templateKey] ?? PANEL_TEMPLATES.residents;
  const siliconPersonas = useMemo<Array<{ persona: Persona; profile: PersonaProfile }>>(() => {
    const list = generatePanel({
      attributes: activeTemplate.attributes,
      size: 6,
      allocation: 'quota',
      seed: personaSeed,
      background: population,
    });
    return list.map(persona => ({
      persona,
      profile: synthesizePersonaProfile(persona, activeTemplate.attributes, title),
    }));
  }, [activeTemplate, personaSeed, population, title]);

  const activePersonaEntry =
    siliconPersonas.find(item => item.persona.id === selectedPersonaId) ?? siliconPersonas[0] ?? null;

  const fallbackRoundtable = useMemo<RoundtableTurn[]>(() => {
    const cast = siliconPersonas.slice(0, 4);
    return cast.map((entry, idx) => {
      const next = cast[idx + 1];
      const dim = dims[idx % Math.max(1, dims.length)] || '核心体验';
      const reply =
        idx === 0
          ? `拿《${title}》来说，我填问卷最烦一上来全是“非常满意到非常不满意”的套话；你要问“${dim}”，不如直接拆出最近一次实际掏钱时到底嫌弃哪块。${entry.profile.catchphrase}`
          : `我赞同前面 ${cast[0].profile.alias.split(' · ').pop()} 说的！不过按我（${entry.profile.archetype}）的日常习惯，光看“${dim}”还不够，像我平常更在乎现场排队值不值得折腾。`;
      return {
        code: entry.persona.code,
        alias: entry.profile.alias,
        archetype: entry.profile.archetype,
        reply,
        aiFlavorScore: detectAiFlavor(reply).score,
        nextAlias: next?.profile.alias,
        cueReason: next
          ? `接力邀请“${next.profile.archetype}”从对照组角度补充遗漏构念`
          : undefined,
      };
    });
  }, [siliconPersonas, dims, title]);

  const roundtableTurns = liveRoundtable ?? fallbackRoundtable;

  const runLiveRoundtable = async () => {
    setRoundtableBusy(true);
    setStatus('正在组织 4 位模拟受访者开展实时焦点小组圆桌讨论…');
    const cast = siliconPersonas.slice(0, 4);
    const promptIssue =
      roundtableTopic.trim()
      || `围绕《${title}》量表维度（${dims.slice(0, 4).join('、')}）讨论真实顾虑与问卷设计盲区`;
    const castBrief = cast
      .map(
        (c, i) =>
          `${i + 1}. ${c.profile.alias} (${c.persona.code}, ${c.profile.archetype}, 语调:${c.profile.toneRule})`,
      )
      .join('\n');

    try {
      const res = await fetch('/api/agent/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          step: 1,
          noTools: true,
          context: { topic: title, stage: 'silicon-focus-group' },
          message: [
            `请模拟以下 4 位“硅基焦点小组受访者”围绕议题“${promptIssue}”进行 4 轮口语化互评讨论。`,
            `人物列表：\n${castBrief}`,
            '严格要求：',
            '1) 仅输出纯 JSON 数组，4 个对象，每项字段为 {"code":"S-001","reply":"真实口语回应，70-120字，必须点名回应前一位的某个具体观点","nextReason":"为什么要交给下一位接麦，18字内"}；',
            '2) 严禁使用“综上所述/值得注意的是/赋能/抓手”等 AI 套话，要像真人微信语音聊生活细节。',
          ].join('\n'),
        }),
        signal: AbortSignal.timeout(35_000),
      });
      const json = (await res.json()) as { ok?: boolean; reply?: string; error?: string };
      const raw = json.reply ?? '';
      const arrMatch = /\[[\s\S]*\]/u.exec(raw);
      if (res.ok && json.ok && arrMatch) {
        const parsed = JSON.parse(arrMatch[0]) as Array<{ code?: string; reply?: string; nextReason?: string }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const formatted: RoundtableTurn[] = parsed.slice(0, 4).map((item, idx) => {
            const match = cast[idx];
            const replyText = String(item.reply ?? '').trim() || fallbackRoundtable[idx]?.reply || '';
            const next = cast[idx + 1];
            return {
              code: match?.persona.code ?? item.code ?? `S-00${idx + 1}`,
              alias: match?.profile.alias ?? `受访者 ${idx + 1}`,
              archetype: match?.profile.archetype ?? '硅基样本',
              reply: replyText,
              aiFlavorScore: detectAiFlavor(replyText).score,
              nextAlias: next?.profile.alias,
              cueReason: next ? String(item.nextReason ?? '').trim() || '不同分层群体接力互评' : undefined,
            };
          });
          setLiveRoundtable(formatted);
          setStatus('✓ 已完成 4 人模拟焦点小组实时互评，并同步核验口语自然度。');
          return;
        }
      }
      setLiveRoundtable(fallbackRoundtable);
      setStatus(`云端推演暂未返回完整结果（${json.error ?? '已启用内置推演'}），已切换内置圆桌预演。`);
    } catch (err) {
      setLiveRoundtable(fallbackRoundtable);
      setStatus(`已切换内置圆桌预演（${err instanceof Error ? err.message : '网络回退'}）。`);
    } finally {
      setRoundtableBusy(false);
    }
  };

  const resolveBlueprintMatcher = async (): Promise<MatchBlueprintNodeFn | null> => {
    if (cachedMatchBlueprintNode) return cachedMatchBlueprintNode;
    try {
      const mod = await import('@/lib/report-blueprint');
      cachedMatchBlueprintNode = mod.matchBlueprintNode;
      return mod.matchBlueprintNode;
    } catch {
      return null;
    }
  };

  const applyAndSyncSurvey = async () => {
    const summaryText = [
      `问卷设计方案已确认（共 ${quickDesign.questions.length} 题），围绕“${title}”对${population}开展调研。`,
      `量表结构涵盖${quickDesign.questions[0]?.id === 'quick-screen' ? ' 1 道前置经历甄别路由题、' : ''} 1 道分组控制题（${groupChoicesText}）、${dims.length} 个 5 级李克特维度${includeAttention ? '及 1 道注意力质控题' : ''}。`,
    ].join('');

    const hasExactSection = content.report.some(sec => sec.id === 'design.questionnaire');
    const matcher = hasExactSection ? null : await resolveBlueprintMatcher();
    const isTargetSection = (sec: EditorContent['report'][number]) => {
      if (hasExactSection) return sec.id === 'design.questionnaire';
      const nodeId = matcher?.(sec.title)?.id;
      return nodeId === 'design.questionnaire' || nodeId === 'design.content';
    };

    const nextReport = content.report.map(sec =>
      isTargetSection(sec)
        ? { ...sec, body: sec.body.trim() ? `${sec.body.trim()}\n\n${summaryText}` : summaryText }
        : sec,
    );
    const updated = parseEditorContent({ ...content, report: nextReport });
    onUpdateReport(updated, `极简问卷工坊已生成 ${quickDesign.questions.length} 道标准题目并写入“调查设计 · 问卷星题纲”。`, quickDesign);
    setRevision(r => r + 1);
    setStatus(`✓ 已同步 ${quickDesign.questions.length} 题问卷结构至工作台与报告设计节。`);
  };

  const injectInterviewAppendix = () => {
    const hasAppendix4 = content.report.some(s => s.id === 's-appendix-4' || /附录四.*深访/u.test(s.title));
    const nextReport = hasAppendix4
      ? content.report.map(s =>
          s.id === 's-appendix-4' || /附录四.*深访/u.test(s.title)
            ? { ...s, body: interviewCorpus.appendixBody }
            : s,
        )
      : [
          ...content.report,
          {
            id: 's-appendix-4',
            title: '附录四 定性深访与焦点小组语料实录及三级编码',
            body: interviewCorpus.appendixBody,
            source: '教学模拟访谈语料 · 自然口语化表达',
          },
        ];
    const updated = parseEditorContent({ ...content, report: nextReport });
    onUpdateReport(updated, '已将半结构化深访提纲、4 位自然口语润色受访者原声语料与三级编码表写入“附录四”。');
    setStatus('✓ 已写入报告附录四“定性深访与焦点小组语料实录及三级编码”。');
  };

  const downloadInterviewMd = () => {
    const url = URL.createObjectURL(new Blob([interviewCorpus.markdown], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${interviewCorpus.topic || '研究专题'}-深访语料与编码.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('✓ 已导出定性深访提纲与实录文稿档案。');
  };

  return (
    <div className={styles.studio}>
      <div className={styles.studioHeader}>
        <h4>
          {subMode === 'survey'
            ? '极简问卷快搭'
            : subMode === 'personas'
              ? '模拟受访角色与焦点圆桌'
              : '定性深访语料（自然口语润色）'}
        </h4>
        <div className={styles.row} style={{ gap: 6 }}>
          {subMode === 'survey' && (
            <span className={styles.badge} aria-label="问卷源头防偏状态">
              {redTeamAudit.summary.blockers > 0
                ? `防偏阻断 ${redTeamAudit.summary.blockers} 项`
                : redTeamAudit.summary.warnings > 0
                  ? `防偏预警 ${redTeamAudit.summary.warnings} 项`
                  : `源头防偏 ${redTeamAudit.summary.passedRules}/${redTeamAudit.summary.totalRules} 通过`}
            </span>
          )}
          <span className={styles.monoTag}>
            {subMode === 'survey'
              ? `${quickDesign.questions.length} 题量表`
              : subMode === 'personas'
                ? `${siliconPersonas.length} 位人设`
                : `${interviewCorpus.transcripts.length} 位受访者`}
          </span>
        </div>
      </div>

      <div className={styles.segBar} role="tablist" aria-label="问卷与深访语料模式切换">
        <button
          type="button"
          className={`${styles.segBtn} ${subMode === 'survey' ? styles.segBtnActive : ''}`}
          aria-pressed={subMode === 'survey'}
          onClick={() => setSubMode('survey')}
        >
          <SurveyStudioGlyph kind="survey" />
          <span>问卷快搭</span>
        </button>
        <button
          type="button"
          className={`${styles.segBtn} ${subMode === 'personas' ? styles.segBtnActive : ''}`}
          aria-pressed={subMode === 'personas'}
          onClick={() => setSubMode('personas')}
        >
          <SurveyStudioGlyph kind="personas" />
          <span>人设与圆桌</span>
        </button>
        <button
          type="button"
          className={`${styles.segBtn} ${subMode === 'interview' ? styles.segBtnActive : ''}`}
          aria-pressed={subMode === 'interview'}
          onClick={() => setSubMode('interview')}
        >
          <SurveyStudioGlyph kind="mic" />
          <span>深访语料库</span>
        </button>
      </div>

      {subMode === 'personas' ? (
        <>
          <div className={styles.panel}>
            <div className={styles.row} style={{ justifyContent: 'space-between' }}>
              <select
                className={styles.select}
                style={{ flex: '1 1 130px' }}
                aria-label="选择受访画像人群模板"
                value={templateKey}
                onChange={e => {
                  setTemplateKey(e.target.value as 'residents' | 'students' | 'seniors');
                  setLiveRoundtable(null);
                }}
              >
                <option value="residents">城市居民样本</option>
                <option value="students">在校大学生样本</option>
                <option value="seniors">银发人群样本</option>
              </select>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setPersonaSeed(Math.floor(Math.random() * 90000) + 1000);
                  setLiveRoundtable(null);
                }}
              >
                <SurveyStudioGlyph kind="dice" />
                <span>换一批人设</span>
              </button>
            </div>

            <div className={styles.personaGrid} role="listbox" aria-label="模拟受访画像名册">
              {siliconPersonas.map(({ persona, profile }) => (
                <button
                  key={persona.id}
                  type="button"
                  role="option"
                  aria-selected={activePersonaEntry?.persona.id === persona.id}
                  className={styles.personaCardBtn}
                  onClick={() => setSelectedPersonaId(persona.id)}
                >
                  <PersonaAvatar appearance={persona.appearance} size={36} />
                  <div className={styles.personaCardMeta}>
                    <strong>{profile.alias}</strong>
                    <small>{persona.code} · {profile.tags.slice(0, 2).join(' · ')}</small>
                  </div>
                </button>
              ))}
            </div>

            {activePersonaEntry && (
              <div className={styles.personaDossierCard} aria-label="选中受访画像档案">
                <div className={styles.heroHead}>
                  <div className={styles.row}>
                    <PersonaAvatar appearance={activePersonaEntry.persona.appearance} size={40} />
                    <div>
                      <strong style={{ fontSize: 12.5 }}>{activePersonaEntry.profile.alias}</strong>
                      <div className={styles.muted}>{activePersonaEntry.profile.provenance}</div>
                    </div>
                  </div>
                  <span className={styles.monoTag}>{activePersonaEntry.persona.code}</span>
                </div>
                <div className={styles.row} style={{ gap: 4 }}>
                  {activePersonaEntry.profile.tags.map(t => (
                    <span key={t} className={styles.badge}>{t}</span>
                  ))}
                </div>
                <blockquote className={styles.personaQuoteBox}>
                  “{activePersonaEntry.profile.catchphrase}”
                </blockquote>
                <div style={{ whiteSpace: 'pre-wrap' }}>{activePersonaEntry.profile.monologue}</div>
                <div className={styles.muted}>语调特点 · {activePersonaEntry.profile.toneRule}</div>
              </div>
            )}
          </div>

          <div className={styles.panel}>
            <div className={styles.heroHead}>
              <strong style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <SurveyStudioGlyph kind="flame" />
                <span>焦点小组圆桌讨论（4 人互评）</span>
              </strong>
              <span className={styles.monoTag}>{liveRoundtable ? '实时推演' : '示例预演'}</span>
            </div>
            <input
              className={styles.input}
              aria-label="焦点小组圆桌讨论议题"
              value={roundtableTopic}
              onChange={e => setRoundtableTopic(e.target.value)}
              placeholder={`围绕《${title}》量表盲区与消费痛点展开讨论`}
            />
            <div className={styles.row}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ flex: 1 }}
                disabled={roundtableBusy}
                onClick={() => void runLiveRoundtable()}
              >
                {roundtableBusy ? '4 位受访者正在互评讨论…' : '启动实时圆桌互评'}
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={e => {
                  if (onOpenMainTheater) {
                    onOpenMainTheater({
                      design: design ?? quickDesign,
                      templateKey,
                      seed: personaSeed,
                      population,
                    });
                    setStatus('✓ 已同步受访画像与问卷至中央预测试演播室。');
                  } else {
                    theaterTriggerRef.current = e.currentTarget;
                    setLiveTheaterModalOpen(true);
                  }
                }}
              >
                <SurveyStudioGlyph kind="bolt" />
                <span>全流程预测试演播室</span>
              </button>
              <a className={styles.btn} href="/agent#silicon">
                空间舞台 ↗
              </a>
            </div>

            <ul className={styles.list}>
              {roundtableTurns.map(turn => {
                const speaker = siliconPersonas.find(s => s.persona.code === turn.code)?.persona;
                return (
                  <li key={turn.code} className={styles.itemCard}>
                    <div className={styles.heroHead}>
                      <div className={styles.row}>
                        {speaker && <PersonaAvatar appearance={speaker.appearance} size={26} />}
                        <strong style={{ fontSize: 11.5 }}>{turn.alias}</strong>
                        <span className={styles.monoTag}>{turn.archetype}</span>
                      </div>
                      <span className={styles.badge}>套话度 {turn.aiFlavorScore}/100</span>
                    </div>
                    <p style={{ margin: '2px 0', fontSize: 12, lineHeight: 1.55 }}>{turn.reply}</p>
                    {turn.nextAlias && turn.cueReason && (
                      <details className={styles.turnCuePill}>
                        <summary>@ {turn.nextAlias} · 接麦原因 ▾</summary>
                        <p>{turn.cueReason}</p>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      ) : subMode === 'survey' ? (
        <>
          <div className={styles.panel}>
            <label className={styles.field}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <SurveyStudioGlyph kind="folder" />
                <span>套用 17 类国奖经典问卷模板</span>
              </span>
              <select className={styles.select} aria-label="套用 17 类国奖经典问卷模板" value={selectedCatId} onChange={e => applyCategoryTemplate(e.target.value)}>
                <option value="">选择场景一键填充（共 {SURVEY_17_CATEGORY_TEMPLATES.length} 类）</option>
                {SURVEY_17_CATEGORY_TEMPLATES.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.category}
                  </option>
                ))}
              </select>
            </label>
            {activeCategory && (
              <div className={styles.itemCard} style={{ fontSize: 11.5 }}>
                <div><b>参照范本</b> · {activeCategory.referenceSampleName}</div>
                <div><b>设计提醒</b> · {activeCategory.designPitfall}</div>
              </div>
            )}

            <label className={styles.field}>
              <span>1. 问卷标题与调查对象</span>
              <input className={styles.input} aria-label="问卷标题" value={title} onChange={e => setTitle(e.target.value)} />
              <input className={styles.input} aria-label="调查对象与抽样总体描述" value={population} onChange={e => setPopulation(e.target.value)} placeholder="抽样总体描述" />
            </label>

            <label className={styles.field}>
              <span>2. 分组对照题（用于交叉表与异质性分析）</span>
              <input className={styles.input} aria-label="分组对照题干" value={groupQuestion} onChange={e => setGroupQuestion(e.target.value)} />
              <input className={styles.input} aria-label="分组对照题选项" value={groupChoicesText} onChange={e => setGroupChoicesText(e.target.value)} placeholder="逗号分隔组别选项" />
            </label>

            <label className={styles.field}>
              <span>3. 核心 5 级李克特量表维度</span>
              <textarea className={styles.textarea} aria-label="核心五级量表维度" value={dimensionsText} onChange={e => setDimensionsText(e.target.value)} />
            </label>

            <label className={styles.row} style={{ cursor: 'pointer', fontSize: 11.5 }}>
              <input type="checkbox" checked={includeAttention} onChange={e => setIncludeAttention(e.target.checked)} />
              自动附加注意力甄别题（拦截机械作答废卷）
            </label>

            <div className={styles.row}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} style={{ flex: 1 }} onClick={() => void applyAndSyncSurvey()}>
                <SurveyStudioGlyph kind="spark" />
                <span>一键生成问卷并同步至报告</span>
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={e => {
                  if (onOpenMainTheater) {
                    onOpenMainTheater({
                      design: quickDesign,
                      templateKey,
                      seed: personaSeed,
                      population,
                    });
                    setStatus('✓ 已在内置预测试流程中调出模拟样本演练。');
                  } else {
                    theaterTriggerRef.current = e.currentTarget;
                    setLiveTheaterModalOpen(true);
                  }
                }}
              >
                模拟预测试演练
              </button>
            </div>
          </div>

          <div className={styles.panel}>
            <div className={styles.heroHead}>
              <strong style={{ fontSize: 12 }}>问卷星 / 平台导出</strong>
              <span className={styles.monoTag}>{exportReview.questions.length}/{quickDesign.questions.length} 题就绪</span>
            </div>
            <QuestionnairePlatformExport design={quickDesign} revision={revision} blocked={false} />
            <details>
              <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>预览题纲明细（{quickDesign.questions.length} 题）</summary>
              <ul className={styles.list} style={{ marginTop: 8 }}>
                {quickDesign.questions.map(q => (
                  <li key={q.id} className={styles.itemCard}>
                    <div className={styles.heroHead}>
                      <strong style={{ fontSize: 11 }}>{q.variable} · {q.construct || q.type}</strong>
                      <span className={styles.badge}>{q.type === 'likert' ? '5级量表' : '单选'}</span>
                    </div>
                    <p style={{ margin: 0, fontSize: 11.5 }}>{q.text}</p>
                  </li>
                ))}
              </ul>
            </details>
          </div>

          <details
            className={styles.panel}
            aria-label="国奖问卷 12 维源头防偏实时诊断"
            open={redTeamAudit.summary.blockers > 0}
          >
            <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
              国奖问卷 12 维源头防偏实时诊断 · {redTeamAudit.summary.blockers} 项阻断 · {redTeamAudit.summary.warnings} 项预警（{redTeamAudit.summary.passedRules}/{redTeamAudit.summary.totalRules} 维通过）
            </summary>
            {redTeamAudit.findings.length === 0 ? (
              <p className={styles.muted} style={{ marginTop: 8 }}>
                当前题纲已通过全部 12 维国奖源头防偏核查，正式发放前建议结合模拟预测试进一步走查语感。
              </p>
            ) : (
              <ul className={styles.list} style={{ marginTop: 8 }}>
                {redTeamAudit.findings.map(item => (
                  <li key={item.id} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                    <div className={styles.heroHead}>
                      <strong>
                        {item.level === 'blocker' ? '红线阻断' : '防偏预警'} · {item.title}
                      </strong>
                      <span className={styles.monoTag}>
                        {item.questionNumber === null
                          ? '卷首与结构'
                          : `第 ${item.questionNumber} 题 ${item.variable || ''}`}
                      </span>
                    </div>
                    <p style={{ margin: '2px 0' }}>{item.message}</p>
                    <p className={styles.muted} style={{ margin: 0 }}>
                      修订建议：{item.suggestion}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </details>

          <details
            className={styles.panel}
            aria-label="调查问卷变量编码簿与构念操作化对照表"
            data-testid="questionnaire-codebook-preview"
          >
            <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
              调查问卷变量编码簿与构念操作化对照表 ·{' '}
              {quickCodebook
                ? `${quickCodebook.summary.totalQuestions} 题 · ${quickCodebook.summary.constructCount} 个构念 · ${quickCodebook.summary.reverseCount} 道反向题`
                : '正在载入变量编码簿…'}
            </summary>
            <p className={styles.muted} style={{ marginTop: 6 }}>
              自动推导 9 列第十七届独立附录编码簿（-99 跳题或系统缺失、-98 拒答或不确定缺失，反向题按 6 - x 重编码，同步核验潜变量 CFA 自由度）。
            </p>
            {quickCodebook && (
              <>
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => copyQuickCodebook('markdown')}
                  >
                    {copiedCodebookKind === 'markdown'
                      ? '已复制三线表 Markdown'
                      : '复制三线表 Markdown'}
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => copyQuickCodebook('appendix')}
                  >
                    {copiedCodebookKind === 'appendix'
                      ? '已复制盲审安全附录块'
                      : '复制盲审安全附录块'}
                  </button>
                </div>
                {quickCodebook.constructs.length > 0 && (
                  <p className={styles.muted}>
                    潜变量 CFA 核查：
                    {quickCodebook.constructs
                      .map(c => `${c.construct}（${c.cfaReadinessLabel}）`)
                      .join('；')}
                  </p>
                )}
                <div
                  style={{ overflowX: 'auto' }}
                  tabIndex={0}
                  aria-label="问卷深访变量编码簿 9 列对照表，可横向滚动"
                >
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                    <thead>
                      <tr>
                        {quickCodebook.headers.map(h => (
                          <th
                            key={h}
                            scope="col"
                            style={{ textAlign: 'left', padding: '5px 6px', whiteSpace: 'nowrap' }}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {quickCodebook.rows.map((row, rIdx) => (
                        <tr key={quickCodebook.entries[rIdx]?.questionId ?? rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} style={{ padding: '5px 6px', verticalAlign: 'top' }}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className={styles.muted}>{quickCodebook.note}</p>
              </>
            )}
          </details>

          <details className={styles.panel}>
            <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
                <SurveyStudioGlyph kind="book" />
                <span>问卷与质控 4 条国奖红线</span>
              </span>
            </summary>
            <ul className={styles.list} style={{ marginTop: 8 }}>
              {SURVEY_DESIGN_BEST_PRACTICES.map(bp => (
                <li key={bp.title} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                  <strong>{bp.title}</strong>
                  <p className={styles.muted}>{bp.detail}</p>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <>
          <div className={styles.panel}>
            <div className={styles.heroHead}>
              <strong style={{ fontSize: 12 }}>自然口语访谈语料库</strong>
              <span className={styles.badge}>学术文风与口语润色</span>
            </div>
            <p className={styles.muted}>{interviewCorpus.disclaimer}</p>
            <div className={styles.row}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={injectInterviewAppendix}>
                <SurveyStudioGlyph kind="spark" />
                <span>一键写入报告附录四</span>
              </button>
              <button type="button" className={styles.btn} onClick={downloadInterviewMd}>
                ↓ 导出深访实录
              </button>
            </div>
          </div>

          <div className={styles.panel}>
            <div className={styles.heroHead}>
              <strong style={{ fontSize: 12 }}>五阶段半结构化深访提纲</strong>
              <span className={styles.monoTag}>{interviewCorpus.guide.length} 问</span>
            </div>
            <ul className={styles.list}>
              {interviewCorpus.guide.map(g => (
                <li key={g.id} className={styles.itemCard}>
                  <div className={styles.heroHead}>
                    <strong style={{ fontSize: 11.5 }}>{g.id} · {g.stage}</strong>
                  </div>
                  <p style={{ margin: 0, fontSize: 12 }}>{g.prompt}</p>
                  <p className={styles.muted}>{g.followUp}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className={styles.panel}>
            <div className={styles.heroHead}>
              <strong style={{ fontSize: 12 }}>受访者原声语料（自然口语润色）</strong>
              <span className={styles.monoTag}>4 人格对照</span>
            </div>
            <ul className={styles.list}>
              {interviewCorpus.transcripts.map(t => (
                <li key={t.id} className={styles.itemCard}>
                  <div className={styles.heroHead}>
                    <strong style={{ fontSize: 11.5 }}>{t.respondentCode}</strong>
                    <span className={styles.badge}>套话度 {t.aiFlavorScore}/100</span>
                  </div>
                  <p className={styles.muted}>{t.personaName} · {t.contextNote}</p>
                  <p style={{ margin: '2px 0', fontSize: 12, lineHeight: 1.55 }}>“{t.excerpt}”</p>
                </li>
              ))}
            </ul>
          </div>

          <details className={styles.panel} open>
            <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
              扎根理论三级编码与量表维度映射（{interviewCorpus.codingMatrix.length} 组）
            </summary>
            <ul className={styles.list} style={{ marginTop: 8 }}>
              {interviewCorpus.codingMatrix.map(row => (
                <li key={row.openCode} className={styles.itemCard} style={{ fontSize: 11.5 }}>
                  <strong>{row.openCode}</strong>
                  <div className={styles.muted}>原声摘录 · {row.rawAnchor}</div>
                  <div>主轴范畴“{row.axialCategory}”聚拢至核心范畴“{row.selectiveTheme}”</div>
                  <span className={styles.monoTag}>对应维度 · {row.mappedDimension}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}

      <details
        className={styles.panel}
        data-testid="mixed-triangulation-strip"
        aria-label="前哨深访三级编码与正式量表定量路径三角互证"
      >
        <summary>
          前哨深访主轴范畴与正式量表定量路径 1:1 三角互证（
          {triangulationMatrix
            ? `对位 ${triangulationMatrix.linkCount} 组 · 互证完整率 ${(triangulationMatrix.concordanceRate * 100).toFixed(0)}% · Cohen's κ = ${triangulationMatrix.cohensKappa.toFixed(2)} · ${triangulationMatrix.triangulationPassed ? '收敛达标' : '待补互证'}`
            : '正在按需加载混合方法三角互证矩阵'}
          ）
        </summary>
        {!triangulationMatrix ? (
          <p className={styles.muted}>
            正在按需加载质性三级扎根编码与正式量表构念及定量显著路径的 1:1 三角互证核验引擎。
          </p>
        ) : (
          <>
            <div className={styles.heroHead}>
              <span className={styles.badge}>
                Cohen&apos;s κ = {triangulationMatrix.cohensKappa.toFixed(3)}（
                {triangulationMatrix.kappaPassed ? '双人背靠背高信度' : '一致性待复核'}）
              </span>
              <span className={styles.badge}>
                强收敛互证 {triangulationMatrix.strongConvergenceCount}/{triangulationMatrix.linkCount} · 边界互补修正{' '}
                {triangulationMatrix.boundaryComplementaryCount}/{triangulationMatrix.linkCount}
              </span>
              <span className={styles.monoTag}>
                理论饱和预留 {triangulationMatrix.saturationHoldoutCount} 份 · 新范畴 {triangulationMatrix.saturationNewCodes}
              </span>
            </div>
            <p className={styles.muted}>
              统领核心范畴：{triangulationMatrix.selectiveCoreTheme}
            </p>
            <ul className={styles.list}>
              {triangulationMatrix.evaluatedLinks.map(lk => (
                <li key={lk.axialCode} className={styles.itemCard}>
                  <div className={styles.heroHead}>
                    <strong>
                      {lk.axialCode} · {lk.axialCategory} ↔ {lk.constructName}
                    </strong>
                    <span className={styles.badge}>{lk.concordanceLabel}</span>
                  </div>
                  <p className={styles.muted}>
                    定量路径：{lk.quantPathLabel}（效应量 = {lk.quantEffect.toFixed(3)}，{lk.qFormattedBh}）
                  </p>
                  <p className={styles.muted}>对策转化靶点：{lk.governanceTarget}</p>
                </li>
              ))}
            </ul>
            <div className={styles.row}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={syncTriangulationAppendix}
              >
                <SurveyStudioGlyph kind="spark" />
                <span>一键写入报告三角互证附录</span>
              </button>
              <button type="button" className={styles.btn} onClick={copyTriangulationTable}>
                {copiedTriangulation ? '已复制三角互证三线表' : '复制三角互证三线表'}
              </button>
            </div>
          </>
        )}
      </details>

      <details
        className={styles.panel}
        data-testid="conjoint-wtp-simulator-strip"
        aria-label="设计阶段偏好权重预估（待实测联合选择卡标定）"
      >
        <summary>
          正交联合分析属性重要度与边际支付意愿模拟 · 设计阶段偏好权重预估（待实测联合选择卡标定）（
          {conjointSimulation
            ? `RI 闭合 ${conjointSimulation.attributes.reduce((acc, a) => acc + a.relativeImportancePct, 0).toFixed(1)}% · 优选份额 ${conjointSimulation.marketShares.improved.toFixed(1)}%（较基准 ${conjointSimulation.marketShares.netGainPct >= 0 ? '+' : ''}${conjointSimulation.marketShares.netGainPct.toFixed(1)}%）`
            : '正在按需加载联合分析模拟引擎'}
          ）
        </summary>
        {!conjointSimulation ? (
          <p className={styles.muted}>
            正在按需加载设计阶段偏好权重预估（待实测联合选择卡标定）与正交联合分析模拟引擎。
          </p>
        ) : (
          <>
            <p className={styles.muted}>
              <strong>设计阶段偏好权重预估（待实测联合选择卡标定）</strong>
              ：当前结果为方案设计阶段的先验预演参考，并非实测联合选择实验输出，正式支付意愿须以真实受访者选择卡数据重新估计。
            </p>
            <div className={styles.heroHead}>
              <span className={styles.badge}>
                相对重要度闭合{' '}
                {conjointSimulation.attributes.reduce((acc, a) => acc + a.relativeImportancePct, 0).toFixed(1)}%
              </span>
              <span className={styles.badge}>
                {conjointSimulation.priceSlopeValid
                  ? `价格斜率 β̂_price = ${conjointSimulation.priceSlope.toFixed(4)}（需求斜率核验正常）`
                  : '价格斜率异常熔断保护'}
              </span>
              <span className={styles.monoTag}>
                多项 Logit 份额：基准 {conjointSimulation.marketShares.baseline.toFixed(1)}% → 折中{' '}
                {conjointSimulation.marketShares.balanced.toFixed(1)}% → 优选{' '}
                {conjointSimulation.marketShares.improved.toFixed(1)}%
              </span>
            </div>
            <p className={styles.muted}>{conjointSimulation.summaryText}</p>
            <label className={styles.field}>
              <span>套餐价格梯度档位（教学预演模拟）</span>
              <select
                className={styles.select}
                aria-label="套餐价格梯度档位"
                value={conjointPriceScheme}
                onChange={e => {
                  setConjointPriceScheme(e.target.value as 'standard' | 'economy' | 'premium');
                  setCopiedConjoint(false);
                }}
              >
                <option value="standard">标准梯度档（15 / 25 / 35 / 45 元）</option>
                <option value="economy">普惠亲民档（9 / 15 / 21 / 27 元）</option>
                <option value="premium">品质升级档（29 / 49 / 69 / 89 元）</option>
              </select>
            </label>
            <ul className={styles.list}>
              {conjointSimulation.attributes.map(attr => {
                const topUpgrade = attr.isPrice
                  ? null
                  : conjointSimulation.wtpRows
                      .filter(r => r.attributeName === attr.attributeName && !r.isReference && r.wtp !== null)
                      .sort((x, y) => (y.wtp ?? 0) - (x.wtp ?? 0))[0] ?? null;
                return (
                  <li key={attr.attributeName} className={styles.itemCard}>
                    <div className={styles.heroHead}>
                      <strong>
                        {attr.attributeName}（{attr.isPrice ? '连续价格项' : `${attr.levelCount} 档正交水平`}）
                      </strong>
                      <span className={styles.badge}>RI = {attr.relativeImportancePct.toFixed(1)}%</span>
                    </div>
                    <p className={styles.muted}>
                      最优水平：{attr.bestLevel} ↔ 基准水平：{attr.worstLevel}（效用极差 = {attr.utilityRange.toFixed(3)}）
                    </p>
                    {!attr.isPrice && (
                      <p className={styles.muted}>
                        最高升级边际支付意愿：
                        {!conjointSimulation.priceSlopeValid
                          ? '斜率异常熔断不予换算'
                          : topUpgrade && topUpgrade.wtp !== null
                            ? `${topUpgrade.levelLabel} WTP = ${topUpgrade.wtp.toFixed(2)} 元，95% CI (${(topUpgrade.ciLowerWtp ?? 0).toFixed(2)}, ${(topUpgrade.ciUpperWtp ?? 0).toFixed(2)})`
                            : '0.00 元'}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className={styles.row}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={syncConjointAppendix}
              >
                <SurveyStudioGlyph kind="spark" />
                <span>一键写入报告联合分析附录</span>
              </button>
              <button type="button" className={styles.btn} onClick={copyConjointTable}>
                {copiedConjoint ? '已复制联合分析三线表' : '复制联合分析三线表'}
              </button>
            </div>
          </>
        )}
      </details>

      <div className={styles.statusBar} role="status" aria-live="polite">{status}</div>

      {liveTheaterModalOpen && (
        <QuickSurveyTheaterModal
          design={design ?? quickDesign}
          attributes={activeTemplate.attributes}
          seed={personaSeed}
          population={population}
          importNotice={theaterNotice}
          onDismissNotice={() => setTheaterNotice('')}
          onClose={closeLiveTheaterModal}
          onImportFindings={async summaryLines => {
            const matcher = await resolveBlueprintMatcher();
            const findTargetIndex = (): number => {
              const exactIdx = content.report.findIndex(sec => sec.id === 'design.questionnaire');
              if (exactIdx >= 0) return exactIdx;
              const designContentIdx = content.report.findIndex(sec => {
                if (sec.id === 'design.content' || sec.id === 'bp-design.content' || sec.id === 's-design-content') {
                  return true;
                }
                const nodeId = matcher?.(sec.title)?.id;
                return nodeId === 'design.questionnaire' || nodeId === 'design.content';
              });
              if (designContentIdx >= 0) return designContentIdx;
              return content.report.findIndex(sec => {
                if (sec.id === 'data.pilot' || sec.id === 'bp-data.pilot' || sec.id === 's-data-pilot') {
                  return true;
                }
                return matcher?.(sec.title)?.id === 'data.pilot';
              });
            };

            const targetIndex = findTargetIndex();
            if (targetIndex < 0) {
              const notice = '当前报告中未找到对应的问卷设计或预调查章节，暂未写入预测试结论；请先在报告大纲中添加相关章节后再导入。';
              setTheaterNotice(notice);
              setStatus(notice);
              return;
            }

            const targetSection = content.report[targetIndex];
            const nextReport = content.report.map((sec, idx) =>
              idx === targetIndex
                ? {
                    ...sec,
                    body: sec.body.trim()
                      ? `${sec.body.trim()}\n\n${summaryLines.join('\n')}`
                      : summaryLines.join('\n'),
                  }
                : sec,
            );
            try {
              const updated = parseEditorContent({ ...content, report: nextReport });
              onUpdateReport(updated, `已将模拟预测试演练结论写入“${targetSection.title}”章节。`);
              setTheaterNotice('');
              setStatus(`✓ 已将预测试演练结论写入报告“${targetSection.title}”节。`);
              closeLiveTheaterModal();
            } catch (err) {
              const errNotice = `写入预测试演练结论失败：${err instanceof Error ? err.message : '报告章节校验未通过'}。`;
              setTheaterNotice(errNotice);
              setStatus(errNotice);
            }
          }}
        />
      )}
    </div>
  );
}

function QuickSurveyTheaterModal({
  design,
  attributes,
  seed,
  population,
  importNotice,
  onDismissNotice,
  onClose,
  onImportFindings,
}: {
  design: Questionnaire;
  attributes: (typeof PANEL_TEMPLATES)['residents']['attributes'];
  seed: number;
  population: string;
  importNotice?: string;
  onDismissNotice?: () => void;
  onClose: () => void;
  onImportFindings: (lines: string[]) => Promise<void> | void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const payload = useMemo(() => {
    const cleanDesign = structuredClone(design);
    const panel = generatePanel({
      attributes,
      size: 24,
      allocation: 'quota',
      seed,
      background: population,
    });
    const settings = {
      engine: 'demo' as const,
      memory: 'carry' as const,
      shuffleOptions: false,
      scenarios: [NO_SCENARIO],
      models: [],
    };
    const run = demoRun(cleanDesign, attributes, panel, settings);
    return { design: cleanDesign, panel, settings, run };
  }, [design, attributes, seed, population]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        background: 'oklch(12% 0.01 180 / 0.46)',
        backdropFilter: 'blur(8px)',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="问卷预测试实时演练"
        style={{
          width: 'min(1320px, 100%)',
          height: 'min(88vh, 840px)',
          borderRadius: '14px',
          overflow: 'hidden',
          border: '1px solid var(--wb-line-strong, rgba(10, 31, 51, 0.2))',
          background: 'var(--wb-bg, Canvas)',
          outline: 'none',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {importNotice && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '10px 16px',
              background: 'var(--wb-warn-bg, oklch(96% 0.04 85))',
              color: 'var(--wb-warn-ink, oklch(40% 0.12 55))',
              borderBottom: '1px solid var(--wb-warn-line, oklch(76% 0.14 75))',
              fontSize: '13px',
              lineHeight: 1.5,
            }}
          >
            <span>{importNotice}</span>
            {onDismissNotice && (
              <button
                type="button"
                className={styles.btn}
                aria-label="关闭导入提示"
                onClick={onDismissNotice}
              >
                知道了
              </button>
            )}
          </div>
        )}
        <div style={{ flex: 1, minHeight: 0 }}>
          <AtypicaLiveTheater
            design={payload.design}
            attributes={attributes}
            personas={payload.panel}
            settings={payload.settings}
            run={payload.run}
            autoPlay
            modalMode
            onClose={onClose}
            onOpenReportAction={bp => {
              void onImportFindings([
                `本研究组织 ${bp.enrichedPersonas.length} 位分层模拟受访者开展问卷预测试演练，共识别出 ${bp.report.metrics.blockers} 项阻塞问题与 ${bp.report.metrics.warnings} 项优化提示（模拟作答仅用于题干质控），具体修订建议如下。`,
                ...bp.report.actionChecklist,
              ]);
            }}
          />
        </div>
      </div>
    </div>
  );
}
