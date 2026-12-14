from __future__ import annotations

import asyncio
import os

from aiogram import Bot, Dispatcher
from app.bot_contacts import router as contacts_router


async def main() -> None:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        raise RuntimeError("BOT_TOKEN is not set")

    bot = Bot(token=bot_token)
    dp = Dispatcher()
    dp.include_router(contacts_router)

    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
