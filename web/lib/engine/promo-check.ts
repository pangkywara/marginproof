/**
 * "Check a promo": add the promo the seller described to the channel's current rules, search every cart that uses it, and
 * suggest the smallest changes that make it pass. Every suggestion is re-checked the same way.
 */
import type { Cls, Model, Promo } from "./data.ts";
import { priceOrder } from "./price.ts";
import { carts, contexts, minimalCause, searchLeaks, shortfall, units, type Finding, type Leak } from "./search.ts";

export type PromoChannel = "shopee" | "tiktok" | "own_store";
export type UserPromo = { channel: PromoChannel; pct: number; cap_rp: number | null; minSpend_rp: number; exclude: Cls[] };

export const NEW = "NEW";

export function toPromo(u: UserPromo): Promo {
  return {
    id: NEW,
    label: "Your voucher",
    channel: u.channel,
    kind: "order",
    pct: u.pct,
    ...(u.cap_rp ? { cap_rp: u.cap_rp } : {}),
    ...(u.minSpend_rp ? { minSpend_rp: u.minSpend_rp } : {}),
    exclude: u.exclude,
    trigger: "code",
    // a shop voucher: it stacks with product discounts, not with other order discounts
    combines: { product: true, order: false },
  };
}

export type PromoCheck = {
  ordersWithVoucher: number;
  failing: number; // orders this promo pushes under the rule
  worst: Finding | null;
  minimal: Finding | null;
  alreadyUnder: number; // orders under the rule because of a leak that exists without this promo
  knownLeaks: Leak[]; // those leaks
  byClass: { cls: Cls; worstPct: number; failing: boolean }[];
  ms: number;
};

/** Leaks the channel has without the new promo. Orders that contain one of them count toward it, not toward the promo. */
export const knownLeaksFor = (model: Model, channel: PromoChannel) => searchLeaks(model, { channels: [channel] }).leaks;

export function checkUserPromo(model: Model, u: UserPromo, known: Leak[] = knownLeaksFor(model, u.channel)): PromoCheck {
  const t0 = performance.now();
  const m: Model = { ...model, promos: [...model.promos, toPromo(u)] };
  const ctxs = contexts(m, u.channel).filter((c) => c.codes.includes(NEW));
  let ordersWithVoucher = 0;
  let failing = 0;
  let alreadyUnder = 0;
  let worst: Finding | null = null;
  let minimal: Finding | null = null;
  const byClass = new Map<Cls, { worstPct: number; failing: boolean }>();
  for (const items of carts(m, u.channel)) {
    for (const ctx of ctxs) {
      const order = { channel: u.channel, items, ...ctx };
      const priced = priceOrder(m, order);
      if (!priced.applied.includes(NEW)) continue;
      ordersWithVoucher++;
      const pct = (priced.net_rp / priced.revenue_rp) * 100;
      let caused = false;
      if (!priced.ok) {
        const cause = minimalCause(m, order, priced.applied);
        const isKnown = known.some((l) => l.cause.every((r) => cause.includes(r)));
        if (cause.includes(NEW) && !isKnown) {
          caused = true;
          failing++;
          const f = { order, priced, cause };
          if (!worst || shortfall(f) > shortfall(worst)) worst = f;
          if (!minimal || units(order) < units(minimal.order) || (units(order) === units(minimal.order) && priced.gross_rp < minimal.priced.gross_rp)) minimal = f;
        } else alreadyUnder++;
      }
      for (const i of items) {
        const cls = m.catalog.find((c) => c.sku === i.sku)!.cls;
        const cur = byClass.get(cls) ?? { worstPct: Infinity, failing: false };
        byClass.set(cls, { worstPct: Math.min(cur.worstPct, pct), failing: cur.failing || caused });
      }
    }
  }
  return {
    ordersWithVoucher,
    failing,
    worst,
    minimal,
    alreadyUnder,
    knownLeaks: known,
    byClass: [...byClass.entries()].map(([cls, v]) => ({ cls, ...v })).sort((a, b) => a.worstPct - b.worstPct),
    ms: performance.now() - t0,
  };
}

export type Suggestion =
  | { kind: "minSpend"; value: number; promo: UserPromo }
  | { kind: "exclude"; value: Cls[]; promo: UserPromo }
  | { kind: "pct"; value: number | null; promo: UserPromo | null };



/** The smallest changes that make the promo pass, in the order a shop owner would try them. */
export function suggestFixes(model: Model, u: UserPromo, known: Leak[] = knownLeaksFor(model, u.channel)): Suggestion[] {
  const passes = (m: Model, x: UserPromo) => checkUserPromo(m, x, known).failing === 0;
  const out: Suggestion[] = [];
  const first = checkUserPromo(model, u, known);
  if (first.failing === 0) return out;

  // Minimum spend: the smallest Rp5.000 step that passes (searched by halving; more spend never adds carts).
  const grid = Array.from({ length: 80 }, (_, i) => Math.ceil((u.minSpend_rp + 5_000) / 5_000) * 5_000 + i * 5_000);
  if (passes(model, { ...u, minSpend_rp: grid[grid.length - 1] })) {
    let lo = 0;
    let hi = grid.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (passes(model, { ...u, minSpend_rp: grid[mid] })) hi = mid;
      else lo = mid + 1;
    }
    out.push({ kind: "minSpend", value: grid[lo], promo: { ...u, minSpend_rp: grid[lo] } });
  }

  // Leave out the product classes in the losing carts.
  const leaking = first.byClass.filter((c) => c.failing).map((c) => c.cls);
  for (let k = 1; k <= Math.min(leaking.length, 3); k++) {
    const pick = leaking.slice(0, k);
    const promo = { ...u, exclude: [...u.exclude, ...pick] };
    if (passes(model, promo)) {
      out.push({ kind: "exclude", value: pick, promo });
      break;
    }
  }

  // Lower the discount: the largest whole percent that passes.
  let lo = 1;
  let hi = Math.min(u.pct, 90) - 1;
  let found: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (passes(model, { ...u, pct: mid })) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  out.push({ kind: "pct", value: found, promo: found ? { ...u, pct: found } : null });
  return out;
}
