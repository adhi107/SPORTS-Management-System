import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Network } from "@capacitor/network";
import { Share } from "@capacitor/share";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Compass, MapPin, Ticket, Trophy, UserRound } from "lucide-react";
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Booking, Challenge, Organization, Page, Quote, Selection, Session, Slot, Sport, Venue } from "../../web/lib/api";
import { api } from "./api";
import "./styles.css";

type Screen = "explore" | "bookings" | "account" | "owner" | "admin";
type BookingRecord = { id: string; tenant: string };
type Theme = "light" | "dark" | "system";
const currency = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value / 100);
const themes: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Device" },
];

function useData<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [generation, update] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    api<T>(path).then(data => { if (active) setState({ path, data }); })
      .catch((error: Error) => { if (active) setState({ path, error: error.message }); });
    return () => { active = false; };
  }, [path, generation]);
  return { ...(path === state.path ? state : { path }), pending: !!path && path !== state.path, retry: () => update(value => value + 1) };
}

function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="message" role="alert">{message}{retry && <button onClick={retry}>Try again</button>}</div>;
}

function App() {
  const [screen, setScreen] = useState<Screen>("explore");
  const [venue, setVenue] = useState("");
  const [record, setRecord] = useState<BookingRecord | null>(null);
  const [city, setCity] = useState("");
  const [online, setOnline] = useState(true);
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem("sportiva-theme");
    return themes.find(option => option.value === saved)?.value ?? "system";
  });
  const session = useData<Session>("/auth/me");
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [screen, venue, record]);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const dark = theme === "dark" || (theme === "system" && preference.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      if (Capacitor.isNativePlatform()) void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, [theme]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void SplashScreen.hide();
    void Network.getStatus().then(result => setOnline(result.connected));
    const listener = Network.addListener("networkStatusChange", result => setOnline(result.connected));
    return () => { void listener.then(value => value.remove()); };
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = NativeApp.addListener("backButton", () => {
      if (record) setRecord(null);
      else if (venue) setVenue("");
      else if (screen !== "explore") setScreen("explore");
      else void NativeApp.minimizeApp();
    });
    return () => { void listener.then(value => value.remove()); };
  }, [screen, venue, record]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = NativeApp.addListener("appUrlOpen", ({ url }) => {
      try {
        const link = new URL(url);
        if (link.protocol !== "sportiva:" || link.hostname !== "venues") return;
        const id = link.pathname.slice(1);
        if (/^[a-z0-9-]{2,80}$/.test(id)) { setRecord(null); setVenue(id); setScreen("explore"); }
      } catch { /* Ignore malformed links sent by another application. */ }
    });
    return () => { void listener.then(value => value.remove()); };
  }, []);

  const go = (destination: Screen) => { setRecord(null); setVenue(""); setScreen(destination); };
  const openRecord = (booking: Booking) => setRecord({ tenant: booking.tenant_id, id: booking._id });
  return <>
    <header className="app-bar"><div className="app-bar-inner"><span className="app-mark"><Trophy size={20} aria-hidden /></span>
      <strong>Sportiva<span>.</span></strong></div></header>
    <main key={venue ? `venue-${venue}` : screen} className="screen">
      {!online && <p className="message" role="status">You’re offline. Reconnect to check availability.</p>}
      {venue ? <Reservation venueId={venue} online={online} back={() => setVenue("")} next={() => go("bookings")} /> :
        screen === "explore" ? <Explore pick={setVenue} city={city} setCity={setCity} /> :
          screen === "bookings" ? <BookingDirectory portal="customer" record={record} open={openRecord} close={() => setRecord(null)} /> :
          screen === "owner" && session.data?.tenants.length ? <BusinessWorkspace session={session.data}
            record={record} open={openRecord} close={() => setRecord(null)} /> :
          screen === "admin" && session.data?.platform_access ? <BusinessWorkspace session={session.data} platform
            record={record} open={openRecord} close={() => setRecord(null)} /> :
            <><Account session={session.data} retry={session.retry} enterOwner={() => go("owner")} enterAdmin={() => go("admin")} />
              <section className="panel"><h2>Appearance</h2><div className="theme-options" role="group" aria-label="Color theme">
                {themes.map(option => <button key={option.value} className="quiet" aria-pressed={option.value === theme}
                  onClick={() => { localStorage.setItem("sportiva-theme", option.value); setTheme(option.value); }}>
                  {option.label}
                </button>)}
              </div></section></>}
    </main>
    <nav aria-label="App navigation">
      <button aria-current={screen === "explore" ? "page" : undefined} onClick={() => go("explore")}><Compass size={20} />Explore</button>
      <button aria-current={screen === "bookings" ? "page" : undefined} onClick={() => go("bookings")}><CalendarDays size={20} />Bookings</button>
      <button aria-current={["account", "owner", "admin"].includes(screen) ? "page" : undefined} onClick={() => go("account")}><UserRound size={20} />Account</button>
    </nav>
  </>;
}

function Explore({ pick, city, setCity }: { pick: (id: string) => void; city: string; setCity: (city: string) => void }) {
  const cities = useData<string[]>("/public/locations");
  const sports = useData<Sport[]>("/public/sports");
  const [query, setQuery] = useState("");
  const [sport, setSport] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("featured");
  const [budget, setBudget] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ city, q: query, sport, type, sort, page: String(page), ...(budget ? { max_rate: budget } : {}) });
  const catalog = useData<Page<Venue>>(`/public/venues?${params}`);
  return <><section className="intro">
    <div><h1>Your game.<br /><em>Your arena.</em></h1><p>Book a court, turf, or arena near you.</p></div></section>
    <div className="catalog-heading"><h2>Explore venues</h2>
      <label>City<select value={city} onChange={event => { setCity(event.target.value); setPage(1); }}><option value="">All cities</option>
        {cities.data?.map(item => <option key={item}>{item}</option>)}</select></label>
    </div>
    <label>Find a venue<input type="search" value={query} maxLength={80} placeholder="Venue or area"
      onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
    <details className="panel mobile-filters"><summary>Venue filters</summary><div className="mobile-filter-grid">
      <label>Sport<select value={sport} onChange={event => { setSport(event.target.value); setPage(1); }}><option value="">All sports</option>
        {sports.data?.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select></label>
      <label>Venue type<select value={type} onChange={event => { setType(event.target.value); setPage(1); }}>
        <option value="">Any type</option><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option></select></label>
      <label>Hourly budget<select value={budget} onChange={event => { setBudget(event.target.value); setPage(1); }}>
        <option value="">Any budget</option>{[500, 1000, 1500, 2000].map(amount =>
          <option key={amount} value={amount * 100}>Up to ₹{amount}</option>)}</select></label>
      <label>Sort by<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
        <option value="featured">Featured first</option><option value="price_low">Lowest price</option><option value="price_high">Highest price</option></select></label>
    </div></details>
    {catalog.pending && <p role="status">Loading venues…</p>}
    {catalog.error && <ErrorState message={catalog.error} retry={catalog.retry} />}
    {catalog.data?.items.length === 0 && <p>No venues match these filters.</p>}
    <div className="catalog-grid">{catalog.data?.items.map(venue => <button key={venue._id} className="venue-card" onClick={() => pick(venue._id)}>
      {venue.image && <img src={venue.image} alt="" loading="lazy" />}
      <span className="venue-card-body"><span><strong>{venue.name}</strong>
        <small><MapPin size={14} aria-hidden />{venue.area}, {venue.city}</small>
        <small className="venue-rate">From {currency(venue.price_from)} / hour</small></span>
        <span className="venue-arrow"><ArrowUpRight size={17} aria-hidden /></span></span>
    </button>)}</div>
    <Pager page={page} hasMore={catalog.data?.has_more} change={setPage} />
  </>;
}

function Reservation({ venueId, back, online, next }: { venueId: string; back: () => void; online: boolean; next: () => void }) {
  const venue = useData<Venue>(`/public/venues/${venueId}`);
  return <><button className="quiet" onClick={back}><ArrowLeft size={17} /> Explore venues</button>
    {venue.pending && <p role="status">Loading venue…</p>}
    {venue.error && <ErrorState message={venue.error} retry={venue.retry} />}
    {venue.data && <SlotForm key={venueId} venue={venue.data} online={online} next={next} />}</>;
}

function SlotForm({ venue, online, next }: { venue: Venue; online: boolean; next: () => void }) {
  const [resourceId, setResource] = useState(venue.resources?.[0]?._id ?? "");
  const [day, setDay] = useState(new Intl.DateTimeFormat("en-CA", { timeZone: venue.timezone }).format(new Date()));
  const [slot, setSlot] = useState("");
  const [showTimes, setShowTimes] = useState(false);
  const [review, setReview] = useState<{ quote: Quote; selection: Selection }>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const checkout = useRef<HTMLDivElement>(null);
  const resource = venue.resources?.find(item => item._id === resourceId);
  const minutes = Math.min(Math.max(60, resource?.min_minutes ?? 15), resource?.max_minutes ?? 120);
  const selection: Selection = { resource_id: resourceId, sport: resource?.sports[0] ?? "", minutes, start: slot, players: 1 };
  const offer = review?.selection.resource_id === resourceId && review.selection.start === slot ? review.quote : undefined;
  const slots = useData<Page<Slot>>(resource && day ? `/public/venues/${venue._id}/availability?${new URLSearchParams({
    resource_id: resourceId, sport: selection.sport, minutes: String(minutes), date: day,
  })}` : null);
  const availableTimes = slots.data?.items ?? [];
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: venue.timezone });
  useEffect(() => {
    if (offer) checkout.current?.scrollIntoView({ block: "start" });
  }, [offer]);
  function clearSelection() {
    setSlot("");
    setReview(undefined);
    setShowTimes(false);
    setError("");
  }
  async function pricing() {
    setWaiting(true);
    setError("");
    try {
      const quote = await api<Quote>(`/public/venues/${venue._id}/quotes`, selection);
      setReview({ quote, selection });
    }
    catch (problem) { setError((problem as Error).message); slots.retry(); }
    finally { setWaiting(false); }
  }
  return <><section className="venue-detail">{venue.image && <img src={venue.image} alt="" />}
    <div><h1>{venue.name}</h1><p><MapPin size={16} aria-hidden />{venue.area}, {venue.city}</p></div></section>
    <section className="panel booking-options"><h2>Pick a time</h2>
    <label>Court or turf<select value={resourceId} onChange={event => { setResource(event.target.value); clearSelection(); }}>
      {venue.resources?.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
    <label>Booking date<input type="date" value={day} required onChange={event => { setDay(event.target.value); clearSelection(); }} /></label>
    </section>
    <h2>Available start times</h2>
    {slots.pending && <p role="status">Checking availability…</p>}
    {slots.error && <ErrorState message={slots.error} retry={slots.retry} />}
    {slots.data?.items.length === 0 && <p>No slots on this date. Choose another date.</p>}
    <div className="slots" id="native-available-times">{(showTimes ? availableTimes : availableTimes.slice(0, 9))
      .map(item => <button className="quiet" key={item.start} aria-pressed={item.start === slot}
        onClick={() => { setSlot(item.start); setReview(undefined); setError(""); }}>{time.format(new Date(item.start))}</button>)}</div>
    {availableTimes.length > 9 && <button className="quiet" aria-expanded={showTimes} aria-controls="native-available-times"
      onClick={() => setShowTimes(!showTimes)}>{showTimes ? "Show fewer times" : `Show all ${availableTimes.length} times`}</button>}
    {error && <ErrorState message={error} />}
    {slot && !offer && <div className="booking-bar"><button disabled={!online || waiting} onClick={() => void pricing()}>
      {waiting ? "Checking price…" : `Review booking · ${minutes} min`}<ArrowRight size={17} aria-hidden />
    </button></div>}
    {offer && <div ref={checkout} className="checkout">
      <GuestCheckout key={offer.token} pricing={offer} selection={selection} venue={venue._id} online={online} next={next} />
    </div>}
  </>;
}

function GuestCheckout({ pricing, selection, venue, online, next }: {
  pricing: Quote; selection: Selection; venue: string; online: boolean; next: () => void;
}) {
  const [key] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge>();
  const [verified, setVerified] = useState(false);
  const [booking, setBooking] = useState<Booking>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const current = useData<{ email: string | null }>("/auth/identity");
  const hasIdentity = verified || !!current.data?.email;
  async function proceed() {
    setError("");
    setWorking(true);
    try {
      if (hasIdentity) setBooking(await api<Booking>(`/public/venues/${venue}/bookings`, {
        ...selection, name, request_key: key, quote: pricing.token,
      }));
      else if (challenge) {
        await api("/auth/verify", { email, purpose: "guest", challenge_id: challenge.challenge_id, code });
        setVerified(true);
      } else setChallenge(await api<Challenge>("/auth/challenge", { email, purpose: "guest" }));
    } catch (problem) { setError((problem as Error).message); }
    finally { setWorking(false); }
  }
  if (booking) return <section className="panel"><h2>{booking.status === "CONFIRMED" ? "Booking confirmed" : "Request sent"}</h2>
    <p>Booking reference <strong>{booking.reference}</strong></p>
    <button onClick={next}>My bookings</button>
    {Capacitor.isNativePlatform() && <button className="quiet" onClick={() => void Share.share({ text: `Sportiva reservation ${booking.reference}` })}>Share reference</button>}
  </section>;
  return <form className="panel checkout-form" onSubmit={event => { event.preventDefault(); void proceed(); }}>
    <h2>Complete your booking</h2><p><strong>{currency(pricing.pricing.total)}</strong> · Pay at the venue</p>
    <label>Contact name<input required minLength={2} autoComplete="name" value={name} onChange={event => setName(event.target.value)} /></label>
    {!hasIdentity && <label>Email<input required type="email" autoComplete="email" readOnly={!!challenge} value={email} onChange={event => setEmail(event.target.value)} /></label>}
    {!hasIdentity && challenge && <label>Verification code<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={code} onChange={event => setCode(event.target.value)} /></label>}
    {!hasIdentity && challenge?.development_code && <p>Development code {challenge.development_code}</p>}
    {error && <ErrorState message={error} />}
    <button disabled={!online || working}>{hasIdentity ? "Submit booking" : challenge ? "Verify email" : "Send code"}</button>
  </form>;
}

function BookingItem({ item, open, children }: { item: Booking; open?: () => void; children?: ReactNode }) {
  return <article className="panel mobile-record"><h2>{open ? <button className="record-open" onClick={open} aria-label={`View booking ${item.reference}`}>
    {item.venue_name}<ArrowUpRight size={18} aria-hidden /></button> : item.venue_name}</h2><p>{item.resource_name} · {item.reference}</p>
    <p>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: item.timezone }).format(new Date(item.start))}</p>
    <div className="record-footer"><strong>{currency(item.pricing.total)}</strong><p className="status">{item.status.toLowerCase().replaceAll("_", " ")}</p></div>{children}</article>;
}

function Pager({ page, hasMore, change }: { page: number; hasMore?: boolean; change: (page: number) => void }) {
  if (page === 1 && !hasMore) return null;
  return <div className="actions mobile-pager"><button className="quiet" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    <span>Page {page}</span><button className="quiet" disabled={!hasMore} onClick={() => change(page + 1)}>Next</button></div>;
}

type BookingDirectoryProps = { record: BookingRecord | null; open: (item: Booking) => void; close: () => void };
type Portal = "customer" | "owner" | "admin";

function BookingDirectory({ portal, tenant, record, open, close }: BookingDirectoryProps & { portal: Portal; tenant?: string }) {
  const [status, setStatus] = useState(portal === "owner" ? "PENDING" : "");
  const [query, setQuery] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [organization, setOrganization] = useState("");
  const [sort, setSort] = useState("latest");
  const [page, setPage] = useState(1);
  const [working, setWorking] = useState(false);
  const [warning, setWarning] = useState("");
  const dateError = !!(start && end && start > end);
  const params = new URLSearchParams({ status, q: query, sort, page: String(page), organization, ...(start ? { start } : {}), ...(end ? { end } : {}) });
  const bookings = useData<Page<Booking>>(dateError ? null : `/${portal}${tenant ? `/${tenant}` : ""}/bookings?${params}`);
  const organizations = useData<Page<Organization>>(portal === "admin" ? "/admin/tenants" : null);
  const path = record ? portal === "admin" ? `/admin/bookings/${record.tenant}/${record.id}` : `/${portal}/${record.tenant}/bookings/${record.id}` : null;
  const details = useData<Booking>(path);
  async function action(item: Booking, name: string) {
    setWarning("");
    setWorking(true);
    try {
      await api(`/owner/${item.tenant_id}/bookings/${item._id}/actions`, { action: name });
      bookings.retry();
      details.retry();
    } catch (error) { setWarning((error as Error).message); }
    finally { setWorking(false); }
  }
  const approvalActions = (item: Booking) => portal === "owner" && ["PENDING_APPROVAL", "HELD"].includes(item.status) &&
    <div className="actions"><button disabled={working} onClick={() => void action(item, "accept")}>Accept</button>
      <button className="quiet" disabled={working} onClick={() => void action(item, "reject")}>Reject</button></div>;
  if (record) return <>
    <button className="quiet" onClick={() => { setWarning(""); close(); }}><ArrowLeft size={17} /> Bookings</button>
    <h1>Booking details</h1>
    {details.pending && <p role="status">Loading booking…</p>}
    {(details.error || warning) && <ErrorState message={warning || details.error || ""} retry={details.retry} />}
    {details.data && <BookingItem item={details.data}><p>Payment · {details.data.payment_status.toLowerCase()}</p>
      <p>{details.data.pricing.minutes} min · {details.data.players} players</p>{approvalActions(details.data)}</BookingItem>}
  </>;
  return <>
    <h1>{portal === "customer" ? "My bookings" : "Bookings"}</h1>
    <label>Search bookings<input type="search" maxLength={80} placeholder="Reference or venue"
      value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
    <details className="panel mobile-filters"><summary>Booking filters</summary><div className="mobile-filter-grid">
      <label>Status<select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">All statuses</option><option value="PENDING">Awaiting approval</option>
        {["CONFIRMED", "COMPLETED", "CANCELLED", "REJECTED", "EXPIRED", "BLOCKED"].map(value =>
          <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>)}
      </select></label>
      <label>Sort by<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
        <option value="latest">Latest scheduled</option><option value="soonest">Earliest scheduled</option></select></label>
      <label>Start date<input type="date" value={start} onChange={event => { setStart(event.target.value); setPage(1); }} /></label>
      <label>End date<input type="date" value={end} onChange={event => { setEnd(event.target.value); setPage(1); }} /></label>
      {portal === "admin" && <label>Organization<select value={organization} onChange={event => { setOrganization(event.target.value); setPage(1); }}>
        <option value="">All organizations</option>{organizations.data?.items.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}
    </div></details>
    {dateError && <ErrorState message="Choose an end date on or after the start date." />}
    {bookings.pending && <p role="status">Loading bookings…</p>}
    {(bookings.error || warning) && <ErrorState message={warning || bookings.error || ""} retry={bookings.retry} />}
    {bookings.data?.items.length === 0 && <p>No matching bookings.</p>}
    {bookings.data?.items.map(item => <BookingItem item={item} key={item._id} open={() => open(item)}>{approvalActions(item)}</BookingItem>)}
    <Pager page={page} hasMore={bookings.data?.has_more} change={setPage} />
  </>;
}

function Account({ session, retry, enterOwner, enterAdmin }: { session?: Session; retry: () => void; enterOwner: () => void; enterAdmin: () => void }) {
  const [warning, setWarning] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(path: string, body: object) {
    setWarning("");
    setBusy(true);
    try { await api(path, body); retry(); }
    catch (error) { setWarning((error as Error).message); }
    finally { setBusy(false); }
  }
  return <><h1>{session ? "Account" : "Sign in"}</h1>
    {session ? <section className="panel"><h2>{session.name}</h2><p>{session.email}</p>
      {!!session.tenants.length && <button onClick={enterOwner}>Owner workspace</button>}
      {session.platform_access && <button onClick={enterAdmin}>Platform workspace</button>}
      <button className="quiet" disabled={busy} onClick={() => void submit("/auth/logout", {})}>Sign out</button>
    </section> : <form className="panel" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void submit("/auth/login", { email: fields.get("email"), password: fields.get("password") });
    }}>
      <label>Email address or demo username<input name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={busy}>Sign in</button>
    </form>}
    {warning && <ErrorState message={warning} />}</>;
}

function BusinessWorkspace({ session, platform = false, ...directory }: BookingDirectoryProps & { session: Session; platform?: boolean }) {
  const [tenant, setTenant] = useState(session.tenants[0]?._id);
  const [analytics, showAnalytics] = useState(false);
  return <>
    <div className="business-banner"><p>{platform ? "Platform administration" : session.tenants.find(item => item._id === tenant)?.name}</p>
      <div className="business-nav" role="group" aria-label="Business views">
        <button className="quiet" aria-pressed={!analytics} onClick={() => { directory.close(); showAnalytics(false); }}><Ticket size={17} /> Bookings</button>
        <button className="quiet" aria-pressed={analytics} onClick={() => { directory.close(); showAnalytics(true); }}><ChartNoAxesCombined size={17} /> Analytics</button>
      </div>
    </div>
    {!platform && session.tenants.length > 1 && <label>Organization<select value={tenant} onChange={event => { directory.close(); setTenant(event.target.value); }}>
      {session.tenants.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}
    {analytics ? <MobileAnalytics key={tenant ?? "platform"} tenant={platform ? undefined : tenant} /> :
      <BookingDirectory key={tenant ?? "platform"} {...directory} portal={platform ? "admin" : "owner"} tenant={platform ? undefined : tenant} />}
  </>;
}

type BookingMetric = "bookings" | "reserved" | "cancelled";
type FinanceMetric = "collected" | "refunded" | "net";
type Report = {
  timezone: string;
  current: Record<BookingMetric, number>;
  previous: Record<BookingMetric, number>;
  trend: (Record<BookingMetric, number> & { bucket: string })[];
  finance?: { current: Record<FinanceMetric, number>; previous: Record<FinanceMetric, number>;
    trend: (Record<FinanceMetric, number> & { bucket: string })[] };
};
const dayMs = 86_400_000;
const reportToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const dateOffset = (date: string, days: number) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
const bookingMetrics: [BookingMetric, string][] = [["bookings", "Booking requests"], ["reserved", "Confirmed"], ["cancelled", "Cancelled"]];
const financeMetrics: [FinanceMetric, string][] = [["collected", "Collected"], ["refunded", "Refunded"], ["net", "Net collections"]];

function MobileAnalytics({ tenant }: { tenant?: string }) {
  const [start, setStart] = useState(() => dateOffset(reportToday(), -29));
  const [end, setEnd] = useState(reportToday);
  const [interval, setInterval] = useState("day");
  const [sport, setSport] = useState("");
  const [venue, setVenue] = useState("");
  const [organization, setOrganization] = useState("");
  const [metric, setMetric] = useState<BookingMetric | FinanceMetric>("bookings");
  const [active, setActive] = useState("");
  const days = (Date.parse(end) - Date.parse(start)) / dayMs + 1;
  const limit = interval === "hour" ? 31 : interval === "day" ? 366 : 1830;
  const valid = days >= 1 && days <= limit;
  const base = tenant ? `/owner/${tenant}` : "/admin";
  const params = new URLSearchParams({ start, end, interval, sport, venue, organization });
  const report = useData<Report>(valid ? `${base}/analytics?${params}` : null);
  const sports = useData<Sport[]>("/public/sports");
  const organizations = useData<Page<Organization>>(tenant ? null : "/admin/tenants");
  const venues = useData<Page<Venue>>(tenant ? `${base}/venues` : `/admin/venues?organization=${encodeURIComponent(organization)}`);
  const finance = report.data?.finance;
  const showMoney = !!finance && (metric === "collected" || metric === "refunded" || metric === "net");
  const formatter = showMoney ? currency : (value: number) => value.toLocaleString("en-IN");
  const rows = showMoney ? finance.trend.map(row => ({ bucket: row.bucket, value: row[metric] })) :
    report.data?.trend.map(row => ({ bucket: row.bucket, value: row[metric as BookingMetric] ?? row.bookings })) ?? [];
  const selected = rows.find(row => row.bucket === active) ?? [...rows].reverse().find(row => row.value !== 0) ?? rows.at(-1);
  const max = Math.max(1, ...rows.map(row => Math.abs(row.value)));
  const formatBucket = (bucket: string) => new Intl.DateTimeFormat("en-IN", {
    timeZone: report.data?.timezone,
    ...(interval === "month" ? { year: "numeric", month: "short" } : interval === "hour" ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }),
  }).format(new Date(bucket));
  return <>
    <h1>Analytics</h1>
    <section className="panel mobile-filter-grid" aria-label="Analytics filters">
      <label>Start date<input type="date" value={start} onChange={event => setStart(event.target.value)} /></label>
      <label>End date<input type="date" value={end} onChange={event => setEnd(event.target.value)} /></label>
      <label>Group by<select value={interval} onChange={event => {
        setInterval(event.target.value);
        if (event.target.value === "hour" && end && days > 7) setStart(end);
      }}><option value="hour">Hourly</option><option value="day">Daily</option><option value="month">Monthly</option></select></label>
      <label>Sport<select value={sport} onChange={event => setSport(event.target.value)}><option value="">All sports</option>
        {sports.data?.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select></label>
      {!tenant && <label>Organization<select value={organization} onChange={event => { setOrganization(event.target.value); setVenue(""); }}><option value="">All organizations</option>
        {organizations.data?.items.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}
      {!!venues.data?.items.length && <label>Venue<select value={venue} onChange={event => setVenue(event.target.value)}><option value="">All venues</option>
        {venues.data.items.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}
    </section>
    {!valid && <ErrorState message={`Choose a date range of 1 to ${limit} days.`} />}
    {report.pending && <p role="status">Calculating analytics…</p>}
    {report.error && <ErrorState message={report.error} retry={report.retry} />}
    {report.data && <><div className="mobile-metrics">
      {bookingMetrics.map(([key, label]) => <button key={key} className="panel metric-tile" aria-pressed={metric === key} onClick={() => setMetric(key)}>
        <span>{label}</span><strong>{report.data?.current[key]}</strong><small>{report.data?.previous[key]} prior period</small>
      </button>)}
      {finance && financeMetrics.map(([key, label]) => <button key={key} className="panel metric-tile" aria-pressed={metric === key} onClick={() => setMetric(key)}>
        <span>{label}</span><strong>{currency(finance.current[key])}</strong><small>{currency(finance.previous[key])} prior period</small>
      </button>)}
    </div>
    <section className="panel"><h2>{[...bookingMetrics, ...financeMetrics].find(([key]) => key === metric)?.[1]} over time</h2>
      <p>{showMoney ? "At-venue transactions by recording time" : "By scheduled booking time"}</p>
      {rows.some(row => row.value !== 0) && selected ? <>
        <p aria-live="polite"><strong>{formatter(selected.value)}</strong> · {formatBucket(selected.bucket)}</p>
        <div className="mobile-trend" role="region" tabIndex={0} aria-label="Analytics trend">
          {rows.map(row => <button key={row.bucket} aria-label={`${formatBucket(row.bucket)} ${formatter(row.value)}`}
            aria-pressed={row.bucket === selected.bucket} onClick={() => setActive(row.bucket)}>
            <span data-negative={row.value < 0 || undefined} style={{ height: `${Math.max(2, Math.abs(row.value) / max * 100)}%` }} />
          </button>)}
        </div>
      </> : <p>No activity for this metric in the selected period.</p>}
    </section></>}
  </>;
}
createRoot(document.getElementById("root")!).render(<App />);
