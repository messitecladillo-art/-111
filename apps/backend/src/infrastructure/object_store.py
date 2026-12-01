"""Content-addressed local object storage and pure-stdlib S3 SigV4 object store.

Layering contract (enforced by test_architecture.py):
- Lives strictly in `infrastructure`: zero imports from `application`, `multi_agent`,
  `evix_api`, `features`, `fastapi`, or `starlette`.
- `LocalObjectStore` stores immutable blobs by SHA-256 digest (`blobs/aa/bb/<sha256>`)
  with atomic temp-file fsync + rename and strict path-traversal / symlink defenses.
- `S3CompatibleObjectStore` implements AWS Signature Version 4 (`AWS4-HMAC-SHA256`)
  exclusively with Python standard-library primitives (`hashlib`, `hmac`, `urllib`),
  supporting Alibaba Cloud OSS, Cloudflare R2, MinIO, and AWS S3 without extra SDKs.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
from typing import Any, Literal, Protocol, runtime_checkable
import urllib.error
import urllib.parse
import urllib.request

from infrastructure.scratch import is_link, private_directory

OBJECT_STORE_SCHEMA = "EvixObjectStore/v1"
DEFAULT_MAX_OBJECT_BYTES = 50 * 1024 * 1024  # 50 MiB
UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD"

_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")
_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
_SAFE_BUCKET_RE = re.compile(r"^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$")
_SAFE_REGION_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
_UNRESERVED_BYTES = frozenset(
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
)


class ObjectStoreError(ValueError):
    """Domain-safe storage error carrying a machine code and Chinese user-safe message."""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


@dataclass(frozen=True)
class StoredObjectMeta:
    """Immutable receipt for an archived object verified by SHA-256."""

    key: str
    sha256: str
    size_bytes: int
    content_type: str
    created_at: str
    storage_backend: Literal["local", "s3"]
    blob_ref: str
    custom_metadata: dict[str, str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema": OBJECT_STORE_SCHEMA,
            "key": self.key,
            "sha256": self.sha256,
            "sizeBytes": self.size_bytes,
            "size_bytes": self.size_bytes,
            "contentType": self.content_type,
            "content_type": self.content_type,
            "createdAt": self.created_at,
            "created_at": self.created_at,
            "storageBackend": self.storage_backend,
            "storage_backend": self.storage_backend,
            "blobRef": self.blob_ref,
            "blob_ref": self.blob_ref,
            "metadata": dict(self.custom_metadata),
        }

    def keys(self) -> tuple[str, ...]:
        return tuple(self.to_dict().keys())

    def __contains__(self, item: object) -> bool:
        return isinstance(item, str) and item in self.to_dict()

    def __getitem__(self, item: str) -> Any:
        payload = self.to_dict()
        if item not in payload:
            raise KeyError(item)
        return payload[item]


@dataclass(frozen=True)
class SignedS3Request:
    """Deterministic SigV4 request envelope inspectable in offline unit tests."""

    method: str
    url: str
    headers: dict[str, str]
    canonical_request: str
    string_to_sign: str
    signature: str
    payload_sha256: str


@dataclass(frozen=True)
class S3TransportResponse:
    """Minimal HTTP response envelope returned by stdlib or injected S3 transport."""

    status_code: int
    headers: dict[str, str]
    body: bytes


S3TransportCallable = Callable[[SignedS3Request, bytes | None, float], S3TransportResponse]


@runtime_checkable
class ObjectStoreProtocol(Protocol):
    """Unified storage interface shared across single-node local disk and S3 clusters."""

    def put_bytes(
        self,
        key: str,
        data: bytes,
        *,
        content_type: str = "application/octet-stream",
        expected_sha256: str | None = None,
        metadata: Mapping[str, str] | None = None,
    ) -> StoredObjectMeta: ...

    def get_bytes(
        self,
        key: str,
        *,
        verify: bool = True,
        expected_sha256: str | None = None,
    ) -> bytes: ...

    def head(self, key: str) -> StoredObjectMeta | None: ...

    def exists(self, key: str) -> bool: ...

    def delete(self, key: str) -> bool: ...

    def verify_integrity(self, key: str) -> StoredObjectMeta: ...


def _utc_iso(ts: datetime | None = None) -> str:
    current = ts.astimezone(timezone.utc) if ts is not None else datetime.now(timezone.utc)
    return current.isoformat().replace("+00:00", "Z")


def sha256_hex(data: bytes) -> str:
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise ObjectStoreError("invalid_payload", "存储写入载荷必须为字节序列。")
    return hashlib.sha256(bytes(data)).hexdigest()


def _normalize_expected_sha256(expected_sha256: str | None) -> str | None:
    if expected_sha256 is None:
        return None
    if not isinstance(expected_sha256, str):
        raise ObjectStoreError("invalid_sha256", "预期哈希摘要格式无效，须为 64 位十六进制字符串。")
    cleaned = expected_sha256.strip().lower()
    if not _SHA256_HEX_RE.fullmatch(cleaned):
        raise ObjectStoreError("invalid_sha256", "预期哈希摘要格式无效，须为 64 位十六进制字符串。")
    return cleaned


def normalize_object_key(key: str) -> str:
    """Validate and canonicalize a slash-delimited relative object key, blocking traversal."""
    if not isinstance(key, str):
        raise ObjectStoreError("invalid_key", "对象存储键名必须为非空字符串。")
    if "\x00" in key or "\\" in key:
        raise ObjectStoreError("path_traversal", "对象存储键名包含非法路径分隔符或空字节，已拒绝访问。")
    stripped = key.strip()
    if not stripped or len(stripped) > 240:
        raise ObjectStoreError("invalid_key", "对象存储键名不能为空且长度不得超过 240 个字符。")
    if stripped.startswith("/") or stripped.endswith("/") or "//" in stripped:
        raise ObjectStoreError("path_traversal", "对象存储键名不得以斜杠开头或结尾，且不得包含空路径段。")
    if re.match(r"^[A-Za-z]:", stripped):
        raise ObjectStoreError("path_traversal", "对象存储键名不得使用盘符绝对路径。")

    segments = stripped.split("/")
    if len(segments) > 12:
        raise ObjectStoreError("invalid_key", "对象存储键名层级深度不得超过 12 层。")

    for seg in segments:
        if seg in {"", ".", ".."} or ".." in seg:
            raise ObjectStoreError("path_traversal", "对象存储键名包含上级目录越界片段，已拒绝访问。")
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in seg):
            raise ObjectStoreError("invalid_key", "对象存储键名不得包含控制字符。")
        if not _SAFE_SEGMENT_RE.fullmatch(seg):
            raise ObjectStoreError(
                "invalid_key",
                "对象存储键名仅允许字母、数字、点号、下划线与连字符，且每段须以字母或数字开头。",
            )

    normalized = PurePosixPath(*segments).as_posix()
    if normalized != stripped:
        raise ObjectStoreError("path_traversal", "对象存储键名非规范化路径，已拒绝访问。")
    return normalized


def _sanitize_metadata(metadata: Mapping[str, str] | None) -> dict[str, str]:
    if not metadata:
        return {}
    if len(metadata) > 16:
        raise ObjectStoreError("invalid_metadata", "单个存储对象自定义元数据条目不得超过 16 项。")
    cleaned: dict[str, str] = {}
    for raw_k, raw_v in metadata.items():
        k = str(raw_k).strip().lower()
        v = str(raw_v).strip()
        if not re.fullmatch(r"[a-z0-9_-]{1,48}", k):
            raise ObjectStoreError("invalid_metadata", "对象元数据键名仅支持小写字母、数字、下划线与连字符。")
        if len(v) > 256 or any(ord(c) < 32 or ord(c) == 127 for c in v):
            raise ObjectStoreError("invalid_metadata", "对象元数据取值过长或包含非法控制字符。")
        cleaned[k] = v
    return cleaned


def _atomic_write_bytes(target: Path, payload: bytes) -> None:
    """Write bytes to a sibling temporary file, fsync, and atomically replace target."""
    target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp_name = f".{target.name}.{os.getpid()}.{secrets.token_hex(8)}.tmp"
    tmp_path = target.parent / tmp_name
    try:
        with tmp_path.open("wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        tmp_path.replace(target)
    except OSError as exc:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise ObjectStoreError("storage_unavailable", "本地对象存储写入失败，请检查存储目录权限与磁盘空间。") from exc


# ============================================================================
# 1. Content-Addressed LocalObjectStore
# ============================================================================


class LocalObjectStore:
    """Content-addressed local filesystem store with SHA-256 deduplication and atomic rename."""

    def __init__(
        self,
        root_dir: Path | str,
        *,
        max_object_bytes: int = DEFAULT_MAX_OBJECT_BYTES,
    ) -> None:
        if max_object_bytes < 1 or max_object_bytes > 512 * 1024 * 1024:
            raise ObjectStoreError("invalid_config", "对象大小上限配置超出合理范围。")
        raw_root = Path(root_dir)
        if not raw_root.parts or ".." in raw_root.parts:
            raise ObjectStoreError("path_traversal", "本地对象存储根目录不得包含相对上级路径片段。")
        abs_root = raw_root.absolute()
        if any(is_link(parent) for parent in (abs_root, *abs_root.parents)):
            raise ObjectStoreError("path_traversal", "本地对象存储根目录或其父目录不得为符号链接或目录联接。")
        try:
            abs_root.mkdir(parents=True, exist_ok=True, mode=0o700)
            private_directory(abs_root)
            resolved_root = abs_root.resolve(strict=True)
            (resolved_root / "blobs").mkdir(parents=True, exist_ok=True, mode=0o700)
            (resolved_root / "refs").mkdir(parents=True, exist_ok=True, mode=0o700)
        except OSError as exc:
            raise ObjectStoreError("storage_unavailable", "无法初始化本地对象存储根目录。") from exc

        self.root: Path = resolved_root
        self.blobs_root: Path = resolved_root / "blobs"
        self.refs_root: Path = resolved_root / "refs"
        self.max_object_bytes: int = int(max_object_bytes)

    def _ensure_confined(self, candidate: Path, base: Path) -> Path:
        for anc in (candidate, *candidate.parents):
            if anc == self.root:
                break
            if anc.exists() and is_link(anc):
                raise ObjectStoreError("path_traversal", "检测到存储目录内存在非法符号链接，已阻断访问。")
        resolved_parent = candidate.parent.resolve(strict=False)
        resolved_candidate = resolved_parent / candidate.name
        if not resolved_candidate.is_relative_to(base):
            raise ObjectStoreError("path_traversal", "目标存储路径越出受控沙箱根目录，已拒绝访问。")
        return resolved_candidate

    def _blob_path(self, digest: str) -> Path:
        if not _SHA256_HEX_RE.fullmatch(digest):
            raise ObjectStoreError("invalid_sha256", "内部内容寻址哈希格式非法。")
        candidate = self.blobs_root / digest[:2] / digest[2:4] / digest
        return self._ensure_confined(candidate, self.blobs_root)

    def _ref_path(self, normalized_key: str) -> Path:
        rel_parts = normalized_key.split("/")
        rel_parts[-1] = f"{rel_parts[-1]}.meta.json"
        candidate = self.refs_root.joinpath(*rel_parts)
        return self._ensure_confined(candidate, self.refs_root)

    def put_bytes(
        self,
        key: str,
        data: bytes,
        *,
        content_type: str = "application/octet-stream",
        expected_sha256: str | None = None,
        metadata: Mapping[str, str] | None = None,
    ) -> StoredObjectMeta:
        normalized_key = normalize_object_key(key)
        if not isinstance(data, (bytes, bytearray, memoryview)):
            raise ObjectStoreError("invalid_payload", "写入对象内容必须为字节数据。")
        raw = bytes(data)
        if len(raw) > self.max_object_bytes:
            raise ObjectStoreError("size_exceeded", "待存储对象体积超过单文件安全上限。")

        expected = _normalize_expected_sha256(expected_sha256)
        digest = sha256_hex(raw)
        if expected is not None and digest != expected:
            raise ObjectStoreError("integrity_mismatch", "上传对象哈希校验不一致，已拒绝落盘。")

        clean_ct = str(content_type or "application/octet-stream").strip()[:120] or "application/octet-stream"
        if any(ord(c) < 32 or ord(c) == 127 for c in clean_ct):
            raise ObjectStoreError("invalid_metadata", "对象内容类型声明包含非法控制字符。")
        clean_meta = _sanitize_metadata(metadata)

        blob_path = self._blob_path(digest)
        if not blob_path.is_file():
            _atomic_write_bytes(blob_path, raw)
        else:
            # Verify existing deduplicated CAS blob has not suffered bit-rot before linking
            existing_bytes = blob_path.read_bytes()
            if len(existing_bytes) != len(raw) or sha256_hex(existing_bytes) != digest:
                _atomic_write_bytes(blob_path, raw)

        created_at = _utc_iso()
        blob_ref = f"{digest[:2]}/{digest[2:4]}/{digest}"
        meta = StoredObjectMeta(
            key=normalized_key,
            sha256=digest,
            size_bytes=len(raw),
            content_type=clean_ct,
            created_at=created_at,
            storage_backend="local",
            blob_ref=blob_ref,
            custom_metadata=clean_meta,
        )
        ref_path = self._ref_path(normalized_key)
        ref_bytes = json.dumps(meta.to_dict(), ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode(
            "utf-8"
        )
        _atomic_write_bytes(ref_path, ref_bytes)
        return meta

    put = put_bytes

    def head(self, key: str) -> StoredObjectMeta | None:
        normalized_key = normalize_object_key(key)
        ref_path = self._ref_path(normalized_key)
        if not ref_path.is_file():
            return None
        try:
            record = json.loads(ref_path.read_text(encoding="utf-8"))
            digest = str(record["sha256"]).lower()
            if not _SHA256_HEX_RE.fullmatch(digest):
                raise ValueError("bad digest")
            blob_path = self._blob_path(digest)
            if not blob_path.is_file():
                return None
            return StoredObjectMeta(
                key=normalized_key,
                sha256=digest,
                size_bytes=int(record["sizeBytes"]),
                content_type=str(record.get("contentType") or "application/octet-stream"),
                created_at=str(record.get("createdAt") or ""),
                storage_backend="local",
                blob_ref=str(record.get("blobRef") or f"{digest[:2]}/{digest[2:4]}/{digest}"),
                custom_metadata=dict(record.get("metadata") or {}),
            )
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise ObjectStoreError("integrity_mismatch", "存储对象元数据损坏或格式异常。") from exc

    def exists(self, key: str) -> bool:
        return self.head(key) is not None

    def get_bytes(
        self,
        key: str,
        *,
        verify: bool = True,
        expected_sha256: str | None = None,
    ) -> bytes:
        meta = self.head(key)
        if meta is None:
            raise ObjectStoreError("object_not_found", "请求访问的存储对象不存在或已被清理。")
        expected = _normalize_expected_sha256(expected_sha256)
        if expected is not None and meta.sha256 != expected:
            raise ObjectStoreError("integrity_mismatch", "存储对象摘要与预期指纹不一致。")

        blob_path = self._blob_path(meta.sha256)
        try:
            payload = blob_path.read_bytes()
        except OSError as exc:
            raise ObjectStoreError("object_not_found", "底层内容寻址数据块不存在或无法读取。") from exc

        if verify:
            if len(payload) != meta.size_bytes or sha256_hex(payload) != meta.sha256:
                raise ObjectStoreError("integrity_mismatch", "存储对象内容哈希校验失败，文件可能已被篡改或损坏。")
        return payload

    get = get_bytes

    def verify_integrity(self, key: str) -> StoredObjectMeta:
        meta = self.head(key)
        if meta is None:
            raise ObjectStoreError("object_not_found", "请求校验的存储对象不存在。")
        _ = self.get_bytes(key, verify=True, expected_sha256=meta.sha256)
        return meta

    def delete(self, key: str) -> bool:
        normalized_key = normalize_object_key(key)
        ref_path = self._ref_path(normalized_key)
        if not ref_path.is_file():
            return False
        try:
            ref_path.unlink()
        except FileNotFoundError:
            return False
        except OSError as exc:
            raise ObjectStoreError("storage_unavailable", "删除对象引用索引失败。") from exc
        return True

    def list_keys(self, prefix: str = "") -> list[str]:
        clean_prefix = normalize_object_key(prefix) if prefix.strip() else ""
        keys: list[str] = []
        for meta_file in self.refs_root.rglob("*.meta.json"):
            if is_link(meta_file):
                continue
            rel = meta_file.relative_to(self.refs_root).as_posix()
            if not rel.endswith(".meta.json"):
                continue
            key_str = rel[: -len(".meta.json")]
            if not clean_prefix or key_str == clean_prefix or key_str.startswith(clean_prefix + "/"):
                keys.append(key_str)
        keys.sort()
        return keys

    def gc_unreferenced_blobs(self) -> dict[str, int]:
        """Sweep unreferenced CAS blobs that have zero active key pointers."""
        referenced: set[str] = set()
        for meta_file in self.refs_root.rglob("*.meta.json"):
            if is_link(meta_file):
                continue
            try:
                rec = json.loads(meta_file.read_text(encoding="utf-8"))
                digest = str(rec.get("sha256") or "").lower()
                if _SHA256_HEX_RE.fullmatch(digest):
                    referenced.add(digest)
            except (OSError, ValueError, TypeError):
                continue

        scanned_blobs = 0
        reclaimed_blobs = 0
        reclaimed_bytes = 0
        for blob_file in self.blobs_root.rglob("*"):
            if not blob_file.is_file() or blob_file.name.startswith("."):
                continue
            scanned_blobs += 1
            if blob_file.name not in referenced:
                try:
                    size = blob_file.stat().st_size
                    blob_file.unlink()
                    reclaimed_blobs += 1
                    reclaimed_bytes += size
                except OSError:
                    continue

        return {
            "scannedBlobs": scanned_blobs,
            "referencedBlobs": len(referenced),
            "reclaimedBlobs": reclaimed_blobs,
            "reclaimedBytes": reclaimed_bytes,
        }


# ============================================================================
# 2. Pure-Stdlib AWS Signature Version 4 (SigV4) & S3CompatibleObjectStore
# ============================================================================


def canonical_uri_encode(value: str, *, encode_slash: bool = True) -> str:
    """RFC 3986 percent-encoding required by AWS Signature Version 4."""
    raw = value.encode("utf-8")
    out: list[str] = []
    for byte in raw:
        if byte in _UNRESERVED_BYTES or (not encode_slash and byte == ord("/")):
            out.append(chr(byte))
        else:
            out.append(f"%{byte:02X}")
    return "".join(out)


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def derive_sigv4_signing_key(
    secret_access_key: str,
    datestamp: str,
    region: str,
    service: str = "s3",
) -> bytes:
    """Derive AWS4-HMAC-SHA256 4-step signing key (Date -> Region -> Service -> aws4_request)."""
    k_date = _hmac_sha256(("AWS4" + secret_access_key).encode("utf-8"), datestamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    return _hmac_sha256(k_service, "aws4_request")


def build_sigv4_canonical_request(
    method: str,
    canonical_uri: str,
    query_params: Mapping[str, str] | None,
    headers: Mapping[str, str],
    payload_sha256: str,
) -> tuple[str, str]:
    """Construct SigV4 CanonicalRequest and SignedHeaders list."""
    clean_method = method.upper().strip()
    clean_uri = canonical_uri_encode(canonical_uri or "/", encode_slash=False)
    if not clean_uri.startswith("/"):
        clean_uri = "/" + clean_uri

    encoded_pairs: list[tuple[str, str]] = []
    for k, v in (query_params or {}).items():
        encoded_pairs.append((canonical_uri_encode(str(k), encode_slash=True), canonical_uri_encode(str(v), encode_slash=True)))
    encoded_pairs.sort(key=lambda item: (item[0], item[1]))
    canonical_querystring = "&".join(f"{k}={v}" for k, v in encoded_pairs)

    lowered_headers: dict[str, str] = {}
    for hk, hv in headers.items():
        lk = hk.strip().lower()
        lv = re.sub(r"\s+", " ", str(hv).strip())
        lowered_headers[lk] = lv
    sorted_header_names = sorted(lowered_headers.keys())
    canonical_headers = "".join(f"{hk}:{lowered_headers[hk]}\n" for hk in sorted_header_names)
    signed_headers = ";".join(sorted_header_names)

    canonical_request = "\n".join(
        [
            clean_method,
            clean_uri,
            canonical_querystring,
            canonical_headers,
            signed_headers,
            payload_sha256,
        ]
    )
    return canonical_request, signed_headers


def sign_s3_request(
    *,
    method: str,
    endpoint_url: str,
    bucket: str,
    object_key: str,
    access_key_id: str,
    secret_access_key: str,
    region: str = "auto",
    payload_sha256: str = UNSIGNED_PAYLOAD,
    extra_headers: Mapping[str, str] | None = None,
    query_params: Mapping[str, str] | None = None,
    path_style: bool = True,
    now_utc: datetime | None = None,
) -> SignedS3Request:
    """Build a header-authenticated AWS4-HMAC-SHA256 HTTP request using stdlib only."""
    ts = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    amz_date = ts.strftime("%Y%m%dT%H%M%SZ")
    datestamp = ts.strftime("%Y%m%d")

    parsed = urllib.parse.urlsplit(endpoint_url)
    base_path = parsed.path.rstrip("/")
    normalized_key = normalize_object_key(object_key)

    if path_style:
        host = parsed.netloc
        raw_uri = f"{base_path}/{bucket}/{normalized_key}"
    else:
        host = f"{bucket}.{parsed.netloc}"
        raw_uri = f"{base_path}/{normalized_key}"
    if not raw_uri.startswith("/"):
        raw_uri = "/" + raw_uri

    headers_to_sign: dict[str, str] = {
        "host": host,
        "x-amz-content-sha256": payload_sha256,
        "x-amz-date": amz_date,
    }
    if extra_headers:
        for hk, hv in extra_headers.items():
            headers_to_sign[hk.strip().lower()] = str(hv).strip()

    canonical_request, signed_headers = build_sigv4_canonical_request(
        method=method,
        canonical_uri=raw_uri,
        query_params=query_params,
        headers=headers_to_sign,
        payload_sha256=payload_sha256,
    )
    credential_scope = f"{datestamp}/{region}/s3/aws4_request"
    canonical_request_hash = hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            canonical_request_hash,
        ]
    )
    signing_key = derive_sigv4_signing_key(secret_access_key, datestamp, region, "s3")
    signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    authorization = (
        f"AWS4-HMAC-SHA256 Credential={access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    final_headers = dict(headers_to_sign)
    final_headers["Authorization"] = authorization

    encoded_uri = canonical_uri_encode(raw_uri, encode_slash=False)
    qs = ""
    if query_params:
        pairs = sorted(
            (canonical_uri_encode(str(k), encode_slash=True), canonical_uri_encode(str(v), encode_slash=True))
            for k, v in query_params.items()
        )
        qs = "?" + "&".join(f"{k}={v}" for k, v in pairs)
    url = f"{parsed.scheme}://{host}{encoded_uri}{qs}"

    return SignedS3Request(
        method=method.upper().strip(),
        url=url,
        headers=final_headers,
        canonical_request=canonical_request,
        string_to_sign=string_to_sign,
        signature=signature,
        payload_sha256=payload_sha256,
    )


def presign_s3_url(
    *,
    method: str,
    endpoint_url: str,
    bucket: str,
    object_key: str,
    access_key_id: str,
    secret_access_key: str,
    region: str = "auto",
    expires_seconds: int = 900,
    path_style: bool = True,
    now_utc: datetime | None = None,
) -> str:
    """Generate a query-authenticated SigV4 presigned S3/OSS/R2 URL (1s to 7 days)."""
    if not isinstance(expires_seconds, int) or not (1 <= expires_seconds <= 604800):
        raise ObjectStoreError("invalid_s3_config", "预签名链接有效期必须介于 1 秒至 7 天之间。")

    ts = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    amz_date = ts.strftime("%Y%m%dT%H%M%SZ")
    datestamp = ts.strftime("%Y%m%d")

    parsed = urllib.parse.urlsplit(endpoint_url)
    base_path = parsed.path.rstrip("/")
    normalized_key = normalize_object_key(object_key)

    if path_style:
        host = parsed.netloc
        raw_uri = f"{base_path}/{bucket}/{normalized_key}"
    else:
        host = f"{bucket}.{parsed.netloc}"
        raw_uri = f"{base_path}/{normalized_key}"
    if not raw_uri.startswith("/"):
        raw_uri = "/" + raw_uri

    credential_scope = f"{datestamp}/{region}/s3/aws4_request"
    query_params = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{access_key_id}/{credential_scope}",
        "X-Amz-Date": amz_date,
        "X-Amz-Expires": str(expires_seconds),
        "X-Amz-SignedHeaders": "host",
    }
    canonical_request, _ = build_sigv4_canonical_request(
        method=method,
        canonical_uri=raw_uri,
        query_params=query_params,
        headers={"host": host},
        payload_sha256=UNSIGNED_PAYLOAD,
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    signing_key = derive_sigv4_signing_key(secret_access_key, datestamp, region, "s3")
    signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    all_params = {**query_params, "X-Amz-Signature": signature}
    pairs = sorted(
        (canonical_uri_encode(k, encode_slash=True), canonical_uri_encode(v, encode_slash=True))
        for k, v in all_params.items()
    )
    encoded_uri = canonical_uri_encode(raw_uri, encode_slash=False)
    return f"{parsed.scheme}://{host}{encoded_uri}?" + "&".join(f"{k}={v}" for k, v in pairs)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        raise urllib.error.HTTPError(req.full_url, code, "Redirect blocked", headers, fp)


def _default_urllib_s3_transport(
    signed: SignedS3Request,
    body: bytes | None,
    timeout_seconds: float,
) -> S3TransportResponse:
    opener = urllib.request.build_opener(_NoRedirectHandler)
    request_headers = {k: v for k, v in signed.headers.items() if k.lower() != "host"}
    req = urllib.request.Request(
        signed.url,
        data=body,
        headers=request_headers,
        method=signed.method,
    )
    try:
        with opener.open(req, timeout=timeout_seconds) as resp:
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return S3TransportResponse(
                status_code=int(resp.status),
                headers=resp_headers,
                body=resp.read(),
            )
    except urllib.error.HTTPError as exc:
        err_headers = {k.lower(): v for k, v in (exc.headers.items() if exc.headers else [])}
        err_body = exc.read() if exc.fp is not None else b""
        return S3TransportResponse(
            status_code=int(exc.code),
            headers=err_headers,
            body=err_body,
        )
    except OSError as exc:
        raise ObjectStoreError("storage_unavailable", "远端对象存储连接超时或网络不可达。") from exc


class S3CompatibleObjectStore:
    """Stdlib SigV4 client for S3-compatible object stores (Aliyun OSS, Cloudflare R2, MinIO, S3)."""

    def __init__(
        self,
        *,
        endpoint_url: str,
        bucket: str,
        access_key_id: str,
        secret_access_key: str,
        region: str = "auto",
        key_prefix: str = "",
        path_style: bool = True,
        timeout_seconds: float = 15.0,
        max_object_bytes: int = DEFAULT_MAX_OBJECT_BYTES,
        allow_insecure_http_for_local_test: bool = False,
        transport: S3TransportCallable | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        if not isinstance(endpoint_url, str) or not endpoint_url.strip():
            raise ObjectStoreError("invalid_s3_config", "远端对象存储端点地址不能为空。")
        parsed = urllib.parse.urlsplit(endpoint_url.strip())
        if parsed.username or parsed.password or parsed.query or parsed.fragment or not parsed.hostname:
            raise ObjectStoreError("invalid_s3_config", "远端对象存储端点地址格式不合法。")
        if parsed.scheme != "https":
            is_loopback = parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost", "::1"}
            if not (allow_insecure_http_for_local_test and is_loopback):
                raise ObjectStoreError("invalid_s3_config", "生产环境远端对象存储端点必须启用 HTTPS 加密传输。")

        clean_bucket = bucket.strip()
        if not _SAFE_BUCKET_RE.fullmatch(clean_bucket):
            raise ObjectStoreError("invalid_s3_config", "对象存储桶名称不符合规范。")
        if not access_key_id.strip() or not secret_access_key.strip():
            raise ObjectStoreError("invalid_s3_config", "对象存储访问凭证不能为空。")
        clean_region = region.strip() or "auto"
        if not _SAFE_REGION_RE.fullmatch(clean_region):
            raise ObjectStoreError("invalid_s3_config", "对象存储区域标识格式不合法。")

        self.endpoint_url = endpoint_url.strip().rstrip("/")
        self.bucket = clean_bucket
        self._access_key_id = access_key_id.strip()
        self._secret_access_key = secret_access_key.strip()
        self.region = clean_region
        self.key_prefix = normalize_object_key(key_prefix) if key_prefix.strip() else ""
        self.path_style = bool(path_style)
        self.timeout_seconds = float(timeout_seconds)
        self.max_object_bytes = int(max_object_bytes)
        self._transport: S3TransportCallable = transport or _default_urllib_s3_transport
        self._clock: Callable[[], datetime] = clock or (lambda: datetime.now(timezone.utc))

    def __repr__(self) -> str:
        return (
            f"S3CompatibleObjectStore(endpoint_url={self.endpoint_url!r}, "
            f"bucket={self.bucket!r}, region={self.region!r}, prefix={self.key_prefix!r})"
        )

    def _full_key(self, key: str) -> tuple[str, str]:
        normalized = normalize_object_key(key)
        full = f"{self.key_prefix}/{normalized}" if self.key_prefix else normalized
        return normalized, full

    def put_bytes(
        self,
        key: str,
        data: bytes,
        *,
        content_type: str = "application/octet-stream",
        expected_sha256: str | None = None,
        metadata: Mapping[str, str] | None = None,
    ) -> StoredObjectMeta:
        normalized_key, full_key = self._full_key(key)
        if not isinstance(data, (bytes, bytearray, memoryview)):
            raise ObjectStoreError("invalid_payload", "写入对象内容必须为字节数据。")
        raw = bytes(data)
        if len(raw) > self.max_object_bytes:
            raise ObjectStoreError("size_exceeded", "待上传对象体积超过单文件安全上限。")

        expected = _normalize_expected_sha256(expected_sha256)
        digest = sha256_hex(raw)
        if expected is not None and digest != expected:
            raise ObjectStoreError("integrity_mismatch", "上传对象哈希校验不一致，已拒绝发送至远端存储。")

        clean_ct = str(content_type or "application/octet-stream").strip()[:120] or "application/octet-stream"
        clean_meta = _sanitize_metadata(metadata)
        now_val = self._clock()
        created_at = _utc_iso(now_val)

        extra_headers: dict[str, str] = {
            "content-type": clean_ct,
            "content-length": str(len(raw)),
            "x-amz-meta-evix-sha256": digest,
            "x-amz-meta-evix-created-at": created_at,
        }
        for mk, mv in clean_meta.items():
            extra_headers[f"x-amz-meta-usr-{mk}"] = mv

        signed = sign_s3_request(
            method="PUT",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            payload_sha256=digest,
            extra_headers=extra_headers,
            path_style=self.path_style,
            now_utc=now_val,
        )
        resp = self._transport(signed, raw, self.timeout_seconds)
        if resp.status_code not in {200, 201, 204}:
            raise ObjectStoreError("remote_http_error", "远端对象存储写入请求未成功完成，请检查存储桶权限配置。")

        return StoredObjectMeta(
            key=normalized_key,
            sha256=digest,
            size_bytes=len(raw),
            content_type=clean_ct,
            created_at=created_at,
            storage_backend="s3",
            blob_ref=f"s3://{self.bucket}/{full_key}",
            custom_metadata=clean_meta,
        )

    put = put_bytes

    def head(self, key: str) -> StoredObjectMeta | None:
        normalized_key, full_key = self._full_key(key)
        signed = sign_s3_request(
            method="HEAD",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            payload_sha256=sha256_hex(b""),
            path_style=self.path_style,
            now_utc=self._clock(),
        )
        resp = self._transport(signed, None, self.timeout_seconds)
        if resp.status_code == 404:
            return None
        if resp.status_code != 200:
            raise ObjectStoreError("remote_http_error", "查询远端存储对象元数据失败。")

        hdrs = {k.lower(): v for k, v in resp.headers.items()}
        recorded_sha = hdrs.get("x-amz-meta-evix-sha256", "").strip().lower()
        if recorded_sha and not _SHA256_HEX_RE.fullmatch(recorded_sha):
            raise ObjectStoreError("integrity_mismatch", "远端对象存储返回的哈希元数据格式损坏。")
        size_bytes = int(hdrs.get("content-length") or 0)
        custom_meta = {
            hk[len("x-amz-meta-usr-") :]: hv
            for hk, hv in hdrs.items()
            if hk.startswith("x-amz-meta-usr-")
        }
        return StoredObjectMeta(
            key=normalized_key,
            sha256=recorded_sha,
            size_bytes=size_bytes,
            content_type=hdrs.get("content-type", "application/octet-stream"),
            created_at=hdrs.get("x-amz-meta-evix-created-at", ""),
            storage_backend="s3",
            blob_ref=f"s3://{self.bucket}/{full_key}",
            custom_metadata=custom_meta,
        )

    def exists(self, key: str) -> bool:
        return self.head(key) is not None

    def get_bytes(
        self,
        key: str,
        *,
        verify: bool = True,
        expected_sha256: str | None = None,
    ) -> bytes:
        _, full_key = self._full_key(key)
        expected = _normalize_expected_sha256(expected_sha256)
        signed = sign_s3_request(
            method="GET",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            payload_sha256=sha256_hex(b""),
            path_style=self.path_style,
            now_utc=self._clock(),
        )
        resp = self._transport(signed, None, self.timeout_seconds)
        if resp.status_code == 404:
            raise ObjectStoreError("object_not_found", "请求下载的远端存储对象不存在。")
        if resp.status_code != 200:
            raise ObjectStoreError("remote_http_error", "从远端对象存储读取内容失败。")

        payload = bytes(resp.body)
        if len(payload) > self.max_object_bytes:
            raise ObjectStoreError("size_exceeded", "远端对象响应体积超过安全上限。")

        hdrs = {k.lower(): v for k, v in resp.headers.items()}
        header_sha = hdrs.get("x-amz-meta-evix-sha256", "").strip().lower()
        actual_sha = sha256_hex(payload)

        if expected is not None and actual_sha != expected:
            raise ObjectStoreError("integrity_mismatch", "远端对象内容摘要与预期指纹不一致。")
        if verify and header_sha:
            if not _SHA256_HEX_RE.fullmatch(header_sha) or actual_sha != header_sha:
                raise ObjectStoreError("integrity_mismatch", "远端对象内容与记录的哈希元数据不一致。")
        return payload

    get = get_bytes

    def verify_integrity(self, key: str) -> StoredObjectMeta:
        meta = self.head(key)
        if meta is None:
            raise ObjectStoreError("object_not_found", "请求校验的远端存储对象不存在。")
        payload = self.get_bytes(key, verify=True, expected_sha256=meta.sha256 or None)
        actual_sha = sha256_hex(payload)
        if meta.size_bytes and len(payload) != meta.size_bytes:
            raise ObjectStoreError("integrity_mismatch", "远端存储对象字节长度与元数据不一致。")
        return StoredObjectMeta(
            key=meta.key,
            sha256=actual_sha,
            size_bytes=len(payload),
            content_type=meta.content_type,
            created_at=meta.created_at,
            storage_backend="s3",
            blob_ref=meta.blob_ref,
            custom_metadata=meta.custom_metadata,
        )

    def delete(self, key: str) -> bool:
        _, full_key = self._full_key(key)
        signed = sign_s3_request(
            method="DELETE",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            payload_sha256=sha256_hex(b""),
            path_style=self.path_style,
            now_utc=self._clock(),
        )
        resp = self._transport(signed, None, self.timeout_seconds)
        if resp.status_code == 404:
            return False
        if resp.status_code not in {200, 202, 204}:
            raise ObjectStoreError("remote_http_error", "删除远端存储对象请求失败。")
        return True

    def presign_get_url(self, key: str, *, expires_seconds: int = 900) -> str:
        _, full_key = self._full_key(key)
        return presign_s3_url(
            method="GET",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            expires_seconds=expires_seconds,
            path_style=self.path_style,
            now_utc=self._clock(),
        )

    def presign_put_url(self, key: str, *, expires_seconds: int = 900) -> str:
        _, full_key = self._full_key(key)
        return presign_s3_url(
            method="PUT",
            endpoint_url=self.endpoint_url,
            bucket=self.bucket,
            object_key=full_key,
            access_key_id=self._access_key_id,
            secret_access_key=self._secret_access_key,
            region=self.region,
            expires_seconds=expires_seconds,
            path_style=self.path_style,
            now_utc=self._clock(),
        )


def create_object_store(
    *,
    local_root: Path | str = Path(".local/object-store"),
    s3_endpoint_url: str = "",
    s3_bucket: str = "",
    s3_access_key_id: str = "",
    s3_secret_access_key: str = "",
    s3_region: str = "auto",
    s3_prefix: str = "",
    max_object_bytes: int = DEFAULT_MAX_OBJECT_BYTES,
) -> ObjectStoreProtocol:
    """Factory selecting S3-compatible object store when configured, else LocalObjectStore."""
    if s3_endpoint_url.strip():
        return S3CompatibleObjectStore(
            endpoint_url=s3_endpoint_url,
            bucket=s3_bucket,
            access_key_id=s3_access_key_id,
            secret_access_key=s3_secret_access_key,
            region=s3_region,
            key_prefix=s3_prefix,
            max_object_bytes=max_object_bytes,
        )
    return LocalObjectStore(local_root, max_object_bytes=max_object_bytes)
