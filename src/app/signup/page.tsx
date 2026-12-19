import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignupForm } from "@/components/auth/signup-form";
import { hasSupabaseConfig } from "@/lib/env";
import { getCurrentAuthUser } from "@/lib/auth/session";

async function SignupContent() {
  await connection();
  const { user } = await getCurrentAuthUser();
  if (user) {
    redirect("/onboarding");
  }

  return <SignupForm supabaseConfigured={hasSupabaseConfig()} />;
}

export default function SignupPage() {
  return (
    <AuthShell
      title="Start your 14-day free trial"
      subtitle="Create your owner account to describe your business and preview your ERP."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-foreground underline underline-offset-4"
          >
            Sign in
          </Link>
        </>
      }
    >
      <Suspense
        fallback={
          <div className="h-56 animate-pulse rounded-lg bg-muted" />
        }
      >
        <SignupContent />
      </Suspense>
    </AuthShell>
  );
}
