import type { Metadata } from "next";
import { JetBrains_Mono, League_Spartan } from "next/font/google";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { CHAIN_MODE } from "@/lib/config";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

const spartan = League_Spartan({ subsets: ["latin"], weight: ["400", "600", "700", "800", "900"], variable: "--font-spartan" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "Carrot — on-chain event ticketing",
  description: "Event tickets on Cardano with escrowed revenue and an automatic staff split.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${spartan.variable} ${mono.variable}`}>
      <body>
        <WalletProvider>
          <Header />
          {CHAIN_MODE === "mock" && (
            <div className="notice warn" style={{ borderWidth: "0 0 3px", textAlign: "center", fontSize: "0.8rem" }}>
              Demo mode: transactions run on an in-memory chain until the Cardano SDK is wired in.
            </div>
          )}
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
