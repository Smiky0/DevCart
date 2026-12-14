import { decodeCursor, encodeCursor } from "@/lib/cursor";
import type { PurchaseStatus } from "@/lib/generated/prisma/enums";
import { InvalidCursorError } from "@/lib/paginationErrors";
import prisma from "@/lib/prisma";

export const BUYER_ORDERS_PAGE_SIZE = 10;

export interface BuyerOrderItem {
    id: string;
    productId: string;
    title: string;
    category: string;
    imageKey?: string;
    sellerName: string;
    amountCents: number;
    fileAssetId?: string;
    fileAssetName?: string;
}

export interface BuyerOrder {
    id: string;
    createdAt: Date;
    totalCents: number;
    refundedAmountCents: number;
    currency: string;
    status: PurchaseStatus;
    stripeSessionId: string | null;
    items: BuyerOrderItem[];
}

export interface BuyerOrdersPage {
    items: BuyerOrder[];
    nextCursor: string | null;
}

interface PurchaseRow {
    id: string;
    createdAt: Date;
    totalAmount: number;
    refundedAmount: number;
    currency: string;
    status: PurchaseStatus;
    stripeSessionId: string | null;
    items: {
        id: string;
        productId: string;
        price: number;
        product: {
            title: string;
            category: { name: string };
            images: string[];
            fileAsset: { id: string; fileName: string } | null;
        };
        seller: { name: string };
    }[];
}

function toBuyerOrder(row: PurchaseRow): BuyerOrder {
    return {
        id: row.id,
        createdAt: row.createdAt,
        totalCents: row.totalAmount,
        refundedAmountCents: row.refundedAmount,
        currency: row.currency,
        status: row.status,
        stripeSessionId: row.stripeSessionId,
        items: row.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            title: item.product.title,
            category: item.product.category.name,
            imageKey: item.product.images[0],
            sellerName: item.seller.name,
            amountCents: item.price,
            fileAssetId: item.product.fileAsset?.id,
            fileAssetName: item.product.fileAsset?.fileName,
        })),
    };
}

interface ListBuyerOrdersParams {
    buyerId: string;
    cursor?: string | null;
}

export async function listBuyerOrders({
    buyerId,
    cursor,
}: ListBuyerOrdersParams): Promise<BuyerOrdersPage> {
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
            buyerId,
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
        take: BUYER_ORDERS_PAGE_SIZE + 1,
        include: {
            items: {
                include: {
                    seller: { select: { name: true } },
                    product: {
                        select: {
                            title: true,
                            category: { select: { name: true } },
                            images: true,
                            fileAsset: { select: { id: true, fileName: true } },
                        },
                    },
                },
            },
        },
    })) as unknown as PurchaseRow[];

    const hasNextPage = rows.length > BUYER_ORDERS_PAGE_SIZE;
    const pageRows = hasNextPage ? rows.slice(0, -1) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
        items: pageRows.map(toBuyerOrder),
        nextCursor:
            hasNextPage && last
                ? encodeCursor({
                      u: last.createdAt.toISOString(),
                      i: last.id,
                  })
                : null,
    };
}

export async function getBuyerOrder(
    buyerId: string,
    purchaseId: string,
): Promise<BuyerOrder | null> {
    const row = (await prisma.purchase.findFirst({
        where: { id: purchaseId, buyerId },
        include: {
            items: {
                include: {
                    seller: { select: { name: true } },
                    product: {
                        select: {
                            title: true,
                            category: { select: { name: true } },
                            images: true,
                            fileAsset: { select: { id: true, fileName: true } },
                        },
                    },
                },
            },
        },
    })) as unknown as PurchaseRow | null;

    return row ? toBuyerOrder(row) : null;
}
