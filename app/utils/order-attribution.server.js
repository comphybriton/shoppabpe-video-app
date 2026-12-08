import { Prisma } from "@prisma/client";

export function getOrderAttribute(order, name) {
  if (!Array.isArray(order.note_attributes)) return null;

  const attribute = order.note_attributes.find((entry) => entry?.name === name);
  return typeof attribute?.value === "string" ? attribute.value : null;
}

export function getProductGid(productId) {
  if (
    (typeof productId !== "number" && typeof productId !== "string") ||
    (typeof productId === "number" && !Number.isSafeInteger(productId)) ||
    !/^\d+$/.test(String(productId))
  ) {
    return null;
  }

  return `gid://shopify/Product/${productId}`;
}

export function calculateProductRevenue(lineItems, productId) {
  const matchingLines = lineItems.filter(
    (line) => getProductGid(line?.product_id) === productId,
  );
  if (!matchingLines.length) return null;

  let revenue = new Prisma.Decimal(0);
  for (const line of matchingLines) {
    if (
      (typeof line.price !== "string" && typeof line.price !== "number") ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1
    ) {
      return null;
    }

    try {
      const unitPrice = new Prisma.Decimal(line.price);
      const discountValue = line.total_discount ?? 0;
      if (
        typeof discountValue !== "string" &&
        typeof discountValue !== "number"
      ) {
        return null;
      }
      const discount = new Prisma.Decimal(discountValue);
      if (!unitPrice.isFinite() || !discount.isFinite()) return null;
      revenue = revenue.plus(unitPrice.mul(line.quantity).minus(discount));
    } catch {
      return null;
    }
  }

  return Prisma.Decimal.max(revenue, 0);
}
