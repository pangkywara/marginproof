# Architecture

## 1. How it works

All rules become one precise model. The solver searches every cart against it, and an independent checkout confirms anything before the user sees it.

```
 INPUTS                      MODEL                    SEARCH                     CONFIRM                 OUTPUTS
 promos (JSON)      ┐
 fee schedules      │   ┌──────────────┐        ┌──────────────┐        ┌──────────────────┐     findings (Rp)
 catalogue + HPP    ├──►│  translate   │───────►│ CP-SAT build │───────►│ checkout oracle  │───► safe prices
 contracts, briefs  ┘   │  (code + AI) │        │  6 queries   │        │ + edge-case carts│     what changed
                        └──────▲───────┘        └──────▲───────┘        └───┬──────────┬───┘     evidence report
                               │                       │                    │          │
                               └──── repair loop ◄─────┼──── mismatch ──────┘          │
                                                       └──── fix loop (CEGIS) ◄────────┘
```

The **repair loop** sends checkout mismatches back to the translator. The **fix loop** re-checks each proposed fix until no leak remains.

### The pipeline, step by step

| # | Step | What happens | Module |
|---|---|---|---|
| 1 | Import | Load promos, fee schedule versions, the catalogue with costs, and contracts | `api` |
| 2 | Translate | Code parses structured files. The AI translates human-language rules, each with a source quote. Coverage is computed | `ai`, `core` |
| 3 | Build | Compile the model into CP-SAT, one model per channel, with SKUs grouped into classes | `solver` |
| 4 | Search | Run the six queries: leak, worst case, minimal exploit, safe price, what changed, fix search | `solver` |
| 5 | Confirm | Replay every leaking cart on the oracle. A mismatch goes back to step 2 for repair, or is flagged as implementation drift | `verify`, `oracle` |
| 6 | Agree | Run edge-case carts through both the model and the oracle before any "no leak" claim | `verify`, `oracle` |
| 7 | Fix | The CEGIS loop proposes the smallest change that blocks the leaks and keeps the golden carts, then re-checks | `solver` |
| 8 | Report | Findings in rupiah, the safe-price table, what-changed results, the evidence report | `verify`, `api` |

### Deployment shape

One FastAPI process serves `marginproof.api` and mounts the `oracle` app at `/oracle`. The two share no code (§2). The Next.js app in `web/` calls the API over HTTP. SQLite stores workspaces and runs.

## 2. Module boundaries

| Package | Owns | May import | Must not import |
|---|---|---|---|
| `marginproof.core` | Pydantic model, calculation order per channel, rupiah helpers | stdlib, pydantic | solver, ai, api, oracle |
| `marginproof.core.library` | Versioned platform fee and stacking rules, one module per platform, as data | core.model | solver, ai, api, oracle |
| `marginproof.solver` | Model → CP-SAT, SKU classes, the six queries | core (incl. core.library), ortools | ai, api, oracle |
| `marginproof.ai` | Translate, repair, explain; provider interface; cache; fallback | core | solver internals, oracle |
| `marginproof.verify` | Edge-case carts, oracle client, agreement, evidence report | core, solver | oracle (it calls the oracle over its HTTP contract) |
| `marginproof.api` | FastAPI routes, SQLite persistence, demo seeding | everything in `marginproof` | oracle internals (it only mounts the oracle app) |
| `oracle` | Sandbox checkout and settlement, written step by step from the rule text | stdlib, fastapi, pydantic | **anything in `marginproof`** |

A test in `backend/tests/` parses the imports and enforces both directions of the oracle boundary ([ADR 0002](adr/0002-independent-oracle.md)).

## 3. Commerce logic model

Every element carries a `source`. All money is in whole rupiah (`int`).

| Element | Represents | Key fields |
|---|---|---|
| `SkuClass` | SKUs that every rule treats the same way | category, hpp_rp, list_price_rp per channel, weight_band, max_qty, member_skus |
| `Channel` | Own store, Shopee, TikTok Shop, Tokopedia, B2B | seller_tier, fee_schedule_id, stacking_semantics_id |
| `Discount` | Product, order or shipping discount, or a voucher | class (product/order/shipping), kind (percent/fixed/bogo/bundle), value, cap_rp, min_spend_rp, min_qty, eligible classes and tiers, paid_by (seller/platform), combines_with, per_customer_limit, quota |
| `Fee` | A marketplace charge | base (gross, or net of seller-paid discounts), pct, cap_rp per unit or per order, fixed_rp, applies_to categories |
| `Rebate` | A B2B contract term | trigger (gross ≥ X in period), pct, accrual_basis, stacks_with |
| `ShippingRule` | Shipping cost and subsidy | zone, weight_band, seller_cost_rp, free_threshold_rp |
| `Invariant` | A margin rule to prove | expression (e.g. `net_margin >= 0.10 * net_revenue`), scope (channel, tier) |
| `GoldenCart` | A cart that must keep its intended outcome | items, codes, expected_discount_rp |
| `Source` | Where an element came from | file, span `[start, end]`, quote, confidence |

### Order of calculation (stored per channel)

1. Gross = Σ qty × list price.
2. Product discounts, applied per line.
3. Order discounts, applied to the subtotal after product discounts.
4. Vouchers, split by who pays (seller or platform).
5. Loyalty points.
6. Shipping fee and subsidy.
7. Marketplace fees, each on its own base, with caps.
8. Processing fee.
9. B2B rebate accrual.
10. Net margin = payout − HPP − seller-paid shipping − rebates.

### Example element

```json
{
  "id": "V15", "type": "Discount", "class": "order", "kind": "percent",
  "value": 15, "cap_rp": 30000, "min_spend_rp": 50000,
  "channels": ["shopee", "own_store"], "paid_by": "seller",
  "combines_with": {"product": true, "order": false, "shipping": true},
  "per_customer_limit": 1, "quota": 2000,
  "source": {"file": "promo_brief_desember.txt", "span": [120, 214],
             "quote": "Voucher toko 15% maks Rp30rb, min belanja Rp50rb"}
}
```

### Rounding rule

Every division is explicit: `floor` or `round`, at **line** or **order** level. This is recorded on the element, never assumed. The model and the oracle must agree within Rp1.

## 4. Solver

OR-Tools CP-SAT, one model per channel. B2B is its own model. Z3 is optional, only for unsat-core explanations.

### Decision variables (one cart, one channel)

- `q[k] ∈ {0..Qmax_k}`: quantity of each SKU class.
- `use[j] ∈ {0,1}`: whether discount or voucher `j` is applied.
- `tier`, `zone`: one-hot choices.
- Derived integers: `gross`, `disc[j]`, `subtotal_after_product`, `order_disc`, `fee[f]`, `ship_cost`, `payout`, `cogs`, `net_margin`.

### Encodings

| Rule pattern | Encoding |
|---|---|
| Minimum spend | `use[j] ⇒ base_j ≥ min_spend_j` (`OnlyEnforceIf`) |
| Percent with cap | `raw_j = floor(pct_j·base_j/100)`; `disc[j] = min(raw_j, cap_j)` if used, else 0 (`AddDivisionEquality`, `AddMinEquality`) |
| Can't combine | `use[i] + use[j] ≤ 1` unless both allow the other's class (Shopify semantics) |
| Code count limit | Σ product and order codes ≤ 5; shipping codes ≤ 1 |
| Calculation order | Order discount base = gross − Σ product discounts |
| Who pays | Seller-paid amounts are subtracted from the fee base; platform-paid amounts are not |
| Fee with a per-unit cap | `fee = min(floor(pct·base_after_seller_disc/100), cap·qty)` |
| Free-shipping threshold | `ship_free ⇔ subtotal ≥ threshold`; the seller pays the subsidy by zone and weight |
| B2B rebate | `accrue = floor(rebate_pct·gross/100)` when the trigger holds |

The margin rule is `net_margin ≥ τ · net_revenue`. A leak query asks for a cart where `net_margin < τ · net_revenue`. To keep this integer, scale it: `100·net_margin < τ_pct·net_revenue`.

### The six queries

| # | Query | Feature | Method |
|---|---|---|---|
| 1 | `leak` | F2 | Is there a cart that breaks the rule? Return it, or "no leak within the modelled rules". |
| 2 | `worst_case` | F3 | Minimise `net_margin`. |
| 3 | `minimal_exploit` | F3 | Among losing carts, minimise Σ items, then the number of codes (lexicographic). |
| 4 | `safe_price` | F4 | Per class and channel, binary-search the list price using `worst_case` restricted to carts containing that class. **Then a leak check at `p*` and `p*+step`. If they disagree, scan linearly and mark the cell.** About 15 calls per class. |
| 5 | `diff` | F5 | Old and new rule sets on the same cart variables: `old_margin ≥ τ ∧ new_margin < τ`. Repeat while blocking patterns already found. |
| 6 | `fix_cegis` | F7 | Candidate fixes with a business cost (raise min spend, lower a cap, add an exclusion pair, exclude a category, set a price floor). Pick the cheapest that blocks every leak found so far and keeps every golden cart. Re-check with `leak`. Up to 8 rounds. |

F6 (campaign exposure) = `worst_case` per order × the bound on orders, from quota, per-customer limit and the assumed number of accounts.

### Keeping it fast

- **SKU classes:** group SKUs by the attributes the rules read. 5,000 SKUs become about 20–200 classes. Expand back to real SKUs only when showing a cart.
- **Bounded quantities:** cap each class at the most any rule rewards, plus 1.
- **One model per channel**, and B2B separately.
- **10 s per query**, with partial results shown. Running out of time gives "not proven within the time limit", never a guess.

## 5. Checkout oracle and verification

### Oracle (`backend/src/oracle`)

- Plain step-by-step Python, written from the rule text in `docs/` and `data/`.
- Endpoints:
  - `POST /oracle/checkout/quote`: Shopify-style discount application;
  - `POST /oracle/settlement/estimate`: Shopee and TikTok Shop seller payout.
- Both return a calculation trace, line by line, so a discrepancy can be read and repaired.
- **Production version:** Shopify draft orders and the marketplace fee calculators. The sandbox stays for cases with no API.

### Verification loop (`marginproof.verify`)

1. **For every solver leak**, send its cart to the oracle.
   - If the oracle shows the same loss within Rp1, mark it **Confirmed** and attach a cURL request.
   - If not, record a **Discrepancy** and send it to repair.
2. **Before any "no leak" claim**, generate edge-case carts:
   - just under and just over each min spend, cap trigger and free-shipping threshold;
   - each tier and zone;
   - each pair of combinable codes.

   That is usually 200–1,000 carts. Run them through both the model and the oracle and count the agreements.

### Evidence report

- **Coverage:** X of Y source rules modelled; Z not modelled, each with a reason.
- **Agreement:** N of N edge-case carts, or the list of mismatches.
- **Findings:** confirmed leaks ranked by Rp, each with its cart, waterfall and cURL.
- **Claim:** "No leak within the modelled rules" or "Leaks remain", with the solver time, limits and version.
- **Assumptions:** fee schedule versions and dates, Qmax, excluded rules.

## 6. AI layer

The AI only translates and explains. It never does arithmetic and never decides safety ([ADR 0003](adr/0003-ai-translates-never-decides.md)).

| Job | Input | Output | Acceptance |
|---|---|---|---|
| Translate | Promo briefs (ID/EN), B2B contract text, pasted fee announcements | Model elements with `Source` spans (structured output from a JSON schema generated by Pydantic) | Schema valid → unit sanity (0 ≤ pct ≤ 100, caps ≥ 0, valid dates) → span check (quote is in the source, otherwise Needs review) → coverage (every sentence mapped, or ignored with a reason, otherwise Not modelled) |
| Repair | Source text + current element + model trace + oracle trace | Corrected element | Model and oracle agree on that cart **and** on every earlier cart. After 3 failures: Implementation drift |
| Explain | Solver output (numbers) + language setting | One or two plain sentences | Template filled only with solver numbers. The LLM chooses the wording, never the values |

- **Provider:** one interface (`translate`, `repair`, `explain`). The provider is Gemini (Interactions API, JSON schema response format, `store: false`), switched on by `AI_PROVIDER=gemini` and `GEMINI_API_KEY` on the server; model and API revision are env vars. Off by default.
- **In the web prototype:** `web/lib/ai/` reads promo text and fee announcements behind `POST /api/ai/{promo,announcement}`. Code checks every answer (schema, units: the rupiah or percent is in the quoted words, quote found, range), and code, not the model, matches an announcement to a fee version in the library. 429 and 5xx are retried with backoff (Retry-After honoured), each call has a 15 s timeout, and any failure or failed check falls back to the keyword reader with the reason shown on screen. Seller text is size-capped and never logged.
- **Cache:** responses keyed by a hash of the input, so the demo runs offline.
- **Fallback:** a keyword parser for the five demo rule types.
- **Never sent to the LLM:** structured inputs (Shopify JSON, CSV). These are parsed by code.

## 7. API

| Method and path | Does |
|---|---|
| `POST /workspaces` | Create a workspace (or `{"demo": "kopi_senja"}`) |
| `POST /workspaces/{id}/sources` | Upload files |
| `POST /workspaces/{id}/translate` | AI translation; returns elements with spans and coverage |
| `GET /workspaces/{id}/rules` | Rules map |
| `POST /workspaces/{id}/verify` | Leak, worst-case and minimal-exploit queries per rule and channel |
| `POST /workspaces/{id}/safe-prices` | Safe minimum price table |
| `POST /workspaces/{id}/diff` | Body: a fee version or an edited element; returns new leaks |
| `POST /workspaces/{id}/campaign-exposure` | Worst-case campaign total |
| `POST /workspaces/{id}/fix` | Golden carts in; verified fixes out |
| `GET /runs/{id}/evidence?format=md\|json\|pdf` | Evidence report |
| `POST /oracle/checkout/quote`, `POST /oracle/settlement/estimate` | Sandbox checkout (oracle package) |

Contract rules:

- Money fields end in `_rp` and are integers.
- Errors are `{"error": {"code", "message", "details"}}`.
- Long runs return a `run_id`. The client polls `GET /runs/{id}` while the status is `running`.
- The web app's types are generated from FastAPI's OpenAPI schema, never written by hand.

## 8. Data model (SQLite)

| Table | Columns |
|---|---|
| `workspace` | id, name, created_at |
| `source_file` | id, workspace_id, name, kind, text |
| `element` | id, workspace_id, type, json, source_file_id, span_start, span_end, status |
| `invariant` | id, workspace_id, expr, scope |
| `run` | id, workspace_id, kind (leak/diff/safe_price/fix), params_json, started_at, duration_ms, status |
| `finding` | id, run_id, channel, cart_json, loss_rp, waterfall_json, oracle_status, curl |
| `agreement` | id, run_id, cart_json, model_rp, oracle_rp, match |
| `fix` | id, run_id, change_json, cost, golden_ok, verified |

The free-tier disk is temporary. The demo workspace is seeded from `data/demo_kopi_senja/` on startup.

## 9. Deployment

| Piece | Host | Notes |
|---|---|---|
| `backend/` (API + oracle mounted at `/oracle`) | Render | Seeds the demo on boot; `GEMINI_API_KEY` is set as a secret |
| `web/` | Vercel | `NEXT_PUBLIC_API_URL` points to Render |
