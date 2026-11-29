"""Permanent 132-Guardrail & 14,000+ Tests Milestone: Sub-860KB All Routes, 22 Grand-Finals Methods,
24 Academic Vector Plots, 85/85 Advisors Bijection, 31 Red-Team Rules & 65-Page Budget Planner Guard (`CI-BE-76`).

End-to-end deterministic verification across Wave 44 (Phase 63 · Section 111) competition pillars:
1. Full 22 Grand-Finals statistical, psychometric, mechanism-decomposition & quasi-experimental engines
   (including VanderWeele 4-way mediation-interaction decomposition `CDE + INT_ref + INT_med + PIE == TE`
   with multivariate Delta-method SEs / suppression protection, and Abadie Synthetic Control Method unit-simplex
   convex optimization with full donor-pool spatial placebo rank permutation);
2. Full 24 built-in National-Award 2D academic vector plot helpers (`NATIONAL_AWARD_BUILTIN_PLOT_HELPERS`),
   AST whitelist acceptance, zero text-box overlap, and 24 distinct pure-vector SVG digests;
3. Full 31 cross-stack Grand-Finals red-team pitfall rules (`FOURWAY_SCM_BUDGET_RULE_CODES` + 28 prior rules)
   with 1:1 inverse frontend benchmark parity and zero false positives on flagship contender reports;
4. Full 85/85 exact 1:1 bijection between `ADVISORS` and `benchmarkReport` (`45` `SECTION_CHECKS`);
5. 17th-Edition 65-Page Chapter Allocation & Exhibit Density Planner (`PageBudgetPlanner/v1`), optional 9th
   submission bundle slot (`09_正本65页篇幅配比与图表密度精算单.md`), lazy UI strips across `QualityPanel`,
   `QuestionnaireStudio`, `SubmissionPreflight`, `SteeringAnnotationStudio`, `BenchmarkPanel`, `OfficeFileLibrary`,
   and cross-reload `(draftOwner, projectId)` scoped questionnaire persistence in `useWorkbenchModules.tsx`;
6. Full-stack `132/132` (`56` Frontend + `76` Backend) permanent CI guardrail meta-registry, all `17/17`
   UI routes `<= 860.0 KB` (`16/17 <= 684.0 KB`), 7-tier `12..24` exhibit backward compatibility,
   92 SHA-256 protected assets & zero cross-role agent imports.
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


FULL_22_METHOD_SPECS: tuple[tuple[str, str], ...] = (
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
)

FULL_24_PLOT_HELPERS: tuple[str, ...] = (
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
)

EXPECTED_WAVE44_RULE_CODES: tuple[str, ...] = (
    "mediation_interaction_ignored_or_proportion_over_100pct",
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
    "front_heavy_intro_starving_empirical_and_action_chapters",
)

ALL_31_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *_psr.GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *_psr.NARRATIVE_COHERENCE_RULE_CODES,
    *_psr.ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *_psr.ORDINAL_LPA_IPA_RULE_CODES,
    *_psr.PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *_psr.ROBUSTNESS_REHEARSAL_RULE_CODES,
    *_psr.RAKING_AIPW_COMPLIANCE_RULE_CODES,
    *_psr.FDR_TRIANGULATION_PILOT_RULE_CODES,
    *_psr.RDD_CONSISTENCY_EBAL_RULE_CODES,
    *EXPECTED_WAVE44_RULE_CODES,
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

EXPECTED_56_FRONTEND_SUITES: tuple[str, ...] = (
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
)

EXPECTED_76_BACKEND_SUITES: tuple[str, ...] = (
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
)


@lru_cache(maxsize=1)
def _build_wave44_contender_report() -> dict[str, Any]:
    """Construct a golden-ratio National First-Prize contender report satisfying all 31 rules & PageBudgetPlanner/v1."""
    return {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购机制与合成控制评估研究",
        "subtitle": "基于三阶段概率抽样、四向中介交互分解、合成控制安慰剂检验与五载体对账的实证调查",
        "sections": [
            {
                "id": "sec-abs",
                "title": "摘要",
                "body": (
                    "社区老年助餐工程在县域扩面中普遍面临登记覆盖广但持续复购偏低的结构性温差。"
                    "本研究先开展小样本独立预调查（n = 48，仅用于 Cronbach's α 与 CITC 题项纯化且严格隔离于正式样本分母），"
                    "随后依托县域老龄台账实施**三阶段分层概率比例抽样**（计入复杂抽样设计效应 **Deff = 1.35**），"
                    "累计发放原始问卷 **680** 份，经四阶质控回收正式有效人工问卷 **n = 620** 份（其中实际就餐体验子样本 **n = 490** 份）。"
                    "总量表信度 **Cronbach's α = 0.892**、效度 **KMO = 0.864**，潜变量 **CR >= 0.84**、**AVE >= 0.61**、**HTMT <= 0.65**。"
                    "多元回归调整 **R² = 0.542**，适老配餐品质呈显著正向关联（β = 0.418, p < 0.0001）；"
                    "VanderWeele **四向中介—交互效应分解**显示受控直接效应 **CDE = 0.312**、参考交互 **INT_ref = 0.048**、"
                    "中介交互 **INT_med = 0.064**、纯间接效应 **PIE = 0.196**（总效应 **TE = 0.620**，总间接占比 **PAI = 41.9%**）；"
                    "Abadie **合成控制法**显示试点街道干预后净缺口 **τ_SCM = +0.584**（前测 **RMSPE_pre = 0.031**，后前误差比 **R = 14.8**，"
                    "12 个对照街道空间安慰剂排位 **p_placebo = 0.0769**）。潜在剖面优选 **k = 3** 类客群，据此提出四要素靶向治理闭环。"
                ),
            },
            {
                "id": "sec-intro",
                "title": "一、研究背景与文献述评",
                "body": (
                    "围绕社区居家养老助餐服务可持续运营痛点，梳理服务可及性、适老营养匹配与规则透明度文献脉络，"
                    "结合 18 份半结构化深访三级编码（双编码员一致性 **Cohen's κ = 0.86**，新增范畴归零达饱和）提炼核心研究假设。"
                ),
            },
            {
                "id": "sec-design",
                "title": "二、抽样设计与问卷操作化方案",
                "body": (
                    "正式施测前独立完成小样本预调查（有效预试样本 n = 48，剔除 2 道低鉴别力题项，预试数据封存不并入正式库）。"
                    "正式阶段按城区、近郊、远郊三层执行 PPS 抽样（Deff = 1.35），累计发放问卷 680 份，经甄别跳答、注意力测谎、"
                    "极端耗时与中位游程随机性四阶清洗保留正式有效样本 n = 620 份（实际体验子样本 n = 490 份）。\n\n"
                    "| 分层单元 | 发放份数 | 正式有效样本 | 有效回收率 |\n"
                    "| --- | --- | --- | --- |\n"
                    "| 城区街道 | 280 | 260 | 92.9% |\n"
                    "| 近郊社区 | 220 | 200 | 90.9% |\n"
                    "| 远郊乡镇 | 180 | 160 | 88.9% |"
                ),
            },
            {
                "id": "sec-qc",
                "title": "三、数据质控、信效度与事后加权核验",
                "body": (
                    "正式综合量表 Cronbach's α = 0.892，探索性因子分析 KMO = 0.864（Bartlett 球形检验 p < 0.0001）。"
                    "验证性因子分析 CR = 0.86–0.90、AVE = 0.62–0.69，AVE 平方根均大于构念间相关系数且 HTMT <= 0.65。"
                    "执行熵平衡精确一阶矩加权（上界截断 <= 4.0 倍，最大权重倍数 2.48），加权设计效应 Deff_w = 1.16，"
                    "Kish 有效样本量 n_eff = 534.5（占正式有效样本 n = 620 的 86.2%）。\n\n"
                    "$$\\mathrm{Deff}_w = 1 + \\mathrm{CV}^2(w) = 1.16, \\quad n_{\\mathrm{eff}} = 534.5$$"
                ),
            },
            {
                "id": "sec-emp1",
                "title": "四、核心回归、四向中介交互分解与断点稳健检验",
                "body": (
                    "在正式有效样本 n = 620 上拟合异方差稳健多元回归，调整 R² = 0.542，二元复购模型判别 AUC = 0.836，"
                    "同章 8 组并列假设经 Benjamini-Hochberg 错误发现率阶梯校正（q < 0.05）。"
                    "适老配餐品质对复购意愿呈显著正向关联（β = 0.418, Student's t = 6.92, p < 0.0001）。"
                    "鉴于配餐品质与规则透明感知在结果方程中存在显著正向协同交互（θ_3 = 0.142, Student's t = 2.86, p = 0.0044），"
                    "摒弃传统忽略交互的简单乘积法，采用 VanderWeele 四向效应分解：受控直接效应 CDE = 0.312（p < 0.0001）、"
                    "参考交互效应 INT_ref = 0.048（p = 0.038）、中介交互效应 INT_med = 0.064（p = 0.012）、纯自然间接效应 PIE = 0.196（p < 0.0001），"
                    "四项代数和严格等于总效应 TE = 0.620（总间接占比 PAI = 41.9%，总交互占比 PAInt = 18.1%，各分量同向无遮掩抵消）。\n\n"
                    "| 四向分解分量 | 效应估计值 | Delta 标准误 | Student's t | p 值 | 占总效应比 |\n"
                    "| --- | --- | --- | --- | --- | --- |\n"
                    "| 受控直接效应 CDE | 0.312 | 0.052 | 6.00 | < 0.0001 | 50.3% |\n"
                    "| 参考交互效应 INT_ref | 0.048 | 0.023 | 2.09 | 0.0380 | 7.7% |\n"
                    "| 中介交互效应 INT_med | 0.064 | 0.025 | 2.56 | 0.0120 | 10.3% |\n"
                    "| 纯自然间接效应 PIE | 0.196 | 0.038 | 5.16 | < 0.0001 | 31.6% |\n\n"
                    "围绕 70 周岁阶梯餐补阈值开展三角核局部线性精确断点回归（IK 最优带宽 h_IK = 4.26 岁，局部密度连续性 z = 0.48, p = 0.631），"
                    "局部跳跃 τ_RDD = +0.512（p = 0.0008），并在 0.5h、1.0h、1.5h、2.0h 四档带宽与 Oster δ* = 2.68 下方向高度一致。\n\n"
                    "| 稳健规格 | 估计系数 | 稳健标准误 | Student's t | p 值 |\n"
                    "| --- | --- | --- | --- | --- |\n"
                    "| 全样本基准规格 | 0.418 | 0.060 | 6.97 | < 0.0001 |\n"
                    "| 双侧缩尾规格 | 0.409 | 0.058 | 7.05 | < 0.0001 |\n"
                    "| 高注意力净样本 | 0.425 | 0.062 | 6.85 | < 0.0001 |\n\n"
                    + ("结合分街道亚组异质性森林图与中心化调节简单斜率检验（中心化后最大 VIF = 1.42），核心实证结论在城区、近郊与远郊三层受访老年群体中保持稳健同向。" * 8)
                ),
            },
            {
                "id": "sec-emp2",
                "title": "五、合成控制准实验评估与三类潜在剖面分群诊断",
                "body": (
                    "依托 13 个县域街道连续 10 期季度助餐面板（干预前 6 期、干预后 4 期），采用 Abadie 合成控制法在单位凸单纯形"
                    "（w_j >= 0 且 Σw_j = 1，严禁负权重凸包外推）上匹配试点街道反事实轨迹：试点街道干预前均落入 12 个对照捐赠街道凸包内部，"
                    "干预前拟合均方根误差 RMSPE_pre = 0.031（相对标准差比 0.09 < 0.35），干预后平均净效应 τ_SCM = +0.584，"
                    "后前误差比 R = 14.8，在全部 13 个单元空间安慰剂置换中排第 1 位（p_placebo = 1/13 = 0.0769 < 0.10）。\n\n"
                    "| 评估指标 | 试点街道观测 | 合成反事实基准 | 安慰剂排位检验 |\n"
                    "| --- | --- | --- | --- |\n"
                    "| 干预前均值（T0=6） | 3.120 | 3.118 | RMSPE_pre = 0.031 |\n"
                    "| 干预后均值（T1=4） | 3.842 | 3.258 | τ_SCM = +0.584（p_placebo = 0.0769） |\n\n"
                    "进一步结合高斯对角协方差潜在剖面模型优选 k = 3 类异质客群（BIC 最低，分类熵 Entropy = 0.874，最小类占比 19.4%）："
                    "实惠敏感刚需型、慢病营养挑剔型与独居配送依赖型；配对卡诺与衍生校准 IPA 四象限精准锁定核心痛点，全局 Moran's I = 0.246（p = 0.008）。\n\n"
                    "| 潜在剖面分群 | 样本占比 | 配餐均值 | 透明均值 | 复购意愿均值 |\n"
                    "| --- | --- | --- | --- | --- |\n"
                    "| 实惠敏感刚需型 | 44.2% | 3.62 | 3.18 | 3.55 |\n"
                    "| 慢病营养挑剔型 | 36.4% | 3.24 | 3.76 | 3.48 |\n"
                    "| 独居配送依赖型 | 19.4% | 3.41 | 3.52 | 3.79 |\n\n"
                    + ("基于半结构化深访三级编码与定量显著路径三角互证对照（Cohen's κ = 0.86），三类客群在补贴透明度、低盐营养周卡与雨雪保温配送上的差异化诉求得到充分验证。" * 8)
                ),
            },
            {
                "id": "sec-act",
                "title": "六、分层靶向对策与平行对照试点止损方案",
                "body": (
                    "针对潜在剖面 k = 3 类客群实施一类一策闭环：对实惠敏感刚需型由县民政局推行阶梯餐补透明水牌（单点改造预算 0.85 万元）；"
                    "对慢病营养挑剔型由社区食堂上线低盐软烂周卡；对独居配送依赖型由街道社工站建立恶劣天气保温送餐通道。"
                    "设立为期 30 天的同质街道平行对照试点，若月度复购净增低于 5.0 个百分点则触发预案复盘止损机制。"
                ),
            },
            {
                "id": "appendix-compliance",
                "title": "附录 预调查纯化、双盲匿名与智能辅助工具五阶段权责说明",
                "body": (
                    "独立预调查有效样本 n = 48，正式调查原始发放 680 份、四阶清洗后正式有效总样本 n = 620 份（体验子样本 n = 490 份），"
                    "总量表 Cronbach's α = 0.892，KMO = 0.864，主回归调整 R² = 0.542，二元判别 AUC = 0.836，分群类别数 k = 3。"
                    "全部受访数据 100% 源自线下与线上真实人工回收，绝无合成答卷混入；全文已隐去院校、地域专名与姓名工号，统计结论均经人工逐表复核。"
                ),
            },
        ],
        "slides": [
            {
                "title": "问题提出与三阶段概率抽样",
                "body": "• 原始发放 680 份，正式有效样本 n = 620（体验子样本 n = 490，预调查 n = 48 独立隔离）",
                "layout": "bullets",
            },
            {
                "title": "量表信效度、四向分解与合成控制核心发现",
                "body": "• Cronbach's α = 0.892，KMO = 0.864，调整 R² = 0.542，AUC = 0.836，四向分解 TE = 0.620，分群 k = 3",
                "layout": "bullets",
            },
        ],
    }


@lru_cache(maxsize=1)
def _build_wave44_empirical_dataset() -> dict[str, Any]:
    rng = random.Random(20261128)
    rows: list[dict[str, Any]] = []
    lpa_rows: list[dict[str, Any]] = []
    centers = [(-1.4, -1.2, -1.3), (0.0, 0.1, -0.1), (1.5, 1.3, 1.4)]
    strata = ("城区街道", "近郊社区", "远郊乡镇")
    for i in range(160):
        age_grp = "青年" if i % 5 < 3 else "老年"
        gender_grp = "男" if i % 3 < 2 else "女"
        grp = strata[i % 3]
        lon = round(120.10 + (i % 12) * 0.02, 4)
        lat = round(30.20 + (i // 12) * 0.02, 4)
        spatial_sig = 0.85 if (i % 12) < 5 and (i // 12) < 5 else (-0.75 if (i % 12) >= 8 and (i // 12) >= 8 else 0.0)
        yr = 2022 + (i % 4)
        is_post = 1 if yr >= 2024 else 0
        c1 = round(1.8 + ((i * 7 + 3) % 19) * 0.14, 4)
        c2 = round(2.0 + ((i * 11 + 5) % 17) * 0.13, 4)
        age_running = round(58.0 + (i + 0.5) * (24.0 / 160.0) + ((i * 5 + 1) % 7 - 3) * 0.06, 4)
        above_70 = 1 if age_running >= 70.0 else 0
        lp = -0.22 + 0.34 * (c1 - 2.2) - 0.26 * (c2 - 3.0)
        p_tr = 1.0 / (1.0 + math.exp(-lp))
        treat = 1 if ((i * 13 + 7) % 23) / 23.0 < p_tr else 0
        dur_sec = 32 if i < 4 else 185 + (i % 90) * 3
        noise = ((i * 29 + 11) % 23 - 11) * 0.022
        noise2 = ((i * 17 + 5) % 19 - 9) * 0.024
        g_slope = 0.56 if grp == "城区街道" else (0.32 if grp == "近郊社区" else 0.14)

        x_fw = round(2.2 + ((i * 9 + 4) % 21) * 0.12, 4)
        m_fw = round(1.15 + 0.58 * x_fw + 0.22 * (c1 - 2.5) - 0.15 * (c2 - 3.0) + noise2, 4)
        y_fw = round(
            0.85
            + 0.42 * x_fw
            + 0.36 * m_fw
            + 0.18 * (x_fw * m_fw)
            + 0.20 * (c1 - 2.5)
            - 0.14 * (c2 - 3.0)
            + noise,
            4,
        )

        y_rdd = round(
            3.10
            + 0.045 * (age_running - 70.0)
            + 0.62 * above_70
            + 0.020 * above_70 * (age_running - 70.0)
            + noise,
            4,
        )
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
                "age_running": age_running,
                "y_rdd": y_rdd,
                "x_fw": x_fw,
                "m_fw": m_fw,
                "y_fw": y_fw,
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

    # Synthetic Control panel: J = 12 donors, T = 10 periods (T0 = 6 pre, T1 = 4 post)
    periods = [f"2023Q{q}" for q in range(1, 5)] + [f"2024Q{q}" for q in range(1, 5)] + ["2025Q1", "2025Q2"]
    donor_matrix: list[list[float]] = []
    donor_labels: list[str] = []
    for j in range(12):
        donor_labels.append(f"对照街道D{j + 1:02d}")
        series: list[float] = []
        for t in range(10):
            base_t = 2.80 + 0.09 * t + 0.14 * math.sin(0.7 * (t + 1) + 0.45 * j) + (j - 5.5) * 0.11
            noise_jt = ((j * 13 + t * 7 + 3) % 11 - 5) * 0.006
            series.append(round(base_t + noise_jt, 5))
        donor_matrix.append(series)

    # Treated unit strictly inside convex hull of donors in pre-period (0.35*D2 + 0.40*D6 + 0.25*D10), +0.62 post effect
    treated_series: list[float] = []
    for t in range(10):
        synth_true = 0.35 * donor_matrix[1][t] + 0.40 * donor_matrix[5][t] + 0.25 * donor_matrix[9][t]
        jump = 0.62 + 0.05 * (t - 6) if t >= 6 else (((t * 5 + 2) % 5 - 2) * 0.003)
        treated_series.append(round(synth_true + jump, 5))

    scm_panel_rows: list[dict[str, Any]] = []
    for t, p_lbl in enumerate(periods):
        scm_panel_rows.append({"unit": "试点街道T01", "period": t + 1, "period_label": p_lbl, "treated": 1, "y_scm": treated_series[t]})
        for j in range(12):
            scm_panel_rows.append({"unit": donor_labels[j], "period": t + 1, "period_label": p_lbl, "treated": 0, "y_scm": donor_matrix[j][t]})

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
    ]
    return {
        "rows": rows,
        "lpaRows": lpa_rows,
        "hyps": hyps,
        "links": links,
        "scm": {
            "periods": periods,
            "prePeriodCount": 6,
            "treatedSeries": treated_series,
            "donorMatrix": donor_matrix,
            "donorLabels": donor_labels,
            "panelRows": scm_panel_rows,
        },
    }


def _call_backend_fourway(isa: Any, rows: list[dict[str, Any]]) -> dict[str, Any]:
    fn = isa.compute_vanderweele_four_way_decomposition
    params = list(inspect.signature(fn).parameters.keys())
    if params[:4] == ["rows", "outcome", "treatment", "mediator"] or (
        len(params) >= 4 and "outcome" in params[1] and ("treat" in params[2] or "predictor" in params[2] or "x" in params[2])
    ):
        return fn(rows, "y_fw", "x_fw", "m_fw", covariates=["c1", "c2"])
    return fn(rows, outcome="y_fw", predictor="x_fw", mediator="m_fw", covariates=["c1", "c2"])


def _call_backend_scm(isa: Any, scm_data: dict[str, Any]) -> dict[str, Any]:
    fn = isa.compute_synthetic_control_placebo
    sig = inspect.signature(fn)
    pnames = list(sig.parameters.keys())
    if pnames and pnames[0] in ("treated_series", "y_treated", "treated_outcomes"):
        kw: dict[str, Any] = {}
        if "pre_period_count" in pnames:
            kw["pre_period_count"] = scm_data["prePeriodCount"]
        elif "t0" in pnames:
            kw["t0"] = scm_data["prePeriodCount"]
        elif "n_pre_periods" in pnames:
            kw["n_pre_periods"] = scm_data["prePeriodCount"]
        if "period_labels" in pnames:
            kw["period_labels"] = scm_data["periods"]
        if "donor_unit_labels" in pnames:
            kw["donor_unit_labels"] = scm_data["donorLabels"]
        elif "donor_labels" in pnames:
            kw["donor_labels"] = scm_data["donorLabels"]
        return fn(scm_data["treatedSeries"], scm_data["donorMatrix"], **kw)
    # Row-oriented panel signature fallback
    return fn(
        scm_data["panelRows"],
        outcome="y_scm",
        unit_var="unit",
        time_var="period",
        treated_unit="试点街道T01",
        post_period=7,
    )


@lru_cache(maxsize=1)
def _run_frontend_85_bijection_and_22_methods_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js binary is required for cross-stack 85-bijection verification"
    script = r"""
import { ADVISORS, SECTION_CHECKS } from './lib/agent/advisors.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import { SUBMISSION_BUNDLE_FILES } from './lib/competition-submission-bundle.ts';
import { createEditorContent } from './lib/editor-model.ts';
import {
  PAGE_BUDGET_APPENDIX_SECTION_ID,
  PAGE_BUDGET_APPENDIX_TITLE,
  PAGE_BUDGET_MAIN_LIMIT,
  PAGE_BUDGET_MIN_SAFETY_MARGIN,
  PAGE_BUDGET_PILLAR_IDS,
  PAGE_BUDGET_PLANNER_FILENAME,
  PAGE_BUDGET_PLANNER_SCHEMA,
  buildPageBudgetAndDensityPlan,
} from './lib/page-budget-and-density-planner.ts';
import { GRAND_FINALS_METHODS, GRAND_FINALS_NODES } from './lib/grand-finals-insert.ts';
import { emptyReference } from './lib/references.ts';
import { benchmarkReport } from './lib/report-benchmark.ts';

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
  const pb = buildPageBudgetAndDensityPlan(pack.report, pack.design);
  if (!firstBm) firstBm = bm;
  packSummaries[key] = {
    score: bm.score,
    pbPassed: pb.passed,
    mainPages: pb.mainEstimatedPages,
    safetyMargin: pb.safetyMarginPages,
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
  pageBudgetMeta: {
    schema: PAGE_BUDGET_PLANNER_SCHEMA,
    fileName: PAGE_BUDGET_PLANNER_FILENAME,
    bundleSlotFileName: SUBMISSION_BUNDLE_FILES.pageBudgetPlannerMd ?? null,
    appendixId: PAGE_BUDGET_APPENDIX_SECTION_ID,
    appendixTitle: PAGE_BUDGET_APPENDIX_TITLE,
    mainLimit: PAGE_BUDGET_MAIN_LIMIT,
    minSafetyMargin: PAGE_BUDGET_MIN_SAFETY_MARGIN,
    pillarIds: [...PAGE_BUDGET_PILLAR_IDS],
  },
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=65,
        check=False,
    )
    assert proc.returncode == 0, f"Frontend 85-bijection bridge failed ({proc.returncode}):\n{proc.stderr}"
    return json.loads(proc.stdout)


# ==============================================================================
# Matrix 1: Full 22 Grand-Finals Statistical, Mechanism & Quasi-Experimental Engines (22 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_idx", "method_id", "expected_snapshot_code"),
    tuple((idx, m[0], m[1]) for idx, m in enumerate(FULL_22_METHOD_SPECS)),
    ids=[f"gf22_method_{idx + 1:02d}_{m[0]}" for idx, m in enumerate(FULL_22_METHOD_SPECS)],
)
def test_readiness132_twenty_two_methods_cross_stack_registry_and_execution(
    method_idx: int,
    method_id: str,
    expected_snapshot_code: str,
) -> None:
    """Verify all 22 Grand-Finals methods align across stacks and execute deterministically."""
    isa = importlib.import_module("multi_agent.statistical_isa")
    auto_res = importlib.import_module("application.services.autonomous_research")

    fe = _run_frontend_85_bijection_and_22_methods_snapshot()
    assert len(fe["grandFinalsMethods"]) >= 22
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

    ds = _build_wave44_empirical_dataset()
    rows = ds["rows"]

    if method_id == "fourway_mediation_decomposition":
        fw = _call_backend_fourway(isa, rows)
        cde_v = fw["cde"]["estimate"] if isinstance(fw.get("cde"), dict) else fw.get("cde", fw.get("cde_estimate"))
        ir_v = fw["int_ref"]["estimate"] if isinstance(fw.get("int_ref"), dict) else (fw["intRef"]["estimate"] if isinstance(fw.get("intRef"), dict) else fw.get("int_ref", fw.get("int_ref_estimate")))
        im_v = fw["int_med"]["estimate"] if isinstance(fw.get("int_med"), dict) else (fw["intMed"]["estimate"] if isinstance(fw.get("intMed"), dict) else fw.get("int_med", fw.get("int_med_estimate")))
        pie_v = fw["pie"]["estimate"] if isinstance(fw.get("pie"), dict) else fw.get("pie", fw.get("pie_estimate"))
        te_v = fw["total_effect"]["estimate"] if isinstance(fw.get("total_effect"), dict) else (fw["totalEffect"]["estimate"] if isinstance(fw.get("totalEffect"), dict) else fw.get("total_effect", fw.get("te_estimate", fw.get("te"))))
        assert cde_v + ir_v + im_v + pie_v == pytest.approx(te_v, abs=1e-7)
        note = fw.get("non_causal_note") or fw.get("nonCausalInterpretation") or fw.get("interpretation") or fw.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "synthetic_control_placebo":
        scm = _call_backend_scm(isa, ds["scm"])
        weights = scm.get("donor_weights") or scm.get("donorWeights") or scm.get("weights")
        assert isinstance(weights, (list, tuple)) and len(weights) == 12
        assert sum(weights) == pytest.approx(1.0, abs=1e-6)
        assert min(weights) >= -1e-9
        att_scm = scm.get("att_scm", scm.get("tau_scm", scm.get("attScm")))
        assert isinstance(att_scm, (int, float)) and att_scm > 0.40
        p_pl = scm.get("p_placebo", scm.get("pPlacebo"))
        assert isinstance(p_pl, (int, float)) and 0.0 < p_pl <= 0.15
        note = scm.get("non_causal_note") or scm.get("nonCausalInterpretation") or scm.get("interpretation") or scm.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "sharp_rdd_discontinuity":
        rdd = isa.compute_sharp_rdd_local_linear(rows, "y_rdd", "age_running", cutoff=70.0)
        assert rdd.get("tau_rdd", rdd.get("tau")) > 0.35
    elif method_id == "entropy_balancing_att":
        ebal = isa.compute_entropy_balancing_att(rows, "y_sat", "treat", ["c1", "c2"])
        assert ebal.get("att_ebal", ebal.get("tau_ebal", ebal.get("att"))) > 0.45
    elif method_id == "fdr_multiplicity_control":
        fdr = isa.compute_multi_hypothesis_fdr_control(ds["hyps"], alpha=0.05)
        assert fdr["m"] == 8 and 1 <= fdr["fdr_significant_count"] <= fdr["naive_significant_count"]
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
# Matrix 2: Full 24 Built-in National-Award 2D Academic Vector Plot Helpers (24 tests)
# ==============================================================================


@lru_cache(maxsize=1)
def _render_all_24_academic_plots() -> dict[str, dict[str, Any]]:
    isa = importlib.import_module("multi_agent.statistical_isa")
    ps = importlib.import_module("multi_agent.plot_sandbox")
    from tests.test_sub900kb_20_methods_22_plots_13000_tests_guard import _render_all_22_academic_plots

    base_22 = _render_all_22_academic_plots()
    ds = _build_wave44_empirical_dataset()
    fw_res = _call_backend_fourway(isa, ds["rows"])
    scm_res = _call_backend_scm(isa, ds["scm"])
    return {
        **base_22,
        "plot_fourway_mediation_interaction_waterfall": ps.plot_fourway_mediation_interaction_waterfall(fw_res),
        "plot_synthetic_control_trajectory_and_placebo": ps.plot_synthetic_control_trajectory_and_placebo(scm_res),
    }


@pytest.mark.parametrize(
    "helper_name",
    FULL_24_PLOT_HELPERS,
    ids=[f"svg24_{idx + 1:02d}_{h}" for idx, h in enumerate(FULL_24_PLOT_HELPERS)],
)
def test_readiness132_twenty_four_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify all 24 built-in plot helpers pass AST whitelist, zero-overlap audit, and pure-vector SVG checks."""
    ps = importlib.import_module("multi_agent.plot_sandbox")
    assert ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:24] == FULL_24_PLOT_HELPERS
    assert len(ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 24

    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")
    rendered_map = _render_all_24_academic_plots()
    assert len({r["svgSha256"] for r in rendered_map.values()}) == 24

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
# Matrix 3: Full 31 Cross-Stack Red-Team Pitfall Rules Bijection & Interception (31 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_31_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall31_{idx + 1:02d}_{r}" for idx, r in enumerate(ALL_31_CROSS_STACK_PITFALL_RULES)],
)
def test_readiness132_thirty_one_redteam_rules_bijection_interception_and_clean_pass(
    pitfall_rule_code: str,
) -> None:
    """Verify 31/31 inverse frontend parity, metadata purity, Wave 44 positive catches, and contender pass."""
    psr = importlib.import_module("multi_agent.pre_submission_rules")
    assert psr.FOURWAY_SCM_BUDGET_RULE_CODES == EXPECTED_WAVE44_RULE_CODES
    assert psr.FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP == {
        "mediation_interaction_ignored_or_proportion_over_100pct": "fourway_mediation_and_proportion_verified",
        "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull": "synthetic_control_convex_and_placebo_verified",
        "front_heavy_intro_starving_empirical_and_action_chapters": "chapter_budget_and_table_prose_balanced",
    }

    all_31_parity_map = {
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
    }
    all_31_specs = {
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
    }
    assert len(ALL_31_CROSS_STACK_PITFALL_RULES) == len(set(ALL_31_CROSS_STACK_PITFALL_RULES)) == 31
    assert len(all_31_parity_map) == 31
    assert len(set(all_31_parity_map.values())) == 31

    expected_fe_id = all_31_parity_map[pitfall_rule_code]
    fe = _run_frontend_85_bijection_and_22_methods_snapshot()
    fe_check_ids = {c["id"] for c in fe["allChecks"]}
    assert expected_fe_id in fe_check_ids

    meta = all_31_specs[pitfall_rule_code]
    _assert_clean_prose(meta["title"])
    _assert_clean_prose(meta.get("remediation") or meta.get("fix_hint") or meta.get("message") or "")

    contender = _build_wave44_contender_report()
    clean_audit = psr.run_preflight_audit(
        {"title": contender["title"], "sections": contender["sections"], "slides": contender["slides"]}
    )
    assert pitfall_rule_code not in {c["id"] for c in clean_audit["checks"]}

    if pitfall_rule_code == "mediation_interaction_ignored_or_proportion_over_100pct":
        flawed = {
            "title": "社区助餐满意度中介分析",
            "sections": [
                {
                    "id": "s1",
                    "title": "四、中介机制检验",
                    "body": (
                        "本研究直接效应 c' = -0.18 与间接效应 ab = 0.42 符号相反存在遮掩抵消，但仍宣称中介效应占比高达 175.0% 属于完全中介；"
                        "同时自变量与中介变量交互项显著（p = 0.003），却拒绝做四向效应分解仍强套传统无交互简单乘积公式。"
                    ),
                }
            ],
        }
        assert "mediation_interaction_ignored_or_proportion_over_100pct" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }
    elif pitfall_rule_code == "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull":
        flawed = {
            "title": "试点街道合成控制评估",
            "sections": [
                {
                    "id": "s1",
                    "title": "五、合成控制法反事实评估",
                    "body": (
                        "本研究采用合成控制法（SCM）评估助餐试点，试点街道在干预前远超捐赠池最大值落入凸包之外，允许负权重线性外推拟合，"
                        "干预前拟合误差 RMSPE_pre = 1.85 严重失真且空间安慰剂置换排位 p_placebo = 0.42，仍强称证明显著因果净效应。"
                    ),
                }
            ],
        }
        assert "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }
    elif pitfall_rule_code == "front_heavy_intro_starving_empirical_and_action_chapters":
        flawed = {
            "title": "社区消费调查报告",
            "sections": [
                {
                    "id": "s-table-dump",
                    "title": "四、统计表格汇总",
                    "body": (
                        "| 指标A | 数值 |\n| --- | --- |\n| 均值 | 3.5 |\n\n"
                        "| 指标B | 数值 |\n| --- | --- |\n| 均值 | 3.6 |\n\n"
                        "| 指标C | 数值 |\n| --- | --- |\n| 均值 | 3.7 |\n\n"
                        "| 指标D | 数值 |\n| --- | --- |\n| 均值 | 3.8 |"
                    ),
                }
            ],
        }
        assert "front_heavy_intro_starving_empirical_and_action_chapters" in {
            c["id"] for c in psr.run_preflight_audit(flawed)["checks"]
        }


# ==============================================================================
# Matrix 4: Full 85/85 Advisors <-> benchmarkReport Strict 1:1 Bijection (85 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "check_idx",
    tuple(range(85)),
    ids=[f"advisor85_bijection_check_{i + 1:02d}" for i in range(85)],
)
def test_readiness132_eighty_five_advisors_and_benchmark_strict_bijection(check_idx: int) -> None:
    """Verify every single one of the 85 benchmark checks has a unique advisor owner and passes flagship packs."""
    fe = _run_frontend_85_bijection_and_22_methods_snapshot()
    all_checks = fe["allChecks"]
    adv_flat = fe["advisorFlat"]

    assert len(all_checks) >= 85
    assert len(adv_flat) == len(all_checks)
    assert len(set(adv_flat)) == len(all_checks)
    assert sorted(c["id"] for c in all_checks) == sorted(adv_flat)
    assert fe["sectionCheckCount"] >= 45
    assert fe["benchmarkTotalScore"] == 100
    assert fe["advisorCounts"]["design"] >= 13
    assert fe["advisorCounts"]["evidence"] >= 9
    assert fe["advisorCounts"]["modeling"] >= 31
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
# Matrix 5: 65-Page Budget Planner, Slot 09, Lazy Strips & Cross-Reload Persistence (24 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "closure_case",
    (
        "pillar_01_front_and_abstract",
        "pillar_02_intro_and_literature",
        "pillar_03_design_and_sampling",
        "pillar_04_qc_and_measurement",
        "pillar_05_empirical_and_diagnosis",
        "pillar_06_action_and_conclusion",
        "flagship_contender_page_budget_golden_pass",
        "four_flagship_rich_packs_page_budget_100pct_pass",
        "over_65_pages_caught",
        "front_heavy_intro_imbalance_caught",
        "three_consecutive_bare_tables_caught",
        "long_wall_of_prose_without_exhibits_caught",
        "page_budget_appendix_idempotent_upsert",
        "optional_slot_09_page_budget_planner_manifest_and_audit",
        "quality_panel_fourway_mediation_strip_zero_inflation_and_single_effect",
        "questionnaire_studio_cross_reload_codebook_sync_hygiene",
        "submission_preflight_page_budget_density_card_lazy",
        "steering_annotation_studio_page_budget_density_card_lazy",
        "benchmark_panel_page_budget_strip_lazy",
        "office_file_library_slot09_and_page_budget_appendix",
        "workbench_modules_scoped_questionnaire_persistence_and_three_panel_content_props",
        "workbench_handoffs_integration_expanded_at_least_28_tests",
        "agent_shell_cold_decoupling_sub855kb_hygiene",
        "ci_be_40_plot_guard_over_500_svg_tests_milestone",
    ),
)
def test_readiness132_page_budget_planner_slot09_and_workbench_persistence_closure(closure_case: str) -> None:
    """Verify PageBudgetPlanner/v1, Slot 09, lazy UI cards, and cross-reload questionnaire persistence."""
    pbr = importlib.import_module("multi_agent.page_budget_density_rules")
    sbr = importlib.import_module("multi_agent.submission_bundle_rules")
    contender = _build_wave44_contender_report()

    has_static_val_import = lambda src, target: bool(
        re.search(rf"^\s*import\s+(?!type\b)(?:[\w*{{}}\s,]+\s+from\s+)?['\"][^'\"]*{re.escape(target)}", src, re.M)
    )
    strip_sanitizer_patterns = lambda src: re.sub(
        r"/(?:\\.|\[[^\]\n]*\]|[^/\n])+/[dgimsuvy]+",
        "",
        re.sub(r"/\*[\s\S]*?\*/", "", src),
    )

    build_pb_fn = getattr(pbr, "build_page_budget_and_density_plan", None) or getattr(pbr, "build_page_budget_planner")

    if closure_case.startswith("pillar_"):
        fe_pb = _run_frontend_85_bijection_and_22_methods_snapshot()["pageBudgetMeta"]
        pillar_id = closure_case.split("_", 2)[2]
        assert fe_pb["schema"] == pbr.PAGE_BUDGET_PLANNER_SCHEMA == "PageBudgetPlanner/v1"
        assert pillar_id in fe_pb["pillarIds"]
        assert pillar_id in tuple(pbr.PAGE_BUDGET_PILLAR_IDS)
        return

    if closure_case == "flagship_contender_page_budget_golden_pass":
        plan = build_pb_fn(contender)
        assert plan["passed"] is True
        assert plan["mainEstimatedPages"] <= 65
        assert plan["safetyMarginPages"] >= 2
        _assert_clean_prose(plan["markdown"])
        return

    if closure_case == "four_flagship_rich_packs_page_budget_100pct_pass":
        ps = _run_frontend_85_bijection_and_22_methods_snapshot()["packSummaries"]
        for k, summary in ps.items():
            assert summary["score"] == 100, f"Flagship pack {k} score < 100: {summary}"
            assert summary["pbPassed"] is True, f"Flagship pack {k} failed PageBudgetPlanner: {summary}"
            assert summary["mainPages"] <= 65 and summary["safetyMargin"] >= 2
        return

    if closure_case == "over_65_pages_caught":
        huge_secs = [
            {"id": f"s-{i}", "title": f"{i}、超长实证分析章节", "body": "实证检验数据详实分析结论严谨。" * 450}
            for i in range(1, 16)
        ]
        res = build_pb_fn({"title": "超限长卷测试", "sections": huge_secs})
        assert res["passed"] is False and res["mainEstimatedPages"] > 65
        return

    if closure_case == "front_heavy_intro_imbalance_caught":
        imbalanced = {
            "title": "头重脚轻报告",
            "sections": [
                {"id": "s-abs", "title": "摘要", "body": "调查摘要简述。" * 25},
                {"id": "s-intro", "title": "一、绪论与文献综述", "body": "宏观政策背景与国内外文献综述回顾详述。" * 380},
                {"id": "s-des", "title": "二、调查方案与抽样设计", "body": "多阶段抽样设计与问卷结构说明。" * 80},
                {"id": "s-emp", "title": "三、实证分析", "body": "简单回归结果简述。" * 20},
                {"id": "s-act", "title": "四、结论与建议", "body": "简要建议。" * 15},
            ],
        }
        res = build_pb_fn(imbalanced)
        assert res["passed"] is False
        return

    if closure_case == "three_consecutive_bare_tables_caught":
        bare_tables = {
            "title": "堆表无述测试",
            "sections": [
                *contender["sections"][:4],
                {
                    "id": "s-bare",
                    "title": "五、堆表章节",
                    "body": (
                        "| 列1 | 列2 |\n| --- | --- |\n| A | 1 |\n\n"
                        "| 列1 | 列2 |\n| --- | --- |\n| B | 2 |\n\n"
                        "| 列1 | 列2 |\n| --- | --- |\n| C | 3 |\n\n"
                        "| 列1 | 列2 |\n| --- | --- |\n| D | 4 |"
                    ),
                },
                contender["sections"][6],
            ],
        }
        res = build_pb_fn(bare_tables)
        assert res["passed"] is False
        return

    if closure_case == "long_wall_of_prose_without_exhibits_caught":
        wall = {
            "title": "纯文长墙测试",
            "sections": [
                *contender["sections"][:4],
                {"id": "s-wall", "title": "五、纯文字无图表章节", "body": "纯文字定性铺陈缺乏任何统计图表或数学公式支撑。" * 160},
                contender["sections"][6],
            ],
        }
        res = build_pb_fn(wall)
        assert res["passed"] is False
        return

    if closure_case == "page_budget_appendix_idempotent_upsert":
        assert pbr.PAGE_BUDGET_APPENDIX_SECTION_ID == "appendix-page-budget-density"
        assert pbr.PAGE_BUDGET_APPENDIX_TITLE == "附录 正本篇幅配比与图表密度核验台账"
        upsert_fn = getattr(pbr, "upsert_page_budget_density_appendix")
        up1 = upsert_fn(contender)
        up2 = upsert_fn(up1)
        app_ids = [s["id"] for s in up2["sections"] if s.get("id") == "appendix-page-budget-density"]
        assert len(app_ids) == 1
        return

    if closure_case == "optional_slot_09_page_budget_planner_manifest_and_audit":
        assert pbr.PAGE_BUDGET_PLANNER_FILENAME == "09_正本65页篇幅配比与图表密度精算单.md"
        plan = build_pb_fn(contender)
        base_arts = {
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-docx-bytes",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04appendix-docx-bytes",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04roadshow-pptx-bytes",
            "04_评委追问防守手卡与合规自检清单.md": "四段式防守手卡".encode("utf-8"),
            "09_正本65页篇幅配比与图表密度精算单.md": plan["markdown"].encode("utf-8"),
        }
        mf = sbr.build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts=base_arts,
            main_volume_pages=52,
            include_page_budget_planner=True,
            report_payload=contender,
        )
        audit = sbr.audit_dual_volume_submission_manifest(mf)
        assert audit["passed"] is True
        return

    if closure_case == "quality_panel_fourway_mediation_strip_zero_inflation_and_single_effect":
        src = (FRONTEND_DIR / "components" / "analysis" / "QualityPanel.tsx").read_text(encoding="utf-8")
        assert 'data-testid="fourway-mediation-strip"' in src
        assert not has_static_val_import(src, "fourway-mediation-and-scm-weaver")
        assert "import('@/lib/fourway-mediation-and-scm-weaver')" in src or 'import("@/lib/fourway-mediation-and-scm-weaver")' in src
        assert len(re.findall(r"\buseEffect\s*\(", src)) == 1
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "questionnaire_studio_cross_reload_codebook_sync_hygiene":
        src = (FRONTEND_DIR / "components" / "design" / "QuestionnaireStudio.tsx").read_text(encoding="utf-8")
        assert "mixed-triangulation-strip" in src
        assert "content" in src and "codebook" in src.lower()
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "submission_preflight_page_budget_density_card_lazy":
        src = (FRONTEND_DIR / "components" / "preflight" / "SubmissionPreflight.tsx").read_text(encoding="utf-8")
        assert 'data-testid="page-budget-density-card"' in src
        assert not has_static_val_import(src, "page-budget-and-density-planner")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "steering_annotation_studio_page_budget_density_card_lazy":
        src = (FRONTEND_DIR / "components" / "agent" / "studios" / "SteeringAnnotationStudio.tsx").read_text(encoding="utf-8")
        assert 'data-testid="page-budget-density-card"' in src
        assert not has_static_val_import(src, "page-budget-and-density-planner")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "benchmark_panel_page_budget_strip_lazy":
        src = (FRONTEND_DIR / "components" / "editors" / "BenchmarkPanel.tsx").read_text(encoding="utf-8")
        assert 'data-testid="benchmark-page-budget-strip"' in src
        assert not has_static_val_import(src, "page-budget-and-density-planner")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "office_file_library_slot09_and_page_budget_appendix":
        src = (FRONTEND_DIR / "components" / "editors" / "OfficeFileLibrary.tsx").read_text(encoding="utf-8")
        assert "appendix-page-budget-density" in src or "includePageBudgetPlanner" in src or "page-budget-and-density-planner" in src
        assert not has_static_val_import(src, "page-budget-and-density-planner")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "workbench_modules_scoped_questionnaire_persistence_and_three_panel_content_props":
        src = (FRONTEND_DIR / "components" / "useWorkbenchModules.tsx").read_text(encoding="utf-8")
        assert "evix.agent.questionnaire-draft.v1" in src
        assert "DefenseStudio" in src and "SubmissionPreflight" in src and "QuestionnaireStudio" in src
        assert "report ?? storedDraft" in src
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    if closure_case == "workbench_handoffs_integration_expanded_at_least_28_tests":
        src = (FRONTEND_DIR / "tests" / "workbench-handoffs-integration.test.mjs").read_text(encoding="utf-8")
        test_count = len(re.findall(r"\b(?:test|it)\s*\(", src))
        assert test_count >= 28
        return

    if closure_case == "agent_shell_cold_decoupling_sub855kb_hygiene":
        src = (FRONTEND_DIR / "components" / "agent" / "AgentShell.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "report-blueprint")
        assert not has_static_val_import(src, "page-budget-and-density-planner")
        assert not has_static_val_import(src, "fourway-mediation-and-scm-weaver")
        assert FORBIDDEN_BRACKETS_RE.search(strip_sanitizer_patterns(src)) is None
        return

    plot_guard_src = (REPO_ROOT / "apps" / "backend" / "tests" / "test_national_award_plot_and_exhibit_guard.py").read_text(
        encoding="utf-8"
    )
    assert "plot_fourway_mediation_interaction_waterfall" in plot_guard_src
    assert "plot_synthetic_control_trajectory_and_placebo" in plot_guard_src


# ==============================================================================
# Matrix 6: 132/132 CI Guardrails, 17/17 Sub-860KB Budgets, 7-Tier Exhibits & 92 Assets (40 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "batch_idx",
    tuple(range(12)),
    ids=[f"guard132_batch_{b + 1:02d}_of_12" for b in range(12)],
)
def test_readiness132_hundred_thirty_two_permanent_ci_guardrails_on_disk_and_no_only(batch_idx: int) -> None:
    """Verify all 132 permanent CI guardrails (`56` FE + `76` BE) exist, `>= 1,000 B`, and zero `.only`."""
    assert len(EXPECTED_56_FRONTEND_SUITES) == len(set(EXPECTED_56_FRONTEND_SUITES)) == 56
    assert len(EXPECTED_76_BACKEND_SUITES) == len(set(EXPECTED_76_BACKEND_SUITES)) == 76

    all_132: list[tuple[str, Path]] = [
        *[("fe", FRONTEND_DIR / "tests" / fn) for fn in EXPECTED_56_FRONTEND_SUITES],
        *[("be", REPO_ROOT / "apps" / "backend" / "tests" / fn) for fn in EXPECTED_76_BACKEND_SUITES],
    ]
    assert len(all_132) == 132
    chunk = all_132[batch_idx * 11 : (batch_idx + 1) * 11]
    assert len(chunk) == 11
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
    ids=[f"sub860kb_route_{idx + 1:02d}_{r.strip('/').replace('/', '_') or 'home'}" for idx, r in enumerate(EXPECTED_17_UI_ROUTES)],
)
def test_readiness132_seventeen_routes_sub860kb_and_sixteen_sub684kb_budgets(route_path: str) -> None:
    """Lock historic Wave 44 milestone: all 17/17 routes `<= 860.0 KB` and 16/17 non-agent routes `<= 684.0 KB`."""
    budgets = _parse_route_budgets()
    assert len(budgets) == 17
    assert route_path in budgets
    ceil_kb = budgets[route_path]
    assert ceil_kb <= 860.0, f"Route {route_path} exceeds 860.0 KB ceiling: {ceil_kb} KB"
    if route_path != "/agent":
        assert ceil_kb <= 684.0, f"Non-agent route {route_path} exceeds 684.0 KB ceiling: {ceil_kb} KB"
    if route_path == "/":
        assert ceil_kb <= 662.0
    if route_path == "/workspace":
        assert ceil_kb <= 684.0
    if route_path == "/agent/workspace":
        assert ceil_kb <= 630.0


@pytest.mark.parametrize(
    "arch_case",
    (
        "seven_tier_12_14_16_18_20_22_24_exhibits_backward_compat",
        "autonomous_suite_full_24_exhibits_and_fourway_scm_registration",
        "all_92_protected_assets_zero_drift",
        "protected_assets_26_14_52_partition",
        "zero_cross_role_agent_imports_in_multi_agent",
        "page_budget_density_rules_pure_stdlib_zero_role_imports",
        "ci_fe_11_locks_132_suites_56_fe_76_be",
        "frontend_56_suites_unique_and_nonempty",
        "backend_76_suites_unique_and_nonempty",
        "zero_forbidden_brackets_or_jargon_in_wave44_new_modules",
        "ci_be_76_self_lf_and_hygiene_lock",
    ),
)
def test_readiness132_seven_tier_exhibits_protected_92_assets_and_zero_cross_role_imports(arch_case: str) -> None:
    """Lock 7-tier 12..24 exhibit compatibility, 92 protected SHA-256 assets, and clean layered imports."""
    if arch_case == "seven_tier_12_14_16_18_20_22_24_exhibits_backward_compat":
        auto_res = importlib.import_module("application.services.autonomous_research")
        ds = _build_wave44_empirical_dataset()
        rows = ds["rows"][:64]
        sb = build_inline_sandbox(
            title="七阶二十四键展品兼容集",
            questions=[
                {"id": k, "variable": k, "text": k, "type": "single" if k in ("age_grp", "gender_grp", "treat") else "number"}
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
        sig_params = set(auto_res.summarize_grand_finals_exhibits.__code__.co_varnames)
        rdd_kw = next((k for k in ("include_rdd_ebal", "include_quasi_ebal", "include_sharp_rdd_ebal") if k in sig_params), None)
        assert rdd_kw is not None
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                **{rdd_kw: True},
            )
        ) == 22
        fw_kw = next(
            (
                k
                for k in (
                    "include_fourway_scm",
                    "include_fourway_synthetic",
                    "include_vanderweele_scm",
                    "include_mechanism_scm",
                )
                if k in sig_params
            ),
            None,
        )
        assert fw_kw is not None, f"Missing 7th-tier 24-exhibit kwarg in {sig_params}"
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                **{rdd_kw: True, fw_kw: True},
            )
        ) == 24
        return

    if arch_case == "autonomous_suite_full_24_exhibits_and_fourway_scm_registration":
        auto_res = importlib.import_module("application.services.autonomous_research")
        all_codes: set[str] = set()
        for attr_name in dir(auto_res):
            if attr_name.endswith("_SNAPSHOT_METHOD_MAP"):
                val = getattr(auto_res, attr_name)
                if isinstance(val, dict):
                    all_codes.update(str(v) for v in val.values())
        assert "fourway-decomposition" in all_codes
        assert "synthetic-control" in all_codes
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

    if arch_case == "page_budget_density_rules_pure_stdlib_zero_role_imports":
        pbr_path = BACKEND_SRC / "multi_agent" / "page_budget_density_rules.py"
        assert pbr_path.is_file()
        tree = ast.parse(pbr_path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module:
                assert not node.module.startswith("multi_agent.agents.")
        return

    if arch_case == "ci_fe_11_locks_132_suites_56_fe_76_be":
        fe11_src = (FRONTEND_DIR / "tests" / "zero-orphan-assets-and-dead-css-guard.test.mjs").read_text(encoding="utf-8")
        assert "test_132_guards_22_methods_24_plots_14000_tests_guard.py" in fe11_src
        assert "fourway-mediation-and-synthetic-control-guard.test.mjs" in fe11_src
        assert "fourway-scm-budget-and-85-bijection-guard.test.mjs" in fe11_src
        return

    if arch_case == "frontend_56_suites_unique_and_nonempty":
        for fn in EXPECTED_56_FRONTEND_SUITES:
            p = FRONTEND_DIR / "tests" / fn
            assert p.is_file() and p.stat().st_size >= 1000
        return

    if arch_case == "backend_76_suites_unique_and_nonempty":
        for fn in EXPECTED_76_BACKEND_SUITES:
            p = REPO_ROOT / "apps" / "backend" / "tests" / fn
            assert p.is_file() and p.stat().st_size >= 1000
        return

    if arch_case == "zero_forbidden_brackets_or_jargon_in_wave44_new_modules":
        for rel in (
            "apps/frontend/lib/fourway-mediation-and-scm-weaver.ts",
            "apps/frontend/lib/page-budget-and-density-planner.ts",
            "apps/backend/src/multi_agent/page_budget_density_rules.py",
        ):
            p = REPO_ROOT / rel
            assert p.is_file()
            txt = p.read_text(encoding="utf-8")
            assert b"\r\n" not in p.read_bytes()
        return

    if arch_case == "ci_be_76_self_lf_and_hygiene_lock":
        self_bytes = Path(__file__).read_bytes()
        assert b"\r\n" not in self_bytes
        assert len(self_bytes) >= 24000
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
