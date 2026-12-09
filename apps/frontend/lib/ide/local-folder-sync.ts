/**
 * Browser File System Access API two-way local directory sync for the EviX Research IDE.
 * Projects `IdeProjectSnapshot` into the 5-folder standard workspace structure on disk
 * (100% compatible with desktop VS Code / Cursor and `evix-mcp`) and pulls external disk
 * edits back into the live workspace without self-echo or unnecessary disk writes.
 */

import type { DatasetValue } from '../canvas/execute.ts';
import {
  parseEditorContent,
  type EditorContent,
  type ReportSection,
  type Slide,
} from '../editor-model.ts';
import { generateLatexBody } from '../latex-report.ts';
import { parseQuestionnaire, type Questionnaire } from '../questionnaire.ts';
import { parseReferences } from '../references.ts';
import { reportPart } from '../report-format.ts';
import { parseResearchQuality } from '../research-quality.ts';
import { sniffCsvDelimiter, type SurveyTable } from '../survey-analysis.ts';
import { sha256HexSync } from './browser-spill-store.ts';
import type { IdeProjectSnapshot } from './project-fs.ts';

export interface FileSystemWritableFileStreamLike {
  write(data: string | Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  readonly kind?: 'file';
  readonly name: string;
  getFile(): Promise<{ text(): Promise<string>; lastModified?: number; size?: number }>;
  createWritable(): Promise<FileSystemWritableFileStreamLike>;
}

export interface FileSystemDirectoryHandleLike {
  readonly kind?: 'directory';
  readonly name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandleLike>;
}

export const WORKSPACE_SYNC_PATHS = {
  manifest: 'evix.workspace.json',
  references: '01_文献与选题/references.json',
  questionnaire: '02_问卷与抽样/questionnaire.survey.json',
  samplingPlan: '02_问卷与抽样/sampling_plan.md',
  dataset: '03_数据与模型/clean_dataset.csv',
  models: '03_数据与模型/models_results.json',
  findings: '03_数据与模型/findings_evidence.json',
  report: '04_报告与排版/report.md',
  appendices: '04_报告与排版/appendices.md',
  latex: '04_报告与排版/main.tex',
  slides: '05_路演与交付/slides.json',
} as const;

const ALL_SYNCABLE_PATHS: readonly string[] = [
  WORKSPACE_SYNC_PATHS.manifest,
  WORKSPACE_SYNC_PATHS.references,
  WORKSPACE_SYNC_PATHS.questionnaire,
  WORKSPACE_SYNC_PATHS.samplingPlan,
  WORKSPACE_SYNC_PATHS.dataset,
  WORKSPACE_SYNC_PATHS.models,
  WORKSPACE_SYNC_PATHS.findings,
  WORKSPACE_SYNC_PATHS.report,
  WORKSPACE_SYNC_PATHS.appendices,
  WORKSPACE_SYNC_PATHS.latex,
  WORKSPACE_SYNC_PATHS.slides,
];

type WorkspaceManifestPayload = {
  schema: 'evix.workspace/v1';
  version: 1;
  title: string;
  subtitle: string;
  accent: EditorContent['accent'];
  customNames: Record<string, string>;
  datasetMeta?: {
    name: string;
    kind: 'user_provided' | 'simulated';
    missingCodes: string[];
    lineage: string[];
    sourceHash: string;
  } | null;
  fileHashes: Record<string, string>;
};

export function normalizeLf(text: string): string {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
}

export function isLocalFolderSyncSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export async function pickLocalDirectoryHandle(): Promise<FileSystemDirectoryHandleLike> {
  if (!isLocalFolderSyncSupported()) {
    throw new Error('当前浏览器暂不支持本地目录读写授权，请使用 Chromium 或 Edge 浏览器。');
  }
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
    }
  ).showDirectoryPicker;
  return picker({ mode: 'readwrite' });
}

function isAppendixSection(section: Pick<ReportSection, 'id' | 'title'>): boolean {
  return (
    reportPart(section.title) === 'appendix' ||
    /^(?:s-appendix|appendix)/iu.test(section.id) ||
    /^附录/u.test(section.title.trim())
  );
}

function escapeCsvField(cell: string): string {
  if (/[",\r\n]/u.test(cell)) {
    return `"${cell.replace(/"/gu, '""')}"`;
  }
  return cell;
}

export function serializeSurveyTableToCsv(table: SurveyTable): string {
  const headerLine = table.headers.map(h => escapeCsvField(String(h))).join(',');
  const rowLines = table.rows.map(row =>
    table.headers.map((_, idx) => escapeCsvField(String(row[idx] ?? ''))).join(','),
  );
  return normalizeLf(`${[headerLine, ...rowLines].join('\n')}\n`);
}

function serializeSectionsToMarkdown(
  sections: readonly ReportSection[],
  header?: { title: string; subtitle: string },
): string {
  const chunks: string[] = [];
  if (header) {
    chunks.push(`# ${header.title.trim() || '未命名实证项目'}`);
    if (header.subtitle.trim()) {
      chunks.push(`> ${header.subtitle.trim()}`);
    }
  }
  for (const sec of sections) {
    const cleanTitle = sec.title.trim() || sec.id;
    const cleanBody = normalizeLf(sec.body).trim();
    chunks.push(`<!-- evix-section: ${sec.id} -->\n## ${cleanTitle}\n\n${cleanBody}`);
  }
  if (chunks.length === 0) {
    return '<!-- evix-sections: empty -->\n';
  }
  return `${normalizeLf(chunks.join('\n\n'))}\n`;
}

function parseMarkdownIntoSections(
  rawMd: string,
  existingSections: readonly ReportSection[],
  isAppendixGroup: boolean,
): {
  sections: ReportSection[];
  parsedTitle?: string;
  parsedSubtitle?: string;
} {
  const md = normalizeLf(rawMd);
  if (/<!--\s*evix-sections:\s*empty\s*-->/iu.test(md) && !/<!--\s*evix-section:/iu.test(md)) {
    return { sections: [] };
  }

  const existingById = new Map(existingSections.map(s => [s.id, s]));
  const existingByTitle = new Map(existingSections.map(s => [s.title.trim(), s]));

  const markerRe = /<!--\s*evix-section:\s*([^\s>]+)\s*-->/gu;
  const matches = [...md.matchAll(markerRe)];

  let parsedTitle: string | undefined;
  let parsedSubtitle: string | undefined;

  const extractHeaderPreamble = (preamble: string) => {
    for (const line of preamble.split('\n')) {
      const trimmed = line.trim();
      if (!parsedTitle && /^#\s+(.+)$/u.test(trimmed)) {
        parsedTitle = trimmed.replace(/^#\s+/u, '').trim();
      } else if (!parsedSubtitle && /^>\s*(.+)$/u.test(trimmed)) {
        parsedSubtitle = trimmed.replace(/^>\s*/u, '').trim();
      }
    }
  };

  if (matches.length > 0) {
    extractHeaderPreamble(md.slice(0, matches[0].index ?? 0));
    const sections: ReportSection[] = [];
    for (let i = 0; i < matches.length; i += 1) {
      const id = matches[i][1].trim();
      const blockStart = (matches[i].index ?? 0) + matches[i][0].length;
      const blockEnd = i + 1 < matches.length ? (matches[i + 1].index ?? md.length) : md.length;
      const blockText = md.slice(blockStart, blockEnd).trim();
      const lines = blockText.split('\n');

      const prev = existingById.get(id);
      let secTitle = prev?.title ?? (isAppendixGroup ? `附录 ${i + 1}` : `章节 ${i + 1}`);
      let bodyLines = lines;

      if (lines.length > 0 && /^##\s+/u.test(lines[0].trim())) {
        secTitle = lines[0].trim().replace(/^##\s+/u, '').trim() || secTitle;
        bodyLines = lines.slice(1);
      }
      const secBody = bodyLines.join('\n').trim();

      sections.push(
        prev
          ? { ...prev, title: secTitle, body: secBody }
          : { id, title: secTitle, body: secBody, source: '' },
      );
    }
    return { sections, parsedTitle, parsedSubtitle };
  }

  // Fallback for freehand Markdown edited without HTML section comments
  const lines = md.split('\n');
  const headingIndices: Array<{ lineIdx: number; title: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^##\s+(.+)$/u.exec(lines[i].trim());
    if (m) headingIndices.push({ lineIdx: i, title: m[1].trim() });
  }

  if (headingIndices.length === 0) {
    if (!md.trim()) return { sections: isAppendixGroup ? [] : [...existingSections] };
    if (existingSections.length > 0) {
      const first = existingSections[0];
      return {
        sections: [{ ...first, body: md.trim() }, ...existingSections.slice(1)],
      };
    }
    return {
      sections: [
        {
          id: isAppendixGroup ? 'appendix-1' : 'section-1',
          title: isAppendixGroup ? '附录一 补充材料' : '一、研究正文',
          body: md.trim(),
          source: '',
        },
      ],
    };
  }

  extractHeaderPreamble(lines.slice(0, headingIndices[0].lineIdx).join('\n'));
  const usedIds = new Set<string>();
  const sections: ReportSection[] = headingIndices.map((h, idx) => {
    const nextLine = idx + 1 < headingIndices.length ? headingIndices[idx + 1].lineIdx : lines.length;
    const body = lines.slice(h.lineIdx + 1, nextLine).join('\n').trim();
    const matched = existingByTitle.get(h.title) ?? existingSections[idx];
    let id = matched && !usedIds.has(matched.id)
      ? matched.id
      : `${isAppendixGroup ? 'appendix' : 'section'}-${idx + 1}`;
    while (usedIds.has(id)) {
      id = `${id}-ext`;
    }
    usedIds.add(id);
    return matched && matched.id === id
      ? { ...matched, title: h.title, body }
      : { id, title: h.title, body, source: '' };
  });

  return { sections, parsedTitle, parsedSubtitle };
}

function buildSamplingPlanMarkdown(snapshot: IdeProjectSnapshot): string {
  const population = snapshot.design?.population?.trim() || '目标调研覆盖场景受访人群';
  const objective = snapshot.design?.objective?.trim() || '围绕核心研究问题开展分层抽样与统计推断';
  const nRows = snapshot.dataset?.table.rows.length ?? 0;
  const samplingSec = snapshot.report.report.find(s => /抽样|方案|问卷/u.test(s.title));

  const lines = [
    '# 抽样方案与样本框说明',
    '',
    `- 项目名称：${snapshot.projectTitle || snapshot.report.title}`,
    `- 目标总体：${population}`,
    `- 调研目标：${objective}`,
    `- 当前有效样本规模：${nRows > 0 ? `n = ${nRows}` : '待导入实测样本'}`,
    '',
    '## 方案设计要点',
    '',
    samplingSec ? normalizeLf(samplingSec.body).trim() : '采用多阶段分层抽样结合设计效应校准，确保样本结构与总体分布可比。',
    '',
  ];
  return normalizeLf(lines.join('\n'));
}

export function serializeSnapshotToWorkspaceFiles(
  snapshot: IdeProjectSnapshot,
): Record<string, string> {
  const mainSections = snapshot.report.report.filter(s => !isAppendixSection(s));
  const appendixSections = snapshot.report.report.filter(s => isAppendixSection(s));
  const effectiveTitle = snapshot.projectTitle.trim() || snapshot.report.title.trim() || '未命名实证项目';

  const contentFiles: Record<string, string> = {
    [WORKSPACE_SYNC_PATHS.references]: `${normalizeLf(JSON.stringify(snapshot.report.references ?? [], null, 2))}\n`,
    [WORKSPACE_SYNC_PATHS.questionnaire]: `${normalizeLf(JSON.stringify(snapshot.design ?? null, null, 2))}\n`,
    [WORKSPACE_SYNC_PATHS.samplingPlan]: buildSamplingPlanMarkdown(snapshot),
    [WORKSPACE_SYNC_PATHS.models]: `${normalizeLf(JSON.stringify(snapshot.report.quality?.results ?? [], null, 2))}\n`,
    [WORKSPACE_SYNC_PATHS.findings]: `${normalizeLf(JSON.stringify(snapshot.report.quality?.findings ?? [], null, 2))}\n`,
    [WORKSPACE_SYNC_PATHS.report]: serializeSectionsToMarkdown(mainSections, {
      title: snapshot.report.title || effectiveTitle,
      subtitle: snapshot.report.subtitle || '',
    }),
    [WORKSPACE_SYNC_PATHS.appendices]: serializeSectionsToMarkdown(appendixSections),
    [WORKSPACE_SYNC_PATHS.latex]: `${normalizeLf(
      (snapshot.report.latex?.body ?? generateLatexBody(snapshot.report)).trimEnd(),
    )}\n`,
    [WORKSPACE_SYNC_PATHS.slides]: `${normalizeLf(JSON.stringify(snapshot.report.slides, null, 2))}\n`,
  };

  if (snapshot.dataset) {
    contentFiles[WORKSPACE_SYNC_PATHS.dataset] = serializeSurveyTableToCsv(snapshot.dataset.table);
  }

  const fileHashes: Record<string, string> = {};
  for (const [relPath, text] of Object.entries(contentFiles)) {
    fileHashes[relPath] = sha256HexSync(text);
  }

  const manifest: WorkspaceManifestPayload = {
    schema: 'evix.workspace/v1',
    version: 1,
    title: effectiveTitle,
    subtitle: snapshot.report.subtitle,
    accent: snapshot.report.accent,
    customNames: { ...(snapshot.customNames ?? {}) },
    datasetMeta: snapshot.dataset
      ? {
          name: snapshot.dataset.name,
          kind: snapshot.dataset.kind,
          missingCodes: [...snapshot.dataset.missingCodes],
          lineage: [...snapshot.dataset.lineage],
          sourceHash: snapshot.dataset.sourceHash,
        }
      : null,
    fileHashes,
  };

  return {
    [WORKSPACE_SYNC_PATHS.manifest]: `${normalizeLf(JSON.stringify(manifest, null, 2))}\n`,
    ...contentFiles,
  };
}

export function applyWorkspaceFilesToSnapshot(
  files: Readonly<Record<string, string>>,
  base: IdeProjectSnapshot,
): { snapshot: IdeProjectSnapshot; changedPaths: string[] } {
  const baseFiles = serializeSnapshotToWorkspaceFiles(base);
  const changedInputPaths: string[] = [];

  for (const [relPath, rawText] of Object.entries(files)) {
    if (typeof rawText !== 'string') continue;
    const normalized = normalizeLf(rawText);
    if (baseFiles[relPath] !== normalized) {
      changedInputPaths.push(relPath);
    }
  }

  if (changedInputPaths.length === 0) {
    return { snapshot: base, changedPaths: [] };
  }

  const changedSet = new Set(changedInputPaths);
  let nextTitle = base.projectTitle;
  let nextReportTitle = base.report.title;
  let nextSubtitle = base.report.subtitle;
  let nextAccent = base.report.accent;
  let nextCustomNames = base.customNames ? { ...base.customNames } : undefined;
  let manifestDatasetMeta: WorkspaceManifestPayload['datasetMeta'] = undefined;

  if (typeof files[WORKSPACE_SYNC_PATHS.manifest] === 'string') {
    const parsedManifest = JSON.parse(normalizeLf(files[WORKSPACE_SYNC_PATHS.manifest])) as Partial<WorkspaceManifestPayload>;
    if (parsedManifest && typeof parsedManifest === 'object') {
      manifestDatasetMeta = parsedManifest.datasetMeta;
      if (changedSet.has(WORKSPACE_SYNC_PATHS.manifest)) {
        if (typeof parsedManifest.title === 'string' && parsedManifest.title.trim()) {
          nextTitle = parsedManifest.title.trim();
          nextReportTitle = parsedManifest.title.trim();
        }
        if (typeof parsedManifest.subtitle === 'string') {
          nextSubtitle = parsedManifest.subtitle;
        }
        if (
          parsedManifest.accent === 'teal' ||
          parsedManifest.accent === 'blue' ||
          parsedManifest.accent === 'burgundy'
        ) {
          nextAccent = parsedManifest.accent;
        }
        if (parsedManifest.customNames && typeof parsedManifest.customNames === 'object') {
          nextCustomNames = { ...parsedManifest.customNames };
        }
      }
    }
  }

  let nextDesign: Questionnaire | null = base.design;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.questionnaire)) {
    const rawQ = normalizeLf(files[WORKSPACE_SYNC_PATHS.questionnaire]).trim();
    nextDesign = !rawQ || rawQ === 'null' ? null : parseQuestionnaire(rawQ);
  }

  let nextDataset: DatasetValue | null = base.dataset;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.dataset)) {
    const rawCsv = normalizeLf(files[WORKSPACE_SYNC_PATHS.dataset]);
    if (rawCsv.trim()) {
      const sniffed = sniffCsvDelimiter(rawCsv, 'auto');
      const csvHash = sha256HexSync(rawCsv);
      nextDataset = {
        name: base.dataset?.name ?? manifestDatasetMeta?.name ?? 'clean_dataset.csv',
        sourceHash: csvHash,
        kind: base.dataset?.kind ?? manifestDatasetMeta?.kind ?? 'user_provided',
        table: sniffed.table,
        missingCodes: base.dataset?.missingCodes ?? manifestDatasetMeta?.missingCodes ?? ['99', '999', '-1'],
        lineage: base.dataset?.lineage ?? manifestDatasetMeta?.lineage ?? [
          `本地挂载目录同步（${sniffed.table.rows.length} 行 × ${sniffed.table.headers.length} 列）`,
        ],
      };
    }
  }

  let nextReferences = base.report.references;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.references)) {
    const parsedRefs = parseReferences(JSON.parse(normalizeLf(files[WORKSPACE_SYNC_PATHS.references])));
    nextReferences = parsedRefs.length > 0 || base.report.references ? parsedRefs : undefined;
  }

  let nextQuality = base.report.quality;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.models) || changedSet.has(WORKSPACE_SYNC_PATHS.findings)) {
    const rawResults = changedSet.has(WORKSPACE_SYNC_PATHS.models)
      ? (JSON.parse(normalizeLf(files[WORKSPACE_SYNC_PATHS.models])) as unknown)
      : (base.report.quality?.results ?? []);
    const rawFindings = changedSet.has(WORKSPACE_SYNC_PATHS.findings)
      ? (JSON.parse(normalizeLf(files[WORKSPACE_SYNC_PATHS.findings])) as unknown)
      : (base.report.quality?.findings ?? []);
    nextQuality = parseResearchQuality({
      version: 1,
      results: rawResults,
      findings: rawFindings,
    });
  }

  const baseMain = base.report.report.filter(s => !isAppendixSection(s));
  const baseAppendices = base.report.report.filter(s => isAppendixSection(s));

  let nextMain = baseMain;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.report)) {
    const parsed = parseMarkdownIntoSections(files[WORKSPACE_SYNC_PATHS.report], baseMain, false);
    if (parsed.sections.length > 0) {
      nextMain = parsed.sections;
    }
    if (parsed.parsedTitle) {
      nextReportTitle = parsed.parsedTitle;
      nextTitle = parsed.parsedTitle;
    }
    if (parsed.parsedSubtitle !== undefined) {
      nextSubtitle = parsed.parsedSubtitle;
    }
  }

  let nextAppendices = baseAppendices;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.appendices)) {
    const parsed = parseMarkdownIntoSections(files[WORKSPACE_SYNC_PATHS.appendices], baseAppendices, true);
    nextAppendices = parsed.sections;
  }

  if (changedSet.has(WORKSPACE_SYNC_PATHS.samplingPlan) && !changedSet.has(WORKSPACE_SYNC_PATHS.report)) {
    const rawPlan = normalizeLf(files[WORKSPACE_SYNC_PATHS.samplingPlan]);
    const bodyMatch = /##\s+方案设计要点\s*\n+([\s\S]*)$/u.exec(rawPlan);
    const updatedSamplingBody = (bodyMatch ? bodyMatch[1] : rawPlan).trim();
    if (updatedSamplingBody) {
      const idx = nextMain.findIndex(s => /抽样|方案|问卷/u.test(s.title));
      if (idx >= 0) {
        nextMain = nextMain.map((sec, i) => (i === idx ? { ...sec, body: updatedSamplingBody } : sec));
      }
    }
  }

  let nextSlides: Slide[] = base.report.slides;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.slides)) {
    const parsedSlides = JSON.parse(normalizeLf(files[WORKSPACE_SYNC_PATHS.slides])) as Slide[];
    if (Array.isArray(parsedSlides) && parsedSlides.length > 0) {
      nextSlides = parsedSlides;
    }
  }

  let nextLatex = base.report.latex;
  if (changedSet.has(WORKSPACE_SYNC_PATHS.latex)) {
    const texBody = normalizeLf(files[WORKSPACE_SYNC_PATHS.latex]).trimEnd();
    nextLatex = {
      version: 1,
      body: texBody,
      reportHash: base.report.latex?.reportHash ?? sha256HexSync(nextReportTitle),
    };
  }

  let targetVersion = base.report.version;
  if (nextQuality && targetVersion < 2) {
    targetVersion = 2;
  }

  const candidateReport: EditorContent = {
    ...base.report,
    version: targetVersion,
    title: nextReportTitle,
    subtitle: nextSubtitle,
    accent: nextAccent,
    report: [...nextMain, ...nextAppendices],
    slides: nextSlides,
    ...(nextLatex ? { latex: nextLatex } : {}),
    ...(nextQuality ? { quality: nextQuality } : {}),
    ...(nextReferences !== undefined ? { references: nextReferences } : {}),
  };

  let validatedReport = candidateReport;
  try {
    validatedReport = parseEditorContent(candidateReport);
  } catch {
    validatedReport = candidateReport;
  }

  return {
    snapshot: {
      projectTitle: nextTitle,
      report: validatedReport,
      design: nextDesign,
      dataset: nextDataset,
      ...(nextCustomNames ? { customNames: nextCustomNames } : {}),
    },
    changedPaths: changedInputPaths,
  };
}

async function resolveFileForWrite(
  root: FileSystemDirectoryHandleLike,
  relPath: string,
): Promise<FileSystemFileHandleLike> {
  const parts = relPath.split('/').filter(Boolean);
  let dir = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  return dir.getFileHandle(parts[parts.length - 1], { create: true });
}

async function resolveFileForRead(
  root: FileSystemDirectoryHandleLike,
  relPath: string,
): Promise<FileSystemFileHandleLike | null> {
  try {
    const parts = relPath.split('/').filter(Boolean);
    let dir = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      dir = await dir.getDirectoryHandle(parts[i], { create: false });
    }
    return await dir.getFileHandle(parts[parts.length - 1], { create: false });
  } catch {
    return null;
  }
}

export class LocalFolderSyncController {
  public dirHandle: FileSystemDirectoryHandleLike | null = null;
  public readonly lastSyncedHashes = new Map<string, string>();

  public get directoryName(): string {
    return this.dirHandle?.name ?? '';
  }

  public get isMounted(): boolean {
    return this.dirHandle !== null;
  }

  public attach(handle: FileSystemDirectoryHandleLike): void {
    this.dirHandle = handle;
    this.lastSyncedHashes.clear();
  }

  public detach(): void {
    this.dirHandle = null;
    this.lastSyncedHashes.clear();
  }

  public async hasExistingWorkspaceManifest(): Promise<boolean> {
    if (!this.dirHandle) return false;
    const manifestHandle = await resolveFileForRead(this.dirHandle, WORKSPACE_SYNC_PATHS.manifest);
    if (manifestHandle) return true;
    const reportHandle = await resolveFileForRead(this.dirHandle, WORKSPACE_SYNC_PATHS.report);
    return Boolean(reportHandle);
  }

  public async writeAll(
    snapshot: IdeProjectSnapshot,
  ): Promise<{ writtenCount: number; writtenPaths: string[] }> {
    if (!this.dirHandle) {
      throw new Error('尚未挂载本地文件夹，无法写出工作区文件。');
    }
    const files = serializeSnapshotToWorkspaceFiles(snapshot);
    const writtenPaths: string[] = [];

    for (const [relPath, content] of Object.entries(files)) {
      const nextHash = sha256HexSync(content);
      if (this.lastSyncedHashes.get(relPath) === nextHash) {
        continue;
      }
      const fileHandle = await resolveFileForWrite(this.dirHandle, relPath);
      const writable = await fileHandle.createWritable();
      await writable.write(content);
      await writable.close();
      this.lastSyncedHashes.set(relPath, nextHash);
      writtenPaths.push(relPath);
    }

    return {
      writtenCount: writtenPaths.length,
      writtenPaths,
    };
  }

  public async pullExternalChanges(
    current: IdeProjectSnapshot,
  ): Promise<{ changed: boolean; changedFiles: string[]; nextSnapshot: IdeProjectSnapshot }> {
    if (!this.dirHandle) {
      return { changed: false, changedFiles: [], nextSnapshot: current };
    }

    const externalDiskFiles: Record<string, string> = {};
    for (const relPath of ALL_SYNCABLE_PATHS) {
      const fileHandle = await resolveFileForRead(this.dirHandle, relPath);
      if (!fileHandle) continue;
      let rawText: string;
      try {
        const fileObj = await fileHandle.getFile();
        rawText = await fileObj.text();
      } catch {
        continue;
      }
      const normalized = normalizeLf(rawText);
      const diskHash = sha256HexSync(normalized);
      const prevHash = this.lastSyncedHashes.get(relPath);
      if (prevHash !== diskHash) {
        externalDiskFiles[relPath] = normalized;
        this.lastSyncedHashes.set(relPath, diskHash);
      }
    }

    const diskChangedKeys = Object.keys(externalDiskFiles);
    if (diskChangedKeys.length === 0) {
      return { changed: false, changedFiles: [], nextSnapshot: current };
    }

    const { snapshot: nextSnapshot, changedPaths } = applyWorkspaceFilesToSnapshot(
      externalDiskFiles,
      current,
    );

    if (changedPaths.length === 0) {
      return { changed: false, changedFiles: [], nextSnapshot: current };
    }

    return {
      changed: true,
      changedFiles: changedPaths,
      nextSnapshot,
    };
  }
}
