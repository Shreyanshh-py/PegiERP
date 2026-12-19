import { NextResponse } from "next/server";
import { z } from "zod";
import {
  hasContextPermission,
  requireTenantModuleAccess,
  resolveTenantContext,
} from "@/lib/tenant/context";
import {
  enforceDistributedRateLimit,
  generateDocNumber,
  jsonError,
  parseJsonBody,
} from "@/lib/erp/api-helpers";
import {
  calculateGstBreakdownMinor,
  toMinorUnits,
} from "@/lib/erp/money";
import {
  buildFinancialStatements,
  computeAgingBuckets,
  validateBalancedJournalLines,
  type LedgerAccountRow,
  type LedgerLineRow,
} from "@/lib/accounting/accounting-engine";
import { ensureTenantAccounting } from "@/lib/accounting/accounting-service";
import { validateErpConfig } from "@/lib/validation/erp-config";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const auth = await requireTenantModuleAccess(slug, "accounting", "read");
  if (!auth.ok) return jsonError(auth.error, auth.status);

  const { supabase, tenant } = auth.context;
  try {
    await ensureTenantAccounting(supabase, tenant.id);
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Failed to initialize accounting.",
      500
    );
  }

  const [
    accountsRes,
    bankAccountsRes,
    taxSettingsRes,
    taxRatesRes,
    fyRes,
    periodsRes,
    entriesRes,
    postedLinesRes,
    paymentsRes,
    expensesRes,
    notesRes,
    bankStmtRes,
    salesOpenRes,
    purchasesOpenRes,
  ] = await Promise.all([
    supabase
      .from("accounts")
      .select("id, code, name, account_type, sub_type, system_role, opening_balance_minor, is_system, is_active")
      .eq("tenant_id", tenant.id)
      .order("code", { ascending: true }),
    supabase
      .from("bank_accounts")
      .select("id, account_id, name, account_kind, bank_name, account_number_last4, ifsc_code, is_default, is_active")
      .eq("tenant_id", tenant.id)
      .order("is_default", { ascending: false }),
    supabase
      .from("tenant_tax_settings")
      .select("*")
      .eq("tenant_id", tenant.id)
      .maybeSingle(),
    supabase
      .from("tax_rates")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("rate_percent", { ascending: true }),
    supabase
      .from("fiscal_years")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("start_date", { ascending: false }),
    supabase
      .from("fiscal_periods")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("start_date", { ascending: true }),
    supabase
      .from("journal_entries")
      .select("id, entry_number, entry_date, status, source_type, source_id, reference, memo, total_debit_minor, total_credit_minor, reversed_entry_id, created_at, journal_lines(id, line_number, account_id, description, debit_minor, credit_minor, hsn_sac)")
      .eq("tenant_id", tenant.id)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(60),
    supabase
      .from("journal_lines")
      .select("account_id, debit_minor, credit_minor, journal_entries!inner(status)")
      .eq("tenant_id", tenant.id)
      .in("journal_entries.status", ["posted", "reversed"]),
    supabase
      .from("payments")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("payment_date", { ascending: false })
      .limit(60),
    supabase
      .from("expenses")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("expense_date", { ascending: false })
      .limit(60),
    supabase
      .from("credit_debit_notes")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("issue_date", { ascending: false })
      .limit(60),
    supabase
      .from("bank_statement_lines")
      .select("*")
      .eq("tenant_id", tenant.id)
      .order("txn_date", { ascending: false })
      .limit(80),
    supabase
      .from("sales_orders")
      .select("id, order_number, invoice_number, customer_id, customer_name, status, total_amount, due_date, created_at")
      .eq("tenant_id", tenant.id)
      .eq("status", "invoiced")
      .order("created_at", { ascending: false }),
    supabase
      .from("purchase_orders")
      .select("id, po_number, supplier_id, supplier_name, status, total_amount, expected_date, created_at")
      .eq("tenant_id", tenant.id)
      .in("status", ["approved", "received"])
      .order("created_at", { ascending: false }),
  ]);

  if (accountsRes.error) return jsonError(accountsRes.error.message, 500);

  const accounts = (accountsRes.data ?? []) as LedgerAccountRow[];
  const rawPostedLines = (postedLinesRes.data ?? []).map((row) => ({
    account_id: row.account_id as string,
    debit_minor: Number(row.debit_minor ?? 0),
    credit_minor: Number(row.credit_minor ?? 0),
  })) as LedgerLineRow[];

  const statements = buildFinancialStatements(accounts, rawPostedLines);

  // Cash flow summary from Cash & Bank COA accounts
  const cashBankAccountIds = new Set(
    accounts
      .filter((a) => a.system_role === "cash" || a.system_role === "bank")
      .map((a) => a.id)
  );
  let cashInflowMinor = 0;
  let cashOutflowMinor = 0;
  for (const line of rawPostedLines) {
    if (cashBankAccountIds.has(line.account_id)) {
      cashInflowMinor += line.debit_minor;
      cashOutflowMinor += line.credit_minor;
    }
  }

  // GST Tax Summary
  const findBalanceByRole = (role: string) =>
    statements.trialBalance.find((row) => {
      const acct = accounts.find((a) => a.id === row.accountId);
      return acct?.system_role === role;
    })?.netBalanceMinor ?? 0;

  const outputCgstMinor = findBalanceByRole("gst_output_cgst");
  const outputSgstMinor = findBalanceByRole("gst_output_sgst");
  const outputIgstMinor = findBalanceByRole("gst_output_igst");
  const inputGstCreditMinor = findBalanceByRole("gst_input_credit");
  const totalOutputGstMinor = outputCgstMinor + outputSgstMinor + outputIgstMinor;

  // Compute AR / AP allocations & aging
  const { data: allocationsData } = await supabase
    .from("payment_allocations")
    .select("target_type, target_id, amount_minor")
    .eq("tenant_id", tenant.id);

  const allocatedByTarget = new Map<string, number>();
  for (const alloc of allocationsData ?? []) {
    const key = `${alloc.target_type}:${alloc.target_id}`;
    allocatedByTarget.set(
      key,
      (allocatedByTarget.get(key) ?? 0) + Number(alloc.amount_minor ?? 0)
    );
  }

  const openReceivables = (salesOpenRes.data ?? []).map((so) => {
    const totalMinor = toMinorUnits(so.total_amount);
    const paidMinor = allocatedByTarget.get(`sales_order:${so.id}`) ?? 0;
    const outstandingMinor = Math.max(0, totalMinor - paidMinor);
    return {
      ...so,
      total_minor: totalMinor,
      paid_minor: paidMinor,
      outstanding_minor: outstandingMinor,
      dateIso: so.due_date || so.created_at,
    };
  });

  const openPayables = (purchasesOpenRes.data ?? []).map((po) => {
    const totalMinor = toMinorUnits(po.total_amount);
    const paidMinor = allocatedByTarget.get(`purchase_order:${po.id}`) ?? 0;
    const outstandingMinor = Math.max(0, totalMinor - paidMinor);
    return {
      ...po,
      total_minor: totalMinor,
      paid_minor: paidMinor,
      outstanding_minor: outstandingMinor,
      dateIso: po.expected_date || po.created_at,
    };
  });

  const arAging = computeAgingBuckets(
    openReceivables.map((r) => ({
      dateIso: r.dateIso,
      outstandingMinor: r.outstanding_minor,
    }))
  );
  const apAging = computeAgingBuckets(
    openPayables.map((p) => ({
      dateIso: p.dateIso,
      outstandingMinor: p.outstanding_minor,
    }))
  );

  return NextResponse.json({
    accounts,
    bankAccounts: bankAccountsRes.data ?? [],
    taxSettings: taxSettingsRes.data,
    taxRates: taxRatesRes.data ?? [],
    fiscalYears: fyRes.data ?? [],
    fiscalPeriods: periodsRes.data ?? [],
    journalEntries: entriesRes.data ?? [],
    payments: paymentsRes.data ?? [],
    expenses: expensesRes.data ?? [],
    creditDebitNotes: notesRes.data ?? [],
    bankStatementLines: bankStmtRes.data ?? [],
    openReceivables: openReceivables.filter((r) => r.outstanding_minor > 0),
    openPayables: openPayables.filter((p) => p.outstanding_minor > 0),
    statements,
    cashFlow: {
      inflowMinor: cashInflowMinor,
      outflowMinor: cashOutflowMinor,
      netCashFlowMinor: cashInflowMinor - cashOutflowMinor,
    },
    gstSummary: {
      outputCgstMinor,
      outputSgstMinor,
      outputIgstMinor,
      totalOutputGstMinor,
      inputGstCreditMinor,
      netGstPayableMinor: totalOutputGstMinor - inputGstCreditMinor,
    },
    arAging,
    apAging,
  });
}

const AccountingPostSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("activate_module"),
  }),
  z.object({
    action: z.literal("create_account"),
    code: z.string().trim().min(2).max(20),
    name: z.string().trim().min(2).max(100),
    accountType: z.enum(["asset", "liability", "equity", "income", "expense"]),
    subType: z.string().trim().max(60).default(""),
    openingBalance: z.coerce.number().default(0),
  }),
  z.object({
    action: z.literal("create_journal_entry"),
    entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reference: z.string().trim().max(80).default(""),
    memo: z.string().trim().min(2).max(300),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    lines: z
      .array(
        z.object({
          accountId: z.string().uuid(),
          description: z.string().trim().max(160).default(""),
          debit: z.coerce.number().min(0).default(0),
          credit: z.coerce.number().min(0).default(0),
          hsnSac: z.string().trim().max(24).default(""),
        })
      )
      .min(2)
      .max(50),
  }),
  z.object({
    action: z.literal("reverse_journal_entry"),
    entryId: z.string().uuid(),
    reason: z.string().trim().max(240).default("Audit correction reversal"),
  }),
  z.object({
    action: z.literal("record_payment"),
    direction: z.enum(["inbound", "outbound"]),
    partyType: z.enum(["customer", "supplier"]),
    partyId: z.string().uuid().nullable().optional(),
    partyName: z.string().trim().min(1).max(120),
    bankAccountId: z.string().uuid(),
    paymentMethod: z.enum([
      "upi",
      "neft_rtgs",
      "bank_transfer",
      "cash",
      "cheque",
      "card",
    ]),
    referenceNo: z.string().trim().max(80).default(""),
    paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amount: z.coerce.number().positive(),
    allocateOrderId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(300).default(""),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  }),
  z.object({
    action: z.literal("record_expense"),
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    vendorName: z.string().trim().min(1).max(120),
    categoryAccountId: z.string().uuid(),
    paidFromBankId: z.string().uuid(),
    subtotal: z.coerce.number().positive(),
    gstRate: z.coerce.number().min(0).max(28).default(0),
    hsnSac: z.string().trim().max(24).default(""),
    notes: z.string().trim().max(300).default(""),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  }),
  z.object({
    action: z.literal("record_note"),
    noteType: z.enum(["credit_note", "debit_note"]),
    partyType: z.enum(["customer", "supplier"]),
    partyId: z.string().uuid().nullable().optional(),
    partyName: z.string().trim().min(1).max(120),
    referenceOrderId: z.string().uuid().nullable().optional(),
    issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    subtotal: z.coerce.number().positive(),
    gstRate: z.coerce.number().min(0).max(28).default(18),
    supplyType: z.enum(["intra_state", "inter_state"]).default("intra_state"),
    reason: z.string().trim().min(2).max(240),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
  }),
  z.object({
    action: z.literal("create_bank_account"),
    name: z.string().trim().min(2).max(100),
    accountKind: z.enum(["bank", "cash", "upi"]),
    bankName: z.string().trim().max(100).default(""),
    accountNumberLast4: z.string().trim().max(8).default(""),
    ifscCode: z.string().trim().max(20).default(""),
  }),
  z.object({
    action: z.literal("add_bank_statement_line"),
    bankAccountId: z.string().uuid(),
    txnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    description: z.string().trim().min(2).max(200),
    reference: z.string().trim().max(80).default(""),
    amount: z.coerce.number().refine((v) => v !== 0, "Amount cannot be 0."),
  }),
  z.object({
    action: z.literal("reconcile_bank_line"),
    statementLineId: z.string().uuid(),
    matchedPaymentId: z.string().uuid().nullable().optional(),
    matchedJournalEntryId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("update_tax_settings"),
    legalName: z.string().trim().min(1).max(140),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine(
        (val) => val === "" || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
        "GSTIN must be a valid 15-character Indian GSTIN or blank."
      ),
    stateCode: z.string().trim().max(4).default(""),
    stateName: z.string().trim().max(60).default(""),
    invoicePrefix: z.string().trim().min(1).max(12).default("INV"),
    defaultGstRate: z.coerce.number().min(0).max(28).default(18),
  }),
  z.object({
    action: z.literal("toggle_fiscal_period"),
    periodId: z.string().uuid(),
    status: z.enum(["open", "closed"]),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const rl = await enforceDistributedRateLimit(
    request,
    { bucket: "api:w:accounting:write", limit: 60, windowMs: 60_000 },
    slug
  );
  if (rl) return rl;

  const parsed = await parseJsonBody(request, AccountingPostSchema);
  if (!parsed.ok) return parsed.response;

  const payload = parsed.data;

  // Special owner action to opt an existing workspace into the Accounting module
  if (payload.action === "activate_module") {
    const resolved = await resolveTenantContext(slug);
    if (!resolved.ok) return jsonError(resolved.error, resolved.status);
    if (resolved.context.roleKey !== "owner") {
      return jsonError("Only workspace owners can enable Finance & Accounting.", 403);
    }
    const { supabase, tenant, config, user } = resolved.context;
    await ensureTenantAccounting(supabase, tenant.id);

    if (!config.modules.includes("accounting")) {
      const nextModules = ["dashboard", "accounting", ...config.modules.filter((m) => m !== "dashboard")];
      const nextRoles = config.roles.map((role) =>
        role.key === "manager" && !role.permissions.includes("accounting:read")
          ? {
              ...role,
              permissions: [
                ...role.permissions,
                "accounting:read",
                "accounting:write",
                "accounting:approve",
              ],
            }
          : role
      );
      const validated = validateErpConfig({
        ...config,
        modules: nextModules,
        roles: nextRoles,
      });
      if (!validated.valid || !validated.config) {
        return jsonError(validated.errors[0] ?? "Failed to enable accounting.", 400);
      }

      const { data: latest } = await supabase
        .from("erp_configs")
        .select("version")
        .eq("tenant_id", tenant.id)
        .order("version", { ascending: false })
        .limit(1);
      const nextVersion = (latest?.[0]?.version ?? 1) + 1;

      const { error: draftErr } = await supabase.from("erp_configs").insert({
        tenant_id: tenant.id,
        version: nextVersion,
        status: "draft",
        schema_version: validated.config.schemaVersion,
        config: validated.config,
        ai_provider: "system",
        ai_model: "phase2-accounting",
        created_by: user.id,
      });
      if (draftErr) return jsonError(draftErr.message, 500);

      const { error: promoteErr } = await supabase.rpc(
        "promote_erp_config_version",
        {
          p_tenant_id: tenant.id,
          p_mode: "approve_draft",
          p_version: nextVersion,
          p_prompt_summary: "Activated Finance & Accounting module.",
          p_warehouse_additions: [],
        }
      );
      if (promoteErr) return jsonError(promoteErr.message, 500);
    }

    return NextResponse.json({ ok: true, activated: true });
  }

  const needsApprove =
    payload.action === "reverse_journal_entry" ||
    payload.action === "toggle_fiscal_period" ||
    payload.action === "record_payment" ||
    payload.action === "reconcile_bank_line";

  const auth = await requireTenantModuleAccess(
    slug,
    "accounting",
    needsApprove ? "approve" : "write"
  );
  if (!auth.ok) return jsonError(auth.error, auth.status);

  if (
    (payload.action === "reverse_journal_entry" ||
      payload.action === "toggle_fiscal_period") &&
    !hasContextPermission(auth.context, "accounting.journals.post", "accounting", "approve")
  ) {
    return jsonError("Missing `accounting.journals.post` permission.", 403);
  }
  if (
    (payload.action === "record_payment" ||
      payload.action === "reconcile_bank_line") &&
    !hasContextPermission(auth.context, "accounting.payments.approve", "accounting", "approve")
  ) {
    return jsonError("Missing `accounting.payments.approve` permission.", 403);
  }

  const { supabase, tenant, user } = auth.context;
  await ensureTenantAccounting(supabase, tenant.id);

  switch (payload.action) {
    case "create_account": {
      const openingMinor = toMinorUnits(payload.openingBalance);
      const { data, error } = await supabase
        .from("accounts")
        .insert({
          tenant_id: tenant.id,
          code: payload.code.toUpperCase(),
          name: payload.name,
          account_type: payload.accountType,
          sub_type: payload.subType,
          opening_balance_minor: openingMinor,
          is_system: false,
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ account: data }, { status: 201 });
    }

    case "create_journal_entry": {
      const linesMinor = payload.lines.map((l) => ({
        accountId: l.accountId,
        description: l.description,
        debitMinor: toMinorUnits(l.debit),
        creditMinor: toMinorUnits(l.credit),
        hsnSac: l.hsnSac,
      }));
      const check = validateBalancedJournalLines(linesMinor);
      if (!check.valid) return jsonError(check.error ?? "Invalid journal entry.", 400);

      const { data, error } = await supabase.rpc("post_journal_entry", {
        p_tenant_id: tenant.id,
        p_entry_date: payload.entryDate,
        p_source_type: "manual",
        p_source_id: null,
        p_reference: payload.reference,
        p_memo: payload.memo,
        p_lines: linesMinor.map((l) => ({
          account_id: l.accountId,
          description: l.description,
          debit_minor: l.debitMinor,
          credit_minor: l.creditMinor,
          hsn_sac: l.hsnSac,
        })),
        p_idempotency_key: payload.idempotencyKey ?? null,
      });
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ journalEntry: data }, { status: 201 });
    }

    case "reverse_journal_entry": {
      const { data, error } = await supabase.rpc("reverse_journal_entry", {
        p_tenant_id: tenant.id,
        p_entry_id: payload.entryId,
        p_reason: payload.reason,
      });
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ reversal: data });
    }

    case "record_payment": {
      const amountMinor = toMinorUnits(payload.amount);
      const { data, error } = await supabase.rpc("record_accounting_payment", {
        p_tenant_id: tenant.id,
        p_direction: payload.direction,
        p_party_type: payload.partyType,
        p_party_id: payload.partyId ?? null,
        p_party_name: payload.partyName,
        p_bank_account_id: payload.bankAccountId,
        p_payment_method: payload.paymentMethod,
        p_reference_no: payload.referenceNo,
        p_payment_date: payload.paymentDate,
        p_amount_minor: amountMinor,
        p_allocate_order_id: payload.allocateOrderId ?? null,
        p_notes: payload.notes,
        p_idempotency_key: payload.idempotencyKey ?? null,
      });
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ payment: data }, { status: 201 });
    }

    case "record_expense": {
      const subtotalMinor = toMinorUnits(payload.subtotal);
      const gst = calculateGstBreakdownMinor({
        subtotalMinor,
        gstRatePercent: payload.gstRate,
        supplyType: "intra_state",
      });

      const [{ data: bank }, { data: inputGstAcct }] = await Promise.all([
        supabase
          .from("bank_accounts")
          .select("id, account_id, name")
          .eq("id", payload.paidFromBankId)
          .eq("tenant_id", tenant.id)
          .single(),
        supabase
          .from("accounts")
          .select("id")
          .eq("tenant_id", tenant.id)
          .eq("system_role", "gst_input_credit")
          .maybeSingle(),
      ]);

      if (!bank) return jsonError("Selected payment bank/cash account not found.", 404);

      const expenseNumber = generateDocNumber("EXP");
      const jeLines: Record<string, unknown>[] = [
        {
          account_id: payload.categoryAccountId,
          description: `Expense: ${payload.vendorName}`,
          debit_minor: subtotalMinor,
          credit_minor: 0,
          hsn_sac: payload.hsnSac,
        },
      ];
      if (gst.totalTaxMinor > 0 && inputGstAcct?.id) {
        jeLines.push({
          account_id: inputGstAcct.id,
          description: `Input GST (${payload.gstRate}%) — ${expenseNumber}`,
          debit_minor: gst.totalTaxMinor,
          credit_minor: 0,
          hsn_sac: payload.hsnSac,
        });
      }
      const totalOutflowMinor =
        gst.totalTaxMinor > 0 && inputGstAcct?.id
          ? gst.grandTotalMinor
          : subtotalMinor;
      jeLines.push({
        account_id: bank.account_id,
        description: `Paid via ${bank.name}`,
        debit_minor: 0,
        credit_minor: totalOutflowMinor,
      });

      const { data: jeRes, error: jeErr } = await supabase.rpc(
        "post_journal_entry",
        {
          p_tenant_id: tenant.id,
          p_entry_date: payload.expenseDate,
          p_source_type: "expense",
          p_source_id: null,
          p_reference: expenseNumber,
          p_memo: `Expense ${expenseNumber} — ${payload.vendorName}`,
          p_lines: jeLines,
          p_idempotency_key: payload.idempotencyKey
            ? `exp_je:${payload.idempotencyKey}`
            : null,
        }
      );
      if (jeErr) return jsonError(jeErr.message, 400);

      const jeId = (jeRes as { journal_entry_id: string }).journal_entry_id;
      const { data: expense, error: expErr } = await supabase
        .from("expenses")
        .insert({
          tenant_id: tenant.id,
          expense_number: expenseNumber,
          expense_date: payload.expenseDate,
          vendor_name: payload.vendorName,
          category_account_id: payload.categoryAccountId,
          paid_from_bank_id: payload.paidFromBankId,
          subtotal_minor: subtotalMinor,
          tax_minor: totalOutflowMinor - subtotalMinor,
          total_minor: totalOutflowMinor,
          gst_rate: payload.gstRate,
          hsn_sac: payload.hsnSac,
          notes: payload.notes,
          status: "posted",
          journal_entry_id: jeId,
          idempotency_key: payload.idempotencyKey ?? null,
          created_by: user.id,
        })
        .select("*")
        .single();
      if (expErr) return jsonError(expErr.message, 400);

      return NextResponse.json({ expense }, { status: 201 });
    }

    case "record_note": {
      const subtotalMinor = toMinorUnits(payload.subtotal);
      const gst = calculateGstBreakdownMinor({
        subtotalMinor,
        gstRatePercent: payload.gstRate,
        supplyType: payload.supplyType,
      });

      const { data: sysAccounts } = await supabase
        .from("accounts")
        .select("id, system_role")
        .eq("tenant_id", tenant.id)
        .not("system_role", "is", null);

      const sysMap = new Map<string, string>();
      for (const row of sysAccounts ?? []) {
        if (row.system_role) sysMap.set(row.system_role, row.id);
      }

      const noteNumber = generateDocNumber(
        payload.noteType === "credit_note" ? "CN" : "DN"
      );
      const jeLines: Record<string, unknown>[] = [];

      if (payload.noteType === "credit_note") {
        const salesId = sysMap.get("sales_revenue");
        const arId = sysMap.get("accounts_receivable");
        const cgstId = sysMap.get("gst_output_cgst");
        const sgstId = sysMap.get("gst_output_sgst");
        const igstId = sysMap.get("gst_output_igst");
        if (!salesId || !arId) {
          return jsonError("Missing Sales Revenue or Accounts Receivable account.", 500);
        }

        jeLines.push({
          account_id: salesId,
          description: `Credit Note ${noteNumber}: ${payload.reason}`,
          debit_minor: subtotalMinor,
          credit_minor: 0,
        });
        if (gst.cgstMinor > 0 && gst.sgstMinor > 0 && cgstId && sgstId) {
          jeLines.push(
            {
              account_id: cgstId,
              description: `CGST reversal (${noteNumber})`,
              debit_minor: gst.cgstMinor,
              credit_minor: 0,
            },
            {
              account_id: sgstId,
              description: `SGST reversal (${noteNumber})`,
              debit_minor: gst.sgstMinor,
              credit_minor: 0,
            }
          );
        } else if (gst.igstMinor > 0 && igstId) {
          jeLines.push({
            account_id: igstId,
            description: `IGST reversal (${noteNumber})`,
            debit_minor: gst.igstMinor,
            credit_minor: 0,
          });
        }
        const totalCreditAr = jeLines.reduce(
          (sum, l) => sum + Number(l.debit_minor ?? 0),
          0
        );
        jeLines.push({
          account_id: arId,
          description: `Credit Note to ${payload.partyName}`,
          debit_minor: 0,
          credit_minor: totalCreditAr,
          contact_type: "customer",
          contact_id: payload.partyId ?? null,
        });
      } else {
        const apId = sysMap.get("accounts_payable");
        const invId = sysMap.get("inventory") ?? sysMap.get("cogs");
        const inputGstId = sysMap.get("gst_input_credit");
        if (!apId || !invId) {
          return jsonError("Missing AP or Inventory account.", 500);
        }
        const creditLines: Record<string, unknown>[] = [
          {
            account_id: invId,
            description: `Debit Note ${noteNumber}: ${payload.reason}`,
            debit_minor: 0,
            credit_minor: subtotalMinor,
          },
        ];
        if (gst.totalTaxMinor > 0 && inputGstId) {
          creditLines.push({
            account_id: inputGstId,
            description: `Input GST adjustment (${noteNumber})`,
            debit_minor: 0,
            credit_minor: gst.totalTaxMinor,
          });
        }
        const totalDebitAp = creditLines.reduce(
          (sum, l) => sum + Number(l.credit_minor ?? 0),
          0
        );
        jeLines.push(
          {
            account_id: apId,
            description: `Debit Note to ${payload.partyName}`,
            debit_minor: totalDebitAp,
            credit_minor: 0,
            contact_type: "supplier",
            contact_id: payload.partyId ?? null,
          },
          ...creditLines
        );
      }

      const { data: jeRes, error: jeErr } = await supabase.rpc(
        "post_journal_entry",
        {
          p_tenant_id: tenant.id,
          p_entry_date: payload.issueDate,
          p_source_type: payload.noteType,
          p_source_id: payload.referenceOrderId ?? null,
          p_reference: noteNumber,
          p_memo: `${payload.noteType === "credit_note" ? "Credit Note" : "Debit Note"} ${noteNumber} — ${payload.partyName}`,
          p_lines: jeLines,
          p_idempotency_key: payload.idempotencyKey
            ? `note_je:${payload.idempotencyKey}`
            : null,
        }
      );
      if (jeErr) return jsonError(jeErr.message, 400);

      const jeId = (jeRes as { journal_entry_id: string }).journal_entry_id;
      const { data: note, error: noteErr } = await supabase
        .from("credit_debit_notes")
        .insert({
          tenant_id: tenant.id,
          note_number: noteNumber,
          note_type: payload.noteType,
          party_type: payload.partyType,
          party_id: payload.partyId ?? null,
          party_name: payload.partyName,
          reference_order_id: payload.referenceOrderId ?? null,
          issue_date: payload.issueDate,
          subtotal_minor: subtotalMinor,
          tax_minor: gst.totalTaxMinor,
          total_minor: gst.grandTotalMinor,
          gst_rate: payload.gstRate,
          supply_type: payload.supplyType,
          reason: payload.reason,
          status: "posted",
          journal_entry_id: jeId,
          idempotency_key: payload.idempotencyKey ?? null,
          created_by: user.id,
        })
        .select("*")
        .single();
      if (noteErr) return jsonError(noteErr.message, 400);

      return NextResponse.json({ note }, { status: 201 });
    }

    case "create_bank_account": {
      const targetRole = payload.accountKind === "cash" ? "cash" : "bank";
      const { data: coa } = await supabase
        .from("accounts")
        .select("id")
        .eq("tenant_id", tenant.id)
        .eq("system_role", targetRole)
        .limit(1)
        .single();

      if (!coa) return jsonError("Control cash/bank COA account missing.", 500);

      const { data, error } = await supabase
        .from("bank_accounts")
        .insert({
          tenant_id: tenant.id,
          account_id: coa.id,
          name: payload.name,
          account_kind: payload.accountKind,
          bank_name: payload.bankName,
          account_number_last4: payload.accountNumberLast4,
          ifsc_code: payload.ifscCode.toUpperCase(),
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ bankAccount: data }, { status: 201 });
    }

    case "add_bank_statement_line": {
      const { data, error } = await supabase
        .from("bank_statement_lines")
        .insert({
          tenant_id: tenant.id,
          bank_account_id: payload.bankAccountId,
          txn_date: payload.txnDate,
          description: payload.description,
          reference: payload.reference,
          amount_minor: toMinorUnits(payload.amount),
        })
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ statementLine: data }, { status: 201 });
    }

    case "reconcile_bank_line": {
      const { data, error } = await supabase
        .from("bank_statement_lines")
        .update({
          reconciled: true,
          matched_payment_id: payload.matchedPaymentId ?? null,
          matched_journal_entry_id: payload.matchedJournalEntryId ?? null,
          reconciled_at: new Date().toISOString(),
          reconciled_by: user.id,
        })
        .eq("id", payload.statementLineId)
        .eq("tenant_id", tenant.id)
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ statementLine: data });
    }

    case "update_tax_settings": {
      const { data, error } = await supabase
        .from("tenant_tax_settings")
        .upsert(
          {
            tenant_id: tenant.id,
            legal_name: payload.legalName,
            gstin: payload.gstin,
            state_code: payload.stateCode,
            state_name: payload.stateName,
            invoice_prefix: payload.invoicePrefix.toUpperCase(),
            default_gst_rate: payload.defaultGstRate,
          },
          { onConflict: "tenant_id" }
        )
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ taxSettings: data });
    }

    case "toggle_fiscal_period": {
      const { data, error } = await supabase
        .from("fiscal_periods")
        .update({
          status: payload.status,
          closed_at: payload.status === "closed" ? new Date().toISOString() : null,
          closed_by: payload.status === "closed" ? user.id : null,
        })
        .eq("id", payload.periodId)
        .eq("tenant_id", tenant.id)
        .select("*")
        .single();
      if (error) return jsonError(error.message, 400);
      return NextResponse.json({ period: data });
    }
  }
}
