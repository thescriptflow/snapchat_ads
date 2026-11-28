import crypto from "node:crypto";
import { redirect } from "react-router";
import { getSnapRedirectUri } from "../services/snapchat.server";

function signState(payload) {
  const json = JSON.stringify(payload);
  const encoded = Buffer.from(json).toString("base64url");
  const signature = crypto
    .createHmac("sha256", process.env.SHOPIFY_API_SECRET)
    .update(encoded)
    .digest("hex");

  return `${encoded}.${signature}`;
}

export const loader = async ({ request }) => {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");

  if (!shop || !shop.endsWith(".myshopify.com")) {
    throw new Response("Invalid or missing shop parameter.", { status: 400 });
  }

  const state = signState({
    shop,
    nonce: crypto.randomBytes(16).toString("hex"),
    ts: Date.now(),
  });

  const redirectUri = getSnapRedirectUri(request.url);

  const snapAuthUrl = new URL("https://accounts.snapchat.com/login/oauth2/authorize");
  snapAuthUrl.searchParams.set("client_id", process.env.SNAP_CLIENT_ID);
  snapAuthUrl.searchParams.set("redirect_uri", redirectUri);
  snapAuthUrl.searchParams.set("response_type", "code");
  snapAuthUrl.searchParams.set(
    "scope",
    "snapchat-marketing-api snapchat-offline-conversions-api"
  );
  snapAuthUrl.searchParams.set("state", state);

  return redirect(snapAuthUrl.toString());
};