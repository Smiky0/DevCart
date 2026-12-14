import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    purchaseFindMany: vi.fn(),
    purchaseFindFirst: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        purchase: {
            findMany: mocks.purchaseFindMany,
            findFirst: mocks.purchaseFindFirst,
        },
    },
}));

import { encodeCursor } from "@/lib/cursor";
import { InvalidCursorError } from "@/lib/paginationErrors";
import {
    BUYER_ORDERS_PAGE_SIZE,
    getBuyerOrder,
    listBuyerOrders,
} from "@/lib/orders/queries";

process.env.CURSOR_SECRET = "test-cursor-secret";

const buyerId = "buyer-1";
const createdAt = new Date("2026-12-02T08:30:00.000Z");

function makeRow(i: number) {
    return {
        id: `purchase-${i}`,
        createdAt: new Date(createdAt.getTime() - i * 1000),
        totalAmount: 2499,
        refundedAmount: 0,
        currency: "inr",
        status: "PAID",
        stripeSessionId: "cs_test_1234567890",
        items: [
            {
                id: `item-${i}`,
                productId: `product-${i}`,
                price: 2499,
                product: {
                    title: `Product ${i}`,
                    category: { name: "UI Kits" },
                    images: [`uploads/seller-1/img-${i}`],
                    fileAsset: { id: `asset-${i}`, fileName: "bundle.zip" },
                },
                seller: { name: "Seller One" },
            },
        ],
    };
}

describe("listBuyerOrders", () => {
    beforeEach(() => {
        mocks.purchaseFindMany.mockReset();
        mocks.purchaseFindMany.mockResolvedValue([]);
    });

    it("maps purchases to receipt-ready orders", async () => {
        mocks.purchaseFindMany.mockResolvedValue([makeRow(0)]);

        const page = await listBuyerOrders({ buyerId });

        expect(page.items).toEqual([
            {
                id: "purchase-0",
                createdAt,
                totalCents: 2499,
                refundedAmountCents: 0,
                currency: "inr",
                status: "PAID",
                stripeSessionId: "cs_test_1234567890",
                items: [
                    {
                        id: "item-0",
                        productId: "product-0",
                        title: "Product 0",
                        category: "UI Kits",
                        imageKey: "uploads/seller-1/img-0",
                        sellerName: "Seller One",
                        amountCents: 2499,
                        fileAssetId: "asset-0",
                        fileAssetName: "bundle.zip",
                    },
                ],
            },
        ]);
        expect(page.nextCursor).toBeNull();
    });

    it("scopes the query to the buyer and requests one extra row", async () => {
        await listBuyerOrders({ buyerId });

        const args = mocks.purchaseFindMany.mock.calls[0][0];
        expect(args.where.buyerId).toBe(buyerId);
        expect(args.where.OR).toBeUndefined();
        expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
        expect(args.take).toBe(BUYER_ORDERS_PAGE_SIZE + 1);
    });

    it("paginates with a compound date and id filter", async () => {
        const cursor = encodeCursor({
            u: "2026-12-02T07:00:00.000Z",
            i: "purchase-9",
        });

        await listBuyerOrders({ buyerId, cursor });

        const args = mocks.purchaseFindMany.mock.calls[0][0];
        expect(args.where.OR).toEqual([
            { createdAt: { lt: new Date("2026-12-02T07:00:00.000Z") } },
            { createdAt: new Date("2026-12-02T07:00:00.000Z"), id: { lt: "purchase-9" } },
        ]);
    });

    it("returns a signed next cursor when another page exists", async () => {
        mocks.purchaseFindMany.mockResolvedValue(
            Array.from({ length: BUYER_ORDERS_PAGE_SIZE + 1 }, (_, i) => makeRow(i)),
        );

        const page = await listBuyerOrders({ buyerId });

        expect(page.items).toHaveLength(BUYER_ORDERS_PAGE_SIZE);
        expect(page.nextCursor).not.toBeNull();
        const [, body] = page.nextCursor!.split(".");
        expect(JSON.parse(Buffer.from(body, "base64url").toString("utf8"))).toEqual({
            u: page.items.at(-1)!.createdAt.toISOString(),
            i: page.items.at(-1)!.id,
        });
    });

    it("throws on an invalid cursor", async () => {
        await expect(
            listBuyerOrders({ buyerId, cursor: "not-a-cursor" }),
        ).rejects.toBeInstanceOf(InvalidCursorError);
        expect(mocks.purchaseFindMany).not.toHaveBeenCalled();
    });
});

describe("getBuyerOrder", () => {
    beforeEach(() => {
        mocks.purchaseFindFirst.mockReset();
    });

    it("returns null for purchases that don't belong to the buyer", async () => {
        mocks.purchaseFindFirst.mockResolvedValue(null);

        const order = await getBuyerOrder(buyerId, "purchase-7");

        expect(order).toBeNull();
        expect(mocks.purchaseFindFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "purchase-7", buyerId },
            }),
        );
    });

    it("returns the mapped order for the owner", async () => {
        mocks.purchaseFindFirst.mockResolvedValue(makeRow(7));

        const order = await getBuyerOrder(buyerId, "purchase-7");

        expect(order?.id).toBe("purchase-7");
        expect(order?.items[0].title).toBe("Product 7");
    });
});
