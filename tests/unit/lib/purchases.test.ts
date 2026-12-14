import { describe, expect, it } from "vitest";
import {
    ACCESS_GRANTING_PURCHASE_STATUSES,
    purchaseGrantsAccess,
} from "@/lib/purchases/access";
import { resolveDisputeClosure, resolveRefundState } from "@/lib/purchases/state";
import { PurchaseStatus } from "@/lib/generated/prisma/enums";

describe("resolveRefundState", () => {
    it("keeps a paid purchase when nothing was refunded", () => {
        expect(resolveRefundState(2500, 0, PurchaseStatus.PAID)).toEqual({
            status: PurchaseStatus.PAID,
            refundedAmount: 0,
        });
    });

    it("marks a purchase partially refunded", () => {
        expect(resolveRefundState(2500, 1000, PurchaseStatus.PAID)).toEqual({
            status: PurchaseStatus.PARTIALLY_REFUNDED,
            refundedAmount: 1000,
        });
    });

    it("marks a fully refunded purchase", () => {
        expect(resolveRefundState(2500, 2500, PurchaseStatus.PARTIALLY_REFUNDED)).toEqual(
            {
                status: PurchaseStatus.REFUNDED,
                refundedAmount: 2500,
            },
        );
    });

    it("caps refunds at the order total", () => {
        expect(resolveRefundState(2500, 9000, PurchaseStatus.PAID)).toEqual({
            status: PurchaseStatus.REFUNDED,
            refundedAmount: 2500,
        });
    });

    it("ignores negative refund amounts", () => {
        expect(resolveRefundState(2500, -500, PurchaseStatus.PAID)).toEqual({
            status: PurchaseStatus.PAID,
            refundedAmount: 0,
        });
    });

    it("keeps a disputed order disputed after a partial refund", () => {
        expect(resolveRefundState(2500, 500, PurchaseStatus.DISPUTED)).toEqual({
            status: PurchaseStatus.DISPUTED,
            refundedAmount: 500,
        });
    });

    it("resolves a disputed order to refunded after a full refund", () => {
        expect(resolveRefundState(2500, 2500, PurchaseStatus.DISPUTED)).toEqual({
            status: PurchaseStatus.REFUNDED,
            refundedAmount: 2500,
        });
    });
});

describe("resolveDisputeClosure", () => {
    it("restores a paid order when the dispute is won", () => {
        expect(resolveDisputeClosure("won", 2500, 0)).toEqual({
            status: PurchaseStatus.PAID,
            refundedAmount: 0,
        });
    });

    it("restores a partial refund when a won dispute had refunds", () => {
        expect(resolveDisputeClosure("won", 2500, 1000)).toEqual({
            status: PurchaseStatus.PARTIALLY_REFUNDED,
            refundedAmount: 1000,
        });
    });

    it("treats a closed warning as a won dispute", () => {
        expect(resolveDisputeClosure("warning_closed", 2500, 0)).toEqual({
            status: PurchaseStatus.PAID,
            refundedAmount: 0,
        });
    });

    it("refunds the full order when the dispute is lost", () => {
        expect(resolveDisputeClosure("lost", 2500, 0)).toEqual({
            status: PurchaseStatus.REFUNDED,
            refundedAmount: 2500,
        });
    });

    it("treats any other closure as a lost dispute", () => {
        expect(resolveDisputeClosure("needs_response", 2500, 0)).toEqual({
            status: PurchaseStatus.REFUNDED,
            refundedAmount: 2500,
        });
    });
});

describe("purchaseGrantsAccess", () => {
    it("grants access to paid and partially refunded orders", () => {
        expect(ACCESS_GRANTING_PURCHASE_STATUSES).toEqual([
            PurchaseStatus.PAID,
            PurchaseStatus.PARTIALLY_REFUNDED,
        ]);
        expect(purchaseGrantsAccess(PurchaseStatus.PAID)).toBe(true);
        expect(purchaseGrantsAccess(PurchaseStatus.PARTIALLY_REFUNDED)).toBe(true);
    });

    it("denies access to refunded and disputed orders", () => {
        expect(purchaseGrantsAccess(PurchaseStatus.REFUNDED)).toBe(false);
        expect(purchaseGrantsAccess(PurchaseStatus.DISPUTED)).toBe(false);
    });
});
