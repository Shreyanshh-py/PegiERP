"use client";

import Link from "next/link";
import { useAuthStatus } from "@/lib/auth/use-auth-status";
import { Button } from "@/components/ui/button";

export function HeroCta() {
  const { checked, signedIn } = useAuthStatus();

  if (checked && signedIn) {
    return (
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <Button size="lg" asChild>
          <Link href="/dashboard">Open Workspaces</Link>
        </Button>
        <Button variant="outline" size="lg" asChild>
          <Link href="/onboarding">Create New ERP</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
      <Button size="lg" asChild>
        <Link href="/signup?plan=trial">Start free trial</Link>
      </Button>
      <Button variant="outline" size="lg" asChild>
        <Link href="#live-showcase">Explore showcase</Link>
      </Button>
    </div>
  );
}
