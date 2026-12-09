"""Standard Model Context Protocol (JSON-RPC 2.0) dispatcher and stdio transport for EviX."""
from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any, TextIO

from evix_mcp.tools import (
    MAX_TEXT_BYTES,
    McpToolError,
    TOOL_DEFINITIONS,
    TOOL_HANDLERS,
    _safe_resolve_path,
    _sanitize_prose,
)

MCP_PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {
    "name": "evix-mcp",
    "version": "1.0.0",
}

_STATIC_RESOURCES: dict[str, dict[str, str]] = {
    "evix://guides/workflow": {
        "name": "EviX 本地研究工程标准流程指南",
        "mimeType": "text/markdown",
        "description": "介绍从项目快照解包、问卷设计核验、四阶数据清洗、统计建模、红队审查到成品编译与回写的全链路操作规范。",
        "text": (
            "# EviX 本地研究工程标准流程\n\n"
            "1. 使用 evix_workspace_pull 将项目备份快照解包为标准目录结构。\n"
            "2. 使用 evix_survey_design_audit 审查现有问卷或生成 20 题 5 构念问卷蓝图。\n"
            "3. 使用 evix_data_clean_qc 执行四阶数据清洗与中位数游程随机性检验。\n"
            "4. 使用 evix_stats_run_models 或 evix_run_stat_program 运行多步条件统计建模（超长结果通过 evix_read_spill_slice 无损分页读取）。\n"
            "5. 使用 evix_redteam_audit 开展双盲匿名、因果严谨性与样本口径核验。\n"
            "6. 使用 evix_compile_deliverables 生成安全校验后的 CTeX 排版源码与披露台账。\n"
            "7. 使用 evix_workspace_push 将本地修订后的工程目录回写为标准快照。\n"
        ),
    },
    "evix://guides/competition-standards": {
        "name": "全国大学生市场调查与分析大赛交付规范摘要",
        "mimeType": "text/markdown",
        "description": "汇总双盲评审匿名规则、样本量口径一致性、三线表排版规范与横截面因果表述边界。",
        "text": (
            "# 竞赛交付规范核心要点\n\n"
            "- 双盲匿名：全文不得出现参赛高校、学院、导师姓名、队员姓名、学号、手机号或联系邮箱。\n"
            "- 因果边界：横截面调查数据严禁使用决定性因果或显著导致等强因果措辞，应使用统计相关或正向预测。\n"
            "- 标点洁净：正文严禁残留粗方括号、直角引号、待补充占位符或 p = 0.000 写法（须写为 p < 0.0001）。\n"
            "- 口径一致：摘要、抽样设计与实证建模章节的有效总样本量须完全一致，子样本须显式限定。\n"
        ),
    },
}


def _jsonrpc_error(req_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": _sanitize_prose(message)}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


def _jsonrpc_result(req_id: Any, result: Any) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _validate_tool_arguments(tool_name: str, arguments: Any) -> dict[str, Any]:
    if arguments is None:
        return {}
    if not isinstance(arguments, dict):
        raise McpToolError("invalid_arguments", "工具调用参数必须为对象结构。")

    schema = next((t["inputSchema"] for t in TOOL_DEFINITIONS if t["name"] == tool_name), None)
    if not isinstance(schema, dict):
        return dict(arguments)

    allowed = set((schema.get("properties") or {}).keys())
    unknown = set(arguments.keys()) - allowed
    if unknown:
        raise McpToolError("unknown_arguments", f"包含未受支持的参数字段：{', '.join(sorted(unknown))}。")

    required = schema.get("required") or []
    missing = [k for k in required if k not in arguments or arguments[k] is None]
    if missing:
        raise McpToolError("missing_arguments", f"缺少必填参数：{', '.join(missing)}。")

    props = schema.get("properties") or {}
    for key, val in arguments.items():
        if val is None:
            continue
        expected_type = props.get(key, {}).get("type")
        if expected_type == "string" and not isinstance(val, str):
            raise McpToolError("invalid_arguments", f"参数 {key} 必须为字符串类型。")
        if expected_type == "boolean" and type(val) is not bool:
            raise McpToolError("invalid_arguments", f"参数 {key} 必须为布尔类型。")
        if expected_type == "number" and (type(val) is bool or not isinstance(val, (int, float))):
            raise McpToolError("invalid_arguments", f"参数 {key} 必须为数值类型。")
        if expected_type == "integer" and (type(val) is bool or not isinstance(val, int)):
            raise McpToolError("invalid_arguments", f"参数 {key} 必须为整数类型。")
        if expected_type == "array" and not isinstance(val, list):
            raise McpToolError("invalid_arguments", f"参数 {key} 必须为数组类型。")

    return dict(arguments)


def _list_resources(workspace_root: Path | None) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = [
        {
            "uri": uri,
            "name": meta["name"],
            "description": meta["description"],
            "mimeType": meta["mimeType"],
        }
        for uri, meta in _STATIC_RESOURCES.items()
    ]
    if workspace_root is not None and workspace_root.is_dir():
        root_resolved = workspace_root.resolve()
        for rel in (
            "evix.workspace.json",
            "01_文献与选题/references.json",
            "02_问卷与抽样/questionnaire.survey.json",
            "04_报告与排版/report.md",
            "04_报告与排版/main.tex",
            "05_路演与交付/slides.json",
        ):
            candidate = root_resolved / rel
            if candidate.is_file():
                mime = "application/json" if rel.endswith(".json") else ("text/markdown" if rel.endswith(".md") else "text/plain")
                items.append(
                    {
                        "uri": f"evix://workspace/{rel}",
                        "name": rel,
                        "description": f"本地研究工作区文件 {rel}",
                        "mimeType": mime,
                    }
                )
    return items


def _read_resource(uri: str, workspace_root: Path | None) -> dict[str, Any]:
    if not isinstance(uri, str) or not uri.strip():
        raise McpToolError("invalid_uri", "资源标识 URI 不能为空。")
    clean_uri = uri.strip()
    if clean_uri in _STATIC_RESOURCES:
        res = _STATIC_RESOURCES[clean_uri]
        return {
            "contents": [
                {
                    "uri": clean_uri,
                    "mimeType": res["mimeType"],
                    "text": res["text"],
                }
            ]
        }
    prefix = "evix://workspace/"
    if clean_uri.startswith(prefix):
        if workspace_root is None:
            raise McpToolError("workspace_not_configured", "当前会话未挂载本地研究工作区，无法读取工作区资源。")
        rel_path = clean_uri[len(prefix):]
        target = _safe_resolve_path(rel_path, workspace_root=workspace_root, must_exist=True, max_bytes=MAX_TEXT_BYTES)
        mime = "application/json" if target.suffix == ".json" else ("text/markdown" if target.suffix == ".md" else "text/plain")
        return {
            "contents": [
                {
                    "uri": clean_uri,
                    "mimeType": mime,
                    "text": target.read_text(encoding="utf-8-sig"),
                }
            ]
        }
    raise McpToolError("resource_not_found", "未找到对应的研究资源条目。")


def handle_jsonrpc_message(
    msg: Any,
    *,
    workspace_root: Path | str | None = None,
) -> dict[str, Any] | None:
    """Dispatch a single MCP JSON-RPC 2.0 message. Returns None for notifications."""
    if not isinstance(msg, dict):
        return _jsonrpc_error(None, -32600, "无效的 JSON-RPC 请求结构，顶层必须为对象。")

    req_id = msg.get("id")
    is_notification = "id" not in msg
    if msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str) or not msg["method"].strip():
        return _jsonrpc_error(req_id, -32600, "请求缺少有效的 jsonrpc 版本标识或 method 字段。")

    method = msg["method"].strip()
    params = msg.get("params")
    if params is None:
        params = {}
    elif not isinstance(params, dict):
        return _jsonrpc_error(req_id, -32602, "请求参数 params 必须为对象结构。")

    ws_path = Path(workspace_root).resolve() if workspace_root is not None else None

    if method == "notifications/initialized" or (method.startswith("notifications/") and is_notification):
        return None

    if method == "initialize":
        requested_ver = params.get("protocolVersion")
        proto_ver = requested_ver if isinstance(requested_ver, str) and requested_ver.strip() else MCP_PROTOCOL_VERSION
        return _jsonrpc_result(
            req_id,
            {
                "protocolVersion": proto_ver,
                "capabilities": {
                    "tools": {"listChanged": False},
                    "resources": {"subscribe": False, "listChanged": False},
                },
                "serverInfo": dict(SERVER_INFO),
                "instructions": "EviX 标准研究工程协议服务：支持工作区同步、问卷设计核验、四阶数据清洗、统计建模、红队审查与交付编译。",
            },
        )

    if method == "ping":
        return _jsonrpc_result(req_id, {})

    if method == "tools/list":
        return _jsonrpc_result(req_id, {"tools": TOOL_DEFINITIONS})

    if method == "tools/call":
        tool_name = params.get("name")
        if not isinstance(tool_name, str) or tool_name not in TOOL_HANDLERS:
            return _jsonrpc_error(req_id, -32602, "未找到指定的工具名称，请先查询可用工具列表。")
        try:
            validated_args = _validate_tool_arguments(tool_name, params.get("arguments"))
            handler = TOOL_HANDLERS[tool_name]
            payload = handler(**validated_args, workspace_root=ws_path)
            return _jsonrpc_result(
                req_id,
                {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(payload, ensure_ascii=False, indent=2),
                        }
                    ],
                    "structuredContent": payload,
                    "isError": False,
                },
            )
        except McpToolError as exc:
            err_payload = {"status": "error", "error": {"code": exc.code, "message": exc.message}}
            return _jsonrpc_result(
                req_id,
                {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(err_payload, ensure_ascii=False, indent=2),
                        }
                    ],
                    "structuredContent": err_payload,
                    "isError": True,
                },
            )
        except Exception:
            err_payload = {
                "status": "error",
                "error": {"code": "tool_execution_failed", "message": "工具执行过程出现异常，请核对输入参数与文件内容后重试。"},
            }
            return _jsonrpc_result(
                req_id,
                {
                    "content": [
                        {
                            "type": "text",
                            "text": json.dumps(err_payload, ensure_ascii=False, indent=2),
                        }
                    ],
                    "structuredContent": err_payload,
                    "isError": True,
                },
            )

    if method == "resources/list":
        return _jsonrpc_result(req_id, {"resources": _list_resources(ws_path)})

    if method == "resources/read":
        uri = params.get("uri")
        try:
            result = _read_resource(uri, ws_path)
            return _jsonrpc_result(req_id, result)
        except McpToolError as exc:
            return _jsonrpc_error(req_id, -32602, exc.message, {"code": exc.code})

    return _jsonrpc_error(req_id, -32601, f"不支持的协议方法：{method}。")


def run_stdio_server(
    stdin: TextIO | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
    *,
    workspace_root: Path | str | None = None,
) -> int:
    """Run newline-delimited JSON-RPC 2.0 MCP server over stdin/stdout."""
    in_stream = stdin if stdin is not None else sys.stdin
    out_stream = stdout if stdout is not None else sys.stdout
    err_stream = stderr if stderr is not None else sys.stderr

    for raw_line in in_stream:
        line = raw_line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            response = _jsonrpc_error(None, -32700, "JSON 语法解析失败，请发送完整的单行 JSON-RPC 报文。")
            out_stream.write(json.dumps(response, ensure_ascii=False) + "\n")
            out_stream.flush()
            continue

        try:
            response = handle_jsonrpc_message(message, workspace_root=workspace_root)
        except Exception as exc:
            err_stream.write(f"[evix-mcp] unexpected dispatch failure: {type(exc).__name__}\n")
            err_stream.flush()
            req_id = message.get("id") if isinstance(message, dict) else None
            response = _jsonrpc_error(req_id, -32603, "协议处理发生内部异常，请稍后重试。")

        if response is not None:
            out_stream.write(json.dumps(response, ensure_ascii=False) + "\n")
            out_stream.flush()
    return 0
