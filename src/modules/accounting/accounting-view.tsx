"use client";

import { useMemo, useState } from "react";
import type { ErpConfig } from "@/lib/validation/erp-config";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { fromMinorUnits } from "@/lib/erp/money";
import type {
  AgingBuckets,
  FinancialStatementsSummary,
  LedgerAccountRow,
} from "@/lib/accounting/accounting-engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface BankAccountRow {
  id: string;
  account_id: string;
  name: string;
  account_kind: string;
  bank_name: string;
  account_number_last4: string;
  ifsc_code: string;
  is_default: boolean;
}

interface JournalEntryRow {
  id: string;
  entry_number: string;
  entry_date: string;
  status: "draft" | "posted" | "reversed";
  source_type: string;
  reference: string;
  memo: string;
  total_debit_minor: number;
  total_credit_minor: number;
  journal_lines?: {
    id: string;
    line_number: number;
    account_id: string;
    description: string;
    debit_minor: number;
    credit_minor: number;
  }[];
}

interface PaymentRow {
  id: string;
  payment_number: string;
  direction: "inbound" | "outbound";
  party_type: string;
  party_name: string;
  payment_method: string;
  reference_no: string;
  payment_date: string;
  amount_minor: number;
  allocated_minor: number;
  status: string;
}

interface ExpenseRow {
  id: string;
  expense_number: string;
  expense_date: string;
  vendor_name: string;
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  gst_rate: number;
  hsn_sac: string;
}

interface CreditDebitNoteRow {
  id: string;
  note_number: string;
  note_type: "credit_note" | "debit_note";
  party_name: string;
  issue_date: string;
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  reason: string;
}

interface BankStatementLineRow {
  id: string;
  bank_account_id: string;
  txn_date: string;
  description: string;
  reference: string;
  amount_minor: number;
  reconciled: boolean;
}

interface FiscalPeriodRow {
  id: string;
  label: string;
  start_date: string;
  end_date: string;
  status: "open" | "closed";
}

interface TaxSettingsRow {
  legal_name: string;
  gstin: string;
  state_code: string;
  state_name: string;
  invoice_prefix: string;
  default_gst_rate: number;
}

interface OpenDocRow {
  id: string;
  order_number?: string;
  invoice_number?: string | null;
  po_number?: string;
  customer_name?: string;
  supplier_name?: string;
  total_minor: number;
  paid_minor: number;
  outstanding_minor: number;
}

interface AccountingPayload {
  accounts: LedgerAccountRow[];
  bankAccounts: BankAccountRow[];
  taxSettings: TaxSettingsRow | null;
  fiscalPeriods: FiscalPeriodRow[];
  journalEntries: JournalEntryRow[];
  payments: PaymentRow[];
  expenses: ExpenseRow[];
  creditDebitNotes: CreditDebitNoteRow[];
  bankStatementLines: BankStatementLineRow[];
  openReceivables: OpenDocRow[];
  openPayables: OpenDocRow[];
  statements: FinancialStatementsSummary;
  cashFlow: {
    inflowMinor: number;
    outflowMinor: number;
    netCashFlowMinor: number;
  };
  gstSummary: {
    outputCgstMinor: number;
    outputSgstMinor: number;
    outputIgstMinor: number;
    totalOutputGstMinor: number;
    inputGstCreditMinor: number;
    netGstPayableMinor: number;
  };
  arAging: AgingBuckets;
  apAging: AgingBuckets;
}

type AccountingTab =
  | "overview"
  | "journals"
  | "payments"
  | "expenses"
  | "notes"
  | "banking"
  | "coa"
  | "statements"
  | "tax";

const ACCOUNTING_TABS: { id: AccountingTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "journals", label: "Journal Entries" },
  { id: "payments", label: "Payments & AR/AP" },
  { id: "expenses", label: "Expenses" },
  { id: "notes", label: "Credit / Debit Notes" },
  { id: "banking", label: "Bank & Recon" },
  { id: "coa", label: "Chart of Accounts" },
  { id: "statements", label: "Statements" },
  { id: "tax", label: "GST & Periods" },
];

function fmtMinor(minor: number, currency: string) {
  return `${currency} ${fromMinorUnits(minor).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function AccountingView({
  slug,
  config,
  canWrite,
  canApprove,
}: {
  slug: string;
  config: ErpConfig;
  canWrite: boolean;
  canApprove: boolean;
}) {
  const currency = config.business.currency;
  const { data, loading, error, setError, reload } =
    useErpResource<AccountingPayload>(`/api/w/${slug}/accounting`);

  const [tab, setTab] = useState<AccountingTab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Manual Journal Entry composer
  const todayIso = new Date().toISOString().slice(0, 10);
  const [jeDate, setJeDate] = useState(todayIso);
  const [jeReference, setJeReference] = useState("");
  const [jeMemo, setJeMemo] = useState("");
  const [jeLines, setJeLines] = useState([
    { accountId: "", description: "", debit: "", credit: "" },
    { accountId: "", description: "", debit: "", credit: "" },
  ]);

  // Payment composer
  const [payDirection, setPayDirection] = useState<"inbound" | "outbound">("inbound");
  const [payPartyName, setPayPartyName] = useState("");
  const [payBankId, setPayBankId] = useState("");
  const [payMethod, setPayMethod] = useState<"upi" | "neft_rtgs" | "bank_transfer" | "cash">("upi");
  const [payDate, setPayDate] = useState(todayIso);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payAllocateId, setPayAllocateId] = useState("");

  // Expense composer
  const [expDate, setExpDate] = useState(todayIso);
  const [expVendor, setExpVendor] = useState("");
  const [expCategoryId, setExpCategoryId] = useState("");
  const [expBankId, setExpBankId] = useState("");
  const [expSubtotal, setExpSubtotal] = useState("");
  const [expGstRate, setExpGstRate] = useState("18");
  const [expHsn, setExpHsn] = useState("");

  // Credit/Debit note composer
  const [noteType, setNoteType] = useState<"credit_note" | "debit_note">("credit_note");
  const [noteParty, setNoteParty] = useState("");
  const [noteDate, setNoteDate] = useState(todayIso);
  const [noteSubtotal, setNoteSubtotal] = useState("");
  const [noteGstRate, setNoteGstRate] = useState("18");
  const [noteSupply, setNoteSupply] = useState<"intra_state" | "inter_state">("intra_state");
  const [noteReason, setNoteReason] = useState("");

  // COA composer
  const [acctCode, setAcctCode] = useState("");
  const [acctName, setAcctName] = useState("");
  const [acctType, setAcctType] = useState<"asset" | "liability" | "equity" | "income" | "expense">("expense");

  // Bank & Recon composers
  const [bankNameInput, setBankNameInput] = useState("");
  const [bankKind, setBankKind] = useState<"bank" | "cash" | "upi">("bank");
  const [bankLast4, setBankLast4] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [stmtBankId, setStmtBankId] = useState("");
  const [stmtDate, setStmtDate] = useState(todayIso);
  const [stmtDesc, setStmtDesc] = useState("");
  const [stmtRef, setStmtRef] = useState("");
  const [stmtAmount, setStmtAmount] = useState("");

  // Tax settings form
  const [taxLegalName, setTaxLegalName] = useState<string | null>(null);
  const [taxGstin, setTaxGstin] = useState<string | null>(null);
  const [taxStateCode, setTaxStateCode] = useState<string | null>(null);
  const [taxStateName, setTaxStateName] = useState<string | null>(null);
  const [taxDefaultGst, setTaxDefaultGst] = useState<string | null>(null);

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of data?.accounts ?? []) {
      map.set(a.id, `${a.code} · ${a.name}`);
    }
    return map;
  }, [data?.accounts]);

  async function postAction(body: Record<string, unknown>, successMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/accounting`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Accounting action failed.");
        return false;
      }
      setNotice(successMsg);
      reload();
      return true;
    } catch {
      setError("Network error communicating with accounting ledger.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function downloadTrialBalanceCsv() {
    if (!data) return;
    const rows = data.statements.trialBalance.map((r) => [
      r.code,
      `"${r.name.replace(/"/g, '""')}"`,
      r.accountType,
      fromMinorUnits(r.debitMinor).toFixed(2),
      fromMinorUnits(r.creditMinor).toFixed(2),
      fromMinorUnits(r.debitBalanceMinor).toFixed(2),
      fromMinorUnits(r.creditBalanceMinor).toFixed(2),
    ]);
    const csv = [
      "Code,Account,Type,Total Debit,Total Credit,Debit Balance,Credit Balance",
      ...rows.map((r) => r.join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}-trial-balance.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const jeTotalDebit = jeLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const jeTotalCredit = jeLines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const jeBalanced =
    jeTotalDebit > 0 && Math.abs(jeTotalDebit - jeTotalCredit) < 0.005;

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-muted" />
        <div className="h-64 animate-pulse rounded-2xl bg-muted" />
      </div>
    );
  }

  const expenseAccounts =
    data?.accounts.filter((a) => a.account_type === "expense") ?? [];
  const bankList = data?.bankAccounts ?? [];
  const defaultBankId = bankList[0]?.id ?? "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Finance &amp; Double-Entry Accounting
          </h1>
          <p className="text-xs text-muted-foreground">
            Immutable general ledger, GST tax accounts, payments, bank reconciliation &amp; live financial statements.
          </p>
        </div>
        {data && (
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "rounded-full border px-3 py-1 font-mono text-[11px] font-medium",
                data.statements.trialBalanced
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-red-500/40 bg-red-500/10 text-red-600"
              )}
            >
              {data.statements.trialBalanced
                ? "LEDGER BALANCED · DR = CR"
                : "LEDGER IMBALANCE DETECTED"}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {ACCOUNTING_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
              tab === t.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {data && tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Total Revenue (Ledger)</p>
              <p className="mt-2 font-mono text-xl font-semibold text-foreground tabular-nums">
                {fmtMinor(data.statements.profitAndLoss.totalIncomeMinor, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Net Profit / (Loss)</p>
              <p className="mt-2 font-mono text-xl font-semibold text-foreground tabular-nums">
                {fmtMinor(data.statements.profitAndLoss.netProfitMinor, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Net Cash &amp; Bank Flow</p>
              <p className="mt-2 font-mono text-xl font-semibold text-foreground tabular-nums">
                {fmtMinor(data.cashFlow.netCashFlowMinor, currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-5">
              <p className="text-xs text-muted-foreground">Net GST Liability</p>
              <p className="mt-2 font-mono text-xl font-semibold text-foreground tabular-nums">
                {fmtMinor(data.gstSummary.netGstPayableMinor, currency)}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Accounts Receivable Aging */}
            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">
                  Accounts Receivable Aging
                </h2>
                <span className="font-mono text-xs text-muted-foreground">
                  {fmtMinor(data.arAging.totalOutstandingMinor, currency)} due
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "0–30 days", val: data.arAging.current0To30Minor },
                  { label: "31–60 days", val: data.arAging.days31To60Minor },
                  { label: "61–90 days", val: data.arAging.days61To90Minor },
                  { label: "90+ days", val: data.arAging.over90Minor },
                ].map((b) => (
                  <div key={b.label} className="rounded-xl border border-border bg-muted/40 p-3">
                    <p className="text-[11px] text-muted-foreground">{b.label}</p>
                    <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-foreground">
                      {fmtMinor(b.val, currency)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Accounts Payable Aging */}
            <div className="rounded-2xl border border-border bg-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">
                  Accounts Payable Aging
                </h2>
                <span className="font-mono text-xs text-muted-foreground">
                  {fmtMinor(data.apAging.totalOutstandingMinor, currency)} payable
                </span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "0–30 days", val: data.apAging.current0To30Minor },
                  { label: "31–60 days", val: data.apAging.days31To60Minor },
                  { label: "61–90 days", val: data.apAging.days61To90Minor },
                  { label: "90+ days", val: data.apAging.over90Minor },
                ].map((b) => (
                  <div key={b.label} className="rounded-xl border border-border bg-muted/40 p-3">
                    <p className="text-[11px] text-muted-foreground">{b.label}</p>
                    <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-foreground">
                      {fmtMinor(b.val, currency)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-foreground">
              GST Summary (Output vs Input Tax Credit)
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] text-muted-foreground">Output CGST</p>
                <p className="mt-1 font-mono text-xs font-semibold tabular-nums">
                  {fmtMinor(data.gstSummary.outputCgstMinor, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] text-muted-foreground">Output SGST</p>
                <p className="mt-1 font-mono text-xs font-semibold tabular-nums">
                  {fmtMinor(data.gstSummary.outputSgstMinor, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] text-muted-foreground">Output IGST</p>
                <p className="mt-1 font-mono text-xs font-semibold tabular-nums">
                  {fmtMinor(data.gstSummary.outputIgstMinor, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-[11px] text-muted-foreground">Input GST Credit</p>
                <p className="mt-1 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {fmtMinor(data.gstSummary.inputGstCreditMinor, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-foreground/30 bg-muted/40 p-3">
                <p className="text-[11px] text-muted-foreground">Net GST Payable</p>
                <p className="mt-1 font-mono text-xs font-semibold tabular-nums">
                  {fmtMinor(data.gstSummary.netGstPayableMinor, currency)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {data && tab === "journals" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: "create_journal_entry",
                    entryDate: jeDate,
                    reference: jeReference,
                    memo: jeMemo,
                    lines: jeLines.map((l) => ({
                      accountId: l.accountId,
                      description: l.description,
                      debit: Number(l.debit) || 0,
                      credit: Number(l.credit) || 0,
                    })),
                  },
                  "Double-entry journal posted to immutable ledger."
                );
                if (ok) {
                  setJeReference("");
                  setJeMemo("");
                  setJeLines([
                    { accountId: "", description: "", debit: "", credit: "" },
                    { accountId: "", description: "", debit: "", credit: "" },
                  ]);
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Post Manual Journal Entry
                </h2>
                <span
                  className={cn(
                    "font-mono text-xs",
                    jeBalanced ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"
                  )}
                >
                  DR {jeTotalDebit.toFixed(2)} = CR {jeTotalCredit.toFixed(2)}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">Entry Date</Label>
                  <Input
                    type="date"
                    value={jeDate}
                    onChange={(e) => setJeDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label className="text-xs">Reference</Label>
                  <Input
                    placeholder="ADJ-001"
                    value={jeReference}
                    onChange={(e) => setJeReference(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Narration / Memo</Label>
                  <Input
                    placeholder="e.g. Monthly office rent accrual"
                    value={jeMemo}
                    onChange={(e) => setJeMemo(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                {jeLines.map((line, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <select
                      className="sm:col-span-5 rounded-md border border-border bg-background px-3 py-2 text-xs"
                      value={line.accountId}
                      onChange={(e) => {
                        const next = [...jeLines];
                        next[idx].accountId = e.target.value;
                        setJeLines(next);
                      }}
                      required
                    >
                      <option value="">Select account...</option>
                      {data.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name} ({a.account_type})
                        </option>
                      ))}
                    </select>
                    <Input
                      className="sm:col-span-3 text-xs"
                      placeholder="Line note"
                      value={line.description}
                      onChange={(e) => {
                        const next = [...jeLines];
                        next[idx].description = e.target.value;
                        setJeLines(next);
                      }}
                    />
                    <Input
                      className="sm:col-span-2 text-xs"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Debit"
                      value={line.debit}
                      onChange={(e) => {
                        const next = [...jeLines];
                        next[idx].debit = e.target.value;
                        if (Number(e.target.value) > 0) next[idx].credit = "";
                        setJeLines(next);
                      }}
                    />
                    <Input
                      className="sm:col-span-2 text-xs"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Credit"
                      value={line.credit}
                      onChange={(e) => {
                        const next = [...jeLines];
                        next[idx].credit = e.target.value;
                        if (Number(e.target.value) > 0) next[idx].debit = "";
                        setJeLines(next);
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setJeLines((prev) => [
                      ...prev,
                      { accountId: "", description: "", debit: "", credit: "" },
                    ])
                  }
                >
                  + Add Line
                </Button>
                <Button type="submit" disabled={busy || !jeBalanced}>
                  Post Balanced Entry
                </Button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                General Ledger Journal ({data.journalEntries.length})
              </h2>
            </div>
            {data.journalEntries.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">
                No journal entries posted yet. Issue an invoice, receive a PO, record an expense, or post a manual journal above.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {data.journalEntries.map((entry) => (
                  <div key={entry.id} className="p-5 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          {entry.entry_number}
                        </span>
                        <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase">
                          {entry.source_type}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 font-mono text-[10px] uppercase",
                            entry.status === "reversed"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          )}
                        >
                          {entry.status}
                        </span>
                        <span className="text-muted-foreground">{entry.entry_date}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold tabular-nums">
                          {fmtMinor(entry.total_debit_minor, currency)}
                        </span>
                        {canApprove && entry.status === "posted" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void postAction(
                                {
                                  action: "reverse_journal_entry",
                                  entryId: entry.id,
                                  reason: "Audit reversal from Finance",
                                },
                                `Reversed ${entry.entry_number} with a mirror adjustment entry.`
                              )
                            }
                          >
                            Reverse
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-muted-foreground">{entry.memo}</p>
                    {entry.journal_lines && entry.journal_lines.length > 0 && (
                      <div className="mt-2 rounded-xl border border-border bg-muted/30 overflow-hidden">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr className="border-b border-border text-left text-muted-foreground">
                              <th className="px-3 py-1.5 font-medium">Account</th>
                              <th className="px-3 py-1.5 font-medium">Note</th>
                              <th className="px-3 py-1.5 text-right font-medium">Debit</th>
                              <th className="px-3 py-1.5 text-right font-medium">Credit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {entry.journal_lines.map((line) => (
                              <tr key={line.id}>
                                <td className="px-3 py-1.5 font-medium text-foreground">
                                  {accountNameById.get(line.account_id) ?? line.account_id}
                                </td>
                                <td className="px-3 py-1.5 text-muted-foreground">
                                  {line.description}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                  {line.debit_minor > 0
                                    ? fromMinorUnits(line.debit_minor).toFixed(2)
                                    : "—"}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                  {line.credit_minor > 0
                                    ? fromMinorUnits(line.credit_minor).toFixed(2)
                                    : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {data && tab === "payments" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: "record_payment",
                    direction: payDirection,
                    partyType: payDirection === "inbound" ? "customer" : "supplier",
                    partyName: payPartyName,
                    bankAccountId: payBankId || defaultBankId,
                    paymentMethod: payMethod,
                    referenceNo: payRef,
                    paymentDate: payDate,
                    amount: Number(payAmount),
                    allocateOrderId: payAllocateId || null,
                  },
                  "Payment recorded and posted to general ledger."
                );
                if (ok) {
                  setPayPartyName("");
                  setPayAmount("");
                  setPayRef("");
                  setPayAllocateId("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-foreground">
                Record Receipt or Supplier Payment
              </h2>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label className="text-xs">Type</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={payDirection}
                    onChange={(e) => {
                      const next = e.target.value as "inbound" | "outbound";
                      setPayDirection(next);
                      setPayAllocateId("");
                    }}
                  >
                    <option value="inbound">Customer Receipt (Inbound)</option>
                    <option value="outbound">Supplier Payment (Outbound)</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Allocate to Open Invoice / PO</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={payAllocateId}
                    onChange={(e) => {
                      setPayAllocateId(e.target.value);
                      const list =
                        payDirection === "inbound"
                          ? data.openReceivables
                          : data.openPayables;
                      const match = list.find((d) => d.id === e.target.value);
                      if (match) {
                        setPayPartyName(
                          (match.customer_name || match.supplier_name || "").trim()
                        );
                        setPayAmount(fromMinorUnits(match.outstanding_minor).toFixed(2));
                      }
                    }}
                  >
                    <option value="">Unallocated / On Account</option>
                    {(payDirection === "inbound"
                      ? data.openReceivables
                      : data.openPayables
                    ).map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {(doc.invoice_number || doc.order_number || doc.po_number)} ·{" "}
                        {(doc.customer_name || doc.supplier_name)} ({fmtMinor(doc.outstanding_minor, currency)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Party Name</Label>
                  <Input
                    required
                    value={payPartyName}
                    onChange={(e) => setPayPartyName(e.target.value)}
                    placeholder="Customer or vendor name"
                  />
                </div>
                <div>
                  <Label className="text-xs">Amount ({currency})</Label>
                  <Input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Bank / Cash Account</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={payBankId || defaultBankId}
                    onChange={(e) => setPayBankId(e.target.value)}
                  >
                    {bankList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.account_kind.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Method</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as "upi" | "neft_rtgs" | "bank_transfer" | "cash"
                      )
                    }
                  >
                    <option value="upi">UPI</option>
                    <option value="neft_rtgs">NEFT / RTGS</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Cash</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">UTR / Reference</Label>
                  <Input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="UPI ref or cheque #"
                  />
                </div>
                <div>
                  <Label className="text-xs">Date</Label>
                  <Input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                  />
                </div>
              </div>
              <Button type="submit" disabled={busy}>
                Post Payment
              </Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                Payment Register ({data.payments.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Payment #</th>
                    <th className="px-5 py-3 font-medium">Direction</th>
                    <th className="px-5 py-3 font-medium">Party</th>
                    <th className="px-5 py-3 font-medium">Method</th>
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-6 text-center text-muted-foreground">
                        No payments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    data.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3 font-mono font-medium">{p.payment_number}</td>
                        <td className="px-5 py-3 capitalize">{p.direction}</td>
                        <td className="px-5 py-3">{p.party_name}</td>
                        <td className="px-5 py-3 uppercase">{p.payment_method}</td>
                        <td className="px-5 py-3 font-mono">{p.payment_date}</td>
                        <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                          {fmtMinor(p.amount_minor, currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "expenses" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: "record_expense",
                    expenseDate: expDate,
                    vendorName: expVendor,
                    categoryAccountId: expCategoryId || expenseAccounts[0]?.id,
                    paidFromBankId: expBankId || defaultBankId,
                    subtotal: Number(expSubtotal),
                    gstRate: Number(expGstRate) || 0,
                    hsnSac: expHsn,
                  },
                  "Expense recorded and posted to general ledger."
                );
                if (ok) {
                  setExpVendor("");
                  setExpSubtotal("");
                  setExpHsn("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-foreground">Log Expense &amp; Input GST</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">Vendor / Payee</Label>
                  <Input required value={expVendor} onChange={(e) => setExpVendor(e.target.value)} placeholder="e.g. Electricity Board" />
                </div>
                <div>
                  <Label className="text-xs">Expense Account</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={expCategoryId || expenseAccounts[0]?.id || ""}
                    onChange={(e) => setExpCategoryId(e.target.value)}
                  >
                    {expenseAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} · {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Paid From</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={expBankId || defaultBankId}
                    onChange={(e) => setExpBankId(e.target.value)}
                  >
                    {bankList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Taxable Amount ({currency})</Label>
                  <Input required type="number" step="0.01" min="0.01" value={expSubtotal} onChange={(e) => setExpSubtotal(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Input GST Rate (%)</Label>
                  <Input type="number" step="0.5" min="0" max="28" value={expGstRate} onChange={(e) => setExpGstRate(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Date / HSN-SAC</Label>
                  <div className="flex gap-2">
                    <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
                    <Input placeholder="SAC" value={expHsn} onChange={(e) => setExpHsn(e.target.value)} />
                  </div>
                </div>
              </div>
              <Button type="submit" disabled={busy}>
                Post Expense
              </Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                Expenses ({data.expenses.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Expense #</th>
                    <th className="px-5 py-3 font-medium">Vendor</th>
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 text-right font-medium">Taxable</th>
                    <th className="px-5 py-3 text-right font-medium">GST</th>
                    <th className="px-5 py-3 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.expenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-6 text-center text-muted-foreground">
                        No expenses recorded yet.
                      </td>
                    </tr>
                  ) : (
                    data.expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="px-5 py-3 font-mono font-medium">{ex.expense_number}</td>
                        <td className="px-5 py-3">{ex.vendor_name}</td>
                        <td className="px-5 py-3 font-mono">{ex.expense_date}</td>
                        <td className="px-5 py-3 text-right font-mono">{fmtMinor(ex.subtotal_minor, currency)}</td>
                        <td className="px-5 py-3 text-right font-mono">{fmtMinor(ex.tax_minor, currency)}</td>
                        <td className="px-5 py-3 text-right font-mono font-semibold">{fmtMinor(ex.total_minor, currency)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "notes" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: "record_note",
                    noteType,
                    partyType: noteType === "credit_note" ? "customer" : "supplier",
                    partyName: noteParty,
                    issueDate: noteDate,
                    subtotal: Number(noteSubtotal),
                    gstRate: Number(noteGstRate) || 0,
                    supplyType: noteSupply,
                    reason: noteReason,
                  },
                  `${noteType === "credit_note" ? "Credit Note" : "Debit Note"} issued and posted to ledger.`
                );
                if (ok) {
                  setNoteParty("");
                  setNoteSubtotal("");
                  setNoteReason("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-foreground">
                Issue GST Credit Note or Debit Note
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">Note Type</Label>
                  <select
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={noteType}
                    onChange={(e) => setNoteType(e.target.value as "credit_note" | "debit_note")}
                  >
                    <option value="credit_note">Credit Note (Sales Return / Customer)</option>
                    <option value="debit_note">Debit Note (Purchase Return / Supplier)</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs">Party Name</Label>
                  <Input required value={noteParty} onChange={(e) => setNoteParty(e.target.value)} placeholder="Customer or Supplier" />
                </div>
                <div>
                  <Label className="text-xs">Issue Date</Label>
                  <Input type="date" required value={noteDate} onChange={(e) => setNoteDate(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Taxable Subtotal ({currency})</Label>
                  <Input required type="number" step="0.01" min="0.01" value={noteSubtotal} onChange={(e) => setNoteSubtotal(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">GST % &amp; Supply Type</Label>
                  <div className="flex gap-2">
                    <Input type="number" min="0" max="28" value={noteGstRate} onChange={(e) => setNoteGstRate(e.target.value)} />
                    <select
                      className="rounded-md border border-border bg-background px-2 text-xs"
                      value={noteSupply}
                      onChange={(e) => setNoteSupply(e.target.value as "intra_state" | "inter_state")}
                    >
                      <option value="intra_state">Intra (CGST+SGST)</option>
                      <option value="inter_state">Inter (IGST)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Reason</Label>
                  <Input required value={noteReason} onChange={(e) => setNoteReason(e.target.value)} placeholder="Damaged goods return" />
                </div>
              </div>
              <Button type="submit" disabled={busy}>
                Post Note
              </Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                Credit &amp; Debit Notes ({data.creditDebitNotes.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Note #</th>
                    <th className="px-5 py-3 font-medium">Type</th>
                    <th className="px-5 py-3 font-medium">Party</th>
                    <th className="px-5 py-3 font-medium">Reason</th>
                    <th className="px-5 py-3 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.creditDebitNotes.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-6 text-center text-muted-foreground">
                        No credit or debit notes issued yet.
                      </td>
                    </tr>
                  ) : (
                    data.creditDebitNotes.map((n) => (
                      <tr key={n.id}>
                        <td className="px-5 py-3 font-mono font-medium">{n.note_number}</td>
                        <td className="px-5 py-3 uppercase font-mono text-[11px]">{n.note_type.replace("_", " ")}</td>
                        <td className="px-5 py-3">{n.party_name}</td>
                        <td className="px-5 py-3 text-muted-foreground">{n.reason}</td>
                        <td className="px-5 py-3 text-right font-mono font-semibold">{fmtMinor(n.total_minor, currency)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "banking" && (
        <div className="space-y-6">
          {canWrite && (
            <div className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await postAction(
                    {
                      action: "create_bank_account",
                      name: bankNameInput,
                      accountKind: bankKind,
                      accountNumberLast4: bankLast4,
                      ifscCode: bankIfsc,
                    },
                    "Bank / cash account added."
                  );
                  if (ok) {
                    setBankNameInput("");
                    setBankLast4("");
                    setBankIfsc("");
                  }
                }}
                className="rounded-2xl border border-border bg-card p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold text-foreground">Add Bank / Cash / UPI Account</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input required placeholder="Account nickname (e.g. HDFC Current)" value={bankNameInput} onChange={(e) => setBankNameInput(e.target.value)} />
                  <select
                    className="rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={bankKind}
                    onChange={(e) => setBankKind(e.target.value as "bank" | "cash" | "upi")}
                  >
                    <option value="bank">Bank Account</option>
                    <option value="upi">Business UPI</option>
                    <option value="cash">Cash Register</option>
                  </select>
                  <Input placeholder="Last 4 digits" value={bankLast4} onChange={(e) => setBankLast4(e.target.value)} />
                  <Input placeholder="IFSC Code" value={bankIfsc} onChange={(e) => setBankIfsc(e.target.value)} />
                </div>
                <Button type="submit" size="sm" disabled={busy}>Add Account</Button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await postAction(
                    {
                      action: "add_bank_statement_line",
                      bankAccountId: stmtBankId || defaultBankId,
                      txnDate: stmtDate,
                      description: stmtDesc,
                      reference: stmtRef,
                      amount: Number(stmtAmount),
                    },
                    "Bank statement line added for reconciliation."
                  );
                  if (ok) {
                    setStmtDesc("");
                    setStmtRef("");
                    setStmtAmount("");
                  }
                }}
                className="rounded-2xl border border-border bg-card p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold text-foreground">Record Statement Line to Reconcile</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    className="rounded-md border border-border bg-background px-3 py-2 text-xs"
                    value={stmtBankId || defaultBankId}
                    onChange={(e) => setStmtBankId(e.target.value)}
                  >
                    {bankList.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                  <Input type="date" required value={stmtDate} onChange={(e) => setStmtDate(e.target.value)} />
                  <Input required placeholder="Narration / Bank description" value={stmtDesc} onChange={(e) => setStmtDesc(e.target.value)} />
                  <Input required type="number" step="0.01" placeholder="Amount (+ deposit, - withdrawal)" value={stmtAmount} onChange={(e) => setStmtAmount(e.target.value)} />
                </div>
                <Button type="submit" size="sm" disabled={busy}>Add Statement Line</Button>
              </form>
            </div>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">Bank Reconciliation Queue</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 font-medium">Description</th>
                    <th className="px-5 py-3 text-right font-medium">Amount</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.bankStatementLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-6 text-center text-muted-foreground">
                        No statement lines added yet.
                      </td>
                    </tr>
                  ) : (
                    data.bankStatementLines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-5 py-3 font-mono">{line.txn_date}</td>
                        <td className="px-5 py-3">{line.description}</td>
                        <td className="px-5 py-3 text-right font-mono font-semibold">
                          {fmtMinor(line.amount_minor, currency)}
                        </td>
                        <td className="px-5 py-3">
                          {line.reconciled ? (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                              Reconciled
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                              Unmatched
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {canWrite && !line.reconciled && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void postAction(
                                  {
                                    action: "reconcile_bank_line",
                                    statementLineId: line.id,
                                  },
                                  "Statement line marked reconciled."
                                )
                              }
                            >
                              Mark Reconciled
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "coa" && (
        <div className="space-y-6">
          {canWrite && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await postAction(
                  {
                    action: "create_account",
                    code: acctCode,
                    name: acctName,
                    accountType: acctType,
                  },
                  "Ledger account created in Chart of Accounts."
                );
                if (ok) {
                  setAcctCode("");
                  setAcctName("");
                }
              }}
              className="rounded-2xl border border-border bg-card p-5 flex flex-wrap items-end gap-3"
            >
              <div>
                <Label className="text-xs">Code</Label>
                <Input required placeholder="5210" value={acctCode} onChange={(e) => setAcctCode(e.target.value)} className="w-28" />
              </div>
              <div className="flex-1 min-w-[200px]">
                <Label className="text-xs">Account Name</Label>
                <Input required placeholder="Freight & Logistics Expense" value={acctName} onChange={(e) => setAcctName(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Account Type</Label>
                <select
                  className="mt-1 block rounded-md border border-border bg-background px-3 py-2 text-xs"
                  value={acctType}
                  onChange={(e) => setAcctType(e.target.value as "asset" | "liability" | "equity" | "income" | "expense")}
                >
                  <option value="asset">Asset</option>
                  <option value="liability">Liability</option>
                  <option value="equity">Equity</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
              <Button type="submit" disabled={busy}>Add Account</Button>
            </form>
          )}

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Code</th>
                    <th className="px-5 py-3 font-medium">Account</th>
                    <th className="px-5 py-3 font-medium">Type</th>
                    <th className="px-5 py-3 text-right font-medium">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.statements.trialBalance.map((row) => (
                    <tr key={row.accountId}>
                      <td className="px-5 py-3 font-mono font-medium">{row.code}</td>
                      <td className="px-5 py-3">{row.name}</td>
                      <td className="px-5 py-3 capitalize text-muted-foreground">{row.accountType}</td>
                      <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">
                        {fmtMinor(row.netBalanceMinor, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "statements" && (
        <div className="space-y-6">
          <div className="flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={downloadTrialBalanceCsv}>
              Export Trial Balance CSV
            </Button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Profit & Loss */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-foreground">Profit &amp; Loss Statement</h2>
              <div className="space-y-2 text-xs">
                <p className="font-mono text-[11px] uppercase text-muted-foreground">Income</p>
                {data.statements.profitAndLoss.incomeRows.map((r) => (
                  <div key={r.accountId} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="font-mono tabular-nums">{fmtMinor(r.netBalanceMinor, currency)}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 flex justify-between font-semibold">
                  <span>Total Income</span>
                  <span className="font-mono tabular-nums">{fmtMinor(data.statements.profitAndLoss.totalIncomeMinor, currency)}</span>
                </div>

                <p className="pt-3 font-mono text-[11px] uppercase text-muted-foreground">Expenses</p>
                {data.statements.profitAndLoss.expenseRows.map((r) => (
                  <div key={r.accountId} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="font-mono tabular-nums">{fmtMinor(r.netBalanceMinor, currency)}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 flex justify-between font-semibold">
                  <span>Total Expenses</span>
                  <span className="font-mono tabular-nums">{fmtMinor(data.statements.profitAndLoss.totalExpenseMinor, currency)}</span>
                </div>

                <div className="mt-3 rounded-xl bg-muted/60 p-3 flex justify-between text-sm font-semibold">
                  <span>Net Profit / (Loss)</span>
                  <span className="font-mono tabular-nums">{fmtMinor(data.statements.profitAndLoss.netProfitMinor, currency)}</span>
                </div>
              </div>
            </div>

            {/* Balance Sheet */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">Balance Sheet</h2>
                <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                  {data.statements.balanceSheet.balanced ? "ASSETS = L + E" : "CHECK"}
                </span>
              </div>
              <div className="space-y-2 text-xs">
                <p className="font-mono text-[11px] uppercase text-muted-foreground">Assets</p>
                {data.statements.balanceSheet.assetRows.map((r) => (
                  <div key={r.accountId} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="font-mono tabular-nums">{fmtMinor(r.netBalanceMinor, currency)}</span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 flex justify-between font-semibold">
                  <span>Total Assets</span>
                  <span className="font-mono tabular-nums">{fmtMinor(data.statements.balanceSheet.totalAssetsMinor, currency)}</span>
                </div>

                <p className="pt-3 font-mono text-[11px] uppercase text-muted-foreground">Liabilities &amp; Equity</p>
                {data.statements.balanceSheet.liabilityRows.map((r) => (
                  <div key={r.accountId} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="font-mono tabular-nums">{fmtMinor(r.netBalanceMinor, currency)}</span>
                  </div>
                ))}
                {data.statements.balanceSheet.equityRows.map((r) => (
                  <div key={r.accountId} className="flex justify-between">
                    <span>{r.name}</span>
                    <span className="font-mono tabular-nums">{fmtMinor(r.netBalanceMinor, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between text-muted-foreground">
                  <span>Current Period Retained Earnings</span>
                  <span className="font-mono tabular-nums">{fmtMinor(data.statements.profitAndLoss.netProfitMinor, currency)}</span>
                </div>
                <div className="mt-3 rounded-xl bg-muted/60 p-3 flex justify-between text-sm font-semibold">
                  <span>Total Liabilities &amp; Equity</span>
                  <span className="font-mono tabular-nums">
                    {fmtMinor(
                      data.statements.balanceSheet.totalLiabilitiesMinor +
                        data.statements.balanceSheet.totalEquityWithRetainedMinor,
                      currency
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Full Trial Balance Table */}
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5 flex justify-between items-center">
              <h2 className="text-sm font-semibold text-foreground">Trial Balance</h2>
              <span className="font-mono text-xs text-muted-foreground">
                DR {fmtMinor(data.statements.trialTotalDebitMinor, currency)} · CR{" "}
                {fmtMinor(data.statements.trialTotalCreditMinor, currency)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="px-5 py-3 font-medium">Code</th>
                    <th className="px-5 py-3 font-medium">Account</th>
                    <th className="px-5 py-3 text-right font-medium">Debit Balance</th>
                    <th className="px-5 py-3 text-right font-medium">Credit Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.statements.trialBalance.map((row) => (
                    <tr key={row.accountId}>
                      <td className="px-5 py-2.5 font-mono">{row.code}</td>
                      <td className="px-5 py-2.5">{row.name}</td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums">
                        {row.debitBalanceMinor > 0
                          ? fromMinorUnits(row.debitBalanceMinor).toFixed(2)
                          : "—"}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums">
                        {row.creditBalanceMinor > 0
                          ? fromMinorUnits(row.creditBalanceMinor).toFixed(2)
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {data && tab === "tax" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await postAction(
                {
                  action: "update_tax_settings",
                  legalName:
                    taxLegalName ?? data.taxSettings?.legal_name ?? config.business.name,
                  gstin: taxGstin ?? data.taxSettings?.gstin ?? "",
                  stateCode: taxStateCode ?? data.taxSettings?.state_code ?? "",
                  stateName: taxStateName ?? data.taxSettings?.state_name ?? "",
                  invoicePrefix: data.taxSettings?.invoice_prefix ?? "INV",
                  defaultGstRate:
                    Number(taxDefaultGst ?? data.taxSettings?.default_gst_rate ?? 18),
                },
                "GST & Seller tax settings saved and applied to classic PDF invoices."
              );
            }}
            className="rounded-2xl border border-border bg-card p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Company Tax &amp; GSTIN Profile
            </h2>
            <div className="space-y-3">
              <div>
                <Label className="text-xs">Registered Legal Name</Label>
                <Input
                  value={taxLegalName ?? data.taxSettings?.legal_name ?? config.business.name}
                  onChange={(e) => setTaxLegalName(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs">Seller GSTIN (15-character)</Label>
                <Input
                  placeholder="24AABCU9603R1ZM"
                  value={taxGstin ?? data.taxSettings?.gstin ?? ""}
                  onChange={(e) => setTaxGstin(e.target.value.toUpperCase())}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">State Code</Label>
                  <Input
                    placeholder="24"
                    value={taxStateCode ?? data.taxSettings?.state_code ?? ""}
                    onChange={(e) => setTaxStateCode(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">State Name</Label>
                  <Input
                    placeholder="Gujarat"
                    value={taxStateName ?? data.taxSettings?.state_name ?? ""}
                    onChange={(e) => setTaxStateName(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label className="text-xs">Default GST Rate (%)</Label>
                <Input
                  type="number"
                  min="0"
                  max="28"
                  value={taxDefaultGst ?? String(data.taxSettings?.default_gst_rate ?? 18)}
                  onChange={(e) => setTaxDefaultGst(e.target.value)}
                />
              </div>
            </div>
            {canWrite && (
              <Button type="submit" disabled={busy}>
                Save Tax Settings
              </Button>
            )}
          </form>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">
                Fiscal Periods (Locking Controls)
              </h2>
            </div>
            <div className="divide-y divide-border max-h-[420px] overflow-y-auto">
              {data.fiscalPeriods.map((period) => (
                <div
                  key={period.id}
                  className="flex items-center justify-between px-5 py-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-foreground">{period.label}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {period.start_date} → {period.end_date}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase",
                        period.status === "open"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {period.status}
                    </span>
                    {canApprove && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void postAction(
                            {
                              action: "toggle_fiscal_period",
                              periodId: period.id,
                              status: period.status === "open" ? "closed" : "open",
                            },
                            `Period ${period.label} marked ${period.status === "open" ? "closed" : "open"}.`
                          )
                        }
                      >
                        {period.status === "open" ? "Close" : "Reopen"}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
