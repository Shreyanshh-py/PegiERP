"use client";

import Link from "next/link";
import { useAuthStatus } from "@/lib/auth/use-auth-status";
import { Button } from "@/components/ui/button";

export function Footer() {
  const { checked, signedIn } = useAuthStatus();

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 border-b border-border pb-12 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
              An intelligent ERP crafted around how you actually operate
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Begin your 14-day complimentary trial with no card required,
              review your AI-tailored workspace, and launch in minutes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {checked && signedIn ? (
              <>
                <Button size="lg" asChild>
                  <Link href="/dashboard">Open Workspaces</Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link href="/onboarding">Create New ERP</Link>
                </Button>
              </>
            ) : (
              <>
                <Button size="lg" asChild>
                  <Link href="/signup?plan=trial">Start free trial</Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link href="/login">Sign in</Link>
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-6 pt-8 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-bold tracking-[-0.02em] text-foreground">
              pegierp
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Your Business. Your Workflow. Your ERP.
            </p>
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-6 text-xs font-medium text-muted-foreground"
          >
            <Link href="/#modules" className="hover:text-foreground">
              Modules
            </Link>
            <Link href="/#how-it-works" className="hover:text-foreground">
              How it works
            </Link>
            <Link href="/#architecture" className="hover:text-foreground">
              Intelligence
            </Link>
            <Link href="/#pricing" className="hover:text-foreground">
              Pricing
            </Link>
            <Link href="/docs" className="hover:text-foreground">
              Docs
            </Link>
            <Link href="/faq" className="hover:text-foreground">
              FAQ
            </Link>
            {checked && signedIn ? (
              <Link href="/dashboard" className="hover:text-foreground">
                Workspaces
              </Link>
            ) : (
              <>
                <Link href="/signup" className="hover:text-foreground">
                  Create account
                </Link>
                <Link href="/login" className="hover:text-foreground">
                  Sign in
                </Link>
              </>
            )}
          </nav>
        </div>
      </div>
    </footer>
  );
}
