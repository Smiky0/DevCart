import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getRegisteredUser: vi.fn(),
    uploadLimit: vi.fn(),
    getSignedUrl: vi.fn(),
    putCommands: [] as Record<string, unknown>[],
    getUserStorageUsage: vi.fn(),
    getMaxUserStorageBytes: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
    getRegisteredUser: mocks.getRegisteredUser,
}));

vi.mock("@/lib/ratelimit", () => ({
    uploadRatelimit: { limit: mocks.uploadLimit },
}));

vi.mock("@/lib/cloudflareR2", () => ({ r2: { send: vi.fn() } }));

vi.mock("@/lib/upload/quota", () => ({
    getUserStorageUsage: mocks.getUserStorageUsage,
    getMaxUserStorageBytes: mocks.getMaxUserStorageBytes,
}));

vi.mock("@aws-sdk/client-s3", () => ({
    PutObjectCommand: class {
        constructor(input: Record<string, unknown>) {
            mocks.putCommands.push(input);
        }
    },
}));

vi.mock("@aws-sdk/s3-request-presigner", () => ({
    getSignedUrl: mocks.getSignedUrl,
}));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/upload/route";

const userId = "user-1";
const session = { id: userId };

function makeRequest(body: unknown) {
    return new NextRequest("http://localhost:3000/api/upload", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
    });
}

describe("POST /api/upload", () => {
    const originalPublic = process.env.R2_PUBLIC_BUCKET;
    const originalPrivate = process.env.R2_PRIVATE_BUCKET;

    beforeEach(() => {
        process.env.R2_PUBLIC_BUCKET = "devcart-public";
        process.env.R2_PRIVATE_BUCKET = "devcart-private";
        mocks.putCommands.length = 0;
        mocks.getRegisteredUser.mockResolvedValue(session);
        mocks.uploadLimit.mockResolvedValue({ success: true });
        mocks.getSignedUrl.mockResolvedValue("https://signed.example.com/upload");
        mocks.getUserStorageUsage.mockResolvedValue({ bytes: 0, complete: true });
        mocks.getMaxUserStorageBytes.mockReturnValue(2 * 1024 * 1024 * 1024);
    });

    afterEach(() => {
        if (originalPublic === undefined) delete process.env.R2_PUBLIC_BUCKET;
        else process.env.R2_PUBLIC_BUCKET = originalPublic;
        if (originalPrivate === undefined) delete process.env.R2_PRIVATE_BUCKET;
        else process.env.R2_PRIVATE_BUCKET = originalPrivate;
    });

    it("returns 401 for unauthenticated requests", async () => {
        mocks.getRegisteredUser.mockResolvedValue(null);

        const res = await POST(makeRequest({ filename: "a.zip" }));

        expect(res.status).toBe(401);
        expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    });

    it("returns 429 when the rate limit is exceeded", async () => {
        mocks.uploadLimit.mockResolvedValue({ success: false });

        const res = await POST(makeRequest({ filename: "a.zip" }));

        expect(res.status).toBe(429);
        expect(mocks.uploadLimit).toHaveBeenCalledWith(userId);
        expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    });

    it("rate-limits before parsing the request body", async () => {
        mocks.uploadLimit.mockResolvedValue({ success: false });

        const res = await POST(
            new NextRequest("http://localhost:3000/api/upload", {
                method: "POST",
                body: "{broken",
                headers: { "content-type": "application/json" },
            }),
        );

        expect(res.status).toBe(429);
    });

    it("rejects filenames longer than 255 characters", async () => {
        const res = await POST(
            makeRequest({
                filename: "x".repeat(256),
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({ error: "Invalid File" });
        expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    });

    it.each([undefined, null, "", 123])(
        "rejects invalid filename: %s",
        async (filename) => {
            const res = await POST(
                makeRequest({
                    filename,
                    fileType: "application/zip",
                    fileSize: 1024,
                    isPrivate: true,
                }),
            );

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ error: "Invalid File" });
            expect(mocks.getSignedUrl).not.toHaveBeenCalled();
        },
    );

    it.each([undefined, "not-a-mime", "image/", 42])(
        "rejects invalid fileType: %s",
        async (fileType) => {
            const res = await POST(
                makeRequest({
                    filename: "a.zip",
                    fileType,
                    fileSize: 1024,
                    isPrivate: true,
                }),
            );

            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ error: "Invalid file type." });
            expect(mocks.getSignedUrl).not.toHaveBeenCalled();
        },
    );

    it("signs a PUT URL into the public bucket with sanitized metadata", async () => {
        const res = await POST(
            makeRequest({
                filename: "my cover image (v2).png",
                fileType: "image/png",
                fileSize: 1024,
                isPrivate: false,
            }),
        );
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(mocks.putCommands[0]).toEqual({
            Bucket: "devcart-public",
            Key: body.key,
            ContentType: "image/png",
            ContentLength: 1024,
            Metadata: {
                originalfilename: "my_cover_image__v2_.png",
                uploadedby: userId,
                uploadedat: expect.any(String),
            },
        });
        expect(body.url).toBe("https://signed.example.com/upload");
        expect(body.key).toMatch(new RegExp(`^temp/${userId}/[0-9a-f-]+$`));
        expect(body.metadata).toEqual({
            originalfilename: "my_cover_image__v2_.png",
            uploadedby: userId,
            uploadedat: expect.any(String),
        });
    });

    it("uses the private bucket when isPrivate is true", async () => {
        const res = await POST(
            makeRequest({
                filename: "asset.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );
        await res.json();

        expect(mocks.putCommands[0].Bucket).toBe("devcart-private");
    });

    it("passes 60s expiry and metadata headers to the signer", async () => {
        const res = await POST(
            makeRequest({
                filename: "asset.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );
        await res.json();

        expect(mocks.getSignedUrl).toHaveBeenCalledTimes(1);
        const options = mocks.getSignedUrl.mock.calls[0][2];
        expect(options.expiresIn).toBe(60);
        expect([...options.unhoistableHeaders]).toEqual([
            "x-amz-meta-originalfilename",
            "x-amz-meta-uploadedby",
            "x-amz-meta-uploadedat",
        ]);
    });

    it("rejects non-image files from the public bucket", async () => {
        const res = await POST(
            makeRequest({
                filename: "asset.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: false,
            }),
        );

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "Cover images must be image files.",
        });
    });

    it("rejects oversized cover images", async () => {
        const res = await POST(
            makeRequest({
                filename: "cover.png",
                fileType: "image/png",
                fileSize: 6 * 1024 * 1024,
                isPrivate: false,
            }),
        );

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "Cover images must be at most 5 MB.",
        });
    });

    it("rejects executable product files", async () => {
        const res = await POST(
            makeRequest({
                filename: "setup.exe",
                fileType: "application/octet-stream",
                fileSize: 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "This file type can't be uploaded.",
        });
    });

    it("rejects product files above the size limit", async () => {
        const res = await POST(
            makeRequest({
                filename: "bundle.zip",
                fileType: "application/zip",
                fileSize: 151 * 1024 * 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({
            error: "File must be at most 150 MB.",
        });
    });

    it("rejects uploads that would exceed the storage quota", async () => {
        mocks.getUserStorageUsage.mockResolvedValue({
            bytes: 2 * 1024 * 1024 * 1024 - 1,
            complete: true,
        });

        const res = await POST(
            makeRequest({
                filename: "bundle.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(413);
        await expect(res.json()).resolves.toEqual({
            error: "Storage limit reached for your account.",
        });
        expect(mocks.getSignedUrl).not.toHaveBeenCalled();
        expect(mocks.putCommands).toHaveLength(0);
    });

    it("rejects uploads when the usage listing is truncated", async () => {
        mocks.getUserStorageUsage.mockResolvedValue({
            bytes: 0,
            complete: false,
        });

        const res = await POST(
            makeRequest({
                filename: "bundle.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(413);
        expect(mocks.getSignedUrl).not.toHaveBeenCalled();
    });

    it("fails open when the usage lookup errors", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.getUserStorageUsage.mockRejectedValue(new Error("r2 down"));

        const res = await POST(
            makeRequest({
                filename: "bundle.zip",
                fileType: "application/zip",
                fileSize: 1024,
                isPrivate: true,
            }),
        );

        expect(res.status).toBe(200);
        expect(mocks.getSignedUrl).toHaveBeenCalledTimes(1);
        expect(consoleError).toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it("returns 500 with a generic message when the request body is not valid JSON", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await POST(
            new NextRequest("http://localhost:3000/api/upload", {
                method: "POST",
                body: "{broken",
                headers: { "content-type": "application/json" },
            }),
        );

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.error).toBe("Error generating upload URL");
        expect(JSON.stringify(body)).not.toContain("broken");
        expect(consoleError).toHaveBeenCalled();
    });
});
