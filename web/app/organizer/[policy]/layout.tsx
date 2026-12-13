import type { Metadata } from "next";
import type { ReactNode } from "react";
import { fetchEvent } from "@/lib/server-events";
import { tabTitle } from "@/lib/site";

type Props = { children: ReactNode; params: Promise<{ policy: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { policy } = await params;
  const name = (await fetchEvent(policy))?.name ?? "event";
  return { title: tabTitle(`Manage ${name}`) };
}

export default function Layout({ children }: Props) {
  return children;
}
