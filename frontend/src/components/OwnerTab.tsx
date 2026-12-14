import React, { useEffect, useState } from "react";
import type { BranchDraft, Contact, Reminder } from "../types";
import { styles } from "../styles";
import { formatDateTime } from "../utils";

type RuleOperator = "gt" | "gte" | "lt" | "lte" | "eq";

interface ScenarioRule {
  id: string;
  op: RuleOperator;
  threshold: string;
  actionText: string;
  nextStepIndex: number | null; // null = завершить после этого шага, число = индекс шага в steps
}

interface ScenarioStep {
  id: string;
  prompt: string;
  rules: ScenarioRule[];
}

interface OwnerTabProps {
  contacts: Contact[];
  ownedReminders: Reminder[];
  selectedContactId: string;
  recipientName: string;
  recipientTgId: string;
  title: string;
  deadlineLocal: string;
  allowManualNumber: boolean;
  branchesDraft: BranchDraft[];
  creatingReminder: boolean;
  onSelectContact: (contactId: string) => void;
  onChangeRecipientName: (value: string) => void;
  onChangeRecipientTgId: (value: string) => void;
  onChangeTitle: (value: string) => void;
  onChangeDeadlineLocal: (value: string) => void;
  onChangeAllowManualNumber: (checked: boolean) => void;
  onUpdateBranchDraft: (idx: number, field: keyof BranchDraft, value: string) => void;
  onAddBranchDraft: () => void;
  onRemoveBranchDraft: (idx: number) => void;
  onCreateReminder: (e: React.FormEvent) => void;
}

const OP_LABELS: Record<RuleOperator, string> = {
  gt: "Если >",
  gte: "Если >=",
  lt: "Если <",
  lte: "Если <=",
  eq: "Если =",
};

function makeInitialSteps(): ScenarioStep[] {
  return [
    {
      id: "step_1",
      prompt: "Введите давление",
      rules: [
        {
          id: "rule_1",
          op: "gt",
          threshold: "90",
          actionText: "Выпей таблетку Х",
          nextStepIndex: null,
        },
        {
          id: "rule_2",
          op: "lte",
          threshold: "90",
          actionText: "Выпей таблетку У",
          nextStepIndex: null,
        },
      ],
    },
  ];
}

function ruleToMinMax(op: RuleOperator, rawVal: string): { min_value: string; max_value: string } {
  const num = Number(rawVal);
  if (rawVal.trim() === "" || !Number.isFinite(num)) {
    return { min_value: "", max_value: "" };
  }
  switch (op) {
    case "gt":
      return { min_value: String(num + 0.0001), max_value: "" };
    case "gte":
      return { min_value: String(num), max_value: "" };
    case "lt":
      return { min_value: "", max_value: String(num - 0.0001) };
    case "lte":
      return { min_value: "", max_value: String(num) };
    case "eq":
      return { min_value: String(num), max_value: String(num) };
  }
}

export function OwnerTab({
  contacts,
  ownedReminders,
  selectedContactId,
  recipientName,
  recipientTgId,
  title,
  deadlineLocal,
  allowManualNumber,
  branchesDraft,
  creatingReminder,
  onSelectContact,
  onChangeRecipientName,
  onChangeRecipientTgId,
  onChangeTitle,
  onChangeDeadlineLocal,
  onChangeAllowManualNumber,
  onUpdateBranchDraft,
  onAddBranchDraft,
  onRemoveBranchDraft,
  onCreateReminder,
}: OwnerTabProps) {
  const [steps, setSteps] = useState<ScenarioStep[]>(makeInitialSteps);

  // Синхронизируем конструктор шагов с branchesDraft, чтобы onCreateReminder получил готовые ветки
  const syncStepsToDrafts = (nextSteps: ScenarioStep[]) => {
    setSteps(nextSteps);

    const flatRules: Array<{
      stepIdx: number;
      prompt: string;
      rule: ScenarioRule;
    }> = [];

    nextSteps.forEach((step, stepIdx) => {
      step.rules.forEach((rule) => {
        flatRules.push({ stepIdx, prompt: step.prompt, rule });
      });
    });

    const targetCount = Math.max(1, flatRules.length);

    // Подгоняем длину branchesDraft под количество правил
    while (branchesDraft.length < targetCount) {
      onAddBranchDraft();
    }
    if (branchesDraft.length > targetCount) {
      for (let i = branchesDraft.length - 1; i >= targetCount; i--) {
        onRemoveBranchDraft(i);
      }
    }

    flatRules.forEach(({ stepIdx, prompt, rule }, idx) => {
      const bounds = ruleToMinMax(rule.op, rule.threshold);
      const condLabel =
        rule.threshold.trim() !== "" ? `${OP_LABELS[rule.op]} ${rule.threshold.trim()}` : OP_LABELS[rule.op];
      const nextHint =
        rule.nextStepIndex !== null ? ` -> далее шаг #${rule.nextStepIndex + 1}` : "";
      const actionPart = rule.actionText.trim() || "Действие";
      const labelText = `[Шаг #${stepIdx + 1}] ${condLabel}: ${actionPart}${nextHint}`;
      const noteText = prompt.trim()
        ? `${prompt.trim()} (${condLabel}) -> ${actionPart}${nextHint}`
        : `${condLabel} -> ${actionPart}${nextHint}`;

      onUpdateBranchDraft(idx, "branch_key", `step_${stepIdx + 1}_rule_${idx + 1}`);
      onUpdateBranchDraft(idx, "label", labelText);
      onUpdateBranchDraft(idx, "min_value", bounds.min_value);
      onUpdateBranchDraft(idx, "max_value", bounds.max_value);
      onUpdateBranchDraft(idx, "user_reply", rule.actionText.trim() || "Принято.");
      onUpdateBranchDraft(idx, "report_note", noteText);
    });

    const hasNumericRule = flatRules.some(({ rule }) => rule.threshold.trim() !== "");
    if (hasNumericRule && !allowManualNumber) {
      onChangeAllowManualNumber(true);
    }
  };

  // Первичная инициализация веток при монтировании, если черновик пустой
  useEffect(() => {
    if (branchesDraft.length === 1 && !branchesDraft[0].label) {
      syncStepsToDrafts(steps);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddStep = () => {
    const nextIndex = steps.length;
    const newStep: ScenarioStep = {
      id: `step_${nextIndex + 1}_${Date.now()}`,
      prompt: "Повторный замер / вопрос",
      rules: [
        {
          id: `rule_${Date.now()}_1`,
          op: "gt",
          threshold: "90",
          actionText: "Выпей дополнительную дозу",
          nextStepIndex: null,
        },
        {
          id: `rule_${Date.now()}_2`,
          op: "lte",
          threshold: "90",
          actionText: "Продолжить по плану",
          nextStepIndex: null,
        },
      ],
    };
    syncStepsToDrafts([...steps, newStep]);
  };

  const handleRemoveStep = (stepIdx: number) => {
    if (steps.length <= 1) return;
    const filtered = steps
      .filter((_, i) => i !== stepIdx)
      .map((s) => ({
        ...s,
        rules: s.rules.map((r) => {
          if (r.nextStepIndex === null) return r;
          if (r.nextStepIndex === stepIdx) return { ...r, nextStepIndex: null };
          if (r.nextStepIndex > stepIdx) return { ...r, nextStepIndex: r.nextStepIndex - 1 };
          return r;
        }),
      }));
    syncStepsToDrafts(filtered);
  };

  const handleStepPromptChange = (stepIdx: number, prompt: string) => {
    const next = steps.map((s, i) => (i === stepIdx ? { ...s, prompt } : s));
    syncStepsToDrafts(next);
  };

  const handleAddRule = (stepIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== stepIdx) return s;
      return {
        ...s,
        rules: [
          ...s.rules,
          {
            id: `rule_${Date.now()}_${s.rules.length + 1}`,
            op: "gt" as RuleOperator,
            threshold: "",
            actionText: "",
            nextStepIndex: null,
          },
        ],
      };
    });
    syncStepsToDrafts(next);
  };

  const handleRemoveRule = (stepIdx: number, ruleIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== stepIdx || s.rules.length <= 1) return s;
      return {
        ...s,
        rules: s.rules.filter((_, rI) => rI !== ruleIdx),
      };
    });
    syncStepsToDrafts(next);
  };

  const handleRuleChange = (
    stepIdx: number,
    ruleIdx: number,
    patch: Partial<ScenarioRule>
  ) => {
    const next = steps.map((s, i) => {
      if (i !== stepIdx) return s;
      return {
        ...s,
        rules: s.rules.map((r, rI) => (rI === ruleIdx ? { ...r, ...patch } : r)),
      };
    });
    syncStepsToDrafts(next);
  };

  return (
    <section style={styles.section}>
      <form onSubmit={onCreateReminder} style={styles.card}>
        <h2 style={styles.h2}>Новое напоминание</h2>

        {contacts.length > 0 && (
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Кому отправить (из контактов)</span>
            <select
              value={selectedContactId}
              onChange={(e) => onSelectContact(e.target.value)}
              style={styles.input}
            >
              <option value="">— выбрать контакт —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.display_name} ({c.recipient_telegram_id})
                </option>
              ))}
            </select>
          </label>
        )}

        <div style={styles.grid2}>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Имя получателя</span>
            <input
              type="text"
              value={recipientName}
              onChange={(e) => onChangeRecipientName(e.target.value)}
              placeholder="Например, Алексей"
              style={styles.input}
            />
          </label>

          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Telegram ID получателя</span>
            <input
              type="number"
              value={recipientTgId}
              onChange={(e) => onChangeRecipientTgId(e.target.value)}
              style={styles.input}
            />
          </label>
        </div>

        <label style={styles.fieldGroup}>
          <span style={styles.labelText}>Заголовок напоминания</span>
          <input
            type="text"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Например, Контроль давления"
            style={styles.input}
          />
        </label>

        <div style={styles.grid2}>
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Дедлайн</span>
            <input
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => onChangeDeadlineLocal(e.target.value)}
              style={styles.input}
            />
          </label>

          <label style={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={allowManualNumber}
              onChange={(e) => onChangeAllowManualNumber(e.target.checked)}
            />
            <span>Получатель вводит число</span>
          </label>
        </div>

        <div style={styles.fieldGroup}>
          <div style={styles.cardTop}>
            <span style={styles.labelText}>Шаги и условия</span>
            <button type="button" style={styles.ghostBtn} onClick={handleAddStep}>
              + Добавить шаг
            </button>
          </div>

          <div style={styles.stack}>
            {steps.map((step, stepIdx) => (
              <div key={step.id} style={styles.branchCard}>
                <div style={styles.cardTop}>
                  <strong>Шаг #{stepIdx + 1}</strong>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      style={styles.dangerBtn}
                      onClick={() => handleRemoveStep(stepIdx)}
                    >
                      Удалить шаг
                    </button>
                  )}
                </div>

                <label style={styles.fieldGroup}>
                  <span style={styles.smallLabel}>Что спрашиваем / замеряем</span>
                  <input
                    type="text"
                    value={step.prompt}
                    onChange={(e) => handleStepPromptChange(stepIdx, e.target.value)}
                    placeholder="Например, Введите давление"
                    style={styles.input}
                  />
                </label>

                <div style={styles.stack}>
                  {step.rules.map((rule, ruleIdx) => (
                    <div
                      key={rule.id}
                      style={{
                        padding: 10,
                        borderRadius: 8,
                        border: "1px solid rgba(128,128,128,0.25)",
                      }}
                    >
                      <div style={styles.cardTop}>
                        <span style={styles.smallLabel}>Условие #{ruleIdx + 1}</span>
                        {step.rules.length > 1 && (
                          <button
                            type="button"
                            style={styles.dangerBtn}
                            onClick={() => handleRemoveRule(stepIdx, ruleIdx)}
                          >
                            Убрать условие
                          </button>
                        )}
                      </div>

                      <div style={styles.grid2}>
                        <label style={styles.fieldGroup}>
                          <span style={styles.smallLabel}>Условие</span>
                          <select
                            value={rule.op}
                            onChange={(e) =>
                              handleRuleChange(stepIdx, ruleIdx, {
                                op: e.target.value as RuleOperator,
                              })
                            }
                            style={styles.input}
                          >
                            <option value="gt">Если &gt;</option>
                            <option value="gte">Если &gt;=</option>
                            <option value="lt">Если &lt;</option>
                            <option value="lte">Если &lt;=</option>
                            <option value="eq">Если =</option>
                          </select>
                        </label>

                        <label style={styles.fieldGroup}>
                          <span style={styles.smallLabel}>Значение (например, 90)</span>
                          <input
                            type="number"
                            step="any"
                            value={rule.threshold}
                            onChange={(e) =>
                              handleRuleChange(stepIdx, ruleIdx, { threshold: e.target.value })
                            }
                            placeholder="90"
                            style={styles.input}
                          />
                        </label>
                      </div>

                      <div style={styles.grid2}>
                        <label style={styles.fieldGroup}>
                          <span style={styles.smallLabel}>Что отправить получателю</span>
                          <input
                            type="text"
                            value={rule.actionText}
                            onChange={(e) =>
                              handleRuleChange(stepIdx, ruleIdx, { actionText: e.target.value })
                            }
                            placeholder="Например, Выпей таблетку Х"
                            style={styles.input}
                          />
                        </label>

                        <label style={styles.fieldGroup}>
                          <span style={styles.smallLabel}>Продолжить ветку дальше</span>
                          <select
                            value={rule.nextStepIndex === null ? "" : String(rule.nextStepIndex)}
                            onChange={(e) =>
                              handleRuleChange(stepIdx, ruleIdx, {
                                nextStepIndex:
                                  e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                            style={styles.input}
                          >
                            <option value="">Завершить на этом действии</option>
                            {steps.map((targetStep, targetIdx) =>
                              targetIdx === stepIdx ? null : (
                                <option key={targetStep.id} value={String(targetIdx)}>
                                  Перейти к шагу #{targetIdx + 1}
                                </option>
                              )
                            )}
                          </select>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    style={styles.ghostBtn}
                    onClick={() => handleAddRule(stepIdx)}
                  >
                    + Добавить условие
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <button type="submit" style={styles.primaryBtn} disabled={creatingReminder}>
          {creatingReminder ? "Создание..." : "Создать напоминание"}
        </button>
      </form>

      <h2 style={{ ...styles.h2, marginTop: 24 }}>Созданные мной напоминания</h2>
      {ownedReminders.length === 0 ? (
        <p style={styles.muted}>Напоминаний пока нет.</p>
      ) : (
        <div style={styles.stack}>
          {ownedReminders.map((r) => {
            const chosenBranch = r.branches.find((b) => b.id === r.selected_branch_id);
            return (
              <article key={r.id} style={styles.card}>
                <div style={styles.cardTop}>
                  <strong>{r.title}</strong>
                  <span
                    style={
                      r.status === "waiting"
                        ? styles.statusWaiting
                        : r.status === "answered"
                        ? styles.statusAnswered
                        : styles.statusExpired
                    }
                  >
                    {r.status}
                  </span>
                </div>
                <p style={styles.muted}>
                  Кому: {r.recipient_name} ({r.recipient_telegram_id}) • Дедлайн:{" "}
                  {formatDateTime(r.deadline_at)} • Отчёт отправлен: {r.report_sent ? "да" : "нет"}
                </p>
                <p style={styles.muted}>
                  Условий: {r.branches.length}
                  {chosenBranch ? ` • Выбрано: ${chosenBranch.report_note}` : ""}
                  {r.entered_value !== null ? ` • Число: ${r.entered_value}` : ""}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
