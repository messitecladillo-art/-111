import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEditorContent } from '../lib/editor-model.ts';
import { blueprintSections } from '../lib/report-blueprint.ts';
import { draftableNode, draftFacts, factNumber, draftLine, draftRequest, draftSection, draftText, parseDraftReceipt, sectionText } from '../lib/agent/draft.ts';
import { reportPlan, sectionState } from '../lib/agent/report-plan.ts';
import { illuminate } from '../lib/agent/illumination.ts';
import { route } from '../lib/agent/router.ts';

// Placeholder results in the shape the analysis module registers; teaching-simulation numbers, no respondents.
const result = (id, method, more = {}) => ({ id, title: id, sourceName: 's.csv', sourceUrl: '', sourceHash: 'h', resultHash: `r-${id}`, classification: 'simulated', method, n: 212, total: 240,
  headers: ['类别', '频数', '有效样本占比 (%)'], rows: [['女', 115, 54.245], ['男', 97, 45.755]], metrics: [{ label: '有效类别数', value: 2 }, { label: '缺失', value: null }], warnings: [], ...more });
const frame = { ...result('城区居民抽样框', 'sampling-frame', { n: 0, total: 0, rows: [['街道', '所有街道']], metrics: [{ label: '计划有效样本', value: 300 }] }) };
const held = { results: [result('受访者构成', 'frequency', { variables: ['性别'] }), result('年级差异', 'crosstab', { headers: ['行类别', '列类别', '频数', '行内占比 (%)'], rows: [['大一', '满意', 20, 40]] }), frame],
  findings: [{ id: 'f', title: '高年级满意度更低', status: 'confirmed', interpretation: '差异来自开放时间。', scope: '本校。', action: '延长开放。', evidenceIds: ['年级差异'], confirmedHashes: { 年级差异: 'r-年级差异' } }],
  pending: false, placed: [] };

test('facts carry the numbers of registered results, the section’s own first, each with the value its placeholder takes', () => {
  const facts = draftFacts(held, 'sample.profile');
  assert.deepEqual(facts[0], { id: 'F1', text: '「受访者构成」：频数分析，有效样本 212（共 240），教学模拟数据', value: '212' }, 'a result of this section comes first');
  assert.ok(facts.some(f => f.text === '「受访者构成」的有效类别数为 2' && f.value === '2'));
  assert.ok(facts.some(f => f.text === '「受访者构成」中「女」的有效样本占比为 54.24%' && f.value === '54.24%'), 'a share keeps its percent sign');
  assert.ok(facts.some(f => f.text === '「年级差异」中「大一（列类别：满意）」的频数为 20'));
  assert.ok(facts.some(f => f.text === '「城区居民抽样框」的计划有效样本为 300'), 'a frame gives its planned sample');
  assert.ok(!facts.some(f => /缺失/.test(f.text)), 'a statistic without a value is not a fact');
  assert.ok(facts.every((f, i) => f.id === `F${i + 1}` && f.text.length <= 160));
  const many = { ...held, results: Array.from({ length: 30 }, (_, i) => result(`结果${i}`, 'frequency')) };
  assert.equal(draftFacts(many, 'sample.profile').length, 80, 'at most eighty');
});

test('a row keeps every column that changes what its number means, and numbers as tables print them count', () => {
  // A screening rule that only flags its rows: the model must read "仅标记", or it writes the sample as cut by it.
  const screening = result('问卷质量筛查', 'quality-control', { headers: ['规则', '判定标准', '标记份数', '处理'], rows: [['答案完全重复', '除编号、时间、时长和 IP 列外所有答案相同的第 2 份及以后', 522, '仅标记']], metrics: [] });
  const regression = result('回归估计', 'regression', { headers: ['变量', '非标准化系数 B', '标准误', 'p'], rows: [['（截距）', '−1.778', 0.098, '<0.001'], ['适口性', '0.396', '—', '<0.001']], metrics: [] });
  const facts = draftFacts({ ...held, results: [screening, regression] }, 'data.cleaning');
  const flagged = facts.find(f => f.value === '522');
  assert.match(flagged.text, /「答案完全重复（判定标准：.+；处理：仅标记）」的标记份数为 522/u);
  assert.ok(facts.some(f => f.text === '「回归估计」中「（截距）」的非标准化系数 B为 −1.778' && f.value === '−1.778'), 'a typographic minus is a number, not part of the name');
  assert.ok(facts.some(f => f.text === '「回归估计」中「（截距）」的标准误为 0.098'));
  assert.ok(facts.some(f => f.text === '「回归估计」中「适口性」的非标准化系数 B为 0.396'));
  assert.ok(facts.some(f => f.text === '「回归估计」中「适口性」的p为 <0.001' && f.value === '<0.001'), 'a bound is cited as printed; an empty cell is skipped');
});

test('the request names the section, the project, the facts and the findings, and never the data', () => {
  const content = { ...createEditorContent(), title: '社区体育设施满意度调查', report: blueprintSections(), quality: { version: 1, results: held.results, findings: held.findings } };
  const { request, facts } = draftRequest({ nodeId: 'intro.background', held, content, design: { objective: '找出改进的优先次序', population: '本市居民', title: '' }, service: { id: 's', revision: 2 } });
  assert.equal(request.section.node, 'intro.background');
  assert.equal(request.section.title, '研究背景');
  assert.ok(request.section.moves.length > 0 && request.section.purpose);
  assert.deepEqual(request.project, { title: '社区体育设施满意度调查', objective: '找出改进的优先次序', population: '本市居民' });
  assert.deepEqual(request.facts, facts.map(({ id, text }) => ({ id, text })), 'the model sees statements, not the values that replace placeholders');
  assert.deepEqual(request.findings.map(f => f.title), ['高年级满意度更低']);
  assert.ok(!JSON.stringify(request).includes('"rows"'));
  assert.equal(request.consent, true);
  assert.deepEqual([request.serviceId, request.serviceRevision], ['s', 2]);
});

test('a draft fills each placeholder with its fact’s value, keeps the model’s words literal, and drops paragraphs with numbers of their own', () => {
  const facts = [{ id: 'F1', text: '…', value: '212' }, { id: 'F2', text: '…', value: '54.25%' }];
  const receipt = parseDraftReceipt({ id: 'd', status: 'ready', node: 'sample.profile', droppedParagraphs: 1, errorCode: null, paragraphs: [
    { text: '有效样本为{F1}，女性占{F2}。' }, { text: '调查覆盖了 5 个街道。' }, { text: '引用{F9}。' }, { text: '公式 $x$ 与引用 [[图:abc]] 不应生效。' }] }, new Set(['F1', 'F2']));
  assert.equal(receipt.paragraphs.length, 2);
  assert.equal(receipt.droppedParagraphs, 3);
  assert.equal(draftText(receipt.paragraphs[0], facts), '有效样本为212，女性占54.25%。');
  assert.equal(draftText(receipt.paragraphs[1], facts), String.raw`公式 \$x\$ 与引用 ［［图:abc］］ 不应生效。`);
  assert.deepEqual(draftLine(receipt.paragraphs[0], facts), [{ text: '有效样本为', mark: 'cyan' }, { text: '212', mark: 'gold' }, { text: '，女性占', mark: 'cyan' }, { text: '54.25%', mark: 'gold' }, { text: '。', mark: 'cyan' }]);
  assert.throws(() => parseDraftReceipt({ id: 'd', status: 'done' }));
});

test('a section is named by its title or the words that recognise it; references and appendices are not drafted', () => {
  assert.equal(draftableNode('研究背景')?.id, 'intro.background');
  assert.equal(draftableNode('样本特征分析')?.id, 'sample.profile');
  assert.equal(draftableNode('研究项目简介'), null, 'a chapter heading is not drafted; its sections are');
  assert.equal(draftableNode('绪论'), null);
  assert.equal(draftableNode('参考文献'), null);
  assert.equal(draftableNode('随便什么'), null);
  const section = draftSection('intro.background');
  assert.ok(section.length === null || (section.length.length === 2 && section.length[0] <= section.length[1]));
  assert.ok(section.moves.length <= 8 && section.needs.every(n => n.length <= 40));
});

test('the plan lays out the blueprint the project calls for, with what each section has and lacks', () => {
  const base = { ...createEditorContent(), report: blueprintSections({ nodes: [] }), quality: { version: 1, results: held.results, findings: [] } };
  const bodyOf = (content, nodeId, text) => ({ ...content, report: content.report.map(s => s.id === `bp-${nodeId}` ? { ...s, body: text } : s) });
  const written = bodyOf(base, 'intro.background', '研究背景写了一些。'.repeat(10));
  const plan = reportPlan(written, null, ['compare.tests']);
  const of = id => plan.sections.find(s => s.node === id);
  assert.equal(of('intro.background').present, true);
  assert.equal(sectionState(of('intro.background')), 'partial', 'started but short of its length');
  assert.ok(of('compare.tests') && !of('compare.tests').present && sectionState(of('compare.tests')) === 'missing', 'a registered result makes room for its section');
  assert.equal(of('compare.tests').draftable, false, 'analysis sections get their numbers by placing results');
  assert.equal(of('intro.background').draftable, true);
  assert.ok(!plan.sections.some(s => s.node === 'references'), 'back matter is not planned here');
  assert.equal(sectionText(written, 'intro.background'), '研究背景写了一些。'.repeat(10));
});

test('/写报告 shows the plan and the next step; /起草 and everyday phrasings name a section to draft', () => {
  const content = { ...createEditorContent(), report: blueprintSections({ nodes: [] }), quality: { version: 1, results: held.results, findings: [] } };
  const plan = reportPlan(content, null, held.results.map(() => 'sample.profile'));
  const ctx = { room: null, light: illuminate({ design: null, dataset: null, report: null, resultPending: false }), traces: [], results: held, plan };
  const turn = route('/写报告', ctx).turn, rows = turn.cards[0].lines.map(line => line.map(s => s.text).join(''));
  assert.ok(rows.includes('绪论'), 'chapters are headings');
  assert.ok(rows.some(r => /^　○ 研究背景　已写 0 字/.test(r)));
  assert.equal(turn.chips[0].action.text, '把结果写进报告', 'registered results go in first');
  assert.deepEqual(route('写报告', ctx), route('/写报告', ctx));
  assert.deepEqual(route('/起草 研究背景', ctx), { draft: 'intro.background' });
  assert.deepEqual(route('帮我写研究背景', ctx), { draft: 'intro.background' });
  assert.deepEqual(route('起草「研究意义」', ctx), { draft: 'intro.significance' });
  assert.ok('generate' in route('帮我出一份社区体育设施满意度的问卷', ctx), 'a questionnaire is still drafted as one');
  assert.match(route('/起草 不存在的章节', ctx).turn.lines.flat().map(s => s.text).join(''), /报告蓝图里没有“不存在的章节”/);
  assert.ok(route('/起草', ctx).turn.chips.length > 0, 'without a section, the sections to choose from');
  assert.match(route('/写报告', { ...ctx, plan: null }).turn.lines.flat().map(s => s.text).join(''), /还没有打开报告与 PPT/);
});

test('the abstract and the conclusions are drafted from an outline of the rest of the report; other sections are not', async () => {
  const { reportOutline, SYNTHESIS_NODES } = await import('../lib/agent/draft.ts');
  const base = { ...createEditorContent(), report: blueprintSections({ nodes: [] }), quality: { version: 1, results: held.results, findings: [] } };
  const content = { ...base, report: base.report.map(s => s.id === 'bp-intro.background' ? { ...s, body: '研究背景写了一些。'.repeat(80) }
    : s.id === 'bp-conclusion.findings' ? { ...s, body: '本节自己的结论。' } : s) };
  const outline = reportOutline(content, 'abstract');
  assert.equal(outline.length, 2, 'only sections with written text');
  assert.match(outline[0].title, /研究背景/);
  assert.ok(outline[0].excerpt.length <= 400 && outline[0].excerpt.endsWith('…'));
  assert.ok(!reportOutline(content, 'conclusion.findings').some(o => /调查结论/.test(o.title)), 'a section is not its own outline');
  const service = { id: 's', revision: 1 };
  assert.deepEqual(draftRequest({ nodeId: 'abstract', held, content, design: null, service }).request.outline, outline);
  assert.equal('outline' in draftRequest({ nodeId: 'intro.background', held, content, design: null, service }).request, false);
  assert.deepEqual([...SYNTHESIS_NODES], ['abstract', 'conclusion.findings', 'conclusion.suggestions', 'conclusion.limits']);
});

test('a full report shares one excerpt budget, so drafting the abstract stays within the prompt limit', async () => {
  const { reportOutline } = await import('../lib/agent/draft.ts');
  const base = { ...createEditorContent(), report: blueprintSections({ includeOptional: true }), quality: { version: 1, results: held.results, findings: [] } };
  const content = { ...base, report: base.report.map(s => ({ ...s, body: '这一节写满了正文内容。'.repeat(60) })) };
  const outline = reportOutline(content, 'abstract');
  assert.ok(outline.length >= 20, `a full report: ${outline.length} sections`);
  assert.ok(outline.every(o => o.excerpt.length <= Math.floor(6000 / outline.length) && o.excerpt.length >= 80));
  assert.ok(outline.reduce((s, o) => s + o.excerpt.length, 0) <= 6000);
  const service = { id: 's', revision: 1 };
  const bytes = new TextEncoder().encode(JSON.stringify(draftRequest({ nodeId: 'abstract', held, content, design: null, service }).request)).length;
  assert.ok(bytes < 30000, `request ${bytes} bytes leaves room under the 40000-byte prompt limit`);
});

test('past the cap, the outline keeps the opening sections and the last ones, where findings and suggestions are', async () => {
  const { reportOutline, MAX_OUTLINE } = await import('../lib/agent/draft.ts');
  const sections = Array.from({ length: 70 }, (_, i) => ({ id: `s${i}`, title: `第${i + 1}节`, body: `第${i + 1}节的正文。`, source: '', blocks: [] }));
  const outline = reportOutline({ ...createEditorContent(), report: sections }, 'abstract');
  assert.equal(outline.length, MAX_OUTLINE);
  assert.deepEqual([outline[0].title, outline[19].title, outline[20].title, outline.at(-1).title], ['第1节', '第20节', '第31节', '第70节']);
});

test('a section still holding the starting template says nothing yet, so it is not in the outline', async () => {
  const { reportOutline } = await import('../lib/agent/draft.ts');
  const template = createEditorContent();
  assert.deepEqual(reportOutline(template, 'abstract'), []);
  const written = { ...template, report: template.report.map((s, i) => (i === 1 ? { ...s, body: '作者自己写的一段。' } : s)) };
  assert.deepEqual(reportOutline(written, 'abstract').map(o => o.excerpt), ['作者自己写的一段。']);
});

test('the outline reads callouts and citations, names untitled sections, and yields to heavy facts', async () => {
  const { reportOutline } = await import('../lib/agent/draft.ts');
  const sections = [
    { id: 'a', title: '   ', body: '无标题的一节也写了内容。', source: '', blocks: [] },
    { id: 'b', title: '现存问题归纳', body: '', source: '', blocks: [{ id: 'c', kind: 'callout', text: '提示框里写的是主要问题。', evidenceId: '', valueColumn: 1 }] },
  ];
  assert.deepEqual(reportOutline({ ...createEditorContent(), report: sections }, 'abstract'), [{ title: '未命名章节', excerpt: '无标题的一节也写了内容。' }, { title: '现存问题归纳', excerpt: '提示框里写的是主要问题。' }]);
  assert.deepEqual(reportOutline({ ...createEditorContent(), report: sections }, 'abstract', 0).map(o => o.excerpt), ['', ''], 'no budget: titles alone');
  // A full report whose abstract already holds 3000 characters: the outline gives way so the request stays in bounds.
  const base = { ...createEditorContent(), report: blueprintSections({ includeOptional: true }), quality: { version: 1, results: held.results, findings: [] } };
  const content = { ...base, report: base.report.map(s => ({ ...s, body: (s.id === 'bp-abstract' ? '摘要已有的正文。' : '这一节写满了正文内容。').repeat(400) })) };
  const request = draftRequest({ nodeId: 'abstract', held, content, design: null, service: { id: 's', revision: 1 } }).request;
  assert.ok(new TextEncoder().encode(JSON.stringify(request)).length <= 34000);
  assert.ok(request.outline.length >= 20 && request.outline.every(o => o.excerpt.length < 400), 'every section kept, excerpts shortened');
});

test('a fact prints its number as the report does: p below 0.001 as "<0.001", never scientific notation', () => {
  assert.equal(factNumber('p 值', 6.211e-47), '<0.001');
  assert.equal(factNumber('显著性', 0.0004), '<0.001');
  assert.equal(factNumber('p', 0.0123), '0.012');
  assert.equal(factNumber('Cramér V', 0.09234), '0.092');
  assert.equal(factNumber('F', 187.5432), '187.54');
  assert.equal(factNumber('均值', 4.3), '4.3');
  assert.equal(factNumber('n', 641), '641');
  assert.ok(!/e[-+]/u.test(factNumber('系数', 1.2e-9)), 'no scientific notation for tiny values either');
  assert.equal(draftRequest({ nodeId: 'intro.background', held, content: createEditorContent(), design: null, service: { id: 's', revision: 1 }, existingText: '用户自定义模板\u0007'.repeat(3) }).request.existing, '用户自定义模板'.repeat(3));
  assert.deepEqual(route('请起草「摘要」这一节', { room: null, light: illuminate({ design: null, dataset: null, report: null, resultPending: false }), traces: [], results: held, plan: null }), { draft: 'abstract' });
});

test('abstract draftSection enforces 900-1020 single-page gold range and draftFacts stratifies across all report stages', () => {
  const sec = draftSection('abstract');
  assert.deepEqual(sec.length, [900, 1020]);
  assert.ok(sec.moves.some(m => m.includes('禁独立报模型菜名')));
  assert.ok(sec.moves.some(m => m.includes('文献综述不入摘要')));

  const manyRows = Array.from({ length: 6 }, (_, i) => [`行${i + 1}`, 10 + i, 20 + i]);
  const multiStage = {
    ...held,
    results: [
      result('问卷质量筛查', 'quality-control', { rows: manyRows, metrics: [{ label: '有效率 (%)', value: 90.27 }] }),
      result('样本特征分布', 'frequency', { rows: manyRows, metrics: [{ label: '样本量', value: 668 }] }),
      result('七区空间交叉', 'crosstab', { rows: manyRows, metrics: [{ label: '卡方', value: 35.69 }] }),
      result('客群聚类画像', 'cluster', { rows: manyRows, metrics: [{ label: '轮廓系数', value: 0.612 }] }),
      ...Array.from({ length: 12 }, (_, i) => result(`多元回归分表${i + 1}`, 'regression', { rows: manyRows, metrics: [{ label: 'R²', value: 0.681 }] })),
    ],
  };
  const facts = draftFacts(multiStage, 'abstract');
  assert.equal(facts.length, 80);
  assert.ok(facts.every((f, i) => f.id === `F${i + 1}`));
  assert.ok(facts.some(f => f.text.includes('问卷质量筛查')), 'early data-cleaning stage must not be starved');
  assert.ok(facts.some(f => f.text.includes('样本特征分布')), 'sample profile stage must appear');
  assert.ok(facts.some(f => f.text.includes('客群聚类画像')), 'cluster stage must appear');
  assert.ok(facts.some(f => f.text.includes('多元回归分表12')), 'latest regression stage must appear');
});

test('draft-lite extracts full 7 statistical columns (including p and 95% CI), up to 16 model rows, and stage-balanced abstract facts', async () => {
  const draftLite = await import('../lib/agent/draft-lite.ts');
  assert.equal(draftLite.MAX_FACTS, 140);

  const olsRows = Array.from({ length: 18 }, (_, i) => [
    `预测变量${i + 1}`,
    Number((0.12 + i * 0.03).toFixed(3)),
    0.045,
    Number((0.08 + i * 0.02).toFixed(3)),
    Number((2.4 + i * 0.35).toFixed(2)),
    i < 10 ? '<0.001' : '0.018',
    Number((1.15 + i * 0.08).toFixed(2)),
  ]);
  const ols = result('多元线性回归', 'regression', {
    headers: ['变量', 'B', 'SE', 'β', 't', 'p', 'VIF'],
    rows: olsRows,
    metrics: [
      { label: 'R²', value: 0.684 },
      { label: '调整 R²', value: 0.662 },
      { label: 'F', value: 31.42 },
      { label: 'p 值', value: 0.00001 },
      { label: '最大 VIF', value: 2.41 },
    ],
  });
  const olsFacts = draftLite.draftFacts({ ...held, results: [ols] }, 'drivers.model');
  assert.ok(olsFacts.some(f => f.text.includes('「预测变量1」的β为 0.08') && f.value === '0.08'));
  assert.ok(olsFacts.some(f => f.text.includes('「预测变量1」的t为 2.4') && f.value === '2.4'));
  assert.ok(olsFacts.some(f => f.text.includes('「预测变量1」的p为 <0.001') && f.value === '<0.001'));
  assert.ok(olsFacts.some(f => f.text.includes('「预测变量1」的VIF为 1.15') && f.value === '1.15'));
  assert.ok(olsFacts.some(f => f.text.includes('「预测变量16」的VIF为 2.35') && f.value === '2.35'), 'up to 16 model rows must be extracted');
  assert.ok(!olsFacts.some(f => f.text.includes('「预测变量17」')), 'rows beyond 16 are capped');

  const logit = result('二元 Logistic 回归', 'logistic', {
    headers: ['自变量', 'B', 'SE', 'Wald z', 'p', 'OR', '95% CI', 'AME'],
    rows: [
      ['核销便利度', 0.482, 0.125, 3.856, '<0.001', 1.619, '[1.120, 2.340]', 0.084],
      ['价格敏感度', '−0.315', 0.098, '−3.214', '0.001', 0.73, '[0.602, 0.885]', '−0.055'],
    ],
    metrics: [
      { label: 'McFadden 伪 R²', value: 0.246 },
      { label: '95% CI 下限', value: 1.12 },
    ],
  });
  const logitFacts = draftLite.draftFacts({ ...held, results: [logit] }, 'drivers.model');
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的B为 0.482') && f.value === '0.482'));
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的SE为 0.125') && f.value === '0.125'));
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的Wald z为 3.86') && f.value === '3.86'));
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的p为 <0.001') && f.value === '<0.001'));
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的OR为 1.62') && f.value === '1.62'));
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的95% CI为 [1.120, 2.340]') && f.value === '[1.120, 2.340]'), '95% CI formatted interval must be preserved verbatim');
  assert.ok(logitFacts.some(f => f.text.includes('「核销便利度」的AME为 0.084') && f.value === '0.084'), '7th statistical column (AME) must be preserved');
  assert.ok(logitFacts.some(f => f.text.includes('的95% CI 下限为 1.12') && f.value === '1.12'), '95% CI numeric label must not receive a spurious percent sign');

  const manyRows = Array.from({ length: 8 }, (_, i) => [`行${i + 1}`, 10 + i, 20 + i]);
  const multiStage = {
    ...held,
    results: [
      frame,
      result('信度检验', 'alpha', { rows: manyRows, metrics: [{ label: 'Cronbach α', value: 0.892 }] }),
      result('样本特征分布', 'frequency', { rows: manyRows, metrics: [{ label: '样本量', value: 668 }] }),
      result('客群聚类画像', 'cluster', { rows: manyRows, metrics: [{ label: '轮廓系数', value: 0.612 }] }),
      result('IPA 象限诊断', 'ipa', { rows: manyRows, metrics: [{ label: '高重要低表现项数', value: 4 }] }),
      ...Array.from({ length: 12 }, (_, i) => result(`多元回归分表${i + 1}`, 'regression', { rows: olsRows, headers: ols.headers, metrics: [{ label: 'R²', value: 0.681 }] })),
    ],
  };
  const abstractFacts = draftLite.draftFacts(multiStage, 'abstract');
  assert.equal(abstractFacts.length, 140);
  assert.ok(abstractFacts.some(f => f.text.includes('城区居民抽样框')), 'sampling stage must appear in abstract facts');
  assert.ok(abstractFacts.some(f => f.text.includes('信度检验')), 'reliability stage must appear in abstract facts');
  assert.ok(abstractFacts.some(f => f.text.includes('多元回归分表12')), 'regression stage must appear in abstract facts');
  assert.ok(abstractFacts.some(f => f.text.includes('客群聚类画像')), 'cluster stage must appear in abstract facts');
  assert.ok(abstractFacts.some(f => f.text.includes('IPA 象限诊断')), 'IPA stage must appear in abstract facts');

  const heavyLong = {
    ...held,
    results: Array.from({ length: 20 }, (_, i) =>
      result(`超长标题实证稳健性检验分析模型结果${i + 1}`.repeat(2), 'regression', {
        headers: ['自变量名称与指标说明', '非标准化回归系数估计值', '标准误估计值', '标准化系数估计值', '检验统计量值', '显著性水平p', '方差膨胀因子VIF'],
        rows: Array.from({ length: 10 }, (__, j) => [`超长自变量业务构念指标名称条目${j + 1}`, 0.412, 0.058, 0.351, 7.103, '<0.001', 1.42]),
      }),
    ),
  };
  const built = draftLite.draftRequest({
    nodeId: 'drivers.model',
    held: heavyLong,
    content: createEditorContent(),
    design: null,
    service: { id: 's', revision: 1 },
    existingText: '已有正文内容。'.repeat(400),
  });
  assert.equal(built.facts.length, built.request.facts.length, 'facts and request.facts must stay 1:1 aligned');
  assert.ok(new TextEncoder().encode(JSON.stringify(built.request)).length <= 34000, 'request must stay within 34000-byte prompt budget');
});

test('draft-lite parseDraftReceipt matches backend structural-number allowance and placeholder-smuggling protection, and draft-client imports draft-lite', async () => {
  const fs = await import('node:fs');
  const draftClientSrc = fs.readFileSync(new URL('../components/agent/draft-client.ts', import.meta.url), 'utf8');
  assert.match(draftClientSrc, /from\s+['"]@\/lib\/agent\/draft-lite['"]/u, 'draft-client.ts must import parseDraftReceipt from draft-lite');
  assert.doesNotMatch(draftClientSrc, /from\s+['"]@\/lib\/agent\/draft['"]/u, 'draft-client.ts must not import parseDraftReceipt from frozen draft.ts');

  const { parseDraftReceipt: parseDraftReceiptLite } = await import('../lib/agent/draft-lite.ts');
  const factIds = new Set(['F1', 'F2']);

  const allowedParagraphs = [
    { text: '量表部分由Q1至Q24构成，其中题项Q12与q3采用5点李克特量表测度，均值为{F1}。' },
    { text: '问卷同时包含3级量表与7级量表维度，覆盖核心构念并保持5级量表单调口径。' },
    { text: '第1章界定研究背景，第3章第2节完成抽样设计，第1类与第2组差异见第4步及第2维度第3阶段分析，效应量为{F2}。' },
    { text: '回归优势比的95%置信区间为{F1}，稳健性检验同步核对95% CI、99% CI与90%置信区间边界。' },
  ];
  const accepted = parseDraftReceiptLite(
    {
      id: 'draft-parity-ok',
      status: 'ready',
      node: 'drivers.model',
      droppedParagraphs: 0,
      errorCode: null,
      usage: { inputTokens: 120, outputTokens: 80 },
      paragraphs: allowedParagraphs,
    },
    factIds,
  );
  assert.equal(accepted.droppedParagraphs, 0);
  assert.equal(accepted.paragraphs.length, allowedParagraphs.length);
  assert.deepEqual(accepted.usage, { inputTokens: 120, outputTokens: 80 });
  assert.ok(accepted.paragraphs[0].text.includes('Q12') && accepted.paragraphs[0].text.includes('5点李克特量表'));
  assert.ok(accepted.paragraphs[2].text.includes('第1类') && accepted.paragraphs[2].text.includes('第3章'));
  assert.ok(accepted.paragraphs[3].text.includes('95% CI') && accepted.paragraphs[3].text.includes('95%置信区间'));

  const rejectedCases = [
    '采用5级量表测度后，满意度得分为3.85分。',
    '第1类客群占比为68.4%，为全样本最大细分群体。',
    '本次调研共回收有效问卷120人。',
    '题项Q12的样本均值达到4.23，显著高于中位数。',
    '核心自变量回归系数显著（p = 0.002），关联方向稳健。',
    '有95%的受访者对社区服务表示满意。',
    '优势比的95% CI为[1.12, 2.34]，不包含基准值。',
    '样本量Q500份进入最终模型。',
    '采用4级量表或15级量表进行评分。',
    '使用全角数字６８.５％伪装统计占比。',
    '尝试通过占位符拆字偷渡Q{F1}5与9{F1}5% CI。',
    '尝试通过占位符拆字偷渡第{F1}1类客群占比。',
    '尝试通过占位符拆字偷渡第1{F1}类客群占比。',
    '尝试通过占位符拆字偷渡5{F1}级量表得分。',
    '尝试通过前置占位符拼接{F1}5级量表得分。',
    '尝试通过占位符拆字偷渡95{F1}% CI边界。',
    '尝试通过占位符拆字偷渡95%{F1}CI边界。',
    '尝试通过前置占位符拼接{F1}95% CI边界。',
    '尝试通过后置占位符拼接Q1{F1}得分。',
    '尝试通过前置占位符拼接{F1}Q12得分。',
    '引用不存在的占位符{F9}。',
    '包含控制字符\u0007的异常段落{F1}。',
  ];

  for (const badText of rejectedCases) {
    const receipt = parseDraftReceiptLite(
      {
        id: 'draft-parity-bad',
        status: 'ready',
        node: 'drivers.model',
        droppedParagraphs: 0,
        errorCode: null,
        usage: null,
        paragraphs: [{ text: badText }, { text: '严格通过占位符引用事实：{F1}。' }],
      },
      factIds,
    );
    assert.equal(receipt.droppedParagraphs, 1, `Expected rejected case to be dropped: ${badText}`);
    assert.equal(receipt.paragraphs.length, 1);
    assert.deepEqual(receipt.paragraphs[0].facts, ['F1']);
  }

  assert.throws(() => parseDraftReceiptLite({ id: 'd', status: 'done' }), /拟稿回执格式无效/);
});

