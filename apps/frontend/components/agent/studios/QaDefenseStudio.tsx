'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DefenseCrossExamChain,
  DefenseRehearsalPack,
} from '@/lib/defense-rehearsal-simulator';
import type { EditorContent } from '@/lib/editor-model';
import type { ExecutivePolicyBriefResult } from '@/lib/executive-policy-brief';
import {
  buildDefenseScriptDocx,
  buildDefenseScriptMarkdown,
  buildRoadshowDefenseOutlineMarkdown,
  searchReportForQa,
  type QaDefenseItem,
} from '@/lib/agent/studio-tools';
import { auditStatisticalMethodGuardrails } from '@/lib/agent/numeric-verifier';
import {
  REBUTTAL_RISK_CATALOG,
  REBUTTAL_RISK_RULE_CODES,
  auditDefenseRebuttalRisks,
  type RebuttalRiskRuleCode,
} from '@/lib/defense-training';
import {
  ROADSHOW_STAGE_BLUEPRINTS,
  forgeNationalAwardRoadshowSlides,
} from '@/lib/slide-deck-forger';
import {
  EDITION_17_OFFICIAL_GUIDE,
  calculateProvincialQuota,
  type CompetitionTrackGroup,
} from '@/data/zhengda-corpus-2015-2027';
import styles from './Studio.module.css';

type ExecutiveBriefMod = typeof import('@/lib/executive-policy-brief');
type DefenseRehearsalMod = typeof import('@/lib/defense-rehearsal-simulator');

let cachedExecutiveBriefMod: ExecutiveBriefMod | null = null;
let executiveBriefModPromise: Promise<ExecutiveBriefMod> | null = null;
let cachedDefenseRehearsalMod: DefenseRehearsalMod | null = null;
let defenseRehearsalModPromise: Promise<DefenseRehearsalMod> | null = null;

function loadExecutiveBriefMod(): Promise<ExecutiveBriefMod> {
  if (cachedExecutiveBriefMod) return Promise.resolve(cachedExecutiveBriefMod);
  if (!executiveBriefModPromise) {
    executiveBriefModPromise = import('@/lib/executive-policy-brief').then(mod => {
      cachedExecutiveBriefMod = mod;
      return mod;
    });
  }
  return executiveBriefModPromise;
}

function loadDefenseRehearsalMod(): Promise<DefenseRehearsalMod> {
  if (cachedDefenseRehearsalMod) return Promise.resolve(cachedDefenseRehearsalMod);
  if (!defenseRehearsalModPromise) {
    defenseRehearsalModPromise = import('@/lib/defense-rehearsal-simulator').then(mod => {
      cachedDefenseRehearsalMod = mod;
      return mod;
    });
  }
  return defenseRehearsalModPromise;
}

const DUPLICATE_JUDGE_PREFIX_RE =
  /^(?:\s*(?:评委高频追问|预判评委追问|评委一阶追问|评委二阶追问|一阶质询|二阶追问|评委追问|模拟提问)\s*[:：·—\-|]\s*)+/u;

export function stripJudgeQuestionPrefix(raw: string): string {
  return raw.replace(DUPLICATE_JUDGE_PREFIX_RE, '').trim();
}

async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const JUDGE_QUESTIONS = [
  '你们的抽样框偏差是如何控制的，样本是否具有总体代表性？',
  '为什么核心模型选择当前统计分析方法，是否做过稳健性或置信区间检验？',
  '对策建议部分的可落地性与成本收益边界在哪里？',
];

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

type QaStudioGlyphKind = 'search' | 'pin' | 'shield' | 'error' | 'warn' | 'info' | 'scale';

function QaStudioGlyph({ kind }: { kind: QaStudioGlyphKind }) {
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
      {kind === 'search' && (
        <>
          <circle cx="10.5" cy="10.5" r="6" fill={tealFill} />
          <path d="m15 15 4.8 4.8" />
          <path d="M8.4 10.5h4.2M10.5 8.4v4.2" stroke={teal} />
          <circle cx="10.5" cy="10.5" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'pin' && (
        <>
          <path d="M6.4 4.2h11.2v15.4L12 16l-5.6 3.6V4.2Z" fill={tealFill} />
          <path d="M9.2 8.2h5.6" stroke={teal} />
          <circle cx="12" cy="11.6" r="1.3" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'shield' && (
        <>
          <path d="M12 3.8 18.6 6.4v5.2c0 4.2-2.8 7.2-6.6 8.6-3.8-1.4-6.6-4.4-6.6-8.6V6.4L12 3.8Z" fill={tealFill} />
          <path d="m9.2 12.1 2 2 3.8-4.2" stroke={teal} />
          <circle cx="17.2" cy="16.8" r="1.2" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'error' && (
        <>
          <path d="M8.5 3.8h7l4.7 4.7v7l-4.7 4.7h-7l-4.7-4.7v-7l4.7-4.7Z" fill={tealFill} />
          <path d="m9 9 6 6M15 9l-6 6" />
          <circle cx="12" cy="12" r="1.1" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'warn' && (
        <>
          <path d="M12 4.2 20 18.6H4L12 4.2Z" fill={tealFill} />
          <path d="M12 9.4v4.2" stroke={teal} />
          <circle cx="12" cy="16.1" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'info' && (
        <>
          <path d="M8.5 3.8h7l4.7 4.7v7l-4.7 4.7h-7l-4.7-4.7v-7l4.7-4.7Z" fill={tealFill} />
          <path d="M12 11.4v4.8" stroke={teal} />
          <circle cx="12" cy="8.2" r="1.15" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'scale' && (
        <>
          <path d="M12 5.4v13.8M8.6 19.2h6.8M6 8h12" />
          <path d="m6 8-2.2 4.8h4.4L6 8ZM18 8l-2.2 4.8h4.4L18 8Z" stroke={teal} />
          <path d="M3.8 12.8a2.2 2.2 0 0 0 4.4 0H3.8ZM15.8 12.8a2.2 2.2 0 0 0 4.4 0h-4.4Z" fill={tealFill} stroke={teal} />
          <circle cx="12" cy="6.6" r="1.2" fill={gold} stroke="none" />
        </>
      )}
    </svg>
  );
}

export default function QaDefenseStudio({
  content,
  highlightTerms,
  onHighlightChange,
  onJumpToSection,
  onOpenKnowledge,
  onAskExternalAi,
  onPinToAnnotation,
  customSlideScripts,
}: {
  content: EditorContent;
  highlightTerms: string[];
  onHighlightChange: (terms: string[]) => void;
  onJumpToSection: (sectionId: string) => void;
  onOpenKnowledge?: () => void;
  onAskExternalAi?: (question: string) => void;
  onPinToAnnotation?: (ann: { sectionId: string; quote: string; note: string }) => void;
  customSlideScripts?: readonly string[];
}) {
  const [question, setQuestion] = useState(JUDGE_QUESTIONS[0]);
  const [deck, setDeck] = useState<QaDefenseItem[]>([]);
  const [quotaTrack, setQuotaTrack] = useState<CompetitionTrackGroup>('本科组');
  const [quotaCount, setQuotaCount] = useState(360);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [preflightResult, setPreflightResult] = useState<{
    passed: boolean;
    score: number;
    source: 'backend+local' | 'local';
    checks: Array<{
      id: string;
      severity: 'error' | 'warn' | 'info';
      title: string;
      message: string;
      sectionTitle?: string;
    }>;
  } | null>(null);
  const [status, setStatus] = useState('提问即在右侧 A4 纸面标红定位并生成问辩应答口径。');
  const [briefMod, setBriefMod] = useState<ExecutiveBriefMod | null>(() => cachedExecutiveBriefMod);
  const [rehearsalMod, setRehearsalMod] = useState<DefenseRehearsalMod | null>(
    () => cachedDefenseRehearsalMod,
  );
  const idCounterRef = useRef(1);

  useEffect(() => {
    if (briefMod) return;
    let alive = true;
    void loadExecutiveBriefMod()
      .then(mod => {
        if (alive) setBriefMod(() => mod);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [briefMod]);

  useEffect(() => {
    if (rehearsalMod) return;
    let alive = true;
    void loadDefenseRehearsalMod()
      .then(mod => {
        if (alive) setRehearsalMod(() => mod);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [rehearsalMod]);

  const quotaResult = calculateProvincialQuota(quotaTrack, quotaCount);
  const roadshowSlides = useMemo(
    () => forgeNationalAwardRoadshowSlides(content),
    [content],
  );
  const rebuttalAudit = useMemo(
    () => auditDefenseRebuttalRisks(deck),
    [deck],
  );
  const executiveBrief: ExecutivePolicyBriefResult | null = useMemo(
    () => (briefMod ? briefMod.buildExecutivePolicyBrief(content) : null),
    [briefMod, content],
  );
  const rehearsalPack: DefenseRehearsalPack | null = useMemo(
    () =>
      rehearsalMod
        ? rehearsalMod.buildDefenseRehearsalPack(
            content,
            null,
            customSlideScripts ? { customSlideScripts } : undefined,
          )
        : null,
    [rehearsalMod, content, customSlideScripts],
  );

  const copyAdoptionOralScript = async () => {
    if (!executiveBrief) return;
    const ok = await copyToClipboardSafe(executiveBrief.defenseAdoptionCard.oralScript);
    setStatus(
      ok
        ? '已复制“政企转化与内参采纳”现场应答口径，可直接粘贴至手卡或演讲备注。'
        : '当前环境暂不支持直接写入剪贴板，请点击“并入问辩卡片”后随问辩稿一并导出。',
    );
  };

  const copyExecutiveBriefMarkdown = async () => {
    if (!executiveBrief) return;
    const ok = await copyToClipboardSafe(executiveBrief.markdown);
    setStatus(
      ok
        ? '已复制《致决策部门一页纸实证政策内参专报》单页 Markdown。'
        : '当前环境暂不支持直接写入剪贴板，可在双卷四件套交付包中获取完整一页纸内参。',
    );
  };

  const pinAdoptionCardToDeck = () => {
    if (!executiveBrief) return;
    const card = executiveBrief.defenseAdoptionCard;
    const item: QaDefenseItem = {
      id: `qa-adoption-${idCounterRef.current++}`,
      question: stripJudgeQuestionPrefix(card.judgeQuestion),
      sourceMode: 'report_hit',
      hits: [],
      highlightTerms: [],
      answerDraft: card.oralScript,
      followUpTip: `${card.pilotVerification} ${card.boundaryAndStopLoss}`,
      createdAt: new Date().toISOString(),
    };
    setDeck(prev => [item, ...prev.slice(0, 14)]);
    setStatus('已将“政企转化与内参采纳追问防线”应答卡并入问辩稿预案列表。');
  };

  const copyRehearsalMarkdown = async () => {
    if (!rehearsalPack) return;
    const ok = await copyToClipboardSafe(rehearsalPack.markdown);
    setStatus(
      ok
        ? '已复制《总决赛 10 分钟陈述计时手卡与二阶追问预案》全套 Markdown。'
        : '当前环境暂不支持直接写入剪贴板，请点击“导出计时与追问手卡 .md”保存文件。',
    );
  };

  const exportRehearsalMarkdown = () => {
    if (!rehearsalPack) return;
    triggerBlobDownload(
      new Blob([rehearsalPack.markdown], { type: 'text/markdown;charset=utf-8' }),
      rehearsalPack.handcardFileName,
    );
    setStatus(`已导出“${rehearsalPack.handcardFileName}”。`);
  };

  const pinCrossExamChainToDeck = (chain: DefenseCrossExamChain) => {
    const item: QaDefenseItem = {
      id: `qa-crossexam-${idCounterRef.current++}`,
      question: stripJudgeQuestionPrefix(chain.firstOrderPrompt),
      sourceMode: 'report_hit',
      hits: [],
      highlightTerms: [],
      answerDraft: chain.evidenceAnchoredRebuttal,
      followUpTip: `二阶深挖追问：${stripJudgeQuestionPrefix(chain.secondOrderFollowup)} 退守边界话术：${chain.fallbackRetreatScript}`,
      createdAt: new Date().toISOString(),
    };
    setDeck(prev => [item, ...prev.slice(0, 14)]);
    setStatus(`已将“${chain.dimensionLabel}”二阶连环追问手卡并入问辩稿预案列表。`);
  };

  const exportRoadshowOutline = () => {
    const stageLabels = ROADSHOW_STAGE_BLUEPRINTS.map(stage => stage.stageLabel);
    const md = buildRoadshowDefenseOutlineMarkdown(content.title, roadshowSlides, stageLabels);
    triggerBlobDownload(
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
      `${content.title || '研究报告'}-10页路演防守大纲.md`,
    );
    setStatus('已导出 10 页路演结论先行标题与四段式评委追问防守大纲（.md）。');
  };

  const handleRunPreflightAudit = async () => {
    setPreflightBusy(true);
    setStatus('正在开展提交前质量预检（方法严谨性 · 盲审脱敏 · 赛事规范 · 页数上限）…');
    const rebuttalFindings = rebuttalAudit.risks
      .filter(r => r.severity === 'error')
      .map(r => ({
        id: r.code,
        severity: 'error' as const,
        title: REBUTTAL_RISK_CATALOG[r.code as RebuttalRiskRuleCode]?.title ?? '问辩应答口径风险',
        message: `${r.message}（${r.remediation}）`,
        sectionTitle: undefined as string | undefined,
      }));
    const localFindings = [
      ...auditStatisticalMethodGuardrails(content).map(f => ({
        id: f.code,
        severity: f.severity,
        title: '统计方法规范提醒',
        message: f.message,
        sectionTitle: f.sectionTitle,
      })),
      ...rebuttalFindings,
    ];

    try {
      const resp = await fetch('/api/reports/preflight-audit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: content.title,
          subtitle: content.subtitle,
          sections: content.report.map(s => ({ id: s.id, title: s.title, body: s.body })),
          results: content.quality?.results ?? [],
          expectedEdition: 17,
          requireBlindReview: true,
        }),
      });
      if (resp.ok) {
        const body = (await resp.json()) as {
          ok?: boolean;
          passed?: boolean;
          score?: number;
          checks?: Array<{
            id: string;
            severity: 'error' | 'warn' | 'info';
            title: string;
            message: string;
            sectionTitle?: string;
          }>;
        };
        if (body.ok && Array.isArray(body.checks)) {
          const seen = new Set(body.checks.map(c => `${c.id}:${c.sectionTitle ?? ''}`));
          const merged = [
            ...body.checks,
            ...localFindings.filter(f => !seen.has(`${f.id}:${f.sectionTitle ?? ''}`)),
          ];
          const errCount = merged.filter(c => c.severity === 'error').length;
          setPreflightResult({
            passed: errCount === 0,
            score: body.score ?? Math.max(0, 100 - errCount * 18),
            source: 'backend+local',
            checks: merged,
          });
          setStatus(
            errCount === 0
              ? `✓ 提交前预检通过（得分 ${body.score ?? 100}/100，共 ${merged.length} 条建议）。`
              : `⚠ 提交前预检发现 ${errCount} 项硬性风险，请逐条定位修正后再导出。`,
          );
          return;
        }
      }
    } catch {
      // Offline / dev proxy graceful local fallback
    } finally {
      setPreflightBusy(false);
    }

    const errCount = localFindings.filter(c => c.severity === 'error').length;
    const warnCount = localFindings.filter(c => c.severity === 'warn').length;
    const score = Math.max(0, 100 - errCount * 18 - warnCount * 7);
    setPreflightResult({
      passed: errCount === 0,
      score,
      source: 'local',
      checks: localFindings,
    });
    setStatus(
      localFindings.length === 0
        ? '✓ 本地统计方法核查未发现硬性疏漏（100/100）。'
        : `⚠ 本地方法核查检出 ${errCount} 项错误、${warnCount} 项提醒。`,
    );
  };

  const runLookup = (qText = question, winnerBlueprint?: string) => {
    const clean = stripJudgeQuestionPrefix(qText);
    if (!clean) return;
    setQuestion(clean);
    const { hits, highlightTerms: nextTerms } = searchReportForQa(content, clean, 5);
    const hasHit = hits.length > 0;
    onHighlightChange(nextTerms);

    const fallbackDraft = winnerBlueprint
      ? `评委老师好。${winnerBlueprint}`
      : '评委老师好。当前正文尚未直接单列该细分条目；结合统计调查规范与公开学术基线，我们采用配额纠偏与稳健标准误进行补充校验，并将在终稿附录补充完整说明。';
    const hitDraft = `评委老师好。围绕该问题，我们在报告“${hits.map(h => h.sectionTitle).slice(0, 2).join('、')}”已给出实证阐述，${hits[0]?.text.slice(0, 130) ?? ''}${(hits[0]?.text.length ?? 0) > 130 ? '…' : ''} 此外我们在数据质控阶段通过分层配额与注意力甄别项保障了推断稳健性。${winnerBlueprint ? `\n\n结合历届高分答辩范式，可进一步补充，${winnerBlueprint}` : ''}`;

    const item: QaDefenseItem = {
      id: `qa-${idCounterRef.current++}`,
      question: clean,
      sourceMode: hasHit ? 'report_hit' : 'external_fallback',
      hits,
      highlightTerms: nextTerms,
      answerDraft: hasHit ? hitDraft : fallbackDraft,
      followUpTip: hasHit
        ? `若评委继续追问参数边界，可当场跳转“${hits[0].sectionTitle}”指出对应红色高亮句与三线表检验值及置信区间。`
        : '建议点击下方“公开资料深度补充答复”生成扩展口径，并补写一段方法说明放入附录。',
      createdAt: new Date().toISOString(),
    };

    setDeck(prev => [item, ...prev.slice(0, 14)]);
    if (hasHit) {
      onJumpToSection(hits[0].sectionId);
      setStatus(`报告命中 ${hits.length} 处原文，已在右侧纸面上标红高亮（${nextTerms.slice(0, 4).join('、')}）。`);
    } else {
      setStatus('当前报告正文暂未检索到直接表述，已生成方法论备选答复（也可点击公开资料补充）。');
    }
  };

  const clearHighlights = () => {
    onHighlightChange([]);
    setStatus('已清除报告纸面上的答辩标红高亮。');
  };

  const exportMarkdown = () => {
    if (!deck.length) return;
    const md = buildDefenseScriptMarkdown(content.title, deck);
    triggerBlobDownload(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${content.title || '研究报告'}-问辩稿.md`);
    setStatus('已导出竞赛答辩问辩文稿。');
  };

  const exportDocx = async () => {
    if (!deck.length) return;
    const blob = await buildDefenseScriptDocx(content.title, deck);
    triggerBlobDownload(blob, `${content.title || '研究报告'}-问辩稿.docx`);
    setStatus('已导出可直接打印手卡的问辩文档。');
  };

  return (
    <div className={styles.studio}>
      <div className={styles.studioHeader}>
        <h4>答辩原文标红与问辩稿</h4>
        <span className={styles.monoTag}>已整理 {deck.length} 题</span>
      </div>

      <div className={styles.panel}>
        <label className={styles.field}>
          <span>评委模拟提问 / 自查问题</span>
          <textarea
            className={styles.textarea}
            aria-label="评委模拟提问与自查问题"
            value={question}
            onChange={e => setQuestion(e.target.value)}
            placeholder="输入评委可能追问的问题，例如样本量置信度如何推算？"
          />
        </label>
        <div className={styles.row} style={{ flexWrap: 'wrap' }}>
          {JUDGE_QUESTIONS.map((q, idx) => (
            <button key={q} type="button" className={styles.btn} onClick={() => runLookup(q)}>
              高频问 #{idx + 1}
            </button>
          ))}
          {EDITION_17_OFFICIAL_GUIDE.classicJudgeQaFromWinners.map(w => (
            <button
              key={w.id}
              type="button"
              className={styles.btn}
              onClick={() => runLookup(w.question, w.answerBlueprint)}
            >
              {w.label}
            </button>
          ))}
        </div>
        <div className={styles.row}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => runLookup()}>
            <QaStudioGlyph kind="search" />
            <span>全文检索并标红注释</span>
          </button>
          {highlightTerms.length > 0 && (
            <button type="button" className={styles.btn} onClick={clearHighlights}>
              清除标红（{highlightTerms.length}）
            </button>
          )}
        </div>
        <div className={styles.row}>
          {onOpenKnowledge && (
            <button type="button" className={styles.btn} onClick={onOpenKnowledge}>
              打开知识镜深查
            </button>
          )}
          {onAskExternalAi && (
            <button
              type="button"
              className={styles.btn}
              onClick={() => onAskExternalAi(`请结合外部科研规范与最新公开实证资料回答答辩问题“${question}”，并给出可直接放进问辩稿的三条支撑论据。`)}
            >
              公开资料深度补充答复
            </button>
          )}
        </div>
      </div>

      <div className={styles.panel} role="region" aria-label="10页路演防守大纲联动">
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12 }}>总决赛 10 页路演与防守备注联动</strong>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            onClick={exportRoadshowOutline}
          >
            导出 10 页路演防守大纲 .md
          </button>
        </div>
        <p className={styles.muted} style={{ margin: '4px 0 0' }}>
          自动汇总全篇 10 页结论先行标题、双栏核心论据及四段式评委追问防守备注（预判评委追问 · 正面应答话术 · 证据章节定位 · 截面推论边界）。
        </p>
        <details style={{ marginTop: 6 }}>
          <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
            预览 10 页结论先行标题与追问防线（共 {roadshowSlides.length} 页）
          </summary>
          <ul className={styles.list} style={{ marginTop: 6, maxHeight: 180, overflow: 'auto' }}>
            {roadshowSlides.map((slide, idx) => {
              const slidePace = rehearsalPack?.slideTimings[idx];
              return (
                <li key={slide.id} className={styles.itemCard} style={{ padding: '6px 8px' }}>
                  <div className={styles.heroHead}>
                    <strong style={{ fontSize: 11.5 }}>
                      第 {idx + 1} 页（{ROADSHOW_STAGE_BLUEPRINTS[idx]?.stageLabel ?? `阶段 ${idx + 1}`}） · {slide.title}
                    </strong>
                    {slidePace && (
                      <span className={styles.badge}>
                        {slidePace.allocatedSeconds}秒 · {slidePace.estimatedCpm}字/分 · {slidePace.statusLabel}
                      </span>
                    )}
                  </div>
                  <p className={styles.muted} style={{ margin: '3px 0 0', fontSize: 10.5, whiteSpace: 'pre-line' }}>
                    {slide.notes.slice(0, 180)}
                    {slide.notes.length > 180 ? '…' : ''}
                  </p>
                </li>
              );
            })}
          </ul>
        </details>
      </div>

      <div
        className={styles.panel}
        role="region"
        aria-label="政企转化与内参采纳追问防线"
        data-testid="executive-adoption-defense-card"
      >
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12 }}>政企转化与内参采纳追问防线</strong>
          <div className={styles.row} style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={!executiveBrief}
              onClick={() => void copyAdoptionOralScript()}
            >
              复制采纳应答口径
            </button>
            <button
              type="button"
              className={styles.btn}
              disabled={!executiveBrief}
              onClick={() => void copyExecutiveBriefMarkdown()}
            >
              复制一页纸内参 .md
            </button>
            <button
              type="button"
              className={styles.btn}
              disabled={!executiveBrief}
              onClick={pinAdoptionCardToDeck}
            >
              并入问辩卡片
            </button>
          </div>
        </div>

        {!executiveBrief ? (
          <p className={styles.muted} role="status" style={{ margin: '4px 0 0' }}>
            正在提炼《致决策部门一页纸实证政策内参专报》采纳应答口径…
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 6, marginTop: 6, fontSize: 11.5 }}>
            <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className={styles.badge}>主送：{executiveBrief.recipientDepartment}</span>
              <span className={styles.badge}>
                {executiveBrief.pilotPlan.durationDays} 天平行对照试点
              </span>
              <span className={styles.badge}>
                {executiveBrief.budgetAndStopLoss.realisticRoiVerified
                  ? '审慎投入产出已核验'
                  : '已自动收束夸张收益表述'}
              </span>
              <span className={styles.badge}>
                {executiveBrief.blindSafety.passed ? '双盲匿名落款合规' : '待复核匿名项'}
              </span>
            </div>

            <div className={styles.itemCard} style={{ padding: '7px 9px' }}>
              <div>
                <b>评委高频追问</b> · {stripJudgeQuestionPrefix(executiveBrief.defenseAdoptionCard.judgeQuestion)}
              </div>
              <p className={styles.muted} style={{ margin: '4px 0 0', whiteSpace: 'pre-line' }}>
                {executiveBrief.defenseAdoptionCard.oralScript}
              </p>
            </div>

            <details>
              <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
                展开一页纸内参 30 天平行试点路径与一票止损红线摘要
              </summary>
              <div className={styles.itemCard} style={{ marginTop: 6, padding: '7px 9px' }}>
                <div>
                  <b>核心母洞察</b> · {executiveBrief.motherInsight}
                </div>
                <div style={{ marginTop: 4 }}>
                  <b>试点对照核验</b> · {executiveBrief.defenseAdoptionCard.pilotVerification}
                </div>
                <div style={{ marginTop: 4 }}>
                  <b>预算约束与止损</b> · {executiveBrief.defenseAdoptionCard.boundaryAndStopLoss}
                </div>
              </div>
            </details>
          </div>
        )}
      </div>

      <div
        className={styles.panel}
        role="region"
        aria-label="总决赛 600 秒陈述配速与二阶追问压力演练舱"
        data-testid="defense-rehearsal-simulator-card"
      >
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12 }}>总决赛 600 秒陈述配速与二阶追问压力演练舱</strong>
          <div className={styles.row} style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={!rehearsalPack}
              onClick={() => void copyRehearsalMarkdown()}
            >
              复制全套演练手卡 .md
            </button>
            <button
              type="button"
              className={styles.btn}
              disabled={!rehearsalPack}
              onClick={exportRehearsalMarkdown}
            >
              导出计时与追问手卡 .md
            </button>
          </div>
        </div>

        {!rehearsalPack ? (
          <div style={{ display: 'grid', gap: 4, marginTop: 4 }}>
            <div>
              <span className={styles.badge} data-testid="oral-script-integrity-badge">
                讲稿整句与括号质检待载入…
              </span>
            </div>
            <p className={styles.muted} role="status" style={{ margin: 0 }}>
              正在核算总决赛 10 页 600 秒陈述配速与 6 组二阶连环追问手卡…
            </p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 6, marginTop: 6, fontSize: 11.5 }}>
            <div className={styles.row} style={{ flexWrap: 'wrap', gap: 6 }}>
              <span className={styles.badge}>
                总配速 {rehearsalPack.totalAllocatedSeconds} 秒 · 全程 {rehearsalPack.pacingSummary.overallCpm} 字/分钟
              </span>
              <span className={styles.badge}>
                舒适带 {rehearsalPack.pacingSummary.comfortSlideCount}/{rehearsalPack.pacingSummary.slideCount} 页（
                {rehearsalPack.comfortCpmRange[0]}–{rehearsalPack.comfortCpmRange[1]} 字/分钟）
              </span>
              <span className={styles.badge}>
                {rehearsalPack.pacingSummary.pacingReady
                  ? '配速达标可上场'
                  : `超速 ${rehearsalPack.pacingSummary.overSpeedSlideCount} 页 · 偏疏 ${rehearsalPack.pacingSummary.underSpeedSlideCount} 页`}
              </span>
              <span
                className={styles.badge}
                data-testid="oral-script-integrity-badge"
                title={rehearsalPack.scriptIntegrity.summaryText}
              >
                {rehearsalPack.scriptIntegrity.badgeLabel}
              </span>
              <span className={styles.badge}>
                {rehearsalPack.blindSafety.passed ? '演练手卡匿名合规' : '待复核匿名项'}
              </span>
            </div>

            {!rehearsalPack.scriptIntegrity.passed && (
              <ul
                className={styles.list}
                data-testid="oral-script-integrity-issues"
                style={{ margin: 0 }}
              >
                {rehearsalPack.scriptIntegrity.issues.map((issue, idx) => (
                  <li key={`oral-issue-${idx}`} className={styles.itemCard} style={{ padding: '5px 8px', fontSize: 11 }}>
                    <strong>口播断句提示</strong> · {issue}
                  </li>
                ))}
              </ul>
            )}

            <p className={styles.muted} style={{ margin: 0 }}>
              {rehearsalPack.pacingSummary.headline}
            </p>

            <details>
              <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
                展开 10 页 600 秒逐页配速与口播字数诊断
              </summary>
              <ul className={styles.list} style={{ marginTop: 6, maxHeight: 200, overflow: 'auto' }}>
                {rehearsalPack.slideTimings.map(st => (
                  <li key={`pace-${st.slideIndex}`} className={styles.itemCard} style={{ padding: '6px 8px' }}>
                    <div className={styles.heroHead}>
                      <strong>
                        第 {st.slideIndex} 页 · {st.stageLabel}
                      </strong>
                      <span className={styles.badge}>
                        {st.allocatedSeconds} 秒 · {st.scriptChars} 字 · {st.estimatedCpm} 字/分钟 · {st.statusLabel}
                      </span>
                    </div>
                    <p className={styles.muted} style={{ margin: '2px 0 0', fontSize: 10.5 }}>
                      {st.coachingTip}
                    </p>
                  </li>
                ))}
              </ul>
            </details>

            <details open>
              <summary style={{ cursor: 'pointer', fontSize: 11.5, fontWeight: 600 }}>
                展开 {rehearsalPack.crossExamChains.length} 组评委一阶与二阶连环追问压力演练
              </summary>
              <ul className={styles.list} style={{ marginTop: 6, maxHeight: 240, overflow: 'auto' }}>
                {rehearsalPack.crossExamChains.map(chain => (
                  <li
                    key={chain.id}
                    data-testid={`crossexam-chain-${chain.id}`}
                    className={styles.itemCard}
                    style={{ padding: '7px 9px' }}
                  >
                    <div className={styles.heroHead}>
                      <strong>
                        追问组 #{chain.index} · {chain.dimensionLabel}（对应第 {chain.targetSlideIndex} 页）
                      </strong>
                      <button
                        type="button"
                        className={styles.btn}
                        aria-label={`将“${chain.dimensionLabel}”二阶连环追问并入问辩卡片`}
                        onClick={() => pinCrossExamChainToDeck(chain)}
                      >
                        并入问辩卡片
                      </button>
                    </div>
                    <div style={{ marginTop: 3 }}>
                      <b>一阶质询</b> · {stripJudgeQuestionPrefix(chain.firstOrderPrompt)}
                    </div>
                    <details style={{ marginTop: 4 }}>
                      <summary style={{ cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
                        查看二阶深挖追问与止损退守话术
                      </summary>
                      <div style={{ display: 'grid', gap: 3, marginTop: 4, fontSize: 11 }}>
                        <div>
                          <b>二阶深挖追问</b> · {stripJudgeQuestionPrefix(chain.secondOrderFollowup)}
                        </div>
                        <div>
                          <b>证据锚点应答</b> · {chain.evidenceAnchoredRebuttal}
                        </div>
                        <div className={styles.muted}>
                          <b>退守边界话术</b> · {chain.fallbackRetreatScript}
                        </div>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        )}
      </div>

      <div className={styles.panel}>
        <div className={styles.heroHead}>
          <strong style={{ fontSize: 12, whiteSpace: 'nowrap' }}>问辩稿预案卡片（{deck.length}）</strong>
          <div className={styles.row}>
            <span className={styles.badge} aria-label="问辩口径四项高危防偏状态">
              {rebuttalAudit.clean
                ? `口径防偏 ${REBUTTAL_RISK_RULE_CODES.length}/${REBUTTAL_RISK_RULE_CODES.length} 通过`
                : `口径高危风险 ${rebuttalAudit.errorCount} 项`}
            </span>
            <button type="button" className={styles.btn} disabled={!deck.length} onClick={exportMarkdown}>
              导出文稿
            </button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!deck.length} title="导出可打印问辩稿文档" onClick={() => void exportDocx()}>
              导出文档
            </button>
          </div>
        </div>
        {!rebuttalAudit.clean && (
          <div className={styles.itemCard} role="alert" aria-label="问辩应答口径高危拦截提示" style={{ fontSize: 11.5 }}>
            <strong>检出 {rebuttalAudit.errorCount} 项现场答辩口径高危越界（对标四项国赛评委追问红线）</strong>
            <ul className={styles.list} style={{ marginTop: 4 }}>
              {rebuttalAudit.errorCodes.map(code => (
                <li key={code}>
                  <b>{REBUTTAL_RISK_CATALOG[code].title}</b> · {REBUTTAL_RISK_CATALOG[code].remediation}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!deck.length && <p className={styles.muted}>尚未检索提问。点击上方“高频问”或输入问题，系统将自动在正文中高亮定位。</p>}

        <ul className={styles.list}>
          {deck.map((item, i) => (
            <li key={item.id} className={styles.itemCard}>
              <div className={styles.heroHead}>
                <strong style={{ fontSize: 12 }}>第 {deck.length - i} 题 · {stripJudgeQuestionPrefix(item.question)}</strong>
                <span className={styles.badge}>
                  {item.sourceMode === 'report_hit' ? `正文命中 ${item.hits.length} 处` : '方法框架补全'}
                </span>
              </div>
              {item.hits.slice(0, 2).map(hit => (
                <div key={hit.id} className={styles.panel} style={{ padding: '7px 9px' }}>
                  <div className={styles.heroHead}>
                    <span className={styles.hitMark}>{hit.sectionTitle} · 相关度 {hit.score}</span>
                    <button
                      type="button"
                      className={styles.btn}
                      aria-label={`跳转至“${hit.sectionTitle}”高亮段落`}
                      onClick={() => { onHighlightChange(item.highlightTerms); onJumpToSection(hit.sectionId); }}
                    >
                      跳转红框
                    </button>
                  </div>
                  <p className={styles.muted}>{hit.text.slice(0, 120)}{hit.text.length > 120 ? '…' : ''}</p>
                </div>
              ))}
              <label className={styles.field}>
                <span>现场回答口径（可微调后随问辩稿导出）</span>
                <textarea
                  className={styles.textarea}
                  aria-label={`第 ${deck.length - i} 题现场回答口径`}
                  value={item.answerDraft}
                  onChange={e => setDeck(prev => prev.map(d => d.id === item.id ? { ...d, answerDraft: e.target.value } : d))}
                />
              </label>
              {(() => {
                const entryCheck = rebuttalAudit.entries.find(entry => entry.cardId === item.id);
                const cardErrors = entryCheck?.risks.filter(r => r.severity === 'error') ?? [];
                if (!cardErrors.length) return null;
                return (
                  <div className={styles.itemCard} role="alert" style={{ fontSize: 11 }}>
                    {cardErrors.map(err => (
                      <p key={err.code} style={{ margin: '2px 0' }}>
                        <b>口径预警 · {REBUTTAL_RISK_CATALOG[err.code as RebuttalRiskRuleCode]?.title}</b>：{err.remediation}
                      </p>
                    ))}
                  </div>
                );
              })()}
              <p className={styles.muted}><b>追问提示</b> · {item.followUpTip}</p>
              {onPinToAnnotation && (
                <div className={styles.row}>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => {
                      const targetSectionId =
                        item.hits[0]?.sectionId ??
                        content.report.find(s => s.id === 'method.limitations')?.id ??
                        content.report.find(s => !/^(?:封面|目录)/u.test(s.title))?.id ??
                        'intro.background';
                      onPinToAnnotation({
                        sectionId: targetSectionId,
                        quote: item.hits[0]?.text.slice(0, 80) || item.question,
                        note: `问辩补充（${item.question}） · ${item.answerDraft}`,
                      });
                      setStatus(`已将第 ${deck.length - i} 题预案加入“${item.hits[0]?.sectionTitle ?? '方法局限与正文'}”批注修订列表。`);
                    }}
                  >
                    <QaStudioGlyph kind="pin" />
                    <span>沉淀为正文修撰批注</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.panel} role="region" aria-label="提交前质量预检">
        <div className={styles.row} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12 }}>提交前全流程质量预检（盲审 · 统计红线 · 页数）</strong>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary}`}
            disabled={preflightBusy}
            onClick={() => void handleRunPreflightAudit()}
          >
            {preflightBusy ? (
              '预检中…'
            ) : (
              <>
                <QaStudioGlyph kind="shield" />
                <span>一键提交前质量预检</span>
              </>
            )}
          </button>
        </div>
        {preflightResult && (
          <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <div className={styles.row} style={{ justifyContent: 'space-between', fontSize: 11.5 }}>
              <span>
                预检得分 <b>{preflightResult.score}/100</b>（{preflightResult.source === 'backend+local' ? '全项核验' : '本地方法核验'}）
              </span>
              <span className={styles.badge}>
                {preflightResult.passed ? '通过准入' : '存在阻塞项'} · {preflightResult.checks.length} 条
              </span>
            </div>
            {preflightResult.checks.length > 0 && (
              <ul className={styles.list} style={{ maxHeight: 190, overflow: 'auto' }}>
                {preflightResult.checks.map((ck, idx) => (
                  <li key={`${ck.id}-${idx}`} className={styles.itemCard} style={{ padding: '6px 8px' }}>
                    <div className={styles.row} style={{ justifyContent: 'space-between', fontSize: 11 }}>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <QaStudioGlyph kind={ck.severity} />
                        <span>{ck.severity === 'error' ? '错误：' : ck.severity === 'warn' ? '提醒：' : '提示：'}{ck.title}</span>
                      </strong>
                      {ck.sectionTitle && (
                        <button
                          type="button"
                          className={styles.btn}
                          aria-label={`定位至章节“${ck.sectionTitle}”`}
                          style={{ minHeight: 20, padding: '1px 6px', fontSize: 10 }}
                          onClick={() => {
                            const sec = content.report.find(s => s.title === ck.sectionTitle);
                            if (sec) onJumpToSection(sec.id);
                          }}
                        >
                          定位章节
                        </button>
                      )}
                    </div>
                    <p className={styles.muted} style={{ margin: '3px 0 0', fontSize: 10.5 }}>{ck.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <details className={styles.panel}>
        <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
            <QaStudioGlyph kind="scale" />
            <span>第十七届（{EDITION_17_OFFICIAL_GUIDE.noticeId}）省赛名额计算器 · 100分评审与排版红线</span>
          </span>
        </summary>
        <div style={{ marginTop: 10, display: 'grid', gap: 10, fontSize: 11.5 }}>
          <div className={styles.itemCard}>
            <div className={styles.heroHead}>
              <strong>省赛晋级名额试算器</strong>
              <span className={styles.badge}>上限 {quotaResult.quota} 支</span>
            </div>
            <div className={styles.row} style={{ marginTop: 6 }}>
              <select
                className={styles.input}
                aria-label="组别选择"
                value={quotaTrack}
                onChange={e => setQuotaTrack(e.target.value as CompetitionTrackGroup)}
              >
                <option value="本科组">本科组（封顶 30 支）</option>
                <option value="专科组">专科组（封顶 15 支）</option>
                <option value="研究生组">研究生组（封顶 20 支）</option>
                <option value="在华留学生组">在华留学生组（校推 3 支）</option>
              </select>
              {quotaTrack !== '在华留学生组' && (
                <input
                  type="number"
                  min={0}
                  max={5000}
                  className={styles.input}
                  aria-label="网考通过或缴费人数"
                  value={quotaCount}
                  onChange={e => setQuotaCount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="网考通过或缴费人数"
                />
              )}
            </div>
            <p className={styles.muted} style={{ margin: '6px 0 0' }}>{quotaResult.rule}</p>
          </div>

          <div className={styles.itemCard}>
            <strong>综合成绩由 60% 书面报告与 40% 现场答辩构成（均按百分制折算）</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16 }}>
              {EDITION_17_OFFICIAL_GUIDE.reportScoringWeights.map(rw => (
                <li key={rw.id}><b>{rw.item}（{rw.points}分）</b> · {rw.subitems}</li>
              ))}
            </ul>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16 }}>
              {EDITION_17_OFFICIAL_GUIDE.defenseScoringWeights.map(dw => (
                <li key={dw.id}><b>{dw.item}（{dw.points}分）</b> · {dw.ratioHint}</li>
              ))}
            </ul>
          </div>

          <div className={styles.itemCard}>
            <strong>附件8 排版与匿名红线 & 第十七届关键节点</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16 }}>
              {EDITION_17_OFFICIAL_GUIDE.formattingRedlines.map(r => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <ul style={{ margin: '6px 0 0', paddingLeft: 16 }}>
              {EDITION_17_OFFICIAL_GUIDE.milestones.map(m => (
                <li key={m.stage}><b>{m.stage}</b> · {m.window}</li>
              ))}
            </ul>
          </div>
        </div>
      </details>

      <div className={styles.statusBar} role="status" aria-live="polite">{status}</div>
    </div>
  );
}
