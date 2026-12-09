#!/usr/bin/env python3
"""CLI batch trajectory distiller generating SFT, DPO, and 5 Multi-LoRA JSONL shards for Qwen2.5-14B."""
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
        description="Distill receipt-verified SFT, DPO, and 5 Multi-LoRA trajectories across 24 competition survey scenarios.",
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
        help="Target directory for JSONL shards and distillation_manifest.json.",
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
        print("=== Harness v2 Multi-LoRA Trajectory Distillation Summary ===")
        print(f"Base Model             : {manifest['baseModel']}")
        print(f"Scenarios Distilled    : {manifest['scenarioCount']}")
        print(f"Verified Snapshots     : {manifest['totalSnapshotsVerified']}")
        print(f"Golden SFT Trajectories: {manifest['sftCount']}")
        print(f"DPO Preference Pairs   : {manifest['dpoPairCount']}")
        print(f"100% Receipt Verified  : {manifest['allReceiptsVerified']}")
        print("\n--- Per-LoRA Shard Counts & SHA-256 Digests ---")
        for role in LORA_ADAPTER_ROLES:
            cnt = manifest["perLoraCounts"].get(role, 0)
            digest = manifest["shardDigests"].get(f"by_lora/{role}.jsonl", "")[:16]
            print(f"  {role:<26} | rows={cnt:<3} | sha256={digest}...")
        print("\n--- Planted Statistical Trap Coverage ---")
        for trap_name, trap_cnt in sorted(manifest["trapCoverage"].items()):
            print(f"  {trap_name:<36} : {trap_cnt}")
        print("\n--- Scenario Verification Table ---")
        print(f"{'#':<3} | {'Scenario ID':<28} | {'n_clean':<7} | {'Snaps':<5} | {'Rework':<6} | {'Verified':<8} | Topic")
        print("-" * 106)
        for item in manifest["scenarios"]:
            idx_num = int(item["scenarioIndex"]) + 1
            sid = str(item["scenarioId"])[:28]
            n_clean = int(item["cleanedCount"])
            snap_n = len(item["snapshotIds"])
            rw = "yes" if item["reworked"] else "no"
            ok = "PASS" if item["receiptAuditPassed"] else "FAIL"
            topic = str(item["topic"])
            print(f"{idx_num:<3} | {sid:<28} | {n_clean:<7} | {snap_n:<5} | {rw:<6} | {ok:<8} | {topic}")

    if not manifest.get("allReceiptsVerified"):
        return 1
    if int(manifest.get("sftCount") or 0) != int(args.count):
        return 1
    if any(int(manifest["perLoraCounts"].get(role) or 0) != int(args.count) for role in LORA_ADAPTER_ROLES):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
