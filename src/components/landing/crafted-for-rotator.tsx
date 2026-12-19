"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const USE_CASES = [
  "Modern Enterprises",
  "Apparel Manufacturers",
  "Retail Showrooms",
  "Wholesale Distributors",
  "Service Agencies",
  "D2C Brands",
];

export function CraftedForRotator() {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;

    let switchTimer: number | undefined;
    const interval = window.setInterval(() => {
      setVisible(false);
      switchTimer = window.setTimeout(() => {
        setIndex((i) => (i + 1) % USE_CASES.length);
        setVisible(true);
      }, 240);
    }, 2600);

    return () => {
      window.clearInterval(interval);
      if (switchTimer !== undefined) window.clearTimeout(switchTimer);
    };
  }, []);

  return (
    <span
      className={cn(
        "inline-block font-mono text-foreground transition-all duration-300 ease-out",
        visible ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0"
      )}
    >
      {USE_CASES[index]}
    </span>
  );
}
