/**
 * Centralized, fail-fast environment variable validation.
 *
 * Every env var the app needs is declared here once. Modules import the
 * typed values instead of reading `process.env` with non-null assertions,
 * so a misconfigured deploy fails loudly at module load (build time or
 * startup) instead of blowing up mid-request.
 *
 * Secrets are strings; nothing sensitive is ever printed.
 */

type EnvSpec = {
    required: string[];
    optional: string[];
};

// full set of variables read anywhere in the app
const SPEC: EnvSpec = {
    required: [
        // database + auth
        "DATABASE_URL",
        "AUTH_SECRET",
        // rate limiting
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
        // object storage
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_PUBLIC_BUCKET",
        "R2_PRIVATE_BUCKET",
        // payments
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        // public app URL for Stripe redirects
        "NEXT_PUBLIC_APP_URL",
    ],
    optional: [
        // auth providers — the app works without them until sign-in is used
        "AUTH_GITHUB_ID",
        "AUTH_GITHUB_SECRET",
        "AUTH_GOOGLE_ID",
        "AUTH_GOOGLE_SECRET",
        // REQUIRED when self-hosting (non-Vercel). Without it NextAuth throws
        // UntrustedHost on every auth() call, which makes auth-gated pages
        // render an error shell with HTTP 200 instead of redirecting.
        "AUTH_TRUST_HOST",
        // Number of proxies that append to X-Forwarded-For before this app.
        // 0 (default) means the header is ignored for rate-limit keying,
        // because a client can forge it. See lib/clientIp.ts.
        "TRUST_PROXY_HOPS",
        // pg driver pool size for the non-Accelerate path. Default 10.
        "DATABASE_POOL_SIZE",
        // image host for public R2 objects
        "NEXT_PUBLIC_IMAGE_HOST",
        // cursor signing secret — falls back to AUTH_SECRET
        "CURSOR_SECRET",
        // dev/tooling only (see docs/ARCHITECTURE.md)
        "ADMIN_SECRET",
        "TEST_DATABASE_URL",
        "SEED_DATABASE_URL",
        "SEED_COUNT",
        "SEED_SELLERS",
        "SEED_MODE",
        "SEED_CHUNK_COPY",
        "SEED_CHUNK_BATCH",
        "SEED_CHUNK_DELAY_MS",
        "BENCH_DEPTH",
        "BENCH_SAMPLES",
    ],
};

const env: Record<string, string | undefined> = process.env;

/**
 * Throws at startup if any required variable is absent.
 *
 * Called from `instrumentation.ts` on the node runtime, so a misconfigured
 * deploy fails once with every missing name listed, rather than mid-request in
 * whichever route happens to read a variable first.
 */
export function assertEnv(): void {
    const required = new Set(
        SPEC.required.filter((k) => {
            const v = env[k];
            return v === undefined || v.trim() === "";
        }),
    );
    if (required.size > 0) {
        const sorted = [...required].sort();
        throw new Error(
            `Missing required environment variable(s): ${sorted.join(", ")}. ` +
                "See README.md for the full list.",
        );
    }
}

/** Return a required variable's value or throw with a helpful message. */
export function requiredEnv(key: string): string {
    const value = env[key];
    if (value !== undefined && value.trim() !== "") return value;
    throw new Error(`Missing required environment variable: ${key}`);
}
