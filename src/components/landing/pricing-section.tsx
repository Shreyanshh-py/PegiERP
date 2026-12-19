"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { PRICING_TIERS } from "@/config/landing-data";
import { useAuthStatus } from "@/lib/auth/use-auth-status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PricingSection() {
  const { checked, signedIn } = useAuthStatus();

  return (
    <section
      id="pricing"
      className="border-t border-border bg-background py-20 sm:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            Start with a 14-day private trial, elevate when ready
          </h2>
          <p className="mt-2 text-base text-muted-foreground">
            Compose your bespoke ERP with AI, import your records, and experience
            every suite with your leadership team before selecting a plan.
          </p>
        </div>

        {/* Dedicated Free Trial Spotlight Band */}
        <div className="mt-8 flex flex-col justify-between gap-5 rounded-2xl border border-border bg-muted/60 p-6 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base font-semibold text-foreground">
                14-day complimentary trial on every workspace
              </h3>
              <span className="rounded-full bg-[#F9AB00]/20 px-2.5 py-0.5 text-xs font-medium text-foreground">
                No credit card required
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Includes bespoke AI discovery, interactive suite preview, all 7
              core capabilities, and up to 5 executive seats during your trial.
            </p>
          </div>
          <Button asChild className="shrink-0 self-start sm:self-auto">
            {checked && signedIn ? (
              <Link href="/dashboard">Open Workspaces</Link>
            ) : (
              <Link href="/signup?plan=trial">Start free trial</Link>
            )}
          </Button>
        </div>

        {/* 4-Column Pricing Grid with aligned baselines */}
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRICING_TIERS.map((tier) => (
            <div
              key={tier.name}
              className={cn(
                "flex flex-col justify-between rounded-2xl border p-6",
                tier.featured
                  ? "border-foreground bg-card"
                  : "border-border bg-card"
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2 min-h-[24px]">
                  <h3 className="text-base font-semibold text-foreground">
                    {tier.name}
                  </h3>
                  {tier.featured ? (
                    <span className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground">
                      Most popular
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-mono text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                    {tier.price}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {tier.cadence}
                  </span>
                </div>

                <p className="mt-1.5 text-xs font-medium text-[#188038] dark:text-emerald-400">
                  {tier.trialLabel}
                </p>

                <p className="mt-2.5 min-h-[40px] text-xs leading-relaxed text-muted-foreground">
                  {tier.description}
                </p>

                <ul className="mt-5 space-y-2.5 border-t border-border pt-5">
                  {tier.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 text-xs text-foreground"
                    >
                      <Check
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                variant={tier.featured ? "default" : "outline"}
                className="mt-6 w-full"
                asChild
              >
                {checked && signedIn ? (
                  <Link href="/dashboard">Open Workspaces</Link>
                ) : (
                  <Link href={tier.href}>{tier.cta}</Link>
                )}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
