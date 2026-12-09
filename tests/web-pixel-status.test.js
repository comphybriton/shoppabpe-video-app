import assert from "node:assert/strict";
import test from "node:test";
import { getWebPixelStatus } from "../app/utils/web-pixel-status.server.js";

test("treats Shopify's missing web pixel error as disconnected", async () => {
  const error = new Error("No web pixel was found for this app.");

  const status = await getWebPixelStatus({
    graphql: async () => {
      throw error;
    },
  });

  assert.deepEqual(status, { active: false, error: null });
});

test("rethrows other Shopify GraphQL errors", async () => {
  const error = new Error("Access denied.");

  await assert.rejects(
    getWebPixelStatus({
      graphql: async () => {
        throw error;
      },
    }),
    error,
  );
});

test("reports an active web pixel from the Admin API response", async () => {
  const status = await getWebPixelStatus({
    graphql: async () => ({
      json: async () => ({
        data: { webPixel: { id: "gid://shopify/WebPixel/123" } },
      }),
    }),
  });

  assert.deepEqual(status, { active: true, error: null });
});
