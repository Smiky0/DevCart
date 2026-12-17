/**
 * Origin-side TTL cache for hot catalog reads.
 *
 * Keys embed a version counter that every catalog mutation bumps, so a single
 * bump makes all previously cached pages unreachable instantly while their
 * entries simply expire via TTL. Lookup is a synchronous Map read (no network
 * round trip, no serialization); a miss falls through to the real query, so
 * the cache fails open by construction.
 */

interface CacheEntry {
    value: unknown;
    expiresAt: number;
}

const store = new Map<string, CacheEntry>();

// Bounds memory against unbounded user-supplied search terms: expired entries
// are swept first, then the oldest live entry is evicted at the cap.
const MAX_ENTRIES = 500;

/** Shared TTL for catalog reads (list pages, categories, product detail). */
export const CATALOG_CACHE_TTL_MS = 60_000;

let version = 0;

/** Invalidate every catalog cache entry immediately. Call after mutations. */
export function bumpCatalogVersion(): void {
    version += 1;
}

export function catalogCacheGet<T>(key: string): T | undefined {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
    }
    return entry.value as T;
}

export function catalogCacheSet(key: string, value: unknown, ttlMs: number): void {
    const now = Date.now();

    if (store.size >= MAX_ENTRIES) {
        for (const [k, v] of store) {
            if (v.expiresAt <= now) store.delete(k);
        }
        while (store.size >= MAX_ENTRIES) {
            const oldest = store.keys().next().value;
            if (oldest === undefined) break;
            store.delete(oldest);
        }
    }

    store.set(key, { value, expiresAt: now + ttlMs });
}

/** Namespaced cache key: mutations bump the version to orphan old keys. */
export function catalogCacheKey(params: {
    scope: string;
    cursor?: string | null;
    category?: string | null;
    q?: string | null;
    limit?: number | null;
}): string {
    return `catalog:v${version}:${params.scope}:${params.category ?? ""}:${params.q ?? ""}:${params.limit ?? ""}:${params.cursor ?? ""}`;
}

/**
 * Versioned key for a single catalog entity (e.g. one product page). Same
 * version counter as the list keys, so create/archive/restore/publish
 * invalidates detail pages and list pages together.
 */
export function catalogEntityKey(scope: string, identifier: string): string {
    return `catalog:v${version}:${scope}:${identifier}`;
}

/**
 * Read-through cache: a hit resolves immediately, a miss runs the loader and
 * stores the result. Loader errors propagate uncached.
 */
export async function cached<T>(
    key: string,
    ttlMs: number,
    load: () => Promise<T>,
): Promise<T> {
    const hit = catalogCacheGet<T>(key);
    if (hit !== undefined) return hit;

    const value = await load();
    catalogCacheSet(key, value, ttlMs);
    return value;
}
