"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Download, IndianRupee, LayoutDashboard, MapPin, Search, Tag, Ticket } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { api, money, send, type Booking, type Organization, type Page, type Resource, type Sport, type Venue } from "@/lib/api";
import { Button } from "./button";
import { AnalyticsDashboard } from "./analytics";
import { BookingPager, BookingToolbar, useBookingFilters } from "./booking-filters";
import { ChoiceField } from "./choice-field";
import { WorkspaceHero, WorkspaceNav } from "./workspace-nav";
import { useSession } from "./chrome";
import { AccessPrompt, BookingCard, BookingSummary, ChangeTime, timezoneIso, useClock } from "./customer";

const nav = [
  ["dashboard", "Overview", LayoutDashboard, "bookings"], ["bookings", "Bookings", Ticket, "bookings"],
  ["approvals", "Approvals", ClipboardCheck, "bookings"], ["calendar", "Calendar", CalendarDays, "bookings"],
  ["analytics", "Analytics", ChartNoAxesCombined, "bookings"],
  ["walk-ins", "Walk-ins and blocks", CalendarDays, "bookings"],
  ["venues", "Venues", MapPin, "resources"], ["pricing", "Pricing", Tag, "resources"],
] as const;
type Section = (typeof nav)[number][0];
type Overview = { booking_count: number; upcoming: number; pending: number; collected?: number; refunded?: number };
type Rule = { name: string; days: number[]; opens: number; closes: number; hourly_rate: number };
type ManagedResource = Resource & { venue_id: string; venue_name: string; timezone: string; price_rules?: Rule[] };

type WorkspaceProps = { section: Section; record?: { tenant: string; booking?: string; venue?: string; resource?: string } };

export function OwnerWorkspace(props: WorkspaceProps) {
  return <Suspense fallback={<div className="shell work-page" role="status">Loading workspace…</div>}><OwnerContent {...props} /></Suspense>;
}

function OwnerContent({ section, record }: WorkspaceProps) {
  const session = useSession();
  const search = useSearchParams();
  const router = useRouter();
  if (session.isPending) return <div className="shell work-page" role="status">Loading workspace…</div>;
  if (!session.data) return <div className="shell work-page"><h1 className="page-title">Owner portal</h1>
    <AccessPrompt title="Sign in to your organization" message="Access venue operations and manage bookings." /></div>;
  const tenant = session.data.tenants.find(item => item._id === (record?.tenant ?? search.get("tenant")))
    ?? (record ? undefined : session.data.tenants[0]);
  if (!tenant) return <div className="shell work-page empty-state"><h1>No owner workspace</h1>
    <p>Your account has no active organization membership.</p><Button asChild><Link href="/customer/profile">Account</Link></Button></div>;
  const current = nav.find(([path]) => path === section)!;
  return <div className="shell work-page dashboard">
    <WorkspaceNav label="Owner workspace" current={ownerPath(section, tenant)}
      items={nav.filter(([, , , module]) => tenant.modules.includes(module))
        .map(([page, label, icon]) => ({ href: ownerPath(page, tenant), label, icon }))} />
    <section className="dash-main">
      <WorkspaceHero title={record?.booking ? "Booking details" : record?.venue ? "Venue details" : record?.resource ? "Resource pricing" : current[1]} context={tenant.name} icon={current[2]}>
        {record && <Button asChild variant="quiet"><Link href={ownerPath(section, tenant)}><ArrowLeft size={16} />{current[1]}</Link></Button>}
        {!record && session.data.tenants.length > 1 && <ChoiceField label="Organization" hideLabel value={tenant._id}
          onChange={value => router.push(`/owner/${section}?tenant=${encodeURIComponent(value)}`)}
          options={session.data.tenants.map(item => ({ value: item._id, label: item.name }))} />}
      </WorkspaceHero>
      {!tenant.modules.includes(current[3]) ? <div className="empty-state"><h2>This module is unavailable</h2>
        <p>Ask a platform administrator about your organization’s enabled modules.</p></div> :
        section === "analytics" ? <AnalyticsDashboard key={tenant._id} tenant={tenant._id} /> :
        record?.booking ? <OwnerBookingDetail tenant={tenant} id={record.booking} /> :
        record?.venue ? <OwnedVenueDetail tenant={tenant} id={record.venue} /> :
        section === "pricing" ? <Prices key={tenant._id} tenant={tenant} resourceId={record?.resource} /> :
        section === "venues" ? <Venues key={tenant._id} tenant={tenant} /> :
        section === "walk-ins" ? <StaffReservations key={tenant._id} tenant={tenant} /> :
        <BookingWork key={tenant._id} tenant={tenant} section={section} />}
    </section>
  </div>;
}

function ownerPath(section: Section, tenant: Organization, extra: Record<string, string> = {}) {
  return `/owner/${section}?${new URLSearchParams({ tenant: tenant._id, ...extra })}`;
}

function BookingWork({ tenant, section }: { tenant: Organization; section: "bookings" | "calendar" | "approvals" | "dashboard" }) {
  const filters = useBookingFilters();
  const [day, setDay] = useState("");
  const overview = useQuery({ queryKey: ["overview", tenant._id], enabled: section === "dashboard",
    queryFn: () => api<Overview>(`/owner/${tenant._id}/overview`) });
  const params = new URLSearchParams(filters.params);
  if (section === "approvals") params.set("status", "PENDING");
  if (section === "calendar" && day) params.set("date", day);
  const rows = useQuery({ queryKey: ["owner-bookings", tenant._id, section, params.toString()], enabled: filters.valid,
    queryFn: () => api<Page<Booking>>(`/owner/${tenant._id}/bookings?${params}`), refetchInterval: 15_000 });
  const stats = overview.data ? [
    ["Total bookings", overview.data.booking_count, Ticket, ownerPath("bookings", tenant, { reservations_only: "true" })],
    ["Upcoming", overview.data.upcoming, CalendarDays, ownerPath("bookings", tenant, { status: "CONFIRMED", upcoming: "true", sort: "soonest", reservations_only: "true" })],
    ["Awaiting approval", overview.data.pending, ClipboardCheck, ownerPath("approvals", tenant)],
    ...(overview.data.collected === undefined ? [] : [["All-time collections", money(overview.data.collected), IndianRupee, ownerPath("analytics", tenant, { metric: "collected" })] as const]),
    ...(overview.data.refunded === undefined ? [] : [["All-time refunds", money(overview.data.refunded), IndianRupee, ownerPath("analytics", tenant, { metric: "refunded" })] as const]),
  ] as const : [];
  const bookings = rows.data?.items.slice(0, section === "dashboard" ? 5 : 50) ?? [];
  return <>
    {section === "dashboard" && <div className="stats-row">{stats.map(([label, value, Icon, href]) =>
      <Link href={href} key={label} className="panel clickable-panel"><span className="stat-icon"><Icon size={19} /></span>
        <strong className="stat">{value}</strong><span className="stat-label">{label}</span><ArrowUpRight className="panel-arrow" size={17} /></Link>)}</div>}
    {section !== "dashboard" && <BookingToolbar filters={filters} tenant={tenant.modules.includes("resources") ? tenant._id : undefined}
      pending={section === "approvals"} dateRange={section !== "calendar"} />}
    {(section === "calendar" || bookings.length > 0) && <div className="booking-table-tools">
      <div className="booking-results" aria-live="polite">
        {section === "dashboard" && <h2>Recent bookings</h2>}
        {rows.data && <p>{bookings.length} {bookings.length === 1 ? "booking" : "bookings"}{rows.data.has_more ? " on this page" : ""}</p>}
      </div>
      {section === "calendar" && <label className="field-label">Booking date<input type="date" value={day}
        onChange={event => { setDay(event.target.value); filters.setPage(1); }} /></label>}
    </div>}
    {rows.isLoading && <p role="status">Loading bookings…</p>}
    {rows.isError && <p role="alert" className="form-error">{rows.error.message}</p>}
    {overview.isError && <p role="alert" className="form-error">{overview.error.message}</p>}
    {rows.data?.items.length === 0 && <div className="empty-state"><CalendarDays size={27} /><h3>{section === "approvals" ? "No pending requests" : "No bookings found"}</h3>
      <p>{filters.filtered ? "Try clearing a filter or choosing a wider date range." : section === "approvals" ? "New requests will appear here." : "Reservations for this organization will appear here."}</p></div>}
    <div className="booking-list">{bookings.map(booking =>
      <OwnerBooking booking={booking} key={booking._id} tenant={tenant} />)}</div>
    {section !== "dashboard" && <BookingPager page={filters.page} hasMore={rows.data?.has_more} onPage={filters.setPage} />}
  </>;
}

function OwnerBookingDetail({ tenant, id }: { tenant: Organization; id: string }) {
  const booking = useQuery({ queryKey: ["owner-booking", tenant._id, id],
    queryFn: () => api<Booking>(`/owner/${tenant._id}/bookings/${id}`), refetchInterval: 15_000 });
  if (booking.isPending) return <p role="status">Loading booking…</p>;
  if (booking.isError) return <p className="form-error" role="alert">{booking.error.message}</p>;
  return <><OwnerBooking booking={booking.data} tenant={tenant} detail /><BookingSummary booking={booking.data} /></>;
}

function OwnerBooking({ booking, tenant, detail = false }: { booking: Booking; tenant: Organization; detail?: boolean }) {
  const query = useQueryClient();
  const now = useClock();
  const [moving, setMoving] = useState(false);
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [confirm, setConfirm] = useState("");
  const path = `/owner/${tenant._id}/bookings/${booking._id}`;
  const refresh = () => {
    void query.invalidateQueries({ queryKey: ["owner-bookings", tenant._id] });
    void query.invalidateQueries({ queryKey: ["overview", tenant._id] });
    void query.invalidateQueries({ queryKey: ["owner-booking", tenant._id, booking._id] });
    void query.invalidateQueries({ queryKey: ["analytics"] });
  };
  const command = useMutation({ mutationFn: (action: string) => {
    if (action === "refund") return send(`${path}/refund`, { reason, reference });
    return ["collect", "invoice"].includes(action) ? send(`${path}/${action}`, {}) : send(`${path}/actions`, { action, reason });
  }, onSuccess: () => { setConfirm(""); setReason(""); setReference(""); refresh(); } });
  const pending = ["PENDING_APPROVAL", "HELD"].includes(booking.status);
  const before = Date.parse(booking.start) > now;
  const canCollect = ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"].includes(booking.status);
  return <BookingCard booking={booking} owner href={detail ? undefined : `/owner/bookings/${tenant._id}/${booking._id}`}>
    <div className="action-row">
      {pending && <><Button size="small" disabled={command.isPending} onClick={() => command.mutate("accept")}>Accept</Button>
        <Button size="small" variant="outline" onClick={() => setConfirm("reject")}>Reject</Button></>}
      {booking.status === "BLOCKED" && tenant.modules.includes("resources") &&
        <Button size="small" variant="outline" onClick={() => setConfirm("unblock")}>Remove block</Button>}
      {booking.status === "CONFIRMED" && before && booking.payment_status === "UNPAID" && <>
        <Button size="small" variant="outline" onClick={() => setMoving(!moving)}>{moving ? "Close time editor" : "Change or extend"}</Button>
        <Button size="small" variant="outline" onClick={() => setConfirm("cancel")}>Cancel</Button></>}
      {booking.status === "CONFIRMED" && Date.parse(booking.start) - now < 30 * 60 * 1000 &&
        <Button size="small" variant="outline" onClick={() => command.mutate("check_in")} disabled={command.isPending}>Check in</Button>}
      {booking.status === "CONFIRMED" && !before && <Button size="small" variant="outline" onClick={() => command.mutate("no_show")}
        disabled={command.isPending}>Mark no-show</Button>}
      {booking.status === "CHECKED_IN" && <Button size="small" variant="outline" onClick={() => command.mutate("start")}
        disabled={command.isPending}>Start session</Button>}
      {booking.status === "IN_PROGRESS" && <Button size="small" variant="outline" onClick={() => command.mutate("complete")}
        disabled={command.isPending}>Complete</Button>}
      {tenant.modules.includes("payments") && canCollect && booking.payment_status === "UNPAID" &&
        <Button size="small" variant="outline" onClick={() => setConfirm("collect")}>Record payment</Button>}
      {tenant.modules.includes("payments") && booking.payment_status === "PAID" &&
        ["CONFIRMED", "COMPLETED", "NO_SHOW"].includes(booking.status) &&
        <Button size="small" variant="outline" onClick={() => setConfirm("refund")}>Record refund</Button>}
      {tenant.modules.includes("invoices") && booking.payment_status === "PAID" && !booking.invoice_number &&
        <Button size="small" variant="outline" disabled={command.isPending} onClick={() => command.mutate("invoice")}>Issue invoice</Button>}
      {tenant.modules.includes("invoices") && booking.invoice_number && <Button asChild size="small" variant="outline">
        <a href={`/api/v1${path}/invoice`}><Download size={15} />Invoice</a></Button>}
    </div>
    {confirm && <form className="stack-form booking-move-form" onSubmit={event => { event.preventDefault(); command.mutate(confirm); }}>
      {confirm === "collect" ? <p>Record {money(booking.pricing.total)} collected at the venue?</p> :
        confirm === "refund" ? <>
          <p>Record {money(booking.pricing.total)} already refunded at the venue. A future reservation will also be cancelled.</p>
          <label>Refund reference<input value={reference} required minLength={3} maxLength={100} onChange={event => setReference(event.target.value)} /></label>
          <label>Refund reason<input value={reason} required minLength={3} maxLength={300} onChange={event => setReason(event.target.value)} /></label>
        </> : <label>Reason for {confirm === "reject" ? "rejection" : confirm === "unblock" ? "removing the block" : "cancellation"}<input value={reason}
          onChange={event => setReason(event.target.value)} maxLength={300} /></label>}
      <div className="action-row"><Button size="small" disabled={command.isPending}>Confirm</Button>
        <Button type="button" size="small" variant="outline" onClick={() => setConfirm("")}>Go back</Button></div>
    </form>}
    {moving && <ChangeTime booking={booking} portal="owner" onDone={() => { setMoving(false); refresh(); }} />}
    {command.error && <p role="alert" className="form-error">{command.error.message}</p>}
  </BookingCard>;
}

function StaffReservations({ tenant }: { tenant: Organization }) {
  const client = useQueryClient();
  const resources = useQuery({ queryKey: ["owner-resources", tenant._id],
    queryFn: () => api<Page<ManagedResource>>(`/owner/${tenant._id}/resources`) });
  const [selection, setSelection] = useState("");
  const [purpose, setPurpose] = useState("walk-in");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const chosen = resources.data?.items.find(item => item._id === selection) ?? resources.data?.items[0];
  const command = useMutation({ mutationFn: (fields: FormData) => {
    if (!chosen) throw new Error("Choose a bookable resource.");
    return send<Booking>(`/owner/${tenant._id}/venues/${chosen.venue_id}/reservations`, {
      resource_id: chosen._id, sport: chosen.sports[0], start: timezoneIso(String(fields.get("start")), chosen.timezone),
      minutes: Number(fields.get("minutes")), players: Number(fields.get("players") ?? 1),
      name: fields.get("name"), request_key: key, purpose,
    });
  }, onSuccess: () => {
    setKey(crypto.randomUUID());
    void client.invalidateQueries({ queryKey: ["owner-bookings", tenant._id] });
    void client.invalidateQueries({ queryKey: ["overview", tenant._id] });
  } });
  if (resources.isError) return <p className="form-error" role="alert">{resources.error.message}</p>;
  if (resources.isPending) return <p role="status">Loading resources…</p>;
  if (!chosen) return <div className="empty-state"><h2>No resources yet</h2><p>Add a venue and resource first.</p></div>;
  return <form className="panel stack-form" onSubmit={event => { event.preventDefault(); command.mutate(new FormData(event.currentTarget)); }}>
    <div className="form-grid">
      <ChoiceField label="Reservation type" value={purpose} onChange={setPurpose}
        options={[{ value: "walk-in", label: "Walk-in booking" }, { value: "maintenance", label: "Maintenance block" }]} />
      <ChoiceField label="Venue and resource" value={chosen._id} onChange={setSelection}
        options={(resources.data?.items ?? []).map(item => ({ value: item._id, label: `${item.venue_name} · ${item.name}` }))} />
      <label>Start time ({chosen.timezone})<input name="start" type="datetime-local" step={900} required /></label>
      <label>Duration in minutes<input key={chosen._id + purpose} name="minutes" type="number"
        min={purpose === "maintenance" ? 15 : chosen.min_minutes} max={purpose === "maintenance" ? 480 : chosen.max_minutes}
        defaultValue={Math.max(chosen.min_minutes, Math.min(60, chosen.max_minutes))} step={15} required /></label>
      <label>{purpose === "maintenance" ? "Block reason" : "Booking contact"}<input name="name" minLength={2} maxLength={80} required /></label>
      {purpose === "walk-in" && <label>Players<input name="players" type="number" min={1} max={Math.min(chosen.capacity, 40)} defaultValue={1} required /></label>}
    </div>
    {command.error && <p className="form-error" role="alert">{command.error.message}</p>}
    {command.data && <p className="notice" role="status">Reservation saved · <Link className="text-button" href={`/owner/bookings/${tenant._id}/${command.data._id}`}>{command.data.reference}</Link></p>}
    <div><Button disabled={command.isPending}>{purpose === "maintenance" ? "Block time" : "Confirm walk-in"}</Button></div>
  </form>;
}

function Prices({ tenant, resourceId }: { tenant: Organization; resourceId?: string }) {
  const search = useSearchParams();
  const [venueId, setVenueId] = useState(search.get("venue") ?? "");
  const [term, setTerm] = useState("");
  const entries = useQuery({ queryKey: ["owner-resources", tenant._id], enabled: !resourceId,
    queryFn: () => api<Page<ManagedResource>>(`/owner/${tenant._id}/resources`) });
  const record = useQuery({ queryKey: ["owner-resource", tenant._id, resourceId], enabled: !!resourceId,
    queryFn: () => api<ManagedResource>(`/owner/${tenant._id}/resources/${resourceId}/pricing`) });
  if (resourceId) {
    if (record.isPending) return <p role="status">Loading pricing…</p>;
    if (record.isError) return <p role="alert" className="form-error">{record.error.message}</p>;
    return <PriceEditor key={resourceId} resource={record.data} tenant={tenant} />;
  }
  const venues = [...new Map(entries.data?.items.map(item => [item.venue_id, item.venue_name])).entries()];
  const visible = entries.data?.items.filter(item => (!venueId || item.venue_id === venueId)
    && `${item.venue_name} ${item.name}`.toLowerCase().includes(term.trim().toLowerCase()));
  return <div className="dash-grid">
    <div className="panel filter-primary">
      <label className="search-input"><Search size={17} aria-hidden /><input type="search" aria-label="Search pricing" placeholder="Search resources" value={term} onChange={event => setTerm(event.target.value)} /></label>
      <ChoiceField label="Venue" hideLabel value={venueId} onChange={setVenueId}
        options={[{ value: "", label: "All venues" }, ...venues.map(([value, label]) => ({ value, label }))]} />
    </div>
    {entries.isPending && <p role="status">Loading pricing…</p>}
    {entries.isError && <p role="alert" className="form-error">{entries.error.message}</p>}
    {visible?.length === 0 && <div className="empty-state"><h2>No matching resources</h2></div>}
    <div className="record-grid">{visible?.map(resource => <Link className="panel clickable-panel" key={resource._id}
      href={`/owner/pricing/${tenant._id}/${resource._id}`}><h2>{resource.name}</h2><p>{resource.venue_name}</p>
      <p>{money(resource.hourly_rate)} / hr</p><ArrowUpRight size={17} className="panel-arrow" /></Link>)}</div>
  </div>;
}

function PriceEditor({ resource, tenant }: { resource: ManagedResource; tenant: Organization }) {
  const [base, setBase] = useState(String(resource.hourly_rate / 100));
  const [rules, setRules] = useState<Rule[]>(resource.price_rules ?? []);
  const client = useQueryClient();
  const action = useMutation({ mutationFn: () => send(`/owner/${tenant._id}/resources/${resource._id}/pricing`,
    { hourly_rate: Math.round(+base * 100), rules }, "PUT"),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["venues"] });
      void client.invalidateQueries({ queryKey: ["owner-resources", tenant._id] });
      void client.invalidateQueries({ queryKey: ["owner-resource", tenant._id, resource._id] });
      void client.invalidateQueries({ queryKey: ["owner-venue", tenant._id, resource.venue_id] });
    } });
  const toClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const toMinute = (clock: string) => { const [hour, minute] = clock.split(":").map(Number); return hour * 60 + minute; };
  function updateRule(index: number, next: Partial<Rule>) {
    setRules(rules.map((rule, position) => position === index ? { ...rule, ...next } : rule));
  }
  return <section className="panel"><h2>{resource.venue_name} · {resource.name}</h2>
    <form className="stack-form" onSubmit={event => { event.preventDefault(); action.mutate(); }}>
      <label>Base hourly rate (INR)<input required min={0} step="0.01" type="number" value={base} onChange={event => setBase(event.target.value)} /></label>
      {!!rules.length && <p>Timed prices apply in the order shown, based on the session’s start time.</p>}
      {rules.map((rule, index) => <fieldset className="booking-move-form" key={index}>
        <legend>Timed rate {index + 1}</legend>
        <div className="form-grid">
          <label>Rate name<input required value={rule.name} onChange={event => updateRule(index, { name: event.target.value })} /></label>
          <label>Hourly rate (INR)<input type="number" required min={0} step="0.01" value={rule.hourly_rate / 100}
            onChange={event => updateRule(index, { hourly_rate: Math.round(+event.target.value * 100) })} /></label>
          <label>Starts at<input required type="time" value={toClock(rule.opens)} onChange={event => updateRule(index, { opens: toMinute(event.target.value) })} /></label>
          <label>Ends at<input required type="time" value={toClock(Math.min(rule.closes, 1439))} onChange={event => updateRule(index, { closes: toMinute(event.target.value) })} /></label>
        </div>
        <div className="check-grid">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, position) => <label className="check-label" key={day}>
          <input type="checkbox" checked={rule.days.includes(position)} onChange={event => updateRule(index, {
            days: event.target.checked ? [...rule.days, position] : rule.days.filter(value => value !== position),
          })} />{day}</label>)}</div>
        <button type="button" className="text-button" onClick={() => setRules(rules.filter((_, position) => position !== index))}>Remove timed rate</button>
      </fieldset>)}
      {action.isSuccess && <p className="notice" role="status">Pricing saved.</p>}
      {action.error && <p className="form-error" role="alert">{action.error.message}</p>}
      <div className="action-row"><Button disabled={action.isPending}>Save pricing</Button>
        <Button type="button" variant="outline" onClick={() => setRules([...rules, { name: "", days: [5, 6], opens: 960, closes: 1200, hourly_rate: Math.round(+base * 100) }])}>Add timed rate</Button></div>
    </form>
  </section>;
}

function Venues({ tenant }: { tenant: Organization }) {
  const query = useQueryClient();
  const venues = useQuery({ queryKey: ["owner-venues", tenant._id], queryFn: () => api<Page<Venue>>(`/owner/${tenant._id}/venues`) });
  const sports = useQuery({ queryKey: ["sports"], queryFn: () => api<Sport[]>("/public/sports") });
  const [adding, setAdding] = useState(false);
  const [term, setTerm] = useState("");
  const [status, setStatus] = useState("");
  const visible = venues.data?.items.filter(venue => (!status || venue.published === (status === "published"))
    && `${venue.name} ${venue.area} ${venue.city}`.toLowerCase().includes(term.trim().toLowerCase()));
  const command = useMutation({ mutationFn: (fields: FormData) => send(`/owner/${tenant._id}/venues`, {
    name: fields.get("name"), city: fields.get("city"), area: fields.get("area"), address: fields.get("address"),
    sport: fields.get("sport"), resource_name: fields.get("resource"), hourly_rate: Math.round(Number(fields.get("rate")) * 100),
    mode: fields.get("mode"), opens: fields.get("opens"), closes: fields.get("closes"), indoors: fields.has("indoors"),
    description: fields.get("description"), published: fields.has("published"),
  }), onSuccess: () => {
    setAdding(false);
    void query.invalidateQueries({ queryKey: ["owner-venues", tenant._id] });
    void query.invalidateQueries({ queryKey: ["venues"] });
    void query.invalidateQueries({ queryKey: ["locations"] });
  } });
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); command.mutate(new FormData(event.currentTarget)); }
  return <div className="dash-grid"><div className="action-row">
    <Button onClick={() => setAdding(!adding)}>{adding ? "Close venue form" : "Add a venue"}</Button></div>
    {adding && <form className="panel stack-form" onSubmit={submit}>
      <h2>New venue and resource</h2>
      <div className="form-grid">
        <label>Venue name<input name="name" required maxLength={80} /></label>
        <label>City<input name="city" required maxLength={80} /></label>
        <label>Area<input name="area" required maxLength={80} /></label>
        <label>Address<input name="address" required maxLength={180} /></label>
        <ChoiceField label="Sport" name="sport" options={(sports.data ?? []).map(item => ({ value: item.slug, label: item.name }))} />
        <label>Resource name<input name="resource" required maxLength={80} placeholder="Court 1" /></label>
        <label>Hourly rate (INR)<input name="rate" type="number" min={0} step="0.01" required /></label>
        <ChoiceField label="Booking mode" name="mode" options={tenant.booking_modes.map(value => ({
          value, label: value === "approval" ? "Owner approval" : value === "hold" ? "Temporary hold and approval" : "Instant booking",
        }))} />
        <label>Daily opening time<input name="opens" type="time" step={900} defaultValue="06:00" required /></label>
        <label>Daily closing time<input name="closes" type="time" step={900} defaultValue="22:00" required /></label>
      </div>
      <label>Description<textarea name="description" required rows={3} maxLength={600} /></label>
      <div className="check-grid"><label className="check-label"><input name="indoors" type="checkbox" />Indoor venue</label>
        <label className="check-label"><input name="published" type="checkbox" />Publish to marketplace</label></div>
      {command.error && <p className="form-error" role="alert">{command.error.message}</p>}
      <Button disabled={command.isPending}>Create venue</Button>
    </form>}
    {venues.isPending && <p role="status">Loading venues…</p>}
    {venues.isError && <p className="form-error" role="alert">{venues.error.message}</p>}
    {venues.data && <div className="panel filter-primary">
      <label className="search-input"><Search size={17} aria-hidden /><input type="search" aria-label="Search managed venues" placeholder="Search venue or area"
        value={term} onChange={event => setTerm(event.target.value)} /></label>
      <ChoiceField label="Publication status" hideLabel value={status} onChange={setStatus}
        options={[{ value: "", label: "All venues" }, { value: "published", label: "Published" }, { value: "draft", label: "Draft" }]} />
    </div>}
    {visible?.length === 0 && <div className="empty-state"><h2>No matching venues</h2></div>}
    <div className="record-grid">{visible?.map(venue => <Link href={`/owner/venues/${tenant._id}/${venue._id}`} className="panel clickable-panel" key={venue._id}>
      <span className="stat-icon"><MapPin size={18} aria-hidden /></span>
      <h2>{venue.name}</h2><p>{venue.area}, {venue.city}</p><span className="status-tag">{venue.published ? "Published" : "Draft"}</span>
      <ArrowUpRight size={17} className="panel-arrow" />
    </Link>)}</div>
  </div>;
}

function OwnedVenueDetail({ tenant, id }: { tenant: Organization; id: string }) {
  const client = useQueryClient();
  const record = useQuery({ queryKey: ["owner-venue", tenant._id, id], queryFn: () => api<Venue>(`/owner/${tenant._id}/venues/${id}`) });
  const publication = useMutation({ mutationFn: (published: boolean) =>
    send(`/owner/${tenant._id}/venues/${id}/publication`, { published }, "PUT"),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["owner-venue", tenant._id, id] });
      void client.invalidateQueries({ queryKey: ["owner-venues", tenant._id] });
      void client.invalidateQueries({ queryKey: ["venues"] });
      void client.invalidateQueries({ queryKey: ["locations"] });
    } });
  if (record.isPending) return <p role="status">Loading venue…</p>;
  if (record.isError) return <p role="alert" className="form-error">{record.error.message}</p>;
  const venue = record.data;
  return <div className="dash-grid">
    <section className="panel"><div className="booking-row-head"><h2>{venue.name}</h2>
      <span className="status-tag">{venue.published ? "Published" : "Draft"}</span></div>
      <p>{venue.address}</p><p>{venue.description}</p>
      <div className="action-row">
        {tenant.modules.includes("bookings") && <>
          <Button asChild size="small" variant="outline"><Link href={ownerPath("bookings", tenant, { venue: id })}>Venue bookings</Link></Button>
          <Button asChild size="small" variant="outline"><Link href={ownerPath("analytics", tenant, { venue: id })}>Venue analytics</Link></Button>
        </>}
        {venue.published && <Button asChild variant="outline" size="small"><Link href={`/venues/${id}`}>View public page</Link></Button>}
        <Button size="small" disabled={publication.isPending} onClick={() => publication.mutate(!venue.published)}>{venue.published ? "Unpublish" : "Publish"}</Button>
      </div>
      {publication.error && <p role="alert" className="form-error">{publication.error.message}</p>}
    </section>
    {!!venue.resources?.length && <section><h2 className="record-heading">Venue resources</h2><div className="record-grid">
      {venue.resources.map(resource => <Link href={`/owner/pricing/${tenant._id}/${resource._id}`} className="panel clickable-panel" key={resource._id}>
        <h3>{resource.name}</h3><p>{money(resource.hourly_rate)} / hr</p><ArrowUpRight className="panel-arrow" size={17} />
      </Link>)}
    </div></section>}
  </div>;
}
