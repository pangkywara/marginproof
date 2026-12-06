// The demo seller's workspace: who they are and what they connected. Rules, prices and results live in lib/engine.
import { catalog, promos } from "../engine/data.ts";

const discounts = (channel: string) => promos.filter((p) => p.channel === channel).length;

export const seller = {
  name: "Kopi Senja",
  initials: "KS",
  kind: "Demo seller",
  products: catalog.length,
};

/** The seller's own cost spreadsheet, as the AI matched it (Setup step 2). */
export const costSheet = {
  file: "harga-modal-desember.xlsx",
  rows: catalog.length,
  columns: [
    { theirs: "nama_produk", sample: "Gayo beans 250g", field: "Product name", confidence: "high" },
    { theirs: "SKU", sample: "BN-250-GAYO", field: "SKU", confidence: "high" },
    { theirs: "Harga Modal", sample: "38.000", field: "Product cost (HPP)", confidence: "high" },
    { theirs: "berat (gr)", sample: "260", field: "Weight (g)", confidence: "high" },
    { theirs: "kategori", sample: "Kopi biji", field: "Category", confidence: "medium" },
    { theirs: "stok", sample: "48", field: "Skip", confidence: "high" },
  ],
  fields: ["Product name", "SKU", "Product cost (HPP)", "Weight (g)", "Category", "List price", "Skip"],
};

/** Where the seller sells (Setup step 1). */
export const salesChannels = [
  { id: "shopify", name: "Shopify", what: "Your own store", imported: `${discounts("own_store")} discounts · ${catalog.length} products`, mark: "S", color: "#5e8e3e", connected: true },
  { id: "shopee", name: "Shopee", what: "Star seller", imported: `${discounts("shopee")} voucher · fee tier`, mark: "S", color: "#ee4d2d", connected: true },
  { id: "tiktok", name: "TikTok Shop", what: "Standard seller", imported: `${discounts("tiktok")} voucher · fee tier`, mark: "T", color: "#14161c", connected: true },
  { id: "tokopedia", name: "Tokopedia", what: "Not connected", imported: "vouchers · fee tier", mark: "T", color: "#03ac0e", connected: false },
];

export const outsidePromoSample =
  "Promo Desember: voucher toko 15% maks Rp30rb min belanja Rp50rb di Shopee. Flash sale FLASH20 diskon 20% semua drip bag 12–14 Des. Gratis ongkir untuk belanja di atas Rp150rb.";
