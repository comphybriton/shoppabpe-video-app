import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  calculateProductRevenue,
  getOrderAttribute,
  getProductGid,
} from "../utils/order-attribution.server";

export async function action({ request }) {
  const { shop, topic, payload } = await authenticate.webhook(request);
  const order = payload?.order ?? payload;

  if (!order || order.id == null) {
    throw new Error("The authenticated orders/paid webhook has no order ID.");
  }

  const videoId = getOrderAttribute(order, "shoppable_video_id");
  const productId = getOrderAttribute(order, "shoppable_video_product_id");
  const orderId = String(order.id);

  if (!videoId || !productId || !Array.isArray(order.line_items)) {
    console.info(`No shoppable-video attribution on paid order ${orderId} for ${shop}.`);
    return new Response(null, { status: 200 });
  }

  const productIdPattern = /^gid:\/\/shopify\/Product\/\d+$/;
  if (!productIdPattern.test(productId)) {
    console.warn(`Invalid shoppable-video product attribution on paid order ${orderId}.`);
    return new Response(null, { status: 200 });
  }

  const normalizedShop = shop.toLowerCase();
  const video = await prisma.video.findFirst({
    where: {
      id: videoId,
      shop: { shopDomain: normalizedShop },
      products: { some: { productId } },
    },
    select: { id: true },
  });

  if (!video) {
    console.warn(`No matching shoppable video for paid order ${orderId} at ${shop}.`);
    return new Response(null, { status: 200 });
  }

  const hasPurchasedProduct = order.line_items.some(
    (line) => getProductGid(line?.product_id) === productId,
  );
  if (!hasPurchasedProduct) {
    console.warn(`Attributed product is absent from paid order ${orderId}.`);
    return new Response(null, { status: 200 });
  }

  const revenue = calculateProductRevenue(order.line_items, productId);
  await prisma.videoEvent.createMany({
    data: [
      {
        eventKey: `purchase:${normalizedShop}:${orderId}:${video.id}`,
        videoId: video.id,
        type: "PURCHASE",
        productId,
        orderId,
        ...(revenue ? { revenue } : {}),
        ...(typeof order.currency === "string"
          ? { currencyCode: order.currency }
          : {}),
      },
    ],
    skipDuplicates: true,
  });

  console.info(`Recorded shoppable-video purchase for order ${orderId} (${topic}).`);
  return new Response(null, { status: 200 });
}
