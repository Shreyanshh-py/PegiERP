"use client";

import { useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface DocRow {
  id: string;
  doc_number: string;
  title: string;
  category: string;
  linked_module: string;
  linked_ref: string;
  version: number;
  content_notes: string;
  updated_at: string;
}

export function DocumentsView({
  slug,
  config,
  canWrite,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    documents: DocRow[];
  }>(`/api/w/${slug}/documents`);

  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("SOP / Policy");
  const [linkedRef, setLinkedRef] = useState("");
  const [notes, setNotes] = useState("");
  const [query, setQuery] = useState("");

  if (loading && !data) return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;

  const docs = (data?.documents ?? []).filter((d) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return d.title.toLowerCase().includes(q) || d.category.toLowerCase().includes(q) || d.doc_number.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Controlled Vault · {config.business.name}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Documents &amp; Policies
          </h1>
        </div>
        <Input
          placeholder="Search documents..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-60"
        />
      </div>

      {error && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">{notice}</div>}

      {canWrite && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const res = await fetch(`/api/w/${slug}/documents`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "create_document",
                title,
                category,
                linkedRef,
                contentNotes: notes,
              }),
            });
            const json = await res.json();
            if (!res.ok) {
              setError(json.error ?? "Failed to create document.");
              return;
            }
            setTitle("");
            setLinkedRef("");
            setNotes("");
            setNotice(`Document ${json.document?.doc_number ?? ""} saved as v1.`);
            reload();
          }}
          className="rounded-2xl border border-border bg-card p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold">Add Versioned Document / Record Note</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input required placeholder="Document title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <Input placeholder="Category (Policy, Vendor Contract, QC)" value={category} onChange={(e) => setCategory(e.target.value)} />
            <Input placeholder="Linked Ref (optional PO / SO / SKU)" value={linkedRef} onChange={(e) => setLinkedRef(e.target.value)} />
          </div>
          <Textarea rows={3} placeholder="Document text, SOP checklist, or compliance notes..." value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Button type="submit" size="sm">Save Document v1</Button>
        </form>
      )}

      <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
        {docs.length === 0 ? (
          <p className="p-6 text-muted-foreground">No documents archived yet.</p>
        ) : (
          docs.map((doc) => (
            <div key={doc.id} className="p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-foreground">{doc.doc_number}</span>
                  <span className="font-semibold text-sm text-foreground">{doc.title}</span>
                  <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px]">v{doc.version}</span>
                </div>
                {canWrite && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const res = await fetch(`/api/w/${slug}/documents`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "bump_version",
                            documentId: doc.id,
                            contentNotes: doc.content_notes,
                          }),
                        });
                        if (res.ok) {
                          setNotice(`Updated ${doc.doc_number} to v${doc.version + 1}.`);
                          reload();
                        }
                      }}
                    >
                      Save Revision v{doc.version + 1}
                    </Button>
                  </div>
                )}
              </div>
              <p className="text-muted-foreground">{doc.category}{doc.linked_ref ? ` · Ref: ${doc.linked_ref}` : ""}</p>
              {doc.content_notes && <p className="whitespace-pre-wrap text-foreground/90">{doc.content_notes}</p>}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
