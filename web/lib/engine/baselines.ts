/**
 * Baselines (docs/TESTING.md §2): what a QA team's test plan and random fuzzing find on the same rules, scored against the
 * leaks the exhaustive search found. Both run on the same model and count a leak only when one of their carts breaks the rule
 * because of that leak's rules.
 */
import type { ChannelId, Model, Order, Tier, Zone } from "./data.ts";
import { priceOrder } from "./price.ts";
import { B2B_MAX_UNITS, minimalCause, shortfall, type Leak } from "./search.ts";

/** The 20 carts a careful QA tester writes before a launch: one per promo, the thresholds, a few big orders. */
export const qaPlan: Order[] = (
  [
    ["own_store", [["BN-250-GAYO", 1]], [], "regular", "java"],
    ["own_store", [["BN-250-GAYO", 2]], [], "regular", "java"],
    ["own_store", [["BN-250-TORAJA", 2]], ["STORE10"], "regular", "java"],
    ["own_store", [["CB-1L", 2]], ["SENJA20"], "regular", "java"],
    ["own_store", [["BN-250-GAYO", 1], ["DRP-10", 1]], ["STORE10"], "vip", "java"],
    ["own_store", [["DRP-05", 2]], [], "regular", "sumatra"],
    ["own_store", [["BN-1KG-HOUSE", 1]], [], "regular", "java"],
    ["own_store", [["GR-HAND", 1]], ["STORE10"], "regular", "sumatra"],
    ["own_store", [["BG-V60", 1], ["DRP-10", 1]], [], "regular", "java"],
    ["shopee", [["BN-250-GAYO", 1]], ["V15"], "regular", "java"],
    ["shopee", [["BN-1KG-HOUSE", 1]], ["V15"], "regular", "java"],
    ["shopee", [["DRP-10", 1]], ["V15"], "regular", "java"],
    ["shopee", [["GR-HAND", 1]], [], "regular", "java"],
    ["tiktok", [["BN-250-GAYO", 2]], ["TT10"], "regular", "java"],
    ["tiktok", [["DRP-05", 1]], ["TT10"], "regular", "java"],
    ["tiktok", [["BN-1KG-HOUSE", 1]], ["TT10"], "regular", "java"],
    ["tiktok", [["MR-TOTE", 1]], [], "regular", "java"],
    ["b2b", [["BN-1KG-HOUSE", 10]], [], "regular", "java", 5],
    ["b2b", [["BN-1KG-HOUSE", 20]], [], "regular", "java", 3],
    ["b2b", [["BN-1KG-HOUSE", 30]], [], "regular", "java", 0],
  ] as [ChannelId, [string, number][], string[], Tier, Zone, number?][]
).map(([channel, items, codes, tier, zone, rep]) => ({ channel, items: items.map(([sku, qty]) => ({ sku, qty })), codes, tier, zone, rep_pct: rep ?? 0 }));

/** Deterministic PRNG so the scoreboard is reproducible (seed 7). */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random valid orders across all channels: 1–4 units (B2B 1–40), random codes, tier, zone and rep discount. */
export function fuzzOrders(model: Model, n = 10_000, seed = 7): Order[] {
  const rnd = mulberry32(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const channels: ChannelId[] = ["own_store", "shopee", "tiktok", "b2b"];
  const out: Order[] = [];
  for (let k = 0; k < n; k++) {
    const channel = pick(channels);
    const skus = model.catalog.filter((c) => c.price[channel] !== undefined).map((c) => c.sku);
    const items = new Map<string, number>();
    if (channel === "b2b") items.set(pick(skus), 1 + Math.floor(rnd() * B2B_MAX_UNITS));
    else
      for (let u = 1 + Math.floor(rnd() * 4); u > 0; u--) {
        const sku = pick(skus);
        items.set(sku, (items.get(sku) ?? 0) + 1);
      }
    const codes = model.promos.filter((p) => p.channel === channel && p.trigger === "code" && rnd() < 0.5).map((p) => p.id);
    out.push({
      channel,
      items: [...items.entries()].filter(([, q]) => q > 0).map(([sku, qty]) => ({ sku, qty })),
      codes: channel === "own_store" ? codes : codes.slice(0, 1),
      tier: rnd() < 0.3 ? "vip" : "regular",
      zone: channel === "own_store" ? pick(["java", "sumatra", "papua"] as const) : "java",
      rep_pct: channel === "b2b" ? Math.floor(rnd() * (model.b2b.rep_max_pct + 1)) : 0,
    });
  }
  return out.filter((o) => o.items.length);
}

export type BaselineRun = { tried: number; failing: number; found: string[]; worstShortfall_rp: number; ms: number };

export function runBaseline(model: Model, orders: Order[], leaks: Leak[]): BaselineRun {
  const t0 = performance.now();
  const found = new Set<string>();
  let failing = 0;
  let worstShortfall = 0;
  for (const order of orders) {
    const priced = priceOrder(model, order);
    if (priced.ok) continue;
    failing++;
    worstShortfall = Math.max(worstShortfall, shortfall({ priced }));
    const cause = minimalCause(model, order, priced.applied);
    const leak = leaks.find((l) => l.channel === order.channel && l.cause.every((r) => cause.includes(r)));
    if (leak) found.add(leak.key);
  }
  return { tried: orders.length, failing, found: [...found], worstShortfall_rp: worstShortfall, ms: performance.now() - t0 };
}
