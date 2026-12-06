"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { InboxIcon, RunIcon, PromoCheckIcon, ConnectIcon, TranslateIcon, ChangesIcon, EvidenceIcon, FindingsIcon, FixIcon, HowIcon, Mark, OrdersIcon, PanelIcon, SafePriceIcon, SearchIcon, SwitcherIcon, type IconComponent } from "./icons";
import { useCheck } from "./check-state";
import { Button, cx, DemoPill, Kbd, toneDot, Tooltip } from "./ui";
import { seller } from "@/lib/mock/workspace";
import { formatCount, formatRp } from "@/lib/format";

type NavItem = { href: string; label: string; icon: IconComponent; count?: "leaks"; ai?: boolean };

// Flat destinations grouped by the moment the seller is in; every row is one click away.
const sections: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Inbox", icon: InboxIcon }] },
  {
    label: "Before you publish",
    items: [
      { href: "/check", label: "Promo check", icon: PromoCheckIcon, ai: true },
      { href: "/changes", label: "Fee changes", icon: ChangesIcon, ai: true },
    ],
  },
  {
    label: "Audit",
    items: [
      { href: "/run", label: "Agent run", icon: RunIcon },
      { href: "/audit", label: "Leaks", icon: FindingsIcon, count: "leaks" },
      { href: "/audit/orders", label: "Past orders", icon: OrdersIcon },
      { href: "/audit/fix", label: "Fixes", icon: FixIcon },
      { href: "/audit/prices", label: "Safe prices", icon: SafePriceIcon },
      { href: "/audit/evidence", label: "Evidence", icon: EvidenceIcon },
    ],
  },
  {
    label: "Your shop",
    items: [
      { href: "/setup", label: "Connections", icon: ConnectIcon },
      { href: "/rules", label: "Rules", icon: TranslateIcon, ai: true },
      { href: "/how", label: "How it works", icon: HowIcon },
    ],
  },
];
const allItems = sections.flatMap((s) => s.items);

/** Labels fade under the closing edge; geometry never moves, so icons stay on the 60px rail's centre line. */
const fade = "transition-opacity duration-150 group-data-[collapsed=true]/rail:pointer-events-none group-data-[collapsed=true]/rail:opacity-0";

function NavRow({ item, active, count, collapsed }: { item: NavItem; active: boolean; count: number; collapsed: boolean }) {
  const Icon = item.icon;
  const row = (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[13.5px] font-medium whitespace-nowrap transition-colors duration-150",
        active ? "bg-blue-soft text-blue" : "text-body hover:bg-[#f0f0f2] hover:text-ink",
      )}
    >
      <Icon size={18} className="shrink-0" />
      <span className={cx("flex-1", fade)}>{item.label}</span>
      {count > 0 && (
        <span key={count} className={cx("num animate-settle text-[11.5px] font-semibold", active ? "text-blue" : "text-loss", fade)}>
          {count}
        </span>
      )}
      {item.ai && <span className={cx("rounded-[5px] bg-blue-soft px-1.5 py-px text-[10.5px] font-semibold text-blue", fade)}>AI</span>}
    </Link>
  );
  // On the 60 px icon rail the label is hidden, so the tooltip carries it.
  return collapsed ? (
    <Tooltip content={item.label} side="right">
      {row}
    </Tooltip>
  ) : (
    row
  );
}

function Rail({ collapsed, onCollapse }: { collapsed: boolean; onCollapse: () => void }) {
  const path = usePathname();
  const { status, run } = useCheck();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const leaks = status === "leaks" ? (run?.leaks.length ?? 0) : 0;
  const claim = run?.claim;
  const agreeLine = run ? `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree` : "";
  // Exact claim wording: never "safe", "100%" or "guaranteed". Counts come from the replays, not from the leak total.
  const c = {
    idle: { line: "Not checked yet", sub: "Run a margin check to start.", tone: "inactive" as const },
    running: { line: "Checking every cart…", sub: "4 channels", tone: "info" as const },
    error: { line: "The check stopped", sub: "Nothing was claimed. Try again.", tone: "review" as const },
    leaks: {
      line: "Leaks remain",
      sub: `${claim?.reproduced ?? 0} of ${leaks} reproduced on the sandbox checkout${claim?.disputed ? ` · ${claim.disputed} disputed` : ""}`,
      tone: "loss" as const,
    },
    discrepancy: { line: "Model and checkout disagree", sub: `${agreeLine}. No claim until they agree.`, tone: "review" as const },
    clean: { line: "No leak within the modelled rules", sub: agreeLine, tone: "safe" as const },
  }[status];
  const short = run?.history.short_rp ?? 0;

  // ⌘K / Ctrl+K jumps to the rail search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const match = (i: NavItem) => i.label.toLowerCase().includes(query.trim().toLowerCase());

  return (
    <div data-collapsed={collapsed} className="group/rail flex h-full w-full flex-col overflow-hidden">
      {/* Header band, 56px: scope switcher, then collapse. */}
      <div className="relative flex h-14 shrink-0 items-center px-3">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-[8px] px-[5px] py-1 hover:bg-[#f0f0f2]">
          <span className="shrink-0">
            <Mark />
          </span>
          <span className={cx("min-w-0 leading-tight", fade)}>
            <span className="block truncate text-[13.5px] font-semibold tracking-[-0.02em]">{seller.name}</span>
            <span className="block text-[11.5px] text-muted">MarginProof · {seller.kind}</span>
          </span>
          <SwitcherIcon size={16} className={cx("shrink-0 text-faint", fade)} />
        </Link>
        <Tooltip content="Collapse sidebar" side="right">
          <Button variant="ghost" size="icon-sm" onClick={onCollapse} aria-label="Collapse sidebar" className={cx("absolute top-3.5 right-3 hover:bg-[#f0f0f2]", fade)}>
            <PanelIcon size={18} className="size-[18px]" />
          </Button>
        </Tooltip>
      </div>

      {/* Search band: filters the rail, ⌘K focuses it. */}
      <div className={cx("px-3 py-2.5", fade)}>
        <label className="flex h-9 items-center gap-2 rounded-[8px] border border-hairline bg-white px-2.5 text-muted focus-within:border-blue">
          <SearchIcon size={16} className="shrink-0" />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search screens"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-muted"
          />
          <Kbd>⌘K</Kbd>
        </label>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-2">
        {sections.map((s, i) => {
          const items = s.items.filter(match);
          if (!items.length) return null;
          return (
            <div key={s.label ?? i}>
              {s.label && <p className={cx("flex h-8 items-end px-2.5 pb-1.5 text-[12px] font-medium text-muted", fade)}>{s.label}</p>}
              <div className="flex flex-col gap-0.5">
                {items.map((item) => (
                  <NavRow key={item.href} item={item} active={path === item.href} count={item.count === "leaks" ? leaks : 0} collapsed={collapsed} />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer: the live claim and what the leaks cost in real orders. */}
      <div className="shrink-0 border-t border-hairline px-3 pt-3 pb-4">
        <div className="flex items-start gap-2.5 px-2.5 py-1.5" title={c.line}>
          <span className={cx("mt-[7px] size-2 shrink-0 rounded-full", toneDot[c.tone], status === "running" && "animate-pulse")} />
          <span key={status} className={cx("min-w-0 animate-settle", fade)}>
            <span className="block text-[13.5px] leading-snug font-medium">{c.line}</span>
            <span className="block text-[12px] text-muted">{c.sub}</span>
          </span>
        </div>
        <div className={cx("mt-2 rounded-panel border border-hairline bg-white p-3.5", fade)}>
          <p className="micro">Short of your rule · 30 days</p>
          <p key={short} className={cx("mt-2 animate-settle text-[22px] leading-none figure", short > 0 ? "text-loss" : "text-ink")}>
            {formatRp(short)}
          </p>
          <p className="mt-1.5 mb-2.5 truncate text-[12px] text-muted">{run ? `${formatCount(run.history.under.length)} of ${formatCount(run.history.orders)} past orders` : "Past orders not checked"}</p>
          <DemoPill />
        </div>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const title = allItems.find((i) => i.href === path)?.label ?? "MarginProof";

  return (
    // The viewport is the shell; only the page scrolls.
    <div className="flex h-dvh overflow-hidden bg-veil print:block print:h-auto print:overflow-visible print:bg-white">
      {/* Rail (desktop): 240px, collapses to a 60px icon rail. */}
      <aside className={cx("hidden shrink-0 transition-[width] duration-240 ease-in-out lg:block print:hidden", collapsed ? "w-[60px]" : "w-[240px]")}>
        <Rail collapsed={collapsed} onCollapse={() => setCollapsed(true)} />
      </aside>

      {/* Rail (mobile): off-canvas sheet. */}
      <div className={cx("fixed inset-0 z-40 lg:hidden print:hidden", !mobileOpen && "pointer-events-none")} aria-hidden={!mobileOpen}>
        <div onClick={() => setMobileOpen(false)} className={cx("absolute inset-0 bg-ink/25 transition-opacity duration-300", mobileOpen ? "opacity-100" : "opacity-0")} />
        <aside onClick={(e) => (e.target as HTMLElement).closest("a") && setMobileOpen(false)} className={cx("absolute inset-y-0 left-0 w-[280px] bg-veil shadow-drawer transition-transform duration-280 ease-drawer", mobileOpen ? "translate-x-0" : "-translate-x-full")}>
          <Rail collapsed={false} onCollapse={() => setMobileOpen(false)} />
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header band, 56px, same height as the rail header so one line runs across both. */}
        <header className="flex h-14 shrink-0 items-center gap-3 px-5 md:px-8 print:hidden">
          <Tooltip content="Expand sidebar" side="bottom">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => (window.matchMedia("(min-width: 1024px)").matches ? setCollapsed(false) : setMobileOpen(true))}
              aria-label="Expand sidebar"
              className={cx("-ml-1.5 size-8 rounded-[8px] hover:bg-[#f0f0f2]", !collapsed && "lg:hidden")}
            >
              <PanelIcon size={18} className="size-[18px]" />
            </Button>
          </Tooltip>
          <h1 className="text-[16px] font-semibold tracking-[-0.02em]">{title}</h1>
          <span className="ml-auto grid size-8 shrink-0 place-items-center rounded-full border border-hairline bg-blue-soft text-[12px] font-semibold text-blue">
            {seller.initials}
          </span>
        </header>

        {/* The page: the only scrollport. Its rounded shoulder and hairlines draw the edge against the rail. */}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-hairline bg-sheet lg:rounded-tl-[14px] lg:border-l print:overflow-visible print:border-0">
          <div className="px-5 py-8 md:px-10 md:py-10">{children}</div>
        </main>
      </div>
    </div>
  );
}
