import { fulfillCheckoutSession } from "@/lib/checkout/fulfillment";
import { scheduleOutboxProcessing } from "@/lib/email/outbox";
import { closeDispute, openDispute, recordRefund } from "@/lib/purchases/service";
import { stripe } from "@/lib/stripe";
import { getPaymentIntentId } from "@/lib/stripe/ids";
import type Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
    const signature = request.headers.get("stripe-signature");
    const payload = await request.text();

    if (!signature || !process.env.STRIPE_WEBHOOK_SECRET) {
        return NextResponse.json({ error: "Missing webhook signature" }, { status: 400 });
    }

    let event: Stripe.Event;
    try {
        event = await stripe.webhooks.constructEventAsync(
            payload,
            signature,
            process.env.STRIPE_WEBHOOK_SECRET,
        );
    } catch {
        return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
    }

    try {
        await handleEvent(event);
    } catch (error) {
        console.error(`Failed to process Stripe event ${event.id}:`, error);
        return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
    }

    return NextResponse.json({ received: true });
}

async function handleEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded":
            await fulfillCheckoutSession(event.data.object, event.id);
            break;
        case "charge.refunded":
            await handleRefund(event.data.object, event.id);
            break;
        case "charge.dispute.created":
            await handleDisputeOpened(event.data.object, event.id);
            break;
        case "charge.dispute.closed":
            await handleDisputeClosed(event.data.object, event.id);
            break;
    }
}

async function handleRefund(charge: Stripe.Charge, stripeEventId: string): Promise<void> {
    const paymentIntentId = getPaymentIntentId(charge.payment_intent);
    if (!paymentIntentId) {
        console.error(`Charge ${charge.id} has no payment intent; skipping refund`);
        return;
    }

    await recordRefund({
        paymentIntentId,
        refundedAmount: charge.amount_refunded,
        stripeEventId,
    });
    scheduleOutboxProcessing();
}

async function handleDisputeOpened(
    dispute: Stripe.Dispute,
    stripeEventId: string,
): Promise<void> {
    const paymentIntentId = getPaymentIntentId(dispute.payment_intent);
    if (!paymentIntentId) {
        console.error(`Dispute ${dispute.id} has no payment intent; skipping`);
        return;
    }

    await openDispute({
        paymentIntentId,
        disputeId: dispute.id,
        amount: dispute.amount,
        stripeEventId,
    });
    scheduleOutboxProcessing();
}

async function handleDisputeClosed(
    dispute: Stripe.Dispute,
    stripeEventId: string,
): Promise<void> {
    const paymentIntentId = getPaymentIntentId(dispute.payment_intent);
    if (!paymentIntentId) {
        console.error(`Dispute ${dispute.id} has no payment intent; skipping`);
        return;
    }

    await closeDispute({
        paymentIntentId,
        disputeId: dispute.id,
        disputeStatus: dispute.status,
        stripeEventId,
    });
    scheduleOutboxProcessing();
}
