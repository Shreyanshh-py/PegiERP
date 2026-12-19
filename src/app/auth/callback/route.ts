import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getSupabasePublicEnv, hasSupabaseConfig } from "@/lib/env";
import { getSafeRedirectPath } from "@/lib/auth/session";

const VALID_OTP_TYPES = new Set<string>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

function defaultRedirectForType(type: string | null): string {
  if (type === "recovery") return "/reset-password";
  if (type === "email_change") return "/profile";
  if (type === "invite" || type === "magiclink") return "/dashboard";
  return "/onboarding";
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const providerError =
    searchParams.get("error_description") ?? searchParams.get("error");
  const next = getSafeRedirectPath(
    searchParams.get("next"),
    defaultRedirectForType(type)
  );

  if (providerError) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(providerError)}`
    );
  }

  if (!hasSupabaseConfig()) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("Supabase credentials are not configured.")}`
    );
  }

  const { url, anonKey } = getSupabasePublicEnv();
  const redirectResponse = NextResponse.redirect(`${origin}${next}`);

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          redirectResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  if (tokenHash && type && VALID_OTP_TYPES.has(type)) {
    const { error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    });

    if (!error) {
      return redirectResponse;
    }

    if (type === "signup") {
      const retry = await supabase.auth.verifyOtp({
        type: "email",
        token_hash: tokenHash,
      });
      if (!retry.error) {
        return redirectResponse;
      }
    }

    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(error.message)}`
    );
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return redirectResponse;
    }

    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(
        "Your email may already be confirmed, or this link was opened in a different browser. Enter your email and password below to sign in, or resend the verification email."
      )}`
    );
  }

  // Fallback for implicit-flow #access_token hash fragments (handled client-side)
  return NextResponse.redirect(`${origin}/auth/confirm`);
}
