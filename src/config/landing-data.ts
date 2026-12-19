export interface BlueprintPreset {
  id: string;
  label: string;
  companyName: string;
  subdomain: string;
  category: "Manufacturing" | "Retail" | "Services";
  promptSnippet: string;
  modules: string[];
  roles: string[];
  customFields: { entity: string; field: string; type: string }[];
  workflow: { name: string; trigger: string; action: string };
  tableTitle: string;
  columns: string[];
  rows: {
    code: string;
    name: string;
    customAttr: string;
    metric: string;
    status: "Healthy" | "Low Stock" | "Active";
  }[];
  kpis: { label: string; value: string }[];
}

export const BLUEPRINT_PRESETS: BlueprintPreset[] = [
  {
    id: "clothing-manufacturing",
    label: "Clothing manufacturer",
    companyName: "Urban Threads Pvt Ltd",
    subdomain: "urbanthreads.pegierp.com",
    category: "Manufacturing",
    promptSnippet:
      "Apparel unit with 45 staff across cutting, stitching, and QC. Track fabric rolls by GSM, manage vendor POs, and alert managers before stock drops.",
    modules: [
      "Dashboard",
      "Inventory",
      "Production",
      "Employees",
      "Purchases",
      "Sales",
      "Reports",
    ],
    roles: ["Owner", "Plant Manager", "Inventory Lead", "Accountant"],
    customFields: [
      { entity: "products", field: "fabric_type", type: "select" },
      { entity: "products", field: "gsm_weight", type: "number" },
      { entity: "orders", field: "batch_lot_id", type: "text" },
    ],
    workflow: {
      name: "Low Fabric Reorder Alert",
      trigger: "inventory.below_threshold",
      action: "notify_manager",
    },
    tableTitle: "Raw material & finished stock",
    columns: ["SKU", "Item", "Fabric type", "On hand", "Status"],
    rows: [
      {
        code: "UT-COT-240",
        name: "Combed Cotton Twill",
        customAttr: "100% Cotton (240 GSM)",
        metric: "1,420 m",
        status: "Healthy",
      },
      {
        code: "UT-DEN-310",
        name: "Indigo Stretch Denim",
        customAttr: "Cotton Elastane",
        metric: "185 m",
        status: "Low Stock",
      },
      {
        code: "UT-LIN-160",
        name: "Washed Slub Linen",
        customAttr: "Pure Linen",
        metric: "640 m",
        status: "Healthy",
      },
    ],
    kpis: [
      { label: "Monthly output", value: "14,200 units" },
      { label: "Open POs", value: "₹4,82,000" },
      { label: "Low-stock alerts", value: "3 active" },
    ],
  },
  {
    id: "retail-store",
    label: "Multi-branch retail",
    companyName: "Kiran Home & Living",
    subdomain: "kiranliving.pegierp.com",
    category: "Retail",
    promptSnippet:
      "Three showrooms in Pune and Surat selling homeware and furniture. Need warehouse-to-store transfers, loyalty tiers, and GST-ready invoices.",
    modules: [
      "Dashboard",
      "Inventory",
      "Warehouses",
      "Customers",
      "Sales",
      "Purchases",
      "Reports",
    ],
    roles: ["Owner", "Store Manager", "Cashier", "Warehouse Staff"],
    customFields: [
      { entity: "products", field: "hsn_code", type: "text" },
      { entity: "products", field: "wood_type", type: "select" },
      { entity: "customers", field: "loyalty_tier", type: "select" },
    ],
    workflow: {
      name: "Invoice Issued Stock Sync",
      trigger: "sales.invoice_approved",
      action: "deduct_branch_stock",
    },
    tableTitle: "Showroom & warehouse ledger",
    columns: ["SKU", "Product", "Material", "Stock", "Status"],
    rows: [
      {
        code: "KH-SOF-09",
        name: "Modular 3-Seat Sofa",
        customAttr: "Kiln-Dried Teak",
        metric: "18 units",
        status: "Healthy",
      },
      {
        code: "KH-TBL-14",
        name: "Dining Table 6-Seater",
        customAttr: "Sheesham Wood",
        metric: "4 units",
        status: "Low Stock",
      },
      {
        code: "KH-CHR-22",
        name: "Woven Accent Chair",
        customAttr: "Rattan & Ash",
        metric: "39 units",
        status: "Healthy",
      },
    ],
    kpis: [
      { label: "Store revenue", value: "₹18,45,000" },
      { label: "Active branches", value: "3 locations" },
      { label: "Repeat buyers", value: "64%" },
    ],
  },
  {
    id: "service-company",
    label: "Service business",
    companyName: "Apex Field Services",
    subdomain: "apexservices.pegierp.com",
    category: "Services",
    promptSnippet:
      "Commercial HVAC maintenance agency with 28 technicians. Manage client AMC contracts, technician attendance, spare parts, and milestone invoices.",
    modules: [
      "Dashboard",
      "Customers",
      "Employees",
      "Inventory",
      "Sales",
      "Reports",
    ],
    roles: ["Director", "Dispatch Lead", "Technician", "Billing"],
    customFields: [
      { entity: "customers", field: "amc_renewal_date", type: "date" },
      { entity: "orders", field: "service_zone", type: "select" },
      { entity: "employees", field: "certification_id", type: "text" },
    ],
    workflow: {
      name: "Contract Renewal Reminder",
      trigger: "customer.amc_expiring_30d",
      action: "create_renewal_quote",
    },
    tableTitle: "Active client service contracts",
    columns: ["Contract", "Client", "Service zone", "Technicians", "Status"],
    rows: [
      {
        code: "AFS-2041",
        name: "Meridian Tech Park",
        customAttr: "West Zone AMC",
        metric: "6 assigned",
        status: "Active",
      },
      {
        code: "AFS-2048",
        name: "Surya Medical Center",
        customAttr: "Priority 24x7",
        metric: "4 assigned",
        status: "Active",
      },
      {
        code: "AFS-2053",
        name: "Harbor Logistics Hub",
        customAttr: "Quarterly Audit",
        metric: "3 assigned",
        status: "Active",
      },
    ],
    kpis: [
      { label: "Monthly billing", value: "₹9,60,000" },
      { label: "On-time SLA", value: "98.4%" },
      { label: "Field staff", value: "28 active" },
    ],
  },
];

export interface PipelineStage {
  step: string;
  title: string;
  summary: string;
  artifactLabel: string;
  artifactBody: string;
}

export const PIPELINE_STAGES: PipelineStage[] = [
  {
    step: "01",
    title: "Executive onboarding",
    summary: "Create your owner profile with instant encrypted email verification.",
    artifactLabel: "owner.identity",
    artifactBody: `{
  "owner": "ananya@urbanthreads.in",
  "verified": true,
  "workspace": "urbanthreads.pegierp.com"
}`,
  },
  {
    step: "02",
    title: "Guided discovery",
    summary: "Share your company scale, departments, brand aesthetic, and existing spreadsheets.",
    artifactLabel: "company.profile",
    artifactBody: `{
  "business": "Urban Threads Pvt Ltd",
  "team_size": 45,
  "locations": 2,
  "imported_sheets": ["products.csv", "staff.csv"]
}`,
  },
  {
    step: "03",
    title: "Intelligent AI analysis",
    summary: "Our AI interprets your operations and asks concise questions whenever nuance matters.",
    artifactLabel: "ai.discovery",
    artifactBody: `{
  "category": "manufacturing",
  "curated_suites": ["inventory", "production", "purchases", "sales"],
  "tailored_details": ["fabric_gsm", "multi_godown"]
}`,
  },
  {
    step: "04",
    title: "Bespoke system design",
    summary: "Composes a structured model uniting suites, signature attributes, access roles, and alerts.",
    artifactLabel: "system.model.v1",
    artifactBody: `{
  "edition": "1.0",
  "custom_attributes": { "products": ["fabric_type", "gsm_weight"] },
  "automations": [{ "event": "low_stock", "action": "notify_manager" }]
}`,
  },
  {
    step: "05",
    title: "Executive preview & approval",
    summary: "Inspect every module, refine brand palette or permissions, and approve before launch.",
    artifactLabel: "owner.approval",
    artifactBody: `{
  "status": "approved_by_owner",
  "brand_primary": "#202124",
  "active_suites": 7
}`,
  },
  {
    step: "06",
    title: "Private workspace launch",
    summary: "Seals an isolated enterprise vault with your brand identity and dedicated workspace URL.",
    artifactLabel: "vault.activated",
    artifactBody: `{
  "workspace_id": "tnt_89a1c4",
  "url": "https://urbanthreads.pegierp.com",
  "private_isolation": true
}`,
  },
  {
    step: "07",
    title: "Living command center",
    summary: "Invite your team, issue classic PDF invoices, and refine your ERP anytime in plain English.",
    artifactLabel: "live.operations",
    artifactBody: `{
  "active_team": 18,
  "daily_operations": 142,
  "ai_concierge": "ready"
}`,
  },
];

export interface ModuleMetricRow {
  label: string;
  value: string;
  fillPercent: number;
  tone: "amber" | "cyan" | "emerald";
}

export interface CoreModuleSpec {
  id: string;
  name: string;
  summary: string;
  scopeNote: string;
  categories: ("All" | "Manufacturing" | "Retail" | "Services")[];
  metrics: ModuleMetricRow[];
}

export const CORE_MODULES: CoreModuleSpec[] = [
  {
    id: "inventory",
    name: "Inventory & Warehouses",
    summary: "SKU tracking, multi-warehouse stock movements, valuation, and low-stock alerts.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "SKU & batch tracking", value: "Tailored", fillPercent: 92, tone: "amber" },
      { label: "Stock movement ledger", value: "Atomic", fillPercent: 84, tone: "cyan" },
      { label: "Reorder threshold alerts", value: "Live", fillPercent: 78, tone: "emerald" },
    ],
  },
  {
    id: "sales",
    name: "Sales & Invoicing",
    summary: "Orders, customer billing, discounts, invoice generation, and payment status tracking.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Order-to-invoice flow", value: "Auto", fillPercent: 90, tone: "amber" },
      { label: "Discount & tax rules", value: "Config", fillPercent: 76, tone: "cyan" },
      { label: "Payment status tracking", value: "Synced", fillPercent: 86, tone: "emerald" },
    ],
  },
  {
    id: "purchases",
    name: "Purchases & Suppliers",
    summary: "Vendor directory, purchase order approvals, goods received notes, and cost history.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "PO approval workflow", value: "Governed", fillPercent: 82, tone: "amber" },
      { label: "Goods received sync", value: "Stock+", fillPercent: 88, tone: "cyan" },
      { label: "Supplier ledger history", value: "Audited", fillPercent: 74, tone: "emerald" },
    ],
  },
  {
    id: "employees",
    name: "Employee Management",
    summary: "Staff profiles, department structures, attendance logs, leave tracking, and role permissions.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Role & permission matrix", value: "Strict", fillPercent: 95, tone: "amber" },
      { label: "Attendance & leave log", value: "Daily", fillPercent: 79, tone: "cyan" },
      { label: "Department hierarchy", value: "Custom", fillPercent: 72, tone: "emerald" },
    ],
  },
  {
    id: "customers",
    name: "Customer Management",
    summary: "Client profiles, segmentation categories, purchase history, and operational notes.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Order & service history", value: "Full", fillPercent: 89, tone: "amber" },
      { label: "Customer segments", value: "Tags", fillPercent: 75, tone: "cyan" },
      { label: "Account follow-up notes", value: "Shared", fillPercent: 70, tone: "emerald" },
    ],
  },
  {
    id: "dashboard",
    name: "Adaptive Dashboard",
    summary: "Role-aware operational overview combining revenue, expenses, stock alerts, and recent activity.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Revenue & expense view", value: "Real-time", fillPercent: 91, tone: "amber" },
      { label: "Widget layout config", value: "Dynamic", fillPercent: 85, tone: "cyan" },
      { label: "Cross-module alerts", value: "Stream", fillPercent: 80, tone: "emerald" },
    ],
  },
  {
    id: "reports",
    name: "Reports & Analytics",
    summary: "Date-filtered revenue, inventory valuation, sales, purchase, and employee exports.",
    scopeNote: "Core module · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Financial & tax exports", value: "CSV", fillPercent: 87, tone: "amber" },
      { label: "Inventory valuation", value: "Live", fillPercent: 81, tone: "cyan" },
      { label: "Custom date range ledger", value: "Instant", fillPercent: 84, tone: "emerald" },
    ],
  },
  {
    id: "assistant",
    name: "AI Customization Concierge",
    summary: "Modify warehouses, roles, custom attributes, and alert rules in plain English with executive approval.",
    scopeNote: "Signature AI capability · All workspaces",
    categories: ["All"],
    metrics: [
      { label: "Intelligent refinement preview", value: "AI", fillPercent: 94, tone: "amber" },
      { label: "Owner approval gate", value: "Required", fillPercent: 100, tone: "cyan" },
      { label: "Instant version restore", value: "Safe", fillPercent: 86, tone: "emerald" },
    ],
  },
  {
    id: "mfg-bom",
    name: "Production & Batch Lots",
    summary: "Track cutting, stitching, or assembly work orders with custom GSM, shade, and scrap specifications.",
    scopeNote: "Manufacturing module · Shop-floor workflow",
    categories: ["Manufacturing"],
    metrics: [
      { label: "Bill of materials & lots", value: "Tailored", fillPercent: 94, tone: "amber" },
      { label: "Stage completion log", value: "4 stages", fillPercent: 86, tone: "cyan" },
      { label: "Finished yield check", value: "Tracked", fillPercent: 82, tone: "emerald" },
    ],
  },
  {
    id: "mfg-raw",
    name: "Raw Material & Godowns",
    summary: "Manage yarn, fabric rolls, or component godowns with atomic stock moves and low-stock triggers.",
    scopeNote: "Manufacturing module · Multi-godown stock",
    categories: ["Manufacturing"],
    metrics: [
      { label: "Godown movement ledger", value: "Atomic", fillPercent: 91, tone: "amber" },
      { label: "Reorder threshold alerts", value: "Auto", fillPercent: 88, tone: "cyan" },
      { label: "Batch & supplier spec", value: "Verified", fillPercent: 79, tone: "emerald" },
    ],
  },
  {
    id: "mfg-shifts",
    name: "Factory Teams & Shifts",
    summary: "Organize operators by floor department with daily shift attendance, leave logs, and role permissions.",
    scopeNote: "Manufacturing module · Floor HR & access",
    categories: ["Manufacturing"],
    metrics: [
      { label: "Department structure", value: "Custom", fillPercent: 89, tone: "amber" },
      { label: "Daily shift attendance", value: "Logged", fillPercent: 84, tone: "cyan" },
      { label: "Plant role boundaries", value: "Governed", fillPercent: 96, tone: "emerald" },
    ],
  },
  {
    id: "mfg-procurement",
    name: "Vendor POs & Job Costing",
    summary: "Issue raw-material purchase orders, increment stock on goods receipt, and compute unit cost.",
    scopeNote: "Manufacturing module · Vendor supply chain",
    categories: ["Manufacturing"],
    metrics: [
      { label: "PO goods-received sync", value: "Stock+", fillPercent: 93, tone: "amber" },
      { label: "Unit manufacturing cost", value: "FIFO", fillPercent: 85, tone: "cyan" },
      { label: "Bulk B2B dispatch notes", value: "PDF/CSV", fillPercent: 77, tone: "emerald" },
    ],
  },
  {
    id: "retail-pos",
    name: "POS & Showroom Invoicing",
    summary: "High-speed counter orders, discount codes, GST invoice numbering, and paid/due reconciliation.",
    scopeNote: "Retail module · Storefront billing",
    categories: ["Retail"],
    metrics: [
      { label: "Order-to-invoice approval", value: "Atomic", fillPercent: 95, tone: "amber" },
      { label: "Seasonal discount rules", value: "Config", fillPercent: 83, tone: "cyan" },
      { label: "Invoice payment sync", value: "Live", fillPercent: 90, tone: "emerald" },
    ],
  },
  {
    id: "retail-branches",
    name: "Multi-Store Stock Transfers",
    summary: "Balance SKUs between central warehouses and retail showrooms with instant stock deduction.",
    scopeNote: "Retail module · Branch inventory",
    categories: ["Retail"],
    metrics: [
      { label: "Branch-level stock sync", value: "Real-time", fillPercent: 92, tone: "amber" },
      { label: "HSN & variant fields", value: "Tailored", fillPercent: 87, tone: "cyan" },
      { label: "Shelf low-stock alert", value: "Instant", fillPercent: 81, tone: "emerald" },
    ],
  },
  {
    id: "retail-crm",
    name: "Customer CRM & Loyalty",
    summary: "Segment retail, wholesale, and VIP buyers while tracking order count and lifetime spend.",
    scopeNote: "Retail module · Buyer retention",
    categories: ["Retail"],
    metrics: [
      { label: "Loyalty & buyer tiers", value: "Tags", fillPercent: 88, tone: "amber" },
      { label: "Lifetime spend ledger", value: "Synced", fillPercent: 91, tone: "cyan" },
      { label: "Credit & follow-up notes", value: "Shared", fillPercent: 76, tone: "emerald" },
    ],
  },
  {
    id: "retail-margins",
    name: "Store Margins & Restocking",
    summary: "Spot top-selling SKUs, monitor showroom revenue vs. restock spend, and export store CSVs.",
    scopeNote: "Retail module · Merchandising analytics",
    categories: ["Retail"],
    metrics: [
      { label: "Store revenue vs. spend", value: "Live", fillPercent: 90, tone: "amber" },
      { label: "Vendor restock POs", value: "Auto", fillPercent: 84, tone: "cyan" },
      { label: "Clean accounting exports", value: "CSV", fillPercent: 89, tone: "emerald" },
    ],
  },
  {
    id: "svc-contracts",
    name: "AMC Contracts & Bookings",
    summary: "Manage recurring client maintenance retainers, SLA schedules, and service ticket objects.",
    scopeNote: "Services module · Client retainers",
    categories: ["Services"],
    metrics: [
      { label: "Custom service objects", value: "Tailored", fillPercent: 93, tone: "amber" },
      { label: "Renewal reminder alerts", value: "30d", fillPercent: 85, tone: "cyan" },
      { label: "Contract status tracking", value: "Active", fillPercent: 88, tone: "emerald" },
    ],
  },
  {
    id: "svc-dispatch",
    name: "Technician Dispatch & Roster",
    summary: "Assign field engineers by zone, log daily attendance or leave, and enforce dispatch roles.",
    scopeNote: "Services module · Field workforce",
    categories: ["Services"],
    metrics: [
      { label: "Zone & skill fields", value: "Custom", fillPercent: 87, tone: "amber" },
      { label: "Attendance & leave log", value: "Daily", fillPercent: 82, tone: "cyan" },
      { label: "Dispatch role matrix", value: "Strict", fillPercent: 94, tone: "emerald" },
    ],
  },
  {
    id: "svc-parts",
    name: "Spare Parts & Van Stock",
    summary: "Track spare components across depots and service vans with automatic threshold alerts.",
    scopeNote: "Services module · Parts inventory",
    categories: ["Services"],
    metrics: [
      { label: "Depot-to-van movements", value: "Atomic", fillPercent: 89, tone: "amber" },
      { label: "Low-part threshold alert", value: "Live", fillPercent: 80, tone: "cyan" },
      { label: "Replacement cost log", value: "FIFO", fillPercent: 76, tone: "emerald" },
    ],
  },
  {
    id: "svc-billing",
    name: "Milestone Billing & Reports",
    summary: "Issue milestone client invoices, track collections, and export date-filtered service reports.",
    scopeNote: "Services module · Client profitability",
    categories: ["Services"],
    metrics: [
      { label: "Milestone invoice flow", value: "Auto", fillPercent: 91, tone: "amber" },
      { label: "Date-filtered cashflow", value: "Real-time", fillPercent: 86, tone: "cyan" },
      { label: "Client ledger CSV export", value: "Ready", fillPercent: 88, tone: "emerald" },
    ],
  },
];

export interface PricingTier {
  name: string;
  price: string;
  cadence: string;
  description: string;
  trialLabel: string;
  highlights: string[];
  cta: string;
  href: string;
  featured?: boolean;
}

export const PRICING_TIERS: PricingTier[] = [
  {
    name: "Starter",
    price: "₹999",
    cadence: "per month",
    description: "Single-location shops and teams moving off spreadsheets.",
    trialLabel: "14-day free trial included",
    highlights: [
      "1 generated ERP workspace",
      "Up to 5 employee seats",
      "Core inventory, sales & customer modules",
      "Company logo & theme branding",
    ],
    cta: "Start free trial",
    href: "/signup?plan=starter",
  },
  {
    name: "Professional",
    price: "₹2,999",
    cadence: "per month",
    description: "Growing manufacturers, multi-branch retail, and service teams.",
    trialLabel: "14-day free trial included",
    highlights: [
      "All 7 core ERP modules + warehouses",
      "Up to 25 team seats with role controls",
      "Custom business fields & CSV import",
      "Bespoke AI customization concierge",
    ],
    cta: "Start free trial",
    href: "/signup?plan=professional",
    featured: true,
  },
  {
    name: "Business",
    price: "₹5,999",
    cadence: "per month",
    description: "Multi-branch operations needing approval rules and deep audit logs.",
    trialLabel: "14-day free trial included",
    highlights: [
      "Up to 100 employee seats",
      "Multi-branch stock & PO approvals",
      "Automated workflow triggers & alerts",
      "Full audit trail & priority support",
    ],
    cta: "Start free trial",
    href: "/signup?plan=business",
  },
  {
    name: "Enterprise",
    price: "Custom",
    cadence: "annual billing",
    description: "Dedicated environments, custom domains, and bespoke integrations.",
    trialLabel: "Guided sandbox & architecture review",
    highlights: [
      "Dedicated database schema or instance",
      "Custom domain & SSO authentication",
      "Unlimited custom business entities",
      "Migration & external API engineering",
    ],
    cta: "Contact sales",
    href: "/signup?plan=enterprise",
  },
];
