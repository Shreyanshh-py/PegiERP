"use client";

import { useState } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface SettingsPayload {
  settings: {
    tagline: string;
    gstin: string;
    fssai_number: string;
    default_gst_rate_pct: number;
    service_charge_pct: number;
    qr_ordering_enabled: boolean;
    pay_at_counter_enabled: boolean;
    upi_online_enabled: boolean;
    order_prefix: string;
  };
  gatewayStatus: {
    configured: boolean;
    webhookConfigured: boolean;
    sandboxEnabled?: boolean;
    activeMode?: "razorpay" | "sandbox_upi" | "counter_only";
    keyId: string | null;
  };
}

export function RestaurantQrView({
  slug,
  canWrite,
}: {
  slug: string;
  canWrite: boolean;
}) {
  const { data, loading, error, setError, reload } = useErpResource<SettingsPayload>(
    `/api/w/${slug}/restaurant/settings`
  );

  const [tagline, setTagline] = useState<string | null>(null);
  const [gstin, setGstin] = useState<string | null>(null);
  const [fssai, setFssai] = useState<string | null>(null);
  const [serviceCharge, setServiceCharge] = useState<string | null>(null);
  const [orderPrefix, setOrderPrefix] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const s = data?.settings;

  async function savePatch(patch: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update settings.");
        return;
      }
      setNotice("QR ordering settings saved.");
      reload();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
          Customer Ordering Controls
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
          QR Ordering Settings
        </h1>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      {loading && !data ? (
        <div className="h-48 animate-pulse rounded-2xl border border-border bg-card" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-foreground">Storefront Toggles</h2>
            {[
              {
                key: "qr_ordering_enabled",
                title: "Enable Public QR Ordering",
                desc: "When disabled, scanning table QRs shows a paused notice.",
                value: s?.qr_ordering_enabled ?? true,
              },
              {
                key: "pay_at_counter_enabled",
                title: "Allow Pay at Counter",
                desc: "Guests receive an order token immediately and pay staff at billing.",
                value: s?.pay_at_counter_enabled ?? true,
              },
              {
                key: "upi_online_enabled",
                title: "Allow UPI Online Payment",
                desc: "Requires server-side Razorpay credentials and webhook verification.",
                value: s?.upi_online_enabled ?? true,
              },
            ].map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/30 p-3.5"
              >
                <div>
                  <p className="text-xs font-semibold text-foreground">{item.title}</p>
                  <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={!canWrite || saving}
                  onClick={() => void savePatch({ [item.key]: !item.value })}
                  className={`rounded-full px-3.5 py-1 font-mono text-[11px] font-semibold ${
                    item.value
                      ? "bg-foreground text-background"
                      : "border border-border bg-card text-muted-foreground"
                  }`}
                >
                  {item.value ? "ON" : "OFF"}
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-foreground">UPI Gateway Status</h2>
            {data?.gatewayStatus.configured ? (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Live Razorpay UPI Configured</p>
                  <p className="mt-1">
                    Server-side order creation and HMAC payment verification are active.
                    Webhook secret:{" "}
                    <strong>
                      {data.gatewayStatus.webhookConfigured ? "Configured" : "Not set yet"}
                    </strong>
                    .
                  </p>
                </div>
              </div>
            ) : data?.gatewayStatus.sandboxEnabled ? (
              <div className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-sky-900 dark:text-sky-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1.5">
                  <p className="font-semibold">Sandbox UPI Emulator Active (No Real Money)</p>
                  <p>
                    Both <strong>Pay at Counter</strong> and the <strong>Simulated UPI Sandbox</strong>{" "}
                    are active so you can test Success, Pending, Failed, and duplicate callback flows
                    end to end.
                  </p>
                  <p className="text-[11px]">
                    To switch to live Razorpay later, add <code className="font-mono">RAZORPAY_KEY_ID</code>,{" "}
                    <code className="font-mono">RAZORPAY_KEY_SECRET</code>, and{" "}
                    <code className="font-mono">RAZORPAY_WEBHOOK_SECRET</code> — sandbox mode disables automatically.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1.5">
                  <p className="font-semibold">Live UPI Gateway Not Configured</p>
                  <p>
                    Customers can use <strong>Pay at Counter</strong> right now. To enable live
                    GPay / PhonePe / Paytm UPI payments, configure:
                  </p>
                  <ul className="list-disc pl-4 font-mono text-[11px]">
                    <li>RAZORPAY_KEY_ID</li>
                    <li>RAZORPAY_KEY_SECRET</li>
                    <li>RAZORPAY_WEBHOOK_SECRET</li>
                  </ul>
                  <p className="text-[11px]">
                    Webhook URL: <code className="font-mono">/api/public/order/webhook/razorpay</code>
                  </p>
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void savePatch({
                  tagline: tagline ?? s?.tagline ?? "",
                  gstin: gstin ?? s?.gstin ?? "",
                  fssai_number: fssai ?? s?.fssai_number ?? "",
                  service_charge_pct: Number(serviceCharge ?? s?.service_charge_pct ?? 0),
                  order_prefix: (orderPrefix ?? s?.order_prefix ?? "ORD").toUpperCase(),
                });
              }}
              className="space-y-3 pt-2"
            >
              <div className="space-y-1.5">
                <Label htmlFor="rs-tagline">Storefront Tagline</Label>
                <Input
                  id="rs-tagline"
                  disabled={!canWrite}
                  value={tagline ?? s?.tagline ?? ""}
                  onChange={(e) => setTagline(e.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rs-gstin">GSTIN</Label>
                  <Input
                    id="rs-gstin"
                    disabled={!canWrite}
                    placeholder="24ABCDE1234F1Z5"
                    value={gstin ?? s?.gstin ?? ""}
                    onChange={(e) => setGstin(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rs-fssai">FSSAI License No.</Label>
                  <Input
                    id="rs-fssai"
                    disabled={!canWrite}
                    value={fssai ?? s?.fssai_number ?? ""}
                    onChange={(e) => setFssai(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rs-sc">Service Charge %</Label>
                  <Input
                    id="rs-sc"
                    type="number"
                    min="0"
                    max="20"
                    step="0.5"
                    disabled={!canWrite}
                    value={serviceCharge ?? String(s?.service_charge_pct ?? 0)}
                    onChange={(e) => setServiceCharge(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rs-prefix">Order Prefix</Label>
                  <Input
                    id="rs-prefix"
                    disabled={!canWrite}
                    value={orderPrefix ?? s?.order_prefix ?? "ORD"}
                    onChange={(e) => setOrderPrefix(e.target.value.toUpperCase())}
                  />
                </div>
              </div>
              {canWrite && (
                <Button type="submit" disabled={saving} className="rounded-full">
                  {saving ? "Saving..." : "Save Restaurant Settings"}
                </Button>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
