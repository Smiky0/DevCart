import ProductLifecycleActions from "./ProductLifecycleActions";
import Image from "next/image";
import Link from "next/link";
import { formatCurrency } from "@/lib/currency";

interface ProductCardDashboardProps {
    id: string;
    productImage?: string;
    productTitle: string;
    category: string;
    price: number;
    soldItems: number;
    totalProfit: number;
    isPublished: boolean;
    isArchived: boolean;
}

const STATUS_STYLES = {
    archived: "bg-muted/10 text-muted",
    draft: "bg-accent/10 text-accent",
    published: "bg-success/10 text-success",
};

function ProductCardDashboard({
    id,
    productImage,
    productTitle,
    category,
    price,
    soldItems,
    totalProfit,
    isPublished,
    isArchived,
}: ProductCardDashboardProps) {
    const status = isArchived
        ? { label: "Archived", style: STATUS_STYLES.archived }
        : isPublished
          ? { label: "Published", style: STATUS_STYLES.published }
          : { label: "Draft", style: STATUS_STYLES.draft };

    return (
        <div className="grid grid-cols-1 sm:grid-cols-14 gap-2 sm:gap-4 items-center px-6 py-4 hover:bg-primary/5 transition-colors duration-150">
            <Link
                href={`/product/${id}`}
                className="sm:col-span-3 flex items-center gap-3"
            >
                {productImage ? (
                    <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-surface-alt shrink-0">
                        <Image
                            src={productImage}
                            alt={productTitle}
                            width={40}
                            height={40}
                            className="w-full h-full object-cover"
                        />
                    </div>
                ) : (
                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        <span className="text-primary text-sm font-bold">
                            {productTitle.charAt(0).toUpperCase()}
                        </span>
                    </div>
                )}
                <span className="font-medium text-foreground text-sm truncate hover:text-primary transition-colors">
                    {productTitle}
                </span>
            </Link>

            <div className="sm:col-span-2">
                <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${status.style}`}
                >
                    {status.label}
                </span>
            </div>

            <div className="sm:col-span-2">
                <span className="inline-block rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-xs font-medium">
                    {category}
                </span>
            </div>

            <div className="sm:col-span-2 text-right">
                <span className="text-sm font-semibold text-foreground">
                    {formatCurrency(price)}
                </span>
            </div>

            <div className="sm:col-span-1 text-right">
                <span className="text-sm text-muted">{soldItems} sold</span>
            </div>

            <div className="sm:col-span-2 text-right">
                <span
                    className={`text-sm font-semibold ${totalProfit > 0 ? "text-success" : "text-muted"}`}
                >
                    {formatCurrency(totalProfit)}
                </span>
            </div>

            <div className="sm:col-span-2">
                <ProductLifecycleActions
                    productId={id}
                    isPublished={isPublished}
                    isArchived={isArchived}
                />
            </div>
        </div>
    );
}

export default ProductCardDashboard;
