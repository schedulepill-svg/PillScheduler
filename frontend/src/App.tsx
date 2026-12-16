import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  apiRequest,
  cancelReminderRequest,
  deleteReminderRequest,
  updateReminderRequest,
} from "./api";
import { ContactsSection } from "./components/ContactsSection";
import { CreateTab, type TaskKind } from "./components/CreateTab";
import { MyTasksTab } from "./components/MyTasksTab";
import { TaskDetailPage } from "./components/TaskDetailPage";
import { DEFAULT_REPEAT_MODE } from "./config/defaults";
import type {
  BranchDraft,
  Contact,
  CreateReminderPayload,
  InviteLinkInfo,
  Reminder,
  RepeatMode,
} from "./types";
import { toDatetimeLocalValue } from "./utils";

type MenuPage = "create" | "tasks" | "contacts";
type BsTheme = "light" | "dark";

interface TelegramWebAppBridge {
  ready: () => void;
  expand: () => void;
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };
  colorScheme?: "light" | "dark" | string;
  themeParams?: {
    bg_color?: string;
    secondary_bg_color?: string;
  };
  openTelegramLink?: (url: string) => void;
  onEvent?: (eventType: string, eventHandler: () => void) => void;
  offEvent?: (eventType: string, eventHandler: () => void) => void;
}

function getTelegramWebApp(): TelegramWebAppBridge | undefined {
  return window.Telegram?.WebApp as TelegramWebAppBridge | undefined;
}

function isHexColorDark(hex?: string): boolean | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 6 && clean.length !== 3) return null;
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 128;
}

function extractReminderIdFromUrl(searchParams: URLSearchParams): string | null {
  const direct = searchParams.get("reminder_id");
  if (direct) return direct;

  const startParam =
    searchParams.get("tgWebAppStartParam") ||
    getTelegramWebApp()?.initDataUnsafe?.start_param ||
    "";
  if (startParam.startsWith("rem_")) {
    return startParam.slice(4);
  }
  return null;
}

function detectTheme(): BsTheme {
  const tg = getTelegramWebApp();
  if (tg?.colorScheme === "dark" || tg?.colorScheme === "light") {
    return tg.colorScheme;
  }
  const darkFromBg = isHexColorDark(tg?.themeParams?.bg_color);
  if (darkFromBg !== null) {
    return darkFromBg ? "dark" : "light";
  }
  if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function toLocalDateInputValue(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function endOfLocalDayIso(dateStr: string): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const parts = trimmed.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [year, month, day] = parts;
  const dt = new Date(year, month - 1, day, 23, 59, 59, 999);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function App() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialTaskId = useMemo(() => extractReminderIdFromUrl(searchParams), [searchParams]);

  const [theme, setTheme] = useState<BsTheme>(() => detectTheme());
  const [page, setPage] = useState<MenuPage>("tasks");
  const [activeTaskId, setActiveTaskId] = useState<string | null>(initialTaskId);
  const [isDirectTaskEntry, setIsDirectTaskEntry] = useState<boolean>(Boolean(initialTaskId));
  const [userId, setUserId] = useState<number | null>(null);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [ownedReminders, setOwnedReminders] = useState<Reminder[]>([]);
  const [incomingReminders, setIncomingReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Приглашения
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<InviteLinkInfo | null>(null);

  // Изменение существующей задачи
  const [editingReminderId, setEditingReminderId] = useState<string | null>(null);

  // Создание / изменение задачи
  const [selectedContactId, setSelectedContactId] = useState("");
  const [manualRecipient, setManualRecipient] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientTgId, setRecipientTgId] = useState("");
  const [title, setTitle] = useState("");
  const [scheduleNote, setScheduleNote] = useState("");
  const [remindAtLocal, setRemindAtLocal] = useState(() => toDatetimeLocalValue(new Date()));
  const [deadlineLocal, setDeadlineLocal] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [allowManualNumber, setAllowManualNumber] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(DEFAULT_REPEAT_MODE);
  const [repeatUntilDate, setRepeatUntilDate] = useState("");
  const [taskKind, setTaskKind] = useState<TaskKind>("reminder");
  const [branchesDraft, setBranchesDraft] = useState<BranchDraft[]>([]);
  const [creatingReminder, setCreatingReminder] = useState(false);

  // Отправка отметки
  const [submittingTask, setSubmittingTask] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-bs-theme", theme);
  }, [theme]);

  useEffect(() => {
    const applyScheme = () => setTheme(detectTheme());
    applyScheme();

    const tg = getTelegramWebApp();
    tg?.onEvent?.("themeChanged", applyScheme);

    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", applyScheme);

    return () => {
      tg?.offEvent?.("themeChanged", applyScheme);
      mq?.removeEventListener?.("change", applyScheme);
    };
  }, []);

  useEffect(() => {
    const tgStartParam = getTelegramWebApp()?.initDataUnsafe?.start_param;
    if (!activeTaskId && tgStartParam?.startsWith("rem_")) {
      setActiveTaskId(tgStartParam.slice(4));
      setIsDirectTaskEntry(true);
    }
  }, [activeTaskId]);

  const clearNotices = useCallback(() => {
    setErrorMsg(null);
    setSuccessMsg(null);
  }, []);

  useEffect(() => {
    const tg = getTelegramWebApp();
    if (tg) {
      tg.ready();
      tg.expand();
      const uid = tg.initDataUnsafe?.user?.id;
      if (typeof uid === "number" && uid > 0) {
        setUserId(uid);
        return;
      }
    }
    const queryUid = Number(searchParams.get("user_id"));
    if (Number.isFinite(queryUid) && queryUid > 0) {
      setUserId(queryUid);
    }
  }, [searchParams]);

  const refreshData = useCallback(
    async (showSpinner = true) => {
      if (!userId) return;
      if (showSpinner) {
        setLoading(true);
      }
      try {
        const [cList, owned, incoming] = await Promise.all([
          apiRequest<Contact[]>(`/api/contacts?owner_telegram_id=${userId}`),
          apiRequest<Reminder[]>(`/api/reminders/owned?owner_telegram_id=${userId}`),
          apiRequest<Reminder[]>(`/api/reminders/incoming?recipient_telegram_id=${userId}`),
        ]);
        setContacts(cList);
        setOwnedReminders(owned);
        setIncomingReminders(incoming);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Не удалось загрузить данные");
      } finally {
        if (showSpinner) {
          setLoading(false);
        }
      }
    },
    [userId]
  );

  useEffect(() => {
    void refreshData(true);
  }, [refreshData]);

  useEffect(() => {
    if (!userId) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshData(false);
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [userId, refreshData]);

  useEffect(() => {
    if (
      contacts.length > 0 &&
      !selectedContactId &&
      !recipientTgId &&
      !manualRecipient &&
      !editingReminderId
    ) {
      const first = contacts[0];
      setSelectedContactId(first.id);
      setRecipientName(first.display_name);
      setRecipientTgId(String(first.recipient_telegram_id));
    }
  }, [contacts, selectedContactId, recipientTgId, manualRecipient, editingReminderId]);

  const resetFormState = useCallback(() => {
    setEditingReminderId(null);
    setManualRecipient(false);
    setTitle("");
    setScheduleNote("");
    setBranchesDraft([]);
    setAllowManualNumber(false);
    setRepeatMode(DEFAULT_REPEAT_MODE);
    setRepeatUntilDate("");
    setTaskKind("reminder");
    if (contacts.length > 0) {
      const first = contacts[0];
      setSelectedContactId(first.id);
      setRecipientName(first.display_name);
      setRecipientTgId(String(first.recipient_telegram_id));
    } else {
      setSelectedContactId("");
      setRecipientName("");
      setRecipientTgId("");
    }
  }, [contacts]);

  const openPage = (nextPage: MenuPage) => {
    clearNotices();
    setActiveTaskId(null);
    setIsDirectTaskEntry(false);
    if (nextPage !== "create") {
      setEditingReminderId(null);
      setManualRecipient(false);
    }
    setPage(nextPage);
  };

  const handleSelectContact = (contactId: string) => {
    clearNotices();
    setSelectedContactId(contactId);
    if (!contactId) {
      setManualRecipient(true);
      setRecipientName("");
      setRecipientTgId("");
      return;
    }
    setManualRecipient(false);
    const contact = contacts.find((c) => c.id === contactId);
    if (contact) {
      setRecipientName(contact.display_name);
      setRecipientTgId(String(contact.recipient_telegram_id));
    }
  };

  const handleChangeRecipientName = (val: string) => {
    setRecipientName(val);
    if (selectedContactId) {
      setSelectedContactId("");
    }
  };

  const handleChangeRecipientTgId = (val: string) => {
    setRecipientTgId(val);
    if (selectedContactId) {
      setSelectedContactId("");
    }
  };

  const handleStartEditReminder = (reminder: Reminder) => {
    clearNotices();
    setActiveTaskId(null);
    setIsDirectTaskEntry(false);
    setEditingReminderId(reminder.id);

    const matchedContact = contacts.find(
      (c) => c.recipient_telegram_id === reminder.recipient_telegram_id
    );
    setSelectedContactId(matchedContact ? matchedContact.id : "");
    setManualRecipient(!matchedContact);
    setRecipientName(reminder.recipient_name || "");
    setRecipientTgId(String(reminder.recipient_telegram_id));
    setTitle(reminder.title);
    setScheduleNote(typeof reminder.note === "string" ? reminder.note : "");
    setRemindAtLocal(
      toDatetimeLocalValue(reminder.remind_at ? new Date(reminder.remind_at) : new Date())
    );
    setDeadlineLocal(toDatetimeLocalValue(new Date(reminder.deadline_at)));
    setAllowManualNumber(Boolean(reminder.allow_manual_number));
    setRepeatMode(reminder.repeat_mode || DEFAULT_REPEAT_MODE);

    const rawUntil =
      typeof reminder.repeat_until === "string" && reminder.repeat_until
        ? reminder.repeat_until
        : null;
    setRepeatUntilDate(rawUntil ? toLocalDateInputValue(rawUntil) : "");

    const rawKind = reminder.kind === "schedule" ? "schedule" : "reminder";
    setTaskKind(rawKind);

    setBranchesDraft(
      reminder.branches.map((b, idx) => ({
        branch_key: b.branch_key || `branch_${idx + 1}`,
        label: b.label,
        min_value: b.min_value !== null && b.min_value !== undefined ? String(b.min_value) : "",
        max_value: b.max_value !== null && b.max_value !== undefined ? String(b.max_value) : "",
        user_reply: b.user_reply || "Принято",
        report_note: b.report_note || b.label,
      }))
    );

    setPage("create");
  };

  const handleCancelReminder = async (reminderId: string) => {
    clearNotices();
    try {
      await cancelReminderRequest<Reminder>(reminderId);
      await refreshData(false);
      setSuccessMsg("Остановлено.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось остановить");
    }
  };

  const handleDeleteReminder = async (reminderId: string) => {
    clearNotices();
    try {
      await deleteReminderRequest(reminderId);
      if (editingReminderId === reminderId) {
        setEditingReminderId(null);
      }
      if (activeTaskId === reminderId) {
        setActiveTaskId(null);
      }
      await refreshData(false);
      setSuccessMsg("Удалено.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось удалить");
    }
  };

  const handleCreateInvite = async () => {
    if (!userId) return;
    setCreatingInvite(true);
    clearNotices();
    try {
      const info = await apiRequest<InviteLinkInfo>(
        `/api/contacts/invites?owner_telegram_id=${userId}`,
        { method: "POST", idempotent: true }
      );
      setInviteInfo(info);
      setSuccessMsg("Ссылка создана.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось создать ссылку");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      setErrorMsg("Не удалось определить пользователя Telegram.");
      return;
    }
    clearNotices();

    const parsedTgId = Number(recipientTgId);
    const resolvedName =
      recipientName.trim() ||
      contacts.find((c) => String(c.recipient_telegram_id) === recipientTgId.trim())
        ?.display_name ||
      "";

    if (!resolvedName || !Number.isFinite(parsedTgId) || parsedTgId <= 0) {
      setErrorMsg("Выберите контакт или укажите имя и Telegram ID.");
      return;
    }
    if (!title.trim()) {
      setErrorMsg("Укажите название.");
      return;
    }

    const remindDate = new Date(remindAtLocal);
    const effectiveDeadlineLocal =
      taskKind === "schedule" && !deadlineLocal
        ? toDatetimeLocalValue(new Date(remindDate.getTime() + 60 * 60 * 1000))
        : deadlineLocal;
    const deadlineDate = new Date(effectiveDeadlineLocal);

    if (Number.isNaN(remindDate.getTime()) || Number.isNaN(deadlineDate.getTime())) {
      setErrorMsg("Проверьте дату и время.");
      return;
    }
    if (taskKind !== "schedule" && deadlineDate.getTime() < remindDate.getTime()) {
      setErrorMsg("Время «Отметить до» не может быть раньше времени отправки.");
      return;
    }

    const repeatUntilIso =
      repeatMode === "daily" ? endOfLocalDayIso(repeatUntilDate) : null;
    const resolvedNote =
      taskKind === "schedule" ? scheduleNote.trim() || null : null;

    setCreatingReminder(true);
    try {
      const formattedBranches =
        taskKind === "schedule"
          ? []
          : branchesDraft.map((b, idx) => ({
              branch_key: b.branch_key || `branch_${idx + 1}`,
              sort_order: idx,
              label: b.label || `Вариант ${idx + 1}`,
              min_value: b.min_value.trim() !== "" ? Number(b.min_value) : null,
              max_value: b.max_value.trim() !== "" ? Number(b.max_value) : null,
              user_reply: b.user_reply || "Принято",
              report_note: b.report_note || b.label,
            }));

      if (editingReminderId) {
        const updateBody = {
          recipient_telegram_id: parsedTgId,
          recipient_name: resolvedName,
          title: title.trim(),
          kind: taskKind,
          note: resolvedNote,
          remind_at: remindDate.toISOString(),
          deadline_at:
            deadlineDate.getTime() > remindDate.getTime()
              ? deadlineDate.toISOString()
              : new Date(remindDate.getTime() + 60 * 60 * 1000).toISOString(),
          allow_manual_number: taskKind === "schedule" ? false : allowManualNumber,
          repeat_mode: repeatMode,
          repeat_until: repeatUntilIso,
          branches: formattedBranches,
        };
        await updateReminderRequest<Reminder, typeof updateBody>(
          editingReminderId,
          updateBody
        );
        setSuccessMsg("Сохранено.");
      } else {
        const payload: CreateReminderPayload = {
          owner_telegram_id: userId,
          recipient_telegram_id: parsedTgId,
          recipient_name: resolvedName,
          title: title.trim(),
          kind: taskKind,
          note: resolvedNote,
          remind_at: remindDate.toISOString(),
          deadline_at:
            deadlineDate.getTime() > remindDate.getTime()
              ? deadlineDate.toISOString()
              : new Date(remindDate.getTime() + 60 * 60 * 1000).toISOString(),
          allow_manual_number: taskKind === "schedule" ? false : allowManualNumber,
          repeat_mode: repeatMode,
          repeat_until: repeatUntilIso,
          branches: formattedBranches,
        };

        await apiRequest<Reminder>("/api/reminders", {
          method: "POST",
          body: JSON.stringify(payload),
          idempotent: true,
        });
        setSuccessMsg(taskKind === "schedule" ? "График отправлен." : "Напоминание создано.");
      }

      resetFormState();
      setPage("tasks");
      await refreshData(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setCreatingReminder(false);
    }
  };

  const handleSubmitSimple = async (
    reminder: Reminder,
    branchId: string,
    complaints: string | null
  ) => {
    if (!userId) return;
    setSubmittingTask(true);
    clearNotices();
    try {
      await apiRequest<Reminder>(`/api/reminders/${reminder.id}/answer`, {
        method: "POST",
        body: JSON.stringify({
          recipient_telegram_id: userId,
          selected_branch_id: branchId,
          entered_value: null,
          complaints,
        }),
        idempotent: true,
      });
      await refreshData(false);
      setSuccessMsg("Отмечено.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось отметить");
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleSubmitConditional = async (
    reminder: Reminder,
    enteredValue: number,
    complaints: string | null
  ) => {
    if (!userId) return;
    setSubmittingTask(true);
    clearNotices();
    try {
      await apiRequest<Reminder>(`/api/reminders/${reminder.id}/answer`, {
        method: "POST",
        body: JSON.stringify({
          recipient_telegram_id: userId,
          selected_branch_id: null,
          entered_value: enteredValue,
          complaints,
        }),
        idempotent: true,
      });
      await refreshData(false);
      setSuccessMsg("Отмечено.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setSubmittingTask(false);
    }
  };

  const currentTask: Reminder | null = useMemo(() => {
    if (!activeTaskId) return null;
    return (
      incomingReminders.find((r) => r.id === activeTaskId) ??
      ownedReminders.find((r) => r.id === activeTaskId) ??
      null
    );
  }, [activeTaskId, incomingReminders, ownedReminders]);

  const showTopMenu = !activeTaskId && !isDirectTaskEntry;
  const isCreateActive = showTopMenu && page === "create";
  const isTasksActive = showTopMenu && page === "tasks";
  const isContactsActive = showTopMenu && page === "contacts";

  return (
    <div className="container py-3" style={{ maxWidth: 680 }}>
      {showTopMenu && (
        <div className="card shadow-sm mb-3">
          <div className="card-body p-2">
            <div role="navigation" aria-label="Меню" className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className={`btn flex-fill ${isCreateActive ? "btn-success" : "btn-outline-success"}`}
                onClick={() => openPage("create")}
              >
                {editingReminderId ? "Изменение" : "Создать"}
              </button>
              <button
                type="button"
                className={`btn flex-fill ${isTasksActive ? "btn-success" : "btn-outline-success"}`}
                onClick={() => openPage("tasks")}
              >
                Задачи
              </button>
              <button
                type="button"
                className={`btn flex-fill ${
                  isContactsActive ? "btn-success" : "btn-outline-success"
                }`}
                onClick={() => openPage("contacts")}
              >
                Контакты
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="alert alert-danger alert-dismissible py-2 small" role="alert">
          {errorMsg}
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="Закрыть"
            onClick={() => setErrorMsg(null)}
          />
        </div>
      )}

      {successMsg && (
        <div className="alert alert-success alert-dismissible py-2 small" role="alert">
          {successMsg}
          <button
            type="button"
            className="btn-close btn-sm"
            aria-label="Закрыть"
            onClick={() => setSuccessMsg(null)}
          />
        </div>
      )}

      {activeTaskId || isDirectTaskEntry ? (
        <TaskDetailPage
          reminder={currentTask}
          loading={loading || userId === null}
          submitting={submittingTask}
          showBackButton={!isDirectTaskEntry}
          onBackToMenu={() => openPage("tasks")}
          onSubmitSimple={handleSubmitSimple}
          onSubmitConditional={handleSubmitConditional}
        />
      ) : page === "create" ? (
        <CreateTab
          contacts={contacts}
          creatingInvite={creatingInvite}
          inviteInfo={inviteInfo}
          onCreateInvite={() => void handleCreateInvite()}
          selectedContactId={selectedContactId}
          recipientName={recipientName}
          recipientTgId={recipientTgId}
          title={title}
          scheduleNote={scheduleNote}
          remindAtLocal={remindAtLocal}
          deadlineLocal={deadlineLocal}
          allowManualNumber={allowManualNumber}
          repeatMode={repeatMode}
          repeatUntilDate={repeatUntilDate}
          taskKind={taskKind}
          branchesDraft={branchesDraft}
          creatingReminder={creatingReminder}
          onSelectContact={handleSelectContact}
          onChangeRecipientName={handleChangeRecipientName}
          onChangeRecipientTgId={handleChangeRecipientTgId}
          onChangeTitle={setTitle}
          onChangeScheduleNote={setScheduleNote}
          onChangeRemindAtLocal={setRemindAtLocal}
          onChangeDeadlineLocal={setDeadlineLocal}
          onChangeAllowManualNumber={setAllowManualNumber}
          onChangeRepeatMode={setRepeatMode}
          onChangeRepeatUntilDate={setRepeatUntilDate}
          onChangeTaskKind={setTaskKind}
          onSetBranchesDraft={setBranchesDraft}
          onCreateReminder={(e) => void handleCreateReminder(e)}
        />
      ) : page === "tasks" ? (
        <MyTasksTab
          incomingReminders={incomingReminders}
          ownedReminders={ownedReminders}
          onOpenTaskPage={(id) => {
            clearNotices();
            setIsDirectTaskEntry(false);
            setActiveTaskId(id);
          }}
          onEditReminder={handleStartEditReminder}
          onCancelReminder={(id) => void handleCancelReminder(id)}
          onDeleteReminder={(id) => void handleDeleteReminder(id)}
        />
      ) : (
        <ContactsSection
          contacts={contacts}
          selectedContactId={selectedContactId}
          creatingInvite={creatingInvite}
          inviteInfo={inviteInfo}
          onCreateInvite={() => void handleCreateInvite()}
          onSelectContact={(id) => {
            handleSelectContact(id);
            setEditingReminderId(null);
            setPage("create");
          }}
        />
      )}
    </div>
  );
}

export default App;
