import { register } from "@shopify/web-pixels-extension";

register(({ analytics, browser, init, settings }) => {
  const { pixelId, shop, appUrl } = settings;
  if (!pixelId || !shop || !appUrl) return;

  const endpoint = `${appUrl.replace(/\/$/, "")}/api/pixel-event`;

  // Helper to strip Shopify GIDs (e.g., "gid://shopify/ProductVariant/123" -> "123")
  const cleanId = (gid) => {
    if (!gid) return "";
    const str = String(gid);
    return str.includes("/") ? str.split("/").pop() : str;
  };

  async function sendEvent(eventName, event, customData = {}, extraUser = {}) {
    try {
      const scid = await browser.cookie.get("_scid").catch(() => null);
      const pageUrl = event.context?.document?.location?.href || "";
      let clickId = null;

      if (pageUrl) {
        try {
          const parsed = new URL(pageUrl);
          clickId = parsed.searchParams.get("ScCid");
        } catch {
          // Ignore malformed URLs
        }
      }

      const customer = init?.data?.customer || {};
      const userData = {
        email: extraUser.email || customer.email || null,
        phone: extraUser.phone || customer.phone || null,
        sc_cookie1: scid || null,
        sc_click_id: clickId || null,
        client_user_agent: event.context?.navigator?.userAgent || null,
      };

      const dedupId = customData.client_dedup_id || event.id;

      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          shop,
          pixelId,
          eventName,
          eventId: dedupId,
          eventTime: Math.floor(
            new Date(event.timestamp || Date.now()).getTime() / 1000
          ),
          eventSourceUrl: pageUrl || `https://${shop}`,
          userData,
          customData,
        }),
      });
    } catch {
      // Never block storefront execution on analytics failures
    }
  }

  // 1. Page View
  analytics.subscribe("page_viewed", (event) => {
    sendEvent("PAGE_VIEW", event);
  });

  // 2. Product / Variant View
  analytics.subscribe("product_viewed", (event) => {
    const variant = event.data?.productVariant;
    if (!variant) return;

    sendEvent("VIEW_CONTENT", event, {
      value: Number(variant.price?.amount || 0),
      currency: variant.price?.currencyCode || "USD",
      content_ids: [cleanId(variant.id)],
      content_category: variant.product?.type || "",
    });
  });

  // 3. Collection View
  analytics.subscribe("collection_viewed", (event) => {
    const collection = event.data?.collection;
    const itemIds = (collection?.productVariants || [])
      .slice(0, 20)
      .map((v) => cleanId(v.id))
      .filter(Boolean);

    sendEvent("VIEW_CONTENT", event, {
      content_ids: itemIds,
      content_category: collection?.title || "",
    });
  });

  // 4. Search Submitted
  analytics.subscribe("search_submitted", (event) => {
    const query = event.data?.searchResult?.query;
    if (!query) return;

    sendEvent("SEARCH", event, {
      search_string: query,
    });
  });

  // 5. Add to Cart
  analytics.subscribe("product_added_to_cart", (event) => {
    const line = event.data?.cartLine;
    const merchandise = line?.merchandise;
    if (!merchandise) return;

    const unitPrice = Number(merchandise.price?.amount || 0);
    const quantity = Number(line.quantity || 1);

    sendEvent("ADD_CART", event, {
      value: unitPrice * quantity,
      currency: merchandise.price?.currencyCode || "USD",
      content_ids: [cleanId(merchandise.id)],
      num_items: quantity,
    });
  });

  // 6. Checkout Started
  analytics.subscribe("checkout_started", (event) => {
    const checkout = event.data?.checkout;
    if (!checkout) return;

    const lineItems = checkout.lineItems || [];
    const itemIds = lineItems
      .map((item) => cleanId(item.variant?.id))
      .filter(Boolean);
    const totalItems = lineItems.reduce(
      (sum, item) => sum + Number(item.quantity || 1),
      0
    );

    sendEvent("START_CHECKOUT", event, {
      value: Number(checkout.totalPrice?.amount || 0),
      currency: checkout.totalPrice?.currencyCode || "USD",
      content_ids: itemIds,
      num_items: totalItems,
      client_dedup_id: checkout.token || event.id,
    });
  });

  // 7. Payment Info Added
  analytics.subscribe("payment_info_submitted", (event) => {
    const checkout = event.data?.checkout;
    sendEvent("ADD_BILLING", event, {
      value: Number(checkout?.totalPrice?.amount || 0),
      currency: checkout?.totalPrice?.currencyCode || "USD",
      client_dedup_id: checkout?.token || event.id,
    });
  });

  // 8. Purchase Completed (Deduplicated with CAPI via checkout.token)
  analytics.subscribe("checkout_completed", (event) => {
    const checkout = event.data?.checkout;
    if (!checkout) return;

    const lineItems = checkout.lineItems || [];
    const itemIds = lineItems
      .map((item) => cleanId(item.variant?.id))
      .filter(Boolean);
    const totalItems = lineItems.reduce(
      (sum, item) => sum + Number(item.quantity || 1),
      0
    );

    sendEvent(
      "PURCHASE",
      event,
      {
        value: Number(checkout.totalPrice?.amount || 0),
        currency: checkout.totalPrice?.currencyCode || "USD",
        order_id: cleanId(checkout.order?.id) || checkout.token,
        content_ids: itemIds,
        num_items: totalItems,
        client_dedup_id: checkout.token || event.id,
      },
      {
        email: checkout.email || null,
        phone: checkout.phone || null,
      }
    );
  });
});