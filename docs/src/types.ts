export interface MeInfo {
  telegram_id: number;
  first_name: string;
}

export interface ContactItem {
  id: string;
  display_name: string;
  recipient_telegram_id: number;
}

export interface BranchDraft {
  branch_key: string;
  label: string;
  min_value: number | null;
  max_value: number | null;
  user_reply: string;
  report_note: string;
}

export interface BranchItem extends BranchDraft {
  id: string;
  reminder_id: string;
  sort_order: number;
}

export interface ReminderIncoming {
  id: string;
  title: string;
  deadline_at: string;
  allow_manual_number: boolean;
  status: "waiting" | "answered" | "expired";
  selected_branch_id: string | null;
  entered_value: number | null;
  answered_at: string | null;
  created_at: string;
  branches: BranchItem[];
}

export interface ReminderSent {
  id: string;
  recipient_name: string;
  recipient_telegram_id: number;
  title: string;
  deadline_at: string;
  status: "waiting" | "answered" | "expired";
  selected_branch_id: string | null;
  entered_value: number | null;
  answered_at: string | null;
  report_sent: boolean;
  created_at: string;
}
