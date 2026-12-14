const DEFAULT_TRUSTED_HOPS = 0;

function trustedHops(): number {
    const raw = process.env.TRUST_PROXY_HOPS;
    if (!raw) return DEFAULT_TRUSTED_HOPS;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) return DEFAULT_TRUSTED_HOPS;
    return parsed;
}

export function resolveClientIp(forwardedFor: string | null | undefined): string {
    const hops = trustedHops();

    if (!forwardedFor || forwardedFor.trim() === "") {
        return "anonymous";
    }

    if (hops === 0) {
        return "anonymous";
    }

    const chain = forwardedFor
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);

    if (chain.length === 0) return "anonymous";

    const index = chain.length - hops;

    if (index < 0) return "anonymous";

    const resolved = chain[index];

    return resolved.length > 0 ? resolved : "anonymous";
}
