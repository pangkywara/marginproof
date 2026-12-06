# Demo dataset: "Kopi Senja"

Kopi Senja is a made-up coffee seller on realistic Indonesian channels. It has five planted leaks: four under today's fees, and one that only existed between two real fee changes. **Every planted leak needs three or more rules to interact.** That is why random testing and a single AI prompt struggle to find them, and it is what makes the scoreboard meaningful.

The full dataset below is the backend's (`data/demo_kopi_senja/`). The web prototype runs a smaller version of it, described first.

## In the web prototype

The prototype's dataset is [`web/lib/engine/data.ts`](../web/lib/engine/data.ts): 13 SKUs in 9 classes (the espresso machine is sold on TikTok Shop only), 7 promos, the B2B contract, and versioned Shopee and TikTok Shop fees. The search covers every cart up to 4 units on the shops and marketplaces (1–40 units for B2B), every code combination, both customer tiers and all three shipping zones: 52,292 carts, of which 4,966 break a rule under today's fees. Every number below comes from the engine and is replayed on the sandbox checkout.

| # | Leak | Channel | Smallest cart | Costliest order | Carts |
|---|---|---|---|---|---|
| 1 | V15 on small Shopee carts | Shopee | Drip bag 5-pack + sachet 10-pack with V15: net Rp3.219 (7.1%) | 4 × sachet 10-pack with V15: net Rp1.688 (2.8%) | 13 |
| 2 | SENJA20 stacked with the store-wide 10% and VIP | Own store | Cold brew 250ml, STORE10 + SENJA20, VIP: net Rp1.284 (9.4%) | the same order | 3 |
| 3 | Free shipping to Papua | Own store | Cold brew 1L + V60 dripper to Papua: net −Rp16.872 (−10.0%) | Drip bag 10-pack + 3 × cold brew 1L, STORE10 + SENJA20, VIP, to Papua: net −Rp126.397 (−82.0%) | 4,890 |
| 4 | Rep discount on top of the quarterly rebate | B2B | 29 × house blend 1kg, rep 1%: net Rp253.750 (5.4%, rule 6%) | 40 × house blend 1kg, rep 5%: net Rp70.000 (1.1%) | 60 |
| 5 | TT10 on the espresso machine (18 May – 15 Sep only) | TikTok Shop | Espresso machine with TT10: net Rp778.750 (9.8%) | the same order | 20 |

Leak 5 exists only under `tiktok_commission@2026-05-18`, when the dynamic commission cap was Rp650.000 per item. Fee changes shows it as the one new leak of that change, and the 16 Sep cut to Rp60.000 (`tiktok_commission@2026-09-16`, today's fees) closes it. The Shopee programme fee change (`shopee_gox@2026-05-02`) creates none.

The recommended fixes, each the smallest of its kind that closes its leak:

1. Raise the free-shipping threshold for Papua to Rp900.000.
2. Stop SENJA20 combining with order discounts (store-wide 10%, VIP 5%).
3. Leave sachets out of V15.
4. No rep discount once the quarterly rebate applies.

Together they close all 4 leaks under today's fees and keep all 3 golden carts (G1 a VIP buying 2 bags of Gayo beans with SENJA20; G2 a Rp245.000 order shipped to Java; G3 a Rp101.000 order on Shopee with V15). Raising the V15 minimum spend also closes leak 1, but it breaks G3, so the Fix studio flags it.

## The seller

| Item | Detail |
|---|---|
| Channels | Own Shopify-style store, Shopee (Star seller), TikTok Shop, and one B2B café reseller contract |
| Products | 60 SKUs in 8 classes: beans 250g, beans 1kg, drip bags, sachets, cold brew, grinders, brewing gear, merchandise. Each has HPP, weight and a price per channel |
| Promos (12) | Store-wide 10%; VIP tier 5%; bundle "buy 2 bags get 15%"; influencer code SENJA20; shop voucher V15 (15%, cap Rp30k, min Rp50k); free shipping over Rp150k; flash sale FLASH20; loyalty points; Shopee shop voucher; TikTok shop voucher (and the platform vouchers modelled as platform-paid) |
| B2B contract (text) | 6% quarterly rebate when gross > Rp5,000,000; sales rep may give up to 5% extra; free shipping to Java zones |
| Fee tables | Simplified Shopee and TikTok Shop schedules, labelled as demo values, with before and after versions ([PLATFORM-RULES.md](PLATFORM-RULES.md)) |
| Margin rules | Net margin ≥ 10% on every order; B2B ≥ 6% |

## The five planted leaks

The margins below are the design targets. The answer key (below) holds the real numbers.

| # | Name | Channel | Rules that interact | Target margin | Found by |
|---|---|---|---|---|---|
| 1 | Shopee cheap-item trap | Shopee | V15 + a 1 drip pack + 1 sachet cart (just reaching min spend) + GOX fee + Rp1,250 processing fee | ≈ −8% | Verify |
| 2 | Shopify double stacking | Own store | SENJA20 (product) and store-wide 10% (order) both set to combine by mistake, plus the VIP tier, on low-margin cold brew (37% effective discount) | ≈ −12% | Verify |
| 3 | Free-shipping add-on | Own store | A grinder accessory pushes the cart just over Rp150k, which unlocks free shipping to a far zone (Papua weight band), plus the bundle discount | ≈ −5% | Verify |
| 4 | B2B stacking | B2B | Quarterly rebate trigger + 5% rep discount + free shipping, on a heavy 1kg-bean order just over Rp5M | ≈ 2% (rule ≥ 6%) | Verify |
| 5 | TikTok Shop cap change | TikTok Shop | Dynamic commission cap rise (`tiktok_commission@2026-05-18`) + TikTok shop voucher, on the espresso machine. **This leak does not exist under the versions before or after** | just under 10% | What changed only |

## Golden carts (Fix studio)

| Id | Cart | Must keep |
|---|---|---|
| G1 | A VIP buying 2 bags of beans with SENJA20 | 20% off the product |
| G2 | An order over Rp150k shipped to a Java zone | Free shipping |
| G3 | A Rp100k beans order on Shopee with V15 | The V15 discount applies |

## Answer key

The answer key is the truth that MarginProof and every baseline are scored against. It must come from the **oracle**, never from the solver.

1. Enumerate every cart up to a small bound (each class qty ≤ Qmax, every valid code set, every tier and zone), separately for each channel and fee version.
2. Price each cart with the oracle.
3. For each planted leak, record:
   - the true worst-case loss per order;
   - the minimal losing cart (fewest items, then fewest codes);
   - whether it exists under the old fee version, and under the new one.
4. Store the result as `data/demo_kopi_senja/answer_key.json`, with the oracle version and the enumeration bounds.

Re-generate the key whenever the data, the oracle or a fee version changes.
