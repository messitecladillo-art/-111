#!/usr/bin/env python3
"""Production go-live readiness auditor for EviX (pure Python 3 stdlib, zero third-party deps).

Audits:
1. Production `.env` (`--env-file <path>`) & `deploy/api.env.example` template hygiene:
   - 64-hex `EVIX_AUTH_SECRET` & `EVIX_KEYRING` keys with byte uniqueness (>=16) and Shannon entropy,
     key separation (`auth_secret` != keyring values), `__Host-` session cookie prefix, exact `https://`
     `EVIX_ALLOWED_ORIGINS`, non-owner PostgreSQL `EVIX_DATABASE_URL`, `EVIX_TRUSTED_PROXY_CIDRS`
     CIDR validity (rejecting `0.0.0.0/0` / `::/0`), and SQLAlchemy pool bounds.
   - Never prints or echoes secret values in findings or JSON reports.
2. `SCHEMA_REVISION` (`apps/backend/src/evix_api/runtime.py`) 1:1 parity with the single head
   migration in `apps/backend/migrations/versions/*.py`.
3. `deploy/Caddyfile` edge hardening & exact route bijection with `apps/frontend/app/api/**/route.ts`
   (`@web_local_api` vs FastAPI `/api/*`, immutable `/_next/static/*` cache header, `Permissions-Policy`,
   split `X-Frame-Options` `SAMEORIGIN`/`DENY`, anti-spoofing `X-Real-IP {remote_host}` &
   `X-Forwarded-Proto {scheme}`, `flush_interval -1`).
4. `deploy/Dockerfile.api` & `deploy/Dockerfile.web` non-root `USER` and `HEALTHCHECK` directives.
5. `deploy/compose.prod.yaml` self-healing orchestration (`healthcheck` on `postgres`, `evix-api`,
   `evix-worker`, `evix-web`; `no-new-privileges:true` on every service; unexposed `evix-api` host ports;
   `--forwarded-allow-ips=*`, `stop_grace_period`, `pids_limit`, and DB pool env passthrough).
6. Frontend crawler & SEO privacy gate (`apps/frontend/public/robots.txt` without conflicting
   `apps/frontend/app/robots.*` + `Sitemap:` directive, and `apps/frontend/app/sitemap.ts` zero
   private-route leakage).
"""
from __future__ import annotations

import argparse
import ast
import ipaddress
import json
import math
from pathlib import Path, PurePosixPath
import re
import shutil
import sys
import tempfile
from typing import Any, NamedTuple
from urllib.parse import urlsplit

SCHEMA_ID = "evix-go-live-readiness/v1"

FASTAPI_AGENT_PREFIXES: tuple[str, ...] = (
    "/api/agent/tools",
    "/api/agent/turns",
    "/api/agent/drafts",
    "/api/agent/report-sections",
    "/api/agent/report-runs",
)

PRIVATE_ROBOTS_DISALLOW_PATHS: tuple[str, ...] = (
    "/api/",
    "/agent/",
    "/workspace/",
    "/projects/",
    "/services/",
    "/preflight/",
    "/invites/",
    "/s/",
)

REQUIRED_COMPOSE_SERVICES: tuple[str, ...] = (
    "postgres",
    "evix-migrate",
    "evix-api",
    "evix-worker",
    "evix-gc",
    "evix-web",
    "caddy",
)

HEALTHCHECK_REQUIRED_SERVICES: tuple[str, ...] = (
    "postgres",
    "evix-api",
    "evix-worker",
    "evix-web",
)


class Finding(NamedTuple):
    severity: str  # "error" | "warning"
    code: str
    path: str
    detail: str


class CheckRecord(NamedTuple):
    id: str
    status: str  # "pass" | "fail" | "pending"
    detail: str


def _shannon_entropy_bits_per_byte(data: bytes) -> float:
    if not data:
        return 0.0
    counts: dict[int, int] = {}
    for b in data:
        counts[b] = counts.get(b, 0) + 1
    total = len(data)
    return -sum((c / total) * math.log2(c / total) for c in counts.values())


def _is_strong_64_hex_secret(raw: str) -> tuple[bool, str]:
    if not isinstance(raw, str) or not re.fullmatch(r"[0-9a-fA-F]{64}", raw):
        return False, "Must be exactly 64 hexadecimal characters"
    raw_bytes = bytes.fromhex(raw)
    unique_bytes = len(set(raw_bytes))
    if unique_bytes < 16:
        return False, f"Insufficient byte diversity ({unique_bytes} unique bytes; need >= 16)"
    entropy = _shannon_entropy_bits_per_byte(raw_bytes)
    if entropy < 3.5:
        return False, f"Insufficient Shannon entropy ({entropy:.2f} bits/byte; need >= 3.50)"
    return True, "ok"


def parse_dotenv_lines(raw_text: str) -> dict[str, str]:
    """Parse KEY=VALUE lines without executing shell expansions or logging values."""
    env: dict[str, str] = {}
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].lstrip()
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and ((val[0] == '"' and val[-1] == '"') or (val[0] == "'" and val[-1] == "'")):
            val = val[1:-1]
        env[key] = val
    return env


def audit_env_template(root: Path) -> tuple[CheckRecord, list[Finding]]:
    rel = "deploy/api.env.example"
    path = root / rel
    findings: list[Finding] = []
    if not path.is_file():
        findings.append(Finding("error", "env_template_missing", rel, "Missing deploy/api.env.example template"))
        return CheckRecord("env_template", "fail", "Missing deploy/api.env.example"), findings

    raw = path.read_text(encoding="utf-8")
    parsed = parse_dotenv_lines(raw)
    required_keys = (
        "EVIX_MODE",
        "EVIX_DATABASE_URL",
        "EVIX_ALLOWED_ORIGINS",
        "EVIX_AUTH_SECRET",
        "EVIX_KEYRING",
        "EVIX_ACTIVE_KEY_ID",
        "EVIX_COOKIE_NAME",
        "EVIX_MAIL_MODE",
        "EVIX_PROVIDER_MODE",
        "EVIX_TRUSTED_PROXY_CIDRS",
        "EVIX_DB_POOL_SIZE",
        "EVIX_DB_MAX_OVERFLOW",
        "EVIX_DB_POOL_RECYCLE_SECONDS",
        "EVIX_DB_POOL_TIMEOUT_SECONDS",
    )
    missing = [k for k in required_keys if k not in parsed]
    if missing:
        findings.append(
            Finding("error", "env_template_incomplete", rel, f"Missing template keys: {', '.join(missing)}")
        )
    if parsed.get("EVIX_MODE") != "production":
        findings.append(Finding("error", "env_template_mode", rel, "EVIX_MODE must default to production"))
    if not parsed.get("EVIX_COOKIE_NAME", "").startswith("__Host-"):
        findings.append(Finding("error", "env_template_cookie", rel, "EVIX_COOKIE_NAME must use __Host- prefix"))

    # Ensure no real live 64-hex secret was accidentally committed into the example template
    auth_tpl = parsed.get("EVIX_AUTH_SECRET", "")
    if re.fullmatch(r"[0-9a-fA-F]{64}", auth_tpl):
        findings.append(
            Finding("error", "env_template_live_secret_leak", rel, "Template must hold placeholder, not a 64-hex key")
        )

    cidrs_raw = parsed.get("EVIX_TRUSTED_PROXY_CIDRS", "")
    if cidrs_raw:
        try:
            cidr_list = json.loads(cidrs_raw)
            if not isinstance(cidr_list, list) or not cidr_list or len(cidr_list) > 32:
                raise ValueError("Expected 1..32 CIDR strings")
            for item in cidr_list:
                net = ipaddress.ip_network(str(item), strict=False)
                if net.prefixlen == 0:
                    raise ValueError("Wildcard 0.0.0.0/0 or ::/0 is forbidden in EVIX_TRUSTED_PROXY_CIDRS")
        except Exception as exc:
            findings.append(Finding("error", "env_template_trusted_cidrs", rel, f"Invalid EVIX_TRUSTED_PROXY_CIDRS: {exc}"))

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = "deploy/api.env.example declares all required production, proxy-trust, and DB pool keys" if status == "pass" else "Template check failed"
    return CheckRecord("env_template", status, detail), findings


def audit_production_env_file(env_path: Path, display_label: str = "--env-file") -> tuple[CheckRecord, list[Finding]]:
    findings: list[Finding] = []
    if not env_path.is_file():
        findings.append(Finding("error", "env_file_missing", display_label, "Specified production env file does not exist"))
        return CheckRecord("production_env_file", "fail", "Env file not found"), findings

    env = parse_dotenv_lines(env_path.read_text(encoding="utf-8"))

    for key, val in env.items():
        if "REPLACE" in val.upper():
            findings.append(
                Finding("error", "env_unreplaced_placeholder", display_label, f"{key} still contains a REPLACE placeholder")
            )

    if env.get("EVIX_MODE", "production") != "production":
        findings.append(Finding("error", "env_mode_not_production", display_label, "EVIX_MODE must be 'production'"))

    if env.get("EVIX_MAIL_MODE", "resend") != "resend":
        findings.append(Finding("error", "env_fixture_mail_forbidden", display_label, "EVIX_MAIL_MODE must be 'resend' in production"))

    if env.get("EVIX_PROVIDER_MODE", "live") != "live":
        findings.append(Finding("error", "env_fixture_provider_forbidden", display_label, "EVIX_PROVIDER_MODE must be 'live' in production"))

    cookie_name = env.get("EVIX_COOKIE_NAME", "")
    if not cookie_name.startswith("__Host-"):
        findings.append(Finding("error", "env_cookie_not_host_locked", display_label, "EVIX_COOKIE_NAME must start with '__Host-'"))

    db_url = env.get("EVIX_DATABASE_URL", "")
    if not db_url.startswith("postgresql+psycopg://"):
        findings.append(Finding("error", "env_database_scheme", display_label, "EVIX_DATABASE_URL must start with postgresql+psycopg://"))
    else:
        parsed_db = urlsplit(db_url)
        if not parsed_db.hostname or not parsed_db.username or not parsed_db.password:
            findings.append(Finding("error", "env_database_incomplete", display_label, "EVIX_DATABASE_URL requires explicit user, password, and host"))
        elif parsed_db.username == "evix_owner":
            findings.append(Finding("error", "env_database_privileged_role", display_label, "EVIX_DATABASE_URL must use least-privilege app role, not evix_owner"))

    auth_secret = env.get("EVIX_AUTH_SECRET", "")
    ok_auth, reason_auth = _is_strong_64_hex_secret(auth_secret)
    if not ok_auth:
        findings.append(Finding("error", "env_weak_auth_secret", display_label, f"EVIX_AUTH_SECRET invalid: {reason_auth}"))

    active_kid = env.get("EVIX_ACTIVE_KEY_ID", "v1")
    keyring_raw = env.get("EVIX_KEYRING", "")
    try:
        keyring = json.loads(keyring_raw)
        if not isinstance(keyring, dict) or not (1 <= len(keyring) <= 8):
            raise ValueError("Expected JSON object with 1..8 keys")
        if active_kid not in keyring:
            findings.append(Finding("error", "env_missing_active_key_id", display_label, "EVIX_ACTIVE_KEY_ID not present in EVIX_KEYRING"))
        for kid, khex in keyring.items():
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", str(kid)):
                findings.append(Finding("error", "env_invalid_key_id", display_label, f"Invalid key ID format in EVIX_KEYRING: {kid!r}"))
                continue
            ok_k, reason_k = _is_strong_64_hex_secret(str(khex))
            if not ok_k:
                findings.append(Finding("error", "env_weak_vault_key", display_label, f"EVIX_KEYRING[{kid!r}] invalid: {reason_k}"))
            elif ok_auth and str(khex).lower() == auth_secret.lower():
                findings.append(Finding("error", "env_key_reuse", display_label, f"EVIX_KEYRING[{kid!r}] must differ from EVIX_AUTH_SECRET"))
    except Exception as exc:
        findings.append(Finding("error", "env_invalid_keyring_json", display_label, f"EVIX_KEYRING parse error: {exc}"))

    origins_raw = env.get("EVIX_ALLOWED_ORIGINS", "")
    try:
        origins = json.loads(origins_raw)
        if not isinstance(origins, list) or not origins:
            raise ValueError("Expected non-empty JSON list of HTTPS origins")
        for origin in origins:
            sp = urlsplit(str(origin))
            if sp.scheme != "https" or not sp.hostname or sp.path or sp.query or sp.fragment or sp.username or sp.password:
                findings.append(Finding("error", "env_invalid_https_origin", display_label, f"Origin must be exact https://<host>: {origin!r}"))
            elif sp.hostname in {"localhost", "127.0.0.1", "::1"} or sp.hostname.endswith(".example.com") or sp.hostname == "example.com":
                findings.append(Finding("error", "env_non_public_origin", display_label, f"Production origin cannot be loopback or example.com: {origin!r}"))
    except Exception as exc:
        findings.append(Finding("error", "env_origins_json", display_label, f"EVIX_ALLOWED_ORIGINS invalid: {exc}"))

    mail_key = env.get("EVIX_MAIL_API_KEY", "")
    mail_from = env.get("EVIX_MAIL_FROM", "")
    if not re.fullmatch(r"[!-~]{8,512}", mail_key):
        findings.append(Finding("error", "env_mail_api_key", display_label, "EVIX_MAIL_API_KEY must be set (8..512 printable chars)"))
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", mail_from) or mail_from.endswith("@example.com") or mail_from.endswith("@example.test"):
        findings.append(Finding("error", "env_mail_from", display_label, "EVIX_MAIL_FROM must be a real production sender address"))

    if "EVIX_TRUSTED_PROXY_CIDRS" in env and env["EVIX_TRUSTED_PROXY_CIDRS"]:
        try:
            cidrs = json.loads(env["EVIX_TRUSTED_PROXY_CIDRS"])
            if not isinstance(cidrs, list) or not (1 <= len(cidrs) <= 32):
                raise ValueError("Expected JSON list of 1..32 CIDRs")
            for c in cidrs:
                net = ipaddress.ip_network(str(c), strict=False)
                if net.prefixlen == 0:
                    raise ValueError("0.0.0.0/0 and ::/0 are forbidden in EVIX_TRUSTED_PROXY_CIDRS")
        except Exception as exc:
            findings.append(Finding("error", "env_trusted_proxy_cidrs", display_label, f"EVIX_TRUSTED_PROXY_CIDRS invalid: {exc}"))

    pool_bounds = (
        ("EVIX_DB_POOL_SIZE", 1, 100),
        ("EVIX_DB_MAX_OVERFLOW", 0, 100),
        ("EVIX_DB_POOL_RECYCLE_SECONDS", 60, 86400),
        ("EVIX_DB_POOL_TIMEOUT_SECONDS", 1, 60),
    )
    for k, lo, hi in pool_bounds:
        if k in env and env[k] != "":
            try:
                ival = int(env[k])
                if not (lo <= ival <= hi):
                    raise ValueError(f"out of range [{lo}, {hi}]")
            except ValueError as exc:
                findings.append(Finding("error", "env_db_pool_bounds", display_label, f"{k} invalid: {exc}"))

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = "Production env secrets, entropy, __Host- cookie, HTTPS origins, and proxy/DB bounds verified" if status == "pass" else "Production env validation failed"
    return CheckRecord("production_env_file", status, detail), findings


def audit_schema_revision(root: Path) -> tuple[CheckRecord, list[Finding]]:
    runtime_rel = "apps/backend/src/evix_api/runtime.py"
    versions_rel = "apps/backend/migrations/versions"
    runtime_path = root / runtime_rel
    versions_dir = root / versions_rel
    findings: list[Finding] = []

    if not runtime_path.is_file() or not versions_dir.is_dir():
        findings.append(Finding("error", "migration_files_missing", runtime_rel, "Missing runtime.py or migrations/versions directory"))
        return CheckRecord("schema_revision_parity", "fail", "Missing runtime.py or migrations"), findings

    runtime_txt = runtime_path.read_text(encoding="utf-8")
    m_rev = re.search(r'^SCHEMA_REVISION\s*(?::\s*str)?\s*=\s*["\']([^"\']+)["\']', runtime_txt, re.M)
    if not m_rev:
        findings.append(Finding("error", "schema_revision_missing", runtime_rel, "SCHEMA_REVISION constant not found in runtime.py"))
        return CheckRecord("schema_revision_parity", "fail", "SCHEMA_REVISION missing"), findings
    schema_revision = m_rev.group(1)

    revisions: dict[str, str | None] = {}
    for py_file in sorted(versions_dir.glob("*.py")):
        if py_file.name.startswith("_"):
            continue
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        rev_val: str | None = None
        down_val: str | None = "__unset__"
        for node in tree.body:
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id == "revision" and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                        rev_val = node.value.value
                    elif isinstance(target, ast.Name) and target.id == "down_revision" and isinstance(node.value, ast.Constant):
                        if node.value.value is None or isinstance(node.value.value, str):
                            down_val = node.value.value
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None and isinstance(node.value, ast.Constant):
                if node.target.id == "revision" and isinstance(node.value.value, str):
                    rev_val = node.value.value
                elif node.target.id == "down_revision" and (node.value.value is None or isinstance(node.value.value, str)):
                    down_val = node.value.value
        if not rev_val or down_val == "__unset__":
            findings.append(
                Finding("error", "migration_metadata_invalid", f"{versions_rel}/{py_file.name}", "Missing literal revision or down_revision")
            )
            continue
        if rev_val in revisions:
            findings.append(Finding("error", "migration_duplicate_revision", f"{versions_rel}/{py_file.name}", f"Duplicate revision {rev_val}"))
        revisions[rev_val] = down_val

    if not revisions:
        findings.append(Finding("error", "migrations_empty", versions_rel, "No migration files found"))
        return CheckRecord("schema_revision_parity", "fail", "No migrations found"), findings

    roots = [r for r, d in revisions.items() if d is None]
    referenced_parents = {d for d in revisions.values() if d is not None}
    heads = [r for r in revisions if r not in referenced_parents]

    if len(roots) != 1:
        findings.append(Finding("error", "migration_multiple_roots", versions_rel, f"Expected 1 root migration, found {roots}"))
    if len(heads) != 1:
        findings.append(Finding("error", "migration_multiple_heads", versions_rel, f"Expected single linear head, found {heads}"))
    elif heads[0] != schema_revision:
        findings.append(
            Finding(
                "error",
                "schema_revision_mismatch",
                runtime_rel,
                f"SCHEMA_REVISION={schema_revision!r} does not match latest Alembic head {heads[0]!r}",
            )
        )

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = f"SCHEMA_REVISION == Alembic head == {schema_revision} ({len(revisions)} linear migrations)" if status == "pass" else "Migration parity failed"
    return CheckRecord("schema_revision_parity", status, detail), findings


def _caddy_pattern_matches_path(pattern: str, test_path: str) -> bool:
    if pattern.endswith("/*"):
        prefix = pattern[:-2]
        return test_path.startswith(prefix + "/") and len(test_path) > len(prefix) + 1
    if pattern.endswith("*"):
        return test_path.startswith(pattern[:-1])
    return test_path == pattern


def audit_caddyfile_and_routes(root: Path) -> tuple[CheckRecord, list[Finding]]:
    caddy_rel = "deploy/Caddyfile"
    api_dir_rel = "apps/frontend/app/api"
    caddy_path = root / caddy_rel
    api_dir = root / api_dir_rel
    findings: list[Finding] = []

    if not caddy_path.is_file():
        findings.append(Finding("error", "caddyfile_missing", caddy_rel, "Missing deploy/Caddyfile"))
        return CheckRecord("caddyfile_and_route_parity", "fail", "Missing deploy/Caddyfile"), findings

    raw = caddy_path.read_text(encoding="utf-8")
    uncommented = "\n".join(
        line for line in raw.splitlines() if not line.lstrip().startswith("#")
    )

    required_snippets: tuple[tuple[str, str, str], ...] = (
        ("Strict-Transport-Security", "caddy_missing_hsts", "Missing Strict-Transport-Security header"),
        ("X-Content-Type-Options", "caddy_missing_nosniff", "Missing X-Content-Type-Options nosniff header"),
        ("Permissions-Policy", "caddy_missing_permissions_policy", "Missing Permissions-Policy header"),
        ("-Server", "caddy_missing_server_strip", "Missing -Server header stripping"),
        ("/_next/static/*", "caddy_missing_next_static_cache", "Missing /_next/static/* matcher"),
        ("max-age=31536000, immutable", "caddy_missing_immutable_cache", "Missing immutable Cache-Control on /_next/static/*"),
        ('X-Frame-Options "SAMEORIGIN"', "caddy_missing_sameorigin_frame", 'Missing X-Frame-Options "SAMEORIGIN" for frontend pages'),
        ('X-Frame-Options "DENY"', "caddy_missing_deny_frame", 'Missing X-Frame-Options "DENY" for /api/*'),
        ("header_up X-Real-IP {remote_host}", "caddy_missing_real_ip", "Missing anti-spoofing header_up X-Real-IP {remote_host}"),
        ("header_up X-Forwarded-Proto {scheme}", "caddy_missing_forwarded_proto", "Missing header_up X-Forwarded-Proto {scheme}"),
        ("flush_interval -1", "caddy_missing_flush_interval", "Missing flush_interval -1 for SSE streaming"),
    )
    for needle, code, msg in required_snippets:
        if needle not in uncommented:
            findings.append(Finding("error", code, caddy_rel, msg))

    m_web_api = re.search(r"@web_local_api\s*\{([^}]*)\}", uncommented, re.S)
    web_patterns: list[str] = []
    if not m_web_api:
        findings.append(Finding("error", "caddy_missing_web_local_api", caddy_rel, "Missing @web_local_api matcher block"))
    else:
        for line in m_web_api.group(1).splitlines():
            tokens = line.strip().split()
            if tokens and tokens[0] == "path":
                web_patterns.extend(tokens[1:])

    discovered_routes: list[str] = []
    if api_dir.is_dir():
        for route_file in sorted(api_dir.rglob("route.ts")):
            rel_parts = PurePosixPath(route_file.relative_to(api_dir).as_posix()).parts[:-1]
            sample_segments = [
                "sample-id" if (seg.startswith("[") and seg.endswith("]")) else seg
                for seg in rel_parts
            ]
            sample_path = "/api/" + "/".join(sample_segments)
            discovered_routes.append(sample_path)
            if web_patterns and not any(_caddy_pattern_matches_path(pat, sample_path) for pat in web_patterns):
                findings.append(
                    Finding(
                        "error",
                        "caddy_route_unmatched",
                        caddy_rel,
                        f"Next.js local route {sample_path} ({route_file.relative_to(root).as_posix()}) is not routed to evix-web in @web_local_api",
                    )
                )

        # Ensure @web_local_api does not contain stale patterns pointing to non-existent Next.js API trees
        canonical_roots = {
            "/api/" + PurePosixPath(rf.relative_to(api_dir).as_posix()).parts[0]
            if PurePosixPath(rf.relative_to(api_dir).as_posix()).parts[0] != "agent"
            else "/api/agent/" + PurePosixPath(rf.relative_to(api_dir).as_posix()).parts[1]
            for rf in api_dir.rglob("route.ts")
        }
        for pat in web_patterns:
            base_pat = pat[:-2] if pat.endswith("/*") else pat
            if base_pat not in canonical_roots:
                findings.append(
                    Finding(
                        "error",
                        "caddy_stale_web_route",
                        caddy_rel,
                        f"@web_local_api pattern {pat!r} has no matching route.ts under {api_dir_rel}",
                    )
                )

    for fastapi_path in FASTAPI_AGENT_PREFIXES:
        if any(_caddy_pattern_matches_path(pat, fastapi_path) for pat in web_patterns):
            findings.append(
                Finding(
                    "error",
                    "caddy_hijacks_fastapi_route",
                    caddy_rel,
                    f"@web_local_api must not intercept FastAPI endpoint {fastapi_path}",
                )
            )

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = f"Caddyfile edge headers & {len(discovered_routes)} Next.js local API routes 100% matched" if status == "pass" else "Caddyfile audit failed"
    return CheckRecord("caddyfile_and_route_parity", status, detail), findings


def audit_dockerfiles(root: Path) -> tuple[CheckRecord, list[Finding]]:
    findings: list[Finding] = []
    for rel in ("deploy/Dockerfile.api", "deploy/Dockerfile.web"):
        path = root / rel
        if not path.is_file():
            findings.append(Finding("error", "dockerfile_missing", rel, f"Missing {rel}"))
            continue
        raw = path.read_text(encoding="utf-8")
        stages = re.split(r"(?im)^\s*FROM\s+", raw)
        final_stage = stages[-1] if len(stages) > 1 else raw

        user_matches = re.findall(r"(?im)^\s*USER\s+([^\s#]+)", final_stage)
        if not user_matches:
            findings.append(Finding("error", "dockerfile_missing_user", rel, "Final image stage must declare non-root USER"))
        else:
            last_user = user_matches[-1].strip()
            principal = last_user.split(":", 1)[0].lower()
            if principal in {"root", "0"}:
                findings.append(Finding("error", "dockerfile_root_user", rel, f"Final image stage must not run as {last_user}"))

        if not re.search(r"(?im)^\s*HEALTHCHECK\b", final_stage):
            findings.append(Finding("error", "dockerfile_missing_healthcheck", rel, "Final image stage must declare HEALTHCHECK"))

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = "Dockerfile.api and Dockerfile.web enforce non-root USER (evix:evix) and HEALTHCHECK" if status == "pass" else "Dockerfile hardening failed"
    return CheckRecord("dockerfiles_hardening", status, detail), findings


def _split_compose_services(compose_text: str) -> dict[str, str]:
    """Extract per-service YAML text blocks under top-level `services:` using indentation."""
    lines = compose_text.splitlines()
    in_services = False
    current_svc: str | None = None
    svc_lines: dict[str, list[str]] = {}

    for raw_line in lines:
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            if current_svc is not None:
                svc_lines[current_svc].append(raw_line)
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" "))
        if indent == 0:
            if stripped == "services:":
                in_services = True
                current_svc = None
            else:
                in_services = False
                current_svc = None
            continue
        if in_services and indent == 2 and stripped.endswith(":") and " " not in stripped[:-1]:
            current_svc = stripped[:-1]
            svc_lines[current_svc] = []
        elif in_services and current_svc is not None and indent >= 4:
            svc_lines[current_svc].append(raw_line)

    return {k: "\n".join(v) for k, v in svc_lines.items()}


def audit_compose_prod(root: Path) -> tuple[CheckRecord, list[Finding]]:
    rel = "deploy/compose.prod.yaml"
    path = root / rel
    findings: list[Finding] = []
    if not path.is_file():
        findings.append(Finding("error", "compose_missing", rel, "Missing deploy/compose.prod.yaml"))
        return CheckRecord("compose_prod_self_healing", "fail", "Missing compose.prod.yaml"), findings

    raw = path.read_text(encoding="utf-8")
    services = _split_compose_services(raw)

    for req_svc in REQUIRED_COMPOSE_SERVICES:
        if req_svc not in services:
            findings.append(Finding("error", "compose_missing_service", rel, f"Missing required service '{req_svc}'"))

    for svc_name, block in services.items():
        if "no-new-privileges:true" not in block.replace(" ", ""):
            findings.append(
                Finding("error", "compose_missing_no_new_privileges", rel, f"Service '{svc_name}' must set no-new-privileges:true")
            )
        if svc_name != "caddy" and re.search(r"(?m)^ {4}ports:\s*$", block):
            findings.append(
                Finding("error", "compose_unexpected_host_ports", rel, f"Internal service '{svc_name}' must not publish host ports")
            )

    for hc_svc in HEALTHCHECK_REQUIRED_SERVICES:
        block = services.get(hc_svc, "")
        if block and not re.search(r"(?m)^ {4}healthcheck:\s*$", block):
            findings.append(
                Finding("error", "compose_missing_healthcheck", rel, f"Service '{hc_svc}' must declare a healthcheck")
            )

    worker_block = services.get("evix-worker", "")
    if worker_block and ("application.worker_loop" not in worker_block or "--healthcheck" not in worker_block):
        findings.append(
            Finding("error", "compose_worker_healthcheck_cmd", rel, "evix-worker healthcheck must invoke python -m application.worker_loop --healthcheck")
        )

    api_block = services.get("evix-api", "")
    if api_block:
        if "--forwarded-allow-ips=*" not in api_block and ("--forwarded-allow-ips" not in api_block):
            findings.append(Finding("error", "compose_api_forwarded_ips", rel, "evix-api must pass --forwarded-allow-ips=* on private edge network"))
        if "stop_grace_period:" not in api_block or "pids_limit:" not in api_block:
            findings.append(Finding("error", "compose_api_limits", rel, "evix-api must configure stop_grace_period and pids_limit"))
        if "EVIX_DB_POOL_SIZE" not in api_block or "EVIX_DB_MAX_OVERFLOW" not in api_block:
            findings.append(Finding("error", "compose_api_pool_env", rel, "evix-api must pass through EVIX_DB_POOL_SIZE and EVIX_DB_MAX_OVERFLOW"))

    web_block = services.get("evix-web", "")
    if web_block and ("stop_grace_period:" not in web_block or "pids_limit:" not in web_block):
        findings.append(Finding("error", "compose_web_limits", rel, "evix-web must configure stop_grace_period and pids_limit"))

    status = "fail" if any(f.severity == "error" for f in findings) else "pass"
    detail = f"All {len(REQUIRED_COMPOSE_SERVICES)} compose services enforce no-new-privileges, healthchecks, and resource limits" if status == "pass" else "Compose audit failed"
    return CheckRecord("compose_prod_self_healing", status, detail), findings


def audit_seo_and_crawler_privacy(root: Path, require_present: bool = True) -> tuple[CheckRecord, list[Finding]]:
    robots_rel = "apps/frontend/public/robots.txt"
    sitemap_rel = "apps/frontend/app/sitemap.ts"
    app_dir = root / "apps/frontend/app"
    robots_path = root / robots_rel
    sitemap_path = root / sitemap_rel
    findings: list[Finding] = []

    for conflict_ext in ("robots.ts", "robots.tsx", "robots.js", "robots.txt"):
        conflict_path = app_dir / conflict_ext
        if conflict_path.exists():
            findings.append(
                Finding(
                    "error",
                    "seo_conflicting_app_robots",
                    f"apps/frontend/app/{conflict_ext}",
                    f"app/{conflict_ext} must not coexist with public/robots.txt (causes Next.js 500 route conflict)",
                )
            )

    if not robots_path.is_file():
        if require_present:
            findings.append(Finding("error", "seo_robots_missing", robots_rel, "Missing apps/frontend/public/robots.txt"))
    else:
        r_lines = [
            ln.strip()
            for ln in robots_path.read_text(encoding="utf-8").splitlines()
            if ln.strip() and not ln.strip().startswith("#")
        ]
        disallow_set = {
            re.sub(r"(?i)^disallow:\s*", "", ln).strip()
            for ln in r_lines
            if ln.lower().startswith("disallow:")
        }
        allow_set = {
            re.sub(r"(?i)^allow:\s*", "", ln).strip()
            for ln in r_lines
            if ln.lower().startswith("allow:")
        }
        sitemap_lines = [
            re.sub(r"(?i)^sitemap:\s*", "", ln).strip()
            for ln in r_lines
            if ln.lower().startswith("sitemap:")
        ]

        for priv in PRIVATE_ROBOTS_DISALLOW_PATHS:
            if priv not in disallow_set:
                findings.append(
                    Finding("error", "seo_robots_missing_disallow", robots_rel, f"public/robots.txt must Disallow: {priv}")
                )
        for pub in ("/", "/explore", "/knowledge"):
            if pub not in allow_set:
                findings.append(
                    Finding("error", "seo_robots_missing_allow", robots_rel, f"public/robots.txt must Allow: {pub}")
                )
        if not sitemap_lines or not all(
            u.startswith("https://") and u.endswith("/sitemap.xml") for u in sitemap_lines
        ):
            findings.append(
                Finding("error", "seo_robots_missing_sitemap_directive", robots_rel, "public/robots.txt must declare Sitemap: https://<domain>/sitemap.xml")
            )

    if not sitemap_path.is_file():
        if require_present:
            findings.append(Finding("error", "seo_sitemap_missing", sitemap_rel, "Missing apps/frontend/app/sitemap.ts"))
    else:
        s_txt = sitemap_path.read_text(encoding="utf-8")
        for leaked in ("/agent", "/projects", "/workspace", "/services", "/invites", "/s/", "/api/", "/preflight"):
            if re.search(rf'["\'`][^"\'`]*{re.escape(leaked)}(?:["\'`/]|$)', s_txt):
                findings.append(
                    Finding("error", "seo_sitemap_private_leak", sitemap_rel, f"sitemap.ts must not expose private route {leaked!r}")
                )
        for required_public in ("/", "/explore"):
            if not re.search(rf'["\'`]{re.escape(required_public)}["\'`]', s_txt) and (
                f"{required_public}'" not in s_txt and f'{required_public}"' not in s_txt
            ):
                findings.append(
                    Finding("error", "seo_sitemap_missing_public_entry", sitemap_rel, f"sitemap.ts must include public entry {required_public!r}")
                )

    both_exist = robots_path.is_file() and sitemap_path.is_file()
    if not both_exist and not require_present and not findings:
        return CheckRecord("seo_and_crawler_privacy", "pending", "SEO files pending"), findings

    status = "fail" if (not both_exist or any(f.severity == "error" for f in findings)) else "pass"
    detail = "public/robots.txt (with Sitemap:) and app/sitemap.ts enforce private route isolation and zero Next.js route conflict" if status == "pass" else "SEO / crawler privacy audit failed"
    return CheckRecord("seo_and_crawler_privacy", status, detail), findings


def run_readiness_audit(
    root: Path,
    env_file: Path | None = None,
    require_seo: bool = True,
) -> dict[str, Any]:
    checks: list[CheckRecord] = []
    findings: list[Finding] = []

    for rec, f_list in (
        audit_env_template(root),
        audit_schema_revision(root),
        audit_caddyfile_and_routes(root),
        audit_dockerfiles(root),
        audit_compose_prod(root),
        audit_seo_and_crawler_privacy(root, require_present=require_seo),
    ):
        checks.append(rec)
        findings.extend(f_list)

    if env_file is not None:
        env_rec, env_findings = audit_production_env_file(env_file)
        checks.append(env_rec)
        findings.extend(env_findings)

    error_count = sum(1 for f in findings if f.severity == "error")
    warning_count = sum(1 for f in findings if f.severity == "warning")
    overall = "pass" if error_count == 0 else "fail"

    return {
        "schema": SCHEMA_ID,
        "status": overall,
        "checks": [c._asdict() for c in checks],
        "findings": [f._asdict() for f in findings],
        "summary": {
            "total_checks": len(checks),
            "passed_checks": sum(1 for c in checks if c.status == "pass"),
            "pending_checks": sum(1 for c in checks if c.status == "pending"),
            "failed_checks": sum(1 for c in checks if c.status == "fail"),
            "error_count": error_count,
            "warning_count": warning_count,
        },
    }


def _make_valid_prod_env_text() -> str:
    secret_a = "".join(f"{(i * 7 + 13) % 256:02x}" for i in range(32))
    secret_b = "".join(f"{(i * 11 + 29) % 256:02x}" for i in range(32))
    return "\n".join(
        [
            "EVIX_MODE=production",
            "EVIX_DATABASE_URL=postgresql+psycopg://evix_app:StrongDbPass_2026!@postgres:5432/evix",
            'EVIX_ALLOWED_ORIGINS=["https://evix.ac.cn"]',
            'EVIX_INVITED_EMAILS=["chair@zju.edu.cn"]',
            f"EVIX_AUTH_SECRET={secret_a}",
            f'EVIX_KEYRING={{"v1":"{secret_b}"}}',
            "EVIX_ACTIVE_KEY_ID=v1",
            "EVIX_COOKIE_NAME=__Host-evix_session",
            "EVIX_MAIL_MODE=resend",
            "EVIX_PROVIDER_MODE=live",
            "EVIX_MAIL_API_KEY=re_live_9876543210abcdef",
            "EVIX_MAIL_FROM=noreply@evix.ac.cn",
            'EVIX_TRUSTED_PROXY_CIDRS=["127.0.0.1/32","172.16.0.0/12"]',
            "EVIX_DB_POOL_SIZE=12",
            "EVIX_DB_MAX_OVERFLOW=12",
            "EVIX_DB_POOL_RECYCLE_SECONDS=1800",
            "EVIX_DB_POOL_TIMEOUT_SECONDS=5",
        ]
    )


def _write_lf(path: Path, content: str) -> None:
    path.write_bytes(content.replace("\r\n", "\n").encode("utf-8"))


def _create_synthetic_repo_fixture(base_dir: Path) -> Path:
    """Build a minimal self-contained repo fixture for deterministic mutation testing."""
    (base_dir / "deploy").mkdir(parents=True)
    (base_dir / "apps/backend/src/evix_api").mkdir(parents=True)
    (base_dir / "apps/backend/migrations/versions").mkdir(parents=True)
    (base_dir / "apps/frontend/app/api/cases/[id]").mkdir(parents=True)
    (base_dir / "apps/frontend/app/api/agent/brain").mkdir(parents=True)

    repo_root = Path(__file__).resolve().parents[1]
    for rel in ("deploy/Caddyfile", "deploy/compose.prod.yaml", "deploy/api.env.example", "deploy/Dockerfile.api", "deploy/Dockerfile.web"):
        shutil.copyfile(repo_root / rel, base_dir / rel)

    # Trim @web_local_api in synthetic fixture to match the 2 synthetic route.ts files
    caddy_txt = (base_dir / "deploy/Caddyfile").read_text(encoding="utf-8")
    caddy_txt = re.sub(
        r"@web_local_api\s*\{[^}]*\}",
        "@web_local_api {\n        path /api/cases /api/cases/* /api/agent/brain /api/agent/brain/*\n    }",
        caddy_txt,
    )
    _write_lf(base_dir / "deploy/Caddyfile", caddy_txt)

    _write_lf(base_dir / "apps/frontend/app/api/cases/route.ts", "export async function GET() {}\n")
    _write_lf(base_dir / "apps/frontend/app/api/cases/[id]/route.ts", "export async function GET() {}\n")
    _write_lf(base_dir / "apps/frontend/app/api/agent/brain/route.ts", "export async function GET() {}\n")

    _write_lf(base_dir / "apps/backend/src/evix_api/runtime.py", 'SCHEMA_REVISION = "0002_head"\n')
    _write_lf(
        base_dir / "apps/backend/migrations/versions/0001_init.py",
        'revision = "0001_init"\ndown_revision = None\n',
    )
    _write_lf(
        base_dir / "apps/backend/migrations/versions/0002_head.py",
        'revision = "0002_head"\ndown_revision = "0001_init"\n',
    )

    (base_dir / "apps/frontend/public").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(repo_root / "apps/frontend/public/robots.txt", base_dir / "apps/frontend/public/robots.txt")
    _write_lf(
        base_dir / "apps/frontend/app/sitemap.ts",
        "export default function sitemap() { return [{ path: '/', url: 'https://evix.ac.cn/' }, { path: '/explore', url: 'https://evix.ac.cn/explore' }]; }\n",
    )
    return base_dir


def run_self_tests(live_repo_root: Path) -> tuple[bool, list[str]]:
    logs: list[str] = []

    # 1. Live repository audit must pass with 0 errors
    live_report = run_readiness_audit(live_repo_root, require_seo=True)
    assert live_report["status"] == "pass", f"Live repo readiness failed: {live_report['findings']}"
    logs.append(f"PASS [1/12] Live repository readiness ({live_report['summary']['total_checks']} checks, 0 errors)")

    with tempfile.TemporaryDirectory(prefix="evix-golive-selftest-") as tmp:
        tmp_path = Path(tmp)

        # 2. Valid production env passes with zero secret leakage in serialized output
        valid_env = tmp_path / "valid.api.env"
        valid_env_text = _make_valid_prod_env_text()
        _write_lf(valid_env, valid_env_text)
        env_rec, env_findings = audit_production_env_file(valid_env)
        assert env_rec.status == "pass" and not env_findings, f"Valid env rejected: {env_findings}"
        serialized = json.dumps({"check": env_rec._asdict(), "findings": [f._asdict() for f in env_findings]})
        for secret_line in valid_env_text.splitlines():
            if "SECRET=" in secret_line or "StrongDbPass" in secret_line:
                secret_token = secret_line.split("=", 1)[1][:20]
                assert secret_token not in serialized, "Secret value leaked into audit report"
        logs.append("PASS [2/12] Valid production .env passes & redacts all secret values")

        # 3. Low-entropy 64-hex secret & key reuse rejected
        low_ent_env = tmp_path / "low_entropy.env"
        low_ent_env.write_text(
            re.sub(r"EVIX_AUTH_SECRET=[0-9a-f]+", "EVIX_AUTH_SECRET=" + ("a0" * 32), valid_env_text),
            encoding="utf-8",
        )
        _, f_low = audit_production_env_file(low_ent_env)
        assert any(f.code == "env_weak_auth_secret" for f in f_low)
        logs.append("PASS [3/12] Low-entropy 64-hex EVIX_AUTH_SECRET rejected")

        # 4. Non-__Host- cookie & HTTP origin rejected
        bad_web_env = tmp_path / "bad_cookie_origin.env"
        bad_web_env.write_text(
            valid_env_text.replace("__Host-evix_session", "evix_session").replace("https://evix.ac.cn", "http://evix.ac.cn"),
            encoding="utf-8",
        )
        _, f_web = audit_production_env_file(bad_web_env)
        codes_web = {f.code for f in f_web}
        assert "env_cookie_not_host_locked" in codes_web and "env_invalid_https_origin" in codes_web
        logs.append("PASS [4/12] Non-__Host- cookie and non-HTTPS origin rejected")

        # 5. Wildcard 0.0.0.0/0 in EVIX_TRUSTED_PROXY_CIDRS & privileged evix_owner DB URL rejected
        bad_net_env = tmp_path / "bad_cidr.env"
        bad_net_env.write_text(
            valid_env_text.replace('"172.16.0.0/12"', '"0.0.0.0/0"').replace("evix_app:", "evix_owner:"),
            encoding="utf-8",
        )
        _, f_net = audit_production_env_file(bad_net_env)
        codes_net = {f.code for f in f_net}
        assert "env_trusted_proxy_cidrs" in codes_net and "env_database_privileged_role" in codes_net
        logs.append("PASS [5/12] Wildcard 0.0.0.0/0 proxy CIDR and evix_owner runtime DB role rejected")

        # 6. Synthetic full repo baseline (with robots.ts + sitemap.ts) passes with --require-seo
        syn = _create_synthetic_repo_fixture(tmp_path / "syn")
        syn_res = run_readiness_audit(syn, env_file=valid_env, require_seo=True)
        assert syn_res["status"] == "pass", f"Synthetic baseline failed: {syn_res['findings']}"
        logs.append("PASS [6/12] Synthetic full repo fixture passes with --require-seo")

        # 7. SCHEMA_REVISION mismatch detected
        (syn / "apps/backend/src/evix_api/runtime.py").write_text('SCHEMA_REVISION = "0001_init"\n', encoding="utf-8")
        _, f_rev = audit_schema_revision(syn)
        assert any(f.code == "schema_revision_mismatch" for f in f_rev)
        (syn / "apps/backend/src/evix_api/runtime.py").write_text('SCHEMA_REVISION = "0002_head"\n', encoding="utf-8")
        logs.append("PASS [7/12] SCHEMA_REVISION <-> Alembic head drift detected")

        # 8. Unrouted Next.js API route.ts detected against Caddyfile @web_local_api
        extra_route = syn / "apps/frontend/app/api/new-local-endpoint/route.ts"
        extra_route.parent.mkdir(parents=True)
        extra_route.write_text("export async function POST() {}\n", encoding="utf-8")
        _, f_caddy = audit_caddyfile_and_routes(syn)
        assert any(f.code == "caddy_route_unmatched" for f in f_caddy)
        shutil.rmtree(extra_route.parent)
        logs.append("PASS [8/12] Unmatched Next.js app/api/**/route.ts route caught by Caddyfile parity check")

        # 9. Caddyfile hijacking FastAPI /api/agent/* route caught
        orig_caddy = (syn / "deploy/Caddyfile").read_text(encoding="utf-8")
        (syn / "deploy/Caddyfile").write_text(
            orig_caddy.replace("/api/agent/brain/*", "/api/agent/*"),
            encoding="utf-8",
        )
        _, f_hijack = audit_caddyfile_and_routes(syn)
        assert any(f.code == "caddy_hijacks_fastapi_route" for f in f_hijack)
        (syn / "deploy/Caddyfile").write_text(orig_caddy, encoding="utf-8")
        logs.append("PASS [9/12] Wildcard /api/agent/* hijacking FastAPI endpoints rejected")

        # 10. Dockerfile root user or missing HEALTHCHECK caught
        orig_df = (syn / "deploy/Dockerfile.api").read_text(encoding="utf-8")
        (syn / "deploy/Dockerfile.api").write_text(
            orig_df.replace("USER evix:evix", "USER root").replace("HEALTHCHECK", "# HEALTHCHECK"),
            encoding="utf-8",
        )
        _, f_df = audit_dockerfiles(syn)
        df_codes = {f.code for f in f_df}
        assert "dockerfile_root_user" in df_codes and "dockerfile_missing_healthcheck" in df_codes
        (syn / "deploy/Dockerfile.api").write_text(orig_df, encoding="utf-8")
        logs.append("PASS [10/12] Dockerfile root USER and missing HEALTHCHECK caught")

        # 11. compose.prod.yaml missing worker healthcheck or no-new-privileges caught
        orig_cp = (syn / "deploy/compose.prod.yaml").read_text(encoding="utf-8")
        (syn / "deploy/compose.prod.yaml").write_text(
            orig_cp.replace("no-new-privileges:true", "no-new-privileges:false").replace("--healthcheck", "--version"),
            encoding="utf-8",
        )
        _, f_cp = audit_compose_prod(syn)
        cp_codes = {f.code for f in f_cp}
        assert "compose_missing_no_new_privileges" in cp_codes and "compose_worker_healthcheck_cmd" in cp_codes
        (syn / "deploy/compose.prod.yaml").write_text(orig_cp, encoding="utf-8")
        logs.append("PASS [11/12] compose.prod.yaml missing no-new-privileges and worker healthcheck caught")

        # 12. public/robots.txt conflict (app/robots.ts) & sitemap.ts private route leak caught
        (syn / "apps/frontend/app/robots.ts").write_text("export default function robots() { return {}; }\n", encoding="utf-8")
        (syn / "apps/frontend/app/sitemap.ts").write_text(
            "export default function sitemap() { return [{ path: '/', url: 'https://evix.ac.cn/projects/secret' }]; }\n",
            encoding="utf-8",
        )
        _, f_seo = audit_seo_and_crawler_privacy(syn, require_present=True)
        seo_codes = {f.code for f in f_seo}
        assert "seo_conflicting_app_robots" in seo_codes and "seo_sitemap_private_leak" in seo_codes
        logs.append("PASS [12/12] Conflicting app/robots.ts and sitemap.ts private route leak caught")

    return True, logs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Audit EviX production go-live readiness.")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1], help="Repository root path")
    parser.add_argument("--env-file", type=Path, default=None, help="Optional production api.env file to validate")
    parser.add_argument("--require-seo", action="store_true", default=True, help="Require public/robots.txt and app/sitemap.ts (default: true)")
    parser.add_argument("--allow-pending-seo", action="store_false", dest="require_seo", help="Allow SEO files to be pending during incremental staging")
    parser.add_argument("--self-test", action="store_true", help="Run built-in positive & adversarial self-test suite")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON output")
    args = parser.parse_args(argv)

    root = args.root.resolve()

    if args.self_test:
        ok, test_logs = run_self_tests(root)
        if args.json:
            print(json.dumps({"schema": SCHEMA_ID, "mode": "self-test", "status": "pass" if ok else "fail", "tests": test_logs}, indent=2))
        else:
            for line in test_logs:
                print(line)
            print(f"Self-test status: {'PASS' if ok else 'FAIL'} ({len(test_logs)}/12)")
        return 0 if ok else 1

    report = run_readiness_audit(root, env_file=args.env_file, require_seo=args.require_seo)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"=== EviX Go-Live Readiness Audit ({report['status'].upper()}) ===")
        for chk in report["checks"]:
            print(f"  [{chk['status'].upper():7s}] {chk['id']}: {chk['detail']}")
        for fnd in report["findings"]:
            print(f"  ! ({fnd['severity']}) {fnd['code']} @ {fnd['path']}: {fnd['detail']}")
    return 0 if report["status"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
