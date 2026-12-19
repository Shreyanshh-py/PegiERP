import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { ApiDocsPortal } from "@/components/developers/api-docs-portal";

export const metadata: Metadata = {
  title: "Developers Portal — PEGIERP API",
  description:
    "Developer documentation, authentication guide, webhook verification, integration guides, and interactive explorer for the PEGIERP v1 REST API.",
};

export default function DevelopersPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1">
        <ApiDocsPortal mode="portal" />
      </main>
      <Footer />
    </div>
  );
}
