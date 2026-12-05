"use client";

import { Fragment, useEffect, useState } from "react";
import { Check, CircleSlash, TriangleAlert } from "lucide-react";
import { AiIcon, SearchIcon } from "@/components/icons";
import { Badge, Button, Card, CodeBlock, cx, Drawer, PageHeader, Segmented, td, th, Tooltip } from "@/components/ui";
import { aiSuggestions, rules, sourceFiles, type SourceKey, type SourceKind } from "@/lib/mock/rules";
import type { Rule, RuleStatus, Tone } from "@/lib/types";

/** Time between one sentence being marked and the next (the reading rhythm). */
const STEP = 360;
/** Files whose translation has already played this session: switching back to them does not replay. */
const played = new Set<SourceKey>();

const kindCopy: Record<SourceKind, { badge: string; tone: Tone; note: string; verb: string }> = {
  ai: { badge: "Read by AI", tone: "info", note: "Written in everyday language, so the AI reads it: each sentence becomes a rule, and the rule quotes the words it came from.", verb: "Read" },
  code: { badge: "Imported from Shopify", tone: "inactive", note: "Imported straight from your shop. It is already structured, so no AI is needed and none is used.", verb: "Imported" },
  library: { badge: "Kept up to date for you", tone: "inactive", note: "Marketplace fees, updated by MarginProof when Shopee or TikTok Shop change them. Demo values.", verb: "Up to date" },
};

const statusBadge: Record<RuleStatus, { tone: Tone; label: string }> = {
  modelled: { tone: "safe", label: "Modelled" },
  needs_review: { tone: "review", label: "Needs review" },
  not_modelled: { tone: "inactive", label: "Not modelled" },
};

function checksFor(r: Rule, kind: SourceKind): { label: string; tone: "safe" | "review" | "inactive" }[] {
  if (r.status === "not_modelled") return [{ label: "Quote found", tone: "safe" }, { label: "Not modelled", tone: "inactive" }];
  const base = [
    { label: kindCopy[kind].verb, tone: "safe" as const },
    { label: "Schema", tone: "safe" as const },
    { label: "Units", tone: "safe" as const },
    { label: "Quote found", tone: "safe" as const },
  ];
  return r.status === "needs_review" ? [...base, { label: "Base unclear", tone: "review" as const }] : base;
}

function CheckChip({ label, tone, delay, animate }: { label: string; tone: "safe" | "review" | "inactive"; delay: number; animate: boolean }) {
  const Icon = tone === "safe" ? Check : tone === "review" ? TriangleAlert : CircleSlash;
  return (
    <span
      className={cx(
        "inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[11.5px] font-medium",
        tone === "safe" ? "bg-safe-bg text-safe" : tone === "review" ? "bg-review-bg text-review" : "bg-inactive-bg text-inactive",
        animate && "animate-pop",
      )}
      style={animate ? { animationDelay: `${delay}ms` } : undefined}
    >
      <Icon size={11} strokeWidth={2.5} />
      {label}
    </span>
  );
}

/** The source text with every mapped span marked; the active rule's span is underlined in blue. */
function SourceText({ text, items, active, onActive, animate }: { text: string; items: Rule[]; active: string | null; onActive: (id: string | null) => void; animate: boolean }) {
  const spans = [...items].sort((a, b) => a.source.span[0] - b.source.span[0]);
  const order = new Map(items.map((r, i) => [r.id, i]));
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const r of spans) {
    const [s, e] = r.source.span;
    if (s < at) continue; // overlapping quotes: the first one wins
    out.push(<Fragment key={`t${s}`}>{text.slice(at, s)}</Fragment>);
    out.push(
      <mark
        key={r.id}
        data-status={r.status}
        data-active={active === r.id}
        onMouseEnter={() => onActive(r.id)}
        onMouseLeave={() => onActive(null)}
        className={cx("mark-hl", animate && "animate-highlight")}
        style={animate ? { animationDelay: `${(order.get(r.id) ?? 0) * STEP}ms` } : undefined}
      >
        {text.slice(s, e)}
      </mark>,
    );
    at = e;
  }
  out.push(<Fragment key="end">{text.slice(at)}</Fragment>);
  return <pre className="font-sans text-[14px] leading-[1.85] whitespace-pre-wrap text-body">{out}</pre>;
}

export default function TranslatePage() {
  const [key, setKey] = useState<SourceKey>("brief");
  const [run, setRun] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"source" | "table">("source");
  const [open, setOpen] = useState<Rule | null>(null);

  const file = sourceFiles[key];
  const kind = kindCopy[file.kind];
  const items = rules.filter((r) => r.source.file === file.file);
  const animate = run > 0 || !played.has(key);
  useEffect(() => {
    played.add(key);
  }, [key]);

  const aiFiles = Object.values(sourceFiles).filter((f) => f.kind === "ai");
  const aiRules = rules.filter((r) => aiFiles.some((f) => f.file === r.source.file));
  const modelled = rules.filter((r) => r.status === "modelled" || accepted.has(r.id)).length;

  return (
    <>
      <PageHeader
        title="Every rule, traced to its source."
        description="Everything that decides an order’s price, from your shops, your brief, your café contract and the marketplace fee schedules. The AI reads the parts written in everyday language; every rule shows the exact words it came from."
        action={
          <Button icon={AiIcon} onClick={() => setRun((r) => r + 1)}>
            Translate again
          </Button>
        }
      />

      {/* Who does what: the AI reads, code checks, the engine decides. */}
      <ol className="mb-6 grid animate-rise gap-px overflow-hidden rounded-card border border-hairline bg-hairline md:grid-cols-3">
        {[
          { icon: <AiIcon size={18} />, title: "Read by AI", value: `${aiRules.length} sentences`, sub: "from your brief and your café contract", tint: "text-blue bg-blue-soft" },
          { icon: <Check size={16} strokeWidth={2} />, title: "Double-checked", value: `${rules.length} rules`, sub: "every rule must quote real words and sane numbers", tint: "text-safe bg-safe-bg" },
          { icon: <SearchIcon size={18} />, title: "Used in every check", value: `${modelled} rules`, sub: `${rules.length - modelled} need your eyes before they count`, tint: "text-ink bg-wash" },
        ].map((s, i) => (
          <li key={s.title} className="flex items-center gap-3.5 bg-white px-5 py-4">
            <span className={cx("grid size-9 shrink-0 place-items-center rounded-[10px]", s.tint)}>{s.icon}</span>
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-muted">
                {i + 1}. {s.title}
              </span>
              <span key={s.value} className="block animate-settle text-[17px] figure">
                {s.value}
              </span>
              <span className="block truncate text-[12px] text-muted">{s.sub}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: "source", label: "By source" },
            { value: "table", label: "All rules" },
          ]}
        />
      </div>

      {view === "table" ? (
        <RulesTable accepted={accepted} onOpen={setOpen} />
      ) : (
      <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label="Source file"
          value={key}
          onChange={(k) => {
            setKey(k);
            setActive(null);
          }}
          options={(Object.keys(sourceFiles) as SourceKey[]).map((k) => ({ value: k, label: sourceFiles[k].label }))}
        />
        <Badge tone={kind.tone}>{kind.badge}</Badge>
      </div>

      <div key={`${key}-${run}`} className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr]">
        {/* Source */}
        <section className="animate-rise rounded-card border border-hairline bg-white lg:sticky lg:top-0">
          <header className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-3.5">
            <span className="truncate font-mono text-[12px] text-body">{file.file}</span>
            <span className="shrink-0 text-[12px] text-muted">
              {items.length} quotes · {items.filter((r) => r.status !== "not_modelled").length} turned into rules
            </span>
          </header>
          <div className="px-5 py-4">
            <SourceText text={file.text} items={items} active={active} onActive={setActive} animate={animate} />
          </div>
          <p className="border-t border-hairline px-5 py-3 text-[12.5px] text-muted">{kind.note}</p>
        </section>

        {/* Extracted rules */}
        <div className="flex flex-col gap-2.5">
          {items.map((r, i) => {
            const isAccepted = accepted.has(r.id);
            const status: RuleStatus = isAccepted ? "modelled" : r.status;
            const suggestion = aiSuggestions[r.id];
            const t = i * STEP;
            return (
              <article
                key={r.id}
                onMouseEnter={() => setActive(r.id)}
                onMouseLeave={() => setActive(null)}
                className={cx(
                  "rounded-card border bg-white p-4 transition-[border-color,box-shadow] duration-160 ease-out",
                  active === r.id ? "border-blue/45 shadow-[0_0_0_3px_var(--color-blue-soft)]" : "border-hairline",
                  animate && "animate-arrive",
                )}
                style={animate ? { animationDelay: `${t + 140}ms` } : undefined}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-semibold tracking-[-0.02em]">{r.name}</p>
                    <p className="font-mono text-[11px] text-muted">{r.id}</p>
                  </div>
                  <span key={status} className="animate-settle">
                    <Badge tone={statusBadge[status].tone}>{isAccepted ? "Modelled · accepted by you" : statusBadge[status].label}</Badge>
                  </span>
                </div>

                <p className="mt-2 text-[13.5px] text-body">“{r.source.text.slice(...r.source.span)}”</p>
                {r.status !== "not_modelled" && (
                  <details className="group/d mt-2.5">
                    <summary className="w-fit cursor-pointer list-none text-[12.5px] font-medium text-muted transition-colors duration-160 hover:text-ink">
                      <span className="group-open/d:hidden">How the engine reads it</span>
                      <span className="hidden group-open/d:inline">Hide</span>
                    </summary>
                    <p className="mt-2 animate-settle rounded-[8px] bg-wash px-3 py-2 font-mono text-[11.5px] leading-relaxed text-body">{isAccepted && suggestion ? suggestion.to : r.formal}</p>
                  </details>
                )}
                {r.reason && !isAccepted && <p className="mt-2.5 text-[13px] text-muted">{r.reason}</p>}

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(isAccepted ? checksFor({ ...r, status: "modelled" }, file.kind) : checksFor(r, file.kind)).map((c, j) => (
                    <CheckChip key={c.label} {...c} animate={animate} delay={t + 280 + j * 50} />
                  ))}
                </div>

                {suggestion && !isAccepted && !kept.has(r.id) && (
                  <div className="mt-3.5 rounded-panel border border-blue/20 bg-blue-soft/50 p-3.5">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-blue">
                      <AiIcon size={14} />
                      Suggested by AI
                    </p>
                    <p className="mt-1.5 text-[13.5px] text-ink">{suggestion.sentence}</p>
                    <div className="mt-2.5 overflow-hidden rounded-[8px] border border-hairline bg-white font-mono text-[11.5px]">
                      <p className="bg-loss-bg/60 px-3 py-1.5 text-loss">− {suggestion.from}</p>
                      <p className="bg-safe-bg/60 px-3 py-1.5 text-safe">+ {suggestion.to}</p>
                    </div>
                    <div className="mt-3 flex gap-1.5">
                      <Button className="h-8 px-3 text-[13px]" onClick={() => setAccepted((s) => new Set(s).add(r.id))}>
                        Accept
                      </Button>
                      <Button variant="ghost" onClick={() => setKept((s) => new Set(s).add(r.id))}>
                        Keep for review
                      </Button>
                    </div>
                    <p className="mt-2 text-[11.5px] text-muted">Accepting changes the model, so the next margin check re-verifies it against checkout.</p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
      </>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} eyebrow={open?.source.file} title={open?.name ?? ""}>
        {open && (
          <div className="space-y-6">
            <div>
              <p className="micro mb-2.5">Source text</p>
              <p className="rounded-panel border border-hairline p-4 text-[14px] leading-relaxed whitespace-pre-wrap text-body">
                {open.source.text.slice(0, open.source.span[0])}
                <mark className="rounded-[3px] bg-blue-soft px-0.5 text-ink">{open.source.text.slice(...open.source.span)}</mark>
                {open.source.text.slice(open.source.span[1])}
              </p>
            </div>
            <div>
              <p className="micro mb-2.5">How the engine reads it</p>
              <CodeBlock code={accepted.has(open.id) && aiSuggestions[open.id] ? aiSuggestions[open.id].to : open.formal} label="formal" />
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}

const channelLabel: Record<Rule["channel"], string> = { own_store: "Own store", shopee: "Shopee", tiktok: "TikTok Shop", b2b: "B2B", all: "All channels" };

function RulesTable({ accepted, onOpen }: { accepted: Set<string>; onOpen: (r: Rule) => void }) {
  return (
    <Card className="animate-rise overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px]">
          <thead>
            <tr>
              <th className={th}>Rule</th>
              <th className={th}>Channel</th>
              <th className={th}>How the engine reads it</th>
              <th className={th}>Source</th>
              <th className={th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => {
              const status: RuleStatus = accepted.has(r.id) ? "modelled" : r.status;
              return (
                <tr key={r.id} className="transition-colors hover:bg-wash/60">
                  <td className={cx(td, "py-3")}>
                    <p className="font-medium">{r.name}</p>
                    <p className="font-mono text-[11px] text-muted">{r.id}</p>
                  </td>
                  <td className={cx(td, "text-[13px] whitespace-nowrap text-body")}>{channelLabel[r.channel]}</td>
                  <td className={cx(td, "max-w-[300px] py-3 font-mono text-[11.5px] text-body")}>{accepted.has(r.id) && aiSuggestions[r.id] ? aiSuggestions[r.id].to : r.formal}</td>
                  <td className={cx(td, "max-w-[300px] py-3")}>
                    <button onClick={() => onOpen(r)} className="group block text-left">
                      <span className="block text-[12.5px] text-muted group-hover:text-blue">{r.source.file}</span>
                      <span className="line-clamp-1 text-[13.5px] text-body">“{r.source.text.slice(...r.source.span)}”</span>
                    </button>
                  </td>
                  <td className={td}>
                    <Tooltip content={r.reason ?? ""}>
                      <span tabIndex={r.reason ? 0 : undefined} className="inline-flex">
                        <Badge tone={statusBadge[status].tone}>{statusBadge[status].label}</Badge>
                      </span>
                    </Tooltip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
