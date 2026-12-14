import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(),
    getCartSnapshot: vi.fn(),
    stripeCreate: vi.fn(),
    checkoutLimit: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
    getSessionUser: mocks.getSessionUser,
}));

vi.mock("@/lib/cart/queries", () => ({
    getCartSnapshot: mocks.getCartSnapshot,
}));

vi.mock("@/lib/ratelimit", () => ({
    checkoutRatelimit: { limit: mocks.checkoutLimit },
}));

vi.mock("@/lib/stripe", () => ({
    stripe: { checkout: { sessions: { create: mocks.stripeCreate } } },
}));

import { NextRequest } from "next/server";
import { encodeOrderItems } from "@/lib/orderMetadata";
import { CHECKOUT_CURRENCY } from "@/lib/currency";
import { POST } from "@/app/api/checkout/route";

const userId = "user-1";
const session = { id: userId };

function makeRequest(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost:3000/api/checkout", {
        method: "POST",
        headers,
    });
}

interface LineOptions {
    title: string;
    price: number;
    images?: string[];
    issue?: "unpublished" | "own-product" | "already-owned" | null;
}

function makeSnapshot(lines: LineOptions[]) {
    return {
        cartId: lines.length > 0 ? "cart-1" : null,
        lines: lines.map((line, index) => ({
            id: `ci-${index}`,
            productId: `product-${index}`,
            sellerId: `seller-${index}`,
            title: line.title,
            category: "design",
            price: line.price,
            imageKey: line.images?.[0],
            issue: line.issue ?? null,
        })),
    };
}

describe("POST /api/checkout", () => {
    const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    const originalImageHost = process.env.NEXT_PUBLIC_IMAGE_HOST;
    const originalTrustedHops = process.env.TRUST_PROXY_HOPS;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.NEXT_PUBLIC_APP_URL = "https://devcart.example.com";
        process.env.NEXT_PUBLIC_IMAGE_HOST = "https://cdn.example.com";
        mocks.getSessionUser.mockResolvedValue(session);
        mocks.checkoutLimit.mockResolvedValue({ success: true });
        mocks.stripeCreate.mockResolvedValue({
            url: "https://checkout.stripe.com/session/abc",
        });
    });

    afterEach(() => {
        if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
        else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;

        if (originalImageHost === undefined) delete process.env.NEXT_PUBLIC_IMAGE_HOST;
        else process.env.NEXT_PUBLIC_IMAGE_HOST = originalImageHost;

        if (originalTrustedHops === undefined) delete process.env.TRUST_PROXY_HOPS;
        else process.env.TRUST_PROXY_HOPS = originalTrustedHops;
    });

    it("returns 401 for unauthenticated requests", async () => {
        mocks.getSessionUser.mockResolvedValue(null);

        const res = await POST(makeRequest());

        expect(res.status).toBe(401);
        expect(mocks.stripeCreate).not.toHaveBeenCalled();
    });

    it("returns 429 when the checkout rate limit is exceeded", async () => {
        mocks.checkoutLimit.mockResolvedValue({ success: false });

        const res = await POST(makeRequest());

        expect(res.status).toBe(429);
        expect(mocks.getCartSnapshot).not.toHaveBeenCalled();
        expect(mocks.stripeCreate).not.toHaveBeenCalled();
    });

    it("rate-limits by both user and client IP", async () => {
        process.env.TRUST_PROXY_HOPS = "1";

        await POST(
            makeRequest({
                "x-forwarded-for": "203.0.113.7, 198.51.100.4",
            }),
        );

        expect(mocks.checkoutLimit.mock.calls).toEqual([[userId], ["ip:198.51.100.4"]]);
    });

    it("returns 400 when the user has no cart", async () => {
        mocks.getCartSnapshot.mockResolvedValue({ cartId: null, lines: [] });

        const res = await POST(makeRequest());

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "No purchasable items in cart",
        });
    });

    it("returns 400 when every cart line is unavailable", async () => {
        mocks.getCartSnapshot.mockResolvedValue(
            makeSnapshot([
                { title: "Owned", price: 1000, issue: "already-owned" },
                { title: "Draft", price: 2000, issue: "unpublished" },
            ]),
        );

        const res = await POST(makeRequest());

        expect(res.status).toBe(400);
        expect(mocks.stripeCreate).not.toHaveBeenCalled();
    });

    it("creates a session for purchasable lines only", async () => {
        mocks.getCartSnapshot.mockResolvedValue(
            makeSnapshot([
                { title: "UI Kit", price: 1999, images: ["img-a.png"] },
                { title: "Owned", price: 1000, issue: "already-owned" },
                { title: "Icon Pack", price: 500 },
            ]),
        );

        const res = await POST(makeRequest());
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(body).toEqual({
            url: "https://checkout.stripe.com/session/abc",
        });

        const args = mocks.stripeCreate.mock.calls[0][0];
        expect(args).toEqual(
            expect.objectContaining({
                mode: "payment",
                payment_method_types: ["card"],
                client_reference_id: userId,
            }),
        );
        expect(args.line_items).toHaveLength(2);
        expect(args.line_items[0]).toEqual({
            price_data: {
                currency: CHECKOUT_CURRENCY,
                product_data: {
                    name: "UI Kit",
                    images: ["https://cdn.example.com/img-a.png"],
                },
                unit_amount: 1999,
            },
            quantity: 1,
        });
        expect(args.line_items[1].price_data.product_data).toEqual({
            name: "Icon Pack",
        });
        expect(args.metadata).toEqual({
            userId,
            cartId: "cart-1",
            ...encodeOrderItems([
                { productId: "product-0", sellerId: "seller-0", amountCents: 1999 },
                { productId: "product-2", sellerId: "seller-2", amountCents: 500 },
            ]),
        });
        expect(args.success_url).toBe(
            "https://devcart.example.com/checkout/results?session_id={CHECKOUT_SESSION_ID}",
        );
        expect(args.cancel_url).toBe("https://devcart.example.com/cart");
    });

    it("passes stored cent prices through to Stripe without conversion", async () => {
        mocks.getCartSnapshot.mockResolvedValue(
            makeSnapshot([{ title: "A", price: 12345 }]),
        );

        await POST(makeRequest());

        const args = mocks.stripeCreate.mock.calls[0][0];
        expect(args.line_items[0].price_data.unit_amount).toBe(12345);
    });

    it("returns 500 when Stripe fails", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.getCartSnapshot.mockResolvedValue(
            makeSnapshot([{ title: "A", price: 1000 }]),
        );
        mocks.stripeCreate.mockRejectedValue(new Error("stripe down"));

        const res = await POST(makeRequest());

        expect(res.status).toBe(500);
        await expect(res.json()).resolves.toEqual({
            error: "Failed to create checkout session",
        });
        expect(consoleError).toHaveBeenCalled();
    });
});
