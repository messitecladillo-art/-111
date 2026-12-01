from datetime import datetime
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base, new_id, now


class TeamCreditWallet(Base):
    """Team-scoped managed compute credit balance and atomic in-flight reservation."""

    __tablename__ = "team_credit_wallets"
    __table_args__ = (
        CheckConstraint("plan_tier IN ('campus_trial','season_pass','pro_byok')"),
        CheckConstraint("balance_credits >= 0"),
        CheckConstraint("reserved_credits >= 0"),
    )
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), primary_key=True)
    plan_tier: Mapped[str] = mapped_column(String(24), default="campus_trial")
    balance_credits: Mapped[int] = mapped_column(Integer, default=200)
    reserved_credits: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CreditRedeemCode(Base):
    """Operator-issued season pass or campus batch voucher redeemable by any team."""

    __tablename__ = "credit_redeem_codes"
    __table_args__ = (
        CheckConstraint("plan_tier IN ('campus_trial','season_pass','pro_byok')"),
        CheckConstraint("credits_amount BETWEEN 1 AND 1000000"),
        CheckConstraint("max_uses BETWEEN 1 AND 10000"),
        CheckConstraint("uses >= 0 AND uses <= max_uses"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True)
    label: Mapped[str] = mapped_column(String(80))
    plan_tier: Mapped[str] = mapped_column(String(24), default="season_pass")
    credits_amount: Mapped[int] = mapped_column(Integer)
    max_uses: Mapped[int] = mapped_column(Integer, default=1)
    uses: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class CreditLedgerEntry(Base):
    """Immutable idempotency-guarded audit ledger for credit grants, redemptions, reservations, settlements, and refunds."""

    __tablename__ = "credit_ledger_entries"
    __table_args__ = (
        UniqueConstraint("team_id", "idempotency_key"),
        CheckConstraint("kind IN ('grant','redeem','reserve','settle','refund')"),
        CheckConstraint("prompt_tokens >= 0 AND completion_tokens >= 0"),
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    idempotency_key: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(24))
    delta_credits: Mapped[int] = mapped_column(Integer)
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0)
    model_id: Mapped[str] = mapped_column(String(80), default="")
    note: Mapped[str] = mapped_column(String(240), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class SectionComment(Base):
    """Chapter-scoped review annotations from faculty advisors ('advisor' / 'reviewer') and teammates."""

    __tablename__ = "section_comments"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    section_id: Mapped[str] = mapped_column(String(80), index=True)
    body: Mapped[str] = mapped_column(String(2000))
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
