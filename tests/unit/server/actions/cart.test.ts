import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(),
    signInAnonymous: vi.fn(),
    guestLimit: vi.fn(),
    headers: vi.fn(),
    productFindUnique: vi.fn(),
    purchaseItemFindFirst: vi.fn(),
    cartUpsert: vi.fn(),
    cartFindUnique: vi.fn(),
    cartItemCreate: vi.fn(),
    cartItemDeleteMany: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
    getSessionUser: mocks.getSessionUser,
}));

vi.mock("@/lib/auth", () => ({
    auth: { api: { signInAnonymous: mocks.signInAnonymous } },
}));

vi.mock("@/lib/ratelimit", () => ({
    guestSessionRatelimit: { limit: mocks.guestLimit },
}));

vi.mock("next/headers", () => ({ headers: mocks.headers }));

vi.mock("@/lib/prisma", () => ({
    default: {
        product: {
            findUnique: mocks.productFindUnique,
        },
        purchaseItem: {
            findFirst: mocks.purchaseItemFindFirst,
        },
        cart: {
            upsert: mocks.cartUpsert,
            findUnique: mocks.cartFindUnique,
        },
        cartItem: {
            create: mocks.cartItemCreate,
            deleteMany: mocks.cartItemDeleteMany,
        },
    },
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { addToCart, removeFromCart } from "@/server/actions/cart";

const userId = "user-1";
const productId = "product-1";

describe("addToCart", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getSessionUser.mockResolvedValue({ id: userId });
        mocks.headers.mockResolvedValue(new Headers());
        mocks.guestLimit.mockResolvedValue({ success: true });
        mocks.signInAnonymous.mockResolvedValue({ user: { id: "guest-1" } });
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: true,
        });
        mocks.purchaseItemFindFirst.mockResolvedValue(null);
        mocks.cartUpsert.mockResolvedValue({ id: "cart-1" });
        mocks.cartItemCreate.mockResolvedValue({ id: "cart-item-1" });
    });

    it("creates an anonymous session for guests and adds the item", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        const requestHeaders = new Headers();
        mocks.headers.mockResolvedValue(requestHeaders);

        const result = await addToCart(productId);

        expect(mocks.guestLimit).toHaveBeenCalledWith("anonymous");
        expect(mocks.signInAnonymous).toHaveBeenCalledWith({ headers: requestHeaders });
        expect(mocks.cartUpsert).toHaveBeenCalledWith({
            where: { userId: "guest-1" },
            create: { userId: "guest-1" },
            update: {},
            select: { id: true },
        });
        expect(result).toEqual({
            success: true,
            status: "added",
            message: "Item added to your cart.",
        });
    });

    it("rejects guests when the guest-session rate limit is exceeded", async () => {
        mocks.getSessionUser.mockResolvedValue(null);
        mocks.guestLimit.mockResolvedValue({ success: false });

        const result = await addToCart(productId);

        expect(result).toEqual({
            success: false,
            status: "unauthenticated",
            message: "Not authenticated.",
        });
        expect(mocks.signInAnonymous).not.toHaveBeenCalled();
        expect(mocks.productFindUnique).not.toHaveBeenCalled();
    });

    it("rejects guests when anonymous sign-in fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.getSessionUser.mockResolvedValue(null);
        mocks.signInAnonymous.mockRejectedValue(new Error("auth down"));

        const result = await addToCart(productId);

        expect(result).toEqual({
            success: false,
            status: "unauthenticated",
            message: "Not authenticated.",
        });
        expect(mocks.productFindUnique).not.toHaveBeenCalled();
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it("rejects a product that no longer exists", async () => {
        mocks.productFindUnique.mockResolvedValue(null);

        const result = await addToCart(productId);

        expect(result).toEqual({
            success: false,
            status: "not-found",
            message: "This product no longer exists.",
        });
        expect(mocks.cartItemCreate).not.toHaveBeenCalled();
    });

    it("rejects an unpublished product", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: "seller-1",
            isPublished: false,
        });

        const result = await addToCart(productId);

        expect(result.status).toBe("unavailable");
        expect(mocks.cartItemCreate).not.toHaveBeenCalled();
    });

    it("rejects the seller's own product", async () => {
        mocks.productFindUnique.mockResolvedValue({
            sellerId: userId,
            isPublished: true,
        });

        const result = await addToCart(productId);

        expect(result.status).toBe("own-product");
        expect(mocks.cartItemCreate).not.toHaveBeenCalled();
    });

    it("rejects a product the buyer already owns", async () => {
        mocks.purchaseItemFindFirst.mockResolvedValue({ id: "purchase-item-1" });

        const result = await addToCart(productId);

        expect(result.status).toBe("owned");
        expect(mocks.cartItemCreate).not.toHaveBeenCalled();
    });

    it("creates the cart when missing and adds the item", async () => {
        const result = await addToCart(productId);

        expect(mocks.cartUpsert).toHaveBeenCalledWith({
            where: { userId },
            create: { userId },
            update: {},
            select: { id: true },
        });
        expect(mocks.cartItemCreate).toHaveBeenCalledWith({
            data: { cartId: "cart-1", productId },
        });
        expect(result).toEqual({
            success: true,
            status: "added",
            message: "Item added to your cart.",
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/cart");
    });

    it("treats a unique-constraint violation as an existing item", async () => {
        mocks.cartItemCreate.mockRejectedValue(
            Object.assign(new Error("Unique constraint"), { code: "P2002" }),
        );

        const result = await addToCart(productId);

        expect(result).toEqual({
            success: true,
            status: "exist",
            message: "This item is already in your cart.",
        });
    });

    it("returns a generic failure for unexpected errors", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.cartItemCreate.mockRejectedValue(new Error("db down"));

        const result = await addToCart(productId);

        expect(result).toEqual({
            success: false,
            status: "error",
            message: "Unable to add item to your cart.",
        });
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });
});

describe("removeFromCart", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getSessionUser.mockResolvedValue({ id: userId });
        mocks.cartFindUnique.mockResolvedValue({ id: "cart-1" });
        mocks.cartItemDeleteMany.mockResolvedValue({ count: 1 });
    });

    it("rejects unauthenticated users", async () => {
        mocks.getSessionUser.mockResolvedValue(null);

        const result = await removeFromCart("cart-item-1");

        expect(result).toEqual({ success: false, message: "Not authenticated." });
        expect(mocks.cartItemDeleteMany).not.toHaveBeenCalled();
    });

    it("fails when the user has no cart", async () => {
        mocks.cartFindUnique.mockResolvedValue(null);

        const result = await removeFromCart("cart-item-1");

        expect(result).toEqual({ success: false, message: "Cart not found." });
        expect(mocks.cartItemDeleteMany).not.toHaveBeenCalled();
    });

    it("fails when the item is not in the user's cart", async () => {
        mocks.cartItemDeleteMany.mockResolvedValue({ count: 0 });

        const result = await removeFromCart("cart-item-1");

        expect(result).toEqual({
            success: false,
            message: "This item is not in your cart.",
        });
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it("removes an item owned by the user's cart", async () => {
        const result = await removeFromCart("cart-item-1");

        expect(mocks.cartItemDeleteMany).toHaveBeenCalledWith({
            where: { id: "cart-item-1", cartId: "cart-1" },
        });
        expect(result).toEqual({
            success: true,
            message: "Item removed from your cart.",
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/cart");
    });

    it("returns a generic failure for unexpected errors", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.cartFindUnique.mockRejectedValue(new Error("db down"));

        const result = await removeFromCart("cart-item-1");

        expect(result).toEqual({
            success: false,
            message: "Unable to remove item from your cart.",
        });
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });
});
