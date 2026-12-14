import type { Ratelimit } from "@upstash/ratelimit";
import * as Sentry from "@sentry/nextjs";

export interface RateLimitCheck {
    allowed: boolean;
    degraded: boolean;
}

export async function checkRateLimit(
    limiter: Ratelimit,
    key: string,
    name: string,
): Promise<RateLimitCheck> {
    try {
        const { success } = await limiter.limit(key);
        return { allowed: success, degraded: false };
    } catch (error) {
        Sentry.captureException(error, {
            tags: { component: "ratelimit", limiter: name },
        });
        console.warn(
            `[ratelimit] ${name} limiter unavailable, failing open:`,
            error instanceof Error ? error.message : error,
        );
        return { allowed: true, degraded: true };
    }
}
