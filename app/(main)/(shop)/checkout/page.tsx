import { getSessionUser } from "@/lib/auth/session";
import { getCartSnapshot } from "@/lib/cart/queries";
import { formatCurrency } from "@/lib/currency";
import { getImageUrl } from "@/lib/utils";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";

export default async function CheckoutPage() {
    const user = await getSessionUser();
    if (!user) {
        return redirect("/signin");
    }

    const { lines } = await getCartSnapshot(user.id);
    const items = lines.filter((line) => !line.issue);

    if (items.length === 0) {
        return redirect("/cart");
    }

    const totalPrice = items.reduce((sum, line) => sum + line.price, 0);

    return (
        <div className="py-6 animate-fade-in-up">
            <h1 className="text-3xl font-bold text-foreground mb-8">Checkout</h1>
            <div className="flex flex-col lg:flex-row gap-6">
                <div className="flex-1 bg-surface border border-border/60 rounded-2xl p-8 shadow-sm">
                    <h2 className="text-lg font-semibold text-foreground mb-6">
                        Order Summary
                    </h2>
                    <div className="space-y-4">
                        {items.map((item) => (
                            <div
                                key={item.id}
                                className="flex items-center gap-4 p-3 rounded-xl bg-background/50"
                            >
                                {item.imageKey && (
                                    <Image
                                        src={getImageUrl(item.imageKey)}
                                        alt={item.title}
                                        width={56}
                                        height={56}
                                        className="w-14 h-14 object-cover rounded-lg"
                                    />
                                )}
                                <div className="flex-1 min-w-0">
                                    <p className="font-medium text-foreground truncate">
                                        {item.title}
                                    </p>
                                    <p className="text-xs text-muted capitalize">
                                        {item.category}
                                    </p>
                                </div>
                                <span className="font-semibold text-foreground">
                                    {formatCurrency(item.price)}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="w-full lg:w-80 bg-surface border border-border/60 rounded-2xl p-8 shadow-sm h-fit">
                    <h2 className="text-lg font-semibold text-foreground mb-4">
                        Payment
                    </h2>
                    <div className="space-y-3 mb-6">
                        <div className="flex justify-between text-sm text-muted">
                            <span>Items ({items.length})</span>
                            <span>{formatCurrency(totalPrice)}</span>
                        </div>
                        <div className="border-t border-border/60 pt-3 flex justify-between font-bold text-foreground">
                            <span>Total</span>
                            <span>{formatCurrency(totalPrice)}</span>
                        </div>
                    </div>
                    <CheckoutButton />
                    <Link
                        href="/cart"
                        className="block text-center text-sm text-muted hover:text-foreground mt-3 transition-colors"
                    >
                        Return to cart
                    </Link>
                </div>
            </div>
        </div>
    );
}

function CheckoutButton() {
    return (
        <form action="/api/checkout" method="POST">
            <button
                type="submit"
                className="w-full rounded-xl bg-primary/90 hover:bg-primary px-6 py-3 font-bold text-sm text-surface cursor-pointer transition-colors duration-200 shadow-sm hover:shadow-md"
            >
                Proceed to Payment
            </button>
        </form>
    );
}
