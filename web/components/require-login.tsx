"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useWallet } from "@/lib/wallet";
import { Loading } from "./ui";

export function RequireLogin({ children, why }: { children: ReactNode; why?: string }) {
  const { user, loading } = useWallet();
  const path = usePathname();
  if (loading) return <Loading what="Checking your session" />;
  if (!user) {
    return (
      <div className="card stack" style={{ maxWidth: 520 }}>
        <h2>Sign in first</h2>
        <p>{why ?? "This page needs your wallet."}</p>
        <div>
          <Link className="btn primary" href={`/login?next=${encodeURIComponent(path)}`}>
            Sign in
          </Link>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
