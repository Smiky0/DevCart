/**
 * Convert an R2 storage key to a full public URL.
 * Falls back to the key as-is if NEXT_PUBLIC_IMAGE_HOST is not set.
 */
export function getImageUrl(storageKey: string): string {
    const host = process.env.NEXT_PUBLIC_IMAGE_HOST;
    if (!host) return storageKey;
    // Trim leading slashes so a key like "/uploads/x.png" cannot produce
    // "https://host//uploads/x.png". A doubled slash is a distinct cache key
    // in front of a CDN, so it silently doubles origin fetches.
    const key = storageKey.replace(/^\/+/, "");
    return `${host.replace(/\/+$/, "")}/${key}`;
}

/**
 * Format a price stored as integer cents as a dollar amount string,
 * e.g. 1999 -> "19.99".
 */
export function formatPrice(cents: number): string {
    return (cents / 100).toFixed(2);
}
