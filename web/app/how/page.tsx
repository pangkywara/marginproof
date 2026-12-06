"use client";

import { useState } from "react";
import { useCheck, useHydrated } from "@/components/check-state";
import { AiIcon } from "@/components/icons";
import { Check, LoaderCircle, Minus, Play } from "lucide-react";
import { Badge, Button, Card, cx, PageHeader, td, th } from "@/components/ui";
import { baseModel, channelName, catalog, promos } from "@/lib/engine/data";
import { rules } from "@/lib/mock/rules";
import { fuzzOrders, qaPlan, runBaseline, type BaselineRun } from "@/lib/engine/baselines";
import { leakCopy } from "@/lib/engine/explain-leak";
import { B2B_MAX_UNITS, MAX_UNITS, searchLeaks, shortfall, type SearchResult } from "@/lib/engine/search";
import { agreement } from "@/lib/engine/verify";
import { formatCount, formatMs, formatRp } from "@/lib/format";

type Results = { exhaustive: SearchResult; qa: BaselineRun; fuzz: BaselineRun; agree: { total: number; agree: number } };

function runAll(): Results {
  const exhaustive = searchLeaks(baseModel);
  const a = agreement(baseModel);
  return {
    exhaustive,
    qa: runBaseline(baseModel, qaPlan, exhaustive.leaks),
    fuzz: runBaseline(baseModel, fuzzOrders(baseModel, 10_000, 7), exhaustive.leaks),
    agree: { total: a.total, agree: a.agree },
  };
}

const Yes = () => <Check size={16} strokeWidth={2.25} className="text-safe" aria-label="Yes" />;
const No = () => <Minus size={16} className="text-faint" aria-label="No" />;

export default function HowPage() {
  const { run, model } = useCheck();
  const hydrated = useHydrated();
  const [res, setRes] = useState<Results | null>(null);
  const [running, setRunning] = useState(false);

  function compare() {
    setRunning(true);
    setTimeout(() => {
      setRes(runAll());
      setRunning(false);
    }, 40);
  }

  const worstExact = res ? Math.max(0, ...res.exhaustive.leaks.map((l) => shortfall(l.worst))) : 0;
  const rows = res
    ? [
        {
          method: "QA test plan",
          setup: "20 carts a careful tester writes before launch",
          tried: res.qa.tried,
          found: res.qa.found,
          worst: res.qa.worstShortfall_rp,
          minimal: false,
          proves: false,
          ms: res.qa.ms,
        },
        {
          method: "Random fuzzing",
          setup: "10,000 random valid orders, seed 7",
          tried: res.fuzz.tried,
          found: res.fuzz.found,
          worst: res.fuzz.worstShortfall_rp,
          minimal: false,
          proves: false,
          ms: res.fuzz.ms,
        },
        {
          method: "MarginProof",
          setup: "Every cart within the stated bounds",
          tried: res.exhaustive.evaluated,
          found: res.exhaustive.leaks.map((l) => l.key),
          worst: worstExact,
          minimal: true,
          proves: true,
          ms: res.exhaustive.ms,
        },
      ]
    : [];

  const modelled = rules.filter((r) => r.status === "modelled").length;
  const confirmedCount = run?.claim.reproduced ?? 0;
  const steps = run
    ? [
        { title: "Read your rules", value: `${modelled} of ${rules.length}`, sub: "rules modelled from your shops, your brief, the café contract and the fee schedules", ai: true },
        { title: "Build one model", value: `${catalog.length} products`, sub: `and ${promos.length} promos across 4 channels, with dated fee versions, in whole rupiah`, ai: false },
        { title: "Check every cart", value: formatCount(run.evaluated), sub: hydrated ? `carts priced in ${formatMs(run.ms)}. ${formatCount(run.failing)} miss the margin rule.` : `carts priced. ${formatCount(run.failing)} miss the margin rule.`, ai: false },
        { title: "Replay on a sandbox checkout", value: run.leaks.length ? `${confirmedCount} of ${run.leaks.length}` : run.claim.kind === "clean" ? "All agree" : "Disagree", sub: `leaks reproduced. ${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree within Rp1.`, ai: false },
        { title: "Price your past orders", value: formatCount(run.history.orders), sub: `orders from the last 30 days. ${formatCount(run.history.under.length)} are under the rule, ${formatRp(run.history.short_rp)} short.`, ai: false },
        { title: "Explain and fix", value: String(run.leaks.length), sub: "leaks, each with a plain-language reason and the smallest fix that keeps your golden carts", ai: true },
      ]
    : [];

  return (
    <>
      <PageHeader
        title="How MarginProof checks your shop."
        description="The AI reads your rules and writes the explanations. Every rupiah is computed by the engine and replayed on a sandbox checkout, a second implementation of the same rules. Not yet checked against a live store."
      />

      <section className="mb-8 animate-rise overflow-hidden rounded-card border border-hairline bg-white">
        <header className="px-5 pt-4 pb-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">The last check, step by step</h2>
        </header>
        <ol className="grid gap-px border-t border-hairline bg-hairline sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((st, i) => (
            <li key={st.title} className="bg-white px-5 py-4">
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                {i + 1}. {st.title}
                {st.ai && <span className="rounded-[5px] bg-blue-soft px-1.5 py-px text-[10.5px] font-semibold text-blue">AI</span>}
              </p>
              <p className="mt-1 text-[24px] leading-none figure">{st.value}</p>
              <p className="mt-1.5 text-[12.5px] text-muted">{st.sub}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="mb-10 grid gap-4 lg:grid-cols-2">
        <Card title="Where the AI works">
          <ul className="space-y-2.5 px-5 pb-5 text-[14px] text-body">
            <li className="flex gap-2">
              <AiIcon size={16} className="mt-0.5 shrink-0 text-blue" />
              Reads promos, contracts and fee announcements written in everyday Indonesian or English. Every value it reads quotes the words it came from.
            </li>
            <li className="flex gap-2">
              <AiIcon size={16} className="mt-0.5 shrink-0 text-blue" />
              Writes the reason behind each leak. The numbers in it are filled in by the engine.
            </li>
            <li className="flex gap-2">
              <AiIcon size={16} className="mt-0.5 shrink-0 text-blue" />
              Marks a rule for your review when the words are unclear, instead of guessing.
            </li>
          </ul>
        </Card>
        <Card title="Where it does not">
          <ul className="space-y-2.5 px-5 pb-5 text-[14px] text-body">
            <li>Prices, fees, shipping and margins are computed by the engine, in whole rupiah.</li>
            <li>A leak counts only when a separately written checkout reproduces it within Rp1.</li>
            <li>
              The claim covers every cart of 1–{MAX_UNITS} units on the shops and marketplaces and 1–{B2B_MAX_UNITS} units for B2B, with every code combination, both customer tiers and all three
              shipping zones.
            </li>
          </ul>
        </Card>
      </div>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] display">Why not just test a few carts?</h2>
          <p className="mt-1 max-w-[640px] text-[14px] text-muted">The same rules, three ways to look for leaks, run here in your browser. A leak counts only when one of its carts breaks the rule.</p>
        </div>
        <Button icon={running ? LoaderCircle : Play} onClick={compare} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
          {running ? "Running…" : res ? "Run again" : "Run the comparison"}
        </Button>
      </div>

      {!res ? (
        <div className="animate-rise rounded-card border border-hairline p-12 text-center">
          <p className="text-[19px] display">{running ? "Running all three…" : "Run the comparison to see the scoreboard."}</p>
          <p className="mt-2 text-[14px] text-muted">A QA test plan, 10,000 random orders, and the full check. It takes about a second.</p>
        </div>
      ) : (
        <>
          <Card className="mb-6 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px]">
                <thead>
                  <tr>
                    <th className={th}>Method</th>
                    <th className={cx(th, "text-right")}>Carts tried</th>
                    <th className={cx(th, "text-right")}>Leaks found</th>
                    <th className={cx(th, "text-right")}>Furthest below rule</th>
                    <th className={cx(th, "text-center")}>Smallest cart</th>
                    <th className={cx(th, "text-center")}>Shows none are left</th>
                    <th className={cx(th, "text-right")}>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const total = res.exhaustive.leaks.length;
                    return (
                      <tr key={r.method} className={cx(r.minimal && "bg-blue-soft/40")}>
                        <td className={cx(td, "py-3")}>
                          <p className="font-medium">{r.method}</p>
                          <p className="text-[12.5px] text-muted">{r.setup}</p>
                        </td>
                        <td className={cx(td, "num text-right")}>{formatCount(r.tried)}</td>
                        <td className={cx(td, "num text-right font-medium", r.found.length === total ? "text-safe" : r.found.length ? "text-review" : "text-loss")}>
                          {r.found.length} of {total}
                        </td>
                        <td className={cx(td, "num text-right")}>
                          {r.worst ? formatRp(r.worst) : "—"}
                          {r.proves && <span className="ml-1.5 text-[12px] text-muted">exact</span>}
                        </td>
                        <td className={cx(td, "text-center")}>
                          <span className="inline-flex">{r.minimal ? <Yes /> : <No />}</span>
                        </td>
                        <td className={cx(td, "text-center")}>
                          <span className="inline-flex">{r.proves ? <Yes /> : <No />}</span>
                        </td>
                        <td className={cx(td, "num text-right")}>{formatMs(r.ms)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
            <Card title="Which leaks each method found">
              <ul>
                {res.exhaustive.leaks.map((l) => (
                  <li key={l.key} className="flex flex-wrap items-center gap-3 border-t border-hairline px-5 py-3.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium">{leakCopy(l, model).title}</span>
                      <span className="text-[12.5px] text-muted">
                        {channelName[l.channel]} · {formatCount(l.carts)} of {formatCount(res.exhaustive.evaluated)} carts
                      </span>
                    </span>
                    <span className="flex gap-1.5">
                      <Badge tone={res.qa.found.includes(l.key) ? "safe" : "inactive"} icon={false}>
                        QA plan
                      </Badge>
                      <Badge tone={res.fuzz.found.includes(l.key) ? "safe" : "inactive"} icon={false}>
                        Fuzzing
                      </Badge>
                      <Badge tone="safe" icon={false}>
                        MarginProof
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card title="How to read this">
              <div className="space-y-3 px-5 pb-5 text-[13.5px] leading-relaxed text-body">
                <p>
                  On a catalogue this small, random orders hit leaks that many carts share. Fuzzing still cannot tell whether its costliest order is the costliest there is, which cart is the
                  smallest one, or that nothing is left after a fix. A run that finds nothing proves nothing.
                </p>
                <p className="text-muted">
                  Model and sandbox checkout agree on {formatCount(res.agree.agree)} of {formatCount(res.agree.total)} edge-case carts. A one-prompt LLM baseline joins this table once the AI service is
                  connected.
                </p>
              </div>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
