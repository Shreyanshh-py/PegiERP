import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ErpWorkspaceShell } from "@/components/erp/erp-workspace-shell";
import { WorkspacePreviewShell } from "@/components/erp/workspace-preview-shell";
import { Button } from "@/components/ui/button";
import { hasSupabaseConfig } from "@/lib/env";
import { resolveTenantContext } from "@/lib/tenant/context";

async function WorkspaceContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;

  if (!hasSupabaseConfig()) {
    return <WorkspacePreviewShell slug={slug} initialConfig={null} />;
  }

  const resolved = await resolveTenantContext(slug);

  if (!resolved.ok) {
    if (resolved.status === 401) {
      redirect(`/login?next=${encodeURIComponent(`/w/${slug}`)}`);
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
          Workspace Access ({resolved.status})
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
          Unable to open {slug}
        </h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          {resolved.error}
        </p>
        <div className="mt-6 flex gap-3">
          <Button asChild className="rounded-full">
            <Link href="/dashboard">Back to workspaces</Link>
          </Button>
          <Button variant="outline" asChild className="rounded-full">
            <Link href="/onboarding">Create new workspace</Link>
          </Button>
        </div>
      </div>
    );
  }

  const {
    tenant,
    config,
    roleKey,
    iamPermissions,
    hasIamRoleRow,
    trialDaysLeft,
  } = resolved.context;

  return (
    <ErpWorkspaceShell
      slug={slug}
      config={config}
      roleKey={roleKey}
      iamPermissions={iamPermissions}
      hasIamRoleRow={hasIamRoleRow}
      planTier={tenant.plan_tier}
      trialDaysLeft={trialDaysLeft}
    />
  );
}

export default function TenantWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
          Loading ERP workspace...
        </div>
      }
    >
      <WorkspaceContent params={params} />
    </Suspense>
  );
}
