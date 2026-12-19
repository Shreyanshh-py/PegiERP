import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
} from "@/lib/tenant/context";
import {
  hasModulePermission,
  validateCustomFieldValues,
} from "@/lib/tenant/permissions";
import { emitWorkflowEvent } from "@/lib/erp/workflow-engine";
import { checkSeatQuota } from "@/lib/billing/plan-limits";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  calculatePercentageMinor,
  toMinorUnits,
} from "@/lib/erp/money";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "employees", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const {
    supabase,
    tenant,
    config,
    roleKey,
    iamPermissions,
    hasIamRoleRow,
    departmentScope,
  } = auth.context;
  const canViewDirectory = hasContextPermission(
    auth.context,
    "employees.records.read",
    "employees",
    "read"
  );
  const canViewPayroll =
    roleKey === "owner" ||
    (hasIamRoleRow
      ? iamPermissions.includes("*") ||
        iamPermissions.includes("employees.payroll.read")
      : hasModulePermission(config, roleKey, "employees", "approve"));

  let empQuery = supabase
    .from("employees")
    .select(
      "id, employee_code, full_name, email, phone, department, job_role, designation, shift_name, rbac_role_key, status, joined_at, custom_fields, created_at"
    )
    .eq("tenant_id", tenant.id);

  // Regular employees without directory permission see only their own linked record
  if (!canViewDirectory) {
    empQuery = empQuery.eq("user_id", auth.context.user.id);
  } else if (roleKey !== "owner" && !canViewPayroll && departmentScope) {
    empQuery = empQuery.ilike("department", departmentScope);
  }

  const empRes = await empQuery.order("created_at", { ascending: false });
  if (empRes.error) return jsonError(empRes.error.message, 500);

  const shouldScopeRecords =
    !canViewDirectory || (roleKey !== "owner" && !canViewPayroll && Boolean(departmentScope));
  const scopedEmpIds = (empRes.data ?? []).map((e) => e.id);

  const [attRes, leavesRes, claimsRes, payrollRes, payslipsRes] =
    await Promise.all([
      shouldScopeRecords && scopedEmpIds.length === 0
        ? Promise.resolve({ data: [] })
        : (() => {
            let q = supabase
              .from("employee_attendance")
              .select("id, employee_id, work_date, status, notes, created_at")
              .eq("tenant_id", tenant.id);
            if (shouldScopeRecords) q = q.in("employee_id", scopedEmpIds);
            return q.order("work_date", { ascending: false }).limit(30);
          })(),
      shouldScopeRecords && scopedEmpIds.length === 0
        ? Promise.resolve({ data: [] })
        : (() => {
            let q = supabase
              .from("leave_requests")
              .select("*")
              .eq("tenant_id", tenant.id);
            if (shouldScopeRecords) q = q.in("employee_id", scopedEmpIds);
            return q.order("created_at", { ascending: false }).limit(40);
          })(),
      shouldScopeRecords && scopedEmpIds.length === 0
        ? Promise.resolve({ data: [] })
        : (() => {
            let q = supabase
              .from("hr_expense_claims")
              .select("*")
              .eq("tenant_id", tenant.id);
            if (shouldScopeRecords) q = q.in("employee_id", scopedEmpIds);
            return q.order("created_at", { ascending: false }).limit(40);
          })(),
      canViewPayroll
        ? supabase
            .from("payroll_runs")
            .select("*")
            .eq("tenant_id", tenant.id)
            .order("pay_date", { ascending: false })
            .limit(24)
        : Promise.resolve({ data: [] }),
      canViewPayroll
        ? supabase
            .from("payslips")
            .select("*")
            .eq("tenant_id", tenant.id)
            .order("created_at", { ascending: false })
            .limit(80)
        : Promise.resolve({ data: [] }),
    ]);

  // Only reveal base_salary_minor to payroll approvers / owners
  let salaryMap = new Map<string, number>();
  if (canViewPayroll) {
    const { data: salRows } = await supabase
      .from("employees")
      .select("id, base_salary_minor")
      .eq("tenant_id", tenant.id);
    salaryMap = new Map(
      (salRows ?? []).map((s) => [s.id, Number(s.base_salary_minor ?? 0)])
    );
  }

  const employees = (empRes.data ?? []).map((e) => ({
    ...e,
    ...(canViewPayroll
      ? { base_salary_minor: salaryMap.get(e.id) ?? 0 }
      : {}),
  }));

  return NextResponse.json({
    employees,
    attendance: attRes.data ?? [],
    leaveRequests: leavesRes.data ?? [],
    expenseClaims: claimsRes.data ?? [],
    payrollRuns: payrollRes.data ?? [],
    payslips: payslipsRes.data ?? [],
  });
}

const CreateEmployeeSchema = z.object({
  action: z.literal("create_employee").optional(),
  employeeCode: z.string().trim().max(40).optional(),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().max(140).default(""),
  phone: z.string().trim().max(40).default(""),
  department: z.string().trim().max(80).default("Operations"),
  jobRole: z.string().trim().max(80).default("Staff"),
  designation: z.string().trim().max(80).default(""),
  shiftName: z.string().trim().max(60).default("General"),
  baseSalary: z.coerce.number().min(0).optional().default(0),
  rbacRoleKey: z.string().trim().max(40).default("staff"),
  customFields: z.record(z.string(), z.unknown()).optional(),
});

const RecordAttendanceSchema = z.object({
  action: z.literal("record_attendance"),
  employeeId: z.string().uuid(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["present", "absent", "leave", "remote"]),
  notes: z.string().trim().max(240).default(""),
});

const SubmitLeaveSchema = z.object({
  action: z.literal("submit_leave"),
  employeeId: z.string().uuid(),
  leaveType: z.enum(["casual", "sick", "earned", "unpaid"]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.coerce.number().int().min(1).max(365),
  reason: z.string().trim().min(2).max(300),
});

const DecideLeaveSchema = z.object({
  action: z.literal("decide_leave"),
  leaveId: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
});

const SubmitClaimSchema = z.object({
  action: z.literal("submit_expense_claim"),
  employeeId: z.string().uuid().nullable().optional(),
  employeeName: z.string().trim().min(1).max(120),
  claimDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: z.string().trim().min(1).max(60).default("Travel"),
  amount: z.coerce.number().positive(),
  description: z.string().trim().min(2).max(300),
});

const DecideClaimSchema = z.object({
  action: z.literal("decide_expense_claim"),
  claimId: z.string().uuid(),
  decision: z.enum(["approved", "rejected", "reimbursed"]),
});

const RunPayrollSchema = z.object({
  action: z.literal("run_payroll"),
  periodLabel: z.string().trim().min(3).max(40),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deductionRatePercent: z.coerce.number().min(0).max(50).default(0),
});

const EmployeePostSchema = z.union([
  RecordAttendanceSchema,
  SubmitLeaveSchema,
  DecideLeaveSchema,
  SubmitClaimSchema,
  DecideClaimSchema,
  RunPayrollSchema,
  CreateEmployeeSchema,
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:employees:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, EmployeePostSchema);
  if (!parsed.ok) return parsed.response;

  const payload = parsed.data;
  const isSelfServiceAction =
    payload.action === "record_attendance" ||
    payload.action === "submit_leave" ||
    payload.action === "submit_expense_claim";

  const auth = await requireTenantModuleAccess(
    slug,
    "employees",
    isSelfServiceAction
      ? "read"
      : payload.action === "decide_leave" ||
          payload.action === "decide_expense_claim" ||
          payload.action === "run_payroll"
        ? "approve"
        : "write"
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant, config, user } = auth.context;

  // Enforce exact granular IAM permissions per HR action
  if (
    (payload.action === undefined || payload.action === "create_employee") &&
    !hasContextPermission(auth.context, "employees.records.create", "employees", "write")
  ) {
    return jsonError("You do not have permission to add employees.", 403);
  }
  if (
    (payload.action === "decide_leave" || payload.action === "decide_expense_claim") &&
    !hasContextPermission(auth.context, "employees.leaves.approve", "employees", "approve")
  ) {
    return jsonError("You do not have permission to approve leaves or expense claims.", 403);
  }
  if (
    payload.action === "run_payroll" &&
    !hasContextPermission(auth.context, "employees.payroll.process", "employees", "approve")
  ) {
    return jsonError("You do not have permission to process payroll runs.", 403);
  }
  let selfEmployeeId: string | null = null;
  if (isSelfServiceAction) {
    const canManageTeamAttendance = hasContextPermission(
      auth.context,
      "employees.records.update",
      "employees",
      "write"
    );
    const canLogSelf = hasContextPermission(
      auth.context,
      "employees.attendance.manage",
      "employees",
      "write"
    );
    if (!canManageTeamAttendance && !canLogSelf) {
      return jsonError("You do not have permission to record attendance or submit requests.", 403);
    }
    if (!canManageTeamAttendance) {
      const requestedId = "employeeId" in payload ? payload.employeeId ?? null : null;
      const ownQuery = supabase
        .from("employees")
        .select("id")
        .eq("tenant_id", tenant.id)
        .eq("user_id", user.id);
      const { data: ownEmp } = requestedId
        ? await ownQuery.eq("id", requestedId).maybeSingle()
        : await ownQuery.limit(1).maybeSingle();
      if (!ownEmp) {
        return jsonError("You can only record attendance, leave, or claims for your own linked employee account.", 403);
      }
      selfEmployeeId = ownEmp.id;
    }
  }

  if (payload.action === "record_attendance") {
    const { data, error } = await supabase
      .from("employee_attendance")
      .upsert(
        {
          tenant_id: tenant.id,
          employee_id: payload.employeeId,
          work_date: payload.workDate,
          status: payload.status,
          notes: payload.notes,
          created_by: user.id,
        },
        { onConflict: "tenant_id,employee_id,work_date" }
      )
      .select("*")
      .single();

    if (error) return jsonError(error.message, 400);

    if (payload.status === "leave") {
      await emitWorkflowEvent({
        supabase,
        tenantId: tenant.id,
        config,
        trigger: "employees.leave_requested",
        actorUserId: user.id,
        title: "Employee leave logged",
        message: `Leave recorded for ${payload.workDate}.`,
        severity: "info",
        metadata: { employee_id: payload.employeeId, work_date: payload.workDate },
      });
    }

    return NextResponse.json({ attendance: data }, { status: 201 });
  }

  if (payload.action === "submit_leave") {
    const { data, error } = await supabase
      .from("leave_requests")
      .insert({
        tenant_id: tenant.id,
        employee_id: payload.employeeId,
        leave_type: payload.leaveType,
        start_date: payload.startDate,
        end_date: payload.endDate,
        days: payload.days,
        reason: payload.reason,
        status: "pending",
      })
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ leaveRequest: data }, { status: 201 });
  }

  if (payload.action === "decide_leave") {
    const { data, error } = await supabase
      .from("leave_requests")
      .update({
        status: payload.decision,
        decided_by: user.id,
        decided_at: new Date().toISOString(),
      })
      .eq("id", payload.leaveId)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ leaveRequest: data });
  }

  if (payload.action === "submit_expense_claim") {
    const { data, error } = await supabase
      .from("hr_expense_claims")
      .insert({
        tenant_id: tenant.id,
        claim_number: generateDocNumber("CLM"),
        employee_id: selfEmployeeId ?? payload.employeeId ?? null,
        employee_name: payload.employeeName,
        claim_date: payload.claimDate,
        category: payload.category,
        amount_minor: toMinorUnits(payload.amount),
        description: payload.description,
        status: "submitted",
      })
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ expenseClaim: data }, { status: 201 });
  }

  if (payload.action === "decide_expense_claim") {
    const { data, error } = await supabase
      .from("hr_expense_claims")
      .update({ status: payload.decision, decided_by: user.id })
      .eq("id", payload.claimId)
      .eq("tenant_id", tenant.id)
      .select("*")
      .single();
    if (error) return jsonError(error.message, 400);
    return NextResponse.json({ expenseClaim: data });
  }

  if (payload.action === "run_payroll") {
    const { data: activeEmps, error: empErr } = await supabase
      .from("employees")
      .select("id, full_name, base_salary_minor")
      .eq("tenant_id", tenant.id)
      .eq("status", "active");

    if (empErr) return jsonError(empErr.message, 500);
    if (!activeEmps || activeEmps.length === 0) {
      return jsonError("No active employees found for payroll.", 400);
    }

    let totalGrossMinor = 0;
    let totalDedMinor = 0;
    let totalNetMinor = 0;

    const slipDrafts = activeEmps.map((emp) => {
      const basicMinor = Number(emp.base_salary_minor ?? 0);
      const dedMinor = calculatePercentageMinor(
        basicMinor,
        payload.deductionRatePercent
      );
      const netMinor = Math.max(0, basicMinor - dedMinor);
      totalGrossMinor += basicMinor;
      totalDedMinor += dedMinor;
      totalNetMinor += netMinor;
      return {
        employee_id: emp.id,
        employee_name: emp.full_name,
        basic_minor: basicMinor,
        allowances_minor: 0,
        deductions_minor: dedMinor,
        net_pay_minor: netMinor,
        deduction_breakdown: {
          configured_rate_pct: payload.deductionRatePercent,
        },
      };
    });

    const { data: run, error: runErr } = await supabase
      .from("payroll_runs")
      .insert({
        tenant_id: tenant.id,
        run_number: generateDocNumber("PAYROLL"),
        period_label: payload.periodLabel,
        pay_date: payload.payDate,
        status: "finalized",
        total_gross_minor: totalGrossMinor,
        total_deductions_minor: totalDedMinor,
        total_net_minor: totalNetMinor,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (runErr || !run) return jsonError(runErr?.message ?? "Failed to create payroll run.", 400);

    const { error: slipErr } = await supabase.from("payslips").insert(
      slipDrafts.map((s) => ({
        tenant_id: tenant.id,
        payroll_run_id: run.id,
        ...s,
      }))
    );
    if (slipErr) return jsonError(slipErr.message, 400);

    return NextResponse.json({ payrollRun: run }, { status: 201 });
  }

  const cf = validateCustomFieldValues(
    config,
    "employees",
    payload.customFields
  );
  if (!cf.valid) return jsonError(cf.errors[0], 400);

  const { count: currentSeats } = await supabase
    .from("employees")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenant.id)
    .neq("status", "inactive");

  const seatCheck = checkSeatQuota(tenant.plan_tier, currentSeats ?? 0);
  if (!seatCheck.allowed) {
    return jsonError(seatCheck.message ?? "Plan seat limit reached.", 402);
  }

  const { data, error } = await supabase
    .from("employees")
    .insert({
      tenant_id: tenant.id,
      employee_code:
        payload.employeeCode?.trim() || generateDocNumber("EMP"),
      full_name: payload.fullName,
      email: payload.email,
      phone: payload.phone,
      department: payload.department,
      job_role: payload.jobRole,
      designation: payload.designation,
      shift_name: payload.shiftName,
      base_salary_minor: toMinorUnits(payload.baseSalary ?? 0),
      rbac_role_key: payload.rbacRoleKey,
      custom_fields: cf.data,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ employee: data }, { status: 201 });
}

const UpdateEmployeeSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["active", "on_leave", "inactive"]).optional(),
  department: z.string().trim().max(80).optional(),
  jobRole: z.string().trim().max(80).optional(),
  shiftName: z.string().trim().max(60).optional(),
  baseSalary: z.coerce.number().min(0).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "employees", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (!hasContextPermission(auth.context, "employees.records.update", "employees", "write")) {
    return jsonError("You do not have permission to update employees.", 403);
  }

  const parsed = await parseJsonBody(request, UpdateEmployeeSchema);
  if (!parsed.ok) return parsed.response;

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) patch.status = parsed.data.status;
  if (parsed.data.department !== undefined)
    patch.department = parsed.data.department;
  if (parsed.data.jobRole !== undefined) patch.job_role = parsed.data.jobRole;
  if (parsed.data.shiftName !== undefined) patch.shift_name = parsed.data.shiftName;
  if (parsed.data.baseSalary !== undefined) {
    if (!hasContextPermission(auth.context, "employees.payroll.process", "employees", "approve")) {
      return jsonError("Only payroll processors or owners can modify employee salaries.", 403);
    }
    patch.base_salary_minor = toMinorUnits(parsed.data.baseSalary);
  }

  const { data, error } = await auth.context.supabase
    .from("employees")
    .update(patch)
    .eq("id", parsed.data.id)
    .eq("tenant_id", auth.context.tenant.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ employee: data });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "employees", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);
  if (!hasContextPermission(auth.context, "employees.records.update", "employees", "write")) {
    return jsonError("You do not have permission to delete employees.", 403);
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Missing employee id.", 400);

  const { data: targetEmp } = await auth.context.supabase
    .from("employees")
    .select("id, user_id")
    .eq("id", id)
    .eq("tenant_id", auth.context.tenant.id)
    .maybeSingle();

  if (targetEmp?.user_id && targetEmp.user_id === auth.context.tenant.owner_user_id) {
    return jsonError("The workspace owner's employee record cannot be deleted.", 403);
  }

  const { error } = await auth.context.supabase
    .from("employees")
    .delete()
    .eq("id", id)
    .eq("tenant_id", auth.context.tenant.id);

  if (error) return jsonError(error.message, 400);
  return NextResponse.json({ ok: true });
}
