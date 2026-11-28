import { useEffect, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { snapApiFetch } from "../services/snapchat.server";
import { runFullCatalogSync } from "../services/catalogSync.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const requestedAdAccountId = url.searchParams.get("adAccountId");

  const snapConnection = await prisma.snapchatAccount.findUnique({
    where: { shop: session.shop },
  });

  const syncLogs = await prisma.catalogSyncLog.findMany({
    where: { shop: session.shop },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  let adAccounts = [];
  let pixels = [];
  let catalogs = [];
  let apiError = null;

  if (snapConnection?.status === "CONNECTED" && snapConnection.snapOrganizationId) {
    try {
      // 1. Fetch Ad Accounts under Organization
      const adAccRes = await snapApiFetch(
        session.shop,
        `/organizations/${snapConnection.snapOrganizationId}/adaccounts`
      );
      adAccounts = (adAccRes?.adaccounts || []).map((item) => ({
        id: item.adaccount.id,
        name: item.adaccount.name,
      }));

      const activeAdAccountId =
        requestedAdAccountId ||
        snapConnection.adAccountId ||
        adAccounts[0]?.id ||
        null;

      // 2. Fetch Pixels for the active/selected Ad Account
      if (activeAdAccountId) {
        const pixelRes = await snapApiFetch(
          session.shop,
          `/adaccounts/${activeAdAccountId}/pixels`
        );
        pixels = (pixelRes?.pixels || []).map((item) => ({
          id: item.pixel.id,
          name: item.pixel.name,
        }));
      }

      // 3. Fetch Product Catalogs under Organization
      const catRes = await snapApiFetch(
        session.shop,
        `/organizations/${snapConnection.snapOrganizationId}/catalogs`
      );
      catalogs = (catRes?.catalogs || []).map((item) => ({
        id: item.catalog.id,
        name: item.catalog.name,
      }));
    } catch (error) {
      apiError = error.message;
    }
  }

  return {
    shop: session.shop,
    snapConnection,
    adAccounts,
    pixels,
    catalogs,
    syncLogs,
    apiError,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");

  const existing = await prisma.snapchatAccount.findUnique({
    where: { shop: session.shop },
  });

  if (!existing || existing.status !== "CONNECTED") {
    return { ok: false, message: "Connect your Snapchat account first." };
  }

  if (intent === "save_settings") {
    const adAccountId = formData.get("adAccountId") || null;
    const adAccountName = formData.get("adAccountName") || null;
    const pixelId = formData.get("pixelId") || null;
    const pixelName = formData.get("pixelName") || null;
    const catalogId = formData.get("catalogId") || null;
    const catalogName = formData.get("catalogName") || null;
    const capiEnabled = formData.get("capiEnabled") === "true";

    let webPixelExtensionId = existing.webPixelExtensionId;

    // Activate or update Shopify Web Pixel Extension when a Pixel ID is chosen
    if (pixelId) {
      const appUrl =
        process.env.SHOPIFY_APP_URL || new URL(request.url).origin;

      const settingsPayload = JSON.stringify({
        pixelId,
        shop: session.shop,
        appUrl,
      });

      if (webPixelExtensionId) {
        const updateRes = await admin.graphql(
          `#graphql
          mutation webPixelUpdate($id: ID!, $webPixel: WebPixelInput!) {
            webPixelUpdate(id: $id, webPixel: $webPixel) {
              userErrors { field message }
              webPixel { id settings }
            }
          }`,
          {
            variables: {
              id: webPixelExtensionId,
              webPixel: { settings: settingsPayload },
            },
          }
        );
        const updateJson = await updateRes.json();
        const userErrors = updateJson?.data?.webPixelUpdate?.userErrors || [];
        if (userErrors.length > 0) {
          return {
            ok: false,
            message: `Pixel update error: ${userErrors[0].message}`,
          };
        }
      } else {
        const createRes = await admin.graphql(
          `#graphql
          mutation webPixelCreate($webPixel: WebPixelInput!) {
            webPixelCreate(webPixel: $webPixel) {
              userErrors { field message }
              webPixel { id settings }
            }
          }`,
          {
            variables: {
              webPixel: { settings: settingsPayload },
            },
          }
        );
        const createJson = await createRes.json();
        const userErrors = createJson?.data?.webPixelCreate?.userErrors || [];
        if (userErrors.length > 0) {
          return {
            ok: false,
            message: `Pixel activation error: ${userErrors[0].message}`,
          };
        }
        const createdId = createJson?.data?.webPixelCreate?.webPixel?.id;
        if (createdId) {
          webPixelExtensionId = createdId;
        }
      }
    }

    await prisma.snapchatAccount.update({
      where: { shop: session.shop },
      data: {
        adAccountId,
        adAccountName,
        pixelId,
        pixelName,
        webPixelExtensionId,
        catalogId,
        catalogName,
        capiEnabled,
      },
    });

    return { ok: true, message: "Data sharing settings saved" };
  }

  if (intent === "sync_catalog") {
    if (!existing.catalogId) {
      return { ok: false, message: "Select and save a Snapchat Catalog before syncing." };
    }

    const result = await runFullCatalogSync({
      admin,
      shop: session.shop,
      catalogId: existing.catalogId,
    });

    if (!result.ok) {
      return {
        ok: false,
        message: `Sync failed after ${result.itemsSynced} variants: ${result.error}`,
      };
    }

    return {
      ok: true,
      message: `Synced ${result.itemsSynced} product variants to Snapchat Catalog`,
    };
  }

  return { ok: false, message: "Invalid request" };
};

export default function DataSharingPage() {
  const {
    snapConnection,
    adAccounts,
    pixels: initialPixels,
    catalogs,
    syncLogs,
    apiError,
  } = useLoaderData();

  const fetcher = useFetcher();
  const pixelFetcher = useFetcher();
  const shopify = useAppBridge();

  const isConnected = snapConnection?.status === "CONNECTED";

  const [adAccountId, setAdAccountId] = useState(
    snapConnection?.adAccountId || adAccounts[0]?.id || ""
  );
  const [pixels, setPixels] = useState(initialPixels);
  const [pixelId, setPixelId] = useState(
    snapConnection?.pixelId || initialPixels[0]?.id || ""
  );
  const [catalogId, setCatalogId] = useState(
    snapConnection?.catalogId || catalogs[0]?.id || ""
  );
  const [capiEnabled, setCapiEnabled] = useState(
    Boolean(snapConnection?.capiEnabled)
  );

  // Update available pixels whenever the merchant switches Ad Accounts
  useEffect(() => {
    if (pixelFetcher.data?.pixels) {
      setPixels(pixelFetcher.data.pixels);
      setPixelId(pixelFetcher.data.pixels[0]?.id || "");
    }
  }, [pixelFetcher.data]);

  const handleAdAccountChange = (newAdAccountId) => {
    setAdAccountId(newAdAccountId);
    setPixelId("");
    if (newAdAccountId) {
      pixelFetcher.load(
        `/app/data-sharing?adAccountId=${encodeURIComponent(newAdAccountId)}`
      );
    } else {
      setPixels([]);
    }
  };

  const isSaving =
    ["loading", "submitting"].includes(fetcher.state) &&
    fetcher.formData?.get("intent") === "save_settings";

  const isSyncing =
    ["loading", "submitting"].includes(fetcher.state) &&
    fetcher.formData?.get("intent") === "sync_catalog";

  useEffect(() => {
    if (fetcher.data?.message) {
      shopify.toast.show(fetcher.data.message, {
        isError: fetcher.data.ok === false,
      });
    }
  }, [fetcher.data, shopify]);

  const handleSave = () => {
    const selectedAdAcc = adAccounts.find((a) => a.id === adAccountId);
    const selectedPixel = pixels.find((p) => p.id === pixelId);
    const selectedCat = catalogs.find((c) => c.id === catalogId);

    fetcher.submit(
      {
        intent: "save_settings",
        adAccountId,
        adAccountName: selectedAdAcc?.name || "",
        pixelId,
        pixelName: selectedPixel?.name || "",
        catalogId,
        catalogName: selectedCat?.name || "",
        capiEnabled: String(capiEnabled),
      },
      { method: "POST" }
    );
  };

  const handleSyncNow = () => {
    fetcher.submit({ intent: "sync_catalog" }, { method: "POST" });
  };

  return (
    <s-page heading="Data Sharing">
      {isConnected && (
        <s-button
          slot="primary-action"
          onClick={handleSave}
          {...(isSaving ? { loading: true } : {})}
        >
          Save Settings
        </s-button>
      )}

      {!isConnected && (
        <s-section heading="Snapchat Account Required">
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="base">
              <s-paragraph>
                Connect your Snapchat Business Account on the overview page
                before configuring Snap Pixel, Conversions API, or Product
                Catalog sync.
              </s-paragraph>
              <s-stack direction="inline" gap="base">
                <s-button variant="primary" href="/app">
                  Go to Snapchat Ads Overview
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        </s-section>
      )}

      {apiError && (
        <s-section heading="Connection Notice">
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-paragraph>
              Could not load Snapchat assets: {apiError}. Try reconnecting your
              account from the home screen.
            </s-paragraph>
          </s-box>
        </s-section>
      )}

      {/* Section 1: Ad Account & Snap Pixel */}
      <s-section heading="Snap Pixel &amp; Conversions API (CAPI)">
        <s-paragraph>
          Install the Snap Pixel in one click via Shopify&apos;s Web Pixel sandbox
          and send deduplicated server-side purchase events through Snapchat
          Conversions API.
        </s-paragraph>

        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="base" align="center">
              <s-heading>Ad Account &amp; Pixel Configuration</s-heading>
              <s-badge tone={snapConnection?.pixelId ? "success" : "attention"}>
                {snapConnection?.pixelId ? "Pixel Active" : "Not Configured"}
              </s-badge>
            </s-stack>

            <s-select
              label="Snapchat Ad Account"
              value={adAccountId}
              disabled={!isConnected}
              onChange={(e) => handleAdAccountChange(e.target.value)}
            >
              <option value="">Select an Ad Account</option>
              {adAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.id})
                </option>
              ))}
            </s-select>

            <s-select
              label="Snap Pixel"
              value={pixelId}
              disabled={!isConnected || !adAccountId || pixelFetcher.state === "loading"}
              onChange={(e) => setPixelId(e.target.value)}
            >
              <option value="">
                {pixelFetcher.state === "loading"
                  ? "Loading pixels..."
                  : "Select a Snap Pixel"}
              </option>
              {pixels.map((px) => (
                <option key={px.id} value={px.id}>
                  {px.name} ({px.id})
                </option>
              ))}
            </s-select>

            <s-checkbox
              label="Enable Server-Side Conversions API (CAPI)"
              details="Sends purchase and checkout events directly from Shopify servers to Snapchat with event_id deduplication to improve attribution and ROAS."
              checked={capiEnabled}
              disabled={!isConnected || !pixelId}
              onChange={(e) => setCapiEnabled(e.target.checked)}
            />
          </s-stack>
        </s-box>
      </s-section>

      {/* Section 2: Product Catalog Sync */}
      <s-section heading="Product Catalog Sync">
        <s-paragraph>
          Sync your Shopify product catalog to Snapchat to run Dynamic Shopping
          Ads that automatically show the right products to high-intent shoppers.
        </s-paragraph>

        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="base" align="center">
              <s-heading>Catalog Mapping &amp; Manual Sync</s-heading>
              <s-badge tone={snapConnection?.catalogId ? "success" : "neutral"}>
                {snapConnection?.catalogId ? "Mapped" : "Unmapped"}
              </s-badge>
            </s-stack>

            <s-select
              label="Snapchat Product Catalog"
              value={catalogId}
              disabled={!isConnected}
              onChange={(e) => setCatalogId(e.target.value)}
            >
              <option value="">Select a Product Catalog</option>
              {catalogs.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name} ({cat.id})
                </option>
              ))}
            </s-select>

            <s-stack direction="inline" gap="base">
              <s-button
                variant="primary"
                disabled={!isConnected}
                onClick={handleSave}
                {...(isSaving ? { loading: true } : {})}
              >
                Save Configuration
              </s-button>
              <s-button
                variant="secondary"
                disabled={!isConnected || !snapConnection?.catalogId}
                onClick={handleSyncNow}
                {...(isSyncing ? { loading: true } : {})}
              >
                Sync Catalog Now
              </s-button>
            </s-stack>
          </s-stack>
        </s-box>
      </s-section>

      {/* Aside: Recent Sync History */}
      <s-section slot="aside" heading="Recent Sync Activity">
        {syncLogs.length === 0 ? (
          <s-paragraph>
            No catalog syncs recorded yet. Select a catalog and click Sync
            Catalog Now.
          </s-paragraph>
        ) : (
          <s-unordered-list>
            {syncLogs.map((log) => (
              <s-list-item key={log.id}>
                <s-text>
                  {log.status} — {log.itemsSynced} variants (
                  {new Date(log.createdAt).toLocaleDateString()})
                </s-text>
              </s-list-item>
            ))}
          </s-unordered-list>
        )}
      </s-section>

      <s-section slot="aside" heading="Privacy &amp; Consent">
        <s-paragraph>
          Events respect Shopify&apos;s Customer Privacy API automatically.
          Shoppers who opt out of marketing cookies will not be tracked by the
          storefront Web Pixel.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};