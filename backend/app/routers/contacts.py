from datetime import timedelta
import logging
import os
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import ContactInviteModel, ContactModel
from app.schemas import ContactOut, InviteAcceptPayload, InviteCreateOut, InviteSaveContactPayload
from app.security import normalize_dt, utcnow, verify_telegram_user

router = APIRouter(prefix="/api/contacts", tags=["contacts"])
logger = logging.getLogger(__name__)


def _get_bot_credentials() -> tuple[str, str]:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")

    bot_username = os.getenv("BOT_USERNAME", "").strip().lstrip("@")
    if not bot_username:
        raise HTTPException(status_code=500, detail="BOT_USERNAME is not configured")

    return bot_token, bot_username


async def _post_telegram_message(
    bot_token: str,
    chat_id: int,
    text: str,
    reply_markup: dict[str, Any] | None = None,
    error_detail: str = "Failed to send Telegram message",
) -> None:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "text": text,
    }
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code != 200:
                logger.warning(
                    "Telegram sendMessage failed: chat_id=%s status=%s body=%s",
                    chat_id,
                    resp.status_code,
                    resp.text[:300],
                )
                raise HTTPException(status_code=502, detail=error_detail)
    except httpx.HTTPError as exc:
        logger.warning("Telegram HTTP error: chat_id=%s error=%s", chat_id, type(exc).__name__)
        raise HTTPException(status_code=502, detail=error_detail) from exc


@router.get("", response_model=list[ContactOut])
async def list_contacts(
    owner_telegram_id: int = Query(...),
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> list[ContactModel]:
    if tg_user_id is not None and tg_user_id != owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    stmt = (
        select(ContactModel)
        .where(ContactModel.owner_telegram_id == owner_telegram_id)
        .order_by(ContactModel.created_at.desc())
    )
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post("/invites", response_model=InviteCreateOut, status_code=201)
async def create_contact_invite(
    owner_telegram_id: int = Query(...),
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> InviteCreateOut:
    if tg_user_id is not None and tg_user_id != owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    bot_token, bot_username = _get_bot_credentials()

    now = utcnow()
    expires_at = now + timedelta(days=7)
    token = uuid4().hex
    invite_url = f"https://t.me/{bot_username}?start=invite_{token}"

    invite = ContactInviteModel(
        token=token,
        owner_telegram_id=owner_telegram_id,
        created_at=now,
        expires_at=expires_at,
        used_at=None,
    )
    db.add(invite)
    await db.commit()

    message_text = (
        "Приглашение в PillScheduler.\n"
        "Перейдите по ссылке и нажмите «Подтвердить контакт»:\n"
        f"{invite_url}"
    )
    reply_markup = {
        "inline_keyboard": [
            [{"text": "Открыть приглашение", "url": invite_url}]
        ]
    }

    await _post_telegram_message(
        bot_token=bot_token,
        chat_id=owner_telegram_id,
        text=message_text,
        reply_markup=reply_markup,
        error_detail="Failed to send invite link message to owner",
    )

    return InviteCreateOut(
        token=token,
        invite_url=invite_url,
        expires_at=expires_at,
    )


@router.post("/invites/accept", status_code=200)
async def accept_contact_invite(
    payload: InviteAcceptPayload,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    if tg_user_id is not None and tg_user_id != payload.respondent_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    clean_token = payload.token.strip()
    if clean_token.startswith("invite_"):
        clean_token = clean_token[len("invite_") :]

    stmt = (
        select(ContactInviteModel)
        .where(ContactInviteModel.token == clean_token)
        .with_for_update()
    )
    invite = (await db.execute(stmt)).scalar_one_or_none()
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")

    if invite.owner_telegram_id == payload.respondent_telegram_id:
        raise HTTPException(status_code=400, detail="Cannot accept own invite")

    now = utcnow()
    if normalize_dt(invite.expires_at) <= now:
        raise HTTPException(status_code=410, detail="Invite expired")

    if invite.used_at is not None:
        raise HTTPException(status_code=409, detail="Invite already used")

    bot_token, _ = _get_bot_credentials()

    clean_name = payload.respondent_name.strip() or "Без имени"
    callback_data = f"save_c:{invite.owner_telegram_id}:{payload.respondent_telegram_id}"
    if len(callback_data.encode("utf-8")) > 64:
        raise HTTPException(status_code=400, detail="Callback data exceeds Telegram limit")

    text = (
        "Новый отклик на приглашение в PillScheduler:\n"
        f"Имя: {clean_name}\n"
        f"Telegram ID: {payload.respondent_telegram_id}"
    )
    reply_markup = {
        "inline_keyboard": [
            [{"text": "Сохранить в контакты", "callback_data": callback_data}]
        ]
    }

    await _post_telegram_message(
        bot_token=bot_token,
        chat_id=invite.owner_telegram_id,
        text=text,
        reply_markup=reply_markup,
        error_detail="Failed to send Telegram message to owner",
    )

    invite.used_at = now
    await db.commit()

    return {"status": "sent_to_owner"}


@router.post("/invites/save", response_model=ContactOut, status_code=201)
async def save_contact_from_invite(
    payload: InviteSaveContactPayload,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ContactModel:
    if tg_user_id is not None and tg_user_id != payload.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    if payload.owner_telegram_id == payload.recipient_telegram_id:
        raise HTTPException(status_code=400, detail="Cannot save self as contact")

    clean_name = payload.display_name.strip() or "Без имени"
    stmt = select(ContactModel).where(
        ContactModel.owner_telegram_id == payload.owner_telegram_id,
        ContactModel.recipient_telegram_id == payload.recipient_telegram_id,
    )
    existing = (await db.execute(stmt)).scalar_one_or_none()
    if existing:
        existing.display_name = clean_name
        await db.commit()
        await db.refresh(existing)
        return existing

    contact = ContactModel(
        id=uuid4(),
        owner_telegram_id=payload.owner_telegram_id,
        display_name=clean_name,
        recipient_telegram_id=payload.recipient_telegram_id,
        created_at=utcnow(),
    )
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return contact
