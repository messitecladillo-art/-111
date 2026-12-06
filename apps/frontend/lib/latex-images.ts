/**
 * The method figures a LaTeX body embeds (\ResearchImage{k}): each is the product's own rendering of the result's
 * figure — the same SVG the Word export embeds — rasterized to a PNG for XeLaTeX, which cannot read SVG. A clear PNG
 * at print size is a formal figure (research-chart-production); its numbers come from the registered result only.
 */
import { currentSectionIllustration } from './page-art-schema.ts';
import type { EditorContent } from './editor-model.ts';
import { figureInk, resolveFrameInk } from './figure-palette.ts';
import { LATEX_IMAGE_LIMITS, type LatexCompileInput, type LatexImage } from './latex-report.ts';
import { defaultProjectVisualStyle, figureFor, reportFigureSVG } from './report-figure.ts';
import { figureSVG } from './report-figures.ts';
import { resultFor } from './research-quality.ts';
import { coverImageFile, FRAME_IMAGE_FILE, pageArtBytes, sectionIllustrationDataUrl, type SectionIllustration } from './page-art.ts';

/** Draws an SVG at a pixel width and returns PNG bytes with its pixel size. */
export type SvgToPng = (svg: string, width: number) => Promise<{ bytes: Uint8Array; width: number; height: number }>;

const base64 = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

async function illustrationToLatexImage(art: SectionIllustration, toPng: SvgToPng, title: string): Promise<LatexImage> {
  if (art.mime === 'image/png') {
    if (art.data.length * 3 / 4 > LATEX_IMAGE_LIMITS.bytes) throw Error(`“${title}”的配图过大，无法嵌入 PDF。`);
    return { mime: 'image/png', data: art.data, widthPx: art.widthPx, heightPx: art.heightPx };
  }
  const dataUrl = sectionIllustrationDataUrl(art);
  if (typeof document !== 'undefined') {
    const image = new Image();
    image.decoding = 'async';
    image.src = dataUrl;
    await image.decode();
    for (const targetW of [Math.min(1280, art.widthPx), 960, 720]) {
      const ratio = art.heightPx / art.widthPx;
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = Math.max(1, Math.round(targetW * ratio));
      const context = canvas.getContext('2d');
      if (!context) throw Error('浏览器无法转换章节配图。');
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob || blob.size > LATEX_IMAGE_LIMITS.bytes) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return { mime: 'image/png', data: base64(bytes), widthPx: canvas.width, heightPx: canvas.height };
    }
    throw Error(`“${title}”的配图过大，无法嵌入 PDF。`);
  }
  const wrapperSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${art.widthPx}" height="${art.heightPx}"><image width="${art.widthPx}" height="${art.heightPx}" href="${dataUrl}"/></svg>`;
  let png = await toPng(wrapperSvg, Math.min(1280, art.widthPx));
  if (png.bytes.length > LATEX_IMAGE_LIMITS.bytes) png = await toPng(wrapperSvg, Math.min(960, art.widthPx));
  if (png.bytes.length > LATEX_IMAGE_LIMITS.bytes) throw Error(`“${title}”的配图过大，无法嵌入 PDF。`);
  return { mime: 'image/png', data: base64(png.bytes), widthPx: png.width, heightPx: png.height };
}

/**
 * The rendered images of the figures a compile input names, in its order. 1600 pixels across the 146 mm text width is
 * about 280 dpi; a figure too large at that size is drawn narrower rather than left out.
 */
export async function latexImages(content: EditorContent, input: LatexCompileInput, toPng: SvgToPng): Promise<LatexImage[]> {
  const ink = await resolveFrameInk(figureInk(content));
  const ids = input.figureImages ?? [];
  if (ids.length > LATEX_IMAGE_LIMITS.count) throw Error(`图表超过 ${LATEX_IMAGE_LIMITS.count} 幅，请拆分报告后再编译。`);
  const chartBlocks = content.report.flatMap(section => section.blocks ?? []).filter(b => b.kind === 'chart');
  const visualStyle = content.visualStyle ?? defaultProjectVisualStyle();
  const images: LatexImage[] = [];
  for (const key of ids) {
    let svg: string;
    let title: string;
    if (key.startsWith('figure:')) {
      const figureId = key.slice('figure:'.length);
      const figure = figureFor(content, figureId);
      title = figure.title;
      svg = reportFigureSVG(figure, visualStyle, ink, { omitTitle: true });
    } else {
      // A key is "result id#plotted column" (or optional "result id#plotted column#figure id").
      const lastHash = key.lastIndexOf('#');
      const tail = lastHash >= 0 ? key.slice(lastHash + 1) : '';
      let resultId = lastHash >= 0 ? key.slice(0, lastHash) : key;
      let column = Number(tail);
      let explicitFigureId = '';
      if (lastHash >= 0 && !/^\d+$/.test(tail)) {
        const prevHash = resultId.lastIndexOf('#');
        if (prevHash >= 0) {
          explicitFigureId = tail;
          column = Number(resultId.slice(prevHash + 1));
          resultId = resultId.slice(0, prevHash);
        }
      }
      const r = resultFor(content.quality, resultId);
      title = r.title;
      const illustration = currentSectionIllustration(content.illustrations, r);
      if (illustration) {
        images.push(await illustrationToLatexImage(illustration, toPng, r.title));
        continue;
      }
      const hasUnfiguredExact = !explicitFigureId && chartBlocks.some(
        b => b.evidenceId === r.id && !b.figureId && (column === 0 || (b.valueColumn ?? 1) === column),
      );
      const matchedBlock = explicitFigureId
        ? chartBlocks.find(b => b.figureId === explicitFigureId && b.evidenceId === r.id)
        : hasUnfiguredExact
          ? undefined
          : chartBlocks.find(b => b.evidenceId === r.id && Boolean(b.figureId) && (column === 0 || (b.valueColumn ?? 1) === column))
            ?? chartBlocks.find(b => b.evidenceId === r.id && Boolean(b.figureId));
      const resolvedFigureId = explicitFigureId || matchedBlock?.figureId;
      if (resolvedFigureId) {
        const figure = figureFor(content, resolvedFigureId, matchedBlock?.evidenceId ?? r.id);
        svg = reportFigureSVG(figure, visualStyle, ink, { omitTitle: true });
      } else {
        svg = await figureSVG(r, column || 1, ink);
      }
    }
    let png = await toPng(svg, 1600);
    if (png.bytes.length > LATEX_IMAGE_LIMITS.bytes) png = await toPng(svg, 1200);
    if (png.bytes.length > LATEX_IMAGE_LIMITS.bytes) throw Error(`“${title}”的图过大，无法嵌入 PDF。`);
    images.push({ mime: 'image/png', data: base64(png.bytes), widthPx: png.width, heightPx: png.height });
  }
  if (images.reduce((s, x) => s + x.data.length * 3 / 4, 0) > LATEX_IMAGE_LIMITS.total) throw Error('方法图合计过大，请拆分报告后再编译。');
  return images;
}

/** The request the compiler receives: the figure ids stay behind, their images go with it. */
export function latexCompilePayload(input: LatexCompileInput, images: LatexImage[]): Omit<LatexCompileInput, 'figureImages'> {
  const { figureImages, ...rest } = input;
  if ((figureImages?.length ?? 0) !== images.length) throw Error('方法图数量与正文引用不一致。');
  return images.length ? { ...rest, images } : rest;
}

/** In the browser: the SVG drawn on a white canvas and saved as PNG. */
export const browserSvgToPng: SvgToPng = async (svg, width) => {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    const ratio = (image.naturalHeight || 1) / (image.naturalWidth || 1), canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = Math.round(width * ratio);
    const context = canvas.getContext('2d');
    if (!context) throw Error('浏览器无法绘制方法图。');
    context.fillStyle = '#FFFFFF'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw Error('浏览器无法导出方法图。');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** The files a source includes beside itself — cover, frame, method figures — under the names it gives them. */
export function latexSourceFiles(input: LatexCompileInput, images: readonly LatexImage[]): { name: string; bytes: Uint8Array }[] {
  const decode = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0));
  return [
    ...(input.options.includeCover && input.coverImage ? [{ name: coverImageFile(input.coverImage), bytes: pageArtBytes(input.coverImage) }] : []),
    ...(input.frameImage ? [{ name: FRAME_IMAGE_FILE, bytes: pageArtBytes(input.frameImage) }] : []),
    ...images.map((image, k) => ({ name: `exhibit-${k}.png`, bytes: decode(image.data) })),
  ];
}
