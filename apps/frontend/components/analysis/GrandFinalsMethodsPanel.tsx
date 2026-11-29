'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Formula, Tex } from '@/components/math/Tex';
import { reverseScored } from '@/lib/advanced-analysis';
import {
  GRAND_FINALS_METHODS,
  grandFinalsColumns,
  grandFinalsInsert,
  inspectNumericPeriods,
  inspectStratumCategories,
  runGrandFinalsMethod,
  type ConjointSeMode,
  type FourWaySeMode,
  type GrandFinalsMethod,
  type GrandFinalsRun,
  type GrandFinalsSpec,
  type KanoPairColumnSpec,
  type PsychometricConstructColumnSpec,
  type RakingMarginColumnSpec,
  type RddKernelType,
  type TriangulationTableLinkSpec,
} from '@/lib/grand-finals-insert';
import { splitInlineMath } from '@/lib/inline-math';
import type { ReportInsert } from '@/lib/report-insert';
import { literalText } from '@/lib/report-templates';
import type { SurveyProfile, SurveyTable } from '@/lib/survey-analysis';
import styles from './AdvancedMethods.module.css';

export type GrandFinalsMethodsPanelProps = {
  table: SurveyTable;
  profile: SurveyProfile;
  missingCodes: string[];
  simulated: boolean;
  sourceName: string;
  sourceHash: string;
  onReportInsert?: (insert: ReportInsert) => void;
  context?: string;
  prepare?: (
    columns: number[],
    scaled: number[],
  ) => {
    table: SurveyTable;
    problems: string[];
    reverse?: { column: number; min: number; max: number; name: string }[];
    scope?: string[];
  };
};

type KanoDraftPair = {
  name: string;
  functionalCol: number | null;
  dysfunctionalCol: number | null;
};

type PsychometricDraftConstruct = {
  name: string;
  itemCols: number[];
};

type RakingDraftMargin = {
  col: number | null;
  targets: Record<string, string>;
};

type TriangulationDraftLink = {
  axialCategory: string;
  qualitativeDirection: 'positive' | 'negative';
  predictorCol: number | null;
};

function Prose({ text }: { text: string }) {
  return (
    <>
      {splitInlineMath(text).map((part, i) =>
        part.math ? (
          <Tex key={i} tex={part.text} />
        ) : (
          <span key={i}>{part.text.replace(/\[\[(表|图):[^\]]+\]\]/gu, '$1')}</span>
        ),
      )}
    </>
  );
}

/**
 * Interactive workbench for all 20 Grand-Finals specialty & advanced empirical models
 * (`kano`, `fsqca`, `mediation`, `psm`, `post_stratify`, `moderation`, `subgroup_forest`,
 * `did`, `ordinal_brant`, `latent_profile`, `psychometric_validity`, `spatial_moran`,
 * `oster_sensitivity_bounds`, `winsorize_subsample_robustness`,
 * `raking_post_stratification`, `doubly_robust_aipw`,
 * `fdr_multiplicity_control`, `mixed_methods_triangulation`,
 * `sharp_rdd_discontinuity`, `entropy_balancing_att`),
 * loaded on demand inside `AdvancedMethods.tsx`.
 */
export default function GrandFinalsMethodsPanel({
  table,
  profile,
  missingCodes,
  simulated,
  sourceName,
  sourceHash,
  onReportInsert,
  prepare,
  context = '',
}: GrandFinalsMethodsPanelProps) {
  const numeric = useMemo(
    () => profile.columns.filter((c) => c.numeric > 0 && !c.likelyIdentifier),
    [profile],
  );
  const categories = useMemo(
    () => profile.columns.filter((c) => !c.likelyIdentifier),
    [profile],
  );
  const colName = (index: number) =>
    table.columnLabels?.[table.headers[index]] ?? table.headers[index] ?? `第 ${index + 1} 列`;

  const [method, setMethod] = useState<GrandFinalsMethod>('kano');

  // 1. KANO state
  const [kanoPolarity, setKanoPolarity] = useState<'1_like_to_5_dislike' | '5_like_to_1_dislike'>(
    '1_like_to_5_dislike',
  );
  const [kanoPairs, setKanoPairs] = useState<KanoDraftPair[]>([
    { name: '', functionalCol: null, dysfunctionalCol: null },
  ]);

  // 2. fsQCA state
  const [fsqcaOutcome, setFsqcaOutcome] = useState<number | null>(null);
  const [fsqcaConditions, setFsqcaConditions] = useState<number[]>([]);
  const [fsqcaConsistency, setFsqcaConsistency] = useState(0.8);
  const [fsqcaPri, setFsqcaPri] = useState(0.7);

  // 3. Bootstrap Mediation state
  const [medX, setMedX] = useState<number | null>(null);
  const [medM, setMedM] = useState<number | null>(null);
  const [medY, setMedY] = useState<number | null>(null);
  const [medCovs, setMedCovs] = useState<number[]>([]);

  // 4. PSM state
  const [psmTreatment, setPsmTreatment] = useState<number | null>(null);
  const [psmOutcome, setPsmOutcome] = useState<number | null>(null);
  const [psmCovs, setPsmCovs] = useState<number[]>([]);
  const [psmCaliper, setPsmCaliper] = useState(0.2);

  // 5. Post-stratification state
  const [stratumCol, setStratumCol] = useState<number | null>(null);
  const [yearbookTargets, setYearbookTargets] = useState<Record<string, string>>({});
  const [yearbookSource, setYearbookSource] = useState('统计年鉴人口基准');

  // 6. Mean-centered Moderation & Simple Slopes state
  const [modX, setModX] = useState<number | null>(null);
  const [modW, setModW] = useState<number | null>(null);
  const [modY, setModY] = useState<number | null>(null);
  const [modCovs, setModCovs] = useState<number[]>([]);
  const [modSeType, setModSeType] = useState<'hc1' | 'ols'>('hc1');

  // 7. Multi-Subgroup Heterogeneity Forest state
  const [subX, setSubX] = useState<number | null>(null);
  const [subY, setSubY] = useState<number | null>(null);
  const [subGroupCol, setSubGroupCol] = useState<number | null>(null);
  const [subCovs, setSubCovs] = useState<number[]>([]);

  // 8. Quasi-Experimental DID state
  const [didTreatCol, setDidTreatCol] = useState<number | null>(null);
  const [didTimeCol, setDidTimeCol] = useState<number | null>(null);
  const [didOutcomeCol, setDidOutcomeCol] = useState<number | null>(null);
  const [didPolicyPeriod, setDidPolicyPeriod] = useState<string>('');
  const [didCovs, setDidCovs] = useState<number[]>([]);

  // 9. Ordinal Proportional-Odds & Brant Parallel-Lines state
  const [ordOutcomeCol, setOrdOutcomeCol] = useState<number | null>(null);
  const [ordPredictors, setOrdPredictors] = useState<number[]>([]);

  // 10. Latent Profile Analysis (BIC / Entropy) state
  const [lpaIndicators, setLpaIndicators] = useState<number[]>([]);
  const [lpaMaxK, setLpaMaxK] = useState<number>(5);
  const [lpaEntropyMin, setLpaEntropyMin] = useState<number>(0.8);

  // 11. Psychometric Convergent & Discriminant Validity (CR / AVE / Fornell-Larcker / HTMT) state
  const [psyConstructs, setPsyConstructs] = useState<PsychometricDraftConstruct[]>([
    { name: '潜变量 1', itemCols: [] },
    { name: '潜变量 2', itemCols: [] },
  ]);
  const [psyHtmtMax, setPsyHtmtMax] = useState<number>(0.85);

  // 12. Spatial Autocorrelation Moran's I & LISA state
  const [spatialValueCol, setSpatialValueCol] = useState<number | null>(null);
  const [spatialXCol, setSpatialXCol] = useState<number | null>(null);
  const [spatialYCol, setSpatialYCol] = useState<number | null>(null);
  const [spatialUnitCol, setSpatialUnitCol] = useState<number | null>(null);
  const [spatialWeightMode, setSpatialWeightMode] = useState<'knn' | 'inverse_distance'>('knn');
  const [spatialKnn, setSpatialKnn] = useState<number>(4);

  // 13. Oster (2019) Unobserved Confounding Sensitivity Bounds state
  const [osterPredictor, setOsterPredictor] = useState<number | null>(null);
  const [osterOutcome, setOsterOutcome] = useState<number | null>(null);
  const [osterControls, setOsterControls] = useState<number[]>([]);
  const [osterRMaxMult, setOsterRMaxMult] = useState<number>(1.3);
  const [osterDeltaMin, setOsterDeltaMin] = useState<number>(1.0);

  // 14. Four-Specification Winsorize / Subsample / Median Robustness Matrix state
  const [winPredictor, setWinPredictor] = useState<number | null>(null);
  const [winOutcome, setWinOutcome] = useState<number | null>(null);
  const [winControls, setWinControls] = useState<number[]>([]);
  const [winDurationCol, setWinDurationCol] = useState<number | null>(null);

  // 15. Deming–Stephan IPF Multi-Margin Raking & Kish n_eff state
  const [rakingMargins, setRakingMargins] = useState<RakingDraftMargin[]>([
    { col: null, targets: {} },
  ]);
  const [rakingOutcomeCol, setRakingOutcomeCol] = useState<number | null>(null);
  const [rakingPopSource, setRakingPopSource] = useState('统计年鉴与人口普查公报基准');

  // 16. Doubly Robust AIPW & VanderWeele E-value state
  const [aipwTreatCol, setAipwTreatCol] = useState<number | null>(null);
  const [aipwOutcomeCol, setAipwOutcomeCol] = useState<number | null>(null);
  const [aipwCovs, setAipwCovs] = useState<number[]>([]);
  const [aipwOverlapMode, setAipwOverlapMode] = useState<'clamp' | 'trim'>('clamp');

  // 17. Benjamini–Hochberg FDR & Holm Multiplicity Control state
  const [fdrCols, setFdrCols] = useState<number[]>([]);
  const [fdrAlpha, setFdrAlpha] = useState<number>(0.05);

  // 18. Qualitative 3-Level Coding x Quantitative Path Triangulation state
  const [triOutcomeCol, setTriOutcomeCol] = useState<number | null>(null);
  const [triLinks, setTriLinks] = useState<TriangulationDraftLink[]>([
    { axialCategory: '', qualitativeDirection: 'positive', predictorCol: null },
    { axialCategory: '', qualitativeDirection: 'positive', predictorCol: null },
  ]);
  const [triKappa, setTriKappa] = useState<number>(0.84);
  const [triNewCodes, setTriNewCodes] = useState<number>(0);

  // 19. Sharp RDD state
  const [rddRunningCol, setRddRunningCol] = useState<number | null>(null);
  const [rddOutcomeCol, setRddOutcomeCol] = useState<number | null>(null);
  const [rddCutoffText, setRddCutoffText] = useState<string>('');
  const [rddKernel, setRddKernel] = useState<RddKernelType>('triangular');

  // 20. Entropy Balancing state
  const [ebalTreatCol, setEbalTreatCol] = useState<number | null>(null);
  const [ebalOutcomeCol, setEbalOutcomeCol] = useState<number | null>(null);
  const [ebalCovs, setEbalCovs] = useState<number[]>([]);
  const [ebalMomentOrder, setEbalMomentOrder] = useState<1 | 2>(1);
  const [ebalMaxWeightRatio, setEbalMaxWeightRatio] = useState<number>(10);

  // 21. Four-Way Mediation-Interaction state
  const [fwPredictor, setFwPredictor] = useState<number | null>(null);
  const [fwMediator, setFwMediator] = useState<number | null>(null);
  const [fwOutcome, setFwOutcome] = useState<number | null>(null);
  const [fwCovs, setFwCovs] = useState<number[]>([]);
  const [fwSeMode, setFwSeMode] = useState<FourWaySeMode>('hc1');

  // 22. Synthetic Control (SCM) state
  const [scmUnitCol, setScmUnitCol] = useState<number | null>(null);
  const [scmTimeCol, setScmTimeCol] = useState<number | null>(null);
  const [scmOutcomeCol, setScmOutcomeCol] = useState<number | null>(null);
  const [scmTreatedUnit, setScmTreatedUnit] = useState<string>('');
  const [scmInterventionTime, setScmInterventionTime] = useState<string>('');

  // 23. Honest Sample-Splitting Uplift Tree & Qini Curve state
  const [upliftTreatCol, setUpliftTreatCol] = useState<number | null>(null);
  const [upliftOutcomeCol, setUpliftOutcomeCol] = useState<number | null>(null);
  const [upliftFeatures, setUpliftFeatures] = useState<number[]>([]);
  const [upliftMaxLeaves, setUpliftMaxLeaves] = useState<number>(4);
  const [upliftCostText, setUpliftCostText] = useState<string>('0');

  // 24. Conjoint Part-Worth, Relative Importance RI%, WTP & MNL Share state
  const [conjointAttrCols, setConjointAttrCols] = useState<number[]>([]);
  const [conjointPriceCol, setConjointPriceCol] = useState<number | null>(null);
  const [conjointOutcomeCol, setConjointOutcomeCol] = useState<number | null>(null);
  const [conjointSeMode, setConjointSeMode] = useState<ConjointSeMode>('hc1');
  const [conjointCurrencyUnit, setConjointCurrencyUnit] = useState<string>('元');

  const scmUnits = useMemo(() => {
    if (scmUnitCol === null || scmUnitCol < 0 || scmUnitCol >= table.headers.length) return [];
    try {
      return inspectStratumCategories(table, scmUnitCol, missingCodes);
    } catch {
      return [];
    }
  }, [table, scmUnitCol, missingCodes]);

  const scmPeriods = useMemo(() => {
    if (scmTimeCol === null || scmTimeCol < 0 || scmTimeCol >= table.headers.length) return [];
    try {
      return inspectNumericPeriods(table, scmTimeCol, missingCodes);
    } catch {
      return [];
    }
  }, [table, scmTimeCol, missingCodes]);

  const stratumCategories = useMemo(() => {
    if (stratumCol === null || stratumCol < 0 || stratumCol >= table.headers.length) return [];
    try {
      return inspectStratumCategories(table, stratumCol, missingCodes);
    } catch {
      return [];
    }
  }, [table, stratumCol, missingCodes]);

  const didPeriods = useMemo(() => {
    if (didTimeCol === null || didTimeCol < 0 || didTimeCol >= table.headers.length) return [];
    try {
      return inspectNumericPeriods(table, didTimeCol, missingCodes);
    } catch {
      return [];
    }
  }, [table, didTimeCol, missingCodes]);

  const toggleInList = (list: number[], setList: (next: number[]) => void, idx: number) => {
    setList(list.includes(idx) ? list.filter((x) => x !== idx) : [...list, idx]);
  };

  const settings = JSON.stringify([
    method,
    kanoPolarity,
    kanoPairs,
    fsqcaOutcome,
    fsqcaConditions,
    fsqcaConsistency,
    fsqcaPri,
    medX,
    medM,
    medY,
    medCovs,
    psmTreatment,
    psmOutcome,
    psmCovs,
    psmCaliper,
    stratumCol,
    yearbookTargets,
    yearbookSource,
    modX,
    modW,
    modY,
    modCovs,
    modSeType,
    subX,
    subY,
    subGroupCol,
    subCovs,
    didTreatCol,
    didTimeCol,
    didOutcomeCol,
    didPolicyPeriod,
    didCovs,
    ordOutcomeCol,
    ordPredictors,
    lpaIndicators,
    lpaMaxK,
    lpaEntropyMin,
    psyConstructs,
    psyHtmtMax,
    spatialValueCol,
    spatialXCol,
    spatialYCol,
    spatialUnitCol,
    spatialWeightMode,
    spatialKnn,
    osterPredictor,
    osterOutcome,
    osterControls,
    osterRMaxMult,
    osterDeltaMin,
    winPredictor,
    winOutcome,
    winControls,
    winDurationCol,
    rakingMargins,
    rakingOutcomeCol,
    rakingPopSource,
    aipwTreatCol,
    aipwOutcomeCol,
    aipwCovs,
    aipwOverlapMode,
    fdrCols,
    fdrAlpha,
    triOutcomeCol,
    triLinks,
    triKappa,
    triNewCodes,
    rddRunningCol,
    rddOutcomeCol,
    rddCutoffText,
    rddKernel,
    ebalTreatCol,
    ebalOutcomeCol,
    ebalCovs,
    ebalMomentOrder,
    ebalMaxWeightRatio,
    fwPredictor,
    fwMediator,
    fwOutcome,
    fwCovs,
    fwSeMode,
    scmUnitCol,
    scmTimeCol,
    scmOutcomeCol,
    scmTreatedUnit,
    scmInterventionTime,
    upliftTreatCol,
    upliftOutcomeCol,
    upliftFeatures,
    upliftMaxLeaves,
    upliftCostText,
    conjointAttrCols,
    conjointPriceCol,
    conjointOutcomeCol,
    conjointSeMode,
    conjointCurrencyUnit,
    missingCodes,
    sourceHash,
    table.rows.length,
    context,
  ]);

  const [computed, setComputed] = useState<{
    settings: string;
    run: GrandFinalsRun | { refused: string };
    notice: string;
    scope: string[];
    written?: boolean;
  } | null>(null);

  const current = computed?.settings === settings ? computed : null;
  const run = current?.run ?? null;
  const notice = current?.notice ?? '';

  const buildSpec = (): { spec: GrandFinalsSpec } | { refused: string } => {
    switch (method) {
      case 'kano': {
        const validPairs: KanoPairColumnSpec[] = [];
        for (const pair of kanoPairs) {
          if (pair.functionalCol === null || pair.dysfunctionalCol === null) {
            return { refused: '请为每组 KANO 属性完整选择正向具备题列与反向不具备题列。' };
          }
          validPairs.push({
            ...(pair.name.trim() ? { name: pair.name.trim() } : {}),
            functionalCol: pair.functionalCol,
            dysfunctionalCol: pair.dysfunctionalCol,
            scalePolarity: kanoPolarity,
          });
        }
        if (validPairs.length === 0) {
          return { refused: '请至少配置 1 组 KANO 正反向配对题列。' };
        }
        return { spec: { method: 'kano', pairs: validPairs, scalePolarity: kanoPolarity } };
      }
      case 'fsqca': {
        if (fsqcaOutcome === null) {
          return { refused: '请选择 fsQCA 结果变量列，并勾选 2 至 5 个前因条件变量。' };
        }
        if (fsqcaConditions.length < 2 || fsqcaConditions.length > 5) {
          return { refused: 'fsQCA 前因条件变量须选择 2 至 5 个。' };
        }
        return {
          spec: {
            method: 'fsqca',
            outcomeCol: fsqcaOutcome,
            conditionCols: fsqcaConditions,
            consistencyCutoff: fsqcaConsistency,
            priCutoff: fsqcaPri,
          },
        };
      }
      case 'mediation': {
        if (medX === null || medM === null || medY === null) {
          return { refused: '请依次选择核心自变量 X、中介变量 M 与因变量 Y。' };
        }
        return {
          spec: {
            method: 'mediation',
            predictorCol: medX,
            mediatorCol: medM,
            outcomeCol: medY,
            covariateCols: medCovs,
          },
        };
      }
      case 'psm': {
        if (psmTreatment === null || psmOutcome === null) {
          return { refused: '请选择处理分组列（0 / 1）与结果变量列。' };
        }
        if (psmCovs.length < 1) {
          return { refused: '请至少勾选 1 个用于倾向得分匹配的混杂协变量列。' };
        }
        return {
          spec: {
            method: 'psm',
            treatmentCol: psmTreatment,
            outcomeCol: psmOutcome,
            covariateCols: psmCovs,
            caliperMultiplier: psmCaliper,
          },
        };
      }
      case 'post_stratify': {
        if (stratumCol === null || stratumCategories.length < 2) {
          return { refused: '请选择至少包含 2 个有效类别的样本人口统计分层列。' };
        }
        const parsedTargets: Record<string, number> = {};
        for (const item of stratumCategories) {
          const rawVal = yearbookTargets[item.category] ?? item.samplePct.toFixed(2);
          const num = Number(rawVal);
          if (!Number.isFinite(num) || num <= 0) {
            return { refused: `请为分层类别“${item.category}”填写大于 0 的统计年鉴基准占比。` };
          }
          parsedTargets[item.category] = num;
        }
        return {
          spec: {
            method: 'post_stratify',
            stratumCol,
            yearbookTargets: parsedTargets,
            yearbookSource: yearbookSource.trim() || '统计年鉴人口基准',
          },
        };
      }
      case 'moderation': {
        if (modX === null || modW === null || modY === null) {
          return { refused: '请依次选择调节模型的自变量 X、调节变量 W 与因变量 Y。' };
        }
        return {
          spec: {
            method: 'moderation',
            predictorCol: modX,
            moderatorCol: modW,
            outcomeCol: modY,
            covariateCols: modCovs,
            seType: modSeType,
          },
        };
      }
      case 'subgroup_forest': {
        if (subX === null || subY === null || subGroupCol === null) {
          return { refused: '请选择多亚组异质性分析的核心预测变量 X、结果变量 Y 与分层列。' };
        }
        return {
          spec: {
            method: 'subgroup_forest',
            predictorCol: subX,
            outcomeCol: subY,
            subgroupCol: subGroupCol,
            covariateCols: subCovs,
          },
        };
      }
      case 'did': {
        if (didTreatCol === null || didTimeCol === null || didOutcomeCol === null) {
          return { refused: '请选择双重差分（DID）的处理组标识列、时期数值列与结果变量列。' };
        }
        const parsedPolicy =
          didPolicyPeriod.trim() !== '' && Number.isFinite(Number(didPolicyPeriod))
            ? Number(didPolicyPeriod)
            : undefined;
        return {
          spec: {
            method: 'did',
            treatmentCol: didTreatCol,
            timeCol: didTimeCol,
            outcomeCol: didOutcomeCol,
            ...(parsedPolicy !== undefined ? { policyPeriod: parsedPolicy } : {}),
            covariateCols: didCovs,
          },
        };
      }
      case 'ordinal_brant': {
        if (ordOutcomeCol === null) {
          return { refused: '请选择 3 至 7 级定序结果变量列。' };
        }
        if (ordPredictors.length < 1) {
          return { refused: '请至少勾选 1 个定序回归解释变量或控制变量列。' };
        }
        return {
          spec: {
            method: 'ordinal_brant',
            outcomeCol: ordOutcomeCol,
            predictorCols: ordPredictors,
          },
        };
      }
      case 'latent_profile': {
        if (lpaIndicators.length < 2 || lpaIndicators.length > 12) {
          return { refused: '潜在剖面分析须勾选 2 至 12 个连续或量表外显指标列。' };
        }
        const kRange = Array.from({ length: Math.max(1, lpaMaxK - 1) }, (_, idx) => idx + 2);
        return {
          spec: {
            method: 'latent_profile',
            indicatorCols: lpaIndicators,
            kRange,
            entropyThreshold: lpaEntropyMin,
          },
        };
      }
      case 'psychometric_validity': {
        if (psyConstructs.length < 2) {
          return { refused: '请至少配置 2 个多题潜变量构念以核验聚合与区分效度。' };
        }
        const validConstructs: PsychometricConstructColumnSpec[] = [];
        for (let i = 0; i < psyConstructs.length; i++) {
          const grp = psyConstructs[i];
          if (grp.itemCols.length < 2) {
            return { refused: `请为第 ${i + 1} 个潜变量构念至少勾选 2 个测量题项列。` };
          }
          validConstructs.push({
            name: grp.name.trim() || `潜变量 ${i + 1}`,
            itemCols: grp.itemCols,
          });
        }
        return {
          spec: {
            method: 'psychometric_validity',
            constructs: validConstructs,
            htmtThreshold: psyHtmtMax,
          },
        };
      }
      case 'spatial_moran': {
        if (spatialValueCol === null || spatialXCol === null || spatialYCol === null) {
          return { refused: '请依次选择空间自相关检验的目标数值列、空间横坐标列与空间纵坐标列。' };
        }
        return {
          spec: {
            method: 'spatial_moran',
            valueCol: spatialValueCol,
            xCoordCol: spatialXCol,
            yCoordCol: spatialYCol,
            ...(spatialUnitCol !== null ? { unitLabelCol: spatialUnitCol } : {}),
            weightMode: spatialWeightMode,
            kNeighbors: spatialKnn,
          },
        };
      }
      case 'oster_sensitivity_bounds': {
        if (osterPredictor === null || osterOutcome === null) {
          return { refused: '请选择 Oster 未观测混淆检验的核心解释变量列与结果变量列。' };
        }
        if (osterPredictor === osterOutcome) {
          return { refused: '核心解释变量列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const cleanedCtrls = osterControls.filter(
          (c) => c !== osterPredictor && c !== osterOutcome,
        );
        if (cleanedCtrls.length < 1) {
          return { refused: '请至少勾选 1 个已观测控制变量列以校准 Oster 系数与决定系数边界。' };
        }
        return {
          spec: {
            method: 'oster_sensitivity_bounds',
            predictorCol: osterPredictor,
            outcomeCol: osterOutcome,
            controlCols: cleanedCtrls,
            rMaxMultiplier: osterRMaxMult,
            deltaThreshold: osterDeltaMin,
          },
        };
      }
      case 'winsorize_subsample_robustness': {
        if (winPredictor === null || winOutcome === null) {
          return { refused: '请选择四规格稳健性矩阵的核心解释变量列与结果变量列。' };
        }
        if (winPredictor === winOutcome) {
          return { refused: '核心解释变量列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const cleanedWinCtrls = winControls.filter(
          (c) => c !== winPredictor && c !== winOutcome && c !== winDurationCol,
        );
        return {
          spec: {
            method: 'winsorize_subsample_robustness',
            predictorCol: winPredictor,
            outcomeCol: winOutcome,
            ...(cleanedWinCtrls.length > 0 ? { controlCols: cleanedWinCtrls } : {}),
            ...(winDurationCol !== null &&
            winDurationCol !== winPredictor &&
            winDurationCol !== winOutcome
              ? { durationCol: winDurationCol }
              : {}),
          },
        };
      }
      case 'raking_post_stratification': {
        const builtMargins: RakingMarginColumnSpec[] = [];
        const seenCols = new Set<number>();
        for (let i = 0; i < rakingMargins.length; i++) {
          const mDraft = rakingMargins[i];
          if (mDraft.col === null) {
            return { refused: `请为第 ${i + 1} 个 Raking 分层维度选择人口学分层变量列。` };
          }
          if (seenCols.has(mDraft.col)) {
            return { refused: '不同 Raking 分层维度不可重复选择同一变量列。' };
          }
          seenCols.add(mDraft.col);
          let cats: { category: string; count: number; samplePct: number }[] = [];
          try {
            cats = inspectStratumCategories(table, mDraft.col, missingCodes);
          } catch {
            cats = [];
          }
          if (cats.length < 2) {
            return { refused: `第 ${i + 1} 个分层变量至少须包含 2 个非缺失类别。` };
          }
          const parsedTargets: Record<string, number> = {};
          const defaultEq = (100 / cats.length).toFixed(2);
          for (const item of cats) {
            const rawVal = mDraft.targets[item.category] ?? defaultEq;
            const num = Number(rawVal);
            if (!Number.isFinite(num) || num <= 0) {
              return {
                refused: `请为第 ${i + 1} 维类别“${item.category}”填写大于 0 的总体目标占比。`,
              };
            }
            parsedTargets[item.category] = num;
          }
          builtMargins.push({
            name: colName(mDraft.col),
            col: mDraft.col,
            targets: parsedTargets,
          });
        }
        if (rakingOutcomeCol !== null && seenCols.has(rakingOutcomeCol)) {
          return { refused: '校准结果变量列不可与分层人口学列重复，请选择不同的数值指标列。' };
        }
        return {
          spec: {
            method: 'raking_post_stratification',
            margins: builtMargins,
            ...(rakingOutcomeCol !== null ? { outcomeCol: rakingOutcomeCol } : {}),
            populationSource: rakingPopSource.trim() || '统计年鉴与人口普查公报基准',
          },
        };
      }
      case 'doubly_robust_aipw': {
        if (aipwTreatCol === null || aipwOutcomeCol === null) {
          return { refused: '请选择双重稳健 AIPW 的处理分组列（0 / 1）与结果变量列。' };
        }
        if (aipwTreatCol === aipwOutcomeCol) {
          return { refused: '处理分组列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const cleanedAipwCovs = aipwCovs.filter(
          (c) => c !== aipwTreatCol && c !== aipwOutcomeCol,
        );
        if (cleanedAipwCovs.length < 1) {
          return { refused: '请至少勾选 1 个用于倾向得分与结果回归的双重稳健混杂协变量列。' };
        }
        return {
          spec: {
            method: 'doubly_robust_aipw',
            treatmentCol: aipwTreatCol,
            outcomeCol: aipwOutcomeCol,
            covariateCols: cleanedAipwCovs,
            overlapMode: aipwOverlapMode,
          },
        };
      }
      case 'fdr_multiplicity_control': {
        if (fdrCols.length < 3) {
          return { refused: '请至少勾选 3 个数值或量表变量列以构建多重假设检验族（推荐勾选 4 列及以上）。' };
        }
        return {
          spec: {
            method: 'fdr_multiplicity_control',
            variableCols: fdrCols,
            alpha: fdrAlpha,
          },
        };
      }
      case 'mixed_methods_triangulation': {
        if (triOutcomeCol === null) {
          return { refused: '请选择混合方法三角互证的核心定量结果变量列。' };
        }
        if (triLinks.length < 2) {
          return { refused: '请至少配置 2 条质性主轴范畴与定量构念对位互证链路。' };
        }
        const builtLinks: TriangulationTableLinkSpec[] = [];
        const seenPreds = new Set<number>([triOutcomeCol]);
        for (let i = 0; i < triLinks.length; i++) {
          const item = triLinks[i];
          if (item.predictorCol === null) {
            return { refused: `请为第 ${i + 1} 条互证链路选择对应的量表潜变量或自变量列。` };
          }
          if (seenPreds.has(item.predictorCol)) {
            return { refused: '各互证链路的定量构念列与结果变量列须互不重复。' };
          }
          seenPreds.add(item.predictorCol);
          builtLinks.push({
            axialCode: `A${i + 1}`,
            axialCategory: item.axialCategory.trim() || undefined,
            qualitativeDirection: item.qualitativeDirection,
            predictorCol: item.predictorCol,
          });
        }
        return {
          spec: {
            method: 'mixed_methods_triangulation',
            outcomeCol: triOutcomeCol,
            links: builtLinks,
            cohensKappa: triKappa,
            saturationNewCodes: triNewCodes,
          },
        };
      }
      case 'sharp_rdd_discontinuity': {
        if (rddRunningCol === null || rddOutcomeCol === null) {
          return { refused: '请选择精确断点回归的连续驱动变量列与结果变量列。' };
        }
        if (rddRunningCol === rddOutcomeCol) {
          return { refused: '连续驱动变量列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const trimmedCutoff = rddCutoffText.trim();
        let parsedCutoff: number | undefined;
        if (trimmedCutoff !== '') {
          const num = Number(trimmedCutoff);
          if (!Number.isFinite(num)) {
            return { refused: '请填写有效的数值型准入阈值，或留空自动采用驱动变量中位数。' };
          }
          parsedCutoff = num;
        }
        return {
          spec: {
            method: 'sharp_rdd_discontinuity',
            runningCol: rddRunningCol,
            outcomeCol: rddOutcomeCol,
            ...(parsedCutoff !== undefined ? { cutoff: parsedCutoff } : {}),
            kernel: rddKernel,
          },
        };
      }
      case 'entropy_balancing_att': {
        if (ebalTreatCol === null || ebalOutcomeCol === null) {
          return { refused: '请选择熵平衡精确矩加权的处理分组列（0 / 1）与结果变量列。' };
        }
        if (ebalTreatCol === ebalOutcomeCol) {
          return { refused: '处理分组列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const cleanedEbalCovs = ebalCovs.filter(
          (c) => c !== ebalTreatCol && c !== ebalOutcomeCol,
        );
        if (cleanedEbalCovs.length < 1) {
          return { refused: '请至少勾选 1 个用于熵平衡精确矩匹配的混杂协变量列。' };
        }
        return {
          spec: {
            method: 'entropy_balancing_att',
            treatmentCol: ebalTreatCol,
            outcomeCol: ebalOutcomeCol,
            covariateCols: cleanedEbalCovs,
            momentOrder: ebalMomentOrder,
            maxWeightRatio: ebalMaxWeightRatio,
          },
        };
      }
      case 'fourway_mediation_decomposition': {
        if (fwPredictor === null || fwMediator === null || fwOutcome === null) {
          return { refused: '请依次选择四向中介—交互分解的核心自变量列、中介变量列与结果变量列。' };
        }
        if (
          fwPredictor === fwMediator ||
          fwPredictor === fwOutcome ||
          fwMediator === fwOutcome
        ) {
          return { refused: '核心自变量、中介变量与结果变量列必须互不相同。' };
        }
        const cleanedFwCovs = fwCovs.filter(
          (c) => c !== fwPredictor && c !== fwMediator && c !== fwOutcome,
        );
        return {
          spec: {
            method: 'fourway_mediation_decomposition',
            predictorCol: fwPredictor,
            mediatorCol: fwMediator,
            outcomeCol: fwOutcome,
            ...(cleanedFwCovs.length > 0 ? { covariateCols: cleanedFwCovs } : {}),
            seMode: fwSeMode,
          },
        };
      }
      case 'synthetic_control_placebo': {
        if (scmUnitCol === null || scmTimeCol === null || scmOutcomeCol === null) {
          return { refused: '请依次选择合成控制法的单元标识列、观测时期列与结果指标列。' };
        }
        if (
          scmUnitCol === scmTimeCol ||
          scmUnitCol === scmOutcomeCol ||
          scmTimeCol === scmOutcomeCol
        ) {
          return { refused: '合成控制法的单元标识列、观测时期列与结果指标列必须互不相同。' };
        }
        const trimmedTime = scmInterventionTime.trim();
        let parsedTime: number | undefined;
        if (trimmedTime !== '') {
          const num = Number(trimmedTime);
          if (!Number.isFinite(num)) {
            return { refused: '请选择有效的数值型政策介入起始期，或留空自动按六四比例切分前后期。' };
          }
          parsedTime = num;
        }
        return {
          spec: {
            method: 'synthetic_control_placebo',
            unitCol: scmUnitCol,
            timeCol: scmTimeCol,
            outcomeCol: scmOutcomeCol,
            ...(scmTreatedUnit.trim() ? { treatedUnit: scmTreatedUnit.trim() } : {}),
            ...(parsedTime !== undefined ? { interventionTime: parsedTime } : {}),
          },
        };
      }
      case 'honest_uplift_qini_policy': {
        if (upliftTreatCol === null || upliftOutcomeCol === null) {
          return { refused: '请选择诚实样本分割异质性增益树的干预分组列（二分类）与结果变量列。' };
        }
        if (upliftTreatCol === upliftOutcomeCol) {
          return { refused: '干预分组列与结果变量列不能相同，请分别选择不同变量。' };
        }
        const cleanedFeats = upliftFeatures.filter(
          (c) => c !== upliftTreatCol && c !== upliftOutcomeCol,
        );
        if (cleanedFeats.length < 1) {
          return { refused: '请至少勾选 1 个用于诚实异质性分裂搜索的特征协变量列。' };
        }
        const trimmedCost = upliftCostText.trim();
        const parsedCost = trimmedCost === '' ? 0 : Number(trimmedCost);
        if (!Number.isFinite(parsedCost)) {
          return { refused: '请填写有效的数值型边际投放成本阈值（默认 0）。' };
        }
        return {
          spec: {
            method: 'honest_uplift_qini_policy',
            treatmentCol: upliftTreatCol,
            outcomeCol: upliftOutcomeCol,
            featureCols: cleanedFeats,
            maxLeaves: upliftMaxLeaves,
            costThreshold: parsedCost,
          },
        };
      }
      case 'conjoint_partworth_wtp': {
        if (conjointPriceCol === null || conjointOutcomeCol === null) {
          return { refused: '请选择正交联合分析的连续价格列与综合偏好评分结果列。' };
        }
        if (conjointPriceCol === conjointOutcomeCol) {
          return { refused: '联合分析的价格列与偏好评分结果列不能相同，请分别选择不同变量。' };
        }
        const cleanedAttrs = conjointAttrCols.filter(
          (c) => c !== conjointPriceCol && c !== conjointOutcomeCol,
        );
        if (cleanedAttrs.length < 1) {
          return { refused: '请至少勾选 1 个离散产品或服务属性列（推荐勾选 2 至 5 个属性列）。' };
        }
        return {
          spec: {
            method: 'conjoint_partworth_wtp',
            attributeCols: cleanedAttrs,
            priceCol: conjointPriceCol,
            outcomeCol: conjointOutcomeCol,
            seMode: conjointSeMode,
            currencyUnit: conjointCurrencyUnit.trim() || '元',
          },
        };
      }
    }
  };

  const compute = () => {
    const built = buildSpec();
    if ('refused' in built) {
      setComputed({ settings, run: built, notice: '', scope: [], written: false });
      return;
    }
    const cols = grandFinalsColumns(built.spec);
    const prepared =
      cols.all.length > 0 && prepare
        ? prepare(cols.all, cols.scaled)
        : { table, problems: [] as string[] };
    if (prepared.problems.length > 0) {
      setComputed({
        settings,
        run: { refused: prepared.problems.join('') },
        notice: '',
        scope: [],
        written: false,
      });
      return;
    }
    const reverse = 'reverse' in prepared ? (prepared.reverse ?? []) : [];
    const reversedNames = reverse.map((r) => r.name);
    const scoredTable =
      reverse.length > 0 ? reverseScored(prepared.table, reverse, missingCodes) : prepared.table;
    const next = runGrandFinalsMethod(built.spec, scoredTable, missingCodes);
    if (!('refused' in next) && reversedNames.length > 0) {
      next.writing.table.note = next.writing.table.note.replace(
        /。?$/u,
        `；${reversedNames.map((n) => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`,
      );
    }
    const scope =
      'refused' in next
        ? []
        : [
            `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行，有效计算 ${next.n} 行${next.invalidRows ? `（${next.invalidRows} 行含无效值）` : ''}。`,
            ...(reversedNames.length > 0
              ? [`${reversedNames.join('、')}已按问卷反向计分。`]
              : []),
            ...('scope' in prepared && prepared.scope
              ? prepared.scope
              : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
          ];
    setComputed({ settings, run: next, notice: '', scope, written: false });
  };

  const live = useRef({ mounted: false, settings });
  const writingLock = useRef(false);
  useEffect(() => {
    live.current.settings = settings;
    writingLock.current = false;
  }, [settings]);
  useEffect(() => {
    const state = live.current;
    state.mounted = true;
    return () => {
      state.mounted = false;
    };
  }, []);

  const write = async () => {
    if (!run || 'refused' in run || !onReportInsert || current?.written || writingLock.current) {
      return;
    }
    writingLock.current = true;
    const captured = settings;
    try {
      const insert = await grandFinalsInsert(
        run,
        { name: sourceName, hash: sourceHash, simulated },
        current?.scope ?? [],
      );
      if (!live.current.mounted || live.current.settings !== captured) {
        writingLock.current = false;
        return;
      }
      onReportInsert(insert);
      setComputed((c) =>
        c
          ? {
              ...c,
              written: true,
              notice: '已交给报告与路演分镜，写入对应的蓝图章节；可在编辑器里撤销。',
            }
          : c,
      );
    } catch (error) {
      writingLock.current = false;
      setComputed((c) => (c ? { ...c, notice: `未能写入报告，${(error as Error).message}` } : c));
    }
  };

  const renderSelect = (
    labelText: string,
    value: number | null,
    onChange: (next: number | null) => void,
    pool = numeric,
  ) => (
    <label className={styles.field}>
      {labelText}
      <select
        aria-label={labelText}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">请选择</option>
        {pool.map((c) => (
          <option key={c.index} value={c.index}>
            {colName(c.index)}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className={styles.panel} data-testid="grand-finals-methods-panel">
      <div className={styles.methods} role="radiogroup" aria-label="总决赛高阶与特种方法">
        {GRAND_FINALS_METHODS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={method === m.id}
            className={styles.method}
            onClick={() => setMethod(m.id)}
          >
            <b>{m.title}</b>
            <span>{m.use}</span>
          </button>
        ))}
      </div>

      <div className={styles.body}>
        <div className={styles.setup}>
          {method === 'kano' && (
            <>
              <label className={styles.field}>
                五档编码方向
                <select
                  aria-label="五档编码方向"
                  value={kanoPolarity}
                  onChange={(e) =>
                    setKanoPolarity(
                      e.target.value as '1_like_to_5_dislike' | '5_like_to_1_dislike',
                    )
                  }
                >
                  <option value="1_like_to_5_dislike">1 = 喜欢 … 5 = 不喜欢（标准 KANO 五档）</option>
                  <option value="5_like_to_1_dislike">5 = 喜欢 … 1 = 不喜欢（反向编码）</option>
                </select>
              </label>
              {kanoPairs.map((pair, idx) => (
                <fieldset key={idx} className={styles.matrix}>
                  <legend>第 {idx + 1} 组配对需求属性</legend>
                  <label className={styles.field}>
                    属性名称（可选）
                    <input
                      type="text"
                      aria-label={`第 ${idx + 1} 组属性名称`}
                      placeholder="留空则从题干自动提取"
                      value={pair.name}
                      onChange={(e) =>
                        setKanoPairs((prev) =>
                          prev.map((item, j) => (j === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                    />
                  </label>
                  {renderSelect(
                    `第 ${idx + 1} 组正向具备题列`,
                    pair.functionalCol,
                    (v) =>
                      setKanoPairs((prev) =>
                        prev.map((item, j) => (j === idx ? { ...item, functionalCol: v } : item)),
                      ),
                    categories,
                  )}
                  {renderSelect(
                    `第 ${idx + 1} 组反向不具备题列`,
                    pair.dysfunctionalCol,
                    (v) =>
                      setKanoPairs((prev) =>
                        prev.map((item, j) => (j === idx ? { ...item, dysfunctionalCol: v } : item)),
                      ),
                    categories,
                  )}
                  {kanoPairs.length > 1 && (
                    <button
                      type="button"
                      className={styles.method}
                      onClick={() => setKanoPairs((prev) => prev.filter((_, j) => j !== idx))}
                    >
                      移除第 {idx + 1} 组配对
                    </button>
                  )}
                </fieldset>
              ))}
              {kanoPairs.length < 12 && (
                <button
                  type="button"
                  className={styles.method}
                  onClick={() =>
                    setKanoPairs((prev) => [
                      ...prev,
                      { name: '', functionalCol: null, dysfunctionalCol: null },
                    ])
                  }
                >
                  新增一组 KANO 正反配对题
                </button>
              )}
            </>
          )}

          {method === 'fsqca' && (
            <>
              {renderSelect('结果变量列', fsqcaOutcome, (v) => {
                setFsqcaOutcome(v);
                if (v !== null) setFsqcaConditions((prev) => prev.filter((c) => c !== v));
              })}
              <fieldset className={styles.columns}>
                <legend>前因条件变量列（选择 2–5 个）</legend>
                {numeric
                  .filter((c) => c.index !== fsqcaOutcome)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`前因条件 ${colName(c.index)}`}
                        checked={fsqcaConditions.includes(c.index)}
                        onChange={() => toggleInList(fsqcaConditions, setFsqcaConditions, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                原始一致性阈值
                <input
                  type="number"
                  aria-label="原始一致性阈值"
                  min={0.5}
                  max={1}
                  step={0.05}
                  value={fsqcaConsistency}
                  onChange={(e) =>
                    setFsqcaConsistency(Math.max(0.5, Math.min(1, Number(e.target.value) || 0.8)))
                  }
                />
              </label>
              <label className={styles.field}>
                PRI 一致性阈值
                <input
                  type="number"
                  aria-label="PRI 一致性阈值"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={fsqcaPri}
                  onChange={(e) =>
                    setFsqcaPri(Math.max(0.3, Math.min(1, Number(e.target.value) || 0.7)))
                  }
                />
              </label>
            </>
          )}

          {method === 'mediation' && (
            <>
              {renderSelect('核心自变量 X', medX, setMedX)}
              {renderSelect('中介变量 M', medM, setMedM)}
              {renderSelect('因变量 Y', medY, setMedY)}
              <fieldset className={styles.columns}>
                <legend>控制协变量（可选）</legend>
                {numeric
                  .filter((c) => c.index !== medX && c.index !== medM && c.index !== medY)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`中介控制变量 ${colName(c.index)}`}
                        checked={medCovs.includes(c.index)}
                        onChange={() => toggleInList(medCovs, setMedCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'psm' && (
            <>
              {renderSelect('处理分组列（0 / 1 编码，1 = 处理组）', psmTreatment, setPsmTreatment, categories)}
              {renderSelect('结果变量列', psmOutcome, setPsmOutcome)}
              <fieldset className={styles.columns}>
                <legend>匹配前混杂协变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== psmTreatment && c.index !== psmOutcome)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`匹配协变量 ${colName(c.index)}`}
                        checked={psmCovs.includes(c.index)}
                        onChange={() => toggleInList(psmCovs, setPsmCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                卡尺乘数（倾向得分标准差倍数）
                <input
                  type="number"
                  aria-label="卡尺乘数"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={psmCaliper}
                  onChange={(e) =>
                    setPsmCaliper(Math.max(0.05, Math.min(1, Number(e.target.value) || 0.2)))
                  }
                />
              </label>
            </>
          )}

          {method === 'post_stratify' && (
            <>
              {renderSelect(
                '样本人口统计分层列',
                stratumCol,
                (v) => {
                  setStratumCol(v);
                  setYearbookTargets({});
                },
                categories,
              )}
              <label className={styles.field}>
                统计年鉴基准来源名称
                <input
                  type="text"
                  aria-label="统计年鉴基准来源名称"
                  value={yearbookSource}
                  onChange={(e) => setYearbookSource(e.target.value)}
                />
              </label>
              {stratumCategories.length > 0 && (
                <fieldset className={styles.matrix}>
                  <legend>各分层统计年鉴总体基准占比（%）</legend>
                  {stratumCategories.map((item) => (
                    <label key={item.category}>
                      {item.category}（样本 {item.count} 份 · {item.samplePct.toFixed(1)}%）
                      <input
                        type="number"
                        aria-label={`${item.category} 年鉴基准占比`}
                        min={0.01}
                        max={100}
                        step="any"
                        value={yearbookTargets[item.category] ?? item.samplePct.toFixed(2)}
                        onChange={(e) =>
                          setYearbookTargets((prev) => ({
                            ...prev,
                            [item.category]: e.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}

          {method === 'moderation' && (
            <>
              {renderSelect('调节模型自变量 X', modX, setModX)}
              {renderSelect('调节变量 W（自动均值中心化）', modW, setModW)}
              {renderSelect('调节模型因变量 Y', modY, setModY)}
              <label className={styles.field}>
                标准误估计方式
                <select
                  aria-label="标准误估计方式"
                  value={modSeType}
                  onChange={(e) => setModSeType(e.target.value as 'hc1' | 'ols')}
                >
                  <option value="hc1">HC1 异方差稳健标准误（推荐）</option>
                  <option value="ols">经典最小二乘标准误</option>
                </select>
              </label>
              <fieldset className={styles.columns}>
                <legend>调节控制协变量（可选）</legend>
                {numeric
                  .filter((c) => c.index !== modX && c.index !== modW && c.index !== modY)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`调节控制变量 ${colName(c.index)}`}
                        checked={modCovs.includes(c.index)}
                        onChange={() => toggleInList(modCovs, setModCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'subgroup_forest' && (
            <>
              {renderSelect('亚组预测变量 X', subX, setSubX)}
              {renderSelect('亚组结果变量 Y', subY, setSubY)}
              {renderSelect('亚组人口学或情境分层列', subGroupCol, setSubGroupCol, categories)}
              <fieldset className={styles.columns}>
                <legend>亚组控制协变量（可选）</legend>
                {numeric
                  .filter((c) => c.index !== subX && c.index !== subY && c.index !== subGroupCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`亚组控制变量 ${colName(c.index)}`}
                        checked={subCovs.includes(c.index)}
                        onChange={() => toggleInList(subCovs, setSubCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'did' && (
            <>
              {renderSelect(
                '处理组标识列（0 / 1 编码，1 = 干预组）',
                didTreatCol,
                setDidTreatCol,
                categories,
              )}
              {renderSelect('观测时期或轮次数值列', didTimeCol, (v) => {
                setDidTimeCol(v);
                setDidPolicyPeriod('');
              })}
              {renderSelect('双重差分结果变量列', didOutcomeCol, setDidOutcomeCol)}
              {didPeriods.length >= 2 && (
                <label className={styles.field}>
                  政策干预起始期
                  <select
                    aria-label="政策干预起始期"
                    value={didPolicyPeriod}
                    onChange={(e) => setDidPolicyPeriod(e.target.value)}
                  >
                    <option value="">自动采用观测中位分界期</option>
                    {didPeriods.slice(1).map((p) => (
                      <option key={p.period} value={String(p.period)}>
                        第 {p.period} 期及之后（本期样本 {p.count} 份）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <fieldset className={styles.columns}>
                <legend>双重差分控制协变量（可选）</legend>
                {numeric
                  .filter(
                    (c) =>
                      c.index !== didTreatCol &&
                      c.index !== didTimeCol &&
                      c.index !== didOutcomeCol,
                  )
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`双重差分控制变量 ${colName(c.index)}`}
                        checked={didCovs.includes(c.index)}
                        onChange={() => toggleInList(didCovs, setDidCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'ordinal_brant' && (
            <>
              {renderSelect('定序结果变量列（3–7 级有序编码）', ordOutcomeCol, (v) => {
                setOrdOutcomeCol(v);
                if (v !== null) setOrdPredictors((prev) => prev.filter((c) => c !== v));
              })}
              <fieldset className={styles.columns}>
                <legend>解释变量与控制协变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== ordOutcomeCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`定序解释变量 ${colName(c.index)}`}
                        checked={ordPredictors.includes(c.index)}
                        onChange={() => toggleInList(ordPredictors, setOrdPredictors, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'latent_profile' && (
            <>
              <fieldset className={styles.columns}>
                <legend>潜在剖面外显指标列（选择 2–12 个）</legend>
                {numeric.map((c) => (
                  <label key={c.index}>
                    <input
                      type="checkbox"
                      aria-label={`潜在剖面指标 ${colName(c.index)}`}
                      checked={lpaIndicators.includes(c.index)}
                      onChange={() => toggleInList(lpaIndicators, setLpaIndicators, c.index)}
                    />
                    {colName(c.index)}
                  </label>
                ))}
              </fieldset>
              <label className={styles.field}>
                候选最大剖面数上限
                <select
                  aria-label="候选最大剖面数上限"
                  value={String(lpaMaxK)}
                  onChange={(e) => setLpaMaxK(Math.max(3, Math.min(6, Number(e.target.value) || 5)))}
                >
                  <option value="4">遍历 K = 2..4</option>
                  <option value="5">遍历 K = 2..5（国赛推荐）</option>
                  <option value="6">遍历 K = 2..6</option>
                </select>
              </label>
              <label className={styles.field}>
                分类熵合格下限
                <input
                  type="number"
                  aria-label="分类熵合格下限"
                  min={0.5}
                  max={0.99}
                  step={0.05}
                  value={lpaEntropyMin}
                  onChange={(e) =>
                    setLpaEntropyMin(Math.max(0.5, Math.min(0.99, Number(e.target.value) || 0.8)))
                  }
                />
              </label>
            </>
          )}

          {method === 'psychometric_validity' && (
            <>
              {psyConstructs.map((grp, idx) => {
                const usedElsewhere = new Set(
                  psyConstructs.flatMap((other, j) => (j === idx ? [] : other.itemCols)),
                );
                return (
                  <fieldset key={idx} className={styles.matrix}>
                    <legend>第 {idx + 1} 个潜变量构念（至少勾选 2 题）</legend>
                    <label className={styles.field}>
                      潜变量构念名称
                      <input
                        type="text"
                        aria-label={`第 ${idx + 1} 个潜变量名称`}
                        value={grp.name}
                        onChange={(e) =>
                          setPsyConstructs((prev) =>
                            prev.map((item, j) =>
                              j === idx ? { ...item, name: e.target.value } : item,
                            ),
                          )
                        }
                      />
                    </label>
                    <div className={styles.columns}>
                      {numeric
                        .filter((c) => !usedElsewhere.has(c.index))
                        .map((c) => (
                          <label key={c.index}>
                            <input
                              type="checkbox"
                              aria-label={`第 ${idx + 1} 个潜变量题项 ${colName(c.index)}`}
                              checked={grp.itemCols.includes(c.index)}
                              onChange={() =>
                                setPsyConstructs((prev) =>
                                  prev.map((item, j) =>
                                    j === idx
                                      ? {
                                          ...item,
                                          itemCols: item.itemCols.includes(c.index)
                                            ? item.itemCols.filter((x) => x !== c.index)
                                            : [...item.itemCols, c.index],
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                            {colName(c.index)}
                          </label>
                        ))}
                    </div>
                    {psyConstructs.length > 2 && (
                      <button
                        type="button"
                        className={styles.method}
                        onClick={() =>
                          setPsyConstructs((prev) => prev.filter((_, j) => j !== idx))
                        }
                      >
                        移除第 {idx + 1} 个构念
                      </button>
                    )}
                  </fieldset>
                );
              })}
              {psyConstructs.length < 8 && (
                <button
                  type="button"
                  className={styles.method}
                  onClick={() =>
                    setPsyConstructs((prev) => [
                      ...prev,
                      { name: `潜变量 ${prev.length + 1}`, itemCols: [] },
                    ])
                  }
                >
                  新增一个潜变量构念
                </button>
              )}
              <label className={styles.field}>
                HTMT 区分效度阈值上限
                <input
                  type="number"
                  aria-label="HTMT 区分效度阈值上限"
                  min={0.7}
                  max={0.95}
                  step={0.05}
                  value={psyHtmtMax}
                  onChange={(e) =>
                    setPsyHtmtMax(Math.max(0.7, Math.min(0.95, Number(e.target.value) || 0.85)))
                  }
                />
              </label>
            </>
          )}

          {method === 'spatial_moran' && (
            <>
              {renderSelect('空间检验目标数值列', spatialValueCol, setSpatialValueCol)}
              {renderSelect('空间横坐标列（经度或网格 X）', spatialXCol, setSpatialXCol)}
              {renderSelect('空间纵坐标列（纬度或网格 Y）', spatialYCol, setSpatialYCol)}
              {renderSelect('空间单元名称列（可选）', spatialUnitCol, setSpatialUnitCol, categories)}
              <label className={styles.field}>
                空间邻接权重矩阵类型
                <select
                  aria-label="空间邻接权重矩阵类型"
                  value={spatialWeightMode}
                  onChange={(e) =>
                    setSpatialWeightMode(e.target.value as 'knn' | 'inverse_distance')
                  }
                >
                  <option value="knn">K 最近邻行标准化权重（推荐）</option>
                  <option value="inverse_distance">反欧氏距离行标准化权重</option>
                </select>
              </label>
              {spatialWeightMode === 'knn' && (
                <label className={styles.field}>
                  最近邻数量 K
                  <input
                    type="number"
                    aria-label="最近邻数量 K"
                    min={1}
                    max={15}
                    step={1}
                    value={spatialKnn}
                    onChange={(e) =>
                      setSpatialKnn(Math.max(1, Math.min(15, Number(e.target.value) || 4)))
                    }
                  />
                </label>
              )}
            </>
          )}

          {method === 'oster_sensitivity_bounds' && (
            <>
              {renderSelect('Oster 核心解释变量列', osterPredictor, setOsterPredictor)}
              {renderSelect('Oster 结果变量列', osterOutcome, setOsterOutcome)}
              <fieldset className={styles.columns}>
                <legend>Oster 已观测控制变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== osterPredictor && c.index !== osterOutcome)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`Oster 控制变量 ${colName(c.index)}`}
                        checked={osterControls.includes(c.index)}
                        onChange={() => toggleInList(osterControls, setOsterControls, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                最大可解释方差倍乘系数
                <input
                  type="number"
                  aria-label="最大可解释方差倍乘系数"
                  min={1.05}
                  max={2.5}
                  step={0.05}
                  value={osterRMaxMult}
                  onChange={(e) =>
                    setOsterRMaxMult(Math.max(1.05, Math.min(2.5, Number(e.target.value) || 1.3)))
                  }
                />
              </label>
              <label className={styles.field}>
                击穿选择比安全线阈值
                <input
                  type="number"
                  aria-label="击穿选择比安全线阈值"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={osterDeltaMin}
                  onChange={(e) =>
                    setOsterDeltaMin(Math.max(0.5, Math.min(3.0, Number(e.target.value) || 1.0)))
                  }
                />
              </label>
            </>
          )}

          {method === 'winsorize_subsample_robustness' && (
            <>
              {renderSelect('稳健性核心解释变量列', winPredictor, setWinPredictor)}
              {renderSelect('稳健性结果变量列', winOutcome, setWinOutcome)}
              {renderSelect('作答耗时质量列（可选）', winDurationCol, setWinDurationCol)}
              <fieldset className={styles.columns}>
                <legend>四规格稳健性控制变量列（可选）</legend>
                {numeric
                  .filter(
                    (c) =>
                      c.index !== winPredictor &&
                      c.index !== winOutcome &&
                      c.index !== winDurationCol,
                  )
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`稳健性控制变量 ${colName(c.index)}`}
                        checked={winControls.includes(c.index)}
                        onChange={() => toggleInList(winControls, setWinControls, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
            </>
          )}

          {method === 'raking_post_stratification' && (
            <>
              <label className={styles.field}>
                总体基准来源说明
                <input
                  type="text"
                  aria-label="总体基准来源说明"
                  value={rakingPopSource}
                  onChange={(e) => setRakingPopSource(e.target.value)}
                />
              </label>
              {rakingMargins.map((mDraft, idx) => {
                let cats: { category: string; count: number; samplePct: number }[] = [];
                if (mDraft.col !== null && mDraft.col >= 0 && mDraft.col < table.headers.length) {
                  try {
                    cats = inspectStratumCategories(table, mDraft.col, missingCodes);
                  } catch {
                    cats = [];
                  }
                }
                const defaultShare = cats.length > 0 ? (100 / cats.length).toFixed(2) : '50.00';
                return (
                  <fieldset key={idx} className={styles.matrix}>
                    <legend>第 {idx + 1} 个 Raking 分层校准维度</legend>
                    {renderSelect(
                      `第 ${idx + 1} 维人口学分层列`,
                      mDraft.col,
                      (nextCol) =>
                        setRakingMargins((prev) =>
                          prev.map((item, j) =>
                            j === idx ? { col: nextCol, targets: {} } : item,
                          ),
                        ),
                      categories,
                    )}
                    {cats.map((cItem) => (
                      <label key={cItem.category} className={styles.field}>
                        {cItem.category} 总体目标占比（样本 {cItem.samplePct.toFixed(1)}%）
                        <input
                          type="number"
                          aria-label={`第 ${idx + 1} 维 ${cItem.category} 总体目标占比`}
                          min={0.1}
                          max={99.9}
                          step={0.1}
                          value={mDraft.targets[cItem.category] ?? defaultShare}
                          onChange={(e) =>
                            setRakingMargins((prev) =>
                              prev.map((item, j) =>
                                j === idx
                                  ? {
                                      ...item,
                                      targets: {
                                        ...item.targets,
                                        [cItem.category]: e.target.value,
                                      },
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                    {rakingMargins.length > 1 && (
                      <button
                        type="button"
                        className={styles.method}
                        onClick={() =>
                          setRakingMargins((prev) => prev.filter((_, j) => j !== idx))
                        }
                      >
                        移除第 {idx + 1} 个分层维度
                      </button>
                    )}
                  </fieldset>
                );
              })}
              {rakingMargins.length < 3 && (
                <button
                  type="button"
                  className={styles.method}
                  onClick={() =>
                    setRakingMargins((prev) => [...prev, { col: null, targets: {} }])
                  }
                >
                  新增一个分层校准维度
                </button>
              )}
              {renderSelect('加权校准核心结果列（可选）', rakingOutcomeCol, setRakingOutcomeCol)}
            </>
          )}

          {method === 'doubly_robust_aipw' && (
            <>
              {renderSelect('AIPW 处理分组列（0 / 1 编码）', aipwTreatCol, setAipwTreatCol, categories)}
              {renderSelect('AIPW 结果变量列', aipwOutcomeCol, setAipwOutcomeCol)}
              <fieldset className={styles.columns}>
                <legend>AIPW 混杂协变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== aipwTreatCol && c.index !== aipwOutcomeCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`AIPW 协变量 ${colName(c.index)}`}
                        checked={aipwCovs.includes(c.index)}
                        onChange={() => toggleInList(aipwCovs, setAipwCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                共同支撑域越界处理策略
                <select
                  aria-label="共同支撑域越界处理策略"
                  value={aipwOverlapMode}
                  onChange={(e) => setAipwOverlapMode(e.target.value as 'clamp' | 'trim')}
                >
                  <option value="clamp">极端倾向权重截断保护（保留全样本，推荐）</option>
                  <option value="trim">剔除共同支撑域外样本（0.05–0.95 修剪）</option>
                </select>
              </label>
            </>
          )}

          {method === 'fdr_multiplicity_control' && (
            <>
              <fieldset className={styles.columns}>
                <legend>并列关联检验变量列（至少勾选 3 列，推荐 4 列及以上）</legend>
                {numeric.map((c) => (
                  <label key={c.index}>
                    <input
                      type="checkbox"
                      aria-label={`FDR 检验变量 ${colName(c.index)}`}
                      checked={fdrCols.includes(c.index)}
                      onChange={() => toggleInList(fdrCols, setFdrCols, c.index)}
                    />
                    {colName(c.index)}
                  </label>
                ))}
              </fieldset>
              <label className={styles.field}>
                族系显著性控制水平 α
                <input
                  type="number"
                  aria-label="族系显著性控制水平 α"
                  min={0.01}
                  max={0.2}
                  step={0.01}
                  value={fdrAlpha}
                  onChange={(e) =>
                    setFdrAlpha(Math.max(0.01, Math.min(0.2, Number(e.target.value) || 0.05)))
                  }
                />
              </label>
            </>
          )}

          {method === 'mixed_methods_triangulation' && (
            <>
              {renderSelect('三角互证定量结果变量列', triOutcomeCol, setTriOutcomeCol)}
              {triLinks.map((lk, idx) => (
                <fieldset key={idx} className={styles.matrix}>
                  <legend>第 {idx + 1} 条质性主轴 × 定量构念对位链路（A{idx + 1}）</legend>
                  <label className={styles.field}>
                    质性主轴编码范畴名称（可选）
                    <input
                      type="text"
                      aria-label={`第 ${idx + 1} 条质性主轴范畴名称`}
                      placeholder="留空则从量表构念名自动生成"
                      value={lk.axialCategory}
                      onChange={(e) =>
                        setTriLinks((prev) =>
                          prev.map((item, j) =>
                            j === idx ? { ...item, axialCategory: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className={styles.field}>
                    深访质性作用极性
                    <select
                      aria-label={`第 ${idx + 1} 条深访质性作用极性`}
                      value={lk.qualitativeDirection}
                      onChange={(e) =>
                        setTriLinks((prev) =>
                          prev.map((item, j) =>
                            j === idx
                              ? {
                                  ...item,
                                  qualitativeDirection: e.target.value as 'positive' | 'negative',
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="positive">正向促进（+）</option>
                      <option value="negative">负向阻滞痛点（-）</option>
                    </select>
                  </label>
                  {renderSelect(
                    `第 ${idx + 1} 条对应量表构念列`,
                    lk.predictorCol,
                    (nextCol) =>
                      setTriLinks((prev) =>
                        prev.map((item, j) =>
                          j === idx ? { ...item, predictorCol: nextCol } : item,
                        ),
                      ),
                  )}
                  {triLinks.length > 2 && (
                    <button
                      type="button"
                      className={styles.method}
                      onClick={() =>
                        setTriLinks((prev) => prev.filter((_, j) => j !== idx))
                      }
                    >
                      移除第 {idx + 1} 条互证链路
                    </button>
                  )}
                </fieldset>
              ))}
              {triLinks.length < 6 && (
                <button
                  type="button"
                  className={styles.method}
                  onClick={() =>
                    setTriLinks((prev) => [
                      ...prev,
                      { axialCategory: '', qualitativeDirection: 'positive', predictorCol: null },
                    ])
                  }
                >
                  新增一条构念互证链路
                </button>
              )}
              <label className={styles.field}>
                双人独立编码一致性 Cohen&apos;s κ
                <input
                  type="number"
                  aria-label="双人独立编码一致性"
                  min={0}
                  max={1}
                  step={0.01}
                  value={triKappa}
                  onChange={(e) =>
                    setTriKappa(Math.max(0, Math.min(1, Number(e.target.value) || 0.84)))
                  }
                />
              </label>
              <label className={styles.field}>
                预留饱和检验访谈新析出范畴数
                <input
                  type="number"
                  aria-label="预留饱和检验访谈新析出范畴数"
                  min={0}
                  max={10}
                  step={1}
                  value={triNewCodes}
                  onChange={(e) =>
                    setTriNewCodes(
                      Math.max(0, Math.min(10, Math.round(Number(e.target.value) || 0))),
                    )
                  }
                />
              </label>
            </>
          )}

          {method === 'sharp_rdd_discontinuity' && (
            <>
              {renderSelect('断点回归连续驱动变量列', rddRunningCol, setRddRunningCol)}
              {renderSelect('断点回归结果变量列', rddOutcomeCol, setRddOutcomeCol)}
              <label className={styles.field}>
                准入或政策阈值 c（可选）
                <input
                  type="text"
                  aria-label="准入或政策阈值"
                  placeholder="留空则默认取驱动变量样本中位数"
                  value={rddCutoffText}
                  onChange={(e) => setRddCutoffText(e.target.value)}
                />
              </label>
              <label className={styles.field}>
                局部线性核函数
                <select
                  aria-label="局部线性核函数"
                  value={rddKernel}
                  onChange={(e) => setRddKernel(e.target.value as RddKernelType)}
                >
                  <option value="triangular">三角核（边界方差最优，推荐）</option>
                  <option value="uniform">矩形均匀核（局部等权对照）</option>
                </select>
              </label>
            </>
          )}

          {method === 'entropy_balancing_att' && (
            <>
              {renderSelect('熵平衡处理分组列（0 / 1 编码）', ebalTreatCol, setEbalTreatCol, categories)}
              {renderSelect('熵平衡结果变量列', ebalOutcomeCol, setEbalOutcomeCol)}
              <fieldset className={styles.columns}>
                <legend>熵平衡校准协变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== ebalTreatCol && c.index !== ebalOutcomeCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`熵平衡协变量 ${colName(c.index)}`}
                        checked={ebalCovs.includes(c.index)}
                        onChange={() => toggleInList(ebalCovs, setEbalCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                熵平衡矩匹配阶数
                <select
                  aria-label="熵平衡矩匹配阶数"
                  value={ebalMomentOrder}
                  onChange={(e) => setEbalMomentOrder(Number(e.target.value) === 2 ? 2 : 1)}
                >
                  <option value={1}>一阶均值精确匹配（推荐）</option>
                  <option value={2}>一阶均值 + 连续协变量二阶方差匹配</option>
                </select>
              </label>
              <label className={styles.field}>
                控制组权重峰值倍数上界
                <input
                  type="number"
                  aria-label="控制组权重峰值倍数上界"
                  min={2}
                  max={50}
                  step={1}
                  value={ebalMaxWeightRatio}
                  onChange={(e) =>
                    setEbalMaxWeightRatio(
                      Math.max(2, Math.min(50, Number(e.target.value) || 10)),
                    )
                  }
                />
              </label>
            </>
          )}

          {method === 'fourway_mediation_decomposition' && (
            <>
              {renderSelect('四向分解核心自变量列', fwPredictor, setFwPredictor)}
              {renderSelect('四向分解中介变量列', fwMediator, setFwMediator)}
              {renderSelect('四向分解结果变量列', fwOutcome, setFwOutcome)}
              <fieldset className={styles.columns}>
                <legend>四向分解控制协变量列（可选）</legend>
                {numeric
                  .filter(
                    (c) =>
                      c.index !== fwPredictor &&
                      c.index !== fwMediator &&
                      c.index !== fwOutcome,
                  )
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`四向分解协变量 ${colName(c.index)}`}
                        checked={fwCovs.includes(c.index)}
                        onChange={() => toggleInList(fwCovs, setFwCovs, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                渐近标准误模式
                <select
                  aria-label="四向分解标准误模式"
                  value={fwSeMode}
                  onChange={(e) => setFwSeMode(e.target.value as FourWaySeMode)}
                >
                  <option value="hc1">HC1 异方差稳健 Delta 标准误（推荐）</option>
                  <option value="ols">经典同方差 OLS Delta 标准误</option>
                </select>
              </label>
            </>
          )}

          {method === 'synthetic_control_placebo' && (
            <>
              {renderSelect('合成控制单元标识列', scmUnitCol, setScmUnitCol, categories)}
              {renderSelect('合成控制观测时期列', scmTimeCol, setScmTimeCol)}
              {renderSelect('合成控制结果指标列', scmOutcomeCol, setScmOutcomeCol)}
              <label className={styles.field}>
                试点干预单元（可选）
                <select
                  aria-label="试点干预单元"
                  value={scmTreatedUnit}
                  onChange={(e) => setScmTreatedUnit(e.target.value)}
                >
                  <option value="">默认排位首个平衡单元</option>
                  {scmUnits.map((u) => (
                    <option key={u.category} value={u.category}>
                      {u.category}（{u.count} 条记录）
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                政策介入起始期（可选）
                <select
                  aria-label="政策介入起始期"
                  value={scmInterventionTime}
                  onChange={(e) => setScmInterventionTime(e.target.value)}
                >
                  <option value="">自动识别前后分界期（前 60% 为干预前）</option>
                  {scmPeriods.map((p) => (
                    <option key={p.period} value={String(p.period)}>
                      第 {p.period} 期（{p.count} 条记录）
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {method === 'honest_uplift_qini_policy' && (
            <>
              {renderSelect('增益树干预分组列（0 / 1 编码）', upliftTreatCol, setUpliftTreatCol, categories)}
              {renderSelect('增益树目标结果列', upliftOutcomeCol, setUpliftOutcomeCol)}
              <fieldset className={styles.columns}>
                <legend>诚实分裂搜索特征协变量列（至少 1 个）</legend>
                {numeric
                  .filter((c) => c.index !== upliftTreatCol && c.index !== upliftOutcomeCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`增益树特征 ${colName(c.index)}`}
                        checked={upliftFeatures.includes(c.index)}
                        onChange={() => toggleInList(upliftFeatures, setUpliftFeatures, c.index)}
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                诚实策略树最大叶节点数
                <select
                  aria-label="诚实策略树最大叶节点数"
                  value={upliftMaxLeaves}
                  onChange={(e) =>
                    setUpliftMaxLeaves(Math.max(2, Math.min(4, Number(e.target.value) || 4)))
                  }
                >
                  <option value={2}>2 叶二分高敏/低敏群组</option>
                  <option value={3}>3 叶梯度靶向群组</option>
                  <option value={4}>4 叶精细分层群组（推荐）</option>
                </select>
              </label>
              <label className={styles.field}>
                边际投放成本阈值 c
                <input
                  type="number"
                  aria-label="边际投放成本阈值"
                  step={0.05}
                  value={upliftCostText}
                  onChange={(e) => setUpliftCostText(e.target.value)}
                />
              </label>
            </>
          )}

          {method === 'conjoint_partworth_wtp' && (
            <>
              {renderSelect('联合分析偏好评分结果列', conjointOutcomeCol, setConjointOutcomeCol)}
              {renderSelect('联合分析连续价格列', conjointPriceCol, setConjointPriceCol)}
              <fieldset className={styles.columns}>
                <legend>联合分析离散属性列（至少 1 个）</legend>
                {categories
                  .filter((c) => c.index !== conjointOutcomeCol && c.index !== conjointPriceCol)
                  .map((c) => (
                    <label key={c.index}>
                      <input
                        type="checkbox"
                        aria-label={`联合分析属性 ${colName(c.index)}`}
                        checked={conjointAttrCols.includes(c.index)}
                        onChange={() =>
                          toggleInList(conjointAttrCols, setConjointAttrCols, c.index)
                        }
                      />
                      {colName(c.index)}
                    </label>
                  ))}
              </fieldset>
              <label className={styles.field}>
                边际支付意愿标准误模式
                <select
                  aria-label="联合分析标准误模式"
                  value={conjointSeMode}
                  onChange={(e) => setConjointSeMode(e.target.value as ConjointSeMode)}
                >
                  <option value="hc1">HC1 异方差稳健 Delta 标准误（推荐）</option>
                  <option value="ols">经典同方差 OLS Delta 标准误</option>
                </select>
              </label>
              <label className={styles.field}>
                价格货币单位
                <input
                  type="text"
                  aria-label="价格货币单位"
                  maxLength={12}
                  value={conjointCurrencyUnit}
                  onChange={(e) => setConjointCurrencyUnit(e.target.value)}
                />
              </label>
            </>
          )}

          <button type="button" className={styles.primary} onClick={compute}>
            计算特种方法
          </button>
          <p className={styles.note}>
            完整案例直接计算，缺失编码绝不插补。
            {simulated ? '当前是教学模拟数据，写进报告时会自动声明。' : ''}
          </p>
        </div>

        <div className={styles.result} aria-live="polite">
          {!run ? (
            <p className={styles.empty}>
              选择总决赛高阶或特种方法并完成变量设置后点击“计算特种方法”，此处将预览方法说明、公式、标准三线表与实证解读。
            </p>
          ) : 'refused' in run ? (
            <p className={styles.error} role="alert">
              {run.refused}
            </p>
          ) : (
            <>
              <p>
                <Prose text={run.writing.text} />
              </p>
              {run.writing.formulas.map((tex, i) => (
                <Formula key={i} tex={tex} copyable={false} compact />
              ))}
              <p className={styles.where}>
                <Prose text={run.writing.where} />
              </p>
              <p className={styles.caption}>{run.writing.table.caption}</p>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      {run.writing.table.headers.map((h) => {
                        const n = /（n = \d+）$/u.exec(h)?.[0];
                        return (
                          <th key={h} scope="col">
                            {n ? (
                              <>
                                {h.slice(0, -n.length)}
                                <span className={styles.headN}>{n}</span>
                              </>
                            ) : (
                              h
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {run.writing.table.rows.map((row, i) => (
                      <tr key={i}>
                        {row.map((cell, j) => (
                          <td key={j}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.tableNote}>
                <Prose text={run.writing.table.note} />
              </p>
              {run.warnings.map((w) => (
                <p key={w} className={styles.where}>
                  <Prose text={`方法学提示：${w}`} />
                </p>
              ))}
              <p>
                <Prose text={`由表可知，${run.writing.reading}`} />
              </p>
              <div className={styles.actions}>
                <span>
                  n = {run.n}（共 {run.total}）
                </span>
                {onReportInsert && (
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={!!current?.written}
                    onClick={write}
                  >
                    {current?.written ? '已写进报告' : '写进报告'}
                  </button>
                )}
              </div>
              {notice && (
                <p className={styles.notice} role="status">
                  {notice}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
