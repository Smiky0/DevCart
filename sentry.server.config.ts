import * as Sentry from "@sentry/nextjs";

Sentry.init({
    dsn: "https://5c1028cb1cd22c4bedc7b70485323991@o4510928884858880.ingest.de.sentry.io/4510928890495056",

    tracesSampleRate: 1,

    enableLogs: true,

    sendDefaultPii: true,
});
