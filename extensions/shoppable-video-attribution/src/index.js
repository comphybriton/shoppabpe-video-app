import { register } from "@shopify/web-pixels-extension";

const EVENT_ENDPOINT =
  "https://shoppabpe-video-app.vercel.app/api/pixel/events";

register(({ analytics, init, customerPrivacy }) => {
  let privacy = init.customerPrivacy;

  customerPrivacy.subscribe("visitorConsentCollected", (event) => {
    privacy = event.customerPrivacy;
  });

  analytics.subscribe("product_added_to_cart", async (event) => {
    if (privacy?.analyticsProcessingAllowed !== true) return;

    const line = event.data.cartLine;
    const productId = line?.merchandise?.product?.id;
    const shop = init.data.shop.myshopifyDomain;
    const pageUrl = event.context.document.location.href;

    if (
      typeof event.id !== "string" ||
      typeof productId !== "string" ||
      typeof shop !== "string" ||
      typeof pageUrl !== "string"
    ) {
      return;
    }

    let attribution;
    try {
      const url = new URL(pageUrl);
      attribution = {
        videoId: url.searchParams.get("shoppable_video_id"),
        productId: url.searchParams.get("shoppable_video_product_id"),
      };
    } catch (error) {
      console.error("Could not read shoppable-video attribution from page URL", error);
      return;
    }

    if (!attribution.videoId || attribution.productId !== productId) return;

    try {
      const response = await fetch(EVENT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          shop,
          videoId: attribution.videoId,
          productId,
        }),
        keepalive: true,
      });

      if (!response.ok) {
        console.error("Could not record shoppable-video add-to-cart event", response.status);
      }
    } catch (error) {
      console.error("Could not send shoppable-video add-to-cart event", error);
    }
  });
});
