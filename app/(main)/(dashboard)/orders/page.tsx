import ProductCard from "@/components/products/ProductCard";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { getSessionUser } from "@/lib/auth/session";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime } from "@/lib/date";
import { getImageUrl } from "@/lib/utils";
import { InvalidCursorError } from "@/lib/paginationErrors";
import { listBuyerOrders } from "@/lib/orders/queries";
import { purchaseGrantsAccess } from "@/lib/purchases/access";
import {
    ArrowRightIcon,
    CaretRightIcon,
    PackageIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function OrdersPage({
    searchParams,
}: {
    searchParams: Promise<{ cursor?: string }>;
}) {
    const user = await getSessionUser();
    const userId = user?.id;
    if (!userId) {
        redirect("/signin");
    }

    const { cursor } = await searchParams;

    let page;
    try {
        page = await listBuyerOrders({ buyerId: userId, cursor });
    } catch (error) {
        if (error instanceof InvalidCursorError) {
            return redirect("/orders");
        }
        throw error;
    }

    return (
        <div className="py-6 animate-fade-in-up">
            <h1 className="mb-6 text-3xl font-bold text-foreground">Your Orders</h1>

            {page.items.length === 0 ? (
                <div className="py-16 text-center">
                    <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10">
                        <PackageIcon
                            size={40}
                            weight="duotone"
                            className="text-primary"
                        />
                    </div>
                    <p className="text-lg text-muted">No orders yet</p>
                </div>
            ) : (
                <div className="flex flex-col gap-6">
                    {page.items.map((order) => (
                        <section
                            key={order.id}
                            className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm"
                        >
                            <header className="flex flex-col gap-4 border-b border-border/40 bg-surface-alt/50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="text-sm font-semibold text-foreground">
                                        {formatDateTime(order.createdAt)}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted">
                                        Order #{order.id.slice(-8)} · {order.items.length}{" "}
                                        item(s)
                                    </p>
                                    <div className="mt-2">
                                        <OrderStatusBadge status={order.status} />
                                    </div>
                                </div>
                                <div className="flex items-center justify-between gap-6 sm:justify-end">
                                    <div className="text-left sm:text-right">
                                        <p className="text-xs uppercase tracking-wide text-muted">
                                            Total
                                        </p>
                                        <p className="text-lg font-bold text-foreground">
                                            {formatCurrency(order.totalCents)}
                                        </p>
                                    </div>
                                    <Link
                                        href={`/orders/${order.id}`}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-surface px-3 py-2 text-xs font-semibold text-foreground/80 transition-colors hover:bg-surface-alt"
                                    >
                                        View receipt
                                        <ArrowRightIcon size={14} weight="bold" />
                                    </Link>
                                </div>
                            </header>

                            <div className="grid grid-cols-1 gap-6 p-6 sm:grid-cols-2 lg:grid-cols-3">
                                {order.items.map((item) => (
                                    <ProductCard
                                        key={item.id}
                                        id={item.productId}
                                        title={item.title}
                                        category={item.category}
                                        price={item.amountCents}
                                        imageUrl={getImageUrl(item.imageKey ?? "")}
                                        addItem={false}
                                        isPurchased={purchaseGrantsAccess(order.status)}
                                        fileAssetId={
                                            purchaseGrantsAccess(order.status)
                                                ? item.fileAssetId
                                                : undefined
                                        }
                                        fileAssetName={item.fileAssetName}
                                        userId={userId}
                                    />
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            )}

            {page.nextCursor ? (
                <div className="mt-6 flex justify-end">
                    <Link
                        href={`/orders?cursor=${encodeURIComponent(page.nextCursor)}`}
                        className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-surface px-5 py-2.5 text-sm font-semibold text-foreground/80 transition-colors hover:bg-surface-alt"
                    >
                        Older orders
                        <CaretRightIcon size={16} weight="bold" />
                    </Link>
                </div>
            ) : null}
        </div>
    );
}
