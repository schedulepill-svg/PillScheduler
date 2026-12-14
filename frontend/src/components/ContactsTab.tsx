import type React from "react";
import { styles } from "../styles";
import type { Contact } from "../types";

export interface InviteLinkInfo {
  token: string;
  invite_url: string;
  expires_at: string;
}

interface ContactsTabProps {
  contacts: Contact[];
  contactName: string;
  contactTgId: string;
  savingContact: boolean;
  creatingInvite: boolean;
  inviteInfo: InviteLinkInfo | null;
  onChangeContactName: (value: string) => void;
  onChangeContactTgId: (value: string) => void;
  onAddContact: (e: React.FormEvent) => void;
  onCreateInvite: () => void;
  onPickContactForReminder: (contact: Contact) => void;
}

export function ContactsTab({
  contacts,
  contactName,
  contactTgId,
  savingContact,
  creatingInvite,
  inviteInfo,
  onChangeContactName,
  onChangeContactTgId,
  onAddContact,
  onCreateInvite,
  onPickContactForReminder,
}: ContactsTabProps) {
  const shareText = inviteInfo
    ? encodeURIComponent(`Приглашение в PillScheduler: ${inviteInfo.invite_url}`)
    : "";
  const shareUrl = inviteInfo
    ? `https://t.me/share/url?url=${encodeURIComponent(inviteInfo.invite_url)}&text=${shareText}`
    : "";

  const handleCopyInvite = async () => {
    if (!inviteInfo?.invite_url) return;
    try {
      await navigator.clipboard.writeText(inviteInfo.invite_url);
    } catch {
      // Fallback если clipboard недоступен
    }
  };

  return (
    <section style={styles.section}>
      <div style={styles.card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h2 style={styles.cardTitle}>Пригласить контакт</h2>
          <button
            type="button"
            style={styles.primaryBtn}
            onClick={onCreateInvite}
            disabled={creatingInvite}
          >
            {creatingInvite ? "Создание..." : "Пригласить"}
          </button>
        </div>

        <p style={styles.mutedText}>
          Нажмите «Пригласить», чтобы создать ссылку с кнопкой. Перешлите её человеку — после
          нажатия кнопки вам в личку придёт сообщение с его данными и кнопкой «Сохранить в
          контакты».
        </p>

        {inviteInfo && (
          <div style={{ marginTop: 12 }}>
            <div style={styles.smallLabel}>Ссылка приглашения (перешлите получателю):</div>
            <input
              type="text"
              readOnly
              value={inviteInfo.invite_url}
              style={{ ...styles.input, marginTop: 4 }}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <button type="button" style={styles.ghostBtn} onClick={() => void handleCopyInvite()}>
                Скопировать ссылку
              </button>
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  ...styles.ghostBtn,
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                Переслать в Telegram
              </a>
            </div>
          </div>
        )}
      </div>

      <form style={styles.card} onSubmit={onAddContact}>
        <h2 style={styles.cardTitle}>Добавить контакт вручную</h2>

        <label style={styles.field}>
          <span style={styles.label}>Имя (display_name)</span>
          <input
            type="text"
            placeholder="Имя получателя"
            value={contactName}
            onChange={(e) => onChangeContactName(e.target.value)}
            style={styles.input}
          />
        </label>

        <label style={styles.field}>
          <span style={styles.label}>Telegram ID (recipient_telegram_id)</span>
          <input
            type="number"
            placeholder="123456789"
            value={contactTgId}
            onChange={(e) => onChangeContactTgId(e.target.value)}
            style={styles.input}
          />
        </label>

        <button type="submit" style={styles.primaryBtn} disabled={savingContact}>
          {savingContact ? "Сохранение..." : "Сохранить контакт"}
        </button>
      </form>

      <div style={styles.card}>
        <h2 style={styles.cardTitle}>Список контактов ({contacts.length})</h2>
        {contacts.length === 0 ? (
          <p style={styles.mutedText}>Контактов пока нет.</p>
        ) : (
          <div style={styles.list}>
            {contacts.map((c) => (
              <div key={c.id} style={styles.listItem}>
                <div>
                  <div style={styles.itemTitle}>{c.display_name}</div>
                  <div style={styles.mutedText}>ID: {c.recipient_telegram_id}</div>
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
      </div>
    </section>
  );
}
