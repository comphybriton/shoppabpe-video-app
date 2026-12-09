import { register } from "@shopify/web-pixels-extension";
import { resolveVideoAttribution } from "./attribution.js";

const EVENT_ENDPOINT =
  "https://shoppabpe-video-app.vercel.app/api/pixel/events";

register(({ analytics, init, customerPrivacy }) => {
  let privacy = init.customerPrivacy;

  console.info("[Shoppable Video Pixel] Initialized.");

  customerPrivacy.subscribe("visitorConsentCollected", (event) => {
    privacy = event.customerPrivacy;
    console.info(
      "[Shoppable Video Pixel] Consent updated.",
      privacy?.analyticsProcessingAllowed === true,
    );
  });

  analytics.subscribe("product_added_to_cart", async (event) => {
    if (privacy?.analyticsProcessingAllowed !== true) {
      console.info(
        "[Shoppable Video Pixel] Skipped add-to-cart: analytics consent is not allowed.",
      );
      return;
    }

    const line = event.data?.cartLine;
    const productId = line?.merchandise?.product?.id;
    const shop = init.data?.shop?.myshopifyDomain;

    if (
      typeof event.id !== "string" ||
      typeof productId !== "string" ||
      typeof shop !== "string"
    ) {
      console.warn(
        "[Shoppable Video Pixel] Skipped add-to-cart: required event context is missing.",
      );
      return;
    }

    const attributionStatus = resolveVideoAttribution(
      [
        event.context?.document?.location?.href,
        init.context?.document?.location?.href,
      ],
      productId,
    );
    if (!attributionStatus.attribution) {
      console.info(
        "[Shoppable Video Pixel] Skipped add-to-cart: video attribution is missing or does not match the product.",
        {
          hasAttribution: attributionStatus.hasAttribution,
          hasProductMatch: attributionStatus.hasProductMatch,
          attributionProductIds: attributionStatus.candidateProductIds,
          addedProductId: productId,
        },
      );
      return;
    }

    try {
      console.info("[Shoppable Video Pixel] Sending add-to-cart event.");
      const response = await fetch(EVENT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          shop,
          videoId: attributionStatus.attribution.videoId,
          productId: attributionStatus.attribution.productId,
        }),
        keepalive: true,
      });

      if (!response.ok) {
        console.error("Could not record shoppable-video add-to-cart event", response.status);
        return;
      }

      console.info(
        "[Shoppable Video Pixel] Add-to-cart request completed.",
        response.status,
      );
    } catch (error) {
      console.error("Could not send shoppable-video add-to-cart event", error);
    }
  });
});
