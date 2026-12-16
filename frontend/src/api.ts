import {
  API_REQUEST_TIMEOUT_MS,
  API_RETRY_DELAY_MS,
  DEFAULT_API_BASE_URL,
} from "./config/api";
import { API_URL } from "./types";

export interface TelegramWebAppInstance {
  ready: () => void;
  expand: () => void;
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };
  colorScheme?: "light" | "dark" | string;
  themeParams?: {
    bg_color?: string;
    secondary_bg_color?: string;
  };
  openTelegramLink?: (url: string) => void;
  onEvent?: (eventType: string, eventHandler: () => void) => void;
  offEvent?: (eventType: string, eventHandler: () => void) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
  idempotent?: boolean;
  retries?: number;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function buildUrl(baseUrl: string, path: string): string {
  const effectiveBase = (baseUrl || "").trim() || DEFAULT_API_BASE_URL;
  const cleanBase = effectiveBase.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    timeoutMs = API_REQUEST_TIMEOUT_MS,
    idempotent = false,
    retries,
    headers: rawHeaders,
    signal: externalSignal,
    ...rest
  } = options;

  const method = (rest.method ?? "GET").toUpperCase();
  const canRetry = retries ?? (method === "GET" || idempotent ? 1 : 0);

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

  const url = buildUrl(API_URL, path);

  for (let attempt = 0; attempt <= canRetry; attempt++) {
    if (externalSignal?.aborted) {
      throw new Error("Запрос отменён");
    }

    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const res = await fetch(url, {
        ...rest,
        method,
        headers,
        signal: controller.signal,
      });

      if (!res.ok) {
        const isTransientGateway =
          res.status === 502 || res.status === 503 || res.status === 504;
        if (isTransientGateway && attempt < canRetry) {
          await sleep(API_RETRY_DELAY_MS * (attempt + 1));
          continue;
        }

        let detail = `HTTP ${res.status}`;
        try {
          const errBody = await res.json();
          if (errBody && typeof errBody === "object" && "detail" in errBody) {
            const rawDetail = (errBody as { detail?: unknown }).detail;
            detail =
              typeof rawDetail === "string" ? rawDetail : JSON.stringify(rawDetail);
          }
        } catch {
          // ответ без валидного JSON
        }
        throw new Error(detail);
      }

      if (res.status === 204) {
        return undefined as T;
      }

      const text = await res.text();
      if (!text) {
        return undefined as T;
      }
      return JSON.parse(text) as T;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new Error("Запрос отменён");
      }

      if (timedOut) {
        if (attempt < canRetry) {
          await sleep(API_RETRY_DELAY_MS * (attempt + 1));
          continue;
        }
        throw new Error(
          "Превышено время ожидания ответа от сервера (возможно, Render просыпается)"
        );
      }

      const isNetworkError = err instanceof TypeError;
      if (isNetworkError && attempt < canRetry) {
        await sleep(API_RETRY_DELAY_MS * (attempt + 1));
        continue;
      }

      throw err instanceof Error ? err : new Error("Неизвестная ошибка запроса");
    } finally {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw new Error("Неизвестная ошибка запроса");
}

export function updateReminderRequest<TResponse, TPayload>(
  reminderId: string,
  payload: TPayload
): Promise<TResponse> {
  return apiRequest<TResponse>(`/api/reminders/${encodeURIComponent(reminderId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    idempotent: true,
  });
}

export function cancelReminderRequest<TResponse>(
  reminderId: string
): Promise<TResponse> {
  return apiRequest<TResponse>(
    `/api/reminders/${encodeURIComponent(reminderId)}/cancel`,
    {
      method: "POST",
      idempotent: true,
    }
  );
}

export function deleteReminderRequest(reminderId: string): Promise<void> {
  return apiRequest<void>(`/api/reminders/${encodeURIComponent(reminderId)}`, {
    method: "DELETE",
    idempotent: true,
  });
}
