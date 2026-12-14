import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    productFindUnique: vi.fn(),
    purchaseItemFindFirst: vi.fn(),
    cartFindUnique: vi.fn(),
    purchaseItemFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        product: { findUnique: mocks.productFindUnique },
        purchaseItem: {
            findFirst: mocks.purchaseItemFindFirst,
            findMany: mocks.purchaseItemFindMany,
        },
        cart: { findUnique: mocks.cartFindUnique },
    },
}));

import { ACCESS_GRANTING_PURCHASE_STATUSES } from "@/lib/purchases/access";
import { getCartRejection, getCartSnapshot } from "@/lib/cart/queries";

const userId = "buyer-1";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.purchaseItemFindFirst.mockResolvedValue(null);
    mocks.purchaseItemFindMany.mockResolvedValue([]);
});

describe("getCartRejection", () => {
    it("reports a missing product", async () => {
        mocks.productFindUnique.mockResolvedValue(null);

        await expect(getCartRejection(userId, "product-1")).resolves.toBe("not-found");
    });

    it("accepts a published product from another seller", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: true,
        });

        await expect(getCartRejection(userId, "product-1")).resolves.toBeNull();
    });

    it("rejects an unpublished product", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: false,
        });

        await expect(getCartRejection(userId, "product-1")).resolves.toBe("unavailable");
    });

    it("rejects the seller's own product", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: userId,
            isPublished: true,
        });

        await expect(getCartRejection(userId, "product-1")).resolves.toBe("own-product");
    });

    it("rejects a product the buyer already has access to", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: true,
        });
        mocks.purchaseItemFindFirst.mockResolvedValue({ id: "purchase-item-1" });

        await expect(getCartRejection(userId, "product-1")).resolves.toBe("owned");
    });

    it("only counts purchases that still grant access", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: true,
        });

        await getCartRejection(userId, "product-1");

        expect(mocks.purchaseItemFindFirst).toHaveBeenCalledWith({
            where: {
                productId: "product-1",
                purchase: {
                    buyerId: userId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { id: true },
        });
    });
});

describe("getCartSnapshot", () => {
    it("returns an empty snapshot when the user has no cart", async () => {
        mocks.cartFindUnique.mockResolvedValue(null);

        await expect(getCartSnapshot(userId)).resolves.toEqual({
            cartId: null,
            lines: [],
        });
        expect(mocks.purchaseItemFindMany).not.toHaveBeenCalled();
    });

    it("returns the cart id without querying purchases when the cart is empty", async () => {
        mocks.cartFindUnique.mockResolvedValue({ id: "cart-1", items: [] });

        await expect(getCartSnapshot(userId)).resolves.toEqual({
            cartId: "cart-1",
            lines: [],
        });
        expect(mocks.purchaseItemFindMany).not.toHaveBeenCalled();
    });

    it("maps cart rows and annotates unpurchasable lines", async () => {
        mocks.cartFindUnique.mockResolvedValue({
            id: "cart-1",
            items: [
                {
                    id: "item-1",
                    productId: "product-1",
                    product: {
                        title: "UI Kit",
                        category: { name: "UI Kits" },
                        price: 1999,
                        images: ["uploads/seller-1/cover.png"],
                        sellerId: "seller-1",
                        isPublished: true,
                    },
                },
                {
                    id: "item-2",
                    productId: "product-2",
                    product: {
                        title: "Owned Kit",
                        category: { name: "Templates" },
                        price: 500,
                        images: [],
                        sellerId: "seller-1",
                        isPublished: true,
                    },
                },
                {
                    id: "item-3",
                    productId: "product-3",
                    product: {
                        title: "Draft Kit",
                        category: { name: "Icons" },
                        price: 100,
                        images: ["uploads/seller-1/draft.png"],
                        sellerId: "seller-2",
                        isPublished: false,
                    },
                },
            ],
        });
        mocks.purchaseItemFindMany.mockResolvedValue([{ productId: "product-2" }]);

        const snapshot = await getCartSnapshot(userId);

        expect(snapshot).toEqual({
            cartId: "cart-1",
            lines: [
                {
                    id: "item-1",
                    productId: "product-1",
                    sellerId: "seller-1",
                    title: "UI Kit",
                    category: "UI Kits",
                    price: 1999,
                    imageKey: "uploads/seller-1/cover.png",
                    issue: null,
                },
                {
                    id: "item-2",
                    productId: "product-2",
                    sellerId: "seller-1",
                    title: "Owned Kit",
                    category: "Templates",
                    price: 500,
                    imageKey: undefined,
                    issue: "already-owned",
                },
                {
                    id: "item-3",
                    productId: "product-3",
                    sellerId: "seller-2",
                    title: "Draft Kit",
                    category: "Icons",
                    price: 100,
                    imageKey: "uploads/seller-1/draft.png",
                    issue: "unpublished",
                },
            ],
        });

        expect(mocks.purchaseItemFindMany).toHaveBeenCalledWith({
            where: {
                productId: { in: ["product-1", "product-2", "product-3"] },
                purchase: {
                    buyerId: userId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { productId: true },
        });
    });
});
