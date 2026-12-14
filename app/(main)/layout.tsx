import Navbar from "@/components/navigation/Navbar";
import ToastProvider from "@/components/ToastProvider";

export default function MainLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <>
            <Navbar />
            <main>{children}</main>
            <ToastProvider />
        </>
    );
}
