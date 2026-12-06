"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { baseModel, type Model } from "@/lib/engine/data";
import { applyFixes, type Fix } from "@/lib/engine/fixes";
import { searchLeaks, type SearchResult } from "@/lib/engine/search";
import { agreement, claimOf, confirmLeaks, type Claim, type Confirmed, type Replay } from "@/lib/engine/verify";
import { checkHistory, demoHistory, type HistoryResult, type PastOrder } from "@/lib/engine/history";

export type CheckStatus = "idle" | "running" | "error" | Claim["kind"];

export type CheckRun = SearchResult & {
  confirmed: Confirmed;
  claim: Claim; // decided once, from the leaks, their replays and the edge-case agreement
  /** Measured time of each step, for the Agent run screen. */
  stages: { search_ms: number; replay_ms: number; agree_ms: number; history_ms: number };
  /** Up to 5 edge-case carts where the model and the checkout disagree: what the repair step would work on. */
  mismatches: Replay[];
  agreement: { total: number; agree: number; ms: number };
  history: HistoryResult; // the past orders, priced on the same rules
  at: Date;
};

/** Where the past orders come from: the demo history, or a file the seller uploaded. */
export type OrderSource = { name: string; orders: PastOrder[]; demo: boolean };
const demoSource: OrderSource = { name: "Last 30 days from your shops", orders: demoHistory(baseModel), demo: true };

type CheckState = {
  status: CheckStatus;
  model: Model;
  run: CheckRun | null;
  error: string | null;
  applied: Fix[];
  source: OrderSource;
  setSource: (s: OrderSource | null) => void;
  runCheck: () => Promise<void>;
  applyAndCheck: (fixes: Fix[]) => Promise<void>;
  resetFixes: () => Promise<void>;
};

const Ctx = createContext<CheckState | null>(null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The search itself takes well under a second; the bar stays long enough to read what is being checked. */
const MIN_VISIBLE_MS = 1_100;

function check(model: Model, orders: PastOrder[]): CheckRun {
  const r = searchLeaks(model);
  const t0 = performance.now();
  const confirmed = confirmLeaks(model, r.leaks);
  const replay_ms = performance.now() - t0;
  const a = agreement(model);
  const agreed = { total: a.total, agree: a.agree, ms: a.ms };
  const t1 = performance.now();
  const history = checkHistory(model, orders, r.leaks);
  const history_ms = performance.now() - t1;
  return {
    ...r,
    confirmed,
    agreement: agreed,
    claim: claimOf({ leaks: r.leaks, confirmed, agreement: agreed }),
    stages: { search_ms: r.ms, replay_ms, agree_ms: a.ms, history_ms },
    mismatches: a.mismatches.slice(0, 5),
    history,
    at: new Date(),
  };
}

export function CheckProvider({ children }: { children: React.ReactNode }) {
  const [applied, setApplied] = useState<Fix[]>([]);
  const [run, setRun] = useState<CheckRun | null>(null);
  // The first check runs after the page paints, never during render: the search blocks the thread for a moment.
  const [running, setRunning] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [source, setSourceState] = useState<OrderSource>(demoSource);
  const model = useMemo(() => applyFixes(baseModel, applied), [applied]);

  // New orders only need pricing, not a new search.
  const setSource = useCallback(
    (s: OrderSource | null) => {
      const next = s ?? demoSource;
      setSourceState(next);
      setRun((r) => (r ? { ...r, history: checkHistory(model, next.orders, r.leaks) } : r));
    },
    [model],
  );

  const go = useCallback(async (fixes: Fix[]) => {
    setRunning(true);
    setError(null);
    const t0 = performance.now();
    try {
      await wait(30); // let the "checking" state paint before the search blocks the thread
      const next = check(applyFixes(baseModel, fixes), source.orders);
      await wait(Math.max(0, MIN_VISIBLE_MS - (performance.now() - t0)));
      setApplied(fixes);
      setRun(next);
    } catch (e) {
      // Keep the last good run on screen and say what failed; the buttons come back either way.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }, [source]);

  useEffect(() => {
    const t = setTimeout(() => void go([]), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  const runCheck = useCallback(() => go(applied), [go, applied]);
  const applyAndCheck = useCallback((fixes: Fix[]) => go(fixes), [go]);
  const resetFixes = useCallback(() => go([]), [go]);

  const status: CheckStatus = running ? "running" : error && !run ? "error" : !run ? "idle" : run.claim.kind;
  return <Ctx.Provider value={{ status, model, run, error, applied, source, setSource, runCheck, applyAndCheck, resetFixes }}>{children}</Ctx.Provider>;
}

export function useCheck() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCheck must be used inside <CheckProvider>");
  return ctx;
}

const noop = () => () => {};
/** False while the static page hydrates, true after. Timings and clock times differ between the build and the browser, so they render only after hydration. */
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);
