export const STANDARD_DEPARTMENTS = [
  "Executive",
  "Human Resources",
  "Finance & Accounts",
  "Sales & CRM",
  "Operations",
  "Inventory & Warehouse",
  "Procurement",
  "Production & Manufacturing",
  "Projects & Delivery",
  "Customer Support",
  "IT & Systems",
  "Administration",
] as const;

const NOISE_DEPARTMENT_WORDS = new Set([
  "determine",
  "decide",
  "specify",
  "unknown",
  "general",
  "other",
  "misc",
  "default",
  "none",
  "na",
  "n/a",
  "tbd",
  "manage",
  "create",
  "update",
  "company",
  "business",
  "team",
  "staff",
  "department",
  "departments",
  "role",
  "roles",
]);

/**
 * Cleans AI/onboarding-extracted department names (removing junk verbs like "Determine")
 * and merges them cleanly with standardized enterprise departments.
 */
export function getCleanDepartments(configured: readonly string[] = []): string[] {
  const result = new Set<string>();

  for (const raw of configured) {
    const clean = raw.trim().replace(/\s+/g, " ");
    if (clean.length < 2 || clean.length > 48) continue;
    if (NOISE_DEPARTMENT_WORDS.has(clean.toLowerCase())) continue;
    // Reject obvious sentence fragments with too many words
    if (clean.split(" ").length > 4) continue;
    result.add(clean);
  }

  for (const dept of STANDARD_DEPARTMENTS) {
    result.add(dept);
  }

  return Array.from(result);
}

export const STANDARD_JOB_TITLES = [
  "Founder / CEO",
  "Managing Director",
  "General Manager",
  "HR Manager",
  "HR Executive",
  "Recruiter",
  "Finance Manager",
  "Senior Accountant",
  "Accountant",
  "Billing Executive",
  "Sales Manager",
  "Sales Executive",
  "Business Development Executive",
  "Inventory Manager",
  "Warehouse Supervisor",
  "Warehouse Associate",
  "Dispatch Coordinator",
  "Procurement Manager",
  "Purchase Executive",
  "Operations Manager",
  "Production Manager",
  "Production Supervisor",
  "Quality Inspector",
  "Project Manager",
  "Team Lead",
  "Software Engineer",
  "Customer Support Agent",
  "Store Manager",
  "Cashier",
  "Admin Executive",
  "Office Coordinator",
  "Intern",
] as const;
