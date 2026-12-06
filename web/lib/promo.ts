/**
 * "Check a promo": read a promo written in plain words. The check itself runs on the engine (lib/engine/promo-check.ts).
 *
 * Prototype: understandPromo is the keyword fallback (docs/ARCHITECTURE.md §6); the live app sends the text to the LLM with
 * the same output shape, and every value quotes the words it came from.
 */
import { clsLabel } from "./engine/data.ts";
import type { PromoChannel, UserPromo } from "./engine/promo-check.ts";

export type { PromoChannel };
export type Promo = UserPromo;

/** A phrase the AI recognised, with where it sits in the user's text (for the highlighter). */
export type Understood = { field: keyof Promo; label: string; value: string; span: [number, number] };

export const classLabel = clsLabel;

/** Product classes the way a seller writes them in Indonesian. */
const classLabelId: Record<keyof typeof clsLabel, string> = {
  beans: "biji kopi 250g",
  beans_1kg: "biji kopi 1kg",
  drip: "drip bag",
  sachet: "sachet",
  coldbrew: "cold brew",
  grinder: "grinder",
  accessory: "aksesori",
  gear: "alat seduh",
  merch: "merchandise",
};

/** Rupiah amounts as people write them: "Rp30rb", "50rb", "50.000", "50k", "1,5jt". */
function toRp(num: string, unit?: string) {
  const n = Number(num.replace(/\./g, "").replace(",", "."));
  const u = (unit ?? "").toLowerCase();
  return Math.round(u === "rb" || u === "ribu" || u === "k" ? n * 1_000 : u === "jt" || u === "juta" ? n * 1_000_000 : n);
}

/** Every rupiah amount written in a piece of text ("Rp30rb", "50.000", "1,5jt"), in whole rupiah. Code uses it to check
 * that a value the AI read really is in the words it quotes. */
export function amountsIn(text: string): number[] {
  const re = /(?:rp\.?\s?([\d.,]+)\s*(rb|ribu|k|jt|juta)?|([\d.,]+)\s*(rb|ribu|k|jt|juta)\b|(\d{1,3}(?:\.\d{3})+|\d{4,}))/gi;
  return [...text.matchAll(re)].map((m) => toRp(m[1] ?? m[3] ?? m[5] ?? "0", m[2] ?? m[4]));
}

/** Understand a promo written in plain Indonesian or English. Returns the promo and what was recognised where. */
export function understandPromo(text: string): { promo: Promo; understood: Understood[] } {
  const promo: Promo = { channel: "shopee", pct: 10, cap_rp: null, minSpend_rp: 0, exclude: [], quota: null };
  const understood: Understood[] = [];
  // "Rp30rb" · "30rb" · "50.000" (a plain number needs thousands dots or 4+ digits, so "15" in "15%" never matches)
  const amount = String.raw`(?:rp\.?\s?(?<a>[\d.,]+)\s*(?<au>rb|ribu|k|jt|juta)?|(?<b>[\d.,]+)\s*(?<bu>rb|ribu|k|jt|juta)\b|(?<c>\d{1,3}(?:\.\d{3})+|\d{4,}))`;
  const rpOf = (g: Record<string, string | undefined> = {}) => toRp(g.a ?? g.b ?? g.c ?? "0", g.au ?? g.bu);

  const pct = /(\d{1,2})\s?%/i.exec(text);
  if (pct) {
    promo.pct = Number(pct[1]);
    understood.push({ field: "pct", label: "Discount", value: `${promo.pct}%`, span: [pct.index, pct.index + pct[0].length] });
  }
  const cap = new RegExp(String.raw`(?:maks(?:imal)?\.?|max(?:imum)?|up to|hingga)\s*${amount}`, "i").exec(text);
  if (cap) {
    promo.cap_rp = rpOf(cap.groups);
    understood.push({ field: "cap_rp", label: "Max discount", value: `Rp${promo.cap_rp.toLocaleString("id-ID")}`, span: [cap.index, cap.index + cap[0].length] });
  }
  const min = new RegExp(String.raw`(?:min(?:imal|imum)?\.?\s*(?:belanja|spend|pembelian)?|di atas|above|over)\s*${amount}`, "i").exec(text);
  if (min) {
    promo.minSpend_rp = rpOf(min.groups);
    understood.push({ field: "minSpend_rp", label: "Minimum spend", value: `Rp${promo.minSpend_rp.toLocaleString("id-ID")}`, span: [min.index, min.index + min[0].length] });
  }
  const quota = /(?:kuota|quota|limit|untuk)\s*(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(?:voucher|pemakaian|uses|pembeli|buyers)?/i.exec(text);
  if (quota) {
    promo.quota = Number(quota[1].replace(/[.,]/g, ""));
    understood.push({ field: "quota", label: "Quota", value: `${promo.quota.toLocaleString("en-US")} uses`, span: [quota.index, quota.index + quota[0].length] });
  }
  const ch = /(shopee|tiktok(?:\s?shop)?|toko sendiri|own store|website|shopify)/i.exec(text);
  if (ch) {
    const w = ch[1].toLowerCase();
    promo.channel = w.startsWith("shopee") ? "shopee" : w.startsWith("tiktok") ? "tiktok" : "own_store";
    understood.push({ field: "channel", label: "Where", value: channelLabel[promo.channel], span: [ch.index, ch.index + ch[0].length] });
  }
  return { promo, understood };
}

export const channelLabel: Record<PromoChannel, string> = { shopee: "Shopee", tiktok: "TikTok Shop", own_store: "Own store" };

/** Write a promo back the way a seller would type it (Indonesian), e.g. to paste into Seller Centre. */
export function promoToText(p: Promo): string {
  const rb = (v: number) => (v % 1000 === 0 ? `Rp${v / 1000}rb` : `Rp${v.toLocaleString("id-ID")}`);
  const where = { shopee: "di Shopee", tiktok: "di TikTok Shop", own_store: "di toko sendiri" }[p.channel];
  const parts = [`Voucher toko ${p.pct}%`, p.cap_rp ? `maks ${rb(p.cap_rp)}` : "", p.minSpend_rp ? `min belanja ${rb(p.minSpend_rp)}` : "", where, p.quota ? `kuota ${p.quota.toLocaleString("id-ID")}` : ""];
  const out = parts.filter(Boolean).join(" ");
  return p.exclude.length ? `${out}, kecuali ${p.exclude.map((c) => classLabelId[c]).join(" dan ")}` : out;
}
