"use client";

import { Menu, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ChoiceField } from "./choice-field";

type Entry = { href: string; label: string; icon: LucideIcon };

export function WorkspaceNav({ label, current, items }: { label: string; current: string; items: Entry[] }) {
  const router = useRouter();
  return <>
    <nav className="panel dash-nav" aria-label={label}>
      <div className="dash-nav-heading"><span className="dash-nav-mark"><Menu size={17} aria-hidden /></span><span>{label}</span></div>
      {items.map(({ href, label: item, icon: Icon }) => <Link key={href} href={href} aria-current={href === current ? "page" : undefined}>
        <Icon size={17} aria-hidden />{item}
      </Link>)}
    </nav>
    <ChoiceField label={label} value={current} hideLabel className="workspace-picker"
      icon={<Menu size={18} aria-hidden />} options={items.map(item => ({ value: item.href, label: item.label }))}
      onChange={href => router.push(href)} />
  </>;
}

export function WorkspaceHero({ title, context, icon: Icon, children }: {
  title: string; context: string; icon: LucideIcon; children?: ReactNode;
}) {
  return <header className="workspace-hero">
    <div className="workspace-hero-main">
      <div className="workspace-context"><Icon size={16} aria-hidden />{context}</div>
      <h1 className="page-title">{title}</h1>
    </div>
    {children && <div className="workspace-actions">{children}</div>}
  </header>;
}
