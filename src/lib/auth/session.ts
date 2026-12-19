import "server-only";

import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/env";
export { getSafeRedirectPath } from "@/lib/auth/redirect";

export interface AuthenticatedProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  jobTitle: string;
  avatarUrl: string | null;
}

export const getCurrentAuthUser = cache(
  async (): Promise<{
    configured: boolean;
    user: AuthenticatedProfile | null;
  }> => {
    if (!hasSupabaseConfig()) {
      return { configured: false, user: null };
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return { configured: false, user: null };
    }

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return { configured: true, user: null };
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name, phone, job_title, avatar_url")
      .eq("id", user.id)
      .maybeSingle();

    return {
      configured: true,
      user: {
        id: user.id,
        email: user.email ?? "",
        fullName:
          profile?.full_name ??
          (typeof user.user_metadata?.full_name === "string"
            ? user.user_metadata.full_name
            : ""),
        phone: profile?.phone ?? "",
        jobTitle: profile?.job_title ?? "",
        avatarUrl: profile?.avatar_url ?? null,
      },
    };
  }
);
