"""Comprehensive tests for the EviX standard MCP server (7 tools, path guard, stdio subprocess, and HTTP bridge)."""
from __future__ import annotations

import csv
from datetime import timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
from typing import Any

from fastapi.testclient import TestClient
import pytest
import sqlalchemy as sa
from sqlalchemy import create_engine, event
from sqlalchemy.dialects.sqlite.base import DATETIME as SqDateTime
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from evix_mcp.server import handle_jsonrpc_message
from infrastructure.database.models import Base
from infrastructure.settings import Settings
from multi_agent.agents.writing_agent.tools import latex as latex_tools

ORIGIN = "http://localhost:3180"
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_BANNED_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|RunLease|BYOK|Bento|Atypica|DAG)\b|\u6c99\u76d2|\u7b97\u5b50|\u8ba4\u77e5\u56fe\u8c31",
    re.IGNORECASE,
)


class _AwareSqDateTime(SqDateTime):
    def result_processor(self, dialect: Any, coltype: Any):
        base = super().result_processor(dialect, coltype)

        def _process(value: Any) -> Any:
            parsed = base(value) if base else value
            if parsed is not None and getattr(parsed, "tzinfo", None) is None:
                return parsed.replace(tzinfo=timezone.utc)
            return parsed

        return _process


class _PgCompatCursor(sqlite3.Cursor):
    def execute(self, sql: str, parameters: Any = ()):
        if isinstance(sql, str) and sql.lstrip().upper().startswith("SET LOCAL "):
            return super().execute("SELECT 1")
        return super().execute(sql, parameters)


class _PgCompatConnection(sqlite3.Connection):
    def cursor(self, factory: Any = _PgCompatCursor):
        return super().cursor(factory)


def _build_sqlite_engine():
    engine = create_engine(
        "sqlite://",
        creator=lambda: sqlite3.connect(":memory:", check_same_thread=False, factory=_PgCompatConnection),
        poolclass=StaticPool,
    )
    engine.dialect.colspecs = {**engine.dialect.colspecs, sa.DateTime: _AwareSqDateTime}

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn: Any, _record: Any) -> None:
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _local: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _key: 1)

    Base.metadata.create_all(engine)
    return engine


def _make_local_settings(tmp_path: Path) -> Settings:
    return Settings(
        mode="local_test",
        database_url="postgresql+psycopg://unused:synthetic@127.0.0.1:55432/evix_p0_test",
        allowed_origins=[ORIGIN],
        invited_emails=["mcp_user@example.test"],
        auth_secret=secrets.token_hex(32),
        keyring={"v1": secrets.token_hex(32)},
        mail_mode="fixture",
        provider_mode="fixture",
        mailbox_dir=tmp_path / "mailbox",
        sav_temp_dir=tmp_path / "sav",
        preflight_temp_dir=tmp_path / "preflight",
        object_store_dir=tmp_path / "object-store",
    )


def _sample_editor_snapshot() -> dict[str, Any]:
    return {
        "version": 1,
        "title": "社区助餐服务满意度与持续意愿实证调查",
        "subtitle": "基于多阶段分层抽样的实证研究报告",
        "accent": "teal",
        "report": [
            {
                "id": "abstract",
                "title": "摘要",
                "body": "本研究围绕社区助餐服务满意度开展调查，最终有效总样本量为 420 份。结果显示，餐品质量与配送便利性显著正向预测持续使用意愿（p < 0.0001）。",
                "source": "",
            },
            {
                "id": "ch1-intro",
                "title": "一、绪论与研究背景",
                "body": "随着老龄化程度加深，社区助餐服务已成为基层民生保障的重要组成部分，详见表 1-1。",
                "source": "",
            },
            {
                "id": "ch2-design",
                "title": "二、问卷与抽样设计",
                "body": "调查采用多阶段分层抽样方法，通过四阶数据清洗最终回收有效问卷 420 份。",
                "source": "",
            },
            {
                "id": "ch3-model",
                "title": "三、实证统计与模型结果",
                "body": "| 变量 | 系数 | 标准误 |\n| --- | --- | --- |\n| 餐品质量 | 0.482 | 0.061 |\n| 配送便利性 | 0.315 | 0.054 |\n\n回归结果如表 3-1 所示，模型拟合表现稳健。",
                "source": "",
            },
            {
                "id": "ch4-action",
                "title": "四、研究结论与对策建议",
                "body": "建议社区食堂优先提升餐品营养搭配与送餐准点率，并建立分层补贴机制。",
                "source": "",
            },
        ],
        "slides": [
            {"id": "s1", "title": "社区助餐满意度调查", "body": "核心结论与对策", "aside": "", "notes": "开场陈述", "layout": "cover"},
        ],
        "references": [
            {"id": "ref-1", "citation": "国家统计局. 中国统计年鉴2025[M]. 北京: 中国统计出版社, 2025."},
        ],
        "reportFormat": {
            "edition": "第十七届",
            "group": "本科组",
            "region": "华东地区",
            "track": "自由选题",
            "stage": "省赛",
            "profileId": "btbu-17-report-layout-v1",
            "options": {"part": "main", "includeCover": True, "includeToc": True, "firstLineChars": 2, "numberPages": True},
        },
    }


def _write_qc_fixture_csv(path: Path) -> None:
    headers = ["respondent_id", "duration_seconds", "q1", "q2", "q3", "q4", "q5", "attention_check"]
    rows: list[list[Any]] = [
        # 2 speeders (< 90s)
        ["R01", 32, 4, 3, 5, 4, 3, 4],
        ["R02", 75, 2, 4, 3, 5, 4, 4],
        # 2 straightliners (SD == 0 across q1..q5)
        ["R03", 145, 3, 3, 3, 3, 3, 4],
        ["R04", 210, 5, 5, 5, 5, 5, 4],
        # 2 attention-check failures (expected 4)
        ["R05", 160, 4, 5, 3, 4, 5, 2],
        ["R06", 185, 2, 3, 4, 2, 3, 1],
    ]
    # 16 valid rows with varied composite means to support Runs Test
    pattern = [
        (5, 4, 5, 4, 5),
        (2, 3, 2, 3, 2),
        (4, 5, 4, 5, 4),
        (2, 2, 3, 2, 3),
        (5, 5, 4, 4, 5),
        (3, 2, 3, 2, 2),
        (4, 4, 5, 4, 4),
        (2, 3, 2, 2, 3),
        (5, 4, 5, 5, 4),
        (3, 2, 2, 3, 2),
        (4, 5, 4, 4, 5),
        (2, 3, 3, 2, 2),
        (5, 4, 4, 5, 5),
        (2, 2, 3, 3, 2),
        (4, 5, 5, 4, 4),
        (3, 2, 2, 3, 3),
    ]
    for idx, scores in enumerate(pattern, start=7):
        rows.append([f"R{idx:02d}", 120 + idx * 5, *scores, 4])

    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(headers)
        writer.writerows(rows)


def _write_stats_fixture_csv(path: Path) -> None:
    headers = ["id", "quality", "convenience", "price_fair", "trust", "imp_quality", "imp_conv", "imp_price", "satisfaction"]
    rows: list[list[Any]] = []
    # Deterministic correlated 60-row dataset forming 3 distinct clusters & strong OLS fit
    for i in range(60):
        cluster = i % 3
        base = [2.1, 3.4, 4.5][cluster]
        jitter = ((i * 7) % 11 - 5) * 0.08
        quality = round(max(1.0, min(5.0, base + jitter + 0.15)), 3)
        convenience = round(max(1.0, min(5.0, base - jitter * 0.8 + (0.25 if cluster == 2 else -0.1))), 3)
        price_fair = round(max(1.0, min(5.0, base + ((i * 3) % 7 - 3) * 0.12)), 3)
        trust = round(max(1.0, min(5.0, 0.5 * quality + 0.4 * convenience + 0.35 + ((i % 5) - 2) * 0.07)), 3)
        imp_q = round(4.4 + ((i % 5) - 2) * 0.05, 3)
        imp_c = round(4.1 + ((i % 4) - 1.5) * 0.06, 3)
        imp_p = round(3.3 + ((i % 3) - 1) * 0.08, 3)
        sat = round(0.45 * quality + 0.30 * convenience + 0.18 * price_fair + 0.15 * trust - 0.25 + ((i % 9) - 4) * 0.04, 3)
        rows.append([i + 1, quality, convenience, price_fair, trust, imp_q, imp_c, imp_p, sat])

    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(headers)
        writer.writerows(rows)


def test_mcp_protocol_handshake_and_all_7_tools_schema_hygiene():
    init_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "pytest", "version": "1.0"}},
        }
    )
    assert init_resp is not None
    assert init_resp["result"]["serverInfo"]["name"] == "evix-mcp"
    assert init_resp["result"]["protocolVersion"] == "2024-11-05"

    # Notification returns None
    assert handle_jsonrpc_message({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}) is None
    assert handle_jsonrpc_message({"jsonrpc": "2.0", "id": 2, "method": "ping"})["result"] == {}

    list_resp = handle_jsonrpc_message({"jsonrpc": "2.0", "id": 3, "method": "tools/list", "params": {}})
    tools = list_resp["result"]["tools"]
    names = {t["name"] for t in tools}
    assert names == {
        "evix_workspace_pull",
        "evix_workspace_push",
        "evix_survey_design_audit",
        "evix_data_clean_qc",
        "evix_stats_run_models",
        "evix_redteam_audit",
        "evix_compile_deliverables",
        "evix_run_stat_program",
        "evix_read_spill_slice",
    }
    for tool in tools:
        schema = tool["inputSchema"]
        assert schema["type"] == "object"
        assert isinstance(schema["properties"], dict)
        blob = json.dumps(tool, ensure_ascii=False)
        assert not _FORBIDDEN_BRACKETS_RE.search(blob), f"Forbidden bracket in schema {tool['name']}: {blob}"
        assert not _BANNED_JARGON_RE.search(blob), f"Banned jargon in schema {tool['name']}: {blob}"

    res_list = handle_jsonrpc_message({"jsonrpc": "2.0", "id": 4, "method": "resources/list"})
    uris = {r["uri"] for r in res_list["result"]["resources"]}
    assert "evix://guides/workflow" in uris
    read_res = handle_jsonrpc_message({"jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": {"uri": "evix://guides/workflow"}})
    assert "evix_workspace_pull" in read_res["result"]["contents"][0]["text"]


def test_mcp_tools_pull_push_compile_and_redteam_end_to_end(tmp_path: Path):
    snap_path = tmp_path / "project_editor_backup.json"
    snap_path.write_text(json.dumps(_sample_editor_snapshot(), ensure_ascii=False, indent=2), encoding="utf-8")
    ws_dir = tmp_path / "workspace"

    # 1. evix_workspace_pull
    pull_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 10,
            "method": "tools/call",
            "params": {"name": "evix_workspace_pull", "arguments": {"snapshot_path": str(snap_path), "target_dir": str(ws_dir)}},
        },
        workspace_root=tmp_path,
    )
    assert pull_resp["result"]["isError"] is False
    pull_data = pull_resp["result"]["structuredContent"]
    expected_rel_paths = {
        "01_文献与选题/references.json",
        "02_问卷与抽样/questionnaire.survey.json",
        "04_报告与排版/report.md",
        "04_报告与排版/main.tex",
        "05_路演与交付/slides.json",
        "evix.workspace.json",
    }
    assert set(pull_data["fingerprints"].keys()) == expected_rel_paths
    for rel, digest in pull_data["fingerprints"].items():
        actual_file = ws_dir / rel
        assert actual_file.is_file()
        assert hashlib.sha256(actual_file.read_bytes()).hexdigest() == digest

    # 7. evix_compile_deliverables on clean workspace
    compile_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 11,
            "method": "tools/call",
            "params": {
                "name": "evix_compile_deliverables",
                "arguments": {"workspace_dir": str(ws_dir), "compile_pdf": True},
            },
        },
        workspace_root=tmp_path,
    )
    assert compile_resp["result"]["isError"] is False
    comp_data = compile_resp["result"]["structuredContent"]
    assert comp_data["latexValidated"] is True
    assert comp_data["blindAnonymityPassed"] is True
    assert comp_data["pdfStatus"] in ("unavailable", "compiled")
    out_bundle = ws_dir / "06_交付成品"
    assert (out_bundle / "main.tex").is_file()
    assert (out_bundle / "06_双盲匿名核验与智能辅助工具规范披露台账.md").is_file()
    assert (out_bundle / "manifest.json").is_file()
    tex_text = (out_bundle / "main.tex").read_text(encoding="utf-8")
    body_part = tex_text.split("% BODY START\n", 1)[1].split("\n% BODY END", 1)[0]
    latex_tools.validate_body(body_part)

    # 2. Modify report.md with forbidden brackets & control char, then evix_workspace_push
    report_md_path = ws_dir / "04_报告与排版/report.md"
    original_md = report_md_path.read_text(encoding="utf-8")
    report_md_path.write_text(
        original_md + "\n补充实证段落：在\u300c核心社区\u300d\u3010样本\u3011中持续意愿显著提升。\x07\n",
        encoding="utf-8",
    )
    pushed_path = tmp_path / "pushed_snapshot.json"
    push_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 12,
            "method": "tools/call",
            "params": {
                "name": "evix_workspace_push",
                "arguments": {"source_dir": str(ws_dir), "output_snapshot_path": str(pushed_path)},
            },
        },
        workspace_root=tmp_path,
    )
    assert push_resp["result"]["isError"] is False
    push_data = push_resp["result"]["structuredContent"]
    assert "04_报告与排版/report.md" in push_data["changedFiles"]
    assert push_data["addedChars"] > 0
    assert push_data["sanitizedBracketCount"] >= 4
    pushed_obj = json.loads(pushed_path.read_text(encoding="utf-8"))
    dumped_pushed = json.dumps(pushed_obj, ensure_ascii=False)
    assert not _FORBIDDEN_BRACKETS_RE.search(dumped_pushed)
    assert "\x07" not in dumped_pushed

    # 6. evix_redteam_audit catching causal overreach, anonymity leaks, brackets, placeholder, sample conflict
    dirty_report = "\n".join(
        [
            "# 摘要",
            "本调查由浙江工商大学团队完成，指导教师：张明远，学号：2023010234，联系邮箱 team@zjgsu.edu.cn，手机 13812345678。",
            "最终有效总样本量为 420 份，餐品质量显著导致持续复购（p = 0.000）。",
            "# 二、实证结果",
            "最终有效总样本量为 385 份，此处待补充回归图表\u3010草稿\u3011。",
        ]
    )
    audit_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 13,
            "method": "tools/call",
            "params": {"name": "evix_redteam_audit", "arguments": {"workspace_dir_or_text": dirty_report}},
        }
    )
    assert audit_resp["result"]["isError"] is False
    audit_data = audit_resp["result"]["structuredContent"]
    assert audit_data["readyForSubmission"] is False
    assert audit_data["dimensions"]["blindAnonymity"] < 100
    assert audit_data["dimensions"]["causalRigor"] < 100
    assert audit_data["dimensions"]["proseHygiene"] < 100
    assert audit_data["dimensions"]["sampleConsistency"] < 100
    assert audit_data["reportedSampleSizes"] == [385, 420]
    assert all(isinstance(d["line"], int) and d["line"] >= 1 for d in audit_data["diagnostics"])
    assert not _FORBIDDEN_BRACKETS_RE.search(json.dumps(audit_data, ensure_ascii=False))


def test_mcp_tools_survey_qc_and_stats_models(tmp_path: Path):
    # 3a. evix_survey_design_audit (blueprint generation mode)
    bp_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 20,
            "method": "tools/call",
            "params": {"name": "evix_survey_design_audit", "arguments": {"topic": "城市社区适老化助餐服务"}},
        }
    )
    assert bp_resp["result"]["isError"] is False
    bp_data = bp_resp["result"]["structuredContent"]
    assert bp_data["mode"] == "blueprint"
    assert bp_data["blueprint"]["itemCount"] == 20
    assert len(bp_data["blueprint"]["constructs"]) == 5
    assert bp_data["audit"]["score"] >= 95
    assert bp_data["audit"]["hasAttentionCheck"] is True
    assert bp_data["audit"]["hasScreening"] is True

    # 3b. evix_survey_design_audit (audit mode on flawed survey)
    flawed_survey = {
        "title": "试测问卷",
        "questions": [
            {"id": "Q1", "type": "likert", "construct": "价值", "text": "难道您不觉得该服务价格公道以及配送非常快捷吗？", "choices": ["1", "2", "3", "4"]},
            {"id": "Q2", "type": "likert", "construct": "价值", "text": "满意度评价", "condition": {"questionId": "Q99", "codes": ["1"]}},
        ],
    }
    sa_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 21,
            "method": "tools/call",
            "params": {"name": "evix_survey_design_audit", "arguments": {"survey_path_or_json": flawed_survey}},
        }
    )
    sa_data = sa_resp["result"]["structuredContent"]
    assert sa_data["mode"] == "audit"
    assert sa_data["score"] < 70
    finding_dims = {f["dimension"] for f in sa_data["findings"]}
    assert {"wording_bias", "skip_routing", "quality_control", "likert_balance"} <= finding_dims

    # 4. evix_data_clean_qc (real 4-stage cleaning + Runs Test)
    raw_csv = tmp_path / "raw_survey.csv"
    clean_csv = tmp_path / "clean_dataset.csv"
    _write_qc_fixture_csv(raw_csv)
    qc_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 22,
            "method": "tools/call",
            "params": {
                "name": "evix_data_clean_qc",
                "arguments": {
                    "csv_path": str(raw_csv),
                    "output_csv_path": str(clean_csv),
                    "min_duration_seconds": 90,
                    "expected_attention": "4",
                },
            },
        },
        workspace_root=tmp_path,
    )
    assert qc_resp["result"]["isError"] is False
    qc_data = qc_resp["result"]["structuredContent"]
    assert qc_data["rawRows"] == 22
    assert qc_data["stages"][0]["dropped"] == 2
    assert qc_data["stages"][1]["dropped"] == 2
    assert qc_data["stages"][2]["dropped"] == 2
    assert qc_data["validRows"] == 16
    assert qc_data["droppedCount"] == 6
    assert qc_data["runsTest"]["testable"] is True
    assert qc_data["runsTest"]["runs"] >= 2
    assert clean_csv.is_file()
    with clean_csv.open("r", encoding="utf-8") as f:
        cleaned_rows = list(csv.DictReader(f))
    assert len(cleaned_rows) == 16

    # 5. evix_stats_run_models (descriptive, cronbach, OLS+HC3+VIF+Oster, IPA, KMeans+Silhouette + SVG)
    stats_csv = tmp_path / "stats_data.csv"
    _write_stats_fixture_csv(stats_csv)
    stats_resp = handle_jsonrpc_message(
        {
            "jsonrpc": "2.0",
            "id": 23,
            "method": "tools/call",
            "params": {
                "name": "evix_stats_run_models",
                "arguments": {
                    "csv_path": str(stats_csv),
                    "outcome_col": "satisfaction",
                    "predictors": ["quality", "convenience", "price_fair", "trust"],
                    "importance_cols": ["imp_quality", "imp_conv", "imp_price"],
                    "performance_cols": ["quality", "convenience", "price_fair"],
                },
            },
        },
        workspace_root=tmp_path,
    )
    assert stats_resp["result"]["isError"] is False
    st = stats_resp["result"]["structuredContent"]
    models = st["models"]
    assert len(models["descriptive"]) >= 5
    assert models["cronbach"]["available"] is True and models["cronbach"]["alpha"] > 0.70
    assert models["ols"]["available"] is True
    assert models["ols"]["rSquared"] > 0.75
    assert models["ols"]["oster"] is not None
    assert models["ols"]["oster"]["focalPredictor"] == "quality"
    assert models["ipa"]["available"] is True and models["ipa"]["mode"] == "stated"
    assert set(models["ipa"]["quadrantCounts"].keys()) == {"重点改进", "继续保持", "低优先", "过度投入"}
    assert models["kmeans"]["available"] is True and models["kmeans"]["k"] == 3
    assert -1.0 <= models["kmeans"]["silhouetteScore"] <= 1.0
    assert st["charts"]["forestSvg"].startswith("<svg") and st["charts"]["forestSvg"].endswith("</svg>")
    assert st["charts"]["ipaSvg"].startswith("<svg") and st["charts"]["ipaSvg"].endswith("</svg>")
    assert not _FORBIDDEN_BRACKETS_RE.search(json.dumps(st, ensure_ascii=False))


def test_mcp_rejects_path_traversal_and_outside_workspace(tmp_path: Path):
    for bad_path in ("../../etc/passwd", "..\\..\\Windows\\System32\\drivers\\etc\\hosts", "/etc/passwd"):
        resp = handle_jsonrpc_message(
            {
                "jsonrpc": "2.0",
                "id": 30,
                "method": "tools/call",
                "params": {"name": "evix_data_clean_qc", "arguments": {"csv_path": bad_path}},
            },
            workspace_root=tmp_path,
        )
        assert resp["result"]["isError"] is True
        err_code = resp["result"]["structuredContent"]["error"]["code"]
        assert err_code == "path_traversal_blocked"

    outside_file = tmp_path.parent / f"outside_{secrets.token_hex(4)}.csv"
    outside_file.write_text("a,b\n1,2\n", encoding="utf-8")
    try:
        resp_out = handle_jsonrpc_message(
            {
                "jsonrpc": "2.0",
                "id": 31,
                "method": "tools/call",
                "params": {"name": "evix_data_clean_qc", "arguments": {"csv_path": str(outside_file)}},
            },
            workspace_root=tmp_path,
        )
        assert resp_out["result"]["isError"] is True
        assert resp_out["result"]["structuredContent"]["error"]["code"] == "path_traversal_blocked"
    finally:
        outside_file.unlink(missing_ok=True)


def test_mcp_stdio_subprocess_roundtrip():
    backend_dir = Path(__file__).resolve().parents[1]
    uv_bin = shutil.which("uv")
    cmd = [uv_bin, "run", "--offline", "python", "-m", "evix_mcp"] if uv_bin else [sys.executable, "-m", "evix_mcp"]
    requests = "\n".join(
        [
            json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {"protocolVersion": "2024-11-05", "capabilities": {}},
                }
            ),
            json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}),
            json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}),
        ]
    ) + "\n"

    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    proc = subprocess.run(
        cmd,
        cwd=backend_dir,
        input=requests,
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=30,
        env=env,
        check=False,
    )
    assert proc.returncode == 0, f"stderr={proc.stderr}"
    lines = [ln for ln in proc.stdout.splitlines() if ln.strip()]
    assert len(lines) == 2
    init_msg = json.loads(lines[0])
    tools_msg = json.loads(lines[1])
    assert init_msg["id"] == 1 and init_msg["result"]["serverInfo"]["name"] == "evix-mcp"
    assert tools_msg["id"] == 2 and len(tools_msg["result"]["tools"]) == 9


def test_mcp_http_route_auth_and_jsonrpc_dispatch(tmp_path: Path):
    settings = _make_local_settings(tmp_path)
    engine = _build_sqlite_engine()
    deliveries: dict[str, tuple[str, str]] = {}

    async def mail(cid: str, email: str, code: str) -> None:
        deliveries[cid] = (email, code)

    app = create_app(settings, mail=mail, provider=FixtureProvider(), engine=engine)
    with TestClient(app) as client:
        # 1. Unauthenticated -> 401
        unauth = client.post(
            "/api/mcp",
            headers={"origin": ORIGIN},
            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
        )
        assert unauth.status_code == 401
        assert unauth.json()["error"]["code"] == "session_required"

        # 2. Authenticate via session cookie + CSRF
        r_code = client.post("/api/auth/code", headers={"origin": ORIGIN}, json={"email": "mcp_user@example.test"})
        assert r_code.status_code == 202
        cid = r_code.json()["challengeId"]
        r_ver = client.post(
            "/api/auth/verify",
            headers={"origin": ORIGIN},
            json={"challengeId": cid, "code": deliveries[cid][1]},
        )
        assert r_ver.status_code == 200
        csrf = r_ver.json()["csrfToken"]
        headers = {"origin": ORIGIN, "x-csrf-token": csrf}

        # 3. tools/list over HTTP
        r_list = client.post(
            "/api/mcp",
            headers=headers,
            json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
        )
        assert r_list.status_code == 200
        assert r_list.headers.get("cache-control") == "no-store"
        body_list = r_list.json()
        assert body_list["jsonrpc"] == "2.0"
        assert len(body_list["result"]["tools"]) == 9

        # 4. Path traversal blocked over HTTP
        r_trav = client.post(
            "/api/mcp",
            headers=headers,
            json={
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "evix_data_clean_qc", "arguments": {"csv_path": "../../etc/passwd"}},
            },
        )
        assert r_trav.status_code == 200
        assert r_trav.json()["result"]["isError"] is True
        assert r_trav.json()["result"]["structuredContent"]["error"]["code"] == "path_traversal_blocked"
    engine.dispose()
