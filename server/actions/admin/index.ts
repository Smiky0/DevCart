"use server";

import { getAdminUser } from "@/lib/admin/auth";
import { Role } from "@/lib/generated/prisma/enums";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export type AdminProductAction = "unpublish" | "archive" | "restore";

const ADMIN_PRODUCT_ACTIONS: readonly AdminProductAction[] = [
    "unpublish",
    "archive",
    "restore",
];

function isAdminProductAction(action: string): action is AdminProductAction {
    return ADMIN_PRODUCT_ACTIONS.includes(action as AdminProductAction);
}

interface ActionResult {
    success: boolean;
    message: string;
}

const ACTION_PERMISSION_ERROR = "You don't have permission to moderate products.";

export async function moderateProduct(
    productId: string,
    action: string,
): Promise<ActionResult> {
    const admin = await getAdminUser();
    if (!admin) {
        return { success: false, message: ACTION_PERMISSION_ERROR };
    }

    if (!isAdminProductAction(action)) {
        return { success: false, message: "Unknown moderation action." };
    }

    const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
            id: true,
            isPublished: true,
            archivedAt: true,
        },
    });

    if (!product) {
        return { success: false, message: "Product doesn't exist." };
    }

    if (action === "unpublish" && !product.isPublished) {
        return { success: false, message: "Product is already unpublished." };
    }
    if (action === "archive" && product.archivedAt) {
        return { success: false, message: "Product is already archived." };
    }
    if (action === "restore" && !product.archivedAt) {
        return { success: false, message: "Product is not archived." };
    }

    try {
        await prisma.$transaction(async (tx) => {
            if (action === "unpublish") {
                await tx.product.update({
                    where: { id: productId },
                    data: { isPublished: false },
                });
            } else if (action === "archive") {
                await tx.product.update({
                    where: { id: productId },
                    data: { isPublished: false, archivedAt: new Date() },
                });
                await tx.cartItem.deleteMany({ where: { productId } });
            } else {
                await tx.product.update({
                    where: { id: productId },
                    data: { archivedAt: null, isPublished: false },
                });
            }

            await tx.adminAuditLog.create({
                data: {
                    adminId: admin.id,
                    action,
                    targetType: "product",
                    targetId: productId,
                    metadata: {
                        previousPublished: product.isPublished,
                        previousArchivedAt: product.archivedAt?.toISOString() ?? null,
                    },
                },
            });
        });
    } catch (error) {
        console.error(`Admin moderation failed for product ${productId}:`, error);
        return { success: false, message: "Moderation action failed. Please try again." };
    }

    revalidatePath("/admin");
    revalidatePath("/admin/products");
    revalidatePath("/studio");
    revalidatePath("/");
    revalidatePath("/cart");
    revalidatePath(`/product/${productId}`);

    const messages: Record<AdminProductAction, string> = {
        unpublish: "Product unpublished.",
        archive: "Product archived. Existing buyers keep their downloads.",
        restore: "Product restored as a draft.",
    };

    return { success: true, message: messages[action] };
}

export async function setUserBanned(
    userId: string,
    banned: boolean,
    reason?: string,
): Promise<ActionResult> {
    const admin = await getAdminUser();
    if (!admin) {
        return {
            success: false,
            message: "You don't have permission to moderate users.",
        };
    }
    if (admin.id === userId) {
        return { success: false, message: "You cannot suspend your own account." };
    }

    const banReason = reason?.trim().slice(0, 500) || null;

    const target = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, isAnonymous: true, banned: true },
    });
    if (!target || target.isAnonymous) {
        return { success: false, message: "User doesn't exist." };
    }
    if (target.role === Role.ADMIN) {
        return { success: false, message: "Admin accounts cannot be suspended." };
    }
    if (target.banned === banned) {
        return {
            success: false,
            message: banned ? "User is already suspended." : "User is not suspended.",
        };
    }

    try {
        await prisma.$transaction(async (tx) => {
            await tx.user.update({
                where: { id: userId },
                data: {
                    banned,
                    banReason: banned ? banReason : null,
                },
            });
            if (banned) {
                await tx.session.deleteMany({ where: { userId } });
            }
            await tx.adminAuditLog.create({
                data: {
                    adminId: admin.id,
                    action: banned ? "ban-user" : "unban-user",
                    targetType: "user",
                    targetId: userId,
                    metadata: { reason: banReason },
                },
            });
        });
    } catch (error) {
        console.error(`Admin user moderation failed for ${userId}:`, error);
        return { success: false, message: "Moderation action failed. Please try again." };
    }

    revalidatePath("/admin");
    revalidatePath("/admin/users");
    return {
        success: true,
        message: banned ? "User suspended and sessions revoked." : "User reinstated.",
    };
}
