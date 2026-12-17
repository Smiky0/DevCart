type EnvSpec = {
    required: string[];
    optional: string[];
};

const SPEC: EnvSpec = {
    required: [
        "DATABASE_URL",
        "AUTH_SECRET",
        "UPSTASH_REDIS_REST_URL",
        "UPSTASH_REDIS_REST_TOKEN",
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_PUBLIC_BUCKET",
        "R2_PRIVATE_BUCKET",
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "NEXT_PUBLIC_APP_URL",
    ],
    optional: [
        "AUTH_GITHUB_ID",
        "AUTH_GITHUB_SECRET",
        "AUTH_GOOGLE_ID",
        "AUTH_GOOGLE_SECRET",
        "TRUST_PROXY_HOPS",
        "DATABASE_POOL_SIZE",
        "NEXT_PUBLIC_IMAGE_HOST",
        "CURSOR_SECRET",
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
        "RESEND_API_KEY",
        "EMAIL_FROM",
        "OUTBOX_SECRET",
        "RECONCILIATION_SECRET",
        "MAX_USER_STORAGE_BYTES",
    ],
};

const env: Record<string, string | undefined> = process.env;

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

export function requiredEnv(key: string): string {
    const value = env[key];
    if (value !== undefined && value.trim() !== "") return value;
    throw new Error(`Missing required environment variable: ${key}`);
}
