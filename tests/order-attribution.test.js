import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateProductRevenue,
  getOrderAttribute,
  getProductGid,
} from "../app/utils/order-attribution.server.js";

test("reads Shopify order attributes from the note_attributes array", () => {
  const order = {
    note_attributes: [
      { name: "shoppable_video_id", value: "video-123" },
      {
        name: "shoppable_video_product_id",
        value: "gid://shopify/Product/456",
      },
    ],
  };

  assert.equal(getOrderAttribute(order, "shoppable_video_id"), "video-123");
  assert.equal(
    getOrderAttribute(order, "shoppable_video_product_id"),
    "gid://shopify/Product/456",
  );
  assert.equal(getOrderAttribute({ note_attributes: [] }, "missing"), null);
});

test("normalizes safe Shopify numeric product IDs to product GIDs", () => {
  assert.equal(getProductGid(456), "gid://shopify/Product/456");
  assert.equal(getProductGid("456"), "gid://shopify/Product/456");
  assert.equal(getProductGid(Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(getProductGid("not-a-product-id"), null);
});

test("calculates attributed product revenue after line discounts", () => {
  const lineItems = [
    { product_id: 456, price: "19.99", quantity: 2, total_discount: "5.00" },
    { product_id: 789, price: "100.00", quantity: 1, total_discount: "0.00" },
  ];

  assert.equal(
    calculateProductRevenue(lineItems, "gid://shopify/Product/456").toString(),
    "34.98",
  );
});

test("returns no revenue when matching line data is invalid or absent", () => {
  assert.equal(
    calculateProductRevenue(
      [{ product_id: 456, price: "10.00", quantity: 0 }],
      "gid://shopify/Product/456",
    ),
    null,
  );
  assert.equal(
    calculateProductRevenue([], "gid://shopify/Product/456"),
    null,
  );
});
