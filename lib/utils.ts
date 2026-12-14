export function getImageUrl(storageKey: string): string {
    if (/^https?:\/\//i.test(storageKey)) return storageKey;
    const host = process.env.NEXT_PUBLIC_IMAGE_HOST;
    if (!host) return storageKey;
    const key = storageKey.replace(/^\/+/, "");
    return `${host.replace(/\/+$/, "")}/${key}`;
}
