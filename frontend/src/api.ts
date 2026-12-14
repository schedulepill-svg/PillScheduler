import { API_URL } from "./types";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
        initData?: string;
        initDataUnsafe?: {
          user?: {
            id?: number;
            first_name?: string;
            last_name?: string;
            username?: string;
          };
        };
      };
    };
  }
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number; idempotent?: boolean } = {}
): Promise<T> {
  const { timeoutMs = 9000, idempotent = false, headers: rawHeaders, ...rest } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(rawHeaders);
  if (rest.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const initData = window.Telegram?.WebApp?.initData;
  if (initData) {
    headers.set("X-Telegram-Init-Data", initData);
  }
  if (idempotent && !headers.has("Idempotency-Key")) {
    headers.set("Idempotency-Key", createIdempotencyKey());
  }

  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...rest,
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody?.detail) {
          detail =
            typeof errBody.detail === "string"
              ? errBody.detail
              : JSON.stringify(errBody.detail);
        }
      } catch {
        // ignore non-json error body
      }
      throw new Error(detail);
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error("Превышено время ожидания ответа от сервера (возможно, Render просыпается)");
    }
    throw err instanceof Error ? err : new Error("Неизвестная ошибка запроса");
  } finally {
    window.clearTimeout(timer);
  }
}
