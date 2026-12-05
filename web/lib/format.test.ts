// Run with `npm test` (Node's built-in runner, no extra dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCount, formatMs, formatPct, formatRp, formatRpCompact, marginOf } from "./format.ts";

test("formatRp uses Indonesian grouping and a true minus", () => {
  assert.equal(formatRp(53000), "Rp53.000");
  assert.equal(formatRp(-3681), "−Rp3.681");
  assert.equal(formatRp(0), "Rp0");
});

test("formatPct switches decimal mark for Indonesian", () => {
  assert.equal(formatPct(-8.17), "−8.2%");
  assert.equal(formatPct(-8.17, "id"), "−8,2%");
  assert.equal(formatPct(13.2, "en", true), "+13.2%");
});

test("formatRpCompact is for axis ticks only", () => {
  assert.equal(formatRpCompact(53000), "Rp53k");
  assert.equal(formatRpCompact(5_040_000), "Rp5.0M");
  assert.equal(formatRpCompact(-4000), "\u2212Rp4k");
});

test("counts and durations", () => {
  assert.equal(formatCount(51172), "51,172");
  assert.equal(formatMs(284.4), "284 ms");
  assert.equal(formatMs(1430), "1.4 s");
});

test("a rebate lowers revenue as well as net", () => {
  const m = marginOf(
    [
      { label: "Gross", kind: "gross", amount_rp: 1000 },
      { label: "Rebate", kind: "rebate", amount_rp: -100 },
      { label: "Product cost (HPP)", kind: "cost", amount_rp: -800 },
    ],
    10,
  );
  assert.deepEqual([m.net_rp, m.revenue_rp, m.target_rp], [100, 900, 90]);
});
