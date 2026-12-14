import prisma from "@/lib/prisma";
import { ACCESS_GRANTING_PURCHASE_STATUSES } from "@/lib/purchases/access";
import { resolveCartLineIssue, toCartRejection } from "./rules";
import type { CartRejection, CartSnapshot } from "./types";

export async function getCartRejection(
    userId: string,
    productId: string,
): Promise<CartRejection | null> {
    const [product, ownedItem] = await Promise.all([
        prisma.product.findUnique({
            where: { id: productId },
            select: { sellerId: true, isPublished: true },
        }),
        prisma.purchaseItem.findFirst({
            where: {
                productId,
                purchase: {
                    buyerId: userId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { id: true },
        }),
    ]);

    if (!product) return "not-found";

    const issue = resolveCartLineIssue(product, userId, Boolean(ownedItem));
    return issue ? toCartRejection(issue) : null;
}

export async function getCartSnapshot(userId: string): Promise<CartSnapshot> {
    const cart = await prisma.cart.findUnique({
        where: { userId },
        select: {
            id: true,
            items: {
                select: {
                    id: true,
                    productId: true,
                    product: {
                        select: {
                            title: true,
                            category: { select: { name: true } },
                            price: true,
                            images: true,
                            sellerId: true,
                            isPublished: true,
                        },
                    },
                },
            },
        },
    });

    if (!cart) return { cartId: null, lines: [] };
    if (cart.items.length === 0) return { cartId: cart.id, lines: [] };

    const ownedItems = await prisma.purchaseItem.findMany({
        where: {
            productId: { in: cart.items.map((item) => item.productId) },
            purchase: {
                buyerId: userId,
                status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
            },
        },
        select: { productId: true },
    });
    const ownedProductIds = new Set(ownedItems.map((item) => item.productId));

    return {
        cartId: cart.id,
        lines: cart.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            sellerId: item.product.sellerId,
            title: item.product.title,
            category: item.product.category.name,
            price: item.product.price,
            imageKey: item.product.images[0],
            issue: resolveCartLineIssue(
                item.product,
                userId,
                ownedProductIds.has(item.productId),
            ),
        })),
    };
}
