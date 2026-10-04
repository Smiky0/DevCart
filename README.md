# DevCart — Digital Marketplace

A full-stack digital marketplace where creators sell and buyers instantly download digital products — templates, icons, UI kits, fonts, and more.

Built with **Next.js 16** (App Router + Server Actions), **React 19**, **TypeScript 5**, **Prisma 7** (Prisma Accelerate in production, direct Postgres locally), **PostgreSQL 17**, **Cloudflare R2**, **NextAuth v5**, **Stripe**, and **Grafana k6** for load testing.

> **Technical deep-dive:** see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, keyset pagination design, money handling, checkout/webhook fulfillment, security model, and testing strategy.
>
> **Operations runbook:** see [docs/OPERATIONS.md](docs/OPERATIONS.md) for deployment, reverse-proxy/trusted-hop configuration, database pool sizing, search indexes, and the scaling ceiling.
>
> **Performance audit:** see [PERF-LOG.txt](PERF-LOG.txt) for the full k6 measurement history, the twelve audited bugs, and the before/after numbers.

---

## Screenshots

|                                             |                                            |
| ------------------------------------------- | ------------------------------------------ |
| ![Storefront](screenshots/shop.png)         | ![Product detail](screenshots/product.png) |
| ![Cart](screenshots/cart.png)               | ![Seller studio](screenshots/studio.png)   |
| ![New product](screenshots/new_product.png) | ![Orders](screenshots/orders.png)          |

---

## Tech Stack

| Layer            | Technology                                                      |
| ---------------- | --------------------------------------------------------------- |
| Framework        | Next.js 16 (App Router, Server Actions, Route Handlers)         |
| Language         | TypeScript 5 (strict)                                           |
| Styling          | Tailwind CSS v4                                                 |
| Database         | PostgreSQL 17 + Prisma 7 (Accelerate in prod, `PrismaPg` local) |
| Auth             | NextAuth v5 (GitHub + Google OAuth, Prisma adapter)             |
| File Storage     | Cloudflare R2 (public + private buckets, presigned uploads)     |
| Payments         | Stripe (Checkout + webhook-based fulfillment)                   |
| Rate Limiting    | Upstash Redis + `@upstash/ratelimit` (sliding window)           |
| Load Testing     | Grafana k6 (smoke / ramp / scaling-sweep harnesses)             |
| Error Monitoring | Sentry (client, server, edge)                                   |
| Animations       | Framer Motion                                                   |
| Icons            | Phosphor Icons                                                  |
| Notifications    | Sonner                                                          |
| Package Manager  | pnpm                                                            |
| Testing          | Vitest (unit + real-Postgres integration)                       |

---

## Features

- **Storefront** — Browse with free-text search and category filtering, delivered through **keyset pagination** (load-more; deep pages stay flat regardless of data size).
- **Seller Studio** — Create and manage product listings with image uploads and downloadable file attachments.
- **Direct-to-R2 Uploads** — Presigned URL flow; files stream from the browser to R2 (never through the server).
- **Secure Downloads** — Private assets served through an authenticated route with purchase/seller verification.
- **Cart System** — Persistent server-side cart per user (one cart per user, `ON DELETE CASCADE`).
- **Purchase Tracking** — Buyer/seller transaction records with per-item pricing and immutable fulfillment snapshots.
- **OAuth Authentication** — GitHub + Google via NextAuth v5 with Prisma adapter.
- **Rate Limiting** — Upload (20/min), download (20/min), and browse (120/min) limits, keyed on a **trusted proxy hop** so they cannot be bypassed by forging a header. The public browse limiter **fails open** on outage (serve + report) so a Redis blip cannot take the storefront down; upload/download stay fail-closed.
- **Indexed Search** — Trigram GIN indexes make substring search index-backed instead of a full scan.
- **Split Server-Timing** — Browse responses report `auth`, `ratelimit`, and `db` phases separately, so latency can be attributed instead of guessed.
- **Error Monitoring** — Sentry across client, server, and edge runtimes.
- **Dev/Data Tooling** — Isolated Docker Postgres, 200k-row bulk seeder, keyset-vs-OFFSET benchmark, k6 load harness, integration suite.
- **Fail-fast Configuration** — All required environment variables validated once at startup (`lib/env.ts` via `instrumentation.ts`).

---

## Architecture at a Glance

```
app/
├── (main)/
│   ├── (shop)/              # Public — browse, product detail, cart, checkout
│   └── (dashboard)/         # Authenticated — studio, orders, library
├── api/
│   ├── auth/[...nextauth]/  # NextAuth route handler
│   ├── products/            # BFF: paginated browse (rate-limited, validated)
│   ├── upload/              # Presigned URL generation for R2
│   ├── download/[assetId]/  # Secure file download from R2 private bucket
│   ├── checkout/            # Stripe Checkout session creation from cart
│   ├── webhooks/stripe/     # Stripe event webhook → order fulfillment
│   ├── dev/touch/           # (Dev only) churn random products for benchmarking
│   └── health/              # Liveness probe
├── signin/                  # Custom sign-in page
└── not-found.tsx            # 404 page

server/actions/              # Server actions (cart, product CRUD)
components/                  # Shared UI components
lib/                         # Prisma, R2, auth, cursor, products, env, clientIp, ratelimit…
prisma/                      # Schema, migrations, bulk seeder, benchmark
tests/unit                   # Unit tests (Vitest)
tests/integration            # Real-Postgres integration tests
docs/                        # ARCHITECTURE.md, OPERATIONS.md
```

---

## Getting Started

### Prerequisites

- Node.js 20+, pnpm, Docker (for local DB / integration tests / seeding)
- Cloudflare R2 account (one public + one private bucket)
- GitHub and/or Google OAuth app credentials
- Stripe account (test keys) + Upstash Redis instance
- Prisma Data Platform project for Accelerate

### 1. Install

```bash
pnpm install
```

### 2. Environment Variables

Create a `.env` file (see `.env.example`). Minimal required set:

```env
# Database — either an Accelerate URL (production) or plain Postgres (local)
DATABASE_URL=prisma+postgres://accelerate.prisma-data.net/?api_key=<accel-key>
# ...or, for local work:
# DATABASE_URL=postgresql://postgres:postgres@localhost:5432/devcart

# Auth
AUTH_SECRET=<random-secret>            # used as CURSOR_SECRET fallback too

# Rate limiting (Upstash Redis)
UPSTASH_REDIS_REST_URL=https://<id>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<token>

# Cloudflare R2
R2_ACCOUNT_ID=<cloudflare-account-id>
R2_ACCESS_KEY_ID=<r2-access-key>
R2_SECRET_ACCESS_KEY=<r2-secret-key>
R2_PUBLIC_BUCKET=<public-bucket-name>
R2_PRIVATE_BUCKET=<private-bucket-name>

# Stripe
STRIPE_SECRET_KEY=<stripe-secret-key>
STRIPE_WEBHOOK_SECRET=<stripe-webhook-signing-secret>

# App URL (used for Stripe redirect + image URLs)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Optional (see [docs/ARCHITECTURE.md#environment-variables](docs/ARCHITECTURE.md#environment-variables) for the full table):

```env
AUTH_GITHUB_ID=…            AUTH_GITHUB_SECRET=…
AUTH_GOOGLE_ID=…            AUTH_GOOGLE_SECRET=…
NEXT_PUBLIC_IMAGE_HOST=https://<your-bucket>.r2.dev
CURSOR_SECRET=…             # overrides AUTH_SECRET for cursor signing
ADMIN_SECRET=…              # dev/touch endpoint

# Self-hosting / reverse proxy (see docs/OPERATIONS.md)
AUTH_TRUST_HOST=true        # REQUIRED on any non-Vercel host, else UntrustedHost
TRUST_PROXY_HOPS=1          # proxies in front of the app; 0 = ignore XFF entirely
DATABASE_POOL_SIZE=10       # pg pool size on the non-Accelerate path

# Data tooling (local Docker only)
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/devcart_test
SEED_COUNT=200000           SEED_SELLERS=200
SEED_MODE=copy              # copy|batch|bench
SEED_CHUNK_COPY=1000        SEED_CHUNK_BATCH=2000
SEED_CHUNK_DELAY_MS=0
BENCH_DEPTH=150000          BENCH_SAMPLES=20
```

**Self-hosting note:** `DATABASE_URL` may be either an Accelerate URL (`prisma+postgres://…`) or a plain `postgresql://…` URL — `lib/prisma.ts` detects which and wires the matching driver. Plain Postgres additionally honours `DATABASE_POOL_SIZE`.

**`TRUST_PROXY_HOPS` is a security setting, not a tuning knob.** The rate limiter keys on this value. At `0` (the default) `X-Forwarded-For` is ignored entirely and every visitor shares one bucket — safe, but coarse. Set it to the exact number of proxies that append to the header (`1` behind a single nginx/Cloudflare/ALB). Setting it **higher** than reality is the unsafe direction: clients can then influence their own rate-limit identity. See [docs/OPERATIONS.md](docs/OPERATIONS.md).

**Important:** `SEED_DATABASE_URL` and `TEST_DATABASE_URL` are hard-guarded to local hosts only — the seeder and benchmark refuse to run against the cloud/Accelerate database. See [docs/ARCHITECTURE.md#data-tooling-and-cloud-isolation](docs/ARCHITECTURE.md#data-tooling-and-cloud-isolation).

### 3. Database Setup

The app uses **Prisma Accelerate** in production. Locally, use Docker for the dev/test database:

```bash
# start the isolated local Postgres (used by dev, tests, seeding, benchmark)
pnpm db:up

# apply migrations to your cloud/dev database (accelerate URL)
pnpm prisma migrate dev
```

### 4. R2 CORS Configuration

Add this CORS policy to **both** R2 buckets in the Cloudflare dashboard:

| Setting         | Value                                            |
| --------------- | ------------------------------------------------ |
| Allowed Origins | `http://localhost:3000`                          |
| Allowed Methods | `GET`, `PUT`, `HEAD`                             |
| Allowed Headers | `content-type`, `content-length`, `x-amz-meta-*` |

### 5. Run

```bash
pnpm dev        # http://localhost:3000
pnpm build      # production build (runs prisma generate first)
```

---

## Scripts

| Command                        | Description                                                |
| ------------------------------ | ---------------------------------------------------------- |
| `pnpm dev`                     | Start development server                                   |
| `pnpm build`                   | `prisma generate` + production Next build                  |
| `pnpm start`                   | Start production server                                    |
| `pnpm start:standalone`        | Start the standalone server (`.next/standalone/server.js`) |
| `pnpm lint`                    | Run ESLint                                                 |
| `pnpm test`                    | Run unit test suite (Vitest)                               |
| `pnpm test:integration`        | Run real-Postgres integration suite (needs Docker)         |
| `pnpm db:up` / `pnpm db:down`  | Start / stop the isolated local Postgres container         |
| `pnpm seed:bulk`               | Bulk-seed products into the **local** DB (default 200k)    |
| `pnpm bench:pagination`        | Keyset vs OFFSET benchmark on the **local** DB             |
| `pnpm format` / `format:check` | Prettier write / check                                     |

Typical data pipeline (all against the isolated Docker DB — never the cloud DB):

```bash
pnpm db:up
pnpm seed:bulk                       # truncate + insert 200k products
pnpm bench:pagination                # keyset vs OFFSET timing report
pnpm test:integration                # resets DB to a small fixture
pnpm seed:bulk                       # re-seed before another benchmark
```

---

## Performance & Load Testing

The hottest public path (`GET /api/products`) was profiled with **Grafana k6** against a local 50,000-row dataset, then fixed and re-measured. Full history, including a mid-audit correction, is in [PERF-LOG.txt](PERF-LOG.txt).

Measured on the same machine, same harness, before vs after:

| Metric (ramp 1 → 20 VUs) | Before     | After       | Change   |
| ------------------------ | ---------- | ----------- | -------- |
| Throughput               | 75.5 req/s | 111.1 req/s | **+47%** |
| `/api/products` p95      | 352.5 ms   | 257.1 ms    | **−27%** |
| 20-VU throughput         | 83.6 req/s | 162.8 req/s | **+95%** |
| 20-VU p95                | 365.9 ms   | 271.1 ms    | **−26%** |

The more important result is the shape of the scaling curve. Before, throughput got _worse_ past 5 VUs (148 → 84 req/s) — the signature of a saturated single event loop. After, it is monotonic (92 → 154 → 163 req/s) and p95 roughly halves at the crowded end.

### What the timings revealed

`Server-Timing` previously emitted a single `db;dur` that covered auth + rate limiting + query. Splitting it into `auth`, `ratelimit`, and `db` showed the old "database" number was mostly not the database:

| Phase       | avg     | p95      |
| ----------- | ------- | -------- |
| `auth`      | 0.0 ms  | 0.0 ms   |
| `ratelimit` | 56.4 ms | 117.5 ms |
| `db`        | 35.8 ms | 74.8 ms  |

`auth` is now genuinely `0.0` rather than merely small, because the route skips `auth()` entirely when no session cookie is present. The rate limiter is now the largest single component and is the natural next optimisation target.

### What was fixed

- **Rate-limit bypass.** The limiter keyed on the left-most `X-Forwarded-For` entry, which is fully client-controlled — rotating the header granted unlimited quota. Now keyed on a configurable trusted hop (`lib/clientIp.ts`).
- **Misleading observability.** One conflated `db;dur` hid every other cost. Now three explicit phases.
- **Wasted auth on public reads.** `auth()` ran on every anonymous browse request.
- **Rejection-filter index.** No index led with `isPublished`, so the predicate was evaluated per row instead of becoming an index condition.
- **Linear-scan search.** `title ILIKE '%term%'` cannot use a btree; added `pg_trgm` GIN indexes so selective terms use a Bitmap Index Scan.
- **Accelerate-only Prisma client.** `DATABASE_URL` was passed into `accelerateUrl`, so the app could not build or run against a plain Postgres URL at all.
- **Startup validation was never wired up.** `assertEnv()` was documented as validating config at startup but had no callers.

### Running the load harness

The k6 scripts are intentionally **not committed** (`load/` is gitignored) because they need a local Postgres, a seeded catalogue, and a stub rate limiter:

```powershell
. .\load\env.ps1          # points DATABASE_URL/Upstash at the local stack
node load/upstash-stub.js # in-memory sliding-window limiter on :8099
pnpm start                # app on :3000

k6 run --quiet load/smoke.js
k6 run --quiet load/scale.js -e STAGE_VUS=20
k6 run --quiet load/ratelimit-check.js    # asserts 120 allowed / 20 throttled
k6 run --quiet load/browse.js
```

Always source `load/env.ps1` in the same shell that starts the app — otherwise Next.js falls back to the repo `.env` and the app will try to reach live Upstash.

---

## Testing

- **Unit** (`pnpm test`): cursor signing/verification, pagination SQL construction (`$queryRaw` mocking), trusted-hop client-IP resolution, product/server actions, cart, checkout, webhook, upload, download, dev/touch, health, utils, order metadata, env.
- **Integration** (`pnpm test:integration`): real-Postgres invariants — deep-walk stability under inserts/touches, category exactness, zero-duplicates/full-coverage, tampered-cursor→400 via the real route handler, API/service parity. Runs only when `TEST_DATABASE_URL` points at a local host (skips otherwise).

CI (`.github/workflows/ci.yml`) runs quality (unit + lint + tsc + Prettier), integration against a Postgres service container via the real migration chain (`prisma migrate deploy`), and builds/pushes the production image to GHCR on `main`.

> Run `pnpm test` in a clean shell. If you have sourced `load/env.ps1`, `lib/env`'s startup-validation test can fail spuriously because `DATABASE_URL` is already set.

---

## Key Files

| File                                | Purpose                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| `lib/env.ts`                        | Centralized validation of environment variables                |
| `lib/auth.ts`                       | NextAuth config (GitHub + Google, Prisma adapter)              |
| `lib/prisma.ts`                     | Prisma singleton — Accelerate **or** `PrismaPg`, auto-detected |
| `lib/clientIp.ts`                   | Trusted-hop client-IP resolution for rate-limit keying         |
| `lib/products.ts`                   | Keyset-paginated product query (row-value index seek)          |
| `lib/cursor.ts`                     | Signed, tamper-proof pagination cursors (HMAC-SHA256)          |
| `lib/orderMetadata.ts`              | Immutable checkout purchase snapshot encoding                  |
| `lib/cloudflareR2.ts`               | S3-compatible R2 client                                        |
| `lib/ratelimit.ts`                  | Upload / download / browse rate limiters                       |
| `server/actions/cart.ts`            | Cart server actions                                            |
| `server/actions/product.ts`         | Product CRUD server actions (DB-first delete + R2 cleanup)     |
| `prisma/schema.prisma`              | Database schema (browse + trigram search indexes)              |
| `prisma/seed-bulk.ts`               | Chunked bulk seeder (COPY/createMany) — **local DB only**      |
| `prisma/bench-pagination.ts`        | Keyset vs OFFSET benchmark — **local DB only**                 |
| `Dockerfile` / `docker-compose.yml` | Standalone image + local Postgres service                      |
| `docs/ARCHITECTURE.md`              | Full technical architecture                                    |
| `docs/OPERATIONS.md`                | Deployment, proxy, pool, and scaling runbook                   |
| `PERF-LOG.txt`                      | Load-test measurements and the audited bug log                 |

---

## Known Limitations

- **Single-process ceiling.** One Node process tops out around 160 req/s on the browse endpoint. Multi-replica deployment is documented in [docs/OPERATIONS.md](docs/OPERATIONS.md) but no multi-process launcher is committed.
- **`next build` on Windows** produces an incomplete `.next/standalone` (trace-copy `EINVAL` warnings on `node:` externals). Compilation succeeds; standalone output should be built on Linux/CI.

---

## License

MIT
