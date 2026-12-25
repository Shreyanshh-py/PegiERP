import { Suspense } from "react";
import type { Metadata } from "next";
import { PublicOrderClient } from "@/components/restaurant/public-order-client";

export const metadata: Metadata = {
  title: "Table Menu & Ordering",
  description: "Browse the menu and order directly from your table.",
};

async function PublicOrderLoader({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;
  return <PublicOrderClient slug={slug} token={token} />;
}

export default function PublicOrderPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6">
          <div className="w-full max-w-md space-y-4">
            <div className="h-24 animate-pulse rounded-2xl bg-neutral-200" />
            <div className="h-12 animate-pulse rounded-full bg-neutral-200" />
            <div className="h-32 animate-pulse rounded-2xl bg-neutral-200" />
            <div className="h-32 animate-pulse rounded-2xl bg-neutral-200" />
          </div>
        </div>
      }
    >
      <PublicOrderLoader params={params} />
    </Suspense>
  );
}
