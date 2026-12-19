import Link from "next/link";
import { Navbar } from "@/components/layout/navbar";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main
        id="main-content"
        className="flex flex-1 items-center justify-center px-4 py-12 sm:py-16"
      >
        <div className="w-full max-w-[420px]">
          <div className="mb-6">
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">
              {title}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 sm:p-7">
            {children}
          </div>

          {footer ? (
            <div className="mt-5 text-center text-xs text-muted-foreground">
              {footer}
            </div>
          ) : null}

          <p className="mt-6 text-center text-xs text-muted-foreground">
            <Link href="/" className="hover:text-foreground underline underline-offset-4">
              Return to PEGIERP overview
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
