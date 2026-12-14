import Link from "next/link";
import Image from "next/image";
import RemoveFromCartButton from "@/components/products/buttons/RemoveFromCartButton";
import { CART_ISSUE_MESSAGES } from "@/lib/cart/rules";
import type { CartLine } from "@/lib/cart/types";
import { formatCurrency } from "@/lib/currency";
import { getImageUrl } from "@/lib/utils";

interface CartItemCardProps {
    line: CartLine;
    userId: string;
}

export function CartItemCard({ line, userId }: CartItemCardProps) {
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
            <Link href={`/product/${line.productId}`} className="flex flex-1 gap-4 p-4">
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-background">
                    {line.imageKey ? (
                        <Image
                            src={getImageUrl(line.imageKey)}
                            alt={line.title}
                            fill
                            sizes="96px"
                            className="object-cover"
                        />
                    ) : null}
                </div>
                <div className="min-w-0 flex-1">
                    <span className="text-xs font-medium uppercase tracking-wide text-muted">
                        {line.category}
                    </span>
                    <h3
                        className="mt-1 line-clamp-2 text-lg font-semibold text-foreground/80"
                        title={line.title}
                    >
                        {line.title}
                    </h3>
                    <span className="mt-2 block text-xl font-medium text-foreground">
                        {formatCurrency(line.price)}
                    </span>
                    {line.issue ? (
                        <p className="mt-2 text-xs font-medium text-danger">
                            {CART_ISSUE_MESSAGES[line.issue]}
                        </p>
                    ) : null}
                </div>
            </Link>
            <div className="border-t border-border/60 px-4 py-3">
                <RemoveFromCartButton userId={userId} cartItemId={line.id} />
            </div>
        </div>
    );
}
