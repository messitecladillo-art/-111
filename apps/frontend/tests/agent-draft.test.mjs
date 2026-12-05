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
