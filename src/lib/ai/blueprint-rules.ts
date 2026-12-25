import { slugifyBusinessName } from "../tenant/slug.ts";
import {
  type BusinessCategory,
  type CoreModuleId,
  type ErpConfig,
} from "../validation/erp-config.ts";

export interface OnboardingBusinessInput {
  businessName: string;
  industry: string;
  category: BusinessCategory;
  description: string;
  employeeCount: number;
  branchCount: number;
  departments: string[];
  currency: "INR" | "USD" | "EUR" | "GBP" | "AED";
  requestedFeatures?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  secondaryColor?: string;
  importedHeaders?: { entityType: string; headers: string[] }[];
  clarificationAnswers?: Record<string, string>;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  placeholder: string;
}

export interface AnalysisResult {
  needsClarification: boolean;
  questions: ClarificationQuestion[];
  inferredCategory: BusinessCategory;
  recommendedModules: CoreModuleId[];
}

export function analyzeBusinessRequirements(
  input: OnboardingBusinessInput
): AnalysisResult {
  const combined =
    `${input.industry} ${input.description} ${input.requestedFeatures ?? ""}`.toLowerCase();

  let inferredCategory: BusinessCategory = input.category;
  if (
    input.category === "restaurant" ||
    combined.includes("restaurant") ||
    combined.includes("cafe") ||
    combined.includes("café") ||
    combined.includes("bistro") ||
    combined.includes("bakery") ||
    combined.includes("dine-in") ||
    combined.includes("kitchen") ||
    combined.includes("coffee shop") ||
    combined.includes("dhaba") ||
    combined.includes("food court") ||
    combined.includes("pizzeria")
  ) {
    inferredCategory = "restaurant";
  } else if (
    combined.includes("manufactur") ||
    combined.includes("factory") ||
    combined.includes("garment") ||
    combined.includes("furniture") ||
    combined.includes("textile") ||
    combined.includes("saree") ||
    combined.includes("mill")
  ) {
    inferredCategory = "manufacturing";
  } else if (
    combined.includes("service") ||
    combined.includes("agency") ||
    combined.includes("clinic") ||
    combined.includes("repair") ||
    combined.includes("booking") ||
    combined.includes("salon") ||
    combined.includes("amc")
  ) {
    inferredCategory = "services";
  } else if (
    combined.includes("retail") ||
    combined.includes("store") ||
    combined.includes("shop") ||
    combined.includes("showroom") ||
    combined.includes("kirana") ||
    combined.includes("dukaan") ||
    combined.includes("pharma") ||
    combined.includes("wholesal") ||
    combined.includes("distribut")
  ) {
    inferredCategory = "retail";
  }

  const recommended = new Set<CoreModuleId>(
    inferredCategory === "restaurant"
      ? [
          "dashboard",
          "restaurant_dashboard",
          "restaurant_tables",
          "restaurant_menu",
          "restaurant_qr",
          "restaurant_orders",
          "restaurant_kitchen",
          "restaurant_billing",
          "restaurant_reports",
          "accounting",
          "employees",
          "sales",
          "reports",
        ]
      : [
          "dashboard",
          "accounting",
          "employees",
          "customers",
          "sales",
          "reports",
        ]
  );

  if (inferredCategory === "restaurant") {
    if (
      combined.includes("inventory") ||
      combined.includes("stock") ||
      combined.includes("ingredient") ||
      combined.includes("supplier") ||
      combined.includes("purchase")
    ) {
      recommended.add("inventory");
      recommended.add("purchases");
    }
  } else if (inferredCategory === "manufacturing") {
    recommended.add("inventory");
    recommended.add("purchases");
    recommended.add("production");
  } else if (inferredCategory === "retail") {
    recommended.add("inventory");
    recommended.add("purchases");
  } else if (inferredCategory === "services") {
    recommended.add("bookings");
    if (
      combined.includes("part") ||
      combined.includes("stock") ||
      combined.includes("inventory")
    ) {
      recommended.add("inventory");
    }
  } else {
    recommended.add("inventory");
  }

  if (
    inferredCategory !== "restaurant" &&
    (input.branchCount > 1 ||
      combined.includes("warehouse") ||
      combined.includes("godown"))
  ) {
    recommended.add("warehouses");
    recommended.add("inventory");
  }

  const questions: ClarificationQuestion[] = [];
  const hasAnswers =
    input.clarificationAnswers &&
    Object.values(input.clarificationAnswers).some((v) => v.trim().length > 0);

  if (!hasAnswers) {
    if (input.description.trim().length < 35) {
      questions.push({
        id: "core_workflow",
        question:
          "What are the 2 or 3 daily operations your team spends the most time tracking?",
        placeholder: "e.g., raw fabric inward, supplier POs, low-stock alerts",
      });
    }
    if (
      inferredCategory !== "services" &&
      !combined.includes("warehouse") &&
      input.branchCount > 1
    ) {
      questions.push({
        id: "stock_transfer",
        question:
          "Do your branches share one central warehouse or track separate branch inventory?",
        placeholder: "e.g., Central warehouse in Surat supplying 3 showrooms",
      });
    }
  }

  return {
    needsClarification: questions.length > 0,
    questions,
    inferredCategory,
    recommendedModules: Array.from(recommended),
  };
}

export function buildDeterministicConfig(
  input: OnboardingBusinessInput
): ErpConfig {
  const analysis = analyzeBusinessRequirements(input);
  const category = analysis.inferredCategory;
  const combined =
    `${input.industry} ${input.description} ${input.requestedFeatures ?? ""} ${Object.values(input.clarificationAnswers ?? {}).join(" ")}`.toLowerCase();

  const modules = [...analysis.recommendedModules];
  const customFields: ErpConfig["customFields"] = [];
  const customEntities: ErpConfig["customEntities"] = [];
  const workflows: ErpConfig["workflows"] = [];

  if (
    combined.includes("fabric") ||
    combined.includes("apparel") ||
    combined.includes("cloth") ||
    combined.includes("textile") ||
    combined.includes("saree")
  ) {
    customFields.push(
      {
        entity: "products",
        key: "fabric_type",
        label: "Fabric type",
        type: "select",
        required: true,
        options: ["Cotton", "Linen", "Denim", "Polyester Blend"],
      },
      {
        entity: "products",
        key: "gsm_weight",
        label: "GSM weight",
        type: "number",
        required: false,
      }
    );
  } else if (combined.includes("wood") || combined.includes("furniture")) {
    customFields.push({
      entity: "products",
      key: "wood_type",
      label: "Wood type",
      type: "select",
      required: true,
      options: ["Teak", "Sheesham", "Oak", "Engineered Wood"],
    });
  } else if (combined.includes("pharma") || combined.includes("chemist") || combined.includes("medical")) {
    customFields.push(
      {
        entity: "products",
        key: "batch_expiry",
        label: "Batch expiry date",
        type: "date",
        required: false,
      },
      {
        entity: "products",
        key: "hsn_code",
        label: "HSN / Tax code",
        type: "text",
        required: false,
      }
    );
  } else if (category === "services") {
    customFields.push(
      {
        entity: "customers",
        key: "service_tier",
        label: "Service tier",
        type: "select",
        required: false,
        options: ["Standard", "Priority AMC", "Enterprise SLA"],
      },
      {
        entity: "orders",
        key: "scheduled_date",
        label: "Scheduled visit date",
        type: "date",
        required: false,
      }
    );
  } else {
    customFields.push({
      entity: "products",
      key: "hsn_code",
      label: "HSN / Tax code",
      type: "text",
      required: false,
    });
  }

  // Indian GST & payment mode defaults for INR businesses
  if (input.currency === "INR") {
    customFields.push(
      {
        entity: "customers",
        key: "gstin",
        label: "Buyer GSTIN",
        type: "text",
        required: false,
      },
      {
        entity: "orders",
        key: "payment_mode",
        label: "Payment mode",
        type: "select",
        required: false,
        options: ["UPI", "NEFT / RTGS", "Cash", "Net-30 Credit"],
      }
    );
  }

  if (category === "manufacturing") {
    customEntities.push({
      slug: "production_batches",
      name: "Production Batches",
      description:
        "Track manufacturing runs, raw material allocation, and QC status.",
      fields: [
        { key: "batch_code", label: "Batch code", type: "text", required: true },
        {
          key: "target_qty",
          label: "Target quantity",
          type: "number",
          required: true,
        },
        {
          key: "due_date",
          label: "Completion date",
          type: "date",
          required: false,
        },
      ],
    });
  } else if (category === "services") {
    customEntities.push({
      slug: "service_appointments",
      name: "Service Appointments",
      description:
        "Schedule client visits, technician assignments, and sign-offs.",
      fields: [
        { key: "visit_date", label: "Visit date", type: "date", required: true },
        { key: "site_city", label: "Site city", type: "text", required: true },
        { key: "sla_met", label: "SLA met", type: "boolean", required: false },
      ],
    });
  }

  if (modules.includes("inventory")) {
    workflows.push({
      id: "low_stock_alert",
      name: "Low stock alert",
      trigger: "inventory.below_threshold",
      action: "notify_manager",
      enabled: true,
    });
  }

  if (category === "restaurant") {
    workflows.push(
      {
        id: "restaurant_new_order_alert",
        name: "Notify kitchen on new QR order",
        trigger: "restaurant.order_created",
        action: "notify_manager",
        enabled: true,
      },
      {
        id: "restaurant_payment_log",
        name: "Notify cashier on verified payment",
        trigger: "restaurant.payment_received",
        action: "notify_owner",
        enabled: true,
      }
    );
  } else if (modules.includes("sales")) {
    workflows.push({
      id: "invoice_stock_sync",
      name: "Sync stock on invoice approval",
      trigger: "sales.invoice_approved",
      action: modules.includes("inventory")
        ? "deduct_stock"
        : "send_invoice_email",
      enabled: true,
    });
  }

  const roles: ErpConfig["roles"] =
    category === "restaurant"
      ? [
          {
            key: "owner",
            label: "Owner",
            description:
              "Full administrative access across restaurant modules, billing, QR settings, and staff roles.",
            permissions: ["all:*"],
          },
          {
            key: "restaurant_manager",
            label: "Restaurant Manager",
            description:
              "Manage tables, QR codes, menu items, orders, kitchen display, billing, and reports.",
            permissions: [
              ...modules.flatMap((m) => [`${m}:read`, `${m}:write`]),
              "restaurant_billing:approve",
              "restaurant_reports:export",
            ],
          },
          {
            key: "cashier",
            label: "Cashier",
            description:
              "Manage orders, generate GST bills, and collect counter payments.",
            permissions: [
              "dashboard:read",
              "restaurant_dashboard:read",
              "restaurant_tables:read",
              "restaurant_menu:read",
              "restaurant_orders:read",
              "restaurant_orders:write",
              "restaurant_billing:read",
              "restaurant_billing:write",
              "restaurant_billing:approve",
            ],
          },
          {
            key: "waiter",
            label: "Waiter",
            description: "View tables, browse menu, place and update customer orders.",
            permissions: [
              "dashboard:read",
              "restaurant_tables:read",
              "restaurant_menu:read",
              "restaurant_orders:read",
              "restaurant_orders:write",
            ],
          },
          {
            key: "kitchen_staff",
            label: "Kitchen Staff",
            description: "View kitchen tickets and update preparation status.",
            permissions: [
              "dashboard:read",
              "restaurant_kitchen:read",
              "restaurant_kitchen:write",
            ],
          },
        ]
      : [
          {
            key: "owner",
            label: "Owner",
            description:
              "Full administrative access across modules, billing, and team roles.",
            permissions: ["all:*"],
          },
          {
            key: "manager",
            label: "Operations Manager",
            description: "Manage daily operations, approvals, and reports.",
            permissions: modules.flatMap((m) => [
              `${m}:read`,
              `${m}:write`,
              `${m}:approve`,
            ]),
          },
          {
            key: "staff",
            label: "Team Member",
            description: "Standard operational entry for assigned modules.",
            permissions: modules
              .filter((m) => m !== "employees" && m !== "reports")
              .flatMap((m) => [`${m}:read`, `${m}:write`]),
          },
        ];

  const dashboardWidgets: ErpConfig["dashboardWidgets"] =
    category === "restaurant"
      ? [
          {
            id: "restaurant_today_sales",
            title: "Today's Restaurant Sales",
            module: "restaurant_dashboard",
            metricType: "kpi",
            span: 1,
          },
          {
            id: "restaurant_live_orders",
            title: "Active Kitchen & Table Orders",
            module: "restaurant_orders",
            metricType: "kpi",
            span: 1,
          },
          {
            id: "restaurant_table_occupancy",
            title: "Table Occupancy",
            module: "restaurant_tables",
            metricType: "alerts",
            span: 2,
          },
          {
            id: "restaurant_category_chart",
            title: "Sales by Category",
            module: "restaurant_reports",
            metricType: "chart",
            span: 2,
          },
        ]
      : [
          {
            id: "revenue_kpi",
            title: "Monthly Revenue",
            module: "sales",
            metricType: "kpi",
            span: 1,
          },
          {
            id: "customer_kpi",
            title: "Active Customers",
            module: "customers",
            metricType: "kpi",
            span: 1,
          },
        ];

  if (category !== "restaurant" && modules.includes("inventory")) {
    dashboardWidgets.push({
      id: "low_stock_alerts",
      title: "Low Stock Watchlist",
      module: "inventory",
      metricType: "alerts",
      span: 2,
    });
  }

  if (category !== "restaurant" && modules.includes("reports")) {
    dashboardWidgets.push({
      id: "operations_trend",
      title: "Sales vs Purchases Trend",
      module: "reports",
      metricType: "chart",
      span: 2,
    });
  }

  const defaultDepts =
    category === "restaurant"
      ? ["Kitchen & Culinary", "Front of House", "Billing & Counter", "Operations"]
      : ["Operations", "Sales", "Finance"];

  return {
    schemaVersion: "1.0",
    business: {
      name: input.businessName.trim(),
      slug: slugifyBusinessName(input.businessName),
      category,
      industry: input.industry.trim(),
      currency: input.currency,
      employeeCount: input.employeeCount,
      branchCount: input.branchCount,
      departments:
        input.departments.length > 0 ? input.departments : defaultDepts,
    },
    branding: {
      logoUrl: input.logoUrl ?? null,
      primaryColor: input.primaryColor ?? "#202124",
      secondaryColor: input.secondaryColor ?? "#F9AB00",
    },
    modules,
    roles,
    customFields,
    customEntities,
    dashboardWidgets,
    workflows,
    rationale: `Configured ${modules.length} modules and ${roles.length} RBAC roles tailored for ${input.industry.trim()} (${category}).`,
  };
}
