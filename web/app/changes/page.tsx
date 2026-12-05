"use client";

import { Fragment, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { axis, WrapTick, chartColor, ChartContainer, ChartLegend, ChartTooltipContent, grid, motion, pctTick, type ChartConfig } from "@/components/chart";
import { ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { Badge, Button, Card, cx, DemoPill, PageHeader, Pill } from "@/components/ui";
import { AiIcon } from "@/components/icons";
import { useCheck } from "@/components/check-state";
import { channelName, type ChannelId, type Model } from "@/lib/engine/data";
import { announcementSample, changeDefs, readAnnouncement, runChange, type ChangeResult } from "@/lib/engine/changes";
import { leakCopy, orderPills } from "@/lib/engine/explain-leak";
import { priceOrder } from "@/lib/engine/price";
import { formatPct } from "@/lib/format";

const changes = changeDefs;
const results = new WeakMap<Model, Map<string, ChangeResult>>();
function resultFor(model: Model, id: string) {
  let byId = results.get(model);
  if (!byId) results.set(model, (byId = new Map()));
  let r = byId.get(id);
  if (!r) byId.set(id, (r = runChange(model, changes.find((c) => c.id === id)!)));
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
  const { model } = useCheck();
  const [checked, setChecked] = useState<string>(changes[0].id);
  const [done, setDone] = useState<{ model: Model; result: ChangeResult } | null>(null);
  const result = done?.model === model && done.result.def.id === checked ? done.result : null;
  const running = !result;
  const change = result?.def;

  // Each check runs the search twice (old rules, new rules); it starts after the frame paints.
  useEffect(() => {
    const t = setTimeout(() => setDone({ model, result: resultFor(model, checked) }), 60);
    return () => clearTimeout(t);
  }, [checked, model]);
  const [note, setNote] = useState(announcementSample);
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<ReturnType<typeof readAnnouncement> | null>(null);

  function readNote() {
    setReading(true);
    setFound(null);
    setTimeout(() => {
      const r = readAnnouncement(note);
      setFound(r);
      setReading(false);
      const id = r.changeId;
      if (!id) return; // nothing we track: the message says so, and the current result stays as it was
      setSelected(id);
      setChecked(id);
    }, 900);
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
        description="Marketplaces change fees often. Paste the announcement you received, or pick a change below, and see only the orders that start losing money because of it."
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
                  ? `The AI found the platform, the fee, the old and new values and the date. Matched to: ${changes.find((c) => c.id === found.changeId)?.name}.`
                  : "The AI read it, but this isn't a fee change MarginProof tracks yet, so nothing was checked. Pick a change below, or paste another announcement."
                : "From WhatsApp, email or a news site. The AI finds the platform, the fee, the old and new values and the date."}
          </p>
          {found && !reading ? (
            <Button variant="ghost" onClick={() => setFound(null)}>
              Paste another
            </Button>
          ) : (
            <Button icon={reading ? LoaderCircle : AiIcon} className={cx("h-9 px-3.5 text-[13.5px]", reading && "[&>svg]:animate-spin")} disabled={reading || !note.trim()} onClick={readNote}>
              {reading ? "Reading…" : "Read with AI"}
            </Button>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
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
                <p className="mt-2 font-mono text-[11.5px] text-muted">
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

              <div className="mt-5 rounded-panel border border-hairline p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13.5px] font-medium">Net margin, old rules vs new rules</p>
                  <ChartLegend config={impactConfig} />
                </div>
                <ChartContainer config={impactConfig} className="h-[220px]">
                  <BarChart data={result!.impact} margin={{ left: 0, right: 60, top: 8 }} barGap={4}>
                    <CartesianGrid {...grid} />
                    <XAxis dataKey="product" {...axis} interval={0} height={46} tick={<WrapTick />} />
                    <YAxis {...axis} width={44} domain={[-20, 20]} ticks={[-20, -10, 0, 10, 20]} tickFormatter={pctTick} />
                    <ReferenceLine y={0} stroke="var(--color-hairline-strong)" />
                    <ReferenceLine y={10} stroke={chartColor.primary} strokeDasharray="4 4" label={{ value: "10% rule", position: "right", fontSize: 11, fill: chartColor.primary }} />
                    <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={(v) => formatPct(v)} />} />
                    <Bar dataKey="before" fill="var(--color-before)" radius={5} barSize={22} {...motion} />
                    <Bar dataKey="after" radius={5} barSize={22} {...motion}>
                      {result!.impact.map((d) => (
                        <Cell key={d.product} fill={d.after < 10 ? chartColor.loss : chartColor.primary} />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
                <p className="mt-2 text-[12.5px] text-muted">Each product&apos;s lowest net margin on this channel, sold on its own under every allowed voucher. Red bars fall under your 10% rule after the change.</p>
              </div>

              {result!.newLeaks.length === 0 ? (
                <div className="mt-6 rounded-panel bg-safe-bg/60 p-8 text-center">
                  <ShieldCheck className="mx-auto text-safe" size={24} strokeWidth={1.5} />
                  <p className="mt-3 text-[19px] leading-snug display">This change creates no new leaks within the modelled rules.</p>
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
                        <span className="text-[14px] font-medium">{leakCopy(l).title}</span>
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
                      <p className="mt-4 text-[15px] text-body">{leakCopy(l).why.en}</p>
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
