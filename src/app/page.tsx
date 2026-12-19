import { BlueprintAssembler } from "@/components/landing/blueprint-assembler";
import { CraftedForRotator } from "@/components/landing/crafted-for-rotator";
import { HeroCta } from "@/components/landing/hero-cta";
import { ModulesSection } from "@/components/landing/modules-section";
import { PipelineSection } from "@/components/landing/pipeline-section";
import { ArchitectureSection } from "@/components/landing/architecture-section";
import { PricingSection } from "@/components/landing/pricing-section";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />

      <main id="main-content" className="flex-1">
        {/* Centered Editorial Hero + Wide Visual Showcase */}
        <section className="pt-10 pb-16 sm:pt-14 sm:pb-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm text-muted-foreground">
                <span>PEGIERP is crafted for </span>
                <CraftedForRotator />
              </p>

              <h1 className="mt-4 text-4xl font-medium tracking-[-0.03em] leading-[1.08] text-foreground sm:text-5xl lg:text-[56px]">
                Describe your business, receive a bespoke ERP
              </h1>

              <p className="mx-auto mt-4 max-w-[54ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
                Our AI translates your operational vision into an intelligent,
                private command center for inventory, finance, teams, and
                automated workflows.
              </p>

              <HeroCta />
            </div>

            <BlueprintAssembler />
          </div>
        </section>

        <ModulesSection />
        <PipelineSection />
        <ArchitectureSection />
        <PricingSection />
      </main>

      <Footer />
    </div>
  );
}
