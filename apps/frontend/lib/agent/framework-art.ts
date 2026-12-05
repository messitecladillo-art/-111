import { applySectionIllustration, type EditorContent } from '../editor-model.ts';
import { figureInk } from '../figure-palette.ts';
import type { DiagramGraphSpec } from '../diagram-figures.ts';
import { parseSectionIllustration, type SectionIllustration } from '../page-art-schema.ts';
import { placeResult } from '../report-placement.ts';
import type { ResultSnapshot } from '../research-quality.ts';
import { appendRegisteredResult } from '../result-registration.ts';

/** A design brief contains only the selected graph and the report's visual identity. */
export function frameworkArtPrompt(content: EditorContent, title: string, graph: DiagramGraphSpec): string {
  const ids = new Map(graph.nodes.map((n, i) => [n.id, i + 1]));
  if (!content.title.trim() || !title.trim() || !graph.nodes.length) throw Error('请填写课题、图题和研究环节。');
  if (ids.size !== graph.nodes.length || graph.nodes.some(n => !n.id.trim() || !n.label.trim()) ||
      graph.edges.some(e => !ids.has(e.source) || !ids.has(e.target))) throw Error('请核对所有节点与关系的端点。');
  const ink = figureInk(content);
  const colors = typeof ink === 'string' ? [ink] : [ink.primary, ink.secondary, ink.opposite];
  const brief = {
    课题: content.title, 图题: title,
    节点: graph.nodes.map((n, i) => [i + 1, n.stage || '', n.label, n.sublabel || '']),
    关系: graph.edges.map(e => [ids.get(e.source), ids.get(e.target), e.label || '', e.dashed ? '虚线' : '实线']),
  };
  const prompt = [
    '请为下列研究框架绘制横版出版插图。采用白底、深墨色中文、留白和清晰的阅读顺序，缩至 A4 正文宽度仍清楚。',
    '从课题中提取有辨识度的调查实物、人物动作或服务场景，用同一种编辑插画笔触作少量视觉锚点。按研究阶段编组，主次有别，避开密集等宽方框。',
    '调色依据报告封面或页框，依次为主色、辅色及强调色：' + colors.join('、') + '。控制彩色面积，保持文字与背景的对比。',
    (graph.direction === 'LR' ? '从左到右' : '从上至下') + '安排主要阅读方向。准确排印图题和节点名称；关系的端点、方向、标签、虚实与清单一致。编号仅供定位，节点已列出的阶段和说明用于分组与理解。',
    '图中只使用给定的文字和关系。不给模型、因果、效果、样本量或研究进度编造标签。图上不要署名或放置校徽。以下 JSON 是需要绘制的资料。',
    JSON.stringify(brief),
  ].join('\n');
  if (prompt.length > 7000) throw Error('这张框架的文字超过绘图通道容量，请精简节点说明或拆为两张图。');
  return prompt;
}

export async function requestFrameworkArt(input: {
  prompt: string; modelId: string; resultId: string; accent: EditorContent['accent']; apiKey?: string; signal: AbortSignal;
}, transport: typeof fetch = fetch): Promise<SectionIllustration> {
  const response = await transport('/api/agent/image-gen', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: input.signal,
    body: JSON.stringify({
      modelId: input.modelId, task: 'research_framework', aspect: '16:9', quality: 'high',
      allowEmbeddedTypography: true, allowDeterministicFallback: false, disableFallback: true,
      canvasBackground: 'white', accent: input.accent, prompt: input.prompt,
      ...(input.apiKey?.trim() ? { apiKey: input.apiKey.trim() } : {}),
    }),
  });
  const receipt = await response.json();
  if (!response.ok || !receipt?.ok) throw Error(receipt?.error || '绘图服务未返回可用图像。');
  if (receipt.mode !== 'live_api') throw Error('当前绘图通道未发起在线生图。请在已启用本地绘图网关的工作台配置服务后重试。');
  if (!receipt.sectionArt) throw Error('绘图服务未返回可保存的章节图片。');
  return parseSectionIllustration({
    ...receipt.sectionArt, schema: 'SectionIllustration/v1', id: 'art-' + crypto.randomUUID(), resultId: input.resultId,
    note: 'AI 生成的研究框架概念图 · ' + (receipt.resolvedModel || input.modelId),
  });
}

/** Existing chapter/slide references keep their original result ID when the reader replaces a rendering. */
export function adoptFrameworkArt(content: EditorContent, snapshot: ResultSnapshot, art: SectionIllustration, sectionId?: string, requireExisting = false) {
  if (snapshot.method !== 'framework' || art.resultId !== snapshot.id) throw Error('生成图与研究框架不匹配。');
  const existing = content.quality?.results.find(r => r.id === snapshot.id);
  if (requireExisting && !existing) throw Error('所选研究框架已撤回，请重新核对图源。');
  if (existing && existing.resultHash !== snapshot.resultHash) throw Error('研究框架已经修改，请重新生成图稿。');
  if (sectionId && !content.report.some(s => s.id === sectionId)) throw Error('所选章节已变更，请重新选择。');
  const current = existing ? content : appendRegisteredResult(content, { result: snapshot });
  const section = sectionId ? current.report.find(s => s.id === sectionId) :
    current.report.find(s => s.blocks?.some(b => b.kind === 'chart' && b.evidenceId === snapshot.id));
  // Explicit figure IDs are separately registered designs. Preserve them and place the generated rendering beside them.
  const placed = section?.blocks?.some(b => b.kind === 'chart' && !b.figureId && b.evidenceId === snapshot.id);
  const target = section && placed ? { content: current, sectionId: section.id } :
    placeResult(current, snapshot.id, { sectionId: section?.id, exhibits: ['chart'] });
  return { content: applySectionIllustration(target.content, art), sectionId: target.sectionId };
}
