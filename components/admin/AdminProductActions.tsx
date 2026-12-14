"use client";

import { moderateProduct } from "@/server/actions/admin";
import {
    ArchiveIcon,
    ArrowCounterClockwiseIcon,
    EyeSlashIcon,
    WarningIcon,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

interface AdminProductActionsProps {
    productId: string;
    isPublished: boolean;
    isArchived: boolean;
}

export default function AdminProductActions({
    productId,
    isPublished,
    isArchived,
}: AdminProductActionsProps) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [confirmingArchive, setConfirmingArchive] = useState(false);

    const run = (action: () => Promise<{ success: boolean; message: string }>) => {
        startTransition(async () => {
            const result = await action();
            setConfirmingArchive(false);
            if (result.success) {
                toast.success(result.message);
                router.refresh();
            } else {
                toast.error(result.message);
            }
        });
    };

    return (
        <>
            <div className="flex items-center justify-end gap-1">
                {isArchived ? (
                    <button
                        type="button"
                        title="Restore product"
                        disabled={isPending}
                        onClick={() => run(() => moderateProduct(productId, "restore"))}
                        className="rounded-lg p-2 text-muted transition-colors hover:bg-surface-alt hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <ArrowCounterClockwiseIcon size={18} weight="duotone" />
                    </button>
                ) : (
                    <>
                        {isPublished ? (
                            <button
                                type="button"
                                title="Unpublish product"
                                disabled={isPending}
                                onClick={() =>
                                    run(() => moderateProduct(productId, "unpublish"))
                                }
                                className="rounded-lg p-2 text-muted transition-colors hover:bg-surface-alt hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <EyeSlashIcon size={18} weight="duotone" />
                            </button>
                        ) : null}
                        <button
                            type="button"
                            title="Archive product"
                            disabled={isPending}
                            onClick={() => setConfirmingArchive(true)}
                            className="rounded-lg p-2 text-red-400 transition-colors hover:bg-red-100 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <ArchiveIcon size={18} weight="duotone" />
                        </button>
                    </>
                )}
            </div>

            {confirmingArchive ? (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 backdrop-blur-sm"
                    onClick={() => !isPending && setConfirmingArchive(false)}
                >
                    <div
                        className="mx-4 w-full max-w-95 rounded-2xl border border-border/40 bg-surface p-6 shadow-[0_24px_80px_-12px_rgba(0,0,0,0.2)]"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-danger/8">
                            <WarningIcon
                                className="text-danger"
                                size={22}
                                weight="duotone"
                            />
                        </div>
                        <h3 className="mb-1.5 text-base font-semibold text-foreground">
                            Archive this product?
                        </h3>
                        <p className="text-sm leading-relaxed text-muted">
                            It leaves the marketplace immediately. Existing buyers keep
                            their downloads, and the seller can restore it later.
                        </p>
                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setConfirmingArchive(false)}
                                disabled={isPending}
                                className="rounded-lg px-4 py-2 text-sm font-medium text-foreground/80 outline outline-foreground/20 transition-colors hover:bg-foreground/4 hover:text-foreground disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    run(() => moderateProduct(productId, "archive"))
                                }
                                disabled={isPending}
                                className="rounded-lg bg-danger px-4 py-2 text-sm font-medium text-surface transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isPending ? "Archiving…" : "Archive"}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </>
    );
}
