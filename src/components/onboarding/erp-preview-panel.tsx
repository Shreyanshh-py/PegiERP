"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Lock, Sparkles } from "lucide-react";
import {
  CORE_MODULE_IDS,
  MODULE_METADATA,
  type CoreModuleId,
  type ErpConfig,
} from "@/lib/validation/erp-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface ErpPreviewPanelProps {
  config: ErpConfig;
  provider: string;
  model: string;
  warnings: string[];
  isProvisioning: boolean;
  provisionError: string | null;
  onChangeConfig: (next: ErpConfig) => void;
  onBack: () => void;
  onApprove: () => void;
}

export function ErpPreviewPanel({
  config,
  provider,
  warnings,
  isProvisioning,
  provisionError,
  onChangeConfig,
  onBack,
  onApprove,
}: ErpPreviewPanelProps) {
  const [selectedModulePreview, setSelectedModulePreview] =
    useState<CoreModuleId>(config.modules[0] ?? "dashboard");

  function toggleModule(modId: CoreModuleId) {
    if (modId === "dashboard") return;

    const exists = config.modules.includes(modId);
    const nextModules = exists
      ? config.modules.filter((m) => m !== modId)
      : [...config.modules, modId];

    const enabledSet = new Set<string>(nextModules);
    const nextWidgets = config.dashboardWidgets.filter((w) =>
      enabledSet.has(w.module)
    );
    const nextWorkflows = config.workflows.filter((wf) => {
      const [prefix] = wf.trigger.split(".");
      const key = prefix === "customer" ? "customers" : prefix;
      return enabledSet.has(key);
    });

    onChangeConfig({
      ...config,
      modules: nextModules,
      dashboardWidgets:
        nextWidgets.length > 0
          ? nextWidgets
          : [
              {
                id: "overview_kpi",
                title: "Operational Overview",
                module: "dashboard",
                metricType: "kpi",
                span: 1,
              },
            ],
      workflows: nextWorkflows,
    });
  }

  return (
    <div className="space-y-6">
      {/* Top Blueprint Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
              Review & approve your bespoke ERP
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {provider === "deterministic"
                ? "Bespoke AI Curated"
                : "Tailored by PEGIERP AI"}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {config.rationale ||
              "Toggle modules, adjust branding colors, and verify roles before provisioning."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="button" variant="outline" onClick={onBack}>
            Edit requirements
          </Button>
          <Button
            type="button"
            disabled={isProvisioning}
            onClick={onApprove}
          >
            {isProvisioning
              ? "Provisioning workspace..."
              : "Approve & launch ERP"}
          </Button>
        </div>
      </div>

      {provisionError ? (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          <p>{provisionError}</p>
          {provisionError.toLowerCase().includes("authentication") ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="rounded-full" asChild>
                <Link href="/signup?next=/onboarding">
                  Create free trial account
                </Link>
              </Button>
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link href="/login?next=/onboarding">Sign in</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {warnings.length > 0 ? (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
          {warnings.join(" ")}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Controls: Modules + Branding */}
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h3 className="text-sm font-semibold text-foreground">
              Enabled modules ({config.modules.length})
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Click any module to include or remove it from your workspace.
            </p>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {CORE_MODULE_IDS.map((modId) => {
                const meta = MODULE_METADATA[modId];
                const active = config.modules.includes(modId);
                const locked = modId === "dashboard";
                return (
                  <button
                    key={modId}
                    type="button"
                    disabled={locked}
                    onClick={() => toggleModule(modId)}
                    className={cn(
                      "flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer disabled:cursor-default",
                      active
                        ? "border-foreground bg-muted font-medium text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span>{meta.label}</span>
                    {locked ? (
                      <Lock className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                    ) : active ? (
                      <Check className="h-3.5 w-3.5 text-[#188038] dark:text-emerald-400" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-semibold text-foreground">
              Workspace branding
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="preview-primary">Primary color</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="preview-primary"
                    type="color"
                    value={config.branding.primaryColor}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        branding: {
                          ...config.branding,
                          primaryColor: e.target.value,
                        },
                      })
                    }
                    className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5"
                  />
                  <Input
                    value={config.branding.primaryColor}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        branding: {
                          ...config.branding,
                          primaryColor: e.target.value,
                        },
                      })
                    }
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="preview-secondary">Accent color</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="preview-secondary"
                    type="color"
                    value={config.branding.secondaryColor}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        branding: {
                          ...config.branding,
                          secondaryColor: e.target.value,
                        },
                      })
                    }
                    className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5"
                  />
                  <Input
                    value={config.branding.secondaryColor}
                    onChange={(e) =>
                      onChangeConfig({
                        ...config,
                        branding: {
                          ...config.branding,
                          secondaryColor: e.target.value,
                        },
                      })
                    }
                    className="font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Preview: Live Shell + Roles + Custom Fields + JSON */}
        <div className="min-w-0 lg:col-span-7">
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <Tabs defaultValue="shell" className="p-4 sm:p-5">
              <TabsList className="flex w-full overflow-x-auto rounded-full sm:w-fit">
                <TabsTrigger value="shell" className="rounded-full">
                  Workspace preview
                </TabsTrigger>
                <TabsTrigger value="schema" className="rounded-full">
                  Fields & workflows
                </TabsTrigger>
              </TabsList>

              <TabsContent value="shell" className="mt-4">
                <div className="overflow-hidden rounded-xl border border-border bg-background">
                  <div className="flex items-center justify-between border-b border-border px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      {config.branding.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={config.branding.logoUrl}
                          alt={`${config.business.name} logo`}
                          className="h-7 w-7 rounded object-cover border border-border"
                        />
                      ) : (
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded text-xs font-bold text-white"
                          style={{
                            backgroundColor: config.branding.primaryColor,
                          }}
                        >
                          {config.business.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          {config.business.name}
                        </p>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {config.business.slug}.pegierp.com
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                      14-day trial
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-[175px_1fr]">
                    <aside className="border-b border-border p-3 sm:border-b-0 sm:border-r">
                      <ul className="space-y-1">
                        {config.modules.map((mod) => {
                          const active = selectedModulePreview === mod;
                          return (
                            <li key={mod}>
                              <button
                                type="button"
                                onClick={() => setSelectedModulePreview(mod)}
                                className={cn(
                                  "w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer",
                                  active
                                    ? "bg-muted font-semibold text-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                                )}
                              >
                                {MODULE_METADATA[mod]?.label ?? mod}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </aside>

                    <div className="p-4 space-y-4">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {MODULE_METADATA[selectedModulePreview]?.label ??
                            selectedModulePreview}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {MODULE_METADATA[selectedModulePreview]?.description}
                        </p>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {config.dashboardWidgets.slice(0, 4).map((w) => (
                          <div
                            key={w.id}
                            className="rounded-lg border border-border bg-card p-3"
                          >
                            <p className="text-[11px] text-muted-foreground">
                              {w.title}
                            </p>
                            <p className="mt-1 font-mono text-xs font-medium text-foreground">
                              {w.module} · {w.metricType}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="schema" className="mt-4 space-y-5">
                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    Access Roles ({config.roles.length})
                  </h4>
                  <div className="mt-2 divide-y divide-border rounded-xl border border-border">
                    {config.roles.map((role) => (
                      <div key={role.key} className="p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-foreground">
                            {role.label}
                          </span>
                          <code className="font-mono text-[11px] text-muted-foreground">
                            {role.key}
                          </code>
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          {role.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    Tailored Custom Fields ({config.customFields.length})
                  </h4>
                  <div className="mt-2 divide-y divide-border rounded-xl border border-border">
                    {config.customFields.length === 0 ? (
                      <p className="p-3 text-xs text-muted-foreground">
                        No extra custom fields defined.
                      </p>
                    ) : (
                      config.customFields.map((field) => (
                        <div
                          key={`${field.entity}-${field.key}`}
                          className="flex items-center justify-between p-3 text-xs"
                        >
                          <div>
                            <span className="font-medium text-foreground">
                              {field.label}
                            </span>
                            <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                              {field.entity}.{field.key}
                            </span>
                          </div>
                          <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                            {field.type}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    Workflow Automations ({config.workflows.length})
                  </h4>
                  <div className="mt-2 divide-y divide-border rounded-xl border border-border">
                    {config.workflows.length === 0 ? (
                      <p className="p-3 text-xs text-muted-foreground">
                        No automated workflow rules configured yet.
                      </p>
                    ) : (
                      config.workflows.map((wf) => (
                        <div
                          key={wf.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                        >
                          <span className="font-medium text-foreground">
                            {wf.name}
                          </span>
                          <code className="font-mono text-[11px] text-muted-foreground">
                            {wf.trigger} → {wf.action}
                          </code>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </div>
  );
}
