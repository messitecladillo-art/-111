import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAmosDiagram } from '../lib/native-amos-diagram.ts';
import { buildRamSemResultSnapshot, extractRamSemSpec, renderRamSemSnapshotSvg } from '../lib/ram-sem-figure.ts';

const spec = {
  id: 'test-native-sem', title: '夜间接驳 · 模拟测试', classification: 'simulated', preserveRawPaths: true,
  exogenous: [{ id: 'wait', label: '候车时间', betaToMediator: -0.24, pToMediator: 0.051, pathCode: 'H1',
    indicators: [{code:'W1',loading:-0.58}] }],
  mediator: { id: 'sat', label: '乘车满意度', r2: 0 },
  outcomes: [{ id:'return', label:'再次乘坐意愿', r2:0.007, betaFromMediator:0.09, pFromMediator:0.04999, pathCode:'H2' }],
  fit: { n:39, rmsea:0.18, cfi:0.61, tli:0.53, srmr:0.12 },
};

test('原始估计的负载荷、边界 p 值、欠佳拟合与实际样本数保留在快照和图中', async () => {
  const r = await buildRamSemResultSnapshot(spec);
  const v = extractRamSemSpec(r);
  assert.equal(r.n,39);
  assert.equal(v.fit.cfi,0.61);
  assert.equal(v.fit.rmsea,0.18);
  assert.equal(v.exogenous[0].indicators[0].loading,-0.58);
  assert.equal(v.exogenous[0].indicators[0].p,undefined);
  assert.equal(v.exogenous[0].betaToMediator,-0.24);
  assert.equal(v.outcomes[0].pFromMediator,0.04999);
  assert.deepEqual(v.directPaths,[]);
  assert.deepEqual(v.covariances,[]);
  const svg = renderRamSemSnapshotSvg(r);
  assert.match(svg,/RMSEA = 0\.180/u);
  assert.match(svg,/CFI = 0\.610/u);
  assert.doesNotMatch(svg,/NaN|λ=-0\.58\*|Q29|H7:/u);
});

test('AMOS 文件含主题色、UTF-16 字符与独立的估计注释，数据不改为模型约束', () => {
  const bytes = buildAmosDiagram(spec,{primary:'#714926',secondary:'#235441',opposite:'#693342'});
  assert.deepEqual([...bytes.slice(0,2)],[0xff,0xfe]);
  const text = new TextDecoder('utf-16le').decode(bytes);
  for(const token of ['!@!ob','候车时间','乘车满意度','模拟','β=-0.240','#FF714926','#FF235441']) assert.ok(text.includes(token),token);
  assert.ok(!text.includes('\u0001-0.24'));
  assert.doesNotMatch(text,/Q29|H7|NaN/u);
  assert.throws(()=>buildAmosDiagram({...spec,exogenous:[spec.exogenous[0],spec.exogenous[0]]},'#304858'));
});
