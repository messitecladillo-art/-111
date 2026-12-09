"""Deterministic IDE multi-step file pipeline planner, Harness v2 live PTC stream, and tenant-isolated spill reader."""
from __future__ import annotations

from collections import OrderedDict
from copy import deepcopy
import csv
import hashlib
import io
import json
import math
import re
import threading
from types import SimpleNamespace
from typing import Any, Iterator

from application.services.autonomous_exhibits import build_planted_trap_benchmark
from application.services.autonomous_recommendations import (
    export_registered_results,
    synthesize_national_award_recommendations,
)
from application.services.managed_compute import HARNESS_SPECIALIST_LORA_ROUTES
from application.workflow_data_tools import build_inline_sandbox
from evix_mcp.tools import (
    MAX_INLINE_CSV_BYTES,
    McpToolError,
    run_four_stage_qc_csv_text,
    run_four_stage_qc_rows,
)
from multi_agent.agents.contracts import ToolResult
from multi_agent.harness import (
    ContentAddressedSpillStore,
    SpillRef,
    StatisticalPtcRuntime,
    spill_or_clip_observation,
    verify_turn_claim_receipts,
)
from multi_agent.statistical_isa import StatisticalSandbox
from shared.contracts import fingerprint, text as validate_text
from shared.errors import ApiError

MAX_IDE_CSV_ROWS = 5000
IDE_SPILL_MAX_INLINE_BYTES = 2400
_MAX_USER_SPILL_STORES = 128

_USER_SPILL_STORES: OrderedDict[str, ContentAddressedSpillStore] = OrderedDict()
_SPILL_STORE_LOCK = threading.RLock()

_FORBIDDEN_BRACKET_MAP: dict[int, str | None] = {
    0x300C: "“",
    0x300D: "”",
    0x300E: "“",
    0x300F: "”",
    0x3010: None,
    0x3011: None,
}
_JARGON_CLEAN_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bR[e]Act\b", re.I), "多步实证"),
    (re.compile(r"\b(?:Epistemic[G]raph|Run[L]ease)\b", re.I), "证据链"),
    (re.compile(r"\bB[Y]OK\b", re.I), "专属服务配置"),
    (re.compile(r"\bB[e]nto\b", re.I), "复合信息图"),
    (re.compile(r"\bA[t]ypica\b", re.I), "深度访谈"),
    (re.compile(r"\bD[A]G\b"), "流程链"),
    (re.compile(r"\u6c99\u76d2"), "研究环境"),
    (re.compile(r"\u7b97\u5b50"), "统计方法"),
    (re.compile(r"\u8ba4\u77e5\u56fe\u8c31"), "证据链"),
    (re.compile(r"\u6709\u5411\u65e0\u73af\u56fe|\u6709\u5411\u56fe"), "流程链"),
    (re.compile(r"\u5927\u8bed\u8a00\u6a21\u578b|\u5927\u6a21\u578b"), "智能分析引擎"),
)
_SAFE_HOST_PATH_RE = re.compile(
    r"(?<![A-Za-z0-9_])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>，。；：！？（）()]+"
    r"|(?<![A-Za-z0-9_/.])/(?:tmp|Users|home|var|private|etc|opt|root)/[^\s\"'<>，。；：！？（）()]*",
    re.IGNORECASE,
)
_ZERO_P_NORMALIZE_RE = re.compile(r"(?<![A-Za-z0-9_])([pP])\s*[=＝]\s*0(?:\.0+)?(?![0-9.])")

_CSV_ID_COL_RE = re.compile(
    r"^(?:id|uid|rid|respondent_?id|sample_?id|row_?id|index|no\.?|编号|序号|样本号|受访者编号)$",
    re.IGNORECASE,
)
_CSV_DURATION_COL_RE = re.compile(
    r"(?:duration|seconds?|elapsed|time_?sec|ans_?time|耗时|作答时长|答题时长|答题时间|用时)",
    re.IGNORECASE,
)
_CSV_ATTENTION_COL_RE = re.compile(
    r"(?:attention|trap|qc_?check|quality_?check|verify|注意力|陷阱|质控|校验)",
    re.IGNORECASE,
)
_CSV_CONTINUOUS_DEMO_RE = re.compile(
    r"(?:age|income|salary|price|cost|spend|amount|weight|wgt|年龄|收入|月薪|价格|消费|金额|权重|次数|时长)",
    re.IGNORECASE,
)
_PRESERVED_IDENTIFIER_KEYS = frozenset({
    "uri",
    "spillUri",
    "spill_uri",
    "snapshotId",
    "snapshot_id",
    "planId",
    "projectId",
    "targetPath",
    "id",
    "digest",
    "resultHash",
    "result_hash",
    "sha256",
    "datasetSha256",
    "dataset_sha256",
    "workingViewSha256",
    "working_view_sha256",
    "datasetRef",
    "dataset_ref",
    "argsDigest",
    "args_digest",
    "tool",
    "toolName",
    "operator",
    "method",
    "engine",
    "harnessVersion",
    "status",
    "mode",
    "fieldPath",
    "loraRole",
    "action",
    "standardAdapter",
    "flagshipAdapter",
})


def _clean_outbound(raw: str) -> str:
    val = str(raw or "").translate(_FORBIDDEN_BRACKET_MAP)
    val = _SAFE_HOST_PATH_RE.sub("（本地受保护路径已隐去）", val)
    for pat, repl in _JARGON_CLEAN_RULES:
        val = pat.sub(repl, val)
    val = _ZERO_P_NORMALIZE_RE.sub(r"\1 < 0.0001", val)
    return re.sub(r"\s{2,}", " ", val).strip()


def _clean_outbound_obj(value: Any, *, _key: str = "") -> Any:
    if _key in _PRESERVED_IDENTIFIER_KEYS:
        return value
    if isinstance(value, str):
        if _key == "sliceJson":
            cleaned = value.translate(_FORBIDDEN_BRACKET_MAP)
            cleaned = _SAFE_HOST_PATH_RE.sub("（本地受保护路径已隐去）", cleaned)
            for pat, repl in _JARGON_CLEAN_RULES:
                cleaned = pat.sub(repl, cleaned)
            return cleaned
        return _clean_outbound(value)
    if isinstance(value, list):
        if _key in ("snapshotIds", "targetFiles", "harnessCapabilities", "diagnostics"):
            return list(value)
        return [_clean_outbound_obj(item, _key=_key) for item in value]
    if isinstance(value, tuple):
        return [_clean_outbound_obj(item, _key=_key) for item in value]
    if isinstance(value, dict):
        return {str(k): _clean_outbound_obj(v, _key=str(k)) for k, v in value.items()}
    return value


def _get_or_create_user_spill_store(user_id: str) -> ContentAddressedSpillStore:
    uid = str(user_id or "").strip()
    if not uid:
        raise ApiError(401, "session_required", "请先登录后再执行实证分析流程。")
    with _SPILL_STORE_LOCK:
        existing = _USER_SPILL_STORES.get(uid)
        if existing is not None:
            _USER_SPILL_STORES.move_to_end(uid)
            return existing
        while len(_USER_SPILL_STORES) >= _MAX_USER_SPILL_STORES:
            _USER_SPILL_STORES.popitem(last=False)
        created = ContentAddressedSpillStore(
            session_id=uid,
            max_spilled_bytes=2_000_000,
            max_entries=128,
        )
        _USER_SPILL_STORES[uid] = created
        return created


def _get_existing_user_spill_store(user_id: str) -> ContentAddressedSpillStore | None:
    uid = str(user_id or "").strip()
    if not uid:
        return None
    with _SPILL_STORE_LOCK:
        existing = _USER_SPILL_STORES.get(uid)
        if existing is not None:
            _USER_SPILL_STORES.move_to_end(uid)
        return existing


# Canonical ordered step blueprints keyed by workflow intent
_WORKFLOW_BLUEPRINTS: dict[str, dict[str, Any]] = {
    "questionnaire_design": {
        "mention": "@问卷设计",
        "label": "问卷结构设计与抽样方案规划",
        "credits": 8,
        "steps": [
            {
                "id": "step-survey-constructs",
                "label": "构念拆解与题项设计",
                "detail": "梳理核心潜变量维度，编写甄别跳题、对称五级李克特量表与注意力质控陷阱题。",
                "targetPath": "02_问卷与抽样/questionnaire.survey.json",
                "estimatedSeconds": 18,
            },
            {
                "id": "step-sampling-plan",
                "label": "多阶段抽样框与样本量测算",
                "detail": "依据分层设计效应与预期有效率核定最低样本量，并开展措辞偏差自检。",
                "targetPath": "02_问卷与抽样/sampling_plan.md",
                "estimatedSeconds": 12,
            },
        ],
    },
    "data_cleaning_qc": {
        "mention": "@四阶数据清洗",
        "label": "四阶数据质量控制与随机性检验",
        "credits": 6,
        "steps": [
            {
                "id": "step-qc-filter",
                "label": "四阶异常样本剔除",
                "detail": "依次执行作答时长速答过滤、量表直线作答剔除、注意力陷阱题核验与中位数游程检验。",
                "targetPath": "03_数据与模型/clean_dataset.csv",
                "estimatedSeconds": 14,
            },
            {
                "id": "step-qc-ledger",
                "label": "生成清洗核验台账",
                "detail": "固化各阶段剔除明细、最终有效率及游程检验统计量，支撑后续章节口径一致。",
                "targetPath": "03_数据与模型/qc_ledger.json",
                "estimatedSeconds": 8,
            },
        ],
    },
    "statistical_modeling": {
        "mention": "@统计与因果建模",
        "label": "统计计量建模与稳健性检验",
        "credits": 14,
        "steps": [
            {
                "id": "step-stat-core",
                "label": "信度检验与稳健回归建模",
                "detail": "计算描述统计与 Cronbach 信度系数，估计 OLS 稳健回归、多重共线性 VIF 与 Oster 比例选择边界。",
                "targetPath": "03_数据与模型/model_results.json",
                "estimatedSeconds": 22,
            },
            {
                "id": "step-stat-segmentation",
                "label": "IPA 象限诊断与人群聚类绘图",
                "detail": "输出重要性与表现度四象限分布、三簇 K-Means 分群轮廓系数及矢量森林图与四象限图。",
                "targetPath": "03_数据与模型/charts_manifest.json",
                "estimatedSeconds": 16,
            },
        ],
    },
    "report_polishing": {
        "mention": "@国赛精修润色",
        "label": "国赛正文精修与红队匿名核验",
        "credits": 12,
        "steps": [
            {
                "id": "step-prose-polish",
                "label": "学术文风润色与因果克制修订",
                "detail": "统一全文有效样本口径，修订横截面强因果表述，精炼单页执行摘要与对策落地闭环。",
                "targetPath": "04_报告与排版/report.doc",
                "estimatedSeconds": 24,
            },
            {
                "id": "step-redteam-gate",
                "label": "双盲匿名与标点洁净扫描",
                "detail": "逐行排查院校导师泄露、残余占位符及显著性格式问题，生成五维就绪度诊断报告。",
                "targetPath": "04_报告与排版/redteam_audit.json",
                "estimatedSeconds": 10,
            },
        ],
    },
    "compile_pdf": {
        "mention": "@编译PDF",
        "label": "标准 CTeX 排版与成品交付编译",
        "credits": 6,
        "steps": [
            {
                "id": "step-tex-build",
                "label": "生成并校验标准排版源码",
                "detail": "将章节正文与三线表转换为受检 CTeX 源码，核验标题层级、页边距与目录索引。",
                "targetPath": "04_报告与排版/main.tex",
                "estimatedSeconds": 12,
            },
            {
                "id": "step-pdf-bundle",
                "label": "编译 PDF 并输出披露台账",
                "detail": "执行版式编译并同步生成双盲匿名核验与智能辅助工具规范披露台账。",
                "targetPath": "04_报告与排版/report.pdf",
                "estimatedSeconds": 18,
            },
        ],
    },
    "defense_cards": {
        "mention": "@答辩追问手卡",
        "label": "答辩路演与评委追问应答设计",
        "credits": 8,
        "steps": [
            {
                "id": "step-defense-slides",
                "label": "路演核心页与证据映射",
                "detail": "提炼核心发现与关键图表，编排八分钟陈述节奏与视觉叙事结构。",
                "targetPath": "05_路演与交付/slides.json",
                "estimatedSeconds": 15,
            },
            {
                "id": "step-rebuttal-cards",
                "label": "高频评委追问应答手卡",
                "detail": "针对抽样代表性、内生性边界与样本清洗依据生成结构化问答手卡。",
                "targetPath": "05_路演与交付/defense_rebuttal_cards.md",
                "estimatedSeconds": 14,
            },
        ],
    },
}

_FULL_PIPELINE_EXTRA_STEPS: list[dict[str, Any]] = [
    {
        "id": "step-lit-scoping",
        "label": "选题定位与文献证据梳理",
        "detail": "确立核心研究问题与决策张力，整理规范引文目录并锚定后续问卷维度。",
        "targetPath": "01_文献与选题/references.json",
        "estimatedSeconds": 14,
    },
]

_MENTION_TO_INTENT: dict[str, str] = {
    "@全流程成稿": "full_pipeline",
    "@四阶数据清洗": "data_cleaning_qc",
    "@统计与因果建模": "statistical_modeling",
    "@问卷设计": "questionnaire_design",
    "@国赛精修润色": "report_polishing",
    "@编译PDF": "compile_pdf",
    "@答辩追问手卡": "defense_cards",
}

_KEYWORD_INTENT_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("full_pipeline", re.compile(r"全流程|一键成稿|从头到尾|完整报告|全套交付")),
    ("data_cleaning_qc", re.compile(r"四阶|数据清洗|清洗|质控|速答|直线作答|游程|QC", re.IGNORECASE)),
    ("statistical_modeling", re.compile(r"统计|建模|回归|OLS|信度|Cronbach|IPA|聚类|K-?Means|因果|稳健性", re.IGNORECASE)),
    ("questionnaire_design", re.compile(r"问卷|量表|题项|抽样|跳题|甄别")),
    ("report_polishing", re.compile(r"润色|精修|红队|双盲|匿名|审查|查错|改稿")),
    ("compile_pdf", re.compile(r"编译|PDF|LaTeX|CTeX|排版|导出", re.IGNORECASE)),
    ("defense_cards", re.compile(r"答辩|追问|手卡|路演|PPT|幻灯片", re.IGNORECASE)),
)


def _extract_mentions_and_intents(prompt: str, mentions: list[dict[str, Any]]) -> tuple[list[str], list[str]]:
    found_mentions: list[str] = []
    intents: list[str] = []

    def _register_token(token: str) -> None:
        cleaned = token.strip()
        if not cleaned:
            return
        with_at = cleaned if cleaned.startswith("@") else f"@{cleaned}"
        mapped = _MENTION_TO_INTENT.get(with_at)
        if mapped:
            if with_at not in found_mentions:
                found_mentions.append(with_at)
            if mapped not in intents:
                intents.append(mapped)

    for item in mentions:
        for key in ("tag", "label", "name", "id"):
            val = item.get(key)
            if isinstance(val, str):
                _register_token(val)

    for tag in _MENTION_TO_INTENT:
        if tag in prompt:
            _register_token(tag)

    if not intents:
        for intent_key, pattern in _KEYWORD_INTENT_RULES:
            if pattern.search(prompt):
                intents.append(intent_key)

    return found_mentions, intents


def build_ide_pipeline_plan(
    *,
    project_id: str,
    prompt: str,
    mentions: list[dict[str, Any]] | None = None,
    has_dataset: bool = False,
    has_questionnaire: bool = False,
    section_count: int = 0,
    csv_preview: str | None = None,
) -> dict[str, Any]:
    validate_text(prompt, 8000, 1)
    clean_prompt = _clean_outbound(prompt)
    if not clean_prompt:
        raise ApiError(422, "invalid_input", "请输入明确的研究任务指令。")

    safe_mentions: list[dict[str, Any]] = []
    if mentions is not None:
        if not isinstance(mentions, list) or len(mentions) > 24:
            raise ApiError(422, "invalid_input", "指令引用列表格式无效或数量超过上限。")
        for entry in mentions:
            if not isinstance(entry, dict):
                raise ApiError(422, "invalid_input", "指令引用项必须为对象结构。")
            safe_mentions.append(entry)

    if type(has_dataset) is not bool or type(has_questionnaire) is not bool:
        raise ApiError(422, "invalid_input", "项目状态标志必须为布尔类型。")
    if type(section_count) is not int or not 0 <= section_count <= 100:
        raise ApiError(422, "invalid_input", "当前章节数量必须为 0 至 100 的整数。")

    if csv_preview is not None:
        if not isinstance(csv_preview, str):
            raise ApiError(422, "invalid_input", "预览数据内容必须为文本格式。")
        if len(csv_preview.encode("utf-8")) > MAX_INLINE_CSV_BYTES:
            raise ApiError(413, "payload_too_large", "内联数据预览体积超过 2 MB 上限。")

    matched_mentions, detected_intents = _extract_mentions_and_intents(clean_prompt, safe_mentions)

    if not detected_intents:
        if not has_questionnaire and not has_dataset:
            detected_intents = ["questionnaire_design", "data_cleaning_qc"]
        elif has_dataset and section_count == 0:
            detected_intents = ["data_cleaning_qc", "statistical_modeling", "report_polishing"]
        elif section_count > 0:
            detected_intents = ["report_polishing", "compile_pdf"]
        else:
            detected_intents = ["full_pipeline"]

    ordered_steps: list[dict[str, Any]] = []
    seen_step_ids: set[str] = set()
    total_credits = 0

    def _add_steps(step_list: list[dict[str, Any]]) -> None:
        for st in step_list:
            if st["id"] not in seen_step_ids:
                seen_step_ids.add(st["id"])
                ordered_steps.append(dict(st))

    if "full_pipeline" in detected_intents:
        primary_intent = "full_pipeline"
        intent_label = "全流程市场调查与国赛成稿编排"
        _add_steps(_FULL_PIPELINE_EXTRA_STEPS)
        total_credits += 4
        for key in (
            "questionnaire_design",
            "data_cleaning_qc",
            "statistical_modeling",
            "report_polishing",
            "compile_pdf",
            "defense_cards",
        ):
            bp = _WORKFLOW_BLUEPRINTS[key]
            _add_steps(bp["steps"])
            total_credits += int(bp["credits"])
    else:
        primary_intent = detected_intents[0] if len(detected_intents) == 1 else "composite_pipeline"
        labels = [_WORKFLOW_BLUEPRINTS[k]["label"] for k in detected_intents if k in _WORKFLOW_BLUEPRINTS]
        intent_label = labels[0] if len(labels) == 1 else "、".join(labels[:3])
        for key in (
            "questionnaire_design",
            "data_cleaning_qc",
            "statistical_modeling",
            "report_polishing",
            "compile_pdf",
            "defense_cards",
        ):
            if key in detected_intents:
                bp = _WORKFLOW_BLUEPRINTS[key]
                _add_steps(bp["steps"])
                total_credits += int(bp["credits"])

    target_files: list[str] = []
    for st in ordered_steps:
        tp = st["targetPath"]
        if tp not in target_files:
            target_files.append(tp)

    total_seconds = sum(int(st["estimatedSeconds"]) for st in ordered_steps)

    qc_preview: dict[str, Any] | None = None
    qc_requested = bool(
        {"full_pipeline", "data_cleaning_qc", "statistical_modeling"} & set(detected_intents)
        or re.search(r"清洗|质控|QC|游程|样本", clean_prompt, re.IGNORECASE)
    )
    if csv_preview and csv_preview.strip() and qc_requested:
        try:
            qc_ledger = run_four_stage_qc_csv_text(csv_preview)
            qc_preview = {
                "rawRows": qc_ledger["rawRows"],
                "validRows": qc_ledger["validRows"],
                "droppedCount": qc_ledger["droppedCount"],
                "validRate": qc_ledger["validRate"],
                "detectedColumns": qc_ledger["detectedColumns"],
                "stages": qc_ledger["stages"],
                "runsTest": qc_ledger["runsTest"],
                "summary": _clean_outbound(qc_ledger["summary"]),
            }
        except McpToolError as exc:
            raise ApiError(422, exc.code, _clean_outbound(exc.message)) from None

    plan_seed = json.dumps(
        {
            "projectId": project_id,
            "intent": primary_intent,
            "mentions": matched_mentions,
            "steps": [s["id"] for s in ordered_steps],
            "prompt": clean_prompt[:200],
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    plan_id = "plan-" + hashlib.sha256(plan_seed.encode("utf-8")).hexdigest()[:12]

    summary = (
        f"已生成“{intent_label}”执行计划，共规划 {len(ordered_steps)} 个有序步骤，"
        f"涉及 {len(target_files)} 个工程文件，预计耗时 {total_seconds} 秒、预估消耗 {total_credits} 算力点。"
    )
    if qc_preview is not None:
        summary += (
            f" 已同步完成内联数据四阶清洗预检：原始 {qc_preview['rawRows']} 份，"
            f"有效 {qc_preview['validRows']} 份（有效率 {qc_preview['validRate'] * 100:.1f}%）。"
        )

    result: dict[str, Any] = {
        "planId": plan_id,
        "projectId": project_id,
        "intent": primary_intent,
        "intentLabel": intent_label,
        "matchedMentions": matched_mentions,
        "estimatedCredits": total_credits,
        "estimatedTotalSeconds": total_seconds,
        "targetFiles": target_files,
        "steps": ordered_steps,
        "harnessVersion": "2.0",
        "harnessCapabilities": [
            "ptc_stat_program",
            "lossless_spill_store",
            "prefix_cache_compaction",
            "repeat_call_guard",
            "audited_recipe_curator",
        ],
        "summary": _clean_outbound(summary),
    }
    if qc_preview is not None:
        result["qcPreview"] = qc_preview
    return result


def validate_ide_harness_request_fields(
    *,
    prompt: Any,
    project_title: Any = "实证调研项目",
    csv_text: Any = None,
    mentions: Any = None,
) -> tuple[str, str, str | None, list[dict[str, Any]] | None]:
    """Validate IDE Harness stream body fields eagerly before opening StreamingResponse."""
    validate_text(prompt, 8000, 1)
    clean_prompt = _clean_outbound(str(prompt))
    if not clean_prompt:
        raise ApiError(422, "invalid_input", "请输入明确的研究任务指令。")

    if project_title is None or (isinstance(project_title, str) and not project_title.strip()):
        clean_title = "实证调研项目"
    else:
        validate_text(project_title, 200, 1)
        clean_title = _clean_outbound(str(project_title)) or "实证调研项目"

    clean_csv: str | None = None
    if csv_text is not None:
        if not isinstance(csv_text, str):
            raise ApiError(422, "invalid_input", "内联数据内容必须为文本格式。")
        if len(csv_text.encode("utf-8")) > MAX_INLINE_CSV_BYTES:
            raise ApiError(413, "payload_too_large", "内联数据体积超过 2 MB 上限。")
        if csv_text.strip():
            clean_csv = csv_text

    safe_mentions: list[dict[str, Any]] | None = None
    if mentions is not None:
        if not isinstance(mentions, list) or len(mentions) > 24:
            raise ApiError(422, "invalid_input", "指令引用列表格式无效或数量超过上限。")
        safe_mentions = []
        for item in mentions:
            if not isinstance(item, dict):
                raise ApiError(422, "invalid_input", "指令引用项必须为对象结构。")
            safe_mentions.append(dict(item))

    return clean_prompt, clean_title, clean_csv, safe_mentions


def _try_float(raw: Any) -> float | None:
    if raw is None:
        return None
    txt = str(raw).strip()
    if not txt:
        return None
    try:
        num = float(txt)
        return num if math.isfinite(num) else None
    except ValueError:
        return None


def _build_sandbox_from_csv(
    *,
    csv_text: str,
    project_title: str,
) -> tuple[StatisticalSandbox, dict[str, Any]]:
    cleaned_csv = csv_text.lstrip("\ufeff")
    reader = csv.DictReader(io.StringIO(cleaned_csv))
    raw_headers = [str(h).strip() for h in (reader.fieldnames or []) if h is not None and str(h).strip()]
    headers: list[str] = []
    seen_headers: set[str] = set()
    for h in raw_headers:
        safe_h = _clean_outbound(h)[:80] or f"var_{len(headers) + 1}"
        if safe_h not in seen_headers:
            seen_headers.add(safe_h)
            headers.append(safe_h)

    if not headers:
        raise ApiError(422, "empty_csv", "未能识别有效的 CSV 表头列，请检查首行列名。")

    parsed_rows: list[dict[str, str]] = []
    for raw_row in reader:
        if not raw_row:
            continue
        norm_row: dict[str, str] = {}
        for k, v in raw_row.items():
            if k is None:
                continue
            clean_k = _clean_outbound(str(k).strip())[:80]
            if clean_k in seen_headers:
                norm_row[clean_k] = "" if v is None else str(v).strip()
        if any(norm_row.values()):
            parsed_rows.append(norm_row)
            if len(parsed_rows) >= MAX_IDE_CSV_ROWS:
                break

    if not parsed_rows:
        raise ApiError(422, "empty_csv", "CSV 数据不含有效样本记录，请补充样本后重试。")

    try:
        cleaned_rows, qc_ledger = run_four_stage_qc_rows(headers, parsed_rows)
    except McpToolError as exc:
        raise ApiError(422, exc.code, _clean_outbound(exc.message)) from None

    working_rows = cleaned_rows if len(cleaned_rows) >= 6 else parsed_rows

    questions: list[dict[str, Any]] = []
    col_specs: list[tuple[str, str, str]] = []

    for col_idx, col_name in enumerate(headers, start=1):
        qid = f"q_csv_{col_idx}"
        non_empty = [r.get(col_name, "").strip() for r in working_rows if r.get(col_name, "").strip() != ""]
        is_id = bool(_CSV_ID_COL_RE.match(col_name))
        is_dur = bool(_CSV_DURATION_COL_RE.search(col_name))
        is_att = bool(_CSV_ATTENTION_COL_RE.search(col_name))

        purpose = "research"
        if is_id:
            purpose = "screening"
        elif is_dur:
            purpose = "screening"
        elif is_att:
            purpose = "attention"

        if is_id:
            q_type = "text"
            q_obj: dict[str, Any] = {
                "id": qid,
                "variable": col_name,
                "text": col_name,
                "type": "text",
                "required": False,
                "condition": None,
                "purpose": "open_text",
                "analysis": "withheld",
                "choices": [],
            }
            questions.append(q_obj)
            col_specs.append((col_name, qid, q_type))
            continue

        parsed_nums = [_try_float(val) for val in non_empty]
        valid_nums = [v for v in parsed_nums if v is not None]
        numeric_ratio = (len(valid_nums) / len(non_empty)) if non_empty else 0.0

        if valid_nums and numeric_ratio >= 0.80:
            all_int_like = all(abs(v - round(v)) < 1e-9 for v in valid_nums)
            int_set = sorted({int(round(v)) for v in valid_nums}) if all_int_like else []
            lo_val = min(valid_nums)
            hi_val = max(valid_nums)

            if all_int_like and set(int_set).issubset({0, 1}) and len(int_set) >= 1 and not is_dur:
                q_type = "single"
                choices = [{"code": "0", "label": "否(0)"}, {"code": "1", "label": "是(1)"}]
                q_obj = {
                    "id": qid,
                    "variable": col_name,
                    "text": col_name,
                    "type": "single",
                    "required": True,
                    "condition": None,
                    "purpose": purpose,
                    "analysis": "crosstab",
                    "choices": choices,
                }
            elif (
                all_int_like
                and 1.0 <= lo_val
                and hi_val <= 7.0
                and not is_dur
                and not _CSV_CONTINUOUS_DEMO_RE.search(col_name)
            ):
                q_type = "likert"
                scale_max = 7 if hi_val > 5.0 else 5
                q_obj = {
                    "id": qid,
                    "variable": col_name,
                    "text": col_name,
                    "type": "likert",
                    "min": 1,
                    "max": scale_max,
                    "minLabel": "非常不同意",
                    "maxLabel": "非常同意",
                    "reverse": False,
                    "required": True,
                    "condition": None,
                    "purpose": purpose,
                    "analysis": "alpha",
                    "choices": [],
                }
            else:
                q_type = "number"
                q_obj = {
                    "id": qid,
                    "variable": col_name,
                    "text": col_name,
                    "type": "number",
                    "min": round(lo_val, 4),
                    "max": round(hi_val, 4),
                    "required": True,
                    "condition": None,
                    "purpose": purpose,
                    "analysis": "regression",
                    "choices": [],
                }
        else:
            distinct_vals: list[str] = []
            for s_val in non_empty:
                clean_s = _clean_outbound(s_val)[:48]
                if clean_s and clean_s not in distinct_vals:
                    distinct_vals.append(clean_s)
            max_str_len = max((len(s) for s in non_empty), default=0)
            if 1 <= len(distinct_vals) <= 16 and max_str_len <= 40:
                q_type = "single"
                q_obj = {
                    "id": qid,
                    "variable": col_name,
                    "text": col_name,
                    "type": "single",
                    "required": True,
                    "condition": None,
                    "purpose": purpose,
                    "analysis": "crosstab",
                    "choices": [{"code": dv, "label": dv} for dv in distinct_vals],
                }
            else:
                q_type = "text"
                q_obj = {
                    "id": qid,
                    "variable": col_name,
                    "text": col_name,
                    "type": "text",
                    "required": False,
                    "condition": None,
                    "purpose": "open_text",
                    "analysis": "withheld",
                    "choices": [],
                }

        questions.append(q_obj)
        col_specs.append((col_name, qid, q_type))

    wrapped_rows: list[SimpleNamespace] = []
    for r_idx, row_dict in enumerate(working_rows):
        answers: dict[str, Any] = {}
        visibility: dict[str, bool] = {}
        for col_name, qid, q_type in col_specs:
            visibility[qid] = True
            if q_type == "text":
                continue
            raw_cell = row_dict.get(col_name, "").strip()
            if not raw_cell:
                answers[qid] = None
                continue
            if q_type == "likert":
                num = _try_float(raw_cell)
                answers[qid] = int(round(num)) if num is not None else None
            elif q_type == "number":
                answers[qid] = _try_float(raw_cell)
            elif q_type == "single":
                num = _try_float(raw_cell)
                if num is not None and abs(num - round(num)) < 1e-9 and int(round(num)) in (0, 1):
                    answers[qid] = str(int(round(num)))
                else:
                    answers[qid] = _clean_outbound(raw_cell)[:48]
        wrapped_rows.append(SimpleNamespace(id=f"row-{r_idx}", answers=answers, visibility=visibility))

    digest = fingerprint({
        "version": 2,
        "title": project_title,
        "classification": "actual",
        "questions": questions,
        "rows": [[r.answers, r.visibility] for r in wrapped_rows],
    })
    sandbox = StatisticalSandbox(
        questions=questions,
        raw_responses=wrapped_rows,
        dataset_ref=f"ide-csv:{digest[:12]}",
        dataset_sha256=digest,
        classification="actual",
    )
    return sandbox, qc_ledger


def _select_ptc_modeling_roles(sandbox: StatisticalSandbox) -> dict[str, Any]:
    non_text = [q for q in sandbox.questions if isinstance(q, dict) and q.get("type") != "text" and q.get("variable")]
    usable = [
        q
        for q in non_text
        if str(q.get("purpose") or "").lower() not in ("screening", "attention", "open_text")
    ]
    if len(usable) < 2:
        usable = list(non_text)

    inspect_vars = [str(q["variable"]) for q in non_text]
    likert_qs = [q for q in usable if q.get("type") == "likert"]
    number_qs = [q for q in usable if q.get("type") == "number"]
    single_qs = [q for q in usable if q.get("type") == "single"]

    explicit_outcomes = [
        str(q["variable"])
        for q in usable
        if str(q.get("purpose") or "").lower() == "outcome" and q.get("type") in ("number", "likert")
    ]
    explicit_scale = [
        str(q["variable"])
        for q in likert_qs
        if str(q.get("purpose") or "").lower() in ("scale", "scale_trap")
    ]

    if explicit_outcomes:
        outcome_var = explicit_outcomes[0]
    elif number_qs:
        outcome_var = str(number_qs[-1]["variable"])
    elif likert_qs:
        outcome_var = str(likert_qs[-1]["variable"])
    else:
        outcome_var = ""

    if len(explicit_scale) >= 2:
        scale_vars = [v for v in explicit_scale if v != outcome_var]
    else:
        candidate_likerts = [str(q["variable"]) for q in likert_qs if str(q["variable"]) != outcome_var]
        scale_vars = candidate_likerts[:5] if len(candidate_likerts) >= 2 else []

    scale_set = set(scale_vars)
    base_predictors = [
        str(q["variable"])
        for q in usable
        if q.get("type") in ("number", "likert")
        and str(q["variable"]) != outcome_var
        and str(q["variable"]) not in scale_set
    ][:6]

    if not base_predictors and len(scale_vars) < 2:
        base_predictors = [
            str(q["variable"])
            for q in non_text
            if q.get("type") in ("number", "likert") and str(q["variable"]) != outcome_var
        ][:6]

    preferred_groups = [
        str(q["variable"])
        for q in single_qs
        if str(q.get("purpose") or "").lower() not in ("binary_outcome",)
        and str(q["variable"]) != outcome_var
    ]
    group_vars = preferred_groups if preferred_groups else [
        str(q["variable"]) for q in single_qs if str(q["variable"]) != outcome_var
    ]

    primary_pred = base_predictors[0] if base_predictors else (scale_vars[0] if scale_vars else "")
    return {
        "inspect_vars": inspect_vars,
        "scale_vars": scale_vars,
        "outcome_var": outcome_var,
        "base_predictors": base_predictors,
        "primary_pred": primary_pred,
        "group_vars": group_vars[:2],
    }


def _build_ide_ptc_program(roles: dict[str, Any], *, n_active: int) -> str:
    lit_inspect = json.dumps(roles["inspect_vars"], ensure_ascii=False)
    lit_scale = json.dumps(roles["scale_vars"], ensure_ascii=False)
    lit_outcome = json.dumps(roles["outcome_var"], ensure_ascii=False)
    lit_preds = json.dumps(roles["base_predictors"], ensure_ascii=False)
    lit_primary = json.dumps(roles["primary_pred"], ensure_ascii=False)
    lit_groups = json.dumps(roles["group_vars"], ensure_ascii=False)

    lines = [
        f"inspect_vars = {lit_inspect}",
        f"scale_vars = {lit_scale}",
        f"outcome_var = {lit_outcome}",
        f"base_predictors = {lit_preds}",
        f"primary_pred = {lit_primary}",
        f"group_vars = {lit_groups}",
        f"n_active = {int(n_active)}",
        "dist_res = tools.inspect_distribution(variables=inspect_vars)",
        'emit("distribution_snapshot", dist_res.get("snapshot_id", ""))',
        "reg_predictors = list(base_predictors)",
        "if len(scale_vars) >= 2:",
        '    rel_init = tools.purify_scale_reliability(construct_name="核心感知构念", variables=scale_vars, drop_negative_or_low_citc=False)',
        '    rel_diags = rel_init.get("diagnostics", [])',
        '    has_citc_issue = any(("CITC" in str(d)) for d in rel_diags)',
        "    rel_final = rel_init",
        "    if has_citc_issue:",
        '        note("检出校正题总相关异常题项，自动分支执行量表纯化并重算合成构念。")',
        '        rel_final = tools.purify_scale_reliability(construct_name="核心感知构念", variables=scale_vars, drop_negative_or_low_citc=True)',
        '    c_var = rel_final.get("construct_variable")',
        "    if c_var:",
        "        reg_predictors = [c_var] + [p for p in reg_predictors if p != c_var]",
        "        primary_pred = c_var",
        "    elif len(reg_predictors) == 0:",
        "        reg_predictors = [v for v in scale_vars if v != outcome_var]",
        "if outcome_var and len(reg_predictors) >= 1:",
        "    ols_res = tools.fit_linear_regression(outcome=outcome_var, predictors=reg_predictors, ridge_lambda=0.0)",
        '    ols_diags = ols_res.get("diagnostics", [])',
        '    has_high_vif = any(("HIGH_VIF_COLLINEARITY" in str(d)) for d in ols_diags)',
        "    reg_final = ols_res",
        "    if has_high_vif:",
        '        note("检出多重共线性方差膨胀因子超标，自动分支切换岭回归稳健估计。")',
        "        reg_final = tools.fit_linear_regression(outcome=outcome_var, predictors=reg_predictors, ridge_lambda=1.0)",
        '    emit("regression_snapshot", reg_final.get("snapshot_id", ""))',
        "if outcome_var and len(group_vars) >= 1:",
        "    if primary_pred and n_active >= 16:",
        "        sub_res = tools.scan_subgroup_heterogeneity(outcome=outcome_var, predictor=primary_pred, moderators=group_vars)",
        '        if sub_res.get("status") == "error":',
        '            tools.test_group_difference(outcome=outcome_var, group_var=group_vars[0], method="auto")',
        "    else:",
        '        tools.test_group_difference(outcome=outcome_var, group_var=group_vars[0], method="auto")',
        'RESULT = {"outcome": outcome_var, "predictors": reg_predictors, "groups": group_vars}',
    ]
    return "\n".join(lines)


def _build_distribution_spill_payload(raw_data: dict[str, Any]) -> dict[str, Any]:
    """Expand inspect_distribution output into a rich multi-row paginatable statistical audit table."""
    snap_id = str(raw_data.get("snapshot_id") or "")
    col_stats = raw_data.get("columns") if isinstance(raw_data.get("columns"), list) else []
    detail_rows: list[list[Any]] = []
    for col in col_stats:
        if not isinstance(col, dict):
            continue
        var_name = _clean_outbound(str(col.get("variable") or ""))
        kind = str(col.get("type") or "number")
        n_shown = int(col.get("n_shown") or 0)
        n_valid = int(col.get("n_valid") or 0)
        n_missing = int(col.get("n_missing") or 0)
        if kind in ("number", "likert"):
            mean_v = col.get("mean")
            sd_v = col.get("sd")
            med_v = col.get("median")
            iqr_v = col.get("iqr")
            skew_v = col.get("skewness")
            kurt_v = col.get("kurtosis")
            floor_pct = col.get("floor_pct")
            ceil_pct = col.get("ceiling_pct")
            skew_flag = "偏态显著(|偏度|>1.2)" if isinstance(skew_v, (int, float)) and abs(float(skew_v)) > 1.2 else "对称适中"
            detail_rows.append([
                var_name,
                "集中与离散总览",
                "量表题" if kind == "likert" else "连续数值",
                n_valid,
                f"均值={mean_v} / 标准差={sd_v}",
                f"缺失={n_missing}/{n_shown}",
                f"偏度={skew_v}（{skew_flag}）",
            ])
            detail_rows.append([
                var_name,
                "分位数与稳健位置",
                "量表题" if kind == "likert" else "连续数值",
                n_valid,
                f"中位数={med_v} / 四分位距={iqr_v}",
                f"峰度={kurt_v}",
                "中位稳健参考",
            ])
            detail_rows.append([
                var_name,
                "底端与顶端聚集度",
                "量表题" if kind == "likert" else "连续数值",
                n_valid,
                f"最低值占比={floor_pct}%",
                f"最高值占比={ceil_pct}%",
                "地板/天花板效应核查",
            ])
        else:
            top_cat = _clean_outbound(str(col.get("top_category") or "-"))
            top_pct = col.get("top_percent")
            detail_rows.append([
                var_name,
                "分类众数总览",
                "分类单选题",
                n_valid,
                f"众数类别={top_cat}",
                f"众数占比={top_pct}%（缺失={n_missing}）",
                "分类均衡度核查",
            ])
            for freq in (col.get("frequencies") or [])[:12]:
                if isinstance(freq, dict):
                    f_code = _clean_outbound(str(freq.get("code") or ""))
                    f_cnt = int(freq.get("count") or 0)
                    f_pct = freq.get("percent")
                    detail_rows.append([
                        var_name,
                        f"类别频数（{f_code}）",
                        "分类子项",
                        f_cnt,
                        f"频数 n={f_cnt}",
                        f"占比={f_pct}%",
                        "满足最小单元门槛" if f_cnt >= 5 else "稀疏单元预警(n<5)",
                    ])

    if not detail_rows:
        base_tbl = raw_data.get("table") if isinstance(raw_data.get("table"), dict) else {}
        return {
            "snapshot_id": snap_id,
            "operator": "inspect_distribution",
            "title": "全变量分布与偏态审计详表",
            "summary": _clean_outbound(str(raw_data.get("summary") or "")),
            "diagnostics": list(raw_data.get("diagnostics") or []),
            "table": {
                "headers": _clean_outbound_obj(list(base_tbl.get("headers") or [])),
                "rows": _clean_outbound_obj(list(base_tbl.get("rows") or [])),
            },
        }

    return {
        "snapshot_id": snap_id,
        "operator": "inspect_distribution",
        "title": "全变量分布与偏态审计详表",
        "n_effective": raw_data.get("n_effective", 0),
        "summary": _clean_outbound(str(raw_data.get("summary") or "")),
        "diagnostics": list(raw_data.get("diagnostics") or []),
        "metrics": _clean_outbound_obj(list(raw_data.get("metrics") or [])),
        "table": {
            "headers": ["变量名称", "观测维度", "题项类型", "样本频数", "核心统计量", "分布占比与峰度", "审计判定"],
            "rows": detail_rows,
        },
    }


def _build_regression_spill_payload(
    raw_data: dict[str, Any],
    *,
    prior_ols_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build a complete paginatable regression coefficient, VIF, and OLS-vs-Ridge diagnostic table."""
    snap_id = str(raw_data.get("snapshot_id") or "")
    base_tbl = raw_data.get("table") if isinstance(raw_data.get("table"), dict) else {}
    headers = [
        "估计模型阶段",
        "解释变量/诊断项",
        "非标准化系数 B",
        "稳健标准误 SE",
        "标准化 β",
        "t / 统计量",
        "显著性 p 值",
        "95% 置信区间",
        "共线性 VIF",
    ]
    rows: list[list[Any]] = []

    params = raw_data.get("params") if isinstance(raw_data.get("params"), dict) else {}
    ridge_val = float(params.get("ridge_lambda") or 0.0)
    cur_stage = f"岭回归稳健模型(λ={ridge_val})" if ridge_val > 0 else "基准稳健OLS模型"

    if prior_ols_data is not None and ridge_val > 0:
        ols_tbl = prior_ols_data.get("table") if isinstance(prior_ols_data.get("table"), dict) else {}
        for r in (ols_tbl.get("rows") or []):
            if isinstance(r, list) and len(r) >= 8:
                rows.append(["共线诊断前基准OLS", *[_clean_outbound_obj(cell) for cell in r[:8]]])

    for r in (base_tbl.get("rows") or []):
        if isinstance(r, list) and len(r) >= 8:
            rows.append([cur_stage, *[_clean_outbound_obj(cell) for cell in r[:8]]])

    for metric in (raw_data.get("metrics") or []):
        if isinstance(metric, dict):
            rows.append([
                "模型整体拟合指标",
                _clean_outbound(str(metric.get("label") or "")),
                metric.get("value"),
                "-",
                "-",
                "-",
                "-",
                f"有效样本 n={raw_data.get('n_effective', 0)}",
                str(raw_data.get("cov_estimator") or "HC1"),
            ])

    return {
        "snapshot_id": snap_id,
        "operator": "fit_linear_regression",
        "title": "回归系数与共线性稳健诊断详表",
        "n_effective": raw_data.get("n_effective", 0),
        "summary": _clean_outbound(str(raw_data.get("summary") or "")),
        "diagnostics": list(raw_data.get("diagnostics") or []),
        "metrics": _clean_outbound_obj(list(raw_data.get("metrics") or [])),
        "table": {
            "headers": headers,
            "rows": rows,
        },
    }


def execute_ide_harness_stream_events(
    *,
    user_id: str,
    prompt: str,
    project_id: str | None = None,
    csv_text: str | None = None,
    project_title: str = "实证调研项目",
    mentions: list[dict[str, Any]] | None = None,
) -> Iterator[tuple[str, dict[str, Any]]]:
    """Stream real Harness v2 PTC statistical execution, lossless spill archiving, and receipt audit events."""
    clean_prompt, clean_title, clean_csv, safe_mentions = validate_ide_harness_request_fields(
        prompt=prompt,
        project_title=project_title,
        csv_text=csv_text,
        mentions=mentions,
    )
    user_store = _get_or_create_user_spill_store(user_id)
    eff_project_id = str(project_id).strip() if project_id and str(project_id).strip() else "ide-live-workspace"

    plan = build_ide_pipeline_plan(
        project_id=eff_project_id,
        prompt=clean_prompt,
        mentions=safe_mentions,
        has_dataset=clean_csv is not None,
        csv_preview=clean_csv,
    )
    yield ("plan_ready", _clean_outbound_obj(plan))

    if clean_csv is not None:
        sandbox, qc_ledger = _build_sandbox_from_csv(csv_text=clean_csv, project_title=clean_title)
        qc_summary = _clean_outbound(str(qc_ledger.get("summary") or "已完成四阶数据质量控制。"))
    else:
        bench_title, bench_questions, bench_rows = build_planted_trap_benchmark()
        sandbox = build_inline_sandbox(
            title=clean_title or bench_title,
            questions=bench_questions,
            rows=bench_rows,
            classification="simulated",
        )
        qc_res = sandbox.apply_cleaning_pipeline(
            min_valid_ratio=0.70,
            drop_straightliners=True,
            min_likert_for_straightline=4,
        )
        qc_summary = _clean_outbound(str(qc_res.data.get("summary") or "已完成样本质量清洗与直线作答剔除。"))

    yield (
        "step_progress",
        {
            "stepIndex": 1,
            "totalSteps": 4,
            "label": "四阶数据质量控制与随机性核验",
            "detail": qc_summary,
        },
    )

    roles = _select_ptc_modeling_roles(sandbox)
    ptc_program = _build_ide_ptc_program(roles, n_active=len(sandbox.active_rows))

    yield (
        "step_progress",
        {
            "stepIndex": 2,
            "totalSteps": 4,
            "label": "条件化统计建模与长表无损归档",
            "detail": _clean_outbound(
                f"围绕因变量“{roles['outcome_var'] or '核心结果指标'}”执行多步条件检验，"
                "自动监测负向题总相关与多重共线性并归档完整长表。"
            ),
        },
    )

    raw_registry = sandbox.tool_registry()
    pending_spills_by_seq: dict[int, dict[str, Any]] = {}
    subcall_counter = 0
    prior_ols_unclipped: dict[str, Any] | None = None

    def _make_wrapped_tool(tool_name: str, raw_fn: Any):
        def _wrapped(**kwargs: Any) -> ToolResult:
            nonlocal subcall_counter, prior_ols_unclipped
            subcall_counter += 1
            cur_seq = subcall_counter
            raw_res: ToolResult = raw_fn(**kwargs)
            full_data = deepcopy(raw_res.data)
            snap_id = str(full_data.get("snapshot_id") or "")

            if tool_name == "inspect_distribution" and full_data.get("status") != "error":
                dist_payload = _build_distribution_spill_payload(full_data)
                ref: SpillRef = user_store.put(dist_payload, tool_name="inspect_distribution")
                clipped = spill_or_clip_observation(
                    dist_payload,
                    spill_store=user_store,
                    tool_name="inspect_distribution",
                    max_inline_bytes=IDE_SPILL_MAX_INLINE_BYTES,
                )
                pending_spills_by_seq[cur_seq] = {
                    "uri": ref.uri,
                    "toolName": "inspect_distribution",
                    "title": "全变量分布与偏态审计详表",
                    "totalRows": ref.row_count,
                    "byteLength": ref.byte_length,
                    "snapshotId": snap_id,
                }
                return ToolResult(
                    data=clipped,
                    artifact_refs=list(raw_res.artifact_refs),
                    evidence_refs=list(raw_res.evidence_refs),
                    classification=raw_res.classification,
                )

            if tool_name == "fit_linear_regression" and full_data.get("status") != "error":
                diags = [str(d) for d in (full_data.get("diagnostics") or [])]
                ridge_lam = float(kwargs.get("ridge_lambda") or 0.0)
                will_branch_to_ridge = ridge_lam == 0.0 and any("HIGH_VIF_COLLINEARITY" in d for d in diags)
                if will_branch_to_ridge:
                    prior_ols_unclipped = full_data
                else:
                    reg_payload = _build_regression_spill_payload(full_data, prior_ols_data=prior_ols_unclipped)
                    ref = user_store.put(reg_payload, tool_name="fit_linear_regression")
                    clipped_reg = spill_or_clip_observation(
                        reg_payload,
                        spill_store=user_store,
                        tool_name="fit_linear_regression",
                        max_inline_bytes=IDE_SPILL_MAX_INLINE_BYTES,
                    )
                    pending_spills_by_seq[cur_seq] = {
                        "uri": ref.uri,
                        "toolName": "fit_linear_regression",
                        "title": "回归系数与共线性稳健诊断详表",
                        "totalRows": ref.row_count,
                        "byteLength": ref.byte_length,
                        "snapshotId": snap_id,
                    }
                    return ToolResult(
                        data=clipped_reg,
                        artifact_refs=list(raw_res.artifact_refs),
                        evidence_refs=list(raw_res.evidence_refs),
                        classification=raw_res.classification,
                    )

            clipped_default = spill_or_clip_observation(
                full_data,
                spill_store=user_store,
                tool_name=tool_name,
                max_inline_bytes=IDE_SPILL_MAX_INLINE_BYTES,
            )
            return ToolResult(
                data=clipped_default,
                artifact_refs=list(raw_res.artifact_refs),
                evidence_refs=list(raw_res.evidence_refs),
                classification=raw_res.classification,
            )

        return _wrapped

    wrapped_bindings = {t_name: _make_wrapped_tool(t_name, t_fn) for t_name, t_fn in raw_registry.items()}
    ptc_runtime = StatisticalPtcRuntime()
    outcome, _ = ptc_runtime.run_program(
        ptc_program,
        bindings=wrapped_bindings,
        max_calls=12,
        max_loop_steps=128,
    )

    ptc_receipts: list[dict[str, Any]] = []
    spill_refs: list[dict[str, Any]] = []
    all_snap_ids: list[str] = []

    for rec in outcome.receipts:
        clean_rec_summary = _clean_outbound(rec.summary)
        subcall_event = {
            "seq": rec.seq,
            "tool": rec.tool,
            "snapshotId": rec.snapshot_id,
            "diagnostics": list(rec.diagnostics),
            "ok": rec.ok,
            "summary": clean_rec_summary,
        }
        ptc_receipts.append(subcall_event)
        if rec.ok and rec.snapshot_id and rec.snapshot_id not in all_snap_ids:
            all_snap_ids.append(rec.snapshot_id)
        yield ("ptc_subcall", subcall_event)

        spill_meta = pending_spills_by_seq.get(rec.seq)
        if spill_meta is not None:
            clean_spill = _clean_outbound_obj(spill_meta)
            spill_refs.append(clean_spill)
            yield ("spill_archived", clean_spill)

    raw_summary = (
        f"已完成“{clean_title}”多步条件统计核验：有效分析样本 n={len(sandbox.active_rows)}，"
        f"共执行 {len(ptc_receipts)} 项统计检验、签发 {len(all_snap_ids)} 项实证快照，"
        f"无损归档 {len(spill_refs)} 张可分页长表。"
    )
    if outcome.stdout_lines:
        raw_summary += " " + " ".join(_clean_outbound(line) for line in outcome.stdout_lines)
    clean_summary = _clean_outbound(raw_summary)

    audit = verify_turn_claim_receipts(
        claimed_snapshot_ids=all_snap_ids,
        active_receipts=sandbox.receipts,
        summary_text=clean_summary,
    )
    yield (
        "step_progress",
        {
            "stepIndex": 3,
            "totalSteps": 4,
            "label": "实证快照回执一致性核验",
            "detail": _clean_outbound(
                f"已完成 {len(audit['verified_snapshots'])}/{len(all_snap_ids)} 项统计快照指纹对账与学术表述洁净核查。"
            ),
        },
    )

    registered_results = _clean_outbound_obj(export_registered_results(sandbox))
    recs = synthesize_national_award_recommendations(
        sandbox,
        geography="",
        goal=clean_prompt,
    )
    clean_recommendations = _clean_outbound_obj(list(recs.get("actionable_recommendations") or [])[:4])

    yield (
        "step_progress",
        {
            "stepIndex": 4,
            "totalSteps": 4,
            "label": "横截面因果克制结论与行动建议合成",
            "detail": _clean_outbound(
                f"已导出 {len(registered_results)} 项注册统计结果与 {len(clean_recommendations)} 条四要素落地建议。"
            ),
        },
    )

    completed_payload = {
        "status": "completed",
        "harnessVersion": "2.0",
        "engine": "backend-harness-v2",
        "summary": clean_summary,
        "snapshotIds": all_snap_ids,
        "ptcSubCallCount": len(ptc_receipts),
        "ptcReceipts": ptc_receipts,
        "spillRefs": spill_refs,
        "registeredResults": registered_results,
        "recommendations": clean_recommendations,
        "qcSummary": qc_summary,
        "specialistLoraRoutes": deepcopy(HARNESS_SPECIALIST_LORA_ROUTES),
        "prefixCachePreserved": True,
        "receiptAuditPassed": bool(audit["passed"]),
    }
    yield ("completed", _clean_outbound_obj(completed_payload))


def read_ide_spill_slice(
    *,
    user_id: str,
    spill_uri: str,
    row_offset: int = 0,
    row_limit: int = 25,
    field_path: str = "",
) -> dict[str, Any]:
    """Read a paginated table page or field slice from the caller's tenant-isolated spill store."""
    uid = str(user_id or "").strip()
    store = _get_existing_user_spill_store(uid)
    if store is None:
        raise ApiError(404, "spill_not_found", "未找到对应的长表归档记录，或该记录不属于当前账号会话。")

    clean_uri = str(spill_uri or "").strip()
    try:
        res = store.read_slice(
            clean_uri,
            session_id=uid,
            row_offset=row_offset,
            row_limit=row_limit,
            field_path=field_path,
        )
    except ValueError:
        raise ApiError(404, "spill_not_found", "未找到对应的长表归档记录，或该记录不属于当前账号会话。") from None

    d = res.data
    mode = str(d.get("mode") or "table_page")
    headers = _clean_outbound_obj(list(d.get("headers") or []))
    rows = _clean_outbound_obj(list(d.get("rows") or []))
    r_offset = int(d.get("row_offset", row_offset))
    r_limit = int(d.get("row_limit", row_limit))
    total_rows = int(d.get("total_rows", len(rows)))
    has_more = bool(d.get("has_more", False))
    next_row_offset = d.get("next_row_offset")
    slice_json = _clean_outbound_obj(str(d.get("slice_json") or ""), _key="sliceJson")
    resolved_field = str(d.get("field_path") or field_path or "")
    snap_id = str(res.evidence_refs[0]) if res.evidence_refs else ""

    if mode == "table_page":
        if rows:
            end_row = r_offset + len(rows)
            summary = f"已分页读取长表归档 {clean_uri}（第 {r_offset + 1} 至 {end_row} 行，共 {total_rows} 行）。"
        else:
            summary = f"已读取长表归档 {clean_uri} 分页（起始行偏移 {r_offset} 超出总行数 {total_rows}）。"
    elif mode == "field_slice":
        c_off = int(d.get("char_offset", 0))
        total_chars = int(d.get("total_chars", len(slice_json)))
        summary = f"已读取长表归档 {clean_uri} 字段 {resolved_field} 分片（起始字符 {c_off}，共 {total_chars} 字符）。"
    else:
        total_chars = int(d.get("total_chars", len(slice_json)))
        summary = f"已读取长表归档 {clean_uri} 原始结构分片（共 {total_chars} 字符）。"

    return {
        "spillUri": str(d.get("spill_uri") or clean_uri),
        "mode": mode,
        "headers": headers,
        "rows": rows,
        "rowOffset": r_offset,
        "rowLimit": r_limit,
        "totalRows": total_rows,
        "hasMore": has_more,
        "nextRowOffset": next_row_offset,
        "sliceJson": slice_json,
        "fieldPath": resolved_field,
        "snapshotId": snap_id,
        "summary": _clean_outbound(summary),
    }
