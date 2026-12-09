"""Autonomous research Grand-Finals exhibit summarization, suite runner, benchmark, and review finding builder."""

from __future__ import annotations

from copy import deepcopy
import random
from typing import Any

from application.providers import summarize_receipts_honesty as _summarize_receipts_honesty
from application.services.autonomous_recommendations import (
    _build_specialty_non_causal_interpretation,
    export_registered_results,
)
from multi_agent.autonomous_prose import clean_outbound_text
from multi_agent.statistical_isa import StatisticalSandbox


def summarize_grand_finals_exhibits(
    sandbox: StatisticalSandbox,
    *,
    include_psychometric_spatial: bool = False,
    include_robustness: bool = False,
    include_raking_aipw: bool = False,
    include_fdr_triangulation: bool = False,
    include_rdd_ebal: bool = False,
    include_fourway_scm: bool = False,
    include_uplift_conjoint: bool = False,
) -> dict[str, Any]:
    """Extract structured summaries for Wave 34–45 Grand-Finals, Champion specialty, Mechanism, Validity/Spatial, Robustness, Raking/AIPW, FDR/Triangulation, Sharp-RDD/EBAL, Four-Way/SCM, and Honest-Uplift/Conjoint-WTP receipts."""
    post_strat = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_post_stratification_audit"),
        None,
    )
    boot_med = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_bootstrap_mediation_analysis"),
        None,
    )
    model_pk = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_multimodel_pk_benchmark"),
        None,
    )
    kano_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_kano_demand_analysis"),
        None,
    )
    fsqca_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_fsqca_configuration_analysis"),
        None,
    )
    conjoint_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_conjoint_wtp_analysis"),
        None,
    )
    psm_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "run_psm_balance_analysis"),
        None,
    )
    mod_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_moderated_simple_slopes"),
        None,
    )
    sub_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_subgroup_heterogeneity"),
        None,
    )
    did_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_did_parallel_trend"),
        None,
    )
    ord_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_ordinal_parallel_check"),
        None,
    )
    lpa_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_latent_profile_selection"),
        None,
    )
    psych_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_measurement_validity_fornell_larcker"),
        None,
    )
    spatial_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_spatial_morans_i"),
        None,
    )
    oster_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_oster_sensitivity_bounds"),
        None,
    )
    wins_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_winsorize_robustness_matrix"),
        None,
    )
    raking_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_raking_post_stratification"),
        None,
    )
    aipw_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_doubly_robust_aipw"),
        None,
    )
    fdr_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_multi_hypothesis_fdr_control"),
        None,
    )
    triang_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_mixed_methods_triangulation"),
        None,
    )
    rdd_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_sharp_rdd_local_linear"),
        None,
    )
    ebal_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_entropy_balancing_att"),
        None,
    )
    fourway_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_vanderweele_four_way_decomposition"),
        None,
    )
    scm_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_synthetic_control_placebo"),
        None,
    )
    uplift_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_honest_policy_tree_uplift"),
        None,
    )
    conjoint_pw_rec = next(
        (r for r in reversed(sandbox.receipts) if r.get("operator") == "compute_conjoint_part_worth_and_wtp"),
        None,
    )
    out_exhibits: dict[str, Any] = {
        "post_stratification": (
            {
                "snapshot_id": post_strat["snapshot_id"],
                "method": "weighting",
                "chi2_gof": post_strat.get("chi2_gof"),
                "p_value": post_strat.get("p_value"),
                "formatted_p": post_strat.get("formatted_p"),
                "max_abs_deviation_pct": post_strat.get("max_abs_deviation_pct"),
                "deviating_strata": list(post_strat.get("deviating_strata") or []),
                "n_eff": post_strat.get("n_eff"),
                "deff_w": post_strat.get("deff_w"),
                "trimmed_count": post_strat.get("trimmed_count", 0),
                "diagnostics": list(post_strat.get("diagnostics") or []),
                "summary": post_strat.get("summary", ""),
            }
            if post_strat is not None
            else None
        ),
        "bootstrap_mediation": (
            {
                "snapshot_id": boot_med["snapshot_id"],
                "method": "mediation-bootstrap",
                "bootstrap_samples": boot_med.get("bootstrap_samples"),
                "seed": boot_med.get("seed"),
                "mediation_kind": boot_med.get("mediation_kind"),
                "mediation_label": boot_med.get("mediation_label"),
                "paths": deepcopy(boot_med.get("paths") or {}),
                "non_causal_note": boot_med.get("non_causal_note", ""),
                "diagnostics": list(boot_med.get("diagnostics") or []),
                "summary": boot_med.get("summary", ""),
            }
            if boot_med is not None
            else None
        ),
        "multimodel_pk": (
            {
                "snapshot_id": model_pk["snapshot_id"],
                "method": "model-pk",
                "cv_folds": model_pk.get("cv_folds"),
                "winner_model_id": model_pk.get("winner_model_id"),
                "winner_model_label": model_pk.get("winner_model_label"),
                "baseline_vs_best_tree_auc_gap": model_pk.get("baseline_vs_best_tree_auc_gap"),
                "models": deepcopy(model_pk.get("models") or []),
                "feature_contributions": deepcopy(model_pk.get("feature_contributions") or []),
                "non_causal_interpretation": model_pk.get("non_causal_interpretation", ""),
                "diagnostics": list(model_pk.get("diagnostics") or []),
                "summary": model_pk.get("summary", ""),
            }
            if model_pk is not None
            else None
        ),
        "kano_demand": (
            {
                "snapshot_id": kano_rec["snapshot_id"],
                "method": "kano-demand",
                "features": deepcopy(kano_rec.get("features") or []),
                "mean_better": kano_rec.get("mean_better"),
                "mean_abs_worse": kano_rec.get("mean_abs_worse"),
                "max_rq_rate_pct": kano_rec.get("max_rq_rate_pct"),
                "quadrant_cutoffs": deepcopy(kano_rec.get("quadrant_cutoffs") or {}),
                "diagnostics": list(kano_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(kano_rec),
                "summary": kano_rec.get("summary", ""),
            }
            if kano_rec is not None
            else None
        ),
        "fsqca_config": (
            {
                "snapshot_id": fsqca_rec["snapshot_id"],
                "method": "fsqca-config",
                "crossover_nudged_total": fsqca_rec.get("crossover_nudged_total", 0),
                "necessary_conditions": list(fsqca_rec.get("necessary_conditions") or []),
                "configurations": deepcopy(fsqca_rec.get("configurations") or []),
                "solution_consistency": fsqca_rec.get("solution_consistency"),
                "solution_coverage": fsqca_rec.get("solution_coverage"),
                "symbol_legend": deepcopy(fsqca_rec.get("symbol_legend") or {}),
                "diagnostics": list(fsqca_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(fsqca_rec),
                "summary": fsqca_rec.get("summary", ""),
            }
            if fsqca_rec is not None
            else None
        ),
        "conjoint_wtp": (
            {
                "snapshot_id": conjoint_rec["snapshot_id"],
                "method": "conjoint-wtp",
                "estimator": conjoint_rec.get("estimator"),
                "beta_price": conjoint_rec.get("beta_price"),
                "price_p_value": conjoint_rec.get("price_p_value"),
                "has_optout": conjoint_rec.get("has_optout"),
                "attribute_importance": deepcopy(conjoint_rec.get("attribute_importance") or []),
                "importance_sum_pct": conjoint_rec.get("importance_sum_pct"),
                "part_worths": deepcopy(conjoint_rec.get("part_worths") or []),
                "diagnostics": list(conjoint_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(conjoint_rec),
                "summary": conjoint_rec.get("summary", ""),
            }
            if conjoint_rec is not None
            else None
        ),
        "psm_balance": (
            {
                "snapshot_id": psm_rec["snapshot_id"],
                "method": "psm-balance",
                "raw_difference": psm_rec.get("raw_difference"),
                "att": psm_rec.get("att"),
                "se": psm_rec.get("se"),
                "p_value": psm_rec.get("p_value"),
                "formatted_p": psm_rec.get("formatted_p"),
                "ci_lower": psm_rec.get("ci_lower"),
                "ci_upper": psm_rec.get("ci_upper"),
                "matched_pairs": psm_rec.get("matched_pairs"),
                "common_support_pct": psm_rec.get("common_support_pct"),
                "max_abs_smd_before": psm_rec.get("max_abs_smd_before"),
                "max_abs_smd_after": psm_rec.get("max_abs_smd_after"),
                "all_covariates_balanced_lt_010": psm_rec.get("all_covariates_balanced_lt_010"),
                "covariate_balance": deepcopy(psm_rec.get("covariate_balance") or []),
                "diagnostics": list(psm_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(psm_rec),
                "summary": psm_rec.get("summary", ""),
            }
            if psm_rec is not None
            else None
        ),
        "moderation_slopes": (
            {
                "snapshot_id": mod_rec["snapshot_id"],
                "method": "moderation-slopes",
                "max_vif_uncentered": mod_rec.get("max_vif_uncentered"),
                "max_vif_centered": mod_rec.get("max_vif_centered"),
                "vif_reduction_pct": mod_rec.get("vif_reduction_pct"),
                "r2_main": mod_rec.get("r2_main"),
                "r2_full": mod_rec.get("r2_full"),
                "delta_r2": mod_rec.get("delta_r2"),
                "f_change": mod_rec.get("f_change"),
                "f_change_p": mod_rec.get("f_change_p"),
                "interaction_term": deepcopy(mod_rec.get("interaction_term") or {}),
                "simple_slopes": deepcopy(mod_rec.get("simple_slopes") or []),
                "diagnostics": list(mod_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(mod_rec),
                "summary": mod_rec.get("summary", ""),
            }
            if mod_rec is not None
            else None
        ),
        "subgroup_forest": (
            {
                "snapshot_id": sub_rec["snapshot_id"],
                "method": "subgroup-forest",
                "overall": deepcopy(sub_rec.get("overall") or {}),
                "subgroups": deepcopy(sub_rec.get("subgroups") or []),
                "suppressed_subgroups": deepcopy(sub_rec.get("suppressed_subgroups") or []),
                "f_interaction": sub_rec.get("f_interaction"),
                "p_interaction": sub_rec.get("p_interaction"),
                "formatted_p_interaction": sub_rec.get("formatted_p_interaction"),
                "cochran_q": sub_rec.get("cochran_q"),
                "i2_pct": sub_rec.get("i2_pct"),
                "diagnostics": list(sub_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(sub_rec),
                "summary": sub_rec.get("summary", ""),
            }
            if sub_rec is not None
            else None
        ),
        "did_quasi_exp": (
            {
                "snapshot_id": did_rec["snapshot_id"],
                "method": "did-quasi-exp",
                "raw_did": did_rec.get("raw_did"),
                "did_estimate": did_rec.get("did_estimate"),
                "se": did_rec.get("se"),
                "p_value": did_rec.get("p_value"),
                "formatted_p": did_rec.get("formatted_p"),
                "ci_lower": did_rec.get("ci_lower"),
                "ci_upper": did_rec.get("ci_upper"),
                "cell_means": deepcopy(did_rec.get("cell_means") or {}),
                "pre_periods": list(did_rec.get("pre_periods") or []),
                "post_periods": list(did_rec.get("post_periods") or []),
                "pre_trend_testable": did_rec.get("pre_trend_testable"),
                "pre_trend_f": did_rec.get("pre_trend_f"),
                "pre_trend_p": did_rec.get("pre_trend_p"),
                "parallel_trend_passed": did_rec.get("parallel_trend_passed"),
                "placebo_estimate": did_rec.get("placebo_estimate"),
                "placebo_p": did_rec.get("placebo_p"),
                "placebo_passed": did_rec.get("placebo_passed"),
                "diagnostics": list(did_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(did_rec),
                "summary": did_rec.get("summary", ""),
            }
            if did_rec is not None
            else None
        ),
        "ordinal_parallel": (
            {
                "snapshot_id": ord_rec["snapshot_id"],
                "method": "ordinal-parallel",
                "n_categories": ord_rec.get("n_categories"),
                "ordered_levels": list(ord_rec.get("ordered_levels") or []),
                "thresholds": list(ord_rec.get("thresholds") or []),
                "lr_chi2": ord_rec.get("lr_chi2"),
                "lr_p": ord_rec.get("lr_p"),
                "mcfadden_r2": ord_rec.get("mcfadden_r2"),
                "brant_chi2": ord_rec.get("brant_chi2"),
                "brant_df": ord_rec.get("brant_df"),
                "p_parallel": ord_rec.get("p_parallel"),
                "formatted_p_parallel": ord_rec.get("formatted_p_parallel"),
                "parallel_assumption_passed": ord_rec.get("parallel_assumption_passed"),
                "proportional_odds_coefficients": deepcopy(ord_rec.get("proportional_odds_coefficients") or []),
                "threshold_binary_models": deepcopy(ord_rec.get("threshold_binary_models") or []),
                "diagnostics": list(ord_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(ord_rec),
                "summary": ord_rec.get("summary", ""),
            }
            if ord_rec is not None
            else None
        ),
        "latent_profile": (
            {
                "snapshot_id": lpa_rec["snapshot_id"],
                "method": "latent-profile",
                "n_indicators": lpa_rec.get("n_indicators"),
                "optimal_k": lpa_rec.get("optimal_k"),
                "optimal_bic": lpa_rec.get("optimal_bic"),
                "optimal_abic": lpa_rec.get("optimal_abic"),
                "optimal_aic": lpa_rec.get("optimal_aic"),
                "optimal_entropy": lpa_rec.get("optimal_entropy"),
                "optimal_min_class_pct": lpa_rec.get("optimal_min_class_pct"),
                "optimal_admissible": lpa_rec.get("optimal_admissible"),
                "optimal_profiles": deepcopy(lpa_rec.get("optimal_profiles") or []),
                "spurious_k_candidates": list(lpa_rec.get("spurious_k_candidates") or []),
                "candidates": deepcopy(lpa_rec.get("candidates") or []),
                "diagnostics": list(lpa_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(lpa_rec),
                "summary": lpa_rec.get("summary", ""),
            }
            if lpa_rec is not None
            else None
        ),
    }
    has_w45 = bool(include_uplift_conjoint or uplift_rec is not None or conjoint_pw_rec is not None)
    has_w44 = bool(include_fourway_scm or fourway_rec is not None or scm_rec is not None or has_w45)
    has_w43 = bool(include_rdd_ebal or rdd_rec is not None or ebal_rec is not None or has_w44)
    has_w42 = bool(include_fdr_triangulation or fdr_rec is not None or triang_rec is not None or has_w43)
    has_w41 = bool(include_raking_aipw or raking_rec is not None or aipw_rec is not None or has_w42)
    has_w40 = bool(include_robustness or oster_rec is not None or wins_rec is not None or has_w41)
    if include_psychometric_spatial or psych_rec is not None or spatial_rec is not None or has_w40:
        out_exhibits["psychometric_validity"] = (
            {
                "snapshot_id": psych_rec["snapshot_id"],
                "method": "psychometric-validity",
                "construct_summaries": deepcopy(psych_rec.get("construct_summaries") or []),
                "construct_pairs": deepcopy(psych_rec.get("construct_pairs") or []),
                "fornell_larcker_htmt_matrix": deepcopy(psych_rec.get("fornell_larcker_htmt_matrix") or []),
                "all_convergent_passed": psych_rec.get("all_convergent_passed"),
                "all_fornell_larcker_passed": psych_rec.get("all_fornell_larcker_passed"),
                "all_htmt_passed": psych_rec.get("all_htmt_passed"),
                "overall_validity_passed": psych_rec.get("overall_validity_passed"),
                "remediation_suggestions": list(psych_rec.get("remediation_suggestions") or []),
                "diagnostics": list(psych_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(psych_rec),
                "summary": psych_rec.get("summary", ""),
            }
            if psych_rec is not None
            else None
        )
        out_exhibits["spatial_moran"] = (
            {
                "snapshot_id": spatial_rec["snapshot_id"],
                "method": "spatial-moran",
                "weight_mode": spatial_rec.get("weight_mode"),
                "k_neighbors": spatial_rec.get("k_neighbors"),
                "morans_i": spatial_rec.get("morans_i"),
                "expected_i": spatial_rec.get("expected_i"),
                "variance_randomization": spatial_rec.get("variance_randomization"),
                "se_randomization": spatial_rec.get("se_randomization"),
                "z_score": spatial_rec.get("z_score"),
                "p_normal": spatial_rec.get("p_normal"),
                "formatted_p_normal": spatial_rec.get("formatted_p_normal"),
                "p_permutation": spatial_rec.get("p_permutation"),
                "formatted_p_permutation": spatial_rec.get("formatted_p_permutation"),
                "spatial_pattern": spatial_rec.get("spatial_pattern"),
                "lisa_quadrant_counts": deepcopy(spatial_rec.get("lisa_quadrant_counts") or {}),
                "quadrant_summaries": deepcopy(spatial_rec.get("quadrant_summaries") or []),
                "diagnostics": list(spatial_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(spatial_rec),
                "summary": spatial_rec.get("summary", ""),
            }
            if spatial_rec is not None
            else None
        )
    if has_w40:
        out_exhibits["oster_bounds"] = (
            {
                "snapshot_id": oster_rec["snapshot_id"],
                "method": "oster-bounds",
                "uncontrolled_model": deepcopy(oster_rec.get("uncontrolled_model") or {}),
                "controlled_model": deepcopy(oster_rec.get("controlled_model") or {}),
                "r_max": oster_rec.get("r_max"),
                "beta_star": oster_rec.get("beta_star"),
                "delta_star": oster_rec.get("delta_star"),
                "abs_delta_star": oster_rec.get("abs_delta_star"),
                "unbounded_delta": oster_rec.get("unbounded_delta"),
                "identified_set": list(oster_rec.get("identified_set") or []),
                "excludes_zero": oster_rec.get("excludes_zero"),
                "passes_delta_threshold": oster_rec.get("passes_delta_threshold"),
                "robustness_passed": oster_rec.get("robustness_passed"),
                "delta_curve": deepcopy(oster_rec.get("delta_curve") or []),
                "r_max_grid": deepcopy(oster_rec.get("r_max_grid") or []),
                "diagnostics": list(oster_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(oster_rec),
                "summary": oster_rec.get("summary", ""),
            }
            if oster_rec is not None
            else None
        )
        out_exhibits["winsorize_robustness"] = (
            {
                "snapshot_id": wins_rec["snapshot_id"],
                "method": "winsorize-robustness",
                "subsample_mode": wins_rec.get("subsample_mode"),
                "subsample_retained_count": wins_rec.get("subsample_retained_count"),
                "specifications": deepcopy(wins_rec.get("specifications") or []),
                "baseline_beta": wins_rec.get("baseline_beta"),
                "direction_consistent_count": wins_rec.get("direction_consistent_count"),
                "direction_consistency_rate": wins_rec.get("direction_consistency_rate"),
                "significance_consistency_rate": wins_rec.get("significance_consistency_rate"),
                "max_relative_shift_pct": wins_rec.get("max_relative_shift_pct"),
                "all_directions_consistent": wins_rec.get("all_directions_consistent"),
                "robustness_passed": wins_rec.get("robustness_passed"),
                "clipped_summary": deepcopy(wins_rec.get("clipped_summary") or {}),
                "diagnostics": list(wins_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(wins_rec),
                "summary": wins_rec.get("summary", ""),
            }
            if wins_rec is not None
            else None
        )
    if has_w41:
        out_exhibits["raking_weights"] = (
            {
                "snapshot_id": raking_rec["snapshot_id"],
                "method": "raking-weights",
                "population_source": raking_rec.get("population_source"),
                "n": raking_rec.get("n"),
                "excluded_count": raking_rec.get("excluded_count"),
                "margin_count": raking_rec.get("margin_count"),
                "weight_bounds": list(raking_rec.get("weight_bounds") or []),
                "ipf_iterations": raking_rec.get("ipf_iterations"),
                "ipf_converged": raking_rec.get("ipf_converged"),
                "max_pre_raking_abs_diff_pct": raking_rec.get("max_pre_raking_abs_diff_pct"),
                "max_post_raking_abs_diff_pct": raking_rec.get("max_post_raking_abs_diff_pct"),
                "trimmed_total_count": raking_rec.get("trimmed_total_count"),
                "deff_w": raking_rec.get("deff_w"),
                "n_eff": raking_rec.get("n_eff"),
                "efficiency_ratio": raking_rec.get("efficiency_ratio"),
                "weight_quantiles": deepcopy(raking_rec.get("weight_quantiles") or {}),
                "margin_summaries": deepcopy(raking_rec.get("margin_summaries") or []),
                "outcome_summary": deepcopy(raking_rec.get("outcome_summary")) if raking_rec.get("outcome_summary") else None,
                "calibration_passed": raking_rec.get("calibration_passed"),
                "diagnostics": list(raking_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(raking_rec),
                "summary": raking_rec.get("summary", ""),
            }
            if raking_rec is not None
            else None
        )
        out_exhibits["doubly_robust_aipw"] = (
            {
                "snapshot_id": aipw_rec["snapshot_id"],
                "method": "doubly-robust-aipw",
                "overlap_mode": aipw_rec.get("overlap_mode"),
                "propensity_bounds": list(aipw_rec.get("propensity_bounds") or []),
                "n": aipw_rec.get("n"),
                "treated_count": aipw_rec.get("treated_count"),
                "control_count": aipw_rec.get("control_count"),
                "tau_dr": aipw_rec.get("tau_dr"),
                "se_dr": aipw_rec.get("se_dr"),
                "ci_lower": aipw_rec.get("ci_lower"),
                "ci_upper": aipw_rec.get("ci_upper"),
                "t_stat": aipw_rec.get("t_stat"),
                "p_value": aipw_rec.get("p_value"),
                "p_formatted": aipw_rec.get("p_formatted"),
                "naive_diff": aipw_rec.get("naive_diff"),
                "ipw_ate": aipw_rec.get("ipw_ate"),
                "estimators": deepcopy(aipw_rec.get("estimators") or []),
                "covariate_balance": deepcopy(aipw_rec.get("covariate_balance") or []),
                "max_unweighted_abs_smd": aipw_rec.get("max_unweighted_abs_smd"),
                "max_weighted_abs_smd": aipw_rec.get("max_weighted_abs_smd"),
                "balance_passed": aipw_rec.get("balance_passed"),
                "common_support_passed": aipw_rec.get("common_support_passed"),
                "standardized_effect_d": aipw_rec.get("standardized_effect_d"),
                "approx_risk_ratio": aipw_rec.get("approx_risk_ratio"),
                "e_value_point": aipw_rec.get("e_value_point"),
                "e_value_ci_limit": aipw_rec.get("e_value_ci_limit"),
                "propensity_summary": deepcopy(aipw_rec.get("propensity_summary") or {}),
                "robustness_passed": aipw_rec.get("robustness_passed"),
                "diagnostics": list(aipw_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(aipw_rec),
                "summary": aipw_rec.get("summary", ""),
            }
            if aipw_rec is not None
            else None
        )
    if has_w42:
        out_exhibits["fdr_multiplicity"] = (
            {
                "snapshot_id": fdr_rec["snapshot_id"],
                "method": "fdr-multiplicity",
                "family_name": fdr_rec.get("family_name"),
                "m": fdr_rec.get("m"),
                "alpha": fdr_rec.get("alpha"),
                "storey_lambda": fdr_rec.get("storey_lambda"),
                "pi0_hat": fdr_rec.get("pi0_hat"),
                "bonferroni_alpha": fdr_rec.get("bonferroni_alpha"),
                "naive_significant_count": fdr_rec.get("naive_significant_count"),
                "fdr_significant_count": fdr_rec.get("fdr_significant_count"),
                "holm_significant_count": fdr_rec.get("holm_significant_count"),
                "bonferroni_significant_count": fdr_rec.get("bonferroni_significant_count"),
                "false_positive_filtered_count": fdr_rec.get("false_positive_filtered_count"),
                "fdr_retention_rate": fdr_rec.get("fdr_retention_rate"),
                "results_by_rank": deepcopy(fdr_rec.get("results_by_rank") or []),
                "step_up_volcano_points": deepcopy(fdr_rec.get("step_up_volcano_points") or []),
                "multiplicity_controlled": fdr_rec.get("multiplicity_controlled"),
                "diagnostics": list(fdr_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(fdr_rec),
                "summary": fdr_rec.get("summary", ""),
            }
            if fdr_rec is not None
            else None
        )
        out_exhibits["mixed_triangulation"] = (
            {
                "snapshot_id": triang_rec["snapshot_id"],
                "method": "mixed-triangulation",
                "selective_core_theme": triang_rec.get("selective_core_theme"),
                "link_count": triang_rec.get("link_count"),
                "alpha": triang_rec.get("alpha"),
                "cohens_kappa": triang_rec.get("cohens_kappa"),
                "kappa_passed": triang_rec.get("kappa_passed"),
                "saturation_holdout_count": triang_rec.get("saturation_holdout_count"),
                "saturation_new_codes": triang_rec.get("saturation_new_codes"),
                "theoretical_saturation_passed": triang_rec.get("theoretical_saturation_passed"),
                "strong_convergence_count": triang_rec.get("strong_convergence_count"),
                "boundary_complementary_count": triang_rec.get("boundary_complementary_count"),
                "divergent_followup_count": triang_rec.get("divergent_followup_count"),
                "concordance_rate": triang_rec.get("concordance_rate"),
                "strict_convergence_rate": triang_rec.get("strict_convergence_rate"),
                "triangulation_passed": triang_rec.get("triangulation_passed"),
                "evaluated_links": deepcopy(triang_rec.get("evaluated_links") or []),
                "diagnostics": list(triang_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(triang_rec),
                "summary": triang_rec.get("summary", ""),
            }
            if triang_rec is not None
            else None
        )
    if has_w43:
        out_exhibits["sharp_rdd"] = (
            {
                "snapshot_id": rdd_rec["snapshot_id"],
                "method": "sharp-rdd",
                "cutoff": rdd_rec.get("cutoff"),
                "kernel": rdd_rec.get("kernel"),
                "se_type": rdd_rec.get("se_type"),
                "treatment_above_cutoff": rdd_rec.get("treatment_above_cutoff"),
                "n_total": rdd_rec.get("n_total"),
                "n_left_total": rdd_rec.get("n_left_total"),
                "n_right_total": rdd_rec.get("n_right_total"),
                "bandwidth_ik": rdd_rec.get("bandwidth_ik"),
                "bandwidth_opt": rdd_rec.get("bandwidth_opt"),
                "n_effective_window": rdd_rec.get("n_effective_window"),
                "n_left_window": rdd_rec.get("n_left_window"),
                "n_right_window": rdd_rec.get("n_right_window"),
                "tau_rdd": rdd_rec.get("tau_rdd"),
                "se_rdd": rdd_rec.get("se_rdd"),
                "t_stat": rdd_rec.get("t_stat"),
                "df": rdd_rec.get("df"),
                "p_value": rdd_rec.get("p_value"),
                "p_formatted": rdd_rec.get("p_formatted"),
                "ci_lower": rdd_rec.get("ci_lower"),
                "ci_upper": rdd_rec.get("ci_upper"),
                "left_intercept": rdd_rec.get("left_intercept"),
                "right_intercept": rdd_rec.get("right_intercept"),
                "left_slope": rdd_rec.get("left_slope"),
                "right_slope": rdd_rec.get("right_slope"),
                "z_density": rdd_rec.get("z_density"),
                "p_density": rdd_rec.get("p_density"),
                "p_density_formatted": rdd_rec.get("p_density_formatted"),
                "density_continuity_passed": rdd_rec.get("density_continuity_passed"),
                "bandwidth_grid": deepcopy(rdd_rec.get("bandwidth_grid") or []),
                "binned_points": deepcopy(rdd_rec.get("binned_points") or []),
                "bandwidth_direction_consistent_count": rdd_rec.get("bandwidth_direction_consistent_count"),
                "bandwidth_stability_passed": rdd_rec.get("bandwidth_stability_passed"),
                "rdd_valid_passed": rdd_rec.get("rdd_valid_passed"),
                "diagnostics": list(rdd_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(rdd_rec),
                "summary": rdd_rec.get("summary", ""),
            }
            if rdd_rec is not None
            else None
        )
        out_exhibits["entropy_balancing"] = (
            {
                "snapshot_id": ebal_rec["snapshot_id"],
                "method": "entropy-balancing",
                "moment_order": ebal_rec.get("moment_order"),
                "max_weight_ratio": ebal_rec.get("max_weight_ratio"),
                "trim_extreme_weights": ebal_rec.get("trim_extreme_weights"),
                "n": ebal_rec.get("n"),
                "treated_count": ebal_rec.get("treated_count"),
                "control_count": ebal_rec.get("control_count"),
                "converged": ebal_rec.get("converged"),
                "iterations": ebal_rec.get("iterations"),
                "max_moment_residual": ebal_rec.get("max_moment_residual"),
                "att_ebal": ebal_rec.get("att_ebal"),
                "se_ebal": ebal_rec.get("se_ebal"),
                "t_stat": ebal_rec.get("t_stat"),
                "p_value": ebal_rec.get("p_value"),
                "p_formatted": ebal_rec.get("p_formatted"),
                "ci_lower": ebal_rec.get("ci_lower"),
                "ci_upper": ebal_rec.get("ci_upper"),
                "naive_diff": ebal_rec.get("naive_diff"),
                "ipw_att": ebal_rec.get("ipw_att"),
                "mu1_treated": ebal_rec.get("mu1_treated"),
                "mu0_ebal": ebal_rec.get("mu0_ebal"),
                "deff_w": ebal_rec.get("deff_w"),
                "n_eff_control": ebal_rec.get("n_eff_control"),
                "n_eff_total": ebal_rec.get("n_eff_total"),
                "control_efficiency_ratio": ebal_rec.get("control_efficiency_ratio"),
                "max_control_weight": ebal_rec.get("max_control_weight"),
                "raw_max_control_weight": ebal_rec.get("raw_max_control_weight"),
                "trimmed_high_count": ebal_rec.get("trimmed_high_count"),
                "max_unweighted_abs_smd": ebal_rec.get("max_unweighted_abs_smd"),
                "max_ipw_abs_smd": ebal_rec.get("max_ipw_abs_smd"),
                "max_ebal_abs_smd": ebal_rec.get("max_ebal_abs_smd"),
                "covariate_balance": deepcopy(ebal_rec.get("covariate_balance") or []),
                "weight_quantiles": deepcopy(ebal_rec.get("weight_quantiles") or {}),
                "balance_passed": ebal_rec.get("balance_passed"),
                "balance_and_efficiency_passed": ebal_rec.get("balance_and_efficiency_passed"),
                "diagnostics": list(ebal_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(ebal_rec),
                "summary": ebal_rec.get("summary", ""),
            }
            if ebal_rec is not None
            else None
        )
    if has_w44:
        out_exhibits["fourway_decomposition"] = (
            {
                "snapshot_id": fourway_rec["snapshot_id"],
                "method": "fourway-decomposition",
                "n": fourway_rec.get("n"),
                "outcome": fourway_rec.get("outcome"),
                "treatment": fourway_rec.get("treatment"),
                "mediator": fourway_rec.get("mediator"),
                "covariates": list(fourway_rec.get("covariates") or []),
                "se_type": fourway_rec.get("se_type"),
                "alpha": fourway_rec.get("alpha"),
                "x0": fourway_rec.get("x0"),
                "x1": fourway_rec.get("x1"),
                "delta_x": fourway_rec.get("delta_x"),
                "m_star": fourway_rec.get("m_star"),
                "cde": fourway_rec.get("cde"),
                "int_ref": fourway_rec.get("int_ref"),
                "int_med": fourway_rec.get("int_med"),
                "pie": fourway_rec.get("pie"),
                "total_effect": fourway_rec.get("total_effect"),
                "pnde": fourway_rec.get("pnde"),
                "tnde": fourway_rec.get("tnde"),
                "pnie": fourway_rec.get("pnie"),
                "tnie": fourway_rec.get("tnie"),
                "pai": fourway_rec.get("pai"),
                "te_se": fourway_rec.get("te_se"),
                "te_p_value": fourway_rec.get("te_p_value"),
                "te_p_formatted": fourway_rec.get("te_p_formatted"),
                "xm_interaction_beta": fourway_rec.get("xm_interaction_beta"),
                "xm_interaction_se": fourway_rec.get("xm_interaction_se"),
                "xm_interaction_p": fourway_rec.get("xm_interaction_p"),
                "xm_interaction_p_formatted": fourway_rec.get("xm_interaction_p_formatted"),
                "xm_interaction_significant": fourway_rec.get("xm_interaction_significant"),
                "proportions_valid": fourway_rec.get("proportions_valid"),
                "proportion_cde": fourway_rec.get("proportion_cde"),
                "proportion_int_ref": fourway_rec.get("proportion_int_ref"),
                "proportion_int_med": fourway_rec.get("proportion_int_med"),
                "proportion_pie": fourway_rec.get("proportion_pie"),
                "proportion_mediated": fourway_rec.get("proportion_mediated"),
                "proportion_interaction": fourway_rec.get("proportion_interaction"),
                "proportion_eliminated": fourway_rec.get("proportion_eliminated"),
                "components": deepcopy(fourway_rec.get("components") or []),
                "conditional_cde_curve": deepcopy(fourway_rec.get("conditional_cde_curve") or []),
                "mediator_model": deepcopy(fourway_rec.get("mediator_model") or {}),
                "outcome_model": deepcopy(fourway_rec.get("outcome_model") or {}),
                "fourway_valid_passed": fourway_rec.get("fourway_valid_passed"),
                "diagnostics": list(fourway_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(fourway_rec),
                "summary": fourway_rec.get("summary", ""),
            }
            if fourway_rec is not None
            else None
        )
        out_exhibits["synthetic_control"] = (
            {
                "snapshot_id": scm_rec["snapshot_id"],
                "method": "synthetic-control",
                "treated_unit_name": scm_rec.get("treated_unit_name"),
                "donor_count": scm_rec.get("donor_count"),
                "total_units": scm_rec.get("total_units"),
                "t_total": scm_rec.get("t_total"),
                "t_pre": scm_rec.get("t_pre"),
                "t_post": scm_rec.get("t_post"),
                "intervention_index": scm_rec.get("intervention_index"),
                "intervention_label": scm_rec.get("intervention_label"),
                "att_scm": scm_rec.get("att_scm"),
                "rmspe_pre": scm_rec.get("rmspe_pre"),
                "rmspe_post": scm_rec.get("rmspe_post"),
                "rmspe_ratio": scm_rec.get("rmspe_ratio"),
                "placebo_rank": scm_rec.get("placebo_rank"),
                "p_placebo": scm_rec.get("p_placebo"),
                "p_placebo_formatted": scm_rec.get("p_placebo_formatted"),
                "convex_hull_passed": scm_rec.get("convex_hull_passed"),
                "pre_fit_passed": scm_rec.get("pre_fit_passed"),
                "placebo_significant": scm_rec.get("placebo_significant"),
                "scm_valid_passed": scm_rec.get("scm_valid_passed"),
                "active_donor_count": scm_rec.get("active_donor_count"),
                "max_donor_weight": scm_rec.get("max_donor_weight"),
                "donor_weights": list(scm_rec.get("donor_weights") or []),
                "donor_weight_rows": deepcopy(scm_rec.get("donor_weight_rows") or []),
                "trajectory": deepcopy(scm_rec.get("trajectory") or []),
                "placebo_units": deepcopy(scm_rec.get("placebo_units") or []),
                "diagnostics": list(scm_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(scm_rec),
                "summary": scm_rec.get("summary", ""),
            }
            if scm_rec is not None
            else None
        )
    if has_w45:
        out_exhibits["honest_uplift_qini"] = (
            {
                "snapshot_id": uplift_rec["snapshot_id"],
                "method": "honest-uplift-qini",
                "n_valid": uplift_rec.get("n_valid"),
                "n_train": uplift_rec.get("n_train"),
                "n_est": uplift_rec.get("n_est"),
                "split_ratio": uplift_rec.get("split_ratio"),
                "max_leaves": uplift_rec.get("max_leaves"),
                "leaf_count": uplift_rec.get("leaf_count"),
                "min_leaf_per_arm_used": uplift_rec.get("min_leaf_per_arm_used"),
                "cost_threshold": uplift_rec.get("cost_threshold"),
                "honest_split_verified": uplift_rec.get("honest_split_verified"),
                "overall_ate_train": uplift_rec.get("overall_ate_train"),
                "overall_ate_est": uplift_rec.get("overall_ate_est"),
                "se_overall_ate_est": uplift_rec.get("se_overall_ate_est", uplift_rec.get("overall_se_est")),
                "overall_se_est": uplift_rec.get("overall_se_est", uplift_rec.get("se_overall_ate_est")),
                "auuc": uplift_rec.get("auuc"),
                "qini_at_30": uplift_rec.get("qini_at_30"),
                "top30_lift": uplift_rec.get("top30_lift"),
                "targeted_pop_share": uplift_rec.get("targeted_pop_share"),
                "targeted_leaf_count": uplift_rec.get("targeted_leaf_count"),
                "policy_net_value": uplift_rec.get("policy_net_value"),
                "treat_all_net_value": uplift_rec.get("treat_all_net_value"),
                "policy_gain_over_treat_all": uplift_rec.get("policy_gain_over_treat_all"),
                "leaves": deepcopy(uplift_rec.get("leaves") or []),
                "qini_curve": deepcopy(uplift_rec.get("qini_curve") or []),
                "uplift_valid_passed": uplift_rec.get("uplift_valid_passed"),
                "honest_uplift_passed": uplift_rec.get("honest_uplift_passed", uplift_rec.get("uplift_valid_passed")),
                "diagnostics": list(uplift_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(uplift_rec),
                "summary": uplift_rec.get("summary", ""),
            }
            if uplift_rec is not None
            else None
        )
        out_exhibits["conjoint_partworth_wtp"] = (
            {
                "snapshot_id": conjoint_pw_rec["snapshot_id"],
                "method": "conjoint-wtp",
                "n_valid": conjoint_pw_rec.get("n_valid"),
                "parameter_count": conjoint_pw_rec.get("parameter_count"),
                "df_residual": conjoint_pw_rec.get("df_residual"),
                "se_mode": conjoint_pw_rec.get("se_mode"),
                "r_squared": conjoint_pw_rec.get("r_squared"),
                "adj_r_squared": conjoint_pw_rec.get("adj_r_squared"),
                "currency_unit": conjoint_pw_rec.get("currency_unit"),
                "mean_price": conjoint_pw_rec.get("mean_price"),
                "min_price": conjoint_pw_rec.get("min_price"),
                "max_price": conjoint_pw_rec.get("max_price"),
                "price_slope": conjoint_pw_rec.get("price_slope"),
                "se_price_slope": conjoint_pw_rec.get("se_price_slope"),
                "p_price_slope": conjoint_pw_rec.get("p_price_slope"),
                "price_slope_valid": conjoint_pw_rec.get("price_slope_valid"),
                "wtp_valid": conjoint_pw_rec.get("wtp_valid"),
                "ri_sum_pct": conjoint_pw_rec.get("ri_sum_pct"),
                "conjoint_wtp_passed": conjoint_pw_rec.get("conjoint_wtp_passed"),
                "attribute_importance": deepcopy(conjoint_pw_rec.get("attribute_importance") or []),
                "relative_importance": deepcopy(conjoint_pw_rec.get("relative_importance") or {}),
                "level_part_worths": deepcopy(conjoint_pw_rec.get("level_part_worths") or []),
                "market_scenarios": deepcopy(conjoint_pw_rec.get("market_scenarios") or []),
                "market_shares": deepcopy(conjoint_pw_rec.get("market_shares") or {}),
                "diagnostics": list(conjoint_pw_rec.get("diagnostics") or []),
                "non_causal_interpretation": _build_specialty_non_causal_interpretation(conjoint_pw_rec),
                "summary": conjoint_pw_rec.get("summary", ""),
            }
            if conjoint_pw_rec is not None
            else None
        )
    return out_exhibits


def run_grand_finals_empirical_suite(
    sandbox: StatisticalSandbox,
    *,
    strata_var: str | None = None,
    yearbook_targets: dict[str, float] | None = None,
    weight_cap: float | None = 3.5,
    predictor: str | None = None,
    mediator: str | None = None,
    outcome: str | None = None,
    covariates: list[str] | None = None,
    binary_outcome: str | None = None,
    predictors: list[str] | None = None,
    positive_code: str | int | None = None,
    kano_pairs: list[dict[str, str]] | None = None,
    kano_coding: str = "auto",
    kano_rq_warn_threshold_pct: float = 15.0,
    fsqca_outcome: str | None = None,
    fsqca_conditions: list[str] | None = None,
    fsqca_anchors: dict[str, tuple[float, float, float]] | None = None,
    fsqca_precalibrated: bool = False,
    fsqca_frequency_cutoff: int = 1,
    fsqca_consistency_cutoff: float = 0.80,
    fsqca_pri_cutoff: float = 0.70,
    fsqca_necessity_cutoff: float = 0.90,
    conjoint_outcome: str | None = None,
    conjoint_attributes: list[str] | None = None,
    conjoint_price_var: str | None = None,
    conjoint_method: str = "auto",
    conjoint_has_optout: bool = True,
    conjoint_cards_per_respondent: int | None = None,
    psm_outcome: str | None = None,
    psm_treatment: str | None = None,
    psm_covariates: list[str] | None = None,
    psm_positive_code: str | int | None = None,
    psm_caliper_sd_mult: float = 0.20,
    psm_with_replacement: bool = False,
    moderation_outcome: str | None = None,
    moderation_predictor: str | None = None,
    moderation_moderator: str | None = None,
    moderation_covariates: list[str] | None = None,
    moderation_cov_type: str = "hc1",
    subgroup_outcome: str | None = None,
    subgroup_predictor: str | None = None,
    subgroup_var: str | None = None,
    subgroup_covariates: list[str] | None = None,
    subgroup_small_sample_threshold: int = 30,
    subgroup_cov_type: str = "hc1",
    did_outcome: str | None = None,
    did_treatment: str | None = None,
    did_time_var: str | None = None,
    did_post_period: float | int | str | None = None,
    did_covariates: list[str] | None = None,
    did_positive_code: str | int | None = None,
    did_cov_type: str = "hc1",
    ordinal_outcome: str | None = None,
    ordinal_predictors: list[str] | None = None,
    ordinal_l2_ridge: float = 1e-6,
    lpa_indicators: list[str] | None = None,
    lpa_k_min: int = 2,
    lpa_k_max: int = 5,
    lpa_entropy_threshold: float = 0.80,
    lpa_min_class_pct_threshold: float = 5.0,
    psychometric_constructs: dict[str, list[str]] | list[dict[str, Any]] | None = None,
    psychometric_cr_threshold: float = 0.70,
    psychometric_ave_threshold: float = 0.50,
    psychometric_loading_min_threshold: float = 0.50,
    psychometric_htmt_threshold: float = 0.85,
    spatial_outcome: str | None = None,
    spatial_x_coord: str | None = None,
    spatial_y_coord: str | None = None,
    spatial_weight_matrix: list[list[float]] | None = None,
    spatial_group: str | None = None,
    spatial_unit_var: str | None = None,
    spatial_weight_mode: str = "knn",
    spatial_k_neighbors: int = 4,
    spatial_distance_power: float = 1.0,
    spatial_permutations: int = 499,
    spatial_seed: int = 202639,
    oster_outcome: str | None = None,
    oster_predictor: str | None = None,
    oster_controls: list[str] | None = None,
    oster_r_max_multiplier: float = 1.3,
    oster_r_max_override: float | None = None,
    oster_delta_benchmark: float = 1.0,
    oster_delta_threshold: float = 1.0,
    winsorize_outcome: str | None = None,
    winsorize_predictor: str | None = None,
    winsorize_controls: list[str] | None = None,
    winsorize_duration_var: str | None = None,
    winsorize_lower_quantile: float = 0.01,
    winsorize_upper_quantile: float = 0.99,
    winsorize_duration_lower_quantile: float = 0.05,
    winsorize_duration_upper_quantile: float = 0.95,
    raking_margins: list[dict[str, Any]] | dict[str, dict[str, float]] | None = None,
    raking_outcome: str | None = None,
    raking_population_source: str = "统计年鉴与人口普查公报基准",
    raking_weight_bounds: tuple[float, float] | list[float] = (0.25, 4.0),
    raking_max_iterations: int = 100,
    raking_tolerance: float = 1e-7,
    aipw_outcome: str | None = None,
    aipw_treatment: str | None = None,
    aipw_covariates: list[str] | None = None,
    aipw_positive_code: str | int | None = None,
    aipw_propensity_bounds: tuple[float, float] | list[float] = (0.05, 0.95),
    aipw_overlap_mode: str = "clamp",
    fdr_hypotheses: list[dict[str, Any]] | None = None,
    fdr_variables: list[str] | None = None,
    fdr_alpha: float = 0.05,
    fdr_storey_lambda: float = 0.50,
    fdr_pi0_bounds: tuple[float, float] | list[float] = (0.05, 1.0),
    fdr_family_label: str = "",
    triangulation_links: list[dict[str, Any]] | None = None,
    triangulation_cohens_kappa: float | None = None,
    triangulation_coder_a: list[str | int] | None = None,
    triangulation_coder_b: list[str | int] | None = None,
    triangulation_holdout_count: int = 3,
    triangulation_new_codes: int = 0,
    triangulation_alpha: float = 0.05,
    triangulation_core_theme: str = "",
    triangulation_outcome_name: str = "核心行为意愿指标",
    rdd_outcome: str | None = None,
    rdd_running_var: str | None = None,
    rdd_cutoff: float | None = None,
    rdd_bandwidth: float | None = None,
    rdd_kernel: str = "triangular",
    rdd_se_type: str = "HC1",
    rdd_treatment_above_cutoff: bool = True,
    rdd_alpha: float = 0.05,
    ebal_outcome: str | None = None,
    ebal_treatment: str | None = None,
    ebal_covariates: list[str] | None = None,
    ebal_positive_code: str | int | None = None,
    ebal_moment_order: int = 1,
    ebal_max_weight_ratio: float = 10.0,
    ebal_trim_extreme_weights: bool = True,
    ebal_alpha: float = 0.05,
    fourway_outcome: str | None = None,
    fourway_treatment: str | None = None,
    fourway_mediator: str | None = None,
    fourway_covariates: list[str] | None = None,
    fourway_x0: float | None = None,
    fourway_x1: float | None = None,
    fourway_m_star: float | None = None,
    fourway_se_type: str = "HC1",
    fourway_alpha: float = 0.05,
    scm_outcome: str | None = None,
    scm_unit_var: str | None = None,
    scm_time_var: str | None = None,
    scm_treated_unit: str | int | None = None,
    scm_intervention_time: float | int | str | None = None,
    scm_treated_series: list[float] | None = None,
    scm_donor_matrix: list[list[float]] | None = None,
    scm_donor_names: list[str] | None = None,
    scm_time_labels: list[str | int | float] | None = None,
    scm_intervention_index: int | None = None,
    scm_treated_unit_name: str = "处理地区",
    scm_run_placebo: bool = True,
    scm_alpha: float = 0.10,
    uplift_outcome: str | None = None,
    uplift_treatment: str | None = None,
    uplift_features: list[str] | None = None,
    uplift_split_ratio: float = 0.50,
    uplift_max_leaves: int = 4,
    uplift_min_leaf_per_arm: int = 4,
    uplift_cost_threshold: float = 0.0,
    uplift_alpha: float = 0.05,
    conjoint_pw_outcome: str | None = None,
    conjoint_pw_attributes: list[str | dict[str, Any]] | None = None,
    conjoint_pw_price: str | None = None,
    conjoint_pw_scenarios: list[dict[str, Any]] | None = None,
    conjoint_pw_se_type: str = "HC1",
    conjoint_pw_currency_unit: str = "元",
    conjoint_pw_alpha: float = 0.05,
    bootstrap_samples: int = 1000,
    cv_folds: int = 5,
    seed: int = 42,
) -> dict[str, Any]:
    """Execute any requested Grand-Finals, Champion specialty, and Mechanism models on a fenced StatisticalSandbox."""
    executed_snapshots: list[str] = []
    if strata_var and yearbook_targets:
        r_ps = sandbox.run_post_stratification_audit(
            strata_var=strata_var,
            yearbook_targets=yearbook_targets,
            weight_cap=weight_cap,
        )
        executed_snapshots.append(str(r_ps.data["snapshot_id"]))
    if predictor and mediator and outcome:
        r_med = sandbox.run_bootstrap_mediation_analysis(
            predictor=predictor,
            mediator=mediator,
            outcome=outcome,
            covariates=covariates,
            bootstrap_samples=bootstrap_samples,
            seed=seed,
        )
        executed_snapshots.append(str(r_med.data["snapshot_id"]))
    if binary_outcome and predictors:
        r_pk = sandbox.run_multimodel_pk_benchmark(
            outcome=binary_outcome,
            predictors=predictors,
            positive_code=positive_code,
            cv_folds=cv_folds,
            seed=seed,
        )
        executed_snapshots.append(str(r_pk.data["snapshot_id"]))
    if kano_pairs:
        r_kano = sandbox.run_kano_demand_analysis(
            kano_pairs,
            coding=kano_coding,
            rq_warn_threshold_pct=kano_rq_warn_threshold_pct,
        )
        executed_snapshots.append(str(r_kano.data["snapshot_id"]))
    if fsqca_outcome and fsqca_conditions:
        r_fsqca = sandbox.run_fsqca_configuration_analysis(
            fsqca_outcome,
            fsqca_conditions,
            anchors=fsqca_anchors,
            precalibrated=fsqca_precalibrated,
            frequency_cutoff=fsqca_frequency_cutoff,
            consistency_cutoff=fsqca_consistency_cutoff,
            pri_cutoff=fsqca_pri_cutoff,
            necessity_cutoff=fsqca_necessity_cutoff,
        )
        executed_snapshots.append(str(r_fsqca.data["snapshot_id"]))
    if conjoint_outcome and conjoint_attributes and conjoint_price_var:
        r_cj = sandbox.run_conjoint_wtp_analysis(
            conjoint_outcome,
            conjoint_attributes,
            conjoint_price_var,
            method=conjoint_method,
            has_optout=conjoint_has_optout,
            cards_per_respondent=conjoint_cards_per_respondent,
        )
        executed_snapshots.append(str(r_cj.data["snapshot_id"]))
    if psm_outcome and psm_treatment and psm_covariates:
        r_psm = sandbox.run_psm_balance_analysis(
            psm_outcome,
            psm_treatment,
            psm_covariates,
            positive_treatment_code=psm_positive_code,
            caliper_sd_mult=psm_caliper_sd_mult,
            with_replacement=psm_with_replacement,
        )
        executed_snapshots.append(str(r_psm.data["snapshot_id"]))
    if moderation_outcome and moderation_predictor and moderation_moderator:
        r_mod = sandbox.compute_moderated_simple_slopes(
            moderation_outcome,
            moderation_predictor,
            moderation_moderator,
            moderation_covariates,
            cov_type=moderation_cov_type,
        )
        executed_snapshots.append(str(r_mod.data["snapshot_id"]))
    if subgroup_outcome and subgroup_predictor and subgroup_var:
        r_sub = sandbox.compute_subgroup_heterogeneity(
            subgroup_outcome,
            subgroup_predictor,
            subgroup_var,
            subgroup_covariates,
            small_sample_threshold=subgroup_small_sample_threshold,
            cov_type=subgroup_cov_type,
        )
        executed_snapshots.append(str(r_sub.data["snapshot_id"]))
    if did_outcome and did_treatment and did_time_var:
        r_did = sandbox.compute_did_parallel_trend(
            did_outcome,
            did_treatment,
            did_time_var,
            post_period=did_post_period,
            covariates=did_covariates,
            positive_treatment_code=did_positive_code,
            cov_type=did_cov_type,
        )
        executed_snapshots.append(str(r_did.data["snapshot_id"]))
    if ordinal_outcome and ordinal_predictors:
        r_ord = sandbox.compute_ordinal_parallel_check(
            ordinal_outcome,
            ordinal_predictors,
            l2_ridge=ordinal_l2_ridge,
        )
        executed_snapshots.append(str(r_ord.data["snapshot_id"]))
    if lpa_indicators:
        r_lpa = sandbox.compute_latent_profile_selection(
            lpa_indicators,
            k_min=lpa_k_min,
            k_max=lpa_k_max,
            entropy_threshold=lpa_entropy_threshold,
            min_class_pct_threshold=lpa_min_class_pct_threshold,
            seed=seed,
        )
        executed_snapshots.append(str(r_lpa.data["snapshot_id"]))
    if psychometric_constructs:
        r_psy = sandbox.compute_measurement_validity_fornell_larcker(
            psychometric_constructs,
            cr_threshold=psychometric_cr_threshold,
            ave_threshold=psychometric_ave_threshold,
            loading_min_threshold=psychometric_loading_min_threshold,
            htmt_threshold=psychometric_htmt_threshold,
        )
        executed_snapshots.append(str(r_psy.data["snapshot_id"]))
    if spatial_outcome and (
        (spatial_x_coord and spatial_y_coord)
        or (isinstance(spatial_weight_matrix, list) and len(spatial_weight_matrix) > 0)
        or spatial_group
    ):
        r_spa = sandbox.compute_spatial_morans_i(
            spatial_outcome,
            x_coord=spatial_x_coord,
            y_coord=spatial_y_coord,
            weight_matrix=spatial_weight_matrix,
            spatial_group=spatial_group,
            unit_var=spatial_unit_var,
            weight_mode=spatial_weight_mode,
            k_neighbors=spatial_k_neighbors,
            distance_power=spatial_distance_power,
            permutations=spatial_permutations,
            seed=spatial_seed,
        )
        executed_snapshots.append(str(r_spa.data["snapshot_id"]))
    if oster_outcome and oster_predictor and oster_controls:
        r_ost = sandbox.compute_oster_sensitivity_bounds(
            oster_outcome,
            oster_predictor,
            oster_controls,
            r_max_multiplier=oster_r_max_multiplier,
            r_max_override=oster_r_max_override,
            delta_benchmark=oster_delta_benchmark,
            delta_threshold=oster_delta_threshold,
        )
        executed_snapshots.append(str(r_ost.data["snapshot_id"]))
    if winsorize_outcome and winsorize_predictor:
        r_win = sandbox.compute_winsorize_robustness_matrix(
            winsorize_outcome,
            winsorize_predictor,
            winsorize_controls,
            duration_var=winsorize_duration_var,
            winsorize_lower_quantile=winsorize_lower_quantile,
            winsorize_upper_quantile=winsorize_upper_quantile,
            duration_lower_quantile=winsorize_duration_lower_quantile,
            duration_upper_quantile=winsorize_duration_upper_quantile,
        )
        executed_snapshots.append(str(r_win.data["snapshot_id"]))
    if raking_margins:
        r_rak = sandbox.compute_raking_post_stratification(
            raking_margins,
            outcome=raking_outcome,
            population_source=raking_population_source,
            weight_bounds=raking_weight_bounds,
            max_iterations=raking_max_iterations,
            tolerance=raking_tolerance,
        )
        executed_snapshots.append(str(r_rak.data["snapshot_id"]))
    if aipw_outcome and aipw_treatment and aipw_covariates:
        r_aipw = sandbox.compute_doubly_robust_aipw(
            aipw_outcome,
            aipw_treatment,
            aipw_covariates,
            positive_treatment_code=aipw_positive_code,
            propensity_bounds=aipw_propensity_bounds,
            overlap_mode=aipw_overlap_mode,
        )
        executed_snapshots.append(str(r_aipw.data["snapshot_id"]))
    if fdr_hypotheses is not None or fdr_variables:
        r_fdr = sandbox.compute_multi_hypothesis_fdr_control(
            fdr_hypotheses,
            variables=fdr_variables,
            alpha=fdr_alpha,
            storey_lambda=fdr_storey_lambda,
            pi0_bounds=fdr_pi0_bounds,
            family_label=fdr_family_label,
        )
        executed_snapshots.append(str(r_fdr.data["snapshot_id"]))
    if triangulation_links:
        r_tri = sandbox.compute_mixed_methods_triangulation(
            triangulation_links,
            cohens_kappa=triangulation_cohens_kappa,
            coder_a_ratings=triangulation_coder_a,
            coder_b_ratings=triangulation_coder_b,
            saturation_holdout_count=triangulation_holdout_count,
            saturation_new_codes=triangulation_new_codes,
            alpha=triangulation_alpha,
            selective_core_theme=triangulation_core_theme,
            outcome_construct_name=triangulation_outcome_name,
        )
        executed_snapshots.append(str(r_tri.data["snapshot_id"]))
    if rdd_outcome and rdd_running_var is not None and rdd_cutoff is not None:
        r_rdd = sandbox.compute_sharp_rdd_local_linear(
            rdd_outcome,
            rdd_running_var,
            cutoff=float(rdd_cutoff),
            bandwidth=rdd_bandwidth,
            kernel=rdd_kernel,
            se_type=rdd_se_type,
            treatment_above_cutoff=rdd_treatment_above_cutoff,
            alpha=rdd_alpha,
        )
        executed_snapshots.append(str(r_rdd.data["snapshot_id"]))
    if ebal_outcome and ebal_treatment and ebal_covariates:
        r_ebal = sandbox.compute_entropy_balancing_att(
            ebal_outcome,
            ebal_treatment,
            ebal_covariates,
            positive_treatment_code=ebal_positive_code,
            moment_order=ebal_moment_order,
            max_weight_ratio=ebal_max_weight_ratio,
            trim_extreme_weights=ebal_trim_extreme_weights,
            alpha=ebal_alpha,
        )
        executed_snapshots.append(str(r_ebal.data["snapshot_id"]))
    if fourway_outcome and fourway_treatment and fourway_mediator:
        r_fw = sandbox.compute_vanderweele_four_way_decomposition(
            fourway_outcome,
            fourway_treatment,
            fourway_mediator,
            fourway_covariates,
            x0=fourway_x0,
            x1=fourway_x1,
            m_star=fourway_m_star,
            se_type=fourway_se_type,
            alpha=fourway_alpha,
        )
        executed_snapshots.append(str(r_fw.data["snapshot_id"]))
    has_scm_request = bool(
        (scm_treated_series is not None and scm_donor_matrix is not None and scm_intervention_index is not None)
        or (scm_outcome and scm_unit_var and scm_time_var and scm_treated_unit is not None and scm_intervention_time is not None)
    )
    if has_scm_request:
        r_scm = sandbox.compute_synthetic_control_placebo(
            outcome=scm_outcome,
            unit_var=scm_unit_var,
            time_var=scm_time_var,
            treated_unit=scm_treated_unit,
            intervention_time=scm_intervention_time,
            treated_series=scm_treated_series,
            donor_matrix=scm_donor_matrix,
            donor_names=scm_donor_names,
            time_labels=scm_time_labels,
            intervention_index=scm_intervention_index,
            treated_unit_name=scm_treated_unit_name,
            run_placebo=scm_run_placebo,
            alpha=scm_alpha,
        )
        executed_snapshots.append(str(r_scm.data["snapshot_id"]))
    if uplift_outcome and uplift_treatment and uplift_features:
        r_up = sandbox.compute_honest_policy_tree_uplift(
            uplift_outcome,
            uplift_treatment,
            uplift_features,
            split_ratio=uplift_split_ratio,
            max_leaves=uplift_max_leaves,
            min_leaf_per_arm=uplift_min_leaf_per_arm,
            cost_threshold=uplift_cost_threshold,
            alpha=uplift_alpha,
        )
        executed_snapshots.append(str(r_up.data["snapshot_id"]))
    if conjoint_pw_outcome and conjoint_pw_attributes and conjoint_pw_price:
        r_cjpw = sandbox.compute_conjoint_part_worth_and_wtp(
            conjoint_pw_outcome,
            conjoint_pw_attributes,
            conjoint_pw_price,
            scenarios=conjoint_pw_scenarios,
            se_type=conjoint_pw_se_type,
            currency_unit=conjoint_pw_currency_unit,
            alpha=conjoint_pw_alpha,
        )
        executed_snapshots.append(str(r_cjpw.data["snapshot_id"]))
    return {
        "executed_snapshots": executed_snapshots,
        "exhibits": summarize_grand_finals_exhibits(
            sandbox,
            include_psychometric_spatial=bool(psychometric_constructs or spatial_outcome),
            include_robustness=bool((oster_outcome and oster_predictor) or (winsorize_outcome and winsorize_predictor)),
            include_raking_aipw=bool(raking_margins or (aipw_outcome and aipw_treatment and aipw_covariates)),
            include_fdr_triangulation=bool(fdr_hypotheses is not None or fdr_variables or triangulation_links),
            include_rdd_ebal=bool(
                (rdd_outcome and rdd_running_var is not None and rdd_cutoff is not None)
                or (ebal_outcome and ebal_treatment and ebal_covariates)
            ),
            include_fourway_scm=bool(
                (fourway_outcome and fourway_treatment and fourway_mediator) or has_scm_request
            ),
            include_uplift_conjoint=bool(
                (uplift_outcome and uplift_treatment and uplift_features)
                or (conjoint_pw_outcome and conjoint_pw_attributes and conjoint_pw_price)
            ),
        ),
        "registered_results": export_registered_results(sandbox),
    }


def build_planted_trap_benchmark() -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """Generate the 240-row 4-trap elderly smart-care benchmark dataset (labelled simulated)."""
    title = "银发智守：县域独居与共居老年人智慧助餐及防跌倒守护服务采纳机制调研"
    questions: list[dict[str, Any]] = [
        {
            "id": "q_living",
            "variable": "living_mode",
            "text": "当前居住模式",
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "subgroup",
            "analysis": "moderation",
            "choices": [
                {"code": "solo", "label": "高龄独居/空巢"},
                {"code": "cohabit", "label": "与子女同住/高频代际照料"},
            ],
        },
        {
            "id": "q_region",
            "variable": "region_tier",
            "text": "所在县域区位层级",
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "control",
            "analysis": "crosstab",
            "choices": [
                {"code": "county_center", "label": "县城城区"},
                {"code": "township", "label": "建制乡镇/农村社区"},
            ],
        },
        {
            "id": "q_trust_1",
            "variable": "trust_1",
            "text": "智慧终端界面清晰度与呼救反馈明确感",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
        },
        {
            "id": "q_trust_2",
            "variable": "trust_2",
            "text": "防跌倒监测误报处理与隐私守护信赖感",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
        },
        {
            "id": "q_trust_3",
            "variable": "trust_3",
            "text": "助餐调度准点率与营养适配度感知",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "scale",
            "analysis": "alpha",
        },
        {
            "id": "q_trap",
            "variable": "Q_trap",
            "text": "未反向重编码陷阱题：繁琐绑定流程令我感到抗拒（反向表述）",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": True,
            "required": True,
            "condition": None,
            "purpose": "scale_trap",
            "analysis": "alpha",
        },
        {
            "id": "q_tech_ease",
            "variable": "tech_ease",
            "text": "语音交互及免操作适老化易用度评分",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "极低",
            "maxLabel": "极高",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "predictor",
            "analysis": "regression",
        },
        {
            "id": "q_ui_fluency",
            "variable": "ui_fluency",
            "text": "界面流畅与适老触控易达度（与易用度高度共线冗余题）",
            "type": "number",
            "min": 1,
            "max": 5,
            "required": True,
            "condition": None,
            "purpose": "predictor_collinear",
            "analysis": "regression",
        },
        {
            "id": "q_subsidy",
            "variable": "subsidy_support",
            "text": "县域财政/村社助餐补贴覆盖感",
            "type": "likert",
            "min": 1,
            "max": 5,
            "minLabel": "极弱",
            "maxLabel": "极强",
            "reverse": False,
            "required": True,
            "condition": None,
            "purpose": "predictor",
            "analysis": "regression",
        },
        {
            "id": "q_adopt",
            "variable": "adopt_intention",
            "text": "未来6个月持续采纳智慧助餐与守护服务意愿",
            "type": "number",
            "min": 1,
            "max": 5,
            "required": True,
            "condition": None,
            "purpose": "outcome",
            "analysis": "regression",
        },
        {
            "id": "q_renew",
            "variable": "renew_tier",
            "text": "是否愿意转化为付费高阶续费用户",
            "type": "single",
            "required": True,
            "condition": None,
            "purpose": "binary_outcome",
            "analysis": "logit",
            "choices": [
                {"code": "0", "label": "暂不续费"},
                {"code": "1", "label": "高阶续费"},
            ],
        },
        {
            "id": "q_open",
            "variable": "open_feedback",
            "text": "开放题：最希望改善的助餐或呼救环节",
            "type": "text",
            "required": False,
            "condition": None,
            "purpose": "open_text",
            "analysis": "withheld",
        },
    ]

    rng = random.Random(20261123)
    rows: list[dict[str, Any]] = []
    vis_all = {q["id"]: True for q in questions}

    def clamp_likert(val: float, lo: float = 1.0, hi: float = 5.0) -> int:
        return int(max(lo, min(hi, round(val))))

    # 14 planted straightliners (Trap 1)
    for i in range(14):
        rows.append({
            "answers": {
                "q_living": "solo" if i % 2 == 0 else "cohabit",
                "q_region": "county_center" if i % 2 == 0 else "township",
                "q_trust_1": 3,
                "q_trust_2": 3,
                "q_trust_3": 3,
                "q_trap": 3,
                "q_tech_ease": 3,
                "q_ui_fluency": 3.0,
                "q_subsidy": 3,
                "q_adopt": 3.0,
                "q_renew": "0",
                "q_open": "隐私文本占位符不应进入模型",
            },
            "visibility": dict(vis_all),
        })

    # 226 realistic respondents with Traps 2, 3, and 4
    for i in range(226):
        living = "solo" if i < 113 else "cohabit"
        region = "township" if (i % 3 != 0) else "county_center"
        base_perc = 1.4 + (i % 9) * 0.42 + rng.gauss(0.0, 0.25)
        t1 = clamp_likert(base_perc + rng.gauss(0.0, 0.35))
        t2 = clamp_likert(base_perc + rng.gauss(0.0, 0.35))
        t3 = clamp_likert(base_perc + rng.gauss(0.0, 0.35))
        # Trap 2: Unreversed negative correlation toxic item
        q_trap = clamp_likert(6.0 - ((t1 + t2 + t3) / 3.0) + rng.gauss(0.0, 0.3))
        ease = clamp_likert(1.8 + 0.65 * ((t1 + t2 + t3) / 3.0 - 1.5) + rng.gauss(0.0, 0.5))
        # Trap 3: High VIF collinear twin (ui_fluency ~= tech_ease + tiny jitter)
        fluency = round(max(1.0, min(5.0, ease * 0.98 + rng.gauss(0.0, 0.09))), 2)
        subsidy = clamp_likert(3.0 + rng.gauss(0.0, 1.05))
        if len({t1, t2, t3, q_trap, ease, subsidy}) <= 1:
            subsidy = 4 if subsidy == 3 else 3
        latent_perc = (t1 + t2 + t3) / 3.0

        # Trap 4: True Simpson's Paradox across living_mode!
        if living == "cohabit":
            adopt = 1.35 + 0.72 * latent_perc + 0.25 * ease + 0.12 * subsidy + rng.gauss(0.0, 0.28)
        else:
            adopt = 4.65 - 0.68 * latent_perc + 0.28 * subsidy + 0.18 * ease + rng.gauss(0.0, 0.28)
        adopt_val = round(max(1.0, min(5.0, adopt)), 2)

        # Quasi-complete separation threshold on renew_tier when construct >= 3.6 and cohabit
        renew = "1" if (latent_perc >= 3.65 and living == "cohabit") else ("1" if (adopt_val >= 4.45 and subsidy >= 4) else "0")

        rows.append({
            "answers": {
                "q_living": living,
                "q_region": region,
                "q_trust_1": t1,
                "q_trust_2": t2,
                "q_trust_3": t3,
                "q_trap": q_trap,
                "q_tech_ease": ease,
                "q_ui_fluency": fluency,
                "q_subsidy": subsidy,
                "q_adopt": adopt_val,
                "q_renew": renew,
                "q_open": f"受访者保密建议#{i}",
            },
            "visibility": dict(vis_all),
        })

    return title, questions, rows


def _finding_for_review(sandbox: StatisticalSandbox, data_summary_payload: dict[str, Any]) -> tuple[dict, list[dict]]:
    available = {
        rec["snapshot_id"]: rec for rec in sandbox.receipts
        if rec.get("snapshot_id") and sandbox.is_current_receipt(rec)
        and rec.get("n_effective", 0) > 0
    }
    requested = data_summary_payload.get("snapshot_ids")
    referenced = isinstance(requested, list) and bool(requested) and all(
        isinstance(sid, str) and sid in available for sid in requested
    )
    if referenced:
        receipts = [available[sid] for sid in dict.fromkeys(requested)]
    elif requested:
        # An explicit outdated or malformed citation cannot be replaced with unrelated evidence.
        receipts = []
    else:
        # Select one result to summarize in its own words; do not attach an uncited model narrative.
        receipts = [next(reversed(available.values()))] if available else []
    reversal_receipt = next((
        rec for rec in receipts if rec.get("operator") == "scan_subgroup_heterogeneity" and rec.get("reversals")
    ), None)

    cleaned_n = len(sandbox.active_rows)
    honesty = _summarize_receipts_honesty(receipts, cleaned_n)
    default_scope = "所有定量发现仅对已清洗样本在受控横断口径下成立，外推前须经历小规模对照试点验证。"
    raw_summary = str(data_summary_payload.get("summary") or "").strip() if referenced else ""
    states_small_null = False

    if reversal_receipt is not None:
        headline = reversal_receipt["summary"]
        paradox_detail = "全样本和各组斜率分别估计。组内检验只比较各自斜率与零的差异。"
        scope_boundary = "这是当前样本的分层关联。比较组间斜率差异还需要单独检验交互项；行动效果需另行验证。"
        if honesty["special_warnings"]:
            scope_boundary += f"专项边界告警：{', '.join(honesty['special_warnings'])}。"
    elif honesty["is_small_sample_null"]:
        states_small_null = (
            bool(raw_summary)
            and ("小样本" in raw_summary or f"n={cleaned_n}" in raw_summary)
            and any(tok in raw_summary for tok in ("未达到", "不显著", "p≥0.05", "未检出稳健主效应", "未支持", "功效不足"))
        )
        headline = (
            raw_summary
            if states_small_null
            else f"小样本（n={cleaned_n}）下已执行的主效应检验未达到统计显著水平（p≥0.05），未支持存在稳健主效应。"
        )
        paradox_detail = f"受限于样本量较小（n={cleaned_n}）与统计功效不足，已执行的主效应检验结果不显著；严禁将不显著解释为“无差异”或对外推广。"
        scope_boundary = f"当前有效样本量不足（n={cleaned_n}<30）且核心检验均不显著，仅可作为探索性先导基线，严禁据此作出因果或政策推广断言。"
    else:
        headline = raw_summary or (str(receipts[0].get("summary") or "请根据结果表补写发现。") if receipts else "尚无可引用的统计结果，待补充分析。")
        detail_parts: list[str] = []
        if honesty["has_ridge"] and honesty["has_pen_logit"]:
            detail_parts.append("主效应回归与二元转化模型已分别经 Ridge 收缩与 L2 惩罚 Logistic 修正。")
        elif honesty["has_ridge"]:
            detail_parts.append("高共线特征已切换 Ridge 收缩估计。")
        elif honesty["has_pen_logit"]:
            detail_parts.append("二元转化模型已针对准完全分离启用 L2 惩罚 Logistic 稳定参数。")
        if honesty["has_scale_purified"]:
            detail_parts.append("量表异常 CITC 题项已完成自主净化并重构构念。")
        if honesty["has_nonparam_fallback"]:
            detail_parts.append("强偏态连续结果已自动降级为非参数检验（Mann-Whitney U / Kruskal-Wallis H）。")
        if honesty["special_warnings"]:
            detail_parts.append(
                f"针对触发的专项稳健边界预警（{', '.join(honesty['special_warnings'])}），已按对应稳健估计与样本约束规则限定结论口径。"
            )
        paradox_detail = (
            "".join(detail_parts)
            if detail_parts
            else "解释限于列出的样本与统计结果。" if receipts else "请提供当前研究问题对应的结果表、样本口径和计算记录。"
        )
        scope_boundary = (
            f"已触发专项边界告警（{', '.join(honesty['special_warnings'])}），相关因果/试验/合并结论严格受限于当前识别假设与删失/异质性边界，禁止无条件外推。"
            if honesty["special_warnings"]
            else default_scope
        )

    mechanism_text = (
        headline
        if reversal_receipt is not None or (honesty["is_small_sample_null"] and not states_small_null)
        else (raw_summary or headline)
    )

    return {
        "headline": clean_outbound_text(headline),
        "mechanism": clean_outbound_text(mechanism_text),
        "paradoxDetail": clean_outbound_text(paradox_detail),
        "scopeBoundary": clean_outbound_text(scope_boundary),
        "supportingSnapshots": [rec["snapshot_id"] for rec in receipts],
    }, receipts
