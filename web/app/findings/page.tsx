"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ReferenceLine, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { BarChart3, ShieldCheck, TrendingDown, TriangleAlert, WandSparkles } from "lucide-react";
import { useCheck, useHydrated } from "@/components/check-state";
import { Badge, Button, ButtonLink, CodeBlock, Drawer, PageHeader, Pill, Segmented, Stat, StatRow } from "@/components/ui";
import { Waterfall } from "@/components/waterfall";
import { AiByline, Explanation } from "@/components/explanation";
import { axis, pctTick, chartColor, ChartCard, ChartContainer, ChartLegend, ChartTooltipContent, grid, motion, type ChartConfig } from "@/components/chart";
import { channelName, targetPct } from "@/lib/engine/data";
import { leakCopy, orderPayload, orderPills, waterfallSentence } from "@/lib/engine/explain-leak";
import { shortfall, type Finding, type Leak } from "@/lib/engine/search";
import { formatCount, formatMs, formatPct, formatRp } from "@/lib/format";

const marginConfig = { margin: { label: "Net margin", color: chartColor.loss } } satisfies ChartConfig;

const causeConfig = {
  discount: { label: "Discounts and vouchers", color: chartColor.primary },
  fee: { label: "Marketplace and payment fees", color: chartColor.secondary },
  shipping: { label: "Shipping paid by you", color: chartColor.review },
  rebate: { label: "B2B rebate", color: chartColor.neutral },
} satisfies ChartConfig;

const pct = (f: Finding) => (f.priced.net_rp / f.priced.revenue_rp) * 100;

/** Where an order sits against its rule, on a −25%…+25% track. Rule label above, zero below: they never share a row. */
function MarginBar({ value, target }: { value: number; target: number }) {
  const clamp = (v: number) => Math.max(-25, Math.min(25, v));
  const x = (v: number) => `${((clamp(v) + 25) / 50) * 100}%`;
  return (
    <div className="w-[240px]" role="img" aria-label={`Net margin ${formatPct(value)} against a ${target}% rule`}>
      <div className="relative mb-1.5 h-4 text-[11px]">
        <span className="absolute -translate-x-1/2 font-medium whitespace-nowrap text-blue" style={{ left: x(target) }}>
          {target}% rule
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-wash">
        <span className="absolute inset-y-0 left-1/2 w-px bg-hairline-strong" />
        <span
          className="absolute inset-y-0 origin-left animate-[fill_520ms_var(--ease-out)_both] rounded-full bg-loss"
          style={value < 0 ? { left: x(value), right: "50%", transformOrigin: "right" } : { left: "50%", right: `calc(100% - ${x(value)})` }}
        />
        <span className="absolute -inset-y-1 w-[2px] -translate-x-1/2 rounded-full bg-blue" style={{ left: x(target) }} />
      </div>
      <div className="relative mt-1.5 h-4 text-[11px] text-muted">
        <span className="absolute left-1/2 -translate-x-1/2">0%</span>
      </div>
    </div>
  );
}

type Which = "worst" | "minimal";

export default function FindingsPage() {
  const { status, run, model } = useCheck();
  const hydrated = useHydrated();
  const [lang, setLang] = useState<"en" | "id">("en");
  const [hovered, setHovered] = useState<string | null>(null);
  const [open, setOpen] = useState<Leak | null>(null);
  const [which, setWhich] = useState<Which>("worst");

  const header = (
    <PageHeader
      title="Orders that break your margin rule."
      description="Every leak below was found by searching every cart and replayed on an independent sandbox checkout. Ranked by how far its costliest order falls below your rule."
      action={
        status === "leaks" && (
          <ButtonLink href="/fix" icon={WandSparkles}>
            Fix these leaks
          </ButtonLink>
        )
      }
    />
  );

  if (status === "running" || !run) {
    return (
      <>
        {header}
        <div className="animate-rise rounded-card border border-hairline p-12 text-center">
          <p className="text-[22px] display">{status === "running" ? "Checking every cart…" : "No check has run yet."}</p>
          <p className="mt-2 text-[14px] text-muted">Run a margin check from Connections or Home.</p>
        </div>
      </>
    );
  }

  if (status === "clean") {
    return (
      <>
        {header}
        <div className="animate-rise rounded-card border border-safe/25 bg-safe-bg/60 p-10 text-center">
          <ShieldCheck className="mx-auto text-safe" size={28} strokeWidth={1.5} />
          <p className="mt-4 text-[28px] display">No leak within the modelled rules.</p>
          <p className="num mt-2 text-[14px] text-muted">
            {formatCount(run.evaluated)} carts searched · {formatCount(run.agreement.agree)} of {formatCount(run.agreement.total)} edge-case carts agree with the sandbox checkout
          </p>
          <ButtonLink href="/fix" variant="secondary" className="mt-6">
            See the fixes applied
          </ButtonLink>
        </div>
      </>
    );
  }

  const ranked = [...run.leaks].sort((a, b) => shortfall(b.worst) - shortfall(a.worst));
  const worstNet = Math.min(...ranked.map((l) => l.worst.priced.net_rp));
  const confirmed = ranked.filter((l) => {
    const c = run.confirmed.get(l.key);
    return c?.minimal.agree && c.worst.agree;
  }).length;
  const causes = (Object.keys(causeConfig) as (keyof typeof causeConfig)[])
    .map((kind) => ({ kind, value: -ranked.flatMap((l) => l.worst.priced.steps).filter((s) => s.kind === kind).reduce((sum, s) => sum + s.amount_rp, 0), fill: causeConfig[kind].color }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);
  const causeTotal = causes.reduce((s, c) => s + c.value, 0);
  const shown = open ? open[which] : null;

  return (
    <>
      {header}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Pill>Net margin ≥ 10% · own store, Shopee, TikTok Shop</Pill>
          <Pill>B2B net margin ≥ 6%</Pill>
        </div>
        <Segmented
          label="Explanation language"
          value={lang}
          onChange={setLang}
          options={[
            { value: "en", label: "EN" },
            { value: "id", label: "ID" },
          ]}
        />
      </div>

      <StatRow>
        <Stat label="Leaks" value={String(ranked.length)} sub={`${confirmed} of ${ranked.length} confirmed by checkout`} />
        <Stat label="Worst order" value={formatRp(worstNet)} tone={worstNet < 0 ? "loss" : undefined} sub="Net, one order" />
        <Stat label="Carts searched" value={formatCount(run.evaluated)} sub={`${formatCount(run.failing)} break a rule`} />
        <Stat label="Search time" value={hydrated ? formatMs(run.ms) : "—"} sub="4 channels, in your browser" />
      </StatRow>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <ChartCard
          className="lg:col-span-2"
          title="Net margin of each leak's costliest order"
          description="Every bar sits under its rule: 10% for shops and marketplaces, 6% for B2B"
          takeaway={`${ranked.filter((l) => l.worst.priced.net_rp < 0).length} of ${ranked.length} leaks include orders that lose money outright`}
          takeawayTone="loss"
          icon={TrendingDown}
          sub="Click a bar to open its waterfall"
          delay={60}
        >
          <ChartContainer config={marginConfig} className="h-[250px]">
            <BarChart layout="vertical" data={ranked.map((l) => ({ name: leakCopy(l).title, margin: Number(pct(l.worst).toFixed(1)), l }))} margin={{ top: 18, left: 0, right: 56 }}>
              <CartesianGrid {...grid} horizontal={false} vertical />
              <XAxis type="number" {...axis} tickFormatter={pctTick} domain={[(min: number) => Math.min(-10, Math.floor(min / 10) * 10), 20]} />
              <YAxis type="category" dataKey="name" {...axis} width={230} interval={0} />
              <ReferenceLine x={0} stroke="var(--color-hairline-strong)" />
              <ReferenceLine x={10} stroke={chartColor.primary} strokeDasharray="4 4" label={{ value: "10% rule", position: "top", fontSize: 11, fill: chartColor.primary }} />
              <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={(v) => formatPct(v)} />} />
              <Bar
                dataKey="margin"
                radius={6}
                barSize={22}
                className="cursor-pointer"
                onClick={(d) => {
                  setWhich("worst");
                  setOpen((d.payload as { l: Leak }).l);
                }}
                {...motion}
              >
                {ranked.map((l) => (
                  <Cell key={l.key} fill={l.worst.priced.net_rp < 0 ? chartColor.loss : chartColor.lossSoft} />
                ))}
                <LabelList
                  dataKey="margin"
                  content={(p) => {
                    // Labels sit just right of the bar's right edge, so negative bars keep theirs clear of the axis.
                    const x = Number(p.x), w = Number(p.width), y = Number(p.y), h = Number(p.height);
                    return (
                      <text x={Math.max(x, x + w) + 8} y={y + h / 2} dominantBaseline="central" fontSize={12} fontWeight={600} className="fill-ink">
                        {formatPct(Number(p.value))}
                      </text>
                    );
                  }}
                />
              </Bar>
            </BarChart>
          </ChartContainer>
        </ChartCard>

        <ChartCard
          title="What eats the margin"
          description="Taken out of each leak's costliest order, before product cost"
          takeaway={causes.length ? `${Math.round((causes[0].value / causeTotal) * 100)}% is ${causeConfig[causes[0].kind].label.toLowerCase()}` : ""}
          sub={causes.slice(1).map((c) => `${causeConfig[c.kind].label.toLowerCase()} ${Math.round((c.value / causeTotal) * 100)}%`).join(" · ")}
          delay={100}
        >
          <div className="relative">
            <ChartContainer config={causeConfig} className="h-[180px]">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent format={formatRp} />} />
                <Pie data={causes} dataKey="value" nameKey="kind" innerRadius={58} outerRadius={84} paddingAngle={2} cornerRadius={4} stroke="none" {...motion} />
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <p className="text-[18px] leading-none figure">{formatRp(causeTotal)}</p>
                <p className="mt-1 text-[11.5px] text-muted">taken out</p>
              </div>
            </div>
          </div>
          <div className="mt-3">
            <ChartLegend config={causeConfig} keys={causes.map((c) => c.kind)} />
          </div>
        </ChartCard>
      </div>

      <div className="flex flex-col gap-3">
        {ranked.map((l, i) => {
          const copy = leakCopy(l);
          const c = run.confirmed.get(l.key);
          const agreed = c?.minimal.agree && c.worst.agree;
          const target = targetPct[l.channel];
          return (
            <article key={l.key} className="animate-rise rounded-card border border-hairline bg-white p-6 transition-colors duration-150 hover:border-hairline-strong" style={{ animationDelay: `${120 + i * 60}ms` }}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="inactive" icon={false}>
                  {channelName[l.channel]}
                </Badge>
                <span className="text-[14.5px] font-semibold tracking-[-0.02em]">{copy.title}</span>
                <span className="ml-auto">{agreed ? <Badge tone="safe">Confirmed by checkout</Badge> : <Badge tone="review">Checkout disagrees</Badge>}</span>
              </div>

              <div className="mt-4 grid gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_240px]">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className={`text-[28px] leading-none figure ${l.worst.priced.net_rp < 0 ? "text-loss" : "text-ink"}`}>{formatRp(l.worst.priced.net_rp)}</span>
                    <span className="num text-[14px] text-muted">{formatPct(pct(l.worst))} net margin on the costliest order</span>
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span className="micro mr-1">Smallest cart</span>
                    {orderPills(l.minimal.order, model).map((p) => (
                      <Pill key={p}>{p}</Pill>
                    ))}
                  </div>

                  <div className="mt-4">
                    <AiByline className="mb-1.5" />
                    <p className="mb-1 text-[15px] leading-[1.75] text-body">{copy.why[lang]}</p>
                    <Explanation template={waterfallSentence(l.minimal.priced.steps, l.channel, target, lang)} steps={l.minimal.priced.steps} targetPct={target} lang={lang} />
                  </div>

                  <div className="mt-3 -ml-3 flex gap-1">
                    <Button
                      variant="ghost"
                      icon={BarChart3}
                      onClick={() => {
                        setWhich("minimal");
                        setOpen(l);
                      }}
                    >
                      Smallest cart
                    </Button>
                    <Button
                      variant="ghost"
                      icon={TrendingDown}
                      onClick={() => {
                        setWhich("worst");
                        setOpen(l);
                      }}
                    >
                      Costliest order
                    </Button>
                  </div>
                </div>

                <div className="md:border-l md:border-hairline md:pl-6">
                  <p className="micro">Smallest cart against the rule</p>
                  <p className="num mt-1 mb-3 text-[14px] font-medium">
                    {formatRp(shortfall(l.minimal))} below {target}%
                  </p>
                  <MarginBar value={pct(l.minimal)} target={target} />
                  <p className="mt-3 text-[12.5px] text-muted">{formatCount(l.carts)} carts in the search hit this leak.</p>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <Drawer open={!!open} onClose={() => setOpen(null)} eyebrow={open ? `${leakCopy(open).title} · ${channelName[open.channel]}` : ""} title={shown ? `${formatRp(shown.priced.net_rp)} on this order` : ""}>
        {open && shown && (
          <div className="space-y-7">
            <Segmented
              label="Order"
              value={which}
              onChange={setWhich}
              options={[
                { value: "worst", label: "Costliest order" },
                { value: "minimal", label: "Smallest cart" },
              ]}
            />
            <div className="flex flex-wrap gap-1.5">
              {orderPills(shown.order, model).map((p) => (
                <Pill key={p}>{p}</Pill>
              ))}
            </div>
            <Waterfall steps={shown.priced.steps} targetPct={targetPct[open.channel]} highlight={hovered} />
            <div className="rounded-panel border border-hairline bg-wash/50 p-4">
              <AiByline className="mb-2" />
              <Explanation template={waterfallSentence(shown.priced.steps, open.channel, targetPct[open.channel], lang)} steps={shown.priced.steps} targetPct={targetPct[open.channel]} lang={lang} onHover={setHovered} />
              <p className="mt-2 text-[12px] text-muted">Hover a number to see its step in the waterfall.</p>
            </div>
            <Replayed leak={open} which={which} />
          </div>
        )}
      </Drawer>
    </>
  );
}

function Replayed({ leak, which }: { leak: Leak; which: Which }) {
  const { run } = useCheck();
  const r = run?.confirmed.get(leak.key)?.[which];
  if (!r) return null;
  return (
    <div>
      <p className="micro mb-2.5">Replayed on the sandbox checkout</p>
      <div className="mb-3 grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-hairline bg-hairline text-[13px]">
        <div className="bg-white px-4 py-3">
          <p className="text-muted">Model</p>
          <p className="num mt-0.5 text-[16px] font-medium">{formatRp(r.model_rp)}</p>
        </div>
        <div className="bg-white px-4 py-3">
          <p className="text-muted">Sandbox checkout</p>
          <p className="num mt-0.5 text-[16px] font-medium">{formatRp(r.checkout_rp)}</p>
        </div>
      </div>
      <div className="mb-3">
        {r.agree ? (
          <Badge tone="safe">Agree within Rp1</Badge>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-review">
            <TriangleAlert size={14} /> The model and the checkout disagree: this goes back to translation for repair.
          </span>
        )}
      </div>
      <CodeBlock code={orderPayload(r.order)} label="Order payload" />
    </div>
  );
}
