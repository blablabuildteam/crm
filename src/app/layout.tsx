import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

// Intern systeem: nooit in zoekmachines (ook de loginpagina niet).
export const metadata: Metadata = {
  title: "blablabuild CRM", description: "Het CRM van blablabuild: sourcen, benaderen en opvolgen",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="nl" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="grain min-h-full font-sans">{children}</body>
    </html>
  );
}
