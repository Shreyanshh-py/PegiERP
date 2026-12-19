export type PlanTier =
  | "trial"
  | "starter"
  | "professional"
  | "business"
  | "enterprise";

export interface PlanQuotaSpec {
  tier: PlanTier;
  label: string;
  monthlyPriceInr: number | null;
  maxEmployees: number;
  maxMonthlyAiOps: number;
  maxWarehouses: number;
  maxCustomEntities: number;
}

export const PLAN_QUOTAS: Record<PlanTier, PlanQuotaSpec> = {
  trial: {
    tier: "trial",
    label: "14-Day Free Trial",
    monthlyPriceInr: 0,
    maxEmployees: 5,
    maxMonthlyAiOps: 30,
    maxWarehouses: 2,
    maxCustomEntities: 3,
  },
  starter: {
    tier: "starter",
    label: "Starter",
    monthlyPriceInr: 999,
    maxEmployees: 5,
    maxMonthlyAiOps: 30,
    maxWarehouses: 2,
    maxCustomEntities: 2,
  },
  professional: {
    tier: "professional",
    label: "Professional",
    monthlyPriceInr: 2999,
    maxEmployees: 25,
    maxMonthlyAiOps: 150,
    maxWarehouses: 10,
    maxCustomEntities: 8,
  },
  business: {
    tier: "business",
    label: "Business",
    monthlyPriceInr: 5999,
    maxEmployees: 100,
    maxMonthlyAiOps: 500,
    maxWarehouses: 50,
    maxCustomEntities: 25,
  },
  enterprise: {
    tier: "enterprise",
    label: "Enterprise",
    monthlyPriceInr: null,
    maxEmployees: 10000,
    maxMonthlyAiOps: 10000,
    maxWarehouses: 1000,
    maxCustomEntities: 200,
  },
};

export function getPlanQuota(rawTier: string | null | undefined): PlanQuotaSpec {
  const key = (rawTier ?? "trial").toLowerCase() as PlanTier;
  return PLAN_QUOTAS[key] ?? PLAN_QUOTAS.trial;
}

export function isTrialExpired(
  planTier: string | null | undefined,
  trialEndsAt: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if ((planTier ?? "trial").toLowerCase() !== "trial") return false;
  if (!trialEndsAt) return false;
  const endMs = new Date(trialEndsAt).getTime();
  return Number.isFinite(endMs) && nowMs > endMs;
}

export function checkSeatQuota(
  planTier: string | null | undefined,
  currentEmployeeCount: number
): { allowed: boolean; maxEmployees: number; message?: string } {
  const quota = getPlanQuota(planTier);
  if (currentEmployeeCount >= quota.maxEmployees) {
    return {
      allowed: false,
      maxEmployees: quota.maxEmployees,
      message: `${quota.label} supports up to ${quota.maxEmployees} employee seats. Upgrade your plan to add more staff.`,
    };
  }
  return { allowed: true, maxEmployees: quota.maxEmployees };
}

export function checkAiQuota(
  planTier: string | null | undefined,
  monthlyAiCount: number
): { allowed: boolean; maxMonthlyAiOps: number; message?: string } {
  const quota = getPlanQuota(planTier);
  if (monthlyAiCount >= quota.maxMonthlyAiOps) {
    return {
      allowed: false,
      maxMonthlyAiOps: quota.maxMonthlyAiOps,
      message: `${quota.label} monthly AI customization quota (${quota.maxMonthlyAiOps}) reached. Upgrade your plan to continue.`,
    };
  }
  return { allowed: true, maxMonthlyAiOps: quota.maxMonthlyAiOps };
}
