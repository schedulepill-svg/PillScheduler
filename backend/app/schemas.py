from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator


class ContactOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    display_name: str
    recipient_telegram_id: int
    created_at: datetime

    model_config = {"from_attributes": True}


class InviteCreateOut(BaseModel):
    token: str
    invite_url: str
    expires_at: datetime


class InviteAcceptPayload(BaseModel):
    token: str = Field(min_length=1)
    respondent_telegram_id: int
    respondent_name: str = Field(min_length=1)


class InviteSaveContactPayload(BaseModel):
    owner_telegram_id: int
    recipient_telegram_id: int
    display_name: str = Field(min_length=1)


class BranchCreate(BaseModel):
    branch_key: str = Field(min_length=1)
    sort_order: int = 0
    label: str = Field(min_length=1)
    min_value: float | None = None
    max_value: float | None = None
    user_reply: str = "Ответ принят."
    report_note: str = ""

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

    model_config = {"from_attributes": True}


class ReminderCreate(BaseModel):
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str = Field(min_length=1)
    title: str = Field(min_length=1)
    kind: Literal["reminder", "schedule"] = "reminder"
    remind_at: datetime | None = None
    deadline_at: datetime
    allow_manual_number: bool = False
    repeat_mode: Literal["once", "daily"] = "once"
    repeat_until: datetime | None = None
    branches: list[BranchCreate] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_reminder(self) -> "ReminderCreate":
        if self.kind == "reminder" and len(self.branches) == 0:
            raise ValueError("branches must contain at least one item for reminder")
        if self.repeat_until is not None:
            anchor = self.remind_at or self.deadline_at
            if self.repeat_until < anchor:
                raise ValueError("repeat_until must not be earlier than start time")
        return self


class ReminderUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1)
    recipient_telegram_id: int | None = None
    recipient_name: str | None = Field(default=None, min_length=1)
    kind: Literal["reminder", "schedule"] | None = None
    remind_at: datetime | None = None
    deadline_at: datetime | None = None
    allow_manual_number: bool | None = None
    repeat_mode: Literal["once", "daily"] | None = None
    repeat_until: datetime | None = None
    branches: list[BranchCreate] | None = None


class ReminderOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str
    title: str
    kind: Literal["reminder", "schedule"] = "reminder"
    remind_at: datetime | None = None
    notified_at: datetime | None = None
    deadline_at: datetime
    allow_manual_number: bool
    repeat_mode: Literal["once", "daily"] = "once"
    repeat_until: datetime | None = None
    status: Literal["waiting", "answered", "expired", "cancelled"]
    selected_branch_id: str | None
    entered_value: float | None
    answered_at: datetime | None
    report_sent: bool
    created_at: datetime
    branches: list[BranchOut]

    model_config = {"from_attributes": True}


class AnswerPayload(BaseModel):
    recipient_telegram_id: int
    selected_branch_id: str | None = None
    entered_value: float | None = None
    complaints: str | None = None


class CronDispatchResult(BaseModel):
    expired_marked: int
    reports_sent: int
    report_failures: int
