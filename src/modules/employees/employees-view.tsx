"use client";

import { useState } from "react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { ConfigurableCustomFields } from "@/components/erp/custom-fields-inputs";
import { ConfigurableDataTable, type ErpColumn } from "@/components/erp/erp-table";
import { DEFAULT_IAM_ROLES } from "@/lib/iam/permissions";
import {
  STANDARD_JOB_TITLES,
  getCleanDepartments,
} from "@/lib/iam/hr-catalog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface LeaveRequestRow {
  id: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days: number;
  reason: string;
  status: string;
}

interface ExpenseClaimRow {
  id: string;
  claim_number: string;
  employee_name: string;
  claim_date: string;
  category: string;
  amount_minor: number;
  description: string;
  status: string;
}

interface PayrollRunRow {
  id: string;
  run_number: string;
  period_label: string;
  pay_date: string;
  total_gross_minor: number;
  total_deductions_minor: number;
  total_net_minor: number;
}

interface EmployeeRow {
  id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  department: string;
  job_role: string;
  shift_name?: string;
  base_salary_minor?: number;
  rbac_role_key: string;
  status: string;
  joined_at: string;
  custom_fields: Record<string, unknown>;
}

interface AttendanceRow {
  id: string;
  employee_id: string;
  work_date: string;
  status: string;
  notes: string;
}

export function EmployeesView({
  slug,
  config,
  canWrite,
  canApprove = false,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
  canApprove?: boolean;
}) {
  const {
    data,
    loading,
    error,
    setError,
    reload,
  } = useErpResource<{
    employees: EmployeeRow[];
    attendance: AttendanceRow[];
    leaveRequests?: LeaveRequestRow[];
    expenseClaims?: ExpenseClaimRow[];
    payrollRuns?: PayrollRunRow[];
  }>(`/api/w/${slug}/employees`);

  const employees = data?.employees ?? [];
  const attendance = data?.attendance ?? [];
  const leaveRequests = data?.leaveRequests ?? [];
  const expenseClaims = data?.expenseClaims ?? [];
  const payrollRuns = data?.payrollRuns ?? [];
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hrTab, setHrTab] = useState<"directory" | "leaves" | "claims" | "payroll">("directory");

  // Leaves, Claims, Payroll states
  const todayIso = new Date().toISOString().slice(0, 10);
  const [leaveEmpId, setLeaveEmpId] = useState("");
  const [leaveType, setLeaveType] = useState<"casual" | "sick" | "earned" | "unpaid">("casual");
  const [leaveStart, setLeaveStart] = useState(todayIso);
  const [leaveEnd, setLeaveEnd] = useState(todayIso);
  const [leaveDays, setLeaveDays] = useState("1");
  const [leaveReason, setLeaveReason] = useState("");

  const [claimEmpName, setClaimEmpName] = useState("");
  const [claimCategory, setClaimCategory] = useState("Travel");
  const [claimAmount, setClaimAmount] = useState("");
  const [claimDesc, setClaimDesc] = useState("");

  const [payrollPeriod, setPayrollPeriod] = useState("Dec 2026");
  const [payrollDedPct, setPayrollDedPct] = useState("0");

  const departmentOptions = getCleanDepartments(config.business.departments);
  const accessRoleOptions = DEFAULT_IAM_ROLES.filter((r) => !r.isProtected).map(
    (r) => ({ key: r.key, label: r.name, description: r.description })
  );

  const defaultDepartment = departmentOptions[0] ?? "Operations";
  const defaultRoleKey = "employee";

  // Add employee form
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState(defaultDepartment);
  const [jobRole, setJobRole] = useState<string>("Sales Executive");
  const [customJobRole, setCustomJobRole] = useState("");
  const [rbacRoleKey, setRbacRoleKey] = useState(defaultRoleKey);
  const [customFields, setCustomFields] = useState<
    Record<string, string | number | boolean>
  >({});

  // Attendance form
  const [attEmployeeId, setAttEmployeeId] = useState("");
  const [attDate, setAttDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [attStatus, setAttStatus] = useState<
    "present" | "remote" | "leave" | "absent"
  >("present");
  const [attNotes, setAttNotes] = useState("");

  async function handleCreateEmployee(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    const effectiveJobRole =
      jobRole === "__custom__" ? customJobRole.trim() : jobRole;
    if (!effectiveJobRole) {
      setError("Please select or enter a valid job title.");
      setSubmitting(false);
      return;
    }
    try {
      const res = await fetch(`/api/w/${slug}/employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          department,
          jobRole: effectiveJobRole,
          designation: effectiveJobRole,
          rbacRoleKey,
          customFields,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to add employee.");
        return;
      }
      setFullName("");
      setEmail("");
      setPhone("");
      setJobRole("Sales Executive");
      setCustomJobRole("");
      setCustomFields({});
      setNotice("Employee added to directory.");
      reload();
    } catch {
      setError("Network error while adding employee.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!attEmployeeId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/employees`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record_attendance",
          employeeId: attEmployeeId,
          workDate: attDate,
          status: attStatus,
          notes: attNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to record attendance.");
        return;
      }
      setAttNotes("");
      setNotice("Attendance entry saved.");
      reload();
    } catch {
      setError("Network error while recording attendance.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(row: EmployeeRow) {
    setError(null);
    setNotice(null);
    const nextStatus = row.status === "active" ? "on_leave" : "active";
    try {
      const res = await fetch(`/api/w/${slug}/employees`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update employee status.");
        return;
      }
      setNotice(`${row.full_name} marked ${nextStatus.replace("_", " ")}.`);
      reload();
    } catch {
      setError("Network error while updating employee.");
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/employees?id=${id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to delete employee.");
        return;
      }
      setNotice("Employee removed.");
      reload();
    } catch {
      setError("Network error while removing employee.");
    }
  }

  const employeeNameMap = new Map(employees.map((e) => [e.id, e.full_name]));

  const columns: ErpColumn<EmployeeRow>[] = [
    {
      key: "code",
      header: "Code",
      mono: true,
      render: (r) => <span className="font-medium text-foreground">{r.employee_code}</span>,
    },
    {
      key: "name",
      header: "Employee",
      render: (r) => (
        <div>
          <p className="font-medium text-foreground">{r.full_name}</p>
          <p className="text-[11px] text-muted-foreground">{r.email || "No email"}</p>
        </div>
      ),
    },
    {
      key: "dept",
      header: "Department",
      render: (r) => <span className="text-foreground">{r.department}</span>,
    },
    {
      key: "role",
      header: "Job Title / Access",
      render: (r) => (
        <div>
          <p className="text-foreground">{r.job_role}</p>
          <p className="font-mono text-[11px] text-muted-foreground">{r.rbac_role_key}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-foreground">
          {r.status.replace("_", " ")}
        </span>
      ),
    },
    {
      key: "joined",
      header: "Joined",
      mono: true,
      render: (r) => (
        <span className="text-muted-foreground">
          {r.joined_at ? r.joined_at.slice(0, 10) : "-"}
        </span>
      ),
    },
  ];

  if (canWrite) {
    columns.push({
      key: "actions",
      header: "Actions",
      align: "right",
      render: (r) => (
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => handleToggleStatus(r)}
            className="text-xs font-medium text-foreground underline underline-offset-4"
          >
            {r.status === "active" ? "Set Leave" : "Set Active"}
          </button>
          <button
            type="button"
            onClick={() => handleDelete(r.id)}
            className="text-xs text-muted-foreground hover:text-destructive"
          >
            Remove
          </button>
        </div>
      ),
    });
  }

  const attendanceColumns: ErpColumn<AttendanceRow>[] = [
    {
      key: "date",
      header: "Date",
      mono: true,
      render: (r) => r.work_date,
    },
    {
      key: "employee",
      header: "Employee",
      render: (r) => employeeNameMap.get(r.employee_id) ?? "Staff member",
    },
    {
      key: "status",
      header: "Attendance",
      render: (r) => (
        <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium capitalize text-foreground">
          {r.status}
        </span>
      ),
    },
    {
      key: "notes",
      header: "Notes",
      render: (r) => (
        <span className="text-muted-foreground">{r.notes || "-"}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            People & HR
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Employees & Attendance
          </h1>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="font-mono text-muted-foreground">
            Headcount:{" "}
            <strong className="text-foreground">{employees.length}</strong>
          </span>
          <span className="font-mono text-muted-foreground">
            Active:{" "}
            <strong className="text-foreground">
              {employees.filter((e) => e.status === "active").length}
            </strong>
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "directory", label: `Directory & Attendance (${employees.length})` },
          { id: "leaves", label: `Leave Requests (${leaveRequests.length})` },
          { id: "claims", label: `Expense Claims (${expenseClaims.length})` },
          ...(canApprove ? [{ id: "payroll", label: `Payroll Runs (${payrollRuns.length})` }] : []),
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setHrTab(t.id as "directory" | "leaves" | "claims" | "payroll")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
              hrTab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {hrTab === "leaves" && (
        <div className="space-y-6">
          {canWrite && employees.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const empId = leaveEmpId || employees[0]?.id;
                const res = await fetch(`/api/w/${slug}/employees`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "submit_leave",
                    employeeId: empId,
                    leaveType,
                    startDate: leaveStart,
                    endDate: leaveEnd,
                    days: Number(leaveDays) || 1,
                    reason: leaveReason,
                  }),
                });
                const json = await res.json();
                if (res.ok) {
                  setLeaveReason("");
                  setNotice("Leave request submitted for approval.");
                  reload();
                } else {
                  setError(json.error ?? "Failed to submit leave.");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold">Apply for Leave</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <select className="rounded-lg border border-border bg-background px-3 py-2 text-xs" value={leaveEmpId || employees[0]?.id || ""} onChange={(e) => setLeaveEmpId(e.target.value)}>
                  {employees.map((em) => (<option key={em.id} value={em.id}>{em.full_name}</option>))}
                </select>
                <select className="rounded-lg border border-border bg-background px-3 py-2 text-xs" value={leaveType} onChange={(e) => setLeaveType(e.target.value as "casual" | "sick" | "earned" | "unpaid")}>
                  <option value="casual">Casual Leave</option>
                  <option value="sick">Sick Leave</option>
                  <option value="earned">Earned Leave</option>
                  <option value="unpaid">Unpaid Leave</option>
                </select>
                <Input type="number" min="1" value={leaveDays} onChange={(e) => setLeaveDays(e.target.value)} placeholder="Days" />
                <Input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} />
                <Input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} />
                <Input required placeholder="Reason" value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} />
              </div>
              <Button type="submit" size="sm">Submit Leave Request</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {leaveRequests.length === 0 ? (
              <p className="p-6 text-muted-foreground">No leave requests yet.</p>
            ) : (
              leaveRequests.map((lv) => (
                <div key={lv.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                  <div>
                    <p className="font-semibold text-foreground">{employeeNameMap.get(lv.employee_id) ?? "Employee"} · {lv.leave_type} ({lv.days}d)</p>
                    <p className="text-muted-foreground">{lv.start_date} to {lv.end_date} — {lv.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canApprove && lv.status === "pending" ? (
                      <>
                        <Button type="button" size="sm" variant="outline" onClick={async () => { await fetch(`/api/w/${slug}/employees`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "decide_leave", leaveId: lv.id, decision: "approved" }) }); reload(); }}>Approve</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={async () => { await fetch(`/api/w/${slug}/employees`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "decide_leave", leaveId: lv.id, decision: "rejected" }) }); reload(); }}>Reject</Button>
                      </>
                    ) : (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[10px] uppercase">{lv.status}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {hrTab === "claims" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch(`/api/w/${slug}/employees`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "submit_expense_claim",
                    employeeName: claimEmpName || employees[0]?.full_name || "Employee",
                    claimDate: todayIso,
                    category: claimCategory,
                    amount: Number(claimAmount),
                    description: claimDesc,
                  }),
                });
                const json = await res.json();
                if (res.ok) {
                  setClaimAmount("");
                  setClaimDesc("");
                  setNotice(`Claim ${json.expenseClaim?.claim_number ?? ""} submitted.`);
                  reload();
                } else {
                  setError(json.error ?? "Failed to submit claim.");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 grid gap-3 sm:grid-cols-4 items-end"
            >
              <Input required placeholder="Employee name" value={claimEmpName} onChange={(e) => setClaimEmpName(e.target.value)} />
              <Input placeholder="Category (Travel)" value={claimCategory} onChange={(e) => setClaimCategory(e.target.value)} />
              <Input required type="number" step="0.01" min="1" placeholder="Amount" value={claimAmount} onChange={(e) => setClaimAmount(e.target.value)} />
              <Input required placeholder="Description" value={claimDesc} onChange={(e) => setClaimDesc(e.target.value)} />
              <Button type="submit" size="sm">Submit Reimbursement</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {expenseClaims.length === 0 ? (
              <p className="p-6 text-muted-foreground">No employee reimbursement claims submitted.</p>
            ) : (
              expenseClaims.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                  <div>
                    <p className="font-mono font-semibold">{c.claim_number} · {c.employee_name}</p>
                    <p className="text-muted-foreground">{c.category} — {c.description}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold">{config.business.currency} {(c.amount_minor / 100).toFixed(2)}</span>
                    {canApprove && c.status === "submitted" ? (
                      <Button type="button" size="sm" variant="outline" onClick={async () => { await fetch(`/api/w/${slug}/employees`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "decide_expense_claim", claimId: c.id, decision: "approved" }) }); reload(); }}>Approve</Button>
                    ) : (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 font-mono text-[10px] uppercase">{c.status}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {hrTab === "payroll" && canApprove && (
        <div className="space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch(`/api/w/${slug}/employees`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "run_payroll",
                  periodLabel: payrollPeriod,
                  payDate: todayIso,
                  deductionRatePercent: Number(payrollDedPct) || 0,
                }),
              });
              const json = await res.json();
              if (res.ok) {
                setNotice(`Payroll ${json.payrollRun?.run_number ?? ""} finalized.`);
                reload();
              } else {
                setError(json.error ?? "Payroll run failed.");
              }
            }}
            className="rounded-2xl border border-border bg-card p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold">Run Configurable Monthly Payroll</h2>
            <p className="text-xs text-muted-foreground">
              Calculates gross salary and configurable deduction percentage per active employee. Update individual employee base salaries via PATCH or employee settings.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input required value={payrollPeriod} onChange={(e) => setPayrollPeriod(e.target.value)} placeholder="Period (e.g. Dec 2026)" />
              <Input type="number" min="0" max="50" step="0.5" value={payrollDedPct} onChange={(e) => setPayrollDedPct(e.target.value)} placeholder="Configurable Deduction %" />
              <Button type="submit" size="sm">Generate Payroll Run</Button>
            </div>
          </form>
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {payrollRuns.length === 0 ? (
              <p className="p-6 text-muted-foreground">No payroll runs generated yet.</p>
            ) : (
              payrollRuns.map((pr) => (
                <div key={pr.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                  <div>
                    <p className="font-mono font-semibold">{pr.run_number} · {pr.period_label}</p>
                    <p className="text-muted-foreground">Pay Date: {pr.pay_date}</p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="font-semibold">Net: {config.business.currency} {(pr.total_net_minor / 100).toFixed(2)}</p>
                    <p className="text-[11px] text-muted-foreground">Gross: {(pr.total_gross_minor / 100).toFixed(2)} · Ded: {(pr.total_deductions_minor / 100).toFixed(2)}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {hrTab === "directory" && canWrite && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form
            data-tour="employees-create"
            onSubmit={handleCreateEmployee}
            className="space-y-4 rounded-2xl border border-border bg-card p-5 lg:col-span-2"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Add Employee
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="emp-name">Full Name</Label>
                <Input
                  id="emp-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Mehta"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-email">Work Email</Label>
                <Input
                  id="emp-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="aarav@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-phone">Phone</Label>
                <Input
                  id="emp-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98..."
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="emp-dept">Department</Label>
                <select
                  id="emp-dept"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {departmentOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-job">Job Title / Designation</Label>
                <select
                  id="emp-job"
                  value={jobRole}
                  onChange={(e) => setJobRole(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {STANDARD_JOB_TITLES.map((title) => (
                    <option key={title} value={title}>
                      {title}
                    </option>
                  ))}
                  <option value="__custom__">Other (Custom title)...</option>
                </select>
                {jobRole === "__custom__" && (
                  <Input
                    id="emp-job-custom"
                    required
                    value={customJobRole}
                    onChange={(e) => setCustomJobRole(e.target.value)}
                    placeholder="Enter custom designation"
                    className="mt-1.5"
                  />
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-rbac">Access Role</Label>
                <select
                  id="emp-rbac"
                  value={rbacRoleKey}
                  onChange={(e) => setRbacRoleKey(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {accessRoleOptions.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {(() => {
                  const chosen = accessRoleOptions.find((r) => r.key === rbacRoleKey);
                  return chosen ? (
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {chosen.description}
                    </p>
                  ) : null;
                })()}
              </div>
            </div>

            <ConfigurableCustomFields
              config={config}
              entity="employees"
              values={customFields}
              onChange={setCustomFields}
            />

            <Button type="submit" disabled={submitting} className="rounded-full">
              {submitting ? "Saving..." : "Add Employee"}
            </Button>
          </form>

          <form
            data-tour="employees-attendance"
            onSubmit={handleRecordAttendance}
            className="space-y-4 rounded-2xl border border-border bg-card p-5"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Log Daily Attendance
            </h2>
            <div className="space-y-1.5">
              <Label htmlFor="att-emp">Employee</Label>
              <select
                id="att-emp"
                required
                value={attEmployeeId}
                onChange={(e) => setAttEmployeeId(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select staff member</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="att-date">Work Date</Label>
                <Input
                  id="att-date"
                  type="date"
                  required
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="att-status">Status</Label>
                <select
                  id="att-status"
                  value={attStatus}
                  onChange={(e) =>
                    setAttStatus(
                      e.target.value as "present" | "remote" | "leave" | "absent"
                    )
                  }
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-base sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="present">Present</option>
                  <option value="remote">Remote</option>
                  <option value="leave">On Leave</option>
                  <option value="absent">Absent</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="att-notes">Notes</Label>
              <Input
                id="att-notes"
                value={attNotes}
                onChange={(e) => setAttNotes(e.target.value)}
                placeholder="Shift or leave remark"
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              disabled={submitting || employees.length === 0}
              className="w-full rounded-full"
            >
              Record Attendance
            </Button>
          </form>
        </div>
      )}

      {hrTab === "directory" && (
      <div data-tour="employees-table">
        {loading ? (
          <div className="animate-pulse rounded-2xl border border-border bg-card p-8 text-xs text-muted-foreground">
            Loading employee directory...
          </div>
        ) : (
          <div className="space-y-6">
            <ConfigurableDataTable
              columns={columns}
              rows={employees}
              rowKey={(r) => r.id}
              emptyTitle="No employees recorded yet"
              emptyDescription="Add your first team member above to track roles and attendance."
            />

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-foreground">
                Recent Attendance Logs
              </h2>
              <ConfigurableDataTable
                columns={attendanceColumns}
                rows={attendance}
                rowKey={(r) => r.id}
                emptyTitle="No attendance logs yet"
                emptyDescription="Daily check-ins and leave records will appear here."
              />
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
