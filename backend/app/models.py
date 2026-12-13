from datetime import datetime
from pydantic import BaseModel, Field


class BranchIn(BaseModel):
    branch_key: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=120)
    min_value: float | None = None
    max_value: float | None = None
    user_reply: str = Field(min_length=1, max_length=1000)
    report_note: str = Field(min_length=1, max_length=1000)


class ContactCreateIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    recipient_telegram_id: int


class ReminderCreateIn(BaseModel):
    recipient_telegram_id: int
    recipient_name: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=500)
    deadline_at: datetime
    allow_manual_number: bool = False
    branches: list[BranchIn] = Field(min_length=1, max_length=10)


class ReminderRespondIn(BaseModel):
    branch_key: str | None = None
    number_value: float | None = None
