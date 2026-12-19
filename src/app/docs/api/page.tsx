import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { ApiDocsPortal } from "@/components/developers/api-docs-portal";

export const metadata: Metadata = {
  title: "API v1 Reference — PEGIERP Docs",
  description:
    "Complete verified reference for PEGIERP GET /api/v1/workspace endpoints, Bearer scopes, payloads, error codes, and HMAC-SHA256 webhooks.",
};

export default function ApiReferenceDocsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1">
        <ApiDocsPortal mode="reference" />
      </main>
      <Footer />
    </div>
  );
}
