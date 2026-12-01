"""Official EVI-X Proprietary Neural Model Presets & Silicon Anti-Collapse Calibration Registry.

Top-level pure-stdlib module under `multi_agent` (zero cross-role imports).
Bridges Colab A100/H100 trained LoRA models (`EVI-X-Critic-*`, `EVI-X-Writer-*`, `EVI-X-Silicon-14B`)
into EVI-X's existing OpenAI-compatible `provider="compatible"` model service configuration
(`apps/backend/src/infrastructure/llm.py`) and exposes Stage 3 silicon calibration profiles.
"""
from __future__ import annotations

from copy import deepcopy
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
        "serviceCapabilities": ["research", "questionnaire", "report", "defense"],
        "displayName": "EVI-X-Core-14B (统一五能力旗舰模型 · 全面越级击败 72B-AWQ)",
        "roleBinding": "all_roles",
        "provenanceWarning": "硅基预测试仅用于 evix_synthetic_reference_benchmark 合成参考基准，不能作为一手真人调查数据。",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-core-14b",
        "artifactPath": "wave6_flagship/EVI-X-Core-14B/final_adapter",
        "trainingStage": "5-Task Clean-Base Packed BF16 LoRA SFT (r=64, 3,978 zero-leakage examples, no DPO)",
        "verifiedBenchmarks": {
            "taskA_needleCriticF1": 0.9948,
            "taskA_precision": 1.0,
            "taskA_vsBare72bAwqF1": 0.8808,
            "taskA_mcnemarP": 3e-6,
            "taskB_siliconFidelityT1_2": 86.53,
            "taskB_vsBare72bAwq": 48.38,
            "taskC_humanProb": 0.9999,
            "taskC_numRetention": 0.9100,
            "taskD_defectExcisionRate": 0.9600,
            "taskD_exactCleanRestore": "42/50",
            "taskD_numRetention": 0.9978,
            "taskD_hallucinatedDecPerPara": 0.02,
            "taskD_vsBare72bAwqHallucinatedDec": 3.74,
        },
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
        "presetId": "evix-critic-v2-14b-grpo",
        "serviceCapabilities": ["report", "defense"],
        "displayName": "EVI-X-Critic-v2-14B-GRPO (零误报大海捞针审稿专家 · F1 0.9895)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-critic-v2-14b",
        "artifactPath": "wave5_judge_grpo/EVI-X-Critic-v2-14B/best_adapter_grpo_9895",
        "trainingStage": "Clean-Base Needle SFT(r=64) + Verifiable Online GRPO (holdout n=160: Prec 1.0000, Rec 0.9792, F1 0.9895, FP=0 vs bare 72B-AWQ 0.8808, McNemar p=6e-6)",
        "verifiedBenchmarks": {
            "taskA_needleCriticF1": 0.9895,
            "taskA_precision": 1.0,
            "taskA_falsePositives": 0,
            "taskA_mcnemarVs72bP": 6e-6,
        },
        "recommendedTemperature": 0.05,
        "recommendedMaxOutputTokens": 1536,
        "capabilities": ["needle_defect_audit", "semantic_redteam", "table_text_contradiction", "defense_qa_attack"],
    },
    {
        "presetId": "evix-writer-v3-14b-grpo",
        "serviceCapabilities": ["report"],
        "displayName": "EVI-X-Writer-v3-14B-GRPO (外科手术级国奖修复 + 99.78% 锁数字)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-writer-v3-14b",
        "artifactPath": "wave6_flagship/EVI-X-Writer-v3-14B/final_grpo_adapter",
        "trainingStage": "Clean-Base Packed BF16 SFT(r=64) + Multi-Reward Online GRPO (holdout n=50: num_ret 99.78%, pure-human 99.99%, fake_dec 0.04 vs bare 72B-AWQ 3.74, perm p=0.0005)",
        "verifiedBenchmarks": {
            "taskD_defectExcisionRate": 0.9000,
            "taskD_numRetention": 0.9978,
            "taskD_humanProb": 0.9999,
            "taskD_hallucinatedDecPerPara": 0.04,
            "taskD_permVs72bNumRetP": 0.0005,
        },
        "recommendedTemperature": 0.25,
        "recommendedMaxOutputTokens": 3072,
        "capabilities": ["surgical_defect_repair", "academic_prose_rewrite", "evidence_bound_drafting", "exact_number_lock"],
    },
    {
        "presetId": "evix-critic-14b-grpo",
        "displayName": "EVI-X-Critic-14B (Wave 1 兼容别名 · 建议优先用 Critic-v2 / Core-14B)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-critic-14b",
        "artifactPath": "wave5_judge_grpo/EVI-X-Critic-v2-14B/best_adapter_grpo_9895",
        "trainingStage": "Promoted to Wave 5 Needle SFT + Online GRPO (F1 0.9895, Prec 1.0000)",
        "recommendedTemperature": 0.10,
        "recommendedMaxOutputTokens": 1536,
        "capabilities": ["semantic_redteam", "table_text_contradiction", "defense_qa_attack"],
    },
    {
        "presetId": "evix-writer-14b-grpo",
        "displayName": "EVI-X-Writer-14B (Wave 1 兼容别名 · 建议优先用 Writer-v3 / Core-14B)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-writer-14b",
        "artifactPath": "wave6_flagship/EVI-X-Writer-v3-14B/final_grpo_adapter",
        "trainingStage": "Promoted to Wave 6 Clean-Base SFT + Multi-Reward GRPO (99.78% num_ret, 99.99% human_prob)",
        "recommendedTemperature": 0.25,
        "recommendedMaxOutputTokens": 3072,
        "capabilities": ["academic_prose_rewrite", "evidence_bound_drafting", "anti_fluff_action_plan"],
    },
    {
        "presetId": "evix-critic-32b-flagship",
        "displayName": "EVI-X-Critic-32B (兼容别名 · 指向 EVI-X-Judge-32B-SFT F1 0.9733)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-32B-Instruct",
        "vllmServedModelName": "evix-critic-32b",
        "artifactPath": "wave5_judge_grpo/EVI-X-Judge-32B/best_adapter_sft_9733",
        "trainingStage": "NF4 QLoRA (r=64) Needle-Injection SFT (no DPO; holdout Prec 1.0000, Rec 0.9479, F1 0.9733, FP=0)",
        "recommendedTemperature": 0.10,
        "recommendedMaxOutputTokens": 2048,
        "capabilities": ["semantic_redteam", "deep_cross_chapter_audit", "defense_qa_attack"],
    },
    {
        "presetId": "evix-writer-32b-flagship",
        "displayName": "EVI-X-Writer-32B (高规格 32B 预留槽位)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-32B-Instruct",
        "vllmServedModelName": "evix-writer-32b",
        "trainingStage": "Optional 32B QLoRA slot (Wave 6 verified BF16 14B Core/Writer-v3 outperforms quantized 72B-AWQ on excision & zero hallucination)",
        "recommendedTemperature": 0.20,
        "recommendedMaxOutputTokens": 4096,
        "capabilities": ["academic_prose_rewrite", "evidence_bound_drafting", "policy_brief_synthesis"],
    },
    {
        "presetId": "evix-silicon-14b",
        "serviceCapabilities": ["research"],
        "displayName": "EVI-X-Silicon-14B (防 Likert-4 坍缩硅基受访者 · 89.34 保真)",
        "roleBinding": "survey_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-silicon-14b",
        "artifactPath": "wave4_silicon_lora/EVI-X-Silicon-14B/best_adapter_sft_8934",
        "trainingStage": "Inverse-Frequency Distribution-Calibrated BF16 LoRA SFT (r=64; synthetic-ref holdout n=200: 89.34 vs bare 14B 50.97 / 32B 48.43 / 72B-AWQ 48.38)",
        "verifiedBenchmarks": {
            "taskB_siliconFidelityT1_2": 89.34,
            "taskB_vsBare72bAwq": 48.38,
            "provenance": "evix_synthetic_reference_benchmark",
        },
        "recommendedTemperature": 1.20,
        "recommendedMaxOutputTokens": 256,
        "capabilities": ["silicon_pretest_respondent", "anti_likert4_collapse"],
        "provenanceWarning": "硅基预测试基于 evix_synthetic_reference_benchmark 合成参考基准，仅用于问卷探针与跳题体检，严禁冒充一手真人抽样调查数据。",
    },
    {
        "presetId": "evix-humanizer-14b-grpo",
        "serviceCapabilities": ["report"],
        "displayName": "EVI-X-Humanizer-14B (Pre-GPT 纯人类学术改写 + 精准锁数 GRPO)",
        "roleBinding": "writing_agent",
        "baseModel": "Qwen/Qwen2.5-14B-Instruct",
        "vllmServedModelName": "evix-humanizer-14b",
        "artifactPath": "wave3_humanizer/EVI-X-Humanizer-14B/final_grpo_adapter",
        "trainingStage": "Pre-GPT (2014-2022) Pure-Human SFT(r=64) + DPO + Exact-Number-Lock Online GRPO (holdout n=60: ai_prob 0.0001 vs bare 14B 0.8752 / 72B-AWQ 0.8146; num_ret 93.53%–96.14%; fake_dec 0.15)",
        "verifiedBenchmarks": {
            "taskC_aiProb": 0.0001,
            "taskC_humanProb": 0.9999,
            "taskC_vsBare72bAwqAiProb": 0.8146,
            "taskC_numRetention": 0.9353,
            "taskC_hallucinatedDecPerPara": 0.15,
        },
        "recommendedTemperature": 0.35,
        "recommendedMaxOutputTokens": 2048,
        "capabilities": ["de_aigc_academic_polish", "exact_number_lock", "causal_restraint"],
    },
    {
        "presetId": "evix-judge-32b",
        "serviceCapabilities": ["report", "defense"],
        "displayName": "EVI-X-Judge-32B-SFT (独立 32B 跨模型大海捞针裁判 · F1 0.9733)",
        "roleBinding": "reviewer_agent",
        "baseModel": "Qwen/Qwen2.5-32B-Instruct",
        "vllmServedModelName": "evix-judge-32b",
        "artifactPath": "wave5_judge_grpo/EVI-X-Judge-32B/best_adapter_sft_9733",
        "trainingStage": "NF4 QLoRA (r=64) Needle-Injection SFT (no DPO; holdout n=160: Prec 1.0000, Rec 0.9479, F1 0.9733, FP=0 vs bare 32B 0.8308 / bare 72B-AWQ 0.8808)",
        "verifiedBenchmarks": {
            "taskA_needleCriticF1": 0.9733,
            "taskA_precision": 1.0,
            "taskA_falsePositives": 0,
        },
        "recommendedTemperature": 0.10,
        "recommendedMaxOutputTokens": 1024,
        "capabilities": ["needle_defect_audit", "best_of_n_rerank", "sota_api_veto_gate"],
    },
    {
        "presetId": "evix-reranker-v2-m3",
        "serviceCapabilities": [],
        "displayName": "EVI-X-Reranker-v2-m3 (10,290 切片国奖语料专属精排器)",
        "roleBinding": "knowledge_rag",
        "baseModel": "BAAI/bge-reranker-v2-m3",
        "vllmServedModelName": "evix-reranker-v2-m3",
        "artifactPath": "wave2_reranker/EVI-X-Reranker-v2-m3",
        "trainingStage": "Hard-Negative Cross-Encoder Fine-Tune (holdout n=86: MRR@5 0.5847->0.7229, NDCG@5 0.6873->0.7890)",
        "verifiedBenchmarks": {"mrrAt5": 0.7229, "ndcgAt5": 0.7890, "corpusChunks": 10290},
        "recommendedTemperature": 0.0,
        "recommendedMaxOutputTokens": 64,
        "capabilities": ["award_corpus_reranking", "method_blueprint_retrieval"],
    },
    {
        "presetId": "evix-aigc-detector",
        "serviceCapabilities": [],
        "displayName": "EVI-X-AIGC-Detector (2014–2022 前 GPT 纯人类 vs 大模型腔分类器)",
        "roleBinding": "reviewer_agent",
        "baseModel": "BAAI/bge-reranker-v2-m3",
        "vllmServedModelName": "evix-aigc-detector",
        "artifactPath": "wave3_humanizer/EVI-X-AIGC-Detector",
        "trainingStage": "Binary XLM-R Classifier on 120 Pre-GPT National-Award Reports (strict doc_id holdout n=306: Acc/Prec/Rec/F1 = 1.0000)",
        "verifiedBenchmarks": {"holdoutF1": 1.0, "holdoutAcc": 1.0, "holdoutN": 306},
        "recommendedTemperature": 0.0,
        "recommendedMaxOutputTokens": 64,
        "capabilities": ["aigc_template_detection", "grpo_reward_model"],
    },
)

PRESET_BY_ID: dict[str, dict[str, Any]] = {p["presetId"]: p for p in EVIX_NEURAL_MODEL_PRESETS}


def list_neural_model_presets(role_binding: str | None = None, *, verified_only: bool = False) -> list[dict[str, Any]]:
    return [
        deepcopy(preset) for preset in EVIX_NEURAL_MODEL_PRESETS
        if (not role_binding or preset["roleBinding"] == role_binding)
        and (not verified_only or preset.get("verifiedBenchmarks"))
    ]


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
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None
            or parsed.password is not None or "?" in cleaned_url or "#" in cleaned_url):
        raise ValueError("Custom vLLM base_url must be a valid https:// endpoint (e.g. https://<host>/v1)")
    if preset.get("serviceCapabilities") == []:
        raise ValueError("This preset requires a scoring service rather than a chat service")
    tokens = preset["recommendedMaxOutputTokens"] if max_output_tokens is None else max_output_tokens
    if type(tokens) is not int or not 64 <= tokens <= 16384:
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
