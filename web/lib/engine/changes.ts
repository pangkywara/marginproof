/**
 * What changed (F5): run the search on the rules before and after a change, and report only the leaks the change creates,
 * plus how each affected product's worst-case margin moves.
 */
import { channelName, type ChannelId, type Model, type Order } from "./data.ts";
import { priceOrder } from "./price.ts";
import { contexts, MAX_UNITS, searchLeaks, type Leak } from "./search.ts";

export type ChangeDef = {
  id: string;
  name: string;
  kind: "Fee update" | "New promo";
  date: string;
  from: string;
  to: string;
  channel: ChannelId;
  before: (m: Model) => Model;
  after: (m: Model) => Model;
};

export const changeDefs: ChangeDef[] = [
  {
    id: "tiktok-logistics",
    name: "TikTok Shop logistics fee cap",
    kind: "Fee update",
    date: "18 May 2026",
    from: "tiktok_logistics@2026-05-01",
    to: "tiktok_logistics@2026-05-18",
    channel: "tiktok",
    before: (m) => ({ ...m, fees: { ...m.fees, tiktok_logistics: "2026-05-01" } }),
    after: (m) => ({ ...m, fees: { ...m.fees, tiktok_logistics: "2026-05-18" } }),
  },
  {
    id: "shopee-gox",
    name: "Shopee free-shipping programme fee",
    kind: "Fee update",
    date: "2 May 2026",
    from: "shopee_gox@2026-01-01",
    to: "shopee_gox@2026-05-02",
    channel: "shopee",
    before: (m) => ({ ...m, fees: { ...m.fees, shopee_gox: "2026-01-01" } }),
    after: (m) => ({ ...m, fees: { ...m.fees, shopee_gox: "2026-05-02" } }),
  },
  {
    id: "flash20-shopee",
    name: "Run FLASH20 on Shopee too",
    kind: "New promo",
    date: "12 Dec 2026",
    from: "promos@current",
    to: "promos@flash20-shopee",
    channel: "shopee",
    before: (m) => m,
    after: (m) => ({
      ...m,
      promos: [...m.promos, { id: "FLASH20-SHP", label: "FLASH20 drip bags", channel: "shopee", kind: "product", pct: 20, appliesTo: ["drip"], trigger: "auto", combines: { product: false, order: true } }],
    }),
  },
];

/** The lowest net margin (%) a product reaches on its own, in any quantity, under every allowed combination. */
export function worstMarginPct(model: Model, sku: string, channel: ChannelId) {
  let worst = Infinity;
  for (const ctx of contexts(model, channel)) {
    for (let q = 1; q <= MAX_UNITS; q++) {
      const order: Order = { channel, items: [{ sku, qty: q }], ...ctx };
      const p = priceOrder(model, order);
      worst = Math.min(worst, (p.net_rp / p.revenue_rp) * 100);
    }
  }
  return worst;
}

export type ChangeResult = {
  def: ChangeDef;
  counts: Partial<Record<ChannelId, number>>;
  newLeaks: Leak[];
  impact: { product: string; before: number; after: number }[];
};

export function runChange(model: Model, def: ChangeDef): ChangeResult {
  const before = def.before(model);
  const after = def.after(model);
  const old = new Set(searchLeaks(before).leaks.map((l) => l.key));
  const now = searchLeaks(after).leaks;
  const newLeaks = now.filter((l) => !old.has(l.key));
  const counts = Object.fromEntries((["own_store", "shopee", "tiktok", "b2b"] as ChannelId[]).map((c) => [c, newLeaks.filter((l) => l.channel === c).length]));
  const impact = model.catalog
    .filter((c) => c.price[def.channel] !== undefined)
    .map((c) => ({ product: c.name, before: worstMarginPct(before, c.sku, def.channel), after: worstMarginPct(after, c.sku, def.channel) }))
    .sort((a, b) => b.before - b.after - (a.before - a.after))
    .slice(0, 4)
    .map((r) => ({ ...r, before: Number(r.before.toFixed(1)), after: Number(r.after.toFixed(1)) }));
  return { def, counts, newLeaks, impact };
}

export const describeChange = (def: ChangeDef) => `${def.name} (${channelName[def.channel]})`;

/**
 * Prototype stand-in for the AI reading an announcement: it finds the platform, the fee, old and new values and the date,
 * each quoting its words; the live app sends the text to the LLM with the same output shape.
 */
export function readAnnouncement(text: string) {
  const t = text.toLowerCase();
  const changeId: string | null = t.includes("tiktok")
    ? "tiktok-logistics"
    : t.includes("flash")
      ? "flash20-shopee"
      : t.includes("shopee") && /gratis ongkir|free.?shipping|gox|xtra/.test(t)
        ? "shopee-gox"
        : null; // a change MarginProof doesn't track: say so instead of guessing
  const spans = [/tiktok shop|shopee|tokopedia/i, /\d{1,2}\s+(mei|may|januari|juni|juli|desember|des)\s+\d{4}/i, /dari\s+rp[\d.]+/i, /menjadi\s+rp[\d.]+/i, /biaya\s+\w+/i]
    .map((re) => re.exec(text))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [m.index, m.index + m[0].length] as [number, number]);
  return { changeId, spans };
}

export const announcementSample =
  "Info Seller TikTok Shop: mulai 18 Mei 2026 batas maksimal biaya logistik naik dari Rp40.000 menjadi Rp650.000 per produk untuk semua kategori.";
