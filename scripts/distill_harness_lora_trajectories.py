#!/usr/bin/env python3
"""CLI batch trajectory distiller generating 205-corpus SFT, DPO, 5 Multi-LoRA shards, and vLLM/Unsloth training pack."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

_REPO_ROOT = Path(__file__).resolve().parents[1]
_BACKEND_SRC = _REPO_ROOT / "apps" / "backend" / "src"
if str(_BACKEND_SRC) not in sys.path:
    sys.path.insert(0, str(_BACKEND_SRC))

from multi_agent.harness.batch_distiller import (  # noqa: E402
    LORA_ADAPTER_ROLES,
    distill_batch_trajectories,
)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Distill 205-corpus receipt-verified SFT, DPO, Multi-LoRA shards, and LLaMA-Factory/Unsloth/vLLM pack.",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=24,
        help="Number of competition survey scenarios to distill (default: 24).",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default=".local/lora_distillation",
        help="Target directory for JSONL shards, training_pack/, and distillation_manifest.json.",
    )
    parser.add_argument(
        "--base-model",
        type=str,
        default="Qwen2.5-14B-Instruct",
        help="Base model identifier recorded in exported trajectories.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print the full distillation manifest JSON to stdout.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    raw_out = Path(args.output_dir)
    out_dir = raw_out if raw_out.is_absolute() else (_REPO_ROOT / raw_out)

    manifest = distill_batch_trajectories(
        out_dir,
        count=args.count,
        base_model=args.base_model,
    )

    if args.json:
        print(json.dumps(manifest, ensure_ascii=False, indent=2))
    else:
        c_stats = manifest.get("corpusGroundedStats") or {}
        print("=== Harness v2 + 205-Corpus Multi-LoRA Trajectory Distillation Summary ===")
        print(f"Base Model               : {manifest['baseModel']}")
        print(f"Corpus Asset Baseline    : {c_stats.get('corpusReportCount')} reports / {c_stats.get('corpusTotalPages')} pages")
        print(f"Scenarios Distilled      : {manifest['scenarioCount']}")
        print(f"Verified Snapshots       : {manifest['totalSnapshotsVerified']}")
        print(f"Golden SFT Trajectories  : {manifest['sftCount']}")
        print(f"Rework DPO Pairs         : {manifest['dpoPairCount']}")
        print(f"Writing Style DPO Pairs  : {manifest.get('writingStyleDpoPairCount', 0)}")
        print(f"Red-Team Needle DPO Pairs: {manifest.get('redteamNeedleDpoPairCount', 0)}")
        print(
            f"Burstiness Rhythm (Std)  : chosen={c_stats.get('chosenBurstinessMean')} vs rejected={c_stats.get('rejectedBurstinessMean')}"
        )
        print(
            f"Single-Page Abstract Len : {c_stats.get('abstractCharMin')}..{c_stats.get('abstractCharMax')} chars (dead-zone 1051..1450 avoided)"
        )
        print(f"100% Receipt Verified    : {manifest['allReceiptsVerified']}")
        print("\n--- Per-LoRA Shard Counts & SHA-256 Digests ---")
        for role in LORA_ADAPTER_ROLES:
            cnt = manifest["perLoraCounts"].get(role, 0)
            digest = manifest["shardDigests"].get(f"by_lora/{role}.jsonl", "")[:16]
            print(f"  {role:<26} | rows={cnt:<3} | sha256={digest}...")
        print("\n--- Turnkey Training & vLLM Serving Pack Files ---")
        for rel_file, digest in sorted((manifest.get("trainingPackFiles") or {}).items()):
            print(f"  {rel_file:<54} | sha256={digest[:16]}...")
        print("\n--- Scenario Verification Table ---")
        print(f"{'#':<3} | {'Scenario ID':<28} | {'Archetype':<26} | {'n_clean':<7} | {'Snaps':<5} | {'Verified':<8} | Topic")
        print("-" * 124)
        for item in manifest["scenarios"]:
            idx_num = int(item["scenarioIndex"]) + 1
            sid = str(item["scenarioId"])[:28]
            arch = str(item.get("archetype") or "")[:26]
            n_clean = int(item["cleanedCount"])
            snap_n = len(item["snapshotIds"])
            ok = "PASS" if item["receiptAuditPassed"] else "FAIL"
            topic = str(item["topic"])
            print(f"{idx_num:<3} | {sid:<28} | {arch:<26} | {n_clean:<7} | {snap_n:<5} | {ok:<8} | {topic}")

    if not manifest.get("allReceiptsVerified"):
        return 1
    if int(manifest.get("sftCount") or 0) != int(args.count):
        return 1
    if any(int(manifest["perLoraCounts"].get(role) or 0) < int(args.count) for role in LORA_ADAPTER_ROLES):
        return 1
    if not manifest.get("trainingPackFiles"):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
