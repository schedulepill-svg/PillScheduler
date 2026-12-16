import React, { useEffect, useMemo, useState } from "react";
import { DEFAULT_PAGE_SIZE } from "../config/defaults";
import type { Reminder } from "../types";
import { formatDate, formatDateTime } from "../utils";

interface MyTasksTabProps {
  incomingReminders: Reminder[];
  ownedReminders: Reminder[];
  onOpenTaskPage: (reminderId: string) => void;
  onEditReminder?: (reminder: Reminder) => void;
  onCancelReminder?: (reminderId: string) => void;
  onDeleteReminder?: (reminderId: string) => void;
}

type IncomingFilterStatus =
  | "all"
  | "actionable"
  | "schedule"
  | "answered"
  | "expired"
  | "cancelled";

type OwnedFilterStatus =
  | "all"
  | "waiting"
  | "answered"
  | "expired"
  | "cancelled";

type KindFilter = "all" | "reminder" | "schedule";
type RepeatFilter = "all" | "once" | "daily";

function isScheduleItem(r: Reminder): boolean {
  return r.kind === "schedule";
}

function getRepeatUntilValue(r: Reminder): string | null {
  if (typeof r.repeat_until === "string" && r.repeat_until) {
    return r.repeat_until;
  }
  return null;
}

function renderOwnedStatusBadge(r: Reminder) {
  if (r.status === "cancelled") {
    return <span className="badge text-bg-warning">Остановлено</span>;
  }
  if (r.status === "answered") {
    return <span className="badge text-bg-success">Отмечено</span>;
  }
  if (r.status === "expired") {
    return <span className="badge text-bg-danger">Время вышло</span>;
  }
  if (isScheduleItem(r)) {
    return <span className="badge text-bg-info">График</span>;
  }
  if (r.notified_at) {
    return <span className="badge text-bg-info">Отправлено</span>;
  }
  return <span className="badge text-bg-secondary">Ждёт отправки</span>;
}

interface PaginationBarProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}

function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: PaginationBarProps) {
  if (totalItems === 0) return null;

  const startItem = (page - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, page * pageSize);

  return (
    <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3 pt-2 border-top small">
      <div className="text-body-secondary">
        {startItem}–{endItem} из {totalItems}
      </div>

      <div className="d-flex align-items-center gap-2 flex-wrap">
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Сколько показывать на странице"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
        >
          <option value={5}>5 на стр.</option>
          <option value={10}>10 на стр.</option>
          <option value={20}>20 на стр.</option>
        </select>

        {totalPages > 1 && (
          <div className="btn-group btn-group-sm" role="group" aria-label="Страницы">
            <button
              type="button"
              className="btn btn-outline-success"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              ←
            </button>
            <span className="btn btn-outline-secondary disabled">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-outline-success"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MyTasksTab({
  incomingReminders,
  ownedReminders,
  onOpenTaskPage,
  onEditReminder,
  onCancelReminder,
  onDeleteReminder,
}: MyTasksTabProps) {
  // Блок 1: входящие задачи (фильтры и пагинация)
  const [incQuery, setIncQuery] = useState("");
  const [incStatus, setIncStatus] = useState<IncomingFilterStatus>("all");
  const [incRepeat, setIncRepeat] = useState<RepeatFilter>("all");
  const [incPage, setIncPage] = useState(1);
  const [incPageSize, setIncPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Блок 2: исходящие задачи (фильтры и пагинация)
  const [ownQuery, setOwnQuery] = useState("");
  const [ownStatus, setOwnStatus] = useState<OwnedFilterStatus>("all");
  const [ownKind, setOwnKind] = useState<KindFilter>("all");
  const [ownRepeat, setOwnRepeat] = useState<RepeatFilter>("all");
  const [ownPage, setOwnPage] = useState(1);
  const [ownPageSize, setOwnPageSize] = useState(DEFAULT_PAGE_SIZE);

  const actionableCount = useMemo(
    () =>
      incomingReminders.filter((r) => r.status === "waiting" && !isScheduleItem(r)).length,
    [incomingReminders]
  );

  const filteredIncoming = useMemo(() => {
    const q = incQuery.trim().toLowerCase();
    return incomingReminders.filter((r) => {
      const schedule = isScheduleItem(r);
      const repeatVal = r.repeat_mode || "once";

      if (incStatus === "actionable" && !(r.status === "waiting" && !schedule)) {
        return false;
      }
      if (incStatus === "schedule" && !schedule) {
        return false;
      }
      if (
        incStatus !== "all" &&
        incStatus !== "actionable" &&
        incStatus !== "schedule" &&
        r.status !== incStatus
      ) {
        return false;
      }

      if (incRepeat !== "all" && repeatVal !== incRepeat) {
        return false;
      }

      if (q) {
        const hay = `${r.title} ${r.note || ""} ${r.recipient_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [incomingReminders, incQuery, incStatus, incRepeat]);

  const incTotalPages = Math.max(1, Math.ceil(filteredIncoming.length / incPageSize));
  const safeIncPage = Math.min(incPage, incTotalPages);
  const pagedIncoming = useMemo(() => {
    const start = (safeIncPage - 1) * incPageSize;
    return filteredIncoming.slice(start, start + incPageSize);
  }, [filteredIncoming, safeIncPage, incPageSize]);

  useEffect(() => {
    setIncPage(1);
  }, [incQuery, incStatus, incRepeat, incPageSize]);

  const filteredOwned = useMemo(() => {
    const q = ownQuery.trim().toLowerCase();
    return ownedReminders.filter((r) => {
      const schedule = isScheduleItem(r);
      const repeatVal = r.repeat_mode || "once";

      if (ownStatus !== "all" && r.status !== ownStatus) {
        return false;
      }
      if (ownKind === "schedule" && !schedule) {
        return false;
      }
      if (ownKind === "reminder" && schedule) {
        return false;
      }
      if (ownRepeat !== "all" && repeatVal !== ownRepeat) {
        return false;
      }

      if (q) {
        const hay = `${r.title} ${r.note || ""} ${r.recipient_name || ""} ${r.recipient_telegram_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [ownedReminders, ownQuery, ownStatus, ownKind, ownRepeat]);

  const ownTotalPages = Math.max(1, Math.ceil(filteredOwned.length / ownPageSize));
  const safeOwnPage = Math.min(ownPage, ownTotalPages);
  const pagedOwned = useMemo(() => {
    const start = (safeOwnPage - 1) * ownPageSize;
    return filteredOwned.slice(start, start + ownPageSize);
  }, [filteredOwned, safeOwnPage, ownPageSize]);

  useEffect(() => {
    setOwnPage(1);
  }, [ownQuery, ownStatus, ownKind, ownRepeat, ownPageSize]);

  return (
    <div className="d-flex flex-column gap-4">
      {/* БЛОК 1: Входящие */}
      <div className="card shadow-sm">
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="mb-0">Входящие</h5>
            <span className="badge text-bg-success">{actionableCount}</span>
          </div>

          <div className="row g-2 mb-3">
            <div className="col-12 col-sm-5">
              <input
                type="search"
                className="form-control form-control-sm"
                placeholder="Поиск..."
                value={incQuery}
                onChange={(e) => setIncQuery(e.target.value)}
              />
            </div>
            <div className="col-6 col-sm-4">
              <select
                className="form-select form-select-sm"
                aria-label="Статус входящих"
                value={incStatus}
                onChange={(e) => setIncStatus(e.target.value as IncomingFilterStatus)}
              >
                <option value="all">Все</option>
                <option value="actionable">Нужно отметить</option>
                <option value="schedule">Графики</option>
                <option value="answered">Отмечено</option>
                <option value="expired">Время вышло</option>
                <option value="cancelled">Остановлено</option>
              </select>
            </div>
            <div className="col-6 col-sm-3">
              <select
                className="form-select form-select-sm"
                aria-label="Повтор входящих"
                value={incRepeat}
                onChange={(e) => setIncRepeat(e.target.value as RepeatFilter)}
              >
                <option value="all">Любой повтор</option>
                <option value="once">Один раз</option>
                <option value="daily">Каждый день</option>
              </select>
            </div>
          </div>

          {pagedIncoming.length === 0 ? (
            <div className="text-body-secondary small py-2">
              {incomingReminders.length === 0
                ? "Пока нет входящих задач."
                : "Ничего не найдено."}
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              {pagedIncoming.map((r) => {
                const schedule = isScheduleItem(r);
                const repeatUntil = getRepeatUntilValue(r);
                const noteText =
                  typeof r.note === "string" && r.note.trim() ? r.note.trim() : null;

                return (
                  <div key={r.id} className="border rounded p-2 px-3">
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <div>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                          <span className="fw-semibold">{r.title}</span>
                          {schedule && (
                            <span className="badge text-bg-info">График</span>
                          )}
                          {r.repeat_mode === "daily" && (
                            <span className="badge text-bg-secondary">Каждый день</span>
                          )}
                          {r.status === "answered" && (
                            <span className="badge text-bg-success">Отмечено</span>
                          )}
                          {r.status === "expired" && (
                            <span className="badge text-bg-danger">Время вышло</span>
                          )}
                          {r.status === "cancelled" && (
                            <span className="badge text-bg-warning">Остановлено</span>
                          )}
                          {r.notified_at && !schedule && r.status === "waiting" && (
                            <span className="badge text-bg-info">Отправлено</span>
                          )}
                        </div>
                        {noteText && (
                          <div className="small text-body-secondary mt-1">{noteText}</div>
                        )}
                        <div className="small text-body-secondary">
                          {schedule ? (
                            <>Время: {formatDateTime(r.remind_at || r.deadline_at)}</>
                          ) : (
                            <>Отметить до: {formatDateTime(r.deadline_at)}</>
                          )}
                          {repeatUntil && (
                            <> • До {formatDate(repeatUntil)} включительно</>
                          )}
                        </div>
                      </div>

                      {!schedule && r.status === "waiting" && (
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => onOpenTaskPage(r.id)}
                        >
                          Открыть
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <PaginationBar
            page={safeIncPage}
            totalPages={incTotalPages}
            totalItems={filteredIncoming.length}
            pageSize={incPageSize}
            onPageChange={setIncPage}
            onPageSizeChange={setIncPageSize}
          />
        </div>
      </div>

      {/* БЛОК 2: Исходящие */}
      <div className="card shadow-sm">
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h5 className="mb-0">Исходящие</h5>
            <span className="badge text-bg-secondary">{ownedReminders.length}</span>
          </div>

          <div className="row g-2 mb-3">
            <div className="col-12 col-sm-4">
              <input
                type="search"
                className="form-control form-control-sm"
                placeholder="Поиск по задаче или кому..."
                value={ownQuery}
                onChange={(e) => setOwnQuery(e.target.value)}
              />
            </div>
            <div className="col-4 col-sm-3">
              <select
                className="form-select form-select-sm"
                aria-label="Статус исходящих"
                value={ownStatus}
                onChange={(e) => setOwnStatus(e.target.value as OwnedFilterStatus)}
              >
                <option value="all">Все</option>
                <option value="waiting">Ждут</option>
                <option value="answered">Отмечено</option>
                <option value="expired">Время вышло</option>
                <option value="cancelled">Остановлено</option>
              </select>
            </div>
            <div className="col-4 col-sm-3">
              <select
                className="form-select form-select-sm"
                aria-label="Вид исходящих"
                value={ownKind}
                onChange={(e) => setOwnKind(e.target.value as KindFilter)}
              >
                <option value="all">Все виды</option>
                <option value="reminder">Напоминания</option>
                <option value="schedule">Графики</option>
              </select>
            </div>
            <div className="col-4 col-sm-2">
              <select
                className="form-select form-select-sm"
                aria-label="Повтор исходящих"
                value={ownRepeat}
                onChange={(e) => setOwnRepeat(e.target.value as RepeatFilter)}
              >
                <option value="all">Повтор</option>
                <option value="once">1 раз</option>
                <option value="daily">День</option>
              </select>
            </div>
          </div>

          {pagedOwned.length === 0 ? (
            <div className="text-body-secondary small py-2">
              {ownedReminders.length === 0
                ? "Вы пока ничего не создавали для других."
                : "Ничего не найдено."}
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              {pagedOwned.map((r) => {
                const chosen = r.branches.find((b) => b.id === r.selected_branch_id);
                const recipientLabel = r.recipient_name?.trim() || "Получатель";
                const schedule = isScheduleItem(r);
                const repeatUntil = getRepeatUntilValue(r);
                const noteText =
                  typeof r.note === "string" && r.note.trim() ? r.note.trim() : null;
                const complaintsText =
                  typeof r.complaints === "string" && r.complaints.trim()
                    ? r.complaints.trim()
                    : null;

                return (
                  <div key={r.id} className="border rounded p-3">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold">{r.title}</span>
                        {schedule && (
                          <span className="badge text-bg-info">График</span>
                        )}
                        {r.repeat_mode === "daily" && (
                          <span className="badge text-bg-secondary">Каждый день</span>
                        )}
                      </div>
                      {renderOwnedStatusBadge(r)}
                    </div>

                    {noteText && (
                      <div className="small text-body-secondary mb-1">{noteText}</div>
                    )}

                    <div className="small text-body-secondary">
                      Кому: <strong>{recipientLabel}</strong> ({r.recipient_telegram_id})
                      {!schedule && (
                        <> • Отметить до: {formatDateTime(r.deadline_at)}</>
                      )}
                      {repeatUntil && (
                        <> • До {formatDate(repeatUntil)} включительно</>
                      )}
                    </div>

                    {r.status === "answered" && !schedule && (
                      <div className="small mt-2 pt-2 border-top">
                        {r.entered_value !== null && (
                          <div>
                            Число: <strong>{r.entered_value}</strong>
                          </div>
                        )}
                        {chosen && (
                          <div>
                            Итог: <strong>{chosen.user_reply || chosen.label}</strong>
                          </div>
                        )}
                        {complaintsText && (
                          <div>
                            Самочувствие: <strong>{complaintsText}</strong>
                          </div>
                        )}
                        {r.answered_at && (
                          <div className="text-body-secondary">
                            Когда отмечено: {formatDateTime(r.answered_at)}
                          </div>
                        )}
                      </div>
                    )}

                    {(onEditReminder || onCancelReminder || onDeleteReminder) && (
                      <div className="d-flex gap-2 flex-wrap mt-3 pt-2 border-top">
                        {onEditReminder && (
                          <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm"
                            onClick={() => onEditReminder(r)}
                          >
                            Изменить
                          </button>
                        )}
                        {onCancelReminder && r.status === "waiting" && (
                          <button
                            type="button"
                            className="btn btn-outline-warning btn-sm"
                            onClick={() => onCancelReminder(r.id)}
                          >
                            Остановить
                          </button>
                        )}
                        {onDeleteReminder && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => onDeleteReminder(r.id)}
                          >
                            Удалить
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <PaginationBar
            page={safeOwnPage}
            totalPages={ownTotalPages}
            totalItems={filteredOwned.length}
            pageSize={ownPageSize}
            onPageChange={setOwnPage}
            onPageSizeChange={setOwnPageSize}
          />
        </div>
      </div>
    </div>
  );
}
