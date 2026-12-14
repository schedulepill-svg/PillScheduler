from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import ssl
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx
from pydantic import BaseModel, Field
from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, selectinload


def _build_async_database_url() -> str:
    raw = os.getenv("DATABASE_URL", "").strip()
    if not raw:
        raise RuntimeError("DATABASE_URL is not set")

    if raw.startswith("postgres://"):
        raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
    elif raw.startswith("postgresql://"):
        raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]

    parts = urlsplit(raw)
    filtered_query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in {"sslmode", "channel_binding"}
    ]
    new_query = urlencode(filtered_query)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, parts.fragment))


def _engine_connect_args() -> dict[str, object]:
    args: dict[str, object] = {}
    if os.getenv("DB_DISABLE_STATEMENT_CACHE", "").strip() == "1":
        args["statement_cache_size"] = 0

    if os.getenv("DB_SSL", "1").strip() == "1":
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        if os.getenv("DB_SSL_VERIFY", "0").strip() != "1":
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        args["ssl"] = ctx

    return args


engine = create_async_engine(
    _build_async_database_url(),
    pool_pre_ping=True,
    connect_args=_engine_connect_args(),
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


class Base(DeclarativeBase):
    pass


class ContactModel(Base):
    __tablename__ = "contacts"
    __table_args__ = (
        UniqueConstraint("owner_telegram_id", "recipient_telegram_id", name="uq_owner_recipient"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ContactInviteModel(Base):
    __tablename__ = "contact_invites"

    token: Mapped[str] = mapped_column(String, primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ReminderModel(Base):
    __tablename__ = "reminders"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    owner_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_telegram_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    recipient_name: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    allow_manual_number: Mapped[bool] = mapped_column(default=False, nullable=False)
    status: Mapped[str] = mapped_column(String, default="waiting", nullable=False)
    selected_branch_id: Mapped[str | None] = mapped_column(String, nullable=True)
    entered_value: Mapped[float | None] = mapped_column(nullable=True)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    report_sent: Mapped[bool] = mapped_column(default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    branches: Mapped[list["ReminderBranchModel"]] = relationship(
        back_populates="reminder",
        cascade="all, delete-orphan",
        order_by="ReminderBranchModel.sort_order",
    )


class ReminderBranchModel(Base):
    __tablename__ = "reminder_branches"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    reminder_id: Mapped[UUID] = mapped_column(
        ForeignKey("reminders.id", ondelete="CASCADE"), nullable=False
    )
    branch_key: Mapped[str] = mapped_column(Text, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    min_value: Mapped[float | None] = mapped_column(nullable=True)
    max_value: Mapped[float | None] = mapped_column(nullable=True)
    user_reply: Mapped[str] = mapped_column(Text, nullable=False)
    report_note: Mapped[str] = mapped_column(Text, nullable=False)

    reminder: Mapped[ReminderModel] = relationship(back_populates="branches")


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session


# --- Pydantic schemas ---


class ContactCreate(BaseModel):
    owner_telegram_id: int
    display_name: str = Field(min_length=1)
    recipient_telegram_id: int


class ContactOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    display_name: str
    recipient_telegram_id: int
    created_at: datetime

    model_config = {"from_attributes": True}


class InviteCreateOut(BaseModel):
    token: str
    invite_url: str
    expires_at: datetime


class InviteAcceptPayload(BaseModel):
    token: str
    respondent_telegram_id: int
    respondent_name: str = Field(min_length=1)


class BranchCreate(BaseModel):
    branch_key: str = Field(min_length=1)
    sort_order: int = 0
    label: str = Field(min_length=1)
    min_value: float | None = None
    max_value: float | None = None
    user_reply: str = "Ответ принят."
    report_note: str = ""


class BranchOut(BaseModel):
    id: UUID
    reminder_id: UUID
    branch_key: str
    sort_order: int
    label: str
    min_value: float | None
    max_value: float | None
    user_reply: str
    report_note: str

    model_config = {"from_attributes": True}


class ReminderCreate(BaseModel):
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str = Field(min_length=1)
    title: str = Field(min_length=1)
    deadline_at: datetime
    allow_manual_number: bool = False
    branches: list[BranchCreate] = Field(min_length=1)


class ReminderOut(BaseModel):
    id: UUID
    owner_telegram_id: int
    recipient_telegram_id: int
    recipient_name: str
    title: str
    deadline_at: datetime
    allow_manual_number: bool
    status: Literal["waiting", "answered", "expired"]
    selected_branch_id: str | None
    entered_value: float | None
    answered_at: datetime | None
    report_sent: bool
    created_at: datetime
    branches: list[BranchOut]

    model_config = {"from_attributes": True}


class AnswerPayload(BaseModel):
    recipient_telegram_id: int
    selected_branch_id: str | None = None
    entered_value: float | None = None


class CronDispatchResult(BaseModel):
    expired_marked: int
    reports_sent: int
    report_failures: int


# --- Helpers ---


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _verify_init_data(init_data: str, bot_token: str) -> int | None:
    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        return None
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    computed_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(computed_hash, received_hash):
        return None
    raw_user = pairs.get("user")
    if not raw_user:
        return None
    try:
        user_obj = json.loads(raw_user)
        uid = user_obj.get("id")
        return int(uid) if uid is not None else None
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


async def verify_telegram_user(
    x_telegram_init_data: str | None = Header(default=None),
) -> int | None:
    strict = os.getenv("STRICT_INIT_DATA", "").strip() == "1"
    bot_token = os.getenv("BOT_TOKEN", "").strip()

    if not x_telegram_init_data:
        if strict:
            raise HTTPException(status_code=401, detail="Missing X-Telegram-Init-Data")
        return None

    if not bot_token:
        if strict:
            raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")
        return None

    tg_id = _verify_init_data(x_telegram_init_data, bot_token)
    if tg_id is None:
        raise HTTPException(status_code=401, detail="Invalid Telegram initData signature")
    return tg_id


async def _mark_expired_if_needed(db: AsyncSession, reminders: list[ReminderModel]) -> None:
    now = _utcnow()
    changed = False
    for r in reminders:
        if r.status == "waiting" and _normalize_dt(r.deadline_at) <= now:
            r.status = "expired"
            changed = True
    if changed:
        await db.commit()


async def _send_telegram_message(chat_id: int, text: str) -> bool:
    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        return False
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json={"chat_id": chat_id, "text": text})
            return resp.status_code == 200
    except httpx.HTTPError:
        return False


def _format_owner_report(r: ReminderModel) -> str:
    chosen = next((b for b in r.branches if str(b.id) == r.selected_branch_id), None)
    lines = [
        f"PillScheduler — отчёт по напоминанию: {r.title}",
        f"Получатель: {r.recipient_name} ({r.recipient_telegram_id})",
        f"Статус: {r.status}",
    ]
    if chosen:
        lines.append(f"Ветка: {chosen.label} ({chosen.report_note})")
    if r.entered_value is not None:
        lines.append(f"Значение: {r.entered_value}")
    if r.answered_at is not None:
        lines.append(f"Ответ получен: {r.answered_at.isoformat()}")
    lines.append(f"Дедлайн: {r.deadline_at.isoformat()}")
    return "\n".join(lines)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncGenerator[None, None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


# --- FastAPI app ---

app = FastAPI(title="PillScheduler API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://schedulepill-svg.github.io",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
async def health(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    await db.execute(select(1))
    return {"status": "ok"}


@app.get("/api/contacts", response_model=list[ContactOut])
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


@app.post("/api/contacts", response_model=ContactOut, status_code=201)
async def create_or_update_contact(
    payload: ContactCreate,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ContactModel:
    if tg_user_id is not None and tg_user_id != payload.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    stmt = select(ContactModel).where(
        ContactModel.owner_telegram_id == payload.owner_telegram_id,
        ContactModel.recipient_telegram_id == payload.recipient_telegram_id,
    )
    existing = (await db.execute(stmt)).scalar_one_or_none()
    if existing:
        existing.display_name = payload.display_name.strip()
        await db.commit()
        await db.refresh(existing)
        return existing

    contact = ContactModel(
        id=uuid4(),
        owner_telegram_id=payload.owner_telegram_id,
        display_name=payload.display_name.strip(),
        recipient_telegram_id=payload.recipient_telegram_id,
        created_at=_utcnow(),
    )
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return contact


@app.post("/api/contacts/invites", response_model=InviteCreateOut, status_code=201)
async def create_contact_invite(
    owner_telegram_id: int = Query(...),
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> InviteCreateOut:
    if tg_user_id is not None and tg_user_id != owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    bot_username = os.getenv("BOT_USERNAME", "").strip().lstrip("@")
    if not bot_username:
        raise HTTPException(status_code=500, detail="BOT_USERNAME is not configured")

    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")

    now = _utcnow()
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
        "Ссылка-приглашение в PillScheduler (перешлите её человеку):\n"
        f"{invite_url}"
    )
    reply_markup = {
        "inline_keyboard": [
            [{"text": "Открыть ссылку приглашения", "url": invite_url}]
        ]
    }

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                json={
                    "chat_id": owner_telegram_id,
                    "text": message_text,
                    "reply_markup": reply_markup,
                },
            )
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail="Failed to send invite link message to owner",
                )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Telegram API error: {exc}") from exc

    return InviteCreateOut(
        token=token,
        invite_url=invite_url,
        expires_at=expires_at,
    )


@app.post("/api/contacts/invites/accept", status_code=200)
async def accept_contact_invite(
    payload: InviteAcceptPayload,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    invite = await db.get(ContactInviteModel, payload.token.strip())
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")

    now = _utcnow()
    if _normalize_dt(invite.expires_at) <= now:
        raise HTTPException(status_code=410, detail="Invite expired")

    if invite.used_at is not None:
        raise HTTPException(status_code=409, detail="Invite already used")

    invite.used_at = now
    await db.commit()

    bot_token = os.getenv("BOT_TOKEN", "").strip()
    if not bot_token:
        raise HTTPException(status_code=500, detail="BOT_TOKEN is not configured")

    clean_name = payload.respondent_name.strip()
    callback_data = f"save_c:{invite.owner_telegram_id}:{payload.respondent_telegram_id}"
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

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                url,
                json={
                    "chat_id": invite.owner_telegram_id,
                    "text": text,
                    "reply_markup": reply_markup,
                },
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=502, detail="Failed to send Telegram message to owner")
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Telegram API error: {exc}") from exc

    return {"status": "sent_to_owner"}


@app.get("/api/reminders/incoming", response_model=list[ReminderOut])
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


@app.get("/api/reminders/owned", response_model=list[ReminderOut])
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


@app.post("/api/reminders", response_model=ReminderOut, status_code=201)
async def create_reminder(
    payload: ReminderCreate,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    if tg_user_id is not None and tg_user_id != payload.owner_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    now = _utcnow()
    reminder_id = uuid4()
    reminder = ReminderModel(
        id=reminder_id,
        owner_telegram_id=payload.owner_telegram_id,
        recipient_telegram_id=payload.recipient_telegram_id,
        recipient_name=payload.recipient_name.strip(),
        title=payload.title.strip(),
        deadline_at=_normalize_dt(payload.deadline_at),
        allow_manual_number=payload.allow_manual_number,
        status="waiting",
        selected_branch_id=None,
        entered_value=None,
        answered_at=None,
        report_sent=False,
        created_at=now,
    )
    db.add(reminder)

    for idx, b in enumerate(payload.branches):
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

    stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.id == reminder_id)
    )
    created = (await db.execute(stmt)).scalar_one()
    return created


@app.post("/api/reminders/{reminder_id}/answer", response_model=ReminderOut)
async def answer_reminder(
    reminder_id: UUID,
    payload: AnswerPayload,
    tg_user_id: int | None = Depends(verify_telegram_user),
    db: AsyncSession = Depends(get_db),
) -> ReminderModel:
    stmt = (
        select(ReminderModel)
        .options(selectinload(ReminderModel.branches))
        .where(ReminderModel.id == reminder_id)
    )
    reminder = (await db.execute(stmt)).scalar_one_or_none()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")

    if tg_user_id is not None and tg_user_id != payload.recipient_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden")

    if reminder.recipient_telegram_id != payload.recipient_telegram_id:
        raise HTTPException(status_code=403, detail="Forbidden for this recipient")

    now = _utcnow()
    if reminder.status == "waiting" and _normalize_dt(reminder.deadline_at) <= now:
        reminder.status = "expired"
        await db.commit()
        raise HTTPException(status_code=409, detail="Reminder deadline has expired")

    if reminder.status != "waiting":
        raise HTTPException(status_code=409, detail=f"Reminder status is already '{reminder.status}'")

    chosen_branch: ReminderBranchModel | None = None
    if payload.selected_branch_id:
        for b in reminder.branches:
            if str(b.id) == payload.selected_branch_id or b.branch_key == payload.selected_branch_id:
                chosen_branch = b
                break
        if not chosen_branch:
            raise HTTPException(status_code=400, detail="Selected branch does not belong to reminder")

    if payload.entered_value is not None:
        if (
            chosen_branch
            and chosen_branch.min_value is not None
            and payload.entered_value < chosen_branch.min_value
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Value must be >= {chosen_branch.min_value}",
            )
        if (
            chosen_branch
            and chosen_branch.max_value is not None
            and payload.entered_value > chosen_branch.max_value
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Value must be <= {chosen_branch.max_value}",
            )

    reminder.selected_branch_id = str(chosen_branch.id) if chosen_branch else payload.selected_branch_id
    reminder.entered_value = payload.entered_value
    reminder.answered_at = now
    reminder.status = "answered"

    await db.commit()
    refreshed = (await db.execute(stmt)).scalar_one()
    return refreshed


@app.post("/api/cron/dispatch", response_model=CronDispatchResult)
async def cron_dispatch(
    x_cron_secret: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> CronDispatchResult:
    expected_secret = os.getenv("CRON_SECRET", "").strip()
    if not expected_secret or not x_cron_secret or not hmac.compare_digest(x_cron_secret, expected_secret):
        raise HTTPException(status_code=401, detail="Unauthorized cron request")

    now = _utcnow()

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
        sent = await _send_telegram_message(item.owner_telegram_id, _format_owner_report(item))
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
