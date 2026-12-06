# oracle

**Lane B.** This is the sandbox checkout and settlement service. It has the final word on what a cart really costs.

It is **independent by design** ([ADR 0002](../../../docs/adr/0002-independent-oracle.md)):

- written as plain step-by-step Python, from the rule text in `docs/` and `data/`;
- never imports `marginproof`, which `backend/tests/test_boundaries.py` enforces;
- has its own copy of fee tables and stacking rules, taken from the sources and not from `marginproof.core.library`.

## Owns

- `app.py`: a FastAPI sub-app, mounted at `/oracle`.
  - `POST /checkout/quote`: applies Shopify-style discounts.
  - `POST /settlement/estimate`: computes Shopee and TikTok Shop seller payout.
- Each response includes a line-by-line `trace`, so discrepancies can be read.

## Rule for teammates

If the oracle and the solver disagree, **do not** change one to match the other's code. Go back to the source text, decide which one is wrong, and record the result.
