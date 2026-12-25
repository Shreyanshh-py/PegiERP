import { z } from "zod";

export const CORE_MODULE_IDS = [
  "dashboard",
  "accounting",
  "inventory",
  "employees",
  "customers",
  "sales",
  "purchases",
  "reports",
  "warehouses",
  "production",
  "bookings",
  "projects",
  "pos",
  "documents",
  "restaurant_dashboard",
  "restaurant_tables",
  "restaurant_menu",
  "restaurant_qr",
  "restaurant_orders",
  "restaurant_kitchen",
  "restaurant_billing",
  "restaurant_reports",
] as const;

export const RESTAURANT_MODULE_IDS = [
  "restaurant_dashboard",
  "restaurant_tables",
  "restaurant_menu",
  "restaurant_qr",
  "restaurant_orders",
  "restaurant_kitchen",
  "restaurant_billing",
  "restaurant_reports",
] as const;

export type RestaurantModuleId = (typeof RESTAURANT_MODULE_IDS)[number];

export type CoreModuleId = (typeof CORE_MODULE_IDS)[number];

export const BUSINESS_CATEGORIES = [
  "manufacturing",
  "retail",
  "restaurant",
  "services",
  "other",
] as const;

export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

export const MODULE_METADATA: Record<
  CoreModuleId,
  { label: string; description: string; mvpCore: boolean }
> = {
  dashboard: {
    label: "Dashboard",
    description: "Centralized KPIs, alerts, and operational feed.",
    mvpCore: true,
  },
  accounting: {
    label: "Accounting",
    description: "Chart of accounts, double-entry ledger, GST, payments & statements.",
    mvpCore: true,
  },
  inventory: {
    label: "Inventory",
    description: "Products, SKUs, stock movements, and low-stock thresholds.",
    mvpCore: true,
  },
  employees: {
    label: "Employees",
    description: "Staff directory, departments, attendance, and role access.",
    mvpCore: true,
  },
  customers: {
    label: "Customers",
    description: "Client profiles, segments, and purchase history.",
    mvpCore: true,
  },
  sales: {
    label: "Sales",
    description: "Sales orders, discounts, invoices, and collections.",
    mvpCore: true,
  },
  purchases: {
    label: "Purchases",
    description: "Suppliers, purchase orders, approvals, and goods received.",
    mvpCore: true,
  },
  reports: {
    label: "Reports",
    description: "Revenue, inventory valuation, and CSV exports.",
    mvpCore: true,
  },
  warehouses: {
    label: "Warehouses",
    description: "Multi-location storage and inter-branch stock transfers.",
    mvpCore: false,
  },
  production: {
    label: "Production",
    description: "Manufacturing batches, bills of materials, and QC stages.",
    mvpCore: false,
  },
  bookings: {
    label: "Bookings",
    description: "Service appointments, technician dispatch, and SLAs.",
    mvpCore: false,
  },
  projects: {
    label: "Projects",
    description: "Projects, tasks, milestones, timesheets, and budgets.",
    mvpCore: false,
  },
  pos: {
    label: "Point of Sale",
    description: "Retail counter sessions, fast checkout, and receipts.",
    mvpCore: false,
  },
  documents: {
    label: "Documents",
    description: "Versioned business files, policies, and SOP vault.",
    mvpCore: false,
  },
  restaurant_dashboard: {
    label: "Restaurant Dashboard",
    description: "Live café & restaurant sales, orders, occupancy, and kitchen KPIs.",
    mvpCore: false,
  },
  restaurant_tables: {
    label: "Table Management",
    description: "Sections, floor availability, and unique table QR codes.",
    mvpCore: false,
  },
  restaurant_menu: {
    label: "Menu Management",
    description: "Categories, food photos, INR pricing, veg/non-veg, variants & add-ons.",
    mvpCore: false,
  },
  restaurant_qr: {
    label: "QR Ordering",
    description: "Customer-facing mobile ordering settings, UPI & Pay at Counter options.",
    mvpCore: false,
  },
  restaurant_orders: {
    label: "Order Management",
    description: "Incoming QR & counter orders, statuses, filters, and payment tracking.",
    mvpCore: false,
  },
  restaurant_kitchen: {
    label: "Kitchen Display",
    description: "Live KDS order tickets, elapsed timers, and preparation stages.",
    mvpCore: false,
  },
  restaurant_billing: {
    label: "Restaurant Billing",
    description: "GST billing, counter collections, refunds, and ledger integration.",
    mvpCore: false,
  },
  restaurant_reports: {
    label: "Restaurant Reports",
    description: "Best-sellers, category sales, payment splits, and CSV exports.",
    mvpCore: false,
  },
};

export const WORKFLOW_TRIGGERS = [
  "inventory.below_threshold",
  "sales.order_created",
  "sales.invoice_approved",
  "purchases.po_created",
  "purchases.goods_received",
  "employees.leave_requested",
  "customer.created",
  "restaurant.order_created",
  "restaurant.payment_received",
] as const;

export const WORKFLOW_ACTIONS = [
  "notify_manager",
  "notify_owner",
  "create_draft_po",
  "deduct_stock",
  "increment_stock",
  "send_invoice_email",
] as const;

export const SUPPORTED_ENTITIES = [
  "products",
  "customers",
  "employees",
  "orders",
  "suppliers",
  "warehouses",
] as const;

const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a 6-digit hex value like #202124.");

const SnakeKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,40}$/, "Key must be lowercase snake_case.");

export const CustomFieldSchema = z.object({
  entity: z.enum(SUPPORTED_ENTITIES),
  key: SnakeKeySchema,
  label: z.string().trim().min(1).max(60),
  type: z.enum(["text", "number", "select", "boolean", "date"]),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1)).optional(),
});

export const CustomEntitySchema = z.object({
  slug: SnakeKeySchema,
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).default(""),
  fields: z
    .array(
      z.object({
        key: SnakeKeySchema,
        label: z.string().trim().min(1).max(60),
        type: z.enum(["text", "number", "select", "boolean", "date"]),
        required: z.boolean().default(false),
      })
    )
    .max(12),
});

export const RoleDefinitionSchema = z.object({
  key: SnakeKeySchema,
  label: z.string().trim().min(1).max(50),
  description: z.string().trim().max(160).default(""),
  permissions: z.array(z.string().regex(/^[a-z_]+:(read|write|approve|export|\*)$/)).min(1),
});

export const DashboardWidgetSchema = z.object({
  id: SnakeKeySchema,
  title: z.string().trim().min(2).max(60),
  module: z.enum(CORE_MODULE_IDS),
  metricType: z.enum(["kpi", "chart", "table", "alerts"]),
  span: z.union([z.literal(1), z.literal(2)]).default(1),
});

export const WorkflowRuleSchema = z.object({
  id: SnakeKeySchema,
  name: z.string().trim().min(2).max(80),
  trigger: z.enum(WORKFLOW_TRIGGERS),
  action: z.enum(WORKFLOW_ACTIONS),
  enabled: z.boolean().default(true),
});

export const ErpConfigSchema = z.object({
  schemaVersion: z.literal("1.0"),
  business: z.object({
    name: z.string().trim().min(2).max(100),
    slug: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/)
      .optional(),
    category: z.enum(BUSINESS_CATEGORIES),
    industry: z.string().trim().min(2).max(80),
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
    employeeCount: z.number().int().min(1).max(100000),
    branchCount: z.number().int().min(1).max(1000).default(1),
    departments: z.array(z.string().trim().min(1).max(50)).max(20),
  }),
  branding: z.object({
    logoUrl: z.string().nullable().default(null),
    primaryColor: HexColorSchema.default("#202124"),
    secondaryColor: HexColorSchema.default("#F9AB00"),
  }),
  modules: z.array(z.enum(CORE_MODULE_IDS)).min(2),
  roles: z.array(RoleDefinitionSchema).min(1),
  customFields: z.array(CustomFieldSchema).max(30),
  customEntities: z.array(CustomEntitySchema).max(10).default([]),
  dashboardWidgets: z.array(DashboardWidgetSchema).min(1).max(12),
  workflows: z.array(WorkflowRuleSchema).max(15),
  rationale: z.string().trim().max(400).default(""),
});

export type ErpConfig = z.infer<typeof ErpConfigSchema>;

export interface ConfigValidationResult {
  valid: boolean;
  config?: ErpConfig;
  errors: string[];
  warnings: string[];
}

export function validateErpConfig(rawInput: unknown): ConfigValidationResult {
  const parsed = ErpConfigSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "config"}: ${issue.message}`
      ),
      warnings: [],
    };
  }

  const config = structuredClone(parsed.data);
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Deduplicate modules and guarantee dashboard is enabled
  const uniqueModules = Array.from(new Set(config.modules));
  if (!uniqueModules.includes("dashboard")) {
    uniqueModules.unshift("dashboard");
    warnings.push("Added required 'dashboard' module automatically.");
  }
  config.modules = uniqueModules;

  // 2. Ensure an owner role exists
  const hasOwner = config.roles.some((role) => role.key === "owner");
  if (!hasOwner) {
    errors.push("roles: Configuration must define an 'owner' role.");
  }

  // 3. Validate unique custom field keys per entity and select options
  const seenFields = new Set<string>();
  for (const field of config.customFields) {
    const composite = `${field.entity}.${field.key}`;
    if (seenFields.has(composite)) {
      errors.push(`customFields: Duplicate field '${composite}'.`);
    }
    seenFields.add(composite);

    if (
      field.type === "select" &&
      (!field.options || field.options.length === 0)
    ) {
      errors.push(
        `customFields: Select field '${composite}' must define at least one option.`
      );
    }
  }

  // 4. Filter role permissions & dashboard widgets against enabled modules
  const enabledSet = new Set<string>(config.modules);
  for (const role of config.roles) {
    const invalidPerms = role.permissions.filter((perm) => {
      const [mod] = perm.split(":");
      return mod !== "all" && !enabledSet.has(mod);
    });
    if (invalidPerms.length > 0) {
      role.permissions = role.permissions.filter(
        (perm) => !invalidPerms.includes(perm)
      );
      warnings.push(
        `Removed permissions on disabled modules for role '${role.key}': ${invalidPerms.join(", ")}`
      );
      if (role.permissions.length === 0) {
        role.permissions = ["dashboard:read"];
      }
    }
  }

  config.dashboardWidgets = config.dashboardWidgets.filter((widget) => {
    const allowed = enabledSet.has(widget.module);
    if (!allowed) {
      warnings.push(
        `Removed dashboard widget '${widget.id}' because module '${widget.module}' is disabled.`
      );
    }
    return allowed;
  });

  if (config.dashboardWidgets.length === 0) {
    config.dashboardWidgets.push({
      id: "overview_kpi",
      title: "Operational Overview",
      module: "dashboard",
      metricType: "kpi",
      span: 1,
    });
  }

  // 5. Check workflow trigger module alignment
  for (const wf of config.workflows) {
    const [triggerPrefix] = wf.trigger.split(".");
    if (triggerPrefix === "restaurant") {
      const hasRestaurant =
        enabledSet.has("restaurant_orders") ||
        enabledSet.has("restaurant_billing") ||
        enabledSet.has("restaurant_dashboard");
      if (!hasRestaurant) {
        errors.push(
          `workflows: Trigger '${wf.trigger}' requires a restaurant module to be enabled.`
        );
      }
      continue;
    }
    const moduleKey =
      triggerPrefix === "customer" ? "customers" : triggerPrefix;
    if (!enabledSet.has(moduleKey)) {
      errors.push(
        `workflows: Trigger '${wf.trigger}' requires module '${moduleKey}' to be enabled.`
      );
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  return { valid: true, config, errors: [], warnings };
}
