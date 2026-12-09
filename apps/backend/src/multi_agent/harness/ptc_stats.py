"""Programmatic Statistical Tool Calling (PTC) engine with strict AST allowlisting and loop budgets."""

from __future__ import annotations

import ast
from copy import deepcopy
from dataclasses import dataclass
import hashlib
import json
import math
from typing import Any, Callable, Mapping, Sequence

from multi_agent.agents.contracts import ToolResult
from multi_agent.harness.session_events import sanitize_harness_prose

MAX_PTC_PROGRAM_CHARS = 12_000
MAX_PTC_AST_NODES = 800
MAX_PTC_POW_EXPONENT = 16
MAX_PTC_NOTES = 32
MAX_PTC_EMITTED_KEYS = 64


class PtcSecurityError(ValueError):
    """Raised when a PTC program violates AST structural, identifier, or exponent security policies."""


class PtcBudgetError(RuntimeError):
    """Raised when a PTC program exceeds subcall count or loop iteration safety budgets."""


@dataclass(frozen=True)
class PtcSubCallReceipt:
    """Immutable audit receipt for each statistical tool subcall inside a PTC run."""

    seq: int
    tool: str
    args_digest: str
    snapshot_id: str
    diagnostics: tuple[str, ...]
    ok: bool
    error: str
    summary: str


@dataclass(frozen=True)
class PtcRunOutcome:
    """Typed execution outcome of a bounded statistical PTC program."""

    ok: bool
    value: Any
    emitted: dict[str, Any]
    stdout_lines: tuple[str, ...]
    receipts: tuple[PtcSubCallReceipt, ...]
    swallowed_errors: tuple[dict[str, str], ...]
    partial_error: bool
    error: str


_EXPLICITLY_FORBIDDEN_AST_NODES: tuple[type[ast.AST], ...] = (
    ast.Import,
    ast.ImportFrom,
    ast.While,
    ast.FunctionDef,
    ast.AsyncFunctionDef,
    ast.ClassDef,
    ast.Lambda,
    ast.Try,
    ast.TryStar,
    ast.Raise,
    ast.With,
    ast.AsyncWith,
    ast.Global,
    ast.Nonlocal,
    ast.Delete,
    ast.Yield,
    ast.YieldFrom,
    ast.Await,
    ast.AsyncFor,
)

_ALLOWED_AST_NODES: tuple[type[ast.AST], ...] = (
    ast.Module,
    ast.Assign,
    ast.AnnAssign,
    ast.AugAssign,
    ast.Expr,
    ast.If,
    ast.For,
    ast.Break,
    ast.Continue,
    ast.Pass,
    ast.Compare,
    ast.BoolOp,
    ast.BinOp,
    ast.UnaryOp,
    ast.IfExp,
    ast.Subscript,
    ast.Slice,
    ast.Attribute,
    ast.Call,
    ast.keyword,
    ast.Name,
    ast.Constant,
    ast.JoinedStr,
    ast.FormattedValue,
    ast.List,
    ast.Tuple,
    ast.Dict,
    ast.Set,
    ast.ListComp,
    ast.DictComp,
    ast.SetComp,
    ast.GeneratorExp,
    ast.comprehension,
    ast.Load,
    ast.Store,
    # Safe operators
    ast.Add,
    ast.Sub,
    ast.Mult,
    ast.Div,
    ast.FloorDiv,
    ast.Mod,
    ast.Pow,
    ast.And,
    ast.Or,
    ast.Not,
    ast.Eq,
    ast.NotEq,
    ast.Lt,
    ast.LtE,
    ast.Gt,
    ast.GtE,
    ast.In,
    ast.NotIn,
    ast.Is,
    ast.IsNot,
    ast.USub,
    ast.UAdd,
)

_FORBIDDEN_IDENTIFIERS: frozenset[str] = frozenset({
    "open",
    "exec",
    "eval",
    "compile",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "dir",
    "input",
    "breakpoint",
    "memoryview",
    "type",
    "object",
    "super",
    "help",
    "exit",
    "quit",
})

_SAFE_BUILTINS: dict[str, Any] = {
    "len": len,
    "min": min,
    "max": max,
    "sum": sum,
    "abs": abs,
    "round": round,
    "sorted": sorted,
    "enumerate": enumerate,
    "range": range,
    "bool": bool,
    "int": int,
    "float": float,
    "str": str,
    "list": list,
    "dict": dict,
    "tuple": tuple,
    "set": set,
    "any": any,
    "all": all,
}


def _extract_numeric_literal(expr: ast.AST) -> float | int | None:
    if isinstance(expr, ast.Constant) and isinstance(expr.value, (int, float)) and not isinstance(expr.value, bool):
        return expr.value
    if isinstance(expr, ast.UnaryOp) and isinstance(expr.op, (ast.UAdd, ast.USub)):
        inner = _extract_numeric_literal(expr.operand)
        if inner is not None:
            return inner if isinstance(expr.op, ast.UAdd) else -inner
    return None


def validate_stat_ptc_ast(program: str) -> ast.Module:
    """Parse and strictly validate a statistical PTC program against the safe AST subset."""
    if not isinstance(program, str) or not program.strip():
        raise PtcSecurityError("统计编排脚本不能为空。")
    if len(program) > MAX_PTC_PROGRAM_CHARS:
        raise PtcSecurityError(f"统计编排脚本字符长度超出安全上限（最大 {MAX_PTC_PROGRAM_CHARS}）。")
    if "\x00" in program:
        raise PtcSecurityError("统计编排脚本包含非法空字符。")

    try:
        tree = ast.parse(program, mode="exec")
    except SyntaxError as exc:
        raise PtcSecurityError(f"统计编排脚本语法无效：{exc.msg}") from exc

    node_count = 0
    for node in ast.walk(tree):
        node_count += 1
        if node_count > MAX_PTC_AST_NODES:
            raise PtcSecurityError(f"统计编排脚本语法节点数超出安全上限（最大 {MAX_PTC_AST_NODES}）。")

        if isinstance(node, _EXPLICITLY_FORBIDDEN_AST_NODES):
            raise PtcSecurityError(f"统计编排脚本禁止使用语法节点：{type(node).__name__}")

        if not isinstance(node, _ALLOWED_AST_NODES):
            raise PtcSecurityError(f"统计编排脚本包含未授权语法节点：{type(node).__name__}")

        if isinstance(node, ast.Name):
            if node.id.startswith("_"):
                raise PtcSecurityError(f"禁止访问下划线前缀标识符：{node.id}")
            if node.id in _FORBIDDEN_IDENTIFIERS:
                raise PtcSecurityError(f"禁止调用受限内建标识符：{node.id}")
        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("_"):
                raise PtcSecurityError(f"禁止访问私有或双下划线属性：{node.attr}")
        elif isinstance(node, ast.keyword):
            if node.arg is not None and node.arg.startswith("_"):
                raise PtcSecurityError(f"禁止传递下划线前缀关键字参数：{node.arg}")
        elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Pow):
            exp_val = _extract_numeric_literal(node.right)
            if exp_val is not None and exp_val > MAX_PTC_POW_EXPONENT:
                raise PtcSecurityError(f"幂运算指数超出安全上限（最大 {MAX_PTC_POW_EXPONENT}）。")
        elif isinstance(node, ast.AugAssign) and isinstance(node.op, ast.Pow):
            exp_val = _extract_numeric_literal(node.value)
            if exp_val is not None and exp_val > MAX_PTC_POW_EXPONENT:
                raise PtcSecurityError(f"复合幂运算指数超出安全上限（最大 {MAX_PTC_POW_EXPONENT}）。")

    return tree


def tool_errors_since(receipts: Sequence[PtcSubCallReceipt], start: int = 0) -> list[dict[str, str]]:
    """Return structured error records for any failed subcalls since receipt slice index `start`."""
    safe_start = max(0, int(start))
    return [
        {"seq": str(r.seq), "tool": r.tool, "error": r.error}
        for r in receipts[safe_start:]
        if not r.ok
    ]


class _BoundedLoopTransformer(ast.NodeTransformer):
    """Wrap every For and comprehension iterable in `__ptc_bounded_iter__(...)`."""

    def visit_For(self, node: ast.For) -> ast.AST:
        self.generic_visit(node)
        wrapped_iter = ast.Call(
            func=ast.Name(id="__ptc_bounded_iter__", ctx=ast.Load()),
            args=[node.iter],
            keywords=[],
        )
        node.iter = ast.copy_location(wrapped_iter, node.iter)
        return node

    def visit_comprehension(self, node: ast.comprehension) -> ast.AST:
        self.generic_visit(node)
        wrapped_iter = ast.Call(
            func=ast.Name(id="__ptc_bounded_iter__", ctx=ast.Load()),
            args=[node.iter],
            keywords=[],
        )
        node.iter = ast.copy_location(wrapped_iter, node.iter)
        return node


def _to_json_safe(value: Any, *, depth: int = 0) -> Any:
    if depth > 12:
        return str(value)
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, Mapping):
        return {str(k): _to_json_safe(v, depth=depth + 1) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_to_json_safe(v, depth=depth + 1) for v in value]
    return sanitize_harness_prose(str(value), 300)


def _canonical_args_digest(kwargs: Mapping[str, Any]) -> str:
    safe_obj = _to_json_safe(kwargs)
    serialized = json.dumps(safe_obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _dedupe_strings(items: Sequence[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for raw in items:
        val = str(raw or "").strip()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return out


class _ToolsNamespace:
    """Read-only proxy dispatching `tools.<tool_name>(**kwargs)` to bound trusted statistical tools."""

    def __init__(self, dispatcher: Callable[[str, dict[str, Any]], dict[str, Any]]) -> None:
        object.__setattr__(self, "_dispatcher", dispatcher)

    def __getattr__(self, tool_name: str) -> Callable[..., dict[str, Any]]:
        if tool_name.startswith("_"):
            raise PtcSecurityError(f"禁止访问私有工具属性：{tool_name}")
        dispatcher: Callable[[str, dict[str, Any]], dict[str, Any]] = object.__getattribute__(self, "_dispatcher")

        def _call(*args: Any, **kwargs: Any) -> dict[str, Any]:
            if args:
                raise PtcSecurityError(f"工具 {tool_name} 调用必须全部采用显式关键字参数。")
            if any(str(k).startswith("_") for k in kwargs):
                raise PtcSecurityError(f"工具 {tool_name} 禁止传入下划线前缀参数。")
            return dispatcher(tool_name, dict(kwargs))

        return _call

    def __setattr__(self, name: str, value: Any) -> None:
        raise PtcSecurityError("工具命名空间为只读状态，禁止修改。")

    def __delattr__(self, name: str) -> None:
        raise PtcSecurityError("工具命名空间为只读状态，禁止删除属性。")


class StatisticalPtcRuntime:
    """Bounded AST-rewritten statistical PTC orchestrator tracking subcall receipts and swallowed errors."""

    def run_program(
        self,
        program: str,
        *,
        bindings: Mapping[str, Callable[..., ToolResult]],
        max_calls: int = 16,
        max_loop_steps: int = 256,
        on_subcall: Callable[[str, dict[str, Any], ToolResult | None, Exception | None], None] | None = None,
    ) -> tuple[PtcRunOutcome, Literal["actual", "simulated", "proposed", "inferred"]]:
        if max_calls < 1 or max_loop_steps < 1:
            raise ValueError("invalid_ptc_budgets")

        parsed = validate_stat_ptc_ast(program)
        transformed = _BoundedLoopTransformer().visit(deepcopy(parsed))
        ast.fix_missing_locations(transformed)
        compiled = compile(transformed, "<stat_ptc>", "exec")

        receipts: list[PtcSubCallReceipt] = []
        emitted: dict[str, Any] = {}
        stdout_lines: list[str] = []
        classifications: list[str] = []
        loop_steps = 0

        def _bounded_iter(iterable: Any) -> Any:
            nonlocal loop_steps
            for item in iterable:
                loop_steps += 1
                if loop_steps > max_loop_steps:
                    raise PtcBudgetError("循环步数超出安全上限")
                yield item

        def _dispatch_tool(tool_name: str, kwargs: dict[str, Any]) -> dict[str, Any]:
            if tool_name not in bindings:
                raise PtcSecurityError(f"未授权的统计工具调用：{tool_name}")
            if len(receipts) >= max_calls:
                raise PtcBudgetError(f"单次统计编排调用次数超出安全上限（最大 {max_calls}）。")

            seq = len(receipts) + 1
            digest = _canonical_args_digest(kwargs)
            fn = bindings[tool_name]
            try:
                res = fn(**kwargs)
                if not isinstance(res, ToolResult):
                    raise TypeError("绑定工具返回格式无效")
                raw_data = deepcopy(res.data)
                if raw_data.get("status") == "error":
                    clean_err = sanitize_harness_prose(raw_data.get("error") or "工具返回错误状态", 200)
                    diags = tuple(
                        _dedupe_strings([*(str(d) for d in (raw_data.get("diagnostics") or ())), f"TOOL_ERROR:{clean_err}"])
                    )
                    receipt = PtcSubCallReceipt(
                        seq=seq,
                        tool=tool_name,
                        args_digest=digest,
                        snapshot_id="",
                        diagnostics=diags,
                        ok=False,
                        error=clean_err,
                        summary=sanitize_harness_prose(f"步骤 {tool_name} 未能完成（{clean_err}）", 300),
                    )
                    receipts.append(receipt)
                    if on_subcall is not None:
                        on_subcall(tool_name, deepcopy(kwargs), res, None)
                    return {
                        "status": "error",
                        "error": clean_err,
                        "diagnostics": list(diags),
                    }

                classifications.append(res.classification)
                snap_id = str(raw_data.get("snapshot_id") or "").strip()
                diags = tuple(_dedupe_strings([str(d) for d in (raw_data.get("diagnostics") or ())]))
                summary = sanitize_harness_prose(raw_data.get("summary") or f"已完成 {tool_name}", 300)
                receipt = PtcSubCallReceipt(
                    seq=seq,
                    tool=tool_name,
                    args_digest=digest,
                    snapshot_id=snap_id,
                    diagnostics=diags,
                    ok=True,
                    error="",
                    summary=summary,
                )
                receipts.append(receipt)
                if on_subcall is not None:
                    on_subcall(tool_name, deepcopy(kwargs), res, None)
                return {"status": "ok", **raw_data}
            except (PtcSecurityError, PtcBudgetError):
                raise
            except Exception as exc:
                clean_err = sanitize_harness_prose(str(exc) or "统计工具执行异常", 200)
                diags = (f"TOOL_ERROR:{clean_err}",)
                receipt = PtcSubCallReceipt(
                    seq=seq,
                    tool=tool_name,
                    args_digest=digest,
                    snapshot_id="",
                    diagnostics=diags,
                    ok=False,
                    error=clean_err,
                    summary=sanitize_harness_prose(f"步骤 {tool_name} 未能完成（{clean_err}）", 300),
                )
                receipts.append(receipt)
                if on_subcall is not None:
                    on_subcall(tool_name, deepcopy(kwargs), None, exc)
                return {
                    "status": "error",
                    "error": clean_err,
                    "diagnostics": list(diags),
                }

        def _emit(key: str, value: Any) -> None:
            if not isinstance(key, str) or not key.strip() or key.startswith("_") or len(key) > 128:
                raise PtcSecurityError("emit 键名必须为非空且不以下划线开头的短字符串。")
            if key not in emitted and len(emitted) >= MAX_PTC_EMITTED_KEYS:
                raise PtcBudgetError("单次统计编排输出键值数量超出安全上限。")
            emitted[key.strip()] = _to_json_safe(value)

        def _note(msg: Any) -> None:
            if len(stdout_lines) >= MAX_PTC_NOTES:
                return
            cleaned = sanitize_harness_prose(msg, 240)
            if cleaned:
                stdout_lines.append(cleaned)

        tools_proxy = _ToolsNamespace(_dispatch_tool)
        exec_globals: dict[str, Any] = {
            "__builtins__": dict(_SAFE_BUILTINS),
            "__ptc_bounded_iter__": _bounded_iter,
            "tools": tools_proxy,
            "emit": _emit,
            "note": _note,
        }
        exec_locals: dict[str, Any] = {}

        script_error = ""
        script_ok = True
        try:
            exec(compiled, exec_globals, exec_locals)  # noqa: S102
        except (PtcSecurityError, PtcBudgetError):
            raise
        except Exception as exc:
            script_ok = False
            script_error = sanitize_harness_prose(str(exc) or "统计编排脚本执行异常", 240)

        result_val = _to_json_safe(exec_locals.get("RESULT")) if "RESULT" in exec_locals else None
        swallowed = tuple(tool_errors_since(receipts, 0))
        partial_err = len(swallowed) > 0 or not script_ok

        resolved_cls: Literal["actual", "simulated", "proposed", "inferred"] = "proposed"
        if "actual" in classifications:
            resolved_cls = "actual"
        elif "simulated" in classifications:
            resolved_cls = "simulated"
        elif "inferred" in classifications:
            resolved_cls = "inferred"

        outcome = PtcRunOutcome(
            ok=script_ok,
            value=result_val,
            emitted=dict(emitted),
            stdout_lines=tuple(stdout_lines),
            receipts=tuple(receipts),
            swallowed_errors=swallowed,
            partial_error=partial_err,
            error=script_error,
        )
        return outcome, resolved_cls

    def execute(
        self,
        program: str,
        *,
        bindings: Mapping[str, Callable[..., ToolResult]],
        max_calls: int = 16,
        max_loop_steps: int = 256,
        on_subcall: Callable[[str, dict[str, Any], ToolResult | None, Exception | None], None] | None = None,
    ) -> ToolResult:
        """Execute a validated statistical PTC program and package all subcall receipts into a ToolResult."""
        outcome, classification = self.run_program(
            program,
            bindings=bindings,
            max_calls=max_calls,
            max_loop_steps=max_loop_steps,
            on_subcall=on_subcall,
        )

        snapshot_ids = _dedupe_strings([r.snapshot_id for r in outcome.receipts if r.snapshot_id])
        all_diags: list[str] = []
        for r in outcome.receipts:
            all_diags.extend(r.diagnostics)
        if outcome.swallowed_errors:
            all_diags.append("PTC_PARTIAL_SUBCALL_ERROR")
        if not outcome.ok and outcome.error:
            all_diags.append(f"PTC_RUNTIME_ERROR:{outcome.error}")
        deduped_diags = _dedupe_strings(all_diags)

        serialized_receipts = [
            {
                "seq": r.seq,
                "tool": r.tool,
                "args_digest": r.args_digest,
                "snapshot_id": r.snapshot_id,
                "diagnostics": list(r.diagnostics),
                "ok": r.ok,
                "error": r.error,
                "summary": r.summary,
            }
            for r in outcome.receipts
        ]

        subcall_n = len(outcome.receipts)
        snap_n = len(snapshot_ids)
        if not outcome.ok:
            summary = sanitize_harness_prose(
                f"多步统计检验编排未完整结束（已执行 {subcall_n} 项调用，签发 {snap_n} 项有效结果快照；异常原因：{outcome.error}）。",
                360,
            )
            status = "error"
        elif outcome.partial_error:
            err_n = len(outcome.swallowed_errors)
            summary = sanitize_harness_prose(
                f"已完成多步统计检验编排（共执行 {subcall_n} 项检验，签发 {snap_n} 项有效结果快照，其中 {err_n} 项子调用存在异常需复核）。",
                360,
            )
            status = "partial_error"
        else:
            summary = sanitize_harness_prose(
                f"已完成多步统计检验编排（共执行 {subcall_n} 项检验，签发 {snap_n} 项有效结果快照）。",
                360,
            )
            status = "ok"

        data_payload: dict[str, Any] = {
            "status": status,
            "operator": "run_stat_program",
            "subcall_count": subcall_n,
            "snapshot_ids": snapshot_ids,
            "diagnostics": deduped_diags,
            "emitted": outcome.emitted,
            "result": outcome.value,
            "notes": list(outcome.stdout_lines),
            "receipts": serialized_receipts,
            "swallowed_errors": [dict(item) for item in outcome.swallowed_errors],
            "partial_error": outcome.partial_error,
            "summary": summary,
        }
        if outcome.error:
            data_payload["error"] = outcome.error

        return ToolResult(
            classification=classification,
            evidence_refs=snapshot_ids,
            data=data_payload,
        )
