/**
 * The rule reader: one entry point for every text the AI reads. It asks the configured provider, runs the code checks,
 * and falls back to the keyword reader when the provider is off, fails, or gives an answer that fails a check.
 * Either way the screens get the same shape, plus a record of who read it and why a fallback happened.
 */
import { understandPromo } from "../promo.ts";
import { readAnnouncement } from "../engine/changes.ts";
import { callGemini, geminiConfigFromEnv, AiError, type GeminiConfig, type GeminiUsage } from "./gemini.ts";
import { tasks, type AnnouncementRead, type PromoRead, type TaskId } from "./tasks.ts";

export type ReadResult<T> = {
  value: T;
  source: "gemini" | "keyword";
  model?: string;
  /** Set when Gemini was configured but not used: the error code, or the code checks that failed. */
  fallback?: { reason: string; problems: string[] };
  retries: number;
  ms: number;
  usage?: GeminiUsage;
};
export type TaskValue = { promo: PromoRead; announcement: AnnouncementRead };

/** Longest text the reader accepts (a promo or an announcement is a few sentences). */
export const MAX_TEXT = 2_000;

function keyword<K extends TaskId>(task: K, text: string): TaskValue[K] {
  if (task === "promo") return understandPromo(text) as TaskValue[K];
  const r = readAnnouncement(text);
  return { ...r, note: r.changeId ? "Matched by the keyword reader." : "This change isn't in your fee library yet. Nothing was re-checked." } as TaskValue[K];
}

export async function read<K extends TaskId>(
  task: K,
  text: string,
  deps: { config?: GeminiConfig | null; call?: typeof callGemini } = {},
): Promise<ReadResult<TaskValue[K]>> {
  const t0 = Date.now();
  const cfg = deps.config === undefined ? geminiConfigFromEnv() : deps.config;
  const local = (fallback?: ReadResult<TaskValue[K]>["fallback"], retries = 0): ReadResult<TaskValue[K]> => ({
    value: keyword(task, text),
    source: "keyword",
    ...(fallback ? { fallback } : {}),
    retries,
    ms: Date.now() - t0,
  });
  if (!cfg) return local();

  const t = tasks[task];
  try {
    const r = await (deps.call ?? callGemini)(cfg, { instruction: t.instruction, input: text, schema: t.schema });
    const checked = t.check(text, r.json);
    if (!checked.ok) return local({ reason: "failed_checks", problems: checked.problems }, r.retries);
    return { value: checked.value as TaskValue[K], source: "gemini", model: cfg.model, retries: r.retries, ms: Date.now() - t0, usage: r.usage };
  } catch (e) {
    const reason = e instanceof AiError ? e.code : "http_error";
    return local({ reason, problems: [] });
  }
}
