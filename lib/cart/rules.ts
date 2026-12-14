import type { CartLineIssue, CartRejection } from "./types";

export const CART_ISSUE_MESSAGES: Record<CartLineIssue, string> = {
    unpublished: "This product is no longer available.",
    "own-product": "This is your own product.",
    "already-owned": "You already own this product.",
};

export function resolveCartLineIssue(
    product: { sellerId: string; isPublished: boolean },
    userId: string,
    isOwned: boolean,
): CartLineIssue | null {
    if (!product.isPublished) return "unpublished";
    if (product.sellerId === userId) return "own-product";
    if (isOwned) return "already-owned";
    return null;
}

export function toCartRejection(issue: CartLineIssue): CartRejection {
    switch (issue) {
        case "unpublished":
            return "unavailable";
        case "own-product":
            return "own-product";
        case "already-owned":
            return "owned";
    }
}
