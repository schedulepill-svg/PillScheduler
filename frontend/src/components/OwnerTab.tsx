import React, { useEffect, useState } from "react";
import type { BranchDraft, Contact, Reminder } from "../types";
import { styles } from "../styles";
import { formatDateTime } from "../utils";

type Op = "gt" | "gte" | "lt" | "lte" | "eq";
type Combinator = "AND" | "OR";

interface MetricDef {
  id: string;
  name: string;
}

interface ConditionItem {
  id: string;
  metricId: string;
  op: Op;
  value: string;
}

interface RuleRow {
  id: string;
  combinator: Combinator;
  conditions: ConditionItem[];
  reply: string;
  nextStepIndex: number | null;
}

interface StepBlock {
  id: string;
  title: string;
  metrics: MetricDef[];
  rules: RuleRow[];
  fallbackReply: string;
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

const OP_SYMBOL: Record<Op, string> = {
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  eq: "=",
};

function createDefaultSteps(): StepBlock[] {
  return [
    {
      id: "step_1",
      title: "Замер и проверка",
      metrics: [
        { id: "m_bp", name: "давление" },
        { id: "m_temp", name: "температура" },
      ],
      rules: [
        {
          id: "r_1",
          combinator: "AND",
          conditions: [
            { id: "c_1", metricId: "m_bp", op: "gt", value: "90" },
            { id: "c_2", metricId: "m_temp", op: "gt", value: "37" },
            { id: "c_3", metricId: "m_temp", op: "lt", value: "39" },
          ],
          reply: "Выпей таблетку Х",
          nextStepIndex: null,
        },
        {
          id: "r_2",
          combinator: "AND",
          conditions: [{ id: "c_4", metricId: "m_bp", op: "lte", value: "90" }],
          reply: "Выпей таблетку У",
          nextStepIndex: null,
        },
      ],
      fallbackReply: "Уточните состояние и при необходимости свяжитесь с врачом",
    },
  ];
}

function summarizeConditions(
  step: StepBlock,
  rule: RuleRow
): { expr: string; minVal: string; maxVal: string } {
  const metricMap = new Map(step.metrics.map((m) => [m.id, m.name.trim() || "значение"]));
  const parts: string[] = [];
  let minBound: number | null = null;
  let maxBound: number | null = null;

  for (const c of rule.conditions) {
    const raw = c.value.trim();
    const num = Number(raw);
    const hasNum = raw !== "" && Number.isFinite(num);
    const metricName = metricMap.get(c.metricId) ?? "значение";
    const sym = OP_SYMBOL[c.op];

    parts.push(`${metricName} ${sym} ${raw || "?"}`);

    if (hasNum) {
      if (c.op === "gt") {
        const v = num + 0.0001;
        minBound = minBound === null ? v : Math.max(minBound, v);
      } else if (c.op === "gte") {
        minBound = minBound === null ? num : Math.max(minBound, num);
      } else if (c.op === "lt") {
        const v = num - 0.0001;
        maxBound = maxBound === null ? v : Math.min(maxBound, v);
      } else if (c.op === "lte") {
        maxBound = maxBound === null ? num : Math.min(maxBound, num);
      } else if (c.op === "eq") {
        minBound = minBound === null ? num : Math.max(minBound, num);
        maxBound = maxBound === null ? num : Math.min(maxBound, num);
      }
    }
  }

  const joiner = rule.combinator === "AND" ? " И " : " ИЛИ ";
  return {
    expr: parts.join(joiner),
    minVal: minBound !== null ? String(minBound) : "",
    maxVal: maxBound !== null ? String(maxBound) : "",
  };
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
  const [steps, setSteps] = useState<StepBlock[]>(createDefaultSteps);

  const commitSteps = (nextSteps: StepBlock[]) => {
    setSteps(nextSteps);

    const compiled: Array<{
      key: string;
      label: string;
      minVal: string;
      maxVal: string;
      reply: string;
      note: string;
      hasNumber: boolean;
    }> = [];

    nextSteps.forEach((step, sIdx) => {
      step.rules.forEach((rule, rIdx) => {
        const { expr, minVal, maxVal } = summarizeConditions(step, rule);
        const nextTag = rule.nextStepIndex !== null ? ` -> Шаг #${rule.nextStepIndex + 1}` : "";
        const replyText = rule.reply.trim() || "Принято";
        const hasNumber = rule.conditions.some((c) => c.value.trim() !== "");

        compiled.push({
          key: `s${sIdx + 1}_r${rIdx + 1}`,
          label: `Шаг #${sIdx + 1}: если ${expr || "условие"} -> ${replyText}${nextTag}`,
          minVal,
          maxVal,
          reply: replyText,
          note: `[Шаг #${sIdx + 1}] ${expr} => ${replyText}${nextTag}`,
          hasNumber,
        });
      });

      if (step.fallbackReply.trim()) {
        compiled.push({
          key: `s${sIdx + 1}_fallback`,
          label: `Шаг #${sIdx + 1}: иначе -> ${step.fallbackReply.trim()}`,
          minVal: "",
          maxVal: "",
          reply: step.fallbackReply.trim(),
          note: `[Шаг #${sIdx + 1}] Иначе => ${step.fallbackReply.trim()}`,
          hasNumber: false,
        });
      }
    });

    const needed = Math.max(1, compiled.length);
    while (branchesDraft.length < needed) {
      onAddBranchDraft();
    }
    if (branchesDraft.length > needed) {
      for (let i = branchesDraft.length - 1; i >= needed; i--) {
        onRemoveBranchDraft(i);
      }
    }

    compiled.forEach((item, idx) => {
      onUpdateBranchDraft(idx, "branch_key", item.key);
      onUpdateBranchDraft(idx, "label", item.label);
      onUpdateBranchDraft(idx, "min_value", item.minVal);
      onUpdateBranchDraft(idx, "max_value", item.maxVal);
      onUpdateBranchDraft(idx, "user_reply", item.reply);
      onUpdateBranchDraft(idx, "report_note", item.note);
    });

    if (compiled.some((x) => x.hasNumber) && !allowManualNumber) {
      onChangeAllowManualNumber(true);
    }
  };

  useEffect(() => {
    if (branchesDraft.length === 1 && !branchesDraft[0].label) {
      commitSteps(steps);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addStep = () => {
    const idx = steps.length;
    const firstMetricId = `m_${idx + 1}_1`;
    const next: StepBlock[] = [
      ...steps,
      {
        id: `step_${idx + 1}_${Date.now()}`,
        title: `Следующий этап #${idx + 1}`,
        metrics: [{ id: firstMetricId, name: "показатель" }],
        rules: [
          {
            id: `r_${Date.now()}_1`,
            combinator: "AND",
            conditions: [{ id: `c_${Date.now()}_1`, metricId: firstMetricId, op: "gt", value: "" }],
            reply: "",
            nextStepIndex: null,
          },
        ],
        fallbackReply: "",
      },
    ];
    commitSteps(next);
  };

  const removeStep = (sIdx: number) => {
    if (steps.length <= 1) return;
    const next = steps
      .filter((_, i) => i !== sIdx)
      .map((s) => ({
        ...s,
        rules: s.rules.map((r) => {
          if (r.nextStepIndex === null) return r;
          if (r.nextStepIndex === sIdx) return { ...r, nextStepIndex: null };
          if (r.nextStepIndex > sIdx) return { ...r, nextStepIndex: r.nextStepIndex - 1 };
          return r;
        }),
      }));
    commitSteps(next);
  };

  const addMetric = (sIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      return {
        ...s,
        metrics: [...s.metrics, { id: `m_${Date.now()}_${s.metrics.length + 1}`, name: "" }],
      };
    });
    commitSteps(next);
  };

  const updateMetricName = (sIdx: number, mId: string, name: string) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      return {
        ...s,
        metrics: s.metrics.map((m) => (m.id === mId ? { ...m, name } : m)),
      };
    });
    commitSteps(next);
  };

  const addRule = (sIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      const defaultMetric = s.metrics[0]?.id ?? "m_default";
      return {
        ...s,
        rules: [
          ...s.rules,
          {
            id: `r_${Date.now()}_${s.rules.length + 1}`,
            combinator: "AND" as Combinator,
            conditions: [
              { id: `c_${Date.now()}_1`, metricId: defaultMetric, op: "gt" as Op, value: "" },
            ],
            reply: "",
            nextStepIndex: null,
          },
        ],
      };
    });
    commitSteps(next);
  };

  const removeRule = (sIdx: number, rIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx || s.rules.length <= 1) return s;
      return { ...s, rules: s.rules.filter((_, idx) => idx !== rIdx) };
    });
    commitSteps(next);
  };

  const updateRule = (sIdx: number, rIdx: number, patch: Partial<RuleRow>) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      return {
        ...s,
        rules: s.rules.map((r, idx) => (idx === rIdx ? { ...r, ...patch } : r)),
      };
    });
    commitSteps(next);
  };

  const addCondition = (sIdx: number, rIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      const fallbackMetric = s.metrics[Math.min(1, s.metrics.length - 1)]?.id ?? s.metrics[0]?.id ?? "m";
      return {
        ...s,
        rules: s.rules.map((r, idx) => {
          if (idx !== rIdx) return r;
          return {
            ...r,
            conditions: [
              ...r.conditions,
              {
                id: `c_${Date.now()}_${r.conditions.length + 1}`,
                metricId: fallbackMetric,
                op: "lt" as Op,
                value: "",
              },
            ],
          };
        }),
      };
    });
    commitSteps(next);
  };

  const removeCondition = (sIdx: number, rIdx: number, cIdx: number) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      return {
        ...s,
        rules: s.rules.map((r, idx) => {
          if (idx !== rIdx || r.conditions.length <= 1) return r;
          return { ...r, conditions: r.conditions.filter((_, i2) => i2 !== cIdx) };
        }),
      };
    });
    commitSteps(next);
  };

  const updateCondition = (
    sIdx: number,
    rIdx: number,
    cIdx: number,
    patch: Partial<ConditionItem>
  ) => {
    const next = steps.map((s, i) => {
      if (i !== sIdx) return s;
      return {
        ...s,
        rules: s.rules.map((r, idx) => {
          if (idx !== rIdx) return r;
          return {
            ...r,
            conditions: r.conditions.map((c, i2) => (i2 === cIdx ? { ...c, ...patch } : c)),
          };
        }),
      };
    });
    commitSteps(next);
  };

  return (
    <section style={styles.section}>
      <form onSubmit={onCreateReminder} style={styles.card}>
        <h2 style={styles.h2}>Новое напоминание</h2>

        {contacts.length > 0 && (
          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Получатель из контактов</span>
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
            <span style={styles.labelText}>Имя</span>
            <input
              type="text"
              value={recipientName}
              onChange={(e) => onChangeRecipientName(e.target.value)}
              placeholder="Имя получателя"
              style={styles.input}
            />
          </label>

          <label style={styles.fieldGroup}>
            <span style={styles.labelText}>Telegram ID</span>
            <input
              type="number"
              value={recipientTgId}
              onChange={(e) => onChangeRecipientTgId(e.target.value)}
              style={styles.input}
            />
          </label>
        </div>

        <label style={styles.fieldGroup}>
          <span style={styles.labelText}>Напоминание</span>
          <input
            type="text"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Например, Проверка давления и температуры"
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
            <span>Числовой ввод</span>
          </label>
        </div>

        <div style={styles.fieldGroup}>
          <div style={styles.cardTop}>
            <span style={styles.labelText}>Логика и ветки</span>
            <button type="button" style={styles.ghostBtn} onClick={addStep}>
              + Шаг
            </button>
          </div>

          <div style={styles.stack}>
            {steps.map((step, sIdx) => (
              <div key={step.id} style={styles.branchCard}>
                <div style={styles.cardTop}>
                  <strong>Шаг #{sIdx + 1}</strong>
                  {steps.length > 1 && (
                    <button type="button" style={styles.dangerBtn} onClick={() => removeStep(sIdx)}>
                      Удалить шаг
                    </button>
                  )}
                </div>

                <div style={styles.fieldGroup}>
                  <div style={styles.cardTop}>
                    <span style={styles.smallLabel}>Показатели (что вводит человек)</span>
                    <button type="button" style={styles.ghostBtn} onClick={() => addMetric(sIdx)}>
                      + Показатель
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                    {step.metrics.map((m) => (
                      <input
                        key={m.id}
                        type="text"
                        value={m.name}
                        onChange={(e) => updateMetricName(sIdx, m.id, e.target.value)}
                        placeholder="давление"
                        style={{ ...styles.input, width: "auto", minWidth: 130 }}
                      />
                    ))}
                  </div>
                </div>

                <div style={styles.stack}>
                  {step.rules.map((rule, rIdx) => {
                    const preview = summarizeConditions(step, rule);
                    return (
                      <div
                        key={rule.id}
                        style={{
                          padding: 10,
                          borderRadius: 8,
                          border: "1px solid rgba(128,128,128,0.25)",
                        }}
                      >
                        <div style={styles.cardTop}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={styles.smallLabel}>Правило #{rIdx + 1}: если</span>
                            <select
                              value={rule.combinator}
                              onChange={(e) =>
                                updateRule(sIdx, rIdx, { combinator: e.target.value as Combinator })
                              }
                              style={{ ...styles.input, width: "auto", padding: "4px 8px" }}
                            >
                              <option value="AND">все (И)</option>
                              <option value="OR">любое (ИЛИ)</option>
                            </select>
                          </div>

                          {step.rules.length > 1 && (
                            <button
                              type="button"
                              style={styles.dangerBtn}
                              onClick={() => removeRule(sIdx, rIdx)}
                            >
                              Удалить правило
                            </button>
                          )}
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                          {rule.conditions.map((c, cIdx) => (
                            <div
                              key={c.id}
                              style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}
                            >
                              {cIdx > 0 && (
                                <span style={styles.smallLabel}>
                                  {rule.combinator === "AND" ? "И" : "ИЛИ"}
                                </span>
                              )}

                              <select
                                value={c.metricId}
                                onChange={(e) =>
                                  updateCondition(sIdx, rIdx, cIdx, { metricId: e.target.value })
                                }
                                style={{ ...styles.input, width: "auto", minWidth: 120 }}
                              >
                                {step.metrics.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name.trim() || "показатель"}
                                  </option>
                                ))}
                              </select>

                              <select
                                value={c.op}
                                onChange={(e) =>
                                  updateCondition(sIdx, rIdx, cIdx, { op: e.target.value as Op })
                                }
                                style={{ ...styles.input, width: "auto" }}
                              >
                                <option value="gt">&gt;</option>
                                <option value="gte">&gt;=</option>
                                <option value="lt">&lt;</option>
                                <option value="lte">&lt;=</option>
                                <option value="eq">=</option>
                              </select>

                              <input
                                type="number"
                                step="any"
                                value={c.value}
                                onChange={(e) =>
                                  updateCondition(sIdx, rIdx, cIdx, { value: e.target.value })
                                }
                                placeholder="число"
                                style={{ ...styles.input, width: 100 }}
                              />

                              {rule.conditions.length > 1 && (
                                <button
                                  type="button"
                                  style={styles.dangerBtn}
                                  onClick={() => removeCondition(sIdx, rIdx, cIdx)}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div style={{ marginTop: 8 }}>
                          <button
                            type="button"
                            style={styles.ghostBtn}
                            onClick={() => addCondition(sIdx, rIdx)}
                          >
                            + Условие (И / ИЛИ)
                          </button>
                        </div>

                        <div style={{ ...styles.grid2, marginTop: 10 }}>
                          <label style={styles.fieldGroup}>
                            <span style={styles.smallLabel}>Тогда (сообщение / действие)</span>
                            <input
                              type="text"
                              value={rule.reply}
                              onChange={(e) => updateRule(sIdx, rIdx, { reply: e.target.value })}
                              placeholder="Например, Выпей таблетку Х"
                              style={styles.input}
                            />
                          </label>

                          <label style={styles.fieldGroup}>
                            <span style={styles.smallLabel}>Дальше</span>
                            <select
                              value={rule.nextStepIndex === null ? "" : String(rule.nextStepIndex)}
                              onChange={(e) =>
                                updateRule(sIdx, rIdx, {
                                  nextStepIndex:
                                    e.target.value === "" ? null : Number(e.target.value),
                                })
                              }
                              style={styles.input}
                            >
                              <option value="">Завершить</option>
                              {steps.map((st, idx) =>
                                idx === sIdx ? null : (
                                  <option key={st.id} value={String(idx)}>
                                    Шаг #{idx + 1}
                                  </option>
                                )
                              )}
                            </select>
                          </label>
                        </div>

                        <div style={{ ...styles.muted, marginTop: 6, fontSize: 12 }}>
                          Формула: если {preview.expr || "—"} → «{rule.reply.trim() || "—"}»
                          {rule.nextStepIndex !== null ? ` → Шаг #${rule.nextStepIndex + 1}` : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <button type="button" style={styles.ghostBtn} onClick={() => addRule(sIdx)}>
                    + Правило
                  </button>
                </div>

                <label style={{ ...styles.fieldGroup, marginTop: 10 }}>
                  <span style={styles.smallLabel}>Иначе (если ни одно правило не подошло)</span>
                  <input
                    type="text"
                    value={step.fallbackReply}
                    onChange={(e) => {
                      const next = steps.map((item, i) =>
                        i === sIdx ? { ...item, fallbackReply: e.target.value } : item
                      );
                      commitSteps(next);
                    }}
                    placeholder="Например, Повторно замерить через 30 мин"
                    style={styles.input}
                  />
                </label>
              </div>
            ))}
          </div>
        </div>

        <button type="submit" style={styles.primaryBtn} disabled={creatingReminder}>
          {creatingReminder ? "Создание..." : "Создать"}
        </button>
      </form>

      <h2 style={{ ...styles.h2, marginTop: 24 }}>Мои напоминания</h2>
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
                    {r.status === "waiting"
                      ? "ожидает"
                      : r.status === "answered"
                      ? "выполнено"
                      : "просрочено"}
                  </span>
                </div>
                <p style={styles.muted}>
                  Кому: {r.recipient_name} ({r.recipient_telegram_id}) • Дедлайн:{" "}
                  {formatDateTime(r.deadline_at)}
                </p>
                <p style={styles.muted}>
                  Правил: {r.branches.length}
                  {chosenBranch ? ` • Результат: ${chosenBranch.report_note}` : ""}
                  {r.entered_value !== null ? ` • Значение: ${r.entered_value}` : ""}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
