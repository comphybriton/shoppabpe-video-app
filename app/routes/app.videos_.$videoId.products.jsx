import { Form, useFetcher, useLoaderData } from "react-router";
import styles from "../styles/video-pages.module.css";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

const PRODUCTS_QUERY = `#graphql
    query VideoProductPicker($first: Int!, $after: String, $query: String) {
        products(first: $first, after: $after, query: $query, sortKey: TITLE) {
            edges {
                cursor
                node {
                    id
                    title
                    handle
                }
            }         
            pageInfo {
                hasNextPage
                endCursor
            }
        }
    }
`;

const VERIFY_PRODUCT_QUERY = `#graphql
    query VerifyVideoProduct($id: [ID!]!) {
        nodes(ids: $id) {
            ... on Product {
                id
            }
        }
    }
`;

async function adminData(admin, query, variables) {
    const response = await admin.graphql(query, { variables });
    const body = await response.json();

    if (!response.ok || body.errors?.length) {
        const message = body.errors?.[0]?.message || "Unknown error";
        throw new Error(message);
    }

    return body.data;
}

async function findVideoForShop(videoId, shopDomain) {
    return prisma.video.findFirst({
        where: {
            id: videoId,
            shop: { shopDomain }
        },
        select: {
            id: true,
            title: true
        }
    });
}

export async function loader({ request, params }) {
    const { session, admin } = await authenticate.admin(request);
    const video = await findVideoForShop(params.videoId, session.shop);

    if (!video) {
        throw new Response("Not Found", { status: 404 });
    }

    const url = new URL(request.url);
    const search = url.searchParams.get("q")?.trim() || "";
    const after = url.searchParams.get("after") || null;

    const data = await adminData(admin, PRODUCTS_QUERY, {
        first: 20,
        after,
        query: search
    });

    const links = await prisma.videoProduct.findMany({
        where: {
            videoId: video.id
        },
        select: {
            productId: true
        }
    });

    // Log the data for debugging
    console.log("Video:", video);
    console.log("Search:", search);
    console.log("Products data:", data.products.edges);
    console.log("Has next page:", data.products.pageInfo.hasNextPage);
    console.log("End cursor:", data.products.pageInfo.endCursor);
    console.log("Linked product IDs:", links.map(link => link.productId));

    return {
        video,
        search,
        products: data.products.edges.map(edge => edge.node),
        hasNextPage: data.products.pageInfo.hasNextPage,
        endCursor: data.products.pageInfo.endCursor,
        linkedProductIds: links.map(link => link.productId)
    };
}

export async function action({ request, params }) {
    const { session, admin } = await authenticate.admin(request);
    const video = await findVideoForShop(params.videoId, session.shop);

    if (!video) {
        throw new Response("Not Found", { status: 404 });
    }

    const formData = await request.formData();
    const intent = formData.get("intent");
    const productId = formData.get("productId");

    console.log("Action intent:", intent);
    console.log("Action product ID:", productId);

    if (!["link", "unlink"].includes(intent) || typeof productId !== "string" || !productId) {
        throw new Response("Bad Request", { status: 400 });
    }

    // Link product
    if (intent === "link") {
        const data = await adminData(admin, VERIFY_PRODUCT_QUERY, { id: [productId] });
        if (!data.nodes.some(node => node?.id === productId)) {
            throw new Response("Product not found.", { status: 400 });
        }

        await prisma.videoProduct.upsert({
            where: {
                videoId_productId: { videoId: video.id, productId }
            },
            create: {
                videoId: video.id,
                productId,
                positionX: 50,
                positionY: 75
            },
            update: {}
        });
    } else {
        // Unlink product
        await prisma.videoProduct.deleteMany({
            where: {
                videoId: video.id,
                productId
            }
        });
    }

    return Response.json({ ok: true });
}

export default function VideoProductsPage() {
    const { video, search, products, hasNextPage, endCursor, linkedProductIds } = useLoaderData();
    const fetcher = useFetcher();

    console.log("-Video:", video);
    console.log("-Search:", search);
    console.log("-Products:", products);
    console.log("-Has next page:", hasNextPage);
    console.log("-End cursor:", endCursor);
    console.log("-Linked product IDs:", linkedProductIds);

    return (
        <s-page heading={`Products for ${video.title}`} inlineSize="large">
            <s-section heading="Product catalog">
                <Form className={styles.searchForm} method="get">
                    <label className={styles.field}>
                        <span className={styles.fieldLabel}>Search products</span>
                        <input
                            className={styles.textInput}
                            defaultValue={search}
                            name="q"
                            placeholder="Search by product title"
                            type="search"
                        />
                    </label>
                    <s-button type="submit" variant="primary">Search</s-button>
                </Form>

                {fetcher.data?.error && (
                    <p className={styles.errorMessage} role="alert">
                        {fetcher.data.error}
                    </p>
                )}

                {products.length === 0 ? (
                    <s-box
                        background="subdued"
                        border="base"
                        borderRadius="base"
                        className={styles.emptyState}
                        padding="base"
                    >
                        <s-heading>No products found</s-heading>
                        <s-paragraph>Try another search term.</s-paragraph>
                    </s-box>
                ) : (
                    <ul className={styles.productList}>
                        {products.map((product) => {
                            const linked = linkedProductIds.includes(product.id);

                            return (
                                <li key={product.id}>
                                    <s-box
                                        background="base"
                                        border="base"
                                        borderRadius="base"
                                        className={styles.productRow}
                                        padding="base"
                                    >
                                        <div className={styles.productInfo}>
                                            <s-text type="strong">{product.title}</s-text>
                                            <span className={styles.productHandle}>
                                                {product.handle}
                                            </span>
                                        </div>
                                        <div className={styles.productActions}>
                                            {linked && <s-badge tone="success">Linked</s-badge>}
                                            <fetcher.Form
                                                className={styles.productForm}
                                                method="post"
                                            >
                                                <input
                                                    name="intent"
                                                    type="hidden"
                                                    value={linked ? "unlink" : "link"}
                                                />
                                                <input
                                                    name="productId"
                                                    type="hidden"
                                                    value={product.id}
                                                />
                                                <s-button
                                                    disabled={fetcher.state !== "idle"}
                                                    type="submit"
                                                    variant={linked ? "secondary" : "primary"}
                                                >
                                                    {linked ? "Unlink" : "Link product"}
                                                </s-button>
                                            </fetcher.Form>
                                        </div>
                                    </s-box>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {hasNextPage && (
                    <div className={styles.pagination}>
                        <s-link
                            href={`/app/videos/${video.id}/products?q=${encodeURIComponent(search)}&after=${encodeURIComponent(endCursor)}`}
                        >
                            Next products
                        </s-link>
                    </div>
                )}
            </s-section>
        </s-page>
    );
}


