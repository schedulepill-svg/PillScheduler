from datetime import datetime, timezone
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.db import get_conn
from app.models import ContactCreateIn, ReminderCreateIn, ReminderRespondIn
from app.notifier import send_telegram_message
from app.telegram_auth import get_current_user

app = FastAPI(title="PillScheduler API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/api/me")
def me(user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    return {
        "telegram_id": uid,
        "first_name": user.get("first_name", ""),
    }


@app.get("/api/contacts")
def list_contacts(user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    with get_conn() as conn:
        rows = conn.execute(
            """
            select id, display_name, recipient_telegram_id
            from public.contacts
            where owner_telegram_id = %s
            order by display_name
            """,
            (uid,),
        ).fetchall()
    return {"contacts": rows}


@app.post("/api/contacts")
def add_contact(payload: ContactCreateIn, user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    with get_conn() as conn:
        row = conn.execute(
            """
            insert into public.contacts (owner_telegram_id, display_name, recipient_telegram_id)
            values (%s, %s, %s)
            on conflict (owner_telegram_id, recipient_telegram_id)
            do update set display_name = excluded.display_name
            returning id, display_name, recipient_telegram_id
            """,
            (uid, payload.display_name.strip(), payload.recipient_telegram_id),
        ).fetchone()
    return {"contact": row}


@app.post("/api/reminders")
async def create_reminder(payload: ReminderCreateIn, user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    deadline_utc = payload.deadline_at.astimezone(timezone.utc)
    if deadline_utc <= datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Дедлайн должен быть в будущем")

    with get_conn() as conn:
        rem = conn.execute(
            """
            insert into public.reminders (
                owner_telegram_id, recipient_telegram_id, recipient_name,
                title, deadline_at, allow_manual_number, status
            )
            values (%s, %s, %s, %s, %s, %s, 'waiting')
            returning id, title, deadline_at, status, recipient_telegram_id, recipient_name
            """,
            (
                uid,
                payload.recipient_telegram_id,
                payload.recipient_name.strip(),
                payload.title.strip(),
                deadline_utc,
                payload.allow_manual_number,
            ),
        ).fetchone()

        reminder_id = rem["id"]
        for idx, b in enumerate(payload.branches):
            conn.execute(
                """
                insert into public.reminder_branches (
                    reminder_id, branch_key, sort_order, label,
                    min_value, max_value, user_reply, report_note
                )
                values (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    reminder_id,
                    b.branch_key.strip(),
                    idx,
                    b.label.strip(),
                    b.min_value,
                    b.max_value,
                    b.user_reply.strip(),
                    b.report_note.strip(),
                ),
            )

    deep_link = f"{settings.webapp_url}?startapp=rem_{reminder_id}"
    await send_telegram_message(
        chat_id=payload.recipient_telegram_id,
        text=f"Напоминание: {payload.title.strip()}\nОтветьте до {deadline_utc.strftime('%d.%m %H:%M')} UTC.",
        web_app_url=deep_link,
        button_text="Открыть напоминание",
    )
    return {"reminder": rem}


@app.get("/api/reminders/my")
def my_reminders(user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    with get_conn() as conn:
        reminders = conn.execute(
            """
            select id, title, deadline_at, allow_manual_number, status,
                   selected_branch_id, entered_value, answered_at, created_at
            from public.reminders
            where recipient_telegram_id = %s
            order by created_at desc
            limit 30
            """,
            (uid,),
        ).fetchall()

        ids = [r["id"] for r in reminders]
        branches_by_rem: dict = {str(r_id): [] for r_id in ids}
        if ids:
            b_rows = conn.execute(
                """
                select id, reminder_id, branch_key, sort_order, label,
                       min_value, max_value, user_reply
                from public.reminder_branches
                where reminder_id = any(%s)
                order by sort_order asc
                """,
                (ids,),
            ).fetchall()
            for br in b_rows:
                branches_by_rem[str(br["reminder_id"])].append(br)

    result = []
    for r in reminders:
        item = dict(r)
        item["branches"] = branches_by_rem.get(str(r["id"]), [])
        result.append(item)
    return {"reminders": result}


@app.get("/api/reminders/sent")
def sent_reminders(user: dict = Depends(get_current_user)):
    uid = int(user["id"])
    with get_conn() as conn:
        rows = conn.execute(
            """
            select id, recipient_name, recipient_telegram_id, title,
                   deadline_at, status, selected_branch_id, entered_value,
                   answered_at, report_sent, created_at
            from public.reminders
            where owner_telegram_id = %s
            order by created_at desc
            limit 50
            """,
            (uid,),
        ).fetchall()
    return {"reminders": rows}


@app.post("/api/reminders/{reminder_id}/respond")
async def respond_reminder(
    reminder_id: str,
    payload: ReminderRespondIn,
    user: dict = Depends(get_current_user),
):
    uid = int(user["id"])
    now_utc = datetime.now(timezone.utc)

    with get_conn() as conn:
        rem = conn.execute(
            "select * from public.reminders where id = %s::uuid",
            (reminder_id,),
        ).fetchone()
        if not rem:
            raise HTTPException(status_code=404, detail="Напоминание не найдено")
        if int(rem["recipient_telegram_id"]) != uid:
            raise HTTPException(status_code=403, detail="Нет доступа к этому напоминанию")
        if rem["status"] != "waiting":
            raise HTTPException(status_code=409, detail=f"Напоминание уже закрыто ({rem['status']})")
        if now_utc > rem["deadline_at"]:
            raise HTTPException(status_code=409, detail="Время ответа по дедлайну вышло")

        branches = conn.execute(
            """
            select * from public.reminder_branches
            where reminder_id = %s::uuid
            order by sort_order asc
            """,
            (reminder_id,),
        ).fetchall()

        chosen = None
        if payload.branch_key:
            chosen = next((b for b in branches if b["branch_key"] == payload.branch_key), None)
            if not chosen:
                raise HTTPException(status_code=400, detail="Неизвестная ветка")
        elif payload.number_value is not None and rem["allow_manual_number"]:
            val = float(payload.number_value)
            for b in branches:
                low_ok = b["min_value"] is None or val >= float(b["min_value"])
                high_ok = b["max_value"] is None or val <= float(b["max_value"])
                if low_ok and high_ok:
                    chosen = b
                    break
            if not chosen and branches:
                chosen = branches[-1]
        else:
            raise HTTPException(status_code=400, detail="Укажите вариант ответа или число")

        updated = conn.execute(
            """
            update public.reminders
            set status = 'answered',
                selected_branch_id = %s,
                entered_value = %s,
                answered_at = %s,
                report_sent = true
            where id = %s::uuid and status = 'waiting'
            returning *
            """,
            (chosen["branch_key"], payload.number_value, now_utc, reminder_id),
        ).fetchone()

        if not updated:
            raise HTTPException(status_code=409, detail="Ответ уже зафиксирован")

    val_part = f" (число: {payload.number_value})" if payload.number_value is not None else ""
    report_text = (
        f"Отчёт получен\n"
        f"Кому: {rem['recipient_name']}\n"
        f"Напоминание: {rem['title']}\n"
        f"Выбор: {chosen['label']}{val_part}\n"
        f"Заметка: {chosen['report_note']}"
    )
    await send_telegram_message(chat_id=int(rem["owner_telegram_id"]), text=report_text)

    return {
        "status": "answered",
        "user_reply": chosen["user_reply"],
        "branch_label": chosen["label"],
    }


@app.post("/api/cron/check-deadlines")
async def check_deadlines(x_cron_secret: str = Header(default="")):
    if x_cron_secret != settings.cron_secret:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid cron secret")

    now_utc = datetime.now(timezone.utc)
    with get_conn() as conn:
        expired_items = conn.execute(
            """
            update public.reminders
            set status = 'expired',
                report_sent = true
            where status = 'waiting'
              and deadline_at <= %s
              and report_sent = false
            returning id, owner_telegram_id, recipient_name, title, deadline_at
            """,
            (now_utc,),
        ).fetchall()

    for item in expired_items:
        msg = (
            f"Дедлайн вышел, ответа нет\n"
            f"Кому: {item['recipient_name']}\n"
            f"Напоминание: {item['title']}\n"
            f"Дедлайн был: {item['deadline_at'].strftime('%d.%m %H:%M')} UTC"
        )
        await send_telegram_message(chat_id=int(item["owner_telegram_id"]), text=msg)

    return {"expired_processed": len(expired_items)}
