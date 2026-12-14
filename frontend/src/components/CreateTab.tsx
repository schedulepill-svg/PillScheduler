import React, { useEffect, useRef, useState } from "react";
import type { BranchDraft, Contact, InviteLinkInfo } from "../types";

type ScenarioMode = "simple" | "binary";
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
  branchesDraft: BranchDraft[];
  creatingReminder: boolean;

  onSelectContact: (contactId: string) => void;
  onChangeRecipientName: (value: string) => void;
  onChangeRecipientTgId: (value: string) => void;
  onChangeTitle: (value: string) => void;
  onChangeRemindAtLocal: (value: string) => void;
  onChangeDeadlineLocal: (value: string) => void;
  onChangeAllowManualNumber: (checked: boolean) => void;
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
      trueMin = String(num + 0.0001);
      falseMax = String(num);
    } else if (op === "gte") {
      opSymbol = ">=";
      trueMin = String(num);
      falseMax = String(num - 0.0001);
    } else if (op === "lt") {
      opSymbol = "<";
      trueMax = String(num - 0.0001);
      falseMin = String(num);
    } else {
      opSymbol = "<=";
      trueMax = String(num);
      falseMin = String(num + 0.0001);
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

export function CreateTab({
  contacts,
  creatingInvite,
  inviteInfo,
  onCreateInvite,
  selectedContactId,
  recipientName,
  recipientTgId,
  title,
  remindAtLocal,
  deadlineLocal,
  branchesDraft,
  creatingReminder,
  onSelectContact,
  onChangeRecipientName,
  onChangeRecipientTgId,
  onChangeTitle,
  onChangeRemindAtLocal,
  onChangeDeadlineLocal,
  onChangeAllowManualNumber,
  onSetBranchesDraft,
  onCreateReminder,
}: CreateTabProps) {
  const [mode, setMode] = useState<ScenarioMode>("simple");
  const [op, setOp] = useState<CompareOp>("gt");
  const [threshold, setThreshold] = useState("90");
  const [trueAction, setTrueAction] = useState("Выпей таблетку Х");
  const [falseAction, setFalseAction] = useState("Выпей таблетку У");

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

  const syncMode = (
    nextMode: ScenarioMode,
    nextOp = op,
    nextThreshold = threshold,
    nextTrue = trueAction,
    nextFalse = falseAction
  ) => {
    setMode(nextMode);
    if (nextMode === "simple") {
      onChangeAllowManualNumber(false);
      onSetBranchesDraft(buildSimpleBranches());
    } else {
      onChangeAllowManualNumber(true);
      onSetBranchesDraft(buildBinaryBranches(nextOp, nextThreshold, nextTrue, nextFalse));
    }
  };

  useEffect(() => {
    if (branchesDraft.length === 0 || (branchesDraft.length === 1 && !branchesDraft[0].label)) {
      syncMode("simple");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCopyInvite = async () => {
    if (!inviteInfo?.invite_url) return;
    try {
      await navigator.clipboard.writeText(inviteInfo.invite_url);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleShareTelegram = () => {
    if (!inviteInfo?.invite_url) return;
    const shareText = encodeURIComponent(`Приглашение в PillScheduler: ${inviteInfo.invite_url}`);
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(
      inviteInfo.invite_url
    )}&text=${shareText}`;

    const tg = window.Telegram?.WebApp as
      | (NonNullable<Window["Telegram"]>["WebApp"] & { openTelegramLink?: (url: string) => void })
      | undefined;
    if (typeof tg?.openTelegramLink === "function") {
      tg.openTelegramLink(shareUrl);
    } else {
      window.open(shareUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="d-flex flex-column gap-3">
      {/* Форма создания напоминания */}
      <form onSubmit={onCreateReminder} className="card shadow-sm border-0">
        <div className="card-body">
          <h5 className="card-title mb-3">Новое напоминание</h5>

          {contacts.length > 0 && (
            <div className="mb-3">
              <label className="form-label small text-muted">Получатель из контактов</label>
              <select
                className="form-select"
                value={selectedContactId}
                onChange={(e) => onSelectContact(e.target.value)}
              >
                <option value="">— выбрать контакт —</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({c.recipient_telegram_id})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="row g-2 mb-3">
            <div className="col-12 col-sm-6">
              <label className="form-label small text-muted">Имя получателя</label>
              <input
                type="text"
                className="form-control"
                value={recipientName}
                onChange={(e) => onChangeRecipientName(e.target.value)}
                placeholder="Например, Мама"
              />
            </div>
            <div className="col-12 col-sm-6">
              <label className="form-label small text-muted">Telegram ID</label>
              <input
                type="number"
                className="form-control"
                value={recipientTgId}
                onChange={(e) => onChangeRecipientTgId(e.target.value)}
                placeholder="123456789"
              />
            </div>
          </div>

          <div className="mb-3">
            <label className="form-label small text-muted">Задача / препарат</label>
            <input
              type="text"
              className="form-control"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder={
                mode === "simple"
                  ? "Например, 9:00 Престанс 2,5 мг"
                  : "Например, Измерить давление"
              }
            />
          </div>

          <div className="row g-2 mb-3">
            <div className="col-12 col-sm-6">
              <label className="form-label small text-muted">Когда отправить (время)</label>
              <input
                type="datetime-local"
                className="form-control"
                value={remindAtLocal}
                onChange={(e) => onChangeRemindAtLocal(e.target.value)}
              />
            </div>
            <div className="col-12 col-sm-6">
              <label className="form-label small text-muted">Дедлайн ответа</label>
              <input
                type="datetime-local"
                className="form-control"
                value={deadlineLocal}
                onChange={(e) => onChangeDeadlineLocal(e.target.value)}
              />
            </div>
          </div>

          {/* Переключатель типа сценария */}
          <div className="mb-3">
            <label className="form-label small text-muted d-block">Тип задачи</label>
            <div className="btn-group w-100" role="group">
              <button
                type="button"
                className={`btn btn-sm ${
                  mode === "simple" ? "btn-primary" : "btn-outline-primary"
                }`}
                onClick={() => syncMode("simple")}
              >
                Обычное (Принято / Пропущено)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  mode === "binary" ? "btn-primary" : "btn-outline-primary"
                }`}
                onClick={() => syncMode("binary")}
              >
                С условием по числу
              </button>
            </div>
          </div>

          {mode === "binary" && (
            <div className="p-3 bg-light rounded border mb-3">
              <div className="row g-2 align-items-end mb-2">
                <div className="col-5 col-sm-4">
                  <label className="form-label small text-muted">Если значение</label>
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
                  <label className="form-label small text-muted">Порог (число)</label>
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
                <label className="form-label small text-muted">Тогда (если условие выполнено)</label>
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
                <label className="form-label small text-muted">Иначе (если не выполнено)</label>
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

          <button type="submit" className="btn btn-primary w-100" disabled={creatingReminder}>
            {creatingReminder ? "Создание..." : "Создать напоминание"}
          </button>
        </div>
      </form>

      {/* Контакты на этой же странице */}
      <div className="card shadow-sm border-0">
        <div className="card-body">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <h5 className="card-title mb-0">Контакты ({contacts.length})</h5>
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              onClick={onCreateInvite}
              disabled={creatingInvite}
            >
              {creatingInvite ? "Создание..." : "+ Пригласить"}
            </button>
          </div>

          <p className="text-muted small mb-2">
            Нажмите «+ Пригласить» и перешлите ссылку человеку. Когда он откроет бота, вам придёт
            кнопка сохранения контакта.
          </p>

          {inviteInfo && (
            <div className="p-2 bg-light rounded border mb-3">
              <div className="small text-muted mb-1">Ссылка приглашения:</div>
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
                  onClick={() => void handleCopyInvite()}
                >
                  {copied ? "Скопировано" : "Скопировать"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={handleShareTelegram}
                >
                  Переслать в Telegram
                </button>
              </div>
            </div>
          )}

          {contacts.length === 0 ? (
            <p className="text-muted small mb-0">Контактов пока нет.</p>
          ) : (
            <div className="list-group list-group-flush">
              {contacts.map((c) => {
                const isSelected = selectedContactId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectContact(c.id)}
                    className={`list-group-item list-group-item-action d-flex justify-content-between align-items-center px-2 ${
                      isSelected ? "active" : ""
                    }`}
                  >
                    <div>
                      <div className="fw-medium">{c.display_name}</div>
                      <small className={isSelected ? "text-white-50" : "text-muted"}>
                        ID: {c.recipient_telegram_id}
                      </small>
                    </div>
                    <span className={`badge ${isSelected ? "bg-light text-primary" : "bg-secondary"}`}>
                      {isSelected ? "Выбран" : "Выбрать"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
