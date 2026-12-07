/*
  Warnings:

  - You are about to drop the column `accessToken` on the `Shop` table. All the data in the column will be lost.
  - You are about to drop the column `shop` on the `Shop` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[shopDomain]` on the table `Shop` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `shopDomain` to the `Shop` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "VideoStatus" AS ENUM ('PENDING_UPLOAD', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "VideoEventType" AS ENUM ('IMPRESSION', 'VIEW', 'CLICK', 'ADD_TO_CART', 'PURCHASE');

-- DropIndex
DROP INDEX "Shop_shop_key";

-- AlterTable
ALTER TABLE "Shop" DROP COLUMN "accessToken",
DROP COLUMN "shop",
ADD COLUMN     "shopDomain" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "Video" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "videoUrl" TEXT,
    "thumbnailUrl" TEXT,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "VideoStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Video_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoProduct" (
    "id" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "positionX" DOUBLE PRECISION NOT NULL,
    "positionY" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "VideoProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoEvent" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT,
    "videoId" TEXT NOT NULL,
    "type" "VideoEventType" NOT NULL,
    "productId" TEXT,
    "orderId" TEXT,
    "revenue" DECIMAL(12,2),
    "currencyCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Video_objectKey_key" ON "Video"("objectKey");

-- CreateIndex
CREATE INDEX "Video_shopId_createdAt_idx" ON "Video"("shopId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VideoProduct_videoId_productId_key" ON "VideoProduct"("videoId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "VideoEvent_eventKey_key" ON "VideoEvent"("eventKey");

-- CreateIndex
CREATE INDEX "VideoEvent_videoId_type_createdAt_idx" ON "VideoEvent"("videoId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "VideoEvent_orderId_idx" ON "VideoEvent"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Shop_shopDomain_key" ON "Shop"("shopDomain");

-- AddForeignKey
ALTER TABLE "Video" ADD CONSTRAINT "Video_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoProduct" ADD CONSTRAINT "VideoProduct_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoEvent" ADD CONSTRAINT "VideoEvent_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
