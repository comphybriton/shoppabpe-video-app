import { useState } from "react";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import styles from "../styles/video-pages.module.css";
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
    <s-page heading="Videos" inlineSize="large">
      <s-section heading="Upload a shoppable video">
        <form className={styles.uploadForm} onSubmit={handleUpload}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Title</span>
            <input
              className={styles.textInput}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              required
              value={title}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>
              Video file (MP4, MOV, or WebM; up to 100 MB)
            </span>
            <input
              className={styles.fileInput}
              accept="video/mp4,video/quicktime,video/webm"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
              type="file"
            />
          </label>
          <s-button disabled={busy} type="submit" variant="primary">
            {busy ? "Uploading…" : "Upload video"}
          </s-button>
        </form>
        {message && (
          <p className={styles.successMessage} role="status">
            {message}
          </p>
        )}
        {error && (
          <p className={styles.errorMessage} role="alert">
            {error}
          </p>
        )}
      </s-section>

      <s-section heading="Your videos">
        {deleteFetcher.data?.error && (
          <p className={styles.errorMessage} role="alert">
            {deleteFetcher.data.error}
          </p>
        )}
        {videos.length === 0 ? (
          <s-box
            background="subdued"
            border="base"
            borderRadius="base"
            className={styles.emptyState}
            padding="base"
          >
            <s-heading>No videos uploaded yet</s-heading>
            <s-paragraph>Upload a video to start linking products.</s-paragraph>
          </s-box>
        ) : (
          <ul className={styles.videoList}>
            {videos.map((video) => (
              <li key={video.id}>
                <s-box
                  background="base"
                  border="base"
                  borderRadius="base"
                  className={styles.videoCard}
                  padding="base"
                >
                  {video.thumbnailUrl ? (
                    <img
                      alt={`${video.title} thumbnail`}
                      className={styles.videoThumbnail}
                      loading="lazy"
                      src={video.thumbnailUrl}
                    />
                  ) : (
                    <div aria-hidden="true" className={styles.thumbnailPlaceholder} />
                  )}
                  <div className={styles.videoDetails}>
                    <div className={styles.videoHeading}>
                      <h3 className={styles.videoTitle}>{video.title}</h3>
                      <s-badge
                        tone={
                          video.status === "READY"
                            ? "success"
                            : video.status === "FAILED"
                              ? "critical"
                              : "warning"
                        }
                      >
                        {video.status}
                      </s-badge>
                    </div>
                    {video.status === "READY" && video.videoUrl && (
                      <div className={styles.videoActions}>
                        <s-link href={video.videoUrl} rel="noreferrer" target="_blank">
                          Watch video
                        </s-link>
                        <s-link href={`/app/videos/${video.id}/products`}>
                          Manage products
                        </s-link>
                      </div>
                    )}
                    <deleteFetcher.Form className={styles.deleteForm} method="post">
                      <input name="intent" type="hidden" value="delete" />
                      <input name="videoId" type="hidden" value={video.id} />
                      <s-button
                        disabled={deleteFetcher.state !== "idle"}
                        type="submit"
                        variant="secondary"
                      >
                        Delete video
                      </s-button>
                    </deleteFetcher.Form>
                  </div>
                </s-box>
              </li>
            ))}
          </ul>
        )}
      </s-section>
    </s-page>
  );
}
