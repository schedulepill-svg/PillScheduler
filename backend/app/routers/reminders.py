from datetime import datetime, time, timezone
import os
from typing import Any
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.models import ReminderBranchModel, ReminderModel
from app.schemas import AnswerPayload, ReminderCreate, ReminderOut, ReminderUpdate
from app.security import normalize_dt, utcnow, verify_telegram_user
from app.services.telegram import send_telegram_message

router = APIRouter(prefix="/api/reminders", tags=["reminders"])

DEFAULT_WEBAPP_URL = "https://pillscheduler.onrender.com"
DEFAULT_TIMEZONE = "Asia/Almaty"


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


def _normalize_repeat_until_end_of_day(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    tz = _resolve_local_timezone()
    local_dt = normalize_dt(dt).astimezone(timezone.utc).astimezone(tz)
    end_of_day_local = datetime.combine(local_dt.date(), time.max, tzinfo=tz)
    return end_of_day_local.astimezone(timezone.utc)


def _is_within_repeat_period(reminder: ReminderModel, check_dt: datetime) -> bool:
    repeat_until = getattr(reminder, "repeat_until", None)
    if repeat_until is None:
        return True
    return normalize_dt(check_dt) <= _normalize_repeat_until_end_of_day(repeat_until)  # type: ignore[arg-type]


async def _mark_expired_if_needed(db: AsyncSession, reminders: list[ReminderModel]) -> None:
    now = utcnow()
    changed = False
    for r in reminders:
        if r.status == "waiting" and normalize_dt(r.deadline_at) <= now:
            r.status = "expired"
            changed = True
    if changed:
        await db.commit()


def _resolve_webapp_url() -> str:
    raw = (os.getenv("WEBAPP_URL") or DEFAULT_WEBAPP_URL).strip()
    return raw.rstrip("/")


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


async def _send_reminder_prompt_with_reason(
    reminder: ReminderModel,
) -> tuple[bool, str | None]:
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


async def _notify_owner_about_failed_prompt(
    reminder: ReminderModel, err_desc: str | None
) -> None:
    if _is_no_permission_error(err_desc):
        reason = (
            "у получателя нет открытого диалога с ботом (/start) "
            "или бот заблокирован/не найден"
        )
    else:
        reason = f"ошибка доставки Telegram ({err_desc or 'неизвестная ошибка'})"

    msg = (
        f"⚠️ Не удалось отправить «{reminder.title}» "
        f"получателю {reminder.recipient_name} (ID: {reminder.recipient_telegram_id}).\n"
        f"Причина: {reason}."
    )
    await send_telegram_message(reminder.owner_telegram_id, msg)


def _has_numeric_conditions(reminder: ReminderModel) -> bool:
    return bool(reminder.allow_manual_number) or any(
        b.min_value is not None or b.max_value is not None for b in reminder.branches
    )


def _match_branch_by_value(
    branches: list[ReminderBranchModel], value: float
) -> ReminderBranchModel | None:
    for b in sorted(branches, key=lambda item: item.sort_order):
        min_ok = b.min_value is None or value >= b.min_value
        max_ok = b.max_value is None or value <= b.max_value
        if min_ok and max_ok:
            return b
    return None


def _build_owner_report(reminder: ReminderModel, complaints: str | None) -> str:
    chosen = next(
        (b for b in reminder.branches if str(b.id) == reminder.selected_branch_id),
        None,
    )

    lines = [
        f"PillScheduler — отметка: {reminder.title}",
        f"Контакт: {reminder.recipient_name} ({reminder.recipient_telegram_id})",
    ]

    if _has_numeric_conditions(reminder):
        if reminder.entered_value is not None:
            lines.append(f"Введённое значение: {reminder.entered_value}")
        if chosen:
            lines.append(f"Подтверждено по условию: {chosen.user_reply or chosen.label}")
    else:
        if chosen:
            lines.append(f"Статус: {chosen.label}")

    if complaints and complaints.strip():
        lines.append(f"Жалобы: {complaints.strip()}")

    return "\n".join(lines)


async def _load_reminder_with_branches(
    db: AsyncSession, reminder_id: UUID
) -> ReminderModel | None:
    stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.id == reminder_id)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


@router.get("/incoming", response_model=list[ReminderOut])
async def list_incoming_reminders(
    recipient_telegram_id: int = Query(...),
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReminderModel]:
    if tg_user_id is not None and tg_user_id != recipient_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.recipient_telegram_id == recipient_telegram_id)
        .order_by(ReminderModel.created_at.desc())
    )
    items = list((await db.execute(stmt)).scalars().all())
    await _mark_expired_if_needed(db, items)
    return items


@router.get("/owned", response_model=list[ReminderOut])
async def list_owned_reminders(
    owner_telegram_id: int = Query(...),
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReminderModel]:
    if tg_user_id is not None and tg_user_id != owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.owner_telegram_id == owner_telegram_id)
        .order_by(ReminderModel.created_at.desc())
    )
    items = list((await db.execute(stmt)).scalars().all())
    await _mark_expired_if_needed(db, items)
    return items


@router.post("", response_model=ReminderOut, status_code=201)
async def create_reminder(
    payload: ReminderCreate,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    if tg_user_id is not None and tg_user_id != payload.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    now = utcnow()
    raw_remind_at = getattr(payload, "remind_at", None)
    remind_at_dt = normalize_dt(raw_remind_at) if raw_remind_at is not None else now
    deadline_dt = normalize_dt(payload.deadline_at)
    if deadline_dt <= remind_at_dt:
        raise HTTPException(
            status_code=400, detail="deadline_at must be later than remind_at"
        )

    kind = getattr(payload, "kind", "reminder")
    if kind not in ("reminder", "schedule"):
        kind = "reminder"

    raw_repeat = getattr(payload, "repeat_mode", "once")
    repeat_mode = raw_repeat if raw_repeat in ("once", "daily") else "once"
    repeat_until_dt = _normalize_repeat_until_end_of_day(getattr(payload, "repeat_until", None))

    reminder_id = uuid4()
    reminder = ReminderModel(
        id=reminder_id,
        owner_telegram_id=payload.owner_telegram_id,
        recipient_telegram_id=payload.recipient_telegram_id,
        recipient_name=payload.recipient_name.strip(),
        title=payload.title.strip(),
        remind_at=remind_at_dt,
        notified_at=None,
        deadline_at=deadline_dt,
        allow_manual_number=False if kind == "schedule" else payload.allow_manual_number,
        status="waiting",
        selected_branch_id=None,
        entered_value=None,
        answered_at=None,
        report_sent=False,
        created_at=now,
    )
    if hasattr(reminder, "kind"):
        setattr(reminder, "kind", kind)
    if hasattr(reminder, "repeat_mode"):
        setattr(reminder, "repeat_mode", repeat_mode)
    if hasattr(reminder, "repeat_until"):
        setattr(reminder, "repeat_until", repeat_until_dt)
    db.add(reminder)

    branches_source = [] if kind == "schedule" else payload.branches
    for idx, b in enumerate(branches_source):
        branch = ReminderBranchModel(
            id=uuid4(),
            reminder_id=reminder_id,
            branch_key=b.branch_key.strip(),
            sort_order=b.sort_order if b.sort_order is not None else idx,
            label=b.label.strip(),
            min_value=b.min_value,
            max_value=b.max_value,
            user_reply=b.user_reply.strip() or "Ответ принят.",
            report_note=b.report_note.strip() or b.label.strip(),
        )
        db.add(branch)

    await db.commit()
    created = await _load_reminder_with_branches(db, reminder_id)
    assert created is not None

    if remind_at_dt <= now and _is_within_repeat_period(created, now):
        sent, err_desc = await _send_reminder_prompt_with_reason(created)
        if sent:
            created.notified_at = utcnow()
        else:
            await _notify_owner_about_failed_prompt(created, err_desc)
            created.notified_at = utcnow()
        await db.commit()
        created = await _load_reminder_with_branches(db, reminder_id)
        assert created is not None

    return created


@router.patch("/{reminder_id}", response_model=ReminderOut)
async def update_reminder(
    reminder_id: UUID,
    payload: ReminderUpdate,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    reminder = await _load_reminder_with_branches(db, reminder_id)
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if tg_user_id is not None and tg_user_id != reminder.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    if payload.title is not None:
        reminder.title = payload.title.strip()
    if payload.recipient_telegram_id is not None:
        reminder.recipient_telegram_id = payload.recipient_telegram_id
    if payload.recipient_name is not None:
        reminder.recipient_name = payload.recipient_name.strip()

    new_kind = payload.kind if payload.kind is not None else getattr(reminder, "kind", "reminder")
    if hasattr(reminder, "kind"):
        setattr(reminder, "kind", new_kind)

    new_remind_at = (
        normalize_dt(payload.remind_at)
        if payload.remind_at is not None
        else normalize_dt(reminder.remind_at or reminder.created_at)
    )
    new_deadline_at = (
        normalize_dt(payload.deadline_at)
        if payload.deadline_at is not None
        else normalize_dt(reminder.deadline_at)
    )
    if new_deadline_at <= new_remind_at:
        raise HTTPException(
            status_code=400, detail="deadline_at must be later than remind_at"
        )

    reminder.remind_at = new_remind_at
    reminder.deadline_at = new_deadline_at

    if payload.allow_manual_number is not None:
        reminder.allow_manual_number = False if new_kind == "schedule" else payload.allow_manual_number
    elif new_kind == "schedule":
        reminder.allow_manual_number = False

    if payload.repeat_mode is not None and hasattr(reminder, "repeat_mode"):
        setattr(reminder, "repeat_mode", payload.repeat_mode)

    if payload.repeat_until is not None or "repeat_until" in payload.model_fields_set:
        if hasattr(reminder, "repeat_until"):
            setattr(
                reminder,
                "repeat_until",
                _normalize_repeat_until_end_of_day(payload.repeat_until),
            )

    if new_kind == "schedule":
        reminder.branches.clear()
    elif payload.branches is not None:
        reminder.branches.clear()
        for idx, b in enumerate(payload.branches):
            reminder.branches.append(
                ReminderBranchModel(
                    id=uuid4(),
                    reminder_id=reminder.id,
                    branch_key=b.branch_key.strip(),
                    sort_order=b.sort_order if b.sort_order is not None else idx,
                    label=b.label.strip(),
                    min_value=b.min_value,
                    max_value=b.max_value,
                    user_reply=b.user_reply.strip() or "Ответ принят.",
                    report_note=b.report_note.strip() or b.label.strip(),
                )
            )

    if reminder.status in ("expired", "cancelled") and new_deadline_at > utcnow():
        reminder.status = "waiting"
        reminder.notified_at = None

    await db.commit()
    updated = await _load_reminder_with_branches(db, reminder_id)
    assert updated is not None
    return updated


@router.post("/{reminder_id}/cancel", response_model=ReminderOut)
async def cancel_reminder(
    reminder_id: UUID,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    reminder = await _load_reminder_with_branches(db, reminder_id)
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if tg_user_id is not None and tg_user_id != reminder.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    reminder.status = "cancelled"
    await db.commit()
    updated = await _load_reminder_with_branches(db, reminder_id)
    assert updated is not None
    return updated


@router.delete("/{reminder_id}", status_code=204)
async def delete_reminder(
    reminder_id: UUID,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    reminder = await _load_reminder_with_branches(db, reminder_id)
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if tg_user_id is not None and tg_user_id != reminder.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    await db.delete(reminder)
    await db.commit()


@router.post("/{reminder_id}/answer", response_model=ReminderOut)
async def answer_reminder(
    reminder_id: UUID,
    payload: AnswerPayload,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    reminder = await _load_reminder_with_branches(db, reminder_id)
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if tg_user_id is not None and tg_user_id != payload.recipient_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    if reminder.recipient_telegram_id != payload.recipient_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden for this recipient")

    if getattr(reminder, "kind", "reminder") == "schedule":
        raise HTTPException(
            status_code=400, detail="Schedule items are view-only and do not require action"
        )

    now = utcnow()
    if reminder.status == "waiting" and normalize_dt(reminder.deadline_at) <= now:
        reminder.status = "expired"
        await db.commit()
        raise HTTPException(status_code=409, detail="Reminder deadline has expired")

    if reminder.status != "waiting":
        raise HTTPException(
            status_code=409, detail=f"Reminder status is already '{reminder.status}'"
        )

    chosen_branch: ReminderBranchModel | None = None
    if payload.selected_branch_id:
        for b in reminder.branches:
            if (
                str(b.id) == payload.selected_branch_id
                or b.branch_key == payload.selected_branch_id
            ):
                chosen_branch = b
                break
        if not chosen_branch:
            raise HTTPException(
                status_code=400, detail="Selected branch does not belong to reminder"
            )

    if chosen_branch is None and payload.entered_value is not None:
        chosen_branch = _match_branch_by_value(reminder.branches, payload.entered_value)

    if payload.entered_value is not None:
        if (
            chosen_branch
            and chosen_branch.min_value is not None
            and payload.entered_value < chosen_branch.min_value
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Value must be greater than or equal to {chosen_branch.min_value}",
            )
        if (
            chosen_branch
            and chosen_branch.max_value is not None
            and payload.entered_value > chosen_branch.max_value
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Value must be less than or equal to {chosen_branch.max_value}",
            )

    reminder.selected_branch_id = (
        str(chosen_branch.id) if chosen_branch else payload.selected_branch_id
    )
    reminder.entered_value = payload.entered_value
    reminder.answered_at = now
    reminder.status = "answered"

    complaints = getattr(payload, "complaints", None)
    report_text = _build_owner_report(reminder, complaints)
    sent = await send_telegram_message(reminder.owner_telegram_id, report_text)
    if sent:
        reminder.report_sent = True

    await db.commit()
    updated = await _load_reminder_with_branches(db, reminder_id)
    assert updated is not None
    return updated
