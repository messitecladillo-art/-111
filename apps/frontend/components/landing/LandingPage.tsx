"use client";

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import BrandMark from '@/components/brand/BrandMark';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { legacyLandingDestination } from '@/lib/landing-navigation';
import styles from './LandingPage.module.css';
import HeroShowcase from './HeroShowcase';

const HeroAtmosphere = dynamic(() => import('./HeroAtmosphere'), { ssr: false });
const LandingBelowFold = dynamic(() => import('./LandingBelowFold'), {
  ssr: false,
  loading: () => <p role="status">正在载入研究流程与案例导览…</p>,
});

export const HERO_EDITION17_DOC_NUMBER = '中商统〔2026〕33号';
export const HERO_HEADLINE = ['让每个问题，', '都循证抵达行动'] as const;

export const HERO_STATS = [
  { value: 12, unit: '个阶段', label: '从立项到提交的项目工作流' },
  { value: 9, unit: '道门禁', label: '逐步检查研究与成果质量' },
  { value: 120, unit: '位', label: '单次运行的硅基受访者上限' },
  { value: 9, unit: '份', label: '完整报告案例，原文逐页阅读' },
] as const;

const METHODS = [
  ['问卷设计', '跳转与答案传递', '变量字典', '样本预演', '硅基预测试', '多模型交叉检验', '数据质量检查', '规则锁定', '九道质量门禁'],
  ['频数与比例', '分组描述', '交叉表与 Cramér V', 'Pearson 相关', 'Spearman 秩相关', '报告分镜', 'Word 与 PPTX 导出', '答辩追问演练'],
] as const;

const GATES = [['规', '规则'], ['问', '问题'], ['设', '设计'], ['田', '田野'], ['数', '数据'], ['推', '推断'], ['行', '行动'], ['视', '视觉'], ['交', '提交']] as const;

const subscribeNothing = () => () => {};

function subscribeReducedMotion(listener: () => void) {
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
const reducedMotionSnapshot = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function subscribeVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}
const pageVisibleSnapshot = () => !document.hidden;

/** Counts once on entry; interrupting a decorative count settles the real final value. */
function CountUp({ value, animate }: { value: number; animate: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const playedValue = useRef<number | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.textContent = String(value);
    if (playedValue.current === value || typeof IntersectionObserver === 'undefined') return;
    let raf = 0, disposed = false;
    const settle = () => { cancelAnimationFrame(raf); raf = 0; node.textContent = String(value); };
    const observer = new IntersectionObserver(([entry]) => {
      if (disposed) return;
      if (!entry.isIntersecting) {
        if (playedValue.current === value) { settle(); observer.unobserve(node); }
        return;
      }
      if (playedValue.current === value) return;
      playedValue.current = value;
      if (!animate) { settle(); observer.unobserve(node); return; }
      const start = performance.now();
      const tick = (now: number) => {
        raf = 0;
        if (disposed) return;
        const t = Math.min(1, (now - start) / 1600);
        node.textContent = String(Math.round(value * (1 - Math.pow(1 - t, 4))));
        if (t < 1) raf = requestAnimationFrame(tick);
        else observer.unobserve(node);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => { disposed = true; observer.disconnect(); settle(); };
  }, [value, animate]);
  return <span ref={ref}>{value}</span>;
}

function Persona({ hue }: { hue: string }) {
  return (
    <svg viewBox="0 0 28 40" aria-hidden="true">
      <ellipse cx="14" cy="38" rx="9" ry="2" fill="rgb(0, 0, 0)" opacity=".35" />
      <path d="M6 37c0-9 2-17 8-17s8 8 8 17Z" fill={hue} />
      <circle cx="14" cy="12" r="7.5" fill="rgb(232, 238, 243)" />
    </svg>
  );
}
void Persona;

function Eclipse({ refEl, variant }: { refEl?: RefObject<HTMLDivElement | null>; variant: 'hero' | 'finale' }) {
  return <div ref={refEl} className={styles.eclipse} data-variant={variant} aria-hidden="true"><i className={styles.eclipseSweep} /><i className={styles.eclipseGrid} /></div>;
}

export default function LandingPage() {
  const auth = useHostedSession();
  const rootRef = useRef<HTMLDivElement>(null), eclipseRef = useRef<HTMLDivElement>(null), windowRef = useRef<HTMLElement>(null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, () => false);
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const pageVisible = useSyncExternalStore(subscribeVisibility, pageVisibleSnapshot, () => true);
  const [paused, setPaused] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [belowFoldReady, setBelowFoldReady] = useState(false);
  const handleBelowFoldReady = useCallback(() => setBelowFoldReady(true), []);
  const motion = mounted && !reducedMotion && !paused && pageVisible;
  const signedIn = !!auth.session?.authenticated;
  const loginHref = signedIn ? '/agent#workspace' : '/login?next=/agent';

  useEffect(() => {
    if (paused || reducedMotion || !pageVisible) rootRef.current?.setAttribute('data-entry-settled', 'true');
  }, [paused, reducedMotion, pageVisible]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !mounted || typeof IntersectionObserver === 'undefined') return;
    const scopes = Array.from(root.querySelectorAll<HTMLElement>('main > section'));
    let disposed = false;
    const observer = new IntersectionObserver(entries => {
      if (disposed) return;
      for (const entry of entries) (entry.target as HTMLElement).dataset.motionVisible = String(entry.isIntersecting);
    });
    for (const scope of scopes) {
      const rect = scope.getBoundingClientRect();
      scope.dataset.motionVisible = String(rect.bottom > 0 && rect.top < window.innerHeight);
      observer.observe(scope);
    }
    return () => {
      disposed = true;
      observer.disconnect();
      for (const scope of scopes) delete scope.dataset.motionVisible;
    };
  }, [mounted, belowFoldReady]);

  useEffect(() => {
    const go = () => { const destination = legacyLandingDestination(window.location.hash); if (destination) window.location.replace(destination); };
    go();
    window.addEventListener('hashchange', go);
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 12);
      const node = windowRef.current;
      if (!node) return;
      const top = node.getBoundingClientRect().top, view = window.innerHeight || 1;
      node.style.setProperty('--p', Math.min(1, Math.max(0, 1 - (top - view * 0.16) / (view * 0.6))).toFixed(3));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('hashchange', go); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, []);

  useEffect(() => {
    if (!mounted || reducedMotion) return;
    let pending = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('main [data-reveal]') ?? []).filter(node => node.dataset.seen !== 'true');
    let frame = 0;
    const check = () => {
      frame = 0;
      const line = window.innerHeight * 0.9;
      pending = pending.filter(node => { if (node.getBoundingClientRect().top < line) { node.dataset.seen = 'true'; return false; } return true; });
      if (!pending.length) window.removeEventListener('scroll', schedule);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); };
  }, [mounted, reducedMotion, belowFoldReady]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motion || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const move = (event: PointerEvent) => {
      const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-spot]') : null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--sx', `${event.clientX - rect.left}px`);
      card.style.setProperty('--sy', `${event.clientY - rect.top}px`);
    };
    root.addEventListener('pointermove', move, { passive: true });
    return () => root.removeEventListener('pointermove', move);
  }, [motion]);

  useEffect(() => {
    const node = windowRef.current;
    if (!node) return;
    const reset = () => {
      node.style.setProperty('--tilt-x', '0deg');
      node.style.setProperty('--tilt-y', '0deg');
      node.style.setProperty('--light-x', '50%');
      node.style.setProperty('--light-y', '0%');
    };
    reset();
    if (!motion || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0, pointerX = 0, pointerY = 0;
    const paint = () => {
      frame = 0;
      if (document.hidden) return;
      const rect = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (pointerX - rect.left) / Math.max(1, rect.width)));
      const y = Math.min(1, Math.max(0, (pointerY - rect.top) / Math.max(1, rect.height)));
      node.style.setProperty('--tilt-x', `${((0.5 - y) * 3).toFixed(2)}deg`);
      node.style.setProperty('--tilt-y', `${((x - 0.5) * 4).toFixed(2)}deg`);
      node.style.setProperty('--light-x', `${(x * 100).toFixed(1)}%`);
      node.style.setProperty('--light-y', `${(y * 100).toFixed(1)}%`);
    };
    const move = (event: PointerEvent) => {
      pointerX = event.clientX; pointerY = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => { cancelAnimationFrame(frame); frame = 0; reset(); };
    node.addEventListener('pointermove', move, { passive: true });
    node.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    document.addEventListener('visibilitychange', leave);
    return () => {
      leave();
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', leave);
    };
  }, [motion]);

  return (
    <div ref={rootRef} className={styles.landing} data-landing="product" data-reveal={mounted && !reducedMotion ? 'on' : 'off'} data-motion={motion ? 'on' : 'off'} data-paused={paused} data-scrolled={scrolled}>
      <a className={styles.skip} href="#features">跳到产品介绍</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand} aria-label="证见 EVI-X 首页"><BrandMark size={28} /><strong>证见</strong><span>EVI-X</span></Link>
          <nav className={styles.nav} aria-label="页面导航">
            <a href="#features">功能</a>
            <a href="#silicon">硅基样本</a>
            <a href="#calendar">赛程</a>
            <a href="#awards">案例</a>
            <a href="#corpus">语料图谱</a>
            <Link href="/explore">了解证见</Link>
            <Link href="/chronicle">寻证之旅</Link>
          </nav>
          <div className={styles.headerActions}>
            <Link href={loginHref} className={styles.textLink}>{signedIn ? '我的项目' : '登录'}</Link>
            <Link href="/agent" className={styles.buttonSmall}>进入研究台</Link>
          </div>
          <span className={styles.scrollProgress} aria-hidden="true" />
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroStage}>
            <div className={styles.heroSky} aria-hidden="true"><span className={styles.heroGrid} /><i className={styles.auroraA} /><i className={styles.auroraB} /></div>
            <HeroAtmosphere running={motion} eclipseRef={eclipseRef} className={styles.heroCanvas} />
            <div className={styles.heroCoordinates} aria-hidden="true">
              <span data-station="q"><i />Q <b>问题</b><small>发问</small></span>
              <span data-station="d"><i />D <b>数据</b><small>观测</small></span>
              <span data-station="i"><i />I <b>洞察</b><small>研判</small></span>
              <span data-station="a"><i />A <b>行动</b><small>施策</small></span>
            </div>
            <Eclipse refEl={eclipseRef} variant="hero" />
            <div className={styles.heroCopy}>
              <a href="#calendar" className={styles.badge}><span className={styles.badgeDot} aria-hidden="true" />第十七届赛程已同步<span className={styles.badgeSep} aria-hidden="true" />{HERO_EDITION17_DOC_NUMBER}<span aria-hidden="true">→</span></a>
              <h1 id="hero-title" className={styles.heroTitle} aria-label={HERO_HEADLINE.join('')}>
                <span className={styles.heroLine} aria-hidden="true">{[...HERO_HEADLINE[0]].map((char, i) => <span key={i} className={styles.char} style={{ '--ci': i } as CSSProperties}>{char}</span>)}</span>
                <span className={`${styles.heroLine} ${styles.heroFoil}`} aria-hidden="true">{HERO_HEADLINE[1]}</span>
              </h1>
              <p className={styles.heroLead}>面向正大杯参赛团队的智能辅助研究工作台。问卷设计、硅基样本预测试、数据分析、报告与答辩，都在同一条证据链上完成。</p>
              <div className={styles.heroActions}>
                <Link href="/agent" className={styles.buttonPrimary}><span>免登录进入研究台</span><span aria-hidden="true">↗</span></Link>
                <Link href={loginHref} className={styles.buttonGhost}>{signedIn ? '继续我的研究' : '登录团队项目'}</Link>
              </div>
            </div>
          </div>
          <div className={styles.heroWindowWrap}>
            <div className={styles.heroBeam} aria-hidden="true" />
            <figure ref={windowRef} className={styles.heroWindow}>
              <HeroShowcase motion={motion} />
            </figure>
            <div className={`${styles.float} ${styles.floatA}`} aria-hidden="true"><b>Q → D → I → A</b><span>每条结论都能回到原问题</span></div>
            <div className={`${styles.float} ${styles.floatB}`} aria-hidden="true"><b><i className={styles.dotGold} />五个研究场景</b><span>上下滚动，探索真实界面</span></div>
            <div className={`${styles.float} ${styles.floatC}`} aria-hidden="true"><b>9 道门禁</b><span className={styles.gateDots}>{GATES.map(([seal]) => <i key={seal}>{seal}</i>)}</span></div>
            <a href="#features" className={styles.heroExplore}>探索完整研究流程<span aria-hidden="true">↓</span></a>
          </div>
        </section>

        <section className={styles.marquee} aria-label="支持的研究方法">
          {METHODS.map((row, ri) => (
            <div key={ri} className={styles.marqueeRow} data-reverse={ri === 1}>
              <ul>{row.map((method, i) => <li key={method} data-fill={(i + ri) % 3 === 0}>{method}</li>)}</ul>
              <ul aria-hidden="true">{row.map((method, i) => <li key={method} data-fill={(i + ri) % 3 === 0}>{method}</li>)}</ul>
            </div>
          ))}
        </section>

        <section className={styles.numbers} aria-label="关键数字">
          <dl>
            {HERO_STATS.map((stat, index) => (
              <div key={stat.label} data-reveal style={{ '--i': index } as CSSProperties}>
                <dt>{stat.label}</dt>
                <dd><span className={styles.bigNumber}><CountUp value={stat.value} animate={motion} /></span><small>{stat.unit}</small></dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="features" className={`${styles.section} ${styles.featureSection}`} aria-labelledby="features-title">
          <div className={styles.sectionHead} data-reveal>
            <p className={styles.kicker}>功能</p>
            <h2 id="features-title">从选题到答辩，<br /><span className={styles.foil}>一个工作台就够</span></h2>
            <p>每个模块都能单独使用，也能把结果交给下一步：问卷送进分析，分析结论进入报告，报告分镜生成 PPT。</p>
          </div>
        </section>

        <LandingBelowFold motion={motion} signedIn={signedIn} loginHref={loginHref} onReady={handleBelowFoldReady} />
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerTop}>
          <Link href="/" className={styles.brand} aria-label="证见 EVI-X 首页"><BrandMark size={26} /><strong>证见</strong><span>EVI-X</span></Link>
          <nav aria-label="页脚导航">
            <Link href="/agent">智能研究台</Link>
            <Link href={loginHref}>{signedIn ? '我的项目' : '登录'}</Link>
            <Link href="/agent#services">算力与积分</Link>
            <Link href="/explore">了解证见</Link>
            <Link href="/explore#questions">常见问题</Link>
          </nav>
        </div>
        <p>本页引文出自《礼记·中庸》、《论语·八佾》、许慎《说文解字》与梁启超《清代学术概论》；案例结构导览对应的原文可在案例库本地阅读。案例报告版权归原作者。</p>
        <span className={styles.wordmark} aria-hidden="true">EVI-X</span>
      </footer>

      {mounted && !reducedMotion && (
        <button type="button" className={styles.pause} aria-pressed={paused} onClick={() => setPaused(!paused)} aria-label={paused ? '继续动效' : '暂停动效'} title={paused ? '继续动效' : '暂停动效'}>
          {paused ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 7 5-7 5Z" fill="currentColor" /></svg> : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3v10M11 3v10" stroke="currentColor" strokeWidth="2" /></svg>}
        </button>
      )}
    </div>
  );
}
