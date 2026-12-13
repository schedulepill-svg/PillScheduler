from datetime import datetime
from pydantic import BaseModel, Field


class ContactCreateIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)
    recipient_telegram_id: int = Field(gt=0)


class BranchDraftIn(BaseModel):
    branch_key: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=120)
    min_value: float | None = None
    max_value: float | None = None
    user_reply: str = ""
    report_note: str = ""


class ReminderCreateIn(BaseModel):
    recipient_telegram_id: int = Field(gt=0)
    recipient_name: str = Field(min_length=1, max_length=120)
    title: str = Field(min_length=1, max_length=250)
    deadline_at: datetime
    allow_manual_number: bool = False
    branches: list[BranchDraftIn] = Field(default_factory=list)


class ReminderRespondIn(BaseModel):
    branch_key: str | None = None
    number_value: float | None = None
