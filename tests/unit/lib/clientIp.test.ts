import { afterEach, describe, expect, it } from "vitest";
import { resolveClientIp } from "@/lib/clientIp";

describe("lib/clientIp", () => {
    afterEach(() => {
        delete process.env.TRUST_PROXY_HOPS;
    });

    describe("with no trusted proxy (default)", () => {
        it("ignores the header entirely", () => {
            delete process.env.TRUST_PROXY_HOPS;
            expect(resolveClientIp("203.0.113.7, 70.41.3.18")).toBe("anonymous");
        });

        it("cannot be bypassed by rotating the header", () => {
            delete process.env.TRUST_PROXY_HOPS;
            const seen = new Set(
                Array.from({ length: 50 }, (_, i) => resolveClientIp(`10.0.0.${i}`)),
            );
            expect(seen).toEqual(new Set(["anonymous"]));
        });

        it("returns anonymous for a missing or blank header", () => {
            delete process.env.TRUST_PROXY_HOPS;
            expect(resolveClientIp(null)).toBe("anonymous");
            expect(resolveClientIp(undefined)).toBe("anonymous");
            expect(resolveClientIp("")).toBe("anonymous");
            expect(resolveClientIp("   ")).toBe("anonymous");
        });
    });

    describe("with one trusted proxy", () => {
        it("takes the rightmost entry the proxy appended", () => {
            process.env.TRUST_PROXY_HOPS = "1";
            expect(resolveClientIp("203.0.113.7, 70.41.3.18")).toBe("70.41.3.18");
        });

        it("handles a single-entry chain", () => {
            process.env.TRUST_PROXY_HOPS = "1";
            expect(resolveClientIp("70.41.3.18")).toBe("70.41.3.18");
        });

        it("discards client-forged entries on the left", () => {
            process.env.TRUST_PROXY_HOPS = "1";
            expect(resolveClientIp("1.1.1.1, 2.2.2.2, 70.41.3.18")).toBe("70.41.3.18");
        });

        it("trims whitespace from the resolved entry", () => {
            process.env.TRUST_PROXY_HOPS = "1";
            expect(resolveClientIp("203.0.113.7,   70.41.3.18  ")).toBe("70.41.3.18");
        });
    });

    describe("with two trusted proxies", () => {
        it("takes the second entry from the right", () => {
            process.env.TRUST_PROXY_HOPS = "2";
            expect(resolveClientIp("1.1.1.1, 70.41.3.18, 10.0.0.1")).toBe("70.41.3.18");
        });

        it("shares one bucket when the chain is shorter than the hop count", () => {
            // Trusting the leftmost entry here would hand the rate-limit key
            // back to the client, which is the hole this module closes.
            process.env.TRUST_PROXY_HOPS = "3";
            expect(resolveClientIp("203.0.113.7, 70.41.3.18")).toBe("anonymous");
        });

        it("walks the chain by hop count", () => {
            process.env.TRUST_PROXY_HOPS = "2";
            // client sent a forged entry, then each of the 2 proxies appended
            // the peer it saw: [forged, client, proxy1].
            expect(resolveClientIp("1.1.1.1, 2.2.2.2, 3.3.3.3")).toBe("2.2.2.2");
            // Exactly two entries means both proxy-written hops are present, so
            // the leftmost entry is genuinely the client address.
            expect(resolveClientIp("2.2.2.2, 3.3.3.3")).toBe("2.2.2.2");
        });

        it("refuses to attribute a chain shorter than the hop count", () => {
            process.env.TRUST_PROXY_HOPS = "2";
            expect(resolveClientIp("1.1.1.1")).toBe("anonymous");
        });
    });

    describe("malformed configuration", () => {
        it.each(["abc", "-1", "1.5", "", "  "])(
            "falls back to the safe default for TRUST_PROXY_HOPS=%j",
            (value) => {
                if (value === "") {
                    delete process.env.TRUST_PROXY_HOPS;
                } else {
                    process.env.TRUST_PROXY_HOPS = value;
                }
                expect(resolveClientIp("203.0.113.7")).toBe("anonymous");
            },
        );
    });
});
