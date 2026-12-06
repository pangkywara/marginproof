"use client";

import { Suspense, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { FileDown, RotateCcw, Upload } from "lucide-react";
import { useCheck } from "@/components/check-state";
import { axis, chartColor, ChartCard, ChartContainer, ChartTooltipContent, grid, motion, rpTick, type ChartConfig } from "@/components/chart";
import { AiByline, Explanation } from "@/components/explanation";
import { Waterfall } from "@/components/waterfall";
import { Badge, Button, Chip, cx, DemoPill, Drawer, PageHeader, Pill, Stat, StatRow, td, th } from "@/components/ui";
import { baseModel, channelName, targetPct, type ChannelId } from "@/lib/engine/data";
import { leakCopy, orderPills, waterfallSentence } from "@/lib/engine/explain-leak";
import { checkHistory, historyToCsv, parseHistoryCsv, type CheckedOrder } from "@/lib/engine/history";
import { searchLeaks } from "@/lib/engine/search";
import { formatCount, formatPct, formatRp } from "@/lib/format";

const channelConfig = { short: { label: "Short of your rule", color: chartColor.loss } } satisfies ChartConfig;
const CHANNELS: ChannelId[] = ["own_store", "shopee", "tiktok", "b2b"];

let baseLeaks: ReturnType<typeof searchLeaks>["leaks"] | null = null;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

const fmtDate = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "—");

function OrdersView() {
  const { run, model, applied, source, setSource } = useCheck();
  const params = useSearchParams();
  const [filter, setFilter] = useState<string>(params.get("leak") ?? "all");
  const [open, setOpen] = useState<CheckedOrder | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  // Before fixes: the same orders on the rules as imported, to show what the fixes change.
  const before = useMemo(() => {
    if (!applied.length) return null;
    baseLeaks ??= searchLeaks(baseModel).leaks;
    return checkHistory(baseModel, source.orders, baseLeaks);
  }, [applied.length, source]);

  if (!run) return null;
  const h = run.history;
  const leakName = (k: string | null) => {
    const l = run.leaks.find((x) => x.key === k) ?? (baseLeaks ?? []).find((x) => x.key === k);
    return l ? leakCopy(l, model).title : "Outside the searched carts";
  };
  const leakKeys = Object.keys(h.byLeak).sort((a, b) => h.byLeak[b].short_rp - h.byLeak[a].short_rp);
  const rows = h.under.filter((r) => filter === "all" || (r.leak ?? "other") === filter);
  const chart = CHANNELS.map((c) => ({ name: channelName[c], short: h.byChannel[c].short_rp, under: h.byChannel[c].under, orders: h.byChannel[c].orders }));

  async function upload(f: File) {
    const { orders, errors } = parseHistoryCsv(model, await f.text());
    setErrors(errors.slice(0, 5).concat(errors.length > 5 ? [`and ${errors.length - 5} more lines`] : []));
    if (orders.length) {
      setSource({ name: f.name, orders, demo: false });
      setFilter("all");
    }
  }

  return (
    <>
      <PageHeader
        title="Your past orders, checked."
        description="Every order from the period is priced on your current rules. Orders that miss your margin rule are matched to the leak behind them, so each leak has a rupiah figure."
        action={
          <div className="flex flex-wrap gap-2">
            <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <Button variant="secondary" icon={FileDown} onClick={() => download("marginproof-orders-sample.csv", historyToCsv(source.orders.slice(0, 40)))}>
              Sample file
            </Button>
            <Button icon={Upload} onClick={() => file.current?.click()}>
              Upload orders
            </Button>
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Pill>{source.name}</Pill>
        <Pill>
          {formatCount(h.orders)} orders · {fmtDate(h.from)} – {fmtDate(h.to)}
        </Pill>
        {source.demo ? (
          <DemoPill />
        ) : (
          <Button variant="ghost" icon={RotateCcw} onClick={() => setSource(null)} className="h-8 px-2.5 text-[13px]">
            Use the demo orders
          </Button>
        )}
        {applied.length > 0 && <Badge tone="info">Priced with your {applied.length} fixes applied</Badge>}
      </div>

      {errors.length > 0 && (
        <div className="mb-5 rounded-panel bg-review-bg px-4 py-3 text-[13px] text-review">
          <p className="font-medium">Some lines were skipped:</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <StatRow>
        <Stat label="Orders checked" value={formatCount(h.orders)} sub={`${fmtDate(h.from)} – ${fmtDate(h.to)}`} />
        <Stat label="Under your rule" value={formatCount(h.under.length)} tone={h.under.length ? "loss" : undefined} sub={h.orders ? `${formatPct((h.under.length / h.orders) * 100)} of orders` : ""} />
        <Stat label="Short of your rule" value={formatRp(h.short_rp)} tone={h.short_rp ? "loss" : undefined} sub="Margin you planned to keep" />
        <Stat label="Lost outright" value={formatRp(h.lost_rp)} tone={h.lost_rp ? "loss" : undefined} sub="Orders that sold below cost" />
      </StatRow>

      {before && (
        <p className="mb-6 rounded-panel bg-safe-bg/60 px-4 py-3 text-[13.5px] text-body">
          On the rules as imported, {formatCount(before.under.length)} of these orders were under your rule, {formatRp(before.short_rp)} short. With your fixes, {formatCount(h.under.length)} are,{" "}
          {formatRp(h.short_rp)} short.
        </p>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-[2fr_3fr]">
        <ChartCard title="Short of your rule, by channel" description="Rupiah your orders fell short of the margin rule" takeaway={h.short_rp ? `${chart.slice().sort((a, b) => b.short - a.short)[0].name} carries the most` : "Every order kept your rule"} sub="Bars show rupiah short. Labels count the orders." takeawayTone={h.short_rp ? "loss" : "safe"} delay={40}>
          <ChartContainer config={channelConfig} className="h-[200px]">
            <BarChart layout="vertical" data={chart} margin={{ left: 0, right: 84 }}>
              <CartesianGrid {...grid} horizontal={false} vertical />
              <XAxis type="number" {...axis} tickFormatter={rpTick} />
              <YAxis type="category" dataKey="name" {...axis} width={92} />
              <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={formatRp} />} />
              <Bar dataKey="short" radius={6} barSize={20} {...motion}>
                {chart.map((c) => (
                  <Cell key={c.name} fill={c.short ? chartColor.loss : chartColor.neutral} />
                ))}
                <LabelList dataKey="under" position="right" offset={8} fontSize={12} className="fill-muted" formatter={(v) => `${v} orders`} />
              </Bar>
            </BarChart>
          </ChartContainer>
        </ChartCard>

        <ChartCard title="By leak" description="Orders under your rule, and what they cost" delay={80}>
          <ul className="-mx-1">
            {leakKeys.length === 0 && <li className="px-1 py-6 text-[14px] text-muted">No past order hit a leak.</li>}
            {leakKeys.map((k) => (
              <li key={k}>
                <button onClick={() => setFilter(filter === k ? "all" : k)} className={cx("flex w-full items-center gap-3 rounded-[8px] px-1 py-2 text-left hover:bg-wash", filter === k && "bg-blue-soft/60")}>
                  <span className="min-w-0 flex-1 truncate text-[14px]">{k === "other" ? "Outside the searched carts" : leakName(k)}</span>
                  <span className="num shrink-0 text-[13px] text-muted">{h.byLeak[k].orders} orders</span>
                  <span className="num w-[110px] shrink-0 text-right text-[14px] font-medium text-loss">{formatRp(h.byLeak[k].short_rp)}</span>
                </button>
              </li>
            ))}
          </ul>
        </ChartCard>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Chip selected={filter === "all"} onClick={() => setFilter("all")}>
          All under your rule · {h.under.length}
        </Chip>
        {leakKeys.map((k) => (
          <Chip key={k} selected={filter === k} onClick={() => setFilter(k)}>
            {k === "other" ? "Outside the searched carts" : leakName(k)} · {h.byLeak[k].orders}
          </Chip>
        ))}
      </div>

      <div className="animate-rise overflow-hidden rounded-card border border-hairline bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Order</th>
                <th className={th}>Leak</th>
                <th className={cx(th, "text-right")}>Net</th>
                <th className={cx(th, "text-right")}>Short of rule</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className={cx(td, "py-8 text-center text-muted")}>
                    No order in this period is under your rule.
                  </td>
                </tr>
              )}
              {rows.slice(0, 100).map((r) => (
                <tr key={r.order.id} onClick={() => setOpen(r)} className="cursor-pointer transition-colors hover:bg-wash/60">
                  <td className={cx(td, "num text-[13px] whitespace-nowrap text-muted")}>{fmtDate(r.order.date)}</td>
                  <td className={cx(td, "py-3")}>
                    <p className="text-[12px] text-muted">
                      <span className="font-mono">{r.order.id}</span> · {channelName[r.order.channel]}
                    </p>
                    <p className="mt-0.5 text-[13.5px]">{orderPills(r.order, model).join(" · ")}</p>
                  </td>
                  <td className={cx(td, "text-[13.5px] text-body")}>{leakName(r.leak)}</td>
                  <td className={cx(td, "num text-right", r.priced.net_rp < 0 && "text-loss")}>{formatRp(r.priced.net_rp)}</td>
                  <td className={cx(td, "num text-right font-medium text-loss")}>{formatRp(r.short_rp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > 100 && <p className="border-t border-hairline px-5 py-3 text-[13px] text-muted">The 100 costliest are shown.</p>}
      </div>

      <p className="mt-4 text-[12.5px] text-muted">
        One row per order line, with the columns {`order_id, date, channel, sku, qty, codes, tier, zone, rep_pct`}. Separate codes with “|”. Tier, zone and rep_pct can stay empty.
      </p>

      <Drawer open={!!open} onClose={() => setOpen(null)} eyebrow={open ? `${open.order.id} · ${channelName[open.order.channel]} · ${fmtDate(open.order.date)}` : ""} title={open ? `${formatRp(open.priced.net_rp)} on this order` : ""}>
        {open && (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-1.5">
              {orderPills(open.order, model).map((p) => (
                <Pill key={p}>{p}</Pill>
              ))}
            </div>
            <Waterfall steps={open.priced.steps} targetPct={targetPct[open.order.channel]} />
            <div className="rounded-panel border border-hairline bg-wash/50 p-4">
              <AiByline className="mb-2" />
              <Explanation template={waterfallSentence(open.priced.steps, open.order.channel, targetPct[open.order.channel], "en")} steps={open.priced.steps} targetPct={targetPct[open.order.channel]} lang="en" />
            </div>
            <p className="text-[13.5px] text-body">
              Leak: <span className="font-medium">{leakName(open.leak)}</span>
            </p>
          </div>
        )}
      </Drawer>
    </>
  );
}

export default function PastOrdersPage() {
  return (
    <Suspense>
      <OrdersView />
    </Suspense>
  );
}
