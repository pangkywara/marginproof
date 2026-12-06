# baselines

**Lane B.** These are the three alternatives MarginProof is scored against. Each one is scored against the oracle answer key.

| File | Baseline | Budget |
|---|---|---|
| `random_fuzz.py` | Random valid carts and code combinations sent to the oracle | 10,000 carts |
| `hypothesis_test.py` | Hypothesis checks `net_margin >= 0.10 * net_revenue` and shrinks failing carts | 10,000 examples |
| `llm_only.py` | One prompt with all rules, fees and costs; its suggested carts are checked by the oracle | 3 attempts |
| `scoreboard.py` | Runs all three plus MarginProof and writes the table | — |

Report every result, including any where a baseline wins. Format: [docs/TESTING.md §4](../../docs/TESTING.md#4-scoreboard-format).
