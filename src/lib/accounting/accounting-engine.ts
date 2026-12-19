import { fromMinorUnits } from "../erp/money.ts";

export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

export interface LedgerAccountRow {
  id: string;
  code: string;
  name: string;
  account_type: AccountType;
  sub_type: string;
  system_role: string | null;
  opening_balance_minor: number;
  is_active: boolean;
}

export interface LedgerLineRow {
  account_id: string;
  debit_minor: number;
  credit_minor: number;
}

export interface JournalDraftLine {
  accountId: string;
  description: string;
  debitMinor: number;
  creditMinor: number;
}

export function validateBalancedJournalLines(lines: readonly JournalDraftLine[]): {
  valid: boolean;
  totalDebitMinor: number;
  totalCreditMinor: number;
  error?: string;
} {
  if (lines.length < 2) {
    return {
      valid: false,
      totalDebitMinor: 0,
      totalCreditMinor: 0,
      error: "A double-entry journal requires at least 2 lines.",
    };
  }

  let totalDebitMinor = 0;
  let totalCreditMinor = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const d = Math.round(line.debitMinor);
    const c = Math.round(line.creditMinor);

    if (d < 0 || c < 0) {
      return {
        valid: false,
        totalDebitMinor,
        totalCreditMinor,
        error: `Line ${i + 1}: Debit and credit cannot be negative.`,
      };
    }
    if ((d > 0 && c > 0) || (d === 0 && c === 0)) {
      return {
        valid: false,
        totalDebitMinor,
        totalCreditMinor,
        error: `Line ${i + 1}: Enter either a positive debit or a positive credit.`,
      };
    }

    totalDebitMinor += d;
    totalCreditMinor += c;
  }

  if (totalDebitMinor <= 0 || totalDebitMinor !== totalCreditMinor) {
    return {
      valid: false,
      totalDebitMinor,
      totalCreditMinor,
      error: `Entry is unbalanced (Debits ${fromMinorUnits(totalDebitMinor).toFixed(2)} != Credits ${fromMinorUnits(totalCreditMinor).toFixed(2)}).`,
    };
  }

  return {
    valid: true,
    totalDebitMinor,
    totalCreditMinor,
  };
}

export interface TrialBalanceAccountRow {
  accountId: string;
  code: string;
  name: string;
  accountType: AccountType;
  subType: string;
  debitMinor: number;
  creditMinor: number;
  netBalanceMinor: number;
  debitBalanceMinor: number;
  creditBalanceMinor: number;
}

export interface FinancialStatementsSummary {
  trialBalance: TrialBalanceAccountRow[];
  trialTotalDebitMinor: number;
  trialTotalCreditMinor: number;
  trialBalanced: boolean;
  profitAndLoss: {
    incomeRows: TrialBalanceAccountRow[];
    expenseRows: TrialBalanceAccountRow[];
    totalIncomeMinor: number;
    totalExpenseMinor: number;
    netProfitMinor: number;
  };
  balanceSheet: {
    assetRows: TrialBalanceAccountRow[];
    liabilityRows: TrialBalanceAccountRow[];
    equityRows: TrialBalanceAccountRow[];
    totalAssetsMinor: number;
    totalLiabilitiesMinor: number;
    totalEquityWithRetainedMinor: number;
    balanced: boolean;
  };
}

export function buildFinancialStatements(
  accounts: readonly LedgerAccountRow[],
  lines: readonly LedgerLineRow[]
): FinancialStatementsSummary {
  const agg = new Map<string, { debit: number; credit: number }>();

  for (const acct of accounts) {
    const opening = Math.round(acct.opening_balance_minor || 0);
    // Debit-normal (asset/expense): positive opening => debit; Credit-normal: positive opening => credit
    const isDebitNormal =
      acct.account_type === "asset" || acct.account_type === "expense";
    agg.set(acct.id, {
      debit: opening > 0 && isDebitNormal ? opening : opening < 0 && !isDebitNormal ? Math.abs(opening) : 0,
      credit: opening > 0 && !isDebitNormal ? opening : opening < 0 && isDebitNormal ? Math.abs(opening) : 0,
    });
  }

  for (const line of lines) {
    const prev = agg.get(line.account_id) ?? { debit: 0, credit: 0 };
    prev.debit += Math.round(line.debit_minor || 0);
    prev.credit += Math.round(line.credit_minor || 0);
    agg.set(line.account_id, prev);
  }

  const trialBalance: TrialBalanceAccountRow[] = [];
  let trialTotalDebitMinor = 0;
  let trialTotalCreditMinor = 0;

  const sortedAccounts = [...accounts].sort((a, b) =>
    a.code.localeCompare(b.code)
  );

  for (const acct of sortedAccounts) {
    const totals = agg.get(acct.id) ?? { debit: 0, credit: 0 };
    const isDebitNormal =
      acct.account_type === "asset" || acct.account_type === "expense";
    const netSignedDebitMinusCredit = totals.debit - totals.credit;
    const netBalanceMinor = isDebitNormal
      ? netSignedDebitMinusCredit
      : -netSignedDebitMinusCredit;

    const debitBalanceMinor =
      netSignedDebitMinusCredit > 0 ? netSignedDebitMinusCredit : 0;
    const creditBalanceMinor =
      netSignedDebitMinusCredit < 0 ? Math.abs(netSignedDebitMinusCredit) : 0;

    trialTotalDebitMinor += debitBalanceMinor;
    trialTotalCreditMinor += creditBalanceMinor;

    trialBalance.push({
      accountId: acct.id,
      code: acct.code,
      name: acct.name,
      accountType: acct.account_type,
      subType: acct.sub_type,
      debitMinor: totals.debit,
      creditMinor: totals.credit,
      netBalanceMinor,
      debitBalanceMinor,
      creditBalanceMinor,
    });
  }

  const incomeRows = trialBalance.filter((r) => r.accountType === "income");
  const expenseRows = trialBalance.filter((r) => r.accountType === "expense");
  const totalIncomeMinor = incomeRows.reduce(
    (sum, r) => sum + r.netBalanceMinor,
    0
  );
  const totalExpenseMinor = expenseRows.reduce(
    (sum, r) => sum + r.netBalanceMinor,
    0
  );
  const netProfitMinor = totalIncomeMinor - totalExpenseMinor;

  const assetRows = trialBalance.filter((r) => r.accountType === "asset");
  const liabilityRows = trialBalance.filter((r) => r.accountType === "liability");
  const equityRows = trialBalance.filter((r) => r.accountType === "equity");

  const totalAssetsMinor = assetRows.reduce(
    (sum, r) => sum + r.netBalanceMinor,
    0
  );
  const totalLiabilitiesMinor = liabilityRows.reduce(
    (sum, r) => sum + r.netBalanceMinor,
    0
  );
  const baseEquityMinor = equityRows.reduce(
    (sum, r) => sum + r.netBalanceMinor,
    0
  );
  const totalEquityWithRetainedMinor = baseEquityMinor + netProfitMinor;

  return {
    trialBalance,
    trialTotalDebitMinor,
    trialTotalCreditMinor,
    trialBalanced: trialTotalDebitMinor === trialTotalCreditMinor,
    profitAndLoss: {
      incomeRows,
      expenseRows,
      totalIncomeMinor,
      totalExpenseMinor,
      netProfitMinor,
    },
    balanceSheet: {
      assetRows,
      liabilityRows,
      equityRows,
      totalAssetsMinor,
      totalLiabilitiesMinor,
      totalEquityWithRetainedMinor,
      balanced:
        totalAssetsMinor === totalLiabilitiesMinor + totalEquityWithRetainedMinor,
    },
  };
}

export interface AgingBuckets {
  current0To30Minor: number;
  days31To60Minor: number;
  days61To90Minor: number;
  over90Minor: number;
  totalOutstandingMinor: number;
}

export function computeAgingBuckets(
  items: readonly { dateIso: string; outstandingMinor: number }[],
  asOfDateMs = Date.now()
): AgingBuckets {
  let current0To30Minor = 0;
  let days31To60Minor = 0;
  let days61To90Minor = 0;
  let over90Minor = 0;

  for (const item of items) {
    if (item.outstandingMinor <= 0) continue;
    const itemMs = new Date(item.dateIso).getTime();
    const ageDays = Number.isFinite(itemMs)
      ? Math.max(0, Math.floor((asOfDateMs - itemMs) / 86_400_000))
      : 0;

    if (ageDays <= 30) current0To30Minor += item.outstandingMinor;
    else if (ageDays <= 60) days31To60Minor += item.outstandingMinor;
    else if (ageDays <= 90) days61To90Minor += item.outstandingMinor;
    else over90Minor += item.outstandingMinor;
  }

  return {
    current0To30Minor,
    days31To60Minor,
    days61To90Minor,
    over90Minor,
    totalOutstandingMinor:
      current0To30Minor + days31To60Minor + days61To90Minor + over90Minor,
  };
}
