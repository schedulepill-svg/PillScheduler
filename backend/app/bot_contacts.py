from __future__ import annotations

import logging
import os
import re
from uuid import uuid4

from aiogram import F, Router
from aiogram.filters import CommandStart
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
import httpx

from app.config import (
    ACCEPT_INVITE_CALLBACK_PREFIX,
    BOT_API_MAX_RETRIES,
    BOT_API_RETRY_STATUS_CODES,
    BOT_API_TIMEOUT_SECONDS,
    BOT_NETWORK_ERROR_MESSAGE,
    BOT_READY_MESSAGE,
    DEFAULT_API_BASE_URL,
    INVITE_ACCEPT_API_PATH,
    INVITE_SAVE_API_PATH,
    INVITE_TOKEN_PREFIX,
    SAVE_CONTACT_CALLBACK_PREFIX,
    TELEGRAM_CALLBACK_DATA_MAX_BYTES,
)

router = Router()
logger = logging.getLogger(__name__)

API_BASE_URL = (
    os.getenv("PILLSCHEDULER_API_URL")
    or os.getenv("API_BASE_URL")
    or DEFAULT_API_BASE_URL
).strip().rstrip("/")


def _format_user_name(source: Message | CallbackQuery) -> str:
    user = source.from_user
    if not user:
        return "Пользователь"
    full = " ".join(part for part in [user.first_name, user.last_name] if part).strip()
    if full:
        return full
    if user.username:
        return f"@{user.username}"
    return f"TG {user.id}"


def _extract_error_detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict) and data.get("detail"):
            return str(data["detail"])
    except Exception:
        pass
    return f"HTTP {resp.status_code}"


async def _post_api_with_retry(path: str, payload: dict[str, object]) -> httpx.Response:
    headers: dict[str, str] = {"Idempotency-Key": uuid4().hex}
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if bot_token:
        headers["X-Bot-Token"] = bot_token

    url = f"{API_BASE_URL}{path}"
    async with httpx.AsyncClient(timeout=BOT_API_TIMEOUT_SECONDS) as client:
        for attempt in range(BOT_API_MAX_RETRIES + 1):
            try:
                resp = await client.post(url, json=payload, headers=headers)
                if (
                    resp.status_code in BOT_API_RETRY_STATUS_CODES
                    and attempt < BOT_API_MAX_RETRIES
                ):
                    continue
                return resp
            except httpx.HTTPError:
                if attempt < BOT_API_MAX_RETRIES:
                    continue
                raise
    raise httpx.HTTPError("Request failed")


async def _call_api_or_notify_network_error(
    callback: CallbackQuery,
    path: str,
    payload: dict[str, object],
    alert_network_error: str,
    log_context: str,
) -> httpx.Response | None:
    try:
        return await _post_api_with_retry(path, payload)
    except httpx.HTTPError as exc:
        logger.warning("%s: %s", log_context, type(exc).__name__)
        await callback.answer(alert_network_error, show_alert=True)
        if callback.message:
            await callback.message.answer(BOT_NETWORK_ERROR_MESSAGE)
        return None


@router.message(CommandStart(deep_link=False))
async def start_plain(message: Message) -> None:
    await message.answer(BOT_READY_MESSAGE)


@router.message(CommandStart(deep_link=True))
async def start_with_invite(message: Message) -> None:
    if not message.from_user or not message.text:
        return
    parts = message.text.split(maxsplit=1)
    payload = parts[1].strip() if len(parts) > 1 else ""
    if not payload.startswith(INVITE_TOKEN_PREFIX):
        await message.answer(BOT_READY_MESSAGE)
        return

    token = payload[len(INVITE_TOKEN_PREFIX) :].strip()
    if not token:
        await message.answer("Некорректная ссылка приглашения.")
        return

    callback_data = f"{ACCEPT_INVITE_CALLBACK_PREFIX}{token}"
    if len(callback_data.encode("utf-8")) > TELEGRAM_CALLBACK_DATA_MAX_BYTES:
        await message.answer("Некорректный формат токена приглашения.")
        return

    logger.info("Invite deep-link received from user_id=%s", message.from_user.id)
    kb = InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text="Подтвердить контакт", callback_data=callback_data)]
        ]
    )
    await message.answer(
        "Вас пригласили добавить контакт в PillScheduler. Нажмите кнопку ниже, чтобы отправить свои данные:",
        reply_markup=kb,
    )


@router.callback_query(F.data.startswith(ACCEPT_INVITE_CALLBACK_PREFIX))
async def on_accept_invite(callback: CallbackQuery) -> None:
    if not callback.from_user or not callback.data:
        return

    _, token = callback.data.split(":", maxsplit=1)
    token = token.strip()
    if not token:
        await callback.answer("Некорректный токен", show_alert=True)
        return

    respondent_name = _format_user_name(callback)
    resp = await _call_api_or_notify_network_error(
        callback=callback,
        path=INVITE_ACCEPT_API_PATH,
        payload={
            "token": token,
            "respondent_telegram_id": int(callback.from_user.id),
            "respondent_name": respondent_name,
        },
        alert_network_error="Ошибка сети",
        log_context="Failed to accept invite via API",
    )
    if resp is None:
        return

    if resp.status_code in (200, 201):
        logger.info("Invite accepted by respondent_id=%s", callback.from_user.id)
        await callback.answer("Данные отправлены")
        if callback.message:
            await callback.message.edit_text(
                "Готово! Ваши данные отправлены пригласившему пользователю.",
                reply_markup=None,
            )
    else:
        detail = _extract_error_detail(resp)
        logger.warning("Accept invite failed: status=%s detail=%s", resp.status_code, detail)
        await callback.answer("Не удалось принять приглашение", show_alert=True)
        if callback.message:
            await callback.message.edit_text(
                f"Приглашение не принято: {detail}.",
                reply_markup=None,
            )


@router.callback_query(F.data.startswith(SAVE_CONTACT_CALLBACK_PREFIX))
async def on_save_contact_clicked(callback: CallbackQuery) -> None:
    if not callback.from_user or not callback.data or not callback.message or not callback.message.text:
        return

    parts = callback.data.split(":", maxsplit=2)
    if len(parts) != 3:
        await callback.answer("Некорректные данные кнопки", show_alert=True)
        return

    try:
        owner_id = int(parts[1])
        recipient_id = int(parts[2])
    except ValueError:
        await callback.answer("Некорректные ID в кнопке", show_alert=True)
        return

    if int(callback.from_user.id) != owner_id:
        await callback.answer("Эта кнопка только для владельца контактов", show_alert=True)
        return

    name_match = re.search(r"^Имя:\s*(.+)$", callback.message.text, flags=re.MULTILINE)
    display_name = name_match.group(1).strip() if name_match else f"TG {recipient_id}"

    resp = await _call_api_or_notify_network_error(
        callback=callback,
        path=INVITE_SAVE_API_PATH,
        payload={
            "owner_telegram_id": owner_id,
            "recipient_telegram_id": recipient_id,
            "display_name": display_name,
        },
        alert_network_error="Ошибка сохранения",
        log_context="Failed to save contact via API",
    )
    if resp is None:
        return

    if resp.status_code not in (200, 201):
        detail = _extract_error_detail(resp)
        logger.warning("Save contact API returned %s: %s", resp.status_code, detail)
        await callback.answer(f"Ошибка: {detail}", show_alert=True)
        return

    logger.info("Contact saved: owner_id=%s recipient_id=%s", owner_id, recipient_id)
    await callback.answer("Сохранено в контакты")
    await callback.message.edit_text(
        f"{callback.message.text}\n\n✅ Сохранено в ваши контакты.",
        reply_markup=None,
    )
