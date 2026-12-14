import hmac
import os

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.models import ReminderModel
from app.schemas import CronDispatchResult
from app.security import utcnow
from app.services.telegram import format_owner_report, send_telegram_message

router = APIRouter(tags=["cron"])


@router.get("/health")
async def health(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    await db.execute(select(1))
    return {"status": "ok"}


@router.post("/api/cron/dispatch", response_model=CronDispatchResult)
async def cron_dispatch(
    x_cron_secret: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> CronDispatchResult:
    expected_secret = os.getenv("CRON_SECRET", "").strip()
    if not expected_secret or not x_cron_secret or not hmac.compare_digest(x_cron_secret, expected_secret):
        raise HTTPException(status_code=401, detail="Unauthorized cron request")

    now = utcnow()

    waiting_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.status == "waiting", ReminderModel.deadline_at <= now)
    )
    expired_items = list((await db.execute(waiting_stmt)).scalars().all())
    for item in expired_items:
        item.status = "expired"
    if expired_items:
        await db.commit()

    report_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.status != "waiting", ReminderModel.report_sent.is_(False))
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
        expired_marked=len(expired_items),
        reports_sent=reports_sent,
        report_failures=report_failures,
    )
