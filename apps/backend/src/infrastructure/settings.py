import ipaddress
from pathlib import Path
import re
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_TRUSTED_PROXY_CIDRS: tuple[str, ...] = (
    "127.0.0.1/32",
    "::1/128",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
)

BASES = {
    "openai": ("https://api.openai.com/v1",),
    "deepseek": ("https://api.deepseek.com/v1",),
    "qwen": ("https://dashscope.aliyuncs.com/compatible-mode/v1",),
    "anthropic": ("https://api.anthropic.com/v1",),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta",),
    "compatible": (),
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="EVIX_", extra="forbid", env_file=None, hide_input_in_errors=True)
    mode: Literal["local_test", "production"] = "production"
    database_url: str = Field(repr=False)
    allowed_origins: list[str]
    invited_emails: list[str]
    auth_secret: str = Field(repr=False)
    keyring: dict[str, str] = Field(repr=False)
    active_key_id: str = "v1"
    compatible_bases: list[str] = Field(default_factory=list)
    mail_mode: Literal["fixture", "resend"] = "resend"
    provider_mode: Literal["fixture", "live"] = "live"
    mailbox_dir: Path = Path(".local/mailbox")
    mail_api_key: str = Field(default="", repr=False)
    mail_from: str = ""
    cookie_name: str = "evix_session"
    proposal_stale_seconds: int = 120
    # 硅基样本 runs spend the user's own API quota, so every bound is explicit.
    silicon_max_calls: int = 240
    silicon_concurrency: int = 3
    silicon_hourly_runs: int = 6
    silicon_call_seconds: int = 45
    silicon_stale_seconds: int = 600
    # Explicit operator-installed compiler only; no discovery or package installation.
    latex_compiler: str = ""
    latex_timeout_seconds: int = 45
    latex_concurrency: int = 2
    latex_hourly_compiles: int = 30

    # SAV stays private and disposable; limits apply before native decoding.
    sav_temp_dir: Path = Path(".local/sav-imports")
    sav_upload_seconds: int = 20
    sav_parse_seconds: int = 15
    sav_cleanup_seconds: int = 60
    sav_hourly_imports: int = 12
    sav_global_hourly_imports: int = 120

    preflight_temp_dir: Path = Path(".local/submission-preflight")
    preflight_upload_seconds: int = 30
    preflight_parse_seconds: int = 35
    preflight_cleanup_seconds: int = 60
    preflight_hourly_imports: int = 12
    preflight_global_hourly_imports: int = 120

    # Third-party practice bank: kept outside the public source tree and served
    # only to signed-in invited members when an operator configures a path.
    net_exam_bank_path: Path | None = None

    # SaaS productization controls: .edu.cn campus self-signup (enabled by default), team trial credits,
    # managed Multi-LoRA vLLM gateway + elastic cloud fallback, object store, and headless layout renderer.
    allow_edu_cn_self_signup: bool = True
    default_team_trial_credits: int = 200
    managed_vllm_base_url: str = ""
    managed_vllm_api_key: str = Field(default="", repr=False)
    managed_vllm_probe_enabled: bool = True
    managed_fallback_provider: Literal["", "deepseek", "qwen", "openai"] = ""
    managed_fallback_model: str = ""
    managed_fallback_api_key: str = Field(default="", repr=False)
    object_store_dir: Path = Path(".local/object-store")
    libreoffice_binary: str = ""

    # Reverse-proxy trust chain (Docker bridge / campus ingress) & PostgreSQL connection pool bounds.
    trusted_proxy_cidrs: list[str] = Field(default_factory=lambda: list(DEFAULT_TRUSTED_PROXY_CIDRS))
    db_pool_size: int = 10
    db_max_overflow: int = 10
    db_pool_recycle_seconds: int = 1800
    db_pool_timeout_seconds: int = 5

    @model_validator(mode="before")
    @classmethod
    def _reject_bool_pool_ints(cls, data):
        if isinstance(data, dict):
            for k in ("db_pool_size", "db_max_overflow", "db_pool_recycle_seconds", "db_pool_timeout_seconds"):
                if isinstance(data.get(k), bool):
                    raise ValueError("Invalid database connection pool bounds")
        return data

    @model_validator(mode="after")
    def valid(self):
        if not self.database_url.startswith("postgresql+psycopg://"):
            raise ValueError("PostgreSQL with psycopg is required")
        if not self.allowed_origins or not self.invited_emails or len(self.invited_emails) > 1000:
            raise ValueError("Explicit origins and invitation list required")
        for origin in self.allowed_origins:
            parsed = urlsplit(origin)
            if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
                raise ValueError("Origin must be exact")
            if self.mode == "production" and parsed.scheme != "https":
                raise ValueError("Production requires HTTPS origins")
            if self.mode == "local_test" and (parsed.scheme != "http" or parsed.hostname not in ("localhost", "127.0.0.1", "::1")):
                raise ValueError("Local fixtures require loopback origins")
        if not re.fullmatch(r"[a-fA-F0-9]{64}", self.auth_secret) or len(set(bytes.fromhex(self.auth_secret))) < 16:
            raise ValueError("Strong authentication secret required")
        if self.active_key_id not in self.keyring or not self.keyring or len(self.keyring) > 8:
            raise ValueError("Active vault key must exist")
        for name, key in self.keyring.items():
            if not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", name) or not re.fullmatch(r"[a-fA-F0-9]{64}", key) or len(set(bytes.fromhex(key))) < 16:
                raise ValueError("Invalid vault keyring")
        if self.auth_secret.lower() in [key.lower() for key in self.keyring.values()]:
            raise ValueError("Authentication and vault keys must differ")
        self.invited_emails = list(dict.fromkeys(normalize_email(v) for v in self.invited_emails))
        if self.mode == "production" and (self.mail_mode != "resend" or self.provider_mode != "live"):
            raise ValueError("Production rejects all fixture modes")
        # Local test always uses synthetic mail and loopback origins. Its model calls are synthetic unless the operator
        # explicitly sets EVIX_PROVIDER_MODE=live to try a real model service locally; the session then says so, and
        # every call still goes through the same consent card and the user's own key.
        if self.mode == "local_test" and self.mail_mode != "fixture":
            raise ValueError("Local-test mode requires synthetic mail")
        if self.mail_mode == "fixture" and any(not v.endswith("@example.test") for v in self.invited_emails):
            raise ValueError("Fixture invitations must use example.test")
        if self.mail_mode == "resend" and (not re.fullmatch(r"[!-~]{8,512}", self.mail_api_key) or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", self.mail_from)):
            raise ValueError("Production mail must be configured")
        if self.mode == "production" and not self.cookie_name.startswith("__Host-"):
            raise ValueError("Production requires a __Host- cookie")
        if not 60 <= self.proposal_stale_seconds <= 3600:
            raise ValueError("Invalid stale call boundary")
        if not (1 <= self.silicon_max_calls <= 1000 and 1 <= self.silicon_concurrency <= 8 and 1 <= self.silicon_hourly_runs <= 60
                and 5 <= self.silicon_call_seconds <= 120 and 120 <= self.silicon_stale_seconds <= 7200):
            raise ValueError("Invalid silicon run bounds")
        if (not self.sav_temp_dir.parts or ".." in self.sav_temp_dir.parts
                or not (1 <= self.sav_upload_seconds <= 60 and 1 <= self.sav_parse_seconds <= 60
                        and 30 <= self.sav_cleanup_seconds <= 3600
                        and 1 <= self.sav_hourly_imports <= 60
                        and self.sav_hourly_imports <= self.sav_global_hourly_imports <= 1000)):
            raise ValueError("Invalid private SAV conversion bounds")
        if (not self.preflight_temp_dir.parts or ".." in self.preflight_temp_dir.parts
                or not (1 <= self.preflight_upload_seconds <= 60
                        and 1 <= self.preflight_parse_seconds <= 35
                        and 30 <= self.preflight_cleanup_seconds <= 3600
                        and 1 <= self.preflight_hourly_imports <= 60
                        and self.preflight_hourly_imports <= self.preflight_global_hourly_imports <= 1000)):
            raise ValueError("Invalid private submission preflight bounds")
        if self.latex_compiler and (not Path(self.latex_compiler).is_absolute() or Path(self.latex_compiler).name.lower() not in ("xelatex", "xelatex.exe")):
            raise ValueError("LaTeX requires an absolute xelatex executable path")
        if not (1 <= self.latex_timeout_seconds <= 45 and 1 <= self.latex_concurrency <= 2 and 1 <= self.latex_hourly_compiles <= 60):
            raise ValueError("Invalid LaTeX compile bounds")
        if self.net_exam_bank_path is not None and not self.net_exam_bank_path.parts:
            raise ValueError("Invalid practice bank path")
        if not 0 <= self.default_team_trial_credits <= 100000:
            raise ValueError("Invalid default team trial credits")
        if not self.object_store_dir.parts or ".." in self.object_store_dir.parts:
            raise ValueError("Invalid object store directory")
        if self.libreoffice_binary and (
            not Path(self.libreoffice_binary).is_absolute()
            or Path(self.libreoffice_binary).name.lower() not in ("soffice", "soffice.exe", "libreoffice", "libreoffice.exe")
        ):
            raise ValueError("LibreOffice requires an absolute soffice/libreoffice executable path")
        if not isinstance(self.trusted_proxy_cidrs, list) or len(self.trusted_proxy_cidrs) > 32:
            raise ValueError("Trusted proxy CIDRs must be a list of at most 32 networks")
        normalized_cidrs: list[str] = []
        for raw_cidr in self.trusted_proxy_cidrs:
            if not isinstance(raw_cidr, str) or not raw_cidr.strip():
                raise ValueError("Invalid trusted proxy CIDR")
            try:
                parsed_net = ipaddress.ip_network(raw_cidr.strip(), strict=False)
            except ValueError as exc:
                raise ValueError("Invalid trusted proxy CIDR") from exc
            normalized_cidrs.append(str(parsed_net))
        self.trusted_proxy_cidrs = list(dict.fromkeys(normalized_cidrs))
        if (
            type(self.db_pool_size) is not int
            or not 1 <= self.db_pool_size <= 100
            or type(self.db_max_overflow) is not int
            or not 0 <= self.db_max_overflow <= 100
            or type(self.db_pool_recycle_seconds) is not int
            or not 60 <= self.db_pool_recycle_seconds <= 86400
            or type(self.db_pool_timeout_seconds) is not int
            or not 1 <= self.db_pool_timeout_seconds <= 60
        ):
            raise ValueError("Invalid database connection pool bounds")
        if self.managed_vllm_base_url:
            if self.managed_vllm_base_url not in self.compatible_bases:
                self.compatible_bases = [*self.compatible_bases, self.managed_vllm_base_url]
        for base in self.compatible_bases:
            validate_base("compatible", base, {"compatible": tuple(self.compatible_bases)})
        return self


def is_edu_cn_email(email: str) -> bool:
    """True when a normalized email belongs to an accredited Chinese higher-education domain (*.edu.cn)."""
    try:
        cleaned = normalize_email(email)
    except ValueError:
        return False
    _, domain = cleaned.split("@", 1)
    return domain == "edu.cn" or (domain.endswith(".edu.cn") and len(domain) > len(".edu.cn"))


def is_admitted_account(settings: Settings, email: str, invite_id: str | None) -> bool:
    """Unified admission check across sign-in, session cookies, and team member invitations."""
    if email in settings.invited_emails or invite_id is not None:
        return True
    if settings.allow_edu_cn_self_signup and is_edu_cn_email(email):
        return True
    return False


def normalize_email(email: str) -> str:
    if not isinstance(email, str):
        raise ValueError("Invalid email")
    email = email.strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}", email):
        raise ValueError("Invalid email")
    local, domain = email.split("@")
    if len(local) > 64 or local.startswith(".") or local.endswith(".") or ".." in email or any(len(v) > 63 or v.startswith("-") or v.endswith("-") for v in domain.split(".")):
        raise ValueError("Invalid email")
    return email


def validate_base(provider: str, base: str, allowlist=None) -> str:
    if provider not in BASES or not isinstance(base, str) or len(base) > 512 or re.search(r"[\x00-\x20\x7f\\]", base):
        raise ValueError("Invalid destination")
    p = urlsplit(base)
    if p.scheme != "https" or not p.hostname or p.username or p.password or "?" in base or "#" in base or base.endswith("/"):
        raise ValueError("Invalid destination")
    # Exact policy matching, not hostname suffix matching or URL normalization.
    approved = (allowlist or BASES).get(provider, ())
    if base not in approved:
        raise ValueError("Destination is not operator approved")
    if p.hostname != p.hostname.lower() or p.netloc != p.hostname or any(v in (".", "..") for v in p.path.split("/")):
        raise ValueError("Destination must be canonical")
    return base
