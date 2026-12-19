export type PermissionCategory =
  | "dashboard"
  | "inventory"
  | "warehouses"
  | "sales"
  | "customers"
  | "purchases"
  | "accounting"
  | "employees"
  | "production"
  | "projects"
  | "pos"
  | "documents"
  | "reports"
  | "bookings"
  | "settings";

export interface PermissionDefinition {
  key: string;
  module: PermissionCategory;
  resource: string;
  action: string;
  label: string;
  description: string;
  sensitive?: boolean;
  approval?: boolean;
}

export const PERMISSION_REGISTRY: PermissionDefinition[] = [
  // Dashboard
  { key: "dashboard.overview.read", module: "dashboard", resource: "overview", action: "read", label: "View Dashboard", description: "View workspace KPIs, watchlists, and alerts." },
  { key: "dashboard.alerts.manage", module: "dashboard", resource: "alerts", action: "update", label: "Manage Alerts", description: "Mark workflow alerts as read." },

  // Inventory
  { key: "inventory.products.read", module: "inventory", resource: "products", action: "read", label: "View Products", description: "Browse product catalog, SKUs, and stock levels." },
  { key: "inventory.products.create", module: "inventory", resource: "products", action: "create", label: "Create Products", description: "Add new SKUs and pricing." },
  { key: "inventory.products.update", module: "inventory", resource: "products", action: "update", label: "Update Products", description: "Edit SKU specs, pricing, and reorder rules." },
  { key: "inventory.products.delete", module: "inventory", resource: "products", action: "delete", label: "Delete Products", description: "Remove or archive SKUs.", sensitive: true },
  { key: "inventory.stock.adjust", module: "inventory", resource: "stock", action: "adjust", label: "Adjust Stock", description: "Post manual stock adjustments and cycle counts.", approval: true },
  { key: "inventory.stock.transfer", module: "inventory", resource: "stock", action: "transfer", label: "Transfer Stock", description: "Move stock across warehouses and branches." },

  // Warehouses
  { key: "warehouses.locations.read", module: "warehouses", resource: "locations", action: "read", label: "View Warehouses", description: "View storage locations and branch matrix." },
  { key: "warehouses.locations.manage", module: "warehouses", resource: "locations", action: "manage", label: "Manage Warehouses", description: "Create or update warehouses and branches." },

  // Sales & CRM
  { key: "sales.leads.read", module: "sales", resource: "leads", action: "read", label: "View Leads & Quotes", description: "Browse CRM pipeline and quotations." },
  { key: "sales.leads.manage", module: "sales", resource: "leads", action: "manage", label: "Manage Leads & Quotes", description: "Create/update leads and prepare quotations." },
  { key: "sales.orders.read", module: "sales", resource: "orders", action: "read", label: "View Sales Orders", description: "Read orders, invoices, and challans." },
  { key: "sales.orders.create", module: "sales", resource: "orders", action: "create", label: "Create Sales Orders", description: "Create new orders and issue invoices." },
  { key: "sales.orders.approve", module: "sales", resource: "orders", action: "approve", label: "Approve Sales Orders", description: "Approve orders, credits, and returns.", approval: true },
  { key: "sales.orders.cancel", module: "sales", resource: "orders", action: "cancel", label: "Cancel / Return Orders", description: "Cancel sales orders and process returns.", sensitive: true },
  { key: "sales.invoices.export", module: "sales", resource: "invoices", action: "export", label: "Download/Send Invoices", description: "Export GST PDFs and dispatch emails/WhatsApp." },

  // Customers
  { key: "customers.records.read", module: "customers", resource: "records", action: "read", label: "View Customers", description: "Read customer directory and contact info." },
  { key: "customers.records.create", module: "customers", resource: "records", action: "create", label: "Create Customers", description: "Add new customer records." },
  { key: "customers.records.update", module: "customers", resource: "records", action: "update", label: "Update Customers", description: "Edit customer details and credit settings." },

  // Purchases
  { key: "purchases.suppliers.read", module: "purchases", resource: "suppliers", action: "read", label: "View Suppliers", description: "Browse vendor directory." },
  { key: "purchases.suppliers.manage", module: "purchases", resource: "suppliers", action: "manage", label: "Manage Suppliers", description: "Add or update suppliers." },
  { key: "purchases.orders.read", module: "purchases", resource: "orders", action: "read", label: "View Purchase Orders", description: "Read POs and GRNs." },
  { key: "purchases.orders.create", module: "purchases", resource: "orders", action: "create", label: "Create Purchase Orders", description: "Draft purchase orders and receive partial goods." },
  { key: "purchases.orders.approve", module: "purchases", resource: "orders", action: "approve", label: "Approve Purchase Orders", description: "Approve high-value POs (e.g. >= Rs. 50,000).", approval: true },

  // Accounting
  { key: "accounting.accounts.read", module: "accounting", resource: "accounts", action: "read", label: "View Chart of Accounts", description: "Inspect COA, periods, and ledgers." },
  { key: "accounting.journals.read", module: "accounting", resource: "journals", action: "read", label: "View Journal Entries", description: "Read posted and draft journals." },
  { key: "accounting.journals.create", module: "accounting", resource: "journals", action: "create", label: "Create Journal Entries", description: "Draft manual balanced journals." },
  { key: "accounting.journals.post", module: "accounting", resource: "journals", action: "post", label: "Post / Reverse Journals", description: "Post immutable journals or create reversals.", sensitive: true, approval: true },
  { key: "accounting.payments.approve", module: "accounting", resource: "payments", action: "approve", label: "Approve Payments & Recon", description: "Record payments and reconcile bank lines.", sensitive: true, approval: true },
  { key: "accounting.reports.export", module: "accounting", resource: "reports", action: "export", label: "Export Financial Reports", description: "Export Trial Balance, P&L, Balance Sheet, and GST." },

  // Employees & HR / Payroll
  { key: "employees.records.read", module: "employees", resource: "records", action: "read", label: "View Employee Directory", description: "View staff names, roles, and departments." },
  { key: "employees.records.create", module: "employees", resource: "records", action: "create", label: "Create Employees", description: "Add employee records." },
  { key: "employees.records.update", module: "employees", resource: "records", action: "update", label: "Update Employees", description: "Modify employee profiles and status." },
  { key: "employees.attendance.manage", module: "employees", resource: "attendance", action: "manage", label: "Manage Attendance", description: "Record attendance and submit leaves." },
  { key: "employees.leaves.approve", module: "employees", resource: "leaves", action: "approve", label: "Approve Leaves & Claims", description: "Approve or reject leaves and expense claims.", approval: true },
  { key: "employees.payroll.read", module: "employees", resource: "payroll", action: "read", label: "View Salaries & Payroll", description: "Inspect confidential salaries and payslips.", sensitive: true },
  { key: "employees.payroll.process", module: "employees", resource: "payroll", action: "process", label: "Process Payroll Runs", description: "Execute payroll calculations and issue payslips.", sensitive: true, approval: true },

  // Production
  { key: "production.boms.read", module: "production", resource: "boms", action: "read", label: "View BOMs & Work Orders", description: "Inspect bills of materials and production runs." },
  { key: "production.orders.manage", module: "production", resource: "orders", action: "manage", label: "Manage Production Orders", description: "Create BOMs and schedule work orders." },
  { key: "production.orders.approve", module: "production", resource: "orders", action: "approve", label: "Complete & QC Approve", description: "Complete runs, consume materials, and pass QC.", approval: true },

  // Projects
  { key: "projects.records.read", module: "projects", resource: "records", action: "read", label: "View Projects", description: "View projects, tasks, and timesheets." },
  { key: "projects.records.manage", module: "projects", resource: "records", action: "manage", label: "Manage Projects & Tasks", description: "Create projects, assign tasks, log hours." },

  // POS
  { key: "pos.registers.read", module: "pos", resource: "registers", action: "read", label: "View POS Sessions", description: "View cash register sessions and receipts." },
  { key: "pos.checkout.create", module: "pos", resource: "checkout", action: "create", label: "Operate POS Checkout", description: "Open/close registers and complete retail sales." },

  // Documents & Approvals
  { key: "documents.records.read", module: "documents", resource: "records", action: "read", label: "View Documents", description: "Browse workspace documents and notes." },
  { key: "documents.records.manage", module: "documents", resource: "records", action: "manage", label: "Manage Documents", description: "Add document versions and manage records." },

  // Reports
  { key: "reports.analytics.read", module: "reports", resource: "analytics", action: "read", label: "View Reports", description: "Access revenue, spend, and valuation reports." },
  { key: "reports.analytics.export", module: "reports", resource: "analytics", action: "export", label: "Export CSV Reports", description: "Download spreadsheet exports." },

  // Bookings
  { key: "bookings.records.read", module: "bookings", resource: "records", action: "read", label: "View Bookings", description: "View scheduled service appointments." },
  { key: "bookings.records.manage", module: "bookings", resource: "records", action: "manage", label: "Manage Bookings", description: "Create and update service bookings." },

  // Settings & IAM
  { key: "settings.users.read", module: "settings", resource: "users", action: "read", label: "View Users & Access", description: "Inspect workspace members and invitations." },
  { key: "settings.users.invite", module: "settings", resource: "users", action: "invite", label: "Invite & Manage Users", description: "Invite employees, assign non-owner roles, suspend access.", sensitive: true },
  { key: "settings.roles.manage", module: "settings", resource: "roles", action: "manage", label: "Manage Roles & Permissions", description: "Create, edit, duplicate, or delete custom roles.", sensitive: true },
  { key: "settings.audit.read", module: "settings", resource: "audit", action: "read", label: "View Access Logs", description: "Inspect IAM invitations, role changes, and suspensions.", sensitive: true },
];

export const ALL_PERMISSION_KEYS = PERMISSION_REGISTRY.map((p) => p.key);
export const SENSITIVE_PERMISSION_KEYS = new Set(
  PERMISSION_REGISTRY.filter((p) => p.sensitive).map((p) => p.key)
);

export interface DefaultRoleSpec {
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  isProtected: boolean;
  permissions: string[];
}

export const DEFAULT_IAM_ROLES: DefaultRoleSpec[] = [
  {
    key: "owner",
    name: "Owner",
    description: "Unrestricted workspace ownership including billing, customization, and ownership transfer.",
    isSystem: true,
    isProtected: true,
    permissions: ["*"],
  },
  {
    key: "admin",
    name: "Administrator",
    description: "Broad operational and IAM administration (cannot delete workspace or revoke Owner).",
    isSystem: true,
    isProtected: false,
    permissions: ALL_PERMISSION_KEYS.filter((k) => k !== "employees.payroll.process"),
  },
  {
    key: "hr_manager",
    name: "HR Manager",
    description: "Full employee records, attendance, leave approvals, and payroll execution.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "employees.records.read",
      "employees.records.create",
      "employees.records.update",
      "employees.attendance.manage",
      "employees.leaves.approve",
      "employees.payroll.read",
      "employees.payroll.process",
      "projects.records.read",
      "documents.records.read",
      "documents.records.manage",
      "reports.analytics.read",
      "settings.users.read",
      "settings.users.invite",
    ],
  },
  {
    key: "finance_manager",
    name: "Finance Manager",
    description: "Complete accounting, journal posting, payment approvals, GST reports, and payroll review.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "accounting.accounts.read",
      "accounting.journals.read",
      "accounting.journals.create",
      "accounting.journals.post",
      "accounting.payments.approve",
      "accounting.reports.export",
      "sales.orders.read",
      "sales.invoices.export",
      "purchases.orders.read",
      "purchases.orders.approve",
      "employees.payroll.read",
      "reports.analytics.read",
      "reports.analytics.export",
    ],
  },
  {
    key: "accountant",
    name: "Accountant",
    description: "Day-to-day accounting entries, ledgers, invoices, and report exports.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "accounting.accounts.read",
      "accounting.journals.read",
      "accounting.journals.create",
      "accounting.reports.export",
      "sales.orders.read",
      "sales.invoices.export",
      "purchases.orders.read",
      "reports.analytics.read",
    ],
  },
  {
    key: "sales_manager",
    name: "Sales Manager",
    description: "Sales pipeline, quotations, approvals, returns, customers, and POS oversight.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "sales.leads.read",
      "sales.leads.manage",
      "sales.orders.read",
      "sales.orders.create",
      "sales.orders.approve",
      "sales.orders.cancel",
      "sales.invoices.export",
      "customers.records.read",
      "customers.records.create",
      "customers.records.update",
      "inventory.products.read",
      "pos.registers.read",
      "reports.analytics.read",
      "reports.analytics.export",
    ],
  },
  {
    key: "sales_executive",
    name: "Sales Executive",
    description: "Lead management, quotes, sales orders, customer creation, and invoice sharing.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "sales.leads.read",
      "sales.leads.manage",
      "sales.orders.read",
      "sales.orders.create",
      "sales.invoices.export",
      "customers.records.read",
      "customers.records.create",
      "inventory.products.read",
    ],
  },
  {
    key: "inventory_manager",
    name: "Inventory Manager",
    description: "Catalog CRUD, warehouse management, stock transfers, adjustments, and cycle counts.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "inventory.products.read",
      "inventory.products.create",
      "inventory.products.update",
      "inventory.products.delete",
      "inventory.stock.adjust",
      "inventory.stock.transfer",
      "warehouses.locations.read",
      "warehouses.locations.manage",
      "purchases.suppliers.read",
      "purchases.orders.read",
      "purchases.orders.create",
      "reports.analytics.read",
    ],
  },
  {
    key: "warehouse_staff",
    name: "Warehouse Staff",
    description: "Stock viewing, warehouse transfers, and purchase receipt intake.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "inventory.products.read",
      "inventory.stock.transfer",
      "warehouses.locations.read",
      "purchases.orders.read",
    ],
  },
  {
    key: "operations_manager",
    name: "Operations Manager",
    description: "Cross-functional inventory, purchasing, production, and dispatch management.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "inventory.products.read",
      "inventory.products.update",
      "inventory.stock.adjust",
      "inventory.stock.transfer",
      "warehouses.locations.read",
      "warehouses.locations.manage",
      "purchases.suppliers.read",
      "purchases.suppliers.manage",
      "purchases.orders.read",
      "purchases.orders.create",
      "purchases.orders.approve",
      "production.boms.read",
      "production.orders.manage",
      "production.orders.approve",
      "projects.records.read",
      "reports.analytics.read",
    ],
  },
  {
    key: "project_manager",
    name: "Project Manager",
    description: "Projects, milestones, tasks, timesheets, and shared documents.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "projects.records.read",
      "projects.records.manage",
      "employees.records.read",
      "documents.records.read",
      "documents.records.manage",
      "reports.analytics.read",
    ],
  },
  {
    key: "employee",
    name: "Employee",
    description: "Standard workspace contributor with read access to dashboard, tasks, and documents.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "projects.records.read",
      "documents.records.read",
      "employees.attendance.manage",
    ],
  },
  {
    key: "viewer",
    name: "Viewer",
    description: "Read-only observer across core dashboards and operational summaries.",
    isSystem: true,
    isProtected: false,
    permissions: [
      "dashboard.overview.read",
      "inventory.products.read",
      "sales.orders.read",
      "customers.records.read",
      "reports.analytics.read",
    ],
  },
];

/**
 * Checks whether a list of granular IAM permissions satisfies `module.resource.action`.
 */
export function hasGranularPermission(
  grantedPermissions: readonly string[],
  requiredPermission: string
): boolean {
  if (grantedPermissions.includes("*") || grantedPermissions.includes("all:*")) {
    return true;
  }
  if (grantedPermissions.includes(requiredPermission)) {
    return true;
  }
  const [mod] = requiredPermission.split(".");
  if (mod && grantedPermissions.includes(`${mod}.*`)) {
    return true;
  }
  return false;
}

/**
 * Maps coarse legacy ERP module/action checks (`inventory`, `write`) onto granular
 * `module.resource.action` permissions so existing routes and RBAC checks stay unified.
 */
export function hasLegacyModuleAccessViaGranular(
  grantedPermissions: readonly string[],
  moduleId: string,
  action: "read" | "write" | "approve" | "export"
): boolean {
  if (grantedPermissions.includes("*") || grantedPermissions.includes("all:*")) {
    return true;
  }
  if (grantedPermissions.includes(`${moduleId}.*`) || grantedPermissions.includes(`${moduleId}:*`)) {
    return true;
  }
  if (grantedPermissions.includes(`${moduleId}:${action}`)) {
    return true;
  }

  const matching = grantedPermissions.filter(
    (p) => p.startsWith(`${moduleId}.`)
  );
  if (matching.length === 0) return false;

  if (action === "read") {
    return matching.length > 0;
  }
  if (action === "export") {
    return matching.some((p) => p.endsWith(".export"));
  }
  if (action === "approve") {
    return matching.some(
      (p) => p.endsWith(".approve") || p.endsWith(".post") || p.endsWith(".process")
    );
  }

  // Strict module-specific write guards — never let self-service or narrow transfer verbs
  // escalate into full master-data write privileges.
  if (moduleId === "employees") {
    return matching.some(
      (p) =>
        p === "employees.records.create" ||
        p === "employees.records.update" ||
        p === "employees.records.delete" ||
        p === "employees.records.*"
    );
  }
  if (moduleId === "inventory") {
    return matching.some(
      (p) =>
        p === "inventory.products.create" ||
        p === "inventory.products.update" ||
        p === "inventory.products.delete" ||
        p === "inventory.stock.adjust" ||
        p === "inventory.products.*"
    );
  }

  return matching.some(
    (p) =>
      p.endsWith(".create") ||
      p.endsWith(".update") ||
      p.endsWith(".manage") ||
      p.endsWith(".adjust") ||
      p.endsWith(".delete") ||
      p.endsWith(".cancel")
  );
}

/**
 * Prevents privilege escalation: non-owner administrators cannot grant Owner role
 * or revoke/modify the workspace owner's membership.
 */
export function canManageTargetRole(params: {
  actorIsOwner: boolean;
  actorPermissions: readonly string[];
  targetCurrentRoleKey?: string;
  targetNewRoleKey?: string;
}): { allowed: boolean; reason?: string } {
  if (params.actorIsOwner) {
    if (params.targetNewRoleKey === "owner" || params.targetCurrentRoleKey === "owner") {
      return {
        allowed: false,
        reason: "Use Ownership Transfer to modify or assign Workspace Owner privileges.",
      };
    }
    return { allowed: true };
  }

  if (!hasGranularPermission(params.actorPermissions, "settings.users.invite")) {
    return {
      allowed: false,
      reason: "Missing `settings.users.invite` permission.",
    };
  }
  if (params.targetCurrentRoleKey === "owner" || params.targetNewRoleKey === "owner") {
    return {
      allowed: false,
      reason: "Only the workspace Owner can manage or transfer Owner privileges.",
    };
  }
  return { allowed: true };
}

export function isWildcardPermission(permissionKey: string): boolean {
  const key = permissionKey.trim();
  return (
    key === "*" ||
    key === "all:*" ||
    key.endsWith(".*") ||
    key.endsWith(":*")
  );
}

/**
 * Mirrors PostgreSQL `private.actor_can_grant_permission`: non-owners can never assign
 * wildcard permissions or any permission they do not personally hold.
 */
export function canActorGrantPermissions(params: {
  actorIsOwner: boolean;
  actorPermissions: readonly string[];
  requestedPermissions: readonly string[];
}): { allowed: boolean; denied: string[]; reason?: string } {
  if (params.actorIsOwner) {
    return { allowed: true, denied: [] };
  }

  const denied: string[] = [];
  for (const perm of params.requestedPermissions) {
    if (isWildcardPermission(perm)) {
      denied.push(perm);
      continue;
    }
    if (!hasGranularPermission(params.actorPermissions, perm)) {
      denied.push(perm);
    }
  }

  if (denied.length > 0) {
    return {
      allowed: false,
      denied,
      reason: `Cannot grant wildcard or out-of-authority permission(s): ${denied.join(", ")}`,
    };
  }
  return { allowed: true, denied: [] };
}

/**
 * Mirrors PostgreSQL `private.role_within_actor_authority`: non-owners may only invite
 * or assign roles whose entire permission set is within the actor's own authority.
 */
export function canActorAssignRole(params: {
  actorIsOwner: boolean;
  actorPermissions: readonly string[];
  targetRoleKey: string;
  targetRolePermissions: readonly string[];
}): { allowed: boolean; reason?: string } {
  if (params.targetRoleKey === "owner") {
    return {
      allowed: false,
      reason: "Use Ownership Transfer to assign Workspace Owner privileges.",
    };
  }
  if (params.actorIsOwner) {
    return { allowed: true };
  }
  const grantCheck = canActorGrantPermissions({
    actorIsOwner: false,
    actorPermissions: params.actorPermissions,
    requestedPermissions: params.targetRolePermissions,
  });
  if (!grantCheck.allowed) {
    return {
      allowed: false,
      reason: `Role '${params.targetRoleKey}' exceeds your authority (${grantCheck.denied.join(", ")}).`,
    };
  }
  return { allowed: true };
}
