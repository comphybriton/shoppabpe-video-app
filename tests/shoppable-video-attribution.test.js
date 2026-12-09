import assert from "node:assert/strict";
import test from "node:test";
import { resolveVideoAttribution } from "../extensions/shoppable-video-attribution/src/attribution.js";

const productId = "gid://shopify/Product/10522667974949";
const videoId = "9feef4f6-b6f4-43f4-95c6-de3f431e29bd";

test("uses the initial PDP URL when the add-to-cart event URL lacks attribution", () => {
  const result = resolveVideoAttribution(
    [
      "https://hybit-store.myshopify.com/products/the-complete-snowboard",
      `https://hybit-store.myshopify.com/products/the-complete-snowboard?shoppable_video_id=${videoId}&shoppable_video_product_id=${encodeURIComponent(productId)}`,
    ],
    productId,
  );

  assert.deepEqual(result, {
    attribution: { videoId, productId },
    hasAttribution: true,
    hasProductMatch: true,
    candidateProductIds: [productId],
  });
});

test("prefers an attribution that matches the added product", () => {
  const otherProductId = "gid://shopify/Product/123";
  const result = resolveVideoAttribution(
    [
      `https://hybit-store.myshopify.com/products/other?shoppable_video_id=other-video&shoppable_video_product_id=${encodeURIComponent(otherProductId)}`,
      `https://hybit-store.myshopify.com/products/the-complete-snowboard?shoppable_video_id=${videoId}&shoppable_video_product_id=${encodeURIComponent(productId)}`,
    ],
    productId,
  );

  assert.equal(result.attribution?.videoId, videoId);
  assert.equal(result.hasProductMatch, true);
  assert.deepEqual(result.candidateProductIds, [otherProductId, productId]);
});

test("normalizes the Web Pixel numeric product ID to a Product GID", () => {
  const numericProductId = "10522667974949";
  const result = resolveVideoAttribution(
    [
      `https://hybit-store.myshopify.com/products/the-complete-snowboard?shoppable_video_id=${videoId}&shoppable_video_product_id=${encodeURIComponent(productId)}`,
    ],
    numericProductId,
  );

  assert.deepEqual(result.attribution, { videoId, productId });
  assert.equal(result.hasProductMatch, true);
});

test("does not attribute a product when all page contexts mismatch it", () => {
  const result = resolveVideoAttribution(
    [
      "https://hybit-store.myshopify.com/products/other?shoppable_video_id=other-video&shoppable_video_product_id=gid%3A%2F%2Fshopify%2FProduct%2F123",
    ],
    productId,
  );

  assert.deepEqual(result, {
    attribution: null,
    hasAttribution: true,
    hasProductMatch: false,
    candidateProductIds: ["gid://shopify/Product/123"],
  });
});
