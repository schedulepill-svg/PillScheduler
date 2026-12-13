import {
  BranchDraft,
  ContactItem,
  MeInfo,
  ReminderIncoming,
  ReminderSent,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        initDataUnsafe?: {
          start_param?: string;
          user?: {
            id: number;
            first_name?: string;
          };
        };
        ready: () => void;
        expand: () => void;
      };
    };
  }
}

function getInitData(): string {
  return window.Telegram?.WebApp?.initData || "";
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_BASE) {
    throw new Error("Не задан VITE_API_URL");
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Telegram-Init-Data": getInitData(),
    ...(init.headers as Record<string, string> | undefined),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getMe: () => apiRequest<MeInfo>("/api/me"),

  getContacts: () =>
    apiRequest<{ contacts: ContactItem[] }>("/api/contacts").then((d) => d.contacts),

  addContact: (payload: { display_name: string; recipient_telegram_id: number }) =>
    apiRequest<{ contact: ContactItem }>("/api/contacts", {
      method: "POST",
      body: JSON.stringify(payload),
    }).then((d) => d.contact),

  getMyReminders: () =>
    apiRequest<{ reminders: ReminderIncoming[] }>("/api/reminders/my").then((d) => d.reminders),

  getSentReminders: () =>
    apiRequest<{ reminders: ReminderSent[] }>("/api/reminders/sent").then((d) => d.reminders),

  createReminder: (payload: {
    recipient_telegram_id: number;
    recipient_name: string;
    title: string;
    deadline_at: string;
    allow_manual_number: boolean;
    branches: BranchDraft[];
  }) =>
    apiRequest("/api/reminders", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  respondReminder: (
    reminderId: string,
    payload: { branch_key?: string; number_value?: number | null }
  ) =>
    apiRequest<{ status: string; user_reply: string; branch_label: string }>(
      `/api/reminders/${reminderId}/respond`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
};
