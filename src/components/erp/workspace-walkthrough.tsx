"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface WalkthroughStep {
  id: string;
  targetSelector: string;
  title: string;
  description: string;
  badge: string;
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface WorkspaceWalkthroughProps {
  slug: string;
  companyName: string;
  activeTab: string;
  hasSales: boolean;
  hasInventory: boolean;
  hasReports: boolean;
  forceOpenTick?: number;
}

export function WorkspaceWalkthrough({
  slug,
  companyName,
  activeTab,
  hasSales,
  hasInventory,
  hasReports,
  forceOpenTick = 0,
}: WorkspaceWalkthroughProps) {
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<HighlightRect | null>(null);

  const steps: WalkthroughStep[] = useMemo(() => {
    if (activeTab === "inventory") {
      return [
        {
          id: "inv-add",
          targetSelector: '[data-tour="inventory-create-product"]',
          badge: "Inventory · Step 1",
          title: "Add SKUs & custom specs",
          description:
            "Register products with SKU, cost/selling price, reorder level, and any industry custom fields (like HSN or GSM).",
        },
        {
          id: "inv-adjust",
          targetSelector: '[data-tour="inventory-adjust-stock"]',
          badge: "Inventory · Step 2",
          title: "Record stock movements",
          description:
            "Log inward receipts, outward dispatch, or exact stock counts. Low-stock alerts fire automatically when stock drops below threshold.",
        },
        {
          id: "inv-table",
          targetSelector: '[data-tour="inventory-table"]',
          badge: "Inventory · Step 3",
          title: "Live stock & movement ledger",
          description:
            "Monitor live quantities, inventory valuation, and every historical stock adjustment below.",
        },
      ];
    }

    if (activeTab === "accounting") {
      return [
        {
          id: "acc-overview",
          targetSelector: '[data-tour="workspace-sidebar"]',
          badge: "Accounting · Overview",
          title: "Double-entry ledger & GST",
          description:
            "Sales invoices and goods receipts post automatically to your balanced General Ledger. Explore Journal Entries, Payments & AR/AP Aging, Bank Recon, P&L, and Balance Sheet across tabs.",
        },
      ];
    }

    if (activeTab === "warehouses") {
      return [
        {
          id: "wh-add",
          targetSelector: '[data-tour="warehouses-create"]',
          badge: "Warehouses · Step 1",
          title: "Add godowns or branches",
          description:
            "Create warehouses, factory units, or showroom locations to assign inventory stock by site.",
        },
        {
          id: "wh-table",
          targetSelector: '[data-tour="warehouses-table"]',
          badge: "Warehouses · Step 2",
          title: "Active storage locations",
          description:
            "View all configured warehouse codes and cities linked across your workspace.",
        },
      ];
    }

    if (activeTab === "employees") {
      return [
        {
          id: "emp-add",
          targetSelector: '[data-tour="employees-create"]',
          badge: "Employees · Step 1",
          title: "Add team members & roles",
          description:
            "Create employee profiles, assign departments, and map each person to an executive access role.",
        },
        {
          id: "emp-att",
          targetSelector: '[data-tour="employees-attendance"]',
          badge: "Employees · Step 2",
          title: "Log daily attendance or leave",
          description:
            "Record present, remote, on-leave, or absent entries for your workforce in seconds.",
        },
        {
          id: "emp-table",
          targetSelector: '[data-tour="employees-table"]',
          badge: "Employees · Step 3",
          title: "Manage status & directory",
          description:
            "Toggle active/on-leave status, inspect role keys, or remove staff records right from the table.",
        },
      ];
    }

    if (activeTab === "customers") {
      return [
        {
          id: "cust-add",
          targetSelector: '[data-tour="customers-create"]',
          badge: "Customers · Step 1",
          title: "Save buyer & GST profiles",
          description:
            "Store email, WhatsApp phone, segment (Retail/Wholesale), city, and custom fields like Buyer GSTIN for one-click invoicing.",
        },
        {
          id: "cust-table",
          targetSelector: '[data-tour="customers-table"]',
          badge: "Customers · Step 2",
          title: "Order count & lifetime spend",
          description:
            "Every order billed to a customer rolls up automatically into their total orders and lifetime spend.",
        },
      ];
    }

    if (activeTab === "sales") {
      return [
        {
          id: "sales-form",
          targetSelector: '[data-tour="sales-builder"]',
          badge: "Sales · Step 1",
          title: "Build orders & GST invoices",
          description:
            "Choose a saved buyer (or enter a walk-in email & WhatsApp number), pick a GST slab, and add SKU line items.",
        },
        {
          id: "sales-issue",
          targetSelector: '[data-tour="sales-issue-btn"]',
          badge: "Sales · Step 2",
          title: "Generate & Send Classic PDF",
          description:
            `Creates an A4 classic PDF invoice with "${companyName}" as seller, deducts stock, emails the PDF (if SMTP is configured), and prepares a 1-click WhatsApp link.`,
        },
        {
          id: "sales-table",
          targetSelector: '[data-tour="sales-table"]',
          badge: "Sales · Step 3",
          title: "Download PDF, WhatsApp & Paid",
          description:
            "Open or download classic PDFs anytime, share via WhatsApp, resend email PDFs, or mark invoices Paid.",
        },
      ];
    }

    if (activeTab === "purchases") {
      return [
        {
          id: "po-create",
          targetSelector: '[data-tour="purchases-create-po"]',
          badge: "Purchases · Step 1",
          title: "Draft vendor purchase orders",
          description:
            "Pick a supplier, add SKUs to restock with expected delivery date, and submit a PO.",
        },
        {
          id: "po-sup",
          targetSelector: '[data-tour="purchases-create-supplier"]',
          badge: "Purchases · Step 2",
          title: "Register suppliers",
          description:
            "Keep supplier contacts, cities, and Net-15/Net-30 payment terms organized in one directory.",
        },
        {
          id: "po-table",
          targetSelector: '[data-tour="purchases-table"]',
          badge: "Purchases · Step 3",
          title: "Receive goods & auto-restock",
          description:
            "Click Mark Goods Received when stock arrives to increment warehouse inventory atomically.",
        },
      ];
    }

    if (activeTab === "reports") {
      return [
        {
          id: "rep-range",
          targetSelector: '[data-tour="reports-range"]',
          badge: "Reports · Step 1",
          title: "Filter financials by date",
          description:
            "Set a From and To range to recalculate invoiced revenue, procurement spend, and net cash position.",
        },
        {
          id: "rep-export",
          targetSelector: '[data-tour="reports-export"]',
          badge: "Reports · Step 2",
          title: "Switch ledgers & export CSV",
          description:
            "Preview Sales, Purchases, Inventory, or Employees tables and download clean CSV files for GST or accounting.",
        },
      ];
    }

    if (activeTab === "ai-assistant") {
      return [
        {
          id: "ai-prompt",
          targetSelector: '[data-tour="workspace-sidebar"]',
          badge: "AI Customizer · Step 1",
          title: "Request workspace changes in English",
          description:
            "Type requests like 'Add a warehouse in Surat' or 'Add a discount field on sales orders'. PEGIERP AI prepares a curated preview before changing anything.",
        },
        {
          id: "ai-approve",
          targetSelector: '[data-tour="workspace-brand"]',
          badge: "AI Customizer · Step 2",
          title: "Approve, version, or restore anytime",
          description:
            "Every approved change creates a refined version and lets you restore any earlier snapshot in one click.",
        },
      ];
    }

    if (activeTab.startsWith("custom:")) {
      return [
        {
          id: "ce-create",
          targetSelector: '[data-tour="custom-create"]',
          badge: "Custom Object · Step 1",
          title: "Add tailored domain records",
          description:
            "Use this AI-configured form to capture records specific to your business workflow.",
        },
        {
          id: "ce-table",
          targetSelector: '[data-tour="custom-table"]',
          badge: "Custom Object · Step 2",
          title: "Track & manage entries",
          description:
            "Review active entries, status badges, and tailored custom fields inside your private workspace.",
        },
      ];
    }

    if (activeTab !== "dashboard") {
      // Never mistakenly fall back to the Dashboard guide on Users & Access, SaaS & Billing, etc.
      return [];
    }

    // Explicit Dashboard walkthrough only
    return [
      {
        id: "brand",
        targetSelector: '[data-tour="workspace-brand"]',
        badge: "Dashboard · Step 1",
        title: `Welcome to ${companyName}`,
        description:
          "Your company name, subdomain, and currency live here—and every classic PDF invoice automatically uses this company identity.",
      },
      {
        id: "kpis",
        targetSelector: '[data-tour="dashboard-kpis"]',
        badge: "Dashboard · Step 2",
        title: "Real-Time Financial & Ops KPIs",
        description:
          "Track invoiced revenue, procurement spend, stock valuation, and staff/customer counts in real time.",
      },
      {
        id: "alerts",
        targetSelector: '[data-tour="dashboard-alerts"]',
        badge: "Dashboard · Step 3",
        title: "Workflow Alerts & Low Stock",
        description:
          "Automated alerts appear here whenever stock drops below reorder level, invoices are sent, or POs are received.",
      },
      {
        id: "sidebar",
        targetSelector: '[data-tour="workspace-sidebar"]',
        badge: "Dashboard · Step 4",
        title: "Explore any module with quick tips",
        description: `Click ${[
          hasInventory ? "Inventory" : null,
          hasSales ? "Sales" : null,
          hasReports ? "Reports" : null,
        ]
          .filter(Boolean)
          .join(", ") || "any module"} in the sidebar—each module shows a quick guide the first time you open it.`,
      },
    ];
  }, [activeTab, companyName, hasInventory, hasReports, hasSales]);

  const storageKey = `pegierp:tour:${slug}:${activeTab}`;
  const sessionSeenRef = useRef<Set<string>>(new Set());

  const markSeen = useCallback((key: string) => {
    sessionSeenRef.current.add(key);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(key, "done");
      } catch {
        // Ignore storage restrictions (e.g. private browsing)
      }
    }
  }, []);

  const dismissTour = useCallback(() => {
    setOpen(false);
    setRect(null);
    markSeen(storageKey);
  }, [markSeen, storageKey]);

  // Auto-open ONLY after module loading skeletons disappear AND the first target element is mounted & visible.
  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | undefined;
    let settleTimer: number | undefined;

    if (steps.length === 0) {
      return () => {
        cancelled = true;
      };
    }

    const isWelcome = (() => {
      if (typeof window === "undefined") return false;
      try {
        const params = new URLSearchParams(window.location.search);
        return activeTab === "dashboard" && params.get("welcome") === "1";
      } catch {
        return false;
      }
    })();

    const alreadySeen = (() => {
      if (sessionSeenRef.current.has(storageKey)) return true;
      if (typeof window === "undefined") return true;
      try {
        return Boolean(window.localStorage.getItem(storageKey));
      } catch {
        return false;
      }
    })();

    if (!isWelcome && alreadySeen) {
      return () => {
        cancelled = true;
      };
    }

    const firstSelector = steps[0].targetSelector;
    let attempts = 0;
    const maxAttempts = 28; // ~7 seconds max wait for async fetch to finish

    const tryStartWhenReady = () => {
      if (cancelled) return;
      attempts += 1;

      const mainEl = document.querySelector("main");
      const targetEl = document.querySelector(firstSelector);
      const anyTourLoading = Array.from(
        mainEl?.querySelectorAll("[data-tour]") ?? []
      ).some((el) => /^loading\b/i.test((el.textContent ?? "").trim()));
      const mainHasLoadingSpinner = Boolean(
        mainEl?.querySelector('[aria-busy="true"], .animate-pulse, .animate-spin')
      );
      const stillLoading = mainHasLoadingSpinner || anyTourLoading;
      const box = targetEl?.getBoundingClientRect();
      const targetReady = Boolean(targetEl && box && box.width > 12 && box.height > 12);

      if (!stillLoading && targetReady) {
        settleTimer = window.setTimeout(() => {
          if (cancelled) return;
          if (isWelcome) {
            try {
              const params = new URLSearchParams(window.location.search);
              params.delete("welcome");
              const nextSearch = params.toString();
              const nextUrl = nextSearch
                ? `${window.location.pathname}?${nextSearch}`
                : window.location.pathname;
              window.history.replaceState(null, "", nextUrl);
            } catch {
              // No-op
            }
          }
          markSeen(storageKey);
          setStepIndex(0);
          setOpen(true);
        }, 350);
        return;
      }

      if (attempts < maxAttempts) {
        pollTimer = window.setTimeout(tryStartWhenReady, 250);
      }
    };

    pollTimer = window.setTimeout(tryStartWhenReady, 250);

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
    };
  }, [storageKey, activeTab, steps, markSeen]);

  // Close cleanly when switching tabs before opening next tab's guide (if eligible)
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setOpen(false);
      setRect(null);
      setStepIndex(0);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab]);

  // Replay current tab's guide only when clicking "Guide" button
  useEffect(() => {
    if (forceOpenTick <= 0 || steps.length === 0) return;
    const raf = window.requestAnimationFrame(() => {
      setStepIndex(0);
      setOpen(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [forceOpenTick, steps.length]);

  const measureCurrentTarget = useCallback(() => {
    if (!open) return;
    const current = steps[stepIndex];
    if (!current) return;
    const el = document.querySelector(current.targetSelector);
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: box.top - 6,
      left: box.left - 6,
      width: box.width + 12,
      height: box.height + 12,
    });
  }, [open, stepIndex, steps]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(measureCurrentTarget);
    const timer = window.setTimeout(measureCurrentTarget, 240);
    window.addEventListener("resize", measureCurrentTarget);
    window.addEventListener("scroll", measureCurrentTarget, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener("resize", measureCurrentTarget);
      window.removeEventListener("scroll", measureCurrentTarget, true);
    };
  }, [open, stepIndex, measureCurrentTarget]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        dismissTour();
      } else if (e.key === "ArrowRight") {
        if (stepIndex < steps.length - 1) {
          setStepIndex((i) => i + 1);
        } else {
          dismissTour();
        }
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        setStepIndex((i) => i - 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, stepIndex, steps.length, dismissTour]);

  if (!open) return null;

  const activeStep = steps[stepIndex] ?? steps[0];
  if (!activeStep) return null;

  const isLast = stepIndex >= steps.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);

  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1200;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
  const isMobile = viewportW < 640;
  const cardWidth = isMobile ? viewportW - 24 : Math.min(360, viewportW - 32);

  let cardTop = Math.max(80, Math.round(viewportH / 2 - 130));
  let cardLeft = Math.round((viewportW - cardWidth) / 2);

  if (!isMobile && rect) {
    const spaceBelow = viewportH - (rect.top + rect.height);
    const spaceRight = viewportW - (rect.left + rect.width);

    if (spaceBelow >= 235) {
      cardTop = rect.top + rect.height + 14;
      cardLeft = Math.min(Math.max(16, rect.left), viewportW - cardWidth - 16);
    } else if (rect.top >= 235) {
      cardTop = Math.max(16, rect.top - 224);
      cardLeft = Math.min(Math.max(16, rect.left), viewportW - cardWidth - 16);
    } else if (spaceRight >= cardWidth + 28) {
      cardTop = Math.min(Math.max(16, rect.top), viewportH - 250);
      cardLeft = rect.left + rect.width + 16;
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Module quick guide"
      className="fixed inset-0 z-50"
    >
      {!rect && (
        <div
          className="fixed inset-0 bg-black/55 backdrop-blur-[1px] transition-opacity duration-300"
          onClick={dismissTour}
        />
      )}

      {rect && (
        <>
          <div
            className="pointer-events-none fixed rounded-2xl border-2 border-[#F9AB00] transition-all duration-300 ease-out"
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
              boxShadow: "0 0 0 9999px rgba(10, 12, 16, 0.62)",
            }}
          />
          <div
            className="pointer-events-none fixed flex items-center gap-1.5 transition-all duration-300 ease-out"
            style={{
              top: Math.max(8, rect.top - 12),
              left: Math.min(viewportW - 120, Math.max(12, rect.left + 12)),
            }}
          >
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#F9AB00] opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-[#F9AB00]" />
            </span>
            <span className="rounded-full bg-[#202124] px-2 py-0.5 font-mono text-[10px] font-medium text-white shadow">
              Look here
            </span>
          </div>
        </>
      )}

      <div
        className="fixed z-50 max-h-[55vh] overflow-y-auto rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xl transition-all duration-300 ease-out"
        style={
          isMobile
            ? {
                left: 12,
                right: 12,
                bottom: 12,
              }
            : {
                top: cardTop,
                left: cardLeft,
                width: cardWidth,
              }
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex rounded-full bg-[#F9AB00]/20 px-2.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
              {activeStep.badge} · {stepIndex + 1}/{steps.length}
            </span>
            <h2 className="mt-2 text-base font-semibold tracking-tight text-foreground">
              {activeStep.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={dismissTour}
            aria-label="Skip guide"
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {activeStep.description}
        </p>

        <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-foreground transition-all duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={dismissTour}
            className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-4"
          >
            Skip
          </button>

          <div className="flex items-center gap-2">
            {stepIndex > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="h-8 rounded-full px-3 text-xs"
              >
                Back
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (isLast) {
                  dismissTour();
                } else {
                  setStepIndex((i) => i + 1);
                }
              }}
              className="h-8 rounded-full px-4 text-xs"
            >
              {isLast ? "Got it" : "Next"}
              {!isLast && <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
