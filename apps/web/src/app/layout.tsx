import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Contexta — Click anywhere on your screen. Understand everything.",
  description:
    "Always-on-top floating desktop AI assistant that captures text, URLs, regions, or screens and expands meaning with interactive Q&A.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen bg-[#07090f] text-slate-100">
        {children}
      </body>
    </html>
  );
}

