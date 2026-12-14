import * as Sentry from "@sentry/nextjs";

if (typeof window !== "undefined") {
    const init = () => {
        Sentry.init({
            dsn: "https://5c1028cb1cd22c4bedc7b70485323991@o4510928884858880.ingest.de.sentry.io/4510928890495056",

            tracesSampleRate: 0.1,
            enableLogs: true,

            sendDefaultPii: true,

            ignoreErrors: [
                "ResizeObserver loop limit exceeded",
                "Non-Error promise rejection",
                "Network request failed",
            ],
            denyUrls: [/extensions\//i, /^chrome:\/\//i],
        });
    };

    if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(init);
    } else {
        window.setTimeout(init, 1);
    }
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
