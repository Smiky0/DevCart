import { browseRatelimit } from "@/lib/ratelimit";
import { listProducts, MAX_PAGE_SIZE } from "@/lib/products";
import { InvalidCursorError } from "@/lib/paginationErrors";
import { resolveClientIp } from "@/lib/clientIp";
import { auth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

const SLOW_QUERY_MS = 1000;

/**
 * Fail open on limiter errors for this public read endpoint.
 *
 * The limiter is a defence against abuse, not a correctness requirement: if
 * Upstash is unreachable, returning 500 takes down product browsing entirely,
 * which costs more than the temporary loss of throttling. We log and report so
 * the outage is visible, then serve the request.
 *
 * This is deliberately scoped to the browse route. The upload and download
 * limiters stay fail-closed, because there the limiter is what prevents
 * enumeration and abuse rather than merely smoothing traffic.
 */
async function checkBrowseRateLimit(
    key: string,
): Promise<{ allowed: boolean; degraded: boolean }> {
    try {
        const { success } = await browseRatelimit.limit(key);
        return { allowed: success, degraded: false };
    } catch (error) {
        Sentry.captureException(error, {
            tags: { component: "ratelimit", limiter: "browse" },
        });
        console.warn(
            "[ratelimit] browse limiter unavailable, failing open:",
            error instanceof Error ? error.message : error,
        );
        return { allowed: true, degraded: true };
    }
}

/**
 * Session cookies NextAuth may set. The route only needs a session to pick a
 * better rate-limit bucket; if none of these are present the request is
 * anonymous for certain and `auth()` can be skipped entirely.
 */
const SESSION_COOKIES = [
    "__Secure-authjs.session-token",
    "authjs.session-token",
    "__Secure-next-auth.session-token",
    "next-auth.session-token",
];

/**
 * Bucket key for the browse limiter: the signed-in user when there is one,
 * otherwise the proxy-resolved client address.
 */
function getClientKey(userId: string | undefined, request: NextRequest): string {
    if (userId) return userId;
    return resolveClientIp(request.headers.get("x-forwarded-for"));
}

/**
 * `auth()` costs a cookie parse plus a signature verification. On a public
 * route most traffic carries no session cookie at all, so verify the cookie
 * is present before paying for it.
 */
async function resolveUserId(request: NextRequest): Promise<string | undefined> {
    const hasSessionCookie = SESSION_COOKIES.some((name) => request.cookies.has(name));
    if (!hasSessionCookie) return undefined;

    const session = await auth();
    return session?.user?.id;
}

export async function GET(request: NextRequest) {
    // Each phase is timed separately so `Server-Timing` reports where the
    // request actually spent its time. A single total labelled "db" is
    // misleading: it folds auth and the rate limiter into the number that
    // operators reach for when diagnosing slow queries.
    const authStart = performance.now();
    const userId = await resolveUserId(request);
    const authMs = performance.now() - authStart;

    const limitStart = performance.now();
    const { allowed, degraded } = await checkBrowseRateLimit(
        getClientKey(userId, request),
    );
    const limitMs = performance.now() - limitStart;

    if (!allowed) {
        return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    }

    const params = request.nextUrl.searchParams;
    const limitRaw = params.get("limit");
    const limit =
        limitRaw === null
            ? null
            : Number.isInteger(Number(limitRaw))
              ? Number(limitRaw)
              : NaN;
    if (limit !== null && (isNaN(limit) || limit < 1 || limit > MAX_PAGE_SIZE)) {
        return NextResponse.json(
            { error: `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.` },
            { status: 400 },
        );
    }

    const queryStart = performance.now();
    try {
        const page = await listProducts({
            cursor: params.get("cursor"),
            category: params.get("category"),
            q: params.get("q"),
            limit,
        });

        const dbMs = performance.now() - queryStart;
        const durationMs = performance.now() - authStart;
        if (durationMs > SLOW_QUERY_MS) {
            console.warn(
                `[monitoring] slow /api/products request: ${durationMs.toFixed(0)}ms` +
                    ` (auth=${authMs.toFixed(1)}ms ratelimit=${limitMs.toFixed(1)}ms ` +
                    `db=${dbMs.toFixed(1)}ms category=${params.get("category") ?? "-"} ` +
                    `q=${params.get("q") ?? "-"})`,
            );
        }

        return NextResponse.json(page, {
            headers: {
                "Cache-Control": "no-store",
                // Advertise degraded mode so callers (and any client-side
                // observability) can tell "allowed by the limiter" apart from
                // "limiter was down and we failed open".
                ...(degraded ? { "X-RateLimit-Degraded": "1" } : {}),
                "Server-Timing":
                    `auth;dur=${authMs.toFixed(1)},` +
                    `ratelimit;dur=${limitMs.toFixed(1)}` +
                    (degraded ? `;desc="unavailable"` : "") +
                    `,db;dur=${dbMs.toFixed(1)}`,
            },
        });
    } catch (error) {
        if (error instanceof InvalidCursorError) {
            return NextResponse.json({ error: "Invalid cursor." }, { status: 400 });
        }
        Sentry.captureException(error);
        console.error("GET /api/products failed:", error);
        return NextResponse.json({ error: "Failed to list products." }, { status: 500 });
    }
}
