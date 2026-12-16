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

from app.config import (
    DEFAULT_ALLOW_MANUAL_NUMBER,
    DEFAULT_BRANCH_SORT_ORDER,
    DEFAULT_REMINDER_KIND,
    DEFAULT_REMINDER_STATUS,
    DEFAULT_REPEAT_MODE,
    DEFAULT_REPORT_SENT,
    IX_CONTACT_INVITES_OWNER,
    IX_CONTACTS_OWNER_CREATED,
    IX_REMINDER_BRANCHES_REMINDER_ORDER,
    IX_REMINDERS_OWNER_CREATED,
    IX_REMINDERS_RECIPIENT_CREATED,
    IX_REMINDERS_REMIND_AT,
    IX_REMINDERS_STATUS_DEADLINE,
    REMINDER_KIND_MAX_LEN,
    REPEAT_MODE_MAX_LEN,
    TABLE_CONTACT_INVITES,
    TABLE_CONTACTS,
    TABLE_REMINDER_BRANCHES,
    TABLE_REMINDERS,
    UQ_OWNER_RECIPIENT,
)
from app.db import Base


def _tz_datetime(*, nullable: bool = False):
    return mapped_column(DateTime(timezone=True), nullable=nullable)


class ContactModel(Base):
    __tablename__ = TABLE_CONTACTS
    __table_args__ = (
        UniqueConstraint("owner_telegram_id", "recipient_telegram_id", name=UQ_OWNER_RECIPIENT),
        Index(IX_CONTACTS_OWNER_CREATED, "owner_telegram_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = _tz_datetime()


class ContactInviteModel(Base):
    __tablename__ = TABLE_CONTACT_INVITES
    __table_args__ = (
        Index(IX_CONTACT_INVITES_OWNER, "owner_telegram_id"),
    )

    token: Mapped[str] = mapped_column(String, primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = _tz_datetime()
    expires_at: Mapped[datetime] = _tz_datetime()
    used_at: Mapped[datetime | None] = _tz_datetime(nullable=True)


class ReminderModel(Base):
    __tablename__ = TABLE_REMINDERS
    __table_args__ = (
        Index(IX_REMINDERS_OWNER_CREATED, "owner_telegram_id", "created_at"),
        Index(IX_REMINDERS_RECIPIENT_CREATED, "recipient_telegram_id", "created_at"),
        Index(IX_REMINDERS_STATUS_DEADLINE, "status", "deadline_at"),
        Index(IX_REMINDERS_REMIND_AT, "status", "notified_at", "remind_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_name: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(
        String(REMINDER_KIND_MAX_LEN), default=DEFAULT_REMINDER_KIND, nullable=False
    )
    remind_at: Mapped[datetime | None] = _tz_datetime(nullable=True)
    notified_at: Mapped[datetime | None] = _tz_datetime(nullable=True)
    deadline_at: Mapped[datetime] = _tz_datetime()
    allow_manual_number: Mapped[bool] = mapped_column(
        default=DEFAULT_ALLOW_MANUAL_NUMBER, nullable=False
    )
    repeat_mode: Mapped[str] = mapped_column(
        String(REPEAT_MODE_MAX_LEN), default=DEFAULT_REPEAT_MODE, nullable=False
    )
    repeat_until: Mapped[datetime | None] = _tz_datetime(nullable=True)
    status: Mapped[str] = mapped_column(String, default=DEFAULT_REMINDER_STATUS, nullable=False)
    selected_branch_id: Mapped[str | None] = mapped_column(String, nullable=True)
    entered_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    answered_at: Mapped[datetime | None] = _tz_datetime(nullable=True)
    report_sent: Mapped[bool] = mapped_column(default=DEFAULT_REPORT_SENT, nullable=False)
    created_at: Mapped[datetime] = _tz_datetime()

    branches: Mapped[list["ReminderBranchModel"]] = relationship(
        back_populates="reminder",
        cascade="all, delete-orphan",
        order_by="ReminderBranchModel.sort_order",
    )


class ReminderBranchModel(Base):
    __tablename__ = TABLE_REMINDER_BRANCHES
    __table_args__ = (
        Index(IX_REMINDER_BRANCHES_REMINDER_ORDER, "reminder_id", "sort_order"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    reminder_id: Mapped[UUID] = mapped_column(
        ForeignKey(f"{TABLE_REMINDERS}.id", ondelete="CASCADE"), nullable=False
    )
    branch_key: Mapped[str] = mapped_column(Text, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=DEFAULT_BRANCH_SORT_ORDER, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    min_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    user_reply: Mapped[str] = mapped_column(Text, nullable=False)
    report_note: Mapped[str] = mapped_column(Text, nullable=False)

    reminder: Mapped[ReminderModel] = relationship(back_populates="branches")
