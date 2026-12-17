export function isOwnedStorageKey(key: string, userId: string): boolean {
    const prefix = `uploads/${userId}/`;
    if (!key.startsWith(prefix)) return false;
    const rest = key.slice(prefix.length);
    return rest.length > 0 && !rest.includes("/") && !rest.includes("..");
}

/**
 * Temp-namespace keys are the only keys a client may submit. They are issued
 * by POST /api/upload and promoted to `uploads/<userId>/` by the server when
 * the listing is created.
 */
export function isTempStorageKey(key: string, userId: string): boolean {
    const prefix = `temp/${userId}/`;
    if (!key.startsWith(prefix)) return false;
    const rest = key.slice(prefix.length);
    return rest.length > 0 && !rest.includes("/") && !rest.includes("..");
}
