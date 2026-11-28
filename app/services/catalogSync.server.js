import prisma from "../db.server";
import { snapApiFetch } from "./snapchat.server";

const BATCH_SIZE = 100;
const BATCH_DELAY_MS = 150; // Keeps throughput well under Snapchat's 10 req/sec per-token cap

function cleanId(gid) {
  if (!gid) return "";
  const str = String(gid);
  return str.includes("/") ? str.split("/").pop() : str;
}

function stripHtml(html) {
  if (!html) return "";
  return String(html).replace(/<[^>]*>?/gm, " ").replace(/\s+/g, " ").trim();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pushBatchWithRetry(shop, catalogId, items, attempt = 1) {
  try {
    return await snapApiFetch(shop, `/catalogs/${catalogId}/items`, {
      method: "POST",
      body: JSON.stringify({
        update_type: "UPSERT",
        items,
      }),
    });
  } catch (error) {
    // Exponential backoff with jitter on Snapchat HTTP 429 rate limits
    if (error.message?.includes("(429)") && attempt <= 4) {
      const backoffMs = Math.pow(2, attempt) * 500 + Math.floor(Math.random() * 250);
      await sleep(backoffMs);
      return pushBatchWithRetry(shop, catalogId, items, attempt + 1);
    }
    throw error;
  }
}

export async function runFullCatalogSync({ admin, shop, catalogId }) {
  let hasNextPage = true;
  let cursor = null;
  let currencyCode = "USD";
  let pendingItems = [];
  let totalSynced = 0;

  try {
    while (hasNextPage) {
      const response = await admin.graphql(
        `#graphql
        query getProductsForSnapCatalog($first: Int!, $after: String) {
          shop {
            currencyCode
          }
          products(first: $first, after: $after, query: "status:ACTIVE") {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                id
                title
                handle
                descriptionHtml
                vendor
                productType
                featuredMedia {
                  preview {
                    image {
                      url
                    }
                  }
                }
                variants(first: 100) {
                  edges {
                    node {
                      id
                      title
                      price
                      sku
                      barcode
                      inventoryQuantity
                      inventoryPolicy
                      image {
                        url
                      }
                    }
                  }
                }
              }
            }
          }
        }`,
        {
          variables: {
            first: 50,
            after: cursor,
          },
        }
      );

      const json = await response.json();
      if (json.errors?.length) {
        throw new Error(json.errors.map((e) => e.message).join("; "));
      }

      currencyCode = json.data?.shop?.currencyCode || currencyCode;
      const productsConn = json.data?.products;
      const edges = productsConn?.edges || [];

      for (const { node: product } of edges) {
        const productId = cleanId(product.id);
        const primaryImage =
          product.featuredMedia?.preview?.image?.url || "";
        const description =
          stripHtml(product.descriptionHtml) || product.title || "Shopify Product";

        const variantEdges = product.variants?.edges || [];
        for (const { node: variant } of variantEdges) {
          const variantId = cleanId(variant.id);
          const imageUrl = variant.image?.url || primaryImage;

          // Skip variants without an image (Snapchat rejects catalog items missing image_link)
          if (!imageUrl) continue;

          const inStock =
            variant.inventoryPolicy === "CONTINUE" ||
            Number(variant.inventoryQuantity || 0) > 0;

          pendingItems.push({
            id: variantId,
            item_group_id: productId,
            title:
              variant.title && variant.title !== "Default Title"
                ? `${product.title} - ${variant.title}`.slice(0, 150)
                : String(product.title || "").slice(0, 150),
            description: description.slice(0, 5000),
            link: `https://${shop}/products/${product.handle}?variant=${variantId}`,
            image_link: imageUrl,
            availability: inStock ? "in stock" : "out of stock",
            condition: "new",
            price: `${Number(variant.price || 0).toFixed(2)} ${currencyCode}`,
            brand: product.vendor || shop.replace(".myshopify.com", ""),
            product_type: product.productType || "",
            ...(variant.barcode ? { gtin: String(variant.barcode) } : {}),
            ...(variant.sku ? { mpn: String(variant.sku) } : {}),
          });

          // Flush full batches of 100 items to Snapchat
          if (pendingItems.length >= BATCH_SIZE) {
            const batch = pendingItems.splice(0, BATCH_SIZE);
            await pushBatchWithRetry(shop, catalogId, batch);
            totalSynced += batch.length;
            await sleep(BATCH_DELAY_MS);
          }
        }
      }

      hasNextPage = Boolean(productsConn?.pageInfo?.hasNextPage);
      cursor = productsConn?.pageInfo?.endCursor || null;
    }

    // Flush any remaining items (< 100)
    if (pendingItems.length > 0) {
      await pushBatchWithRetry(shop, catalogId, pendingItems);
      totalSynced += pendingItems.length;
    }

    await prisma.catalogSyncLog.create({
      data: {
        shop,
        catalogId,
        status: "SUCCESS",
        itemsSynced: totalSynced,
      },
    });

    await prisma.snapchatAccount.update({
      where: { shop },
      data: { lastCatalogSyncAt: new Date() },
    });

    return { ok: true, itemsSynced: totalSynced };
  } catch (error) {
    console.error("Full catalog sync failed:", error);

    await prisma.catalogSyncLog.create({
      data: {
        shop,
        catalogId,
        status: "FAILED",
        itemsSynced: totalSynced,
        errorMessage: String(error.message || "Unknown sync error").slice(0, 500),
      },
    });

    return {
      ok: false,
      itemsSynced: totalSynced,
      error: error.message || "Catalog sync failed",
    };
  }
}