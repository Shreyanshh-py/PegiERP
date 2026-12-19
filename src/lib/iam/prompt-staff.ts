export interface ExtractedStaffMember {
  fullName: string;
  email: string;
  roleKey: string;
  department: string;
  jobRole: string;
}

const IGNORED_NAMES = new Set([
  "this",
  "that",
  "company",
  "business",
  "team",
  "owner",
  "we",
  "they",
  "our",
  "the",
  "and",
  "also",
  "there",
  "here",
  "who",
  "he",
  "she",
  "everyone",
  "someone",
  "people",
  "staff",
  "admin",
  "manager",
]);

function inferRoleAndDept(rawPhrase: string): {
  roleKey: string;
  department: string;
  jobRole: string;
} {
  const lower = rawPhrase.toLowerCase();

  if (/\b(hr|human\s+resources?|people|payroll|recruit)/.test(lower)) {
    return {
      roleKey: "hr_manager",
      department: "Human Resources",
      jobRole: "HR Manager",
    };
  }
  if (/\b(finance\s+manager|cfo|head\s+of\s+finance)/.test(lower)) {
    return {
      roleKey: "finance_manager",
      department: "Finance",
      jobRole: "Finance Manager",
    };
  }
  if (/\b(accountant|accounting|accounts|gst|bookkeep|billing)/.test(lower)) {
    return {
      roleKey: "accountant",
      department: "Finance",
      jobRole: "Accountant",
    };
  }
  if (/\b(sales\s+manager|head\s+of\s+sales|crm\s+lead)/.test(lower)) {
    return {
      roleKey: "sales_manager",
      department: "Sales",
      jobRole: "Sales Manager",
    };
  }
  if (/\b(sales|selling|bdm|executive|representative)/.test(lower)) {
    return {
      roleKey: "sales_executive",
      department: "Sales",
      jobRole: "Sales Executive",
    };
  }
  if (/\b(inventory\s+manager|stock\s+manager)/.test(lower)) {
    return {
      roleKey: "inventory_manager",
      department: "Inventory",
      jobRole: "Inventory Manager",
    };
  }
  if (/\b(warehouse|godown|dispatch|storekeeper|inventory|stock)/.test(lower)) {
    return {
      roleKey: "warehouse_staff",
      department: "Warehouse",
      jobRole: "Warehouse Staff",
    };
  }
  if (/\b(operations?\s+manager|ops\s+manager|production|plant|factory|manufactur)/.test(lower)) {
    return {
      roleKey: "operations_manager",
      department: "Operations",
      jobRole: "Operations Manager",
    };
  }
  if (/\b(project\s+manager|projects?|delivery\s+lead)/.test(lower)) {
    return {
      roleKey: "project_manager",
      department: "Projects",
      jobRole: "Project Manager",
    };
  }
  if (/\b(administrator|admin)\b/.test(lower)) {
    return {
      roleKey: "admin",
      department: "Administration",
      jobRole: "Administrator",
    };
  }
  if (/\b(viewer|observer|auditor|read[\s-]?only)/.test(lower)) {
    return {
      roleKey: "viewer",
      department: "General",
      jobRole: "Viewer",
    };
  }
  return {
    roleKey: "employee",
    department: "Operations",
    jobRole: "Employee",
  };
}

function cleanName(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[^A-Za-z\s.'-]/g, "")
    .trim();
}

/**
 * Extracts named team members and inferred IAM roles from plain-English descriptions.
 * Never assigns the protected 'owner' role.
 *
 * Examples:
 *  - "Ramesh manages HR and Suresh is an employee"
 *  - "Priya (priya@company.com) handles accounting, Amit looks after inventory manager role"
 */
export function extractPeopleAndRolesFromPrompt(prompt: string): ExtractedStaffMember[] {
  if (!prompt || prompt.trim().length < 5) return [];

  const clauses = prompt
    .split(/(?:\r?\n|;|,|\band\b|\bwhile\b|\bwhereas\b)/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 6);

  const pattern =
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*(?:\(([^@\s]+@[^@\s]+\.[^@\s]+)\)|<([^@\s]+@[^@\s]+\.[^@\s]+)>)?\s+(?:(?:does\s+)?manag(?:e|es|ing)|handl(?:e|es|ing)|looks?\s+after|runs?|leads?|works?\s+(?:as|in)|is(?:\s+an?|\s+the)?|will\s+be(?:\s+an?|\s+the)?|role\s*(?:is|:))\s+([A-Za-z0-9\s/-]{2,45})/i;

  const results: ExtractedStaffMember[] = [];
  const seen = new Set<string>();

  for (const clause of clauses) {
    const match = clause.match(pattern);
    if (!match) continue;

    const fullName = cleanName(match[1] ?? "");
    if (!fullName || fullName.length < 2) continue;

    const firstWord = fullName.split(" ")[0].toLowerCase();
    if (IGNORED_NAMES.has(firstWord)) continue;

    const emailCandidate = (match[2] ?? match[3] ?? "").trim().toLowerCase();
    const rolePhrase = (match[4] ?? "").trim();
    const { roleKey, department, jobRole } = inferRoleAndDept(rolePhrase);

    const dedupeKey = fullName.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      fullName,
      email: emailCandidate,
      roleKey,
      department,
      jobRole,
    });

    if (results.length >= 25) break;
  }

  return results;
}
