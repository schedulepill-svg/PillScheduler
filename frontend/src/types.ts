import { DEFAULT_API_BASE_URL } from "./config/api";

export const API_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  DEFAULT_API_BASE_URL;

export type ReminderStatus =
  | "waiting"
  | "answered"
  | "expired"
  | "cancelled"
  | (string & {});

export type RepeatMode = "once" | "daily";
export type ReminderKind = "reminder" | "schedule";

export interface Contact {
  id: string;
  owner_telegram_id: number;
  display_name: string;
  recipient_telegram_id: number;
  created_at: string;
}

export interface ReminderBranch {
  id: string;
  reminder_id: string;
  branch_key: string;
  sort_order: number;
  label: string;
  min_value: number | null;
  max_value: number | null;
  user_reply: string;
  report_note: string;
}

export interface Reminder {
  id: string;
  owner_telegram_id: number;
  recipient_telegram_id: number;
  recipient_name: string;
  title: string;
  kind?: ReminderKind;
  note?: string | null;
  remind_at?: string;
  notified_at?: string | null;
  deadline_at: string;
  allow_manual_number: boolean;
  repeat_mode?: RepeatMode;
  repeat_until?: string | null;
  status: ReminderStatus;
  selected_branch_id: string | null;
  entered_value: number | null;
  complaints?: string | null;
  answered_at: string | null;
  report_sent: boolean;
  created_at: string;
  branches: ReminderBranch[];
}

export interface BranchDraft {
  branch_key: string;
  label: string;
  min_value: string;
  max_value: string;
  user_reply: string;
  report_note: string;
}

export interface BranchCreatePayload {
  branch_key: string;
  sort_order: number;
  label: string;
  min_value: number | null;
  max_value: number | null;
  user_reply: string;
  report_note: string;
}

export interface CreateReminderPayload {
  owner_telegram_id: number;
  recipient_telegram_id: number;
  recipient_name: string;
  title: string;
  kind?: ReminderKind;
  note?: string | null;
  remind_at?: string;
  deadline_at: string;
  allow_manual_number: boolean;
  repeat_mode?: RepeatMode;
  repeat_until?: string | null;
  branches: BranchCreatePayload[];
}

export interface UpdateReminderPayload {
  recipient_telegram_id?: number;
  recipient_name?: string;
  title?: string;
  kind?: ReminderKind;
  note?: string | null;
  remind_at?: string;
  deadline_at?: string;
  allow_manual_number?: boolean;
  repeat_mode?: RepeatMode;
  repeat_until?: string | null;
  branches?: BranchCreatePayload[];
}

export interface AnswerReminderPayload {
  recipient_telegram_id: number;
  selected_branch_id: string | null;
  entered_value: number | null;
  complaints?: string | null;
}

export interface InviteLinkInfo {
  token: string;
  invite_url: string;
  expires_at: string;
}
