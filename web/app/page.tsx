"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bar, BarChart, Cell, LabelList, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, Check, LoaderCircle, RotateCw } from "lucide-react";
import { AiIcon, ChangesIcon, EvidenceIcon, FindingsIcon, OrdersIcon, RunIcon, TranslateIcon } from "@/components/icons";
import { rules } from "@/lib/mock/rules";
import { setPendingPrompt } from "@/lib/prompt-store";
import { useCheck, useHydrated } from "@/components/check-state";
import { axis, chartColor, ChartCard, ChartContainer, ChartTooltipContent, motion, type ChartConfig } from "@/components/chart";
import { Button, cx, PageHeader, Stat, StatRow } from "@/components/ui";
import { channelName, type ChannelId, type Model } from "@/lib/engine/data";
import { changeDefs, runChange, type ChangeResult } from "@/lib/engine/changes";
import { leakCopy } from "@/lib/engine/explain-leak";
import type { PastOrder } from "@/lib/engine/history";
import { safePriceTable } from "@/lib/engine/prices";
import { salesChannels, seller } from "@/lib/mock/workspace";
import { formatCount, formatRp } from "@/lib/format";

const latestFeeChange = changeDefs.find((c) => c.id === "tiktok-commission-sep")!;

const moneyConfig = {
  short: { label: "Short of your rule", color: chartColor.loss },
} satisfies ChartConfig;

function MoneyByChannel() {
  const { run } = useCheck();
  if (!run) return null;
  const h = run.history;
  const data = (["own_store", "shopee", "tiktok", "b2b"] as ChannelId[]).map((c) => ({
    channel: channelName[c],
    short: h.byChannel[c].short_rp,
    under: h.byChannel[c].under,
  }));
  const top = [...data].sort((a, b) => b.short - a.short)[0];
  return (
    <ChartCard
      className="lg:col-span-2"
      title="Short of your rule, by channel"
      description="Margin your last 30 days of orders missed, in rupiah"
      takeaway={h.short_rp ? `${top.channel} carries ${formatRp(top.short)} of ${formatRp(h.short_rp)}` : "Every past order kept your rule"}
      takeawayTone={h.short_rp ? "loss" : "safe"}
      sub={`${formatCount(h.under.length)} of ${formatCount(h.orders)} orders under the rule`}
      delay={60}
    >
      {h.short_rp === 0 ? (
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-hairline bg-hairline">
          {data.map((d, i) => (
            <li key={d.channel} className="bg-white px-4 py-3">
              <p className="text-[12.5px] text-muted">{d.channel}</p>
              <p className="mt-0.5 text-[15px] font-medium figure">{formatCount(h.byChannel[(["own_store", "shopee", "tiktok", "b2b"] as ChannelId[])[i]].orders)} orders kept the rule</p>
            </li>
          ))}
        </ul>
      ) : (
        <ChartContainer config={moneyConfig} className="h-[200px]">
          <BarChart data={data} layout="vertical" margin={{ left: 0, right: 92, top: 4 }}>
            <XAxis type="number" hide domain={[0, (max: number) => Math.max(1, max)]} />
            <YAxis type="category" dataKey="channel" {...axis} width={86} />
            <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={formatRp} />} />
            <Bar dataKey="short" radius={6} barSize={22} background={{ fill: "var(--color-wash)", radius: 6 }} {...motion}>
              {data.map((d) => (
                <Cell key={d.channel} fill={d.short ? chartColor.loss : chartColor.neutral} />
              ))}
              <LabelList dataKey="short" position="right" offset={8} className="fill-ink" fontSize={12} fontWeight={600} formatter={(v) => formatRp(Number(v))} />
            </Bar>
          </BarChart>
        </ChartContainer>
      )}
    </ChartCard>
  );
}

function HowCard() {
  const { run } = useCheck();
  return (
    <Link
      href="/how"
      className="group flex animate-rise flex-col rounded-card border border-hairline bg-white p-5 transition-[border-color] duration-160 hover:border-hairline-strong"
      style={{ animationDelay: "100ms" }}
    >
      <span className="text-[15px] font-semibold tracking-[-0.02em]">How this was checked</span>
      <ul className="mt-3 flex-1 space-y-2 text-[13.5px] text-body">
        <li>{run ? formatCount(run.evaluated) : "—"} possible carts priced across 4 channels</li>
        <li>{run ? `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)}` : "—"} edge-case carts agree with the sandbox checkout</li>
        <li>{run ? formatCount(run.history.orders) : "—"} past orders priced on the same rules</li>
        <li>The engine does the maths. In this prototype a keyword reader stands in for the AI.</li>
      </ul>
      <span className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-blue">
        How it works
        <ArrowRight size={14} className="transition-transform duration-160 ease-out group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

const where: Record<ChannelId, string> = {
  own_store: "on your own store",
  shopee: "on Shopee",
  tiktok: "on TikTok Shop",
  b2b: "under the café contract",
};

const promptExamples = ["Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee, kuota 2.000", "Diskon 10% maks Rp25rb min belanja Rp150rb di TikTok Shop"];

/** Where the seller's data comes from, in their words (no file formats). */
const connections = [
  ...salesChannels
    .filter((c) => c.connected)
    .map((c) => ({
      name: c.name,
      sub: `${c.what} · ${c.imported}`,
      mark: c.mark,
      color: c.color,
    })),
  {
    name: "Product costs",
    sub: `From your spreadsheet · ${seller.products} products`,
    mark: "⊞",
    color: "#1f9d63",
  },
];

type InboxItem = { key: string; icon: React.ReactNode; title: string; sub: string; meta: string; value: string; tone: "loss" | "safe" | "review" | "ink"; valueSub: string; href: string; cta: string };

/** One thing that changed or needs the seller, with its rupiah and one action. */
function InboxRow({ item, delay }: { item: InboxItem; delay: number }) {
  return (
    <li className="animate-rise" style={{ animationDelay: `${delay}ms` }}>
      <Link
        href={item.href}
        className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 rounded-card border border-hairline bg-white p-5 transition-[border-color,transform] duration-160 ease-out hover:border-hairline-strong active:scale-[.995] max-sm:grid-cols-[minmax(0,1fr)]"
      >
        <span className="grid size-9 place-items-center rounded-[10px] bg-wash text-muted max-sm:hidden">{item.icon}</span>
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold tracking-[-0.02em]">{item.title}</span>
          <span className="mt-1 block text-[13.5px] text-body">{item.sub}</span>
          <span className="mt-2 block text-[12px] text-muted">{item.meta}</span>
        </span>
        <span className="text-right max-sm:text-left">
          <span key={item.value} className={cx("block animate-settle text-[22px] leading-none figure", item.tone === "loss" ? "text-loss" : item.tone === "safe" ? "text-safe" : item.tone === "review" ? "text-review" : "text-ink")}>
            {item.value}
          </span>
          <span className="mt-1 block text-[12px] text-muted">{item.valueSub}</span>
          <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-blue">
            {item.cta}
            <ArrowRight size={14} className="transition-transform duration-160 ease-out group-hover:translate-x-0.5" />
          </span>
        </span>
      </Link>
    </li>
  );
}

export default function HomePage() {
  const { status, run, model, source, runCheck } = useCheck();
  const router = useRouter();
  const running = status === "running";
  const clean = status === "clean";
  const [idea, setIdea] = useState("");
  const hydrated = useHydrated();
  const leaks = run?.leaks.length ?? 0;
  const below = useMemo(() => {
    const rows = safePriceTable(model, ["shopee"]).flatMap((r) => {
      const p = r.prices.shopee;
      return p && p.current_rp < p.safe_rp ? [{ name: r.name, gap: p.safe_rp - p.current_rp }] : [];
    });
    return rows.sort((a, b) => b.gap - a.gap);
  }, [model]);
  // The latest fee change, priced on the last 30 days of orders (a second search, so it runs after the first paint).
  const [fee, setFee] = useState<{
    model: Model;
    orders: PastOrder[];
    r: ChangeResult;
  } | null>(null);
  useEffect(() => {
    const t = setTimeout(
      () =>
        setFee({
          model,
          orders: source.orders,
          r: runChange(model, latestFeeChange, source.orders),
        }),
      120,
    );
    return () => clearTimeout(t);
  }, [model, source]);
  const feeNow = fee?.model === model && fee.orders === source.orders ? fee.r : null;
  const money = (k: string) => run?.history.byLeak[k] ?? { orders: 0, short_rp: 0, lost_rp: 0 };
  const top = [...(run?.leaks ?? [])].sort((a, b) => money(b.key).short_rp - money(a.key).short_rp).slice(0, 2);
  const h = run?.history;

  async function recheck() {
    await runCheck();
    router.push("/audit");
  }

  function check(text: string) {
    setPendingPrompt(text);
    router.push("/check");
  }

  // The inbox: what changed or needs the seller, each with its rupiah and one action. Built from the last run only.
  const review = rules.filter((r) => r.status === "needs_review").length;
  const items: InboxItem[] = [];
  if (run && !running) {
    for (const l of top) {
      const m = money(l.key);
      items.push({
        key: l.key,
        icon: <FindingsIcon size={18} />,
        title: leakCopy(l, model).title,
        sub: m.orders ? `${m.orders} orders ${where[l.channel]} fell short of your rule in the last 30 days.` : `Not in your past orders yet. Its costliest order nets ${formatRp(l.worst.priced.net_rp)}.`,
        meta: `Found in the last check · ${run.claim.reproduced} of ${run.leaks.length} leaks reproduced on the sandbox checkout`,
        value: m.short_rp ? formatRp(m.short_rp) : formatRp(l.worst.priced.net_rp),
        valueSub: m.short_rp ? "short · 30 days" : "costliest order",
        tone: "loss",
        href: "/audit/fix",
        cta: "Fix it",
      });
    }
    if (run.claim.kind === "clean")
      items.push({ key: "clean", icon: <EvidenceIcon size={18} />, title: "No leak within the modelled rules", sub: "Every cart was checked again with your fixes.", meta: `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree`, value: "0", valueSub: "leaks", tone: "safe", href: "/audit/evidence", cta: "Open the evidence" });
    if (run.claim.kind === "discrepancy")
      items.push({ key: "disagree", icon: <RunIcon size={18} />, title: "The model and the sandbox checkout disagree", sub: "No claim until they agree. The carts that differ go to repair.", meta: `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree`, value: formatCount(run.agreement.total - run.agreement.agree), valueSub: "carts differ", tone: "review", href: "/run", cta: "See the run" });
    items.push({
      key: "fee",
      icon: <ChangesIcon size={18} />,
      title: "TikTok Shop cut its commission cap to Rp60.000",
      sub: feeNow
        ? `${feeNow.closedLeaks.length ? `It closes ${feeNow.closedLeaks.map((l) => leakCopy(l, model).title).join(", ")}.` : feeNow.newLeaks.length ? "It creates a new leak." : "It creates no leak with your current rules."} Added as tiktok_commission@2026-09-16; the old version is kept.`
        : "Pricing your TikTok Shop orders under the new cap…",
      meta: `Fee announcement · ${latestFeeChange.date} · demo values`,
      value: feeNow ? formatRp(Math.abs(feeNow.month.cost_rp)) : "—",
      valueSub: feeNow && feeNow.month.cost_rp > 0 ? "extra a month" : "saved a month",
      tone: feeNow && feeNow.month.cost_rp > 0 ? "loss" : "safe",
      href: "/changes",
      cta: "See what changed",
    });
    if (h)
      items.push({ key: "orders", icon: <OrdersIcon size={18} />, title: `Past 30 days: ${formatCount(h.under.length)} of ${formatCount(h.orders)} orders fell short of your rule`, sub: `${formatRp(h.lost_rp)} of it was sold below cost. Each order is traced to the leak behind it.`, meta: source.demo ? "Demo orders from your shops" : source.name, value: formatRp(h.short_rp), valueSub: "short of your rule", tone: h.short_rp ? "loss" : "safe", href: "/audit/orders", cta: "See past orders" });
    if (review)
      items.push({ key: "review", icon: <TranslateIcon size={18} />, title: review > 1 ? `${review} rules wait for your answer` : "1 rule waits for your answer", sub: "The reader asked instead of guessing. They sit outside the claim until you answer.", meta: "Rule reader", value: `${review} of ${rules.length}`, valueSub: "need you", tone: "review", href: "/rules", cta: "Answer" });
  }
  const needs = items.filter((i) => i.tone === "loss" || i.tone === "review").length;

  return (
    <>
      <PageHeader
        title={!run || running ? `Welcome back, ${seller.name}.` : needs ? `${needs} thing${needs > 1 ? "s" : ""} need${needs > 1 ? "" : "s"} you.` : "Nothing needs you right now."}
        description={`MarginProof checks your promos, fee changes and orders, and lists what costs or saves rupiah. Last checked at ${run && hydrated ? run.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "—"} across your own store, Shopee, TikTok Shop and the café contract.`}
        action={
          <Button variant="secondary" icon={running ? LoaderCircle : RotateCw} onClick={recheck} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
            {running ? "Checking…" : "Check again"}
          </Button>
        }
      />

      <ul className="mb-6 grid gap-3" aria-label="Inbox">
        {items.length ? (
          items.map((it, i) => <InboxRow key={it.key} item={it} delay={40 + i * 40} />)
        ) : (
          <li className="rounded-card border border-hairline p-8 text-center text-[14px] text-muted">{running ? "Checking every cart…" : "No check has run yet."}</li>
        )}
      </ul>

      {/* Ask before you publish: the AI's main job, front and centre */}
      <section className="mb-6 animate-rise overflow-hidden rounded-card border border-blue/25 bg-[linear-gradient(180deg,var(--color-blue-soft),#fff_70%)]">
        <div className="px-5 pt-5">
          <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-blue">
            <AiIcon size={15} />
            Ask before you publish
          </p>
          <h2 className="mt-1.5 text-[19px] display">Planning a promo? Write it down and see every order it could create.</h2>
        </div>
        <form
          className="m-3 mt-4 rounded-[12px] border border-hairline bg-white p-3 transition-[border-color,box-shadow] duration-160 ease-out focus-within:border-blue/50 focus-within:shadow-[0_0_0_3px_var(--color-blue-soft)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (idea.trim()) check(idea);
          }}
        >
          <input
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            aria-label="Describe your promo"
            placeholder="e.g. Voucher 15% maks Rp30rb, min belanja Rp50rb di Shopee"
            className="w-full bg-transparent px-1 text-[15px] outline-none placeholder:text-faint"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {promptExamples.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => check(ex)}
                  className="rounded-full border border-hairline bg-wash px-3 py-1 text-[12.5px] text-body transition-[background-color,border-color,transform] duration-160 ease-out hover:border-hairline-strong hover:bg-white active:scale-[.97]"
                >
                  {ex}
                </button>
              ))}
            </div>
            <Button type="submit" icon={AiIcon} className="h-9 px-3.5 text-[13.5px]" disabled={!idea.trim()}>
              Check with AI
            </Button>
          </div>
        </form>
      </section>

      {h && (
        <StatRow>
          <Stat label="Short of your rule · 30 days" value={formatRp(h.short_rp)} tone={h.short_rp ? "loss" : undefined} sub={`${formatCount(h.under.length)} of ${formatCount(h.orders)} orders`} />
          <Stat label="Lost outright · 30 days" value={formatRp(h.lost_rp)} tone={h.lost_rp ? "loss" : undefined} sub="Orders sold below cost" />
          <Stat label="Leaks" value={String(leaks)} tone={leaks ? "loss" : clean ? "safe" : undefined} sub={leaks ? `${run?.claim.reproduced ?? 0} of ${leaks} reproduced on the sandbox checkout` : clean ? "Within the modelled rules" : "Model and checkout disagree"} />
          <Stat label="Prices below safe" value={String(below.length)} tone={below.length ? "loss" : undefined} sub="On Shopee" />
        </StatRow>
      )}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <MoneyByChannel />
        <HowCard />
      </div>

      <section className="animate-rise rounded-card border border-hairline bg-white" style={{ animationDelay: "200ms" }}>
        <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">Connected</h2>
          <Link href="/setup" className="text-[13px] font-medium text-blue">
            Manage connections
          </Link>
        </header>
        <ul className="grid gap-px border-t border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-4">
          {connections.map((c) => (
            <li key={c.name} className="flex items-center gap-3 bg-white px-5 py-3.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-[9px] text-[13px] font-semibold text-white" style={{ background: c.color }}>
                {c.mark}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                  {c.name}
                  <Check size={13} strokeWidth={2.5} className="text-safe" />
                </span>
                <span className="block truncate text-[12px] text-muted">{c.sub}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
