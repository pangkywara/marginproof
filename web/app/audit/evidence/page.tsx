"use client";

import { useMemo } from "react";
import { Check, FileDown, Printer, ShieldCheck, TriangleAlert } from "lucide-react";
import { useCheck, useHydrated } from "@/components/check-state";
import { Badge, Button, ButtonLink, Card, cx, PageHeader, td, th } from "@/components/ui";
import { baseModel, channelName } from "@/lib/engine/data";
import { leakCopy, orderPills } from "@/lib/engine/explain-leak";
import { goldenCarts, goldenHolds } from "@/lib/engine/fixes";
import { checkHistory } from "@/lib/engine/history";
import { B2B_MAX_UNITS, MAX_UNITS, searchLeaks, shortfall, type Leak } from "@/lib/engine/search";
import { formatCount, formatMs, formatRp } from "@/lib/format";
import { rules } from "@/lib/mock/rules";
import { seller } from "@/lib/mock/workspace";

let base: Leak[] | null = null;

const bounds = [
  `Every cart of 1–${MAX_UNITS} units on the own store, Shopee and TikTok Shop`,
  `B2B orders of 1–${B2B_MAX_UNITS} units with every rep discount the contract allows`,
  "Every combination of discount codes, both customer tiers and all three shipping zones",
  "The Shopee programme fee from 2 May 2026, the TikTok Shop logistics fee from 1 May 2026 and its dynamic commission capped at Rp60.000 per item from 16 Sep 2026",
];

export default function EvidencePage() {
  const { run, model, applied, source } = useCheck();
  const hydrated = useHydrated();
  const before = useMemo(() => {
    base ??= searchLeaks(baseModel).leaks;
    return { leaks: base, history: checkHistory(baseModel, source.orders, base) };
  }, [source]);

  if (!run) return null;
  const open = new Set(run.leaks.map((l) => l.key));
  const outside = rules.filter((r) => r.status !== "modelled");
  const modelled = rules.length - outside.length;
  const clean = run.claim.kind === "clean";
  const headline = clean ? "No leak within the modelled rules." : run.claim.kind === "discrepancy" ? "Model and checkout disagree. No claim yet." : `${run.leaks.length} leak${run.leaks.length > 1 ? "s" : ""} remain.`;
  const when = hydrated ? run.at.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

  function markdown() {
    const lines = [
      `# Evidence report · ${seller.name}`,
      when && `Checked ${when}`,
      "",
      `**Claim:** ${headline}`,
      "",
      "## What was checked",
      `- ${formatCount(run!.evaluated)} carts, ${formatCount(run!.failing)} under the margin rule`,
      ...bounds.map((b) => `- ${b}`),
      `- ${modelled} of ${rules.length} rules modelled`,
      `- ${formatCount(run!.agreement.agree)} of ${formatCount(run!.agreement.total)} edge-case carts agree with the sandbox checkout, within Rp1`,
      "",
      "## Leaks in the rules as imported",
      ...before.leaks.map((l) => {
        const m = before.history.byLeak[l.key];
        return `- ${leakCopy(l, model).title} (${channelName[l.channel]}): costliest order ${formatRp(l.worst.priced.net_rp)}, ${formatRp(shortfall(l.worst))} below the rule; ${m ? `${m.orders} past orders, ${formatRp(m.short_rp)} short` : "no past orders"}. ${open.has(l.key) ? "Open" : "Closed"}.`;
      }),
      "",
      "## Fixes applied",
      ...(applied.length ? applied.flatMap((f) => [`- ${f.sentence}`, `  - In ${f.how.where}: ${f.how.steps.join(" → ")}`]) : ["- None"]),
      "",
      "## Golden carts",
      ...goldenCarts.map((g) => `- ${g.id} ${g.cart}: ${goldenHolds(model, g) ? g.expect : "broken by the fixes"}`),
      "",
      "## Past orders",
      `- ${source.name}: ${formatCount(run!.history.orders)} orders`,
      `- Rules as imported: ${formatCount(before.history.under.length)} under the rule, ${formatRp(before.history.short_rp)} short`,
      applied.length ? `- With the fixes: ${formatCount(run!.history.under.length)} under the rule, ${formatRp(run!.history.short_rp)} short` : "",
      "",
      "## Outside the claim",
      ...outside.map((r) => `- ${r.name}: ${r.reason ?? "not modelled"}`),
      "- Fee values are demo values.",
    ];
    const url = URL.createObjectURL(new Blob([lines.filter((l) => l !== "").join("\n").replace(/\n## /g, "\n\n## ")], { type: "text/markdown" }));
    Object.assign(document.createElement("a"), { href: url, download: "marginproof-evidence.md" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return (
    <>
      <PageHeader
        title="What was checked, and what holds."
        description="A record of the last check to share with your team, your accountant or a marketplace. Every figure comes from the check itself."
        action={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="secondary" icon={FileDown} onClick={markdown}>
              Download
            </Button>
            <Button icon={Printer} onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </div>
        }
      />

      <section className={cx("mb-6 animate-rise rounded-card border p-8", clean ? "border-safe/25 bg-safe-bg/60" : run.claim.kind === "discrepancy" ? "border-review/25 bg-review-bg/60" : "border-loss/25 bg-loss-bg/40")}>
        {clean ? <ShieldCheck className="text-safe" size={26} strokeWidth={1.5} /> : <TriangleAlert className={run.claim.kind === "discrepancy" ? "text-review" : "text-loss"} size={26} strokeWidth={1.5} />}
        <p className="mt-4 text-[28px] display">{headline}</p>
        <p className="mt-2 text-[14px] text-muted">
          {seller.name} · {when || "—"} · {applied.length ? `${applied.length} fixes applied` : "rules as imported"}
        </p>
        {run.claim.kind === "leaks" && (
          <ButtonLink href="/audit/fix" variant="secondary" className="mt-5 print:hidden">
            Choose fixes
          </ButtonLink>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="What was checked">
          <ul className="space-y-2.5 px-5 pb-5 text-[14px] text-body">
            <li className="num">
              <span className="font-medium">{formatCount(run.evaluated)} carts</span>, {formatCount(run.failing)} under the margin rule{hydrated && `, in ${formatMs(run.ms)}`}
            </li>
            {bounds.map((b) => (
              <li key={b}>{b}</li>
            ))}
            <li>
              {modelled} of {rules.length} rules modelled
            </li>
            <li className="num">
              {formatCount(run.agreement.agree)} of {formatCount(run.agreement.total)} edge-case carts agree with the sandbox checkout, within Rp1
            </li>
          </ul>
        </Card>

        <Card title="Past orders">
          <div className="grid grid-cols-2 gap-px border-t border-hairline bg-hairline">
            <div className="bg-white px-5 py-4">
              <p className="text-[12.5px] text-muted">Rules as imported</p>
              <p className="mt-1 text-[22px] leading-none text-loss figure">{formatRp(before.history.short_rp)}</p>
              <p className="num mt-1.5 text-[12.5px] text-muted">
                {formatCount(before.history.under.length)} of {formatCount(before.history.orders)} orders under the rule
              </p>
            </div>
            <div className="bg-white px-5 py-4">
              <p className="text-[12.5px] text-muted">{applied.length ? "With the fixes" : "No fixes applied"}</p>
              <p className={cx("mt-1 text-[22px] leading-none figure", run.history.short_rp ? "text-loss" : "text-safe")}>{formatRp(run.history.short_rp)}</p>
              <p className="num mt-1.5 text-[12.5px] text-muted">
                {formatCount(run.history.under.length)} of {formatCount(run.history.orders)} orders under the rule
              </p>
            </div>
          </div>
          <p className="px-5 py-3 text-[12.5px] text-muted">{source.name}. Short of the rule means the margin the order missed.</p>
        </Card>
      </div>

      <Card title="Leaks in the rules as imported" className="mt-4 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead>
              <tr>
                <th className={th}>Leak</th>
                <th className={th}>Smallest cart</th>
                <th className={cx(th, "text-right")}>Costliest order</th>
                <th className={cx(th, "text-right")}>Past orders</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {before.leaks.map((l) => {
                const m = before.history.byLeak[l.key];
                const isOpen = open.has(l.key);
                return (
                  <tr key={l.key}>
                    <td className={cx(td, "py-3")}>
                      <p className="font-medium">{leakCopy(l, model).title}</p>
                      <p className="text-[12.5px] text-muted">{channelName[l.channel]}</p>
                    </td>
                    <td className={cx(td, "max-w-[260px] py-3 text-[13px] text-body")}>{orderPills(l.minimal.order, baseModel).join(" · ")}</td>
                    <td className={cx(td, "num text-right", l.worst.priced.net_rp < 0 && "text-loss")}>{formatRp(l.worst.priced.net_rp)}</td>
                    <td className={cx(td, "num text-right text-[13.5px]")}>{m ? `${m.orders} · ${formatRp(m.short_rp)}` : "—"}</td>
                    <td className={td}>{isOpen ? <Badge tone="loss">Open</Badge> : <Badge tone="safe">Closed</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        <Card title="Fixes applied">
          {applied.length === 0 ? (
            <p className="px-5 pb-5 text-[14px] text-muted">No fixes applied. Choose them in Fixes and check again.</p>
          ) : (
            <ol className="px-5 pb-5">
              {applied.map((f, i) => (
                <li key={f.id} className="border-t border-hairline py-3.5 first:border-t-0 first:pt-0">
                  <p className="text-[14.5px] font-medium">
                    {i + 1}. {f.sentence}
                  </p>
                  <p className="mt-1 text-[13px] text-muted">
                    In {f.how.where}, {f.how.steps.join(" → ")}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title="Golden carts">
          <ul>
            {goldenCarts.map((g) => {
              const ok = goldenHolds(model, g);
              return (
                <li key={g.id} className="flex gap-3 border-t border-hairline px-5 py-3.5">
                  <span className={cx("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", ok ? "bg-safe-bg text-safe" : "bg-review-bg text-review")}>
                    {ok ? <Check size={11} strokeWidth={2.5} /> : <TriangleAlert size={11} strokeWidth={2.25} />}
                  </span>
                  <span className="text-[13.5px]">
                    <span className="block font-medium">
                      <span className="mr-1.5 font-mono text-[11px] text-muted">{g.id}</span>
                      {g.cart}
                    </span>
                    <span className={ok ? "text-muted" : "text-review"}>{ok ? g.expect : "Broken by the fixes"}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card title="Outside the claim" className="mt-4">
        <ul className="space-y-2 px-5 pb-5 text-[14px] text-body">
          {outside.map((r) => (
            <li key={r.id}>
              <span className="font-medium">{r.name}</span>
              <span className="text-muted"> · {r.reason}</span>
            </li>
          ))}
          <li className="text-muted">Fee values are demo values. The sandbox checkout is a second implementation of the same rules, not a live store. Carts beyond the bounds above are not part of the claim.</li>
        </ul>
      </Card>
    </>
  );
}
