import Link from "next/link";
import { ArrowLeft, Wrench } from "lucide-react";
import { Navbar } from "@/components/layout/navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface PhasePlaceholderProps {
  phase: string;
  title: string;
  description: string;
  plannedItems: string[];
}

export function PhasePlaceholder({
  phase,
  title,
  description,
  plannedItems,
}: PhasePlaceholderProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main
        id="main-content"
        className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-16"
      >
        <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 sm:p-8">
          <Badge variant="secondary">
            <Wrench className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            {phase}
          </Badge>

          <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>

          <ul className="mt-6 space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-xs text-foreground">
            {plannedItems.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex items-center gap-3">
            <Button variant="outline" asChild>
              <Link href="/">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to overview
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
