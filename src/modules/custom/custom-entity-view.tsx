"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CustomEntityDef = ErpConfig["customEntities"][number];

interface CustomRecordRow {
  id: string;
  entity_slug: string;
  title: string;
  status: string;
  data: Record<string, unknown>;
  created_at: string;
}

export function CustomEntityView({
  slug,
  entity,
  fallbackModule,
  canWrite,
}: {
  slug: string;
  entity?: CustomEntityDef;
  fallbackModule?: { id: string; label: string; description: string };
  canWrite: boolean;
}) {
  const entitySlug = entity?.slug;
  const {
    data,
    loading,
    error,
    setError,
    reload,
  } = useErpResource<{ records: CustomRecordRow[] }>(
    entitySlug
      ? `/api/w/${slug}/custom-entities?entity=${encodeURIComponent(entitySlug)}`
      : null
  );

  const records = data?.records ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("open");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});

  if (!entity) {
    return (
      <div className="space-y-6">
        <div className="border-b border-border pb-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Configured Module
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            {fallbackModule?.label ?? "Workspace Module"}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {fallbackModule?.description ??
              "This module is active in your ERP blueprint."}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Your ERP blueprint enables{" "}
          <strong className="text-foreground">
            {fallbackModule?.label ?? "this domain"}
          </strong>
          . Custom domain tables defined by the AI architect appear in the
          Custom Objects section of the sidebar for instant record tracking.
        </div>
      </div>
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!entity) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/custom-entities`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entitySlug: entity.slug,
          title,
          status,
          data: fieldValues,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create record.");
        return;
      }
      setTitle("");
      setFieldValues({});
      setNotice(`${entity.name} record created.`);
      reload();
    } catch {
      setError("Network error while saving record.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/custom-entities?id=${id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to delete record.");
        return;
      }
      setNotice("Record removed.");
      reload();
    } catch {
      setError("Network error while deleting record.");
    }
  }

  const columns: ErpColumn<CustomRecordRow>[] = [
    {
      key: "title",
      header: "Record",
      render: (r) => <span className="font-medium text-foreground">{r.title}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
          {r.status}
        </span>
      ),
    },
    ...entity.fields.slice(0, 4).map((field) => ({
      key: field.key,
      header: field.label,
      render: (r: CustomRecordRow) => {
        const val = r.data?.[field.key];
        return (
          <span className="text-muted-foreground">
            {val === undefined || val === "" ? "-" : String(val)}
          </span>
        );
      },
    })),
    {
      key: "created",
      header: "Created",
      mono: true,
      render: (r) => (
        <span className="text-muted-foreground">
          {r.created_at ? r.created_at.slice(0, 10) : "-"}
        </span>
      ),
    },
  ];

  if (canWrite) {
    columns.push({
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) => (
        <button
          type="button"
          onClick={() => handleDelete(r.id)}
          className="text-xs text-muted-foreground hover:text-destructive"
        >
          Remove
        </button>
      ),
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Custom Object · {entity.slug}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            {entity.name}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {entity.description}
          </p>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          Records: <strong className="text-foreground">{records.length}</strong>
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      {canWrite && (
        <form
          data-tour="custom-create"
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
        >
          <h2 className="text-sm font-semibold text-foreground">
            New {entity.name} Entry
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`ce-title-${entity.slug}`}>Title / Reference</Label>
              <Input
                id={`ce-title-${entity.slug}`}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Enter ${entity.name.toLowerCase()} title`}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`ce-status-${entity.slug}`}>Status</Label>
              <select
                id={`ce-status-${entity.slug}`}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {entity.fields.length > 0 && (
            <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
              {entity.fields.map((field) => (
                <div key={field.key} className="space-y-1.5">
                  <Label htmlFor={`ce-f-${field.key}`}>
                    {field.label}
                    {field.required ? " *" : ""}
                  </Label>
                  <Input
                    id={`ce-f-${field.key}`}
                    type={
                      field.type === "number"
                        ? "number"
                        : field.type === "date"
                          ? "date"
                          : "text"
                    }
                    required={field.required}
                    value={fieldValues[field.key] ?? ""}
                    onChange={(e) =>
                      setFieldValues((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          <Button type="submit" disabled={submitting} className="rounded-full">
            {submitting ? "Saving..." : `Add ${entity.name}`}
          </Button>
        </form>
      )}

      <div data-tour="custom-table">
        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
            Loading {entity.name.toLowerCase()} records...
          </div>
        ) : (
          <ConfigurableDataTable
            columns={columns}
            rows={records}
            rowKey={(r) => r.id}
            emptyTitle={`No ${entity.name.toLowerCase()} records yet`}
            emptyDescription="Use the form above to add records stored directly in this tenant workspace."
          />
        )}
      </div>
    </div>
  );
}
