import prisma from "../db.server";

const MAX_BODY_BYTES = 2048;
const SHOP_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const PRODUCT_ID_PATTERN = /^gid:\/\/shopify\/Product\/\d+$/;

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
  };
}

function jsonResponse(data, status) {
  return Response.json(data, { status, headers: corsHeaders() });
}

function optionsResponse() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export async function loader({ request }) {
  if (request.method === "OPTIONS") {
    return optionsResponse();
  }

  return jsonResponse({ error: "Method not allowed." }, 405);
}

export async function action({ request }) {
  if (request.method === "OPTIONS") {
    return optionsResponse();
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (!request.headers.get("content-type")?.includes("application/json")) {
    return jsonResponse({ error: "Expected a JSON request." }, 415);
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body is too large." }, 413);
  }

  let body = "";
  let bodySize = 0;
  const reader = request.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    let done = false;
    while (!done) {
      const chunk = await reader.read();
      if (chunk.done) {
        done = true;
        continue;
      }

      bodySize += chunk.value.byteLength;
      if (bodySize > MAX_BODY_BYTES) {
        await reader.cancel();
        return jsonResponse({ error: "Request body is too large." }, 413);
      }

      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  }

  let input;
  try {
    input = JSON.parse(body);
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const { eventId, shop, videoId, productId } = input;
  if (
    typeof eventId !== "string" ||
    eventId.length === 0 ||
    eventId.length > 256 ||
    typeof shop !== "string" ||
    !SHOP_DOMAIN_PATTERN.test(shop) ||
    typeof videoId !== "string" ||
    videoId.length > 64 ||
    typeof productId !== "string" ||
    !PRODUCT_ID_PATTERN.test(productId)
  ) {
    return jsonResponse({ error: "Invalid add-to-cart event." }, 400);
  }

  const normalizedShop = shop.toLowerCase();
  const video = await prisma.video.findFirst({
    where: {
      id: videoId,
      status: "READY",
      shop: { shopDomain: normalizedShop },
      products: { some: { productId } },
    },
    select: { id: true },
  });

  if (!video) {
    return jsonResponse(
      { error: "Video attribution could not be validated." },
      422,
    );
  }

  await prisma.videoEvent.createMany({
    data: [
      {
        eventKey: `add_to_cart:${normalizedShop}:${eventId}`,
        videoId: video.id,
        type: "ADD_TO_CART",
        productId,
      },
    ],
    skipDuplicates: true,
  });

  return new Response(null, { status: 204, headers: corsHeaders() });
}
