function parseVideoAttribution(pageUrl) {
  if (typeof pageUrl !== "string") return null;

  try {
    const params = new URL(pageUrl).searchParams;
    const videoId = params.get("shoppable_video_id");
    const productId = params.get("shoppable_video_product_id");
    if (!videoId || !productId) return null;

    return { videoId, productId };
  } catch {
    return null;
  }
}

function normalizeProductId(productId) {
  if (typeof productId !== "string") return null;
  if (/^gid:\/\/shopify\/Product\/\d+$/.test(productId)) return productId;
  if (/^\d+$/.test(productId)) return `gid://shopify/Product/${productId}`;
  return null;
}

export function resolveVideoAttribution(pageUrls, expectedProductId) {
  const candidates = pageUrls.map(parseVideoAttribution).filter(Boolean);
  const normalizedExpectedProductId = normalizeProductId(expectedProductId);
  const matchingCandidate = normalizedExpectedProductId
    ? candidates.find(
        (candidate) =>
          normalizeProductId(candidate.productId) ===
          normalizedExpectedProductId,
      )
    : null;
  const attribution = matchingCandidate
    ? {
        ...matchingCandidate,
        productId: normalizeProductId(matchingCandidate.productId),
      }
    : null;

  return {
    attribution,
    hasAttribution: candidates.length > 0,
    hasProductMatch: Boolean(attribution),
    candidateProductIds: [...new Set(candidates.map((candidate) => candidate.productId))],
  };
}
