import prisma from "@/lib/prisma";

const MAX_MERGE_DEPTH = 5;

export async function mergeAnonymousUser(
    anonymousUserId: string,
    newUserId: string,
): Promise<void> {
    if (anonymousUserId === newUserId) return;

    const guest = await prisma.user.findUnique({
        where: { id: anonymousUserId },
        select: { id: true, isAnonymous: true, mergedIntoId: true },
    });
    if (!guest?.isAnonymous || guest.mergedIntoId) return;

    const target = await prisma.user.findUnique({
        where: { id: newUserId },
        select: { id: true, isAnonymous: true, banned: true },
    });
    if (!target || target.isAnonymous || target.banned) return;

    await prisma.$transaction(async (tx) => {
        const guestCart = await tx.cart.findUnique({
            where: { userId: guest.id },
            select: {
                id: true,
                items: { select: { productId: true } },
            },
        });
        const targetCart = await tx.cart.findUnique({
            where: { userId: target.id },
            select: { id: true },
        });

        if (guestCart) {
            if (targetCart) {
                if (guestCart.items.length > 0) {
                    await tx.cartItem.createMany({
                        data: guestCart.items.map((item) => ({
                            cartId: targetCart.id,
                            productId: item.productId,
                        })),
                        skipDuplicates: true,
                    });
                }
                await tx.cart.delete({ where: { id: guestCart.id } });
            } else {
                await tx.cart.update({
                    where: { id: guestCart.id },
                    data: { userId: target.id },
                });
            }
        }

        await tx.purchase.updateMany({
            where: { buyerId: guest.id },
            data: { buyerId: target.id },
        });
        await tx.user.update({
            where: { id: guest.id },
            data: { mergedIntoId: target.id },
        });
        await tx.session.deleteMany({ where: { userId: guest.id } });
    });
}

export async function resolveBuyerId(userId: string): Promise<string | null> {
    let currentId = userId;

    for (let depth = 0; depth < MAX_MERGE_DEPTH; depth += 1) {
        const user = await prisma.user.findUnique({
            where: { id: currentId },
            select: { id: true, mergedIntoId: true },
        });
        if (!user) return null;
        if (!user.mergedIntoId) return user.id;
        currentId = user.mergedIntoId;
    }

    return null;
}
