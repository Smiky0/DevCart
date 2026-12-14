export type CartLineIssue = "unpublished" | "own-product" | "already-owned";

export type CartRejection = "not-found" | "unavailable" | "own-product" | "owned";

export type AddToCartStatus =
    "added" | "exist" | CartRejection | "unauthenticated" | "error";

export interface CartLine {
    id: string;
    productId: string;
    sellerId: string;
    title: string;
    category: string;
    price: number;
    imageKey?: string;
    issue: CartLineIssue | null;
}

export interface CartSnapshot {
    cartId: string | null;
    lines: CartLine[];
}

export interface CartActionResult {
    success: boolean;
    status: AddToCartStatus;
    message: string;
}

export interface CartMutationResult {
    success: boolean;
    message: string;
}
