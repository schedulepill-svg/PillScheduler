import { useEffect, useState } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
      };
    };
  }
}

const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "https://pillscheduler.onrender.com";

export default function App() {
  const [status, setStatus] = useState("Проверка API...");

  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();

    fetch(`${API_URL}/health`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => setStatus(`API: ${d?.status ?? "ok"}`))
      .catch((e: Error) => setStatus(`Ошибка API: ${e.message}`));
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 20 }}>
      <h1>PillScheduler</h1>
      <p>{status}</p>
    </main>
  );
}
