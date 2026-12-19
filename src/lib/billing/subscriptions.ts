import {
  PLAN_QUOTAS,
  getPlanQuota,
  type PlanTier,
} from "./plan-limits.ts";
import { fromMinorUnits, toMinorUnits } from "../erp/money.ts";

export type BillingCycle = "monthly" | "annual";

export interface BillingProviderStatus {
  configured: boolean;
  activeProvider: "razorpay" | "stripe" | "none";
  modeLabel: string;
}

export function inspectBillingProviderEnv(
  env: Record<string, string | undefined> = process.env
): BillingProviderStatus {
  const hasRazorpay = Boolean(
    env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim()
  );
  if (hasRazorpay) {
    return {
      configured: true,
      activeProvider: "razorpay",
      modeLabel: "Razorpay Checkout Configured",
    };
  }
  const hasStripe = Boolean(env.STRIPE_SECRET_KEY?.trim());
  if (hasStripe) {
    return {
      configured: true,
      activeProvider: "stripe",
      modeLabel: "Stripe Billing Configured",
    };
  }
  return {
    configured: false,
    activeProvider: "none",
    modeLabel: "Gateway Credentials Not Configured (Invoice Request Mode)",
  };
}

/**
 * Computes subscription charge in integer paise (minor units).
 * Annual billing charges 10 months for a 12-month term (2 months free).
 */
export function calculatePlanChargeMinor(
  tier: PlanTier,
  cycle: BillingCycle
): {
  amountMinor: number;
  amountMajor: number;
  requiresCustomQuote: boolean;
} {
  const spec = PLAN_QUOTAS[tier];
  if (spec.monthlyPriceInr === null) {
    return {
      amountMinor: 0,
      amountMajor: 0,
      requiresCustomQuote: true,
    };
  }
  const monthlyMinor = toMinorUnits(spec.monthlyPriceInr);
  const amountMinor = cycle === "annual" ? monthlyMinor * 10 : monthlyMinor;
  return {
    amountMinor,
    amountMajor: fromMinorUnits(amountMinor),
    requiresCustomQuote: false,
  };
}

export interface UsageMeterItem {
  key: "employees" | "aiOps" | "warehouses" | "customEntities";
  label: string;
  used: number;
  limit: number;
  percent: number;
  nearLimit: boolean;
  exceeded: boolean;
}

export function computeUsageMetering(
  planTier: string | null | undefined,
  counts: {
    employees: number;
    monthlyAiOps: number;
    warehouses: number;
    customEntities: number;
  }
): UsageMeterItem[] {
  const quota = getPlanQuota(planTier);

  const items: Array<{
    key: UsageMeterItem["key"];
    label: string;
    used: number;
    limit: number;
  }> = [
    {
      key: "employees",
      label: "Active Employee Seats",
      used: counts.employees,
      limit: quota.maxEmployees,
    },
    {
      key: "aiOps",
      label: "Monthly AI Operations",
      used: counts.monthlyAiOps,
      limit: quota.maxMonthlyAiOps,
    },
    {
      key: "warehouses",
      label: "Warehouses & Branches",
      used: counts.warehouses,
      limit: quota.maxWarehouses,
    },
    {
      key: "customEntities",
      label: "Custom Entities",
      used: counts.customEntities,
      limit: quota.maxCustomEntities,
    },
  ];

  return items.map((item) => {
    const safeLimit = Math.max(1, item.limit);
    const percent = Math.min(100, Math.round((item.used / safeLimit) * 100));
    return {
      ...item,
      percent,
      nearLimit: percent >= 80 && item.used < item.limit,
      exceeded: item.used >= item.limit,
    };
  });
}
