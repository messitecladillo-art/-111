"""API HTTP security headers, trusted-proxy client IP resolution, anti-scraping filter, and LRU sliding-window throttling."""

from collections import OrderedDict, deque
from functools import lru_cache
import ipaddress
import math
import re
import time
import unicodedata
from urllib.parse import quote

from fastapi import Request
from fastapi.responses import JSONResponse

SCRAPER_UA_RE = re.compile(r"(sqlmap|nikto|nmap|masscan|acunetix|scrapy|httrack|webcopier)", re.IGNORECASE)
_UNSAFE_FILENAME_CHARS_RE = re.compile(r'[\\/"\';<>:|?*]+')
_EXT_RE = re.compile(r"\.([A-Za-z0-9]{1,10})$")

DEFAULT_TRUSTED_PROXY_CIDRS: tuple[str, ...] = (
    "127.0.0.1/32",
    "::1/128",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
)
MAX_IP_BUCKETS: int = 8192

IpAddressObj = ipaddress.IPv4Address | ipaddress.IPv6Address
IpNetworkObj = ipaddress.IPv4Network | ipaddress.IPv6Network


def safe_content_disposition(
    filename: str,
    disposition: str = "attachment",
    *,
    fallback_stem: str = "export",
) -> str:
    """Build an RFC 6266 / RFC 5987 Content-Disposition header immune to CRLF splitting and quote injection."""
    disp = str(disposition or "attachment").strip().lower()
    if disp not in ("attachment", "inline"):
        raise ValueError("Invalid Content-Disposition type")

    safe_fallback = re.sub(r"[^A-Za-z0-9_-]+", "-", str(fallback_stem or "export")).strip("-_") or "export"
    raw = unicodedata.normalize("NFKC", str(filename or ""))
    # Strip CR, LF, NUL, and all Unicode control/format/line-separator characters
    cleaned_chars = [
        ch
        for ch in raw
        if ord(ch) >= 0x20 and ord(ch) != 0x7F and unicodedata.category(ch) not in {"Cc", "Cf", "Cs", "Zl", "Zp"}
    ]
    cleaned = "".join(cleaned_chars).strip()

    ext_match = _EXT_RE.search(cleaned)
    ext = f".{ext_match.group(1).lower()}" if ext_match else ""
    stem_raw = cleaned[: ext_match.start()] if ext_match else cleaned
    stem_clean = _UNSAFE_FILENAME_CHARS_RE.sub("_", stem_raw)
    stem_clean = re.sub(r"\.{2,}", "_", stem_clean)
    stem_clean = re.sub(r"[\s_]+", "_", stem_clean).strip("._ -")[:100]
    if not stem_clean:
        stem_clean = safe_fallback

    unicode_filename = f"{stem_clean}{ext}"
    ascii_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem_clean).strip("_-")[:80]
    if not ascii_stem or not any(ch.isalnum() for ch in ascii_stem):
        ascii_stem = safe_fallback
    ascii_filename = f"{ascii_stem}{ext}"
    rfc5987_value = quote(unicode_filename.encode("utf-8"), safe="-._~")
    return f'{disp}; filename="{ascii_filename}"; filename*=UTF-8\'\'{rfc5987_value}'


@lru_cache(maxsize=64)
def _compile_cidr_tuple(cidrs: tuple[str, ...]) -> tuple[IpNetworkObj, ...]:
    compiled: list[IpNetworkObj] = []
    for raw in cidrs:
        cleaned = str(raw or "").strip()
        if not cleaned:
            continue
        try:
            compiled.append(ipaddress.ip_network(cleaned, strict=False))
        except ValueError:
            continue
    return tuple(compiled)


def _parse_canonical_ip(raw: str) -> IpAddressObj | None:
    candidate = str(raw or "").strip()
    if not candidate or len(candidate) > 64:
        return None
    try:
        parsed = ipaddress.ip_address(candidate)
    except ValueError:
        return None
    mapped = getattr(parsed, "ipv4_mapped", None)
    return mapped if mapped is not None else parsed


def _ip_in_networks(ip_obj: IpAddressObj, networks: tuple[IpNetworkObj, ...]) -> bool:
    for net in networks:
        if ip_obj.version == net.version and ip_obj in net:
            return True
    return False


def resolve_trusted_client_ip(request: Request, settings=None) -> str:
    """Resolve the true client IP behind trusted reverse proxies while rejecting header spoofing & malformed strings."""
    eff_settings = settings
    if eff_settings is None:
        app_obj = getattr(request, "app", None)
        state_obj = getattr(app_obj, "state", None)
        eff_settings = getattr(state_obj, "settings", None)

    raw_cidrs = getattr(eff_settings, "trusted_proxy_cidrs", None)
    cidr_tuple = tuple(raw_cidrs) if isinstance(raw_cidrs, (list, tuple)) else DEFAULT_TRUSTED_PROXY_CIDRS
    networks = _compile_cidr_tuple(cidr_tuple)

    client_info = getattr(request, "client", None)
    raw_peer = str(client_info.host if client_info and client_info.host else "").strip()
    peer_ip = _parse_canonical_ip(raw_peer)

    loopback_trusted = _ip_in_networks(ipaddress.ip_address("127.0.0.1"), networks) or _ip_in_networks(
        ipaddress.ip_address("::1"), networks
    )
    is_local_test_client = (
        raw_peer == "testclient"
        and getattr(eff_settings, "mode", "production") == "local_test"
        and loopback_trusted
    )
    is_localhost_alias = raw_peer.lower() == "localhost" and loopback_trusted
    peer_trusted = (peer_ip is not None and _ip_in_networks(peer_ip, networks)) or is_localhost_alias or is_local_test_client

    if not peer_trusted:
        if peer_ip is not None:
            return str(peer_ip)
        if raw_peer == "testclient":
            return "testclient"
        return "unknown"

    xff_raw = request.headers.get("x-forwarded-for", "")
    xff_ips: list[IpAddressObj] = []
    if xff_raw:
        for part in xff_raw.split(",")[-32:]:
            parsed_hop = _parse_canonical_ip(part)
            if parsed_hop is not None:
                xff_ips.append(parsed_hop)

    real_ip = _parse_canonical_ip(request.headers.get("x-real-ip", ""))

    # 1. Rightmost non-trusted proxy IP in X-Forwarded-For defeats client-prepended XFF spoofing across multi-hop proxies.
    for hop_ip in reversed(xff_ips):
        if not _ip_in_networks(hop_ip, networks):
            return str(hop_ip)

    # 2. Direct edge reverse-proxy X-Real-IP outside trusted proxy CIDRs (e.g., Caddy `header_up X-Real-IP {remote_host}`).
    if real_ip is not None and not _ip_in_networks(real_ip, networks):
        return str(real_ip)

    # 3. Internal LAN / campus intranet client whose own address lies inside private CIDR ranges: preserve per-client isolation.
    if xff_ips:
        return str(xff_ips[0])
    if real_ip is not None:
        return str(real_ip)

    if peer_ip is not None:
        return str(peer_ip)
    if raw_peer.lower() == "localhost":
        return "127.0.0.1"
    if raw_peer == "testclient":
        return "testclient"
    return "unknown"


def _client_ip(request: Request) -> str:
    return resolve_trusted_client_ip(request)


def install_security_middleware(app, settings) -> None:
    ip_buckets: OrderedDict[str, deque[float]] = OrderedDict()
    rate_window = 60.0
    rate_limit = 240 if getattr(settings, "mode", "production") != "local_test" else 600
    max_buckets = MAX_IP_BUCKETS

    def _apply_common_security_headers(headers, *, is_api: bool) -> None:
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "same-origin")
        if is_api:
            headers.setdefault("X-Robots-Tag", "noindex, nofollow, noarchive")

    @app.middleware("http")
    async def anti_scrape_and_security_headers(request: Request, call_next):
        ua = request.headers.get("user-agent", "")
        path = request.url.path
        is_api = path.startswith("/api/")

        if is_api and SCRAPER_UA_RE.search(ua):
            resp_403 = JSONResponse(
                {"error": {"code": "forbidden_client", "message": "拒绝自动化扫描或恶意采集请求。"}},
                status_code=403,
            )
            _apply_common_security_headers(resp_403.headers, is_api=True)
            return resp_403

        rate_remaining: int | None = None
        is_health_probe = path == "/api/health" or path.startswith("/api/health/")
        if is_api and not is_health_probe:
            ip = resolve_trusted_client_ip(request, settings)
            now = time.monotonic()

            bucket = ip_buckets.get(ip)
            if bucket is not None:
                while bucket and now - bucket[0] > rate_window:
                    bucket.popleft()
                ip_buckets.move_to_end(ip)
            else:
                if len(ip_buckets) >= max_buckets:
                    stale = [k for k, dq in ip_buckets.items() if not dq or now - dq[-1] > rate_window]
                    for k in stale:
                        ip_buckets.pop(k, None)
                    while len(ip_buckets) >= max_buckets:
                        ip_buckets.popitem(last=False)
                bucket = deque()
                ip_buckets[ip] = bucket

            if len(bucket) >= rate_limit:
                oldest = bucket[0] if bucket else now
                retry_after = max(1, min(int(rate_window), int(math.ceil(rate_window - (now - oldest)))))
                resp_429 = JSONResponse(
                    {"error": {"code": "rate_limited", "message": "请求频率过高，请稍后重试。"}},
                    status_code=429,
                    headers={
                        "Retry-After": str(retry_after),
                        "X-RateLimit-Limit": str(rate_limit),
                        "X-RateLimit-Remaining": "0",
                    },
                )
                _apply_common_security_headers(resp_429.headers, is_api=True)
                return resp_429

            bucket.append(now)
            rate_remaining = max(0, rate_limit - len(bucket))

        response = await call_next(request)
        _apply_common_security_headers(response.headers, is_api=is_api)
        if rate_remaining is not None:
            response.headers.setdefault("X-RateLimit-Limit", str(rate_limit))
            response.headers.setdefault("X-RateLimit-Remaining", str(rate_remaining))
        return response
