import { useState } from "react";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { deleteObject, getThumbnailObjectKey } from "../r2.server";
import { uploadVideo } from "../video-upload";

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = await prisma.shop.upsert({
    where: { shopDomain: session.shop },
    create: { shopDomain: session.shop },
    update: {},
    select: { id: true },
  });

  const videos = await prisma.video.findMany({
    where: { shopId: shop.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      videoUrl: true,
      thumbnailUrl: true,
      status: true,
      createdAt: true,
    },
  });

  return { videos };
}

export async function action({ request }) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const videoId = formData.get("videoId");
  if (formData.get("intent") !== "delete" || typeof videoId !== "string" || !videoId) {
    return Response.json({ error: "Invalid delete request." }, { status: 400 });
  }

  const video = await prisma.video.findFirst({
    where: { id: videoId, shop: { shopDomain: session.shop } },
    select: { id: true, shopId: true, objectKey: true },
  });
  if (!video) {
    return Response.json({ error: "Video not found." }, { status: 404 });
  }

  await Promise.all([
    deleteObject(video.objectKey),
    deleteObject(getThumbnailObjectKey(video.shopId, video.id)),
  ]);
  await prisma.video.delete({ where: { id: video.id } });

  return Response.json({ deletedVideoId: video.id });
}

export default function VideosPage() {
  const { videos } = useLoaderData();
  const revalidator = useRevalidator();
  const deleteFetcher = useFetcher();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function handleUpload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError("");
    setMessage("");
    if (!file) {
      setError("Choose a video to upload.");
      return;
    }

    setBusy(true);
    try {
      const video = await uploadVideo(file, title);
      setMessage(`Uploaded "${video.title}".`);
      setTitle("");
      setFile(null);
      form.reset();
      revalidator.revalidate();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <s-page heading="Videos">
      <s-section heading="Upload a shoppable video">
        <form onSubmit={handleUpload}>
          <label>
            Title
            <input
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              required
              value={title}
            />
          </label>
          <label>
            Video file (MP4, MOV, or WebM; up to 100 MB)
            <input
              accept="video/mp4,video/quicktime,video/webm"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
              type="file"
            />
          </label>
          <button disabled={busy} type="submit">
            {busy ? "Uploading…" : "Upload video"}
          </button>
        </form>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </s-section>

      <s-section heading="Your videos">
        {deleteFetcher.data?.error && <p role="alert">{deleteFetcher.data.error}</p>}
        {videos.length === 0 ? (
          <p>No videos uploaded yet.</p>
        ) : (
          <ul>
            {videos.map((video) => (
              <li key={video.id}>
                <strong>{video.title}</strong> — {video.status}
                {video.status === "READY" && video.videoUrl && (
                  <>
                    {video.thumbnailUrl && (
                      <img alt={`${video.title} thumbnail`} src={video.thumbnailUrl} width="240" />
                    )}
                    <a href={video.videoUrl} rel="noreferrer" target="_blank">
                      Watch video
                    </a>
                  </>
                )}
                <deleteFetcher.Form method="post">
                  <input name="intent" type="hidden" value="delete" />
                  <input name="videoId" type="hidden" value={video.id} />
                  <button disabled={deleteFetcher.state !== "idle"} type="submit">
                    Delete
                  </button>
                </deleteFetcher.Form>
              </li>
            ))}
          </ul>
        )}
      </s-section>
    </s-page>
  );
}
