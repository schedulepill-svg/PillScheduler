import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnswersTab } from "./components/AnswersTab";
import { CreateTab } from "./components/CreateTab";
import { TasksTab } from "./components/TasksTab";
import type { BranchDraft, Contact, InviteLinkInfo, Reminder } from "./types";

type ActiveMenu = "create" | "answers" | "tasks";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ?? "";

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function App() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const deepLinkReminderId = searchParams.get("reminder_id");

  const [activeTab, setActiveTab] = useState<ActiveMenu>(deepLinkReminderId ? "tasks" : "create");
  const [userId, setUserId] = useState<number | null>(null);
  const [initData, setInitData] = useState<string>("");

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [ownedReminders, setOwnedReminders] = useState<Reminder[]>([]);
  const [incomingReminders, setIncomingReminders] = useState<Reminder[]>([]);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Инвайты
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<InviteLinkInfo | null>(null);

  // Форма создания
  const [selectedContactId, setSelectedContactId] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientTgId, setRecipientTgId] = useState("");
  const [title, setTitle] = useState("");
  const [remindAtLocal, setRemindAtLocal] = useState(() => toLocalInputValue(new Date()));
  const [deadlineLocal, setDeadlineLocal] = useState(() =>
    toLocalInputValue(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [allowManualNumber, setAllowManualNumber] = useState(false);
  const [branchesDraft, setBranchesDraft] = useState<BranchDraft[]>([]);
  const [creatingReminder, setCreatingReminder] = useState(false);

  // Ответы на задачи
  const [enteredValueByReminder, setEnteredValueByReminder] = useState<Record<string, string>>({});
  const [complaintsByReminder, setComplaintsByReminder] = useState<Record<string, string>>({});
  const [submittingReminderId, setSubmittingReminderId] = useState<string | null>(null);

  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (tg) {
      tg.ready();
      tg.expand();
      const rawInit = tg.initData || "";
      setInitData(rawInit);
      const uid = tg.initDataUnsafe?.user?.id;
      if (typeof uid === "number") {
        setUserId(uid);
        return;
      }
    }
    const queryUid = Number(searchParams.get("user_id"));
    if (Number.isFinite(queryUid) && queryUid > 0) {
      setUserId(queryUid);
    }
  }, [searchParams]);

  const apiFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      const headers = new Headers(init?.headers ?? {});
      if (!headers.has("Content-Type") && init?.body) {
        headers.set("Content-Type", "application/json");
      }
      if (initData) {
        headers.set("X-Telegram-Init-Data", initData);
      }
      const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const data = (await res.json()) as { detail?: string };
          if (data.detail) msg = data.detail;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      return (await res.json()) as T;
    },
    [initData]
  );

  const loadAll = useCallback(async () => {
    if (!userId) return;
    try {
      const [cList, owned, incoming] = await Promise.all([
        apiFetch<Contact[]>(`/api/contacts?owner_telegram_id=${userId}`),
        apiFetch<Reminder[]>(`/api/reminders/owned?owner_telegram_id=${userId}`),
        apiFetch<Reminder[]>(`/api/reminders/incoming?recipient_telegram_id=${userId}`),
      ]);
      setContacts(cList);
      setOwnedReminders(owned);
      setIncomingReminders(incoming);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Ошибка загрузки данных");
    }
  }, [apiFetch, userId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectContact = (contactId: string) => {
    setSelectedContactId(contactId);
    const found = contacts.find((c) => c.id === contactId);
    if (found) {
      setRecipientName(found.display_name);
      setRecipientTgId(String(found.recipient_telegram_id));
    }
  };

  const handleCreateInvite = async () => {
    if (!userId) return;
    setCreatingInvite(true);
    setBannerError(null);
    try {
      const res = await apiFetch<InviteLinkInfo>(
        `/api/contacts/invites?owner_telegram_id=${userId}`,
        { method: "POST" }
      );
      setInviteInfo(res);
      setBannerSuccess("Ссылка приглашения создана и отправлена вам в Telegram.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Не удалось создать приглашение");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setBannerError(null);
    setBannerSuccess(null);

    const parsedRecipientId = Number(recipientTgId);
    if (!recipientName.trim() || !Number.isFinite(parsedRecipientId) || parsedRecipientId <= 0) {
      setBannerError("Укажите получателя (имя и корректный Telegram ID).");
      return;
    }
    if (!title.trim()) {
      setBannerError("Введите текст задачи или название препарата.");
      return;
    }

    const remindDate = new Date(remindAtLocal);
    const deadlineDate = new Date(deadlineLocal);
    if (Number.isNaN(remindDate.getTime()) || Number.isNaN(deadlineDate.getTime())) {
      setBannerError("Проверьте корректность времени отправки и дедлайна.");
      return;
    }

    setCreatingReminder(true);
    try {
      await apiFetch<Reminder>("/api/reminders", {
        method: "POST",
        body: JSON.stringify({
          owner_telegram_id: userId,
          recipient_telegram_id: parsedRecipientId,
          recipient_name: recipientName.trim(),
          title: title.trim(),
          remind_at: remindDate.toISOString(),
          deadline_at: deadlineDate.toISOString(),
          allow_manual_number: allowManualNumber,
          branches: branchesDraft.map((b, idx) => ({
            branch_key: b.branch_key || `branch_${idx + 1}`,
            sort_order: idx,
            label: b.label || `Вариант ${idx + 1}`,
            min_value: b.min_value.trim() !== "" ? Number(b.min_value) : null,
            max_value: b.max_value.trim() !== "" ? Number(b.max_value) : null,
            user_reply: b.user_reply || "Принято",
            report_note: b.report_note || b.label,
          })),
        }),
      });

      setTitle("");
      setBannerSuccess("Напоминание создано.");
      await loadAll();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Ошибка создания напоминания");
    } finally {
      setCreatingReminder(false);
    }
  };

  const handleSubmitSimpleBranch = async (reminder: Reminder, branchId: string) => {
    if (!userId) return;
    setSubmittingReminderId(reminder.id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await apiFetch<Reminder>(`/api/reminders/${reminder.id}/answer`, {
        method: "POST",
        body: JSON.stringify({
          recipient_telegram_id: userId,
          selected_branch_id: branchId,
          entered_value: null,
          complaints: (complaintsByReminder[reminder.id] ?? "").trim() || null,
        }),
      });
      setBannerSuccess("Отметка отправлена создателю.");
      await loadAll();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Ошибка отправки ответа");
    } finally {
      setSubmittingReminderId(null);
    }
  };

  const handleSubmitConditionalAnswer = async (reminder: Reminder) => {
    if (!userId) return;
    const raw = (enteredValueByReminder[reminder.id] ?? "").trim();
    const num = Number(raw);
    if (raw === "" || !Number.isFinite(num)) {
      setBannerError("Введите числовое значение.");
      return;
    }

    setSubmittingReminderId(reminder.id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await apiFetch<Reminder>(`/api/reminders/${reminder.id}/answer`, {
        method: "POST",
        body: JSON.stringify({
          recipient_telegram_id: userId,
          selected_branch_id: null,
          entered_value: num,
          complaints: (complaintsByReminder[reminder.id] ?? "").trim() || null,
        }),
      });
      setBannerSuccess("Показатель и подтверждение отправлены создателю.");
      await loadAll();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Ошибка отправки значения");
    } finally {
      setSubmittingReminderId(null);
    }
  };

  const waitingReminders = useMemo(
    () => incomingReminders.filter((r) => r.status === "waiting"),
    [incomingReminders]
  );

  const pendingOwnedReminders = useMemo(
    () => ownedReminders.filter((r) => r.status === "waiting"),
    [ownedReminders]
  );

  const answersCount = useMemo(
    () => ownedReminders.filter((r) => r.status !== "waiting").length,
    [ownedReminders]
  );

  const tasksBadgeCount = waitingReminders.length + pendingOwnedReminders.length;

  return (
    <div className="container py-3" style={{ maxWidth: 680 }}>
      {/* Верхнее меню из 3 кнопок */}
      <ul className="nav nav-pills nav-fill bg-white p-1 rounded shadow-sm mb-3">
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "create" ? "active" : ""}`}
            onClick={() => setActiveTab("create")}
          >
            Создать
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "answers" ? "active" : ""}`}
            onClick={() => setActiveTab("answers")}
          >
            Ответы {answersCount > 0 ? `(${answersCount})` : ""}
          </button>
        </li>
        <li className="nav-item">
          <button
            type="button"
            className={`nav-link ${activeTab === "tasks" ? "active" : ""}`}
            onClick={() => setActiveTab("tasks")}
          >
            Задачи {tasksBadgeCount > 0 ? `(${tasksBadgeCount})` : ""}
          </button>
        </li>
      </ul>

      {bannerError && (
        <div className="alert alert-danger alert-dismissible py-2 small" role="alert">
          {bannerError}
          <button
            type="button"
            className="btn-close btn-sm"
            onClick={() => setBannerError(null)}
          />
        </div>
      )}

      {bannerSuccess && (
        <div className="alert alert-success alert-dismissible py-2 small" role="alert">
          {bannerSuccess}
          <button
            type="button"
            className="btn-close btn-sm"
            onClick={() => setBannerSuccess(null)}
          />
        </div>
      )}

      {activeTab === "create" && (
        <CreateTab
          contacts={contacts}
          creatingInvite={creatingInvite}
          inviteInfo={inviteInfo}
          onCreateInvite={() => void handleCreateInvite()}
          selectedContactId={selectedContactId}
          recipientName={recipientName}
          recipientTgId={recipientTgId}
          title={title}
          remindAtLocal={remindAtLocal}
          deadlineLocal={deadlineLocal}
          allowManualNumber={allowManualNumber}
          branchesDraft={branchesDraft}
          creatingReminder={creatingReminder}
          onSelectContact={handleSelectContact}
          onChangeRecipientName={setRecipientName}
          onChangeRecipientTgId={setRecipientTgId}
          onChangeTitle={setTitle}
          onChangeRemindAtLocal={setRemindAtLocal}
          onChangeDeadlineLocal={setDeadlineLocal}
          onChangeAllowManualNumber={setAllowManualNumber}
          onSetBranchesDraft={setBranchesDraft}
          onCreateReminder={(e) => void handleCreateReminder(e)}
        />
      )}

      {activeTab === "answers" && <AnswersTab ownedReminders={ownedReminders} />}

      {activeTab === "tasks" && (
        <TasksTab
          waitingReminders={waitingReminders}
          pendingOwnedReminders={pendingOwnedReminders}
          highlightedReminderId={deepLinkReminderId}
          enteredValueByReminder={enteredValueByReminder}
          complaintsByReminder={complaintsByReminder}
          submittingReminderId={submittingReminderId}
          onChangeValue={(id, val) =>
            setEnteredValueByReminder((prev) => ({ ...prev, [id]: val }))
          }
          onChangeComplaints={(id, val) =>
            setComplaintsByReminder((prev) => ({ ...prev, [id]: val }))
          }
          onSubmitSimpleBranch={(rem, bId) => void handleSubmitSimpleBranch(rem, bId)}
          onSubmitConditionalAnswer={(rem) => void handleSubmitConditionalAnswer(rem)}
        />
      )}
    </div>
  );
}

export default App;
