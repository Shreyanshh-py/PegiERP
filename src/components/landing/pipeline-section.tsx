"use client";

import { useState } from "react";
import { PIPELINE_STAGES } from "@/config/landing-data";
import { cn } from "@/lib/utils";

function formatArtifactHighlights(rawBody: string): [string, string][] {
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    return Object.entries(parsed).map(([k, v]) => {
      const label = k.replace(/_/g, " ");
      const formattedVal = Array.isArray(v)
        ? v.join(", ")
        : typeof v === "object" && v !== null
          ? Object.values(v).join(" · ")
          : String(v);
      return [label, formattedVal];
    });
  } catch {
    return [["Summary", rawBody]];
  }
}

export function PipelineSection() {
  const [activeIndex, setActiveIndex] = useState(0);
  const currentStage = PIPELINE_STAGES[activeIndex] ?? PIPELINE_STAGES[0];
  const highlights = formatArtifactHighlights(currentStage.artifactBody);

  return (
    <section
      id="how-it-works"
      className="border-t border-border bg-muted/40 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            How PEGIERP transforms your vision into a bespoke command center
          </h2>
          <p className="mt-2 text-base text-muted-foreground">
            Every private workspace passes through intelligent discovery,
            executive verification, and refined tailoring before launch.
          </p>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-start">
          {/* Interactive 7-Stage Step List */}
          <ol className="min-w-0 divide-y divide-border rounded-2xl border border-border bg-card lg:col-span-7">
            {PIPELINE_STAGES.map((stage, idx) => {
              const isActive = idx === activeIndex;
              return (
                <li key={stage.step}>
                  <button
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={cn(
                      "flex w-full items-start gap-4 px-5 py-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive ? "bg-muted/70" : "hover:bg-muted/40"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 font-mono text-xs font-semibold",
                        isActive ? "text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {stage.step}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">
                        {stage.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {stage.summary}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Sticky Stage Summary Card (clean executive highlights, zero raw JSON) */}
          <div className="min-w-0 lg:sticky lg:top-24 lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
                <span className="text-xs font-semibold text-foreground">
                  Stage {currentStage.step}: {currentStage.title}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                  {currentStage.artifactLabel}
                </span>
              </div>

              <div className="divide-y divide-border bg-[#181A20] px-5 py-2 text-[#E8EAED]">
                {highlights.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                  >
                    <span className="capitalize text-[#9AA0A6]">{label}</span>
                    <span className="font-mono font-medium text-white">
                      {value}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-border px-5 py-4 text-xs leading-relaxed text-muted-foreground">
                {currentStage.summary}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
