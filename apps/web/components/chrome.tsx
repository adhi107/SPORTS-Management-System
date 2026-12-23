"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Compass, House, MapPin, Menu, Trophy, UserRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Branding, type Session } from "@/lib/api";
import { useMarketplace } from "@/lib/store";
import { Button } from "./button";
import { ChoiceField } from "./choice-field";

export function useBrand() {
  return useQuery({ queryKey: ["branding"], queryFn: () => api<Branding>("/public/branding") });
}

export function useSession() {
  return useQuery({ queryKey: ["session"], queryFn: () => api<Session>("/auth/me") });
}

export function Brand({ inverted = false }: { inverted?: boolean }) {
  const brand = useBrand();
  return <Link href="/" className={`brand ${inverted ? "brand-inverted" : ""}`} aria-label={`${brand.data?.name ?? "Sportiva"} home`}>
    <span className="brand-symbol"><Trophy size={18} strokeWidth={2.5} aria-hidden /></span>
    <span className="brand-name">{brand.data?.name ?? "Sportiva"}<span className="brand-period">.</span></span>
  </Link>;
}

function LocationControl() {
  const { city, setCity } = useMarketplace();
  const locations = useQuery({ queryKey: ["locations"], queryFn: () => api<string[]>("/public/locations") });
  return <ChoiceField label="City" value={city} onChange={setCity} hideLabel className="location-control"
    icon={<MapPin size={16} aria-hidden />}
    options={[{ value: "", label: "All cities" }, ...(locations.data ?? []).map(location => ({ value: location, label: location }))]} />;
}

const links = [{ label: "Explore", href: "/explore" }, { label: "My bookings", href: "/customer/bookings" }];

function accountPath(session?: Session) {
  if (session?.platform_access) return "/admin/dashboard";
  if (session?.tenants.length) return "/owner/dashboard";
  return session ? "/customer/profile" : "/login";
}

export function Header() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const session = useSession();
  const account = accountPath(session.data);
  const workspace = pathname.startsWith("/owner") || pathname.startsWith("/admin");
  const showLocation = pathname === "/" || pathname === "/explore";
  const hasWorkspace = Boolean(session.data?.platform_access || session.data?.tenants.length);
  const navigation = hasWorkspace ? [...links, { label: "Dashboard", href: account }] : links;
  const profile = session.data ? "/customer/profile" : "/login";
  const active = (href: string) =>
    pathname === href || (href === "/explore" && pathname === "/") || (hasWorkspace && href === account && workspace);
  return <header className="header">
    <div className="shell header-inner">
      <Brand />
      <nav aria-label="Main navigation" className="desktop-nav">
        {navigation.map(link => <Link className={active(link.href) ? "nav-active" : undefined}
          key={link.href} href={link.href} aria-current={active(link.href) ? "page" : undefined}>{link.label}</Link>)}
      </nav>
      <div className="header-actions">
        {showLocation && <LocationControl />}
        <Button variant="outline" size="small" asChild className="header-account">
          <Link href={profile} aria-label={session.data ? `${session.data.name} account` : undefined}>
            <UserRound size={15} />{session.data ? session.data.name.split(" ")[0] : "Sign in"}
          </Link>
        </Button>
        <Button variant="outline" size="icon" className="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</Button>
      </div>
    </div>
    {open && <nav className="mobile-drawer shell" aria-label="Mobile menu">
      {[...navigation, { href: profile, label: session.data ? "Account" : "Sign in" }].map(link =>
        <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>{link.label}<ArrowUpRight size={16} /></Link>)}
    </nav>}
  </header>;
}

export function Footer() {
  const brand = useBrand();
  return <footer className="footer"><div className="shell footer-inner">
    <div><Brand inverted /><p>{brand.data?.tagline ?? "Your Game. Your Time. Your Arena."}</p></div>
    <nav aria-label="Footer navigation">
      <Link href="/explore">Explore venues</Link><Link href="/owner/dashboard">Venue owners <ArrowUpRight size={14} /></Link>
    </nav>
  </div></footer>;
}

export function MobileNav() {
  const path = usePathname();
  const session = useSession();
  const nav = [
    { href: "/", label: "Home", icon: House }, { href: "/explore", label: "Explore", icon: Compass },
    { href: "/customer/bookings", label: "Bookings", icon: CalendarDays },
    { href: accountPath(session.data), label: session.data?.tenants.length || session.data?.platform_access ? "Dashboard" : "Account", icon: UserRound },
  ];
  return <nav className="bottom-nav" aria-label="Quick navigation">
    {nav.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
      <Icon size={20} /><span>{label}</span>
    </Link>)}
  </nav>;
}

export function Chrome({ children }: { children: ReactNode }) {
  const brand = useBrand();
  useEffect(() => {
    if (brand.data?.primary) document.documentElement.style.setProperty("--brand", brand.data.primary);
  }, [brand.data?.primary]);
  return <><a href="#main" className="skip">Skip to content</a><Header /><main id="main">{children}</main><Footer /><MobileNav /></>;
}
