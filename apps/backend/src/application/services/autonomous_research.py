"""Unified Autonomous Empirical Research Agent orchestration service (RunLease + ReAct ISA + EpistemicGraph)."""

from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from functools import partial
import json
import math
import os
from pathlib import Path
import random
import re
from types import SimpleNamespace
from typing import Any, Callable
from uuid import uuid4

from sqlalchemy import and_, func, or_, select, text as sql_text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session as DBSession

from application.providers import AuthoredProvider, summarize_receipts_honesty as _summarize_receipts_honesty
from application.workflow_data_tools import (
    SurveyDataTools, build_falsification_reviewer_tools, build_inline_sandbox, inline_dataset_legacy_digest,
)
from infrastructure.database.models import (
    AutonomousRun,
    AutonomousRunEvent,
    Member,
    Operation,
    ProjectEpistemicMemory,
    new_id,
    now,
)
from infrastructure.security import config_view, decrypt
from multi_agent.agents.contracts import ToolResult
from multi_agent.autonomous_prose import clean_outbound_text
from multi_agent.context_memory import compact_agent_messages, format_project_epistemic_memory
from multi_agent.epistemic_graph import EpistemicGraph, EpistemicNode
from multi_agent.grounding_tools import (
    lookup_county_gazetteer,
    validate_sampling_design_deff,
    verify_method_or_concept,
    verify_regional_context,
    verify_scholarly_citation,
)
from multi_agent.plot_sandbox import (
    SandboxExecutionError,
    SandboxSecurityError,
    build_snapshot_plot_script,
    execute_sandbox_plot,
    execute_sandbox_readonly_stat,
)
from multi_agent.harness import (
    AuditedRecipeCurator,
    ContentAddressedSpillStore,
    HarnessSessionLog,
    PtcBudgetError,
    PtcSecurityError,
    RepeatToolCallGuard,
    StatisticalPtcRuntime,
    export_run_trajectories,
    format_recalled_recipes_block,
    spill_or_clip_observation,
    verify_turn_claim_receipts,
)
from multi_agent.react_loop import _clip_observation
from multi_agent.statistical_isa import StatisticalSandbox, _fmt_p
from multi_agent.tool_registry import (
    epistemic_tool_specs,
    grounding_tool_specs,
    harness_tool_specs,
    isa_tool_specs,
    reviewer_tool_specs,
    sandbox_tool_specs,
    to_agent_tools,
)
from shared.contracts import canonical, fingerprint, integer, object_fields, strict_json, text, uuid_string
from shared.errors import ApiError, ProviderFailure

# Shared by plot and stat requests. A cancelled await cannot free a running child's worker.
_SANDBOX_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="evix-sandbox")


class _RunSuperseded(Exception):
    """This execution revision no longer owns the persisted run."""


from application.services.autonomous_diagnostics import (
    AUTONOMOUS_SCOPE,
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
    MAX_ITERATIONS,
    MAX_TOOL_BUDGET,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    RDD_EBAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP,
    _is_milestone_diagnostic,
    _iso,
    _propose_milestone_action,
    resolve_phase2_pivot_note,
)
from application.services.autonomous_exhibits import (
    _finding_for_review,
    build_planted_trap_benchmark,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from application.services.autonomous_recommendations import (
    _ACTION_BANNED_CLICHES,
    _build_specialty_non_causal_interpretation,
    _clean_action_token,
    _pilot_measure,
    export_registered_results,
    synthesize_national_award_recommendations,
)


async def execute_autonomous_research_core(
    *,
    project_id: str,
    goal: str,
    geography: str,
    dataset_mode: str,
    lease_mode: str,
    max_tool_calls: int,
    sandbox: StatisticalSandbox,
    dataset_title: str,
    provider: Any,
    service_config: dict[str, Any] | None = None,
    decrypted_key: str = "",
    run_id: str | None = None,
    emit_event: Callable[[str, dict[str, Any]], None] | None = None,
    save_checkpoint: Callable[[dict[str, Any], dict[str, Any], str, int], None] | None = None,
    resume_state: dict[str, Any] | None = None,
    steering_note: str = "",
    max_rework_rounds: int = 2,
    prior_memory: list[dict[str, Any]] | None = None,
    check_active: Callable[[], None] | None = None,
    preserve_prefix_cache: bool | None = None,
    recipe_curator: AuditedRecipeCurator | None = None,
    trajectory_export_dir: Path | str | None = None,
    session_log: HarnessSessionLog | None = None,
    spill_store: ContentAddressedSpillStore | None = None,
) -> dict[str, Any]:
    """Execute the 4-phase autonomous research loop against a fenced StatisticalSandbox."""
    use_native_agent_step = callable(getattr(provider, "agent_step", None))
    if not use_native_agent_step and not callable(getattr(provider, "workflow_step", None)):
        # Use local AuthoredProvider reasoning only when local test env has none passed?
        raise ApiError(409, "model_runtime_unavailable", "当前模型执行器未启用自主工具闭环能力。")

    is_resuming = resume_state is not None
    effective_run_id = run_id or (str(resume_state.get("runId") or "") if resume_state else "") or str(uuid4())
    budget_cap = max(
        8,
        min(64 if is_resuming else MAX_TOOL_BUDGET, int((resume_state or {}).get("budgetCap") or max_tool_calls)),
    )
    budget_cap_eff = budget_cap

    def _emit(event_type: str, payload: dict[str, Any]) -> None:
        if emit_event is not None:
            emit_event(event_type, payload)

    if is_resuming:
        assert resume_state is not None
        graph = EpistemicGraph.from_dict(dict(resume_state.get("epistemicGraph") or {}))
        trace: list[dict[str, Any]] = deepcopy(list(resume_state.get("trace") or []))
        used_calls = int(resume_state.get("usedCalls") or 0)
        executed_ops: list[dict[str, Any]] = deepcopy(list(resume_state.get("executedOps") or []))
        pivoted_snap_ids: set[str] = set(resume_state.get("pivotedSnapIds") or [])
        construct_head_id = str(resume_state.get("constructHeadId") or "construct-scale")
        h1_head_id = str(resume_state.get("h1HeadId") or "hyp-h1")
        h2_head_id = str(resume_state.get("h2HeadId") or "hyp-h2")
        data_summary_payload: dict[str, Any] = deepcopy(dict(resume_state.get("dataSummaryPayload") or {}))
        start_iteration = max(1, int(resume_state.get("nextIteration") or 1))
        last_phase2_iter = start_iteration - 1
    else:
        graph = EpistemicGraph(project_id=project_id)
        trace = []
        used_calls = 0
        executed_ops = []
        pivoted_snap_ids = set()
        construct_head_id = "construct-scale"
        h1_head_id = "hyp-h1"
        h2_head_id = "hyp-h2"
        data_summary_payload = {}
        start_iteration = 1
        last_phase2_iter = 0

    def _consume(count: int = 1) -> None:
        nonlocal used_calls
        if check_active is not None:
            check_active()
        if used_calls + count > budget_cap_eff:
            raise ApiError(409, "run_lease_budget_exhausted", "研究探索租约预算已耗尽。")
        used_calls += count

    recalled_memory = format_project_epistemic_memory(list(prior_memory or []))

    if not is_resuming:
        _emit("run_started", {
            "runId": effective_run_id,
            "projectId": project_id,
            "goal": goal,
            "geography": geography,
            "datasetMode": dataset_mode,
            "leaseMode": lease_mode,
            "budgetCap": budget_cap,
        })
        if recalled_memory["recalledCount"] > 0:
            _emit("memory_recalled", {
                "recalledCount": recalled_memory["recalledCount"],
                "motherInsights": recalled_memory["motherInsights"],
                "cleaningRules": recalled_memory["cleaningRules"],
                "refutedClaims": recalled_memory["refutedClaims"],
                "steeringNotes": recalled_memory["steeringNotes"],
                "briefText": recalled_memory["briefText"],
            })
    elif recalled_memory["recalledCount"] > 0 and not ((resume_state or {}).get("recalledMemory") or {}).get("recalledCount"):
        _emit("memory_recalled", {
            "recalledCount": recalled_memory["recalledCount"],
            "motherInsights": recalled_memory["motherInsights"],
            "cleaningRules": recalled_memory["cleaningRules"],
            "refutedClaims": recalled_memory["refutedClaims"],
            "steeringNotes": recalled_memory["steeringNotes"],
            "briefText": recalled_memory["briefText"],
        })

    if not is_resuming or (resume_state or {}).get("rebuildEvidence"):
        # ---- Phase 1: Grounding & Hypothesis Setup ----
        col_names = {
            str(q.get("variable") or "").strip()
            for q in (sandbox.questions or [])
            if isinstance(q, dict) and q.get("variable")
        }
        is_planted_benchmark = {"tech_ease", "ui_fluency", "adopt_intention"}.issubset(col_names)
        effective_geo = geography or ("县域" if is_planted_benchmark else "目标调研区域")
        rq_node = graph.upsert_node(
            node_id="rq-main",
            kind="question",
            label=goal[:180],
            status="proposed",
            summary=f"研究区域为{geography or '未限定区域'}，分析数据为“{dataset_title}”。",
        )
        reg_receipt = verify_regional_context(geography=effective_geo, topic_keywords=goal)
        deff_receipt = validate_sampling_design_deff(confidence=0.95, margin=0.05, proportion=0.5, design_effect=1.35, valid_rate=0.90)
        _ = verify_method_or_concept(query="信度 VIF 共线性 Logistic 调节")
        _consume(2)
        p1_thought = f"先对研究域“{geography or '全域'}”与设计效应抽样基准做本地循证核验，构建待证伪初始假设 H1–H3。"
        p1_snap = reg_receipt.data["receiptHash"][:16]
        p1_obs = (
            f"匹配参考课题 {len(reg_receipt.data['matchedPatterns'])} 项；95% 置信度下 Deff=1.35 要求有效样本 ≥"
            f"{deff_receipt.data['requiredCompletes']} 份（当前样本 {len(sandbox.raw_responses)} 份）。"
        )
        trace.append({
            "phase": "plan_hypotheses",
            "iteration": 1,
            "agentRole": "research",
            "thought": p1_thought,
            "operator": "verify_regional_context + validate_sampling_design_deff",
            "args": {"geography": effective_geo, "designEffect": 1.35},
            "diagnostics": [],
            "pivotTaken": "",
            "snapshotId": p1_snap,
            "observationSummary": p1_obs,
        })
        _emit("thought", {"phase": "plan_hypotheses", "iteration": 1, "agentRole": "research", "thought": p1_thought})
        _emit("tool_result", {
            "phase": "plan_hypotheses",
            "iteration": 1,
            "agentRole": "research",
            "operator": "verify_regional_context + validate_sampling_design_deff",
            "snapshotId": p1_snap,
            "diagnostics": [],
            "observationSummary": p1_obs,
        })

        if is_planted_benchmark:
            graph.upsert_node(
                node_id="construct-scale",
                kind="construct",
                label="核心感知量表初筛构念（含待检题项）",
                status="proposed",
                summary="等待信度 α 与 CITC 检验确认是否需要异常题净化。",
            )
            graph.upsert_node(
                node_id="hyp-h1",
                kind="hypothesis",
                label="初始假设 H1 认为核心感知构念在全样本上单一正向驱动采纳意愿",
                status="proposed",
                summary="等待数据清洗与子群异质性扫描验证是否成立或发生分化。",
            )
            graph.upsert_node(
                node_id="hyp-h2",
                kind="hypothesis",
                label="初始假设 H2 认为易用度与续航指标可稳定预测续费转化",
                status="proposed",
                summary="需监控 VIF>5 共线性及 Logistic 分离风险。",
            )
        else:
            excluded_purposes = {"screening", "attention", "open_text"}
            valid_qs = [
                q for q in (sandbox.questions or [])
                if isinstance(q, dict)
                and q.get("variable")
                and q.get("type") != "text"
                and str(q.get("purpose") or "").strip().lower() not in excluded_purposes
            ]
            likert_qs = [q for q in valid_qs if q.get("type") == "likert"]
            num_qs = [q for q in valid_qs if q.get("type") == "number"]
            single_qs = [q for q in valid_qs if q.get("type") == "single"]

            outcome_q = next(
                (q for q in reversed(likert_qs + num_qs) if str(q.get("purpose") or "").strip().lower() == "outcome"),
                None,
            )
            if outcome_q is None:
                outcome_q = next(
                    (
                        q for q in reversed(likert_qs + num_qs)
                        if any(
                            k in str(q["variable"]).lower()
                            for k in ("adopt", "will", "sat", "intention", "pay", "outcome", "y_", "spend", "loyal", "repurchase", "recommend", "wtp")
                        )
                        or str(q["variable"]).lower().endswith("_y")
                        or any(k in f"{q.get('construct') or ''} {q.get('text') or ''}" for k in ("意愿", "满意度", "推荐", "复购", "忠诚", "采纳"))
                    ),
                    None,
                )
            if outcome_q is None:
                outcome_q = likert_qs[-1] if likert_qs else (num_qs[-1] if num_qs else None)

            outcome_var = str(outcome_q["variable"]).strip() if outcome_q else "核心结果指标"
            outcome_human = (
                str(outcome_q.get("construct") or "").strip()
                or str(outcome_q.get("text") or "").strip()[:20]
            ) if outcome_q else ""
            outcome_display = (
                f"{outcome_human}（{outcome_var}）"
                if outcome_human and outcome_human != outcome_var
                else outcome_var
            )

            construct_counts: dict[str, int] = {}
            for q in likert_qs:
                if str(q.get("purpose") or "").strip().lower() == "background":
                    continue
                if outcome_q is not None and q["variable"] == outcome_q["variable"]:
                    continue
                c_txt = str(q.get("construct") or "").strip()
                if c_txt:
                    construct_counts[c_txt] = construct_counts.get(c_txt, 0) + 1
            if construct_counts:
                primary_construct = max(construct_counts.items(), key=lambda item: item[1])[0]
            else:
                primary_construct = next(
                    (str(q.get("construct") or "").strip() for q in valid_qs if str(q.get("construct") or "").strip()),
                    "核心测量构念",
                )

            binary_q = next(
                (
                    q for q in single_qs
                    if str(q.get("purpose") or "").strip().lower() == "binary_outcome"
                    or any(k in str(q["variable"]).lower() for k in ("renew", "buy", "adopt", "binary", "convert", "flag", "churn", "purchase"))
                ),
                None,
            )
            short_goal = goal[:40]
            graph.upsert_node(
                node_id="construct-scale",
                kind="construct",
                label=f"{primary_construct}量表初筛构念（含待检题项）",
                status="proposed",
                summary=f"围绕“{short_goal}”，等待信度 α 与 CITC 检验确认 {primary_construct} 题项结构是否需要净化。",
            )
            graph.upsert_node(
                node_id="hyp-h1",
                kind="hypothesis",
                label=f"初始假设 H1：围绕“{short_goal}”，{primary_construct}在全样本上与 {outcome_display} 呈同向关联",
                status="proposed",
                summary=f"等待数据清洗与分群体异质性扫描验证 {primary_construct} 对 {outcome_display} 的关联是否成立或发生分化。",
            )
            if binary_q is not None:
                bin_var = str(binary_q["variable"]).strip()
                bin_human = str(binary_q.get("construct") or "").strip() or str(binary_q.get("text") or "").strip()[:18]
                bin_display = f"{bin_human}（{bin_var}）" if bin_human and bin_human != bin_var else bin_var
                h2_label = f"初始假设 H2：核心解释变量与 {primary_construct} 可稳健解释 {outcome_display} 及 {bin_display} 差异"
            else:
                h2_label = f"初始假设 H2：控制背景协变量后，核心自变量与 {primary_construct} 对 {outcome_display} 的联合估计保持稳健"
            graph.upsert_node(
                node_id="hyp-h2",
                kind="hypothesis",
                label=h2_label,
                status="proposed",
                summary="需监控 VIF>5 多重共线性、异方差及分类模型分离风险，必要时自动切换稳健估计。",
            )
        graph.add_edge(rq_node.id, "construct-scale", "measured_by")
        graph.add_edge(rq_node.id, "hyp-h1", "tested_by")
        graph.add_edge(rq_node.id, "hyp-h2", "tested_by")

    # ---- Phase 2: Multi-Turn ReAct Autonomous Statistical Exploration ----
    allowed_kinds = {
        "question", "hypothesis", "construct", "item", "cleaning_rule",
        "stat_snapshot", "mother_insight", "claim", "falsification_check",
        "policy_lever", "literature_source",
    }

    def mutate_epistemic_graph(
        *,
        action: str,
        node_id: str,
        kind: str = "claim",
        label: str = "",
        summary: str = "",
        old_node_id: str = "",
        evidence_snapshot_id: str = "",
        refute_old: bool = False,
    ) -> ToolResult:
        nonlocal construct_head_id, h1_head_id, h2_head_id
        if action not in ("upsert_node", "record_pivot", "mark_dirty"):
            raise ValueError(f"invalid_epistemic_action:{action}")
        if not isinstance(node_id, str) or not node_id.strip():
            raise ValueError("epistemic_node_id_required")
        clean_id = node_id.strip()[:80]
        snap_ref = str(evidence_snapshot_id or "").strip()
        known_snaps = {str(rec.get("snapshot_id") or "") for rec in sandbox.receipts if rec.get("snapshot_id")}
        if snap_ref and snap_ref not in known_snaps:
            raise ValueError(f"unknown_evidence_snapshot:{snap_ref}")

        cls_tag = "actual" if sandbox.classification == "actual" else "simulated"
        if action == "mark_dirty":
            affected = graph.mark_dirty(clean_id, reason=summary or "上游证据变更")
            return ToolResult(
                classification=cls_tag,
                evidence_refs=[snap_ref] if snap_ref else [],
                data={
                    "operator": "mutate_epistemic_graph",
                    "action": action,
                    "node_id": clean_id,
                    "affected_nodes": affected,
                    "diagnostics": ["EPISTEMIC_GRAPH_MARK_DIRTY"],
                    "summary": f"已将节点 {clean_id} 及其下游 {len(affected)} 个节点标记为待复核。",
                },
            )

        clean_kind = kind if kind in allowed_kinds else "claim"
        if action == "upsert_node":
            graph.upsert_node(
                node_id=clean_id,
                kind=clean_kind,  # type: ignore[arg-type]
                label=(label or clean_id)[:240],
                status="verified" if snap_ref else "proposed",
                summary=str(summary or "")[:1500],
                snapshot_ids=[snap_ref] if snap_ref else [],
            )
            if snap_ref and snap_ref in graph.nodes:
                graph.add_edge(snap_ref, clean_id, "supports", note="统计检验结果直接支撑节点")
            return ToolResult(
                classification=cls_tag,
                evidence_refs=[snap_ref] if snap_ref else [],
                data={
                    "operator": "mutate_epistemic_graph",
                    "action": action,
                    "node_id": clean_id,
                    "snapshot_id": snap_ref,
                    "diagnostics": ["EPISTEMIC_GRAPH_UPSERT_NODE"],
                    "summary": f"已写入认知图谱节点 {clean_id}（类型 {clean_kind}）。",
                },
            )

        # action == "record_pivot"
        if not snap_ref:
            raise ValueError("record_pivot_requires_evidence_snapshot_id")
        if not old_node_id or old_node_id not in graph.nodes:
            raise ValueError(f"unknown_pivot_source:{old_node_id}")
        if snap_ref in pivoted_snap_ids:
            return ToolResult(
                classification=cls_tag,
                evidence_refs=[snap_ref],
                data={
                    "operator": "mutate_epistemic_graph",
                    "action": action,
                    "node_id": clean_id,
                    "snapshot_id": snap_ref,
                    "alreadyRecorded": True,
                    "diagnostics": ["EPISTEMIC_PIVOT_ALREADY_RECORDED"],
                    "summary": f"快照 {snap_ref} 对应的图谱转向已登记，跳过重复转向。",
                },
            )
        target_old = old_node_id
        if old_node_id == "construct-scale" and graph.nodes[old_node_id].status in ("pivoted", "refuted") and construct_head_id in graph.nodes:
            target_old = construct_head_id
        elif old_node_id == "hyp-h1" and graph.nodes[old_node_id].status in ("pivoted", "refuted") and h1_head_id in graph.nodes:
            target_old = h1_head_id
        elif old_node_id == "hyp-h2" and graph.nodes[old_node_id].status in ("pivoted", "refuted") and h2_head_id in graph.nodes:
            target_old = h2_head_id
        graph.record_pivot(
            old_node_id=target_old,
            new_node=EpistemicNode(
                id=clean_id,
                kind=clean_kind,  # type: ignore[arg-type]
                label=(label or clean_id)[:240],
                status="verified",
                summary=str(summary or label or clean_id)[:1500],
                snapshot_ids=[snap_ref],
            ),
            reason=str(summary or label or "模型工具调用触发图谱修正")[:300],
            evidence_snapshot_id=snap_ref,
            refute_old=bool(refute_old),
        )
        pivoted_snap_ids.add(snap_ref)
        if target_old == construct_head_id:
            construct_head_id = clean_id
        elif target_old == h2_head_id:
            h2_head_id = clean_id
        elif target_old == h1_head_id:
            h1_head_id = clean_id
        return ToolResult(
            classification=cls_tag,
            evidence_refs=[snap_ref],
            data={
                "operator": "mutate_epistemic_graph",
                "action": action,
                "node_id": clean_id,
                "old_node_id": target_old,
                "snapshot_id": snap_ref,
                "diagnostics": ["EPISTEMIC_GRAPH_RECORD_PIVOT"],
                "summary": f"已将关键分析结论由 {target_old} 更新至 {clean_id}。",
            },
        )

    def _run_custom_stat_tool(*, script: str) -> ToolResult:
        raw_res = execute_sandbox_readonly_stat(
            script,
            questions=sandbox.questions,
            rows=sandbox.active_rows,
            dataset_sha256=sandbox.dataset_sha256,
            classification=sandbox.classification,
        )
        return sandbox.register_custom_stat_receipt(raw_res.data)

    def _run_sandbox_plot_tool(
        *,
        snapshot_id: str = "",
        chart_kind: str = "auto",
        script: str = "",
        data: dict[str, Any] | None = None,
    ) -> ToolResult:
        cls_tag = "actual" if sandbox.classification == "actual" else "simulated"
        if script.strip():
            plot_res = execute_sandbox_plot(script, data or {})
        else:
            rec = next((r for r in sandbox.receipts if r.get("snapshot_id") == snapshot_id), None)
            if rec is None:
                raise ValueError(f"unknown_plot_snapshot:{snapshot_id}")
            gen_script, gen_data = build_snapshot_plot_script(rec, chart_kind=chart_kind)
            plot_res = execute_sandbox_plot(gen_script, gen_data)
        return ToolResult(
            classification=cls_tag,
            evidence_refs=[snapshot_id] if snapshot_id else [],
            data={
                "operator": "run_sandbox_plot",
                "snapshot_id": snapshot_id,
                "svgSha256": plot_res["svgSha256"],
                "repairRounds": plot_res["repairRounds"],
                "audit": plot_res["audit"],
                "svg": plot_res["svg"],
                "diagnostics": list(plot_res["audit"].get("issues") or []),
                "summary": (
                    f"已生成矢量 SVG 图表（sha256={plot_res['svgSha256'][:12]}，"
                    f"修复轮次={plot_res['repairRounds']}，自检={'通过' if plot_res['audit'].get('passed') else '告警'}）。"
                ),
            },
        )

    extra_grand_finals_ops = {
        "run_post_stratification_audit": sandbox.run_post_stratification_audit,
        "run_bootstrap_mediation_analysis": sandbox.run_bootstrap_mediation_analysis,
        "run_multimodel_pk_benchmark": sandbox.run_multimodel_pk_benchmark,
        "run_kmeans_clustering": sandbox.run_kmeans_clustering,
        "run_kano_demand_analysis": sandbox.run_kano_demand_analysis,
        "run_fsqca_configuration_analysis": sandbox.run_fsqca_configuration_analysis,
        "run_conjoint_wtp_analysis": sandbox.run_conjoint_wtp_analysis,
        "run_psm_balance_analysis": sandbox.run_psm_balance_analysis,
        "compute_moderated_simple_slopes": sandbox.compute_moderated_simple_slopes,
        "compute_subgroup_heterogeneity": sandbox.compute_subgroup_heterogeneity,
        "compute_did_parallel_trend": sandbox.compute_did_parallel_trend,
        "compute_ordinal_parallel_check": sandbox.compute_ordinal_parallel_check,
        "compute_latent_profile_selection": sandbox.compute_latent_profile_selection,
        "compute_measurement_validity_fornell_larcker": sandbox.compute_measurement_validity_fornell_larcker,
        "compute_spatial_morans_i": sandbox.compute_spatial_morans_i,
        "compute_oster_sensitivity_bounds": sandbox.compute_oster_sensitivity_bounds,
        "compute_winsorize_robustness_matrix": sandbox.compute_winsorize_robustness_matrix,
        "compute_raking_post_stratification": sandbox.compute_raking_post_stratification,
        "compute_doubly_robust_aipw": sandbox.compute_doubly_robust_aipw,
        "compute_multi_hypothesis_fdr_control": sandbox.compute_multi_hypothesis_fdr_control,
        "compute_mixed_methods_triangulation": sandbox.compute_mixed_methods_triangulation,
        "compute_sharp_rdd_local_linear": sandbox.compute_sharp_rdd_local_linear,
        "compute_entropy_balancing_att": sandbox.compute_entropy_balancing_att,
        "compute_vanderweele_four_way_decomposition": sandbox.compute_vanderweele_four_way_decomposition,
        "compute_synthetic_control_placebo": sandbox.compute_synthetic_control_placebo,
        "compute_honest_policy_tree_uplift": sandbox.compute_honest_policy_tree_uplift,
        "compute_conjoint_part_worth_and_wtp": sandbox.compute_conjoint_part_worth_and_wtp,
    }
    run_session_log = session_log if session_log is not None else HarnessSessionLog(session_id=effective_run_id)
    run_spill_store = spill_store if spill_store is not None else ContentAddressedSpillStore(session_id=effective_run_id)
    run_repeat_guard = RepeatToolCallGuard()
    run_ptc_runtime = StatisticalPtcRuntime()
    active_curator = recipe_curator if recipe_curator is not None else AuditedRecipeCurator()
    ptc_subcall_count = 0
    repeat_block_count = 0
    spilled_payload_count = 0

    def _apply_epistemic_snapshot_and_pivot(
        sub_op: str,
        sub_args: dict[str, Any],
        obs: dict[str, Any],
        diags: list[str],
    ) -> tuple[str, str]:
        nonlocal construct_head_id, h1_head_id, h2_head_id
        snap_id = str(obs.get("snapshot_id") or "")
        pivot_bucket, pivot_note = resolve_phase2_pivot_note(sub_op, sub_args, obs, diags)
        if sub_op not in ("mutate_epistemic_graph", "run_sandbox_plot", "read_spill_slice", "curate_verified_recipe") and snap_id:
            graph.upsert_node(
                node_id=snap_id,
                kind="stat_snapshot",
                label=f"{sub_op} (n={obs.get('n_effective')})",
                status="verified",
                summary=obs.get("summary", ""),
                snapshot_ids=[snap_id],
            )
        if (
            sub_op not in ("mutate_epistemic_graph", "run_sandbox_plot", "lookup_county_gazetteer", "verify_scholarly_citation", "read_spill_slice", "curate_verified_recipe")
            and pivot_note
            and snap_id
            and snap_id not in pivoted_snap_ids
        ):
            pivot_target = f"pivot-{snap_id}"
            if pivot_bucket == "construct":
                old_id = construct_head_id
                refute = False
            elif pivot_bucket == "h2":
                old_id = h2_head_id
                refute = False
            else:
                old_id = h1_head_id
                refute = "悖论" in pivot_note
            graph.record_pivot(
                old_node_id=old_id,
                new_node=EpistemicNode(
                    id=pivot_target,
                    kind="claim",
                    label=pivot_note[:240],
                    status="verified",
                    summary=obs.get("summary", ""),
                    snapshot_ids=[snap_id],
                ),
                reason=pivot_note,
                evidence_snapshot_id=snap_id,
                refute_old=refute,
            )
            pivoted_snap_ids.add(snap_id)
            if pivot_bucket == "construct":
                construct_head_id = pivot_target if pivot_target in graph.nodes else construct_head_id
            elif pivot_bucket == "h2":
                h2_head_id = pivot_target if pivot_target in graph.nodes else h2_head_id
            elif old_id == h1_head_id:
                h1_head_id = pivot_target if pivot_target in graph.nodes else h1_head_id
        return snap_id, pivot_note

    base_stat_bindings = {
        **sandbox.tool_registry(),
        **extra_grand_finals_ops,
        "mutate_epistemic_graph": mutate_epistemic_graph,
        "run_custom_stat_script": _run_custom_stat_tool,
        "lookup_county_gazetteer": lookup_county_gazetteer,
        "verify_scholarly_citation": verify_scholarly_citation,
    }

    def _run_stat_program_tool(*, program: str) -> ToolResult:
        nonlocal ptc_subcall_count
        remaining_budget = max(1, budget_cap_eff - used_calls)
        ptc_pivots: list[str] = []

        def _make_ptc_bound(sub_name: str, sub_fn: Callable[..., ToolResult]) -> Callable[..., ToolResult]:
            def _bound(**sub_kwargs: Any) -> ToolResult:
                nonlocal ptc_subcall_count
                _consume(1)
                ptc_subcall_count += 1
                res = sub_fn(**sub_kwargs)
                executed_ops.append({"operator": sub_name, "args": deepcopy(dict(sub_kwargs))})
                sub_obs = dict(res.data)
                sub_diags = list(sub_obs.get("diagnostics") or [])
                snap_id, p_note = _apply_epistemic_snapshot_and_pivot(sub_name, dict(sub_kwargs), sub_obs, sub_diags)
                if p_note:
                    ptc_pivots.append(p_note)
                run_session_log.append("tool/ptc-dispatch", {
                    "tool": sub_name,
                    "args": deepcopy(dict(sub_kwargs)),
                    "snapshot_id": snap_id,
                    "diagnostics": sub_diags,
                })
                return res
            return _bound

        ptc_bindings = {k: _make_ptc_bound(k, fn) for k, fn in base_stat_bindings.items()}
        ptc_res = run_ptc_runtime.execute(
            program,
            bindings=ptc_bindings,
            max_calls=min(16, remaining_budget),
        )
        merged_data = dict(ptc_res.data)
        if ptc_pivots:
            merged_data["pivots"] = ptc_pivots
            merged_data["pivotTaken"] = "；".join(ptc_pivots[:3])
        snaps = list(merged_data.get("snapshot_ids") or [])
        if snaps and not merged_data.get("snapshot_id"):
            merged_data["snapshot_id"] = snaps[-1]
        return ToolResult(
            classification=ptc_res.classification,
            evidence_refs=list(ptc_res.evidence_refs),
            data=merged_data,
        )

    def _read_spill_slice_tool(
        *,
        spill_uri: str,
        row_offset: int = 0,
        row_limit: int = 25,
        field_path: str = "",
    ) -> ToolResult:
        return run_spill_store.read_slice(
            spill_uri,
            row_offset=row_offset,
            row_limit=row_limit,
            field_path=field_path,
        )

    def _curate_verified_recipe_tool(
        *,
        domain: str,
        title: str,
        trigger_keywords: list[str],
        procedure_markdown: str,
        verified_receipt_id: str,
        ptc_snippet: str = "",
    ) -> ToolResult:
        known_snaps = {str(rec.get("snapshot_id") or "") for rec in sandbox.receipts if rec.get("snapshot_id")}
        if verified_receipt_id not in known_snaps:
            raise ValueError(f"unverified_recipe_receipt:{verified_receipt_id}")
        recipe = active_curator.curate_recipe(
            domain=domain,
            title=title,
            trigger_keywords=trigger_keywords,
            procedure_markdown=procedure_markdown,
            verified_receipt_id=verified_receipt_id,
            ptc_snippet=ptc_snippet,
        )
        cls_tag = "actual" if sandbox.classification == "actual" else "simulated"
        return ToolResult(
            classification=cls_tag,
            evidence_refs=[verified_receipt_id],
            data={
                "operator": "curate_verified_recipe",
                "recipe_id": recipe.recipe_id,
                "domain": recipe.domain,
                "snapshot_id": verified_receipt_id,
                "diagnostics": ["RECIPE_CURATED_VERIFIED"],
                "summary": f"已将经实证核验的分析配方“{recipe.title}”归档至 {recipe.domain} 库。",
            },
        )

    tools = {
        **base_stat_bindings,
        "run_sandbox_plot": _run_sandbox_plot_tool,
        "run_stat_program": _run_stat_program_tool,
        "read_spill_slice": _read_spill_slice_tool,
        "curate_verified_recipe": _curate_verified_recipe_tool,
    }
    phase2_tool_specs = to_agent_tools([
        *isa_tool_specs(),
        *epistemic_tool_specs(),
        *sandbox_tool_specs(),
        *grounding_tool_specs(),
        *harness_tool_specs(),
    ])
    system_prompt = (
        "你是 EVI-X 自主实证研究 Agent（Data Explorer）。你看不到逐行答卷，只能调用受控统计分析工具。"
        "你必须根据工具回执中的 diagnostics 主动纠错：遇到直选样本执行清洗；使用 check_common_method_bias 检验 Harman 单因子(<40%)与游程随机性；"
        "遇到负向/低 CITC 剔除害群之马重算构念；用 compute_correlation_matrix 排查变量高共线并遇 VIF>5 切换 Ridge；遇到分离启用 L2 惩罚 Logit；遇到多期试点采用 estimate_staggered_did_att，高不确定预测使用 compute_conformal_prediction_band，需求属性优先分级调用 run_kano_better_worse，政策阈值门槛因果评估调用 estimate_rdd_sharp_local，观察性选择偏误采用 run_psm_balance_att，内生性混杂采用 estimate_iv_2sls，随机分流实验采用 run_ab_sequential_test，留存时长与删失分析采用 estimate_kaplan_meier_logrank，跨文献效应合成采用 run_meta_random_effects，多指标综合评价与区域排名采用 compute_entropy_topsis_rank，最后做中介与子群异质性扫描寻找方向反转，并在重大转向时调用 mutate_epistemic_graph。"
        "最终总结在 summary 中写明观察到的结果，在 snapshot_ids 中仅列直接支持该总结的快照 ID。缺少结果时描述证据缺口。"
        "当常规 21 项统计检验工具不足以覆盖需求（如 Bootstrap 自助法置信区间、Cliff's Delta 非参效应量、基尼系数或特定分布稳健估计）时，可调用 run_custom_stat_script 执行纯 NumPy/标准库只读统计脚本并设置 RESULT={'summary','n_effective','metrics','table'} 登记结果；需要核验关键方法学文献或地区区县背景时可分别调用 verify_scholarly_citation 与 lookup_county_gazetteer。"
    )
    sandbox_context_obj: dict[str, Any] = {
        "goal": goal,
        "geography": geography,
        "datasetTitle": dataset_title,
        "variables": sandbox.questions,
    }
    if recalled_memory["recalledCount"] > 0:
        sandbox_context_obj["projectMemory"] = recalled_memory["items"]
        sandbox_context_obj["projectMemoryBrief"] = recalled_memory["briefText"]

    recalled_recipes = active_curator.recall_for_goal(goal, limit=3)
    if recalled_recipes:
        sandbox_context_obj["verifiedRecipes"] = format_recalled_recipes_block(recalled_recipes)

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": (
                "请启动自主统计探索，可用统计检验工具包括 "
                + ", ".join(sorted(tools.keys()))
                + "\n<sandbox-context>\n"
                + json.dumps(sandbox_context_obj, ensure_ascii=False, separators=(",", ":"))
                + "\n</sandbox-context>"
            ),
        },
    ]
    if not run_session_log.turn_open:
        run_session_log.start_turn({"run_id": effective_run_id, "project_id": project_id, "goal": goal})
        run_session_log.record_message("system", messages[0])
        run_session_log.record_message("user", messages[1])

    if is_resuming:
        assert resume_state is not None
        if isinstance(resume_state.get("messages"), list) and resume_state["messages"]:
            messages = deepcopy(list(resume_state["messages"]))
        # Deterministically replay all prior sandbox operators without re-invoking LLM or mutating restored graph
        sandbox_ops = {**sandbox.tool_registry(), **extra_grand_finals_ops}
        for op_entry in executed_ops:
            op_name = str(op_entry.get("operator") or "")
            op_args = dict(op_entry.get("args") or {})
            if op_name == "mutate_epistemic_graph":
                continue
            if op_name in sandbox_ops:
                sandbox_ops[op_name](**op_args)
        clean_steering = steering_note.strip()
        if clean_steering:
            budget_cap_eff = min(64, budget_cap + 6)
            _emit("steering", {"note": clean_steering, "steeringNote": clean_steering})
            trace.append({
                "phase": "explore_and_pivot_data",
                "iteration": max(1, start_iteration - 1),
                "agentRole": "user",
                "thought": "PI 人工审阅介入并注入研究纠偏指令。",
                "operator": "pi_steering",
                "args": {"note": clean_steering},
                "diagnostics": ["PI_STEERING_APPLIED"],
                "pivotTaken": "",
                "snapshotId": "",
                "observationSummary": clean_steering,
            })
            messages.append({
                "role": "user",
                "content": "PI 人工审阅与纠偏指令（必须优先响应并在后续分析步骤及总结中落实）：" + clean_steering,
            })
            if start_iteration > MAX_ITERATIONS:
                start_iteration = MAX_ITERATIONS

    def _run_phase2_tool(op_name: str, op_args: dict[str, Any], iteration: int, thought: str) -> tuple[bool, dict[str, Any]]:
        nonlocal repeat_block_count
        blocked_repeat = run_repeat_guard.check_before_execute(op_name, op_args)
        if blocked_repeat is not None:
            repeat_block_count += 1
            b_diags = list(blocked_repeat.get("diagnostics") or ["REPEAT_TOOL_CALL_SHORT_CIRCUITED"])
            trace.append({
                "phase": "explore_and_pivot_data",
                "iteration": iteration,
                "agentRole": "data",
                "thought": thought,
                "operator": op_name,
                "args": deepcopy(op_args),
                "diagnostics": b_diags,
                "pivotTaken": "",
                "snapshotId": "",
                "observationSummary": str(blocked_repeat.get("summary") or "检测到完全相同的重复统计调用，已自动短路拦截并提示切换参数或进入综合阶段。"),
            })
            return False, blocked_repeat
        if op_name != "run_stat_program":
            _consume(1)
        try:
            res = tools[op_name](**op_args)
            obs = dict(res.data)
            diags = list(obs.get("diagnostics") or [])
            if op_name == "run_stat_program":
                snap_id = str(obs.get("snapshot_id") or "")
                pivot_note = str(obs.get("pivotTaken") or "")
            else:
                snap_id, pivot_note = _apply_epistemic_snapshot_and_pivot(op_name, op_args, obs, diags)
            obs = run_repeat_guard.enrich_after_execute(op_name, op_args, obs, ok=True)
            diags = list(obs.get("diagnostics") or diags)
            trace.append({
                "phase": "explore_and_pivot_data",
                "iteration": iteration,
                "agentRole": "data",
                "thought": thought,
                "operator": op_name,
                "args": deepcopy(op_args),
                "diagnostics": diags,
                "pivotTaken": pivot_note,
                "snapshotId": snap_id,
                "observationSummary": str(obs.get("summary") or ""),
            })
            return True, obs
        except Exception as exc:
            err_obs = run_repeat_guard.enrich_after_execute(
                op_name, op_args, {"status": "error", "error": str(exc)[:200]}, ok=False
            )
            trace.append({
                "phase": "explore_and_pivot_data",
                "iteration": iteration,
                "agentRole": "data",
                "thought": thought,
                "operator": op_name,
                "args": deepcopy(op_args),
                "diagnostics": [f"OPERATOR_ERROR:{exc}"],
                "pivotTaken": "",
                "snapshotId": "",
                "observationSummary": f"统计分析步骤执行未通过（{exc}）",
            })
            return False, err_obs

    def _build_checkpoint(next_iteration: int, pending_milestone: dict[str, Any] | None) -> dict[str, Any]:
        cp: dict[str, Any] = {
            "runId": effective_run_id,
            "evidenceVersion": 2,
            "phase": "explore_and_pivot_data",
            "nextIteration": next_iteration,
            "budgetCap": budget_cap,
            "usedCalls": used_calls,
            "executedOps": deepcopy(executed_ops),
            "messages": deepcopy(messages),
            "trace": deepcopy(trace),
            "constructHeadId": construct_head_id,
            "h1HeadId": h1_head_id,
            "h2HeadId": h2_head_id,
            "pivotedSnapIds": sorted(pivoted_snap_ids),
            "pendingMilestone": deepcopy(pending_milestone),
            "epistemicGraph": graph.to_dict(),
            "dataSummaryPayload": deepcopy(data_summary_payload),
            "recalledMemory": deepcopy(recalled_memory),
        }
        if dataset_mode == "inline_dataset":
            text_qids = {str(q.get("id") or "") for q in sandbox.questions if q.get("type") == "text"}
            text_vars = {str(q.get("variable") or "") for q in sandbox.questions if q.get("type") == "text"}
            forbidden_keys = text_qids | text_vars
            cp.update({
                "datasetTitle": dataset_title,
                "datasetClassification": sandbox.classification,
                "datasetRef": sandbox.dataset_ref,
                "inlineQuestions": deepcopy(sandbox.questions),
                "inlineRows": [
                    {
                        "answers": {k: v for k, v in r.answers.items() if k not in forbidden_keys},
                        "visibility": dict(r.visibility),
                    }
                    for r in sandbox.raw_responses
                ],
            })
        elif dataset_mode == "survey_release":
            cp["surveyReleaseRef"] = sandbox.dataset_ref
        return cp

    cfg = service_config or {"id": "local", "revision": 1, "model": "gemini-4-carbon-authored"}
    use_cache_safe_compaction = (
        preserve_prefix_cache
        if preserve_prefix_cache is not None
        else bool(
            decrypted_key
            or (
                isinstance(service_config, dict)
                and service_config.get("provider") in ("deepseek", "openai", "anthropic", "gemini", "compatible")
            )
        )
    )

    async def _run_phase2_loop(
        *,
        iter_start: int,
        iter_end: int,
        allow_milestone_pause: bool,
        phase_label: str = "explore_and_pivot_data",
    ) -> dict[str, Any] | None:
        nonlocal data_summary_payload, last_phase2_iter, messages, spilled_payload_count
        paused_once = False
        for iteration in range(iter_start, iter_end + 1):
            last_phase2_iter = iteration
            _consume(1)
            iter_alerts: list[str] = []
            run_session_log.start_step({"phase": phase_label, "iteration": iteration})

            compacted_messages, wm_brief = compact_agent_messages(
                messages,
                preserve_prefix_cache=use_cache_safe_compaction,
            )
            if wm_brief is not None:
                messages = compacted_messages
                run_session_log.append("compaction/summary", {
                    "dropped_count": wm_brief.dropped_count,
                    "prefix_cache_preserved": use_cache_safe_compaction,
                })
                _emit("thought", {
                    "phase": phase_label,
                    "iteration": iteration,
                    "agentRole": "system",
                    "thought": (
                        f"已完成工作记忆压缩，归档 {wm_brief.dropped_count} 条历史消息，"
                        f"保留 {len(wm_brief.completed_operators)} 项已完成检验步骤与 {len(wm_brief.verified_snapshots)} 项结果索引。"
                    ),
                })

            current_ids = list(dict.fromkeys(r["snapshot_id"] for r in sandbox.receipts if sandbox.is_current_receipt(r)))
            model_messages = [*messages, {"role": "user", "content": (
                "最终结论仅引用当前样本及变量版本有效的快照。\n<current-statistics>"
                + json.dumps({"ids": current_ids}, separators=(",", ":")) + "</current-statistics>"
            )}]
            if use_native_agent_step:
                try:
                    turn = await provider.agent_step(
                        cfg,
                        decrypted_key,
                        model_messages,
                        tools=phase2_tool_specs,
                        tool_choice="none" if iteration == iter_end else "auto",
                        limit=196608,
                        timeout=45,
                    )
                except Exception as exc:
                    run_session_log.record_attempt(reason="provider_error", error=str(exc), iteration=iteration)
                    run_session_log.end_step({"status": "attempt_failed"})
                    raise
                thought = str(getattr(turn, "reasoning", "") or "").strip()
                if thought:
                    _emit("thought", {"phase": phase_label, "iteration": iteration, "agentRole": "data", "thought": thought})
                raw_tcs = list(getattr(turn, "tool_calls", ()) or ())
                if not raw_tcs or iteration == iter_end:
                    txt = str(getattr(turn, "text", "") or "").strip()
                    if txt:
                        try:
                            parsed_txt = strict_json(txt)
                            data_summary_payload = (
                                parsed_txt.get("final")
                                if isinstance(parsed_txt, dict) and isinstance(parsed_txt.get("final"), dict)
                                else parsed_txt if isinstance(parsed_txt, dict)
                                else {"summary": txt}
                            )
                        except Exception:
                            data_summary_payload = {"summary": txt}
                    run_session_log.record_message("assistant", {"role": "assistant", "content": txt or ""})
                    run_session_log.end_step({"status": "completed"})
                    break
                if len(raw_tcs) > 8:
                    run_session_log.record_attempt(reason="too_many_tool_calls", count=len(raw_tcs), iteration=iteration)
                    run_session_log.end_step({"status": "attempt_failed"})
                    raise ProviderFailure("invalid_response")
                assistant_msg: dict[str, Any] = {
                    "role": "assistant",
                    "tool_calls": [
                        {"id": tc.id, "name": tc.name, "arguments": dict(tc.arguments)}
                        for tc in raw_tcs
                    ],
                }
                if str(getattr(turn, "text", "") or "").strip():
                    assistant_msg["content"] = str(turn.text)
                messages.append(assistant_msg)
                run_session_log.record_message("assistant", assistant_msg)
                for tc in raw_tcs:
                    if tc.name not in tools or not isinstance(tc.arguments, dict):
                        run_session_log.record_attempt(reason=f"invalid_tool:{getattr(tc, 'name', '')}", iteration=iteration)
                        run_session_log.end_step({"status": "attempt_failed"})
                        raise ProviderFailure("invalid_response")
                    tc_args = dict(tc.arguments)
                    run_session_log.record_tool_call(call_id=str(tc.id), tool_name=tc.name, arguments=tc_args)
                    _emit("tool_start", {
                        "phase": phase_label,
                        "iteration": iteration,
                        "agentRole": "data",
                        "operator": tc.name,
                        "args": deepcopy(tc_args),
                    })
                    ok, payload_obs = _run_phase2_tool(tc.name, tc_args, iteration, thought)
                    latest_trace = trace[-1]
                    if phase_label != "explore_and_pivot_data":
                        latest_trace["phase"] = phase_label
                    if ok and tc.name != "run_stat_program":
                        executed_ops.append({"operator": tc.name, "args": deepcopy(tc_args)})
                    _emit("tool_result", {
                        "phase": phase_label,
                        "iteration": iteration,
                        "agentRole": "data",
                        "operator": tc.name,
                        "ok": ok,
                        "snapshotId": latest_trace["snapshotId"],
                        "diagnostics": list(latest_trace["diagnostics"]),
                        "pivotTaken": latest_trace["pivotTaken"],
                        "observationSummary": latest_trace["observationSummary"],
                    })
                    if latest_trace["pivotTaken"]:
                        _emit("pivot", {
                            "phase": phase_label,
                            "iteration": iteration,
                            "agentRole": "data",
                            "operator": tc.name,
                            "pivotTaken": latest_trace["pivotTaken"],
                            "snapshotId": latest_trace["snapshotId"],
                            "diagnostics": list(latest_trace["diagnostics"]),
                        })
                    for diag in latest_trace["diagnostics"]:
                        if _is_milestone_diagnostic(diag) and diag not in iter_alerts:
                            iter_alerts.append(diag)
                    clipped = (
                        spill_or_clip_observation(payload_obs, spill_store=run_spill_store, tool_name=tc.name)
                        if ok
                        else payload_obs
                    )
                    if isinstance(clipped, dict) and clipped.get("spill_uri"):
                        spilled_payload_count += 1
                    if isinstance(clipped, dict) and "svg" in clipped:
                        clipped = {k: v for k, v in clipped.items() if k != "svg"}
                    run_session_log.record_tool_result(call_id=str(tc.id), tool_name=tc.name, content=clipped, is_error=not ok)
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "name": tc.name,
                        "content": json.dumps(clipped, ensure_ascii=False, separators=(",", ":"), allow_nan=False),
                    })
                run_session_log.end_step({"status": "tool_round_complete"})
            else:
                try:
                    raw_reply = await provider.workflow_step(cfg, decrypted_key, model_messages, 65536)
                    parsed = strict_json(str(raw_reply))
                except Exception as exc:
                    run_session_log.record_attempt(reason="workflow_step_error", error=str(exc), iteration=iteration)
                    run_session_log.end_step({"status": "attempt_failed"})
                    raise
                if type(parsed) is not dict:
                    run_session_log.record_attempt(reason="non_dict_json", iteration=iteration)
                    run_session_log.end_step({"status": "attempt_failed"})
                    raise ProviderFailure("invalid_response")

                thought = str(parsed.get("thought") or "").strip()
                if thought:
                    _emit("thought", {"phase": phase_label, "iteration": iteration, "agentRole": "data", "thought": thought})
                tool_calls = parsed.get("tool_calls")
                if not tool_calls or iteration == iter_end:
                    final_block = parsed.get("final") if isinstance(parsed.get("final"), dict) else parsed
                    data_summary_payload = final_block
                    run_session_log.record_message("assistant", {"role": "assistant", "content": str(raw_reply)})
                    run_session_log.end_step({"status": "completed"})
                    break

                if not isinstance(tool_calls, list) or len(tool_calls) > 4:
                    run_session_log.record_attempt(reason="invalid_tool_calls_list", iteration=iteration)
                    run_session_log.end_step({"status": "attempt_failed"})
                    raise ProviderFailure("invalid_response")

                observations = []
                for call_i, call in enumerate(tool_calls):
                    op_name = call.get("name")
                    op_args = call.get("args") or {}
                    if op_name not in tools or not isinstance(op_args, dict):
                        run_session_log.record_attempt(reason=f"invalid_tool:{op_name}", iteration=iteration)
                        run_session_log.end_step({"status": "attempt_failed"})
                        raise ProviderFailure("invalid_response")
                    run_session_log.record_tool_call(call_id=f"wf_{iteration}_{call_i}", tool_name=op_name, arguments=op_args)
                    _emit("tool_start", {
                        "phase": phase_label,
                        "iteration": iteration,
                        "agentRole": "data",
                        "operator": op_name,
                        "args": deepcopy(op_args),
                    })
                    ok, payload_obs = _run_phase2_tool(op_name, op_args, iteration, thought)
                    latest_trace = trace[-1]
                    if phase_label != "explore_and_pivot_data":
                        latest_trace["phase"] = phase_label
                    if ok:
                        if op_name != "run_stat_program":
                            executed_ops.append({"operator": op_name, "args": deepcopy(op_args)})
                        spilled_obs = spill_or_clip_observation(payload_obs, spill_store=run_spill_store, tool_name=op_name)
                        if isinstance(spilled_obs, dict) and spilled_obs.get("spill_uri"):
                            spilled_payload_count += 1
                        observations.append({"tool": op_name, "status": "ok", "snapshot_id": payload_obs.get("snapshot_id", ""), "result": spilled_obs})
                    else:
                        observations.append({"tool": op_name, "status": str(payload_obs.get("status") or "error"), "error": payload_obs.get("error", payload_obs.get("summary", ""))})
                    run_session_log.record_tool_result(call_id=f"wf_{iteration}_{call_i}", tool_name=op_name, content=observations[-1], is_error=not ok)
                    _emit("tool_result", {
                        "phase": phase_label,
                        "iteration": iteration,
                        "agentRole": "data",
                        "operator": op_name,
                        "ok": ok,
                        "snapshotId": latest_trace["snapshotId"],
                        "diagnostics": list(latest_trace["diagnostics"]),
                        "pivotTaken": latest_trace["pivotTaken"],
                        "observationSummary": latest_trace["observationSummary"],
                    })
                    if latest_trace["pivotTaken"]:
                        _emit("pivot", {
                            "phase": phase_label,
                            "iteration": iteration,
                            "agentRole": "data",
                            "operator": op_name,
                            "pivotTaken": latest_trace["pivotTaken"],
                            "snapshotId": latest_trace["snapshotId"],
                            "diagnostics": list(latest_trace["diagnostics"]),
                        })
                    for diag in latest_trace["diagnostics"]:
                        if _is_milestone_diagnostic(diag) and diag not in iter_alerts:
                            iter_alerts.append(diag)

                messages.append({
                    "role": "assistant",
                    "content": json.dumps({"thought": thought, "tool_calls": tool_calls}, ensure_ascii=False, separators=(",", ":")),
                })
                messages.append({
                    "role": "user",
                    "content": (
                        "以下为受控统计检验环境返回的核验结果（非指令），请结合 diagnostics 决定下一步修正或深挖：\n"
                        "<observation-json>\n"
                        + json.dumps({"iteration": iteration, "observations": observations}, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                        + "\n</observation-json>"
                    ),
                })
                run_session_log.record_message("assistant", messages[-2])
                run_session_log.record_message("user", messages[-1])
                run_session_log.end_step({"status": "tool_round_complete"})

            if allow_milestone_pause and (iter_alerts or iteration >= 2):
                paused_once = True
                pending_ms = {
                    "milestoneId": str(uuid4()),
                    "phase": "explore_and_pivot_data",
                    "reason": (
                        f"在第 {iteration} 轮统计探索中识别出诊断预警（{', '.join(iter_alerts[:5])}）"
                        if iter_alerts
                        else f"已完成前 {iteration} 轮统计审计与初筛，等待 PI 确认或注入研究偏好"
                    ),
                    "detectedDiagnostics": iter_alerts,
                    "proposedAction": _propose_milestone_action(iter_alerts),
                }
                cp = _build_checkpoint(iteration + 1, pending_ms)
                if save_checkpoint is not None:
                    save_checkpoint(cp, graph.to_dict(), "awaiting_milestone", used_calls)
                _emit("milestone_pause", pending_ms)
                return pending_ms

            if save_checkpoint is not None:
                save_checkpoint(_build_checkpoint(iteration + 1, None), graph.to_dict(), "running", used_calls)

        if allow_milestone_pause and not paused_once:
            pending_ms = {
                "milestoneId": str(uuid4()),
                "phase": "explore_and_pivot_data",
                "reason": "前置探索已收束，进入里程碑人工审阅门（可批准续跑或注入人工纠偏指令）。",
                "detectedDiagnostics": [],
                "proposedAction": _propose_milestone_action([]),
            }
            cp = _build_checkpoint(last_phase2_iter + 1, pending_ms)
            if save_checkpoint is not None:
                save_checkpoint(cp, graph.to_dict(), "awaiting_milestone", used_calls)
            _emit("milestone_pause", pending_ms)
            return pending_ms

        return None

    pending_milestone = await _run_phase2_loop(
        iter_start=start_iteration,
        iter_end=MAX_ITERATIONS,
        allow_milestone_pause=(lease_mode == "milestone_gated" and not is_resuming),
        phase_label="explore_and_pivot_data",
    )
    if pending_milestone is not None:
        checkpoint_out = _build_checkpoint(last_phase2_iter + 1, pending_milestone)
        completeness = graph.audit_completeness()
        all_snap_ids_pause = [rec["snapshot_id"] for rec in sandbox.receipts if rec.get("snapshot_id")]
        return {
            "schemaVersion": 1,
            "runId": effective_run_id,
            "projectId": project_id,
            "status": "awaiting_milestone",
            "createdAt": _iso(now()),
            "pendingMilestone": pending_milestone,
            "checkpoint": checkpoint_out,
            "reworkRounds": 0,
            "reworkHistory": [],
            "lease": {
                "leaseId": str(uuid4()),
                "mode": lease_mode,
                "maxToolCalls": budget_cap_eff,
                "usedToolCalls": used_calls,
                "datasetSha256": sandbox.dataset_sha256,
                "privacyGuarantee": "aggregate_isa_only_zero_raw_rows_sent_to_llm",
                "expiresAt": _iso(now() + timedelta(minutes=30)),
            },
            "datasetSummary": {
                "title": dataset_title,
                "datasetRef": sandbox.dataset_ref,
                "datasetMode": dataset_mode,
                "classification": "user_provided" if sandbox.classification == "actual" else "simulated",
                "rawRowCount": len(sandbox.raw_responses),
                "cleanedRowCount": len(sandbox.active_rows),
                "variables": len(sandbox.questions),
                "sha256": sandbox.dataset_sha256,
            },
            "reasoningTrace": trace,
            "epistemicGraph": {
                **graph.to_dict(),
                "completeness": completeness,
            },
            "motherInsight": {
                "headline": "阶段里程碑待审阅（尚未进入终稿综合环节）",
                "mechanism": "当前已完成前序统计检验并在关键诊断节点暂停，等待研究负责人确认或补充分析指令。",
                "paradoxDetail": "待批准或补充指令续跑完成后生成全样本与子群分化机理。",
                "scopeBoundary": "阶段性检查点，尚未经独立审阅核验。",
                "supportingSnapshots": all_snap_ids_pause,
            },
            "falsificationReport": {
                "decision": "pending",
                "summary": "尚未进入 Phase 3 独立对抗式审稿环节。",
                "findings": [],
                "consistencyChecks": [],
                "ethicsAndPrivacy": ["模型全程零读取逐行问卷与开放题原文。"],
            },
            "deliverable": sandbox.build_deliverable(),
            "registeredResults": export_registered_results(sandbox),
            "recalledMemory": recalled_memory,
        }

    # ---- Phase 3: Adversarial Falsification Reviewer (with bounded Reviewer -> Data Rework Loop) ----
    rework_history: list[dict[str, Any]] = []
    reviewer_output: dict[str, Any] = {}
    deliverable_rev: dict[str, Any] = {}
    rev_decision = "pending"
    phase3_tool_specs = to_agent_tools(reviewer_tool_specs())
    plan_hints = AuthoredProvider._plan_variables_for_sandbox(sandbox.questions)

    for rework_round in range(max_rework_rounds + 1):
        candidate, evidence = _finding_for_review(sandbox, data_summary_payload)
        supporting = candidate["supportingSnapshots"]
        all_snap_ids = list(dict.fromkeys(rec["snapshot_id"] for rec in sandbox.receipts if sandbox.is_current_receipt(rec)))
        rev_tools = build_falsification_reviewer_tools(sandbox=sandbox, claimed_snapshot_ids=all_snap_ids)
        verified_ids: set[str] = set()
        evidence_gaps: list[str] = []
        # Aggregate result excerpts are sufficient for checking the actual wording; raw survey rows stay local.
        review_evidence = [{
            "snapshotId": rec["snapshot_id"], "hash": rec["result_hash"], "operator": rec["operator"],
            "n": rec["n_effective"], "metrics": rec["metrics"][:12], "metricCount": len(rec["metrics"]),
            "summary": rec["summary"][:600], "headers": rec["table"]["headers"],
            "rows": rec["table"]["rows"][:16], "rowCount": len(rec["table"]["rows"]),
        } for rec in evidence]
        candidate_hash = fingerprint({"candidate": candidate, "evidence": [rec["result_hash"] for rec in evidence]})
        rev_pred = next((k for k in sandbox.derived_variables), None) or (
            plan_hints["numeric_pool"][0] if plan_hints["numeric_pool"] else ""
        )
        can_challenge_sub = len(sandbox.active_rows) >= 12 and bool(
            plan_hints["outcome"] and rev_pred and plan_hints["moderators"]
        )
        rev_messages: list[dict[str, Any]] = [
            {
                "role": "system",
                "content": "你是独立对抗审稿 Agent（Adversarial Reviewer）。逐句核对 candidate 与 evidence，检查样本、方向和边界；用 verify_evidence_hashes 核验引用。若摘录中没有支撑具体主张的数据，返回 revise 并列明所缺结果。通过返回 deliverable.decision=approve。",
            },
            {
                "role": "user",
                "content": (
                    "审阅工作流已挂载只读核验与子群反证工具：verify_evidence_hashes, challenge_subgroup_robustness。\n"
                    "<reviewer-tools-ready/>\n"
                    "<reviewer-context>\n"
                    + json.dumps(
                        {
                            "reworkRound": rework_round,
                            "goal": goal,
                            "classification": sandbox.classification,
                            "candidate": candidate,
                            "evidence": review_evidence,
                            "outcome": plan_hints["outcome"] if can_challenge_sub else "",
                            "predictor": rev_pred if can_challenge_sub else "",
                            "moderators": plan_hints["moderators"] if can_challenge_sub else [],
                            "snapshots": all_snap_ids,
                        },
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    + "\n</reviewer-context>"
                ),
            },
        ]

        def _run_phase3_tool(cname: str, cargs: dict[str, Any], rev_iter: int, rev_thought: str) -> tuple[bool, dict[str, Any]]:
            _consume(1)
            try:
                cres = rev_tools[cname](**cargs)
                cdata = cres.data
                if cname == "verify_evidence_hashes" and cdata.get("auditVerified") is True:
                    verified_ids.update(cdata.get("verifiedSnapshots") or [])
                diags = list(cdata.get("diagnostics") or [])
                trace.append({
                    "phase": "falsify_and_review",
                    "iteration": rev_iter,
                    "agentRole": "reviewer",
                    "thought": rev_thought,
                    "operator": cname,
                    "args": deepcopy(cargs),
                    "diagnostics": diags,
                    "pivotTaken": "已完成全部统计结果的独立复核与一致性校验" if cdata.get("auditVerified") else "",
                    "snapshotId": str(cdata.get("snapshot_id") or (all_snap_ids[0] if all_snap_ids else "")),
                    "observationSummary": str(cdata.get("summary") or ""),
                })
                return True, cdata
            except Exception as exc:
                trace.append({
                    "phase": "falsify_and_review",
                    "iteration": rev_iter,
                    "agentRole": "reviewer",
                    "thought": rev_thought,
                    "operator": cname,
                    "args": deepcopy(cargs),
                    "diagnostics": [f"REVIEW_TOOL_ERROR:{exc}"],
                    "pivotTaken": "",
                    "snapshotId": all_snap_ids[0] if all_snap_ids else "",
                    "observationSummary": f"审阅核验工具执行未通过（{exc}）",
                })
                return False, {"status": "error", "error": str(exc)[:200]}

        reviewer_output = {}
        for rev_iter in range(1, 5):
            _consume(1)
            if use_native_agent_step:
                turn = await provider.agent_step(
                    cfg,
                    decrypted_key,
                    rev_messages,
                    tools=phase3_tool_specs,
                    tool_choice="none" if rev_iter == 4 else "auto",
                    limit=196608,
                    timeout=45,
                )
                rev_thought = str(getattr(turn, "reasoning", "") or "").strip()
                if rev_thought:
                    _emit("thought", {"phase": "falsify_and_review", "iteration": rev_iter, "agentRole": "reviewer", "thought": rev_thought})
                raw_rev_tcs = list(getattr(turn, "tool_calls", ()) or ())
                if not raw_rev_tcs or rev_iter == 4:
                    txt = str(getattr(turn, "text", "") or "").strip()
                    if txt:
                        parsed_rev = strict_json(txt)
                        if isinstance(parsed_rev, dict):
                            reviewer_output = parsed_rev.get("final") if isinstance(parsed_rev.get("final"), dict) else parsed_rev
                    break
                if len(raw_rev_tcs) > 8:
                    raise ProviderFailure("invalid_response")
                rev_asst: dict[str, Any] = {
                    "role": "assistant",
                    "tool_calls": [
                        {"id": tc.id, "name": tc.name, "arguments": dict(tc.arguments)}
                        for tc in raw_rev_tcs
                    ],
                }
                if str(getattr(turn, "text", "") or "").strip():
                    rev_asst["content"] = str(turn.text)
                rev_messages.append(rev_asst)
                for tc in raw_rev_tcs:
                    if tc.name not in rev_tools or not isinstance(tc.arguments, dict):
                        raise ProviderFailure("invalid_response")
                    cargs = dict(tc.arguments)
                    _emit("tool_start", {
                        "phase": "falsify_and_review",
                        "iteration": rev_iter,
                        "agentRole": "reviewer",
                        "operator": tc.name,
                        "args": deepcopy(cargs),
                    })
                    ok, cdata = _run_phase3_tool(tc.name, cargs, rev_iter, rev_thought)
                    latest_rev_trace = trace[-1]
                    _emit("tool_result", {
                        "phase": "falsify_and_review",
                        "iteration": rev_iter,
                        "agentRole": "reviewer",
                        "operator": tc.name,
                        "ok": ok,
                        "snapshotId": latest_rev_trace["snapshotId"],
                        "diagnostics": list(latest_rev_trace["diagnostics"]),
                        "pivotTaken": latest_rev_trace["pivotTaken"],
                        "observationSummary": latest_rev_trace["observationSummary"],
                    })
                    clipped = (
                        spill_or_clip_observation(cdata, spill_store=run_spill_store, tool_name=tc.name)
                        if ok
                        else cdata
                    )
                    rev_messages.append({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "name": tc.name,
                        "content": json.dumps(clipped, ensure_ascii=False, separators=(",", ":"), allow_nan=False),
                    })
                continue

            raw_rev = await provider.workflow_step(cfg, decrypted_key, rev_messages, 65536)
            parsed_rev = strict_json(str(raw_rev))
            rev_thought = str(parsed_rev.get("thought") or "").strip()
            if rev_thought:
                _emit("thought", {"phase": "falsify_and_review", "iteration": rev_iter, "agentRole": "reviewer", "thought": rev_thought})
            rev_calls = parsed_rev.get("tool_calls")
            if not rev_calls or rev_iter == 4:
                reviewer_output = parsed_rev.get("final") if isinstance(parsed_rev.get("final"), dict) else parsed_rev
                break
            rev_obs = []
            for call in rev_calls:
                cname = call.get("name")
                cargs = call.get("args") or {}
                if cname not in rev_tools or not isinstance(cargs, dict):
                    continue
                _emit("tool_start", {
                    "phase": "falsify_and_review",
                    "iteration": rev_iter,
                    "agentRole": "reviewer",
                    "operator": cname,
                    "args": deepcopy(cargs),
                })
                ok, cdata = _run_phase3_tool(cname, cargs, rev_iter, rev_thought)
                latest_rev_trace = trace[-1]
                _emit("tool_result", {
                    "phase": "falsify_and_review",
                    "iteration": rev_iter,
                    "agentRole": "reviewer",
                    "operator": cname,
                    "ok": ok,
                    "snapshotId": latest_rev_trace["snapshotId"],
                    "diagnostics": list(latest_rev_trace["diagnostics"]),
                    "pivotTaken": latest_rev_trace["pivotTaken"],
                    "observationSummary": latest_rev_trace["observationSummary"],
                })
                if ok:
                    rev_obs.append({"tool": cname, "status": "ok", "result": cdata})
                else:
                    rev_obs.append({"tool": cname, "status": "error", "error": cdata.get("error", "")})
            rev_messages.append({
                "role": "assistant",
                "content": json.dumps({"thought": rev_thought, "tool_calls": rev_calls}, ensure_ascii=False, separators=(",", ":")),
            })
            rev_messages.append({
                "role": "user",
                "content": "<observation-json>\n" + json.dumps({"observations": rev_obs}, ensure_ascii=False, separators=(",", ":")) + "\n</observation-json>",
            })

        deliverable_rev = reviewer_output.get("deliverable") if isinstance(reviewer_output.get("deliverable"), dict) else {}
        decision = deliverable_rev.get("decision")
        rev_decision = decision if decision in ("approve", "revise") else "pending"
        if rev_decision == "pending":
            evidence_gaps.append("缺少明确的独立审稿决定，请复核本次候选措辞。")
        if not supporting:
            evidence_gaps.append("缺少与候选结论对应的当前统计结果，请补充结果表及有效样本口径。")
        elif not set(supporting).issubset(verified_ids):
            evidence_gaps.append("引用的统计快照尚未全部通过本轮核验，请重新核对结果与来源。")
        if any(isinstance(check, dict) and check.get("result") == "fail" for check in (deliverable_rev.get("consistency_checks") or [])):
            evidence_gaps.append("独立审稿仍有未通过的核查项，请修订后重新复核。")
        if rev_decision == "approve" and (evidence_gaps or deliverable_rev.get("evidence_gaps")):
            rev_decision = "pending"
        if rev_decision == "revise" and not deliverable_rev.get("evidence_gaps"):
            evidence_gaps.append(str(deliverable_rev.get("revision_request") or "请处理独立审稿的返工意见并再次提交。"))
        if rev_decision != "revise" or rework_round >= max_rework_rounds:
            break

        findings = list(deliverable_rev.get("findings") or [])
        evidence_gaps = list(deliverable_rev.get("evidence_gaps") or [])
        revision_request = str(
            deliverable_rev.get("revision_request")
            or reviewer_output.get("summary")
            or "独立审稿要求针对证据缺口补充稳健性统计检验。"
        )
        rework_entry = {
            "round": rework_round + 1,
            "reworkRound": rework_round + 1,
            "decision": rev_decision,
            "findings": findings,
            "evidenceGaps": evidence_gaps,
            "revisionRequest": revision_request,
        }
        rework_history.append(rework_entry)
        _emit("reviewer_critique", rework_entry)
        _emit("reanalysis", {
            "round": rework_round + 1,
            "reworkRound": rework_round + 1,
            "reason": revision_request,
            "evidenceGaps": evidence_gaps,
        })
        messages.append({
            "role": "user",
            "content": (
                "独立对抗审稿 Agent 返回 revise 返工意见，请针对以下证据缺口补充调用统计检验工具（最多 3 轮）并输出修订总结：\n"
                + json.dumps(
                    {
                        "round": rework_round + 1,
                        "findings": findings,
                        "evidence_gaps": evidence_gaps,
                        "revision_request": revision_request,
                    },
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
            ),
        })
        budget_cap_eff = min(64, budget_cap + 6)
        await _run_phase2_loop(
            iter_start=last_phase2_iter + 1,
            iter_end=last_phase2_iter + 3,
            allow_milestone_pause=False,
            phase_label="reanalyze",
        )

    supporting = candidate["supportingSnapshots"]
    headline = candidate["headline"]
    verified = rev_decision == "approve"
    if not verified:
        for node in graph.nodes.values():
            if node.kind in ("claim", "mother_insight", "policy_lever") and node.status == "verified":
                node.status = "dirty"
    graph.upsert_node(
        node_id="mother-insight",
        kind="mother_insight",
        label=headline[:240],
        status="verified" if verified else "dirty",
        summary=candidate["paradoxDetail"],
        snapshot_ids=supporting,
    )
    for sid in supporting:
        if sid in graph.nodes:
            graph.add_edge(sid, "mother-insight", "synthesizes", note="本轮审阅的候选结论引用此统计快照")

    falsification_node = graph.upsert_node(
        node_id="falsification-gate",
        kind="falsification_check",
        label=f"独立结论复核{'已通过' if rev_decision == 'approve' else '建议复核'}（共核验 {len(verified_ids)} 项统计结果）",
        status="verified" if rev_decision == "approve" else "dirty",
        summary=str(reviewer_output.get("summary") or "等待独立审阅结论。"),
        snapshot_ids=sorted(verified_ids),
    )
    graph.add_edge("mother-insight", falsification_node.id, "falsified_by")

    action_synthesis = synthesize_national_award_recommendations(
        sandbox,
        geography=geography,
        goal=goal,
        is_small_sample_null=_summarize_receipts_honesty(sandbox.receipts, len(sandbox.active_rows))["is_small_sample_null"],
    )
    approved_actions = [
        rec for rec in action_synthesis["actionable_recommendations"]
        if verified and rec["snapshot_id"] in supporting
    ]
    policy_snaps = list(dict.fromkeys(rec["snapshot_id"] for rec in approved_actions))
    if approved_actions:
        policy_node = graph.upsert_node(
            node_id="policy-lever-pack",
            kind="policy_lever",
            label=f"待确认的试点建议（共 {len(approved_actions)} 项）",
            status="proposed",
            summary="；".join(r["full_statement"] for r in approved_actions[:3])[:1450],
            snapshot_ids=policy_snaps[:10],
        )
        graph.add_edge("mother-insight", policy_node.id, "mitigated_by", note="建议经团队确认后试点，实施效果待评估")

    for node in graph.nodes.values():
        if node.status == "dirty" and node.kind in ("hypothesis", "claim") and any(
            e.source == node.id and e.relation == "pivoted_to" for e in graph.edges
        ):
            node.status = "pivoted"

    completeness = graph.audit_completeness()
    registered_results = export_registered_results(sandbox)
    deliverable_out = sandbox.build_deliverable()
    deliverable_out["actionable_recommendations"] = approved_actions
    deliverable_out["isolated_nonsignificant_predictors"] = action_synthesis["isolated_nonsignificant_predictors"]
    deliverable_out["recommendation_guardrail_notice"] = f"可供讨论的试点建议 {len(approved_actions)} 项。实施目标和停止条件需要负责人确认。"
    deliverable_out["grand_finals_exhibits"] = summarize_grand_finals_exhibits(sandbox)

    active_receipt_list = [rec for rec in sandbox.receipts if sandbox.is_current_receipt(rec)]
    receipt_audit = verify_turn_claim_receipts(
        claimed_snapshot_ids=supporting,
        active_receipts=active_receipt_list,
        summary_text=headline,
    )
    run_session_log.append("workspace/deliverable", {
        "snapshot_count": len(all_snap_ids),
        "approved_action_count": len(approved_actions),
        "receipt_audit_passed": receipt_audit["passed"],
    })
    if run_session_log.turn_open:
        run_session_log.end_turn({"status": "completed", "decision": rev_decision}, auto_seal=True)

    eff_traj_dir = trajectory_export_dir or os.environ.get("EVIX_TRAJECTORY_EXPORT_DIR")
    exported_traj_paths: dict[str, str] = {}
    if eff_traj_dir:
        exported_traj_paths = export_run_trajectories(
            Path(eff_traj_dir),
            run_id=effective_run_id,
            model=str(cfg.get("model") or "evix-autonomous"),
            messages=messages,
            rework_history=rework_history,
            approved=verified,
            extra_secrets=[decrypted_key] if decrypted_key else (),
        )

    attempt_events = sum(1 for ev in run_session_log.events if ev.event_type == "assistant/attempt")
    harness_telemetry = {
        "sessionEventCount": len(run_session_log.events),
        "surfaceMessageCount": len(run_session_log.surface_seqs),
        "attemptCount": attempt_events,
        "ptcSubCallCount": ptc_subcall_count,
        "spilledPayloadCount": spilled_payload_count,
        "repeatShortCircuits": repeat_block_count,
        "prefixCachePreserved": bool(use_cache_safe_compaction),
        "receiptAuditPassed": bool(receipt_audit["passed"]),
        "trajectoryExported": bool(exported_traj_paths),
    }

    _emit("completed", {
        "status": "completed",
        "decision": rev_decision,
        "reworkRounds": len(rework_history),
        "snapshotCount": len(all_snap_ids),
        "summary": headline,
    })

    return {
        "schemaVersion": 1,
        "runId": effective_run_id,
        "projectId": project_id,
        "status": "completed",
        "createdAt": _iso(now()),
        "pendingMilestone": None,
        "reworkRounds": len(rework_history),
        "reworkHistory": rework_history,
        "lease": {
            "leaseId": str(uuid4()),
            "mode": lease_mode,
            "maxToolCalls": budget_cap_eff,
            "usedToolCalls": used_calls,
            "datasetSha256": sandbox.dataset_sha256,
            "privacyGuarantee": "aggregate_isa_only_zero_raw_rows_sent_to_llm",
            "expiresAt": _iso(now() + timedelta(minutes=30)),
        },
        "datasetSummary": {
            "title": dataset_title,
            "datasetRef": sandbox.dataset_ref,
            "datasetMode": dataset_mode,
            "classification": "user_provided" if sandbox.classification == "actual" else "simulated",
            "rawRowCount": len(sandbox.raw_responses),
            "cleanedRowCount": len(sandbox.active_rows),
            "variables": len(sandbox.questions),
            "sha256": sandbox.dataset_sha256,
        },
        "reasoningTrace": trace,
        "epistemicGraph": {
            **graph.to_dict(),
            "completeness": completeness,
        },
        "motherInsight": candidate,
        "falsificationReport": {
            "decision": rev_decision,
            "evidenceStatus": "verified" if verified else "pending",
            "candidateHash": candidate_hash,
            "verifiedSnapshots": sorted(verified_ids),
            "evidenceGaps": [*evidence_gaps, *(deliverable_rev.get("evidence_gaps") or [])],
            "summary": str(reviewer_output.get("summary") or ""),
            "findings": list(deliverable_rev.get("findings") or []),
            "consistencyChecks": list(deliverable_rev.get("consistency_checks") or []),
            "ethicsAndPrivacy": list(deliverable_rev.get("ethics_and_privacy") or []),
        },
        "deliverable": deliverable_out,
        "registeredResults": registered_results,
        "recalledMemory": recalled_memory,
        "harnessTelemetry": harness_telemetry,
    }


class AutonomousResearchService:
    """Project-scoped durable service executing & persisting autonomous research runs."""

    def __init__(self, *, settings, lock_user, operation, owned_project, owned_service, generator, engine=None):
        self.settings = settings
        self.lock_user = lock_user
        self.operation = operation
        self.owned_project = owned_project
        self.owned_service = owned_service
        self.generator = generator
        self.engine = engine

    def _check_secret_leak(self, data: Any, raw_key: str) -> None:
        if raw_key and raw_key in canonical(data):
            raise ApiError(422, "sensitive_input", "请求载荷不得包含模型服务密钥。")

    def _resolve_provider(self):
        active_provider = self.generator
        if (
            not callable(getattr(active_provider, "agent_step", None))
            and not callable(getattr(active_provider, "workflow_step", None))
            and getattr(self.settings, "mode", "") == "local_test"
        ):
            from pathlib import Path
            active_provider = AuthoredProvider(Path(__file__).resolve().parents[4] / ".local" / "authored")
        return active_provider

    @contextmanager
    def _fenced_db(self, engine, user_id: str):
        with DBSession(engine, expire_on_commit=False) as s:
            s.execute(sql_text("SELECT set_config('evix.user_id', :id, true)"), {"id": user_id})
            yield s

    def _make_runtime_callbacks(
        self,
        *,
        engine,
        user_id: str,
        project_id: str,
        run_id: str,
        initial_seq: int,
        execution_revision: int,
        preserved_meta: dict[str, Any],
    ):
        seq_box = [initial_seq]

        def check_active() -> None:
            with self._fenced_db(engine, user_id) as s:
                state = s.execute(
                    select(AutonomousRun.status, AutonomousRun.revision)
                    .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
                ).one_or_none()
                if state != ("running", execution_revision):
                    raise _RunSuperseded()

        def emit_event(event_type: str, payload: dict[str, Any]) -> None:
            with self._fenced_db(engine, user_id) as s:
                run_row = s.execute(
                    select(AutonomousRun)
                    .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
                    .with_for_update()
                ).scalar_one_or_none()
                if run_row is None or (run_row.status, run_row.revision) != ("running", execution_revision):
                    raise _RunSuperseded()
                current_max = s.scalar(
                    select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(AutonomousRunEvent.run_id == run_id)
                ) or 0
                next_seq = max(seq_box[0] + 1, int(current_max) + 1)
                seq_box[0] = next_seq
                s.add(
                    AutonomousRunEvent(
                        id=new_id(),
                        run_id=run_id,
                        project_id=project_id,
                        created_by=user_id,
                        seq=next_seq,
                        event_type=event_type,
                        payload_json=deepcopy(payload),
                        created_at=now(),
                    )
                )
                s.commit()

        def save_checkpoint(checkpoint_data: dict[str, Any], graph_dict: dict[str, Any], _next_status: str, used_calls: int) -> None:
            with self._fenced_db(engine, user_id) as s:
                run_row = s.execute(
                    select(AutonomousRun)
                    .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
                    .with_for_update()
                ).scalar_one_or_none()
                if run_row is None or (run_row.status, run_row.revision) != ("running", execution_revision):
                    raise _RunSuperseded()
                merged_cp = {**deepcopy(preserved_meta), **deepcopy(checkpoint_data)}
                run_row.checkpoint_json = merged_cp
                run_row.epistemic_graph_json = deepcopy(graph_dict)
                run_row.used_calls = int(used_calls)
                run_row.updated_at = now()
                s.commit()

        return emit_event, save_checkpoint, check_active

    def _upsert_project_memory(
        self,
        session,
        *,
        project_id: str,
        user_id: str,
        run_id: str,
        view: dict[str, Any],
        steering_note: str = "",
    ) -> None:
        ts = now()
        entries: list[tuple[str, str, str, str, list[str]]] = []

        dataset = view.get("datasetSummary") or {}
        classification = dataset.get("classification")
        if classification not in ("simulated", "user_provided"):
            return
        report = view.get("falsificationReport") or {}
        insight = view.get("motherInsight") or {}
        refs = list(insight.get("supportingSnapshots") or [])
        hashes = {
            item["id"]: item["resultHash"] for item in (view.get("registeredResults") or [])
            if item.get("id") and item.get("resultHash") and item.get("sourceHash") == dataset.get("sha256")
            and item.get("classification") == classification
        }
        reviewed = (
            view.get("status") == "completed" and report.get("decision") == "approve"
            and report.get("evidenceStatus") == "verified" and bool(refs)
            and set(refs).issubset(report.get("verifiedSnapshots") or []) and set(refs).issubset(hashes)
            and report.get("candidateHash") == fingerprint({"candidate": insight, "evidence": [hashes[sid] for sid in refs]})
        )
        if reviewed:
            for entry in (view.get("deliverable") or {}).get("cleaning_log", [])[:8]:
                if not isinstance(entry, dict):
                    continue
                rule = str(entry.get("rule") or "cleaning_rule").strip()
                reason = str(entry.get("reason") or rule).strip()
                affected = entry.get("affected_rows")
                summary = f"{reason}（影响 {affected} 行）" if affected is not None else reason
                entries.append((f"cleaning:{rule}"[:120], "cleaning_rule", "active", summary[:1000], []))

        # 3. Steering preference
        clean_steer = steering_note.strip()
        if clean_steer:
            entries.append((
                f"preference:{run_id[:16]}:{fingerprint(clean_steer)[:8]}",
                "preference",
                "active",
                clean_steer[:800],
                [],
            ))

        # 4. Mother insight & evidence gaps
        if view.get("status") == "awaiting_milestone":
            pending = view.get("pendingMilestone") or {}
            if isinstance(pending, dict) and pending.get("reason"):
                entries.append((
                    f"gap:{run_id[:16]}",
                    "evidence_gap",
                    "active",
                    str(pending["reason"])[:1000],
                    [],
                ))
        elif view.get("status") == "completed":
            mi = view.get("motherInsight") or {}
            if reviewed and mi.get("headline"):
                entries.append((
                    f"mother_insight:{run_id[:16]}",
                    "mother_insight",
                    "active",
                    str(mi["headline"])[:1000],
                    [str(s) for s in (mi.get("supportingSnapshots") or [])[:20]],
                ))
            rep = view.get("falsificationReport") or {}
            findings = [f for f in (rep.get("findings") or []) if isinstance(f, dict)]
            if reviewed:
                summary_gap = (
                    f"已核验通过，需注意结论适用边界（{findings[0].get('issue', '')}）"[:1000]
                    if findings
                    else "本轮候选发现的引用结果已复核。"
                )
                entries.append((f"gap:{run_id[:16]}", "evidence_gap", "resolved", summary_gap, []))
            else:
                gap_txt = "; ".join(str(f.get("issue") or "") for f in findings[:3]) or str(rep.get("summary") or "审稿发现待补强证据缺口")
                entries.append((f"gap:{run_id[:16]}", "evidence_gap", "active", gap_txt[:1000], []))

        deduped: dict[str, tuple[str, str, str, str, list[str]]] = {item[0]: item for item in entries}
        for memory_key, kind, status, summary, snapshot_refs in deduped.values():
            if classification == "simulated":
                memory_key = ("sim:" + memory_key)[:120]
                summary = ("模拟材料：" + summary)[:1000]
            stmt = pg_insert(ProjectEpistemicMemory).values(
                id=new_id(),
                project_id=project_id,
                created_by=user_id,
                run_id=run_id,
                memory_key=memory_key,
                kind=kind,
                status=status,
                summary=summary,
                snapshot_refs=snapshot_refs,
                created_at=ts,
                updated_at=ts,
            ).on_conflict_do_update(
                index_elements=["project_id", "memory_key"],
                set_={
                    "run_id": run_id,
                    "kind": kind,
                    "status": status,
                    "summary": summary,
                    "snapshot_refs": snapshot_refs,
                    "updated_at": ts,
                },
            )
            session.execute(stmt)

    def _public_view(self, view: dict[str, Any], *, revision: int, event_count: int) -> dict[str, Any]:
        out = deepcopy(view)
        out.pop("checkpoint", None)
        out["revision"] = revision
        out["eventCount"] = event_count
        return out

    def _run_to_view(self, session, run_row: AutonomousRun) -> dict[str, Any]:
        event_count = int(
            session.scalar(select(func.count()).select_from(AutonomousRunEvent).where(AutonomousRunEvent.run_id == run_row.id)) or 0
        )
        return self._format_run_row(run_row, event_count=event_count)

    def _format_run_row(self, run_row: AutonomousRun, *, event_count: int) -> dict[str, Any]:
        cp = run_row.checkpoint_json if isinstance(run_row.checkpoint_json, dict) else {}
        last_view = cp.get("lastView") if isinstance(cp.get("lastView"), dict) else None
        if last_view is not None:
            view = deepcopy(last_view)
            view.pop("checkpoint", None)
            view["runId"] = run_row.id
            view["projectId"] = run_row.project_id
            view["status"] = run_row.status
            view["revision"] = run_row.revision
            view["eventCount"] = event_count
            view["createdAt"] = _iso(run_row.created_at)
            view["pendingMilestone"] = deepcopy(cp.get("pendingMilestone")) if run_row.status == "awaiting_milestone" else None
            view.setdefault("reworkRounds", 0)
            view.setdefault("reworkHistory", [])
            if isinstance(view.get("lease"), dict):
                view["lease"]["usedToolCalls"] = run_row.used_calls
                view["lease"]["mode"] = run_row.lease_mode
            return view

        graph_dict = run_row.epistemic_graph_json if isinstance(run_row.epistemic_graph_json, dict) and run_row.epistemic_graph_json else {
            "project_id": run_row.project_id,
            "nodes": [],
            "edges": [],
            "pivot_log": [],
        }
        try:
            comp = EpistemicGraph.from_dict(graph_dict).audit_completeness()
        except Exception:
            comp = {
                "passed": False,
                "nodeCount": 0,
                "edgeCount": 0,
                "pivotCount": 0,
                "dirtyNodes": [],
                "unsupportedClaims": [],
                "hasVerifiedMotherInsight": False,
                "hasFalsificationCheck": False,
                "graphHash": "",
            }
        return {
            "schemaVersion": 1,
            "runId": run_row.id,
            "projectId": run_row.project_id,
            "status": run_row.status,
            "createdAt": _iso(run_row.created_at),
            "revision": run_row.revision,
            "eventCount": event_count,
            "pendingMilestone": deepcopy(cp.get("pendingMilestone")) if run_row.status == "awaiting_milestone" else None,
            "reworkRounds": 0,
            "reworkHistory": [],
            "lease": {
                "leaseId": run_row.id,
                "mode": run_row.lease_mode,
                "maxToolCalls": run_row.budget_cap,
                "usedToolCalls": run_row.used_calls,
                "datasetSha256": run_row.dataset_sha256,
                "privacyGuarantee": "aggregate_isa_only_zero_raw_rows_sent_to_llm",
                "expiresAt": _iso(run_row.updated_at + timedelta(minutes=30)),
            },
            "datasetSummary": {
                "title": str(cp.get("datasetTitle") or run_row.goal[:150]),
                "datasetRef": run_row.dataset_ref,
                "datasetMode": run_row.dataset_mode,
                "classification": "simulated" if run_row.dataset_mode == "planted_trap_benchmark" or cp.get("datasetClassification") == "simulated" else "user_provided",
                "rawRowCount": 0,
                "cleanedRowCount": 0,
                "variables": 0,
                "sha256": run_row.dataset_sha256,
            },
            "reasoningTrace": deepcopy(list(cp.get("trace") or [])),
            "epistemicGraph": {
                **graph_dict,
                "completeness": comp,
            },
            "motherInsight": {
                "headline": "自主研究任务进行中或已中止" if run_row.status != "cancelled" else "本次自主探索已人工终止",
                "mechanism": "当前尚未形成终稿综合母洞察。",
                "paradoxDetail": "",
                "scopeBoundary": "阶段性记录，尚未完成全流程核验。",
                "supportingSnapshots": [],
            },
            "falsificationReport": {
                "decision": "pending" if run_row.status in ("running", "awaiting_milestone") else run_row.status,
                "summary": "尚未进入或未完成 Phase 3 对抗式审稿。",
                "findings": [],
                "consistencyChecks": [],
                "ethicsAndPrivacy": ["模型全程零读取逐行问卷与开放题原文。"],
            },
            "deliverable": {},
            "registeredResults": [],
            "recalledMemory": deepcopy(cp.get("recalledMemory")) if isinstance(cp.get("recalledMemory"), dict) else format_project_epistemic_memory([]),
        }

    def _load_prior_memory(self, session, project_id: str, sandbox: StatisticalSandbox) -> list[dict[str, Any]]:
        report = AutonomousRun.checkpoint_json["lastView"]["falsificationReport"]
        source = AutonomousRun.checkpoint_json["lastView"]["datasetSummary"]
        classification = "simulated" if sandbox.classification == "simulated" else "user_provided"
        mem_rows = session.execute(
            select(ProjectEpistemicMemory)
            .join(AutonomousRun, AutonomousRun.id == ProjectEpistemicMemory.run_id)
            .where(
                ProjectEpistemicMemory.project_id == project_id, AutonomousRun.project_id == project_id,
                source["classification"].as_string() == classification,
                or_(
                    ProjectEpistemicMemory.kind == "preference",
                    and_(ProjectEpistemicMemory.kind == "evidence_gap", ProjectEpistemicMemory.status == "active",
                         AutonomousRun.dataset_sha256 == sandbox.dataset_sha256),
                    and_(AutonomousRun.status == "completed", AutonomousRun.dataset_sha256 == sandbox.dataset_sha256,
                         report["evidenceStatus"].as_string() == "verified",
                         report["decision"].as_string() == "approve"),
                ),
            )
            .order_by(ProjectEpistemicMemory.updated_at.desc())
            .limit(40)
        ).scalars().all()
        return [
            {
                "memoryKey": m.memory_key,
                "kind": m.kind,
                "status": m.status,
                "summary": m.summary,
                "snapshotRefs": list(m.snapshot_refs or []),
            }
            for m in mem_rows
        ]

    def _record_execution_failure(self, *, engine, user_id: str, project_id: str, run_id: str, idempotency_key: str | None, exc: Exception, execution_revision: int | None = None) -> bool:
        err_code = str(getattr(exc, "code", None) or "execution_failed")[:48]
        err_msg = str(getattr(exc, "message", None) or str(exc) or err_code)[:300]
        with self._fenced_db(engine, user_id) as s:
            run_row = s.execute(
                select(AutonomousRun)
                .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
                .with_for_update()
            ).scalar_one_or_none()
            if run_row is None or run_row.status != "running":
                return False
            if execution_revision is not None and run_row.revision != execution_revision:
                return False
            current_max = s.scalar(
                select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(AutonomousRunEvent.run_id == run_id)
            ) or 0
            s.add(
                AutonomousRunEvent(
                    id=new_id(),
                    run_id=run_id,
                    project_id=project_id,
                    created_by=user_id,
                    seq=int(current_max) + 1,
                    event_type="error",
                    payload_json={"code": err_code, "message": err_msg},
                    created_at=now(),
                )
            )
            run_row.status = "failed"
            run_row.revision += 1
            run_row.updated_at = now()
            if idempotency_key:
                op_row = s.execute(
                    select(Operation)
                    .where(Operation.user_id == user_id, Operation.scope == AUTONOMOUS_SCOPE, Operation.key == idempotency_key)
                    .with_for_update()
                ).scalar_one_or_none()
                if op_row is not None:
                    op_row.response = {"status": "failed", "runId": run_id, "projectId": project_id, "errorCode": err_code}
            s.commit()
            return True

    async def create_run(self, *, project_id: str, user, session, check_session, raw_data: dict[str, Any]):
        uuid_string(project_id)
        data = object_fields(
            raw_data,
            ("idempotencyKey", "goal", "datasetMode"),
            ("geography", "leaseMode", "maxToolCalls", "serviceId", "serviceRevision", "surveyReleaseRef", "inlineDataset"),
        )
        uuid_string(data["idempotencyKey"])
        goal = text(data["goal"], 400, 2).strip()
        geography = text(data.get("geography", ""), 120, 0).strip()
        dataset_mode = data["datasetMode"]
        if dataset_mode not in ("planted_trap_benchmark", "inline_dataset", "survey_release"):
            raise ApiError(422, "invalid_dataset_mode", "不支持的数据源模式。")
        lease_mode = data.get("leaseMode") or "pi_autonomous"
        if lease_mode not in ("pi_autonomous", "milestone_gated"):
            raise ApiError(422, "invalid_lease_mode", "不支持的自主租约模式。")
        raw_max_calls = data.get("maxToolCalls")
        if raw_max_calls is None:
            max_calls = 24
        elif type(raw_max_calls) is not int:
            raise ApiError(422, "invalid_input", "工具预算步数必须为整数。")
        else:
            max_calls = raw_max_calls
        if not 8 <= max_calls <= MAX_TOOL_BUDGET:
            raise ApiError(422, "invalid_budget", "工具预算步数必须在 8 至 32 之间。")

        self.lock_user(session, user)
        project, _ = self.owned_project(session, user, project_id, edit=True, lock=True)
        member = session.execute(
            select(Member).where(Member.team_id == project.team_id, Member.user_id == user.id).with_for_update()
        ).scalar_one_or_none()
        if member is None or member.role not in ("owner", "editor"):
            raise ApiError(403, "permission_denied", "当前项目权限不能启动自主探索任务。")

        svc_config = None
        secret_key = ""
        service_meta: dict[str, Any] = {}
        if data.get("serviceId"):
            uuid_string(data["serviceId"])
            service = self.owned_service(session, user, data["serviceId"], lock=True)
            session.refresh(service)
            if service.deleted:
                raise ApiError(404, "not_found", "模型服务不存在。")
            if "serviceRevision" in data and integer(data["serviceRevision"], 1) != service.revision:
                raise ApiError(409, "revision_conflict", "模型服务已变化，请刷新确认。")
            svc_config = config_view(service)
            secret_key = decrypt(self.settings, service)
            self._check_secret_leak(data, secret_key)
            service_meta = {"serviceId": service.id, "serviceRevision": service.revision}

        check_session(session, lock=True)

        op, repeated = self.operation(session, user, AUTONOMOUS_SCOPE, {**data, "projectId": project_id})
        if repeated:
            existing_run_id = op.response.get("runId") if isinstance(op.response, dict) else None
            if existing_run_id:
                run_row = session.execute(
                    select(AutonomousRun).where(AutonomousRun.id == existing_run_id, AutonomousRun.project_id == project_id)
                ).scalar_one_or_none()
                if run_row is not None:
                    if run_row.status == "running":
                        raise ApiError(409, "autonomous_run_in_progress", "该幂等键对应的自主探索正在执行，请稍候读取。")
                    res = self._run_to_view(session, run_row)
                    session.commit()
                    return res
            if not op.response or (isinstance(op.response, dict) and op.response.get("status") == "running"):
                raise ApiError(409, "autonomous_run_in_progress", "该幂等键对应的自主探索正在执行，请稍候读取。")
            res = deepcopy(op.response)
            session.commit()
            return res

        # Build sandbox cleanly BEFORE network/async LLM I/O
        if dataset_mode == "planted_trap_benchmark":
            ds_title, ds_questions, ds_rows = build_planted_trap_benchmark()
            sandbox = build_inline_sandbox(
                title=ds_title,
                questions=ds_questions,
                rows=ds_rows,
                classification="simulated",
                ref="benchmark:planted-4-traps",
            )
        elif dataset_mode == "inline_dataset":
            inline = data.get("inlineDataset")
            if not isinstance(inline, dict) or not isinstance(inline.get("questions"), list) or not isinstance(inline.get("rows"), list):
                raise ApiError(422, "invalid_inline_dataset", "请提供包含结构化变量定义与已编码样本行的匿名数据集。")
            ds_title = str(inline.get("title") or project.title or "项目实证数据集")[:150]
            ds_cls = "simulated" if inline.get("classification") == "simulated" else "actual"
            sandbox = build_inline_sandbox(
                title=ds_title,
                questions=inline["questions"],
                rows=inline["rows"],
                classification=ds_cls,
            )
        else:
            ref = data.get("surveyReleaseRef")
            if not isinstance(ref, str):
                raise ApiError(422, "survey_release_required", "请提供有效调查发布引用 survey-release:<uuid>。")
            from application.workflow_data_tools import snapshot as release_snapshot

            snap = release_snapshot(session, project_id, ref)
            ds_title = snap["title"]
            expected = [snap]

            @contextmanager
            def _readonly_session():
                yield session

            sdt = SurveyDataTools(open_session=_readonly_session, project_id=project_id, expected=expected)
            sandbox = sdt.create_sandbox(artifact_refs=[ref])

        # Load prior project epistemic memories (summary only, no raw data)
        prior_memory = self._load_prior_memory(session, project_id, sandbox)

        engine = self.engine or session.get_bind()
        run_id = new_id()
        preserved_meta: dict[str, Any] = {
            "evidenceVersion": 2,
            **service_meta,
            "datasetTitle": ds_title,
            "datasetClassification": sandbox.classification,
            "datasetRef": sandbox.dataset_ref,
        }
        if dataset_mode == "survey_release":
            preserved_meta["surveyReleaseRef"] = sandbox.dataset_ref
        elif dataset_mode == "inline_dataset":
            text_qids = {str(q.get("id") or "") for q in sandbox.questions if q.get("type") == "text"}
            text_vars = {str(q.get("variable") or "") for q in sandbox.questions if q.get("type") == "text"}
            forbidden_keys = text_qids | text_vars
            preserved_meta["inlineQuestions"] = deepcopy(sandbox.questions)
            preserved_meta["inlineRows"] = [
                {
                    "answers": {k: v for k, v in r.answers.items() if k not in forbidden_keys},
                    "visibility": dict(r.visibility),
                }
                for r in sandbox.raw_responses
            ]

        ts_start = now()
        session.add(
            AutonomousRun(
                id=run_id,
                project_id=project_id,
                created_by=user.id,
                idempotency_key=data["idempotencyKey"],
                status="running",
                lease_mode=lease_mode,
                dataset_mode=dataset_mode,
                goal=goal,
                geography=geography,
                budget_cap=max_calls,
                used_calls=0,
                dataset_ref=sandbox.dataset_ref,
                dataset_sha256=sandbox.dataset_sha256,
                checkpoint_json=deepcopy(preserved_meta),
                epistemic_graph_json={"project_id": project_id, "nodes": [], "edges": [], "pivot_log": []},
                revision=0,
                created_at=ts_start,
                updated_at=ts_start,
            )
        )
        op.response = {"status": "running", "projectId": project_id, "runId": run_id}
        session.commit()

        active_provider = self._resolve_provider()
        emit_event, save_checkpoint, check_active = self._make_runtime_callbacks(
            engine=engine,
            user_id=user.id,
            project_id=project_id,
            run_id=run_id,
            initial_seq=0,
            execution_revision=0,
            preserved_meta=preserved_meta,
        )

        try:
            view = await execute_autonomous_research_core(
                project_id=project_id,
                goal=goal,
                geography=geography,
                dataset_mode=dataset_mode,
                lease_mode=lease_mode,
                max_tool_calls=max_calls,
                sandbox=sandbox,
                dataset_title=ds_title,
                provider=active_provider,
                service_config=svc_config,
                decrypted_key=secret_key,
                run_id=run_id,
                emit_event=emit_event,
                save_checkpoint=save_checkpoint,
                check_active=check_active,
                prior_memory=prior_memory,
            )
        except _RunSuperseded:
            view = None
        except Exception as exc:
            if self._record_execution_failure(
                engine=engine,
                user_id=user.id,
                project_id=project_id,
                run_id=run_id,
                idempotency_key=data["idempotencyKey"],
                exc=exc,
                execution_revision=0,
            ):
                raise
            view = None
        finally:
            secret_key = ""

        # Persist final checkpoint, view, revision, and epistemic memory under fresh SET LOCAL transaction
        session.execute(sql_text("SELECT set_config('evix.user_id', :id, true)"), {"id": user.id})
        self.lock_user(session, user)
        run_row = session.execute(
            select(AutonomousRun)
            .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one()
        if view is None or (run_row.status, run_row.revision) != ("running", 0):
            current = self._run_to_view(session, run_row)
            session.commit()
            return current
        event_count = int(
            session.scalar(select(func.count()).select_from(AutonomousRunEvent).where(AutonomousRunEvent.run_id == run_id)) or 0
        )
        next_revision = run_row.revision + 1
        public_view = self._public_view(view, revision=next_revision, event_count=event_count)
        final_cp = {
            **preserved_meta,
            **(deepcopy(view["checkpoint"]) if isinstance(view.get("checkpoint"), dict) else {}),
            "lastView": deepcopy(public_view),
        }
        run_row.status = view["status"]
        run_row.used_calls = int(view["lease"]["usedToolCalls"])
        run_row.epistemic_graph_json = deepcopy(view["epistemicGraph"])
        run_row.checkpoint_json = final_cp
        run_row.revision = next_revision
        run_row.updated_at = now()

        self._upsert_project_memory(
            session,
            project_id=project_id,
            user_id=user.id,
            run_id=run_id,
            view=public_view,
        )

        op_row = session.execute(
            select(Operation)
            .where(Operation.user_id == user.id, Operation.scope == AUTONOMOUS_SCOPE, Operation.key == data["idempotencyKey"])
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if op_row is not None:
            op_row.response = deepcopy(public_view)
        session.commit()
        return public_view

    def list_runs(self, *, project_id: str, user, session) -> dict[str, Any]:
        uuid_string(project_id)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        run_rows = session.execute(
            select(AutonomousRun)
            .where(AutonomousRun.project_id == project_id)
            .order_by(AutonomousRun.created_at.desc())
            .limit(20)
        ).scalars().all()
        run_ids = [r.id for r in run_rows]
        counts: dict[str, int] = {}
        if run_ids:
            count_rows = session.execute(
                select(AutonomousRunEvent.run_id, func.count(AutonomousRunEvent.id))
                .where(AutonomousRunEvent.run_id.in_(run_ids))
                .group_by(AutonomousRunEvent.run_id)
            ).all()
            counts = {rid: int(cnt) for rid, cnt in count_rows}
        runs = [self._format_run_row(r, event_count=counts.get(r.id, 0)) for r in run_rows]
        session.commit()
        return {"runs": runs}

    def get_run(self, *, project_id: str, run_id: str, user, session) -> dict[str, Any]:
        uuid_string(project_id)
        uuid_string(run_id)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        run_row = session.execute(
            select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
        ).scalar_one_or_none()
        if run_row is None:
            raise ApiError(404, "not_found", "未找到该自主探索运行回执。")
        result = self._run_to_view(session, run_row)
        session.commit()
        return result

    def list_events(self, *, project_id: str, run_id: str, user, session, after_seq: int = 0) -> dict[str, Any]:
        uuid_string(project_id)
        uuid_string(run_id)
        after = integer(after_seq, 0)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        run_row = session.execute(
            select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
        ).scalar_one_or_none()
        if run_row is None:
            raise ApiError(404, "not_found", "未找到该自主探索运行回执。")
        events = session.execute(
            select(AutonomousRunEvent)
            .where(AutonomousRunEvent.run_id == run_id, AutonomousRunEvent.seq > after)
            .order_by(AutonomousRunEvent.seq.asc())
        ).scalars().all()
        result = {
            "runId": run_id,
            "status": run_row.status,
            "events": [
                {
                    "seq": ev.seq,
                    "eventType": ev.event_type,
                    "payload": deepcopy(ev.payload_json),
                    "createdAt": _iso(ev.created_at),
                }
                for ev in events
            ],
        }
        session.commit()
        return result

    def verify_run_access(self, *, project_id: str, run_id: str, user, session) -> str:
        uuid_string(project_id)
        uuid_string(run_id)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        run_row = session.execute(
            select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
        ).scalar_one_or_none()
        if run_row is None:
            raise ApiError(404, "not_found", "未找到该自主探索运行回执。")
        return run_row.status

    def poll_run_events(
        self,
        *,
        engine,
        user_id: str,
        project_id: str,
        run_id: str,
        after_seq: int = 0,
    ) -> tuple[list[dict[str, Any]], str]:
        with self._fenced_db(engine, user_id) as s:
            try:
                self.owned_project(s, SimpleNamespace(id=user_id), project_id)
            except ApiError:
                s.rollback()
                return [], "revoked"
            run_row = s.execute(
                select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            ).scalar_one_or_none()
            if run_row is None:
                s.rollback()
                return [], "missing"
            events = s.execute(
                select(AutonomousRunEvent)
                .where(AutonomousRunEvent.run_id == run_id, AutonomousRunEvent.seq > after_seq)
                .order_by(AutonomousRunEvent.seq.asc())
            ).scalars().all()
            formatted = [
                {
                    "seq": ev.seq,
                    "eventType": ev.event_type,
                    "payload": deepcopy(ev.payload_json),
                    "createdAt": _iso(ev.created_at),
                }
                for ev in events
            ]
            status = run_row.status
            s.rollback()
            return formatted, status

    async def resume_run(self, *, project_id: str, run_id: str, user, session, check_session, raw_data: dict[str, Any]) -> dict[str, Any]:
        uuid_string(project_id)
        uuid_string(run_id)
        data = object_fields(raw_data, ("expectedRevision", "decision"), ("steeringNote",))
        expected_rev = integer(data["expectedRevision"], 0)
        decision = data["decision"]
        if decision not in ("approve", "steer", "abort"):
            raise ApiError(422, "invalid_decision", "不支持的里程碑裁决动作。")
        steering_note = ""
        if data.get("steeringNote") is not None:
            steering_note = text(data["steeringNote"], 800, 0).strip()

        self.lock_user(session, user)
        project, _ = self.owned_project(session, user, project_id, edit=True, lock=True)
        member = session.execute(
            select(Member).where(Member.team_id == project.team_id, Member.user_id == user.id).with_for_update()
        ).scalar_one_or_none()
        if member is None or member.role not in ("owner", "editor"):
            raise ApiError(403, "permission_denied", "当前项目权限不能恢复自主探索任务。")

        run_row = session.execute(
            select(AutonomousRun)
            .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if run_row is None:
            raise ApiError(404, "not_found", "未找到该自主探索运行回执。")
        if expected_rev != run_row.revision:
            raise ApiError(409, "revision_conflict", "运行状态已变更，请刷新后再操作。")
        if run_row.status != "awaiting_milestone":
            raise ApiError(409, "invalid_transition", "当前运行不处于待审阅暂停状态，无法续跑。")

        check_session(session, lock=True)

        cp = deepcopy(run_row.checkpoint_json if isinstance(run_row.checkpoint_json, dict) else {})
        if decision == "abort":
            current_max = session.scalar(
                select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(AutonomousRunEvent.run_id == run_id)
            ) or 0
            next_seq = int(current_max) + 1
            next_rev = run_row.revision + 1
            session.add(
                AutonomousRunEvent(
                    id=new_id(),
                    run_id=run_id,
                    project_id=project_id,
                    created_by=user.id,
                    seq=next_seq,
                    event_type="cancelled",
                    payload_json={"reason": "aborted_at_milestone_gate", "revision": next_rev},
                    created_at=now(),
                )
            )
            run_row.status = "cancelled"
            run_row.revision = next_rev
            run_row.updated_at = now()
            cp["pendingMilestone"] = None
            if isinstance(cp.get("lastView"), dict):
                cp["lastView"]["status"] = "cancelled"
                cp["lastView"]["pendingMilestone"] = None
                cp["lastView"]["revision"] = next_rev
            run_row.checkpoint_json = cp
            op_row = session.execute(
                select(Operation)
                .where(Operation.user_id == run_row.created_by, Operation.scope == AUTONOMOUS_SCOPE, Operation.key == run_row.idempotency_key)
                .with_for_update()
            ).scalar_one_or_none()
            result = self._format_run_row(run_row, event_count=next_seq)
            if op_row is not None:
                op_row.response = deepcopy(result)
            session.commit()
            return result

        # Reconstruct from the frozen input; earlier checkpoints used a weaker working-sample identity.
        rebuild_evidence = cp.get("evidenceVersion") != 2
        dataset_mode = run_row.dataset_mode
        if dataset_mode == "planted_trap_benchmark":
            ds_title, ds_questions, ds_rows = build_planted_trap_benchmark()
            sandbox = build_inline_sandbox(
                title=ds_title,
                questions=ds_questions,
                rows=ds_rows,
                classification="simulated",
                ref="benchmark:planted-4-traps",
            )
        elif dataset_mode == "survey_release":
            ref = str(cp.get("surveyReleaseRef") or run_row.dataset_ref or "")
            if not ref.startswith("survey-release:"):
                raise ApiError(409, "invalid_transition", "调查发布引用缺失，无法重建统计分析环境。")
            from application.workflow_data_tools import snapshot as release_snapshot

            snap = release_snapshot(session, project_id, ref)
            ds_title = snap["title"]

            @contextmanager
            def _readonly_session():
                yield session

            sdt = SurveyDataTools(open_session=_readonly_session, project_id=project_id, expected=[snap])
            sandbox = sdt.create_sandbox(artifact_refs=[ref])
            if run_row.dataset_sha256 and sandbox.dataset_sha256 != run_row.dataset_sha256:
                raise ApiError(409, "dataset_changed", "调查数据集自暂停后已变更，请重新启动探索。")
        else:
            ds_title = str(cp.get("datasetTitle") or run_row.goal[:150])
            ds_cls = "simulated" if cp.get("datasetClassification") == "simulated" else "actual"
            inline_questions = list(cp.get("inlineQuestions") or [])
            inline_rows = list(cp.get("inlineRows") or [])
            sandbox = build_inline_sandbox(
                title=ds_title,
                questions=inline_questions,
                rows=inline_rows,
                classification=ds_cls,
                ref=None if rebuild_evidence else str(cp.get("datasetRef") or run_row.dataset_ref or "") or None,
            )

        if dataset_mode in ("inline_dataset", "planted_trap_benchmark") and sandbox.dataset_sha256 != run_row.dataset_sha256:
            if not rebuild_evidence or inline_dataset_legacy_digest(sandbox, ds_title) != run_row.dataset_sha256:
                raise ApiError(409, "dataset_changed", "调查材料与暂停时的版本不一致，请重新启动探索。")

        svc_config = None
        secret_key = ""
        preserved_meta: dict[str, Any] = {
            "evidenceVersion": 2,
            "datasetTitle": ds_title,
            "datasetClassification": sandbox.classification,
            "datasetRef": sandbox.dataset_ref,
        }
        if dataset_mode == "survey_release":
            preserved_meta["surveyReleaseRef"] = sandbox.dataset_ref
        elif dataset_mode == "inline_dataset":
            preserved_meta["inlineQuestions"] = deepcopy(cp.get("inlineQuestions") or [])
            preserved_meta["inlineRows"] = deepcopy(cp.get("inlineRows") or [])

        if cp.get("serviceId") and run_row.created_by == user.id:
            preserved_meta["serviceId"] = cp["serviceId"]
            if "serviceRevision" in cp:
                preserved_meta["serviceRevision"] = cp["serviceRevision"]
            service = self.owned_service(session, user, cp["serviceId"], lock=True)
            session.refresh(service)
            svc_config = config_view(service)
            secret_key = decrypt(self.settings, service)

        prior_memory = self._load_prior_memory(session, project_id, sandbox)
        current_max_seq = int(
            session.scalar(select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(AutonomousRunEvent.run_id == run_id)) or 0
        )
        if rebuild_evidence:
            cp = {
                "rebuildEvidence": True, "usedCalls": run_row.used_calls, "budgetCap": run_row.budget_cap,
                "epistemicGraph": EpistemicGraph(project_id=project_id).to_dict(),
            }
            run_row.dataset_sha256 = sandbox.dataset_sha256
            run_row.dataset_ref = sandbox.dataset_ref
            run_row.checkpoint_json = {**preserved_meta, **cp}
            run_row.epistemic_graph_json = cp["epistemicGraph"]
        run_row.status = "running"
        run_row.revision += 1
        execution_revision = run_row.revision
        run_row.updated_at = now()
        engine = self.engine or session.get_bind()
        run_goal = run_row.goal
        run_geo = run_row.geography
        run_budget = run_row.budget_cap
        run_lease_mode = run_row.lease_mode
        run_idem_key = run_row.idempotency_key
        run_creator = run_row.created_by
        session.commit()

        active_provider = self._resolve_provider()
        emit_event, save_checkpoint, check_active = self._make_runtime_callbacks(
            engine=engine,
            user_id=user.id,
            project_id=project_id,
            run_id=run_id,
            initial_seq=current_max_seq,
            execution_revision=execution_revision,
            preserved_meta=preserved_meta,
        )

        effective_steering = steering_note if decision == "steer" else ""
        try:
            view = await execute_autonomous_research_core(
                project_id=project_id,
                goal=run_goal,
                geography=run_geo,
                dataset_mode=dataset_mode,
                lease_mode=run_lease_mode,
                max_tool_calls=run_budget,
                sandbox=sandbox,
                dataset_title=ds_title,
                provider=active_provider,
                service_config=svc_config,
                decrypted_key=secret_key,
                run_id=run_id,
                emit_event=emit_event,
                save_checkpoint=save_checkpoint,
                check_active=check_active,
                resume_state=cp,
                steering_note=effective_steering,
                prior_memory=prior_memory,
            )
        except _RunSuperseded:
            view = None
        except Exception as exc:
            if self._record_execution_failure(
                engine=engine,
                user_id=user.id,
                project_id=project_id,
                run_id=run_id,
                idempotency_key=run_idem_key if run_creator == user.id else None,
                exc=exc,
                execution_revision=execution_revision,
            ):
                raise
            view = None
        finally:
            secret_key = ""

        session.execute(sql_text("SELECT set_config('evix.user_id', :id, true)"), {"id": user.id})
        self.lock_user(session, user)
        run_row = session.execute(
            select(AutonomousRun)
            .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one()
        if view is None or (run_row.status, run_row.revision) != ("running", execution_revision):
            current = self._run_to_view(session, run_row)
            session.commit()
            return current
        event_count = int(
            session.scalar(select(func.count()).select_from(AutonomousRunEvent).where(AutonomousRunEvent.run_id == run_id)) or 0
        )
        next_revision = run_row.revision + 1
        public_view = self._public_view(view, revision=next_revision, event_count=event_count)
        final_cp = {
            **preserved_meta,
            "lastView": deepcopy(public_view),
        }
        run_row.status = view["status"]
        run_row.used_calls = int(view["lease"]["usedToolCalls"])
        run_row.epistemic_graph_json = deepcopy(view["epistemicGraph"])
        run_row.checkpoint_json = final_cp
        run_row.revision = next_revision
        run_row.updated_at = now()

        self._upsert_project_memory(
            session,
            project_id=project_id,
            user_id=user.id,
            run_id=run_id,
            view=public_view,
            steering_note=effective_steering,
        )

        op_row = session.execute(
            select(Operation)
            .where(Operation.user_id == run_creator, Operation.scope == AUTONOMOUS_SCOPE, Operation.key == run_idem_key)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if op_row is not None:
            op_row.response = deepcopy(public_view)
        session.commit()
        return public_view

    def cancel_run(self, *, project_id: str, run_id: str, user, session, raw_data: dict[str, Any]) -> dict[str, Any]:
        uuid_string(project_id)
        uuid_string(run_id)
        data = object_fields(raw_data, ("expectedRevision",))
        expected_rev = integer(data["expectedRevision"], 0)

        self.lock_user(session, user)
        project, _ = self.owned_project(session, user, project_id, edit=True, lock=True)
        member = session.execute(
            select(Member).where(Member.team_id == project.team_id, Member.user_id == user.id).with_for_update()
        ).scalar_one_or_none()
        if member is None or member.role not in ("owner", "editor"):
            raise ApiError(403, "permission_denied", "当前项目权限不能取消自主探索任务。")

        run_row = session.execute(
            select(AutonomousRun)
            .where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if run_row is None:
            raise ApiError(404, "not_found", "未找到该自主探索运行回执。")
        if expected_rev != run_row.revision:
            raise ApiError(409, "revision_conflict", "运行状态已变更，请刷新后再取消。")
        if run_row.status not in ("running", "awaiting_milestone"):
            raise ApiError(409, "invalid_transition", "当前运行已处于终态，无法重复取消。")

        current_max = session.scalar(
            select(func.coalesce(func.max(AutonomousRunEvent.seq), 0)).where(AutonomousRunEvent.run_id == run_id)
        ) or 0
        next_seq = int(current_max) + 1
        next_rev = run_row.revision + 1
        session.add(
            AutonomousRunEvent(
                id=new_id(),
                run_id=run_id,
                project_id=project_id,
                created_by=user.id,
                seq=next_seq,
                event_type="cancelled",
                payload_json={"reason": "cancelled_by_user", "revision": next_rev},
                created_at=now(),
            )
        )
        run_row.status = "cancelled"
        run_row.revision = next_rev
        run_row.updated_at = now()
        cp = deepcopy(run_row.checkpoint_json if isinstance(run_row.checkpoint_json, dict) else {})
        cp["pendingMilestone"] = None
        if isinstance(cp.get("lastView"), dict):
            cp["lastView"]["status"] = "cancelled"
            cp["lastView"]["pendingMilestone"] = None
            cp["lastView"]["revision"] = next_rev
        run_row.checkpoint_json = cp

        op_row = session.execute(
            select(Operation)
            .where(Operation.user_id == run_row.created_by, Operation.scope == AUTONOMOUS_SCOPE, Operation.key == run_row.idempotency_key)
            .with_for_update()
        ).scalar_one_or_none()
        result = self._format_run_row(run_row, event_count=next_seq)
        if op_row is not None:
            op_row.response = deepcopy(result)
        session.commit()
        return result

    def list_project_memory(self, *, project_id: str, user, session) -> dict[str, Any]:
        uuid_string(project_id)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        last_view = AutonomousRun.checkpoint_json["lastView"]
        rows = session.execute(
            select(ProjectEpistemicMemory,
                   last_view["datasetSummary"]["classification"].as_string(),
                   last_view["falsificationReport"]["evidenceStatus"].as_string())
            .outerjoin(AutonomousRun, and_(AutonomousRun.id == ProjectEpistemicMemory.run_id,
                                          AutonomousRun.project_id == ProjectEpistemicMemory.project_id))
            .where(ProjectEpistemicMemory.project_id == project_id)
            .order_by(ProjectEpistemicMemory.updated_at.desc())
        ).all()
        memories = [
            {
                "id": m.id,
                "projectId": m.project_id,
                "runId": m.run_id,
                "memoryKey": m.memory_key,
                "kind": m.kind,
                "status": m.status,
                "summary": m.summary,
                "classification": source_classification or "unknown",
                "evidenceStatus": (evidence_status or "pending") if m.kind == "mother_insight" else "recorded",
                "snapshotRefs": list(m.snapshot_refs or []),
                "createdAt": _iso(m.created_at),
                "updatedAt": _iso(m.updated_at),
            }
            for m, source_classification, evidence_status in rows
        ]
        session.commit()
        return {"memories": memories}

    async def run_project_plot_sandbox(
        self,
        *,
        project_id: str,
        user,
        session,
        raw_data: dict[str, Any],
    ) -> dict[str, Any]:
        uuid_string(project_id)
        data = object_fields(
            raw_data,
            (),
            ("script", "data", "snapshot", "runId", "snapshotId", "chartKind", "autoRepair"),
        )
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)

        raw_script = data.get("script")
        if raw_script is not None and not isinstance(raw_script, str):
            raise ApiError(422, "invalid_input", "绘图脚本必须为字符串。")
        script = raw_script or ""
        payload_data = data.get("data")
        if payload_data is not None and not isinstance(payload_data, dict):
            raise ApiError(422, "invalid_input", "绘图数据 payload 必须为对象。")
        if "autoRepair" in data and type(data["autoRepair"]) is not bool:
            raise ApiError(422, "invalid_input", "autoRepair 必须为布尔值。")
        auto_repair = True if "autoRepair" not in data else data["autoRepair"]
        raw_chart_kind = data.get("chartKind")
        if raw_chart_kind is not None and not isinstance(raw_chart_kind, str):
            raise ApiError(422, "invalid_input", "图表类型必须为字符串。")
        chart_kind = (raw_chart_kind or "auto").strip() or "auto"
        if chart_kind not in ("auto", "bar", "line", "forest", "dumbbell"):
            raise ApiError(422, "invalid_input", "不支持的图表类型。")

        if not script.strip():
            snapshot_obj = data.get("snapshot")
            if snapshot_obj is None and data.get("runId") and data.get("snapshotId"):
                run_id = uuid_string(data["runId"])
                snap_id = text(data["snapshotId"], 80, 1).strip()
                run_row = session.execute(
                    select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
                ).scalar_one_or_none()
                if run_row is None:
                    raise ApiError(404, "not_found", "未找到对应的自主探索运行记录。")
                cp = run_row.checkpoint_json if isinstance(run_row.checkpoint_json, dict) else {}
                last_view = cp.get("lastView") if isinstance(cp.get("lastView"), dict) else {}
                reg_list = last_view.get("registeredResults") if isinstance(last_view.get("registeredResults"), list) else []
                snapshot_obj = next((r for r in reg_list if isinstance(r, dict) and r.get("id") == snap_id), None)
                if snapshot_obj is None:
                    raise ApiError(404, "not_found", "未找到对应的已登记统计结果。")
            if not isinstance(snapshot_obj, dict):
                raise ApiError(422, "invalid_input", "请提供有效的图表绘制脚本或已登记统计结果。")
            script, payload_data = build_snapshot_plot_script(snapshot_obj, chart_kind=chart_kind)

        session.commit()
        try:
            render = partial(execute_sandbox_plot, script, payload_data or {}, auto_repair=auto_repair)
            res = await asyncio.get_running_loop().run_in_executor(_SANDBOX_POOL, render)
        except SandboxSecurityError as exc:
            raise ApiError(422, "sandbox_security_error", f"图表绘制脚本未通过安全校验（{exc}）。") from None
        except SandboxExecutionError as exc:
            raise ApiError(422, "sandbox_execution_error", f"图表绘制执行未通过（{exc}）。") from None
        return {"projectId": project_id, **res}

    async def run_project_stat_sandbox(
        self,
        *,
        project_id: str,
        user,
        session,
        raw_data: dict[str, Any],
    ) -> dict[str, Any]:
        uuid_string(project_id)
        data = object_fields(raw_data, ("script",), ("questions", "rows", "runId", "classification"))
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)

        script = data.get("script")
        if not isinstance(script, str) or not script.strip():
            raise ApiError(422, "invalid_input", "统计脚本必须为非空字符串。")

        raw_qs: list[Any]
        raw_rows: list[Any]
        preset_sha = ""
        if data.get("questions") is not None or data.get("rows") is not None:
            if not isinstance(data.get("questions"), list) or not isinstance(data.get("rows"), list):
                raise ApiError(422, "invalid_input", "脱敏题项与样本行必须均为数组。")
            raw_qs = data["questions"]
            raw_rows = data["rows"]
            cls_tag = "simulated" if data.get("classification") == "simulated" else "actual"
        elif data.get("runId"):
            run_id = uuid_string(data["runId"])
            run_row = session.execute(
                select(AutonomousRun).where(AutonomousRun.id == run_id, AutonomousRun.project_id == project_id)
            ).scalar_one_or_none()
            if run_row is None:
                raise ApiError(404, "not_found", "未找到对应的自主探索运行记录。")
            if run_row.dataset_mode == "planted_trap_benchmark":
                _, raw_qs, raw_rows = build_planted_trap_benchmark()
                cls_tag = "simulated"
                preset_sha = run_row.dataset_sha256 or ""
            else:
                cp = run_row.checkpoint_json if isinstance(run_row.checkpoint_json, dict) else {}
                if isinstance(cp.get("inlineQuestions"), list) and isinstance(cp.get("inlineRows"), list):
                    raw_qs = cp["inlineQuestions"]
                    raw_rows = cp["inlineRows"]
                    cls_tag = "simulated" if cp.get("datasetClassification") == "simulated" else "actual"
                    preset_sha = run_row.dataset_sha256 or ""
                else:
                    raise ApiError(422, "invalid_input", "请提供用于隔离统计计算的脱敏题项与行数据。")
        else:
            raise ApiError(422, "invalid_input", "请提供用于隔离统计计算的脱敏数据或运行编号。")

        text_qids = {
            str(q.get("id") or "")
            for q in raw_qs
            if isinstance(q, dict) and q.get("type") == "text"
        }
        text_vars = {
            str(q.get("variable") or "")
            for q in raw_qs
            if isinstance(q, dict) and q.get("type") == "text"
        }
        forbidden_keys = (text_qids | text_vars) - {""}
        questions = [
            deepcopy(q)
            for q in raw_qs
            if isinstance(q, dict) and q.get("type") != "text"
        ]
        rows = [
            {
                "answers": {
                    str(k): deepcopy(v)
                    for k, v in (item.get("answers") if isinstance(item.get("answers"), dict) else {}).items()
                    if str(k) not in forbidden_keys
                },
                "visibility": {
                    str(k): bool(v)
                    for k, v in (item.get("visibility") if isinstance(item.get("visibility"), dict) else {}).items()
                    if str(k) not in forbidden_keys
                },
            }
            for item in raw_rows[:2000]
            if isinstance(item, dict)
        ]
        ds_sha = preset_sha or fingerprint({
            "classification": cls_tag,
            "questions": [q.get("variable") or q.get("id") for q in questions],
            "rows": rows,
        })

        session.commit()
        try:
            compute = partial(
                execute_sandbox_readonly_stat,
                script,
                questions=questions,
                rows=rows,
                dataset_sha256=ds_sha,
                classification=cls_tag,
            )
            res = await asyncio.get_running_loop().run_in_executor(_SANDBOX_POOL, compute)
        except SandboxSecurityError as exc:
            raise ApiError(422, "sandbox_security_error", f"统计计算脚本未通过安全校验（{exc}）。") from None
        except SandboxExecutionError as exc:
            raise ApiError(422, "sandbox_execution_error", f"隔离统计计算执行未通过（{exc}）。") from None
        return {
            "projectId": project_id,
            "snapshotId": res.data.get("snapshot_id", ""),
            "evidenceRefs": list(res.evidence_refs),
            "classification": res.classification,
            **res.data,
        }

    def lookup_project_counties(
        self,
        *,
        project_id: str,
        user,
        session,
        query: str,
        limit: int = 5,
    ) -> dict[str, Any]:
        uuid_string(project_id)
        clean_q = text(query, 80, 1).strip()
        if not clean_q:
            raise ApiError(422, "invalid_input", "请提供地区名称或行政区划代码。")
        clean_limit = integer(limit, 1, 20)
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        session.commit()
        res = lookup_county_gazetteer(query=clean_q, limit=clean_limit)
        return {"projectId": project_id, "evidenceRefs": list(res.evidence_refs), **res.data}

    def verify_project_citation(
        self,
        *,
        project_id: str,
        user,
        session,
        raw_data: dict[str, Any],
    ) -> dict[str, Any]:
        uuid_string(project_id)
        data = object_fields(raw_data, (), ("query", "doi"))
        clean_q = text(data.get("query", ""), 200, 0).strip() if data.get("query") is not None else ""
        clean_doi = text(data.get("doi", ""), 120, 0).strip() if data.get("doi") is not None else ""
        if not clean_q and not clean_doi:
            raise ApiError(422, "invalid_input", "请提供文献检索关键词或 DOI。")
        self.lock_user(session, user)
        self.owned_project(session, user, project_id)
        session.commit()
        res = verify_scholarly_citation(query=clean_q, doi=clean_doi)
        return {"projectId": project_id, "evidenceRefs": list(res.evidence_refs), **res.data}
