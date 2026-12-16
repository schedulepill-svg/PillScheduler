import { ALMATY_TIMEZONE } from "./config/timezone";
import type { BranchDraft } from "./types";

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
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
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
      branch_key: "number_value",
      label: "Указать число",
      min_value: "",
      max_value: "",
      user_reply: "Число записано, спасибо.",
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
