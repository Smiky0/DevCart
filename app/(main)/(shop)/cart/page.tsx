import { BuyButton } from "@/components/products/buttons/BuyButton";
import { CartItemCard } from "@/components/cart/CartItemCard";
import { AnimatedCard, FadeIn, PopIn } from "@/components/motion/MotionWrappers";
import { getSessionUser } from "@/lib/auth/session";
import { getCartSnapshot } from "@/lib/cart/queries";
import { formatCurrency } from "@/lib/currency";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CaretDoubleLeftIcon, ShoppingCartIcon } from "@phosphor-icons/react/dist/ssr";

export default async function CartPage() {
    const user = await getSessionUser();
    if (!user) {
        return redirect("/signin");
    }
    const userId = user.id;

    const { lines } = await getCartSnapshot(userId);
    const purchasableLines = lines.filter((line) => !line.issue);
    const totalPrice = purchasableLines.reduce((total, line) => total + line.price, 0);

    return (
        <div className="py-6">
            <FadeIn>
                <h1 className="mb-6 text-3xl font-bold text-foreground">Your Cart</h1>
            </FadeIn>

            {purchasableLines.length > 0 ? (
                <FadeIn delay={0.1}>
                    <div className="mb-8 flex w-full flex-col items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface px-6 py-4 shadow-sm md:flex-row">
                        <div className="flex items-center gap-6 text-sm font-medium text-foreground">
                            <span className="flex items-center gap-2">
                                <PopIn delay={0.2}>
                                    <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
                                        {purchasableLines.length}
                                    </span>
                                </PopIn>
                                item(s)
                            </span>
                            <PopIn delay={0.25}>
                                <span className="text-2xl font-bold text-foreground">
                                    {formatCurrency(totalPrice)}
                                </span>
                            </PopIn>
                        </div>
                        <BuyButton price={totalPrice} />
                    </div>
                </FadeIn>
            ) : lines.length > 0 ? (
                <FadeIn delay={0.1}>
                    <div className="mb-8 rounded-2xl border border-danger/20 bg-danger/5 px-6 py-4 text-sm font-medium text-danger">
                        None of these items can be purchased. Remove the unavailable items
                        to continue.
                    </div>
                </FadeIn>
            ) : (
                <FadeIn delay={0.1}>
                    <div className="py-16 text-center">
                        <PopIn delay={0.15}>
                            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10">
                                <ShoppingCartIcon
                                    weight="duotone"
                                    size={40}
                                    className="text-primary-light"
                                />
                            </div>
                        </PopIn>
                        <p className="mb-2 text-lg text-muted">Your cart is empty</p>
                        <Link
                            href={"/"}
                            className="flex items-center justify-center gap-2 font-medium text-primary transition-colors hover:text-primary-dark"
                        >
                            <CaretDoubleLeftIcon />
                            <span className="pb-px leading-none">Browse products</span>
                        </Link>
                    </div>
                </FadeIn>
            )}

            {lines.length > 0 ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {lines.map((line, index) => (
                        <AnimatedCard key={line.id} index={index}>
                            <CartItemCard line={line} userId={userId} />
                        </AnimatedCard>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
