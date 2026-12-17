"use server";

import { getRegisteredUser } from "@/lib/auth/session";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { bumpCatalogVersion } from "@/lib/cache";
import { createProductSlug } from "@/lib/product/slug";
import { isValidImageKey, verifyProductFile } from "@/lib/product/uploads";
import { deleteObjectQuietly, promoteObject } from "@/lib/upload/promote";
import { getMaxUserStorageBytes, getUserStorageUsage } from "@/lib/upload/quota";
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

interface PromotedObject {
    bucket: string | undefined;
    key: string;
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

/**
 * Authoritative quota gate at promote time. Fail open on listing errors (the
 * upload route already gated issuance); fail closed when the sum is truncated
 * because the user clearly has an excessive number of objects.
 */
async function canAllocateStorage(
    userId: string,
    additionalBytes: number,
): Promise<boolean> {
    try {
        const usage = await getUserStorageUsage(userId);
        if (!usage.complete) return false;
        return usage.bytes + additionalBytes <= getMaxUserStorageBytes();
    } catch (error) {
        console.error("Storage quota check failed; allowing product creation:", error);
        return true;
    }
}

async function rollbackPromoted(promoted: PromotedObject[]): Promise<void> {
    await Promise.all(
        promoted.map(({ bucket, key }) => deleteObjectQuietly(bucket, key)),
    );
}

function revalidateProduct(productId: string) {
    bumpCatalogVersion();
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

    if (!(await canAllocateStorage(userId, fileSize))) {
        return {
            success: false,
            message: "Storage limit reached for your account.",
        };
    }

    // Promote temp objects into the permanent namespace. Only server-derived
    // `uploads/` keys are ever written to the database.
    const fileKey = await promoteObject(
        process.env.R2_PRIVATE_BUCKET,
        storageKey,
        userId,
    );
    if (!fileKey) {
        return { success: false, message: "Invalid product file." };
    }
    const promoted: PromotedObject[] = [
        { bucket: process.env.R2_PRIVATE_BUCKET, key: fileKey },
    ];

    const finalImages: string[] = [];
    for (const key of images) {
        const finalKey = await promoteObject(process.env.R2_PUBLIC_BUCKET, key, userId);
        if (!finalKey) {
            await rollbackPromoted(promoted);
            return { success: false, message: "Invalid image data." };
        }
        promoted.push({ bucket: process.env.R2_PUBLIC_BUCKET, key: finalKey });
        finalImages.push(finalKey);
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
                images: finalImages,
                isPublished: true,
                fileAsset: {
                    create: {
                        fileName,
                        fileSize,
                        storageKey: fileKey,
                    },
                },
            },
        });

        // Best-effort temp cleanup; the bucket lifecycle rule sweeps anything
        // left behind by a failed or abandoned attempt.
        await deleteObjectQuietly(process.env.R2_PRIVATE_BUCKET, storageKey);
        await Promise.all(
            images.map((key) => deleteObjectQuietly(process.env.R2_PUBLIC_BUCKET, key)),
        );

        bumpCatalogVersion();
        revalidatePath("/studio");
        revalidatePath("/");
        return {
            success: true,
            message: "Product created successfully!",
            productId: product.id,
        };
    } catch (err) {
        console.error("Failed to create product:", err);
        // Keep temp objects so the seller can retry; drop promoted copies.
        await rollbackPromoted(promoted);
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
