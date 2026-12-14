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
      <h2 style={styles.h2}>Ожидают ответа</h2>
      {waitingReminders.length === 0 ? (
        <p style={styles.muted}>Активных напоминаний пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {waitingReminders.map((r) => {
            const sorted = [...r.branches].sort((a, b) => a.sort_order - b.sort_order);
            const hasNumericConditions = sorted.some(
              (b) => b.min_value !== null || b.max_value !== null
            );
            const showNumberField = r.allow_manual_number || hasNumericConditions;

            const rawVal = (enteredValueByReminder[r.id] ?? "").trim();
            const parsedVal = rawVal !== "" && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;

            const matchedBranch =
              parsedVal !== null
                ? sorted.find((b) => {
                    const minOk = b.min_value === null || b.min_value === undefined || parsedVal >= b.min_value;
                    const maxOk = b.max_value === null || b.max_value === undefined || parsedVal <= b.max_value;
                    return minOk && maxOk;
                  }) ?? null
                : null;

            const activeBranchId =
              matchedBranch?.id ?? selectedBranchByReminder[r.id] ?? sorted[0]?.id ?? "";
            const activeBranch = sorted.find((b) => b.id === activeBranchId) ?? null;

            return (
              <article key={r.id} style={styles.card}>
                <div style={styles.cardTop}>
                  <strong>{r.title}</strong>
                  <span style={styles.statusWaiting}>ожидает</span>
                </div>
                <p style={styles.muted}>
                  Дедлайн: {formatDateTime(r.deadline_at)}
                </p>

                {showNumberField ? (
                  <label style={styles.fieldGroup}>
                    <span style={styles.labelText}>Введите значение</span>
                    <input
                      type="number"
                      step="any"
                      value={enteredValueByReminder[r.id] ?? ""}
                      onChange={(e) => onChangeValue(r.id, e.target.value)}
                      style={styles.input}
                      placeholder="Например, 100"
                    />
                  </label>
                ) : (
                  <div style={styles.fieldGroup}>
                    <span style={styles.labelText}>Выберите вариант:</span>
                    <div style={styles.branchList}>
                      {sorted.map((b) => (
                        <label key={b.id} style={styles.branchOption}>
                          <input
                            type="radio"
                            name={`branch-${r.id}`}
                            checked={activeBranchId === b.id}
                            onChange={() => onSelectBranch(r.id, b.id)}
                          />
                          <span>{b.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {(!hasNumericConditions || parsedVal !== null) && activeBranch?.user_reply && (
                  <p style={styles.previewReply}>
                    Действие: «{activeBranch.user_reply}»
                  </p>
                )}

                <button
                  type="button"
                  style={styles.primaryBtn}
                  disabled={submittingReminderId === r.id}
                  onClick={() => onSubmitAnswer(r)}
                >
                  {submittingReminderId === r.id ? "Отправка..." : "Отправить"}
                </button>
              </article>
            );
          })}
        </div>
      )}

      <h2 style={{ ...styles.h2, marginTop: 24 }}>История</h2>
      {historyReminders.length === 0 ? (
        <p style={styles.muted}>Завершённых напоминаний пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {historyReminders.map((r) => {
            const chosenBranch = r.branches.find((b) => b.id === r.selected_branch_id);
            return (
              <article key={r.id} style={styles.cardMuted}>
                <div style={styles.cardTop}>
                  <strong>{r.title}</strong>
                  <span
                    style={r.status === "answered" ? styles.statusAnswered : styles.statusExpired}
                  >
                    {r.status === "answered" ? "выполнено" : "просрочено"}
                  </span>
                </div>
                <p style={styles.muted}>
                  Ответ: {formatDateTime(r.answered_at)}
                  {r.entered_value !== null ? ` • Значение: ${r.entered_value}` : ""}
                  {chosenBranch?.user_reply ? ` • ${chosenBranch.user_reply}` : ""}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
