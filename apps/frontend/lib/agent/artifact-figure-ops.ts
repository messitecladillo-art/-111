import { createEditorContent } from '../editor-model.ts';
import {
  defaultProjectVisualStyle,
  figureFromResult,
  parseReportFigure,
  reportFigureSVG,
  type ReportFigure,
} from '../report-figure.ts';
import {
  approveReportFrame,
  frameSVG,
  parseReportFrame,
  type ReportFrameStyle,
} from '../report-frame.ts';
import { applyFigureChange, parseFigureRequest } from './figure-tweak.ts';
import type { ArtifactRecord, ArtifactSeed, ArtifactValue } from './artifact-library.ts';

const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** A command sees only the selected immutable figure, never its same-result siblings in a report. */
export function artifactFigureCommand(record: ArtifactRecord, text: string): ArtifactSeed | null {
  if (record.value.type !== 'figure') return null;
  const request = parseFigureRequest(text);
  if (!request) return null;
  if (request.unsupported.length) throw Error(request.unsupported.join(' '));
  const value = structuredClone(record.value);
  const before = value.figure;
  if (before.resultId !== value.result.id || before.resultHash !== value.result.resultHash) {
    throw Error('图形与分析依据版本不一致。');
  }
  if (before.kind === 'table' && !request.change.kind) {
    value.figure = parseReportFigure({
      ...before,
      style: {
        ...before.style,
        ...(request.change.decimals === undefined ? {} : { decimals: request.change.decimals }),
        ...(request.change.showLabels === undefined ? {} : { showLabels: request.change.showLabels }),
        ...(request.change.showGrid === undefined ? {} : { showGrid: request.change.showGrid }),
        ...(request.change.showBorder === undefined ? {} : { showBorder: request.change.showBorder }),
      },
    });
    if (request.change.paletteId) {
      value.visualStyle = {
        schema: 'ProjectVisualStyle/v1',
        paletteId: request.change.paletteId as NonNullable<typeof value.visualStyle>['paletteId'],
        version: (value.visualStyle?.version ?? 0) + 1,
      };
    }
  } else {
    const base = {
      ...createEditorContent(),
      version: 3 as const,
      quality: { version: 1 as const, results: [value.result], findings: [] },
      figures: before.kind === 'table' ? [] : [before],
      visualStyle: value.visualStyle ?? defaultProjectVisualStyle(),
    };
    const applied = applyFigureChange(base, value.result.id, request.change);
    value.figure = { ...applied.figure, title: before.title, note: before.note };
    value.visualStyle = applied.content.visualStyle ?? base.visualStyle;
  }
  if (JSON.stringify(value) === JSON.stringify(record.value)) return null;
  value.figure = parseReportFigure({ ...value.figure, id: crypto.randomUUID() });
  return {
    familyId: record.familyId,
    kind: value.figure.kind === 'table' ? 'table' : 'chart',
    title: value.figure.title,
    origin: '图表样式微调',
    status: 'stored',
    classification: record.classification,
    value,
  };
}

export function renderArtifactSvgDataUrl(value: ArtifactValue): string | null {
  if (value.type === 'frame') return svgDataUrl(frameSVG(value.frame));
  if (value.type === 'figure' && value.figure.kind !== 'table') {
    return svgDataUrl(reportFigureSVG(value.figure, value.visualStyle ?? defaultProjectVisualStyle()));
  }
  if (value.type === 'block' && value.result && value.block.kind === 'chart') {
    const derived = figureFromResult(
      value.result,
      value.result.method === 'crosstab' ? 'grouped_bar' : 'bar',
      value.block.valueColumn,
      value.block.id,
    );
    return svgDataUrl(reportFigureSVG(derived, defaultProjectVisualStyle()));
  }
  return null;
}

export function exportArtifactSvgMarkup(value: ArtifactValue): string | null {
  if (value.type === 'figure' && value.figure.kind !== 'table') {
    return reportFigureSVG(value.figure, value.visualStyle ?? defaultProjectVisualStyle());
  }
  if (value.type === 'frame') {
    return frameSVG(value.frame);
  }
  return null;
}

export function approveArtifactFrame(frame: ReportFrameStyle, owner: string): Promise<ReportFrameStyle> {
  return approveReportFrame(frame, owner);
}

export function parseEditedArtifactFrame(
  frame: ReportFrameStyle,
  draft: {
    title: string;
    lineWidth: number;
    density: number;
    strength: number;
    layout: 'none' | 'corners' | 'open' | 'closed';
  },
): ReportFrameStyle {
  return parseReportFrame({
    ...frame,
    title: draft.title,
    version: frame.version + 1,
    status: 'vector_draft',
    review: null,
    lineWidthPt: draft.lineWidth,
    density: draft.density,
    strength: draft.strength,
    layout: draft.layout,
  });
}

export function parseEditedArtifactFigure(
  figure: ReportFigure,
  draft: {
    title: string;
    decimals: number;
    labels: boolean;
    grid: boolean;
    border: boolean;
  },
): ReportFigure {
  return parseReportFigure({
    ...figure,
    id: crypto.randomUUID(),
    title: draft.title,
    style: {
      ...figure.style,
      decimals: draft.decimals,
      showLabels: draft.labels,
      showGrid: draft.grid,
      showBorder: draft.border,
    },
  });
}
