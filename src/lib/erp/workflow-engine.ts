import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ErpConfig } from "@/lib/validation/erp-config";

export async function emitWorkflowEvent({
  supabase,
  tenantId,
  config,
  trigger,
  actorUserId,
  title,
  message,
  severity = "info",
  metadata = {},
}: {
  supabase: SupabaseClient;
  tenantId: string;
  config: ErpConfig;
  trigger: string;
  actorUserId: string;
  title: string;
  message: string;
  severity?: "info" | "warning" | "success";
  metadata?: Record<string, unknown>;
}) {
  const matchingRules = config.workflows.filter(
    (wf) => wf.enabled && wf.trigger === trigger
  );

  if (matchingRules.length === 0) {
    return;
  }

  await supabase.from("workflow_notifications").insert(
    matchingRules.map((rule) => ({
      tenant_id: tenantId,
      workflow_id: rule.id,
      workflow_name: rule.name,
      trigger_name: rule.trigger,
      action_name: rule.action,
      title,
      message,
      severity,
      metadata,
    }))
  );

  await supabase.from("audit_logs").insert(
    matchingRules.map((rule) => ({
      tenant_id: tenantId,
      actor_user_id: actorUserId,
      action: `workflow.${rule.action}`,
      resource_type: "workflow_rule",
      resource_id: rule.id,
      metadata: {
        trigger: rule.trigger,
        ...metadata,
      },
    }))
  );
}
