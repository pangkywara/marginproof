"""The Shopify connection flow end to end, with Shopify replaced by a mock transport."""

import base64
import hashlib
import hmac
import json
import sqlite3
from decimal import Decimal
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from marginproof.api.config import Settings
from marginproof.api.main import create_app

SECRET = "test-secret"
SHOP = "kopi-senja.myshopify.com"


def sign(params: dict) -> dict:
    message = "&".join(f"{k}={v}" for k, v in sorted(params.items()))
    return {**params, "hmac": hmac.new(SECRET.encode(), message.encode(), hashlib.sha256).hexdigest()}


class FakeShopify:
    """Answers the token endpoint and the GraphQL catalogue queries."""

    def __init__(self):
        self.token_calls: list[dict] = []
        self.graphql_tokens: list[str] = []
        self.reject_graphql = False
        self.currency = "IDR"

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.url.host == SHOP
        if request.url.path == "/admin/oauth/access_token":
            form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
            self.token_calls.append(form)
            n = len(self.token_calls)
            return httpx.Response(
                200,
                json={
                    "access_token": f"shpat_{n}",
                    "scope": "read_products,read_discounts",
                    "expires_in": 3600,
                    "refresh_token": f"shprt_{n}",
                    "refresh_token_expires_in": 7776000,
                },
            )
        self.graphql_tokens.append(request.headers["X-Shopify-Access-Token"])
        if self.reject_graphql:
            return httpx.Response(401, json={"errors": "[API] Invalid API key or access token"})
        query = json.loads(request.content)["query"]
        if "shop {" in query:
            data = {"shop": {"currencyCode": self.currency}}
        elif "discountNodes" in query:
            data = {
                "discountNodes": {"nodes": [DISCOUNT], "pageInfo": {"hasNextPage": False, "endCursor": None}}
            }
        else:
            data = {
                "productVariants": {"nodes": [VARIANT], "pageInfo": {"hasNextPage": False, "endCursor": None}}
            }
        return httpx.Response(200, json={"data": data})


VARIANT = {
    "id": "gid://shopify/ProductVariant/1",
    "title": "250 ml",
    "sku": "CB-250",
    "price": "35000.00",
    "compareAtPrice": None,
    "product": {"id": "gid://shopify/Product/9", "title": "Cold brew", "status": "ACTIVE"},
    "inventoryItem": {"unitCost": {"amount": "21000.0", "currencyCode": "IDR"}},
}
DISCOUNT = {
    "id": "gid://shopify/DiscountCodeNode/1",
    "discount": {
        "__typename": "DiscountCodeBasic",
        "title": "SENJA20",
        "status": "ACTIVE",
        "startsAt": "2026-12-01T00:00:00Z",
        "endsAt": None,
        "discountClasses": ["PRODUCT"],
        "combinesWith": {"productDiscounts": False, "orderDiscounts": True, "shippingDiscounts": True},
        "usageLimit": None,
        "codes": {"nodes": [{"code": "SENJA20"}]},
        "minimumRequirement": None,
        "customerGets": {
            "value": {"__typename": "DiscountPercentage", "percentage": 0.2},
            "items": {"__typename": "AllDiscountItems"},
        },
    },
}


@pytest.fixture
def env(tmp_path):
    fake = FakeShopify()
    settings = Settings(
        database_path=str(tmp_path / "test.db"),
        web_url="https://app.example.com",
        cors_origins=["https://app.example.com"],
        shopify_client_id="cid",
        shopify_client_secret=SECRET,
        token_encryption_key=Fernet.generate_key().decode(),
    )
    app = create_app(settings, http=httpx.Client(transport=httpx.MockTransport(fake)))
    client = TestClient(app, follow_redirects=False)
    workspace = client.post("/workspaces", json={"name": "Kopi Senja"}).json()["id"]
    return client, fake, settings, workspace


def start(client, workspace, shop=SHOP):
    r = client.post(f"/workspaces/{workspace}/connections/shopify", json={"shop": shop})
    assert r.status_code == 200, r.text
    return parse_qs(urlsplit(r.json()["authorize_url"]).query)["state"][0]


def callback(client, workspace, state, shop=SHOP, tamper=None):
    params = sign({"code": "abc", "shop": shop, "state": state, "timestamp": "1765000000"})
    params.update(tamper or {})
    return client.post(f"/workspaces/{workspace}/connections/shopify/callback", json={"params": params})


def connect(client, workspace):
    r = callback(client, workspace, start(client, workspace))
    assert r.status_code == 200, r.text
    assert r.json()["shop"] == SHOP


def test_start_returns_shopify_authorize_url_with_read_only_scopes(env):
    client, _, _, workspace = env
    r = client.post(f"/workspaces/{workspace}/connections/shopify", json={"shop": "Kopi-Senja.myshopify.com"})
    url = urlsplit(r.json()["authorize_url"])
    q = parse_qs(url.query)
    assert url.netloc == SHOP
    assert q["scope"] == ["read_products,read_discounts"]
    assert q["redirect_uri"] == ["https://app.example.com/setup/shopify/callback"]
    assert len(q["state"][0]) >= 32


def test_start_rejects_non_shopify_domain_with_standard_error(env):
    client, _, _, workspace = env
    r = client.post(f"/workspaces/{workspace}/connections/shopify", json={"shop": "evil.com"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_shop"


def test_unknown_workspace_is_404(env):
    client, *_ = env
    r = client.post("/workspaces/nope/connections/shopify", json={"shop": SHOP})
    assert r.status_code == 404 and r.json()["error"]["code"] == "workspace_not_found"


def test_callback_connects_and_stores_tokens_encrypted(env):
    client, fake, settings, workspace = env
    connect(client, workspace)
    assert fake.token_calls[0]["expiring"] == "1"
    raw = sqlite3.connect(settings.database_path).execute("select * from shopify_connection").fetchall()
    assert raw and "shpat_1" not in repr(raw) and "shprt_1" not in repr(raw)
    listed = client.get(f"/workspaces/{workspace}/connections").json()
    assert listed == [
        {
            "platform": "shopify",
            "shop": SHOP,
            "scope": "read_products,read_discounts",
            "connected_at": listed[0]["connected_at"],
        }
    ]


def test_callback_with_bad_signature_is_refused(env):
    client, fake, _, workspace = env
    r = callback(client, workspace, start(client, workspace), tamper={"code": "tampered"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_signature"
    assert fake.token_calls == []


def test_callback_state_is_single_use_and_bound_to_the_shop(env):
    client, fake, _, workspace = env
    state = start(client, workspace)
    other = callback(client, workspace, state, shop="other-shop.myshopify.com")
    assert other.json()["error"]["code"] == "bad_state"
    state = start(client, workspace)
    assert callback(client, workspace, state).status_code == 200
    assert callback(client, workspace, state).json()["error"]["code"] == "bad_state"
    assert len(fake.token_calls) == 1


def test_callback_with_unknown_state_is_refused(env):
    client, fake, _, workspace = env
    assert callback(client, workspace, "forged").json()["error"]["code"] == "bad_state"
    assert fake.token_calls == []


def test_attacker_started_flow_cannot_be_redeemed_into_their_workspace_by_the_victim(env):
    """OAuth CSRF: the attacker starts for their own workspace and sends the approval link to a store owner.
    The owner's browser posts its own workspace id, so the code is refused and nothing is linked anywhere."""
    client, fake, _, attacker = env
    victim = client.post("/workspaces", json={"name": "Victim"}).json()["id"]
    state = start(client, attacker)
    r = callback(client, victim, state)
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_state"
    assert fake.token_calls == []
    # the state is burned, so the attacker can't replay it either
    assert callback(client, attacker, state).json()["error"]["code"] == "bad_state"
    assert client.get(f"/workspaces/{attacker}/connections").json() == []


def test_import_returns_rupiah_and_saves_a_source_file(env):
    client, fake, settings, workspace = env
    connect(client, workspace)
    r = client.post(f"/workspaces/{workspace}/connections/shopify/import")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["import"]["variants"][0]["price_rp"] == 35000
    assert body["import"]["variants"][0]["hpp_rp"] == 21000
    assert body["import"]["discounts"][0]["percent_bp"] == 2000
    assert fake.graphql_tokens == ["shpat_1"] * 3
    saved = (
        sqlite3.connect(settings.database_path)
        .execute("select kind, text from source_file where id = ?", (body["source_file_id"],))
        .fetchone()
    )
    assert saved[0] == "shopify_import"
    assert json.loads(saved[1], parse_float=Decimal)["variants"][0]["price_rp"] == 35000


def test_import_refreshes_an_expired_token_first(env):
    client, fake, settings, workspace = env
    connect(client, workspace)
    db = sqlite3.connect(settings.database_path)
    db.execute("update shopify_connection set access_expires_at = 0")
    db.commit()
    assert client.post(f"/workspaces/{workspace}/connections/shopify/import").status_code == 200
    assert fake.token_calls[1]["grant_type"] == "refresh_token"
    assert fake.token_calls[1]["refresh_token"] == "shprt_1"
    assert set(fake.graphql_tokens) == {"shpat_2"}


def test_import_with_revoked_token_asks_to_reconnect(env):
    client, fake, _, workspace = env
    connect(client, workspace)
    fake.reject_graphql = True
    r = client.post(f"/workspaces/{workspace}/connections/shopify/import")
    assert r.status_code == 409 and r.json()["error"]["code"] == "shopify_reconnect_required"
    assert client.get(f"/workspaces/{workspace}/connections").json() == []


def test_import_refuses_non_rupiah_store(env):
    client, fake, _, workspace = env
    connect(client, workspace)
    fake.currency = "USD"
    r = client.post(f"/workspaces/{workspace}/connections/shopify/import")
    assert r.status_code == 422 and r.json()["error"]["code"] == "unsupported_currency"


def test_import_without_connection_is_404(env):
    client, _, _, workspace = env
    r = client.post(f"/workspaces/{workspace}/connections/shopify/import")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_connected"


def test_disconnect_removes_tokens(env):
    client, _, _, workspace = env
    connect(client, workspace)
    assert client.delete(f"/workspaces/{workspace}/connections/shopify").status_code == 204
    assert client.get(f"/workspaces/{workspace}/connections").json() == []


def webhook(client, topic, payload, secret=SECRET):
    body = json.dumps(payload).encode()
    sig = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    headers = {"X-Shopify-Topic": topic, "X-Shopify-Hmac-Sha256": sig, "X-Shopify-Shop-Domain": SHOP}
    return client.post("/webhooks/shopify", content=body, headers=headers)


def test_uninstall_webhook_forgets_the_shop(env):
    client, _, _, workspace = env
    connect(client, workspace)
    assert (
        webhook(client, "app/uninstalled", {"myshopify_domain": SHOP, "domain": "kopisenja.id"}).status_code
        == 200
    )
    assert client.get(f"/workspaces/{workspace}/connections").json() == []


def test_shop_redact_webhook_forgets_the_shop(env):
    client, _, _, workspace = env
    connect(client, workspace)
    assert webhook(client, "shop/redact", {"shop_domain": SHOP}).status_code == 200
    assert client.get(f"/workspaces/{workspace}/connections").json() == []


def test_customer_webhooks_are_acknowledged(env):
    client, *_ = env
    assert webhook(client, "customers/data_request", {"shop_domain": SHOP}).status_code == 200
    assert webhook(client, "customers/redact", {"shop_domain": SHOP}).status_code == 200


def test_webhook_with_bad_signature_is_401(env):
    client, _, _, workspace = env
    connect(client, workspace)
    assert (
        webhook(
            client, "app/uninstalled", {"myshopify_domain": SHOP, "domain": "kopisenja.id"}, secret="wrong"
        ).status_code
        == 401
    )
    assert len(client.get(f"/workspaces/{workspace}/connections").json()) == 1


def test_shopify_routes_say_not_configured_when_env_is_missing(tmp_path):
    settings = Settings(
        database_path=str(tmp_path / "t.db"),
        web_url="https://app.example.com",
        cors_origins=[],
        shopify_client_id=None,
        shopify_client_secret=None,
        token_encryption_key=None,
    )
    client = TestClient(create_app(settings))
    workspace = client.post("/workspaces", json={"name": "x"}).json()["id"]
    r = client.post(f"/workspaces/{workspace}/connections/shopify", json={"shop": SHOP})
    assert r.status_code == 503 and r.json()["error"]["code"] == "shopify_not_configured"
    assert client.get("/health").json() == {"status": "ok"}
