import { useState } from "react";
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
      adAccountId: true,
      pixelId: true,
      catalogId: true,
      capiEnabled: true,
    },
  });

  return {
    snapConnection,
  };
};

const FAQ_ITEMS = [
  {
    category: "Setup & OAuth",
    question: "What permissions are needed in Snapchat Business Manager?",
    answer:
      "You need Organization Admin or Ad Account Admin permissions in Snapchat Business Manager to authorize the OAuth connection and view your Ad Accounts, Snap Pixels, and Product Catalogs. Make sure your Ad Account, Pixel, and Catalog all belong to the same Business Organization.",
  },
  {
    category: "Setup & OAuth",
    question: "Why is my Ad Account, Pixel, or Catalog dropdown empty after connecting?",
    answer:
      "Dropdowns only populate assets owned by or shared with the Snapchat Business Organization you authorized. Log into business.snapchat.com, confirm that a Pixel is assigned to your Ad Account and a Catalog exists under your Business Organization, then refresh the Data Sharing page.",
  },
  {
    category: "Pixel & CAPI",
    question: "How does the one-click Snap Pixel installation work?",
    answer:
      "When you select a Snap Pixel under Data Sharing and click Save Settings, the app registers an official Shopify Web Pixel App Extension. It runs inside Shopify's sandboxed worker across your storefront and checkout with zero theme Liquid code edits.",
  },
  {
    category: "Pixel & CAPI",
    question: "Why should I enable Conversions API (CAPI) alongside the Snap Pixel?",
    answer:
      "Browser-based tracking alone can lose signal due to ad blockers, ITP restrictions, or mobile network drops. Enabling CAPI v3 sends purchase and checkout events directly from Shopify's servers to Snapchat alongside browser events, maximizing Event Match Quality (EMQ) and Return on Ad Spend (ROAS).",
  },
  {
    category: "Pixel & CAPI",
    question: "Will enabling both Web Pixel and CAPI double-count my conversions?",
    answer:
      "No. Both the storefront Web Pixel and our server-side orders webhook pass Shopify's unique checkout token as the shared event_id. Snapchat automatically deduplicates matching events received within 48 hours so revenue and order counts stay accurate.",
  },
  {
    category: "Pixel & CAPI",
    question: "How do I verify that events are reaching Snapchat?",
    answer:
      "Open Snapchat Events Manager, select your connected Snap Pixel, and check the Overview or Test Events tab. After browsing a product or placing a test order on your store, you should see PAGE_VIEW, VIEW_CONTENT, ADD_CART, START_CHECKOUT, and PURCHASE events appear with both Browser and Server sources.",
  },
  {
    category: "Catalog Sync",
    question: "How does Product Catalog Sync keep inventory and prices accurate?",
    answer:
      "Clicking Sync Catalog Now performs a full bulk sync of all active Shopify products and variants. Afterward, real-time Shopify webhooks automatically push new products, price edits, inventory changes, and deletions to Snapchat within seconds so Dynamic Shopping Ads never promote out-of-stock items.",
  },
  {
    category: "Catalog Sync",
    question: "Why were some products skipped during a catalog sync?",
    answer:
      "Snapchat's Product Catalog specification requires every synced item to be Active and have at least one valid product image URL (image_link). Draft/archived products or variants missing both a variant image and a featured product image are automatically skipped to prevent feed errors.",
  },
  {
    category: "Privacy & Security",
    question: "Does this app respect GDPR and Shopify Customer Privacy settings?",
    answer:
      "Yes. Our Web Pixel declares analytics and marketing purposes with Shopify's Customer Privacy API and automatically respects your store's cookie consent banner and CCPA/CPRA opt-out preferences.",
  },
  {
    category: "Privacy & Security",
    question: "How is customer data and my Snapchat access token protected?",
    answer:
      "Your Snapchat OAuth tokens are encrypted at rest using AES-256-GCM and refreshed automatically. Customer emails, phone numbers, and address fields sent via CAPI v3 are normalized and hashed with one-way SHA-256 before leaving Shopify's servers, and uninstalling the app revokes stored credentials.",
  },
];

const CATEGORIES = ["All", "Setup & OAuth", "Pixel & CAPI", "Catalog Sync", "Privacy & Security"];

export default function FaqPage() {
  const { snapConnection } = useLoaderData();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");

  const isConnected = snapConnection?.status === "CONNECTED";

  const filteredFaqs = FAQ_ITEMS.filter((item) => {
    const matchesCategory =
      selectedCategory === "All" || item.category === selectedCategory;
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !query ||
      item.question.toLowerCase().includes(query) ||
      item.answer.toLowerCase().includes(query) ||
      item.category.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });

  return (
    <s-page heading="FAQ">
      <s-button slot="primary-action" href="/app/data-sharing">
        Go to Data Sharing
      </s-button>

      {/* Search & Category Filter */}
      <s-section heading="Search &amp; Filter Help Topics">
        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="base">
            <s-search-field
              label="Search questions"
              placeholder="Search Pixel, CAPI deduplication, catalog sync, GDPR..."
              value={searchQuery}
              onInput={(e) => setSearchQuery(e.target.value)}
            />

            <s-stack direction="inline" gap="small">
              {CATEGORIES.map((category) => (
                <s-button
                  key={category}
                  variant={selectedCategory === category ? "primary" : "secondary"}
                  onClick={() => setSelectedCategory(category)}
                >
                  {category}
                </s-button>
              ))}
            </s-stack>
          </s-stack>
        </s-box>
      </s-section>

      {/* Filtered FAQ List */}
      <s-section
        heading={`Frequently Asked Questions (${filteredFaqs.length})`}
      >
        {filteredFaqs.length === 0 ? (
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack direction="block" gap="base">
              <s-paragraph>
                No matching questions found for &ldquo;{searchQuery}&rdquo;.
              </s-paragraph>
              <s-stack direction="inline" gap="base">
                <s-button
                  variant="secondary"
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedCategory("All");
                  }}
                >
                  Reset Filters
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        ) : (
          <s-stack direction="block" gap="base">
            {filteredFaqs.map((item, idx) => (
              <s-box
                key={idx}
                padding="base"
                borderWidth="base"
                borderRadius="base"
              >
                <s-stack direction="block" gap="small">
                  <s-stack direction="inline" gap="base" align="center">
                    <s-heading>{item.question}</s-heading>
                    <s-badge tone="neutral">{item.category}</s-badge>
                  </s-stack>
                  <s-paragraph>{item.answer}</s-paragraph>
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-section>

      {/* Aside 1: Live Setup Health Checklist */}
      <s-section slot="aside" heading="Quick Troubleshooting Checklist">
        <s-unordered-list>
          <s-list-item>
            <s-text>
              <strong>Snapchat Account:</strong>{" "}
              {isConnected ? "Connected" : "Not connected"}
            </s-text>
          </s-list-item>
          <s-list-item>
            <s-text>
              <strong>Ad Account:</strong>{" "}
              {snapConnection?.adAccountId ? "Selected" : "Missing"}
            </s-text>
          </s-list-item>
          <s-list-item>
            <s-text>
              <strong>Web Pixel:</strong>{" "}
              {snapConnection?.pixelId ? "Active" : "Not configured"}
            </s-text>
          </s-list-item>
          <s-list-item>
            <s-text>
              <strong>CAPI v3:</strong>{" "}
              {snapConnection?.capiEnabled ? "Enabled" : "Disabled"}
            </s-text>
          </s-list-item>
          <s-list-item>
            <s-text>
              <strong>Product Catalog:</strong>{" "}
              {snapConnection?.catalogId ? "Mapped" : "Unmapped"}
            </s-text>
          </s-list-item>
        </s-unordered-list>
      </s-section>

      {/* Aside 2: External Resources */}
      <s-section slot="aside" heading="Need More Help?">
        <s-paragraph>
          Verify that your Snapchat Ad Account, Pixel, and Catalog are all
          linked under the same Snapchat Business Organization.
        </s-paragraph>
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/data-sharing">Check Data Sharing Status</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/about">View Supported Events &amp; Specs</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://businesshelp.snapchat.com" target="_blank">
              Snapchat Business Help Center
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="https://ads.snapchat.com" target="_blank">
              Snapchat Events Manager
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