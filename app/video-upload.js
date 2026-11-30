export async function makeThumbnail(file, timeSeconds = 1) {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");

  try {
    video.preload = "metadata";
    video.muted = true;
    video.src = objectUrl;

    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Could not read the video for a thumbnail."));
    });

    if (!Number.isFinite(video.duration) || video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error("The video does not contain usable thumbnail metadata.");
    }

    const seekTime = Math.min(timeSeconds, Math.max(0, video.duration / 2));
    if (seekTime > 0) {
      await new Promise((resolve, reject) => {
        video.addEventListener("seeked", resolve, { once: true });
        video.onerror = () => reject(new Error("Could not seek to a thumbnail frame."));
        video.currentTime = seekTime;
      });
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create a thumbnail canvas.");

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Thumbnail encoding failed."))),
        "image/jpeg",
        0.85,
      );
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || `Request failed (${response.status}).`);
  }
  return result;
}

async function putObject(uploadUrl, contentType, body) {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body,
  });
  if (!response.ok) {
    throw new Error(`R2 upload failed (${response.status}). Check the bucket CORS configuration.`);
  }
}

export async function uploadVideo(file, title) {
  const thumbnail = await makeThumbnail(file);
  const started = await postJson("/app/videos/upload-url", {
    title,
    contentType: file.type,
    sizeBytes: file.size,
    purpose: "video",
  });

  await putObject(started.uploadUrl, file.type, file);

  const thumbnailUpload = await postJson("/app/videos/upload-url", {
    purpose: "thumbnail",
    videoId: started.videoId,
    sizeBytes: thumbnail.size,
  });
  await putObject(thumbnailUpload.uploadUrl, "image/jpeg", thumbnail);

  const completed = await postJson("/app/videos/complete", {
    videoId: started.videoId,
  });
  return completed.video;
}
