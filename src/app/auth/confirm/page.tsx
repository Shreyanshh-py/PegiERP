"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";

export default function AuthConfirmPage() {
  const router = useRouter();
  const [statusMessage, setStatusMessage] = useState(
    "Completing verification..."
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function resolveHashSession() {
      const hash = window.location.hash.replace(/^#/, "");
      const hashParams = new URLSearchParams(hash);
      const searchParams = new URLSearchParams(window.location.search);

      const errorDescription =
        hashParams.get("error_description") ??
        hashParams.get("error") ??
        searchParams.get("error_description") ??
        searchParams.get("error");

      if (errorDescription) {
        if (active) setErrorMessage(errorDescription);
        return;
      }

      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        if (active) {
          setErrorMessage("Supabase credentials are not configured.");
        }
        return;
      }

      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");
      const type = hashParams.get("type");

      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) {
          if (active) setErrorMessage(error.message);
          return;
        }
        const target = type === "recovery" ? "/reset-password" : "/onboarding";
        router.replace(target);
        router.refresh();
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        router.replace("/onboarding");
        router.refresh();
        return;
      }

      if (active) {
        setStatusMessage("Could not verify your session automatically.");
        setErrorMessage(
          "Your email may already be confirmed. Sign in with your work email and password below, or request a fresh verification link."
        );
      }
    }

    void resolveHashSession();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <AuthShell
      title="Verifying your account"
      subtitle={statusMessage}
    >
      {errorMessage ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            {errorMessage}
          </div>
          <Button asChild className="w-full">
            <Link href="/login">Continue to sign in</Link>
          </Button>
        </div>
      ) : (
        <div className="h-16 animate-pulse rounded-lg bg-muted" />
      )}
    </AuthShell>
  );
}
