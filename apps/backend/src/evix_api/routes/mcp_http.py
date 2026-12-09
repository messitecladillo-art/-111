"""Authenticated HTTP JSON-RPC 2.0 bridge for the EviX MCP server (`POST /api/mcp`)."""
from __future__ import annotations

import asyncio
from pathlib import Path

from fastapi import Depends, Request, Response

from evix_api.requests import body
from evix_mcp.server import handle_jsonrpc_message
from shared.errors import ApiError

MCP_HTTP_REQUIRED = ("jsonrpc", "method")
MCP_HTTP_OPTIONAL = ("id", "params")
MCP_HTTP_LIMIT = 4_000_000


def _user_mcp_workspace(settings, user_id: str) -> Path:
    base_dir = Path(getattr(settings, "object_store_dir", Path(".local/object-store"))).resolve()
    safe_user = "".join(ch for ch in str(user_id) if ch.isalnum() or ch in ("-", "_")) or "default"
    root = (base_dir / "mcp-workspaces" / safe_user).resolve()
    if not root.is_relative_to(base_dir):
        raise ApiError(403, "workspace_forbidden", "无法分配用户专属工作区目录。")
    return root


def register_mcp_http(app, *, settings, auth, db):
    @app.post("/api/mcp")
    async def mcp_jsonrpc_endpoint(request: Request, response: Response, user=Depends(auth), session=Depends(db)):
        payload = await body(request, MCP_HTTP_REQUIRED, MCP_HTTP_OPTIONAL, limit=MCP_HTTP_LIMIT)
        ws_root = _user_mcp_workspace(settings, user.id)
        result = await asyncio.to_thread(handle_jsonrpc_message, payload, workspace_root=ws_root)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        if result is None:
            return {"jsonrpc": "2.0", "id": None, "result": {"acknowledged": True}}
        return result
