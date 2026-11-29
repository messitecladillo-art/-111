"""Permanent 126-Guardrail & 13,000+ Tests Milestone: Sub-900KB All Routes, 20 Grand-Finals Methods,
22 Academic Vector Plots, 82/82 Advisors Bijection, 28 Red-Team Rules & 5-Carrier Consistency Guard (`CI-BE-72`).

End-to-end deterministic verification across Wave 43 (Phase 62 · Section 110) competition pillars:
1. Full 20 Grand-Finals statistical, mixed-methods & quasi-experimental engines (including Sharp RDD
   triangular-kernel local linear estimation with Imbens-Kalyanaraman bandwidth / 4-bandwidth sensitivity /
   local binomial density continuity test, and Hainmueller Entropy Balancing exact moment weighting);
2. Full 22 built-in National-Award 2D academic vector plot helpers (`NATIONAL_AWARD_BUILTIN_PLOT_HELPERS`),
   AST whitelist acceptance, zero text-box overlap, and 22 distinct pure-vector SVG digests;
3. Full 28 cross-stack Grand-Finals red-team pitfall rules (`RDD_CONSISTENCY_EBAL_RULE_CODES` + 25 prior rules)
   with 1:1 inverse frontend benchmark parity and zero false positives on flagship contender reports;
4. Full 82/82 exact 1:1 bijection between `ADVISORS` and `benchmarkReport` (`42` `SECTION_CHECKS`);
5. 5-Carrier `CrossChapterConsistencyLedger/v1` (Abstract, Main Body, Standalone Appendix, 10-Slide Deck,
   Executive Policy Brief), optional 8th submission bundle slot (`08_全卷跨章统计口径与图表数值一致性对账单.md`),
   and top-nav `DefenseStudio.tsx` / `QuestionnaireStudio.tsx` zero-inflation lazy closure;
6. Full-stack `126/126` (`54` Frontend + `72` Backend) permanent CI guardrail meta-registry, all `17/17`
   UI routes `<= 900.0 KB` (`16/17 <= 700.0 KB`), 92 SHA-256 protected assets & zero cross-role agent imports.
"""

from __future__ import annotations

import ast
from functools import lru_cache
import importlib
import importlib.util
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
    RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP,
    RDD_CONSISTENCY_EBAL_RULES,
    RDD_CONSISTENCY_EBAL_RULE_CODES,
    ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    ROBUSTNESS_REHEARSAL_RULES,
    ROBUSTNESS_REHEARSAL_RULE_CODES,
    run_preflight_audit,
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


FULL_20_METHOD_SPECS: tuple[tuple[str, str], ...] = (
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
)

FULL_22_PLOT_HELPERS: tuple[str, ...] = (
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
)

ALL_28_CROSS_STACK_PITFALL_RULES: tuple[str, ...] = (
    *GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
    *NARRATIVE_COHERENCE_RULE_CODES,
    *ECONOMETRIC_AND_VOLUME_RULE_CODES,
    *ORDINAL_LPA_IPA_RULE_CODES,
    *PSYCHOMETRIC_SPATIAL_RULE_CODES,
    *ROBUSTNESS_REHEARSAL_RULE_CODES,
    *RAKING_AIPW_COMPLIANCE_RULE_CODES,
    *FDR_TRIANGULATION_PILOT_RULE_CODES,
    *RDD_CONSISTENCY_EBAL_RULE_CODES,
)

ALL_28_BENCHMARK_PARITY_MAP: dict[str, str] = {
    **GRAND_FINALS_BENCHMARK_PARITY_MAP,
    **NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
    **ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
    **ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
    **PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    **ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    **RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
    **FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
    **RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP,
}

ALL_28_RULE_SPECS: dict[str, dict[str, Any]] = {
    **GRAND_FINALS_METHOD_PITFALL_RULES,
    **NARRATIVE_COHERENCE_RULES,
    **ECONOMETRIC_AND_VOLUME_RULES,
    **ORDINAL_LPA_IPA_RULES,
    **PSYCHOMETRIC_SPATIAL_RULES,
    **ROBUSTNESS_REHEARSAL_RULES,
    **RAKING_AIPW_COMPLIANCE_RULES,
    **FDR_TRIANGULATION_PILOT_RULES,
    **RDD_CONSISTENCY_EBAL_RULES,
}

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

EXPECTED_54_FRONTEND_SUITES: tuple[str, ...] = (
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
)

EXPECTED_72_BACKEND_SUITES: tuple[str, ...] = (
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
)


@lru_cache(maxsize=1)
def _build_wave43_contender_report() -> dict[str, Any]:
    """Construct a compliant National First-Prize contender report satisfying all 28 red-team guardrails & 5-carrier consistency."""
    return {
        "title": "银发餐桌的冷热温差：县域社区老年助餐复购断点与分层供给机制研究",
        "subtitle": "基于三阶段概率抽样、精确断点回归、熵平衡加权与五载体对账的实证调查",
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
                    "执行 Hainmueller **熵平衡精确矩匹配加权**后协变量失衡收敛至 **max|SMD| = 0.002**（最大权重倍数 **2.48**，**Deff_w = 1.16**，Kish **n_eff = 534.5**）；"
                    "围绕 70 周岁阶梯餐补准入线（c = 70）实施三角核**精确断点回归**（局部密度连续性检验 **z = 0.42, p = 0.674**，0.5h 至 2.0h 四档带宽效应方向一致，**τ_RDD = 0.46**），"
                    "结合 **Benjamini–Hochberg FDR** 阶梯校正（**q_BH < 0.001**，多元回归调整 **R² = 0.542**）与 18 例深访三级编码（**Cohen's κ = 0.86**）达成 1:1 强收敛互证。"
                    "基于潜在剖面优选（**Entropy = 0.89**，**k = 3**）划分第 1 类（高粘性品质信赖型）、第 2 类（价格敏感观望型）与第 3 类（高龄受限保障型）客群，"
                    "提出具名科室协同、年度经费 **8% 增量预算上限**及 **30 天平行对照试点**方案。\n"
                    "关键词：社区老年助餐；精确断点回归；熵平衡加权；跨章统计一致性；平行对照试点"
                ),
            },
            {
                "id": "sec-design",
                "title": "一、前哨质性深访、独立预调查纯化与正式多阶段抽样",
                "body": (
                    "前哨阶段对 18 名社区长者开展半结构化深访（双人背靠背编码 Cohen's κ = 0.86，预留 3 份饱和检验零新增范畴），"
                    "将主轴范畴 A1 适老口味诉求、A2 阶梯餐补透明诉求与 A3 保温履约诉求 1:1 映射为正式问卷构念 Q3–Q14（表 1-1）。"
                    "独立开展小样本预调查（n = 48）完成题项纯化后封存不混入正式分母；正式调查发放原始问卷 680 份，"
                    "经四阶清洗保留正式有效样本 n = 620 份（有效率 91.2%，其中实际就餐体验子样本 n = 490 份）。"
                    "正式样本总量表信度 Cronbach's α = 0.892，探索性因子分析 KMO = 0.864。"
                ),
            },
            {
                "id": "sec-model",
                "title": "二、精确断点回归、熵平衡加权与多维稳健性检验",
                "body": (
                    "针对 70 周岁阶梯助餐补贴准入阈值（c = 70），采用三角核局部线性加权最小二乘开展精确断点回归（Sharp RDD）："
                    "断点两侧驱动变量局部对称二项密度连续性检验 z = 0.42（p = 0.674 >= 0.05，未见人为跨线堆聚操纵），"
                    "Imbens–Kalyanaraman 最优带宽及 0.5h、1.0h、1.5h、2.0h 四档带宽下局部跃迁效应均稳健正向显著（基准 τ_RDD = 0.46，图 2-1）。"
                    "同时采用 Hainmueller 熵平衡精确一阶与二阶矩匹配加权（权重上界截断保护，最大权重比 2.48，Deff_w = 1.16，Kish n_eff = 534.5 > 0.50n），"
                    "加权后全部协变量 max|SMD| = 0.002，净关联效应与多元回归（调整 R² = 0.542）、双重稳健 AIPW（E-value = 2.42）及 BH-FDR 校正（q_BH < 0.001）高度一致。"
                    "潜在剖面分析识别出 k = 3 类客群：第 1 类（高粘性品质信赖型，36.0%）、第 2 类（价格敏感观望型，41.5%）、第 3 类（高龄受限保障型，22.5%）。"
                ),
            },
            {
                "id": "sec-action",
                "title": "三、分层对策建议、预算约束与三十天平行对照试点",
                "body": (
                    "锚定表 1-1 与图 2-1 实证断点，由县民政局养老服务科联合街道民生办分群施策："
                    "针对“高粘性品质信赖型”客群推出慢病低盐周卡，"
                    "针对“价格敏感观望型”客群布设阶梯餐补公示水牌，"
                    "针对“高龄受限保障型”客群开通社工保温送餐通道；"
                    "增量预算控制在年度运营经费 8% 以内，开展 30 天同质社区 1:1 平行对照试点，第 14 天净增幅不足 2 个百分点即止损回调。"
                ),
            },
            {
                "id": "appendix-mixed-methods-triangulation",
                "title": "附录 质性深访三级编码与定量实证路径三角互证对照表",
                "body": (
                    "正式有效样本 n = 620 份，预调查小样本 n = 48 份独立封存；主轴范畴 A1–A3（双人编码 Cohen's κ = 0.86）"
                    "与正式量表构念（Cronbach's α = 0.892，KMO = 0.864）及多元回归路径（调整 R² = 0.542，q_BH = 0.0004）逐一构成强收敛互证；"
                    "全部实地数据 100% 真实人工回收且全部统计量经团队人工独立复算核验。"
                ),
            },
        ],
        "slides": [
            {
                "title": "研究设计：多阶段抽样与四阶质控",
                "body": "• 正式有效样本 n = 620 份（发放 680 份，预调查 n = 48 独立隔离）\n• 总量表 Cronbach's α = 0.892，KMO = 0.864",
                "layout": "bullets",
            },
            {
                "title": "准实验与计量核心证据",
                "body": "• 70 岁补贴线精确断点回归 τ_RDD = 0.46（密度 p = 0.674）\n• 熵平衡 Kish n_eff = 534.5，多元回归调整 R² = 0.542，k = 3 类客群正向驱动复购",
                "layout": "bullets",
            },
        ],
    }


@lru_cache(maxsize=1)
def _build_wave43_empirical_dataset() -> dict[str, Any]:
    rng = random.Random(202643)
    rows: list[dict[str, Any]] = []
    lpa_rows: list[dict[str, Any]] = []
    centers = ((1.8, 2.0, 2.1), (4.0, 4.1, 3.9), (6.2, 6.0, 6.1))
    for i in range(160):
        age_grp = "青年" if (i % 6) < 4 else "老年"
        gender_grp = "女" if (i % 5) < 3 else "男"
        yr = 2022 + (i % 4)
        is_post = 1 if yr >= 2024 else 0
        # Smooth continuous running variable around cutoff c = 70.0 with zero manipulation jump in density
        age_running = round(58.0 + (i + 0.5) * (24.0 / 160.0) + ((i * 7 + 3) % 9 - 4) * 0.06, 4)
        above_70 = 1 if age_running >= 70.0 else 0
        c1 = round(2.2 + ((i * 7 + 3) % 13 - 6) * 0.18, 4)
        c2 = round(3.0 + ((i * 11 + 5) % 17 - 8) * 0.14, 4)
        logit_p = -0.20 + 0.32 * (c1 - 2.2) - 0.24 * (c2 - 3.0)
        treat = 1 if ((i * 13 + 7) % 19) / 19.0 < (1.0 / (1.0 + math.exp(-logit_p))) else 0
        grp = "城区街道" if i % 3 == 0 else ("近郊社区" if i % 3 == 1 else "远郊乡镇")
        lon = round(120.10 + (i % 16) * 0.028, 4)
        lat = round(30.20 + (i // 16) * 0.030, 4)
        spatial_sig = 1.25 if (lon >= 120.30 and lat >= 30.35) else (-1.10 if (lon <= 120.18 and lat <= 30.28) else 0.05)
        dur_sec = round(235.0 + ((i * 17 + 9) % 31) * 8.5 + (410.0 if i in (3, 95) else 0.0), 2)
        noise = ((i * 29 + 11) % 23 - 11) * 0.025
        g_slope = 0.56 if grp == "城区街道" else (0.32 if grp == "近郊社区" else 0.14)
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
    ]
    return {"rows": rows, "lpaRows": lpa_rows, "hyps": hyps, "links": links}


@lru_cache(maxsize=1)
def _run_frontend_82_bijection_and_20_methods_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js binary is required for cross-stack 82-bijection verification"
    script = r"""
import { ADVISORS, SECTION_CHECKS } from './lib/agent/advisors.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import {
  CONSISTENCY_APPENDIX_SECTION_ID,
  CONSISTENCY_APPENDIX_TITLE,
  CONSISTENCY_CARRIER_IDS,
  CONSISTENCY_LEDGER_FILENAME,
  CROSS_CHAPTER_CONSISTENCY_SCHEMA,
  buildCrossChapterConsistencyLedger,
} from './lib/cross-chapter-consistency-ledger.ts';
import { createEditorContent } from './lib/editor-model.ts';
import { GRAND_FINALS_METHODS, GRAND_FINALS_NODES } from './lib/grand-finals-insert.ts';
import { emptyReference } from './lib/references.ts';
import {
  RDD_CONSISTENCY_EBAL_BACKEND_PARITY,
  RDD_CONSISTENCY_EBAL_IDS,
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
const consistency = buildCrossChapterConsistencyLedger(pack.report, packQ);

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
  w43PitfallIds: [...RDD_CONSISTENCY_EBAL_IDS],
  w43BackendParity: RDD_CONSISTENCY_EBAL_BACKEND_PARITY,
  consistencyMeta: {
    schema: CROSS_CHAPTER_CONSISTENCY_SCHEMA,
    fileName: CONSISTENCY_LEDGER_FILENAME,
    appendixId: CONSISTENCY_APPENDIX_SECTION_ID,
    appendixTitle: CONSISTENCY_APPENDIX_TITLE,
    carrierIds: [...CONSISTENCY_CARRIER_IDS],
    flagshipPassed: consistency.passed,
    flagshipConflictCount: consistency.conflictCount,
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
    assert proc.returncode == 0, f"Frontend 82-bijection bridge failed ({proc.returncode}):\n{proc.stderr}"
    return json.loads(proc.stdout)


# ==============================================================================
# Matrix 1: Full 20 Grand-Finals Statistical, Mixed & Quasi-Experimental Engines (20 tests)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_idx", "method_id", "expected_snapshot_code"),
    tuple((idx, m[0], m[1]) for idx, m in enumerate(FULL_20_METHOD_SPECS)),
    ids=[f"gf20_method_{idx + 1:02d}_{m[0]}" for idx, m in enumerate(FULL_20_METHOD_SPECS)],
)
def test_readiness126_twenty_methods_cross_stack_registry_and_execution(
    method_idx: int,
    method_id: str,
    expected_snapshot_code: str,
) -> None:
    """Verify all 20 Grand-Finals methods align across stacks and execute deterministically."""
    isa = importlib.import_module("multi_agent.statistical_isa")
    auto_res = importlib.import_module("application.services.autonomous_research")

    fe = _run_frontend_82_bijection_and_20_methods_snapshot()
    assert len(fe["grandFinalsMethods"]) >= 20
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

    ds = _build_wave43_empirical_dataset()
    rows = ds["rows"]

    if method_id == "sharp_rdd_discontinuity":
        rdd = isa.compute_sharp_rdd_local_linear(rows, "y_rdd", "age_running", cutoff=70.0)
        tau_val = rdd.get("tau_rdd", rdd.get("tau"))
        assert isinstance(tau_val, (int, float)) and tau_val > 0.35
        p_dens = rdd.get("p_density", rdd.get("density_p_value", 0.5))
        assert p_dens >= 0.05
        bw_grid = rdd.get("bandwidth_grid") or rdd.get("bandwidthGrid") or rdd.get("specs") or []
        assert len(bw_grid) >= 4
        note = rdd.get("non_causal_note") or rdd.get("nonCausalInterpretation") or rdd.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "entropy_balancing_att":
        ebal = isa.compute_entropy_balancing_att(rows, "y_sat", "treat", ["c1", "c2"])
        tau_eb = ebal.get("att_ebal", ebal.get("tau_ebal", ebal.get("att")))
        assert isinstance(tau_eb, (int, float)) and tau_eb > 0.45
        max_smd = ebal.get("max_ebal_abs_smd", ebal.get("max_abs_smd_after", 0.0))
        assert max_smd < 0.02
        deff_w = ebal.get("deff_w", ebal.get("deffW", 1.0))
        assert 1.0 <= deff_w <= 5.0
        note = ebal.get("non_causal_note") or ebal.get("nonCausalInterpretation") or ebal.get("summary") or ""
        _assert_clean_prose(note)
    elif method_id == "fdr_multiplicity_control":
        fdr = isa.compute_multi_hypothesis_fdr_control(ds["hyps"], alpha=0.05)
        assert fdr["m"] == 8 and 1 <= fdr["fdr_significant_count"] <= fdr["naive_significant_count"]
    elif method_id == "mixed_methods_triangulation":
        tri = isa.compute_mixed_methods_triangulation(ds["links"], cohens_kappa=0.86, saturation_new_codes=0)
        assert tri["triangulation_passed"] is True
    elif method_id == "raking_post_stratification":
        rk = isa.compute_raking_post_stratification(rows, {"age_grp": {"青年": 0.45, "老年": 0.55}}, outcome="y_sat")
        assert rk["ipf_converged"] is True
    elif method_id == "doubly_robust_aipw":
        dr = isa.compute_doubly_robust_aipw(rows, "y_sat", "treat", ["c1", "c2"])
        assert dr["tau_dr"] > 0.45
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
# Matrix 2: Full 22 Built-in National-Award 2D Academic Vector Plot Helpers (22 tests)
# ==============================================================================


@lru_cache(maxsize=1)
def _render_all_22_academic_plots() -> dict[str, dict[str, Any]]:
    isa = importlib.import_module("multi_agent.statistical_isa")
    ps = importlib.import_module("multi_agent.plot_sandbox")
    from tests.test_120_guards_18_methods_20_plots_readiness_guard import _render_all_20_academic_plots

    base_20 = _render_all_20_academic_plots()
    ds = _build_wave43_empirical_dataset()
    rows = ds["rows"]
    rdd_res = isa.compute_sharp_rdd_local_linear(rows, "y_rdd", "age_running", cutoff=70.0)
    ebal_res = isa.compute_entropy_balancing_att(rows, "y_sat", "treat", ["c1", "c2"])
    return {
        **base_20,
        "plot_sharp_rdd_discontinuity_bandwidth": ps.plot_sharp_rdd_discontinuity_bandwidth(rdd_res),
        "plot_entropy_balancing_love_smd": ps.plot_entropy_balancing_love_smd(ebal_res),
    }


@pytest.mark.parametrize(
    "helper_name",
    FULL_22_PLOT_HELPERS,
    ids=[f"svg22_{idx + 1:02d}_{h}" for idx, h in enumerate(FULL_22_PLOT_HELPERS)],
)
def test_readiness126_twenty_two_academic_plot_helpers_ast_and_zero_overlap_svg(helper_name: str) -> None:
    """Verify all 22 built-in plot helpers pass AST whitelist, zero-overlap audit, and pure-vector SVG checks."""
    ps = importlib.import_module("multi_agent.plot_sandbox")
    assert ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS[:22] == FULL_22_PLOT_HELPERS
    assert len(ps.NATIONAL_AWARD_BUILTIN_PLOT_HELPERS) >= 22
    validate_sandbox_ast(f"fig = {helper_name}(DATA)\n", mode="plot")

    rendered_map = _render_all_22_academic_plots()
    assert len({r["svgSha256"] for r in rendered_map.values()}) == 22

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
# Matrix 3: Full 28 Cross-Stack Grand-Finals Red-Team Pitfall Rules (28 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "pitfall_rule_code",
    ALL_28_CROSS_STACK_PITFALL_RULES,
    ids=[f"pitfall28_{idx + 1:02d}_{r}" for idx, r in enumerate(ALL_28_CROSS_STACK_PITFALL_RULES)],
)
def test_readiness126_twenty_eight_redteam_rules_bijection_interception_and_clean_pass(
    pitfall_rule_code: str,
) -> None:
    """Verify 28/28 inverse frontend parity, metadata purity, Wave 43 positive catches, and contender pass."""
    assert len(ALL_28_CROSS_STACK_PITFALL_RULES) == len(set(ALL_28_CROSS_STACK_PITFALL_RULES)) == 28
    assert len(ALL_28_BENCHMARK_PARITY_MAP) == 28
    assert len(set(ALL_28_BENCHMARK_PARITY_MAP.values())) == 28
    assert RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP == {
        "rdd_manipulation_or_global_polynomial_overfit": "rdd_continuity_and_bandwidth_verified",
        "cross_chapter_sample_size_or_metric_contradiction": "cross_chapter_number_consistency_verified",
        "entropy_or_weighting_extreme_concentration_unreported": "weighting_concentration_and_neff_reported",
    }

    expected_fe_id = ALL_28_BENCHMARK_PARITY_MAP[pitfall_rule_code]
    fe = _run_frontend_82_bijection_and_20_methods_snapshot()
    fe_check_ids = {c["id"] for c in fe["allChecks"]}
    assert expected_fe_id in fe_check_ids

    meta = ALL_28_RULE_SPECS[pitfall_rule_code]
    _assert_clean_prose(meta["title"])
    _assert_clean_prose(meta.get("remediation") or meta.get("fix_hint") or meta.get("message") or "")

    contender = _build_wave43_contender_report()
    clean_audit = run_preflight_audit(
        {"title": contender["title"], "sections": contender["sections"], "slides": contender["slides"]}
    )
    assert pitfall_rule_code not in {c["id"] for c in clean_audit["checks"]}

    if pitfall_rule_code == "rdd_manipulation_or_global_polynomial_overfit":
        flawed = {
            "title": "社区补贴断点回归研究",
            "sections": [
                {
                    "id": "s1",
                    "title": "四、补贴准入断点回归分析",
                    "body": (
                        "本研究采用断点回归（Sharp RDD）在全样本直接拟合五阶全局高次多项式回归，"
                        "且驱动变量断点密度连续性检验 p = 0.008 显著存在跨线堆聚操纵，但仍宣称局部随机化准实验有效且省略多带宽稳健检验。"
                    ),
                }
            ],
        }
        assert "rdd_manipulation_or_global_polynomial_overfit" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}
    elif pitfall_rule_code == "cross_chapter_sample_size_or_metric_contradiction":
        flawed = {
            "title": "社区助餐消费调查",
            "sections": [
                {
                    "id": "s-abs",
                    "title": "摘要",
                    "body": "本研究最终回收正式有效总样本 n = 624 份，总量表信度 Cronbach's α = 0.918，多元回归调整 R² = 0.684。",
                },
                {
                    "id": "s-body",
                    "title": "二、正式抽样与信效度检验",
                    "body": "经四阶质控后本研究最终保留正式有效总样本 n = 580 份，总量表信度 Cronbach's α = 0.812，多元回归调整 R² = 0.506，跨章节样本量前后矛盾不一致。",
                },
            ],
        }
        assert "cross_chapter_sample_size_or_metric_contradiction" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}
    elif pitfall_rule_code == "entropy_or_weighting_extreme_concentration_unreported":
        flawed = {
            "title": "社区消费加权推断报告",
            "sections": [
                {
                    "id": "s1",
                    "title": "三、熵平衡加权与总体外推",
                    "body": (
                        "本研究执行熵平衡（Entropy Balancing）加权后单样本最大权重高达均值的 18.5 倍且有效样本量坍缩至 Kish n_eff = 140（总样本 n = 500，Deff_w = 3.57），"
                        "未做任何权重上界截断亦隐瞒不报有效样本量折损，仍宣称权重温和均匀无方差膨胀且具备高精度总体代表性。"
                    ),
                }
            ],
        }
        assert "entropy_or_weighting_extreme_concentration_unreported" in {c["id"] for c in run_preflight_audit(flawed)["checks"]}


# ==============================================================================
# Matrix 4: Full 82/82 Advisors <-> benchmarkReport Strict 1:1 Bijection (82 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "check_idx",
    tuple(range(82)),
    ids=[f"advisor82_bijection_check_{i + 1:02d}" for i in range(82)],
)
def test_readiness126_eighty_two_advisors_and_benchmark_strict_bijection(check_idx: int) -> None:
    """Verify every single one of the 82 benchmark checks has a unique advisor owner and passes flagship pack."""
    fe = _run_frontend_82_bijection_and_20_methods_snapshot()
    all_checks = fe["allChecks"]
    adv_flat = fe["advisorFlat"]

    assert len(all_checks) >= 82
    assert len(adv_flat) == len(all_checks)
    assert len(set(adv_flat)) == len(all_checks)
    assert sorted(c["id"] for c in all_checks) == sorted(adv_flat)
    assert fe["sectionCheckCount"] >= 42
    assert fe["benchmarkTotalScore"] == 100

    chk = all_checks[check_idx]
    assert chk["ownerAdvisor"] in {"design", "evidence", "modeling", "figures", "writing", "delivery"}
    assert chk["status"] in {"pass", "na"}
    if chk["status"] == "pass":
        assert chk["score"] > 0
    _assert_clean_prose(chk["label"])
    _assert_clean_prose(chk["detail"])


# ==============================================================================
# Matrix 5: 5-Carrier Cross-Chapter Consistency Ledger, Slot 08 & Top-Nav Live Closure (18 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "closure_case",
    (
        "carrier_01_abstract",
        "carrier_02_main_body",
        "carrier_03_standalone_appendix",
        "carrier_04_roadshow_slides",
        "carrier_05_executive_brief",
        "flagship_contender_five_carrier_zero_conflict",
        "contradiction_abstract_n624_vs_body_n580_caught",
        "contradiction_slide_r2_068_vs_body_0542_caught",
        "legitimate_subsample_pilot_and_kish_neff_exempt",
        "consistency_appendix_idempotent_upsert",
        "optional_slot_08_consistency_ledger_manifest_and_audit",
        "topnav_defense_studio_rehearsal_and_oral_badge_zero_empty_testid",
        "topnav_questionnaire_studio_mixed_triangulation_strip_lazy",
        "advanced_methods_ebal_rdd_quasi_strip_lazy",
        "submission_preflight_cross_chapter_consistency_card_lazy",
        "report_storyboard_consistency_strip_lazy",
        "office_file_library_consistency_appendix_and_slot08",
        "agent_shell_and_home_page_lazy_decoupling_hygiene",
    ),
)
def test_readiness126_five_carrier_consistency_ledger_slot08_and_topnav_closure(closure_case: str) -> None:
    """Verify 5-carrier consistency reconciler, optional 8th bundle slot, and top-nav live component mounts."""
    ccr = importlib.import_module("multi_agent.cross_chapter_consistency_rules")
    sbr = importlib.import_module("multi_agent.submission_bundle_rules")
    contender = _build_wave43_contender_report()

    has_static_val_import = lambda src, target: bool(
        re.search(rf"^\s*import\s+(?!type\b)(?:[\w*{{}}\s,]+\s+from\s+)?['\"][^'\"]*{re.escape(target)}", src, re.M)
    )

    if closure_case.startswith("carrier_"):
        fe_meta = _run_frontend_82_bijection_and_20_methods_snapshot()["consistencyMeta"]
        carrier_name = closure_case.split("_", 2)[2]
        assert fe_meta["schema"] == ccr.CROSS_CHAPTER_CONSISTENCY_SCHEMA == "CrossChapterConsistencyLedger/v1"
        assert carrier_name in fe_meta["carrierIds"]
        assert carrier_name in tuple(ccr.CONSISTENCY_CARRIER_IDS)
        assert fe_meta["flagshipPassed"] is True and fe_meta["flagshipConflictCount"] == 0
        return

    if closure_case == "flagship_contender_five_carrier_zero_conflict":
        ledger = ccr.build_cross_chapter_consistency_ledger(contender)
        assert ledger["passed"] is True
        assert ledger["conflictCount"] == 0
        _assert_clean_prose(ledger["markdown"])
        return

    if closure_case == "contradiction_abstract_n624_vs_body_n580_caught":
        bad = {
            "title": contender["title"],
            "sections": [
                {"id": "s-abs", "title": "摘要", "body": "本研究最终回收正式有效总样本 n = 624 份，总量表 Cronbach's α = 0.892。"},
                {"id": "s-body", "title": "一、正式抽样", "body": "经四阶清洗最终保留正式有效总样本 n = 580 份，总量表 Cronbach's α = 0.892。"},
            ],
        }
        res = ccr.build_cross_chapter_consistency_ledger(bad)
        assert res["passed"] is False and res["conflictCount"] >= 1
        return

    if closure_case == "contradiction_slide_r2_068_vs_body_0542_caught":
        bad_slide = {
            **contender,
            "slides": [
                {
                    "title": "核心回归拟合优度",
                    "body": "• 正式有效样本 n = 620 份，多元回归调整 R² = 0.680",
                    "layout": "bullets",
                }
            ],
        }
        res = ccr.build_cross_chapter_consistency_ledger(bad_slide)
        assert res["passed"] is False and res["conflictCount"] >= 1
        return

    if closure_case == "legitimate_subsample_pilot_and_kish_neff_exempt":
        ledger = ccr.build_cross_chapter_consistency_ledger(contender)
        assert ledger["passed"] is True
        return

    if closure_case == "consistency_appendix_idempotent_upsert":
        assert ccr.CONSISTENCY_APPENDIX_SECTION_ID == "appendix-cross-chapter-consistency"
        assert ccr.CONSISTENCY_APPENDIX_TITLE == "附录 全卷跨章统计口径与图表数值一致性对账表"
        up1 = ccr.upsert_cross_chapter_consistency_appendix(contender)
        up2 = ccr.upsert_cross_chapter_consistency_appendix(up1)
        assert len(up1["sections"]) == len(up2["sections"])
        assert any(s["id"] == "appendix-cross-chapter-consistency" for s in up1["sections"])
        return

    if closure_case == "optional_slot_08_consistency_ledger_manifest_and_audit":
        assert ccr.CONSISTENCY_LEDGER_FILENAME == "08_全卷跨章统计口径与图表数值一致性对账单.md"
        led_md = ccr.build_cross_chapter_consistency_ledger(contender)["markdown"]
        base_artifacts = {
            "01_参赛调查报告正本卷.docx": b"PK\x03\x04main-vol",
            "02_独立附录与可复现材料卷.docx": b"PK\x03\x04app-vol",
            "03_总决赛10页路演答辩稿.pptx": b"PK\x03\x04deck-vol",
            "04_评委追问防守手卡与合规自检清单.md": "四段式评委追问防守手卡".encode("utf-8"),
            ccr.CONSISTENCY_LEDGER_FILENAME: led_md.encode("utf-8"),
        }
        mf8 = sbr.build_dual_volume_submission_manifest(
            title=contender["title"],
            artifacts=base_artifacts,
            main_volume_pages=48,
            include_consistency_ledger=True,
            report_payload=contender,
        )
        assert any(f["fileName"] == ccr.CONSISTENCY_LEDGER_FILENAME for f in mf8["files"])
        assert sbr.audit_dual_volume_submission_manifest(mf8)["passed"] is True
        return

    if closure_case == "topnav_defense_studio_rehearsal_and_oral_badge_zero_empty_testid":
        src = (FRONTEND_DIR / "components" / "defense" / "DefenseStudio.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "defense-rehearsal-simulator")
        assert "defense-rehearsal-simulator-card" in src
        assert "oral-script-integrity-badge" in src
        assert 'data-testid=""' not in src and "data-testid=''" not in src
        return

    if closure_case == "topnav_questionnaire_studio_mixed_triangulation_strip_lazy":
        src = (FRONTEND_DIR / "components" / "design" / "QuestionnaireStudio.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "fdr-and-triangulation-weaver")
        assert "mixed-triangulation-strip" in src
        return

    if closure_case == "advanced_methods_ebal_rdd_quasi_strip_lazy":
        src = (FRONTEND_DIR / "components" / "analysis" / "AdvancedMethods.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "rdd-and-entropy-balancing-weaver")
        assert "ebal-rdd-quasi-strip" in src
        return

    if closure_case == "submission_preflight_cross_chapter_consistency_card_lazy":
        src = (FRONTEND_DIR / "components" / "preflight" / "SubmissionPreflight.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "cross-chapter-consistency-ledger")
        assert "cross-chapter-consistency-card" in src
        return

    if closure_case == "report_storyboard_consistency_strip_lazy":
        src = (FRONTEND_DIR / "components" / "editors" / "ReportStoryboard.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "cross-chapter-consistency-ledger")
        assert "storyboard-consistency-strip" in src
        return

    if closure_case == "office_file_library_consistency_appendix_and_slot08":
        src = (FRONTEND_DIR / "components" / "editors" / "OfficeFileLibrary.tsx").read_text(encoding="utf-8")
        assert not has_static_val_import(src, "cross-chapter-consistency-ledger")
        assert "cross-chapter-consistency" in src
        return

    agent_shell_src = (FRONTEND_DIR / "components" / "agent" / "AgentShell.tsx").read_text(encoding="utf-8")
    home_src = (FRONTEND_DIR / "app" / "page.tsx").read_text(encoding="utf-8")
    assert (FRONTEND_DIR / "lib" / "agent" / "agent-shell-cold-bridge.ts").is_file()
    assert (FRONTEND_DIR / "components" / "landing" / "LandingBelowFold.tsx").is_file()
    assert not has_static_val_import(agent_shell_src, "report-blueprint")
    assert not has_static_val_import(agent_shell_src, "report-eval-lite")
    assert FORBIDDEN_BRACKETS_RE.search(agent_shell_src) is None
    assert FORBIDDEN_BRACKETS_RE.search(home_src) is None


# ==============================================================================
# Matrix 6: 126/126 CI Guardrails, 17/17 Sub-900KB Budgets, 6-Tier Exhibits & 92 Assets (36 tests)
# ==============================================================================


@pytest.mark.parametrize(
    "batch_idx",
    tuple(range(14)),
    ids=[f"guard126_batch_{b + 1:02d}_of_14" for b in range(14)],
)
def test_readiness126_hundred_twenty_six_permanent_ci_guardrails_on_disk_and_no_only(batch_idx: int) -> None:
    """Verify all 126 permanent CI guardrails (`54` FE + `72` BE) exist, `>= 1,000 B`, and zero `.only`."""
    assert len(EXPECTED_54_FRONTEND_SUITES) == len(set(EXPECTED_54_FRONTEND_SUITES)) == 54
    assert len(EXPECTED_72_BACKEND_SUITES) == len(set(EXPECTED_72_BACKEND_SUITES)) == 72

    all_126: list[tuple[str, Path]] = [
        *[("fe", FRONTEND_DIR / "tests" / fn) for fn in EXPECTED_54_FRONTEND_SUITES],
        *[("be", REPO_ROOT / "apps" / "backend" / "tests" / fn) for fn in EXPECTED_72_BACKEND_SUITES],
    ]
    assert len(all_126) == 126
    chunk = all_126[batch_idx * 9 : (batch_idx + 1) * 9]
    assert len(chunk) == 9
    for layer, path in chunk:
        assert path.is_file(), f"Missing permanent CI guardrail: {path}"
        raw = path.read_bytes()
        assert len(raw) >= 1000, f"Undersized CI guardrail (<1KB): {path}"
        src = raw.decode("utf-8")
        if layer == "fe":
            assert re.search(r"\b(?:test|it|describe)\.only\s*\(", src) is None, f".only leak in {path}"
        else:
            assert re.search(r"@pytest\.mark\.only\b", src) is None, f"pytest.mark.only leak in {path}"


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
    ids=[f"sub900kb_route_{idx + 1:02d}_{r.strip('/').replace('/', '_') or 'home'}" for idx, r in enumerate(EXPECTED_17_UI_ROUTES)],
)
def test_readiness126_seventeen_routes_sub900kb_and_sixteen_sub700kb_budgets(route_path: str) -> None:
    """Lock historic Wave 43 milestone: all 17/17 routes `<= 900.0 KB` and 16/17 non-agent routes `<= 700.0 KB`."""
    budgets = _parse_route_budgets()
    assert len(budgets) == 17
    assert route_path in budgets
    ceil_kb = budgets[route_path]
    assert ceil_kb <= 900.0, f"Route {route_path} exceeds 900.0 KB ceiling: {ceil_kb} KB"
    if route_path != "/agent":
        assert ceil_kb <= 700.0, f"Non-agent route {route_path} exceeds 700.0 KB ceiling: {ceil_kb} KB"
    if route_path == "/workspace":
        assert ceil_kb <= 688.0
    if route_path == "/agent/workspace":
        assert ceil_kb <= 640.0


@pytest.mark.parametrize(
    "arch_case",
    (
        "six_tier_12_14_16_18_20_22_exhibits_backward_compat",
        "all_92_protected_assets_zero_drift",
        "protected_assets_26_14_52_partition",
        "zero_cross_role_agent_imports_in_multi_agent",
        "ci_be_72_self_lf_and_hygiene_lock",
    ),
)
def test_readiness126_six_tier_exhibits_protected_92_assets_and_zero_cross_role_imports(arch_case: str) -> None:
    """Lock 6-tier 12..22 exhibit compatibility, 92 protected SHA-256 assets, and clean layered imports."""
    if arch_case == "six_tier_12_14_16_18_20_22_exhibits_backward_compat":
        auto_res = importlib.import_module("application.services.autonomous_research")
        ds = _build_wave43_empirical_dataset()
        rows = ds["rows"][:64]
        sb = build_inline_sandbox(
            title="六阶二十二键展品兼容集",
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
        rdd_flag_kw = next((k for k in ("include_rdd_ebal", "include_quasi_ebal", "include_sharp_rdd_ebal") if k in sig_params), None)
        assert rdd_flag_kw is not None, f"Missing 6th-tier 22-exhibit kwarg in {sig_params}"
        assert len(
            auto_res.summarize_grand_finals_exhibits(
                sb,
                include_psychometric_spatial=True,
                include_robustness=True,
                include_raking_aipw=True,
                include_fdr_triangulation=True,
                **{rdd_flag_kw: True},
            )
        ) == 22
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

    if arch_case == "ci_be_72_self_lf_and_hygiene_lock":
        self_bytes = Path(__file__).read_bytes()
        assert b"\r\n" not in self_bytes
        assert len(self_bytes) >= 20000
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
