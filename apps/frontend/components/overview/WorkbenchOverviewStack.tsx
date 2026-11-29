'use client';

import Link from 'next/link';
import EvidenceFlight from '@/components/EvidenceFlight';
import CompetitionCalendar from './CompetitionCalendar';
import ResearchPipeline from './ResearchPipeline';

const QDIA = [
  { code: 'Q', name: '问题', english: 'Question', detail: '锁定真实决策与证据缺口' },
  { code: 'D', name: '数据', english: 'Data', detail: '建立可追溯的样本与来源' },
  { code: 'I', name: '洞察', english: 'Insight', detail: '区分事实、解释与限制' },
  { code: 'A', name: '行动', english: 'Action', detail: '落实责任、优先级与指标' },
] as const;

const QDIA_CHECKS = [
  '决策主体 · 目标人群 · 证据缺口',
  '来源 · 样本 · 清洗 · 台账',
  '方法适配 · 结果 · 限制',
  '负责人 · 优先级 · 量化指标',
] as const;

export default function WorkbenchOverviewStack() {
  return (
    <>
      <section className="hero" id="overview" aria-labelledby="hero-title">
        <div className="hero-grid" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-copy">
            <span className="hero-kicker">
              <i /> 市场调查与分析研究工作台
            </span>
            <h1 id="hero-title">
              让每个问题，
              <br />
              <em>都循证抵达行动。</em>
            </h1>
            <p>
              从规则锁定、获奖案例证据、研究设计到报告答辩，证见把问题、数据、洞察和行动收进一条可复核的证据链。
            </p>
            <div className="hero-actions">
              <Link className="primary-button gold-button" href="/projects">
                进入我的项目
              </Link>
              <a className="ghost-button" href="#cases">
                查看获奖案例 <span aria-hidden="true">↗</span>
              </a>
            </div>
            <div className="hero-proof">
              <span>
                <strong>12</strong> 阶段权威合约
              </span>
              <span>
                <strong>9</strong> 道质量门禁
              </span>
              <span>
                <strong>5</strong> 维规则快照
              </span>
            </div>
            <div className="wb-quick-start" aria-label="工作台快捷入口">
              <h2>从这里开始</h2>
              <a href="#cases">
                <span>01</span>
                <div>
                  <strong>读一份真实案例</strong>
                  <small>看看好问题如何落到证据与行动</small>
                </div>
                <span aria-hidden="true">↗</span>
              </a>
              <a href="#diagnose">
                <span>02</span>
                <div>
                  <strong>检查当前准备度</strong>
                  <small>把模糊的不足变成下一步清单</small>
                </div>
                <span aria-hidden="true">↗</span>
              </a>
              <a href="#rules">
                <span>03</span>
                <div>
                  <strong>核对适用规则</strong>
                  <small>先锁定五维边界，再推进研究</small>
                </div>
                <span aria-hidden="true">↗</span>
              </a>
            </div>
          </div>
          <EvidenceFlight />
        </div>
      </section>

      <CompetitionCalendar />
      <ResearchPipeline />

      <section className="section qdia-section" aria-labelledby="qdia-title">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Q–D–I–A 方法链</span>
            <h2 id="qdia-title">让问题、数据、洞察与行动对应</h2>
          </div>
          <p>每一阶段都回答一个可验证问题；上游证据变化时，相关质量门禁必须在控制面中重新核验。</p>
        </div>
        <div className="qdia-cards">
          {QDIA.map((item, index) => (
            <article key={item.code}>
              <span className="step-number">0{index + 1}</span>
              <div className="step-code">{item.code}</div>
              <h3>
                {item.name} <small>{item.english}</small>
              </h3>
              <p>{item.detail}</p>
              <span className="step-check">{QDIA_CHECKS[index]}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="closing-cta">
        <div>
          <span className="eyebrow">从真实状态开始</span>
          <h2>把下一步，变成可验证的行动。</h2>
          <p>梳理当前证据缺口，生成下一步行动清单。</p>
        </div>
        <a className="primary-button gold-button" href="#diagnose">
          开始项目诊断
        </a>
      </section>
    </>
  );
}
