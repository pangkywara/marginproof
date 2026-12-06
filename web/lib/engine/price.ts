/**
 * The commerce model: one order in, its price-and-fee waterfall out. Integer rupiah, floor at every step.
 * Calculation order per channel follows docs/ARCHITECTURE.md §3 (product discounts → order discounts → fees → shipping).
 */
import { courierPerKg, feeVersions, fixedFees, targetPct, zoneLabel, type Model, type Order, type Promo, type Sku } from "./data.ts";

export type StepKind = "gross" | "discount" | "fee" | "shipping" | "rebate" | "cost";
export type Step = { label: string; kind: StepKind; amount_rp: number };

export type Priced = {
  steps: Step[];
  gross_rp: number;
  revenue_rp: number; // gross minus discounts and rebates
  net_rp: number; // what the seller keeps after fees, shipping and product cost
  target_rp: number;
  ok: boolean;
  /** Rules that took money off this order (discounts, seller-paid shipping, rep discount, rebate): the leak's ingredients. */
  applied: string[];
};

type Line = { sku: Sku; qty: number; amount: number };

const floorPct = (pct: number, base: number) => Math.floor((pct * base) / 100);

/** Apply one combination of discounts; returns the discount per promo (0 when it doesn't qualify). */
function applyCombo(lines: Line[], combo: Promo[]) {
  const amounts = new Map<string, number>();
  const after = lines.map((l) => ({ ...l }));
  for (const p of combo.filter((p) => p.kind === "product")) {
    const eligible = after.filter((l) => !p.appliesTo || p.appliesTo.includes(l.sku.cls));
    const qty = eligible.reduce((s, l) => s + l.qty, 0);
    if (!eligible.length || (p.minQty && qty < p.minQty)) {
      amounts.set(p.id, 0);
      continue;
    }
    let total = 0;
    for (const l of eligible) {
      const d = floorPct(p.pct, l.amount);
      l.amount -= d;
      total += d;
    }
    amounts.set(p.id, total);
  }
  const productSubtotal = after.reduce((s, l) => s + l.amount, 0);
  let subtotal = productSubtotal;
  for (const p of combo.filter((p) => p.kind === "order")) {
    // Minimum spend is measured on the eligible lines after product discounts.
    const eligible = after.filter((l) => !p.exclude?.includes(l.sku.cls)).reduce((s, l) => s + l.amount, 0);
    if (!eligible || (p.minSpend_rp && eligible < p.minSpend_rp)) {
      amounts.set(p.id, 0);
      continue;
    }
    // Order discounts apply in sequence: each one sees what the previous ones left, on its eligible share.
    const base = eligible === productSubtotal ? subtotal : Math.floor((subtotal * eligible) / productSubtotal);
    let d = floorPct(p.pct, base);
    if (p.cap_rp !== undefined) d = Math.min(d, p.cap_rp);
    subtotal -= d;
    amounts.set(p.id, d);
  }
  return { amounts, subtotal };
}

const compatible = (a: Promo, b: Promo) => a.combines[b.kind] && b.combines[a.kind];

/** Which discounts the checkout applies: the compatible set with the largest total (Shopify's "best discount" rule). */
export function resolveDiscounts(model: Model, order: Order, lines: Line[], enabled?: Set<string>) {
  const candidates = model.promos.filter(
    (p) =>
      p.channel === order.channel &&
      (!enabled || enabled.has(p.id)) &&
      (p.trigger === "auto" || (p.trigger === "vip" && order.tier === "vip") || (p.trigger === "code" && order.codes.includes(p.id))),
  );
  let best = { combo: [] as Promo[], amounts: new Map<string, number>(), subtotal: lines.reduce((s, l) => s + l.amount, 0), total: 0 };
  for (let mask = 1; mask < 1 << candidates.length; mask++) {
    const combo = candidates.filter((_, i) => mask & (1 << i));
    if (combo.some((a, i) => combo.some((b, j) => i < j && !compatible(a, b)))) continue;
    const r = applyCombo(lines, combo);
    const total = [...r.amounts.values()].reduce((s, v) => s + v, 0);
    const used = combo.filter((p) => (r.amounts.get(p.id) ?? 0) > 0);
    if (total > best.total || (total === best.total && total > 0 && used.length < best.combo.length)) best = { combo: used, amounts: r.amounts, subtotal: r.subtotal, total };
  }
  return best;
}

export function priceOrder(model: Model, order: Order, enabled?: Set<string>): Priced {
  const bySku = new Map(model.catalog.map((s) => [s.sku, s]));
  const lines: Line[] = order.items.map((i) => {
    const sku = bySku.get(i.sku);
    if (!sku) throw new Error(`Unknown SKU ${i.sku}`);
    const unit = sku.price[order.channel];
    if (unit === undefined) throw new Error(`${i.sku} is not sold on ${order.channel}`);
    return { sku, qty: i.qty, amount: unit * i.qty };
  });
  const gross = lines.reduce((s, l) => s + l.amount, 0);
  const hpp = lines.reduce((s, l) => s + l.sku.hpp_rp * l.qty, 0);
  const steps: Step[] = [{ label: "Gross", kind: "gross", amount_rp: gross }];
  const applied: string[] = [];
  let afterDiscounts = gross;

  if (order.channel === "b2b") {
    const { b2b } = model;
    const rebateOn = (!enabled || enabled.has("REBATE6")) && gross > b2b.rebate_threshold_rp;
    const repMax = rebateOn && b2b.rep_max_with_rebate_pct !== null ? Math.min(b2b.rep_max_pct, b2b.rep_max_with_rebate_pct) : b2b.rep_max_pct;
    const rep = !enabled || enabled.has("REP5") ? Math.min(order.rep_pct, repMax) : 0;
    if (rep > 0) {
      const d = floorPct(rep, gross);
      steps.push({ label: `Rep discount ${rep}%`, kind: "discount", amount_rp: -d });
      afterDiscounts -= d;
      applied.push("REP5");
    }
    if (rebateOn) {
      steps.push({ label: `Quarterly rebate ${b2b.rebate_pct}%`, kind: "rebate", amount_rp: -floorPct(b2b.rebate_pct, gross) });
      applied.push("REBATE6");
    }
    const kg = Math.ceil(lines.reduce((s, l) => s + l.sku.weight_g * l.qty, 0) / 1000);
    steps.push({ label: `Shipping ${kg} kg (Java)`, kind: "shipping", amount_rp: -kg * b2b.ship_per_kg_rp });
  } else {
    const d = resolveDiscounts(model, order, lines, enabled);
    for (const p of d.combo) {
      steps.push({ label: p.label, kind: "discount", amount_rp: -(d.amounts.get(p.id) ?? 0) });
      applied.push(p.id);
    }
    afterDiscounts = d.subtotal;

    if (order.channel === "own_store") {
      steps.push({ label: "Payment fee 2.9% + Rp2.000", kind: "fee", amount_rp: -(Math.floor((fixedFees.gateway_permille * afterDiscounts) / 1000) + fixedFees.gateway_fixed_rp) });
      const fs = model.freeShipping;
      const threshold = order.zone in fs.zoneThreshold ? fs.zoneThreshold[order.zone] : fs.threshold_rp;
      if ((!enabled || enabled.has(fs.id)) && threshold !== null && threshold !== undefined && afterDiscounts >= threshold) {
        const kg = Math.ceil(lines.reduce((s, l) => s + l.sku.weight_g * l.qty, 0) / 1000);
        steps.push({ label: `Shipping to ${zoneLabel[order.zone]}`, kind: "shipping", amount_rp: -kg * courierPerKg[order.zone] });
        applied.push(fs.id);
      }
    } else if (order.channel === "shopee") {
      const gox = feeVersions.shopee_gox[model.fees.shopee_gox];
      steps.push({ label: `Admin fee ${fixedFees.shopee_admin_pct}%`, kind: "fee", amount_rp: -floorPct(fixedFees.shopee_admin_pct, afterDiscounts) });
      steps.push({ label: `Free-shipping programme ${gox.pct10 / 10}%`, kind: "fee", amount_rp: -Math.min(Math.floor((gox.pct10 * afterDiscounts) / 1000), gox.cap_rp) });
      steps.push({ label: "Processing fee", kind: "fee", amount_rp: -fixedFees.shopee_processing_rp });
    } else {
      const com = feeVersions.tiktok_commission[model.fees.tiktok_commission];
      const commission = lines.reduce((s, l) => s + l.qty * Math.min(floorPct(com.pct, l.amount / l.qty), com.capPerItem_rp), 0);
      steps.push({ label: `Dynamic commission ${com.pct}%`, kind: "fee", amount_rp: -commission });
      steps.push({ label: "Processing fee", kind: "fee", amount_rp: -fixedFees.tiktok_processing_rp });
      const logi = feeVersions.tiktok_logistics[model.fees.tiktok_logistics];
      if (logi) {
        const fee = lines.reduce((s, l) => s + l.qty * Math.min(logi.perGram * Math.max(0, l.sku.vol_g - logi.freeGrams), logi.capPerItem_rp), 0);
        if (fee > 0) steps.push({ label: "Logistics fee", kind: "fee", amount_rp: -fee });
      }
    }
  }

  steps.push({ label: "Product cost (HPP)", kind: "cost", amount_rp: -hpp });
  return summarise(steps, targetPct[order.channel], applied);
}

/** Net, revenue and the margin rule for a waterfall. Revenue = gross + discounts + rebates (all signed). */
export function summarise(steps: Step[], pct: number, applied: string[] = []): Priced {
  const gross = steps.find((s) => s.kind === "gross")?.amount_rp ?? 0;
  const net = steps.reduce((s, x) => s + x.amount_rp, 0);
  const revenue = steps.filter((s) => s.kind === "gross" || s.kind === "discount" || s.kind === "rebate").reduce((s, x) => s + x.amount_rp, 0);
  const target = floorPct(pct, revenue);
  return { steps, gross_rp: gross, revenue_rp: revenue, net_rp: net, target_rp: target, ok: net >= target, applied };
}
