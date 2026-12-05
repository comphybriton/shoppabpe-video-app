async function loadVideos(root) {
  const list = root.querySelector("[data-video-list]");
  const status = root.querySelector("[data-status]");

  try {
    const response = await fetch(root.dataset.feedUrl, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Feed returned ${response.status}`);

    const data = await response.json();
    if (!Array.isArray(data.videos)) throw new Error("Invalid video feed.");

    if (!data.videos.length) {
      status.textContent = root.dataset.emptyText;
      return;
    }

    const cards = document.createDocumentFragment();

    for (const video of data.videos) {
      const card = document.createElement("article");
      card.className = "shoppable-videos__card";

      const player = document.createElement("video");
      player.src = video.videoUrl;
      player.poster = video.thumbnailUrl;
      player.controls = true;
      player.playsInline = true;
      player.preload = "none";
      card.append(player);

      for (const product of video.products) {
        const tag = document.createElement("a");
        tag.className = "shoppable-videos__tag";
        tag.href = product.url;

        const title = document.createElement("span");
        title.className = "shoppable-videos__tag-title";
        title.textContent = product.title;

        const action = document.createElement("span");
        action.className = "shoppable-videos__tag-action";
        action.textContent = root.dataset.shopNowText;

        tag.append(title, action);
        card.append(tag);
      }

      // const title = document.createElement("h3");
      // title.textContent = video.title;
      // card.append(title);
      cards.append(card);
    }

    list.replaceChildren(cards);
    status.textContent = "";
  } catch (error) {
    console.error("Could not load shoppable videos", error);
    status.textContent = root.dataset.errorText;
  }
}

for (const root of document.querySelectorAll("[data-shoppable-videos]")) {
  void loadVideos(root);
}