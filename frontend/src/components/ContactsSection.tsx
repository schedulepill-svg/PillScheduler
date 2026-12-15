import React, { useEffect, useRef, useState } from "react";
import type { Contact, InviteLinkInfo } from "../types";

interface ContactsSectionProps {
  contacts: Contact[];
  selectedContactId: string;
  creatingInvite: boolean;
  inviteInfo: InviteLinkInfo | null;
  onCreateInvite: () => void;
  onSelectContact: (contactId: string) => void;
}

function copyTextFallback(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function ContactsSection({
  contacts,
  selectedContactId,
  creatingInvite,
  inviteInfo,
  onCreateInvite,
  onSelectContact,
}: ContactsSectionProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
  }, [inviteInfo?.invite_url]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const markCopied = () => {
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const handleCopy = async () => {
    if (!inviteInfo?.invite_url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteInfo.invite_url);
        markCopied();
        return;
      }
    } catch {
      // Переходим к резервному способу копирования ниже
    }
    if (copyTextFallback(inviteInfo.invite_url)) {
      markCopied();
    } else {
      setCopied(false);
    }
  };

  const handleShare = () => {
    if (!inviteInfo?.invite_url) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(
      inviteInfo.invite_url
    )}&text=${encodeURIComponent("Приглашение в PillScheduler")}`;

    if (typeof window.Telegram?.WebApp?.openTelegramLink === "function") {
      window.Telegram.WebApp.openTelegramLink(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="card shadow-sm border-0">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h5 className="card-title mb-0">Контакты ({contacts.length})</h5>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onCreateInvite}
            disabled={creatingInvite}
          >
            {creatingInvite ? "Создание..." : "Пригласить"}
          </button>
        </div>

        {inviteInfo && (
          <div className="p-3 bg-light rounded border mb-3">
            <div className="small text-muted mb-1">Ссылка для приглашения:</div>
            <input
              type="text"
              readOnly
              className="form-control form-control-sm mb-2"
              value={inviteInfo.invite_url}
            />
            <div className="d-flex gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => void handleCopy()}
              >
                {copied ? "Скопировано" : "Скопировать"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={handleShare}
              >
                Отправить в Telegram
              </button>
            </div>
          </div>
        )}

        {contacts.length === 0 ? (
          <p className="text-muted small mb-0">
            Список контактов пуст. Нажмите «Пригласить», чтобы добавить человека.
          </p>
        ) : (
          <div className="list-group list-group-flush">
            {contacts.map((c) => {
              const active = selectedContactId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectContact(c.id)}
                  className={`list-group-item list-group-item-action d-flex justify-content-between align-items-center px-2 ${
                    active ? "active" : ""
                  }`}
                >
                  <div>
                    <div className="fw-medium">{c.display_name}</div>
                    <small className={active ? "text-white-50" : "text-muted"}>
                      Telegram ID: {c.recipient_telegram_id}
                    </small>
                  </div>
                  <span className={`badge ${active ? "bg-light text-primary" : "bg-secondary"}`}>
                    Создать
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
