"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bar, BarChart, Cell, LabelList, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, Check, LoaderCircle, RotateCw } from "lucide-react";
import { AiIcon } from "@/components/icons";
import { setPendingPrompt } from "@/lib/prompt-store";
import { useCheck, useHydrated } from "@/components/check-state";
import { axis, chartColor, ChartCard, ChartContainer, ChartTooltipContent, motion, type ChartConfig } from "@/components/chart";
import { Button, cx, PageHeader } from "@/components/ui";
import { channelName, type ChannelId } from "@/lib/engine/data";
import { safePriceTable } from "@/lib/engine/prices";
import { rules } from "@/lib/mock/rules";
import { salesChannels, seller } from "@/lib/mock/workspace";
import { formatCount, formatMs, formatRp } from "@/lib/format";

const leakConfig = { leaks: { label: "Leaks", color: chartColor.loss } } satisfies ChartConfig;

/** How the last check ran, step by step, with its real numbers. */
function HowChecked() {
  const { run } = useCheck();
  const hydrated = useHydrated();
  if (!run) return null;
  const modelled = rules.filter((r) => r.status === "modelled").length;
  const confirmed = run.leaks.filter((l) => run.confirmed.get(l.key)?.worst.agree).length;
  const steps = [
    { n: 1, title: "Read your rules", value: `${modelled} of ${rules.length}`, sub: "rules turned into one model; the rest need your review" },
    { n: 2, title: "Searched every cart", value: formatCount(run.evaluated), sub: hydrated ? `orders across 4 channels in ${formatMs(run.ms)}` : "orders across 4 channels" },
    { n: 3, title: "Found leaks", value: String(run.leaks.length), sub: run.leaks.length ? "smallest rule combinations that break your rule" : "no order breaks your rule" },
    { n: 4, title: "Confirmed on checkout", value: run.leaks.length ? `${confirmed} of ${run.leaks.length}` : run.agreement.agree === run.agreement.total ? "All agree" : `${formatCount(run.agreement.agree)}`, sub: `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree` },
  ];
  return (
    <section className="animate-rise rounded-card border border-hairline bg-white lg:col-span-2" style={{ animationDelay: "40ms" }}>
      <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em]">How the last check ran</h2>
        <Link href="/benchmark" className="text-[13px] font-medium text-blue">
          Compare with testing
        </Link>
      </header>
      <ol className="grid gap-px border-t border-hairline bg-hairline sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.n} className="bg-white px-5 py-4">
            <p className="text-[12px] font-medium text-muted">
              {s.n}. {s.title}
            </p>
            <p key={s.value} className="mt-1 animate-settle text-[24px] leading-none figure">
              {s.value}
            </p>
            <p className="mt-1.5 text-[12.5px] text-muted">{s.sub}</p>
          </li>
        ))}
      </ol>
      <p className="border-t border-hairline px-5 py-3 text-[12.5px] text-muted">The AI reads the rules and explains the results. The engine does every rupiah of the maths.</p>
    </section>
  );
}

function LeaksByChannel() {
  const { run } = useCheck();
  const count = (id: ChannelId) => run?.leaks.filter((l) => l.channel === id).length ?? 0;
  const data = (["own_store", "shopee", "tiktok", "b2b"] as ChannelId[]).map((c) => ({ channel: channelName[c], leaks: count(c) }));
  const total = data.reduce((s, d) => s + d.leaks, 0);

  return (
    <ChartCard
      title="Where the leaks are"
      description="Confirmed leaks per channel, last check"
      takeaway={total ? `${total} leaks across ${data.filter((d) => d.leaks).length} channels` : "No leaks within the modelled rules"}
      takeawayTone={total ? "loss" : "safe"}
      sub={total ? "TikTok Shop's leak comes from the 18 May fee change" : run ? `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree` : ""}
      delay={60}
    >
      <ChartContainer config={leakConfig} className="h-[230px]">
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 28, top: 4 }}>
          <XAxis type="number" hide domain={[0, (max: number) => Math.max(2, max)]} />
          <YAxis type="category" dataKey="channel" {...axis} width={78} />
          <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent />} />
          <Bar dataKey="leaks" radius={6} barSize={22} background={{ fill: "var(--color-wash)", radius: 6 }} {...motion}>
            {data.map((d) => (
              <Cell key={d.channel} fill={d.leaks ? chartColor.loss : chartColor.neutral} />
            ))}
            <LabelList dataKey="leaks" position="right" offset={8} className="fill-ink" fontSize={12} fontWeight={600} />
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

const promptExamples = ["Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee", "Gratis ongkir + diskon 10% min Rp150rb di TikTok Shop"];

/** Where the seller's data comes from, in their words (no file formats). */
const connections = [
  ...salesChannels.filter((c) => c.connected).map((c) => ({ name: c.name, sub: `${c.what} · ${c.imported}`, mark: c.mark, color: c.color })),
  { name: "Product costs", sub: `From your spreadsheet · ${seller.products} products`, mark: "⊞", color: "#1f9d63" },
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
  const { status, run, model, runCheck } = useCheck();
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
  const tiktok = run?.leaks.find((l) => l.key === "tiktok:TT10");

  async function recheck() {
    await runCheck();
    router.push("/findings");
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
          <h2 className="mt-1.5 text-[19px] display">Planning a promo? Describe it, and we&apos;ll check every order it could create.</h2>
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

      <h2 className="mb-3 text-[15px] font-semibold tracking-[-0.02em]">Needs your attention</h2>
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <AttentionCard
          href="/findings"
          value={String(leaks)}
          tone={clean ? "safe" : "loss"}
          title={clean ? "No leaks within the modelled rules" : "Leaks that break your margin rule"}
          sub={clean ? "Every cart was searched again after your fixes." : "Each one found by searching every cart and confirmed on the sandbox checkout."}
          cta={clean ? "See the evidence" : "See them"}
          delay={60}
        />
        <AttentionCard
          href="/safe-prices"
          value={String(below.length)}
          tone={below.length ? "loss" : "safe"}
          title={below.length ? "Prices below safe on Shopee" : "Shopee prices are all safe"}
          sub={below.length ? `${below[0].name} is ${formatRp(below[0].gap)} under its safe price with your current vouchers.` : "Every product keeps 10% under every allowed voucher."}
          cta="See safe prices"
          delay={100}
        />
        <AttentionCard
          href="/changes"
          value="18 May"
          tone="ink"
          title="TikTok Shop raised its logistics fee cap"
          sub={tiktok ? "Under the new cap, the hand grinder with TT10 breaks your rule." : "No new leak from it with your current fixes."}
          cta="See what changed"
          delay={140}
        />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <HowChecked />
        <LeaksByChannel />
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
