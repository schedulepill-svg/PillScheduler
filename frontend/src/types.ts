export type ReminderStatus = "waiting" | "answered" | "expired";

export interface Contact {
  id: string;
  owner_telegram_id: number;
  display_name: string;
  recipient_telegram_id: number;
  created_at: string;
}

export interface ReminderBranch {
  id: string;
  reminder_id?: string;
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
  deadline_at: string;
  allow_manual_number: boolean;
  status: ReminderStatus;
  selected_branch_id: string | null;
  entered_value: number | null;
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

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "https://pillscheduler.onrender.com";
