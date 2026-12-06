# Testing, baselines and success criteria

## 1. Test layers

| Layer | Tool | Where | What |
|---|---|---|---|
| Unit | pytest | `backend/tests/unit/` | Pipeline order, caps, rounding, who-pays, combinability, fee version switching |
| Boundary | pytest | `backend/tests/test_boundaries.py` | The oracle never imports `marginproof`, and `marginproof` never imports the oracle |
| Agreement | pytest + edge-case generator | `backend/tests/agreement/` | Model vs oracle on 200–1,000 edge-case carts; every cart expected to agree (N of N) |
| Demo regression | pytest | `backend/tests/demo/` | Leaks 1–4 found by verify, leak 5 found by diff only, worst case within Rp1 of the answer key, golden carts kept after the fix |
| Property | Hypothesis | `backend/tests/property/` | Invariants such as "a discount never makes gross negative" and "fee ≤ cap" |
| Web | Next.js lint + type check | `web/` | Types generated from OpenAPI, so contract drift breaks the build |
| Web engine | `npm test` (Node test runner) | `web/lib/**/*.test.ts` | The 4 leaks under today's fees and their smallest carts, the TikTok commission caps, every leak replayed on the sandbox checkout, N of N edge-case carts agreeing, the checkout importing only data, fixes closing every leak with golden carts kept, what changed, promo-check suggestions, baselines, explanation tokens, whole-rupiah money |

### Unit tests to write first

- [ ] Product discounts are applied before order discounts.
- [ ] A percent discount is capped at `cap_rp`.
- [ ] A seller-paid voucher lowers the GOX fee base; a platform-paid voucher does not.
- [ ] Rounding: floor at line level differs from floor at order level, and both are stated.
- [ ] Combinability: both sides must allow it (Shopify semantics).
- [ ] Code limits: 5 product or order codes, 1 shipping code.
- [ ] Switching fee version changes the result only where the schedule changed.
- [ ] The edge-case generator emits just-under and just-over carts for every threshold in the model.

Money tests use exact integer rupiah. Never compare money with a float tolerance.

## 2. Baselines

MarginProof is scored against three realistic alternatives on the planted leaks, using the oracle answer key ([DEMO-DATASET.md](DEMO-DATASET.md#answer-key)). **Every result is reported, including the ones where a baseline wins.**

| Baseline | Setup | Budget | Code |
|---|---|---|---|
| Random fuzzing | Random valid carts and code combinations, sent to the oracle | 10,000 carts | `backend/baselines/random_fuzz.py` |
| Property-based (Hypothesis) | A test that `net_margin >= 0.10 * net_revenue`; Hypothesis generates and shrinks carts | 10,000 examples | `backend/baselines/hypothesis_test.py` |
| LLM only | One strong model gets all the rules, fees and costs in one prompt and is asked to list loss-making carts | 3 attempts | `backend/baselines/llm_only.py` |

The carts the LLM-only baseline suggests are run through the oracle. Only carts the oracle confirms count as found.

## 3. Metrics and targets

| Metric | Target for MarginProof |
|---|---|
| Leaks found (of 5) | 5 of 5, including leak 5 via "what changed" |
| False reports (leaks shown as confirmed that the oracle rejects) | 0 |
| Worst-case loss vs the answer key | Within Rp1 |
| Time per leak check per channel | < 10 s |
| Model–oracle agreement on edge-case carts | N of N after repair, or every mismatch listed |
| Fixes | All leaks closed and all 3 golden carts kept, re-checked |

## 4. Scoreboard format

The same table goes in the README. Use the real numbers only.

| Method | Leaks found | Worst case exact | Minimal cart | Proves none left | Explains what changed | Time |
|---|---|---|---|---|---|---|
| Random fuzz | ?/5 | — | — | no | no | ? s |
| Hypothesis | ?/5 | — | shrunk | no | no | ? s |
| LLM only | ?/5 (oracle-checked) | — | — | no | no | ? s |
| **MarginProof** | ?/5 | ?/5 | ?/5 | within model | yes | ? s |

### Honest expectations

- Hypothesis may find the simpler leaks (1 and 3). Say so. The story is that MarginProof finds all five, gives the worst case and the minimal exploit, proves there are none left within the model, and explains what changed.
- Random fuzzing will rarely hit leaks that need a specific code pair plus a threshold.
- LLM-only answers will contain arithmetic errors. Count how many of its carts the oracle confirms.
