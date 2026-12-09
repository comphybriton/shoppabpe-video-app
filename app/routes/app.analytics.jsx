import { useFetcher, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { getWebPixelStatus } from "../utils/web-pixel-status.server.js";

const WEB_PIXEL_CREATE_MUTATION = `#graphql
  mutation CreateShoppableVideoPixel($webPixel: WebPixelInput!) {
    webPixelCreate(webPixel: $webPixel) {
      userErrors {
        field
        message
        code
      }
      webPixel {
        id
        settings
      }
    }
  }
`;

const EMPTY_METRICS = {
  impressions: 0,
  views: 0,
  clicks: 0,
  addToCarts: 0,
  purchases: 0,
  clickThroughRate: 0,
};

/**
 * @typedef {object} VideoMetrics
 * @property {string} id
 * @property {string} title
 * @property {number} impressions
 * @property {number} views
 * @property {number} clicks
 * @property {number} addToCarts
 * @property {number} purchases
 * @property {number} clickThroughRate
 */

export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const pixelStatus = await getWebPixelStatus(admin);

  const shop = await prisma.shop.findUnique({
    where: { shopDomain: session.shop },
    select: { id: true },
  });

  if (!shop) {
    return {
      since: since.toISOString(),
      metrics: EMPTY_METRICS,
      videos: [],
      ...pixelStatus,
    };
  }

  const videos = await prisma.video.findMany({
    where: { shopId: shop.id },
    select: { id: true, title: true },
  });
  const videoIds = videos.map((video) => video.id);

  if (!videoIds.length) {
    return {
      since: since.toISOString(),
      metrics: EMPTY_METRICS,
      videos: [],
      ...pixelStatus,
    };
  }

  const eventGroups = await prisma.videoEvent.groupBy({
    by: ["videoId", "type"],
    where: {
      videoId: { in: videoIds },
      createdAt: { gte: since },
    },
    _count: { _all: true },
  });

  /** @type {Map<string, VideoMetrics>} */
  const videoMetrics = new Map(
    videos.map((video) => [
      video.id,
      { id: video.id, title: video.title, ...EMPTY_METRICS },
    ]),
  );

  for (const group of eventGroups) {
    const count = group._count._all;
    const video = videoMetrics.get(group.videoId);
    if (!video) continue;

    if (group.type === "IMPRESSION") video.impressions = count;
    if (group.type === "VIEW") video.views = count;
    if (group.type === "CLICK") video.clicks = count;
    if (group.type === "ADD_TO_CART") video.addToCarts = count;
    if (group.type === "PURCHASE") video.purchases = count;
  }

  const rows = [...videoMetrics.values()];
  const impressions = rows.reduce((total, video) => total + video.impressions, 0);
  const views = rows.reduce((total, video) => total + video.views, 0);
  const clicks = rows.reduce((total, video) => total + video.clicks, 0);
  const addToCarts = rows.reduce((total, video) => total + video.addToCarts, 0);
  const purchases = rows.reduce((total, video) => total + video.purchases, 0);
  const rankedVideos = rows
    .map((video) => ({
      ...video,
      clickThroughRate: video.impressions
        ? Math.round((video.clicks / video.impressions) * 1000) / 10
        : 0,
    }))
    .sort((a, b) => b.views - a.views || b.clicks - a.clicks)
    .slice(0, 10);

  return {
    since: since.toISOString(),
    metrics: {
      impressions,
      views,
      clicks,
      addToCarts,
      purchases,
      clickThroughRate: impressions
        ? Math.round((clicks / impressions) * 1000) / 10
        : 0,
    },
    videos: rankedVideos,
    ...pixelStatus,
  };
}

export async function action({ request }) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  if (formData.get("intent") !== "activate-pixel") {
    return Response.json({ error: "Invalid activation request." }, { status: 400 });
  }

  const currentPixel = await getWebPixelStatus(admin);
  if (currentPixel.error) {
    return Response.json({ error: currentPixel.error }, { status: 403 });
  }
  if (currentPixel.active) {
    return { pixelActive: true };
  }

  const response = await admin.graphql(WEB_PIXEL_CREATE_MUTATION, {
    variables: {
      webPixel: {
        settings: { accountID: session.shop },
      },
    },
  });
  const result = await response.json();
  if (result.errors?.length) {
    return Response.json(
      { error: result.errors.map(({ message }) => message).join(" ") },
      { status: 403 },
    );
  }

  const creation = result.data?.webPixelCreate;
  if (creation?.userErrors?.length) {
    return Response.json(
      { error: creation.userErrors.map(({ message }) => message).join(" ") },
      { status: 400 },
    );
  }
  if (!creation?.webPixel?.id) {
    return Response.json(
      { error: "Shopify did not return a created web pixel." },
      { status: 502 },
    );
  }

  return { pixelActive: true };
}

export default function AnalyticsPage() {
  /** @type {Awaited<ReturnType<typeof loader>>} */
  const { since, metrics, videos, active, error: pixelStatusError } = useLoaderData();
  const pixelFetcher = useFetcher();
  const pixelActive = pixelFetcher.data?.pixelActive ?? active;
  const pixelActivationError = pixelFetcher.data?.error;
  const periodStart = new Date(since).toLocaleDateString();

  return (
    <s-page heading="Analytics" inlineSize="large">
      <s-section heading="Add-to-cart tracking">
        {pixelStatusError ? (
          <p role="alert">
            Could not check the app pixel status: {pixelStatusError} Confirm that
            `read_pixels` is granted and reinstall or reauthorize the app.
          </p>
        ) : pixelActive ? (
          <s-paragraph>
            The app pixel is connected. Add-to-cart tracking still requires
            analytics consent and a visit through a linked video product CTA.
          </s-paragraph>
        ) : (
          <>
            <s-paragraph>
              Connect the app pixel to collect add-to-cart events from linked
              video product pages.
            </s-paragraph>
            <pixelFetcher.Form method="post">
              <input type="hidden" name="intent" value="activate-pixel" />
              <s-button
                type="submit"
                variant="primary"
                disabled={pixelFetcher.state !== "idle"}
              >
                {pixelFetcher.state !== "idle"
                  ? "Connecting…"
                  : "Connect app pixel"}
              </s-button>
            </pixelFetcher.Form>
          </>
        )}
        {pixelActivationError && (
          <p role="alert">{pixelActivationError}</p>
        )}
      </s-section>
      <s-section heading="Video performance">
        <s-paragraph tone="neutral" color="subdued">
          Last 30 days, since {periodStart}
        </s-paragraph>
        <s-grid gridTemplateColumns="repeat(2, minmax(0, 1fr))" gap="base">
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Impressions</s-text>
              <s-heading>{metrics.impressions.toLocaleString()}</s-heading>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Video views</s-text>
              <s-heading>{metrics.views.toLocaleString()}</s-heading>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Product clicks</s-text>
              <s-heading>{metrics.clicks.toLocaleString()}</s-heading>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Click-through rate</s-text>
              <s-heading>{metrics.clickThroughRate}%</s-heading>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Add to carts</s-text>
              <s-heading>{metrics.addToCarts.toLocaleString()}</s-heading>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="base">
              <s-text>Purchases</s-text>
              <s-heading>{metrics.purchases.toLocaleString()}</s-heading>
            </s-stack>
          </s-box>
        </s-grid>
      </s-section>

      <s-section heading="Top videos">
        {videos.length === 0 ? (
          <s-box
            background="subdued"
            border="base"
            borderRadius="base"
            padding="base"
          >
            <s-paragraph>
              No video activity yet. Analytics are recorded after a video is
              visible, played, or interacted with through a linked product.
            </s-paragraph>
          </s-box>
        ) : (
          <s-table variant="auto">
            <s-table-header-row>
              <s-table-header listSlot="primary">Video</s-table-header>
              <s-table-header listSlot="labeled">Impressions</s-table-header>
              <s-table-header listSlot="labeled">Views</s-table-header>
              <s-table-header listSlot="labeled">Product clicks</s-table-header>
              <s-table-header listSlot="labeled">Add to carts</s-table-header>
              <s-table-header listSlot="labeled">Purchases</s-table-header>
              <s-table-header listSlot="labeled">
                Click-through rate
              </s-table-header>
            </s-table-header-row>
            <s-table-body>
              {videos.map((video) => (
                <s-table-row key={video.id}>
                  <s-table-cell>{video.title}</s-table-cell>
                  <s-table-cell>{video.impressions.toLocaleString()}</s-table-cell>
                  <s-table-cell>{video.views.toLocaleString()}</s-table-cell>
                  <s-table-cell>{video.clicks.toLocaleString()}</s-table-cell>
                  <s-table-cell>{video.addToCarts.toLocaleString()}</s-table-cell>
                  <s-table-cell>{video.purchases.toLocaleString()}</s-table-cell>
                  <s-table-cell>{video.clickThroughRate}%</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}
