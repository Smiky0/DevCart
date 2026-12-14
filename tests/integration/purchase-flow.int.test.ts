import { PrismaClient } from "@/lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

let currentTestClient: PrismaClient | null = null;
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
    get default() {
        if (!currentTestClient) {
            throw new Error("integration test client not initialized");
        }
        return currentTestClient;
    },
}));

import { fulfillCheckoutSession } from "@/lib/checkout/fulfillment";
import { getCartSnapshot } from "@/lib/cart/queries";
import { encodeOrderItems } from "@/lib/orderMetadata";
import { ACCESS_GRANTING_PURCHASE_STATUSES } from "@/lib/purchases/access";
import { recordRefund } from "@/lib/purchases/service";

describe.skipIf(!TEST_DATABASE_URL)("purchase flow (real database)", () => {
    let prisma: PrismaClient;
    let sellerId: string;
    let buyerId: string;
    let categoryId: string;
    let productAId: string;
    let productBId: string;
    let cartId: string;
    let purchaseId: string | null = null;
    let fulfilledItems: { productId: string; sellerId: string; amountCents: number }[] =
        [];
    let fulfilledTotal = 0;

    const suffix = `e2e_${Date.now().toString(36)}`;
    const buyerEmail = `${suffix}_buyer@devcart.test`;

    beforeAll(async () => {
        const adapter = new PrismaPg({ connectionString: TEST_DATABASE_URL });
        currentTestClient = new PrismaClient({ adapter });
        prisma = currentTestClient;

        sellerId = `${suffix}_seller`;
        buyerId = `${suffix}_buyer`;

        await prisma.user.createMany({
            data: [
                {
                    id: sellerId,
                    name: "E2E Seller",
                    email: `${suffix}_seller@devcart.test`,
                    username: `${suffix}_seller`,
                },
                {
                    id: buyerId,
                    name: "E2E Buyer",
                    email: buyerEmail,
                    username: `${suffix}_buyer`,
                },
            ],
        });

        const category = await prisma.category.upsert({
            where: { name: "E2E Category" },
            create: {
                name: "E2E Category",
                slug: "e2e-category",
            },
            update: {},
            select: { id: true },
        });
        categoryId = category.id;

        const products = await Promise.all([
            prisma.product.create({
                data: {
                    sellerId,
                    title: "E2E Product A",
                    description: "First product",
                    price: 1999,
                    slug: `${suffix}_product_a`,
                    categoryId,
                    images: ["https://example.com/a.png"],
                    isPublished: true,
                    fileAsset: {
                        create: {
                            fileName: "a.zip",
                            fileSize: 1024,
                            storageKey: `uploads/${sellerId}/a.zip`,
                        },
                    },
                },
                select: { id: true },
            }),
            prisma.product.create({
                data: {
                    sellerId,
                    title: "E2E Product B",
                    description: "Second product",
                    price: 501,
                    slug: `${suffix}_product_b`,
                    categoryId,
                    images: ["https://example.com/b.png"],
                    isPublished: true,
                    fileAsset: {
                        create: {
                            fileName: "b.zip",
                            fileSize: 2048,
                            storageKey: `uploads/${sellerId}/b.zip`,
                        },
                    },
                },
                select: { id: true },
            }),
        ]);
        productAId = products[0].id;
        productBId = products[1].id;

        const cart = await prisma.cart.create({
            data: {
                userId: buyerId,
                items: {
                    create: [{ productId: productAId }, { productId: productBId }],
                },
            },
            select: { id: true },
        });
        cartId = cart.id;
    }, 120_000);

    afterAll(async () => {
        if (!prisma) return;
        await prisma.emailOutbox.deleteMany({ where: { recipient: buyerEmail } });
        await prisma.cart.deleteMany({ where: { userId: buyerId } });
        await prisma.purchase.deleteMany({ where: { buyerId } });
        await prisma.fileAsset.deleteMany({ where: { product: { sellerId } } });
        await prisma.product.deleteMany({ where: { sellerId } });
        await prisma.category.deleteMany({
            where: { id: categoryId, products: { none: {} } },
        });
        await prisma.user.deleteMany({ where: { id: { in: [sellerId, buyerId] } } });
        await prisma.$disconnect();
        currentTestClient = null;
    });

    it("surfaces purchasable cart lines with authoritative prices", async () => {
        const snapshot = await getCartSnapshot(buyerId);

        expect(snapshot.cartId).toBe(cartId);
        expect(snapshot.lines).toHaveLength(2);
        expect(snapshot.lines.every((line) => !line.issue)).toBe(true);
        expect(snapshot.lines.map((line) => line.price).sort((a, b) => a - b)).toEqual([
            501, 1999,
        ]);
    });

    it("fulfills a paid session, clears the cart, and grants access", async () => {
        const snapshot = await getCartSnapshot(buyerId);
        const orderItems = snapshot.lines.map((line) => ({
            productId: line.productId,
            sellerId: line.sellerId,
            amountCents: line.price,
        }));
        const total = orderItems.reduce((sum, item) => sum + item.amountCents, 0);
        fulfilledItems = orderItems;
        fulfilledTotal = total;

        const session = {
            id: `${suffix}_session`,
            payment_status: "paid",
            amount_total: total,
            currency: "inr",
            payment_intent: `${suffix}_pi`,
            customer_details: { email: buyerEmail },
            client_reference_id: buyerId,
            metadata: {
                userId: buyerId,
                cartId,
                ...encodeOrderItems(orderItems),
            },
        } as unknown as Stripe.Checkout.Session;

        const fulfilled = await fulfillCheckoutSession(session, `${suffix}_evt_paid`);

        expect(fulfilled).toBe(true);

        const purchase = await prisma.purchase.findUnique({
            where: { stripeSessionId: session.id },
            include: {
                items: { select: { productId: true, price: true, sellerId: true } },
                events: { select: { type: true, amount: true } },
                emails: { select: { recipient: true, dedupeKey: true } },
            },
        });

        expect(purchase).not.toBeNull();
        purchaseId = purchase?.id ?? null;
        expect(purchase?.buyerId).toBe(buyerId);
        expect(purchase?.totalAmount).toBe(total);
        expect(purchase?.status).toBe("PAID");
        expect(purchase?.items).toHaveLength(2);
        expect(purchase?.events).toEqual([{ type: "PAYMENT_SUCCEEDED", amount: total }]);
        expect(purchase?.emails).toEqual([
            expect.objectContaining({
                recipient: buyerEmail,
                dedupeKey: `purchase:${purchase?.id}`,
            }),
        ]);

        expect(await prisma.cartItem.count({ where: { cartId } })).toBe(0);

        const access = await prisma.purchaseItem.findFirst({
            where: {
                productId: productAId,
                purchase: {
                    buyerId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { id: true },
        });
        expect(access).not.toBeNull();
    });

    it("is idempotent when the same session is delivered twice", async () => {
        const session = {
            id: `${suffix}_session`,
            payment_status: "paid",
            amount_total: fulfilledTotal,
            currency: "inr",
            payment_intent: `${suffix}_pi`,
            customer_details: { email: buyerEmail },
            client_reference_id: buyerId,
            metadata: {
                userId: buyerId,
                cartId,
                ...encodeOrderItems(fulfilledItems),
            },
        } as unknown as Stripe.Checkout.Session;

        const fulfilled = await fulfillCheckoutSession(session, `${suffix}_evt_paid`);

        expect(fulfilled).toBe(false);
        expect(await prisma.purchase.count({ where: { buyerId } })).toBe(1);
    });

    it("revokes access after a full refund", async () => {
        const purchase = await prisma.purchase.findUniqueOrThrow({
            where: { id: purchaseId ?? "" },
            select: { totalAmount: true, stripePaymentIntentId: true },
        });

        await recordRefund({
            paymentIntentId: purchase.stripePaymentIntentId ?? "",
            refundedAmount: purchase.totalAmount,
            stripeEventId: `${suffix}_evt_refund`,
        });

        const refunded = await prisma.purchase.findUniqueOrThrow({
            where: { id: purchaseId ?? "" },
            select: { status: true, refundedAmount: true, emails: true },
        });

        expect(refunded.status).toBe("REFUNDED");
        expect(refunded.refundedAmount).toBe(purchase.totalAmount);
        expect(refunded.emails).toHaveLength(2);

        const access = await prisma.purchaseItem.findFirst({
            where: {
                productId: productAId,
                purchase: {
                    buyerId,
                    status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                },
            },
            select: { id: true },
        });
        expect(access).toBeNull();
    });
});
