import ProductCardDashboard from "@/components/products/ProductCardDashboard";
import { getRegisteredUser } from "@/lib/auth/session";
import prisma from "@/lib/prisma";
import { formatCurrency } from "@/lib/currency";
import { Prisma } from "@/lib/generated/prisma/client";
import { getImageUrl } from "@/lib/utils";
import { PlusIcon, ReceiptIcon } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function ListedProducts() {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) return redirect("/signin");

    const [allProducts, categories, summaryRows, salesByProduct] = await Promise.all([
        prisma.product.findMany({
            where: { sellerId: userId },
            orderBy: { title: "asc" },
        }),
        prisma.category.findMany({
            select: { id: true, name: true },
        }),
        prisma.$queryRaw<{ sold: number; revenue: number }[]>(
            Prisma.sql`
                SELECT COUNT(*)::int AS "sold",
                       COALESCE(SUM("price"), 0)::int AS "revenue"
                FROM "PurchaseItem"
                WHERE "sellerId" = ${userId}
            `,
        ),
        prisma.$queryRaw<{ productId: string; sold: number; revenue: number }[]>(
            Prisma.sql`
                SELECT "productId",
                       COUNT(*)::int AS "sold",
                       COALESCE(SUM("price"), 0)::int AS "revenue"
                FROM "PurchaseItem"
                WHERE "sellerId" = ${userId}
                GROUP BY "productId"
            `,
        ),
    ]);

    const totalItemsSold = summaryRows[0]?.sold ?? 0;
    const totalRevenue = summaryRows[0]?.revenue ?? 0;

    const categoryNameById = new Map(categories.map((row) => [row.id, row.name]));
    const salesCountMap = new Map(salesByProduct.map((row) => [row.productId, row.sold]));
    const revenueMap = new Map(salesByProduct.map((row) => [row.productId, row.revenue]));

    const productRows = allProducts.map((product) => ({
        product,
        count: salesCountMap.get(product.id) ?? 0,
    }));
    const uniqueProductsSold = salesByProduct.length;

    return (
        <div className="py-6 m-2 md:m-4 animate-fade-in-up flex flex-col gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
                    <p className="text-muted mt-1">
                        Welcome back, {user?.name || "User"}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Link
                        href="/studio/orders"
                        className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-surface px-4 py-2.5 text-sm font-semibold text-foreground/80 transition-colors hover:bg-surface-alt"
                    >
                        <ReceiptIcon size={18} weight="bold" />
                        Orders
                    </Link>
                    <Link
                        href="/studio/products/new"
                        className="inline-flex items-center gap-2 rounded-xl bg-primary hover:bg-primary-dark px-5 py-2.5 text-sm font-semibold text-surface transition-all duration-200 shadow-sm hover:shadow-md"
                    >
                        <PlusIcon size={18} weight="bold" />
                        New Product
                    </Link>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-surface border font-semibold border-border/60 rounded-2xl p-6 shadow-sm">
                    <p className="text-sm font-semibold text-muted uppercase tracking-wide mb-1">
                        Items Sold
                    </p>
                    <p className="text-3xl font-bold text-foreground">{totalItemsSold}</p>
                </div>
                <div className="bg-surface border border-border/60 rounded-2xl p-6 shadow-sm">
                    <p className="text-sm font-semibold text-muted uppercase tracking-wide mb-1">
                        Revenue
                    </p>
                    <p className="text-3xl font-bold text-foreground">
                        {formatCurrency(totalRevenue)}
                    </p>
                </div>
                <div className="bg-surface border border-border/60 rounded-2xl p-6 shadow-sm">
                    <p className="text-sm font-semibold text-muted uppercase tracking-wide mb-1">
                        Products Sold
                    </p>
                    <p className="text-3xl font-bold text-foreground">
                        {uniqueProductsSold}
                    </p>
                </div>
            </div>

            <div className="bg-surface border border-border/60 rounded-2xl shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-border/60">
                    <h2 className="text-lg font-semibold text-foreground">
                        Your Products
                    </h2>
                </div>

                <div className="hidden sm:grid grid-cols-14 gap-4 px-6 py-3 bg-surface-alt text-xs font-semibold text-muted uppercase tracking-wide border-b border-border/40">
                    <span className="col-span-3">Product</span>
                    <span className="col-span-2">Status</span>
                    <span className="col-span-2">Category</span>
                    <span className="col-span-2 text-right">Price</span>
                    <span className="col-span-1 text-right">Sold</span>
                    <span className="col-span-2 text-right">Earned</span>
                    <span className="col-span-2 text-right">Actions</span>
                </div>

                <div className="divide-y divide-border/40">
                    {productRows.length > 0 ? (
                        productRows.map(({ product, count }) => (
                            <ProductCardDashboard
                                key={product.id}
                                id={product.id}
                                productImage={getImageUrl(product.images[0])}
                                productTitle={product.title}
                                category={
                                    categoryNameById.get(product.categoryId) ??
                                    "Uncategorized"
                                }
                                price={product.price}
                                soldItems={count}
                                totalProfit={revenueMap.get(product.id) ?? 0}
                                isPublished={product.isPublished}
                                isArchived={Boolean(product.archivedAt)}
                            />
                        ))
                    ) : (
                        <div className="px-6 py-12 text-center text-muted">
                            No products yet. Create one to get started!
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
