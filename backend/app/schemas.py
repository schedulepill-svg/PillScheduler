from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import (
    DEFAULT_ALLOW_MANUAL_NUMBER,
    DEFAULT_BRANCH_SORT_ORDER,
    DEFAULT_BRANCH_USER_REPLY,
    DEFAULT_REMINDER_KIND,
    DEFAULT_REPEAT_MODE,
    DEFAULT_REPORT_NOTE,
    MIN_NON_EMPTY_STR_LEN,
    ORM_MODEL_CONFIG,
    REMINDER_KIND_REMINDER,
    REMINDER_KIND_SCHEDULE,
    REMINDER_STATUS_ANSWERED,
    REMINDER_STATUS_CANCELLED,
    REMINDER_STATUS_EXPIRED,
    REMINDER_STATUS_WAITING,
    REPEAT_MODE_DAILY,
    REPEAT_MODE_ONCE,
)

ReminderKind = Literal["reminder", "schedule"]
RepeatMode = Literal["once", "daily"]
ReminderStatus = Literal["waiting", "answered", "expired", "cancelled"]

_ORM_CONFIG = ConfigDict(**ORM_MODEL_CONFIG)  # type: ignore[arg-type]


class ContactOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    display_name: str
    recipient_telegram_id: int
    created_at: datetime

    model_config = _ORM_CONFIG


class InviteCreateOut(BaseModel):
    token: str
    invite_url: str
    expires_at: datetime


class InviteAcceptPayload(BaseModel):
    token: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)
    respondent_telegram_id: int
    respondent_name: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)


class InviteSaveContactPayload(BaseModel):
    owner_telegram_id: int
    recipient_telegram_id: int
    display_name: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)


class BranchCreate(BaseModel):
    branch_key: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)
    sort_order: int = DEFAULT_BRANCH_SORT_ORDER
    label: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)
    min_value: float | None = None
    max_value: float | None = None
    user_reply: str = DEFAULT_BRANCH_USER_REPLY
    report_note: str = DEFAULT_REPORT_NOTE

    @model_validator(mode="after")
    def validate_bounds(self) -> "BranchCreate":
        if (
            self.min_value is not None
            and self.max_value is not None
            and self.max_value < self.min_value
        ):
            raise ValueError("max_value must be greater than or equal to min_value")
        return self


class BranchOut(BaseModel):
    id: UUID
    reminder_id: UUID
    branch_key: str
    sort_order: int
    label: str
    min_value: float | None
    max_value: float | None
    user_reply: str
    report_note: str

    model_config = _ORM_CONFIG


class ReminderCreate(BaseModel):
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)
    title: str = Field(min_length=MIN_NON_EMPTY_STR_LEN)
    kind: ReminderKind = DEFAULT_REMINDER_KIND
    remind_at: datetime | None = None
    deadline_at: datetime
    allow_manual_number: bool = DEFAULT_ALLOW_MANUAL_NUMBER
    repeat_mode: RepeatMode = DEFAULT_REPEAT_MODE
    repeat_until: datetime | None = None
    branches: list[BranchCreate] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_reminder(self) -> "ReminderCreate":
        if self.kind == REMINDER_KIND_REMINDER and len(self.branches) == 0:
            raise ValueError("branches must contain at least one item for reminder")
        if self.repeat_until is not None:
            anchor = self.remind_at or self.deadline_at
            if self.repeat_until < anchor:
                raise ValueError("repeat_until must not be earlier than start time")
        return self


class ReminderUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=MIN_NON_EMPTY_STR_LEN)
    recipient_telegram_id: int | None = None
    recipient_name: str | None = Field(default=None, min_length=MIN_NON_EMPTY_STR_LEN)
    kind: ReminderKind | None = None
    remind_at: datetime | None = None
    deadline_at: datetime | None = None
    allow_manual_number: bool | None = None
    repeat_mode: RepeatMode | None = None
    repeat_until: datetime | None = None
    branches: list[BranchCreate] | None = None

    @model_validator(mode="after")
    def validate_update(self) -> "ReminderUpdate":
        if (
            self.kind == REMINDER_KIND_REMINDER
            and self.branches is not None
            and len(self.branches) == 0
        ):
            raise ValueError("branches must contain at least one item for reminder")
        if self.repeat_until is not None:
            anchor = self.remind_at or self.deadline_at
            if anchor is not None and self.repeat_until < anchor:
                raise ValueError("repeat_until must not be earlier than start time")
        return self


class ReminderOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str
    title: str
    kind: ReminderKind = DEFAULT_REMINDER_KIND
    remind_at: datetime | None = None
    notified_at: datetime | None = None
    deadline_at: datetime
    allow_manual_number: bool
    repeat_mode: RepeatMode = DEFAULT_REPEAT_MODE
    repeat_until: datetime | None = None
    status: ReminderStatus
    selected_branch_id: str | None
    entered_value: float | None
    answered_at: datetime | None
    report_sent: bool
    created_at: datetime
    branches: list[BranchOut]

    model_config = _ORM_CONFIG


class AnswerPayload(BaseModel):
    recipient_telegram_id: int
    selected_branch_id: str | None = None
    entered_value: float | None = None
    complaints: str | None = None


class CronDispatchResult(BaseModel):
    expired_marked: int
    reports_sent: int
    report_failures: int
