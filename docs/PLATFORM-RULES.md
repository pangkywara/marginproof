# Platform rules library

This library is MarginProof's lasting advantage: each platform's pricing and fee behaviour, encoded once and reused for every seller. It is built for new platforms to plug in. Each platform is one module in `backend/src/marginproof/core/library/`, with versioned fee tables and its own stacking rules.

| Stage | Platforms |
|---|---|
| Hackathon | Shopify (global), Shopee and TikTok Shop (Southeast Asia) |
| Next | Tokopedia, Lazada |
| Then | Amazon, eBay, Mercado Libre (plus multi-currency and tax rules) |

> **Hackathon status: demo values.** The numbers below are simplified from public 2026 reporting. Every screen and report that uses them shows the label "demo values". Check each one against the platform's official seller pages before any real use.

A new or corrected schedule is always added as a new version (see Versioning below).

## Versioning

- Each schedule has an id of the form `<platform>_<fee>@<effective-date>`, e.g. `shopee_gox@2026-05-02`.
- Switching versions is how F5 "what changed" replays a real fee change.
- Each schedule records `source_url`, `last_checked` (date) and `status` (`demo` or `verified`).
- Old versions are never edited. A correction is a new version.

## Registry

| Schedule id | Effective | Status | Source | Last checked |
|---|---|---|---|---|
| `shopee_admin@2026-01-01` | 2026-01-01 | demo | [Katadata](https://katadata.co.id/amp/digital/e-commerce/6937d0df005bd/biaya-admin-seller-shopee-berubah-mulai-januari-2026-ada-tambahan-biaya-baru/), [BigSeller](https://www.bigseller.com/blog/articleDetails/update-biaya-admin-shopee.4230.htm) | not yet |
| `shopee_processing@2026-01-01` | 2026-01-01 | demo | [Katadata](https://katadata.co.id/amp/digital/e-commerce/6937d0df005bd/biaya-admin-seller-shopee-berubah-mulai-januari-2026-ada-tambahan-biaya-baru/) | not yet |
| `shopee_gox@2026-01-01` | 2026-01-01 | demo | [CNN Indonesia](https://www.cnnindonesia.com/ekonomi/20260506182503-92-1355891/tiktok-shop-bebankan-ongkir-ke-penjual-per-1-mei), [Bisnis](https://teknologi.bisnis.com/read/20260521/266/1975364/biaya-wajib-seller-tiktok-shop-vs-shopee-siapa-paling-banyak) | not yet |
| `shopee_gox@2026-05-02` | 2026-05-02 | demo | [CNN Indonesia](https://www.cnnindonesia.com/ekonomi/20260506182503-92-1355891/tiktok-shop-bebankan-ongkir-ke-penjual-per-1-mei), [Bisnis](https://teknologi.bisnis.com/read/20260521/266/1975364/biaya-wajib-seller-tiktok-shop-vs-shopee-siapa-paling-banyak) | not yet |
| `shopee_promo_xtra_plus@2026-01-01` | 2026-01-01 | demo | [Bisnis](https://teknologi.bisnis.com/read/20260521/266/1975364/biaya-wajib-seller-tiktok-shop-vs-shopee-siapa-paling-banyak) | not yet |
| `tiktok_logistics@2026-05-01` | 2026-05-01 | demo | [CNN Indonesia](https://www.cnnindonesia.com/ekonomi/20260506182503-92-1355891/tiktok-shop-bebankan-ongkir-ke-penjual-per-1-mei) | not yet |
| `tiktok_commission@2026-01-01` | 2026-01-01 | demo (rate) | cap Rp40.000 per item: [Koran Manado](https://www.koranmanado.co.id/tiktok-shop-naikkan-batas-maksimum-biaya-komisi-hingga-rp650-ribu) | not yet |
| `tiktok_commission@2026-05-18` | 2026-05-18 | demo (rate) | cap Rp650.000 per item: [Koran Manado](https://www.koranmanado.co.id/tiktok-shop-naikkan-batas-maksimum-biaya-komisi-hingga-rp650-ribu), [Bisnis](https://teknologi.bisnis.com/read/20260516/84/1974124/menteri-umkm-larang-biaya-seller-naik-tiktok-shop-vs-shopee-siapa-paling-sering) | not yet |
| `tiktok_commission@2026-09-16` | 2026-09-16 | demo (rate) | cap Rp60.000 per item: [Bisnis](https://ekonomi.bisnis.com/read/20260917/12/2005089/tiktok-shop-tetapkan-batas-biaya-komisi-dinamis-rp60000-per-item), [Metro TV](https://www.metrotvnews.com/read/k8oCQyP4-komisi-tiktok-shop-dipangkas-maksimal-rp60-ribu-item) | not yet |
| `tiktok_processing@2025-08-11` | 2025-08-11 | sourced | [Bisnis](https://teknologi.bisnis.com/read/20250803/266/1898840/tokopedia-tiktok-shop-tiru-shopee-tarik-biaya-rp1250-per-pesanan-mulai-11-agustus) | not yet |
| `gateway_xendit_card@current` | — | sourced | [Xendit pricing](https://www.xendit.co/en-id/pricing/), [Shopify Payments countries](https://help.shopify.com/en/manual/payments/shopify-payments/supported-countries) (Indonesia not listed) | not yet |
| `tiktok_growth_xtra@2026-01-01` | 2026-01-01 | demo | [Bisnis](https://teknologi.bisnis.com/read/20260521/266/1975364/biaya-wajib-seller-tiktok-shop-vs-shopee-siapa-paling-banyak) | not yet |
| `shopify_stacking@current` | — | demo | [Shopify Help](https://help.shopify.com/manual/discounts/discount-combinations), [Shopify dev forum](https://community.shopify.dev/t/discount-combinations-behavior-in-latest-discount-function-api/26300) | not yet |

"Last checked" is filled in when a teammate checks a schedule against the platform's official seller page; until then its status stays `demo`. Each schedule's data lives in `backend/src/marginproof/core/library/`, and its demo copy in `data/demo_kopi_senja/fees/`.

## Shopify (own-store checkout)

- Product discounts are applied first. Order discounts are then applied to the subtotal ([Shopify Help](https://help.shopify.com/manual/discounts/discount-combinations)).
- There are three discount classes: product, order and shipping. Two discounts combine **only if both** allow combining with the other's class ([Shopify dev forum](https://community.shopify.dev/t/discount-combinations-behavior-in-latest-discount-function-api/26300)).
- At most 5 product or order codes per order, and 1 shipping code ([Shopify Help](https://help.shopify.com/cs/manual/discounts/combining-discounts/discount-combinations)).
- Several product discounts on the same line need Shopify Plus and tags. Otherwise they are not allowed.

## Shopee Indonesia (2026)

- **Admin fee:** varies by category and seller tier (non-Star, Star, Mall). Rates rose from January 2026.
- **Processing fee:** Rp1,250 per completed order, on top of the admin fee.
- **Free-shipping programme (Gratis Ongkir XTRA):**
  - formula: `(original price − seller-paid discounts and vouchers) × category %`;
  - range 1%–9.5%, capped at Rp40,000 or Rp60,000;
  - revised from 2 May 2026.
- **Promo XTRA+:** 6.5%, capped at Rp80,000.
- **Pre-order service fee:** 3% from January 2026.
- **Voucher stacking:** shop voucher + Shopee (platform) voucher + free-shipping voucher. Who pays for each one decides the base for the programme fee.

## TikTok Shop Indonesia (2026)

- **Seller logistics fee:** charged on all new orders from 1 May 2026. The per-gram formula in the prototype is a demo value.
- **Dynamic commission:** a category rate (3%–8%) of each item's price, capped per item. The cap rose from Rp40,000 to Rp650,000 per item on 18 May 2026 ([Koran Manado](https://www.koranmanado.co.id/tiktok-shop-naikkan-batas-maksimum-biaya-komisi-hingga-rp650-ribu)) and was cut to Rp60,000 per item on 16 Sep 2026 ([Bisnis](https://ekonomi.bisnis.com/read/20260917/12/2005089/tiktok-shop-tetapkan-batas-biaya-komisi-dinamis-rp60000-per-item), [Metro TV](https://www.metrotvnews.com/read/k8oCQyP4-komisi-tiktok-shop-dipangkas-maksimal-rp60-ribu-item)). Only expensive items are exposed: at 6%, an item has to cost more than Rp666,667 for the Rp40,000 cap to bite.
- **Processing fee:** Rp1,250 per order from 11 Aug 2025, for TikTok Shop by Tokopedia sellers.

## Own store payments (Indonesia)

- Shopify Payments is not offered in Indonesia, so the own store pays a local gateway. The prototype uses Xendit's card rate: 2.9% + Rp2,000 per payment ([Xendit pricing](https://www.xendit.co/en-id/pricing/)).
- **Growth Xtra:** optional, 2%–4% depending on category.

## Stacking semantics ids

`Channel.stacking_semantics_id` points to one of these:

| Id | Meaning |
|---|---|
| `shopify` | Both sides must allow combining; class order product → order → shipping; 5 + 1 code limit |
| `shopee` | Shop voucher + platform voucher + free-shipping voucher; the payer decides the fee base |
| `tiktok` | Shop voucher + platform voucher; the payer decides the fee base |
| `b2b` | Contract terms stack as written; the rebate accrues on gross |
