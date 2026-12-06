/**
 * Pure domain logic shared across Agent left-sidebar studios:
 * 1. Smart Cross-Reference matcher & injector (`CrossRefStudio`)
 * 2. Report index, crimson hit extractor & Defense script `.md`/`.docx` exporter (`QaDefenseStudio`)
 * 3. Streamlined National-Award Questionnaire generator (`QuickSurveyStudio`)
 * 4. Image Workshop procedural SVG generator & SaaS metering specs (`ImageWorkshopStudio`)
 * 5. IP Strategy & 6-member Team Liaison roster constants (`TeamLiaisonStudio`)
 */
import { formatReportedPValues } from '../inference.ts';
import MiniSearch from 'minisearch';
import { parseEditorContent, sectionProseText, type EditorContent, type ReportSection, type Slide } from '../editor-model.ts';
import { stripInlineBold } from '../inline-emphasis.ts';
import { newQuestion, newQuestionnaire, parseQuestionnaire, type DesignQuestion, type Questionnaire } from '../questionnaire.ts';
import { emptyReference, referenceNumbers, type ReferenceEntry } from '../references.ts';
import { referenceSegments, reportLabels } from '../report-numbering.ts';
import { formatSlideInlineMath } from '../report-storyboard.ts';

type EditableProseSlot =
  | { kind: 'body'; lineIndex: number; text: string }
  | { kind: 'block'; blockId: string; lineIndex: number; text: string };

const SIMULATED_LINE_PREFIX_RE = /^\u3010教学模拟数据/u;

function listSectionProseSlots(sec: ReportSection): EditableProseSlot[] {
  const slots: EditableProseSlot[] = [];
  sec.body.split('\n').forEach((line, lineIndex) => {
    const trimmed = line.trim();
    if (!trimmed || SIMULATED_LINE_PREFIX_RE.test(trimmed) || /^注[：:]/u.test(trimmed)) return;
    slots.push({ kind: 'body', lineIndex, text: trimmed });
  });
  for (const block of sec.blocks ?? []) {
    if (!['paragraph', 'callout', 'citation'].includes(block.kind)) continue;
    block.text.split('\n').forEach((line, lineIndex) => {
      const trimmed = line.trim();
      if (!trimmed || SIMULATED_LINE_PREFIX_RE.test(trimmed) || /^注[：:]/u.test(trimmed)) return;
      slots.push({ kind: 'block', blockId: block.id, lineIndex, text: trimmed });
    });
  }
  return slots;
}

function cleanHumanProse(raw: string, content?: EditorContent): string {
  let text = raw;
  if (content) {
    const labels = reportLabels(content.report);
    const citations = referenceNumbers(content).numbers;
    text = referenceSegments(text, labels, citations)
      .map(seg => (seg.missing ? '' : seg.text))
      .join('');
  } else {
    text = text
      .replace(/\[\[表:[^\]]+\]\]/gu, '对应统计表')
      .replace(/\[\[图:[^\]]+\]\]/gu, '对应统计图')
      .replace(/\[\[式:[^\]]+\]\]/gu, '对应公式')
      .replace(/\[\[引:[^\]]+\]\]/gu, '');
  }
  return formatSlideInlineMath(text).replace(/\s+/gu, ' ').trim();
}

export const MAX_TEAM_MEMBERS = 6;

/* ───────── 1. Smart Cross-Reference Matcher ───────── */

export interface LiteratureCandidate {
  id: string;
  title: string;
  authors: string;
  year: string;
  journal?: string;
  keywords?: string[];
  claim?: string;
  url?: string;
}

export interface CrossRefMatch {
  sectionId: string;
  sectionTitle: string;
  paragraphIndex: number;
  snippet: string;
  score: number;
  matchedTerms: string[];
}

function tokenizeChineseAndLatin(text: string): string[] {
  const out = new Set<string>();
  const normalized = text.toLowerCase();
  for (const latin of normalized.match(/[a-z0-9]{2,}/g) ?? []) {
    out.add(latin);
  }
  const cjkRuns = normalized.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    if (run.length <= 6) out.add(run);
    for (let i = 0; i <= run.length - 2; i++) {
      out.add(run.slice(i, i + 2));
      if (i <= run.length - 3) out.add(run.slice(i, i + 3));
    }
  }
  return [...out];
}

export function matchCrossReferences(
  report: readonly ReportSection[],
  candidate: LiteratureCandidate,
  limit = 5,
): CrossRefMatch[] {
  const queryText = [
    candidate.title,
    candidate.claim ?? '',
    ...(candidate.keywords ?? []),
  ].join(' ');
  const queryTokens = new Set(tokenizeChineseAndLatin(queryText));
  if (!queryTokens.size) return [];

  const matches: CrossRefMatch[] = [];
  for (const sec of report) {
    if (/^(?:封面|目录|参考文献|附录)/u.test(sec.title.trim())) continue;
    const slots = listSectionProseSlots(sec);
    slots.forEach((slot, idx) => {
      const para = slot.text;
      if (para.length < 12) return;
      const pTokens = new Set(tokenizeChineseAndLatin(para));
      const overlap = [...queryTokens].filter(t => pTokens.has(t));
      const longestBoost = overlap.filter(t => t.length >= 3).length * 0.8;
      const introBoost = /文献|背景|理论|框架|机制|满意|回归|模型/u.test(sec.title) ? 0.45 : 0;
      const rawScore = overlap.length + longestBoost + introBoost;
      if (overlap.length >= 1 && rawScore > 0.8) {
        const score = Math.min(0.99, Number((rawScore / Math.max(4, queryTokens.size * 0.45)).toFixed(2)));
        const cleanSnippet = cleanHumanProse(para);
        matches.push({
          sectionId: sec.id,
          sectionTitle: sec.title,
          paragraphIndex: idx,
          snippet: cleanSnippet.length > 96 ? `${cleanSnippet.slice(0, 96)}…` : cleanSnippet,
          score,
          matchedTerms: [...new Set(overlap)].sort((a, b) => b.length - a.length).slice(0, 5),
        });
      }
    });
  }

  // Fallback to intro/literature section if corpus is short or newly created.
  if (!matches.length) {
    const preferred = report.find(s => /文献|背景|绪论/u.test(s.title)) ?? report.find(s => !/^(?:封面|目录|参考文献|附录)/u.test(s.title));
    if (preferred) {
      const fallbackText = cleanHumanProse(sectionProseText(preferred));
      matches.push({
        sectionId: preferred.id,
        sectionTitle: preferred.title,
        paragraphIndex: 0,
        snippet: fallbackText.slice(0, 90) || '建议插入文献综述与理论支撑开篇处。',
        score: 0.42,
        matchedTerms: (candidate.keywords ?? []).slice(0, 3),
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function applyCrossReferenceToContent(
  content: EditorContent,
  candidate: LiteratureCandidate,
  target: Pick<CrossRefMatch, 'sectionId' | 'paragraphIndex'>,
): { content: EditorContent; citeNumber: number; refId: string } {
  const existingRefs = content.references ?? [];
  let refIndex = existingRefs.findIndex(r => r.title.trim() === candidate.title.trim());
  const nextRefs: ReferenceEntry[] = [...existingRefs];
  let refId: string;

  if (refIndex >= 0) {
    refId = existingRefs[refIndex].id;
  } else {
    refId = `ref-${crypto.randomUUID().slice(0, 8)}`;
    const authors = candidate.authors
      .split(/[,，、;；]+/u)
      .map(s => s.trim())
      .filter(Boolean);
    nextRefs.push({
      ...emptyReference('J'),
      id: refId,
      authors: authors.length ? authors : ['佚名'],
      title: candidate.title.trim(),
      source: candidate.journal?.trim() || '待补充期刊来源',
      year: candidate.year.trim() || String(new Date().getFullYear()),
      url: candidate.url?.trim() ?? '',
      verification: candidate.url?.trim() ? 'verified' : 'metadata_only',
    });
    refIndex = nextRefs.length - 1;
  }

  const citeNumber = refIndex + 1;
  const citeTag = `[[引:${refId}]]`;
  const appendCite = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return `${candidate.claim || candidate.title}${citeTag}。`;
    const replaced = line.replace(/([。！？；.]\s*)$/u, `${citeTag}$1`);
    return replaced === line ? `${trimmed}${citeTag}。` : replaced;
  };
  const nextReport = content.report.map(sec => {
    if (sec.id !== target.sectionId) return sec;
    if (sectionProseText(sec).includes(citeTag)) return sec;
    const slots = listSectionProseSlots(sec);
    if (!slots.length) {
      const fallbackLine = appendCite(sec.body);
      return { ...sec, body: fallbackLine };
    }
    const chosen = slots[Math.max(0, Math.min(slots.length - 1, target.paragraphIndex))];
    if (chosen.kind === 'body') {
      const bodyLines = sec.body.split('\n');
      bodyLines[chosen.lineIndex] = appendCite(bodyLines[chosen.lineIndex] ?? '');
      return { ...sec, body: bodyLines.join('\n') };
    }
    const nextBlocks = (sec.blocks ?? []).map(b => {
      if (b.id !== chosen.blockId) return b;
      const bLines = b.text.split('\n');
      bLines[chosen.lineIndex] = appendCite(bLines[chosen.lineIndex] ?? '');
      return { ...b, text: bLines.join('\n') };
    });
    return { ...sec, blocks: nextBlocks };
  });

  const parsed = parseEditorContent({
    ...content,
    references: nextRefs,
    report: nextReport,
  });
  return { content: parsed, citeNumber, refId };
}

/* ───────── 2. Defense Retrieval & Handcard Exporter (MiniSearch + .md/.docx) ───────── */

export interface QaSearchHit {
  id: string;
  sectionId: string;
  sectionTitle: string;
  paragraphIndex: number;
  text: string;
  score: number;
  matchedTerms: string[];
}

export interface QaDefenseItem {
  id: string;
  question: string;
  sourceMode: 'report_hit' | 'external_fallback';
  hits: QaSearchHit[];
  highlightTerms: string[];
  answerDraft: string;
  followUpTip: string;
  createdAt: string;
}

type IndexedChunk = {
  id: string;
  sectionId: string;
  sectionTitle: string;
  paragraphIndex: number;
  text: string;
  ngram: string;
};

const QA_STOP_TOKENS = new Set([
  '你们', '我们', '如何', '是否', '为什么', '什么', '怎么', '怎样', '哪些', '哪里',
  '具有', '进行', '可以', '部分', '问题', '当前', '出来', '没有', '为何', '多少',
  '因为', '所以', '因此', '如果', '这个', '那个', '一种', '一些', '本是',
]);

export function searchReportForQa(content: EditorContent, question: string, limit = 5): {
  hits: QaSearchHit[];
  highlightTerms: string[];
} {
  const docs: IndexedChunk[] = [];
  for (const sec of content.report) {
    if (/^(?:封面|目录)/u.test(sec.title.trim())) continue;
    const slots = listSectionProseSlots(sec);
    slots.forEach((slot, idx) => {
      const text = cleanHumanProse(slot.text, content);
      if (!text) return;
      docs.push({
        id: `${sec.id}::${idx}`,
        sectionId: sec.id,
        sectionTitle: sec.title,
        paragraphIndex: idx,
        text,
        ngram: tokenizeChineseAndLatin(text).join(' '),
      });
    });
  }
  const rawTokens = tokenizeChineseAndLatin(question);
  const meaningfulTokens = rawTokens.filter(t => !QA_STOP_TOKENS.has(t));
  const queryTokens = meaningfulTokens.length ? meaningfulTokens : rawTokens;
  if (!docs.length || !queryTokens.length) return { hits: [], highlightTerms: [] };

  const mini = new MiniSearch<IndexedChunk>({
    fields: ['sectionTitle', 'ngram', 'text'],
    storeFields: ['sectionId', 'sectionTitle', 'paragraphIndex', 'text'],
    searchOptions: { boost: { sectionTitle: 1.8, text: 1.2 }, prefix: true, fuzzy: 0.15 },
  });
  mini.addAll(docs);

  const rawHits = mini.search(queryTokens.join(' '), { combineWith: 'OR' });
  const hits: QaSearchHit[] = [];
  const termFreq = new Map<string, number>();

  for (const item of rawHits.slice(0, limit * 2)) {
    const text = String(item.text);
    const matched = queryTokens.filter(t => text.toLowerCase().includes(t)).sort((a, b) => b.length - a.length);
    if (!matched.length && item.score < 0.8) continue;
    for (const term of matched.slice(0, 6)) {
      termFreq.set(term, (termFreq.get(term) ?? 0) + 1);
    }
    hits.push({
      id: String(item.id),
      sectionId: String(item.sectionId),
      sectionTitle: String(item.sectionTitle),
      paragraphIndex: Number(item.paragraphIndex),
      text,
      score: Number(item.score.toFixed(2)),
      matchedTerms: matched.slice(0, 5),
    });
  }

  const finalHits = hits.slice(0, limit);
  const highlightTerms = [...termFreq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([t]) => t)
    .filter(t => t.length >= 2)
    .slice(0, 10);

  return { hits: finalHits, highlightTerms };
}

function stripForbiddenBrackets(text: string): string {
  return text.replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '');
}

export function buildDefenseScriptMarkdown(
  reportTitle: string,
  items: readonly QaDefenseItem[],
): string {
  const cleanTitle = stripForbiddenBrackets(reportTitle || '调研报告').trim() || '调研报告';
  const lines = [
    `# ${cleanTitle} · 竞赛答辩问辩手卡与应答口径稿（问辩稿）`,
    '',
    `> 生成时间：${new Date().toLocaleString('zh-CN')} · 共整理 ${items.length} 道答辩预案题`,
    '',
  ];
  items.forEach((item, index) => {
    lines.push(`## 问题 ${index + 1} · ${stripForbiddenBrackets(item.question)}`);
    lines.push(`- **依据来源**：${item.sourceMode === 'report_hit' ? `已定位当前报告原文（${item.hits.map(h => stripForbiddenBrackets(h.sectionTitle)).slice(0, 3).join('、')}）` : '报告未直接覆盖 · 已结合外部学术知识框架补充回应'}`);
    if (item.hits.length) {
      lines.push(`- **报告原文高亮摘录**`);
      item.hits.slice(0, 2).forEach(h => {
        const cleanHitText = stripForbiddenBrackets(h.text);
        lines.push(`  - （${stripForbiddenBrackets(h.sectionTitle)}）“${cleanHitText.slice(0, 140)}${cleanHitText.length > 140 ? '…' : ''}”`);
      });
    }
    lines.push('');
    lines.push('**推荐现场回答口径**');
    lines.push(stripForbiddenBrackets(item.answerDraft));
    lines.push('');
    lines.push('**评委二次追问预判与防线**');
    lines.push(stripForbiddenBrackets(item.followUpTip));
    lines.push('');
  });
  return lines.join('\n');
}

export function buildRoadshowDefenseOutlineMarkdown(
  reportTitle: string,
  slides: readonly Slide[],
  stageLabels: readonly string[] = [],
): string {
  const cleanTitle = stripForbiddenBrackets(reportTitle || '调研报告').trim() || '调研报告';
  const lines = [
    `# ${cleanTitle} · 国赛总决赛 10 页路演结论先行与评委追问防守大纲`,
    '',
    `> 共汇总 ${slides.length} 页标准路演结构 · 结论先行标题 + 双栏核心论据 + 四段式评委追问防守备注`,
    '',
  ];
  slides.forEach((slide, idx) => {
    const stageName = stripForbiddenBrackets(stageLabels[idx] || `路演第 ${idx + 1} 阶段`);
    const actionTitle = stripForbiddenBrackets(stripInlineBold(slide.title)).trim();
    lines.push(`## 第 ${idx + 1} 页（${stageName}）｜${actionTitle}`);
    lines.push('');
    const bodyText = stripForbiddenBrackets(slide.body).trim();
    if (bodyText) {
      lines.push('### 核心汇报要点');
      for (const row of bodyText.split(/\r?\n/u).map(s => s.trim()).filter(Boolean)) {
        lines.push(row.startsWith('-') || row.startsWith('•') || /^\d+\./u.test(row) ? row : `- ${row}`);
      }
      lines.push('');
    }
    const asideText = stripForbiddenBrackets(slide.aside).trim();
    if (asideText) {
      lines.push('### 双栏方法与指标对照');
      for (const row of asideText.split(/\r?\n/u).map(s => s.trim()).filter(Boolean)) {
        lines.push(row.startsWith('-') || row.startsWith('•') ? row : `- ${row}`);
      }
      lines.push('');
    }
    const notesText = formatReportedPValues(stripForbiddenBrackets(slide.notes))
      .trim();
    if (notesText) {
      lines.push('### 四段式评委追问防守备注');
      for (const row of notesText.split(/\r?\n/u).map(s => s.trim()).filter(Boolean)) {
        lines.push(`- ${row}`);
      }
      lines.push('');
    }
  });
  return lines.join('\n');
}

export async function buildDefenseScriptDocx(
  reportTitle: string,
  items: readonly QaDefenseItem[],
): Promise<Blob> {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');
  const cleanTitle = stripForbiddenBrackets(reportTitle || '调研报告').trim() || '调研报告';
  const docHeadingText = `${cleanTitle} · 竞赛答辩问辩手卡与应答口径稿`;
  const children: InstanceType<typeof Paragraph>[] = [
    new Paragraph({
      text: docHeadingText,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `生成时间：${new Date().toLocaleString('zh-CN')} · 共 ${items.length} 道高频答辩预案`, color: '475569', size: 20 }),
      ],
    }),
  ];

  items.forEach((item, idx) => {
    children.push(
      new Paragraph({ text: `问题 ${idx + 1} · ${stripForbiddenBrackets(item.question)}`, heading: HeadingLevel.HEADING_1 }),
      new Paragraph({
        children: [
          new TextRun({ text: '依据来源：', bold: true }),
          new TextRun({
            text: item.sourceMode === 'report_hit'
              ? `已关联报告原文（${item.hits.map(h => stripForbiddenBrackets(h.sectionTitle)).join('、')}）`
              : '报告暂未详述（采用通用科研方法与外部资料补充应答）',
          }),
        ],
      }),
    );
    if (item.hits.length) {
      for (const hit of item.hits.slice(0, 2)) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `原文定位（${stripForbiddenBrackets(hit.sectionTitle)}）：`, bold: true, color: 'B91C1C' }),
              new TextRun({ text: stripForbiddenBrackets(hit.text) }),
            ],
          }),
        );
      }
    }
    children.push(
      new Paragraph({
        children: [new TextRun({ text: '推荐现场回答口径：', bold: true }), new TextRun({ text: stripForbiddenBrackets(item.answerDraft) })],
      }),
      new Paragraph({
        children: [new TextRun({ text: '追问防线提示：', bold: true }), new TextRun({ text: stripForbiddenBrackets(item.followUpTip) })],
      }),
    );
  });

  const doc = new Document({
    creator: '',
    lastModifiedBy: '',
    title: docHeadingText,
    description: '竞赛答辩问辩手卡与应答口径稿（匿名脱敏版）',
    sections: [{ children }],
  });
  const buf = await Packer.toArrayBuffer(doc);
  return new Blob([new Uint8Array(buf)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ───────── 3. National-Award Quick Questionnaire Workshop ───────── */

const DOUBLE_BARREL_SPLIT_RE = /\s*(?:与|和|及|、|\/|并且|以及|同时|兼顾)\s*/u;
const STEM_JARGON_CLEAN_MAP: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:UTAUT2?|TAM2?|TPB|SERVQUAL|SERVPERF|fsQCA|PSM|DID|SEM|CFA|EFA|SHAP|KMO|AVE|CR|VIF|OLS|Logit)\b/giu, ''],
  [/\bNPC\b/giu, '角色互动'],
  [/\bAI\b/gu, '智能工具'],
  [/\bWTP\b/giu, '支付意愿'],
];

function sanitizeRespondentPhrase(raw: string): string {
  let text = stripForbiddenBrackets(raw)
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/“|”|"/gu, '')
    .trim();
  for (const [pattern, replacement] of STEM_JARGON_CLEAN_MAP) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/gu, '').trim();
}

function decomposeConstructFacets(rawDim: string, targetCount: number): string[] {
  const parts = rawDim
    .replace(/[（(][^）)]*[）)]/gu, '')
    .split(DOUBLE_BARREL_SPLIT_RE)
    .map(sanitizeRespondentPhrase)
    .filter(p => p.length >= 2);
  const primary = parts[0] || sanitizeRespondentPhrase(rawDim) || '服务体验表现';
  if (targetCount <= 1) return [primary];

  const templates = [
    parts[0] ? `${parts[0]}日常实际表现` : `${primary}实际表现`,
    parts[1] ? `${parts[1]}稳定可靠程度` : `${primary}流程顺畅程度`,
    parts[2] ? `${parts[2]}清晰合理程度` : `${primary}符合预期程度`,
  ];
  return templates.slice(0, targetCount);
}

const QUICK_WILLINGNESS_FACET_RE = /意愿|意向|倾向|留存|推荐|复购|重游|支持度|忠诚度/u;

function buildQuickLikertStem(facet: string, dimIdx: number, facetIdx: number, reverse: boolean): string {
  if (reverse) {
    if (QUICK_WILLINGNESS_FACET_RE.test(facet)) {
      return `在实际权衡后，我目前在“${facet}”方面仍存在明显顾虑。`;
    }
    return `在实际体验过程中，“${facet}”方面的表现常常令我感到不便。`;
  }
  if (/推荐/u.test(facet)) {
    const recTemplates = [
      `结合近期的实际接触体验，我愿意主动向身边熟人分享推荐，具有较强的“${facet}”。`,
      `综合过往实际使用感受，我更倾向于向亲友优先推荐该对象，体现出较高的“${facet}”。`,
      `在同类生活场景中，我乐于向身边同伴传递正向口碑，保持稳定的“${facet}”。`,
    ];
    return recTemplates[facetIdx % recTemplates.length];
  }
  if (QUICK_WILLINGNESS_FACET_RE.test(facet)) {
    const intentTemplates = [
      `在未来类似生活场景中，我对该对象保持着持续稳定的“${facet}”。`,
      `相比同类备选方案，我在后续使用上对本次调研对象具有更高的“${facet}”。`,
      `即便短期优惠有所调整，我依然维持较强的“${facet}”。`,
    ];
    return intentTemplates[facetIdx % intentTemplates.length];
  }
  const agreeTemplates = [
    `回想近期实际接触经历，该对象在“${facet}”方面的具体表现符合我的日常预期。`,
    `在实际使用场景中，我能够切身感受到该对象在“${facet}”上的规范保障。`,
    `相比同类日常选择，本次调研对象在“${facet}”方面的实际水准令我认可。`,
    `在最近几次接触过程中，该对象在“${facet}”环节的运行保持稳定顺畅。`,
    `从个人真实使用感受出发，我认为该对象在“${facet}”方面做到了清晰可靠。`,
  ];
  return agreeTemplates[(dimIdx + facetIdx) % agreeTemplates.length];
}

export const NATIONAL_AWARD_ANONYMOUS_PREAMBLE =
  '您好！我们是开展本次专题调研的市场调查课题组，旨在客观了解受访群体的真实体验感受与改进建议。本问卷面向符合目标范围的受访者开展，预计占用您约 3 至 5 分钟时间。依据《中华人民共和国统计法》相关规定，本次调查严格实行匿名制，无需填写姓名、学号、手机号或具体住址等个人身份信息；全部题目无对错之分，数据仅用于总体聚合统计分析，请您依据真实情况自愿作答。感谢您的支持！';

export function buildQuickQuestionnaire(params: {
  title: string;
  objective: string;
  population: string;
  groupQuestion: string;
  groupChoices: string[];
  dimensions: string[];
  includeAttentionCheck?: boolean;
  includeScreening?: boolean;
  includeReverseItem?: boolean;
  itemsPerDimension?: 1 | 2 | 3;
}): Questionnaire {
  const base = newQuestionnaire();
  const questions: DesignQuestion[] = [];
  const dims = (params.dimensions.length ? params.dimensions : ['服务响应效率', '场景环境体验', '价格规则透明度']).slice(0, 8);
  const perDim = params.itemsPerDimension && params.itemsPerDimension >= 2 ? Math.min(3, Math.floor(params.itemsPerDimension)) : 1;
  const insertDedicatedScreening =
    params.includeScreening === true || (params.includeScreening !== false && (dims.length * perDim >= 4));
  const screenCondition = insertDedicatedScreening ? { questionId: 'quick-screen', codes: ['1', '2'] } : null;

  if (insertDedicatedScreening) {
    questions.push({
      ...newQuestion('quick-screen', `Q${questions.length + 1}`),
      text: '请问您在过去六个月内对本次调查关注的相关产品或服务是否有过实际接触经历？',
      type: 'single',
      required: true,
      source: '极简问卷工坊生成',
      choices: [
        { code: '1', label: '经常接触或实际使用过' },
        { code: '2', label: '偶尔接触或有所了解' },
        { code: '3', label: '从未听说或完全不了解（结束作答）' },
      ],
      min: null,
      max: null,
      purpose: 'screening',
      analysis: 'routing',
      researchQuestion: '识别符合目标总体纳入边界的合格受访个体并过滤零认知样本',
      construct: '目标经历前置甄别',
      decisionUse: '卷首筛选适格受访者，对选择编码 3 的非目标样本礼貌终止作答',
    });
  }

  questions.push({
    ...newQuestion('quick-q1', `Q${questions.length + 1}`),
    text: params.groupQuestion.trim() || '您目前所属的主要受访群体类别是？',
    type: 'single',
    required: true,
    source: '极简问卷工坊生成',
    choices: (params.groupChoices.length >= 2 ? params.groupChoices : ['高频体验群体', '低频体验群体']).map((label, idx) => ({
      code: String(idx + 1),
      label: label.trim() || `分组选项${idx + 1}`,
    })),
    min: null,
    max: null,
    purpose: insertDedicatedScreening ? 'background' : 'screening',
    analysis: 'comparison',
    researchQuestion: '不同特征受访群体在核心感知评价与持续意向上是否存在显著差异？',
    construct: '受访者分组特征',
    decisionUse: '用于分层配额结构核对与多组异质性差异比较分析',
    condition: screenCondition ? { ...screenCondition, codes: [...screenCondition.codes] } : null,
  });

  const enableReverse = params.includeReverseItem === true && dims.length >= 4;
  let reverseDimIdx = -1;
  if (enableReverse) {
    for (let idx = dims.length - 1; idx >= 0; idx -= 1) {
      if (!QUICK_WILLINGNESS_FACET_RE.test(dims[idx])) {
        reverseDimIdx = idx;
        break;
      }
    }
    if (reverseDimIdx < 0) reverseDimIdx = dims.length - 2;
  }

  dims.forEach((dim, i) => {
    const cleanDim = stripForbiddenBrackets(dim.trim()) || `核心评价维度${i + 1}`;
    const facets = decomposeConstructFacets(cleanDim, perDim);
    facets.forEach((facet, fIdx) => {
      const qNum = questions.length + 1;
      const itemId = perDim === 1 ? `quick-q${i + 2}` : `quick-q${i + 2}-${fIdx + 1}`;
      const isReverse = enableReverse && i === reverseDimIdx && fIdx === facets.length - 1;
      questions.push({
        ...newQuestion(itemId, `Q${qNum}`),
        text: buildQuickLikertStem(facet, i, fIdx, isReverse),
        type: 'likert',
        required: true,
        source: '极简问卷工坊生成',
        choices: [],
        min: 1,
        max: 5,
        minLabel: '非常不同意',
        maxLabel: '非常同意',
        reverse: isReverse,
        purpose: 'research',
        analysis: 'measurement',
        researchQuestion: `${cleanDim}与整体满意度及持续意愿的边际净关联强度如何？`,
        construct: cleanDim,
        decisionUse: '进入潜变量信效度检验、多元回归与重要性表现象限优先序分析',
        condition: screenCondition ? { ...screenCondition, codes: [...screenCondition.codes] } : null,
      });
    });
  });

  if (params.includeAttentionCheck !== false) {
    questions.push({
      ...newQuestion('quick-attn', `Q${questions.length + 1}`),
      text: '为确认页面显示完整，本题请直接选择“比较同意”（4 分）。',
      type: 'likert',
      required: true,
      source: '极简问卷工坊生成',
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不同意',
      maxLabel: '非常同意',
      purpose: 'background',
      analysis: 'description',
      researchQuestion: '识别未认真阅读题干的规律作答或直线勾选低质量答卷',
      construct: '作答注意力质控',
      decisionUse: '数据清洗阶段剔除未按指定分值作答的无效问卷',
      condition: screenCondition ? { ...screenCondition, codes: [...screenCondition.codes] } : null,
    });
  }

  const nextVarIdx = questions.length + 1;
  questions.push({
    ...newQuestion('quick-overall', `Q${nextVarIdx}`),
    text: '总体而言，您对本次调查对象的整体满意度评价如何？',
    type: 'likert',
    required: true,
    source: '极简问卷工坊生成',
    choices: [],
    min: 1,
    max: 5,
    minLabel: '非常不满意',
    maxLabel: '非常满意',
    purpose: 'research',
    analysis: 'association',
    researchQuestion: '受访者整体满意度分布与关键感知维度的条件关联程度如何？',
    construct: '总体满意度',
    decisionUse: '作为回归分析与路径关联检验的核心结果变量',
    condition: screenCondition ? { ...screenCondition, codes: [...screenCondition.codes] } : null,
  });

  const cleanTitle = stripForbiddenBrackets(params.title.trim()) || '专题实证调查问卷';
  const cleanObjective =
    stripForbiddenBrackets(params.objective.trim()).replace(/驱动效应|直接驱动|边际.{0,2}驱动强度/gu, '条件关联强度') ||
    '探究各核心感知维度与受访者整体满意度及持续意向的条件关联关系';

  return parseQuestionnaire(JSON.stringify({
    ...base,
    title: cleanTitle,
    objective: cleanObjective,
    population: stripForbiddenBrackets(params.population.trim()) || '目标区域适格常住受访群体',
    geography: '重点抽样覆盖目标街道与社区样本点',
    period: '近六个月实际接触与使用周期',
    recruitment: '多阶段分层配额抽样结合线下拦截与线上匿名核验采集',
    introduction: NATIONAL_AWARD_ANONYMOUS_PREAMBLE,
    pilotNotes: '正式施测前先行发放 35 至 50 份小样本预试答卷，核验前置甄别跳题、CITC 净化阈值与量表内部一致性。',
    questions,
  }));
}

/* ───────── 4. Visual Image Workshop & Metering Architecture ───────── */

export type StudioImagePreset = 'cover' | 'frame' | 'mascot' | 'avatar' | 'illustration';

export interface ImagePricingPlan {
  id: string;
  name: string;
  billing: string;
  quota: string;
  features: string[];
}

export const IMAGE_PRICING_PLANS: readonly ImagePricingPlan[] = [
  {
    id: 'free-sandbox',
    name: '科研体验版（当前本地矢量渲染）',
    billing: '免费 / 零外部接口扣费',
    quota: '无限次矢量封面、框饰、徽章与成员头像合成',
    features: ['纯本地矢量无损渲染', '一键套用 Word / LaTeX / 报告主题色', '零密钥外传风险'],
  },
  {
    id: 'pay-per-gen',
    name: '按次生图点数包（商业化接入规划）',
    billing: '¥0.20 / 次（高清科研封面/写实配图）',
    quota: '按实际后端回执用量扣减，超时未落账不扣费',
    features: ['接入多模态生图服务通道', '支持画面描述润色与参考图重绘', '自动留存高清 PNG 与水印版'],
  },
  {
    id: 'pro-subscription',
    name: '竞赛团队订阅版（后期会员体系）',
    billing: '¥39 / 月 或 ¥128 / 赛季（6 人团队共享）',
    quota: '每月 200 次高清生图 + 全套国奖排版特权 + 问辩库',
    features: ['6 人协作席位与实时在线房间', '团队共享素材资产库与自定义团队徽章', '优先高速渲染通道'],
  },
];

export const IP_STRATEGY_BLUEPRINT = {
  brandName: '证见 · EVI-X（Evidence + X）',
  coreArchetype: '双视觉图腾体系，“棱镜罗盘”×“獬豸九门方印”',
  mascotPersona: '“见见（X-Scout）”与“守印官（Xiejian）”，前者化身学术探索领航员，对应文献探索与词云挖掘；后者守卫数据真实性红线与计算溯源（杜绝编造数字）。',
  stagesToIpMapping: [
    '在问题破局期触发“棱镜罗盘”矢量微标，寓意从繁杂舆论中折射真问题；',
    '在拟稿审校期由机械打字工作站呈现铅字实时击键，赋予调研人“主编监制”的仪式感；',
    '在核验与答辩期由獬豸守印官盖下证据防伪印鉴，形成评审最信任的“零造假、全可溯源”差异化心智。',
  ],
  monetizationHooks: [
    '提供队员专属 6 款可交互“证见勋章”动态头像框与答辩幻灯片专属水印角标；',
    '提供决赛答辩定制手卡与海报视觉套件一键打包输出。',
  ],
} as const;

function sanitizeSvgDisplayLabel(raw: string, maxLen: number): string {
  return stripForbiddenBrackets(raw)
    .replace(/[<>&"']/gu, '')
    .replace(/\bon[a-z]+\s*=/giu, '')
    .replace(/\b(?:script|javascript|foreignObject)\b/giu, '')
    .trim()
    .slice(0, maxLen);
}

function wrapStudioSvgLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const chars = Array.from(clean);
  if (chars.length <= maxCharsPerLine) return [clean];
  const lines: string[] = [];
  let cursor = 0;
  while (cursor < chars.length && lines.length < maxLines) {
    const remaining = chars.length - cursor;
    if (lines.length === maxLines - 1) {
      const slice = chars.slice(cursor, cursor + maxCharsPerLine);
      lines.push(remaining > maxCharsPerLine ? `${slice.slice(0, -1).join('')}…` : slice.join(''));
      break;
    }
    const targetEnd = Math.min(chars.length, cursor + maxCharsPerLine);
    let breakAt = targetEnd;
    for (let i = targetEnd; i > cursor + Math.floor(maxCharsPerLine * 0.55); i--) {
      if (/[：:，,、；;—–\-\s与及和的]/u.test(chars[i - 1])) {
        breakAt = i;
        break;
      }
    }
    lines.push(chars.slice(cursor, breakAt).join('').trim());
    cursor = breakAt;
  }
  return lines.filter(Boolean);
}

export function generateProceduralStudioSvg(params: {
  preset: StudioImagePreset;
  prompt: string;
  accentHex?: string;
  seedLabel?: string;
}): string {
  const accent = /^#[0-9A-Fa-f]{6}$/.test(params.accentHex ?? '') ? params.accentHex!.toUpperCase() : '#0F766E';
  const maxTitleLen = params.preset === 'cover' || params.preset === 'illustration' ? 42 : 26;
  const title = sanitizeSvgDisplayLabel(params.prompt.trim() || '证见科研视觉矢量资产', maxTitleLen) || '证见科研视觉矢量资产';
  const sub = sanitizeSvgDisplayLabel(params.seedLabel || '证见科研视觉矢量底稿', 36) || '证见科研视觉矢量底稿';
  const gold = '#C59B57';
  const slateInk = '#162433';
  const mutedInk = '#475569';

  if (params.preset === 'avatar') {
    const hash = [...title].reduce((a, c) => (a * 33 + c.charCodeAt(0)) % 360, 17);
    const monogram = Array.from(title).find(ch => /[\u4e00-\u9fffA-Za-z0-9]/u.test(ch)) ?? '证';
    const rot = (hash % 4) * 15;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
      <title>${title}</title>
      <rect x="4" y="4" width="232" height="232" rx="116" fill="#FCFAF5" stroke="${accent}" stroke-width="4.5"/>
      <circle cx="120" cy="120" r="106" fill="${accent}" fill-opacity="0.06" stroke="${gold}" stroke-opacity="0.55" stroke-width="1.2"/>
      <circle cx="120" cy="108" r="64" fill="none" stroke="${accent}" stroke-opacity="0.24" stroke-width="1.4"/>
      <g transform="rotate(${rot} 120 108)">
        <polygon points="120,46 164,64 182,108 164,152 120,170 76,152 58,108 76,64" fill="#FFFFFF" fill-opacity="0.92" stroke="${accent}" stroke-width="2.4"/>
        <polygon points="120,58 156,108 120,158 84,108" fill="${accent}" fill-opacity="0.14" stroke="${gold}" stroke-width="1.4"/>
      </g>
      <circle cx="120" cy="108" r="34" fill="${accent}" fill-opacity="0.92"/>
      <circle cx="120" cy="108" r="29" fill="none" stroke="${gold}" stroke-opacity="0.72" stroke-width="1.1"/>
      <text x="120" y="121" text-anchor="middle" fill="#FCFAF5" style="font-size:34px;font-family:'Noto Serif SC','Songti SC','SimSun',serif;font-weight:700">${monogram}</text>
      <rect x="44" y="184" width="152" height="28" rx="14" fill="${slateInk}"/>
      <text x="120" y="203" text-anchor="middle" fill="#FCFAF5" style="font-size:12.5px;font-family:'Microsoft YaHei',sans-serif;font-weight:700">${title.slice(0, 8)}</text>
    </svg>`;
  }

  if (params.preset === 'mascot') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="320" viewBox="0 0 420 320">
      <title>${title}</title>
      <rect x="2" y="2" width="416" height="316" rx="18" fill="#FCFAF5" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.6"/>
      <rect x="14" y="14" width="392" height="292" rx="12" fill="none" stroke="${gold}" stroke-opacity="0.48" stroke-width="1"/>
      <path d="M26 42 V26 H42 M378 26 H394 V42 M26 278 V294 H42 M378 294 H394 V278" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="square"/>
      <circle cx="210" cy="136" r="88" fill="${accent}" fill-opacity="0.06" stroke="${accent}" stroke-opacity="0.28" stroke-width="1.4"/>
      <circle cx="210" cy="136" r="72" fill="none" stroke="${gold}" stroke-opacity="0.62" stroke-width="1.1"/>
      <line x1="210" y1="36" x2="210" y2="54" stroke="${accent}" stroke-width="2.2"/>
      <line x1="210" y1="218" x2="210" y2="236" stroke="${accent}" stroke-width="2.2"/>
      <line x1="110" y1="136" x2="128" y2="136" stroke="${accent}" stroke-width="2.2"/>
      <line x1="292" y1="136" x2="310" y2="136" stroke="${accent}" stroke-width="2.2"/>
      <polygon points="210,56 268,94 268,178 210,216 152,178 152,94" fill="#FFFFFF" stroke="${accent}" stroke-width="2.6"/>
      <polygon points="210,66 254,136 210,206 166,136" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="1.8"/>
      <polygon points="210,66 254,136 210,136" fill="${accent}" fill-opacity="0.34"/>
      <polygon points="210,206 166,136 210,136" fill="${gold}" fill-opacity="0.32"/>
      <rect x="196" y="122" width="28" height="28" rx="4" transform="rotate(45 210 136)" fill="${accent}" stroke="#FCFAF5" stroke-width="2.4"/>
      <circle cx="210" cy="136" r="5" fill="${gold}"/>
      <rect x="66" y="250" width="288" height="36" rx="18" fill="${slateInk}"/>
      <rect x="70" y="254" width="280" height="28" rx="14" fill="none" stroke="${gold}" stroke-opacity="0.5" stroke-width="0.9"/>
      <text x="210" y="273" text-anchor="middle" fill="#FCFAF5" style="font-size:13px;font-family:'Microsoft YaHei',sans-serif;font-weight:700">${title.slice(0, 18)}</text>
    </svg>`;
  }

  if (params.preset === 'frame') {
    // True A4 portrait (1240x1754) transparent-center editorial page frame respecting FRAME_CLEAR_ZONES_MM
    // Clear body core: x in [170..1070], y in [132..1622]; clear page-number zone: x in [472..768], y in [1630..1730].
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754" viewBox="0 0 1240 1754">
      <title>${title}</title>
      <desc>${sub}</desc>
      <g fill="none">
        <line x1="68" y1="68" x2="1172" y2="68" stroke="${accent}" stroke-width="3.2" stroke-opacity="0.88"/>
        <line x1="82" y1="80" x2="1158" y2="80" stroke="${gold}" stroke-width="1.5" stroke-opacity="0.8"/>
        <line x1="68" y1="68" x2="68" y2="1686" stroke="${accent}" stroke-width="1.4" stroke-opacity="0.38"/>
        <line x1="1172" y1="68" x2="1172" y2="1686" stroke="${accent}" stroke-width="1.4" stroke-opacity="0.38"/>
        <line x1="68" y1="1686" x2="452" y2="1686" stroke="${accent}" stroke-width="2.4" stroke-opacity="0.72"/>
        <line x1="788" y1="1686" x2="1172" y2="1686" stroke="${accent}" stroke-width="2.4" stroke-opacity="0.72"/>
        <line x1="82" y1="1674" x2="442" y2="1674" stroke="${gold}" stroke-width="1.2" stroke-opacity="0.65"/>
        <line x1="798" y1="1674" x2="1158" y2="1674" stroke="${gold}" stroke-width="1.2" stroke-opacity="0.65"/>
        <path d="M68 128 V68 H138 M84 114 V84 H122" stroke="${accent}" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M1172 128 V68 H1102 M1156 114 V84 H1118" stroke="${accent}" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M68 1626 V1686 H138 M84 1640 V1670 H122" stroke="${accent}" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M1172 1626 V1686 H1102 M1156 1640 V1670 H1118" stroke="${accent}" stroke-width="3.2" stroke-linecap="square"/>
        <polygon points="104,96 112,104 104,112 96,104" fill="${gold}" fill-opacity="0.88"/>
        <polygon points="1136,96 1144,104 1136,112 1128,104" fill="${gold}" fill-opacity="0.88"/>
        <polygon points="104,1642 112,1650 104,1658 96,1650" fill="${gold}" fill-opacity="0.88"/>
        <polygon points="1136,1642 1144,1650 1136,1658 1128,1650" fill="${gold}" fill-opacity="0.88"/>
      </g>
    </svg>`;
  }

  if (params.preset === 'cover') {
    // True A4 portrait (1240x1754) editorial cover with wrapped typography & lower-half architectural contour geometry
    const titleLines = wrapStudioSvgLines(title, 12, 3);
    const titleSize = titleLines.length >= 3 ? 52 : titleLines.some(l => Array.from(l).length > 10) ? 58 : 66;
    const titleLineHeight = Math.round(titleSize * 1.42);
    const titleStartY = 390;
    const titleMarkup = titleLines
      .map(
        (line, idx) =>
          `<text x="128" y="${titleStartY + idx * titleLineHeight}" fill="${slateInk}" style="font-size:${titleSize}px;font-family:'Noto Serif SC','Source Han Serif SC','Songti SC','SimSun',serif;font-weight:700">${line}</text>`,
      )
      .join('\n      ');
    const subY = titleStartY + titleLines.length * titleLineHeight + 48;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754" viewBox="0 0 1240 1754">
      <title>${title}</title>
      <rect width="1240" height="1754" fill="#FCFAF5"/>
      <rect x="0" y="960" width="1240" height="794" fill="${accent}" fill-opacity="0.045"/>
      <rect x="0" y="1180" width="1240" height="574" fill="${accent}" fill-opacity="0.04"/>
      <g stroke="${accent}" stroke-opacity="0.11" stroke-width="1">
        <line x1="128" y1="88" x2="128" y2="1666"/>
        <line x1="620" y1="88" x2="620" y2="1666"/>
        <line x1="1112" y1="88" x2="1112" y2="1666"/>
        <line x1="76" y1="920" x2="1164" y2="920"/>
      </g>
      <line x1="76" y1="88" x2="1164" y2="88" stroke="${accent}" stroke-width="4.5"/>
      <line x1="76" y1="100" x2="1164" y2="100" stroke="${gold}" stroke-width="1.6"/>
      <path d="M76 146 V88 H144 M1164 146 V88 H1096 M76 1608 V1666 H144 M1164 1608 V1666 H1096" fill="none" stroke="${accent}" stroke-width="3"/>
      <rect x="128" y="264" width="108" height="8" rx="4" fill="${accent}"/>
      <rect x="248" y="264" width="32" height="8" rx="4" fill="${gold}"/>
      ${titleMarkup}
      <line x1="128" y1="${subY - 28}" x2="368" y2="${subY - 28}" stroke="${gold}" stroke-width="2.2"/>
      <text x="128" y="${subY + 14}" fill="${mutedInk}" style="font-size:26px;font-family:'Microsoft YaHei','Noto Sans SC',sans-serif;font-weight:500">${sub}</text>
      <g>
        <path d="M76 1320 C290 1165, 520 1425, 780 1235 C940 1118, 1065 1170, 1164 1110 L1164 1620 L76 1620 Z" fill="${accent}" fill-opacity="0.12"/>
        <path d="M76 1425 C340 1285, 595 1495, 860 1320 C1000 1228, 1095 1270, 1164 1228 L1164 1620 L76 1620 Z" fill="${accent}" fill-opacity="0.22"/>
        <path d="M76 1515 C360 1410, 665 1560, 930 1418 C1030 1364, 1105 1388, 1164 1358 L1164 1620 L76 1620 Z" fill="${accent}" fill-opacity="0.82"/>
        <path d="M76 1265 C300 1110, 525 1360, 785 1175 C945 1062, 1065 1112, 1164 1052" fill="none" stroke="${gold}" stroke-width="3"/>
        <path d="M76 1215 C310 1075, 535 1315, 795 1130 C950 1020, 1068 1068, 1164 1012" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.6"/>
        <rect x="850" y="998" width="224" height="476" rx="4" fill="${slateInk}" fill-opacity="0.06" stroke="${accent}" stroke-opacity="0.28" stroke-width="1.4"/>
        <circle cx="785" cy="1175" r="9" fill="${gold}" stroke="#FCFAF5" stroke-width="3"/>
        <circle cx="385" cy="1238" r="7" fill="${accent}" stroke="#FCFAF5" stroke-width="2.5"/>
      </g>
      <line x1="76" y1="1666" x2="1164" y2="1666" stroke="${slateInk}" stroke-opacity="0.55" stroke-width="2"/>
    </svg>`;
  }

  // 'illustration' preset: refined landscape editorial diagram/concept sheet (no dashed box, zero promotional slogan)
  const illLines = wrapStudioSvgLines(title, 18, 2);
  const illTitleMarkup = illLines
    .map(
      (line, idx) =>
        `<text x="64" y="${122 + idx * 42}" fill="${slateInk}" style="font-size:30px;font-family:'Noto Serif SC','Microsoft YaHei',sans-serif;font-weight:700">${line}</text>`,
    )
    .join('\n    ');
  const illSubY = 122 + illLines.length * 42 + 12;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
    <title>${title}</title>
    <rect width="900" height="600" rx="14" fill="#FCFAF5" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
    <rect x="20" y="20" width="860" height="560" rx="8" fill="none" stroke="${gold}" stroke-opacity="0.42" stroke-width="1.2"/>
    <g stroke="${accent}" stroke-opacity="0.09" stroke-width="1">
      <line x1="64" y1="250" x2="836" y2="250"/>
      <line x1="64" y1="340" x2="836" y2="340"/>
      <line x1="64" y1="430" x2="836" y2="430"/>
      <line x1="64" y1="520" x2="836" y2="520"/>
    </g>
    <rect x="64" y="58" width="92" height="6" rx="3" fill="${accent}"/>
    <rect x="166" y="58" width="24" height="6" rx="3" fill="${gold}"/>
    ${illTitleMarkup}
    <text x="64" y="${illSubY}" fill="${mutedInk}" style="font-size:16px;font-family:'Microsoft YaHei',sans-serif">${sub}</text>
    <path d="M64 475 C210 355, 360 485, 520 355 C650 250, 755 315, 836 250 L836 520 L64 520 Z" fill="${accent}" fill-opacity="0.11"/>
    <path d="M64 475 C210 355, 360 485, 520 355 C650 250, 755 315, 836 250" fill="none" stroke="${accent}" stroke-width="3.6"/>
    <path d="M64 495 C230 430, 390 505, 555 412 C670 348, 760 390, 836 335" fill="none" stroke="${gold}" stroke-width="2.2"/>
    <circle cx="242" cy="408" r="8" fill="${accent}" stroke="#FCFAF5" stroke-width="3"/>
    <circle cx="520" cy="355" r="9" fill="${gold}" stroke="#FCFAF5" stroke-width="3"/>
    <circle cx="748" cy="296" r="8" fill="${accent}" stroke="#FCFAF5" stroke-width="3"/>
  </svg>`;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
