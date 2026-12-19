import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildFinancialStatements,
  computeAgingBuckets,
  validateBalancedJournalLines,
  type LedgerAccountRow,
  type LedgerLineRow,
} from "../accounting/accounting-engine.ts";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";
import { CORE_MODULE_IDS, validateErpConfig } from "../validation/erp-config.ts";

describe("Phase 2 Double-Entry Journal Validation", () => {
  it("accepts balanced multi-line journals and rejects unbalanced or invalid lines", () => {
    const valid = validateBalancedJournalLines([
      { accountId: "a1", description: "AR", debitMinor: 118000, creditMinor: 0 },
      { accountId: "a2", description: "Sales", debitMinor: 0, creditMinor: 100000 },
      { accountId: "a3", description: "CGST", debitMinor: 0, creditMinor: 9000 },
      { accountId: "a4", description: "SGST", debitMinor: 0, creditMinor: 9000 },
    ]);
    assert.equal(valid.valid, true);
    assert.equal(valid.totalDebitMinor, 118000);
    assert.equal(valid.totalCreditMinor, 118000);

    const unbalanced = validateBalancedJournalLines([
      { accountId: "a1", description: "AR", debitMinor: 118000, creditMinor: 0 },
      { accountId: "a2", description: "Sales", debitMinor: 0, creditMinor: 100000 },
    ]);
    assert.equal(unbalanced.valid, false);

    const bothPositive = validateBalancedJournalLines([
      { accountId: "a1", description: "Bad", debitMinor: 100, creditMinor: 100 },
      { accountId: "a2", description: "Zero", debitMinor: 0, creditMinor: 0 },
    ]);
    assert.equal(bothPositive.valid, false);
  });
});

describe("Phase 2 Financial Statements & Aging Engine", () => {
  it("computes balanced Trial Balance, P&L, and Balance Sheet from posted lines", () => {
    const accounts: LedgerAccountRow[] = [
      { id: "bank", code: "1010", name: "Bank", account_type: "asset", sub_type: "Cash", system_role: "bank", opening_balance_minor: 500000, is_active: true },
      { id: "ar", code: "1100", name: "Accounts Receivable", account_type: "asset", sub_type: "AR", system_role: "accounts_receivable", opening_balance_minor: 0, is_active: true },
      { id: "input_gst", code: "1300", name: "Input GST", account_type: "asset", sub_type: "Tax", system_role: "gst_input_credit", opening_balance_minor: 0, is_active: true },
      { id: "cgst", code: "2110", name: "Output CGST", account_type: "liability", sub_type: "Tax", system_role: "gst_output_cgst", opening_balance_minor: 0, is_active: true },
      { id: "sgst", code: "2120", name: "Output SGST", account_type: "liability", sub_type: "Tax", system_role: "gst_output_sgst", opening_balance_minor: 0, is_active: true },
      { id: "equity", code: "3000", name: "Owner Equity", account_type: "equity", sub_type: "Equity", system_role: "owners_equity", opening_balance_minor: 500000, is_active: true },
      { id: "sales", code: "4000", name: "Sales Revenue", account_type: "income", sub_type: "Income", system_role: "sales_revenue", opening_balance_minor: 0, is_active: true },
      { id: "exp", code: "5100", name: "Admin Expense", account_type: "expense", sub_type: "Expense", system_role: "operating_expense", opening_balance_minor: 0, is_active: true },
    ];

    const lines: LedgerLineRow[] = [
      // Invoice: Rs. 10,000 + 18% GST = Rs. 11,800
      { account_id: "ar", debit_minor: 1180000, credit_minor: 0 },
      { account_id: "sales", debit_minor: 0, credit_minor: 1000000 },
      { account_id: "cgst", debit_minor: 0, credit_minor: 90000 },
      { account_id: "sgst", debit_minor: 0, credit_minor: 90000 },
      // Customer Receipt: Rs. 11,800
      { account_id: "bank", debit_minor: 1180000, credit_minor: 0 },
      { account_id: "ar", debit_minor: 0, credit_minor: 1180000 },
      // Expense: Rs. 2,000 + 18% Input GST = Rs. 2,360
      { account_id: "exp", debit_minor: 200000, credit_minor: 0 },
      { account_id: "input_gst", debit_minor: 36000, credit_minor: 0 },
      { account_id: "bank", debit_minor: 0, credit_minor: 236000 },
    ];

    const statements = buildFinancialStatements(accounts, lines);

    assert.equal(statements.trialBalanced, true);
    assert.equal(statements.trialTotalDebitMinor, statements.trialTotalCreditMinor);
    assert.equal(statements.profitAndLoss.totalIncomeMinor, 1000000);
    assert.equal(statements.profitAndLoss.totalExpenseMinor, 200000);
    assert.equal(statements.profitAndLoss.netProfitMinor, 800000);
    assert.equal(statements.balanceSheet.balanced, true);
    // Bank: 5,000 + 11,800 - 2,360 = 14,440; Input GST: 360 => Total Assets = 14,800 (1,480,000 minor)
    assert.equal(statements.balanceSheet.totalAssetsMinor, 1480000);
    // Liabilities: 1,800 (180,000); Equity: 5,000 + 8,000 profit = 13,000 (1,300,000) => 1,480,000
    assert.equal(statements.balanceSheet.totalLiabilitiesMinor, 180000);
    assert.equal(statements.balanceSheet.totalEquityWithRetainedMinor, 1300000);
  });

  it("assigns overdue invoices accurately to aging buckets", () => {
    const now = Date.UTC(2026, 11, 18); // 2026-12-18
    const aging = computeAgingBuckets(
      [
        { dateIso: "2026-12-10", outstandingMinor: 10000 }, // 8d -> 0-30
        { dateIso: "2026-11-05", outstandingMinor: 20000 }, // 43d -> 31-60
        { dateIso: "2026-10-01", outstandingMinor: 30000 }, // 78d -> 61-90
        { dateIso: "2026-08-01", outstandingMinor: 40000 }, // 139d -> 90+
        { dateIso: "2026-07-01", outstandingMinor: 0 }, // ignored
      ],
      now
    );

    assert.equal(aging.current0To30Minor, 10000);
    assert.equal(aging.days31To60Minor, 20000);
    assert.equal(aging.days61To90Minor, 30000);
    assert.equal(aging.over90Minor, 40000);
    assert.equal(aging.totalOutstandingMinor, 100000);
  });

  it("includes accounting cleanly in CORE_MODULE_IDS and validated blueprints", () => {
    assert.ok(CORE_MODULE_IDS.includes("accounting"));
    const cfg = buildDeterministicConfig({
      businessName: "Vardhman Traders",
      industry: "Wholesale Distribution",
      category: "retail",
      description: "Wholesale FMCG distributor needing GST accounting and multi-godown tracking.",
      employeeCount: 18,
      branchCount: 2,
      departments: ["Accounts", "Warehouse", "Sales"],
      currency: "INR",
    });

    assert.ok(cfg.modules.includes("accounting"));
    const validation = validateErpConfig(cfg);
    assert.equal(validation.valid, true);
  });
});
