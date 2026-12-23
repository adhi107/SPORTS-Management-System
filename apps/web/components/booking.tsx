"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, CreditCard, MapPin, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, dateAt, money, send, timeAt, type Booking, type Challenge, type Page, type Quote, type Resource, type Selection, type Slot, type Venue } from "@/lib/api";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";
import { useSession } from "./chrome";

function daysIn(timeZone: string, offset: number) {
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return Array.from({ length: 7 }, (_, position) => {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset + position);
    return { value: date.toISOString().slice(0, 10), day: date.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
      number: date.getUTCDate(), month: date.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }) };
  });
}

export function BookingExperience({ venueId }: { venueId: string }) {
  const venue = useQuery({ queryKey: ["venue", venueId], queryFn: () => api<Venue>(`/public/venues/${venueId}`) });
  if (venue.isPending) return <div className="shell work-page" role="status"><div className="venue-skeleton" />Loading venue…</div>;
  if (venue.isError) return <div className="shell work-page empty-state"><h1>Venue unavailable</h1>
    <p>{venue.error.message}</p><Button asChild><Link href="/explore">Browse venues</Link></Button></div>;
  return <VenueBooking venue={venue.data} />;
}

function VenueBooking({ venue }: { venue: Venue }) {
  const client = useQueryClient();
  const resources = venue.resources ?? [];
  const [resourceId, setResourceId] = useState(resources[0]?._id ?? "");
  const resource = resources.find(item => item._id === resourceId);
  const [sport, setSport] = useState(resource?.sports[0] ?? "");
  const [minutes, setMinutes] = useState(resource?.min_minutes === 30 ? 60 : resource?.min_minutes ?? 60);
  const [players, setPlayers] = useState(1);
  const [offset, setOffset] = useState(0);
  const dates = daysIn(venue.timezone, offset);
  const [day, setDay] = useState(dates[0].value);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [showAllTimes, setShowAllTimes] = useState(false);
  const [review, setReview] = useState<{ quote: Quote; selection: Selection } | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  const selection: Selection | null = selected ? { resource_id: resourceId, sport, start: selected.start, minutes, players } : null;
  const quote = selection && review && JSON.stringify(review.selection) === JSON.stringify(selection) ? review.quote : null;

  const slots = useQuery({
    queryKey: ["availability", venue._id, day, resourceId, sport, minutes, players],
    enabled: !!resource,
    refetchInterval: 15_000,
    queryFn: () => api<Page<Slot>>(`/public/venues/${venue._id}/availability?${new URLSearchParams({
      date: day, resource_id: resourceId, sport, minutes: String(minutes), players: String(players),
    })}`),
  });
  useEffect(() => {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/api/v1/public/venues/${venue._id}/events`);
    socket.onmessage = () => { void client.invalidateQueries({ queryKey: ["availability", venue._id] }); };
    return () => socket.close();
  }, [client, venue._id]);

  const pricing = useMutation({
    mutationFn: (details: Selection) => send<Quote>(`/public/venues/${venue._id}/quotes`, details),
    onSuccess: (value, details) => setReview({ quote: value, selection: details }),
    onError: () => { void client.invalidateQueries({ queryKey: ["availability", venue._id] }); },
  });
  const availableTimes = slots.data?.items ?? [];
  const visibleTimes = showAllTimes ? availableTimes : availableTimes.slice(0, 9);
  function resetSelection() { setSelected(null); setShowAllTimes(false); setReview(null); pricing.reset(); }
  function reviewBooking(details: Selection) {
    const revealCheckout = () => {
      if (window.matchMedia("(max-width: 660px)").matches) {
        document.getElementById("checkout")?.scrollIntoView({ block: "start" });
      }
    };
    pricing.mutate(details, { onSuccess: revealCheckout, onError: revealCheckout });
  }
  function changeResource(next: string) {
    const value = resources.find(item => item._id === next);
    if (!value) return;
    setResourceId(next);
    if (!value.sports.includes(sport)) setSport(value.sports[0]);
    setMinutes(Math.min(Math.max(minutes, value.min_minutes), value.max_minutes));
    setPlayers(Math.min(players, value.capacity));
    resetSelection();
  }
  if (booking) return <BookingSuccess booking={booking} />;

  return <div className="shell work-page venue-page">
    <Link href="/explore" className="back-link"><ArrowLeft size={16} /> Explore venues</Link>
    <section className="venue-hero">
      {venue.image && <Image src={venue.image} fill alt="" sizes="100vw" preload />}
      <div className="venue-hero-shade" />
      <div><span className="venue-type">{venue.indoors ? "Indoor" : "Outdoor"}</span>
        <h1>{venue.name}</h1><p><MapPin size={18} />{venue.address}</p></div>
    </section>
    {venue.development && <p className="demo-caption">Development venue · illustrative photography</p>}
    <div className="booking-layout">
      <div className="booking-main">
        <section><h2>About the venue</h2><p>{venue.description}</p>
          <div className="amenities">{venue.amenities.map(item => <span key={item}><Check size={15} />{item}</span>)}</div>
        </section>
        <section id="availability" className="panel slot-panel">
          <div className="section-heading"><div><h2>Pick a time</h2><p>Times shown in {venue.timezone.replaceAll("_", " ")}.</p></div><CalendarDays size={25} /></div>
          {resources.length === 0 ? <div className="empty-state"><h3>No courts available</h3><p>Try another venue.</p></div> : <>
            <div className="form-grid">
              <ChoiceField label="Court or turf" value={resourceId} onChange={changeResource}
                options={resources.map(item => ({ value: item._id, label: item.name }))} />
              <ChoiceField label="Sport" value={sport} onChange={value => { setSport(value); resetSelection(); }}
                options={(resource?.sports ?? []).map(item => ({ value: item, label: item.replaceAll("-", " ") }))} />
              <ChoiceField label="Duration" value={String(minutes)} onChange={value => { setMinutes(+value); resetSelection(); }}
                options={resource ? Array.from({ length: (resource.max_minutes - resource.min_minutes) / 15 + 1 }, (_, index) => {
                  const duration = resource.min_minutes + index * 15;
                  return { value: String(duration), label: `${duration} minutes` };
                }) : []} />
              <label>Players<input type="number" min={1} max={Math.min(resource?.capacity ?? 1, 40)} value={players}
                onChange={event => { setPlayers(Math.max(1, Math.min(+event.target.value, resource?.capacity ?? 1, 40))); resetSelection(); }} /></label>
            </div>
            <div className="date-heading"><strong>Choose a date</strong><div>
              <Button variant="outline" size="icon" aria-label="Previous week" disabled={offset === 0}
                onClick={() => { setOffset(offset - 7); setDay(daysIn(venue.timezone, offset - 7)[0].value); resetSelection(); }}><ChevronLeft size={17} /></Button>
              <Button variant="outline" size="icon" aria-label="Next week" disabled={offset >= 28}
                onClick={() => { setOffset(offset + 7); setDay(daysIn(venue.timezone, offset + 7)[0].value); resetSelection(); }}><ChevronRight size={17} /></Button>
            </div></div>
            <div className="date-strip">{dates.map(item => <button aria-pressed={item.value === day}
              aria-label={`${item.day}, ${item.number} ${item.month}`} key={item.value}
              onClick={() => { setDay(item.value); resetSelection(); }}><span>{item.day}</span><strong>{item.number}</strong><span>{item.month}</span></button>)}</div>
            <h3>Available start times</h3>
            {slots.isPending && <p role="status">Checking availability…</p>}
            {slots.isError && <p role="alert">{slots.error.message} <button className="text-button" onClick={() => void slots.refetch()}>Try again</button></p>}
            {slots.data?.items.length === 0 && <p>No slots for this date. Try another date or court.</p>}
            <div id="available-times" className="slot-grid">{visibleTimes.map(slot => <button key={slot.start} aria-pressed={selected?.start === slot.start}
              onClick={() => { setSelected(slot); setReview(null); pricing.reset(); }}>{timeAt(slot.start, venue.timezone)}</button>)}</div>
            {availableTimes.length > 9 &&
              <button type="button" className="text-button slot-toggle" aria-expanded={showAllTimes} aria-controls="available-times"
                onClick={() => setShowAllTimes(!showAllTimes)}>
                {showAllTimes ? "Show fewer times" : `Show all ${availableTimes.length} times`}
              </button>}
          </>}
        </section>
      </div>
      <aside id="checkout" className="panel booking-summary">
        <h2>{quote ? "Complete your booking" : "Your booking"}</h2>
        {!selection || !resource ? <p>Choose a court, date, and time to see the price.</p> : <>
          <dl className="summary-lines"><div><dt>Court</dt><dd>{resource.name}</dd></div>
            <div><dt>Date</dt><dd>{dateAt(selection.start, venue.timezone)}</dd></div>
            <div><dt>Time</dt><dd>{timeAt(selection.start, venue.timezone)} · {minutes} min</dd></div>
            <div><dt>{quote ? "Total" : "Estimated total"}</dt><dd>{money(quote?.pricing.total ?? selected!.price)}</dd></div>
          </dl>
          {resource.mode !== "instant" && <p className="notice">The venue must approve your request before your booking is confirmed.</p>}
          {pricing.error && <p role="alert" className="form-error">{pricing.error.message}</p>}
          {quote ? <Checkout venueId={venue._id} resource={resource} selection={selection} quote={quote}
            refresh={() => pricing.mutate(selection)} onBooked={result => {
              setBooking(result);
              void client.invalidateQueries({ queryKey: ["availability", venue._id] });
              void client.invalidateQueries({ queryKey: ["customer-bookings"] });
            }} /> :
            <div className="booking-review">
              <Button className="booking-review-button" onClick={() => reviewBooking(selection)} disabled={pricing.isPending}>
                <span>{pricing.isPending ? "Checking price…" : "Review and book"}</span>
                <strong className="booking-review-price" aria-hidden>{money(selected!.price)}</strong>
                <ArrowRight size={17} aria-hidden />
              </Button>
            </div>}
        </>}
      </aside>
    </div>
  </div>;
}

function Checkout({ venueId, resource, selection, quote, onBooked, refresh }: {
  venueId: string; resource: Resource; selection: Selection; quote: Quote; onBooked: (booking: Booking) => void; refresh: () => void;
}) {
  const session = useSession();
  const [email, setEmail] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [requestKey] = useState(() => crypto.randomUUID());
  const identity = useQuery({ queryKey: ["identity"], queryFn: () => api<{ email: string | null }>("/auth/identity") });
  const verified = session.data?.email || verifiedEmail || identity.data?.email;
  const contact = name ?? session.data?.name ?? "";
  const challengeRequest = useMutation({ mutationFn: () => send<Challenge>("/auth/challenge", { email, purpose: "guest" }),
    onSuccess: result => setChallenge(result) });
  const verify = useMutation({ mutationFn: () => send<{ email: string }>("/auth/verify", {
    email, code, challenge_id: challenge?.challenge_id, purpose: "guest",
  }), onSuccess: result => setVerifiedEmail(result.email) });
  const booking = useMutation({ mutationFn: () => send<Booking>(`/public/venues/${venueId}/bookings`, {
    ...selection, name: contact, request_key: requestKey, quote: quote.token,
  }), onSuccess: onBooked });

  const error = booking.error ?? verify.error ?? challengeRequest.error;
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verified) booking.mutate();
    else if (challenge) verify.mutate();
    else challengeRequest.mutate();
  }
  return <form className="checkout-form" onSubmit={onSubmit}>
    <label>Booking contact<input required minLength={2} autoComplete="name" value={contact}
      onChange={event => setName(event.target.value)} placeholder="Full name" /></label>
    {verified ? <p className="verified-email"><ShieldCheck size={17} />{verified}</p> :
      <label>Email address<input required type="email" autoComplete="email" value={email} readOnly={!!challenge}
        onChange={event => setEmail(event.target.value)} placeholder="you@example.com" /></label>}
    {!verified && challenge && <>
      <label>Verification code<input required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code"
        value={code} onChange={event => setCode(event.target.value)} placeholder="6-digit code" /></label>
      {challenge.development_code && <p className="notice">Development verification code <strong>{challenge.development_code}</strong></p>}
      <button type="button" className="text-button" onClick={() => { setChallenge(null); verify.reset(); }}>Change email or resend</button>
    </>}
    {verified && <p className="checkout-method"><CreditCard size={18} /> Pay at the venue</p>}
    {error && <p role="alert" className="form-error">{error.message}</p>}
    {error instanceof ApiError && error.code === "QUOTE_CHANGED" && <Button type="button" variant="outline"
      onClick={() => { booking.reset(); refresh(); }}>Refresh pricing</Button>}
    <Button disabled={booking.isPending || verify.isPending || challengeRequest.isPending}>
      {booking.isPending || verify.isPending || challengeRequest.isPending ? "Please wait…" :
        verified ? resource.mode === "instant" ? "Confirm booking" : "Request booking" : challenge ? "Verify email" : "Send verification code"}
      <ArrowRight size={17} />
    </Button>
  </form>;
}

function BookingSuccess({ booking }: { booking: Booking }) {
  const confirmed = booking.status === "CONFIRMED";
  return <div className="shell work-page success-page">
    <motion.div className="panel success-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <span className="success-indicator">{confirmed ? <Check size={33} /> : <Clock3 size={30} />}</span>
      <h1>{confirmed ? "You’re booked" : "Request sent"}</h1>
      <p>{confirmed ? "Your reservation is confirmed. Pay at the venue." : "The venue will review your request. Check My bookings for updates."}</p>
      <dl className="summary-lines"><div><dt>Reference</dt><dd>{booking.reference}</dd></div>
        <div><dt>Venue</dt><dd>{booking.venue_name}</dd></div>
        <div><dt>When</dt><dd>{dateAt(booking.start, booking.timezone)} · {timeAt(booking.start, booking.timezone)}</dd></div>
        <div><dt>Total</dt><dd>{money(booking.pricing.total)}</dd></div></dl>
      <div className="action-row"><Button asChild><Link href="/customer/bookings">My bookings <ArrowRight size={17} /></Link></Button>
        <Button variant="outline" asChild><Link href="/explore">Explore venues</Link></Button></div>
    </motion.div>
  </div>;
}
