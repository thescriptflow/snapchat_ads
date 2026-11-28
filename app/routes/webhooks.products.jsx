import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { snapApiFetch } from "../services/snapchat.server";

function stripHtml(html) {
  if (!html) return "";
  return String(html).replace(/<[^>]*>?/gm, " ").replace(/\s+/g, " ").trim();
}

export const action = async ({ request }) => {
  const { topic, shop, payload } = await authenticate.webhook(request);

  const snapAccount = await prisma.snapchatAccount.findUnique({
    where: { shop },
  });

  if (
    !snapAccount ||
    snapAccount.status !== "CONNECTED" ||
    !snapAccount.catalogId
  ) {
    return new Response("Catalog sync inactive for shop", { status: 200 });
  }

  try {
    // Handle Product Deletion
    if (topic === "PRODUCTS_DELETE") {
      const productId = String(payload.id);

      await snapApiFetch(
        shop,
        `/catalogs/${snapAccount.catalogId}/items`,
        {
          method: "POST",
          body: JSON.stringify({
            update_type: "DELETE",
            items: [{ id: productId }],
          }),
        }
      );

      return new Response("Deleted product removed from Snap catalog", {
        status: 200,
      });
    }

    // Handle Product Create / Update
    if (topic === "PRODUCTS_CREATE" || topic === "PRODUCTS_UPDATE") {
      const variants = payload.variants || [];
      const primaryImage =
        payload.image?.src || payload.images?.[0]?.src || "";
      const description =
        stripHtml(payload.body_html) || payload.title || "Shopify Product";

      const items = variants.map((variant) => {
        const variantImage =
          payload.images?.find((img) => img.id === variant.image_id)?.src ||
          primaryImage;

        const inStock =
          variant.inventory_management === null ||
          variant.inventory_policy === "continue" ||
          Number(variant.inventory_quantity || 0) > 0;

        return {
          id: String(variant.id),
          item_group_id: String(payload.id),
          title:
            variant.title && variant.title !== "Default Title"
              ? `${payload.title} - ${variant.title}`.slice(0, 150)
              : String(payload.title || "").slice(0, 150),
          description: description.slice(0, 5000),
          link: `https://${shop}/products/${payload.handle}?variant=${variant.id}`,
          image_link: variantImage,
          availability: inStock ? "in stock" : "out of stock",
          condition: "new",
          price: `${Number(variant.price || 0).toFixed(2)} USD`,
          brand: payload.vendor || shop.replace(".myshopify.com", ""),
          product_type: payload.product_type || "",
          ...(variant.barcode ? { gtin: String(variant.barcode) } : {}),
          ...(variant.sku ? { mpn: String(variant.sku) } : {}),
        };
      });

      if (items.length === 0) {
        return new Response("No variants to sync", { status: 200 });
      }

      await snapApiFetch(
        shop,
        `/catalogs/${snapAccount.catalogId}/items`,
        {
          method: "POST",
          body: JSON.stringify({
            update_type: "UPSERT",
            items,
          }),
        }
      );

      await prisma.catalogSyncLog.create({
        data: {
          shop,
          catalogId: snapAccount.catalogId,
          status: "SUCCESS",
          itemsSynced: items.length,
        },
      });

      await prisma.snapchatAccount.update({
        where: { shop },
        data: { lastCatalogSyncAt: new Date() },
      });

      return new Response("Product variants synced to Snap catalog", {
        status: 200,
      });
    }

    return new Response("Unhandled product topic", { status: 200 });
  } catch (error) {
    console.error("Webhook product catalog sync error:", error);

    await prisma.catalogSyncLog.create({
      data: {
        shop,
        catalogId: snapAccount.catalogId,
        status: "FAILED",
        itemsSynced: 0,
        errorMessage: String(error.message || "Unknown error").slice(0, 500),
      },
    });

    // Return 200 so Shopify doesn't disable the webhook after transient API errors
    return new Response("Sync error logged", { status: 200 });
  }
};