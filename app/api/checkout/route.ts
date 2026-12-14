import { getSessionUser } from "@/lib/auth/session";
import { getCartSnapshot } from "@/lib/cart/queries";
import { resolveClientIp } from "@/lib/clientIp";
import { CHECKOUT_CURRENCY } from "@/lib/currency";
import { encodeOrderItems } from "@/lib/orderMetadata";
import { checkRateLimit } from "@/lib/rateLimitCheck";
import { checkoutRatelimit } from "@/lib/ratelimit";
import { stripe } from "@/lib/stripe";
import { getImageUrl } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
    try {
        const user = await getSessionUser();
        if (!user) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const userId = user.id;
        const clientIp = resolveClientIp(request.headers.get("x-forwarded-for"));
        const [userLimit, ipLimit] = await Promise.all([
            checkRateLimit(checkoutRatelimit, userId, "checkout"),
            checkRateLimit(checkoutRatelimit, `ip:${clientIp}`, "checkout"),
        ]);
        if (!userLimit.allowed || !ipLimit.allowed) {
            return NextResponse.json(
                { error: "Too many checkout attempts, try again shortly." },
                { status: 429 },
            );
        }

        const { cartId, lines } = await getCartSnapshot(userId);
        const purchasableLines = lines.filter((line) => !line.issue);

        if (!cartId || purchasableLines.length === 0) {
            return NextResponse.json(
                { error: "No purchasable items in cart" },
                { status: 400 },
            );
        }

        const lineItems = purchasableLines.map((line) => {
            const imageUrl = line.imageKey ? getImageUrl(line.imageKey) : null;

            return {
                price_data: {
                    currency: CHECKOUT_CURRENCY,
                    product_data: {
                        name: line.title,
                        ...(imageUrl?.startsWith("https://") && {
                            images: [imageUrl],
                        }),
                    },
                    unit_amount: line.price,
                },
                quantity: 1,
            };
        });

        const snapshot = purchasableLines.map((line) => ({
            productId: line.productId,
            sellerId: line.sellerId,
            amountCents: line.price,
        }));

        const stripeSession = await stripe.checkout.sessions.create({
            mode: "payment",
            payment_method_types: ["card"],
            client_reference_id: userId,
            line_items: lineItems,
            metadata: {
                userId,
                cartId,
                ...encodeOrderItems(snapshot),
            },
            success_url: `${process.env.NEXT_PUBLIC_APP_URL}/checkout/results?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/cart`,
        });

        return NextResponse.json({ url: stripeSession.url });
    } catch (error) {
        console.error("Checkout error:", error);
        return NextResponse.json(
            { error: "Failed to create checkout session" },
            { status: 500 },
        );
    }
}
