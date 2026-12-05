import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseModel } from "./data.ts";
import { searchLeaks, shortfall } from "./search.ts";
import { agreement, confirmLeaks } from "./verify.ts";
import { applyFixes, goldenCarts, goldenHolds, rateFixes, recommend } from "./fixes.ts";
import { changeDefs, runChange } from "./changes.ts";
import { checkUserPromo, suggestFixes } from "./promo-check.ts";
import { fuzzOrders, qaPlan, runBaseline } from "./baselines.ts";
import { priceOrder } from "./price.ts";
import { leakCopy, waterfallSentence } from "./explain-leak.ts";
import { fillExplanation } from "../explain.ts";

const base = searchLeaks(baseModel);
const keys = base.leaks.map((l) => l.key);

test("the search finds exactly the five planted leaks", () => {
  assert.deepEqual(keys, ["own_store:FREESHIP150", "own_store:SENJA20+STORE10+VIP5", "shopee:V15", "tiktok:TT10", "b2b:REBATE6+REP5"]);
});

test("leak 1: the smallest Shopee cart is a drip bag 5-pack and a sachet with V15", () => {
  const l = base.leaks.find((x) => x.key === "shopee:V15")!;
  assert.deepEqual(l.minimal.order.items, [{ sku: "DRP-05", qty: 1 }, { sku: "SCH-10", qty: 1 }]);
  // 53.000 − 7.950 V15 − 3.604 admin − 2.477 programme − 1.250 processing − 34.500 HPP
  assert.equal(l.minimal.priced.net_rp, 3_219);
  assert.equal(shortfall(l.minimal), 4_505 - 3_219);
});

test("every leak replays on the independent sandbox checkout within Rp1", () => {
  for (const [key, c] of confirmLeaks(baseModel, base.leaks)) assert.ok(c.minimal.agree && c.worst.agree, key);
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

test("what changed: the TikTok logistics cap creates exactly the grinder leak; the Shopee fee change creates none", () => {
  const [tiktok, gox, flash] = changeDefs.map((d) => runChange(baseModel, d));
  assert.deepEqual(tiktok.newLeaks.map((l) => l.key), ["tiktok:TT10"]);
  assert.deepEqual(gox.newLeaks, []);
  assert.deepEqual(flash.newLeaks.map((l) => l.key), ["shopee:FLASH20-SHP"]);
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
      assert.ok(leakCopy(l).why[lang].length > 0);
    }
  }
});

test("money is whole rupiah at every step", () => {
  for (const l of base.leaks) for (const s of priceOrder(baseModel, l.worst.order).steps) assert.ok(Number.isInteger(s.amount_rp), s.label);
});
