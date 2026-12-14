import { getRegisteredUser } from "@/lib/auth/session";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime } from "@/lib/date";
import { InvalidCursorError } from "@/lib/paginationErrors";
import { listSellerOrders } from "@/lib/sales/queries";
import {
    ArrowLeftIcon,
    CaretRightIcon,
    ReceiptIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";

export default async function SellerOrdersPage({
    searchParams,
}: {
    searchParams: Promise<{ cursor?: string }>;
}) {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) return redirect("/signin");

    const { cursor } = await searchParams;

    let page;
    try {
        page = await listSellerOrders({ sellerId: userId, cursor });
    } catch (error) {
        if (error instanceof InvalidCursorError) {
            return redirect("/studio/orders");
        }
        throw error;
    }

    return (
        <div className="py-6 m-2 md:m-4 animate-fade-in-up">
            <Link
                href="/studio"
                className="group mb-8 inline-flex items-center gap-2 text-sm font-medium text-foreground/80 transition-colors hover:text-primary"
            >
                <ArrowLeftIcon className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                Back to Dashboard
            </Link>

            <div className="mb-6 mt-4 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <ReceiptIcon size={22} weight="duotone" />
                </div>
                <div>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        Orders
                    </h1>
                    <p className="mt-1 text-sm text-muted">
                        Every sale of your products, newest first.
                    </p>
                </div>
            </div>

            {page.items.length === 0 ? (
                <div className="rounded-2xl border border-border/60 bg-surface py-16 text-center shadow-sm">
                    <p className="text-lg text-muted">No orders yet</p>
                    <p className="mt-1 text-sm text-muted">
                        Sales will appear here as soon as buyers purchase your products.
                    </p>
                </div>
            ) : (
                <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                    <div className="hidden grid-cols-12 gap-4 border-b border-border/40 bg-surface-alt px-6 py-3 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
                        <span className="col-span-3">Order</span>
                        <span className="col-span-3">Buyer</span>
                        <span className="col-span-4">Items</span>
                        <span className="col-span-2 text-right">Total</span>
                    </div>

                    <div className="divide-y divide-border/40">
                        {page.items.map((order) => (
                            <div
                                key={order.id}
                                className="grid grid-cols-1 gap-3 px-6 py-4 transition-colors hover:bg-primary/5 sm:grid-cols-12 sm:gap-4"
                            >
                                <div className="sm:col-span-3">
                                    <p className="text-sm font-medium text-foreground">
                                        {formatDateTime(order.createdAt)}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted">
                                        #{order.id.slice(-8)}
                                    </p>
                                    <div className="mt-2">
                                        <OrderStatusBadge status={order.status} />
                                    </div>
                                </div>

                                <div className="sm:col-span-3">
                                    <p className="text-sm text-foreground">
                                        {order.buyerName}
                                    </p>
                                </div>

                                <div className="sm:col-span-4">
                                    <ul className="space-y-1">
                                        {order.items.map((item) => (
                                            <li
                                                key={item.id}
                                                className="flex items-center justify-between gap-3 text-sm"
                                            >
                                                <Link
                                                    href={`/product/${item.productId}`}
                                                    className="truncate text-foreground/80 hover:text-primary"
                                                >
                                                    {item.title}
                                                </Link>
                                                <span className="shrink-0 text-muted">
                                                    {formatCurrency(item.amountCents)}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>

                                <div className="text-left sm:col-span-2 sm:text-right">
                                    <p className="text-sm font-semibold text-success">
                                        {formatCurrency(order.totalCents)}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {page.nextCursor ? (
                <div className="mt-6 flex justify-end">
                    <Link
                        href={`/studio/orders?cursor=${encodeURIComponent(page.nextCursor)}`}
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
