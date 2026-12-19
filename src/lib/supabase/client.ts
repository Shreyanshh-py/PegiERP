"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicEnv, hasSupabaseConfig } from "@/lib/env";

export function createSupabaseBrowserClient() {
  if (!hasSupabaseConfig()) {
    return null;
  }

  const { url, anonKey } = getSupabasePublicEnv();
  return createBrowserClient(url, anonKey);
}
