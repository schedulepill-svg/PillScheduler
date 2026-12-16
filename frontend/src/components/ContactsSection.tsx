import React, { useEffect, useRef, useState } from "react";
import type { Contact, InviteLinkInfo } from "../types";
import { formatDateTime } from "../utils";

interface ContactsSectionProps {
  contacts: Contact[];
  selectedContactId: string;
  creatingInvite: boolean;
  inviteInfo: InviteLinkInfo | null;
  onCreateInvite: () => void;
  onSelectContact: (contactId: string) => void;
}

const COPY_RESET_MS = 2000;
const SHARE_INVITE_TEXT = "Приглашение в PillScheduler:";
const TELEGRAM_SHARE_BASE_URL = "https://t.me/share/url";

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

function openTelegramTarget(targetUrl: string): void {
  try {
    if (typeof window.Telegram?.WebApp?.openTelegramLink === "function") {
      window.Telegram.WebApp.openTelegramLink(targetUrl);
      return;
    }
  } catch {
    // Переходим к window.open при ошибке моста
  }
  window.open(targetUrl, "_blank", "noopener,noreferrer");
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
  const [copyFailed, setCopyFailed] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCopied(false);
    setCopyFailed(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [inviteInfo?.invite_url]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const markCopied = () => {
    setCopyFailed(false);
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), COPY_RESET_MS);
  };

  const handleCopy = async () => {
    if (!inviteInfo?.invite_url) return;
    setCopyFailed(false);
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
      setCopyFailed(true);
    }
  };

  const handleOpenBotChat = () => {
    if (!inviteInfo?.invite_url) return;
    openTelegramTarget(inviteInfo.invite_url);
  };

  const handleShare = () => {
    if (!inviteInfo?.invite_url) return;
    const url = `${TELEGRAM_SHARE_BASE_URL}?url=${encodeURIComponent(
      inviteInfo.invite_url
    )}&text=${encodeURIComponent(SHARE_INVITE_TEXT)}`;
    openTelegramTarget(url);
  };

  return (
    <div className="card shadow-sm">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center mb-3">
          <h5 className="card-title mb-0">Контакты ({contacts.length})</h5>
          <button
            type="button"
            className="btn btn-success btn-sm"
            onClick={onCreateInvite}
            disabled={creatingInvite}
          >
            {creatingInvite ? "Создание..." : "Пригласить"}
          </button>
        </div>

        {inviteInfo && (
          <div className="p-3 rounded border mb-3">
            <div className="small text-body-secondary mb-1">
              Приглашение готово — откройте чат с ботом или отправьте ссылку в Telegram:
            </div>
            <div className="small text-break font-monospace mb-1">{inviteInfo.invite_url}</div>
            {inviteInfo.expires_at && (
              <div className="small text-body-secondary mb-2">
                Действует до: {formatDateTime(inviteInfo.expires_at)}
              </div>
            )}
            <div className="d-flex gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-sm btn-success"
                onClick={() => void handleCopy()}
              >
                {copied ? "Скопировано" : "Скопировать"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-success"
                onClick={handleShare}
              >
                Отправить в Telegram
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-success"
                onClick={handleOpenBotChat}
              >
                Открыть чат с ботом
              </button>
            </div>
            {copyFailed && (
              <div className="small text-danger mt-2">
                Не удалось скопировать автоматически. Выделите ссылку выше или нажмите «Отправить в Telegram».
              </div>
            )}
          </div>
        )}

        {contacts.length === 0 ? (
          <p className="text-body-secondary small mb-0">
            Список контактов пуст. Нажмите «Пригласить», чтобы добавить человека.
          </p>
        ) : (
          <div className="d-flex flex-column gap-2">
            {contacts.map((c) => {
              const isSelected = selectedContactId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectContact(c.id)}
                  className={`btn text-start d-flex justify-content-between align-items-center px-3 py-2 border bg-body-tertiary text-body ${
                    isSelected ? "border-success border-2" : "border-secondary-subtle"
                  }`}
                >
                  <div>
                    <div className="fw-medium">{c.display_name}</div>
                    <small className="text-body-secondary">
                      Telegram ID: {c.recipient_telegram_id}
                    </small>
                  </div>
                  <span className="badge text-bg-success">
                    {isSelected ? "Выбран" : "Создать"}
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
