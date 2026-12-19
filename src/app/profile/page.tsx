import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppNav } from "@/components/layout/app-nav";
import { ProfileForm } from "@/components/auth/profile-form";
import { getCurrentAuthUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { canUserCreateErpWorkspace } from "@/lib/iam/workspace-creation";
import { Button } from "@/components/ui/button";

async function ProfileContent() {
  await connection();
  const { configured, user } = await getCurrentAuthUser();

  if (!configured) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <AppNav active="profile" canCreateErp={true} />
        <main
          id="main-content"
          className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6"
        >
          <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
            <h2 className="text-base font-semibold text-foreground">
              Supabase not configured yet
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Add Supabase environment variables to manage live user profiles.
            </p>
            <div className="mt-5 flex gap-3">
              <Button asChild>
                <Link href="/onboarding">Open ERP generator</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/">Back home</Link>
              </Button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!user) {
    redirect("/login?next=/profile");
  }

  let canCreateErp = true;
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const eligibility = await canUserCreateErpWorkspace(supabase, user.id);
    canCreateErp = eligibility.allowed;
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppNav active="profile" canCreateErp={canCreateErp} />
      <main
        id="main-content"
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6"
      >
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
            Account profile
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage your account details and active session.
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
          <ProfileForm profile={user} />
        </div>
      </main>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col bg-background">
          <div className="h-16 border-b border-border bg-background" />
          <div className="mx-auto w-full max-w-2xl p-8">
            <div className="h-72 animate-pulse rounded-2xl border border-border bg-muted" />
          </div>
        </div>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}
