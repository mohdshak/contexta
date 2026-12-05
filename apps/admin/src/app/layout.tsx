import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Contexta Super Admin — Unified Control Plane",
  description:
    "Operations console connecting Contexta Web App, Desktop clients, Firebase, Stripe billing, and Gemini AI.",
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

