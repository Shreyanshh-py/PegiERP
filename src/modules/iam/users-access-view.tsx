"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  History,
  KeyRound,
  Loader2,
  MailPlus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";

interface IamMember {
  id: string;
  user_id: string;
  role_key: string;
  status: "invited" | "active" | "suspended" | "revoked" | "disabled";
  department: string;
  warehouse_id: string | null;
  last_login_at: string | null;
  isOwner: boolean;
  fullName: string;
  email: string;
}

interface IamRole {
  id: string;
  role_key: string;
  name: string;
  description: string;
  is_system: boolean;
  is_protected: boolean;
  permissions: string[];
  assignedUserCount: number;
}

interface PermDef {
  key: string;
  module: string;
  resource: string;
  action: string;
  label: string;
  description: string;
  sensitive?: boolean;
  approval?: boolean;
}

interface IamInvitation {
  id: string;
  email: string;
  role_key: string;
  department: string;
  status: "pending" | "accepted" | "expired" | "revoked";
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

interface AccessLog {
  id: string;
  event_type: string;
  summary: string;
  created_at: string;
}

interface IamResponse {
  actor: {
    userId: string;
    isOwner: boolean;
    roleKey: string;
    canInvite: boolean;
    canManageRoles: boolean;
    canViewAudit: boolean;
  };
  members: IamMember[];
  roles: IamRole[];
  permissionRegistry: PermDef[];
  invitations: IamInvitation[];
  warehouses: { id: string; name: string; code: string }[];
  employees: { id: string; full_name: string; email: string; department: string; user_id: string | null }[];
  accessLogs: AccessLog[];
}

export function UsersAccessView({ slug }: { slug: string }) {
  const [tab, setTab] = useState<"users" | "roles" | "permissions" | "invitations" | "logs">(
    "users"
  );
  const [data, setData] = useState<IamResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("employee");
  const [inviteDept, setInviteDept] = useState("");
  const [inviteWarehouse, setInviteWarehouse] = useState("");
  const [inviteEmployeeId, setInviteEmployeeId] = useState("");
  const [inviteUrlBanner, setInviteUrlBanner] = useState<string | null>(null);

  // Role editor state
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [draftRoleName, setDraftRoleName] = useState("");
  const [draftRoleDesc, setDraftRoleDesc] = useState("");
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [dirtyRole, setDirtyRole] = useState(false);

  // New custom role form
  const [newRoleKey, setNewRoleKey] = useState("");
  const [newRoleName, setNewRoleName] = useState("");

  // Transfer ownership
  const [transferTarget, setTransferTarget] = useState("");

  // Simplified inline quick invite & plain-text team setup
  const [quickPrompt, setQuickPrompt] = useState("");
  const [quickPromptResults, setQuickPromptResults] = useState<
    Array<{ fullName: string; roleKey: string; department: string; email: string; inviteUrl?: string }>
  >([]);

  // Delete role reassign
  const [reassignKey, setReassignKey] = useState("employee");

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/iam`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to load Users & Access.");
        return;
      }
      const typed = json as IamResponse;
      setData(typed);
    } catch {
      setError("Network error while loading IAM settings.");
    }
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/w/${encodeURIComponent(slug)}/iam`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? "Unable to load Users & Access.");
          return;
        }
        const typed = json as IamResponse;
        setData(typed);
        if (typed.roles.length > 0) {
          const initial = typed.roles.find((r) => !r.is_protected) ?? typed.roles[0];
          setSelectedRoleId(initial.id);
          setDraftRoleName(initial.name);
          setDraftRoleDesc(initial.description);
          setDraftPerms(initial.permissions);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading IAM settings.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  function selectRole(role: IamRole) {
    if (dirtyRole && !window.confirm("Discard unsaved permission changes?")) return;
    setSelectedRoleId(role.id);
    setDraftRoleName(role.name);
    setDraftRoleDesc(role.description);
    setDraftPerms(role.permissions);
    setDirtyRole(false);
  }

  async function postIam(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/iam`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Action failed.");
        return null;
      }
      await reload();
      return json;
    } catch {
      setError("Network error while updating access controls.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, PermDef[]>();
    for (const p of data?.permissionRegistry ?? []) {
      const list = map.get(p.module) ?? [];
      list.push(p);
      map.set(p.module, list);
    }
    return Array.from(map.entries());
  }, [data]);

  const activeRole = data?.roles.find((r) => r.id === selectedRoleId) ?? null;

  async function handleInviteSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await postIam({
      action: "invite_user",
      email: inviteEmail.trim(),
      roleKey: inviteRole,
      department: inviteDept.trim(),
      warehouseId: inviteWarehouse || null,
      employeeId: inviteEmployeeId || null,
    });
    if (res?.inviteUrlOnce) {
      setInviteUrlBanner(String(res.inviteUrlOnce));
      setInviteEmail("");
      setInviteDept("");
      setInviteEmployeeId("");
      setNotice(
        res.emailSent
          ? "Invitation email sent and link generated below."
          : `Invitation created. ${res.emailNote || "Share the single-use invite link below."}`
      );
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    const cleanKey = newRoleKey
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    const res = await postIam({
      action: "create_role",
      roleKey: cleanKey,
      name: newRoleName.trim(),
      description: "Custom workspace role",
      permissions: ["dashboard.overview.read"],
    });
    if (res?.role) {
      setNewRoleKey("");
      setNewRoleName("");
      setNotice(`Custom role "${res.role.name}" created.`);
    }
  }

  async function handleSaveRole() {
    if (!activeRole) return;
    const res = await postIam({
      action: "update_role",
      roleId: activeRole.id,
      name: draftRoleName.trim(),
      description: draftRoleDesc.trim(),
      permissions: draftPerms,
    });
    if (res?.updated) {
      setDirtyRole(false);
      setNotice(`Saved role "${draftRoleName}" permissions.`);
    }
  }

  function togglePerm(key: string) {
    setDirtyRole(true);
    setDraftPerms((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
            Settings · Identity &amp; Access Management
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            Users &amp; Access
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite employees, manage roles and granular permissions, suspend access, and audit every security event.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/60"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "users", label: "Users", icon: Users },
            { id: "roles", label: "Roles", icon: Shield },
            { id: "permissions", label: "Permissions", icon: KeyRound },
            { id: "invitations", label: "Invitations", icon: MailPlus },
            { id: "logs", label: "Access Logs", icon: History },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                tab === item.id
                  ? "bg-[#202124] text-white"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {inviteUrlBanner && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
          <p className="text-xs font-semibold text-foreground">
            Single-Use Invitation Link (copy now — token is hashed in DB and cannot be retrieved again):
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-foreground">
              {inviteUrlBanner}
            </code>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(inviteUrlBanner)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#202124] px-3 py-2 text-xs font-medium text-white"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
          </div>
        </div>
      )}

      {!data ? (
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading workspace identity directory...
        </div>
      ) : tab === "users" ? (
        <div className="space-y-6">
          {data.actor.canInvite && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Simplified 1-step Add / Invite User */}
              <form
                onSubmit={(e) => void handleInviteSubmit(e)}
                className="rounded-2xl border border-border bg-card p-5 space-y-3"
              >
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    + Add / Invite User
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Invite a teammate directly with their role &amp; access level — no need to visit Manage Roles first.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="user@company.com"
                    className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                  >
                    {data.roles
                      .filter((r) => !r.is_protected)
                      .map((r) => (
                        <option key={r.id} value={r.role_key}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </div>
                {(() => {
                  const chosen = data.roles.find((r) => r.role_key === inviteRole);
                  return chosen ? (
                    <p className="rounded-lg bg-muted/50 px-3 py-1.5 text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">{chosen.name}:</span>{" "}
                      {chosen.description}
                    </p>
                  ) : null;
                })()}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Department (optional)"
                    className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                  />
                  <select
                    value={inviteWarehouse}
                    onChange={(e) => setInviteWarehouse(e.target.value)}
                    className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                  >
                    <option value="">All Branches / Warehouses</option>
                    {data.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#3c4043] disabled:opacity-50"
                >
                  <MailPlus className="h-3.5 w-3.5" />
                  Send Invite &amp; Assign Role
                </button>
              </form>

              {/* Plain-Text Automated Team Setup */}
              <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Quick Team Setup from Plain Text
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Describe people and roles in one line — PEGIERP creates employee records and optional invites automatically.
                  </p>
                </div>
                <textarea
                  rows={3}
                  value={quickPrompt}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  placeholder="Example: Ramesh (ramesh@company.com) manages HR and Suresh is an employee, Priya is accountant"
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground"
                />
                <button
                  type="button"
                  disabled={busy || !quickPrompt.trim()}
                  onClick={async () => {
                    const res = await postIam({
                      action: "bulk_setup_from_prompt",
                      prompt: quickPrompt.trim(),
                    });
                    if (res?.created && Array.isArray(res.created)) {
                      setQuickPromptResults(res.created);
                      setQuickPrompt("");
                      setNotice(`Created ${res.created.length} staff record(s) automatically.`);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-muted/60 disabled:opacity-50"
                >
                  <Users className="h-3.5 w-3.5" />
                  Auto-Create Users &amp; Roles
                </button>
                {quickPromptResults.length > 0 && (
                  <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3 text-[11px]">
                    {quickPromptResults.map((item, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {item.fullName} →{" "}
                          <span className="capitalize">{item.roleKey.replaceAll("_", " ")}</span>{" "}
                          ({item.department})
                        </span>
                        {item.inviteUrl && (
                          <button
                            type="button"
                            onClick={() => void navigator.clipboard.writeText(item.inviteUrl!)}
                            className="text-sky-600 hover:underline"
                          >
                            Copy invite link
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.members.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{m.fullName}</p>
                      <p className="text-[11px] text-muted-foreground">{m.email || m.user_id}</p>
                    </td>
                    <td className="px-4 py-3">
                      {m.isOwner ? (
                        <span className="rounded-full bg-[#202124] px-2.5 py-0.5 text-[11px] font-medium text-white">
                          Owner (Protected)
                        </span>
                      ) : data.actor.canInvite ? (
                        <select
                          value={m.role_key}
                          disabled={busy}
                          onChange={(e) =>
                            void postIam({
                              action: "update_member",
                              memberId: m.id,
                              roleKey: e.target.value,
                            })
                          }
                          className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                        >
                          {data.roles
                            .filter((r) => !r.is_protected)
                            .map((r) => (
                              <option key={r.id} value={r.role_key}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <span className="capitalize">{m.role_key.replaceAll("_", " ")}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{m.department || "—"}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          m.status === "active"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {m.isOwner || !data.actor.canInvite ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {m.status === "active" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void postIam({
                                  action: "update_member",
                                  memberId: m.id,
                                  status: "suspended",
                                })
                              }
                              className="rounded-lg border border-amber-500/40 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void postIam({
                                  action: "update_member",
                                  memberId: m.id,
                                  status: "active",
                                })
                              }
                              className="rounded-lg border border-emerald-500/40 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                            >
                              Reactivate
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void postIam({
                                action: "update_member",
                                memberId: m.id,
                                status: "revoked",
                              })
                            }
                            className="rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-500/10"
                          >
                            Revoke
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.actor.isOwner && data.members.some((m) => !m.isOwner && m.status === "active") && (
            <div className="rounded-2xl border border-amber-500/30 bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-foreground">
                Controlled Ownership Transfer
              </h2>
              <p className="text-xs text-muted-foreground">
                Transfer primary workspace ownership to an active member. Your account stays active as Administrator.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={transferTarget}
                  onChange={(e) => setTransferTarget(e.target.value)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  <option value="">Select active member...</option>
                  {data.members
                    .filter((m) => !m.isOwner && m.status === "active")
                    .map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.fullName} ({m.email || m.role_key})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!transferTarget || busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Transfer primary Workspace Ownership to this user? You will become an Administrator."
                      )
                    ) {
                      void postIam({
                        action: "transfer_ownership",
                        newOwnerUserId: transferTarget,
                      });
                    }
                  }}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-700 dark:text-amber-300 disabled:opacity-50"
                >
                  Transfer Ownership
                </button>
              </div>
            </div>
          )}
        </div>
      ) : tab === "roles" ? (
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="space-y-2">
              {data.roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => selectRole(r)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selectedRoleId === r.id
                      ? "border-[#202124] bg-muted/40"
                      : "border-border bg-card hover:bg-muted/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">{r.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {r.assignedUserCount} user{r.assignedUserCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {r.is_protected
                      ? "Protected system role"
                      : r.is_system
                        ? "Default system role"
                        : "Custom role"}
                  </p>
                </button>
              ))}
            </div>

            {data.actor.canManageRoles && (
              <form
                onSubmit={(e) => void handleCreateRole(e)}
                className="rounded-2xl border border-border bg-card p-4 space-y-2.5"
              >
                <p className="text-xs font-semibold text-foreground">Create Custom Role</p>
                <input
                  type="text"
                  required
                  value={newRoleName}
                  onChange={(e) => {
                    setNewRoleName(e.target.value);
                    if (!newRoleKey) {
                      setNewRoleKey(
                        e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")
                      );
                    }
                  }}
                  placeholder="Role name (e.g. Dispatch Lead)"
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  required
                  value={newRoleKey}
                  onChange={(e) => setNewRoleKey(e.target.value)}
                  placeholder="role_key (e.g. dispatch_lead)"
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-[#202124] px-3 py-1.5 text-xs font-medium text-white"
                >
                  Add Custom Role
                </button>
              </form>
            )}
          </div>

          {activeRole && (
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div className="space-y-1 flex-1 min-w-[200px]">
                  <input
                    type="text"
                    disabled={activeRole.is_protected || !data.actor.canManageRoles}
                    value={draftRoleName}
                    onChange={(e) => {
                      setDraftRoleName(e.target.value);
                      setDirtyRole(true);
                    }}
                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-semibold"
                  />
                  <input
                    type="text"
                    disabled={activeRole.is_protected || !data.actor.canManageRoles}
                    value={draftRoleDesc}
                    onChange={(e) => {
                      setDraftRoleDesc(e.target.value);
                      setDirtyRole(true);
                    }}
                    className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground"
                  />
                </div>
                {!activeRole.is_protected && data.actor.canManageRoles && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void postIam({
                          action: "duplicate_role",
                          sourceRoleId: activeRole.id,
                          newRoleKey: `${activeRole.role_key}_copy`.slice(0, 38),
                          newName: `${activeRole.name} (Copy)`,
                        })
                      }
                      className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium"
                    >
                      Duplicate
                    </button>
                    {!activeRole.is_system && (
                      <div className="flex items-center gap-1">
                        {activeRole.assignedUserCount > 0 && (
                          <select
                            value={reassignKey}
                            onChange={(e) => setReassignKey(e.target.value)}
                            className="rounded-lg border border-border bg-background px-2 py-1.5 text-[11px]"
                          >
                            {data.roles
                              .filter((r) => !r.is_protected && r.id !== activeRole.id)
                              .map((r) => (
                                <option key={r.id} value={r.role_key}>
                                  Move to: {r.name}
                                </option>
                              ))}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void postIam({
                              action: "delete_role",
                              roleId: activeRole.id,
                              reassignRoleKey:
                                activeRole.assignedUserCount > 0 ? reassignKey : undefined,
                            })
                          }
                          className="rounded-lg border border-rose-500/30 p-1.5 text-rose-600"
                          aria-label="Delete custom role"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={busy || !dirtyRole}
                      onClick={() => void handleSaveRole()}
                      className="rounded-lg bg-[#202124] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      {dirtyRole ? "Save Changes*" : "Saved"}
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
                {groupedPermissions.map(([mod, defs]) => (
                  <div key={mod} className="space-y-2">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {mod}
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {defs.map((p) => {
                        const checked =
                          activeRole.is_protected || draftPerms.includes(p.key);
                        return (
                          <label
                            key={p.key}
                            className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background p-2.5 text-xs"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={activeRole.is_protected || !data.actor.canManageRoles}
                              onChange={() => togglePerm(p.key)}
                              className="mt-0.5"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{p.label}</span>
                                {p.sensitive && (
                                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-rose-700 dark:text-rose-300">
                                    Sensitive
                                  </span>
                                )}
                                {p.approval && (
                                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                                    Approval
                                  </span>
                                )}
                              </div>
                              <p className="font-mono text-[10px] text-muted-foreground">{p.key}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : tab === "permissions" ? (
        <div className="space-y-4">
          {groupedPermissions.map(([mod, defs]) => (
            <div key={mod} className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-foreground">
                {mod}
              </h2>
              <div className="grid gap-2 md:grid-cols-2">
                {defs.map((p) => (
                  <div
                    key={p.key}
                    className="rounded-xl border border-border bg-background p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{p.label}</span>
                      <code className="font-mono text-[10px] text-muted-foreground">{p.key}</code>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">{p.description}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : tab === "invitations" ? (
        <div className="space-y-6">
          {data.actor.canInvite && (
            <form
              onSubmit={(e) => void handleInviteSubmit(e)}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-foreground">Invite Employee by Email</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="employee@company.com"
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  {data.roles
                    .filter((r) => !r.is_protected)
                    .map((r) => (
                      <option key={r.id} value={r.role_key}>
                        {r.name}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={inviteDept}
                  onChange={(e) => setInviteDept(e.target.value)}
                  placeholder="Department (optional)"
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                />
                <select
                  value={inviteWarehouse}
                  onChange={(e) => setInviteWarehouse(e.target.value)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  <option value="">All / No Branch</option>
                  {data.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={inviteEmployeeId}
                  onChange={(e) => setInviteEmployeeId(e.target.value)}
                  className="rounded-xl border border-border bg-background px-3 py-2 text-xs"
                >
                  <option value="">Link to Employee Record (optional)</option>
                  {data.employees
                    .filter((emp) => !emp.user_id)
                    .map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({emp.department})
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#202124] px-4 py-2 text-xs font-medium text-white hover:bg-[#3c4043]"
                >
                  <MailPlus className="h-3.5 w-3.5" />
                  Send Invitation
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.invitations.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                      No invitations sent yet.
                    </td>
                  </tr>
                ) : (
                  data.invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-medium text-foreground">{inv.email}</td>
                      <td className="px-4 py-3 capitalize">
                        {inv.role_key.replaceAll("_", " ")}
                      </td>
                      <td className="px-4 py-3 capitalize">{inv.status}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {new Date(inv.expires_at).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        {inv.status !== "accepted" && data.actor.canInvite ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                const res = await postIam({
                                  action: "resend_invitation",
                                  invitationId: inv.id,
                                });
                                if (res?.inviteUrlOnce) {
                                  setInviteUrlBanner(String(res.inviteUrlOnce));
                                  setNotice("Invitation link rotated and resent.");
                                }
                              }}
                              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium"
                            >
                              Resend
                            </button>
                            {inv.status === "pending" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void postIam({
                                    action: "revoke_invitation",
                                    invitationId: inv.id,
                                  })
                                }
                                className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-medium text-rose-600"
                              >
                                Revoke
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-foreground">IAM Access &amp; Audit Logs</h2>
          {!data.actor.canViewAudit ? (
            <p className="text-xs text-muted-foreground">
              You do not have `settings.audit.read` permission to view security logs.
            </p>
          ) : data.accessLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No IAM events recorded yet.</p>
          ) : (
            data.accessLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-medium text-foreground">{log.summary}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{log.event_type}</p>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
