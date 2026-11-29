"""Official EVI-X Proprietary Neural Model Presets & Silicon Anti-Collapse Calibration Registry.

Top-level pure-stdlib module under `multi_agent` (zero cross-role imports).
Bridges Colab A100/H100 trained LoRA models (`EVI-X-Critic-*`, `EVI-X-Writer-*`, `EVI-X-Silicon-14B`)
into EVI-X's existing OpenAI-compatible `provider="compatible"` model service configuration
(`apps/backend/src/infrastructure/llm.py`) and exposes Stage 3 silicon calibration profiles.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

NEURAL_PRESETS_SCHEMA_VERSION: str = "EvixNeuralModelPresets/v1"

DEFAULT_SILICON_ANTI_COLLAPSE_PROMPT: str = (
    "你正在参与一份匿名市场调查问卷预测试。请严格代入画像中的具体处境、预算约束、怀疑态度或偏好差异作答。"
    "真实人群中存在明显分歧——有人会因价格/质量/体验顾虑打 1–2 分，有人持中立态度打 3 分，也有人高度认可打 4–5 分。"
    "严禁出于礼貌或中庸习惯性全部选 4 分。必须只输出合法 JSON，键名为题项英文 ID，值为 1 到 5 的整数。"
)

EVIX_NEURAL_MODEL_PRESETS: tuple[dict[str, Any], ...] = (
    {
        "presetId": "evix-core-14b-flagship",
        "displayName": "EVI-X-Core-14B (统一五能力旗舰模型 · SFT+DPO+GRPO)",
        "roleBinding": "all_roles",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-core-14b",
        "trainingStage": "5-Task Unified SFT(r=64) + Multi-Task DPO + Online GRPO(pre_submission + jury_rubric)",
        "recommendedTemperature": 0.20,
        "recommendedMaxOutputTokens": 4096,
        "capabilities": [
            "research_blueprint_architect",
            "questionnaire_engineer",
            "semantic_redteam",
            "academic_prose_rewrite",
            "silicon_pretest_respondent",
        ],
    },
    {
        "presetId": "evix-critic-14b-grpo",
        "displayName": "EVI-X-Critic-14B (RLVR 语义红队与评委审稿)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-critic-14b",
        "trainingStage": "SFT + DPO + GRPO(pre_submission_rules + jury_rubric_rules)",
        "recommendedTemperature": 0.15,
        "recommendedMaxOutputTokens": 1536,
        "capabilities": ["semantic_redteam", "table_text_contradiction", "defense_qa_attack"],
    },
    {
        "presetId": "evix-writer-14b-grpo",
        "displayName": "EVI-X-Writer-14B (RLVR 国奖学术精修与因果克制)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-writer-14b",
        "trainingStage": "SFT + DPO + GRPO(zero_hallucination + causal_restraint)",
        "recommendedTemperature": 0.25,
        "recommendedMaxOutputTokens": 3072,
        "capabilities": ["academic_prose_rewrite", "evidence_bound_drafting", "anti_fluff_action_plan"],
    },
    {
        "presetId": "evix-critic-32b-flagship",
        "displayName": "EVI-X-Critic-32B (旗舰级语义红队评委)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-32B-Instruct",
        "vllmServedModelName": "evix-critic-32b",
        "trainingStage": "NF4-LoRA SFT + DPO + GRPO",
        "recommendedTemperature": 0.10,
        "recommendedMaxOutputTokens": 2048,
        "capabilities": ["semantic_redteam", "deep_cross_chapter_audit", "defense_qa_attack"],
    },
    {
        "presetId": "evix-writer-32b-flagship",
        "displayName": "EVI-X-Writer-32B (旗舰级国奖长文精修)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-32B-Instruct",
        "vllmServedModelName": "evix-writer-32b",
        "trainingStage": "NF4-LoRA SFT + DPO + GRPO",
        "recommendedTemperature": 0.20,
        "recommendedMaxOutputTokens": 4096,
        "capabilities": ["academic_prose_rewrite", "evidence_bound_drafting", "policy_brief_synthesis"],
    },
    {
        "presetId": "evix-silicon-14b",
        "displayName": "EVI-X-Silicon-14B (防 Likert-4 坍缩硅基受访者)",
        "roleBinding": "survey_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-silicon-14b",
        "trainingStage": "Inverse-Frequency Distribution-Calibrated LoRA SFT",
        "recommendedTemperature": 0.80,
        "recommendedMaxOutputTokens": 256,
        "capabilities": ["silicon_pretest_respondent", "anti_likert4_collapse"],
        "provenanceWarning": "硅基预测试仅用于问卷探针与跳题体检，严禁冒充一手真人抽样调查数据。",
    },
)

PRESET_BY_ID: dict[str, dict[str, Any]] = {p["presetId"]: p for p in EVIX_NEURAL_MODEL_PRESETS}


def list_neural_model_presets(role_binding: str | None = None) -> list[dict[str, Any]]:
    if not role_binding:
        return [dict(p) for p in EVIX_NEURAL_MODEL_PRESETS]
    return [dict(p) for p in EVIX_NEURAL_MODEL_PRESETS if p["roleBinding"] == role_binding]


def build_compatible_service_config(
    preset_id: str,
    base_url: str,
    *,
    max_output_tokens: int | None = None,
) -> dict[str, Any]:
    """Build an OpenAI-compatible model_services config payload validated for `infrastructure/llm.py`."""
    preset = PRESET_BY_ID.get(preset_id)
    if preset is None:
        raise ValueError(f"Unknown EVI-X neural preset: {preset_id}")
    cleaned_url = (base_url or "").strip().rstrip("/")
    parsed = urlsplit(cleaned_url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("Custom vLLM base_url must be a valid https:// endpoint (e.g. https://<host>/v1)")
    tokens = int(max_output_tokens or preset["recommendedMaxOutputTokens"])
    if not 64 <= tokens <= 16384:
        raise ValueError("max_output_tokens must be between 64 and 16384")
    return {
        "provider": "compatible",
        "baseUrl": cleaned_url,
        "model": preset["vllmServedModelName"],
        "maxOutputTokens": tokens,
        "presetId": preset["presetId"],
        "roleBinding": preset["roleBinding"],
        "recommendedTemperature": preset["recommendedTemperature"],
    }


def load_silicon_calibration_profile(config_path: str | Path | None = None) -> dict[str, Any]:
    """Load Stage 3 silicon fidelity calibration profile with safe anti-collapse defaults."""
    candidates: list[Path] = []
    if config_path is not None:
        candidates.append(Path(config_path))
    env_p = os.getenv("EVIX_SILICON_CALIBRATION_PATH", "").strip()
    if env_p:
        candidates.append(Path(env_p))
    candidates.extend([
        Path(__file__).resolve().parents[4] / "corpus-source" / "award-rag" / "silicon_calibration_config.json",
        Path.home() / "evix-a100-studio" / "deliverables" / "stage3_silicon_calibration" / "silicon_calibration_config.json",
    ])
    for cand in candidates:
        if cand.is_file():
            try:
                raw = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(raw, dict) and raw.get("recommended_profile"):
                    return {
                        "schema": NEURAL_PRESETS_SCHEMA_VERSION,
                        "source": str(cand),
                        "calibrated": True,
                        "provenanceNotice": str(
                            raw.get("provenance_notice")
                            or "Simulated silicon pretest outputs must never replace human fieldwork."
                        ),
                        "recommendedProfile": raw["recommended_profile"],
                        "antiCollapseSystemPrompt": str(
                            raw.get("anti_collapse_system_prompt") or DEFAULT_SILICON_ANTI_COLLAPSE_PROMPT
                        ),
                    }
            except Exception:
                pass
    return {
        "schema": NEURAL_PRESETS_SCHEMA_VERSION,
        "source": "builtin_default",
        "calibrated": False,
        "provenanceNotice": "Simulated silicon pretest outputs must never replace human fieldwork.",
        "recommendedProfile": {
            "model_id": "Qwen/Qwen2.5-14B-Instruct",
            "prompt_mode": "calibrated",
            "temperature": 0.8,
        },
        "antiCollapseSystemPrompt": DEFAULT_SILICON_ANTI_COLLAPSE_PROMPT,
    }
