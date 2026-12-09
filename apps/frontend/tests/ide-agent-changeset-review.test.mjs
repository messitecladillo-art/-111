import assert from 'node:assert/strict';
import test from 'node:test';

import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { runIdeAgentWorkflow } from '../lib/ide/ide-agent-runner.ts';
import { VIRTUAL_FILE_PATHS } from '../lib/ide/project-fs.ts';
import { verifyResearchQuality } from '../lib/research-quality.ts';

const FORBIDDEN_BRACKETS_RE = /[【】「」『』]/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;

function buildRichSurveyCsv() {
  const rows = [
    '序号,所用时间,渠道,服务清晰,操作便利,价格透明,注意力请选4,总体满意',
    '1,180,校园,5,5,4,4,5',
    '2,195,社区,4,4,4,4,4',
    '3,210,校园,3,4,3,4,4',
    '4,165,社区,2,3,2,4,2',
    '5,240,校园,5,4,5,4,5',
    '6,155,社区,4,3,4,4,4',
    '7,175,校园,2,2,3,4,2',
    '8,220,社区,5,5,5,4,5',
    '9,190,校园,3,3,4,4,3',
    '10,205,社区,4,5,4,4,4',
    '11,170,校园,1,2,2,4,1',
    '12,230,社区,4,4,3,4,4',
    '13,185,校园,3,4,4,4,4',
    '14,198,社区,5,4,4,4,5',
    '15,160,校园,2,3,3,4,3',
    // Speeder + failed attention + straightliner rows that 4-stage QC must catch
    '16,12,校园,5,5,5,1,5',
    '17,10,社区,3,3,3,2,3',
    // Exact duplicate answer row of row 1
    '18,182,校园,5,5,4,4,5',
  ];
  return rows.join('\n');
}

function makeInitialSnapshot() {
  const report = createEditorContent();
  return {
    projectTitle: '智慧社区便民服务调研',
    report,
    design: null,
    dataset: null,
  };
}

test('runIdeAgentWorkflow executes deterministic 4-stage QC + OLS + IPA + K-means on CSV and stages verified ChangeSet', async () => {
  const snapshot = makeInitialSnapshot();
  const progressLog = [];

  const result = await runIdeAgentWorkflow({
    prompt: '@全流程成稿 请清洗并建模生成候选报告',
    snapshot,
    files: [{ name: 'fieldwork_2026.csv', text: buildRichSurveyCsv() }],
    onProgress: step => progressLog.push({ ...step }),
  });

  assert.ok(progressLog.length >= 5, 'Should emit incremental progress updates');
  assert.equal(result.steps.length, 5);
  assert.ok(result.candidate, 'Must stage a candidate snapshot without mutating original');
  assert.ok(result.changeSet && result.changeSet.totalChanged >= 4, 'Must stage multi-file ChangeSet');

  // Original snapshot remains untouched
  assert.equal(snapshot.dataset, null);
  assert.equal(snapshot.report.quality, undefined);

  // Verify 4-stage QC excluded speeder/attention/straightliner/duplicate rows
  assert.ok(result.candidate.dataset);
  assert.ok(result.candidate.dataset.table.rows.length < 18, '4-stage QC should filter invalid rows');
  assert.ok(result.candidate.dataset.table.rows.length >= 14, '4-stage QC should retain valid respondents');

  // Verify registered statistical models include QC, frequency, numeric, alpha, spearman, groups, OLS, IPA, K-means
  const quality = result.candidate.report.quality;
  assert.ok(quality, 'Candidate report must contain ResearchQuality');
  await verifyResearchQuality(quality);

  const methods = new Set(quality.results.map(r => r.method));
  for (const requiredMethod of ['quality-control', 'frequency', 'numeric', 'alpha', 'spearman', 'groups', 'regression', 'ipa', 'kmeans']) {
    assert.ok(methods.has(requiredMethod), `Expected registered model method "${requiredMethod}", got: ${[...methods].join(', ')}`);
  }

  assert.ok(quality.findings.length >= 2, 'Should synthesize confirmed findings');
  assert.ok(result.candidate.report.latex?.body.length > 100, 'Should sync CTeX main.tex source');

  // Strict de-tech & typography check on generated prose and summary
  assert.doesNotMatch(result.assistantSummary, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(result.assistantSummary, ZERO_P_RE);
  for (const sec of result.candidate.report.report) {
    assert.doesNotMatch(sec.body, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(sec.body, ZERO_P_RE);
  }
});

test('runIdeAgentWorkflow stages ChangeSet from attached JSON full project backup without silent overwrite', async () => {
  const snapshot = makeInitialSnapshot();
  const backupReport = parseEditorContent({
    ...createEditorContent(),
    title: '导入的国赛示范工程',
    subtitle: '第十七届双卷备份验证',
  });
  backupReport.report[0].body = '这是从本地工程备份文件恢复的摘要段落内容，用于验证变更审阅卡片。';

  const result = await runIdeAgentWorkflow({
    prompt: '请恢复这份工程备份并展示差异',
    snapshot,
    files: [{ name: 'project_backup.json', text: JSON.stringify(backupReport) }],
  });

  assert.ok(result.candidate);
  assert.ok(result.changeSet);
  assert.equal(result.candidate.report.title, '导入的国赛示范工程');
  assert.ok(result.changeSet.files.some(f => f.path === VIRTUAL_FILE_PATHS.report));
  assert.equal(snapshot.report.title, '我的市场调查研究');
});

test('runIdeAgentWorkflow supports @问卷设计, @国赛精修润色, @编译PDF, @答辩追问手卡, and Q&A', async () => {
  const base = makeInitialSnapshot();

  const qRes = await runIdeAgentWorkflow({
    prompt: '@问卷设计 社区养老助餐满意度',
    snapshot: base,
  });
  assert.ok(qRes.candidate?.design && qRes.candidate.design.questions.length >= 7);
  assert.ok(qRes.changeSet?.files.some(f => f.kind === 'questionnaire'));

  const polishRes = await runIdeAgentWorkflow({
    prompt: '@report.doc#三、数据质量与分析 请做学术边界润色',
    snapshot: base,
  });
  assert.ok(polishRes.candidate);
  assert.ok(polishRes.changeSet?.files.some(f => f.kind === 'report'));
  assert.equal(polishRes.suggestedAnchor, 'section-4');

  const texRes = await runIdeAgentWorkflow({
    prompt: '@编译PDF',
    snapshot: base,
  });
  assert.ok(texRes.candidate?.report.latex?.body.length);
  assert.ok(texRes.changeSet?.files.some(f => f.kind === 'latex'));

  const defRes = await runIdeAgentWorkflow({
    prompt: '@答辩追问手卡',
    snapshot: base,
  });
  assert.ok(defRes.candidate);
  assert.ok(defRes.changeSet?.files.some(f => f.kind === 'slides'));

  const qaRes = await runIdeAgentWorkflow({
    prompt: '目前我的报告还缺什么？',
    snapshot: base,
  });
  assert.equal(qaRes.candidate, null);
  assert.ok(qaRes.assistantSummary.includes('工作区概况'));
  assert.doesNotMatch(qaRes.assistantSummary, FORBIDDEN_BRACKETS_RE);
});
