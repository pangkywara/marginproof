/**
 * Safe minimum price (F4): per product and channel, the lowest list price (on a Rp500 grid) at which the product, sold on
 * its own in any quantity up to 4, keeps the margin rule under every allowed code, tier and zone.
 */
import type { ChannelId, Model, Order } from "./data.ts";
import { priceOrder } from "./price.ts";
import { contexts, MAX_UNITS } from "./search.ts";

const STEP = 500;

function passesAt(model: Model, sku: string, channel: ChannelId, price: number) {
  const m: Model = { ...model, catalog: model.catalog.map((c) => (c.sku === sku ? { ...c, price: { ...c.price, [channel]: price } } : c)) };
  for (const ctx of contexts(m, channel)) {
    for (let q = 1; q <= MAX_UNITS; q++) {
      const order: Order = { channel, items: [{ sku, qty: q }], ...ctx };
      if (!priceOrder(m, order).ok) return false;
    }
  }
  return true;
}

export type SafePrice = { current_rp: number; safe_rp: number; scanned: boolean };

export function safePrice(model: Model, sku: string, channel: ChannelId): SafePrice | null {
  const product = model.catalog.find((c) => c.sku === sku);
  const current = product?.price[channel];
  if (!product || current === undefined) return null;
  const grid = (v: number) => Math.ceil(v / STEP) * STEP;
  let p = grid(current);
  if (passesAt(model, sku, channel, p)) {
    // walk down to the first failing price
    while (p - STEP > product.hpp_rp && passesAt(model, sku, channel, p - STEP)) p -= STEP;
  } else {
    // walk up to the first passing price
    while (p < current * 3 && !passesAt(model, sku, channel, p)) p += STEP;
    // Nothing up to 3× the current price passes: say "not found" rather than return a failing price as safe.
    if (!passesAt(model, sku, channel, p)) return null;
  }
  // Thresholds (minimum spends, free shipping) can make a lower price pass again: look a little further down.
  let scanned = false;
  for (let k = 2; k <= 12 && p - k * STEP > product.hpp_rp; k++) {
    if (passesAt(model, sku, channel, p - k * STEP)) {
      scanned = true;
      break;
    }
  }
  return { current_rp: current, safe_rp: p, scanned };
}

export function safePriceTable(model: Model, channels: ChannelId[] = ["own_store", "shopee", "tiktok"]) {
  return model.catalog.map((c) => ({
    sku: c.sku,
    name: c.name,
    cls: c.cls,
    prices: Object.fromEntries(channels.flatMap((ch) => {
      const s = safePrice(model, c.sku, ch);
      return s ? [[ch, s]] : [];
    })) as Partial<Record<ChannelId, SafePrice>>,
  }));
}
