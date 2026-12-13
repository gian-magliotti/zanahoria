"use client";
// Client-side half of the route guard (proxy.ts handles the first load): if the
// session is missing or expires, go to the sign-in page and come back here after.
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { useWallet } from "@/lib/wallet";
import { PageSkeleton } from "./skeletons";

export function RequireLogin({ children, skeleton = <PageSkeleton /> }: { children: ReactNode; skeleton?: ReactNode; why?: string }) {
  const { user, loading } = useWallet();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!loading && !user) {
      // window.location (not useSearchParams) so static pages need no Suspense boundary.
      const next = path + window.location.search;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [loading, user, path, router]);

  if (loading || !user) return skeleton;
  return <>{children}</>;
}
