# marginproof.solver

**Lane A.** This package turns the model into a CP-SAT program and runs the six queries.

## Owns

- `build.py`: model → CP-SAT variables and constraints, one model per channel.
- `classes.py`: SKU equivalence classes and Qmax bounds.
- `queries.py`:
  - `leak`
  - `worst_case`
  - `minimal_exploit`
  - `safe_price` (with a monotonicity check)
  - `diff`
  - `fix_cegis`
  - campaign exposure

## Contract

- Every query takes a time limit. The result has a status: `found`, `none_within_model` or `not_proven_in_time`. It also carries the cart (expanded to real SKUs), the waterfall in `_rp`, and the solver statistics.
- The solver never calls the oracle. `verify` does that.

## Must not import

`ai`, `api`, `oracle`.

Spec: [docs/ARCHITECTURE.md §4](../../../../docs/ARCHITECTURE.md#4-solver).
