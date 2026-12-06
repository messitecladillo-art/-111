import { questionnaireIssues, type DesignQuestion, type Questionnaire } from '../questionnaire.ts';
import { hash32, seededRandom, SILICON_LIMITS, type Persona, type PersonaAttribute } from './persona.ts';

/** `{情境}` in question text is replaced by the active scenario; `{Q1}` pipes this persona's earlier answer to Q1. */
export const SCENARIO_TOKEN = '{情境}';
export type Scenario = { id: string; label: string; text: string };
export type Engine = 'demo' | 'model';
export type Memory = 'carry' | 'independent';
export type RunSettings = { engine: Engine; memory: Memory; shuffleOptions: boolean; scenarios: Scenario[]; models: string[] };
export type AnswerValue = string | string[] | number | null;
export type SiliconAnswer = { questionId: string; value: AnswerValue; shown: boolean; refused: boolean; unclear: string };
export type SiliconResponse = { personaId: string; scenarioId: string; model: string; status: 'ok' | 'failed' | 'outcome_unknown'; answers: SiliconAnswer[]; error?: string; provenanceWarning?: string };
export type SiliconRun = {
  schema: 'silicon-run/v1'; classification: 'simulated'; id: string; createdAt: string; engine: Engine; provenanceWarning?: string;
  status?: 'ready' | 'failed' | 'cancelled' | 'outcome_unknown';
  questionnaire: { title: string; fingerprint: string; questions: number };
  attributes: PersonaAttribute[]; personas: Persona[]; settings: RunSettings; responses: SiliconResponse[]; notes: string[];
};
export const SILICON_PROVENANCE = 'evix_synthetic_reference_benchmark';
export const SYNTHETIC_NOTICE = SILICON_PROVENANCE + '：本记录属于模拟问卷预测试，不能作为真人受访记录或正式调查数据。';

/** Older simulated receipts carry only classification. Give their exports the same provenance boundary. */
export function siliconProvenance(value: unknown): string {
  return typeof value === 'string' && value.startsWith(SILICON_PROVENANCE) && value.length <= 400
    ? value : SYNTHETIC_NOTICE;
}

export const DEMO_MODEL = '本地预测试推演';
export const NO_SCENARIO: Scenario = { id: 'base', label: '基准', text: '' };

const PIPE = /\{([A-Za-z][A-Za-z0-9_]{0,31})\}/g;

/** Placeholders that cannot be resolved in order are reported before any run. */
export function placeholderIssues(design: Questionnaire, scenarios: Scenario[]): string[] {
  const issues: string[] = [];
  const order = new Map(design.questions.map((q, i) => [q.variable.toLowerCase(), i]));
  design.questions.forEach((q, i) => {
    for (const match of q.text.matchAll(PIPE)) {
      const at = order.get(match[1].toLowerCase());
      if (at === undefined) issues.push(`第 ${i + 1} 题引用了不存在的变量“${match[1]}”。`);
      else if (at >= i) issues.push(`第 ${i + 1} 题引用的变量“${match[1]}”不在它之前，无法传递前序答案。`);
    }
  });
  const usesScenario = design.questions.some(q => q.text.includes(SCENARIO_TOKEN));
  const real = scenarios.filter(s => s.id !== NO_SCENARIO.id);
  if (real.length && !usesScenario) issues.push('设置了情境，但没有题干包含情境占位词，各情境的问题将完全相同。');
  if (usesScenario && !real.length) issues.push('题干包含情境占位词，但尚未设置情境；运行时将以空白替换。');
  if (real.length > SILICON_LIMITS.scenarios) issues.push(`情境最多 ${SILICON_LIMITS.scenarios} 个。`);
  if (real.some(s => !s.label.trim() || !s.text.trim())) issues.push('每个情境都需要名称和替换文字。');
  return issues;
}

export function answerLabel(question: DesignQuestion, value: AnswerValue): string {
  if (value === null) return '（未作答）';
  if (question.type === 'single') return question.choices.find(c => c.code === value)?.label || String(value);
  if (question.type === 'multi') return (Array.isArray(value) ? value : [String(value)]).map(code => question.choices.find(c => c.code === code)?.label || code).join('、');
  return String(value);
}

/** Render question text for one persona: scenario substitution, then piping of earlier answers. */
export function renderQuestionText(design: Questionnaire, question: DesignQuestion, scenario: Scenario, answers: Map<string, SiliconAnswer>): string {
  const byVariable = new Map(design.questions.map(q => [q.variable.toLowerCase(), q]));
  return question.text.split(SCENARIO_TOKEN).join(scenario.text).replace(PIPE, (whole, variable: string) => {
    const source = byVariable.get(variable.toLowerCase());
    if (!source) return whole;
    const answer = answers.get(source.id);
    return answer && answer.shown && !answer.refused ? answerLabel(source, answer.value) : '（未作答）';
  });
}

/** Routing mirrors the studio's rule: a conditional question shows only when its visible parent answered a listed code. */
export function isShown(question: DesignQuestion, answers: Map<string, SiliconAnswer>): boolean {
  if (!question.condition) return true;
  const parent = answers.get(question.condition.questionId);
  if (!parent || !parent.shown || parent.refused || parent.value === null) return false;
  const codes = Array.isArray(parent.value) ? parent.value : [String(parent.value)];
  return codes.some(code => question.condition!.codes.includes(code));
}

export function designFingerprint(design: Questionnaire): string {
  const text = JSON.stringify(design.questions.map(q => [q.id, q.variable, q.text, q.type, q.choices, q.min, q.max, q.condition]));
  return hash32(text).toString(16).padStart(8, '0') + hash32(design.title + text.length).toString(16).padStart(8, '0');
}

/**
 * Offline demo engine. Answers are seeded pseudo-random values with persona-consistent tilts so the
 * full workflow (routing, piping, scenarios, charts, checks) can be rehearsed without a model or key.
 * They describe nobody: the tilts are arbitrary and must never be read as a finding.
 */
export function demoRun(design: Questionnaire, attributes: PersonaAttribute[], personas: Persona[], settings: RunSettings, now = new Date()): SiliconRun {
  const scenarios = settings.scenarios.length ? settings.scenarios : [NO_SCENARIO];
  const staticIssues = questionnaireIssues(design);
  const responses: SiliconResponse[] = [];
  for (const persona of personas) for (const scenario of scenarios) {
    const answers = new Map<string, SiliconAnswer>();
    let carried = 0;
    for (const question of design.questions) {
      const shown = isShown(question, answers);
      if (!shown) { answers.set(question.id, { questionId: question.id, value: null, shown: false, refused: false, unclear: '' }); continue; }
      const rng = seededRandom(hash32(`${persona.id}|${scenario.id}|${question.id}`));
      // A stable stance per persona and construct, nudged by each trait and by the scenario.
      const construct = question.construct.trim() || question.id;
      let stance = hash32(`${persona.id}|${construct}`) / 4294967296 * 2 - 1;
      for (const a of attributes) stance += (hash32(`${question.id}|${a.key}|${persona.traits[a.key] ?? ''}`) / 4294967296 - 0.5) * 0.7;
      if (scenario.id !== NO_SCENARIO.id) stance += (hash32(`${question.id}|${scenario.id}`) / 4294967296 - 0.5) * 0.8;
      if (settings.memory === 'carry') stance = stance * 0.75 + carried * 0.25;
      stance = Math.max(-1, Math.min(1, stance + (rng() - 0.5) * 0.5));
      const flagged = staticIssues.some(i => i.questionId === question.id && i.level === 'blocker');
      const unclear = flagged && rng() < 0.45 ? '此题存在结构阻断项，模拟受访者无法确定如何作答。' : '';
      const refused = !question.required && rng() < 0.03;
      const attentionMatched = !refused ? matchAttentionTarget(question, persona) : null;
      const traitMatched = !refused && attentionMatched === null ? matchTraitChoice(question, persona) : null;
      const value = refused ? null : (attentionMatched ?? traitMatched ?? demoValue(question, stance, rng, persona, attributes, scenario));
      answers.set(question.id, { questionId: question.id, value, shown: true, refused, unclear });
      carried = stance;
    }
    responses.push({ personaId: persona.id, scenarioId: scenario.id, model: DEMO_MODEL, status: 'ok', answers: design.questions.map(q => answers.get(q.id)!) });
  }
  return {
    schema: 'silicon-run/v1', classification: 'simulated', id: `demo-${hash32(designFingerprint(design) + personas.length + now.toISOString()).toString(16)}`,
    createdAt: now.toISOString(), engine: 'demo', provenanceWarning: SYNTHETIC_NOTICE, questionnaire: { title: design.title, fingerprint: designFingerprint(design), questions: design.questions.length },
    attributes, personas, settings: { ...settings, scenarios, models: [DEMO_MODEL] }, responses,
    notes: ['本地预测试推演生成的随机可复现答案，仅用于走查问卷逻辑、界面与分析流程；不代表任何真实人群，不能作为预测试结论或正式调查数据。'],
  };
}

function normalizeAgeRange(raw: string): [number, number] | null {
  const pair = raw.match(/(\d{2})\s*[–—\-~至]\s*(\d{2})/u);
  if (pair) return [Number(pair[1]), Number(pair[2])];
  const singleNum = raw.match(/(\d{2})/u);
  if (singleNum) {
    const n = Number(singleNum[1]);
    return /以上|及/u.test(raw) ? [n, 120] : /以下/u.test(raw) ? [0, n] : [n, n];
  }
  return null;
}

function matchTraitChoice(question: DesignQuestion, persona: Persona): AnswerValue | null {
  if (question.type !== 'single' || !question.choices.length) return null;
  const stem = `${question.variable} ${question.construct} ${question.text}`;
  const choices = question.choices;

  // 1) Gender matching
  const gender = persona.traits.gender?.trim();
  if (gender && /性别|男女/u.test(stem)) {
    const hit = choices.find(c => c.label.includes(gender));
    if (hit) return hit.code;
  }

  // 2) Age bracket matching (avoid e.g. 18-24 persona answering 46-59)
  const ageRaw = persona.traits.age?.trim();
  if (ageRaw && /年龄|岁数/u.test(stem)) {
    const pRange = normalizeAgeRange(ageRaw);
    if (pRange) {
      const pMid = (pRange[0] + Math.min(95, pRange[1])) / 2;
      const hit = choices.find(c => {
        const cRange = normalizeAgeRange(c.label);
        return cRange ? pMid >= cRange[0] && pMid <= cRange[1] : false;
      });
      if (hit) return hit.code;
    }
  }

  // 3) Exact/substring overlap for status/occupation/grade/group background items
  if (question.purpose === 'background') {
    const vals = Object.values(persona.traits).map(v => v.trim()).filter(v => v.length >= 2);
    for (const v of vals) {
      const hit = choices.find(c => c.label.includes(v) || v.includes(c.label));
      if (hit) return hit.code;
    }
  }

  return null;
}

const ATTENTION_TARGET_RE = /(?:请直接选择|请直接选|请选择|请勾选|勾选)\s*(?:数字|选项|分值)?\s*[“"「'（(]?\s*([1-9])\s*[”"」'）)]?(?![项个种条类次])/u;

function matchAttentionTarget(question: DesignQuestion, persona: Persona): AnswerValue | null {
  const match = ATTENTION_TARGET_RE.exec(question.text);
  if (!match) return null;
  const attentive = hash32(`${persona.id}|attentive`) % 20 !== 0;
  if (!attentive) return null;
  const target = Number(match[1]);
  if (question.type === 'likert' || question.type === 'number') {
    const min = question.min ?? (question.type === 'likert' ? 1 : 0);
    const max = question.max ?? (question.type === 'likert' ? 5 : Math.max(min + 10, 100));
    return target >= min && target <= max ? target : null;
  }
  if (question.type === 'single') {
    const hit = question.choices.find(c => c.code === String(target));
    return hit ? hit.code : null;
  }
  return null;
}

function isNominalSingle(question: DesignQuestion): boolean {
  if (question.type !== 'single' || question.choices.length < 3) return false;
  const labels = question.choices.map(c => c.label.trim());
  if (labels.filter(l => /\d/u.test(l)).length >= 2) return false;
  const ordinalCue = /(?:非常|比较|一般|中立|偶尔|经常|总是|从不|从未|很少|喜欢|理应如此|无所谓|忍受|满意|同意|支持|愿意|高频|中频|低频|深度|轻度|重度|尚未使用|未用过|暂停)/u;
  if (labels.filter(l => ordinalCue.test(l)).length >= 2) return false;
  return true;
}

function pickNominalChoice(
  question: DesignQuestion,
  persona: Persona,
  attributes: PersonaAttribute[],
  scenario: Scenario,
  rng: () => number,
): string | null {
  const codes = question.choices.map(c => c.code).filter(Boolean);
  if (!codes.length) return null;
  let bestCode = codes[0];
  let bestScore = -Infinity;
  for (const code of codes) {
    let score = hash32(`${persona.id}|${question.id}|${code}`) / 4294967296;
    for (const a of attributes) {
      score += (hash32(`${question.id}|${a.key}|${persona.traits[a.key] ?? ''}|${code}`) / 4294967296) * 0.45;
    }
    if (scenario.id !== NO_SCENARIO.id) {
      score += (hash32(`${question.id}|${scenario.id}|${code}`) / 4294967296) * 0.35;
    }
    score += rng() * 0.2;
    if (score > bestScore) {
      bestScore = score;
      bestCode = code;
    }
  }
  return bestCode;
}

function demoValue(
  question: DesignQuestion,
  stance: number,
  rng: () => number,
  persona?: Persona,
  attributes: PersonaAttribute[] = [],
  scenario: Scenario = NO_SCENARIO,
): AnswerValue {
  const unit = (stance + 1) / 2;
  if (question.type === 'single' || question.type === 'multi') {
    const codes = question.choices.map(c => c.code).filter(Boolean);
    if (!codes.length) return null;
    if (question.type === 'single' && persona && isNominalSingle(question)) {
      return pickNominalChoice(question, persona, attributes, scenario, rng);
    }
    const pick = () => codes[Math.min(codes.length - 1, Math.max(0, Math.floor((unit * 0.7 + rng() * 0.3) * codes.length)))];
    if (question.type === 'single') return pick();
    const chosen = new Set<string>([pick()]);
    const extra = Math.floor(rng() * Math.min(3, codes.length));
    for (let i = 0; i < extra; i++) chosen.add(codes[Math.floor(rng() * codes.length)]);
    return codes.filter(code => chosen.has(code));
  }
  if (question.type === 'likert') {
    const min = question.min ?? 1, max = question.max ?? 5;
    const val = Math.max(min, Math.min(max, Math.round(min + (unit * 0.8 + rng() * 0.2) * (max - min))));
    return question.reverse ? max + min - val : val;
  }
  if (question.type === 'number') {
    const min = question.min ?? 0, max = question.max ?? Math.max(min + 10, 100);
    return Math.round(min + (unit * 0.6 + rng() * 0.4) * (max - min));
  }
  const tone = stance > 0.25 ? '总体顺利' : stance < -0.25 ? '遇到了一些阻碍' : '感受一般';
  return `预测试模拟反馈显示，这位受访者${tone}。`;
}

/** Normalize answers returned by a model against the questionnaire; anything outside the item's options is dropped. */
export function normalizeModelAnswer(question: DesignQuestion, raw: unknown): { value: AnswerValue; valid: boolean } {
  if (raw === null || raw === undefined || raw === '') return { value: null, valid: true };
  const codes = question.choices.map(c => c.code);
  if (question.type === 'single') return codes.includes(String(raw)) ? { value: String(raw), valid: true } : { value: null, valid: false };
  if (question.type === 'multi') {
    const list = (Array.isArray(raw) ? raw : [raw]).map(String);
    const kept = codes.filter(code => list.includes(code));
    return { value: kept.length ? kept : null, valid: kept.length === new Set(list).size };
  }
  if (question.type === 'likert' || question.type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(n)) return { value: null, valid: false };
    const min = question.min ?? -Infinity, max = question.max ?? Infinity;
    if (n < min || n > max || (question.type === 'likert' && !Number.isInteger(n))) return { value: null, valid: false };
    return { value: n, valid: true };
  }
  return { value: String(raw).slice(0, 500), valid: true };
}

/** Estimated number of model calls a run needs; independent mode asks one question per call. */
export function estimateCalls(design: Questionnaire, personas: number, settings: RunSettings): number {
  const scenarios = Math.max(1, settings.scenarios.length), models = Math.max(1, settings.models.length);
  return personas * scenarios * models * (settings.memory === 'independent' ? Math.max(1, design.questions.length) : 1);
}

/** What a model-backed run sends to the server; the server owns prompts, providers and limits. */
export type SiliconRunRequest = { design: Questionnaire; attributes: PersonaAttribute[]; personas: Persona[]; settings: RunSettings; idempotencyKey: string };
export type RunProgress = { done: number; total: number };
