import { randomUUID } from "node:crypto";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { createUploadUrl, getThumbnailObjectKey } from "../r2.server";

const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
const MAX_THUMBNAIL_SIZE = 2 * 1024 * 1024;
const VIDEO_TYPES = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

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

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const shop = await prisma.shop.upsert({
    where: { shopDomain: session.shop },
    create: { shopDomain: session.shop },
    update: {},
    select: { id: true },
  });

  if (input.purpose === "thumbnail") {
    const videoId = typeof input.videoId === "string" ? input.videoId : "";
    const sizeBytes = Number(input.sizeBytes);
    if (!videoId || !Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_THUMBNAIL_SIZE) {
      return Response.json({ error: "Invalid thumbnail." }, { status: 400 });
    }

    const video = await prisma.video.findFirst({
      where: { id: videoId, shopId: shop.id, status: "PENDING_UPLOAD" },
      select: { id: true },
    });
    if (!video) {
      return Response.json({ error: "Pending video not found." }, { status: 404 });
    }

    const key = getThumbnailObjectKey(shop.id, video.id);
    const uploadUrl = await createUploadUrl(key, "image/jpeg");
    return Response.json({ uploadUrl });
  }

  if (input.purpose !== undefined && input.purpose !== "video") {
    return Response.json({ error: "Invalid upload purpose." }, { status: 400 });
  }

  const title = typeof input.title === "string" ? input.title.trim() : "";
  const contentType = typeof input.contentType === "string" ? input.contentType.trim() : "";
  const sizeBytes = Number(input.sizeBytes);
  const extension = VIDEO_TYPES[contentType];

  if (!title || title.length > 200) {
    return Response.json({ error: "Enter a title up to 200 characters." }, { status: 400 });
  }
  if (!extension) {
    return Response.json({ error: "Supported formats are MP4, MOV, and WebM." }, { status: 400 });
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_VIDEO_SIZE) {
    return Response.json({ error: "The video must be between 1 byte and 100 MB." }, { status: 400 });
  }

  const videoId = randomUUID();
  const objectKey = `${shop.id}/videos/${videoId}.${extension}`;
  const uploadUrl = await createUploadUrl(objectKey, contentType);

  await prisma.video.create({
    data: {
      id: videoId,
      shopId: shop.id,
      title,
      contentType,
      sizeBytes,
      status: "PENDING_UPLOAD",
      objectKey,
    },
  });

  return Response.json({ videoId, uploadUrl });
}