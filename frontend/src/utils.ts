import type { BranchDraft } from "./types";

const ALMATY_TIMEZONE = "Asia/Almaty";

export function toDatetimeLocalValue(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ALMATY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("ru-RU", {
    timeZone: ALMATY_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString("ru-RU", {
    timeZone: ALMATY_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function defaultBranchesDraft(): BranchDraft[] {
  return [
    {
      branch_key: "taken",
      label: "Принял вовремя",
      min_value: "",
      max_value: "",
      user_reply: "Отлично, приём зафиксирован.",
      report_note: "Принято по расписанию",
    },
    {
      branch_key: "dose_value",
      label: "Указать значение / дозу",
      min_value: "0",
      max_value: "500",
      user_reply: "Значение записано, спасибо.",
      report_note: "Указано числовое значение",
    },
    {
      branch_key: "skipped",
      label: "Пропустил / отложил",
      min_value: "",
      max_value: "",
      user_reply: "Понял, отмечено как пропуск/перенос.",
      report_note: "Приём не подтверждён",
    },
  ];
}
