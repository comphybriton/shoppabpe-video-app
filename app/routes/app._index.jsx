import { redirect } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";

export async function loader({ request }) {
  await authenticate.admin(request);
  const url = new URL(request.url);
  throw redirect(`/app/videos${url.search}`);
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
