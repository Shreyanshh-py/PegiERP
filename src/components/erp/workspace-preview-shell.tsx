"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  MODULE_METADATA,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cn } from "@/lib/utils";

interface WorkspacePreviewShellProps {
  slug: string;
  initialConfig: ErpConfig | null;
}

const emptySubscribe = () => () => {};

function loadSessionConfig(slug: string): ErpConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`pegierp:preview:${slug}`);
    return raw ? (JSON.parse(raw) as ErpConfig) : null;
  } catch {
    return null;
  }
}

export function WorkspacePreviewShell({
  slug,
  initialConfig,
}: WorkspacePreviewShellProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const config =
    initialConfig ?? (mounted ? loadSessionConfig(slug) : null);

  const [activeModule, setActiveModule] = useState<CoreModuleId>(
    config?.modules[0] ?? "dashboard"
  );

  if (!config) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-2xl font-semibold text-foreground">
          Workspace not found
        </h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          No approved ERP configuration was found for{" "}
          <code className="font-mono text-foreground">{slug}</code>. Generate a
          new workspace in onboarding to preview it here.
        </p>
        <div className="mt-6 flex gap-3">
          <Button asChild>
            <Link href="/onboarding">Generate ERP</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/dashboard">Back to workspaces</Link>
          </Button>
        </div>
      </div>
    );
  }

  const currentModule = config.modules.includes(activeModule)
    ? activeModule
    : config.modules[0];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-16 items-center justify-between border-b border-border bg-card px-4 sm:px-6">
        <div className="flex items-center gap-3">
          {config.branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={config.branding.logoUrl}
              alt={`${config.business.name} logo`}
              className="h-8 w-8 rounded-lg border border-border object-cover"
            />
          ) : (
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold text-white"
              style={{ backgroundColor: config.branding.primaryColor }}
            >
              {config.business.name.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div>
            <p className="text-sm font-semibold text-foreground">
              {config.business.name}
            </p>
            <p className="font-mono text-[11px] text-muted-foreground">
              {slug}.pegierp.com
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button variant="outline" size="sm" asChild>
            <Link href="/dashboard">All workspaces</Link>
          </Button>
        </div>
      </header>

      <div className="grid flex-1 md:grid-cols-[230px_1fr]">
        <aside className="border-b border-border bg-card p-4 md:border-b-0 md:border-r">
          <p className="px-2 text-[11px] font-medium text-muted-foreground">
            Configured modules
          </p>
          <ul className="mt-2 space-y-1">
            {config.modules.map((mod) => {
              const selected = mod === currentModule;
              return (
                <li key={mod}>
                  <button
                    type="button"
                    onClick={() => setActiveModule(mod)}
                    className={cn(
                      "w-full rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer",
                      selected
                        ? "bg-muted font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    )}
                  >
                    {MODULE_METADATA[mod]?.label ?? mod}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        <main id="main-content" className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
                {MODULE_METADATA[currentModule]?.label ?? currentModule}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {MODULE_METADATA[currentModule]?.description}
              </p>
            </div>
            <span className="rounded-full border border-border bg-muted px-3 py-1 font-mono text-xs text-foreground">
              Edition v{config.schemaVersion} · {config.business.currency}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Active roles</p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-foreground">
                {config.roles.length}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {config.roles.map((r) => r.label).join(", ")}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">
                Tailored custom fields
              </p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-foreground">
                {config.customFields.length}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {config.customFields.map((f) => f.key).join(", ") || "None"}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Workflow rules</p>
              <p className="mt-1.5 font-mono text-xl font-semibold text-foreground">
                {config.workflows.length}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {config.workflows.map((w) => w.name).join(", ") || "None"}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-muted/40 p-6">
            <h2 className="text-sm font-semibold text-foreground">
              Bespoke Workspace Ready
            </h2>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              This command center is dynamically composed by PEGIERP AI—bringing
              together tailored modules, custom business attributes, classic
              PDF invoicing, and executive workflow alerts.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
