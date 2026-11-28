import prisma from "../db.server";
import { decryptToken, encryptToken } from "../utils/encryption.server";

const SNAP_AUTH_BASE = "https://accounts.snapchat.com/login/oauth2";
const SNAP_API_BASE = "https://adsapi.snapchat.com/v1";

export function getSnapRedirectUri(requestUrl) {
  const url = new URL(requestUrl);
  // Enforce HTTPS for Shopify tunnels & production
  const protocol = url.hostname === "localhost" ? "http:" : "https:";
  return `${protocol}//${url.host}/auth/snapchat/callback`;
}

export async function exchangeSnapCodeForTokens({ code, redirectUri }) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.SNAP_CLIENT_ID,
    client_secret: process.env.SNAP_CLIENT_SECRET,
    code,
    redirect_uri: redirectUri,
  });

  const response = await fetch(`${SNAP_AUTH_BASE}/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Snapchat token exchange failed (${response.status}): ${errorText}`);
  }

  return response.json();
}

export async function getValidSnapAccessToken(shop) {
  const account = await prisma.snapchatAccount.findUnique({
    where: { shop },
  });

  if (!account || !account.refreshTokenEnc || account.status === "DISCONNECTED") {
    throw new Error("Snapchat account is not connected.");
  }

  const fiveMinutesFromNow = new Date(Date.now() + 5 * 60 * 1000);

  // Return existing token if still valid
  if (
    account.accessTokenEnc &&
    account.tokenExpiresAt &&
    account.tokenExpiresAt > fiveMinutesFromNow
  ) {
    return decryptToken(account.accessTokenEnc);
  }

  // Otherwise refresh token automatically
  const refreshToken = decryptToken(account.refreshTokenEnc);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: process.env.SNAP_CLIENT_ID,
    client_secret: process.env.SNAP_CLIENT_SECRET,
    refresh_token: refreshToken,
  });

  const response = await fetch(`${SNAP_AUTH_BASE}/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    await prisma.snapchatAccount.update({
      where: { shop },
      data: { status: "EXPIRED" },
    });
    throw new Error("Snapchat refresh token expired. Merchant must reconnect.");
  }

  const tokenData = await response.json();
  const expiresAt = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);

  await prisma.snapchatAccount.update({
    where: { shop },
    data: {
      accessTokenEnc: encryptToken(tokenData.access_token),
      ...(tokenData.refresh_token
        ? { refreshTokenEnc: encryptToken(tokenData.refresh_token) }
        : {}),
      tokenExpiresAt: expiresAt,
      status: "CONNECTED",
    },
  });

  return tokenData.access_token;
}

export async function snapApiFetch(shop, endpoint, options = {}) {
  const accessToken = await getValidSnapAccessToken(shop);

  const response = await fetch(`${SNAP_API_BASE}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Snapchat API error [${endpoint}] (${response.status}): ${text}`);
  }

  return response.json();
}