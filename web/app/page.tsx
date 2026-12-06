"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bar, BarChart, Cell, LabelList, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, Check, LoaderCircle, RotateCw } from "lucide-react";
import { AiIcon } from "@/components/icons";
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

function AttentionCard({ href, value, tone, title, sub, cta, delay }: { href: string; value: string; tone: "loss" | "safe" | "ink"; title: string; sub: string; cta: string; delay: number }) {
  return (
    <Link
      href={href}
      className="group flex animate-rise flex-col rounded-card border border-hairline bg-white p-5 transition-[border-color,transform] duration-160 ease-out hover:border-hairline-strong active:scale-[.99]"
      style={{ animationDelay: `${delay}ms` }}
    >
      <span key={value} className={cx("animate-settle text-[30px] leading-none figure", tone === "loss" ? "text-loss" : tone === "safe" ? "text-safe" : "text-ink")}>
        {value}
      </span>
      <span className="mt-3 text-[14.5px] font-semibold tracking-[-0.02em]">{title}</span>
      <span className="mt-1 flex-1 text-[13px] text-muted">{sub}</span>
      <span className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-blue">
        {cta}
        <ArrowRight size={14} className="transition-transform duration-160 ease-out group-hover:translate-x-0.5" />
      </span>
    </Link>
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

  return (
    <>
      <PageHeader
        title={`Welcome back, ${seller.name}.`}
        description={`Last checked at ${run && hydrated ? run.at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "—"} across your own store, Shopee, TikTok Shop and the café contract.`}
        action={
          <Button variant="secondary" icon={running ? LoaderCircle : RotateCw} onClick={recheck} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
            {running ? "Checking…" : "Check again"}
          </Button>
        }
      />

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
          <Stat label="Leaks" value={String(leaks)} tone={leaks ? "loss" : "safe"} sub={leaks ? "Reproduced on the sandbox checkout" : "Within the modelled rules"} />
          <Stat label="Prices below safe" value={String(below.length)} tone={below.length ? "loss" : undefined} sub="On Shopee" />
        </StatRow>
      )}

      <h2 className="mb-3 text-[15px] font-semibold tracking-[-0.02em]">Needs your attention</h2>
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        {clean ? (
          <AttentionCard
            href="/audit/evidence"
            value="0"
            tone="safe"
            title="No leak within the modelled rules"
            sub="Every cart was checked again with your fixes."
            cta="Open the evidence report"
            delay={60}
          />
        ) : (
          top.map((l, i) => (
            <AttentionCard
              key={l.key}
              href="/audit/fix"
              value={money(l.key).short_rp ? formatRp(money(l.key).short_rp) : formatRp(l.worst.priced.net_rp)}
              tone="loss"
              title={leakCopy(l).title}
              sub={
                money(l.key).orders
                  ? `${money(l.key).orders} orders ${where[l.channel]} fell short of your rule in the last 30 days.`
                  : `Not in your past orders yet. Its costliest order nets ${formatRp(l.worst.priced.net_rp)}.`
              }
              cta="Fix it"
              delay={60 + i * 40}
            />
          ))
        )}
        {clean && (
          <AttentionCard
            href="/audit/orders"
            value={h ? formatCount(h.under.length) : "—"}
            tone={h?.under.length ? "loss" : "safe"}
            title="Past orders under your rule"
            sub="Priced again on your fixed rules."
            cta="See past orders"
            delay={100}
          />
        )}
        <AttentionCard
          href="/changes"
          value={feeNow ? formatRp(Math.abs(feeNow.month.cost_rp)) : latestFeeChange.date}
          tone={feeNow && feeNow.month.cost_rp > 0 ? "loss" : "ink"}
          title="TikTok Shop cut its commission cap to Rp60.000"
          sub={
            feeNow
              ? `${feeNow.month.cost_rp > 0 ? "Extra fees" : "Fees saved"} a month on your TikTok Shop orders since ${latestFeeChange.date}. ${feeNow.closedLeaks.length ? `It closes ${feeNow.closedLeaks.map((l) => leakCopy(l).title).join(", ")}, the leak the 18 May cap opened.` : feeNow.newLeaks.length ? "It creates a new leak." : "It creates no leak with your current fixes."}`
              : "Pricing your TikTok Shop orders under the new cap…"
          }
          cta="See what changed"
          delay={140}
        />
      </div>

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
