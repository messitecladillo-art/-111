"""Bounded SAV decoding in a disposable process, without HTTP or project writes.

Only pyreadstat's raw values are returned. User-defined missing codes remain data;
date/time formats remain numeric SPSS encodings. The caller owns authorization,
upload consent, mapping, and any later persistence.
"""
from __future__ import annotations

import asyncio
import ctypes
import hashlib
import json
import math
import numbers
import os
import re
import shutil
import sys
import tempfile
import time
import unicodedata
import uuid
from pathlib import Path
from typing import Any, Callable

if not __package__:
    # Isolated worker: add only the trusted source root, never the upload directory.
    sys.path.insert(0, str(Path(__file__).resolve().parents[4]))
from infrastructure import scratch as scratch_runtime
from infrastructure.scratch import (
    private_directory as _private_directory, is_link as _is_link,
    pid_alive as _pid_alive, write_record as _write_record,
    write_lease as _write_lease, emit as _emit, CLEANUP_RETRY_DELAYS,
)

PARSER_VERSION = "pyreadstat/1.3.6"
MAX_BYTES = 2_000_000
MAX_ROWS = 5000
MAX_COLUMNS = 80
MAX_CELLS = 200_000
MAX_TEXT_UNITS = 2000
MAX_SAFE_NUMBER = 9_007_199_254_740_991
MAX_RESULT_BYTES = 12 * 1024 * 1024
MAX_TIMEOUT_SECONDS = 60
INCOMPLETE_LEASE_GRACE_SECONDS = MAX_TIMEOUT_SECONDS + 120

REGISTRATION_TIMEOUT_SECONDS = 2
JOB_PREFIX = "sav-"
JOB_NAME = re.compile(r"^sav-([a-f0-9]{32})$")
MESSAGES = {
    "sav_empty": "请选择包含数据的 SAV 文件。",
    "sav_too_large": "SAV 文件超过 2 MB，请先在原软件中筛选或拆分后导入。",
    "sav_invalid": "无法读取该 SAV 文件，请在 SPSS 中重新保存为 SAV 后重试。",
    "sav_limits": "数据超过 5000 行、80 列或 200000 个单元格，请先筛选或拆分。",
    "sav_text_limit": "存在超过 2000 个字符的文本，请先精简或移除长文本变量。",
    "sav_number_unsafe": "存在非有限值或超出 JavaScript 安全范围的数值，请在原软件中核对后重试。",
    "sav_metadata_invalid": "变量元数据无法完整保留，请在原软件中核对变量定义后重试。",
    "sav_result_too_large": "展开后的数据超过处理上限，请减少变量或长文本后重试。",
    "sav_dependency": "SAV 解析服务尚未准备完成，请联系管理员配置解析依赖。",
    "sav_timeout": "SAV 读取超时，请减少文件规模后重试。",
    "sav_cancelled": "SAV 读取已取消，可以重新选择文件。",
    "sav_worker_failed": "SAV 解析进程未完成，请稍后重试或重新保存文件。",
    "sav_temp_unavailable": "临时处理空间不可用，请联系管理员检查权限与空间。",
    "sav_cleanup_failed": "临时文件未能清理，请联系管理员检查处理空间。",
}


class SurveyImportError(Exception):
    """A stable, public error. Native parser errors never leave the worker."""

    def __init__(self, code: str):
        self.code = code if code in MESSAGES else "sav_worker_failed"
        self.message = MESSAGES[self.code]
        super().__init__(self.message)


def _text(value: Any, *, nullable: bool = False) -> str | None:
    if value is None and nullable:
        return None
    if not isinstance(value, str):
        raise SurveyImportError("sav_metadata_invalid")
    try:
        units = len(value.encode("utf-16-le")) // 2
    except UnicodeError:
        raise SurveyImportError("sav_metadata_invalid") from None
    if units > MAX_TEXT_UNITS:
        raise SurveyImportError("sav_text_limit")
    return value


def _scalar(value: Any, *, system_missing: bool = False) -> str | int | float | None:
    # numpy scalar objects expose item(); arrays and arbitrary objects are rejected.
    if hasattr(value, "item") and type(value).__module__.startswith("numpy"):
        value = value.item()
    if value is None:
        if system_missing:
            return None
        raise SurveyImportError("sav_metadata_invalid")
    if isinstance(value, str):
        return _text(value)
    if isinstance(value, bool) or not isinstance(value, numbers.Real):
        raise SurveyImportError("sav_metadata_invalid")
    try:
        number = float(value)
    except (OverflowError, ValueError):
        raise SurveyImportError("sav_number_unsafe") from None
    if math.isnan(number) and system_missing:
        # With user_missing=True, pyreadstat reserves NaN for system missing.
        return None
    if not math.isfinite(number) or abs(number) > MAX_SAFE_NUMBER:
        raise SurveyImportError("sav_number_unsafe")
    return int(value) if isinstance(value, numbers.Integral) else number


def _date_encoding(original_format: str | None) -> dict[str, Any] | None:
    base = re.match(r"^[A-Z]+", (original_format or "").upper())
    name = base.group(0) if base else ""
    # Only claim encodings defined by the pinned pyreadstat parser. Other
    # display formats remain available verbatim in originalFormat.
    if name in {"DATE", "ADATE", "EDATE", "JDATE", "SDATE", "DATETIME", "YMDHMS"}:
        return {"kind": "date-time", "unit": "seconds",
                "epoch": "1582-10-14T00:00:00", "timezone": None}
    if name in {"TIME", "DTIME"}:
        return {"kind": "duration", "unit": "seconds", "epoch": None, "timezone": None}
    return None


def _shape(rows: Any, columns: Any) -> None:
    if (isinstance(rows, bool) or isinstance(columns, bool)
            or not isinstance(rows, numbers.Integral)
            or not isinstance(columns, numbers.Integral)
            or rows < 1 or columns < 1
            or rows > MAX_ROWS or columns > MAX_COLUMNS
            or rows * columns > MAX_CELLS):
        raise SurveyImportError("sav_limits")


def _column_metadata(meta: Any, names: list[str]) -> list[dict[str, Any]]:
    result = []
    value_labels = getattr(meta, "variable_value_labels", {}) or {}
    missing = getattr(meta, "missing_ranges", {}) or {}
    labels = getattr(meta, "column_names_to_labels", {}) or {}
    formats = getattr(meta, "original_variable_types", {}) or {}
    types = getattr(meta, "readstat_variable_types", {}) or {}
    measures = getattr(meta, "variable_measure", {}) or {}
    alignment = getattr(meta, "variable_alignment", {}) or {}
    for name in names:
        original = _text(formats.get(name), nullable=True)
        ranges, discrete = [], []
        for item in missing.get(name, []):
            if not isinstance(item, dict) or set(item) != {"lo", "hi"}:
                raise SurveyImportError("sav_metadata_invalid")
            lo, hi = _scalar(item["lo"]), _scalar(item["hi"])
            if type(lo) is not type(hi) and not (
                    isinstance(lo, numbers.Real) and isinstance(hi, numbers.Real)):
                raise SurveyImportError("sav_metadata_invalid")
            if lo == hi:
                discrete.append(lo)
            elif isinstance(lo, numbers.Real) and isinstance(hi, numbers.Real) and lo < hi:
                ranges.append({"lo": lo, "hi": hi})
            else:
                raise SurveyImportError("sav_metadata_invalid")
        entries = [{"value": _scalar(value), "label": _text(label)}
                   for value, label in value_labels.get(name, {}).items()]
        measure = measures.get(name, "unknown")
        if measure not in {"nominal", "ordinal", "scale", "unknown"}:
            raise SurveyImportError("sav_metadata_invalid")
        result.append({
            "name": _text(name), "label": _text(labels.get(name), nullable=True),
            "measurement": measure, "originalFormat": original,
            "storageType": _text(types.get(name), nullable=True),
            "alignment": _text(alignment.get(name), nullable=True),
            "valueLabels": entries, "userMissingValues": discrete,
            "userMissingRanges": ranges, "dateEncoding": _date_encoding(original),
            "systemMissingCount": 0,
        })
    return result


def _parse_file(path: Path) -> dict[str, Any]:
    try:
        import pyreadstat
    except ImportError:
        raise SurveyImportError("sav_dependency") from None
    if pyreadstat.__version__ != "1.3.6":
        raise SurveyImportError("sav_dependency")
    size = path.stat().st_size
    if not 0 < size <= MAX_BYTES:
        raise SurveyImportError("sav_empty" if size == 0 else "sav_too_large")
    # The dictionary is checked before data is expanded; read at most one row
    # beyond the limit when a file does not declare a trustworthy row count.
    _, meta = pyreadstat.read_sav(
        str(path), metadataonly=True, user_missing=True,
        apply_value_formats=False, disable_datetime_conversion=True, output_format="dict",
    )
    names = list(meta.column_names)
    if not names or len(names) > MAX_COLUMNS or len(set(names)) != len(names):
        raise SurveyImportError("sav_limits")
    for name in names:
        _text(name)
    if meta.number_rows is not None:
        _shape(meta.number_rows, len(names))
    columns = _column_metadata(meta, names)
    read_limit = min(MAX_ROWS, MAX_CELLS // len(names)) + 1
    data, actual_meta = pyreadstat.read_sav(
        str(path), user_missing=True, apply_value_formats=False,
        disable_datetime_conversion=True, row_limit=read_limit, output_format="dict",
    )
    if list(data) != names or list(actual_meta.column_names) != names:
        raise SurveyImportError("sav_metadata_invalid")
    row_count = len(data[names[0]])
    _shape(row_count, len(names))
    if any(len(data[name]) != row_count for name in names):
        raise SurveyImportError("sav_invalid")
    if meta.number_rows is not None and meta.number_rows != row_count:
        raise SurveyImportError("sav_invalid")
    rows = []
    estimated_bytes = 0
    for index in range(row_count):
        row = []
        for column_index, name in enumerate(names):
            value = _scalar(data[name][index], system_missing=True)
            if value is None:
                columns[column_index]["systemMissingCount"] += 1
            row.append(value)
            estimated_bytes += (len(value.encode("utf-8")) + 8
                                if isinstance(value, str) else 24)
        if estimated_bytes > MAX_RESULT_BYTES:
            raise SurveyImportError("sav_result_too_large")
        rows.append(row)
    return {
        "schema": "survey-import/sav-v1", "format": "sav", "parser": PARSER_VERSION,
        "sourceSha256": hashlib.sha256(path.read_bytes()).hexdigest(), "bytes": size,
        "rowCount": row_count, "columnCount": len(names),
        "fileEncoding": _text(getattr(meta, "file_encoding", None), nullable=True),
        "columns": columns, "rows": rows,
    }








def _remove_job(root: Path, job: Path) -> None:
    if _is_link(job) or job.parent.resolve(strict=True) != root or not JOB_NAME.fullmatch(job.name):
        raise SurveyImportError("sav_cleanup_failed")
    if not job.exists():
        return
    resolved = job.resolve(strict=True)
    if resolved.parent != root:
        raise SurveyImportError("sav_cleanup_failed")
    for attempt in range(len(CLEANUP_RETRY_DELAYS) + 1):
        # Recheck every attempt: retries never widen the deletion boundary.
        if _is_link(job) or job.parent.resolve(strict=True) != root:
            raise SurveyImportError("sav_cleanup_failed")
        try:
            shutil.rmtree(resolved)
            return
        except FileNotFoundError:
            if not job.exists():
                return
            raise SurveyImportError("sav_cleanup_failed") from None
        except OSError as error:
            transient = os.name == "nt" and getattr(error, "winerror", None) in {32, 33}
            if not transient or attempt == len(CLEANUP_RETRY_DELAYS):
                raise SurveyImportError("sav_cleanup_failed") from None
            time.sleep(CLEANUP_RETRY_DELAYS[attempt])








async def _finish_job(
    root: Path, job: Path, process: asyncio.subprocess.Process | None,
    spawning: asyncio.Task | None, waiting: asyncio.Task | None,
    cancellation: asyncio.Task | None,
) -> None:
    # Shield the whole lifecycle in the caller, including process creation.
    if process is None and spawning is not None:
        try:
            process = await spawning
        except (OSError, ValueError):
            process = None
    if process is not None and process.returncode is None:
        try:
            process.kill()
        except ProcessLookupError:
            pass
        await process.wait()
    for task in (waiting, cancellation):
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
    if job.exists():
        _remove_job(root, job)


def _registered_worker(job: Path, identifier: str) -> int | None:
    registration = job / "worker.json"
    if not registration.exists():
        return None
    if _is_link(registration) or registration.stat().st_size > 2048:
        raise SurveyImportError("sav_cleanup_failed")
    entry = json.loads(registration.read_text(encoding="utf-8"))
    pid = entry.get("pid")
    if (entry.get("schema") != "sav-import-worker/v1" or entry.get("id") != identifier
            or isinstance(pid, bool) or not isinstance(pid, int) or not 0 < pid < 2 ** 31):
        raise SurveyImportError("sav_cleanup_failed")
    return pid


def cleanup_stale_imports(temp_root: Path | None = None, *, now: float | None = None) -> list[dict[str, Any]]:
    """Remove expired jobs with proven inactive owners; defer uncertain spawn windows."""
    root = _root(temp_root)
    timestamp = time.time() if now is None else now
    records = []
    # Directory enumeration differs across filesystems; keep opaque receipts stable.
    for job in sorted(root.iterdir(), key=lambda entry: entry.name):
        match = JOB_NAME.fullmatch(job.name)
        if not match or _is_link(job) or not job.is_dir():
            continue
        identifier = match.group(1)
        try:
            lease = job / "lease.json"
            if _is_link(lease):
                continue
            if not lease.exists():
                if job.stat().st_mtime + INCOMPLETE_LEASE_GRACE_SECONDS <= timestamp:
                    worker_pid = _registered_worker(job, identifier)
                    if _pid_alive(worker_pid):
                        records.append({"importId": identifier, "status": "deferred", "at": timestamp})
                        continue
                    _remove_job(root, job)
                    records.append({"importId": identifier, "status": "removed", "at": timestamp})
                continue
            if lease.stat().st_size > 2048:
                records.append({"importId": identifier, "status": "cleanup_failed", "at": timestamp})
                continue
            entry = json.loads(lease.read_text(encoding="utf-8"))
            expires = entry.get("expiresAt")
            if (entry.get("schema") != "sav-import-lease/v1" or entry.get("id") != identifier
                    or isinstance(expires, bool) or not isinstance(expires, (int, float))
                    or not math.isfinite(expires) or expires > timestamp):
                continue
            worker_pid = _registered_worker(job, identifier)
            if (_pid_alive(entry.get("parentPid")) or _pid_alive(entry.get("childPid"))
                    or _pid_alive(worker_pid)):
                records.append({"importId": identifier, "status": "deferred", "at": timestamp})
                continue
            # A legacy/partly registered lease with no child PID cannot prove
            # that OS process creation never happened. Retain it for recovery.
            if entry.get("childPid") is None and worker_pid is None and entry.get("phase") != "prepared":
                records.append({"importId": identifier, "status": "deferred", "at": timestamp})
                continue
            _remove_job(root, job)
            records.append({"importId": identifier, "status": "removed", "at": timestamp})
        except (OSError, ValueError, AttributeError, SurveyImportError):
            records.append({"importId": identifier, "status": "cleanup_failed", "at": timestamp})
    return records




def _root(temp_root: Path | None) -> Path:
    candidate = temp_root if temp_root is not None else Path(tempfile.gettempdir()) / "evix-sav-import-v1"
    try:
        return scratch_runtime.private_root(candidate)
    except scratch_runtime.ScratchError:
        raise SurveyImportError("sav_temp_unavailable") from None


def _process_executable() -> str:
    try:
        return scratch_runtime.process_executable()
    except scratch_runtime.ScratchError:
        raise SurveyImportError("sav_dependency") from None


def _worker_command(upload: Path, result: Path) -> tuple[str, ...]:
    executable = _process_executable()
    script = str(Path(__file__).resolve())
    if executable != sys.executable:
        # The trusted application venv supplies dependencies, without loading
        # .pth hooks or adding the scratch directory to the import search path.
        site_packages = str(Path(sys.prefix) / "Lib" / "site-packages")
        bootstrap = ("import runpy,sys;sys.path.insert(0,sys.argv.pop(1));"
                     "sys.argv.pop(0);runpy.run_path(sys.argv[0],run_name='__main__')")
        return (executable, "-I", "-B", "-c", bootstrap, site_packages,
                script, "--worker", str(upload), str(result))
    return (executable, "-I", "-B", script, "--worker", str(upload), str(result))


async def parse_sav_bytes(
    content: bytes, *, timeout_seconds: float = 15,
    temp_root: Path | None = None, cancel_event: asyncio.Event | None = None,
    on_event: Callable[[dict[str, Any]], None] | None = None,
    include_quality_summary: bool = False,
    construct_map: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    """Apply one spawn+parse deadline, then finish protected termination and cleanup."""
    entered_at = time.monotonic()
    if not isinstance(content, bytes) or not content:
        raise SurveyImportError("sav_empty")
    if len(content) > MAX_BYTES:
        raise SurveyImportError("sav_too_large")
    if (isinstance(timeout_seconds, bool) or not isinstance(timeout_seconds, numbers.Real)
            or not math.isfinite(timeout_seconds) or not 0 < timeout_seconds <= MAX_TIMEOUT_SECONDS):
        raise ValueError("timeout_seconds must be positive and at most 60")
    if cancel_event is not None and cancel_event.is_set():
        raise SurveyImportError("sav_cancelled")
    deadline = entered_at + float(timeout_seconds)
    root = _root(temp_root)
    identifier = uuid.uuid4().hex
    job = root / f"{JOB_PREFIX}{identifier}"
    process = None
    spawning = waiting = cancellation = None
    completed = False
    value = None
    try:
        job.mkdir(mode=0o700)
        _private_directory(job)
        upload, result_path = job / "input.sav", job / "result.json"
        lease = {"schema": "sav-import-lease/v1", "id": identifier,
                 "createdAt": time.time(), "expiresAt": time.time() + max(0, deadline - time.monotonic()) + 10,
                 "parentPid": os.getpid(), "childPid": None, "phase": "prepared"}
        _write_lease(job, lease)
        upload.write_bytes(content)
        environment = {key: value for key, value in os.environ.items()
                       if key.upper() in {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP",
                                          "HOME", "USERPROFILE", "LOCALAPPDATA", "LANG"}}
        environment.update(PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8",
                           OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
        if time.monotonic() >= deadline:
            raise SurveyImportError("sav_timeout")
        lease["phase"] = "spawning"
        _write_lease(job, lease)
        if cancel_event is not None:
            cancellation = asyncio.create_task(cancel_event.wait())
        spawning = asyncio.create_task(asyncio.create_subprocess_exec(
            *_worker_command(upload, result_path), cwd=job, env=environment,
            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        ))
        watched = {spawning}
        if cancellation is not None:
            watched.add(cancellation)
        done, _ = await asyncio.wait(watched, timeout=max(0, deadline - time.monotonic()),
                                     return_when=asyncio.FIRST_COMPLETED)
        if cancellation is not None and cancellation in done:
            raise SurveyImportError("sav_cancelled")
        if spawning not in done:
            raise SurveyImportError("sav_timeout")
        process = spawning.result()
        lease["childPid"] = process.pid
        lease["phase"] = "registered"
        _write_lease(job, lease)
        _emit(on_event, identifier, "started")
        waiting = asyncio.create_task(process.wait())
        watched = {waiting}
        if cancellation is not None:
            watched.add(cancellation)
        done, _ = await asyncio.wait(watched, timeout=max(0, deadline - time.monotonic()),
                                     return_when=asyncio.FIRST_COMPLETED)
        if cancellation is not None and cancellation in done:
            raise SurveyImportError("sav_cancelled")
        if waiting not in done or time.monotonic() >= deadline:
            raise SurveyImportError("sav_timeout")
        if process.returncode != 0 or not result_path.is_file() or _is_link(result_path):
            raise SurveyImportError("sav_worker_failed")
        if result_path.stat().st_size > MAX_RESULT_BYTES:
            raise SurveyImportError("sav_result_too_large")
        response = json.loads(result_path.read_text(encoding="utf-8"),
                              parse_constant=lambda _: (_ for _ in ()).throw(ValueError()))
        if not isinstance(response, dict):
            raise SurveyImportError("sav_worker_failed")
        if response.get("ok") is not True:
            raise SurveyImportError(response.get("code", "sav_worker_failed"))
        value = response.get("result")
        if not isinstance(value, dict) or value.get("sourceSha256") != hashlib.sha256(content).hexdigest():
            raise SurveyImportError("sav_worker_failed")
        completed = True
        return value
    except asyncio.CancelledError:
        raise
    except SurveyImportError:
        raise
    except (OSError, ValueError, TypeError):
        raise SurveyImportError("sav_worker_failed") from None
    finally:
        # Repeated HTTP/task cancellation cannot interrupt child reaping or
        # directory removal. Cancellation is propagated after cleanup completes.
        cleanup = asyncio.create_task(_finish_job(root, job, process, spawning, waiting, cancellation))
        interrupted = False
        try:
            while True:
                try:
                    await asyncio.shield(cleanup)
                    break
                except asyncio.CancelledError:
                    interrupted = True
                    if cleanup.cancelled():
                        raise SurveyImportError("sav_cleanup_failed") from None
                    if cleanup.done():
                        cleanup.result()
                        break
        except (OSError, SurveyImportError):
            _emit(on_event, identifier, "cleanup_failed")
            raise SurveyImportError("sav_cleanup_failed") from None
        if completed and value is not None:
            value["cleanup"] = {"completed": True, "reason": "temporary-upload"}
            if include_quality_summary:
                value["qualitySummary"] = build_fieldwork_import_quality_summary(
                    value,
                    construct_map=construct_map,
                )
        _emit(on_event, identifier, "completed_cleaned" if completed else "failed_cleaned")
        if interrupted:
            raise asyncio.CancelledError


CFA_MIN_ITEMS_PER_CONSTRUCT = 3
STRAIGHTLINING_MIN_ANSWERED_ITEMS = 3
HIGH_ROW_MISSING_RATIO = 0.50
LIKERT_CARDINALITY_MIN = 3
LIKERT_CARDINALITY_MAX = 11
LIKERT_MEAN_IMPUTATION_BAN_NOTE = (
    "定序李克特量表缺失值严禁采用邻近行均值或算术均值插补，以免扭曲定序分布离散度与组间方差；"
    "请依据缺失机制选用多重插补、随机森林迭代填补或全信息最大似然估计，跳题路由产生的结构性未观测项须按条件路径分母归口统计。"
)

_DEMOGRAPHIC_OR_ID_COL_RE = re.compile(
    r"(?:^(?:id|uid|uuid|respondent|case_?id|ip|phone|mobile|time|duration|elapsed|submit|start|end|gender|sex|age|edu|income|city|region|province|occupation|grade)\b"
    r"|编号|序号|作答时长|提交时间|开始时间|性别|年龄|学历|收入|职业|省份|城市|地区|年级)",
    re.IGNORECASE,
)
_POSITIVE_ANCHOR_RE = re.compile(r"(?:非常同意|完全同意|非常满意|非常符合|极高|完全愿意|强烈推荐|非常好)")
_NEGATIVE_ANCHOR_RE = re.compile(r"(?:非常不同意|完全不同意|非常不满意|完全不符合|极低|完全不愿意|绝不推荐|非常差)")
_REVERSE_ITEM_CUE_RE = re.compile(
    r"(?:(?:^|[_\-.])(?:r|rev|reverse)(?:$|[0-9_\-.])|反向|逆向|倒置|感到困难|难以理解|繁琐复杂|流于形式|形同虚设|毫无帮助)",
    re.IGNORECASE,
)
_QUESTION_PREFIX_STRIP_RE = re.compile(
    r"^\s*(?:第?\s*[0-9一二三四五六七八九十]+\s*[题部分章节.]|[QqＱ]\s*0*\d+(?:[_\-.]\d+)?[.:：_\-\s]*|\d+(?:[_\-.]\d+)?[.:：、_\-\s]+)+",
)
_CONSTRUCT_VAR_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"^([A-Za-z\u4e00-\u9fa5]{2,24}?)[_\-.]0*\d+$"),
    re.compile(r"^([Qq]\d+)[_\-.]0*\d+$"),
    re.compile(r"^([A-Za-z]{2,16})0*\d+$"),
)
_CONSTRUCT_LABEL_SPLIT_RE = re.compile(r"^\s*([\u4e00-\u9fa5A-Za-z]{2,18})\s*[_\-—:：｜|/]\s*(.+)$")


def is_user_missing_value(value: Any, column: dict[str, Any]) -> bool:
    """Return True when a non-null SAV cell matches discrete or ranged user-defined missing codes."""
    if value is None or isinstance(value, bool):
        return False
    discrete = column.get("userMissingValues") or ()
    if any(value == code and type(value) is type(code) for code in discrete):
        return True
    if isinstance(value, numbers.Real):
        num = float(value)
        if any(isinstance(code, numbers.Real) and not isinstance(code, bool) and float(code) == num for code in discrete):
            return True
        for rng in column.get("userMissingRanges") or ():
            lo, hi = rng.get("lo"), rng.get("hi")
            if isinstance(lo, numbers.Real) and isinstance(hi, numbers.Real) and float(lo) <= num <= float(hi):
                return True
    return False


def _substantive_value_labels(column: dict[str, Any]) -> list[dict[str, Any]]:
    result = []
    for entry in column.get("valueLabels") or ():
        val = entry.get("value")
        if isinstance(val, bool) or not isinstance(val, numbers.Real):
            continue
        if is_user_missing_value(val, column):
            continue
        result.append({"value": float(val), "label": str(entry.get("label") or "")})
    result.sort(key=lambda item: item["value"])
    return result


def infer_likert_and_scale_columns(
    columns: list[dict[str, Any]],
    rows: list[list[Any]] | None = None,
) -> list[dict[str, Any]]:
    """Identify ordinal Likert and numeric rating columns, polarity direction, and reverse-coding cues."""
    diagnostics: list[dict[str, Any]] = []
    safe_rows = rows or []
    for col_idx, col in enumerate(columns):
        if col.get("dateEncoding") is not None:
            continue
        name = str(col.get("name") or "")
        label = str(col.get("label") or "")
        combined_header = f"{name} {label}".strip()
        if _DEMOGRAPHIC_OR_ID_COL_RE.search(combined_header):
            continue

        measurement = str(col.get("measurement") or "unknown")
        labeled = _substantive_value_labels(col)
        observed_nums: list[float] = []
        for row in safe_rows:
            if col_idx >= len(row):
                continue
            cell = row[col_idx]
            if cell is None or isinstance(cell, bool) or not isinstance(cell, numbers.Real):
                continue
            if is_user_missing_value(cell, col):
                continue
            observed_nums.append(float(cell))

        is_likert_labeled = (
            LIKERT_CARDINALITY_MIN <= len(labeled) <= LIKERT_CARDINALITY_MAX
            and all(float(item["value"]).is_integer() for item in labeled)
        )
        distinct_obs = sorted(set(observed_nums))
        is_integer_bounded = (
            bool(distinct_obs)
            and all(float(v).is_integer() and 1.0 <= v <= 10.0 for v in distinct_obs)
            and (max(distinct_obs) - min(distinct_obs) <= 10.0)
        )

        if measurement == "nominal" and not is_likert_labeled:
            continue
        if not (is_likert_labeled or (measurement in {"ordinal", "scale"} and (labeled or is_integer_bounded))):
            continue

        if labeled:
            min_code = labeled[0]["value"]
            max_code = labeled[-1]["value"]
            min_label = labeled[0]["label"]
            max_label = labeled[-1]["label"]
            cardinality = len(labeled)
        elif distinct_obs:
            min_code = min(distinct_obs)
            max_code = max(distinct_obs)
            min_label = ""
            max_label = ""
            cardinality = int(max_code - min_code + 1)
        else:
            continue

        polarity_inverted = bool(
            min_label
            and max_label
            and _POSITIVE_ANCHOR_RE.search(min_label)
            and _NEGATIVE_ANCHOR_RE.search(max_label)
        )
        needs_reverse = bool(_REVERSE_ITEM_CUE_RE.search(name) or _REVERSE_ITEM_CUE_RE.search(label))
        recode_formula = (
            f"X_rev = {int(min_code + max_code) if (min_code + max_code).is_integer() else (min_code + max_code)} - X"
            if (needs_reverse or polarity_inverted)
            else None
        )
        diagnostics.append(
            {
                "name": name,
                "label": label or None,
                "columnIndex": col_idx,
                "measurement": measurement,
                "isOrdinalLikert": measurement == "ordinal" or is_likert_labeled,
                "minCode": int(min_code) if float(min_code).is_integer() else min_code,
                "maxCode": int(max_code) if float(max_code).is_integer() else max_code,
                "cardinality": cardinality,
                "polarityInverted": polarity_inverted,
                "needsReverseCoding": needs_reverse,
                "reverseRecodeFormula": recode_formula,
            }
        )
    return diagnostics


def detect_straightlining_rows(
    rows: list[list[Any]],
    columns: list[dict[str, Any]],
    *,
    scale_column_names: list[str] | tuple[str, ...] | None = None,
    min_answered_items: int = STRAIGHTLINING_MIN_ANSWERED_ITEMS,
) -> dict[str, Any]:
    """Count rows where substantive responses across Likert/scale items have zero standard deviation (SD = 0)."""
    if isinstance(min_answered_items, bool) or not isinstance(min_answered_items, int) or min_answered_items < 2:
        raise ValueError("min_answered_items must be an integer >= 2")

    if scale_column_names is not None:
        wanted = set(scale_column_names)
        target_indices = [idx for idx, col in enumerate(columns) if col.get("name") in wanted]
    else:
        inferred = infer_likert_and_scale_columns(columns, rows)
        target_indices = [item["columnIndex"] for item in inferred]

    flagged_indices: list[int] = []
    uniform_values: dict[int, float | int] = {}
    evaluated_rows = 0

    for row_idx, row in enumerate(rows):
        scores: list[float] = []
        for col_idx in target_indices:
            if col_idx >= len(row):
                continue
            cell = row[col_idx]
            col = columns[col_idx]
            if cell is None or isinstance(cell, bool) or not isinstance(cell, numbers.Real):
                continue
            if is_user_missing_value(cell, col):
                continue
            scores.append(float(cell))
        if len(scores) < min_answered_items:
            continue
        evaluated_rows += 1
        mean_val = sum(scores) / len(scores)
        variance = sum((val - mean_val) ** 2 for val in scores) / len(scores)
        sd_val = math.sqrt(variance)
        if sd_val == 0.0:
            flagged_indices.append(row_idx)
            first = scores[0]
            uniform_values[row_idx] = int(first) if first.is_integer() else first

    total_rows = len(rows)
    rate_pct = round((len(flagged_indices) / total_rows) * 100.0, 2) if total_rows > 0 else 0.0
    return {
        "scaleColumnsChecked": [str(columns[idx]["name"]) for idx in target_indices],
        "minAnsweredItems": min_answered_items,
        "evaluatedRowCount": evaluated_rows,
        "straightliningRowCount": len(flagged_indices),
        "straightliningRatePct": rate_pct,
        "straightliningRowIndices": flagged_indices,
        "uniformValuesByRow": uniform_values,
    }


def _auto_group_constructs(
    columns: list[dict[str, Any]],
    scale_meta_by_name: dict[str, dict[str, Any]],
) -> dict[str, list[str]]:
    grouped: dict[str, list[str]] = {}
    for col in columns:
        name = str(col.get("name") or "")
        if name not in scale_meta_by_name:
            continue
        label = str(col.get("label") or "").strip()
        cleaned_label = _QUESTION_PREFIX_STRIP_RE.sub("", label).strip()
        label_match = _CONSTRUCT_LABEL_SPLIT_RE.match(cleaned_label)
        prefix_key: str | None = None
        if label_match:
            prefix_key = label_match.group(1).strip()
        else:
            for pattern in _CONSTRUCT_VAR_PATTERNS:
                var_match = pattern.match(name.strip())
                if var_match:
                    candidate = var_match.group(1)
                    if not re.fullmatch(r"[Qq]", candidate):
                        prefix_key = candidate
                        break
        if prefix_key:
            grouped.setdefault(prefix_key, []).append(name)
    return grouped


def diagnose_construct_cfa_readiness(
    columns: list[dict[str, Any]],
    *,
    rows: list[list[Any]] | None = None,
    construct_map: dict[str, list[str]] | None = None,
    min_items: int = CFA_MIN_ITEMS_PER_CONSTRUCT,
) -> dict[str, Any]:
    """Check whether each latent construct meets the >= 3 indicator CFA identification lower bound."""
    if isinstance(min_items, bool) or not isinstance(min_items, int) or min_items < 2:
        raise ValueError("min_items must be an integer >= 2")

    known_columns = {str(col.get("name") or ""): col for col in columns}
    scale_list = infer_likert_and_scale_columns(columns, rows)
    scale_by_name = {item["name"]: item for item in scale_list}

    resolved_map = (
        {str(k): [str(item) for item in v] for k, v in construct_map.items()}
        if construct_map is not None
        else _auto_group_constructs(columns, scale_by_name)
    )

    construct_reports: list[dict[str, Any]] = []
    underidentified: list[str] = []
    single_item: list[str] = []

    for construct_name, requested_items in resolved_map.items():
        present_items = [item for item in requested_items if item in known_columns]
        missing_columns = [item for item in requested_items if item not in known_columns]
        reverse_items = [
            item
            for item in present_items
            if item in scale_by_name
            and (scale_by_name[item]["needsReverseCoding"] or scale_by_name[item]["polarityInverted"])
        ]
        count = len(present_items)
        identifiable = count >= min_items and not missing_columns
        if count == 1:
            status = "single_item_invalid_latent"
            single_item.append(construct_name)
            underidentified.append(construct_name)
            advice = (
                f"构念“{construct_name}”仅含 1 个观测题项，严禁将单题项显变量直接充当验证性因子分析潜变量，"
                f"请至少补充至 {min_items} 个同质题项或改作显变量纳入回归。"
            )
        elif count < min_items:
            status = "underidentified_below_three"
            underidentified.append(construct_name)
            advice = (
                f"构念“{construct_name}”当前仅含 {count} 个有效观测题项，低于验证性因子分析每潜变量不少于 {min_items} 题的识别下限，"
                "单独估计自由度不足，建议补充同构念测量题项或施加理论等价约束。"
            )
        elif missing_columns:
            status = "missing_mapped_columns"
            underidentified.append(construct_name)
            advice = f"构念“{construct_name}”存在未在数据表中找到的映射列，请先核对变量名映射。"
        else:
            status = "ready"
            advice = (
                f"构念“{construct_name}”含 {count} 个观测题项，满足每潜变量不少于 {min_items} 题的识别下限。"
                + ("计算信度与因子载荷前请先完成反向题重编码。" if reverse_items else "")
            )
        construct_reports.append(
            {
                "construct": construct_name,
                "items": present_items,
                "missingColumns": missing_columns,
                "itemCount": count,
                "minItemsRequired": min_items,
                "cfaIdentifiable": identifiable,
                "reverseCodingItems": reverse_items,
                "status": status,
                "recommendation": advice,
            }
        )

    ready_count = sum(1 for item in construct_reports if item["cfaIdentifiable"])
    return {
        "cfaMinItemsRequired": min_items,
        "constructCount": len(construct_reports),
        "cfaReadyCount": ready_count,
        "underidentifiedConstructs": underidentified,
        "singleItemConstructs": single_item,
        "allConstructsCfaReady": bool(construct_reports) and len(underidentified) == 0,
        "constructs": construct_reports,
    }


def _normalize_stem_token(raw: str) -> str:
    folded = unicodedata.normalize("NFKC", raw or "").lower().strip()
    stripped = _QUESTION_PREFIX_STRIP_RE.sub("", folded)
    return re.sub(r"[\s_\-.:：、，,？?（）()\[\]【】「」『』\"'“”‘’]+", "", stripped)


def _extract_question_code(raw: str) -> str | None:
    folded = unicodedata.normalize("NFKC", raw or "").strip()
    q_match = re.match(r"^\s*[Qq]\s*0*(\d+(?:[_\-.]\d+)?)", folded)
    if q_match:
        return "q" + re.sub(r"[_\-.]+", "_", q_match.group(1))
    n_match = re.match(r"^\s*0*(\d+(?:[_\-.]\d+)?)\s*[.、:：_\-]", folded)
    if n_match:
        return "q" + re.sub(r"[_\-.]+", "_", n_match.group(1))
    return None


def suggest_fieldwork_column_handoff(
    columns: list[dict[str, Any]],
    questionnaire_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Match imported SAV/platform columns to questionnaire items with graded human-review confidence."""
    prepared_targets = []
    for item in questionnaire_items:
        q_id = str(item.get("id") or item.get("questionId") or "").strip()
        q_title = str(item.get("title") or item.get("stem") or item.get("label") or "").strip()
        if not q_id:
            continue
        prepared_targets.append(
            {
                "questionId": q_id,
                "title": q_title,
                "normId": unicodedata.normalize("NFKC", q_id).lower(),
                "code": _extract_question_code(q_id) or _extract_question_code(q_title),
                "normStem": _normalize_stem_token(q_title),
            }
        )

    suggestions: list[dict[str, Any]] = []
    used_questions: set[str] = set()
    for col in columns:
        col_name = str(col.get("name") or "")
        col_label = str(col.get("label") or "")
        norm_col_name = unicodedata.normalize("NFKC", col_name).lower().strip()
        col_code = _extract_question_code(col_name) or _extract_question_code(col_label)
        norm_col_stem = _normalize_stem_token(col_label or col_name)

        best_match: dict[str, Any] | None = None
        confidence = "unmatched"
        reason = "未命中高置信度题项，请人工核对变量映射。"

        for target in prepared_targets:
            if target["questionId"] in used_questions:
                continue
            if norm_col_name == target["normId"]:
                best_match = target
                confidence = "high"
                reason = "变量名与问卷题项编码精确一致，仍请人工确认量表方向。"
                break
            if target["normStem"] and norm_col_stem and norm_col_stem == target["normStem"]:
                best_match = target
                confidence = "high"
                reason = "去除题号前缀后的题干文本完全一致，请人工确认编码值标签。"
                break

        if best_match is None:
            for target in prepared_targets:
                if target["questionId"] in used_questions:
                    continue
                stem_overlap = bool(
                    target["normStem"]
                    and norm_col_stem
                    and len(min(target["normStem"], norm_col_stem, key=len)) >= 4
                    and (target["normStem"] in norm_col_stem or norm_col_stem in target["normStem"])
                )
                if col_code and target["code"] and col_code == target["code"] and stem_overlap:
                    best_match = target
                    confidence = "high"
                    reason = "题号前缀与核心题干双重吻合，请人工复核缺失码设置。"
                    break
                if stem_overlap:
                    best_match = target
                    confidence = "medium"
                    reason = "题干核心语义高度重合，请人工核对是否为同一测量题项。"
                    break
                if col_code and target["code"] and col_code == target["code"]:
                    best_match = target
                    confidence = "low"
                    reason = "仅题号序号对应一致，必须人工核对题干内容防止平台导出错位。"
                    break

        if best_match is not None:
            used_questions.add(best_match["questionId"])

        suggestions.append(
            {
                "column": col_name,
                "columnLabel": col_label or None,
                "suggestedQuestionId": best_match["questionId"] if best_match else None,
                "confidence": confidence,
                "requiresHumanConfirmation": True,
                "reason": reason,
            }
        )
    return suggestions


def build_fieldwork_import_quality_summary(
    decoded: dict[str, Any],
    *,
    construct_map: dict[str, list[str]] | None = None,
    questionnaire_items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Generate a 4-stage fieldwork quality-control, straight-lining, CFA readiness, and Likert imputation summary."""
    columns = list(decoded.get("columns") or ())
    rows = list(decoded.get("rows") or ())
    row_count = len(rows)
    col_count = len(columns)

    scale_columns = infer_likert_and_scale_columns(columns, rows)
    scale_names = {item["name"] for item in scale_columns}
    ordinal_names = {item["name"] for item in scale_columns if item["isOrdinalLikert"]}

    straightlining = detect_straightlining_rows(rows, columns)
    construct_readiness = diagnose_construct_cfa_readiness(
        columns,
        rows=rows,
        construct_map=construct_map,
    )

    column_missing_profiles: list[dict[str, Any]] = []
    ordinal_columns_with_missing: list[str] = []
    out_of_scale_cells = 0

    labeled_bounds: dict[int, tuple[float, float]] = {}
    for idx, col in enumerate(columns):
        sub_labels = _substantive_value_labels(col)
        if sub_labels:
            labeled_bounds[idx] = (sub_labels[0]["value"], sub_labels[-1]["value"])

    high_missing_rows: set[int] = set()
    rows_with_out_of_scale: set[int] = set()
    user_missing_counts = [0] * col_count
    sys_missing_counts = [0] * col_count

    for row_idx, row in enumerate(rows):
        missing_in_row = 0
        for col_idx, col in enumerate(columns):
            cell = row[col_idx] if col_idx < len(row) else None
            if cell is None or (isinstance(cell, str) and not cell.strip()):
                sys_missing_counts[col_idx] += 1
                missing_in_row += 1
            elif is_user_missing_value(cell, col):
                user_missing_counts[col_idx] += 1
                missing_in_row += 1
            elif col_idx in labeled_bounds and isinstance(cell, numbers.Real) and not isinstance(cell, bool):
                lo_bound, hi_bound = labeled_bounds[col_idx]
                if float(cell) < lo_bound or float(cell) > hi_bound:
                    out_of_scale_cells += 1
                    rows_with_out_of_scale.add(row_idx)
        if col_count > 0 and (missing_in_row / col_count) > HIGH_ROW_MISSING_RATIO:
            high_missing_rows.add(row_idx)

    for col_idx, col in enumerate(columns):
        col_name = str(col.get("name") or "")
        total_miss = sys_missing_counts[col_idx] + user_missing_counts[col_idx]
        miss_pct = round((total_miss / row_count) * 100.0, 2) if row_count > 0 else 0.0
        is_ord = col_name in ordinal_names or col.get("measurement") == "ordinal"
        if is_ord and total_miss > 0:
            ordinal_columns_with_missing.append(col_name)
        column_missing_profiles.append(
            {
                "name": col_name,
                "isOrdinalOrLikert": is_ord,
                "isScaleItem": col_name in scale_names,
                "systemMissingCount": sys_missing_counts[col_idx],
                "userMissingCount": user_missing_counts[col_idx],
                "totalMissingCount": total_miss,
                "missingRatePct": miss_pct,
            }
        )

    straight_set = set(straightlining["straightliningRowIndices"])
    flagged_union = high_missing_rows | straight_set | rows_with_out_of_scale
    clean_row_count = max(0, row_count - len(flagged_union))
    retention_pct = round((clean_row_count / row_count) * 100.0, 2) if row_count > 0 else 0.0

    warnings: list[str] = []
    if straightlining["straightliningRowCount"] > 0:
        warnings.append(
            f"检出 {straightlining['straightliningRowCount']} 份量表同行同分直线作答样本（SD = 0，占 {straightlining['straightliningRatePct']:.2f}%），"
            "建议结合注意力核验题与作答时长执行四阶清洗并在正文中完整披露剔除标准。"
        )
    if construct_readiness["underidentifiedConstructs"]:
        names_joined = "、".join(construct_readiness["underidentifiedConstructs"])
        warnings.append(
            f"构念（{names_joined}）有效观测题项少于 {CFA_MIN_ITEMS_PER_CONSTRUCT} 题，不满足验证性因子分析三指标识别下限。"
        )
    reverse_cols = [
        item["name"] for item in scale_columns if item["needsReverseCoding"] or item["polarityInverted"]
    ]
    if reverse_cols:
        warnings.append(
            f"检测到 {len(reverse_cols)} 个反向计分或极性倒置题项（{'、'.join(reverse_cols[:6])}），"
            "进入信度与因子建模前须先执行 k + 1 - X 同向化重编码。"
        )
    if ordinal_columns_with_missing:
        warnings.append(LIKERT_MEAN_IMPUTATION_BAN_NOTE)
    if out_of_scale_cells > 0:
        warnings.append(
            f"检测到 {out_of_scale_cells} 个超出值标签定义区间的异常编码单元格，请先核实是否属于未声明的拒答或跳题编码。"
        )

    summary: dict[str, Any] = {
        "schema": "survey-import-qc/v1",
        "rowCount": row_count,
        "columnCount": col_count,
        "scaleColumnCount": len(scale_columns),
        "ordinalColumnCount": len(ordinal_names),
        "scaleColumns": scale_columns,
        "straightlining": straightlining,
        "constructReadiness": construct_readiness,
        "missingnessAndImputation": {
            "forbidMeanImputationOnOrdinal": True,
            "imputationGuidance": LIKERT_MEAN_IMPUTATION_BAN_NOTE,
            "ordinalColumnsWithMissing": ordinal_columns_with_missing,
            "columns": column_missing_profiles,
        },
        "fourStageCleaningFunnel": {
            "stage1HighMissingRows": len(high_missing_rows),
            "stage2StraightliningSdZeroRows": straightlining["straightliningRowCount"],
            "stage3OutOfScaleRows": len(rows_with_out_of_scale),
            "stage3OutOfScaleCells": out_of_scale_cells,
            "stage4CleanRetainedRows": clean_row_count,
            "effectiveRetentionPct": retention_pct,
        },
        "warnings": warnings,
    }
    if questionnaire_items is not None:
        summary["columnHandoffSuggestions"] = suggest_fieldwork_column_handoff(columns, questionnaire_items)
    return summary


async def parse_sav_with_fieldwork_qc(
    content: bytes,
    *,
    timeout_seconds: float = 15,
    temp_root: Path | None = None,
    cancel_event: asyncio.Event | None = None,
    on_event: Callable[[dict[str, Any]], None] | None = None,
    construct_map: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    """Decode SAV in the isolated disposable worker and attach the structured fieldwork QC summary."""
    return await parse_sav_bytes(
        content,
        timeout_seconds=timeout_seconds,
        temp_root=temp_root,
        cancel_event=cancel_event,
        on_event=on_event,
        include_quality_summary=True,
        construct_map=construct_map,
    )





def _linux_worker_limits() -> None:
    if sys.platform.startswith("linux"):
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024,) * 2)
        resource.setrlimit(resource.RLIMIT_CPU, (10, 11))
        resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_RESULT_BYTES,) * 2)


def _register_worker(input_path: Path, output_path: Path) -> None:
    job = input_path.parent
    match = JOB_NAME.fullmatch(job.name)
    if (not match or _is_link(job) or input_path.name != "input.sav"
            or output_path.name != "result.json" or output_path.parent != job):
        raise SurveyImportError("sav_worker_failed")
    identifier = match.group(1)
    _write_record(job, "worker.json", {"schema": "sav-import-worker/v1", "id": identifier,
                                     "pid": os.getpid(), "at": time.time()})
    # The child cannot read an upload until the parent has durably registered
    # its PID. An orphan created in the OS-spawn gap therefore never reads SAV.
    deadline = time.monotonic() + REGISTRATION_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        lease_path = job / "lease.json"
        if _is_link(lease_path) or not lease_path.is_file() or lease_path.stat().st_size > 2048:
            raise SurveyImportError("sav_worker_failed")
        entry = json.loads(lease_path.read_text(encoding="utf-8"))
        if (entry.get("schema") != "sav-import-lease/v1" or entry.get("id") != identifier
                or not _pid_alive(entry.get("parentPid"))):
            raise SurveyImportError("sav_worker_failed")
        if entry.get("phase") == "registered" and entry.get("childPid") == os.getpid():
            return
        time.sleep(0.01)
    raise SurveyImportError("sav_worker_failed")


def _worker(input_path: Path, output_path: Path) -> int:
    try:
        _linux_worker_limits()
        _register_worker(input_path, output_path)
        value = _parse_file(input_path)
        response = {"ok": True, "result": value}
        encoded = json.dumps(response, ensure_ascii=False, allow_nan=False,
                             separators=(",", ":")).encode("utf-8")
        if len(encoded) > MAX_RESULT_BYTES:
            raise SurveyImportError("sav_result_too_large")
    except SurveyImportError as error:
        encoded = json.dumps({"ok": False, "code": error.code}).encode("utf-8")
    except Exception:
        # pyreadstat can include paths, labels and source text in its exceptions.
        encoded = b'{"ok":false,"code":"sav_invalid"}'
    output_path.write_bytes(encoded)
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] != "--worker":
        raise SystemExit(2)
    raise SystemExit(_worker(Path(sys.argv[2]), Path(sys.argv[3])))
