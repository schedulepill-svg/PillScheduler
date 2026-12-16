from datetime import datetime
import hmac
import os

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import DAILY_REPEAT_STEP
from app.db import get_db
from app.models import ReminderModel
from app.schemas import CronDispatchResult
from app.security import normalize_dt, utcnow
from app.services.telegram import (
    format_owner_report,
    notify_owner_delivery_failed,
    notify_owner_expired,
    send_reminder_prompt,
    send_telegram_message,
)
from app.utils.dates import end_of_local_day_utc

router = APIRouter(prefix="/api/cron", tags=["cron"])


def _can_advance_daily(item: ReminderModel, next_remind_at: datetime) -> bool:
    if getattr(item, "repeat_mode", "once") != "daily":
        return False
    repeat_until = getattr(item, "repeat_until", None)
    if repeat_until is None:
        return True
    return normalize_dt(next_remind_at) <= end_of_local_day_utc(repeat_until)


def _authorize_cron(
    x_cron_secret: str | None,
    authorization: str | None,
) -> None:
    expected_secret = os.getenv("CRON_SECRET", "").strip()
    if not expected_secret:
        raise HTTPException(status_code=401, detail="Unauthorized cron request")

    bearer_token: str | None = None
    if authorization and authorization.lower().startswith("bearer "):
        bearer_token = authorization[7:].strip()

    provided = (x_cron_secret or bearer_token or "").strip()
    if not provided or not hmac.compare_digest(provided, expected_secret):
        raise HTTPException(status_code=401, detail="Unauthorized cron request")


@router.post("/dispatch", response_model=CronDispatchResult)
async def cron_dispatch(
    x_cron_secret: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> CronDispatchResult:
    _authorize_cron(x_cron_secret, authorization)

    now = utcnow()

    due_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(
            ReminderModel.status == "waiting",
            ReminderModel.notified_at.is_(None),
            ReminderModel.remind_at.is_not(None),
            ReminderModel.remind_at <= now,
        )
    )
    due_items = list((await db.execute(due_stmt)).scalars().all())
    due_processed = 0
    for item in due_items:
        kind = getattr(item, "kind", "reminder")
        repeat_until = getattr(item, "repeat_until", None)
        within_period = repeat_until is None or now <= end_of_local_day_utc(repeat_until)

        if not within_period:
            item.status = "expired" if kind != "schedule" else "answered"
            due_processed += 1
            continue

        if kind != "schedule" and normalize_dt(item.deadline_at) <= now:
            continue

        sent, err_desc = await send_reminder_prompt(item)
        if sent:
            if kind == "schedule" and _can_advance_daily(
                item, normalize_dt(item.remind_at or now) + DAILY_REPEAT_STEP
            ):
                base_remind = normalize_dt(item.remind_at or now)
                base_deadline = normalize_dt(item.deadline_at)
                item.remind_at = base_remind + DAILY_REPEAT_STEP
                item.deadline_at = base_deadline + DAILY_REPEAT_STEP
                item.notified_at = None
            else:
                item.notified_at = now
        else:
            await notify_owner_delivery_failed(item, err_desc)
            item.notified_at = now
        due_processed += 1

    if due_processed > 0:
        await db.commit()

    waiting_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(
            ReminderModel.status == "waiting",
            ReminderModel.deadline_at <= now,
        )
    )
    expired_items = list((await db.execute(waiting_stmt)).scalars().all())
    expired_marked = 0
    for item in expired_items:
        if getattr(item, "kind", "reminder") == "schedule":
            continue
        item.status = "expired"
        await notify_owner_expired(item)
        expired_marked += 1
    if expired_marked > 0:
        await db.commit()

    report_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(
            ReminderModel.status == "answered",
            ReminderModel.report_sent.is_(False),
        )
    )
    pending_reports = list((await db.execute(report_stmt)).scalars().all())

    reports_sent = 0
    report_failures = 0
    for item in pending_reports:
        sent = await send_telegram_message(item.owner_telegram_id, format_owner_report(item))
        if sent:
            item.report_sent = True
            reports_sent += 1
        else:
            report_failures += 1

    if reports_sent > 0:
        await db.commit()

    return CronDispatchResult(
        expired_marked=expired_marked,
        reports_sent=reports_sent,
        report_failures=report_failures,
    )
