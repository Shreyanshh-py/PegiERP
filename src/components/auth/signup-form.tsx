"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface SignupFormProps {
  supabaseConfigured: boolean;
}

export function SignupForm({ supabaseConfigured }: SignupFormProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  async function handleResend() {
    if (!submittedEmail) return;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    setResending(true);
    setResendNotice(null);
    const { error: resendErr } = await supabase.auth.resend({
      type: "signup",
      email: submittedEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setResending(false);
    if (resendErr) {
      setResendNotice(resendErr.message);
      return;
    }
    setResendNotice("Verification email re-sent.");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!supabaseConfigured) {
      setError(
        "Authentication service is running in local preview mode. Use onboarding to preview your bespoke ERP."
      );
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError("Authentication client is unavailable.");
      return;
    }

    setLoading(true);
    const origin = window.location.origin;
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${origin}/auth/callback`,
        data: {
          full_name: fullName.trim(),
        },
      },
    });
    setLoading(false);

    if (signUpError) {
      setError(signUpError.message);
      return;
    }

    if (data.session) {
      router.push("/onboarding");
      router.refresh();
      return;
    }

    setSubmittedEmail(email.trim());
  }

  function handleEditEmail() {
    setSubmittedEmail(null);
    setResendNotice(null);
    setError(null);
  }

  if (submittedEmail) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-muted p-4 text-sm text-foreground">
          PEGIERP verification link sent to{" "}
          <span className="font-mono font-medium break-all">{submittedEmail}</span>. Open
          the link in your inbox to continue to business onboarding.
        </div>
        {resendNotice ? (
          <p className="text-xs text-muted-foreground">{resendNotice}</p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={resending}
            onClick={handleResend}
            className="w-full"
          >
            {resending ? "Sending..." : "Resend verification email"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={handleEditEmail}
            className="w-full"
          >
            Edit email address
          </Button>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="ghost" className="w-full" asChild>
              <Link href="/">Cancel</Link>
            </Button>
            <Button variant="ghost" className="w-full" asChild>
              <Link href="/login">Sign in instead</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!supabaseConfigured ? (
        <div className="rounded-lg border border-border bg-muted px-3.5 py-2.5 text-xs text-muted-foreground">
          Running in local preview mode. You can still{" "}
          <Link
            href="/onboarding"
            className="font-medium text-foreground underline underline-offset-4"
          >
            launch onboarding in preview mode
          </Link>
          .
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="signup-name">Full name</Label>
        <Input
          id="signup-name"
          name="fullName"
          type="text"
          autoComplete="name"
          required
          placeholder="Ananya Deshmukh"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-email">Work email</Label>
        <Input
          id="signup-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="ananya@urbanthreads.in"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-password">Password</Label>
        <Input
          id="signup-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="Minimum 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <Button type="submit" disabled={loading} className="w-full">
        {loading ? "Creating account..." : "Create free trial account"}
      </Button>
    </form>
  );
}
