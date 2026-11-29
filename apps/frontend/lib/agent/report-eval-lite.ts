/**
 * Lightweight, zero-heavy-dependency report illumination, provenance trace, outline plan,
 * and method/placement metadata helpers for `/agent` initial render.
 * Keeps `lib/report-benchmark.ts` (43.4 KB), `lib/report-templates.ts` (51.3 KB),
 * and `lib/report-placement.ts` out of the initial synchronous `/agent` bundle.
 */

import { createEditorContent, type EditorContent, type ReportSection } from '../editor-model.ts';
import { questionIsMapped, questionnaireIssues, type Questionnaire } from '../questionnaire.ts';
import { blueprintOutline, matchBlueprintNode, type BlueprintElement } from '../report-blueprint.ts';
import { blockLabel, reportLabels } from '../report-numbering.ts';
import { findingNeedsReview, type ResultSnapshot } from '../research-quality.ts';
import type { BenchmarkResult } from '../report-benchmark.ts';
import type { Illumination, LightCheck, ProjectView, RoomLight } from './illumination.ts';
import type { PlanSection, ReportPlan } from './report-plan.ts';
import type { Trace, TraceStep } from './provenance.ts';
import type { RoomId } from './rooms.ts';

const DEMOGRAPHIC = /性别|年龄|代际|世代|年级|学历|受教育|收入|职业|身份|专业|户籍|居住|婚姻|家庭|地区|城市|民族|政治面貌/u;
const ADVANCED_NODES: Readonly<Record<string, string>> = {
  validity: 'data.testing',
  regression: 'drivers.model',
  logistic: 'drivers.model',
  ipa: 'diagnosis.evaluation',
  cluster: 'segments.cluster',
  ahp: 'plan.priority',
  profile: 'compare.tests',
  likert: 'sample.descriptive',
  correlation: 'compare.tests',
};

export function suggestedNode(r: ResultSnapshot): string {
  if (ADVANCED_NODES[r.method]) return ADVANCED_NODES[r.method];
  switch (r.method) {
    case 'macro-trend': return 'intro.background';
    case 'summary-card': {
      const tag = `${r.id} ${r.title}`;
      if (/innovation|创新/iu.test(tag)) return 'intro.innovation';
      if (/measure|action|路径|对策|支持|干预/iu.test(tag)) return 'plan.measures';
      if (/conclusion|finding|发现|结论/iu.test(tag)) return 'conclusion.findings';
      return 'intro.significance';
    }
    case 'cooccurrence': case 'wordcloud': case 'meta': return 'intro.literature';
    case 'framework': case 'diagram': return 'design.content';
    case 'infographic': case 'bootstrap-ci': return 'sample.descriptive';
    case 'frequency': case 'numeric': return DEMOGRAPHIC.test(r.variables?.[0] ?? '') ? 'sample.profile' : 'sample.descriptive';
    case 'crosstab': case 'groups': case 'pearson': case 'spearman': case 'spearman-matrix': case 'mann-whitney': case 'interaction': case 'ab': return 'compare.tests';
    case 'alpha': case 'efa': return 'data.testing';
    case 'logit': case 'mediation': case 'cs-did': case 'did': case 'sdid': case 'rdd': case 'psm': case 'iv': case 'conformal': case 'hlm': case 'survival': return 'drivers.model';
    case 'kano': case 'topsis': return 'diagnosis.evaluation';
    case 'uplift': return 'plan.priority';
    case 'quality-control': return 'data.cleaning';
    case 'sampling-frame': return 'design.sampling';
    default: return 'sample.descriptive';
  }
}

export const METHOD_LABELS: Record<string, string> = {
  'macro-trend': '宏观背景双轴趋势图',
  'summary-card': '结构化路径与总结框架图',
  cooccurrence: '文献关键词共现聚类网络',
  wordcloud: '文献与语料关键词词云',
  framework: '研究技术路线图',
  diagram: '研究结构流程图',
  infographic: '描述性统计复合信息图',
  frequency: '频数分析',
  crosstab: '交叉分析与卡方检验',
  groups: '分组均值比较',
  numeric: '数值描述',
  pearson: 'Pearson 相关',
  spearman: 'Spearman 相关',
  'bootstrap-ci': 'Bootstrap 95% 置信区间',
  'spearman-matrix': 'Spearman 秩相关稳健矩阵',
  'mann-whitney': "Mann-Whitney U 与 Cliff's δ 非参数检验",
  alpha: '信度分析',
  efa: 'KMO 与因子适宜性',
  'quality-control': '问卷质量筛查',
  'sampling-frame': '抽样设计',
  validity: '因子分析（效度）',
  regression: '线性回归',
  logistic: 'Logistic 回归',
  logit: '二元 Logistic 回归',
  mediation: 'Bootstrap 中介效应',
  interaction: '子群异质性与调节检验',
  'cs-did': '交错多期 DID (CS-ATT)',
  conformal: 'Split Conformal 预测带',
  did: '双重差分 (DID)',
  sdid: '合成双重差分 (SDID)',
  rdd: '断点回归 (RDD)',
  hlm: '多层线性模型 (HLM)',
  uplift: '因果森林增益 (Uplift)',
  kano: 'Kano 需求属性与 Better-Worse 象限',
  psm: '倾向得分匹配 (PSM)',
  topsis: '熵权 TOPSIS 综合评价',
  iv: '工具变量二阶段最小二乘 (IV-2SLS)',
  ab: '在线/田野序贯 A/B 实验检验',
  survival: 'Kaplan-Meier 生存分析与 Log-Rank 检验',
  meta: '随机效应 Meta 合成与异质性检验',
  ipa: '重要性—表现分析（IPA）',
  cluster: '聚类分析',
  ahp: '层次分析（AHP）',
};

export const literalText = (s: string) => s.replace(/\[\[/g, '［［').replace(/\]\]/g, '］］').replace(/\$/g, '\\$');
export const captionText = (s: string) => s.replace(/\[\[/g, '［［').replace(/\]\]/g, '］］').replace(/\$/g, '＄');

export function resultPlacedLite(
  content: EditorContent,
  r: ResultSnapshot,
  fullCheck?: ((content: EditorContent, r: ResultSnapshot) => boolean) | null,
): boolean {
  if (fullCheck) return fullCheck(content, r);
  const blocks = content.report.flatMap(s => s.blocks ?? []);
  return blocks.some(b => (b.kind === 'chart' || b.kind === 'table') && b.evidenceId === r.id);
}

const HINT = /(?:写作提示\u3011|^摘要写作提示$)/mu;
export function writtenLines(text: string): string[] {
  const out: string[] = [];
  let skipping = false;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (HINT.test(line)) { skipping = true; continue; }
    if (skipping) { if (!line) skipping = false; continue; }
    if (line) out.push(line);
  }
  return out;
}

export const EMPTY_BENCHMARK_RESULT: BenchmarkResult = { score: 0, dimensions: [], checks: [] };

const TEMPLATE = createEditorContent().report.map(s => [s.title, s.body] as const);
export function reportWritten(content: EditorContent): boolean {
  return content.report.length !== TEMPLATE.length
    || content.report.some((s, i) => s.title !== TEMPLATE[i][0] || s.body !== TEMPLATE[i][1] || (s.blocks?.length ?? 0) > 0);
}

const frameGroup = (resultId: string): string | null => /^sampling-frame-([0-9a-f]{8})-[0-9a-f]{16}$/.exec(resultId)?.[1] ?? null;
const share = (checks: LightCheck[]) => checks.length ? checks.filter(c => c.passed).length / checks.length : 0;

function designLight(d: Questionnaire | null): RoomLight {
  const n = d?.questions.length ?? 0, asked = d?.questions.filter(q => q.text.trim()).length ?? 0;
  const check = (id: string, passed: boolean, label: string, detail: string): LightCheck => ({ id: `design.${id}`, room: 'design', go: 'design', label, passed, detail });
  if (!d || !asked) return { room: 'design', score: 0, summary: '还没有题目', checks: [check('questions', false, '问卷还没有题目', '在问卷设计里写下第一道题，或从选题诊断带入草稿。')] };
  const blockers = questionnaireIssues(d).filter(i => i.level === 'blocker').length, mapped = d.questions.filter(questionIsMapped).length;
  const framed = !!d.objective.trim() && !!d.population.trim();
  const checks = [
    check('questions', true, `问卷已有 ${asked} 道题${asked < n ? `，另有 ${n - asked} 道未写题干` : ''}`, d.title.trim() ? `《${d.title.trim()}》` : '问卷尚未命名'),
    check('blockers', !blockers, blockers ? `${blockers} 处阻断问题` : '没有阻断问题', blockers ? '题干、编码、选项或跳题有错，回收前必须改正。' : '题干、编码、选项与跳题都能通过检查。'),
    check('mapped', mapped === n, mapped === n ? '每道题都对应研究问题与分析计划' : `${n - mapped} 道题没有对应研究问题或分析计划`, `${mapped} / ${n} 道题已映射。`),
    check('frame', framed, framed ? '写明了决策目标与调查对象' : '决策目标或调查对象还没写', framed ? d.population.trim() : '目标与对象决定了抽样框和结论的外推边界。'),
  ];
  return { room: 'design', score: share(checks), checks, summary: `${asked} 道题${blockers ? ` · ${blockers} 处阻断` : ''}` };
}

function samplingLight(view: ProjectView): RoomLight {
  const results = view.report?.quality?.results ?? [];
  const placed = new Set((view.report?.report ?? []).flatMap(s => (s.blocks ?? []).map(b => b.evidenceId)));
  const latest = new Map<string, (typeof results)[number]>(), legacy: (typeof results)[number][] = [];
  for (const r of results) if (r.method === 'sampling-frame' && placed.has(r.id)) {
    const group = frameGroup(r.id);
    if (group) { latest.delete(group); latest.set(group, r); } else legacy.push(r);
  }
  const frames = [...latest.values(), ...legacy];
  const clashing = legacy.filter(r => frames.filter(f => f.title === r.title).length > 1).length;
  const check = (id: string, passed: boolean, label: string, detail: string, go: RoomId = 'sampling'): LightCheck => ({ id: `sampling.${id}`, room: 'sampling', go, label, passed, detail });
  if (!frames.length) return { room: 'sampling', score: 0, summary: '方案还没写进报告', checks: [check('frame', false, '抽样方案还没写进报告', '在抽样设计里定好分阶段方案，一键插入报告的调查方案章节；写进报告的方案才算证据。')] };
  const planned = frames.map(r => r.metrics.find(m => m.label === '计划有效样本')?.value ?? 0);
  const total = planned.reduce((sum, v) => sum + v, 0), stated = planned.every(v => v > 0);
  const nonProbability = frames.filter(r => r.warnings.some(w => /不是概率样本/u.test(w))).length;
  const data = view.dataset;
  const screening = data ? results.findLast(r => r.method === 'quality-control' && r.sourceHash === data.hash) : undefined;
  const effective = data?.screened ? data.rows : screening ? screening.n : null;
  const reach = clashing ? check('reach', false, '同名抽样框待厘清，暂不核对回收', '厘清同名的旧抽样框后，再按有效份数核对计划样本量。')
    : effective !== null
    ? check('reach', stated && effective >= total, effective >= total ? `有效 ${effective} 份，达到计划的 ${total} 份` : `有效 ${effective} 份，未达计划的 ${total} 份`,
      effective < total ? '补充回收，或在报告中说明样本不足对估计精度的影响。' : data?.screened ? '有效份数取自已经质量控制的数据。' : '有效份数取自为这份数据登记的质量控制结果。')
    : view.dataset ? check('reach', false, `回收 ${view.dataset.rows} 行，有效份数待质量控制`, '原始行数不等于有效答卷，请在数据分析里筛除无效答卷并登记质量控制结果后再核对计划。', 'analysis')
    : check('reach', false, '还没有回收数据可对照计划', '在数据分析里载入回收数据并完成质量控制后，按有效份数核对计划样本量。', 'analysis');
  const checks = [
    check('frame', true, `报告写入了 ${frames.length} 个抽样框`, frames.map(r => r.title).join('、')),
    ...(clashing ? [check('distinct', false, `${clashing} 个旧抽样框与其他抽样框同名`, '它们写于抽样框带群体标识之前，无法判断是同一群体的修订还是不同群体。在抽样设计里重新写入一次报告，并删去报告里旧的抽样框表格。')] : []),
    check('size', stated, stated ? `计划有效样本共 ${total} 份${clashing ? '（含同名旧抽样框，可能重复）' : ''}` : '有抽样框没写计划有效样本量', '样本量决定估计精度，也是回收率与有效率的分母。'),
    reach,
  ];
  return { room: 'sampling', score: share(checks), checks, summary: `${frames.length} 个抽样框 · 计划 ${total} 份${nonProbability ? ` · ${nonProbability} 个含非概率阶段` : ''}` };
}

function analysisLight(view: ProjectView): RoomLight {
  const quality = view.report?.quality, results = (quality?.results ?? []).filter(r => r.method !== 'sampling-frame');
  const confirmed = quality ? quality.findings.filter(f => !findingNeedsReview(f, quality)).length : 0;
  const registered = results.length + (view.resultPending ? 1 : 0);
  const data = view.dataset;
  const checks: LightCheck[] = [
    { id: 'analysis.data', room: 'analysis', go: 'analysis', passed: !!data, label: data ? `已载入“${data.name}”` : '还没有载入数据',
      detail: data ? `${data.rows} 行 · ${data.simulated ? '教学模拟数据' : '用户提供数据'}${data.screened ? ' · 已质量控制' : ''}` : '在数据分析里导入回收的问卷数据；没有数据时可前往预测试生成教学模拟数据。' },
    { id: 'analysis.results', room: 'analysis', go: 'analysis', passed: registered > 0, label: registered ? `已登记 ${registered} 项分析结果` : '还没有登记分析结果',
      detail: registered ? '登记的结果带着来源与计算过程进入报告。' : '在数据分析里完成一项描述、检验或图表，发送到报告即登记。' },
    { id: 'analysis.findings', room: 'analysis', go: 'editor', passed: confirmed > 0, label: confirmed ? `已确认 ${confirmed} 条研究发现` : '还没有确认研究发现',
      detail: confirmed ? '已确认的发现可以写成结论与建议。' : '在报告与 PPT 的研究发现面板里，把结果整理成发现并逐条确认。' },
  ];
  return { room: 'analysis', score: share(checks), checks, summary: data ? `${data.rows} 行 · ${registered} 项结果` : '还没有数据' };
}

function reportLight(
  content: EditorContent | null,
  computeBenchmark?: ((content: EditorContent) => BenchmarkResult) | null,
): [RoomLight, BenchmarkResult | null] {
  if (!content || !reportWritten(content)) {
    return [{
      room: 'editor',
      score: 0,
      summary: '仍是空白模板',
      checks: [{
        id: 'report.body',
        room: 'editor',
        go: 'editor',
        passed: false,
        label: '报告仍是空白模板',
        detail: '打开报告与 PPT，按蓝图写第一章；分析结果、抽样方案与公式都能一键插入。模板自带的结构分不算光。',
      }],
    }, null];
  }
  if (!computeBenchmark) {
    return [{ room: 'editor', score: 0, summary: '正在核验报告…', checks: [] }, null];
  }
  const benchmark = computeBenchmark(content);
  const checks = benchmark.checks.filter(c => c.status !== 'na').map((c): LightCheck => ({
    id: `report.${c.id}`, room: 'editor', go: c.fixes.find(f => f.module)?.module ?? 'editor', label: c.label, passed: c.status === 'pass', detail: c.detail,
  }));
  const passed = checks.filter(c => c.passed).length;
  return [{ room: 'editor', score: benchmark.score / 100, checks, summary: `体检 ${passed} / ${checks.length} 项通过` }, benchmark];
}

export function illuminateLite(
  view: ProjectView,
  computeBenchmark?: ((content: EditorContent) => BenchmarkResult) | null,
): Illumination {
  const [report, benchmark] = reportLight(view.report, computeBenchmark);
  const rooms = [designLight(view.design), samplingLight(view), analysisLight(view), report];
  return {
    rooms,
    benchmark,
    overall: rooms.reduce((sum, r) => sum + r.score, 0) / rooms.length,
    blind: rooms.flatMap(r => r.checks.filter(c => !c.passed && (r.room !== 'editor' || c.id === 'report.body' || benchmark?.checks.find(b => `report.${b.id}` === c.id)?.status === 'fail'))),
  };
}

export const roomLight = (light: Illumination, room: RoomId) => light.rooms.find(r => r.room === room) ?? null;

const HAS: Record<BlueprintElement, (blocks: { kind: string; text: string }[], text: string) => boolean> = {
  figure: blocks => blocks.some(b => b.kind === 'chart'),
  table: blocks => blocks.some(b => b.kind === 'table'),
  formula: blocks => blocks.some(b => b.kind === 'formula'),
  citation: (blocks, text) => /\[\[引:|［\d+］|\[\d+\]/u.test(text) || blocks.some(b => b.kind === 'citation'),
  finding: (_, text) => text.length > 0,
};

export function reportPlanLite(
  content: EditorContent,
  benchmark: BenchmarkResult | null,
  resultNodes: readonly string[] = [],
): ReportPlan {
  const held = new Map<string, { blocks: { kind: string; text: string }[]; lines: string[] }>();
  for (const section of content.report) {
    const node = matchBlueprintNode(section.title);
    if (!node) continue;
    const blocks = section.blocks ?? [], entry = held.get(node.id) ?? { blocks: [], lines: [] };
    entry.blocks.push(...blocks);
    entry.lines.push(...writtenLines(section.body), ...blocks.filter(b => b.kind === 'paragraph').flatMap(b => writtenLines(b.text)));
    held.set(node.id, entry);
  }
  const sections = blueprintOutline({ nodes: [...held.keys(), ...resultNodes] }).flatMap(({ node }) => {
    if (node.kind === 'references' || node.kind === 'appendix') return [];
    const found = held.get(node.id), text = found?.lines.join('\n') ?? '';
    return [{
      node: node.id, title: node.title, kind: node.kind as PlanSection['kind'], present: !!found,
      written: text.replace(/\s+/gu, '').length, length: node.length ?? null,
      needs: node.needs.map(need => ({ label: need.label, met: !!found && HAS[need.element](found.blocks, text) })),
      draftable: node.kind !== 'chapter' && node.module !== 'analysis',
    }];
  });
  const checks = benchmark?.checks ?? [];
  const gaps = checks.filter(c => c.status === 'fail').concat(checks.filter(c => c.status === 'partial')).slice(0, 4).map(c => ({ label: c.label, detail: c.detail }));
  const scored = checks.filter(c => c.status !== 'na');
  return { sections, score: benchmark ? benchmark.score : null, passed: scored.filter(c => c.status === 'pass').length, total: scored.length, gaps };
}

const SOURCE_KIND: Record<string, string> = { simulated: '教学模拟数据', public: '公开数据', user_provided: '用户提供数据' };
const sentence = (text: string) => text.replace(/[。；]$/u, '');

function questionSteps(variables: readonly string[], design: Questionnaire | null): TraceStep[] {
  return variables.map(name => {
    const key = name.trim().toLowerCase();
    const index = design ? design.questions.findIndex(q => q.variable.trim().toLowerCase() === key || (!!q.text.trim() && q.text.trim() === name.trim())) : -1;
    if (!design || index < 0) return { kind: 'question', text: `变量“${name}”`, detail: design ? '没有对应到问卷设计里的题目' : '问卷设计里还没有问卷，无法对应到题目' };
    const q = design.questions[index];
    return { kind: 'question', text: `第 ${index + 1} 题“${q.text.trim() || '题干待填写'}”`, detail: `变量 ${q.variable}` };
  });
}

export function traceExhibitsLite(content: EditorContent | null, design: Questionnaire | null): Trace[] {
  if (!content) return [];
  const results = new Map((content.quality?.results ?? []).map(r => [r.id, r]));
  const labels = reportLabels(content.report);
  const traces: Trace[] = [];
  for (const section of content.report) for (const block of section.blocks ?? []) {
    const r = (block.kind === 'chart' || block.kind === 'table') ? results.get(block.evidenceId) : undefined;
    if (!r) continue;
    const frame = r.method === 'sampling-frame', planned = r.metrics.find(m => m.label === '计划有效样本')?.value;
    const steps: TraceStep[] = [
      { kind: 'result', text: `结果“${r.title}”`, detail: `${METHOD_LABELS[r.method] ?? r.method}${frame ? (planned ? ` · 计划有效样本 ${planned}` : '') : ` · 有效样本 ${r.n}${r.total !== r.n ? `（共 ${r.total}）` : ''}`}` },
      ...r.warnings.filter(w => /^原表/u.test(w)).map((w): TraceStep => ({ kind: 'scope', text: '计算范围', detail: sentence(w) })),
      ...(frame ? r.warnings.map((w): TraceStep => ({ kind: 'scope', text: '抽样说明', detail: sentence(w) })) : []),
      ...r.warnings.filter(w => /^质控/u.test(w)).map((w): TraceStep => ({ kind: 'quality', text: '质量控制', detail: sentence(w.replace(/^质控：/u, '')) })),
      { kind: 'source', text: frame ? '抽样设计' : `数据“${r.sourceName}”`,
        detail: `${frame ? r.sourceName : SOURCE_KIND[r.classification] ?? r.classification} · 指纹 SHA-256 ${r.sourceHash.slice(0, 12)}…${r.sourceUrl ? ` · ${r.sourceUrl}` : ''}` },
      ...questionSteps(r.variables ?? [], design),
    ];
    traces.push({ id: `${section.id}:${block.id}`, reference: blockLabel(labels, section.id, block.id)?.reference ?? (block.kind === 'chart' ? '图' : '表'), title: block.text.trim() || r.title, steps });
  }
  return traces;
}

const splitLines = (s: string) => s.split(/\n+/u).filter(p => p.trim());
const isSimDeclaration = (s: string) => /^\u3010教学模拟数据/u.test(s.trim());
const isExhibitNoteLine = (s: string) => /^注[：:]/u.test(s.trim());
const editableParagraphBlock = (b: NonNullable<ReportSection['blocks']>[number]) => b.kind === 'paragraph' && !isExhibitNoteLine(b.text);
export const revisionProseLite = (s: ReportSection) => [
  ...splitLines(s.body).filter(p => !isSimDeclaration(p) && !isExhibitNoteLine(p)),
  ...(s.blocks ?? []).filter(editableParagraphBlock).flatMap(b => splitLines(b.text)),
];
