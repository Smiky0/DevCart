import { PrismaClient } from "../lib/generated/prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = global as unknown as {
    prisma: ReturnType<typeof makePrismaClient>;
};

const DATABASE_URL = process.env.DATABASE_URL ?? "";

function usesAccelerate(url: string): boolean {
    return url.startsWith("prisma://") || url.startsWith("prisma+postgres://");
}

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
