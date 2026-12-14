import type { Reminder } from "../types";
import { formatDateTime } from "../utils";

interface TasksTabProps {
  waitingReminders: Reminder[];
  pendingOwnedReminders: Reminder[];
  highlightedReminderId: string | null;
  enteredValueByReminder: Record<string, string>;
  complaintsByReminder: Record<string, string>;
  submittingReminderId: string | null;
  onChangeValue: (reminderId: string, value: string) => void;
  onChangeComplaints: (reminderId: string, value: string) => void;
  onSubmitSimpleBranch: (reminder: Reminder, branchId: string) => void;
  onSubmitConditionalAnswer: (reminder: Reminder) => void;
}

export function TasksTab({
  waitingReminders,
  pendingOwnedReminders,
  highlightedReminderId,
  enteredValueByReminder,
  complaintsByReminder,
  submittingReminderId,
  onChangeValue,
  onChangeComplaints,
  onSubmitSimpleBranch,
  onSubmitConditionalAnswer,
}: TasksTabProps) {
  return (
    <div className="d-flex flex-column gap-4">
      {/* 1. Задачи мне */}
      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Задачи мне</h5>
          <span className="badge bg-primary">{waitingReminders.length}</span>
        </div>

        {waitingReminders.length === 0 ? (
          <div className="card shadow-sm border-0">
            <div className="card-body text-muted small">Активных задач для вас сейчас нет.</div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-3">
            {waitingReminders.map((r) => {
              const sorted = [...r.branches].sort((a, b) => a.sort_order - b.sort_order);
              const hasConditions =
                r.allow_manual_number ||
                sorted.some((b) => b.min_value !== null || b.max_value !== null);

              const rawVal = (enteredValueByReminder[r.id] ?? "").trim();
              const parsedVal =
                rawVal !== "" && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;

              const matchedBranch =
                parsedVal !== null
                  ? sorted.find((b) => {
                      const minOk =
                        b.min_value === null ||
                        b.min_value === undefined ||
                        parsedVal >= b.min_value;
                      const maxOk =
                        b.max_value === null ||
                        b.max_value === undefined ||
                        parsedVal <= b.max_value;
                      return minOk && maxOk;
                    }) ?? null
                  : null;

              const isHighlighted = highlightedReminderId === r.id;

              return (
                <div
                  key={r.id}
                  className={`card shadow-sm ${
                    isHighlighted ? "border-primary border-2" : "border-0"
                  }`}
                >
                  <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                      <h6 className="card-title mb-0">{r.title}</h6>
                      <span className="badge bg-warning text-dark">Ожидает</span>
                    </div>

                    <div className="small text-muted mb-3">
                      Дедлайн: {formatDateTime(r.deadline_at)}
                    </div>

                    {hasConditions ? (
                      <>
                        <div className="mb-2">
                          <label className="form-label small text-muted">Введите показатель</label>
                          <input
                            type="number"
                            step="any"
                            className="form-control"
                            value={enteredValueByReminder[r.id] ?? ""}
                            onChange={(e) => onChangeValue(r.id, e.target.value)}
                            placeholder="Например, 100"
                          />
                        </div>

                        {parsedVal !== null && matchedBranch && (
                          <div className="alert alert-info py-2 px-3 small mb-2">
                            Рекомендация по условию: <strong>{matchedBranch.user_reply}</strong>
                          </div>
                        )}

                        <div className="mb-3">
                          <label className="form-label small text-muted">
                            Жалобы / комментарий (необязательно)
                          </label>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={complaintsByReminder[r.id] ?? ""}
                            onChange={(e) => onChangeComplaints(r.id, e.target.value)}
                            placeholder="Например, лёгкое головокружение"
                          />
                        </div>

                        <button
                          type="button"
                          className="btn btn-success w-100"
                          disabled={submittingReminderId === r.id}
                          onClick={() => onSubmitConditionalAnswer(r)}
                        >
                          {submittingReminderId === r.id
                            ? "Отправка..."
                            : "Подтвердить выполнение"}
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="mb-3">
                          <label className="form-label small text-muted">
                            Жалобы / самочувствие (необязательно)
                          </label>
                          <input
                            type="text"
                            className="form-control form-control-sm"
                            value={complaintsByReminder[r.id] ?? ""}
                            onChange={(e) => onChangeComplaints(r.id, e.target.value)}
                            placeholder="Нет жалоб"
                          />
                        </div>

                        <div className="d-flex gap-2">
                          {sorted.map((b, idx) => (
                            <button
                              key={b.id}
                              type="button"
                              className={`btn flex-fill ${
                                idx === 0 ? "btn-success" : "btn-outline-secondary"
                              }`}
                              disabled={submittingReminderId === r.id}
                              onClick={() => onSubmitSimpleBranch(r, b.id)}
                            >
                              {submittingReminderId === r.id ? "..." : b.label}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Мои задачи в процессе / не отправлены */}
      <div>
        <div className="d-flex justify-content-between align-items-center mb-2">
          <h5 className="mb-0">Созданные мной (в процессе)</h5>
          <span className="badge bg-secondary">{pendingOwnedReminders.length}</span>
        </div>

        {pendingOwnedReminders.length === 0 ? (
          <div className="card shadow-sm border-0">
            <div className="card-body text-muted small">
              Нет ожидающих или запланированных задач.
            </div>
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {pendingOwnedReminders.map((r) => {
              const isSent = Boolean(r.notified_at);
              return (
                <div key={r.id} className="card shadow-sm border-0">
                  <div className="card-body py-2 px-3">
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <strong>{r.title}</strong>
                      <span className={`badge ${isSent ? "bg-info text-dark" : "bg-secondary"}`}>
                        {isSent ? "Отправлено, ждём ответ" : "Запланировано"}
                      </span>
                    </div>
                    <div className="small text-muted mt-1">
                      Кому: {r.recipient_name} • Отправка:{" "}
                      {formatDateTime(r.remind_at ?? r.created_at)} • Дедлайн:{" "}
                      {formatDateTime(r.deadline_at)}
                    </div>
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
