'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { parseSession } from '@evix/shared';
import { errorMessage, hostedRequest } from './api-client';
import { useHostedSession } from './HostedSession';
import { HostedReceipt } from './HostedFrame';
import { useContentReveal, useKeyedListMotion } from '@/components/motion/useWorkspaceMotion';

export type AdmissionPolicyView = {
  allowEduCnSelfSignup: boolean;
  defaultTrialCredits: number;
};

export function isEduCnEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1 || /\s/u.test(trimmed)) return false;
  const domain = trimmed.slice(atIndex + 1);
  return domain === 'edu.cn' || (domain.endsWith('.edu.cn') && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.edu\.cn$/u.test(domain));
}

export function parseAdmissionPolicy(raw: unknown): AdmissionPolicyView {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { allowEduCnSelfSignup: false, defaultTrialCredits: 0 };
  }
  const src = (
    'policy' in raw && raw.policy && typeof raw.policy === 'object' && !Array.isArray(raw.policy)
      ? raw.policy
      : raw
  ) as Record<string, unknown>;
  const allowEduCnSelfSignup = Boolean(src.allowEduCnSelfSignup ?? src.allow_edu_cn_self_signup);
  const creditsCandidate = src.defaultTrialCredits ?? src.default_trial_credits ?? src.default_team_trial_credits ?? 0;
  const defaultTrialCredits =
    typeof creditsCandidate === 'number' && Number.isFinite(creditsCandidate) && creditsCandidate >= 0
      ? Math.floor(creditsCandidate)
      : 0;
  return { allowEduCnSelfSignup, defaultTrialCredits };
}

export default function HostedLogin() {
  const auth = useHostedSession();
  const [email, setEmail] = useState('');
  const [invite, setInvite] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [pledged, setPledged] = useState(true);
  const [policy, setPolicy] = useState<AdmissionPolicyView>({ allowEduCnSelfSignup: false, defaultTrialCredits: 0 });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const sentEmail = useRef('');
  const steps = useKeyedListMotion<HTMLDivElement>({ ids: ['email', 'verify', 'project'], activeId: challenge ? 'verify' : 'email' });
  const codeLabel = useContentReveal<HTMLSpanElement>({ token: challenge || null });

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void hostedRequest('/api/auth/admission-policy')
        .then(raw => {
          if (active) setPolicy(parseAdmissionPolicy(raw));
        })
        .catch(() => {});
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const eduEligible = policy.allowEduCnSelfSignup && isEduCnEmail(email);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!pledged) {
      setError('请先勾选确认学术诚信与一手数据真实性承诺。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const normalized = email.trim().toLowerCase();
      const result = (await hostedRequest('/api/auth/code', {
        method: 'POST',
        body: { email: normalized, ...(invite.trim() ? { inviteCode: invite.trim() } : {}) },
      })) as { challengeId?: unknown };
      if (typeof result.challengeId !== 'string') throw Error('验证码请求未收到可核对的回执。');
      sentEmail.current = normalized;
      setChallenge(result.challengeId);
      setCode('');
      setNotice(
        eduEligible
          ? '已识别高校 .edu.cn 邮箱，验证码已发送（十分钟内有效；重发需间隔一分钟）。'
          : '受邀邮箱或凭有效邀请码注册的邮箱将收到验证码，十分钟内有效；重发需间隔一分钟。',
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!pledged) {
      setError('请先勾选确认学术诚信与一手数据真实性承诺。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (sentEmail.current !== email.trim().toLowerCase()) throw Error('邮箱已经改变，请重新获取验证码。');
      if (!/^\d{6}$/.test(code)) throw Error('请输入六位验证码。');
      const value = parseSession(await hostedRequest('/api/auth/verify', { method: 'POST', body: { challengeId: challenge, code } }));
      auth.accept(value);
      await auth.refresh();
      auth.announce();
      setCode('');
      auth.navigate('/projects');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="hosted-login-card">
      <div className="hosted-login-intro">
        <span className="hosted-kicker">欢迎回到证见</span>
        <h2>让研究有据可循。</h2>
        <p>登录后管理项目、保存问卷版本，接入赛队协同与研究模型服务。</p>
        <div className="hosted-steps" ref={steps}>
          <i className="hosted-step-marker" data-motion-marker aria-hidden="true" hidden />
          <span data-motion-id="email" data-active={!challenge} aria-current={!challenge ? 'step' : undefined}>01 邮箱与准入</span>
          <span data-motion-id="verify" data-active={!!challenge} aria-current={challenge ? 'step' : undefined}>02 验证身份</span>
          <span data-motion-id="project">03 开始项目</span>
        </div>
      </div>
      <div>
        {policy.allowEduCnSelfSignup && (
          <p className="hosted-notice" role="status" data-testid="edu-cn-admission-banner">
            高校师生自助准入已开启：持有 .edu.cn 教育网邮箱可免邀请码直接获取验证码注册
            {policy.defaultTrialCredits > 0 ? `，新建赛队默认获赠 ${policy.defaultTrialCredits} 点初始研究额度。` : '。'}
          </p>
        )}
        <form onSubmit={send} aria-busy={busy}>
          <label>
            邮箱
            <input
              type="email"
              value={email}
              maxLength={254}
              autoComplete="email"
              required
              disabled={busy}
              onChange={e => {
                setEmail(e.target.value);
                setChallenge('');
                setNotice('');
              }}
            />
          </label>
          <label>
            {eduEligible ? '邀请码（已识别 .edu.cn 高校邮箱，可免填）' : '邀请码（非高校自助准入首次注册时填写）'}
            <input
              value={invite}
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              placeholder={eduEligible ? '高校邮箱免填邀请码' : '例如 ABCD-EFGH-JKMN'}
              disabled={busy}
              onChange={e => {
                setInvite(e.target.value);
                setChallenge('');
                setNotice('');
              }}
            />
          </label>
          <div className="hosted-notice" data-testid="academic-integrity-pledge">
            <label>
              <input
                type="checkbox"
                checked={pledged}
                disabled={busy}
                onChange={e => {
                  setPledged(e.target.checked);
                  if (e.target.checked) setError('');
                }}
              />
              学术诚信与一手数据承诺：本人承诺遵守全国大学生市场调查与分析大赛学术规范，平台生成的模拟预测试样本仅用于问卷信效度探针与流程检验，绝不冒充真实受访者一手抽样数据提交评审。
            </label>
          </div>
          <button type="submit" className="hosted-secondary" data-pending={busy || undefined} disabled={busy || !email.trim() || !pledged}>
            {busy ? '正在处理…' : challenge ? '重新获取验证码' : '获取验证码'}
          </button>
        </form>
        {challenge && (
          <form onSubmit={verify} aria-busy={busy}>
            <label>
              <span ref={codeLabel}>六位验证码</span>
              <input value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required disabled={busy} onChange={e => setCode(e.target.value)} />
            </label>
            <button type="submit" className="hosted-primary" data-pending={busy || undefined} disabled={busy || code.length !== 6 || !pledged}>
              验证并进入
            </button>
          </form>
        )}
        <HostedReceipt text={notice} />
        <HostedReceipt text={error} tone="alert" />
        <p className="hosted-small">
          {policy.allowEduCnSelfSignup
            ? '支持全国高校 .edu.cn 邮箱自助验证注册，其他邮箱凭邀请码加入；已注册账号直接用邮箱登录。'
            : '当前仅限受邀邮箱或持有邀请码的新成员注册。已注册的账号直接用邮箱登录；未收到验证码时，请核对邮箱与邀请码。'}
        </p>
      </div>
    </section>
  );
}
