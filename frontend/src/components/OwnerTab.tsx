import type React from "react";
import type { BranchDraft, Contact, Reminder } from "../types";
import { styles } from "../styles";
import { formatDateTime } from "../utils";

interface OwnerTabProps {
  contacts: Contact[];
  ownedReminders: Reminder[];
  selectedContactId: string;
  recipientName: string;
  recipientTgId: string;
  title: string;
  deadlineLocal: string;
  allowManualNumber: boolean;
  branchesDraft: BranchDraft[];
  creatingReminder: boolean;
  onSelectContact: (contactId: string) => void;
  onChangeRecipientName: (value: string) => void;
  onChangeRecipientTgId: (value: string) => void;
  onChangeTitle: (value: string) => void;
  onChangeDeadlineLocal: (value: string) => void;
  onChangeAllowManualNumber: (checked: boolean) => void;
  onUpdateBranchDraft: (idx: number, field: keyof BranchDraft, value: string) => void;
  onAddBranchDraft: () => void;
  onRemoveBranchDraft: (idx: number) => void;
  onCreateReminder: (e: React.FormEvent) => void;
}

export function OwnerTab({
  contacts,
  ownedReminders,
  selectedContactId,
  recipientName,
  recipientTgId,
  title,
  deadlineLocal,
  allowManualNumber,
  branchesDraft,
  creatingReminder,
  onSelectContact,
  onChangeRecipientName,
  onChangeRecipientTgId,
  onChangeTitle,
  onChangeDeadlineLocal,
  onChangeAllowManualNumber,
  onUpdateBranchDraft,
  onAddBranchDraft,
  onRemoveBranchDraft,
  onCreateReminder,
}: OwnerTabProps) {
  return (
    <section style={styles.section}>
      <form onSubmit={onCreateReminder} style={styles.card}>
        <h2 style={styles.h2}>Новое напоминание</h2>

        {contacts.length > 0 && (
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Быстрый выбор из контактов</span>
            <select
              value={selectedContactId}
              onChange={(e) => onSelectContact(e.target.value)}
              style={styles.input}
            >
              <option value="">— выбрать контакт —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name} ({c.recipient_telegram_id})
                </option>
              ))}
            </select>
          </label>
        )}

        <div style={styles.grid2}>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Имя получателя</span>
            <input
              type="text"
              value={recipientName}
              onChange={(e) => onChangeRecipientName(e.target.value)}
              placeholder="Например, Алексей"
              style={styles.input}
            />
          </label>

          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Telegram ID получателя</span>
            <input
              type="number"
              value={recipientTgId}
              onChange={(e) => onChangeRecipientTgId(e.target.value)}
              style={styles.input}
            />
          </label>
        </div>

        <label style={styles.fieldGroup}>
          <span style={styles.labelText}>Название / задача (title)</span>
          <input
            type="text"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Например, Утренний приём препарата"
            style={styles.input}
          />
        </label>

        <div style={styles.grid2}>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Дедлайн (deadline_at)</span>
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => onChangeDeadlineLocal(e.target.value)}
              style={styles.input}
            />
          </label>

          <label style={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={allowManualNumber}
              onChange={(e) => onChangeAllowManualNumber(e.target.checked)}
            />
            <span>Разрешить ручной ввод числа (allow_manual_number)</span>
          </label>
        </div>

        <div style={styles.fieldGroup}>
          <div style={styles.cardTop}>
            <span style={styles.labelText}>Ветки сценария (reminder_branches)</span>
            <button type="button" style={styles.ghostBtn} onClick={onAddBranchDraft}>
              + Добавить ветку
            </button>
          </div>

          <div style={styles.stack}>
            {branchesDraft.map((b, idx) => (
              <div key={idx} style={styles.branchCard}>
                <div style={styles.cardTop}>
                  <strong>
                    Ветка #{idx + 1} (sort_order: {idx})
                  </strong>
                  {branchesDraft.length > 1 && (
                    <button
                      type="button"
                      style={styles.dangerBtn}
                      onClick={() => onRemoveBranchDraft(idx)}
                    >
                      Удалить
                    </button>
                  )}
                </div>

                <div style={styles.grid2}>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>Ключ (branch_key)</span>
                    <input
                      type="text"
                      value={b.branch_key}
                      onChange={(e) => onUpdateBranchDraft(idx, "branch_key", e.target.value)}
                      style={styles.input}
                    />
                  </label>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>Кнопка / подпись (label)</span>
                    <input
                      type="text"
                      value={b.label}
                      onChange={(e) => onUpdateBranchDraft(idx, "label", e.target.value)}
                      placeholder="Принял"
                      style={styles.input}
                    />
                  </label>
                </div>

                <div style={styles.grid2}>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>min_value</span>
                    <input
                      type="number"
                      step="any"
                      value={b.min_value}
                      onChange={(e) => onUpdateBranchDraft(idx, "min_value", e.target.value)}
                      placeholder="не задан"
                      style={styles.input}
                    />
                  </label>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>max_value</span>
                    <input
                      type="number"
                      step="any"
                      value={b.max_value}
                      onChange={(e) => onUpdateBranchDraft(idx, "max_value", e.target.value)}
                      placeholder="не задан"
                      style={styles.input}
                    />
                  </label>
                </div>

                <div style={styles.grid2}>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>Ответ получателю (user_reply)</span>
                    <input
                      type="text"
                      value={b.user_reply}
                      onChange={(e) => onUpdateBranchDraft(idx, "user_reply", e.target.value)}
                      style={styles.input}
                    />
                  </label>
                  <label style={styles.fieldGroup}>
                    <span style={styles.smallLabel}>Заметка в отчёт (report_note)</span>
                    <input
                      type="text"
                      value={b.report_note}
                      onChange={(e) => onUpdateBranchDraft(idx, "report_note", e.target.value)}
                      style={styles.input}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        <button type="submit" style={styles.primaryBtn} disabled={creatingReminder}>
          {creatingReminder ? "Создание..." : "Создать напоминание"}
        </button>
      </form>

      <h2 style={{ ...styles.h2, marginTop: 24 }}>Созданные мной напоминания</h2>
      {ownedReminders.length === 0 ? (
        <p style={styles.muted}>Напоминаний пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {ownedReminders.map((r) => {
            const chosenBranch = r.branches.find((b) => b.id === r.selected_branch_id);
            return (
              <article key={r.id} style={styles.card}>
                <div style={styles.cardTop}>
                  <strong>{r.title}</strong>
                  <span
                    style={
                      r.status === "waiting"
                        ? styles.statusWaiting
                        : r.status === "answered"
                        ? styles.statusAnswered
                        : styles.statusExpired
                    }
                  >
                    {r.status}
                  </span>
                </div>
                <p style={styles.muted}>
                  Кому: {r.recipient_name} ({r.recipient_telegram_id}) • Дедлайн:{" "}
                  {formatDateTime(r.deadline_at)} • Отчёт отправлен: {r.report_sent ? "да" : "нет"}
                </p>
                <p style={styles.muted}>
                  Ветки: {r.branches.length}
                  {chosenBranch
                    ? ` • Выбрано: ${chosenBranch.label} (${chosenBranch.report_note})`
                    : ""}
                  {r.entered_value !== null ? ` • Число: ${r.entered_value}` : ""}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
