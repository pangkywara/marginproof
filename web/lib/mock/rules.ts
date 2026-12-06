import type { Rule } from "../types";

// Source files, quoted exactly. Spans are computed from the quote so the text stays easy to edit.
const brief = `Promo Desember Kopi Senja

1. Voucher toko V15 di Shopee: 15% maks Rp30rb, min belanja Rp50rb. Kuota 2.000, 1x per pembeli.
2. Flash sale FLASH20 di toko sendiri: diskon 20% untuk semua drip bag, 12–14 Desember.
3. Gratis ongkir di toko sendiri untuk belanja di atas Rp150rb, ongkir kami tanggung.
4. Poin loyalitas: 1 poin per Rp1.000, bisa dipakai sampai 20% dari total belanja.
5. Hadiah tumbler untuk 100 pembeli pertama.
6. Voucher toko TikTok TT10: 10% maks Rp50rb, tanpa minimum belanja.`;

const promos = `{
  "discounts": [
    { "code": "STORE10", "class": "order", "value": "10%", "combinesWith": { "productDiscounts": true, "orderDiscounts": true } },
    { "title": "VIP 5%", "class": "order", "customerSegment": "VIP", "value": "5%", "combinesWith": { "productDiscounts": true, "orderDiscounts": true } },
    { "title": "Bundle 2 bags 15%", "class": "product", "minQuantity": 2, "appliesTo": "beans 250g", "value": "15%", "combinesWith": { "orderDiscounts": true } },
    { "code": "SENJA20", "class": "product", "appliesTo": ["beans 250g", "cold brew"], "value": "20%", "combinesWith": { "orderDiscounts": true } }
  ]
}`;

const contract = `Kontrak Reseller — Kopi Senja × Kafe Teduh

Pasal 3. Rabat kuartalan 6% dari nilai bruto apabila total pembelian dalam satu kuartal melebihi Rp5.000.000.
Pasal 4. Tenaga penjual dapat memberikan diskon tambahan hingga 5% per pesanan.
Pasal 5. Pengiriman gratis untuk seluruh zona Jawa, ongkir Rp4.000 per kg ditanggung penjual.`;

const library = `shopee_admin@2026-01-01 — Star seller, Food & Beverage: 8% of the price after seller-paid vouchers.
shopee_processing@2026-01-01 — Rp1.250 per completed order.
shopee_gox@2026-05-02 — 5.5% of (price − seller-paid vouchers), capped at Rp40.000 (was 4.5%, capped at Rp10.000).
tiktok_commission@2026-09-16 — dynamic commission: 6% of each item's price, capped at Rp60.000 per item (Rp650.000 from 18 May, Rp40.000 before).
tiktok_processing@2025-08-11 — Rp1.250 per order.
tiktok_logistics@2026-05-01 — Rp20 per volumetric gram above 1 kg, capped at Rp40.000 per item.
gateway_xendit_card@current — 2.9% of the order total + Rp2.000 per payment (Shopify Payments is not offered in Indonesia).
shopify_stacking@current — two discounts combine only if each allows the other; otherwise the customer gets the larger one.
shopee_stacking@current — shop voucher + Shopee voucher + free-shipping voucher; whoever pays sets the fee base.`;

/** Who turned each source into rules: the AI (human language), code (structured files) or the platform library. */
export type SourceKind = "ai" | "code" | "library";

export const sourceFiles = {
  brief: { file: "promo_brief_desember.txt", label: "Your promo brief", kind: "ai" as SourceKind, text: brief },
  contract: { file: "contract_b2b.txt", label: "Café contract", kind: "ai" as SourceKind, text: contract },
  promos: { file: "Shopify discounts (imported)", label: "From Shopify", kind: "code" as SourceKind, text: promos },
  library: { file: "Marketplace fees (kept up to date by MarginProof)", label: "Marketplace fees", kind: "library" as SourceKind, text: library },
};
export type SourceKey = keyof typeof sourceFiles;
const files = sourceFiles;

/** What the AI proposes for a rule it could not pin down (shown on the Translate screen). */
export const aiSuggestions: Record<string, { sentence: string; from: string; to: string }> = {
  POINTS: {
    sentence: "Apply the 20% limit after vouchers, the way Shopify computes points redemptions.",
    from: "points_rp ≤ ⌊20%·total⌋ (base unclear)",
    to: "points_rp ≤ ⌊20%·(total − vouchers)⌋",
  },
};

function src(key: keyof typeof files, quote: string): Rule["source"] {
  const { file, text } = files[key];
  const start = text.indexOf(quote);
  if (start < 0) throw new Error(`Quote not found in ${file}: ${quote}`);
  return { file, text, span: [start, start + quote.length] };
}

export const rules: Rule[] = [
  { id: "V15", name: "Shopee shop voucher 15%", channel: "shopee", status: "modelled", formal: "use ⇒ subtotal ≥ 50.000; disc = min(⌊15%·subtotal⌋, 30.000); seller-paid; 1 shop voucher per order", source: src("brief", "15% maks Rp30rb, min belanja Rp50rb") },
  { id: "FLASH20", name: "Flash sale drip bags", channel: "own_store", status: "modelled", formal: "class = drip ⇒ disc = ⌊20%·line⌋; combines: none", source: src("brief", "diskon 20% untuk semua drip bag, 12–14 Desember") },
  { id: "FREESHIP150", name: "Free shipping over Rp150k", channel: "own_store", status: "modelled", formal: "paid ≥ 150.000 ⇒ seller pays ⌈kg⌉ × zone rate (Java 7.000, Sumatra 9.000, Papua 45.000)", source: src("brief", "Gratis ongkir di toko sendiri untuk belanja di atas Rp150rb, ongkir kami tanggung") },
  { id: "POINTS", name: "Loyalty points", channel: "own_store", status: "needs_review", reason: "Unclear whether the 20% limit applies before or after vouchers.", formal: "points_rp ≤ ⌊20%·total⌋ (base unclear)", source: src("brief", "1 poin per Rp1.000, bisa dipakai sampai 20% dari total belanja") },
  { id: "GIFT100", name: "Tumbler for first 100 buyers", channel: "all", status: "not_modelled", reason: "Depends on order history, and the tumbler's cost is not in the catalogue.", formal: "—", source: src("brief", "Hadiah tumbler untuk 100 pembeli pertama") },
  { id: "TT10", name: "TikTok shop voucher 10%", channel: "tiktok", status: "modelled", formal: "disc = min(⌊10%·subtotal⌋, 50.000); seller-paid", source: src("brief", "10% maks Rp50rb, tanpa minimum belanja") },
  { id: "STORE10", name: "Store-wide 10%", channel: "own_store", status: "modelled", formal: "order disc = ⌊10%·after_product⌋; combines: product, order", source: src("promos", `{ "code": "STORE10", "class": "order", "value": "10%", "combinesWith": { "productDiscounts": true, "orderDiscounts": true } }`) },
  { id: "VIP5", name: "VIP tier 5%", channel: "own_store", status: "modelled", formal: "tier = VIP ⇒ order disc = ⌊5%·after_order⌋; combines: product, order", source: src("promos", `{ "title": "VIP 5%", "class": "order", "customerSegment": "VIP", "value": "5%", "combinesWith": { "productDiscounts": true, "orderDiscounts": true } }`) },
  { id: "BUNDLE2", name: "Buy 2 bags, get 15%", channel: "own_store", status: "modelled", formal: "q[beans 250g] ≥ 2 ⇒ disc = ⌊15%·beans_lines⌋; combines: order", source: src("promos", `{ "title": "Bundle 2 bags 15%", "class": "product", "minQuantity": 2, "appliesTo": "beans 250g", "value": "15%", "combinesWith": { "orderDiscounts": true } }`) },
  { id: "SENJA20", name: "Influencer code SENJA20", channel: "own_store", status: "modelled", formal: "class ∈ {beans 250g, cold brew} ⇒ disc = ⌊20%·line⌋; combines: order", source: src("promos", `{ "code": "SENJA20", "class": "product", "appliesTo": ["beans 250g", "cold brew"], "value": "20%", "combinesWith": { "orderDiscounts": true } }`) },
  { id: "REBATE6", name: "Quarterly rebate 6%", channel: "b2b", status: "modelled", formal: "gross > 5.000.000 ⇒ rebate = ⌊6%·gross⌋", source: src("contract", "Rabat kuartalan 6% dari nilai bruto apabila total pembelian dalam satu kuartal melebihi Rp5.000.000") },
  { id: "REP5", name: "Sales rep discount", channel: "b2b", status: "modelled", formal: "rep_disc = ⌊r%·gross⌋, r ∈ 0..5", source: src("contract", "diskon tambahan hingga 5% per pesanan") },
  { id: "B2BSHIP", name: "Free shipping, Java zones", channel: "b2b", status: "modelled", formal: "zone ∈ Java ⇒ seller pays ⌈kg⌉ × 4.000", source: src("contract", "Pengiriman gratis untuk seluruh zona Jawa, ongkir Rp4.000 per kg ditanggung penjual") },
  { id: "SHP-ADMIN", name: "Shopee admin fee", channel: "shopee", status: "modelled", formal: "fee = ⌊8%·(price − seller vouchers)⌋", source: src("library", "Star seller, Food & Beverage: 8% of the price after seller-paid vouchers") },
  { id: "SHP-PROC", name: "Shopee processing fee", channel: "shopee", status: "modelled", formal: "fee = 1.250 per order", source: src("library", "Rp1.250 per completed order") },
  { id: "SHP-GOX", name: "Free-shipping programme fee", channel: "shopee", status: "modelled", formal: "fee = min(⌊5.5%·(price − seller vouchers)⌋, 40.000)", source: src("library", "5.5% of (price − seller-paid vouchers), capped at Rp40.000") },
  { id: "TT-COMM", name: "TikTok dynamic commission", channel: "tiktok", status: "modelled", formal: "fee = Σ qty · min(⌊6%·item_price⌋, 60.000)", source: src("library", "6% of each item's price, capped at Rp60.000 per item") },
  { id: "TT-PROC", name: "TikTok processing fee", channel: "tiktok", status: "modelled", formal: "fee = 1.250 per order", source: src("library", "Rp1.250 per order") },
  { id: "TT-LOGI", name: "TikTok logistics fee", channel: "tiktok", status: "modelled", formal: "fee = Σ qty · min(20·max(0, vol_g − 1.000), 40.000)", source: src("library", "Rp20 per volumetric gram above 1 kg, capped at Rp40.000 per item") },
  { id: "SPY-PAY", name: "Payment gateway (Xendit, card)", channel: "own_store", status: "modelled", formal: "fee = ⌊2.9%·order_total⌋ + 2.000", source: src("library", "2.9% of the order total + Rp2.000 per payment") },
  { id: "SPY-STACK", name: "Discount combinations", channel: "own_store", status: "modelled", formal: "combine(a, b) ⇔ a.allows(b.kind) ∧ b.allows(a.kind); else the larger discount", source: src("library", "two discounts combine only if each allows the other; otherwise the customer gets the larger one") },
  { id: "SHP-STACK", name: "Shopee voucher stacking", channel: "shopee", status: "modelled", formal: "1 shop voucher per order; seller-paid vouchers lower the fee base", source: src("library", "shop voucher + Shopee voucher + free-shipping voucher; whoever pays sets the fee base") },
];
