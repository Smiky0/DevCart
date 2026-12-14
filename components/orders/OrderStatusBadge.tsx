import { PurchaseStatus } from "@/lib/generated/prisma/enums";

const STATUS_STYLES: Record<PurchaseStatus, { label: string; className: string }> = {
    [PurchaseStatus.PAID]: {
        label: "Paid",
        className: "bg-success/10 text-success",
    },
    [PurchaseStatus.PARTIALLY_REFUNDED]: {
        label: "Partially refunded",
        className: "bg-amber-500/10 text-amber-600",
    },
    [PurchaseStatus.REFUNDED]: {
        label: "Refunded",
        className: "bg-danger/10 text-danger",
    },
    [PurchaseStatus.DISPUTED]: {
        label: "Payment disputed",
        className: "bg-danger/10 text-danger",
    },
};

export default function OrderStatusBadge({ status }: { status: PurchaseStatus }) {
    const { label, className } = STATUS_STYLES[status];

    return (
        <span
            className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${className}`}
        >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {label}
        </span>
    );
}
