/**
 * Browser side of the rule reader. Calls /api/ai/<task>; if the server can't be reached, reads with the keyword reader
 * in the browser instead, so the screens always get an answer and always know who gave it.
 */
import { understandPromo } from "../promo.ts";
import { readAnnouncement } from "../engine/changes.ts";
import type { ReadResult, TaskValue } from "./reader.ts";

async function post<K extends keyof TaskValue>(task: K, text: string, local: () => TaskValue[K]): Promise<ReadResult<TaskValue[K]>> {
  const t0 = performance.now();
  try {
    const res = await fetch(`/api/ai/${task}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
    if (res.ok) return (await res.json()) as ReadResult<TaskValue[K]>;
  } catch {
    // offline or the API isn't deployed: fall through
  }
  return { value: local(), source: "keyword", fallback: { reason: "offline", problems: [] }, retries: 0, ms: Math.round(performance.now() - t0) };
}

export const readPromo = (text: string) => post("promo", text, () => understandPromo(text));
export const readFeeAnnouncement = (text: string) =>
  post("announcement", text, () => {
    const r = readAnnouncement(text);
    return { ...r, note: r.changeId ? "Matched by the keyword reader." : "This change isn't in your fee library yet. Nothing was re-checked." };
  });

/** One line for the screen: who read the text. */
export function readerLine(r: Pick<ReadResult<unknown>, "source" | "model" | "fallback"> | null): string {
  if (!r || r.source === "keyword") {
    if (r?.fallback?.reason === "failed_checks") return `The AI's reading failed a code check (${r.fallback.problems[0] ?? "see details"}), so the keyword reader was used. The engine does the maths.`;
    if (r?.fallback) return `The AI was unavailable (${r.fallback.reason.replace("_", " ")}), so the keyword reader was used. The engine does the maths.`;
    return "Prototype: a keyword reader stands in for the AI. The engine does the maths.";
  }
  return `Read by ${r.model} · every value checked against your words. The engine does the maths.`;
}
