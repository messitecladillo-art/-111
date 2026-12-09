import assert from 'node:assert/strict';
import test from 'node:test';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import {
  applySingleFileChangeToSnapshot,
  buildVirtualFileDragPayload,
  computeWorkspaceChangeSet,
  projectToVirtualTree,
  renameVirtualFileNode,
  VIRTUAL_FILE_PATHS,
} from '../lib/ide/project-fs.ts';
import { newQuestionnaire } from '../lib/questionnaire.ts';
import { DEMO_SURVEY_CSV, parseSurveyCsv } from '../lib/survey-analysis.ts';

function makeBaseSnapshot() {
  const report = createEditorContent();
  report.title = '社区适老化助餐服务实证调研报告';
  report.report.push({
    id: 'appendix-1',
    title: '附录一 调查问卷与变量编码表',
    body: '本附录汇总问卷题项与编码口径说明。',
    source: '课题组整理',
  });
  const design = newQuestionnaire();
  design.title = '社区助餐服务调查问卷';
  const table = parseSurveyCsv(DEMO_SURVEY_CSV);
  return {
    projectTitle: report.title,
    report,
    design,
    dataset: {
      name: 'silver_dining_raw.csv',
      sourceHash: 'a'.repeat(64),
      kind: 'user_provided',
      table,
      missingCodes: ['99'],
      lineage: ['原始导入 12 份'],
    },
  };
}

test('projectToVirtualTree maps project losslessly into 5 canonical folders with dynamic badges and chapter anchors', () => {
  const snap = makeBaseSnapshot();
  const tree = projectToVirtualTree(snap);

  assert.equal(tree.projectTitle, '社区适老化助餐服务实证调研报告');
  assert.deepEqual(
    tree.folders.map(f => f.id),
    [
      '01_文献与选题',
      '02_问卷与抽样',
      '03_数据与模型',
      '04_报告与排版',
      '05_路演与交付',
    ],
  );
  assert.equal(tree.files.length, 13);

  const byPath = new Map(tree.files.map(f => [f.path, f]));
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.references)?.badge, '0 篇');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.questionnaire)?.badge, '1 题');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.dataset)?.name, 'silver_dining_raw.csv');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.dataset)?.badge, 'n=12');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.models)?.badge, '0 模型');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.findings)?.badge, '0 发现');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.report)?.badge, '6 节');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.report)?.chapters?.length, 6);
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.latex)?.badge, 'CTeX · PDF');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.pageArt)?.badge, '封面·页框');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.appendices)?.badge, '1 节');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.slides)?.badge, '3 页');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.defense)?.badge, '600 秒');
  assert.equal(byPath.get(VIRTUAL_FILE_PATHS.exportBundle)?.badge, '双卷交付');
});

test('renameVirtualFileNode sanitizes unsafe chars, strips forbidden brackets, preserves extensions, and stays immutable', () => {
  const initial = {};
  const next1 = renameVirtualFileNode(
    initial,
    VIRTUAL_FILE_PATHS.dataset,
    '【清洗后】银发助餐:/样本',
    'silver_dining_raw.csv',
  );
  assert.deepEqual(initial, {});
  assert.equal(next1[VIRTUAL_FILE_PATHS.dataset], '清洗后银发助餐样本.csv');
  assert.doesNotMatch(next1[VIRTUAL_FILE_PATHS.dataset], /[【】「」『』<>:"/\\|?*]/u);

  const next2 = renameVirtualFileNode(next1, VIRTUAL_FILE_PATHS.report, '总决赛正本稿', 'report.doc');
  assert.equal(next2[VIRTUAL_FILE_PATHS.report], '总决赛正本稿.doc');

  const tree = projectToVirtualTree({ ...makeBaseSnapshot(), customNames: next2 });
  const renamedReport = tree.files.find(f => f.path === VIRTUAL_FILE_PATHS.report);
  assert.equal(renamedReport?.name, '总决赛正本稿.doc');
});

test('computeWorkspaceChangeSet computes accurate file diffs, section diffs, and supports single-file selective apply', () => {
  const before = makeBaseSnapshot();
  const afterReport = parseEditorContent({
    ...before.report,
    report: before.report.report.map((sec, idx) =>
      idx === 0
        ? { ...sec, body: '本研究围绕城市社区助餐服务覆盖率与满意度开展系统抽样调研，共获取有效样本 412 份。' }
        : sec,
    ),
    latex: {
      version: 1,
      body: '\\section{摘要}\n社区助餐实证研究。',
      reportHash: 'b'.repeat(64),
    },
  });
  const after = {
    ...before,
    report: afterReport,
  };

  const cs = computeWorkspaceChangeSet(before, after);
  assert.equal(cs.totalChanged, 2);
  assert.ok(cs.totalAddedChars > 20);
  const reportDiff = cs.files.find(f => f.kind === 'report');
  const latexDiff = cs.files.find(f => f.kind === 'latex');
  assert.ok(reportDiff);
  assert.ok(latexDiff);
  assert.equal(reportDiff.sectionDiffs?.length, 1);
  assert.equal(reportDiff.sectionDiffs?.[0].title, '摘要');
  assert.equal(latexDiff.status, 'added');

  // Selective apply of only latex leaves report body untouched
  const onlyLatexApplied = applySingleFileChangeToSnapshot(before, after, 'latex');
  assert.equal(onlyLatexApplied.report.latex?.body, after.report.latex?.body);
  assert.equal(onlyLatexApplied.report.report[0].body, before.report.report[0].body);
});

test('buildVirtualFileDragPayload builds EVIX_ASSET_DRAG_MIME compatible payload', () => {
  const tree = projectToVirtualTree(makeBaseSnapshot());
  const dsNode = tree.files.find(f => f.kind === 'dataset');
  assert.ok(dsNode);
  const payload = buildVirtualFileDragPayload(dsNode);
  assert.equal(payload.name, 'silver_dining_raw.csv');
  assert.equal(payload.category, 'dataset');
  assert.equal(payload.origin, '03_数据与模型');
  assert.equal(payload.artifactId, VIRTUAL_FILE_PATHS.dataset);
  assert.ok(payload.excerpt?.includes('n=12'));
});
