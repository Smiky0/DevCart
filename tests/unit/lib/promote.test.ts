import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    send: vi.fn(),
}));

vi.mock("@/lib/cloudflareR2", () => ({ r2: { send: mocks.send } }));

vi.mock("@aws-sdk/client-s3", () => {
    class CopyObjectCommand {
        public input: Record<string, unknown>;
        constructor(input: Record<string, unknown>) {
            this.input = input;
        }
    }
    class DeleteObjectCommand {
        public input: Record<string, unknown>;
        constructor(input: Record<string, unknown>) {
            this.input = input;
        }
    }
    return { CopyObjectCommand, DeleteObjectCommand };
});

import { deleteObjectQuietly, promoteObject, tempToFinalKey } from "@/lib/upload/promote";

const userId = "user-1";
const bucket = "devcart-private";

describe("tempToFinalKey", () => {
    it("maps a temp key to the permanent namespace, keeping the object name", () => {
        expect(tempToFinalKey(`temp/${userId}/abc-123`, userId)).toBe(
            `uploads/${userId}/abc-123`,
        );
    });
});

describe("promoteObject", () => {
    beforeEach(() => {
        mocks.send.mockReset();
        mocks.send.mockResolvedValue({});
    });

    it("copies the temp object into the permanent namespace", async () => {
        await expect(
            promoteObject(bucket, `temp/${userId}/abc-123`, userId),
        ).resolves.toBe(`uploads/${userId}/abc-123`);

        expect(mocks.send).toHaveBeenCalledTimes(1);
        const command = mocks.send.mock.calls[0]?.[0] as {
            input: { Bucket?: string; CopySource?: string; Key?: string };
        };
        expect(command.input).toEqual({
            Bucket: bucket,
            CopySource: `${bucket}/temp/${userId}/abc-123`,
            Key: `uploads/${userId}/abc-123`,
        });
    });

    it("rejects another user's temp key without calling R2", async () => {
        await expect(
            promoteObject(bucket, "temp/other-user/abc-123", userId),
        ).resolves.toBeNull();
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("rejects permanent uploads/ keys without calling R2", async () => {
        await expect(
            promoteObject(bucket, `uploads/${userId}/abc-123`, userId),
        ).resolves.toBeNull();
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("rejects nested and traversal keys without calling R2", async () => {
        await expect(
            promoteObject(bucket, `temp/${userId}/nested/abc`, userId),
        ).resolves.toBeNull();
        await expect(
            promoteObject(bucket, `temp/${userId}/..`, userId),
        ).resolves.toBeNull();
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("returns null when the bucket is not configured", async () => {
        await expect(
            promoteObject(undefined, `temp/${userId}/abc-123`, userId),
        ).resolves.toBeNull();
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("returns null and logs when the copy fails", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.send.mockRejectedValue(new Error("r2 down"));

        await expect(
            promoteObject(bucket, `temp/${userId}/abc-123`, userId),
        ).resolves.toBeNull();
        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });
});

describe("deleteObjectQuietly", () => {
    beforeEach(() => {
        mocks.send.mockReset();
        mocks.send.mockResolvedValue({});
    });

    it("deletes the object", async () => {
        await deleteObjectQuietly(bucket, `temp/${userId}/abc-123`);

        const command = mocks.send.mock.calls[0]?.[0] as {
            input: { Bucket?: string; Key?: string };
        };
        expect(command.input).toEqual({
            Bucket: bucket,
            Key: `temp/${userId}/abc-123`,
        });
    });

    it("swallows errors and logs them", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.send.mockRejectedValue(new Error("r2 down"));

        await expect(
            deleteObjectQuietly(bucket, `temp/${userId}/abc-123`),
        ).resolves.toBeUndefined();
        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it("does nothing without a bucket", async () => {
        await deleteObjectQuietly(undefined, `temp/${userId}/abc-123`);
        expect(mocks.send).not.toHaveBeenCalled();
    });
});
