import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { anonymous } from "better-auth/plugins";
import { mergeAnonymousUser } from "@/lib/auth/identity";
import prisma from "@/lib/prisma";

const appUrl = process.env.NEXT_PUBLIC_APP_URL;
const isDevelopment = process.env.NODE_ENV !== "production";
const developmentOrigins = ["http://localhost:3000", "http://127.0.0.1:3000"];
const developmentHosts = developmentOrigins.map((origin) => new URL(origin).host);
const baseURL =
    appUrl && isDevelopment
        ? {
              allowedHosts: [new URL(appUrl).host, ...developmentHosts],
              fallback: appUrl,
          }
        : appUrl;
const trustedOrigins = [
    ...(appUrl ? [appUrl] : []),
    ...(isDevelopment ? developmentOrigins : []),
];
const socialProviders: NonNullable<BetterAuthOptions["socialProviders"]> = {};

if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
    socialProviders.github = {
        clientId: process.env.AUTH_GITHUB_ID,
        clientSecret: process.env.AUTH_GITHUB_SECRET,
    };
}

if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
    socialProviders.google = {
        clientId: process.env.AUTH_GOOGLE_ID,
        clientSecret: process.env.AUTH_GOOGLE_SECRET,
    };
}

export const auth = betterAuth({
    ...(baseURL && { baseURL }),
    ...(trustedOrigins.length > 0 && { trustedOrigins }),
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    socialProviders,
    user: {
        additionalFields: {
            role: {
                type: "string",
                required: false,
                input: false,
            },
            banned: {
                type: "boolean",
                required: false,
                input: false,
                defaultValue: false,
            },
            banReason: {
                type: "string",
                required: false,
                input: false,
            },
        },
    },
    session: {
        expiresIn: 60 * 60 * 24 * 7,
        updateAge: 60 * 60 * 24,
        cookieCache: { enabled: false },
    },
    databaseHooks: {
        session: {
            create: {
                before: async (session) => {
                    const user = await prisma.user.findUnique({
                        where: { id: session.userId },
                        select: { banned: true },
                    });
                    if (user?.banned) {
                        throw new APIError("FORBIDDEN", {
                            message: "This account has been suspended.",
                        });
                    }
                },
            },
        },
    },
    plugins: [
        anonymous({
            disableDeleteAnonymousUser: true,
            onLinkAccount: async ({ anonymousUser, newUser }) => {
                await mergeAnonymousUser(anonymousUser.user.id, newUser.user.id);
            },
        }),
        nextCookies(),
    ],
});

export type AuthSession = typeof auth.$Infer.Session;
