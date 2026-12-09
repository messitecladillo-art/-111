"""Deterministic IDE multi-step file pipeline planner with optional inline four-stage QC preview."""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from evix_mcp.tools import MAX_INLINE_CSV_BYTES, McpToolError, run_four_stage_qc_csv_text
from shared.contracts import text as validate_text
from shared.errors import ApiError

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
)


def _clean_outbound(raw: str) -> str:
    val = raw.translate(_FORBIDDEN_BRACKET_MAP)
    for pat, repl in _JARGON_CLEAN_RULES:
        val = pat.sub(repl, val)
    return re.sub(r"\s{2,}", " ", val).strip()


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
        # Context-aware fallback based on workspace readiness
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

    # Optional deterministic 4-stage QC preview when inline CSV preview is supplied and QC is requested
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
                "summary": qc_ledger["summary"],
            }
        except McpToolError as exc:
            raise ApiError(422, exc.code, exc.message) from None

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
