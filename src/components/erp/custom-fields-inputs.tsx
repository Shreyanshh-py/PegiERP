"use client";

import type { ErpConfig } from "@/lib/validation/erp-config";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ConfigurableCustomFieldsProps {
  config: ErpConfig;
  entity: "products" | "customers" | "employees" | "orders" | "suppliers" | "warehouses";
  values: Record<string, string | number | boolean>;
  onChange: (next: Record<string, string | number | boolean>) => void;
}

export function ConfigurableCustomFields({
  config,
  entity,
  values,
  onChange,
}: ConfigurableCustomFieldsProps) {
  const fields = config.customFields.filter((f) => f.entity === entity);
  if (fields.length === 0) return null;

  function setFieldValue(key: string, val: string | number | boolean) {
    onChange({ ...values, [key]: val });
  }

  return (
    <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
      {fields.map((field) => {
        const id = `cf-${entity}-${field.key}`;
        const current = values[field.key];

        if (field.type === "select") {
          return (
            <div key={field.key} className="space-y-1.5">
              <Label htmlFor={id}>
                {field.label}
                {field.required ? " *" : ""}
              </Label>
              <select
                id={id}
                required={field.required}
                value={typeof current === "string" ? current : ""}
                onChange={(e) => setFieldValue(field.key, e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select {field.label.toLowerCase()}</option>
                {(field.options ?? []).map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        if (field.type === "boolean") {
          return (
            <div key={field.key} className="flex items-center gap-2.5 pt-5">
              <input
                id={id}
                type="checkbox"
                checked={Boolean(current)}
                onChange={(e) => setFieldValue(field.key, e.target.checked)}
                className="h-4 w-4 rounded border border-border"
              />
              <Label htmlFor={id}>{field.label}</Label>
            </div>
          );
        }

        return (
          <div key={field.key} className="space-y-1.5">
            <Label htmlFor={id}>
              {field.label}
              {field.required ? " *" : ""}
            </Label>
            <Input
              id={id}
              type={
                field.type === "number"
                  ? "number"
                  : field.type === "date"
                    ? "date"
                    : "text"
              }
              required={field.required}
              value={current === undefined ? "" : String(current)}
              onChange={(e) =>
                setFieldValue(
                  field.key,
                  field.type === "number" ? e.target.value : e.target.value
                )
              }
            />
          </div>
        );
      })}
    </div>
  );
}
