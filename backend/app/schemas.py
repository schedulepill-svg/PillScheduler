from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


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
    token: str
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
    deadline_at: datetime
    allow_manual_number: bool = False
    branches: list[BranchCreate] = Field(min_length=1)


class ReminderOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str
    title: str
    deadline_at: datetime
    allow_manual_number: bool
    status: Literal["waiting", "answered", "expired"]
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


class CronDispatchResult(BaseModel):
    expired_marked: int
    reports_sent: int
    report_failures: int
