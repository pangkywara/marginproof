/**
 * Confirmation: every leaking cart is replayed on the sandbox checkout, and edge-case carts (just under and just over
 * every threshold in the model) must agree between the model and the checkout before any "no leak" claim.
 */
import { settle } from "../oracle/checkout.ts";
import type { Model, Order } from "./data.ts";
import { priceOrder } from "./price.ts";
import { carts, CHANNELS, contexts, type Leak } from "./search.ts";

export type Replay = { order: Order; model_rp: number; checkout_rp: number; agree: boolean };

/** Within Rp1, the tolerance stated in docs/TESTING.md. */
export function replay(model: Model, order: Order): Replay {
  const model_rp = priceOrder(model, order).net_rp;
  const checkout_rp = settle(model, order).net_rp;
  return { order, model_rp, checkout_rp, agree: Math.abs(model_rp - checkout_rp) <= 1 };
}

export type Confirmed = Map<string, { minimal: Replay; worst: Replay }>;

export function confirmLeaks(model: Model, leaks: Leak[]): Confirmed {
  return new Map(leaks.map((l) => [l.key, { minimal: replay(model, l.minimal.order), worst: replay(model, l.worst.order) }]));
}

/** A leak counts as reproduced only when both its smallest and its costliest cart replay within Rp1 (AGENTS.md rule 4). */
export const isReproduced = (confirmed: Confirmed, key: string) => {
  const c = confirmed.get(key);
  return !!c && c.minimal.agree && c.worst.agree;
};

export type Claim = { kind: "leaks" | "clean" | "discrepancy"; reproduced: number; disputed: number };

/**
 * The one place the claim is decided. "No leak within the modelled rules" needs no leak and every edge-case cart
 * agreeing; with no leak but any disagreement (or nothing to agree on) it is a discrepancy, never a clean claim.
 */
export function claimOf(run: { leaks: Leak[]; confirmed: Confirmed; agreement: { total: number; agree: number } }): Claim {
  const reproduced = run.leaks.filter((l) => isReproduced(run.confirmed, l.key)).length;
  const disputed = run.leaks.length - reproduced;
  if (run.leaks.length) return { kind: "leaks", reproduced, disputed };
  const agreed = run.agreement.total > 0 && run.agreement.agree === run.agreement.total;
  return { kind: agreed ? "clean" : "discrepancy", reproduced, disputed };
}

/** Rupiah thresholds the rules contain: minimum spends, caps (as the subtotal where they start to bind), free shipping, rebate. */
export function thresholds(model: Model): number[] {
  const out = new Set<number>();
  for (const p of model.promos) {
    if (p.minSpend_rp) out.add(p.minSpend_rp);
    if (p.cap_rp) out.add(Math.ceil((p.cap_rp * 100) / p.pct));
  }
  out.add(model.freeShipping.threshold_rp);
  for (const t of Object.values(model.freeShipping.zoneThreshold)) if (t) out.add(t);
  out.add(model.b2b.rebate_threshold_rp);
  return [...out].sort((a, b) => a - b);
}

/** Carts whose gross sits within ±12% of a threshold, in every context: where rounding and order-of-operations bugs live. */
export function edgeCases(model: Model): Order[] {
  const ts = thresholds(model);
  const out: Order[] = [];
  for (const channel of CHANNELS) {
    const ctxs = contexts(model, channel);
    for (const items of carts(model, channel)) {
      const gross = items.reduce((s, i) => s + (model.catalog.find((c) => c.sku === i.sku)!.price[channel] ?? 0) * i.qty, 0);
      if (!ts.some((t) => gross >= t * 0.88 && gross <= t * 1.12)) continue;
      for (const ctx of ctxs) out.push({ channel, items, ...ctx });
    }
  }
  return out;
}

export function agreement(model: Model) {
  const t0 = performance.now();
  const orders = edgeCases(model);
  const mismatches: Replay[] = [];
  for (const o of orders) {
    const r = replay(model, o);
    if (!r.agree) mismatches.push(r);
  }
  return { total: orders.length, agree: orders.length - mismatches.length, mismatches, ms: performance.now() - t0 };
}
