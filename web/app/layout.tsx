import type { Metadata } from "next";
import { JetBrains_Mono, League_Spartan } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

const spartan = League_Spartan({ subsets: ["latin"], weight: ["400", "600", "700", "800", "900"], variable: "--font-spartan" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-jetbrains" });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.RENDER_EXTERNAL_URL || "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Carrot · Events that pay the whole crew",
  description: "Share the carrot or get the stick. Event tickets on Cardano with escrowed revenue and an automatic staff split.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-touch-icon.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "Carrot",
    description: "Share the carrot or get the stick.",
    images: [{ url: "/brand/carrot-compartir.png", width: 1200, height: 630, alt: "Carrot, built on Cardano" }],
  },
  twitter: { card: "summary_large_image", images: ["/brand/carrot-compartir.png"] },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${spartan.variable} ${mono.variable}`}>
      <body>
        <WalletProvider>
          <Header />
          <main className="container">{children}</main>
          <footer className="footer">
            <div className="container">
              <span>© 2026 Carrot</span>
            </div>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
