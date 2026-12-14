import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export async function getSessionUser() {
    const session = await auth.api.getSession({ headers: await headers() });
    const user = session?.user;
    if (!user || user.banned) return null;
    return user;
}

export async function getRegisteredUser() {
    const user = await getSessionUser();
    if (!user || user.isAnonymous) return null;
    return user;
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;
export type RegisteredUser = NonNullable<Awaited<ReturnType<typeof getRegisteredUser>>>;
