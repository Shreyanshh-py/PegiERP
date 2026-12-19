"use client";

import { useActionState } from "react";
import {
  signOutAction,
  updateProfileAction,
  type ProfileActionState,
} from "@/app/profile/actions";
import type { AuthenticatedProfile } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const INITIAL_STATE: ProfileActionState = {
  status: "idle",
  message: null,
};

export function ProfileForm({ profile }: { profile: AuthenticatedProfile }) {
  const [state, formAction, isPending] = useActionState(
    updateProfileAction,
    INITIAL_STATE
  );

  return (
    <div className="space-y-6">
      <form action={formAction} className="space-y-4">
        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
          >
            {state.message}
          </div>
        ) : null}

        {state.status === "saved" && state.message ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            {state.message}
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="profile-email">Email</Label>
          <Input
            id="profile-email"
            type="email"
            value={profile.email}
            disabled
            className="bg-muted"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="profile-name">Full name</Label>
          <Input
            id="profile-name"
            name="fullName"
            type="text"
            required
            defaultValue={profile.fullName}
            placeholder="Ananya Deshmukh"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="profile-title">Job role</Label>
            <Input
              id="profile-title"
              name="jobTitle"
              type="text"
              defaultValue={profile.jobTitle}
              placeholder="Founder / Operations Lead"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="profile-phone">Phone</Label>
            <Input
              id="profile-phone"
              name="phone"
              type="tel"
              defaultValue={profile.phone}
              placeholder="+91 98200 12345"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving changes..." : "Save changes"}
          </Button>
        </div>
      </form>

      <div className="border-t border-border pt-5 flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-foreground">Session</p>
          <p className="text-xs text-muted-foreground">
            Sign out of this device and revoke active cookies.
          </p>
        </div>
        <form action={signOutAction}>
          <Button type="submit" variant="outline" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}
