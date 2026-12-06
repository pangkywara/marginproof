/**
 * What the AI is asked to read, the JSON shape it must answer in, and the code checks every answer passes before the app
 * uses it (ADR 0003: the AI translates, code decides).
 *
 * The AI only copies values out of the seller's words. Code then checks each one: the schema, the units (the rupiah or
 * percent really appears in the quoted words), that every quote exists in the text, and that values are in range.
 * An answer that fails a check is not used; the reader falls back to the keyword reader and says why.
 */
import { clsLabel, feeVersions, type Cls } from "../engine/data.ts";
import type { PromoChannel, UserPromo } from "../engine/promo-check.ts";
import { amountsIn, channelLabel, type Understood } from "../promo.ts";

export type TaskId = "promo" | "announcement";
export type Span = [number, number];
export type Checked<T> = { ok: true; value: T } | { ok: false; problems: string[] };

const CLASSES = Object.keys(clsLabel) as Cls[];
const nullable = (type: string) => ({ type: [type, "null"] });

/** Where a quote sits in the text, ignoring case. Null when the AI quoted words that aren't there. */
export function spanOf(text: string, quote: string): Span | null {
  const q = quote.trim();
  if (!q) return null;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? null : [i, i + q.length];
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

type Quote = { field: string; text: string };
function quotesOf(raw: Record<string, unknown>, problems: string[]): Quote[] {
  if (!Array.isArray(raw.quotes)) {
    problems.push("Schema: quotes is missing");
    return [];
  }
  return raw.quotes.flatMap((q) => (isRecord(q) && typeof q.field === "string" && typeof q.text === "string" ? [{ field: q.field, text: q.text }] : []));
}

// ── Promo ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export const promoSchema = {
  type: "object",
  properties: {
    channel: { type: "string", enum: ["shopee", "tiktok", "own_store"], description: "Where the voucher runs. own_store is the seller's own website or Shopify store." },
    pct: { type: "integer", minimum: 1, maximum: 90, description: "Discount percent as written." },
    cap_rp: { ...nullable("integer"), description: "Maximum discount in whole rupiah, or null if none is written." },
    min_spend_rp: { ...nullable("integer"), description: "Minimum spend in whole rupiah, or null if none is written." },
    quota: { ...nullable("integer"), description: "How many times the voucher can be used, or null." },
    exclude: { type: "array", items: { type: "string", enum: CLASSES }, description: "Product types the text leaves out." },
    quotes: {
      type: "array",
      description: "For every value above that is not null or empty, the exact words from the text it came from.",
      items: {
        type: "object",
        properties: { field: { type: "string", enum: ["channel", "pct", "cap_rp", "min_spend_rp", "quota", "exclude"] }, text: { type: "string" } },
        required: ["field", "text"],
      },
    },
  },
  required: ["channel", "pct", "cap_rp", "min_spend_rp", "quota", "exclude", "quotes"],
} as const;

export const promoInstruction = [
  "You read one shop voucher that an Indonesian online seller wrote in plain words, in Indonesian or English.",
  "Copy each value exactly as the seller wrote it, converted to whole rupiah or a whole percent: 'Rp30rb' is 30000, '1,5jt' is 1500000.",
  "Never calculate, estimate or invent a value. If a value is not written, use null (or an empty list for exclude).",
  "For every value you give, add a quote with the exact words from the text, copied character for character.",
  `Product types you may exclude: ${CLASSES.map((c) => `${c} (${clsLabel[c]})`).join(", ")}.`,
].join("\n");

export type PromoRead = { promo: UserPromo; understood: Understood[] };

/** Code checks on the AI's answer for a promo. Every value must be in range and found in the words it quotes. */
export function checkPromo(text: string, raw: unknown): Checked<PromoRead> {
  const problems: string[] = [];
  if (!isRecord(raw)) return { ok: false, problems: ["Schema: the answer is not an object"] };
  const channel = raw.channel as PromoChannel;
  if (!["shopee", "tiktok", "own_store"].includes(channel)) problems.push("Schema: channel is not one of shopee, tiktok, own_store");
  const pct = raw.pct;
  if (!isInt(pct) || pct < 1 || pct > 90) problems.push("Range: pct must be a whole percent from 1 to 90");
  const money = (k: "cap_rp" | "min_spend_rp" | "quota") => {
    const v = raw[k];
    if (v === null || v === undefined) return null;
    if (!isInt(v) || v < 0 || v > 1_000_000_000) {
      problems.push(`Units: ${k} must be a whole number from 0 to 1,000,000,000`);
      return null;
    }
    return v;
  };
  const cap = money("cap_rp");
  const min = money("min_spend_rp");
  const quota = money("quota");
  const exclude = Array.isArray(raw.exclude) ? raw.exclude.filter((c): c is Cls => CLASSES.includes(c as Cls)) : [];
  if (Array.isArray(raw.exclude) && exclude.length !== raw.exclude.length) problems.push("Schema: exclude has an unknown product type");

  const quotes = quotesOf(raw, problems);
  const understood: Understood[] = [];
  const quoted = (field: string) => quotes.find((q) => q.field === field);
  const need = (field: keyof UserPromo | "min_spend_rp", label: string, value: string, unitOk: (q: string) => boolean) => {
    const q = quoted(field);
    const span = q && spanOf(text, q.text);
    if (!q || !span) return problems.push(`Quote: no words in the text for ${field}`);
    if (!unitOk(q.text)) return problems.push(`Units: "${q.text}" doesn't say ${value}`);
    understood.push({ field: (field === "min_spend_rp" ? "minSpend_rp" : field) as keyof UserPromo, label, value, span });
  };
  const rp = (v: number) => `Rp${v.toLocaleString("id-ID")}`;
  if (isInt(pct)) need("pct", "Discount", `${pct}%`, (q) => new RegExp(`(^|\\D)${pct}\\s?(%|persen|percent)`, "i").test(q));
  if (cap !== null) need("cap_rp", "Max discount", rp(cap), (q) => amountsIn(q).includes(cap));
  if (min !== null) need("min_spend_rp", "Minimum spend", rp(min), (q) => amountsIn(q).includes(min));
  if (quota !== null) need("quota", "Quota", `${quota.toLocaleString("en-US")} uses`, (q) => q.replace(/[.,]/g, "").includes(String(quota)));
  if (channel in channelLabel) need("channel", "Where", channelLabel[channel], () => true);
  if (exclude.length) need("exclude", "Left out", exclude.map((c) => clsLabel[c]).join(", "), () => true);

  if (problems.length) return { ok: false, problems };
  return { ok: true, value: { promo: { channel, pct: pct as number, cap_rp: cap, minSpend_rp: min ?? 0, exclude, quota }, understood } };
}

// ── Fee announcement ───────────────────────────────────────────────────────────────────────────────────────────────

export const announcementSchema = {
  type: "object",
  properties: {
    platform: { type: "string", enum: ["tiktok_shop", "shopee", "tokopedia", "other"] },
    fee: {
      type: "string",
      enum: ["dynamic_commission_cap", "commission_rate", "free_shipping_programme", "logistics", "processing", "other"],
      description: "Which fee the announcement changes. dynamic_commission_cap is the maximum commission per item; commission_rate is the percent itself.",
    },
    old_value: { ...nullable("integer"), description: "The value before, as written: whole rupiah, or a whole percent ×10 for percents (5,5% is 55)." },
    new_value: { ...nullable("integer"), description: "The value after, same unit as old_value." },
    effective_date: { ...nullable("string"), description: "When it takes effect, as YYYY-MM-DD, or null." },
    quotes: {
      type: "array",
      items: {
        type: "object",
        properties: { field: { type: "string", enum: ["platform", "fee", "old_value", "new_value", "effective_date"] }, text: { type: "string" } },
        required: ["field", "text"],
      },
    },
  },
  required: ["platform", "fee", "old_value", "new_value", "effective_date", "quotes"],
} as const;

export const announcementInstruction = [
  "You read one marketplace fee announcement for sellers, in Indonesian or English.",
  "Say which platform and which fee it changes, the old and new values exactly as written, and the date it takes effect.",
  "Never calculate or guess a value. If something is not written, use null, or 'other' for platform and fee.",
  "For every value you give, add a quote with the exact words from the text, copied character for character.",
].join("\n");

export type AnnouncementRead = { changeId: string | null; spans: Span[]; note: string };

/**
 * Code checks on the AI's reading of an announcement, then code (not the AI) decides which fee version it is: the
 * platform, the fee, the date and the new value must match a version in the fee library. Anything else is "not tracked".
 */
export function checkAnnouncement(text: string, raw: unknown): Checked<AnnouncementRead> {
  const problems: string[] = [];
  if (!isRecord(raw)) return { ok: false, problems: ["Schema: the answer is not an object"] };
  const quotes = quotesOf(raw, problems);
  const spans: Span[] = [];
  for (const q of quotes) {
    const s = spanOf(text, q.text);
    if (s) spans.push(s);
    else problems.push(`Quote: "${q.text}" is not in the announcement`);
  }
  const date = raw.effective_date;
  if (date !== null && (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))) problems.push("Schema: effective_date must be YYYY-MM-DD or null");
  const newValue = raw.new_value;
  if (newValue !== null && !isInt(newValue)) problems.push("Units: new_value must be a whole number");
  const q = quotes.find((x) => x.field === "new_value");
  if (isInt(newValue) && raw.fee === "dynamic_commission_cap" && !(q && amountsIn(q.text).includes(newValue))) problems.push(`Units: the quoted words don't say Rp${newValue.toLocaleString("id-ID")}`);
  if (problems.length) return { ok: false, problems };

  let changeId: string | null = null;
  let note = "This change isn't in your fee library yet. Nothing was re-checked.";
  if (raw.platform === "tiktok_shop" && raw.fee === "dynamic_commission_cap") {
    const v = (feeVersions.tiktok_commission as Record<string, { capPerItem_rp: number }>)[date as string];
    if (v && v.capPerItem_rp === newValue) {
      changeId = date === "2026-05-18" ? "tiktok-commission-may" : date === "2026-09-16" ? "tiktok-commission-sep" : null;
      note = `Matched to tiktok_commission@${date}.`;
    }
  } else if (raw.platform === "shopee" && raw.fee === "free_shipping_programme" && date === "2026-05-02") {
    changeId = "shopee-gox";
    note = "Matched to shopee_gox@2026-05-02.";
  }
  return { ok: true, value: { changeId, spans, note } };
}

export const tasks = {
  promo: { instruction: promoInstruction, schema: promoSchema, check: checkPromo },
  announcement: { instruction: announcementInstruction, schema: announcementSchema, check: checkAnnouncement },
} as const;
