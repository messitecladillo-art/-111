"""CI-BE-73: Permanent guardrail for Wave 44 Grand-Finals Four-Way Decomposition & Synthetic Control engines.

Covers:
1. Method #21 (`compute_vanderweele_four_way_decomposition`, slug `'fourway-decomposition'`):
   - VanderWeele (2014) exact 4-way mediation-interaction partition (`CDE + INT_ref + INT_med + PIE == TE`),
     exact reduction to Baron-Kenny two-way decomposition when `theta_3 == 0`, simultaneous OLS fit of
     mediator & interaction outcome equations with centered covariates, multivariate analytical Delta-method
     SEs verified against central finite-difference Jacobians (HC1 & OLS), 5-quantile conditional CDE curve,
     and suppressor / opposite-sign safety (`FOURWAY_SUPPRESSOR_OPPOSITE_SIGN`, `proportions_valid == False`).
2. Method #22 (`compute_synthetic_control_placebo`, slug `'synthetic-control'`):
   - Duchi et al. (2008) exact Euclidean unit-simplex projection (`project_simplex_weights`), FISTA with
     O'Donoghue-Candes adaptive restart (`solve_synthetic_control_simplex_weights`), zero negative weights
     (`w_j >= 0`, `sum(w_j) == 1`), convex-hull diagnostic (`SCM_OUTSIDE_CONVEX_HULL`), normalized pre-fit
     check (`SCM_POOR_PRE_TREATMENT_FIT`), full donor-pool in-space placebo permutation rank probability
     `p_placebo = rank / (J + 1)` excluding the treated unit from pseudo-donor pools, and long-panel mode.
3. 7-tier `summarize_grand_finals_exhibits` (`12 / 14 / 16 / 18 / 20 / 22 / 24` keys) backward compatibility,
   `tool_registry() == 21` invariance, milestone pause/replay, zero respondent row exfiltration, and strict
   academic prose / outbound de-tech hygiene.
4. Live Node `--experimental-strip-types` subprocess (via `stdin`) 9-decimal (`<= 1e-9`) cross-stack parity
   against `apps/frontend/lib/fourway-mediation-and-scm-weaver.ts`.
5. Pure-vector zero-overlap SVG round-trip verification with `#23` `plot_fourway_mediation_interaction_waterfall`
   and `#24` `plot_synthetic_control_trajectory_and_placebo`.
"""

from __future__ import annotations

import asyncio
import json
import math
from pathlib import Path
import re
import subprocess
from types import SimpleNamespace
from typing import Any

import pytest

from application.services.autonomous_research import (
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    RDD_EBAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    _build_specialty_non_causal_interpretation,
    _is_milestone_diagnostic,
    _propose_milestone_action,
    build_inline_sandbox,
    build_planted_trap_benchmark,
    execute_autonomous_research_core,
    export_registered_results,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from multi_agent.plot_sandbox import (
    build_snapshot_plot_script,
    execute_sandbox_plot,
    plot_fourway_mediation_interaction_waterfall,
    plot_synthetic_control_trajectory_and_placebo,
)
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    _compute_fourway_from_arrays,
    _compute_scm_from_series,
    _fit_fourway_ols_equation,
    compute_synthetic_control_placebo,
    compute_vanderweele_four_way_decomposition,
    project_onto_unit_simplex,
    project_simplex_weights,
    run_synthetic_control_placebo,
    run_vanderweele_four_way_decomposition,
    solve_simplex_quadratic_program,
    solve_synthetic_control_simplex_weights,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
WEAVER_TS_REL = "./apps/frontend/lib/fourway-mediation-and-scm-weaver.ts"

FORBIDDEN_BRACKETS_RE = re.compile(r"[【】「」『』{}]")
RAW_MARKDOWN_BOLD_RE = re.compile(r"\*\*")
HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
ZERO_P_RE = re.compile(r"\bp\s*=\s*0\.0+(?!\d)")
QA_LITERAL_RE = re.compile(r"\bQ/A\b", re.IGNORECASE)
UNSPACED_STAT_RE = re.compile(
    r"(?:Student'st|Welch'st|Cohen'sd|Cohen'sκ|Cramér'sV|Cronbach'sα|Moran'sI)"
)
BANNED_TECH_RE = re.compile(
    r"(?:\bReAct\b|\bDAG\b|\bBento\b|\bBYOK\b|\bPrompt\b|Track\s*[12]|算子|沙盒|大模型|提示词|兜底)",
    re.IGNORECASE,
)
CAUSAL_OVERREACH_RE = re.compile(r"(?:证实了因果|构成了因果证明|直接导致了|决定了结果)")
SVG_STYLE_TAG_RE = re.compile(r"<style[^>]*>.*?</style>", re.DOTALL | re.IGNORECASE)


def _assert_wave44_prose_hygiene(text: str) -> None:
    assert isinstance(text, str) and text.strip()
    assert FORBIDDEN_BRACKETS_RE.search(text) is None, f"Forbidden bracket in: {text}"
    assert RAW_MARKDOWN_BOLD_RE.search(text) is None, f"Raw ** in: {text}"
    assert HEX_COLOR_RE.search(text) is None, f"Raw hex color in: {text}"
    assert ZERO_P_RE.search(text) is None, f"Zero p-value in: {text}"
    assert QA_LITERAL_RE.search(text) is None, f"Literal Q/A in: {text}"
    assert UNSPACED_STAT_RE.search(text) is None, f"Unspaced stat symbol in: {text}"
    assert BANNED_TECH_RE.search(text) is None, f"Banned tech jargon in: {text}"
    assert CAUSAL_OVERREACH_RE.search(text) is None, f"Causal overreach in: {text}"


def _make_fourway_sandbox(
    n: int = 160,
    *,
    binary_x: bool = False,
    beta0: float = 1.20,
    beta1: float = 0.65,
    theta0: float = 2.00,
    theta1: float = 0.45,
    theta2: float = 0.55,
    theta3: float = 0.30,
    gamma_m: tuple[float, float] = (0.25, -0.20),
    gamma_y: tuple[float, float] = (0.35, -0.15),
    noise_scale: float = 0.18,
    missing_count: int = 0,
) -> StatisticalSandbox:
    questions = [
        {"id": "respondent_id", "variable": "respondent_id", "text": "受访者编号", "type": "number"},
        {"id": "x_treat", "variable": "x_treat", "text": "社区智慧助餐触达强度", "type": "number"},
        {
            "id": "x_choice",
            "variable": "x_choice",
            "text": "智慧守护签约组别",
            "type": "single",
            "choices": [
                {"code": "ctrl", "label": "未签约基准组"},
                {"code": "treat", "label": "签约体验组"},
            ],
        },
        {"id": "m_trust", "variable": "m_trust", "text": "适老界面信任感知", "type": "number"},
        {"id": "y_renew", "variable": "y_renew", "text": "长期续用推荐意愿", "type": "number"},
        {"id": "cov_age", "variable": "cov_age", "text": "受访长者年龄梯度", "type": "number"},
        {"id": "cov_subsidy", "variable": "cov_subsidy", "text": "养老服务补贴档位", "type": "number"},
        {"id": "cov_const", "variable": "cov_const", "text": "零方差常数项", "type": "number"},
        {"id": "open_secret", "variable": "open_secret", "text": "受访者保密原话记录", "type": "text"},
    ]
    rows: list[dict[str, Any]] = []
    vis_all = {q["id"]: True for q in questions}
    c1_list: list[float] = []
    c2_list: list[float] = []
    x_list: list[float] = []
    raw_um: list[float] = []
    for i in range(n):
        c1 = -1.2 + 2.4 * ((i % 13) / 12.0) + 0.08 * math.sin(i * 0.7)
        c2 = -0.8 + 1.6 * (((i * 5) % 11) / 10.0) + 0.06 * math.cos(i * 0.5)
        if binary_x:
            xv = 1.0 if (i % 2 == 1) else 0.0
        else:
            xv = 1.5 + 2.8 * (float(i) / float(max(1, n - 1))) + 0.22 * c1 + 0.14 * math.sin(i * 1.3)
        c1_list.append(c1)
        c2_list.append(c2)
        x_list.append(xv)
        raw_um.append(0.55 * math.sin(i * 1.7 + 0.3) + 0.25 * math.cos(i * 2.9))

    if noise_scale == 0.0:
        # Project raw_um orthogonal to [1, X, C1, C2] so M is full-rank while OLS recovers exact beta_1 & theta_0..3!
        dm_proj = [[1.0, x_list[i], c1_list[i], c2_list[i]] for i in range(n)]
        fit_u = _fit_fourway_ols_equation(dm_proj, raw_um, se_mode="ols")["coef"]
        orth_m = [
            raw_um[i] - sum(dm_proj[i][k] * fit_u[k] for k in range(4))
            for i in range(n)
        ]
    else:
        orth_m = [noise_scale * raw_um[i] for i in range(n)]

    for i in range(n):
        c1 = c1_list[i]
        c2 = c2_list[i]
        xv = x_list[i]
        eps_m = orth_m[i]
        eps_y = noise_scale * (math.cos(i * 1.9 - 0.2) + 0.40 * math.sin(i * 3.1))
        mv = beta0 + beta1 * xv + gamma_m[0] * c1 + gamma_m[1] * c2 + eps_m
        yv = (
            theta0
            + theta1 * xv
            + theta2 * mv
            + theta3 * (xv * mv)
            + gamma_y[0] * c1
            + gamma_y[1] * c2
            + eps_y
        )
        ans: dict[str, Any] = {
            "respondent_id": i + 1,
            "x_treat": (xv if noise_scale == 0.0 else round(xv, 6)) if not binary_x else int(xv),
            "x_choice": "treat" if (i % 2 == 1) else "ctrl",
            "m_trust": None if i < missing_count else (mv if noise_scale == 0.0 else round(mv, 6)),
            "y_renew": yv if noise_scale == 0.0 else round(yv, 6),
            "cov_age": c1 if noise_scale == 0.0 else round(c1, 6),
            "cov_subsidy": c2 if noise_scale == 0.0 else round(c2, 6),
            "cov_const": 5.0,
            "open_secret": f"敏感门牌隐私记录_{i + 1001}",
        }
        rows.append({"answers": ans, "visibility": dict(vis_all)})

    return build_inline_sandbox(
        title="wave44-fourway-fixture",
        questions=questions,
        rows=rows,
        classification="simulated",
    )


def _make_scm_panel_data(
    *,
    t_pre: int = 6,
    t_post: int = 4,
    true_weights: list[float] | None = None,
    post_jump: float = 2.40,
    pre_noise: float = 0.0,
    outside_offset: float = 0.0,
) -> dict[str, Any]:
    weights = list(true_weights or [0.50, 0.30, 0.20, 0.0, 0.0])
    j_donors = len(weights)
    t_total = t_pre + t_post
    donor_matrix: list[list[float]] = []
    for j in range(j_donors):
        series_j: list[float] = []
        for t in range(t_total):
            base = (
                10.0
                + 1.8 * float(j)
                + (0.45 + 0.08 * float(j)) * float(t)
                + 0.65 * math.sin(0.75 * float(t) + 0.9 * float(j))
                + 0.30 * math.cos(0.45 * float(t) * float(j + 1))
            )
            series_j.append(round(base, 8))
        donor_matrix.append(series_j)

    treated_series: list[float] = []
    for t in range(t_total):
        synth_t = sum(weights[j] * donor_matrix[j][t] for j in range(j_donors))
        val = synth_t + outside_offset
        if t < t_pre and pre_noise > 0.0:
            val += pre_noise * (1.0 if (t % 2 == 0) else -1.0) * (1.0 + 0.15 * float(t))
        if t >= t_pre:
            val += post_jump * (1.0 + 0.08 * float(t - t_pre))
        treated_series.append(round(val, 8))

    return {
        "treated_series": treated_series,
        "donor_matrix": donor_matrix,
        "t_pre": t_pre,
        "t_post": t_post,
        "donor_names": [f"对照县域{j + 1}" for j in range(j_donors)],
        "time_labels": [f"20{16 + t}年" for t in range(t_total)],
    }


def _make_scm_long_sandbox(
    *,
    t_pre: int = 5,
    t_post: int = 3,
    post_jump: float = 2.20,
    respondents_per_cell: int = 2,
    include_unbalanced_unit: bool = True,
) -> tuple[StatisticalSandbox, dict[str, Any]]:
    panel = _make_scm_panel_data(
        t_pre=t_pre,
        t_post=t_post,
        true_weights=[0.45, 0.35, 0.20, 0.0],
        post_jump=post_jump,
    )
    unit_choices = [
        {"code": "u_pilot", "label": "示范试点街道"},
        *[
            {"code": f"u_ctrl_{j + 1}", "label": panel["donor_names"][j]}
            for j in range(len(panel["donor_matrix"]))
        ],
        {"code": "u_incomplete", "label": "缺期未追踪街道"},
    ]
    questions = [
        {"id": "unit_code", "variable": "unit_code", "text": "调研街道单元", "type": "single", "choices": unit_choices},
        {"id": "wave_year", "variable": "wave_year", "text": "追踪年份期次", "type": "number"},
        {"id": "care_index", "variable": "care_index", "text": "社区助餐服务覆盖指数", "type": "number"},
        {"id": "open_memo", "variable": "open_memo", "text": "街道访谈保密纪要", "type": "text"},
    ]
    vis_all = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    t_total = t_pre + t_post
    years = [2018 + t for t in range(t_total)]

    def _emit_cell(u_code: str, yr: int, target_mean: float) -> None:
        for r_idx in range(respondents_per_cell):
            # Symmetric micro-offsets averaging to exact target_mean
            offset = 0.0 if respondents_per_cell == 1 else (0.12 if r_idx % 2 == 0 else -0.12)
            rows.append({
                "answers": {
                    "unit_code": u_code,
                    "wave_year": yr,
                    "care_index": round(target_mean + offset, 8),
                    "open_memo": f"保密街道访谈原话_{u_code}_{yr}_{r_idx}",
                },
                "visibility": dict(vis_all),
            })

    for t_idx, yr in enumerate(years):
        _emit_cell("u_pilot", yr, panel["treated_series"][t_idx])
        for j, d_series in enumerate(panel["donor_matrix"]):
            _emit_cell(f"u_ctrl_{j + 1}", yr, d_series[t_idx])
        if include_unbalanced_unit and t_idx < t_total - 2:
            _emit_cell("u_incomplete", yr, 11.5 + 0.3 * t_idx)

    sb = build_inline_sandbox(
        title="wave44-scm-long-panel",
        questions=questions,
        rows=rows,
        classification="simulated",
    )
    return sb, {"panel": panel, "years": years, "intervention_year": years[t_pre]}


class _ScriptedWave44Provider:
    """Deterministic offline provider driving execute_autonomous_research_core tool calls."""

    def __init__(self, scripted_batches: list[list[dict[str, Any]]]) -> None:
        self._phase2 = list(scripted_batches)
        self._p2_idx = 0

    async def agent_step(
        self,
        cfg: dict[str, Any],
        key: str,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]],
        tool_choice: str = "auto",
        limit: int = 196608,
        timeout: int = 45,
    ) -> Any:
        sys_txt = str(messages[0].get("content") or "") if messages else ""
        if "Adversarial Reviewer" in sys_txt:
            if any(m.get("role") == "tool" for m in messages) or tool_choice == "none":
                return SimpleNamespace(
                    reasoning="已完成四向中介分解与合成控制快照复核。",
                    text=json.dumps(
                        {
                            "decision": "approve",
                            "summary": "VanderWeele 四向分解与合成控制凸单纯形匹配全部通过独立哈希核验。",
                            "findings": ["四向分量加和精确恒等且单纯形权重严格非负。"],
                        },
                        ensure_ascii=False,
                    ),
                    tool_calls=(),
                )
            ctx_m = re.search(
                r"<reviewer-context>\s*(\{.*?\})\s*</reviewer-context>",
                str(messages[1].get("content") or ""),
                re.S,
            )
            snaps = json.loads(ctx_m.group(1)).get("snapshots", []) if ctx_m else []
            return SimpleNamespace(
                reasoning="核验统计快照哈希。",
                text="",
                tool_calls=(
                    SimpleNamespace(
                        id="rev_verify_w44",
                        name="verify_evidence_hashes",
                        arguments={"snapshot_ids": snaps},
                    ),
                ),
            )

        if self._p2_idx < len(self._phase2) and tool_choice != "none":
            batch = self._phase2[self._p2_idx]
            self._p2_idx += 1
            return SimpleNamespace(
                reasoning="执行四向效应分解与合成控制安慰剂检验。",
                text="",
                tool_calls=tuple(
                    SimpleNamespace(id=f"tc_w44_{self._p2_idx}_{j}", name=c["name"], arguments=c["args"])
                    for j, c in enumerate(batch)
                ),
            )
        return SimpleNamespace(
            reasoning="收束四向效应分解与合成控制探索结论。",
            text=json.dumps(
                {
                    "headline": "适老信任与助餐触达呈协同交互且试点街道净缺口稳健",
                    "mechanism": "四向效应分解剥离受控直接与中介交互，合成控制消除前测趋势差异。",
                    "paradoxDetail": "反向遮掩情形自动切换绝对幅值贡献率披露。",
                    "scopeBoundary": "横截面四向分解与准自然实验合成控制不替代随机对照实验。",
                },
                ensure_ascii=False,
            ),
            tool_calls=(),
        )

    async def complete(
        self,
        cfg: dict[str, Any],
        key: str,
        messages: list[dict[str, Any]],
        limit: int = 65536,
        **_: Any,
    ) -> str:
        return json.dumps(
            {
                "headline": "县域智慧助餐四向机制与合成控制核心发现",
                "mechanism": "四向分项精确加和且凸单纯形反事实轨迹高度贴合。",
                "paradoxDetail": "严守非负单纯形权重防止负权重凸包外推。",
                "scopeBoundary": "观测与面板条件关联，完整披露交互项 p 值与安慰剂排位。",
            },
            ensure_ascii=False,
        )


def _run_node_weaver(script_body: str, payload: dict[str, Any]) -> Any:
    """Execute Node --experimental-strip-types against fourway-mediation-and-scm-weaver.ts via stdin."""
    js = (
        "import fs from 'node:fs';\n"
        f"import * as weaver from '{WEAVER_TS_REL}';\n"
        "const payload = JSON.parse(fs.readFileSync(0, 'utf8'));\n"
        f"{script_body}\n"
    )
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", js],
        input=json.dumps(payload),
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=25,
        check=True,
    )
    return json.loads(proc.stdout.strip())


# ============================================================================
# Section A (56 cases): VanderWeele (2014) 4-Way Mediation-Interaction Engine
# ============================================================================


@pytest.mark.parametrize(
    "x0,x1,m_star,se_type,binary_x",
    [
        (None, None, None, "HC1", True),
        (None, None, None, "OLS", True),
        (0.0, 1.0, 1.5, "HC1", True),
        (0.0, 1.0, 2.2, "OLS", True),
        (None, None, None, "HC1", False),
        (None, None, None, "OLS", False),
        (2.0, 3.5, None, "HC1", False),
        (2.0, 3.5, 2.8, "OLS", False),
        (1.8, 4.2, 1.0, "HC1", False),
        (3.5, 2.0, 2.5, "HC1", False),
        (-0.5, 1.5, 0.0, "OLS", False),
        (2.2, 2.9, 3.4, "HC1", False),
    ],
)
def test_fourway_exact_algebraic_additivity_partition(
    x0: float | None,
    x1: float | None,
    m_star: float | None,
    se_type: str,
    binary_x: bool,
) -> None:
    sb = _make_fourway_sandbox(150, binary_x=binary_x)
    res = sb.compute_vanderweele_four_way_decomposition(
        "y_renew",
        "x_treat",
        "m_trust",
        ["cov_age", "cov_subsidy"],
        x0=x0,
        x1=x1,
        m_star=m_star,
        se_type=se_type,
    ).data
    sum_4 = res["cde"] + res["int_ref"] + res["int_med"] + res["pie"]
    assert abs(sum_4 - res["total_effect"]) < 1e-8
    assert res["additivity_residual"] < 1e-12
    assert abs((res["cde"] + res["int_ref"]) - res["pnde"]) < 1e-8
    assert abs((res["int_med"] + res["pie"]) - res["tnie"]) < 1e-8
    assert abs((res["int_ref"] + res["int_med"]) - res["total_interaction"]) < 1e-8
    assert abs((res["pnde"] + res["tnie"]) - res["total_effect"]) < 1e-8


@pytest.mark.parametrize(
    "beta1,theta1,theta2,dx_pair",
    [
        (0.60, 0.50, 0.40, (0.0, 1.0)),
        (0.85, 0.30, 0.70, (1.0, 3.0)),
        (-0.55, -0.40, 0.65, (2.0, 4.0)),
        (0.45, 0.75, -0.30, (0.0, 1.0)),
        (0.90, 0.20, 0.50, (1.5, 2.5)),
        (-0.70, 0.60, -0.50, (0.5, 2.0)),
    ],
)
def test_fourway_reduces_to_baron_kenny_when_theta3_is_zero(
    beta1: float,
    theta1: float,
    theta2: float,
    dx_pair: tuple[float, float],
) -> None:
    sb = _make_fourway_sandbox(
        180,
        beta1=beta1,
        theta1=theta1,
        theta2=theta2,
        theta3=0.0,
        gamma_m=(0.0, 0.0),
        gamma_y=(0.0, 0.0),
        noise_scale=0.0,
    )
    x0_in, x1_in = dx_pair
    res = sb.compute_vanderweele_four_way_decomposition(
        "y_renew",
        "x_treat",
        "m_trust",
        x0=x0_in,
        x1=x1_in,
        m_star=9.99,
    ).data
    dx = x1_in - x0_in
    assert abs(res["theta_3"]) < 1e-9
    assert abs(res["int_ref"]) < 1e-9
    assert abs(res["int_med"]) < 1e-9
    assert abs(res["cde"] - theta1 * dx) < 1e-6
    assert abs(res["pie"] - (theta2 * beta1 * dx)) < 1e-6
    assert abs(res["pnde"] - res["cde"]) < 1e-9
    assert abs(res["tnie"] - res["pie"]) < 1e-9


@pytest.mark.parametrize("se_mode", ["hc1", "ols"])
@pytest.mark.parametrize(
    "comp_key",
    [
        "cde_detail",
        "int_ref_detail",
        "int_med_detail",
        "pie_detail",
        "pnde_detail",
        "tnie_detail",
        "total_interaction_detail",
        "total_effect_detail",
    ],
)
def test_fourway_analytical_delta_se_matches_finite_difference_jacobian(
    se_mode: str,
    comp_key: str,
) -> None:
    sb = _make_fourway_sandbox(140, theta3=0.38, noise_scale=0.24)
    x_arr = [float(r.answers["x_treat"]) for r in sb.active_rows]
    m_arr = [float(r.answers["m_trust"]) for r in sb.active_rows]
    y_arr = [float(r.answers["y_renew"]) for r in sb.active_rows]
    c1_arr = [float(r.answers["cov_age"]) for r in sb.active_rows]
    c2_arr = [float(r.answers["cov_subsidy"]) for r in sb.active_rows]

    x0_v, x1_v, m_star_v = 1.8, 3.4, 2.7
    res = _compute_fourway_from_arrays(
        predictor=x_arr,
        mediator=m_arr,
        outcome=y_arr,
        covariates=[c1_arr, c2_arr],
        x0=x0_v,
        x1=x1_v,
        m_star=m_star_v,
        se_mode=se_mode,
    )

    mc1 = sum(c1_arr) / len(c1_arr)
    mc2 = sum(c2_arr) / len(c2_arr)
    dm = [[1.0, x_arr[i], c1_arr[i] - mc1, c2_arr[i] - mc2] for i in range(len(x_arr))]
    dy = [[1.0, x_arr[i], m_arr[i], x_arr[i] * m_arr[i], c1_arr[i] - mc1, c2_arr[i] - mc2] for i in range(len(x_arr))]
    fm = _fit_fourway_ols_equation(dm, m_arr, se_mode=se_mode)
    fy = _fit_fourway_ols_equation(dy, y_arr, se_mode=se_mode)
    phi0 = [fm["coef"][0], fm["coef"][1], fy["coef"][0], fy["coef"][1], fy["coef"][2], fy["coef"][3]]
    sigma = [[0.0] * 6 for _ in range(6)]
    for a in range(2):
        for b in range(2):
            sigma[a][b] = fm["cov"][a][b]
    for a in range(4):
        for b in range(4):
            sigma[2 + a][2 + b] = fy["cov"][a][b]

    dx = x1_v - x0_v

    def _eval_fn(p: list[float]) -> float:
        b0, b1, _t0, t1, t2, t3 = p
        cde = (t1 + t3 * m_star_v) * dx
        iref = t3 * (b0 + b1 * x0_v - m_star_v) * dx
        imed = t3 * b1 * dx * dx
        pie = (t2 + t3 * x0_v) * b1 * dx
        mapping = {
            "cde_detail": cde,
            "int_ref_detail": iref,
            "int_med_detail": imed,
            "pie_detail": pie,
            "pnde_detail": cde + iref,
            "tnie_detail": imed + pie,
            "total_interaction_detail": iref + imed,
            "total_effect_detail": cde + iref + imed + pie,
        }
        return mapping[comp_key]

    eps = 1e-7
    num_grad: list[float] = []
    for k in range(6):
        p_plus = list(phi0)
        p_minus = list(phi0)
        p_plus[k] += eps
        p_minus[k] -= eps
        num_grad.append((_eval_fn(p_plus) - _eval_fn(p_minus)) / (2.0 * eps))

    num_var = sum(num_grad[a] * sigma[a][b] * num_grad[b] for a in range(6) for b in range(6))
    num_se = math.sqrt(max(0.0, num_var))
    assert abs(res[comp_key]["se_delta"] - num_se) < 1e-8


def test_fourway_binary_predictor_defaults_to_0_and_1() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert res["is_binary_treatment"] is True
    assert res["x0"] == 0.0
    assert res["x1"] == 1.0
    assert res["delta_x"] == 1.0
    assert abs(res["m_star"] - res["mean_m"]) < 1e-9


def test_fourway_single_choice_two_level_predictor_supported() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_choice", "m_trust").data
    assert res["is_binary_treatment"] is True
    assert res["x0"] == 0.0 and res["x1"] == 1.0
    assert abs(res["cde"] + res["int_ref"] + res["int_med"] + res["pie"] - res["total_effect"]) < 1e-8


def test_fourway_continuous_predictor_defaults_to_mean_plus_one_sd() -> None:
    sb = _make_fourway_sandbox(120, binary_x=False)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert res["is_binary_treatment"] is False
    assert abs(res["x0"] - res["mean_x"]) < 1e-9
    assert abs(res["x1"] - (res["mean_x"] + res["sd_x"])) < 1e-8
    assert abs(res["delta_x"] - res["sd_x"]) < 1e-8


def test_fourway_m_star_at_mu_m0_collapses_int_ref_to_zero() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True, theta3=0.42)
    base = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    mu_m0 = base["beta_0"] + base["beta_1"] * base["x0"]
    res_at_mu0 = sb.compute_vanderweele_four_way_decomposition(
        "y_renew",
        "x_treat",
        "m_trust",
        m_star=mu_m0,
    ).data
    assert abs(res_at_mu0["int_ref"]) < 1e-8
    assert abs(res_at_mu0["cde"] - res_at_mu0["pnde"]) < 1e-8


def test_fourway_covariate_shift_invariance_due_to_mean_centering() -> None:
    sb1 = _make_fourway_sandbox(120, binary_x=False)
    r1 = sb1.compute_vanderweele_four_way_decomposition(
        "y_renew", "x_treat", "m_trust", ["cov_age", "cov_subsidy"]
    ).data
    # Shift cov_age by +100 across all rows: centered covariate evaluation at E[C] must leave CDE/INT_ref/INT_med/PIE invariant
    sb2 = _make_fourway_sandbox(120, binary_x=False)
    for r in sb2.active_rows:
        r.answers["cov_age"] = float(r.answers["cov_age"]) + 100.0
    r2 = sb2.compute_vanderweele_four_way_decomposition(
        "y_renew", "x_treat", "m_trust", ["cov_age", "cov_subsidy"]
    ).data
    for key in ("cde", "int_ref", "int_med", "pie", "total_effect", "te_se"):
        assert abs(r1[key] - r2[key]) < 1e-7


def test_fourway_recovers_noiseless_structural_parameters_with_covariates() -> None:
    sb = _make_fourway_sandbox(
        180,
        binary_x=True,
        beta0=1.10,
        beta1=0.80,
        theta0=0.50,
        theta1=0.40,
        theta2=0.60,
        theta3=0.25,
        gamma_m=(0.50, -0.35),
        gamma_y=(0.70, -0.45),
        noise_scale=0.0,
    )
    base = sb.compute_vanderweele_four_way_decomposition(
        "y_renew", "x_treat", "m_trust", ["cov_age", "cov_subsidy"]
    ).data
    mu_m0 = base["beta_0"]
    res = sb.compute_vanderweele_four_way_decomposition(
        "y_renew", "x_treat", "m_trust", ["cov_age", "cov_subsidy"], m_star=mu_m0
    ).data
    assert abs(res["beta_1"] - 0.80) < 1e-8
    assert abs(res["theta_1"] - 0.40) < 1e-8
    assert abs(res["theta_2"] - 0.60) < 1e-8
    assert abs(res["theta_3"] - 0.25) < 1e-8
    assert abs(res["cde"] - (0.40 + 0.25 * mu_m0)) < 1e-8
    assert abs(res["int_ref"]) < 1e-8
    assert abs(res["int_med"] - 0.25 * 0.80) < 1e-8
    assert abs(res["pie"] - 0.60 * 0.80) < 1e-8


def test_fourway_module_level_helper_accepts_raw_row_dicts_and_sandbox() -> None:
    sb = _make_fourway_sandbox(100, binary_x=True)
    raw_rows = [dict(r.answers) for r in sb.active_rows]
    d_from_rows = compute_vanderweele_four_way_decomposition(
        raw_rows, "y_renew", "x_treat", "m_trust", ["cov_age"]
    )
    d_from_sb = run_vanderweele_four_way_decomposition(
        sb, "y_renew", "x_treat", "m_trust", ["cov_age"]
    )
    assert abs(d_from_rows["total_effect"] - d_from_sb["total_effect"]) < 1e-9
    assert abs(d_from_rows["pie"] - d_from_sb["pie"]) < 1e-9


def test_fourway_on_planted_trap_benchmark_executes_cleanly() -> None:
    title, qs, rows = build_planted_trap_benchmark()
    sb = build_inline_sandbox(title=title, questions=qs, rows=rows, classification="simulated")
    sb.apply_cleaning_pipeline(drop_straightliners=True)
    res = sb.compute_vanderweele_four_way_decomposition(
        "adopt_intention", "subsidy_support", "tech_ease", ["ui_fluency"]
    ).data
    assert res["n"] == 226
    assert abs(res["cde"] + res["int_ref"] + res["int_med"] + res["pie"] - res["total_effect"]) < 1e-8
    _assert_wave44_prose_hygiene(res["summary"])


def test_fourway_suppressor_opposite_sign_blocks_unbounded_proportions() -> None:
    # Direct effect strongly negative (-0.95) while indirect effect positive (+0.65) -> opposite signs!
    sb = _make_fourway_sandbox(
        160,
        binary_x=True,
        beta0=1.0,
        beta1=1.0,
        theta1=-0.95,
        theta2=0.65,
        theta3=0.05,
        noise_scale=0.10,
    )
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert res["suppression_detected"] is True
    assert res["proportions_valid"] is False
    assert "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN" in res["diagnostics"]
    assert res["pai"] is None
    assert res["proportion_mediated"] is None
    assert res["proportion_interaction"] is None
    assert res["proportion_cde"] is None
    assert res["proportion_pie"] is None


def test_fourway_suppressor_table_switches_to_bounded_magnitude_shares() -> None:
    sb = _make_fourway_sandbox(
        150,
        binary_x=True,
        beta1=0.90,
        theta1=-0.80,
        theta2=0.75,
        theta3=0.02,
        noise_scale=0.08,
    )
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert res["table"]["headers"][-1] == "绝对幅值份额 (%)"
    for row in res["table"]["rows"][:-1]:
        assert str(row[-1]).startswith("幅值 ")
    shares_sum = sum(c["abs_magnitude_share"] for c in res["components"])
    assert abs(shares_sum - 1.0) < 1e-8


def test_fourway_near_zero_total_effect_emits_weak_total_diagnostic() -> None:
    # Exact cancellation: theta1 = -0.60, beta1 = 1.0, theta2 = +0.60, theta3 = 0 -> TE ~= 0 while CDE & PIE significant
    sb = _make_fourway_sandbox(
        180,
        binary_x=True,
        beta0=1.0,
        beta1=1.0,
        theta1=-0.60,
        theta2=0.60,
        theta3=0.0,
        gamma_m=(0.0, 0.0),
        gamma_y=(0.0, 0.0),
        noise_scale=0.08,
    )
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert "FOURWAY_TOTAL_EFFECT_NEAR_ZERO" in res["diagnostics"]
    assert "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN" in res["diagnostics"]
    assert res["proportions_valid"] is False


def test_fourway_concordant_positive_paths_report_valid_bounded_proportions() -> None:
    sb = _make_fourway_sandbox(
        180,
        binary_x=True,
        beta0=1.20,
        beta1=0.75,
        theta1=0.55,
        theta2=0.50,
        theta3=0.68,
        gamma_m=(0.35, -0.30),
        gamma_y=(0.0, 0.0),
        noise_scale=0.10,
    )
    res = sb.compute_vanderweele_four_way_decomposition(
        "y_renew", "x_treat", "m_trust", ["cov_age", "cov_subsidy"], m_star=0.80
    ).data
    assert res["proportions_valid"] is True
    assert "FOURWAY_VALID_DECOMPOSITION_PASSED" in res["diagnostics"]
    assert "FOURWAY_XM_INTERACTION_SIGNIFICANT" in res["diagnostics"]
    assert 0.0 < float(res["pai"]) < 1.0
    assert 0.0 < float(res["pa_int"]) < 1.0
    prop_sum = (
        float(res["proportion_cde"])
        + float(res["proportion_int_ref"])
        + float(res["proportion_int_med"])
        + float(res["proportion_pie"])
    )
    assert abs(prop_sum - 1.0) < 1e-8


def test_fourway_suppressor_non_causal_interpretation_omits_misleading_pct() -> None:
    sb = _make_fourway_sandbox(
        150,
        binary_x=True,
        beta1=0.95,
        theta1=-0.85,
        theta2=0.70,
        theta3=0.0,
        noise_scale=0.08,
    )
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    interp = _build_specialty_non_causal_interpretation(rec)
    assert "隐去无界百分比占比" in interp
    _assert_wave44_prose_hygiene(interp)


def test_fourway_conditional_cde_curve_monotone_increasing_when_theta3_positive() -> None:
    sb = _make_fourway_sandbox(160, binary_x=True, theta1=0.30, theta3=0.45, noise_scale=0.10)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    curve = res["conditional_cde_curve"]
    assert len(curve) == 5
    assert [pt["quantile"] for pt in curve] == [0.10, 0.25, 0.50, 0.75, 0.90]
    estimates = [pt["cde_estimate"] for pt in curve]
    assert all(estimates[i] < estimates[i + 1] for i in range(4))


def test_fourway_conditional_cde_curve_monotone_decreasing_when_theta3_negative() -> None:
    sb = _make_fourway_sandbox(160, binary_x=True, theta1=0.80, theta3=-0.40, noise_scale=0.10)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    curve = res["conditional_cde_curve"]
    estimates = [pt["cde_estimate"] for pt in curve]
    assert all(estimates[i] > estimates[i + 1] for i in range(4))


def test_fourway_conditional_cde_curve_flat_when_theta3_zero() -> None:
    sb = _make_fourway_sandbox(
        160,
        binary_x=True,
        theta1=0.52,
        theta3=0.0,
        gamma_m=(0.0, 0.0),
        gamma_y=(0.0, 0.0),
        noise_scale=0.0,
    )
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    estimates = [pt["cde_estimate"] for pt in res["conditional_cde_curve"]]
    assert max(estimates) - min(estimates) < 1e-8


def test_fourway_validation_blocks_open_text_variable() -> None:
    sb = _make_fourway_sandbox(60)
    with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
        sb.compute_vanderweele_four_way_decomposition("open_secret", "x_treat", "m_trust")


def test_fourway_validation_rejects_duplicate_variables_and_equal_x0_x1() -> None:
    sb = _make_fourway_sandbox(60)
    with pytest.raises(ValueError, match="duplicate_variables_in_fourway_decomposition"):
        sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "x_treat")
    with pytest.raises(ValueError, match="fourway_x1_equals_x0"):
        sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust", x0=2.0, x1=2.0)


def test_fourway_validation_rejects_zero_variance_covariate() -> None:
    sb = _make_fourway_sandbox(60)
    with pytest.raises(ValueError, match="zero_variance_covariate"):
        sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust", ["cov_const"])


def test_fourway_validation_rejects_invalid_se_type_and_alpha() -> None:
    sb = _make_fourway_sandbox(60)
    with pytest.raises(ValueError, match="invalid_fourway_se_type"):
        sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust", se_type="HC9")
    with pytest.raises(ValueError, match="invalid_alpha_in_fourway_decomposition"):
        sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust", alpha=0.65)


def test_fourway_validation_rejects_insufficient_complete_rows_and_excess_covariates() -> None:
    sb_small = _make_fourway_sandbox(25, missing_count=12)
    with pytest.raises(ValueError, match="insufficient_rows_for_fourway_decomposition"):
        sb_small.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust")
    sb_ok = _make_fourway_sandbox(60)
    with pytest.raises(ValueError, match="too_many_covariates_max_12_in_fourway"):
        sb_ok.compute_vanderweele_four_way_decomposition(
            "y_renew", "x_treat", "m_trust", [f"c{k}" for k in range(13)]
        )


def test_fourway_listwise_excludes_missing_rows_without_imputation() -> None:
    sb = _make_fourway_sandbox(120, missing_count=15)
    res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert res["n"] == 105
    assert res["missing_rows_excluded"] == 15


# ============================================================================
# Section B (56 cases): Abadie Synthetic Control & Placebo Engine
# ============================================================================


@pytest.mark.parametrize(
    "raw_vec",
    [
        [0.2, 0.5, 0.3],
        [1.0, 0.0, 0.0, 0.0],
        [-2.0, -5.0, -1.0, -3.0],
        [10.0, -4.0, 2.0, 0.5],
        [0.25, 0.25, 0.25, 0.25],
        [3.0, 3.0, 3.0],
        [0.0, 0.0, 0.0, 0.0, 0.0],
        [100.0, 99.6, 1.0, -20.0],
        [-0.1, 0.6, 0.7, -0.2],
        [5.5],
        [],
        [0.12, 0.08, 0.45, 0.35, -0.05, 0.05],
    ],
)
def test_simplex_projection_exact_kkt_optimality_and_nonnegativity(raw_vec: list[float]) -> None:
    proj = project_simplex_weights(raw_vec)
    alias_proj = project_onto_unit_simplex(raw_vec)
    assert proj == alias_proj
    if not raw_vec:
        assert proj == []
        return
    assert len(proj) == len(raw_vec)
    assert all(w >= 0.0 for w in proj)
    assert abs(sum(proj) - 1.0) < 1e-12
    # Variational inequality check for Euclidean projection onto convex set: (v - w) dot (u - w) <= 0 for all vertices e_k
    for k in range(len(raw_vec)):
        dot_val = sum((raw_vec[j] - proj[j]) * ((1.0 if j == k else 0.0) - proj[j]) for j in range(len(raw_vec)))
        assert dot_val <= 1e-11


@pytest.mark.parametrize(
    "true_w",
    [
        [0.60, 0.40, 0.0, 0.0],
        [0.50, 0.30, 0.20, 0.0, 0.0],
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
        [0.25, 0.25, 0.25, 0.25],
        [0.15, 0.35, 0.10, 0.40, 0.0, 0.0],
        [0.40, 0.0, 0.35, 0.0, 0.25, 0.0, 0.0, 0.0],
        [0.10] * 10,
    ],
)
def test_scm_recovers_exact_interior_convex_weights_and_post_att(true_w: list[float]) -> None:
    panel = _make_scm_panel_data(
        t_pre=8,
        t_post=4,
        true_weights=true_w,
        post_jump=2.50,
        pre_noise=0.0,
    )
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=8,
        donor_names=panel["donor_names"],
        time_labels=panel["time_labels"],
    )
    assert res["solver_converged"] is True
    assert all(w >= 0.0 for w in res["weights"])
    assert abs(sum(res["weights"]) - 1.0) < 1e-8
    assert res["rmspe_pre"] < 1e-5
    expected_post_gaps = [2.50 * (1.0 + 0.08 * float(k)) for k in range(4)]
    expected_att = sum(expected_post_gaps) / 4.0
    assert abs(res["att_scm"] - expected_att) < 1e-4


@pytest.mark.parametrize(
    "outside_offset",
    [6.5, 12.0, -7.0, -14.0],
)
def test_scm_outside_convex_hull_enforces_simplex_without_negative_extrapolation(
    outside_offset: float,
) -> None:
    panel = _make_scm_panel_data(
        t_pre=6,
        t_post=3,
        true_weights=[0.5, 0.3, 0.2, 0.0],
        post_jump=1.5,
        outside_offset=outside_offset,
    )
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert all(w >= 0.0 for w in res["weights"])
    assert abs(sum(res["weights"]) - 1.0) < 1e-8
    assert res["outside_convex_hull"] is True
    assert res["convex_hull_passed"] is False
    assert "SCM_OUTSIDE_CONVEX_HULL" in res["diagnostics"]
    assert "SCM_POOR_PRE_TREATMENT_FIT" in res["diagnostics"]
    assert res["scm_valid_passed"] is False


def test_scm_oscillating_series_outside_donor_envelope_triggers_convex_hull_warning() -> None:
    panel = _make_scm_panel_data(t_pre=6, t_post=3, true_weights=[0.5, 0.5, 0.0, 0.0], post_jump=2.0)
    # Keep mean near middle donor mean while 4/6 (>50%) pre periods swing outside [min, max]
    tr = list(panel["treated_series"])
    for t in range(4):
        col = [panel["donor_matrix"][j][t] for j in range(4)]
        tr[t] = (max(col) + 4.0) if (t % 2 == 0) else (min(col) - 4.0)
    res = compute_synthetic_control_placebo(
        treated_series=tr,
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert res["pre_periods_outside_range_count"] >= 4
    assert res["outside_convex_hull"] is True
    assert "SCM_OUTSIDE_CONVEX_HULL" in res["diagnostics"]


def test_scm_single_period_minor_excursion_below_half_threshold_does_not_false_trigger() -> None:
    panel = _make_scm_panel_data(t_pre=6, t_post=3, true_weights=[0.5, 0.5, 0.0, 0.0], post_jump=3.0)
    tr = list(panel["treated_series"])
    col0 = [panel["donor_matrix"][j][0] for j in range(4)]
    tr[0] = min(col0) - 0.02
    res = compute_synthetic_control_placebo(
        treated_series=tr,
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert res["pre_periods_outside_range_count"] == 1
    assert res["outside_convex_hull"] is False


def test_scm_fista_qp_alias_and_single_donor_degenerate_solver() -> None:
    sol1 = solve_simplex_quadratic_program([1.0, 2.0, 3.0], [[1.0, 2.0, 3.0]])
    assert sol1["weights"] == [1.0] and sol1["converged"] is True
    sol0 = solve_synthetic_control_simplex_weights([1.0, 2.0], [])
    assert sol0["weights"] == [] and sol0["converged"] is True


def test_scm_constant_treated_pre_series_uses_pooled_sd_fallback_safely() -> None:
    donor_mat = [
        [8.0, 8.5, 9.0, 9.5, 10.0, 10.5],
        [12.0, 11.5, 11.0, 10.5, 11.0, 11.5],
        [9.5, 10.0, 10.5, 11.0, 11.5, 12.0],
    ]
    # Treated pre-series is constant 10.0 = 0.5 * donor0 + 0.5 * donor1 on pre periods 0..3!
    tr = [10.0, 10.0, 10.0, 10.0, 13.0, 13.5]
    res = compute_synthetic_control_placebo(
        treated_series=tr,
        donor_matrix=donor_mat,
        pre_period_count=4,
    )
    assert math.isfinite(res["pre_nrmse"])
    assert res["rmspe_pre"] < 1e-5


def test_scm_poor_pre_fit_inside_hull_emits_poor_fit_diagnostic() -> None:
    # Treated pre-series oscillates antiphase to donors while staying inside [min_donor, max_donor]
    donor_mat = [
        [10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0],
        [20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0],
        [15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0, 15.0],
        [12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.0],
    ]
    tr = [11.0, 19.0, 11.0, 19.0, 11.0, 19.0, 18.0, 18.5]
    res = compute_synthetic_control_placebo(
        treated_series=tr,
        donor_matrix=donor_mat,
        pre_period_count=5,
    )
    assert res["outside_convex_hull"] is False
    assert res["pre_nrmse"] > 0.35
    assert res["pre_fit_poor"] is True
    assert "SCM_POOR_PRE_TREATMENT_FIT" in res["diagnostics"]
    assert res["scm_valid_passed"] is False


def test_scm_tight_pre_fit_passes_pre_fit_gate() -> None:
    panel = _make_scm_panel_data(t_pre=6, t_post=4, post_jump=3.2, pre_noise=0.01)
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert res["pre_nrmse"] < 0.05
    assert res["pre_fit_passed"] is True
    assert "SCM_POOR_PRE_TREATMENT_FIT" not in res["diagnostics"]


@pytest.mark.parametrize("j_donors", [9, 14])
def test_scm_strong_post_jump_achieves_rank_1_and_passes_placebo_alpha_010(j_donors: int) -> None:
    true_w = [0.45, 0.35, 0.20, *([0.0] * (j_donors - 3))]
    panel = _make_scm_panel_data(t_pre=6, t_post=4, true_weights=true_w, post_jump=3.50, pre_noise=0.02)
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
        alpha=0.10,
    )
    assert res["placebo_rank"] == 1
    assert abs(res["p_placebo"] - 1.0 / float(j_donors + 1)) < 1e-8
    assert res["placebo_significant"] is True
    assert res["scm_valid_passed"] is True
    assert "SCM_VALID_TRAJECTORY_PASSED" in res["diagnostics"]
    assert len(res["placebo_units"]) == j_donors + 1


def test_scm_zero_post_jump_yields_insignificant_placebo_rank() -> None:
    true_w = [0.40, 0.35, 0.25, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    panel = _make_scm_panel_data(t_pre=6, t_post=4, true_weights=true_w, post_jump=0.0, pre_noise=0.18)
    # Give donor 0 a noticeable idiosyncratic post drift so treated unit is definitely not rank 1
    for t in range(6, 10):
        panel["donor_matrix"][4][t] += 2.5
        panel["donor_matrix"][5][t] -= 2.5
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
        alpha=0.10,
    )
    assert res["placebo_rank"] >= 2
    assert res["p_placebo"] > 0.10
    assert res["placebo_significant"] is False
    assert "SCM_PLACEBO_RANK_NOT_SIGNIFICANT" in res["diagnostics"]
    assert res["scm_valid_passed"] is False


def test_scm_placebo_excludes_treated_unit_from_donor_pseudo_pools() -> None:
    # Even if treated unit has an astronomical post jump (+500), donor placebo trajectories must remain completely unaffected!
    panel_modest = _make_scm_panel_data(
        t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0, 0.0], post_jump=2.0
    )
    panel_huge = _make_scm_panel_data(
        t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0, 0.0], post_jump=500.0
    )
    r1 = compute_synthetic_control_placebo(
        treated_series=panel_modest["treated_series"],
        donor_matrix=panel_modest["donor_matrix"],
        pre_period_count=5,
    )
    r2 = compute_synthetic_control_placebo(
        treated_series=panel_huge["treated_series"],
        donor_matrix=panel_huge["donor_matrix"],
        pre_period_count=5,
    )
    for j in range(1, 6):
        assert r1["placebo_units"][j]["gap_series"] == r2["placebo_units"][j]["gap_series"]
        assert r1["placebo_units"][j]["rmspe_ratio"] == r2["placebo_units"][j]["rmspe_ratio"]


def test_scm_run_placebo_false_skips_donor_permutations_cleanly() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0], post_jump=2.0)
    res = run_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
        run_placebo=False,
    )
    assert len(res["placebo_units"]) == 1
    assert res["p_placebo"] == 1.0
    assert res["placebo_significant"] is False


def test_scm_small_donor_pool_j4_cannot_falsely_pass_alpha_010() -> None:
    # With J = 4 donors, minimum possible rank probability is 1 / (4 + 1) = 0.20 > 0.10!
    panel = _make_scm_panel_data(t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0], post_jump=5.0)
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
        alpha=0.10,
    )
    assert res["placebo_rank"] == 1
    assert abs(res["p_placebo"] - 0.20) < 1e-9
    assert res["placebo_significant"] is False
    assert "SCM_PLACEBO_RANK_NOT_SIGNIFICANT" in res["diagnostics"]


def test_scm_rmspe_floor_prevents_division_by_zero_on_exact_zero_pre_error() -> None:
    panel = _make_scm_panel_data(
        t_pre=6, t_post=3, true_weights=[0.5, 0.5, 0.0, 0.0], post_jump=1.0, pre_noise=0.0
    )
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert math.isfinite(res["rmspe_ratio"])
    assert res["rmspe_ratio"] > 100.0


def test_scm_trajectory_donor_min_max_envelope_bounds_donors() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3, true_weights=[0.4, 0.4, 0.2, 0.0], post_jump=1.8)
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
    )
    assert len(res["trajectory"]) == 8
    for t_idx, row in enumerate(res["trajectory"]):
        col = [panel["donor_matrix"][j][t_idx] for j in range(4)]
        assert abs(row["donor_min"] - min(col)) < 1e-8
        assert abs(row["donor_max"] - max(col)) < 1e-8
        assert row["is_post_period"] is (t_idx >= 5)


def test_scm_long_panel_sandbox_averages_multi_respondent_cells_and_drops_unbalanced_unit() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.20, respondents_per_cell=2)
    res_panel = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    ).data
    res_direct = compute_synthetic_control_placebo(
        treated_series=meta["panel"]["treated_series"],
        donor_matrix=meta["panel"]["donor_matrix"],
        pre_period_count=5,
    )
    assert res_panel["donor_count"] == 4
    assert res_panel["treated_unit_name"] == "示范试点街道"
    assert abs(res_panel["att_scm"] - res_direct["att_scm"]) < 1e-7
    assert abs(res_panel["rmspe_pre"] - res_direct["rmspe_pre"]) < 1e-7
    assert res_panel["placebo_rank"] == res_direct["placebo_rank"]


def test_scm_long_panel_matches_treated_unit_by_choice_display_label() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.20)
    res = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="示范试点街道",
        intervention_time=meta["intervention_year"],
    ).data
    assert res["treated_unit_name"] == "示范试点街道"
    assert res["t_pre"] == 5 and res["t_post"] == 3


def test_scm_long_panel_default_intervention_time_splits_60_40() -> None:
    sb, _meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.0)
    res = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
    ).data
    # ceil(8 * 0.6) == 5 pre periods and 3 post periods
    assert res["t_pre"] == 5
    assert res["t_post"] == 3


def test_scm_module_level_helper_accepts_long_panel_raw_row_dicts() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.20, respondents_per_cell=1)
    raw_rows = [dict(r.answers) for r in sb.active_rows]
    res = compute_synthetic_control_placebo(
        raw_rows,
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    )
    assert res["donor_count"] == 4
    assert res["rmspe_pre"] < 1e-5


def test_scm_long_panel_respects_visibility_mask_without_imputation() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.20, respondents_per_cell=1, include_unbalanced_unit=False)
    # Hide one period of u_ctrl_4 -> u_ctrl_4 becomes unbalanced and is cleanly excluded, leaving 3 donors
    for r in sb.active_rows:
        if r.answers["unit_code"] == "u_ctrl_4" and r.answers["wave_year"] == meta["years"][2]:
            r.visibility["care_index"] = False
    res = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    ).data
    assert res["donor_count"] == 3


def test_scm_long_panel_rejects_too_few_periods_or_balanced_units() -> None:
    sb_short, _ = _make_scm_long_sandbox(t_pre=3, t_post=1, post_jump=1.5)
    with pytest.raises(ValueError, match="scm_requires_at_least_5_periods"):
        sb_short.compute_synthetic_control_placebo(
            outcome="care_index", unit_var="unit_code", time_var="wave_year", treated_unit="u_pilot"
        )


def test_scm_long_panel_rejects_invalid_intervention_split() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="scm_intervention_time_requires_3_pre_and_2_post_periods"):
        sb.compute_synthetic_control_placebo(
            outcome="care_index",
            unit_var="unit_code",
            time_var="wave_year",
            treated_unit="u_pilot",
            intervention_time=meta["years"][1],
        )


def test_scm_long_panel_rejects_unknown_treated_unit() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="treated_unit_not_in_balanced_panel"):
        sb.compute_synthetic_control_placebo(
            outcome="care_index",
            unit_var="unit_code",
            time_var="wave_year",
            treated_unit="不存在街道",
            intervention_time=meta["intervention_year"],
        )


def test_scm_validation_blocks_open_text_variable() -> None:
    sb, _ = _make_scm_long_sandbox(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
        sb.compute_synthetic_control_placebo(
            outcome="open_memo", unit_var="unit_code", time_var="wave_year", treated_unit="u_pilot"
        )


def test_scm_validation_rejects_too_few_pre_or_post_periods() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="scm_requires_at_least_3_pre_and_2_post_periods"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=panel["donor_matrix"],
            pre_period_count=2,
        )
    with pytest.raises(ValueError, match="scm_requires_at_least_3_pre_and_2_post_periods"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=panel["donor_matrix"],
            pre_period_count=7,
        )


def test_scm_validation_rejects_donor_count_outside_3_to_80() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="scm_requires_3_to_80_donor_units"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=panel["donor_matrix"][:2],
            pre_period_count=5,
        )
    with pytest.raises(ValueError, match="scm_requires_3_to_80_donor_units"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=[panel["donor_matrix"][0]] * 81,
            pre_period_count=5,
        )


def test_scm_validation_rejects_nan_or_mismatched_donor_lengths() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3)
    bad_tr = list(panel["treated_series"])
    bad_tr[2] = float("nan")
    with pytest.raises(ValueError, match="non_finite_value_in_treated_series"):
        compute_synthetic_control_placebo(
            treated_series=bad_tr,
            donor_matrix=panel["donor_matrix"],
            pre_period_count=5,
        )
    bad_donors = [list(row) for row in panel["donor_matrix"]]
    bad_donors[1] = bad_donors[1][:-1]
    with pytest.raises(ValueError, match="invalid_or_mismatched_donor_series_in_scm"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=bad_donors,
            pre_period_count=5,
        )


def test_scm_validation_rejects_invalid_alpha_and_negative_ridge() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="invalid_alpha_in_synthetic_control"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=panel["donor_matrix"],
            pre_period_count=5,
            alpha=0.80,
        )
    with pytest.raises(ValueError, match="invalid_simplex_ridge_in_synthetic_control"):
        compute_synthetic_control_placebo(
            treated_series=panel["treated_series"],
            donor_matrix=panel["donor_matrix"],
            pre_period_count=5,
            simplex_ridge=-1e-5,
        )


def test_scm_validation_rejects_missing_panel_vars_and_duplicate_panel_vars() -> None:
    sb, _ = _make_scm_long_sandbox(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="scm_requires_panel_vars_or_direct_matrix"):
        sb.compute_synthetic_control_placebo(outcome="care_index")
    with pytest.raises(ValueError, match="scm_panel_vars_must_be_distinct"):
        sb.compute_synthetic_control_placebo(
            outcome="care_index", unit_var="care_index", time_var="wave_year"
        )


def test_scm_effective_donor_count_equals_inverse_herfindahl() -> None:
    panel = _make_scm_panel_data(
        t_pre=6, t_post=3, true_weights=[0.50, 0.50, 0.0, 0.0], post_jump=2.0, pre_noise=0.0
    )
    res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    assert abs(res["effective_donor_count"] - 2.0) < 1e-4
    assert res["active_donor_count"] == 2


def test_scm_direct_series_must_be_lists_validation() -> None:
    sb, _ = _make_scm_long_sandbox(t_pre=5, t_post=3)
    with pytest.raises(ValueError, match="scm_direct_series_must_be_lists"):
        sb.compute_synthetic_control_placebo(
            treated_series="not-a-list",  # type: ignore[arg-type]
            donor_matrix=[[1.0, 2.0, 3.0, 4.0, 5.0]],
        )


# ============================================================================
# Section C (36 cases): 7-Tier Exhibits, Tool Registry, Milestones & Prose Hygiene
# ============================================================================


@pytest.mark.parametrize(
    "flags,expected_len",
    [
        ({}, 12),
        ({"include_psychometric_spatial": True}, 14),
        ({"include_robustness": True}, 16),
        ({"include_raking_aipw": True}, 18),
        ({"include_fdr_triangulation": True}, 20),
        ({"include_rdd_ebal": True}, 22),
        ({"include_fourway_scm": True}, 24),
    ],
)
def test_seven_tier_summarize_grand_finals_exhibits_backward_compatible_key_counts(
    flags: dict[str, bool],
    expected_len: int,
) -> None:
    sb = _make_fourway_sandbox(40)
    exhibits = summarize_grand_finals_exhibits(sb, **flags)
    assert len(exhibits) == expected_len
    if expected_len == 24:
        assert "fourway_decomposition" in exhibits
        assert "synthetic_control" in exhibits
        assert exhibits["fourway_decomposition"] is None
        assert exhibits["synthetic_control"] is None


def test_summarize_grand_finals_exhibits_auto_promotes_to_24_keys_when_fourway_receipt_present() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True)
    sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust")
    exhibits = summarize_grand_finals_exhibits(sb)
    assert len(exhibits) == 24
    fw = exhibits["fourway_decomposition"]
    assert fw is not None and fw["method"] == "fourway-decomposition"
    assert exhibits["synthetic_control"] is None
    _assert_wave44_prose_hygiene(fw["non_causal_interpretation"])


def test_summarize_grand_finals_exhibits_auto_promotes_to_24_keys_when_scm_receipt_present() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.5)
    sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    )
    exhibits = summarize_grand_finals_exhibits(sb)
    assert len(exhibits) == 24
    sc = exhibits["synthetic_control"]
    assert sc is not None and sc["method"] == "synthetic-control"
    assert exhibits["fourway_decomposition"] is None
    _assert_wave44_prose_hygiene(sc["non_causal_interpretation"])


def test_tool_registry_stays_locked_at_21_core_isa_operators() -> None:
    sb = _make_fourway_sandbox(40)
    reg = sb.tool_registry()
    assert len(reg) == 21
    assert "compute_vanderweele_four_way_decomposition" not in reg
    assert "compute_synthetic_control_placebo" not in reg


def test_fourway_scm_snapshot_method_map_and_all_8_maps_disjoint_22_methods() -> None:
    assert FOURWAY_SCM_SNAPSHOT_METHOD_MAP == {
        "compute_vanderweele_four_way_decomposition": "fourway-decomposition",
        "compute_synthetic_control_placebo": "synthetic-control",
    }
    merged = {
        **SPECIALTY_SNAPSHOT_METHOD_MAP,
        **MECHANISM_SNAPSHOT_METHOD_MAP,
        **PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
        **ROBUSTNESS_SNAPSHOT_METHOD_MAP,
        **RAKING_AIPW_SNAPSHOT_METHOD_MAP,
        **FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
        **RDD_EBAL_SNAPSHOT_METHOD_MAP,
        **FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
    }
    assert len(merged) == 21


def test_sandbox_export_registered_results_maps_fourway_and_scm_method_slugs() -> None:
    sb = _make_fourway_sandbox(100, binary_x=True)
    panel = _make_scm_panel_data(t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0] + [0.0] * 6, post_jump=3.0)
    sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust")
    sb.compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
    )
    exported = export_registered_results(sb)
    assert len(exported) == 2
    assert exported[0]["method"] == "fourway-decomposition"
    assert exported[1]["method"] == "synthetic-control"
    for item in exported:
        assert len(item["headers"]) >= 6
        assert len(item["rows"]) >= 4
        _assert_wave44_prose_hygiene(item["nonCausalInterpretation"])


def test_export_registered_results_captures_fourway_and_scm_variables_used() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.2)
    sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    )
    exported = sb.export_registered_results()
    assert len(exported) == 1
    assert exported[0]["method"] == "synthetic-control"
    assert "care_index" in exported[0]["variables"]
    assert "unit_code" in exported[0]["variables"]


def test_export_registered_results_preserves_classification_tag() -> None:
    sb = _make_fourway_sandbox(80, binary_x=True)
    sb.classification = "actual"
    sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust")
    exported = export_registered_results(sb)
    assert exported[0]["classification"] == "user_provided"


def test_run_grand_finals_empirical_suite_executes_fourway_and_direct_scm() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True)
    panel = _make_scm_panel_data(
        t_pre=6, t_post=4, true_weights=[0.5, 0.3, 0.2] + [0.0] * 7, post_jump=3.0
    )
    suite = run_grand_finals_empirical_suite(
        sb,
        fourway_outcome="y_renew",
        fourway_treatment="x_treat",
        fourway_mediator="m_trust",
        fourway_covariates=["cov_age", "cov_subsidy"],
        scm_treated_series=panel["treated_series"],
        scm_donor_matrix=panel["donor_matrix"],
        scm_intervention_index=6,
        scm_treated_unit_name="示范试点县",
    )
    assert len(suite["executed_snapshots"]) == 2
    assert len(suite["exhibits"]) == 24
    assert suite["exhibits"]["fourway_decomposition"]["method"] == "fourway-decomposition"
    assert suite["exhibits"]["synthetic_control"]["method"] == "synthetic-control"
    assert suite["exhibits"]["synthetic_control"]["scm_valid_passed"] is True


def test_run_grand_finals_empirical_suite_executes_long_panel_scm() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.4)
    suite = run_grand_finals_empirical_suite(
        sb,
        scm_outcome="care_index",
        scm_unit_var="unit_code",
        scm_time_var="wave_year",
        scm_treated_unit="u_pilot",
        scm_intervention_time=meta["intervention_year"],
    )
    assert len(suite["executed_snapshots"]) == 1
    assert suite["exhibits"]["synthetic_control"]["donor_count"] == 4


def test_run_grand_finals_empirical_suite_fourway_only_leaves_scm_none() -> None:
    sb = _make_fourway_sandbox(100, binary_x=True)
    suite = run_grand_finals_empirical_suite(
        sb,
        fourway_outcome="y_renew",
        fourway_treatment="x_treat",
        fourway_mediator="m_trust",
    )
    assert len(suite["executed_snapshots"]) == 1
    assert suite["exhibits"]["fourway_decomposition"] is not None
    assert suite["exhibits"]["synthetic_control"] is None


def test_run_grand_finals_empirical_suite_empty_request_preserves_12_key_default() -> None:
    sb = _make_fourway_sandbox(60)
    suite = run_grand_finals_empirical_suite(sb)
    assert suite["executed_snapshots"] == []
    assert len(suite["exhibits"]) == 12


@pytest.mark.parametrize(
    "diag_code",
    [
        "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN",
        "FOURWAY_XM_INTERACTION_SIGNIFICANT",
        "SCM_OUTSIDE_CONVEX_HULL",
        "SCM_POOR_PRE_TREATMENT_FIT",
        "SCM_PLACEBO_RANK_NOT_SIGNIFICANT",
    ],
)
def test_wave44_diagnostic_codes_registered_as_milestone_triggers_with_clean_proposals(
    diag_code: str,
) -> None:
    assert diag_code in MILESTONE_DIAGNOSTIC_PREFIXES
    assert _is_milestone_diagnostic(diag_code) is True
    proposal = _propose_milestone_action([diag_code])
    _assert_wave44_prose_hygiene(proposal)


def test_wave44_clean_diagnostics_do_not_trigger_milestone_pause() -> None:
    assert _is_milestone_diagnostic("FOURWAY_VALID_DECOMPOSITION_PASSED") is False
    assert _is_milestone_diagnostic("SCM_VALID_TRAJECTORY_PASSED") is False


def test_autonomous_research_core_executes_fourway_and_scm_and_records_epistemic_pivots() -> None:
    sb = _make_fourway_sandbox(120, binary_x=True)
    panel = _make_scm_panel_data(
        t_pre=6, t_post=4, true_weights=[0.5, 0.3, 0.2] + [0.0] * 7, post_jump=3.2
    )
    provider = _ScriptedWave44Provider(
        [
            [
                {
                    "name": "compute_vanderweele_four_way_decomposition",
                    "args": {
                        "outcome": "y_renew",
                        "treatment": "x_treat",
                        "mediator": "m_trust",
                        "covariates": ["cov_age"],
                    },
                }
            ],
            [
                {
                    "name": "compute_synthetic_control_placebo",
                    "args": {
                        "treated_series": panel["treated_series"],
                        "donor_matrix": panel["donor_matrix"],
                        "pre_period_count": 6,
                        "treated_unit_name": "示范县域",
                    },
                }
            ],
        ]
    )
    out = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w44-core",
            goal="评估县域智慧助餐触达与信任机制及示范区试点效应",
            geography="浙江省县域",
            dataset_mode="inline_dataset",
            lease_mode="autonomous",
            max_tool_calls=18,
            sandbox=sb,
            dataset_title="县域助餐调研数据",
            provider=provider,
        )
    )
    assert out["status"] == "completed"
    stat_nodes = [n for n in out["epistemicGraph"]["nodes"] if n["kind"] == "stat_snapshot"]
    assert len(stat_nodes) >= 2
    methods_reg = {r["method"] for r in out["registeredResults"]}
    assert "fourway-decomposition" in methods_reg
    assert "synthetic-control" in methods_reg


def test_autonomous_research_milestone_pause_and_deterministic_resume_replay_wave44() -> None:
    # Suppressor DGP triggers FOURWAY_SUPPRESSOR_OPPOSITE_SIGN -> pauses in milestone_gated mode!
    sb_pause = _make_fourway_sandbox(
        140, binary_x=True, beta1=0.95, theta1=-0.85, theta2=0.70, theta3=0.0, noise_scale=0.08
    )
    saved_cp: dict[str, Any] = {}
    pause_provider = _ScriptedWave44Provider(
        [
            [
                {
                    "name": "compute_vanderweele_four_way_decomposition",
                    "args": {"outcome": "y_renew", "treatment": "x_treat", "mediator": "m_trust"},
                }
            ]
        ]
    )

    def _save_cb(state: dict[str, Any], milestone: dict[str, Any], phase: str, iteration: int) -> None:
        saved_cp["state"] = state
        saved_cp["milestone"] = milestone

    paused = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w44-pause",
            goal="核查助餐机制正负遮掩结构",
            geography="江苏县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb_pause,
            dataset_title="遮掩检验数据",
            provider=pause_provider,
            save_checkpoint=_save_cb,
        )
    )
    assert paused["status"] == "awaiting_milestone"
    assert "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN" in paused["pendingMilestone"]["detectedDiagnostics"]

    sb_resume = _make_fourway_sandbox(
        140, binary_x=True, beta1=0.95, theta1=-0.85, theta2=0.70, theta3=0.0, noise_scale=0.08
    )
    resume_provider = _ScriptedWave44Provider([])
    resumed = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w44-pause",
            goal="核查助餐机制正负遮掩结构",
            geography="江苏县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb_resume,
            dataset_title="遮掩检验数据",
            provider=resume_provider,
            resume_state=saved_cp["state"],
            steering_note="请按绝对幅值份额汇报四向分项。",
        )
    )
    assert resumed["status"] == "completed"
    assert any(r["method"] == "fourway-decomposition" for r in resumed["registeredResults"])


def test_autonomous_research_scm_convex_hull_triggers_milestone_pause() -> None:
    sb = _make_fourway_sandbox(60)
    panel = _make_scm_panel_data(t_pre=5, t_post=3, post_jump=1.5, outside_offset=9.0)
    scm_pause_provider = _ScriptedWave44Provider(
        [
            [
                {
                    "name": "compute_synthetic_control_placebo",
                    "args": {
                        "treated_series": panel["treated_series"],
                        "donor_matrix": panel["donor_matrix"],
                        "pre_period_count": 5,
                    },
                }
            ]
        ]
    )
    paused = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w44-scm-pause",
            goal="评估极端基线街道合成控制适用性",
            geography="县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb,
            dataset_title="面板数据",
            provider=scm_pause_provider,
        )
    )
    assert paused["status"] == "awaiting_milestone"
    assert "SCM_OUTSIDE_CONVEX_HULL" in paused["pendingMilestone"]["detectedDiagnostics"]


def test_fourway_receipt_and_specialty_prose_pass_strict_de_tech_and_hygiene_audit() -> None:
    sb = _make_fourway_sandbox(140, binary_x=True, theta3=0.35)
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    _assert_wave44_prose_hygiene(rec["summary"])
    _assert_wave44_prose_hygiene(rec["non_causal_note"])
    _assert_wave44_prose_hygiene(_build_specialty_non_causal_interpretation(rec))
    for hdr in rec["table"]["headers"]:
        _assert_wave44_prose_hygiene(str(hdr))
    for row in rec["table"]["rows"]:
        for cell in row:
            _assert_wave44_prose_hygiene(str(cell))


def test_scm_valid_and_invalid_receipts_pass_strict_de_tech_and_hygiene_audit() -> None:
    p_ok = _make_scm_panel_data(
        t_pre=6, t_post=4, true_weights=[0.5, 0.3, 0.2] + [0.0] * 7, post_jump=3.2
    )
    r_ok = compute_synthetic_control_placebo(
        treated_series=p_ok["treated_series"],
        donor_matrix=p_ok["donor_matrix"],
        pre_period_count=6,
    )
    _assert_wave44_prose_hygiene(r_ok["summary"])
    _assert_wave44_prose_hygiene(r_ok["non_causal_note"])
    _assert_wave44_prose_hygiene(_build_specialty_non_causal_interpretation(r_ok))

    p_bad = _make_scm_panel_data(t_pre=5, t_post=3, post_jump=1.2, outside_offset=8.0)
    r_bad = compute_synthetic_control_placebo(
        treated_series=p_bad["treated_series"],
        donor_matrix=p_bad["donor_matrix"],
        pre_period_count=5,
    )
    _assert_wave44_prose_hygiene(r_bad["summary"])
    _assert_wave44_prose_hygiene(_build_specialty_non_causal_interpretation(r_bad))


def test_fourway_sanitizes_lenticular_brackets_from_question_labels() -> None:
    sb = _make_fourway_sandbox(80, binary_x=True)
    for q in sb.questions:
        if q["variable"] == "x_treat":
            q["text"] = "【核心干预】社区助餐触达"
        elif q["variable"] == "m_trust":
            q["text"] = "「中介信任」适老感知"
        elif q["variable"] == "y_renew":
            q["text"] = "『结果意愿』持续采纳"
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    _assert_wave44_prose_hygiene(rec["summary"])
    _assert_wave44_prose_hygiene(rec["predictor_label"])
    _assert_wave44_prose_hygiene(rec["mediator_label"])
    _assert_wave44_prose_hygiene(rec["outcome_label"])


def test_scm_sanitizes_lenticular_brackets_from_unit_and_period_labels() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3, post_jump=2.5)
    sb = _make_fourway_sandbox(40)
    rec = sb.compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
        treated_unit_name="【试点街道】城北社区",
        outcome_label="「核心指标」助餐覆盖率",
        donor_names=[f"『对照』街道{j + 1}" for j in range(len(panel["donor_matrix"]))],
        time_labels=[f"【第{t + 1}期】" for t in range(8)],
    ).data
    _assert_wave44_prose_hygiene(rec["summary"])
    _assert_wave44_prose_hygiene(rec["treated_unit_name"])
    for d in rec["donor_weight_rows"]:
        _assert_wave44_prose_hygiene(d["donor_label"])
    for pl in rec["period_labels"]:
        _assert_wave44_prose_hygiene(pl)


def test_fourway_extreme_significance_never_formats_zero_p_value() -> None:
    sb = _make_fourway_sandbox(
        200, binary_x=True, beta1=1.5, theta1=1.2, theta2=1.1, theta3=0.8, noise_scale=0.03
    )
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert rec["te_p_formatted"] == "p < 0.0001"
    assert ZERO_P_RE.search(rec["summary"]) is None
    for row in rec["table"]["rows"]:
        assert ZERO_P_RE.search(str(row[4])) is None


def test_zero_respondent_row_or_open_text_exfiltration_in_fourway_and_scm_serialized_outputs() -> None:
    sb_fw = _make_fourway_sandbox(90, binary_x=True)
    r_fw = sb_fw.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    blob_fw = json.dumps(
        {"receipt": r_fw, "exhibits": summarize_grand_finals_exhibits(sb_fw), "reg": export_registered_results(sb_fw)},
        ensure_ascii=False,
    )
    assert "敏感门牌隐私记录" not in blob_fw

    sb_scm, meta = _make_scm_long_sandbox(t_pre=5, t_post=3)
    r_scm = sb_scm.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    ).data
    blob_scm = json.dumps(
        {"receipt": r_scm, "exhibits": summarize_grand_finals_exhibits(sb_scm), "reg": export_registered_results(sb_scm)},
        ensure_ascii=False,
    )
    assert "保密街道访谈原话" not in blob_scm


def test_deterministic_snapshot_hashes_across_identical_wave44_runs() -> None:
    sb1 = _make_fourway_sandbox(100, binary_x=True)
    sb2 = _make_fourway_sandbox(100, binary_x=True)
    r1 = sb1.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    r2 = sb2.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert r1["snapshot_id"] == r2["snapshot_id"]
    assert r1["result_hash"] == r2["result_hash"]


def test_build_deliverable_includes_fourway_and_scm_tests_without_leaking_rows() -> None:
    sb = _make_fourway_sandbox(90, binary_x=True)
    panel = _make_scm_panel_data(t_pre=5, t_post=3, post_jump=2.5)
    sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust")
    sb.compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
    )
    deliv = sb.build_deliverable()
    ops = [t["operator"] for t in deliv["tests"]]
    assert "compute_vanderweele_four_way_decomposition" in ops
    assert "compute_synthetic_control_placebo" in ops
    assert "敏感门牌隐私记录" not in json.dumps(deliv, ensure_ascii=False)


# ============================================================================
# Section D (18 cases): Live Node 9-Decimal Cross-Stack Parity vs Frontend TS
# ============================================================================


@pytest.mark.parametrize(
    "scenario_id,binary_x,se_mode,with_covs,custom_refs,theta1,theta2,theta3,missing_n",
    [
        ("bin_hc1", True, "HC1", False, None, 0.45, 0.55, 0.30, 0),
        ("bin_ols", True, "OLS", False, None, 0.45, 0.55, 0.30, 0),
        ("cont_default_hc1", False, "HC1", False, None, 0.35, 0.60, 0.25, 0),
        ("cont_2covs_hc1", False, "HC1", True, None, 0.40, 0.50, 0.32, 0),
        ("cont_2covs_ols", False, "OLS", True, None, 0.40, 0.50, 0.32, 0),
        ("custom_refs_hc1", False, "HC1", True, (1.8, 3.6, 2.5), 0.38, 0.52, -0.22, 0),
        ("suppressor_opposite", True, "HC1", True, None, -0.90, 0.72, 0.08, 0),
        ("missing_rows_zero_int", False, "HC1", True, None, 0.50, 0.48, 0.0, 14),
    ],
)
def test_live_node_9_decimal_parity_fourway_decomposition(
    scenario_id: str,
    binary_x: bool,
    se_mode: str,
    with_covs: bool,
    custom_refs: tuple[float, float, float] | None,
    theta1: float,
    theta2: float,
    theta3: float,
    missing_n: int,
) -> None:
    sb = _make_fourway_sandbox(
        130,
        binary_x=binary_x,
        theta1=theta1,
        theta2=theta2,
        theta3=theta3,
        missing_count=missing_n,
    )
    cov_names = ["cov_age", "cov_subsidy"] if with_covs else []
    x0_in = custom_refs[0] if custom_refs else None
    x1_in = custom_refs[1] if custom_refs else None
    ms_in = custom_refs[2] if custom_refs else None

    py_res = sb.compute_vanderweele_four_way_decomposition(
        "y_renew",
        "x_treat",
        "m_trust",
        cov_names,
        x0=x0_in,
        x1=x1_in,
        m_star=ms_in,
        se_type=se_mode,
    ).data

    node_payload = {
        "predictor": [r.answers["x_treat"] for r in sb.active_rows],
        "mediator": [r.answers["m_trust"] for r in sb.active_rows],
        "outcome": [r.answers["y_renew"] for r in sb.active_rows],
        "covariates": [[r.answers[c] for r in sb.active_rows] for c in cov_names],
        "seMode": se_mode.lower(),
        "x0": x0_in,
        "x1": x1_in,
        "mStar": ms_in,
    }
    fe_res = _run_node_weaver(
        "const r = weaver.computeVanderWeeleFourWayDecomposition(payload);\n"
        "process.stdout.write(JSON.stringify(r));",
        node_payload,
    )

    assert py_res["n"] == fe_res["nValid"], scenario_id
    for py_k, fe_k in [
        ("x0", "x0"),
        ("x1", "x1"),
        ("delta_x", "deltaX"),
        ("m_star", "mStar"),
        ("beta_0", "beta0"),
        ("beta_1", "beta1"),
        ("se_beta_1", "seBeta1"),
        ("r2_mediator", "r2Mediator"),
        ("theta_0", "theta0"),
        ("theta_1", "theta1"),
        ("theta_2", "theta2"),
        ("theta_3", "theta3"),
        ("se_theta_1", "seTheta1"),
        ("se_theta_2", "seTheta2"),
        ("se_theta_3", "seTheta3"),
        ("r2_outcome", "r2Outcome"),
    ]:
        assert abs(float(py_res[py_k]) - float(fe_res[fe_k])) <= 1e-9, f"{scenario_id}:{py_k}"

    for py_comp_k, fe_comp_k in [
        ("cde_detail", "cde"),
        ("int_ref_detail", "intRef"),
        ("int_med_detail", "intMed"),
        ("pie_detail", "pie"),
        ("pnde_detail", "pnde"),
        ("tnie_detail", "tnie"),
        ("total_interaction_detail", "totalInteraction"),
        ("total_effect_detail", "totalEffect"),
    ]:
        pc = py_res[py_comp_k]
        fc = fe_res[fe_comp_k]
        for metric_k in ("estimate", "seDelta", "tStat", "pValue", "ciLower", "ciUpper"):
            assert abs(float(pc[metric_k]) - float(fc[metric_k])) <= 1e-8, (
                f"{scenario_id}:{py_comp_k}:{metric_k}: py={pc[metric_k]} fe={fc[metric_k]}"
            )

    assert py_res["suppression_detected"] is fe_res["suppressionDetected"]
    assert py_res["proportions_valid"] is fe_res["proportionReportable"]
    if py_res["proportions_valid"]:
        assert abs(float(py_res["pai"]) - float(fe_res["pai"])) <= 1e-9
    else:
        assert py_res["pai"] is None and fe_res["pai"] is None

    for q_idx in range(5):
        p_pt = py_res["conditional_cde_curve"][q_idx]
        f_pt = fe_res["conditionalDirectSlopes"][q_idx]
        assert abs(float(p_pt["mValue"]) - float(f_pt["mValue"])) <= 1e-9
        assert abs(float(p_pt["cdeEstimate"]) - float(f_pt["cdeEstimate"])) <= 1e-9
        assert abs(float(p_pt["seDelta"]) - float(f_pt["seDelta"])) <= 1e-8


@pytest.mark.parametrize(
    "vec",
    [
        [-1.5, 0.4, 2.2, -0.3, 0.8],
        [0.18, 0.32, 0.50, -0.10],
        [12.0, 11.7, 11.5, 2.0, -4.0, 0.0],
    ],
)
def test_live_node_9_decimal_parity_simplex_projection(vec: list[float]) -> None:
    py_w = project_simplex_weights(vec)
    fe_w = _run_node_weaver(
        "process.stdout.write(JSON.stringify(weaver.projectOntoUnitSimplex(payload.v)));",
        {"v": vec},
    )
    assert len(py_w) == len(fe_w)
    for a, b in zip(py_w, fe_w):
        assert abs(float(a) - float(b)) <= 1e-12


@pytest.mark.parametrize("pre_noise", [0.0, 0.25])
def test_live_node_9_decimal_parity_fista_simplex_qp(pre_noise: float) -> None:
    panel = _make_scm_panel_data(
        t_pre=7, t_post=3, true_weights=[0.42, 0.33, 0.25, 0.0, 0.0, 0.0], pre_noise=pre_noise
    )
    tr_pre = panel["treated_series"][:7]
    don_pre = [row[:7] for row in panel["donor_matrix"]]
    py_sol = solve_synthetic_control_simplex_weights(tr_pre, don_pre)
    fe_sol = _run_node_weaver(
        "process.stdout.write(JSON.stringify(weaver.solveSimplexQuadraticProgram(payload.t, payload.d)));",
        {"t": tr_pre, "d": don_pre},
    )
    assert py_sol["converged"] == fe_sol["converged"]
    for pw, fw in zip(py_sol["weights"], fe_sol["weights"]):
        assert abs(float(pw) - float(fw)) <= 1e-9


@pytest.mark.parametrize(
    "case_name,true_w,post_jump,pre_noise,outside_offset",
    [
        ("exact_interior_10donors", [0.45, 0.35, 0.20] + [0.0] * 7, 3.10, 0.0, 0.0),
        ("noisy_6donors", [0.35, 0.25, 0.25, 0.15, 0.0, 0.0], 2.40, 0.14, 0.0),
        ("outside_hull_high", [0.50, 0.30, 0.20, 0.0, 0.0], 1.80, 0.05, 7.50),
        ("null_effect_placebo", [0.40, 0.40, 0.20, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 0.0, 0.16, 0.0),
    ],
)
def test_live_node_9_decimal_parity_synthetic_control_and_placebo(
    case_name: str,
    true_w: list[float],
    post_jump: float,
    pre_noise: float,
    outside_offset: float,
) -> None:
    panel = _make_scm_panel_data(
        t_pre=6,
        t_post=4,
        true_weights=true_w,
        post_jump=post_jump,
        pre_noise=pre_noise,
        outside_offset=outside_offset,
    )
    py_res = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
        alpha=0.10,
    )
    fe_res = _run_node_weaver(
        "const r = weaver.computeSyntheticControlPlacebo(payload);\n"
        "process.stdout.write(JSON.stringify(r));",
        {
            "treatedSeries": panel["treated_series"],
            "donorMatrix": panel["donor_matrix"],
            "prePeriodCount": 6,
            "alpha": 0.10,
        },
    )

    for pw, fw in zip(py_res["weights"], fe_res["donorWeights"]):
        assert abs(float(pw) - float(fw)) <= 1e-8, case_name
    for ps, fs in zip(py_res["synthetic_series"], fe_res["syntheticSeries"]):
        assert abs(float(ps) - float(fs)) <= 1e-8, case_name
    for pg, fg in zip(py_res["gap_series"], fe_res["gapSeries"]):
        assert abs(float(pg) - float(fg)) <= 1e-8, case_name

    for py_k, fe_k in [
        ("att_scm", "attScm"),
        ("rmspe_pre", "rmspePre"),
        ("rmspe_post", "rmspePost"),
        ("rmspe_ratio", "rmspeRatio"),
        ("pre_nrmse", "preNrmse"),
        ("p_placebo", "pPlacebo"),
    ]:
        pv = float(py_res[py_k])
        fv = float(fe_res[fe_k])
        assert abs(pv - fv) <= 1e-8 * max(1.0, abs(fv)), (
            f"{case_name}:{py_k}: py={pv} fe={fv}"
        )
    assert py_res["outside_convex_hull"] is fe_res["outsideConvexHull"]
    assert py_res["pre_fit_poor"] is fe_res["preFitPoor"]
    assert py_res["placebo_rank"] == fe_res["placeboRank"]
    assert py_res["scm_valid_passed"] is fe_res["quasiExperimentValid"]


def test_live_node_9_decimal_parity_long_panel_extraction_and_scm() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.60, respondents_per_cell=2)
    py_res = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    ).data

    str_rows = [
        [str(r.answers["unit_code"]), str(r.answers["wave_year"]), str(r.answers["care_index"])]
        for r in sb.active_rows
    ]
    fe_res = _run_node_weaver(
        "const panel = weaver.extractBalancedPanelFromSurveyRows(payload.rows, 0, 1, 2, "
        "{ treatedUnit: 'u_pilot', interventionTime: payload.interTime });\n"
        "const scm = weaver.computeSyntheticControlPlacebo({ "
        "treatedSeries: panel.treatedSeries, donorMatrix: panel.donorMatrix, "
        "prePeriodCount: panel.prePeriodCount, alpha: 0.10 });\n"
        "process.stdout.write(JSON.stringify(scm));",
        {"rows": str_rows, "interTime": meta["intervention_year"]},
    )
    assert abs(float(py_res["att_scm"]) - float(fe_res["attScm"])) <= 1e-8
    assert abs(float(py_res["rmspe_pre"]) - float(fe_res["rmspePre"])) <= 1e-8
    assert py_res["placebo_rank"] == fe_res["placeboRank"]


# ============================================================================
# Section E (6 cases): Pure-Vector Zero-Overlap SVG Round-Trip (#23 & #24)
# ============================================================================


def _assert_clean_vector_svg(plot_out: dict[str, Any]) -> None:
    svg = plot_out["svg"]
    assert "<svg" in svg and "</svg>" in svg
    assert "<image" not in svg.lower()
    assert plot_out["audit"]["passed"] is True, f"Plot audit issues: {plot_out['audit']}"
    svg_no_style = SVG_STYLE_TAG_RE.sub("", svg)
    assert FORBIDDEN_BRACKETS_RE.search(svg_no_style) is None
    assert BANNED_TECH_RE.search(svg_no_style) is None


def test_svg_plot_23_fourway_waterfall_direct_clean_receipt() -> None:
    sb = _make_fourway_sandbox(140, binary_x=True, theta3=0.34)
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    plot_res = plot_fourway_mediation_interaction_waterfall(rec["chart"]["fourway"])
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_23_fourway_waterfall_direct_suppressor_receipt() -> None:
    sb = _make_fourway_sandbox(
        140, binary_x=True, beta1=0.90, theta1=-0.80, theta2=0.72, theta3=0.05
    )
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    plot_res = plot_fourway_mediation_interaction_waterfall(rec["chart"]["fourway"])
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_23_snapshot_auto_dispatch_roundtrip() -> None:
    sb = _make_fourway_sandbox(140, binary_x=True, theta3=0.30)
    rec = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    script, data_payload = build_snapshot_plot_script(rec, chart_kind="auto")
    assert "plot_fourway_mediation_interaction_waterfall" in script
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_24_scm_trajectory_and_placebo_direct_valid_receipt() -> None:
    panel = _make_scm_panel_data(
        t_pre=6, t_post=4, true_weights=[0.5, 0.3, 0.2] + [0.0] * 7, post_jump=3.0
    )
    rec = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=6,
    )
    plot_res = plot_synthetic_control_trajectory_and_placebo(rec["chart"]["scm"])
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_24_scm_trajectory_and_placebo_direct_outside_hull_receipt() -> None:
    panel = _make_scm_panel_data(t_pre=5, t_post=3, post_jump=1.8, outside_offset=6.5)
    rec = compute_synthetic_control_placebo(
        treated_series=panel["treated_series"],
        donor_matrix=panel["donor_matrix"],
        pre_period_count=5,
    )
    plot_res = plot_synthetic_control_trajectory_and_placebo(rec["chart"]["scm"])
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_24_snapshot_auto_dispatch_roundtrip() -> None:
    sb, meta = _make_scm_long_sandbox(t_pre=5, t_post=3, post_jump=2.6)
    rec = sb.compute_synthetic_control_placebo(
        outcome="care_index",
        unit_var="unit_code",
        time_var="wave_year",
        treated_unit="u_pilot",
        intervention_time=meta["intervention_year"],
    ).data
    script, data_payload = build_snapshot_plot_script(rec, chart_kind="auto")
    assert "plot_synthetic_control_trajectory_and_placebo" in script
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


def test_raw_statistical_sandbox_with_unstripped_open_text_never_exfiltrates_secret() -> None:
    qs = [
        {"id": "x_v", "variable": "x_v", "text": "触达强度", "type": "number"},
        {"id": "m_v", "variable": "m_v", "text": "中介感知", "type": "number"},
        {"id": "y_v", "variable": "y_v", "text": "采纳意愿", "type": "number"},
        {"id": "secret_q", "variable": "secret_q", "text": "机密访谈文本", "type": "text"},
    ]
    raw_rows = [
        {
            "answers": {
                "x_v": float(i % 2),
                "m_v": 1.5 + 0.6 * float(i % 2) + 0.1 * math.sin(i),
                "y_v": 2.0 + 0.8 * float(i % 2) + 0.2 * math.cos(i),
                "secret_q": f"未脱敏受访者姓名电话_{i + 500}",
            },
            "visibility": {"x_v": True, "m_v": True, "y_v": True, "secret_q": True},
        }
        for i in range(60)
    ]
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=raw_rows,
        dataset_ref="raw-privacy-check",
        dataset_sha256="raw-privacy-check",
        classification="actual",
    )
    rec = sb.compute_vanderweele_four_way_decomposition("y_v", "x_v", "m_v").data
    dumped = json.dumps({"rec": rec, "deliv": sb.build_deliverable()}, ensure_ascii=False)
    assert "未脱敏受访者姓名电话" not in dumped


def test_live_node_quick_fourway_from_survey_rows_matches_python_engine() -> None:
    sb = _make_fourway_sandbox(90, binary_x=False, theta1=0.42, theta2=0.55, theta3=0.28)
    headers = ["respondent_id", "x_treat", "m_trust", "y_renew"]
    str_rows = [
        [
            str(r.answers["respondent_id"]),
            str(r.answers["x_treat"]),
            str(r.answers["m_trust"]),
            str(r.answers["y_renew"]),
        ]
        for r in sb.active_rows
    ]
    fe_quick = _run_node_weaver(
        "const q = weaver.computeQuickFourWayFromSurveyRows(payload.rows, payload.headers, "
        "{ predictorCol: 1, mediatorCol: 2, outcomeCol: 3 });\n"
        "process.stdout.write(JSON.stringify(q));",
        {"rows": str_rows, "headers": headers},
    )
    py_res = sb.compute_vanderweele_four_way_decomposition("y_renew", "x_treat", "m_trust").data
    assert fe_quick is not None
    assert fe_quick["nValid"] == py_res["n"]
    assert abs(float(fe_quick["fourWay"]["totalEffect"]["estimate"]) - float(py_res["total_effect"])) <= 1e-8
    _assert_wave44_prose_hygiene(fe_quick["summaryText"])


def test_live_node_booktabs_builders_emit_clean_prose_and_latex() -> None:
    sb = _make_fourway_sandbox(80, binary_x=True)
    panel = _make_scm_panel_data(t_pre=5, t_post=3, true_weights=[0.5, 0.3, 0.2, 0.0], post_jump=2.2)
    fe_tabs = _run_node_weaver(
        "const fw = weaver.buildFourWayMediationBooktabs(payload.fw);\n"
        "const sc = weaver.buildSyntheticControlBooktabs(payload.sc);\n"
        "process.stdout.write(JSON.stringify({ fwInterp: fw.interpretation, fwLatex: fw.latexBooktabs, "
        "scInterp: sc.interpretation, scLatex: sc.latexBooktabs }));",
        {
            "fw": {
                "predictor": [r.answers["x_treat"] for r in sb.active_rows],
                "mediator": [r.answers["m_trust"] for r in sb.active_rows],
                "outcome": [r.answers["y_renew"] for r in sb.active_rows],
            },
            "sc": {
                "treatedSeries": panel["treated_series"],
                "donorMatrix": panel["donor_matrix"],
                "prePeriodCount": 5,
            },
        },
    )
    _assert_wave44_prose_hygiene(fe_tabs["fwInterp"])
    _assert_wave44_prose_hygiene(fe_tabs["scInterp"])
    assert "\\toprule" in fe_tabs["fwLatex"] and "\\bottomrule" in fe_tabs["fwLatex"]
    assert "\\toprule" in fe_tabs["scLatex"] and "\\bottomrule" in fe_tabs["scLatex"]

