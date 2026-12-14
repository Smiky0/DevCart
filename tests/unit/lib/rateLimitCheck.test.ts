import type { Ratelimit } from "@upstash/ratelimit";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    captureException: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
    captureException: mocks.captureException,
}));

import { checkRateLimit } from "@/lib/rateLimitCheck";

function fakeLimiter(limit: () => Promise<{ success: boolean }>): Ratelimit {
    return { limit } as unknown as Ratelimit;
}

describe("checkRateLimit", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns allowed when the limiter permits the request", async () => {
        const result = await checkRateLimit(
            fakeLimiter(async () => ({ success: true })),
            "user-1",
            "upload",
        );

        expect(result).toEqual({ allowed: true, degraded: false });
        expect(mocks.captureException).not.toHaveBeenCalled();
    });

    it("returns blocked when the limiter rejects the request", async () => {
        const result = await checkRateLimit(
            fakeLimiter(async () => ({ success: false })),
            "user-1",
            "download",
        );

        expect(result).toEqual({ allowed: false, degraded: false });
    });

    it("fails open, reports, and logs when Redis is unavailable", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const error = new Error("redis down");

        const result = await checkRateLimit(
            fakeLimiter(async () => {
                throw error;
            }),
            "user-1",
            "checkout",
        );

        expect(result).toEqual({ allowed: true, degraded: true });
        expect(mocks.captureException).toHaveBeenCalledWith(error, {
            tags: { component: "ratelimit", limiter: "checkout" },
        });
        expect(warn).toHaveBeenCalled();
    });
});
