import { cn } from "@/lib/utils";

interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-8 w-8 shrink-0", className)}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        className="fill-primary stroke-primary"
        strokeWidth="1.5"
      />
      <rect x="7" y="7" width="8" height="8" rx="1.5" fill="white" />
      <rect
        x="17"
        y="7"
        width="8"
        height="8"
        rx="1.5"
        fill="white"
        fillOpacity="0.45"
      />
      <rect
        x="7"
        y="17"
        width="8"
        height="8"
        rx="1.5"
        fill="white"
        fillOpacity="0.45"
      />
      <rect x="17" y="17" width="8" height="8" rx="1.5" fill="#10B981" />
    </svg>
  );
}
