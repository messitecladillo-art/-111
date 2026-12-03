"""CI-BE-85: 赛区防撞车 DPP 结构指纹引擎、国奖异构骨架采样器与多样性路由守卫。

覆盖契约：
1. 六大母型（M1..M6）多信号语义路由、双音节复合词尾保护与六大异质科学剧情核匹配；
2. 专属模型链严格收敛在 4 至 5 个高契合模型，多态问卷（24..38 题、不等长潜变量切分、领域混杂项、可选题块、双模式质控）与 6/7/8 章张力目录拓扑；
3. 对称正定余弦—汉明核（SPD Cosine-Hamming Kernel）Cholesky 对数行列式恒等式、Schur 补边际增益及同校 10 队同题零撞车排斥；
4. 联动 ``multi_agent.award_corpus_rag`` 真实 SQLite FTS5 多年度跨年份检索与离线目录双模运行，100% 零原文句子复制；
5. ``POST /api/topics/diversity-plan`` 访客同源与登录会话双模式安全门禁（CSRF / Origin / Content-Type / 畸形载荷纯中文拦截）；
6. 源码纯 LF、无 BOM、零禁用方头括号、零十六进制井号色值与零内部技术黑话守卫。
"""
from __future__ import annotations

import ast
from datetime import timedelta
import json
import math
from pathlib import Path
import re
import sqlite3

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.pool import StaticPool

from evix_api.app import create_app
from infrastructure.database.models import Base, Session as DbSessionModel, User, now
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent.study_diversity import (
    ACADEMIC_PALETTES,
    OPTIONAL_QUESTIONNAIRE_MODULES,
    PLOT_KERNEL_IDS,
    SIGNATURE_AND_SPECIALTY_MODEL_IDS,
    STUDY_ARCHETYPE_IDS,
    STUDY_DIVERSITY_SCHEMA,
    StudyDiversityPlanner,
    build_dpp_kernel_matrix,
    build_study_diversity_plan,
    cholesky_decompose_spd,
    compute_axis_hamming_metrics,
    compute_cosine_similarity,
    compute_dpp_similarity_kernel,
    compute_logdet_spd,
    extract_topic_subject,
    normalize_fingerprint_record,
    route_study_archetype,
    sample_award_corpus_skeletons,
)

BACKEND_ROOT = Path(__file__).resolve().parents[1]
SRC_STUDY_DIVERSITY = BACKEND_ROOT / "src" / "multi_agent" / "study_diversity.py"
SRC_TOPICS_ROUTE = BACKEND_ROOT / "src" / "evix_api" / "routes" / "topics.py"
SELF_TEST_FILE = Path(__file__).resolve()

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
USER_ID = "77777777-7777-4777-8777-777777777777"

_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")


# ---------------------------------------------------------------------------
# Group 1: 六大研究母型多信号路由与双音节词尾保护（14 项）
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("topic", "expected_archetype"),
    [
        ("新中式现制茶饮控糖标签认知与青年消费者复购溢价意愿调查", "M1_consumer_funnel"),
        ("宠物功能性主粮配方溯源认知与养宠人群品牌复购转化调查", "M1_consumer_funnel"),
        ("杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查", "M2_policy_public_service"),
        ("普惠托育机构社区可及性与双职工家庭入托获得感调查", "M2_policy_public_service"),
        ("即时配送平台派单规则下骑手与餐饮商户双边协同治理调查", "M3_bgc_dual_stakeholder"),
        ("苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究", "M4_spatial_tourism"),
        ("江南古镇非遗历史街区夜间漫游体验与异地游客重游意愿调查", "M4_spatial_tourism"),
        ("武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究", "M5_digital_ai_retention"),
        ("社交媒体热议下高校毕业生县域返乡就业心态与现实择业落差调查", "M6_opinion_triangulation"),
    ],
)
def test_multi_signal_archetype_routing_across_all_six_archetypes(topic: str, expected_archetype: str):
    routed = route_study_archetype(topic)
    assert routed["primaryArchetype"] == expected_archetype
    assert routed["activeSignalDimensions"] >= 2
    assert routed["multiSignalAligned"] is True
    assert set(routed["rankedArchetypes"]) == set(STUDY_ARCHETYPE_IDS)


def test_medical_ai_health_topic_routes_to_m5_never_campus_or_opinion():
    routed = route_study_archetype("三甲医院门诊患者智能问诊与生成式健康咨询隐私顾虑及信任校准调查")
    assert routed["primaryArchetype"] == "M5_digital_ai_retention"
    assert routed["scores"]["M5_digital_ai_retention"] > routed["scores"]["M6_opinion_triangulation"]


@pytest.mark.parametrize(
    ("raw_topic", "must_preserve_word"),
    [
        ("杭州市上城区社区食堂老年助餐与慢病适配可持续机制调查", "慢病适配"),
        ("老旧小区加装电梯与社区无障碍通行保障实证调查报告", "无障碍"),
        ("金鸡湖半程马拉松异地跑者赛后文旅消费转化路径研究", "消费转化"),
        ("生成式人工智能健康咨询采纳边界与医患信任校准研究", "健康咨询"),
        ("杭州市上城区与拱墅区社区老年食堂助餐服务及慢病适配可持续机制调查", "助餐服务"),
    ],
)
def test_extract_topic_subject_preserves_complete_disyllabic_compounds(
    raw_topic: str, must_preserve_word: str
):
    subj = extract_topic_subject(raw_topic)
    assert 4 <= len(subj) <= 22
    assert must_preserve_word in subj
    assert not _FORBIDDEN_BRACKET_RE.search(subj)


# ---------------------------------------------------------------------------
# Group 2: 六大科学剧情核、4-5 模型聚焦上限、多态问卷与 6/7/8 章拓扑（12 项）
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("kernel_id", PLOT_KERNEL_IDS)
def test_all_six_scientific_plot_kernels_compile_valid_focused_plans(kernel_id: str):
    plan = build_study_diversity_plan(
        "城市社区公共助餐与适老服务可持续运营调查",
        preferred_plot_kernel=kernel_id,
    )
    assert plan["schema"] == STUDY_DIVERSITY_SCHEMA
    assert plan["plotKernel"] == kernel_id
    assert plan["plotKernelMeta"]["kernelId"] == kernel_id
    model_ids = plan["recommendedModelIds"]
    assert 4 <= len(model_ids) <= 5
    assert len(set(model_ids)) == len(model_ids)
    assert all(mid in SIGNATURE_AND_SPECIALTY_MODEL_IDS for mid in model_ids)
    assert len(plan["recommendedModels"]) == len(model_ids)


@pytest.mark.parametrize("arch_id", STUDY_ARCHETYPE_IDS)
def test_polymorphic_questionnaire_and_chapter_topology_invariants_per_archetype(arch_id: str):
    plan = build_study_diversity_plan(
        "居民服务体验与持续参与行为调查",
        preferred_archetype=arch_id,
    )
    assert plan["archetype"] == arch_id
    assert plan["archetypeId"] == arch_id

    topo = plan["chapterTopology"]
    assert topo["chapterCount"] in (6, 7, 8)
    assert topo["banDecorativeSummaryCards"] is True
    assert len(topo["chapters"]) == topo["chapterCount"]
    for ch in topo["chapters"]:
        assert plan["topicSubject"] in ch["title"]
        assert not _FORBIDDEN_BRACKET_RE.search(ch["title"])

    qspec = plan["questionnaireSpec"]
    assert 24 <= qspec["totalQuestionCount"] <= 38
    splits = qspec["constructItemSplits"]
    assert len(splits) in (3, 4)
    assert len(set(splits)) >= 2, f"Construct splits must be unequal, got {splits}"
    assert splits != [3, 3, 3] and splits != [3, 3, 3, 3]
    assert qspec["isUnequalConstructSplit"] is True
    assert len(qspec["confounders"]) >= 4
    assert 1 <= len(qspec["optionalModules"]) <= 2
    assert all(m in OPTIONAL_QUESTIONNAIRE_MODULES for m in qspec["optionalModules"])
    assert 12 <= qspec["attentionCheck"]["insertAtQuestionNo"] <= 24
    assert qspec["attentionCheck"]["mode"] in ("directed_choice", "reverse_consistency_pair")


# ---------------------------------------------------------------------------
# Group 3: DPP 正定核矩阵数学恒等式与同校多队零撞模排斥测试（10 项）
# ---------------------------------------------------------------------------


def test_dpp_kernel_matrix_is_symmetric_positive_definite_and_obeys_hadamard_bound():
    planner = StudyDiversityPlanner()
    cohort = planner.plan_cohort(
        [
            "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查",
            "武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究",
            "苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究",
            "新中式现制茶饮控糖标签认知与青年复购溢价意愿调查",
            "即时配送平台派单规则下骑手与餐饮商户双边协同治理调查",
        ]
    )
    norms = [normalize_fingerprint_record(p.structure_fingerprint) for p in cohort]
    qualities = [1.2, 1.5, 0.9, 1.35, 1.1]
    mat = build_dpp_kernel_matrix(norms, qualities=qualities)

    assert len(mat) == 5
    for i in range(5):
        assert math.isclose(mat[i][i], qualities[i] ** 2, rel_tol=1e-9)
        assert math.isclose(compute_dpp_similarity_kernel(norms[i], norms[i]), 1.0, rel_tol=1e-9)
        for j in range(i + 1, 5):
            assert math.isclose(mat[i][j], mat[j][i], rel_tol=1e-12)
            assert 0.0 < compute_dpp_similarity_kernel(norms[i], norms[j]) < 1.0

    # 零微扰下严格正定 Cholesky 分解成功且满足 Hadamard 行列式上界
    chol = cholesky_decompose_spd(mat, jitter=0.0)
    logdet_val = compute_logdet_spd(mat, jitter=0.0)
    hadamard_upper = sum(math.log(mat[i][i]) for i in range(5))
    assert logdet_val < hadamard_upper - 1e-4
    # 验证 L_chol * L_chol^T 精确还原原核矩阵
    for i in range(5):
        for j in range(5):
            reconstructed = sum(chol[i][k] * chol[j][k] for k in range(min(i, j) + 1))
            assert math.isclose(reconstructed, mat[i][j], abs_tol=1e-9)


def test_conditional_dpp_schur_complement_matches_exact_logdet_difference():
    planner = StudyDiversityPlanner()
    first = planner.plan("杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查")
    second = planner.plan(
        "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查",
        existing_fingerprints=[first.structure_fingerprint],
    )
    diag = second.dpp_diagnostics
    n1 = normalize_fingerprint_record(first.structure_fingerprint)
    n2 = normalize_fingerprint_record(second.structure_fingerprint)

    jitter = 1e-6
    ld_base = compute_logdet_spd(build_dpp_kernel_matrix([n1]), jitter=jitter)
    ld_joint = compute_logdet_spd(build_dpp_kernel_matrix([n1, n2]), jitter=jitter)
    assert math.isclose(diag["baseSetLogDet"], ld_base, abs_tol=1e-5)
    assert math.isclose(diag["postSelectionLogDet"], ld_joint, abs_tol=1e-5)
    assert math.isclose(diag["pureVolumeLogDetDelta"], ld_joint - ld_base, abs_tol=1e-5)


def test_ten_same_campus_teams_on_identical_topic_have_zero_fingerprint_collisions():
    planner = StudyDiversityPlanner()
    same_topic = "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查"
    plans = planner.plan_cohort([same_topic] * 10, campus_scope="浙江赛区同校十队压测")

    fps = [p.structure_fingerprint for p in plans]
    assert len(set(fps)) == 10, "All 10 same-campus teams must receive distinct fingerprints"

    # 前 6 支同题队伍至少分散覆盖 >= 4 种科学剧情核、>= 4 套调色盘、>= 4 种潜变量切分
    first_six = plans[:6]
    assert len({p.plot_kernel for p in first_six}) >= 4
    assert len({p.palette_signature["paletteId"] for p in first_six}) >= 4
    assert len({tuple(p.questionnaire_spec["constructItemSplits"]) for p in first_six}) >= 4
    # 相邻队伍之间在七维结构轴上至少错开 >= 3 轴
    for idx in range(1, 6):
        axis_dist, _ = compute_axis_hamming_metrics(
            normalize_fingerprint_record(plans[idx].structure_fingerprint),
            normalize_fingerprint_record(plans[idx - 1].structure_fingerprint),
        )
        assert axis_dist >= 3


def test_existing_fingerprints_accepts_shorthand_strings_opaque_hashes_and_dicts():
    planner = StudyDiversityPlanner()
    base = planner.plan("苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究")
    base_dict = base.to_dict()
    shorthand = f"{base.archetype_id}:{base.plot_kernel}:C{base.chapter_topology['chapterCount']}:4-3-4-4"
    opaque_hash = "campus-2026-team-alpha-9f81c2"

    next_plan = planner.plan(
        "苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究",
        existing_fingerprints=[base_dict, shorthand, opaque_hash],
    )
    assert next_plan.structure_fingerprint != base.structure_fingerprint
    assert next_plan.dpp_diagnostics["existingCount"] == 3
    assert next_plan.dpp_diagnostics["minAxisHammingDistance"] >= 3


def test_three_flagship_competition_packs_diverge_across_archetypes_kernels_and_palettes():
    planner = StudyDiversityPlanner()
    topics = [
        "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查",
        "武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究",
        "苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究",
    ]
    cohort = planner.plan_cohort(topics, campus_scope="国赛三套样板同场校验")
    archetypes = [p.archetype_id for p in cohort]
    kernels = [p.plot_kernel for p in cohort]
    palettes = [p.palette_signature["paletteId"] for p in cohort]

    assert archetypes == [
        "M2_policy_public_service",
        "M5_digital_ai_retention",
        "M4_spatial_tourism",
    ]
    assert len(set(kernels)) == 3
    assert len(set(palettes)) == 3
    # 校验各自杀手锏模型精确落位
    assert "van_westendorp_psm" in cohort[0].recommended_model_ids
    assert "subsidy_break_even" in cohort[0].recommended_model_ids
    assert "conjoint_wtp" in cohort[1].recommended_model_ids
    assert "ram_sem" in cohort[1].recommended_model_ids
    assert "two_part_hurdle_spend" in cohort[2].recommended_model_ids


def test_cosine_similarity_and_palette_swatches_are_bounded_and_rgb_clean():
    n_a = normalize_fingerprint_record("M2_policy_public_service:supply_demand_mismatch:C7:4-3-4-4")
    n_b = normalize_fingerprint_record("M4_spatial_tourism:two_stage_hurdle_split:C6:5-3-4-3")
    cos_ab = compute_cosine_similarity(n_a, n_b)
    assert -1.0 <= cos_ab < 0.85
    for pal in ACADEMIC_PALETTES:
        for key in ("primaryRgb", "secondaryRgb", "neutralInkRgb", "surfaceTintRgb"):
            assert pal[key].startswith("rgb(")
            assert not _HEX_COLOR_RE.search(pal[key])


def test_planner_rejects_blank_topic_and_invalid_preferences():
    planner = StudyDiversityPlanner()
    with pytest.raises(ValueError):
        planner.plan(" ")
    with pytest.raises(ValueError):
        planner.plan("社区养老服务调查", preferred_archetype="M9_invalid")
    with pytest.raises(ValueError):
        planner.plan("社区养老服务调查", preferred_plot_kernel="unknown_kernel")


def test_candidate_overflow_fallback_still_produces_valid_plan_under_heavy_saturation():
    planner = StudyDiversityPlanner()
    saturated = planner.plan_cohort(["新中式茶饮青年消费转化调查"] * 28)
    assert len({p.structure_fingerprint for p in saturated}) == 28


# ---------------------------------------------------------------------------
# Group 4: 国奖语料库 SQLite FTS5 多年度跨年份检索与零原句复制验证（8 项）
# ---------------------------------------------------------------------------


def _build_temp_award_corpus_sqlite(db_path: Path) -> list[str]:
    """创建与 multi_agent.award_corpus_rag 完全同构的临时 SQLite FTS5 语料索引并返回敏感原句列表。"""
    verbatim_sentences = [
        "本研究在江岸区七个街道共发放正式问卷六百八十份并回收有效问卷六百一十二份。",
        "老年人对一荤两素社区助餐套餐的最高心理承受上限集中在十二点五元附近。",
        "二阶段栏杆回归显示跨省跑者过夜驻留概率较省内当日往返群体高出三十四个百分点。",
        "对三甲医院临床主治医师的半结构化访谈表明无指南出处标注的回复存在显著误导隐患。",
    ]
    conn = sqlite3.connect(str(db_path))
    try:
        conn.executescript(
            """
            CREATE TABLE metadata (
                key TEXT PRIMARY KEY,
                value TEXT
            );
            CREATE TABLE chunks (
                chunk_id TEXT PRIMARY KEY,
                source_type TEXT,
                doc_id TEXT,
                title TEXT,
                sector TEXT,
                year_hint TEXT,
                award_hint TEXT,
                methods_json TEXT,
                jury_score REAL,
                preflight_score REAL,
                reuse_safety TEXT,
                content TEXT
            );
            CREATE VIRTUAL TABLE chunks_fts USING fts5(chunk_id UNINDEXED, content);
            """
        )
        conn.execute("INSERT INTO metadata VALUES ('schema', 'EvixAwardCorpusRAG/v1')")

        chunks = [
            (
                "CH-1",
                "award_report_blueprint",
                "DOC-2025-01",
                "江岸区社区老年助餐服务财政补贴可持续调查原稿标题勿抄",
                "民生养老",
                "2025",
                "全国一等奖",
                '["SEM", "IPA", "DID_PSM"]',
                94.5,
                96.0,
                "pattern_reference_only",
                "社区 老年 公共服务 分层抽样 民生 画像 建议。" + verbatim_sentences[0] + verbatim_sentences[1],
            ),
            (
                "CH-2",
                "award_report_blueprint",
                "DOC-2024-02",
                "社区公共养老食堂价格心理接受度调查原稿标题勿抄",
                "公共服务",
                "2024",
                "全国一等奖",
                '["Conjoint", "Logit", "CFA"]',
                92.0,
                95.0,
                "pattern_reference_only",
                "社区 老年 公共服务 补贴 养老 抽样 闭环。" + verbatim_sentences[2],
            ),
            (
                "CH-3",
                "award_report_blueprint",
                "DOC-2024-03",
                "同年重复获奖样本用于测试跨年份去重原稿标题勿抄",
                "社区治理",
                "2024",
                "全国二等奖",
                '["OLS", "IPA"]',
                88.5,
                92.0,
                "pattern_reference_only",
                "社区 公共服务 满意度 养老 民生 建议。" + verbatim_sentences[3],
            ),
            (
                "CH-4",
                "award_report_blueprint",
                "DOC-2022-04",
                "基层民生服务多阶段分层抽样与获得感评估原稿标题勿抄",
                "民生政策",
                "2022",
                "全国一等奖",
                '["Cluster", "SEM", "KANO"]',
                91.0,
                94.0,
                "pattern_reference_only",
                "社区 老年 民生 公共服务 满意度 需求 抽样 对策。" + verbatim_sentences[0],
            ),
        ]
        conn.executemany("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", chunks)
        for row in chunks:
            conn.execute("INSERT INTO chunks_fts VALUES (?, ?)", (row[0], row[11]))
        conn.commit()
    finally:
        conn.close()
    return verbatim_sentences


def test_sqlite_fts5_corpus_sampling_enforces_distinct_years_and_zero_verbatim_copy(tmp_path: Path):
    db_file = tmp_path / "award_corpus_test.sqlite"
    raw_sentences = _build_temp_award_corpus_sqlite(db_file)

    planner = StudyDiversityPlanner(corpus_db_path=db_file)
    plan = planner.plan("杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查", top_k_corpus=3)
    bps = plan.corpus_blueprints

    assert len(bps) == 3
    years = [bp["yearHint"] for bp in bps]
    assert len(set(years)) == 3, f"Expected 3 distinct years, got {years}"
    assert set(years) == {2025, 2024, 2022}

    serialized = json.dumps(bps, ensure_ascii=False)
    assert "原稿标题勿抄" not in serialized
    for sent in raw_sentences:
        assert sent not in serialized
        assert sent[:12] not in serialized

    for bp in bps:
        assert bp["sourceMode"] == "sqlite_fts5_corpus"
        assert bp["verbatimCopyForbidden"] is True
        assert bp["zeroVerbatimVerified"] is True
        assert bp["reuseSafety"] == "pattern_reference_only"
        assert len(bp["chapterCadenceBeats"]) >= 4


@pytest.mark.parametrize("arch_id", STUDY_ARCHETYPE_IDS)
def test_offline_curated_skeleton_fallback_returns_distinct_years_across_all_archetypes(
    tmp_path: Path, arch_id: str
):
    missing_db = tmp_path / "absent_corpus.sqlite"
    bps = sample_award_corpus_skeletons(arch_id, "离线环境骨架回退校验", top_k=3, corpus_db_path=missing_db)
    assert len(bps) == 3
    assert len({bp["yearHint"] for bp in bps}) == 3
    for bp in bps:
        assert bp["archetypeId"] == arch_id
        assert bp["sourceMode"] == "curated_empirical_archetype_catalog"
        assert bp["reuseSafety"] == "pattern_reference_only"
        assert bp["verbatimCopyForbidden"] is True
        assert bp["zeroVerbatimVerified"] is True
        assert not _FORBIDDEN_BRACKET_RE.search(json.dumps(bp, ensure_ascii=False))


def test_sample_award_corpus_skeletons_respects_top_k_two(tmp_path: Path):
    bps = sample_award_corpus_skeletons(
        "M4_spatial_tourism",
        "苏州马拉松文旅消费调查",
        top_k=2,
        corpus_db_path=tmp_path / "none.sqlite",
    )
    assert len(bps) == 2
    assert len({bp["yearHint"] for bp in bps}) == 2


# ---------------------------------------------------------------------------
# Group 5: POST /api/topics/diversity-plan 访客/登录双模路由与安全边界（12 项）
# ---------------------------------------------------------------------------


@pytest.fixture()
def diversity_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    def _on_connect(dbapi_conn, _rec):
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)

    settings = Settings(
        mode="local_test",
        database_url="postgresql+psycopg://evix_u:pw_test_85@127.0.0.1:55432/evix_db",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["researcher@example.test"],
        auth_secret="1a2b3c4d5e6f708192a3b4c5d6e7f809" * 2,
        keyring={"v1": "908f7e6d5c4b3a291807f6e5d4c3b2a1" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-div",
        preflight_temp_dir=tmp_path / "pf-div",
    )

    raw_cookie = "diversity-guard-session-cookie-012345"
    csrf_token = "diversity-guard-csrf-token"
    ts = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts)

    with engine.begin() as conn:
        conn.execute(User.__table__.insert().values(id=USER_ID, email="researcher@example.test", created_at=ts))
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=USER_ID,
                token_hash=keyed(settings, "session/v1", raw_cookie),
                csrf=csrf_token,
                expires_at=ts + timedelta(days=15),
                revoked_at=None,
            )
        )

    app = create_app(settings=settings, engine=engine)
    with TestClient(app, raise_server_exceptions=False) as guest_client, TestClient(
        app, raise_server_exceptions=False
    ) as authed_client:
        authed_client.cookies.set(settings.cookie_name, raw_cookie)
        yield {
            "guest": guest_client,
            "authed": authed_client,
            "csrf": csrf_token,
            "settings": settings,
        }
    engine.dispose()


def test_guest_same_origin_post_diversity_plan_succeeds_and_repels_prior_fingerprint(diversity_http_env):
    guest: TestClient = diversity_http_env["guest"]
    r1 = guest.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "topic": "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查",
            "campusScope": "华东赛区",
        },
    )
    assert r1.status_code == 200
    assert r1.headers.get("cache-control") == "no-store"
    body1 = r1.json()
    assert body1["authMode"] == "guest"
    assert body1["archetype"] == "M2_policy_public_service"
    assert 4 <= len(body1["recommendedModels"]) <= 5
    assert 2 <= len(body1["corpusBlueprints"]) <= 3

    r2 = guest.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN},
        json={
            "topic": "杭州市社区老年助餐服务供需适配与财政补贴可持续机制调查",
            "existingFingerprints": [body1["structureFingerprint"]],
            "topKCorpus": 2,
        },
    )
    assert r2.status_code == 200
    body2 = r2.json()
    assert body2["structureFingerprint"] != body1["structureFingerprint"]
    assert body2["dppDiagnostics"]["minAxisHammingDistance"] >= 3
    assert len(body2["corpusBlueprints"]) == 2


def test_authenticated_session_requires_csrf_and_succeeds_when_valid(diversity_http_env):
    authed: TestClient = diversity_http_env["authed"]
    csrf: str = diversity_http_env["csrf"]

    # 缺少 CSRF 头必须返回 403 csrf_required
    missing_csrf = authed.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN},
        json={"topic": "武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究"},
    )
    assert missing_csrf.status_code == 403
    assert missing_csrf.json()["error"]["code"] == "csrf_required"

    # 伪造 CSRF 头必须返回 403 csrf_required
    bad_csrf = authed.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": "forged-token"},
        json={"topic": "武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究"},
    )
    assert bad_csrf.status_code == 403
    assert bad_csrf.json()["error"]["code"] == "csrf_required"

    # 携带合法 Origin + CSRF 返回 200 且标记 authenticated
    ok = authed.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": csrf},
        json={"topic": "武汉市居民生成式人工智能健康咨询采纳边界与医患信任校准研究"},
    )
    assert ok.status_code == 200
    data = ok.json()
    assert data["authMode"] == "authenticated"
    assert data["archetype"] == "M5_digital_ai_retention"


@pytest.mark.parametrize(
    "bad_headers",
    [
        {},
        {"Origin": "https://evil.attacker.invalid"},
        {"Origin": TRUSTED_ORIGIN, "Referer": "https://evil.attacker.invalid/phish"},
        {"Origin": TRUSTED_ORIGIN, "Sec-Fetch-Site": "cross-site"},
    ],
)
def test_guest_cross_origin_requests_blocked_with_chinese_403(diversity_http_env, bad_headers: dict):
    guest: TestClient = diversity_http_env["guest"]
    res = guest.post(
        "/api/topics/diversity-plan",
        headers=bad_headers,
        json={"topic": "苏州马拉松赛事跑者城市空间体验与过夜文旅消费转化研究"},
    )
    assert res.status_code == 403
    err = res.json()["error"]
    assert err["code"] == "origin_forbidden"
    assert _CHINESE_CHAR_RE.search(err["message"])


@pytest.mark.parametrize(
    ("bad_payload", "expected_status"),
    [
        ({"topic": "a"}, 422),
        ({"topic": 12345}, 422),
        ({"topic": "社区老年助餐调查", "preferredArchetype": "M99"}, 422),
        ({"topic": "社区老年助餐调查", "preferredPlotKernel": "bad_kernel"}, 422),
        ({"topic": "社区老年助餐调查", "topKCorpus": True}, 422),
        ({"topic": "社区老年助餐调查", "topKCorpus": 9}, 422),
        ({"topic": "社区老年助餐调查", "existingFingerprints": "not-a-list"}, 422),
        ({"topic": "社区老年助餐调查", "unexpectedExtraField": 1}, 422),
    ],
)
def test_diversity_plan_endpoint_validates_malformed_inputs_with_clean_chinese_422(
    diversity_http_env, bad_payload: dict, expected_status: int
):
    guest: TestClient = diversity_http_env["guest"]
    res = guest.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN},
        json=bad_payload,
    )
    assert res.status_code == expected_status
    err = res.json()["error"]
    assert err["code"] == "invalid_input"
    assert _CHINESE_CHAR_RE.search(err["message"])
    assert not _FORBIDDEN_BRACKET_RE.search(err["message"])


def test_diversity_plan_endpoint_enforces_405_and_415_media_type_boundaries(diversity_http_env):
    guest: TestClient = diversity_http_env["guest"]
    r_get = guest.get("/api/topics/diversity-plan", headers={"Origin": TRUSTED_ORIGIN})
    assert r_get.status_code == 405

    r_media = guest.post(
        "/api/topics/diversity-plan",
        headers={"Origin": TRUSTED_ORIGIN, "Content-Type": "text/plain"},
        content=b'{"topic":"test"}',
    )
    assert r_media.status_code == 415
    assert r_media.json()["error"]["code"] == "unsupported_media_type"


# ---------------------------------------------------------------------------
# Group 6: 编码卫生、纯 LF 行尾、零禁用符号与零内部技术黑话守卫（4 项）
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("target_file", [SRC_STUDY_DIVERSITY, SRC_TOPICS_ROUTE, SELF_TEST_FILE])
def test_owned_files_enforce_utf8_no_bom_pure_lf_and_valid_ast(target_file: Path):
    raw = target_file.read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf"), f"UTF-8 BOM forbidden in {target_file.name}"
    assert b"\r\n" not in raw, f"CRLF line endings forbidden in {target_file.name}"
    text = raw.decode("utf-8")
    tree = ast.parse(text, filename=str(target_file))
    assert len(tree.body) >= 3


def test_owned_source_files_contain_zero_forbidden_brackets_hex_colors_or_internal_jargon():
    banned_jargon = (
        "Re" + "Act",
        "Epistemic" + "Graph",
        "BY" + "OK",
        "Ben" + "to",
        "算" + "子",
        "沙" + "盒",
        "大模" + "型",
        "提示" + "词",
        "兜" + "底",
    )
    for src_path in (SRC_STUDY_DIVERSITY, SRC_TOPICS_ROUTE):
        content = src_path.read_text(encoding="utf-8")
        assert not _FORBIDDEN_BRACKET_RE.search(content), f"Forbidden brackets in {src_path.name}"
        assert not _HEX_COLOR_RE.search(content), f"Raw hex color literal in {src_path.name}"
        assert "p=0.000" not in content and "p = 0.000" not in content
        for token in banned_jargon:
            assert token not in content, f"Banned internal jargon {token!r} found in {src_path.name}"
