import { z } from "zod";
import { hasModulePermission, type ModuleAction } from "../tenant/permissions.ts";
import { hasLegacyModuleAccessViaGranular } from "../iam/permissions.ts";
import type { CoreModuleId, ErpConfig } from "../validation/erp-config.ts";

export type AiRiskTier =
  | "read_only"
  | "reversible_draft"
  | "approval_required"
  | "sensitive_confirm";

export const AI_TOOL_NAMES = [
  "get_sales_summary",
  "get_financial_report",
  "get_inventory_alerts",
  "get_overdue_receivables",
  "get_supplier_comparison",
  "get_attendance_summary",
  "generate_business_report",
  "create_warehouse_draft",
  "create_purchase_order_draft",
  "create_sales_quotation_draft",
  "create_workflow_rule_draft",
] as const;

export type AiToolName = (typeof AI_TOOL_NAMES)[number];

export interface AiToolSpec {
  name: AiToolName;
  description: string;
  riskTier: AiRiskTier;
  requiredModule: CoreModuleId;
  requiredAction: ModuleAction;
  ownerOnly?: boolean;
  argsSchema: z.ZodTypeAny;
}

export const AI_TOOL_REGISTRY: Record<AiToolName, AiToolSpec> = {
  get_sales_summary: {
    name: "get_sales_summary",
    description: "Summarize sales revenue, order count, and recent invoices.",
    riskTier: "read_only",
    requiredModule: "sales",
    requiredAction: "read",
    argsSchema: z.object({
      periodDays: z.coerce.number().int().min(1).max(365).default(30),
    }),
  },
  get_financial_report: {
    name: "get_financial_report",
    description:
      "Analyze ledger profit, expenses, cash flow, and GST tax summary.",
    riskTier: "read_only",
    requiredModule: "accounting",
    requiredAction: "read",
    argsSchema: z.object({}),
  },
  get_inventory_alerts: {
    name: "get_inventory_alerts",
    description:
      "Identify products at or below reorder level and low warehouse stock.",
    riskTier: "read_only",
    requiredModule: "inventory",
    requiredAction: "read",
    argsSchema: z.object({
      limit: z.coerce.number().int().min(1).max(50).default(15),
    }),
  },
  get_overdue_receivables: {
    name: "get_overdue_receivables",
    description: "List unpaid/invoiced customer sales orders and overdue balances.",
    riskTier: "read_only",
    requiredModule: "sales",
    requiredAction: "read",
    argsSchema: z.object({}),
  },
  get_supplier_comparison: {
    name: "get_supplier_comparison",
    description: "Compare suppliers by payment terms, city, and order volume.",
    riskTier: "read_only",
    requiredModule: "purchases",
    requiredAction: "read",
    argsSchema: z.object({
      search: z.string().trim().max(80).optional().default(""),
    }),
  },
  get_attendance_summary: {
    name: "get_attendance_summary",
    description: "Summarize absent/leave attendance records and pending leaves.",
    riskTier: "read_only",
    requiredModule: "employees",
    requiredAction: "read",
    argsSchema: z.object({
      days: z.coerce.number().int().min(1).max(90).default(7),
    }),
  },
  generate_business_report: {
    name: "generate_business_report",
    description:
      "Generate a consolidated executive KPI snapshot across revenue, purchases, inventory valuation, and team.",
    riskTier: "read_only",
    requiredModule: "reports",
    requiredAction: "read",
    argsSchema: z.object({}),
  },
  create_warehouse_draft: {
    name: "create_warehouse_draft",
    description:
      "Prepare adding a new warehouse/godown branch (requires explicit human approval).",
    riskTier: "approval_required",
    requiredModule: "warehouses",
    requiredAction: "write",
    argsSchema: z.object({
      name: z.string().trim().min(2).max(80),
      code: z.string().trim().min(2).max(20),
      location: z.string().trim().max(120).default(""),
    }),
  },
  create_purchase_order_draft: {
    name: "create_purchase_order_draft",
    description:
      "Prepare a draft Purchase Order for supplier replenishment (requires explicit approval).",
    riskTier: "approval_required",
    requiredModule: "purchases",
    requiredAction: "write",
    argsSchema: z.object({
      supplierName: z.string().trim().min(1).max(120),
      notes: z.string().trim().max(300).default(""),
      items: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            qty: z.coerce.number().int().min(1).max(100_000),
            unitCost: z.coerce.number().min(0).max(10_000_000),
          })
        )
        .min(1)
        .max(20),
    }),
  },
  create_sales_quotation_draft: {
    name: "create_sales_quotation_draft",
    description:
      "Prepare a Sales Quotation / Estimate for a buyer (requires explicit approval).",
    riskTier: "reversible_draft",
    requiredModule: "sales",
    requiredAction: "write",
    argsSchema: z.object({
      customerName: z.string().trim().min(1).max(120),
      gstRate: z.coerce.number().min(0).max(28).default(18),
      items: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            qty: z.coerce.number().int().min(1).max(100_000),
            unitPrice: z.coerce.number().min(0).max(10_000_000),
          })
        )
        .min(1)
        .max(20),
    }),
  },
  create_workflow_rule_draft: {
    name: "create_workflow_rule_draft",
    description:
      "Propose a new automated workspace workflow rule (owner approval required).",
    riskTier: "approval_required",
    requiredModule: "dashboard",
    requiredAction: "write",
    ownerOnly: true,
    argsSchema: z.object({
      name: z.string().trim().min(2).max(80),
      trigger: z.enum([
        "inventory.below_threshold",
        "sales.order_created",
        "sales.invoice_approved",
        "purchases.po_created",
        "purchases.goods_received",
        "employees.leave_requested",
        "customer.created",
      ]),
      action: z.enum([
        "notify_manager",
        "notify_owner",
        "create_draft_po",
        "deduct_stock",
        "increment_stock",
        "send_invoice_email",
      ]),
    }),
  },
};

export function assertAiToolAuthorized(params: {
  toolName: AiToolName;
  config: ErpConfig;
  roleKey: string;
  trialExpired: boolean;
  iamPermissions?: readonly string[];
  hasIamRoleRow?: boolean;
}): { allowed: true } | { allowed: false; reason: string; status: number } {
  const spec = AI_TOOL_REGISTRY[params.toolName];
  if (!spec) {
    return { allowed: false, reason: "Unknown AI tool.", status: 400 };
  }

  if (spec.riskTier !== "read_only" && params.trialExpired) {
    return {
      allowed: false,
      reason:
        "Your 14-day free trial has expired. Upgrade your plan to execute mutating AI actions.",
      status: 402,
    };
  }

  if (spec.ownerOnly && params.roleKey !== "owner") {
    return {
      allowed: false,
      reason: `Tool '${spec.name}' requires workspace Owner authority.`,
      status: 403,
    };
  }

  const effectiveMod =
    spec.requiredModule === "warehouses" &&
    !params.config.modules.includes("warehouses") &&
    params.config.modules.includes("inventory")
      ? "inventory"
      : spec.requiredModule;

  if (!params.config.modules.includes(effectiveMod)) {
    return {
      allowed: false,
      reason: `Module '${spec.requiredModule}' is not enabled in this workspace.`,
      status: 403,
    };
  }

  const modulePermitted =
    params.roleKey === "owner" ||
    (params.hasIamRoleRow && params.iamPermissions
      ? hasLegacyModuleAccessViaGranular(
          params.iamPermissions,
          effectiveMod,
          spec.requiredAction
        )
      : hasModulePermission(
          params.config,
          params.roleKey,
          effectiveMod,
          spec.requiredAction
        ));

  if (!modulePermitted) {
    return {
      allowed: false,
      reason: `Your role '${params.roleKey}' does not have '${spec.requiredAction}' permission for '${spec.requiredModule}'.`,
      status: 403,
    };
  }

  return { allowed: true };
}

export function validateAiToolArgs<T extends AiToolName>(
  toolName: T,
  rawArgs: unknown
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  const spec = AI_TOOL_REGISTRY[toolName];
  const parsed = spec.argsSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        `Invalid arguments for tool '${toolName}'.`,
    };
  }
  return { ok: true, args: parsed.data as Record<string, unknown> };
}

export function deterministicRoutePrompt(
  prompt: string,
  activeModule: string
): { toolName: AiToolName; args: Record<string, unknown>; summary: string } {
  const lower = prompt.toLowerCase();

  if (/(create|add|new).*(warehouse|godown|branch|depot)/.test(lower)) {
    const cityMatch = prompt.match(/\bin\s+([A-Za-z][A-Za-z\s]{1,30})/i);
    const city = cityMatch?.[1]?.trim() || "Branch";
    const code = `WH-${city.replace(/[^A-Za-z0-9]/g, "").slice(0, 5).toUpperCase()}`;
    return {
      toolName: "create_warehouse_draft",
      args: { name: `${city} Warehouse`, code, location: city },
      summary: `Prepare new warehouse "${city} Warehouse" (${code})`,
    };
  }

  if (/(workflow|approval|rule|alert.*when)/.test(lower)) {
    const isPurchase = lower.includes("purchase") || lower.includes("po");
    return {
      toolName: "create_workflow_rule_draft",
      args: {
        name: isPurchase
          ? "High-Value PO Owner Alert"
          : "Automated Low-Stock Manager Alert",
        trigger: isPurchase ? "purchases.po_created" : "inventory.below_threshold",
        action: isPurchase ? "notify_owner" : "notify_manager",
      },
      summary: "Propose automated workflow notification rule",
    };
  }

  if (/(prepare|create|draft).*(purchase order|po\b)/.test(lower)) {
    return {
      toolName: "create_purchase_order_draft",
      args: {
        supplierName: "Primary Vendor",
        notes: `AI Draft from prompt: ${prompt.slice(0, 120)}`,
        items: [{ name: "Replenishment Stock Item", qty: 10, unitCost: 500 }],
      },
      summary: "Prepare a draft Purchase Order for review",
    };
  }

  if (/(quotation|quote|estimate)/.test(lower)) {
    return {
      toolName: "create_sales_quotation_draft",
      args: {
        customerName: "Walk-in / Prospective Buyer",
        gstRate: 18,
        items: [{ name: "Quoted Product / Service", qty: 1, unitPrice: 2500 }],
      },
      summary: "Prepare a GST Sales Quotation draft for review",
    };
  }

  if (/(overdue|unpaid|receivable|outstanding|due)/.test(lower)) {
    return {
      toolName: "get_overdue_receivables",
      args: {},
      summary: "Retrieve unpaid customer invoices and outstanding receivables",
    };
  }

  if (/(profit|loss|cash flow|gst|tax|balance sheet|accounting)/.test(lower)) {
    return {
      toolName: "get_financial_report",
      args: {},
      summary: "Analyze profit, expenses, cash flow, and GST position",
    };
  }

  if (/(stock|inventory|reorder|run out|shortage)/.test(lower)) {
    return {
      toolName: "get_inventory_alerts",
      args: { limit: 15 },
      summary: "Check low-stock products and reorder thresholds",
    };
  }

  if (/(supplier|vendor|compare)/.test(lower)) {
    return {
      toolName: "get_supplier_comparison",
      args: {},
      summary: "Compare supplier terms and purchase order totals",
    };
  }

  if (/(absent|attendance|leave|staff|employee)/.test(lower)) {
    return {
      toolName: "get_attendance_summary",
      args: { days: 7 },
      summary: "Summarize recent attendance, absences, and pending leave requests",
    };
  }

  if (/(report|monthly|summary|overview|kpi)/.test(lower)) {
    return {
      toolName: "generate_business_report",
      args: {},
      summary: "Generate a consolidated business report",
    };
  }

  if (activeModule === "accounting") {
    return {
      toolName: "get_financial_report",
      args: {},
      summary: "Summarize ledger profitability and GST position",
    };
  }
  if (activeModule === "inventory" || activeModule === "warehouses") {
    return {
      toolName: "get_inventory_alerts",
      args: { limit: 15 },
      summary: "Check live stock watchlist and reorder risks",
    };
  }

  return {
    toolName: "get_sales_summary",
    args: { periodDays: 30 },
    summary: "Summarize this month's sales revenue and recent orders",
  };
}
