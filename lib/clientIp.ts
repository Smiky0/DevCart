/**
 * Resolve a rate-limiting client key from proxy headers.
 *
 * WHY THIS EXISTS
 * ---------------
 * `X-Forwarded-For` is a client-controlled header. Anyone can send
 * `X-Forwarded-For: <random>` on every request, so keying a rate limiter
 * directly on it means the limiter can be bypassed indefinitely. That was the
 * behaviour in `app/api/products/route.ts` before this module existed.
 *
 * HOW IT WORKS
 * ------------
 * A trustworthy proxy appends the address of the machine that connected to it
 * to the END of the chain, and overwrites any client-supplied value. So the
 * RIGHT-most entries are the ones we control, while the left-most entries are
 * whatever the client claimed.
 *
 * `TRUST_PROXY_HOPS` is how many proxies sit in front of this app:
 *
 *   0  (default) no proxy. The header is ignored entirely, because every
 *      value in it is attacker-controlled. Behaves like a direct connection.
 *   1  one proxy (nginx, Cloudflare, a single ALB). Take the right-most
 *      entry, which that proxy wrote.
 *   N  N proxies. Take the Nth entry from the right.
 *
 * Setting this HIGHER than the real number of proxies is the unsafe direction:
 * clients then get to influence the returned value. When in doubt use 0, or
 * the exact known hop count.
 *
 * If the chain is shorter than the configured hop count the hop we expected our
 * own proxy to write is not there, so nothing in the header can be attributed
 * to a real proxy hop. Returning the left-most entry in that case would hand
 * the decision back to the client, which is the hole this module exists to
 * close. Such requests share the anonymous bucket instead.
 */

const DEFAULT_TRUSTED_HOPS = 0;

/** Number of proxies that append to X-Forwarded-For before this app. */
function trustedHops(): number {
    const raw = process.env.TRUST_PROXY_HOPS;
    if (!raw) return DEFAULT_TRUSTED_HOPS;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) return DEFAULT_TRUSTED_HOPS;
    return parsed;
}

/**
 * The client address to use for rate-limit bucketing.
 *
 * @param forwardedFor raw `x-forwarded-for` header value, if present
 * @returns a stable string; never empty
 */
export function resolveClientIp(forwardedFor: string | null | undefined): string {
    const hops = trustedHops();

    if (!forwardedFor || forwardedFor.trim() === "") {
        return "anonymous";
    }

    if (hops === 0) {
        // No trusted proxy: the entire header is client-supplied, so ignoring
        // it is the only safe option. Every such caller shares one bucket,
        // which is intentional: it makes an untrusted-header flood a single
        // rate-limited entity instead of unlimited identities.
        return "anonymous";
    }

    const chain = forwardedFor
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);

    if (chain.length === 0) return "anonymous";

    // Walk from the right: chain[n-1] is the hop our own proxy recorded.
    // hops === 1 means we take chain[chain.length - 1].
    // hops === 2 means chain[chain.length - 2], etc.
    const index = chain.length - hops;

    // Fewer entries than trusted hops means the chain does not reach us, so
    // every remaining value is client-supplied. Fall back to one shared bucket
    // rather than trusting it.
    if (index < 0) return "anonymous";

    const resolved = chain[index];

    return resolved.length > 0 ? resolved : "anonymous";
}
