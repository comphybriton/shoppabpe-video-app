const WEB_PIXEL_QUERY = `#graphql
  query CurrentAppWebPixel {
    webPixel {
      id
      settings
    }
  }
`;

const MISSING_WEB_PIXEL_MESSAGE = "No web pixel was found for this app.";

export async function getWebPixelStatus(admin) {
  let response;
  try {
    response = await admin.graphql(WEB_PIXEL_QUERY);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === MISSING_WEB_PIXEL_MESSAGE
    ) {
      return { active: false, error: null };
    }

    throw error;
  }

  const result = await response.json();
  if (result.errors?.length) {
    return {
      active: false,
      error: result.errors.map(({ message }) => message).join(" "),
    };
  }

  return {
    active: Boolean(result.data?.webPixel?.id),
    error: null,
  };
}
