import AdminProductActions from "@/components/admin/AdminProductActions";
import { getAdminUser } from "@/lib/admin/auth";
import { listAdminProducts } from "@/lib/admin/queries";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime } from "@/lib/date";
import { InvalidCursorError } from "@/lib/paginationErrors";
import {
    ArrowLeftIcon,
    CaretRightIcon,
    MagnifyingGlassIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

function buildPageHref(cursor: string | null, query: string | undefined): string {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (cursor) params.set("cursor", cursor);
    const search = params.toString();
    return search ? `/admin/products?${search}` : "/admin/products";
}

export default async function AdminProductsPage({
    searchParams,
}: {
    searchParams: Promise<{ cursor?: string; q?: string }>;
}) {
    const admin = await getAdminUser();
    if (!admin) notFound();

    const { cursor, q } = await searchParams;
    const query = q?.trim() || undefined;

    let page;
    try {
        page = await listAdminProducts({ cursor, sellerQuery: query });
    } catch (error) {
        if (error instanceof InvalidCursorError) {
            return redirect(buildPageHref(null, query));
        }
        throw error;
    }

    return (
        <div className="m-2 py-6 animate-fade-in-up md:m-4">
            <Link
                href="/admin"
                className="group mb-8 inline-flex items-center gap-2 text-sm font-medium text-foreground/80 transition-colors hover:text-primary"
            >
                <ArrowLeftIcon className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                Back to Admin
            </Link>

            <div className="mb-6 mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        Product moderation
                    </h1>
                    <p className="mt-1 text-sm text-muted">
                        Unpublish or archive listings without deleting buyer access.
                    </p>
                </div>

                <form method="get" className="flex w-full items-center gap-2 sm:w-auto">
                    <label className="relative flex-1 sm:w-72">
                        <span className="sr-only">Search products</span>
                        <MagnifyingGlassIcon
                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                            size={16}
                        />
                        <input
                            type="search"
                            name="q"
                            defaultValue={query ?? ""}
                            placeholder="Title or seller email"
                            className="w-full rounded-xl border border-border/60 bg-surface py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-colors focus:border-primary"
                        />
                    </label>
                    <button
                        type="submit"
                        className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-surface transition-colors hover:bg-primary-dark"
                    >
                        Search
                    </button>
                    {query ? (
                        <Link
                            href="/admin/products"
                            className="rounded-xl border border-border/60 px-4 py-2.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-surface-alt"
                        >
                            Clear
                        </Link>
                    ) : null}
                </form>
            </div>

            {page.items.length === 0 ? (
                <div className="rounded-2xl border border-border/60 bg-surface py-16 text-center shadow-sm">
                    <p className="text-lg text-muted">No products found</p>
                    <p className="mt-1 text-sm text-muted">
                        Try a different title or seller email.
                    </p>
                </div>
            ) : (
                <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                    <div className="hidden grid-cols-12 gap-4 border-b border-border/40 bg-surface-alt px-6 py-3 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
                        <span className="col-span-4">Product</span>
                        <span className="col-span-3">Seller</span>
                        <span className="col-span-2">Status</span>
                        <span className="col-span-2 text-right">Price</span>
                        <span className="col-span-1 text-right">Actions</span>
                    </div>

                    <div className="divide-y divide-border/40">
                        {page.items.map((product) => (
                            <div
                                key={product.id}
                                className="grid grid-cols-1 gap-3 px-6 py-4 transition-colors hover:bg-primary/5 sm:grid-cols-12 sm:gap-4"
                            >
                                <div className="min-w-0 sm:col-span-4">
                                    <p className="truncate text-sm font-medium text-foreground">
                                        {product.title}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted">
                                        {product.category} · #{product.id.slice(-8)} ·{" "}
                                        {formatDateTime(product.createdAt)}
                                    </p>
                                </div>

                                <div className="min-w-0 sm:col-span-3">
                                    <p className="truncate text-sm text-foreground">
                                        {product.sellerName}
                                    </p>
                                    <p className="truncate text-xs text-muted">
                                        {product.sellerEmail}
                                    </p>
                                </div>

                                <div className="sm:col-span-2">
                                    <span
                                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                            product.isArchived
                                                ? "bg-muted/10 text-muted"
                                                : product.isPublished
                                                  ? "bg-success/10 text-success"
                                                  : "bg-accent/10 text-accent"
                                        }`}
                                    >
                                        {product.isArchived
                                            ? "Archived"
                                            : product.isPublished
                                              ? "Published"
                                              : "Draft"}
                                    </span>
                                </div>

                                <div className="text-left sm:col-span-2 sm:text-right">
                                    <span className="text-sm font-semibold text-foreground">
                                        {formatCurrency(product.price)}
                                    </span>
                                </div>

                                <div className="sm:col-span-1">
                                    <AdminProductActions
                                        productId={product.id}
                                        isPublished={product.isPublished}
                                        isArchived={product.isArchived}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {page.nextCursor ? (
                <div className="mt-6 flex justify-end">
                    <Link
                        href={buildPageHref(page.nextCursor, query)}
                        className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-surface px-5 py-2.5 text-sm font-semibold text-foreground/80 transition-colors hover:bg-surface-alt"
                    >
                        Older products
                        <CaretRightIcon size={16} weight="bold" />
                    </Link>
                </div>
            ) : null}
        </div>
    );
}
