import crypto from "node:crypto";
import prisma from "../db.server";
import { getValidSnapAccessToken } from "../services/snapchat.server";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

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

// Handle browser CORS preflight OPTIONS requests
export const loader = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  return new Response("Method Not Allowed", { status: 405, headers: CORS_HEADERS });
};

export const action = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: CORS_HEADERS });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400, headers: CORS_HEADERS });
  }

  const {
    shop,
    pixelId,
    eventName,
    eventId,
    eventTime,
    eventSourceUrl,
    userData = {},
    customData = {},
  } = body || {};

  if (!shop || !pixelId || !eventName || !eventId) {
    return new Response("Missing required fields", {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  // Verify shop & pixelId belong to an active connected store
  const snapAccount = await prisma.snapchatAccount.findUnique({
    where: { shop },
    select: { status: true, pixelId: true },
  });

  if (
    !snapAccount ||
    snapAccount.status !== "CONNECTED" ||
    snapAccount.pixelId !== pixelId
  ) {
    return new Response("Unauthorized pixel/shop", {
      status: 403,
      headers: CORS_HEADERS,
    });
  }

  try {
    const accessToken = await getValidSnapAccessToken(shop);

    const forwardedFor = request.headers.get("x-forwarded-for");
    const clientIp = forwardedFor
      ? forwardedFor.split(",")[0].trim()
      : undefined;

    const emailHash = sha256Normalize(userData.email);
    const phoneHash = normalizeAndHashPhone(userData.phone);

    const snapUserData = {
      ...(emailHash ? { em: [emailHash] } : {}),
      ...(phoneHash ? { ph: [phoneHash] } : {}),
      ...(userData.sc_cookie1 ? { sc_cookie1: String(userData.sc_cookie1) } : {}),
      ...(userData.sc_click_id ? { sc_click_id: String(userData.sc_click_id) } : {}),
      ...(clientIp ? { client_ip_address: clientIp } : {}),
      ...(userData.client_user_agent
        ? { client_user_agent: String(userData.client_user_agent) }
        : {}),
    };

    const { client_dedup_id, ...cleanCustomData } = customData;

    const capiPayload = {
      data: [
        {
          event_name: eventName,
          event_time: eventTime || Math.floor(Date.now() / 1000),
          event_id: String(eventId),
          action_source: "WEB",
          event_source_url: eventSourceUrl || `https://${shop}`,
          user_data: snapUserData,
          custom_data: cleanCustomData,
        },
      ],
    };

    const snapRes = await fetch(
      `https://tr.snapchat.com/v3/${pixelId}/events?access_token=${encodeURIComponent(
        accessToken
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(capiPayload),
      }
    );

    if (!snapRes.ok) {
      const errText = await snapRes.text();
      console.error(`Pixel relay Snapchat CAPI error (${snapRes.status}):`, errText);
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Pixel relay error:", error);
    return new Response(JSON.stringify({ ok: false }), {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
};