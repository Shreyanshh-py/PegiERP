"use client";

import { useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface ProjectRow {
  id: string;
  code: string;
  name: string;
  customer_name: string;
  status: string;
  budget_minor: number;
  due_date: string | null;
}

interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  assignee_name: string;
  priority: string;
  status: string;
  estimated_hours: number;
}

interface TimesheetRow {
  id: string;
  project_id: string;
  employee_name: string;
  work_date: string;
  hours: number;
  billable: boolean;
  hourly_rate_minor: number;
  notes: string;
}

export function ProjectsView({
  slug,
  config,
  canWrite,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    projects: ProjectRow[];
    tasks: TaskRow[];
    timesheets: TimesheetRow[];
  }>(`/api/w/${slug}/projects`);

  const [tab, setTab] = useState<"projects" | "tasks" | "timesheets">("projects");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [projName, setProjName] = useState("");
  const [projCust, setProjCust] = useState("");
  const [projBudget, setProjBudget] = useState("100000");

  const [taskProjId, setTaskProjId] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssignee, setTaskAssignee] = useState("");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high">("medium");

  const [tsProjId, setTsProjId] = useState("");
  const [tsEmp, setTsEmp] = useState("");
  const [tsHours, setTsHours] = useState("4");
  const [tsRate, setTsRate] = useState("500");
  const [tsNotes, setTsNotes] = useState("");

  async function postProj(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Project action failed.");
        return false;
      }
      setNotice(msg);
      reload();
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <div className="h-64 animate-pulse rounded-2xl bg-muted" />;

  const projects = data?.projects ?? [];
  const tasks = data?.tasks ?? [];
  const timesheets = data?.timesheets ?? [];
  const projMap = new Map(projects.map((p) => [p.id, p]));
  const currency = config.business.currency;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Delivery &amp; Billable Tracking
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Projects &amp; Timesheets
          </h1>
        </div>
        <div className="flex gap-4 text-xs font-mono text-muted-foreground">
          <span>Projects: <strong className="text-foreground">{projects.length}</strong></span>
          <span>Tasks: <strong className="text-foreground">{tasks.length}</strong></span>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">{notice}</div>}

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {[
          { id: "projects", label: `Projects (${projects.length})` },
          { id: "tasks", label: `Tasks (${tasks.length})` },
          { id: "timesheets", label: `Timesheets (${timesheets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as "projects" | "tasks" | "timesheets")}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
              tab === t.id ? "bg-foreground text-background" : "border border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "projects" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postProj(
                  { action: "create_project", name: projName, customerName: projCust, budget: Number(projBudget) || 0 },
                  "Project created."
                );
                if (ok) { setProjName(""); setProjCust(""); }
              }}
              className="rounded-2xl border border-border bg-card p-5 grid gap-3 sm:grid-cols-4 items-end"
            >
              <Input required placeholder="Project name" value={projName} onChange={(e) => setProjName(e.target.value)} />
              <Input placeholder="Client name" value={projCust} onChange={(e) => setProjCust(e.target.value)} />
              <Input type="number" min="0" placeholder="Budget" value={projBudget} onChange={(e) => setProjBudget(e.target.value)} />
              <Button type="submit" size="sm" disabled={busy}>Create Project</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {projects.length === 0 ? (
              <p className="p-6 text-muted-foreground">No projects created yet.</p>
            ) : (
              projects.map((p) => {
                const loggedHrs = timesheets.filter((t) => t.project_id === p.id).reduce((s, t) => s + Number(t.hours || 0), 0);
                return (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                    <div>
                      <p className="font-semibold text-foreground">{p.code} — {p.name}</p>
                      <p className="text-muted-foreground">{p.customer_name || "Internal"} · {loggedHrs}h logged</p>
                    </div>
                    <span className="font-mono font-semibold">Budget: {currency} {(p.budget_minor / 100).toFixed(2)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === "tasks" && (
        <div className="space-y-6">
          {canWrite && projects.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postProj(
                  { action: "create_task", projectId: taskProjId || projects[0]?.id, title: taskTitle, assigneeName: taskAssignee, priority: taskPriority },
                  "Task added."
                );
                if (ok) { setTaskTitle(""); setTaskAssignee(""); }
              }}
              className="rounded-2xl border border-border bg-card p-5 grid gap-3 sm:grid-cols-5 items-end"
            >
              <select className="rounded-lg border border-border bg-background px-3 py-2 text-xs" value={taskProjId || projects[0]?.id || ""} onChange={(e) => setTaskProjId(e.target.value)}>
                {projects.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
              <Input required placeholder="Task title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              <Input placeholder="Assignee" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} />
              <select className="rounded-lg border border-border bg-background px-3 py-2 text-xs" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as "low" | "medium" | "high")}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <Button type="submit" size="sm" disabled={busy}>Add Task</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {tasks.length === 0 ? (
              <p className="p-6 text-muted-foreground">No tasks created yet.</p>
            ) : (
              tasks.map((tk) => (
                <div key={tk.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <p className="font-medium text-foreground">{tk.title}</p>
                    <p className="text-muted-foreground">{projMap.get(tk.project_id)?.name ?? "Project"} · {tk.assignee_name || "Unassigned"} · {tk.priority}</p>
                  </div>
                  {canWrite ? (
                    <select
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs"
                      value={tk.status}
                      onChange={(e) =>
                        void postProj(
                          { action: "update_task_status", taskId: tk.id, status: e.target.value },
                          `Task marked ${e.target.value}.`
                        )
                      }
                    >
                      {["todo", "in_progress", "review", "done"].map((st) => (<option key={st} value={st}>{st}</option>))}
                    </select>
                  ) : (
                    <span className="font-mono uppercase text-[10px]">{tk.status}</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "timesheets" && (
        <div className="space-y-6">
          {canWrite && projects.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postProj(
                  {
                    action: "log_timesheet",
                    projectId: tsProjId || projects[0]?.id,
                    employeeName: tsEmp,
                    workDate: todayIso,
                    hours: Number(tsHours) || 1,
                    hourlyRate: Number(tsRate) || 0,
                    billable: true,
                    notes: tsNotes,
                  },
                  "Timesheet logged."
                );
                if (ok) { setTsNotes(""); }
              }}
              className="rounded-2xl border border-border bg-card p-5 grid gap-3 sm:grid-cols-5 items-end"
            >
              <select className="rounded-lg border border-border bg-background px-3 py-2 text-xs" value={tsProjId || projects[0]?.id || ""} onChange={(e) => setTsProjId(e.target.value)}>
                {projects.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
              </select>
              <Input required placeholder="Employee name" value={tsEmp} onChange={(e) => setTsEmp(e.target.value)} />
              <Input type="number" step="0.5" min="0.5" max="24" required value={tsHours} onChange={(e) => setTsHours(e.target.value)} placeholder="Hours" />
              <Input type="number" min="0" value={tsRate} onChange={(e) => setTsRate(e.target.value)} placeholder="Hourly rate" />
              <Button type="submit" size="sm" disabled={busy}>Log Hours</Button>
            </form>
          )}
          <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border text-xs">
            {timesheets.length === 0 ? (
              <p className="p-6 text-muted-foreground">No timesheets logged yet.</p>
            ) : (
              timesheets.map((ts) => (
                <div key={ts.id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="font-medium">{ts.employee_name} · {projMap.get(ts.project_id)?.name ?? "Project"}</p>
                    <p className="text-muted-foreground">{ts.work_date} {ts.notes ? `· ${ts.notes}` : ""}</p>
                  </div>
                  <span className="font-mono font-semibold">{ts.hours}h</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
