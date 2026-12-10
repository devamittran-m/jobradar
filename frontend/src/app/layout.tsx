import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";

const BASE = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/$/, "");

export const metadata: Metadata = {
  title: { default: "Job Radar", template: "%s · Job Radar" },
  description: "Personal opportunity discovery and application tracking.",
  icons: { icon: `${BASE}/icon.svg`, apple: `${BASE}/icon.svg` },
  manifest: `${BASE}/manifest.webmanifest`,
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1b2333" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
