import type Stripe from "stripe";

export function getPaymentIntentId(
    value: string | Stripe.PaymentIntent | null | undefined,
): string | null {
    if (!value) return null;
    return typeof value === "string" ? value : value.id;
}
