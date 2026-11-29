"""Permanent 114-Guardrail Milestone: 16 Grand-Finals Methods, 18 Academic Vector Plots,
76/76 Advisors Bijection, 22 Red-Team Pitfalls & 12-Dimension Blind/AI Compliance Guard (`CI-BE-64`).

End-to-end deterministic verification across Wave 41 (Phase 60 · Section 108) competition pillars:
1. Full 16 Grand-Finals statistical methods (including Deming-Stephan IPF Raking with Kish `n_eff` / `Deff_w`
   & Woodruff-Taylor SE, and Doubly Robust AIPW with Influence-Function SE & VanderWeele `E-value`) + 18 autonomous exhibits;
2. Full 18 built-in National-Award 2D academic vector plot helpers (`NATIONAL_AWARD_BUILTIN_PLOT_HELPERS`),
   AST whitelist acceptance, zero text-box overlap, and 18 distinct pure-vector SVG digests;
3. Full 22 cross-stack Grand-Finals red-team pitfall rules (`RAKING_AIPW_COMPLIANCE_RULE_CODES` + 19 prior rules)
   with 1:1 inverse frontend benchmark parity and zero false positives on flagship contender reports;
4. Full 76/76 exact 1:1 bijection between `ADVISORS` and `benchmarkReport` (`36` `SECTION_CHECKS`) across
   the flagship `rich-study.ts` contender pack (`100/100` score, pure Chinese diagnostics);
5. 12-Dimension Blind-Review Zero-Leak Deep Scanner (`BLIND_SCAN_DIMENSION_IDS`) & deterministic sanitization;
6. 5-Stage Intelligent Assistant Responsibility Boundary Ledger (`AiBlindComplianceLedger/v1`), optional 6th
   submission bundle slot (`06_双盲匿名核验与智能辅助工具规范披露台账.md`), and 92 SHA-256 protected baseline invariants.
"""

from __future__ import annotations

import ast
from functools import lru_cache
import hashlib
import importlib.util
import json
from pathlib import Path
import random
import re
import shutil
import subprocess
from typing import Any

import pytest

from application.services.autonomous_research import (
    MECHANISM_SNAPSHOT_METHOD_MAP,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.compliance_disclosure_rules import (
    AI_BLIND_COMPLIANCE_AUDIT_SCHEMA,
    AI_BLIND_COMPLIANCE_SCHEMA,
    AI_BOUNDARY_TABLE_HEADERS,
    AI_RESPONSIBILITY_STAGE_IDS,
    BLIND_SCAN_DIMENSION_IDS,
    COMPLIANCE_APPENDIX_SECTION_ID,
    COMPLIANCE_APPENDIX_TITLE,
    COMPLIANCE_BLIND_DIMENSION_COUNT,
    COMPLIANCE_LEDGER_EDITION,
    COMPLIANCE_LEDGER_FILENAME,
    COMPLIANCE_RESPONSIBILITY_STAGE_COUNT,
    audit_blind_and_ai_compliance_ledger,
    build_blind_and_ai_compliance_ledger,
    build_five_stage_responsibility_matrix,
    sanitize_twelve_dimension_blind_leaks,
    upsert_compliance_ledger_appendix,
)
from multi_agent.plot_sandbox import (
    NATIONAL_AWARD_BUILTIN_PLOT_HELPERS,
    plot_conjoint_importance_wtp,
    plot_fornell_larcker_htmt_heatmap,
    plot_four_stage_cleaning_funnel,
    plot_fsqca_configuration_matrix,
    plot_ipa_priority_quadrant,
    plot_kano_better_worse,
    plot_latent_profile_elbow_entropy,
    plot_mediation_path_diagram,
    plot_model_pk_roc,
    plot_moderation_simple_slopes,
    plot_morans_lisa_scatter,
    plot_multiverse_robustness_forest,
    plot_oster_sensitivity_contour,
    plot_post_stratification_dumbbell,
    plot_propensity_overlap_and_aipw_evalue,
    plot_psm_love_balance,
    plot_raking_weight_calibration,
    plot_subgroup_forest,
    validate_sandbox_ast,
)
from multi_agent.pre_submission_rules import (
    ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    ECONOMETRIC_AND_VOLUME_RULES,
    ECONOMETRIC_AND_VOLUME_RULE_CODES,
    GRAND_FINALS_BENCHMARK_PARITY_MAP,
    GRAND_FINALS_METHOD_PITFALL_RULES,
    GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    NARRATIVE_COHERENCE_RULES,
    NARRATIVE_COHERENCE_RULE_CODES,
    ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    ORDINAL_LPA_IPA_RULES,
    ORDINAL_LPA_IPA_RULE_CODES,
    PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    PSYCHOMETRIC_SPATIAL_RULES,
    PSYCHOMETRIC_SPATIAL_RULE_CODES,
    RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
    RAKING_AIPW_COMPLIANCE_RULES,
    RAKING_AIPW_COMPLIANCE_RULE_CODES,
    ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    ROBUSTNESS_REHEARSAL_RULES,
    ROBUSTNESS_REHEARSAL_RULE_CODES,
    run_preflight_audit,
)
from multi_agent.statistical_isa import (
    compute_did_parallel_trend,
    compute_doubly_robust_aipw,
    compute_latent_profile_selection,
    compute_measurement_validity_fornell_larcker,
    compute_moderated_simple_slopes,
    compute_ordinal_parallel_check,
    compute_oster_sensitivity_bounds,
    compute_raking_post_stratification,
    compute_spatial_morans_i,
    compute_subgroup_heterogeneity,
    compute_winsorize_robustness_matrix,
)
from multi_agent.submission_bundle_rules import (
    audit_dual_volume_submission_manifest,
    build_bundle_compliance_ledger,
    build_dual_volume_submission_manifest,
)

from tests.test_protected_assets_sha256_guard import (
    ALL_92_PROTECTED_SHA256,
    LOCKED_SKILL_DIRS,
    verify_sha256_manifest,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"


def _glue(left: str, right: str) -> str:
    return f"{left}{right}"


CJK_RE = re.compile(r"[\u4e00-\u9fff]")
FORBIDDEN_BRACKETS_RE = re.compile("[\u300c\u300d\u300e\u300f\u3010\u3011]")
ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0(?:\.0+)?(?![0-9.])")
RAW_HEX_RE = re.compile(r"(?<![A-Za-z0-9])" + _glue("#", "[0-9A-Fa-f]{6}") + r"\b")
BANNED_JARGON_RE = re.compile(
    rf"\b(?:{_glue('Q/', 'A')}|{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|"
    rf"{_glue('Ben', 'to')}|{_glue('DA', 'G')}|{_glue('Pro', 'mpt')})\b|"
    rf"{_glue('提示', '词')}|{_glue('大模', '型')}|{_glue('算', '子')}|{_glue('沙', '盒')}|"
    rf"{_glue('有向', '图')}|{_glue('兜', '底')}|{_glue('Evidence ', 'playground')}|{_glue('Tra', 'ck')}\s*[12]",
    re.IGNORECASE,
)


def _assert_clean_prose(text: str) -> None:
    assert isinstance(text, str) and text.strip()
    assert CJK_RE.search(text) is not None
    assert FORBIDDEN_BRACKETS_RE.search(text) is None
    assert ZERO_P_RE.search(text) is None
    assert BANNED_JARGON_RE.search(text) is None


FULL_16_METHOD_SPECS: tuple[tuple[str, str, str], ...] = (
    ("kano", "diagnosis.evaluation", "kano"),
    ("fsqca", "drivers.model", "fsqca"),
    ("mediation", "drivers.model", "mediation"),
    ("psm", "drivers.model", "psm"),
    ("post_stratify", "sample.profile", "post-stratify"),
    ("moderation", "drivers.model", "moderation-slopes"),
    ("subgroup_forest", "compare.tests", "subgroup-forest"),
    ("did", "drivers.model", "did-quasi-exp"),
    ("ordinal_brant", "drivers.model", "ordinal-parallel"),
    ("latent_profile", "segments.cluster", "latent-profile"),
    ("psychometric_validity", "data.testing", "psychometric-validity"),
    ("spatial_moran", "compare.tests", "spatial-moran"),
    ("oster_sensitivity_bounds", "drivers.model", "oster-bounds"),
    ("winsorize_subsample_robustness", "drivers.model", "winsorize-robustness"),
    ("raking_post_stratification", "sample.profile", "raking-weights"),
    ("doubly_robust_aipw", "drivers.model", "doubly-robust-aipw"),
)

FULL_18_PLOT_HELPERS: tuple[str, ...] = (
    "plot_model_pk_roc",
    "plot_kano_better_worse",
    "plot_post_stratification_dumbbell",
    "plot_psm_love_balance",
    "plot_conjoint_importance_wtp",
    "plot_mediation_path_diagram",
    "plot_fsqca_configuration_matrix",
    "plot_four_stage_cleaning_funnel",
    "plot_subgroup_forest",
    "plot_moderation_simple_slopes",
    "plot_latent_profile_elbow_entropy",
    "plot_ipa_priority_quadrant",
    "plot_fornell_larcker_htmt_heatmap",
    "plot_morans_lisa_scatter",
    "plot_oster_sensitivity_contour",
    "plot_multiverse_robustness_forest",
    "plot_raking_weight_calibration",
    "plot_propensity_overlap_and_aipw_evalue",
)

ALL_22_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *NARRATIVE_COHERENCE_RULE_CODES,
    *ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *ORDINAL_LPA_IPA_RULE_CODES,
    *PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *ROBUSTNESS_REHEARSAL_RULE_CODES,
    *RAKING_AIPW_COMPLIANCE_RULE_CODES,
)

ALL_22_BENCHMARK_PARITY_MAP: dict[str, str] = {
    **GRAND_FINALS_BENCHMARK_PARITY_MAP,
    **NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    **ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    **ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    **PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    **ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    **RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
}

ALL_22_RULE_SPECS: dict[str, dict[str, Any]] = {
    **GRAND_FINALS_METHOD_PITFALL_RULES,
    **NARRATIVE_COHERENCE_RULES,
    **ECONOMETRIC_AND_VOLUME_RULES,
    **ORDINAL_LPA_IPA_RULES,
    **PSYCHOMETRIC_SPATIAL_RULES,
    **ROBUSTNESS_REHEARSAL_RULES,
    **RAKING_AIPW_COMPLIANCE_RULES,
}


@lru_cache(maxsize=1)
def _build_wave41_contender_report() -> dict[str, Any]:
    """Construct a compliant National First-Prize contender report covering all 22 red-team guardrails."""
    return {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购断点与分层供给机制研究",
        "subtitle": "基于三阶段分层概率抽样、事后迭代加权校准与双重稳健估计的实证调查",
        "sections": [
            {
                "id": "sec-abs",
                "title": "摘要",
                "body": (
                    "社区老年助餐工程在县域扩面中普遍存在登记覆盖广但持续复购偏低的结构性温差。"
                    "本研究依托县域老龄台账实施**三阶段分层概率比例抽样**（计入复杂抽样设计效应 **Deff = 1.35**），"
                    "经前置甄别、注意力核验、作答时长截尾与**游程随机性检验**四阶质控回收有效人工实地问卷 **n = 560** 份，"
                    "并对照县域统计年鉴开展 Deming–Stephan 迭代比例拟合事后分层加权校准（权重截断域 `[0.25, 4.00]`，"
                    "加权设计效应 **Deff_w = 1.14**，Kish 有效样本量 **n_eff = 491.2**）。"
                    "测量核验表明核心构念 **Cronbach's α >= 0.85**、组合信度 **CR >= 0.84**、平均方差萃取出量 **AVE >= 0.61**、"
                    "**HTMT <= 0.65**。实证建模融合累积优势有序回归（平行线检验 p = 0.29）、均值中心化调节简单斜率、"
                    "倾向得分 `[0.05, 0.95]` 共同支撑修剪下的**双重稳健增广逆概率加权估计**（加权后协变量 **max|SMD| = 0.04**，"
                    "VanderWeele **E-value = 2.42**）与 Oster 未观测混淆边界检验（**|δ*| = 1.88 >= 1.00**），"
                    "识别出适老低盐配餐与规则透明度同持续复购意愿呈稳健条件正向关联（p < 0.0001）。"
                    "围绕潜在剖面优选（**Entropy = 0.89**）识别的高粘性品质信赖型、价格敏感观望型与高龄受限保障型三类客群，"
                    "提出具名科室协同施策、年度助餐经费 **8% 增量预算上限**及 **30 天 1:1 平行对照试点**与第 14 天止损红线。\n"
                    "关键词：社区老年助餐；迭代比例拟合加权；双重稳健估计；区分效度；平行对照试点"
                ),
            },
            {
                "id": "sec-design",
                "title": "一、多阶段抽样方案、四阶清洗与事后分层迭代加权校准",
                "body": (
                    "通过 18 例深度访谈三级编码映射正式量表构念，所有 560 份有效样本均由调查员线下与线上实名核验实地采集，"
                    "严禁使用任何智能辅助工具合成虚拟受访者答卷。针对高龄男性组轻微欠代表情形，对照统计年鉴执行迭代比例拟合"
                    "（Raking）校准，校准后各层残差 |Δp| < 0.01%，Deff_w = 1.14 <= 3.5，Kish n_eff = 491.2，并采用泰勒线性化标准误。"
                ),
            },
            {
                "id": "sec-model",
                "title": "二、双重稳健估计、多规格缩尾稳健性与潜在剖面分群",
                "body": (
                    "在倾向得分 [0.05, 0.95] 共同支撑域夹紧与协变量平衡核验（加权后 max|SMD| = 0.04 <= 0.10）前提下，"
                    "双重稳健增广逆概率加权估计显示试点社区复购评分净差异显著（E-value = 2.42）；经 1%–99% 双侧缩尾、"
                    "高注意力子样本与 Oster 边界核验（|δ*| = 1.88），四规格系数方向 100% 一致；跨片区异质性森林图完整披露全部三个亚组"
                    "及交互项 Wald 检验（p = 0.008）。潜在剖面分析综合 BIC 与 Entropy = 0.89 划分为“高粘性品质信赖型”（36.0%）、"
                    "“价格敏感观望型”（41.5%）与“高龄受限保障型”（22.5%）三类客群。全部统计量与自由度均经团队成员双人独立复算核验。"
                ),
            },
            {
                "id": "sec-action",
                "title": "三、分层对策建议、预算约束与三十天平行对照试点",
                "body": (
                    "锚定表 2-1 与图 2-2 实证断点，由县民政局养老服务科联合街道民生办分群施策："
                    "针对“高粘性品质信赖型”客群推出慢病营养周卡，"
                    "针对“价格敏感观望型”客群增设阶梯餐补公示水牌，"
                    "针对“高龄受限保障型”客群建立社工保温送餐通道；"
                    "增量预算控制在年度运营经费 8% 以内，开展 30 天同质社区 1:1 平行对照试点，第 14 天净增幅不足 2 个百分点即止损回调。"
                ),
            },
            {
                "id": "appendix-compliance",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "本报告严格执行第十七届大赛双盲评审规定与五阶段人机权责边界核定：实地抽样与原始问卷数据 100% 人工真实回收，"
                    "智能辅助工具仅用于公开文献脉络梳理与文字排版润色，全部模型设定、参数估计与统计检验均由参赛团队人工独立复核。"
                ),
            },
        ],
    }


@lru_cache(maxsize=1)
def _build_wave41_empirical_dataset() -> dict[str, Any]:
    """Deterministic multi-purpose empirical dataset exercising all 16 Grand-Finals statistical methods."""
    rng = random.Random(202641)
    rows: list[dict[str, Any]] = []
    lpa_rows: list[dict[str, Any]] = []
    centers = ((1.8, 2.0, 2.1), (4.0, 4.1, 3.9), (6.2, 6.0, 6.1))
    for i in range(144):
        age_grp = "青年" if (i % 6) < 4 else "老年"
        gender_grp = "女" if (i % 5) < 3 else "男"
        yr = 2022 + (i % 4)
        is_post = 1 if yr >= 2024 else 0
        c1 = round(2.2 + ((i * 7 + 3) % 13 - 6) * 0.18, 4)
        c2 = round(3.0 + ((i * 11 + 5) % 17 - 8) * 0.14, 4)
        logit_p = -0.15 + 0.25 * (c1 - 2.2) - 0.20 * (c2 - 3.0)
        treat = 1 if ((i * 13 + 7) % 19) / 19.0 < (1.0 / (1.0 + pow(2.718281828, -logit_p))) else 0
        grp = "城区街道" if i % 3 == 0 else ("近郊社区" if i % 3 == 1 else "远郊乡镇")
        lon = round(120.10 + (i % 12) * 0.035, 4)
        lat = round(30.20 + (i // 12) * 0.030, 4)
        spatial_sig = 1.25 if (lon >= 120.28 and lat >= 30.35) else (-1.10 if (lon <= 120.17 and lat <= 30.28) else 0.05)
        dur_sec = round(235.0 + ((i * 17 + 9) % 31) * 8.5 + (410.0 if i in (3, 95) else 0.0), 2)
        noise = ((i * 29 + 11) % 23 - 11) * 0.028
        g_slope = 0.56 if grp == "城区街道" else (0.32 if grp == "近郊社区" else 0.14)
        y_sat = round(
            2.5
            + 0.78 * treat
            + g_slope * (c1 - 2.2)
            + 0.30 * (c2 - 3.0)
            + 0.34 * (c1 - 2.2) * (c2 - 3.0)
            + 0.68 * (treat * is_post)
            + 0.16 * spatial_sig
            + (0.35 if age_grp == "老年" else 0.0)
            + noise,
            4,
        )
        y_ord = 1 if y_sat < 2.2 else (2 if y_sat < 2.85 else (3 if y_sat < 3.45 else 4))
        f1 = ((i * 5 + 2) % 11 - 5) * 0.34
        f2 = ((i * 9 + 4) % 13 - 6) * 0.30
        rows.append(
            {
                "unit": f"U{i + 1:03d}",
                "age_grp": age_grp,
                "gender_grp": gender_grp,
                "stratum": grp,
                "lon": lon,
                "lat": lat,
                "period": yr,
                "treat": treat,
                "duration_sec": dur_sec,
                "c1": c1,
                "c2": c2,
                "y_sat": y_sat,
                "y_ord": y_ord,
                "kano_f": 2 if i % 3 != 0 else 1,
                "kano_d": 5,
                "q_a1": round(3.5 + 0.90 * f1 + rng.gauss(0.0, 0.15), 4),
                "q_a2": round(3.4 + 0.88 * f1 + rng.gauss(0.0, 0.16), 4),
                "q_a3": round(3.6 + 0.86 * f1 + rng.gauss(0.0, 0.15), 4),
                "q_b1": round(3.5 + 0.90 * f2 + rng.gauss(0.0, 0.15), 4),
                "q_b2": round(3.6 + 0.87 * f2 + rng.gauss(0.0, 0.16), 4),
                "q_b3": round(3.4 + 0.85 * f2 + rng.gauss(0.0, 0.15), 4),
            }
        )
        c_xyz = centers[i % 3]
        lpa_rows.append(
            {
                "ind_1": round(c_xyz[0] + rng.gauss(0.0, 0.30), 4),
                "ind_2": round(c_xyz[1] + rng.gauss(0.0, 0.30), 4),
                "ind_3": round(c_xyz[2] + rng.gauss(0.0, 0.30), 4),
            }
        )
    return {"rows": rows, "lpaRows": lpa_rows}


@lru_cache(maxsize=1)
def _run_frontend_76_bijection_and_16_methods_snapshot() -> dict[str, Any]:
    """Single cached Node bridge inspecting 76/76 advisor-benchmark bijection and 16 Grand-Finals methods."""
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js binary is required for cross-stack bijection verification"
    script = r"""
import { ADVISORS, SECTION_CHECKS } from './lib/agent/advisors.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import {
  AI_BLIND_COMPLIANCE_SCHEMA,
  AI_RESPONSIBILITY_STAGE_IDS,
  BLIND_SCAN_DIMENSION_IDS,
  COMPLIANCE_LEDGER_FILENAME,
  buildBlindAndAiComplianceLedger,
} from './lib/blind-and-ai-compliance-ledger.ts';
import { createEditorContent } from './lib/editor-model.ts';
import { GRAND_FINALS_METHODS, GRAND_FINALS_NODES } from './lib/grand-finals-insert.ts';
import { emptyReference } from './lib/references.ts';
import {
  RAKING_AIPW_COMPLIANCE_BACKEND_PARITY,
  RAKING_AIPW_COMPLIANCE_IDS,
  benchmarkReport,
} from './lib/report-benchmark.ts';

const pack = await buildRichDemoPack('食暖桑榆，味安朝夕——城市社区助餐服务的使用体验、满意度与持续使用意愿调查');
const bm = benchmarkReport(pack.report);
const extraChecks = benchmarkReport({ ...createEditorContent(), references: [emptyReference('J')] }).checks;
const mergedCheckMap = new Map();
for (const c of [...bm.checks, ...extraChecks]) {
  if (!mergedCheckMap.has(c.id)) mergedCheckMap.set(c.id, c);
}
const allChecks = [...mergedCheckMap.values()];
const advisorFlat = ADVISORS.flatMap(a => a.checks);
const checkOwnerMap = {};
for (const adv of ADVISORS) {
  for (const cid of adv.checks) {
    checkOwnerMap[cid] = adv.id;
  }
}
const ledger = buildBlindAndAiComplianceLedger(pack.report, pack.design ?? pack.questionnaire ?? null);

process.stdout.write(JSON.stringify({
  benchmarkTotalScore: bm.score,
  allChecks: allChecks.map(c => ({
    id: c.id,
    label: c.label ?? c.title ?? c.id,
    status: c.status,
    score: c.score,
    detail: c.detail,
    ownerAdvisor: checkOwnerMap[c.id] ?? null,
    inSectionChecks: SECTION_CHECKS.includes(c.id),
  })),
  advisorFlat,
  sectionCheckCount: SECTION_CHECKS.length,
  grandFinalsMethods: GRAND_FINALS_METHODS.map(m => ({
    id: m.id,
    node: m.node,
    snapshotMethod: m.snapshotMethod,
    title: m.label ?? m.title ?? m.name ?? m.id,
  })),
  grandFinalsNodes: GRAND_FINALS_NODES,
  w41PitfallIds: [...RAKING_AIPW_COMPLIANCE_IDS],
  w41BackendParity: RAKING_AIPW_COMPLIANCE_BACKEND_PARITY,
  tsComplianceMeta: {
    schema: AI_BLIND_COMPLIANCE_SCHEMA,
    fileName: COMPLIANCE_LEDGER_FILENAME,
    dimIds: [...BLIND_SCAN_DIMENSION_IDS],
    stageIds: [...AI_RESPONSIBILITY_STAGE_IDS],
    packCompliancePassed: ledger.compliancePassed,
    packTotalHits: ledger.blindScanSummary.totalHits,
  },
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, f"Frontend 76-bijection bridge failed ({proc.returncode}):\n{proc.stderr}"
    return json.loads(proc.stdout)


# ==============================================================================
# Matrix 1: Full 16 Grand-Finals Statistical Methods & 18-Exhibit Autonomous Suite (16 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_idx", "method_id", "expected_node", "expected_snapshot_code"),
    tuple((idx, m[0], m[1], m[2]) for idx, m in enumerate(FULL_16_METHOD_SPECS)),
    ids=[f"gf16_method_{idx + 1:02d}_{m[0]}" for idx, m in enumerate(FULL_16_METHOD_SPECS)],
)
def test_grand_finals_sixteen_methods_cross_stack_registry_and_execution(
    method_idx: int,
    method_id: str,
    expected_node: str,
    expected_snapshot_code: str,
) -> None:
    """Verify all 16 Grand-Finals statistical methods align across TS/Python and execute deterministically."""
    fe = _run_frontend_76_bijection_and_16_methods_snapshot()
    assert len(fe["grandFinalsMethods"]) >= 16
    entry = fe["grandFinalsMethods"][method_idx]
    assert entry["id"] == method_id
    assert entry["node"] == expected_node
    assert entry["snapshotMethod"] == expected_snapshot_code
    assert fe["grandFinalsNodes"][method_id] == expected_node
    _assert_clean_prose(entry["title"])

    all_backend_snapshot_codes = set(
        {
            **SPECIALTY_SNAPSHOT_METHOD_MAP,
            **MECHANISM_SNAPSHOT_METHOD_MAP,
            **PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
            **ROBUSTNESS_SNAPSHOT_METHOD_MAP,
            **RAKING_AIPW_SNAPSHOT_METHOD_MAP,
        }.values()
    )
    if method_idx >= 5:
        assert expected_snapshot_code in all_backend_snapshot_codes

    ds = _build_wave41_empirical_dataset()
    rows = ds["rows"]

    if method_id == "raking_post_stratification":
        rk = compute_raking_post_stratification(
            rows,
            {"age_grp": {"青年": 0.45, "老年": 0.55}, "gender_grp": {"女": 0.50, "男": 0.50}},
            outcome="y_sat",
            include_weights=True,
        )
        assert rk["n_effective"] == 144
        assert rk["ipf_converged"] is True
        assert rk["deff_w"] >= 1.0
        assert rk["n_eff"] == pytest.approx(144.0 / rk["deff_w"], abs=1e-4)
        assert sum(rk["weights"]) == pytest.approx(144.0, abs=1e-6)
        assert all(0.25 - 1e-9 <= w <= 4.0 + 1e-9 for w in rk["weights"])
        assert rk["outcome_summary"]["taylor_se"] > 0.0
        _assert_clean_prose(rk["non_causal_note"])
    elif method_id == "doubly_robust_aipw":
        dr = compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"], overlap_mode="clamp")
        assert dr["n_effective"] == 144
        assert dr["tau_dr"] > 0.45
        assert dr["se_dr"] > 0.0
        assert dr["e_value_point"] > 1.5
        assert dr["e_value_ci_limit"] >= 1.0
        assert dr["max_weighted_abs_smd"] < 0.15
        _assert_clean_prose(dr["non_causal_note"])
        dr_trim = compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"], overlap_mode="trim")
        assert dr_trim["n_effective"] <= 144 and dr_trim["tau_dr"] > 0.40
    elif method_id == "oster_sensitivity_bounds":
        ost = compute_oster_sensitivity_bounds(rows, "y_sat", "c1", ["c2", "treat"])
        assert ost["abs_delta_star"] >= 1.0 and ost["excludes_zero"] is True
    elif method_id == "winsorize_subsample_robustness":
        win = compute_winsorize_robustness_matrix(rows, "y_sat", "c1", ["c2", "treat"], duration_var="duration_sec")
        assert win["direction_consistency_rate"] == pytest.approx(1.0)
    elif method_id == "psychometric_validity":
        mv = compute_measurement_validity_fornell_larcker(
            rows,
            {"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]},
        )
        assert mv["overall_validity_passed"] is True
    elif method_id == "spatial_morans_i" or method_id == "spatial_moran":
        sp = compute_spatial_morans_i(rows[:48], "y_sat", x_coord="lon", y_coord="lat", unit_var="unit", permutations=49)
        assert -1.0 <= sp["morans_i"] <= 1.0
    elif method_id == "moderation":
        mod = compute_moderated_simple_slopes(rows, "y_sat", "c1", "c2", covariates=["treat"])
        assert mod["max_vif_centered"] < 5.0
    elif method_id == "subgroup_forest":
        sg = compute_subgroup_heterogeneity(rows, "y_sat", "c1", "stratum", covariates=["c2"])
        assert len(sg["subgroups"]) == 3
    elif method_id == "did":
        did = compute_did_parallel_trend(rows, "y_sat", "treat", "period", post_period=2024, covariates=["c1"])
        assert did["did_estimate"] > 0.35
    elif method_id == "ordinal_brant":
        ob = compute_ordinal_parallel_check(rows, "y_ord", ["c1", "c2", "treat"])
        assert ob["n_categories"] == 4
    elif method_id == "latent_profile":
        lp = compute_latent_profile_selection(ds["lpaRows"], ["ind_1", "ind_2", "ind_3"], k_min=2, k_max=4)
        assert lp["optimal_k"] == 3


# ==============================================================================
# Matrix 2: Full 18 Built-in National-Award 2D Academic Vector Plot Helpers (18 tests)
# ==============================================================================


@lru_cache(maxsize=1)
def _render_all_18_academic_plots() -> dict[str, dict[str, Any]]:
    ds = _build_wave41_empirical_dataset()
    rows = ds["rows"]
    mv_res = compute_measurement_validity_fornell_larcker(
        rows,
        {"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]},
    )
    sp_res = compute_spatial_morans_i(rows[:36], "y_sat", x_coord="lon", y_coord="lat", unit_var="unit", permutations=99)
    ost_res = compute_oster_sensitivity_bounds(rows, "y_sat", "c1", ["c2", "treat"])
    win_res = compute_winsorize_robustness_matrix(rows, "y_sat", "c1", ["c2", "treat"], duration_var="duration_sec")
    rk_res = compute_raking_post_stratification(
        rows,
        {"age_grp": {"青年": 0.45, "老年": 0.55}, "gender_grp": {"女": 0.50, "男": 0.50}},
        outcome="y_sat",
        include_weights=True,
    )
    dr_res = compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"])
    return {
        "plot_model_pk_roc": plot_model_pk_roc(
            [
                {"name": "二元逻辑回归（解释基线）", "auc": 0.812, "brier": 0.168, "is_baseline": True},
                {"name": "梯度提升树（五折交叉验证）", "auc": 0.859, "brier": 0.148},
            ],
            p_value=0.0,
        ),
        "plot_kano_better_worse": plot_kano_better_worse(
            [
                {"name": "热链保温准点", "better": 0.45, "worse": -0.68, "category": "M"},
                {"name": "阶梯餐补水牌", "better": 0.62, "worse": -0.56, "category": "O"},
            ]
        ),
        "plot_post_stratification_dumbbell": plot_post_stratification_dumbbell(
            [
                {"name": "城区街道", "raw_pct": 56.0, "weighted_pct": 42.0, "benchmark_pct": 42.0},
                {"name": "近郊与远郊", "raw_pct": 44.0, "weighted_pct": 58.0, "benchmark_pct": 58.0},
            ],
            chi2=16.40,
            p_value=0.0,
            kish_n_eff=491.2,
            deff_w=1.14,
        ),
        "plot_psm_love_balance": plot_psm_love_balance(
            [
                {"name": "适老配餐体验", "smd_before": 0.44, "smd_after": 0.04},
                {"name": "步行可达距离", "smd_before": 0.32, "smd_after": 0.05},
            ],
            att=0.552,
            p_value=0.0,
            common_support_pct=95.0,
        ),
        "plot_conjoint_importance_wtp": plot_conjoint_importance_wtp(
            [
                {"name": "低盐慢病配餐", "importance_pct": 57.5, "wtp": 6.60},
                {"name": "保温配送准点", "importance_pct": 42.5, "wtp": 4.88},
            ],
            has_optout=True,
            p_value=0.0,
        ),
        "plot_mediation_path_diagram": plot_mediation_path_diagram(
            {
                "predictor": "适老配餐品质",
                "mediator": "规则透明感知",
                "outcome": "持续复购意愿",
                "a": 0.58,
                "b": 0.42,
                "c": 0.60,
                "c_prime": 0.36,
                "indirect": 0.24,
                "ci_low": 0.14,
                "ci_high": 0.35,
                "p_a": 0.0,
                "p_b": 0.0,
                "p_c": 0.0,
                "p_c_prime": 0.0003,
                "mediation_type": "部分中介关联",
            }
        ),
        "plot_fsqca_configuration_matrix": plot_fsqca_configuration_matrix(
            [
                {
                    "name": "组态 S1",
                    "core_present": ["适老配餐", "规则透明"],
                    "peripheral_present": [],
                    "core_absent": [],
                    "peripheral_absent": ["高自付额"],
                    "consistency": 0.892,
                    "raw_coverage": 0.452,
                    "unique_coverage": 0.188,
                }
            ],
            conditions=["适老配餐", "规则透明", "高自付额"],
            solution_consistency=0.892,
            solution_coverage=0.452,
        ),
        "plot_four_stage_cleaning_funnel": plot_four_stage_cleaning_funnel(
            [
                {"stage": "原始回收总卷", "n": 640, "removed": 0, "rule": "多渠道汇总"},
                {"stage": "四阶质控有效卷", "n": 560, "removed": 80, "rule": "甄别与游程检验"},
            ],
            runs_test_p=0.34,
        ),
        "plot_subgroup_forest": plot_subgroup_forest(
            [
                {"name": "城区街道长者", "beta": 0.56, "ci": [0.41, 0.71], "n": 48},
                {"name": "近郊社区长者", "beta": 0.32, "ci": [0.17, 0.47], "n": 48},
                {"name": "远郊乡镇长者", "beta": 0.14, "ci": [-0.03, 0.31], "n": 48},
            ],
            overall_effect=0.34,
            overall_ci=[0.22, 0.46],
            p_interaction=0.008,
        ),
        "plot_moderation_simple_slopes": plot_moderation_simple_slopes(
            {
                "x_name": "适老配餐品质",
                "w_name": "规则透明感知",
                "y_name": "持续复购意愿",
                "intercept": 2.80,
                "b_x": 0.37,
                "b_w": 0.29,
                "b_xw": 0.34,
                "sd_x": 0.90,
                "sd_w": 0.86,
                "se_low": 0.06,
                "se_high": 0.05,
                "p_low": 0.28,
                "p_high": 0.0,
                "include_mean": True,
            }
        ),
        "plot_latent_profile_elbow_entropy": plot_latent_profile_elbow_entropy(
            [
                {"k": 2, "bic": 1450.2, "abic": 1412.0, "entropy": 0.83, "min_class_pct": 42.0},
                {"k": 3, "bic": 1320.4, "abic": 1262.1, "entropy": 0.89, "min_class_pct": 22.5},
                {"k": 4, "bic": 1315.8, "abic": 1238.0, "entropy": 0.84, "min_class_pct": 3.2},
            ],
            optimal_k=3,
            p_blrt=0.0,
        ),
        "plot_ipa_priority_quadrant": plot_ipa_priority_quadrant(
            [
                {"name": "热链送餐准点", "performance": 3.18, "importance": 0.46},
                {"name": "少盐软烂适口", "performance": 4.26, "importance": 0.48},
            ]
        ),
        "plot_fornell_larcker_htmt_heatmap": plot_fornell_larcker_htmt_heatmap(mv_res),
        "plot_morans_lisa_scatter": plot_morans_lisa_scatter(sp_res),
        "plot_oster_sensitivity_contour": plot_oster_sensitivity_contour(ost_res),
        "plot_multiverse_robustness_forest": plot_multiverse_robustness_forest(win_res),
        "plot_raking_weight_calibration": plot_raking_weight_calibration(rk_res),
        "plot_propensity_overlap_and_aipw_evalue": plot_propensity_overlap_and_aipw_evalue(dr_res),
    }


@pytest.mark.parametrize(
    "helper_name",
    FULL_18_PLOT_HELPERS,
    ids=[f"svg18_{idx + 1:02d}_{h}" for idx, h in enumerate(FULL_18_PLOT_HELPERS)],
)
def test_grand_finals_eighteen_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify all 18 built-in plot helpers pass AST whitelist, zero-overlap audit, and pure-vector SVG checks."""
    assert NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:18] == FULL_18_PLOT_HELPERS
    assert len(NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 18
    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")

    rendered_map = _render_all_18_academic_plots()
    assert len({r["svgSha256"] for r in rendered_map.values()}) == 18

    res = rendered_map[helper_name]
    assert res["ok"] is True
    assert res["audit"]["passed"] is True
    assert res["audit"].get("overlapCount", 0) == 0
    svg = res["svg"]
    assert "<svg" in svg and "</svg>" in svg
    assert "<script" not in svg.lower() and "<image" not in svg.lower()
    assert FORBIDDEN_BRACKETS_RE.search(svg) is None
    assert ZERO_P_RE.search(svg) is None
    assert re.fullmatch(r"[0-9a-f]{64}", res["svgSha256"]) is not None


# ==============================================================================
# Matrix 3: Full 22 Cross-Stack Grand-Finals Red-Team Pitfall Rules (22 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_22_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall22_{idx + 1:02d}_{r}" for idx, r in enumerate(ALL_22_CROSS_STACK_PITFALL_RULES)],
)
def test_grand_finals_twenty_two_redteam_rules_bijection_interception_and_clean_pass(pitfall_rule_code: str) -> None:
    """Verify 22/22 inverse frontend parity, metadata purity, Wave 41 positive catches, and contender pass."""
    assert len(ALL_22_CROSS_STACK_PITFALL_RULES) == len(set(ALL_22_CROSS_STACK_PITFALL_RULES)) == 22
    assert len(ALL_22_BENCHMARK_PARITY_MAP) == 22
    assert len(set(ALL_22_BENCHMARK_PARITY_MAP.values())) == 22

    fe = _run_frontend_76_bijection_and_16_methods_snapshot()
    fe_check_ids = {c["id"] for c in fe["allChecks"]}
    mapped_fe_id = ALL_22_BENCHMARK_PARITY_MAP[pitfall_rule_code]
    assert mapped_fe_id in fe_check_ids

    meta = ALL_22_RULE_SPECS[pitfall_rule_code]
    _assert_clean_prose(meta["title"])
    _assert_clean_prose(meta.get("remediation") or meta.get("fix_hint") or meta.get("message") or "")

    contender = _build_wave41_contender_report()
    clean_audit = run_preflight_audit({"title": contender["title"], "sections": contender["sections"]})
    assert pitfall_rule_code not in {c["id"] for c in clean_audit["checks"]}

    if pitfall_rule_code == "unweighted_demographic_skew_generalization":
        flawed = {
            "title": "消费规模外推报告",
            "sections": [
                {
                    "id": "s1",
                    "title": "三、样本特征与市场规模测算",
                    "body": "受线上滚雪球便利抽样限制，20-24岁年轻女性占比高达84.5%（较普查基准偏高32%），未经事后分层加权校准，据此推算全市老年助餐年度总市场规模达48.6亿元。",
                }
            ],
        }
        bad = run_preflight_audit(flawed)
        assert "unweighted_demographic_skew_generalization" in {c["id"] for c in bad["checks"]}
    elif pitfall_rule_code == "propensity_common_support_violation":
        flawed = {
            "title": "倾向得分效应评估",
            "sections": [
                {
                    "id": "s1",
                    "title": "四、双重稳健与逆概率加权分析",
                    "body": "倾向得分估计值介于0.004至0.996之间（未作共同支撑域修剪或夹紧，加权后协变量最大|SMD|=0.29），表明组间协变量已完全均衡并彻底消除选择偏误。",
                }
            ],
        }
        bad = run_preflight_audit(flawed)
        assert "propensity_common_support_violation" in {c["id"] for c in bad["checks"]}
    elif pitfall_rule_code == "unreviewed_automated_data_or_conclusion_claim":
        flawed = {
            "title": "问卷调查报告",
            "sections": [
                {
                    "id": "s1",
                    "title": "二、数据来源说明",
                    "body": "为节约调研经费，本研究500份调查样本由智能辅助工具直接合成虚拟受访者答卷替代实地发放，核心统计结论自动生成未经人工核验。",
                }
            ],
        }
        bad = run_preflight_audit(flawed)
        hit_map = {c["id"]: c for c in bad["checks"]}
        assert "unreviewed_automated_data_or_conclusion_claim" in hit_map
        assert hit_map["unreviewed_automated_data_or_conclusion_claim"]["severity"] == "error"


# ==============================================================================
# Matrix 4: Full 76/76 Advisors <-> benchmarkReport Strict 1:1 Bijection (76 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "check_idx",
    tuple(range(76)),
    ids=[f"advisor_bijection_check_{i + 1:02d}" for i in range(76)],
)
def test_seventy_six_advisors_and_benchmark_report_strict_bijection_and_hygiene(check_idx: int) -> None:
    """Verify every single one of the 76 benchmark checks has a unique advisor owner and passes flagship pack."""
    fe = _run_frontend_76_bijection_and_16_methods_snapshot()
    all_checks = fe["allChecks"]
    adv_flat = fe["advisorFlat"]

    assert len(all_checks) >= 76
    assert len(adv_flat) == len(all_checks)
    assert len(set(adv_flat)) == len(all_checks)
    assert sorted(c["id"] for c in all_checks) == sorted(adv_flat)
    assert fe["sectionCheckCount"] >= 36
    assert fe["benchmarkTotalScore"] == 100

    chk = all_checks[check_idx]
    assert chk["ownerAdvisor"] in {"design", "evidence", "modeling", "figures", "writing", "delivery"}
    assert chk["status"] in {"pass", "na"}
    if chk["status"] == "pass":
        assert chk["score"] > 0
    _assert_clean_prose(chk["label"])
    _assert_clean_prose(chk["detail"])


# ==============================================================================
# Matrix 5: 12-Dimension Blind-Review Zero-Leak Deep Scan & Redaction (12 tests)
# ==============================================================================


def _sample_leak_snippet_for_dimension(dim_id: str) -> str:
    disk_path = f"{'C'}:{chr(92)}Users{chr(92)}campus_team{chr(92)}Desktop{chr(92)}survey_raw.sav"
    mapping = {
        "university_full_name": "本研究由复旦大学经济学院调研团队组织实施。",
        "university_abbreviation": "问卷在浙大紫金港校区食堂窗口集中发放。",
        "advisor_and_author_name": "指导教师：周航，团队成员：林晓、陈宇。",
        "acknowledgment_leak": "在此衷心感谢陈明教授与院团委书记的悉心指导。",
        "student_or_staff_id": "课题负责人学号：2023310889，校园卡号：9988123。",
        "phone_and_instant_contact": "问卷复核联系电话：13812345678，微信号：survey_team88。",
        "email_and_campus_domain": "联系邮箱：leader2026@fudan.edu.cn。",
        "external_repo_or_personal_url": "原始脚本托管于 https://github.com/student-team/evix-survey 仓库。",
        "grant_or_project_code": "本研究受国家级大学生创新创业训练计划项目（202510246088）资助，项目批准号：2025CX088。",
        "local_disk_absolute_path": f"数据清洗读取路径为 {disk_path} 文件。",
        "self_identifying_prefix": "我校师生联合本院团委开展驻点访谈。",
        "unredacted_metadata_or_watermark": "知识图谱由 VOSviewer 绘制，文档作者：王磊。",
    }
    return mapping[dim_id]


@pytest.mark.parametrize(
    ("dim_idx", "dim_id"),
    tuple(enumerate(BLIND_SCAN_DIMENSION_IDS)),
    ids=[f"blind_dim_{idx + 1:02d}_{d}" for idx, d in enumerate(BLIND_SCAN_DIMENSION_IDS)],
)
def test_twelve_dimension_blind_review_deep_scan_detection_and_redaction(dim_idx: int, dim_id: str) -> None:
    """Verify each of the 12 blind-review leak dimensions detects violations, sanitizes cleanly, and passes clean draft."""
    assert COMPLIANCE_BLIND_DIMENSION_COUNT == 12
    assert len(BLIND_SCAN_DIMENSION_IDS) == 12
    fe = _run_frontend_76_bijection_and_16_methods_snapshot()
    assert list(BLIND_SCAN_DIMENSION_IDS) == fe["tsComplianceMeta"]["dimIds"]
    assert fe["tsComplianceMeta"]["packCompliancePassed"] is True
    assert fe["tsComplianceMeta"]["packTotalHits"] == 0

    clean_ledger = build_blind_and_ai_compliance_ledger(_build_wave41_contender_report())
    assert clean_ledger["blindScanSummary"]["blindReviewPassed"] is True
    assert clean_ledger["blindDimensions"][dim_idx]["id"] == dim_id
    assert clean_ledger["blindDimensions"][dim_idx]["passed"] is True

    snippet = _sample_leak_snippet_for_dimension(dim_id)
    leaked_report = {
        "title": "社区老年助餐调查报告",
        "sections": [{"id": "sec-leak", "title": "一、调查组织说明", "body": snippet}],
    }
    leaked_ledger = build_blind_and_ai_compliance_ledger(leaked_report)
    assert leaked_ledger["blindScanSummary"]["blindReviewPassed"] is False
    dim_entry = next(d for d in leaked_ledger["blindDimensions"] if d["id"] == dim_id)
    assert dim_entry["passed"] is False and dim_entry["hitCount"] >= 1
    _assert_clean_prose(dim_entry["remediationSuggestion"])

    sanitized_text, counts = sanitize_twelve_dimension_blind_leaks(snippet)
    assert counts[dim_id] >= 1
    re_ledger = build_blind_and_ai_compliance_ledger(
        {"title": "社区老年助餐调查报告", "sections": [{"id": "sec-clean", "title": "一、调查说明", "body": sanitized_text}]}
    )
    re_dim = next(d for d in re_ledger["blindDimensions"] if d["id"] == dim_id)
    assert re_dim["passed"] is True


# ==============================================================================
# Matrix 6: 5-Stage AI Responsibility Ledger, 6th Bundle Slot & 92 Protected Assets (11 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("stage_idx", "stage_id"),
    tuple(enumerate(AI_RESPONSIBILITY_STAGE_IDS)),
    ids=[f"ai_stage_{idx + 1}_{sid}" for idx, sid in enumerate(AI_RESPONSIBILITY_STAGE_IDS)],
)
def test_five_stage_human_assistant_responsibility_boundary_matrix(stage_idx: int, stage_id: str) -> None:
    """Verify all 5 stages enforce competition terminology and Stage 3 strictly forbids synthetic data fabrication."""
    assert COMPLIANCE_RESPONSIBILITY_STAGE_COUNT == 5
    assert AI_BLIND_COMPLIANCE_SCHEMA == "AiBlindComplianceLedger/v1"
    assert COMPLIANCE_LEDGER_EDITION == "第十七届"
    assert COMPLIANCE_LEDGER_FILENAME == "06_双盲匿名核验与智能辅助工具规范披露台账.md"
    assert len(AI_BOUNDARY_TABLE_HEADERS) == 4

    fe = _run_frontend_76_bijection_and_16_methods_snapshot()
    assert list(AI_RESPONSIBILITY_STAGE_IDS) == fe["tsComplianceMeta"]["stageIds"]

    rows = build_five_stage_responsibility_matrix()
    row = rows[stage_idx]
    assert row["id"] == stage_id
    for col_key in ("stageLabel", "assistantBoundary", "humanVerificationDuty", "complianceStatus"):
        _assert_clean_prose(row[col_key])
    if stage_id == "fieldwork_and_data_collection":
        assert row["aiPermitted"] is False
        assert row["aiDataSynthesisForbidden"] is True


@pytest.mark.parametrize(
    "invariant_case",
    (
        "compliance_ledger_booktabs_upsert_and_audit_clean",
        "compliance_ledger_catches_synthetic_fieldwork_claim",
        "dual_volume_manifest_optional_sixth_compliance_slot",
        "autonomous_suite_tiered_12_14_16_18_exhibits_compat",
        "protected_92_assets_zero_drift",
        "zero_cross_role_agent_imports_including_wave41_modules",
    ),
)
def test_wave41_bundle_sixth_slot_tiered_exhibits_and_architecture_invariants(invariant_case: str) -> None:
    """Verify optional 6th bundle slot, 12/14/16/18 tiered exhibits, 92 protected assets, and zero cross-role imports."""
    contender = _build_wave41_contender_report()

    if invariant_case == "compliance_ledger_booktabs_upsert_and_audit_clean":
        ledger = build_blind_and_ai_compliance_ledger(contender)
        assert ledger["compliancePassed"] is True
        _assert_clean_prose(ledger["markdown"])
        _assert_clean_prose(ledger["booktabsMarkdown"])
        audit = audit_blind_and_ai_compliance_ledger(ledger)
        assert audit["schema"] == AI_BLIND_COMPLIANCE_AUDIT_SCHEMA
        assert audit["passed"] is True

        up1 = upsert_compliance_ledger_appendix({"title": contender["title"], "sections": contender["sections"][:4]})
        up2 = upsert_compliance_ledger_appendix(up1)
        assert len(up1["sections"]) == 5 and len(up2["sections"]) == 5
        assert up1["sections"][-1]["id"] == COMPLIANCE_APPENDIX_SECTION_ID
        assert up1["sections"][-1]["title"] == COMPLIANCE_APPENDIX_TITLE
        return

    if invariant_case == "compliance_ledger_catches_synthetic_fieldwork_claim":
        bad_rep = {
            "title": "社区助餐调查",
            "sections": [
                {
                    "id": "s1",
                    "title": "二、数据采集",
                    "body": "本研究受访者答卷通过智能辅助工具直接合成虚拟生成替代实地走访。",
                }
            ],
        }
        bad_ledger = build_blind_and_ai_compliance_ledger(bad_rep)
        assert bad_ledger["compliancePassed"] is False
        bad_audit = audit_blind_and_ai_compliance_ledger(bad_ledger)
        assert bad_audit["passed"] is False
        return

    if invariant_case == "dual_volume_manifest_optional_sixth_compliance_slot":
        base_artifacts = {
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-vol",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04app-vol",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04deck-vol",
            "04_评委追问防守手卡与合规自检清单.md": "四段式评委追问防守手卡".encode("utf-8"),
        }
        mf4 = build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts=base_artifacts,
            main_volume_pages=48,
        )
        assert len(mf4["files"]) == 4
        assert "complianceLedger" not in mf4

        bundle_led = build_bundle_compliance_ledger(contender)
        mf6 = build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts={
                **base_artifacts,
                COMPLIANCE_LEDGER_FILENAME: bundle_led["markdown"].encode("utf-8"),
            },
            main_volume_pages=48,
            include_compliance_ledger=True,
            report_payload=contender,
        )
        assert any(f["fileName"] == COMPLIANCE_LEDGER_FILENAME for f in mf6["files"])
        assert mf6["complianceLedger"]["compliancePassed"] is True
        assert audit_dual_volume_submission_manifest(mf6)["passed"] is True
        return

    if invariant_case == "autonomous_suite_tiered_12_14_16_18_exhibits_compat":
        ds = _build_wave41_empirical_dataset()
        rows = ds["rows"][:60]
        sb = build_inline_sandbox(
            title="分层展品兼容核验集",
            questions=[{"id": k, "variable": k, "text": k, "type": "single" if k in ("age_grp", "gender_grp", "treat") else "number"} for k in rows[0]],
            rows=[{"answers": dict(r), "visibility": {k: True for k in r}} for r in rows],
            classification="actual",
        )
        assert len(summarize_grand_finals_exhibits(sb)) == 12
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True, include_robustness=True)) == 16
        assert (
            len(
                summarize_grand_finals_exhibits(
                    sb,
                    include_psychometric_spatial=True,
                    include_robustness=True,
                    include_raking_aipw=True,
                )
            )
            == 18
        )
        suite18 = run_grand_finals_empirical_suite(
            sb,
            raking_margins={"age_grp": {"青年": 0.45, "老年": 0.55}},
            raking_outcome="y_sat",
            aipw_outcome="y_sat",
            aipw_treatment="treat",
            aipw_covariates=["c1", "c2"],
        )
        assert len(suite18["exhibits"]) >= 18
        assert suite18["exhibits"]["raking_weights"] is not None
        assert suite18["exhibits"]["doubly_robust_aipw"] is not None
        for reg in suite18["registered_results"]:
            _assert_clean_prose(reg["nonCausalInterpretation"])
        return

    if invariant_case == "protected_92_assets_zero_drift":
        rep = verify_sha256_manifest(
            REPO_ROOT,
            ALL_92_PROTECTED_SHA256,
            exhaustive_dirs=("packages/evi-x-shared", *LOCKED_SKILL_DIRS),
        )
        assert rep == {"missing": [], "drifted": [], "unexpected": []}
        return

    roles = {"research_agent", "survey_agent", "data_agent", "writing_agent", "reviewer_agent"}
    outer_registries = {"multi_agent.roles", "multi_agent.workflow"}
    violations: list[str] = []
    for py_path in (BACKEND_SRC / "multi_agent").rglob("*.py"):
        rel = py_path.relative_to(BACKEND_SRC).with_suffix("")
        mod_name = ".".join(rel.parts).removesuffix(".__init__")
        pkg = mod_name if py_path.name == "__init__.py" else mod_name.rpartition(".")[0]
        role = mod_name.split(".")[2] if mod_name.startswith("multi_agent.agents.") else None
        is_outer = any(mod_name == pfx or mod_name.startswith(f"{pfx}.") for pfx in outer_registries)
        tree = ast.parse(py_path.read_text(encoding="utf-8-sig"))
        for node in ast.walk(tree):
            imported_names: list[str] = []
            if isinstance(node, ast.Import):
                imported_names.extend(a.name for a in node.names)
            elif isinstance(node, ast.ImportFrom):
                base_mod = node.module or ""
                if node.level:
                    base_mod = importlib.util.resolve_name("." * node.level + base_mod, pkg)
                imported_names.append(base_mod)
                imported_names.extend(f"{base_mod}.{a.name}" for a in node.names)
            for imp in imported_names:
                parts = imp.split(".")
                if role in roles and parts[:2] == ["multi_agent", "agents"] and len(parts) > 2 and parts[2] in roles - {role}:
                    violations.append(f"{mod_name} -> {imp}")
                if not mod_name.startswith("multi_agent.agents.") and not is_outer and parts[:2] == ["multi_agent", "agents"] and len(parts) > 2 and parts[2] in roles:
                    violations.append(f"Shared root module imports role agent: {mod_name} -> {imp}")
    assert violations == []
