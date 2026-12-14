import { PurchaseStatus } from "@/lib/generated/prisma/enums";

export const ACCESS_GRANTING_PURCHASE_STATUSES: PurchaseStatus[] = [
    PurchaseStatus.PAID,
    PurchaseStatus.PARTIALLY_REFUNDED,
];

export function purchaseGrantsAccess(status: PurchaseStatus): boolean {
    return ACCESS_GRANTING_PURCHASE_STATUSES.includes(status);
}
