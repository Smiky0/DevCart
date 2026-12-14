import { resolveBuyerId } from "@/lib/auth/identity";
import { CHECKOUT_CURRENCY } from "@/lib/currency";
import { scheduleOutboxProcessing } from "@/lib/email/outbox";
import { orderUrl } from "@/lib/email/links";
import { buildReceiptEmail } from "@/lib/email/templates";
import { PurchaseEventType } from "@/lib/generated/prisma/enums";
import { decodeOrderItems } from "@/lib/orderMetadata";
import { isPrismaError } from "@/lib/prismaErrors";
import prisma from "@/lib/prisma";
import { getPaymentIntentId } from "@/lib/stripe/ids";
import type Stripe from "stripe";

export async function fulfillCheckoutSession(
    session: Stripe.Checkout.Session,
    stripeEventId: string,
): Promise<boolean> {
    const sessionId = session.id;
    const userId = session.client_reference_id ?? session.metadata?.userId;
    const cartId = session.metadata?.cartId;

    if (!userId || !cartId) {
        console.error(`Stripe session ${sessionId} has incomplete metadata`);
        return false;
    }

    if (session.payment_status !== "paid") {
        return false;
    }

    const snapshot = decodeOrderItems(session.metadata ?? {});
    if (!snapshot || snapshot.length === 0) {
        console.error(
            `Stripe session ${sessionId} has no valid item snapshot; skipping fulfillment`,
        );
        return false;
    }

    const expectedTotal = snapshot.reduce((sum, item) => sum + item.amountCents, 0);
    if (session.amount_total !== expectedTotal) {
        throw new Error(
            `Stripe session ${sessionId} total mismatch: expected ${expectedTotal}, received ${session.amount_total}`,
        );
    }

    const currency = session.currency ?? CHECKOUT_CURRENCY;
    if (currency !== CHECKOUT_CURRENCY) {
        throw new Error(
            `Stripe session ${sessionId} currency mismatch: expected ${CHECKOUT_CURRENCY}, received ${currency}`,
        );
    }

    const existing = await prisma.purchase.findUnique({
        where: { stripeSessionId: sessionId },
        select: { id: true },
    });
    if (existing) {
        return false;
    }

    const buyerId = await resolveBuyerId(userId);
    if (!buyerId) {
        console.error(`Stripe session ${sessionId} references an unknown buyer`);
        return false;
    }

    const productIds = snapshot.map((item) => item.productId);
    const paymentIntentId = getPaymentIntentId(session.payment_intent);
    const buyerEmail = session.customer_details?.email ?? session.customer_email ?? null;
    const products = await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: {
            id: true,
            title: true,
            seller: { select: { name: true } },
        },
    });
    const productMap = new Map(products.map((product) => [product.id, product]));

    try {
        await prisma.$transaction(async (tx) => {
            const purchase = await tx.purchase.create({
                data: {
                    buyerId,
                    stripeSessionId: sessionId,
                    ...(paymentIntentId && { stripePaymentIntentId: paymentIntentId }),
                    totalAmount: expectedTotal,
                    currency,
                    items: {
                        create: snapshot.map((item) => ({
                            productId: item.productId,
                            sellerId: item.sellerId,
                            price: item.amountCents,
                        })),
                    },
                    events: {
                        create: {
                            type: PurchaseEventType.PAYMENT_SUCCEEDED,
                            stripeEventId,
                            amount: expectedTotal,
                        },
                    },
                },
            });

            if (buyerEmail) {
                const content = buildReceiptEmail({
                    purchaseId: purchase.id,
                    items: snapshot.map((item) => {
                        const product = productMap.get(item.productId);
                        return {
                            title: product?.title ?? "Product",
                            sellerName: product?.seller.name ?? "Seller",
                            amountCents: item.amountCents,
                        };
                    }),
                    totalCents: expectedTotal,
                    orderUrl: orderUrl(purchase.id),
                });

                await tx.emailOutbox.createMany({
                    data: [
                        {
                            purchaseId: purchase.id,
                            dedupeKey: `purchase:${purchase.id}`,
                            recipient: buyerEmail,
                            ...content,
                        },
                    ],
                    skipDuplicates: true,
                });
            }

            await tx.cartItem.deleteMany({
                where: {
                    cartId,
                    productId: { in: productIds },
                },
            });
        });

        scheduleOutboxProcessing();
        return true;
    } catch (error) {
        if (isPrismaError(error, "P2002")) {
            return false;
        }
        throw error;
    }
}
