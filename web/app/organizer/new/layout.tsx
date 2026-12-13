import type { ReactNode } from "react";
import { tabTitle } from "@/lib/site";

export const metadata = { title: tabTitle("Create an event") };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
