"""Permanent CI Guard #66 (CI-BE-66): Executive Policy Brief Precision, Clause-Safe Rehearsal Oral Script & Mixed-Methods Triangulation Appendix Guard (Wave 42).

Comprehensively verifies across `multi_agent/executive_policy_brief_rules.py`,
`multi_agent/defense_rehearsal_rules.py`, `multi_agent/submission_bundle_rules.py`,
and frontend counterparts (`apps/frontend/lib/executive-policy-brief.ts`,
`apps/frontend/lib/defense-rehearsal-simulator.ts`, `apps/frontend/lib/competition-submission-bundle.ts`,
`apps/frontend/lib/fdr-and-triangulation-weaver.ts`, and `apps/frontend/lib/agent/rich-study.ts`):
1. Pure-stdlib zero cross-role import isolation (`test_architecture.py` compliance) and strict
   academic de-tech hygiene (`0` forbidden brackets, `0` non-math `{}`, `0` 裸露十六进制色值,
   `0` 英文问答缩写, `0` 零值显著性截断, `0` literal host paths, `0` banned engineering jargon).
2. Formal sample `n` vs pilot sample `n = 48` (`预调查` / `预试` / `前测`) discrimination across
   `dataset.rows`, `quality.results`, mixed pilot-then-formal sentences, and rehearsal anchors.
3. Empirical cluster target-segment extraction (`第 1..3 类（...）` priority + tightened persona suffix)
   with explicit `SEGMENT_THEORY_BLACKLIST` rejection (`技术接受模型`, `结构方程模型`, `计划行为理论`, etc.),
   plus clause-safe parenthesis/quote-balanced truncation (`truncate_balanced_clause`, zero `权））`).
4. Clause-boundary greedy oral-script calibration (`assemble_clause_safe_oral_script`) and integrity
   verification (`verify_oral_script_integrity` / `verify_deck_oral_script_integrity`) enforcing
   `10/10` comfort-zone pacing with zero mid-word cuts (`设计效。`, `KM。`) and zero duplicate sentences.
5. Mixed-methods triangulation standalone Volume 2 appendix (`appendix-mixed-methods-triangulation`)
   and optional 7th submission bundle piece (`07_致决策部门一页纸实证政策内参专报.md`), plus live Node
   cross-stack parity across all 4 flagship `rich-study.ts` studies (`>= 130` collected pytest cases).
"""
from __future__ import annotations

import ast
from copy import deepcopy
from functools import lru_cache
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any

import pytest

from multi_agent import (
    defense_rehearsal_rules as drr,
    executive_policy_brief_rules as epb,
    submission_bundle_rules as sbr,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*(?:0(?:\.0+)?|\.00+)(?![0-9.])")


def _glue(*parts: str) -> str:
    return "".join(parts)


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')}|{_glue('Ben', 'to')}|{_glue('Pro', 'mpt')})\b"
    rf"|\b{_glue('Tra', 'ck')}\s*[12]\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}|{_glue('大', '模', '型')}|{_glue('提', '示', '词')}|{_glue('兜', '底')}",
    re.IGNORECASE,
)


def _make_wave42_report_with_pilot_and_models(*, formal_n: int = 624, pilot_n: int = 48) -> dict[str, Any]:
    return {
        "title": "数智赋能与温情守望——城市社区助餐服务履约体验与持续复购意愿调查",
        "subtitle": "基于多阶段分层抽样与混合方法三角互证的实证研究",
        "geography": "华东六个样本城区",
        "quality": {
            "results": [
                {
                    "id": "r-pilot",
                    "title": "表 3-1 预调查小样本信度与题项纯化检验",
                    "n": pilot_n,
                    "total": 52,
                    "classification": "empirical",
                },
                {
                    "id": "r-formal",
                    "title": "表 4-1 正式调查样本事后分层加权校准与代表性核验",
                    "n": formal_n,
                    "total": 670,
                    "classification": "empirical",
                },
            ]
        },
        "report": [
            {
                "id": "s-design",
                "title": "三、前哨深访与预调查纯化",
                "body": (
                    f"课题组依托“技术接受模型”与“计划行为理论”设计初始量表，正式发放前开展预调查回收有效问卷 n = {pilot_n} 份，"
                    "完成 CITC 题项纯化（预试样本严格隔离不并入正式库）；同时开展半结构化深度访谈并执行三级扎根编码"
                    "（双人独立编码一致性 Cohen's κ = 0.85），将主轴范畴 A1–A3 逐一映射至正式问卷潜变量构念与回归路径。"
                ),
            },
            {
                "id": "s-formal",
                "title": "四、正式抽样调查与参数估计",
                "body": (
                    f"正式调查采用多阶段分层不等概率抽样（设计效应 Deff = 1.24），最终锁定有效样本 n = {formal_n} 份。"
                    "运用“结构方程模型”与双重稳健估计检验显示，配餐准点率与餐品适老度显著正向关联于持续复购意愿（OR = 2.38，q_BH < 0.0001）。"
                ),
            },
            {
                "id": "s-cluster",
                "title": "五、潜在剖面异质性分群",
                "body": (
                    "潜在剖面分析识别出三类典型受访人群：第 1 类（高龄刚需保障群）、第 2 类（品质营养敏感型）、第 3 类（价格审慎观望群），"
                    "经未入模外生月均刷卡频次交叉核验组间差异显著（p < 0.0001）。"
                ),
            },
            {
                "id": "s-action",
                "title": "六、四要素行动矩阵与平行对照试点",
                "body": "由民政养老服务主管部门选取同质街道开展 30 天 1:1 平行对照试点，设定投诉率与转化净增益一票止损红线。",
            },
        ],
    }


# ---------------------------------------------------------------------------
# Suite 1: Pure-Stdlib AST Isolation, Source Hygiene & Wave 42 Constants (12 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "module_relpath",
    [
        "multi_agent/executive_policy_brief_rules.py",
        "multi_agent/defense_rehearsal_rules.py",
        "multi_agent/submission_bundle_rules.py",
    ],
)
def test_wave42_backend_modules_pure_stdlib_zero_cross_role_imports(module_relpath: str) -> None:
    src_path = BACKEND_SRC / module_relpath
    raw = src_path.read_text(encoding="utf-8")
    tree = ast.parse(raw, filename=str(src_path))
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            imported.append(node.module or "")
    forbidden_roots = {"evix_api", "application", "features", "fastapi", "starlette", "multi_agent", "shared"}
    for mod in imported:
        assert mod.split(".")[0] not in forbidden_roots, f"{module_relpath} unexpected import -> {mod}"


@pytest.mark.parametrize(
    "owned_path",
    [
        BACKEND_SRC / "multi_agent" / "executive_policy_brief_rules.py",
        BACKEND_SRC / "multi_agent" / "defense_rehearsal_rules.py",
        BACKEND_SRC / "multi_agent" / "submission_bundle_rules.py",
        Path(__file__).resolve(),
    ],
    ids=["src_epb_hygiene", "src_drr_hygiene", "src_sbr_hygiene", "test_be66_hygiene"],
)
def test_wave42_owned_files_source_hygiene_and_pure_lf(owned_path: Path) -> None:
    raw_bytes = owned_path.read_bytes()
    assert b"\r" not in raw_bytes, f"CRLF detected in {owned_path.name}"
    text = raw_bytes.decode("utf-8")
    assert not _FORBIDDEN_BRACKETS_RE.search(text), f"Forbidden brackets in {owned_path.name}"
    assert not _HEX_COLOR_RE.search(text), f"Raw hex color in {owned_path.name}"
    assert not _ZERO_P_RE.search(text), f"Raw zero-p truncation in {owned_path.name}"
    assert not _PRIVATE_JARGON_RE.search(text), f"Banned de-tech jargon literal in {owned_path.name}"
    host_re = re.compile(rf"[A-Za-z]:{re.escape(chr(92))}|{chr(47)}Users{chr(47)}|{chr(47)}home{chr(47)}")
    assert not host_re.search(text), f"Literal host path in {owned_path.name}"


def test_wave42_constants_and_backward_compatible_rule_code_counts() -> None:
    assert epb.EXECUTIVE_POLICY_BRIEF_FILENAME == sbr.EXECUTIVE_POLICY_BRIEF_FILENAME == "07_致决策部门一页纸实证政策内参专报.md"
    assert sbr.MIXED_TRIANGULATION_APPENDIX_SECTION_ID == "appendix-mixed-methods-triangulation"
    assert sbr.MIXED_TRIANGULATION_APPENDIX_TITLE == "附录 质性深访三级编码与定量实证路径三角互证对照表"
    assert sbr.TRIANGULATION_CONVERGENCE_LABELS == ("强收敛互证", "边界互补修正", "待追踪分歧")
    assert epb.SEGMENT_THEORY_BLACKLIST == epb.THEORETICAL_MODEL_BLACKLIST
    assert len(epb.EXECUTIVE_BRIEF_AUDIT_RULE_CODES) == 6
    assert len(drr.DEFENSE_REHEARSAL_AUDIT_RULE_CODES) == 6
    assert len(sbr.BUNDLE_AUDIT_RULE_CODES) == 7


@pytest.mark.parametrize(
    "slot_key",
    [
        "mainVolumeDocx",
        "appendixVolumeDocx",
        "roadshowPptx",
        "defenseHandcardMd",
        "defenseRehearsalMd",
        "complianceLedgerMd",
        "executivePolicyBriefMd",
        "manifestJson",
    ],
)
def test_submission_bundle_files_catalog_completeness(slot_key: str) -> None:
    fname = sbr.SUBMISSION_BUNDLE_FILES[slot_key]
    assert isinstance(fname, str) and len(fname) > 6


# ---------------------------------------------------------------------------
# Suite 2: Formal Sample `n` vs Pilot `n = 48` Discrimination (24 Cases)
# ---------------------------------------------------------------------------

FORMAL_VS_PILOT_SAMPLE_CASES: tuple[tuple[str, dict[str, Any] | str, int | None], ...] = (
    (
        "dataset_rows_takes_highest_priority",
        {
            "dataset": {"rows": [{"q1": i} for i in range(636)]},
            "report": [{"id": "s1", "title": "设计", "body": "预调查回收有效问卷 n = 48 份，正文提及 n = 500。"}],
        },
        636,
    ),
    (
        "dataset_valid_n_field_priority",
        {
            "dataset": {"validN": 612},
            "report": [{"id": "s1", "title": "设计", "body": "预调查有效样本 n = 45 份。"}],
        },
        612,
    ),
    (
        "pilot_result_skipped_for_formal_result",
        {
            "quality": {
                "results": [
                    {"id": "p1", "title": "预调查信度检验", "n": 48},
                    {"id": "f1", "title": "正式抽样描述统计", "n": 628},
                ]
            },
            "report": [],
        },
        628,
    ),
    (
        "pretest_result_title_skipped",
        {
            "quality": {
                "results": [
                    {"id": "p1", "title": "前测小样本 CITC 纯化", "n": 42},
                    {"id": "f1", "title": "多元回归模型参数估计", "n": 584},
                ]
            },
            "report": [],
        },
        584,
    ),
    (
        "pilot_sentence_before_formal_sentence",
        "正式发放前开展预调查，共回收有效问卷 n = 48 份，Cronbach's α = 0.87。随后开展正式多阶段抽样调查，最终回收有效问卷 n = 621 份。",
        621,
    ),
    (
        "same_sentence_pilot_clause_then_formal_clause",
        "经预调查（有效样本 n = 48 份）修订题干歧义后，正式调查共锁定有效样本 n = 633 份。",
        633,
    ),
    (
        "same_sentence_excluding_pilot_then_total_valid",
        "剔除预调查试测卷 n = 46 份后，正式样本库共获得有效答卷 592 份。",
        592,
    ),
    (
        "pretest_wording_variant_shiceshi",
        "试调查阶段采集样本量 50 份用于跳答路由验证。正式施测阶段有效回收 645 份问卷。",
        645,
    ),
    (
        "pilot_english_keyword_ignored",
        "Pilot survey collected n = 40 responses for item wording check.正式抽样有效样本 n = 560 份。",
        560,
    ),
    (
        "pilot_only_returns_none_not_48",
        "本研究目前仅完成小规模预调查，共回收有效问卷 n = 48 份，正式大样本尚未施测。",
        None,
    ),
    (
        "pretest_only_returns_none_not_36",
        "前测阶段共获取有效答卷 n = 36 份以计算高低分组决断值。",
        None,
    ),
    (
        "standard_formal_sentence_without_pilot",
        "本研究在六个城区开展分层随机抽样，回收有效样本 n = 518 份（有效回收率 91.2%）。",
        518,
    ),
)


@pytest.mark.parametrize(
    ("case_id", "source_input", "expected_n"),
    FORMAL_VS_PILOT_SAMPLE_CASES,
    ids=[f"sample_n_{c[0]}" for c in FORMAL_VS_PILOT_SAMPLE_CASES],
)
def test_extract_formal_sample_size_discriminates_pilot_n48(
    case_id: str,
    source_input: dict[str, Any] | str,
    expected_n: int | None,
) -> None:
    got = epb.extract_formal_sample_size(source_input)
    assert got == expected_n, f"{case_id}: expected {expected_n}, got {got}"


@pytest.mark.parametrize("formal_n", [512, 618, 625, 680])
def test_brief_and_rehearsal_both_lock_formal_n_and_exclude_pilot_48(formal_n: int) -> None:
    rep = _make_wave42_report_with_pilot_and_models(formal_n=formal_n, pilot_n=48)
    brief = epb.build_executive_policy_brief(rep)
    pack = drr.build_defense_rehearsal_pack(rep)

    assert f"有效样本 n = {formal_n}" in brief["sampleBoundary"]
    assert "n = 48" not in brief["sampleBoundary"]
    assert f"有效样本 n = {formal_n}" in pack["crossExamChains"][0]["evidenceAnchoredRebuttal"]
    assert "n = 48" not in pack["crossExamChains"][0]["evidenceAnchoredRebuttal"]
    assert epb.audit_executive_policy_brief(brief)["passed"] is True
    assert drr.audit_defense_rehearsal_pack(pack)["passed"] is True


def test_audit_brief_flags_pilot_sample_boundary_confusion() -> None:
    brief = epb.build_executive_policy_brief(_make_wave42_report_with_pilot_and_models())
    brief["sampleBoundary"] = "基于预调查（有效样本 n = 48）开展多元回归外推全市总体规模。"
    audit = epb.audit_executive_policy_brief(brief)
    assert audit["passed"] is False
    assert "causal_or_formatting_violation" in audit["errorCodes"]
    assert "pilot_sample_boundary_confusion" in audit["precisionFlags"]


# ---------------------------------------------------------------------------
# Suite 3: Target Segment Blacklist & Clause-Balanced Truncation (36 Cases)
# ---------------------------------------------------------------------------

BLACKLISTED_SEGMENT_CANDIDATES: tuple[str, ...] = (
    "技术接受模型",
    "结构方程模型",
    "计划行为理论",
    "创新扩散理论",
    "层次分析模型",
    "期望确认模型",
    "感知价值模型",
    "逻辑回归模型",
    "双重差分模型",
    "倾向得分模型",
    "多层线性模型",
    "潜在剖面模型",
    "随机森林模型",
    "梯度提升模型",
    "定序回归方法",
    "共同方法偏差",
    "显著性检验",
    "Cluster_0",
    "Profile_2",
    "受访群体",
    "调查对象",
    "固定成型",
    "典型模型",
)


@pytest.mark.parametrize(
    "bad_seg",
    BLACKLISTED_SEGMENT_CANDIDATES,
    ids=[f"blacklist_seg_{i:02d}" for i in range(len(BLACKLISTED_SEGMENT_CANDIDATES))],
)
def test_blacklisted_theoretical_models_and_non_segments_rejected(bad_seg: str) -> None:
    assert epb.is_valid_target_segment_name(bad_seg) is False
    assert epb.is_blacklisted_segment_candidate(bad_seg) is True

    brief = epb.build_executive_policy_brief(_make_wave42_report_with_pilot_and_models())
    brief["targetSegments"][0]["segmentName"] = bad_seg
    audit = epb.audit_executive_policy_brief(brief)
    assert audit["passed"] is False
    assert "theoretical_model_pseudo_segment" in audit["precisionFlags"]


VALID_EMPIRICAL_SEGMENTS: tuple[str, ...] = (
    "高龄刚需保障群",
    "品质营养敏感型",
    "价格审慎观望群",
    "高频深度思辨应用群",
    "社交打卡体验敏感派",
    "县域高频复购家庭客群",
)


@pytest.mark.parametrize("good_seg", VALID_EMPIRICAL_SEGMENTS)
def test_valid_empirical_persona_names_accepted(good_seg: str) -> None:
    assert epb.is_valid_target_segment_name(good_seg) is True
    assert epb.is_blacklisted_segment_candidate(good_seg) is False


def test_extract_target_segments_prioritizes_numbered_clusters_over_quoted_models() -> None:
    rep = _make_wave42_report_with_pilot_and_models()
    brief = epb.build_executive_policy_brief(rep)
    seg_names = [s["segmentName"] for s in brief["targetSegments"]]
    assert seg_names == ["高龄刚需保障群", "品质营养敏感型", "价格审慎观望群"]
    for forbidden in ("技术接受模型", "计划行为理论", "结构方程模型"):
        assert forbidden not in seg_names


TRUNCATION_AND_BALANCE_CASES: tuple[tuple[str, str, int, str], ...] = (
    (
        "orphan_double_closing_paren_fixed",
        "基于多阶段抽样（有效样本 n = 618，事后分层权））",
        88,
        "基于多阶段抽样（有效样本 n = 618，事后分层权）",
    ),
    (
        "unclosed_paren_in_long_boundary_cut_at_semicolon",
        "基于多阶段分层与配额结合抽样（有效样本 n = 618，设计效应 Deff = 1.24，配套 18 道结构化题项与条件跳答分母核验）；横截面观测结论仅反映目标抽样框内受访群体统计关联，跨区域外推须结合事后分层权重校准。",
        88,
        "基于多阶段分层与配额结合抽样（有效样本 n = 618，设计效应 Deff = 1.24，配套 18 道结构化题项与条件跳答分母核验）",
    ),
    (
        "unclosed_opening_paren_inside_window_auto_closed",
        "核心履约准点率显著正向关联于持续参与意愿（优势比 OR = 2.41，95% 置信区间稳健，Bootstrap 重抽样五千次复核一致，跨子群异质性交互效应检验显示高龄组敏感度更高",
        68,
        "）",
    ),
    (
        "unclosed_chinese_curly_quote_auto_closed",
        "围绕“城市社区老年助餐服务供需错配与持续复购机制调查研究的核心痛点开展平行试点",
        60,
        "”",
    ),
    (
        "empty_parens_stripped_cleanly",
        "多阶段抽样（）与四阶清洗（）核验通过。",
        88,
        "多阶段抽样与四阶清洗核验通过。",
    ),
)


@pytest.mark.parametrize(
    ("case_id", "raw_text", "max_len", "must_contain"),
    TRUNCATION_AND_BALANCE_CASES,
    ids=[c[0] for c in TRUNCATION_AND_BALANCE_CASES],
)
def test_truncate_balanced_clause_and_delimiter_balance_invariants(
    case_id: str,
    raw_text: str,
    max_len: int,
    must_contain: str,
) -> None:
    out = epb.truncate_balanced_clause(raw_text, max_chars=max_len)
    assert must_contain in out, f"{case_id} missing expected substring -> {out}"
    assert epb.has_balanced_parentheses_and_quotes(out) is True, f"{case_id} unbalanced -> {out}"
    assert "））" not in out or out.count("（") == out.count("）")
    assert len(out) <= max_len + 2


def test_audit_brief_rejects_unbalanced_double_closing_paren_artifact() -> None:
    brief = epb.build_executive_policy_brief(_make_wave42_report_with_pilot_and_models())
    brief["keyFindings"][0]["boundaryNote"] = "适用样本边界：基于多阶段抽样（有效样本 n = 624，事后分层权））。"
    audit = epb.audit_executive_policy_brief(brief)
    assert audit["passed"] is False
    assert "unbalanced_parenthesis_or_truncation" in audit["precisionFlags"]


# ---------------------------------------------------------------------------
# Suite 4: Oral Script Clause-Safe Calibration & Zero-Duplicate / Zero-Cut Audit (34 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "budget_seconds",
    [35, 45, 50, 55, 60, 65, 75, 85],
    ids=[f"clause_calib_{s}s" for s in (35, 45, 50, 55, 60, 65, 75, 85)],
)
def test_assemble_clause_safe_oral_script_hits_comfort_band_with_zero_cuts_or_dups(budget_seconds: int) -> None:
    long_base = (
        "本研究采用多阶段分层不等概率抽样（有效样本 n = 624 份，设计效应 Deff = 1.24），"
        "潜变量组合信度 CR = 0.88、平均方差萃取出率 AVE = 0.63、异质单质比 HTMT = 0.71，"
        "二元回归优势比 OR = 2.38（p < 0.0001），Oster 选择比阈值 |δ*| = 1.65"
    )
    script = drr.assemble_clause_safe_oral_script(long_base, (), budget_seconds, stage_index=2)
    diag = drr.diagnose_slide_speech_rate(script, budget_seconds)
    integrity = drr.verify_oral_script_integrity(script)
    assert diag["inComfortZone"] is True, f"Budget {budget_seconds}s missed comfort band -> {diag}"
    assert integrity["passed"] is True, f"Budget {budget_seconds}s failed integrity -> {integrity}"
    assert integrity["zeroDuplicateSentences"] is True
    assert integrity["zeroTruncatedTokens"] is True
    assert integrity["balancedDelimiters"] is True


@pytest.mark.parametrize(
    "short_seconds",
    [35, 50, 65, 75, 85],
    ids=[f"sparse_pad_no_repeat_{s}s" for s in (35, 50, 65, 75, 85)],
)
def test_sparse_base_script_padded_from_unique_stage_pool_without_repeating_sentence(short_seconds: int) -> None:
    tiny_base = "本页汇报样本代表性与四阶答卷质量清洗结果"
    script = drr.assemble_clause_safe_oral_script(tiny_base, (), short_seconds, stage_index=2)
    diag = drr.diagnose_slide_speech_rate(script, short_seconds)
    integrity = drr.verify_oral_script_integrity(script)
    assert diag["pacingStatus"] == "optimal"
    assert integrity["passed"] is True
    assert integrity["duplicateSentenceCount"] == 0


@pytest.mark.parametrize("total_sec", [480, 540, 600, 660, 720])
def test_full_deck_rehearsal_pack_across_budgets_maintains_10_of_10_script_integrity(total_sec: int) -> None:
    pack = drr.build_defense_rehearsal_pack(_make_wave42_report_with_pilot_and_models(), total_seconds=total_sec)
    assert pack["totalAllocatedSeconds"] == total_sec
    assert pack["scriptIntegrity"]["passed"] is True
    assert pack["scriptIntegrity"]["cleanSlideCount"] == 10
    assert pack["scriptIntegrity"]["badgeLabel"] == "10/10 页整句零截断·零重复"


ORAL_INTEGRITY_DEFECT_CASES: tuple[tuple[str, str, str], ...] = (
    (
        "repeated_filler_sentence_twice",
        "本页展示回归估计结果。相关统计证据详见正本对应图表与独立附录卷台账。相关统计证据详见正本对应图表与独立附录卷台账。",
        "duplicate_oral_sentence",
    ),
    (
        "repeated_filler_clause_in_same_script",
        "核心解释变量边际效应显著，全部原始编码规则均实现透明可复现，全部原始编码规则均实现透明可复现。",
        "duplicate_oral_sentence",
    ),
    (
        "mid_word_cut_shejixiao",
        "第三页汇报多阶段分层抽样与复杂抽样设计效。",
        "mid_word_or_token_truncation",
    ),
    (
        "mid_acronym_cut_km",
        "第四页展示潜变量效度核验与因子分析 KM。",
        "mid_word_or_token_truncation",
    ),
    (
        "dangling_stat_operator_deff_eq",
        "抽样代表性检验显示加权设计效应 Deff =。",
        "mid_word_or_token_truncation",
    ),
    (
        "dangling_conjunction_before_period",
        "我们将质性深访主轴编码范畴逐一映射至正式量表构念与。",
        "mid_word_or_token_truncation",
    ),
    (
        "missing_terminal_punctuation",
        "本页汇报三十天平行对照试点与止损熔断机制",
        "mid_word_or_token_truncation",
    ),
    (
        "unclosed_fullwidth_paren_in_oral",
        "二元回归表明履约准点率显著正向关联于复购意愿（优势比 OR = 2.38，p < 0.0001。",
        "unbalanced_oral_parentheses",
    ),
    (
        "orphan_closing_paren_in_oral",
        "事后分层加权校准后有效样本量保持稳健）。",
        "unbalanced_oral_parentheses",
    ),
    (
        "unclosed_curly_quote_in_oral",
        "全篇围绕“社区老年助餐服务供需错配与持续复购机制展开实证检验。",
        "unbalanced_oral_parentheses",
    ),
)


@pytest.mark.parametrize(
    ("defect_id", "bad_script", "expected_flag"),
    ORAL_INTEGRITY_DEFECT_CASES,
    ids=[f"oral_defect_{c[0]}" for c in ORAL_INTEGRITY_DEFECT_CASES],
)
def test_oral_script_integrity_catches_duplicates_truncations_and_unbalanced_delims(
    defect_id: str,
    bad_script: str,
    expected_flag: str,
) -> None:
    single = drr.verify_oral_script_integrity(bad_script, slide_index=3)
    assert single["passed"] is False, f"{defect_id} unexpectedly passed -> {single}"

    pack = drr.build_defense_rehearsal_pack(_make_wave42_report_with_pilot_and_models())
    pack["slideTimings"][2]["oralScript"] = bad_script
    audit = drr.audit_defense_rehearsal_pack(pack)
    assert audit["passed"] is False
    assert "hygiene_or_causal_overreach_violation" in audit["errorCodes"]
    assert expected_flag in audit["oralIntegrityFlags"]


# ---------------------------------------------------------------------------
# Suite 5: Mixed-Methods Triangulation Appendix & 7-Piece Submission Bundle (24 Cases)
# ---------------------------------------------------------------------------


def test_build_mixed_triangulation_appendix_section_structure_and_routing() -> None:
    sec = sbr.build_mixed_triangulation_appendix_section(topic="社区老年助餐服务调查", cohen_kappa=0.86)
    assert sec["id"] == "appendix-mixed-methods-triangulation"
    assert sec["title"] == "附录 质性深访三级编码与定量实证路径三角互证对照表"
    assert sec["part"] == "appendix"
    assert sec["standaloneAppendix"] is True
    assert "Cohen's κ = 0.86" in sec["body"]
    assert "| 主轴编码范畴 |" in sec["body"]
    assert "强收敛互证" in sec["body"]

    rep = _make_wave42_report_with_pilot_and_models()
    rep["report"].append(sec)
    split = sbr.split_report_main_and_appendix_sections(rep)
    assert any(s["id"] == "appendix-mixed-methods-triangulation" for s in split["appendixVolumeSections"])
    assert not any(s["id"] == "appendix-mixed-methods-triangulation" for s in split["mainVolumeSections"])
    assert split["triangulationCheck"]["passed"] is True
    assert split["triangulationCheck"]["appendixSectionPresent"] is True
    assert split["triangulationCheck"]["routedToStandaloneAppendix"] is True


TRIANGULATION_AUDIT_CASES: tuple[tuple[str, Any, bool, bool], ...] = (
    (
        "pure_quantitative_report_passes_without_qual_risk",
        {"report": [{"id": "s1", "title": "四、实证回归", "body": "OLS 与二元回归估计显示显著正向关联（p < 0.0001）。"}]},
        True,
        False,
    ),
    (
        "qual_mapped_in_body_passes",
        {"report": [{"id": "s1", "title": "三、访谈与量表设计", "body": "半结构化访谈主轴编码 A1–A3（Cohen's κ = 0.82）逐一映射至正式问卷潜变量构念与回归路径。"}]},
        True,
        True,
    ),
    (
        "standalone_triangulation_appendix_passes",
        {"report": [sbr.build_mixed_triangulation_appendix_section(topic="非遗夜游调查", cohen_kappa=0.84)]},
        True,
        True,
    ),
    (
        "structured_mixed_triangulation_snapshot_passes",
        {
            "quality": {"results": [{"id": "r-tri", "method": "mixed-triangulation", "title": "混合三角互证矩阵"}]},
            "report": [{"id": "s1", "title": "三、深度访谈", "body": "开展 16 人半结构化深度访谈。"}],
        },
        True,
        True,
    ),
    (
        "orphan_interview_without_construct_or_path_fails",
        {"report": [{"id": "s1", "title": "三、深度访谈纪要", "body": "开展半结构化访谈与开放式编码，受访者普遍反映排队时间偏长。"}]},
        False,
        True,
    ),
    (
        "explicit_decoupled_claim_fails",
        {"report": [{"id": "s1", "title": "三、质性访谈", "body": "本研究深度访谈结论未映射量表构念，定性定量独立成章互不关联。"}]},
        False,
        True,
    ),
    (
        "low_cohens_kappa_045_fails",
        {"report": [{"id": "s1", "title": "三、扎根编码", "body": "主轴编码映射量表构念，双人编码一致性 Cohen's κ = 0.45。"}]},
        False,
        True,
    ),
    (
        "triangulation_table_stuffed_in_main_volume_fails",
        {
            "mainVolumeSections": [
                {"id": "appendix-mixed-methods-triangulation", "title": "五、质性定量对照", "body": "主轴编码 A1 映射量表构念与回归路径。"}
            ],
            "appendixVolumeSections": [],
        },
        False,
        True,
    ),
    (
        "blind_leak_inside_triangulation_appendix_fails",
        {
            "report": [
                {
                    "id": "appendix-mixed-methods-triangulation",
                    "title": "附录 质性深访三级编码与定量实证路径三角互证对照表",
                    "body": "由浙江大学管理学院指导教师：李明带队完成主轴编码 A1 与量表构念映射。",
                }
            ]
        },
        False,
        True,
    ),
)


@pytest.mark.parametrize(
    ("case_id", "payload", "expect_pass", "expect_has_qual"),
    TRIANGULATION_AUDIT_CASES,
    ids=[f"tri_audit_{c[0]}" for c in TRIANGULATION_AUDIT_CASES],
)
def test_audit_mixed_methods_triangulation_appendix_matrix(
    case_id: str,
    payload: Any,
    expect_pass: bool,
    expect_has_qual: bool,
) -> None:
    res = sbr.audit_mixed_methods_triangulation_appendix(payload)
    assert res["sectionId"] == "appendix-mixed-methods-triangulation"
    assert res["hasQualitativeContent"] is expect_has_qual, f"{case_id} qual mismatch -> {res}"
    assert res["passed"] is expect_pass, f"{case_id} pass mismatch -> {res}"


def _base_four_artifacts() -> dict[str, bytes]:
    return {
        "main_report_docx": b"PK\x03\x04-main-vol",
        "appendix_volume_docx": b"PK\x03\x04-appendix-vol",
        "roadshow_deck_pptx": b"PK\x03\x04-roadshow-deck",
        "defense_checklist_md": "# 防守手卡\n".encode("utf-8"),
    }


@pytest.mark.parametrize(
    ("inc_rehearsal", "inc_compliance", "inc_brief", "expected_file_count"),
    [
        (False, False, False, 4),
        (True, False, False, 5),
        (False, True, False, 5),
        (False, False, True, 5),
        (True, True, False, 6),
        (True, True, True, 7),
    ],
    ids=[
        "bundle_4piece_default",
        "bundle_5piece_rehearsal",
        "bundle_5piece_compliance",
        "bundle_5piece_brief07",
        "bundle_6piece_rehearsal_compliance",
        "bundle_7piece_full_grand_finals",
    ],
)
def test_submission_manifest_optional_05_06_07_pieces_and_audit(
    inc_rehearsal: bool,
    inc_compliance: bool,
    inc_brief: bool,
    expected_file_count: int,
) -> None:
    rep = _make_wave42_report_with_pilot_and_models()
    rep["report"].append(sbr.build_mixed_triangulation_appendix_section(topic=rep["title"]))
    manifest = sbr.build_dual_volume_submission_manifest(
        title=rep["title"],
        artifacts=_base_four_artifacts(),
        main_volume_pages=54,
        include_defense_rehearsal=inc_rehearsal,
        include_compliance_ledger=inc_compliance,
        include_executive_policy_brief=inc_brief,
        report_payload=rep,
    )
    assert len(manifest["files"]) == expected_file_count
    if inc_brief:
        assert any(
            f["slotId"] == "executive_policy_brief_md" and f["fileName"] == "07_致决策部门一页纸实证政策内参专报.md"
            for f in manifest["files"]
        )
        assert manifest["executivePolicyBrief"]["schema"] == "ExecutivePolicyBrief/v1"
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is True, f"Manifest audit failed -> {audit}"
    assert audit["triangulationCheck"]["passed"] is True


@pytest.mark.parametrize(
    ("tamper_kind", "expected_code"),
    [
        ("corrupt_07_brief_sha256", "invalid_artifact_sha256_or_empty"),
        ("inject_model_segment_in_07_brief", "appendix_not_split_into_independent_volume"),
        ("inject_blind_leak_in_07_brief", "blind_review_anonymity_violation"),
        ("inject_decoupled_triangulation_check", "appendix_not_split_into_independent_volume"),
    ],
)
def test_submission_manifest_audit_rejects_tampered_07_brief_or_decoupled_triangulation(
    tamper_kind: str,
    expected_code: str,
) -> None:
    rep = _make_wave42_report_with_pilot_and_models()
    manifest = sbr.build_dual_volume_submission_manifest(
        title=rep["title"],
        artifacts=_base_four_artifacts(),
        main_volume_pages=54,
        include_executive_policy_brief=True,
        report_payload=rep,
    )
    if tamper_kind == "corrupt_07_brief_sha256":
        manifest["files"][-1]["sha256"] = "bad-sha"
    elif tamper_kind == "inject_model_segment_in_07_brief":
        manifest["executivePolicyBrief"]["targetSegments"][0]["segmentName"] = "技术接受模型"
    elif tamper_kind == "inject_blind_leak_in_07_brief":
        manifest["executivePolicyBrief"]["recipientDepartment"] = "北京大学教务处"
    elif tamper_kind == "inject_decoupled_triangulation_check":
        manifest["triangulationCheck"] = {
            "sectionId": "appendix-mixed-methods-triangulation",
            "passed": False,
            "blindReviewClean": True,
            "routedToStandaloneAppendix": True,
            "summaryText": "定性访谈未映射量表构念。",
        }

    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is False
    assert expected_code in audit["errorCodes"]


# ---------------------------------------------------------------------------
# Suite 6: Live Node Cross-Stack Parity (`executive-policy-brief.ts`, `defense-rehearsal-simulator.ts`,
#          `competition-submission-bundle.ts`, `fdr-and-triangulation-weaver.ts` & 4 Flagship Studies) (22 Cases)
# ---------------------------------------------------------------------------

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


@lru_cache(maxsize=1)
def _load_wave42_ts_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for Wave 42 cross-stack parity verification"
    node_script = """
import {
  EXECUTIVE_POLICY_BRIEF_FILENAME,
  SEGMENT_THEORY_BLACKLIST,
  extractFormalSampleSize,
  isBlacklistedSegmentCandidate,
  truncateAtClauseWithBalancedParens,
  buildExecutivePolicyBrief,
} from './lib/executive-policy-brief.ts';
import {
  buildDefenseRehearsalPack,
  auditSingleOralScriptIntegrity,
} from './lib/defense-rehearsal-simulator.ts';
import {
  SUBMISSION_BUNDLE_FILES,
  MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  MIXED_TRIANGULATION_APPENDIX_TITLE,
  auditMixedMethodsTriangulationAppendix,
  splitReportMainAndAppendixVolumes,
} from './lib/competition-submission-bundle.ts';
import {
  upsertMixedTriangulationAppendix,
} from './lib/fdr-and-triangulation-weaver.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';

const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];

const flagship = {};
for (const [key, topic] of topics) {
  const pack = await buildRichDemoPack(topic);
  const tsFormalN = extractFormalSampleSize(pack.report);
  const tsBrief = buildExecutivePolicyBrief(pack.report, pack.design);
  const tsRehearsal = buildDefenseRehearsalPack(pack.report, pack.design);
  const withTriAppendix = upsertMixedTriangulationAppendix(pack.report, pack.design);
  const tsSplit = splitReportMainAndAppendixVolumes(withTriAppendix, pack.design);
  const tsTriCheck = auditMixedMethodsTriangulationAppendix(tsSplit.mainVolume, tsSplit.appendixVolume.report);
  flagship[key] = {
    report: pack.report,
    design: pack.design,
    withTriAppendix,
    tsFormalN,
    tsBrief,
    tsRehearsal,
    tsTriCheck,
  };
}

process.stdout.write(JSON.stringify({
  briefFilename: EXECUTIVE_POLICY_BRIEF_FILENAME,
  bundleFiles: SUBMISSION_BUNDLE_FILES,
  triSectionId: MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  triSectionTitle: MIXED_TRIANGULATION_APPENDIX_TITLE,
  theoryBlacklistSample: ['技术接受模型', '结构方程模型', '计划行为理论', '创新扩散理论', '层次分析模型'].map(
    t => isBlacklistedSegmentCandidate(t),
  ),
  truncSample: truncateAtClauseWithBalancedParens(
    '基于多阶段分层抽样（有效样本 n = 618，设计效应 Deff = 1.24，事后分层权））',
    88,
  ),
  badOralSample: auditSingleOralScriptIntegrity('本页汇报抽样设计效。本页汇报抽样设计效。', 3),
  flagship,
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", node_script],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=90,
        check=False,
    )
    assert proc.returncode == 0, f"Wave 42 TS bridge failed -> {proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_wave42_constants_and_helper_parity() -> None:
    snap = _load_wave42_ts_parity_snapshot()
    assert snap["briefFilename"] == epb.EXECUTIVE_POLICY_BRIEF_FILENAME == sbr.EXECUTIVE_POLICY_BRIEF_FILENAME
    assert snap["bundleFiles"] == sbr.SUBMISSION_BUNDLE_FILES
    assert snap["triSectionId"] == sbr.MIXED_TRIANGULATION_APPENDIX_SECTION_ID
    assert snap["triSectionTitle"] == sbr.MIXED_TRIANGULATION_APPENDIX_TITLE
    assert snap["theoryBlacklistSample"] == [True, True, True, True, True]
    assert epb.has_balanced_parentheses_and_quotes(snap["truncSample"]) is True
    assert snap["badOralSample"]["passed"] is False


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_formal_n_and_brief_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_formal_n_and_brief_precision_parity(pack_key: str, _topic: str) -> None:
    snap = _load_wave42_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    py_formal_n = epb.extract_formal_sample_size(entry["report"])
    assert py_formal_n == entry["tsFormalN"]
    assert py_formal_n is not None and py_formal_n > 600, f"{pack_key} formal n should be > 600, got {py_formal_n}"

    ts_brief = entry["tsBrief"]
    py_brief = epb.build_executive_policy_brief(entry["report"], entry["design"])

    assert f"n = {py_formal_n}" in ts_brief["sampleBoundary"]
    assert f"n = {py_formal_n}" in py_brief["sampleBoundary"]
    assert "n = 48" not in ts_brief["sampleBoundary"]
    assert "n = 48" not in py_brief["sampleBoundary"]

    ts_audit = epb.audit_executive_policy_brief(ts_brief)
    py_audit = epb.audit_executive_policy_brief(py_brief)
    assert ts_audit["passed"] is True, f"TS brief failed PY precision audit on {pack_key} -> {ts_audit}"
    assert py_audit["passed"] is True, f"PY brief failed PY precision audit on {pack_key} -> {py_audit}"


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_rehearsal_oral_integrity_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_rehearsal_10_of_10_oral_integrity_parity(pack_key: str, _topic: str) -> None:
    snap = _load_wave42_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    ts_rehearsal = entry["tsRehearsal"]
    py_rehearsal = drr.build_defense_rehearsal_pack(entry["report"], entry["design"])

    assert ts_rehearsal["scriptIntegrity"]["passed"] is True
    assert py_rehearsal["scriptIntegrity"]["passed"] is True
    assert ts_rehearsal["scriptIntegrity"]["cleanSlideCount"] == py_rehearsal["scriptIntegrity"]["cleanSlideCount"] == 10
    assert ts_rehearsal["pacingSummary"]["comfortSlideCount"] == py_rehearsal["pacingSummary"]["comfortSlideCount"] == 10

    ts_audit = drr.audit_defense_rehearsal_pack(ts_rehearsal)
    py_audit = drr.audit_defense_rehearsal_pack(py_rehearsal)
    assert ts_audit["passed"] is True, f"TS rehearsal failed PY audit on {pack_key} -> {ts_audit}"
    assert py_audit["passed"] is True, f"PY rehearsal failed PY audit on {pack_key} -> {py_audit}"


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_triangulation_appendix_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_triangulation_appendix_parity(pack_key: str, _topic: str) -> None:
    snap = _load_wave42_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    ts_tri = entry["tsTriCheck"]
    py_split = sbr.split_report_main_and_appendix_sections(entry["withTriAppendix"])
    py_tri = py_split["triangulationCheck"]

    assert ts_tri["passed"] is True
    assert py_tri["passed"] is True
    assert ts_tri["appendixSectionPresent"] is True
    assert py_tri["appendixSectionPresent"] is True
    assert ts_tri["routedToStandaloneAppendix"] is True
    assert py_tri["routedToStandaloneAppendix"] is True


@pytest.mark.parametrize(
    "slide_idx",
    list(range(10)),
    ids=[f"flagship_slide_oral_check_{i + 1:02d}" for i in range(10)],
)
def test_flagship_elderly_meal_per_slide_oral_script_integrity_ts_and_py(slide_idx: int) -> None:
    snap = _load_wave42_ts_parity_snapshot()
    entry = snap["flagship"]["elderly_meal"]
    ts_slide_chk = entry["tsRehearsal"]["scriptIntegrity"]["slideChecks"][slide_idx]
    py_pack = drr.build_defense_rehearsal_pack(entry["report"], entry["design"])
    py_slide_chk = py_pack["scriptIntegrity"]["slideChecks"][slide_idx]

    assert ts_slide_chk["slideIndex"] == py_slide_chk["slideIndex"] == slide_idx + 1
    assert ts_slide_chk["passed"] is True
    assert py_slide_chk["passed"] is True
    assert ts_slide_chk["zeroDuplicateSentences"] is True
    assert py_slide_chk["zeroDuplicateSentences"] is True
    assert ts_slide_chk["zeroTruncatedTokens"] is True
    assert py_slide_chk["zeroTruncatedTokens"] is True
    assert ts_slide_chk["balancedDelimiters"] is True
    assert py_slide_chk["balancedDelimiters"] is True


@pytest.mark.parametrize(
    ("input_kind", "sample_input", "expected_pass"),
    [
        (
            "raw_string_clean_triangulation",
            "通过半结构化访谈与三级编码（Cohen's κ = 0.83）将主轴范畴 A1 映射至量表构念与回归路径。",
            True,
        ),
        (
            "raw_string_orphan_interview",
            "开展深度访谈与开放式编码，记录受访者日常就餐感受。",
            False,
        ),
        (
            "section_list_with_standalone_appendix",
            [sbr.build_mixed_triangulation_appendix_section(topic="智慧课堂学习调查", cohen_kappa=0.81)],
            True,
        ),
        (
            "single_appendix_section_dict",
            sbr.build_mixed_triangulation_appendix_section(topic="县域即时零售调查", cohen_kappa=0.88),
            True,
        ),
        (
            "none_input_graceful_clean",
            None,
            True,
        ),
        (
            "empty_dict_graceful_clean",
            {},
            True,
        ),
        (
            "collaborative_brief_helper_clean",
            "collab_brief",
            True,
        ),
        (
            "collaborative_rehearsal_helper_clean",
            "collab_rehearsal",
            True,
        ),
    ],
)
def test_triangulation_input_polymorphism_and_bundle_collab_helpers(
    input_kind: str,
    sample_input: Any,
    expected_pass: bool,
) -> None:
    assert input_kind
    if sample_input == "collab_brief":
        b = sbr.build_bundle_executive_policy_brief(_make_wave42_report_with_pilot_and_models())
        assert epb.audit_executive_policy_brief(b)["passed"] is expected_pass
        return
    if sample_input == "collab_rehearsal":
        p = sbr.build_bundle_defense_rehearsal_pack(_make_wave42_report_with_pilot_and_models())
        assert drr.audit_defense_rehearsal_pack(p)["passed"] is expected_pass
        return
    res = sbr.audit_mixed_triangulation_appendix(sample_input)
    assert res["passed"] is expected_pass
