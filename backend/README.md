# backend

This folder holds the Python 3.11 backend: a FastAPI API, the CP-SAT solver, the AI layer, and an **independent** checkout oracle. It is deployed as one Render service, with the oracle mounted at `/oracle`.

## Layout

```
backend/
├── src/
│   ├── marginproof/      the product
│   │   ├── core/         Pydantic model + calculation order          (Lane A)
│   │   │   └── library/  platform rules, one module per platform     (Lane A)
│   │   ├── solver/       CP-SAT build, SKU classes, six queries      (Lane A)
│   │   ├── verify/       edge-case carts, agreement, evidence        (Lane B)
│   │   ├── ai/           translate, repair, explain                  (Lane C)
│   │   └── api/          FastAPI routes, SQLite, demo seeding        (Lane C)
│   └── oracle/           sandbox checkout and settlement             (Lane B)
├── baselines/            random fuzz, Hypothesis, LLM-only           (Lane B)
└── tests/                unit, boundary, agreement, demo, property
```

## Import rules

```
core (+ core.library) ◄── solver ◄── verify ◄── api
  ▲                                         │
  └──────────────── ai ◄────────────────────┘
oracle  ⟂  marginproof      (neither imports the other, enforced by tests/test_boundaries.py)
```

The full table is in [docs/ARCHITECTURE.md §2](../docs/ARCHITECTURE.md#2-module-boundaries).

## Conventions

- Money is `int` rupiah, and field names end in `_rp`. Percent is an integer. Rounding is always stated.
- Every query takes a time limit (10 s by default). A query that runs out of time reports "not proven", never a guess.
- Config comes from env vars: `ANTHROPIC_API_KEY`, `DATABASE_URL` (defaults to a local SQLite file) and `CORS_ORIGINS`.
- Tooling (planned): `uv` for environments, `pytest`, `ruff`.
