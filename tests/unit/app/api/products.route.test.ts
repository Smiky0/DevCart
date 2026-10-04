import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    auth: vi.fn(),
    listProducts: vi.fn(),
    browseLimit: vi.fn(),
    sentryCapture: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
// NOTE: no importOriginal here - the real module would construct a
// PrismaClient through @/lib/prisma, which needs a database adapter.
vi.mock("@/lib/products", () => ({
    listProducts: mocks.listProducts,
    DEFAULT_PAGE_SIZE: 12,
    MAX_PAGE_SIZE: 50,
}));
vi.mock("@/lib/ratelimit", () => ({
    browseRatelimit: { limit: mocks.browseLimit },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: mocks.sentryCapture }));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/products/route";
import { InvalidCursorError } from "@/lib/paginationErrors";

function makeRequest(query = "") {
    return new NextRequest(`http://localhost:3000/api/products${query}`);
}

const validPage = {
    items: [
        {
            id: "prod_1",
            title: "A",
            category: "Templates",
            price: 1999,
            images: ["img.png"],
        },
    ],
    nextCursor: null,
};

describe("GET /api/products", () => {
    beforeEach(() => {
        mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
        mocks.browseLimit.mockResolvedValue({ success: true });
        mocks.listProducts.mockResolvedValue(validPage);
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        delete process.env.TRUST_PROXY_HOPS;
    });

    it("returns the product page with monitoring headers", async () => {
        const res = await GET(makeRequest("?category=Icons&limit=6"));

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.items).toEqual(validPage.items);
        expect(body.nextCursor).toBeNull();
        expect(res.headers.get("cache-control")).toBe("no-store");
        // Each phase is reported separately so db;dur means the database only.
        const timing = res.headers.get("server-timing") ?? "";
        expect(timing).toMatch(/auth;dur=[\d.]+/);
        expect(timing).toMatch(/ratelimit;dur=[\d.]+/);
        expect(timing).toMatch(/db;dur=[\d.]+/);
        expect(mocks.listProducts).toHaveBeenCalledWith({
            cursor: null,
            category: "Icons",
            q: null,
            limit: 6,
        });
    });

    it("rate-limits before touching the database", async () => {
        mocks.browseLimit.mockResolvedValue({ success: false });

        const res = await GET(makeRequest());

        expect(res.status).toBe(429);
        await expect(res.json()).resolves.toEqual({
            error: "Too many requests.",
        });
        expect(mocks.listProducts).not.toHaveBeenCalled();
    });

    it("fails open when the limiter itself errors, reporting to Sentry", async () => {
        // An unreachable limiter must not take browsing down. The request is
        // served, the failure is reported, and degraded mode is advertised.
        const boom = new Error("fetch failed");
        mocks.browseLimit.mockRejectedValue(boom);

        const res = await GET(makeRequest());

        expect(res.status).toBe(200);
        expect(mocks.listProducts).toHaveBeenCalled();
        expect(res.headers.get("X-RateLimit-Degraded")).toBe("1");
        expect(res.headers.get("Server-Timing")).toContain('desc="unavailable"');
        expect(mocks.sentryCapture).toHaveBeenCalledWith(boom, {
            tags: { component: "ratelimit", limiter: "browse" },
        });
    });

    it("does not advertise degraded mode when the limiter is healthy", async () => {
        mocks.browseLimit.mockResolvedValue({ success: true });

        const res = await GET(makeRequest());

        expect(res.status).toBe(200);
        expect(res.headers.get("X-RateLimit-Degraded")).toBeNull();
        expect(res.headers.get("Server-Timing")).not.toContain("unavailable");
    });

    it("ignores a forged x-forwarded-for when no proxy is trusted", async () => {
        // The whole header is client-controlled, so it must not influence the
        // bucket key. Rotating it must not be a way to bypass the limiter.
        delete process.env.TRUST_PROXY_HOPS;

        await GET(
            new NextRequest("http://localhost:3000/api/products", {
                headers: { "x-forwarded-for": "203.0.113.7, 70.41.3.18" },
            }),
        );

        expect(mocks.browseLimit).toHaveBeenCalledWith("anonymous");
    });

    it("uses the rightmost hop when exactly one proxy is trusted", async () => {
        process.env.TRUST_PROXY_HOPS = "1";

        await GET(
            new NextRequest("http://localhost:3000/api/products", {
                // The client forged the left-hand entries; the proxy appended
                // the real peer on the right.
                headers: { "x-forwarded-for": "203.0.113.7, 70.41.3.18" },
            }),
        );

        expect(mocks.browseLimit).toHaveBeenCalledWith("70.41.3.18");
    });

    it("prefers the session user over any address header", async () => {
        process.env.TRUST_PROXY_HOPS = "1";
        mocks.auth.mockResolvedValue({ user: { id: "user-1" } });

        await GET(
            new NextRequest("http://localhost:3000/api/products", {
                headers: {
                    "x-forwarded-for": "203.0.113.7",
                    cookie: "authjs.session-token=abc",
                },
            }),
        );

        expect(mocks.browseLimit).toHaveBeenCalledWith("user-1");
    });

    it("skips auth() entirely when no session cookie is present", async () => {
        mocks.auth.mockClear();

        await GET(makeRequest("?limit=6"));

        expect(mocks.auth).not.toHaveBeenCalled();
    });

    it.each([
        ["?limit=0", "zero limit"],
        ["?limit=-3", "negative limit"],
        ["?limit=51", "over max"],
        ["?limit=abc", "non-numeric limit"],
        ["?limit=2.5", "fractional limit"],
    ])("rejects %s (%s)", async (query) => {
        const res = await GET(makeRequest(query));

        expect(res.status).toBe(400);
        expect(mocks.listProducts).not.toHaveBeenCalled();
    });

    it("maps an invalid cursor to 400 without leaking internals", async () => {
        mocks.listProducts.mockRejectedValue(new InvalidCursorError());

        const res = await GET(makeRequest("?cursor=v1.tampered.sig"));

        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toEqual({ error: "Invalid cursor." });
        expect(mocks.sentryCapture).not.toHaveBeenCalled();
    });

    it("returns a generic 500 and reports to Sentry on unexpected errors", async () => {
        mocks.listProducts.mockRejectedValue(new Error("db exploded"));

        const res = await GET(makeRequest());

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body.error).toBe("Failed to list products.");
        expect(JSON.stringify(body)).not.toContain("db exploded");
        expect(mocks.sentryCapture).toHaveBeenCalledWith(expect.any(Error));
    });

    it("logs slow queries above the monitoring threshold", async () => {
        vi.useFakeTimers({ toFake: ["performance"] });
        const warn = vi.spyOn(console, "warn");
        mocks.listProducts.mockImplementation(async () => {
            vi.advanceTimersByTime(1500);
            return validPage;
        });

        const res = await GET(makeRequest());

        expect(res.status).toBe(200);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining("slow /api/products request"),
        );
        // fast queries stay silent
        warn.mockClear();
        mocks.listProducts.mockResolvedValue(validPage);
        await GET(makeRequest());
        expect(warn).not.toHaveBeenCalled();
    });
});
