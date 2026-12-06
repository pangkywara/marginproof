"use client";

import { Fragment, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { axis, WrapTick, chartColor, ChartContainer, ChartLegend, ChartTooltipContent, grid, motion, pctTick, useNarrow, type ChartConfig } from "@/components/chart";
import { ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { Badge, Button, Card, cx, DemoPill, PageHeader, Pill, td, th } from "@/components/ui";
import { AiIcon } from "@/components/icons";
import { useCheck } from "@/components/check-state";
import { channelName, type ChannelId, type Model } from "@/lib/engine/data";
import { announcementSample, changeDefs, runChange, type ChangeResult } from "@/lib/engine/changes";
import { readerLine, readFeeAnnouncement } from "@/lib/ai/client";
import type { AnnouncementRead } from "@/lib/ai/tasks";
import { leakCopy, orderPills } from "@/lib/engine/explain-leak";
import { priceOrder } from "@/lib/engine/price";
import { formatCount, formatPct, formatRp } from "@/lib/format";
import type { PastOrder } from "@/lib/engine/history";

const changes = changeDefs;
const results = new WeakMap<Model, WeakMap<PastOrder[], Map<string, ChangeResult>>>();
function resultFor(model: Model, orders: PastOrder[], id: string) {
  let byOrders = results.get(model);
  if (!byOrders) results.set(model, (byOrders = new WeakMap()));
  let byId = byOrders.get(orders);
  if (!byId) byOrders.set(orders, (byId = new Map()));
  let r = byId.get(id);
  if (!r) byId.set(id, (r = runChange(model, changes.find((c) => c.id === id)!, orders)));
  return r;
}
const marginPct = (m: Model, order: Parameters<typeof priceOrder>[1]) => {
  const p = priceOrder(m, order);
  return (p.net_rp / p.revenue_rp) * 100;
};

const impactConfig = {
  before: { label: "Old rules", color: chartColor.neutral },
  after: { label: "New rules", color: chartColor.primary },
} satisfies ChartConfig;

export default function ChangesPage() {
  const [selected, setSelected] = useState(changes[0].id);
  const { model, source } = useCheck();
  const narrow = useNarrow();
  const [checked, setChecked] = useState<string>(changes[0].id);
  const [done, setDone] = useState<{ model: Model; orders: PastOrder[]; result: ChangeResult } | null>(null);
  const result = done?.model === model && done.orders === source.orders && done.result.def.id === checked ? done.result : null;
  const running = !result;
  const change = result?.def;
  // Whole steps of 10 points from the lowest to the highest bar, never narrower than −20%…20%.
  const yTicks = (() => {
    const vals = (result?.impact ?? []).flatMap((d) => [d.before, d.after]);
    const bottom = Math.min(-20, ...vals);
    const top = Math.max(20, ...vals);
    const step = top - bottom > 60 ? 20 : 10;
    const lo = Math.floor(bottom / step) * step;
    const hi = Math.ceil(top / step) * step;
    return Array.from({ length: (hi - lo) / step + 1 }, (_, i) => lo + i * step);
  })();

  // Each check runs the search twice (old rules, new rules); it starts after the frame paints.
  useEffect(() => {
    const t = setTimeout(() => setDone({ model, orders: source.orders, result: resultFor(model, source.orders, checked) }), 60);
    return () => clearTimeout(t);
  }, [checked, model, source]);
  const [note, setNote] = useState(announcementSample);
  const [reading, setReading] = useState(false);
  const [reader, setReader] = useState<Parameters<typeof readerLine>[0]>(null);
  const [found, setFound] = useState<AnnouncementRead | null>(null);

  function readNote() {
    setReading(true);
    setFound(null);
    // The server reads with Gemini when configured (code then matches it to a fee version), else the keyword reader.
    void readFeeAnnouncement(note).then((res) => {
      const r = res.value;
      setFound(r);
      setReader(res);
      setReading(false);
      const id = r.changeId;
      if (!id) return; // nothing we track: the message says so, and the current result stays as it was
      setSelected(id);
      setChecked(id);
    });
  }

  const marked = (() => {
    if (!found) return null;
    const out: React.ReactNode[] = [];
    let at = 0;
    [...found.spans].sort((a, b) => a[0] - b[0]).forEach(([s0, e0], i) => {
      if (s0 < at) return;
      out.push(<Fragment key={`t${i}`}>{note.slice(at, s0)}</Fragment>);
      out.push(
        <mark key={i} className="mark-hl animate-highlight" style={{ animationDelay: `${i * 160}ms` }}>
          {note.slice(s0, e0)}
        </mark>,
      );
      at = e0;
    });
    out.push(<Fragment key="end">{note.slice(at)}</Fragment>);
    return out;
  })();

  function check() {
    setChecked(selected);
  }

  return (
    <>
      <PageHeader
        title="See what a fee change costs you."
        description="Paste a marketplace announcement, or pick a change below. You see what it costs each month on your real orders, the leaks it creates, and the prices that keep your margin."
        action={
          <Button icon={running ? LoaderCircle : ArrowRight} onClick={check} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
            {running ? "Checking…" : "Check this change"}
          </Button>
        }
      />

      <section className="mb-6 animate-rise rounded-card border border-hairline bg-white p-4">
        <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium text-blue">
          <AiIcon size={15} />
          Got a fee announcement? Paste it here
        </p>
        {found && !reading ? (
          <p className="rounded-[10px] bg-wash/60 px-3 py-2.5 text-[14px] leading-[1.9] text-body">{marked}</p>
        ) : (
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            aria-label="Paste a fee announcement"
            className="w-full resize-none rounded-[10px] bg-wash/60 px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:bg-white focus:shadow-[0_0_0_1px_var(--color-hairline-strong)]"
          />
        )}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p key={found ? found.changeId : reading ? "r" : "i"} className="animate-settle text-[12.5px] text-muted">
            {reading
              ? "Reading the announcement…"
              : found
                ? found.changeId
                  ? `Matched to ${changes.find((c) => c.id === found.changeId)?.name}. The highlighted words are the platform, the fee, the values and the date. ${readerLine(reader)}`
                  : "This is not a fee MarginProof tracks, so nothing was checked. Pick a change below, or paste another announcement."
                : `From WhatsApp, email or a news site. ${readerLine(reader)}`}
          </p>
          {found && !reading ? (
            <Button variant="ghost" onClick={() => setFound(null)}>
              Paste another
            </Button>
          ) : (
            <Button icon={reading ? LoaderCircle : AiIcon} className={cx("h-9 px-3.5 text-[13.5px]", reading && "[&>svg]:animate-spin")} disabled={reading || !note.trim()} onClick={readNote}>
              {reading ? "Reading…" : "Read announcement"}
            </Button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_3fr]">
        <div role="radiogroup" aria-label="Change" className="flex animate-rise flex-col gap-2.5">
          {changes.map((c) => {
            const on = c.id === selected;
            return (
              <button
                key={c.id}
                role="radio"
                aria-checked={on}
                onClick={() => setSelected(c.id)}
                className={cx(
                  "rounded-card border bg-white p-5 text-left transition-[border-color,box-shadow,transform] duration-160 ease-out active:scale-[.99]",
                  on ? "border-blue ring-1 ring-blue" : "border-hairline hover:border-hairline-strong",
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-muted">{c.kind}</span>
                  <span className="font-mono text-[11.5px] text-muted">{c.date}</span>
                </div>
                <p className="mt-1.5 text-[16px] font-semibold tracking-[-0.02em]">{c.name}</p>
                <p className="mt-2 font-mono text-[11.5px] break-words text-muted">
                  {c.from} → {c.to}
                </p>
              </button>
            );
          })}
        </div>

        <Card title={change ? `Result · ${change.name}` : "Result"} actions={<DemoPill />} delay={80} className={cx("transition-opacity duration-300", running && "opacity-50")}>
          {change && result && (
            <div className="px-5 pb-6">
              <div className="flex flex-wrap gap-2">
                {result && (Object.entries(result.counts) as [ChannelId, number][]).map(([ch, n]) => (
                  <Badge key={ch} tone={n > 0 ? "loss" : "inactive"} icon={n > 0}>
                    {channelName[ch]} · {n === 0 ? "no new leaks" : `${n} new leak${n > 1 ? "s" : ""}`}
                  </Badge>
                ))}
              </div>

              <div className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-panel border border-hairline bg-hairline sm:grid-cols-3">
                <div className="bg-white px-4 py-3.5">
                  <p className="text-[12px] text-muted">{result.month.cost_rp < 0 ? "Saved per month" : "Cost per month"}</p>
                  <p className={cx("mt-1 text-[22px] leading-none figure", result.month.cost_rp > 0 ? "text-loss" : result.month.cost_rp < 0 ? "text-safe" : "text-ink")}>{formatRp(Math.abs(result.month.cost_rp))}</p>
                  <p className="mt-1.5 text-[12px] text-muted">On your last 30 days of {channelName[result.def.channel]} orders</p>
                </div>
                <div className="bg-white px-4 py-3.5">
                  <p className="text-[12px] text-muted">Orders it touches</p>
                  <p className="mt-1 text-[22px] leading-none figure">{formatCount(result.month.touched)}</p>
                  <p className="mt-1.5 text-[12px] text-muted">of {formatCount(result.month.orders)} in 30 days</p>
                </div>
                <div className="bg-white px-4 py-3.5">
                  <p className="text-[12px] text-muted">Pushed under your rule</p>
                  <p className={cx("mt-1 text-[22px] leading-none figure", result.month.newlyUnder ? "text-loss" : "text-ink")}>{formatCount(result.month.newlyUnder)}</p>
                  <p className="mt-1.5 text-[12px] text-muted">orders that kept it before</p>
                </div>
              </div>

              <div className="mt-5 rounded-panel border border-hairline p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13.5px] font-medium">Net margin, old rules vs new rules</p>
                  <ChartLegend config={impactConfig} />
                </div>
                <ChartContainer config={impactConfig} className="h-[220px]">
                  <BarChart data={result!.impact} margin={{ left: 0, right: narrow ? 4 : 60, top: 8 }} barGap={4}>
                    <CartesianGrid {...grid} />
                    <XAxis dataKey="product" {...axis} interval={0} height={narrow ? 60 : 46} tick={<WrapTick perWord={narrow} />} />
                    <YAxis {...axis} width={44} domain={[yTicks[0], yTicks[yTicks.length - 1]]} ticks={yTicks} tickFormatter={pctTick} />
                    <ReferenceLine y={0} stroke="var(--color-hairline-strong)" />
                    <ReferenceLine y={10} stroke={chartColor.primary} strokeDasharray="4 4" label={{ value: "10% rule", position: narrow ? "insideTopRight" : "right", fontSize: 11, fill: chartColor.primary }} />
                    <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={(v) => formatPct(v)} />} />
                    <Bar dataKey="before" fill="var(--color-before)" radius={5} barSize={narrow ? 14 : 22} {...motion} />
                    <Bar dataKey="after" radius={5} barSize={narrow ? 14 : 22} {...motion}>
                      {result!.impact.map((d) => (
                        <Cell key={d.product} fill={d.after < 10 ? chartColor.loss : chartColor.primary} />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
                <p className="mt-2 text-[12.5px] text-muted">Each product&apos;s lowest net margin on this channel, sold on its own under every allowed voucher. Red bars fall under your 10% rule after the change.</p>
              </div>

              {result.prices.length > 0 && (
                <div className="mt-5 overflow-hidden rounded-panel border border-hairline">
                  <p className="px-4 pt-3.5 pb-2 text-[13.5px] font-medium">Safe prices after the change</p>
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className={th}>Product</th>
                        <th className={cx(th, "text-right")}>Your price</th>
                        <th className={cx(th, "text-right")}>Safe before</th>
                        <th className={cx(th, "text-right")}>Safe after</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.prices.slice(0, 6).map((p) => (
                        <tr key={p.sku}>
                          <td className={cx(td, "text-[14px]")}>{p.product}</td>
                          <td className={cx(td, "num text-right", p.current_rp < p.after_rp && "font-medium text-loss")}>{formatRp(p.current_rp)}</td>
                          <td className={cx(td, "num text-right text-muted")}>{formatRp(p.before_rp)}</td>
                          <td className={cx(td, "num text-right font-medium")}>{formatRp(p.after_rp)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {result.prices.some((p) => p.current_rp < p.after_rp) && (
                    <p className="border-t border-hairline px-4 py-2.5 text-[12.5px] text-loss">Prices in red sit below their new safe price.</p>
                  )}
                </div>
              )}

              {result!.newLeaks.length === 0 ? (
                <div className="mt-6 rounded-panel bg-safe-bg/60 p-8 text-center">
                  <ShieldCheck className="mx-auto text-safe" size={24} strokeWidth={1.5} />
                  <p className="mt-3 text-[19px] leading-snug display">This change creates no new leaks within the modelled rules.</p>
                  {result.closedLeaks.length > 0 && (
                    <p className="mt-2 text-[14px] text-body">It closes {result.closedLeaks.map((l) => leakCopy(l, model).title).join(", ")}.</p>
                  )}
                </div>
              ) : (
                result!.newLeaks.map((l) => {
                  const before = marginPct(result!.def.before(model), l.worst.order);
                  const after = marginPct(result!.def.after(model), l.worst.order);
                  return (
                    <div key={l.key} className="mt-5 rounded-panel border border-hairline p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="inactive" icon={false}>
                          {channelName[l.channel]}
                        </Badge>
                        <span className="text-[14px] font-medium">{leakCopy(l, model).title}</span>
                      </div>
                      <p className="mt-4 flex items-baseline gap-3">
                        <span className="text-[16px] text-muted figure">{formatPct(before, "en", true)}</span>
                        <ArrowRight size={14} className="text-faint" />
                        <span className="text-[28px] leading-none text-loss figure">{formatPct(after)}</span>
                        <span className="text-[13px] text-muted">net margin of its costliest order, before → after</span>
                      </p>
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {orderPills(l.worst.order, model).map((c) => (
                          <Pill key={c}>{c}</Pill>
                        ))}
                      </div>
                      <p className="mt-4 text-[15px] text-body">{leakCopy(l, result.def.after(model)).why.en}</p>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
