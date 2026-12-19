import { NextResponse } from "next/server";
import { z } from "zod";
import { requireTenantModuleAccess } from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import { toMinorUnits } from "@/lib/erp/money";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "projects", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  const [projRes, tasksRes, tsRes] = await Promise.all([
    supabase
      .from("projects")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("project_tasks")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("project_timesheets")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("work_date", { ascending: false })
      .limit(80),
  ]);

  if (projRes.error) return jsonError(projRes.error.message, 500);

  return NextResponse.json({
    projects: projRes.data ?? [],
    tasks: tasksRes.data ?? [],
    timesheets: tsRes.data ?? [],
  });
}

const ProjectsPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_project"),
    code: z.string().trim().max(30).optional(),
    name: z.string().trim().min(2).max(120),
    customerName: z.string().trim().max(120).default(""),
    budget: z.coerce.number().min(0).default(0),
    dueDate: z.string().nullable().optional(),
  }),
  z.object({
    action: z.literal("create_task"),
    projectId: z.string().uuid(),
    title: z.string().trim().min(2).max(160),
    assigneeName: z.string().trim().max(100).default(""),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
    estimatedHours: z.coerce.number().min(0).default(0),
  }),
  z.object({
    action: z.literal("update_task_status"),
    taskId: z.string().uuid(),
    status: z.enum(["todo", "in_progress", "review", "done"]),
  }),
  z.object({
    action: z.literal("log_timesheet"),
    projectId: z.string().uuid(),
    taskId: z.string().uuid().nullable().optional(),
    employeeName: z.string().trim().min(1).max(100),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    hours: z.coerce.number().positive().max(24),
    hourlyRate: z.coerce.number().min(0).default(0),
    billable: z.boolean().default(true),
    notes: z.string().trim().max(240).default(""),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:projects:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const auth = await requireTenantModuleAccess(slug, "projects", "write");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const parsed = await parseJsonBody(request, ProjectsPostSchema);
  if (!parsed.ok) return parsed.response;

  const { supabase, tenant, user } = auth.context;
  const payload = parsed.data;

  switch (payload.action) {
    case "create_project": {
      const { data, error } = await supabase
        .from("projects")
        .insert({
          tenant_id: tenant.id,
          code: payload.code?.trim().toUpperCase() || generateDocNumber("PRJ"),
          name: payload.name,
          customer_name: payload.customerName,
          budget_minor: toMinorUnits(payload.budget),
          due_date: payload.dueDate || null,
          created_by: user.id,
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ project: data }, { status: 201 });
    }

    case "create_task": {
      const { data, error } = await supabase
        .from("project_tasks")
        .insert({
          tenant_id: tenant.id,
          project_id: payload.projectId,
          title: payload.title,
          assignee_name: payload.assigneeName,
          priority: payload.priority,
          estimated_hours: payload.estimatedHours,
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ task: data }, { status: 201 });
    }

    case "update_task_status": {
      const { data, error } = await supabase
        .from("project_tasks")
        .update({ status: payload.status })
        .eq("id", payload.taskId)
        .eq("tenant_id", tenant.id)
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ task: data });
    }

    case "log_timesheet": {
      const { data, error } = await supabase
        .from("project_timesheets")
        .insert({
          tenant_id: tenant.id,
          project_id: payload.projectId,
          task_id: payload.taskId ?? null,
          employee_name: payload.employeeName,
          work_date: payload.workDate,
          hours: payload.hours,
          hourly_rate_minor: toMinorUnits(payload.hourlyRate),
          billable: payload.billable,
          notes: payload.notes,
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ timesheet: data }, { status: 201 });
    }
  }
}
