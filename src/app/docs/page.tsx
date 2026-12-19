import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { DocsExplorer } from "@/components/docs/docs-explorer";

export const metadata: Metadata = {
  title: "Documentation Guide — PEGIERP",
  description:
    "Step-by-step documentation for creating workspaces, managing inventory and godowns, issuing classic PDF invoices via Email & WhatsApp, and refining workflows with AI.",
};

export default function DocsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-16 md:py-24">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              Documentation Guide
            </span>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Run every module with confidence
            </h1>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              Search step-by-step walkthroughs covering onboarding, multi-godown stock tracking, GST invoicing with PDF &amp; WhatsApp delivery, and live AI customization.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/developers"
              className="rounded-full border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
            >
              Developer Portal
            </Link>
            <Link
              href="/docs/api"
              className="rounded-full bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#3c4043]"
            >
              API Reference
            </Link>
          </div>
        </div>

        <DocsExplorer />
      </main>
      <Footer />
    </div>
  );
}
