import { execSync } from "child_process";
import path from "path";

import { PrismaClient } from "@/lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

process.env.CURSOR_SECRET = "integration-cursor-secret";

const mocks = vi.hoisted(() => ({
    getSessionUser: vi.fn(async () => ({ id: "integration-user" })),
    limit: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/lib/auth/session", () => ({
    getSessionUser: mocks.getSessionUser,
}));
vi.mock("@/lib/ratelimit", () => ({
    browseRatelimit: { limit: mocks.limit },
}));

let currentTestClient: PrismaClient | null = null;
vi.mock("@/lib/prisma", () => ({
    get default() {
        if (!currentTestClient) {
            throw new Error("integration test client not initialized");
        }
        return currentTestClient;
    },
}));

import { bumpCatalogVersion } from "@/lib/cache";
import { GET as productsGET } from "@/app/api/products/route";
import { listProducts } from "@/lib/products";
import { encodeCursor } from "@/lib/cursor";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const CATEGORIES = ["Templates", "Icons", "Education"] as const;
const CATEGORY_IDS: Record<(typeof CATEGORIES)[number], string> = {
    Templates: "cat_templates",
    Icons: "cat_icons",
    Education: "cat_education",
};
const TOTAL = 300;
const PAGE = 40;

function makeTestDb(): PrismaClient {
    const adapter = new PrismaPg({ connectionString: TEST_DATABASE_URL });
    return new PrismaClient({ adapter });
}

function pushSchema() {
    const cwd = path.resolve(__dirname, "../..");
    execSync(`npx prisma migrate reset --force`, {
        cwd,
        env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
        stdio: "pipe",
    });
}

function makeProduct(i: number): {
    id: string;
    sellerId: string;
    title: string;
    description: string;
    price: number;
    slug: string;
    categoryId: string;
    images: string[];
    isPublished: boolean;
} {
    const id = `int_${i.toString(36).padStart(6, "0")}`;
    const category = CATEGORIES[i % CATEGORIES.length];
    return {
        id,
        sellerId: "int_test_seller",
        title: `Integration Product ${i}`,
        description: `Seeded integration product #${i}`,
        price: 100 + i,
        slug: id,
        categoryId: CATEGORY_IDS[category],
        images: [`https://example.com/img-${i}.png`],
        isPublished: true,
    };
}

async function walkAllPages(
    params: Parameters<typeof listProducts>[0] & { pageSize?: number },
): Promise<{ ids: string[]; cursorsUsed: number }> {
    const ids: string[] = [];
    const seen = new Set<string>();
    let cursor: string | null | undefined =
        params.cursor === undefined ? undefined : params.cursor;
    let cursorsUsed = 0;

    let page = await listProducts({ ...params, cursor: null, limit: PAGE });
    for (;;) {
        for (const item of page.items) {
            if (seen.has(item.id)) throw new Error(`duplicate id ${item.id}`);
            seen.add(item.id);
            ids.push(item.id);
        }
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
        cursorsUsed++;
        page = await listProducts({
            ...params,
            cursor,
            limit: PAGE,
        });
    }
    return { ids, cursorsUsed };
}

describe.skipIf(!TEST_DATABASE_URL)("keyset pagination (real database)", () => {
    let prisma: PrismaClient;

    beforeAll(async () => {
        pushSchema();
        currentTestClient = makeTestDb();
        prisma = currentTestClient;

        await prisma.$executeRawUnsafe(
            `TRUNCATE "Category","CartItem","FileAsset","PurchaseItem","Product" CASCADE`,
        );
        await prisma.category.createMany({
            data: CATEGORIES.map((name) => ({
                id: CATEGORY_IDS[name],
                name,
                slug: name.toLowerCase().replace(/\s+/g, "-"),
            })),
        });
        await prisma.user.createMany({
            data: [
                {
                    id: "int_test_seller",
                    name: "Integration Seller",
                    email: "integration-seller@devcart.test",
                    username: "integrationseller",
                },
            ],
            skipDuplicates: true,
        });
        await prisma.product.createMany({
            data: Array.from({ length: TOTAL }, (_, i) => makeProduct(i)),
        });
    }, 180_000);

    afterAll(async () => {
        await prisma?.$disconnect();
    });

    beforeEach(() => {
        // Each test asserts against live database state; bypass the origin
        // cache so a page cached by an earlier test can never mask a write.
        bumpCatalogVersion();
    });

    it("covers every product exactly once across all pages", async () => {
        const { ids } = await walkAllPages({});

        expect(ids).toHaveLength(TOTAL);
        expect(new Set(ids).size).toBe(TOTAL);

        const expected = (
            await prisma.product.findMany({
                orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
                select: { id: true },
            })
        ).map((r) => r.id);
        expect(ids).toEqual(expected);
    });

    it("category filtering covers exactly that category's rows", async () => {
        const { ids } = await walkAllPages({ category: "Icons" });

        const expected = (
            await prisma.product.findMany({
                where: { category: { name: "Icons" } },
                orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
                select: { id: true },
            })
        ).map((r) => r.id);

        expect(ids).toEqual(expected);
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.length).toBeLessThan(TOTAL);
    });

    it("keeps an in-progress walk stable while rows are inserted and touched", async () => {
        const snapshot = (
            await prisma.product.findMany({
                orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
                select: { id: true },
            })
        ).map((r) => r.id);

        const firstPage = await listProducts({ limit: PAGE });
        expect(firstPage.nextCursor).toBeTruthy();
        const walkedSoFar = new Set(firstPage.items.map((i) => i.id));

        const insertedIds = Array.from({ length: 5 }, (_, k) => `int_new_${k}`);
        await prisma.product.createMany({
            data: insertedIds.map((id, k) => ({
                ...makeProduct(10_000 + k),
                id,
            })),
        });
        const futureTargets = snapshot.filter((id) => !walkedSoFar.has(id)).slice(-20);
        await prisma.$executeRawUnsafe(
            `UPDATE "Product" SET "updatedAt" = NOW() WHERE "id" = ANY($1::text[])`,
            futureTargets,
        );

        const remainingIds: string[] = [];
        const remainingSeen = new Set<string>();
        let page = await listProducts({
            cursor: firstPage.nextCursor!,
            limit: PAGE,
        });
        for (;;) {
            for (const item of page.items) {
                if (remainingSeen.has(item.id))
                    throw new Error(`duplicate id ${item.id}`);
                remainingSeen.add(item.id);
                remainingIds.push(item.id);
            }
            if (!page.nextCursor) break;
            page = await listProducts({ cursor: page.nextCursor!, limit: PAGE });
        }

        const walkedAll = [...firstPage.items.map((i) => i.id), ...remainingIds];

        expect(new Set(walkedAll).size).toBe(walkedAll.length);
        expect(walkedAll.filter((id) => insertedIds.includes(id))).toEqual([]);
        const missed = snapshot.filter(
            (id) => !walkedAll.includes(id) && !walkedSoFar.has(id),
        );
        expect([...missed].sort()).toEqual([...futureTargets].sort());
    });

    it("rejects tampered cursors with HTTP 400 through the API route", async () => {
        const genuine = encodeCursor({
            u: new Date().toISOString(),
            i: "prod_1",
        });
        const tampered = genuine.slice(0, -3) + "xxx";

        const res = await productsGET(
            new NextRequest(
                `http://localhost:3000/api/products?cursor=${encodeURIComponent(tampered)}`,
            ),
        );
        expect(res.status).toBe(400);

        const ok = await productsGET(
            new NextRequest(
                `http://localhost:3000/api/products?cursor=${encodeURIComponent(genuine)}&limit=5`,
            ),
        );
        expect(ok.status).toBe(200);
        const body = await ok.json();
        expect(Array.isArray(body.items)).toBe(true);
    });

    it("returns pages through the API route that match the service", async () => {
        const res = await productsGET(
            new NextRequest("http://localhost:3000/api/products?limit=25"),
        );
        expect(res.status).toBe(200);
        const body = await res.json();

        const servicePage = await listProducts({ limit: 25 });
        expect(body.items.map((i: { id: string }) => i.id)).toEqual(
            servicePage.items.map((i) => i.id),
        );
        expect(body.nextCursor).toBeTruthy();
    });
});
