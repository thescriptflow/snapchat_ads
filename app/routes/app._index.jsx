import { useEffect } from "react";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);

  const snapConnection = await prisma.snapchatAccount.findUnique({
    where: { shop: session.shop },
    select: {
      id: true,
      snapOrganizationName: true,
      adAccountId: true,
      adAccountName: true,
      pixelId: true,
      catalogId: true,
      capiEnabled: true,
      status: true,
      lastCatalogSyncAt: true,
    },
  });

  return {
    shop: session.shop,
    snapConnection,
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "disconnect") {
    await prisma.snapchatAccount.updateMany({
      where: { shop: session.shop },
      data: {
        status: "DISCONNECTED",
        accessTokenEnc: null,
        refreshTokenEnc: null,
        adAccountId: null,
        pixelId: null,
        catalogId: null,
        capiEnabled: false,
      },
    });

    return { ok: true, message: "Snapchat account disconnected" };
  }

  return { ok: false, message: "Unknown action" };
};

export default function Index() {
  const { shop, snapConnection } = useLoaderData();
  const fetcher = useFetcher();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();

  const isConnected = snapConnection?.status === "CONNECTED";
  const isPixelConfigured = Boolean(snapConnection?.pixelId);
  const isCatalogConfigured = Boolean(snapConnection?.catalogId);

  const isDisconnecting =
    ["loading", "submitting"].includes(fetcher.state) &&
    fetcher.formData?.get("intent") === "disconnect";

  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message);
    }
  }, [fetcher.data, shopify]);

  // Listen for OAuth completion from popup window
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "SNAPCHAT_OAUTH_SUCCESS") {
        shopify.toast.show("Snapchat Business Account connected");
        revalidator.revalidate();
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [revalidator, shopify]);

  const handleConnectSnapchat = () => {
    const width = 600;
    const height = 720;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;

    window.open(
      `/auth/snapchat?shop=${encodeURIComponent(shop)}`,
      "SnapchatOAuth",
      `width=${width},height=${height},left=${left},top=${top},scrollbars=yes`
    );
  };

  const handleDisconnect = () => {
    fetcher.submit({ intent: "disconnect" }, { method: "POST" });
  };

  return (
    <s-page heading="Snapchat Ads">
      {isConnected ? (
        <s-button slot="primary-action" href="/app/data-sharing">
          Configure Data Sharing
        </s-button>
      ) : (
        <s-button slot="primary-action" onClick={handleConnectSnapchat}>
          Connect Snapchat
        </s-button>
      )}

      {/* Main Value Proposition & Account Connection */}
      <s-section heading="Turn Attention Into Action on Snapchat">
        <s-paragraph>
          Reach over 946M+ global active users that open Snapchat more than 30
          times a day. Connect your Snapchat Business account to sync your
          product catalog, enable one-click Snap Pixel tracking, and drive
          performance from discovery to purchase.
        </s-paragraph>

        <s-box
          padding="base"
          borderWidth="base"
          borderRadius="base"
          background="subdued"
        >
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="base" align="center">
              <s-heading>Snapchat Business Account</s-heading>
              <s-badge tone={isConnected ? "success" : "attention"}>
                {isConnected ? "Connected" : "Not Connected"}
              </s-badge>
            </s-stack>

            <s-paragraph>
              {isConnected
                ? `Connected to ${snapConnection.snapOrganizationName || "Snapchat Business"}${
                    snapConnection.adAccountName
                      ? ` (${snapConnection.adAccountName})`
                      : ""
                  }.`
                : "Authorize your Snapchat Business organization to unlock dynamic product ads, Pixel tracking, and server-side Conversions API."}
            </s-paragraph>

            <s-stack direction="inline" gap="base">
              {!isConnected ? (
                <s-button variant="primary" onClick={handleConnectSnapchat}>
                  Connect Snapchat
                </s-button>
              ) : (
                <>
                  <s-button variant="primary" href="/app/data-sharing">
                    Manage Pixel &amp; Catalog
                  </s-button>
                  <s-button
                    variant="tertiary"
                    tone="critical"
                    onClick={handleDisconnect}
                    {...(isDisconnecting ? { loading: true } : {})}
                  >
                    Disconnect
                  </s-button>
                </>
              )}
            </s-stack>
          </s-stack>
        </s-box>
      </s-section>

      {/* Setup Checklist */}
      <s-section heading="Setup Checklist">
        <s-stack direction="block" gap="base">
          {/* Step 1 */}
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-stack direction="inline" gap="base" align="center">
                <s-heading>1. Connect Snapchat Business</s-heading>
                <s-badge tone={isConnected ? "success" : "neutral"}>
                  {isConnected ? "Complete" : "Pending"}
                </s-badge>
              </s-stack>
              <s-paragraph>
                Link your Snapchat Business Manager and Ad Account via OAuth 2.0.
              </s-paragraph>
            </s-stack>
          </s-box>

          {/* Step 2 */}
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-stack direction="inline" gap="base" align="center">
                <s-heading>2. Enable Snap Pixel &amp; CAPI</s-heading>
                <s-badge tone={isPixelConfigured ? "success" : "neutral"}>
                  {isPixelConfigured ? "Active" : "Pending"}
                </s-badge>
              </s-stack>
              <s-paragraph>
                Install the Snap Pixel in one click using Shopify&apos;s sandboxed
                Web Pixel API and deduplicate checkout events with Conversions API.
              </s-paragraph>
              {isConnected && (
                <s-stack direction="inline" gap="base">
                  <s-button variant="secondary" href="/app/data-sharing">
                    {isPixelConfigured ? "Edit Pixel Settings" : "Set Up Pixel"}
                  </s-button>
                </s-stack>
              )}
            </s-stack>
          </s-box>

          {/* Step 3 */}
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-stack direction="inline" gap="base" align="center">
                <s-heading>3. Sync Product Catalog</s-heading>
                <s-badge tone={isCatalogConfigured ? "success" : "neutral"}>
                  {isCatalogConfigured ? "Syncing" : "Pending"}
                </s-badge>
              </s-stack>
              <s-paragraph>
                Automatically sync your Shopify products, variants, pricing, and
                stock levels to power Dynamic Shopping Ads.
              </s-paragraph>
              {isConnected && (
                <s-stack direction="inline" gap="base">
                  <s-button variant="secondary" href="/app/data-sharing">
                    {isCatalogConfigured ? "View Sync Status" : "Configure Sync"}
                  </s-button>
                </s-stack>
              )}
            </s-stack>
          </s-box>
        </s-stack>
      </s-section>

      {/* Sidebar Status & Help */}
      <s-section slot="aside" heading="Integration Status">
        <s-paragraph>
          <s-text>Store: </s-text>
          <s-text>{shop}</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Ad Account: </s-text>
          <s-text>
            {snapConnection?.adAccountId || "Not selected"}
          </s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Snap Pixel: </s-text>
          <s-text>{snapConnection?.pixelId || "Not configured"}</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Conversions API: </s-text>
          <s-text>
            {snapConnection?.capiEnabled ? "Enabled" : "Disabled"}
          </s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Catalog Sync: </s-text>
          <s-text>
            {snapConnection?.lastCatalogSyncAt
              ? new Date(snapConnection.lastCatalogSyncAt).toLocaleString()
              : "Never synced"}
          </s-text>
        </s-paragraph>
      </s-section>

      <s-section slot="aside" heading="Resources">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/data-sharing">
              Manage Pixel &amp; Catalog Sharing
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/faq">
              Read Setup &amp; Troubleshooting FAQ
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://ads.snapchat.com" target="_blank">
              Open Snapchat Ads Manager
            </s-link>
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};