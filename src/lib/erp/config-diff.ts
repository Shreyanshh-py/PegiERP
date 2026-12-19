import {
  MODULE_METADATA,
  validateErpConfig,
  type CoreModuleId,
  type ErpConfig,
} from "../validation/erp-config.ts";

export interface ConfigDiffItem {
  kind: "added" | "removed" | "updated";
  category:
    | "module"
    | "custom_field"
    | "custom_entity"
    | "workflow"
    | "role"
    | "widget"
    | "business"
    | "branding"
    | "warehouse";
  label: string;
  detail: string;
}

export interface WarehouseAddition {
  name: string;
  code: string;
  location: string;
}

export function computeErpConfigDiff(
  prev: ErpConfig,
  next: ErpConfig,
  warehouseAdditions: WarehouseAddition[] = []
): ConfigDiffItem[] {
  const diff: ConfigDiffItem[] = [];

  const prevMods = new Set(prev.modules);
  const nextMods = new Set(next.modules);

  for (const mod of next.modules) {
    if (!prevMods.has(mod)) {
      const meta = MODULE_METADATA[mod];
      diff.push({
        kind: "added",
        category: "module",
        label: `Enable module: ${meta?.label ?? mod}`,
        detail: meta?.description ?? mod,
      });
    }
  }
  for (const mod of prev.modules) {
    if (!nextMods.has(mod)) {
      const meta = MODULE_METADATA[mod];
      diff.push({
        kind: "removed",
        category: "module",
        label: `Disable module: ${meta?.label ?? mod}`,
        detail: mod,
      });
    }
  }

  for (const wh of warehouseAdditions) {
    diff.push({
      kind: "added",
      category: "warehouse",
      label: `Create warehouse: ${wh.name} (${wh.code})`,
      detail: wh.location || "Added to warehouses table on approval",
    });
  }

  const prevFieldMap = new Map(
    prev.customFields.map((f) => [`${f.entity}:${f.key}`, f])
  );
  const nextFieldMap = new Map(
    next.customFields.map((f) => [`${f.entity}:${f.key}`, f])
  );

  for (const [k, f] of nextFieldMap) {
    const oldF = prevFieldMap.get(k);
    if (!oldF) {
      diff.push({
        kind: "added",
        category: "custom_field",
        label: `Add ${f.entity} field: ${f.label}`,
        detail: `${f.key} (${f.type}${f.required ? ", required" : ""})`,
      });
    } else {
      const prevOpts = oldF.options ?? [];
      const nextOpts = f.options ?? [];
      const optsChanged = JSON.stringify(prevOpts) !== JSON.stringify(nextOpts);
      const metaChanged =
        oldF.label !== f.label ||
        oldF.type !== f.type ||
        oldF.required !== f.required;

      if (optsChanged || metaChanged) {
        const addedOpts = nextOpts.filter((o) => !prevOpts.includes(o));
        const removedOpts = prevOpts.filter((o) => !nextOpts.includes(o));
        const detailParts: string[] = [];
        if (addedOpts.length > 0) {
          detailParts.push(`+Options: ${addedOpts.join(", ")}`);
        }
        if (removedOpts.length > 0) {
          detailParts.push(`-Options: ${removedOpts.join(", ")}`);
        }
        if (metaChanged) {
          detailParts.push(`${f.type}${f.required ? ", required" : ""}`);
        }
        diff.push({
          kind: "updated",
          category: "custom_field",
          label: `Update ${f.entity} field: ${f.label}`,
          detail: detailParts.join(" · ") || `Updated ${f.key}`,
        });
      }
    }
  }
  for (const [k, f] of prevFieldMap) {
    if (!nextFieldMap.has(k)) {
      diff.push({
        kind: "removed",
        category: "custom_field",
        label: `Remove ${f.entity} field: ${f.label}`,
        detail: f.key,
      });
    }
  }

  const prevEntityMap = new Map(prev.customEntities.map((e) => [e.slug, e]));
  const nextEntityMap = new Map(next.customEntities.map((e) => [e.slug, e]));
  for (const [slug, ent] of nextEntityMap) {
    const oldEnt = prevEntityMap.get(slug);
    if (!oldEnt) {
      diff.push({
        kind: "added",
        category: "custom_entity",
        label: `Add custom object: ${ent.name}`,
        detail: `${ent.fields.length} field(s) · ${ent.slug}`,
      });
    } else if (
      oldEnt.name !== ent.name ||
      oldEnt.description !== ent.description ||
      JSON.stringify(oldEnt.fields) !== JSON.stringify(ent.fields)
    ) {
      diff.push({
        kind: "updated",
        category: "custom_entity",
        label: `Update custom object: ${ent.name}`,
        detail: `${oldEnt.fields.length} -> ${ent.fields.length} field(s)`,
      });
    }
  }
  for (const [slug, ent] of prevEntityMap) {
    if (!nextEntityMap.has(slug)) {
      diff.push({
        kind: "removed",
        category: "custom_entity",
        label: `Remove custom object: ${ent.name}`,
        detail: slug,
      });
    }
  }

  const prevWidgetIds = new Set(prev.dashboardWidgets.map((w) => w.id));
  const nextWidgetIds = new Set(next.dashboardWidgets.map((w) => w.id));
  for (const w of next.dashboardWidgets) {
    if (!prevWidgetIds.has(w.id)) {
      diff.push({
        kind: "added",
        category: "widget",
        label: `Add dashboard widget: ${w.title}`,
        detail: `${w.module} · ${w.metricType}`,
      });
    }
  }
  for (const w of prev.dashboardWidgets) {
    if (!nextWidgetIds.has(w.id)) {
      diff.push({
        kind: "removed",
        category: "widget",
        label: `Remove dashboard widget: ${w.title}`,
        detail: w.module,
      });
    }
  }

  const prevWfMap = new Map(prev.workflows.map((w) => [w.id, w]));
  const nextWfMap = new Map(next.workflows.map((w) => [w.id, w]));
  for (const [id, wf] of nextWfMap) {
    const oldWf = prevWfMap.get(id);
    if (!oldWf) {
      diff.push({
        kind: "added",
        category: "workflow",
        label: `Add workflow: ${wf.name}`,
        detail: `${wf.trigger} -> ${wf.action}`,
      });
    } else if (oldWf.enabled !== wf.enabled || oldWf.action !== wf.action) {
      diff.push({
        kind: "updated",
        category: "workflow",
        label: `Update workflow: ${wf.name}`,
        detail: `${wf.trigger} -> ${wf.action} (${wf.enabled ? "enabled" : "paused"})`,
      });
    }
  }
  for (const [id, wf] of prevWfMap) {
    if (!nextWfMap.has(id)) {
      diff.push({
        kind: "removed",
        category: "workflow",
        label: `Remove workflow: ${wf.name}`,
        detail: id,
      });
    }
  }

  const prevRoleMap = new Map(prev.roles.map((r) => [r.key, r]));
  const nextRoleMap = new Map(next.roles.map((r) => [r.key, r]));
  for (const [key, r] of nextRoleMap) {
    const old = prevRoleMap.get(key);
    if (!old) {
      diff.push({
        kind: "added",
        category: "role",
        label: `Add role: ${r.label}`,
        detail: `${r.permissions.length} permission rule(s)`,
      });
    } else if (
      JSON.stringify(old.permissions) !== JSON.stringify(r.permissions)
    ) {
      diff.push({
        kind: "updated",
        category: "role",
        label: `Update role permissions: ${r.label}`,
        detail: `${old.permissions.length} -> ${r.permissions.length} rule(s)`,
      });
    }
  }

  if (prev.business.branchCount !== next.business.branchCount) {
    diff.push({
      kind: "updated",
      category: "business",
      label: "Update branch / godown count",
      detail: `${prev.business.branchCount} -> ${next.business.branchCount}`,
    });
  }

  if (
    JSON.stringify(prev.business.departments) !==
    JSON.stringify(next.business.departments)
  ) {
    diff.push({
      kind: "updated",
      category: "business",
      label: "Update departments",
      detail: next.business.departments.join(", "),
    });
  }

  if (
    prev.branding.primaryColor !== next.branding.primaryColor ||
    prev.branding.secondaryColor !== next.branding.secondaryColor
  ) {
    diff.push({
      kind: "updated",
      category: "branding",
      label: "Update workspace brand colors",
      detail: `${next.branding.primaryColor} / ${next.branding.secondaryColor}`,
    });
  }

  return diff;
}

export function applyDeterministicCustomization(
  current: ErpConfig,
  prompt: string
): {
  config: ErpConfig;
  summary: string;
  warehouseAdditions: WarehouseAddition[];
} {
  const next: ErpConfig = JSON.parse(JSON.stringify(current)) as ErpConfig;
  const lower = prompt.toLowerCase();
  const changes: string[] = [];
  const warehouseAdditions: WarehouseAddition[] = [];

  // 1. "Add a warehouse in <City>"
  const whMatch = prompt.match(
    /(?:add|create|open|new)\s+(?:a\s+)?(?:warehouse|godown|branch|hub)\s+(?:in|at|for)\s+([a-zA-Z0-9\s-]{2,40})/i
  );
  if (whMatch || lower.includes("warehouse") || lower.includes("godown")) {
    if (!next.modules.includes("warehouses")) {
      next.modules.push("warehouses");
    }
    if (!next.modules.includes("inventory")) {
      next.modules.push("inventory");
    }
    if (whMatch) {
      const city = whMatch[1].trim().replace(/[.,!?]+$/, "");
      const code = `WH-${city.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase() || "NEW"}`;
      warehouseAdditions.push({
        name: `${city} Warehouse`,
        code,
        location: city,
      });
      next.business.branchCount = Math.min(500, next.business.branchCount + 1);
      changes.push(`Enabled Warehouses and staged "${city} Warehouse" (${code}).`);
    } else {
      changes.push("Enabled Warehouses module.");
    }
  }

  // 2. "Add a discount field on sales" / custom fields
  if (lower.includes("discount") && (lower.includes("sale") || lower.includes("order") || lower.includes("invoice"))) {
    if (!next.modules.includes("sales")) next.modules.push("sales");
    if (!next.customFields.some((f) => f.entity === "orders" && f.key === "extra_discount_reason")) {
      next.customFields.push({
        entity: "orders",
        key: "extra_discount_reason",
        label: "Discount reason",
        type: "text",
        required: false,
      });
      changes.push("Added 'Discount reason' custom field to Sales orders.");
    }
  }

  if (lower.includes("gstin") || (lower.includes("gst") && lower.includes("customer"))) {
    if (!next.modules.includes("customers")) next.modules.push("customers");
    if (!next.customFields.some((f) => f.entity === "customers" && f.key === "gstin")) {
      next.customFields.push({
        entity: "customers",
        key: "gstin",
        label: "Buyer GSTIN",
        type: "text",
        required: false,
      });
      changes.push("Added 'Buyer GSTIN' custom field to Customers.");
    }
  }

  // 3. Module toggles
  const moduleKeywords: [string, CoreModuleId][] = [
    ["inventory", "inventory"],
    ["employee", "employees"],
    ["staff", "employees"],
    ["customer", "customers"],
    ["sales", "sales"],
    ["purchase", "purchases"],
    ["report", "reports"],
    ["production", "production"],
    ["booking", "bookings"],
  ];
  for (const [kw, modId] of moduleKeywords) {
    if ((lower.includes("enable") || lower.includes("add")) && lower.includes(kw)) {
      if (!next.modules.includes(modId)) {
        next.modules.push(modId);
        changes.push(`Enabled ${MODULE_METADATA[modId].label} module.`);
      }
    }
  }

  // 4. Workflow alert
  if (lower.includes("alert") || lower.includes("notify") || lower.includes("workflow")) {
    if (
      (lower.includes("stock") || lower.includes("inventory")) &&
      !next.workflows.some((w) => w.trigger === "inventory.below_threshold")
    ) {
      if (!next.modules.includes("inventory")) next.modules.push("inventory");
      next.workflows.push({
        id: "low_stock_alert",
        name: "Low stock alert",
        trigger: "inventory.below_threshold",
        action: "notify_manager",
        enabled: true,
      });
      changes.push("Added automated low-stock notification workflow.");
    }
  }

  // 5. Color update
  const hexMatch = prompt.match(/#[0-9a-fA-F]{6}/);
  if (hexMatch && (lower.includes("color") || lower.includes("brand") || lower.includes("theme"))) {
    next.branding.primaryColor = hexMatch[0];
    changes.push(`Updated primary brand color to ${hexMatch[0]}.`);
  }

  const validated = validateErpConfig(next);
  return {
    config: validated.config ?? current,
    summary:
      changes.length > 0
        ? changes.join(" ")
        : "Reviewed your request against the current workspace schema.",
    warehouseAdditions,
  };
}
