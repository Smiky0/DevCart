import { afterEach, describe, expect, it, vi } from "vitest";
import {
    bumpCatalogVersion,
    cached,
    catalogCacheGet,
    catalogCacheKey,
    catalogCacheSet,
    catalogEntityKey,
} from "@/lib/cache";

afterEach(() => {
    vi.useRealTimers();
});

describe("catalogCacheKey", () => {
    it("is stable for identical params and distinct per scope or params", () => {
        const a = catalogCacheKey({ scope: "products", category: "ui", q: null });
        const b = catalogCacheKey({ scope: "products", category: "ui", q: null });
        const c = catalogCacheKey({ scope: "categories" });
        const d = catalogCacheKey({ scope: "products", category: "icons" });

        expect(a).toBe(b);
        expect(a).not.toBe(c);
        expect(a).not.toBe(d);
    });

    it("changes when the catalog version is bumped", () => {
        const before = catalogCacheKey({ scope: "products" });
        bumpCatalogVersion();
        const after = catalogCacheKey({ scope: "products" });

        expect(before).not.toBe(after);
    });
});

describe("catalogEntityKey", () => {
    it("is stable per identifier and changes on version bump", () => {
        const a = catalogEntityKey("product", "some-slug");
        const b = catalogEntityKey("product", "some-slug");
        const other = catalogEntityKey("product", "other-slug");
        bumpCatalogVersion();
        const c = catalogEntityKey("product", "some-slug");

        expect(a).toBe(b);
        expect(a).not.toBe(other);
        expect(a).not.toBe(c);
    });
});

describe("catalogCacheSet / catalogCacheGet", () => {
    it("returns undefined for a missing key", () => {
        expect(catalogCacheGet("missing-key")).toBeUndefined();
    });

    it("stores and retrieves a value until the TTL expires", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

        catalogCacheSet("ttl-key", { n: 1 }, 60_000);
        expect(catalogCacheGet("ttl-key")).toEqual({ n: 1 });

        vi.setSystemTime(new Date("2026-01-01T00:01:00Z"));
        expect(catalogCacheGet("ttl-key")).toBeUndefined();
    });

    it("evicts the oldest entries at the size cap", () => {
        // Insert well past the 500 entry cap: the first key of this batch must
        // be gone (older entries from earlier tests are evicted before it),
        // while the most recent key must survive.
        catalogCacheSet("cap-first", "first", 600_000);
        for (let i = 0; i < 520; i++) {
            catalogCacheSet(`cap-${i}`, i, 600_000);
        }

        expect(catalogCacheGet("cap-first")).toBeUndefined();
        expect(catalogCacheGet("cap-519")).toBe(519);
    });
});

describe("cached", () => {
    it("runs the loader once and serves subsequent reads from the cache", async () => {
        const load = vi.fn().mockResolvedValue("value");
        const key = catalogCacheKey({ scope: "once" });

        await expect(cached(key, 60_000, load)).resolves.toBe("value");
        await expect(cached(key, 60_000, load)).resolves.toBe("value");

        expect(load).toHaveBeenCalledTimes(1);
    });

    it("propagates loader errors without caching them", async () => {
        const load = vi
            .fn()
            .mockRejectedValueOnce(new Error("db down"))
            .mockResolvedValueOnce("recovered");
        const key = catalogCacheKey({ scope: "flaky" });

        await expect(cached(key, 60_000, load)).rejects.toThrow("db down");
        await expect(cached(key, 60_000, load)).resolves.toBe("recovered");

        expect(load).toHaveBeenCalledTimes(2);
    });

    it("orphans previously cached values after a version bump", async () => {
        const load = vi.fn().mockResolvedValueOnce("old").mockResolvedValueOnce("new");
        const params = { scope: "bump" as const };

        const first = await cached(catalogCacheKey(params), 60_000, load);
        bumpCatalogVersion();
        const second = await cached(catalogCacheKey(params), 60_000, load);

        expect(first).toBe("old");
        expect(second).toBe("new");
        expect(load).toHaveBeenCalledTimes(2);
    });
});
