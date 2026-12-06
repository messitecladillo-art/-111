'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FormulaLazy as Formula } from '@/components/math/TexLazy';
import type { AgentAction, AgentCard, Line } from '@/lib/agent/router';
import { ConsentCard, JobCard, ProposalView } from './generation-cards';
import { Spans } from './Glyphs';
import { Icon } from './icons';
import { ChartStudioView, CodeStudioView, SiliconTheaterStudioView, WritingStudioView, type WritingModelStatus } from './StudioCards';
import type { Message, ToolExecution } from './threads';
import styles from './AgentShell.module.css';

export type TranscriptHandlers = {
  onAction: (action: AgentAction) => void;
  onAnswer: (id: string, answer: 'confirmed' | 'cancelled', action?: AgentAction) => void;
  writingModelStatus?: WritingModelStatus;
};

const CleanText = ({ text }: { text: string }) => <Spans line={[{ text }]} at={0} />;

const plainLineText = (line: Line) => line.map((s) => s.text).join('');
const isTableRow = (raw: string) => /^\|.*\|$/u.test(raw.trim());
const isTableSeparator = (raw: string) => /^\|[\s:|-]+\|$/u.test(raw.trim());
const splitTableRow = (raw: string) => raw.trim().slice(1, -1).split('|').map((c) => c.trim());
const stripHeadingLine = (line: Line, prefixLen: number): Line => {
  const copy = [...line];
  if (!copy.length) return copy;
  copy[0] = { ...copy[0], text: copy[0].text.slice(prefixLen) };
  return copy.filter((s) => s.text.length > 0);
};

export function RichReplyBlocks({ lines, at }: { lines: Line[]; at: number }) {
  const nodes: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const raw = plainLineText(line).trim();
    if (!raw || /^---+$/.test(raw)) continue;

    if (isTableRow(raw)) {
      const rows: string[][] = [];
      let hasHeader = false;
      while (i < lines.length) {
        const cur = plainLineText(lines[i]).trim();
        if (!isTableRow(cur)) break;
        if (isTableSeparator(cur)) {
          if (rows.length === 1) hasHeader = true;
        } else {
          rows.push(splitTableRow(cur));
        }
        i++;
      }
      i--;
      if (rows.length) {
        const header = hasHeader ? rows[0] : null;
        const bodyRows = hasHeader ? rows.slice(1) : rows;
        nodes.push(
          <div key={`tbl-${i}`} className={styles.replyTableWrap}>
            <table className={styles.replyTable}>
              {header && (
                <thead>
                  <tr>{header.map((cell, ci) => <th key={ci}><CleanText text={cell} /></th>)}</tr>
                </thead>
              )}
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr key={ri}>{row.map((cell, ci) => <td key={ci}><CleanText text={cell} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }
    }

    if (raw.startsWith('$$') && raw.endsWith('$$') && raw.length > 4) {
      nodes.push(<div key={`tex-${i}`} className={styles.replyFormula}><Formula tex={raw.slice(2, -2).trim()} compact copyable={false} /></div>);
      continue;
    }
    if (raw === '$$') {
      const texLines: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        const part = plainLineText(lines[j]).trim();
        if (part === '$$') { closed = true; break; }
        texLines.push(part);
        j++;
      }
      if (closed && texLines.length) {
        i = j;
        nodes.push(<div key={`texb-${i}`} className={styles.replyFormula}><Formula tex={texLines.join(' ')} compact copyable={false} /></div>);
        continue;
      }
    }

    const headingMatch = /^(#{1,4})\s+/u.exec(plainLineText(line));
    if (headingMatch) {
      const level = headingMatch[1].length;
      const trimmedLine = stripHeadingLine(line, headingMatch[0].length);
      if (level <= 2) nodes.push(<h3 key={`h-${i}`} className={styles.replyH2}><Spans line={trimmedLine} at={at} /></h3>);
      else nodes.push(<h4 key={`h-${i}`} className={styles.replyH3}><Spans line={trimmedLine} at={at} /></h4>);
      continue;
    }

    if (/^>\s?/u.test(raw)) {
      const prefixMatch = /^>\s?/u.exec(plainLineText(line));
      const trimmedLine = prefixMatch ? stripHeadingLine(line, prefixMatch[0].length) : line;
      nodes.push(<blockquote key={`bq-${i}`} className={styles.replyQuote}><Spans line={trimmedLine} at={at} /></blockquote>);
      continue;
    }

    nodes.push(<p key={`p-${i}`}><Spans line={line} at={at} /></p>);
  }
  return <>{nodes}</>;
}

const TOOL_STATE_LABEL: Record<ToolExecution['status'], string> = {
  running: '执行中',
  done: '已回传',
  awaiting_confirm: '待确认',
  error: '异常',
};

const TOOL_CATEGORY_LABEL: Record<string, string> = {
  open: '工作台导航',
  lookup: '方法知识库检索',
  search_mirror: '方法知识库检索',
  trace: '证据溯源',
  trace_exhibit: '证据溯源',
  load_benchmark: '样板装入',
  loadBenchmark: '样板装入',
  generate_full_report: '整稿编排',
  generateFullReport: '整稿编排',
  revise_section: '章节精修',
  tweak_figure: '图表调优',
  open_studio: '创作工坊',
  run_analysis: '统计检验',
  silicon_theater: '硅基预演',
};

const TOOL_ROOM_LABEL: Record<string, string> = {
  topic: '选题立项',
  questionnaire: '问卷设计',
  data: '数据质控',
  analysis: '统计建模',
  report: '报告工作台',
  mirror: '方法知识库',
  editor: '文稿编辑器',
};

const TOOL_ARG_KEY_LABEL: Record<string, string> = {
  room: '目标模块',
  query: '检索词',
  topic: '课题',
  title: '标题',
  node: '章节节点',
  sectionId: '章节',
  view: '视图',
  method: '统计方法',
  studio: '工坊',
  stage: '研究阶段',
  target: '对象',
};

function formatToolTag(tool: string): string {
  return TOOL_CATEGORY_LABEL[tool] ?? (/^[A-Za-z0-9_.:-]+$/u.test(tool) ? '研究工具' : tool);
}

function formatToolArgs(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  const entries = Object.entries(args).filter(([, value]) => value !== undefined && value !== '' && value !== null);
  return entries
    .slice(0, 3)
    .map(([key, value]) => {
      const keyLabel = TOOL_ARG_KEY_LABEL[key] ?? (/^[A-Za-z0-9_]+$/u.test(key) ? '' : key);
      let valText = '';
      if (typeof value === 'string') {
        valText = key === 'room' ? (TOOL_ROOM_LABEL[value] ?? value) : value.slice(0, 42);
      } else if (typeof value === 'number' || typeof value === 'boolean') {
        valText = typeof value === 'boolean' ? (value ? '是' : '否') : String(value);
      } else if (Array.isArray(value)) {
        valText = `${value.length} 项`;
      } else {
        valText = '已配置';
      }
      return keyLabel ? `${keyLabel} ${valText}` : valText;
    })
    .filter(Boolean)
    .join(' · ');
}

export function ToolCallLedger({ items, onAction }: { items: ToolExecution[]; onAction: (action: AgentAction) => void }) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const toggle = (id: string) => setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  const runningCount = items.filter((item) => item.status === 'running').length;
  return (
    <div className={styles.toolLedger} role="region" aria-label="工具调度轨迹">
      <div className={styles.toolLedgerHead}>
        <span className={styles.toolLedgerEyebrow}><i className={styles.toolLedgerGem} aria-hidden="true" />证见 · 工具协同记录</span>
        <span className={styles.toolLedgerCount}>
          {runningCount > 0 ? `正在调取 ${runningCount} / ${items.length} 项能力` : `已协调 ${items.length} 项证见工具`}
        </span>
      </div>
      <div className={styles.toolLedgerList}>
        {items.map((item) => {
          const open = !!openIds[item.id];
          const brief = formatToolArgs(item.args);
          const hasDetails = Boolean(item.resultText || (item.args && Object.keys(item.args).length > 0));
          return (
            <div key={item.id} className={styles.toolItem} data-status={item.status}>
              <div className={styles.toolRow}>
                <button
                  type="button"
                  className={styles.toolRowTrigger}
                  onClick={() => hasDetails && toggle(item.id)}
                  aria-expanded={hasDetails ? open : undefined}
                  disabled={!hasDetails}
                >
                  <span className={styles.toolBadge} aria-hidden="true">
                    {item.status === 'running' ? <i /> : item.status === 'done' ? <Icon name="check" /> : item.status === 'awaiting_confirm' ? '◆' : '!'}
                  </span>
                  <span className={styles.toolCode}>{formatToolTag(item.tool)}</span>
                  <span className={styles.toolName}><CleanText text={item.label} /></span>
                  {brief && <span className={styles.toolArgs}><CleanText text={brief} /></span>}
                  {item.summary && <span className={styles.toolSummaryText}><CleanText text={item.summary} /></span>}
                  <span className={styles.spacer} />
                  <span className={styles.toolMeta}>
                    {TOOL_STATE_LABEL[item.status]}
                    {item.durationMs !== undefined ? ` · ${item.durationMs}ms` : ''}
                  </span>
                  {hasDetails && <span className={styles.toolChevron}>{open ? '收起 ▴' : '详情 ▾'}</span>}
                </button>
                {item.action && (
                  <button type="button" className={styles.toolJump} onClick={() => onAction(item.action!)}>
                    定位 ↗
                  </button>
                )}
              </div>
              {open && (
                <div className={styles.toolDetail}>
                  {item.resultText && (
                    <div className={styles.toolDetailBlock}>
                      <span>执行回执</span>
                      <pre><CleanText text={item.resultText} /></pre>
                    </div>
                  )}
                  {item.args && Object.keys(item.args).length > 0 && (
                    <details className={styles.toolDetailBlock}>
                      <summary style={{ cursor: 'pointer', fontSize: 11.5 }}>查看执行摘要</summary>
                      <pre>{JSON.stringify(item.args, null, 2)}</pre>
                    </details>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Numbers in a recorded step develop into gold; digits inside a fingerprint, a variable code or "SHA-256" stay plain. */
const NUMBER = /(?<![0-9A-Za-z.-])\d+(?:[.,]\d+)*%?(?![0-9A-Za-z])/gu;
function numbers(text: string): Line {
  const line: Line = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    if (m.index > last) line.push({ text: text.slice(last, m.index) });
    line.push({ text: m[0], mark: 'gold' });
    last = m.index + m[0].length;
  }
  if (last < text.length) line.push({ text: text.slice(last) });
  return line;
}

function downloadInlineSvg(dataUri: string, label: string): void {
  const commaIdx = dataUri.indexOf(',');
  if (commaIdx < 0) return;
  const rawPayload = dataUri.slice(commaIdx + 1);
  let svgText = rawPayload;
  try {
    svgText = decodeURIComponent(rawPayload);
  } catch {
    svgText = rawPayload;
  }
  const safeBase = label.replace(/[^\u4e00-\u9fffa-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'evix-chart';
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeBase}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TurnCard({ card, message, onAction, onAnswer, writingModelStatus }: { card: AgentCard; message: Extract<Message, { role: 'agent' }> } & TranscriptHandlers) {
  if (card.kind === 'entry') return <div className={`${styles.card} ${styles.entry}`}>
    <div className={styles.cardHead}><span className={styles.cardKindPill}>方法知识库</span><span className={styles.cardTitle}>方法知识库 · {card.reviewed ? '已审核词条' : '待审核词条'}</span></div>
    <div className={styles.entryName}><strong><CleanText text={card.name} /></strong>{card.english && <span>{card.english}</span>}</div>
    <p><CleanText text={card.definition} /></p>
    {card.formula && <div className={styles.entryFormula}><Formula tex={card.formula} compact copyable={false} /></div>}
    {!!card.sources.length && <p className={styles.entrySources}>文献出处 · <CleanText text={card.sources.join('；')} /></p>}
    <div className={styles.cardLinks}><button type="button" className={styles.chip} onClick={() => onAction({ type: 'entry', id: card.id })}>展开词条 →</button></div>
  </div>;
  if (card.kind === 'confirm') return <Confirm card={card} message={message} onAction={onAction} onAnswer={onAnswer} />;
  if (card.kind === 'consent') return <ConsentCard messageId={message.id} card={card} at={message.at} />;
  if (card.kind === 'job') return <JobCard messageId={message.id} card={card} />;
  if (card.kind === 'proposal') return <ProposalView card={card} />;
  if (card.kind === 'chart-studio') return <div className={styles.card}><div className={styles.cardHead}><span className={styles.cardKindPill}>创作工坊</span><span className={styles.cardTitle}><CleanText text={card.title} /></span></div><ChartStudioView data={card.studio} onAction={onAction} /></div>;
  if (card.kind === 'code-studio') return <div className={styles.card}><div className={styles.cardHead}><span className={styles.cardKindPill}>创作工坊</span><span className={styles.cardTitle}><CleanText text={card.title} /></span></div><CodeStudioView data={card.studio} onAction={onAction} /></div>;
  if (card.kind === 'writing-studio') return <div className={styles.card}><div className={styles.cardHead}><span className={styles.cardKindPill}>创作工坊</span><span className={styles.cardTitle}><CleanText text={card.title} /></span></div><WritingStudioView data={card.studio} onAction={onAction} modelStatus={writingModelStatus} /></div>;
  if (card.kind === 'silicon-theater') return <div className={styles.card}><div className={styles.cardHead}><span className={styles.cardKindPill}>硅基预测试</span><span className={styles.cardTitle}><CleanText text={card.title} /></span></div><SiliconTheaterStudioView data={card.studio} onAction={onAction} /></div>;
  if (card.kind === 'trace') return <div className={`${styles.card} ${styles.trace}`}>
    <div className={styles.cardHead}><span className={styles.cardKindPill}>证据溯源</span><span className={styles.cardTitle}>回溯 · {card.reference}</span></div>
    <p className={styles.traceHead}><b>{card.reference}</b><CleanText text={card.title} /></p>
    <ol className={styles.path} aria-label="从图表回溯数据来处的证据链路">
      {card.steps.map((step, i) => <li key={i} data-kind={step.kind}>
        <b aria-hidden="true">◀──</b>
        <div><strong><Spans line={numbers(step.text)} at={message.at} /></strong><small><Spans line={numbers(step.detail)} at={message.at} /></small></div>
      </li>)}
    </ol>
    <p className={styles.origin}><b aria-hidden="true">◉</b>来处</p>
  </div>;
  const maxCols = card.columns ? Math.max(1, ...card.lines.map(l => l.length)) : 1;
  const gridColumns = maxCols === 1
    ? 'minmax(0, 1fr)'
    : maxCols === 2
      ? 'fit-content(140px) minmax(0, 1fr)'
      : `repeat(${maxCols - 1}, fit-content(24%)) minmax(0, 1fr)`;
  return <div className={styles.card}>
    <div className={styles.cardHead}><span className={styles.cardKindPill}>研究面板</span><span className={styles.cardTitle}><CleanText text={card.title} /></span></div>
    {card.columns ? <div className={styles.cardGrid} style={{ gridTemplateColumns: gridColumns }}>
      {card.lines.map((line, i) => <p key={i}>{line.map((span, j) => <span key={j}><Spans line={[span]} at={message.at} /></span>)}</p>)}
    </div> : <div className={styles.cardLines}>{card.lines.map((line, i) => <p key={i}><Spans line={line} at={message.at} /></p>)}</div>}
    {card.previewSvgDataUri && card.previewSvgDataUri.startsWith('data:image/svg+xml') && (
      <div className={styles.cardFigure}>
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG data URI preview */}
        <img
          src={card.previewSvgDataUri}
          alt={card.previewAlt ?? card.title}
          className={styles.cardFigureImg}
          loading="lazy"
        />
        <div className={styles.cardFigureBar}>
          <span>高清矢量配图预览</span>
          <button
            type="button"
            className={styles.cardFigureBtn}
            onClick={() => downloadInlineSvg(card.previewSvgDataUri!, card.previewAlt ?? card.title)}
          >
            下载矢量图
          </button>
        </div>
      </div>
    )}
    {!!card.links?.length && <div className={styles.cardLinks}>
      {card.links.map((link, i) => <button key={i} type="button" className={styles.chip} onClick={() => onAction(link.action)}><CleanText text={link.label} /> →</button>)}
    </div>}
  </div>;
}

/** A double frame: the agent does nothing here until the user says yes. */
function Confirm({ card, message, onAnswer }: { card: Extract<AgentCard, { kind: 'confirm' }>; message: Extract<Message, { role: 'agent' }> } & TranscriptHandlers) {
  const ref = useRef<HTMLDivElement>(null), open = !message.answered;
  // A new question takes the keyboard so y / n answer it at once; one restored from earlier does not.
  useEffect(() => { if (open && Date.now() - message.at < 1500) ref.current?.focus(); }, [open, message.at]);
  const key = (event: KeyboardEvent) => {
    if (!open || event.target !== event.currentTarget) return;
    if (event.key === 'y' || event.key === 'Y') { event.preventDefault(); onAnswer(message.id, 'confirmed', card.confirm.action); }
    if (event.key === 'n' || event.key === 'N' || event.key === 'Escape') { event.preventDefault(); onAnswer(message.id, 'cancelled'); }
  };
  return <div ref={ref} className={`${styles.card} ${styles.confirm}`} tabIndex={open ? 0 : -1} role="group" aria-label={`请确认操作 ${card.title}`} onKeyDown={key}>
    <div className={styles.cardHead}><span className={styles.cardKindPill}>操作确认</span><span className={styles.cardTitle}>需要你确认 · <CleanText text={card.title} /></span></div>
    <div className={styles.cardLines}>{card.lines.map((line, i) => <p key={i}><Spans line={line} at={message.at} /></p>)}</div>
    {open ? <div className={styles.cardLinks}>
      <button type="button" className={`${styles.chip} ${styles.chipPrimary}`} onClick={() => onAnswer(message.id, 'confirmed', card.confirm.action)}><CleanText text={card.confirm.label} />（y）</button>
      <button type="button" className={styles.chip} onClick={() => onAnswer(message.id, 'cancelled')}><CleanText text={card.cancel} />（n）</button>
    </div> : <p className={styles.answered}>{message.answered === 'confirmed' ? <>已<CleanText text={card.confirm.label} /></> : <>已<CleanText text={card.cancel} /></>}</p>}
  </div>;
}
