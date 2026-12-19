import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center"
      >
        <p className="font-mono text-xs font-medium text-muted-foreground">
          404
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.02em] text-foreground">
          Page not found
        </h1>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          The workspace or page you requested does not exist or has moved.
        </p>
        <Button className="mt-6" asChild>
          <Link href="/">Return to homepage</Link>
        </Button>
      </main>
    </div>
  );
}
