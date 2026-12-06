import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NODE_DEFS } from '../lib/canvas/catalog.ts';
import { connectionProblem, emptyDoc } from '../lib/canvas/graph.ts';
import { BENCHMARK_DIMENSIONS, BENCHMARK_TARGETS, benchmarkReport, isCaption, writtenLines } from '../lib/report-benchmark.ts';
import { scoreNationalJuryRubric } from '../lib/national-jury-rubric-scorer.ts';
import { blueprintSections, reportType } from '../lib/report-blueprint.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { newProjectReport } from '../lib/project-report.ts';
import { stratifiedSampleSize } from '../lib/sampling-planning.ts';
import { inferAgentCloudShape } from '../lib/topic-lab/cloud-shapes.ts';

const section = (id, title, body = '', extra = {}) => ({ id, title, body, source: '', ...extra });
const result = (id, extra = {}) => ({ id, title: '结果' + id, sourceName: '课题组问卷', sourceUrl: '', sourceHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
  classification: 'user_provided', method: 'crosstab', n: 400, total: 420, headers: ['类别', '人数'], rows: [['甲', 200], ['乙', 200]], metrics: [], warnings: [], ...extra });
const finding = (id, action) => ({ id, title: '发现' + id, question: '问题', evidenceIds: ['r1'], interpretation: '解释', alternatives: '其他解释', scope: '本样本', action, status: 'confirmed', confirmedHashes: { r1: 'b'.repeat(64) } });
const check = (report, id) => report.checks.find(c => c.id === id);

test('old guidance blocks are skipped, and captions are told apart from sentences about figures', () => {
  assert.deepEqual(writtenLines('【写作提示】说明\n1. 第一步\n2. 第二步\n\n真正的正文\n  \n第二段'), ['真正的正文', '第二段']);
  assert.ok(isCaption('图 3-1 抽样流程'));
  assert.ok(isCaption('表2 各量表的信度'));
  assert.ok(!isCaption('图3呈现了各群体的分布，城区居民占比更高。'));
});

test('guidance is not completed writing, and the blueprint is optional', () => {
  const report = benchmarkReport(createEditorContent());
  assert.ok(report.score < 50, String(report.score));
  assert.deepEqual(report.dimensions.map(d => d.label), Object.values(BENCHMARK_DIMENSIONS));
  for (const c of report.checks) {
    assert.ok(c.score >= 0 && c.score <= 1, c.id);
    assert.ok(c.detail.length > 4, c.id);
    if (c.status === 'pass' || c.status === 'na') assert.deepEqual(c.fixes, [], c.id);
  }
  assert.equal(check(report, 'chapters').status, 'na');
  assert.equal(check(report, 'abstract').status, 'fail', 'the old abstract hint is not counted as writing');
  assert.ok(report.checks.length >= 35);
});

test('the blueprint skeleton is structurally complete but does not earn credit for its own guidance', () => {
  const skeleton = benchmarkReport(newProjectReport('骨架'));
  assert.equal(check(skeleton, 'chapters').status, 'na');
  assert.equal(check(skeleton, 'unwritten').status, 'fail');
  assert.match(check(skeleton, 'unwritten').detail, /\d+ 节尚未撰写/);
  for (const id of ['questionnaire', 'aiDisclosure', 'reproducible']) {
    assert.equal(check(skeleton, id).status, 'partial', id);
    assert.match(check(skeleton, id).detail, /尚未填写/);
  }
  for (const id of ['abstract', 'sampling']) assert.equal(check(skeleton, id).status, 'fail', id);
  for (const id of ['references', 'tests', 'models']) assert.equal(check(skeleton, id).status, 'na', id);
  assert.ok(skeleton.score < 15, `headings alone earn little: ${skeleton.score}`);
});

test('a report that shows its evidence passes the checks built for it', () => {
  const content = createEditorContent();
  content.version = 2;
  content.quality = { version: 1, results: [result('r1'), result('r2', { classification: 'simulated' })], findings: [finding('f1', '由运营部门牵头，按月跟踪到场率指标'), finding('f2', '学校宣传部门负责，评估转化率'), finding('f3', '平台方执行，监测复购')] };
  content.report = [
    section('a', '摘要', '本研究面向城市居民开展问卷调查。'.repeat(60) + '\n关键词：满意度；抽样调查；Logistic 回归；IPA；聚类'),
    section('c1', '一、研究项目简介'), section('s11', '（一）研究背景', '近年来居民文化消费持续增长[1]，相关研究指出线下活动参与度仍有提升空间[2-3]。'),
    section('c2', '二、调查方案设计与实施'),
    section('s21', '（一）调查目的', '本次调查目的有三：识别影响参与意愿的因素，评价现有服务，提出改进方案。调查对象为在本市居住满半年的 18 岁以上居民。'),
    section('s22', '（二）抽样设计', '采用分层两阶段抽样。第一阶段按城区人口规模以 PPS 方式抽取街道，第二阶段在入样街道内系统抽取住户，样本量按比例估计的公式计算，置信水平 95%，允许误差 5%，计算得到最低样本量 385 份，考虑 10% 的无效率后计划发放 430 份。'.repeat(2),
      { blocks: [{ id: 'f', kind: 'formula', text: 'n_0=\\frac{z^2p(1-p)}{e^2}', evidenceId: '', valueColumn: 0 }, { id: 't', kind: 'table', text: '表 2-1 各阶段入样单位', evidenceId: 'r1', valueColumn: 1 }] }),
    section('s23', '（三）质量控制', '质量控制贯穿设计、实施、录入与清洗：问卷经两轮专家审阅与预调查修改；访员统一培训并使用标准话术；录入采用双人校验；清洗阶段剔除注意力题答错与作答时长过短的问卷。现场督导每日抽查 10% 的问卷并回访核实，发现问题当日纠正；数据录入后按编码表逐项核对，异常值回查原始问卷。所有调查员签署保密承诺，问卷编号与受访者信息分开保存。'),
    section('c3', '三、调查数据处理及检验'),
    section('s31', '（一）预调查', '预调查共发放问卷 60 份，回收有效问卷 56 份，据此删除了两道表述含糊的题目。'),
    section('s32', '（二）正式调查数据处理', '正式调查共发放 430 份，回收有效问卷 402 份，有效回收率为 93.5%。剔除规则包括注意力题答错、作答时长低于 90 秒以及逻辑矛盾。'),
    section('s33', '（三）正式调查数据检验', '各量表的 Cronbach α 系数均在 0.82 以上，KMO 值为 0.87，Bartlett 球形检验显著，适合进一步分析。'),
    section('c35', '四、样本特征与描述性分析'), section('s351', '（一）样本特征分析', '受访者中女性占 52.3%，18–34 岁占 41.0%，与全市人口结构基本一致。'),
    section('c4', '五、影响因素分析'),
    section('s41', '（一）差异检验与相关分析', '卡方检验显示不同年龄组的参与频率存在显著差异（χ²=18.4，p<0.001）。如图 4-1 所示，结合表 4-1 可知青年组参与更频繁。\n图 4-1 各年龄组参与频率\n表 4-1 卡方检验结果',
      { blocks: [{ id: 'c', kind: 'chart', text: '图 4-2 参与频率', evidenceId: 'r1', valueColumn: 1 }] }),
    section('s42', '（二）回归模型分析', '多分类 Logistic 回归的伪 R² 为 0.21，似然比检验显著，未发现严重的多重共线性（VIF 均小于 3）。'),
    section('c5', '六、评价与问题诊断'), section('s51', '（一）满意度与绩效评价', 'IPA 分析显示导览服务重要性高而满意度低，应优先改进。'),
    section('c6', '七、结论与建议'),
    section('s61', '（一）对策建议', '建议由街道文化站牵头、社区协会配合开展周末活动，以季度到场人次作为评估指标。'),
    section('s62', '（二）研究局限与展望', '本研究样本限于一个城市，结论外推需谨慎。'),
    section('r', '参考文献', '[1] 张某. 城市文化消费研究[J]. 统计研究, 2024, 41(2): 1-10.\n[2] 李某. 抽样调查[M]. 北京: 某出版社, 2020.\n[3] 王某. 居民活动参与[D]. 某大学, 2023.'),
    section('ap1', '附录1 调查问卷', '卷首语与全部题目。'), section('ap2', '附录2 数据与处理说明', '变量编码表。'), section('ap3', '附录3 人工智能工具使用说明', '使用某大模型润色第四章文字，人工核验全部数字。'),
  ];
  const report = benchmarkReport(content);
  for (const id of ['abstract', 'keywords', 'objectives', 'sampling', 'sampleSize', 'validRate', 'pilot', 'qualityControl',
    'findings', 'findingActions', 'executable', 'limitations', 'causal', 'questionnaire', 'aiDisclosure', 'referenceFormat', 'reproducible', 'captions', 'unwritten', 'traceable']) {
    assert.equal(check(report, id).status, 'pass', `${id}: ${check(report, id).detail}`);
  }
  for (const id of ['chapters','cleaning','reliability','validity','models','formulas','figureCount','tableCount']) assert.equal(check(report,id).status,'na',id);
  for (const id of ['tests','denominators','methods','diagnostics']) assert.equal(check(report,id).status,'fail',`${id}: legacy summary alone has no execution receipt`);
  assert.equal(check(report, 'simulated').status, 'na', 'the simulated result is registered but not used');
  assert.match(check(report, 'figureReferences').detail, /引用图表 2 次/);
  assert.ok(report.score > benchmarkReport(newProjectReport('骨架')).score);
});

test('adding methods, figures, tables or formulas cannot improve completeness by itself',()=>{
  const content={...createEditorContent(),version:2,quality:{version:1,results:[result('r1')],findings:[]}};
  content.report=[section('s','分析','当前样本的结构如下，见图1。',{blocks:[{id:'c',kind:'chart',text:'图1 分布',evidenceId:'r1',valueColumn:1}]})];
  const before=benchmarkReport(content);
  content.report[0].body+='\n参考方法包括回归、聚类、IPA、结构方程、Pearson 和方差分析。';
  for(let i=0;i<20;i++)content.report[0].blocks.push({id:'more'+i,kind:i%2?'table':'chart',text:'重复展示',evidenceId:'r1',valueColumn:1},{id:'formula'+i,kind:'formula',text:'x=y',evidenceId:'',valueColumn:0});
  const after=benchmarkReport(content);
  assert.ok(after.score<=before.score,`uncited stuffing must not raise score: before=${before.score}, after=${after.score}`);
  assert.ok(check(after,'figureReferences').score<check(before,'figureReferences').score);
  for(const id of ['models','formulas','figureCount','tableCount','length','numeric'])assert.equal(check(after,id).status,'na',id);
  assert.match(check(after,'models').detail,/方法名不证明运行/);
});

test('a method name or alpha title is never evidence of execution, and stale findings need review',()=>{
  const content={...createEditorContent(),version:2,quality:{version:1,results:[result('r1',{method:'frequency',title:'KMO 信度 α 回归'})],findings:[finding('f1','行动')]}};
  content.quality.findings[0].confirmedHashes.r1='c'.repeat(64);
  content.report=[section('s','回归与信度','这里介绍一种可选方法。',{blocks:[{id:'c',kind:'chart',text:'结果',evidenceId:'r1',valueColumn:1}]})];
  const report=benchmarkReport(content);
  assert.equal(check(report,'reliability').status,'na');assert.equal(check(report,'models').status,'na');
  assert.equal(check(report,'methods').status,'fail');assert.equal(check(report,'findings').status,'fail');
});

test('correlation written as causation and undeclared simulated data are both flagged', () => {
  const content = createEditorContent();
  content.version = 2;
  content.quality = { version: 1, results: [result('r1', { classification: 'simulated' })], findings: [] };
  const body = '运动频率与观赛意愿显著相关，这导致高频运动者更愿意观赛。';
  content.report = [section('s', '一、分析', body, { blocks: [{ id: 'c', kind: 'chart', text: '分布', evidenceId: 'r1', valueColumn: 1 }] })];
  let report = benchmarkReport(content);
  assert.equal(check(report, 'causal').status, 'partial');
  assert.equal(check(report, 'simulated').status, 'fail');
  // A causal verb in another sentence, or under a negation, is no causal reading of the correlation.
  for (const honest of ['补贴应按档位设计，避免统一补贴造成错配。整体满意度与持续意愿的相关系数为 0.898。', '相关系数只描述关联，不能说明满意度导致复游。']) {
    const other = { ...content, report: [section('s', '一、分析', honest)] };
    assert.equal(check(benchmarkReport(other), 'causal').status, 'pass', honest);
  }
  content.report[0].body = '【教学模拟数据，不能作为实际调查结果】\n' + body;
  report = benchmarkReport(content);
  assert.equal(check(report, 'simulated').status, 'pass');
});

test('a confirmed finding resting on simulated results is not an observed finding unless the report says it is a simulation', () => {
  const content = createEditorContent();
  content.version = 2;
  content.quality = { version: 1, results: [result('r1', { classification: 'simulated' })], findings: [finding('f1', '延长开放时间')] };
  content.report = [section('s', '一、分析', '当前样本中，夜间开放需求较高。')];
  let report = benchmarkReport(content);
  assert.equal(check(report, 'findingEvidence').status, 'fail');
  assert.match(check(report, 'findingEvidence').detail, /发现r1|发现f1/);
  content.subtitle = '教学模拟演示';
  report = benchmarkReport(content);
  assert.equal(check(report, 'findingEvidence').status, 'pass');
  content.quality.results[0].classification = 'user_provided';
  assert.equal(check(benchmarkReport(content), 'findingEvidence').status, 'na');
});

test('summary references resolve to actual exhibits without requiring an exhibit in every section',()=>{
 const content={...createEditorContent(),version:2,quality:{version:1,results:[result('r1')],findings:[]}};
 content.report=[section('s','一、分析','根据[[图:f]]组织判断。',{blocks:[{id:'f',kind:'chart',text:'分布',evidenceId:'r1',valueColumn:1}]}),section('d','二、讨论','综合[[图:f]]，提出待验证解释。')];
 assert.match(check(benchmarkReport(content),'figureReferences').detail,/引用图表 2 次/);
 content.report[1].body='综合[[图:nope]]，提出待验证解释。';
 assert.match(check(benchmarkReport(content),'figureReferences').detail,/引用图表 1 次/);
});

test('screening rules are recognised in the platform\'s own names and from a screening table in the report', () => {
  const content = createEditorContent();
  content.version = 2;
  content.report = [section('c', '三、调查数据处理及检验'), section('s', '（二）正式调查数据处理', '共回收问卷 452 份，作答过快 9 份，答案完全重复 2 份，均予剔除。')];
  assert.equal(check(benchmarkReport(content), 'cleaning').status, 'na');
  const qc = result('qc', { method: 'quality-control', headers: ['规则', '判定标准', '标记份数', '处理'], rows: [['注意力题未通过', '第 9 题', 12, '剔除'], ['同一 IP 重复提交', '两次以上', 4, '仅标记']] });
  content.quality = { version: 1, results: [qc], findings: [] };
  content.report[1] = section('s', '（二）正式调查数据处理', '共回收问卷 452 份，剔除 12 份，有效率 97.3%。', { blocks: [{ id: 't', kind: 'table', text: '问卷有效性筛查', evidenceId: 'qc', valueColumn: 1 }] });
  assert.equal(check(benchmarkReport(content), 'cleaning').status, 'na', 'wording alone never proves execution');
});

test('citation coverage counts the distinct references cited, ranges included', () => {
  const content = createEditorContent();
  const list = Array.from({ length: 10 }, (_, i) => `[${i + 1}] 作者${i}. 题名[J]. 刊名, 2024, 1(1): 1-2.`).join('\n');
  content.report = [section('s', '一、背景', '已有研究较多[1-10]。'), section('r', '参考文献', list)];
  assert.equal(check(benchmarkReport(content), 'citations').status, 'pass', 'one range cites all ten');
  content.report[0].body = '已有研究[1]。'.repeat(10);
  const repeated = check(benchmarkReport(content), 'citations');
  assert.equal(repeated.status, 'partial');
  assert.match(repeated.detail, /引用了其中 1 条/, 'citing one entry ten times covers one entry');
});

test('figure references count sentences that cite an exhibit the report has, not words such as 代表 or numbers nothing carries', () => {
  const content = createEditorContent();
  content.report = [section('s', '一、分析', '如图 3-1 所示，结合表2与图4可知两组差异明显，代表3类人群。\n图 3-1 抽样流程\n表 2 信度检验')];
  assert.match(check(benchmarkReport(content), 'figureReferences').detail, /引用图表 2 次，图表共 2 个/);
});

test('floats kept only in the LaTeX body can be cited by their sequential or per-chapter numbers', () => {
  const content = createEditorContent();
  content.report = [section('s', '一、分析', '如图 1 所示，两组差异明显；表 2-1 给出检验结果，图 5 并不存在。')];
  content.latex = { version: 1, body: '\\chapter{引言}\\begin{figure}\\caption{甲}\\end{figure}\\chapter*{附记}\\chapter{分析}\\begin{table*}\\caption{乙}\\end{table*}', reportHash: '' };
  assert.match(check(benchmarkReport(content), 'figureReferences').detail, /引用图表 2 次，图表共 2 个/);
});

test('the rules are general norms; nothing counts figures, tables or formulas against one report', () => {
  for (const key of ['figures', 'tables', 'formulas', 'methods', 'bodyChars']) assert.ok(!(key in BENCHMARK_TARGETS), key);
  // Formulas follow the methods a report uses, not a fixed number.
  const content = createEditorContent();
  content.report = [section('s', '一、分析', '卡方检验表明两组差异显著（χ²=8.2，p=0.004）。')];
  assert.equal(check(benchmarkReport(content),'formulas').status,'na');
  assert.match(check(benchmarkReport(content),'formulas').detail,/已排版 0 个独立公式/);
});

test('a report of another type is judged on its own modules, without the exemplar\'s models or scales', () => {
  const content = createEditorContent();
  content.version = 2;
  content.quality = { version: 1, results: [result('r1'), result('r2')], findings: [] };
  content.report = blueprintSections({ nodes: reportType('demand').nodes }).map(s =>
    s.id === 'bp-demand.preference' ? { ...s, body: '受访者最看重价格（选择率 61.2%）与便利性（48.5%），其次是品牌（22.0%）。如[[图:p]]所示，青年更看重便利。', blocks: [{ id: 'p', kind: 'chart', text: '需求排序', evidenceId: 'r1', valueColumn: 1 }] }
      : s.id === 'bp-compare.tests' ? { ...s, body: '卡方检验显示不同年龄组的偏好存在差异（χ²=12.4，p=0.006），见[[表:t]]。', blocks: [{ id: 't', kind: 'table', text: '检验结果', evidenceId: 'r2', valueColumn: 1 }] } : s);
  const report = benchmarkReport(content);
  assert.equal(check(report, 'chapters').status, 'na', check(report, 'chapters').detail);
  assert.match(check(report, 'chapters').detail, /研究问题和用户选择/);
  for (const id of ['reliability', 'validity']) assert.equal(check(report, id).status, 'na', 'no scale, no reliability or validity check');
  // The preference section asks a modelling question (structure of preferences) only once written.
  assert.notEqual(check(report, 'models').status, 'pass');
  assert.equal(check(report, 'methods').status, 'fail', 'legacy summaries do not carry calculation parameters');
});

test('figure and table counts remain descriptive regardless of page length or repeated views',()=>{
 const content={...createEditorContent(),version:2,quality:{version:1,results:[result('r1')],findings:[]}};
 content.report=[section('s','一、分析','当前结果需继续解释。',{blocks:[{id:'c',kind:'chart',text:'分布',evidenceId:'r1',valueColumn:1},{id:'t',kind:'table',text:'明细',evidenceId:'r1',valueColumn:1}]})];
 const checks=benchmarkReport(content);for(const id of ['length','figureCount','tableCount','numeric','paragraphs'])assert.equal(check(checks,id).status,'na',id);
});

test('readings a reviewer would reject are flagged, and correct wording earns nothing by itself', () => {
  const content = createEditorContent();
  const run = body => { content.report = [section('s', '一、分析', body)]; return benchmarkReport(content); };
  let report = run('受访者整体满意，平均分 4.1 分，样本 400 人，结构稳定，后续再作比较。');
  for (const id of ['oddsRatio', 'rankMedian', 'nullResult', 'clusterCircular', 'dynamicClaim', 'simulationRobust', 'samplingWording']) assert.equal(check(report, id).status, 'na', id);
  report = run('Logistic 回归中，有观赛经历者的 OR 为 2.3，即观赛概率是无经历者的 2.3 倍。\nMann-Whitney 检验表明两组中位数存在差异，p<0.01。\n性别差异不显著（p>0.05），说明男女之间没有差异。');
  for (const id of ['oddsRatio', 'rankMedian', 'nullResult']) assert.equal(check(report, id).status, 'fail', id);
  assert.match(check(report, 'oddsRatio').detail, /优势/);
  content.report = [section('a', '摘要', '结果显示，有经历者的观赛概率是无经历者的 2.3 倍（OR=2.3）。'), section('s', '一、分析', '见正文。')];
  assert.equal(check(benchmarkReport(content), 'oddsRatio').status, 'fail', 'the abstract is checked too');
  report = run('有观赛经历者的优势是无经历者的 2.3 倍（OR=2.3，95% CI 1.4–3.8）。\nMann-Whitney 检验表明两组的分布位置不同（p<0.01）。\n性别差异不显著（p>0.05），95% 置信区间显示差异不超过 0.3 分。');
  for (const id of ['oddsRatio', 'rankMedian', 'nullResult']) { assert.equal(check(report, id).status, 'na', id); assert.match(check(report, id).detail, /未见此问题/, id); }
});

test('cluster self-validation, cross-sectional evolution, simulated robustness and borrowed sampling names are caught', () => {
  const content = createEditorContent();
  const run = body => { content.report = [section('s', '一、分析', body)]; return benchmarkReport(content); };
  let report = run('对四类群体的聚类变量做方差分析，各变量差异显著，说明聚类效果良好。\n用户的消费意愿沿着认知、尝试、依赖三个阶段演化。\n基于模拟数据重复 500 次，结果的稳健性检验通过。');
  for (const id of ['clusterCircular', 'dynamicClaim', 'simulationRobust']) assert.equal(check(report, id).status, 'fail', id);
  report = run('聚类方案在 200 次重抽样中保持稳定，未参与聚类的消费频率在各类间分布不同。\n根据横截面结果，我们提出认知、尝试、依赖三阶段演化的路径假设，有待追踪验证。\n剔除作答过短样本后重新估计，系数方向与大小基本不变，稳健性检验通过。\n本研究为教学模拟演示，全部数据为合成数据，不能当作真实数据的稳健性检验。');
  for (const id of ['clusterCircular', 'dynamicClaim', 'simulationRobust']) { assert.equal(check(report, id).status, 'na', id); assert.match(check(report, id).detail, /未见此问题/, id); }
  content.report = [section('d', '（三）抽样设计', '本次采用多阶段随机抽样，通过问卷星在朋友圈和社群转发发放问卷。')];
  assert.equal(check(benchmarkReport(content), 'samplingWording').status, 'fail');
  content.report = [section('d', '（三）抽样设计', '本次采用便利抽样，通过问卷星在朋友圈和社群转发发放问卷，结论不外推到总体。')];
  assert.equal(check(benchmarkReport(content), 'samplingWording').status, 'na');
  // The disclaimer the advice asks for names the method it refuses; it is not a claim.
  content.report = [section('d', '（三）抽样设计', '通过线上公开链接自愿作答招募，本次样本属便利样本，不借用随机抽样名称，也并非分层抽样，外推须谨慎。')];
  assert.equal(check(benchmarkReport(content), 'samplingWording').status, 'na');
  content.report = [section('d', '（三）抽样设计', '本次通过线上公开链接自愿作答，属便利样本，故不借用随机抽样、分层抽样、整群抽样等名称描述本次样本。')];
  assert.equal(check(benchmarkReport(content), 'samplingWording').status, 'na', 'a negated list is one disclaimer');
  content.report = [section('d', '（三）抽样设计', '本次通过线上公开链接自愿作答，采用分层抽样获取样本，并非整群抽样。')];
  assert.equal(check(benchmarkReport(content), 'samplingWording').status, 'fail', 'a stated claim still counts, beside a negated one');
});

test('benchmarkReport, inferAgentCloudShape, canvas catalog/graph, and stratifiedSampleSize emit zero corner/lenticular brackets or Agent prefix', () => {
  const bracketRe = /[【】「」『』]/u;
  const content = createEditorContent();
  content.version = 2;
  content.quality = { version: 1, results: [result('r1', { classification: 'simulated' })], findings: [finding('f1', '改善预约机制')] };
  content.report = [
    section('a', '摘要', '【写作提示】\n待撰写'),
    section('s', '一、实证分析', '满意度与信任度显著相关，同时改善服务直接导致复购提升；OR 为 2.3，即概率是 2.3 倍；用户需求沿着三阶段演化。'),
    section('app', '附录一：调查问卷', ''),
  ];
  const rep = benchmarkReport(content);
  for (const c of rep.checks) {
    assert.equal(bracketRe.test(`${c.label}\n${c.detail}\n${c.fixes.map(f => f.label).join('\n')}`), false, `${c.id}: ${c.detail}`);
  }

  for (const r of [
    inferAgentCloudShape([{ label: '养老护理', weight: 10 }], '智慧养老').reason,
    inferAgentCloudShape([], '').reason,
  ]) {
    assert.equal(bracketRe.test(r), false, r);
    assert.equal(/\bAgent\b/u.test(r), false, r);
  }

  for (const def of NODE_DEFS) {
    const line = `${def.title}\n${def.summary}`;
    assert.equal(bracketRe.test(line), false, line);
    assert.equal(/\bAgent\b/u.test(line), false, line);
  }
  const baseCanvas = {
    ...emptyDoc(),
    nodes: [
      { id: 'd1', kind: 'dataset', title: '数据集', position: { x: 0, y: 0 }, parent: null, config: {} },
      { id: 'c1', kind: 'chart', title: '图表', position: { x: 0, y: 0 }, parent: null, config: {} },
    ],
    edges: [],
  };
  const connErr = connectionProblem(baseCanvas, { source: 'd1', sourcePort: 'data', target: 'c1', targetPort: 'result' });
  assert.ok(connErr);
  assert.equal(bracketRe.test(connErr), false, connErr);

  assert.throws(
    () => stratifiedSampleSize(
      [{ id: 's1', name: '城区样本层', size: 1, sd: 1 }, { id: 's2', name: '乡镇样本层', size: 100, sd: 1 }],
      'neyman',
      { confidence: 0.95, margin: 0.1 },
    ),
    err => !bracketRe.test(err.message),
  );
});

test('semantic probes reject 1-char stubs, dead-zone abstracts, 1/10 figure citations, and unverified prose-only rubric inflation', () => {
  // 1. 1-char stubs for abstract, sampling, and qualityControl cannot receive 1.0
  const stub = createEditorContent();
  stub.report = [
    section('a', '摘要', '好'),
    section('s', '（二）抽样设计', '好'),
    section('q', '（三）质量控制', '好'),
  ];
  const stubBm = benchmarkReport(stub);
  assert.equal(check(stubBm, 'abstract').score, 0.25);
  assert.equal(check(stubBm, 'abstract').status, 'partial');
  assert.equal(check(stubBm, 'sampling').score, 0.35);
  assert.equal(check(stubBm, 'sampling').status, 'partial');
  assert.equal(check(stubBm, 'qualityControl').score, 0.35);
  assert.equal(check(stubBm, 'qualityControl').status, 'partial');

  // 2. Abstract in 1051..1450 overhang dead-zone or missing numeric/keyword anchor scores 0.65
  const deadZone = createEditorContent();
  deadZone.report = [
    section('a', '摘要', '本研究面向城市社区居民开展实地问卷调查并评估服务质量与持续使用意愿。'.repeat(35) + '\n关键词：社区服务；满意度；抽样'),
  ];
  assert.equal(check(benchmarkReport(deadZone), 'abstract').score, 0.65);

  const noAnchor = createEditorContent();
  noAnchor.report = [
    section('a', '摘要', '本研究面向城市社区居民开展实地问卷调查并评估服务质量与持续使用意愿。'.repeat(12)),
  ];
  assert.equal(check(benchmarkReport(noAnchor), 'abstract').score, 0.65);

  // 3. Citing 1 chart out of 10 (even repeatedly) scores 0.1, not 1.0
  const tenCharts = createEditorContent();
  tenCharts.version = 2;
  tenCharts.quality = { version: 1, results: [result('r1')], findings: [] };
  tenCharts.report = [
    section(
      's1',
      '一、实证分析',
      '如图 1-1 所示，再见图 1-1 进一步印证该分布。',
      {
        blocks: Array.from({ length: 10 }, (_, idx) => ({
          id: `ch-${idx + 1}`,
          kind: 'chart',
          text: `图 1-${idx + 1} 指标分布`,
          evidenceId: 'r1',
          valueColumn: 1,
        })),
      },
    ),
  ];
  const figCheck = check(benchmarkReport(tenCharts), 'figureReferences');
  assert.ok(Math.abs(figCheck.score - 0.1) < 1e-6, `Expected 0.1 for 1/10 cited exhibits, got ${figCheck.score}`);
  assert.equal(figCheck.status, 'partial');

  // 4. Unverified 5,000-char prose-only draft without registered statistical snapshots cannot score National First-Prize >= 85
  const proseOnly = createEditorContent();
  proseOnly.report = [
    section('a', '摘要', '本研究系统调查了社区公共服务体验与居民满意度，共形成四项改进建议。'.repeat(10) + '\n关键词：公共服务；满意度；治理'),
    section('c1', '一、研究背景与文献综述', '社区公共服务供给质量直接影响居民日常体验与长期参与意愿，本研究结合实地观察梳理主要维度与研究假设。'.repeat(40)),
    section('c2', '二、分析讨论与对策建议', '由社区服务中心牵头建立季度满意度监测指标，围绕服务响应效率与预约流程优化开展持续跟踪复盘，同时明确单次横截面样本的适用局限与外推边界。'.repeat(40)),
  ];
  const rubric = scoreNationalJuryRubric(proseOnly);
  assert.ok(rubric.totalScore < 85, `Prose-only draft without statistical snapshots must stay < 85, got ${rubric.totalScore}`);
  const modelingDim = rubric.dimensions.find(d => d.id === 'modeling_and_depth');
  assert.ok(
    modelingDim && modelingDim.score / modelingDim.maxPoints <= 0.56,
    `Unverified modeling dimension should be capped <= 0.55, got ${modelingDim ? modelingDim.score / modelingDim.maxPoints : 'missing'}`,
  );
});
