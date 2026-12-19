import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AiCustomizerPanel } from "@/components/erp/ai-customizer-panel";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { hasSupabaseConfig } from "@/lib/env";
import { resolveTenantContext } from "@/lib/tenant/context";

async function WorkspaceAiSettingsContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;

  if (!hasSupabaseConfig()) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-xl font-semibold text-foreground">
          Supabase required for persisted customization
        </h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          Configure Supabase credentials to persist versioned ERP configuration updates.
        </p>
        <Button className="mt-6 rounded-full" asChild>
          <Link href={`/w/${slug}`}>Back to workspace</Link>
        </Button>
      </div>
    );
  }

  const resolved = await resolveTenantContext(slug);
  if (!resolved.ok) {
    if (resolved.status === 401) {
      redirect(`/login?next=${encodeURIComponent(`/w/${slug}/settings/ai`)}`);
    }
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-xl font-semibold text-foreground">
          Unable to open AI settings
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{resolved.error}</p>
        <Button className="mt-6 rounded-full" asChild>
          <Link href="/dashboard">Back to workspaces</Link>
        </Button>
      </div>
    );
  }

  const { config, roleKey } = resolved.context;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-16 items-center justify-between border-b border-border bg-card px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold text-white"
            style={{ backgroundColor: config.branding.primaryColor }}
          >
            {config.business.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <p className="text-sm font-semibold text-foreground">
              {config.business.name}
            </p>
            <p className="font-mono text-[11px] text-muted-foreground">
              /w/{slug}/settings/ai
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" className="rounded-full" asChild>
            <Link href={`/w/${slug}`}>Back to ERP workspace</Link>
          </Button>
          <Button variant="ghost" size="sm" className="rounded-full" asChild>
            <Link href="/dashboard">Workspaces</Link>
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {roleKey !== "owner" ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            Only the workspace owner can modify the AI ERP blueprint. Contact your administrator for configuration updates.
          </div>
        ) : (
          <AiCustomizerPanel slug={slug} companyName={config.business.name} />
        )}
      </main>
    </div>
  );
}

export default function WorkspaceAiSettingsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Loading AI customization assistant...
        </div>
      }
    >
      <WorkspaceAiSettingsContent params={params} />
    </Suspense>
  );
}
