import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getRegisteredUser: vi.fn(),
    productFindUnique: vi.fn(),
    productCreate: vi.fn(),
    productUpdate: vi.fn(),
    categoryFindUnique: vi.fn(),
    verifyProductFile: vi.fn(),
    cartItemDeleteMany: vi.fn(),
    transaction: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
    getRegisteredUser: mocks.getRegisteredUser,
}));

vi.mock("@/lib/prisma", () => ({
    default: {
        product: {
            findUnique: mocks.productFindUnique,
            create: mocks.productCreate,
            update: mocks.productUpdate,
        },
        category: { findUnique: mocks.categoryFindUnique },
        cartItem: { deleteMany: mocks.cartItemDeleteMany },
        $transaction: mocks.transaction,
    },
}));

vi.mock("@/lib/product/uploads", () => ({
    isValidImageKey: (key: string, ownerId: string) =>
        key.startsWith(`uploads/${ownerId}/`),
    verifyProductFile: mocks.verifyProductFile,
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import {
    addProduct,
    archiveProduct,
    restoreProduct,
    setProductPublished,
} from "@/server/actions/product";

const userId = "seller-1";
const productId = "product-1";

function makeFormData(overrides: Record<string, string | null> = {}) {
    const fd = new FormData();
    const base: Record<string, string | null> = {
        title: "UI Kit",
        description: "A nice kit",
        price: "19.99",
        category: "UI Kits",
        images: JSON.stringify([`uploads/${userId}/img-1`]),
        fileName: "bundle.zip",
        fileSize: "1048576",
        storageKey: `uploads/${userId}/file-1`,
        ...overrides,
    };
    for (const [key, value] of Object.entries(base)) {
        if (value !== null) fd.set(key, value);
    }
    return fd;
}

function ownedProduct(overrides: Record<string, unknown> = {}) {
    return {
        id: productId,
        sellerId: userId,
        archivedAt: null,
        fileAsset: { id: "asset-1" },
        ...overrides,
    };
}

describe("addProduct", () => {
    beforeEach(() => {
        mocks.getRegisteredUser.mockResolvedValue({ id: userId });
        mocks.productCreate.mockResolvedValue({ id: productId });
        mocks.categoryFindUnique.mockResolvedValue({ id: "category-1" });
        mocks.verifyProductFile.mockResolvedValue(true);
    });

    it("rejects unauthenticated users", async () => {
        mocks.getRegisteredUser.mockResolvedValue(null);

        const result = await addProduct(makeFormData());

        expect(result).toEqual({ success: false, message: "Not authenticated." });
        expect(mocks.productCreate).not.toHaveBeenCalled();
    });

    it("requires the core fields", async () => {
        const result = await addProduct(makeFormData({ title: "  " }));

        expect(result.message).toBe("All fields are required.");
        expect(mocks.productCreate).not.toHaveBeenCalled();
    });

    it.each([
        ["abc", "Price must be a positive number."],
        ["0", "Price must be a positive number."],
        ["-5", "Price must be a positive number."],
        ["1000000", "Price is too high."],
    ])("rejects price %s", async (price, message) => {
        const result = await addProduct(makeFormData({ price }));

        expect(result.message).toBe(message);
    });

    it("rejects malformed image JSON", async () => {
        const result = await addProduct(makeFormData({ images: "{not-json" }));

        expect(result.message).toBe("Invalid image data.");
    });

    it("rejects images that belong to another user", async () => {
        const result = await addProduct(
            makeFormData({ images: JSON.stringify(["uploads/other/img-1"]) }),
        );

        expect(result.message).toBe("Invalid image data.");
    });

    it("rejects more than five images", async () => {
        const images = Array.from({ length: 6 }, (_, i) => `uploads/${userId}/img-${i}`);

        const result = await addProduct(makeFormData({ images: JSON.stringify(images) }));

        expect(result.message).toBe("Invalid image data.");
    });

    it("requires a product file", async () => {
        const result = await addProduct(
            makeFormData({ fileName: null, fileSize: null, storageKey: null }),
        );

        expect(result.message).toBe("A product file is required.");
    });

    it.each(["0", "-1", "1.5", String(150 * 1024 * 1024 + 1)])(
        "rejects invalid file size %s",
        async (fileSize) => {
            const result = await addProduct(makeFormData({ fileSize }));

            expect(result.message).toBe("Invalid product file.");
        },
    );

    it("rejects a storage key that belongs to another user", async () => {
        mocks.verifyProductFile.mockResolvedValue(false);

        const result = await addProduct(
            makeFormData({ storageKey: "uploads/other/file-1" }),
        );

        expect(result.message).toBe("Invalid product file.");
    });

    it("rejects categories that are not configured", async () => {
        mocks.categoryFindUnique.mockResolvedValue(null);

        const result = await addProduct(makeFormData({ category: "Unknown" }));

        expect(result.message).toBe("Invalid category.");
        expect(mocks.productCreate).not.toHaveBeenCalled();
    });

    it("rejects files that were not uploaded to the private bucket", async () => {
        mocks.verifyProductFile.mockResolvedValue(false);

        const result = await addProduct(makeFormData());

        expect(result.message).toBe("Invalid product file.");
        expect(mocks.productCreate).not.toHaveBeenCalled();
    });

    it("creates a published product with its file asset", async () => {
        const result = await addProduct(makeFormData());

        expect(mocks.productCreate).toHaveBeenCalledWith({
            data: {
                sellerId: userId,
                title: "UI Kit",
                description: "A nice kit",
                price: 1999,
                slug: expect.stringMatching(/^ui-kit-[0-9a-f]{8}$/),
                categoryId: "category-1",
                images: [`uploads/${userId}/img-1`],
                isPublished: true,
                fileAsset: {
                    create: {
                        fileName: "bundle.zip",
                        fileSize: 1048576,
                        storageKey: `uploads/${userId}/file-1`,
                    },
                },
            },
        });
        expect(result).toEqual({
            success: true,
            message: "Product created successfully!",
            productId,
        });
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/studio");
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
    });

    it("returns failure when prisma rejects", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.productCreate.mockRejectedValue(new Error("db down"));

        const result = await addProduct(makeFormData());

        expect(result.success).toBe(false);
        expect(result.message).toContain("Failed to create product");
        expect(consoleError).toHaveBeenCalled();
    });
});

describe("archiveProduct", () => {
    beforeEach(() => {
        mocks.getRegisteredUser.mockResolvedValue({ id: userId });
        mocks.productFindUnique.mockResolvedValue(ownedProduct());
        mocks.transaction.mockResolvedValue([]);
        mocks.productUpdate.mockReturnValue("tx:product");
        mocks.cartItemDeleteMany.mockReturnValue("tx:cart");
    });

    it("rejects unauthenticated users", async () => {
        mocks.getRegisteredUser.mockResolvedValue(null);

        const result = await archiveProduct(productId);

        expect(result).toEqual({ success: false, message: "Not authenticated." });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("reports a missing product", async () => {
        mocks.productFindUnique.mockResolvedValue(null);

        const result = await archiveProduct(productId);

        expect(result).toEqual({
            success: false,
            message: "Product doesn't exist.",
        });
    });

    it("refuses to archive someone else's product", async () => {
        mocks.productFindUnique.mockResolvedValue(ownedProduct({ sellerId: "other" }));

        const result = await archiveProduct(productId);

        expect(result).toEqual({
            success: false,
            message: "You don't own the product.",
        });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("refuses to archive twice", async () => {
        mocks.productFindUnique.mockResolvedValue(
            ownedProduct({ archivedAt: new Date() }),
        );

        const result = await archiveProduct(productId);

        expect(result.message).toBe("Product is already archived.");
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it("unpublishes, stamps archivedAt, and clears cart lines", async () => {
        const result = await archiveProduct(productId);

        expect(mocks.productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { archivedAt: expect.any(Date), isPublished: false },
        });
        expect(mocks.cartItemDeleteMany).toHaveBeenCalledWith({ where: { productId } });
        expect(mocks.transaction).toHaveBeenCalledWith(["tx:product", "tx:cart"]);
        expect(mocks.revalidatePath).toHaveBeenCalledWith(`/product/${productId}`);
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/cart");
        expect(result.success).toBe(true);
        expect(result.message).toContain("Existing buyers keep their downloads.");
    });

    it("returns failure when the transaction fails", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.transaction.mockRejectedValue(new Error("db down"));

        const result = await archiveProduct(productId);

        expect(result.success).toBe(false);
        expect(result.message).toBe("Unable to archive product. Please try again.");
        expect(consoleError).toHaveBeenCalled();
    });
});

describe("restoreProduct", () => {
    beforeEach(() => {
        mocks.getRegisteredUser.mockResolvedValue({ id: userId });
        mocks.productUpdate.mockResolvedValue({ id: productId });
    });

    it("refuses to restore a product that is not archived", async () => {
        mocks.productFindUnique.mockResolvedValue(ownedProduct());

        const result = await restoreProduct(productId);

        expect(result.message).toBe("Product is not archived.");
        expect(mocks.productUpdate).not.toHaveBeenCalled();
    });

    it("clears archivedAt and stays unpublished", async () => {
        mocks.productFindUnique.mockResolvedValue(
            ownedProduct({ archivedAt: new Date() }),
        );

        const result = await restoreProduct(productId);

        expect(mocks.productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { archivedAt: null },
        });
        expect(result).toEqual({
            success: true,
            message: "Product restored as a draft.",
        });
    });
});

describe("setProductPublished", () => {
    beforeEach(() => {
        mocks.getRegisteredUser.mockResolvedValue({ id: userId });
        mocks.productUpdate.mockResolvedValue({ id: productId });
    });

    it("rejects archived products", async () => {
        mocks.productFindUnique.mockResolvedValue(
            ownedProduct({ archivedAt: new Date() }),
        );

        const result = await setProductPublished(productId, true);

        expect(result.message).toBe(
            "Restore the product before changing its visibility.",
        );
        expect(mocks.productUpdate).not.toHaveBeenCalled();
    });

    it("refuses to publish without a file", async () => {
        mocks.productFindUnique.mockResolvedValue(ownedProduct({ fileAsset: null }));

        const result = await setProductPublished(productId, true);

        expect(result.message).toBe("Upload a product file before publishing.");
        expect(mocks.productUpdate).not.toHaveBeenCalled();
    });

    it("publishes a product that has a file", async () => {
        mocks.productFindUnique.mockResolvedValue(ownedProduct());

        const result = await setProductPublished(productId, true);

        expect(mocks.productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { isPublished: true },
        });
        expect(result.message).toBe("Product published.");
    });

    it("unpublishes without requiring a file", async () => {
        mocks.productFindUnique.mockResolvedValue(ownedProduct({ fileAsset: null }));

        const result = await setProductPublished(productId, false);

        expect(mocks.productUpdate).toHaveBeenCalledWith({
            where: { id: productId },
            data: { isPublished: false },
        });
        expect(result.message).toBe("Product unpublished.");
    });
});
