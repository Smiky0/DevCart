import { decodeCursor, encodeCursor } from "@/lib/cursor";
import type { PurchaseStatus } from "@/lib/generated/prisma/enums";
import { InvalidCursorError } from "@/lib/paginationErrors";
import prisma from "@/lib/prisma";

export const SELLER_ORDERS_PAGE_SIZE = 15;

export interface SellerOrderItem {
    id: string;
    productId: string;
    title: string;
    amountCents: number;
}

export interface SellerOrder {
    id: string;
    createdAt: Date;
    buyerName: string;
    status: PurchaseStatus;
    items: SellerOrderItem[];
    totalCents: number;
}

export interface SellerOrdersPage {
    items: SellerOrder[];
    nextCursor: string | null;
}

interface SellerPurchaseRow {
    id: string;
    createdAt: Date;
    buyer: { name: string };
    status: PurchaseStatus;
    items: {
        id: string;
        productId: string;
        price: number;
        product: { title: string };
    }[];
}

interface ListSellerOrdersParams {
    sellerId: string;
    cursor?: string | null;
}

export async function listSellerOrders({
    sellerId,
    cursor,
}: ListSellerOrdersParams): Promise<SellerOrdersPage> {
    let cursorCreatedAt: Date | undefined;
    let cursorPurchaseId: string | undefined;

    if (cursor) {
        const parsed = decodeCursor(cursor);
        if (!parsed) throw new InvalidCursorError();
        cursorCreatedAt = new Date(parsed.u);
        cursorPurchaseId = parsed.i;
    }

    const rows = (await prisma.purchase.findMany({
        where: {
            items: { some: { sellerId } },
            ...(cursorCreatedAt && cursorPurchaseId
                ? {
                      OR: [
                          { createdAt: { lt: cursorCreatedAt } },
                          { createdAt: cursorCreatedAt, id: { lt: cursorPurchaseId } },
                      ],
                  }
                : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: SELLER_ORDERS_PAGE_SIZE + 1,
        include: {
            buyer: { select: { name: true } },
            items: {
                where: { sellerId },
                select: {
                    id: true,
                    productId: true,
                    price: true,
                    product: { select: { title: true } },
                },
            },
        },
    })) as unknown as SellerPurchaseRow[];

    const hasNextPage = rows.length > SELLER_ORDERS_PAGE_SIZE;
    const pageRows = hasNextPage ? rows.slice(0, -1) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
        items: pageRows.map((row) => {
            const items = row.items.map((item) => ({
                id: item.id,
                productId: item.productId,
                title: item.product.title,
                amountCents: item.price,
            }));

            return {
                id: row.id,
                createdAt: row.createdAt,
                buyerName: row.buyer.name,
                status: row.status,
                items,
                totalCents: items.reduce((sum, item) => sum + item.amountCents, 0),
            };
        }),
        nextCursor:
            hasNextPage && last
                ? encodeCursor({
                      u: last.createdAt.toISOString(),
                      i: last.id,
                  })
                : null,
    };
}
