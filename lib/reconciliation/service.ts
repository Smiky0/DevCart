import { fulfillCheckoutSession } from "@/lib/checkout/fulfillment";
import { recordRefund } from "@/lib/purchases/service";
import prisma from "@/lib/prisma";
import { stripe } from "@/lib/stripe";

const CHECKOUT_LOOKBACK_HOURS = 72;
const MAX_CHECKOUT_SESSIONS = 200;
const REFUND_LOOKBACK_DAYS = 14;
const MAX_REFUND_CHECKS = 100;

export interface CheckoutReconciliationResult {
    scanned: number;
    fulfilled: number;
    skipped: number;
    failed: number;
}

export interface RefundReconciliationResult {
    checked: number;
    updated: number;
    failed: number;
}

export interface ReconciliationSummary {
    checkout: CheckoutReconciliationResult;
    refunds: RefundReconciliationResult;
}

export async function reconcileCheckoutSessions(): Promise<CheckoutReconciliationResult> {
    const created = Math.floor(Date.now() / 1000) - CHECKOUT_LOOKBACK_HOURS * 60 * 60;
    const result: CheckoutReconciliationResult = {
        scanned: 0,
        fulfilled: 0,
        skipped: 0,
        failed: 0,
    };

    let startingAfter: string | undefined;

    while (result.scanned < MAX_CHECKOUT_SESSIONS) {
        const page = await stripe.checkout.sessions.list({
            created: { gte: created },
            limit: 100,
            ...(startingAfter ? { starting_after: startingAfter } : {}),
        });

        for (const session of page.data) {
            if (result.scanned >= MAX_CHECKOUT_SESSIONS) break;
            result.scanned += 1;

            if (session.payment_status !== "paid") {
                result.skipped += 1;
                continue;
            }

            try {
                const fulfilled = await fulfillCheckoutSession(
                    session,
                    `reconcile:${session.id}`,
                );
                if (fulfilled) {
                    result.fulfilled += 1;
                } else {
                    result.skipped += 1;
                }
            } catch (error) {
                console.error(`Failed to reconcile session ${session.id}:`, error);
                result.failed += 1;
            }
        }

        const lastSession = page.data[page.data.length - 1];
        if (!page.has_more || !lastSession || lastSession.id === startingAfter) break;
        startingAfter = lastSession.id;
    }

    return result;
}

export async function reconcileRefunds(): Promise<RefundReconciliationResult> {
    const since = new Date(Date.now() - REFUND_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const purchases = await prisma.purchase.findMany({
        where: {
            createdAt: { gte: since },
            stripePaymentIntentId: { not: null },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: MAX_REFUND_CHECKS,
        select: {
            stripePaymentIntentId: true,
            refundedAmount: true,
        },
    });

    const result: RefundReconciliationResult = {
        checked: 0,
        updated: 0,
        failed: 0,
    };

    for (const purchase of purchases) {
        const paymentIntentId = purchase.stripePaymentIntentId;
        if (!paymentIntentId) continue;
        result.checked += 1;

        try {
            const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
                expand: ["latest_charge"],
            });
            const charge =
                typeof paymentIntent.latest_charge === "string"
                    ? null
                    : paymentIntent.latest_charge;
            const refundedAmount = charge?.amount_refunded ?? 0;

            if (refundedAmount <= purchase.refundedAmount) continue;

            await recordRefund({
                paymentIntentId,
                refundedAmount,
                stripeEventId: `reconcile:refund:${paymentIntentId}:${refundedAmount}`,
            });
            result.updated += 1;
        } catch (error) {
            console.error(`Failed to reconcile refunds for ${paymentIntentId}:`, error);
            result.failed += 1;
        }
    }

    return result;
}

export async function reconcileStripe(): Promise<ReconciliationSummary> {
    const checkout = await reconcileCheckoutSessions();
    const refunds = await reconcileRefunds();

    return { checkout, refunds };
}
