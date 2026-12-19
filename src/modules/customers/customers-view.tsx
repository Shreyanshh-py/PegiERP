"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableCustomFields } from "@/components/erp/custom-fields-inputs";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface CrmLeadRow {
  id: string;
  lead_number: string;
  title: string;
  contact_name: string;
  company_name: string;
  email: string;
  phone: string;
  city: string;
  source: string;
  stage: string;
  estimated_value_minor: number;
  next_follow_up: string | null;
  converted_customer_id: string | null;
}

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  category: string;
  city: string;
  notes: string;
  custom_fields: Record<string, unknown>;
  order_count: number;
  total_spent: number;
}

export function CustomersView({
  slug,
  config,
  canWrite,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
}) {
  const {
    data,
    loading,
    error,
    setError,
    reload,
  } = useErpResource<{ customers: CustomerRow[]; leads?: CrmLeadRow[] }>(
    `/api/w/${slug}/customers`
  );

  const customers = data?.customers ?? [];
  const leads = data?.leads ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [crmTab, setCrmTab] = useState<"customers" | "leads">("customers");

  // CRM Lead form state
  const [leadTitle, setLeadTitle] = useState("");
  const [leadContact, setLeadContact] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadValue, setLeadValue] = useState("25000");
  const [leadFollowUp, setLeadFollowUp] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState("retail");
  const [city, setCity] = useState("");
  const [notes, setNotes] = useState("");
  const [customFields, setCustomFields] = useState<
    Record<string, string | number | boolean>
  >({});

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_lead",
          title: leadTitle,
          contactName: leadContact,
          companyName: leadCompany,
          phone: leadPhone,
          estimatedValue: Number(leadValue) || 0,
          nextFollowUp: leadFollowUp || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create lead.");
        return;
      }
      setLeadTitle("");
      setLeadContact("");
      setLeadCompany("");
      setLeadPhone("");
      setNotice(`Lead ${json.lead?.lead_number ?? ""} added to CRM pipeline.`);
      reload();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLeadAction(
    body: { action: "update_lead_stage"; leadId: string; stage: string } | { action: "convert_lead"; leadId: string },
    msg: string
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/w/${slug}/customers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Lead action failed.");
      return;
    }
    setNotice(msg);
    reload();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone,
          category,
          city,
          notes,
          customFields,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create customer.");
        return;
      }
      setName("");
      setEmail("");
      setPhone("");
      setCity("");
      setNotes("");
      setCustomFields({});
      setNotice("Customer profile saved.");
      reload();
    } catch {
      setError("Network error while creating customer.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/customers?id=${id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to remove customer.");
        return;
      }
      setNotice("Customer deleted.");
      reload();
    } catch {
      setError("Network error while deleting customer.");
    }
  }

  const currency = config.business.currency;
  const totalCustomerRevenue = customers.reduce(
    (sum, c) => sum + Number(c.total_spent ?? 0),
    0
  );

  const columns: ErpColumn<CustomerRow>[] = [
    {
      key: "name",
      header: "Customer",
      render: (r) => (
        <div>
          <p className="font-medium text-foreground">{r.name}</p>
          <p className="text-[11px] text-muted-foreground">{r.email || r.phone || "No contact"}</p>
        </div>
      ),
    },
    {
      key: "category",
      header: "Segment",
      render: (r) => (
        <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
          {r.category}
        </span>
      ),
    },
    {
      key: "city",
      header: "City",
      render: (r) => <span className="text-muted-foreground">{r.city || "-"}</span>,
    },
    {
      key: "orders",
      header: "Orders",
      align: "right",
      mono: true,
      render: (r) => r.order_count,
    },
    {
      key: "spent",
      header: "Lifetime Spend",
      align: "right",
      mono: true,
      render: (r) => `${currency} ${Number(r.total_spent ?? 0).toFixed(2)}`,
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
            CRM & Accounts
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Customers
          </h1>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono text-muted-foreground">
            Accounts:{" "}
            <strong className="text-foreground">{customers.length}</strong>
          </span>
          <span className="font-mono text-muted-foreground">
            Total Billed:{" "}
            <strong className="text-foreground">
              {currency} {totalCustomerRevenue.toFixed(2)}
            </strong>
          </span>
        </div>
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

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "customers", label: `Customers (${customers.length})` },
          { id: "leads", label: `CRM Leads Pipeline (${leads.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setCrmTab(t.id as "customers" | "leads")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              crmTab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {crmTab === "leads" && (
        <div className="space-y-6">
          {canWrite && (
            <form onSubmit={handleCreateLead} className="space-y-4 rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-foreground">Add CRM Opportunity / Lead</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input required placeholder="Opportunity title (e.g. Bulk Uniform Deal)" value={leadTitle} onChange={(e) => setLeadTitle(e.target.value)} />
                <Input required placeholder="Contact person" value={leadContact} onChange={(e) => setLeadContact(e.target.value)} />
                <Input placeholder="Company name" value={leadCompany} onChange={(e) => setLeadCompany(e.target.value)} />
                <Input placeholder="Phone (+91...)" value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} />
                <Input type="number" min="0" placeholder="Est. value" value={leadValue} onChange={(e) => setLeadValue(e.target.value)} />
                <Input type="date" title="Follow-up date" value={leadFollowUp} onChange={(e) => setLeadFollowUp(e.target.value)} />
              </div>
              <Button type="submit" disabled={submitting} className="rounded-full">Add Lead</Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 text-sm font-semibold">Pipeline Opportunities</div>
            <div className="divide-y divide-border text-xs">
              {leads.length === 0 ? (
                <p className="p-6 text-muted-foreground">No leads in pipeline yet.</p>
              ) : (
                leads.map((lead) => (
                  <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <p className="font-semibold text-foreground">{lead.title} · <span className="font-mono text-[11px]">{lead.lead_number}</span></p>
                      <p className="text-muted-foreground">
                        {lead.contact_name}{lead.company_name ? ` (${lead.company_name})` : ""} · Est. {config.business.currency} {(Number(lead.estimated_value_minor ?? 0) / 100).toFixed(2)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canWrite && !lead.converted_customer_id ? (
                        <>
                          <select
                            className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs"
                            value={lead.stage}
                            onChange={(e) =>
                              void handleLeadAction(
                                { action: "update_lead_stage", leadId: lead.id, stage: e.target.value },
                                `Moved ${lead.lead_number} to ${e.target.value}.`
                              )
                            }
                          >
                            {["new", "qualified", "proposal", "negotiation", "won", "lost"].map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleLeadAction(
                                { action: "convert_lead", leadId: lead.id },
                                `Converted ${lead.lead_number} to Customer directory.`
                              )
                            }
                          >
                            Convert to Customer
                          </Button>
                        </>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] uppercase">
                          {lead.converted_customer_id ? "Converted" : lead.stage}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {crmTab === "customers" && canWrite && (
        <form
          data-tour="customers-create"
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
        >
          <h2 className="text-sm font-semibold text-foreground">
            Add Customer Profile
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="cust-name">Customer / Business Name</Label>
              <Input
                id="cust-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Metro Retail Co."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-email">Email</Label>
              <Input
                id="cust-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="orders@metroretail.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-phone">Phone</Label>
              <Input
                id="cust-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98..."
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="cust-category">Segment</Label>
              <select
                id="cust-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
                <option value="enterprise">Enterprise</option>
                <option value="vip">VIP</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-city">City</Label>
              <Input
                id="cust-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Mumbai"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-notes">Notes</Label>
              <Input
                id="cust-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Net-15 credit terms"
              />
            </div>
          </div>

          <ConfigurableCustomFields
            config={config}
            entity="customers"
            values={customFields}
            onChange={setCustomFields}
          />

          <Button type="submit" disabled={submitting} className="rounded-full">
            {submitting ? "Saving..." : "Save Customer"}
          </Button>
        </form>
      )}

      {crmTab === "customers" && (
      <div data-tour="customers-table">
        {loading ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
            Loading customers...
          </div>
        ) : (
          <ConfigurableDataTable
            columns={columns}
            rows={customers}
            rowKey={(r) => r.id}
            emptyTitle="No customers added yet"
            emptyDescription="Add your first customer above to track orders and lifetime spend."
          />
        )}
      </div>
      )}
    </div>
  );
}
