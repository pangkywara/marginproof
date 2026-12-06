"""Turn Shopify Admin GraphQL nodes into MarginProof's import shape.

Pure functions, no I/O. Money is whole rupiah (`int`); a fraction is rejected, never rounded,
so a value the seller didn't set never enters the model. Responses must be parsed with
`parse_float=Decimal` so no float ever touches a money path.
"""

from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from pydantic import BaseModel

# Discount types whose value we read. Everything else is imported as "Not modelled".
BASIC_TYPES = {"DiscountCodeBasic": "code", "DiscountAutomaticBasic": "automatic"}
OTHER_TYPES = {
    "DiscountCodeBxgy": "code",
    "DiscountCodeFreeShipping": "code",
    "DiscountCodeApp": "code",
    "DiscountAutomaticBxgy": "automatic",
    "DiscountAutomaticFreeShipping": "automatic",
    "DiscountAutomaticApp": "automatic",
}


TARGET_PAGE = 50  # ids read per discount target list; more is flagged for review


class UnsupportedCurrency(Exception):
    pass


class ShopifyVariant(BaseModel):
    variant_id: str
    product_id: str
    product_title: str
    variant_title: str
    sku: str | None
    product_status: str
    price_rp: int
    compare_at_price_rp: int | None
    hpp_rp: int | None  # Shopify "cost per item"; None when the seller hasn't set it


class ShopifyDiscount(BaseModel):
    discount_id: str
    title: str
    method: Literal["code", "automatic"]
    kind: Literal["percentage", "fixed_amount", "other"]
    shopify_type: str
    status: str
    starts_at: str
    ends_at: str | None
    classes: list[str]  # PRODUCT / ORDER / SHIPPING
    percent_bp: int | None = None
    amount_rp: int | None = None
    applies_on_each_item: bool | None = None
    applies_to: Literal["all", "products", "collections"] | None = None
    target_ids: list[str] = []
    min_subtotal_rp: int | None = None
    min_quantity: int | None = None
    combines_with_product: bool
    combines_with_order: bool
    combines_with_shipping: bool
    codes: list[str] = []
    usage_limit: int | None = None
    needs_review: list[str] = []


class Skipped(BaseModel):
    kind: Literal["variant", "discount"]
    id: str
    reason: str


class ShopifyImport(BaseModel):
    shop: str
    currency: Literal["IDR"]
    fetched_at: str
    variants: list[ShopifyVariant]
    discounts: list[ShopifyDiscount]
    skipped: list[Skipped]


def _decimal(value: Any) -> Decimal:
    try:
        d = Decimal(str(value))
    except InvalidOperation:
        raise ValueError(f"not a number: {value!r}") from None
    if not d.is_finite():
        raise ValueError(f"not a finite number: {value!r}")
    return d


def to_rp(amount: Any) -> int:
    """Exact whole rupiah. Fractions and negatives raise; nothing is rounded."""
    d = _decimal(amount)
    if d < 0 or d != d.to_integral_value():
        raise ValueError(f"not a whole, non-negative rupiah amount: {amount!r}")
    return int(d)


def to_bp(fraction: Any) -> int:
    """Shopify percentages are 0–1 fractions (0.2 = 20%). Returns basis points, exact."""
    bp = _decimal(fraction) * 10000
    if not 0 <= bp <= 10000 or bp != bp.to_integral_value():
        raise ValueError(f"not a whole basis-point percentage in 0–100%: {fraction!r}")
    return int(bp)


def normalize_variant(node: dict) -> ShopifyVariant:
    cost = node["inventoryItem"]["unitCost"]
    compare_at = node.get("compareAtPrice")
    return ShopifyVariant(
        variant_id=node["id"],
        product_id=node["product"]["id"],
        product_title=node["product"]["title"],
        variant_title=node["title"],
        sku=node.get("sku") or None,
        product_status=node["product"]["status"],
        price_rp=to_rp(node["price"]),
        compare_at_price_rp=None if compare_at is None else to_rp(compare_at),
        hpp_rp=None if cost is None else to_rp(cost["amount"]),
    )


def _targets(items: dict, review: list[str]) -> tuple[str, list[str]]:
    kind = items["__typename"]
    if kind == "AllDiscountItems":
        return "all", []
    if kind == "DiscountProducts":
        conns = [items["products"], items["productVariants"]]
        applies_to = "products"
    elif kind == "DiscountCollections":
        conns = [items["collections"]]
        applies_to = "collections"
    else:
        raise ValueError(f"unknown discount items type {kind}")
    if any(c["pageInfo"]["hasNextPage"] for c in conns):
        review.append(
            f"Applies to more than {TARGET_PAGE} {applies_to}; only the first {TARGET_PAGE} were read"
        )
    return applies_to, [n["id"] for c in conns for n in c["nodes"]]


def normalize_discount(node: dict) -> ShopifyDiscount:
    d = node["discount"]
    typename = d["__typename"]
    combines = d["combinesWith"]
    common = {
        "discount_id": node["id"],
        "title": d["title"],
        "shopify_type": typename,
        "status": d["status"],
        "starts_at": d["startsAt"],
        "ends_at": d.get("endsAt"),
        "classes": d["discountClasses"],
        "combines_with_product": combines["productDiscounts"],
        "combines_with_order": combines["orderDiscounts"],
        "combines_with_shipping": combines["shippingDiscounts"],
    }
    if typename not in BASIC_TYPES:
        if typename not in OTHER_TYPES:
            raise ValueError(f"unknown discount type {typename}")
        return ShopifyDiscount(
            **common,
            method=OTHER_TYPES[typename],
            kind="other",
            needs_review=[f"{typename} is not modelled yet"],
        )

    review: list[str] = []
    value = d["customerGets"]["value"]
    extra: dict[str, Any] = {}
    if value["__typename"] == "DiscountPercentage":
        extra.update(kind="percentage", percent_bp=to_bp(value["percentage"]))
    elif value["__typename"] == "DiscountAmount":
        extra.update(
            kind="fixed_amount",
            amount_rp=to_rp(value["amount"]["amount"]),
            applies_on_each_item=value["appliesOnEachItem"],
        )
    else:
        extra["kind"] = "other"
        review.append(f"{value['__typename']} value is not modelled yet")

    minimum = d.get("minimumRequirement")
    if minimum and minimum["__typename"] == "DiscountMinimumSubtotal":
        extra["min_subtotal_rp"] = to_rp(minimum["greaterThanOrEqualToSubtotal"]["amount"])
    elif minimum and minimum["__typename"] == "DiscountMinimumQuantity":
        extra["min_quantity"] = int(minimum["greaterThanOrEqualToQuantity"])

    applies_to, target_ids = _targets(d["customerGets"]["items"], review)
    codes = d.get("codes")
    return ShopifyDiscount(
        **common,
        **extra,
        method=BASIC_TYPES[typename],
        applies_to=applies_to,
        target_ids=target_ids,
        codes=[c["code"] for c in codes["nodes"]] if codes else [],
        usage_limit=d.get("usageLimit"),
        needs_review=review,
    )


def parse_import(
    shop: str, currency: str, variant_nodes: list[dict], discount_nodes: list[dict]
) -> ShopifyImport:
    """A bad row is skipped with its reason; it never silently changes or fails the rest."""
    if currency != "IDR":
        raise UnsupportedCurrency(currency)
    variants, discounts, skipped = [], [], []
    for node in variant_nodes:
        try:
            variants.append(normalize_variant(node))
        except (ValueError, KeyError, TypeError) as e:
            skipped.append(Skipped(kind="variant", id=str(node.get("id")), reason=str(e)))
    for node in discount_nodes:
        try:
            discounts.append(normalize_discount(node))
        except (ValueError, KeyError, TypeError) as e:
            skipped.append(Skipped(kind="discount", id=str(node.get("id")), reason=str(e)))
    return ShopifyImport(
        shop=shop,
        currency="IDR",
        fetched_at=datetime.now(UTC).isoformat(timespec="seconds"),
        variants=variants,
        discounts=discounts,
        skipped=skipped,
    )
