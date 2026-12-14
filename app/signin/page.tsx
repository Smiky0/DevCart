import SignInButtons from "@/components/auth/SignInButtons";
import { getEnabledAuthProviders } from "@/lib/authProviders";
import Image from "next/image";

export const dynamic = "force-dynamic";

export default function SignInPage() {
    const providers = getEnabledAuthProviders();

    return (
        <div className="fixed inset-0 bg-surface-alt z-100 flex items-center justify-center overflow-hidden">
            <Image
                src={"/signin_bg.JPG"}
                alt="background"
                fill
                priority
                quality={80}
                sizes="100vw"
                className="absolute inset-0 object-cover"
            />
            <div className="absolute inset-0 bg-foreground/30 " />

            <div className="relative z-10 w-full max-w-sm mx-4">
                <div className="rounded-2xl bg-surface/80 backdrop-blur-xl shadow-2xl shadow-black/20 px-8 py-10 text-center">
                    <h1 className="text-3xl font-bold tracking-tight text-gray-900">
                        Dev<span className="text-primary">Cart</span>
                    </h1>
                    <p className="mt-1 text-sm text-gray-500">Digital Marketplace</p>

                    <div className="my-6 border-t border-foreground/20" />

                    <p className="mb-6 text-sm font-medium text-gray-700">
                        Sign in to continue
                    </p>

                    <SignInButtons providers={providers} />

                    <p className="mt-6 text-xs text-muted">
                        By signing in, you agree to our Terms of Service
                    </p>
                </div>
            </div>
        </div>
    );
}
