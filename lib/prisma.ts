import { PrismaClient } from "../lib/generated/prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = global as unknown as {
    prisma: ReturnType<typeof makePrismaClient>;
};

const DATABASE_URL = process.env.DATABASE_URL ?? "";

/**
 * `withAccelerate()` only accepts `prisma://` / `prisma+postgres://` URLs and
 * throws on anything else, which means the app cannot boot against the local
 * Docker Postgres used by tooling and load tests. Detect a plain Postgres URL
 * and talk to it directly through the pg driver adapter instead.
 *
 * Production behaviour is unchanged: an accelerate URL still goes through the
 * extension, including its caching (`cacheStrategy`) features.
 */
function usesAccelerate(url: string): boolean {
    return url.startsWith("prisma://") || url.startsWith("prisma+postgres://");
}

/**
 * Pool size for the pg driver adapter. Defaults to the pg driver's own
 * default of 10, so behaviour is unchanged unless DATABASE_POOL_SIZE is set.
 * Raise it only when Postgres `max_connections` has headroom: each process in
 * a multi-process deployment opens its own pool, so total connections are
 * poolSize x processCount.
 */
function poolSize(): number {
    const raw = process.env.DATABASE_POOL_SIZE;
    if (!raw) return 10;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) return 10;
    return parsed;
}

function makePrismaClient() {
    if (!usesAccelerate(DATABASE_URL)) {
        const adapter = new PrismaPg({
            connectionString: DATABASE_URL,
            max: poolSize(),
        });
        return new PrismaClient({ adapter }).$extends(withAccelerate());
    }

    return new PrismaClient({
        accelerateUrl: DATABASE_URL,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any).$extends(withAccelerate());
}

const prisma = globalForPrisma.prisma || makePrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export default prisma;
