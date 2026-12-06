/**
 * The search: every cart in a bounded space, priced by the model, checked against the margin rule.
 * A leak is the smallest set of rules that makes some cart break the rule; each leak keeps its minimal and worst cart.
 *
 * Bounds (stated wherever a result is claimed): up to 4 units from the catalogue per marketplace order, every code
 * combination, both customer tiers and all three shipping zones; B2B orders of 1–40 units with any rep discount.
 */
import type { ChannelId, Model, Order, Zone } from "./data.ts";
import { priceOrder, type Priced } from "./price.ts";

export const CHANNELS: ChannelId[] = ["own_store", "shopee", "tiktok", "b2b"];
export const MAX_UNITS = 4;
export const B2B_MAX_UNITS = 40;
const ZONES: Zone[] = ["java", "sumatra", "papua"];

/** Every multiset of up to `max` units drawn from `skus`. */
function multisets(skus: string[], max: number): { sku: string; qty: number }[][] {
  const out: { sku: string; qty: number }[][] = [];
  const walk = (start: number, left: number, cart: { sku: string; qty: number }[]) => {
    if (cart.length) out.push(cart);
    if (!left) return;
    for (let i = start; i < skus.length; i++) {
      for (let q = 1; q <= left; q++) walk(i + 1, left - q, [...cart, { sku: skus[i], qty: q }]);
    }
  };
  walk(0, max, []);
  return out;
}

const subsets = <T>(xs: T[]): T[][] => xs.reduce<T[][]>((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]]);

/** How a customer can order on a channel: codes, tier and zone (and, for B2B, the rep's discount). */
export function contexts(model: Model, channel: ChannelId): Omit<Order, "items" | "channel">[] {
  if (channel === "b2b") return Array.from({ length: model.b2b.rep_max_pct + 1 }, (_, rep) => ({ codes: [], tier: "regular", zone: "java", rep_pct: rep }));
  const codes = model.promos.filter((p) => p.channel === channel && p.trigger === "code").map((p) => p.id);
  // Marketplaces take one shop voucher per order; the own store takes any combination the codes allow.
  const codeSets = channel === "own_store" ? subsets(codes) : [[], ...codes.map((c) => [c])];
  const tiers = model.promos.some((p) => p.channel === channel && p.trigger === "vip") ? (["regular", "vip"] as const) : (["regular"] as const);
  const zones = channel === "own_store" ? ZONES : (["java"] as Zone[]);
  return codeSets.flatMap((c) => tiers.flatMap((tier) => zones.map((zone) => ({ codes: c, tier, zone, rep_pct: 0 }))));
}

const cartCache = new WeakMap<Model["catalog"], Map<ChannelId, { sku: string; qty: number }[][]>>();
export function carts(model: Model, channel: ChannelId) {
  let byChannel = cartCache.get(model.catalog);
  if (!byChannel) cartCache.set(model.catalog, (byChannel = new Map()));
  let list = byChannel.get(channel);
  if (!list) {
    const skus = model.catalog.filter((s) => s.price[channel] !== undefined).map((s) => s.sku);
    list = channel === "b2b" ? skus.flatMap((sku) => Array.from({ length: B2B_MAX_UNITS }, (_, i) => [{ sku, qty: i + 1 }])) : multisets(skus, MAX_UNITS);
    byChannel.set(channel, list);
  }
  return list;
}

export type Finding = { order: Order; priced: Priced; cause: string[] };
export type Leak = {
  key: string;
  channel: ChannelId;
  cause: string[]; // rule ids; empty = the price itself is too low on this channel
  carts: number; // orders in the space that this leak makes break the rule
  minimal: Finding; // fewest units, then lowest gross: the one a bargain hunter finds first
  worst: Finding; // furthest below the rule: the costliest order of this leak
};

export const leakKey = (channel: ChannelId, cause: string[]) => `${channel}:${[...cause].sort().join("+") || "price"}`;

/** The smallest subset of the applied rules that still breaks the margin rule on this order. */
export function minimalCause(model: Model, order: Order, applied: string[]): string[] {
  for (const s of subsets(applied).sort((a, b) => a.length - b.length || a.join().localeCompare(b.join()))) {
    if (!priceOrder(model, order, new Set(s)).ok) return [...s].sort();
  }
  return [...applied].sort();
}

export const units = (o: Order) => o.items.reduce((s, i) => s + i.qty, 0);
/** Rupiah below the margin rule: how far this order misses it. */
export const shortfall = (f: { priced: Priced }) => f.priced.target_rp - f.priced.net_rp;

export type SearchResult = { leaks: Leak[]; evaluated: number; failing: number; ms: number };

/**
 * Every failing cart has a minimal cause. Leaks are the minimal causes that contain no other cause on the same channel;
 * a cart whose cause contains a leak's rules is that leak getting worse, and counts toward it.
 */
export function searchLeaks(model: Model, opts: { channels?: ChannelId[]; where?: (o: Order) => boolean } = {}): SearchResult {
  const t0 = performance.now();
  const failures: Finding[] = [];
  let evaluated = 0;
  for (const channel of opts.channels ?? CHANNELS) {
    const ctxs = contexts(model, channel);
    for (const items of carts(model, channel)) {
      for (const ctx of ctxs) {
        const order: Order = { channel, items, ...ctx };
        if (opts.where && !opts.where(order)) continue;
        evaluated++;
        const priced = priceOrder(model, order);
        if (!priced.ok) failures.push({ order, priced, cause: minimalCause(model, order, priced.applied) });
      }
    }
  }

  const contains = (big: string[], small: string[]) => small.every((r) => big.includes(r));
  const roots: { channel: ChannelId; cause: string[] }[] = [];
  for (const f of [...failures].sort((a, b) => a.cause.length - b.cause.length)) {
    const ch = f.order.channel;
    if (!roots.some((r) => r.channel === ch && contains(f.cause, r.cause))) roots.push({ channel: ch, cause: f.cause });
  }

  const leaks = new Map<string, Leak>();
  for (const f of failures) {
    const root = roots.find((r) => r.channel === f.order.channel && contains(f.cause, r.cause))!;
    const key = leakKey(root.channel, root.cause);
    const leak = leaks.get(key);
    if (!leak) {
      leaks.set(key, { key, channel: root.channel, cause: root.cause, carts: 1, minimal: f, worst: f });
      continue;
    }
    leak.carts++;
    const m = leak.minimal;
    // the minimal cart shows the leak's own rules, so prefer carts whose cause is exactly the leak's
    const exact = (x: Finding) => x.cause.length === root.cause.length;
    const better = (exact(f) && !exact(m)) || (exact(f) === exact(m) && (units(f.order) < units(m.order) || (units(f.order) === units(m.order) && f.priced.gross_rp < m.priced.gross_rp)));
    if (better) leak.minimal = f;
    if (shortfall(f) > shortfall(leak.worst)) leak.worst = f;
  }
  const order = (l: Leak) => CHANNELS.indexOf(l.channel);
  return {
    leaks: [...leaks.values()].sort((a, b) => order(a) - order(b) || a.key.localeCompare(b.key)),
    evaluated,
    failing: failures.length,
    ms: performance.now() - t0,
  };
}
