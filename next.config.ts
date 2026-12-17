import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const imageHostUrl = process.env.NEXT_PUBLIC_IMAGE_HOST
    ? new URL(process.env.NEXT_PUBLIC_IMAGE_HOST)
    : null;

const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isProduction ? [] : ["'unsafe-eval'"]),
    "https://js.stripe.com",
    "https://va.vercel-scripts.com",
].join(" ");

const imgSrc = [
    "'self'",
    "blob:",
    "data:",
    "https://*.r2.dev",
    ...(imageHostUrl ? [imageHostUrl.origin] : []),
    "https://avatars.githubusercontent.com",
    "https://lh3.googleusercontent.com",
].join(" ");

const connectSrc = [
    "'self'",
    "https://api.stripe.com",
    "https://sentry.io",
    "https://*.ingest.sentry.io",
    "https://*.vercel-insights.com",
].join(" ");

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
    ...(imageHostUrl
        ? [
              {
                  protocol:
                      imageHostUrl.protocol === "http:"
                          ? ("http" as const)
                          : ("https" as const),
                  hostname: imageHostUrl.hostname,
                  pathname: "/uploads/**",
              },
          ]
        : []),
    {
        protocol: "https",
        hostname: "*.r2.dev",
    },
];

const nextConfig: NextConfig = {
    output: "standalone",

    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    {
                        key: "X-Frame-Options",
                        value: "SAMEORIGIN",
                    },
                    {
                        key: "X-Content-Type-Options",
                        value: "nosniff",
                    },
                    {
                        key: "Referrer-Policy",
                        value: "strict-origin-when-cross-origin",
                    },
                    {
                        key: "Permissions-Policy",
                        value: "camera=(), microphone=(), geolocation=()",
                    },
                    {
                        key: "Strict-Transport-Security",
                        value: "max-age=63072000; includeSubDomains; preload",
                    },
                    {
                        key: "X-DNS-Prefetch-Control",
                        value: "on",
                    },
                    {
                        key: "Content-Security-Policy",
                        value: [
                            "default-src 'self'",
                            `script-src ${scriptSrc}`,
                            "worker-src 'self' blob:",
                            "style-src 'self' 'unsafe-inline'",
                            `img-src ${imgSrc}`,
                            "font-src 'self'",
                            `connect-src ${connectSrc}`,
                            "frame-src 'self' https://js.stripe.com",
                            "frame-ancestors 'self'",
                        ].join("; "),
                    },
                ],
            },
        ];
    },
    images: {
        minimumCacheTTL: 60 * 60 * 24 * 30,
        remotePatterns,
    },
    experimental: {
        optimizePackageImports: ["@phosphor-icons/react"],
        serverActions: {
            bodySizeLimit: "10mb",
        },
        // Client router cache: reuse dynamic RSC payloads on back/forward
        // navigation for 30s, matching the catalog HTTP cache window.
        // Server-action mutations call revalidatePath, which purges this
        // cache for the affected routes.
        staleTimes: {
            dynamic: 30,
            static: 300,
        },
    },
};

export default withSentryConfig(nextConfig, {
    org: "smik-6j",

    project: "devcart-nextjs",

    silent: !process.env.CI,

    widenClientFileUpload: true,

    tunnelRoute: "/monitoring",

    webpack: {
        automaticVercelMonitors: true,

        treeshake: {
            removeDebugLogging: true,
        },
    },
});
