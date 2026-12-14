import { PurchaseStatus } from "@/lib/generated/prisma/enums";

export interface PurchaseState {
    status: PurchaseStatus;
    refundedAmount: number;
}

export function resolveRefundState(
    totalAmount: number,
    refundedAmount: number,
    currentStatus: PurchaseStatus,
): PurchaseState {
    const boundedRefund = Math.max(0, Math.min(refundedAmount, totalAmount));

    if (boundedRefund > 0 && boundedRefund >= totalAmount) {
        return { status: PurchaseStatus.REFUNDED, refundedAmount: boundedRefund };
    }

    if (currentStatus === PurchaseStatus.DISPUTED) {
        return { status: PurchaseStatus.DISPUTED, refundedAmount: boundedRefund };
    }

    if (boundedRefund > 0) {
        return {
            status: PurchaseStatus.PARTIALLY_REFUNDED,
            refundedAmount: boundedRefund,
        };
    }

    return { status: PurchaseStatus.PAID, refundedAmount: 0 };
}

export function resolveDisputeClosure(
    disputeStatus: string,
    totalAmount: number,
    refundedAmount: number,
): PurchaseState {
    if (disputeStatus === "won" || disputeStatus === "warning_closed") {
        return resolveDisputeRestoration(totalAmount, refundedAmount);
    }

    return { status: PurchaseStatus.REFUNDED, refundedAmount: totalAmount };
}

function resolveDisputeRestoration(
    totalAmount: number,
    refundedAmount: number,
): PurchaseState {
    const boundedRefund = Math.max(0, Math.min(refundedAmount, totalAmount));

    if (boundedRefund > 0 && boundedRefund >= totalAmount) {
        return { status: PurchaseStatus.REFUNDED, refundedAmount: boundedRefund };
    }

    if (boundedRefund > 0) {
        return {
            status: PurchaseStatus.PARTIALLY_REFUNDED,
            refundedAmount: boundedRefund,
        };
    }

    return { status: PurchaseStatus.PAID, refundedAmount: 0 };
}
