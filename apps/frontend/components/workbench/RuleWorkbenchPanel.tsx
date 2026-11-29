'use client';

import { useEffect, useState, type FormEvent } from 'react';

type UnknownRecord = Record<string, unknown>;
type RuleCorpusMeta = (typeof import('@/data/rule-corpus.generated'))['RULE_CORPUS_META'];
type CompetitionUpdate = (typeof import('@/data/competition-update'))['COMPETITION_UPDATE'];
type RuleScopeInput = { edition: string; group: string; region: string; track: string; stage: string };
type RuleEvidence = { id: string; ruleType: string; rule: string; severity: 'hard' | 'disqualifying'; sourceTitle: string; sourceUrl: string; publishedDate: string; verifiedAt: string };
type RuleSource = { id: string; title: string; url: string; authorityName: string; publishedDate: string; verifiedAt: string; sha256: string };
type RuleResolution = { match: 'exact' | 'none'; blocking: boolean; requested: RuleScopeInput; rules: RuleEvidence[]; sources: RuleSource[]; unknowns: string[]; sourceRawSha256: string; snapshotVerifiedAt: string };
type RuleCorpusBundle = { meta: RuleCorpusMeta; update: CompetitionUpdate };

let cachedRuleCorpus: RuleCorpusBundle | null = null;
let ruleCorpusPromise: Promise<RuleCorpusBundle> | null = null;

const DEFAULT_RULE_SCOPE: RuleScopeInput = { edition: '第十六届', group: '本科组', region: '全国', track: '自主选题', stage: '校赛及企业命题赛' };
const RULE_TYPE_LABELS: Record<string, string> = { eligibility: '参赛资格', topic: '选题', submission: '报告提交', anonymity: '匿名要求', map: '地图合规', integrity: '学术诚信', ai: '智能工具合规', format: '赛段形式' };

const isRecord = (v: unknown): v is UnknownRecord => typeof v === 'object' && v !== null && !Array.isArray(v);

function readString(r: UnknownRecord, keys: string[], fallback = '未知') {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return fallback;
}

function normalizeRuleResolution(payload: unknown, fallbackMeta?: RuleCorpusMeta | null): RuleResolution | null {
  if (!isRecord(payload) || (payload.match !== 'exact' && payload.match !== 'none') || !isRecord(payload.requested)) return null;
  const req = payload.requested, dims = ['edition', 'group', 'region', 'track', 'stage'] as const;
  if (!dims.every(d => typeof req[d] === 'string' && req[d].trim())) return null;
  const rules = Array.isArray(payload.rules)
    ? payload.rules.flatMap(x => isRecord(x) ? [{ id: readString(x, ['id'], 'rule-unknown'), ruleType: readString(x, ['rule_type'], 'other'), rule: readString(x, ['rule'], '规则原文未提供'), severity: (x.severity === 'disqualifying' ? 'disqualifying' : 'hard') as RuleEvidence['severity'], sourceTitle: readString(x, ['source_title'], '来源未标注'), sourceUrl: readString(x, ['source_url'], ''), publishedDate: readString(x, ['published_date'], '未标注'), verifiedAt: readString(x, ['verified_at'], '未标注') }] : [])
    : [];
  const sources = Array.isArray(payload.sources)
    ? payload.sources.flatMap(x => isRecord(x) ? [{ id: readString(x, ['id'], 'source-unknown'), title: readString(x, ['title'], '来源未标注'), url: readString(x, ['url'], ''), authorityName: readString(x, ['authority_name'], '发布主体未标注'), publishedDate: readString(x, ['published_date'], '未标注'), verifiedAt: readString(x, ['verified_at'], '未标注'), sha256: readString(x, ['sha256'], '') }] : [])
    : [];
  const corpus = isRecord(payload.corpus) ? payload.corpus : {}, snap = isRecord(corpus.snapshot) ? corpus.snapshot : {};
  return {
    match: payload.match,
    blocking: payload.blocking === true,
    requested: Object.fromEntries(dims.map(d => [d, String(req[d])])) as RuleScopeInput,
    rules,
    sources,
    unknowns: Array.isArray(payload.unknowns) ? payload.unknowns.filter((x): x is string => typeof x === 'string') : [],
    sourceRawSha256: readString(corpus, ['sourceRawSha256'], fallbackMeta?.sourceRawSha256 ?? ''),
    snapshotVerifiedAt: readString(snap, ['verified_at'], fallbackMeta?.snapshot.verified_at ?? '未标注'),
  };
}

async function requestRules(form: RuleScopeInput) {
  const ctl = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => { timedOut = true; ctl.abort(); }, 10_000);
  try {
    const res = await fetch('/api/rules', {
      method: 'POST',
      signal: ctl.signal,
      body: JSON.stringify(form),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    });
    const payload = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json() : null;
    if (!res.ok) {
      const detail = isRecord(payload) ? (isRecord(payload.error) ? readString(payload.error, ['message', 'detail'], '') : readString(payload, ['message', 'detail'], '')) : '';
      throw new Error(detail || `服务暂时不可用（${res.status}）`);
    }
    return payload;
  } catch (error) {
    if (timedOut) throw new Error('请求超过 10 秒仍未完成，请重试');
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    if (error instanceof Error && error.message !== 'Failed to fetch') throw error;
    throw new Error('无法连接服务，请检查网络后重试');
  } finally {
    window.clearTimeout(timeout);
  }
}

export function RuleWorkbench() {
  const [corpusBundle, setCorpusBundle] = useState<RuleCorpusBundle | null>(() => cachedRuleCorpus);
  const [form, setForm] = useState<RuleScopeInput>(() =>
    cachedRuleCorpus
      ? {
          edition: cachedRuleCorpus.meta.snapshot.edition,
          group: cachedRuleCorpus.meta.snapshot.group,
          region: cachedRuleCorpus.meta.snapshot.region,
          track: cachedRuleCorpus.meta.snapshot.track,
          stage: cachedRuleCorpus.meta.snapshot.stage,
        }
      : DEFAULT_RULE_SCOPE,
  );
  const [result, setResult] = useState<RuleResolution | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cachedRuleCorpus) return;
    let cancelled = false;
    ruleCorpusPromise ??= Promise.all([import('@/data/rule-corpus.generated'), import('@/data/competition-update')])
      .then(([rMod, uMod]) => (cachedRuleCorpus = { meta: rMod.RULE_CORPUS_META, update: uMod.COMPETITION_UPDATE }))
      .catch(err => { ruleCorpusPromise = null; throw err; });
    void ruleCorpusPromise.then(loaded => { if (!cancelled) setCorpusBundle(loaded); });
    return () => { cancelled = true; };
  }, []);

  const activeCorpus = corpusBundle ?? cachedRuleCorpus;
  const update = (dim: keyof RuleScopeInput, val: string) => setForm(c => ({ ...c, [dim]: val }));

  async function resolveRules(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const payload = await requestRules(form);
      const normalized = normalizeRuleResolution(payload, activeCorpus?.meta);
      if (!normalized) throw new Error('规则服务返回了无法识别的结果');
      setResult(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : '规则服务暂时不可用');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="section rules-section" id="rules" aria-labelledby="rules-title">
      <div className="section-heading">
        <div><span className="eyebrow">五维赛事规则解析器</span><h2 id="rules-title">五个维度同时匹配，规则才可进入项目</h2></div>
        <p>按届次、组别、赛区、赛道与阶段匹配来源快照；五维不匹配时标为未知，停止套用。</p>
      </div>
      {activeCorpus && (
        <aside className="rule-scope-banner" aria-label="规则快照使用边界">
          <div><strong>当前证据快照</strong><span>{activeCorpus.meta.snapshot.edition} · {activeCorpus.meta.snapshot.group} · 核验于 {activeCorpus.meta.snapshot.verified_at}</span></div>
          <p>历史核验快照。正式提交前，请重新核对当前项目适用的官方通知及补充文件。</p>
        </aside>
      )}
      {activeCorpus && (
        <aside className="rule-scope-banner" aria-label="新届次官方通知核验">
          <div><strong>{activeCorpus.update.title}</strong><span>{activeCorpus.update.documentNumber} · 署期 {activeCorpus.update.signedDate} · 核验 {activeCorpus.update.verifiedAt}</span><a href={activeCorpus.update.source} target="_blank" rel="noreferrer">{activeCorpus.update.sourceLabel}</a></div>
          <div><ul>{activeCorpus.update.highlights.map(item => <li key={item}>{item}</li>)}</ul><p>{activeCorpus.update.boundary}</p><p>最近核查记录（{activeCorpus.update.lastAttempt.date}）显示，{activeCorpus.update.lastAttempt.result} 本次尝试不等于完整规则重新核验。</p></div>
        </aside>
      )}
      <div className="rule-workbench">
        <form className="rule-form" onSubmit={resolveRules} aria-busy={loading}>
          <div className="rule-form-grid">
            {([['edition', '届次'], ['group', '组别'], ['region', '赛区'], ['track', '赛道'], ['stage', '阶段']] as const).map(([k, label]) => (
              <label key={k}><span>{label}</span><input required value={form[k]} onChange={e => update(k, e.target.value)} /></label>
            ))}
          </div>
          <button className="primary-button" type="submit" disabled={loading}>{loading ? '正在核对五维范围…' : '解析适用规则'}</button>
          <p>仅采用五维精确匹配的规则。</p>
        </form>
        <div className="rule-result" aria-live="polite" aria-busy={loading}>
          {!result && !error && !loading && <div className="rule-placeholder"><span className="empty-mark">5D</span><h3>等待五维核对</h3><p>当前收录 1 个来源、10 条规则。点击解析后才判断是否适用。</p></div>}
          {loading && <div className="rule-placeholder" role="status"><span className="empty-mark">…</span><h3>正在逐维匹配</h3><p>规则缺口将保持为未知，不会自动推断。</p></div>}
          {error && !loading && <div className="rule-placeholder" role="alert"><span className="empty-mark">!</span><h3>暂时无法解析规则</h3><p>{error}。输入仍保留，可直接重试。</p></div>}
          {result && !loading && !error && <>
            <div className={`rule-resolution-head ${result.blocking ? 'blocked' : 'matched'}`}>
              <div><span>{result.match === 'exact' ? '五维范围已匹配' : '没有适用快照'}</span><h3>{result.match === 'exact' ? `找到 ${result.rules.length} 条有来源规则` : '规则未知，停止套用'}</h3></div>
              <strong>{result.blocking ? '阻断' : '精确匹配'}</strong>
            </div>
            <dl className="resolved-scope">
              {([['edition', '届次'], ['group', '组别'], ['region', '赛区'], ['track', '赛道'], ['stage', '阶段']] as const).map(([k, label]) => (
                <div key={k}><dt>{label}</dt><dd>{result.requested[k]}</dd></div>
              ))}
            </dl>
            {result.rules.length > 0 && <div className="resolved-rules">{result.rules.map(rule => <article key={rule.id} className={rule.severity === 'disqualifying' ? 'disqualifying' : 'hard'}><div><span>{RULE_TYPE_LABELS[rule.ruleType] ?? '其他规则'}</span><strong>{rule.severity === 'disqualifying' ? '违规可取消资格' : '硬规则'}</strong></div><p>{rule.rule}</p><small>{rule.sourceTitle} · 发布 {rule.publishedDate} · 核验 {rule.verifiedAt}</small></article>)}</div>}
            {result.unknowns.length > 0 && <div className="rule-unknowns"><h4>仍需核验</h4><ul>{result.unknowns.map(item => <li key={item}>{item}</li>)}</ul></div>}
            {result.sources.length > 0 && <div className="rule-source-ledger"><h4>来源证据</h4>{result.sources.map(src => <article key={src.id}><div><strong>{src.title}</strong><span>{src.authorityName}</span></div><p>来源校验指纹 {src.sha256.slice(0, 16)}…</p><a href={src.url} target="_blank" rel="noreferrer">打开公开原始来源（新窗口） <span aria-hidden="true">↗</span></a></article>)}</div>}
            <p className="rule-contract-note">规则语料快照 {result.sourceRawSha256.slice(0, 12)}… · 核验日期 {result.snapshotVerifiedAt}</p>
          </>}
        </div>
      </div>
    </section>
  );
}

export default RuleWorkbench;
