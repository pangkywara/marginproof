import { test } from "node:test";
import assert from "node:assert/strict";
import { promoToText, understandPromo } from "./promo.ts";

const v15 = "Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee";

test("understands a promo written the way sellers write it", () => {
  const { promo, understood } = understandPromo(v15);
  assert.deepEqual(promo, { channel: "shopee", pct: 15, cap_rp: 30_000, minSpend_rp: 50_000, exclude: [], quota: null });
  for (const u of understood) assert.ok(v15.slice(...u.span).length > 0, u.label);
  assert.equal(understandPromo("Diskon 10% max 20k minimum 100.000 di TikTok").promo.minSpend_rp, 100_000);
});

test("a fixed promo can be written back and read again", () => {
  const fixed = { channel: "shopee" as const, pct: 15, cap_rp: 30_000, minSpend_rp: 125_000, exclude: [], quota: null };
  const text = promoToText(fixed);
  assert.equal(text, "Voucher toko 15% maks Rp30rb min belanja Rp125rb di Shopee");
  assert.deepEqual(understandPromo(text).promo, fixed);
});

test("excluded classes are written in Indonesian", () => {
  assert.equal(promoToText({ channel: "shopee", pct: 15, cap_rp: null, minSpend_rp: 0, exclude: ["sachet"] }), "Voucher toko 15% di Shopee, kecuali sachet");
});

test("reads a quota and writes it back", () => {
  const { promo, understood } = understandPromo("Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee, kuota 2.000");
  assert.equal(promo.quota, 2_000);
  assert.ok(understood.some((u) => u.label === "Quota"));
  assert.equal(understandPromo(promoToText(promo)).promo.quota, 2_000);
  assert.equal(understandPromo("Diskon 10% di TikTok untuk 500 pembeli").promo.quota, 500);
});
