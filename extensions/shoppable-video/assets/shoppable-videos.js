const trackedImpressions = new Set();
const trackedViews = new Set();
const pendingImpressions = new Set();
const pendingViews = new Set();
const cardTracking = new WeakMap();
const visibleCards = new Set();

function loadCustomerPrivacyApi() {
  return new Promise((resolve) => {
    const shopify = window.Shopify;
    if (!shopify || typeof shopify.loadFeatures !== "function") {
      console.error("Shopify Customer Privacy API loader is unavailable.");
      resolve(null);
      return;
    }

    try {
      shopify.loadFeatures(
        [{ name: "consent-tracking-api", version: "1.0" }],
        (error) => {
          if (error) {
            console.error("Could not load Shopify Customer Privacy API", error);
            resolve(null);
            return;
          }

          const customerPrivacy = shopify.customerPrivacy;
          if (
            !customerPrivacy ||
            typeof customerPrivacy.analyticsProcessingAllowed !== "function"
          ) {
            console.error("Shopify Customer Privacy API did not initialize.");
            resolve(null);
            return;
          }

          resolve(customerPrivacy);
        },
      );
    } catch (error) {
      console.error("Could not load Shopify Customer Privacy API", error);
      resolve(null);
    }
  });
}

const customerPrivacyReady = loadCustomerPrivacyApi();

async function trackVideoEvent(root, videoId, type, productId) {
  const customerPrivacy = await customerPrivacyReady;
  if (!customerPrivacy) return false;

  try {
    if (!customerPrivacy.analyticsProcessingAllowed()) return false;
  } catch (error) {
    console.error("Could not check Shopify analytics consent", error);
    return false;
  }

  if (!root.dataset.eventUrl) {
    console.error("Video analytics endpoint is missing.");
    return false;
  }

  const payload = {
    eventId: crypto.randomUUID(),
    videoId,
    type,
    ...(productId ? { productId } : {}),
  };

  return fetch(root.dataset.eventUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    keepalive: true,
    body: JSON.stringify(payload),
  })
    .then((response) => {
      if (!response.ok) {
        console.error("Video analytics event was rejected", response.status);
        return false;
      }
      return true;
    })
    .catch((error) => {
      console.error("Could not send video analytics event", error);
      return false;
    });
}

async function trackImpression(card) {
  const tracking = cardTracking.get(card);
  if (!tracking) return;
  if (trackedImpressions.has(tracking.videoId)) {
    visibleCards.delete(card);
    impressionObserver?.unobserve(card);
    return;
  }
  if (pendingImpressions.has(tracking.videoId)) return;

  pendingImpressions.add(tracking.videoId);
  const tracked = await trackVideoEvent(
    tracking.root,
    tracking.videoId,
    "IMPRESSION",
  );
  pendingImpressions.delete(tracking.videoId);

  if (tracked) {
    trackedImpressions.add(tracking.videoId);
    visibleCards.delete(card);
    impressionObserver?.unobserve(card);
  }
}

const impressionObserver =
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
              visibleCards.add(entry.target);
              void trackImpression(entry.target);
            } else {
              visibleCards.delete(entry.target);
            }
          }
        },
        { threshold: [0, 0.5] },
      );

document.addEventListener("visitorConsentCollected", () => {
  for (const card of visibleCards) {
    void trackImpression(card);
  }
});

async function saveVideoAttribution(videoId, productId) {
  const response = await fetch(
    `${window.Shopify.routes.root}cart/update.js`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attributes: {
          shoppable_video_id: videoId,
          shoppable_video_product_id: productId,
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`Could not save video attribution: ${response.status}`);
  }
}

function setupProductAttribution() {
  const productRoot = document.querySelector(
    ".shoppable-videos--floating[data-product-id]",
  );
  if (!productRoot) return;

  const params = new URLSearchParams(window.location.search);
  const videoId = params.get("shoppable_video_id");
  const productId = params.get("shoppable_video_product_id");
  if (!videoId || !productId || productId !== productRoot.dataset.productId) {
    return;
  }

  const productNumericId = productId.split("/").pop();
  const pendingForms = new WeakSet();
  const resubmittingForms = new WeakSet();

  document.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      if (resubmittingForms.has(form)) {
        resubmittingForms.delete(form);
        return;
      }

      const actionPath = new URL(form.action, window.location.origin).pathname;
      if (!/\/cart\/add(?:\.js)?$/.test(actionPath)) return;

      const formProductId = form.querySelector('input[name="product-id"]')?.value;
      if (formProductId !== productNumericId) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      if (pendingForms.has(form)) return;
      pendingForms.add(form);

      const submitter = event.submitter;
      void saveVideoAttribution(videoId, productId)
        .catch((error) => {
          console.error("Could not save shoppable-video cart attribution", error);
        })
        .finally(() => {
          pendingForms.delete(form);
          resubmittingForms.add(form);
          form.requestSubmit(submitter ?? undefined);
          queueMicrotask(() => resubmittingForms.delete(form));
        });
    },
    true,
  );
}

async function loadVideos(root) {
  const list = root.querySelector("[data-video-list]");
  const status = root.querySelector("[data-status]");
  const isFloating = root.classList.contains("shoppable-videos--floating");

  root.querySelector("[data-close]")?.addEventListener("click", () => {
    root.querySelectorAll("video").forEach((player) => player.pause());
    root.hidden = true;
  });

  try {
    const feedUrl = new URL(root.dataset.feedUrl, window.location.origin);
    if (root.dataset.productId) {
      feedUrl.searchParams.set("productId", root.dataset.productId);
    }

    const response = await fetch(feedUrl, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Feed returned ${response.status}`);

    const data = await response.json();
    if (!Array.isArray(data.videos)) throw new Error("Invalid video feed.");

    if (!data.videos.length) {
      if (isFloating) {
        root.hidden = true;
        return;
      }
      status.textContent = root.dataset.emptyText;
      return;
    }

    const cards = document.createDocumentFragment();
    const cardsToObserve = [];
    const videos = isFloating ? data.videos.slice(0, 1) : data.videos;

    for (const video of videos) {
      const card = document.createElement("article");
      card.className = "shoppable-videos__card";
      cardTracking.set(card, { root, videoId: video.id });
      cardsToObserve.push(card);

      const player = document.createElement("video");
      player.src = video.videoUrl;
      player.poster = video.thumbnailUrl;
      player.playsInline = true;
      player.preload = isFloating ? "metadata" : "none";
      player.controls = !isFloating;

      if (isFloating) {
        player.autoplay = true;
        player.muted = true;
        player.loop = true;
      }

      card.append(player);
      player.addEventListener("play", () => {
        if (trackedViews.has(video.id) || pendingViews.has(video.id)) return;

        pendingViews.add(video.id);
        void trackVideoEvent(root, video.id, "VIEW").then((tracked) => {
          pendingViews.delete(video.id);
          if (tracked) trackedViews.add(video.id);
        });
      });

      if (isFloating) {
        const controls = document.createElement("div");
        controls.className = "shoppable-videos__floating-controls";

        const playToggle = document.createElement("button");
        playToggle.className = "shoppable-videos__control";
        playToggle.type = "button";
        playToggle.setAttribute("aria-label", root.dataset.playLabel);
        playToggle.textContent = "▶";
        playToggle.addEventListener("click", () => {
          if (player.paused) {
            void player
              .play()
              .catch((error) => console.error("Could not start video playback", error));
          } else {
            player.pause();
          }
        });
        player.addEventListener("play", () => {
          playToggle.textContent = "Ⅱ";
          playToggle.setAttribute("aria-label", root.dataset.pauseLabel);
        });
        player.addEventListener("pause", () => {
          playToggle.textContent = "▶";
          playToggle.setAttribute("aria-label", root.dataset.playLabel);
        });

        const muteToggle = document.createElement("button");
        muteToggle.className = "shoppable-videos__control";
        muteToggle.type = "button";
        muteToggle.setAttribute("aria-label", root.dataset.unmuteLabel);
        muteToggle.textContent = "♪";
        muteToggle.addEventListener("click", () => {
          player.muted = !player.muted;
          muteToggle.setAttribute(
            "aria-label",
            player.muted ? root.dataset.unmuteLabel : root.dataset.muteLabel,
          );
          muteToggle.textContent = player.muted ? "♪" : "♫";
        });

        controls.append(playToggle, muteToggle);
        card.append(controls);
      }

      for (const product of video.products) {
        const tag = document.createElement("a");
        tag.className = "shoppable-videos__tag";
        const productUrl = new URL(product.url, window.location.origin);
        productUrl.searchParams.set("shoppable_video_id", video.id);
        productUrl.searchParams.set(
          "shoppable_video_product_id",
          product.productId,
        );
        tag.href = productUrl.toString();
        tag.addEventListener("click", (event) => {
          void trackVideoEvent(root, video.id, "CLICK", product.productId);

          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          ) {
            return;
          }

          event.preventDefault();
          const destination = tag.href;
          void saveVideoAttribution(video.id, product.productId)
            .catch((error) => {
              console.error("Could not save shoppable-video cart attribution", error);
            })
            .finally(() => {
              window.location.assign(destination);
            });
        });

        const title = document.createElement("span");
        title.className = "shoppable-videos__tag-title";
        title.textContent = product.title;

        const action = document.createElement("span");
        action.className = "shoppable-videos__tag-action";
        action.textContent = root.dataset.shopNowText;

        tag.append(title, action);
        card.append(tag);
      }

      cards.append(card);
    }

    list.replaceChildren(cards);
    if (impressionObserver) {
      for (const card of cardsToObserve) {
        impressionObserver.observe(card);
      }
    }
    status.textContent = "";
  } catch (error) {
    console.error("Could not load shoppable videos", error);
    status.textContent = root.dataset.errorText;
    if (isFloating) {
      root.classList.add("shoppable-videos--error");
    }
  }
}

for (const root of document.querySelectorAll("[data-shoppable-videos]")) {
  void loadVideos(root);
}

setupProductAttribution();