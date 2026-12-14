import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";

const geistSans = Geist({
    variable: "--font-geist-sans",
    subsets: ["latin"],
});

const geistMono = Geist_Mono({
    variable: "--font-geist-mono",
    subsets: ["latin"],
});

export const metadata: Metadata = {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
    title: {
        default: "DevCart — Digital Marketplace",
        template: "%s | DevCart",
    },
    description: "Discover and sell digital products on DevCart",
    openGraph: {
        type: "website",
        siteName: "DevCart",
        title: "DevCart — Digital Marketplace",
        description: "Discover and sell digital products on DevCart",
    },
    twitter: {
        card: "summary_large_image",
        title: "DevCart — Digital Marketplace",
        description: "Discover and sell digital products on DevCart",
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en">
            <body
                className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen`}
            >
                <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pb-16 animate-fade-in-up">
                    {children}
                </main>
                <Analytics />
            </body>
        </html>
    );
}
