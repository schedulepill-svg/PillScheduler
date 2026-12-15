import React, { useEffect, useState } from "react";
import type { Reminder } from "../types";
import { formatDateTime } from "../utils";

interface TaskDetailPageProps {
  reminder: Reminder | null;
  loading: boolean;
  submitting: boolean;
  showBackButton?: boolean;
  onBackToMenu: () => void;
  onSubmitSimple: (reminder: Reminder, branchId: string, complaints: string | null) => Promise<void>;
  onSubmitConditional: (
    reminder: Reminder,
    enteredValue: number,
    complaints: string | null
  ) => Promise<void>;
}

export function TaskDetailPage({
  reminder,
  loading,
  submitting,
  showBackButton = true,
  onBackToMenu,
  onSubmitSimple,
  onSubmitConditional,
}: TaskDetailPageProps) {
  const [enteredValue, setEnteredValue] = useState("");
  const [conditionChecked, setConditionChecked] = useState(false);
  const [complaints, setComplaints] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setEnteredValue("");
    setConditionChecked(false);
    setComplaints("");
    setLocalError(null);
  }, [reminder?.id]);

  if (loading && !reminder) {
    return (
      <div className="card shadow-sm">
        <div className="card-body py-4 text-center text-body-secondary">Загрузка задания...</div>
      </div>
    );
  }

  if (!reminder) {
    return (
      <div className="card shadow-sm">
        <div className="card-body">
          <h5 className="card-title">Задание не найдено</h5>
          <p className="text-body-secondary small mb-3">
            Возможно, оно уже удалено или недоступно для вашего аккаунта.
          </p>
          {showBackButton && (
            <button type="button" className="btn btn-success btn-sm" onClick={onBackToMenu}>
              К задачам
            </button>
          )}
        </div>
      </div>
    );
  }

  const isSchedule = "kind" in reminder && reminder.kind === "schedule";
  const repeatUntil =
    "repeat_until" in reminder && typeof reminder.repeat_until === "string" && reminder.repeat_until
      ? reminder.repeat_until
      : null;

  const sortedBranches = [...reminder.branches].sort((a, b) => a.sort_order - b.sort_order);
  const isConditional =
    !isSchedule &&
    (reminder.allow_manual_number ||
      sortedBranches.some((b) => b.min_value !== null || b.max_value !== null));

  const trimmedVal = enteredValue.trim();
  const parsedVal =
    trimmedVal !== "" && Number.isFinite(Number(trimmedVal)) ? Number(trimmedVal) : null;

  const matchedBranch =
    parsedVal !== null
      ? sortedBranches.find((b) => {
          const minOk = b.min_value === null || b.min_value === undefined || parsedVal >= b.min_value;
          const maxOk = b.max_value === null || b.max_value === undefined || parsedVal <= b.max_value;
          return minOk && maxOk;
        }) ?? null
      : null;

  const isDone = reminder.status !== "waiting";
  const chosenBranch = sortedBranches.find((b) => b.id === reminder.selected_branch_id);

  const handleCheckCondition = () => {
    setLocalError(null);
    if (parsedVal === null) {
      setConditionChecked(false);
      setLocalError("Введите числовое значение.");
      return;
    }
    setConditionChecked(true);
  };

  const handleConditionalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (parsedVal === null) {
      setConditionChecked(false);
      setLocalError("Введите числовое значение.");
      return;
    }
    await onSubmitConditional(reminder, parsedVal, complaints.trim() || null);
  };

  const statusBadgeClass =
    reminder.status === "waiting"
      ? "text-bg-warning"
      : reminder.status === "answered"
      ? "text-bg-success"
      : reminder.status === "cancelled"
      ? "text-bg-secondary"
      : "text-bg-danger";

  const statusBadgeText =
    reminder.status === "waiting"
      ? isSchedule
        ? "График приёма"
        : "Ожидает отметки"
      : reminder.status === "answered"
      ? "Выполнено"
      : reminder.status === "cancelled"
      ? "Остановлено"
      : "Просрочено";

  return (
    <div className="card shadow-sm">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center mb-3">
          {showBackButton ? (
            <button type="button" className="btn btn-outline-success btn-sm" onClick={onBackToMenu}>
              ← К задачам
            </button>
          ) : (
            <span className="small text-body-secondary">
              {isSchedule ? "График приёма" : "Отметка задания"}
            </span>
          )}
          <div className="d-flex align-items-center gap-2 flex-wrap">
            {isSchedule && (
              <span className="badge text-bg-info">Только просмотр</span>
            )}
            {reminder.repeat_mode === "daily" && (
              <span className="badge text-bg-secondary">Ежедневно</span>
            )}
            <span className={`badge ${statusBadgeClass}`}>{statusBadgeText}</span>
          </div>
        </div>

        <h4 className="card-title mb-2">{reminder.title}</h4>
        <div className="small text-body-secondary mb-3">
          {isSchedule ? (
            <>Время: {formatDateTime(reminder.remind_at || reminder.deadline_at)}</>
          ) : (
            <>Дедлайн: {formatDateTime(reminder.deadline_at)}</>
          )}
          {repeatUntil && (
            <> • До {formatDateTime(repeatUntil)} включительно</>
          )}
        </div>

        {localError && (
          <div className="alert alert-danger py-2 small" role="alert">
            {localError}
          </div>
        )}

        {isSchedule ? (
          <div className="p-3 rounded border">
            <div className="fw-medium mb-1">Режим просмотра расписания</div>
            <div className="small text-body-secondary">
              Этот пункт настроен как график приёма: подтверждение и ввод значений не требуются.
            </div>
          </div>
        ) : isDone ? (
          <div className="p-3 rounded border">
            <div className="fw-medium mb-1">
              {reminder.status === "answered"
                ? "Задание отмечено"
                : reminder.status === "cancelled"
                ? "Задание остановлено"
                : "Время задания истекло"}
            </div>
            {reminder.entered_value !== null && (
              <div className="small">Введённое значение: {reminder.entered_value}</div>
            )}
            {chosenBranch && (
              <div className="small">Результат: {chosenBranch.user_reply || chosenBranch.label}</div>
            )}
            {reminder.answered_at && (
              <div className="small text-body-secondary mt-1">
                Отмечено: {formatDateTime(reminder.answered_at)}
              </div>
            )}
          </div>
        ) : isConditional ? (
          <form onSubmit={(e) => void handleConditionalSubmit(e)}>
            <div className="mb-3">
              <label className="form-label small text-body-secondary">Введите показатель</label>
              <div className="input-group">
                <input
                  type="number"
                  step="any"
                  className="form-control form-control-lg"
                  value={enteredValue}
                  onChange={(e) => {
                    setEnteredValue(e.target.value);
                    if (conditionChecked) {
                      setConditionChecked(false);
                    }
                  }}
                  placeholder="Например, 100"
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="btn btn-outline-success"
                  onClick={handleCheckCondition}
                  disabled={submitting}
                >
                  Проверить условие
                </button>
              </div>
            </div>

            {conditionChecked && parsedVal !== null && (
              <>
                {matchedBranch ? (
                  <div className="alert alert-success py-2 px-3 small mb-3">
                    Действие по условию: <strong>{matchedBranch.user_reply || matchedBranch.label}</strong>
                  </div>
                ) : (
                  <div className="alert alert-warning py-2 px-3 small mb-3">
                    Для значения <strong>{parsedVal}</strong> не настроено отдельного действия.
                  </div>
                )}

                <div className="mb-3">
                  <label className="form-label small text-body-secondary">
                    Жалобы / самочувствие
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    value={complaints}
                    onChange={(e) => setComplaints(e.target.value)}
                    placeholder="Необязательно"
                    disabled={submitting}
                  />
                </div>

                <button type="submit" className="btn btn-success w-100" disabled={submitting}>
                  {submitting ? "Сохранение..." : "Отметить выполненным"}
                </button>
              </>
            )}
          </form>
        ) : (
          <div>
            <div className="mb-3">
              <label className="form-label small text-body-secondary">Жалобы / самочувствие</label>
              <input
                type="text"
                className="form-control"
                value={complaints}
                onChange={(e) => setComplaints(e.target.value)}
                placeholder="Необязательно"
                disabled={submitting}
              />
            </div>

            <div className="d-grid gap-2">
              {sortedBranches.map((branch, idx) => (
                <button
                  key={branch.id}
                  type="button"
                  className={`btn ${idx === 0 ? "btn-success" : "btn-outline-success"}`}
                  disabled={submitting}
                  onClick={() =>
                    void onSubmitSimple(reminder, branch.id, complaints.trim() || null)
                  }
                >
                  {submitting ? "Отправка..." : branch.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
