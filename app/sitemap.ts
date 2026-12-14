import { getImageUrl } from "@/lib/utils";
import type { MetadataRoute } from "next";
import prisma from "@/lib/prisma";

const MAX_SITEMAP_PRODUCTS = 5000;

export const dynamic = "force-dynamic";

function baseUrl(): string {
    return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
        /\/$/,
        "",
    );
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const base = baseUrl();
    const products = await prisma.product.findMany({
        where: { isPublished: true, archivedAt: null },
        orderBy: { updatedAt: "desc" },
        take: MAX_SITEMAP_PRODUCTS,
        select: { slug: true, updatedAt: true, images: true },
    });

    return [
        {
            url: base,
            lastModified: new Date(),
            changeFrequency: "daily",
            priority: 1,
        },
        ...products.map((product) => ({
            url: `${base}/product/${product.slug}`,
            lastModified: product.updatedAt,
            changeFrequency: "weekly" as const,
            priority: 0.8,
            images: product.images[0] ? [getImageUrl(product.images[0])] : undefined,
        })),
    ];
}
