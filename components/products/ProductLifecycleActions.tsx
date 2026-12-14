"use client";

import {
    archiveProduct,
    restoreProduct,
    setProductPublished,
} from "@/server/actions/product";
import {
    ArchiveIcon,
    ArrowCounterClockwiseIcon,
    EyeIcon,
    EyeSlashIcon,
    WarningIcon,
} from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

interface ProductLifecycleActionsProps {
    productId: string;
    isPublished: boolean;
    isArchived: boolean;
}

export default function ProductLifecycleActions({
    productId,
    isPublished,
    isArchived,
}: ProductLifecycleActionsProps) {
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
                        onClick={() => run(() => restoreProduct(productId))}
                        className="p-2 rounded-lg text-muted hover:text-foreground hover:bg-surface-alt transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <ArrowCounterClockwiseIcon size={18} weight="duotone" />
                    </button>
                ) : (
                    <>
                        <button
                            type="button"
                            title={isPublished ? "Unpublish product" : "Publish product"}
                            disabled={isPending}
                            onClick={() =>
                                run(() => setProductPublished(productId, !isPublished))
                            }
                            className="p-2 rounded-lg text-muted hover:text-foreground hover:bg-surface-alt transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isPublished ? (
                                <EyeSlashIcon size={18} weight="duotone" />
                            ) : (
                                <EyeIcon size={18} weight="duotone" />
                            )}
                        </button>
                        <button
                            type="button"
                            title="Archive product"
                            disabled={isPending}
                            onClick={() => setConfirmingArchive(true)}
                            className="p-2 rounded-lg text-red-400 hover:text-danger hover:bg-red-100 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <ArchiveIcon size={18} weight="duotone" />
                        </button>
                    </>
                )}
            </div>

            {confirmingArchive && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 backdrop-blur-sm"
                    onClick={() => !isPending && setConfirmingArchive(false)}
                >
                    <div
                        className="w-full max-w-95 mx-4 rounded-2xl bg-surface border border-border/40 p-6 shadow-[0_24px_80px_-12px_rgba(0,0,0,0.2)]"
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
                            It will be removed from the marketplace. Buyers keep lifetime
                            access to files they already purchased.
                        </p>
                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                onClick={() => setConfirmingArchive(false)}
                                disabled={isPending}
                                className="rounded-lg px-4 py-2 text-sm font-medium text-foreground/80 outline outline-foreground/20 hover:text-foreground hover:bg-foreground/4 transition-colors cursor-pointer disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => run(() => archiveProduct(productId))}
                                disabled={isPending}
                                className="rounded-lg bg-danger px-4 py-2 text-sm font-medium text-surface hover:brightness-110 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isPending ? "Archiving…" : "Archive"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
