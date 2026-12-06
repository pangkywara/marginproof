/**
 * Regression guards for the review of PR #30: the claims judges check (rules 4 and 5 in AGENTS.md),
 * the promo verdict, safe prices, announcement matching and numbers inside explanations.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseModel, type Model } from "./data.ts";
import { searchLeaks } from "./search.ts";
import { claimOf, confirmLeaks, type Replay } from "./verify.ts";
import { checkUserPromo } from "./promo-check.ts";
import { safePrice } from "./prices.ts";
import { candidatesFor } from "./fixes.ts";
import { announcementSample, readAnnouncement } from "./changes.ts";
import { leakCopy } from "./explain-leak.ts";
import { formatRp } from "../format.ts";

const base = searchLeaks(baseModel);
const confirmed = confirmLeaks(baseModel, base.leaks);
const off = (r: Replay): Replay => ({ ...r, checkout_rp: r.model_rp + 5, agree: false });

test("claim: every leak reproduced → leaks remain, all counted as reproduced", () => {
  const c = claimOf({ leaks: base.leaks, confirmed, agreement: { total: 10, agree: 10 } });
  assert.deepEqual(c, { kind: "leaks", reproduced: 4, disputed: 0 });
});

test("claim: a leak whose smallest cart replays Rp5 apart is disputed, not reproduced", () => {
  const key = base.leaks[0].key;
  const c0 = confirmed.get(key)!;
  const bent = new Map(confirmed).set(key, { ...c0, minimal: off(c0.minimal) });
  const c = claimOf({ leaks: base.leaks, confirmed: bent, agreement: { total: 10, agree: 10 } });
  assert.deepEqual(c, { kind: "leaks", reproduced: 3, disputed: 1 });
});

test("claim: no leaks but one edge-case cart disagrees → discrepancy, never 'no leak'", () => {
  assert.equal(claimOf({ leaks: [], confirmed: new Map(), agreement: { total: 10, agree: 9 } }).kind, "discrepancy");
  assert.equal(claimOf({ leaks: [], confirmed: new Map(), agreement: { total: 0, agree: 0 } }).kind, "discrepancy");
  assert.equal(claimOf({ leaks: [], confirmed: new Map(), agreement: { total: 10, agree: 10 } }).kind, "clean");
});

test("promo check: an order pushed under the rule only together with the new voucher counts against the voucher", () => {
  // Own store, 15%, min Rp150.000: Papua orders whose smallest cause is FREESHIP150 + the voucher pass without the voucher.
  const r = checkUserPromo(baseModel, { channel: "own_store", pct: 15, cap_rp: null, minSpend_rp: 150_000, exclude: [] });
  assert.ok(r.failing > 0, `failing=${r.failing}, alreadyUnder=${r.alreadyUnder}`);
  assert.ok(r.minimal && r.minimal.cause.includes("NEW"));
});

test("promo check: a 0% voucher reaches no order, so there is nothing to pass", () => {
  const r = checkUserPromo(baseModel, { channel: "shopee", pct: 0, cap_rp: null, minSpend_rp: 0, exclude: [] });
  assert.equal(r.ordersWithVoucher, 0);
});

test("safe price: when no price up to 3× passes, it is reported as not found and no price fix is offered", () => {
  const m: Model = { ...baseModel, catalog: baseModel.catalog.map((c) => (c.sku === "SCH-10" ? { ...c, hpp_rp: 100_000 } : c)) };
  assert.equal(safePrice(m, "SCH-10", "shopee"), null);
  const leak = searchLeaks(m, { channels: ["shopee"] }).leaks.find((l) => l.minimal.order.items.length === 1 && l.minimal.order.items[0].sku === "SCH-10");
  if (leak) assert.ok(!candidatesFor(m, leak).some((f) => f.id === "SCH-10-price"));
});

test("announcements: only a known fee change is matched; anything else is not tracked", () => {
  assert.equal(readAnnouncement(announcementSample).changeId, "tiktok-commission-may");
  assert.equal(readAnnouncement("Info Seller TikTok Shop: mulai 16 September 2026 batas maksimal biaya komisi dinamis turun dari Rp650.000 menjadi Rp60.000 per produk.").changeId, "tiktok-commission-sep");
  assert.equal(readAnnouncement("TikTok Shop: komisi naik menjadi 8% mulai 1 Juni 2026").changeId, null);
  assert.equal(readAnnouncement("TikTok Shop luncurkan fitur live baru").changeId, null);
  assert.equal(readAnnouncement("Flash sale 12.12 di semua toko").changeId, null);
  assert.equal(readAnnouncement("Shopee: biaya program Gratis Ongkir XTRA naik menjadi 5,5% mulai 2 Mei 2026").changeId, "shopee-gox");
});

test("explanations take their numbers from the model, so a fix that moves a threshold moves the words", () => {
  const v15 = base.leaks.find((l) => l.key === "shopee:V15")!;
  assert.ok(leakCopy(v15, baseModel).why.en.includes(formatRp(50_000)));
  const raised: Model = { ...baseModel, promos: baseModel.promos.map((p) => (p.id === "V15" ? { ...p, minSpend_rp: 60_000 } : p)) };
  assert.ok(leakCopy(v15, raised).why.en.includes(formatRp(60_000)));
  assert.ok(leakCopy(v15, raised).why.id.includes(formatRp(60_000)));
  const b2b = base.leaks.find((l) => l.key === "b2b:REBATE6+REP5")!;
  const higher: Model = { ...baseModel, b2b: { ...baseModel.b2b, rebate_threshold_rp: 7_000_000 } };
  assert.ok(leakCopy(b2b, higher).why.en.includes(formatRp(7_000_000)));
  const ship = base.leaks.find((l) => l.key === "own_store:FREESHIP150")!;
  assert.ok(leakCopy(ship, { ...baseModel, freeShipping: { ...baseModel.freeShipping, threshold_rp: 175_000 } }).why.id.includes(formatRp(175_000)));
});
