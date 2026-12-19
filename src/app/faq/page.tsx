import type { Metadata } from "next";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { FaqAccordion } from "@/components/landing/faq-accordion";

export const metadata: Metadata = {
  title: "Frequently Asked Questions — PEGIERP",
  description:
    "Answers about PEGIERP free trials, AI workspace tailoring, Indian GST & WhatsApp invoicing, role access, and enterprise security.",
};

export default function FaqPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-16 md:py-24">
        <div className="mb-12 max-w-2xl">
          <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Support & Answers
          </span>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Frequently asked questions
          </h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            Everything you need to know about launching, customizing, and running your company workspace on PEGIERP.
          </p>
        </div>

        <FaqAccordion />
      </main>
      <Footer />
    </div>
  );
}
