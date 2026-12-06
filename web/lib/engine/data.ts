/**
 * Kopi Senja, the demo seller: catalogue, promos, fee schedules and contract terms as one typed model.
 * Every number is integer rupiah (or whole grams). Fee values are demo values (docs/PLATFORM-RULES.md).
 * Both the engine (lib/engine) and the sandbox checkout (lib/oracle) read this data; they share no code.
 */

export type ChannelId = "own_store" | "shopee" | "tiktok" | "b2b";
export type Zone = "java" | "sumatra" | "papua";
export type Tier = "regular" | "vip";
export const channelName: Record<ChannelId, string> = { own_store: "Own store", shopee: "Shopee", tiktok: "TikTok Shop", b2b: "B2B" };

export type Cls = "beans" | "beans_1kg" | "drip" | "sachet" | "coldbrew" | "grinder" | "accessory" | "gear" | "merch";

export type Sku = {
  sku: string;
  name: string;
  cls: Cls;
  hpp_rp: number;
  weight_g: number; // actual weight, for courier rates
  vol_g: number; // volumetric weight, for TikTok Shop's logistics fee
  price: Partial<Record<ChannelId, number>>;
};

export const catalog: Sku[] = [
  { sku: "BN-250-GAYO", name: "Gayo beans 250g", cls: "beans", hpp_rp: 38_000, weight_g: 260, vol_g: 400, price: { own_store: 78_000, shopee: 82_000, tiktok: 82_000 } },
  { sku: "BN-250-TORAJA", name: "Toraja beans 250g", cls: "beans", hpp_rp: 41_000, weight_g: 260, vol_g: 400, price: { own_store: 85_000, shopee: 89_000, tiktok: 89_000 } },
  { sku: "BN-1KG-HOUSE", name: "House blend 1kg", cls: "beans_1kg", hpp_rp: 150_000, weight_g: 1_000, vol_g: 1_500, price: { own_store: 245_000, shopee: 255_000, tiktok: 255_000, b2b: 175_000 } },
  { sku: "DRP-05", name: "Drip bag 5-pack", cls: "drip", hpp_rp: 22_000, weight_g: 70, vol_g: 150, price: { own_store: 35_000, shopee: 35_000, tiktok: 36_000 } },
  { sku: "DRP-10", name: "Drip bag 10-pack", cls: "drip", hpp_rp: 40_000, weight_g: 140, vol_g: 300, price: { own_store: 65_000, shopee: 66_000, tiktok: 66_000 } },
  { sku: "SCH-10", name: "Sachet 10-pack", cls: "sachet", hpp_rp: 12_500, weight_g: 100, vol_g: 120, price: { own_store: 20_000, shopee: 18_000, tiktok: 19_000 } },
  { sku: "CB-1L", name: "Cold brew 1L", cls: "coldbrew", hpp_rp: 18_000, weight_g: 1_000, vol_g: 1_200, price: { own_store: 48_000, shopee: 52_000, tiktok: 52_000 } },
  { sku: "CB-250", name: "Cold brew 250ml", cls: "coldbrew", hpp_rp: 10_000, weight_g: 300, vol_g: 350, price: { own_store: 20_000, shopee: 17_000, tiktok: 17_000 } },
  { sku: "GR-HAND", name: "Hand grinder", cls: "grinder", hpp_rp: 180_000, weight_g: 900, vol_g: 7_000, price: { own_store: 385_000, shopee: 395_000, tiktok: 385_000 } },
  { sku: "GR-BRUSH", name: "Grinder brush", cls: "accessory", hpp_rp: 7_000, weight_g: 40, vol_g: 100, price: { own_store: 18_000, shopee: 19_000, tiktok: 19_000 } },
  { sku: "BG-V60", name: "V60 dripper", cls: "gear", hpp_rp: 70_000, weight_g: 350, vol_g: 900, price: { own_store: 120_000, shopee: 125_000, tiktok: 125_000 } },
  // Sold on TikTok Shop only: the one item expensive enough for the per-item commission cap to matter.
  { sku: "ES-MACHINE", name: "Espresso machine", cls: "gear", hpp_rp: 6_650_000, weight_g: 12_000, vol_g: 30_000, price: { tiktok: 8_000_000 } },
  { sku: "MR-TOTE", name: "Kopi Senja tote", cls: "merch", hpp_rp: 35_000, weight_g: 200, vol_g: 400, price: { own_store: 89_000, shopee: 92_000, tiktok: 92_000 } },
];

export const clsLabel: Record<Cls, string> = {
  beans: "beans 250g",
  beans_1kg: "beans 1kg",
  drip: "drip bags",
  sachet: "sachets",
  coldbrew: "cold brew",
  grinder: "grinders",
  accessory: "accessories",
  gear: "brewing gear",
  merch: "merchandise",
};

/**
 * A price reduction the seller pays for. `kind` follows Shopify: product discounts apply per line, order discounts to the
 * subtotal after product discounts. Two discounts combine only if both allow the other's kind.
 */
export type Promo = {
  id: string;
  label: string; // the waterfall step label
  channel: ChannelId;
  kind: "product" | "order";
  pct: number;
  cap_rp?: number;
  minSpend_rp?: number;
  minQty?: number; // product discounts: per eligible class, across lines
  appliesTo?: Cls[]; // product discounts only apply to these classes (all if absent)
  exclude?: Cls[]; // order discounts: these classes neither count toward the subtotal nor get the discount
  trigger: "code" | "auto" | "vip"; // entered by the customer, applied automatically, or by customer tier
  combines: { product: boolean; order: boolean };
};

export const promos: Promo[] = [
  // Own store (Shopify semantics)
  { id: "STORE10", label: "Store-wide 10%", channel: "own_store", kind: "order", pct: 10, trigger: "code", combines: { product: true, order: true } },
  { id: "VIP5", label: "VIP 5%", channel: "own_store", kind: "order", pct: 5, trigger: "vip", combines: { product: true, order: true } },
  { id: "BUNDLE2", label: "Bundle 2 bags 15%", channel: "own_store", kind: "product", pct: 15, minQty: 2, appliesTo: ["beans"], trigger: "auto", combines: { product: false, order: true } },
  { id: "SENJA20", label: "SENJA20 (product)", channel: "own_store", kind: "product", pct: 20, appliesTo: ["beans", "coldbrew"], trigger: "code", combines: { product: false, order: true } },
  { id: "FLASH20", label: "FLASH20 drip bags", channel: "own_store", kind: "product", pct: 20, appliesTo: ["drip"], trigger: "auto", combines: { product: false, order: false } },
  // Shopee: one shop voucher per order, paid by the seller
  { id: "V15", label: "V15 voucher (seller)", channel: "shopee", kind: "order", pct: 15, cap_rp: 30_000, minSpend_rp: 50_000, trigger: "code", combines: { product: true, order: false } },
  // TikTok Shop
  { id: "TT10", label: "TT10 voucher (seller)", channel: "tiktok", kind: "order", pct: 10, cap_rp: 50_000, trigger: "code", combines: { product: true, order: false } },
];

/** Free shipping on the own store: the seller pays the courier when the order clears the threshold. */
export type FreeShipping = { id: "FREESHIP150"; threshold_rp: number; zoneThreshold: Partial<Record<Zone, number | null>> };
export const freeShipping: FreeShipping = { id: "FREESHIP150", threshold_rp: 150_000, zoneThreshold: {} };

/** Courier rate per started kilogram, by zone (demo values). */
export const courierPerKg: Record<Zone, number> = { java: 7_000, sumatra: 9_000, papua: 45_000 };
export const zoneLabel: Record<Zone, string> = { java: "Java", sumatra: "Sumatra", papua: "Papua" };

/** Fee schedules, versioned. The current workspace uses the latest version of each (sources: docs/PLATFORM-RULES.md). */
export const feeVersions = {
  shopee_gox: {
    "2026-01-01": { pct10: 45, cap_rp: 10_000 }, // per-mille ×10: 4.5%
    "2026-05-02": { pct10: 55, cap_rp: 40_000 }, // 5.5%
  },
  // Seller-paid logistics fee from 1 May 2026; the per-gram formula is a demo value.
  tiktok_logistics: {
    "2026-01-01": null, // no logistics fee yet
    "2026-05-01": { freeGrams: 1_000, perGram: 20, capPerItem_rp: 40_000 },
  },
  // Dynamic commission: a category rate (3–8%) of each item's price, capped per item. The 6% rate is a demo value.
  tiktok_commission: {
    "2026-01-01": { pct: 6, capPerItem_rp: 40_000 },
    "2026-05-18": { pct: 6, capPerItem_rp: 650_000 },
    "2026-09-16": { pct: 6, capPerItem_rp: 60_000 },
  },
} as const;

export type FeeSelection = {
  shopee_gox: keyof typeof feeVersions.shopee_gox;
  tiktok_logistics: keyof typeof feeVersions.tiktok_logistics;
  tiktok_commission: keyof typeof feeVersions.tiktok_commission;
};
export const currentFees: FeeSelection = { shopee_gox: "2026-05-02", tiktok_logistics: "2026-05-01", tiktok_commission: "2026-09-16" };

export const fixedFees = {
  shopee_admin_pct: 8,
  shopee_processing_rp: 1_250,
  tiktok_processing_rp: 1_250, // per order since 11 Aug 2025
  // Own store: Shopify Payments is not offered in Indonesia, so a local gateway (Xendit, card) takes 2.9% + Rp2.000.
  gateway_permille: 29,
  gateway_fixed_rp: 2_000,
};

/** Café contract (Kopi Senja × Kafe Teduh). */
export type B2bTerms = {
  rebate_pct: number;
  rebate_threshold_rp: number; // the order (and so the quarter) is over this
  rep_max_pct: number;
  rep_max_with_rebate_pct: number | null; // a cap that applies once the rebate is triggered (a fix can set it)
  ship_per_kg_rp: number; // Java zones, paid by the seller
};
export const b2bTerms: B2bTerms = { rebate_pct: 6, rebate_threshold_rp: 5_000_000, rep_max_pct: 5, rep_max_with_rebate_pct: null, ship_per_kg_rp: 4_000 };

/** Margin rules the seller wants to hold. */
export const targetPct: Record<ChannelId, number> = { own_store: 10, shopee: 10, tiktok: 10, b2b: 6 };

/** The whole model the engine checks: data plus any fix applied on top. */
export type Model = {
  catalog: Sku[];
  promos: Promo[];
  freeShipping: FreeShipping;
  fees: FeeSelection;
  b2b: B2bTerms;
};

export const baseModel: Model = { catalog, promos, freeShipping, fees: currentFees, b2b: b2bTerms };

/** One order to price: what the customer buys and how. */
export type Order = {
  channel: ChannelId;
  items: { sku: string; qty: number }[];
  codes: string[];
  tier: Tier;
  zone: Zone;
  rep_pct: number; // B2B only: the extra discount the sales rep gives
};
