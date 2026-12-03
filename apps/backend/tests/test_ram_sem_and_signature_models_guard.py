"""CI-BE-86: Permanent guardrail for Wave 47 RAM-SEM Psychometric SVG, Yearbook Sampling Coherence & Signature Models.

Covers Wave 47 (`#1051` §5 ↔ §3 / §4 / §8 / §10 — 86th backend permanent CI guard):
1. Pure-stdlib architecture & typography hygiene of `multi_agent.ram_sem_and_signature_verifier`:
   - Zero cross-role or third-party imports, pure LF (`crlf == 0`), zero raw hex colors, zero forbidden brackets,
     and high-precision disyllabic Chinese compound anti-truncation detection (`慢病适` / `助餐协` / `无障` / `养老服`).
2. McArdle-McDonald RAM-SEM SVG Audit (`verify_ram_sem_svg`):
   - Enforces latent `<ellipse>`, right-angle manifest `<rect rx="0">`, independent error/disturbance `<circle>`,
     bidirectional exogenous covariance arcs, goodness-of-fit footer (`χ²/df`, `RMSEA`, `CFI`, `TLI`, `SRMR`),
     zero truncated Chinese labels, and the Endogenous `R² >= 0.15` Visual Paradox Gate (requiring >= 1 solid
     significant incoming structural path).
3. Yearbook Sampling-Frame & Target-Population Coherence (`verify_sampling_frame_population_coherence`):
   - Validates Hangzhou elderly meal-service, Wuhan generative-AI health consultation, and Suzhou marathon tourism
     sampling frames while blocking population–venue mismatches (`青年公寓` in elderly frame, `养老院` in campus frame),
     cross-city administrative district contamination, and PPS quota arithmetic errors.
4. Stata 17/18 `.do` & R `lavaan` + `semPlot` Reproducibility Verifiers (`verify_stata_sem_do_script`, `verify_r_lavaan_sem_script`):
   - Enforces balanced delimiters, zero `NaN`/`undefined` template leaks, complete measurement & structural equations,
     `estat gof, stats(all)` in Stata, and `lavaan::sem` + `semPlot::semPaths(..., style = "ram")` in R.
5. Six Domain Signature Econometric & Engineering Model Reconciliation Guards (`verify_domain_signature_model`):
   - Van Westendorp PSM, Public Canteen Subsidy Break-Even, Orthogonal Conjoint WTP, Cragg Two-Part Hurdle Spend,
     Shapley-R² Derived IPA (blocking #1 driver overkill paradox), and QFD House of Quality (`9/3/1/0` inner products),
     plus live cross-stack Node `--experimental-strip-types` verification when peer TypeScript modules are present.
"""

from __future__ import annotations

import ast
import json
from pathlib import Path
import re
import subprocess
from typing import Any

import pytest

from multi_agent import ram_sem_and_signature_verifier as verifier
from multi_agent.ram_sem_and_signature_verifier import (
    ERROR_CONJOINT_WTP_MISMATCH,
    ERROR_EMPTY_SAMPLING_FRAME,
    ERROR_EMPTY_SCRIPT,
    ERROR_ENDOGENOUS_R2_VISUAL_PARADOX,
    ERROR_FORBIDDEN_SVG_SCRIPT_OR_RASTER,
    ERROR_GEOGRAPHIC_CITY_MISMATCH,
    ERROR_HURDLE_EXPENDITURE_MISMATCH,
    ERROR_INVALID_SVG_XML,
    ERROR_MISSING_COVARIANCE_ARC,
    ERROR_MISSING_ERROR_CIRCLES,
    ERROR_MISSING_EXPECTED_VARIABLES,
    ERROR_MISSING_GOF_FOOTER,
    ERROR_MISSING_LATENT_ELLIPSES,
    ERROR_MISSING_LAVAAN_FIT_CALL,
    ERROR_MISSING_LAVAAN_OPERATORS,
    ERROR_MISSING_MANIFEST_RECTS,
    ERROR_MISSING_SEMPLOT_RAM_STYLE,
    ERROR_MISSING_STATA_ESTAT_GOF,
    ERROR_MISSING_STATA_SEM_COMMAND,
    ERROR_NON_POSITIVE_STRATUM_SIZE,
    ERROR_POPULATION_VENUE_MISMATCH,
    ERROR_PSM_ORDERING_VIOLATION,
    ERROR_QFD_MATRIX_MISMATCH,
    ERROR_ROUNDED_FLOWCHART_MANIFEST_RECT,
    ERROR_SAMPLE_SUM_MISMATCH,
    ERROR_SHAPLEY_IPA_PARADOX,
    ERROR_SHARE_SUM_IMBALANCE,
    ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH,
    ERROR_TEMPLATE_INTERPOLATION_LEAK,
    ERROR_TRUNCATED_CHINESE_LABEL,
    ERROR_UNBALANCED_SYNTAX_DELIMITERS,
    R_LAVAAN_AUDIT_SCHEMA,
    RAM_SEM_VERIFIER_SCHEMA,
    SAMPLING_COHERENCE_SCHEMA,
    SIGNATURE_MODEL_AUDIT_SCHEMA,
    STATA_SEM_DO_AUDIT_SCHEMA,
    detect_truncated_chinese_labels,
    verify_conjoint_wtp,
    verify_domain_signature_model,
    verify_qfd_house_of_quality,
    verify_r_lavaan_sem_script,
    verify_ram_sem_svg,
    verify_sampling_frame_population_coherence,
    verify_sem_repro_script,
    verify_shapley_derived_ipa,
    verify_stata_sem_do_script,
    verify_subsidy_break_even,
    verify_two_part_hurdle_spend,
    verify_van_westendorp_psm,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
FRONTEND_ROOT = REPO_ROOT / "apps" / "frontend"
VERIFIER_PY_PATH = REPO_ROOT / "apps" / "backend" / "src" / "multi_agent" / "ram_sem_and_signature_verifier.py"

FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
RAW_HEX_COLOR_RE = re.compile(rf"{chr(35)}[0-9A-Fa-f]{{3,8}}\b")
BANNED_INTERNAL_JARGON_RE = re.compile(
    r"(?:\bReAct\b|\bDAG\b|\bBento\b|\bBYOK\b|\bPrompt\b|Track\s*[12]|算子|沙盒|大模型|提示词)",
    re.IGNORECASE,
)


def _run_node_frontend(js_body: str, payload: dict[str, Any]) -> Any:
    script = (
        "import fs from 'node:fs';\n"
        "const payload = JSON.parse(fs.readFileSync(0, 'utf8'));\n"
        f"{js_body}\n"
    )
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
        cwd=str(FRONTEND_ROOT),
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=45,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node bridge failed ({proc.returncode}): {proc.stderr}")
    return json.loads(proc.stdout)


def _build_ram_sem_svg_fixture(
    *,
    use_ellipses: bool = True,
    manifest_rx: float = 0.0,
    include_manifests: bool = True,
    include_error_circles: bool = True,
    include_covariance_arc: bool = True,
    gof_footer_text: str = "模型拟合优度：χ²/df = 1.86，RMSEA = 0.039，CFI = 0.971，TLI = 0.964，SRMR = 0.033",
    exo1_label: str = "菜品适老营养与慢病适配",
    exo2_label: str = "社区助餐协同与配送准点",
    med_label: str = "服务信任与规则透明感知",
    out_label: str = "长者持续助餐复购意愿",
    outcome_r2: float = 0.534,
    mediator_to_outcome_dashed: bool = False,
    include_solid_direct_path: bool = True,
    use_nested_translate: bool = False,
) -> str:
    parts: list[str] = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 640" width="1080" height="640">',
        "<defs>",
        '<marker id="arrow-solid" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">'
        '<path d="M 0 0 L 10 5 L 0 10 z" fill="rgb(15,23,42)"/></marker>',
        "</defs>",
        '<rect x="0" y="0" width="1080" height="640" fill="rgb(255,255,255)"/>',
    ]

    if include_manifests:
        # 6 manifest indicator boxes with sharp rx=0 corners on left and right flanks
        manifest_coords = [
            ("m1", 92, 110, "X1 少油减盐配餐"),
            ("m2", 92, 162, "X2 慢病膳食标识"),
            ("m3", 92, 360, "X3 送餐准点率"),
            ("m4", 92, 412, "X4 刷卡补贴核销"),
            ("m5", 910, 220, "Y1 每周就餐频次"),
            ("m6", 910, 276, "Y2 邻里推荐意愿"),
        ]
        for mid, mx, my, mlbl in manifest_coords:
            parts.append(
                f'<rect id="ram-manifest-{mid}" x="{mx}" y="{my}" width="116" height="34" '
                f'rx="{manifest_rx}" ry="{manifest_rx}" fill="rgb(248,250,252)" stroke="rgb(30,41,59)" stroke-width="1.4"/>'
            )
            parts.append(
                f'<text x="{mx + 58}" y="{my + 21}" text-anchor="middle" font-family="SimSun" font-size="12">{mlbl}</text>'
            )

    if include_error_circles:
        err_coords = [
            ("e1", 44, 127, "e1"),
            ("e2", 44, 179, "e2"),
            ("e3", 44, 377, "e3"),
            ("e4", 44, 429, "e4"),
            ("u1", 540, 148, "u1"),
            ("u2", 800, 148, "u2"),
        ]
        for cid, cx, cy, clbl in err_coords:
            parts.append(
                f'<circle id="ram-error-{cid}" cx="{cx}" cy="{cy}" r="13" fill="rgb(255,255,255)" stroke="rgb(71,85,105)" stroke-width="1.2"/>'
            )
            parts.append(
                f'<text x="{cx}" y="{cy + 4}" text-anchor="middle" font-family="Times New Roman" font-style="italic" font-size="11">{clbl}</text>'
            )

    latents = [
        ("ram-latent-exo1", 310, 160, exo1_label, "AVE = 0.612｜CR = 0.863", None),
        ("ram-latent-exo2", 310, 396, exo2_label, "AVE = 0.594｜CR = 0.854", None),
        ("ram-latent-med", 560, 278, med_label, "AVE = 0.628｜CR = 0.871", 0.448),
        ("ram-latent-out", 800, 278, out_label, "AVE = 0.651｜CR = 0.882", outcome_r2),
    ]
    for lid, lx, ly, llbl, sub, r2_v in latents:
        if use_ellipses:
            if use_nested_translate:
                parts.append(f'<g transform="translate({lx}, {ly})" data-node-id="{lid}">')
                parts.append(
                    f'<ellipse id="{lid}" cx="0" cy="0" rx="84" ry="44" fill="rgb(255,255,255)" stroke="rgb(15,23,42)" stroke-width="1.8"/>'
                )
                parts.append(
                    f'<text x="0" y="-4" text-anchor="middle" font-family="SimSun" font-size="13"><tspan>{llbl}</tspan></text>'
                )
                parts.append(
                    f'<text x="0" y="18" text-anchor="middle" font-family="Times New Roman" font-size="11">{sub}</text>'
                )
                if r2_v is not None:
                    parts.append(
                        f'<text x="64" y="-48" font-family="Times New Roman" font-size="12">R² = {r2_v:.3f}</text>'
                    )
                parts.append("</g>")
            else:
                parts.append(
                    f'<ellipse id="{lid}" cx="{lx}" cy="{ly}" rx="84" ry="44" fill="rgb(255,255,255)" stroke="rgb(15,23,42)" stroke-width="1.8"/>'
                )
                parts.append(
                    f'<text x="{lx}" y="{ly - 4}" data-node-id="{lid}" text-anchor="middle" font-family="SimSun" font-size="13"><tspan>{llbl}</tspan></text>'
                )
                parts.append(
                    f'<text x="{lx}" y="{ly + 18}" data-node-id="{lid}" text-anchor="middle" font-family="Times New Roman" font-size="11">{sub}</text>'
                )
                if r2_v is not None:
                    parts.append(
                        f'<text x="{lx + 64}" y="{ly - 48}" data-node-id="{lid}" font-family="Times New Roman" font-size="12">R² = {r2_v:.3f}</text>'
                    )
        else:
            parts.append(
                f'<rect x="{lx - 80}" y="{ly - 38}" width="160" height="76" rx="12" ry="12" fill="rgb(248,250,252)" stroke="rgb(15,23,42)"/>'
            )
            parts.append(f'<text x="{lx}" y="{ly}" text-anchor="middle">{llbl}</text>')

    if include_covariance_arc:
        parts.append(
            '<path id="ram-cov-exo1-exo2" d="M 226 168 C 186 230, 186 326, 226 388" '
            'fill="none" stroke="rgb(51,65,85)" stroke-width="1.4" marker-start="url(#arrow-solid)" marker-end="url(#arrow-solid)"/>'
        )
        parts.append('<rect x="172" y="266" width="56" height="20" fill="rgb(255,255,255)" stroke="none"/>')
        parts.append('<text x="200" y="280" text-anchor="middle" font-family="Times New Roman" font-size="11">r = 0.41***</text>')

    # Structural paths: exo1 -> med (solid), exo2 -> med (solid)
    parts.append(
        '<line x1="392" y1="178" x2="480" y2="258" data-source="ram-latent-exo1" data-target="ram-latent-med" '
        'stroke="rgb(15,23,42)" stroke-width="1.8" marker-end="url(#arrow-solid)"/>'
    )
    parts.append(
        '<line x1="392" y1="378" x2="480" y2="298" data-source="ram-latent-exo2" data-target="ram-latent-med" '
        'stroke="rgb(15,23,42)" stroke-width="1.8" marker-end="url(#arrow-solid)"/>'
    )

    # Mediator -> Outcome path (solid or dashed)
    dash_attr = ' stroke-dasharray="6,4"' if mediator_to_outcome_dashed else ""
    med_lbl = "H3: β = 0.064 (n.s.)" if mediator_to_outcome_dashed else "H3: β = 0.318***"
    parts.append(
        f'<line x1="644" y1="278" x2="716" y2="278" data-source="ram-latent-med" data-target="ram-latent-out" '
        f'stroke="rgb(15,23,42)" stroke-width="1.8"{dash_attr} marker-end="url(#arrow-solid)"/>'
    )
    parts.append('<rect x="648" y="254" width="66" height="18" fill="rgb(255,255,255)" stroke="none"/>')
    parts.append(f'<text x="680" y="267" text-anchor="middle" font-family="Times New Roman" font-size="11">{med_lbl}</text>')

    # Direct effect path H6: exo1 -> out
    if include_solid_direct_path:
        parts.append(
            '<path id="ram-direct-h6" data-source="ram-latent-exo1" data-target="ram-latent-out" '
            'd="M 384 132 Q 560 64 736 244" fill="none" stroke="rgb(15,23,42)" stroke-width="1.8" marker-end="url(#arrow-solid)"/>'
        )
        parts.append('<rect x="522" y="92" width="84" height="18" fill="rgb(255,255,255)" stroke="none"/>')
        parts.append('<text x="564" y="105" text-anchor="middle" font-family="Times New Roman" font-size="11">H6: β = 0.362***</text>')

    if gof_footer_text:
        parts.append('<g id="ram-fit-bar">')
        parts.append('<rect x="40" y="584" width="1000" height="36" fill="rgb(248,250,252)" stroke="rgb(203,213,225)"/>')
        parts.append(
            f'<text x="540" y="607" text-anchor="middle" font-family="SimSun" font-size="12">{gof_footer_text}</text>'
        )
        parts.append("</g>")

    parts.append("</svg>")
    return "\n".join(parts)


# ============================================================================
# Section A (8 cases): Purity, Pure-Stdlib Isolation & Disyllabic Truncation Guard
# ============================================================================


def test_verifier_module_purity_lf_no_bom_zero_hex_zero_brackets_and_pure_stdlib() -> None:
    raw = VERIFIER_PY_PATH.read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf"), "UTF-8 BOM is forbidden"
    assert b"\r\n" not in raw, "CRLF line endings are forbidden"

    src = raw.decode("utf-8")
    assert FORBIDDEN_BRACKETS_RE.search(src) is None
    assert RAW_HEX_COLOR_RE.search(src) is None
    assert BANNED_INTERNAL_JARGON_RE.search(src) is None

    tree = ast.parse(src)
    forbidden_roots = {"application", "evix_api", "infrastructure", "features", "fastapi", "starlette", "sqlalchemy"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] not in forbidden_roots
        elif isinstance(node, ast.ImportFrom) and node.module:
            assert node.module.split(".")[0] not in forbidden_roots


def test_complete_chinese_phrases_produce_zero_false_positive_truncation_alerts() -> None:
    valid_labels = [
        "菜品适老营养与慢病适配均值",
        "社区助餐协同与送餐准点得分",
        "老年食堂无障碍通道覆盖率",
        "居家养老服务持续复购意愿",
        "不同时段堂食与外送客流分布",
        "电子健康素养与隐私保护机制",
        "马拉松赛事接驳顺畅与文旅转化",
        "延迟退房与过夜驻留支付意愿",
    ]
    assert detect_truncated_chinese_labels(valid_labels) == []


@pytest.mark.parametrize(
    "bad_label,expected_kind",
    [
        ("菜品适老营养与慢病适", "half_truncated_compound"),
        ("菜品慢病适均值", "half_truncated_compound"),
        ("社区助餐协", "half_truncated_compound"),
        ("通道无障", "half_truncated_compound"),
        ("居家养老服", "half_truncated_compound"),
        ("赛事文旅转得分", "half_truncated_compound"),
        ("不同时段误替为不与段客流", "corrupted_token"),
        ("长者膳食营养与慢病…", "ellipsis_truncation"),
    ],
)
def test_detect_truncated_chinese_labels_catches_chopped_compounds_corrupted_stems_and_ellipses(
    bad_label: str,
    expected_kind: str,
) -> None:
    hits = detect_truncated_chinese_labels([bad_label])
    assert len(hits) >= 1
    assert any(h["kind"] == expected_kind for h in hits)
    assert FORBIDDEN_BRACKETS_RE.search(hits[0]["message"]) is None


# ============================================================================
# Section B (19 cases): McArdle-McDonald RAM-SEM Vector SVG Audit
# ============================================================================


@pytest.mark.parametrize("nested_translate", [False, True])
def test_verify_ram_sem_svg_passes_compliant_psychometric_ram_diagram(nested_translate: bool) -> None:
    svg = _build_ram_sem_svg_fixture(use_nested_translate=nested_translate)
    res = verify_ram_sem_svg(svg)
    assert res["schema"] == RAM_SEM_VERIFIER_SCHEMA
    assert res["passed"] is True, res
    assert res["latentEllipseCount"] == 4
    assert res["manifestRectCount"] == 6
    assert res["roundedFlowchartBoxCount"] == 0
    assert res["errorCircleCount"] == 6
    assert res["covarianceArcCount"] >= 1
    assert res["gofFooterComplete"] is True
    assert res["aveOrCrReported"] is True
    assert res["errorCodes"] == []
    assert FORBIDDEN_BRACKETS_RE.search(res["summaryText"]) is None


def test_verify_ram_sem_svg_rejects_legacy_rounded_flowchart_boxes_missing_ram_primitives() -> None:
    legacy_svg = _build_ram_sem_svg_fixture(
        use_ellipses=False,
        manifest_rx=10.0,
        include_error_circles=False,
        include_covariance_arc=False,
    )
    res = verify_ram_sem_svg(legacy_svg)
    assert res["passed"] is False
    assert ERROR_MISSING_LATENT_ELLIPSES in res["errorCodes"]
    assert ERROR_ROUNDED_FLOWCHART_MANIFEST_RECT in res["errorCodes"]
    assert ERROR_MISSING_MANIFEST_RECTS in res["errorCodes"]
    assert ERROR_MISSING_ERROR_CIRCLES in res["errorCodes"]
    assert ERROR_MISSING_COVARIANCE_ARC in res["errorCodes"]


def test_verify_ram_sem_svg_rejects_missing_exogenous_covariance_arc() -> None:
    svg = _build_ram_sem_svg_fixture(include_covariance_arc=False)
    res = verify_ram_sem_svg(svg)
    assert res["passed"] is False
    assert res["errorCodes"] == [ERROR_MISSING_COVARIANCE_ARC]


@pytest.mark.parametrize(
    "incomplete_gof",
    [
        "",
        "χ²/df = 1.92，CFI = 0.965，TLI = 0.958",  # Missing RMSEA and SRMR
        "RMSEA = 0.042，CFI = 0.965，SRMR = 0.036",  # Missing χ²/df and TLI
    ],
)
def test_verify_ram_sem_svg_rejects_missing_or_incomplete_gof_footer(incomplete_gof: str) -> None:
    svg = _build_ram_sem_svg_fixture(gof_footer_text=incomplete_gof)
    res = verify_ram_sem_svg(svg)
    assert res["passed"] is False
    assert ERROR_MISSING_GOF_FOOTER in res["errorCodes"]


@pytest.mark.parametrize(
    "chopped_construct",
    [
        "菜品适老营养与慢病适",
        "社区居家助餐协",
        "老年餐厅无障",
        "普惠社区养老服",
        "长者持续复购意…",
    ],
)
def test_verify_ram_sem_svg_blocks_half_truncated_chinese_construct_labels(chopped_construct: str) -> None:
    svg = _build_ram_sem_svg_fixture(exo1_label=chopped_construct)
    res = verify_ram_sem_svg(svg)
    assert res["passed"] is False
    assert ERROR_TRUNCATED_CHINESE_LABEL in res["errorCodes"]


def test_verify_ram_sem_svg_blocks_endogenous_high_r2_visual_paradox_and_passes_when_direct_path_restored() -> None:
    # Paradox: Outcome has R² = 0.534 (>= 0.15), mediator->outcome is dashed (n.s.), and direct paths H6/H7 are omitted!
    paradox_svg = _build_ram_sem_svg_fixture(
        outcome_r2=0.534,
        mediator_to_outcome_dashed=True,
        include_solid_direct_path=False,
    )
    bad = verify_ram_sem_svg(paradox_svg)
    assert bad["passed"] is False
    assert ERROR_ENDOGENOUS_R2_VISUAL_PARADOX in bad["errorCodes"]

    # Resolved: Mediator->outcome is dashed (n.s.), BUT direct path H6 (exo1->out, solid β=0.362***) is drawn!
    resolved_svg = _build_ram_sem_svg_fixture(
        outcome_r2=0.534,
        mediator_to_outcome_dashed=True,
        include_solid_direct_path=True,
    )
    good = verify_ram_sem_svg(resolved_svg)
    assert good["passed"] is True, good


def test_verify_ram_sem_svg_does_not_false_positive_when_low_r2_has_nonsignificant_incoming_edge() -> None:
    low_r2_svg = _build_ram_sem_svg_fixture(
        outcome_r2=0.062,
        mediator_to_outcome_dashed=True,
        include_solid_direct_path=False,
    )
    res = verify_ram_sem_svg(low_r2_svg)
    assert res["passed"] is True


@pytest.mark.parametrize(
    "unsafe_svg,expected_code",
    [
        ("", ERROR_INVALID_SVG_XML),
        ("<svg><unclosed>", ERROR_INVALID_SVG_XML),
        ('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>', ERROR_INVALID_SVG_XML),
        ("<div>not an svg root</div>", ERROR_INVALID_SVG_XML),
        ('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', ERROR_FORBIDDEN_SVG_SCRIPT_OR_RASTER),
        ('<svg xmlns="http://www.w3.org/2000/svg"><image href="chart.png" width="100" height="100"/></svg>', ERROR_FORBIDDEN_SVG_SCRIPT_OR_RASTER),
    ],
)
def test_verify_ram_sem_svg_blocks_malformed_xxe_script_and_raster_inputs(
    unsafe_svg: str,
    expected_code: str,
) -> None:
    res = verify_ram_sem_svg(unsafe_svg)
    assert res["passed"] is False
    assert expected_code in res["errorCodes"]


# ============================================================================
# Section C (16 cases): Yearbook Sampling-Frame & Population Coherence Guard
# ============================================================================


def test_hangzhou_elderly_meal_six_district_yearbook_pps_frame_passes_cleanly() -> None:
    strata = [
        {"district": "上城区", "venues": "街道长者食堂、社区助餐服务站、老年活动中心", "elderlyPopWan": 35.8, "sharePct": 20.5, "sampleSize": 123},
        {"district": "拱墅区", "venues": "大运河沿线社区老年食堂、居家养老照料中心", "elderlyPopWan": 31.2, "sharePct": 17.8, "sampleSize": 107},
        {"district": "西湖区", "venues": "翠苑及古荡街道社区食堂、邻里助餐点", "elderlyPopWan": 25.4, "sharePct": 14.5, "sampleSize": 87},
        {"district": "滨江区", "venues": "长河及西兴安置社区老年助餐窗口", "elderlyPopWan": 11.6, "sharePct": 6.6, "sampleSize": 40},
        {"district": "萧山区", "venues": "城厢及北干镇街中心老年食堂、村社助餐点", "elderlyPopWan": 41.5, "sharePct": 23.7, "sampleSize": 142},
        {"district": "余杭区", "venues": "良渚及瓶窑镇街长者助餐中心", "elderlyPopWan": 29.5, "sharePct": 16.9, "sampleSize": 101},
    ]
    res = verify_sampling_frame_population_coherence(
        "杭州市社区老年助餐服务供需错配与可持续运营优化研究",
        strata,
        total_sample_target=600,
    )
    assert res["schema"] == SAMPLING_COHERENCE_SCHEMA
    assert res["passed"] is True, res
    assert res["stratumCount"] == 6
    assert res["totalAllocatedSample"] == 600
    assert 99.5 <= res["totalWeightPct"] <= 100.5


def test_wuhan_generative_ai_health_seven_district_frame_passes_cleanly() -> None:
    strata = [
        {"district": "武昌区", "venues": "三甲医院门诊候诊区、社区卫生服务中心", "residentPop": 108.5, "sharePct": 18.2, "sampleSize": 116},
        {"district": "洪山区", "venues": "街道社区卫生站、商业综合体便民健康角", "residentPop": 135.2, "sharePct": 22.7, "sampleSize": 145},
        {"district": "江岸区", "venues": "百步亭及后湖社区慢病管理驿站、连锁药房", "residentPop": 86.4, "sharePct": 14.5, "sampleSize": 93},
        {"district": "江汉区", "venues": "中心城区综合医院体检中心、街道便民大厅", "residentPop": 68.5, "sharePct": 11.5, "sampleSize": 74},
        {"district": "汉阳区", "venues": "钟家村及四新片区社区卫生服务中心", "residentPop": 76.8, "sharePct": 12.9, "sampleSize": 83},
        {"district": "硚口区", "venues": "同济周边慢病随访家庭与社区药房", "residentPop": 72.1, "sharePct": 12.1, "sampleSize": 77},
        {"district": "青山区", "venues": "工人村及红钢城社区卫生服务中心", "residentPop": 48.2, "sharePct": 8.1, "sampleSize": 52},
    ]
    res = verify_sampling_frame_population_coherence(
        "武汉市常住居民生成式人工智能健康咨询信任校准与采纳边界调查",
        strata,
        total_sample_target=640,
    )
    assert res["passed"] is True, res
    assert res["totalAllocatedSample"] == 640


def test_suzhou_yangtze_delta_marathon_spatial_touchpoint_and_origin_frame_passes_cleanly() -> None:
    strata = [
        {"district": "姑苏区赛事终点与平江路历史街区", "venues": "全马半马完赛领物区、平江路及观前街文旅消费触点", "sharePct": 32.0, "sampleSize": 186},
        {"district": "苏州工业园区金鸡湖赛道环线", "venues": "金鸡湖博览中心领物台、官方合作延迟退房酒店", "sharePct": 28.0, "sampleSize": 162},
        {"district": "虎丘区及吴中区太湖生态景区触点", "venues": "跑者免费预约景区核销口、轨交接驳专线枢纽", "sharePct": 20.0, "sampleSize": 116},
        {"district": "长三角异地客源跑者高铁返程通道（上海/杭州/南京出发地客源）", "venues": "苏州站及苏州北站跑友返程候车厅", "sharePct": 20.0, "sampleSize": 116},
    ]
    res = verify_sampling_frame_population_coherence(
        "苏州及长三角马拉松赛事异地跑者文旅消费转化机制研究",
        strata,
        total_sample_target=580,
    )
    assert res["passed"] is True, res


def test_sampling_frame_accepts_wrapped_yearbook_allocation_envelope_dict() -> None:
    envelope = {
        "packKey": "hangzhou_elder_meals",
        "city": "杭州市",
        "strata": [
            {
                "district": "上城区",
                "sampledPsuSites": ["小营街道梅花碑社区老年食堂", "清波街道定安路助餐服务站"],
                "elderly60PlusPopWan": 31.82,
                "mosSharePct": 54.0,
                "validSampleQuota": 324,
            },
            {
                "district": "拱墅区",
                "sampledPsuSites": ["米市巷街道夹城巷社区老年食堂", "朝晖街道稻香园社区中心助餐点"],
                "elderly60PlusPopWan": 27.15,
                "mosSharePct": 46.0,
                "validSampleQuota": 276,
            },
        ],
    }
    res = verify_sampling_frame_population_coherence(
        "杭州市社区老年助餐服务供需错配研究",
        envelope,
        total_sample_target=600,
    )
    assert res["passed"] is True, res
    assert res["stratumCount"] == 2
    assert res["totalAllocatedSample"] == 600


@pytest.mark.parametrize(
    "topic,bad_venue",
    [
        ("杭州市社区老年助餐服务可持续运营调查", "青年公寓与创客单身社区"),
        ("杭州市社区老年助餐服务可持续运营调查", "下沙高校园区大学生宿舍"),
        ("杭州市老年人社区食堂满意度调查", "科创园青年白领人才公寓"),
        ("城市高龄长者助餐补贴核销体验研究", "18-24岁群体聚集潮玩街区"),
        ("高校大学生校园外卖与食堂减盐营养餐调查", "街道敬老院与老年养护院"),
        ("武汉市成年居民慢病医疗健康咨询信任调查", "高校社团招新摊位与大学期末自习室"),
        ("苏州马拉松跑者过夜驻留与文旅消费转化研究", "重度失能护理院"),
    ],
)
def test_sampling_frame_blocks_target_population_and_venue_mismatches(
    topic: str,
    bad_venue: str,
) -> None:
    strata = [
        {"stratum": "第一抽样层", "venues": "正常街道社区中心", "sharePct": 50.0, "sampleSize": 200},
        {"stratum": "第二抽样层", "venues": bad_venue, "sharePct": 50.0, "sampleSize": 200},
    ]
    res = verify_sampling_frame_population_coherence(topic, strata, total_sample_target=400)
    assert res["passed"] is False
    assert ERROR_POPULATION_VENUE_MISMATCH in res["errorCodes"]


@pytest.mark.parametrize(
    "topic,contaminated_district",
    [
        ("杭州市社区老年助餐服务调查", "武昌区街道助餐点"),
        ("武汉市居民数字健康咨询调查", "姑苏区社区卫生中心"),
        ("苏州市赛事文旅消费转化调查", "海淀区体育场馆周边"),
    ],
)
def test_sampling_frame_blocks_cross_city_administrative_district_contamination(
    topic: str,
    contaminated_district: str,
) -> None:
    strata = [
        {"district": contaminated_district, "venues": "社区服务中心", "sharePct": 50.0, "sampleSize": 150},
        {"district": "核心城区样本层", "venues": "街道便民中心", "sharePct": 50.0, "sampleSize": 150},
    ]
    res = verify_sampling_frame_population_coherence(topic, strata, total_sample_target=300)
    assert res["passed"] is False
    assert ERROR_GEOGRAPHIC_CITY_MISMATCH in res["errorCodes"]


@pytest.mark.parametrize(
    "strata_input,target_n,expected_code",
    [
        ([], None, ERROR_EMPTY_SAMPLING_FRAME),
        ([{"district": "上城区", "sampleSize": 200}], 200, ERROR_EMPTY_SAMPLING_FRAME),
        (
            [
                {"district": "上城区", "population": 35.0, "sharePct": 50.0, "sampleSize": 0},
                {"district": "拱墅区", "population": 35.0, "sharePct": 50.0, "sampleSize": 200},
            ],
            200,
            ERROR_NON_POSITIVE_STRATUM_SIZE,
        ),
        (
            [
                {"district": "上城区", "sharePct": 40.0, "sampleSize": 150},
                {"district": "拱墅区", "sharePct": 42.0, "sampleSize": 150},
            ],
            300,
            ERROR_SHARE_SUM_IMBALANCE,
        ),
        (
            [
                {"district": "上城区", "sharePct": 50.0, "sampleSize": 150},
                {"district": "拱墅区", "sharePct": 50.0, "sampleSize": 160},
            ],
            300,
            ERROR_SAMPLE_SUM_MISMATCH,
        ),
    ],
)
def test_sampling_frame_catches_empty_nonpositive_share_imbalance_and_sample_sum_mismatch(
    strata_input: list[dict[str, Any]],
    target_n: int | None,
    expected_code: str,
) -> None:
    res = verify_sampling_frame_population_coherence("杭州市社区民生调查", strata_input, total_sample_target=target_n)
    assert res["passed"] is False
    assert expected_code in res["errorCodes"]


# ============================================================================
# Section D (15 cases): Stata 17/18 `.do` & R `lavaan` + `semPlot` Script Guards
# ============================================================================

VALID_STATA_DO = """* Stata 18 Structural Equation Model Reproducibility Script
version 18.0
clear all
/* Fit measurement + structural equations with robust standard errors */
sem (Nutrition -> q11 q12 q13 q14) ///
    (Coord -> q15 q16 q17) ///
    (Trust -> q21 q22 q23) ///
    (Repurchase -> q26 q27 q28) ///
    (Nutrition Coord -> Trust) ///
    (Nutrition Coord Trust -> Repurchase), ///
    cov(Nutrition*Coord) method(mlmv) standardized vce(robust)

estat gof, stats(all)
estat eqgof
estat teffects, standardized
"""

VALID_R_LAVAAN = """# R lavaan + semPlot RAM Path Diagram Reproducibility Script
library(lavaan)
library(semPlot)

sem_model <- '
  # Measurement model
  Nutrition =~ q11 + q12 + q13 + q14
  Coord =~ q15 + q16 + q17
  Trust =~ q21 + q22 + q23
  Repurchase =~ q26 + q27 + q28

  # Structural regressions (mediation + direct effects H6/H7)
  Trust ~ a1*Nutrition + a2*Coord
  Repurchase ~ b1*Trust + c1*Nutrition + c2*Coord

  # Exogenous covariance & indirect effects
  Nutrition ~~ Coord
  ind_nut := a1 * b1
'

fit <- lavaan::sem(sem_model, data = survey_df, estimator = "MLR", std.lv = TRUE)
print(fitMeasures(fit, c("chisq", "df", "rmsea", "cfi", "tli", "srmr")))
semPlot::semPaths(fit, what = "std", style = "ram", layout = "tree2", residuals = TRUE)
"""


def test_verify_stata_sem_do_script_passes_valid_stata18_script_and_auto_dispatch() -> None:
    res = verify_stata_sem_do_script(
        VALID_STATA_DO,
        expected_latents=("Nutrition", "Coord", "Trust", "Repurchase"),
        expected_indicators=("q11", "q21", "q28"),
    )
    assert res["schema"] == STATA_SEM_DO_AUDIT_SCHEMA
    assert res["passed"] is True, res
    assert res["directedPathSpecCount"] >= 6
    assert res["hasEstatGofAll"] is True

    auto_res = verify_sem_repro_script(VALID_STATA_DO, language="auto")
    assert auto_res["schema"] == STATA_SEM_DO_AUDIT_SCHEMA and auto_res["passed"] is True


@pytest.mark.parametrize(
    "bad_stata,expected_code",
    [
        ("", ERROR_EMPTY_SCRIPT),
        ("sem (A -> x1 x2) (B -> y1 y2\nestat gof, stats(all)", ERROR_UNBALANCED_SYNTAX_DELIMITERS),
        ('display "unclosed quote\nsem (A -> x1) (A -> B)\nestat gof, stats(all)', ERROR_UNBALANCED_SYNTAX_DELIMITERS),
        ("regress y x1 x2\nestat gof, stats(all)", ERROR_MISSING_STATA_SEM_COMMAND),
        ("sem (A -> x1 x2) (B -> y1 y2) (A -> B), standardized\nestat eqgof", ERROR_MISSING_STATA_ESTAT_GOF),
        ("sem (A -> undefined) (B -> NaN)\nestat gof, stats(all)", ERROR_TEMPLATE_INTERPOLATION_LEAK),
    ],
)
def test_verify_stata_sem_do_script_rejects_syntax_and_specification_defects(
    bad_stata: str,
    expected_code: str,
) -> None:
    res = verify_stata_sem_do_script(bad_stata)
    assert res["passed"] is False
    assert expected_code in res["errorCodes"]


def test_verify_stata_sem_do_script_flags_missing_expected_latent_or_indicator() -> None:
    res = verify_stata_sem_do_script(VALID_STATA_DO, expected_latents=("MissingLatentConstruct",))
    assert res["passed"] is False
    assert ERROR_MISSING_EXPECTED_VARIABLES in res["errorCodes"]


def test_verify_r_lavaan_sem_script_passes_valid_lavaan_and_semplot_ram_script() -> None:
    res = verify_r_lavaan_sem_script(
        VALID_R_LAVAAN,
        expected_latents=("Nutrition", "Coord", "Trust", "Repurchase"),
        expected_indicators=("q11", "q26"),
    )
    assert res["schema"] == R_LAVAAN_AUDIT_SCHEMA
    assert res["passed"] is True, res
    assert res["measurementCount"] == 4
    assert res["structuralRegressionCount"] == 2
    assert res["covarianceCount"] >= 1
    assert res["hasSemPlotRam"] is True

    auto_res = verify_sem_repro_script(VALID_R_LAVAAN, language="auto")
    assert auto_res["schema"] == R_LAVAAN_AUDIT_SCHEMA and auto_res["passed"] is True


@pytest.mark.parametrize(
    "bad_r,expected_code",
    [
        ("", ERROR_EMPTY_SCRIPT),
        ('library(lavaan)\nm <- "F1 =~ x1 + x2\nfit <- sem(m, data=d)', ERROR_UNBALANCED_SYNTAX_DELIMITERS),
        (
            'library(lavaan)\nlibrary(semPlot)\nm <- "F1 =~ x1 + x2\nF2 =~ y1 + y2"\n'
            'fit <- sem(m, data=d)\nfitMeasures(fit)\nsemPaths(fit, style="ram")',
            ERROR_MISSING_LAVAAN_OPERATORS,
        ),
        (
            'library(lavaan)\nm <- "F1 =~ x1 + x2\nF2 =~ y1 + y2\nF2 ~ F1"\n'
            'semPaths(fit, style="ram")',
            ERROR_MISSING_LAVAAN_FIT_CALL,
        ),
        (
            'library(lavaan)\nlibrary(semPlot)\nm <- "F1 =~ x1 + x2\nF2 =~ y1 + y2\nF2 ~ F1"\n'
            'fit <- sem(m, data=d)\nfitMeasures(fit)\nsemPaths(fit, style="lisrel")',
            ERROR_MISSING_SEMPLOT_RAM_STYLE,
        ),
        (
            'library(lavaan)\nm <- "F1 =~ undefined + NaN\nF2 =~ y1 + y2\nF2 ~ F1"\n'
            'fit <- sem(m, data=d)\nfitMeasures(fit)\nsemPaths(fit, style="ram")',
            ERROR_TEMPLATE_INTERPOLATION_LEAK,
        ),
    ],
)
def test_verify_r_lavaan_sem_script_rejects_defective_operators_fit_or_non_ram_style(
    bad_r: str,
    expected_code: str,
) -> None:
    res = verify_r_lavaan_sem_script(bad_r)
    assert res["passed"] is False
    assert expected_code in res["errorCodes"]


def test_verify_r_lavaan_sem_script_flags_missing_expected_indicator() -> None:
    res = verify_r_lavaan_sem_script(VALID_R_LAVAAN, expected_indicators=("q99_nonexistent",))
    assert res["passed"] is False
    assert ERROR_MISSING_EXPECTED_VARIABLES in res["errorCodes"]


# ============================================================================
# Section E (16 cases): Six Domain Signature Econometric & Engineering Model Guards
# ============================================================================


def test_van_westendorp_psm_verifier_accepts_monotonic_envelope_and_blocks_inverted_thresholds() -> None:
    ok = verify_domain_signature_model(
        "van_westendorp_psm",
        {"pmc": 8.2, "opp": 10.6, "ipp": 11.4, "pme": 14.5},
    )
    assert ok["schema"] == SIGNATURE_MODEL_AUDIT_SCHEMA and ok["passed"] is True

    bad_order = verify_van_westendorp_psm({"pmc": 12.5, "opp": 10.0, "ipp": 11.0, "pme": 14.0})
    assert bad_order["passed"] is False
    assert ERROR_PSM_ORDERING_VIOLATION in bad_order["errorCodes"]

    bad_svg = verify_van_westendorp_psm(
        {
            "pmc": 8.0,
            "opp": 10.0,
            "ipp": 11.0,
            "pme": 14.0,
            "svg": "<svg><text>菜品慢病适</text></svg>",
        }
    )
    assert bad_svg["passed"] is False
    assert ERROR_TRUNCATED_CHINESE_LABEL in bad_svg["errorCodes"]


def test_subsidy_break_even_verifier_checks_canteen_cost_accounting_and_bep_formula() -> None:
    # Hangzhou community canteen: FC = 660/day, VC = 8.6/meal, elder pays 10.0 + fiscal subsidy 3.0 -> margin 4.4 -> BEP = 150 meals
    ok = verify_domain_signature_model(
        "subsidy_break_even",
        {
            "fixedDailyCost": 660.0,
            "unitVariableCost": 8.6,
            "mealPrice": 10.0,
            "subsidyPerMeal": 3.0,
            "bepMeals": 150,
        },
    )
    assert ok["passed"] is True and ok["expectedBreakEvenMeals"] == 150.0

    # Negative contribution margin (10.0 + 1.0 - 12.5 = -1.5) -> impossible to break even
    loss = verify_subsidy_break_even(
        {"fixedDailyCost": 660.0, "unitVariableCost": 12.5, "mealPrice": 10.0, "subsidyPerMeal": 1.0, "bepMeals": 200}
    )
    assert loss["passed"] is False
    assert ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH in loss["errorCodes"]

    # Misreported BEP volume (claims 90 instead of 150)
    wrong_bep = verify_subsidy_break_even(
        {"fixedDailyCost": 660.0, "unitVariableCost": 8.6, "mealPrice": 10.0, "subsidyPerMeal": 3.0, "bepMeals": 90}
    )
    assert wrong_bep["passed"] is False
    assert ERROR_SUBSIDY_BEP_ACCOUNTING_MISMATCH in wrong_bep["errorCodes"]


@pytest.mark.parametrize(
    "payload,expect_pass",
    [
        (
            {
                "betaPrice": -0.15,
                "relativeImportancePct": {"三甲医师复核": 42.5, "隐私脱敏本地化": 33.5, "单次咨询定价": 24.0},
                "wtpEstimates": [
                    {"label": "三甲主治医师二次复核", "partWorth": 0.90, "wtp": 6.0, "ciLow": 4.5, "ciHigh": 7.5},
                    {"label": "本地端侧脱敏存储", "partWorth": 0.60, "wtp": 4.0, "ciLow": 2.8, "ciHigh": 5.2},
                ],
            },
            True,
        ),
        (
            {
                "betaPrice": 0.08,  # Positive price slope violates downward-sloping demand
                "relativeImportancePct": {"A": 50.0, "B": 50.0},
            },
            False,
        ),
        (
            {
                "betaPrice": -0.15,
                "relativeImportancePct": {"A": 40.0, "B": 35.0},  # Sums to 75% != 100%
            },
            False,
        ),
        (
            {
                "betaPrice": -0.15,
                "relativeImportancePct": {"A": 60.0, "价格": 40.0},
                "wtpEstimates": [
                    {"label": "错误边际支付意愿", "partWorth": 0.90, "wtp": 18.0, "ciLow": 15.0, "ciHigh": 21.0},
                ],
            },
            False,
        ),
    ],
)
def test_conjoint_wtp_verifier_enforces_negative_price_slope_100pct_importance_and_wtp_ratio(
    payload: dict[str, Any],
    expect_pass: bool,
) -> None:
    res = verify_conjoint_wtp(payload)
    assert res["passed"] is expect_pass
    if not expect_pass:
        assert ERROR_CONJOINT_WTP_MISMATCH in res["errorCodes"]


def test_two_part_hurdle_spend_verifier_checks_probability_category_closure_and_multiplier() -> None:
    ok = verify_domain_signature_model(
        "two_part_hurdle_spend",
        {
            "overnightStayProb": 0.64,
            "conditionalOvernightSpend": 1520.0,
            "expectedPerCapitaSpend": 1120.0,
            "economicMultiplier": 1.78,
            "categoryBreakdown": {"餐饮美食": 260.0, "酒店住宿": 420.0, "城际与市内交通": 180.0, "景区游览": 140.0, "非遗文创购物": 120.0},
        },
    )
    assert ok["passed"] is True

    bad_prob = verify_two_part_hurdle_spend({"overnightStayProb": 1.15, "conditionalOvernightSpend": 1200.0})
    assert bad_prob["passed"] is False and ERROR_HURDLE_EXPENDITURE_MISMATCH in bad_prob["errorCodes"]

    bad_sum = verify_two_part_hurdle_spend(
        {
            "overnightStayProb": 0.55,
            "conditionalOvernightSpend": 1300.0,
            "expectedPerCapitaSpend": 1120.0,
            "categoryBreakdown": {"食": 100.0, "住": 100.0, "行": 50.0, "游": 50.0, "购": 50.0},
        }
    )
    assert bad_sum["passed"] is False and ERROR_HURDLE_EXPENDITURE_MISMATCH in bad_sum["errorCodes"]


def test_shapley_derived_ipa_verifier_enforces_r2_additivity_and_blocks_top_driver_overkill_paradox() -> None:
    ok = verify_domain_signature_model(
        "shapley_derived_ipa",
        {
            "totalR2": 0.520,
            "items": [
                {"label": "菜品适老营养与慢病适配", "shapleyR2": 0.215, "performanceMean": 3.42, "quadrant": "重点改进"},
                {"label": "社区助餐协同与配送准点", "shapleyR2": 0.165, "performanceMean": 4.18, "quadrant": "优势保持"},
                {"label": "计价规则与补贴核销透明", "shapleyR2": 0.085, "performanceMean": 3.95, "quadrant": "次要优势"},
                {"label": "堂食环境社交氛围", "shapleyR2": 0.055, "performanceMean": 3.30, "quadrant": "低优先维持"},
            ],
        },
    )
    assert ok["passed"] is True

    # Paradox: #1 Shapley driver (0.215) placed into "过度投入" (possible_overkill) -> MUST BE BLOCKED!
    paradox = verify_shapley_derived_ipa(
        {
            "totalR2": 0.520,
            "items": [
                {"label": "菜品适老营养与慢病适配", "shapleyR2": 0.215, "performanceMean": 4.25, "quadrant": "过度投入"},
                {"label": "社区助餐协同与配送准点", "shapleyR2": 0.305 - 0.140, "performanceMean": 3.50, "quadrant": "重点改进"},
                {"label": "堂食社交氛围", "shapleyR2": 0.140, "performanceMean": 3.30, "quadrant": "低优先"},
            ],
        }
    )
    assert paradox["passed"] is False
    assert ERROR_SHAPLEY_IPA_PARADOX in paradox["errorCodes"]

    # Non-additive Shapley sum (0.10 + 0.10 = 0.20 != totalR2 0.52)
    non_add = verify_shapley_derived_ipa(
        {
            "totalR2": 0.520,
            "items": [
                {"label": "维度一", "shapleyR2": 0.10, "performanceMean": 4.1, "quadrant": "优势保持"},
                {"label": "维度二", "shapleyR2": 0.10, "performanceMean": 3.2, "quadrant": "重点改进"},
            ],
        }
    )
    assert non_add["passed"] is False and ERROR_SHAPLEY_IPA_PARADOX in non_add["errorCodes"]


def test_qfd_house_of_quality_verifier_enforces_9_3_1_scale_and_weighted_inner_products() -> None:
    # Whats weights: [0.5, 0.3, 0.2]; Matrix: [[9, 3], [3, 9], [1, 3]]
    # How 1 abs = 0.5*9 + 0.3*3 + 0.2*1 = 4.5 + 0.9 + 0.2 = 5.6 (56.0%)
    # How 2 abs = 0.5*3 + 0.3*9 + 0.2*3 = 1.5 + 2.7 + 0.6 = 4.8 (48/10.4 -> 46.15%, How 1 = 53.85%)
    ok = verify_domain_signature_model(
        "qfd_house_of_quality",
        {
            "whats": [
                {"label": "低盐软烂慢病营养配餐", "weight": 0.50},
                {"label": "恶劣天气保温准点送餐", "weight": 0.30},
                {"label": "社保卡一键无感核销", "weight": 0.20},
            ],
            "hows": [
                {"label": "中心厨房营养师定量分装SOP", "absoluteImportance": 5.60, "relativeWeightPct": 53.85},
                {"label": "社区网格骑手恒温箱接力调度", "absoluteImportance": 4.80, "relativeWeightPct": 46.15},
            ],
            "matrix": [
                [9, 3],
                [3, 9],
                [1, 3],
            ],
        },
    )
    assert ok["passed"] is True

    # Invalid scale cell value `5` (not in {0, 1, 3, 9})
    bad_scale = verify_qfd_house_of_quality(
        {
            "whats": [{"label": "需求A", "weight": 0.6}, {"label": "需求B", "weight": 0.4}],
            "hows": [{"label": "工程X"}, {"label": "工程Y"}],
            "matrix": [[5, 3], [1, 9]],
        }
    )
    assert bad_scale["passed"] is False
    assert ERROR_QFD_MATRIX_MISMATCH in bad_scale["errorCodes"]


def test_unsupported_signature_model_kind_raises_clean_value_error() -> None:
    with pytest.raises(ValueError, match="Unsupported signature model kind"):
        verify_domain_signature_model("unknown_model_xyz", {})
    assert hasattr(verifier, "verify_ram_sem_svg")


# ============================================================================
# Section F (2 cases): Live Cross-Stack TypeScript Peer Module Verification
# ============================================================================


def test_cross_stack_live_node_ram_sem_figure_ts_when_present() -> None:
    ts_path = FRONTEND_ROOT / "lib" / "ram-sem-figure.ts"
    if not ts_path.is_file():
        res = verify_ram_sem_svg(_build_ram_sem_svg_fixture())
        assert res["passed"] is True
        return

    node_out = _run_node_frontend(
        """
        const mod = await import('./lib/ram-sem-figure.ts');
        const spec = {
          id: 'sem-elderly-meal',
          title: '社区老年助餐持续复购结构方程模型',
          exogenous: [
            { id: 'exo_nut', stage: '外生前因', label: '菜品适老营养与慢病适配', sublabel: 'AVE = 0.618｜CR = 0.866', betaToMediator: 0.384, pToMediator: 0.0002, pathCode: 'H1' },
            { id: 'exo_coord', stage: '外生前因', label: '社区助餐协同与配送准点', sublabel: 'AVE = 0.592｜CR = 0.852', betaToMediator: 0.296, pToMediator: 0.0015, pathCode: 'H2' },
          ],
          mediator: { id: 'med_trust', stage: '中介机制', label: '服务信任与规则透明感知', r2: 0.462, ave: 0.631 },
          outcomes: [
            { id: 'out_repurchase', stage: '行为结果', label: '长者持续助餐复购意愿', r2: 0.538, betaFromMediator: 0.342, pFromMediator: 0.0001, pathCode: 'H3' },
          ],
        };
        const specNonsigMed = {
          ...spec,
          outcomes: [
            { id: 'out_repurchase', stage: '行为结果', label: '长者持续助餐复购意愿', r2: 0.538, betaFromMediator: 0.045, pFromMediator: 0.42, pathCode: 'H3' },
          ],
        };
        const svg = mod.renderRamSemSvg(spec);
        const svgDirectRestored = mod.renderRamSemSvg(specNonsigMed);
        const stataDo = mod.buildStataSemDoScript(spec);
        const rLavaan = mod.buildRLavaanSemScript(spec);
        process.stdout.write(JSON.stringify({ svg, svgDirectRestored, stataDo, rLavaan }));
        """,
        {},
    )
    svg_audit = verify_ram_sem_svg(node_out["svg"])
    assert svg_audit["passed"] is True, svg_audit
    restored_audit = verify_ram_sem_svg(node_out["svgDirectRestored"])
    assert restored_audit["passed"] is True, restored_audit
    stata_audit = verify_stata_sem_do_script(node_out["stataDo"])
    assert stata_audit["passed"] is True, stata_audit
    r_audit = verify_r_lavaan_sem_script(node_out["rLavaan"])
    assert r_audit["passed"] is True, r_audit


def test_cross_stack_live_node_domain_signature_models_ts_when_present() -> None:
    ts_path = FRONTEND_ROOT / "lib" / "domain-signature-models.ts"
    if not ts_path.is_file():
        assert verify_van_westendorp_psm({"pmc": 8.5, "opp": 10.5, "ipp": 11.2, "pme": 14.0})["passed"] is True
        return

    node_out = _run_node_frontend(
        """
        const mod = await import('./lib/domain-signature-models.ts');
        const psm = mod.analyzeVanWestendorpPsm({
          tooCheap: [6, 7, 7, 8, 8, 9, 7, 8, 6, 7, 8, 9],
          cheap: [9, 10, 10, 11, 10, 12, 9, 10, 11, 10, 11, 12],
          expensive: [12, 13, 14, 13, 15, 14, 12, 13, 14, 15, 13, 14],
          tooExpensive: [15, 16, 18, 17, 19, 18, 16, 17, 18, 20, 17, 18],
        });
        const bep = mod.analyzeSubsidyBreakEven({
          fixedDailyCost: 660,
          variableIngredientCost: 7.4,
          packagingDeliveryUnitCost: 1.2,
          elderOutOfPocketPrice: 10.0,
          baseSubsidyPerMeal: 3.0,
          currentDailyVolume: 180,
        });
        const attrs = [
          { name: 'review', label: '三甲医师复核', levels: ['无人工复核', '主治医师抽检', '主治医师双签'] },
          { name: 'privacy', label: '隐私存储方式', levels: ['云端常规留存', '端侧脱敏加密'] },
        ];
        const cards = mod.generateOrthogonalConjointCards(attrs, { priceLevels: [0, 9.9, 19.9], maxCards: 9 });
        const ratingProfiles = cards.flatMap((c, idx) =>
          [0, 1, 2, 3].map(rep => {
            const pNum = Number(c.price ?? 9.9);
            const revBonus = c.attributes.review === '主治医师双签' ? 2.4 : c.attributes.review === '主治医师抽检' ? 1.3 : 0;
            const privBonus = c.attributes.privacy === '端侧脱敏加密' ? 1.1 : 0;
            return {
              attributes: c.attributes,
              price: pNum,
              rating: Math.max(1, Math.min(10, 5.5 + revBonus + privBonus - 0.16 * pNum + ((idx + rep) % 3 - 1) * 0.15)),
            };
          }),
        );
        const conjoint = mod.analyzeConjointWtp({ attributes: attrs, ratingProfiles, priceUnit: '元/次' });

        const hurdleObs = Array.from({ length: 40 }, (_, i) => {
          const stayer = i % 3 !== 0;
          const dist = stayer ? 2.2 + (i % 4) * 0.5 : 0.6 + (i % 2) * 0.3;
          const food = stayer ? 260 + (i % 5) * 20 : 95;
          const hotel = stayer ? 480 + (i % 4) * 40 : 0;
          const transit = stayer ? 210 : 75;
          const tour = stayer ? 155 : 30;
          const shop = stayer ? 135 : 25;
          return {
            participated: stayer ? 1 : 0,
            features: [dist, i % 2],
            breakdown: { food, lodging: hotel, transport: transit, sightseeing: tour, shopping: shop },
          };
        });
        const hurdle = mod.analyzeTwoPartHurdleSpend({
          observations: hurdleObs,
          featureLabels: ['城际车程距离', '全马组别'],
          ioMultiplier: 1.82,
        });

        const n = 36;
        const x1 = Array.from({ length: n }, (_, i) => 2.5 + ((i * 7) % 25) / 10);
        const x2 = Array.from({ length: n }, (_, i) => 2.8 + ((i * 11) % 20) / 10);
        const x3 = Array.from({ length: n }, (_, i) => 3.0 + ((i * 5) % 18) / 10);
        const y = x1.map((v, i) => 0.8 + 0.58 * v + 0.34 * x2[i] + 0.12 * x3[i] + ((i % 5) - 2) * 0.08);
        const ipa = mod.analyzeShapleyDerivedIpa({
          behavioralOutcome: y,
          outcomeLabel: '持续助餐复购倾向',
          predictors: [
            { id: 'p1', label: '菜品适老营养与慢病适配', values: x1 },
            { id: 'p2', label: '社区助餐协同与配送准点', values: x2 },
            { id: 'p3', label: '计价规则与补贴核销透明', values: x3 },
          ],
        });

        const qfd = mod.buildQfdHouseOfQuality({
          whats: [
            { id: 'w1', label: '低盐软烂慢病配餐', weight: 42, currentScore: 3.2, targetScore: 4.5 },
            { id: 'w2', label: '保温准点送餐上门', weight: 35, currentScore: 3.5, targetScore: 4.4 },
            { id: 'w3', label: '刷卡无感补贴核销', weight: 23, currentScore: 3.8, targetScore: 4.3 },
          ],
          hows: [
            { id: 'h1', label: '中心厨房营养定量分装', targetSpec: '钠含量 <= 1.8g/餐' },
            { id: 'h2', label: '网格骑手恒温箱接力', targetSpec: '中心温度 >= 62℃' },
          ],
          relationships: [[9, 1], [3, 9], [1, 3]],
        });

        process.stdout.write(JSON.stringify({ psm, bep, conjoint, hurdle, ipa, qfd }));
        """,
        {},
    )
    for kind, key in (
        ("van_westendorp_psm", "psm"),
        ("subsidy_break_even", "bep"),
        ("conjoint_wtp", "conjoint"),
        ("two_part_hurdle_spend", "hurdle"),
        ("shapley_derived_ipa", "ipa"),
        ("qfd_house_of_quality", "qfd"),
    ):
        verdict = verify_domain_signature_model(kind, node_out[key])
        assert verdict["passed"] is True, (kind, verdict)
