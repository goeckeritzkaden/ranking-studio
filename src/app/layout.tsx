import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ranking Studio",
  description: "Turn clips into polished vertical ranking videos in minutes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-bg text-fg">
        {children}
        <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "#1c1f26", border: "1px solid #2a2e37", color: "#eceef3" } }} />
      </body>
    </html>
  );
}
