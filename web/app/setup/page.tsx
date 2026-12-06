"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, FileSpreadsheet, LoaderCircle, Play } from "lucide-react";
import { useCheck } from "@/components/check-state";
import { AiIcon } from "@/components/icons";
import { Badge, Button, ButtonLink, cx, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui";
import { costSheet, outsidePromoSample, salesChannels } from "@/lib/mock/workspace";
import { catalog, promos } from "@/lib/engine/data";
import { rules } from "@/lib/mock/rules";

const fromBrief = rules.filter((r) => r.source.file === "promo_brief_desember.txt").length;

/** A blank cost sheet with the columns MarginProof reads, plus one example row. */
function downloadTemplate() {
  const g = catalog[0];
  const csv = ["nama_produk,SKU,harga_modal,berat_gr,kategori", `${g.name},${g.sku},${g.hpp_rp},${g.weight_g},${g.cls}`].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: "marginproof-cost-template.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function Step({ n, done, title, sub, children, delay }: { n: number; done: boolean; title: string; sub: string; children: React.ReactNode; delay: number }) {
  return (
    <li className="group relative grid animate-rise grid-cols-[32px_1fr] gap-x-4 pb-8 last:pb-0" style={{ animationDelay: `${delay}ms` }}>
      {/* the line that ties the steps together */}
      <span aria-hidden className="absolute top-9 bottom-1 left-[15.5px] w-px bg-hairline group-last:hidden" />
      <span
        key={String(done)}
        className={cx("relative z-10 grid size-8 animate-pop place-items-center rounded-full text-[13px] font-semibold", done ? "bg-safe text-white" : "border border-hairline-strong bg-white text-ink")}
      >
        {done ? <Check size={15} strokeWidth={2.5} /> : n}
      </span>
      <div className="min-w-0">
        <h2 className="pt-1 text-[16px] font-semibold tracking-[-0.02em]">{title}</h2>
        <p className="mt-0.5 mb-4 text-[13.5px] text-muted">{sub}</p>
        {children}
      </div>
    </li>
  );
}

export default function SetupPage() {
  const router = useRouter();
  const { runCheck, status } = useCheck();
  const [connected, setConnected] = useState(() => Object.fromEntries(salesChannels.map((c) => [c.id, c.connected])));
  const [connecting, setConnecting] = useState<string | null>(null);
  const [mapping, setMapping] = useState(() => costSheet.columns.map((c) => c.field));
  const [promoText, setPromoText] = useState(outsidePromoSample);

  function connect(id: string) {
    setConnecting(id);
    // Prototype: simulated OAuth hand-off; the real flow opens the marketplace's consent screen.
    setTimeout(() => {
      setConnected((c) => ({ ...c, [id]: true }));
      setConnecting(null);
    }, 1200);
  }

  const shops = salesChannels.filter((c) => connected[c.id]).length;
  const matched = mapping.filter((f) => f !== "Skip").length;

  return (
    <>
      <PageHeader
        title="Connect your shop."
        description="Three steps, about five minutes. Connect where you sell, add your cost spreadsheet, and run the check."
        action={
          <Button
            icon={status === "running" ? LoaderCircle : Play}
            className={cx(status === "running" && "[&>svg]:animate-spin")}
            disabled={status === "running"}
            onClick={async () => {
              await runCheck();
              router.push("/audit");
            }}
          >
            {status === "running" ? "Checking…" : "Run margin check"}
          </Button>
        }
      />

      <ol className="max-w-[880px]">
        <Step n={1} done={shops > 0} title="Connect where you sell" sub="We import your vouchers, discounts and fee tier. Nothing is changed in your shop. In this prototype the connection is simulated." delay={0}>
          <ul className="overflow-hidden rounded-card border border-hairline bg-white">
            {salesChannels.map((c) => {
              const on = connected[c.id];
              return (
                <li key={c.id} className="flex items-center gap-3.5 border-t border-hairline px-4 py-3.5 first:border-t-0">
                  <span className="grid size-9 shrink-0 place-items-center rounded-[10px] text-[14px] font-semibold text-white" style={{ background: c.color }}>
                    {c.mark}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{c.name}</span>
                    <span key={String(on)} className="block animate-settle truncate text-[12.5px] text-muted">
                      {on ? `${c.what === "Not connected yet" ? "Connected" : c.what} · imported ${c.imported}` : c.what}
                    </span>
                  </span>
                  {on ? (
                    <span key="on" className="animate-settle">
                      <Badge tone="safe">Connected</Badge>
                    </span>
                  ) : (
                    <Button
                      variant="secondary"
                      className="h-9 px-3.5 text-[13px]"
                      icon={connecting === c.id ? LoaderCircle : undefined}
                      disabled={connecting === c.id}
                      onClick={() => connect(c.id)}
                    >
                      {connecting === c.id ? "Connecting…" : "Connect"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[13px] text-muted">
            Sell to cafés or resellers? Add a photo or PDF of the contract and the AI reads the rebate and discount terms.{" "}
            <ButtonLink href="/rules" variant="ghost" className="-ml-2 inline-flex h-7 px-2 align-middle text-blue">
              See the café contract
            </ButtonLink>
          </p>
        </Step>

        <Step n={2} done={matched >= 3} title="Add your product costs (HPP)" sub="Use the spreadsheet you already keep, in any layout. The AI matches the columns and you confirm them." delay={60}>
          <section className="overflow-hidden rounded-card border border-hairline bg-white">
            <header className="flex flex-wrap items-center gap-3 border-b border-hairline px-4 py-3">
              <span className="grid size-9 place-items-center rounded-[10px] bg-safe-bg text-safe">
                <FileSpreadsheet size={18} strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">{costSheet.file}</span>
                <span className="block text-[12.5px] text-muted">{costSheet.rows} products · Excel</span>
              </span>
              <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
                <AiIcon size={14} className="text-blue" />
                <span key={matched} className="animate-settle">
                  {costSheet.columns.length} columns found · {matched} matched by AI
                </span>
              </span>
            </header>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13.5px]">
              <thead>
                <tr className="bg-wash text-left text-[12px] font-medium text-muted">
                  <th className="h-9 px-4 font-medium">Your column</th>
                  <th className="h-9 px-4 font-medium">Example</th>
                  <th className="h-9 px-4 font-medium">MarginProof uses it as</th>
                </tr>
              </thead>
              <tbody>
                {costSheet.columns.map((c, i) => (
                  <tr key={c.theirs} className="border-t border-hairline">
                    <td className="h-12 px-4 font-medium">{c.theirs}</td>
                    <td className="h-12 px-4 text-muted tabular-nums">{c.sample}</td>
                    <td className="h-12 px-4">
                      <span className="flex items-center gap-2">
                        <Select value={mapping[i]} onValueChange={(v) => setMapping((m) => m.map((x, j) => (j === i ? v : x)))}>
                          <SelectTrigger size="sm" aria-label={`Use ${c.theirs} as`} className={cx("w-[188px]", mapping[i] === "Skip" && "text-muted")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {costSheet.fields.map((f) => (
                              <SelectItem key={f} value={f}>
                                {f === "Skip" ? "Skip (not needed)" : f}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {c.confidence === "medium" && mapping[i] === c.field && <Badge tone="review" icon={false}>Check this one</Badge>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <footer className="flex flex-wrap gap-1 border-t border-hairline px-2 py-2">
              <Button variant="ghost" onClick={downloadTemplate}>
                Download a blank template
              </Button>
            </footer>
          </section>
        </Step>

        <Step n={3} done title="Your promos" sub="Promos set up in your shops come in with step 1. Paste the ones that live elsewhere, like a WhatsApp message or a brief, and each one becomes a rule." delay={120}>
          <div className="mb-3 flex flex-wrap gap-2">
            <Badge tone="safe">{promos.length} imported from your shops</Badge>
            <Badge tone="info">{fromBrief} read by AI from your brief</Badge>
          </div>
          <div className="rounded-card border border-hairline bg-white p-3 transition-[border-color,box-shadow] duration-160 ease-out focus-within:border-blue/50 focus-within:shadow-[0_0_0_3px_var(--color-blue-soft)]">
            <textarea
              value={promoText}
              onChange={(e) => setPromoText(e.target.value)}
              rows={3}
              aria-label="Paste promos from outside your shop"
              className="w-full resize-none bg-transparent px-1 text-[14px] leading-relaxed outline-none"
            />
            <div className="mt-2 flex justify-end">
              <ButtonLink href="/rules" icon={AiIcon} className="h-9 px-3.5 text-[13.5px]">
                Read with AI
              </ButtonLink>
            </div>
          </div>
        </Step>
      </ol>

      <div className="mt-8 flex max-w-[880px] items-center justify-between gap-4 rounded-card border border-hairline bg-wash/60 px-5 py-4">
        <p className="text-[13.5px] text-muted">That&apos;s everything. The check covers every order your promos can create, and prices your last 30 days of orders.</p>
        <ButtonLink href="/check" variant="secondary" icon={ArrowRight}>
          Or check a new promo first
        </ButtonLink>
      </div>
    </>
  );
}
