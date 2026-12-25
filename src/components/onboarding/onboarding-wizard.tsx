"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Check, Upload, UtensilsCrossed, X } from "lucide-react";
import { parseCsvSample } from "@/lib/validation/csv-parser";
import {
  MODULE_METADATA,
  RESTAURANT_MODULE_IDS,
  type BusinessCategory,
  type ErpConfig,
} from "@/lib/validation/erp-config";
import { TABLE_SECTIONS } from "@/lib/restaurant/types";
import type {
  ClarificationQuestion,
  GenerationResult,
} from "@/lib/ai/erp-generator";
import { ErpPreviewPanel } from "@/components/onboarding/erp-preview-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface ImportedCsvItem {
  entityType: "products" | "customers" | "employees" | "suppliers";
  fileName: string;
  rowCount: number;
  headers: string[];
  sampleRows: Record<string, string>[];
}

interface OnboardingWizardProps {
  supabaseConfigured: boolean;
  isAuthenticated: boolean;
  initialTrack?: "restaurant" | "general";
}

const RESTAURANT_CONCEPTS = [
  "Specialty Café & Coffee Shop",
  "Casual Dine-In Restaurant",
  "Fine Dining Restaurant",
  "Cloud Kitchen / QSR",
  "Bakery, Desserts & Patisserie",
  "Rooftop Bistro / Lounge",
  "Food Court / Multi-Cuisine",
] as const;

const RESTAURANT_PRESETS = [
  {
    label: "Roast & Crumb Café",
    businessName: "Roast & Crumb Café",
    concept: "Specialty Café & Coffee Shop",
    staffCount: 14,
    outlets: 1,
    sections: ["Indoor", "Outdoor", "Counter / Bar"],
  },
  {
    label: "Spice Courtyard Dine-In",
    businessName: "Spice Courtyard",
    concept: "Casual Dine-In Restaurant",
    staffCount: 24,
    outlets: 2,
    sections: ["Indoor", "Family Area", "Rooftop"],
  },
  {
    label: "Artisan Bakehouse",
    businessName: "Artisan Bakehouse",
    concept: "Bakery, Desserts & Patisserie",
    staffCount: 10,
    outlets: 1,
    sections: ["Indoor", "Counter / Bar"],
  },
] as const;

const SAMPLE_TEMPLATES = [
  {
    label: "Apparel manufacturer",
    businessName: "Urban Threads Pvt Ltd",
    industry: "Apparel Manufacturing",
    category: "manufacturing" as const,
    employeeCount: 45,
    branchCount: 2,
    departments: "Cutting, Stitching, Quality Control, Accounts",
    description:
      "We manufacture cotton and denim apparel with 45 employees across 2 units. Need raw fabric inventory tracking by GSM, vendor purchase orders, sales invoices, and low-stock reorder alerts.",
    requestedFeatures: "Track fabric_type and gsm_weight on every product.",
  },
  {
    label: "Multi-branch retail",
    businessName: "Kiran Home & Living",
    industry: "Furniture & Homeware Retail",
    category: "retail" as const,
    employeeCount: 22,
    branchCount: 3,
    departments: "Showroom Sales, Warehouse, Procurement, Billing",
    description:
      "Three furniture showrooms supplied by one central warehouse. Need multi-warehouse stock transfers, customer purchase history, wood type tracking, and GST invoices.",
    requestedFeatures: "Deduct showroom stock automatically when invoice is approved.",
  },
  {
    label: "Field service agency",
    businessName: "Apex Field Services",
    industry: "Commercial HVAC Maintenance",
    category: "services" as const,
    employeeCount: 28,
    branchCount: 1,
    departments: "Field Dispatch, Technicians, Client Billing",
    description:
      "Commercial HVAC maintenance and repair team. Track technician attendance, client AMC contracts, spare parts inventory, and milestone invoices.",
    requestedFeatures: "Track service tier on customers and scheduled visit dates.",
  },
];

export function OnboardingWizard({
  supabaseConfigured,
  isAuthenticated,
  initialTrack,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<"details" | "clarify" | "preview">("details");
  const [track, setTrack] = useState<"restaurant" | "general">(
    initialTrack ?? "general"
  );

  // Dedicated Café / Restaurant State
  const [cafeName, setCafeName] = useState("");
  const [cafeConcept, setCafeConcept] = useState<string>(RESTAURANT_CONCEPTS[0]);
  const [cafeStaff, setCafeStaff] = useState(14);
  const [cafeOutlets, setCafeOutlets] = useState(1);
  const [cafeSections, setCafeSections] = useState<string[]>([
    "Indoor",
    "Outdoor",
    "Rooftop",
  ]);
  const [cafeIncludeInventory, setCafeIncludeInventory] = useState(false);

  // Form State
  const [businessName, setBusinessName] = useState("");
  const [industry, setIndustry] = useState("");
  const [category, setCategory] = useState<BusinessCategory>(
    initialTrack === "restaurant" ? "restaurant" : "retail"
  );
  const [currency, setCurrency] = useState<"INR" | "USD" | "EUR" | "GBP" | "AED">(
    "INR"
  );
  const [employeeCount, setEmployeeCount] = useState(12);
  const [branchCount, setBranchCount] = useState(1);
  const [departmentsText, setDepartmentsText] = useState(
    "Operations, Sales, Finance"
  );
  const [description, setDescription] = useState("");
  const [requestedFeatures, setRequestedFeatures] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#202124");
  const [secondaryColor, setSecondaryColor] = useState("#F9AB00");

  // Logo & CSV State
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [logoStatus, setLogoStatus] = useState<string | null>(null);
  const [importEntityType, setImportEntityType] = useState<
    "products" | "customers" | "employees" | "suppliers"
  >("products");
  const [imports, setImports] = useState<ImportedCsvItem[]>([]);

  // AI & Clarification State
  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [generation, setGeneration] = useState<GenerationResult | null>(null);

  // Loading & Error State
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [provisionSuccess, setProvisionSuccess] = useState<{
    slug: string;
    persisted: boolean;
  } | null>(null);

  function applySample(sample: (typeof SAMPLE_TEMPLATES)[number]) {
    setBusinessName(sample.businessName);
    setIndustry(sample.industry);
    setCategory(sample.category);
    setEmployeeCount(sample.employeeCount);
    setBranchCount(sample.branchCount);
    setDepartmentsText(sample.departments);
    setDescription(sample.description);
    setRequestedFeatures(sample.requestedFeatures);
    setError(null);
  }

  async function handleLogoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setLogoStatus(null);

    const localObjectUrl = URL.createObjectURL(file);
    setLogoPreviewUrl(localObjectUrl);

    const body = new FormData();
    body.append("file", file);

    try {
      const res = await fetch("/api/onboarding/upload-logo", {
        method: "POST",
        body,
      });
      const data = await res.json();
      if (!res.ok) {
        setLogoStatus(data.error ?? "Logo upload warning.");
        return;
      }
      if (data.uploaded && data.signedUrl) {
        setLogoPreviewUrl(data.signedUrl);
        setLogoStatus("Logo saved to your private brand vault.");
      } else {
        setLogoStatus("Local logo preview ready.");
      }
    } catch {
      setLogoStatus("Using local logo preview.");
    }
  }

  async function handleCsvUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const text = await file.text();
    const parsed = parseCsvSample(text, 5);
    if (parsed.headers.length === 0) {
      setError("Selected CSV file has no readable header row.");
      return;
    }

    setImports((prev) => [
      ...prev.filter((item) => item.entityType !== importEntityType),
      {
        entityType: importEntityType,
        fileName: file.name,
        rowCount: parsed.rowCount,
        headers: parsed.headers,
        sampleRows: parsed.sampleRows,
      },
    ]);
    setError(null);
  }

  function buildPayload(clarificationAnswers?: Record<string, string>) {
    const departments = departmentsText
      .split(",")
      .map((d) => d.trim())
      .filter(Boolean);

    return {
      businessName: businessName.trim(),
      industry: industry.trim(),
      category,
      description: description.trim(),
      employeeCount: Number(employeeCount) || 1,
      branchCount: Number(branchCount) || 1,
      departments,
      currency,
      requestedFeatures: requestedFeatures.trim(),
      logoUrl:
        logoPreviewUrl && logoPreviewUrl.startsWith("http")
          ? logoPreviewUrl
          : null,
      primaryColor,
      secondaryColor,
      importedHeaders: imports.map((imp) => ({
        entityType: imp.entityType,
        headers: imp.headers,
      })),
      clarificationAnswers,
    };
  }

  async function runGeneration(clarificationAnswers?: Record<string, string>) {
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/erp/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(clarificationAnswers)),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Unable to generate ERP configuration.");
        setLoading(false);
        return;
      }

      // Preserve local object URL for visual preview even if not persisted to Storage yet
      if (logoPreviewUrl && data.config?.branding) {
        data.config.branding.logoUrl = logoPreviewUrl;
      }

      setGeneration(data as GenerationResult);
      setStep("preview");
    } catch {
      setError("Network error while tailoring your bespoke ERP.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAnalyzeSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/erp/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload()),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.details?.[0] ?? data.error ?? "Check your business details.");
        setLoading(false);
        return;
      }

      if (data.needsClarification && data.questions?.length > 0) {
        setQuestions(data.questions);
        setStep("clarify");
        setLoading(false);
        return;
      }

      await runGeneration();
    } catch {
      setError("Unable to analyze business requirements.");
      setLoading(false);
    }
  }

  async function handleProvisionApprove() {
    if (!generation) return;
    setProvisionError(null);
    setLoading(true);

    // Avoid sending ephemeral blob: URLs to PostgreSQL
    const persistableConfig: ErpConfig = {
      ...generation.config,
      branding: {
        ...generation.config.branding,
        logoUrl: generation.config.branding.logoUrl?.startsWith("blob:")
          ? null
          : generation.config.branding.logoUrl,
      },
    };

    try {
      const res = await fetch("/api/erp/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          config: persistableConfig,
          description: description.trim(),
          companySize: `${employeeCount} employees`,
          aiProvider: generation.provider,
          aiModel: generation.model,
          imports,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setProvisionError(
          data.error ?? "Provisioning failed. Please review your configuration."
        );
        setLoading(false);
        return;
      }

      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          `pegierp:preview:${data.slug}`,
          JSON.stringify(data.config)
        );
      }

      setProvisionSuccess({
        slug: data.slug,
        persisted: Boolean(data.persisted),
      });
      router.refresh();
    } catch {
      setProvisionError("Network error during workspace provisioning.");
    } finally {
      setLoading(false);
    }
  }

  if (provisionSuccess) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8 space-y-5">
        <span className="inline-flex rounded-full bg-[#188038]/15 px-3 py-1 text-xs font-medium text-[#188038] dark:text-emerald-400">
          {provisionSuccess.persisted
            ? "Private Workspace Activated"
            : "Workspace Preview Ready"}
        </span>
        <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
          {generation?.config.business.name} is ready
        </h2>
        <p className="text-sm text-muted-foreground">
          {provisionSuccess.persisted
            ? "Your private business vault, owner access, and bespoke ERP suite are active and isolated."
            : "Your AI-tailored ERP passed verification cleanly in local preview mode."}
        </p>

        <div className="rounded-xl border border-border bg-muted/50 p-4 font-mono text-xs text-foreground">
          Workspace slug: {provisionSuccess.slug} · URL preview: /w/
          {provisionSuccess.slug}
        </div>

        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => router.push(`/w/${provisionSuccess.slug}?welcome=1`)}
          >
            Launch ERP dashboard & guided tour
          </Button>
          <Button
            variant="outline"
            onClick={() => router.push("/dashboard")}
          >
            Go to workspaces dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (step === "clarify") {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8 space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            Quick clarification before generating your ERP
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Answering these helps tailor inventory warehouses, custom fields,
            and workflow rules accurately.
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-4">
          {questions.map((q) => (
            <div key={q.id} className="space-y-2">
              <Label htmlFor={`clarify-${q.id}`}>{q.question}</Label>
              <Input
                id={`clarify-${q.id}`}
                placeholder={q.placeholder}
                value={answers[q.id] ?? ""}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                }
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setStep("details")}
          >
            Back
          </Button>
          <div className="flex gap-2.5">
            <Button
              type="button"
              variant="ghost"
              disabled={loading}
              onClick={() => runGeneration({ skipped: "true" })}
            >
              Skip & generate
            </Button>
            <Button
              type="button"
              disabled={loading}
              onClick={() => runGeneration(answers)}
            >
              {loading ? "Composing your ERP..." : "Compose bespoke ERP"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (step === "preview" && generation) {
    return (
      <ErpPreviewPanel
        config={generation.config}
        provider={generation.provider}
        model={generation.model}
        warnings={generation.warnings}
        isProvisioning={loading}
        provisionError={provisionError}
        onChangeConfig={(nextConfig) =>
          setGeneration({ ...generation, config: nextConfig })
        }
        onBack={() => setStep("details")}
        onApprove={handleProvisionApprove}
      />
    );
  }

  async function handleRestaurantSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (cafeName.trim().length < 2) {
      setError("Please enter your café or restaurant name.");
      return;
    }

    setLoading(true);
    try {
      const sectionsText =
        cafeSections.length > 0 ? cafeSections.join(", ") : "Indoor, Counter / Bar";
      const res = await fetch("/api/erp/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: cafeName.trim(),
          industry: cafeConcept,
          category: "restaurant",
          description: `${cafeConcept} with ${cafeStaff} staff across ${cafeOutlets} outlet(s). Seating sections: ${sectionsText}. Needs digital menu with veg/non-veg & add-ons, table QR ordering, Kitchen Display System (KDS), Pay at Counter tokens, UPI online payments (sandbox ready), GST billing, and live restaurant sales reports.${cafeIncludeInventory ? " Also include raw ingredient inventory and supplier purchase orders." : ""}`,
          employeeCount: Number(cafeStaff) || 1,
          branchCount: Number(cafeOutlets) || 1,
          departments: [
            "Kitchen & Culinary",
            "Front of House",
            "Billing & Counter",
            ...(cafeSections.includes("Counter / Bar") ? ["Bar & Beverage"] : []),
          ],
          currency,
          requestedFeatures: `Enable all 8 restaurant modules (dashboard, tables & QR, menu, QR ordering, orders, KDS, billing, reports)${cafeIncludeInventory ? ", inventory, and purchases" : ""}.`,
          logoUrl:
            logoPreviewUrl && logoPreviewUrl.startsWith("http")
              ? logoPreviewUrl
              : null,
          primaryColor,
          secondaryColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to prepare your restaurant workspace.");
        return;
      }
      if (logoPreviewUrl && data.config?.branding) {
        data.config.branding.logoUrl = logoPreviewUrl;
      }
      setGeneration(data as GenerationResult);
      setStep("preview");
    } catch {
      setError("Network error while preparing your Café / Restaurant suite.");
    } finally {
      setLoading(false);
    }
  }

  function handleSelectTrack(next: "restaurant" | "general") {
    setTrack(next);
    setError(null);
    if (next === "restaurant") {
      setCategory("restaurant");
    } else if (category === "restaurant") {
      setCategory("retail");
    }
  }

  return (
    <div className="space-y-6">
      {/* Prominent 2-Track Workspace Selection Menu */}
      <div
        role="radiogroup"
        aria-label="Choose workspace suite"
        className="grid gap-4 sm:grid-cols-2"
      >
        <button
          type="button"
          role="radio"
          aria-checked={track === "restaurant"}
          onClick={() => handleSelectTrack("restaurant")}
          className={cn(
            "flex items-start gap-4 rounded-2xl border p-5 text-left transition-all",
            track === "restaurant"
              ? "border-foreground bg-foreground text-background shadow-sm"
              : "border-border bg-card text-foreground hover:border-foreground/40"
          )}
        >
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
              track === "restaurant"
                ? "border-background/20 bg-background/10 text-background"
                : "border-border bg-muted text-foreground"
            )}
          >
            <UtensilsCrossed className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">Café / Restaurant Suite</p>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide",
                  track === "restaurant"
                    ? "bg-background text-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {track === "restaurant" ? "Selected" : "Hospitality"}
              </span>
            </div>
            <p
              className={cn(
                "text-xs leading-relaxed",
                track === "restaurant" ? "text-background/80" : "text-muted-foreground"
              )}
            >
              Dedicated menu for tables &amp; QR ordering, veg/non-veg digital menu,
              Kitchen Display (KDS), Pay at Counter tokens, UPI Sandbox &amp; GST bills.
            </p>
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={track === "general"}
          onClick={() => handleSelectTrack("general")}
          className={cn(
            "flex items-start gap-4 rounded-2xl border p-5 text-left transition-all",
            track === "general"
              ? "border-foreground bg-foreground text-background shadow-sm"
              : "border-border bg-card text-foreground hover:border-foreground/40"
          )}
        >
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border",
              track === "general"
                ? "border-background/20 bg-background/10 text-background"
                : "border-border bg-muted text-foreground"
            )}
          >
            <Building2 className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">Business &amp; Enterprise ERP</p>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide",
                  track === "general"
                    ? "bg-background text-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {track === "general" ? "Selected" : "General"}
              </span>
            </div>
            <p
              className={cn(
                "text-xs leading-relaxed",
                track === "general" ? "text-background/80" : "text-muted-foreground"
              )}
            >
              Tailored ERP for Retail / Showrooms, Manufacturing, Wholesale, Services,
              or Other businesses with inventory, GST invoicing &amp; accounting.
            </p>
          </div>
        </button>
      </div>

      {!supabaseConfigured || !isAuthenticated ? (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-3 text-xs text-muted-foreground">
          {!supabaseConfigured
            ? "Preview mode: Cloud persistence is not connected yet, so you can compose and preview your bespoke ERP locally."
            : "You are browsing onboarding as a guest. Sign in before launching if you want to save the workspace to your account."}
        </div>
      ) : null}

      {track === "restaurant" ? (
        <form onSubmit={handleRestaurantSubmit} className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              Quick-fill preset:
            </span>
            {RESTAURANT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setCafeName(preset.businessName);
                  setCafeConcept(preset.concept);
                  setCafeStaff(preset.staffCount);
                  setCafeOutlets(preset.outlets);
                  setCafeSections([...preset.sections]);
                  setError(null);
                }}
                className="cursor-pointer rounded-full border border-border bg-card px-3.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:col-span-7">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  1. Café / Restaurant details
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Your brand name, logo, and seating sections power your QR ordering menu and bills.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cafe-name">Café / Restaurant name</Label>
                  <Input
                    id="cafe-name"
                    required
                    placeholder="Roast & Crumb Café"
                    value={cafeName}
                    onChange={(e) => setCafeName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cafe-concept">Concept / Format</Label>
                  <select
                    id="cafe-concept"
                    value={cafeConcept}
                    onChange={(e) => setCafeConcept(e.target.value)}
                    className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {RESTAURANT_CONCEPTS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="cafe-staff">Staff count</Label>
                  <Input
                    id="cafe-staff"
                    type="number"
                    min={1}
                    max={500}
                    value={cafeStaff}
                    onChange={(e) => setCafeStaff(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cafe-outlets">Outlets</Label>
                  <Input
                    id="cafe-outlets"
                    type="number"
                    min={1}
                    max={100}
                    value={cafeOutlets}
                    onChange={(e) => setCafeOutlets(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cafe-currency">Currency</Label>
                  <select
                    id="cafe-currency"
                    value={currency}
                    onChange={(e) =>
                      setCurrency(e.target.value as "INR" | "USD" | "EUR" | "GBP" | "AED")
                    }
                    className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="AED">AED</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Seating sections</Label>
                <div className="flex flex-wrap gap-2">
                  {TABLE_SECTIONS.map((sec) => {
                    const active = cafeSections.includes(sec);
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          setCafeSections((prev) =>
                            active ? prev.filter((s) => s !== sec) : [...prev, sec]
                          )
                        }
                        className={cn(
                          "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-card text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {sec}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <Label>Brand logo &amp; colors</Label>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium hover:bg-muted">
                    <Upload className="h-3.5 w-3.5" />
                    Upload Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleLogoChange}
                      className="hidden"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Primary
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    Accent
                    <input
                      type="color"
                      value={secondaryColor}
                      onChange={(e) => setSecondaryColor(e.target.value)}
                      className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
                    />
                  </label>
                  {logoStatus ? (
                    <span className="text-[11px] text-muted-foreground">{logoStatus}</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="min-w-0 space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:col-span-5">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  2. Included restaurant menu
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Your workspace gets its own dedicated Café &amp; Restaurant sidebar menu.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {RESTAURANT_MODULE_IDS.map((modId) => (
                  <div
                    key={modId}
                    className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 px-3 py-2.5"
                  >
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">
                        {MODULE_METADATA[modId].label}
                      </p>
                      <p className="text-[11px] leading-snug text-muted-foreground">
                        {MODULE_METADATA[modId].description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-dashed border-border px-3 py-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={cafeIncludeInventory}
                  onChange={(e) => setCafeIncludeInventory(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-foreground">Add Kitchen Inventory &amp; Suppliers</strong>
                  <span className="block text-[11px] text-muted-foreground">
                    Optional back-office modules for raw ingredients &amp; vendor POs.
                  </span>
                </span>
              </label>

              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-900 dark:text-amber-200">
                <strong>Payments Ready:</strong> Pay at Counter works immediately +{" "}
                <strong>UPI Online Sandbox</strong> lets you test payments before connecting Razorpay.
              </div>

              <Button type="submit" disabled={loading} className="w-full rounded-full">
                {loading ? "Preparing Restaurant Suite..." : "Preview Café / Restaurant ERP →"}
              </Button>
            </div>
          </div>
        </form>
      ) : (
    <form onSubmit={handleAnalyzeSubmit} className="space-y-6">

      {/* Quick-fill sample buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground mr-1">
          Try a sample brief:
        </span>
        {SAMPLE_TEMPLATES.map((sample) => (
          <button
            key={sample.label}
            type="button"
            onClick={() => applySample(sample)}
            className="rounded-full border border-border bg-card px-3.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            {sample.label}
          </button>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Form Fields */}
        <div className="min-w-0 space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              1. Business identity
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Basic company structure used to scope roles, currency, and branches.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="biz-name">Business name</Label>
              <Input
                id="biz-name"
                required
                placeholder="Urban Threads Pvt Ltd"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="biz-industry">Industry</Label>
              <Input
                id="biz-industry"
                required
                placeholder="Apparel manufacturing, Retail store..."
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="biz-category">Business Type</Label>
              <select
                id="biz-category"
                value={category}
                onChange={(e) => {
                  const next = e.target.value as BusinessCategory;
                  if (next === "restaurant") {
                    handleSelectTrack("restaurant");
                    return;
                  }
                  setCategory(next);
                }}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="retail">Retail / Showroom</option>
                <option value="restaurant">Café / Restaurant</option>
                <option value="manufacturing">Manufacturing</option>
                <option value="services">Services</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="biz-employees">Employees</Label>
              <Input
                id="biz-employees"
                type="number"
                min={1}
                required
                value={employeeCount}
                onChange={(e) => setEmployeeCount(Number(e.target.value))}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="biz-branches">Branches / Locations</Label>
              <Input
                id="biz-branches"
                type="number"
                min={1}
                required
                value={branchCount}
                onChange={(e) => setBranchCount(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="biz-departments">Departments (comma separated)</Label>
              <Input
                id="biz-departments"
                placeholder="Operations, Inventory, Sales, Finance"
                value={departmentsText}
                onChange={(e) => setDepartmentsText(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="biz-currency">Base currency</Label>
              <select
                id="biz-currency"
                value={currency}
                onChange={(e) =>
                  setCurrency(
                    e.target.value as "INR" | "USD" | "EUR" | "GBP" | "AED"
                  )
                }
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
                <option value="AED">AED</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="biz-description">
              Describe how your business operates
            </Label>
            <Textarea
              id="biz-description"
              required
              minLength={5}
              placeholder="Explain what you sell or produce, who handles stock or services, and what approvals or alerts your team needs."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="biz-features">
              Custom fields or special workflows (optional)
            </Label>
            <Input
              id="biz-features"
              placeholder="e.g., track fabric_type on products, notify manager on low stock"
              value={requestedFeatures}
              onChange={(e) => setRequestedFeatures(e.target.value)}
            />
          </div>
        </div>

        {/* Right Rail: Branding + CSV Import */}
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                2. Branding & logo
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Applied directly to your generated ERP header and theme.
              </p>
            </div>

            <div className="flex items-center gap-4">
              {logoPreviewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoPreviewUrl}
                  alt="Uploaded company logo preview"
                  className="h-14 w-14 rounded-xl border border-border object-cover"
                />
              ) : (
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-xl text-sm font-bold text-white"
                  style={{ backgroundColor: primaryColor }}
                >
                  {(businessName || "PE").slice(0, 2).toUpperCase()}
                </div>
              )}

              <div className="flex-1 space-y-1.5">
                <Label
                  htmlFor="logo-upload"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload logo
                </Label>
                <input
                  id="logo-upload"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleLogoChange}
                  className="sr-only"
                />
                <p className="text-[11px] text-muted-foreground">
                  {logoStatus ?? "PNG, JPG, WebP, or SVG up to 2 MB."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="brand-primary">Primary color</Label>
                <Input
                  id="brand-primary"
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-10 p-1 cursor-pointer"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="brand-secondary">Accent color</Label>
                <Input
                  id="brand-secondary"
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="h-10 p-1 cursor-pointer"
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                3. Existing data import (optional)
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Upload CSV files to help the AI detect custom columns automatically.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Entity type for CSV import"
                value={importEntityType}
                onChange={(e) =>
                  setImportEntityType(
                    e.target.value as
                      | "products"
                      | "customers"
                      | "employees"
                      | "suppliers"
                  )
                }
                className="h-10 rounded-lg border border-border bg-card px-2.5 text-base sm:text-xs text-foreground"
              >
                <option value="products">Products</option>
                <option value="customers">Customers</option>
                <option value="employees">Employees</option>
                <option value="suppliers">Suppliers</option>
              </select>

              <Label
                htmlFor="csv-upload"
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Choose CSV file
              </Label>
              <input
                id="csv-upload"
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                className="sr-only"
              />
            </div>

            {imports.length > 0 ? (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {imports.map((imp) => (
                  <li
                    key={imp.entityType}
                    className="flex items-center justify-between gap-2 p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">
                        {imp.fileName} ({imp.entityType})
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground truncate">
                        {imp.rowCount} rows · {imp.headers.slice(0, 4).join(", ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${imp.fileName}`}
                      onClick={() =>
                        setImports((prev) =>
                          prev.filter((i) => i.entityType !== imp.entityType)
                        )
                      }
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={loading}
            className={cn("w-full")}
          >
            {loading ? "Analyzing requirements..." : "Analyze & preview ERP"}
          </Button>
        </div>
      </div>
    </form>
      )}
    </div>
  );
}
