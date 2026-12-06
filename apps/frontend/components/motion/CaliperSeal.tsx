'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import s from './CaliperSeal.module.css';

export type CaliperMode = 'spine' | 'grid' | 'orbit' | 'ribbon';
export type CaliperSealProps = {
  mode?: CaliperMode;
  items?: readonly string[];
  compact?: boolean;
  className?: string;
  ariaLabel?: string;
};

const ITEMS = ['选题', '问卷', '抽样', '检验', '成文'] as const;
const TAU = Math.PI * 2;
const r2 = (n: number) => Math.round(n * 100) / 100;
const c01 = (n: number) => Math.max(0, Math.min(1, n));

export function measureCaliperSpan(label: string, compact = false): number {
  let w = 0;
  for (const ch of label) {
    const c = ch.codePointAt(0) ?? 0;
    const wide = (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef);
    w += wide ? (compact ? 11.4 : 13.4) : ch === ' ' ? (compact ? 3.5 : 4.2) : /[A-ZWM]/.test(ch) ? (compact ? 7.4 : 8.6) : (compact ? 6.2 : 7.2);
  }
  return Math.max(compact ? 36 : 44, Math.ceil(w + (compact ? 14 : 18)));
}

export function caliperSpring(u: number): number {
  const p = c01(u), t = p > 0.55 ? (p - 0.55) / 0.45 : 0;
  return 1 - (1 - Math.min(1, p / 0.62)) ** 3 + (t > 0 ? 0.085 * Math.sin(TAU * 1.4 * t) * Math.exp(-3.5 * t) * (1 - t) ** 2 : 0);
}

function paths(cx: number, cy: number, hh: number, span: number, u: number) {
  const sp = caliperSpring(u), hw = span * 0.5 * sp, bv = hh * (0.866 - 0.42 * sp);
  const y0 = r2(cy - hh), y1 = r2(cy - hh * 0.5), y2 = r2(cy + hh * 0.5), y3 = r2(cy + hh);
  const lx = r2(cx - hw), lo = r2(cx - hw - bv), rx = r2(cx + hw), ro = r2(cx + hw + bv);
  return [`M${lx} ${y0}L${lo} ${y1}L${lo} ${y2}L${lx} ${y3}`, `M${rx} ${y0}L${ro} ${y1}L${ro} ${y2}L${rx} ${y3}`] as const;
}

export default function CaliperSeal({ mode = 'spine', items = ITEMS, compact = false, className, ariaLabel }: CaliperSealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const list = items.length ? items : ITEMS;
  const h = compact ? 26 : 32, hh = (h - 4) / 2, cy = h / 2;
  const cols = mode === 'grid' ? Math.min(3, Math.max(2, Math.ceil(Math.sqrt(list.length)))) : list.length;

  const nodes = list.map((text, i) => {
    const span = measureCaliperSpan(text, compact) + (compact ? 18 : 22);
    const w = Math.ceil(span + hh * 2.1 + 8), cx = w / 2;
    const rank = mode === 'grid' ? Math.floor(i / cols) + (i % cols) : i;
    const a = -Math.PI / 2 + (i / list.length) * TAU;
    return { text, i, span, w, cx, rank, ox: r2(Math.cos(a) * (compact ? 84 : 134)), oy: r2(Math.sin(a) * (compact ? 44 : 68)), ry: r2(Math.sin(i * 1.15) * (compact ? 6 : 10)), d: paths(cx, cy, hh, span, 1) };
  });
  const key = list.join('|');

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = Array.from(el.querySelectorAll<HTMLElement>('[data-n]'));
    let raf = 0;
    const t0 = performance.now(), end = Math.max(...nodes.map(n => n.rank), 0) * 28 + 500;
    const tick = (now: number) => {
      const dt = now - t0;
      nodes.forEach((n, i) => {
        const host = els[i];
        if (!host) return;
        const p = c01((dt - n.rank * 28) / 460), [l, r] = paths(n.cx, cy, hh, n.span, p);
        const ps = host.querySelectorAll('path');
        ps[0]?.setAttribute('d', l);
        ps[1]?.setAttribute('d', r);
        const lbl = host.lastElementChild as HTMLElement | null;
        if (lbl) lbl.style.opacity = String(r2(c01((p - 0.16) / 0.55)));
      });
      if (dt < end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, compact, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const cls = [s.root, s[mode], compact ? s.compact : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <div ref={ref} className={cls} data-mode={mode} data-compact={compact || undefined} role={ariaLabel ? 'group' : undefined} aria-label={ariaLabel || undefined} aria-hidden={ariaLabel ? undefined : 'true'}>
      {mode === 'orbit' && <span className={s.orbitRing} aria-hidden="true"><svg className={s.centerSeal} viewBox="0 0 28 28" focusable="false" aria-hidden="true"><path d="M14 2L24.4 8V20L14 26L3.6 20V8Z" /><circle cx="14" cy="14" r="2.2" /></svg></span>}
      {mode === 'spine' && <span className={s.spineAxis} aria-hidden="true" />}
      <ul className={s.list}>{nodes.map(n => (
        <li key={`${n.i}-${n.text}`} className={s.node} data-n="" style={{ '--caliper-rank': String(n.rank), '--orbit-x': `${n.ox}px`, '--orbit-y': `${n.oy}px`, '--ribbon-y': `${n.ry}px` } as CSSProperties}>
          <svg className={s.svg} width={n.w} height={h} viewBox={`0 0 ${n.w} ${h}`} fill="none" focusable="false" aria-hidden="true"><path d={n.d[0]} className={s.bracket} /><path d={n.d[1]} className={s.bracket} /></svg>
          <span className={s.label}><span className={s.idx}>{String(n.i + 1).padStart(2, '0')}</span><span>{n.text}</span></span>
        </li>
      ))}</ul>
    </div>
  );
}
