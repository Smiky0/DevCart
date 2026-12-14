import OrderStatusBadge from "@/components/orders/OrderStatusBadge";
import { getAdminUser } from "@/lib/admin/auth";
import { getAdminOverview } from "@/lib/admin/queries";
import { formatCurrency } from "@/lib/currency";
import { formatDateTime } from "@/lib/date";
import {
    ArrowRightIcon,
    PackageIcon,
    ReceiptIcon,
    ShieldCheckIcon,
    UsersIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function AdminPage() {
    const admin = await getAdminUser();
    if (!admin) notFound();

    const overview = await getAdminOverview();

    const stats = [
        { label: "Users", value: overview.userCount.toString(), icon: UsersIcon },
        {
            label: "Products",
            value: overview.productCount.toString(),
            detail: `${overview.archivedProductCount} archived`,
            icon: PackageIcon,
        },
        {
            label: "Orders",
            value: overview.purchaseCount.toString(),
            icon: ReceiptIcon,
        },
        {
            label: "Gross revenue",
            value: formatCurrency(overview.grossRevenueCents),
            detail: `${formatCurrency(overview.refundedCents)} refunded`,
            icon: ShieldCheckIcon,
        },
    ];

    return (
        <div className="m-2 flex flex-col gap-6 py-6 animate-fade-in-up md:m-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-3xl font-bold text-foreground">Admin</h1>
                    <p className="mt-1 text-muted">Signed in as {admin.email}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Link
                        href="/admin/products"
                        className="inline-flex items-center gap-2 self-start rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-surface shadow-sm transition-all duration-200 hover:bg-primary-dark hover:shadow-md"
                    >
                        Moderate products
                        <ArrowRightIcon size={16} weight="bold" />
                    </Link>
                    <Link
                        href="/admin/users"
                        className="inline-flex items-center gap-2 self-start rounded-xl border border-border/60 bg-surface px-5 py-2.5 text-sm font-semibold text-foreground/80 shadow-sm transition-all duration-200 hover:bg-surface-alt"
                    >
                        Moderate users
                        <UsersIcon size={16} weight="bold" />
                    </Link>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {stats.map((stat) => (
                    <div
                        key={stat.label}
                        className="rounded-2xl border border-border/60 bg-surface p-6 shadow-sm"
                    >
                        <div className="mb-3 flex items-center justify-between">
                            <p className="text-sm font-semibold uppercase tracking-wide text-muted">
                                {stat.label}
                            </p>
                            <stat.icon
                                className="text-primary"
                                size={20}
                                weight="duotone"
                            />
                        </div>
                        <p className="text-3xl font-bold text-foreground">{stat.value}</p>
                        {stat.detail ? (
                            <p className="mt-1 text-xs text-muted">{stat.detail}</p>
                        ) : null}
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <section className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                    <div className="flex items-center justify-between border-b border-border/60 px-6 py-4">
                        <h2 className="text-lg font-semibold text-foreground">
                            Recent orders
                        </h2>
                        <ReceiptIcon className="text-muted" size={18} weight="duotone" />
                    </div>

                    {overview.recentPurchases.length === 0 ? (
                        <p className="px-6 py-10 text-center text-sm text-muted">
                            No orders yet.
                        </p>
                    ) : (
                        <div className="divide-y divide-border/40">
                            {overview.recentPurchases.map((purchase) => (
                                <div
                                    key={purchase.id}
                                    className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-medium text-foreground">
                                            {purchase.buyerName}{" "}
                                            <span className="font-normal text-muted">
                                                &lt;{purchase.buyerEmail}&gt;
                                            </span>
                                        </p>
                                        <p className="mt-0.5 text-xs text-muted">
                                            #{purchase.id.slice(-8)} ·{" "}
                                            {purchase.itemCount} item
                                            {purchase.itemCount === 1 ? "" : "s"} ·{" "}
                                            {formatDateTime(purchase.createdAt)}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <OrderStatusBadge status={purchase.status} />
                                        <span className="text-sm font-semibold text-foreground">
                                            {formatCurrency(purchase.totalCents)}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                    <div className="flex items-center justify-between border-b border-border/60 px-6 py-4">
                        <h2 className="text-lg font-semibold text-foreground">
                            Recent moderation
                        </h2>
                        <ShieldCheckIcon
                            className="text-muted"
                            size={18}
                            weight="duotone"
                        />
                    </div>

                    {overview.recentActions.length === 0 ? (
                        <p className="px-6 py-10 text-center text-sm text-muted">
                            No moderation actions yet.
                        </p>
                    ) : (
                        <div className="divide-y divide-border/40">
                            {overview.recentActions.map((entry) => (
                                <div key={entry.id} className="px-6 py-4">
                                    <p className="text-sm text-foreground">
                                        <span className="font-medium">
                                            {entry.adminName}
                                        </span>{" "}
                                        performed{" "}
                                        <span className="font-medium">
                                            {entry.action}
                                        </span>{" "}
                                        on {entry.targetType} #{entry.targetId.slice(-8)}
                                    </p>
                                    <p className="mt-0.5 text-xs text-muted">
                                        {formatDateTime(entry.createdAt)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
