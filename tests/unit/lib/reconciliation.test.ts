import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    sessionList: vi.fn(),
    paymentIntentRetrieve: vi.fn(),
    fulfill: vi.fn(),
    recordRefund: vi.fn(),
    purchaseFindMany: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
    stripe: {
        checkout: { sessions: { list: mocks.sessionList } },
        paymentIntents: { retrieve: mocks.paymentIntentRetrieve },
    },
}));

vi.mock("@/lib/checkout/fulfillment", () => ({
    fulfillCheckoutSession: mocks.fulfill,
}));

vi.mock("@/lib/purchases/service", () => ({
    recordRefund: mocks.recordRefund,
}));

vi.mock("@/lib/prisma", () => ({
    default: { purchase: { findMany: mocks.purchaseFindMany } },
}));

import {
    reconcileCheckoutSessions,
    reconcileRefunds,
} from "@/lib/reconciliation/service";

function paidSession(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        payment_status: "paid",
        ...overrides,
    };
}

function sessionPage(data: unknown[], hasMore = false) {
    return { data, has_more: hasMore };
}

describe("reconcileCheckoutSessions", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.sessionList.mockResolvedValue(sessionPage([]));
        mocks.fulfill.mockResolvedValue(true);
    });

    it("fulfills paid sessions and skips unpaid ones", async () => {
        mocks.sessionList.mockResolvedValue(
            sessionPage([
                paidSession("cs_1"),
                paidSession("cs_2", { payment_status: "unpaid" }),
            ]),
        );

        const result = await reconcileCheckoutSessions();

        expect(result).toEqual({ scanned: 2, fulfilled: 1, skipped: 1, failed: 0 });
        expect(mocks.fulfill).toHaveBeenCalledOnce();
        expect(mocks.fulfill).toHaveBeenCalledWith(
            expect.objectContaining({ id: "cs_1" }),
            "reconcile:cs_1",
        );
    });

    it("counts already-fulfilled sessions as skipped", async () => {
        mocks.sessionList.mockResolvedValue(sessionPage([paidSession("cs_1")]));
        mocks.fulfill.mockResolvedValue(false);

        const result = await reconcileCheckoutSessions();

        expect(result).toEqual({ scanned: 1, fulfilled: 0, skipped: 1, failed: 0 });
    });

    it("paginates through sessions with a stable cursor", async () => {
        mocks.sessionList
            .mockResolvedValueOnce(sessionPage([paidSession("cs_1")], true))
            .mockResolvedValueOnce(sessionPage([paidSession("cs_2")], false));

        const result = await reconcileCheckoutSessions();

        expect(result.fulfilled).toBe(2);
        expect(mocks.sessionList).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({ starting_after: "cs_1" }),
        );
    });

    it("isolates a failing session so the rest still process", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.sessionList.mockResolvedValue(
            sessionPage([paidSession("cs_bad"), paidSession("cs_good")]),
        );
        mocks.fulfill
            .mockRejectedValueOnce(new Error("stripe unavailable"))
            .mockResolvedValueOnce(true);

        const result = await reconcileCheckoutSessions();

        expect(result).toEqual({ scanned: 2, fulfilled: 1, skipped: 0, failed: 1 });
        expect(consoleError).toHaveBeenCalled();
    });
});

describe("reconcileRefunds", () => {
    const since = expect.any(Date);

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.purchaseFindMany.mockResolvedValue([]);
        mocks.paymentIntentRetrieve.mockResolvedValue({
            latest_charge: { amount_refunded: 0 },
        });
    });

    it("records refunds that Stripe knows about but the database does not", async () => {
        mocks.purchaseFindMany.mockResolvedValue([
            { stripePaymentIntentId: "pi_1", refundedAmount: 500 },
        ]);
        mocks.paymentIntentRetrieve.mockResolvedValue({
            latest_charge: { amount_refunded: 1500 },
        });

        const result = await reconcileRefunds();

        expect(result).toEqual({ checked: 1, updated: 1, failed: 0 });
        expect(mocks.paymentIntentRetrieve).toHaveBeenCalledWith("pi_1", {
            expand: ["latest_charge"],
        });
        expect(mocks.recordRefund).toHaveBeenCalledWith({
            paymentIntentId: "pi_1",
            refundedAmount: 1500,
            stripeEventId: "reconcile:refund:pi_1:1500",
        });
        expect(mocks.purchaseFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    createdAt: { gte: since },
                    stripePaymentIntentId: { not: null },
                },
            }),
        );
    });

    it("does nothing when the refunded total already matches", async () => {
        mocks.purchaseFindMany.mockResolvedValue([
            { stripePaymentIntentId: "pi_1", refundedAmount: 1500 },
        ]);
        mocks.paymentIntentRetrieve.mockResolvedValue({
            latest_charge: { amount_refunded: 1500 },
        });

        const result = await reconcileRefunds();

        expect(result).toEqual({ checked: 1, updated: 0, failed: 0 });
        expect(mocks.recordRefund).not.toHaveBeenCalled();
    });

    it("ignores purchases whose latest charge is not expanded", async () => {
        mocks.purchaseFindMany.mockResolvedValue([
            { stripePaymentIntentId: "pi_1", refundedAmount: 0 },
        ]);
        mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: "ch_1" });

        const result = await reconcileRefunds();

        expect(result).toEqual({ checked: 1, updated: 0, failed: 0 });
        expect(mocks.recordRefund).not.toHaveBeenCalled();
    });

    it("continues after an individual Stripe lookup fails", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.purchaseFindMany.mockResolvedValue([
            { stripePaymentIntentId: "pi_bad", refundedAmount: 0 },
            { stripePaymentIntentId: "pi_good", refundedAmount: 0 },
        ]);
        mocks.paymentIntentRetrieve
            .mockRejectedValueOnce(new Error("missing"))
            .mockResolvedValueOnce({ latest_charge: { amount_refunded: 100 } });

        const result = await reconcileRefunds();

        expect(result).toEqual({ checked: 2, updated: 1, failed: 1 });
        expect(consoleError).toHaveBeenCalled();
    });
});
