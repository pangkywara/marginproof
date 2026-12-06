/**
 * Past orders: price every order the shop already took under the current rules, and attribute each one that misses the
 * margin rule to the leak that causes it. This turns a leak into money: how many real orders it touched and how many
 * rupiah they fell short of the rule.
 *
 * The demo history is generated from a fixed seed with a plausible order mix (30 days); a seller can upload their own.
 */
import type { ChannelId, Model, Order, Tier, Zone } from "./data.ts";
import { priceOrder, type Priced } from "./price.ts";
import { minimalCause, type Leak } from "./search.ts";

export type PastOrder = Order & { id: string; date: string };

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Orders per channel over 30 days, and how each channel's customers buy. */
const mix: Record<ChannelId, { orders: number; skus: [string, number][]; lines: number[]; qty: number[]; codes: [string, number][]; vip: number }> = {
  own_store: {
    orders: 420,
    skus: [["BN-250-GAYO", 22], ["BN-250-TORAJA", 16], ["BN-1KG-HOUSE", 9], ["DRP-05", 8], ["DRP-10", 9], ["SCH-10", 4], ["CB-1L", 8], ["CB-250", 9], ["GR-HAND", 3], ["GR-BRUSH", 3], ["BG-V60", 5], ["MR-TOTE", 4]],
    lines: [1, 1, 1, 2, 2, 3],
    qty: [1, 1, 1, 2, 2, 3],
    codes: [["STORE10", 0.28], ["SENJA20", 0.12]],
    vip: 0.18,
  },
  shopee: {
    orders: 900,
    skus: [["BN-250-GAYO", 20], ["BN-250-TORAJA", 12], ["BN-1KG-HOUSE", 6], ["DRP-05", 14], ["DRP-10", 12], ["SCH-10", 12], ["CB-1L", 5], ["CB-250", 8], ["GR-HAND", 2], ["GR-BRUSH", 4], ["BG-V60", 3], ["MR-TOTE", 2]],
    lines: [1, 1, 1, 1, 2, 2],
    qty: [1, 1, 1, 2, 2, 3, 4],
    codes: [["V15", 0.45]],
    vip: 0,
  },
  tiktok: {
    orders: 380,
    skus: [["BN-250-GAYO", 18], ["BN-250-TORAJA", 10], ["BN-1KG-HOUSE", 5], ["DRP-05", 12], ["DRP-10", 10], ["SCH-10", 8], ["CB-1L", 4], ["CB-250", 8], ["GR-HAND", 6], ["GR-BRUSH", 4], ["BG-V60", 4], ["MR-TOTE", 5], ["ES-MACHINE", 1]],
    lines: [1, 1, 1, 2],
    qty: [1, 1, 1, 2, 2, 3],
    codes: [["TT10", 0.4]],
    vip: 0,
  },
  b2b: { orders: 8, skus: [["BN-1KG-HOUSE", 1]], lines: [1], qty: [], codes: [], vip: 0 },
};
const zones: [Zone, number][] = [["java", 0.68], ["sumatra", 0.2], ["papua", 0.12]];

const START = Date.UTC(2026, 10, 6); // 6 Nov 2026 – 5 Dec 2026
export const HISTORY_DAYS = 30;

/** Kopi Senja's last 30 days of orders (demo data, seed 11). */
export function demoHistory(model: Model, seed = 11): PastOrder[] {
  const rnd = mulberry32(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const weighted = <T>(xs: readonly [T, number][]) => {
    let r = rnd() * xs.reduce((s, [, w]) => s + w, 0);
    for (const [x, w] of xs) if ((r -= w) <= 0) return x;
    return xs[xs.length - 1][0];
  };
  const out: PastOrder[] = [];
  let n = 1;
  for (const channel of ["own_store", "shopee", "tiktok", "b2b"] as ChannelId[]) {
    const m = mix[channel];
    const sold = m.skus.filter(([sku]) => model.catalog.find((c) => c.sku === sku)?.price[channel] !== undefined);
    for (let k = 0; k < m.orders; k++) {
      const items = new Map<string, number>();
      if (channel === "b2b") items.set("BN-1KG-HOUSE", 10 + Math.floor(rnd() * 31));
      else for (let l = pick(m.lines); l > 0; l--) {
        const sku = weighted(sold);
        items.set(sku, Math.min(4, (items.get(sku) ?? 0) + pick(m.qty)));
      }
      const codes = m.codes.filter(([, p]) => rnd() < p).map(([c]) => c);
      const tier: Tier = rnd() < m.vip ? "vip" : "regular";
      const zone: Zone = channel === "own_store" ? weighted(zones) : "java";
      const rep_pct = channel === "b2b" ? Math.floor(rnd() * 6) : 0;
      const date = new Date(START + Math.floor(rnd() * HISTORY_DAYS) * 86_400_000).toISOString().slice(0, 10);
      out.push({ id: `KS-${String(n++).padStart(5, "0")}`, date, channel, items: [...items].map(([sku, qty]) => ({ sku, qty })), codes, tier, zone, rep_pct });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export type CheckedOrder = { order: PastOrder; priced: Priced; leak: string | null; short_rp: number };
export type LeakMoney = { orders: number; short_rp: number; lost_rp: number };
export type HistoryResult = {
  orders: number;
  from: string;
  to: string;
  under: CheckedOrder[]; // orders that missed the rule, costliest first
  short_rp: number; // rupiah these orders fell short of the rule
  lost_rp: number; // rupiah lost outright (net below zero)
  byLeak: Record<string, LeakMoney>;
  byChannel: Record<ChannelId, { orders: number; under: number; short_rp: number }>;
};

/** Price every past order on the model; orders under the rule are attributed to the leak whose rules they contain. */
export function checkHistory(model: Model, orders: PastOrder[], leaks: Leak[]): HistoryResult {
  const byChannel = Object.fromEntries((["own_store", "shopee", "tiktok", "b2b"] as ChannelId[]).map((c) => [c, { orders: 0, under: 0, short_rp: 0 }])) as HistoryResult["byChannel"];
  const byLeak: Record<string, LeakMoney> = {};
  const under: CheckedOrder[] = [];
  let short = 0;
  let lost = 0;
  for (const order of orders) {
    const priced = priceOrder(model, order);
    byChannel[order.channel].orders++;
    if (priced.ok) continue;
    const cause = minimalCause(model, order, priced.applied);
    const leak = leaks.find((l) => l.channel === order.channel && l.cause.every((r) => cause.includes(r)))?.key ?? null;
    const s = priced.target_rp - priced.net_rp;
    const l = Math.max(0, -priced.net_rp);
    under.push({ order, priced, leak, short_rp: s });
    short += s;
    lost += l;
    byChannel[order.channel].under++;
    byChannel[order.channel].short_rp += s;
    const k = leak ?? "other";
    byLeak[k] ??= { orders: 0, short_rp: 0, lost_rp: 0 };
    byLeak[k].orders++;
    byLeak[k].short_rp += s;
    byLeak[k].lost_rp += l;
  }
  const dates = orders.map((o) => o.date).sort();
  return { orders: orders.length, from: dates[0] ?? "", to: dates[dates.length - 1] ?? "", under: under.sort((a, b) => b.short_rp - a.short_rp), short_rp: short, lost_rp: lost, byLeak, byChannel };
}

/** CSV the seller can export from their shops: one row per order line. */
export const HISTORY_COLUMNS = ["order_id", "date", "channel", "sku", "qty", "codes", "tier", "zone", "rep_pct"] as const;

export function historyToCsv(orders: PastOrder[]): string {
  const rows = orders.flatMap((o) => o.items.map((i) => [o.id, o.date, o.channel, i.sku, i.qty, o.codes.join("|"), o.tier, o.zone, o.rep_pct].join(",")));
  return [HISTORY_COLUMNS.join(","), ...rows].join("\n");
}

/** One CSV line into fields: commas inside double quotes stay in the field, and "" is a literal quote. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(field);
      field = "";
    } else field += ch;
  }
  out.push(field);
  return out.map((x) => x.trim());
}

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);

/** Parse an order export. Lines that cannot be read are reported, never guessed. */
export function parseHistoryCsv(model: Model, text: string): { orders: PastOrder[]; errors: string[] } {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0] ? splitCsvLine(lines[0]).map((h) => h.toLowerCase()) : [];
  const col = (name: string) => head.indexOf(name);
  const missing = HISTORY_COLUMNS.filter((c) => col(c) < 0 && c !== "rep_pct" && c !== "tier" && c !== "zone" && c !== "codes");
  if (missing.length) return { orders: [], errors: [`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`] };
  const byId = new Map<string, PastOrder>();
  const errors: string[] = [];
  const channels: ChannelId[] = ["own_store", "shopee", "tiktok", "b2b"];
  lines.slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const f = splitCsvLine(line);
    const get = (name: string) => (col(name) >= 0 ? (f[col(name)] ?? "") : "");
    const channel = get("channel") as ChannelId;
    const sku = get("sku");
    const qty = Number(get("qty"));
    const where = `Line ${i + 2}`;
    if (!channels.includes(channel)) return void errors.push(`${where}: unknown channel “${get("channel")}”`);
    const product = model.catalog.find((c) => c.sku === sku);
    if (!product || product.price[channel] === undefined) return void errors.push(`${where}: ${sku || "no SKU"} is not sold on ${channel}`);
    if (!Number.isInteger(qty) || qty < 1) return void errors.push(`${where}: quantity “${get("qty")}” is not a whole number`);
    const date = get("date");
    if (!isDate(date)) return void errors.push(`${where}: date “${date}” is not a YYYY-MM-DD date`);
    const id = get("order_id") || `row-${i + 2}`;
    let o = byId.get(id);
    if (o && (o.channel !== channel || o.date !== date)) return void errors.push(`${where}: order ${id} already appeared on ${o.channel} on ${o.date}`);
    if (!o) {
      const zone = (get("zone") || "java") as Zone;
      o = {
        id,
        date,
        channel,
        items: [],
        codes: get("codes").split("|").map((c) => c.trim().toUpperCase()).filter(Boolean),
        tier: get("tier") === "vip" ? "vip" : "regular",
        zone: ["java", "sumatra", "papua"].includes(zone) ? zone : "java",
        rep_pct: Math.max(0, Math.min(100, Number(get("rep_pct")) || 0)),
      };
      byId.set(id, o);
    }
    o.items.push({ sku, qty });
  });
  return { orders: [...byId.values()], errors };
}
