import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    constructEventAsync: vi.fn(),
    purchaseFindUnique: vi.fn(),
    purchaseItemFindMany: vi.fn(),
    productFindMany: vi.fn(),
    userFindUnique: vi.fn(),
    scheduleOutbox: vi.fn(),
    transaction: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
    stripe: { webhooks: { constructEventAsync: mocks.constructEventAsync } },
}));

vi.mock("@/lib/email/outbox", () => ({
    scheduleOutboxProcessing: mocks.scheduleOutbox,
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        purchase: {
            findUnique: mocks.purchaseFindUnique,
            update: vi.fn(),
        },
        purchaseItem: { findMany: mocks.purchaseItemFindMany },
        purchaseEvent: { create: vi.fn() },
        product: { findMany: mocks.productFindMany },
        user: { findUnique: mocks.userFindUnique },
        $transaction: mocks.transaction,
    },
}));

import { NextRequest } from "next/server";
import type Stripe from "stripe";
import { POST } from "@/app/api/webhooks/stripe/route";
import { CHECKOUT_CURRENCY } from "@/lib/currency";
import { decodeOrderItems, encodeOrderItems } from "@/lib/orderMetadata";

const sessionId = "cs_test_123";
const buyerId = "buyer-1";

const snapshot = [
    { productId: "p1", sellerId: "s1", amountCents: 1999 },
    { productId: "p2", sellerId: "s2", amountCents: 501 },
];

function buildMetadata(
    overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
    return {
        userId: buyerId,
        cartId: "cart-1",
        ...encodeOrderItems(snapshot),
        ...overrides,
    };
}

function buildSession(overrides: Record<string, unknown> = {}) {
    return {
        id: sessionId,
        payment_status: "paid",
        amount_total: 2500,
        currency: CHECKOUT_CURRENCY,
        payment_intent: "pi_123",
        customer_details: { email: "buyer@example.com" },
        metadata: buildMetadata(),
        ...overrides,
    } as unknown as Stripe.Checkout.Session;
}

function completedEvent(session = buildSession()) {
    return {
        id: `evt_${sessionId}`,
        type: "checkout.session.completed",
        data: { object: session },
    } as unknown as Stripe.Event;
}

function refundEvent(overrides: Record<string, unknown> = {}) {
    return {
        id: "evt_refund",
        type: "charge.refunded",
        data: {
            object: {
                id: "ch_123",
                payment_intent: "pi_123",
                amount_refunded: 0,
                ...overrides,
            },
        },
    } as unknown as Stripe.Event;
}

function disputeEvent(
    kind: "dispute.created" | "dispute.closed",
    status = "needs_response",
) {
    return {
        id: `evt_${kind.replace(".", "_")}`,
        type: `charge.${kind}`,
        data: {
            object: {
                id: "dp_123",
                payment_intent: "pi_123",
                amount: 2500,
                status,
            },
        },
    } as unknown as Stripe.Event;
}

function mockStateTransaction(
    eventCreate: ReturnType<typeof vi.fn>,
    purchaseUpdate: ReturnType<typeof vi.fn>,
) {
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
            purchaseEvent: { create: eventCreate },
            purchase: { update: purchaseUpdate },
            emailOutbox: { createMany: vi.fn() },
        }),
    );
}

function makeRequest(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        body: "stripe-payload",
        headers,
    });
}

describe("POST /api/webhooks/stripe", () => {
    const originalSecret = process.env.STRIPE_WEBHOOK_SECRET;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
        mocks.purchaseFindUnique.mockResolvedValue(null);
        mocks.purchaseItemFindMany.mockResolvedValue([]);
        mocks.userFindUnique.mockResolvedValue({ id: buyerId, mergedIntoId: null });
        mocks.productFindMany.mockResolvedValue([
            { id: "p1", title: "Product One", seller: { name: "Seller One" } },
            { id: "p2", title: "Product Two", seller: { name: "Seller Two" } },
        ]);
        mocks.transaction.mockImplementation(
            async (fn: (tx: unknown) => Promise<unknown>) =>
                fn({
                    purchase: { create: vi.fn().mockResolvedValue({ id: "purchase-1" }) },
                    cartItem: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
                    emailOutbox: { createMany: vi.fn() },
                }),
        );
    });

    afterEach(() => {
        if (originalSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
        else process.env.STRIPE_WEBHOOK_SECRET = originalSecret;
    });

    it("rejects requests without a signature header", async () => {
        const res = await POST(makeRequest());

        expect(res.status).toBe(400);
        expect(mocks.constructEventAsync).not.toHaveBeenCalled();
    });

    it("rejects payloads whose signature fails verification", async () => {
        mocks.constructEventAsync.mockRejectedValue(
            new Error("Signature verification failed"),
        );

        const res = await POST(makeRequest({ "stripe-signature": "tampered" }));

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "Invalid webhook signature",
        });
        expect(mocks.purchaseFindUnique).not.toHaveBeenCalled();
    });

    it("acknowledges unrelated events without touching the database", async () => {
        mocks.constructEventAsync.mockResolvedValue({
            id: "evt_1",
            type: "charge.succeeded",
            data: { object: {} },
        } as unknown as Stripe.Event);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
        expect(mocks.purchaseFindUnique).not.toHaveBeenCalled();
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("ignores sessions that are not paid yet", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            completedEvent(buildSession({ payment_status: "unpaid" })),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(mocks.purchaseFindUnique).not.toHaveBeenCalled();
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("skips fulfillment when metadata is incomplete", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.constructEventAsync.mockResolvedValue(
            completedEvent(
                buildSession({
                    metadata: encodeOrderItems(snapshot),
                }),
            ),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalled();
    });

    it("skips fulfillment when the item snapshot is missing or invalid", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.constructEventAsync.mockResolvedValue(
            completedEvent(
                buildSession({
                    metadata: { userId: buyerId, cartId: "cart-1" },
                }),
            ),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(decodeOrderItems({ userId: buyerId })).toBeNull();
        expect(consoleError).toHaveBeenCalled();
    });

    it("fulfills paid sessions from the checkout-time snapshot", async () => {
        mocks.constructEventAsync.mockResolvedValue(completedEvent());
        const txPurchaseCreate = vi.fn().mockResolvedValue({ id: "purchase-9" });
        const txCartDelete = vi.fn().mockResolvedValue({ count: 2 });
        const txEmailCreateMany = vi.fn();
        mocks.transaction.mockImplementation(
            async (fn: (tx: unknown) => Promise<unknown>) =>
                fn({
                    purchase: { create: txPurchaseCreate },
                    cartItem: { deleteMany: txCartDelete },
                    emailOutbox: { createMany: txEmailCreateMany },
                }),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
        expect(mocks.purchaseFindUnique).toHaveBeenCalledWith({
            where: { stripeSessionId: sessionId },
            select: { id: true },
        });
        expect(txPurchaseCreate).toHaveBeenCalledWith({
            data: {
                buyerId,
                stripeSessionId: sessionId,
                stripePaymentIntentId: "pi_123",
                totalAmount: 2500,
                currency: CHECKOUT_CURRENCY,
                items: {
                    create: [
                        { productId: "p1", sellerId: "s1", price: 1999 },
                        { productId: "p2", sellerId: "s2", price: 501 },
                    ],
                },
                events: {
                    create: {
                        type: "PAYMENT_SUCCEEDED",
                        stripeEventId: "evt_cs_test_123",
                        amount: 2500,
                    },
                },
            },
        });
        expect(txCartDelete).toHaveBeenCalledWith({
            where: {
                cartId: "cart-1",
                productId: { in: ["p1", "p2"] },
            },
        });
        expect(mocks.productFindMany).toHaveBeenCalledWith({
            where: { id: { in: ["p1", "p2"] } },
            select: {
                id: true,
                title: true,
                seller: { select: { name: true } },
            },
        });
        expect(txEmailCreateMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({
                    purchaseId: "purchase-9",
                    dedupeKey: "purchase:purchase-9",
                    recipient: "buyer@example.com",
                }),
            ],
            skipDuplicates: true,
        });
        expect(mocks.scheduleOutbox).toHaveBeenCalledOnce();
    });

    it("rejects sessions whose paid total disagrees with the snapshot", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.constructEventAsync.mockResolvedValue(
            completedEvent(buildSession({ amount_total: 999 })),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(500);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalled();
    });

    it("rejects sessions whose currency disagrees with checkout", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.constructEventAsync.mockResolvedValue(
            completedEvent(buildSession({ currency: "eur" })),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(500);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(consoleError).toHaveBeenCalled();
    });

    it("records a paid session even when its products are already owned", async () => {
        mocks.constructEventAsync.mockResolvedValue(completedEvent());
        mocks.purchaseItemFindMany.mockResolvedValue([
            { productId: "p1" },
            { productId: "p2" },
        ]);
        const txPurchaseCreate = vi.fn().mockResolvedValue({ id: "purchase-owned" });
        mocks.transaction.mockImplementation(
            async (fn: (tx: unknown) => Promise<unknown>) =>
                fn({
                    purchase: { create: txPurchaseCreate },
                    cartItem: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
                    emailOutbox: { createMany: vi.fn() },
                }),
        );

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(txPurchaseCreate).toHaveBeenCalledOnce();
    });

    it("is a no-op when the session was already fulfilled (replay)", async () => {
        mocks.constructEventAsync.mockResolvedValue(completedEvent());
        mocks.purchaseFindUnique.mockResolvedValue({ id: "purchase-existing" });

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("treats unique-constraint races as success so Stripe stops retrying", async () => {
        mocks.constructEventAsync.mockResolvedValue(completedEvent());
        mocks.transaction.mockRejectedValue({ code: "P2002" });

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
    });

    it("returns 500 on unexpected fulfillment failures so Stripe retries", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.constructEventAsync.mockResolvedValue(completedEvent());
        mocks.transaction.mockRejectedValue(new Error("db down"));

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(500);
        await expect(res.json()).resolves.toEqual({
            error: "Webhook processing failed",
        });
        expect(consoleError).toHaveBeenCalled();
    });

    it("records a partial refund and updates the purchase state", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            refundEvent({ amount_refunded: 1000 }),
        );
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "PAID",
            buyer: { email: "buyer@example.com" },
        });
        const txEvent = vi.fn();
        const txUpdate = vi.fn();
        mockStateTransaction(txEvent, txUpdate);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
        expect(mocks.purchaseFindUnique).toHaveBeenCalledWith({
            where: { stripePaymentIntentId: "pi_123" },
            select: {
                id: true,
                totalAmount: true,
                refundedAmount: true,
                status: true,
                buyer: { select: { email: true } },
            },
        });
        expect(txEvent).toHaveBeenCalledWith({
            data: {
                purchaseId: "purchase-1",
                type: "REFUND",
                stripeEventId: "evt_refund",
                amount: 1000,
            },
        });
        expect(txUpdate).toHaveBeenCalledWith({
            where: { id: "purchase-1" },
            data: { status: "PARTIALLY_REFUNDED", refundedAmount: 1000 },
        });
    });

    it("marks a fully refunded purchase as refunded", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            refundEvent({ amount_refunded: 2500 }),
        );
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "PAID",
            buyer: { email: "buyer@example.com" },
        });
        const txUpdate = vi.fn();
        mockStateTransaction(vi.fn(), txUpdate);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(txUpdate).toHaveBeenCalledWith({
            where: { id: "purchase-1" },
            data: { status: "REFUNDED", refundedAmount: 2500 },
        });
    });

    it("ignores replayed refund events without failing", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            refundEvent({ amount_refunded: 1000 }),
        );
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "PAID",
            buyer: { email: "buyer@example.com" },
        });
        mocks.transaction.mockRejectedValue({ code: "P2002" });

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toEqual({ received: true });
    });

    it("freezes access when a dispute is opened", async () => {
        mocks.constructEventAsync.mockResolvedValue(disputeEvent("dispute.created"));
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "PAID",
            buyer: { email: "buyer@example.com" },
        });
        const txUpdate = vi.fn();
        mockStateTransaction(vi.fn(), txUpdate);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(txUpdate).toHaveBeenCalledWith({
            where: { id: "purchase-1" },
            data: {
                status: "DISPUTED",
                refundedAmount: 0,
                stripeDisputeId: "dp_123",
            },
        });
    });

    it("restores the paid state when a dispute is won", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            disputeEvent("dispute.closed", "won"),
        );
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "DISPUTED",
            buyer: { email: "buyer@example.com" },
        });
        const txUpdate = vi.fn();
        mockStateTransaction(vi.fn(), txUpdate);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(txUpdate).toHaveBeenCalledWith({
            where: { id: "purchase-1" },
            data: {
                status: "PAID",
                refundedAmount: 0,
                stripeDisputeId: "dp_123",
            },
        });
    });

    it("marks the purchase refunded when a dispute is lost", async () => {
        mocks.constructEventAsync.mockResolvedValue(
            disputeEvent("dispute.closed", "lost"),
        );
        mocks.purchaseFindUnique.mockResolvedValue({
            id: "purchase-1",
            totalAmount: 2500,
            refundedAmount: 0,
            status: "DISPUTED",
            buyer: { email: "buyer@example.com" },
        });
        const txUpdate = vi.fn();
        mockStateTransaction(vi.fn(), txUpdate);

        const res = await POST(makeRequest({ "stripe-signature": "valid" }));

        expect(res.status).toBe(200);
        expect(txUpdate).toHaveBeenCalledWith({
            where: { id: "purchase-1" },
            data: {
                status: "REFUNDED",
                refundedAmount: 2500,
                stripeDisputeId: "dp_123",
            },
        });
    });
});
