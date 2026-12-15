from datetime import datetime, time, timedelta, timezone
import hmac
import os
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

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
DEFAULT_TIMEZONE = "Asia/Almaty"


def _resolve_webapp_url() -> str:
    raw = (os.getenv("WEBAPP_URL") or DEFAULT_WEBAPP_URL).strip()
    return raw.rstrip("/")


def _resolve_local_timezone() -> ZoneInfo:
    raw_tz = (os.getenv("LOCAL_TIMEZONE") or os.getenv("APP_TIMEZONE") or DEFAULT_TIMEZONE).strip()
    try:
        return ZoneInfo(raw_tz)
    except ZoneInfoNotFoundError:
        return ZoneInfo(DEFAULT_TIMEZONE)


def _format_local_datetime(dt: datetime) -> str:
    aware_utc = normalize_dt(dt).astimezone(timezone.utc)
    local_dt = aware_utc.astimezone(_resolve_local_timezone())
    return local_dt.strftime("%d.%m.%Y %H:%M")


def _format_local_date(dt: datetime) -> str:
    aware_utc = normalize_dt(dt).astimezone(timezone.utc)
    local_dt = aware_utc.astimezone(_resolve_local_timezone())
    return local_dt.strftime("%d.%m.%Y")


def _repeat_until_end_of_day_utc(dt: datetime) -> datetime:
    tz = _resolve_local_timezone()
    local_dt = normalize_dt(dt).astimezone(timezone.utc).astimezone(tz)
    end_of_day_local = datetime.combine(local_dt.date(), time.max, tzinfo=tz)
    return end_of_day_local.astimezone(timezone.utc)


def _can_advance_daily(item: ReminderModel, next_remind_at: datetime) -> bool:
    if getattr(item, "repeat_mode", "once") != "daily":
        return False
    repeat_until = getattr(item, "repeat_until", None)
    if repeat_until is None:
        return True
    return normalize_dt(next_remind_at) <= _repeat_until_end_of_day_utc(repeat_until)


def _is_no_permission_error(err_desc: str | None) -> bool:
    if not err_desc:
        return False
    lowered = err_desc.lower()
    return (
        "initiate conversation" in lowered
        or "blocked by the user" in lowered
        or "bot was blocked" in lowered
        or "chat not found" in lowered
        or "user is deactivated" in lowered
    )


async def _send_due_prompt(reminder: ReminderModel) -> tuple[bool, str | None]:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False, "BOT_TOKEN is not configured"

    kind = getattr(reminder, "kind", "reminder")
    repeat_mode = getattr(reminder, "repeat_mode", "once")
    repeat_until = getattr(reminder, "repeat_until", None)

    period_line = ""
    if repeat_until is not None:
        period_line = f"\nПовторять до {_format_local_date(repeat_until)} включительно"

    if kind == "schedule":
        freq_text = "ежедневно" if repeat_mode == "daily" else "разово"
        text = (
            f"График приёма ({freq_text}): {reminder.title}\n"
            f"Время: {_format_local_datetime(reminder.remind_at or reminder.deadline_at)}"
            f"{period_line}\n"
            f"Подтверждение действия не требуется — только просмотр."
        )
        payload: dict[str, Any] = {
            "chat_id": reminder.recipient_telegram_id,
            "text": text,
        }
    else:
        webapp_url = _resolve_webapp_url()
        sep = "&" if "?" in webapp_url else "?"
        target_url = f"{webapp_url}{sep}reminder_id={reminder.id}"

        reply_markup: dict[str, Any] = {
            "inline_keyboard": [
                [{"text": "Открыть", "web_app": {"url": target_url}}]
            ]
        }
        deadline_str = _format_local_datetime(reminder.deadline_at)
        text = (
            f"Напоминание: {reminder.title}\n"
            f"Отметьте выполнение до {deadline_str}{period_line}"
        )
        payload = {
            "chat_id": reminder.recipient_telegram_id,
            "text": text,
            "reply_markup": reply_markup,
        }

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code == 200:
                return True, None
            try:
                err_desc = resp.json().get("description", f"HTTP {resp.status_code}")
            except Exception:
                err_desc = f"HTTP {resp.status_code}"
            return False, str(err_desc)
    except httpx.HTTPError as exc:
        return False, str(exc)


async def _notify_owner_delivery_failed(reminder: ReminderModel, err_desc: str | None) -> None:
    if _is_no_permission_error(err_desc):
        reason = "у получателя нет открытого диалога с ботом (/start) или бот заблокирован/не найден"
    else:
        reason = f"ошибка доставки Telegram ({err_desc or 'неизвестная ошибка'})"

    msg = (
        f"⚠️ Не удалось отправить «{reminder.title}» "
        f"получателю {reminder.recipient_name} (ID: {reminder.recipient_telegram_id}).\n"
        f"Причина: {reason}."
    )
    await send_telegram_message(reminder.owner_telegram_id, msg)


async def _notify_owner_expired(reminder: ReminderModel) -> None:
    deadline_str = _format_local_datetime(reminder.deadline_at)
    msg = (
        f"⏰ Дедлайн прошёл — задание не выполнено: «{reminder.title}»\n"
        f"Получатель: {reminder.recipient_name} ({reminder.recipient_telegram_id})\n"
        f"Дедлайн был: {deadline_str}"
    )
    await send_telegram_message(reminder.owner_telegram_id, msg)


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
        within_period = repeat_until is None or now <= _repeat_until_end_of_day_utc(repeat_until)

        if not within_period:
            item.status = "expired" if kind != "schedule" else "answered"
            due_processed += 1
            continue

        if kind != "schedule" and normalize_dt(item.deadline_at) <= now:
            continue

        sent, err_desc = await _send_due_prompt(item)
        if sent:
            if kind == "schedule" and _can_advance_daily(
                item, normalize_dt(item.remind_at or now) + timedelta(days=1)
            ):
                base_remind = normalize_dt(item.remind_at or now)
                base_deadline = normalize_dt(item.deadline_at)
                item.remind_at = base_remind + timedelta(days=1)
                item.deadline_at = base_deadline + timedelta(days=1)
                item.notified_at = None
            else:
                item.notified_at = now
        else:
            await _notify_owner_delivery_failed(item, err_desc)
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
        await _notify_owner_expired(item)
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
