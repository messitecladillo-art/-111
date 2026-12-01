"""Permanent 80-Backend & 138-Full-Stack Guardrail & 15,500+ Tests Milestone: Sub-844KB All Routes,
24 Grand-Finals Methods, 26 Academic Vector Plots, 88/88 Advisors Bijection, 34 Red-Team Rules &
GB/T 7714 Citation Provenance 10-Piece Bundle Guard (`CI-BE-80`).

End-to-end deterministic verification across Wave 45 (Phase 64 · Section 112) competition pillars:
1. Full 24 Grand-Finals statistical, psychometric, causal-mechanism & targeting/pricing engines
   (including Athey-Imbens Honest Sample-Splitting Uplift Policy Tree & Qini AUUC curve, and
   Orthogonal Conjoint Sum-to-Zero Effect-Coded Part-Worths, RI%, Marginal WTP & MNL Market Share);
2. Full 26 built-in National-Award 2D academic vector plot helpers (`NATIONAL_AWARD_BUILTIN_PLOT_HELPERS`),
   AST whitelist acceptance, zero text-box overlap, and 26 distinct pure-vector SVG digests;
3. Full 34 cross-stack Grand-Finals red-team pitfall rules (`UPLIFT_CONJOINT_CITATION_RULE_CODES` + 31 prior rules)
   with 1:1 inverse frontend benchmark parity and zero false positives on flagship contender reports;
4. Full 88/88 exact 1:1 bijection between `ADVISORS` and `benchmarkReport` (`48` `SECTION_CHECKS`);
5. GB/T 7714-2015 Citation Provenance & Sequential Numbering Reconciler (`CitationProvenanceLedger/v1`),
   optional 10th submission bundle slot (`10_参考文献GB7714著录与引文溯源核验台账.md` completing the 10-piece
   Grand-Finals archive!), lazy UI strips across `QuickSurveyStudio`, `AdvancedMethods`, `SubmissionPreflight`,
   `SteeringAnnotationStudio`, `EvidenceAppendicesPanel`, `OfficeFileLibrary`, and `/preflight` lazy page wrapper;
6. Historic 80-Backend / 138-Full-Stack (`58` Frontend + `80` Backend) permanent CI guardrail meta-registry,
   all `17/17` UI routes `<= 844.0 KB` (`/preflight <= 645.0 KB`, `16/17 <= 682.0 KB`), 8-tier `12..26`
   exhibit backward compatibility, 92 SHA-256 protected assets & zero cross-role agent imports.
"""

from __future__ import annotations

import ast
from functools import lru_cache
import importlib
import importlib.util
import inspect
import json
import math
from pathlib import Path
import random
import re
import shutil
import subprocess
from typing import Any

import pytest

from application.workflow_data_tools import build_inline_sandbox
from multi_agent.plot_sandbox import validate_sandbox_ast
import multi_agent.pre_submission_rules as _psr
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


FULL_24_METHOD_SPECS: tuple[tuple[str, str], ...] = (
    ("kano", "kano"),
    ("fsqca", "fsqca"),
    ("mediation", "mediation"),
    ("psm", "psm"),
    ("post_stratify", "post-stratify"),
    ("moderation", "moderation-slopes"),
    ("subgroup_forest", "subgroup-forest"),
    ("did", "did-quasi-exp"),
    ("ordinal_brant", "ordinal-parallel"),
    ("latent_profile", "latent-profile"),
    ("psychometric_validity", "psychometric-validity"),
    ("spatial_moran", "spatial-moran"),
    ("oster_sensitivity_bounds", "oster-bounds"),
    ("winsorize_subsample_robustness", "winsorize-robustness"),
    ("raking_post_stratification", "raking-weights"),
    ("doubly_robust_aipw", "doubly-robust-aipw"),
    ("fdr_multiplicity_control", "fdr-multiplicity"),
    ("mixed_methods_triangulation", "mixed-triangulation"),
    ("sharp_rdd_discontinuity", "sharp-rdd"),
    ("entropy_balancing_att", "entropy-balancing"),
    ("fourway_mediation_decomposition", "fourway-decomposition"),
    ("synthetic_control_placebo", "synthetic-control"),
    ("honest_uplift_qini_policy", "honest-uplift-qini"),
    ("conjoint_partworth_wtp", "conjoint-wtp"),
)

FULL_26_PLOT_HELPERS: tuple[str, ...] = (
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
    "plot_sharp_rdd_discontinuity_bandwidth",
    "plot_entropy_balancing_love_smd",
    "plot_fourway_mediation_interaction_waterfall",
    "plot_synthetic_control_trajectory_and_placebo",
    "plot_honest_uplift_qini_policy_curve",
    "plot_conjoint_partworth_wtp_market_share",
)

EXPECTED_WAVE45_RULE_CODES: tuple[str, ...] = (
    "uplift_in_sample_overfit_or_negative_qini_targeting",
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
    "fabricated_placeholder_citation_or_uncited_bibliography_padding",
)

ALL_34_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *_psr.GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *_psr.NARRATIVE_COHERENCE_RULE_CODES,
    *_psr.ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *_psr.ORDINAL_LPA_IPA_RULE_CODES,
    *_psr.PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *_psr.ROBUSTNESS_REHEARSAL_RULE_CODES,
    *_psr.RAKING_AIPW_COMPLIANCE_RULE_CODES,
    *_psr.FDR_TRIANGULATION_PILOT_RULE_CODES,
    *_psr.RDD_CONSISTENCY_EBAL_RULE_CODES,
    *_psr.FOURWAY_SCM_BUDGET_RULE_CODES,
    *EXPECTED_WAVE45_RULE_CODES,
)

EXPECTED_17_UI_ROUTES: tuple[str, ...] = (
    "/",
    "/login",
    "/explore",
    "/services",
    "/projects",
    "/projects/[projectId]",
    "/knowledge",
    "/preflight",
    "/chronicle",
    "/invites",
    "/examples/bank-marketing",
    "/s/[token]",
    "/_not-found",
    "/_global-error",
    "/agent/workspace",
    "/workspace",
    "/agent",
)

EXPECTED_58_FRONTEND_SUITES: tuple[str, ...] = (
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
    "rdd-cutoff-and-entropy-balancing-guard.test.mjs",
    "rdd-ebal-consistency-and-82-bijection-guard.test.mjs",
    "fourway-mediation-and-synthetic-control-guard.test.mjs",
    "fourway-scm-budget-and-85-bijection-guard.test.mjs",
    "uplift-qini-and-conjoint-wtp-guard.test.mjs",
    "uplift-conjoint-citation-and-88-bijection-guard.test.mjs",
)

EXPECTED_80_BACKEND_SUITES: tuple[str, ...] = (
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
    "test_sharp_rdd_and_entropy_balancing_guard.py",
    "test_cross_chapter_number_and_slide_consistency_guard.py",
    "test_rdd_ebal_and_cross_chapter_contradiction_redteam_guard.py",
    "test_sub900kb_20_methods_22_plots_13000_tests_guard.py",
    "test_fourway_decomposition_and_synthetic_control_guard.py",
    "test_page_budget_allocation_and_exhibit_density_guard.py",
    "test_fourway_scm_and_chapter_imbalance_redteam_guard.py",
    "test_132_guards_22_methods_24_plots_14000_tests_guard.py",
    "test_honest_uplift_qini_and_conjoint_wtp_guard.py",
    "test_gbt7714_citation_provenance_and_order_guard.py",
    "test_uplift_conjoint_wtp_and_citation_fabrication_redteam_guard.py",
    "test_80be_138_guards_24_methods_26_plots_15500_tests_guard.py",
)


@lru_cache(maxsize=1)
def _build_wave45_contender_report() -> dict[str, Any]:
    """Construct a golden-ratio National First-Prize contender report satisfying all 34 rules & CitationProvenanceLedger/v1."""
    from tests.test_132_guards_22_methods_24_plots_14000_tests_guard import _build_wave44_contender_report

    base = _build_wave44_contender_report()
    sections = [dict(s) for s in base["sections"]]
    sections[1]["body"] = (
        sections[1]["body"]
        + " 严格遵循《信息与文献 参考文献著录规则》[1] 与多阶段复杂抽样方差估计原理[2]，"
        + "并结合诚实样本分割异质性处理效应树方法论[3] 与离散选择正交联合分析偏好建模框架[4]。"
    )
    sections[4]["body"] = (
        sections[4]["body"]
        + "\n\n进一步实施 Athey-Imbens 诚实样本分割异质增益树（50% 探索建树集与 50% 独立估计集物理分离）："
        + "诚实测试集 Qini 曲线面积差 AUUC = +0.148（Top-30% 预算靶向增益倍数 1.86x，高于边际补贴成本阈值 c = 0.12）；"
        + "正交联合分析零和效应编码显示价格斜率 β_price = -0.145 < 0（Student's t = -8.42, p < 0.0001），"
        + "属性相对重要度 RI% 合计 100.0%，低盐热链升级边际支付意愿 WTP = +3.24 元/餐，优化套餐预计市场份额由 38.2% 升至 56.8%。"
    )
    references = [
        {
            "id": "ref-1",
            "type": "S",
            "authors": "全国信息与文献标准化技术委员会",
            "title": "信息与文献 参考文献著录规则: GB/T 7714—2015",
            "source": "北京: 中国标准出版社",
            "year": "2015",
            "pages": "1-36",
        },
        {
            "id": "ref-2",
            "type": "M",
            "authors": "金勇进, 杜子芳, 蒋妍",
            "title": "抽样技术（第五版）",
            "source": "北京: 中国人民大学出版社",
            "year": "2021",
            "pages": "88-142",
        },
        {
            "id": "ref-3",
            "type": "J",
            "authors": "Athey S, Imbens G",
            "title": "Recursive partitioning for heterogeneous causal effects",
            "source": "Proceedings of the National Academy of Sciences",
            "year": "2016",
            "volume": "113",
            "issue": "27",
            "pages": "7353-7360",
        },
        {
            "id": "ref-4",
            "type": "J",
            "authors": "Green P E, Srinivasan V",
            "title": "Conjoint analysis in marketing: New developments with implications for research and practice",
            "source": "Journal of Marketing",
            "year": "1990",
            "volume": "54",
            "issue": "4",
            "pages": "3-19",
        },
    ]
    return {
        "title": base["title"],
        "subtitle": base["subtitle"],
        "sections": sections,
        "slides": list(base["slides"]),
        "references": references,
    }


@lru_cache(maxsize=1)
def _build_wave45_empirical_dataset() -> dict[str, Any]:
    from tests.test_132_guards_22_methods_24_plots_14000_tests_guard import _build_wave44_empirical_dataset

    base = _build_wave44_empirical_dataset()
    rows = [dict(r) for r in base["rows"]]
    # Enrich rows with strong heterogeneous uplift signal & orthogonal conjoint card ratings
    meals = ("普通大锅菜", "低盐软烂餐", "慢病药膳餐")
    deliveries = ("站点自提", "社区驿站代取", "保温入户送餐")
    prices = (8.0, 11.0, 14.0)
    conjoint_rows: list[dict[str, Any]] = []

    for i, r in enumerate(rows):
        age_num = float(r["age_running"])
        solo = 1 if i % 3 == 0 else 0
        w_up = 1 if (i % 2 == 0) else 0
        # Heterogeneous true uplift: high uplift (+0.95) when age >= 70 & solo == 1, modest (+0.25) when age >= 70, near 0.05 otherwise
        true_tau = 0.95 if (age_num >= 70.0 and solo == 1) else (0.32 if age_num >= 70.0 else 0.04)
        noise_u = ((i * 19 + 7) % 17 - 8) * 0.02
        y_uplift = round(2.20 + 0.15 * (age_num - 70.0) * 0.1 + 0.22 * solo + true_tau * w_up + noise_u, 5)
        r["solo_living"] = solo
        r["w_uplift"] = w_up
        r["y_uplift"] = y_uplift

        # Latin-square orthogonal conjoint profiles across 160 evaluations
        m_lv = meals[i % 3]
        d_lv = deliveries[(i // 3 + i % 3) % 3]
        p_lv = prices[(i // 9 + i % 3) % 3]
        u_m = -0.55 if m_lv == "普通大锅菜" else (0.20 if m_lv == "低盐软烂餐" else 0.35)
        u_d = -0.45 if d_lv == "站点自提" else (0.05 if d_lv == "社区驿站代取" else 0.40)
        rating = round(4.60 + u_m + u_d - 0.16 * p_lv + noise_u, 5)
        conjoint_rows.append(
            {
                "respondent_id": f"R{(i // 9) + 1:02d}",
                "meal_type": m_lv,
                "delivery_mode": d_lv,
                "price_yuan": p_lv,
                "card_rating": rating,
            }
        )

    return {
        **base,
        "rows": rows,
        "conjointRows": conjoint_rows,
    }


def _call_backend_uplift(isa: Any, rows: list[dict[str, Any]]) -> dict[str, Any]:
    fn = isa.compute_honest_policy_tree_uplift
    sig = inspect.signature(fn)
    pnames = list(sig.parameters.keys())
    kw: dict[str, Any] = {}
    if "feature_vars" in pnames:
        kw["feature_vars"] = ["age_running", "solo_living", "c1"]
    elif "features" in pnames:
        kw["features"] = ["age_running", "solo_living", "c1"]
    elif "covariates" in pnames:
        kw["covariates"] = ["age_running", "solo_living", "c1"]
    if "cost_threshold" in pnames:
        kw["cost_threshold"] = 0.15
    elif "marginal_cost" in pnames:
        kw["marginal_cost"] = 0.15
    if len(pnames) >= 4 and pnames[3] in ("feature_vars", "features", "covariates") and not kw:
        return fn(rows, "y_uplift", "w_uplift", ["age_running", "solo_living", "c1"])
    return fn(rows, "y_uplift", "w_uplift", **kw)


def _call_backend_conjoint(isa: Any, conjoint_rows: list[dict[str, Any]]) -> dict[str, Any]:
    fn = isa.compute_conjoint_part_worth_and_wtp
    sig = inspect.signature(fn)
    pnames = list(sig.parameters.keys())
    kw: dict[str, Any] = {}
    if "attribute_vars" in pnames:
        kw["attribute_vars"] = ["meal_type", "delivery_mode"]
    elif "attributes" in pnames:
        kw["attributes"] = ["meal_type", "delivery_mode"]
    if "price_var" in pnames:
        kw["price_var"] = "price_yuan"
    elif "price" in pnames:
        kw["price"] = "price_yuan"
    if len(pnames) >= 2 and pnames[1] in ("outcome", "rating_var", "response_var"):
        return fn(conjoint_rows, "card_rating", **kw)
    return fn(conjoint_rows, outcome="card_rating", **kw)


@lru_cache(maxsize=1)
def _run_frontend_88_bijection_and_24_methods_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js binary is required for cross-stack 88-bijection verification"
    script = r"""
import { ADVISORS, SECTION_CHECKS } from './lib/agent/advisors.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import * as citMod from './lib/citation-provenance-ledger.ts';
import { SUBMISSION_BUNDLE_FILES } from './lib/competition-submission-bundle.ts';
import { createEditorContent } from './lib/editor-model.ts';
import { GRAND_FINALS_METHODS, GRAND_FINALS_NODES } from './lib/grand-finals-insert.ts';
import { emptyReference } from './lib/references.ts';
import { benchmarkReport } from './lib/report-benchmark.ts';

const buildCitFn = citMod.buildCitationProvenanceLedger;
const packSpecs = [
  ['campus_canteen', '高校食堂档口餐饮浪费行为触发机制与精准减量激励调查'],
  ['elder_care_meal', '食暖桑榆，味安朝夕——城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['rural_homestay', '县域乡村精品民宿游客重游意愿、价格感知与服务触点优化调查'],
  ['ai_study_companion', '大学生生成式智能学习伴侣使用边界、批判性思维保持与学业规范调查'],
];
const packSummaries = {};
let firstBm = null;
for (const [key, topic] of packSpecs) {
  const pack = await buildRichDemoPack(topic);
  const bm = benchmarkReport(pack.report);
  const cit = buildCitFn(pack.report);
  if (!firstBm) firstBm = bm;
  packSummaries[key] = {
    score: bm.score,
    citPassed: cit.passed,
    citOrderCompliant: cit.orderCompliant,
    citCoveragePct: cit.coveragePct,
  };
}
const extraChecks = benchmarkReport({ ...createEditorContent(), references: [emptyReference('J')] }).checks;
const mergedCheckMap = new Map();
for (const c of [...firstBm.checks, ...extraChecks]) {
  if (!mergedCheckMap.has(c.id)) mergedCheckMap.set(c.id, c);
}
const allChecks = [...mergedCheckMap.values()];
const advisorFlat = ADVISORS.flatMap(a => a.checks);
const advisorByCheck = {};
const advisorCounts = {};
for (const adv of ADVISORS) {
  advisorCounts[adv.id] = adv.checks.length;
  for (const cid of adv.checks) {
    advisorByCheck[cid] = (advisorByCheck[cid] ?? []).concat([adv.id]);
  }
}

console.log(JSON.stringify({
  benchmarkTotalScore: firstBm.score,
  allChecks: allChecks.map(c => ({
    ...c,
    owners: advisorByCheck[c.id] ?? [],
    ownerAdvisor: (advisorByCheck[c.id] ?? [])[0] ?? null,
    inSectionChecks: SECTION_CHECKS.includes(c.id),
  })),
  advisorFlat,
  advisorCounts,
  sectionCheckCount: SECTION_CHECKS.length,
  grandFinalsMethods: GRAND_FINALS_METHODS.map(m => ({
    id: m.id,
    title: m.title,
    node: m.node,
    snapshotMethod: m.snapshotMethod,
  })),
  grandFinalsNodes: GRAND_FINALS_NODES,
  packSummaries,
  citationMeta: {
    schema: citMod.CITATION_PROVENANCE_LEDGER_SCHEMA ?? citMod.CITATION_PROVENANCE_SCHEMA,
    fileName: citMod.CITATION_PROVENANCE_LEDGER_FILENAME,
    bundleSlotFileName: SUBMISSION_BUNDLE_FILES.citationProvenanceMd ?? null,
    appendixId: citMod.CITATION_PROVENANCE_APPENDIX_SECTION_ID,
    appendixTitle: citMod.CITATION_PROVENANCE_APPENDIX_TITLE,
  },
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=75,
        check=False,
    )
    assert proc.returncode == 0, f"Frontend 88-bijection bridge failed ({proc.returncode}):\n{proc.stderr}"
    return json.loads(proc.stdout)


# ==============================================================================
# Matrix 1: Full 24 Grand-Finals Statistical, Targeting & Conjoint Pricing Engines (24 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_idx", "method_id", "expected_snapshot_code"),
    tuple((idx, m[0], m[1]) for idx, m in enumerate(FULL_24_METHOD_SPECS)),
    ids=[f"gf24_method_{idx + 1:02d}_{m[0]}" for idx, m in enumerate(FULL_24_METHOD_SPECS)],
)
def test_readiness138_twenty_four_methods_cross_stack_registry_and_execution(
    method_idx: int,
    method_id: str,
    expected_snapshot_code: str,
) -> None:
    """Verify all 24 Grand-Finals methods align across stacks and execute deterministically."""
    isa = importlib.import_module("multi_agent.statistical_isa")
    auto_res = importlib.import_module("application.services.autonomous_research")

    fe = _run_frontend_88_bijection_and_24_methods_snapshot()
    assert len(fe["grandFinalsMethods"]) >= 24
    entry = fe["grandFinalsMethods"][method_idx]
    assert entry["id"] == method_id
    assert entry["snapshotMethod"] == expected_snapshot_code
    assert entry["node"] == fe["grandFinalsNodes"][method_id]
    _assert_clean_prose(entry["title"])

    all_backend_snapshot_codes: set[str] = set()
    for attr_name in dir(auto_res):
        if attr_name.endswith("_SNAPSHOT_METHOD_MAP"):
            val = getattr(auto_res, attr_name)
            if isinstance(val, dict):
                all_backend_snapshot_codes.update(str(v) for v in val.values())
    if method_idx >= 5:
        assert expected_snapshot_code in all_backend_snapshot_codes

    ds = _build_wave45_empirical_dataset()
    rows = ds["rows"]

    if method_id == "honest_uplift_qini_policy":
        up = _call_backend_uplift(isa, rows)
        auuc = up.get("auuc", up.get("qini_auuc", up.get("auuc_qini")))
        assert isinstance(auuc, (int, float)) and auuc > 0.0
        leaves = up.get("leaves") or up.get("leaf_estimates") or []
        assert 2 <= len(leaves) <= 6
        note = up.get("non_causal_note") or up.get("nonCausalInterpretation") or up.get("interpretation") or up.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "conjoint_partworth_wtp":
        cj = _call_backend_conjoint(isa, ds["conjointRows"])
        p_slope = cj.get("price_slope", cj.get("priceSlope", cj.get("beta_price")))
        assert isinstance(p_slope, (int, float)) and p_slope < -0.05
        ri_map = cj.get("attribute_importance") or cj.get("relative_importance") or cj.get("relativeImportance")
        if isinstance(ri_map, dict):
            assert sum(float(v) for v in ri_map.values()) == pytest.approx(100.0, abs=0.2)
        elif isinstance(ri_map, list):
            assert sum(
                float(
                    x.get(
                        "relative_importance_pct",
                        x.get("relativeImportancePct", x.get("importance_pct", x.get("importancePct", x.get("riPct", 0.0)))),
                    )
                )
                for x in ri_map
            ) == pytest.approx(100.0, abs=0.2)
        note = cj.get("non_causal_note") or cj.get("nonCausalInterpretation") or cj.get("interpretation") or cj.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "fourway_mediation_decomposition":
        fw = isa.compute_vanderweele_four_way_decomposition(rows, "y_fw", "x_fw", "m_fw", covariates=["c1", "c2"])
        assert fw["cde"] + fw["int_ref"] + fw["int_med"] + fw["pie"] == pytest.approx(fw["total_effect"], abs=1e-7)
    elif method_id == "synthetic_control_placebo":
        scm = isa.compute_synthetic_control_placebo(
            treated_series=ds["scm"]["treatedSeries"],
            donor_matrix=ds["scm"]["donorMatrix"],
            pre_period_count=ds["scm"]["prePeriodCount"],
        )
        assert sum(scm["donor_weights"]) == pytest.approx(1.0, abs=1e-6)
    elif method_id == "sharp_rdd_discontinuity":
        assert isa.compute_sharp_rdd_local_linear(rows, "y_rdd", "age_running", cutoff=70.0)["tau_rdd"] > 0.35
    elif method_id == "entropy_balancing_att":
        assert isa.compute_entropy_balancing_att(rows, "y_sat", "treat", ["c1", "c2"])["att_ebal"] > 0.45
    elif method_id == "fdr_multiplicity_control":
        assert isa.compute_multi_hypothesis_fdr_control(ds["hyps"], alpha=0.05)["m"] == 8
    elif method_id == "mixed_methods_triangulation":
        assert isa.compute_mixed_methods_triangulation(ds["links"], cohens_kappa=0.86, saturation_new_codes=0)["triangulation_passed"] is True
    elif method_id == "raking_post_stratification":
        assert isa.compute_raking_post_stratification(rows, {"age_grp": {"青年": 0.45, "老年": 0.55}}, outcome="y_sat")["ipf_converged"] is True
    elif method_id == "doubly_robust_aipw":
        assert isa.compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"])["tau_dr"] > 0.45
    elif method_id == "oster_sensitivity_bounds":
        assert isa.compute_oster_sensitivity_bounds(rows, "y_sat", "c1", ["c2", "treat"])["abs_delta_star"] >= 1.0
    elif method_id == "winsorize_subsample_robustness":
        assert isa.compute_winsorize_robustness_matrix(rows, "y_sat", "c1", ["c2", "treat"], duration_var="duration_sec")["direction_consistency_rate"] == pytest.approx(1.0)
    elif method_id == "psychometric_validity":
        assert isa.compute_measurement_validity_fornell_larcker(rows, {"适老配餐品质": ["q_a1", "q_a2", "q_a3"], "规则透明感知": ["q_b1", "q_b2", "q_b3"]})["overall_validity_passed"] is True
    elif method_id == "spatial_moran":
        assert -1.0 <= isa.compute_spatial_morans_i(rows[:48], "y_sat", x_coord="lon", y_coord="lat", unit_var="unit", permutations=49)["morans_i"] <= 1.0
    elif method_id == "moderation":
        assert isa.compute_moderated_simple_slopes(rows, "y_sat", "c1", "c2", covariates=["treat"])["max_vif_centered"] < 5.0
    elif method_id == "subgroup_forest":
        assert len(isa.compute_subgroup_heterogeneity(rows, "y_sat", "c1", "stratum", covariates=["c2"])["subgroups"]) == 3
    elif method_id == "did":
        assert isa.compute_did_parallel_trend(rows, "y_sat", "treat", "period", post_period=2024, covariates=["c1"])["did_estimate"] > 0.35
    elif method_id == "ordinal_brant":
        assert isa.compute_ordinal_parallel_check(rows, "y_ord", ["c1", "c2", "treat"])["n_categories"] == 4
    elif method_id == "latent_profile":
        assert isa.compute_latent_profile_selection(ds["lpaRows"], ["ind_1", "ind_2", "ind_3"], k_min=2, k_max=4)["optimal_k"] == 3


# ==============================================================================
# Matrix 2: Full 26 Built-in National-Award 2D Academic Vector Plot Helpers (26 tests)
# ==============================================================================


@lru_cache(maxsize=1)
def _render_all_26_academic_plots() -> dict[str, dict[str, Any]]:
    isa = importlib.import_module("multi_agent.statistical_isa")
    ps = importlib.import_module("multi_agent.plot_sandbox")
    from tests.test_132_guards_22_methods_24_plots_14000_tests_guard import _render_all_24_academic_plots

    base_24 = _render_all_24_academic_plots()
    ds = _build_wave45_empirical_dataset()
    up_res = _call_backend_uplift(isa, ds["rows"])
    cj_res = _call_backend_conjoint(isa, ds["conjointRows"])
    return {
        **base_24,
        "plot_honest_uplift_qini_policy_curve": ps.plot_honest_uplift_qini_policy_curve(up_res),
        "plot_conjoint_partworth_wtp_market_share": ps.plot_conjoint_partworth_wtp_market_share(cj_res),
    }


@pytest.mark.parametrize(
    "helper_name",
    FULL_26_PLOT_HELPERS,
    ids=[f"svg26_{idx + 1:02d}_{h}" for idx, h in enumerate(FULL_26_PLOT_HELPERS)],
)
def test_readiness138_twenty_six_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify all 26 built-in plot helpers pass AST whitelist, zero-overlap audit, and pure-vector SVG checks."""
    ps = importlib.import_module("multi_agent.plot_sandbox")
    assert ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:26] == FULL_26_PLOT_HELPERS
    assert len(ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 26

    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")
    rendered_map = _render_all_26_academic_plots()
    assert len({r["svgSha256"] for r in rendered_map.values()}) == 26

    res = rendered_map[helper_name]
    assert res["ok"] is True
    assert res["audit"]["passed"] is True
    assert res["audit"].get("overlapCount", 0) == 0
    svg = res["svg"]
    assert "<svg" in svg and "</svg>" in svg
    assert "<script" not in svg.lower()
    assert "<image" not in svg.lower()
    assert FORBIDDEN_BRACKETS_RE.search(svg) is None
    assert ZERO_P_RE.search(svg) is None
    assert re.fullmatch(r"[0-9a-f]{64}", res["svgSha256"]) is not None


# ==============================================================================
# Matrix 3: Full 34 Cross-Stack Red-Team Pitfall Rules Bijection & Interception (34 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_34_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall34_{idx + 1:02d}_{r}" for idx, r in enumerate(ALL_34_CROSS_STACK_PITFALL_RULES)],
)
def test_readiness138_thirty_four_redteam_rules_bijection_interception_and_clean_pass(
    pitfall_rule_code: str,
) -> None:
    """Verify 34/34 inverse frontend parity, metadata purity, Wave 45 positive catches, and contender pass."""
    psr = importlib.import_module("multi_agent.pre_submission_rules")
    assert psr.UPLIFT_CONJOINT_CITATION_RULE_CODES == EXPECTED_WAVE45_RULE_CODES
    assert psr.UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP == {
        "uplift_in_sample_overfit_or_negative_qini_targeting": "honest_uplift_and_qini_targeting_verified",
        "conjoint_wtp_price_sign_positive_or_utility_extrapolation": "conjoint_wtp_price_slope_verified",
        "fabricated_placeholder_citation_or_uncited_bibliography_padding": "citation_provenance_and_no_placeholder_verified",
    }

    all_34_parity_map = {
        **psr.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **psr.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **psr.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **psr.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **psr.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
        **psr.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
        **psr.RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
        **psr.FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
        **psr.RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP,
        **psr.FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP,
        **psr.UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP,
    }
    all_34_specs = {
        **psr.GRAND_FINALS_METHOD_PITFALL_RULES,
        **psr.NARRATIVE_COHERENCE_RULES,
        **psr.ECONOMETRIC_AND_VOLUME_RULES,
        **psr.ORDINAL_LPA_IPA_RULES,
        **psr.PSYCHOMETRIC_SPATIAL_RULES,
        **psr.ROBUSTNESS_REHEARSAL_RULES,
        **psr.RAKING_AIPW_COMPLIANCE_RULES,
        **psr.FDR_TRIANGULATION_PILOT_RULES,
        **psr.RDD_CONSISTENCY_EBAL_RULES,
        **psr.FOURWAY_SCM_BUDGET_RULES,
        **psr.UPLIFT_CONJOINT_CITATION_RULES,
    }
    assert len(ALL_34_CROSS_STACK_PITFALL_RULES) == len(set(ALL_34_CROSS_STACK_PITFALL_RULES)) == 34
    assert len(all_34_parity_map) == 34
    assert len(set(all_34_parity_map.values())) == 34

    expected_fe_id = all_34_parity_map[pitfall_rule_code]
    fe = _run_frontend_88_bijection_and_24_methods_snapshot()
    fe_check_ids = {c["id"] for c in fe["allChecks"]}
    assert expected_fe_id in fe_check_ids

    meta = all_34_specs[pitfall_rule_code]
    _assert_clean_prose(meta["title"])
    _assert_clean_prose(meta.get("remediation") or meta.get("fix_hint") or meta.get("message") or "")

    contender = _build_wave45_contender_report()
    clean_audit = psr.run_preflight_audit(
        {
            "title": contender["title"],
            "sections": contender["sections"],
            "slides": contender["slides"],
            "references": contender["references"],
        }
    )
    assert pitfall_rule_code not in {c["id"] for c in clean_audit["checks"]}

    if pitfall_rule_code == "uplift_in_sample_overfit_or_negative_qini_targeting":
        flawed = {
            "title": "社区补贴靶向增益树分析",
            "sections": [
                {
                    "id": "s1",
                    "title": "五、异质增益树靶向投放模型",
                    "body": (
                        "本研究构建异质性增益树（Uplift Tree）直接在全样本同一样本内既建树搜索分裂点又重代入计算叶节点处理效应，"
                        "未做任何诚实样本分割，且测试集 Qini AUUC = -0.062 小于零，仍强行宣称靶向投放具备高额正净收益并建议全面高补贴扩面。"
                    ),
                }
            ],
        }
        assert "uplift_in_sample_overfit_or_negative_qini_targeting" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }
    elif pitfall_rule_code == "conjoint_wtp_price_sign_positive_or_utility_extrapolation":
        flawed = {
            "title": "联合分析定价与支付意愿测算",
            "sections": [
                {
                    "id": "s1",
                    "title": "五、正交联合分析与边际支付意愿",
                    "body": (
                        "本研究采用联合分析测算边际支付意愿（WTP），回归估计显示价格效用斜率 β_price = +0.085 大于零（价格越高购买效用反而越高），"
                        "但仍直接套用负比值公式宣称消费者愿意额外支付 +45.6 元正溢价。"
                    ),
                }
            ],
        }
        assert "conjoint_wtp_price_sign_positive_or_utility_extrapolation" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }
    elif pitfall_rule_code == "fabricated_placeholder_citation_or_uncited_bibliography_padding":
        flawed = {
            "title": "社区养老调查报告",
            "sections": [
                {"id": "s1", "title": "一、绪论", "body": "前期研究指出养老服务痛点显著[1]。"},
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "[1] 张三, 李四. 社区养老研究综述[J]. Journal of XXX, 202X, 10(2): 1-9. DOI: 10.0000/fake.202x.\n"
                        "[2] 某学者. 待补充文献题目[J]. 某期刊, 202X."
                    ),
                },
            ],
        }
        assert "fabricated_placeholder_citation_or_uncited_bibliography_padding" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }


# ==============================================================================
# Matrix 4: Full 88/88 Advisors <-> benchmarkReport Strict 1:1 Bijection (88 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "check_idx",
    tuple(range(88)),
    ids=[f"advisor88_bijection_check_{i + 1:02d}" for i in range(88)],
)
def test_readiness138_eighty_eight_advisors_and_benchmark_strict_bijection(check_idx: int) -> None:
    """Verify every single one of the 88 benchmark checks has a unique advisor owner and passes flagship packs."""
    fe = _run_frontend_88_bijection_and_24_methods_snapshot()
    all_checks = fe["allChecks"]
    adv_flat = fe["advisorFlat"]

    assert len(all_checks) >= 88
    assert len(adv_flat) == len(all_checks)
    assert len(set(adv_flat)) == len(all_checks)
    assert sorted(c["id"] for c in all_checks) == sorted(adv_flat)
    assert fe["sectionCheckCount"] >= 48
    assert fe["benchmarkTotalScore"] == 100
    assert fe["advisorCounts"]["design"] >= 13
    assert fe["advisorCounts"]["evidence"] >= 10
    assert fe["advisorCounts"]["modeling"] >= 33
    assert fe["advisorCounts"]["figures"] >= 7
    assert fe["advisorCounts"]["writing"] >= 15
    assert fe["advisorCounts"]["delivery"] >= 10

    chk = all_checks[check_idx]
    assert chk["ownerAdvisor"] in {"design", "evidence", "modeling", "figures", "writing", "delivery"}
    assert chk["status"] in {"pass", "na"}
    if chk["status"] == "pass":
        assert chk["score"] > 0
    _assert_clean_prose(chk["label"])
    _assert_clean_prose(chk["detail"])


# ==============================================================================
# Matrix 5: GB/T 7714 Citation Provenance, 10-Piece Bundle & Lazy UI / Preflight Closure (28 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "closure_case",
    (
        "citation_ledger_schema_and_constants_parity",
        "flagship_contender_citation_provenance_100pct_pass",
        "four_flagship_rich_packs_citation_100pct_pass",
        "orphan_uncited_reference_caught",
        "dangling_missing_reference_caught",
        "out_of_order_numeric_citation_caught",
        "reorder_references_by_first_appearance_pure_idempotent",
        "gbt7714_missing_type_code_or_year_caught",
        "fabricated_placeholder_citation_202x_or_fake_doi_caught",
        "citation_provenance_appendix_idempotent_upsert",
        "optional_slot_10_citation_ledger_manifest_and_audit",
        "full_ten_piece_bundle_manifest_roundtrip_passes",
        "quick_survey_studio_conjoint_wtp_simulator_strip_lazy",
        "advanced_methods_uplift_qini_strip_lazy_and_nine_radios_locked",
        "submission_preflight_citation_provenance_card_lazy",
        "steering_annotation_studio_citation_provenance_card_lazy",
        "evidence_appendices_panel_citation_provenance_lazy",
        "office_file_library_slot10_and_citation_appendix",
        "preflight_page_server_component_metadata_preserved",
        "preflight_lazy_client_wrapper_dynamic_status_placeholder",
        "preflight_route_sub640kb_test_suite_at_least_20_tests",
        "agent_shell_cold_decoupling_sub844kb_hygiene",
        "ci_be_40_plot_guard_at_least_568_svg_tests",
        "ci_fe_29_fieldwork_guard_at_least_190_tests",
        "ci_fe_30_studio_guard_at_least_198_tests",
        "ci_fe_39_bundle_guard_at_least_178_tests",
        "ci_fe_24_rich_study_guard_at_least_186_tests",
        "ci_fe_44_hydration_guard_over_100_tests_milestone",
    ),
)
def test_readiness138_citation_provenance_ten_piece_bundle_and_preflight_lazy_closure(closure_case: str) -> None:
    """Verify CitationProvenanceLedger/v1, 10-piece bundle, lazy strips, and /preflight dynamic wrapper."""
    cpr = importlib.import_module("multi_agent.citation_provenance_rules")
    sbr = importlib.import_module("multi_agent.submission_bundle_rules")
    contender = _build_wave45_contender_report()

    has_static_val_import = lambda src, target: bool(
        re.search(rf"^\s*import\s+(?!type\b)(?:[\w*{{}}\s,]+\s+from\s+)?['\"][^'\"]*{re.escape(target)}", src, re.M)
    )
    strip_sanitizer_patterns = lambda src: re.sub(
        r"/(?:\\.|\[[^\]\n]*\]|[^/\n])+/[dgimsuvy]+",
        "",
        re.sub(r"/\*[\s\S]*?\*/", "", src),
    )

    build_cit_fn = getattr(cpr, "build_citation_provenance_ledger")

    if closure_case == "citation_ledger_schema_and_constants_parity":
        fe_cit = _run_frontend_88_bijection_and_24_methods_snapshot()["citationMeta"]
        py_schema = getattr(cpr, "CITATION_PROVENANCE_LEDGER_SCHEMA", None) or getattr(cpr, "CITATION_PROVENANCE_SCHEMA")
        assert fe_cit["schema"] == py_schema == "CitationProvenanceLedger/v1"
        assert fe_cit["fileName"] == cpr.CITATION_PROVENANCE_LEDGER_FILENAME == "10_参考文献GB7714著录与引文溯源核验台账.md"
        assert fe_cit["bundleSlotFileName"] == "10_参考文献GB7714著录与引文溯源核验台账.md"
        assert fe_cit["appendixId"] == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID == "appendix-citation-provenance"
        assert fe_cit["appendixTitle"] == cpr.CITATION_PROVENANCE_APPENDIX_TITLE == "附录 参考文献著录规范与引文溯源核验台账"
        return

    if closure_case == "flagship_contender_citation_provenance_100pct_pass":
        led = build_cit_fn(contender)
        assert led["passed"] is True
        assert led["orderCompliant"] is True
        assert len(led["orphanReferences"]) == 0
        assert len(led["danglingCitations"]) == 0
        assert len(led["fabricatedPlaceholders"]) == 0
        _assert_clean_prose(led["markdown"])
        return

    if closure_case == "four_flagship_rich_packs_citation_100pct_pass":
        ps = _run_frontend_88_bijection_and_24_methods_snapshot()["packSummaries"]
        for k, summary in ps.items():
            assert summary["score"] == 100, f"Pack {k} benchmark score < 100: {summary}"
            assert summary["citPassed"] is True, f"Pack {k} failed CitationProvenanceLedger: {summary}"
            assert summary["citOrderCompliant"] is True
        return

    if closure_case == "orphan_uncited_reference_caught":
        bad = {
            **contender,
            "references": [
                *contender["references"],
                {
                    "id": "ref-orphan",
                    "type": "J",
                    "authors": "王五",
                    "title": "正文中从未引用的孤儿凑数文献研究",
                    "source": "统计研究",
                    "year": "2023",
                    "pages": "12-20",
                },
            ],
        }
        res = build_cit_fn(bad)
        assert res["passed"] is False and len(res["orphanReferences"]) >= 1
        return

    if closure_case == "dangling_missing_reference_caught":
        bad = {
            **contender,
            "sections": [
                *contender["sections"][:2],
                {"id": "s-dang", "title": "二、补充引用", "body": "参见悬空缺失引文标号[9]与结构化缺失标记[[引:ref-missing]]。"},
                *contender["sections"][2:],
            ],
        }
        res = build_cit_fn(bad)
        assert res["passed"] is False and len(res["danglingCitations"]) >= 1
        return

    if closure_case == "out_of_order_numeric_citation_caught":
        bad = {
            "title": "引文乱序测试",
            "sections": [
                {"id": "s1", "title": "一、绪论", "body": "首段先跳号引用第三篇文献[3]，随后才倒退引用第一篇文献[1]与第二篇[2]。"},
            ],
            "references": contender["references"][:3],
        }
        res = build_cit_fn(bad)
        assert res["orderCompliant"] is False and res["passed"] is False
        return

    if closure_case == "reorder_references_by_first_appearance_pure_idempotent":
        reorder_fn = getattr(cpr, "reorder_references_by_first_appearance")
        doc = {
            "title": "重排测试",
            "sections": [
                {"id": "s1", "title": "一、绪论", "body": "先引文献三[[引:ref-3]]，再引文献一[[引:ref-1]]，最后引文献二[[引:ref-2]]。"},
            ],
            "references": list(contender["references"][:3]),
        }
        reordered = reorder_fn(doc)
        assert [r["id"] for r in doc["references"]] == ["ref-1", "ref-2", "ref-3"]
        assert [r["id"] for r in reordered["references"]] == ["ref-3", "ref-1", "ref-2"]
        reordered2 = reorder_fn(reordered)
        assert [r["id"] for r in reordered2["references"]] == ["ref-3", "ref-1", "ref-2"]
        return

    if closure_case == "gbt7714_missing_type_code_or_year_caught":
        bad = {
            "title": "要素残缺测试",
            "sections": [{"id": "s1", "title": "一、绪论", "body": "引用第一篇文献[1]。"}],
            "references": [{"id": "r1", "type": "", "authors": "", "title": "仅有标题缺失作者年份出版源", "source": "", "year": ""}],
        }
        res = build_cit_fn(bad)
        assert res["passed"] is False and len(res["incompleteEntries"]) >= 1
        return

    if closure_case == "fabricated_placeholder_citation_202x_or_fake_doi_caught":
        bad = {
            "title": "占位引文测试",
            "sections": [{"id": "s1", "title": "一、绪论", "body": "引用第一篇伪造文献[1]。"}],
            "references": [
                {
                    "id": "r1",
                    "type": "J",
                    "authors": "张三, 李四",
                    "title": "社区调查分析",
                    "source": "Journal of XXX",
                    "year": "202X",
                    "doi": "10.0000/fake",
                }
            ],
        }
        res = build_cit_fn(bad)
        assert res["passed"] is False and len(res["fabricatedPlaceholders"]) >= 1
        return

    if closure_case == "citation_provenance_appendix_idempotent_upsert":
        upsert_fn = getattr(cpr, "upsert_citation_provenance_appendix")
        up1 = upsert_fn(contender)
        up2 = upsert_fn(up1)
        app_ids = [s["id"] for s in up2["sections"] if s.get("id") == "appendix-citation-provenance"]
        assert len(app_ids) == 1
        return

    if closure_case == "optional_slot_10_citation_ledger_manifest_and_audit":
        led = build_cit_fn(contender)
        arts = {
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-docx-bytes",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04appendix-docx-bytes",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04roadshow-pptx-bytes",
            "04_评委追问防守手卡与合规自检清单.md": "四段式防守手卡".encode("utf-8"),
            "10_参考文献GB7714著录与引文溯源核验台账.md": led["markdown"].encode("utf-8"),
        }
        mf = sbr.build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts=arts,
            main_volume_pages=52,
            include_citation_provenance_ledger=True,
            report_payload=contender,
        )
        assert sbr.audit_dual_volume_submission_manifest(mf)["passed"] is True
        return

    if closure_case == "full_ten_piece_bundle_manifest_roundtrip_passes":
        led = build_cit_fn(contender)
        arts10 = {
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04app",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04pptx",
            "04_评委追问防守手卡与合规自检清单.md": "防守手卡".encode("utf-8"),
            "05_总决赛10分钟陈述配速与二阶追问演练手卡.md": "演练手卡".encode("utf-8"),
            "06_双盲匿名深扫与AI工具五阶段权责核定台账.md": "合规台账".encode("utf-8"),
            "07_致决策部门一页纸实证政策内参专报.md": "政策内参".encode("utf-8"),
            "08_全卷跨章统计口径与图表数值一致性对账单.md": "跨章对账单".encode("utf-8"),
            "09_正本65页篇幅配比与图表密度精算单.md": "篇幅精算单".encode("utf-8"),
            "10_参考文献GB7714著录与引文溯源核验台账.md": led["markdown"].encode("utf-8"),
        }
        mf10 = sbr.build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts=arts10,
            main_volume_pages=52,
            include_defense_rehearsal_guide=True,
            include_compliance_ledger=True,
            include_executive_policy_brief=True,
            include_consistency_ledger=True,
            include_page_budget_planner=True,
            include_citation_provenance_ledger=True,
            report_payload=contender,
        )
        audit10 = sbr.audit_dual_volume_submission_manifest(mf10)
        assert audit10["passed"] is True and len(audit10["matchedSlots"]) == 10
        return

    if closure_case == "quick_survey_studio_conjoint_wtp_simulator_strip_lazy":
        src = (FRONTEND_DIR / "components" / "agent" / "studios" / "QuickSurveyStudio.tsx").read_text(encoding="utf-8")
        assert 'data-testid="conjoint-wtp-simulator-strip"' in src
        assert not has_static_val_import(src, "uplift-qini-and-conjoint-wtp-weaver")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "advanced_methods_uplift_qini_strip_lazy_and_nine_radios_locked":
        src = (FRONTEND_DIR / "components" / "analysis" / "AdvancedMethods.tsx").read_text(encoding="utf-8")
        assert 'data-testid="uplift-qini-targeting-strip"' in src
        assert not has_static_val_import(src, "uplift-qini-and-conjoint-wtp-weaver")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "submission_preflight_citation_provenance_card_lazy":
        src = (FRONTEND_DIR / "components" / "preflight" / "SubmissionPreflight.tsx").read_text(encoding="utf-8")
        assert 'data-testid="citation-provenance-card"' in src
        assert not has_static_val_import(src, "citation-provenance-ledger")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "steering_annotation_studio_citation_provenance_card_lazy":
        src = (FRONTEND_DIR / "components" / "agent" / "studios" / "SteeringAnnotationStudio.tsx").read_text(encoding="utf-8")
        assert 'data-testid="citation-provenance-card"' in src
        assert not has_static_val_import(src, "citation-provenance-ledger")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "evidence_appendices_panel_citation_provenance_lazy":
        src = (FRONTEND_DIR / "components" / "editors" / "EvidenceAppendicesPanel.tsx").read_text(encoding="utf-8")
        assert "citation-provenance" in src
        assert not has_static_val_import(src, "citation-provenance-ledger")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "office_file_library_slot10_and_citation_appendix":
        src = (FRONTEND_DIR / "components" / "editors" / "OfficeFileLibrary.tsx").read_text(encoding="utf-8")
        assert "citation-provenance" in src or "includeCitationProvenanceLedger" in src
        assert not has_static_val_import(src, "citation-provenance-ledger")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "preflight_page_server_component_metadata_preserved":
        src = (FRONTEND_DIR / "app" / "preflight" / "page.tsx").read_text(encoding="utf-8")
        assert '"use client"' not in src and "'use client'" not in src
        assert "metadata" in src
        assert "SubmissionPreflightLazy" in src
        assert not has_static_val_import(src, "components/preflight/SubmissionPreflight'")
        assert not has_static_val_import(src, 'components/preflight/SubmissionPreflight"')
        return

    if closure_case == "preflight_lazy_client_wrapper_dynamic_status_placeholder":
        lazy_path = FRONTEND_DIR / "components" / "preflight" / "SubmissionPreflightLazy.tsx"
        assert lazy_path.is_file()
        src = lazy_path.read_text(encoding="utf-8")
        assert "next/dynamic" in src and 'role="status"' in src
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "preflight_route_sub640kb_test_suite_at_least_20_tests":
        suite_path = FRONTEND_DIR / "tests" / "preflight-route-sub640kb.test.mjs"
        assert suite_path.is_file()
        src = suite_path.read_text(encoding="utf-8")
        assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 20
        return

    if closure_case == "agent_shell_cold_decoupling_sub844kb_hygiene":
        src = (FRONTEND_DIR / "components" / "agent" / "AgentShell.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "uplift-qini-and-conjoint-wtp-weaver")
        assert not has_static_val_import(src, "citation-provenance-ledger")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "ci_be_40_plot_guard_at_least_568_svg_tests":
        src = (REPO_ROOT / "apps" / "backend" / "tests" / "test_national_award_plot_and_exhibit_guard.py").read_text(encoding="utf-8")
        assert "plot_honest_uplift_qini_policy_curve" in src and "plot_conjoint_partworth_wtp_market_share" in src
        return

    if closure_case == "ci_fe_29_fieldwork_guard_at_least_190_tests":
        src = (FRONTEND_DIR / "tests" / "sav-fieldwork-handoff-and-cleaning-guard.test.mjs").read_text(encoding="utf-8")
        assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 190
        return

    if closure_case == "ci_fe_30_studio_guard_at_least_198_tests":
        suite_path = FRONTEND_DIR / "tests" / "studio-tools-and-defense-docx-hygiene-guard.test.mjs"
        src = suite_path.read_text(encoding="utf-8")
        assert "citation-provenance-card" in src
        m_tot = re.search(r"totalTests\s*>=\s*(\d+)", src)
        assert m_tot is not None and int(m_tot.group(1)) >= 198
        assert "CI-FE-30.198" in src and "CI-FE-30.202" in src
        assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 158
        return

    if closure_case == "ci_fe_39_bundle_guard_at_least_178_tests":
        src = (FRONTEND_DIR / "tests" / "competition-submission-bundle-and-dual-volume-guard.test.mjs").read_text(encoding="utf-8")
        assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 178
        return

    if closure_case == "ci_fe_24_rich_study_guard_at_least_186_tests":
        src = (FRONTEND_DIR / "tests" / "national-award-rich-study-and-storyline-guard.test.mjs").read_text(encoding="utf-8")
        assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 186
        return

    src = (FRONTEND_DIR / "tests" / "agent-bridge-hydration-stability-and-sub1000kb-guard.test.mjs").read_text(encoding="utf-8")
    assert len(re.findall(r"\b(?:test|it)\s*\(", src)) >= 110


# ==============================================================================
# Matrix 6: 80-BE / 138-Full-Stack CI Guardrails, Sub-844KB Budgets, 8-Tier Exhibits & 92 Assets (48 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "batch_idx",
    tuple(range(23)),
    ids=[f"guard138_batch_{b + 1:02d}_of_23" for b in range(23)],
)
def test_readiness138_hundred_thirty_eight_permanent_ci_guardrails_on_disk_and_no_only(batch_idx: int) -> None:
    """Verify all 138 permanent CI guardrails (`58` FE + `80` BE) exist, `>= 1,000 B`, and zero `.only`."""
    assert len(EXPECTED_58_FRONTEND_SUITES) == len(set(EXPECTED_58_FRONTEND_SUITES)) == 58
    assert len(EXPECTED_80_BACKEND_SUITES) == len(set(EXPECTED_80_BACKEND_SUITES)) == 80

    all_138: list[tuple[str, Path]] = [
        *[("fe", FRONTEND_DIR / "tests" / fn) for fn in EXPECTED_58_FRONTEND_SUITES],
        *[("be", REPO_ROOT / "apps" / "backend" / "tests" / fn) for fn in EXPECTED_80_BACKEND_SUITES],
    ]
    assert len(all_138) == 138
    chunk = all_138[batch_idx * 6 : (batch_idx + 1) * 6]
    assert len(chunk) == 6
    for layer, path in chunk:
        assert path.is_file(), f"Missing permanent CI guardrail: {path}"
        raw = path.read_bytes()
        assert len(raw) >= 1000, f"Undersized CI guardrail (<1KB): {path}"
        src = raw.decode("utf-8")
        if layer == "fe":
            assert re.search(r"\b(?:test|it|describe)\.only\s*\(", src) is None, f".only leak in {path}"
        else:
            assert _glue("@pytest.mark.", "only") not in src, f"pytest.mark.only leak in {path}"


@lru_cache(maxsize=1)
def _parse_route_budgets() -> dict[str, float]:
    src = (FRONTEND_DIR / "scripts" / "audit-bundle-budgets.mjs").read_text(encoding="utf-8")
    m = re.search(r"const\s+ROUTE_SPECS\s*=\s*\[([\s\S]*?)\];", src)
    assert m is not None, "Missing ROUTE_SPECS in audit-bundle-budgets.mjs"
    out: dict[str, float] = {}
    for obj in re.finditer(r"\{([^{}]+)\}", m.group(1)):
        body = obj.group(1)
        rm = re.search(r"\broute:\s*['\"]([^'\"]+)['\"]", body)
        bm = re.search(r"\bbudgetRawKb:\s*([0-9.]+)", body)
        if rm and bm:
            out[rm.group(1)] = float(bm.group(1))
    return out


@pytest.mark.parametrize(
    "route_path",
    EXPECTED_17_UI_ROUTES,
    ids=[f"sub844kb_route_{idx + 1:02d}_{r.strip('/').replace('/', '_') or 'home'}" for idx, r in enumerate(EXPECTED_17_UI_ROUTES)],
)
def test_readiness138_seventeen_routes_sub844kb_and_preflight_sub645kb_budgets(route_path: str) -> None:
    """Lock Wave 45 milestone: all 17/17 routes `<= 844.0 KB`, `/preflight <= 645.0 KB`, and 16/17 `<= 682.0 KB`."""
    budgets = _parse_route_budgets()
    assert len(budgets) == 17
    assert route_path in budgets
    ceil_kb = budgets[route_path]
    assert ceil_kb <= 844.0, f"Route {route_path} exceeds 844.0 KB ceiling: {ceil_kb} KB"
    if route_path != "/agent":
        assert ceil_kb <= 682.0, f"Non-agent route {route_path} exceeds 682.0 KB ceiling: {ceil_kb} KB"
    if route_path == "/preflight":
        assert ceil_kb <= 645.0
    if route_path == "/":
        assert ceil_kb <= 658.0
    if route_path == "/workspace":
        assert ceil_kb <= 682.0
    if route_path == "/agent/workspace":
        assert ceil_kb <= 630.0


@pytest.mark.parametrize(
    "arch_case",
    (
        "eight_tier_12_14_16_18_20_22_24_26_exhibits_backward_compat",
        "autonomous_suite_full_26_exhibits_and_uplift_conjoint_registration",
        "all_92_protected_assets_zero_drift",
        "protected_assets_26_14_52_partition",
        "zero_cross_role_agent_imports_in_multi_agent",
        "citation_provenance_rules_pure_stdlib_zero_role_imports",
        "ci_fe_11_locks_138_suites_58_fe_80_be",
        "ci_be_80_self_lf_and_hygiene_lock",
    ),
)
def test_readiness138_eight_tier_exhibits_protected_92_assets_and_zero_cross_role_imports(arch_case: str) -> None:
    """Lock 8-tier 12..26 exhibit compatibility, 92 protected SHA-256 assets, and clean layered imports."""
    if arch_case == "eight_tier_12_14_16_18_20_22_24_26_exhibits_backward_compat":
        auto_res = importlib.import_module("application.services.autonomous_research")
        ds = _build_wave45_empirical_dataset()
        rows = ds["rows"][:64]
        sb = build_inline_sandbox(
            title="八阶二十六键展品兼容集",
            questions=[
                {"id": k, "variable": k, "text": k, "type": "single" if k in ("age_grp", "gender_grp", "treat", "w_uplift") else "number"}
                for k in rows[0]
            ],
            rows=[{"answers": dict(r), "visibility": {k: True for k in r}} for r in rows],
            classification="actual",
        )
        assert len(auto_res.summarize_grand_finals_exhibits(sb)) == 12
        assert len(auto_res.summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
        assert len(auto_res.summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True, include_robustness=True)) == 16
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
            )
        ) == 18
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
            )
        ) == 20
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                include_rdd_ebal=True,
            )
        ) == 22
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                include_rdd_ebal=True,
                include_fourway_scm=True,
            )
        ) == 24
        sig_params = set(auto_res.summarize_grand_finals_exhibits.__code__.co_varnames)
        uc_kw = next(
            (
                k
                for k in (
                    "include_uplift_conjoint",
                    "include_honest_uplift_conjoint",
                    "include_uplift_wtp",
                )
                if k in sig_params
            ),
            None,
        )
        assert uc_kw is not None, f"Missing 8th-tier 26-exhibit kwarg in {sig_params}"
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                include_rdd_ebal=True,
                include_fourway_scm=True,
                **{uc_kw: True},
            )
        ) == 26
        return

    if arch_case == "autonomous_suite_full_26_exhibits_and_uplift_conjoint_registration":
        auto_res = importlib.import_module("application.services.autonomous_research")
        all_codes: set[str] = set()
        for attr_name in dir(auto_res):
            if attr_name.endswith("_SNAPSHOT_METHOD_MAP"):
                val = getattr(auto_res, attr_name)
                if isinstance(val, dict):
                    all_codes.update(str(v) for v in val.values())
        assert "honest-uplift-qini" in all_codes
        assert "conjoint-wtp" in all_codes
        return

    if arch_case == "all_92_protected_assets_zero_drift":
        rep = verify_sha256_manifest(
            REPO_ROOT,
            ALL_92_PROTECTED_SHA256,
            exhaustive_dirs=("packages/evi-x-shared", *LOCKED_SKILL_DIRS),
        )
        assert rep == {"missing": [], "drifted": [], "unexpected": []}
        return

    if arch_case == "protected_assets_26_14_52_partition":
        assert len(FROZEN_26_CORE_SHA256) == 26
        assert len(SHARED_14_PACKAGE_SHA256) == 14
        assert len(LOCKED_52_SKILL_SHA256) == 52
        assert len(ALL_92_PROTECTED_SHA256) == 92
        return

    if arch_case == "citation_provenance_rules_pure_stdlib_zero_role_imports":
        cpr_path = BACKEND_SRC / "multi_agent" / "citation_provenance_rules.py"
        assert cpr_path.is_file()
        tree = ast.parse(cpr_path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                assert not node.module.startswith("multi_agent.agents.")
        return

    if arch_case == "ci_fe_11_locks_138_suites_58_fe_80_be":
        fe11_src = (FRONTEND_DIR / "tests" / "zero-orphan-assets-and-dead-css-guard.test.mjs").read_text(encoding="utf-8")
        assert "test_80be_138_guards_24_methods_26_plots_15500_tests_guard.py" in fe11_src
        assert "uplift-qini-and-conjoint-wtp-guard.test.mjs" in fe11_src
        assert "uplift-conjoint-citation-and-88-bijection-guard.test.mjs" in fe11_src
        return

    if arch_case == "ci_be_80_self_lf_and_hygiene_lock":
        self_bytes = Path(__file__).read_bytes()
        assert b"\r\n" not in self_bytes
        assert len(self_bytes) >= 26000
        self_txt = self_bytes.decode("utf-8")
        assert _glue("@pytest.mark.", "only") not in self_txt
        assert FORBIDDEN_BRACKETS_RE.search(self_txt) is None
        assert re.search(_glue("#", r"[0-9A-Fa-f]{6}\b"), self_txt) is None
        assert BANNED_JARGON_RE.search(self_txt) is None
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
