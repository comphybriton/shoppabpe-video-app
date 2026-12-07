import prisma from "../db.server";
import { authenticate } from "../shopify.server";

const CLIENT_EVENT_TYPES = new Set(["IMPRESSION", "VIEW", "CLICK"]);
const MAX_EVENT_BODY_BYTES = 2048;
const EVENT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_ID_PATTERN = /^gid:\/\/shopify\/Product\/\d+$/;

export async function action({ request }) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  const { session } = await authenticate.public.appProxy(request);
  if (!session) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  if (!request.headers.get("content-type")?.includes("application/json")) {
    return Response.json({ error: "Expected a JSON request." }, { status: 415 });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_EVENT_BODY_BYTES
  ) {
    return Response.json({ error: "Request body is too large." }, { status: 413 });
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
      if (bodySize > MAX_EVENT_BODY_BYTES) {
        await reader.cancel();
        return Response.json({ error: "Request body is too large." }, { status: 413 });
      }

      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  }

  let input;
  try {
    input = JSON.parse(body);
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { eventId, videoId, type, productId } = input;
  if (
    typeof eventId !== "string" ||
    !EVENT_ID_PATTERN.test(eventId) ||
    typeof videoId !== "string" ||
    videoId.length > 64 ||
    typeof type !== "string" ||
    !CLIENT_EVENT_TYPES.has(type)
  ) {
    return Response.json({ error: "Invalid analytics event." }, { status: 400 });
  }

  if (
    (type === "CLICK" &&
      (typeof productId !== "string" || !PRODUCT_ID_PATTERN.test(productId))) ||
    (type !== "CLICK" && productId !== undefined && productId !== null)
  ) {
    return Response.json({ error: "Invalid product for analytics event." }, { status: 400 });
  }

  const video = await prisma.video.findFirst({
    where: {
      id: videoId,
      status: "READY",
      shop: { shopDomain: session.shop },
      ...(type === "CLICK"
        ? { products: { some: { productId } } }
        : {}),
    },
    select: { id: true },
  });

  if (!video) {
    return Response.json({ error: "Video not found." }, { status: 404 });
  }

  await prisma.videoEvent.createMany({
    data: [{
      eventKey: eventId,
      videoId: video.id,
      type,
      productId: type === "CLICK" ? productId : null,
    }],
    skipDuplicates: true,
  });

  return new Response(null, { status: 204 });
}
