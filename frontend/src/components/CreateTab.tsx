import React, { useEffect, useState } from "react";
import type { BranchDraft, Contact, InviteLinkInfo, RepeatMode } from "../types";

export type TaskKind = "reminder" | "schedule";
type ScenarioMode = "simple" | "binary" | "schedule";
type CompareOp = "gt" | "gte" | "lt" | "lte";

interface CreateTabProps {
  contacts: Contact[];
  creatingInvite: boolean;
  inviteInfo: InviteLinkInfo | null;
  onCreateInvite: () => void;

  selectedContactId: string;
  recipientName: string;
  recipientTgId: string;
  title: string;
  remindAtLocal: string;
  deadlineLocal: string;
  allowManualNumber: boolean;
  repeatMode?: RepeatMode;
  repeatUntilDate?: string;
  taskKind?: TaskKind;
  branchesDraft: BranchDraft[];
  creatingReminder: boolean;

  onSelectContact: (contactId: string) => void;
  onChangeRecipientName: (value: string) => void;
  onChangeRecipientTgId: (value: string) => void;
  onChangeTitle: (value: string) => void;
  onChangeRemindAtLocal: (value: string) => void;
  onChangeDeadlineLocal: (value: string) => void;
  onChangeAllowManualNumber: (checked: boolean) => void;
  onChangeRepeatMode?: (mode: RepeatMode) => void;
  onChangeRepeatUntilDate?: (dateStr: string) => void;
  onChangeTaskKind?: (kind: TaskKind) => void;
  onSetBranchesDraft: (branches: BranchDraft[]) => void;
  onCreateReminder: (e: React.FormEvent) => void;
}

function buildSimpleBranches(): BranchDraft[] {
  return [
    {
      branch_key: "taken",
      label: "Принято",
      min_value: "",
      max_value: "",
      user_reply: "Отмечено: принято",
      report_note: "Принято",
    },
    {
      branch_key: "skipped",
      label: "Пропущено",
      min_value: "",
      max_value: "",
      user_reply: "Отмечено: пропущено",
      report_note: "Пропущено",
    },
  ];
}

function buildBinaryBranches(
  op: CompareOp,
  thresholdRaw: string,
  trueAction: string,
  falseAction: string
): BranchDraft[] {
  const num = Number(thresholdRaw);
  const valid = thresholdRaw.trim() !== "" && Number.isFinite(num);
  const tText = trueAction.trim() || "Выполнить действие А";
  const fText = falseAction.trim() || "Выполнить действие Б";

  let trueMin = "";
  let trueMax = "";
  let falseMin = "";
  let falseMax = "";
  let opSymbol = ">";

  if (valid) {
    if (op === "gt") {
      opSymbol = ">";
      trueMin = String(num);
      falseMax = String(num);
    } else if (op === "gte") {
      opSymbol = ">=";
      trueMin = String(num);
      falseMax = String(num);
    } else if (op === "lt") {
      opSymbol = "<";
      trueMax = String(num);
      falseMin = String(num);
    } else {
      opSymbol = "<=";
      trueMax = String(num);
      falseMin = String(num);
    }
  }

  return [
    {
      branch_key: "cond_true",
      label: `Если ${opSymbol} ${thresholdRaw || "?"}: ${tText}`,
      min_value: trueMin,
      max_value: trueMax,
      user_reply: tText,
      report_note: `Условие (${opSymbol} ${thresholdRaw || "?"}) -> ${tText}`,
    },
    {
      branch_key: "cond_false",
      label: `Иначе: ${fText}`,
      min_value: falseMin,
      max_value: falseMax,
      user_reply: fText,
      report_note: `Иначе -> ${fText}`,
    },
  ];
}

function inferScenarioMode(
  taskKind: TaskKind | undefined,
  allowManualNumber: boolean,
  branchesDraft: BranchDraft[]
): ScenarioMode {
  if (taskKind === "schedule") return "schedule";
  if (
    allowManualNumber ||
    branchesDraft.some((b) => b.min_value.trim() !== "" || b.max_value.trim() !== "")
  ) {
    return "binary";
  }
  return "simple";
}

export function CreateTab({
  contacts,
  selectedContactId,
  recipientName,
  recipientTgId,
  title,
  remindAtLocal,
  deadlineLocal,
  allowManualNumber,
  repeatMode,
  repeatUntilDate,
  taskKind,
  branchesDraft,
  creatingReminder,
  onSelectContact,
  onChangeRecipientName,
  onChangeRecipientTgId,
  onChangeTitle,
  onChangeRemindAtLocal,
  onChangeDeadlineLocal,
  onChangeAllowManualNumber,
  onChangeRepeatMode,
  onChangeRepeatUntilDate,
  onChangeTaskKind,
  onSetBranchesDraft,
  onCreateReminder,
}: CreateTabProps) {
  const [mode, setMode] = useState<ScenarioMode>(() =>
    inferScenarioMode(taskKind, allowManualNumber, branchesDraft)
  );
  const [manualRecipientMode, setManualRecipientMode] = useState<boolean>(
    () => !selectedContactId && contacts.length > 0
  );
  const [internalRepeat, setInternalRepeat] = useState<RepeatMode>("once");
  const [internalRepeatUntil, setInternalRepeatUntil] = useState<string>("");
  const [op, setOp] = useState<CompareOp>("gt");
  const [threshold, setThreshold] = useState("90");
  const [trueAction, setTrueAction] = useState("Выпей таблетку Х");
  const [falseAction, setFalseAction] = useState("Выпей таблетку У");

  const hasContacts = contacts.length > 0;
  const activeRepeat: RepeatMode = repeatMode ?? internalRepeat;
  const activeRepeatUntil: string = repeatUntilDate ?? internalRepeatUntil;

  useEffect(() => {
    setMode(inferScenarioMode(taskKind, allowManualNumber, branchesDraft));
  }, [taskKind, allowManualNumber, branchesDraft]);

  useEffect(() => {
    if (selectedContactId) {
      setManualRecipientMode(false);
    }
  }, [selectedContactId]);

  const handleRepeatChange = (next: RepeatMode) => {
    setInternalRepeat(next);
    onChangeRepeatMode?.(next);
    if (next === "once") {
      setInternalRepeatUntil("");
      onChangeRepeatUntilDate?.("");
    }
  };

  const handleRepeatUntilChange = (nextDate: string) => {
    setInternalRepeatUntil(nextDate);
    onChangeRepeatUntilDate?.(nextDate);
  };

  const syncMode = (
    nextMode: ScenarioMode,
    nextOp = op,
    nextThreshold = threshold,
    nextTrue = trueAction,
    nextFalse = falseAction
  ) => {
    setMode(nextMode);
    if (nextMode === "schedule") {
      onChangeTaskKind?.("schedule");
      onChangeAllowManualNumber(false);
      onSetBranchesDraft([]);
    } else if (nextMode === "simple") {
      onChangeTaskKind?.("reminder");
      onChangeAllowManualNumber(false);
      onSetBranchesDraft(buildSimpleBranches());
    } else {
      onChangeTaskKind?.("reminder");
      onChangeAllowManualNumber(true);
      onSetBranchesDraft(buildBinaryBranches(nextOp, nextThreshold, nextTrue, nextFalse));
    }
  };

  useEffect(() => {
    if (
      mode !== "schedule" &&
      (branchesDraft.length === 0 || (branchesDraft.length === 1 && !branchesDraft[0].label))
    ) {
      syncMode("simple");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showManualRecipient = !hasContacts || manualRecipientMode || !selectedContactId;
  const recipientSelectValue = showManualRecipient ? "__manual__" : selectedContactId;

  const handleRecipientSelectChange = (value: string) => {
    if (value === "__manual__") {
      setManualRecipientMode(true);
      onSelectContact("");
      return;
    }
    setManualRecipientMode(false);
    onSelectContact(value);
  };

  return (
    <form onSubmit={onCreateReminder} className="card shadow-sm">
      <div className="card-body">
        <h5 className="card-title mb-3">
          {mode === "schedule" ? "Новый график приёма" : "Новое напоминание"}
        </h5>

        {/* 1. Выбор вида задачи вверху */}
        <div className="mb-3">
          <label htmlFor="taskTypeDropdown" className="form-label small text-body-secondary">
            Вид задачи
          </label>
          <select
            id="taskTypeDropdown"
            className="form-select"
            value={mode}
            onChange={(e) => syncMode(e.target.value as ScenarioMode)}
          >
            <option value="simple">Обычное напоминание (Принято / Пропущено)</option>
            <option value="binary">Напоминание с условием по числу</option>
            <option value="schedule">График приёма (только просмотр, без отметки)</option>
          </select>
          {mode === "schedule" && (
            <div className="form-text small">
              Только просмотр расписания — без кнопки отметки действия и без дедлайна.
            </div>
          )}
        </div>

        {/* 2. Получатель: контакт или вручную по Telegram ID */}
        <div className="mb-3">
          {hasContacts && (
            <>
              <label
                htmlFor="recipientDropdown"
                className="form-label small text-body-secondary"
              >
                Получатель
              </label>
              <select
                id="recipientDropdown"
                className="form-select"
                value={recipientSelectValue}
                onChange={(e) => handleRecipientSelectChange(e.target.value)}
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({c.recipient_telegram_id})
                  </option>
                ))}
                <option value="__manual__">Отправить по Telegram ID вручную…</option>
              </select>
            </>
          )}

          {showManualRecipient && (
            <div className={`row g-2 ${hasContacts ? "mt-2" : ""}`}>
              <div className="col-12 col-sm-6">
                <label className="form-label small text-body-secondary">Имя получателя</label>
                <input
                  type="text"
                  className="form-control"
                  value={recipientName}
                  onChange={(e) => onChangeRecipientName(e.target.value)}
                  placeholder="Например, Мама"
                />
              </div>
              <div className="col-12 col-sm-6">
                <label className="form-label small text-body-secondary">
                  Telegram ID получателя
                </label>
                <input
                  type="number"
                  className="form-control"
                  value={recipientTgId}
                  onChange={(e) => onChangeRecipientTgId(e.target.value)}
                  placeholder="Например, 123456789"
                />
              </div>
            </div>
          )}
        </div>

        {/* 3. Название задачи / препарата */}
        <div className="mb-3">
          <label className="form-label small text-body-secondary">Задача / препарат</label>
          <input
            type="text"
            className="form-control"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder={
              mode === "schedule"
                ? "Например, Курс витамина D3 — утренний приём"
                : mode === "simple"
                ? "Например, 9:00 Престанс 2,5 мг"
                : "Например, Измерить давление"
            }
          />
        </div>

        {/* 4. Время отправки и дедлайн */}
        <div className="row g-2 mb-3">
          <div className={mode === "schedule" ? "col-12" : "col-12 col-sm-6"}>
            <label className="form-label small text-body-secondary">
              {mode === "schedule" ? "Время отправки" : "Когда отправить (время)"}
            </label>
            <input
              type="datetime-local"
              className="form-control"
              value={remindAtLocal}
              onChange={(e) => onChangeRemindAtLocal(e.target.value)}
            />
          </div>
          {mode !== "schedule" && (
            <div className="col-12 col-sm-6">
              <label className="form-label small text-body-secondary">Дедлайн ответа</label>
              <input
                type="datetime-local"
                className="form-control"
                value={deadlineLocal}
                onChange={(e) => onChangeDeadlineLocal(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* 5. Повторение и период «до какого числа включительно» */}
        <div className="mb-3">
          <label className="form-label small text-body-secondary d-block">Повторение</label>
          <div className="btn-group w-100" role="group">
            <button
              type="button"
              className={`btn btn-sm ${
                activeRepeat === "once" ? "btn-success" : "btn-outline-success"
              }`}
              onClick={() => handleRepeatChange("once")}
            >
              Один раз
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                activeRepeat === "daily" ? "btn-success" : "btn-outline-success"
              }`}
              onClick={() => handleRepeatChange("daily")}
            >
              Каждый день
            </button>
          </div>

          {activeRepeat === "daily" && (
            <div className="mt-2">
              <label className="form-label small text-body-secondary">
                Повторять до (включительно)
              </label>
              <input
                type="date"
                className="form-control form-control-sm"
                value={activeRepeatUntil}
                onChange={(e) => handleRepeatUntilChange(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* 6. Условие по числу (только для режима binary) */}
        {mode === "binary" && (
          <div className="p-3 rounded border mb-3">
            <div className="row g-2 align-items-end mb-2">
              <div className="col-5 col-sm-4">
                <label className="form-label small text-body-secondary">Если значение</label>
                <select
                  className="form-select form-select-sm"
                  value={op}
                  onChange={(e) => {
                    const nextOp = e.target.value as CompareOp;
                    setOp(nextOp);
                    syncMode("binary", nextOp, threshold, trueAction, falseAction);
                  }}
                >
                  <option value="gt">&gt; (больше)</option>
                  <option value="gte">&gt;=</option>
                  <option value="lt">&lt; (меньше)</option>
                  <option value="lte">&lt;=</option>
                </select>
              </div>
              <div className="col-7 col-sm-4">
                <label className="form-label small text-body-secondary">Порог (число)</label>
                <input
                  type="number"
                  step="any"
                  className="form-control form-control-sm"
                  value={threshold}
                  onChange={(e) => {
                    setThreshold(e.target.value);
                    syncMode("binary", op, e.target.value, trueAction, falseAction);
                  }}
                  placeholder="90"
                />
              </div>
            </div>

            <div className="mb-2">
              <label className="form-label small text-body-secondary">
                Тогда (если условие выполнено)
              </label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={trueAction}
                onChange={(e) => {
                  setTrueAction(e.target.value);
                  syncMode("binary", op, threshold, e.target.value, falseAction);
                }}
                placeholder="Выпей таблетку Х"
              />
            </div>

            <div>
              <label className="form-label small text-body-secondary">
                Иначе (если не выполнено)
              </label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={falseAction}
                onChange={(e) => {
                  setFalseAction(e.target.value);
                  syncMode("binary", op, threshold, trueAction, e.target.value);
                }}
                placeholder="Выпей таблетку У"
              />
            </div>
          </div>
        )}

        {/* 7. Кнопка создания */}
        <button type="submit" className="btn btn-success w-100" disabled={creatingReminder}>
          {creatingReminder
            ? "Создание..."
            : mode === "schedule"
            ? "Отправить график приёма"
            : "Создать напоминание"}
        </button>
      </div>
    </form>
  );
}
