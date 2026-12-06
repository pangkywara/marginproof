"use client";

/**
 * Agent run: the last check as the steps that made it, with what each step did, who did it (the AI or code) and how
 * long it took. Every number here comes from the run itself; nothing is staged.
 */
import { useEffect, useState } from "react";
import { BookOpenText, Cpu, LoaderCircle, MessageSquareText, Play, Search, ShoppingCart, Wrench } from "lucide-react";
import { useCheck, useHydrated, type CheckRun } from "@/components/check-state";
import { AiIcon } from "@/components/icons";
import { Badge, Button, Card, cx, PageHeader } from "@/components/ui";
import { catalog, channelName, promos, zoneLabel, type Model } from "@/lib/engine/data";
import { B2B_MAX_UNITS, MAX_UNITS } from "@/lib/engine/search";
import { rules } from "@/lib/mock/rules";
import { formatCount, formatMs, formatRp } from "@/lib/format";

type Who = "ai" | "code";
type Tone = "plain" | "good" | "bad" | "warn";
type Line = { at: number; step: string; who: Who; text: string; tone: Tone };
type Reader = { provider: "gemini" | "keyword"; model: string | null } | null;

/** The steps of one run, as log lines with their measured start time (ms from the start of the run). */
function linesFor(run: CheckRun, model: Model, reader: Reader): Line[] {
  const modelled = rules.filter((r) => r.status === "modelled").length;
  const review = rules.filter((r) => r.status === "needs_review").length;
  const outside = rules.filter((r) => r.status === "not_modelled").length;
  const leaks = run.leaks.length;
  const { search_ms, replay_ms, agree_ms, history_ms } = run.stages;
  const agreeAll = run.agreement.agree === run.agreement.total;
  const who = reader?.provider === "gemini" ? `${reader.model}` : "the keyword reader (Gemini off)";
  const readBy: Who = reader?.provider === "gemini" ? "ai" : "code";
  let t = 0;
  const at = (ms: number) => ((t += ms), t - ms);
  return [
    { at: at(0), step: "Read", who: readBy, tone: review ? "warn" : "plain", text: `${modelled} of ${rules.length} rules modelled, read by ${who}. ${review} wait for your review, ${outside} not modelled.` },
    { at: at(0), step: "Checks", who: "code", tone: "plain", text: "Each rule quotes the words it came from; values checked for schema, units and range." },
    {
      at: at(0),
      step: "Build",
      who: "code",
      tone: "plain",
      text: `${catalog.length} products, ${promos.length} promos, 4 channels. Fee versions ${Object.entries(model.fees).map(([k, v]) => `${k}@${v}`).join(", ")}. Whole rupiah, floored at each step.`,
    },
    { at: at(search_ms), step: "Search", who: "code", tone: leaks ? "bad" : "good", text: `Priced ${formatCount(run.evaluated)} carts in ${formatMs(search_ms)}. ${formatCount(run.failing)} break a rule → ${leaks} leak${leaks === 1 ? "" : "s"} by smallest cause.` },
    {
      at: at(replay_ms),
      step: "Sandbox",
      who: "code",
      tone: run.claim.disputed ? "bad" : "good",
      text: leaks
        ? `Replayed ${leaks * 2} carts (smallest and costliest per leak) on the sandbox checkout: ${run.claim.reproduced} of ${leaks} leaks reproduced within Rp1${run.claim.disputed ? `, ${run.claim.disputed} disputed` : ""}.`
        : "No leak to replay.",
    },
    { at: at(agree_ms), step: "Agree", who: "code", tone: agreeAll ? "good" : "bad", text: `${formatCount(run.agreement.agree)} of ${formatCount(run.agreement.total)} edge-case carts agree within Rp1, just under and over every threshold, cap and tier.` },
    {
      at: at(0),
      step: "Repair",
      who: "ai",
      tone: agreeAll && !run.claim.disputed ? "plain" : "warn",
      text:
        agreeAll && !run.claim.disputed
          ? "Nothing to repair: the model and the sandbox checkout agree on every cart."
          : `${formatCount(run.agreement.total - run.agreement.agree)} carts disagree. No claim until they agree. Automatic repair is not built in this prototype yet; the carts are listed for review.`,
    },
    { at: at(history_ms), step: "History", who: "code", tone: run.history.under.length ? "bad" : "good", text: `Priced ${formatCount(run.history.orders)} past orders: ${formatCount(run.history.under.length)} under the rule, ${formatRp(run.history.short_rp)} short.` },
    { at: at(0), step: "Explain", who: "code", tone: "plain", text: `${leaks} explanation${leaks === 1 ? "" : "s"} from templates; every number is filled from the engine.` },
  ];
}

const toneRow: Record<Tone, string> = { plain: "", good: "bg-safe-bg/50", bad: "bg-loss-bg/50", warn: "bg-review-bg/60" };

function WhoTag({ who }: { who: Who }) {
  return who === "ai" ? (
    <span className="inline-flex items-center gap-1 rounded-[5px] bg-blue-soft px-1.5 py-px text-[10.5px] font-semibold text-blue">
      <AiIcon size={11} /> AI
    </span>
  ) : (
    <span className="rounded-[5px] bg-wash px-1.5 py-px text-[10.5px] font-semibold text-muted">Code</span>
  );
}

export default function RunPage() {
  const { status, run, model, runCheck } = useCheck();
  const hydrated = useHydrated();
  const running = status === "running";
  const [reader, setReader] = useState<Reader>(null);

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => (r.ok ? r.json() : null))
      .then(setReader)
      .catch(() => setReader(null));
  }, []);

  const lines = run ? linesFor(run, model, reader) : [];
  const total = run ? run.stages.search_ms + run.stages.replay_ms + run.stages.agree_ms + run.stages.history_ms : 0;
  const agreeAll = run ? run.agreement.agree === run.agreement.total : false;
  const stations = run
    ? [
        { name: "Read", icon: BookOpenText, who: (reader?.provider === "gemini" ? "ai" : "code") as Who, value: `${rules.filter((r) => r.status === "modelled").length} rules` },
        { name: "Build", icon: Cpu, who: "code" as Who, value: "4 models" },
        { name: "Search", icon: Search, who: "code" as Who, value: `${formatCount(run.evaluated)} carts` },
        { name: "Sandbox", icon: ShoppingCart, who: "code" as Who, value: `${formatCount(run.agreement.total + run.leaks.length * 2)} replays` },
        { name: "Repair", icon: Wrench, who: "ai" as Who, value: agreeAll && !run.claim.disputed ? "nothing to fix" : `${formatCount(run.agreement.total - run.agreement.agree)} to fix`, warn: !(agreeAll && !run.claim.disputed) },
        { name: "Explain", icon: MessageSquareText, who: "code" as Who, value: `${run.leaks.length} leaks` },
      ]
    : [];

  return (
    <>
      <PageHeader
        title="How the last check ran."
        description="Each step, who did it and how long it took. The AI reads your rules and writes the words; code builds the model, searches every cart and replays it on the sandbox checkout, a second implementation of the same rules."
        action={
          <Button icon={running ? LoaderCircle : Play} onClick={() => void runCheck()} disabled={running} className={cx(running && "[&>svg]:animate-spin")}>
            {running ? "Checking every cart…" : "Run the check again"}
          </Button>
        }
      />

      {!run ? (
        <div className="animate-rise rounded-card border border-hairline p-12 text-center">
          <p className="text-[22px] display">{running ? "Checking every cart…" : "No check has run yet."}</p>
        </div>
      ) : (
        <>
          <section className="mb-6 animate-rise rounded-card border border-hairline bg-white px-5 py-6" aria-label="Steps of the check">
            <ol className="relative grid grid-cols-3 gap-y-6 md:grid-cols-6">
              <span aria-hidden className="absolute top-[22px] right-[8%] left-[8%] hidden h-0.5 bg-safe/40 md:block" />
              {stations.map((s, i) => {
                const Icon = s.icon;
                return (
                  <li key={s.name} className="relative flex flex-col items-center text-center animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
                    <span
                      className={cx(
                        "grid size-11 place-items-center rounded-full border-2 bg-white",
                        running ? "animate-pulse border-blue text-blue" : s.warn ? "border-review bg-review-bg text-review" : "border-safe bg-safe-bg text-safe",
                      )}
                    >
                      <Icon size={19} strokeWidth={1.75} />
                    </span>
                    <span className="mt-2 text-[13px] font-semibold">{s.name}</span>
                    <span className="num text-[12px] text-muted">{s.value}</span>
                    <span className="mt-1">
                      <WhoTag who={s.who} />
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Card title="Run log" actions={<span className="num text-[12.5px] text-muted">{hydrated ? run.at.toLocaleTimeString("en-GB") : ""}</span>}>
              <ol className="overflow-hidden rounded-b-card border-t border-hairline font-mono text-[12.5px]" aria-live="polite">
                {lines.map((l, i) => (
                  <li key={i} className={cx("grid grid-cols-[64px_74px_minmax(0,1fr)] gap-3 border-t border-hairline px-5 py-2.5 first:border-t-0 max-sm:grid-cols-1 max-sm:gap-1", toneRow[l.tone])}>
                    <span className="num text-faint">{hydrated ? `+${Math.round(l.at)} ms` : ""}</span>
                    <span className="flex items-center gap-1.5 font-semibold text-ink">
                      {l.step}
                    </span>
                    <span className="font-sans text-[13px] text-body">
                      <WhoTag who={l.who} /> {l.text}
                    </span>
                  </li>
                ))}
              </ol>
            </Card>

            <div className="grid content-start gap-4">
              <Card title="This run">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-5 pb-5 text-[13.5px]">
                  <dt className="text-muted">Engine time</dt>
                  <dd className="num text-right">{hydrated ? formatMs(total) : "—"}</dd>
                  <dt className="text-muted">Rule reader</dt>
                  <dd className="text-right">{reader?.provider === "gemini" ? reader.model : "Keyword (Gemini off)"}</dd>
                  <dt className="text-muted">Edge-case agreement</dt>
                  <dd className={cx("num text-right", agreeAll ? "text-safe" : "text-review")}>
                    {formatCount(run.agreement.agree)} of {formatCount(run.agreement.total)}
                  </dd>
                  <dt className="text-muted">Numbers computed by AI</dt>
                  <dd className="num text-right font-semibold">0</dd>
                </dl>
              </Card>
              <Card title="What the claim covers">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-5 pb-5 text-[13.5px]">
                  <dt className="text-muted">Own store, Shopee, TikTok Shop</dt>
                  <dd className="num text-right">1–{MAX_UNITS} units</dd>
                  <dt className="text-muted">{channelName.b2b}</dt>
                  <dd className="num text-right">1–{B2B_MAX_UNITS} units</dd>
                  <dt className="text-muted">Codes</dt>
                  <dd className="text-right">every combination</dd>
                  <dt className="text-muted">Shipping zones</dt>
                  <dd className="text-right">{Object.values(zoneLabel).join(", ")}</dd>
                  <dt className="text-muted">Outside the claim</dt>
                  <dd className="text-right">{rules.filter((r) => r.status !== "modelled").length} rules</dd>
                </dl>
                <div className="px-5 pb-5">
                  <Badge tone="info">Demo values</Badge>
                </div>
              </Card>
            </div>
          </div>
        </>
      )}
    </>
  );
}
