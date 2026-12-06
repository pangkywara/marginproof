"use client";

import { useEffect, useState } from "react";
import { PolarAngleAxis, RadialBar, RadialBarChart } from "recharts";
import { chartColor, ChartCard, ChartContainer, motion } from "@/components/chart";
import { ArrowRight, Check, LoaderCircle, RotateCcw, ShieldCheck, TriangleAlert, WandSparkles } from "lucide-react";
import { useCheck } from "@/components/check-state";
import { Badge, Button, ButtonLink, Card, Checkbox, cx, PageHeader } from "@/components/ui";
import { baseModel, channelName } from "@/lib/engine/data";
import { goldenCarts, goldenHolds, rateFixes, recommend, type RatedFix } from "@/lib/engine/fixes";
import { leakCopy } from "@/lib/engine/explain-leak";
import { searchLeaks, shortfall, type Leak } from "@/lib/engine/search";
import { formatCount, formatRp } from "@/lib/format";

/** Fixes are proposed for the leaks in the rules as imported; computed once per session (a few seconds of searching). */
let rated: { leaks: Leak[]; fixes: RatedFix[]; recommended: string[] } | null = null;
function rate() {
  if (!rated) {
    const leaks = searchLeaks(baseModel).leaks;
    const fixes = rateFixes(baseModel, leaks);
    rated = { leaks, fixes, recommended: recommend(fixes, leaks) };
  }
  return rated;
}

export default function FixPage() {
  const { status, run, model, applied, applyAndCheck, resetFixes } = useCheck();
  const [data, setData] = useState(rated);
  const [selected, setSelected] = useState<string[]>(() => (applied.length ? applied.map((f) => f.id) : (rated?.recommended ?? [])));

  useEffect(() => {
    if (data) return;
    const t = setTimeout(() => {
      const r = rate();
      setData(r);
      setSelected((s) => (s.length ? s : r.recommended));
    }, 60);
    return () => clearTimeout(t);
  }, [data]);

  const running = status === "running";
  const isApplied = applied.length > 0;

  if (!data) {
    return (
      <>
        <PageHeader title="The smallest change that closes every leak." description="Each fix is the smallest change of its kind that closes its leak. Golden carts are orders that must keep their discount." />
        <div className="animate-rise rounded-card border border-hairline p-12 text-center">
          <LoaderCircle className="mx-auto animate-spin text-blue" size={22} />
          <p className="mt-4 text-[17px] display">Searching for the smallest fixes…</p>
          <p className="mt-1.5 text-[13.5px] text-muted">Checking each fix on every cart of its channel…</p>
        </div>
      </>
    );
  }

  const { leaks, fixes } = data;
  const chosen = fixes.filter((f) => selected.includes(f.id));
  const broken = new Set(chosen.flatMap((f) => f.breaks));
  const closed = new Set(chosen.flatMap((f) => f.closes));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  // Apply needs at least one pick and no golden cart broken (review of #30): a clean banner next to a broken golden cart misleads.
  const canApply = chosen.length > 0 && broken.size === 0;
  const goldenNow = (id: string) => (isApplied ? goldenHolds(model, goldenCarts.find((g) => g.id === id)!) : !broken.has(id));

  return (
    <>
      <PageHeader
        title="The smallest change that closes every leak."
        description="Each fix is the smallest change of its kind that closes its leak, with the steps to make it in your shop. Golden carts are orders that must keep their discount, and a fix that breaks one is marked."
        action={
          isApplied ? (
            <Button variant="secondary" icon={running ? LoaderCircle : RotateCcw} onClick={resetFixes} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
              Undo fixes
            </Button>
          ) : (
            <Button icon={running ? LoaderCircle : WandSparkles} onClick={() => applyAndCheck(chosen)} disabled={running || !canApply} className={cx(running && "[&>svg]:animate-spin")}>
              {running ? "Checking every cart again…" : "Apply and check again"}
            </Button>
          )
        }
      />

      {!isApplied && broken.size > 0 && (
        <p className="mb-6 animate-rise rounded-panel bg-review-bg px-4 py-3 text-[13.5px] text-body">
          Your picks break golden cart {[...broken].sort().join(", ")}. Pick another fix for that leak before applying.
        </p>
      )}

      {isApplied && run && !running && (
        <div className={cx("mb-6 animate-rise rounded-card border p-8", run.claim.kind === "clean" ? "border-safe/25 bg-safe-bg/60" : run.claim.kind === "discrepancy" ? "border-review/25 bg-review-bg/60" : "border-loss/25 bg-loss-bg/40")}>
          {run.claim.kind === "clean" ? <ShieldCheck className="text-safe" size={26} strokeWidth={1.5} /> : <TriangleAlert className={run.claim.kind === "discrepancy" ? "text-review" : "text-loss"} size={26} strokeWidth={1.5} />}
          <p className="mt-4 text-[28px] display">
            {run.claim.kind === "leaks" ? `${run.leaks.length} leak${run.leaks.length > 1 ? "s" : ""} remain after these fixes.` : run.claim.kind === "discrepancy" ? "Model and checkout disagree. No claim yet." : "No leak within the modelled rules."}
          </p>
          <p className="num mt-2 text-[14px] text-muted">
            Checked {formatCount(run.evaluated)} carts again · {formatCount(run.agreement.agree)} of {formatCount(run.agreement.total)} edge-case carts agree with the sandbox checkout ·{" "}
            {goldenCarts.filter((g) => goldenHolds(model, g)).length} of {goldenCarts.length} golden carts kept
          </p>
          <p className="num mt-1 text-[14px] text-muted">
            {formatCount(run.history.under.length)} of {formatCount(run.history.orders)} past orders fall under your rule with these fixes
          </p>
          {run.leaks.length > 0 && <p className="mt-2 text-[14px] text-body">Still open: {run.leaks.map((l) => `${leakCopy(l, model).title} (${channelName[l.channel]})`).join("; ")}. Undo, pick other fixes and check again.</p>}
          <div className="mt-6 flex flex-wrap gap-2">
            <ButtonLink href="/audit/evidence" icon={ArrowRight}>
              Open the evidence report
            </ButtonLink>
            <ButtonLink href="/audit" variant="secondary">
              Back to leaks
            </ButtonLink>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-4">
          {leaks.map((l, i) => (
            <Card
              key={l.key}
              delay={i * 40}
              title={`${leakCopy(l, model).title} · ${channelName[l.channel]}`}
              actions={closed.has(l.key) ? <Badge tone="safe">Closed by your picks</Badge> : <span className="num text-[13px] text-loss">{formatRp(-shortfall(l.worst))} below rule</span>}
            >
              <ul className="px-3 pb-3">
                {fixes
                  .filter((f) => f.target === l.key)
                  .map((f) => {
                    const on = selected.includes(f.id);
                    const works = f.closes.includes(l.key);
                    return (
                      <li key={f.id}>
                        <label htmlFor={`fix-${f.id}`} className={cx("flex w-full cursor-pointer items-start gap-3.5 rounded-panel p-3 text-left transition-colors duration-160 ease-out hover:bg-wash", isApplied && "pointer-events-none opacity-80")}>
                          <Checkbox id={`fix-${f.id}`} checked={on} onCheckedChange={() => toggle(f.id)} disabled={isApplied} className="mt-0.5" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px] text-ink">{f.sentence}</span>
                            <span className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                              {works ? "Closes this leak" : "Does not close it on its own"}
                              <Badge tone={f.cost === "Low cost" ? "safe" : "review"} icon={false}>
                                {f.cost}
                              </Badge>
                              {f.breaks.map((g) => (
                                <Badge key={g} tone="loss">
                                  Breaks {g}
                                </Badge>
                              ))}
                            </span>
                            {on && (
                              <span className="mt-3 block animate-settle rounded-[8px] bg-wash px-3 py-2.5">
                                <span className="block text-[12px] font-medium text-muted">In {f.how.where}</span>
                                <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-body">
                                  {f.how.steps.map((st, k) => (
                                    <span key={st} className="inline-flex items-center gap-1.5">
                                      {k > 0 && <ArrowRight size={12} className="text-faint" />}
                                      {st}
                                    </span>
                                  ))}
                                </span>
                              </span>
                            )}
                          </span>
                        </label>
                      </li>
                    );
                  })}
              </ul>
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-4 self-start lg:sticky lg:top-0">
          <ChartCard
            title="Leaks closed"
            description={isApplied ? "After the full re-check" : "By your picks, each fix checked on its own"}
            takeaway={isApplied && run ? (run.leaks.length ? `${run.leaks.length} still open` : "Every leak closed") : closed.size === leaks.length ? "Every leak covered. Apply to check them together." : `${leaks.length - closed.size} leaks not covered yet`}
            takeawayTone={closed.size === leaks.length && (!isApplied || run?.leaks.length === 0) ? "safe" : "loss"}
            delay={60}
          >
            <div className="flex items-center gap-5">
              <div className="relative size-[132px] shrink-0">
                <ChartContainer config={{}} className="h-[132px]">
                  <RadialBarChart data={[{ value: closed.size, fill: closed.size === leaks.length ? chartColor.safe : chartColor.primary }]} innerRadius={50} outerRadius={64} startAngle={90} endAngle={-270}>
                    <PolarAngleAxis type="number" domain={[0, leaks.length]} tick={false} axisLine={false} />
                    <RadialBar dataKey="value" background={{ fill: "var(--color-wash)" }} cornerRadius={10} {...motion} />
                  </RadialBarChart>
                </ChartContainer>
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                  <p className="text-[24px] leading-none figure">
                    {closed.size}
                    <span className="text-[16px] text-muted">/{leaks.length}</span>
                  </p>
                </div>
              </div>
              <ul className="min-w-0 flex-1 space-y-1.5">
                {leaks.map((l) => {
                  const done = closed.has(l.key);
                  return (
                    <li key={l.key} className="flex items-center gap-2 text-[12.5px]">
                      <span className={cx("size-1.5 shrink-0 rounded-full", done ? "bg-safe" : "bg-loss")} />
                      <span className="min-w-0 flex-1 truncate text-body">{leakCopy(l, model).title}</span>
                      <span className={cx("num shrink-0 font-medium", done ? "text-safe" : "text-loss")}>{done ? "Closed" : "Open"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </ChartCard>

          <Card title="Golden carts" delay={80}>
            <ul>
              {goldenCarts.map((g) => {
                const ok = goldenNow(g.id);
                return (
                  <li key={g.id} className="flex gap-3 border-t border-hairline px-5 py-4">
                    <span className={cx("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", ok ? "bg-safe-bg text-safe" : "bg-review-bg text-review")}>
                      {ok ? <Check size={11} strokeWidth={2.5} /> : <TriangleAlert size={11} strokeWidth={2.25} />}
                    </span>
                    <span>
                      <span className="block text-[14px] font-medium">
                        <span className="mr-1.5 font-mono text-[11px] text-muted">{g.id}</span>
                        {g.cart}
                      </span>
                      <span className={cx("text-[13px]", ok ? "text-muted" : "text-review")}>{ok ? g.expect : "A selected fix breaks this cart"}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
