"""Shopify OAuth (authorization code grant, expiring offline tokens) and the GraphQL Admin API.

Read-only by design: we ask for `read_products,read_discounts` only. No orders, so no buyer
personal data and no Protected Customer Data review.
Docs: shopify.dev/docs/apps/build/authentication-authorization (checked 2026-12-06, API 2026-10).
"""

import base64
import hashlib
import hmac
import json
import logging
import math
import re
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from decimal import Decimal
from urllib.parse import urlencode

import httpx

log = logging.getLogger("marginproof.shopify")

API_VERSION = "2026-10"
SCOPES = "read_products,read_discounts"
SHOP_RE = re.compile(r"^[a-z0-9][a-z0-9\-]*\.myshopify\.com$")
MAX_ATTEMPTS = 5
VARIANT_PAGE = 100
DISCOUNT_PAGE = 5  # each discount reads up to 50 target ids; keeps a page well under the 1,000-point cap


class ShopifyError(Exception):
    """Shopify answered with something we can't use. Message is safe to show."""


class ShopifyAuthError(ShopifyError):
    """The token or refresh token was rejected: the seller has to connect again."""


@dataclass(frozen=True)
class Tokens:
    access_token: str
    scope: str
    access_expires_at: int | None  # unix seconds; None for a non-expiring token
    refresh_token: str | None
    refresh_expires_at: int | None


def normalize_shop(shop: str) -> str:
    """The shop must be a bare *.myshopify.com host, otherwise we'd be redirecting to or calling anywhere."""
    s = shop.strip().lower()
    if not SHOP_RE.fullmatch(s):
        raise ValueError("Enter your store's myshopify.com address, for example kopi-senja.myshopify.com")
    return s


def authorize_url(shop: str, client_id: str, redirect_uri: str, state: str) -> str:
    query = urlencode({"client_id": client_id, "scope": SCOPES, "redirect_uri": redirect_uri, "state": state})
    return f"https://{shop}/admin/oauth/authorize?{query}"


def oauth_hmac_valid(params: Mapping[str, str], secret: str) -> bool:
    """Hex HMAC-SHA256 over the sorted `k=v&k=v` query (same escaping as Shopify's own libraries)."""
    given = params.get("hmac")
    if not given:
        return False

    def pair(k: str, v: str) -> str:
        k = k.replace("%", "%25").replace("=", "%3D")
        v = v.replace("%", "%25")
        return f"{k}={v}".replace("&", "%26")

    message = "&".join(sorted(pair(k, v) for k, v in params.items() if k != "hmac"))
    expected = hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, given)


def webhook_hmac_valid(body: bytes, header: str | None, secret: str) -> bool:
    """`X-Shopify-Hmac-Sha256` is base64 HMAC-SHA256 of the raw body."""
    if not header:
        return False
    expected = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
    return hmac.compare_digest(expected, header)


def _token_request(http: httpx.Client, shop: str, form: dict, now: int) -> Tokens:
    try:
        r = http.post(
            f"https://{shop}/admin/oauth/access_token",
            data=form,
            headers={"Accept": "application/json"},
            timeout=15,
        )
    except httpx.TransportError:
        raise ShopifyError("Could not reach Shopify. Try again in a minute.") from None
    if r.status_code in (400, 401, 403):
        raise ShopifyAuthError("Shopify rejected the authorization. Connect the store again.")
    if r.status_code != 200:
        raise ShopifyError(f"Shopify returned HTTP {r.status_code} for the token request.")
    body = r.json()
    expires_in, refresh_in = body.get("expires_in"), body.get("refresh_token_expires_in")
    return Tokens(
        access_token=body["access_token"],
        scope=body["scope"],
        access_expires_at=None if expires_in is None else now + int(expires_in),
        refresh_token=body.get("refresh_token"),
        refresh_expires_at=None if refresh_in is None else now + int(refresh_in),
    )


def exchange_code(http: httpx.Client, shop: str, client_id: str, secret: str, code: str, now: int) -> Tokens:
    # expiring=1: new apps must use expiring offline tokens (1 h access, 90 d refresh).
    form = {"client_id": client_id, "client_secret": secret, "code": code, "expiring": "1"}
    return _token_request(http, shop, form, now)


def refresh_tokens(
    http: httpx.Client, shop: str, client_id: str, secret: str, refresh: str, now: int
) -> Tokens:
    form = {
        "client_id": client_id,
        "client_secret": secret,
        "grant_type": "refresh_token",
        "refresh_token": refresh,
    }
    return _token_request(http, shop, form, now)


def graphql(
    http: httpx.Client,
    shop: str,
    token: str,
    query: str,
    variables: dict | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> dict:
    """One Admin GraphQL call. Throttling arrives as HTTP 200 + THROTTLED, so we wait for the bucket."""
    url = f"https://{shop}/admin/api/{API_VERSION}/graphql.json"
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            r = http.post(
                url,
                json={"query": query, "variables": variables or {}},
                headers={"X-Shopify-Access-Token": token},
                timeout=30,
            )
        except httpx.TransportError:
            if attempt == MAX_ATTEMPTS:
                raise ShopifyError("Could not reach Shopify. Try again in a minute.") from None
            sleep(attempt)
            continue
        if r.status_code in (401, 403):
            raise ShopifyAuthError("Shopify no longer accepts this connection. Connect the store again.")
        if r.status_code >= 500 or r.status_code == 429:
            if attempt == MAX_ATTEMPTS:
                raise ShopifyError(f"Shopify returned HTTP {r.status_code}. Try again in a minute.")
            sleep(attempt)
            continue
        if r.status_code != 200:
            raise ShopifyError(f"Shopify returned HTTP {r.status_code}.")

        body = json.loads(r.text, parse_float=Decimal)  # never a float on a money path
        errors = body.get("errors")
        if not errors:
            return body["data"]
        throttled = isinstance(errors, list) and any(
            (e.get("extensions") or {}).get("code") == "THROTTLED" for e in errors
        )
        if not throttled:
            # GraphQL error messages name fields, not seller data; log them so a live failure is debuggable.
            log.warning(
                "shopify graphql errors shop=%s: %s",
                shop,
                [str(e.get("message"))[:200] for e in errors][:5]
                if isinstance(errors, list)
                else str(errors)[:200],
            )
            raise ShopifyError("Shopify could not answer the catalogue query.")
        if attempt == MAX_ATTEMPTS:
            raise ShopifyError("Shopify is rate-limiting this store. Try again in a minute.")
        cost = body.get("extensions", {}).get("cost", {})
        status = cost.get("throttleStatus", {})
        missing = Decimal(cost.get("requestedQueryCost", 0)) - Decimal(status.get("currentlyAvailable", 0))
        rate = Decimal(status.get("restoreRate") or 50)
        sleep(max(1, math.ceil(missing / rate)))
    raise AssertionError("unreachable")


SHOP_QUERY = "query { shop { currencyCode } }"

VARIANTS_QUERY = f"""
query ($after: String) {{
  productVariants(first: {VARIANT_PAGE}, after: $after) {{
    nodes {{
      id title sku price compareAtPrice
      product {{ id title status }}
      inventoryItem {{ unitCost {{ amount currencyCode }} }}
    }}
    pageInfo {{ hasNextPage endCursor }}
  }}
}}"""

_COMMON = "title status startsAt endsAt discountClasses combinesWith { productDiscounts orderDiscounts shippingDiscounts }"
_PAGE = "pageInfo { hasNextPage }"
_BASIC = f"""
  minimumRequirement {{
    __typename
    ... on DiscountMinimumSubtotal {{ greaterThanOrEqualToSubtotal {{ amount currencyCode }} }}
    ... on DiscountMinimumQuantity {{ greaterThanOrEqualToQuantity }}
  }}
  customerGets {{
    value {{
      __typename
      ... on DiscountPercentage {{ percentage }}
      ... on DiscountAmount {{ amount {{ amount currencyCode }} appliesOnEachItem }}
    }}
    items {{
      __typename
      ... on DiscountProducts {{
        products(first: 50) {{ nodes {{ id }} {_PAGE} }}
        productVariants(first: 50) {{ nodes {{ id }} {_PAGE} }}
      }}
      ... on DiscountCollections {{ collections(first: 50) {{ nodes {{ id }} {_PAGE} }} }}
    }}
  }}"""
_TYPES = {
    "DiscountCodeBasic": f"{_COMMON} usageLimit codes(first: 5) {{ nodes {{ code }} }} {_BASIC}",
    "DiscountAutomaticBasic": f"{_COMMON} {_BASIC}",
    **{
        t: _COMMON
        for t in (
            "DiscountCodeBxgy",
            "DiscountCodeFreeShipping",
            "DiscountCodeApp",
            "DiscountAutomaticBxgy",
            "DiscountAutomaticFreeShipping",
            "DiscountAutomaticApp",
        )
    },
}
DISCOUNTS_QUERY = f"""
query ($after: String) {{
  discountNodes(first: {DISCOUNT_PAGE}, after: $after) {{
    nodes {{
      id
      discount {{
        __typename
        {" ".join(f"... on {t} {{ {fields} }}" for t, fields in _TYPES.items())}
      }}
    }}
    pageInfo {{ hasNextPage endCursor }}
  }}
}}"""


def _all_pages(http: httpx.Client, shop: str, token: str, query: str, key: str, sleep) -> list[dict]:
    nodes, after = [], None
    while True:
        conn = graphql(http, shop, token, query, {"after": after}, sleep)[key]
        nodes.extend(conn["nodes"])
        if not conn["pageInfo"]["hasNextPage"]:
            return nodes
        after = conn["pageInfo"]["endCursor"]


def fetch_catalogue(
    http: httpx.Client, shop: str, token: str, sleep: Callable[[float], None] = time.sleep
) -> tuple[str, list[dict], list[dict]]:
    """Shop currency, every product variant and every discount. Raw nodes; parse with shopify_import."""
    currency = graphql(http, shop, token, SHOP_QUERY, sleep=sleep)["shop"]["currencyCode"]
    variants = _all_pages(http, shop, token, VARIANTS_QUERY, "productVariants", sleep)
    discounts = _all_pages(http, shop, token, DISCOUNTS_QUERY, "discountNodes", sleep)
    return currency, variants, discounts
