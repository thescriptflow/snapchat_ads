import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);

  const snapConnection = await prisma.snapchatAccount.findUnique({
    where: { shop: session.shop },
    select: {
      status: true,
      snapOrganizationName: true,
      adAccountName: true,
      pixelId: true,
      catalogId: true,
      capiEnabled: true,
      lastCatalogSyncAt: true,
    },
  });

  return {
    shop: session.shop,
    snapConnection,
  };
};

const TRACKED_EVENTS = [
  {
    shopifyEvent: "page_viewed",
    snapEvent: "PAGE_VIEW",
    description: "Tracks storefront visits and landing page sessions.",
  },
  {
    shopifyEvent: "product_viewed / collection_viewed",
    snapEvent: "VIEW_CONTENT",
    description: "Captures product variant IDs, categories, and pricing for retargeting.",
  },
  {
    shopifyEvent: "search_submitted",
    snapEvent: "SEARCH",
    description: "Logs storefront search queries to build high-intent audiences.",
  },
  {
    shopifyEvent: "product_added_to_cart",
    snapEvent: "ADD_CART",
    description: "Records cart additions, item quantities, and cart value.",
  },
  {
    shopifyEvent: "checkout_started / payment_info_submitted",
    snapEvent: "START_CHECKOUT / ADD_BILLING",
    description: "Measures checkout funnel progression with deduplication keys.",
  },
  {
    shopifyEvent: "checkout_completed + orders/create",
    snapEvent: "PURCHASE",
    description: "Deduplicates browser Web Pixel + server CAPI v3 revenue and order IDs.",
  },
];

export default function AboutPage() {
  const { shop, snapConnection } = useLoaderData();
  const isConnected = snapConnection?.status === "CONNECTED";

  return (
    <s-page heading="About">
      <s-button
        slot="primary-action"
        href={isConnected ? "/app/data-sharing" : "/app"}
      >
        {isConnected ? "Manage Data Sharing" : "Connect Snapchat"}
      </s-button>

      {/* 1. Overview & Value Proposition */}
      <s-section heading="Turn Attention Into Action on Snapchat">
        <s-paragraph>
          Join thousands of Shopify merchants using Snapchat Ads to drive real,
          measurable ecommerce performance. Because Snapchat is built around
          real conversations and active participation, your products appear in
          an environment designed for genuine attention—not passive scrolling.
        </s-paragraph>

        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="base">
            <s-heading>Why Merchants Choose Snapchat Ads</s-heading>
            <s-unordered-list>
              <s-list-item>
                <s-text>
                  <strong>946M+ Global Active Users:</strong> Reach high-intent
                  shoppers who open Snapchat more than 30 times a day across
                  mobile-first full-screen placements.
                </s-text>
              </s-list-item>
              <s-list-item>
                <s-text>
                  <strong>Real-Time Product Catalog Sync:</strong> Automatically
                  sync product titles, variant pricing, images, and inventory
                  levels so Dynamic Shopping Ads never promote out-of-stock
                  items.
                </s-text>
              </s-list-item>
              <s-list-item>
                <s-text>
                  <strong>One-Click Snap Pixel + CAPI v3:</strong> Deploy
                  Shopify&apos;s sandboxed Web Pixel with zero theme Liquid edits
                  and pair it with server-side Conversions API for resilient
                  attribution.
                </s-text>
              </s-list-item>
              <s-list-item>
                <s-text>
                  <strong>Full-Funnel Campaign Optimization:</strong> Track and
                  optimize ad delivery from initial product discovery through
                  add-to-cart, checkout, and completed purchase.
                </s-text>
              </s-list-item>
            </s-unordered-list>
          </s-stack>
        </s-box>
      </s-section>

      {/* 2. How the Integration Works */}
      <s-section heading="How It Works">
        <s-stack direction="block" gap="base">
          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>Step 1 — Secure OAuth 2.0 Authorization</s-heading>
              <s-paragraph>
                Connect your Snapchat Business Manager organization in one
                click. Access and refresh tokens are encrypted at rest with
                AES-256-GCM and rotated automatically in the background without
                interrupting active campaigns.
              </s-paragraph>
            </s-stack>
          </s-box>

          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>Step 2 — Dual-Layer Event Tracking &amp; Deduplication</s-heading>
              <s-paragraph>
                Storefront events are captured inside Shopify&apos;s strict Web
                Pixel worker alongside first-party click IDs (ScCid) and _scid
                cookies, while order webhooks deliver SHA-256 hashed server-side
                events to Snapchat Conversions API v3 using a shared checkout
                token so revenue is never double-counted.
              </s-paragraph>
            </s-stack>
          </s-box>

          <s-box padding="base" borderWidth="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-heading>Step 3 — Automated Catalog Synchronization</s-heading>
              <s-paragraph>
                Run a full bulk sync of your existing active catalog anytime
                from Data Sharing, while background webhooks automatically push
                product creations, price edits, inventory updates, and deletions
                to Snapchat in real time.
              </s-paragraph>
            </s-stack>
          </s-box>
        </s-stack>
      </s-section>

      {/* 3. Supported Funnel Events */}
      <s-section heading="Supported Ecommerce Events">
        <s-paragraph>
          Every standard Shopify customer journey milestone maps automatically
          to Snapchat&apos;s conversion schema:
        </s-paragraph>

        <s-stack direction="block" gap="small">
          {TRACKED_EVENTS.map((ev) => (
            <s-box
              key={ev.snapEvent}
              padding="base"
              borderWidth="base"
              borderRadius="base"
            >
              <s-stack direction="block" gap="small">
                <s-stack direction="inline" gap="base" align="center">
                  <s-heading>{ev.snapEvent}</s-heading>
                  <s-badge tone="info">{ev.shopifyEvent}</s-badge>
                </s-stack>
                <s-paragraph>{ev.description}</s-paragraph>
              </s-stack>
            </s-box>
          ))}
        </s-stack>
      </s-section>

      {/* 4. Data Privacy & Security */}
      <s-section heading="Privacy, Consent &amp; Data Protection">
        <s-box
          padding="base"
          borderWidth="base"
          borderRadius="base"
          background="subdued"
        >
          <s-stack direction="block" gap="base">
            <s-unordered-list>
              <s-list-item>
                <s-text>
                  <strong>Customer Privacy API Native:</strong> Storefront
                  tracking automatically honors Shopify&apos;s cookie consent
                  banner and CCPA/CPRA data-sharing opt-outs.
                </s-text>
              </s-list-item>
              <s-list-item>
                <s-text>
                  <strong>One-Way SHA-256 PII Hashing:</strong> Customer emails,
                  phone numbers, and address fields are normalized and hashed
                  before transmission to Snapchat CAPI—never stored in raw form.
                </s-text>
              </s-list-item>
              <s-list-item>
                <s-text>
                  <strong>GDPR Compliant Lifecycle:</strong> Uninstalling the
                  app immediately revokes stored credentials and purges shop
                  records upon Shopify&apos;s compliance webhook trigger.
                </s-text>
              </s-list-item>
            </s-unordered-list>
          </s-stack>
        </s-box>
      </s-section>

      {/* Aside 1: Live Store Diagnostics */}
      <s-section slot="aside" heading="Current Store Status">
        <s-paragraph>
          <s-text>Store: </s-text>
          <s-text>{shop}</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Connection: </s-text>
          <s-badge tone={isConnected ? "success" : "attention"}>
            {isConnected ? "Connected" : "Not Connected"}
          </s-badge>
        </s-paragraph>
        {snapConnection?.snapOrganizationName && (
          <s-paragraph>
            <s-text>Organization: </s-text>
            <s-text>{snapConnection.snapOrganizationName}</s-text>
          </s-paragraph>
        )}
        <s-paragraph>
          <s-text>Web Pixel: </s-text>
          <s-text>
            {snapConnection?.pixelId ? `Active (${snapConnection.pixelId})` : "Not configured"}
          </s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Conversions API: </s-text>
          <s-text>
            {snapConnection?.capiEnabled ? "Enabled (CAPI v3)" : "Disabled"}
          </s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Last Catalog Sync: </s-text>
          <s-text>
            {snapConnection?.lastCatalogSyncAt
              ? new Date(snapConnection.lastCatalogSyncAt).toLocaleString()
              : "Never synced"}
          </s-text>
        </s-paragraph>
      </s-section>

      {/* Aside 2: Architecture Specs */}
      <s-section slot="aside" heading="Technical Specifications">
        <s-paragraph>
          <s-text>Pixel Runtime: </s-text>
          <s-text>Shopify Strict Web Pixel Worker</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Conversions Endpoint: </s-text>
          <s-text>Snapchat CAPI v3 (Deduplicated)</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>Token Encryption: </s-text>
          <s-text>AES-256-GCM</s-text>
        </s-paragraph>
        <s-paragraph>
          <s-text>API Version: </s-text>
          <s-text>Shopify Admin 2027-01</s-text>
        </s-paragraph>
      </s-section>

      {/* Aside 3: Quick Links */}
      <s-section slot="aside" heading="Quick Links">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app">Account Overview</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/data-sharing">Data Sharing Settings</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/faq">Setup &amp; Troubleshooting FAQ</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://ads.snapchat.com" target="_blank">
              Snapchat Ads Manager
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://business.snapchat.com" target="_blank">
              Snapchat Business Managers and whatsapp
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