/**
 * Extend Shopify Checkout with a custom Post Purchase user experience.
 *
 * ShouldRender: Called first during checkout. Fetches the merchant's
 *   configured upsell offer from the app backend. If none is configured,
 *   skips the post-purchase page entirely.
 *
 * Render: Displays the upsell offer with real product data and applies
 *   the changeset via a signed JWT from our backend.
 */
import React, { useState } from "react";

import {
  extend,
  render,
  BlockStack,
  Button,
  CalloutBanner,
  Heading,
  Image,
  Layout,
  TextBlock,
  TextContainer,
  View,
} from "@shopify/post-purchase-ui-extensions-react";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Derives the app's backend URL from the shop's storefront URL.
 * In Shopify post-purchase extensions, inputData.shop.storefrontUrl is always
 * present (e.g. "https://my-store.myshopify.com"). We use it to call our
 * own backend API routes via the SHOPIFY_APP_URL set in the extension env.
 */
function getAppUrl() {
  // The Shopify CLI injects APP_URL at build time via shopify.extension.toml
  // eslint-disable-next-line no-undef
  return typeof APP_URL !== "undefined" ? APP_URL : "";
}

async function fetchOffer(shop) {
  const appUrl = getAppUrl();
  if (!appUrl) {
    console.warn("[upsell] APP_URL not set — skipping offer fetch");
    return null;
  }
  const res = await fetch(
    `${appUrl}/api/upsell-offer?shop=${encodeURIComponent(shop)}`
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data.offer ?? null;
}

// ─── ShouldRender ─────────────────────────────────────────────────────────────

extend("Checkout::PostPurchase::ShouldRender", async ({ inputData, storage }) => {
  const shop = inputData.shop.domain; // e.g. "my-store.myshopify.com"

  const offer = await fetchOffer(shop);

  if (!offer) {
    // No active offer configured — skip post-purchase page
    return { render: false };
  }

  // Persist the offer so Render doesn't need to re-fetch
  await storage.update({ offer, shop });

  return { render: true };
});

// ─── Render ───────────────────────────────────────────────────────────────────

render("Checkout::PostPurchase::Render", App);

export function App({ storage, inputData, applyChangeset, done }) {
  const { offer, shop } = storage.initialData;
  // applyChangeset, done, inputData are injected as props by render()
  const [loading, setLoading] = useState(false);
  const [declined, setDeclined] = useState(false);

  const handleAccept = async () => {
    setLoading(true);

    const changes = [
      {
        type: "add_variant",
        variantId: offer.variantId,
        quantity: 1,
        discount: {
          value: offer.discountPercent,
          valueType: "percentage",
          title: `${offer.discountPercent}% Upsell Discount`,
        },
      },
    ];

    try {
      const appUrl = getAppUrl();
      const response = await fetch(`${appUrl}/api/sign-changeset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referenceId: inputData.initialPurchase.referenceId,
          changes,
          shop,
        }),
      });

      const { token, error } = await response.json();

      if (error || !token) {
        throw new Error(error || "No token received from backend");
      }

      const result = await applyChangeset(token);
      console.log("[upsell] Changeset applied:", result);
      done();
    } catch (err) {
      console.error("[upsell] Failed to apply changeset:", err);
      done();
    }
  };

  const handleDecline = () => {
    setDeclined(true);
    done();
  };

  if (!offer) return null;

  const discountedPrice = (() => {
    const raw = parseFloat(offer.price?.replace(/[^0-9.]/g, "") || "0");
    const discounted = raw * (1 - offer.discountPercent / 100);
    return `$${discounted.toFixed(2)}`;
  })();

  return (
    <BlockStack spacing="loose">
      <CalloutBanner title="Exclusive One-Time Offer!">
        Don't close this page! You have unlocked a special discount based on
        your purchase.
      </CalloutBanner>
      <Layout
        maxInlineSize={0.95}
        media={[
          { viewportSize: "small", sizes: [1, 30, 1] },
          { viewportSize: "medium", sizes: [300, 30, 0.5] },
          { viewportSize: "large", sizes: [400, 30, 0.33] },
        ]}
      >
        <View>
          {offer.imageUrl ? (
            <Image source={offer.imageUrl} />
          ) : null}
        </View>
        <View />
        <BlockStack spacing="xloose">
          <TextContainer>
            <Heading>{offer.productTitle}</Heading>
            {offer.variantTitle && (
              <TextBlock subdued>{offer.variantTitle}</TextBlock>
            )}
            <TextBlock>{offer.description}</TextBlock>
            <TextBlock subdued>
              <s style={{ textDecoration: "line-through" }}>{offer.price}</s>
            </TextBlock>
            <TextBlock size="large" emphasized>
              {discountedPrice} — {offer.discountPercent}% off
            </TextBlock>
          </TextContainer>
          <BlockStack spacing="tight">
            <Button submit onPress={handleAccept} loading={loading}>
              Add to my order now
            </Button>
            <Button plain onPress={handleDecline} disabled={loading}>
              No thanks, I'll pass
            </Button>
          </BlockStack>
        </BlockStack>
      </Layout>
    </BlockStack>
  );
}