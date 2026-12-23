"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Download, MapPin, Ticket, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, dateAt, money, send, timeAt, type Booking, type Page, type Quote } from "@/lib/api";
import { Button } from "./button";
import { BookingPager, BookingToolbar, useBookingFilters } from "./booking-filters";
import { ChoiceField } from "./choice-field";
import { useThemePreference } from "./providers";
import { useSession } from "./chrome";
import { WorkspaceHero } from "./workspace-nav";

export function AccessPrompt({ title, message }: { title: string; message: string }) {
  return <div className="empty-state"><UserRound size={26} /><h2>{title}</h2><p>{message}</p>
    <Button asChild><Link href="/login">Sign in <ArrowRight size={17} /></Link></Button></div>;
}

export function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function BookingCard({ booking, owner = false, href, children }: { booking: Booking; owner?: boolean; href?: string; children?: ReactNode }) {
  return <article className="panel booking-row" data-booking-state={booking.status}>
    <div className="booking-record">
      <div className="booking-record-venue">
        <span className="booking-record-icon"><Ticket size={21} aria-hidden /></span>
        <div><h2>{href ? <Link className="card-link" href={href} aria-label={`View booking ${booking.reference} at ${booking.venue_name}`}>{booking.venue_name}</Link> : booking.venue_name}</h2>
          <p>{booking.resource_name} <span>· {booking.reference}</span></p></div>
      </div>
      <div className="booking-record-schedule">
        <time dateTime={booking.start}><CalendarDays size={15} aria-hidden />{dateAt(booking.start, booking.timezone)}</time>
        <span><Clock3 size={15} aria-hidden />{timeAt(booking.start, booking.timezone)}–{timeAt(booking.end, booking.timezone)}</span>
      </div>
      <div className="booking-record-price">
        <strong>{money(booking.pricing.total)}</strong>
        {owner && <span><UserRound size={15} aria-hidden />{booking.name}</span>}
      </div>
      <span className="status-tag" data-state={booking.status}>{booking.status.toLowerCase().replaceAll("_", " ")}</span>
    </div>{children}
  </article>;
}

function localFieldValue(date: string, timeZone: string) {
  const now = new Date(date);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return `${day}T${time}`;
}

export function timezoneIso(value: string, timeZone: string) {
  const proposed = new Date(`${value}:00Z`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = new Date(`${localFieldValue(proposed.toISOString(), timeZone)}:00Z`);
    const offset = Date.parse(`${value}:00Z`) - current.valueOf();
    if (!offset) return proposed.toISOString();
    proposed.setTime(proposed.valueOf() + offset);
  }
  throw new Error("Choose a valid time in the venue’s timezone.");
}

export function ChangeTime({ booking, portal, onDone }: { booking: Booking; portal: "customer" | "owner"; onDone: () => void }) {
  const [date, setDate] = useState(localFieldValue(booking.start, booking.timezone));
  const [minutes, setMinutes] = useState(booking.pricing.minutes);
  const [quote, setQuote] = useState<Quote | null>(null);
  const path = `/${portal}/${booking.tenant_id}/bookings/${booking._id}`;
  const action = useMutation({ mutationFn: (): Promise<Booking | Quote> => {
    const start = timezoneIso(date, booking.timezone);
    return quote ? send<Booking>(`${path}/move`, { start, minutes, quote: quote.token }) :
      send<Quote>(`${path}/move-quote`, { start, minutes, sport: booking.sport, players: booking.players, resource_id: booking.resource_id });
  }, onSuccess: result => {
    if ("token" in result) setQuote(result);
    else onDone();
  } });
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); action.mutate(); }
  const change = () => { setQuote(null); action.reset(); };
  return <form className="stack-form booking-move-form" onSubmit={submit}>
    <p>Choose a start time and duration in {booking.timezone.replaceAll("_", " ")}. Keep the original start time to extend the booking.</p>
    <div className="form-grid">
      <label>Start time<input required type="datetime-local" step="900" value={date} onChange={event => { setDate(event.target.value); change(); }} /></label>
      <label>Duration in minutes<input required type="number" min={15} max={480} step={15} value={minutes}
        onChange={event => { setMinutes(+event.target.value); change(); }} /></label>
    </div>
    {quote && <p className="notice">Updated total <strong>{money(quote.pricing.total)}</strong></p>}
    {action.error && <p role="alert" className="form-error">{action.error.message}</p>}
    <div className="action-row"><Button size="small" disabled={action.isPending}>{quote ? "Confirm new time" : "Check availability and price"}</Button>
      {quote && <Button size="small" type="button" variant="outline" onClick={change}>Refresh quote</Button>}</div>
  </form>;
}

function CustomerBooking({ booking, detail = false }: { booking: Booking; detail?: boolean }) {
  const query = useQueryClient();
  const now = useClock();
  const [showChange, setShowChange] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const refresh = () => {
    void query.invalidateQueries({ queryKey: ["customer-bookings"] });
    void query.invalidateQueries({ queryKey: ["customer-booking", booking.tenant_id, booking._id] });
  };
  const cancel = useMutation({ mutationFn: () => send(`/customer/${booking.tenant_id}/bookings/${booking._id}/cancel`, {}),
    onSuccess: () => { refresh(); setConfirm(false); } });
  const canCancel = Date.parse(booking.start) > now && booking.payment_status === "UNPAID" &&
    ["PENDING_APPROVAL", "HELD", "CONFIRMED"].includes(booking.status);
  return <BookingCard booking={booking} href={detail ? undefined : `/customer/bookings/${booking.tenant_id}/${booking._id}`}>
    <div className="action-row">
      <Button asChild size="small" variant="outline"><Link href={`/venues/${booking.venue_id}`}><MapPin size={15} />View venue</Link></Button>
      {canCancel && booking.status === "CONFIRMED" && booking.mode === "instant" && <Button size="small" variant="outline"
        onClick={() => setShowChange(!showChange)}>{showChange ? "Close time editor" : "Change or extend"}</Button>}
      {canCancel && <Button size="small" variant="outline" onClick={() => setConfirm(!confirm)}>{confirm ? "Keep booking" : "Cancel booking"}</Button>}
      {booking.invoice_number && <Button asChild size="small" variant="outline">
        <a href={`/api/v1/customer/${booking.tenant_id}/bookings/${booking._id}/invoice`}><Download size={15} />Download invoice</a>
      </Button>}
    </div>
    {confirm && <div className="action-row"><span>Cancel {booking.reference}?</span>
      <Button size="small" onClick={() => cancel.mutate()} disabled={cancel.isPending}>Confirm cancellation</Button></div>}
    {showChange && <ChangeTime booking={booking} portal="customer" onDone={() => { setShowChange(false); refresh(); }} />}
    {cancel.error && <p role="alert" className="form-error">{cancel.error.message}</p>}
  </BookingCard>;
}

export function CustomerBookings() {
  return <Suspense fallback={<div className="shell work-page" role="status">Loading your bookings…</div>}><CustomerBookingList /></Suspense>;
}

function CustomerBookingList() {
  const filters = useBookingFilters();
  const bookings = useQuery({ queryKey: ["customer-bookings", filters.params.toString()], enabled: filters.valid,
    queryFn: () => api<Page<Booking>>(`/customer/bookings?${filters.params}`), refetchInterval: 20_000 });
  return <div className="shell work-page customer-workspace">
    <WorkspaceHero title="My bookings" context="Customer account" icon={CalendarDays}>
      <Button variant="lime" asChild><Link href="/explore">Book a slot <ArrowRight size={16} /></Link></Button>
    </WorkspaceHero>
    {(bookings.data || !filters.valid || filters.filtered) && <BookingToolbar filters={filters} />}
    {bookings.isLoading && <p role="status">Loading your bookings…</p>}
    {bookings.error instanceof ApiError && bookings.error.status === 401 ?
      <AccessPrompt title="See your bookings" message="Sign in with the verified email you used to book." /> :
      bookings.isError && <p className="form-error" role="alert">{bookings.error.message}</p>}
    {bookings.data?.items.length === 0 && <div className="empty-state"><CalendarDays size={27} /><h3>{filters.filtered ? "No matching bookings" : "No bookings yet"}</h3>
      {filters.filtered ? <Button variant="outline" onClick={filters.reset}>Clear filters</Button> :
        <><p>Find a venue and reserve your first slot.</p><Button variant="outline" asChild><Link href="/explore">Explore venues</Link></Button></>}</div>}
    <div className="booking-list">{bookings.data?.items.map(booking => <CustomerBooking key={booking._id} booking={booking} />)}</div>
    <BookingPager page={filters.page} hasMore={bookings.data?.has_more} onPage={filters.setPage} />
  </div>;
}

export function BookingSummary({ booking }: { booking: Booking }) {
  return <section className="panel"><h2>Reservation details</h2><dl className="summary-lines">
    <div><dt>Reference</dt><dd>{booking.reference}</dd></div>
    <div><dt>Sport</dt><dd className="human-label">{booking.sport.replaceAll("-", " ")}</dd></div>
    <div><dt>Duration</dt><dd>{booking.pricing.minutes} min</dd></div>
    <div><dt>Players</dt><dd>{booking.players}</dd></div>
    <div><dt>Payment status</dt><dd className="human-label">{booking.payment_status.toLowerCase().replaceAll("_", " ")}</dd></div>
    {booking.invoice_number && <div><dt>Invoice</dt><dd>{booking.invoice_number}</dd></div>}
  </dl></section>;
}

export function CustomerBookingDetail({ tenant, id }: { tenant: string; id: string }) {
  const booking = useQuery({ queryKey: ["customer-booking", tenant, id],
    queryFn: () => api<Booking>(`/customer/${tenant}/bookings/${id}`), refetchInterval: 20_000 });
  return <div className="shell work-page customer-workspace">
    <WorkspaceHero title="Booking details" context={booking.data?.reference ?? "Customer account"} icon={Ticket}>
      <Button variant="quiet" asChild><Link href="/customer/bookings"><ArrowLeft size={16} /> My bookings</Link></Button>
    </WorkspaceHero>
    {booking.isPending && <p role="status">Loading booking…</p>}
    {booking.error instanceof ApiError && booking.error.status === 401 ?
      <AccessPrompt title="See your booking" message="Sign in with the verified email you used to book." /> :
      booking.isError && <p role="alert" className="form-error">{booking.error.message}</p>}
    {booking.data && <><CustomerBooking booking={booking.data} detail /><BookingSummary booking={booking.data} /></>}
  </div>;
}

export function Profile() {
  const session = useSession();
  const theme = useThemePreference();
  const query = useQueryClient();
  const router = useRouter();
  const logout = useMutation({ mutationFn: (all: boolean) => send(`/auth/logout?all_devices=${all}`, {}),
    onSuccess: () => { query.clear(); router.push("/"); } });
  return <div className="shell work-page customer-workspace"><WorkspaceHero title="Account" context={session.data?.name ?? "Sportiva"} icon={UserRound} />
    {session.isPending ? <p role="status">Loading account…</p> : session.isError ?
      <AccessPrompt title="Manage your account" message="Sign in to view your profile and manage your sessions." /> :
      <div className="panel profile-panel"><dl className="summary-lines"><div><dt>Name</dt><dd>{session.data.name}</dd></div>
        <div><dt>Email</dt><dd>{session.data.email}</dd></div></dl>
        <div className="action-row">
          {session.data.tenants.length > 0 && <Button asChild variant="outline"><Link href="/owner/dashboard">Owner portal</Link></Button>}
          {session.data.platform_access && <Button asChild variant="outline"><Link href="/admin/dashboard">Admin portal</Link></Button>}
          <Button onClick={() => logout.mutate(false)} disabled={logout.isPending}>Sign out</Button>
          <Button variant="outline" onClick={() => logout.mutate(true)} disabled={logout.isPending}>Sign out on all devices</Button>
        </div>{logout.error && <p className="form-error" role="alert">{logout.error.message}</p>}
      </div>}
    <div className="panel profile-panel appearance"><h2>Appearance</h2>
      <ChoiceField label="Color theme" value={theme}
        onChange={value => {
          localStorage.setItem("sportiva-theme", value);
          window.dispatchEvent(new Event("sportiva-theme"));
        }}
        options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Match device" }]} />
    </div>
  </div>;
}
