import type { Reminder } from "../types";
import { styles } from "../styles";
import { formatDateTime } from "../utils";

interface RecipientTabProps {
  waitingReminders: Reminder[];
  historyReminders: Reminder[];
  selectedBranchByReminder: Record<string, string>;
  enteredValueByReminder: Record<string, string>;
  submittingReminderId: string | null;
  onSelectBranch: (reminderId: string, branchId: string) => void;
  onChangeValue: (reminderId: string, value: string) => void;
  onSubmitAnswer: (reminder: Reminder) => void;
}

export function RecipientTab({
  waitingReminders,
  historyReminders,
  selectedBranchByReminder,
  enteredValueByReminder,
  submittingReminderId,
  onSelectBranch,
  onChangeValue,
  onSubmitAnswer,
}: RecipientTabProps) {
  return (
    <section style={styles.section}>
      <h2 style={styles.h2}>Ожидают ответа (waiting)</h2>
      {waitingReminders.length === 0 ? (
        <p style={styles.muted}>Активных напоминаний в ожидании ответа нет.</p>
      ) : (
        <div style={styles.stack}>
          {waitingReminders.map((r) => {
            const sorted = [...r.branches].sort((a, b) => a.sort_order - b.sort_order);
            const activeBranchId = selectedBranchByReminder[r.id] ?? sorted[0]?.id ?? "";
            const activeBranch = sorted.find((b) => b.id === activeBranchId) ?? null;
            const showNumberField =
              r.allow_manual_number ||
              (activeBranch !== null &&
                (activeBranch.min_value !== null || activeBranch.max_value !== null));

            return (
              <article key={r.id} style={styles.card}>
                <div style={styles.cardTop}>
                  <strong>{r.title}</strong>
                  <span style={styles.statusWaiting}>waiting</span>
                </div>
                <p style={styles.muted}>
                  От: {r.owner_telegram_id} • Дедлайн: {formatDateTime(r.deadline_at)}
                </p>

                <div style={styles.fieldGroup}>
                  <span style={styles.labelText}>Выберите ветку ответа:</span>
                  <div style={styles.branchList}>
                    {sorted.map((b) => (
                      <label key={b.id} style={styles.branchOption}>
                        <input
                          type="radio"
                          name={`branch-${r.id}`}
                          checked={activeBranchId === b.id}
                          onChange={() => onSelectBranch(r.id, b.id)}
                        />
                        <span>
                          {b.label}
                          {(b.min_value !== null || b.max_value !== null) && (
                            <small style={styles.muted}>
                              {" "}
                              ({b.min_value ?? "−∞"} .. {b.max_value ?? "+∞"})
                            </small>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                {showNumberField && (
                  <label style={styles.fieldGroup}>
                    <span style={styles.labelText}>
                      Числовое значение
                      {activeBranch?.min_value !== null && activeBranch?.min_value !== undefined
                        ? ` (от ${activeBranch.min_value}`
                        : ""}
                      {activeBranch?.max_value !== null && activeBranch?.max_value !== undefined
                        ? `${activeBranch?.min_value !== null ? ", до " : " (до "}${activeBranch.max_value})`
                        : activeBranch?.min_value !== null && activeBranch?.min_value !== undefined
                        ? ")"
                        : ""}
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={enteredValueByReminder[r.id] ?? ""}
                      onChange={(e) => onChangeValue(r.id, e.target.value)}
                      style={styles.input}
                      placeholder="Введите число"
                    />
                  </label>
                )}

                {activeBranch?.user_reply && (
                  <p style={styles.previewReply}>
                    Ответ после нажатия: «{activeBranch.user_reply}»
                  </p>
                )}

                <button
                  type="button"
                  style={styles.primaryBtn}
                  disabled={submittingReminderId === r.id}
                  onClick={() => onSubmitAnswer(r)}
                >
                  {submittingReminderId === r.id ? "Отправка..." : "Подтвердить ответ"}
                </button>
              </article>
            );
          })}
        </div>
      )}

      <h2 style={{ ...styles.h2, marginTop: 24 }}>История (answered / expired)</h2>
      {historyReminders.length === 0 ? (
        <p style={styles.muted}>Завершённых или просроченных напоминаний пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {historyReminders.map((r) => (
            <article key={r.id} style={styles.cardMuted}>
              <div style={styles.cardTop}>
                <strong>{r.title}</strong>
                <span
                  style={r.status === "answered" ? styles.statusAnswered : styles.statusExpired}
                >
                  {r.status}
                </span>
              </div>
              <p style={styles.muted}>
                Дедлайн: {formatDateTime(r.deadline_at)} • Ответ: {formatDateTime(r.answered_at)}
                {r.entered_value !== null ? ` • Значение: ${r.entered_value}` : ""}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
