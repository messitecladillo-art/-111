"""Autonomous research action recommendation synthesis and specialty non-causal result export."""

from __future__ import annotations

from copy import deepcopy
import math
import re
from typing import Any

from application.services.autonomous_diagnostics import (
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    RDD_EBAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP,
)
from multi_agent.statistical_isa import StatisticalSandbox, _fmt_p


_ACTION_BANNED_CLICHES = (
    "赋能",
    "抓手",
    "闭环",
    "全方位",
    "多措并举",
    "形成合力",
    "生态圈",
    "组合拳",
)


def _clean_action_token(raw: Any, max_len: int = 36) -> str:
    txt = re.sub(r"[【】「」『』\[\]]", "", str(raw or "")).strip()
    txt = re.sub(r"（[^）]{10,}）|\([^)]{10,}\)", "", txt).strip()
    for bad in _ACTION_BANNED_CLICHES:
        txt = txt.replace(bad, "")
    return (txt[:max_len].strip(" ，。；：、") or "核心服务指标")


def _pilot_measure(sandbox: StatisticalSandbox, variable: str, goal: str) -> str:
    question = next((q for q in sandbox.questions if q.get("variable") == variable), {})
    title = str(question.get("text") or variable)
    metric_name = re.split(r"[（(]", title, maxsplit=1)[0].strip()
    # Apply a direction only if the goal explicitly names this outcome.
    for verb in ("缩短", "减少", "降低", "提高", "增加", "提升"):
        if any(verb + name in goal for name in (metric_name, variable) if name):
            return f"试点前后记录“{title}”的基线和变化，核对能否达到“{verb}{metric_name}”的目标。"
    return f"试点前后按相同口径记录“{title}”的基线及其变化，由团队确认期望方向与可接受幅度。"


def synthesize_national_award_recommendations(
    sandbox: StatisticalSandbox,
    *,
    geography: str = "",
    goal: str = "",
    is_small_sample_null: bool = False,
) -> dict[str, Any]:
    """Synthesize National-Award 4-element recommendations (KPI + ROI + Stop-Loss) while strictly isolating p >= 0.05 variables."""
    valid_snaps = {str(r["snapshot_id"]) for r in sandbox.receipts if r.get("snapshot_id") and sandbox.is_current_receipt(r)}
    latest_lin: dict[str, dict[str, Any]] = {}
    latest_logit: dict[str, dict[str, Any]] = {}
    latest_group: dict[tuple[str, str], dict[str, Any]] = {}
    latest_causal: dict[tuple[str, str], dict[str, Any]] = {}
    subgroup_reversals: list[tuple[str, dict[str, Any], dict[str, Any]]] = []

    for rec in sandbox.receipts:
        op = str(rec.get("operator") or "")
        snap_id = str(rec.get("snapshot_id") or "")
        if not snap_id or snap_id not in valid_snaps:
            continue
        params = rec.get("params") if isinstance(rec.get("params"), dict) else {}
        diags = [str(d) for d in (rec.get("diagnostics") or [])]

        if op == "fit_linear_regression":
            out_var = str(params.get("outcome") or "")
            if out_var:
                latest_lin[out_var] = rec
        elif op == "fit_logistic_regression":
            out_var = str(params.get("outcome") or "")
            if out_var and "SEPARATION_DETECTED:UNPENALIZED_LOGIT_UNSTABLE" not in diags:
                latest_logit[out_var] = rec
        elif op == "scan_subgroup_heterogeneity":
            for rev in (rec.get("reversals") or []):
                if isinstance(rev, dict):
                    subgroup_reversals.append((snap_id, params, rev))
        elif op == "test_group_difference":
            out_var = str(params.get("outcome") or "")
            grp_var = str(params.get("group_var") or "")
            if out_var and grp_var:
                latest_group[(out_var, grp_var)] = rec
        elif op in (
            "estimate_staggered_did_att",
            "compute_did_parallel_trend",
            "estimate_rdd_sharp_local",
            "run_psm_balance_att",
            "run_psm_balance_analysis",
            "estimate_iv_2sls",
            "run_ab_sequential_test",
        ):
            fatal = (
                "WEAK_INSTRUMENT_F_LT_10",
                "AB_SRM_DETECTED_P_LT_001",
                "AB_GUARDRAIL_DEGRADATION",
                "RDD_DENSITY_MANIPULATION_WARNING",
                "PSM_SEVERE_IMBALANCE_SMD_GT_020",
                "DID_PARALLEL_TREND_VIOLATED_P_LT_005",
                "DID_PLACEBO_TEST_FAILED_P_LT_005",
            )
            if not any(f in diags for f in fatal):
                out_var = str(params.get("outcome") or "")
                fac_var = str(
                    params.get("treatment")
                    or params.get("running_var")
                    or params.get("cohort_var")
                    or op
                )
                latest_causal[(op, f"{out_var}:{fac_var}")] = rec

    isolated_nonsig: list[dict[str, Any]] = []
    isolated_seen: set[tuple[str, str, str]] = set()
    sig_candidates: list[dict[str, Any]] = []
    reversal_vars: set[str] = set()

    def _safe_label(v_code: str) -> str:
        try:
            return _clean_action_token(sandbox._var_label(v_code), 28)
        except Exception:
            return _clean_action_token(v_code, 28)

    def _record_isolated(
        *,
        var_code: str,
        out_code: str,
        op_name: str,
        snap_id: str,
        est_val: float | None,
        p_val: float,
    ) -> None:
        dedup_key = (var_code, out_code, op_name)
        if dedup_key in isolated_seen:
            return
        isolated_seen.add(dedup_key)
        v_lbl = _safe_label(var_code)
        o_lbl = _safe_label(out_code)
        p_txt = _fmt_p(p_val)
        isolated_nonsig.append({
            "variable": var_code,
            "label": v_lbl,
            "outcome": out_code,
            "operator": op_name,
            "snapshot_id": snap_id,
            "estimate": est_val,
            "p_value": round(float(p_val), 6),
            "formatted_p": p_txt,
            "decision": "isolated_no_action_lever",
            "isolation_reason": (
                f"变量“{v_lbl}”对“{o_lbl}”的检验结果未达 0.05 显著性门槛（{p_txt}，快照 {snap_id}），"
                "按实证审慎原则硬性隔离，禁止据此延伸任何干预条款。"
            ),
        })

    # 1. Opposite within-stratum slopes (both strata p < 0.05)
    seen_reversals: set[tuple[str, str, str]] = set()
    for snap_id, params, rev in subgroup_reversals:
        mod_code = str(rev.get("moderator") or "")
        pred_code = str(params.get("predictor") or "")
        out_code = str(params.get("outcome") or "")
        pos = rev.get("positive_stratum") if isinstance(rev.get("positive_stratum"), dict) else {}
        neg = rev.get("negative_stratum") if isinstance(rev.get("negative_stratum"), dict) else {}
        pos_p = pos.get("p")
        neg_p = neg.get("p")
        if (
            not mod_code
            or pos_p is None
            or neg_p is None
            or float(pos_p) >= 0.05
            or float(neg_p) >= 0.05
            or (pred_code, mod_code, out_code) in seen_reversals
        ):
            continue
        seen_reversals.add((pred_code, mod_code, out_code))
        if pred_code:
            reversal_vars.add(pred_code)
        reversal_vars.add(mod_code)
        sig_candidates.append({
            "kind": "subgroup_reversal",
            "priority": 0,
            "strength": abs(float(pos.get("slope") or 0.0)) + abs(float(neg.get("slope") or 0.0)),
            "var_code": f"{pred_code}×{mod_code}" if pred_code else mod_code,
            "base_vars": {v for v in (pred_code, mod_code) if v},
            "var_label": f"{_safe_label(pred_code)}×{_safe_label(mod_code)}" if pred_code else _safe_label(mod_code),
            "out_code": out_code,
            "out_label": _safe_label(out_code),
            "snap_id": snap_id,
            "p_val": max(float(pos_p), float(neg_p)),
            "pos_group": _clean_action_token(pos.get("group"), 20),
            "pos_slope": pos.get("slope"),
            "pos_p": float(pos_p),
            "neg_group": _clean_action_token(neg.get("group"), 20),
            "neg_slope": neg.get("slope"),
            "neg_p": float(neg_p),
            "mod_label": _safe_label(mod_code),
        })

    # 2. Latest linear regressions (strictly partition p < 0.05 vs p >= 0.05)
    for out_code, rec in latest_lin.items():
        snap_id = str(rec["snapshot_id"])
        preds = list((rec.get("params") or {}).get("predictors") or [])
        tbl_rows = list(((rec.get("table") or {}).get("rows") or []))[1:]
        for var_code, row in zip(preds, tbl_rows):
            if not isinstance(row, list) or len(row) < 6:
                continue
            b_val = float(row[1]) if isinstance(row[1], (int, float)) else None
            beta_val = float(row[3]) if isinstance(row[3], (int, float)) else 0.0
            p_raw = row[5]
            if not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)):
                continue
            p_val = float(p_raw)
            if p_val >= 0.05:
                _record_isolated(
                    var_code=str(var_code),
                    out_code=out_code,
                    op_name="fit_linear_regression",
                    snap_id=snap_id,
                    est_val=b_val,
                    p_val=p_val,
                )
            elif b_val is not None:
                sig_candidates.append({
                    "kind": "linear",
                    "priority": 1,
                    "strength": abs(beta_val) if abs(beta_val) > 1e-6 else abs(b_val),
                    "var_code": str(var_code),
                    "base_vars": {str(var_code)},
                    "var_label": _safe_label(str(var_code)),
                    "out_code": out_code,
                    "out_label": _safe_label(out_code),
                    "snap_id": snap_id,
                    "p_val": p_val,
                    "b_val": b_val,
                    "beta_val": beta_val,
                })

    # 3. Latest logistic regressions (strictly partition p < 0.05 vs p >= 0.05)
    for out_code, rec in latest_logit.items():
        snap_id = str(rec["snapshot_id"])
        preds = list((rec.get("params") or {}).get("predictors") or [])
        tbl_rows = list(((rec.get("table") or {}).get("rows") or []))[1:]
        for var_code, row in zip(preds, tbl_rows):
            if not isinstance(row, list) or len(row) < 7:
                continue
            b_val = float(row[1]) if isinstance(row[1], (int, float)) else None
            or_val = float(row[3]) if isinstance(row[3], (int, float)) else 1.0
            p_raw = row[6]
            if not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)):
                continue
            p_val = float(p_raw)
            if p_val >= 0.05:
                _record_isolated(
                    var_code=str(var_code),
                    out_code=out_code,
                    op_name="fit_logistic_regression",
                    snap_id=snap_id,
                    est_val=or_val,
                    p_val=p_val,
                )
            elif b_val is not None:
                sig_candidates.append({
                    "kind": "logistic",
                    "priority": 2,
                    "strength": abs(b_val),
                    "var_code": str(var_code),
                    "base_vars": {str(var_code)},
                    "var_label": _safe_label(str(var_code)),
                    "out_code": out_code,
                    "out_label": _safe_label(out_code),
                    "snap_id": snap_id,
                    "p_val": p_val,
                    "b_val": b_val,
                    "or_val": or_val,
                })

    # 4. Causal & group difference tests (fill when p >= 0.05 isolated or when no regression candidate covers factor)
    covered_vars = {v for c in sig_candidates for v in c["base_vars"]}
    for (_op_key, _pair_key), rec in latest_causal.items():
        snap_id = str(rec["snapshot_id"])
        op_name = str(rec["operator"])
        params = rec.get("params") or {}
        out_code = str(params.get("outcome") or "核心结果")
        fac_code = str(params.get("treatment") or params.get("running_var") or params.get("cohort_var") or op_name)
        p_raw = rec.get("p_value")
        if p_raw is None:
            for m in (rec.get("metrics") or []):
                if isinstance(m, dict) and "p" in str(m.get("label") or "").lower() and isinstance(m.get("value"), (int, float)):
                    p_raw = m["value"]
                    break
        if not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)):
            continue
        p_val = float(p_raw)
        est_val = next(
            (float(m["value"]) for m in (rec.get("metrics") or []) if isinstance(m, dict) and isinstance(m.get("value"), (int, float))),
            0.25,
        )
        if p_val >= 0.05:
            _record_isolated(
                var_code=fac_code,
                out_code=out_code,
                op_name=op_name,
                snap_id=snap_id,
                est_val=est_val,
                p_val=p_val,
            )
        elif fac_code not in covered_vars:
            covered_vars.add(fac_code)
            sig_candidates.append({
                "kind": "causal",
                "priority": 1,
                "strength": abs(est_val),
                "var_code": fac_code,
                "base_vars": {fac_code},
                "var_label": _safe_label(fac_code),
                "out_code": out_code,
                "out_label": _safe_label(out_code),
                "snap_id": snap_id,
                "p_val": p_val,
                "est_val": est_val,
            })

    for (out_code, grp_code), rec in latest_group.items():
        snap_id = str(rec["snapshot_id"])
        metrics = list(rec.get("metrics") or [])
        diags = [str(d) for d in (rec.get("diagnostics") or [])]
        fisher_m = next((m for m in metrics if isinstance(m, dict) and "Fisher" in str(m.get("label") or "")), None)
        std_p_m = next((m for m in metrics if isinstance(m, dict) and m.get("label") == "p 值"), None)
        chosen_p_m = fisher_m if ("SPARSE_EXPECTED_CELLS" in diags and fisher_m is not None) else (std_p_m or fisher_m)
        if chosen_p_m is None or not isinstance(chosen_p_m.get("value"), (int, float)):
            continue
        p_val = float(chosen_p_m["value"])
        stat_val = float(metrics[0]["value"]) if metrics and isinstance(metrics[0].get("value"), (int, float)) else None
        if p_val >= 0.05:
            _record_isolated(
                var_code=grp_code,
                out_code=out_code,
                op_name="test_group_difference",
                snap_id=snap_id,
                est_val=stat_val,
                p_val=p_val,
            )
        elif grp_code not in covered_vars and not sig_candidates:
            sig_candidates.append({
                "kind": "group",
                "priority": 3,
                "strength": 0.30,
                "var_code": grp_code,
                "base_vars": {grp_code},
                "var_label": _safe_label(grp_code),
                "out_code": out_code,
                "out_label": _safe_label(out_code),
                "snap_id": snap_id,
                "p_val": p_val,
                "est_val": stat_val,
            })

    if is_small_sample_null:
        return {
            "actionable_recommendations": [],
            "isolated_nonsignificant_predictors": isolated_nonsig,
            "supporting_snapshots": [],
            "guardrail_notice": (
                "当前有效样本量不足或全部核心统计检验均未达显著性水平（p>=0.05），"
                "已触发零外推审慎保护，不生成任何推广性干预建议。"
            ),
        }

    # Any variable whose ONLY tested main-effect paths are p >= 0.05 (and not involved in a verified subgroup reversal)
    # is strictly barred from being recommended.
    all_sig_base_vars = {v for c in sig_candidates for v in c["base_vars"]} | reversal_vars
    strictly_nonsig_vars = {
        item["variable"]
        for item in isolated_nonsig
        if item["variable"] not in all_sig_base_vars
    }

    sig_candidates.sort(key=lambda c: (int(c["priority"]), -float(c["strength"]), float(c["p_val"])))

    recommendations: list[dict[str, Any]] = []
    supporting_snaps: list[str] = []
    seen_targets: set[tuple[str, str]] = set()

    for cand in sig_candidates:
        if float(cand["p_val"]) >= 0.05:
            continue
        if any(v in strictly_nonsig_vars for v in cand["base_vars"]):
            continue
        target_pair = (str(cand["var_code"]), str(cand["out_code"]))
        if target_pair in seen_targets:
            continue
        seen_targets.add(target_pair)

        idx = len(recommendations) + 1
        snap_id = str(cand["snap_id"])
        var_label = str(cand["var_label"])
        out_label = str(cand["out_label"])
        p_val = float(cand["p_val"])
        p_fmt = _fmt_p(p_val)
        entity = "由项目团队与实际服务负责人确认的试点执行组"

        if cand["kind"] == "subgroup_reversal":
            empirical_anchor = (
                f"实证断点锚点（快照 {snap_id}）：按“{cand['mod_label']}”分层检验表明，"
                f"“{cand['pos_group']}”组在当前样本中呈正向关联（B={cand['pos_slope']}，{_fmt_p(cand['pos_p'])}），"
                f"而“{cand['neg_group']}”组在当前样本中呈负向关联（B={cand['neg_slope']}，{_fmt_p(cand['neg_p'])}）"
            )
            concrete_action = (
                f"分别在“{cand['neg_group']}”与“{cand['pos_group']}”中访谈并试行可选措施，"
                f"分组记录“{out_label}”变化，再决定是否扩大试点"
            )
        elif cand["kind"] == "linear":
            b_val = float(cand["b_val"])
            beta_val = float(cand["beta_val"])
            dir_txt = "正向关联" if b_val >= 0 else "负向关联"
            empirical_anchor = (
                f"实证断点锚点（快照 {snap_id}）：回归模型证实“{var_label}”对“{out_label}”呈统计显著{dir_txt}"
                f"（B={round(b_val, 4)}，标准化 β={round(beta_val, 4)}，{p_fmt}）"
            )
            concrete_action = f"记录“{var_label}”与“{out_label}”的基线，试点前核实可调整的环节并选定对照条件"
        elif cand["kind"] == "logistic":
            b_val = float(cand["b_val"])
            or_val = float(cand["or_val"])
            empirical_anchor = (
                f"实证断点锚点（快照 {snap_id}）：二元 Logistic 检验表明“{var_label}”与“{out_label}”的发生优势存在显著关联"
                f"（Logit B={round(b_val, 4)}，OR={round(or_val, 3)}，{p_fmt}）"
            )
            concrete_action = f"按“{var_label}”记录各组“{out_label}”的发生率及分母，试点检验候选措施的作用"
        else:
            est_txt = round(float(cand["est_val"]), 4) if cand.get("est_val") is not None else "显著"
            empirical_anchor = (
                f"实证断点锚点（快照 {snap_id}）：组间与准实验估计证实“{var_label}”在“{out_label}”上存在显著差异"
                f"（统计量/效应值={est_txt}，{p_fmt}）"
            )
            concrete_action = (
                f"依据“{var_label}”显著差异特征制定分档资源投放标准，优先向薄弱队列倾斜基层服务频次与履约巡检配额"
            )


        kpi_target = _pilot_measure(sandbox, str(cand["out_code"]), goal)
        roi_constraint = "试点单列新增成本与收益，取得预算和收益口径后再估算 ROI。"
        stoploss_threshold = "止损熔断阈值由负责人依据基线、成本与可承受风险在试点前确认。"
        kpi_and_stoploss = f"{kpi_target}；{roi_constraint}；{stoploss_threshold}。"
        full_statement = (
            f"（{idx}）{empirical_anchor}。建议由{entity}牵头，{concrete_action}。"
            f"分期绩效与风控约束：{kpi_and_stoploss}"
        )

        recommendations.append({
            "recommendation_id": f"rec_{idx}",
            "status": "proposed",
            "target_variable": str(cand["var_code"]),
            "target_label": var_label,
            "outcome_variable": str(cand["out_code"]),
            "snapshot_id": snap_id,
            "p_value": round(p_val, 6),
            "formatted_p": p_fmt,
            "empirical_anchor": empirical_anchor,
            "target_entity": entity,
            "concrete_action": concrete_action,
            "kpi_target": kpi_target,
            "roi_constraint": roi_constraint,
            "stoploss_threshold": stoploss_threshold,
            "quantified_kpi_and_stoploss": kpi_and_stoploss,
            "full_statement": full_statement,
        })
        if snap_id not in supporting_snaps:
            supporting_snaps.append(snap_id)
        if len(recommendations) >= 5:
            break

    guardrail_notice = (
        f"已输出 {len(recommendations)} 项已关联统计结果的候选试点建议；"
        f"同时将 {len(isolated_nonsig)} 项 p>=0.05 非显著路径予以硬性隔离，杜绝无显著依据的对策外推。"
        if recommendations or isolated_nonsig
        else "当前尚未执行参数显著性检验，待完成回归或组间检验后自动生成量化行动方案。"
    )
    return {
        "actionable_recommendations": recommendations,
        "isolated_nonsignificant_predictors": isolated_nonsig,
        "supporting_snapshots": supporting_snaps,
        "guardrail_notice": guardrail_notice,
    }


def _build_specialty_non_causal_interpretation(receipt: dict[str, Any]) -> str:
    """Synthesize pure Chinese non-causal academic interpretation for the 4 Champion specialty models."""
    op = str(receipt.get("operator") or "")
    diags = [str(d) for d in (receipt.get("diagnostics") or [])]
    if op == "run_kano_demand_analysis":
        feats = list(receipt.get("features") or [])
        mean_b = receipt.get("mean_better", 0.0)
        mean_w = receipt.get("mean_abs_worse", 0.0)
        max_rq = receipt.get("max_rq_rate_pct", 0.0)
        top_f = max(feats, key=lambda f: float(f.get("better") or 0.0)) if feats else None
        top_clause = (
            f"首位高增益属性为“{_clean_action_token(top_f.get('feature'), 24)}”（归类 {top_f.get('dominant_category')}，Better={top_f.get('better')}，Worse={top_f.get('worse')}）；"
            if isinstance(top_f, dict)
            else ""
        )
        rq_clause = (
            f"检出可疑与反向作答最高占比 {max_rq}%（≥15.0%），需优先排查正反配对题干歧义；"
            if "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" in diags
            else f"可疑与反向作答占比控制在 {max_rq}%（<15.0%），配对信度稳健；"
        )
        return (
            f"{top_clause}全组均值 Better={mean_b}、|Worse|={mean_w}，{rq_clause}"
            "KANO 五乘五分类仅反映受访者横截面正反向主观态度配对结构，不等同于实际功能上线后的纵向留存净因果弹性。"
        )
    if op == "run_fsqca_configuration_analysis":
        cfgs = list(receipt.get("configurations") or [])
        nec = list(receipt.get("necessary_conditions") or [])
        sol_cons = receipt.get("solution_consistency", 0.0)
        sol_cov = receipt.get("solution_coverage", 0.0)
        nec_txt = f"识别出必要条件 {', '.join(nec)}（一致性≥0.90）；" if nec else "无单一前因构成必要条件（一致性均<0.90）；"
        cfg_txt = (
            f"共获 {len(cfgs)} 条充分条件组态（总体解一致性={sol_cons}，总覆盖度={sol_cov}），呈现殊途同归的多重并发路径；"
            if cfgs
            else "在原始一致性≥0.80 且 PRI≥0.70 双重标准下未检出充分组态；"
        )
        return (
            f"{nec_txt}{cfg_txt}"
            + str(receipt.get("non_causal_note") or "模糊集组态分析仅刻画非对称集合子集关联，不构成单变量线性净因果证明。")
        )
    if op == "run_conjoint_wtp_analysis":
        beta_p = receipt.get("beta_price", 0.0)
        imp_list = list(receipt.get("attribute_importance") or [])
        top_imp = max(imp_list, key=lambda x: float(x.get("importance_pct") or 0.0)) if imp_list else {}
        top_lbl = _clean_action_token(top_imp.get("label"), 24)
        top_pct = top_imp.get("importance_pct", 0.0)
        if "CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY" in diags:
            wtp_txt = f"价格斜率 β_price={beta_p} 呈非负异常，已熔断边际支付意愿换算；"
        else:
            wtp_txt = f"价格斜率 β_price={beta_p} 符合负向需求定律，已按 -β_attr/β_price 折算各水平边际支付意愿；"
        opt_txt = (
            "未配置退出基线（Opt-out），估计结果仅代表受限卡片集内的相对权衡偏好，禁止外推总体绝对购买率。"
            if "CONJOINT_MISSING_OPTOUT_BASELINE" in diags
            else "已纳入退出基线参照，部分价值效用与边际支付意愿仅反映陈述性情境权衡关联，不等同于真实交易净因果转化。"
        )
        return f"相对重要性首位属性为“{top_lbl}”（占比 {top_pct}%，全属性合计 100.0%）；{wtp_txt}{opt_txt}"
    if op == "run_psm_balance_analysis":
        att_v = receipt.get("att", 0.0)
        p_fmt = str(receipt.get("formatted_p") or _fmt_p(receipt.get("p_value")))
        smd_b = receipt.get("max_abs_smd_before", 0.0)
        smd_a = receipt.get("max_abs_smd_after", 0.0)
        cs_pct = receipt.get("common_support_pct", 0.0)
        bal_txt = (
            f"匹配后全部协变量 |SMD| 压降至 {smd_a}（<0.10），可观测混杂达标平衡；"
            if receipt.get("all_covariates_balanced_lt_010")
            else f"匹配后最大 |SMD| 由 {smd_b} 变为 {smd_a}（仍≥0.10），存在残余可观测失衡；"
        )
        return (
            f"0.20×SD 卡尺匹配共同支撑域占比 {cs_pct}%，{bal_txt}"
            f"匹配后平均净差异 ATT={att_v}（{p_fmt}）。"
            + str(receipt.get("unobserved_confounding_note") or "倾向得分匹配仅平衡已观测协变量，无法排除未观测混杂干扰，不构成随机实验因果证明。")
        )
    if op == "compute_moderated_simple_slopes":
        vif_u = receipt.get("max_vif_uncentered", 1.0)
        vif_c = receipt.get("max_vif_centered", 1.0)
        inter = receipt.get("interaction_term") if isinstance(receipt.get("interaction_term"), dict) else {}
        slopes = list(receipt.get("simple_slopes") or [])
        dr2 = receipt.get("delta_r2", 0.0)
        p_inter_fmt = str(inter.get("formatted_p") or _fmt_p(inter.get("p_value")))
        low_s = slopes[0] if len(slopes) >= 1 else {}
        high_s = slopes[2] if len(slopes) >= 3 else {}
        slope_clause = (
            f"低水平(-1 SD)简单斜率={low_s.get('slope')}（{low_s.get('formatted_p', 'p=NA')}），"
            f"高水平(+1 SD)简单斜率={high_s.get('slope')}（{high_s.get('formatted_p', 'p=NA')}）；"
            if low_s and high_s
            else ""
        )
        return (
            f"强制均值中心化将模型最大 VIF 由 {vif_u} 压降至 {vif_c}；"
            f"中心化交互项系数 B={inter.get('b', 0.0)}（{p_inter_fmt}，增量解释方差 ΔR²={dr2}），{slope_clause}"
            + str(receipt.get("non_causal_note") or "均值中心化简单斜率仅刻画条件调节关联差异，不构成横截面观测样本外生因果证明。")
        )
    if op == "compute_subgroup_heterogeneity":
        subs = list(receipt.get("subgroups") or [])
        ov = receipt.get("overall") if isinstance(receipt.get("overall"), dict) else {}
        p_int_fmt = str(receipt.get("formatted_p_interaction") or _fmt_p(receipt.get("p_interaction")))
        i2_v = receipt.get("i2_pct", 0.0)
        small_subs = [str(s.get("group") or "") for s in subs if isinstance(s, dict) and s.get("small_sample_warning")]
        small_clause = (
            f"其中亚组 {', '.join(small_subs[:3])} 样本量低于 30，估计区间偏宽需审慎参考；"
            if small_subs
            else "各入模亚组样本量均达标稳健；"
        )
        return (
            f"全样本基准效应 B={ov.get('beta', 0.0)}（{ov.get('formatted_p', 'p=NA')}），"
            f"跨 {len(subs)} 个亚组交互检验 {p_int_fmt}（异质性 I²={i2_v}%），{small_clause}"
            + str(receipt.get("non_causal_note") or "多亚组分层回归仅揭示不同受访群体间的条件关联异质性，不构成组内净因果效应证明。")
        )
    if op == "compute_did_parallel_trend":
        did_v = receipt.get("did_estimate", 0.0)
        p_fmt = str(receipt.get("formatted_p") or _fmt_p(receipt.get("p_value")))
        ci_lo = receipt.get("ci_lower", 0.0)
        ci_hi = receipt.get("ci_upper", 0.0)
        if receipt.get("pre_trend_testable"):
            pt_fmt = str(receipt.get("formatted_pre_trend_p") or _fmt_p(receipt.get("pre_trend_p")))
            pl_fmt = str(receipt.get("formatted_placebo_p") or _fmt_p(receipt.get("placebo_p")))
            pt_state = (
                f"事前平行趋势核验未达显著偏离（{pt_fmt}），虚拟期安慰剂估计={receipt.get('placebo_estimate')}（{pl_fmt}）；"
                if receipt.get("parallel_trend_passed")
                else f"检出事前平行趋势显著发散（{pt_fmt}），政策前后净差分解读须严格受限；"
            )
        else:
            pt_state = "当前仅含两期数据，无法检验多期事前趋势斜率；"
        return (
            f"双重差分净关联估计 δ={did_v}（95% CI [{ci_lo}, {ci_hi}]，{p_fmt}），{pt_state}"
            + str(receipt.get("non_causal_note") or "准自然实验双重差分依赖平行趋势假定，属于条件关联估计而非随机实验因果证明。")
        )
    if op == "compute_ordinal_parallel_check":
        j_cats = receipt.get("n_categories", 0)
        b_chi2 = receipt.get("brant_chi2", 0.0)
        b_df = receipt.get("brant_df", 1)
        p_par_fmt = str(receipt.get("formatted_p_parallel") or _fmt_p(receipt.get("p_parallel")))
        r2_mcf = receipt.get("mcfadden_r2", 0.0)
        if receipt.get("parallel_assumption_passed"):
            par_txt = f"Brant 平行线检验 χ²={b_chi2}（df={b_df}，{p_par_fmt}）支持比例优势假定，可采用公共累积优势比统一解读；"
        else:
            par_txt = f"Brant 平行线检验 χ²={b_chi2}（df={b_df}，{p_par_fmt}）提示不同切点斜率存在分化，已切换分阈值二元拆分稳健优势比口径；"
        return (
            f"针对 {j_cats} 级定序因变量拟合累积优势模型（McFadden R²={r2_mcf}），{par_txt}"
            + str(receipt.get("non_causal_note") or "有序优势比仅刻画定序等级间的条件对数优势关联，不等同于发生概率倍数或因果证明。")
        )
    if op == "compute_latent_profile_selection":
        k_opt = receipt.get("optimal_k", 2)
        bic_v = receipt.get("optimal_bic", 0.0)
        abic_v = receipt.get("optimal_abic", 0.0)
        ent_v = receipt.get("optimal_entropy", 0.0)
        min_pct = receipt.get("optimal_min_class_pct", 0.0)
        profs = list(receipt.get("optimal_profiles") or [])
        prof_names = "、".join(str(p.get("label") or "") for p in profs[:4] if isinstance(p, dict))
        qual_txt = (
            f"同时满足 Entropy={ent_v}（≥0.80）与最小剖面占比 {min_pct}%（≥5.0%），无极小伪类混入；"
            if receipt.get("optimal_admissible")
            else f"当前入选解 Entropy={ent_v}、最小剖面占比 {min_pct}%，需结合后验不确定性审慎解读群体边界；"
        )
        return (
            f"综合 BIC={bic_v}、aBIC={abic_v} 与分类精确度优选 K*={k_opt} 个潜在剖面（{prof_names}），{qual_txt}"
            + str(receipt.get("non_causal_note") or "潜在剖面分群仅刻画多维观测指标协变结构，不构成因果生成机制证明。")
        )
    if op == "compute_measurement_validity_fornell_larcker":
        cs = list(receipt.get("construct_summaries") or [])
        pairs = list(receipt.get("construct_pairs") or [])
        min_cr = min((float(c.get("cr") or 0.0) for c in cs if isinstance(c, dict)), default=0.0)
        min_ave = min((float(c.get("ave") or 0.0) for c in cs if isinstance(c, dict)), default=0.0)
        max_htmt = max((float(p.get("htmt") or 0.0) for p in pairs if isinstance(p, dict)), default=0.0)
        if receipt.get("overall_validity_passed"):
            val_txt = (
                f"全部 {len(cs)} 个潜变量均满足 CR≥0.70（最低 {round(min_cr, 3)}）与 AVE≥0.50（最低 {round(min_ave, 3)}），"
                f"且对角线 √AVE 均高于构念间 |r|、最高 HTMT={round(max_htmt, 3)}<0.85，聚合与区分效度稳健成立；"
            )
        else:
            val_txt = (
                f"测量模型检出效度短板（最低 CR={round(min_cr, 3)}，最低 AVE={round(min_ave, 3)}，最高 HTMT={round(max_htmt, 3)}），"
                "须先净化低载荷或跨构念重叠题项后再推进路径建模；"
            )
        return val_txt + str(
            receipt.get("non_causal_note")
            or "测量模型信效度核验仅确认潜变量题项收敛质量与概念区分边界，不构成构念间因果效应证明。"
        )
    if op == "compute_spatial_morans_i":
        mi = receipt.get("morans_i", 0.0)
        ei = receipt.get("expected_i", 0.0)
        zs = receipt.get("z_score", 0.0)
        pn_fmt = str(receipt.get("formatted_p_normal") or _fmt_p(receipt.get("p_normal")))
        pp_fmt = str(receipt.get("formatted_p_permutation") or _fmt_p(receipt.get("p_permutation")))
        q_cnts = receipt.get("lisa_quadrant_counts") if isinstance(receipt.get("lisa_quadrant_counts"), dict) else {}
        pat = str(receipt.get("spatial_pattern") or "spatial_randomness")
        pat_desc = (
            "显著正向空间集聚"
            if pat == "positive_clustering"
            else "显著负向空间极化"
            if pat == "negative_dispersion"
            else "空间随机分布"
        )
        return (
            f"全局 Moran's I={round(float(mi), 4)}（E[I]={round(float(ei), 4)}，Z={round(float(zs), 2)}，"
            f"正态 {pn_fmt}，置换 {pp_fmt}）呈{pat_desc}，"
            f"局部 LISA 识别 HH 热点 {q_cnts.get('HH', 0)} 个、LL 冷点 {q_cnts.get('LL', 0)} 个；"
            + str(receipt.get("non_causal_note") or "空间自相关关联仅反映地理邻近共变格局，不等同于单向空间溢出因果证明。")
        )
    if op == "compute_oster_sensitivity_bounds":
        b_tilde = receipt.get("controlled_model", {}).get("beta", 0.0) if isinstance(receipt.get("controlled_model"), dict) else 0.0
        b_star = receipt.get("beta_star", 0.0)
        r_max_v = receipt.get("r_max", 0.0)
        abs_d = receipt.get("abs_delta_star", 0.0)
        unb = bool(receipt.get("unbounded_delta"))
        d_txt = ">999" if unb else f"{round(float(abs_d), 3)}"
        id_set = list(receipt.get("identified_set") or [0.0, 0.0])
        if receipt.get("robustness_passed"):
            ost_txt = (
                f"受控估计 β̃={round(float(b_tilde), 4)} 在 R_max={round(float(r_max_v), 4)} 下偏误修正为 β*={round(float(b_star), 4)}，"
                f"识别区间（{round(float(id_set[0]), 4)} 至 {round(float(id_set[1]), 4)}）排斥零值且 |δ*|={d_txt}≥1.00，未观测混淆耐受度达标；"
            )
        else:
            ost_txt = (
                f"受控估计 β̃={round(float(b_tilde), 4)} 在 R_max={round(float(r_max_v), 4)} 下偏误修正为 β*={round(float(b_star), 4)}（|δ*|={d_txt}），"
                "提示核心关联对潜在遗漏混杂因素具有一定敏感性，须保留横截面混杂边界；"
            )
        return ost_txt + str(
            receipt.get("non_causal_note")
            or "Oster 比例选择边界仅评估观测协变量以外的混杂偏误弹性，不等同于外生随机实验因果识别。"
        )
    if op == "compute_winsorize_robustness_matrix":
        dir_cnt = receipt.get("direction_consistent_count", 4)
        dir_rate = round(float(receipt.get("direction_consistency_rate") or 0.0) * 100.0, 1)
        max_shift = round(float(receipt.get("max_relative_shift_pct") or 0.0), 1)
        b_base = round(float(receipt.get("baseline_beta") or 0.0), 4)
        if receipt.get("robustness_passed"):
            win_txt = (
                f"全样本基准系数 β={b_base} 在 1%–99% 双侧缩尾、高信度净子样本与中位数 LAD 四规格下方向一致率达 {dir_rate}%（{dir_cnt}/4），"
                f"最大相对偏移 {max_shift}%≤50.0%，排除极端离群值与厚尾误差主导风险；"
            )
        else:
            win_txt = (
                f"四规格稳健性对照方向一致率为 {dir_rate}%（{dir_cnt}/4）、最大相对偏移 {max_shift}%，"
                "提示尾部观测对系数幅度具有一定影响，宜结合缩尾与中位数估计审慎表述；"
            )
        return win_txt + str(
            receipt.get("non_causal_note")
            or "多规格缩尾与中位数稳健对照仅检验横截面关联的数值稳定性，不替代外生冲击因果推断。"
        )
    if op == "compute_raking_post_stratification":
        pre_gap = round(float(receipt.get("max_pre_raking_abs_diff_pct") or 0.0), 2)
        post_gap = round(float(receipt.get("max_post_raking_abs_diff_pct") or 0.0), 2)
        deff_v = round(float(receipt.get("deff_w") or 1.0), 3)
        neff_v = round(float(receipt.get("n_eff") or 0.0), 1)
        iters_v = int(receipt.get("ipf_iterations") or 0)
        out_sum = receipt.get("outcome_summary") if isinstance(receipt.get("outcome_summary"), dict) else None
        out_txt = (
            f"核心因变量加权均值校准为 {round(float(out_sum.get('weighted_mean') or 0.0), 4)}"
            f"（Taylor SE={round(float(out_sum.get('taylor_se') or 0.0), 4)}，偏移检验 {out_sum.get('p_formatted_shift', 'p=NA')}）；"
            if out_sum is not None
            else ""
        )
        if receipt.get("calibration_passed"):
            rak_txt = (
                f"多维 Deming–Stephan Raking 经 {iters_v} 轮迭代将最大边缘偏差由 {pre_gap}% 收敛至 {post_gap}%，"
                f"Kish 有效样本量 n_eff={neff_v}（Deff_w={deff_v}）；{out_txt}"
            )
        else:
            rak_txt = (
                f"多维 Raking 加权后最大残余边缘偏差为 {post_gap}%（Deff_w={deff_v}，n_eff={neff_v}），"
                f"受有界截断保护约束建议合并稀疏细分层并采用 Taylor 稳健标准误；{out_txt}"
            )
        return rak_txt + str(
            receipt.get("non_causal_note")
            or "事后分层迭代加权仅校准已观测人口学边缘分布代表性，不能消除未观测非随机拒访偏误或构成因果证明。"
        )
    if op == "compute_doubly_robust_aipw":
        tau_v = round(float(receipt.get("tau_dr") or 0.0), 4)
        se_v = round(float(receipt.get("se_dr") or 0.0), 4)
        p_fmt = str(receipt.get("p_formatted") or _fmt_p(receipt.get("p_value")))
        smd_w = round(float(receipt.get("max_weighted_abs_smd") or 0.0), 3)
        ev_pt = round(float(receipt.get("e_value_point") or 1.0), 2)
        ev_ci = round(float(receipt.get("e_value_ci_limit") or 1.0), 2)
        if receipt.get("robustness_passed"):
            dr_txt = (
                f"双重稳健估计净关联效应 τ̂_DR={tau_v}（影响函数 SE={se_v}，{p_fmt}），"
                f"逆概率加权后最大协变量 |SMD|={smd_w}<0.10，VanderWeele E-value={ev_pt}（置信限 {ev_ci}），未观测混杂耐受度稳健；"
            )
        else:
            dr_txt = (
                f"双重稳健估计净关联效应 τ̂_DR={tau_v}（SE={se_v}，{p_fmt}，加权后最大 |SMD|={smd_w}，E-value={ev_pt}），"
                "提示存在共同支撑受限、残余协变量失衡或中等未观测混杂敏感性，须收敛外推解读；"
            )
        return dr_txt + str(
            receipt.get("non_causal_note")
            or "双重稳健 AIPW 在倾向模型或结果模型其一正确时具备一致性，横截面观测设计下仍按条件净关联审慎解读。"
        )
    if op == "compute_multi_hypothesis_fdr_control":
        m_v = int(receipt.get("m") or 0)
        naive_c = int(receipt.get("naive_significant_count") or 0)
        fdr_c = int(receipt.get("fdr_significant_count") or 0)
        holm_c = int(receipt.get("holm_significant_count") or 0)
        fp_c = int(receipt.get("false_positive_filtered_count") or 0)
        pi0_v = round(float(receipt.get("pi0_hat") or 1.0), 3)
        if fp_c > 0:
            fdr_txt = (
                f"同族 m={m_v} 项并列检验中朴素显著 {naive_c} 项，经 Benjamini–Hochberg FDR 控制保留 {fdr_c} 项"
                f"（Holm 保留 {holm_c} 项，Storey π̂_0={pi0_v}），成功过滤 {fp_c} 项多重比较假阳性膨胀路径；"
            )
        else:
            fdr_txt = (
                f"同族 m={m_v} 项并列检验经 Benjamini–Hochberg FDR 与 Holm–Bonferroni 双重核验稳健保留 {fdr_c} 项"
                f"（Holm 保留 {holm_c} 项，Storey π̂_0={pi0_v}），无边缘假阳性混入；"
            )
        return fdr_txt + str(
            receipt.get("non_causal_note")
            or "多重比较 FDR 校正仅约束同族检验错误发现率，保留路径仍代表观测条件统计关联而非随机实验因果证明。"
        )
    if op == "compute_mixed_methods_triangulation":
        lk_cnt = int(receipt.get("link_count") or 0)
        kap_v = round(float(receipt.get("cohens_kappa") or 0.0), 3)
        st_cnt = int(receipt.get("strong_convergence_count") or 0)
        cp_cnt = int(receipt.get("boundary_complementary_count") or 0)
        dv_cnt = int(receipt.get("divergent_followup_count") or 0)
        c_rate = round(float(receipt.get("concordance_rate") or 0.0) * 100.0, 1)
        if receipt.get("triangulation_passed"):
            tri_txt = (
                f"质性三级扎根编码（Cohen's κ = {kap_v}，理论饱和达标）与正式量表 {lk_cnt} 条定量路径完成对位互证，"
                f"强收敛 {st_cnt} 维、边界互补 {cp_cnt} 维，互证完整率达 {c_rate}%；"
            )
        else:
            tri_txt = (
                f"质性三级编码（Cohen's κ = {kap_v}）与定量路径 {lk_cnt} 维对位中强收敛 {st_cnt} 维、互补 {cp_cnt} 维、待追踪分歧 {dv_cnt} 维"
                f"（互证完整率 {c_rate}%），提示需结合群体异质性阐明情境边界；"
            )
        return tri_txt + str(
            receipt.get("non_causal_note")
            or "定性与定量混合三角互证用于打通构念操作化与微观机制阐释，不替代外生随机干预因果识别。"
        )
    if op == "compute_sharp_rdd_local_linear":
        tau_v = round(float(receipt.get("tau_rdd") or 0.0), 4)
        se_v = round(float(receipt.get("se_rdd") or 0.0), 4)
        p_fmt = str(receipt.get("p_formatted") or _fmt_p(receipt.get("p_value")))
        bw_v = round(float(receipt.get("bandwidth_opt") or 0.0), 4)
        z_den = round(float(receipt.get("z_density") or 0.0), 3)
        p_den = str(receipt.get("p_density_formatted") or _fmt_p(receipt.get("p_density")))
        bw_cons = int(receipt.get("bandwidth_direction_consistent_count") or 0)
        if receipt.get("rdd_valid_passed"):
            rdd_txt = (
                f"精确断点回归局部线性估计（IK 最优带宽 h={bw_v}）得阈值邻域净差异 τ̂_RDD={tau_v}"
                f"（HC1 SE={se_v}，{p_fmt}），断点密度连续性检验 z={z_den}（{p_den}），四档带宽方向一致 {bw_cons}/4；"
            )
        else:
            rdd_txt = (
                f"精确断点回归局部线性估计 τ̂_RDD={tau_v}（SE={se_v}，{p_fmt}，密度连续性 z={z_den}，{p_den}，四档方向一致 {bw_cons}/4），"
                "提示阈值两侧存在局部密度不对称或带宽敏感波动，须退守邻域条件比较口径；"
            )
        return rdd_txt + str(
            receipt.get("non_causal_note")
            or "精确断点回归局部线性估计仅识别阈值邻域连续性条件下的局部平均差异，不可直接外推远离断点阈值的总体效应。"
        )
    if op == "compute_entropy_balancing_att":
        att_v = round(float(receipt.get("att_ebal") or 0.0), 4)
        se_v = round(float(receipt.get("se_ebal") or 0.0), 4)
        p_fmt = str(receipt.get("p_formatted") or _fmt_p(receipt.get("p_value")))
        smd_pre = round(float(receipt.get("max_unweighted_abs_smd") or 0.0), 3)
        smd_post = round(float(receipt.get("max_ebal_abs_smd") or 0.0), 4)
        deff_v = round(float(receipt.get("deff_w") or 1.0), 3)
        neff_v = round(float(receipt.get("n_eff_control") or 0.0), 1)
        if receipt.get("balance_and_efficiency_passed"):
            eb_txt = (
                f"Hainmueller 熵平衡精确矩加权将最大协变量 |SMD| 由 {smd_pre} 收敛至 {smd_post}，"
                f"处理组条件净差异 ATT_EBAL={att_v}（稳健 SE={se_v}，{p_fmt}，控制组 Kish n_eff={neff_v}，Deff_w={deff_v}）；"
            )
        else:
            eb_txt = (
                f"熵平衡加权后最大协变量 |SMD|={smd_post}，ATT_EBAL={att_v}（SE={se_v}，{p_fmt}，Deff_w={deff_v}，控制组 n_eff={neff_v}），"
                "提示存在单样本高权重集中或有效样本折损，已启用有界截断保护并收敛推断边界；"
            )
        return eb_txt + str(
            receipt.get("non_causal_note")
            or "熵平衡精确矩加权仅消除已观测协变量一阶及高阶矩分布偏差，横截面观测设计下仍按条件净关联审慎解读。"
        )
    if op == "compute_vanderweele_four_way_decomposition":
        cde_v = round(float(receipt.get("cde") or 0.0), 4)
        iref_v = round(float(receipt.get("int_ref") or 0.0), 4)
        imed_v = round(float(receipt.get("int_med") or 0.0), 4)
        pie_v = round(float(receipt.get("pie") or 0.0), 4)
        te_v = round(float(receipt.get("total_effect") or 0.0), 4)
        p_te = str(receipt.get("te_p_formatted") or _fmt_p(receipt.get("te_p_value")))
        if receipt.get("proportions_valid"):
            pai_pct = round(float(receipt.get("proportion_mediated") or 0.0) * 100.0, 1)
            paint_pct = round(float(receipt.get("proportion_interaction") or 0.0) * 100.0, 1)
            fw_txt = (
                f"VanderWeele 四向分解将总关联效应 TE={te_v}（{p_te}）精确拆分为受控直接 CDE={cde_v}、"
                f"参考交互 INT_ref={iref_v}、中介交互 INT_med={imed_v} 与纯间接 PIE={pie_v}"
                f"（总间接占比 {pai_pct}%，总交互占比 {paint_pct}%）；"
            )
        else:
            fw_txt = (
                f"VanderWeele 四向分解测得 TE={te_v}（{p_te}，CDE={cde_v}，INT_ref={iref_v}，INT_med={imed_v}，PIE={pie_v}），"
                "鉴于直接与间接或交互分项呈现正负反向抵消，已按规范隐去无界百分比占比并逐项报告绝对效应值；"
            )
        return fw_txt + str(
            receipt.get("non_causal_note")
            or "四向中介—交互分解建立在无未观测暴露—中介—结果混杂假定之上，横截面观测数据下按条件路径关联审慎解读。"
        )
    if op == "compute_synthetic_control_placebo":
        tau_s = round(float(receipt.get("att_scm") or 0.0), 4)
        pre_r = round(float(receipt.get("rmspe_pre") or 0.0), 4)
        rat_r = round(float(receipt.get("rmspe_ratio") or 0.0), 3)
        p_pl = str(receipt.get("p_placebo_formatted") or _fmt_p(receipt.get("p_placebo")))
        rk_txt = f"{receipt.get('placebo_rank', 1)}/{receipt.get('total_units', 1)}"
        if receipt.get("scm_valid_passed"):
            sc_txt = (
                f"Abadie 合成控制凸单纯形匹配干预前拟合误差 RMSPE_pre={pre_r}，处理期平均净差异 τ̂_SCM={tau_s}，"
                f"前后误差比 R={rat_r}，空间安慰剂排位 {rk_txt}（{p_pl}），反事实轨迹稳健达标；"
            )
        else:
            sc_txt = (
                f"合成控制估计处理期平均差异 τ̂_SCM={tau_s}（RMSPE_pre={pre_r}，前后误差比 R={rat_r}，安慰剂排位 {rk_txt}，{p_pl}），"
                "提示存在凸包边界外推、前测拟合偏弱或安慰剂排位未达显著门槛，须退守面板描述性轨迹对照；"
            )
        return sc_txt + str(
            receipt.get("non_causal_note")
            or "合成控制法依赖干预前共同潜在因子可由对照捐赠池凸组合精确逼近且无跨区外溢干扰。"
        )
    if op == "compute_honest_policy_tree_uplift":
        auuc_v = round(float(receipt.get("auuc") or 0.0), 4)
        top30_v = round(float(receipt.get("top30_lift") or 0.0), 2)
        t_share = round(float(receipt.get("targeted_pop_share") or 0.0) * 100.0, 1)
        leaf_c = int(receipt.get("leaf_count") or 1)
        if receipt.get("uplift_valid_passed"):
            up_txt = (
                f"Athey–Imbens 分层诚实样本分割构建 {leaf_c} 叶策略树，独立估计集 Qini AUUC={auuc_v}>0，"
                f"前 30% 靶向增益倍数达 {top30_v} 倍，成本阈值约束下优选覆盖 {t_share}% 高响应受访群体；"
            )
        else:
            up_txt = (
                f"分层诚实样本分割策略树（{leaf_c} 叶）独立估计集 Qini AUUC={auuc_v}，覆盖比例 {t_share}%，"
                "鉴于样本外靶向排序增益有限或未越过边际投放成本线，建议暂缓差异化补贴扩面；"
            )
        return up_txt + str(
            receipt.get("non_causal_note")
            or "诚实样本分割异质增益仅反映可观测协变量条件下的关联响应差异，投放落地前宜结合随机分组小流量试点核验。"
        )
    if op == "compute_conjoint_part_worth_and_wtp":
        r2_v = round(float(receipt.get("r_squared") or 0.0), 4)
        ps_v = round(float(receipt.get("price_slope") or 0.0), 4)
        ms_d = receipt.get("market_shares") if isinstance(receipt.get("market_shares"), dict) else {}
        imp_sh = round(float(ms_d.get("improved") or 0.0), 1)
        base_sh = round(float(ms_d.get("baseline") or 0.0), 1)
        if receipt.get("wtp_valid"):
            cj_txt = (
                f"正交联合分析零和效应编码回归（R²={r2_v}）确认价格斜率 β̂_price={ps_v}<0 满足需求法则，"
                f"全属性相对重要度闭合 100.0%，多项 Logit 优选方案预计份额 {imp_sh}%（基准方案 {base_sh}%）；"
            )
        else:
            cj_txt = (
                f"正交联合分析零和效应编码回归（R²={r2_v}）检出价格斜率 β̂_price={ps_v} 非负异常，"
                f"已依规熔断边际支付意愿换算，仅保留分值效用与相对份额对照（优选 {imp_sh}% vs 基准 {base_sh}%）；"
            )
        return cj_txt + str(
            receipt.get("non_causal_note")
            or "联合分析分值效用与边际支付意愿基于陈述性偏好权衡推导，不等同于真实交易环境下的净因果弹性。"
        )
    return ""


def export_registered_results(sandbox: StatisticalSandbox) -> list[dict[str, Any]]:
    """Export ResultSnapshot-compatible records with autonomous specialty method slugs and Chinese non-causal notes."""
    base_records = sandbox.export_registered_results()
    combined_method_map = {
        **SPECIALTY_SNAPSHOT_METHOD_MAP,
        **MECHANISM_SNAPSHOT_METHOD_MAP,
        **PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
        **ROBUSTNESS_SNAPSHOT_METHOD_MAP,
        **RAKING_AIPW_SNAPSHOT_METHOD_MAP,
        **FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
        **RDD_EBAL_SNAPSHOT_METHOD_MAP,
        **FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
        **UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP,
    }
    receipt_by_id = {
        str(rec["snapshot_id"]): rec
        for rec in sandbox.receipts
        if isinstance(rec, dict) and rec.get("snapshot_id")
    }
    enriched: list[dict[str, Any]] = []
    for item in base_records:
        rec_copy = deepcopy(item)
        snap_id = str(rec_copy.get("id") or "")
        raw_rec = receipt_by_id.get(snap_id)
        op_name = str(rec_copy.get("operator") or (raw_rec or {}).get("operator") or "")
        if op_name in combined_method_map:
            rec_copy["method"] = combined_method_map[op_name]
            if raw_rec is not None:
                rec_copy["nonCausalInterpretation"] = _build_specialty_non_causal_interpretation(raw_rec)
        enriched.append(rec_copy)
    return enriched
