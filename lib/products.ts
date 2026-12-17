import { Prisma } from "@/lib/generated/prisma/client";
import { cached, catalogCacheKey } from "@/lib/cache";
import { InvalidCursorError } from "@/lib/paginationErrors";
import prisma from "@/lib/prisma";
import { decodeCursor, encodeCursor } from "@/lib/cursor";

export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 50;
const MAX_QUERY_LENGTH = 100;

// Origin-side cache TTL for catalog reads. Mutations bump the catalog version,
// so published/archived/edited products never wait for the TTL to expire.
const CATALOG_CACHE_TTL_MS = 60_000;

export interface ProductPage {
    items: {
        id: string;
        slug: string;
        title: string;
        category: string;
        categorySlug: string;
        price: number;
        images: string[];
    }[];
    nextCursor: string | null;
}

export interface ListProductsParams {
    cursor?: string | null;
    category?: string | null;
    q?: string | null;
    limit?: number | null;
}

interface ProductRow {
    id: string;
    slug: string;
    title: string;
    category: string;
    categorySlug: string;
    price: number;
    images: string[];
    updatedAt: Date;
}

export interface CatalogCategory {
    name: string;
    slug: string;
}

export async function listCategories(): Promise<CatalogCategory[]> {
    return cached(catalogCacheKey({ scope: "categories" }), CATALOG_CACHE_TTL_MS, () =>
        prisma.category.findMany({
            where: {
                products: {
                    some: { isPublished: true, archivedAt: null },
                },
            },
            orderBy: { name: "asc" },
            select: { name: true, slug: true },
            cacheStrategy: { ttl: 60, swr: 15 },
        }),
    );
}

function escapeLike(term: string): string {
    return term.replace(/[\\%_]/g, "\\$&");
}

export async function listProducts({
    cursor,
    category,
    q,
    limit,
}: ListProductsParams): Promise<ProductPage> {
    const take = Math.min(
        Math.max(Math.trunc(limit ?? DEFAULT_PAGE_SIZE) || DEFAULT_PAGE_SIZE, 1),
        MAX_PAGE_SIZE,
    );

    let cursorUpdatedAt: Date | undefined;
    let cursorId: string | undefined;
    if (cursor) {
        const parsed = decodeCursor(cursor);
        if (!parsed) throw new InvalidCursorError();
        cursorUpdatedAt = new Date(parsed.u);
        cursorId = parsed.i;
    }

    const cursorSql =
        cursorUpdatedAt && cursorId
            ? Prisma.sql`AND (p."updatedAt", p."id") < (${cursorUpdatedAt}, ${cursorId})`
            : Prisma.empty;

    const categorySql = category
        ? Prisma.sql`AND (c."slug" = ${category} OR c."name" = ${category})`
        : Prisma.empty;

    const term = q ? escapeLike(q.slice(0, MAX_QUERY_LENGTH)) : null;
    const searchSql = term
        ? Prisma.sql`AND (p."title" ILIKE ${`%${term}%`} ESCAPE '\\' OR c."name" ILIKE ${`%${term}%`} ESCAPE '\\')`
        : Prisma.empty;

    return cached(
        catalogCacheKey({ scope: "products", cursor, category, q, limit: take }),
        CATALOG_CACHE_TTL_MS,
        async () => {
            const rows = await prisma.$queryRaw<ProductRow[]>(
                Prisma.sql`
                    SELECT p."id", p."slug", p."title", c."name" AS "category",
                           c."slug" AS "categorySlug", p."price", p."images", p."updatedAt"
                    FROM "Product" p
                    JOIN "Category" c ON c."id" = p."categoryId"
                    WHERE p."isPublished" = TRUE
                        AND p."archivedAt" IS NULL
                        ${cursorSql}
                        ${categorySql}
                        ${searchSql}
                    ORDER BY p."updatedAt" DESC, p."id" DESC
                    LIMIT ${take + 1}
                `,
            );

            const hasNextPage = rows.length > take;
            const items = hasNextPage ? rows.slice(0, -1) : rows;
            const last = items[items.length - 1];

            return {
                items: items.map(
                    ({ id, slug, title, category, categorySlug, price, images }) => ({
                        id,
                        slug,
                        title,
                        category,
                        categorySlug,
                        price,
                        images,
                    }),
                ),
                nextCursor:
                    hasNextPage && last
                        ? encodeCursor({
                              u: last.updatedAt.toISOString(),
                              i: last.id,
                          })
                        : null,
            } satisfies ProductPage;
        },
    );
}
