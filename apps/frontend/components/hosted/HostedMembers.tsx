'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { parseCollection, parseMember, ROLE_LABELS, type MembershipRole } from '@evix/shared';
import { hostedRequest, errorMessage } from './api-client';
import { useHostedSession } from './HostedSession';
import { HostedReceipt } from './HostedFrame';
import { useKeyedListMotion } from '@/components/motion/useWorkspaceMotion';

export type ExtendedMembershipRole = MembershipRole | 'advisor';
export type ExtendedMember = { userId: string; email: string; role: ExtendedMembershipRole };

export const EXTENDED_ROLE_LABELS: Record<ExtendedMembershipRole, string> = {
  ...ROLE_LABELS,
  advisor: '指导教师',
};

export function parseTeamMember(value: unknown): ExtendedMember {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    (value as Record<string, unknown>).role === 'advisor'
  ) {
    const base = parseMember({ ...(value as Record<string, unknown>), role: 'reviewer' });
    return { userId: base.userId, email: base.email, role: 'advisor' };
  }
  return parseMember(value);
}

export function parseTeamMembersResponse(value: unknown): ExtendedMember[] {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.hasOwn(value, 'maxMembers')
  ) {
    const raw = value as Record<string, unknown>;
    if (typeof raw.maxMembers !== 'number' || !Number.isInteger(raw.maxMembers) || raw.maxMembers < 1) {
      throw Error('服务器回执格式不匹配，请刷新核对；当前编辑保留。');
    }
    const rest = { ...raw };
    delete rest.maxMembers;
    return parseCollection(rest, 'members', parseTeamMember);
  }
  return parseCollection(value, 'members', parseTeamMember);
}

export default function HostedMembers({ teamId, role }: { teamId: string; role: ExtendedMembershipRole }) {
  const auth = useHostedSession();
  const [members, setMembers] = useState<ExtendedMember[]>([]);
  const [email, setEmail] = useState('');
  const [newRole, setRole] = useState<Exclude<ExtendedMembershipRole, 'owner'>>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const epoch = useRef(0);
  const directory = useKeyedListMotion<HTMLTableSectionElement>({ ids: members.map(member => member.userId), enabled: role === 'owner' });

  const reload = useCallback(async () => {
    if (role !== 'owner') return;
    const n = ++epoch.current;
    try {
      const rows = parseTeamMembersResponse(await hostedRequest(`/api/teams/${teamId}/members`));
      if (n === epoch.current) setMembers(rows);
    } catch (e) {
      if (n === epoch.current) setError(errorMessage(e));
    }
  }, [teamId, role]);

  useEffect(() => {
    const counter = epoch;
    const timer = role === 'owner' ? setTimeout(() => void reload(), 0) : undefined;
    return () => {
      clearTimeout(timer);
      counter.current++;
    };
  }, [reload, role, auth.identityEpoch]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await auth.mutate(`/api/teams/${teamId}/members`, { email: email.trim().toLowerCase(), role: newRole });
      setEmail('');
      setNotice(newRole === 'advisor' ? '已添加指导教师权限（支持章节批注与审阅签批），未发送邮件。' : '已添加成员权限，未发送邮件。');
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement>(null);
  const removeTriggerRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const refreshBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirmRemoveUserId) return;
    confirmCancelRef.current?.focus();
    const id = confirmRemoveUserId;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmRemoveUserId(null);
        queueMicrotask(() => removeTriggerRefs.current.get(id)?.focus());
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('keydown', onKey);
    return () => { if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('keydown', onKey); };
  }, [confirmRemoveUserId]);

  async function remove(member: ExtendedMember) {
    const remainingIds = members.filter(m => m.role !== 'owner' && m.userId !== member.userId).map(m => m.userId);
    setConfirmRemoveUserId(null);
    setBusy(true);
    setError('');
    try {
      await auth.mutate(`/api/teams/${teamId}/members/${member.userId}`, undefined, 'DELETE');
      setNotice('成员权限已撤销。已读取的本地内容不会被远程擦除。');
      await reload();
      queueMicrotask(() => {
        const nextId = remainingIds[0];
        if (nextId && removeTriggerRefs.current.get(nextId)) removeTriggerRefs.current.get(nextId)?.focus();
        else refreshBtnRef.current?.focus();
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (role !== 'owner') {
    return <p className="hosted-notice">你的角色是{EXTENDED_ROLE_LABELS[role]}。成员邮箱和管理入口仅由团队负责人查看。</p>;
  }

  const teamFull = members.length >= 6;
  return (
    <section className="hosted-card">
      <div className="hosted-section-title">
        <h2>团队成员（{members.length}/6 席）</h2>
        <button ref={refreshBtnRef} type="button" className="hosted-secondary" disabled={busy} onClick={() => void reload()}>刷新成员</button>
      </div>
      <p className="hosted-small">单队上限 6 人（适配 3–5 名队员与 1–2 名指导教师同屏协作）。新成员需先完成邮箱验证登录；指导教师拥有章节批注与审阅权限，不改动底层答卷数据。</p>
      <form className="hosted-inline-form" onSubmit={add} aria-busy={busy}>
        <label>
          受邀成员邮箱
          <input type="email" maxLength={254} required value={email} disabled={busy || teamFull} onChange={e => setEmail(e.target.value)} />
        </label>
        <label>
          项目权限
          <select value={newRole} disabled={busy || teamFull} onChange={e => setRole(e.target.value as typeof newRole)}>
            <option value="editor">编辑成员</option>
            <option value="advisor">指导教师（章节批注）</option>
            <option value="reviewer">复核成员（本期只读）</option>
            <option value="viewer">只读成员</option>
          </select>
        </label>
        <button type="submit" className="hosted-primary" disabled={busy || teamFull || !email.trim()}>
          {teamFull ? '已达 6 人上限' : '添加成员'}
        </button>
      </form>
      {busy && <p className="hosted-pending-status" role="status"><span aria-hidden="true" />正在处理成员权限…</p>}
      <HostedReceipt text={error} tone="alert" />
      <HostedReceipt text={notice} />
      <div className="hosted-table-wrap">
        <table>
          <thead>
            <tr><th>邮箱</th><th>角色</th><th>管理</th></tr>
          </thead>
          <tbody ref={directory}>
            {members.map(m => (
              <tr key={m.userId} data-motion-id={m.userId}>
                <td>{m.email}</td>
                <td>{EXTENDED_ROLE_LABELS[m.role]}</td>
                <td>
                  {m.role === 'owner' ? (
                    <span className="hosted-small">负责人</span>
                  ) : confirmRemoveUserId === m.userId ? (
                    <span role="group" aria-label={`确认撤销 ${m.email} 的团队权限`} style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <span className="hosted-small">不擦除其本地已读内容</span>
                      <button type="button" className="hosted-danger" aria-label={`确认撤销 ${m.email} 的团队权限`} disabled={busy} onClick={() => void remove(m)}>
                        确认撤销
                      </button>
                      <button ref={confirmCancelRef} type="button" className="hosted-secondary" onClick={() => { setConfirmRemoveUserId(null); queueMicrotask(() => removeTriggerRefs.current.get(m.userId)?.focus()); }}>
                        取消
                      </button>
                    </span>
                  ) : (
                    <button ref={el => { removeTriggerRefs.current.set(m.userId, el); }} type="button" className="hosted-danger" aria-label={`撤销 ${m.email} 的团队权限`} disabled={busy} onClick={() => setConfirmRemoveUserId(m.userId)}>
                      撤销权限
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
