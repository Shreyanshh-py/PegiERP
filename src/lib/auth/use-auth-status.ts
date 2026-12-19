"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface AuthStatus {
  checked: boolean;
  signedIn: boolean;
  email: string | null;
}

export function useAuthStatus(): AuthStatus {
  const [status, setStatus] = useState<AuthStatus>({
    checked: false,
    signedIn: false,
    email: null,
  });

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      const raf = window.requestAnimationFrame(() => {
        setStatus({ checked: true, signedIn: false, email: null });
      });
      return () => window.cancelAnimationFrame(raf);
    }

    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const user = data.session?.user ?? null;
      setStatus({
        checked: true,
        signedIn: Boolean(user),
        email: user?.email ?? null,
      });
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      setStatus({
        checked: true,
        signedIn: Boolean(user),
        email: user?.email ?? null,
      });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return status;
}
