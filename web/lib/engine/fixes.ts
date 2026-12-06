/**
 * Fix search (F7): for each leak, candidate rule changes from a few families. Each candidate is tuned to the smallest change
 * that closes its leak, then re-checked on the whole cart space together with the golden carts.
 */
import { channelName, clsLabel, type ChannelId, type Model, type Order } from "./data.ts";
import { priceOrder } from "./price.ts";
import { searchLeaks, type Leak } from "./search.ts";
import { safePrice } from "./prices.ts";

export type GoldenCart = { id: string; cart: string; expect: string; order: Order; keeps: string };

/** Promos the seller wants to keep working: every fix must leave these orders getting the named discount. */
export const goldenCarts: GoldenCart[] = [
  { id: "G1", cart: "VIP buys 2 bags of Gayo beans with SENJA20", expect: "Still gets SENJA20", keeps: "SENJA20", order: { channel: "own_store", items: [{ sku: "BN-250-GAYO", qty: 2 }], codes: ["SENJA20"], tier: "vip", zone: "java", rep_pct: 0 } },
  { id: "G2", cart: "Rp245.000 order shipped to Java", expect: "Free shipping still applies", keeps: "FREESHIP150", order: { channel: "own_store", items: [{ sku: "BN-1KG-HOUSE", qty: 1 }], codes: [], tier: "regular", zone: "java", rep_pct: 0 } },
  { id: "G3", cart: "Rp101.000 order on Shopee with V15", expect: "V15 still applies", keeps: "V15", order: { channel: "shopee", items: [{ sku: "BN-250-GAYO", qty: 1 }, { sku: "GR-BRUSH", qty: 1 }], codes: ["V15"], tier: "regular", zone: "java", rep_pct: 0 } },
];

export const goldenHolds = (model: Model, g: GoldenCart) => priceOrder(model, g.order).applied.includes(g.keeps);

/** Where the seller makes the change, and the clicks to get there. */
export type How = { where: string; steps: string[] };

export type Fix = {
  id: string;
  sentence: string;
  how: How;
  target: string; // leak key it is made for
  cost: "Low cost" | "Medium cost";
  apply: (m: Model) => Model;
};

const rp = (v: number) => `Rp${v.toLocaleString("id-ID")}`;
const editPromo = (m: Model, id: string, edit: (p: Model["promos"][number]) => Model["promos"][number] | null): Model => ({
  ...m,
  promos: m.promos.flatMap((p) => (p.id === id ? [edit(p)].filter((x) => x !== null) : [p])),
});

/** A leak is closed when no leak left on its channel still contains its rules (a bigger combination would be the same leak). */
const stillOpen = (left: Leak[], leak: Leak) => left.some((l) => l.channel === leak.channel && leak.cause.every((r) => l.cause.includes(r)));
const closes = (m: Model, leak: Leak) => !stillOpen(searchLeaks(m, { channels: [leak.channel] }).leaks, leak);

/** Smallest value on a grid that closes the leak, assuming more of the change never reopens it (checked by the full re-check). */
function smallest(grid: number[], works: (v: number) => boolean): number | null {
  let lo = 0;
  let hi = grid.length - 1;
  if (!works(grid[hi])) return null;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (works(grid[mid])) hi = mid;
    else lo = mid + 1;
  }
  return grid[lo];
}

const console_: Record<ChannelId, string> = {
  own_store: "Shopify admin",
  shopee: "Shopee Seller Centre",
  tiktok: "TikTok Shop Seller Center",
  b2b: "Café contract with Kafe Teduh",
};
const voucherPath: Record<ChannelId, string> = {
  own_store: "Discounts",
  shopee: "Marketing Centre → Vouchers",
  tiktok: "Marketing → Promotions → Vouchers",
  b2b: "",
};
const productsIn = (m: Model, cls: string, ch: ChannelId) =>
  m.catalog.filter((c) => c.cls === cls && c.price[ch] !== undefined).map((c) => c.name).join(", ");

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

/** Candidate fixes for one leak. Families are keyed by the leak's rules; unknown leaks get none (shown as "no automatic fix"). */
export function candidatesFor(model: Model, leak: Leak): Fix[] {
  const has = (r: string) => leak.cause.includes(r);
  const out: Fix[] = [];
  const ch: ChannelId = leak.channel;

  for (const id of leak.cause) {
    const promo = model.promos.find((p) => p.id === id);
    if (!promo || promo.trigger !== "code") continue;
    // Raise the minimum spend.
    if (promo.kind === "order" && leak.cause.length === 1) {
      const from = promo.minSpend_rp ?? 0;
      const v = smallest(range(from + 5_000, 400_000, 5_000), (x) => closes(editPromo(model, id, (p) => ({ ...p, minSpend_rp: x })), leak));
      if (v)
        out.push({
          id: `${id}-min`,
          target: leak.key,
          cost: "Low cost",
          sentence: `Raise the ${id} minimum spend from ${rp(from)} to ${rp(v)}`,
          how: { where: console_[ch], steps: [voucherPath[ch], `Open ${id} and choose Edit`, `Set the minimum spend to ${rp(v)}`, "Save"] },
          apply: (m) => editPromo(m, id, (p) => ({ ...p, minSpend_rp: v })),
        });
    }
    // Leave the leaking product class out of the voucher.
    if (promo.kind === "order") {
      const cls = [...new Set([leak.minimal, leak.worst].flatMap((f) => f.order.items.map((i) => model.catalog.find((c) => c.sku === i.sku)!.cls)))];
      for (const c of cls) {
        const edit = (m: Model) => editPromo(m, id, (p) => ({ ...p, exclude: [...(p.exclude ?? []), c] }));
        if (closes(edit(model), leak)) {
          out.push({
            id: `${id}-exclude-${c}`,
            target: leak.key,
            cost: "Low cost",
            sentence: `Leave ${clsLabel[c]} out of ${id}`,
            how: { where: console_[ch], steps: [voucherPath[ch], `Open ${id} and choose Edit`, "Set the voucher to specific products", `Remove ${productsIn(model, c, ch)}`, "Save"] },
            apply: edit,
          });
          break;
        }
      }
    }
    // Stop a product code combining with order discounts.
    if (promo.kind === "product" && promo.combines.order && leak.cause.some((r) => model.promos.find((p) => p.id === r)?.kind === "order")) {
      const edit = (m: Model) => editPromo(m, id, (p) => ({ ...p, combines: { ...p.combines, order: false } }));
      const names = leak.cause.filter((r) => model.promos.find((p) => p.id === r)?.kind === "order").map((r) => model.promos.find((p) => p.id === r)!.label);
      if (closes(edit(model), leak))
        out.push({
          id: `${id}-combine`,
          target: leak.key,
          cost: "Low cost",
          sentence: `Stop ${id} combining with order discounts (${names.join(", ")})`,
          how: { where: console_[ch], steps: ["Discounts", `Open ${id}`, "Under Combinations, clear Order discounts", "Save"] },
          apply: edit,
        });
      out.push({
        id: `${id}-drop`,
        target: leak.key,
        cost: "Low cost",
        sentence: `Remove the ${id} code entirely`,
        how: { where: console_[ch], steps: ["Discounts", `Open ${id}`, "Deactivate the discount"] },
        apply: (m) => editPromo(m, id, () => null),
      });
    }
  }

  if (has("FREESHIP150")) {
    const zone = leak.worst.order.zone;
    const zoneName = zone[0].toUpperCase() + zone.slice(1);
    const set = (m: Model, v: number | null) => ({ ...m, freeShipping: { ...m.freeShipping, zoneThreshold: { ...m.freeShipping.zoneThreshold, [zone]: v } } });
    const v = smallest(range(model.freeShipping.threshold_rp + 50_000, 2_000_000, 50_000), (x) => closes(set(model, x), leak));
    const ship = ["Settings → Shipping and delivery", `Open the shipping zone for ${zoneName}`];
    if (v)
      out.push({
        id: "freeship-zone",
        target: leak.key,
        cost: "Medium cost",
        sentence: `Raise the free-shipping threshold for ${zoneName} to ${rp(v)}`,
        how: { where: console_.own_store, steps: [...ship, `Edit the free rate: orders from ${rp(v)}`, "Save"] },
        apply: (m) => set(m, v),
      });
    out.push({
      id: "freeship-zone-off",
      target: leak.key,
      cost: "Medium cost",
      sentence: `Stop free shipping to ${zoneName}`,
      how: { where: console_.own_store, steps: [...ship, "Delete the free rate", "Save"] },
      apply: (m) => set(m, null),
    });
  }

  if (has("REP5") && has("REBATE6")) {
    const capped = (m: Model, x: number) => ({ ...m, b2b: { ...m.b2b, rep_max_with_rebate_pct: x } });
    let best: number | null = null;
    for (let x = model.b2b.rep_max_pct - 1; x >= 0; x--) {
      if (closes(capped(model, x), leak)) {
        best = x;
        break;
      }
    }
    if (best !== null) {
      const v = best;
      out.push({
        id: "rep-cap",
        target: leak.key,
        cost: "Medium cost",
        sentence: v === 0 ? "No rep discount once the quarterly rebate applies" : `Cap the rep discount at ${v}% once the quarterly rebate applies`,
        how: {
          where: console_.b2b,
          steps: [
            v === 0 ? "Add to the discount clause: the rep discount does not apply to orders that earn the quarterly rebate" : `Add to the discount clause: on orders that earn the quarterly rebate, the rep discount is at most ${v}%`,
            "Send the amendment to Kafe Teduh for signature",
            "Tell the sales reps",
          ],
        },
        apply: (m) => capped(m, v),
      });
    }
  }

  // Raise the list price of the leaking product on this channel to its safe price.
  if (ch !== "b2b" && leak.minimal.order.items.length === 1) {
    const sku = leak.minimal.order.items[0].sku;
    const s = safePrice(model, sku, ch);
    const product = model.catalog.find((c) => c.sku === sku)!;
    if (s && s.safe_rp > s.current_rp) {
      const v = s.safe_rp;
      const apply = (m: Model): Model => ({ ...m, catalog: m.catalog.map((c) => (c.sku === sku ? { ...c, price: { ...c.price, [ch]: v } } : c)) });
      const productPath: Record<ChannelId, string> = { own_store: "Products", shopee: "Product → My Products", tiktok: "Products → Manage products", b2b: "" };
      out.push({
        id: `${sku}-price`,
        target: leak.key,
        cost: "Medium cost",
        sentence: `Raise the ${product.name.toLowerCase()} to ${rp(v)} on ${channelName[ch]}`,
        how: { where: console_[ch], steps: [productPath[ch], `Open ${product.name}`, `Set the price to ${rp(v)}`, "Save"] },
        apply,
      });
    }
  }
  return out;
}

export const applyFixes = (model: Model, fixes: Fix[]) => fixes.reduce((m, f) => f.apply(m), model);

export type RatedFix = Fix & { closes: string[]; breaks: string[] };

/** Every candidate, with what it closes and which golden carts it breaks, each measured on its own. */
export function rateFixes(model: Model, leaks: Leak[]): RatedFix[] {
  return leaks.flatMap((leak) =>
    candidatesFor(model, leak).map((f) => {
      const after = f.apply(model);
      const left = searchLeaks(after, { channels: [leak.channel] }).leaks;
      return {
        ...f,
        closes: leaks.filter((l) => l.channel === leak.channel && !stillOpen(left, l)).map((l) => l.key),
        breaks: goldenCarts.filter((g) => !goldenHolds(after, g)).map((g) => g.id),
      };
    }),
  );
}

/** Per leak, the first fix (cheapest family first) that closes it and keeps every golden cart. */
export function recommend(fixes: RatedFix[], leaks: Leak[]): string[] {
  const rank = (f: RatedFix) => (f.cost === "Low cost" ? 0 : 1);
  return leaks.flatMap((l) => {
    const f = fixes.filter((f) => f.target === l.key && f.closes.includes(l.key) && f.breaks.length === 0).sort((a, b) => rank(a) - rank(b))[0];
    return f ? [f.id] : [];
  });
}
