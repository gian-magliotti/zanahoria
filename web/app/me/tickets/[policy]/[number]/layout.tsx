import type { Metadata } from "next";
import type { ReactNode } from "react";
import { fetchEvent } from "@/lib/server-events";
import { tabTitle } from "@/lib/site";

type Props = { children: ReactNode; params: Promise<{ policy: string; number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { policy, number } = await params;
  const name = (await fetchEvent(policy))?.name ?? "Ticket";
  return { title: tabTitle(`${name} #${number}`) };
}

export default function Layout({ children }: Props) {
  return children;
}
