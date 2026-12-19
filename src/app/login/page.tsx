import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { hasSupabaseConfig } from "@/lib/env";
import { getCurrentAuthUser, getSafeRedirectPath } from "@/lib/auth/session";

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const nextPath = getSafeRedirectPath(params.next, "/dashboard");

  if (!params.error) {
    const { user } = await getCurrentAuthUser();
    if (user) {
      redirect(nextPath);
    }
  }

  return (
    <LoginForm
      supabaseConfigured={hasSupabaseConfig()}
      nextPath={nextPath}
      initialError={params.error}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  return (
    <AuthShell
      title="Sign in to PEGIERP"
      subtitle="Access your generated ERP workspaces and team settings."
      footer={
        <>
          New to PEGIERP?{" "}
          <Link
            href="/signup"
            className="font-medium text-foreground underline underline-offset-4"
          >
            Start a 14-day free trial
          </Link>
        </>
      }
    >
      <Suspense
        fallback={
          <div className="h-56 animate-pulse rounded-lg bg-muted" />
        }
      >
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
