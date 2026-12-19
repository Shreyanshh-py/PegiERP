"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";

export function AppNav({
  active,
  canCreateErp = true,
}: {
  active: "dashboard" | "onboarding" | "profile";
  canCreateErp?: boolean;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const linkClass = (tab: typeof active) =>
    tab === active
      ? "text-sm font-semibold text-foreground"
      : "text-sm font-medium text-muted-foreground hover:text-foreground transition-colors";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className="text-xl font-bold tracking-[-0.03em] text-foreground"
          >
            pegierp
          </Link>
          <nav
            aria-label="Workspace navigation"
            className="hidden items-center gap-6 md:flex"
          >
            <Link href="/dashboard" className={linkClass("dashboard")}>
              Workspaces
            </Link>
            {canCreateErp && (
              <Link href="/onboarding" className={linkClass("onboarding")}>
                New ERP
              </Link>
            )}
            <Link href="/profile" className={linkClass("profile")}>
              Profile
            </Link>
          </nav>
        </div>

        <div className="hidden items-center gap-2.5 md:flex">
          <ThemeToggle />
          {canCreateErp && (
            <Button size="sm" asChild>
              <Link href="/onboarding">Create ERP</Link>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <ThemeToggle />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {mobileOpen ? (
        <div className="border-t border-border bg-card px-4 py-4 md:hidden">
          <nav
            aria-label="Mobile workspace navigation"
            className="flex flex-col space-y-1.5"
          >
            <Link
              href="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              Workspaces
            </Link>
            {canCreateErp && (
              <Link
                href="/onboarding"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                New ERP
              </Link>
            )}
            <Link
              href="/profile"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              Profile
            </Link>
            {canCreateErp && (
              <div className="pt-2">
                <Button asChild className="w-full">
                  <Link href="/onboarding" onClick={() => setMobileOpen(false)}>
                    Create ERP
                  </Link>
                </Button>
              </div>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
