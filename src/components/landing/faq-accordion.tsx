"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuthStatus } from "@/lib/auth/use-auth-status";

interface FaqItem {
  category: string;
  question: string;
  answer: string;
}

const FAQ_CATEGORIES = [
  "All",
  "Getting Started",
  "AI & Customization",
  "Billing & Invoices",
  "Security & Data",
];

const FAQ_ITEMS: FaqItem[] = [
  {
    category: "Getting Started",
    question: "What does PEGIERP actually create after I describe my business?",
    answer:
      "Within seconds of describing your operations, PEGIERP provisions a complete working ERP workspace tailored to your company. It activates only the modules you need—such as Inventory, Sales, Purchases, Production, Warehouses, Employees, or Finance—configures custom fields for your industry, sets up GST-ready tax defaults, and applies your brand colors and logo.",
  },
  {
    category: "Getting Started",
    question: "How does the 14-day free trial work?",
    answer:
      "Every new account receives full access to create and operate live workspaces for 14 days at zero cost, with no credit card required upfront. You can invite teammates, generate classic PDF GST invoices, track godown stock levels, and test live AI refinements before choosing a Growth or Enterprise plan.",
  },
  {
    category: "Getting Started",
    question: "Is PEGIERP tailored for Indian businesses and GST workflows?",
    answer:
      "Yes. PEGIERP supports INR (₹) formatting by default alongside international currencies, HSN/SAC product codes, Buyer GSTIN fields on customer profiles, SGST/CGST/IGST tax breakdowns on invoices, and godown/warehouse terminology used across Indian retail, textile, manufacturing, and wholesale operations.",
  },
  {
    category: "AI & Customization",
    question: "Can I add new fields, warehouses, or modules after my ERP goes live?",
    answer:
      "Yes. Open the AI Assistant inside any workspace as an owner and describe what you want in plain language—for example, adding a new Surat godown, capturing Buyer GSTIN on customer records, or enabling Production Batches. You will see a clear change preview first, and nothing changes until you click Approve & Apply.",
  },
  {
    category: "AI & Customization",
    question: "What happens if an AI change is not what I wanted?",
    answer:
      "Every approved configuration update creates a versioned snapshot. You can review your revision history inside AI Assistant and restore any previous version with a single click—your underlying business records stay completely safe.",
  },
  {
    category: "Billing & Invoices",
    question: "How do PDF invoices, Email, and WhatsApp dispatch work?",
    answer:
      "Whenever you generate an invoice from Sales, PEGIERP creates a classic printable PDF tax invoice featuring your registered company name, GST breakdown, itemized totals, and terms. When a buyer email address is present, PEGIERP can email the PDF invoice directly, and gives you a one-click WhatsApp dispatch option with a pre-filled invoice summary.",
  },
  {
    category: "Billing & Invoices",
    question: "How do staff roles and permissions work across branches?",
    answer:
      "Owners can invite employees and assign clear operational roles—such as Store Manager, Inventory Clerk, Accountant, or Sales Executive—directly from the Employees & Roles module. Each team member sees only the workspaces, menus, and actions permitted for their role.",
  },
  {
    category: "Security & Data",
    question: "Is each business workspace completely isolated from other companies?",
    answer:
      "Yes. Every company workspace operates inside a strictly isolated tenant boundary. Your products, customer contacts, invoices, stock movements, and staff accounts are never shared across organizations, and all modifications are restricted by authenticated workspace membership.",
  },
  {
    category: "Security & Data",
    question: "Can I export my reports and delete a workspace if I no longer need it?",
    answer:
      "Yes. The Reports module includes one-click CSV exports for inventory valuation, sales registers, and stock audits. If you ever want to retire a test or secondary company workspace, owners can permanently remove it anytime from the workspace header.",
  },
];

export function FaqAccordion() {
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const { signedIn } = useAuthStatus();

  const visibleItems =
    selectedCategory === "All"
      ? FAQ_ITEMS
      : FAQ_ITEMS.filter((item) => item.category === selectedCategory);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-2">
        {FAQ_CATEGORIES.map((category) => {
          const active = selectedCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => {
                setSelectedCategory(category);
                setOpenIndex(0);
              }}
              className={cn(
                "rounded-full border px-4 py-1.5 text-xs font-medium transition-colors",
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

      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {visibleItems.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div key={item.question} className="transition-colors">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left hover:bg-muted/30"
              >
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    {item.category}
                  </span>
                  <h2 className="mt-1 text-base font-medium text-foreground">
                    {item.question}
                  </h2>
                </div>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300",
                    isOpen ? "rotate-180 text-foreground" : ""
                  )}
                />
              </button>
              <div
                className={cn(
                  "grid transition-all duration-300 ease-out",
                  isOpen
                    ? "grid-rows-[1fr] opacity-100"
                    : "grid-rows-[0fr] opacity-0"
                )}
              >
                <div className="overflow-hidden">
                  <p className="px-6 pb-5 text-sm leading-relaxed text-muted-foreground">
                    {item.answer}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-border bg-muted/40 p-6 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-semibold text-foreground">
            Still exploring how PEGIERP fits your operation?
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse our step-by-step documentation guide or launch a live 14-day trial workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/docs"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted"
          >
            Read documentation
          </Link>
          <Link
            href={signedIn ? "/dashboard" : "/register"}
            className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-5 py-2 text-xs font-medium text-background hover:bg-foreground/90"
          >
            {signedIn ? "Open Workspaces" : "Start free trial"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
