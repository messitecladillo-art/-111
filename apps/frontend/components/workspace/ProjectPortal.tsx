'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useHostedSession } from '@/components/hosted/HostedSession';
import styles from './ProjectPortal.module.css';

const LifecycleWarRoom = dynamic(() => import('@/components/LifecycleWarRoom'), {
  ssr: false,
  loading: () => <p role="status">正在载入全周期研究进展看板</p>,
});

const HostedProjects = dynamic(() => import('@/components/hosted/HostedProjects'), {
  ssr: false,
  loading: () => <p role="status">正在读取团队项目…</p>,
});

const HostedInvites = dynamic(() => import('@/components/hosted/HostedInvites'), {
  ssr: false,
  loading: () => <p role="status">正在载入邀请管理…</p>,
});

function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function readLifecycleHash(): boolean {
  return typeof window !== 'undefined' && window.location.hash === '#lifecycle';
}

/**
 * 项目门户: unified in-agent entry for team projects, compute credits, member invites,
 * and the local lifecycle war room.
 */
export default function ProjectPortal() {
  const { session, loading, error } = useHostedSession();
  const signedIn = !!session?.authenticated, email = session?.user?.email ?? '';
  const signedOut = !loading && !error && session?.authenticated === false;
  const account = signedIn ? email : loading ? '正在核对登录…' : signedOut ? '未登录' : '账号服务暂未就绪';
  const lifecycleFromHash = useSyncExternalStore(subscribeHash, readLifecycleHash, () => false);
  const [lifecycleOpen, setLifecycleOpen] = useState(false);
  const showLifecycle = lifecycleFromHash || lifecycleOpen;

  useEffect(() => {
    if (!lifecycleFromHash) return;
    document.getElementById('lifecycle')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [lifecycleFromHash]);

  return <section className="section" aria-labelledby="portal-title">
    <div className="section-heading">
      <div><span className="eyebrow">项目与协作</span><h2 id="portal-title">团队项目、算力积分与全周期进度</h2></div>
      <p>在同一智能研究台内创建与切换团队项目、查看算力积分，并对照九道质量门禁核查真实研究进度。</p>
    </div>
    <div className={styles.cards}>
      <article className={styles.card}>
        <span>团队协作</span>
        <h3>我的项目</h3>
        <p>创建团队项目、邀请队友与指导教师，在同一证据链上同步问卷与报告版本。</p>
        {signedOut
          ? <Link className="primary-button" href="/login?next=/agent%23workspace">登录后使用</Link>
          : <a className="primary-button" href="#portal-projects">管理团队项目</a>}
      </article>
      <article className={styles.card}>
        <span>算力配额</span>
        <h3>算力与积分</h3>
        <p>平台统一托管专精研究算力，实时查看赛队剩余积分、兑换充值码与消耗明细。</p>
        <button type="button" className="ghost-button" onClick={() => { window.location.hash = 'services'; }}>打开算力与积分</button>
      </article>
      <article className={styles.card} aria-busy={loading}>
        <span>当前账号</span>
        <h3 title={email || undefined}>{account}</h3>
        <p>{signedIn ? '项目、问卷版本与赛队算力积分均在此账号下同步。' : signedOut ? '通过高校邮箱或受邀邮箱登录后，项目版本与 200 体验积分将在账号内同步保存。' : loading ? '正在读取登录状态。' : '暂时无法确认登录状态；可稍后重新连接。'}</p>
        {!signedIn && !loading && <Link className="ghost-button" href="/login?next=/agent%23workspace">使用邮箱登录</Link>}
      </article>
    </div>
    {signedIn && (
      <div id="portal-projects" className={styles.portalStack}>
        <HostedProjects />
        <details className={styles.lifecycle}>
          <summary><b>团队成员邀请码</b><small>向队友或指导教师发放受邀注册码</small></summary>
          <HostedInvites />
        </details>
      </div>
    )}
    <details
      id="lifecycle"
      className={styles.lifecycle}
      open={showLifecycle}
      onToggle={event => setLifecycleOpen(event.currentTarget.open)}
    >
      <summary><b>全周期进度与质量门禁</b><small>九项质量门禁、缺失材料与下一步，与项目登记对照呈现</small></summary>
      <LifecycleWarRoom portalProject={null} />
    </details>
  </section>;
}
