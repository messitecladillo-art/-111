"use client";

import Link from "next/link";
import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import BrandMark from "@/components/brand/BrandMark";

/** Shared chrome for every signed-in surface: one theme store, one navigation model, one sidebar. */
export type Section = "overview" | "cases" | "diagnose" | "workspace" | "lifecycle" | "rules" | "editor" | "analysis" | "design" | "silicon" | "defense" | "canvas" | "services" | "exam" | "preflight" | "sampling";
export type Theme = "light" | "dark";

export const NAV_ITEMS: Array<{ id: Section; title: string; description: string; icon: string; group: string }> = [
  { id: "overview", title: "概览", description: "从真实问题出发，把研究一步步做扎实。", icon: "grid", group: "我的工作台" },
  { id: "exam", title: "网赛刷题", description: "按章节练习，重做错题，用模拟自测掌握调查方法。", icon: "book", group: "网赛备考" },
  { id: "cases", title: "报告案例库", description: "阅读完整原报告，查看研究设计与分析方法。", icon: "book", group: "研究与证据" },
  { id: "diagnose", title: "选题与诊断", description: "结合热点、地区与团队资源筛选选题，检查研究准备度。", icon: "spark", group: "研究与证据" },
  { id: "design", title: "问卷设计", description: "将研究问题、题项、变量与计划分析逐一对齐。", icon: "book", group: "研究与证据" },
  { id: "sampling", title: "抽样设计", description: "多阶段方案、样本量、抽取、估计与加权；方法手册含全部公式与计算器。", icon: "target", group: "研究与证据" },
  { id: "silicon", title: "硅基样本", description: "按设定人群特征模拟预答问卷，在正式发放前提前排查题项问题。", icon: "persona", group: "研究与证据" },
  { id: "analysis", title: "数据分析", description: "检查数据质量、变量分布与量表内部一致性。", icon: "grid", group: "研究与证据" },
  { id: "canvas", title: "研究画布", description: "把问卷、数据、统计与图表连成一条可运行、可复核的研究流程。", icon: "nodes", group: "研究与证据" },
  { id: "editor", title: "报告与 PPT", description: "在研究工作台中写报告、编排幻灯片，边编辑边预览。", icon: "book", group: "写作与答辩" },
  { id: "defense", title: "路演与答辩", description: "按主题演练追问，定位证据，自由编排讲述时间。", icon: "route", group: "写作与答辩" },
  { id: "workspace", title: "项目控制门户", description: "管理团队项目、成员协作与云端版本。", icon: "folder", group: "项目管理" },
  { id: "lifecycle", title: "生命周期作战室", description: "查看各研究阶段进度与质量门禁状态。", icon: "route", group: "项目管理" },
  { id: "rules", title: "规则与门禁", description: "对齐届次、组别、赛区、赛道与阶段。", icon: "shield", group: "质量保障" },
  { id: "preflight", title: "提交前体检", description: "检查身份与编辑残留，定位文件部件并下载记录。", icon: "shield", group: "质量保障" },
  { id: "services", title: "算力与积分", description: "查看赛队可用积分、核销充值激活码与消费账单明细。", icon: "spark", group: "服务与设置" },
];
export const NAV_GROUPS = [...new Set(NAV_ITEMS.map(item => item.group))];

/** In-workspace sections are hash routes; project and service pages are their own routes. */
export function navHref(id: Section, inWorkspace: boolean): string {
  if (id === "workspace") return inWorkspace ? "#workspace" : "/agent#workspace";
  if (id === "services") return inWorkspace ? "#services" : "/agent#services";
  return inWorkspace ? `#${id}` : `/agent#${id}`;
}

const ThemeContext = createContext<Theme>("light");
export const ThemeProvider = ThemeContext.Provider;
export const useWorkbenchTheme = () => useContext(ThemeContext);

const THEME_KEY = "evix.workbench.theme.v1";
const THEME_EVENT = "evix:theme-change";
let transientTheme: Theme | null = null;

function chosenTheme(): Theme | null {
  if (transientTheme) return transientTheme;
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Private or restricted browsing still supports an in-memory preference. */ }
  return null;
}
function currentTheme(): Theme {
  return chosenTheme() ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
/** A surface with its own default (the agent opens light) still follows any theme the user picked anywhere. */
const lightFirstTheme = (): Theme => chosenTheme() ?? "light";
const darkFirstTheme = (): Theme => chosenTheme() ?? "dark";
function subscribeTheme(listener: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onStorage = (event: StorageEvent) => { if (event.key === THEME_KEY || event.key === null) { transientTheme = null; listener(); } };
  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, listener);
  media.addEventListener("change", listener);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(THEME_EVENT, listener); media.removeEventListener("change", listener); };
}
export function saveTheme(value: Theme) {
  transientTheme = value;
  try { window.localStorage.setItem(THEME_KEY, value); } catch { /* Optional UI preference, never research data. */ }
  window.dispatchEvent(new Event(THEME_EVENT));
}
export function useThemePreference(fallback?: Theme): Theme {
  return useSyncExternalStore(subscribeTheme, fallback === "light" ? lightFirstTheme : fallback === "dark" ? darkFirstTheme : currentTheme, () => fallback ?? "light");
}

const subscribeNoop = () => () => {};
function detectPlatformModKey(): "⌘" | "Ctrl" {
  if (typeof navigator === "undefined") return "Ctrl";
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";
}
export function usePlatformModKey(): "⌘" | "Ctrl" {
  return useSyncExternalStore(subscribeNoop, detectPlatformModKey, () => "Ctrl");
}

export function NavIcon({ kind }: { kind: string }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "grid" ? <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></> :
      kind === "book" ? <><path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z"/><path d="M12 5v15"/></> :
      kind === "folder" ? <path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11H3V7Z"/> :
      kind === "shield" ? <><path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/></> :
      kind === "route" ? <><circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h9a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h9"/></> :
      kind === "search" ? <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></> :
      kind === "close" ? <path d="m6 6 12 12M18 6 6 18"/> :
      kind === "menu" ? <path d="M4 6h16M4 12h16M4 18h16"/> :
      kind === "moon" ? <path d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z"/> :
      kind === "sun" ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></> :
      kind === "plus" ? <path d="M12 5v14M5 12h14"/> :
      kind === "arrow" ? <path d="M5 12h14m-5-5 5 5-5 5"/> :
      kind === "nodes" ? <><rect x="2.5" y="4" width="7" height="5" rx="1.5"/><rect x="14.5" y="4" width="7" height="5" rx="1.5"/><rect x="8.5" y="15" width="7" height="5" rx="1.5"/><path d="M9.5 6.5h5M6 9v4a2 2 0 0 0 2 2h.5M18 9v4a2 2 0 0 1-2 2h-.5"/></> :
      kind === "target" ? <><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></> :
      kind === "persona" ? <><circle cx="9" cy="7" r="3"/><path d="M3.5 20c.4-4 2.6-6.5 5.5-6.5s5.1 2.5 5.5 6.5Z"/><path d="m18 3 .9 2.1L21 6l-2.1.9L18 9l-.9-2.1L15 6l2.1-.9Z"/><path d="M16.5 13.5c2.3.4 3.7 2.7 4 6.5"/></> :
      <><path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3Z"/></>}
  </svg>;
}

type ViewTransitionResult = { ready: Promise<void>; finished?: Promise<void>; skipTransition?: () => void };
type ViewTransitionDocument = Document & { startViewTransition?: (update: () => void) => ViewTransitionResult };
let activeThemeTransition: ViewTransitionResult | null = null;

/** Switch theme with a circular reveal from the toggle where View Transitions are available. */
export function switchTheme(next: Theme, event: MouseEvent<HTMLButtonElement>) {
  const doc = document as ViewTransitionDocument;
  if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { saveTheme(next); return; }
  try { activeThemeTransition?.skipTransition?.(); } catch { /* ignore already-settled transition */ }
  const rect = event.currentTarget.getBoundingClientRect();
  const x = event.clientX || rect.left + rect.width / 2, y = event.clientY || rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.dataset.themeTransition = "true";
  const cleanup = () => { if (activeThemeTransition === transition) { activeThemeTransition = null; delete root.dataset.themeTransition; } };
  let transition: ViewTransitionResult;
  try {
    transition = doc.startViewTransition(() => { flushSync(() => saveTheme(next)); });
    activeThemeTransition = transition;
  } catch {
    delete root.dataset.themeTransition;
    saveTheme(next);
    return;
  }
  const reveal = transition.ready.then(() => {
    const anim = root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
    );
    return anim.finished;
  }).catch(() => { /* The theme is already applied; only the flourish was skipped. */ });
  if (transition.finished) {
    void transition.finished.finally(cleanup);
  } else {
    void reveal.finally(cleanup);
  }
}

export function ThemeToggle({ theme }: { theme: Theme }) {
  const label = theme === "light" ? "切换深色主题" : "切换浅色主题";
  return <button type="button" className="wb-theme-toggle" onClick={event => switchTheme(theme === "light" ? "dark" : "light", event)} aria-label={label} title={label}><NavIcon kind={theme === "light" ? "moon" : "sun"}/></button>;
}

type SidebarProps = {
  active: Section | 'knowledge';
  inWorkspace: boolean;
  open: boolean;
  setOpen: (next: boolean | ((value: boolean) => boolean)) => void;
  menuRef?: RefObject<HTMLButtonElement | null>;
  onSearch?: () => void;
};

export function WorkbenchSidebar({ active, inWorkspace, open, setOpen, menuRef, onSearch }: SidebarProps) {
  const modKey = usePlatformModKey();
  const navRef = useRef<HTMLElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const nav = navRef.current, marker = markerRef.current;
    if (!nav || !marker) return;
    let alive = true;
    const sync = () => {
      if (!alive) return;
      const current = nav.querySelector<HTMLElement>('.wb-nav-link[aria-current="page"]');
      if (!current) { marker.hidden = true; return; }
      let top = 0, el: HTMLElement | null = current;
      while (el && el !== nav) { top += el.offsetTop; el = el.offsetParent as HTMLElement | null; }
      const height = current.offsetHeight;
      if (!height) { marker.hidden = true; return; }
      if (el !== nav) top = current.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop;
      marker.hidden = false;
      marker.style.transform = `translate3d(0, ${Math.round(top + 7)}px, 0)`;
      marker.style.height = `${Math.max(16, Math.round(height - 14))}px`;
    };
    sync();
    const raf = window.requestAnimationFrame(sync);
    void document.fonts?.ready.then(sync);
    nav.addEventListener("animationend", sync);
    window.addEventListener("resize", sync);
    return () => { alive = false; window.cancelAnimationFrame(raf); nav.removeEventListener("animationend", sync); window.removeEventListener("resize", sync); };
  }, [active, open]);
  const close = () => setOpen(false);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && open) { setOpen(false); menuRef?.current?.focus(); }
  };
  const brand = <><BrandMark size={34} className="wb-brand-mark"/><span><strong>证见 EVI-X</strong><small>实证调查研究工作台</small></span></>;
  return <aside className="workbench-sidebar" data-open={open} data-dialog-background onKeyDown={onKeyDown}>
    {inWorkspace
      ? <a className="wb-brand" href="#overview" title="返回项目全景" onClick={close}>{brand}</a>
      : <Link className="wb-brand" href="/agent" title="返回智能研究台" onClick={close}>{brand}</Link>}
    <button className="wb-menu" ref={menuRef} type="button" aria-controls="workbench-navigation" aria-expanded={open} onClick={() => setOpen(value => !value)} aria-label={open ? "关闭导航" : "打开导航"}><NavIcon kind={open ? "close" : "menu"}/></button>
    {onSearch && <button type="button" className="wb-sidebar-search" onPointerDown={event => event.preventDefault()} onClick={onSearch} title={`搜索知识、方法、资料与功能（${modKey} K）`}><NavIcon kind="search"/><span>全局搜索</span><kbd>{modKey} K</kbd></button>}
    <Link className="wb-agent-entry" href="/agent" onClick={close} title="打开对话式研究工作台">
      <NavIcon kind="spark"/><span><strong>智能研究助手</strong><small>对话式研究台</small></span><em>常用</em>
    </Link>
    <nav ref={navRef} className="wb-navigation" id="workbench-navigation" aria-label="主要导航">
      <span ref={markerRef} className="wb-nav-marker" data-motion-marker aria-hidden="true" hidden/>
      {NAV_GROUPS.map(group => <div className="wb-nav-group" key={group}>
        <p className="wb-nav-label">{group}</p>
        {NAV_ITEMS.filter(item => item.group === group).map(item => {
          const href = navHref(item.id, inWorkspace);
          const content = <><NavIcon kind={item.icon}/><span>{item.title}</span></>;
          const current = active === item.id ? "page" as const : undefined;
          return href.startsWith("#")
            ? <a className="wb-nav-link" key={item.id} data-motion-id={item.id} href={href} aria-current={current} onClick={close}>{content}</a>
            : <Link className="wb-nav-link" key={item.id} data-motion-id={item.id} href={href} aria-current={current} onClick={close}>{content}</Link>;
        })}
      </div>)}
    </nav>
    <div className="wb-sidebar-footer">
      <Link className="wb-nav-link" href="/knowledge" aria-current={active === 'knowledge' ? 'page' : undefined}><NavIcon kind="search"/><span>知识索引</span></Link>
    </div>
  </aside>;
}

export function WorkbenchFooter() {
  return null;
}

export function PageHeading({ title, headingRef, actions }: { group: string; title: string; description: string; headingRef?: RefObject<HTMLHeadingElement | null>; actions?: ReactNode }) {
  return <header className="workbench-topbar">
    <div className="wb-page-heading" key={title}>
      <h1 className="wb-page-title" ref={headingRef} tabIndex={-1}>{title}</h1>
    </div>
    {actions && <div className="wb-top-actions">{actions}</div>}
  </header>;
}
