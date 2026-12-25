import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AppNav } from "@/components/layout/app-nav";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { Button } from "@/components/ui/button";
import { getCurrentAuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { canUserCreateErpWorkspace } from "@/lib/iam/workspace-creation";

async function OnboardingContent({
  searchParams,
}: {
  searchParams: Promise<{ track?: string }>;
}) {
  await connection();
  const [{ configured, user }, resolvedParams] = await Promise.all([
    getCurrentAuthUser(),
    searchParams,
  ]);

  let canCreateErp = true;
  let metaTrack: "restaurant" | "general" | null = null;
  if (configured && user) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const [eligibility, authData] = await Promise.all([
        canUserCreateErpWorkspace(supabase, user.id),
        supabase.auth.getUser(),
      ]);
      canCreateErp = eligibility.allowed;
      const rawTrack = authData.data.user?.user_metadata?.business_track;
      if (rawTrack === "restaurant" || rawTrack === "general") {
        metaTrack = rawTrack;
      }
    }
  }

  const queryTrack =
    resolvedParams.track === "restaurant" || resolvedParams.track === "general"
      ? resolvedParams.track
      : null;
  const initialTrack = queryTrack ?? metaTrack ?? undefined;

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
                Choose your workspace &amp; start your free trial
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Pick the dedicated Café / Restaurant Suite or a custom Business ERP
                tailored for retail, manufacturing, wholesale, or services.
              </p>
            </div>
            <OnboardingWizard
              supabaseConfigured={configured}
              isAuthenticated={Boolean(user)}
              initialTrack={initialTrack}
            />
          </>
        )}
      </main>
    </div>
  );
}

export default function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ track?: string }>;
}) {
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
      <OnboardingContent searchParams={searchParams} />
    </Suspense>
  );
}
