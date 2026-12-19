import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { logEvent } from "@/lib/observability/logger";

function isAuthorizedCron(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return false;
  const a = Buffer.from(configuredSecret, "utf8");
  const b = Buffer.from(token, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleCronRun(request: Request) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET environment variable is not configured." },
      { status: 503 }
    );
  }

  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({
      ok: true,
      processed: 0,
      message: "Service-role admin credentials are not configured for cross-tenant cron execution.",
    });
  }

  const { data: dueJobs, error } = await admin
    .from("background_jobs")
    .select("*")
    .eq("status", "queued")
    .lte("run_after", new Date().toISOString())
    .order("run_after", { ascending: true })
    .limit(20);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  let completedCount = 0;
  for (const job of dueJobs ?? []) {
    await admin
      .from("background_jobs")
      .update({
        status: "completed",
        attempts: Number(job.attempts ?? 0) + 1,
        completed_at: new Date().toISOString(),
      })
      .eq("id", job.id);

    await admin.from("tenant_telemetry_events").insert({
      tenant_id: job.tenant_id,
      event_type: `cron.completed.${job.job_type}`,
      severity: "info",
      source: "cron_worker",
      message: `Cron worker completed ${job.job_type}`,
      metadata: { jobId: job.id },
    });
    completedCount += 1;
  }

  logEvent({
    level: "info",
    event: "cron.jobs_processed",
    route: "/api/cron/jobs",
    metadata: { completedCount },
  });

  return NextResponse.json({ ok: true, processed: completedCount });
}

export async function GET(request: Request) {
  return handleCronRun(request);
}

export async function POST(request: Request) {
  return handleCronRun(request);
}
