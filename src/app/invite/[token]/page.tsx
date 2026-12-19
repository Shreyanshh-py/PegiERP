import { Suspense } from "react";
import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { AcceptInvitationCard } from "@/components/iam/accept-invitation-card";

export const metadata: Metadata = {
  title: "Accept Workspace Invitation — PEGIERP",
  description: "Verify and accept your PEGIERP workspace invitation securely.",
};

async function InviteLoader({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <AcceptInvitationCard token={token} />;
}

export default function InviteTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-16">
        <div className="w-full">
          <Suspense
            fallback={
              <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
                Loading invitation...
              </div>
            }
          >
            <InviteLoader params={params} />
          </Suspense>
        </div>
      </main>
      <Footer />
    </div>
  );
}
