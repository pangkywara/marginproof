"use client";

import { useState } from "react";
import { Check, LoaderCircle, Minus, Play } from "lucide-react";
import { Badge, Button, Card, cx, PageHeader, td, th } from "@/components/ui";
import { baseModel, channelName } from "@/lib/engine/data";
import { fuzzOrders, qaPlan, runBaseline, type BaselineRun } from "@/lib/engine/baselines";
import { leakCopy } from "@/lib/engine/explain-leak";
import { searchLeaks, shortfall, type SearchResult } from "@/lib/engine/search";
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

export default function BenchmarkPage() {
  const [res, setRes] = useState<Results | null>(null);
  const [running, setRunning] = useState(false);

  function run() {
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

  return (
    <>
      <PageHeader
        title="Why not just test a few carts?"
        description="The same rules, three ways to look for leaks. Every method runs here in your browser on the rules as imported, and a leak counts only when one of its carts actually breaks the rule."
        action={
          <Button icon={running ? LoaderCircle : Play} onClick={run} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
            {running ? "Running…" : res ? "Run again" : "Run the comparison"}
          </Button>
        }
      />

      {!res ? (
        <div className="animate-rise rounded-card border border-hairline p-12 text-center">
          <p className="text-[22px] display">{running ? "Running all three…" : "Run the comparison to see the scoreboard."}</p>
          <p className="mt-2 text-[14px] text-muted">A QA test plan, 10,000 random orders, and the full search. It takes about a second.</p>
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

          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <Card title="Which leaks each method found">
              <ul>
                {res.exhaustive.leaks.map((l) => (
                  <li key={l.key} className="flex flex-wrap items-center gap-3 border-t border-hairline px-5 py-3.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium">{leakCopy(l).title}</span>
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
                  smallest one, or that nothing is left after a fix: a run that finds nothing is not evidence.
                </p>
                <p>
                  MarginProof checks every cart within the bounds and states them: up to 4 units per order on the shops and marketplaces, 1–40 units for B2B, every code combination, both customer tiers
                  and all three shipping zones.
                </p>
                <p className="text-muted">
                  Model and sandbox checkout agree on {formatCount(res.agree.agree)} of {formatCount(res.agree.total)} edge-case carts. A one-prompt LLM baseline joins this table when the AI service is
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
