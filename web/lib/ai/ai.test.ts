import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnnouncement, checkPromo, spanOf } from "./tasks.ts";
import { backoffMs, callGemini, geminiConfigFromEnv, outputText, type GeminiConfig } from "./gemini.ts";
import { read } from "./reader.ts";

const promoText = "Voucher toko 15% maks Rp30rb, min belanja Rp50rb di Shopee, kuota 2.000";
const good = {
  channel: "shopee",
  pct: 15,
  cap_rp: 30_000,
  min_spend_rp: 50_000,
  quota: 2_000,
  exclude: [],
  quotes: [
    { field: "pct", text: "15%" },
    { field: "cap_rp", text: "maks Rp30rb" },
    { field: "min_spend_rp", text: "min belanja Rp50rb" },
    { field: "quota", text: "kuota 2.000" },
    { field: "channel", text: "di Shopee" },
  ],
};
const cfg: GeminiConfig = { apiKey: "test", model: "gemini-test", apiRevision: "r", endpoint: "https://example.invalid", timeoutMs: 50, maxRetries: 2 };
const interaction = (json: unknown) => ({ id: "i1", status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(json) }] }], usage: { total_input_tokens: 120, total_output_tokens: 40 } });
const respond = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

test("promo: a correct answer passes the code checks and keeps the spans of the quoted words", () => {
  const r = checkPromo(promoText, good);
  assert.ok(r.ok);
  assert.deepEqual(r.value.promo, { channel: "shopee", pct: 15, cap_rp: 30_000, minSpend_rp: 50_000, exclude: [], quota: 2_000 });
  const cap = r.value.understood.find((u) => u.field === "cap_rp")!;
  assert.equal(promoText.slice(...cap.span), "maks Rp30rb");
});

test("promo: a value that isn't in its quote, or a quote that isn't in the text, is refused", () => {
  const wrongCap = checkPromo(promoText, { ...good, cap_rp: 35_000 });
  assert.ok(!wrongCap.ok && wrongCap.problems.some((p) => p.startsWith("Units: \"maks Rp30rb\"")));
  const madeUp = checkPromo(promoText, { ...good, quotes: good.quotes.map((q) => (q.field === "pct" ? { ...q, text: "diskon 15%" } : q)) });
  assert.ok(!madeUp.ok && madeUp.problems.includes("Quote: no words in the text for pct"));
  const fraction = checkPromo(promoText, { ...good, cap_rp: 30_000.5 });
  assert.ok(!fraction.ok && fraction.problems.some((p) => p.startsWith("Units: cap_rp")));
  assert.ok(!checkPromo(promoText, "not json").ok);
});

test("announcement: code, not the AI, matches the reading to a fee version", () => {
  const text = "Info Seller TikTok Shop: mulai 16 September 2026 batas maksimal biaya komisi dinamis turun dari Rp650.000 menjadi Rp60.000 per produk.";
  const answer = (over: object) => ({ platform: "tiktok_shop", fee: "dynamic_commission_cap", old_value: 650_000, new_value: 60_000, effective_date: "2026-09-16", quotes: [{ field: "new_value", text: "menjadi Rp60.000" }, { field: "platform", text: "TikTok Shop" }], ...over });
  const ok = checkAnnouncement(text, answer({}));
  assert.ok(ok.ok && ok.value.changeId === "tiktok-commission-sep");
  // A date or value the library doesn't have is not tracked, even when the AI reads it confidently.
  const other = checkAnnouncement(text, answer({ effective_date: "2026-10-01" }));
  assert.ok(other.ok && other.value.changeId === null);
  const rate = checkAnnouncement("TikTok Shop: komisi naik menjadi 8% mulai 1 Juni 2026", { platform: "tiktok_shop", fee: "commission_rate", old_value: null, new_value: 80, effective_date: "2026-06-01", quotes: [] });
  assert.ok(rate.ok && rate.value.changeId === null);
});

test("spans ignore case and refuse missing words", () => {
  assert.deepEqual(spanOf("Gratis Ongkir", "gratis ongkir"), [0, 13]);
  assert.equal(spanOf("abc", "xyz"), null);
  assert.equal(spanOf("abc", "  "), null);
});

test("gemini: off unless AI_PROVIDER=gemini and a key are both set", () => {
  assert.equal(geminiConfigFromEnv({}), null);
  assert.equal(geminiConfigFromEnv({ AI_PROVIDER: "gemini" }), null);
  assert.equal(geminiConfigFromEnv({ GEMINI_API_KEY: "k" }), null);
  assert.equal(geminiConfigFromEnv({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "k" })?.model, "gemini-3.5-flash-lite");
});

test("gemini: reads the model_output text, sends the schema with store=false, retries a 429", async () => {
  const sent: RequestInit[] = [];
  const waits: number[] = [];
  const replies = [respond(429, {}, { "retry-after": "2" }), respond(200, interaction(good))];
  const r = await callGemini(cfg, { instruction: "i", input: promoText, schema: { type: "object" } }, { fetch: async (_u, init) => (sent.push(init!), replies.shift()!), sleep: async (ms) => void waits.push(ms) });
  assert.deepEqual(r.json, good);
  assert.equal(r.retries, 1);
  assert.deepEqual(waits, [2_000]);
  const body = JSON.parse(String(sent[0].body));
  assert.equal(body.store, false);
  assert.equal(body.response_format.mime_type, "application/json");
  assert.equal((sent[0].headers as Record<string, string>)["x-goog-api-key"], "test");
  assert.deepEqual(r.usage, { input_tokens: 120, output_tokens: 40 });
});

test("gemini: gives up after the retries with a typed error", async () => {
  await assert.rejects(callGemini(cfg, { instruction: "", input: "", schema: {} }, { fetch: async () => respond(429, {}), sleep: async () => {} }), { code: "rate_limited" });
  await assert.rejects(callGemini(cfg, { instruction: "", input: "", schema: {} }, { fetch: async () => respond(400, {}), sleep: async () => {} }), { code: "http_error" });
  await assert.rejects(callGemini(cfg, { instruction: "", input: "", schema: {} }, { fetch: async () => respond(200, { steps: [] }), sleep: async () => {} }), { code: "bad_response" });
  assert.equal(backoffMs(0, null), 1_000);
  assert.equal(backoffMs(5, null), 8_000);
  assert.equal(outputText({ output_text: "{}" }), "{}");
});

test("reader: keyword reader when Gemini is off; a failed check or error falls back and says why", async () => {
  const off = await read("promo", promoText, { config: null });
  assert.equal(off.source, "keyword");
  assert.equal(off.fallback, undefined);
  assert.equal(off.value.promo.cap_rp, 30_000);

  const used = await read("promo", promoText, { config: cfg, call: async () => ({ json: good, usage: {}, retries: 0, ms: 1 }) });
  assert.equal(used.source, "gemini");
  assert.equal(used.model, "gemini-test");

  const bad = await read("promo", promoText, { config: cfg, call: async () => ({ json: { ...good, pct: 20 }, usage: {}, retries: 0, ms: 1 }) });
  assert.equal(bad.source, "keyword");
  assert.equal(bad.fallback?.reason, "failed_checks");
  assert.equal(bad.value.promo.pct, 15); // the keyword reading, not the AI's wrong 20%

  const down = await read("announcement", "TikTok Shop komisi naik 8%", { config: cfg, call: async () => Promise.reject(new Error("boom")) });
  assert.equal(down.source, "keyword");
  assert.equal(down.fallback?.reason, "http_error");
  assert.equal(down.value.changeId, null);
});
