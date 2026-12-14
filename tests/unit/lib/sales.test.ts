import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    purchaseFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: { purchase: { findMany: mocks.purchaseFindMany } },
}));

import { encodeCursor } from "@/lib/cursor";
import { InvalidCursorError } from "@/lib/paginationErrors";
import { listSellerOrders, SELLER_ORDERS_PAGE_SIZE } from "@/lib/sales/queries";

process.env.CURSOR_SECRET = "test-cursor-secret";

const sellerId = "seller-1";
const createdAt = new Date("2026-12-01T10:00:00.000Z");

function makeRow(i: number, prices: number[] = [1999]) {
    return {
        id: `purchase-${i}`,
        createdAt: new Date(createdAt.getTime() - i * 1000),
        buyer: { name: `Buyer ${i}` },
        status: "PAID",
        items: prices.map((price, index) => ({
            id: `item-${i}-${index}`,
            productId: `product-${i}-${index}`,
            price,
            product: { title: `Product ${i}-${index}` },
        })),
    };
}

describe("listSellerOrders", () => {
    beforeEach(() => {
        mocks.purchaseFindMany.mockReset();
        mocks.purchaseFindMany.mockResolvedValue([]);
    });

    it("maps orders and totals only the seller's items", async () => {
        mocks.purchaseFindMany.mockResolvedValue([makeRow(0, [1999, 500])]);

        const page = await listSellerOrders({ sellerId });

        expect(page.items).toEqual([
            {
                id: "purchase-0",
                createdAt,
                buyerName: "Buyer 0",
                status: "PAID",
                items: [
                    {
                        id: "item-0-0",
                        productId: "product-0-0",
                        title: "Product 0-0",
                        amountCents: 1999,
                    },
                    {
                        id: "item-0-1",
                        productId: "product-0-1",
                        title: "Product 0-1",
                        amountCents: 500,
                    },
                ],
                totalCents: 2499,
            },
        ]);
        expect(page.nextCursor).toBeNull();
    });

    it("queries one extra row and scopes items to the seller", async () => {
        await listSellerOrders({ sellerId });

        const args = mocks.purchaseFindMany.mock.calls[0][0];
        expect(args.take).toBe(SELLER_ORDERS_PAGE_SIZE + 1);
        expect(args.orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
        expect(args.where.items).toEqual({ some: { sellerId } });
        expect(args.where.OR).toBeUndefined();
        expect(args.select).toBeUndefined();
        expect(args.include.buyer).toEqual({ select: { name: true } });
        expect(args.include.items.where).toEqual({ sellerId });
    });

    it("returns a signed next cursor when another page exists", async () => {
        mocks.purchaseFindMany.mockResolvedValue(
            Array.from({ length: SELLER_ORDERS_PAGE_SIZE + 1 }, (_, i) => makeRow(i)),
        );

        const page = await listSellerOrders({ sellerId });

        expect(page.items).toHaveLength(SELLER_ORDERS_PAGE_SIZE);
        expect(page.nextCursor).not.toBeNull();
        const [, body] = page.nextCursor!.split(".");
        expect(JSON.parse(Buffer.from(body, "base64url").toString("utf8"))).toEqual({
            u: page.items.at(-1)!.createdAt.toISOString(),
            i: page.items.at(-1)!.id,
        });
    });

    it("paginates with a compound date and id filter", async () => {
        const cursor = encodeCursor({
            u: "2026-12-01T09:00:00.000Z",
            i: "purchase-9",
        });

        await listSellerOrders({ sellerId, cursor });

        const args = mocks.purchaseFindMany.mock.calls[0][0];
        expect(args.where.OR).toEqual([
            { createdAt: { lt: new Date("2026-12-01T09:00:00.000Z") } },
            { createdAt: new Date("2026-12-01T09:00:00.000Z"), id: { lt: "purchase-9" } },
        ]);
    });

    it("throws on an invalid cursor", async () => {
        await expect(
            listSellerOrders({ sellerId, cursor: "not-a-cursor" }),
        ).rejects.toBeInstanceOf(InvalidCursorError);
        expect(mocks.purchaseFindMany).not.toHaveBeenCalled();
    });
});
