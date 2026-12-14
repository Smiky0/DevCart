# Production Runbook

Measured operating notes for DevCart. Numbers come from a local Grafana k6 run
against 50,000 seeded products (see `PERF-LOG.txt` for the full log).

---

## Single-process throughput ceiling

`next start` runs one Node process, so every request is serialized through one
event loop. Measured on this machine:

| VUs | req/s | p50    | p95    |
| --- | ----- | ------ | ------ |
| 1   | 27    | 32 ms  | 64 ms  |
| 20  | 67    | 276 ms | 487 ms |

Throughput grows 2.4x while p50 grows 8.6x. Postgres was 99% idle throughout
(`active=1, idle=10`) with 0.22 ms query times, so the ceiling is CPU in Node,
not the database.

If `/api/products` needs more than roughly 60-70 req/s, add process-level
parallelism or replicas. There is no application-level change that fixes this:
the work is genuinely CPU-bound on rendering and JSON serialization.

Note that `next start` prints this on every boot:

```
"next start" does not work with "output: standalone" configuration.
Use "node .next/standalone/server.js" instead.
```

`next.config.ts` sets `output: "standalone"` for the Docker image, so
`pnpm start` is the wrong command for a standalone build. Use:

```bash
pnpm build
node .next/standalone/server.js
```

or `pnpm start:standalone`, which runs that entrypoint. It does not set `PORT` or
`HOSTNAME`; export them yourself (the Docker image sets both).

---

## `TRUST_PROXY_HOPS` (rate limiting)

`/api/products` is rate limited to 120 req/min per client. The bucket key was
derived from the client-supplied `X-Forwarded-For` header, which meant anyone
could rotate the header and browse without limit.

`lib/clientIp.ts` now resolves the key from the **right** end of the chain, and
only when `TRUST_PROXY_HOPS` is set:

| Value         | Meaning                                           |
| ------------- | ------------------------------------------------- |
| `0` (default) | No trusted proxy. The header is ignored entirely. |
| `1`           | One proxy in front (nginx, Cloudflare, one ALB).  |
| `N`           | N proxies.                                        |

**Set it to the exact number of proxies you operate.** Setting it higher than
the real count is the unsafe direction: clients regain influence over the
returned value. When in doubt use `0`.

With `TRUST_PROXY_HOPS=0`, all anonymous callers share the `anonymous` bucket.
That is deliberate — an untrusted-header flood becomes one rate-limited entity
rather than unlimited identities. If you run multi-tenant traffic behind no
proxy, raise the limit in `lib/ratelimit.ts` rather than trusting the header.

---

## Better Auth base URL and secret

Better Auth derives its origin from `NEXT_PUBLIC_APP_URL` and accepts that origin
as trusted. Set it to the exact public URL in every deployment; OAuth callbacks
are built from it (`/api/auth/callback/github` and `/api/auth/callback/google`).

`AUTH_SECRET` is the fallback signing secret when `BETTER_AUTH_SECRET` is unset.
Use a long random value, and rotate it only with a plan to invalidate sessions.

Better Auth must receive the Prisma adapter through the `database` option.
The legacy `adapter` key is silently ignored and falls back to in-memory storage.

---

## Build-time public environment

`NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_IMAGE_HOST` are inlined by Next.js at
build time. For container deployments, pass them as Docker build arguments (the
CI workflow reads them from the `NEXT_PUBLIC_APP_URL` and
`NEXT_PUBLIC_IMAGE_HOST` repository variables):

```bash
docker build \
  --build-arg NEXT_PUBLIC_APP_URL=https://your-app.example.com \
  --build-arg NEXT_PUBLIC_IMAGE_HOST=https://your-bucket.r2.dev \
  -t devcart .
```

`NEXT_PUBLIC_IMAGE_HOST` also feeds the CSP `img-src` allowlist and the
Next.js `images.remotePatterns` entry, so a stale value breaks images after a
deploy. Changing either value requires rebuilding and redeploying the image.

---

## `DATABASE_POOL_SIZE`

pg driver pool size for the non-Accelerate path. Defaults to `10`, matching the
driver's own default. Total connections across a deployment are
`poolSize x processCount`, so check Postgres `max_connections` before raising it
alongside process-level parallelism.

---

## Interpreting `Server-Timing`

`/api/products` emits three separate phases:

```
Server-Timing: auth;dur=..,ratelimit;dur=..,db;dur=..
```

`db;dur` is the `listProducts()` call only. `auth` is session resolution,
`ratelimit` is the Upstash round-trip. Previously a single `db;dur` covered all
three, which made a 0.22 ms query look like an 800 ms one.

---

## Search indexing

`listProducts` search uses `ILIKE '%term%'`, which no btree index can serve.
Trigram GIN indexes on `title` and `category` make selective searches
index-backed:

- selective term (matches ~0%): Bitmap Index Scan on `Product_title_trgm_idx`
- common term (matches ~25%): planner prefers the browse index and filters,
  which is the cheaper plan at that selectivity

If search becomes a hot path, consider `tsvector` + GIN or an external search
service rather than leaning on trigram, which gets write-expensive.

---

## Dashboard drift warning

The browse indexes lead with `isPublished`. Adding, removing or reordering
`isPublished` in `prisma/schema.prisma` without a matching migration will
silently reintroduce the rejection filter, which only shows up as slowdown once
drafts outnumber published rows.
