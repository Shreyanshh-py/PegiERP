"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TenantWorkspaceSummary } from "@/components/dashboard/workspace-list";
import { AiCustomizerPanel } from "@/components/erp/ai-customizer-panel";

export function DashboardAiAssistant({
  workspaces,
}: {
  workspaces: TenantWorkspaceSummary[];
}) {
  const router = useRouter();
  const persisted = workspaces.filter((w) => w.status !== "preview");
  const [selectedSlug, setSelectedSlug] = useState(persisted[0]?.slug ?? "");

  if (persisted.length === 0) return null;

  const active =
    persisted.find((w) => w.slug === selectedSlug) ?? persisted[0];

  return (
    <section
      aria-label="AI Customization Assistant"
      className="mt-12 rounded-2xl border border-border bg-card/50 p-6 sm:p-8"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="dash-ai-workspace"
            className="text-xs font-medium text-muted-foreground"
          >
            Target workspace:
          </label>
          <select
            id="dash-ai-workspace"
            value={active.slug}
            onChange={(e) => setSelectedSlug(e.target.value)}
            className="h-9 rounded-full border border-border bg-card px-4 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {persisted.map((ws) => (
              <option key={ws.slug} value={ws.slug}>
                {ws.name} ({ws.slug}.pegierp.com)
              </option>
            ))}
          </select>
        </div>

        <Link
          href={`/w/${active.slug}/settings/ai`}
          className="text-xs font-medium text-foreground underline underline-offset-4"
        >
          Open dedicated AI settings page
        </Link>
      </div>

      <AiCustomizerPanel
        key={active.slug}
        slug={active.slug}
        companyName={active.name}
        onConfigUpdated={() => router.refresh()}
      />
    </section>
  );
}
