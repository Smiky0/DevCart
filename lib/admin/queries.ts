import { decodeCursor, encodeCursor } from "@/lib/cursor";
import type { PurchaseStatus, Role } from "@/lib/generated/prisma/enums";
import { InvalidCursorError } from "@/lib/paginationErrors";
import prisma from "@/lib/prisma";

export const ADMIN_PRODUCTS_PAGE_SIZE = 20;
const RECENT_PURCHASE_LIMIT = 10;
const RECENT_AUDIT_LIMIT = 10;

export interface AdminProduct {
    id: string;
    title: string;
    category: string;
    price: number;
    isPublished: boolean;
    isArchived: boolean;
    createdAt: Date;
    sellerName: string;
    sellerEmail: string;
}

export interface AdminProductsPage {
    items: AdminProduct[];
    nextCursor: string | null;
}

interface ListAdminProductsParams {
    cursor?: string | null;
    sellerQuery?: string | null;
}

interface AdminProductRow {
    id: string;
    title: string;
    category: { name: string };
    price: number;
    isPublished: boolean;
    archivedAt: Date | null;
    createdAt: Date;
    seller: { name: string; email: string };
}

export async function listAdminProducts({
    cursor,
    sellerQuery,
}: ListAdminProductsParams): Promise<AdminProductsPage> {
    let cursorCreatedAt: Date | undefined;
    let cursorProductId: string | undefined;

    if (cursor) {
        const parsed = decodeCursor(cursor);
        if (!parsed) throw new InvalidCursorError();
        cursorCreatedAt = new Date(parsed.u);
        cursorProductId = parsed.i;
    }

    const search = sellerQuery?.trim();

    const rows = (await prisma.product.findMany({
        where: {
            ...(search
                ? {
                      OR: [
                          { title: { contains: search, mode: "insensitive" } },
                          {
                              seller: {
                                  email: { contains: search, mode: "insensitive" },
                              },
                          },
                      ],
                  }
                : {}),
            ...(cursorCreatedAt && cursorProductId
                ? {
                      AND: [
                          {
                              OR: [
                                  { createdAt: { lt: cursorCreatedAt } },
                                  {
                                      createdAt: cursorCreatedAt,
                                      id: { lt: cursorProductId },
                                  },
                              ],
                          },
                      ],
                  }
                : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: ADMIN_PRODUCTS_PAGE_SIZE + 1,
        select: {
            id: true,
            title: true,
            category: { select: { name: true } },
            price: true,
            isPublished: true,
            archivedAt: true,
            createdAt: true,
            seller: { select: { name: true, email: true } },
        },
    })) as unknown as AdminProductRow[];

    const hasNextPage = rows.length > ADMIN_PRODUCTS_PAGE_SIZE;
    const pageRows = hasNextPage ? rows.slice(0, -1) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
        items: pageRows.map((row) => ({
            id: row.id,
            title: row.title,
            category: row.category.name,
            price: row.price,
            isPublished: row.isPublished,
            isArchived: Boolean(row.archivedAt),
            createdAt: row.createdAt,
            sellerName: row.seller.name,
            sellerEmail: row.seller.email,
        })),
        nextCursor:
            hasNextPage && last
                ? encodeCursor({
                      u: last.createdAt.toISOString(),
                      i: last.id,
                  })
                : null,
    };
}

export interface AdminUser {
    id: string;
    name: string;
    email: string;
    role: Role;
    banned: boolean;
    banReason: string | null;
    createdAt: Date;
    purchaseCount: number;
}

interface AdminUserRow {
    id: string;
    name: string;
    email: string;
    role: Role;
    banned: boolean;
    banReason: string | null;
    createdAt: Date;
    _count: { purchases: number };
}

export async function listAdminUsers(query?: string | null): Promise<AdminUser[]> {
    const search = query?.trim();

    const users = (await prisma.user.findMany({
        where: {
            isAnonymous: false,
            ...(search
                ? {
                      OR: [
                          { name: { contains: search, mode: "insensitive" } },
                          { email: { contains: search, mode: "insensitive" } },
                      ],
                  }
                : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 50,
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            banned: true,
            banReason: true,
            createdAt: true,
            _count: { select: { purchases: true } },
        },
    })) as unknown as AdminUserRow[];

    return users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        banned: user.banned,
        banReason: user.banReason,
        createdAt: user.createdAt,
        purchaseCount: user._count.purchases,
    }));
}

export interface AdminRecentPurchase {
    id: string;
    createdAt: Date;
    buyerName: string;
    buyerEmail: string;
    itemCount: number;
    totalCents: number;
    status: PurchaseStatus;
}

export interface AdminRecentAction {
    id: string;
    action: string;
    targetType: string;
    targetId: string;
    createdAt: Date;
    adminName: string;
}

export interface AdminOverview {
    userCount: number;
    productCount: number;
    archivedProductCount: number;
    purchaseCount: number;
    grossRevenueCents: number;
    refundedCents: number;
    recentPurchases: AdminRecentPurchase[];
    recentActions: AdminRecentAction[];
}

interface AdminPurchaseRow {
    id: string;
    createdAt: Date;
    totalAmount: number;
    status: PurchaseStatus;
    buyer: { name: string; email: string };
    _count: { items: number };
}

interface AdminAuditRow {
    id: string;
    action: string;
    targetType: string;
    targetId: string;
    createdAt: Date;
    admin: { name: string };
}

export async function getAdminOverview(): Promise<AdminOverview> {
    const [
        userCount,
        productCount,
        archivedProductCount,
        purchaseCount,
        totals,
        recentPurchases,
        recentActions,
    ] = await Promise.all([
        prisma.user.count({ where: { isAnonymous: false, mergedIntoId: null } }),
        prisma.product.count(),
        prisma.product.count({ where: { archivedAt: { not: null } } }),
        prisma.purchase.count(),
        prisma.purchase.aggregate({
            _sum: { totalAmount: true, refundedAmount: true },
        }),
        prisma.purchase.findMany({
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: RECENT_PURCHASE_LIMIT,
            select: {
                id: true,
                createdAt: true,
                totalAmount: true,
                status: true,
                buyer: { select: { name: true, email: true } },
                _count: { select: { items: true } },
            },
        }) as unknown as Promise<AdminPurchaseRow[]>,
        prisma.adminAuditLog.findMany({
            orderBy: { createdAt: "desc" },
            take: RECENT_AUDIT_LIMIT,
            select: {
                id: true,
                action: true,
                targetType: true,
                targetId: true,
                createdAt: true,
                admin: { select: { name: true } },
            },
        }) as unknown as Promise<AdminAuditRow[]>,
    ]);

    return {
        userCount,
        productCount,
        archivedProductCount,
        purchaseCount,
        grossRevenueCents: totals._sum.totalAmount ?? 0,
        refundedCents: totals._sum.refundedAmount ?? 0,
        recentPurchases: recentPurchases.map((purchase) => ({
            id: purchase.id,
            createdAt: purchase.createdAt,
            buyerName: purchase.buyer.name,
            buyerEmail: purchase.buyer.email,
            itemCount: purchase._count.items,
            totalCents: purchase.totalAmount,
            status: purchase.status,
        })),
        recentActions: recentActions.map((entry) => ({
            id: entry.id,
            action: entry.action,
            targetType: entry.targetType,
            targetId: entry.targetId,
            createdAt: entry.createdAt,
            adminName: entry.admin.name,
        })),
    };
}
