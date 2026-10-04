import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import prisma from "./prisma";

// `signOut` is intentionally not re-exported: the sign-out button uses the
// client-side helper from "next-auth/react".
export const { handlers, auth, signIn } = NextAuth({
    adapter: PrismaAdapter(prisma),
    providers: [GitHub, Google],
    pages: { signIn: "/signin" },
    callbacks: {
        async session({ session }) {
            if (session.user) {
                session.user.id = session.userId;
            }
            return session;
        },
    },
});
