import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AppNav } from "@/components/layout/app-nav";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { Button } from "@/components/ui/button";
import { getCurrentAuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { canUserCreateErpWorkspace } from "@/lib/iam/workspace-creation";

async function OnboardingContent() {
  await connection();
  const { configured, user } = await getCurrentAuthUser();

  let canCreateErp = true;
  if (configured && user) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const eligibility = await canUserCreateErpWorkspace(supabase, user.id);
      canCreateErp = eligibility.allowed;
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppNav active="onboarding" canCreateErp={canCreateErp} />
      <main
        id="main-content"
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:px-8"
      >
        {!canCreateErp ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
            <h1 className="text-xl font-semibold text-foreground">
              Employee account cannot create a new ERP
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account is assigned to an employer workspace. Only business owners or new standalone accounts can generate an ERP workspace.
            </p>
            <Button asChild className="mt-6 rounded-full">
              <Link href="/dashboard">Back to Workspaces</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-8 max-w-2xl">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
                Generate your custom ERP workspace
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Describe your business operations, upload your logo and optional CSV
                records, and preview your validated ERP before launching your
                14-day free trial.
              </p>
            </div>
            <OnboardingWizard
              supabaseConfigured={configured}
              isAuthenticated={Boolean(user)}
            />
          </>
        )}
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col bg-background">
          <div className="h-16 border-b border-border bg-background" />
          <div className="mx-auto w-full max-w-6xl p-8">
            <div className="h-96 animate-pulse rounded-2xl border border-border bg-muted" />
          </div>
        </div>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}
