export type AuthProviderId = "github" | "google";

export interface AuthProviderOption {
    id: AuthProviderId;
    label: string;
}

export function getEnabledAuthProviders(): AuthProviderOption[] {
    const providers: AuthProviderOption[] = [];

    if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
        providers.push({ id: "github", label: "GitHub" });
    }
    if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
        providers.push({ id: "google", label: "Google" });
    }

    return providers;
}
