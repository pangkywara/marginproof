/**
 * "Check a promo": add the promo the seller described to the channel's current rules, search every cart that uses it, and
 * suggest the smallest changes that make it pass. Every suggestion is re-checked the same way.
 */
import type { Cls, Model, Promo } from "./data.ts";
import { priceOrder } from "./price.ts";
import { carts, contexts, minimalCause, searchLeaks, shortfall, units, type Finding, type Leak } from "./search.ts";
import type { PastOrder } from "./history.ts";

export type PromoChannel = "shopee" | "tiktok" | "own_store";
export type UserPromo = { channel: PromoChannel; pct: number; cap_rp: number | null; minSpend_rp: number; exclude: Cls[]; quota?: number | null };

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

/** `firstOnly` stops at the first order the promo pushes under the rule: enough to answer "does it pass?". */
export function checkUserPromo(model: Model, u: UserPromo, known: Leak[] = knownLeaksFor(model, u.channel), firstOnly = false): PromoCheck {
  const t0 = performance.now();
  const m: Model = { ...model, promos: [...model.promos, toPromo(u)] };
  const ctxs = contexts(m, u.channel).filter((c) => c.codes.includes(NEW));
  let ordersWithVoucher = 0;
  let failing = 0;
  let alreadyUnder = 0;
  let worst: Finding | null = null;
  let minimal: Finding | null = null;
  const byClass = new Map<Cls, { worstPct: number; failing: boolean }>();
  scan: for (const items of carts(m, u.channel)) {
    for (const ctx of ctxs) {
      if (firstOnly && failing) break scan;
      const order = { channel: u.channel, items, ...ctx };
      const priced = priceOrder(m, order);
      if (!priced.applied.includes(NEW)) continue;
      ordersWithVoucher++;
      const pct = (priced.net_rp / priced.revenue_rp) * 100;
      let caused = false;
      if (!priced.ok) {
        // Already under only if the order still breaks the rule without the new voucher; otherwise the voucher caused it.
        if (priceOrder(model, order).ok) {
          const cause = minimalCause(m, order, priced.applied);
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
  const passes = (m: Model, x: UserPromo) => checkUserPromo(m, x, known, true).failing === 0;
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

const passesWith = (model: Model, u: UserPromo, known: Leak[]) => checkUserPromo(model, u, known, true).failing === 0;

/** Largest value on an ascending grid that passes, when passing is monotone down the grid (null if none passes). */
function largest(grid: number[], ok: (v: number) => boolean): number | null {
  let lo = 0;
  let hi = grid.length - 1;
  let found: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ok(grid[mid])) {
      found = grid[mid];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}
/** Smallest value on an ascending grid that passes, when passing is monotone up the grid. */
function smallestOk(grid: number[], ok: (v: number) => boolean): number | null {
  if (!ok(grid[grid.length - 1])) return null;
  let lo = 0;
  let hi = grid.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ok(grid[mid])) hi = mid;
    else lo = mid + 1;
  }
  return grid[lo];
}

export type Envelope = {
  maxPct: number | null; // with the cap and minimum spend as written
  minSpend_rp: number | null; // with the discount and cap as written
  maxCap_rp: number | null | "none"; // with the discount and minimum spend as written; "none" when no cap is needed
  exclude: Cls[] | null; // the fewest product types to leave out, with everything else as written
};
export type EnvelopePart = keyof Envelope;

/** One bound of the safe range, holding the other settings as written. Every bound is a full search of the carts. */
export function envelopePart<K extends EnvelopePart>(model: Model, u: UserPromo, part: K, known: Leak[] = knownLeaksFor(model, u.channel)): Envelope[K] {
  const ok = (x: UserPromo) => passesWith(model, x, known);
  if (part === "maxPct") return largest(Array.from({ length: 90 }, (_, i) => i + 1), (v) => ok({ ...u, pct: v })) as Envelope[K];
  if (part === "minSpend_rp") return smallestOk(Array.from({ length: 81 }, (_, i) => i * 5_000), (v) => ok({ ...u, minSpend_rp: v })) as Envelope[K];
  if (part === "maxCap_rp") return (ok({ ...u, cap_rp: null }) ? "none" : largest(Array.from({ length: 200 }, (_, i) => (i + 1) * 1_000), (v) => ok({ ...u, cap_rp: v }))) as Envelope[K];
  // the product types in the losing carts, fewest first
  const first = checkUserPromo(model, u, known);
  if (first.failing === 0) return [] as Cls[] as Envelope[K];
  // shortcut: only the 5 worst losing types are tried (each try is a full search); widen if a real catalogue needs it.
  const leaking = first.byClass.filter((c) => c.failing).map((c) => c.cls).slice(0, 5);
  const combos = (k: number, from = 0): Cls[][] => (k === 0 ? [[]] : leaking.slice(from).flatMap((c, i) => combos(k - 1, from + i + 1).map((rest) => [c, ...rest])));
  for (let k = 1; k <= Math.min(leaking.length, 3); k++) for (const set of combos(k)) if (ok({ ...u, exclude: [...u.exclude, ...set] })) return set as Envelope[K];
  return null as Envelope[K];
}

export const promoEnvelope = (model: Model, u: UserPromo, known: Leak[] = knownLeaksFor(model, u.channel)): Envelope => ({
  maxPct: envelopePart(model, u, "maxPct", known),
  minSpend_rp: envelopePart(model, u, "minSpend_rp", known),
  maxCap_rp: envelopePart(model, u, "maxCap_rp", known),
  exclude: envelopePart(model, u, "exclude", known),
});

export type Exposure = {
  orders: number; // past orders on the channel
  eligible: number; // of those, orders the voucher would apply to
  failing: number; // of those, orders the voucher would push under the rule
  perUse_rp: number; // average rupiah short of the rule per use of the voucher
  quota: number;
  quotaAssumed: boolean; // no quota was set, so 1.000 uses are assumed
  expected_rp: number; // quota × perUse
  worst_rp: number; // quota × the costliest order's shortfall: the bound if every use were the worst order
};

/**
 * What the promo costs across its quota. The expected figure replays the last 30 days of orders on the channel with the
 * voucher added; the worst case assumes every use is the costliest order the search found.
 */
export function promoExposure(model: Model, u: UserPromo, check: PromoCheck, history: PastOrder[], known: Leak[] = check.knownLeaks): Exposure {
  const m: Model = { ...model, promos: [...model.promos, toPromo(u)] };
  const own = model.promos.filter((p) => p.channel === u.channel && p.trigger === "code" && p.kind === "order").map((p) => p.id);
  let orders = 0;
  let eligible = 0;
  let failing = 0;
  let short = 0;
  for (const o of history) {
    if (o.channel !== u.channel) continue;
    orders++;
    // one shop voucher per order: the new one takes the place of the shop's existing order vouchers
    const order = { ...o, codes: [...o.codes.filter((c) => !own.includes(c)), NEW] };
    const priced = priceOrder(m, order);
    if (!priced.applied.includes(NEW)) continue;
    eligible++;
    if (priced.ok) continue;
    const cause = minimalCause(m, order, priced.applied);
    if (cause.includes(NEW) && !known.some((l) => l.cause.every((r) => cause.includes(r)))) {
      failing++;
      short += priced.target_rp - priced.net_rp;
    }
  }
  const quota = u.quota ?? 1_000;
  const perUse = eligible ? short / eligible : 0;
  return { orders, eligible, failing, perUse_rp: Math.round(perUse), quota, quotaAssumed: u.quota == null, expected_rp: Math.round(perUse * quota), worst_rp: check.worst ? quota * shortfall(check.worst) : 0 };
}
