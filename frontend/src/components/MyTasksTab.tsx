import type { Reminder } from "../types";
import { formatDateTime } from "../utils";

interface MyTasksTabProps {
  incomingReminders: Reminder[];
  ownedReminders: Reminder[];
  onOpenTaskPage: (reminderId: string) => void;
}

function renderOwnedStatusBadge(r: Reminder) {
  if (r.status === "answered") {
    return <span className="badge bg-success">Выполнено</span>;
  }
  if (r.status === "expired") {
    return <span className="badge bg-danger">Просрочено</span>;
  }
  if (r.notified_at) {
    return <span className="badge bg-info text-dark">Отправлено, ждём ответ</span>;
  }
  return <span className="badge bg-secondary">Запланировано</span>;
}

export function MyTasksTab({
  incomingReminders,
  ownedReminders,
  onOpenTaskPage,
}: MyTasksTabProps) {
  const myPendingTasks = incomingReminders.filter((r) => r.status === "waiting");

  return (
    <div className="d-flex flex-column gap-4">
      {/* Блок 1: Что должен сделать и отметить я */}
      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Что мне нужно сделать и отметить</h5>
          <span className="badge bg-primary">{myPendingTasks.length}</span>
        </div>

        {myPendingTasks.length === 0 ? (
          <div className="card shadow-sm border-0">
            <div className="card-body text-muted small">
              Нет заданий, которые нужно выполнить и отметить прямо сейчас.
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {myPendingTasks.map((r) => (
              <div key={r.id} className="card shadow-sm border-0">
                <div className="card-body d-flex justify-content-between align-items-center gap-2">
                  <div>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <span className="fw-semibold">{r.title}</span>
                      {r.repeat_mode === "daily" && (
                        <span className="badge bg-light text-dark border">Ежедневно</span>
                      )}
                      {r.notified_at && (
                        <span className="badge bg-info text-dark">Отправлено</span>
                      )}
                    </div>
                    <div className="small text-muted">
                      Дедлайн: {formatDateTime(r.deadline_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => onOpenTaskPage(r.id)}
                  >
                    Открыть
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Блок 2: Что я создал другим и статусы этих задач */}
      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Задачи, созданные мной другим</h5>
          <span className="badge bg-secondary">{ownedReminders.length}</span>
        </div>

        {ownedReminders.length === 0 ? (
          <div className="card shadow-sm border-0">
            <div className="card-body text-muted small">
              Вы пока не создавали напоминаний для других пользователей.
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {ownedReminders.map((r) => {
              const chosen = r.branches.find((b) => b.id === r.selected_branch_id);
              return (
                <div key={r.id} className="card shadow-sm border-0">
                  <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                      <div className="d-flex align-items-center gap-2 flex-wrap">
                        <span className="fw-semibold">{r.title}</span>
                        {r.repeat_mode === "daily" && (
                          <span className="badge bg-light text-dark border">Ежедневно</span>
                        )}
                      </div>
                      {renderOwnedStatusBadge(r)}
                    </div>

                    <div className="small text-muted">
                      Кому: <strong>{r.recipient_name}</strong> ({r.recipient_telegram_id}) • Дедлайн:{" "}
                      {formatDateTime(r.deadline_at)}
                    </div>

                    {r.status === "answered" && (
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
                        {r.answered_at && (
                          <div className="text-muted">
                            Отмечено: {formatDateTime(r.answered_at)}
                          </div>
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
