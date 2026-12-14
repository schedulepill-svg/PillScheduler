from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.models import ReminderBranchModel, ReminderModel
from app.schemas import AnswerPayload, ReminderCreate, ReminderOut
from app.security import normalize_dt, utcnow, verify_telegram_user

router = APIRouter(prefix="/api/reminders", tags=["reminders"])


async def _mark_expired_if_needed(db: AsyncSession, reminders: list[ReminderModel]) -> None:
    now = utcnow()
    changed = False
    for r in reminders:
        if r.status == "waiting" and normalize_dt(r.deadline_at) <= now:
            r.status = "expired"
            changed = True
    if changed:
        await db.commit()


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
    reminder_id = uuid4()
    reminder = ReminderModel(
        id=reminder_id,
        owner_telegram_id=payload.owner_telegram_id,
        recipient_telegram_id=payload.recipient_telegram_id,
        recipient_name=payload.recipient_name.strip(),
        title=payload.title.strip(),
        deadline_at=normalize_dt(payload.deadline_at),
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
    return (await db.execute(stmt)).scalar_one()


@router.post("/{reminder_id}/answer", response_model=ReminderOut)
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

    now = utcnow()
    if reminder.status == "waiting" and normalize_dt(reminder.deadline_at) <= now:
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

    if chosen_branch is None and payload.entered_value is not None:
        sorted_branches = sorted(reminder.branches, key=lambda b: b.sort_order)
        for b in sorted_branches:
            min_ok = b.min_value is None or payload.entered_value >= b.min_value
            max_ok = b.max_value is None or payload.entered_value <= b.max_value
            if min_ok and max_ok:
                chosen_branch = b
                break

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
    return (await db.execute(stmt)).scalar_one()
