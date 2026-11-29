export type EvidenceState = 'missing' | 'documented' | 'proposed';
export type DefenseDraft = {
  answer: string;
  evidence: string;
  boundary: string;
  nextStep: string;
  owner: string;
  evidenceState: EvidenceState;
};

export const EMPTY_DEFENSE_DRAFT: DefenseDraft = {
  answer: '',
  evidence: '',
  boundary: '',
  nextStep: '',
  owner: '',
  evidenceState: 'missing',
};

export const DEFENSE_FIELDS = [
  { id: 'answer', label: '直接回应', placeholder: '先回答被问到的具体问题，不自动补写结果。' },
  {
    id: 'evidence',
    label: '证据定位',
    placeholder: '填写真实文件、页码、表号或记录编号；没有证据就明确写“尚无”。',
  },
  { id: 'boundary', label: '适用边界与影响', placeholder: '结论适用于谁？这个限制会影响哪项判断？' },
  { id: 'nextStep', label: '下一步核验或修复', placeholder: '写明待做动作；不要把未来计划写成已完成。' },
  {
    id: 'owner',
    label: '主答与备份角色',
    placeholder: '例如由设计负责人主答、数据负责人补充（无需真实姓名）。',
  },
] as const;

// Scaffolds are prompts, not generated answers or evidence verification.
export const DEFENSE_SCAFFOLDS: Record<EvidenceState, { title: string; steps: readonly string[] }> = {
  missing: {
    title: '证据暂缺时先说明能回答到哪里',
    steps: [
      '直接指出哪一项判断暂时无法确认，不补写数据、访谈或效果。',
      '把现有结论缩小到证据实际支持的范围，说明缺口影响。',
      '提出尚待执行的核验动作、负责角色和完成标准。',
    ],
  },
  documented: {
    title: '已有记录时先定位再解释',
    steps: [
      '先回答具体问题，再指出可打开的文件版本、页码或表号。',
      '说明统计口径、实际完成的步骤和仍存在的限制。',
      '请另一位成员复核记录与回答是否一致；有记录不等于已验证。',
    ],
  },
  proposed: {
    title: '尚未执行时用未来式讲清计划',
    steps: [
      '明确这是准备实施的方案，不称为已调查、已采纳或已见效。',
      '说明拟解决的问题、计划方法、负责角色和资源条件。',
      '说明将收集什么证据、如何判断继续或调整；未知效果保持未知。',
    ],
  },
};

export const REBUTTAL_RISK_RULE_CODES = Object.freeze([
  'causal_overreach',
  'or_as_probability_multiple',
  'unweighted_convenience_extrapolation',
  'nonsignificant_variable_endorsement',
] as const);

export const REBUTTAL_CAUTION_RULE_CODES = Object.freeze([
  'undocumented_evidence_state',
  'statistical_single_metric_caution',
  'sampling_representativeness_caution',
] as const);

export type RebuttalRiskRuleCode = (typeof REBUTTAL_RISK_RULE_CODES)[number];
export type RebuttalCautionRuleCode = (typeof REBUTTAL_CAUTION_RULE_CODES)[number];
export type RebuttalRuleCode = RebuttalRiskRuleCode | RebuttalCautionRuleCode;

export type RebuttalRiskMeta = {
  code: RebuttalRiskRuleCode;
  severity: 'error';
  title: string;
  remediation: string;
};

export const REBUTTAL_RISK_CATALOG: Readonly<Record<RebuttalRiskRuleCode, RebuttalRiskMeta>> = Object.freeze({
  causal_overreach: {
    code: 'causal_overreach',
    severity: 'error',
    title: '横截面数据强因果越界',
    remediation:
      '单期横截面观测仅支持条件统计关联或正向预测，请改述为“显著正向关联”或“伴随更高水平”，切勿宣称严格证明因果或彻底消除内生性。',
  },
  or_as_probability_multiple: {
    code: 'or_as_probability_multiple',
    severity: 'error',
    title: '优势比误读为发生概率倍数',
    remediation:
      '优势比 OR 是发生优势之比而非概率直接倍增，请改述为“发生优势为参照组的相应倍数”或补充平均边际效应百分点变化。',
  },
  unweighted_convenience_extrapolation: {
    code: 'unweighted_convenience_extrapolation',
    severity: 'error',
    title: '便利或未加权样本直接外推总体份额',
    remediation:
      '非概率或未加权样本占比不等于总体市场份额，请将结论限定在有效受访样本内，或补充统计年鉴事后分层加权校准依据。',
  },
  nonsignificant_variable_endorsement: {
    code: 'nonsignificant_variable_endorsement',
    severity: 'error',
    title: '非显著变量强行背书为核心改进靶点',
    remediation:
      '统计检验不显著（p >= 0.05）的维度缺乏实证弹性支撑，请从核心改造靶点中剔除并转向显著高弹性触点，避免盲目追加预算。',
  },
});

export type DefenseRiskItem = {
  code: RebuttalRuleCode;
  severity: 'error' | 'warning';
  cardId: string;
  fields: string[];
  message: string;
  remediation: string;
};

export type DefenseDraftReviewResult = {
  missing: string[];
  warnings: string[];
  risks: DefenseRiskItem[];
  errorCodes: RebuttalRiskRuleCode[];
  clean: boolean;
  status: 'incomplete' | 'needs_human_review';
  verified: false;
};

export type DefenseRebuttalAuditEntry = DefenseDraftReviewResult & {
  cardId: string;
  evidenceState: EvidenceState;
  isStructuredDraft: boolean;
};

export type DefenseRebuttalAuditResult = {
  schema: 'defense-rebuttal-audit/v1';
  totalReviewed: number;
  clean: boolean;
  passed: boolean;
  verified: false;
  status: 'risk_detected' | 'incomplete' | 'needs_human_review';
  errorCount: number;
  warningCount: number;
  missingFields: string[];
  riskCodes: RebuttalRuleCode[];
  errorCodes: RebuttalRiskRuleCode[];
  riskCountsByCode: Record<RebuttalRiskRuleCode, number>;
  risks: DefenseRiskItem[];
  warnings: string[];
  entries: DefenseRebuttalAuditEntry[];
};

const STATISTICAL_CAUTION_RE = /R[²2]|R\^2|信度|效度|稳健/u;
const SAMPLING_CAUTION_RE = /代表性|加权|异常值/u;

const CAUSAL_NEGATION_CLEAN_RE =
  /(?:不|未|并非|而非|不能|不得|不可|无法|难以|不等于|不等同于|切勿|严禁|杜绝|避免)[^。；，,！？!?\n]{0,16}(?:导致|决定|直接驱动|证明(?:了)?(?:二者)?因果|消除(?:了)?(?:全部|未观测)?内生性|引起)/gu;
const CAUSAL_DECISION_NOUN_CLEAN_RE = /(?:做|作出|做出|扩面|立项|投放|推广|采购|采纳)决定/gu;
const EXPERIMENT_DESIGN_EXEMPT_RE = /随机对照(?:试验|实验)?|\bRCT\b|双重差分|\bDID\b/iu;
const CAUSAL_HIT_RE =
  /导致|直接驱动|决定(?!(?:是否|采纳|扩面|投入|立项|方案))|(?:严格|充分)?证明(?:了)?[^。；，,！？!?\n]{0,8}因果|彻底消除(?:了)?[^。；，,！？!?\n]{0,8}内生性|(?:显著|必然)引起/u;

const OR_TOKEN_RE = /\bOR\b|优势比|发生比|比值比/iu;
const OR_NEGATION_CLEAN_RE =
  /(?:不等于|并非|而非|不是|不能读作|不可误读为|避免误读为|不等同于|切勿当成|绝非)[^。；，,！？!?\n]{0,20}(?:概率|可能性|几率)[^。；，,！？!?\n]{0,14}(?:倍|翻倍)?/gu;
const OR_PROB_MULTIPLE_HIT_RE =
  /(?:概率|可能性|几率)[^。；！？!?\n]{0,16}(?:是|为|提高|增加|高出|达到|翻|扩大|提升)[^。；！？!?\n]{0,10}[0-9０-９.]+\s*倍|(?:概率|可能性|几率)(?:直接)?翻倍/u;

const EXTRAP_NEGATION_CLEAN_RE =
  /(?:不能|不可|不得|不宜|不直接|切勿|严禁|避免|未|绝不|不等于|不等同于)[^。；，,！？!?\n]{0,18}(?:外推|等同于总体|等同于全市|等同于全国|代表总体|代表全市|代表全国|市场份额|总体规模|市场规模|总体渗透率)/gu;
const EXTRAP_WEIGHTED_CLEAN_RE =
  /(?:事后分层加权|配额加权校准|统计年鉴加权|年鉴基准加权)[^。；\n]{0,20}(?:外推|推算|校准)/gu;
const RAW_EXTRAPOLATION_HIT_RE =
  /(?:便利样本|方便样本|线上样本|网络样本|未加权样本|无权样本|样本占比|受访者占比|配额子样本)[^。；！？!?\n]{0,20}(?:直接外推|外推至总体|外推为总体|外推全市|外推全国|代表全市|代表全国|代表总体|即为总体|等于总体|等于市场份额|等同于全市|等同于全国|推算总体|推算市场规模)|(?:据此|直接|按样本比例)(?:外推|推算|折算)(?:全市|全国|全行业|总体)(?:市场份额|总体规模|市场规模|总体渗透率|消费总额)/u;

const NONSIG_SIGNAL_RE =
  /(?:\bp\s*(?:>=|>|＞|≥)\s*0\.05\b|\bp\s*=\s*0\.(?:0[5-9]|[1-9]\d*)\b|(?:统计上|在统计上|检验结果)?(?:并|均|尚)?不显著|未达显著|未通过显著性检验|无统计显著性|置信区间(?:跨零|包含\s*0|含零))/iu;
const NONSIG_RESTRAINT_CLEAN_RE =
  /(?:不作为|不列为|不纳入|剔除出?|排除在?|严禁作为|不得作为|不得列为|不宜作为|暂缓|放弃|严控(?:盲目|过度)?(?:追加|投入)|避免(?:盲目|无效|过度)(?:投入|扩投|追加)|零盲目扩投|维持(?:基础|卫生)?基线|不予(?:优先|追加|扩投|纳入)|不强行(?:配置|追加|背书|纳入)|无需额外追加)[^。；！？!?\n]{0,22}/gu;
const NONSIG_MECHANISM_ONLY_RE = /完全中介|中介传导|遮掩效应/u;
const NONSIG_ENDORSEMENT_HIT_RE =
  /(?:作为|列为|定为|设为|纳入|仍作为|继续作为|依然作为|强行作为)[^。；\n]{0,14}(?:核心|重点|首要|关键|优先|主要)(?:改进|优化|提升|干预|投入|改造|建设|发力|攻坚|推广)?(?:靶点|方向|目标|举措|抓手|杠杆|重点|策略)|(?:仍|继续|坚持|依然|仍旧|据此)(?:重点|大力|优先|大规模|全面|追加|加大|持续){1,3}(?:投入|改进|推广|改造|扩面|补贴|预算|干预|建设)|(?:但|却)[^。；\n]{0,12}(?:重点|大力|优先|大规模|追加|加大){1,2}(?:预算|投入|补贴|推广|扩面)|强行(?:背书|纳入|列为|推广|追加预算)/u;

function hasCausalOverreach(text: string): boolean {
  if (!text) return false;
  if (EXPERIMENT_DESIGN_EXEMPT_RE.test(text) && !/横截面|便利样本|问卷调查/u.test(text)) return false;
  const cleaned = text.replace(CAUSAL_NEGATION_CLEAN_RE, '').replace(CAUSAL_DECISION_NOUN_CLEAN_RE, '');
  return CAUSAL_HIT_RE.test(cleaned);
}

function hasOrAsProbabilityMultiple(text: string): boolean {
  if (!text || !OR_TOKEN_RE.test(text)) return false;
  const cleaned = text.replace(OR_NEGATION_CLEAN_RE, '');
  return OR_PROB_MULTIPLE_HIT_RE.test(cleaned);
}

function hasUnweightedConvenienceExtrapolation(text: string): boolean {
  if (!text) return false;
  const cleaned = text.replace(EXTRAP_NEGATION_CLEAN_RE, '').replace(EXTRAP_WEIGHTED_CLEAN_RE, '');
  return RAW_EXTRAPOLATION_HIT_RE.test(cleaned);
}

function hasNonsignificantVariableEndorsement(text: string): boolean {
  if (!text || !NONSIG_SIGNAL_RE.test(text)) return false;
  const cleaned = text.replace(NONSIG_RESTRAINT_CLEAN_RE, '');
  if (!NONSIG_ENDORSEMENT_HIT_RE.test(cleaned)) return false;
  if (NONSIG_MECHANISM_ONLY_RE.test(cleaned) && !/仍|依然|强行|继续/u.test(cleaned)) return false;
  return true;
}

function evaluateDraftInternal(
  fieldValues: Record<(typeof DEFENSE_FIELDS)[number]['id'], string>,
  evidenceState: EvidenceState,
  isStructured: boolean,
  cardId: string,
): DefenseRebuttalAuditEntry {
  const missing = isStructured
    ? DEFENSE_FIELDS.filter(field => !fieldValues[field.id].trim()).map(field => field.label)
    : Object.values(fieldValues).some(v => v.trim().length > 0)
      ? []
      : ['直接回应'];

  const warnings: string[] = [];
  const risks: DefenseRiskItem[] = [];

  if (isStructured && evidenceState !== 'documented') {
    const evMsg =
      evidenceState === 'proposed'
        ? '当前依据仅为计划，不得说成已调查、已验证或已采纳。'
        : '当前缺少证据。明确不能回答到哪里，再安排补证。';
    warnings.push(evMsg);
    risks.push({
      code: 'undocumented_evidence_state',
      severity: 'warning',
      cardId,
      fields: ['证据定位'],
      message: evMsg,
      remediation: DEFENSE_SCAFFOLDS[evidenceState].steps[0],
    });
  }

  const matchPred = (pred: (text: string) => boolean): string[] =>
    DEFENSE_FIELDS.filter(field => field.id !== 'owner' && pred(fieldValues[field.id])).map(field => field.label);

  const statistical = matchPred(text => STATISTICAL_CAUTION_RE.test(text));
  const sampling = matchPred(text => SAMPLING_CAUTION_RE.test(text));

  if (statistical.length) {
    const msgStat = `“${statistical.join('、')}”出现拟合或信效度相关表述，请人工核查是否误把单个指标当作整体有效或稳健的证明。提示也可能命中否定句。`;
    warnings.push(msgStat);
    risks.push({
      code: 'statistical_single_metric_caution',
      severity: 'warning',
      cardId,
      fields: statistical,
      message: msgStat,
      remediation: '请结合残差诊断、区分效度与多模型对比综合阐述，不以单一拟合优度背书全局稳健性。',
    });
  }

  if (sampling.length) {
    const msgSamp = `“${sampling.join('、')}”出现代表性或修正相关表述，请核对实际入样机制、修正依据和未解决的偏差。提示也可能命中否定句。`;
    warnings.push(msgSamp);
    risks.push({
      code: 'sampling_representativeness_caution',
      severity: 'warning',
      cardId,
      fields: sampling,
      message: msgSamp,
      remediation: '请明确抽样框边界、无应答偏差方向与事后分层权重敏感性区间。',
    });
  }

  const causalOverreach = matchPred(hasCausalOverreach);
  if (causalOverreach.length) {
    const msgCausal = `“${causalOverreach.join('、')}”出现横截面强因果措辞（如“导致”“决定”或“直接驱动”），单期横截面观测仅支持条件统计关联，建议改述为“显著正向关联”或“伴随更高水平”。`;
    warnings.push(msgCausal);
    risks.push({
      code: 'causal_overreach',
      severity: 'error',
      cardId,
      fields: causalOverreach,
      message: msgCausal,
      remediation: REBUTTAL_RISK_CATALOG.causal_overreach.remediation,
    });
  }

  const orAsProb = matchPred(hasOrAsProbabilityMultiple);
  if (orAsProb.length) {
    const msgOr = `“${orAsProb.join('、')}”将优势比（OR）表述为概率倍数；OR 是发生优势之比而非概率直接倍增，建议改述为“发生优势为参照组的相应倍数”或补充平均边际效应百分点变化。`;
    warnings.push(msgOr);
    risks.push({
      code: 'or_as_probability_multiple',
      severity: 'error',
      cardId,
      fields: orAsProb,
      message: msgOr,
      remediation: REBUTTAL_RISK_CATALOG.or_as_probability_multiple.remediation,
    });
  }

  const rawExtrapolation = matchPred(hasUnweightedConvenienceExtrapolation);
  if (rawExtrapolation.length) {
    const msgExtrap = `“${rawExtrapolation.join('、')}”出现无权或便利样本直接外推总体的表述；非概率或未加权样本占比不等于总体市场份额，请将结论限定在有效样本内或说明统计年鉴事后分层加权校准依据。`;
    warnings.push(msgExtrap);
    risks.push({
      code: 'unweighted_convenience_extrapolation',
      severity: 'error',
      cardId,
      fields: rawExtrapolation,
      message: msgExtrap,
      remediation: REBUTTAL_RISK_CATALOG.unweighted_convenience_extrapolation.remediation,
    });
  }

  let nonsigFields = matchPred(hasNonsignificantVariableEndorsement);
  if (!nonsigFields.length) {
    const combinedNonOwner = DEFENSE_FIELDS.filter(f => f.id !== 'owner' && fieldValues[f.id].trim())
      .map(f => fieldValues[f.id])
      .join('。');
    if (hasNonsignificantVariableEndorsement(combinedNonOwner)) {
      const populated = DEFENSE_FIELDS.filter(f => f.id !== 'owner' && fieldValues[f.id].trim()).map(f => f.label);
      nonsigFields = populated.length ? populated : ['直接回应'];
    }
  }
  if (nonsigFields.length) {
    const msgNonsig = `“${nonsigFields.join('、')}”将统计检验不显著（p >= 0.05）的变量强行背书为核心改进靶点；请剔除非显著维度的盲目预算投入，将行动资源集中于统计显著的高弹性触点。`;
    warnings.push(msgNonsig);
    risks.push({
      code: 'nonsignificant_variable_endorsement',
      severity: 'error',
      cardId,
      fields: nonsigFields,
      message: msgNonsig,
      remediation: REBUTTAL_RISK_CATALOG.nonsignificant_variable_endorsement.remediation,
    });
  }

  const errorCodes = risks.filter(r => r.severity === 'error').map(r => r.code as RebuttalRiskRuleCode);
  return {
    cardId,
    evidenceState,
    isStructuredDraft: isStructured,
    missing,
    warnings,
    risks,
    errorCodes,
    clean: errorCodes.length === 0,
    status: missing.length ? 'incomplete' : 'needs_human_review',
    verified: false,
  };
}

export function reviewDefenseDraft(draft: DefenseDraft, cardId = 'draft-1'): DefenseDraftReviewResult {
  const evaluated = evaluateDraftInternal(
    {
      answer: draft.answer,
      evidence: draft.evidence,
      boundary: draft.boundary,
      nextStep: draft.nextStep,
      owner: draft.owner,
    },
    draft.evidenceState,
    true,
    cardId,
  );
  return {
    missing: evaluated.missing,
    warnings: evaluated.warnings,
    risks: evaluated.risks,
    errorCodes: evaluated.errorCodes,
    clean: evaluated.clean,
    status: evaluated.status,
    verified: false,
  };
}

function reviewFlexibleDraftEntry(item: unknown, cardId: string): DefenseRebuttalAuditEntry {
  const fieldValues: Record<(typeof DEFENSE_FIELDS)[number]['id'], string> = {
    answer: '',
    evidence: '',
    boundary: '',
    nextStep: '',
    owner: '',
  };
  let isStructured = false;
  let evidenceState: EvidenceState = 'documented';

  if (typeof item === 'string') {
    fieldValues.answer = item;
  } else if (item && typeof item === 'object' && !Array.isArray(item)) {
    const rec = item as Record<string, unknown>;
    const hasDefenseKeys = ['answer', 'evidence', 'boundary', 'nextStep', 'owner', 'evidenceState'].some(k =>
      Object.hasOwn(rec, k),
    );
    const hasExtraStructured = ['evidence', 'boundary', 'nextStep', 'owner', 'evidenceState'].some(k =>
      Object.hasOwn(rec, k),
    );
    if (hasDefenseKeys && hasExtraStructured) {
      isStructured = true;
      const rawState = String(rec.evidenceState ?? 'missing');
      evidenceState =
        rawState === 'documented' || rawState === 'proposed' || rawState === 'missing' ? rawState : 'missing';
      for (const f of DEFENSE_FIELDS) {
        const val = rec[f.id];
        fieldValues[f.id] = typeof val === 'string' ? val : '';
      }
    } else {
      const ans = rec.answer ?? rec.answerDraft ?? rec.text ?? rec.response ?? '';
      const ev = rec.evidence ?? '';
      const bd = rec.boundary ?? rec.followUpTip ?? '';
      const ns = rec.nextStep ?? '';
      const ow = rec.owner ?? '';
      fieldValues.answer = typeof ans === 'string' ? ans : '';
      fieldValues.evidence = typeof ev === 'string' ? ev : '';
      fieldValues.boundary = typeof bd === 'string' ? bd : '';
      fieldValues.nextStep = typeof ns === 'string' ? ns : '';
      fieldValues.owner = typeof ow === 'string' ? ow : '';
      if (rec.evidenceState === 'documented' || rec.evidenceState === 'proposed' || rec.evidenceState === 'missing') {
        evidenceState = rec.evidenceState;
        isStructured = true;
      }
    }
  }

  return evaluateDraftInternal(fieldValues, evidenceState, isStructured, cardId);
}

function normalizeDraftAnswerItems(draftAnswers: unknown): Array<[string, unknown]> {
  if (draftAnswers == null) return [];
  if (typeof draftAnswers === 'string') return [['draft-1', draftAnswers]];
  if (Array.isArray(draftAnswers)) {
    const out: Array<[string, unknown]> = [];
    draftAnswers.forEach((entry, idx) => {
      if (typeof entry === 'string') {
        out.push([`draft-${idx + 1}`, entry]);
      } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        const cid = String(rec.cardId || rec.id || `draft-${idx + 1}`);
        out.push([cid, entry]);
      }
    });
    return out;
  }
  if (typeof draftAnswers === 'object') {
    const rec = draftAnswers as Record<string, unknown>;
    if (Array.isArray(rec.entries)) return normalizeDraftAnswerItems(rec.entries);
    if (rec.drafts && typeof rec.drafts === 'object') return normalizeDraftAnswerItems(rec.drafts);
    const singleKeys = [
      'answer',
      'answerDraft',
      'text',
      'response',
      'evidence',
      'boundary',
      'nextStep',
      'owner',
      'evidenceState',
      'question',
    ];
    if (singleKeys.some(k => Object.hasOwn(rec, k))) {
      const cid = String(rec.cardId || rec.id || 'draft-1');
      return [[cid, rec]];
    }
    const mapped: Array<[string, unknown]> = [];
    for (const [key, val] of Object.entries(rec)) {
      if (typeof val === 'string' || (val && typeof val === 'object' && !Array.isArray(val))) {
        mapped.push([key, val]);
      }
    }
    return mapped;
  }
  return [];
}

/** Audit one or many Q&A rebuttal drafts with 1:1 cross-stack parity to `roadshow_defense_rules.py`. */
export function auditDefenseRebuttalRisks(draftAnswers: unknown): DefenseRebuttalAuditResult {
  const normalized = normalizeDraftAnswerItems(draftAnswers);
  const entries = normalized.map(([cid, item]) => reviewFlexibleDraftEntry(item, cid));

  const allRisks: DefenseRiskItem[] = [];
  const allWarnings: string[] = [];
  const seenWarnings = new Set<string>();
  const missingFields: string[] = [];
  const seenMissing = new Set<string>();
  const riskCountsByCode: Record<RebuttalRiskRuleCode, number> = {
    causal_overreach: 0,
    or_as_probability_multiple: 0,
    unweighted_convenience_extrapolation: 0,
    nonsignificant_variable_endorsement: 0,
  };

  for (const entry of entries) {
    for (const mf of entry.missing) {
      if (!seenMissing.has(mf)) {
        seenMissing.add(mf);
        missingFields.push(mf);
      }
    }
    for (const w of entry.warnings) {
      if (!seenWarnings.has(w)) {
        seenWarnings.add(w);
        allWarnings.push(w);
      }
    }
    for (const r of entry.risks) {
      allRisks.push(r);
      if (Object.hasOwn(riskCountsByCode, r.code)) {
        riskCountsByCode[r.code as RebuttalRiskRuleCode] += 1;
      }
    }
  }

  const errorRisks = allRisks.filter(r => r.severity === 'error');
  const warningRisks = allRisks.filter(r => r.severity === 'warning');
  const riskCodes = [...new Set(allRisks.map(r => r.code))];
  const errorCodes = [...new Set(errorRisks.map(r => r.code as RebuttalRiskRuleCode))];
  const hasMissing = entries.some(e => e.missing.length > 0);

  const status: DefenseRebuttalAuditResult['status'] = !entries.length
    ? 'needs_human_review'
    : errorRisks.length > 0
      ? 'risk_detected'
      : hasMissing
        ? 'incomplete'
        : 'needs_human_review';

  return {
    schema: 'defense-rebuttal-audit/v1',
    totalReviewed: entries.length,
    clean: errorRisks.length === 0,
    passed: errorRisks.length === 0 && !hasMissing,
    verified: false,
    status,
    errorCount: errorRisks.length,
    warningCount: warningRisks.length,
    missingFields,
    riskCodes,
    errorCodes,
    riskCountsByCode,
    risks: allRisks,
    warnings: allWarnings,
    entries,
  };
}

export const PITCH_BLOCKS = [
  { id: 'problem', label: '问题与决策', prompt: '研究对象、现实矛盾、谁需要做决定', weight: 12 },
  { id: 'design', label: '研究可信度', prompt: '抽样、问卷、实地过程与关键限制', weight: 18 },
  { id: 'insight', label: '关键发现', prompt: '用少量可复核证据解释主洞察', weight: 40 },
  { id: 'action', label: '行动方案', prompt: '人群、负责人、优先级与验证计划', weight: 24 },
  { id: 'close', label: '边界与收束', prompt: '承认限制，回到最初的决策问题', weight: 6 },
] as const;

export function allocatePitch(total: number, reserve: number, weights: number[]) {
  if (
    !Number.isInteger(total) ||
    total < 120 ||
    total > 1800 ||
    !Number.isInteger(reserve) ||
    reserve < 0 ||
    reserve > 90 ||
    reserve >= total
  ) {
    throw Error('练习总时长为 120–1800 秒，预留为 0–90 秒。');
  }
  if (weights.length !== PITCH_BLOCKS.length || weights.some(n => !Number.isFinite(n) || n < 1 || n > 100)) {
    throw Error('每段相对权重需为 1–100。');
  }
  const usable = total - reserve,
    sum = weights.reduce((a, b) => a + b, 0),
    raw = weights.map(w => (usable * w) / sum),
    seconds = raw.map(Math.floor);
  const order = raw.map((n, i) => ({ i, fraction: n - seconds[i] })).sort((a, b) => b.fraction - a.fraction || a.i - b.i);
  for (let i = 0, remaining = usable - seconds.reduce((a, b) => a + b, 0); i < remaining; i++) seconds[order[i].i]++;
  if (seconds.some(n => n < 1)) {
    throw Error('有段落不足 1 秒，请提高该段权重、增加总时长或减少预留；不要省略关键证据与限制。');
  }
  let end = 0;
  return PITCH_BLOCKS.map((block, i) => ({
    ...block,
    weight: weights[i],
    seconds: seconds[i],
    start: end,
    end: (end += seconds[i]),
  }));
}

export function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function hasDefenseDraftChanges(draft: DefenseDraft | undefined) {
  return !!draft && (draft.evidenceState !== 'missing' || DEFENSE_FIELDS.some(field => !!draft[field.id].trim()));
}

export function defenseExport(
  cards: readonly { id: string; title: string }[],
  drafts: Record<string, DefenseDraft>,
  plan: ReturnType<typeof allocatePitch>,
  total: number,
  reserve: number,
  corpusVersion: string,
) {
  const entries = cards
    .filter(card => hasDefenseDraftChanges(drafts[card.id]))
    .map(card => ({ cardId: card.id, title: card.title, ...drafts[card.id], check: reviewDefenseDraft(drafts[card.id]) }));
  return {
    schema: 'evix-defense-practice/v1',
    corpusVersion,
    contentClass: 'user_authored_practice_not_verified',
    notice:
      '训练笔记，不是已核验研究结论、官方规则或可直接提交的答辩稿。依据状态由用户声明；导出前请去标识。',
    entries,
    timing: { kind: 'user_configured_practice_not_official_rule', total, reserve, plan },
  };
}
