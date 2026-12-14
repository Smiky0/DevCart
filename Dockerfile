# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_IMAGE_HOST=https://cdn.example.com
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_IMAGE_HOST=$NEXT_PUBLIC_IMAGE_HOST \
    DATABASE_URL=postgresql://postgres:postgres@localhost:5432/devcart \
    AUTH_SECRET=build-only-secret \
    UPSTASH_REDIS_REST_URL=https://ci.upstash.io \
    UPSTASH_REDIS_REST_TOKEN=ci-build-token \
    R2_ACCOUNT_ID=ci-account \
    R2_ACCESS_KEY_ID=ci-access-key \
    R2_SECRET_ACCESS_KEY=ci-secret-key \
    R2_PUBLIC_BUCKET=ci-public \
    R2_PRIVATE_BUCKET=ci-private \
    STRIPE_SECRET_KEY=sk_test_ci \
    STRIPE_WEBHOOK_SECRET=whsec_ci
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
