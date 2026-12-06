"""Shopify OAuth signatures, token exchange/refresh and throttled GraphQL, with no network."""

import base64
import hashlib
import hmac
import json
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from marginproof.api import shopify_client as sc

# Shopify's documented OAuth example (secret "hush").
DOC_PARAMS = {
    "code": "0907a61c0c8d55e99db179b68161bc00",
    "shop": "some-shop.myshopify.com",
    "state": "0.6784241404160823",
    "timestamp": "1337178173",
    "hmac": "700e2dadb827fcc8609e9d5ce208b2e9cdaab9df07390d2cbca10d7c328fc4bf",
}


def test_oauth_hmac_matches_shopify_documented_example():
    assert sc.oauth_hmac_valid(DOC_PARAMS, "hush")


@pytest.mark.parametrize("field", ["code", "shop", "state", "timestamp"])
def test_oauth_hmac_rejects_any_tampered_param(field):
    assert not sc.oauth_hmac_valid({**DOC_PARAMS, field: DOC_PARAMS[field] + "x"}, "hush")


def test_oauth_hmac_rejects_missing_hmac_and_wrong_secret():
    assert not sc.oauth_hmac_valid({k: v for k, v in DOC_PARAMS.items() if k != "hmac"}, "hush")
    assert not sc.oauth_hmac_valid(DOC_PARAMS, "not-hush")


def test_webhook_hmac_is_base64_over_raw_body():
    body = b'{"id":1}'
    good = base64.b64encode(hmac.new(b"s3cret", body, hashlib.sha256).digest()).decode()
    assert sc.webhook_hmac_valid(body, good, "s3cret")
    assert not sc.webhook_hmac_valid(body + b" ", good, "s3cret")
    assert not sc.webhook_hmac_valid(body, None, "s3cret")


@pytest.mark.parametrize("shop", ["kopi-senja.myshopify.com", "KOPI-Senja.myshopify.com", "a1.myshopify.com"])
def test_normalize_shop_accepts_myshopify_domains(shop):
    assert sc.normalize_shop(shop) == shop.lower()


@pytest.mark.parametrize(
    "shop",
    [
        "evil.com",
        "kopi.myshopify.com.evil.com",
        "-kopi.myshopify.com",
        "kopi.myshopify.com/",
        "https://kopi.myshopify.com",
        "kopi senja.myshopify.com",
        "",
    ],
)
def test_normalize_shop_rejects_anything_else(shop):
    with pytest.raises(ValueError):
        sc.normalize_shop(shop)


def test_authorize_url_requests_read_only_scopes():
    url = sc.authorize_url("kopi.myshopify.com", "cid", "https://api.example.com/cb", "nonce")
    parts = urlsplit(url)
    q = parse_qs(parts.query)
    assert (parts.scheme, parts.netloc, parts.path) == (
        "https",
        "kopi.myshopify.com",
        "/admin/oauth/authorize",
    )
    assert q == {
        "client_id": ["cid"],
        "scope": ["read_products,read_discounts"],
        "redirect_uri": ["https://api.example.com/cb"],
        "state": ["nonce"],
    }


TOKEN_RESPONSE = {
    "access_token": "shpat_new",
    "scope": "read_products,read_discounts",
    "expires_in": 3600,
    "refresh_token": "shprt_new",
    "refresh_token_expires_in": 7776000,
}


def _client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_exchange_code_requests_an_expiring_offline_token():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["body"] = parse_qs(request.content.decode())
        return httpx.Response(200, json=TOKEN_RESPONSE)

    tokens = sc.exchange_code(_client(handler), "kopi.myshopify.com", "cid", "sec", "the-code", now=1000)
    assert seen["url"] == "https://kopi.myshopify.com/admin/oauth/access_token"
    assert seen["body"] == {
        "client_id": ["cid"],
        "client_secret": ["sec"],
        "code": ["the-code"],
        "expiring": ["1"],
    }
    assert tokens == sc.Tokens("shpat_new", "read_products,read_discounts", 4600, "shprt_new", 7777000)


def test_refresh_uses_refresh_token_grant():
    seen = {}

    def handler(request):
        seen["body"] = parse_qs(request.content.decode())
        return httpx.Response(200, json=TOKEN_RESPONSE)

    sc.refresh_tokens(_client(handler), "kopi.myshopify.com", "cid", "sec", "shprt_old", now=0)
    assert seen["body"]["grant_type"] == ["refresh_token"]
    assert seen["body"]["refresh_token"] == ["shprt_old"]


def test_rejected_refresh_means_reconnect():
    handler = lambda request: httpx.Response(401, json={"error": "invalid_request"})
    with pytest.raises(sc.ShopifyAuthError):
        sc.refresh_tokens(_client(handler), "kopi.myshopify.com", "cid", "sec", "shprt_old", now=0)


def test_graphql_waits_and_retries_when_throttled():
    calls, sleeps = [], []
    throttled = {
        "errors": [{"message": "Throttled", "extensions": {"code": "THROTTLED"}}],
        "extensions": {
            "cost": {
                "requestedQueryCost": 300,
                "throttleStatus": {"maximumAvailable": 1000, "currentlyAvailable": 100, "restoreRate": 100},
            }
        },
    }

    def handler(request):
        calls.append(request.headers["X-Shopify-Access-Token"])
        assert request.url.path == f"/admin/api/{sc.API_VERSION}/graphql.json"
        if len(calls) == 1:
            return httpx.Response(200, json=throttled)
        return httpx.Response(200, text='{"data": {"x": 0.2}}', headers={"content-type": "application/json"})

    data = sc.graphql(_client(handler), "kopi.myshopify.com", "tok", "{x}", sleep=sleeps.append)
    assert len(calls) == 2 and sleeps == [2]  # (300 - 100) / 100 points per second
    assert str(data["x"]) == "0.2" and not isinstance(data["x"], float)


def test_graphql_401_is_an_auth_error():
    handler = lambda request: httpx.Response(401, json={"errors": "Invalid API key or access token"})
    with pytest.raises(sc.ShopifyAuthError):
        sc.graphql(_client(handler), "kopi.myshopify.com", "tok", "{x}", sleep=lambda s: None)


def test_graphql_errors_other_than_throttle_raise():
    body = {"errors": [{"message": "Field 'x' doesn't exist"}]}
    handler = lambda request: httpx.Response(200, json=body)
    with pytest.raises(sc.ShopifyError):
        sc.graphql(_client(handler), "kopi.myshopify.com", "tok", "{x}", sleep=lambda s: None)


def test_fetch_catalogue_follows_every_page():
    def page(key, nodes, cursor):
        return {
            "data": {
                key: {"nodes": nodes, "pageInfo": {"hasNextPage": cursor is not None, "endCursor": cursor}}
            }
        }

    def handler(request):
        body = json.loads(request.content)
        q, after = body["query"], body["variables"].get("after")
        if "shop {" in q:
            return httpx.Response(200, json={"data": {"shop": {"currencyCode": "IDR"}}})
        if "discountNodes" in q:
            return httpx.Response(200, json=page("discountNodes", [{"id": "d1"}], None))
        return httpx.Response(
            200, json=page("productVariants", [{"id": after or "v1"}], None if after else "c1")
        )

    currency, variants, discounts = sc.fetch_catalogue(_client(handler), "kopi.myshopify.com", "tok")
    assert currency == "IDR"
    assert [v["id"] for v in variants] == ["v1", "c1"]
    assert [d["id"] for d in discounts] == ["d1"]
