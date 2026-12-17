import { browseRatelimit } from "@/lib/ratelimit";
import { checkRateLimit } from "@/lib/rateLimitCheck";
import { listProducts, MAX_PAGE_SIZE } from "@/lib/products";
import { InvalidCursorError } from "@/lib/paginationErrors";
import { resolveClientIp } from "@/lib/clientIp";
import { getSessionUser } from "@/lib/auth/session";
import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

const SLOW_QUERY_MS = 1000;

const SESSION_COOKIES = [
    "__Secure-better-auth.session_token",
    "better-auth.session_token",
    "__Secure-better-auth.session_token.0",
    "better-auth.session_token.0",
];

function getClientKey(userId: string | undefined, request: NextRequest): string {
    if (userId) return userId;
    return resolveClientIp(request.headers.get("x-forwarded-for"));
}

async function resolveUserId(request: NextRequest): Promise<string | undefined> {
    const hasSessionCookie = SESSION_COOKIES.some((name) => request.cookies.has(name));
    if (!hasSessionCookie) return undefined;

    const user = await getSessionUser();
    return user?.id;
}

export async function GET(request: NextRequest) {
    const authStart = performance.now();
    const userId = await resolveUserId(request);
    const authMs = performance.now() - authStart;

    const limitStart = performance.now();
    const { allowed, degraded } = await checkRateLimit(
        browseRatelimit,
        getClientKey(userId, request),
        "browse",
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

        // Public catalog data keyed only by query params: cacheable by the
        // browser and any CDN in front. Server-Timing reflects the request
        // that produced the cached copy, which is acceptable for diagnostics.
        // Errors and 429s never set this header, so failures are not cached.
        return NextResponse.json(page, {
            headers: {
                "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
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
