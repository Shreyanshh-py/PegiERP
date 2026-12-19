"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LoginFormProps {
  supabaseConfigured: boolean;
  nextPath: string;
  initialError?: string;
}

export function LoginForm({
  supabaseConfigured,
  nextPath,
  initialError,
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const showResendOption =
    Boolean(error?.toLowerCase().includes("confirm")) ||
    Boolean(error?.toLowerCase().includes("verification")) ||
    Boolean(error?.toLowerCase().includes("expired"));

  async function handleResendConfirmation() {
    setNotice(null);
    if (!email.trim()) {
      setError("Enter your work email above first, then click resend.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    setResending(true);
    const { error: resendError } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setResending(false);

    if (resendError) {
      setError(resendError.message);
      return;
    }

    setError(null);
    setNotice(`Sent a fresh PEGIERP verification email to ${email.trim()}.`);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!supabaseConfigured) {
      setError(
        "Authentication service is running in local preview mode. You can still test the interactive ERP designer in onboarding."
      );
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Authentication client is unavailable.");
      return;
    }

    setLoading(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);

    if (signInError) {
      setError(signInError.message);
      return;
    }

    router.push(nextPath);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!supabaseConfigured ? (
        <div className="rounded-lg border border-border bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
          Running in local preview mode. You can{" "}
          <Link
            href="/onboarding"
            className="font-medium text-foreground underline underline-offset-4"
          >
            explore the AI ERP designer
          </Link>
          .
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
        >
          <p>{error}</p>
          {showResendOption ? (
            <button
              type="button"
              disabled={resending}
              onClick={handleResendConfirmation}
              className="font-semibold underline underline-offset-4 cursor-pointer disabled:opacity-50"
            >
              {resending
                ? "Sending verification email..."
                : "Resend verification email"}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="login-email">Work email</Label>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="founder@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="login-password">Password</Label>
          <Link
            href="/forgot-password"
            className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4"
          >
            Forgot password?
          </Link>
        </div>
        <Input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          placeholder="Enter your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <Button type="submit" disabled={loading} className="w-full">
        {loading ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}
