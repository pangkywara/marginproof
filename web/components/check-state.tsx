"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { baseModel, type Model } from "@/lib/engine/data";
import { applyFixes, type Fix } from "@/lib/engine/fixes";
import { searchLeaks, type SearchResult } from "@/lib/engine/search";
import { agreement, confirmLeaks, type Replay } from "@/lib/engine/verify";

export type CheckStatus = "idle" | "running" | "leaks" | "clean";

export type CheckRun = SearchResult & {
  confirmed: Map<string, { minimal: Replay; worst: Replay }>;
  agreement: { total: number; agree: number; ms: number };
  at: Date;
};

type CheckState = {
  status: CheckStatus;
  model: Model;
  run: CheckRun | null;
  applied: Fix[];
  runCheck: () => Promise<void>;
  applyAndCheck: (fixes: Fix[]) => Promise<void>;
  resetFixes: () => Promise<void>;
};

const Ctx = createContext<CheckState | null>(null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The search itself takes well under a second; the bar stays long enough to read what is being checked. */
const MIN_VISIBLE_MS = 1_100;

function check(model: Model): CheckRun {
  const r = searchLeaks(model);
  const a = agreement(model);
  return { ...r, confirmed: confirmLeaks(model, r.leaks), agreement: { total: a.total, agree: a.agree, ms: a.ms }, at: new Date() };
}

let firstRun: CheckRun | null = null;
const initial = () => (firstRun ??= check(baseModel));

export function CheckProvider({ children }: { children: React.ReactNode }) {
  const [applied, setApplied] = useState<Fix[]>([]);
  const [run, setRun] = useState<CheckRun | null>(initial);
  const [running, setRunning] = useState(false);
  const model = useMemo(() => applyFixes(baseModel, applied), [applied]);

  const go = useCallback(async (fixes: Fix[]) => {
    setRunning(true);
    const t0 = performance.now();
    await wait(30); // let the "checking" state paint before the search blocks the thread
    const next = check(applyFixes(baseModel, fixes));
    await wait(Math.max(0, MIN_VISIBLE_MS - (performance.now() - t0)));
    setApplied(fixes);
    setRun(next);
    setRunning(false);
  }, []);

  const runCheck = useCallback(() => go(applied), [go, applied]);
  const applyAndCheck = useCallback((fixes: Fix[]) => go(fixes), [go]);
  const resetFixes = useCallback(() => go([]), [go]);

  const status: CheckStatus = running ? "running" : !run ? "idle" : run.leaks.length ? "leaks" : "clean";
  return <Ctx.Provider value={{ status, model, run, applied, runCheck, applyAndCheck, resetFixes }}>{children}</Ctx.Provider>;
}

export function useCheck() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCheck must be used inside <CheckProvider>");
  return ctx;
}

const noop = () => () => {};
/** False while the static page hydrates, true after. Timings and clock times differ between the build and the browser, so they render only after hydration. */
export const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);
