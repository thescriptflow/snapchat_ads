import { useEffect } from "react";
import {
  Outlet,
  useLoaderData,
  useNavigation,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);

  // Fetch merchant's Snapchat connection state once at the layout level
  const snapConnection = await prisma.snapchatAccount.findUnique({
    where: { shop: session.shop },
    select: {
      id: true,
      snapOrganizationName: true,
      adAccountId: true,
      pixelId: true,
      catalogId: true,
      capiEnabled: true,
      status: true,
    },
  });

  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    shop: session.shop,
    snapConnection,
  };
};

function RouteProgressBar({ isNavigating }) {
  if (!isNavigating) return null;

  return (
    <>
      <style>{`
        @keyframes snap-route-progress {
          0% {
            transform: translateX(-100%) scaleX(0.2);
          }
          50% {
            transform: translateX(0%) scaleX(0.6);
          }
          100% {
            transform: translateX(100%) scaleX(0.2);
          }
        }
        .snap-top-loader {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          height: 3px;
          z-index: 9999;
          overflow: hidden;
          background-color: rgba(0, 0, 0, 0.06);
          pointer-events: none;
        }
        .snap-top-loader-bar {
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, #008060, #00a47c, #fffc00);
          transform-origin: left center;
          animation: snap-route-progress 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
      `}</style>
      <div className="snap-top-loader" role="progressbar" aria-label="Loading page">
        <div className="snap-top-loader-bar" />
      </div>
    </>
  );
}

function AppShell({ shop, snapConnection }) {
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const isNavigating = navigation.state === "loading";

  // Sync with Shopify App Bridge's native top frame loading bar
  useEffect(() => {
    shopify.loading(isNavigating);
    return () => shopify.loading(false);
  }, [isNavigating, shopify]);

  return (
    <>
      <RouteProgressBar isNavigating={isNavigating} />

      <s-app-nav>
        <s-link href="/app" rel="home">
          Snapchat Ads
        </s-link>
        <s-link href="/app/data-sharing">Data Sharing</s-link>
        <s-link href="/app/about">About</s-link>
        <s-link href="/app/faq">FAQ</s-link>
      </s-app-nav>

      <div
        style={{
          opacity: isNavigating ? 0.65 : 1,
          transition: "opacity 180ms ease-in-out",
          pointerEvents: isNavigating ? "none" : "auto",
        }}
      >
        <Outlet context={{ shop, snapConnection }} />
      </div>
    </>
  );
}

export default function App() {
  const { apiKey, shop, snapConnection } = useLoaderData();

  return (
    <AppProvider apiKey={apiKey}>
      <AppShell shop={shop} snapConnection={snapConnection} />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};