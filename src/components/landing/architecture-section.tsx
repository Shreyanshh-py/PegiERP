const ARCHITECTURAL_PILLARS = [
  {
    title: "Bespoke AI design, built without fragile patchwork",
    description:
      "Our AI composes a refined operational model tailored to your enterprise—assembling curated suites, tables, and executive alerts effortlessly.",
  },
  {
    title: "Precision ledgers enriched with custom industry attributes",
    description:
      "Financial and inventory figures stay disciplined while signature attributes like fabric grade, timber finish, or GST details adapt cleanly to your business.",
  },
  {
    title: "Private multi-tenant isolation from day one",
    description:
      "Every organization operates inside its own strictly sealed private vault, ensuring your numbers and client records never cross boundaries.",
  },
  {
    title: "Executive approvals and full operational accountability",
    description:
      "Stock adjustments, classic PDF invoices, and AI-guided refinements follow clear approval gates with a complete historical trail.",
  },
];

const TENANT_ROWS = [
  {
    tenant: "urbanthreads",
    product: "Combed Cotton Twill",
    qty: "1,420",
    customField: "Fabric: Cotton",
    isolation: "Private Vault #01",
  },
  {
    tenant: "urbanthreads",
    product: "Indigo Stretch Denim",
    qty: "185",
    customField: "Weight: 310 GSM",
    isolation: "Private Vault #01",
  },
  {
    tenant: "kiranliving",
    product: "Modular 3-Seat Sofa",
    qty: "18",
    customField: "Finish: Teak",
    isolation: "Private Vault #02",
  },
  {
    tenant: "kiranliving",
    product: "Dining Table 6-Seater",
    qty: "4",
    customField: "Finish: Sheesham",
    isolation: "Private Vault #02",
  },
];

export function ArchitectureSection() {
  return (
    <section
      id="architecture"
      className="border-t border-border bg-muted/40 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-5">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              Crafted by intelligence. Governed with quiet precision.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              Separating bespoke AI orchestration from disciplined financial
              controls gives your enterprise unmatched agility without
              compromising reliability.
            </p>

            <dl className="mt-8 divide-y divide-border border-t border-border">
              {ARCHITECTURAL_PILLARS.map((pillar) => (
                <div key={pillar.title} className="py-4">
                  <dt className="text-sm font-semibold text-foreground">
                    {pillar.title}
                  </dt>
                  <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {pillar.description}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="min-w-0 lg:col-span-7 space-y-5">
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    Private Enterprise Workspace Isolation
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Dedicated luxury control plane with sealed per-company vaults
                  </p>
                </div>
                <span className="font-mono text-[11px] font-medium text-[#188038] dark:text-emerald-400">
                  PRIVATE VAULT ACTIVE
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Workspace</th>
                      <th className="px-5 py-2.5 font-medium">Item</th>
                      <th className="px-5 py-2.5 font-medium text-right">Qty</th>
                      <th className="px-5 py-2.5 font-medium">Custom attribute</th>
                      <th className="px-5 py-2.5 font-medium">Isolation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {TENANT_ROWS.map((row) => (
                      <tr key={`${row.tenant}-${row.product}`}>
                        <td className="px-5 py-3 font-mono text-[11px] font-medium text-foreground whitespace-nowrap">
                          {row.tenant}.pegierp.com
                        </td>
                        <td className="px-5 py-3 text-foreground whitespace-nowrap">
                          {row.product}
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-right text-foreground whitespace-nowrap">
                          {row.qty}
                        </td>
                        <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {row.customField}
                        </td>
                        <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {row.isolation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-5">
                <p className="text-xs font-semibold text-foreground">
                  Orchestrated by AI
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Industry profiling, tailored suite curation, custom attributes,
                  smart alerts, and natural-language refinements on demand.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-card p-5">
                <p className="text-xs font-semibold text-foreground">
                  Enforced by Precision Controls
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Classic PDF invoicing, automated stock balances, executive
                  role permissions, verified sign-in, and exportable ledgers.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
