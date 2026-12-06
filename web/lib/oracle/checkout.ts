/**
 * Sandbox checkout and settlement: a second implementation that replays an order the way a shop's checkout and the
 * marketplace's settlement statement would, step by step from the rule text. It reads the shared data (lib/engine/data.ts)
 * but none of the engine's code, so a mistake in the engine shows up as a disagreement here (ADR 0002).
 */
import { courierPerKg, feeVersions, fixedFees, type Model, type Order, type Promo } from "../engine/data.ts";

export type Settlement = {
  gross_rp: number;
  discounts_rp: number;
  rebate_rp: number;
  fees_rp: number;
  shipping_rp: number;
  hpp_rp: number;
  net_rp: number;
  discountsApplied: string[];
};

type CartLine = { cls: string; unitPrice: number; qty: number; hpp: number; grams: number; volGrams: number; price: number };

/** Checkout: apply one set of discounts to the cart, line by line, then at order level. */
function checkout(lines: CartLine[], set: Promo[]): { total: number; perPromo: Record<string, number> } {
  const perPromo: Record<string, number> = {};
  const linePrices = lines.map((l) => l.price);

  const productPromos = set.filter((p) => p.kind === "product");
  for (const promo of productPromos) {
    const hits = lines.map((l, i) => (promo.appliesTo === undefined || promo.appliesTo.includes(l.cls as never) ? i : -1)).filter((i) => i >= 0);
    const units = hits.reduce((n, i) => n + lines[i].qty, 0);
    if (hits.length === 0 || units < (promo.minQty ?? 0)) continue;
    let off = 0;
    for (const i of hits) {
      const cut = Math.floor((linePrices[i] * promo.pct) / 100);
      linePrices[i] = linePrices[i] - cut;
      off = off + cut;
    }
    if (off > 0) perPromo[promo.id] = off;
  }

  const afterProducts = linePrices.reduce((a, b) => a + b, 0);
  let total = afterProducts;
  const orderPromos = set.filter((p) => p.kind === "order");
  for (const promo of orderPromos) {
    let qualifying = 0;
    lines.forEach((l, i) => {
      if (!(promo.exclude ?? []).includes(l.cls as never)) qualifying += linePrices[i];
    });
    if (qualifying === 0) continue;
    if (promo.minSpend_rp !== undefined && qualifying < promo.minSpend_rp) continue;
    const base = qualifying === afterProducts ? total : Math.floor((total * qualifying) / afterProducts);
    const cut = Math.min(Math.floor((base * promo.pct) / 100), promo.cap_rp ?? Number.MAX_SAFE_INTEGER);
    total = total - cut;
    if (cut > 0) perPromo[promo.id] = cut;
  }
  return { total, perPromo };
}

export function settle(model: Model, order: Order): Settlement {
  const lines: CartLine[] = [];
  for (const item of order.items) {
    const product = model.catalog.find((p) => p.sku === item.sku);
    const unitPrice = product?.price[order.channel];
    if (!product || unitPrice === undefined) throw new Error(`Sandbox checkout: ${item.sku} is not listed on ${order.channel}`);
    lines.push({ cls: product.cls, unitPrice, qty: item.qty, hpp: product.hpp_rp * item.qty, grams: product.weight_g * item.qty, volGrams: product.vol_g, price: unitPrice * item.qty });
  }
  let gross = 0;
  let hpp = 0;
  let grams = 0;
  for (const l of lines) {
    gross += l.price;
    hpp += l.hpp;
    grams += l.grams;
  }
  const kg = Math.ceil(grams / 1000);

  if (order.channel === "b2b") {
    const t = model.b2b;
    const rebate = gross > t.rebate_threshold_rp ? Math.floor((gross * t.rebate_pct) / 100) : 0;
    let allowed = t.rep_max_pct;
    if (rebate > 0 && t.rep_max_with_rebate_pct !== null && t.rep_max_with_rebate_pct < allowed) allowed = t.rep_max_with_rebate_pct;
    const repPct = order.rep_pct > allowed ? allowed : order.rep_pct;
    const discount = Math.floor((gross * repPct) / 100);
    const shipping = kg * t.ship_per_kg_rp;
    return { gross_rp: gross, discounts_rp: discount, rebate_rp: rebate, fees_rp: 0, shipping_rp: shipping, hpp_rp: hpp, net_rp: gross - discount - rebate - shipping - hpp, discountsApplied: repPct > 0 ? ["REP5"] : [] };
  }

  // Which discounts the customer can get on this order.
  const offered = model.promos.filter((p) => {
    if (p.channel !== order.channel) return false;
    if (p.trigger === "auto") return true;
    if (p.trigger === "vip") return order.tier === "vip";
    return order.codes.includes(p.id);
  });
  // The checkout tries every allowed combination and keeps the one that saves the customer the most.
  let best = { total: gross, perPromo: {} as Record<string, number> };
  const n = offered.length;
  for (let pick = 1; pick < 2 ** n; pick++) {
    const set = offered.filter((_, i) => (pick >> i) & 1);
    let allowed = true;
    for (const a of set) for (const b of set) if (a !== b && !(a.combines[b.kind] && b.combines[a.kind])) allowed = false;
    if (!allowed) continue;
    const r = checkout(lines, set);
    const saved = (x: { perPromo: Record<string, number> }) => Object.values(x.perPromo).reduce((a, b) => a + b, 0);
    if (saved(r) > saved(best) || (saved(r) === saved(best) && Object.keys(r.perPromo).length < Object.keys(best.perPromo).length)) best = r;
  }
  const discounts = gross - best.total;
  const paid = best.total;

  let fees = 0;
  let shipping = 0;
  if (order.channel === "own_store") {
    fees = Math.floor((paid * fixedFees.gateway_permille) / 1000) + fixedFees.gateway_fixed_rp;
    const fs = model.freeShipping;
    const zoneRule = fs.zoneThreshold[order.zone];
    const threshold = zoneRule === undefined ? fs.threshold_rp : zoneRule;
    if (threshold !== null && paid >= threshold) shipping = kg * courierPerKg[order.zone];
  } else if (order.channel === "shopee") {
    const gox = feeVersions.shopee_gox[model.fees.shopee_gox];
    fees = Math.floor((paid * fixedFees.shopee_admin_pct) / 100) + Math.min(Math.floor((paid * gox.pct10) / 1000), gox.cap_rp) + fixedFees.shopee_processing_rp;
  } else {
    const com = feeVersions.tiktok_commission[model.fees.tiktok_commission];
    for (const l of lines) fees += l.qty * Math.min(Math.floor((l.unitPrice * com.pct) / 100), com.capPerItem_rp);
    fees += fixedFees.tiktok_processing_rp;
    const logi = feeVersions.tiktok_logistics[model.fees.tiktok_logistics];
    if (logi) for (const l of lines) fees += l.qty * Math.min(Math.max(l.volGrams - logi.freeGrams, 0) * logi.perGram, logi.capPerItem_rp);
  }
  return {
    gross_rp: gross,
    discounts_rp: discounts,
    rebate_rp: 0,
    fees_rp: fees,
    shipping_rp: shipping,
    hpp_rp: hpp,
    net_rp: paid - fees - shipping - hpp,
    discountsApplied: Object.keys(best.perPromo),
  };
}
