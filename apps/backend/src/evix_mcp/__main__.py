"""CLI entrypoint for `python -m evix_mcp` and `evix-mcp` console script."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

from evix_mcp.server import run_stdio_server


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="evix-mcp",
        description="EviX Model Context Protocol stdio server",
    )
    parser.add_argument(
        "--workspace",
        default=os.environ.get("EVIX_MCP_WORKSPACE", ""),
        help="Optional workspace root directory restricting file tool access.",
    )
    args = parser.parse_args(argv)
    ws_root = Path(args.workspace).resolve() if args.workspace else None

    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")

    return run_stdio_server(workspace_root=ws_root)


if __name__ == "__main__":
    raise SystemExit(main())
