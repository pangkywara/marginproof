/**
 * Words for a leak. The AI writes the sentences as templates; every amount is a {token} filled from the engine's waterfall
 * (lib/explain.ts), so the words never carry a number of their own (ADR 0003). In the prototype the templates are
 * pre-written per leak; unknown leaks get the generic template.
 */
import { channelName, zoneLabel, type ChannelId, type Model, type Order } from "./data.ts";
import type { Step } from "./price.ts";
import type { Leak } from "./search.ts";

type Lang = "en" | "id";
type Copy = { title: string; why: Record<Lang, string> };

const known: Record<string, (l: Leak) => Copy> = {
  "shopee:V15": () => ({
    title: "V15 on small Shopee carts",
    why: {
      en: "V15 starts at Rp50.000, so it reaches small carts, where Shopee's fixed processing fee takes the biggest share.",
      id: "V15 berlaku mulai Rp50.000, jadi ikut mengenai keranjang kecil, tempat biaya proses Shopee yang tetap paling terasa.",
    },
  }),
  "own_store:SENJA20+STORE10+VIP5": () => ({
    title: "SENJA20 stacked with the store-wide 10% and VIP",
    why: {
      en: "SENJA20 and the store-wide 10% are both set to combine with other discounts, and VIP 5% stacks on top.",
      id: "SENJA20 dan diskon toko 10% sama-sama diatur bisa digabung, lalu diskon VIP 5% ikut menumpuk.",
    },
  }),
  "own_store:FREESHIP150": (l) => {
    const zone = zoneLabel[l.worst.order.zone];
    return {
      title: `Free shipping to ${zone}`,
      why: {
        en: `Free shipping starts at Rp150.000 in every zone, and you pay the courier. Shipping to ${zone} costs far more per kilogram, so heavy orders just over the threshold fall under your rule.`,
        id: `Gratis ongkir berlaku mulai Rp150.000 di semua zona, dan Anda yang membayar kurir. Ongkir per kilogram ke ${zone} jauh lebih mahal, jadi pesanan berat yang baru melewati batas jatuh di bawah aturan Anda.`,
      },
    };
  },
  "tiktok:TT10": () => ({
    title: "TT10 on the espresso machine",
    why: {
      en: "From 18 May TikTok Shop capped its dynamic commission at Rp650.000 per item instead of Rp40.000, so the full 6% is charged on the Rp8.000.000 machine, and TT10 comes on top. The 16 Sep cut to Rp60.000 closes it.",
      id: "Sejak 18 Mei batas komisi dinamis TikTok Shop naik dari Rp40.000 menjadi Rp650.000 per produk, jadi komisi 6% kena penuh pada mesin Rp8.000.000, lalu TT10 ikut memotong. Penurunan batas ke Rp60.000 pada 16 Sep menutupnya.",
    },
  }),
  "b2b:REBATE6+REP5": () => ({
    title: "Rep discount on top of the quarterly rebate",
    why: {
      en: "Above Rp5.000.000 the quarterly rebate applies, and the contract still lets the sales rep add a discount on top.",
      id: "Di atas Rp5.000.000 rabat kuartalan berlaku, dan kontrak masih membolehkan tenaga penjual menambah diskon di atasnya.",
    },
  }),
  "shopee:FLASH20-SHP": () => ({
    title: "FLASH20 on Shopee drip bags",
    why: {
      en: "FLASH20 is a seller-paid product discount, so it stacks with V15, and Shopee's fees still apply to what remains.",
      id: "FLASH20 adalah diskon produk yang dibayar penjual, jadi bisa digabung dengan V15, dan biaya Shopee tetap dihitung dari sisanya.",
    },
  }),
};

export function leakCopy(l: Leak): Copy {
  const k = known[l.key];
  if (k) return k(l);
  const rules = l.cause.length ? l.cause.join(" + ") : "The list price";
  return {
    title: l.cause.length ? `${rules} on ${channelName[l.channel]}` : `Price too low on ${channelName[l.channel]}`,
    why: {
      en: l.cause.length ? `Together, ${rules} take more than this order can give.` : "Fees and product cost already use up the margin at this price.",
      id: l.cause.length ? `Bersama-sama, ${rules} memotong lebih dari yang sanggup ditanggung pesanan ini.` : "Biaya dan modal produk sudah menghabiskan margin pada harga ini.",
    },
  };
}

const list = (xs: string[], lang: Lang) => new Intl.ListFormat(lang === "en" ? "en" : "id", { type: "conjunction" }).format(xs);
const tok = (s: Step) => `{${s.label}}`;

/** The numbers sentence for one order, built from its own waterfall so every token exists. */
export function waterfallSentence(steps: Step[], channel: ChannelId, targetPct: number, lang: Lang): string {
  const by = (k: Step["kind"]) => steps.filter((s) => s.kind === k && s.amount_rp !== 0);
  const disc = by("discount");
  const fees = by("fee");
  const ship = by("shipping");
  const rebate = by("rebate");
  const where = channel === "own_store" ? (lang === "en" ? "the payment provider" : "penyedia pembayaran") : channelName[channel];
  if (lang === "en") {
    const parts = [`From {Gross}`];
    if (disc.length) parts.push(`${list(disc.map((s) => `${s.label} takes ${tok(s)}`), "en")}`);
    if (rebate.length) parts.push(`the rebate owed is ${tok(rebate[0])}`);
    if (fees.length) parts.push(`${where} keeps ${list(fees.map(tok), "en")}`);
    if (ship.length) parts.push(`you pay ${tok(ship[0])} for shipping`);
    parts.push(`and the products cost {Product cost (HPP)}`);
    return `${parts.join(", ")}. The order keeps {net}, a {margin} margin against your ${targetPct}% rule.`;
  }
  const parts = [`Dari {Gross}`];
  if (disc.length) parts.push(`${list(disc.map((s) => `${s.label} memotong ${tok(s)}`), "id")}`);
  if (rebate.length) parts.push(`rabat yang terutang ${tok(rebate[0])}`);
  if (fees.length) parts.push(`${where} mengambil ${list(fees.map(tok), "id")}`);
  if (ship.length) parts.push(`Anda membayar ongkir ${tok(ship[0])}`);
  parts.push(`dan modal produk {Product cost (HPP)}`);
  return `${parts.join(", ")}. Pesanan ini menyisakan {net}, margin {margin}, padahal aturan Anda ${targetPct}%.`;
}

/** An order as short pills: what is in the cart and how it was bought. */
export function orderPills(order: Order, model: Model): string[] {
  const name = (sku: string) => model.catalog.find((c) => c.sku === sku)?.name ?? sku;
  const out = order.items.map((i) => `${i.qty}× ${name(i.sku)}`);
  out.push(...order.codes.map((c) => (c === "NEW" ? "Your voucher" : c)));
  if (order.tier === "vip") out.push("VIP customer");
  if (order.channel === "own_store") out.push(`Ship to ${zoneLabel[order.zone]}`);
  if (order.channel === "b2b" && order.rep_pct > 0) out.push(`Rep discount ${order.rep_pct}%`);
  return out;
}

/** The request body the sandbox checkout takes, for copying into a ticket or a test. */
export const orderPayload = (order: Order) =>
  JSON.stringify({ channel: order.channel, items: order.items, codes: order.codes, tier: order.tier, zone: order.zone, ...(order.channel === "b2b" ? { rep_pct: order.rep_pct } : {}) }, null, 2);
