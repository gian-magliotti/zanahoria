import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, League_Spartan } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { GridBackground } from "@/components/grid-background";
import { Prefetch } from "@/components/prefetch";
import { Header } from "@/components/header";
import { Scrollbar } from "@/components/scrollbar";
import { WalletStatus } from "@/components/wallet-status";
import { DESCRIPTION, pageMetadata, SITE_URL } from "@/lib/site";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

const spartan = League_Spartan({ subsets: ["latin"], weight: ["400", "600", "700", "800", "900"], variable: "--font-spartan" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata({ description: DESCRIPTION, path: "/" }),
  // Each public page sets its own; a private page must not claim to be the home.
  alternates: undefined,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fffdf7" },
    { media: "(prefers-color-scheme: dark)", color: "#1f1f1f" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${spartan.variable} ${mono.variable}`}>
      <body>
        <GridBackground />
        <a className="skip-link" href="#content">
          Skip to content
        </a>
        <WalletProvider>
          <Prefetch />
          <Header />
          <WalletStatus />
          <main id="content" tabIndex={-1} className="container">{children}</main>
          <footer className="footer">
            <div className="container">
              <span>© 2026 Carrot</span>
              <nav aria-label="Footer">
                <Link href="/how-it-works">How it works</Link>
                <Link href="/terms">Terms</Link>
                <Link href="/privacy">Privacy</Link>
              </nav>
            </div>
          </footer>
        </WalletProvider>
        <Scrollbar />
      </body>
    </html>
  );
}
