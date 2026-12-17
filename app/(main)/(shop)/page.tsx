import { getSessionUser } from "@/lib/auth/session";
import { getImageUrl } from "@/lib/utils";
import { listCategories, listProducts } from "@/lib/products";
import ProductCard from "@/components/products/ProductCard";
import LoadMoreProducts from "@/components/shop/LoadMoreProducts";
import ShopFilters from "@/components/shop/ShopFilters";
import LandingHero from "@/components/shop/LandingHero";
import { AnimatedCard, FadeIn } from "@/components/motion/MotionWrappers";

export default async function MainPage({
    searchParams,
}: {
    searchParams: Promise<{ q?: string; category?: string }>;
}) {
    const { q, category } = await searchParams;

    const [allCategories, user, page] = await Promise.all([
        listCategories(),
        getSessionUser(),
        listProducts({ category, q }),
    ]);

    return (
        <>
            <LandingHero />

            <div className="py-6" id="products-section">
                <FadeIn delay={0.1} className="mt-20">
                    <ShopFilters categories={allCategories} />
                </FadeIn>

                {page.items.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {page.items.map((product, index) => (
                            <AnimatedCard key={product.id} index={index}>
                                <ProductCard
                                    id={product.id}
                                    slug={product.slug}
                                    title={product.title}
                                    category={product.category}
                                    price={product.price}
                                    imageUrl={getImageUrl(product.images[0])}
                                    addItem={true}
                                    userId={user?.id}
                                />
                            </AnimatedCard>
                        ))}
                    </div>
                ) : (
                    <FadeIn delay={0.15}>
                        <div className="text-center py-16">
                            <p className="text-lg text-muted">No products found</p>
                            <p className="text-sm text-muted mt-1">
                                Change your search or filters.
                            </p>
                        </div>
                    </FadeIn>
                )}

                {page.items.length > 0 && (
                    <LoadMoreProducts
                        initialCursor={page.nextCursor}
                        category={category}
                        q={q}
                        userId={user?.id}
                    />
                )}
            </div>
        </>
    );
}
