"""Permanent 120-Guardrail Milestone: 18 Grand-Finals Methods, 20 Academic Vector Plots,
79/79 Advisors Bijection, 25 Red-Team Pitfalls & Executive Brief / Oral Clause Precision Guard (`CI-BE-68`).

End-to-end deterministic verification across Wave 42 (Phase 61 · Section 109) competition pillars:
1. Full 18 Grand-Finals statistical & mixed-methods engines (including Benjamini-Hochberg `FDR q-value` /
   Holm-Bonferroni / Storey `pi0` multiplicity control and 1:1 Qualitative-Quantitative Triangulation);
2. Full 20 built-in National-Award 2D academic vector plot helpers (`NATIONAL_AWARD_BUILTIN_PLOT_HELPERS`),
   AST whitelist acceptance, zero text-box overlap, and 20 distinct pure-vector SVG digests;
3. Full 25 cross-stack Grand-Finals red-team pitfall rules (`FDR_TRIANGULATION_PILOT_RULE_CODES` + 22 prior rules)
   with 1:1 inverse frontend benchmark parity and zero false positives on flagship contender reports;
4. Full 79/79 exact 1:1 bijection between `ADVISORS` and `benchmarkReport` (`39` `SECTION_CHECKS`);
5. Executive Policy Brief formal-sample vs pilot (`n = 48`) disambiguation, theory-model pseudo-segment
   blacklist, balanced-delimiter clause truncation, and 10-slide oral script zero-truncation / zero-duplicate checks;
6. Full-stack `120/120` (`52` Frontend + `68` Backend) permanent CI guardrail meta-registry, optional 7th
   submission bundle slot (`07_致决策部门一页纸实证政策内参专报.md`), 92 SHA-256 protected assets & architecture invariants.
"""

from __future__ import annotations

import ast
from functools import lru_cache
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
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.defense_rehearsal_rules import (
    audit_deck_oral_scripts_integrity,
    audit_single_oral_script_integrity,
    build_defense_rehearsal_pack,
)
from multi_agent.executive_policy_brief_rules import (
    EXECUTIVE_POLICY_BRIEF_FILENAME,
    audit_executive_policy_brief,
    build_executive_policy_brief,
    extract_formal_sample_size,
    is_blacklisted_segment_candidate,
    truncate_at_clause_with_balanced_parens,
)
from multi_agent.plot_sandbox import (
    NATIONAL_AWARD_BUILTIN_PLOT_HELPERS,
    plot_conjoint_importance_wtp,
    plot_fdr_bh_stepup_volcano,
    plot_fornell_larcker_htmt_heatmap,
    plot_four_stage_cleaning_funnel,
    plot_fsqca_configuration_matrix,
    plot_ipa_priority_quadrant,
    plot_kano_better_worse,
    plot_latent_profile_elbow_entropy,
    plot_mediation_path_diagram,
    plot_mixed_methods_triangulation_concordance,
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
    FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
    FDR_TRIANGULATION_PILOT_RULES,
    FDR_TRIANGULATION_PILOT_RULE_CODES,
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
    classify_triangulation_concordance,
    compute_bh_and_holm_adjusted_values,
    compute_cohens_kappa_from_ratings,
    compute_did_parallel_trend,
    compute_doubly_robust_aipw,
    compute_latent_profile_selection,
    compute_measurement_validity_fornell_larcker,
    compute_mixed_methods_triangulation,
    compute_moderated_simple_slopes,
    compute_multi_hypothesis_fdr_control,
    compute_ordinal_parallel_check,
    compute_oster_sensitivity_bounds,
    compute_raking_post_stratification,
    compute_spatial_morans_i,
    compute_subgroup_heterogeneity,
    compute_winsorize_robustness_matrix,
)
from multi_agent.submission_bundle_rules import (
    MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    MIXED_TRIANGULATION_APPENDIX_TITLE,
    audit_dual_volume_submission_manifest,
    audit_mixed_methods_triangulation_appendix,
    build_bundle_executive_policy_brief,
    build_dual_volume_submission_manifest,
)

from tests.test_protected_assets_sha256_guard import (
    ALL_92_PROTECTED_SHA256,
    FROZEN_26_CORE_SHA256,
    LOCKED_52_SKILL_SHA256,
    LOCKED_SKILL_DIRS,
    SHARED_14_PACKAGE_SHA256,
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


FULL_18_METHOD_SPECS: tuple[tuple[str, str, str], ...] = (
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
    ("fdr_multiplicity_control", "compare.tests", "fdr-multiplicity"),
    ("mixed_methods_triangulation", "data.testing", "mixed-triangulation"),
)

FULL_20_PLOT_HELPERS: tuple[str, ...] = (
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
    "plot_fdr_bh_stepup_volcano",
    "plot_mixed_methods_triangulation_concordance",
)

ALL_25_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *NARRATIVE_COHERENCE_RULE_CODES,
    *ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *ORDINAL_LPA_IPA_RULE_CODES,
    *PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *ROBUSTNESS_REHEARSAL_RULE_CODES,
    *RAKING_AIPW_COMPLIANCE_RULE_CODES,
    *FDR_TRIANGULATION_PILOT_RULE_CODES,
)

ALL_25_BENCHMARK_PARITY_MAP: dict[str, str] = {
    **GRAND_FINALS_BENCHMARK_PARITY_MAP,
    **NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    **ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    **ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    **PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    **ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    **RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
    **FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
}

ALL_25_RULE_SPECS: dict[str, dict[str, Any]] = {
    **GRAND_FINALS_METHOD_PITFALL_RULES,
    **NARRATIVE_COHERENCE_RULES,
    **ECONOMETRIC_AND_VOLUME_RULES,
    **ORDINAL_LPA_IPA_RULES,
    **PSYCHOMETRIC_SPATIAL_RULES,
    **ROBUSTNESS_REHEARSAL_RULES,
    **RAKING_AIPW_COMPLIANCE_RULES,
    **FDR_TRIANGULATION_PILOT_RULES,
}


@lru_cache(maxsize=1)
def _build_wave42_contender_report() -> dict[str, Any]:
    """Construct a compliant National First-Prize contender report satisfying all 25 red-team guardrails."""
    return {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购断点与分层供给机制研究",
        "subtitle": "基于三阶段概率抽样、多重检验校正与混合方法三角互证的实证调查",
        "sections": [
            {
                "id": "sec-abs",
                "title": "摘要",
                "body": (
                    "社区老年助餐工程在县域扩面中普遍面临登记覆盖广但持续复购偏低的结构性温差。"
                    "本研究先开展小样本独立预调查（n = 48，仅用于 Cronbach's α 与 CITC 题项纯化且不并入正式样本），"
                    "随后依托县域老龄台账实施**三阶段分层概率比例抽样**（计入复杂抽样设计效应 **Deff = 1.35**），"
                    "经四阶质控回收正式有效人工问卷 **n = 620** 份，并执行 Deming–Stephan 迭代比例拟合加权校准"
                    "（**Deff_w = 1.14**，Kish **n_eff = 543.9**）。测量核验显示核心构念 **CR >= 0.84**、**AVE >= 0.61**、"
                    "**HTMT <= 0.65**。针对多维假设族同步实施 **Benjamini–Hochberg FDR** 阶梯校正（Storey **π̂_0 = 0.34**），"
                    "结合倾向得分 `[0.05, 0.95]` 共同支撑下的**双重稳健 AIPW 估计**（加权后 **max|SMD| = 0.04**，**E-value = 2.42**）"
                    "与 Oster 边界核验（**|δ*| = 1.88**），确认适老低盐配餐与规则透明度同持续复购意愿呈稳健条件正向关联（q_BH < 0.001），"
                    "并与 18 例半结构化深访三级编码（双人背靠背 **Cohen's κ = 0.86**，预留 3 例零新范畴理论饱和）达成 1:1 强收敛互证。"
                    "基于潜在剖面优选（**Entropy = 0.89**）划分的第 1 类（高粘性品质信赖型）、第 2 类（价格敏感观望型）与"
                    "第 3 类（高龄受限保障型）三类客群，提出具名科室协同、年度经费 **8% 增量预算上限**及 **30 天平行对照试点**方案。\n"
                    "关键词：社区老年助餐；错误发现率校正；混合方法三角互证；双重稳健估计；平行对照试点"
                ),
            },
            {
                "id": "sec-design",
                "title": "一、前哨质性深访、独立预调查纯化与正式多阶段抽样",
                "body": (
                    "前哨阶段对 18 名社区长者与食堂运营者开展半结构化深访（双人编码 Cohen's κ = 0.86），将主轴范畴 A1 适老口味诉求、"
                    "A2 阶梯补贴透明诉求与 A3 雨雪保温履约诉求 1:1 映射为正式问卷构念 Q3–Q14（表 1-1）。独立开展预调查（n = 48）剔除"
                    "2 道低区分度题项后封存预试数据绝不混入正式分母；正式调查独立采集有效问卷 n = 620 份（有效率 88.6%）。"
                ),
            },
            {
                "id": "sec-model",
                "title": "二、多重检验 FDR 校正、双重稳健估计与潜在剖面分群",
                "body": (
                    "在技术接受模型与期望确认模型理论框架启发下，对全部 8 组双变量与分亚组比较执行 Benjamini–Hochberg FDR q 值"
                    "与 Holm–Bonferroni 多重比较校正（7/8 项通过 q_BH < 0.05）；双重稳健 AIPW（共同支撑 [0.05, 0.95]，max|SMD| = 0.04）"
                    "与 1%–99% 缩尾及 Oster 边界（|δ*| = 1.88）结果高度一致（图 2-1）。潜在剖面分析识别出第 1 类（高粘性品质信赖型，36.0%）、"
                    "第 2 类（价格敏感观望型，41.5%）与第 3 类（高龄受限保障型，22.5%）三类客群。"
                ),
            },
            {
                "id": "sec-action",
                "title": "三、分层对策建议、预算约束与三十天平行对照试点",
                "body": (
                    "锚定表 2-1 与图 2-1 实证断点，由县民政局养老服务科联合街道民生办分群施策："
                    "针对“高粘性品质信赖型”客群推出慢病低盐周卡，"
                    "针对“价格敏感观望型”客群布设阶梯餐补公示水牌，"
                    "针对“高龄受限保障型”客群开通社工保温送餐通道；"
                    "增量预算控制在年度运营经费 8% 以内，开展 30 天同质社区 1:1 平行对照试点，第 14 天净增幅不足 2 个百分点即止损回调。"
                ),
            },
            {
                "id": MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
                "title": MIXED_TRIANGULATION_APPENDIX_TITLE,
                "body": (
                    "主轴范畴 A1–A3（双人编码 Cohen's κ = 0.86，理论饱和零新增范畴）与正式量表构念适老配餐品质、规则透明感知、"
                    "配送履约可靠及定量回归路径（β = 0.38, q_BH = 0.0004）逐一构成强收敛互证；全部实地数据 100% 人工采集且统计量经人工复核。"
                ),
            },
        ],
    }


@lru_cache(maxsize=1)
def _build_wave42_empirical_dataset() -> dict[str, Any]:
    rng = random.Random(202642)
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
    hyps = [
        {"id": f"H{idx + 1}", "label": f"假设检验路径{idx + 1}", "p_value": p, "effect_size": ef}
        for idx, (p, ef) in enumerate(
            [
                (0.0001, 0.44),
                (0.0008, 0.38),
                (0.0045, 0.31),
                (0.0140, 0.25),
                (0.0280, 0.19),
                (0.0460, 0.13),
                (0.2400, 0.05),
                (0.7100, 0.01),
            ]
        )
    ]
    links = [
        {
            "axial_code": "A1 低盐软烂适口诉求",
            "construct_name": "适老配餐品质",
            "qualitative_direction": "positive",
            "quant_effect": 0.44,
            "p_value": 0.0001,
            "q_value_bh": 0.0008,
            "governance_target": "慢病低盐营养周卡",
        },
        {
            "axial_code": "A2 阶梯补贴规则困惑",
            "construct_name": "规则透明感知",
            "qualitative_direction": "positive",
            "quant_effect": 0.38,
            "p_value": 0.0008,
            "q_value_bh": 0.0032,
            "governance_target": "窗口阶梯餐补水牌",
        },
        {
            "axial_code": "A3 寒潮雨雪配送焦虑",
            "construct_name": "配送履约可靠",
            "qualitative_direction": "positive",
            "quant_effect": 0.31,
            "p_value": 0.0045,
            "q_value_bh": 0.0120,
            "governance_target": "社工结对保温通道",
        },
        {
            "axial_code": "A4 社区熟人共餐陪伴",
            "construct_name": "邻里归属嵌入",
            "qualitative_direction": "positive",
            "quant_effect": 0.11,
            "p_value": 0.0380,
            "q_value_bh": 0.0680,
            "governance_target": "长者睦邻共餐圆桌",
        },
    ]
    return {"rows": rows, "lpaRows": lpa_rows, "hyps": hyps, "links": links}


@lru_cache(maxsize=1)
def _run_frontend_79_bijection_and_18_methods_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js binary is required for cross-stack 79-bijection verification"
    script = r"""
import { ADVISORS, SECTION_CHECKS } from './lib/agent/advisors.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import { buildDefenseRehearsalPack } from './lib/defense-rehearsal-simulator.ts';
import { createEditorContent } from './lib/editor-model.ts';
import { buildExecutivePolicyBrief } from './lib/executive-policy-brief.ts';
import { GRAND_FINALS_METHODS, GRAND_FINALS_NODES } from './lib/grand-finals-insert.ts';
import { emptyReference } from './lib/references.ts';
import {
  FDR_TRIANGULATION_PILOT_BACKEND_PARITY,
  FDR_TRIANGULATION_PILOT_IDS,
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
const packQ = pack.design ?? pack.questionnaire ?? null;
const brief = buildExecutivePolicyBrief(pack.report, packQ);
const rehearsal = buildDefenseRehearsalPack(pack.report, packQ);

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
  w42PitfallIds: [...FDR_TRIANGULATION_PILOT_IDS],
  w42BackendParity: FDR_TRIANGULATION_PILOT_BACKEND_PARITY,
  tsBriefSampleBoundary: brief.sampleBoundary,
  tsBriefTargetSegments: brief.targetSegments,
  tsScriptIntegrity: rehearsal.scriptIntegrity,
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
    assert proc.returncode == 0, f"Frontend 79-bijection bridge failed ({proc.returncode}):\n{proc.stderr}"
    return json.loads(proc.stdout)


# ==============================================================================
# Matrix 1: Full 18 Grand-Finals Statistical & Mixed-Methods Engines (18 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_idx", "method_id", "expected_node", "expected_snapshot_code"),
    tuple((idx, m[0], m[1], m[2]) for idx, m in enumerate(FULL_18_METHOD_SPECS)),
    ids=[f"gf18_method_{idx + 1:02d}_{m[0]}" for idx, m in enumerate(FULL_18_METHOD_SPECS)],
)
def test_readiness120_eighteen_methods_cross_stack_registry_and_execution(
    method_idx: int,
    method_id: str,
    expected_node: str,
    expected_snapshot_code: str,
) -> None:
    """Verify all 18 Grand-Finals statistical & mixed-methods engines align and execute deterministically."""
    fe = _run_frontend_79_bijection_and_18_methods_snapshot()
    assert len(fe["grandFinalsMethods"]) >= 18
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
            **FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
        }.values()
    )
    if method_idx >= 5:
        assert expected_snapshot_code in all_backend_snapshot_codes

    ds = _build_wave42_empirical_dataset()
    rows = ds["rows"]

    if method_id == "fdr_multiplicity_control":
        fdr = compute_multi_hypothesis_fdr_control(ds["hyps"], alpha=0.05)
        assert fdr["m"] == 8
        assert fdr["naive_significant_count"] == 6
        assert 1 <= fdr["fdr_significant_count"] <= fdr["naive_significant_count"]
        assert 0.05 <= fdr["pi0_hat"] <= 1.00
        q_by_rank = [r["q_value_bh"] for r in fdr["results_by_rank"]]
        assert q_by_rank == sorted(q_by_rank)
        adj = compute_bh_and_holm_adjusted_values([0.01, 0.01, 0.04, 0.20, 0.65, 0.82])
        assert adj["q_values_bh"][0] == pytest.approx(adj["q_values_bh"][1], abs=1e-12)
        _assert_clean_prose(fdr["non_causal_note"])
    elif method_id == "mixed_methods_triangulation":
        tri = compute_mixed_methods_triangulation(
            ds["links"],
            cohens_kappa=0.86,
            saturation_new_codes=0,
            selective_core_theme="适老供需耦合驱动持续复购",
        )
        assert tri["link_count"] == 4
        assert tri["strong_convergence_count"] == 3
        assert tri["boundary_complementary_count"] == 1
        assert tri["concordance_rate"] == pytest.approx(1.0)
        assert tri["triangulation_passed"] is True
        kap = compute_cohens_kappa_from_ratings(["A1", "A2", "A1", "A3", "A2"], ["A1", "A2", "A1", "A3", "A2"])
        kap_val = kap["kappa"] if isinstance(kap, dict) else kap
        assert kap_val == pytest.approx(1.0)
        c_strong = classify_triangulation_concordance("positive", 0.35, 0.001, 0.003)
        c_code = c_strong["concordance_code"] if isinstance(c_strong, dict) else c_strong
        assert "strong" in str(c_code)
        _assert_clean_prose(tri["non_causal_note"])
    elif method_id == "raking_post_stratification":
        rk = compute_raking_post_stratification(rows, {"age_grp": {"青年": 0.45, "老年": 0.55}}, outcome="y_sat")
        assert rk["ipf_converged"] is True and rk["deff_w"] >= 1.0
    elif method_id == "doubly_robust_aipw":
        dr = compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"])
        assert dr["tau_dr"] > 0.45 and dr["e_value_point"] > 1.5
    elif method_id == "oster_sensitivity_bounds":
        assert compute_oster_sensitivity_bounds(rows, "y_sat", "c1", ["c2", "treat"])["abs_delta_star"] >= 1.0
    elif method_id == "winsorize_subsample_robustness":
        assert compute_winsorize_robustness_matrix(rows, "y_sat", "c1", ["c2", "treat"], duration_var="duration_sec")["direction_consistency_rate"] == pytest.approx(1.0)
    elif method_id == "psychometric_validity":
        assert compute_measurement_validity_fornell_larcker(rows, {"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]})["overall_validity_passed"] is True
    elif method_id == "spatial_moran":
        assert -1.0 <= compute_spatial_morans_i(rows[:48], "y_sat", x_coord="lon", y_coord="lat", unit_var="unit", permutations=49)["morans_i"] <= 1.0
    elif method_id == "moderation":
        assert compute_moderated_simple_slopes(rows, "y_sat", "c1", "c2", covariates=["treat"])["max_vif_centered"] < 5.0
    elif method_id == "subgroup_forest":
        assert len(compute_subgroup_heterogeneity(rows, "y_sat", "c1", "stratum", covariates=["c2"])["subgroups"]) == 3
    elif method_id == "did":
        assert compute_did_parallel_trend(rows, "y_sat", "treat", "period", post_period=2024, covariates=["c1"])["did_estimate"] > 0.35
    elif method_id == "ordinal_brant":
        assert compute_ordinal_parallel_check(rows, "y_ord", ["c1", "c2", "treat"])["n_categories"] == 4
    elif method_id == "latent_profile":
        assert compute_latent_profile_selection(ds["lpaRows"], ["ind_1", "ind_2", "ind_3"], k_min=2, k_max=4)["optimal_k"] == 3


# ==============================================================================
# Matrix 2: Full 20 Built-in National-Award 2D Academic Vector Plot Helpers (20 tests)
# ==============================================================================


@lru_cache(maxsize=1)
def _render_all_20_academic_plots() -> dict[str, dict[str, Any]]:
    ds = _build_wave42_empirical_dataset()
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
    fdr_res = compute_multi_hypothesis_fdr_control(ds["hyps"], alpha=0.05)
    tri_res = compute_mixed_methods_triangulation(
        ds["links"],
        cohens_kappa=0.86,
        saturation_new_codes=0,
        selective_core_theme="供需适配驱动持续复购",
    )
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
            kish_n_eff=543.9,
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
                {"stage": "原始回收总卷", "n": 700, "removed": 0, "rule": "多渠道汇总"},
                {"stage": "四阶质控有效卷", "n": 620, "removed": 80, "rule": "甄别与游程检验"},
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
        "plot_fdr_bh_stepup_volcano": plot_fdr_bh_stepup_volcano(fdr_res),
        "plot_mixed_methods_triangulation_concordance": plot_mixed_methods_triangulation_concordance(tri_res),
    }


@pytest.mark.parametrize(
    "helper_name",
    FULL_20_PLOT_HELPERS,
    ids=[f"svg20_{idx + 1:02d}_{h}" for idx, h in enumerate(FULL_20_PLOT_HELPERS)],
)
def test_readiness120_twenty_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify all 20 built-in plot helpers pass AST whitelist, zero-overlap audit, and pure-vector SVG checks."""
    assert NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:20] == FULL_20_PLOT_HELPERS
    assert len(NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 20
    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")

    rendered_map = _render_all_20_academic_plots()
    assert len({r["svgSha256"] for r in rendered_map.values()}) == 20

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
# Matrix 3: Full 25 Cross-Stack Grand-Finals Red-Team Pitfall Rules (25 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_25_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall25_{idx + 1:02d}_{r}" for idx, r in enumerate(ALL_25_CROSS_STACK_PITFALL_RULES)],
)
def test_readiness120_twenty_five_redteam_rules_bijection_interception_and_clean_pass(pitfall_rule_code: str) -> None:
    """Verify 25/25 inverse frontend parity, metadata purity, Wave 42 positive catches, and contender pass."""
    assert len(ALL_25_CROSS_STACK_PITFALL_RULES) == len(set(ALL_25_CROSS_STACK_PITFALL_RULES)) == 25
    assert len(ALL_25_BENCHMARK_PARITY_MAP) == 25
    assert len(set(ALL_25_BENCHMARK_PARITY_MAP.values())) == 25

    fe = _run_frontend_79_bijection_and_18_methods_snapshot()
    fe_check_ids = {c["id"] for c in fe["allChecks"]}
    mapped_fe_id = ALL_25_BENCHMARK_PARITY_MAP[pitfall_rule_code]
    assert mapped_fe_id in fe_check_ids

    meta = ALL_25_RULE_SPECS[pitfall_rule_code]
    _assert_clean_prose(meta["title"])
    _assert_clean_prose(meta.get("remediation") or meta.get("fix_hint") or meta.get("message") or "")

    contender = _build_wave42_contender_report()
    clean_audit = run_preflight_audit({"title": contender["title"], "sections": contender["sections"]})
    assert pitfall_rule_code not in {c["id"] for c in clean_audit["checks"]}

    if pitfall_rule_code == "uncorrected_multiple_testing_p_inflation":
        flawed = {
            "title": "多维双变量检验报告",
            "sections": [
                {
                    "id": "s1",
                    "title": "四、双变量与多亚组差异逐一检验",
                    "body": (
                        "逐一开展 7 组独立双变量检验：年龄组（t = 2.14, p = 0.034）、性别组（t = 2.28, p = 0.024）、"
                        "学历组（F = 3.41, p = 0.019）、收入组（F = 3.12, p = 0.028）、居住地（t = 2.09, p = 0.039）、"
                        "婚姻组（χ² = 6.82, p = 0.033）、健康组（F = 2.95, p = 0.042），7 组检验全部显著！"
                    ),
                }
            ],
        }
        assert "uncorrected_multiple_testing_p_inflation" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}
    elif pitfall_rule_code == "orphan_qualitative_interview_decoupled_from_quant":
        flawed = {
            "title": "访谈与调查报告",
            "sections": [
                {
                    "id": "s1",
                    "title": "二、深度访谈与扎根编码专节",
                    "body": "我们对受访者 R01、R02 开展半结构化访谈摘录大量原话感受，但访谈结论未与正式问卷量表维度或定量模型开展任何构念映射。",
                }
            ],
        }
        assert "orphan_qualitative_interview_decoupled_from_quant" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}
    elif pitfall_rule_code == "pilot_sample_confused_with_formal_sample":
        flawed = {
            "title": "社区消费调查",
            "sections": [
                {
                    "id": "s1",
                    "title": "三、预调查与正式样本合并回归",
                    "body": "将预调查回收的 n = 45 份小样本直接并入正式调查样本分母凑足总样本，并直接基于预调查小样本 n = 45 运行正式结构方程模型外推全市规模。",
                }
            ],
        }
        assert "pilot_sample_confused_with_formal_sample" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}


# ==============================================================================
# Matrix 4: Full 79/79 Advisors <-> benchmarkReport Strict 1:1 Bijection (79 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "check_idx",
    tuple(range(79)),
    ids=[f"advisor79_bijection_check_{i + 1:02d}" for i in range(79)],
)
def test_readiness120_seventy_nine_advisors_and_benchmark_strict_bijection(check_idx: int) -> None:
    """Verify every single one of the 79 benchmark checks has a unique advisor owner and passes flagship pack."""
    fe = _run_frontend_79_bijection_and_18_methods_snapshot()
    all_checks = fe["allChecks"]
    adv_flat = fe["advisorFlat"]

    assert len(all_checks) >= 79
    assert len(adv_flat) == len(all_checks)
    assert len(set(adv_flat)) == len(all_checks)
    assert sorted(c["id"] for c in all_checks) == sorted(adv_flat)
    assert fe["sectionCheckCount"] >= 39
    assert fe["benchmarkTotalScore"] == 100

    chk = all_checks[check_idx]
    assert chk["ownerAdvisor"] in {"design", "evidence", "modeling", "figures", "writing", "delivery"}
    assert chk["status"] in {"pass", "na"}
    if chk["status"] == "pass":
        assert chk["score"] > 0
    _assert_clean_prose(chk["label"])
    _assert_clean_prose(chk["detail"])


# ==============================================================================
# Matrix 5: Executive Brief & 10-Slide Oral Script Clause-Boundary Precision (18 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "slide_idx",
    tuple(range(10)),
    ids=[f"oral_clause_slide_{i + 1:02d}" for i in range(10)],
)
def test_readiness120_ten_slide_oral_script_clause_integrity_and_zero_duplication(slide_idx: int) -> None:
    """Verify every slide oral script ends at a clean clause boundary with balanced parens and zero duplicate padding."""
    fe = _run_frontend_79_bijection_and_18_methods_snapshot()
    assert fe["tsScriptIntegrity"]["passed"] is True
    assert fe["tsScriptIntegrity"]["cleanSlideCount"] == 10

    pack = build_defense_rehearsal_pack(_build_wave42_contender_report())
    integrity = pack["scriptIntegrity"]
    assert integrity["passed"] is True
    assert integrity["zeroDuplicateSentences"] is True
    assert integrity["zeroTruncatedTokens"] is True
    assert integrity["balancedParentheses"] is True

    sc = integrity["slideChecks"][slide_idx]
    assert sc["slideIndex"] == slide_idx + 1
    assert sc["passed"] is True
    assert sc["endsCleanly"] is True
    assert sc["duplicateSentenceCount"] == 0
    assert sc["truncatedTokenCount"] == 0
    _assert_clean_prose(pack["slideTimings"][slide_idx]["oralScript"])


@pytest.mark.parametrize(
    "precision_case",
    (
        "formal_sample_excludes_pilot_n48",
        "theory_model_names_blacklisted_from_segments",
        "balanced_clause_truncation_eliminates_orphan_parens",
        "oral_auditor_catches_duplicate_filler_sentences",
        "oral_auditor_catches_unbalanced_parentheses_or_truncated_tail",
        "deck_oral_integrity_auditor_full_10_slide_summary",
        "mixed_triangulation_appendix_bundle_auditor",
        "optional_seventh_executive_brief_bundle_slot",
    ),
)
def test_readiness120_executive_brief_and_oral_precision_edge_cases(precision_case: str) -> None:
    """Verify Wave 42 root-cause fixes across Executive Policy Brief, Oral Script Integrity, and 7-slot Bundle."""
    contender = _build_wave42_contender_report()

    if precision_case == "formal_sample_excludes_pilot_n48":
        fe = _run_frontend_79_bijection_and_18_methods_snapshot()
        assert "48" not in fe["tsBriefSampleBoundary"]
        n_ext = extract_formal_sample_size(contender)
        assert n_ext == 620
        brief = build_executive_policy_brief(contender)
        assert "620" in brief["sampleBoundary"] and "48" not in brief["sampleBoundary"]
        assert audit_executive_policy_brief(brief)["passed"] is True
        return

    if precision_case == "theory_model_names_blacklisted_from_segments":
        fe = _run_frontend_79_bijection_and_18_methods_snapshot()
        for bad_name in ("技术接受模型", "结构方程模型", "计划行为理论", "创新扩散理论", "层次分析模型"):
            assert is_blacklisted_segment_candidate(bad_name) is True
            assert all(bad_name not in seg for seg in fe["tsBriefTargetSegments"])
        assert is_blacklisted_segment_candidate("高粘性品质信赖型") is False
        brief = build_executive_policy_brief(contender)
        assert all("技术接受模型" not in seg for seg in brief["targetSegments"])
        return

    if precision_case == "balanced_clause_truncation_eliminates_orphan_parens":
        raw = "基于三阶段分层抽样（有效样本 n = 620，Kish 有效样本量 n_eff = 543.9，加权设计效应 Deff_w = 1.14），仅表征横截面条件统计关联。"
        truncated = truncate_at_clause_with_balanced_parens(raw, max_chars=42)
        assert truncated.count("（") == truncated.count("）")
        assert "））" not in truncated
        return

    if precision_case == "oral_auditor_catches_duplicate_filler_sentences":
        dup_script = "本页汇报核心回归结果（β = 0.38）。相关统计证据详见第四章。相关统计证据详见第四章。"
        chk = audit_single_oral_script_integrity(dup_script, 5)
        assert chk["passed"] is False and chk["zeroDuplicateSentences"] is False
        return

    if precision_case == "oral_auditor_catches_unbalanced_parentheses_or_truncated_tail":
        bad_paren = "本页展示多阶段抽样配额（计入设计效应 Deff = 1.35，未闭合括号直接收尾。"
        chk = audit_single_oral_script_integrity(bad_paren, 3)
        assert chk["passed"] is False and chk["balancedParentheses"] is False
        return

    if precision_case == "deck_oral_integrity_auditor_full_10_slide_summary":
        clean_scripts = [f"第 {i + 1} 页汇报实证核心结论，样本量 n = 620，各项检验均稳健达标。" for i in range(10)]
        res = audit_deck_oral_scripts_integrity(clean_scripts)
        assert res["passed"] is True and res["cleanSlideCount"] == 10
        return

    if precision_case == "mixed_triangulation_appendix_bundle_auditor":
        tri_chk = audit_mixed_methods_triangulation_appendix(contender)
        assert tri_chk["passed"] is True
        assert tri_chk["cohensKappaReported"] is True
        assert tri_chk["hasConstructPathMapping"] is True
        return

    assert EXECUTIVE_POLICY_BRIEF_FILENAME == "07_致决策部门一页纸实证政策内参专报.md"
    brief_md = build_bundle_executive_policy_brief(contender)["markdown"]
    base_artifacts = {
        "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-vol",
        "02_独立附录与可复现材料卷.docx": b"PK\x03\x04app-vol",
        "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04deck-vol",
        "04_评委追问防守手卡与合规自检清单.md": "四段式评委追问防守手卡".encode("utf-8"),
        EXECUTIVE_POLICY_BRIEF_FILENAME: brief_md.encode("utf-8"),
    }
    mf7 = build_dual_volume_submission_manifest(
        title=contender["title"],
        artifacts=base_artifacts,
        main_volume_pages=48,
        include_executive_policy_brief=True,
        report_payload=contender,
    )
    assert any(f["fileName"] == EXECUTIVE_POLICY_BRIEF_FILENAME for f in mf7["files"])
    assert audit_dual_volume_submission_manifest(mf7)["passed"] is True


# ==============================================================================
# Matrix 6: 120/120 Permanent CI Guardrail Meta-Registry, 20-Exhibit Tiering & 92 Protected Assets (20 tests)
# ==============================================================================


EXPECTED_52_FRONTEND_SUITES: tuple[str, ...] = (
    "ui-de-tech-and-typography-guard.test.mjs",
    "ui-accessibility-and-focus-guard.test.mjs",
    "bundle-lazy-boundary-guard.test.mjs",
    "css-responsive-and-motion-guard.test.mjs",
    "router-heavy-actions.test.mjs",
    "route-metadata-and-headers-guard.test.mjs",
    "print-media-and-pdf-hygiene-guard.test.mjs",
    "tex-lazy-and-global-boundaries.test.mjs",
    "statistical-symbol-spacing.test.mjs",
    "docx-and-pptx-export-hygiene-guard.test.mjs",
    "zero-orphan-assets-and-dead-css-guard.test.mjs",
    "latex-and-csv-export-hygiene-guard.test.mjs",
    "submission-preflight-and-anonymity-guard.test.mjs",
    "svg-chart-and-palette-hygiene-guard.test.mjs",
    "transcript-and-artifact-export-hygiene-guard.test.mjs",
    "nextjs-api-routes-security-and-hygiene-guard.test.mjs",
    "public-survey-and-collection-safety-guard.test.mjs",
    "report-benchmark-and-advisor-honesty-guard.test.mjs",
    "statistical-inference-and-sampling-honesty-guard.test.mjs",
    "canvas-workflow-and-recovery-integrity-guard.test.mjs",
    "frontend-lib-prose-and-error-purity-guard.test.mjs",
    "topic-advisor-and-gazetteer-integrity-guard.test.mjs",
    "national-award-typesetting-and-bold-anchor-guard.test.mjs",
    "national-award-rich-study-and-storyline-guard.test.mjs",
    "desktop-pet-and-companion-hygiene-guard.test.mjs",
    "questionnaire-national-award-redteam-guard.test.mjs",
    "roadshow-pptx-and-defense-notes-guard.test.mjs",
    "empirical-exhibit-and-weighting-guard.test.mjs",
    "sav-fieldwork-handoff-and-cleaning-guard.test.mjs",
    "studio-tools-and-defense-docx-hygiene-guard.test.mjs",
    "specialty-models-kano-fsqca-wtp-psm-guard.test.mjs",
    "report-benchmark-grand-finals-pitfalls-guard.test.mjs",
    "grand-finals-insert-and-workbench-guard.test.mjs",
    "paper-pages-virtualization-and-print-guard.test.mjs",
    "prose-mother-insight-and-abstract-meter-guard.test.mjs",
    "narrative-coherence-and-bridge-benchmark-guard.test.mjs",
    "heterogeneity-moderation-did-and-insert-guard.test.mjs",
    "questionnaire-codebook-and-eight-methods-ui-guard.test.mjs",
    "competition-submission-bundle-and-dual-volume-guard.test.mjs",
    "econometric-moderation-did-and-volume-benchmark-guard.test.mjs",
    "ordinal-brant-and-latent-profile-guard.test.mjs",
    "national-jury-rubric-and-gap-prescription-guard.test.mjs",
    "ordinal-lpa-and-ipa-benchmark-guard.test.mjs",
    "agent-bridge-hydration-stability-and-sub1000kb-guard.test.mjs",
    "psychometric-ave-htmt-and-spatial-moran-guard.test.mjs",
    "competition-100-guard-century-benchmark-guard.test.mjs",
    "robustness-oster-bounds-and-winsorize-guard.test.mjs",
    "robustness-and-defense-bijection-73-guard.test.mjs",
    "raking-weights-and-doubly-robust-aipw-guard.test.mjs",
    "raking-aipw-and-compliance-bijection-76-guard.test.mjs",
    "fdr-qvalue-and-mixed-triangulation-guard.test.mjs",
    "fdr-triangulation-and-79-bijection-guard.test.mjs",
)

EXPECTED_68_BACKEND_SUITES: tuple[str, ...] = (
    "test_outbound_de_tech_and_prose_guard.py",
    "test_api_error_hygiene.py",
    "test_llm_error_hygiene.py",
    "test_security_and_tenant_isolation_guard.py",
    "test_public_art_assets_integrity.py",
    "test_api_performance_headers.py",
    "test_api_user_message_purity.py",
    "test_protected_assets_sha256_guard.py",
    "test_production_surface_lockdown.py",
    "test_svg_and_latex_export_contracts.py",
    "test_sse_and_streaming_hygiene.py",
    "test_cross_stack_contract_parity.py",
    "test_alembic_and_schema_integrity_guard.py",
    "test_deterministic_seed_and_reproducibility.py",
    "test_upload_and_archive_security_guard.py",
    "test_idempotency_and_concurrency_guard.py",
    "test_openapi_and_export_headers_guard.py",
    "test_csrf_and_origin_enforcement_guard.py",
    "test_audit_log_and_secret_redaction_guard.py",
    "test_agent_tool_bus_and_hitl_guard.py",
    "test_http_method_and_content_type_matrix_guard.py",
    "test_epistemic_memory_and_grounding_guard.py",
    "test_csv_formula_injection_and_export_safety_guard.py",
    "test_team_rbac_and_invite_lifecycle_guard.py",
    "test_plot_and_stat_sandbox_ast_security_guard.py",
    "test_session_cookie_and_auth_lifecycle_guard.py",
    "test_latex_and_report_compile_security_guard.py",
    "test_model_services_and_ssrf_encryption_guard.py",
    "test_questionnaires_and_proposals_integrity_guard.py",
    "test_topics_and_topic_projects_security_guard.py",
    "test_survey_runs_and_silicon_simulation_guard.py",
    "test_knowledge_and_system_endpoints_guard.py",
    "test_projects_and_agent_chat_lifecycle_guard.py",
    "test_workflow_tasks_and_grants_security_guard.py",
    "test_autonomous_routes_and_sse_contract_guard.py",
    "test_cover_and_wordcloud_visual_services_guard.py",
    "test_pre_submission_gate_and_ai_usage_guard.py",
    "test_statistical_isa_and_epistemic_graph_guard.py",
    "test_national_award_writing_and_guidance_guard.py",
    "test_national_award_plot_and_exhibit_guard.py",
    "test_uploads_sav_and_submission_adversarial_guard.py",
    "test_questionnaire_redteam_and_anti_bias_guard.py",
    "test_fieldwork_cleaning_and_sav_handoff_guard.py",
    "test_specialty_models_kano_fsqca_wtp_psm_guard.py",
    "test_grand_finals_method_pitfalls_redteam_guard.py",
    "test_exports_reports_and_drafts_concurrency_guard.py",
    "test_mother_insight_and_orphan_section_redteam_guard.py",
    "test_roadshow_defense_and_rebuttal_service_guard.py",
    "test_heterogeneity_moderation_and_did_guard.py",
    "test_econometric_moderation_did_and_bundle_redteam_guard.py",
    "test_ordinal_parallel_and_latent_profile_guard.py",
    "test_national_jury_rubric_and_scoring_guard.py",
    "test_ordinal_lpa_and_ipa_pitfalls_redteam_guard.py",
    "test_fornell_larcker_ave_and_spatial_moran_guard.py",
    "test_executive_brief_and_reproducible_appendix_guard.py",
    "test_psychometric_ave_htmt_and_spatial_redteam_guard.py",
    "test_oster_bounds_and_winsorize_robustness_guard.py",
    "test_defense_rehearsal_pacing_and_crossexam_guard.py",
    "test_robustness_omitted_variable_and_rehearsal_redteam_guard.py",
    "test_ten_thousand_tests_competition_readiness_guard.py",
    "test_raking_weights_and_doubly_robust_aipw_guard.py",
    "test_blind_anonymity_and_ai_compliance_ledger_guard.py",
    "test_unweighted_skew_aipw_overlap_and_compliance_redteam_guard.py",
    "test_grand_finals_16_methods_18_plots_bijection_guard.py",
    "test_fdr_multiplicity_and_mixed_triangulation_guard.py",
    "test_brief_rehearsal_precision_and_triangulation_appendix_guard.py",
    "test_fdr_multiplicity_and_qual_quant_decoupling_redteam_guard.py",
    "test_120_guards_18_methods_20_plots_readiness_guard.py",
)


@pytest.mark.parametrize(
    "batch_idx",
    tuple(range(12)),
    ids=[f"guard_registry_batch_{b + 1:02d}_of_12" for b in range(12)],
)
def test_readiness120_hundred_twenty_permanent_ci_guardrails_on_disk_and_no_only(batch_idx: int) -> None:
    """Verify all 120 permanent CI guardrails (`52` FE + `68` BE) exist, `>= 1,000 B`, and zero `.only`."""
    assert len(EXPECTED_52_FRONTEND_SUITES) == len(set(EXPECTED_52_FRONTEND_SUITES)) == 52
    assert len(EXPECTED_68_BACKEND_SUITES) == len(set(EXPECTED_68_BACKEND_SUITES)) == 68

    all_120: list[tuple[str, Path]] = [
        *[("fe", FRONTEND_DIR / "tests" / fn) for fn in EXPECTED_52_FRONTEND_SUITES],
        *[("be", REPO_ROOT / "apps" / "backend" / "tests" / fn) for fn in EXPECTED_68_BACKEND_SUITES],
    ]
    assert len(all_120) == 120
    chunk = all_120[batch_idx * 10 : (batch_idx + 1) * 10]
    assert len(chunk) == 10
    for layer, path in chunk:
        assert path.is_file(), f"Missing permanent CI guardrail: {path}"
        raw = path.read_bytes()
        assert len(raw) >= 1000, f"Undersized CI guardrail (<1KB): {path}"
        src = raw.decode("utf-8")
        if layer == "fe":
            assert re.search(r"\b(?:test|it|describe)\.only\s*\(", src) is None, f".only leak in {path}"
        else:
            assert re.search(r"@pytest\.mark\.only\b", src) is None, f"pytest.mark.only leak in {path}"


@pytest.mark.parametrize(
    "arch_case",
    (
        "five_tier_12_14_16_18_20_exhibits_backward_compat",
        "autonomous_suite_20_exhibits_fdr_and_triangulation_snapshots",
        "all_92_protected_assets_zero_drift",
        "frozen_26_core_assets_count",
        "shared_14_package_assets_count",
        "locked_52_skill_assets_count",
        "zero_cross_role_agent_imports_in_multi_agent",
        "sub946kb_agent_and_sub710kb_agent_workspace_lazy_files_exist",
    ),
)
def test_readiness120_five_tier_exhibits_protected_92_assets_and_architecture(arch_case: str) -> None:
    """Lock 5-tier 12/14/16/18/20 exhibit compatibility, 92 protected assets, and zero cross-role imports."""
    ds = _build_wave42_empirical_dataset()
    rows = ds["rows"][:48]
    sb = build_inline_sandbox(
        title="五阶二十键展品兼容集",
        questions=[{"id": k, "variable": k, "text": k, "type": "single" if k in ("age_grp", "gender_grp", "treat") else "number"} for k in rows[0]],
        rows=[{"answers": dict(r), "visibility": {k: True for k in r}} for r in rows],
        classification="actual",
    )

    if arch_case == "five_tier_12_14_16_18_20_exhibits_backward_compat":
        assert len(summarize_grand_finals_exhibits(sb)) == 12
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True, include_robustness=True)) == 16
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True, include_robustness=True, include_raking_aipw=True)) == 18
        assert len(
            summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
            )
        ) == 20
        return

    if arch_case == "autonomous_suite_20_exhibits_fdr_and_triangulation_snapshots":
        suite20 = run_grand_finals_empirical_suite(
            sb,
            fdr_hypotheses=ds["hyps"],
            triangulation_links=ds["links"],
            triangulation_cohens_kappa=0.86,
            triangulation_new_codes=0,
        )
        assert len(suite20["exhibits"]) >= 20
        reg_methods = {r["method"] for r in suite20["registered_results"]}
        assert "fdr-multiplicity" in reg_methods and "mixed-triangulation" in reg_methods
        for reg in suite20["registered_results"]:
            _assert_clean_prose(reg["nonCausalInterpretation"])
        return

    if arch_case == "all_92_protected_assets_zero_drift":
        rep = verify_sha256_manifest(
            REPO_ROOT,
            ALL_92_PROTECTED_SHA256,
            exhaustive_dirs=("packages/evi-x-shared", *LOCKED_SKILL_DIRS),
        )
        assert rep == {"missing": [], "drifted": [], "unexpected": []}
        return

    if arch_case == "frozen_26_core_assets_count":
        assert len(FROZEN_26_CORE_SHA256) == 26
        return

    if arch_case == "shared_14_package_assets_count":
        assert len(SHARED_14_PACKAGE_SHA256) == 14
        return

    if arch_case == "locked_52_skill_assets_count":
        assert len(LOCKED_52_SKILL_SHA256) == 52
        return

    if arch_case == "sub946kb_agent_and_sub710kb_agent_workspace_lazy_files_exist":
        assert (FRONTEND_DIR / "components" / "agent" / "AgentWorkspaceLazy.tsx").is_file()
        assert (FRONTEND_DIR / "components" / "workbench" / "RuleWorkbenchPanel.tsx").is_file()
        assert (FRONTEND_DIR / "components" / "agent" / "ComposerDeferredControls.tsx").is_file()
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
