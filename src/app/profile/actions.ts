"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const ProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required.").max(120),
  phone: z.string().trim().max(40).optional().default(""),
  jobTitle: z.string().trim().max(80).optional().default(""),
});

export interface ProfileActionState {
  status: "idle" | "saved" | "error";
  message: string | null;
}

export async function updateProfileAction(
  _prevState: ProfileActionState,
  formData: FormData
): Promise<ProfileActionState> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: "error",
      message: "Supabase is not configured in .env.local.",
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login?next=/profile");
  }

  const parsed = ProfileUpdateSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
    jobTitle: formData.get("jobTitle"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Invalid profile data.",
    };
  }

  const { error: upsertError } = await supabase.from("profiles").upsert({
    id: user.id,
    email: user.email ?? null,
    full_name: parsed.data.fullName,
    phone: parsed.data.phone,
    job_title: parsed.data.jobTitle,
  });

  if (upsertError) {
    return {
      status: "error",
      message: upsertError.message,
    };
  }

  revalidatePath("/profile");
  return {
    status: "saved",
    message: "Profile updated.",
  };
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect("/login");
}
