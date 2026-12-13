import type { ReactNode } from "react";
import { tabTitle } from "@/lib/site";

export const metadata = { title: tabTitle("Sign in") };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
