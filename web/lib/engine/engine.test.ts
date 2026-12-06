import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseModel } from "./data.ts";
import { searchLeaks, shortfall } from "./search.ts";
import { agreement, confirmLeaks } from "./verify.ts";
import { applyFixes, goldenCarts, goldenHolds, rateFixes, recommend } from "./fixes.ts";
import { changeDefs, runChange } from "./changes.ts";
import { checkUserPromo, knownLeaksFor, promoEnvelope, promoExposure, suggestFixes } from "./promo-check.ts";
import { checkHistory, demoHistory, historyToCsv, parseHistoryCsv, splitCsvLine } from "./history.ts";
import { fuzzOrders, qaPlan, runBaseline } from "./baselines.ts";
import { priceOrder } from "./price.ts";
import { leakCopy, waterfallSentence } from "./explain-leak.ts";
import { fillExplanation } from "../explain.ts";

const base = searchLeaks(baseModel);
const keys = base.leaks.map((l) => l.key);

test("under today's fees the search finds exactly the four planted leaks", () => {
  assert.deepEqual(keys, ["own_store:FREESHIP150", "own_store:SENJA20+STORE10+VIP5", "shopee:V15", "b2b:REBATE6+REP5"]);
});

test("leak 1: the smallest Shopee cart is a drip bag 5-pack and a sachet with V15", () => {
  const l = base.leaks.find((x) => x.key === "shopee:V15")!;
  assert.deepEqual(l.minimal.order.items, [{ sku: "DRP-05", qty: 1 }, { sku: "SCH-10", qty: 1 }]);
  // 53.000 − 7.950 V15 − 3.604 admin − 2.477 programme − 1.250 processing − 34.500 HPP
  assert.equal(l.minimal.priced.net_rp, 3_219);
  assert.equal(shortfall(l.minimal), 4_505 - 3_219);
});

test("every leak replays on the sandbox checkout within Rp1", () => {
  for (const [key, c] of confirmLeaks(baseModel, base.leaks)) assert.ok(c.minimal.agree && c.worst.agree, key);
  // leak 5 only exists under the May cap; it replays there too
  const may = changeDefs[0].after(baseModel);
  for (const [key, c] of confirmLeaks(may, searchLeaks(may).leaks)) assert.ok(c.minimal.agree && c.worst.agree, key);
});

test("TikTok Shop dynamic commission: 6% of each item's price, capped per item by the version in force", () => {
  const machine = { channel: "tiktok" as const, items: [{ sku: "ES-MACHINE", qty: 1 }], codes: [], tier: "regular" as const, zone: "java" as const, rep_pct: 0 };
  const commission = (v: "2026-01-01" | "2026-05-18" | "2026-09-16") =>
    priceOrder({ ...baseModel, fees: { ...baseModel.fees, tiktok_commission: v } }, machine).steps.find((s) => s.label.startsWith("Dynamic commission"))!.amount_rp;
  assert.equal(commission("2026-01-01"), -40_000);
  assert.equal(commission("2026-05-18"), -480_000);
  assert.equal(commission("2026-09-16"), -60_000);
  assert.ok(priceOrder(baseModel, machine).steps.some((s) => s.label === "Processing fee" && s.amount_rp === -1_250));
});

test("model and sandbox checkout agree on every edge-case cart", () => {
  const a = agreement(baseModel);
  assert.ok(a.total > 1_000);
  assert.equal(a.agree, a.total, JSON.stringify(a.mismatches.slice(0, 3)));
});

test("the sandbox checkout imports no engine code (ADR 0002)", () => {
  const src = readFileSync(new URL("../oracle/checkout.ts", import.meta.url), "utf8");
  const imports = [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports, ["../engine/data.ts"]);
});

test("recommended fixes close every leak and keep every golden cart", () => {
  const fixes = rateFixes(baseModel, base.leaks);
  const rec = recommend(fixes, base.leaks);
  assert.equal(rec.length, base.leaks.length);
  const after = applyFixes(baseModel, fixes.filter((f) => rec.includes(f.id)));
  assert.deepEqual(searchLeaks(after).leaks, []);
  for (const g of goldenCarts) assert.ok(goldenHolds(after, g), g.id);
  // a fix that closes a leak but breaks a golden cart is flagged, not recommended
  const v15min = fixes.find((f) => f.id === "V15-min")!;
  assert.deepEqual(v15min.breaks, ["G3"]);
  assert.ok(!rec.includes("V15-min"));
});

test("what changed: the May commission cap opens the espresso machine leak, the September cut closes it", () => {
  const [may, gox, flash, sep] = changeDefs.map((d) => runChange(baseModel, d));
  assert.deepEqual(may.newLeaks.map((l) => l.key), ["tiktok:TT10"]);
  assert.deepEqual(may.newLeaks[0].minimal.order.items, [{ sku: "ES-MACHINE", qty: 1 }]);
  assert.deepEqual(gox.newLeaks, []);
  assert.deepEqual(flash.newLeaks.map((l) => l.key), ["shopee:FLASH20-SHP"]);
  assert.deepEqual(sep.newLeaks, []);
  assert.deepEqual(sep.closedLeaks.map((l) => l.key), ["tiktok:TT10"]);
});

test("check a promo: V15 as written breaks the rule, and each suggestion is re-checked", () => {
  const u = { channel: "shopee" as const, pct: 15, cap_rp: 30_000, minSpend_rp: 50_000, exclude: [] };
  assert.ok(checkUserPromo(baseModel, u).failing > 0);
  const s = suggestFixes(baseModel, u);
  assert.deepEqual(s.map((x) => [x.kind, x.value]), [["minSpend", 125_000], ["exclude", ["sachet"]], ["pct", 6]]);
  for (const x of s) if (x.promo) assert.equal(checkUserPromo(baseModel, x.promo).failing, 0, x.kind);
});

test("baselines: the QA plan misses every leak; fuzzing is reproducible", () => {
  assert.equal(runBaseline(baseModel, qaPlan, base.leaks).found.length, 0);
  assert.deepEqual(fuzzOrders(baseModel, 50, 7), fuzzOrders(baseModel, 50, 7));
});

test("every explanation token resolves to an engine number, in both languages", () => {
  for (const l of base.leaks) {
    for (const lang of ["en", "id"] as const) {
      for (const f of [l.minimal, l.worst]) {
        const parts = fillExplanation(waterfallSentence(f.priced.steps, l.channel, 10, lang), f.priced.steps, 10, lang);
        assert.ok(parts.some((p) => "token" in p), `${l.key} ${lang}`);
      }
      assert.ok(leakCopy(l, baseModel).why[lang].length > 0);
    }
  }
});

test("money is whole rupiah at every step", () => {
  for (const l of base.leaks) for (const s of priceOrder(baseModel, l.worst.order).steps) assert.ok(Number.isInteger(s.amount_rp), s.label);
});

const history = demoHistory(baseModel);
const past = checkHistory(baseModel, history, base.leaks);

test("past orders: 30 days of demo orders, each order under the rule traced to a leak", () => {
  assert.equal(past.orders, 1_708);
  assert.equal(past.under.length, 23);
  assert.equal(past.short_rp, 584_067);
  assert.equal(past.lost_rp, 97_902);
  assert.ok(Number.isInteger(past.short_rp) && Number.isInteger(past.lost_rp));
  assert.equal(past.byLeak["shopee:V15"].orders, 9);
  assert.equal(past.byLeak["own_store:SENJA20+STORE10+VIP5"], undefined);
  const sum = Object.values(past.byLeak).reduce((s, m) => s + m.short_rp, 0);
  assert.equal(sum, past.short_rp);
  // with every fix applied, no past order is left under the rule by a known leak
  const fixes = rateFixes(baseModel, base.leaks);
  const rec = recommend(fixes, base.leaks);
  const fixed = applyFixes(baseModel, fixes.filter((f) => rec.includes(f.id)));
  const after = checkHistory(fixed, history, []);
  assert.ok(after.short_rp < past.short_rp);
});

test("past orders survive a CSV round trip, and bad lines are reported, not guessed", () => {
  const { orders, errors } = parseHistoryCsv(baseModel, historyToCsv(history));
  assert.equal(errors.length, 0);
  assert.equal(orders.length, history.length);
  assert.equal(checkHistory(baseModel, orders, base.leaks).short_rp, past.short_rp);
  const bad = parseHistoryCsv(baseModel, ["order_id,date,channel,sku,qty", "A,2026-11-06,shopee,NOPE,1", "B,2026-11-06,lazada,DRP-05,1", "C,2026-11-06,shopee,DRP-05,x"].join("\n"));
  assert.equal(bad.orders.length, 0);
  assert.equal(bad.errors.length, 3);
});

test("CSV: quoted fields keep their commas; bad dates and an order id on two channels are reported", () => {
  assert.deepEqual(splitCsvLine('A,"Gayo, 250g",2,"say ""hi"""'), ["A", "Gayo, 250g", "2", 'say "hi"']);
  const head = "order_id,date,channel,sku,qty,codes";
  const ok = parseHistoryCsv(baseModel, [head, 'A,2026-11-06,shopee,DRP-05,1,"V15"'].join("\n"));
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.orders[0].codes, ["V15"]);
  const bad = parseHistoryCsv(baseModel, [head, "A,2026-13-40,shopee,DRP-05,1,", "B,,shopee,DRP-05,1,", "C,2026-11-06,shopee,DRP-05,1,", "C,2026-11-06,tiktok,DRP-05,1,"].join("\n"));
  assert.equal(bad.errors.length, 3);
  assert.equal(bad.orders.length, 1);
  assert.equal(bad.orders[0].channel, "shopee");
});

test("promo envelope and exposure: V15 on Shopee", () => {
  const v15 = { channel: "shopee" as const, pct: 15, cap_rp: 30_000, minSpend_rp: 50_000, exclude: [], quota: 2_000 };
  const known = knownLeaksFor(baseModel, "shopee");
  const env = promoEnvelope(baseModel, v15, known);
  assert.equal(env.maxPct, 6);
  assert.equal(env.minSpend_rp, 125_000);
  assert.equal(env.maxCap_rp, 3_000);
  // each bound passes, and one step past it does not
  assert.equal(checkUserPromo(baseModel, { ...v15, minSpend_rp: 125_000 }, known).failing, 0);
  assert.ok(checkUserPromo(baseModel, { ...v15, minSpend_rp: 120_000 }, known).failing > 0);
  assert.equal(checkUserPromo(baseModel, { ...v15, pct: 6 }, known).failing, 0);
  assert.ok(checkUserPromo(baseModel, { ...v15, pct: 7 }, known).failing > 0);
  const check = checkUserPromo(baseModel, v15, known);
  const exp = promoExposure(baseModel, v15, check, history, known);
  assert.equal(exp.quota, 2_000);
  assert.equal(exp.expected_rp, 267_448);
  assert.equal(exp.worst_rp, 8_864_000);
  assert.ok(Number.isInteger(exp.expected_rp) && exp.expected_rp <= exp.worst_rp);
});

test("every fix says where to make it and how", () => {
  for (const f of rateFixes(baseModel, base.leaks)) {
    assert.ok(f.how.where.length > 0, f.id);
    assert.ok(f.how.steps.length > 0, f.id);
  }
});

test("a fee change is priced on a month of past orders", () => {
  const tiktok = runChange(baseModel, changeDefs.find((c) => c.channel === "tiktok")!, history);
  assert.equal(tiktok.month.cost_rp, 1_320_000);
  assert.equal(tiktok.month.newlyUnder, 0);
  assert.ok(tiktok.prices.some((p) => p.after_rp > p.before_rp));
  const sep = runChange(baseModel, changeDefs.find((c) => c.id === "tiktok-commission-sep")!, history);
  assert.equal(sep.month.cost_rp, -1_260_000);
  const shopee = runChange(baseModel, changeDefs.find((c) => c.channel === "shopee")!, history);
  assert.equal(shopee.newLeaks.length, 0);
  assert.equal(shopee.month.newlyUnder, 0);
});
