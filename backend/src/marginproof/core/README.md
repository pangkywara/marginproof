# marginproof.core

**Lane A.** This package is the single typed commerce model. Everything else reads it.

## Owns

- `model.py`: Pydantic v2 elements: `SkuClass`, `Channel`, `Discount`, `Fee`, `Rebate`, `ShippingRule`, `Invariant`, `GoldenCart`, `Source`.
- `pipeline.py`: the ten-step calculation order, stored per channel. It describes the order and is not the oracle.
- `money.py`: rupiah helpers (explicit floor and round, basis points).

## Contract

- Money is `int`, and field names end in `_rp`. Percent is `int` (pct or bp). Each element has a `source`.
- JSON Schema is generated from the models. It is used for LLM structured output and for the web app's types.
- **Frozen at Sat 12:00.** After that, changes go through a PR that every lane reviews.

## Must not import

`solver`, `ai`, `api`, `verify`, `oracle`.

Spec: [docs/ARCHITECTURE.md §3](../../../../docs/ARCHITECTURE.md#3-commerce-logic-model).
