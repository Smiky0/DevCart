"use client";

import { setUserBanned } from "@/server/actions/admin";
import { ProhibitIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

interface AdminUserActionsProps {
    userId: string;
    banned: boolean;
    isAdmin: boolean;
}

export default function AdminUserActions({
    userId,
    banned,
    isAdmin,
}: AdminUserActionsProps) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [banning, setBanning] = useState(false);
    const [reason, setReason] = useState("");

    const run = (nextBanned: boolean, nextReason?: string) => {
        startTransition(async () => {
            const result = await setUserBanned(userId, nextBanned, nextReason);
            setBanning(false);
            setReason("");
            if (result.success) {
                toast.success(result.message);
                router.refresh();
            } else {
                toast.error(result.message);
            }
        });
    };

    if (isAdmin) {
        return <span className="text-xs text-muted">Protected</span>;
    }

    return (
        <>
            {banned ? (
                <button
                    type="button"
                    disabled={isPending}
                    onClick={() => run(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-success/20 bg-success/5 px-3 py-2 text-xs font-semibold text-success transition-colors hover:bg-success/10 disabled:opacity-50"
                >
                    <ShieldCheckIcon size={14} weight="bold" />
                    Reinstate
                </button>
            ) : (
                <button
                    type="button"
                    disabled={isPending}
                    onClick={() => setBanning(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
                >
                    <ProhibitIcon size={14} weight="bold" />
                    Suspend
                </button>
            )}

            {banning ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 backdrop-blur-sm"
                    onClick={() => !isPending && setBanning(false)}
                >
                    <div
                        className="mx-4 w-full max-w-95 rounded-2xl border border-border/40 bg-surface p-6 shadow-[0_24px_80px_-12px_rgba(0,0,0,0.2)]"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h3 className="mb-1.5 text-base font-semibold text-foreground">
                            Suspend this user?
                        </h3>
                        <p className="text-sm leading-relaxed text-muted">
                            All active sessions are revoked immediately. The user cannot
                            create new sessions until reinstated.
                        </p>
                        <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-muted">
                            Reason
                            <textarea
                                value={reason}
                                onChange={(event) => setReason(event.target.value)}
                                maxLength={500}
                                rows={3}
                                className="mt-2 w-full rounded-xl border border-border/60 bg-background px-3 py-2 text-sm font-normal normal-case tracking-normal text-foreground outline-none focus:border-primary"
                                placeholder="Optional internal note"
                            />
                        </label>
                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setBanning(false)}
                                disabled={isPending}
                                className="rounded-lg px-4 py-2 text-sm font-medium text-foreground/80 outline outline-foreground/20 transition-colors hover:bg-foreground/4 hover:text-foreground disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => run(true, reason)}
                                disabled={isPending}
                                className="rounded-lg bg-danger px-4 py-2 text-sm font-medium text-surface transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isPending ? "Suspending..." : "Suspend"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
