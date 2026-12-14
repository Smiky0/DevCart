import DownloadAssetButton from "@/components/products/buttons/DownloadAssetButton";
import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { getSessionUser } from "@/lib/auth/session";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime } from "@/lib/date";
import { getBuyerOrder } from "@/lib/orders/queries";
import { purchaseGrantsAccess } from "@/lib/purchases/access";
import { getImageUrl } from "@/lib/utils";
import { ArrowLeftIcon, ReceiptIcon } from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

export default async function OrderReceiptPage({
    params,
}: {
    params: Promise<{ purchaseId: string }>;
}) {
    const user = await getSessionUser();
    const userId = user?.id;
    if (!userId) {
        redirect("/signin");
    }

    const { purchaseId } = await params;
    const order = await getBuyerOrder(userId, purchaseId);
    if (!order) {
        notFound();
    }

    const canDownload = purchaseGrantsAccess(order.status);

    return (
        <div className="py-6 animate-fade-in-up">
            <Link
                href="/orders"
                className="group mb-8 inline-flex items-center gap-2 text-sm font-medium text-foreground/80 transition-colors hover:text-primary"
            >
                <ArrowLeftIcon className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                Back to Orders
            </Link>

            <div className="mb-6 mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <ReceiptIcon size={22} weight="duotone" />
                    </div>
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight text-foreground">
                            Receipt
                        </h1>
                        <p className="mt-1 text-sm text-muted">
                            Order #{order.id.slice(-8)}
                        </p>
                    </div>
                </div>
                <OrderStatusBadge status={order.status} />
            </div>

            {!canDownload ? (
                <div className="mb-6 rounded-2xl border border-danger/20 bg-danger/5 px-6 py-4 text-sm font-medium text-danger">
                    Downloads are unavailable because this payment was refunded or is
                    under dispute.
                </div>
            ) : null}

            <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                <div className="divide-y divide-border/40">
                    {order.items.map((item) => (
                        <div
                            key={item.id}
                            className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center"
                        >
                            {item.imageKey ? (
                                <Image
                                    src={getImageUrl(item.imageKey)}
                                    alt={item.title}
                                    width={56}
                                    height={56}
                                    className="h-14 w-14 shrink-0 rounded-lg object-cover"
                                />
                            ) : null}
                            <div className="min-w-0 flex-1">
                                <Link
                                    href={`/product/${item.productId}`}
                                    className="font-medium text-foreground hover:text-primary"
                                >
                                    {item.title}
                                </Link>
                                <p className="mt-0.5 text-xs text-muted">
                                    {item.category} · Sold by {item.sellerName}
                                </p>
                            </div>
                            <span className="text-sm font-semibold text-foreground">
                                {formatCurrency(item.amountCents)}
                            </span>
                            {canDownload ? (
                                <DownloadAssetButton
                                    assetId={item.fileAssetId}
                                    fileName={item.fileAssetName}
                                />
                            ) : (
                                <span className="text-xs font-medium text-danger">
                                    Downloads unavailable
                                </span>
                            )}
                        </div>
                    ))}
                </div>

                <div className="flex items-center justify-between border-t border-border/60 bg-surface-alt/50 px-6 py-4">
                    <span className="text-sm font-semibold text-foreground">
                        Total paid
                    </span>
                    <span className="text-2xl font-bold text-foreground">
                        {formatCurrency(order.totalCents)}
                    </span>
                </div>

                {order.refundedAmountCents > 0 ? (
                    <div className="flex items-center justify-between border-t border-border/60 px-6 py-4">
                        <span className="text-sm font-semibold text-foreground">
                            Refunded
                        </span>
                        <span className="text-sm font-semibold text-danger">
                            −{formatCurrency(order.refundedAmountCents)}
                        </span>
                    </div>
                ) : null}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-border/60 bg-surface px-6 py-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Purchased
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                        {formatDateTime(order.createdAt)}
                    </p>
                </div>
                <div className="rounded-2xl border border-border/60 bg-surface px-6 py-4 shadow-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Payment
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                        {order.currency.toUpperCase()} ·{" "}
                        {order.stripeSessionId
                            ? `Ref ${order.stripeSessionId.slice(-12)}`
                            : "Processed"}
                    </p>
                </div>
            </div>
        </div>
    );
}
