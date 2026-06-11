import { useEffect, useState, useCallback } from "react";
import { useLoaderData, useFetcher, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";

// ─── Loader ────────────────────────────────────────────────────────────────
export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const offer = await prisma.upsellOffer.findUnique({
    where: { shop: session.shop },
  });
  return { offer: offer ?? null, shop: session.shop };
};

// ─── Action ────────────────────────────────────────────────────────────────
export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "save") {
    const data = {
      shop: session.shop,
      productId: formData.get("productId"),
      productTitle: formData.get("productTitle"),
      variantId: formData.get("variantId"),
      variantTitle: formData.get("variantTitle") || null,
      price: formData.get("price"),
      imageUrl: formData.get("imageUrl") || null,
      discountPercent: parseInt(formData.get("discountPercent") || "20", 10),
      isActive: formData.get("isActive") === "true",
    };

    const offer = await prisma.upsellOffer.upsert({
      where: { shop: session.shop },
      create: data,
      update: {
        productId: data.productId,
        productTitle: data.productTitle,
        variantId: data.variantId,
        variantTitle: data.variantTitle,
        price: data.price,
        imageUrl: data.imageUrl,
        discountPercent: data.discountPercent,
        isActive: data.isActive,
      },
    });

    return { success: true, offer };
  }

  if (intent === "toggle") {
    const isActive = formData.get("isActive") === "true";
    const offer = await prisma.upsellOffer.update({
      where: { shop: session.shop },
      data: { isActive },
    });
    return { success: true, offer };
  }

  if (intent === "delete") {
    await prisma.upsellOffer.delete({ where: { shop: session.shop } });
    return { success: true, offer: null };
  }

  return { error: "Unknown intent" };
};

// ─── Component ─────────────────────────────────────────────────────────────
export default function UpsellOfferPage() {
  const { offer: initialOffer, shop } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [offer, setOffer] = useState(initialOffer);
  const [selectedProduct, setSelectedProduct] = useState(
    initialOffer
      ? {
          id: initialOffer.productId,
          title: initialOffer.productTitle,
          variantId: initialOffer.variantId,
          variantTitle: initialOffer.variantTitle,
          price: initialOffer.price,
          imageUrl: initialOffer.imageUrl,
        }
      : null
  );
  const [discountPercent, setDiscountPercent] = useState(
    initialOffer?.discountPercent ?? 20
  );
  const [isActive, setIsActive] = useState(initialOffer?.isActive ?? true);
  const [isSaving, setIsSaving] = useState(false);

  // Sync with fetcher response
  useEffect(() => {
    if (fetcher.data?.offer !== undefined) {
      setOffer(fetcher.data.offer);
      setIsSaving(false);
      if (fetcher.data.success) {
        shopify.toast.show(
          fetcher.data.offer ? "Upsell offer saved!" : "Upsell offer removed."
        );
      }
    }
  }, [fetcher.data, shopify]);

  // Open Shopify ResourcePicker to select a product
  const openProductPicker = useCallback(async () => {
    const selected = await shopify.resourcePicker({
      type: "product",
      action: "select",
      filter: { variants: true },
    });

    if (!selected?.length) return;

    const product = selected[0];
    const variant = product.variants?.[0];
    if (!variant) return;

    // Extract numeric ID from GID
    const rawPrice = variant.price;
    const formattedPrice = `$${parseFloat(rawPrice).toFixed(2)}`;

    setSelectedProduct({
      id: product.id,
      title: product.title,
      variantId: variant.id,
      variantTitle: variant.title !== "Default Title" ? variant.title : null,
      price: formattedPrice,
      imageUrl: product.images?.[0]?.originalSrc ?? null,
    });
  }, [shopify]);

  const handleSave = () => {
    if (!selectedProduct) {
      shopify.toast.show("Please select a product first.", { isError: true });
      return;
    }
    setIsSaving(true);
    const fd = new FormData();
    fd.append("intent", "save");
    fd.append("productId", selectedProduct.id);
    fd.append("productTitle", selectedProduct.title);
    fd.append("variantId", selectedProduct.variantId);
    fd.append("variantTitle", selectedProduct.variantTitle ?? "");
    fd.append("price", selectedProduct.price);
    fd.append("imageUrl", selectedProduct.imageUrl ?? "");
    fd.append("discountPercent", String(discountPercent));
    fd.append("isActive", String(isActive));
    fetcher.submit(fd, { method: "POST" });
  };

  const handleToggle = () => {
    const next = !isActive;
    setIsActive(next);
    const fd = new FormData();
    fd.append("intent", "toggle");
    fd.append("isActive", String(next));
    fetcher.submit(fd, { method: "POST" });
  };

  const handleDelete = () => {
    const fd = new FormData();
    fd.append("intent", "delete");
    fetcher.submit(fd, { method: "POST" });
    setSelectedProduct(null);
    setOffer(null);
  };

  const isLoading =
    ["loading", "submitting"].includes(fetcher.state) || isSaving;

  const discountedPrice = selectedProduct
    ? `$${(
        (parseFloat(selectedProduct.price.replace("$", "")) *
          (100 - discountPercent)) /
        100
      ).toFixed(2)}`
    : null;

  return (
    <s-page heading="Post-Purchase Upsell Offer">
      {/* Status Banner */}
      {offer && (
        <s-banner
          slot="banner"
          status={offer.isActive ? "success" : "warning"}
          title={
            offer.isActive
              ? "Upsell offer is LIVE"
              : "Upsell offer is paused"
          }
        >
          {offer.isActive
            ? `Customers will see "${offer.productTitle}" after checkout.`
            : "Toggle active below to start showing the offer again."}
        </s-banner>
      )}

      {/* Product Selection */}
      <s-section heading="Choose Your Upsell Product">
        <s-paragraph>
          Pick a product from your store to offer customers right after they
          complete checkout. The first variant will be used.
        </s-paragraph>

        <s-stack direction="block" gap="base">
          <s-button onClick={openProductPicker} {...(isLoading ? { loading: true } : {})}>
            {selectedProduct ? "Change Product" : "Select a Product"}
          </s-button>

          {selectedProduct && (
            <s-box
              padding="base"
              borderWidth="base"
              borderRadius="base"
              background="subdued"
            >
              <s-stack direction="inline" gap="base">
                {selectedProduct.imageUrl && (
                  <img
                    src={selectedProduct.imageUrl}
                    alt={selectedProduct.title}
                    style={{
                      width: 80,
                      height: 80,
                      objectFit: "cover",
                      borderRadius: 8,
                    }}
                  />
                )}
                <s-stack direction="block" gap="tight">
                  <s-text fontWeight="bold">{selectedProduct.title}</s-text>
                  {selectedProduct.variantTitle && (
                    <s-text subdued>{selectedProduct.variantTitle}</s-text>
                  )}
                  <s-text>Original price: {selectedProduct.price}</s-text>
                  {discountedPrice && (
                    <s-text>
                      Offer price ({discountPercent}% off):{" "}
                      <s-text fontWeight="bold">{discountedPrice}</s-text>
                    </s-text>
                  )}
                </s-stack>
              </s-stack>
            </s-box>
          )}
        </s-stack>
      </s-section>

      {/* Discount Config */}
      <s-section heading="Discount Settings">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Set the percentage discount customers receive on this item when
            accepting the upsell. This discount is applied via a signed
            changeset so it cannot be forged.
          </s-paragraph>

          <s-stack direction="inline" gap="base" blockAlign="center">
            <s-text>Discount percentage:</s-text>
            <input
              id="discount-input"
              type="number"
              min="1"
              max="90"
              value={discountPercent}
              onChange={(e) =>
                setDiscountPercent(
                  Math.min(90, Math.max(1, parseInt(e.target.value) || 1))
                )
              }
              style={{
                width: 72,
                padding: "6px 10px",
                fontSize: 16,
                borderRadius: 6,
                border: "1px solid #c9cccf",
              }}
            />
            <s-text>%</s-text>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Active Toggle + Save */}
      <s-section heading="Offer Status">
        <s-stack direction="block" gap="base">
          <s-stack direction="inline" gap="base" blockAlign="center">
            <s-text>Show offer to customers:</s-text>
            <input
              id="active-toggle"
              type="checkbox"
              checked={isActive}
              onChange={handleToggle}
              style={{ width: 20, height: 20, cursor: "pointer" }}
            />
            <s-text fontWeight="bold">{isActive ? "Active" : "Paused"}</s-text>
          </s-stack>

          <s-stack direction="inline" gap="base">
            <s-button
              variant="primary"
              onClick={handleSave}
              {...(isLoading ? { loading: true } : {})}
            >
              Save Offer
            </s-button>
            {offer && (
              <s-button variant="destructive" onClick={handleDelete}>
                Remove Offer
              </s-button>
            )}
          </s-stack>
        </s-stack>
      </s-section>

      {/* How it Works */}
      <s-section slot="aside" heading="How it works">
        <s-unordered-list>
          <s-list-item>
            Customer completes checkout on your store.
          </s-list-item>
          <s-list-item>
            The post-purchase page appears with your chosen upsell product.
          </s-list-item>
          <s-list-item>
            Customer clicks "Add to my order" — item is added with the
            discount, no new payment required.
          </s-list-item>
          <s-list-item>
            You increase average order value with zero friction.
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section slot="aside" heading="Technical details">
        <s-paragraph>
          <s-text>Shop: </s-text>
          <s-text subdued>{shop}</s-text>
        </s-paragraph>
        {offer && (
          <>
            <s-paragraph>
              <s-text>Variant ID: </s-text>
              <s-text subdued style={{ wordBreak: "break-all" }}>
                {offer.variantId}
              </s-text>
            </s-paragraph>
            <s-paragraph>
              <s-text>Last updated: </s-text>
              <s-text subdued>
                {new Date(offer.updatedAt).toLocaleString()}
              </s-text>
            </s-paragraph>
          </>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  return boundary.error(error);
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
