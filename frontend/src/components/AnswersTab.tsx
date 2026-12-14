import type { Reminder } from "../types";
import { formatDateTime } from "../utils";

interface AnswersTabProps {
  ownedReminders: Reminder[];
}

export function AnswersTab({ ownedReminders }: AnswersTabProps) {
  const completed = ownedReminders.filter((r) => r.status !== "waiting");

  return (
    <div className="d-flex flex-column gap-3">
      <div className="d-flex justify-content-between align-items-center">
        <h5 className="mb-0">Ответы контактов</h5>
        <span className="badge bg-secondary">{completed.length}</span>
      </div>

      {completed.length === 0 ? (
        <div className="card shadow-sm border-0">
          <div className="card-body text-muted small">
            Пока нет полученных ответов или завершённых задач.
          </div>
        </div>
      ) : (
        completed.map((r) => {
          const chosen = r.branches.find((b) => b.id === r.selected_branch_id);
          const hasConditions = r.branches.some(
            (b) => b.min_value !== null || b.max_value !== null
          );

          return (
            <div key={r.id} className="card shadow-sm border-0">
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                  <h6 className="card-title mb-0">{r.title}</h6>
                  <span
                    className={`badge ${
                      r.status === "answered" ? "bg-success" : "bg-danger"
                    }`}
                  >
                    {r.status === "answered" ? "Отвечено" : "Просрочено"}
                  </span>
                </div>

                <div className="small text-muted mb-2">
                  Контакт: <strong>{r.recipient_name}</strong> ({r.recipient_telegram_id})
                </div>

                {r.status === "answered" && (
                  <div className="p-2 bg-light rounded border small">
                    {hasConditions ? (
                      <>
                        {r.entered_value !== null && (
                          <div>
                            Введённое значение: <strong>{r.entered_value}</strong>
                          </div>
                        )}
                        {chosen && (
                          <div>
                            По условию: <strong>{chosen.user_reply}</strong>
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        Отметка: <strong>{chosen?.label ?? "Выполнено"}</strong>
                      </div>
                    )}
                    <div className="text-muted mt-1">
                      Время ответа: {formatDateTime(r.answered_at)}
                    </div>
                  </div>
                )}

                {r.status === "expired" && (
                  <div className="small text-danger">
                    Ответ не получен до дедлайна ({formatDateTime(r.deadline_at)}).
                  </div>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
