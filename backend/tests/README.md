# tests

| Path | What | Owner |
|---|---|---|
| `unit/` | Pipeline order, caps, rounding, who-pays, combinability, fee version switching, all in exact integer rupiah | A (B for oracle units) |
| `test_boundaries.py` | Parses imports: `oracle` ⟂ `marginproof`, in both directions | B |
| `agreement/` | Model vs oracle on edge-case carts (expects 100%, or every mismatch listed) | B |
| `demo/` | Leaks 1–4 found by verify, leak 5 found by diff only, worst case within Rp1 of the answer key, the fix keeps golden carts G1–G3 | B |
| `property/` | Hypothesis invariants (e.g. fee ≤ cap, gross ≥ 0) | A |

Never compare money with a float tolerance. The full list is in [docs/TESTING.md](../../docs/TESTING.md).
