import hmac
import os

from fastapi import APIRouter, Depends, Header, HTTPException
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.models import ReminderModel
from app.schemas import CronDispatchResult
from app.security import normalize_dt, utcnow
from app.services.telegram import format_owner_report, send_telegram_message

router = APIRouter(prefix="/api/cron", tags=["cron"])

DEFAULT_WEBAPP_URL = "https://pillscheduler.onrender.com"


def _resolve_webapp_url() -> str:
    raw = (os.getenv("WEBAPP_URL") or DEFAULT_WEBAPP_URL).strip()
    return raw.rstrip("/")


async def _send_due_prompt(reminder: ReminderModel) -> bool:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False

    webapp_url = _resolve_webapp_url()
    sep = "&" if "?" in webapp_url else "?"
    target_url = f"{webapp_url}{sep}reminder_id={reminder.id}"

    reply_markup = {
        "inline_keyboard": [
            [{"text": "Отметить действие", "web_app": {"url": target_url}}]
        ]
    }
    deadline_str = normalize_dt(reminder.deadline_at).strftime("%d.%m.%Y %H:%M UTC")
    text = (
        f"Напоминание: {reminder.title}\n"
        f"Отметьте выполнение до {deadline_str}"
    )

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                json={
                    "chat_id": reminder.recipient_telegram_id,
                    "text": text,
                    "reply_markup": reply_markup,
                },
            )
            return resp.status_code == 200
    except httpx.HTTPError:
        return False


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

    # 1. Отправляем отложенные напоминания, у которых наступило время remind_at
    due_stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(
            ReminderModel.status == "waiting",
            ReminderModel.notified_at.is_(None),
            ReminderModel.remind_at.is_not(None),
            ReminderModel.remind_at <= now,
            ReminderModel.deadline_at > now,
        )
    )
    due_items = list((await db.execute(due_stmt)).scalars().all())
    due_notified = 0
    for item in due_items:
        if await _send_due_prompt(item):
            item.notified_at = now
            due_notified += 1
    if due_notified > 0:
        await db.commit()

    # 2. Переводим в expired просроченные по deadline_at напоминания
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

    # 3. Досылаем неотправленные отчёты владельцу по отвеченным напоминаниям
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
        expired_marked=len(expired_items),
        reports_sent=reports_sent,
        report_failures=report_failures,
    )
