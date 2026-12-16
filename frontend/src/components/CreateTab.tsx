import React, { useEffect, useState } from "react";
import type { CompareOp } from "../config/compare-ops";
import { DEFAULT_REPEAT_MODE, DEFAULT_THRESHOLD } from "../config/defaults";
import type { ScenarioMode } from "../config/scenario-modes";
import type { BranchDraft, Contact, InviteLinkInfo, ReminderKind, RepeatMode } from "../types";

export type TaskKind = ReminderKind;

interface CreateTabProps {
  contacts: Contact[];
  creatingInvite: boolean;
  inviteInfo: InviteLinkInfo | null;
  onCreateInvite: () => void;

  selectedContactId: string;
  recipientName: string;
  recipientTgId: string;
  title: string;
  scheduleNote?: string;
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
  onChangeScheduleNote?: (value: string) => void;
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
  const tText = trueAction.trim() || "Сделать по условию";
  const fText = falseAction.trim() || "Сделать в остальных случаях";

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
  scheduleNote,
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
  onChangeScheduleNote,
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
  const [internalNote, setInternalNote] = useState<string>("");
  const [internalRepeat, setInternalRepeat] = useState<RepeatMode>(DEFAULT_REPEAT_MODE);
  const [internalRepeatUntil, setInternalRepeatUntil] = useState<string>("");
  const [op, setOp] = useState<CompareOp>("gt");
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [trueAction, setTrueAction] = useState("Выпить таблетку 1");
  const [falseAction, setFalseAction] = useState("Выпить таблетку 2");

  const hasContacts = contacts.length > 0;
  const activeNote: string = scheduleNote ?? internalNote;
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

  const handleNoteChange = (val: string) => {
    setInternalNote(val);
    onChangeScheduleNote?.(val);
  };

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
          {mode === "schedule" ? "Новый график" : "Новое напоминание"}
        </h5>

        <div className="mb-3">
          <label htmlFor="taskTypeDropdown" className="form-label small text-body-secondary">
            Что отправить
          </label>
          <select
            id="taskTypeDropdown"
            className="form-select"
            value={mode}
            onChange={(e) => syncMode(e.target.value as ScenarioMode)}
          >
            <option value="simple">Напоминание с кнопками «Принято» / «Пропущено»</option>
            <option value="binary">Напоминание по числу (например, давление или пульс)</option>
            <option value="schedule">График (просто показать расписание без отметки)</option>
          </select>
        </div>

        <div className="mb-3">
          {hasContacts && (
            <>
              <label
                htmlFor="recipientDropdown"
                className="form-label small text-body-secondary"
              >
                Кому отправить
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
                <option value="__manual__">По Telegram ID вручную</option>
              </select>
            </>
          )}

          {showManualRecipient && (
            <div className={`row g-2 ${hasContacts ? "mt-2" : ""}`}>
              <div className="col-12 col-sm-6">
                <label className="form-label small text-body-secondary">Имя</label>
                <input
                  type="text"
                  className="form-control"
                  value={recipientName}
                  onChange={(e) => onChangeRecipientName(e.target.value)}
                  placeholder="Мама"
                />
              </div>
              <div className="col-12 col-sm-6">
                <label className="form-label small text-body-secondary">Telegram ID</label>
                <input
                  type="number"
                  className="form-control"
                  value={recipientTgId}
                  onChange={(e) => onChangeRecipientTgId(e.target.value)}
                  placeholder="123456789"
                />
              </div>
            </div>
          )}
        </div>

        <div className="mb-3">
          <label className="form-label small text-body-secondary">
            {mode === "schedule" ? "Название графика" : "Что сделать"}
          </label>
          <input
            type="text"
            className="form-control"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder={
              mode === "schedule"
                ? "Витамин D3 — утром"
                : mode === "simple"
                ? "Выпить таблетку утром"
                : "Измерить давление"
            }
          />
        </div>

        {mode === "schedule" && (
          <div className="mb-3">
            <label htmlFor="scheduleNoteTextarea" className="form-label small text-body-secondary">
              Текст графика
            </label>
            <textarea
              id="scheduleNoteTextarea"
              className="form-control"
              rows={3}
              value={activeNote}
              onChange={(e) => handleNoteChange(e.target.value)}
              placeholder="Дозировка, дни и время приёма"
            />
          </div>
        )}

        <div className="row g-2 mb-3">
          <div className={mode === "schedule" ? "col-12" : "col-12 col-sm-6"}>
            <label className="form-label small text-body-secondary">Когда отправить</label>
            <input
              type="datetime-local"
              className="form-control"
              value={remindAtLocal}
              onChange={(e) => onChangeRemindAtLocal(e.target.value)}
            />
          </div>
          {mode !== "schedule" && (
            <div className="col-12 col-sm-6">
              <label className="form-label small text-body-secondary">Отметить до</label>
              <input
                type="datetime-local"
                className="form-control"
                value={deadlineLocal}
                onChange={(e) => onChangeDeadlineLocal(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="mb-3">
          <label className="form-label small text-body-secondary d-block">Повторять</label>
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
                До какой даты (включительно)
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

        {mode === "binary" && (
          <div className="p-3 rounded border mb-3">
            <div className="row g-2 align-items-end mb-2">
              <div className="col-5 col-sm-4">
                <label className="form-label small text-body-secondary">Знак</label>
                <select
                  className="form-select form-select-sm"
                  value={op}
                  onChange={(e) => {
                    const nextOp = e.target.value as CompareOp;
                    setOp(nextOp);
                    syncMode("binary", nextOp, threshold, trueAction, falseAction);
                  }}
                >
                  <option value="gt">&gt; больше</option>
                  <option value="gte">&gt;= не меньше</option>
                  <option value="lt">&lt; меньше</option>
                  <option value="lte">&lt;= не больше</option>
                </select>
              </div>
              <div className="col-7 col-sm-4">
                <label className="form-label small text-body-secondary">Число</label>
                <input
                  type="number"
                  step="any"
                  className="form-control form-control-sm"
                  value={threshold}
                  onChange={(e) => {
                    setThreshold(e.target.value);
                    syncMode("binary", op, e.target.value, trueAction, falseAction);
                  }}
                  placeholder={DEFAULT_THRESHOLD}
                />
              </div>
            </div>

            <div className="mb-2">
              <label className="form-label small text-body-secondary">Если условие подошло</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={trueAction}
                onChange={(e) => {
                  setTrueAction(e.target.value);
                  syncMode("binary", op, threshold, e.target.value, falseAction);
                }}
                placeholder="Выпить таблетку 1"
              />
            </div>

            <div>
              <label className="form-label small text-body-secondary">Во всех остальных случаях</label>
              <input
                type="text"
                className="form-control form-control-sm"
                value={falseAction}
                onChange={(e) => {
                  setFalseAction(e.target.value);
                  syncMode("binary", op, threshold, trueAction, e.target.value);
                }}
                placeholder="Выпить таблетку 2"
              />
            </div>
          </div>
        )}

        <button type="submit" className="btn btn-success w-100" disabled={creatingReminder}>
          {creatingReminder
            ? "Сохраняем..."
            : mode === "schedule"
            ? "Отправить график"
            : "Создать напоминание"}
        </button>
      </div>
    </form>
  );
}
