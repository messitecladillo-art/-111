"""Unit & architecture-compliance tests for EVI-X offline Award Corpus RAG & Neural Model Presets."""
from __future__ import annotations

import json
from pathlib import Path
import sqlite3

import numpy as np
import pytest

from multi_agent.award_corpus_rag import (
    AWARD_RAG_SCHEMA_VERSION,
    AwardCorpusRetriever,
    format_rag_context_for_prompt,
)
from multi_agent.neural_model_presets import (
    EVIX_NEURAL_MODEL_PRESETS,
    build_compatible_service_config,
    list_neural_model_presets,
    load_silicon_calibration_profile,
)


def _create_fixture_rag(tmp_path: Path) -> tuple[Path, Path]:
    db_path = tmp_path / "evix_corpus_index_max.sqlite"
    emb_path = tmp_path / "evix_embeddings_max_fp16.npz"
    conn = sqlite3.connect(str(db_path))
    cur = conn.cursor()
    cur.execute("CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT);")
    cur.execute(
        """
        CREATE TABLE chunks (
            idx INTEGER PRIMARY KEY, chunk_id TEXT UNIQUE NOT NULL, source_type TEXT NOT NULL,
            doc_id TEXT NOT NULL, title TEXT NOT NULL, sector TEXT, year_hint TEXT, award_hint TEXT,
            methods_json TEXT, jury_score REAL, preflight_score REAL, reuse_safety TEXT NOT NULL,
            content TEXT NOT NULL
        );
        """
    )
    cur.execute("CREATE VIRTUAL TABLE chunks_fts USING fts5(chunk_id UNINDEXED, title, sector, methods_json, content, tokenize='unicode61');")
    cur.executemany(
        "INSERT INTO metadata VALUES (?, ?)",
        [("schema_version", "evix_corpus_rag_max_v2"), ("embed_dim", "4"), ("num_chunks", "3")],
    )
    rows = [
        (
            0, "rep_01::L1_blueprint", "award_report_blueprint", "rep_01",
            "武汉市银发群体智能穿戴适老化改造调查研究", "银发健康", "2025", "国一",
            json.dumps(["信效度检验", "结构方程SEM", "KANO模型"], ensure_ascii=False),
            93.0, 98.0, "pattern_reference_only",
            "标题：武汉市银发群体智能穿戴适老化改造。多阶段分层PPS抽样（Deff=1.35），采用结构方程SEM与KANO模型识别关键痛点。",
        ),
        (
            1, "rep_02::L1_blueprint", "award_report_blueprint", "rep_02",
            "成都市生态文旅夜经济消费意愿实证分析", "文旅消费", "2024", "国一",
            json.dumps(["信效度检验", "K-Means聚类", "二元Logistic"], ensure_ascii=False),
            91.0, 96.0, "pattern_reference_only",
            "标题：成都市生态文旅夜经济消费意愿。采用K-Means分群画像与二元Logistic回归分析复购意愿影响因素。",
        ),
        (
            2, "q_01::L1_questionnaire", "questionnaire_blueprint", "q_01",
            "银发智能手表适老化量表问卷.docx", "银发健康", "", "",
            json.dumps(["感知易用性", "健康焦虑", "支付意愿"], ensure_ascii=False),
            None, None, "deidentified_construct_pattern_only",
            "问卷行业：银发健康。包含甄别题、5点Likert量表与KANO正反配对题项。",
        ),
    ]
    for r in rows:
        cur.execute("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", r)
        cur.execute("INSERT INTO chunks_fts VALUES (?, ?, ?, ?, ?)", (r[1], r[4], r[5], r[8], r[12]))
    conn.commit()
    conn.close()

    vecs = np.array([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.8, 0.6, 0.0, 0.0]], dtype=np.float16)
    np.savez_compressed(emb_path, chunk_ids=np.array([r[1] for r in rows]), embeddings=vecs)
    return db_path, emb_path


def test_award_corpus_hybrid_search_and_provenance(tmp_path: Path):
    db_path, emb_path = _create_fixture_rag(tmp_path)
    retriever = AwardCorpusRetriever(db_path, emb_path)
    assert retriever.metadata()["schema_version"] == "evix_corpus_rag_max_v2"

    # Lexical + dense RRF query targeting silver-hair SEM + KANO
    hits = retriever.search(
        "银发智能穿戴 结构方程SEM KANO",
        source_prefix="award_report_blueprint",
        query_embedding=[1.0, 0.0, 0.0, 0.0],
        top_k=2,
    )
    assert len(hits) >= 1
    assert hits[0].doc_id == "rep_01"
    d = hits[0].to_dict()
    assert d["verbatimCopyForbidden"] is True
    assert d["reuseSafety"] == "pattern_reference_only"
    assert "结构方程SEM" in d["methods"]

    prompt_block = format_rag_context_for_prompt(hits)
    assert "严禁照抄原文与数据" in prompt_block
    assert "rep_01" in prompt_block


def test_method_cooccurrence_ledger(tmp_path: Path):
    db_path, _ = _create_fixture_rag(tmp_path)
    retriever = AwardCorpusRetriever(db_path)
    summary = retriever.summarize_method_cooccurrence()
    assert summary["schema"] == AWARD_RAG_SCHEMA_VERSION
    assert summary["evidenceBaseReports"] == 2
    top_names = {m["method"]: m["count"] for m in summary["topMethods"]}
    assert top_names["信效度检验"] == 2


def test_neural_presets_and_silicon_calibration_loader(tmp_path: Path):
    all_presets = list_neural_model_presets()
    assert len(all_presets) == len(EVIX_NEURAL_MODEL_PRESETS) >= 12
    preset_ids = {p["presetId"] for p in all_presets}
    assert {
        "evix-core-14b-flagship",
        "evix-critic-v2-14b-grpo",
        "evix-writer-v3-14b-grpo",
        "evix-humanizer-14b-grpo",
        "evix-silicon-14b",
        "evix-judge-32b",
        "evix-reranker-v2-m3",
        "evix-aigc-detector",
    } <= preset_ids

    core = next(p for p in all_presets if p["presetId"] == "evix-core-14b-flagship")
    assert core["verifiedBenchmarks"]["taskA_needleCriticF1"] == pytest.approx(0.9948)
    assert core["verifiedBenchmarks"]["taskD_defectExcisionRate"] == pytest.approx(0.9600)
    assert core["verifiedBenchmarks"]["taskD_hallucinatedDecPerPara"] == pytest.approx(0.02)

    reviewer_presets = list_neural_model_presets("reviewer_agent")
    assert all(p["roleBinding"] == "reviewer_agent" for p in reviewer_presets)

    hum_cfg = build_compatible_service_config("evix-humanizer-14b-grpo", "https://vllm.example.com/v1")
    assert hum_cfg["model"] == "evix-humanizer-14b"
    assert hum_cfg["roleBinding"] == "writing_agent"

    w3_cfg = build_compatible_service_config("evix-writer-v3-14b-grpo", "https://vllm.example.com/v1")
    assert w3_cfg["model"] == "evix-writer-v3-14b"
    assert w3_cfg["roleBinding"] == "writing_agent"

    c2_cfg = build_compatible_service_config("evix-critic-v2-14b-grpo", "https://vllm.example.com/v1/")
    assert c2_cfg["provider"] == "compatible"
    assert c2_cfg["baseUrl"] == "https://vllm.example.com/v1"
    assert c2_cfg["model"] == "evix-critic-v2-14b"

    cfg = build_compatible_service_config("evix-critic-14b-grpo", "https://vllm.example.com/v1/")
    assert cfg["provider"] == "compatible"
    assert cfg["baseUrl"] == "https://vllm.example.com/v1"
    assert cfg["model"] == "evix-critic-14b"

    with pytest.raises(ValueError):
        build_compatible_service_config("evix-critic-14b-grpo", "http://127.0.0.1:8000/v1")

    cal_file = tmp_path / "silicon_calibration_config.json"
    cal_file.write_text(
        json.dumps({
            "recommended_profile": {"model_id": "Qwen/Qwen2.5-14B-Instruct", "prompt_mode": "calibrated", "temperature": 0.8},
            "provenance_notice": "Simulated only.",
        }),
        encoding="utf-8",
    )
    loaded = load_silicon_calibration_profile(cal_file)
    assert loaded["calibrated"] is True
    assert loaded["recommendedProfile"]["temperature"] == 0.8
    assert "Simulated" in loaded["provenanceNotice"]
