"use client";

import { useQuery } from "@tanstack/react-query";
import { Search, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, type Organization, type Page, type Sport, type Venue } from "@/lib/api";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";

const defaults = { q: "", status: "", payment: "", start: "", end: "", sort: "latest", venue: "", sport: "", organization: "", upcoming: "", reservations_only: "", scheduled: "" };
const statuses = ["PENDING_APPROVAL", "HELD", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "NO_SHOW", "CANCELLED", "REJECTED", "EXPIRED", "BLOCKED"];
type Filters = typeof defaults;
const fields = Object.keys(defaults) as (keyof Filters)[];
const label = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());

export function useBookingFilters() {
  const search = useSearchParams();
  const [state, setState] = useState<{ key: string; values: Filters; page: number }>();
  const key = search.toString();
  const initial = { ...defaults };
  fields.forEach(field => { initial[field] = search.get(field) ?? defaults[field]; });
  if (initial.sort !== "soonest") initial.sort = "latest";
  if (initial.upcoming !== "true") initial.upcoming = "";
  if (initial.reservations_only !== "true") initial.reservations_only = "";
  if (initial.scheduled !== "true") initial.scheduled = "";
  if (initial.status && initial.status !== "PENDING" && !statuses.includes(initial.status)) initial.status = "";
  const values = state?.key === key ? state.values : initial;
  const page = state?.key === key ? state.page : 1;
  const params = new URLSearchParams({ page: String(page) });
  fields.forEach(field => { if (values[field]) params.set(field, values[field]); });
  return {
    values, page, params,
    set: (field: keyof Filters, value: string) => setState({
      key, values: { ...values, ...(field === "organization" ? { venue: "" } : {}), [field]: value }, page: 1,
    }),
    reset: () => setState({ key, values: defaults, page: 1 }),
    setPage: (page: number) => setState({ key, values, page }),
    filtered: fields.some(field => defaults[field] !== values[field]),
    valid: !values.start || !values.end || values.start <= values.end,
  };
}

export function BookingToolbar({ filters, tenant, platform = false, pending = false, dateRange = true }: {
  filters: ReturnType<typeof useBookingFilters>; tenant?: string; platform?: boolean; pending?: boolean; dateRange?: boolean;
}) {
  const sports = useQuery({ queryKey: ["sports"], queryFn: () => api<Sport[]>("/public/sports") });
  const { values, set } = filters;
  const venues = useQuery({ queryKey: tenant ? ["owner-venues", tenant] : ["admin-venues", values.organization], enabled: !!tenant || platform,
    queryFn: () => api<Page<Venue>>(tenant ? `/owner/${tenant}/venues` : `/admin/venues?organization=${encodeURIComponent(values.organization)}`) });
  const organizations = useQuery({ queryKey: ["admin-tenants", "options"], enabled: platform,
    queryFn: () => api<Page<Organization>>("/admin/tenants") });
  return <section className="panel filter-panel" aria-label="Booking filters">
    <div className="filter-primary">
      <label className="search-input"><Search size={17} aria-hidden />
        <input type="search" aria-label="Search bookings" placeholder={tenant || platform ? "Reference, venue or customer" : "Reference or venue"} maxLength={80}
          value={values.q} onChange={event => set("q", event.target.value)} />
      </label>
      {!pending && <ChoiceField label="Status" hideLabel value={values.status} onChange={value => set("status", value)}
        options={[{ value: "", label: "All statuses" }, { value: "PENDING", label: "All awaiting approval" },
          ...statuses.map(value => ({ value, label: label(value) }))]} />}
      <ChoiceField label="Sort bookings" hideLabel value={values.sort} onChange={value => set("sort", value)}
        options={[{ value: "latest", label: "Latest scheduled" }, { value: "soonest", label: "Earliest scheduled" }]} />
    </div>
    <details className="filter-more" open={!!(values.start || values.end || values.payment || values.venue || values.sport || values.organization || values.upcoming) || undefined}>
      <summary><SlidersHorizontal size={16} aria-hidden /> More filters</summary>
      <div className="filter-grid">
        {dateRange && <>
          <label className="field-label">Start date<input type="date" value={values.start} onChange={event => set("start", event.target.value)} /></label>
          <label className="field-label">End date<input type="date" value={values.end} onChange={event => set("end", event.target.value)} /></label>
        </>}
        <ChoiceField label="Payment" value={values.payment} onChange={value => set("payment", value)} options={[
          { value: "", label: "All payments" }, ...["UNPAID", "PAID", "REFUNDED"].map(value => ({ value, label: label(value) })),
        ]} />
        <ChoiceField label="Sport" value={values.sport} onChange={value => set("sport", value)}
          options={[{ value: "", label: "All sports" }, ...(sports.data ?? []).map(item => ({ value: item.slug, label: item.name }))]} />
        {!!venues.data?.items.length && <ChoiceField label="Venue" value={values.venue} onChange={value => set("venue", value)}
          options={[{ value: "", label: "All venues" }, ...venues.data.items.map(item => ({ value: item._id, label: item.name }))]} />}
        {platform && <ChoiceField label="Organization" value={values.organization} onChange={value => set("organization", value)}
          options={[{ value: "", label: "All organizations" }, ...(organizations.data?.items ?? []).map(item => ({ value: item._id, label: item.name }))]} />}
        <label className="check-label"><input type="checkbox" checked={values.upcoming === "true"} onChange={event => set("upcoming", event.target.checked ? "true" : "")} />Upcoming only</label>
      </div>
    </details>
    {filters.filtered && <Button type="button" variant="outline" size="small" onClick={filters.reset}>Clear filters</Button>}
    {!filters.valid && <p className="form-error" role="alert">Choose an end date on or after the start date.</p>}
  </section>;
}

export function BookingPager({ page, hasMore, onPage }: { page: number; hasMore?: boolean; onPage: (page: number) => void }) {
  if (page === 1 && !hasMore) return null;
  return <div className="pager">
    <Button variant="outline" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Button>
    <span>Page {page}</span><Button variant="outline" disabled={!hasMore} onClick={() => onPage(page + 1)}>Next</Button>
  </div>;
}
