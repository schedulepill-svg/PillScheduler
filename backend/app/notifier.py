import httpx
from app.config import settings


async def send_telegram_message(
    chat_id: int,
    text: str,
    web_app_url: str | None = None,
    button_text: str = "Открыть",
) -> None:
    url = f"https://api.telegram.org/bot{settings.bot_token}/sendMessage"
    payload: dict = {
        "chat_id": chat_id,
        "text": text,
    }
    if web_app_url:
        payload["reply_markup"] = {
            "inline_keyboard": [
                [
                    {
                        "text": button_text,
                        "web_app": {"url": web_app_url},
                    }
                ]
            ]
        }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
