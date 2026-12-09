# Shopify Shoppable Video App (Whatmore-Like) - Implementation Plan

## Project Goal

Build a Shopify app similar to Whatmore Live using:

- Shopify App 5.x
- React Router v7
- Prisma ORM
- PostgreSQL
- Vercel
- Cloudflare R2

---

# MVP Scope

## Build First

✅ Video Upload
✅ Product Linking
✅ Video Widget
✅ Product Tag Overlay
✅ Analytics
✅ Shopify Billing

## Build Later

❌ Live Streaming
❌ Creator Marketplace
❌ AI Features
❌ Advanced Analytics

Estimated MVP timeline: 8–12 weeks.

---

# Recommended Tech Stack

## Backend

```txt
Shopify App 5.x
React Router v7
Node.js 22 LTS
Prisma
PostgreSQL
Vercel
```

## Database

```txt
Vercel Postgres
or
Supabase Postgres
```

## Video Storage

```txt
Cloudflare R2
```

Why R2?

- No egress fee
- Cheap video storage
- S3 compatible

Alternative:

```txt
AWS S3
```

---

# High-Level Architecture

```txt
Merchant
    │
    ▼
Shopify Admin
    │
    ▼
Embedded App
    │
    ▼
React Router
    │
 ┌──┴──┐
 │Prisma│
 └──┬──┘
    │
Postgres
    │
 ┌──┴──┐
 │ R2 │
 └──┬──┘
    │
Video Files
```

## Storefront

```txt
Storefront
    │
App Embed
    │
Video Widget JS
    │
App Proxy API
```

---

# Database Design

## Shop

```prisma
model Shop {
  id           String   @id @default(cuid())
  shopDomain   String   @unique

  videos       Video[]

  createdAt    DateTime @default(now())
}
```

## Video

```prisma
model Video {
  id            String      @id @default(cuid())

  shopId        String
  shop          Shop        @relation(fields:[shopId],references:[id])

  title         String
  videoUrl      String
  thumbnailUrl  String

  views         Int @default(0)

  products      VideoProduct[]

  createdAt     DateTime @default(now())
}
```

## Product Mapping

```prisma
model VideoProduct {
  id          String @id @default(cuid())

  videoId     String
  video       Video @relation(fields:[videoId],references:[id])

  productId   String

  positionX   Float
  positionY   Float
}
```

Example:

```txt
x = 35%
y = 70%
```

## Analytics

```prisma
model VideoEvent {
  id          String @id @default(cuid())

  videoId     String

  type        VideoEventType

  createdAt   DateTime @default(now())
}

enum VideoEventType {
  VIEW
  CLICK
  ADD_TO_CART
  PURCHASE
}
```

---

# Shopify App Features

## Admin Dashboard Pages

```txt
Dashboard
Videos
Analytics
Settings
Billing
```

## Routes

```txt
/app
/app/videos
/app/videos/new
/app/videos/:id
/app/analytics
/app/settings
```

---

# Video Upload Flow

Supported formats:

```txt
.mp4
.mov
.webm
```

Frontend:

```tsx
<DropZone />
```

Upload Strategy:

```txt
Cloudflare R2 Signed URL
```

Flow:

```txt
Browser
  ↓
Request Upload URL
  ↓
R2
  ↓
Upload Directly
```

Avoid uploading large videos through Node.js.

---

# Product Selection

Use Shopify GraphQL Admin API.

Example:

```graphql
query {
  products(first: 50) {
    nodes {
      id
      title
      featuredImage {
        url
      }
    }
  }
}
```

---

# Theme App Extension

Generate:

```bash
shopify app generate extension
```

Choose:

```txt
Theme App Extension
```

Merchant can place blocks on:

```txt
Homepage
Collection Pages
Product Pages
```

Example schema:

```liquid
{% schema %}
{
  "name": "Shoppable Videos",
  "target": "section"
}
{% endschema %}
```

---

# Storefront Widget

## Video Carousel

Instagram-style reels.

```txt
○ ○ ○ ○ ○
```

Component:

```tsx
<VideoCarousel />
```

## Video Modal

Open fullscreen popup when clicked.

---

# Product Tags Overlay

```txt
Video
 ┌────────────┐
 │            │
 │     ● Shoe │
 │            │
 └────────────┘
```

Coordinates stored in database:

```txt
35%
60%
```

Merchant can drag and drop tags.

Data model:

```prisma
positionX
positionY
```

---

# Public APIs

## Videos Feed

```txt
/api/public/videos
```

Response:

```json
[
  {
    "id": "123",
    "title": "Summer Collection",
    "thumbnail": "..."
  }
]
```

---

# Shopify App Proxy

Configure:

```txt
apps/videos/feed
```

Storefront request:

```txt
https://store.com/apps/videos/feed
```

Benefits:

- Faster
- Secure
- Shop scoped

---

# Analytics Tracking

Track events:

```txt
IMPRESSION
VIEW
CLICK
ADD_TO_CART
PURCHASE
```

The initial analytics implementation records `IMPRESSION` when at least half of a video card is visible, `VIEW` when playback starts, and `CLICK` when a linked product is selected. Events are sent through the authenticated app proxy, deduplicated by event ID, and displayed on the embedded app's Analytics page for the last 30 days. Storefront tracking must respect Shopify's Customer Privacy API.

`ADD_TO_CART` and `PURCHASE` use separate collection paths. The Web Pixel records add-to-cart events only when the product page URL carries the video attribution parameters and the product is linked to that video. Paid orders are recorded from the authenticated `orders/paid` webhook after matching the order's `note_attributes`, order line item, shop, video, and linked product. Webhook event keys make retries idempotent. Do not treat browser-submitted purchase values as authoritative revenue.

Example request:

```javascript
POST /apps/shoppable-videos/events

{
  "eventId": "e94e10af-63f6-4bab-8474-7021ff1fab19",
  "videoId": "video-id",
  "type": "VIEW"
}
```

---

# Purchase Attribution

The storefront product CTA writes `shoppable_video_id` and `shoppable_video_product_id` to cart attributes before navigating to the product URL, which also carries those values as query parameters for the Web Pixel. On that product page, the extension also saves the same attributes before allowing the standard product form to add the matching product to cart. The pixel posts consented `product_added_to_cart` events to `/api/pixel/events`; the server validates that the video belongs to the submitted shop and is linked to the product.

The app pixel must be connected once per store from the Analytics page. This uses Shopify's `webPixelCreate` mutation; the app requires `read_pixels`, `write_pixels`, and `read_customer_events` scopes. Merchants must grant newly requested scopes by reauthorizing the app.

These are cart-level attributes (not line item properties or the order's Notes field). The order webhook reads Shopify's `note_attributes` array and matches the attributed product against `line_items`. It writes one `PURCHASE` event per order and attributed video using a deterministic event key. Revenue is the matching product's line subtotal after line discounts, excluding shipping and tax. Browser-reported purchases are not accepted.

Webhook:

```txt
orders/paid
```

Attribution caveats:

```txt
The video query parameters are present on the direct product-page visit from a video CTA.
The standard Add to cart form can persist those attributes only when the current product matches the video CTA product.
Direct product visits without video query parameters and accelerated Buy it now checkout are not covered by this form handler.
The Web Pixel won't attribute later add-to-cart events after navigation removes those parameters.
Purchase attribution continues through cart attributes and the paid-order webhook.
```

Metrics available from recorded events:

```txt
Add-to-cart event count
Paid purchase count
```

The paid-order handler also stores the attributed product subtotal and currency on each purchase event. The current dashboard does not yet aggregate or display revenue across currencies.

---

# Billing

Use Shopify Managed Pricing.

## Starter

```txt
$19/month
100 videos
10,000 views
```

## Growth

```txt
$49/month
500 videos
100,000 views
```

## Pro

```txt
$99/month
Unlimited
```

Mutation:

```graphql
appSubscriptionCreate
```

---

# Security

Every table should be scoped with:

```txt
shopId
```

Example:

```ts
if (session.shop !== video.shop) {
  throw new Response("Forbidden", { status: 403 });
}
```

---

# Development Roadmap

## Week 1–2: Foundation

```txt
Shopify App
React Router
Prisma
Postgres
Vercel
Cloudflare R2
```

## Week 3: Video Upload

```txt
Upload
Delete
Thumbnail Generation
Storage
```

## Week 4: Product Linking

```txt
Product Picker
Video Tags
Tag Positioning
```

## Week 5: Theme Extension

```txt
Video Carousel
Modal Player
App Block
```

## Week 6: Analytics

```txt
Views
Clicks
ATC
Purchases
```

## Week 7: Billing

```txt
Starter
Growth
Pro
```

## Week 8: Production Launch

```txt
UI Polish
Performance
App Listing
Documentation
```

---

# Long-Term Platform Vision

```txt
Core Platform
├── Video Commerce App
├── Bundle/Upsell App
├── Popup App
├── Analytics App
```

Shared Services:

```txt
Shop
Billing
User
Subscription
Usage Tracking
Theme Extension Framework
```

This architecture allows multiple Shopify apps to share the same backend, database, billing, and infrastructure.
