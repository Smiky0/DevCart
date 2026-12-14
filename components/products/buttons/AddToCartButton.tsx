"use client";

import { addToCart } from "@/server/actions/cart";
import { ShoppingCartSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { toast } from "sonner";

function AddToCartButton({ productId }: { productId: string }) {
    const [loading, setLoading] = useState<boolean>(false);
    const [productAdded, setProductAdded] = useState<boolean>(false);
    const router = useRouter();

    const handleOnClick = async (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();

        setLoading(true);
        try {
            const result = await addToCart(productId);

            switch (result.status) {
                case "added":
                    setProductAdded(true);
                    toast.success(result.message);
                    router.refresh();
                    break;
                case "exist":
                    setProductAdded(true);
                    toast.info(result.message);
                    break;
                case "unauthenticated":
                    router.push("/signin");
                    break;
                case "owned":
                    toast.info(result.message);
                    break;
                default:
                    toast.error(result.message);
            }
        } catch {
            toast.error("Unable to add item to your cart.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div>
            <button
                onClick={handleOnClick}
                disabled={productAdded || loading}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-3 text-sm font-semibold text-white shadow-md shadow-primary/30 transition-all duration-200 hover:bg-primary-dark hover:shadow-lg hover:shadow-primary/40 active:scale-95 disabled:pointer-events-none disabled:opacity-60"
            >
                <ShoppingCartSimpleIcon className="h-4 w-4" weight="duotone" />
                {productAdded ? "In Cart" : "Add to Cart"}
            </button>
        </div>
    );
}

export default AddToCartButton;
