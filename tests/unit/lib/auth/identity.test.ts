import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    userFindUnique: vi.fn(),
    transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        user: { findUnique: mocks.userFindUnique },
        $transaction: mocks.transaction,
    },
}));

import { mergeAnonymousUser, resolveBuyerId } from "@/lib/auth/identity";

const guestId = "guest-1";
const targetId = "user-1";

function makeTransaction() {
    const cartFindUnique = vi.fn();
    const cartItemCreateMany = vi.fn();
    const cartDelete = vi.fn();
    const cartUpdate = vi.fn();
    const purchaseUpdateMany = vi.fn();
    const userUpdate = vi.fn();
    const sessionDeleteMany = vi.fn();

    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
            cart: {
                findUnique: cartFindUnique,
                delete: cartDelete,
                update: cartUpdate,
            },
            cartItem: { createMany: cartItemCreateMany },
            purchase: { updateMany: purchaseUpdateMany },
            user: { update: userUpdate },
            session: { deleteMany: sessionDeleteMany },
        }),
    );

    return {
        cartFindUnique,
        cartItemCreateMany,
        cartDelete,
        cartUpdate,
        purchaseUpdateMany,
        userUpdate,
        sessionDeleteMany,
    };
}

function mockUsers(
    guest: Record<string, unknown> | null,
    target: Record<string, unknown> | null,
) {
    mocks.userFindUnique.mockResolvedValueOnce(guest).mockResolvedValueOnce(target);
}

describe("mergeAnonymousUser", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("ignores non-anonymous or already-merged users", async () => {
        mocks.userFindUnique.mockResolvedValueOnce({
            id: guestId,
            isAnonymous: false,
            mergedIntoId: null,
        });

        await mergeAnonymousUser(guestId, targetId);

        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("ignores a merged tombstone", async () => {
        mocks.userFindUnique.mockResolvedValueOnce({
            id: guestId,
            isAnonymous: true,
            mergedIntoId: targetId,
        });

        await mergeAnonymousUser(guestId, targetId);

        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("ignores missing, anonymous, or banned targets", async () => {
        mockUsers(
            { id: guestId, isAnonymous: true, mergedIntoId: null },
            { id: targetId, isAnonymous: true, banned: false },
        );

        await mergeAnonymousUser(guestId, targetId);

        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("moves guest cart items into an existing target cart", async () => {
        mockUsers(
            { id: guestId, isAnonymous: true, mergedIntoId: null },
            { id: targetId, isAnonymous: false, banned: false },
        );
        const tx = makeTransaction();
        tx.cartFindUnique
            .mockResolvedValueOnce({
                id: "guest-cart",
                items: [{ productId: "product-1" }, { productId: "product-2" }],
            })
            .mockResolvedValueOnce({ id: "target-cart" });

        await mergeAnonymousUser(guestId, targetId);

        expect(tx.cartItemCreateMany).toHaveBeenCalledWith({
            data: [
                { cartId: "target-cart", productId: "product-1" },
                { cartId: "target-cart", productId: "product-2" },
            ],
            skipDuplicates: true,
        });
        expect(tx.cartDelete).toHaveBeenCalledWith({ where: { id: "guest-cart" } });
        expect(tx.cartUpdate).not.toHaveBeenCalled();
        expect(tx.purchaseUpdateMany).toHaveBeenCalledWith({
            where: { buyerId: guestId },
            data: { buyerId: targetId },
        });
        expect(tx.userUpdate).toHaveBeenCalledWith({
            where: { id: guestId },
            data: { mergedIntoId: targetId },
        });
        expect(tx.sessionDeleteMany).toHaveBeenCalledWith({
            where: { userId: guestId },
        });
    });

    it("reassigns the guest cart when the target has none", async () => {
        mockUsers(
            { id: guestId, isAnonymous: true, mergedIntoId: null },
            { id: targetId, isAnonymous: false, banned: false },
        );
        const tx = makeTransaction();
        tx.cartFindUnique
            .mockResolvedValueOnce({ id: "guest-cart", items: [] })
            .mockResolvedValueOnce(null);

        await mergeAnonymousUser(guestId, targetId);

        expect(tx.cartUpdate).toHaveBeenCalledWith({
            where: { id: "guest-cart" },
            data: { userId: targetId },
        });
        expect(tx.cartDelete).not.toHaveBeenCalled();
        expect(tx.cartItemCreateMany).not.toHaveBeenCalled();
    });

    it("does nothing when the guest has no cart", async () => {
        mockUsers(
            { id: guestId, isAnonymous: true, mergedIntoId: null },
            { id: targetId, isAnonymous: false, banned: false },
        );
        const tx = makeTransaction();
        tx.cartFindUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ id: "target-cart" });

        await mergeAnonymousUser(guestId, targetId);

        expect(tx.cartDelete).not.toHaveBeenCalled();
        expect(tx.cartUpdate).not.toHaveBeenCalled();
        expect(tx.purchaseUpdateMany).toHaveBeenCalled();
    });
});

describe("resolveBuyerId", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns the registered user at the end of the merge chain", async () => {
        mocks.userFindUnique
            .mockResolvedValueOnce({ id: guestId, mergedIntoId: "guest-2" })
            .mockResolvedValueOnce({ id: "guest-2", mergedIntoId: targetId })
            .mockResolvedValueOnce({ id: targetId, mergedIntoId: null });

        await expect(resolveBuyerId(guestId)).resolves.toBe(targetId);
    });

    it("returns a user without a merge target", async () => {
        mocks.userFindUnique.mockResolvedValueOnce({
            id: targetId,
            mergedIntoId: null,
        });

        await expect(resolveBuyerId(targetId)).resolves.toBe(targetId);
    });

    it("returns null for missing users or chains that are too deep", async () => {
        mocks.userFindUnique.mockResolvedValueOnce(null);
        await expect(resolveBuyerId("missing")).resolves.toBeNull();

        mocks.userFindUnique.mockResolvedValue({
            id: guestId,
            mergedIntoId: "next",
        });
        await expect(resolveBuyerId(guestId)).resolves.toBeNull();
        expect(mocks.userFindUnique).toHaveBeenCalledTimes(6);
    });
});
