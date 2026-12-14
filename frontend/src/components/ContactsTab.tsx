import type React from "react";
import type { Contact } from "../types";
import { styles } from "../styles";

interface ContactsTabProps {
  contacts: Contact[];
  contactName: string;
  contactTgId: string;
  savingContact: boolean;
  onChangeContactName: (value: string) => void;
  onChangeContactTgId: (value: string) => void;
  onAddContact: (e: React.FormEvent) => void;
  onPickContactForReminder: (contact: Contact) => void;
}

export function ContactsTab({
  contacts,
  contactName,
  contactTgId,
  savingContact,
  onChangeContactName,
  onChangeContactTgId,
  onAddContact,
  onPickContactForReminder,
}: ContactsTabProps) {
  return (
    <section style={styles.section}>
      <form onSubmit={onAddContact} style={styles.card}>
        <h2 style={styles.h2}>Добавить контакт</h2>
        <div style={styles.grid2}>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Имя (display_name)</span>
            <input
              type="text"
              value={contactName}
              onChange={(e) => onChangeContactName(e.target.value)}
              placeholder="Имя получателя"
              style={styles.input}
            />
          </label>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Telegram ID (recipient_telegram_id)</span>
            <input
              type="number"
              value={contactTgId}
              onChange={(e) => onChangeContactTgId(e.target.value)}
              placeholder="123456789"
              style={styles.input}
            />
          </label>
        </div>
        <button type="submit" style={styles.primaryBtn} disabled={savingContact}>
          {savingContact ? "Сохранение..." : "Сохранить контакт"}
        </button>
      </form>

      <h2 style={{ ...styles.h2, marginTop: 24 }}>Список контактов</h2>
      {contacts.length === 0 ? (
        <p style={styles.muted}>Сохранённых контактов пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {contacts.map((c) => (
            <div key={c.id} style={styles.contactRow}>
              <div>
                <strong>{c.display_name}</strong>
                <div style={styles.muted}>ID: {c.recipient_telegram_id}</div>
              </div>
              <button
                type="button"
                style={styles.ghostBtn}
                onClick={() => onPickContactForReminder(c)}
              >
                Выбрать для напоминания
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
