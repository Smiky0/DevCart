import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    send: vi.fn(),
}));

vi.mock("@/lib/cloudflareR2", () => ({
    r2: { send: mocks.send },
}));

import {
    MAX_PRODUCT_FILE_SIZE,
    isValidImageKey,
    verifyProductFile,
} from "@/lib/product/uploads";
import { isOwnedStorageKey, isTempStorageKey } from "@/lib/product/storage";

const userId = "seller-1";
const storageKey = `temp/${userId}/file-1`;

function makeFile(overrides: Record<string, unknown> = {}) {
    return {
        fileName: "bundle.zip",
        fileSize: 1024,
        storageKey,
        ...overrides,
    };
}

describe("isOwnedStorageKey", () => {
    it("accepts a single object directly under the user's prefix", () => {
        expect(isOwnedStorageKey(`uploads/${userId}/file-1`, userId)).toBe(true);
    });

    it("rejects another user's prefix", () => {
        expect(isOwnedStorageKey(`uploads/seller-2/file-1`, userId)).toBe(false);
    });

    it("rejects its own prefix on a nested key", () => {
        expect(isOwnedStorageKey(`uploads/${userId}/nested/file-1`, userId)).toBe(false);
    });

    it("rejects traversal and empty keys", () => {
        expect(isOwnedStorageKey(`uploads/${userId}/..`, userId)).toBe(false);
        expect(isOwnedStorageKey(`uploads/${userId}/`, userId)).toBe(false);
    });
});

describe("isTempStorageKey", () => {
    it("accepts a single object directly under the user's temp prefix", () => {
        expect(isTempStorageKey(`temp/${userId}/file-1`, userId)).toBe(true);
    });

    it("rejects another user's temp prefix", () => {
        expect(isTempStorageKey(`temp/seller-2/file-1`, userId)).toBe(false);
    });

    it("rejects permanent keys", () => {
        expect(isTempStorageKey(`uploads/${userId}/file-1`, userId)).toBe(false);
    });

    it("rejects nested, traversal, and empty keys", () => {
        expect(isTempStorageKey(`temp/${userId}/nested/file-1`, userId)).toBe(false);
        expect(isTempStorageKey(`temp/${userId}/..`, userId)).toBe(false);
        expect(isTempStorageKey(`temp/${userId}/`, userId)).toBe(false);
    });
});

describe("verifyProductFile", () => {
    const originalBucket = process.env.R2_PRIVATE_BUCKET;

    beforeEach(() => {
        vi.clearAllMocks();
        process.env.R2_PRIVATE_BUCKET = "private-bucket";
        mocks.send.mockResolvedValue({ ContentLength: 1024 });
    });

    afterEach(() => {
        if (originalBucket === undefined) delete process.env.R2_PRIVATE_BUCKET;
        else process.env.R2_PRIVATE_BUCKET = originalBucket;
    });

    it("accepts an owned object whose remote size matches", async () => {
        await expect(verifyProductFile(makeFile(), userId)).resolves.toBe(true);
        expect(mocks.send).toHaveBeenCalledOnce();

        const command = mocks.send.mock.calls[0][0] as {
            input: { Bucket: string; Key: string };
        };
        expect(command.input).toEqual({
            Bucket: "private-bucket",
            Key: storageKey,
        });
    });

    it("rejects a storage key owned by another user without calling R2", async () => {
        await expect(
            verifyProductFile(makeFile({ storageKey: "temp/seller-2/file-1" }), userId),
        ).resolves.toBe(false);
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("rejects permanent uploads/ keys without calling R2", async () => {
        await expect(
            verifyProductFile(
                makeFile({ storageKey: `uploads/${userId}/file-1` }),
                userId,
            ),
        ).resolves.toBe(false);
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("rejects invalid and oversized file sizes without calling R2", async () => {
        const invalidSizes = [0, -1, 1.5, MAX_PRODUCT_FILE_SIZE + 1];

        for (const fileSize of invalidSizes) {
            await expect(verifyProductFile(makeFile({ fileSize }), userId)).resolves.toBe(
                false,
            );
        }
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("rejects a remote size mismatch", async () => {
        mocks.send.mockResolvedValue({ ContentLength: 2048 });

        await expect(verifyProductFile(makeFile(), userId)).resolves.toBe(false);
    });

    it("rejects a missing remote object", async () => {
        mocks.send.mockRejectedValue(new Error("not found"));

        await expect(verifyProductFile(makeFile(), userId)).resolves.toBe(false);
    });
});

describe("isValidImageKey", () => {
    it("only accepts temp object keys belonging to the current user", () => {
        expect(isValidImageKey(`temp/${userId}/cover.png`, userId)).toBe(true);
        expect(isValidImageKey(`temp/seller-2/cover.png`, userId)).toBe(false);
        expect(isValidImageKey(`uploads/${userId}/cover.png`, userId)).toBe(false);
    });
});
