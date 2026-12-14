import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    productFindMany: vi.fn(),
    productCount: vi.fn(),
    userCount: vi.fn(),
    purchaseCount: vi.fn(),
    purchaseAggregate: vi.fn(),
    purchaseFindMany: vi.fn(),
    auditFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        product: {
            findMany: mocks.productFindMany,
            count: mocks.productCount,
        },
        user: { count: mocks.userCount },
        purchase: {
            count: mocks.purchaseCount,
            aggregate: mocks.purchaseAggregate,
            findMany: mocks.purchaseFindMany,
        },
        adminAuditLog: { findMany: mocks.auditFindMany },
    },
}));

import { decodeCursor } from "@/lib/cursor";
import { InvalidCursorError } from "@/lib/paginationErrors";
import {
    ADMIN_PRODUCTS_PAGE_SIZE,
    getAdminOverview,
    listAdminProducts,
} from "@/lib/admin/queries";

process.env.CURSOR_SECRET = "test-cursor-secret";

const baseDate = new Date("2026-12-10T10:00:00.000Z");

function makeProductRow(i: number) {
    return {
        id: `product-${i}`,
        title: `Product ${i}`,
        category: { name: "Templates" },
        price: 1000 + i,
        isPublished: true,
        archivedAt: null,
        createdAt: new Date(baseDate.getTime() - i * 1000),
        seller: { name: "Seller One", email: "seller@example.com" },
    };
}

describe("listAdminProducts", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.productFindMany.mockResolvedValue([]);
    });

    it("returns an empty page when there are no products", async () => {
        await expect(listAdminProducts({})).resolves.toEqual({
            items: [],
            nextCursor: null,
        });
    });

    it("maps rows and pages on createdAt + id", async () => {
        const rows = Array.from({ length: ADMIN_PRODUCTS_PAGE_SIZE + 1 }, (_, i) =>
            makeProductRow(i),
        );
        mocks.productFindMany.mockResolvedValue(rows);

        const page = await listAdminProducts({});

        expect(page.items).toHaveLength(ADMIN_PRODUCTS_PAGE_SIZE);
        expect(page.items[0]).toEqual({
            id: "product-0",
            title: "Product 0",
            category: "Templates",
            price: 1000,
            isPublished: true,
            isArchived: false,
            createdAt: baseDate,
            sellerName: "Seller One",
            sellerEmail: "seller@example.com",
        });
        expect(page.nextCursor).not.toBeNull();
        expect(decodeCursor(page.nextCursor ?? "")).toMatchObject({
            i: `product-${ADMIN_PRODUCTS_PAGE_SIZE - 1}`,
        });

        expect(mocks.productFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: ADMIN_PRODUCTS_PAGE_SIZE + 1,
            }),
        );
    });

    it("trims the seller search", async () => {
        mocks.productFindMany.mockResolvedValue([]);

        await listAdminProducts({
            cursor: undefined,
            sellerQuery: "  seller@example.com  ",
        });

        const args = mocks.productFindMany.mock.calls[0][0];
        expect(args.where.OR).toEqual([
            { title: { contains: "seller@example.com", mode: "insensitive" } },
            {
                seller: {
                    email: { contains: "seller@example.com", mode: "insensitive" },
                },
            },
        ]);
    });

    it("rejects a tampered cursor", async () => {
        await expect(
            listAdminProducts({ cursor: "not-a-cursor" }),
        ).rejects.toBeInstanceOf(InvalidCursorError);
        expect(mocks.productFindMany).not.toHaveBeenCalled();
    });
});

describe("getAdminOverview", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.userCount.mockResolvedValue(10);
        mocks.productCount.mockResolvedValueOnce(8).mockResolvedValueOnce(3);
        mocks.purchaseCount.mockResolvedValue(4);
        mocks.purchaseAggregate.mockResolvedValue({
            _sum: { totalAmount: 15000, refundedAmount: 2500 },
        });
        mocks.purchaseFindMany.mockResolvedValue([
            {
                id: "purchase-1",
                createdAt: baseDate,
                totalAmount: 5000,
                status: "PAID",
                buyer: { name: "Buyer One", email: "buyer@example.com" },
                _count: { items: 2 },
            },
        ]);
        mocks.auditFindMany.mockResolvedValue([
            {
                id: "audit-1",
                action: "archive",
                targetType: "product",
                targetId: "product-1",
                createdAt: baseDate,
                admin: { name: "Admin One" },
            },
        ]);
    });

    it("aggregates counts, revenue, and recent activity", async () => {
        await expect(getAdminOverview()).resolves.toEqual({
            userCount: 10,
            productCount: 8,
            archivedProductCount: 3,
            purchaseCount: 4,
            grossRevenueCents: 15000,
            refundedCents: 2500,
            recentPurchases: [
                {
                    id: "purchase-1",
                    createdAt: baseDate,
                    buyerName: "Buyer One",
                    buyerEmail: "buyer@example.com",
                    itemCount: 2,
                    totalCents: 5000,
                    status: "PAID",
                },
            ],
            recentActions: [
                {
                    id: "audit-1",
                    action: "archive",
                    targetType: "product",
                    targetId: "product-1",
                    createdAt: baseDate,
                    adminName: "Admin One",
                },
            ],
        });
    });

    it("defaults missing revenue sums to zero", async () => {
        mocks.purchaseAggregate.mockResolvedValue({
            _sum: { totalAmount: null, refundedAmount: null },
        });

        const overview = await getAdminOverview();

        expect(overview.grossRevenueCents).toBe(0);
        expect(overview.refundedCents).toBe(0);
    });
});
