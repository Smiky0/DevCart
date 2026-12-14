import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getAdminUser: vi.fn(),
    productFindUnique: vi.fn(),
    userFindUnique: vi.fn(),
    transaction: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock("@/lib/admin/auth", () => ({ getAdminUser: mocks.getAdminUser }));

vi.mock("@/lib/prisma", () => ({
    default: {
        product: { findUnique: mocks.productFindUnique },
        user: { findUnique: mocks.userFindUnique },
        $transaction: mocks.transaction,
    },
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { moderateProduct, setUserBanned } from "@/server/actions/admin";
import { Role } from "@/lib/generated/prisma/enums";

const adminId = "admin-1";
const productId = "product-1";

function makeTransaction() {
    const productUpdate = vi.fn();
    const cartItemDeleteMany = vi.fn();
    const auditCreate = vi.fn();
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
            product: { update: productUpdate },
            cartItem: { deleteMany: cartItemDeleteMany },
            adminAuditLog: { create: auditCreate },
        }),
    );
    return { productUpdate, cartItemDeleteMany, auditCreate };
}

describe("moderateProduct", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getAdminUser.mockResolvedValue({
            id: adminId,
            name: "Admin",
            email: "admin@example.com",
        });
        mocks.productFindUnique.mockResolvedValue({
            id: productId,
            isPublished: true,
            archivedAt: null,
        });
    });

    it("rejects non-admin callers without touching products", async () => {
        mocks.getAdminUser.mockResolvedValue(null);

        const result = await moderateProduct(productId, "unpublish");

        expect(result.success).toBe(false);
        expect(mocks.productFindUnique).not.toHaveBeenCalled();
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("rejects unknown products", async () => {
        mocks.productFindUnique.mockResolvedValue(null);

        const result = await moderateProduct("missing", "unpublish");

        expect(result).toEqual({ success: false, message: "Product doesn't exist." });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("unpublishes a published product and records an audit entry", async () => {
        const { productUpdate, auditCreate } = makeTransaction();

        const result = await moderateProduct(productId, "unpublish");

        expect(result).toEqual({ success: true, message: "Product unpublished." });
        expect(productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { isPublished: false },
        });
        expect(auditCreate).toHaveBeenCalledWith({
            data: {
                adminId,
                action: "unpublish",
                targetType: "product",
                targetId: productId,
                metadata: {
                    previousPublished: true,
                    previousArchivedAt: null,
                },
            },
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith(`/product/${productId}`);
    });

    it("archives a product and clears it from carts", async () => {
        const { productUpdate, cartItemDeleteMany, auditCreate } = makeTransaction();

        const result = await moderateProduct(productId, "archive");

        expect(result.success).toBe(true);
        expect(productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { isPublished: false, archivedAt: expect.any(Date) },
        });
        expect(cartItemDeleteMany).toHaveBeenCalledWith({
            where: { productId },
        });
        expect(auditCreate).toHaveBeenCalledOnce();
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/cart");
    });

    it("restores an archived product as a draft", async () => {
        mocks.productFindUnique.mockResolvedValue({
            id: productId,
            isPublished: false,
            archivedAt: new Date("2026-01-01T00:00:00.000Z"),
        });
        const { productUpdate } = makeTransaction();

        const result = await moderateProduct(productId, "restore");

        expect(result).toEqual({
            success: true,
            message: "Product restored as a draft.",
        });
        expect(productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { archivedAt: null, isPublished: false },
        });
    });

    it("rejects repeated or invalid state transitions", async () => {
        mocks.productFindUnique.mockResolvedValue({
            id: productId,
            isPublished: false,
            archivedAt: new Date("2026-01-01T00:00:00.000Z"),
        });

        await expect(moderateProduct(productId, "unpublish")).resolves.toEqual({
            success: false,
            message: "Product is already unpublished.",
        });
        await expect(moderateProduct(productId, "archive")).resolves.toEqual({
            success: false,
            message: "Product is already archived.",
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("rejects unknown actions before lookup", async () => {
        const result = await moderateProduct(productId, "delete");

        expect(result).toEqual({
            success: false,
            message: "Unknown moderation action.",
        });
        expect(mocks.productFindUnique).not.toHaveBeenCalled();
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("reports a failed transaction without leaking the error", async () => {
        mocks.transaction.mockRejectedValue(new Error("db down"));
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

        const result = await moderateProduct(productId, "archive");

        expect(result).toEqual({
            success: false,
            message: "Moderation action failed. Please try again.",
        });
        expect(consoleError).toHaveBeenCalled();
    });
});

function makeUserTransaction() {
    const userUpdate = vi.fn();
    const sessionDeleteMany = vi.fn();
    const auditCreate = vi.fn();
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
            user: { update: userUpdate },
            session: { deleteMany: sessionDeleteMany },
            adminAuditLog: { create: auditCreate },
        }),
    );
    return { userUpdate, sessionDeleteMany, auditCreate };
}

describe("setUserBanned", () => {
    const targetId = "user-2";

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getAdminUser.mockResolvedValue({
            id: adminId,
            name: "Admin",
            email: "admin@example.com",
        });
        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            role: Role.USER,
            isAnonymous: false,
            banned: false,
        });
    });

    it("rejects non-admin callers and self-suspension", async () => {
        mocks.getAdminUser.mockResolvedValue(null);
        await expect(setUserBanned(targetId, true)).resolves.toEqual({
            success: false,
            message: "You don't have permission to moderate users.",
        });

        mocks.getAdminUser.mockResolvedValue({ id: adminId });
        await expect(setUserBanned(adminId, true)).resolves.toEqual({
            success: false,
            message: "You cannot suspend your own account.",
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("rejects missing anonymous and admin targets", async () => {
        mocks.userFindUnique.mockResolvedValue(null);
        await expect(setUserBanned(targetId, true)).resolves.toEqual({
            success: false,
            message: "User doesn't exist.",
        });

        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            role: Role.USER,
            isAnonymous: true,
            banned: false,
        });
        await expect(setUserBanned(targetId, true)).resolves.toEqual({
            success: false,
            message: "User doesn't exist.",
        });

        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            role: Role.ADMIN,
            isAnonymous: false,
            banned: false,
        });
        await expect(setUserBanned(targetId, true)).resolves.toEqual({
            success: false,
            message: "Admin accounts cannot be suspended.",
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("rejects a redundant state change", async () => {
        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            role: Role.USER,
            isAnonymous: false,
            banned: true,
        });

        await expect(setUserBanned(targetId, true)).resolves.toEqual({
            success: false,
            message: "User is already suspended.",
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("suspends the user, revokes sessions, and records the reason", async () => {
        const { userUpdate, sessionDeleteMany, auditCreate } = makeUserTransaction();

        const result = await setUserBanned(targetId, true, "  abusive behavior  ");

        expect(result).toEqual({
            success: true,
            message: "User suspended and sessions revoked.",
        });
        expect(userUpdate).toHaveBeenCalledWith({
            where: { id: targetId },
            data: { banned: true, banReason: "abusive behavior" },
        });
        expect(sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
        expect(auditCreate).toHaveBeenCalledWith({
            data: {
                adminId,
                action: "ban-user",
                targetType: "user",
                targetId,
                metadata: { reason: "abusive behavior" },
            },
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
    });

    it("reinstates a suspended user without deleting sessions", async () => {
        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            role: Role.USER,
            isAnonymous: false,
            banned: true,
        });
        const { userUpdate, sessionDeleteMany, auditCreate } = makeUserTransaction();

        const result = await setUserBanned(targetId, false);

        expect(result).toEqual({ success: true, message: "User reinstated." });
        expect(userUpdate).toHaveBeenCalledWith({
            where: { id: targetId },
            data: { banned: false, banReason: null },
        });
        expect(sessionDeleteMany).not.toHaveBeenCalled();
        expect(auditCreate).toHaveBeenCalledWith({
            data: {
                adminId,
                action: "unban-user",
                targetType: "user",
                targetId,
                metadata: { reason: null },
            },
        });
    });
});
