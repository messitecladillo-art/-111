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
  itemsPerDimension?: 1 | 2 | 3;
}): Questionnaire {
  const base = newQuestionnaire();
  const questions: DesignQuestion[] = [];
  const dims = (params.dimensions.length ? params.dimensions : ['服务响应效率', '场景环境体验', '价格规则透明度']).slice(0, 8);
  const perDim = params.itemsPerDimension && params.itemsPerDimension >= 2 ? Math.min(3, Math.floor(params.itemsPerDimension)) : 1;
  const insertDedicatedScreening =
    params.includeScreening === true || (params.includeScreening !== false && (dims.length * perDim >= 4));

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
  });

  dims.forEach((dim, i) => {
    const cleanDim = stripForbiddenBrackets(dim.trim()) || `核心评价维度${i + 1}`;
    const facets = decomposeConstructFacets(cleanDim, perDim);
    facets.forEach((facet, fIdx) => {
      const qNum = questions.length + 1;
      const itemId = perDim === 1 ? `quick-q${i + 2}` : `quick-q${i + 2}-${fIdx + 1}`;
      questions.push({
        ...newQuestion(itemId, `Q${qNum}`),
        text: `请评价您在实际接触过程中对“${facet}”的满意程度：`,
        type: 'likert',
        required: true,
        source: '极简问卷工坊生成',
        choices: [],
        min: 1,
        max: 5,
        minLabel: '非常不满意',
        maxLabel: '非常满意',
        purpose: 'research',
        analysis: 'measurement',
        researchQuestion: `${cleanDim}与整体满意度及持续意愿的边际净关联强度如何？`,
        construct: cleanDim,
        decisionUse: '进入潜变量信效度检验、多元回归与重要性表现象限优先序分析',
      });
    });
  });

  if (params.includeAttentionCheck !== false) {
    questions.push({
      ...newQuestion('quick-attn', `Q${questions.length + 1}`),
      text: '为确认页面显示完整，本题请直接选择“比较满意”（4 分）。',
      type: 'likert',
      required: true,
      source: '极简问卷工坊生成',
      choices: [],
      min: 1,
      max: 5,
      minLabel: '非常不满意',
      maxLabel: '非常满意',
      purpose: 'background',
      analysis: 'description',
      researchQuestion: '识别未认真阅读题干的规律作答或直线勾选低质量答卷',
      construct: '作答注意力质控',
      decisionUse: '数据清洗阶段剔除未按指定分值作答的无效问卷',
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

export function generateProceduralStudioSvg(params: {
  preset: StudioImagePreset;
  prompt: string;
  accentHex?: string;
  seedLabel?: string;
}): string {
  const accent = /^#[0-9A-Fa-f]{6}$/.test(params.accentHex ?? '') ? params.accentHex!.toUpperCase() : '#0F766E';
  const title = sanitizeSvgDisplayLabel(params.prompt.trim() || '证见科研视觉矢量资产', 26) || '证见科研视觉矢量资产';
  const sub = sanitizeSvgDisplayLabel(params.seedLabel || '证见科研视觉矢量底稿', 32) || '证见科研视觉矢量底稿';

  if (params.preset === 'avatar') {
    const hash = [...title].reduce((a, c) => (a * 33 + c.charCodeAt(0)) % 360, 17);
    const bg1 = `hsl(${hash}, 62%, 92%)`;
    const fg = accent;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
      <rect width="240" height="240" rx="120" fill="${bg1}" stroke="${fg}" stroke-width="6"/>
      <circle cx="120" cy="96" r="42" fill="${fg}" fill-opacity="0.16" stroke="${fg}" stroke-width="3.5"/>
      <circle cx="105" cy="92" r="5" fill="#1E293B"/>
      <circle cx="135" cy="92" r="5" fill="#1E293B"/>
      <path d="M107 108 Q120 118 133 108" fill="none" stroke="${fg}" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M58 205 C64 156, 176 156, 182 205" fill="${fg}" fill-opacity="0.22" stroke="${fg}" stroke-width="3.5"/>
      <text x="120" y="223" text-anchor="middle" fill="#0F172A" style="font-size:13px;font-family:'Microsoft YaHei',sans-serif;font-weight:700">${title.slice(0, 8)}</text>
    </svg>`;
  }

  if (params.preset === 'mascot') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="320" viewBox="0 0 420 320">
      <rect width="420" height="320" rx="18" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>
      <circle cx="210" cy="145" r="96" fill="${accent}" fill-opacity="0.08" stroke="${accent}" stroke-width="1.5" stroke-dasharray="6 4"/>
      <polygon points="210,56 266,145 210,234 154,145" fill="#FFFFFF" stroke="${accent}" stroke-width="4"/>
      <polygon points="210,78 248,145 210,212 172,145" fill="${accent}" fill-opacity="0.18"/>
      <circle cx="210" cy="145" r="14" fill="${accent}"/>
      <rect x="76" y="256" width="268" height="34" rx="17" fill="#0F172A"/>
      <text x="210" y="278" text-anchor="middle" fill="#FFFFFF" style="font-size:13px;font-family:'Microsoft YaHei',sans-serif;font-weight:700">${title}</text>
    </svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
    <rect width="600" height="400" rx="16" fill="#FCFAF5" stroke="${accent}" stroke-width="2"/>
    <rect x="18" y="18" width="564" height="364" rx="10" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="5 5"/>
    <circle cx="480" cy="105" r="78" fill="${accent}" fill-opacity="0.08"/>
    <rect x="44" y="54" width="84" height="6" rx="3" fill="${accent}"/>
    <text x="44" y="112" fill="#0F172A" style="font-size:24px;font-family:'Microsoft YaHei',sans-serif;font-weight:700">${title}</text>
    <text x="44" y="146" fill="#475569" style="font-size:13px;font-family:'Microsoft YaHei',sans-serif">${sub}</text>
    <path d="M44 290 C150 220, 260 330, 390 245 S520 275, 556 210" fill="none" stroke="${accent}" stroke-width="3"/>
    <circle cx="150" cy="255" r="6" fill="${accent}"/>
    <circle cx="325" cy="285" r="6" fill="#B88A44"/>
    <circle cx="495" cy="240" r="6" fill="${accent}"/>
    <text x="44" y="346" fill="#64748B" style="font-size:11.5px;font-family:'Microsoft YaHei',sans-serif">证见生图工坊 · 支持一键转存素材库或接入高清生图服务</text>
  </svg>`;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
