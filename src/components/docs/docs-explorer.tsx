"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Search,
  Sparkles,
  Boxes,
  FileText,
  Warehouse,
  Users,
  BarChart3,
  ShieldCheck,
  X,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface DocSection {
  id: string;
  category: string;
  title: string;
  summary: string;
  iconName: "sparkles" | "boxes" | "invoice" | "warehouse" | "users" | "reports" | "shield";
  steps: string[];
  tip: string;
}

const DOC_SECTIONS: DocSection[] = [
  {
    id: "getting-started",
    category: "Onboarding",
    title: "Create your tailored ERP in one prompt",
    summary:
      "Sign up for a 14-day free trial, describe how your company buys, stores, makes, or sells goods, upload your logo, and generate a ready-to-use workspace.",
    iconName: "sparkles",
    steps: [
      "Click Start free trial, verify your email once, and land in the Business Setup studio.",
      "Describe your industry, city/branches, currency (INR ₹ default), and any special tracking needs.",
      "Upload your logo and choose primary & accent brand colors—applied immediately across your workspace and PDF invoices.",
      "Click Launch Workspace to enter Dashboard with an optional first-time interactive walkthrough.",
    ],
    tip: "Need to revisit what a module does later? Click the Guide button in the workspace top bar anytime.",
  },
  {
    id: "inventory-godowns",
    category: "Operations",
    title: "Inventory, SKUs, and Multi-Godown Stock",
    summary:
      "Track unit counts, reorder thresholds, HSN codes, and warehouse transfers across multiple branches or factory floors.",
    iconName: "boxes",
    steps: [
      "Add products with SKU, unit price, reorder threshold, and category inside the Inventory module.",
      "Configure additional factories or regional depots inside Warehouses & Godowns.",
      "Monitor stock alerts right on the Dashboard—click any low-stock notification to jump straight to replenishment.",
    ],
    tip: "Set reorder thresholds conservatively on fast-moving SKUs so automatic workflow alerts fire before stockouts.",
  },
  {
    id: "classic-invoicing",
    category: "Billing & Dispatch",
    title: "Classic PDF Invoices, Email & WhatsApp",
    summary:
      "Create sales orders and instantly issue formal company-branded tax invoices with automated email delivery and one-click WhatsApp dispatch.",
    iconName: "invoice",
    steps: [
      "Open Sales and click New Sales Order, selecting your customer and line items.",
      "Check the invoice options to email the classic PDF invoice directly to the customer on creation.",
      "Click Download PDF Invoice anytime from the Sales list for print-ready GST breakdowns, or click Share on WhatsApp to send a pre-filled invoice message.",
    ],
    tip: "Make sure customer email and phone numbers are saved in Customers so automatic invoice dispatch works with zero extra typing.",
  },
  {
    id: "purchases-production",
    category: "Supply Chain",
    title: "Purchases, Goods Receipt & Production",
    summary:
      "Raise vendor purchase orders, receive incoming stock into godowns, and track manufacturing batches for factory units.",
    iconName: "warehouse",
    steps: [
      "Create supplier purchase orders in Purchases and mark receipts when goods arrive.",
      "For manufacturing setups, enable Production to monitor job batches, finished quantities, and material flow.",
      "Every stock movement records a clear audit trail visible on your Dashboard.",
    ],
    tip: "Purchasing receipts automatically refresh inventory counts—no manual double-entry required.",
  },
  {
    id: "ai-assistant",
    category: "AI Studio",
    title: "Refine workflows anytime in plain language",
    summary:
      "Ask PEGIERP AI Assistant to add new custom fields, open branches, create custom registers, or adjust reorder alerts with safe previews.",
    iconName: "sparkles",
    steps: [
      "Open AI Assistant from the left sidebar or top workspace actions (Owner role).",
      "Type your requested change—for instance: 'Add Buyer GSTIN on customers' or 'Alert manager when stock drops below reorder level'.",
      "Inspect the proposed configuration diff first, then click Approve & Apply when satisfied.",
      "Use Version History inside AI Assistant to roll back any past adjustment in one click.",
    ],
    tip: "Changes never alter live views blindly—every refinement waits for your explicit approval.",
  },
  {
    id: "team-permissions",
    category: "Team & Access",
    title: "Employees, Roles & Workspace Controls",
    summary:
      "Add staff members, enforce role-based module access, and manage multiple company workspaces from one account.",
    iconName: "users",
    steps: [
      "Open Employees to invite staff with predefined roles like Store Manager, Accountant, Inventory Clerk, or Sales Executive.",
      "Each teammate sees only the modules and write permissions granted to their role.",
      "Click Workspaces in the top bar to switch companies, create a new ERP, or remove old test workspaces.",
    ],
    tip: "When testing as an owner, switch your active workspace view anytime without affecting other teammates.",
  },
  {
    id: "reports-security",
    category: "Analytics & Trust",
    title: "Reports, CSV Exports & Tenant Isolation",
    summary:
      "Audit monthly revenue, inventory valuation, and low-stock watchlists with instant CSV downloads and strict per-company isolation.",
    iconName: "reports",
    steps: [
      "Visit Reports to view live revenue totals, product valuation, and low-stock summaries.",
      "Use one-click CSV Export buttons for accounting reconciliation or CA filing.",
      "Every company runs in an isolated workspace so data never mixes across brands or clients.",
    ],
    tip: "Clickable alerts on the Dashboard take you straight to the module that needs attention and mark the alert read automatically.",
  },
];

function renderIcon(name: DocSection["iconName"]) {
  const cls = "h-5 w-5 text-foreground";
  switch (name) {
    case "sparkles":
      return <Sparkles className={cls} />;
    case "boxes":
      return <Boxes className={cls} />;
    case "invoice":
      return <FileText className={cls} />;
    case "warehouse":
      return <Warehouse className={cls} />;
    case "users":
      return <Users className={cls} />;
    case "reports":
      return <BarChart3 className={cls} />;
    case "shield":
      return <ShieldCheck className={cls} />;
  }
}

export function DocsExplorer() {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchPulse, setSearchPulse] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(DOC_SECTIONS.map((s) => s.category)))],
    []
  );

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DOC_SECTIONS.filter((section) => {
      const catOk =
        selectedCategory === "All" || section.category === selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        section.title.toLowerCase().includes(q) ||
        section.summary.toLowerCase().includes(q) ||
        section.category.toLowerCase().includes(q) ||
        section.tip.toLowerCase().includes(q) ||
        section.steps.some((step) => step.toLowerCase().includes(q))
      );
    });
  }, [query, selectedCategory]);

  function handleAnimatedSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSearchPulse(true);
    inputRef.current?.focus();
    window.setTimeout(() => setSearchPulse(false), 550);
  }

  return (
    <div className="space-y-10">
      {/* Animated Search Bar + Button */}
      <form
        onSubmit={handleAnimatedSearchSubmit}
        className={cn(
          "relative flex flex-col gap-3 rounded-2xl border bg-card p-3 transition-all duration-300 sm:flex-row sm:items-center",
          searchPulse
            ? "border-foreground shadow-[0_0_0_4px_rgba(24,26,32,0.08)]"
            : "border-border focus-within:border-foreground focus-within:shadow-[0_0_0_4px_rgba(24,26,32,0.06)]"
        )}
      >
        <div className="flex flex-1 items-center gap-3 px-2">
          <Search
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300",
              searchPulse ? "scale-125 text-foreground" : ""
            )}
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guides — e.g. PDF invoice, WhatsApp, GSTIN, godown, AI assistant..."
            className="w-full bg-transparent py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="submit"
          className={cn(
            "group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl bg-foreground px-5 py-2.5 text-xs font-medium text-background transition-all duration-200 hover:bg-foreground/90 active:scale-95",
            searchPulse ? "scale-[0.98]" : ""
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full",
              searchPulse ? "translate-x-full" : ""
            )}
          />
          <Search className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-12" />
          <span>Search docs</span>
        </button>
      </form>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                )}
              >
                {category}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {filteredSections.length} guide{filteredSections.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Guide Cards */}
      {filteredSections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <p className="text-base font-medium text-foreground">
            No documentation sections matched &ldquo;{query}&rdquo;
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Try searching for invoice, warehouse, AI, roles, or reset the filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setSelectedCategory("All");
            }}
            className="mt-4 rounded-full border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            Reset search
          </button>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {filteredSections.map((section) => (
            <article
              key={section.id}
              id={section.id}
              className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 transition-shadow hover:shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-muted/50">
                    {renderIcon(section.iconName)}
                  </span>
                  <span className="rounded-full border border-border bg-muted/40 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {section.category}
                  </span>
                </div>

                <h2 className="mt-5 text-lg font-semibold text-foreground">
                  {section.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {section.summary}
                </p>

                <ol className="mt-5 space-y-2.5 border-t border-border pt-4">
                  {section.steps.map((step, index) => (
                    <li
                      key={step}
                      className="flex items-start gap-3 text-xs leading-relaxed text-foreground/90"
                    >
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[10px] font-semibold text-foreground">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="mt-5 rounded-xl border border-border bg-muted/35 px-4 py-3 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Tip: </span>
                {section.tip}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Bottom Help Link */}
      <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-muted/40 p-6 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-semibold text-foreground">
            Have quick questions on pricing, trial, or billing?
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Visit the FAQ page for fast answers on accounts, Indian GST compliance, and workspace lifecycle.
          </p>
        </div>
        <Link
          href="/faq"
          className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-5 py-2.5 text-xs font-medium text-background hover:bg-foreground/90"
        >
          Open FAQ
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
