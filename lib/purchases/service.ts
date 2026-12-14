import { buildPurchaseEventEmail } from "@/lib/email/templates";
import { orderUrl } from "@/lib/email/links";
import { PurchaseEventType, PurchaseStatus } from "@/lib/generated/prisma/enums";
import prisma from "@/lib/prisma";
import { isPrismaError } from "@/lib/prismaErrors";
import { resolveDisputeClosure, resolveRefundState, type PurchaseState } from "./state";

type StatusEventType = Exclude<PurchaseEventType, "PAYMENT_SUCCEEDED">;

interface PurchaseRecord {
    id: string;
    totalAmount: number;
    refundedAmount: number;
    status: PurchaseStatus;
    buyer: { email: string };
}

interface PurchaseEventInput {
    purchaseId: string;
    type: StatusEventType;
    stripeEventId: string;
    amount: number;
    state: PurchaseState;
    buyerEmail: string;
    totalAmount: number;
    stripeDisputeId?: string;
}

async function findPurchaseByPaymentIntent(
    paymentIntentId: string,
): Promise<PurchaseRecord | null> {
    return prisma.purchase.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
        select: {
            id: true,
            totalAmount: true,
            refundedAmount: true,
            status: true,
            buyer: { select: { email: true } },
        },
    });
}

async function recordEvent({
    purchaseId,
    type,
    stripeEventId,
    amount,
    state,
    buyerEmail,
    totalAmount,
    stripeDisputeId,
}: PurchaseEventInput): Promise<void> {
    const content = buildPurchaseEventEmail({
        event: type,
        purchaseId,
        totalCents: totalAmount,
        refundedAmountCents: state.refundedAmount,
        orderUrl: orderUrl(purchaseId),
    });

    try {
        await prisma.$transaction(async (tx) => {
            await tx.purchaseEvent.create({
                data: { purchaseId, type, stripeEventId, amount },
            });
            await tx.purchase.update({
                where: { id: purchaseId },
                data: {
                    status: state.status,
                    refundedAmount: state.refundedAmount,
                    ...(stripeDisputeId !== undefined && { stripeDisputeId }),
                },
            });
            await tx.emailOutbox.createMany({
                data: [
                    {
                        purchaseId,
                        dedupeKey: `stripe:${stripeEventId}`,
                        recipient: buyerEmail,
                        ...content,
                    },
                ],
                skipDuplicates: true,
            });
        });
    } catch (error) {
        if (isPrismaError(error, "P2002")) return;
        throw error;
    }
}

interface RefundInput {
    paymentIntentId: string;
    refundedAmount: number;
    stripeEventId: string;
}

export async function recordRefund({
    paymentIntentId,
    refundedAmount,
    stripeEventId,
}: RefundInput): Promise<void> {
    const purchase = await findPurchaseByPaymentIntent(paymentIntentId);
    if (!purchase) {
        console.error(`No purchase found for payment intent ${paymentIntentId}`);
        return;
    }

    const state = resolveRefundState(
        purchase.totalAmount,
        refundedAmount,
        purchase.status,
    );

    await recordEvent({
        purchaseId: purchase.id,
        type: PurchaseEventType.REFUND,
        stripeEventId,
        amount: refundedAmount,
        state,
        buyerEmail: purchase.buyer.email,
        totalAmount: purchase.totalAmount,
    });
}

interface DisputeInput {
    paymentIntentId: string;
    disputeId: string;
    amount: number;
    stripeEventId: string;
}

export async function openDispute({
    paymentIntentId,
    disputeId,
    amount,
    stripeEventId,
}: DisputeInput): Promise<void> {
    const purchase = await findPurchaseByPaymentIntent(paymentIntentId);
    if (!purchase) {
        console.error(`No purchase found for payment intent ${paymentIntentId}`);
        return;
    }

    await recordEvent({
        purchaseId: purchase.id,
        type: PurchaseEventType.DISPUTE_OPENED,
        stripeEventId,
        amount,
        state: {
            status: PurchaseStatus.DISPUTED,
            refundedAmount: purchase.refundedAmount,
        },
        buyerEmail: purchase.buyer.email,
        totalAmount: purchase.totalAmount,
        stripeDisputeId: disputeId,
    });
}

interface DisputeClosureInput {
    paymentIntentId: string;
    disputeId: string;
    disputeStatus: string;
    stripeEventId: string;
}

export async function closeDispute({
    paymentIntentId,
    disputeId,
    disputeStatus,
    stripeEventId,
}: DisputeClosureInput): Promise<void> {
    const purchase = await findPurchaseByPaymentIntent(paymentIntentId);
    if (!purchase) {
        console.error(`No purchase found for payment intent ${paymentIntentId}`);
        return;
    }

    const state = resolveDisputeClosure(
        disputeStatus,
        purchase.totalAmount,
        purchase.refundedAmount,
    );
    const won = disputeStatus === "won" || disputeStatus === "warning_closed";

    await recordEvent({
        purchaseId: purchase.id,
        type: won ? PurchaseEventType.DISPUTE_WON : PurchaseEventType.DISPUTE_LOST,
        stripeEventId,
        amount: state.refundedAmount,
        state,
        buyerEmail: purchase.buyer.email,
        totalAmount: purchase.totalAmount,
        stripeDisputeId: disputeId,
    });
}
