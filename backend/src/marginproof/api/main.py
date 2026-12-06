"""FastAPI app. Run from backend/: `PYTHONPATH=src uv run uvicorn --factory marginproof.api.main:app_from_env`."""

import logging
import secrets
from datetime import UTC, datetime

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import db, errors, shopify
from .config import Settings, load_settings


class WorkspaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class WorkspaceOut(BaseModel):
    id: str
    name: str
    created_at: str


def create_app(settings: Settings, http: httpx.Client | None = None) -> FastAPI:
    db.init(settings.database_path)
    app = FastAPI(title="MarginProof API", version="0.1.0")
    app.state.settings = settings
    app.state.http = http or httpx.Client()
    errors.install(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.post("/workspaces", status_code=201)
    def create_workspace(body: WorkspaceIn) -> WorkspaceOut:
        # ponytail: the unguessable id is the only access check; add accounts before real sellers.
        ws = WorkspaceOut(
            id=secrets.token_urlsafe(16),
            name=body.name,
            created_at=datetime.now(UTC).isoformat(timespec="seconds"),
        )
        with db.connect(settings.database_path) as conn:
            conn.execute("INSERT INTO workspace VALUES (?, ?, ?)", (ws.id, ws.name, ws.created_at))
        return ws

    app.include_router(shopify.router)
    return app


def app_from_env() -> FastAPI:
    """Entry point: `uvicorn --factory marginproof.api.main:app_from_env`. Importing this module has no side effects."""
    logging.basicConfig(level=logging.INFO)
    return create_app(load_settings())
