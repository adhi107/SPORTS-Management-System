export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let rotation: Promise<boolean> | undefined;

export async function api<T>(path: string, init?: RequestInit, allowRefresh = true): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/v1${path}`, { ...init, headers, cache: "no-store" });
  const data = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (allowRefresh && response.status === 401 && ["AUTH_REQUIRED", "VERIFICATION_REQUIRED"].includes(data?.error?.code)) {
      rotation ??= fetch("/api/v1/auth/refresh", { method: "POST" })
        .then(result => result.ok).finally(() => { rotation = undefined; });
      if (await rotation) return api<T>(path, init, false);
    }
    throw new ApiError(response.status, data?.error?.code ?? "REQUEST_FAILED",
      data?.error?.message ?? "The service is unavailable. Please try again.");
  }
  if (data === undefined) throw new ApiError(502, "INVALID_RESPONSE", "The service returned an invalid response.");
  return data as T;
}

export const send = <T>(path: string, body: unknown, method = "POST") =>
  api<T>(path, { method, body: JSON.stringify(body) });

export const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: paise % 100 ? 2 : 0,
}).format(paise / 100);

export const timeAt = (value: string, timeZone: string) => new Intl.DateTimeFormat("en-IN", {
  hour: "numeric", minute: "2-digit", hour12: true, timeZone,
}).format(new Date(value));

export const dateAt = (value: string, timeZone: string) => new Intl.DateTimeFormat("en-IN", {
  weekday: "short", month: "short", day: "numeric", timeZone,
}).format(new Date(value));

export type Sport = { _id: string; slug: string; name: string; image: string };
export type Resource = {
  _id: string; name: string; sports: string[]; mode: "approval" | "hold" | "instant";
  capacity: number; min_minutes: number; max_minutes: number; hourly_rate: number;
};
export type Venue = {
  _id: string; tenant_id: string; slug: string; name: string; city: string; area: string; address: string;
  sports: string[]; image: string; price_from: number; indoors: boolean; amenities: string[];
  timezone: string; description: string; resources?: Resource[]; development?: boolean;
  published?: boolean;
};
export type Branding = { name: string; tagline: string; primary: string };
export type Selection = { resource_id: string; sport: string; start: string; minutes: number; players: number };
export type Slot = { start: string; end: string; price: number };
export type Pricing = { total: number; subtotal: number; hourly_rate: number; minutes: number; rule?: string; extension_total?: number };
export type Quote = { pricing: Pricing; token: string };
export type Booking = {
  _id: string; tenant_id: string; reference: string; name: string; venue_name: string;
  venue_id: string; resource_name: string; resource_id: string; sport: string; players: number;
  start: string; end: string; timezone: string; status: string; payment_status: string;
  mode: Resource["mode"]; pricing: Pricing; expires_at?: string; invoice_number?: string;
};
export type Page<T> = { items: T[]; has_more?: boolean; total?: number };
export type Organization = { _id: string; name: string; slug: string; modules: string[]; active: boolean; booking_modes: string[];
  plan_id?: string | null; persona_id?: string | null; max_resources?: number | null };
export type Session = { name: string; email: string; tenants: Organization[]; platform_access: boolean };
export type Challenge = { challenge_id: string; development_code?: string };
