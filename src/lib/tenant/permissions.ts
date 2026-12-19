import type { CoreModuleId, ErpConfig } from "../validation/erp-config.ts";

export type ModuleAction = "read" | "write" | "approve" | "export";

export function hasModulePermission(
  config: ErpConfig,
  roleKey: string,
  moduleId: CoreModuleId | string,
  action: ModuleAction = "read"
): boolean {
  if (roleKey === "owner") return true;

  const role = config.roles.find((r) => r.key === roleKey);
  if (!role) return false;

  if (role.permissions.includes("all:*")) return true;
  if (role.permissions.includes(`${moduleId}:*`)) return true;
  if (role.permissions.includes(`${moduleId}:${action}`)) return true;

  // Write/approve implies read visibility in the ERP shell
  if (
    action === "read" &&
    (role.permissions.includes(`${moduleId}:write`) ||
      role.permissions.includes(`${moduleId}:approve`) ||
      role.permissions.includes(`${moduleId}:export`))
  ) {
    return true;
  }

  return false;
}

export function getVisibleModules(
  config: ErpConfig,
  roleKey: string
): CoreModuleId[] {
  return config.modules.filter((modId) =>
    hasModulePermission(config, roleKey, modId, "read")
  );
}

export function validateCustomFieldValues(
  config: ErpConfig,
  entity: "products" | "customers" | "employees" | "orders" | "suppliers" | "warehouses",
  rawInput: unknown
): {
  valid: boolean;
  data: Record<string, string | number | boolean>;
  errors: string[];
} {
  const specs = config.customFields.filter((f) => f.entity === entity);
  const inputObj =
    rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)
      ? (rawInput as Record<string, unknown>)
      : {};

  const data: Record<string, string | number | boolean> = {};
  const errors: string[] = [];

  for (const field of specs) {
    const rawVal = inputObj[field.key];
    const isEmpty =
      rawVal === undefined ||
      rawVal === null ||
      (typeof rawVal === "string" && rawVal.trim() === "");

    if (isEmpty) {
      if (field.required) {
        errors.push(`${field.label} is required.`);
      }
      continue;
    }

    if (field.type === "number") {
      const num = Number(rawVal);
      if (!Number.isFinite(num)) {
        errors.push(`${field.label} must be a valid number.`);
        continue;
      }
      data[field.key] = num;
    } else if (field.type === "boolean") {
      if (typeof rawVal === "boolean") {
        data[field.key] = rawVal;
      } else {
        data[field.key] = String(rawVal).toLowerCase() === "true";
      }
    } else if (field.type === "select") {
      const str = String(rawVal).trim();
      if (field.options && field.options.length > 0 && !field.options.includes(str)) {
        errors.push(`${field.label} must be one of: ${field.options.join(", ")}.`);
        continue;
      }
      data[field.key] = str;
    } else {
      data[field.key] = String(rawVal).trim().slice(0, 500);
    }
  }

  return {
    valid: errors.length === 0,
    data,
    errors,
  };
}

export interface CustomEntityFieldSpec {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "boolean" | "date";
  required?: boolean;
}

export function hasCustomEntityPermission(
  config: ErpConfig,
  roleKey: string,
  entitySlug: string,
  action: ModuleAction = "read"
): boolean {
  if (roleKey === "owner") return true;

  const role = config.roles.find((r) => r.key === roleKey);
  if (!role) return false;
  if (role.permissions.includes("all:*")) return true;

  // Allow explicit entity-scoped permissions or fallback module mapping
  if (
    hasModulePermission(config, roleKey, entitySlug, action) ||
    hasModulePermission(config, roleKey, "custom", action)
  ) {
    return true;
  }

  if (
    entitySlug === "production_batches" &&
    config.modules.includes("production")
  ) {
    return hasModulePermission(config, roleKey, "production", action);
  }
  if (
    entitySlug === "service_appointments" &&
    config.modules.includes("bookings")
  ) {
    return hasModulePermission(config, roleKey, "bookings", action);
  }

  return hasModulePermission(config, roleKey, "dashboard", action);
}

export function validateCustomEntityRecordData(
  fields: readonly CustomEntityFieldSpec[],
  rawInput: unknown
): {
  valid: boolean;
  data: Record<string, string | number | boolean>;
  errors: string[];
} {
  const inputObj =
    rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)
      ? (rawInput as Record<string, unknown>)
      : {};

  const data: Record<string, string | number | boolean> = {};
  const errors: string[] = [];

  for (const field of fields) {
    const rawVal = inputObj[field.key];
    const isEmpty =
      rawVal === undefined ||
      rawVal === null ||
      (typeof rawVal === "string" && rawVal.trim() === "");

    if (isEmpty) {
      if (field.required) {
        errors.push(`${field.label} is required.`);
      }
      continue;
    }

    if (field.type === "number") {
      const num = Number(rawVal);
      if (!Number.isFinite(num)) {
        errors.push(`${field.label} must be a valid number.`);
        continue;
      }
      data[field.key] = num;
    } else if (field.type === "boolean") {
      data[field.key] =
        typeof rawVal === "boolean"
          ? rawVal
          : String(rawVal).toLowerCase() === "true";
    } else if (field.type === "date") {
      const str = String(rawVal).trim();
      if (!/^\d{4}-\d{2}-\d{2}/.test(str)) {
        errors.push(`${field.label} must be a valid YYYY-MM-DD date.`);
        continue;
      }
      data[field.key] = str.slice(0, 10);
    } else {
      data[field.key] = String(rawVal).trim().slice(0, 500);
    }
  }

  return {
    valid: errors.length === 0,
    data,
    errors,
  };
}
