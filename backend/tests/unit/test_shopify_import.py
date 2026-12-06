"""Shopify GraphQL nodes → MarginProof import, in exact integer rupiah."""

from decimal import Decimal

import pytest

from marginproof.api.shopify_import import (
    UnsupportedCurrency,
    normalize_discount,
    normalize_variant,
    parse_import,
    to_bp,
    to_rp,
)


def test_to_rp_is_exact_whole_rupiah():
    assert to_rp("15000.00") == 15000
    assert to_rp("0.0") == 0
    assert to_rp(Decimal(1250000)) == 1_250_000
    assert to_rp("1999999999999.00") == 1_999_999_999_999


@pytest.mark.parametrize("bad", ["15000.50", "-1.00", "abc", "", "NaN", "Infinity"])
def test_to_rp_rejects_fractions_negatives_and_garbage(bad):
    with pytest.raises(ValueError):
        to_rp(bad)


def test_to_bp_converts_a_0_to_1_fraction_to_basis_points():
    assert to_bp(Decimal("0.2")) == 2000
    assert to_bp(Decimal("0.125")) == 1250
    assert to_bp(Decimal("1.0")) == 10000
    assert to_bp(Decimal(0)) == 0


@pytest.mark.parametrize("bad", [Decimal("0.33333"), Decimal("1.5"), Decimal("-0.1")])
def test_to_bp_rejects_sub_basis_point_and_out_of_range(bad):
    with pytest.raises(ValueError):
        to_bp(bad)


def _variant(price="35000.00", cost="21000.00"):
    return {
        "id": "gid://shopify/ProductVariant/1",
        "title": "250 ml",
        "sku": "CB-250",
        "price": price,
        "compareAtPrice": None,
        "product": {"id": "gid://shopify/Product/9", "title": "Cold brew", "status": "ACTIVE"},
        "inventoryItem": {
            "unitCost": None if cost is None else {"amount": Decimal(cost), "currencyCode": "IDR"}
        },
    }


def test_variant_carries_price_and_hpp_in_rupiah():
    v = normalize_variant(_variant())
    assert (v.price_rp, v.hpp_rp, v.sku, v.product_title) == (35000, 21000, "CB-250", "Cold brew")


def test_variant_without_unit_cost_has_no_hpp():
    assert normalize_variant(_variant(cost=None)).hpp_rp is None


def test_variant_with_fractional_price_raises():
    with pytest.raises(ValueError):
        normalize_variant(_variant(price="35000.50"))


COMBINES = {"productDiscounts": True, "orderDiscounts": False, "shippingDiscounts": True}


def _basic_code(value, minimum=None, items=None):
    return {
        "id": "gid://shopify/DiscountCodeNode/1",
        "discount": {
            "__typename": "DiscountCodeBasic",
            "title": "SENJA20",
            "status": "ACTIVE",
            "startsAt": "2026-12-01T00:00:00Z",
            "endsAt": None,
            "combinesWith": COMBINES,
            "discountClasses": ["PRODUCT"],
            "usageLimit": 100,
            "codes": {"nodes": [{"code": "SENJA20"}]},
            "minimumRequirement": minimum,
            "customerGets": {"value": value, "items": items or {"__typename": "AllDiscountItems"}},
        },
    }


def test_percentage_code_discount():
    d = normalize_discount(
        _basic_code(
            {"__typename": "DiscountPercentage", "percentage": Decimal("0.2")},
            minimum={
                "__typename": "DiscountMinimumSubtotal",
                "greaterThanOrEqualToSubtotal": {"amount": Decimal("100000.0"), "currencyCode": "IDR"},
            },
        )
    )
    assert d.method == "code" and d.kind == "percentage"
    assert d.percent_bp == 2000 and d.amount_rp is None
    assert d.min_subtotal_rp == 100000 and d.min_quantity is None
    assert d.codes == ["SENJA20"] and d.usage_limit == 100
    assert (d.combines_with_product, d.combines_with_order, d.combines_with_shipping) == (True, False, True)
    assert d.applies_to == "all" and d.needs_review == []


def test_fixed_amount_discount_on_specific_products():
    d = normalize_discount(
        _basic_code(
            {
                "__typename": "DiscountAmount",
                "amount": {"amount": Decimal("15000.0"), "currencyCode": "IDR"},
                "appliesOnEachItem": True,
            },
            minimum={"__typename": "DiscountMinimumQuantity", "greaterThanOrEqualToQuantity": "3"},
            items={
                "__typename": "DiscountProducts",
                "products": {
                    "nodes": [{"id": "gid://shopify/Product/9"}],
                    "pageInfo": {"hasNextPage": False},
                },
                "productVariants": {"nodes": [], "pageInfo": {"hasNextPage": False}},
            },
        )
    )
    assert d.kind == "fixed_amount" and d.amount_rp == 15000 and d.applies_on_each_item is True
    assert d.min_quantity == 3 and d.applies_to == "products"
    assert d.target_ids == ["gid://shopify/Product/9"]


def test_truncated_target_list_is_flagged_for_review():
    d = normalize_discount(
        _basic_code(
            {"__typename": "DiscountPercentage", "percentage": Decimal("0.1")},
            items={
                "__typename": "DiscountCollections",
                "collections": {
                    "nodes": [{"id": "gid://shopify/Collection/1"}],
                    "pageInfo": {"hasNextPage": True},
                },
            },
        )
    )
    assert d.applies_to == "collections"
    assert any("more than" in r for r in d.needs_review)


def test_unmodelled_discount_type_is_kept_and_flagged():
    node = {
        "id": "gid://shopify/DiscountAutomaticNode/2",
        "discount": {
            "__typename": "DiscountAutomaticBxgy",
            "title": "Buy 2 get 1",
            "status": "ACTIVE",
            "startsAt": "2026-12-01T00:00:00Z",
            "endsAt": None,
            "combinesWith": COMBINES,
            "discountClasses": ["PRODUCT"],
        },
    }
    d = normalize_discount(node)
    assert d.method == "automatic" and d.kind == "other"
    assert d.percent_bp is None and d.amount_rp is None
    assert d.needs_review == ["DiscountAutomaticBxgy is not modelled yet"]


def test_parse_import_rejects_non_rupiah_shop():
    with pytest.raises(UnsupportedCurrency):
        parse_import("x.myshopify.com", "USD", [], [])


def test_parse_import_skips_bad_rows_without_failing_the_whole_import():
    result = parse_import(
        "x.myshopify.com",
        "IDR",
        [_variant(), _variant(price="35000.50")],
        [_basic_code({"__typename": "DiscountPercentage", "percentage": Decimal("0.33333")})],
    )
    assert len(result.variants) == 1
    assert result.discounts == []
    assert [s.kind for s in result.skipped] == ["variant", "discount"]
    assert all(s.reason for s in result.skipped)
