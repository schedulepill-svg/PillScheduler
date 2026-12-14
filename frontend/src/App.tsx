import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest } from "./api";
import { ContactsTab, type InviteLinkInfo } from "./components/ContactsTab";
import { OwnerTab } from "./components/OwnerTab";
import { RecipientTab } from "./components/RecipientTab";
import { styles } from "./styles";
import type { BranchDraft, Contact, Reminder } from "./types";
import { defaultBranchesDraft, toDatetimeLocalValue } from "./utils";

interface TgPickedContact {
  user_id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  phone_number?: string;
}

type WebAppWithContactPicker = NonNullable<Window["Telegram"]>["WebApp"] & {
  showContactPicker?: () => Promise<TgPickedContact | null>;
  initDataUnsafe?: {
    user?: { id?: number };
    start_param?: string;
  };
};

function formatTgContactName(c: TgPickedContact): string {
  const fullName = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
  if (fullName) return fullName;
  if (c.username) return `@${c.username}`;
  if (c.user_id) return `TG ${c.user_id}`;
  return "";
}

function parseStartParamContact(startParam?: string): { id?: number; name?: string } | null {
  if (!startParam) return null;
  const match = startParam.match(/^(?:contact_)?(\d+)(?:_(.+))?$/i);
  if (!match) return null;
  const parsedId = Number(match[1]);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0) return null;
  const decodedName = match[2] ? decodeURIComponent(match[2]).replace(/\+/g, " ").trim() : undefined;
  return { id: parsedId, name: decodedName || undefined };
}

export default function App() {
  const webApp = window.Telegram?.WebApp as WebAppWithContactPicker | undefined;
  const tgUserId = webApp?.initDataUnsafe?.user?.id;
  const initialId = tgUserId && Number.isFinite(tgUserId) ? String(tgUserId) : "100001";

  const [activeTab, setActiveTab] = useState<"recipient" | "owner" | "contacts">("recipient");
  const [telegramIdInput, setTelegramIdInput] = useState<string>(initialId);
  const currentTelegramId = useMemo(() => {
    const parsed = Number(telegramIdInput.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 100001;
  }, [telegramIdInput]);

  const [apiHealth, setApiHealth] = useState<string>("проверка...");
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(false);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [incomingReminders, setIncomingReminders] = useState<Reminder[]>([]);
  const [ownedReminders, setOwnedReminders] = useState<Reminder[]>([]);

  const [selectedBranchByReminder, setSelectedBranchByReminder] = useState<Record<string, string>>({});
  const [enteredValueByReminder, setEnteredValueByReminder] = useState<Record<string, string>>({});
  const [submittingReminderId, setSubmittingReminderId] = useState<string | null>(null);

  const [contactName, setContactName] = useState<string>("");
  const [contactTgId, setContactTgId] = useState<string>("");
  const [savingContact, setSavingContact] = useState<boolean>(false);
  const [creatingInvite, setCreatingInvite] = useState<boolean>(false);
  const [inviteInfo, setInviteInfo] = useState<InviteLinkInfo | null>(null);

  const [selectedContactId, setSelectedContactId] = useState<string>("");
  const [recipientName, setRecipientName] = useState<string>("");
  const [recipientTgId, setRecipientTgId] = useState<string>(initialId);
  const [title, setTitle] = useState<string>("");
  const [deadlineLocal, setDeadlineLocal] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [allowManualNumber, setAllowManualNumber] = useState<boolean>(false);
  const [branchesDraft, setBranchesDraft] = useState<BranchDraft[]>(defaultBranchesDraft);
  const [creatingReminder, setCreatingReminder] = useState<boolean>(false);

  useEffect(() => {
    webApp?.ready();
    webApp?.expand();
  }, [webApp]);

  const checkHealth = useCallback(async () => {
    try {
      const data = await apiRequest<{ status?: string }>("/health", { timeoutMs: 8000 });
      setApiHealth(data?.status ?? "ok");
    } catch (err) {
      setApiHealth(`offline (${err instanceof Error ? err.message : "error"})`);
    }
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    setBannerError(null);

    const results = await Promise.allSettled([
      apiRequest<Contact[]>(`/api/contacts?owner_telegram_id=${currentTelegramId}`),
      apiRequest<Reminder[]>(`/api/reminders/incoming?recipient_telegram_id=${currentTelegramId}`),
      apiRequest<Reminder[]>(`/api/reminders/owned?owner_telegram_id=${currentTelegramId}`),
    ]);

    const errors: string[] = [];

    if (results[0].status === "fulfilled") {
      setContacts(results[0].value ?? []);
    } else {
      errors.push(`Контакты: ${results[0].reason?.message ?? "ошибка"}`);
    }

    if (results[1].status === "fulfilled") {
      const list = results[1].value ?? [];
      setIncomingReminders(list);
      setSelectedBranchByReminder((prev) => {
        const next = { ...prev };
        for (const r of list) {
          if (!next[r.id] && r.branches.length > 0) {
            const sorted = [...r.branches].sort((a, b) => a.sort_order - b.sort_order);
            next[r.id] = r.selected_branch_id ?? sorted[0].id;
          }
        }
        return next;
      });
    } else {
      errors.push(`Входящие: ${results[1].reason?.message ?? "ошибка"}`);
    }

    if (results[2].status === "fulfilled") {
      setOwnedReminders(results[2].value ?? []);
    } else {
      errors.push(`Созданные: ${results[2].reason?.message ?? "ошибка"}`);
    }

    if (errors.length > 0) {
      setBannerError(errors.join(" • "));
    }
    setLoadingData(false);
  }, [currentTelegramId]);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const saveContactToBackend = useCallback(
    async (displayName: string, tgId: number, applyToReminderForm = false) => {
      const created = await apiRequest<Contact>("/api/contacts", {
        method: "POST",
        idempotent: true,
        body: JSON.stringify({
          owner_telegram_id: currentTelegramId,
          display_name: displayName.trim(),
          recipient_telegram_id: tgId,
        }),
      });
      setContacts((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      if (applyToReminderForm) {
        setSelectedContactId(created.id);
        setRecipientName(created.display_name);
        setRecipientTgId(String(created.recipient_telegram_id));
      }
      return created;
    },
    [currentTelegramId]
  );

  useEffect(() => {
    const parsed = parseStartParamContact(webApp?.initDataUnsafe?.start_param);
    if (parsed?.id) {
      setRecipientTgId(String(parsed.id));
      if (parsed.name) {
        setRecipientName(parsed.name);
      }
    }
  }, [webApp]);

  const handleCreateInvite = async () => {
    setBannerError(null);
    setBannerNotice(null);
    setCreatingInvite(true);
    try {
      const created = await apiRequest<InviteLinkInfo>(
        `/api/contacts/invites?owner_telegram_id=${currentTelegramId}`,
        {
          method: "POST",
          idempotent: true,
        }
      );
      setInviteInfo(created);
      setBannerNotice("Ссылка приглашения создана. Перешлите её получателю.");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Не удалось создать приглашение");
    } finally {
      setCreatingInvite(false);
    }
  };

  const handlePickFromTelegram = async (applyToReminderForm = false) => {
    setBannerError(null);
    setBannerNotice(null);
    if (typeof webApp?.showContactPicker !== "function") {
      setActiveTab("contacts");
      setBannerNotice(
        "Используйте кнопку «Пригласить» во вкладке «Контакты» или введите данные вручную."
      );
      return;
    }

    try {
      const picked = await webApp.showContactPicker();
      if (!picked) {
        setBannerNotice("Выбор контакта в Telegram отменён.");
        return;
      }

      const pickedName = formatTgContactName(picked);
      if (pickedName) {
        setContactName(pickedName);
        if (applyToReminderForm) setRecipientName(pickedName);
      }

      if (picked.user_id && Number.isSafeInteger(picked.user_id) && picked.user_id > 0) {
        setContactTgId(String(picked.user_id));
        if (applyToReminderForm) setRecipientTgId(String(picked.user_id));

        const saved = await saveContactToBackend(
          pickedName || `TG ${picked.user_id}`,
          picked.user_id,
          applyToReminderForm
        );
        setBannerNotice(
          `Контакт «${saved.display_name}» (${saved.recipient_telegram_id}) выбран и сохранён.`
        );
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Не удалось открыть выбор контакта в Telegram"
      );
    }
  };

  const handleSelectContact = (contactId: string) => {
    setSelectedContactId(contactId);
    const found = contacts.find((c) => c.id === contactId);
    if (found) {
      setRecipientName(found.display_name);
      setRecipientTgId(String(found.recipient_telegram_id));
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerNotice(null);

    const parsedTg = Number(contactTgId.trim());
    if (!contactName.trim()) {
      setBannerError("Укажите имя контакта (display_name).");
      return;
    }
    if (!Number.isSafeInteger(parsedTg) || parsedTg <= 0) {
      setBannerError("Укажите корректный числовой Telegram ID получателя.");
      return;
    }

    setSavingContact(true);
    try {
      const created = await saveContactToBackend(contactName.trim(), parsedTg, false);
      setContactName("");
      setContactTgId("");
      setBannerNotice(`Контакт «${created.display_name}» сохранён.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Не удалось сохранить контакт");
    } finally {
      setSavingContact(false);
    }
  };

  const updateBranchDraft = (idx: number, field: keyof BranchDraft, value: string) => {
    setBranchesDraft((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const addBranchDraft = () => {
    setBranchesDraft((prev) => [
      ...prev,
      {
        branch_key: `branch_${prev.length + 1}`,
        label: "",
        min_value: "",
        max_value: "",
        user_reply: "",
        report_note: "",
      },
    ]);
  };

  const removeBranchDraft = (idx: number) => {
    setBranchesDraft((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerNotice(null);

    const parsedRecipientId = Number(recipientTgId.trim());
    if (!title.trim()) {
      setBannerError("Введите название/текст напоминания (title).");
      return;
    }
    if (!recipientName.trim()) {
      setBannerError("Укажите имя получателя (recipient_name).");
      return;
    }
    if (!Number.isSafeInteger(parsedRecipientId) || parsedRecipientId <= 0) {
      setBannerError("Укажите корректный Telegram ID получателя.");
      return;
    }
    const deadlineDate = new Date(deadlineLocal);
    if (!deadlineLocal || Number.isNaN(deadlineDate.getTime())) {
      setBannerError("Укажите корректный дедлайн (deadline_at).");
      return;
    }

    const preparedBranches = branchesDraft
      .map((b, index) => {
        const minVal = b.min_value.trim() === "" ? null : Number(b.min_value);
        const maxVal = b.max_value.trim() === "" ? null : Number(b.max_value);
        return {
          branch_key: b.branch_key.trim() || `option_${index + 1}`,
          sort_order: index,
          label: b.label.trim(),
          min_value: minVal !== null && Number.isFinite(minVal) ? minVal : null,
          max_value: maxVal !== null && Number.isFinite(maxVal) ? maxVal : null,
          user_reply: b.user_reply.trim() || "Ответ принят.",
          report_note: b.report_note.trim() || b.label.trim() || "Без примечания",
        };
      })
      .filter((b) => b.label.length > 0);

    if (preparedBranches.length === 0) {
      setBannerError("Добавьте хотя бы одну ветку с заполненным названием (label).");
      return;
    }

    setCreatingReminder(true);
    try {
      const created = await apiRequest<Reminder>("/api/reminders", {
        method: "POST",
        idempotent: true,
        body: JSON.stringify({
          owner_telegram_id: currentTelegramId,
          recipient_telegram_id: parsedRecipientId,
          recipient_name: recipientName.trim(),
          title: title.trim(),
          deadline_at: deadlineDate.toISOString(),
          allow_manual_number: allowManualNumber,
          branches: preparedBranches,
        }),
      });
      setOwnedReminders((prev) => [created, ...prev]);
      if (parsedRecipientId === currentTelegramId) {
        setIncomingReminders((prev) => [created, ...prev]);
      }
      setTitle("");
      setBannerNotice(`Напоминание «${created.title}» создано.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Не удалось создать напоминание");
    } finally {
      setCreatingReminder(false);
    }
  };

  const handleAnswerReminder = async (reminder: Reminder) => {
    setBannerError(null);
    setBannerNotice(null);

    const sortedBranches = [...reminder.branches].sort((a, b) => a.sort_order - b.sort_order);
    const chosenId = selectedBranchByReminder[reminder.id] ?? sortedBranches[0]?.id ?? null;
    const chosenBranch = sortedBranches.find((b) => b.id === chosenId) ?? null;

    const rawNum = (enteredValueByReminder[reminder.id] ?? "").trim();
    const hasBranchRange =
      chosenBranch !== null && (chosenBranch.min_value !== null || chosenBranch.max_value !== null);
    const needsNumber = reminder.allow_manual_number || hasBranchRange;

    let numericValue: number | null = null;
    if (rawNum !== "") {
      const parsed = Number(rawNum);
      if (!Number.isFinite(parsed)) {
        setBannerError("Введите корректное числовое значение.");
        return;
      }
      if (
        chosenBranch?.min_value !== null &&
        chosenBranch?.min_value !== undefined &&
        parsed < chosenBranch.min_value
      ) {
        setBannerError(`Значение не может быть меньше ${chosenBranch.min_value}.`);
        return;
      }
      if (
        chosenBranch?.max_value !== null &&
        chosenBranch?.max_value !== undefined &&
        parsed > chosenBranch.max_value
      ) {
        setBannerError(`Значение не может быть больше ${chosenBranch.max_value}.`);
        return;
      }
      numericValue = parsed;
    } else if (needsNumber && rawNum === "" && hasBranchRange) {
      setBannerError("Для выбранной ветки требуется указать числовое значение.");
      return;
    }

    setSubmittingReminderId(reminder.id);
    try {
      const updated = await apiRequest<Reminder>(`/api/reminders/${reminder.id}/answer`, {
        method: "POST",
        idempotent: true,
        body: JSON.stringify({
          recipient_telegram_id: currentTelegramId,
          selected_branch_id: chosenId,
          entered_value: numericValue,
        }),
      });

      const applyUpdate = (list: Reminder[]) =>
        list.map((item) => (item.id === updated.id ? updated : item));

      setIncomingReminders(applyUpdate);
      setOwnedReminders(applyUpdate);
      setBannerNotice(
        chosenBranch?.user_reply ? chosenBranch.user_reply : "Ответ по напоминанию сохранён."
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Не удалось отправить ответ");
    } finally {
      setSubmittingReminderId(null);
    }
  };

  const waitingReminders = incomingReminders.filter((r) => r.status === "waiting");
  const historyReminders = incomingReminders.filter((r) => r.status !== "waiting");

  return (
    <div style={styles.page}>
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>PillScheduler</h1>
          <div style={styles.metaRow}>
            <span style={styles.badge}>API: {apiHealth}</span>
            <button type="button" style={styles.ghostBtn} onClick={() => void checkHealth()}>
              Проверить health
            </button>
            <button
              type="button"
              style={styles.ghostBtn}
              onClick={() => void loadWorkspaceData()}
              disabled={loadingData}
            >
              {loadingData ? "Обновление..." : "Обновить данные"}
            </button>
            <button
              type="button"
              style={styles.ghostBtn}
              onClick={() => void handlePickFromTelegram(activeTab === "owner")}
            >
              Выбрать контакт из TG
            </button>
          </div>
        </div>

        <label style={styles.idBox}>
          <span style={styles.smallLabel}>Telegram ID</span>
          <input
            type="number"
            value={telegramIdInput}
            onChange={(e) => setTelegramIdInput(e.target.value)}
            style={styles.inputCompact}
          />
        </label>
      </header>

      <nav style={styles.tabs}>
        <button
          type="button"
          style={activeTab === "recipient" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("recipient")}
        >
          Получатель ({waitingReminders.length})
        </button>
        <button
          type="button"
          style={activeTab === "owner" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("owner")}
        >
          Создать / Мои ({ownedReminders.length})
        </button>
        <button
          type="button"
          style={activeTab === "contacts" ? styles.tabActive : styles.tab}
          onClick={() => setActiveTab("contacts")}
        >
          Контакты ({contacts.length})
        </button>
      </nav>

      {bannerError && (
        <div style={styles.errorBox} role="alert">
          {bannerError}
        </div>
      )}
      {bannerNotice && <div style={styles.noticeBox}>{bannerNotice}</div>}

      {activeTab === "recipient" && (
        <RecipientTab
          waitingReminders={waitingReminders}
          historyReminders={historyReminders}
          selectedBranchByReminder={selectedBranchByReminder}
          enteredValueByReminder={enteredValueByReminder}
          submittingReminderId={submittingReminderId}
          onSelectBranch={(reminderId, branchId) =>
            setSelectedBranchByReminder((prev) => ({ ...prev, [reminderId]: branchId }))
          }
          onChangeValue={(reminderId, value) =>
            setEnteredValueByReminder((prev) => ({ ...prev, [reminderId]: value }))
          }
          onSubmitAnswer={(reminder) => void handleAnswerReminder(reminder)}
        />
      )}

      {activeTab === "owner" && (
        <OwnerTab
          contacts={contacts}
          ownedReminders={ownedReminders}
          selectedContactId={selectedContactId}
          recipientName={recipientName}
          recipientTgId={recipientTgId}
          title={title}
          deadlineLocal={deadlineLocal}
          allowManualNumber={allowManualNumber}
          branchesDraft={branchesDraft}
          creatingReminder={creatingReminder}
          onSelectContact={handleSelectContact}
          onChangeRecipientName={setRecipientName}
          onChangeRecipientTgId={setRecipientTgId}
          onChangeTitle={setTitle}
          onChangeDeadlineLocal={setDeadlineLocal}
          onChangeAllowManualNumber={setAllowManualNumber}
          onUpdateBranchDraft={updateBranchDraft}
          onAddBranchDraft={addBranchDraft}
          onRemoveBranchDraft={removeBranchDraft}
          onCreateReminder={(e) => void handleCreateReminder(e)}
        />
      )}

      {activeTab === "contacts" && (
        <ContactsTab
          contacts={contacts}
          contactName={contactName}
          contactTgId={contactTgId}
          savingContact={savingContact}
          creatingInvite={creatingInvite}
          inviteInfo={inviteInfo}
          onChangeContactName={setContactName}
          onChangeContactTgId={setContactTgId}
          onAddContact={(e) => void handleAddContact(e)}
          onCreateInvite={() => void handleCreateInvite()}
          onPickContactForReminder={(c) => {
            setSelectedContactId(c.id);
            setRecipientName(c.display_name);
            setRecipientTgId(String(c.recipient_telegram_id));
            setActiveTab("owner");
          }}
        />
      )}
    </div>
  );
}
