"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CORE_MODULES } from "@/config/landing-data";
import { useAuthStatus } from "@/lib/auth/use-auth-status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type CategoryFilter = "All" | "Manufacturing" | "Retail" | "Services";

const CATEGORIES: CategoryFilter[] = [
  "All",
  "Manufacturing",
  "Retail",
  "Services",
];

const BAR_TONE_CLASSES = {
  amber: "bg-[#F9AB00]",
  cyan: "bg-[#20BEFF]",
  emerald: "bg-[#188038] dark:bg-emerald-400",
};

export function ModulesSection() {
  const [filter, setFilter] = useState<CategoryFilter>("All");
  const [barsRevealed, setBarsRevealed] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const { checked, signedIn } = useAuthStatus();

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      const raf = window.requestAnimationFrame(() => setBarsRevealed(true));
      return () => window.cancelAnimationFrame(raf);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setBarsRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function handleSelectCategory(category: CategoryFilter) {
    setFilter(category);
    setBarsRevealed(false);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => setBarsRevealed(true), 40);
    });
  }

  const visibleModules = useMemo(() => {
    if (filter === "All") {
      return CORE_MODULES.filter((mod) => mod.categories.includes("All"));
    }
    return CORE_MODULES.filter((mod) => mod.categories.includes(filter));
  }, [filter]);

  return (
    <section ref={sectionRef} id="modules" className="py-20 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header row inspired by clean editorial benchmark grids */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              Discover the modules built into your workspace
            </h2>
            <p className="mt-2 text-base text-muted-foreground">
              Every module is shaped around your business by bespoke AI and backed
              by precision financial controls.
            </p>
          </div>

          <Button variant="outline" asChild className="self-start sm:self-auto">
            {checked && signedIn ? (
              <Link href="/dashboard">
                Open Workspaces
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link href="/signup?plan=trial">
                Explore free trial
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </Button>
        </div>

        {/* Pill Filter Bar */}
        <div
          className="mt-8 flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Filter modules by business category"
        >
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => handleSelectCategory(category)}
              className={cn(
                "rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === category
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {category === "All" ? "All modules" : category}
            </button>
          ))}
        </div>

        {/* Clean 4-column module grid — zero icon boxes above headings */}
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {visibleModules.map((mod, modIdx) => (
            <article
              key={mod.id}
              className="flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/30"
            >
              <div>
                <h3 className="text-base font-semibold text-foreground">
                  {mod.name}
                </h3>
                <p className="mt-1.5 min-h-[40px] text-xs leading-relaxed text-muted-foreground">
                  {mod.summary}
                </p>

                <div className="mt-4 space-y-3 border-t border-border pt-4">
                  {mod.metrics.map((metric, mIdx) => (
                    <div key={metric.label}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-muted-foreground">
                          {metric.label}
                        </span>
                        <span className="font-mono text-[11px] font-medium text-foreground">
                          {metric.value}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-1000 ease-out",
                            BAR_TONE_CLASSES[metric.tone]
                          )}
                          style={{
                            width: barsRevealed ? `${metric.fillPercent}%` : "0%",
                            transitionDelay: `${modIdx * 60 + mIdx * 110}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <p className="mt-5 border-t border-border pt-3 text-[11px] text-muted-foreground">
                {mod.scopeNote}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
