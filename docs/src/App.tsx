import React, { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import {
  BranchDraft,
  ContactItem,
  MeInfo,
  ReminderIncoming,
  ReminderSent,
} from "./types";

const DEFAULT_BRANCHES: BranchDraft[] = [
  {
    branch_key: "done",
    label: "Принял / Выполнено",
    min_value: null,
    max_value: null,
    user_reply: "Отметка сохранена",
    report_note: "Выполнено вовремя",
  },
  {
    branch_key: "skip",
    label: "Пропустил",
    min_value: null,
    max_value: null,
    user_reply: "Пропуск зафиксирован",
    report_note: "Не выполнено",
  },
];

function toLocalInputDefault(): string {
  const dt = new Date(Date.now() + 60 * 60 * 1000);
  dt.setMinutes(dt.getMinutes() - dt.getTimezoneOffset());
  return dt.toISOString().slice(0, 16);
}

export function App() {
  const [tab, setTab] = useState<"my" | "create" | "sent">("my");
  const [me, setMe] = useState<MeInfo | null>(null);
  const [incoming, setIncoming] = useState<ReminderIncoming[]>([]);
  const [sent, setSent] = useState<ReminderSent[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [selfMode, setSelfMode] = useState(true);
  const [recipientTelegramId, setRecipientTelegramId] = useState<string>("");
  const [recipientName, setRecipientName] = useState<string>("");
  const [title, setTitle] = useState<string>("");
  const [deadlineLocal, setDeadlineLocal] = useState<string>(toLocalInputDefault);
  const [allowManualNumber, setAllowManualNumber] = useState<boolean>(false);
  const [branches, setBranches] = useState<BranchDraft[]>(DEFAULT_BRANCHES);
  const [submitting, setSubmitting] = useState(false);

  const [numberInputs, setNumberInputs] = useState<Record<string, string>>({});

  const highlightedId = useMemo(() => {
    const startParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param;
    if (startParam?.startsWith("rem_")) return startParam.slice(4);
    const qp = new URLSearchParams(window.location.search).get("startapp");
    if (qp?.startsWith("rem_")) return qp.slice(4);
    return null;
  }, []);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [meData, myList, sentList, contactList] = await Promise.all([
        api.getMe(),
        api.getMyReminders(),
        api.getSentReminders(),
        api.getContacts(),
      ]);
      setMe(meData);
      setIncoming(myList);
      setSent(sentList);
      setContacts(contactList);
      if (selfMode) {
        setRecipientTelegramId(String(meData.telegram_id));
        setRecipientName(meData.first_name || "Я");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка загрузки данных");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
    void loadAll();
  }, []);

  useEffect(() => {
    if (selfMode && me) {
      setRecipientTelegramId(String(me.telegram_id));
      setRecipientName(me.first_name || "Я");
    }
  }, [selfMode, me]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setToast(null);

    const targetId = Number(recipientTelegramId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      setError("Укажите корректный числовой Telegram ID получателя");
      return;
    }
    if (!title.trim()) {
      setError("Введите текст напоминания");
      return;
    }
    const deadlineDate = new Date(deadlineLocal);
    if (Number.isNaN(deadlineDate.getTime()) || deadlineDate.getTime() <= Date.now()) {
      setError("Дедлайн должен быть в будущем");
      return;
    }

    setSubmitting(true);
    try {
      await api.createReminder({
        recipient_telegram_id: targetId,
        recipient_name: (recipientName || "Получатель").trim(),
        title: title.trim(),
        deadline_at: deadlineDate.toISOString(),
        allow_manual_number: allowManualNumber,
        branches: branches.map((b, idx) => ({
          ...b,
          branch_key: b.branch_key.trim() || `branch_${idx + 1}`,
          label: b.label.trim() || `Вариант ${idx + 1}`,
        })),
      });

      if (!selfMode && me && targetId !== me.telegram_id) {
        await api.addContact({
          display_name: (recipientName || String(targetId)).trim(),
          recipient_telegram_id: targetId,
        });
      }

      setTitle("");
      setToast("Напоминание создано и отправлено");
      await loadAll();
      setTab("my");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать напоминание");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRespond(
    reminderId: string,
    payload: { branch_key?: string; number_value?: number | null }
  ) {
    setError(null);
    setToast(null);
    try {
      const res = await api.respondReminder(reminderId, payload);
      setToast(res.user_reply || `Ответ сохранён: ${res.branch_label}`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить ответ");
    }
  }

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>PillScheduler</h2>
          <small style={{ opacity: 0.7 }}>
            {me ? `${me.first_name || "Пользователь"} · ID ${me.telegram_id}` : "Подключение..."}
          </small>
        </div>
        <button type="button" onClick={() => void loadAll()} disabled={loading}>
          Обновить
        </button>
      </header>

      <nav style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 16 }}>
        <button type="button" onClick={() => setTab("my")}>
          Мои ({incoming.length})
        </button>
        <button type="button" onClick={() => setTab("create")}>
          Создать
        </button>
        <button type="button" onClick={() => setTab("sent")}>
          Созданные ({sent.length})
        </button>
      </nav>

      {error && (
        <div style={{ padding: 10, marginBottom: 12, background: "#fee2e2", color: "#991b1b", borderRadius: 8 }}>
          {error}
        </div>
      )}
      {toast && (
        <div style={{ padding: 10, marginBottom: 12, background: "#dcfce7", color: "#166534", borderRadius: 8 }}>
          {toast}
        </div>
      )}

      {loading && <p>Загрузка...</p>}

      {!loading && tab === "my" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {incoming.length === 0 && <p>Напоминаний пока нет.</p>}
          {incoming.map((rem) => {
            const isHighlighted = highlightedId === rem.id;
            const numValStr = numberInputs[rem.id] ?? "";
            return (
              <div
                key={rem.id}
                style={{
                  border: isHighlighted ? "2px solid #2563eb" : "1px solid #cbd5e1",
                  borderRadius: 10,
                  padding: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>{rem.title}</strong>
                  <span>{rem.status}</span>
                </div>
                <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>
                  Дедлайн: {new Date(rem.deadline_at).toLocaleString()}
                </div>

                {rem.status === "waiting" && (
                  <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {rem.branches.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => void handleRespond(rem.id, { branch_key: b.branch_key })}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>

                    {rem.allow_manual_number && (
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          type="number"
                          step="any"
                          placeholder="Введите число"
                          value={numValStr}
                          onChange={(e) =>
                            setNumberInputs((prev) => ({ ...prev, [rem.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = Number(numValStr);
                            if (Number.isNaN(parsed) || numValStr.trim() === "") {
                              setError("Введите числовое значение");
                              return;
                            }
                            void handleRespond(rem.id, { number_value: parsed });
                          }}
                        >
                          Отправить число
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {rem.status !== "waiting" && (
                  <div style={{ fontSize: 13, marginTop: 8 }}>
                    {rem.entered_value !== null ? `Значение: ${rem.entered_value} · ` : ""}
                    {rem.answered_at ? `Ответ: ${new Date(rem.answered_at).toLocaleString()}` : ""}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && tab === "create" && (
        <form onSubmit={(e) => void handleCreate(e)} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={selfMode}
              onChange={(e) => setSelfMode(e.target.checked)}
            />
            Напоминание самому себе
          </label>

          {!selfMode && contacts.length > 0 && (
            <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              Быстрый выбор контакта:
              <select
                defaultValue=""
                onChange={(e) => {
                  const found = contacts.find((c) => String(c.recipient_telegram_id) === e.target.value);
                  if (found) {
                    setRecipientTelegramId(String(found.recipient_telegram_id));
                    setRecipientName(found.display_name);
                  }
                }}
              >
                <option value="">— выберите контакт —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.recipient_telegram_id}>
                    {c.display_name} ({c.recipient_telegram_id})
                  </option>
                ))}
              </select>
            </label>
          )}

          {!selfMode && (
            <>
              <input
                type="number"
                placeholder="Telegram ID получателя"
                value={recipientTelegramId}
                onChange={(e) => setRecipientTelegramId(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Имя получателя"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                required
              />
            </>
          )}

          <input
            type="text"
            placeholder="Название / задача"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Дедлайн:
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => setDeadlineLocal(e.target.value)}
              required
            />
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={allowManualNumber}
              onChange={(e) => setAllowManualNumber(e.target.checked)}
            />
            Разрешить ввод числа
          </label>

          <div>
            <strong>Варианты ответа:</strong>
            {branches.map((b, idx) => (
              <div key={b.branch_key + idx} style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <input
                  type="text"
                  placeholder="Кнопка ответа"
                  value={b.label}
                  onChange={(e) => {
                    const next = [...branches];
                    next[idx] = { ...next[idx], label: e.target.value };
                    setBranches(next);
                  }}
                />
                <input
                  type="text"
                  placeholder="Заметка в отчёт"
                  value={b.report_note}
                  onChange={(e) => {
                    const next = [...branches];
                    next[idx] = { ...next[idx], report_note: e.target.value };
                    setBranches(next);
                  }}
                />
              </div>
            ))}
          </div>

          <button type="submit" disabled={submitting}>
            {submitting ? "Сохранение..." : "Создать напоминание"}
          </button>
        </form>
      )}

      {!loading && tab === "sent" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {sent.length === 0 && <p>Созданных заданий пока нет.</p>}
          {sent.map((item) => (
            <div key={item.id} style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>{item.title}</strong>
                <span>{item.status}</span>
              </div>
              <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>
                Кому: {item.recipient_name} ({item.recipient_telegram_id}) · Дедлайн:{" "}
                {new Date(item.deadline_at).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
