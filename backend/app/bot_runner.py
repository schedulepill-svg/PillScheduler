from __future__ import annotations

import asyncio
import logging
import os

from aiogram import Bot, Dispatcher
from app.bot_contacts import router as contacts_router


async def main() -> None:
    os.environ.setdefault("LOCAL_TIMEZONE", "Asia/Almaty")

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        raise RuntimeError("BOT_TOKEN is not set")

    bot = Bot(token=bot_token)
    dp = Dispatcher()
    dp.include_router(contacts_router)

    try:
        # Сбрасывает активный webhook, если бот до этого работал через webhook,
        # без дропа накопленных апдейтов.
        await bot.delete_webhook(drop_pending_updates=False)
        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    finally:
        await bot.session.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
