import { NextResponse } from "next/server";
import { z } from "zod";
import { hasSupabaseConfig } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { slugifyBusinessName } from "@/lib/tenant/slug";
import { validateErpConfig } from "@/lib/validation/erp-config";
import { enforceDistributedRateLimit, generateDocNumber } from "@/lib/erp/api-helpers";
import { logEvent } from "@/lib/observability/logger";
import { extractPeopleAndRolesFromPrompt } from "@/lib/iam/prompt-staff";
import { ensureDefaultIamRolesSeeded } from "@/lib/iam/server";
import { generateInvitationToken } from "@/lib/iam/invitations";
import { canUserCreateErpWorkspace } from "@/lib/iam/workspace-creation";

const ProvisionPayloadSchema = z.object({
  config: z.unknown(),
  description: z.string().max(3000).optional().default(""),
  companySize: z.string().max(40).optional().default("1-10"),
  aiProvider: z.string().max(40).optional().default("deterministic"),
  aiModel: z.string().max(80).optional().default("pegi-blueprint-rules-v1"),
  imports: z
    .array(
      z.object({
        entityType: z.enum(["products", "customers", "employees", "suppliers"]),
        fileName: z.string().min(1).max(160),
        rowCount: z.number().int().min(0),
        headers: z.array(z.string()).max(60),
        sampleRows: z.array(z.record(z.string(), z.string())).max(10),
      })
    )
    .optional()
    .default([]),
});

function sanitizeLogoUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed.slice(0, 1000);
  }
  return null;
}

export async function POST(request: Request) {
  const rl = await enforceDistributedRateLimit(request, {
    bucket: "api:erp:provision",
    limit: 10,
    windowMs: 60_000,
  });
  if (rl) return rl;

  try {
    const body = await request.json();
    const parsed = ProvisionPayloadSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid provisioning payload." },
        { status: 400 }
      );
    }

    const validation = validateErpConfig(parsed.data.config);
    if (!validation.valid || !validation.config) {
      return NextResponse.json(
        {
          error: "Configuration failed schema validation.",
          details: validation.errors,
        },
        { status: 400 }
      );
    }

    const safeLogoUrl = sanitizeLogoUrl(validation.config.branding.logoUrl);
    const validatedConfig = {
      ...validation.config,
      branding: {
        ...validation.config.branding,
        logoUrl: safeLogoUrl,
      },
    };
    const baseSlug =
      validatedConfig.business.slug ??
      slugifyBusinessName(validatedConfig.business.name);

    if (!hasSupabaseConfig()) {
      return NextResponse.json({
        persisted: false,
        previewMode: true,
        slug: baseSlug,
        config: validatedConfig,
        message:
          "Validated configuration ready. Configure Supabase in .env.local to persist workspaces.",
      });
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json(
        { error: "Supabase client unavailable." },
        { status: 500 }
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required to provision a live workspace." },
        { status: 401 }
      );
    }

    // Block invited employee/non-owner accounts from provisioning new ERP workspaces
    const createEligibility = await canUserCreateErpWorkspace(supabase, user.id);
    if (!createEligibility.allowed) {
      return NextResponse.json(
        {
          error:
            "Employee accounts cannot create new ERP workspaces. Use a separate business email to register your own company.",
        },
        { status: 403 }
      );
    }

    const { data: provisioned, error: rpcError } = await supabase.rpc(
      "provision_tenant_workspace",
      {
        p_name: validatedConfig.business.name,
        p_slug: baseSlug,
        p_industry: validatedConfig.business.industry,
        p_description: parsed.data.description,
        p_company_size: parsed.data.companySize,
        p_employee_count: validatedConfig.business.employeeCount,
        p_branch_count: validatedConfig.business.branchCount,
        p_departments: validatedConfig.business.departments,
        p_currency: validatedConfig.business.currency,
        p_logo_url: safeLogoUrl,
        p_brand_primary: validatedConfig.branding.primaryColor,
        p_brand_secondary: validatedConfig.branding.secondaryColor,
        p_config: validatedConfig,
        p_ai_provider: parsed.data.aiProvider,
        p_ai_model: parsed.data.aiModel,
        p_imports: parsed.data.imports,
      }
    );

    if (rpcError || !provisioned) {
      return NextResponse.json(
        { error: rpcError?.message ?? "Failed to create tenant workspace." },
        { status: 500 }
      );
    }

    const result = provisioned as {
      tenant_id: string;
      slug: string;
      config: unknown;
    };

    // Seed default IAM roles & auto-create named staff mentioned in onboarding prompt
    await ensureDefaultIamRolesSeeded(supabase, result.tenant_id);
    const extractedStaff = extractPeopleAndRolesFromPrompt(parsed.data.description);
    const createdStaff: Array<{ fullName: string; roleKey: string; email: string }> = [];

    for (const member of extractedStaff) {
      const empCode = generateDocNumber("EMP");
      const { data: insertedEmp } = await supabase
        .from("employees")
        .insert({
          tenant_id: result.tenant_id,
          employee_code: empCode,
          full_name: member.fullName,
          email: member.email,
          department: member.department,
          job_role: member.jobRole,
          rbac_role_key: member.roleKey,
          status: "active",
        })
        .select("id")
        .single();

      if (member.email && insertedEmp?.id) {
        const { tokenHash, expiresAtIso } = generateInvitationToken(7);
        await supabase.from("tenant_invitations").insert({
          tenant_id: result.tenant_id,
          email: member.email,
          role_key: member.roleKey,
          department: member.department,
          employee_id: insertedEmp.id,
          token_hash: tokenHash,
          status: "pending",
          invited_by: user.id,
          expires_at: expiresAtIso,
        });
      }

      createdStaff.push({
        fullName: member.fullName,
        roleKey: member.roleKey,
        email: member.email,
      });
    }

    logEvent({
      level: "info",
      event: "erp.provision.completed",
      route: "/api/erp/provision",
      tenantId: result.tenant_id,
      userId: user.id,
      metadata: {
        slug: result.slug,
        provider: parsed.data.aiProvider,
        autoCreatedStaffCount: createdStaff.length,
      },
    });

    return NextResponse.json({
      persisted: true,
      tenantId: result.tenant_id,
      slug: result.slug,
      config: result.config,
      createdStaff,
    });
  } catch (err) {
    logEvent({
      level: "error",
      event: "erp.provision.failed",
      route: "/api/erp/provision",
      error: err,
    });
    return NextResponse.json(
      { error: "Unable to provision ERP workspace." },
      { status: 500 }
    );
  }
}
