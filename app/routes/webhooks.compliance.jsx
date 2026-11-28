import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }) => {
  // authenticate.webhook verifies the X-Shopify-Hmac-SHA256 header and throws 401 if invalid
  const { shop, topic, payload } = await authenticate.webhook(request);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // We only store one-way SHA-256 hashes for CAPI deduplication, no raw customer PII records
      console.log(`GDPR data request acknowledged for shop: ${shop}`);
      break;

    case "CUSTOMERS_REDACT":
      // No customer-indexed PII tables exist in our database
      console.log(
        `GDPR customer redact acknowledged for shop: ${shop}, customer: ${payload?.customer?.id || "N/A"}`
      );
      break;

    case "SHOP_REDACT":
      // Fired 48 hours after a merchant uninstalls the app: purge all shop records
      await prisma.$transaction([
        prisma.catalogSyncLog.deleteMany({ where: { shop } }),
        prisma.processedEvent.deleteMany({ where: { shop } }),
        prisma.snapchatAccount.deleteMany({ where: { shop } }),
        prisma.session.deleteMany({ where: { shop } }),
      ]);
      console.log(`GDPR shop redact completed and purged all data for: ${shop}`);
      break;

    default:
      return new Response("Unhandled compliance topic", { status: 400 });
  }

  return new Response("Compliance webhook processed", { status: 200 });
};