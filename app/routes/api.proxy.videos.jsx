import prisma from "../db.server";
import { authenticate } from "../shopify.server";

const PRODUCT_QUERY = `#graphql
  query StorefrontProducts($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        title
        handle
        onlineStoreUrl
      }
    }
  }
`;

export async function loader({ request }) {
    const { session, admin } = await authenticate.public.appProxy(request);
    if (!session || !admin) {
        return new Response("Unauthorized", { status: 401 });
    }

    const productId = new URL(request.url).searchParams.get("productId")?.trim() || null;
    if (productId && !/^gid:\/\/shopify\/Product\/\d+$/.test(productId)) {
        return Response.json({ error: "Invalid product ID." }, { status: 400 });
    }

    const shop = await prisma.shop.findUnique({
        where: { shopDomain: session.shop },
        select: { id: true },
    });

    if (!shop) {
        return Response.json({ videos: [] });
    }

    const videos = await prisma.video.findMany({
        where: {
            shopId: shop.id,
            status: "READY",
            ...(productId ? { products: { some: { productId } } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
            id: true,
            title: true,
            videoUrl: true,
            thumbnailUrl: true,
            products: {
                ...(productId ? { where: { productId } } : {}),
                select: {
                    productId: true,
                    positionX: true,
                    positionY: true,
                },
            },
        },
    });

    const productIds = [
        ...new Set(videos.flatMap((video) =>
            video.products.map((product) => product.productId))),
    ];

    const productById = new Map();
    if (productIds.length > 0) {
        const response = await admin.graphql(PRODUCT_QUERY, {
            variables: { ids: productIds },
        });
        const body = await response.json();

        if (!response.ok || body.errors?.length) {
            throw new Error(body.errors?.[0]?.message ?? "Failed to fetch linked products.");
        }

        for (const product of body.data.nodes.filter(Boolean)) {
            productById.set(product.id, product);
        }
    }

    // Debug information
    console.log("productById:", productById);
    console.log("videos:", videos);
    console.log("video.products:", videos.flatMap((video) => video.products));

    return Response.json({
        videos: videos.map((video) => ({
            id: video.id,
            title: video.title,
            videoUrl: video.videoUrl,
            thumbnailUrl: video.thumbnailUrl,
            products: video.products.flatMap((link) => {
                const product = productById.get(link.productId);
                if (!product) {
                    return [];
                }

                const productUrl =
                    product.onlineStoreUrl ?? `https://${session.shop}/products/${product.handle}`;

                return [
                    {
                        productId: product.id,
                        title: product.title,
                        url: productUrl,
                        positionX: link.positionX,
                        positionY: link.positionY,
                    },
                ];
            }),
        })),
    });
}