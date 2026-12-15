import type { Reminder } from "../types";
import { formatDateTime } from "../utils";

interface MyTasksTabProps {
  incomingReminders: Reminder[];
  ownedReminders: Reminder[];
  onOpenTaskPage: (reminderId: string) => void;
  onEditReminder?: (reminder: Reminder) => void;
  onCancelReminder?: (reminderId: string) => void;
  onDeleteReminder?: (reminderId: string) => void;
}

function isScheduleItem(r: Reminder): boolean {
  return "kind" in r && r.kind === "schedule";
}

function getRepeatUntilValue(r: Reminder): string | null {
  if ("repeat_until" in r && typeof r.repeat_until === "string" && r.repeat_until) {
    return r.repeat_until;
  }
  return null;
}

function renderOwnedStatusBadge(r: Reminder) {
  if (r.status === "cancelled") {
    return <span className="badge text-bg-warning">Остановлено</span>;
  }
  if (r.status === "answered") {
    return <span className="badge text-bg-success">Выполнено</span>;
  }
  if (r.status === "expired") {
    return <span className="badge text-bg-danger">Просрочено</span>;
  }
  if (isScheduleItem(r)) {
    return <span className="badge text-bg-info">График (просмотр)</span>;
  }
  if (r.notified_at) {
    return <span className="badge text-bg-info">Отправлено, ждём ответ</span>;
  }
  return <span className="badge text-bg-secondary">Запланировано</span>;
}

export function MyTasksTab({
  incomingReminders,
  ownedReminders,
  onOpenTaskPage,
  onEditReminder,
  onCancelReminder,
  onDeleteReminder,
}: MyTasksTabProps) {
  const myPendingTasks = incomingReminders.filter((r) => r.status === "waiting");

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Что мне нужно сделать и отметить</h5>
          <span className="badge text-bg-success">{myPendingTasks.length}</span>
        </div>

        {myPendingTasks.length === 0 ? (
          <div className="card shadow-sm">
            <div className="card-body text-body-secondary small">
              Нет заданий, которые нужно выполнить и отметить прямо сейчас.
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {myPendingTasks.map((r) => {
              const schedule = isScheduleItem(r);
              const repeatUntil = getRepeatUntilValue(r);

              return (
                <div key={r.id} className="card shadow-sm">
                  <div className="card-body d-flex justify-content-between align-items-center gap-2">
                    <div>
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold">{r.title}</span>
                        {schedule && (
                          <span className="badge text-bg-info">График приёма</span>
                        )}
                        {r.repeat_mode === "daily" && (
                          <span className="badge text-bg-secondary">Ежедневно</span>
                        )}
                        {r.notified_at && !schedule && (
                          <span className="badge text-bg-info">Отправлено</span>
                        )}
                      </div>
                      <div className="small text-body-secondary">
                        {schedule ? (
                          <>
                            Время: {formatDateTime(r.remind_at || r.deadline_at)} • Только просмотр
                          </>
                        ) : (
                          <>Дедлайн: {formatDateTime(r.deadline_at)}</>
                        )}
                        {repeatUntil && (
                          <> • До {formatDateTime(repeatUntil)} включительно</>
                        )}
                      </div>
                    </div>

                    {!schedule && (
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
      </div>

      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Задачи, созданные мной другим</h5>
          <span className="badge text-bg-secondary">{ownedReminders.length}</span>
        </div>

        {ownedReminders.length === 0 ? (
          <div className="card shadow-sm">
            <div className="card-body text-body-secondary small">
              Вы пока не создавали напоминаний для других пользователей.
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {ownedReminders.map((r) => {
              const chosen = r.branches.find((b) => b.id === r.selected_branch_id);
              const recipientLabel = r.recipient_name?.trim() || "Получатель";
              const schedule = isScheduleItem(r);
              const repeatUntil = getRepeatUntilValue(r);
              const complaintsText =
                "complaints" in r && typeof r.complaints === "string" && r.complaints.trim()
                  ? r.complaints.trim()
                  : null;

              return (
                <div key={r.id} className="card shadow-sm">
                  <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold">{r.title}</span>
                        {schedule && (
                          <span className="badge text-bg-info">График приёма</span>
                        )}
                        {r.repeat_mode === "daily" && (
                          <span className="badge text-bg-secondary">Ежедневно</span>
                        )}
                      </div>
                      {renderOwnedStatusBadge(r)}
                    </div>

                    <div className="small text-body-secondary">
                      Кому: <strong>{recipientLabel}</strong> ({r.recipient_telegram_id})
                      {!schedule && (
                        <> • Дедлайн: {formatDateTime(r.deadline_at)}</>
                      )}
                      {repeatUntil && (
                        <> • До {formatDateTime(repeatUntil)} включительно</>
                      )}
                    </div>

                    {r.status === "answered" && !schedule && (
                      <div className="small mt-2 pt-2 border-top">
                        {r.entered_value !== null && (
                          <div>
                            Значение: <strong>{r.entered_value}</strong>
                          </div>
                        )}
                        {chosen && (
                          <div>
                            Результат: <strong>{chosen.user_reply || chosen.label}</strong>
                          </div>
                        )}
                        {complaintsText && (
                          <div>
                            Комментарий: <strong>{complaintsText}</strong>
                          </div>
                        )}
                        {r.answered_at && (
                          <div className="text-body-secondary">
                            Отмечено: {formatDateTime(r.answered_at)}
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
                            Редактировать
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
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
