import type { WaterfallStep } from "./types";

const rp = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

/** Rp53.000 · −Rp3.681 (U+2212 minus). */
export function formatRp(value_rp: number): string {
  const sign = value_rp < 0 ? "−" : "";
  return `${sign}Rp${rp.format(Math.abs(value_rp))}`;
}

/** Axis ticks only (never for numbers the user acts on): Rp53k, Rp5.0M, −Rp4k. */
export function formatRpCompact(value_rp: number): string {
  const sign = value_rp < 0 ? "\u2212" : "";
  const v = Math.abs(value_rp);
  const body = v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}k` : String(v);
  return `${sign}Rp${body}`;
}

/** −8.2% in the UI, −8,2% in Indonesian text. */
export function formatPct(value: number, locale: "en" | "id" = "en", signed = false): string {
  const abs = Math.abs(value).toFixed(1);
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  return `${sign}${locale === "id" ? abs.replace(".", ",") : abs}%`;
}

/**
 * Margin maths for one order, in integer rupiah.
 * Net revenue = gross + discounts + rebates (both negative). Target = floor(pct × net revenue / 100).
 */
export function marginOf(steps: WaterfallStep[], targetPct: number) {
  const net_rp = steps.reduce((sum, s) => sum + s.amount_rp, 0);
  const revenue_rp = steps
    .filter((s) => s.kind === "gross" || s.kind === "discount" || s.kind === "rebate")
    .reduce((sum, s) => sum + s.amount_rp, 0);
  const target_rp = Math.floor((targetPct * revenue_rp) / 100);
  return {
    net_rp,
    revenue_rp,
    target_rp,
    below_rp: target_rp - net_rp,
    marginPct: (net_rp / revenue_rp) * 100,
  };
}

/** Counts in the English UI: 51,172. */
export const formatCount = (n: number) => n.toLocaleString("en-US");

/** Measured durations: 284 ms · 1.4 s. */
export const formatMs = (ms: number) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`);
