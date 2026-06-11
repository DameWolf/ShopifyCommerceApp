import { data as json } from "react-router";
import prisma from "../db.server";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

/**
 * Public endpoint called by the post-purchase extension during ShouldRender
 * to determine whether there is an active upsell offer for the shop.
 *
 * GET /api/upsell-offer?shop=my-store.myshopify.com
 */
export const loader = async ({ request }) => {
  // Handle CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");

  if (!shop) {
    return json(
      { error: "Missing shop parameter" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    const offer = await prisma.upsellOffer.findUnique({
      where: { shop },
    });

    if (!offer || !offer.isActive) {
      return json({ offer: null }, { status: 200, headers: CORS_HEADERS });
    }

    return json(
      {
        offer: {
          productId: offer.productId,
          productTitle: offer.productTitle,
          variantId: offer.variantId,
          variantTitle: offer.variantTitle,
          price: offer.price,
          imageUrl: offer.imageUrl,
          discountPercent: offer.discountPercent,
          // Build a friendly description
          description: `Add ${offer.productTitle} to your order for ${offer.discountPercent}% off — exclusive one-time offer!`,
        },
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error) {
    console.error("Failed to fetch upsell offer:", error);
    return json(
      { error: "Internal server error" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// Also handle OPTIONS via action (some routers route OPTIONS to action)
export const action = async ({ request }) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
};
