"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, UtensilsCrossed } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface SignupFormProps {
  supabaseConfigured: boolean;
}

export function SignupForm({ supabaseConfigured }: SignupFormProps) {
  const router = useRouter();
  const [businessTrack, setBusinessTrack] = useState<"restaurant" | "general">("general");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [alreadyRegisteredEmail, setAlreadyRegisteredEmail] = useState<string | null>(null);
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
    setResendNotice(
      "Request sent. If this email is unverified, check your inbox and Spam/Promotions folder. If it is already confirmed, sign in directly."
    );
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
    const nextPath = `/onboarding?track=${businessTrack}`;
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${origin}/auth/callback`,
        data: {
          full_name: fullName.trim(),
          business_track: businessTrack,
        },
      },
    });
    setLoading(false);

    if (signUpError) {
      setError(signUpError.message);
      return;
    }

    // Supabase returns HTTP 200 with empty `identities` (and sends NO email)
    // when an account with this email already exists.
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      setAlreadyRegisteredEmail(email.trim());
      return;
    }

    if (data.session) {
      router.push(nextPath);
      router.refresh();
      return;
    }

    setSubmittedEmail(email.trim());
  }

  function handleEditEmail() {
    setSubmittedEmail(null);
    setAlreadyRegisteredEmail(null);
    setResendNotice(null);
    setError(null);
  }

  if (alreadyRegisteredEmail) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground">
          An account for{" "}
          <span className="font-mono font-medium break-all">
            {alreadyRegisteredEmail}
          </span>{" "}
          already exists — so no new signup email was sent. Sign in directly or
          reset your password.
        </div>
        <div className="flex flex-col gap-2">
          <Button className="w-full" asChild>
            <Link href="/login">Sign in to existing account</Link>
          </Button>
          <Button variant="outline" className="w-full" asChild>
            <Link href="/forgot-password">Forgot password?</Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={handleEditEmail}
            className="w-full"
          >
            Use a different email
          </Button>
        </div>
      </div>
    );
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
        <Label>What are you setting up?</Label>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setBusinessTrack("restaurant")}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors",
              businessTrack === "restaurant"
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            )}
          >
            <UtensilsCrossed className="h-4 w-4" />
            <span className="text-xs font-semibold leading-tight">
              Café / Restaurant
            </span>
            <span
              className={cn(
                "text-[10px] leading-snug",
                businessTrack === "restaurant"
                  ? "text-background/75"
                  : "text-muted-foreground"
              )}
            >
              Tables, QR menu, KDS &amp; billing
            </span>
          </button>

          <button
            type="button"
            onClick={() => setBusinessTrack("general")}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors",
              businessTrack === "general"
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            )}
          >
            <Building2 className="h-4 w-4" />
            <span className="text-xs font-semibold leading-tight">
              Other Business
            </span>
            <span
              className={cn(
                "text-[10px] leading-snug",
                businessTrack === "general"
                  ? "text-background/75"
                  : "text-muted-foreground"
              )}
            >
              Retail, factory, services ERP
            </span>
          </button>
        </div>
      </div>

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
