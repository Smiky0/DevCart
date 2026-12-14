"use server";

import { getRegisteredUser } from "@/lib/auth/session";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { createProductSlug } from "@/lib/product/slug";
import { isValidImageKey, verifyProductFile } from "@/lib/product/uploads";
import {
    firstIssueMessage,
    productImagesSchema,
    productInputSchema,
} from "@/lib/product/validation";

interface ActionResult {
    success: boolean;
    message: string;
    productId?: string;
}

async function findOwnedProduct(productId: string, userId: string) {
    const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
            id: true,
            sellerId: true,
            archivedAt: true,
            fileAsset: { select: { id: true } },
        },
    });
    if (!product) {
        return { product: null, error: "Product doesn't exist." };
    }
    if (product.sellerId !== userId) {
        return { product: null, error: "You don't own the product." };
    }
    return { product, error: null };
}

function revalidateProduct(productId: string) {
    revalidatePath("/studio");
    revalidatePath("/");
    revalidatePath(`/product/${productId}`);
}

export async function addProduct(formData: FormData): Promise<ActionResult> {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) {
        return { success: false, message: "Not authenticated." };
    }

    const parsed = productInputSchema.safeParse({
        title: String(formData.get("title") ?? ""),
        description: String(formData.get("description") ?? ""),
        price: String(formData.get("price") ?? ""),
        category: String(formData.get("category") ?? ""),
        fileName: String(formData.get("fileName") ?? ""),
        fileSize: String(formData.get("fileSize") ?? ""),
        storageKey: String(formData.get("storageKey") ?? ""),
    });
    if (!parsed.success) {
        return { success: false, message: firstIssueMessage(parsed.error) };
    }

    const { title, description, price, category, fileName, fileSize, storageKey } =
        parsed.data;

    let rawImages: unknown;
    try {
        const imagesJson = formData.get("images");
        rawImages = imagesJson ? JSON.parse(String(imagesJson)) : null;
    } catch {
        return { success: false, message: "Invalid image data." };
    }

    const parsedImages = productImagesSchema.safeParse(rawImages);
    if (
        !parsedImages.success ||
        !parsedImages.data.every((key: string) => isValidImageKey(key, userId))
    ) {
        return { success: false, message: "Invalid image data." };
    }
    const images = parsedImages.data;

    const categoryRecord = await prisma.category.findUnique({
        where: { name: category },
        select: { id: true },
    });
    if (!categoryRecord) {
        return { success: false, message: "Invalid category." };
    }

    const fileIsValid = await verifyProductFile(
        { fileName, fileSize, storageKey },
        userId,
    );
    if (!fileIsValid) {
        return { success: false, message: "Invalid product file." };
    }

    try {
        const product = await prisma.product.create({
            data: {
                sellerId: userId,
                title,
                description,
                price,
                slug: createProductSlug(title),
                categoryId: categoryRecord.id,
                images,
                isPublished: true,
                fileAsset: {
                    create: {
                        fileName,
                        fileSize,
                        storageKey,
                    },
                },
            },
        });

        revalidatePath("/studio");
        revalidatePath("/");
        return {
            success: true,
            message: "Product created successfully!",
            productId: product.id,
        };
    } catch (err) {
        console.error("Failed to create product:", err);
        return {
            success: false,
            message: "Failed to create product. Please try again.",
        };
    }
}

export async function archiveProduct(productId: string): Promise<ActionResult> {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) {
        return { success: false, message: "Not authenticated." };
    }

    try {
        const { product, error } = await findOwnedProduct(productId, userId);
        if (!product) {
            return { success: false, message: error };
        }
        if (product.archivedAt) {
            return { success: false, message: "Product is already archived." };
        }

        await prisma.$transaction([
            prisma.product.update({
                where: { id: productId },
                data: { archivedAt: new Date(), isPublished: false },
            }),
            prisma.cartItem.deleteMany({ where: { productId } }),
        ]);
    } catch (err) {
        console.error(`Failed to archive product ${productId}:`, err);
        return {
            success: false,
            message: "Unable to archive product. Please try again.",
        };
    }

    revalidateProduct(productId);
    revalidatePath("/cart");
    return {
        success: true,
        message: "Product archived. Existing buyers keep their downloads.",
    };
}

export async function restoreProduct(productId: string): Promise<ActionResult> {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) {
        return { success: false, message: "Not authenticated." };
    }

    try {
        const { product, error } = await findOwnedProduct(productId, userId);
        if (!product) {
            return { success: false, message: error };
        }
        if (!product.archivedAt) {
            return { success: false, message: "Product is not archived." };
        }

        await prisma.product.update({
            where: { id: productId },
            data: { archivedAt: null },
        });
    } catch (err) {
        console.error(`Failed to restore product ${productId}:`, err);
        return {
            success: false,
            message: "Unable to restore product. Please try again.",
        };
    }

    revalidateProduct(productId);
    return { success: true, message: "Product restored as a draft." };
}

export async function setProductPublished(
    productId: string,
    isPublished: boolean,
): Promise<ActionResult> {
    const user = await getRegisteredUser();
    const userId = user?.id;
    if (!userId) {
        return { success: false, message: "Not authenticated." };
    }

    try {
        const { product, error } = await findOwnedProduct(productId, userId);
        if (!product) {
            return { success: false, message: error };
        }
        if (product.archivedAt) {
            return {
                success: false,
                message: "Restore the product before changing its visibility.",
            };
        }
        if (isPublished && !product.fileAsset) {
            return {
                success: false,
                message: "Upload a product file before publishing.",
            };
        }

        await prisma.product.update({
            where: { id: productId },
            data: { isPublished },
        });
    } catch (err) {
        console.error(`Failed to update visibility for product ${productId}:`, err);
        return {
            success: false,
            message: "Unable to update product visibility. Please try again.",
        };
    }

    revalidateProduct(productId);
    return {
        success: true,
        message: isPublished ? "Product published." : "Product unpublished.",
    };
}
