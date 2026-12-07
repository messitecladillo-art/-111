"""Team compute credit wallets, voucher redemption, and atomic reserve/settle/refund ledger.

Enforces row-locked balance invariants (`balance_credits >= 0`, `reserved_credits >= 0`),
HMAC-SHA256 hashed voucher verification (`credit-redeem/v1`), per-team idempotency keys
(`UNIQUE(team_id, idempotency_key)`), and PostgreSQL RLS session binding (`evix.user_id`).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
import secrets
from typing import Any
import unicodedata

from sqlalchemy import select, text as sql_text, update

from infrastructure.database.models import (
    CreditLedgerEntry,
    CreditRedeemCode,
    Team,
    TeamCreditWallet,
    new_id,
    now,
)
from infrastructure.security import keyed
from shared.contracts import integer, text
from shared.errors import ApiError

REDEEM_ALPHABET: str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
REDEEM_CODE_RAW_LEN: int = 12
VALID_PLAN_TIERS: tuple[str, ...] = ("campus_trial", "season_pass", "pro_byok")
PLAN_TIER_RANK: dict[str, int] = {
    "campus_trial": 0,
    "season_pass": 1,
    "pro_byok": 2,
}
PLAN_TIER_LABELS: dict[str, str] = {
    "campus_trial": "高校体验版",
    "season_pass": "赛队冲奖季卡",
    "pro_byok": "专业自配密钥版",
}
VALID_LEDGER_KINDS: tuple[str, ...] = ("grant", "redeem", "reserve", "settle", "refund")
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
_IDEMPOTENCY_KEY_RE = re.compile(r"^[A-Za-z0-9._:\-]{1,64}$")


def generate_redeem_code() -> str:
    """Generate a human-typable 12-symbol voucher formatted as `XXXX-XXXX-XXXX` (59 bits entropy)."""
    raw = "".join(secrets.choice(REDEEM_ALPHABET) for _ in range(REDEEM_CODE_RAW_LEN))
    return f"{raw[:4]}-{raw[4:8]}-{raw[8:12]}"


def normalize_redeem_code(value: object) -> str | None:
    """Fold full-width forms, strip optional `EVIX-` prefix, spaces, and hyphens; return canonical code or None."""
    if not isinstance(value, str) or len(value) > 80:
        return None
    folded = re.sub(r"[\s\-_]", "", unicodedata.normalize("NFKC", value)).upper()
    if folded.startswith("EVIX") and len(folded) == REDEEM_CODE_RAW_LEN + 4:
        folded = folded[4:]
    if not (8 <= len(folded) <= 24) or not all(ch in REDEEM_ALPHABET for ch in folded):
        return None
    return folded


def redeem_code_hash(settings: Any, normalized_code: str) -> str:
    """Compute keyed HMAC-SHA256 digest so raw voucher strings never touch persistent storage."""
    return keyed(settings, "credit-redeem/v1", normalized_code)


def _validate_idempotency_key(raw_key: object) -> str:
    if not isinstance(raw_key, str):
        raise ApiError(422, "invalid_input", "幂等校验标识格式无效。")
    cleaned = raw_key.strip()
    if not _IDEMPOTENCY_KEY_RE.fullmatch(cleaned):
        raise ApiError(422, "invalid_input", "幂等校验标识须为 1 至 64 位字母、数字或连字符。")
    return cleaned


def _clean_safe_text(raw: object, max_len: int, default: str = "") -> str:
    if raw is None:
        return default
    if not isinstance(raw, str):
        raise ApiError(422, "invalid_input", "文本字段类型无效。")
    cleaned = raw.strip()
    if len(cleaned) > max_len or _CONTROL_RE.search(cleaned):
        raise ApiError(422, "invalid_input", f"文本内容须为不超过 {max_len} 字的单行字符。")
    return cleaned


def _bind_rls_user_if_postgres(session: Any, user_id: str) -> None:
    bind = session.get_bind()
    if bind is not None and getattr(bind.dialect, "name", "") == "postgresql":
        session.execute(
            sql_text("SELECT set_config('evix.user_id', :user_id, true)"),
            {"user_id": user_id},
        )


def _wallet_dict(wallet: TeamCreditWallet) -> dict[str, Any]:
    return {
        "teamId": wallet.team_id,
        "planTier": wallet.plan_tier,
        "planLabel": PLAN_TIER_LABELS.get(wallet.plan_tier, "高校体验版"),
        "balanceCredits": int(wallet.balance_credits),
        "reservedCredits": int(wallet.reserved_credits),
        "availableCredits": int(wallet.balance_credits),
        "updatedAt": wallet.updated_at.isoformat(),
    }


def _ledger_entry_dict(entry: CreditLedgerEntry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "teamId": entry.team_id,
        "userId": entry.user_id,
        "idempotencyKey": entry.idempotency_key,
        "kind": entry.kind,
        "deltaCredits": int(entry.delta_credits),
        "promptTokens": int(entry.prompt_tokens),
        "completionTokens": int(entry.completion_tokens),
        "modelId": entry.model_id,
        "note": entry.note,
        "createdAt": entry.created_at.isoformat(),
    }


def issue_redeem_code(
    session: Any,
    settings: Any,
    *,
    label: str = "赛季团队激活码",
    credits_amount: int = 1000,
    plan_tier: str = "season_pass",
    max_uses: int = 1,
    days: int = 90,
    created_by: str | None = None,
    raw_code: str | None = None,
    commit: bool = True,
) -> dict[str, Any]:
    """Operator/test helper to mint a hashed `CreditRedeemCode` voucher and return the one-time plaintext code."""
    clean_label = _clean_safe_text(label, 80, "赛季团队激活码")
    if not clean_label:
        raise ApiError(422, "invalid_input", "激活码用途说明不能为空。")
    if plan_tier not in VALID_PLAN_TIERS:
        raise ApiError(422, "invalid_input", "激活码套餐档位不受支持。")
    amt = integer(credits_amount, 1, 1_000_000)
    uses_cap = integer(max_uses, 1, 10_000)
    ttl_days = integer(days, 1, 3650)

    plaintext_code = raw_code if raw_code is not None else generate_redeem_code()
    normalized = normalize_redeem_code(plaintext_code)
    if normalized is None:
        raise ApiError(422, "invalid_input", "自定义激活码字符不符合安全编码规范。")

    ts = now()
    row = CreditRedeemCode(
        id=new_id(),
        code_hash=redeem_code_hash(settings, normalized),
        label=clean_label,
        plan_tier=plan_tier,
        credits_amount=amt,
        max_uses=uses_cap,
        uses=0,
        expires_at=ts + timedelta(days=ttl_days),
        revoked_at=None,
        created_by=created_by,
        created_at=ts,
    )
    session.add(row)
    if commit:
        session.commit()
    else:
        session.flush()
    return {
        "id": row.id,
        "code": plaintext_code,
        "label": row.label,
        "planTier": row.plan_tier,
        "creditsAmount": int(row.credits_amount),
        "maxUses": int(row.max_uses),
        "uses": int(row.uses),
        "expiresAt": row.expires_at.isoformat(),
        "createdAt": row.created_at.isoformat(),
    }


class TeamQuotaService:
    """Manages lazy `TeamCreditWallet` initialization, voucher redemption, and atomic credit reservations."""

    def __init__(self, *, settings: Any, membership: Any) -> None:
        self.settings = settings
        self.membership = membership

    def _ensure_wallet(self, session: Any, *, team_id: str, user_id: str, lock: bool = False) -> TeamCreditWallet:
        _bind_rls_user_if_postgres(session, user_id)
        if lock:
            session.execute(select(Team).where(Team.id == team_id).with_for_update()).scalar_one()
        query = select(TeamCreditWallet).where(TeamCreditWallet.team_id == team_id)
        if lock:
            query = query.with_for_update()
        wallet = session.execute(query.execution_options(populate_existing=True)).scalar_one_or_none()
        if wallet is not None:
            return wallet

        # Lock parent Team row before lazy wallet creation to serialize concurrent first-reads
        session.execute(select(Team).where(Team.id == team_id).with_for_update()).scalar_one()
        wallet = session.execute(
            select(TeamCreditWallet).where(TeamCreditWallet.team_id == team_id).with_for_update()
        ).scalar_one_or_none()
        if wallet is not None:
            return wallet

        trial_credits = max(0, int(self.settings.default_team_trial_credits))
        ts = now()
        wallet = TeamCreditWallet(
            team_id=team_id,
            plan_tier="campus_trial",
            balance_credits=trial_credits,
            reserved_credits=0,
            updated_at=ts,
        )
        session.add(wallet)
        session.flush()
        if trial_credits > 0:
            existing_init = session.execute(
                select(CreditLedgerEntry).where(
                    CreditLedgerEntry.team_id == team_id,
                    CreditLedgerEntry.idempotency_key == "init-trial-grant",
                )
            ).scalar_one_or_none()
            if existing_init is None:
                session.add(
                    CreditLedgerEntry(
                        id=new_id(),
                        team_id=team_id,
                        user_id=user_id,
                        idempotency_key="init-trial-grant",
                        kind="grant",
                        delta_credits=trial_credits,
                        prompt_tokens=0,
                        completion_tokens=0,
                        model_id="",
                        note="赛队初始体验额度发放",
                        created_at=ts,
                    )
                )
                session.flush()
        return wallet

    def _monotonic_team_ts(self, session: Any, team_id: str, candidate_ts: datetime) -> datetime:
        latest_ts = session.execute(
            select(CreditLedgerEntry.created_at)
            .where(CreditLedgerEntry.team_id == team_id)
            .order_by(CreditLedgerEntry.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if latest_ts is None:
            return candidate_ts
        if isinstance(latest_ts, str):
            latest_ts = datetime.fromisoformat(latest_ts)
        prev_ts = latest_ts if latest_ts.tzinfo is not None else latest_ts.replace(tzinfo=timezone.utc)
        cur_ts = candidate_ts if candidate_ts.tzinfo is not None else candidate_ts.replace(tzinfo=timezone.utc)
        return (prev_ts + timedelta(microseconds=1)) if cur_ts <= prev_ts else candidate_ts

    def _recent_entries(self, session: Any, team_id: str, limit: int = 25) -> list[dict[str, Any]]:
        rows = (
            session.execute(
                select(CreditLedgerEntry)
                .where(CreditLedgerEntry.team_id == team_id)
                .order_by(CreditLedgerEntry.created_at.desc(), CreditLedgerEntry.id.desc())
                .limit(limit)
            )
            .scalars()
            .all()
        )
        return [_ledger_entry_dict(r) for r in rows]

    def _envelope(
        self,
        session: Any,
        wallet: TeamCreditWallet,
        *,
        entry: CreditLedgerEntry | None = None,
        idempotent_replay: bool = False,
        extra: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        w_view = _wallet_dict(wallet)
        out: dict[str, Any] = {
            **w_view,
            "wallet": w_view,
            "recentEntries": self._recent_entries(session, wallet.team_id),
        }
        if entry is not None:
            out["entry"] = _ledger_entry_dict(entry)
            out["idempotentReplay"] = idempotent_replay
        if extra:
            out.update(extra)
        return out

    def get_credits(self, *, team_id: str, user: Any, session: Any) -> dict[str, Any]:
        self.membership(session, user, team_id, owner=False)
        wallet = self._ensure_wallet(session, team_id=team_id, user_id=user.id, lock=False)
        session.commit()
        _bind_rls_user_if_postgres(session, user.id)
        return self._envelope(session, wallet)

    def redeem_code(self, *, team_id: str, user: Any, session: Any, data: dict[str, Any]) -> dict[str, Any]:
        self.membership(session, user, team_id, edit=True)
        idem_key = _validate_idempotency_key(data.get("idempotencyKey"))
        raw_code = data.get("code")
        if not isinstance(raw_code, str) or not raw_code.strip():
            raise ApiError(422, "invalid_redeem_code", "请输入有效的赛季激活码。")

        wallet = self._ensure_wallet(session, team_id=team_id, user_id=user.id, lock=True)
        existing = session.execute(
            select(CreditLedgerEntry).where(
                CreditLedgerEntry.team_id == team_id,
                CreditLedgerEntry.idempotency_key == idem_key,
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.kind != "redeem":
                raise ApiError(409, "idempotency_conflict", "该幂等校验标识已绑定其他账本操作，请更换后重试。")
            session.commit()
            _bind_rls_user_if_postgres(session, user.id)
            return self._envelope(
                session,
                wallet,
                entry=existing,
                idempotent_replay=True,
                extra={"redeemedCredits": int(existing.delta_credits)},
            )

        normalized = normalize_redeem_code(raw_code)
        if normalized is None:
            raise ApiError(422, "invalid_redeem_code", "激活码格式不正确，请核对字符后重试。")

        digest = redeem_code_hash(self.settings, normalized)
        ts = now()
        voucher = session.execute(
            select(CreditRedeemCode).where(CreditRedeemCode.code_hash == digest)
        ).scalar_one_or_none()
        voucher_exp = (
            voucher.expires_at.replace(tzinfo=timezone.utc)
            if voucher is not None and voucher.expires_at.tzinfo is None
            else (voucher.expires_at if voucher is not None else None)
        )
        if voucher is None or voucher.revoked_at is not None or voucher_exp is None or voucher_exp <= ts or voucher.uses >= voucher.max_uses:
            raise ApiError(404, "redeem_code_unavailable", "激活码无效、已过期或已达兑换上限。")

        # Prevent the same team from redeeming a multi-use campus batch voucher more than once
        voucher_marker = f"voucher:{voucher.id[:12]}"
        already_redeemed = session.execute(
            select(CreditLedgerEntry.id).where(
                CreditLedgerEntry.team_id == team_id,
                CreditLedgerEntry.kind == "redeem",
                CreditLedgerEntry.note.contains(voucher_marker),
            )
        ).first()
        if already_redeemed is not None:
            raise ApiError(409, "redeem_code_already_used", "当前赛队已兑换过该批次激活码，请勿重复核销。")

        ts_cmp = ts.replace(tzinfo=None) if voucher.expires_at.tzinfo is None else ts
        claimed_id = session.execute(
            update(CreditRedeemCode)
            .where(
                CreditRedeemCode.id == voucher.id,
                CreditRedeemCode.revoked_at.is_(None),
                CreditRedeemCode.expires_at > ts_cmp,
                CreditRedeemCode.uses < CreditRedeemCode.max_uses,
            )
            .values(uses=CreditRedeemCode.uses + 1)
            .returning(CreditRedeemCode.id)
        ).scalar_one_or_none()
        if claimed_id is None:
            raise ApiError(409, "redeem_code_unavailable", "激活码刚刚被核销完毕，请更换其他有效激活码。")

        wallet.balance_credits = int(wallet.balance_credits) + int(voucher.credits_amount)
        if PLAN_TIER_RANK.get(voucher.plan_tier, 0) > PLAN_TIER_RANK.get(wallet.plan_tier, 0):
            wallet.plan_tier = voucher.plan_tier
        entry_ts = self._monotonic_team_ts(session, team_id, ts)
        wallet.updated_at = entry_ts

        note_str = f"{voucher.label}（{voucher_marker}）"[:240]
        entry = CreditLedgerEntry(
            id=new_id(),
            team_id=team_id,
            user_id=user.id,
            idempotency_key=idem_key,
            kind="redeem",
            delta_credits=int(voucher.credits_amount),
            prompt_tokens=0,
            completion_tokens=0,
            model_id="",
            note=note_str,
            created_at=entry_ts,
        )
        session.add(entry)
        session.commit()
        _bind_rls_user_if_postgres(session, user.id)
        return self._envelope(
            session,
            wallet,
            entry=entry,
            idempotent_replay=False,
            extra={"redeemedCredits": int(voucher.credits_amount)},
        )

    def record_ledger_operation(
        self,
        *,
        team_id: str,
        user: Any,
        session: Any,
        data: dict[str, Any],
    ) -> dict[str, Any]:
        """Execute an atomic, idempotent `reserve` / `settle` / `refund` (or admin `grant`) credit transition."""
        self.membership(session, user, team_id, edit=True)
        kind_raw = data.get("kind")
        if not isinstance(kind_raw, str) or kind_raw not in ("reserve", "settle", "refund", "grant"):
            raise ApiError(422, "invalid_ledger_kind", "账本操作类型不受支持，仅允许预扣、结算、退回或授信。")
        if kind_raw == "grant" and user.email not in self.settings.invited_emails:
            raise ApiError(403, "permission_denied", "仅平台管理员可直接执行算力授信。")

        idem_key = _validate_idempotency_key(data.get("idempotencyKey"))
        min_amt = 0 if kind_raw == "settle" else 1
        amount = integer(data.get("amount"), min_amt, 1_000_000)
        prompt_tokens = integer(data.get("promptTokens", 0), 0, 10_000_000)
        completion_tokens = integer(data.get("completionTokens", 0), 0, 10_000_000)
        model_id = _clean_safe_text(data.get("modelId"), 80, "")
        user_note = _clean_safe_text(data.get("note"), 180, "")
        reservation_key = (
            _validate_idempotency_key(data["reservationKey"])
            if data.get("reservationKey") is not None
            else None
        )

        wallet = self._ensure_wallet(session, team_id=team_id, user_id=user.id, lock=True)
        existing = session.execute(
            select(CreditLedgerEntry).where(
                CreditLedgerEntry.team_id == team_id,
                CreditLedgerEntry.idempotency_key == idem_key,
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.kind != kind_raw:
                raise ApiError(409, "idempotency_conflict", "该幂等校验标识已用于其他类型账本记录，请更换标识。")
            session.commit()
            _bind_rls_user_if_postgres(session, user.id)
            return self._envelope(session, wallet, entry=existing, idempotent_replay=True)

        ts = now()
        delta_credits = 0
        final_note = user_note

        if kind_raw == "grant":
            wallet.balance_credits = int(wallet.balance_credits) + amount
            delta_credits = amount
            final_note = user_note or "平台定向算力授信"

        elif kind_raw == "reserve":
            if int(wallet.balance_credits) < amount:
                raise ApiError(
                    409,
                    "insufficient_credits",
                    "赛队可用算力额度不足，请兑换赛季充值码或联系管理员补充积分。",
                )
            wallet.balance_credits = int(wallet.balance_credits) - amount
            wallet.reserved_credits = int(wallet.reserved_credits) + amount
            delta_credits = -amount
            final_note = user_note or "任务执行预扣冻结"

        elif kind_raw == "settle":
            reserved_amt = amount
            if reservation_key is not None:
                res_entry = session.execute(
                    select(CreditLedgerEntry).where(
                        CreditLedgerEntry.team_id == team_id,
                        CreditLedgerEntry.idempotency_key == reservation_key,
                        CreditLedgerEntry.kind == "reserve",
                    )
                ).scalar_one_or_none()
                if res_entry is None:
                    raise ApiError(404, "reservation_not_found", "未找到对应的算力预扣记录，无法结算。")
                ref_tag = f"ref:{reservation_key}"
                already_closed = session.execute(
                    select(CreditLedgerEntry.id).where(
                        CreditLedgerEntry.team_id == team_id,
                        CreditLedgerEntry.kind.in_(("settle", "refund")),
                        CreditLedgerEntry.note.contains(ref_tag),
                    )
                ).first()
                if already_closed is not None:
                    raise ApiError(409, "reservation_already_closed", "该笔预扣额度已完成结算或退回，请勿重复提交。")
                reserved_amt = abs(int(res_entry.delta_credits))
                final_note = f"{user_note or '任务完成实耗结算'}（{ref_tag}）"[:240]
            else:
                final_note = user_note or "任务完成实耗结算"

            if int(wallet.reserved_credits) < reserved_amt:
                raise ApiError(409, "invalid_reservation_state", "当前冻结预扣余额不足以完成本次结算。")

            if amount <= reserved_amt:
                refund_diff = reserved_amt - amount
                wallet.reserved_credits = int(wallet.reserved_credits) - reserved_amt
                wallet.balance_credits = int(wallet.balance_credits) + refund_diff
                delta_credits = refund_diff
            else:
                overage = amount - reserved_amt
                if int(wallet.balance_credits) < overage:
                    raise ApiError(
                        409,
                        "insufficient_credits",
                        "任务实际消耗超出预扣且剩余可用额度不足。",
                    )
                wallet.reserved_credits = int(wallet.reserved_credits) - reserved_amt
                wallet.balance_credits = int(wallet.balance_credits) - overage
                delta_credits = -overage

        elif kind_raw == "refund":
            refund_amt = amount
            if reservation_key is not None:
                res_entry = session.execute(
                    select(CreditLedgerEntry).where(
                        CreditLedgerEntry.team_id == team_id,
                        CreditLedgerEntry.idempotency_key == reservation_key,
                        CreditLedgerEntry.kind == "reserve",
                    )
                ).scalar_one_or_none()
                if res_entry is None:
                    raise ApiError(404, "reservation_not_found", "未找到对应的算力预扣记录，无法退回。")
                ref_tag = f"ref:{reservation_key}"
                already_closed = session.execute(
                    select(CreditLedgerEntry.id).where(
                        CreditLedgerEntry.team_id == team_id,
                        CreditLedgerEntry.kind.in_(("settle", "refund")),
                        CreditLedgerEntry.note.contains(ref_tag),
                    )
                ).first()
                if already_closed is not None:
                    raise ApiError(409, "reservation_already_closed", "该笔预扣额度已完成结算或退回，请勿重复操作。")
                reserved_amt = abs(int(res_entry.delta_credits))
                if amount > reserved_amt:
                    raise ApiError(422, "invalid_refund_amount", "退回额度不能超过原预扣冻结额度。")
                refund_amt = amount
                final_note = f"{user_note or '任务中断退回预扣额度'}（{ref_tag}）"[:240]
            else:
                final_note = user_note or "任务中断退回预扣额度"

            if int(wallet.reserved_credits) < refund_amt:
                raise ApiError(409, "invalid_reservation_state", "退回额度超过当前冻结中的预扣余额。")

            wallet.reserved_credits = int(wallet.reserved_credits) - refund_amt
            wallet.balance_credits = int(wallet.balance_credits) + refund_amt
            delta_credits = refund_amt

        entry_ts = self._monotonic_team_ts(session, team_id, ts)
        wallet.updated_at = entry_ts
        entry = CreditLedgerEntry(
            id=new_id(),
            team_id=team_id,
            user_id=user.id,
            idempotency_key=idem_key,
            kind=kind_raw,
            delta_credits=delta_credits,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            model_id=model_id,
            note=final_note[:240],
            created_at=entry_ts,
        )
        session.add(entry)
        session.commit()
        _bind_rls_user_if_postgres(session, user.id)
        return self._envelope(session, wallet, entry=entry, idempotent_replay=False)
