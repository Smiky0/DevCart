import AdminUserActions from "@/components/admin/AdminUserActions";
import { getAdminUser } from "@/lib/admin/auth";
import { listAdminUsers } from "@/lib/admin/queries";
import { formatDateTime } from "@/lib/date";
import { Role } from "@/lib/generated/prisma/enums";
import {
    ArrowLeftIcon,
    MagnifyingGlassIcon,
    UsersIcon,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function AdminUsersPage({
    searchParams,
}: {
    searchParams: Promise<{ q?: string }>;
}) {
    const admin = await getAdminUser();
    if (!admin) notFound();

    const { q } = await searchParams;
    const query = q?.trim() || undefined;
    const users = await listAdminUsers(query);

    return (
        <div className="m-2 py-6 animate-fade-in-up md:m-4">
            <Link
                href="/admin"
                className="group mb-8 inline-flex items-center gap-2 text-sm font-medium text-foreground/80 transition-colors hover:text-primary"
            >
                <ArrowLeftIcon className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                Back to Admin
            </Link>

            <div className="mb-6 mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        User moderation
                    </h1>
                    <p className="mt-1 text-sm text-muted">
                        Suspending a user revokes every active session immediately.
                    </p>
                </div>

                <form method="get" className="flex w-full items-center gap-2 sm:w-auto">
                    <label className="relative flex-1 sm:w-72">
                        <span className="sr-only">Search users</span>
                        <MagnifyingGlassIcon
                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                            size={16}
                        />
                        <input
                            type="search"
                            name="q"
                            defaultValue={query ?? ""}
                            placeholder="Name or email"
                            className="w-full rounded-xl border border-border/60 bg-surface py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-colors focus:border-primary"
                        />
                    </label>
                    <button
                        type="submit"
                        className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-surface transition-colors hover:bg-primary-dark"
                    >
                        Search
                    </button>
                    {query ? (
                        <Link
                            href="/admin/users"
                            className="rounded-xl border border-border/60 px-4 py-2.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-surface-alt"
                        >
                            Clear
                        </Link>
                    ) : null}
                </form>
            </div>

            {users.length === 0 ? (
                <div className="rounded-2xl border border-border/60 bg-surface py-16 text-center shadow-sm">
                    <UsersIcon
                        size={40}
                        weight="duotone"
                        className="mx-auto mb-3 text-muted"
                    />
                    <p className="text-lg text-muted">No users found</p>
                </div>
            ) : (
                <div className="overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-sm">
                    <div className="hidden grid-cols-12 gap-4 border-b border-border/40 bg-surface-alt px-6 py-3 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
                        <span className="col-span-4">User</span>
                        <span className="col-span-2">Role</span>
                        <span className="col-span-2">Orders</span>
                        <span className="col-span-2">Status</span>
                        <span className="col-span-2 text-right">Actions</span>
                    </div>

                    <div className="divide-y divide-border/40">
                        {users.map((user) => (
                            <div
                                key={user.id}
                                className="grid grid-cols-1 gap-3 px-6 py-4 transition-colors hover:bg-primary/5 sm:grid-cols-12 sm:gap-4"
                            >
                                <div className="min-w-0 sm:col-span-4">
                                    <p className="truncate text-sm font-medium text-foreground">
                                        {user.name}
                                    </p>
                                    <p className="truncate text-xs text-muted">
                                        {user.email} · joined{" "}
                                        {formatDateTime(user.createdAt)}
                                    </p>
                                </div>

                                <div className="sm:col-span-2">
                                    <span className="text-xs font-medium text-foreground/80">
                                        {user.role === Role.ADMIN ? "Admin" : "User"}
                                    </span>
                                </div>

                                <div className="sm:col-span-2">
                                    <span className="text-sm text-foreground">
                                        {user.purchaseCount}
                                    </span>
                                </div>

                                <div className="sm:col-span-2">
                                    <span
                                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                            user.banned
                                                ? "bg-danger/10 text-danger"
                                                : "bg-success/10 text-success"
                                        }`}
                                    >
                                        {user.banned ? "Suspended" : "Active"}
                                    </span>
                                    {user.banned && user.banReason ? (
                                        <p
                                            className="mt-1 max-w-40 truncate text-xs text-muted"
                                            title={user.banReason}
                                        >
                                            {user.banReason}
                                        </p>
                                    ) : null}
                                </div>

                                <div className="flex justify-start sm:col-span-2 sm:justify-end">
                                    <AdminUserActions
                                        userId={user.id}
                                        banned={user.banned}
                                        isAdmin={user.role === Role.ADMIN}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
