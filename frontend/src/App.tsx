import { useEffect, useState } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
        initData?: string;
      };
    };
  }
}

const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "https://pillscheduler.onrender.com";

async function apiFetch<T>(path: string, init?: RequestInit, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(init?.headers);
  const initData = window.Telegram?.WebApp?.initData;
  if (initData) {
    headers.set("X-Telegram-Init-Data", initData);
  }

  try {
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error("таймаут (возможно, Render просыпается)");
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

interface HealthResponse {
  status?: string;
}

export default function App() {
  const [status, setStatus] = useState("Проверка API...");

  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();

    let active = true;
    apiFetch<HealthResponse>("/health")
      .then((d) => {
        if (active) setStatus(`API: ${d?.status ?? "ok"}`);
      })
      .catch((e: Error) => {
        if (active) setStatus(`Ошибка API: ${e.message}`);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 20 }}>
      <h1>PillScheduler</h1>
      <p>{status}</p>
    </main>
  );
}
