"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

function readTheme() {
  return localStorage.getItem("sportiva-theme") ?? "light";
}

function subscribeTheme(listener: () => void) {
  window.addEventListener("sportiva-theme", listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener("sportiva-theme", listener);
    window.removeEventListener("storage", listener);
  };
}

export function useThemePreference() {
  return useSyncExternalStore(subscribeTheme, readTheme, () => "light");
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { staleTime: 25_000, retry: false, refetchOnWindowFocus: true },
  } }));
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const update = () => document.documentElement.dataset.connectivity = navigator.onLine ? "online" : "offline";
    update();
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const updateTheme = () => {
      const preference = readTheme();
      const dark = preference === "dark" || (preference === "system" && colorScheme.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a100e" : "#f4f7f5");
    };
    updateTheme();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const unsubscribeTheme = subscribeTheme(updateTheme);
    colorScheme.addEventListener("change", updateTheme);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      unsubscribeTheme();
      colorScheme.removeEventListener("change", updateTheme);
    };
  }, []);
  return <QueryClientProvider client={client}>
    <MotionConfig reducedMotion="user">
      <div className="offline-banner" role="status">You’re offline. Connect to check availability or book a slot.</div>
      {children}
    </MotionConfig>
  </QueryClientProvider>;
}
