export function isOwnedStorageKey(key: string, userId: string): boolean {
    const prefix = `uploads/${userId}/`;
    if (!key.startsWith(prefix)) return false;
    const rest = key.slice(prefix.length);
    return rest.length > 0 && !rest.includes("/") && !rest.includes("..");
}
