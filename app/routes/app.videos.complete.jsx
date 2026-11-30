import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  deleteObject,
  getPublicUrl,
  getThumbnailObjectKey,
  inspectObject,
} from "../r2.server";

export async function action({ request }) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  const { session } = await authenticate.admin(request);
  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const videoId = typeof input?.videoId === "string" ? input.videoId.trim() : "";
  if (!videoId) {
    return Response.json({ error: "A video ID is required." }, { status: 400 });
  }

  const video = await prisma.video.findFirst({
    where: {
      id: videoId,
      shop: { shopDomain: session.shop },
    },
  });
  if (!video) {
    return Response.json({ error: "Video not found." }, { status: 404 });
  }
  if (video.status === "READY") {
    return Response.json({ video });
  }
  if (video.status !== "PENDING_UPLOAD") {
    return Response.json({ error: "This video cannot be completed." }, { status: 409 });
  }

  const thumbnailKey = getThumbnailObjectKey(video.shopId, video.id);
  let media;
  let thumbnail;
  try {
    [media, thumbnail] = await Promise.all([
      inspectObject(video.objectKey),
      inspectObject(thumbnailKey),
    ]);
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound" || error?.name === "NoSuchKey") {
      return Response.json({ error: "Upload the video and its thumbnail before completing." }, { status: 409 });
    }
    throw error;
  }

  const mediaIsValid =
    media.ContentType === video.contentType &&
    media.ContentLength === video.sizeBytes &&
    media.ContentLength > 0 &&
    media.ContentLength <= 100 * 1024 * 1024;
  const thumbnailIsValid =
    thumbnail.ContentType === "image/jpeg" &&
    thumbnail.ContentLength > 0 &&
    thumbnail.ContentLength <= 2 * 1024 * 1024;

  if (!mediaIsValid || !thumbnailIsValid) {
    await Promise.all([deleteObject(video.objectKey), deleteObject(thumbnailKey)]);
    await prisma.video.update({
      where: { id: video.id },
      data: { status: "FAILED" },
    });
    return Response.json({ error: "The uploaded file did not match the requested type or size." }, { status: 400 });
  }

  const readyVideo = await prisma.video.update({
    where: { id: video.id },
    data: {
      status: "READY",
      videoUrl: getPublicUrl(video.objectKey),
      thumbnailUrl: getPublicUrl(thumbnailKey),
    },
  });

  return Response.json({ video: readyVideo });
}