import { formatPct, formatRp, marginOf } from "./format.ts";
import type { WaterfallStep } from "./types.ts";

/**
 * Explanations are written by the AI as templates. Every amount is a {token} filled from the engine:
 * {<step label>} = that waterfall step, {net} = net margin, {margin} = net margin %, {discountPct} = total discount %.
 * The AI never writes a number itself (ADR 0003).
 */
export type Part = { text: string } | { token: string; value: string; negative: boolean; step?: string };

export function fillExplanation(template: string, steps: WaterfallStep[], targetPct: number, locale: "en" | "id" = "en"): Part[] {
  const m = marginOf(steps, targetPct);
  const gross = steps.find((s) => s.kind === "gross")?.amount_rp ?? 0;
  const discounts = -steps.filter((s) => s.kind === "discount").reduce((sum, s) => sum + s.amount_rp, 0);
  return template.split(/(\{[^}]+\})/).filter(Boolean).map((chunk): Part => {
    if (!chunk.startsWith("{")) return { text: chunk };
    const token = chunk.slice(1, -1);
    if (token === "net") return { token, value: formatRp(m.net_rp), negative: m.net_rp < 0, step: "Net" };
    if (token === "margin") return { token, value: formatPct(m.marginPct, locale), negative: m.marginPct < 0 };
    if (token === "discountPct") return { token, value: formatPct((discounts / gross) * 100, locale), negative: false };
    const step = steps.find((s) => s.label === token);
    if (!step) throw new Error(`Unknown explanation token {${token}}`);
    return { token, value: formatRp(step.amount_rp), negative: step.amount_rp < 0, step: step.label };
  });
}
