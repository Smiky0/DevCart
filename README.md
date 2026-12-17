# DevCart

A digital marketplace where creators sell downloadable products and buyers receive immediate, authenticated access after payment. Built as a production-shaped Next.js application with explicit money, fulfillment, lifecycle, and authorization rules rather than UI-only checks.

## Stack

| Layer         | Technology                                                |
| ------------- | --------------------------------------------------------- |
| Framework     | Next.js 16 App Router, Server Actions, Route Handlers     |
| Language      | TypeScript 5 (strict)                                     |
| UI            | React 19, Tailwind CSS v4, Framer Motion                  |
| Database      | PostgreSQL 17, Prisma 7 (Accelerate optional)             |
| Auth          | Better Auth with Prisma adapter, anonymous guest sessions |
| Payments      | Stripe Checkout, signed webhooks, refunds and disputes    |
| Storage       | Cloudflare R2 (public covers, private product files)      |
| Rate limiting | Upstash Redis sliding windows                             |
| Email         | Resend through a transactional outbox                     |
| Validation    | Zod                                                       |
| Observability | Sentry, Server-Timing, structured server logs             |
| Tests         | Vitest unit tests and real-Postgres integration tests     |

## System Architecture

```text
Browser
  ├── server-rendered catalog / product / cart / orders
  ├── server actions ──> auth + domain rules ──> Prisma ──> PostgreSQL
  └── route handlers
        ├── /api/products          keyset-paginated catalog
        ├── /api/upload            presigned direct-to-R2 upload
        ├── /api/download/[asset]  authenticated private-file stream
        ├── /api/checkout          Stripe Checkout session
        ├── /api/webhooks/stripe   payment / refund / dispute events
        └── /api/jobs/*            outbox worker and reconciliation
```

The server is authoritative. Client-submitted prices, totals, ownership, and product visibility are never trusted.

## Domain Model

| Entity          | Responsibility                                                             |
| --------------- | -------------------------------------------------------------------------- |
| `User`          | Buyer or seller account; `ADMIN` gates moderation                          |
| `Product`       | Listing with price in paise, category, slug, publication and archive state |
| `Category`      | Shared catalog taxonomy used for browsing and filtering                    |
| `FileAsset`     | Private R2 object backing a product download                               |
| `Cart`          | Exactly one per user                                                       |
| `CartItem`      | Unique `(cartId, productId)` line                                          |
| `Purchase`      | Immutable order keyed by unique Stripe session id                          |
| `PurchaseItem`  | Product, seller, and paid-price snapshot for one order line                |
| `PurchaseEvent` | Idempotent refund / dispute history keyed by Stripe event id               |
| `EmailOutbox`   | Durable, retryable transactional email queue                               |
| `AdminAuditLog` | Moderation trail                                                           |

### Core invariants

- All money is stored and compared as integer paise. Formatting happens only at the UI edge through `lib/currency.ts`.
- A `PurchaseItem.price` is the amount actually paid, not the current product price.
- A paid checkout session can produce at most one `Purchase` (`stripeSessionId` is unique).
- A user cannot buy the same product again or add their own product to a cart.
- Archiving a product removes it from catalog and carts while preserving existing buyers' purchases and file access.
- Seller revenue is reported gross from price snapshots. Platform commission and payouts are intentionally out of scope.

## Authentication and Accounts

Authentication uses Better Auth with the Prisma adapter. The adapter must be wired through the `database` option:

```ts
database: prismaAdapter(prisma, { provider: "postgresql" });
```

Do not use the legacy `adapter` key. Better Auth silently ignores it and falls back to the in-memory adapter, so users and sessions disappear when the process restarts. Identity is resolved from the session helper in `lib/auth/session.ts`; route handlers and server actions do not depend on the authentication route handler for authorization.

In development, `http://localhost:3000` and `http://127.0.0.1:3000` are accepted as trusted origins even when `NEXT_PUBLIC_APP_URL` points at another environment. Register the same local callback URLs in the OAuth provider if you sign in locally.

- Guests receive an anonymous Better Auth session only when they add their first cart item. Guest-session creation is rate-limited per IP.
- Signing in links the anonymous identity to the provider account. The guest cart is merged into the existing cart without duplicates, guest purchases are reassigned, and the guest record is retained as a tombstone so old references can be resolved.
- `getSessionUser()` accepts registered and anonymous sessions. `getRegisteredUser()` rejects anonymous sessions and is used for selling, uploads, studio, and admin operations.
- Suspending a user sets `banned`, stores the reason, deletes all of that user's sessions immediately, and records an `AdminAuditLog` entry. Banned sessions are also rejected on subsequent session checks.
- Admins cannot suspend themselves or another admin. Anonymous users are not listed in user moderation.

OAuth callbacks are:

```text
/api/auth/callback/github
/api/auth/callback/google
```

Register the full callback URLs in each provider, for example `https://your-app.example.com/api/auth/callback/github`.

## Checkout and Fulfillment

1. `POST /api/checkout` loads the current session user's cart through `lib/cart/queries.ts`. Anonymous guests can check out; if they sign in first, their cart is merged into the registered account.
2. Invalid lines (draft, archived, own product, already owned) are excluded. If no valid line remains, checkout is rejected.
3. The server re-reads prices from PostgreSQL and creates the Stripe session with those prices.
4. Product ids, seller ids, and paid amounts are snapshotted into Stripe metadata in bounded chunks.
5. The Stripe webhook verifies the signature, restores the snapshot, and validates:
    - the snapshot is well-formed;
    - `amount_total` equals the snapshot sum;
    - the session currency is the configured currency.
6. Fulfillment creates the `Purchase`, `PurchaseItem` records, payment event, receipt email, and removes only the purchased cart lines in one transaction.
7. Duplicate webhook deliveries and concurrent fulfillment are absorbed by unique constraints and treated as success.

The success page is informational only. Fulfillment never depends on the buyer returning from Stripe.

### Purchase lifecycle

`PAID` and `PARTIALLY_REFUNDED` grant product access. Full refunds (`REFUNDED`) revoke it. Disputes are tracked explicitly, and Stripe event ids make refund and dispute processing idempotent. A bounded reconciliation job compares recent Stripe sessions and refunds against the database to recover missed webhooks.

## Catalog Lifecycle

- **Draft:** `isPublished = false`, `archivedAt = null`.
- **Published:** visible in catalog, search, and cart.
- **Archived:** hidden from catalog and removed from carts; existing purchases and downloads remain valid.

Restoring an archived product returns it as a draft. Publishing requires a stored product file.

## Storage and Downloads

Product uploads follow a staged pipeline that keeps untrusted input out of the permanent store and gives the server full control over every object that ends up behind a listing.

When a seller selects a file, the studio asks `POST /api/upload` for a short lived upload URL. The route authenticates the user, applies a rate limit for that account, validates the file name, type, and size against the configured limits, and checks the account's storage quota. The browser then sends the bytes straight to Cloudflare R2, so file data never passes through the application server.

New uploads land in a temporary namespace under `temp/<userId>/`. The presigned URL is bound to the exact byte count of the request, so a transfer larger than the validated size fails R2's signature check and is refused before any extra byte is stored.

A temporary object becomes a permanent asset only when the listing is created. At that moment the server confirms the object exists in R2 and that its size matches the claimed size, checks the quota once more, and copies the object to its final key at `uploads/<userId>/`. Only keys produced by this step are written to PostgreSQL, so the client can never choose a permanent location. If the database write then fails, the promoted copy is removed and the temporary object is kept, which lets the seller retry without uploading again.

Both buckets should carry a lifecycle rule that deletes anything remaining under `temp/` after two days. A seller who uploads a file and abandons the form costs nothing, because the object is reclaimed automatically. This works together with the quota so storage growth is bounded from both sides: deliberate use is capped for each account, and abandoned use disappears on its own.

Cover images are uploaded with `Cache-Control: public, max-age=31536000, immutable`, sent as an unsigned standard header on the presigned PUT (the signer never binds `cache-control`, the same way `Content-Type` already works). Cover keys are random UUIDs that are never reused, so browsers and CDNs can keep them across sessions; the promote copy carries the header over to the permanent key.

The quota defaults to 2 GiB of permanent storage for each account across the public and private buckets and can be adjusted with `MAX_USER_STORAGE_BYTES`. Usage is measured from R2 itself rather than from database records, so orphaned and in-flight objects are always included in the count. If the usage query cannot be completed, the check fails open and the quota is enforced again when the listing is created. Availability during a storage outage is preferred over strict enforcement, and the guarantee is still kept at the point where bytes become permanent.

Each upload also carries metadata for the original file name, the account that uploaded it, and the time of upload. All of it is covered by the URL signature, so it cannot be altered in transit.

Downloads are unchanged in policy. Private product files stream only to the seller or to a buyer holding a purchase that grants access, served with attachment disposition, `nosniff`, and `private, no store` caching. The quota, promotion, and metadata paths are covered by dedicated unit tests alongside the rest of the upload route suite.

## Reliability

- **Transactional outbox:** emails are written in the same transaction as the purchase or status change, then delivered by a retrying worker with a claim timeout and `SKIP LOCKED` concurrency safety.
- **Reconciliation:** scheduled jobs recover paid sessions with missed webhooks and refunds missing from the event stream.
- **Fail-fast configuration:** required environment variables are validated at startup.
- **Rate limiting:** browse, upload, download, and checkout are limited independently. If Redis is unavailable, the limiter reports the failure to Sentry and allows the request so a cache outage cannot take down the storefront; authentication and ownership checks are unaffected.
- **Errors:** clients receive generic messages while details are logged and, where configured, sent to Sentry.

## Browsing and Search

The catalog uses keyset pagination over `(updatedAt DESC, id DESC)`. Row-value seeks keep deep pages flat rather than degrading like `OFFSET`. Cursors are signed and tamper-proof. Search uses PostgreSQL trigram indexes for substring matching and escapes user wildcards.

Catalog reads are cached at two layers:

- **HTTP**: `GET /api/products` responds with `public, max-age=30, stale-while-revalidate=60`. The body depends only on query parameters, so browsers serve repeat visits and back-navigation instantly and revalidate in the background. Error and 429 responses never set the header, so failures are not cached. Note that Cloudflare does not cache extensionless paths by default: add a Cache Rule for `/api/products` that respects origin headers to get CDN-level caching.
- **Origin**: `lib/cache.ts` wraps `listProducts` and `listCategories` in a 60 second in-process TTL cache, so server-rendered pages and uncached API hits skip the database entirely. Every catalog mutation (create, archive, restore, publish) bumps a version embedded in each cache key, making stale entries unreachable immediately; survivors simply expire. The cache fails open by construction: a miss runs the query.

## Getting Started

### Requirements

- Node.js 22+
- pnpm 11+
- Docker for the local PostgreSQL service
- Stripe test account
- Cloudflare R2 account with one public and one private bucket
- Upstash Redis database
- At least one OAuth provider

### Environment

Copy `.env.example` to `.env` and provide the required values:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/devcart
AUTH_SECRET=<long-random-value>
AUTH_GITHUB_ID=<github-client-id>
AUTH_GITHUB_SECRET=<github-client-secret>

UPSTASH_REDIS_REST_URL=https://<id>.upstash.io
UPSTASH_REDIS_REST_TOKEN=<token>

R2_ACCOUNT_ID=<account-id>
R2_ACCESS_KEY_ID=<access-key>
R2_SECRET_ACCESS_KEY=<secret-key>
R2_PUBLIC_BUCKET=<public-bucket>
R2_PRIVATE_BUCKET=<private-bucket>
NEXT_PUBLIC_IMAGE_HOST=https://<public-bucket-host>

STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Production can use an Accelerate URL for `DATABASE_URL`; local plain PostgreSQL is detected automatically.

Optional services:

| Variable                                | Purpose                                                    |
| --------------------------------------- | ---------------------------------------------------------- |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Google sign-in                                             |
| `CURSOR_SECRET`                         | Distinct pagination signing key; defaults to `AUTH_SECRET` |
| `RESEND_API_KEY` / `EMAIL_FROM`         | Receipt and order-status delivery                          |
| `OUTBOX_SECRET`                         | Bearer auth for `/api/jobs/email-outbox`                   |
| `RECONCILIATION_SECRET`                 | Bearer auth for `/api/jobs/reconcile`                      |
| `MAX_USER_STORAGE_BYTES`                | Per-user permanent storage quota (default 2 GiB)           |
| `TRUST_PROXY_HOPS`                      | Exact proxy count for rate-limit identity                  |
| `DATABASE_POOL_SIZE`                    | Pool size for the plain-PostgreSQL driver                  |
| `SENTRY_AUTH_TOKEN`                     | Source-map upload during builds                            |

`TRUST_PROXY_HOPS` is security-sensitive. Leave it at `0` unless you know exactly how many proxies append `X-Forwarded-For`; setting it too high lets clients influence rate-limit identity.

`AUTH_SECRET` signs Better Auth sessions and is also the fallback cursor-signing secret. Better Auth reads it as a fallback when `BETTER_AUTH_SECRET` is not set.

`NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_IMAGE_HOST` are inlined into the client bundle at build time. Set them before `pnpm build` and pass the same values as Docker build arguments; changing them later requires a rebuild.

### Database and storage

```bash
pnpm install
pnpm db:up
pnpm exec prisma migrate deploy
```

Local Compose creates both `devcart` (application) and `devcart_test` (integration tests). If an older `pgdata` volume exists with only `devcart_test`, reset it with `docker compose down -v` and then `pnpm db:up`.

The Better Auth migration rebuilds the account and session tables. Existing users and linked providers are preserved, but old sessions and verification tokens are intentionally not carried over, so every user signs in once after deploying it. Back up the database before applying it to an existing environment.

For local schema changes, use `pnpm exec prisma migrate dev`.

Configure both R2 buckets with:

| Setting         | Value                                                             |
| --------------- | ----------------------------------------------------------------- |
| Allowed origins | `http://localhost:3000`                                           |
| Allowed methods | `GET`, `PUT`, `HEAD`                                              |
| Allowed headers | `content-type`, `content-length`, `cache-control`, `x-amz-meta-*` |

Also add a lifecycle rule to **both** buckets (Cloudflare dashboard → bucket → Settings → Lifecycle rules): prefix `temp/`, delete objects after 2 days. Uploads land in `temp/` first and are promoted to `uploads/` only when a listing is created, so this rule reclaims abandoned uploads.

Forward Stripe webhooks locally:

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

### Jobs

Register the protected worker endpoints with your scheduler:

```bash
curl -X POST -H "Authorization: Bearer $OUTBOX_SECRET" \
  https://your-app.example.com/api/jobs/email-outbox

curl -X POST -H "Authorization: Bearer $RECONCILIATION_SECRET" \
  https://your-app.example.com/api/jobs/reconcile
```

Run the outbox frequently (for example every minute) and reconciliation every 15 minutes. Both endpoints also accept `GET` for cron providers that only issue GET requests.

### Run

```bash
pnpm dev
pnpm build
PORT=3000 HOSTNAME=0.0.0.0 pnpm start:standalone
```

`pnpm start:standalone` runs `.next/standalone/server.js` but does not set `PORT` or `HOSTNAME`. Export them yourself or use the Docker image, which sets both. `pnpm start` runs `next start`, which is not supported with `output: "standalone"`.

## Scripts

| Command                  | Description                                    |
| ------------------------ | ---------------------------------------------- |
| `pnpm dev`               | Development server                             |
| `pnpm build`             | Generate Prisma client and build Next.js       |
| `pnpm start`             | `next start` (not for standalone output)       |
| `pnpm start:standalone`  | Start the standalone output                    |
| `pnpm lint`              | ESLint                                         |
| `pnpm format`            | Format with Prettier                           |
| `pnpm format:check`      | Verify formatting                              |
| `pnpm typecheck`         | TypeScript type check                          |
| `pnpm test`              | Unit tests                                     |
| `pnpm test:coverage`     | Unit tests with V8 coverage                    |
| `pnpm test:integration`  | Real-PostgreSQL integration tests              |
| `pnpm db:up` / `db:down` | Start / stop the local PostgreSQL container    |
| `pnpm seed:bulk`         | Seed the local database for pagination testing |
| `pnpm bench:pagination`  | Compare keyset pagination with OFFSET          |

## Testing

- **Unit tests** (`tests/unit`) isolate route handlers, server actions, and domain modules with mocks. They cover checkout, cart rules and queries, fulfillment, refund/dispute transitions, storage ownership and file verification, admin queries and actions, email delivery, pagination, rate limiting, and configuration validation.
- **Integration tests** (`tests/integration`) run against a real PostgreSQL database and the real migration chain. They verify deep-walk pagination stability under concurrent writes and the complete purchase → fulfillment → access → refund flow.
- Integration tests skip when `TEST_DATABASE_URL` is unset.
- CI runs formatting, lint, type checking, unit tests, integration tests, and a production build. The Docker image is built and published from the default branch after quality and integration checks pass.

## Production Deployment Checklist

### Build-time configuration

- Set `NEXT_PUBLIC_APP_URL` to the exact HTTPS public origin (no trailing slash).
- Set `NEXT_PUBLIC_IMAGE_HOST` to the public R2/custom CDN origin used for cover images.
- Pass both values as Docker build args (or configure them as GitHub Actions repository variables for the CI image build):

```bash
docker build \
  --build-arg NEXT_PUBLIC_APP_URL=https://your-app.example.com \
  --build-arg NEXT_PUBLIC_IMAGE_HOST=https://your-bucket.r2.dev \
  -t devcart .
```

- Rebuild and redeploy whenever either public value changes; Next.js inlines them into the build.

### Runtime configuration

- Inject the required values from `.env.example` at runtime: `DATABASE_URL`, `AUTH_SECRET`, Upstash Redis credentials, R2 credentials and bucket names, and Stripe keys. Do not bake secrets into the image.
- Optionally configure OAuth credentials, Resend/`EMAIL_FROM`, `OUTBOX_SECRET`, `RECONCILIATION_SECRET`, and `SENTRY_AUTH_TOKEN` for source maps.
- Set `TRUST_PROXY_HOPS` to the exact number of proxies in front of the app; leave it at `0` when unsure.
- Keep `DATABASE_POOL_SIZE` multiplied by the replica count below PostgreSQL `max_connections`.
- Serve only over HTTPS. The app sends HSTS and other security headers.

### Database and integrations

- Back up the database, then run `pnpm exec prisma migrate deploy` as a release step before starting the new version.
- Register the exact production OAuth callback URLs: `https://<origin>/api/auth/callback/github` and `https://<origin>/api/auth/callback/google`.
- Point the Stripe webhook at `https://<origin>/api/webhooks/stripe` with the signing secret set. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`, and `charge.dispute.closed`.
- Configure R2 bucket CORS for the production origin with methods `GET`, `PUT`, `HEAD` and headers `content-type`, `content-length`, `x-amz-meta-*`.
- Schedule `/api/jobs/email-outbox` frequently (for example every minute) and `/api/jobs/reconcile` every 15 minutes, each with its bearer secret.

### Runtime and health

- Probe `GET /api/health`; the Docker image also defines a container `HEALTHCHECK` against it.
- Run the Linux-built standalone image as the non-root user on port `3000` with `HOSTNAME=0.0.0.0`.
- Scale by running multiple replicas behind a load balancer; no sticky sessions are required.

## Performance

The catalog path was profiled with Grafana k6 on 50,000 seeded products. Keyset pagination, trigram indexes, and phase-specific `Server-Timing` measurements produced a monotonic throughput curve and roughly halved p95 latency at 20 virtual users. Raw measurements and the optimization notes are in [PERF-LOG.txt](PERF-LOG.txt); deployment and scaling notes are in [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Known Limitations

- Seller payouts, commission handling, tax, and invoices are not implemented. Seller revenue is gross.
- Product title and file changes are not versioned into order history; paid price is snapshotted.
- Reconciliation only examines recent checkout sessions and refunds; older anomalies require manual review.
- A single Next.js process has a CPU-bound ceiling. Multi-replica deployment is supported operationally but no process manager is bundled.
- Windows builds can emit non-fatal standalone tracing warnings; build the production image on Linux.

## Screenshots

|                                             |                                            |
| ------------------------------------------- | ------------------------------------------ |
| ![Storefront](screenshots/shop.png)         | ![Product detail](screenshots/product.png) |
| ![Cart](screenshots/cart.png)               | ![Seller studio](screenshots/studio.png)   |
| ![New product](screenshots/new_product.png) | ![Orders](screenshots/orders.png)          |

## License

MIT
