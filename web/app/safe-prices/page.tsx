"use client";

import { Fragment, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { axis, chartColor, ChartCard, ChartContainer, ChartTooltipContent, motion, type ChartConfig } from "@/components/chart";
import { Download, ScanLine, TrendingDown } from "lucide-react";
import { Button, Card, Chip, cx, DemoPill, PageHeader, Segmented, td, th, Tooltip } from "@/components/ui";
import { useCheck } from "@/components/check-state";
import { channelName, clsLabel, type Model } from "@/lib/engine/data";
import { safePriceTable } from "@/lib/engine/prices";
import { formatRp, formatRpCompact } from "@/lib/format";
import type { ChannelId } from "@/lib/engine/data";

const gapConfig = { gap: { label: "Gap to safe price", color: chartColor.primary } } satisfies ChartConfig;

const marketChannels: ChannelId[] = ["own_store", "shopee", "tiktok"];

function exportCsv(safePrices: ReturnType<typeof safePriceTable>) {
  const rows = [["sku", "product", "class", ...marketChannels.flatMap((c) => [`${c}_current_rp`, `${c}_safe_rp`])]];
  for (const r of safePrices) {
    rows.push([r.sku, r.name, r.cls, ...marketChannels.flatMap((c) => [String(r.prices[c]?.current_rp ?? ""), String(r.prices[c]?.safe_rp ?? "")])]);
  }
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: "kopi-senja-safe-prices.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000); // revoking right after click() can cancel the download
}

const cache = new WeakMap<Model, ReturnType<typeof safePriceTable>>();
const tableFor = (m: Model) => cache.get(m) ?? cache.set(m, safePriceTable(m)).get(m)!;

export default function SafePricesPage() {
  const { model, applied } = useCheck();
  const safePrices = useMemo(() => tableFor(model), [model]);
  const [channel, setChannel] = useState<ChannelId>("shopee");
  const [onlyBelow, setOnlyBelow] = useState(false);

  const rows = safePrices.filter((r) => {
    const p = r.prices[channel];
    return p && (!onlyBelow || p.current_rp < p.safe_rp);
  });
  const belowCount = safePrices.filter((r) => {
    const p = r.prices[channel];
    return p && p.current_rp < p.safe_rp;
  }).length;
  const classes = [...new Set(rows.map((r) => r.cls))];
  const clsName = (c: string) => clsLabel[c as keyof typeof clsLabel].replace(/^./, (x) => x.toUpperCase());
  const gaps = safePrices
    .filter((r) => r.prices[channel])
    .map((r) => ({ name: r.name, gap: r.prices[channel]!.current_rp - r.prices[channel]!.safe_rp }))
    .sort((a, b) => a.gap - b.gap);
  const worst = gaps[0];

  return (
    <>
      <PageHeader
        title="The lowest price that still keeps your margin."
        description={`For every product on every channel, the lowest list price that keeps net margin at or above 10% when it sells on its own (1–4 units), under every allowed code, customer tier and shipping zone.${applied.length ? " Computed with your applied fixes." : ""}`}
        action={
          <Button icon={Download} onClick={() => exportCsv(safePrices)}>
            Export CSV
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented label="Channel" value={channel} onChange={setChannel} options={marketChannels.map((c) => ({ value: c, label: channelName[c] }))} />
        <Chip selected={onlyBelow} onClick={() => setOnlyBelow((v) => !v)}>
          Only below safe price
        </Chip>
        <span className="text-[13px] text-muted">
          <span className="num font-medium text-loss">{belowCount}</span> of {safePrices.length} products below the safe price on {channelName[channel]}
        </span>
        <span className="ml-auto">
          <DemoPill />
        </span>
      </div>

      <ChartCard
        className="mb-6"
        title={`Gap to the safe price on ${channelName[channel]}`}
        description="Current list price minus the lowest price that keeps a 10% margin under every allowed combination"
        takeaway={worst && worst.gap < 0 ? `${belowCount} ${belowCount === 1 ? "product is" : "products are"} priced below safe. Furthest: ${worst.name}, ${formatRp(worst.gap)}` : `Every product on ${channelName[channel]} is at or above its safe price`}
        takeawayTone={worst && worst.gap < 0 ? "loss" : "safe"}
        sub="Bars left of zero lose margin on at least one allowed cart · Demo values"
      >
        <ChartContainer config={gapConfig} className="h-[340px]">
          <BarChart data={gaps} layout="vertical" margin={{ left: 0, right: 56, top: 0 }}>
            <CartesianGrid horizontal={false} stroke="var(--color-hairline)" />
            <XAxis type="number" {...axis} tickFormatter={formatRpCompact} />
            <YAxis type="category" dataKey="name" {...axis} width={132} interval={0} />
            <ReferenceLine x={0} stroke="var(--color-hairline-strong)" />
            <ChartTooltip cursor={{ fill: "var(--color-wash)" }} content={<ChartTooltipContent format={formatRp} />} />
            <Bar dataKey="gap" radius={5} barSize={14} {...motion}>
              {gaps.map((g) => (
                <Cell key={g.name} fill={g.gap < 0 ? chartColor.loss : chartColor.secondary} />
              ))}
              <LabelList dataKey="gap" position="right" offset={8} formatter={(v) => formatRpCompact(Number(v))} className="fill-muted" fontSize={11.5} />
            </Bar>
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className={th}>Product</th>
                <th className={cx(th, "text-right")}>Current price</th>
                <th className={cx(th, "text-right")}>Safe minimum</th>
                <th className={cx(th, "text-right")}>Gap</th>
              </tr>
            </thead>
            <tbody>
              {classes.map((cls) => (
                <Fragment key={cls}>
                  <tr>
                    <td colSpan={4} className="h-8 border-t border-hairline bg-wash/60 px-5 text-[12px] font-medium text-muted">
                      {clsName(cls)}
                    </td>
                  </tr>
                  {rows
                    .filter((r) => r.cls === cls)
                    .map((r) => {
                      const p = r.prices[channel]!;
                      const gap = p.current_rp - p.safe_rp;
                      const below = gap < 0;
                      return (
                        <tr key={r.sku} className={cx("transition-colors hover:bg-wash/60", below && "shadow-[inset_3px_0_0_var(--color-loss)]")}>
                          <td className={td}>
                            <p className="font-medium">{r.name}</p>
                            <p className="font-mono text-[11px] text-muted">{r.sku}</p>
                          </td>
                          <td className={cx(td, "num text-right")}>{formatRp(p.current_rp)}</td>
                          <td className={cx(td, "num text-right")}>
                            <span className="inline-flex items-center gap-1.5">
                              {p.scanned && (
                                <Tooltip content="A lower price passes again here (a threshold kicks in), so this one was confirmed by scanning">
                                  <span tabIndex={0} className="text-muted">
                                    <ScanLine size={13} />
                                  </span>
                                </Tooltip>
                              )}
                              {formatRp(p.safe_rp)}
                            </span>
                          </td>
                          <td className={cx(td, "num text-right font-medium", below ? "text-loss" : "text-muted")}>
                            <span className="inline-flex items-center gap-1.5">
                              {below && <TrendingDown size={14} />}
                              {below ? formatRp(gap) : `+${formatRp(gap)}`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
