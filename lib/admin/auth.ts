import { getRegisteredUser } from "@/lib/auth/session";
import { Role } from "@/lib/generated/prisma/enums";
import prisma from "@/lib/prisma";

export interface AdminUser {
    id: string;
    name: string;
    email: string;
}

export async function getAdminUser(): Promise<AdminUser | null> {
    const sessionUser = await getRegisteredUser();
    const userId = sessionUser?.id;
    if (!userId) return null;

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true, role: true },
    });

    if (!user || user.role !== Role.ADMIN) return null;

    return { id: user.id, name: user.name, email: user.email };
}
