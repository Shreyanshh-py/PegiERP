import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, Smartphone } from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { RestaurantPosView } from "@/modules/restaurant/restaurant-pos-view";
import {
  hasContextPermission,
  resolveTenantContext,
} from "@/lib/tenant/context";

async function WaiterAppContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) {
    if (resolved.status === 401) {
      redirect(`/login?next=${encodeURIComponent(`/w/${slug}/waiter`)}`);
    }
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
          Waiter Access ({resolved.status})
        </p>
        <h1 className="mt-2 text-xl font-bold text-foreground">
          Unable to open Waiter App
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          {resolved.error}
        </p>
        <Button asChild className="mt-5 rounded-full">
          <Link href="/dashboard">Back to Workspaces</Link>
        </Button>
      </div>
    );
  }

  const ctx = resolved.context;
  const isOwner = ctx.roleKey === "owner";
  const canCreate =
    isOwner ||
    hasContextPermission(
      ctx,
      "restaurant_orders.orders.create",
      "restaurant_orders",
      "write"
    );
  const canCollect =
    isOwner ||
    hasContextPermission(
      ctx,
      "restaurant_billing.payments.collect",
      "restaurant_billing",
      "approve"
    );
  const canCreateInvoice =
    isOwner ||
    hasContextPermission(
      ctx,
      "restaurant_billing.bills.create",
      "restaurant_billing",
      "write"
    );
  const canMarkServed =
    isOwner ||
    hasContextPermission(
      ctx,
      "restaurant_orders.orders.update",
      "restaurant_orders",
      "write"
    );

  if (!canCreate) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <Smartphone className="h-8 w-8 text-muted-foreground" />
        <h1 className="mt-3 text-xl font-bold text-foreground">
          Waiter Ordering Permission Required
        </h1>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          Your role ({ctx.roleKey}) does not have permission to take table orders.
          Ask your restaurant owner to grant Waiter or Restaurant Manager access.
        </p>
        <Button asChild className="mt-5 rounded-full">
          <Link href={`/w/${slug}`}>Open Workspace</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href={`/w/${slug}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-foreground hover:bg-muted"
              aria-label="Back to ERP workspace"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight text-foreground">
                {ctx.config.business.name}
              </p>
              <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                Waiter Order App · {ctx.roleKey}
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-4">
        <RestaurantPosView
          slug={slug}
          mode="waiter"
          canCreate={canCreate}
          canCollect={canCollect}
          canCreateInvoice={canCreateInvoice}
          canMarkServed={canMarkServed}
          currency={ctx.config.business.currency}
        />
      </main>
    </div>
  );
}

export default function WaiterPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Loading Waiter App...
        </div>
      }
    >
      <WaiterAppContent params={params} />
    </Suspense>
  );
}
