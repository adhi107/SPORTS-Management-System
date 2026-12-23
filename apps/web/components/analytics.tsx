"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, CircleX, Clock3, Download, IndianRupee, Layers3, MapPin, RotateCcw, Ticket } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type KeyboardEvent } from "react";
import { api, money, type Organization, type Page, type Sport, type Venue } from "@/lib/api";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";

type Interval = "hour" | "day" | "month";
type Counts = { bookings: number; reserved: number; cancelled: number };
type Funds = { collected: number; refunded: number; net: number };
type Rank = { id: string; label: string; bookings: number };
type Report = {
  start: string; end: string; timezone: string; interval: Interval;
  current: Counts; previous: Counts;
  trend: (Counts & { bucket: string })[];
  finance?: { currency: string; current: Funds; previous: Funds; trend: (Funds & { bucket: string })[];
    top_collections: { id: string; label: string; collected: number }[] };
  statuses: { status: string; bookings: number }[];
  hours: { hour: number; bookings: number }[];
  venues: Rank[]; sports: Rank[]; organizations?: Rank[];
};
type Filters = { start: string; end: string; interval: Interval; venue: string; sport: string; organization: string };

const metrics = [
  { key: "bookings", label: "Booking requests", icon: Ticket },
  { key: "reserved", label: "Confirmed bookings", icon: CalendarDays },
  { key: "cancelled", label: "Cancelled bookings", icon: CircleX },
  { key: "collected", label: "Money collected", icon: IndianRupee },
  { key: "refunded", label: "Recorded refunds", icon: RotateCcw },
  { key: "net", label: "Net collections", icon: ChartNoAxesCombined },
] as const;
type Metric = (typeof metrics)[number]["key"];
const isBookingMetric = (metric: Metric): metric is keyof Counts => ["bookings", "reserved", "cancelled"].includes(metric);
const intervals: { value: Interval; label: string }[] = [{ value: "hour", label: "Hourly" }, { value: "day", label: "Daily" }, { value: "month", label: "Monthly" }];
const DAY = 86400000;
const number = (value: number) => new Intl.NumberFormat("en-IN").format(value);
const titleCase = (value: string) => value.replace(/[_-]/g, " ").toLowerCase().replace(/\b\w/g, char => char.toUpperCase());

function defaultRange(days = 30) {
  const end = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return { start: new Date(Date.parse(end) - (days - 1) * DAY).toISOString().slice(0, 10), end };
}

function formatPoint(bucket: string, report: Report, short = false) {
  const options: Intl.DateTimeFormatOptions = report.interval === "hour"
    ? short ? { hour: "2-digit", minute: "2-digit" } : { dateStyle: "medium", timeStyle: "short" }
    : report.interval === "month" ? { month: "short", year: "numeric" }
      : { month: "short", day: "numeric", ...(short ? {} : { year: "numeric" }) };
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: report.timezone }).format(new Date(bucket));
}

function downloadReport(report: Report) {
  const rows = report.trend.map((point, index) => {
    const funds = report.finance?.trend[index];
    return [formatPoint(point.bucket, report).replaceAll(",", " "), new Date(point.bucket).toISOString(), point.bookings, point.reserved, point.cancelled,
      ...(funds ? [funds.collected / 100, funds.refunded / 100, funds.net / 100] : [])].join(",");
  });
  const headings = "Period (" + report.timezone + "),UTC bucket,Booking requests,Confirmed bookings,Cancelled bookings"
    + (report.finance ? ",Collected INR,Refunded INR,Net INR" : "");
  const url = URL.createObjectURL(new Blob([[headings, ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `sportiva-${report.interval}-${report.start}-${report.end}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AnalyticsDashboard({ tenant }: { tenant?: string }) {
  const search = useSearchParams();
  return <AnalyticsContent key={search.toString()} tenant={tenant} search={search} />;
}

function AnalyticsContent({ tenant, search }: { tenant?: string; search: Pick<URLSearchParams, "get"> }) {
  const base = tenant ? `/owner/${tenant}` : "/admin";
  const href = tenant ? "/owner/analytics" : "/admin/analytics";
  const [filters, setFilters] = useState<Filters>(() => ({
    ...defaultRange(), interval: intervals.find(option => option.value === search.get("interval"))?.value ?? "day",
    venue: search.get("venue") ?? "", sport: search.get("sport") ?? "",
    organization: search.get("organization") ?? "",
    ...(search.get("start") ? { start: search.get("start")! } : {}),
    ...(search.get("end") ? { end: search.get("end")! } : {}),
  }));
  const [activeBucket, setActiveBucket] = useState("");
  const organization = useQuery({
    queryKey: ["admin-tenants", "options"], enabled: !tenant,
    queryFn: () => api<Page<Organization>>("/admin/tenants"),
  });
  const venues = useQuery({
    queryKey: tenant ? ["owner-venues", tenant] : ["admin-venues", filters.organization],
    queryFn: () => api<Page<Venue>>(tenant ? `/owner/${tenant}/venues` : `/admin/venues?organization=${encodeURIComponent(filters.organization)}`),
  });
  const sports = useQuery({ queryKey: ["sports"], queryFn: () => api<Sport[]>("/public/sports") });
  const days = Math.round((Date.parse(filters.end) - Date.parse(filters.start)) / DAY) + 1;
  const limit = { hour: 31, day: 366, month: 1830 }[filters.interval];
  const valid = days >= 1 && days <= limit;
  const parameters = new URLSearchParams(filters);
  const report = useQuery({
    queryKey: ["analytics", base, filters],
    enabled: valid,
    queryFn: () => api<Report>(`${base}/analytics?${parameters}`),
  });
  const availableMetrics = metrics.filter(item => isBookingMetric(item.key) || !!report.data?.finance);
  const chosen = availableMetrics.find(item => item.key === search.get("metric")) ?? metrics[0];
  const key = chosen.key;
  const format = isBookingMetric(key) ? number : money;
  const points = report.data ? (isBookingMetric(key)
    ? report.data.trend.map(row => ({ bucket: row.bucket, value: row[key] }))
    : report.data.finance?.trend.map(row => ({ bucket: row.bucket, value: row[chosen.key as keyof Funds] })) ?? []) : [];
  const selected = points.find(point => point.bucket === activeBucket) ?? points.findLast(point => point.value !== 0) ?? points.at(-1);
  const max = Math.max(1, ...points.map(point => Math.abs(point.value)));
  const busiest = [...(report.data?.hours ?? [])].sort((a, b) => b.bookings - a.bookings || a.hour - b.hour).slice(0, 5);
  function update(fields: Partial<Filters>) { setFilters(current => ({ ...current, ...fields })); setActiveBucket(""); }
  function metricPath(metric: Metric) {
    const query = new URLSearchParams({ ...filters, metric, ...(tenant ? { tenant } : {}) });
    return `${href}?${query}`;
  }
  function chartUrl(fields: Partial<Filters>) {
    return `${href}?${new URLSearchParams({ ...filters, ...fields, metric: chosen.key, ...(tenant ? { tenant } : {}) })}`;
  }
  function bookingUrl(status: string) {
    return `${tenant ? "/owner" : "/admin"}/bookings?${new URLSearchParams({
      start: filters.start, end: filters.end, status, venue: filters.venue, sport: filters.sport,
      scheduled: "true", reservations_only: "true", ...(tenant ? { tenant } : { organization: filters.organization }),
    })}`;
  }
  function moveThroughChart(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: points.length - 1 };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(points.length - 1, steps[event.key]));
    setActiveBucket(points[next].bucket);
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
  }

  return <div className="analytics">
    <section className="panel report-filters" aria-label="Analytics filters">
      <div className="report-period-actions">
        {[7, 30, 90].map(preset => <Button key={preset} variant="outline" size="small"
          aria-pressed={days === preset && filters.end === defaultRange().end}
          onClick={() => update({ ...defaultRange(preset), ...(filters.interval === "hour" && preset > 31 ? { interval: "day" as const } : {}) })}>
          Last {preset} days
        </Button>)}
        <Button variant="outline" size="small" aria-pressed={days === 7 && filters.start === defaultRange().end}
          onClick={() => {
            const start = defaultRange().end;
            update({ start, end: new Date(Date.parse(start) + 6 * DAY).toISOString().slice(0, 10) });
          }}>Next 7 days</Button>
        {report.data && valid && <Button variant="outline" size="small" onClick={() => downloadReport(report.data)}><Download size={15} /> Export CSV</Button>}
      </div>
      <div className="report-filter-grid">
        <label className="field-label">Start date<input type="date" value={filters.start} onChange={event => update({ start: event.target.value })} /></label>
        <label className="field-label">End date<input type="date" value={filters.end} onChange={event => update({ end: event.target.value })} /></label>
        <ChoiceField label="Group by" value={filters.interval} options={intervals} onChange={value => {
          const interval = value as Interval;
          update({ interval, ...(interval === "hour" && days > 7 ? { start: filters.end } : {}) });
        }} />
        {!tenant && <ChoiceField label="Organization" value={filters.organization}
          options={[{ value: "", label: "All organizations" }, ...(organization.data?.items ?? []).map(item => ({ value: item._id, label: item.name }))]}
          onChange={organization => update({ organization, venue: "" })} />}
        {!!venues.data?.items.length && <ChoiceField label="Venue" value={filters.venue}
          options={[{ value: "", label: "All venues" }, ...venues.data.items.map(item => ({ value: item._id, label: item.name }))]}
          onChange={venue => update({ venue })} />}
        <ChoiceField label="Sport" value={filters.sport} onChange={sport => update({ sport })}
          options={[{ value: "", label: "All sports" }, ...(sports.data ?? []).map(item => ({ value: item.slug, label: item.name }))]} />
      </div>
      {!valid && <p className="form-error" role="alert">Choose a date range of 1 to {limit} days for this view.</p>}
    </section>
    {valid && report.isPending && <div className="panel" role="status"><p>Calculating analytics…</p></div>}
    {report.isError && <p className="form-error" role="alert">{report.error.message}</p>}
    {report.data && valid && <>
      <div className="report-cards">
        {availableMetrics.map(({ key, label, icon: Icon }) => {
          const value = isBookingMetric(key) ? report.data?.current[key] ?? 0 : report.data?.finance?.current[key] ?? 0;
          const previous = isBookingMetric(key) ? report.data?.previous[key] ?? 0 : report.data?.finance?.previous[key] ?? 0;
          const display = isBookingMetric(key) ? number : money;
          const delta = value - previous;
          const ChangeIcon = delta < 0 ? ArrowDownRight : ArrowUpRight;
          return <Link key={key} href={metricPath(key)} scroll={false} aria-current={key === chosen.key ? "page" : undefined} className="panel report-card">
            <span className="stat-icon"><Icon size={18} aria-hidden /></span>
            <span className="stat-label">{label}</span><strong className="stat">{display(value)}</strong>
            <small><ChangeIcon size={13} aria-hidden />{delta > 0 ? "+" : ""}{display(delta)} vs prior period</small>
          </Link>;
        })}
      </div>
      <section className="panel report-chart" aria-labelledby="report-trend">
        <div className="report-heading"><div><h2 id="report-trend">{chosen.label} over time</h2>
          <p>{isBookingMetric(chosen.key) ? "By scheduled booking time" : "By recorded at-venue transaction time"} · {report.data.timezone.replaceAll("_", " ")}</p></div>
          {selected && <div className="point-total" aria-live="polite"><strong>{format(selected.value)}</strong><span>{formatPoint(selected.bucket, report.data)}</span></div>}
        </div>
        {points.every(point => point.value === 0) ? <p className="report-empty">No activity for this metric in the selected period.</p> :
          <div className="trend-scroll" tabIndex={0} role="region" aria-label="Scrollable trend chart">
            <div className="trend-bars" data-signed={points.some(point => point.value < 0) || undefined} style={{ "--period-count": points.length } as React.CSSProperties}>
              {points.map((point, index) => <button type="button" key={point.bucket}
                aria-label={`${formatPoint(point.bucket, report.data!)}: ${format(point.value)}`}
                aria-pressed={point.bucket === selected?.bucket} tabIndex={point.bucket === selected?.bucket ? 0 : -1}
                onKeyDown={event => moveThroughChart(event, index)} onClick={() => setActiveBucket(point.bucket)} title={format(point.value)}>
                <span className="trend-bar" data-negative={point.value < 0 || undefined}
                  style={{ height: `${Math.max(point.value ? 5 : 1, Math.abs(point.value) / max * 100)}%` }} />
                <small aria-hidden>{index % Math.max(1, Math.ceil(points.length / 12)) === 0 ? formatPoint(point.bucket, report.data!, true) : "\u00a0"}</small>
              </button>)}
            </div>
          </div>}
        {!report.data.finance && tenant && <p className="report-note">Collections are available to authorized finance users.</p>}
      </section>
      <div className="report-breakdowns">
        <section className="panel">
          <h2>Booking outcomes</h2>
          <div className="report-outcomes">{report.data.statuses.map(item => <Link key={item.status}
            href={bookingUrl(item.status)}>
            <span className="status-tag" data-state={item.status}>{titleCase(item.status)}</span>
            <strong>{number(item.bookings)}</strong><ArrowRight size={15} aria-hidden />
          </Link>)}</div>
          {!report.data.statuses.length && <p className="report-empty">No bookings in this period.</p>}
        </section>
        <section className="panel"><h2>Busiest start times</h2>
          {busiest.length ? <div className="rank-list">{busiest.map(item => {
            const label = new Intl.DateTimeFormat("en-IN", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, item.hour)));
            return <div className="rank-row" key={item.hour}><Clock3 size={16} aria-hidden /><span>{label}</span><strong>{number(item.bookings)}</strong></div>;
          })}</div> : <p className="report-empty">No scheduled times in this period.</p>}
        </section>
        {!tenant && <RankPanel title="Top organizations" items={report.data.organizations ?? []}
          link={item => `/admin/tenants/${item.id}`} />}
        <RankPanel title="Top venues" items={report.data.venues} link={item => chartUrl({ venue: item.id })} />
        <RankPanel title="Most-booked sports" items={report.data.sports} sport link={item => chartUrl({ sport: item.id })} />
        {report.data.finance && <section className="panel"><h2>{tenant ? "Collections by venue" : "Collections by organization"}</h2>
          {report.data.finance.top_collections.length ? <div className="rank-list">{report.data.finance.top_collections.map(item =>
            <Link key={item.id} className="rank-row" href={tenant ? chartUrl({ venue: item.id }) : chartUrl({ organization: item.id, venue: "" })}>
              <IndianRupee size={16} aria-hidden /><span>{item.label}</span><strong>{money(item.collected)}</strong><ArrowRight size={14} aria-hidden />
            </Link>)}</div> : <p className="report-empty">No payments recorded in this period.</p>}
        </section>}
      </div>
    </>}
  </div>;
}

function RankPanel({ title, items, link, sport = false }: { title: string; items: Rank[]; link: (item: Rank) => string; sport?: boolean }) {
  return <section className="panel"><h2>{title}</h2>
    {items.length ? <div className="rank-list">{items.map(item => <Link href={link(item)} key={item.id} className="rank-row">
      {sport ? <Layers3 size={16} aria-hidden /> : <MapPin size={16} aria-hidden />}
      <span>{sport ? titleCase(item.label) : item.label}</span><strong>{number(item.bookings)}</strong><ArrowRight size={14} aria-hidden />
    </Link>)}</div> : <p className="report-empty">Nothing to rank in this period.</p>}
  </section>;
}
