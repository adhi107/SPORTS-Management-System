import { Capacitor, CapacitorHttp } from "@capacitor/core";

const origin = (import.meta.env.VITE_SPORTIVA_API_URL ?? "").replace(/\/$/, "");
let refresh: Promise<boolean> | undefined;

type Message = { error?: { message?: string } };

async function request(path: string, method: string, data?: unknown) {
  const headers = data ? { "Content-Type": "application/json" } : undefined;
  const relative = `/api/v1${path}`;
  if (Capacitor.isNativePlatform()) {
    if (!origin) throw new Error("Configure the Sportiva API URL before building the Android app.");
    const response = await CapacitorHttp.request({ url: origin + relative, method, headers, data, connectTimeout: 12000, readTimeout: 15000 });
    return { status: response.status, body: response.data as Message };
  }
  const response = await fetch(relative, { method, headers, body: data ? JSON.stringify(data) : undefined, credentials: "same-origin" });
  return { status: response.status, body: await response.json() as Message };
}

export async function api<T>(path: string, data?: unknown, retried = false): Promise<T> {
  const response = await request(path, data === undefined ? "GET" : "POST", data);
  if (response.status === 401 && !retried && !path.startsWith("/auth/login")) {
    refresh ??= request("/auth/refresh", "POST").then(result => result.status === 200).finally(() => { refresh = undefined; });
    if (await refresh) return api<T>(path, data, true);
  }
  if (response.status >= 400) throw new Error(response.body?.error?.message ?? "Try again in a moment.");
  return response.body as T;
}
