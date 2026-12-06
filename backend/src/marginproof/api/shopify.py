"""Shopify connection routes: start OAuth, finish it, list, import, disconnect, webhooks.

Flow: web POSTs the shop domain → we return Shopify's authorize URL → the seller approves →
Shopify redirects the browser to the web page {WEB_URL}/setup/shopify/callback → that page POSTs
Shopify's params with its own workspace id → we verify and store encrypted tokens.
"""

import json
import logging
import secrets
import threading
import time
from datetime import UTC, datetime
from typing import Annotated

import httpx
from cryptography.fernet import Fernet
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from . import db
from . import shopify_client as sc
from .config import Settings
from .errors import ApiError
from .shopify_import import ShopifyImport, UnsupportedCurrency, parse_import

log = logging.getLogger("marginproof.shopify")
router = APIRouter(tags=["connections"])

CALLBACK_PATH = "/setup/shopify/callback"  # a web page; it forwards the params to finish_connect
STATE_TTL_S = 600
REFRESH_MARGIN_S = 300
MAX_WEBHOOK_BYTES = 1_000_000
REQUIRED_SCOPES = set(sc.SCOPES.split(","))
# ponytail: one lock per process; use a per-shop DB lock if we ever run several workers.
_refresh_lock = threading.Lock()


class ConnectIn(BaseModel):
    shop: str = Field(max_length=255, examples=["kopi-senja.myshopify.com"])


class ConnectOut(BaseModel):
    authorize_url: str


class CallbackIn(BaseModel):
    # Shopify's redirect query params, passed through as-is so the HMAC can be checked.
    params: dict[str, Annotated[str, Field(max_length=2048)]] = Field(max_length=20)


class ConnectionOut(BaseModel):
    platform: str
    shop: str
    scope: str
    connected_at: str


class ImportOut(BaseModel):
    source_file_id: str
    shopify_import: ShopifyImport = Field(serialization_alias="import")


def _settings(request: Request) -> Settings:
    return request.app.state.settings


def _shopify(request: Request) -> tuple[Settings, httpx.Client, Fernet]:
    s = _settings(request)
    if not s.shopify_ready:
        raise ApiError(503, "shopify_not_configured", "Shopify connection is not set up on this server.")
    return s, request.app.state.http, Fernet(s.token_encryption_key)


def _require_workspace(path: str, workspace_id: str) -> None:
    with db.connect(path) as conn:
        if not conn.execute("SELECT 1 FROM workspace WHERE id = ?", (workspace_id,)).fetchone():
            raise ApiError(404, "workspace_not_found", "No workspace with this id.")


@router.post("/workspaces/{workspace_id}/connections/shopify")
def start_connect(workspace_id: str, body: ConnectIn, request: Request) -> ConnectOut:
    s, _, _ = _shopify(request)
    _require_workspace(s.database_path, workspace_id)
    try:
        shop = sc.normalize_shop(body.shop)
    except ValueError as e:
        raise ApiError(422, "invalid_shop", str(e)) from None
    state, now = secrets.token_urlsafe(32), int(time.time())
    with db.connect(s.database_path) as conn:
        conn.execute("DELETE FROM oauth_state WHERE created_at < ?", (now - STATE_TTL_S,))
        conn.execute("INSERT INTO oauth_state VALUES (?, ?, ?, ?)", (state, workspace_id, shop, now))
    redirect_uri = f"{s.web_url}{CALLBACK_PATH}"
    return ConnectOut(authorize_url=sc.authorize_url(shop, s.shopify_client_id, redirect_uri, state))


@router.post("/workspaces/{workspace_id}/connections/shopify/callback")
def finish_connect(workspace_id: str, body: CallbackIn, request: Request) -> ConnectionOut:
    """Called by the web callback page with Shopify's redirect params and the browser's own workspace id.

    Redeeming the code only for the workspace that started the flow stops OAuth CSRF: a victim who
    follows an attacker's approval link can't post the attacker's workspace id, so the code is refused.
    """
    s, http, _ = _shopify(request)
    _require_workspace(s.database_path, workspace_id)
    params = body.params
    try:
        shop = sc.normalize_shop(params.get("shop", ""))
    except ValueError as e:
        raise ApiError(422, "invalid_shop", str(e)) from None
    if not sc.oauth_hmac_valid(params, s.shopify_client_secret):
        log.warning("shopify callback with bad signature shop=%s", shop)
        raise ApiError(400, "bad_signature", "This approval didn't come from Shopify. Start again.")

    now, state = int(time.time()), params.get("state", "")
    with db.connect(s.database_path) as conn:
        row = conn.execute(
            "SELECT workspace_id, shop, created_at FROM oauth_state WHERE state = ?", (state,)
        ).fetchone()
        conn.execute("DELETE FROM oauth_state WHERE state = ?", (state,))  # single use, even when refused
    if (
        not row
        or row["workspace_id"] != workspace_id
        or row["shop"] != shop
        or now - row["created_at"] > STATE_TTL_S
        or not params.get("code")
    ):
        log.warning("shopify callback with unknown, expired or foreign state shop=%s", shop)
        raise ApiError(
            400, "bad_state", "This approval link expired or belongs to another session. Start again."
        )

    try:
        tokens = sc.exchange_code(
            http, shop, s.shopify_client_id, s.shopify_client_secret, params["code"], now
        )
    except sc.ShopifyError as e:
        log.warning("shopify token exchange failed shop=%s", shop)
        raise ApiError(502, "shopify_error", str(e)) from None
    if not REQUIRED_SCOPES <= set(tokens.scope.split(",")):
        raise ApiError(403, "missing_scope", f"MarginProof needs {sc.SCOPES} access. Approve all of it.")

    connected_at = datetime.now(UTC).isoformat(timespec="seconds")
    _save_tokens(s, workspace_id, shop, tokens, connected_at=connected_at)
    log.info("shopify connected shop=%s", shop)  # never the workspace id: it is the access key
    return ConnectionOut(platform="shopify", shop=shop, scope=tokens.scope, connected_at=connected_at)


def _save_tokens(
    s: Settings, workspace_id: str, shop: str, t: sc.Tokens, connected_at: str | None = None
) -> None:
    f = Fernet(s.token_encryption_key)
    access = f.encrypt(t.access_token.encode()).decode()
    refresh = f.encrypt(t.refresh_token.encode()).decode() if t.refresh_token else None
    with db.connect(s.database_path) as conn:
        if connected_at:
            conn.execute(
                "INSERT OR REPLACE INTO shopify_connection VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    workspace_id,
                    shop,
                    t.scope,
                    access,
                    t.access_expires_at,
                    refresh,
                    t.refresh_expires_at,
                    connected_at,
                ),
            )
        else:
            conn.execute(
                "UPDATE shopify_connection SET scope = ?, access_token = ?, access_expires_at = ?,"
                " refresh_token = ?, refresh_expires_at = ? WHERE workspace_id = ?",
                (t.scope, access, t.access_expires_at, refresh, t.refresh_expires_at, workspace_id),
            )


def _access_token(s: Settings, http: httpx.Client, f: Fernet, workspace_id: str) -> tuple[str, str]:
    """A usable access token, refreshing it first when it expires within five minutes."""
    with _refresh_lock:
        with db.connect(s.database_path) as conn:
            row = conn.execute(
                "SELECT * FROM shopify_connection WHERE workspace_id = ?", (workspace_id,)
            ).fetchone()
        if not row:
            raise ApiError(404, "not_connected", "This workspace has no Shopify store connected.")
        now = int(time.time())
        expires = row["access_expires_at"]
        if expires is None or now < expires - REFRESH_MARGIN_S:
            return row["shop"], f.decrypt(row["access_token"]).decode()
        if not row["refresh_token"] or (row["refresh_expires_at"] or 0) <= now:
            raise sc.ShopifyAuthError("The Shopify connection expired. Connect the store again.")
        refresh = f.decrypt(row["refresh_token"]).decode()
        tokens = sc.refresh_tokens(
            http, row["shop"], s.shopify_client_id, s.shopify_client_secret, refresh, now
        )
        _save_tokens(s, workspace_id, row["shop"], tokens)
        return row["shop"], tokens.access_token


def _forget(path: str, *, workspace_id: str | None = None, shop: str | None = None) -> None:
    with db.connect(path) as conn:
        if workspace_id:
            conn.execute("DELETE FROM shopify_connection WHERE workspace_id = ?", (workspace_id,))
        if shop:
            conn.execute("DELETE FROM shopify_connection WHERE shop = ?", (shop,))
            conn.execute("DELETE FROM oauth_state WHERE shop = ?", (shop,))


@router.get("/workspaces/{workspace_id}/connections")
def list_connections(workspace_id: str, request: Request) -> list[ConnectionOut]:
    s = _settings(request)
    _require_workspace(s.database_path, workspace_id)
    with db.connect(s.database_path) as conn:
        rows = conn.execute(
            "SELECT shop, scope, connected_at FROM shopify_connection WHERE workspace_id = ?", (workspace_id,)
        ).fetchall()
    return [ConnectionOut(platform="shopify", **dict(r)) for r in rows]


@router.post("/workspaces/{workspace_id}/connections/shopify/import")
def import_catalogue(workspace_id: str, request: Request) -> ImportOut:
    """Reads products (price, cost per item) and discounts. Never writes to the store.

    ponytail: synchronous; about one second per 100 variants. Move behind a run_id if stores get big.
    """
    s, http, f = _shopify(request)
    _require_workspace(s.database_path, workspace_id)
    try:
        shop, token = _access_token(s, http, f, workspace_id)
        currency, variants, discounts = sc.fetch_catalogue(http, shop, token)
    except sc.ShopifyAuthError as e:
        _forget(s.database_path, workspace_id=workspace_id)
        raise ApiError(409, "shopify_reconnect_required", str(e)) from None
    except sc.ShopifyError as e:
        raise ApiError(502, "shopify_unavailable", str(e)) from None
    try:
        result = parse_import(shop, currency, variants, discounts)
    except UnsupportedCurrency:
        raise ApiError(
            422,
            "unsupported_currency",
            f"This store sells in {currency}. MarginProof works in Indonesian rupiah (IDR) only.",
        ) from None

    source_id = secrets.token_urlsafe(16)
    with db.connect(s.database_path) as conn:
        conn.execute(
            "INSERT INTO source_file VALUES (?, ?, ?, ?, ?)",
            (source_id, workspace_id, f"Shopify · {shop}", "shopify_import", result.model_dump_json()),
        )
    log.info(
        "shopify import shop=%s variants=%d discounts=%d skipped=%d",
        shop,
        len(result.variants),
        len(result.discounts),
        len(result.skipped),
    )
    return ImportOut(source_file_id=source_id, shopify_import=result)


@router.delete("/workspaces/{workspace_id}/connections/shopify", status_code=204)
def disconnect(workspace_id: str, request: Request) -> Response:
    """Deletes our tokens. The seller can also uninstall the app in Shopify admin, which tells us via webhook."""
    s = _settings(request)
    _require_workspace(s.database_path, workspace_id)
    _forget(s.database_path, workspace_id=workspace_id)
    return Response(status_code=204)


@router.post("/webhooks/shopify", include_in_schema=False)
async def webhook(request: Request) -> Response:
    """app/uninstalled and the mandatory privacy topics. We hold no customer data, so only shop data is erased."""
    s = _settings(request)
    if not s.shopify_ready:
        raise ApiError(503, "shopify_not_configured", "Shopify connection is not set up on this server.")
    if int(request.headers.get("content-length") or 0) > MAX_WEBHOOK_BYTES:
        raise ApiError(413, "payload_too_large", "Webhook body is too large.")
    body = await request.body()
    if len(body) > MAX_WEBHOOK_BYTES:
        raise ApiError(413, "payload_too_large", "Webhook body is too large.")
    if not sc.webhook_hmac_valid(body, request.headers.get("X-Shopify-Hmac-Sha256"), s.shopify_client_secret):
        raise ApiError(401, "bad_signature", "Webhook signature does not match.")

    topic = request.headers.get("X-Shopify-Topic", "")
    if topic in ("app/uninstalled", "shop/redact"):
        payload = json.loads(body)
        # Domain comes from the signed body, not from the unsigned headers.
        domain = payload.get("myshopify_domain") or payload.get("shop_domain") or ""
        try:
            shop = sc.normalize_shop(domain)
        except ValueError:
            raise ApiError(422, "invalid_shop", "Webhook body has no myshopify.com domain.") from None
        _forget(s.database_path, shop=shop)
        log.info("shopify %s shop=%s: tokens deleted", topic, shop)
    return Response(status_code=200)
