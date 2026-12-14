"use server";

import { auth } from "@/lib/auth";
import { getSessionUser } from "@/lib/auth/session";
import { getCartRejection } from "@/lib/cart/queries";
import type {
    CartActionResult,
    CartMutationResult,
    CartRejection,
} from "@/lib/cart/types";
import { resolveClientIp } from "@/lib/clientIp";
import { isPrismaError } from "@/lib/prismaErrors";
import prisma from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimitCheck";
import { guestSessionRatelimit } from "@/lib/ratelimit";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

const CART_PATH = "/cart";

const REJECTION_MESSAGES: Record<CartRejection, string> = {
    "not-found": "This product no longer exists.",
    unavailable: "This product is not available.",
    "own-product": "You cannot add your own product to the cart.",
    owned: "You already own this product.",
};

async function getSessionUserId(): Promise<string | null> {
    const user = await getSessionUser();
    return user?.id ?? null;
}

async function getOrCreateShoppingUserId(): Promise<string | null> {
    const user = await getSessionUser();
    if (user) return user.id;

    const requestHeaders = await headers();
    const clientIp = resolveClientIp(requestHeaders.get("x-forwarded-for"));
    const { allowed } = await checkRateLimit(
        guestSessionRatelimit,
        clientIp,
        "guest-session",
    );
    if (!allowed) return null;

    try {
        const anonymousSession = await auth.api.signInAnonymous({
            headers: requestHeaders,
        });
        return anonymousSession.user.id;
    } catch (error) {
        console.error("Failed to create guest session:", error);
        return null;
    }
}

async function getOrCreateCartId(userId: string): Promise<string> {
    const cart = await prisma.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
        select: { id: true },
    });
    return cart.id;
}

export async function addToCart(productId: string): Promise<CartActionResult> {
    const userId = await getOrCreateShoppingUserId();
    if (!userId) {
        return {
            success: false,
            status: "unauthenticated",
            message: "Not authenticated.",
        };
    }

    try {
        const rejection = await getCartRejection(userId, productId);
        if (rejection) {
            return {
                success: false,
                status: rejection,
                message: REJECTION_MESSAGES[rejection],
            };
        }

        const cartId = await getOrCreateCartId(userId);

        try {
            await prisma.cartItem.create({ data: { cartId, productId } });
        } catch (error) {
            if (isPrismaError(error, "P2002")) {
                return {
                    success: true,
                    status: "exist",
                    message: "This item is already in your cart.",
                };
            }
            throw error;
        }

        revalidatePath(CART_PATH);
        return {
            success: true,
            status: "added",
            message: "Item added to your cart.",
        };
    } catch (error) {
        console.error("Failed to add item to cart:", error);
        return {
            success: false,
            status: "error",
            message: "Unable to add item to your cart.",
        };
    }
}

export async function removeFromCart(cartItemId: string): Promise<CartMutationResult> {
    const userId = await getSessionUserId();
    if (!userId) {
        return { success: false, message: "Not authenticated." };
    }

    try {
        const cart = await prisma.cart.findUnique({
            where: { userId },
            select: { id: true },
        });
        if (!cart) {
            return { success: false, message: "Cart not found." };
        }

        const { count } = await prisma.cartItem.deleteMany({
            where: { id: cartItemId, cartId: cart.id },
        });
        if (count === 0) {
            return { success: false, message: "This item is not in your cart." };
        }

        revalidatePath(CART_PATH);
        return { success: true, message: "Item removed from your cart." };
    } catch (error) {
        console.error("Failed to remove item from cart:", error);
        return { success: false, message: "Unable to remove item from your cart." };
    }
}
