"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Building2, ChartNoAxesCombined, Layers3, LayoutDashboard, Palette, Search, Ticket, UsersRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { api, money, send, type Booking, type Branding, type Organization, type Page } from "@/lib/api";
import { AnalyticsDashboard } from "./analytics";
import { BookingPager, BookingToolbar, useBookingFilters } from "./booking-filters";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";
import { WorkspaceHero, WorkspaceNav } from "./workspace-nav";
import { useBrand, useSession } from "./chrome";
import { AccessPrompt, BookingCard, BookingSummary } from "./customer";

const navigation = [["dashboard", "Platform overview", LayoutDashboard], ["tenants", "Organizations", Building2],
  ["bookings", "Bookings", Ticket], ["analytics", "Analytics", ChartNoAxesCombined],
  ["plans", "Subscription plans", Layers3], ["personas", "Owner personas", UsersRound],
  ["branding", "Branding", Palette]] as const;
const modules = ["bookings", "resources", "payments", "invoices"];
const modes = ["approval", "hold", "instant"];
type Section = (typeof navigation)[number][0];
type Preset = { _id: string; name: string; modules: string[]; booking_modes: string[]; monthly_amount?: number; max_resources?: number };

function usePresets(kind: "plans" | "personas") {
  return useQuery({ queryKey: ["admin-presets", kind], queryFn: () => api<Page<Preset>>(`/admin/presets/${kind}`) });
}

type WorkspaceProps = { section: Section; organization?: string; booking?: string; preset?: string };

export function AdminWorkspace(props: WorkspaceProps) {
  const session = useSession();
  if (session.isPending) return <div className="shell work-page" role="status">Loading platform workspace…</div>;
  if (!session.data) return <div className="shell work-page"><h1 className="page-title">Platform administration</h1>
    <AccessPrompt title="Administrator sign-in" message="Sign in with your platform administrator account." /></div>;
  if (!session.data.platform_access) return <div className="shell work-page empty-state"><h1>Access restricted</h1>
    <p>Your account does not have platform administrator permissions.</p><Button asChild><Link href="/customer/profile">Account</Link></Button></div>;
  const { section, organization, booking, preset } = props;
  const [, title, icon] = navigation.find(([page]) => page === section)!;
  return <div className="shell work-page dashboard">
    <WorkspaceNav label="Platform workspace" current={`/admin/${section}`}
      items={navigation.map(([page, label, icon]) => ({ href: `/admin/${page}`, label, icon }))} />
    <div className="dash-main"><WorkspaceHero title={booking ? "Booking details" : organization ? "Organization details" : preset ? "Preset details" : title}
      context="Platform administration" icon={icon}>
      {(booking || organization || preset) && <Button asChild variant="quiet"><Link href={`/admin/${section}`}><ArrowLeft size={16} />{title}</Link></Button>}
    </WorkspaceHero>
      <Suspense fallback={<p role="status">Loading…</p>}>
        {section === "analytics" ? <AnalyticsDashboard /> :
          section === "bookings" ? booking && organization ? <PlatformBooking organization={organization} id={booking} /> : <PlatformBookings /> :
          section === "branding" ? <BrandSettings /> : section === "plans" || section === "personas" ?
            <Presets key={section} kind={section} id={preset} /> : organization ? <TenantDetail id={organization} /> : <Tenants overview={section === "dashboard"} />}
      </Suspense>
    </div>
  </div>;
}

function Tenants({ overview }: { overview: boolean }) {
  const search = useSearchParams();
  const [status, setStatus] = useState(search.get("active") === "true" ? "true" : search.get("active") === "false" ? "false" : "");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ q: term, page: String(page), limit: overview ? "1" : "24", ...(status ? { active: status } : {}) });
  const tenants = useQuery({ queryKey: ["admin-tenants", params.toString()], queryFn: () => api<Page<Organization>>(`/admin/tenants?${params}`) });
  const active = useQuery({ queryKey: ["admin-tenants", "active-total"], enabled: overview,
    queryFn: () => api<Page<Organization>>("/admin/tenants?limit=1&active=true") });
  const items = tenants.data?.items ?? [];
  return <>
    {tenants.isPending && <p role="status">Loading organizations…</p>}
    {tenants.isError && <p className="form-error" role="alert">{tenants.error.message}</p>}
    {overview && tenants.data && active.data && <div className="stats-row">{([
      ["Organizations", tenants.data.total ?? 0, "/admin/tenants"],
      ["Active", active.data.total ?? 0, "/admin/tenants?active=true"],
      ["Suspended", (tenants.data.total ?? 0) - (active.data.total ?? 0), "/admin/tenants?active=false"],
    ] as const).map(([label, value, href]) => <Link className="panel clickable-panel" href={href} key={label}>
      <span className="stat-icon"><Building2 size={19} aria-hidden /></span>
      <strong className="stat">{value}</strong><span className="stat-label">{label}</span><ArrowUpRight className="panel-arrow" size={17} />
    </Link>)}</div>}
    {overview && <div className="record-grid">
      <Link className="panel clickable-panel" href="/admin/analytics"><h2>Business analytics</h2><p>Booking trends and recorded collections across organizations.</p><ArrowUpRight className="panel-arrow" size={17} /></Link>
      <Link className="panel clickable-panel" href="/admin/bookings"><h2>Booking directory</h2><p>Find and review reservations across venues.</p><ArrowUpRight className="panel-arrow" size={17} /></Link>
    </div>}
    {!overview && <>
      <div className="panel filter-primary">
        <label className="search-input"><Search size={17} aria-hidden /><input type="search" aria-label="Search organizations" placeholder="Search organization name" maxLength={80}
          value={term} onChange={event => { setTerm(event.target.value); setPage(1); }} /></label>
        <ChoiceField label="Organization status" hideLabel value={status} onChange={value => { setStatus(value); setPage(1); }}
          options={[{ value: "", label: "All organizations" }, { value: "true", label: "Active" }, { value: "false", label: "Suspended" }]} />
      </div>
      <CreateTenant />
      {tenants.data && !items.length && <div className="empty-state"><h2>No matching organizations</h2></div>}
      <div className="record-grid">{items.map(item => <Link href={`/admin/tenants/${item._id}`} className="panel clickable-panel" key={item._id}>
        <span className="stat-icon"><Building2 size={18} aria-hidden /></span><h2>{item.name}</h2><p>{item.modules.length} enabled modules</p>
        <span className="status-tag" data-state={item.active ? "CONFIRMED" : "CANCELLED"}>{item.active ? "Active" : "Suspended"}</span>
        <ArrowUpRight size={17} className="panel-arrow" />
      </Link>)}</div>
      <BookingPager page={page} hasMore={tenants.data?.has_more} onPage={setPage} />
    </>}
  </>;
}

function TenantDetail({ id }: { id: string }) {
  const tenant = useQuery({ queryKey: ["admin-tenant", id], queryFn: () => api<Organization>(`/admin/tenants/${id}`) });
  if (tenant.isPending) return <p role="status">Loading organization…</p>;
  if (tenant.isError) return <p role="alert" className="form-error">{tenant.error.message}</p>;
  return <>
    <div className="action-row">
      <Button asChild variant="outline"><Link href={`/admin/analytics?organization=${id}`}>Organization analytics</Link></Button>
      <Button asChild variant="outline"><Link href={`/admin/bookings?organization=${id}`}>Organization bookings</Link></Button>
    </div>
    <TenantEditor key={id} tenant={tenant.data} />
  </>;
}

function PlatformBookings() {
  const filters = useBookingFilters();
  const rows = useQuery({ queryKey: ["platform-bookings", filters.params.toString()], enabled: filters.valid,
    queryFn: () => api<Page<Booking>>(`/admin/bookings?${filters.params}`) });
  return <>
    <BookingToolbar platform filters={filters} />
    {rows.isLoading && <p role="status">Loading bookings…</p>}
    {rows.isError && <p role="alert" className="form-error">{rows.error.message}</p>}
    {rows.data?.items.length === 0 && <div className="empty-state"><h2>No matching bookings</h2></div>}
    <div className="booking-list">{rows.data?.items.map(booking => <BookingCard key={booking._id} booking={booking} owner
      href={`/admin/bookings/${booking.tenant_id}/${booking._id}`} />)}</div>
    <BookingPager page={filters.page} hasMore={rows.data?.has_more} onPage={filters.setPage} />
  </>;
}

function PlatformBooking({ organization, id }: { organization: string; id: string }) {
  const record = useQuery({ queryKey: ["platform-booking", organization, id],
    queryFn: () => api<Booking>(`/admin/bookings/${organization}/${id}`) });
  if (record.isPending) return <p role="status">Loading booking…</p>;
  if (record.isError) return <p role="alert" className="form-error">{record.error.message}</p>;
  return <><BookingCard booking={record.data} owner /><BookingSummary booking={record.data} />
    <div><Button asChild variant="outline"><Link href={`/admin/tenants/${organization}`}>Open organization</Link></Button></div></>;
}

function Checklist({ name, values, checked }: { name: string; values: string[]; checked: string[] }) {
  return <div className="check-grid">{values.map(item => <label className="check-label" key={item}>
    <input type="checkbox" name={name} value={item} defaultChecked={checked.includes(item)} />{item}</label>)}</div>;
}

function CreateTenant() {
  const query = useQueryClient();
  const [open, setOpen] = useState(false);
  const command = useMutation({ mutationFn: (data: FormData) => send("/admin/tenants", {
    name: data.get("name"), slug: data.get("slug"), owner_email: data.get("email"),
    booking_modes: data.getAll("mode"), modules: data.getAll("module"),
  }), onSuccess: () => { setOpen(false); void query.invalidateQueries({ queryKey: ["admin-tenants"] }); } });
  return <div className="panel admin-panel"><div className="booking-row-head"><h2>Add an organization</h2>
    <Button size="small" onClick={() => setOpen(!open)}>{open ? "Close form" : "New organization"}</Button></div>
    {open && <form className="stack-form" onSubmit={event => { event.preventDefault(); command.mutate(new FormData(event.currentTarget)); }}>
      <div className="form-grid"><label>Organization name<input name="name" required /></label>
        <label>URL slug<input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label>
        <label>Owner’s verified email<input type="email" name="email" required /></label></div>
      <fieldset><legend>Modules</legend><Checklist name="module" values={modules} checked={modules} /></fieldset>
      <fieldset><legend>Booking modes</legend><Checklist name="mode" values={modes} checked={modes} /></fieldset>
      {command.error && <p role="alert" className="form-error">{command.error.message}</p>}
      <Button disabled={command.isPending}>Create organization</Button>
    </form>}
  </div>;
}

function TenantEditor({ tenant }: { tenant: Organization }) {
  const query = useQueryClient();
  const plans = usePresets("plans").data?.items ?? [];
  const personas = usePresets("personas").data?.items ?? [];
  const [plan, setPlan] = useState(tenant.plan_id ?? "");
  const [persona, setPersona] = useState(tenant.persona_id ?? "");
  const [draft, setDraft] = useState({ modules: tenant.modules, booking_modes: tenant.booking_modes, revision: 0 });
  function apply(preset: Preset | undefined) {
    if (preset) setDraft({ modules: preset.modules, booking_modes: preset.booking_modes, revision: draft.revision + 1 });
  }
  const update = useMutation({ mutationFn: (data: FormData) => send(`/admin/tenants/${tenant._id}`, {
    active: data.has("active"), modules: data.getAll("module"), booking_modes: data.getAll("mode"),
    plan_id: plan || null, persona_id: persona || null,
  }, "PUT"), onSuccess: () => {
    void query.invalidateQueries({ queryKey: ["admin-tenants"] });
    void query.invalidateQueries({ queryKey: ["admin-tenant", tenant._id] });
    void query.invalidateQueries({ queryKey: ["venues"] });
  } });
  return <article className="panel admin-panel"><div className="booking-row-head"><h2>{tenant.name}</h2>
    <span className="status-tag">{tenant.active ? "Active" : "Suspended"}</span></div>
    <form className="stack-form" onSubmit={event => { event.preventDefault(); update.mutate(new FormData(event.currentTarget)); }}>
      <label className="check-label"><input type="checkbox" name="active" defaultChecked={tenant.active} />Active organization</label>
      <div className="form-grid">
        <ChoiceField label="Subscription plan" value={plan} onChange={setPlan}
          options={[{ value: "", label: "Custom" }, ...plans.map(preset => ({ value: preset._id, label: preset.name }))]} />
        <ChoiceField label="Owner persona" value={persona} onChange={setPersona}
          options={[{ value: "", label: "Custom" }, ...personas.map(preset => ({ value: preset._id, label: preset.name }))]} />
      </div>
      <div className="action-row">{plan && <button type="button" className="text-button" onClick={() => apply(plans.find(item => item._id === plan))}>Apply plan defaults</button>}
        {persona && <button type="button" className="text-button" onClick={() => apply(personas.find(item => item._id === persona))}>Apply persona defaults</button>}</div>
      <fieldset key={`modules-${draft.revision}`}><legend>Modules</legend><Checklist name="module" values={modules} checked={draft.modules} /></fieldset>
      <fieldset key={`modes-${draft.revision}`}><legend>Booking modes</legend><Checklist name="mode" values={modes} checked={draft.booking_modes} /></fieldset>
      {update.error && <p role="alert" className="form-error">{update.error.message}</p>}
      {update.isSuccess && <p role="status" className="notice">Organization updated.</p>}
      <div><Button size="small" disabled={update.isPending}>Save organization</Button></div>
    </form>
  </article>;
}

function Presets({ kind, id }: { kind: "plans" | "personas"; id?: string }) {
  const query = useQueryClient();
  const items = usePresets(kind);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const isPlan = kind === "plans";
  const command = useMutation({ mutationFn: (fields: FormData) => send(`/admin/presets/${kind}`, {
    name: fields.get("name"), key: fields.get("key"), modules: fields.getAll("module"), booking_modes: fields.getAll("mode"),
    max_resources: fields.get("limit") ? Number(fields.get("limit")) : null,
    monthly_amount: Math.round(Number(fields.get("rate")) * 100),
  }), onSuccess: () => { setOpen(false); void query.invalidateQueries({ queryKey: ["admin-presets", kind] }); } });
  if (id) {
    if (items.isPending) return <p role="status">Loading preset…</p>;
    if (items.isError) return <p role="alert" className="form-error">{items.error.message}</p>;
    const item = items.data.items.find(item => item._id === id);
    if (!item) return <div className="empty-state"><h2>Preset unavailable</h2></div>;
    return <section className="panel"><h2>{item.name}</h2><dl className="summary-lines">
      <div><dt>Modules</dt><dd>{item.modules.join(", ") || "None"}</dd></div>
      <div><dt>Booking modes</dt><dd>{item.booking_modes.join(", ") || "None"}</dd></div>
      {isPlan && <><div><dt>Monthly price</dt><dd>{money(item.monthly_amount ?? 0)}</dd></div><div><dt>Resource limit</dt><dd>{item.max_resources ?? "Unlimited"}</dd></div></>}
    </dl></section>;
  }
  const visible = items.data?.items.filter(item => item.name.toLowerCase().includes(term.trim().toLowerCase()));
  return <div className="dash-grid">
    <div className="action-row"><Button onClick={() => setOpen(!open)}>{open ? "Close form" : isPlan ? "New plan" : "New persona"}</Button></div>
    {open && <form className="panel stack-form" onSubmit={event => { event.preventDefault(); command.mutate(new FormData(event.currentTarget)); }}>
      <div className="form-grid"><label>Name<input required minLength={2} maxLength={80} name="name" /></label>
        <label>Identifier<input required minLength={2} maxLength={60} name="key" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></label>
        {isPlan && <><label>Monthly price (INR)<input type="number" min={0} step="0.01" name="rate" defaultValue={0} required /></label>
          <label>Resource limit<input type="number" min={1} name="limit" placeholder="Unlimited" /></label></>}
      </div>
      <fieldset><legend>Modules</legend><Checklist name="module" values={modules} checked={modules} /></fieldset>
      <fieldset><legend>Booking modes</legend><Checklist name="mode" values={modes} checked={modes} /></fieldset>
      {command.error && <p className="form-error" role="alert">{command.error.message}</p>}
      <Button disabled={command.isPending}>{isPlan ? "Create plan" : "Create persona"}</Button>
    </form>}
    {items.isPending && <p role="status">Loading presets…</p>}
    {items.isError && <p className="form-error" role="alert">{items.error.message}</p>}
    {!!items.data?.items.length && <label className="search-input"><Search size={17} aria-hidden />
      <input type="search" aria-label="Search presets" placeholder={isPlan ? "Search plans" : "Search personas"} value={term} onChange={event => setTerm(event.target.value)} />
    </label>}
    {visible?.length === 0 && <div className="empty-state"><h2>{isPlan ? "No matching plans" : "No matching personas"}</h2></div>}
    <div className="record-grid">{visible?.map(item => <Link href={`/admin/${kind}/${item._id}`} className="panel clickable-panel" key={item._id}><h2>{item.name}</h2>
      <p>{item.modules.join(", ")} · {item.booking_modes.join(", ")}</p>
      {isPlan && <p>{money(item.monthly_amount ?? 0)}/month · {item.max_resources ?? "Unlimited"} resources</p>}
      <ArrowUpRight size={17} className="panel-arrow" /></Link>)}</div>
  </div>;
}

function BrandSettings() {
  const brand = useBrand();
  const query = useQueryClient();
  const command = useMutation({ mutationFn: (fields: FormData) => send<Branding>("/admin/branding",
    { name: fields.get("name"), tagline: fields.get("tagline"), primary: fields.get("primary") }, "PUT"),
    onSuccess: result => query.setQueryData(["branding"], result) });
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); command.mutate(new FormData(event.currentTarget)); }
  if (!brand.data) return <p role="status">{brand.isError ? brand.error.message : "Loading branding…"}</p>;
  return <form className="panel stack-form" onSubmit={submit}>
    <label>Platform name<input name="name" defaultValue={brand.data.name} required maxLength={40} /></label>
    <label>Tagline<input name="tagline" defaultValue={brand.data.tagline} required maxLength={100} /></label>
    <label>Accent color<input name="primary" type="color" defaultValue={brand.data.primary} required /></label>
    {command.error && <p role="alert" className="form-error">{command.error.message}</p>}
    {command.isSuccess && <p role="status" className="notice">Branding saved.</p>}
    <div><Button disabled={command.isPending}>Save branding</Button></div>
  </form>;
}
