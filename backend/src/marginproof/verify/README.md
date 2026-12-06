# marginproof.verify

**Lane B.** This package turns solver results into evidence.

## Owns

- `boundary.py`: the edge-case cart generator. It makes carts just under and just over every threshold and cap trigger, one for each tier and zone, and one for each combinable code pair.
- `oracle_client.py`: calls `/oracle/*` over its HTTP contract only.
- `agreement.py`: runs the model and the oracle on the same carts, compares within Rp1, and records each match.
- `evidence.py`: the report: coverage, agreement, findings, the claim and its assumptions, as Markdown, JSON or PDF.

## Contract

- A finding becomes `confirmed` only when the oracle matches it. Otherwise it is a `discrepancy` and goes to repair.
- The claim text is one of the exact phrases in `DESIGN.md` under "Claim language".

## Must not import

`oracle` (it talks to the oracle over HTTP only), `api`.

Spec: [docs/ARCHITECTURE.md §5](../../../../docs/ARCHITECTURE.md#5-checkout-oracle-and-verification).
