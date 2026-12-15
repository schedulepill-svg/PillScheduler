from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class ContactModel(Base):
    __tablename__ = "contacts"
    __table_args__ = (
        UniqueConstraint("owner_telegram_id", "recipient_telegram_id", name="uq_owner_recipient"),
        Index("ix_contacts_owner_created", "owner_telegram_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ContactInviteModel(Base):
    __tablename__ = "contact_invites"
    __table_args__ = (
        Index("ix_contact_invites_owner", "owner_telegram_id"),
    )

    token: Mapped[str] = mapped_column(String, primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ReminderModel(Base):
    __tablename__ = "reminders"
    __table_args__ = (
        Index("ix_reminders_owner_created", "owner_telegram_id", "created_at"),
        Index("ix_reminders_recipient_created", "recipient_telegram_id", "created_at"),
        Index("ix_reminders_status_deadline", "status", "deadline_at"),
        Index("ix_reminders_remind_at", "status", "notified_at", "remind_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_name: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), default="reminder", nullable=False)
    remind_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    allow_manual_number: Mapped[bool] = mapped_column(default=False, nullable=False)
    repeat_mode: Mapped[str] = mapped_column(String(16), default="once", nullable=False)
    repeat_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String, default="waiting", nullable=False)
    selected_branch_id: Mapped[str | None] = mapped_column(String, nullable=True)
    entered_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    report_sent: Mapped[bool] = mapped_column(default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    branches: Mapped[list["ReminderBranchModel"]] = relationship(
        back_populates="reminder",
        cascade="all, delete-orphan",
        order_by="ReminderBranchModel.sort_order",
    )


class ReminderBranchModel(Base):
    __tablename__ = "reminder_branches"
    __table_args__ = (
        Index("ix_reminder_branches_reminder_order", "reminder_id", "sort_order"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    reminder_id: Mapped[UUID] = mapped_column(
        ForeignKey("reminders.id", ondelete="CASCADE"), nullable=False
    )
    branch_key: Mapped[str] = mapped_column(Text, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    min_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    user_reply: Mapped[str] = mapped_column(Text, nullable=False)
    report_note: Mapped[str] = mapped_column(Text, nullable=False)

    reminder: Mapped[ReminderModel] = relationship(back_populates="branches")
