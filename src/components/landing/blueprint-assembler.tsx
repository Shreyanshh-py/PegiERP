"use client";

import { useMemo, useState } from "react";
import { BLUEPRINT_PRESETS } from "@/config/landing-data";
import { cn } from "@/lib/utils";

export function BlueprintAssembler() {
  const [selectedId, setSelectedId] = useState(BLUEPRINT_PRESETS[0].id);

  const activePreset = useMemo(
    () =>
      BLUEPRINT_PRESETS.find((preset) => preset.id === selectedId) ??
      BLUEPRINT_PRESETS[0],
    [selectedId]
  );

  return (
    <div id="live-showcase" className="mx-auto mt-10 max-w-6xl">
      {/* Flat pill switcher bar — no nested boxed chrome */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Select business showcase example"
        >
          {BLUEPRINT_PRESETS.map((preset) => {
            const isSelected = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSelectedId(preset.id)}
                className={cn(
                  "rounded-full px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <span className="font-mono text-xs text-muted-foreground">
          AI-Curated Live Preview
        </span>
      </div>

      {/* Wide editorial visual canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-muted">
        <svg
          viewBox="0 0 1200 420"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90 dark:opacity-35"
          aria-hidden="true"
        >
          <rect width="1200" height="420" fill="#FFFDF7" className="dark:fill-[#12161F]" />
          <path
            d="M0 320L240 165L445 255L710 85L980 230L1200 135V420H0V320Z"
            fill="#F9AB00"
            fillOpacity="0.22"
          />
          <path
            d="M0 365L290 220L540 295L820 140L1060 265L1200 190V420H0V365Z"
            fill="#20BEFF"
            fillOpacity="0.16"
          />
          <path
            d="M80 390L360 210L630 330L910 115L1200 280"
            stroke="#F9AB00"
            strokeOpacity="0.45"
            strokeWidth="2"
          />
          <circle cx="910" cy="115" r="5" fill="#F9AB00" />
          <circle cx="360" cy="210" r="4" fill="#20BEFF" />
        </svg>

        <div className="relative p-4 sm:p-8 lg:p-10">
          <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
            {/* Header row inside the single card */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-foreground">
                    {activePreset.companyName}
                  </span>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground break-all">
                    {activePreset.subdomain}
                  </span>
                </div>
                <p className="mt-1 max-w-[68ch] text-xs text-muted-foreground">
                  {activePreset.promptSnippet}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {activePreset.kpis.map((kpi) => (
                  <div key={kpi.label} className="text-left sm:text-right">
                    <p className="text-[11px] text-muted-foreground">
                      {kpi.label}
                    </p>
                    <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid lg:grid-cols-[200px_1fr]">
              <aside className="border-b border-border px-5 py-4 lg:border-b-0 lg:border-r">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Curated suites ({activePreset.modules.length})
                </p>
                <ul className="mt-2.5 flex flex-wrap gap-1.5 lg:flex-col lg:gap-1">
                  {activePreset.modules.map((mod, idx) => (
                    <li
                      key={mod}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-xs",
                        idx === 1
                          ? "bg-muted font-semibold text-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {mod}
                    </li>
                  ))}
                </ul>
              </aside>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
                  <span className="text-xs font-semibold text-foreground">
                    {activePreset.tableTitle}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Automation: {activePreset.workflow.name}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                      <tr>
                        {activePreset.columns.map((col) => (
                          <th
                            key={col}
                            className="px-5 py-2.5 font-medium whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {activePreset.rows.map((row) => (
                        <tr key={row.code}>
                          <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            {row.code}
                          </td>
                          <td className="px-5 py-3 font-medium text-foreground whitespace-nowrap">
                            {row.name}
                          </td>
                          <td className="px-5 py-3 text-muted-foreground whitespace-nowrap">
                            {row.customAttr}
                          </td>
                          <td className="px-5 py-3 font-mono tabular-nums text-foreground whitespace-nowrap">
                            {row.metric}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 rounded-full",
                                  row.status === "Low Stock"
                                    ? "bg-[#F9AB00]"
                                    : "bg-[#188038] dark:bg-emerald-400"
                                )}
                              />
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
