import { data as json } from "react-router";
import jwt from "jsonwebtoken";
import prisma from "../db.server";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const action = async ({ request }) => {
  // Handle CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    const body = await request.json();
    const { referenceId, changes, shop } = body;

    const secret = process.env.SHOPIFY_API_SECRET;
    const apiKey = process.env.SHOPIFY_API_KEY;

    if (!secret || !apiKey) {
      throw new Error("Missing Shopify API credentials in environment");
    }

    // Validate the variant against the shop's configured offer (prevents spoofing)
    if (shop && changes?.length > 0) {
      const configuredOffer = await prisma.upsellOffer.findUnique({
        where: { shop },
      });

      if (configuredOffer && configuredOffer.isActive) {
        const requestedVariantId = changes[0]?.variantId;
        if (requestedVariantId !== configuredOffer.variantId) {
          console.warn(
            `[sign-changeset] Variant mismatch for shop ${shop}: requested=${requestedVariantId}, configured=${configuredOffer.variantId}`
          );
          return json(
            { error: "Variant ID does not match the configured upsell offer" },
            { status: 403, headers: CORS_HEADERS }
          );
        }
      }
    }

    // Sign the JWT token for the changeset
    const token = jwt.sign(
      {
        iss: apiKey,
        jti: Math.random().toString(36).substring(7),
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60,
        sub: referenceId,
        changes: changes,
      },
      secret
    );

    return json({ token }, { headers: CORS_HEADERS });
  } catch (error) {
    console.error("Failed to sign changeset:", error);
    return json(
      { error: error.message },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
