import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    send: vi.fn(),
}));

vi.mock("@/lib/cloudflareR2", () => ({ r2: { send: mocks.send } }));

vi.mock("@aws-sdk/client-s3", () => {
    class ListObjectsV2Command {
        public input: Record<string, unknown>;
        constructor(input: Record<string, unknown>) {
            this.input = input;
        }
    }
    return { ListObjectsV2Command };
});

import { getMaxUserStorageBytes, getUserStorageUsage } from "@/lib/upload/quota";

const userId = "user-1";

function page(
    bucket: string,
    objects: Array<{ Size?: number }>,
    extra: Record<string, unknown> = {},
) {
    return {
        Contents: objects.map((o) => ({ Bucket: bucket, ...o })),
        IsTruncated: false,
        ...extra,
    };
}

describe("getUserStorageUsage", () => {
    beforeEach(() => {
        process.env.R2_PUBLIC_BUCKET = "devcart-public";
        process.env.R2_PRIVATE_BUCKET = "devcart-private";
        mocks.send.mockReset();
    });

    it("sums object sizes across both buckets under the user's permanent prefix", async () => {
        mocks.send.mockImplementation(
            async (command: { input: Record<string, unknown> }) => {
                if (command.input.Bucket === "devcart-public") {
                    return page("devcart-public", [{ Size: 100 }, { Size: 50 }]);
                }
                return page("devcart-private", [{ Size: 25 }, { Size: undefined }]);
            },
        );

        await expect(getUserStorageUsage(userId)).resolves.toEqual({
            bytes: 175,
            complete: true,
        });

        const prefixes = mocks.send.mock.calls.map(
            ([command]) => (command as { input: { Prefix?: string } }).input.Prefix,
        );
        expect(prefixes).toEqual([`uploads/${userId}/`, `uploads/${userId}/`]);
    });

    it("paginates until the listing is complete", async () => {
        let publicPage = 0;
        mocks.send.mockImplementation(
            async (command: { input: Record<string, unknown> }) => {
                if (command.input.Bucket === "devcart-public") {
                    publicPage += 1;
                    if (publicPage === 1) {
                        return {
                            Contents: [{ Size: 100 }],
                            IsTruncated: true,
                            NextContinuationToken: "page-2",
                        };
                    }
                    return { Contents: [{ Size: 40 }], IsTruncated: false };
                }
                return { Contents: [], IsTruncated: false };
            },
        );

        await expect(getUserStorageUsage(userId)).resolves.toEqual({
            bytes: 140,
            complete: true,
        });

        const tokenCalls = mocks.send.mock.calls.filter(
            ([command]) =>
                (command as { input: { ContinuationToken?: string } }).input
                    .ContinuationToken === "page-2",
        );
        expect(tokenCalls).toHaveLength(1);
    });

    it("reports incomplete when the page cap is hit", async () => {
        mocks.send.mockResolvedValue({
            Contents: [{ Size: 10 }],
            IsTruncated: true,
            NextContinuationToken: "next",
        });

        const usage = await getUserStorageUsage(userId);

        expect(usage.complete).toBe(false);
        expect(usage.bytes).toBeGreaterThan(0);
        expect(mocks.send).toHaveBeenCalledTimes(20); // 10 pages per bucket
    });

    it("rejects when a bucket is not configured", async () => {
        delete process.env.R2_PUBLIC_BUCKET;
        delete process.env.R2_PRIVATE_BUCKET;

        await expect(getUserStorageUsage(userId)).rejects.toThrow(
            "R2 bucket is not configured",
        );
        expect(mocks.send).not.toHaveBeenCalled();
    });

    it("propagates R2 listing errors so callers can fail open", async () => {
        mocks.send.mockRejectedValue(new Error("r2 down"));

        await expect(getUserStorageUsage(userId)).rejects.toThrow("r2 down");
    });
});

describe("getMaxUserStorageBytes", () => {
    beforeEach(() => {
        delete process.env.MAX_USER_STORAGE_BYTES;
    });

    it("defaults to 2 GiB when unset", () => {
        expect(getMaxUserStorageBytes()).toBe(2 * 1024 * 1024 * 1024);
    });

    it("parses a valid byte count", () => {
        process.env.MAX_USER_STORAGE_BYTES = "1073741824";
        expect(getMaxUserStorageBytes()).toBe(1073741824);
    });

    it.each(["abc", "0", "-5", "1.5"])(
        "falls back to the default for invalid value %s",
        (value) => {
            const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
            process.env.MAX_USER_STORAGE_BYTES = value;

            expect(getMaxUserStorageBytes()).toBe(2 * 1024 * 1024 * 1024);
            expect(consoleWarn).toHaveBeenCalled();
            consoleWarn.mockRestore();
        },
    );
});
