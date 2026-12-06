# marginproof.api

**Lane C.** This package holds the FastAPI app, persistence and demo seeding.

## Owns

- `main.py`: the routes in [docs/ARCHITECTURE.md §7](../../../../docs/ARCHITECTURE.md#7-api). It mounts the oracle app at `/oracle`.
- `db.py`: SQLite tables from [§8](../../../../docs/ARCHITECTURE.md#8-data-model-sqlite).
- `seed.py`: loads `data/demo_kopi_senja/` on startup, because the free-tier disk is temporary.
- Parsing of uploads: Shopify-style JSON and the SKU CSV.

## Contract

- Money fields end in `_rp` and are integers.
- Errors are `{"error": {"code", "message", "details"}}`.
- Long runs return a `run_id`, which the client polls.
- The OpenAPI schema is the source of the web app's types.
- Uploads are size-capped and validated at this boundary.

## Must not import

`oracle` internals. It only mounts the oracle's ASGI app.


## Run locally and Shopify connection

See [docs/CONNECTIONS.md](../../../../docs/CONNECTIONS.md).
