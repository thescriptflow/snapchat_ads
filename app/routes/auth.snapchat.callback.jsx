import crypto from "node:crypto";
import { useEffect } from "react";
import { useLoaderData } from "react-router";
import prisma from "../db.server";
import { encryptToken } from "../utils/encryption.server";
import {
  exchangeSnapCodeForTokens,
  getSnapRedirectUri,
} from "../services/snapchat.server";

function verifyState(stateParam) {
  if (!stateParam || !stateParam.includes(".")) return null;

  const [encoded, signature] = stateParam.split(".");
  const expectedSig = crypto
    .createHmac("sha256", process.env.SHOPIFY_API_SECRET)
    .update(encoded)
    .digest("hex");

  if (
    signature.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))
  ) {
    return null;
  }

  const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));

  // Reject states older than 15 minutes
  if (Date.now() - payload.ts > 15 * 60 * 1000) {
    return null;
  }

  return payload;
}

export const loader = async ({ request }) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  if (oauthError) {
    return { ok: false, error: `Snapchat authorization denied: ${oauthError}` };
  }

  const statePayload = verifyState(stateParam);
  if (!code || !statePayload?.shop) {
    return { ok: false, error: "Invalid or expired OAuth state parameter." };
  }

  const { shop } = statePayload;
  const redirectUri = getSnapRedirectUri(request.url);

  try {
    // 1. Exchange code for access & refresh tokens
    const tokenData = await exchangeSnapCodeForTokens({ code, redirectUri });
    const expiresAt = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);

    // 2. Fetch Snapchat User & Organization details
    const meRes = await fetch("https://adsapi.snapchat.com/v1/me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const meJson = meRes.ok ? await meRes.json() : {};
    const snapUserId = meJson?.me?.id || null;

    const orgsRes = await fetch(
      "https://adsapi.snapchat.com/v1/me/organizations?with_ad_accounts=true",
      {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      }
    );
    const orgsJson = orgsRes.ok ? await orgsRes.json() : {};
    const firstOrg = orgsJson?.organizations?.[0]?.organization || null;
    const firstAdAccount = firstOrg?.ad_accounts?.[0] || null;

    // 3. Upsert encrypted credentials in Prisma
    await prisma.snapchatAccount.upsert({
      where: { shop },
      update: {
        snapUserId,
        snapOrganizationId: firstOrg?.id || null,
        snapOrganizationName: firstOrg?.name || "Snapchat Business",
        adAccountId: firstAdAccount?.id || null,
        adAccountName: firstAdAccount?.name || null,
        accessTokenEnc: encryptToken(tokenData.access_token),
        refreshTokenEnc: encryptToken(tokenData.refresh_token),
        tokenExpiresAt: expiresAt,
        scopes: tokenData.scope || "snapchat-marketing-api snapchat-offline-conversions-api",
        status: "CONNECTED",
      },
      create: {
        shop,
        snapUserId,
        snapOrganizationId: firstOrg?.id || null,
        snapOrganizationName: firstOrg?.name || "Snapchat Business",
        adAccountId: firstAdAccount?.id || null,
        adAccountName: firstAdAccount?.name || null,
        accessTokenEnc: encryptToken(tokenData.access_token),
        refreshTokenEnc: encryptToken(tokenData.refresh_token),
        tokenExpiresAt: expiresAt,
        scopes: tokenData.scope || "snapchat-marketing-api snapchat-offline-conversions-api",
        status: "CONNECTED",
      },
    });

    return { ok: true };
  } catch (error) {
    console.error("Snapchat OAuth callback error:", error);
    return { ok: false, error: error.message || "Failed to connect Snapchat." };
  }
};

export default function SnapchatOAuthCallback() {
  const result = useLoaderData();

  useEffect(() => {
    if (result.ok && window.opener) {
      window.opener.postMessage(
        { type: "SNAPCHAT_OAUTH_SUCCESS" },
        window.location.origin
      );
      window.close();
    }
  }, [result]);

  if (result.ok) {
    return (
      <div style={{ fontFamily: "system-ui", padding: "2rem", textAlign: "center" }}>
        <h3>Snapchat Connected!</h3>
        <p>You can close this window and return to Shopify.</p>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "system-ui", padding: "2rem", textAlign: "center" }}>
      <h3>Connection Failed</h3>
      <p style={{ color: "#d72c0d" }}>{result.error}</p>
      <button onClick={() => window.close()} style={{ padding: "8px 16px" }}>
        Close Window
      </button>
    </div>
  );
}