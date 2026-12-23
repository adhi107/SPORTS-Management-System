"use client";

import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, CalendarCheck, ChevronRight, CircleDot,
  Dumbbell, Goal, Grid2X2, MapPin, Search, ShieldCheck, Waves, Zap,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ComponentType } from "react";
import { useDeferredValue, useState } from "react";
import { api, money, type Page, type Sport, type Venue } from "@/lib/api";
import { useMarketplace } from "@/lib/store";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";
import { useBrand } from "./chrome";

function Racquet({ size = 25 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
    <ellipse cx="14.2" cy="8.6" rx="5.3" ry="7.1" transform="rotate(38 14.2 8.6)" />
    <path d="m10 14-5.8 7m8-8 5.5-6.8m-6.5.2 5.6 4.4" />
  </svg>;
}
function Cricket({ size = 25 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
    <path d="m9 15 2.5 2.5M4 20.5l4.8-5 7.4-12a1.6 1.6 0 0 1 2.4-.4l1.7 1.6a1.6 1.6 0 0 1 .1 2.1l-8.8 10.5-4.8 4.3" /><circle cx="17.5" cy="18" r="2.2" />
  </svg>;
}

export const sportIcons: Record<string, ComponentType<{ size?: number }>> = {
  all: Grid2X2, cricket: Cricket, badminton: Racquet, football: Goal, tennis: CircleDot,
  pickleball: Racquet, basketball: CircleDot, swimming: Waves, fitness: Dumbbell,
};
const featuredSports = ["cricket", "badminton", "football", "tennis", "pickleball", "basketball", "swimming"];
const labelSport = (sport: string) => sport.replaceAll("-", " ").replace(/\b\w/g, character => character.toUpperCase());

function Hero() {
  const brand = useBrand();
  const tagline = brand.data?.tagline;
  const customTagline = tagline && tagline !== "Your Game. Your Time. Your Arena.";
  return <section className="hero" aria-labelledby="hero-title">
    <Image className="hero-photo" src="/images/arena-hero.webp" alt="" fill preload sizes="100vw" />
    <div className="hero-shade" />
    <div className="hero-content">
      <div className="hero-label"><span /> LIVE VENUE AVAILABILITY</div>
      <h1 id="hero-title">{customTagline ? tagline : <>Your game.<br /><span>Your arena.</span></>}</h1>
      <p>Discover exceptional courts, turfs, and arenas near you. Your next game is a few taps away.</p>
      <div className="hero-actions">
        <Button variant="lime" size="large" asChild><Link href="#venues"><CalendarCheck size={19} />Book a slot<ArrowUpRight size={17} /></Link></Button>
        <Button variant="quiet" size="large" asChild><Link href="/explore">Explore venues <ArrowRight size={18} /></Link></Button>
      </div>
    </div>
    <a href="#sports" className="hero-scroll" aria-label="Browse sports"><ArrowDown size={18} /></a>
  </section>;
}

function SportPicker({ sports, active, onSelect }: { sports: Sport[]; active: string; onSelect?: (sport: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? sports : featuredSports.flatMap(slug => sports.filter(sport => sport.slug === slug));
  const options = [{ slug: "", name: "All sports" }, ...shown];
  return <section id="sports" className="sports-section" aria-labelledby="sports-title">
    <div className="section-heading sports-heading">
      <div><h2 id="sports-title">Find your sport</h2><p>Pick a sport to see where you can play.</p></div>
      {sports.length > featuredSports.length &&
        <button className="text-button" aria-expanded={expanded} aria-controls="sport-filters" onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : "View all sports"} <ChevronRight size={17} />
        </button>}
    </div>
    <div id="sport-filters" className={`sport-row ${expanded ? "sport-row-expanded" : ""}`} role="group" aria-label={onSelect ? "Filter by sport" : "Browse venues by sport"}>
      {options.map(sport => {
        const Icon = sportIcons[sport.slug || "all"] ?? Zap;
        const className = `sport-button sport-${sport.slug || "all"}`;
        const content = <><span className="sport-icon"><Icon size={24} aria-hidden /></span><span>{sport.name}</span></>;
        return onSelect ? <button key={sport.slug} className={className}
          aria-pressed={active === sport.slug} onClick={() => onSelect(sport.slug)}>{content}</button> :
          <Link key={sport.slug} className={className} href={sport.slug ? `/explore?sport=${encodeURIComponent(sport.slug)}#venues` : "/explore#venues"}>{content}</Link>;
      })}
    </div>
  </section>;
}

function VenueCard({ venue, index }: { venue: Venue; index: number }) {
  const reduced = useReducedMotion();
  return <motion.article className="venue-card" initial={reduced ? false : { opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: Math.min(index, 6) * 0.035 }}>
    <Link className="venue-link" href={`/venues/${venue._id}`}>
      <div className="venue-photo">
        {venue.image && <Image alt="" src={venue.image} fill sizes="(max-width: 599px) 100vw, (max-width: 979px) 50vw, 33vw" />}
        <span className="venue-type">{venue.indoors ? "Indoor" : "Outdoor"}</span>
      </div>
      <div className="venue-info">
        <div className="venue-sports">{venue.sports.map(labelSport).join(" · ")}</div>
        <h3>{venue.name}</h3>
        <p className="venue-location"><MapPin size={14} />{venue.area}, {venue.city}</p>
        <div className="venue-price"><span>From <strong>{money(venue.price_from)}</strong><span> / hr</span></span>
          <span className="venue-arrow"><ArrowUpRight size={17} /></span></div>
      </div>
    </Link>
  </motion.article>;
}

export function Marketplace({ explore = false, initialSport = "" }: { explore?: boolean; initialSport?: string }) {
  const { city, setCity } = useMarketplace();
  const [sport, setSport] = useState(initialSport);
  const [pagination, setPagination] = useState({ page: 1, city });
  const page = pagination.city === city ? pagination.page : 1;
  const setPage = (page: number) => setPagination({ page, city });
  const [area, setArea] = useState("");
  const query = useDeferredValue(area);
  const [outdoor, setOutdoor] = useState("");
  const [sort, setSort] = useState("featured");
  const [maxRate, setMaxRate] = useState("");
  const sports = useQuery({ queryKey: ["sports"], queryFn: () => api<Sport[]>("/public/sports") });
  const venues = useQuery({
    queryKey: ["venues", sport, city, page, explore, query, outdoor, sort, maxRate],
    queryFn: () => api<Page<Venue>>(`/public/venues?${new URLSearchParams({
      sport, city, q: query, type: outdoor, sort, page: String(page), limit: explore ? "24" : "6",
      ...(maxRate ? { max_rate: maxRate } : {}),
    })}`),
  });
  const result = venues.data?.items;
  const filtered = !!(city || sport || area || outdoor || maxRate || sort !== "featured");
  function clear() {
    setArea(""); setCity(""); setSport(""); setOutdoor(""); setSort("featured"); setMaxRate(""); setPagination({ page: 1, city: "" });
  }
  return <div className="shell market">
    {explore ? <section className="explore-intro"><Link href="/" className="back-link"><ArrowLeft size={16} /> Home</Link>
      <h1>Explore venues</h1><p>Find your next court, turf, or arena.</p></section> : <Hero />}
    <SportPicker sports={sports.data ?? []} active={sport} onSelect={explore ? value => { setSport(value); setPage(1); } : undefined} />
    <section id="venues" className="venues-section" aria-labelledby="venues-title">
      <div className="section-heading">
        <div><h2 id="venues-title">{explore ? "Available venues" : "Featured venues"}</h2>
          <p>{city ? `Explore places to play in ${city}.` : "Discover courts, turfs, and arenas for your next game."}</p></div>
        {!explore && <Link href="/explore" className="text-button">All venues <ArrowRight size={17} /></Link>}
      </div>
      {explore && <div className="venue-filters">
        <label className="search-input"><Search size={17} aria-hidden /><input type="search" aria-label="Search venue or area" placeholder="Search venue or area" maxLength={80}
          value={area} onChange={event => { setArea(event.target.value); setPage(1); }} /></label>
        <ChoiceField label="Venue type" value={outdoor} onChange={value => { setOutdoor(value); setPage(1); }} hideLabel options={[
          { value: "", label: "Indoor or outdoor" }, { value: "indoor", label: "Indoor" }, { value: "outdoor", label: "Outdoor" },
        ]} />
        <ChoiceField label="Hourly budget" value={maxRate} onChange={value => { setMaxRate(value); setPage(1); }} hideLabel options={[
          { value: "", label: "Any budget" }, ...[500, 1000, 1500, 2000].map(amount => ({ value: String(amount * 100), label: `Up to ${money(amount * 100)} / hr` })),
        ]} />
        <ChoiceField label="Sort venues" value={sort} onChange={value => { setSort(value); setPage(1); }} hideLabel options={[
          { value: "featured", label: "Featured first" }, { value: "price_low", label: "Price: low to high" }, { value: "price_high", label: "Price: high to low" },
        ]} />
        {filtered && <button type="button" className="text-button" onClick={clear}>Clear filters</button>}
      </div>}
      {venues.isPending && <div className="venue-grid" role="status" aria-label="Loading venues">
        {[0, 1, 2].map(item => <div className="venue-skeleton" key={item} />)}</div>}
      {venues.isError && <div className="empty-state"><Search size={28} /><h3>Venues are currently unavailable</h3>
        <p>Check your connection and try again.</p><Button variant="outline" onClick={() => void venues.refetch()}>Try again</Button></div>}
      {result?.length === 0 && <div className="empty-state"><Search size={28} /><h3>No venues match</h3>
        <p>Try another city, sport, venue type, or budget.</p>{!explore && <Button variant="outline" onClick={clear}>Clear filters</Button>}</div>}
      {!!result?.length && <div className="venue-grid">{result.map((venue, index) =>
        <VenueCard key={venue._id} venue={venue} index={index} />)}</div>}
      {explore && (page > 1 || venues.data?.has_more) && <div className="pager">
        <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
        <span>Page {page}</span><Button variant="outline" disabled={!venues.data?.has_more} onClick={() => setPage(page + 1)}>Next</Button>
      </div>}
    </section>
    {!explore && <section className="market-benefits" aria-label="Booking information">
      <div><span><Zap size={22} /></span><div><h3>Live availability</h3><p>See the times you can actually book.</p></div></div>
      <div><span><CalendarCheck size={22} /></span><div><h3>Book as a guest</h3><p>Reserve with a verified email address.</p></div></div>
      <div><span><ShieldCheck size={22} /></span><div><h3>Clear pricing</h3><p>Review your total before you reserve.</p></div></div>
    </section>}
  </div>;
}
