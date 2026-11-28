import crypto from "node:crypto";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getValidSnapAccessToken } from "../services/snapchat.server";

function sha256Normalize(value) {
  if (!value) return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return undefined;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function normalizeAndHashPhone(phone) {
  if (!phone) return undefined;
  const digitsOnly = String(phone).replace(/\D/g, "");
  if (!digitsOnly) return undefined;
  return crypto.createHash("sha256").update(digitsOnly).digest("hex");
}

export const action = async ({ request }) => {
  const { topic, shop, payload } = await authenticate.webhook(request);

  // Always return 200 quickly to Shopify even if CAPI is disabled
  const snapAccount = await prisma.snapchatAccount.findUnique({
    where: { shop },
  });

  if (
    !snapAccount ||
    snapAccount.status !== "CONNECTED" ||
    !snapAccount.capiEnabled ||
    !snapAccount.pixelId
  ) {
    return new Response("CAPI inactive for shop", { status: 200 });
  }

  // Map Shopify webhook topics to Snapchat CAPI v3 event names
  let eventName = null;
  if (topic === "ORDERS_CREATE") {
    eventName = "PURCHASE";
  } else if (topic === "CHECKOUTS_CREATE") {
    eventName = "START_CHECKOUT";
  } else {
    return new Response("Unhandled topic", { status: 200 });
  }

  // Use checkout_token so it matches client_dedup_id in the storefront Web Pixel
  const dedupEventId =
    payload.checkout_token || payload.token || String(payload.id);

  // Idempotency check: prevent duplicate webhook deliveries from firing twice
  const alreadyProcessed = await prisma.processedEvent.findUnique({
    where: {
      shop_eventId: {
        shop,
        eventId: `${eventName}_${dedupEventId}`,
      },
    },
  });

  if (alreadyProcessed) {
    return new Response("Duplicate webhook ignored", { status: 200 });
  }

  try {
    const accessToken = await getValidSnapAccessToken(shop);

    const customer = payload.customer || {};
    const billing = payload.billing_address || payload.shipping_address || {};
    const lineItems = payload.line_items || [];

    const emailHash = sha256Normalize(payload.email || customer.email);
    const phoneHash = normalizeAndHashPhone(
      payload.phone || customer.phone || billing.phone
    );
    const firstNameHash = sha256Normalize(billing.first_name || customer.first_name);
    const lastNameHash = sha256Normalize(billing.last_name || customer.last_name);
    const cityHash = sha256Normalize(billing.city);
    const stateHash = sha256Normalize(billing.province_code || billing.province);
    const zipHash = sha256Normalize(billing.zip);
    const countryHash = sha256Normalize(billing.country_code);

    const userData = {
      ...(emailHash ? { em: [emailHash] } : {}),
      ...(phoneHash ? { ph: [phoneHash] } : {}),
      ...(firstNameHash ? { fn: [firstNameHash] } : {}),
      ...(lastNameHash ? { ln: [lastNameHash] } : {}),
      ...(cityHash ? { ct: [cityHash] } : {}),
      ...(stateHash ? { st: [stateHash] } : {}),
      ...(zipHash ? { zp: [zipHash] } : {}),
      ...(countryHash ? { country: [countryHash] } : {}),
      ...(payload.browser_ip ? { client_ip_address: payload.browser_ip } : {}),
      ...(payload.client_details?.user_agent
        ? { client_user_agent: payload.client_details.user_agent }
        : {}),
    };

    const contents = lineItems.map((item) => ({
      id: String(item.variant_id || item.product_id),
      quantity: Number(item.quantity || 1),
      item_price: Number(item.price || 0),
    }));

    const eventTimestamp = Math.floor(
      new Date(payload.created_at || Date.now()).getTime() / 1000
    );

    const capiPayload = {
      data: [
        {
          event_name: eventName,
          event_time: eventTimestamp,
          event_id: dedupEventId,
          action_source: "WEB",
          event_source_url:
            payload.order_status_url || payload.abandoned_checkout_url || `https://${shop}`,
          user_data: userData,
          custom_data: {
            currency: payload.currency || "USD",
            value: Number(payload.total_price || 0),
            order_id: String(payload.id),
            content_ids: contents.map((c) => c.id),
            contents,
            num_items: contents.reduce((sum, c) => sum + c.quantity, 0),
          },
        },
      ],
    };

    const capiRes = await fetch(
      `https://tr.snapchat.com/v3/${snapAccount.pixelId}/events?access_token=${encodeURIComponent(
        accessToken
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(capiPayload),
      }
    );

    if (!capiRes.ok) {
      const errBody = await capiRes.text();
      console.error(`Snapchat CAPI v3 error (${capiRes.status}):`, errBody);
      return new Response("CAPI upstream error logged", { status: 200 });
    }

    // Record processed event for deduplication
    await prisma.processedEvent.create({
      data: {
        shop,
        eventId: `${eventName}_${dedupEventId}`,
        eventName,
      },
    });

    return new Response("CAPI event delivered", { status: 200 });
  } catch (error) {
    console.error("Webhook orders CAPI failure:", error);
    return new Response("Error handled", { status: 200 });
  }
};