import AddToCartButton from "@/components/products/buttons/AddToCartButton";
import DownloadAssetButton from "@/components/products/buttons/DownloadAssetButton";
import ImageCarousel from "@/components/products/ImageCarousel";
import { FadeIn, ScaleIn } from "@/components/motion/MotionWrappers";
import { getSessionUser } from "@/lib/auth/session";
import prisma from "@/lib/prisma";
import { formatCurrency } from "@/lib/currency";
import { ACCESS_GRANTING_PURCHASE_STATUSES } from "@/lib/purchases/access";
import { getImageUrl } from "@/lib/utils";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr";
import { cache } from "react";
import type { Metadata } from "next";

const loadProduct = cache(async (identifier: string) => {
    return prisma.product.findFirst({
        where: {
            OR: [{ slug: identifier }, { id: identifier }],
        },
        include: {
            fileAsset: true,
            category: { select: { name: true, slug: true } },
        },
    });
});

export async function generateMetadata({
    params,
}: {
    params: Promise<{ productId: string }>;
}): Promise<Metadata> {
    const identifier = (await params).productId;
    const product = await loadProduct(identifier);

    if (!product || !product.isPublished) {
        return { title: "Product not found" };
    }

    const image = product.images[0] ? getImageUrl(product.images[0]) : undefined;
    const description = product.description.slice(0, 160);
    const canonical = `/product/${product.slug}`;

    return {
        title: product.title,
        description,
        alternates: { canonical },
        openGraph: {
            title: product.title,
            description,
            url: canonical,
            type: "website",
            images: image ? [{ url: image, alt: product.title }] : undefined,
        },
        twitter: {
            card: image ? "summary_large_image" : "summary",
            title: product.title,
            description,
            images: image ? [image] : undefined,
        },
    };
}

export default async function ProductPage({
    params,
}: {
    params: Promise<{ productId: string }>;
}) {
    const identifier = (await params).productId;

    const user = await getSessionUser();
    const userId = user?.id;

    const product = await loadProduct(identifier);
    if (!product) {
        return notFound();
    }

    const productId = product.id;
    const isSeller = userId === product.sellerId;
    const ownedItem =
        userId && !isSeller
            ? await prisma.purchaseItem.findFirst({
                  where: {
                      productId,
                      purchase: {
                          buyerId: userId,
                          status: { in: ACCESS_GRANTING_PURCHASE_STATUSES },
                      },
                  },
                  select: { id: true },
              })
            : null;
    const isOwned = Boolean(ownedItem);

    if (!product.isPublished && !isSeller && !isOwned) {
        return notFound();
    }

    return (
        <div className="py-6">
            <FadeIn>
                <div className="mb-8">
                    <Link
                        href="/"
                        className="group inline-flex items-center gap-2 text-sm font-medium text-foreground/80 transition-colors duration-200 hover:text-primary"
                    >
                        <ArrowLeftIcon className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                        Back to Marketplace
                    </Link>
                </div>
            </FadeIn>

            <div className="lg:grid lg:grid-cols-2 lg:gap-x-12 xl:gap-x-16">
                <ScaleIn delay={0.1}>
                    <ImageCarousel
                        images={product.images.map(getImageUrl)}
                        alt={product.title}
                    />
                </ScaleIn>

                <div className="mt-10 lg:mt-0">
                    <FadeIn delay={0.15} direction="right">
                        <div className="mb-4 flex items-center gap-2">
                            <span className="inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
                                {product.category.name}
                            </span>
                        </div>

                        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-foreground/80">
                            {product.title}
                        </h1>
                    </FadeIn>

                    <FadeIn delay={0.25} direction="right">
                        <div className="mt-6 rounded-2xl border border-border/60 bg-surface p-6 shadow-sm">
                            <div className="flex items-baseline gap-2">
                                <span className="font-sans text-3xl font-medium tracking-tight text-foreground">
                                    {formatCurrency(product.price)}
                                </span>
                                <span className="text-sm text-muted">
                                    one-time payment
                                </span>
                            </div>
                            <div className="mt-4">
                                {isSeller ? (
                                    <Link
                                        href="/studio"
                                        className="flex w-full items-center justify-center rounded-2xl border border-border bg-surface-alt px-6 py-3 text-sm font-semibold text-foreground/80 transition-colors hover:bg-surface"
                                    >
                                        Manage in Studio
                                    </Link>
                                ) : isOwned ? (
                                    <DownloadAssetButton
                                        assetId={product.fileAsset?.id}
                                        fileName={product.fileAsset?.fileName}
                                    />
                                ) : (
                                    <AddToCartButton productId={productId} />
                                )}
                            </div>
                            <div className="mt-4 flex items-center gap-4 text-xs text-muted">
                                <span className="flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-success"></span>
                                    Instant Download
                                </span>
                                <span className="flex items-center gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-success"></span>
                                    Lifetime Access
                                </span>
                            </div>
                        </div>
                    </FadeIn>

                    <FadeIn delay={0.35} direction="right">
                        <div className="mt-8">
                            <h2 className="mb-2 text-lg font-semibold text-foreground/70">
                                Description
                            </h2>
                            <div className="prose prose-slate leading-relaxed text-muted">
                                <p>
                                    {product.description ||
                                        "No description available for this product."}
                                </p>
                            </div>
                        </div>
                    </FadeIn>
                </div>
            </div>
        </div>
    );
}
