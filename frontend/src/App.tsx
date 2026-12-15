import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./api";
import { ContactsSection } from "./components/ContactsSection";
import { CreateTab } from "./components/CreateTab";
import { MyTasksTab } from "./components/MyTasksTab";
import { TaskDetailPage } from "./components/TaskDetailPage";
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

export function App() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialTaskId = useMemo(() => extractReminderIdFromUrl(searchParams), [searchParams]);

  const [theme, setTheme] = useState<BsTheme>(() => detectTheme());
  const [page, setPage] = useState<MenuPage>("tasks");
  const [activeTaskId, setActiveTaskId] = useState<string | null>(initialTaskId);
  // Изолированный режим отметки при открытии по ссылке задачи (без вкладок навигации)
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

  // Страница создания напоминания
  const [selectedContactId, setSelectedContactId] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientTgId, setRecipientTgId] = useState("");
  const [title, setTitle] = useState("");
  const [remindAtLocal, setRemindAtLocal] = useState(() => toDatetimeLocalValue(new Date()));
  const [deadlineLocal, setDeadlineLocal] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [allowManualNumber, setAllowManualNumber] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("once");
  const [branchesDraft, setBranchesDraft] = useState<BranchDraft[]>([]);
  const [creatingReminder, setCreatingReminder] = useState(false);

  // Отправка выполнения на странице задания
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
        setErrorMsg(err instanceof Error ? err.message : "Ошибка загрузки данных");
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
    if (contacts.length > 0 && !selectedContactId && !recipientTgId) {
      const first = contacts[0];
      setSelectedContactId(first.id);
      setRecipientName(first.display_name);
      setRecipientTgId(String(first.recipient_telegram_id));
    }
  }, [contacts, selectedContactId, recipientTgId]);

  const openPage = (nextPage: MenuPage) => {
    clearNotices();
    setActiveTaskId(null);
    setIsDirectTaskEntry(false);
    setPage(nextPage);
  };

  const handleSelectContact = (contactId: string) => {
    clearNotices();
    setSelectedContactId(contactId);
    const contact = contacts.find((c) => c.id === contactId);
    if (contact) {
      setRecipientName(contact.display_name);
      setRecipientTgId(String(contact.recipient_telegram_id));
    } else {
      setRecipientName("");
      setRecipientTgId("");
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
      setSuccessMsg("Приглашение создано.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка создания приглашения");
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
      setErrorMsg("Выберите контакт или укажите имя и корректный Telegram ID.");
      return;
    }
    if (!title.trim()) {
      setErrorMsg("Укажите название задачи или препарата.");
      return;
    }

    const remindDate = new Date(remindAtLocal);
    const deadlineDate = new Date(deadlineLocal);
    if (Number.isNaN(remindDate.getTime()) || Number.isNaN(deadlineDate.getTime())) {
      setErrorMsg("Некорректные дата и время.");
      return;
    }
    if (deadlineDate.getTime() < remindDate.getTime()) {
      setErrorMsg("Дедлайн не может быть раньше времени напоминания.");
      return;
    }

    setCreatingReminder(true);
    try {
      const payload: CreateReminderPayload = {
        owner_telegram_id: userId,
        recipient_telegram_id: parsedTgId,
        recipient_name: resolvedName,
        title: title.trim(),
        remind_at: remindDate.toISOString(),
        deadline_at: deadlineDate.toISOString(),
        allow_manual_number: allowManualNumber,
        repeat_mode: repeatMode,
        branches: branchesDraft.map((b, idx) => ({
          branch_key: b.branch_key || `branch_${idx + 1}`,
          sort_order: idx,
          label: b.label || `Вариант ${idx + 1}`,
          min_value: b.min_value.trim() !== "" ? Number(b.min_value) : null,
          max_value: b.max_value.trim() !== "" ? Number(b.max_value) : null,
          user_reply: b.user_reply || "Принято",
          report_note: b.report_note || b.label,
        })),
      };

      await apiRequest<Reminder>("/api/reminders", {
        method: "POST",
        body: JSON.stringify(payload),
        idempotent: true,
      });

      setTitle("");
      setBranchesDraft([]);
      setAllowManualNumber(false);
      setRepeatMode("once");
      setPage("tasks");
      await refreshData(false);
      setSuccessMsg("Напоминание запланировано.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка создания напоминания");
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
      setSuccessMsg("Задание отмечено, создателю отправлено уведомление.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка отметки задания");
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
      setSuccessMsg("Значение и подтверждение отправлены создателю.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка отправки значения");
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
                Создать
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
          remindAtLocal={remindAtLocal}
          deadlineLocal={deadlineLocal}
          allowManualNumber={allowManualNumber}
          repeatMode={repeatMode}
          branchesDraft={branchesDraft}
          creatingReminder={creatingReminder}
          onSelectContact={handleSelectContact}
          onChangeRecipientName={handleChangeRecipientName}
          onChangeRecipientTgId={handleChangeRecipientTgId}
          onChangeTitle={setTitle}
          onChangeRemindAtLocal={setRemindAtLocal}
          onChangeDeadlineLocal={setDeadlineLocal}
          onChangeAllowManualNumber={setAllowManualNumber}
          onChangeRepeatMode={setRepeatMode}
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
            setPage("create");
          }}
        />
      )}
    </div>
  );
}

export default App;
