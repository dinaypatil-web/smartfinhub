import type {
  Account,
  AccountType,
  ExpenseCategory,
  LoanEMIPayment,
  Transaction,
} from '@/types/types';
import { getIncomeCategoryName } from '@/constants/incomeCategories';
import { formatCurrency } from '@/utils/format';

export type LedgerConvention = 'accounting' | 'passbook';

export type PeriodPreset =
  | 'this_month'
  | 'last_month'
  | 'current_quarter'
  | 'last_quarter'
  | 'fy_current'
  | 'fy_previous'
  | 'calendar_year'
  | 'last_90_days'
  | 'all_time'
  | 'custom';

export interface AccountClassification {
  category: 'Asset' | 'Liability';
  subCategory: 'Current Asset' | 'Current Liability' | 'Non-Current Liability';
  normalBalance: 'Dr' | 'Cr';
  standardLabel: string;
}

export interface StatementLedgerEntry {
  id: string;
  date: string;
  voucherRef: string;
  transactionType: Transaction['transaction_type'];
  particulars: string;
  counterparty: string;
  category: string;
  splitDetails: Array<{ category: string; amount: number; description: string | null }>;
  loanBreakdown?: { principal: number; interest: number } | null;
  debit: number;
  credit: number;
  runningBalanceRaw: number;
  runningBalanceDisplay: number;
  balanceSide: 'Dr' | 'Cr';
  currency: string;
}

export interface AccountStatementResult {
  account: Account;
  classification: AccountClassification;
  convention: LedgerConvention;
  statementRef: string;
  generatedAt: string;
  startDate: string;
  endDate: string;
  openingBalanceRaw: number;
  openingBalanceDisplay: number;
  openingSide: 'Dr' | 'Cr';
  closingBalanceRaw: number;
  closingBalanceDisplay: number;
  closingSide: 'Dr' | 'Cr';
  totalDebits: number;
  totalCredits: number;
  netMovementSigned: number;
  entryCount: number;
  isReconciled: boolean;
  reconciliationDiff: number;
  entries: StatementLedgerEntry[];
}

export interface BalanceSheetLine {
  accountId: string;
  accountName: string;
  institutionName: string;
  maskedNumber: string;
  accountType: AccountType;
  currency: string;
  amount: number;
}

export interface BalanceSheetResult {
  asOfDate: string;
  currency: string;
  currentAssets: BalanceSheetLine[];
  totalAssets: number;
  currentLiabilities: BalanceSheetLine[];
  nonCurrentLiabilities: BalanceSheetLine[];
  totalLiabilities: number;
  netWorth: number;
  isBalanced: boolean;
}

export interface IncomeExpenditureLine {
  head: string;
  amount: number;
  percentage: number;
  transactionCount: number;
}

export interface IncomeExpenditureResult {
  startDate: string;
  endDate: string;
  currency: string;
  incomeLines: IncomeExpenditureLine[];
  totalIncome: number;
  operatingExpenseLines: IncomeExpenditureLine[];
  totalOperatingExpenses: number;
  financeCostInterest: number;
  totalExpenses: number;
  netSurplusOrDeficit: number;
  savingsRate: number;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountHead: string;
  classification: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
  openingDr: number;
  openingCr: number;
  periodDr: number;
  periodCr: number;
  closingDr: number;
  closingCr: number;
}

export interface TrialBalanceResult {
  startDate: string;
  endDate: string;
  currency: string;
  rows: TrialBalanceRow[];
  totals: {
    openingDr: number;
    openingCr: number;
    periodDr: number;
    periodCr: number;
    closingDr: number;
    closingCr: number;
  };
  isOpeningBalanced: boolean;
  isPeriodBalanced: boolean;
  isClosingBalanced: boolean;
}

export interface CashFlowResult {
  startDate: string;
  endDate: string;
  currency: string;
  openingCashAndBank: number;
  operatingActivities: {
    cashReceiptsFromIncome: number;
    cashPaidForExpenses: number;
    cashPaidForLoanInterest: number;
    netOperatingCashFlow: number;
  };
  financingActivities: {
    loanPrincipalRepaid: number;
    creditCardRepayments: number;
    creditCardCashAdvances: number;
    netFinancingCashFlow: number;
  };
  internalContraTransfers: number;
  netChangeInCash: number;
  closingCashAndBank: number;
  expectedClosingCashAndBank: number;
  isReconciled: boolean;
}

export interface ConsolidatedStatementsResult {
  statementRef: string;
  generatedAt: string;
  startDate: string;
  endDate: string;
  currency: string;
  balanceSheet: BalanceSheetResult;
  incomeExpenditure: IncomeExpenditureResult;
  trialBalance: TrialBalanceResult;
  cashFlow: CashFlowResult;
  accountStatements: AccountStatementResult[];
}

export function normalizeDateStr(dateInput: string | Date): string {
  if (typeof dateInput === 'string') {
    return dateInput.slice(0, 10);
  }
  const y = dateInput.getFullYear();
  const m = String(dateInput.getMonth() + 1).padStart(2, '0');
  const d = String(dateInput.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPresetDateRange(
  preset: PeriodPreset,
  referenceDate: Date = new Date()
): { startDate: string; endDate: string; label: string } {
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth(); // 0-indexed
  const todayStr = normalizeDateStr(referenceDate);

  switch (preset) {
    case 'this_month': {
      const start = new Date(y, m, 1);
      return {
        startDate: normalizeDateStr(start),
        endDate: todayStr,
        label: 'Current Month (MTD)',
      };
    }
    case 'last_month': {
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      return {
        startDate: normalizeDateStr(start),
        endDate: normalizeDateStr(end),
        label: 'Last Month',
      };
    }
    case 'current_quarter': {
      const qStartMonth = Math.floor(m / 3) * 3;
      const start = new Date(y, qStartMonth, 1);
      return {
        startDate: normalizeDateStr(start),
        endDate: todayStr,
        label: `Current Quarter (Q${Math.floor(m / 3) + 1})`,
      };
    }
    case 'last_quarter': {
      const currQStartMonth = Math.floor(m / 3) * 3;
      const start = new Date(y, currQStartMonth - 3, 1);
      const end = new Date(y, currQStartMonth, 0);
      return {
        startDate: normalizeDateStr(start),
        endDate: normalizeDateStr(end),
        label: 'Last Quarter',
      };
    }
    case 'fy_current': {
      // Indian Financial Year: April 1 to March 31
      const fyStartYear = m >= 3 ? y : y - 1;
      const start = new Date(fyStartYear, 3, 1);
      const fyEnd = new Date(fyStartYear + 1, 2, 31);
      const endStr = fyEnd > referenceDate ? todayStr : normalizeDateStr(fyEnd);
      return {
        startDate: normalizeDateStr(start),
        endDate: endStr,
        label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
      };
    }
    case 'fy_previous': {
      const fyStartYear = (m >= 3 ? y : y - 1) - 1;
      const start = new Date(fyStartYear, 3, 1);
      const end = new Date(fyStartYear + 1, 2, 31);
      return {
        startDate: normalizeDateStr(start),
        endDate: normalizeDateStr(end),
        label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
      };
    }
    case 'calendar_year': {
      const start = new Date(y, 0, 1);
      return {
        startDate: normalizeDateStr(start),
        endDate: todayStr,
        label: `Calendar Year ${y}`,
      };
    }
    case 'last_90_days': {
      const start = new Date(referenceDate);
      start.setDate(start.getDate() - 90);
      return {
        startDate: normalizeDateStr(start),
        endDate: todayStr,
        label: 'Last 90 Days',
      };
    }
    case 'all_time': {
      return {
        startDate: '2000-01-01',
        endDate: todayStr,
        label: 'All Time',
      };
    }
    default:
      return {
        startDate: normalizeDateStr(new Date(y, m, 1)),
        endDate: todayStr,
        label: 'Custom Range',
      };
  }
}

export function classifyAccount(
  accountType: AccountType,
  creditorType?: 'secured' | 'unsecured' | null
): AccountClassification {
  switch (accountType) {
    case 'cash':
      return {
        category: 'Asset',
        subCategory: 'Current Asset',
        normalBalance: 'Dr',
        standardLabel: 'Cash & Cash Equivalents (Ind AS 7 / IAS 7)',
      };
    case 'bank':
      return {
        category: 'Asset',
        subCategory: 'Current Asset',
        normalBalance: 'Dr',
        standardLabel: 'Bank Deposits & Cash Equivalents (Ind AS 7 / IAS 7)',
      };
    case 'credit_card':
      return {
        category: 'Liability',
        subCategory: 'Current Liability',
        normalBalance: 'Cr',
        standardLabel: 'Short-Term Credit Facility (Ind AS 1 / IAS 1)',
      };
    case 'pay_later':
      return {
        category: 'Liability',
        subCategory: 'Current Liability',
        normalBalance: 'Cr',
        standardLabel:
          creditorType === 'secured'
            ? 'Secured Creditor / Trade Payable (Ind AS 1 / Schedule III)'
            : creditorType === 'unsecured'
              ? 'Unsecured Creditor / Trade Payable (Ind AS 1)'
              : 'Creditor, Trade & Pay-Later Payables (Ind AS 1 / IAS 1)',
      };
    case 'loan':
      return {
        category: 'Liability',
        subCategory: 'Non-Current Liability',
        normalBalance: 'Cr',
        standardLabel:
          creditorType === 'secured'
            ? 'Secured Term Loan Borrowing (Ind AS 1 / Schedule III)'
            : creditorType === 'unsecured'
              ? 'Unsecured Term Loan Borrowing (Ind AS 1)'
              : 'Term Loan Borrowing (Ind AS 1 / IAS 1)',
      };
  }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function buildLoanPaymentMap(loanEMIPayments: LoanEMIPayment[]): Map<string, LoanEMIPayment> {
  const map = new Map<string, LoanEMIPayment>();
  for (const p of loanEMIPayments) {
    if (p.transaction_id) {
      map.set(p.transaction_id, p);
    }
  }
  return map;
}

function findMatchingLoanPayment(
  tx: Transaction,
  loanEMIPayments: LoanEMIPayment[],
  txIdMap: Map<string, LoanEMIPayment>
): LoanEMIPayment | undefined {
  const byId = txIdMap.get(tx.id);
  if (byId) return byId;
  const txDate = normalizeDateStr(tx.transaction_date);
  return loanEMIPayments.find(
    (p) =>
      p.account_id === tx.to_account_id &&
      normalizeDateStr(p.payment_date) === txDate &&
      Math.abs(Number(p.emi_amount) - Number(tx.amount)) < 1
  );
}

/**
 * Computes the exact signed delta that `tx` applied to `account.balance` in the database,
 * respecting SmartFinHub's storage signs:
 * - cash/bank: positive = asset balance
 * - credit_card/loan: positive = liability owed (negative = advance/overpayment)
 */
export function getSignedDatabaseDelta(
  account: Account,
  tx: Transaction,
  loanEMIPayments: LoanEMIPayment[],
  txIdMap: Map<string, LoanEMIPayment>,
  allTransactionsForAccount?: Transaction[]
): { delta: number; loanBreakdown?: { principal: number; interest: number } | null } {
  const amt = Number(tx.amount) || 0;
  const isFrom = tx.from_account_id === account.id;
  const isTo = tx.to_account_id === account.id;

  if (!isFrom && !isTo) return { delta: 0 };

  if (account.account_type === 'cash' || account.account_type === 'bank') {
    switch (tx.transaction_type) {
      case 'income':
        return { delta: isTo ? amt : 0 };
      case 'expense':
      case 'loan_payment':
      case 'credit_card_repayment':
        return { delta: isFrom ? -amt : 0 };
      case 'withdrawal':
      case 'transfer': {
        let d = 0;
        if (isFrom) d -= amt;
        if (isTo) d += amt;
        return { delta: d };
      }
      case 'interest_charge':
        return { delta: isTo ? amt : 0 };
      default:
        return { delta: 0 };
    }
  }

  if (account.account_type === 'credit_card' || account.account_type === 'pay_later') {
    switch (tx.transaction_type) {
      case 'expense':
      case 'withdrawal':
        return { delta: isFrom ? amt : 0 };
      case 'transfer': {
        let d = 0;
        if (isFrom) d += amt;
        if (isTo) d -= amt;
        return { delta: d };
      }
      case 'credit_card_repayment':
        return { delta: isTo ? -amt : isFrom ? amt : 0 };
      case 'income':
        // Refunds/credits reduce card liability if routed to card
        return { delta: isTo ? -amt : 0 };
      case 'interest_charge':
        return { delta: isTo ? amt : 0 };
      default:
        return { delta: 0 };
    }
  }

  // Loan account (positive balance = outstanding principal)
  if (account.account_type === 'loan') {
    if (tx.transaction_type === 'loan_payment' && isTo) {
      const payment = findMatchingLoanPayment(tx, loanEMIPayments, txIdMap);
      if (payment) {
        const principal = Number(payment.principal_component) || 0;
        const interest = Number(payment.interest_component) || 0;
        return {
          delta: -principal,
          loanBreakdown: { principal, interest },
        };
      }
      // Fallback if no split record exists
      return { delta: -amt, loanBreakdown: { principal: amt, interest: 0 } };
    }
    if (tx.transaction_type === 'interest_charge' && isTo) {
      // Check if an EMI payment on the same month already captured interest (history-only interest_charge)
      const txMonth = normalizeDateStr(tx.transaction_date).slice(0, 7);
      const hasEmiSameMonth =
        loanEMIPayments.some(
          (p) =>
            p.account_id === account.id &&
            normalizeDateStr(p.payment_date).slice(0, 7) === txMonth
        ) ||
        (allTransactionsForAccount || []).some(
          (other) =>
            other.transaction_type === 'loan_payment' &&
            other.to_account_id === account.id &&
            normalizeDateStr(other.transaction_date).slice(0, 7) === txMonth
        );

      return { delta: hasEmiSameMonth ? 0 : amt };
    }
    if (tx.transaction_type === 'transfer') {
      let d = 0;
      if (isFrom) d += amt;
      if (isTo) d -= amt;
      return { delta: d };
    }
  }

  return { delta: 0 };
}

function formatAccountingBalance(
  accountType: AccountType,
  rawDbBalance: number
): { display: number; side: 'Dr' | 'Cr' } {
  const rounded = round2(rawDbBalance);
  if (accountType === 'cash' || accountType === 'bank') {
    // Normal balance is Debit (positive rawDbBalance)
    if (rounded >= 0) {
      return { display: rounded, side: 'Dr' };
    }
    return { display: Math.abs(rounded), side: 'Cr' };
  }
  // Liability accounts (credit_card, loan): Normal balance is Credit (positive rawDbBalance)
  if (rounded >= 0) {
    return { display: rounded, side: 'Cr' };
  }
  // Overpayment / advance credit on card or loan results in Debit balance
  return { display: Math.abs(rounded), side: 'Dr' };
}

function buildVoucherRef(tx: Transaction, index: number): string {
  const prefixMap: Record<Transaction['transaction_type'], string> = {
    income: 'RCPT',
    expense: 'PYMT',
    withdrawal: 'CSHW',
    transfer: 'CNTR',
    loan_payment: 'EMI',
    credit_card_repayment: 'CCPY',
    interest_charge: 'INTR',
  };
  const prefix = prefixMap[tx.transaction_type] || 'JRNL';
  const shortId = (tx.id || '').replace(/-/g, '').slice(0, 6).toUpperCase() || String(index + 1).padStart(4, '0');
  return `${prefix}-${shortId}`;
}

export function generateAccountStatement(params: {
  account: Account;
  allAccounts: Account[];
  transactions: Transaction[];
  loanEMIPayments?: LoanEMIPayment[];
  startDate: string;
  endDate: string;
  convention?: LedgerConvention;
}): AccountStatementResult {
  const {
    account,
    allAccounts,
    transactions,
    loanEMIPayments = [],
    startDate,
    endDate,
    convention = 'accounting',
  } = params;

  const startNorm = normalizeDateStr(startDate);
  const endNorm = normalizeDateStr(endDate);
  const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
  const txIdMap = buildLoanPaymentMap(loanEMIPayments);
  const classification = classifyAccount(account.account_type, account.creditor_type);

  // Filter all transactions touching this account
  const accountTxs = transactions
    .filter((t) => t.from_account_id === account.id || t.to_account_id === account.id)
    .sort((a, b) => {
      const da = normalizeDateStr(a.transaction_date);
      const db = normalizeDateStr(b.transaction_date);
      if (da !== db) return da.localeCompare(db);
      return (a.created_at || '').localeCompare(b.created_at || '');
    });

  // 1. Roll back transactions strictly AFTER endDate from current live balance to get exact Closing Balance at endDate
  let closingBalanceRaw = Number(account.balance) || 0;
  for (const tx of accountTxs) {
    const txDate = normalizeDateStr(tx.transaction_date);
    if (txDate > endNorm) {
      const { delta } = getSignedDatabaseDelta(account, tx, loanEMIPayments, txIdMap, accountTxs);
      closingBalanceRaw -= delta;
    }
  }
  closingBalanceRaw = round2(closingBalanceRaw);

  // 2. Partition in-period transactions [startDate, endDate]
  const periodTxs = accountTxs.filter((tx) => {
    const d = normalizeDateStr(tx.transaction_date);
    return d >= startNorm && d <= endNorm;
  });

  // 3. Roll back in-period transactions from closingBalanceRaw to get exact Opening Balance at startDate
  let openingBalanceRaw = closingBalanceRaw;
  for (const tx of periodTxs) {
    const { delta } = getSignedDatabaseDelta(account, tx, loanEMIPayments, txIdMap, accountTxs);
    openingBalanceRaw -= delta;
  }
  openingBalanceRaw = round2(openingBalanceRaw);

  // 4. Step forward chronologically to build Statement Ledger Entries
  let runningRaw = openingBalanceRaw;
  let totalDebits = 0;
  let totalCredits = 0;
  const entries: StatementLedgerEntry[] = [];

  periodTxs.forEach((tx, idx) => {
    const { delta, loanBreakdown } = getSignedDatabaseDelta(
      account,
      tx,
      loanEMIPayments,
      txIdMap,
      accountTxs
    );

    runningRaw = round2(runningRaw + delta);

    let debit = 0;
    let credit = 0;

    if (convention === 'accounting') {
      // Standard Double-Entry Accounting (Ind AS / IFRS / GAAP):
      // Asset accounts (cash/bank): increase (+delta) => Debit, decrease (-delta) => Credit
      // Liability accounts (CC/loan): decrease (-delta) => Debit, increase (+delta) => Credit
      if (classification.category === 'Asset') {
        if (delta >= 0) debit = delta;
        else credit = Math.abs(delta);
      } else {
        // Liability
        if (delta <= 0) debit = Math.abs(delta);
        else credit = delta;
      }
    } else {
      // Bank / Card Passbook Convention:
      // Cash/Bank: outflow (-delta) => Debit (Withdrawal), inflow (+delta) => Credit (Deposit)
      // Credit Card/Loan: charge (+delta) => Debit (Charge), repayment (-delta) => Credit (Payment)
      if (classification.category === 'Asset') {
        if (delta < 0) debit = Math.abs(delta);
        else credit = delta;
      } else {
        if (delta > 0) debit = delta;
        else credit = Math.abs(delta);
      }
    }

    debit = round2(debit);
    credit = round2(credit);
    totalDebits = round2(totalDebits + debit);
    totalCredits = round2(totalCredits + credit);

    const otherId = tx.from_account_id === account.id ? tx.to_account_id : tx.from_account_id;
    const otherAcc = otherId ? accountMap.get(otherId) : undefined;
    const counterparty = otherAcc
      ? `${otherAcc.account_name}${otherAcc.last_4_digits ? ` (••••${otherAcc.last_4_digits})` : ''}`
      : tx.transaction_type === 'income'
        ? 'External Income Source'
        : tx.transaction_type === 'interest_charge'
          ? `${account.institution_name || 'Lender'} Interest Accrual`
          : 'External Merchant / Payee';

    let categoryLabel = tx.category || '';
    if (tx.transaction_type === 'income' && tx.income_category) {
      categoryLabel = getIncomeCategoryName(tx.income_category);
    } else if (!categoryLabel) {
      categoryLabel = tx.transaction_type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    }

    const splitDetails = (tx.transaction_splits || []).map((s) => ({
      category: s.category,
      amount: Number(s.amount) || 0,
      description: s.description || null,
    }));

    let particulars = tx.description?.trim() || categoryLabel;
    if (account.account_type === 'loan' && tx.transaction_type === 'loan_payment' && loanBreakdown) {
      particulars = `${particulars} [EMI: ${formatCurrency(Number(tx.amount), tx.currency || account.currency)} = Principal ${formatCurrency(loanBreakdown.principal, tx.currency || account.currency)} + Interest ${formatCurrency(loanBreakdown.interest, tx.currency || account.currency)}]`;
    } else if (account.account_type === 'loan' && tx.transaction_type === 'interest_charge' && delta === 0) {
      particulars = `${particulars} [Memo: Reflected in EMI Interest Component]`;
    }

    const formattedBalance = formatAccountingBalance(account.account_type, runningRaw);

    entries.push({
      id: tx.id,
      date: normalizeDateStr(tx.transaction_date),
      voucherRef: buildVoucherRef(tx, idx),
      transactionType: tx.transaction_type,
      particulars,
      counterparty,
      category: categoryLabel,
      splitDetails,
      loanBreakdown,
      debit,
      credit,
      runningBalanceRaw: runningRaw,
      runningBalanceDisplay: formattedBalance.display,
      balanceSide: formattedBalance.side,
      currency: tx.currency || account.currency,
    });
  });

  const openingFmt = formatAccountingBalance(account.account_type, openingBalanceRaw);
  const closingFmt = formatAccountingBalance(account.account_type, closingBalanceRaw);
  const reconciliationDiff = round2(Math.abs(runningRaw - closingBalanceRaw));
  const netMovementSigned = round2(closingBalanceRaw - openingBalanceRaw);

  const now = new Date();
  const refDatePart = normalizeDateStr(now).replace(/-/g, '');
  const refAccPart = account.id.replace(/-/g, '').slice(0, 4).toUpperCase();

  return {
    account,
    classification,
    convention,
    statementRef: `SOA-${refDatePart}-${refAccPart}`,
    generatedAt: now.toISOString(),
    startDate: startNorm,
    endDate: endNorm,
    openingBalanceRaw,
    openingBalanceDisplay: openingFmt.display,
    openingSide: openingFmt.side,
    closingBalanceRaw,
    closingBalanceDisplay: closingFmt.display,
    closingSide: closingFmt.side,
    totalDebits,
    totalCredits,
    netMovementSigned,
    entryCount: entries.length,
    isReconciled: reconciliationDiff < 0.02,
    reconciliationDiff,
    entries,
  };
}

export function generateConsolidatedStatements(params: {
  accounts: Account[];
  transactions: Transaction[];
  loanEMIPayments?: LoanEMIPayment[];
  categories?: ExpenseCategory[];
  startDate: string;
  endDate: string;
  currency: string;
  convention?: LedgerConvention;
}): ConsolidatedStatementsResult {
  const {
    accounts,
    transactions,
    loanEMIPayments = [],
    startDate,
    endDate,
    currency,
    convention = 'accounting',
  } = params;

  const startNorm = normalizeDateStr(startDate);
  const endNorm = normalizeDateStr(endDate);
  const txIdMap = buildLoanPaymentMap(loanEMIPayments);

  // Generate individual statements for all accounts using Accounting Ledger basis
  const accountStatements = accounts.map((acc) =>
    generateAccountStatement({
      account: acc,
      allAccounts: accounts,
      transactions,
      loanEMIPayments,
      startDate: startNorm,
      endDate: endNorm,
      convention,
    })
  );

  // Always compute double-entry accounting statements using the ledger opening/closing raw balances
  const currentAssets: BalanceSheetLine[] = [];
  const currentLiabilities: BalanceSheetLine[] = [];
  const nonCurrentLiabilities: BalanceSheetLine[] = [];

  for (const st of accountStatements) {
    const acc = st.account;
    const maskedNumber = acc.last_4_digits ? `••••${acc.last_4_digits}` : 'N/A';
    const rawClose = st.closingBalanceRaw;

    if (acc.account_type === 'cash' || acc.account_type === 'bank') {
      if (rawClose >= 0) {
        currentAssets.push({
          accountId: acc.id,
          accountName: acc.account_name,
          institutionName: acc.institution_name || (acc.account_type === 'cash' ? 'Physical Cash' : 'Bank'),
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: rawClose,
        });
      } else {
        // Bank overdraft is a current liability per Ind AS 1 / IAS 1
        currentLiabilities.push({
          accountId: acc.id,
          accountName: `${acc.account_name} (Overdraft)`,
          institutionName: acc.institution_name || 'Bank',
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: Math.abs(rawClose),
        });
      }
    } else if (acc.account_type === 'credit_card' || acc.account_type === 'pay_later') {
      const securityTag =
        acc.account_type === 'pay_later' && acc.creditor_type
          ? `[${acc.creditor_type === 'secured' ? 'Secured' : 'Unsecured'}${acc.collateral_details ? `: ${acc.collateral_details}` : ''}] `
          : '';
      const instLabel = `${securityTag}${acc.institution_name || (acc.account_type === 'pay_later' ? 'Creditor / Pay Later' : 'Card Issuer')}`;
      if (rawClose >= 0) {
        currentLiabilities.push({
          accountId: acc.id,
          accountName: acc.account_name,
          institutionName: instLabel,
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: rawClose,
        });
      } else {
        // Advance credit / overpayment on credit card or pay_later is a Current Asset (Prepayment)
        currentAssets.push({
          accountId: acc.id,
          accountName: `${acc.account_name} (Advance Credit)`,
          institutionName: instLabel,
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: Math.abs(rawClose),
        });
      }
    } else if (acc.account_type === 'loan') {
      const loanSecurityTag = acc.creditor_type
        ? `[${acc.creditor_type === 'secured' ? 'Secured' : 'Unsecured'}${acc.collateral_details ? `: ${acc.collateral_details}` : ''}] `
        : '';
      const loanInstLabel = `${loanSecurityTag}${acc.institution_name || 'Lender'}`;
      if (rawClose >= 0) {
        nonCurrentLiabilities.push({
          accountId: acc.id,
          accountName: acc.account_name,
          institutionName: loanInstLabel,
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: rawClose,
        });
      } else {
        currentAssets.push({
          accountId: acc.id,
          accountName: `${acc.account_name} (Overpaid)`,
          institutionName: loanInstLabel,
          maskedNumber,
          accountType: acc.account_type,
          currency: acc.currency,
          amount: Math.abs(rawClose),
        });
      }
    }
  }

  const totalAssets = round2(currentAssets.reduce((s, l) => s + l.amount, 0));
  const totalLiabilities = round2(
    currentLiabilities.reduce((s, l) => s + l.amount, 0) +
      nonCurrentLiabilities.reduce((s, l) => s + l.amount, 0)
  );
  const netWorth = round2(totalAssets - totalLiabilities);

  const balanceSheet: BalanceSheetResult = {
    asOfDate: endNorm,
    currency,
    currentAssets,
    totalAssets,
    currentLiabilities,
    nonCurrentLiabilities,
    totalLiabilities,
    netWorth,
    isBalanced: Math.abs(totalAssets - (totalLiabilities + netWorth)) < 0.02,
  };

  // Income & Expenditure (P&L) for [startNorm, endNorm]
  const periodTransactions = transactions
    .filter((tx) => {
      const d = normalizeDateStr(tx.transaction_date);
      return d >= startNorm && d <= endNorm;
    })
    .sort((a, b) => normalizeDateStr(a.transaction_date).localeCompare(normalizeDateStr(b.transaction_date)));

  const incomeMap = new Map<string, { amount: number; count: number }>();
  const expenseMap = new Map<string, { amount: number; count: number }>();
  let financeCostInterest = 0;

  for (const tx of periodTransactions) {
    const amt = Number(tx.amount) || 0;

    if (tx.transaction_type === 'income') {
      const head = tx.income_category
        ? getIncomeCategoryName(tx.income_category)
        : tx.category || 'Other Income';
      const prev = incomeMap.get(head) || { amount: 0, count: 0 };
      incomeMap.set(head, { amount: round2(prev.amount + amt), count: prev.count + 1 });
    } else if (tx.transaction_type === 'expense') {
      if (tx.transaction_splits && tx.transaction_splits.length > 0) {
        for (const split of tx.transaction_splits) {
          const head = split.category || 'Uncategorized Expense';
          const prev = expenseMap.get(head) || { amount: 0, count: 0 };
          expenseMap.set(head, {
            amount: round2(prev.amount + (Number(split.amount) || 0)),
            count: prev.count + 1,
          });
        }
      } else {
        const head = tx.category || 'Uncategorized Expense';
        const prev = expenseMap.get(head) || { amount: 0, count: 0 };
        expenseMap.set(head, { amount: round2(prev.amount + amt), count: prev.count + 1 });
      }
    } else if (tx.transaction_type === 'loan_payment') {
      const payment = findMatchingLoanPayment(tx, loanEMIPayments, txIdMap);
      if (payment) {
        financeCostInterest = round2(financeCostInterest + (Number(payment.interest_component) || 0));
      }
    } else if (tx.transaction_type === 'interest_charge') {
      // Bank/Cash interest earned is income; Loan/Card/Creditor interest charged is finance cost
      const targetAcc = accounts.find((a) => a.id === tx.to_account_id);
      if (targetAcc && (targetAcc.account_type === 'bank' || targetAcc.account_type === 'cash')) {
        const head = 'Interest Income';
        const prev = incomeMap.get(head) || { amount: 0, count: 0 };
        incomeMap.set(head, { amount: round2(prev.amount + amt), count: prev.count + 1 });
      } else if (targetAcc) {
        const { delta } = getSignedDatabaseDelta(targetAcc, tx, loanEMIPayments, txIdMap, transactions);
        if (delta > 0) {
          financeCostInterest = round2(financeCostInterest + delta);
        }
      }
    }
  }

  const totalIncome = round2(Array.from(incomeMap.values()).reduce((s, v) => s + v.amount, 0));
  const totalOperatingExpenses = round2(
    Array.from(expenseMap.values()).reduce((s, v) => s + v.amount, 0)
  );
  const totalExpenses = round2(totalOperatingExpenses + financeCostInterest);
  const netSurplusOrDeficit = round2(totalIncome - totalExpenses);
  const savingsRate = totalIncome > 0 ? round2((netSurplusOrDeficit / totalIncome) * 100) : 0;

  const incomeLines: IncomeExpenditureLine[] = Array.from(incomeMap.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([head, val]) => ({
      head,
      amount: val.amount,
      percentage: totalIncome > 0 ? round2((val.amount / totalIncome) * 100) : 0,
      transactionCount: val.count,
    }));

  const operatingExpenseLines: IncomeExpenditureLine[] = Array.from(expenseMap.entries())
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([head, val]) => ({
      head,
      amount: val.amount,
      percentage: totalExpenses > 0 ? round2((val.amount / totalExpenses) * 100) : 0,
      transactionCount: val.count,
    }));

  const incomeExpenditure: IncomeExpenditureResult = {
    startDate: startNorm,
    endDate: endNorm,
    currency,
    incomeLines,
    totalIncome,
    operatingExpenseLines,
    totalOperatingExpenses,
    financeCostInterest,
    totalExpenses,
    netSurplusOrDeficit,
    savingsRate,
  };

  // Trial Balance (Double-Entry General Ledger)
  const trialRows: TrialBalanceRow[] = [];
  let openingAssetsSum = 0;
  let openingLiabSum = 0;

  // Compute strict double-entry period debits & credits per account
  const accPeriodDr = new Map<string, number>();
  const accPeriodCr = new Map<string, number>();

  for (const st of accountStatements) {
    const acc = st.account;
    const isAsset = acc.account_type === 'cash' || acc.account_type === 'bank';
    if (isAsset) {
      openingAssetsSum = round2(openingAssetsSum + st.openingBalanceRaw);
    } else {
      openingLiabSum = round2(openingLiabSum + st.openingBalanceRaw);
    }

    // Recompute strictly using Double-Entry convention regardless of display convention
    let pDr = 0;
    let pCr = 0;
    for (const entry of st.entries) {
      if (convention === 'accounting') {
        pDr = round2(pDr + entry.debit);
        pCr = round2(pCr + entry.credit);
      } else {
        // Invert passbook convention back to strict double-entry accounting
        pDr = round2(pDr + entry.credit);
        pCr = round2(pCr + entry.debit);
      }
    }
    accPeriodDr.set(acc.id, pDr);
    accPeriodCr.set(acc.id, pCr);
  }

  // Real Accounts (Assets & Liabilities)
  accountStatements.forEach((st, idx) => {
    const acc = st.account;
    const isAsset = acc.account_type === 'cash' || acc.account_type === 'bank';
    const openDr = isAsset
      ? st.openingBalanceRaw >= 0
        ? st.openingBalanceRaw
        : 0
      : st.openingBalanceRaw < 0
        ? Math.abs(st.openingBalanceRaw)
        : 0;
    const openCr = isAsset
      ? st.openingBalanceRaw < 0
        ? Math.abs(st.openingBalanceRaw)
        : 0
      : st.openingBalanceRaw >= 0
        ? st.openingBalanceRaw
        : 0;

    const pDr = accPeriodDr.get(acc.id) || 0;
    const pCr = accPeriodCr.get(acc.id) || 0;

    const closeDr = isAsset
      ? st.closingBalanceRaw >= 0
        ? st.closingBalanceRaw
        : 0
      : st.closingBalanceRaw < 0
        ? Math.abs(st.closingBalanceRaw)
        : 0;
    const closeCr = isAsset
      ? st.closingBalanceRaw < 0
        ? Math.abs(st.closingBalanceRaw)
        : 0
      : st.closingBalanceRaw >= 0
        ? st.closingBalanceRaw
        : 0;

    trialRows.push({
      accountCode: isAsset ? `10${idx + 1}` : `20${idx + 1}`,
      accountHead: `${acc.account_name}${acc.last_4_digits ? ` (••••${acc.last_4_digits})` : ''}`,
      classification: isAsset ? 'Asset' : 'Liability',
      openingDr: round2(openDr),
      openingCr: round2(openCr),
      periodDr: pDr,
      periodCr: pCr,
      closingDr: round2(closeDr),
      closingCr: round2(closeCr),
    });
  });

  // Equity / Retained Capital (Opening Net Worth b/f)
  const openingNetWorth = round2(openingAssetsSum - openingLiabSum);
  // Check for any orphan transactions without a valid account leg in period
  let periodSuspenseAdj = 0;
  for (const tx of periodTransactions) {
    const amt = Number(tx.amount) || 0;
    if (tx.transaction_type === 'income' && !tx.to_account_id) periodSuspenseAdj -= amt;
    if (tx.transaction_type === 'expense' && !tx.from_account_id) periodSuspenseAdj += amt;
    if (tx.transaction_type === 'withdrawal') {
      if (!tx.from_account_id) periodSuspenseAdj -= amt;
      if (!tx.to_account_id) periodSuspenseAdj += amt;
    }
    if (tx.transaction_type === 'transfer') {
      if (!tx.from_account_id) periodSuspenseAdj -= amt;
      if (!tx.to_account_id) periodSuspenseAdj += amt;
    }
    if (tx.transaction_type === 'loan_payment' && !tx.from_account_id) periodSuspenseAdj += amt;
    if (tx.transaction_type === 'credit_card_repayment' && (!tx.from_account_id || !tx.to_account_id)) {
      if (!tx.from_account_id) periodSuspenseAdj += amt;
      if (!tx.to_account_id) periodSuspenseAdj -= amt;
    }
  }

  trialRows.push({
    accountCode: '301',
    accountHead: 'Owner Equity / Retained Surplus (Opening b/f)',
    classification: 'Equity',
    openingDr: openingNetWorth < 0 ? Math.abs(openingNetWorth) : 0,
    openingCr: openingNetWorth >= 0 ? openingNetWorth : 0,
    periodDr: periodSuspenseAdj > 0 ? round2(periodSuspenseAdj) : 0,
    periodCr: periodSuspenseAdj < 0 ? round2(Math.abs(periodSuspenseAdj)) : 0,
    closingDr:
      round2(openingNetWorth - periodSuspenseAdj) < 0
        ? Math.abs(round2(openingNetWorth - periodSuspenseAdj))
        : 0,
    closingCr:
      round2(openingNetWorth - periodSuspenseAdj) >= 0
        ? round2(openingNetWorth - periodSuspenseAdj)
        : 0,
  });

  // Nominal Accounts: Income Heads (Credit normal)
  incomeLines.forEach((line, idx) => {
    trialRows.push({
      accountCode: `40${idx + 1}`,
      accountHead: `Income — ${line.head}`,
      classification: 'Income',
      openingDr: 0,
      openingCr: 0,
      periodDr: 0,
      periodCr: line.amount,
      closingDr: 0,
      closingCr: line.amount,
    });
  });

  // Nominal Accounts: Expense Heads (Debit normal)
  operatingExpenseLines.forEach((line, idx) => {
    trialRows.push({
      accountCode: `50${idx + 1}`,
      accountHead: `Expense — ${line.head}`,
      classification: 'Expense',
      openingDr: 0,
      openingCr: 0,
      periodDr: line.amount,
      periodCr: 0,
      closingDr: line.amount,
      closingCr: 0,
    });
  });

  if (financeCostInterest > 0) {
    trialRows.push({
      accountCode: '599',
      accountHead: 'Finance Cost — Loan Interest Expense',
      classification: 'Expense',
      openingDr: 0,
      openingCr: 0,
      periodDr: financeCostInterest,
      periodCr: 0,
      closingDr: financeCostInterest,
      closingCr: 0,
    });
  }

  const trialTotals = trialRows.reduce(
    (acc, r) => ({
      openingDr: round2(acc.openingDr + r.openingDr),
      openingCr: round2(acc.openingCr + r.openingCr),
      periodDr: round2(acc.periodDr + r.periodDr),
      periodCr: round2(acc.periodCr + r.periodCr),
      closingDr: round2(acc.closingDr + r.closingDr),
      closingCr: round2(acc.closingCr + r.closingCr),
    }),
    { openingDr: 0, openingCr: 0, periodDr: 0, periodCr: 0, closingDr: 0, closingCr: 0 }
  );

  const trialBalance: TrialBalanceResult = {
    startDate: startNorm,
    endDate: endNorm,
    currency,
    rows: trialRows,
    totals: trialTotals,
    isOpeningBalanced: Math.abs(trialTotals.openingDr - trialTotals.openingCr) < 0.05,
    isPeriodBalanced: Math.abs(trialTotals.periodDr - trialTotals.periodCr) < 0.05,
    isClosingBalanced: Math.abs(trialTotals.closingDr - trialTotals.closingCr) < 0.05,
  };

  // Statement of Cash Flows (IAS 7 / Ind AS 7) over Cash & Bank Equivalents
  const cashBankStatements = accountStatements.filter(
    (st) => st.account.account_type === 'cash' || st.account.account_type === 'bank'
  );
  const cashBankIds = new Set(cashBankStatements.map((st) => st.account.id));
  const accountTypeMap = new Map(accounts.map((a) => [a.id, a.account_type]));

  const openingCashAndBank = round2(
    cashBankStatements.reduce((s, st) => s + st.openingBalanceRaw, 0)
  );
  const closingCashAndBank = round2(
    cashBankStatements.reduce((s, st) => s + st.closingBalanceRaw, 0)
  );

  let cashReceiptsFromIncome = 0;
  let cashPaidForExpenses = 0;
  let cashPaidForLoanInterest = 0;
  let loanPrincipalRepaid = 0;
  let creditCardRepayments = 0;
  let creditCardCashAdvances = 0;
  let internalContraTransfers = 0;

  for (const tx of periodTransactions) {
    const amt = Number(tx.amount) || 0;
    const fromIsCashBank = tx.from_account_id ? cashBankIds.has(tx.from_account_id) : false;
    const toIsCashBank = tx.to_account_id ? cashBankIds.has(tx.to_account_id) : false;
    const fromType = tx.from_account_id ? accountTypeMap.get(tx.from_account_id) : undefined;
    const toType = tx.to_account_id ? accountTypeMap.get(tx.to_account_id) : undefined;

    switch (tx.transaction_type) {
      case 'income':
        if (toIsCashBank) cashReceiptsFromIncome = round2(cashReceiptsFromIncome + amt);
        break;
      case 'expense':
        if (fromIsCashBank) cashPaidForExpenses = round2(cashPaidForExpenses + amt);
        break;
      case 'loan_payment':
        if (fromIsCashBank) {
          const payment = findMatchingLoanPayment(tx, loanEMIPayments, txIdMap);
          const interest = payment ? Number(payment.interest_component) || 0 : 0;
          const principal = payment ? Number(payment.principal_component) || amt : amt;
          cashPaidForLoanInterest = round2(cashPaidForLoanInterest + interest);
          loanPrincipalRepaid = round2(loanPrincipalRepaid + principal);
        }
        break;
      case 'interest_charge':
        if (toIsCashBank) cashReceiptsFromIncome = round2(cashReceiptsFromIncome + amt);
        break;
      case 'credit_card_repayment':
        if (fromIsCashBank) creditCardRepayments = round2(creditCardRepayments + amt);
        break;
      case 'withdrawal':
      case 'transfer':
        if (fromIsCashBank && toIsCashBank) {
          internalContraTransfers = round2(internalContraTransfers + amt);
        } else if (
          (fromType === 'credit_card' || fromType === 'pay_later' || fromType === 'loan') &&
          toIsCashBank
        ) {
          creditCardCashAdvances = round2(creditCardCashAdvances + amt);
        } else if (
          fromIsCashBank &&
          (toType === 'credit_card' || toType === 'pay_later' || toType === 'loan')
        ) {
          creditCardRepayments = round2(creditCardRepayments + amt);
        } else if (fromIsCashBank && !toIsCashBank) {
          cashPaidForExpenses = round2(cashPaidForExpenses + amt);
        } else if (!fromIsCashBank && toIsCashBank) {
          cashReceiptsFromIncome = round2(cashReceiptsFromIncome + amt);
        }
        break;
    }
  }

  const netOperatingCashFlow = round2(
    cashReceiptsFromIncome - cashPaidForExpenses - cashPaidForLoanInterest
  );
  const netFinancingCashFlow = round2(
    creditCardCashAdvances - loanPrincipalRepaid - creditCardRepayments
  );
  const netChangeInCash = round2(netOperatingCashFlow + netFinancingCashFlow);
  const expectedClosingCashAndBank = round2(openingCashAndBank + netChangeInCash);

  const cashFlow: CashFlowResult = {
    startDate: startNorm,
    endDate: endNorm,
    currency,
    openingCashAndBank,
    operatingActivities: {
      cashReceiptsFromIncome,
      cashPaidForExpenses,
      cashPaidForLoanInterest,
      netOperatingCashFlow,
    },
    financingActivities: {
      loanPrincipalRepaid,
      creditCardRepayments,
      creditCardCashAdvances,
      netFinancingCashFlow,
    },
    internalContraTransfers,
    netChangeInCash,
    closingCashAndBank,
    expectedClosingCashAndBank,
    isReconciled: Math.abs(closingCashAndBank - expectedClosingCashAndBank) < 0.05,
  };

  const now = new Date();
  return {
    statementRef: `CFS-${normalizeDateStr(now).replace(/-/g, '')}`,
    generatedAt: now.toISOString(),
    startDate: startNorm,
    endDate: endNorm,
    currency,
    balanceSheet,
    incomeExpenditure,
    trialBalance,
    cashFlow,
    accountStatements,
  };
}

/**
 * Protects CSV output from Formula Injection (CWE-1236) and formats RFC 4180 cells
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  const formulaPrefix = /^[=+\-@\t\r]/;
  const safeStr = formulaPrefix.test(str) ? `'${str}` : str;
  return `"${safeStr.replace(/"/g, '""')}"`;
}

export function exportAccountStatementCSV(statement: AccountStatementResult): void {
  const { account } = statement;
  const rows: string[][] = [
    ['SMARTFINHUB - OFFICIAL STATEMENT OF ACCOUNT'],
    ['Statement Reference', statement.statementRef],
    ['Account Name', account.account_name],
    ['Institution', account.institution_name || 'N/A'],
    ['Account Number', account.last_4_digits ? `****${account.last_4_digits}` : 'N/A'],
    ['Classification', `${statement.classification.category} (${statement.classification.subCategory})`],
    ['Accounting Standard', statement.convention === 'accounting' ? 'Double-Entry Ledger (Ind AS / IFRS / GAAP)' : 'Bank / Card Passbook View'],
    ['Period From', statement.startDate, 'Period To', statement.endDate],
    ['Currency', account.currency],
    ['Reconciliation Status', statement.isReconciled ? 'RECONCILED' : `VARIANCE (${statement.reconciliationDiff})`],
    [],
    ['Opening Balance (b/f)', `${statement.openingBalanceDisplay.toFixed(2)} ${statement.openingSide}`],
    ['Total Debits (Dr)', statement.totalDebits.toFixed(2)],
    ['Total Credits (Cr)', statement.totalCredits.toFixed(2)],
    ['Closing Balance (c/f)', `${statement.closingBalanceDisplay.toFixed(2)} ${statement.closingSide}`],
    [],
    ['Date', 'Voucher Ref', 'Type', 'Particulars', 'Counterparty', 'Category', 'Debit (Dr)', 'Credit (Cr)', 'Balance', 'Dr/Cr'],
    [
      statement.startDate,
      'OPEN-BF',
      'opening_balance',
      'Balance Brought Forward (b/f)',
      '-',
      '-',
      '',
      '',
      statement.openingBalanceDisplay.toFixed(2),
      statement.openingSide,
    ],
  ];

  for (const e of statement.entries) {
    const splitNote =
      e.splitDetails.length > 0
        ? ` [Splits: ${e.splitDetails.map((s) => `${s.category}=${s.amount.toFixed(2)}`).join('; ')}]`
        : '';
    rows.push([
      e.date,
      e.voucherRef,
      e.transactionType,
      `${e.particulars}${splitNote}`,
      e.counterparty,
      e.category,
      e.debit > 0 ? e.debit.toFixed(2) : '',
      e.credit > 0 ? e.credit.toFixed(2) : '',
      e.runningBalanceDisplay.toFixed(2),
      e.balanceSide,
    ]);
  }

  rows.push([
    statement.endDate,
    'CLOSE-CF',
    'closing_balance',
    'Totals & Balance Carried Forward (c/f)',
    '-',
    '-',
    statement.totalDebits.toFixed(2),
    statement.totalCredits.toFixed(2),
    statement.closingBalanceDisplay.toFixed(2),
    statement.closingSide,
  ]);

  const csvContent = '\uFEFF' + rows.map((r) => r.map(sanitizeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Statement_${account.account_name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${statement.startDate}_to_${statement.endDate}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportConsolidatedStatementsCSV(consolidated: ConsolidatedStatementsResult): void {
  const rows: string[][] = [
    ['SMARTFINHUB - CONSOLIDATED FINANCIAL STATEMENTS'],
    ['Statement Reference', consolidated.statementRef],
    ['Reporting Period', `${consolidated.startDate} to ${consolidated.endDate}`],
    ['Reporting Currency', consolidated.currency],
    ['Standards Basis', 'Ind AS 1 / IAS 1 / IAS 7 / Double-Entry GAAP'],
    [],
    ['1. STATEMENT OF FINANCIAL POSITION (BALANCE SHEET) AS OF', consolidated.balanceSheet.asOfDate],
    ['Classification', 'Account', 'Institution', 'Account No.', 'Amount'],
  ];

  for (const a of consolidated.balanceSheet.currentAssets) {
    rows.push(['Current Asset', a.accountName, a.institutionName, a.maskedNumber, a.amount.toFixed(2)]);
  }
  rows.push(['TOTAL ASSETS', '', '', '', consolidated.balanceSheet.totalAssets.toFixed(2)]);

  for (const l of consolidated.balanceSheet.currentLiabilities) {
    rows.push(['Current Liability', l.accountName, l.institutionName, l.maskedNumber, l.amount.toFixed(2)]);
  }
  for (const l of consolidated.balanceSheet.nonCurrentLiabilities) {
    rows.push(['Non-Current Liability', l.accountName, l.institutionName, l.maskedNumber, l.amount.toFixed(2)]);
  }
  rows.push(['TOTAL LIABILITIES', '', '', '', consolidated.balanceSheet.totalLiabilities.toFixed(2)]);
  rows.push(['NET WORTH / OWNER EQUITY', '', '', '', consolidated.balanceSheet.netWorth.toFixed(2)]);

  rows.push([]);
  rows.push(['2. INCOME & EXPENDITURE STATEMENT', `${consolidated.startDate} to ${consolidated.endDate}`]);
  rows.push(['Section', 'Head', 'Tx Count', '% Share', 'Amount']);
  for (const i of consolidated.incomeExpenditure.incomeLines) {
    rows.push(['Income', i.head, String(i.transactionCount), `${i.percentage}%`, i.amount.toFixed(2)]);
  }
  rows.push(['Total Income', '', '', '100%', consolidated.incomeExpenditure.totalIncome.toFixed(2)]);
  for (const e of consolidated.incomeExpenditure.operatingExpenseLines) {
    rows.push(['Operating Expense', e.head, String(e.transactionCount), `${e.percentage}%`, e.amount.toFixed(2)]);
  }
  if (consolidated.incomeExpenditure.financeCostInterest > 0) {
    rows.push([
      'Finance Cost',
      'Loan Interest Paid/Charged',
      '-',
      '-',
      consolidated.incomeExpenditure.financeCostInterest.toFixed(2),
    ]);
  }
  rows.push(['Total Expenses', '', '', '', consolidated.incomeExpenditure.totalExpenses.toFixed(2)]);
  rows.push(['Net Surplus / (Deficit)', '', '', `${consolidated.incomeExpenditure.savingsRate}%`, consolidated.incomeExpenditure.netSurplusOrDeficit.toFixed(2)]);

  rows.push([]);
  rows.push(['3. GENERAL LEDGER TRIAL BALANCE']);
  rows.push(['Code', 'Account Head', 'Class', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr']);
  for (const r of consolidated.trialBalance.rows) {
    rows.push([
      r.accountCode,
      r.accountHead,
      r.classification,
      r.openingDr.toFixed(2),
      r.openingCr.toFixed(2),
      r.periodDr.toFixed(2),
      r.periodCr.toFixed(2),
      r.closingDr.toFixed(2),
      r.closingCr.toFixed(2),
    ]);
  }
  rows.push([
    'TOTAL',
    '',
    '',
    consolidated.trialBalance.totals.openingDr.toFixed(2),
    consolidated.trialBalance.totals.openingCr.toFixed(2),
    consolidated.trialBalance.totals.periodDr.toFixed(2),
    consolidated.trialBalance.totals.periodCr.toFixed(2),
    consolidated.trialBalance.totals.closingDr.toFixed(2),
    consolidated.trialBalance.totals.closingCr.toFixed(2),
  ]);

  const csvContent = '\uFEFF' + rows.map((r) => r.map(sanitizeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Consolidated_Financial_Statements_${consolidated.startDate}_to_${consolidated.endDate}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generatePrintableStatementHTML(params: {
  mode: 'single' | 'consolidated';
  accountHolder: string;
  statement?: AccountStatementResult;
  consolidated?: ConsolidatedStatementsResult;
  includeDisclosures: boolean;
}): string {
  const { mode, accountHolder, statement, consolidated, includeDisclosures } = params;
  const title =
    mode === 'single' && statement
      ? `Statement of Account — ${statement.account.account_name}`
      : 'Consolidated Statement of Accounts';

  const baseStyles = `
    <style>
      @page { size: A4; margin: 14mm 12mm; }
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        color: #0f172a;
        font-size: 11px;
        line-height: 1.45;
        margin: 0;
        padding: 16px;
        background: #ffffff;
      }
      .header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 2px solid #0f172a;
        padding-bottom: 12px;
        margin-bottom: 16px;
      }
      .brand { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
      .brand-sub { font-size: 10px; color: #475569; text-transform: uppercase; letter-spacing: 0.06em; }
      .doc-title { text-align: right; }
      .doc-title h1 { margin: 0; font-size: 16px; font-weight: 700; color: #0f172a; }
      .doc-title p { margin: 2px 0 0; font-size: 10px; color: #475569; }
      .meta-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 10px 12px;
        margin-bottom: 14px;
      }
      .meta-item label { display: block; font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 600; }
      .meta-item span { font-size: 11px; font-weight: 600; color: #0f172a; }
      .summary-strip {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-bottom: 16px;
      }
      .summary-box {
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 8px 10px;
      }
      .summary-box label { display: block; font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 600; }
      .summary-box .val { font-size: 13px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
      h2 {
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        border-bottom: 1px solid #cbd5e1;
        padding-bottom: 4px;
        margin: 18px 0 8px;
        color: #1e293b;
        page-break-after: avoid;
      }
      table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-variant-numeric: tabular-nums; }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
      th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
      th { background: #f1f5f9; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.03em; color: #334155; font-weight: 700; }
      .num { text-align: right; white-space: nowrap; }
      .center { text-align: center; }
      .total-row td { background: #f1f5f9; font-weight: 700; border-top: 2px solid #64748b; }
      .bf-row td { background: #f8fafc; font-style: italic; color: #334155; }
      .badge-ok { display: inline-block; padding: 1px 6px; border-radius: 4px; background: #dcfce7; color: #166534; font-size: 9px; font-weight: 700; }
      .notes {
        margin-top: 16px;
        padding: 10px 12px;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 9.5px;
        color: #334155;
        page-break-inside: avoid;
      }
      .footer {
        margin-top: 18px;
        border-top: 1px solid #cbd5e1;
        padding-top: 8px;
        display: flex;
        justify-content: space-between;
        font-size: 9px;
        color: #64748b;
      }
      .page-break { page-break-before: always; }
      @media print {
        body { padding: 0; }
      }
    </style>
  `;

  let bodyHtml = '';

  if (mode === 'single' && statement) {
    const acc = statement.account;
    const curr = acc.currency;
    bodyHtml = `
      <div class="header">
        <div>
          <div class="brand">SmartFinHub</div>
          <div class="brand-sub">Double-Entry Personal Accounting System</div>
        </div>
        <div class="doc-title">
          <h1>STATEMENT OF ACCOUNT</h1>
          <p>Ref: ${escapeHtml(statement.statementRef)} • ${statement.isReconciled ? '<span class="badge-ok">RECONCILED</span>' : 'VARIANCE DETECTED'}</p>
        </div>
      </div>

      <div class="meta-grid">
        <div class="meta-item"><label>Account Holder</label><span>${escapeHtml(accountHolder)}</span></div>
        <div class="meta-item"><label>Account & Institution</label><span>${escapeHtml(acc.account_name)} (${escapeHtml(acc.institution_name || '-')})</span></div>
        <div class="meta-item"><label>Account No. / Type</label><span>${escapeHtml(acc.last_4_digits ? `••••${acc.last_4_digits}` : 'N/A')} • ${escapeHtml(acc.account_type.replace('_', ' ').toUpperCase())}</span></div>
        <div class="meta-item"><label>Statement Period</label><span>${escapeHtml(statement.startDate)} to ${escapeHtml(statement.endDate)}</span></div>
        <div class="meta-item"><label>Accounting Class</label><span>${escapeHtml(statement.classification.category)} (${escapeHtml(statement.classification.subCategory)})</span></div>
        <div class="meta-item"><label>Ledger Convention</label><span>${statement.convention === 'accounting' ? 'Double-Entry (Ind AS / IFRS / GAAP)' : 'Bank / Passbook View'}</span></div>
        <div class="meta-item"><label>Reporting Currency</label><span>${escapeHtml(curr)}</span></div>
        <div class="meta-item"><label>Generated At</label><span>${escapeHtml(new Date(statement.generatedAt).toLocaleString())}</span></div>
      </div>

      <div class="summary-strip">
        <div class="summary-box"><label>Opening Balance (b/f)</label><div class="val">${escapeHtml(formatCurrency(statement.openingBalanceDisplay, curr))} ${statement.openingSide}</div></div>
        <div class="summary-box"><label>Total Debits (Dr)</label><div class="val">${escapeHtml(formatCurrency(statement.totalDebits, curr))}</div></div>
        <div class="summary-box"><label>Total Credits (Cr)</label><div class="val">${escapeHtml(formatCurrency(statement.totalCredits, curr))}</div></div>
        <div class="summary-box"><label>Closing Balance (c/f)</label><div class="val">${escapeHtml(formatCurrency(statement.closingBalanceDisplay, curr))} ${statement.closingSide}</div></div>
      </div>

      <h2>General Ledger Transactions (${statement.entryCount} entries)</h2>
      <table>
        <thead>
          <tr>
            <th style="width: 78px;">Date</th>
            <th style="width: 82px;">Voucher Ref</th>
            <th>Particulars & Counterparty</th>
            <th style="width: 110px;">Account Head / Category</th>
            <th class="num" style="width: 88px;">Debit (Dr)</th>
            <th class="num" style="width: 88px;">Credit (Cr)</th>
            <th class="num" style="width: 105px;">Balance</th>
          </tr>
        </thead>
        <tbody>
          <tr class="bf-row">
            <td>${escapeHtml(statement.startDate)}</td>
            <td>OPEN-BF</td>
            <td>Balance Brought Forward (b/f)</td>
            <td>Opening Balance</td>
            <td class="num">-</td>
            <td class="num">-</td>
            <td class="num">${escapeHtml(formatCurrency(statement.openingBalanceDisplay, curr))} ${statement.openingSide}</td>
          </tr>
          ${
            statement.entries.length === 0
              ? `<tr><td colspan="7" class="center">No transactions recorded during this statement period.</td></tr>`
              : statement.entries
                  .map((e) => {
                    const splitLine =
                      e.splitDetails.length > 0
                        ? `<br/><small style="color:#475569;">Splits: ${e.splitDetails
                            .map((s) => `${escapeHtml(s.category)} (${escapeHtml(formatCurrency(s.amount, e.currency))})`)
                            .join(', ')}</small>`
                        : '';
                    return `
                      <tr>
                        <td>${escapeHtml(e.date)}</td>
                        <td>${escapeHtml(e.voucherRef)}</td>
                        <td><strong>${escapeHtml(e.particulars)}</strong><br/><small style="color:#475569;">Counterparty: ${escapeHtml(e.counterparty)}</small>${splitLine}</td>
                        <td>${escapeHtml(e.category)}</td>
                        <td class="num">${e.debit > 0 ? escapeHtml(formatCurrency(e.debit, e.currency)) : '-'}</td>
                        <td class="num">${e.credit > 0 ? escapeHtml(formatCurrency(e.credit, e.currency)) : '-'}</td>
                        <td class="num">${escapeHtml(formatCurrency(e.runningBalanceDisplay, e.currency))} ${e.balanceSide}</td>
                      </tr>
                    `;
                  })
                  .join('')
          }
          <tr class="total-row">
            <td colspan="4">Period Totals & Balance Carried Forward (c/f)</td>
            <td class="num">${escapeHtml(formatCurrency(statement.totalDebits, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(statement.totalCredits, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(statement.closingBalanceDisplay, curr))} ${statement.closingSide}</td>
          </tr>
        </tbody>
      </table>
    `;
  } else if (mode === 'consolidated' && consolidated) {
    const curr = consolidated.currency;
    const bs = consolidated.balanceSheet;
    const pl = consolidated.incomeExpenditure;
    const tb = consolidated.trialBalance;
    const cf = consolidated.cashFlow;

    bodyHtml = `
      <div class="header">
        <div>
          <div class="brand">SmartFinHub</div>
          <div class="brand-sub">Consolidated Financial Statements (Ind AS / IFRS / GAAP)</div>
        </div>
        <div class="doc-title">
          <h1>CONSOLIDATED STATEMENT OF ACCOUNTS</h1>
          <p>Ref: ${escapeHtml(consolidated.statementRef)} • Trial Balance: ${tb.isClosingBalanced ? '<span class="badge-ok">BALANCED (Dr = Cr)</span>' : 'CHECK VARIANCE'}</p>
        </div>
      </div>

      <div class="meta-grid">
        <div class="meta-item"><label>Reporting Entity / Holder</label><span>${escapeHtml(accountHolder)}</span></div>
        <div class="meta-item"><label>Reporting Period</label><span>${escapeHtml(consolidated.startDate)} to ${escapeHtml(consolidated.endDate)}</span></div>
        <div class="meta-item"><label>Reporting Currency</label><span>${escapeHtml(curr)}</span></div>
        <div class="meta-item"><label>Generated At</label><span>${escapeHtml(new Date(consolidated.generatedAt).toLocaleString())}</span></div>
      </div>

      <h2>1. Statement of Financial Position (Balance Sheet) — As of ${escapeHtml(bs.asOfDate)}</h2>
      <table>
        <thead>
          <tr><th>Classification</th><th>Account Name</th><th>Institution</th><th>Account No.</th><th class="num">Amount (${escapeHtml(curr)})</th></tr>
        </thead>
        <tbody>
          ${bs.currentAssets
            .map(
              (a) =>
                `<tr><td>Current Asset</td><td>${escapeHtml(a.accountName)}</td><td>${escapeHtml(a.institutionName)}</td><td>${escapeHtml(a.maskedNumber)}</td><td class="num">${escapeHtml(formatCurrency(a.amount, a.currency))}</td></tr>`
            )
            .join('')}
          <tr class="total-row"><td colspan="4">TOTAL ASSETS</td><td class="num">${escapeHtml(formatCurrency(bs.totalAssets, curr))}</td></tr>
          ${bs.currentLiabilities
            .map(
              (l) =>
                `<tr><td>Current Liability</td><td>${escapeHtml(l.accountName)}</td><td>${escapeHtml(l.institutionName)}</td><td>${escapeHtml(l.maskedNumber)}</td><td class="num">${escapeHtml(formatCurrency(l.amount, l.currency))}</td></tr>`
            )
            .join('')}
          ${bs.nonCurrentLiabilities
            .map(
              (l) =>
                `<tr><td>Non-Current Liability</td><td>${escapeHtml(l.accountName)}</td><td>${escapeHtml(l.institutionName)}</td><td>${escapeHtml(l.maskedNumber)}</td><td class="num">${escapeHtml(formatCurrency(l.amount, l.currency))}</td></tr>`
            )
            .join('')}
          <tr class="total-row"><td colspan="4">TOTAL LIABILITIES</td><td class="num">${escapeHtml(formatCurrency(bs.totalLiabilities, curr))}</td></tr>
          <tr class="total-row"><td colspan="4">NET WORTH / OWNER'S EQUITY (Assets - Liabilities)</td><td class="num">${bs.netWorth < 0 ? '-' : ''}${escapeHtml(formatCurrency(Math.abs(bs.netWorth), curr))}</td></tr>
        </tbody>
      </table>

      <h2>2. Income & Expenditure Statement (Statement of Profit & Loss)</h2>
      <table>
        <thead>
          <tr><th>Section</th><th>Category / Account Head</th><th class="num">Entries</th><th class="num">% Share</th><th class="num">Amount (${escapeHtml(curr)})</th></tr>
        </thead>
        <tbody>
          ${pl.incomeLines
            .map(
              (i) =>
                `<tr><td>Operating Income</td><td>${escapeHtml(i.head)}</td><td class="num">${i.transactionCount}</td><td class="num">${i.percentage}%</td><td class="num">${escapeHtml(formatCurrency(i.amount, curr))}</td></tr>`
            )
            .join('')}
          <tr class="total-row"><td colspan="4">TOTAL INCOME (A)</td><td class="num">${escapeHtml(formatCurrency(pl.totalIncome, curr))}</td></tr>
          ${pl.operatingExpenseLines
            .map(
              (e) =>
                `<tr><td>Operating Expense</td><td>${escapeHtml(e.head)}</td><td class="num">${e.transactionCount}</td><td class="num">${e.percentage}%</td><td class="num">${escapeHtml(formatCurrency(e.amount, curr))}</td></tr>`
            )
            .join('')}
          ${
            pl.financeCostInterest > 0
              ? `<tr><td>Finance Cost</td><td>Loan Interest Component</td><td class="num">-</td><td class="num">-</td><td class="num">${escapeHtml(formatCurrency(pl.financeCostInterest, curr))}</td></tr>`
              : ''
          }
          <tr class="total-row"><td colspan="4">TOTAL EXPENDITURE (B)</td><td class="num">${escapeHtml(formatCurrency(pl.totalExpenses, curr))}</td></tr>
          <tr class="total-row"><td colspan="4">NET SURPLUS / (DEFICIT) (A - B) • Savings Rate: ${pl.savingsRate}%</td><td class="num">${pl.netSurplusOrDeficit < 0 ? '-' : ''}${escapeHtml(formatCurrency(Math.abs(pl.netSurplusOrDeficit), curr))}</td></tr>
        </tbody>
      </table>

      <div class="page-break"></div>
      <h2>3. General Ledger Trial Balance (Double-Entry Verification)</h2>
      <table>
        <thead>
          <tr>
            <th>Code</th><th>Account Head</th><th>Class</th>
            <th class="num">Opening Dr</th><th class="num">Opening Cr</th>
            <th class="num">Period Dr</th><th class="num">Period Cr</th>
            <th class="num">Closing Dr</th><th class="num">Closing Cr</th>
          </tr>
        </thead>
        <tbody>
          ${tb.rows
            .map(
              (r) => `
                <tr>
                  <td>${escapeHtml(r.accountCode)}</td>
                  <td>${escapeHtml(r.accountHead)}</td>
                  <td>${escapeHtml(r.classification)}</td>
                  <td class="num">${r.openingDr > 0 ? escapeHtml(formatCurrency(r.openingDr, curr)) : '-'}</td>
                  <td class="num">${r.openingCr > 0 ? escapeHtml(formatCurrency(r.openingCr, curr)) : '-'}</td>
                  <td class="num">${r.periodDr > 0 ? escapeHtml(formatCurrency(r.periodDr, curr)) : '-'}</td>
                  <td class="num">${r.periodCr > 0 ? escapeHtml(formatCurrency(r.periodCr, curr)) : '-'}</td>
                  <td class="num">${r.closingDr > 0 ? escapeHtml(formatCurrency(r.closingDr, curr)) : '-'}</td>
                  <td class="num">${r.closingCr > 0 ? escapeHtml(formatCurrency(r.closingCr, curr)) : '-'}</td>
                </tr>
              `
            )
            .join('')}
          <tr class="total-row">
            <td colspan="3">TOTALS (DOUBLE-ENTRY PROOF)</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.openingDr, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.openingCr, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.periodDr, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.periodCr, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.closingDr, curr))}</td>
            <td class="num">${escapeHtml(formatCurrency(tb.totals.closingCr, curr))}</td>
          </tr>
        </tbody>
      </table>

      <h2>4. Statement of Cash Flows (IAS 7 / Ind AS 7 Direct Method)</h2>
      <table>
        <thead>
          <tr><th>Cash Flow Component</th><th class="num">Amount (${escapeHtml(curr)})</th></tr>
        </thead>
        <tbody>
          <tr class="bf-row"><td>Opening Cash & Bank Equivalents (${escapeHtml(cf.startDate)})</td><td class="num">${escapeHtml(formatCurrency(cf.openingCashAndBank, curr))}</td></tr>
          <tr><td>Cash Receipts from Income</td><td class="num">${escapeHtml(formatCurrency(cf.operatingActivities.cashReceiptsFromIncome, curr))}</td></tr>
          <tr><td>Less: Cash Paid for Operating Expenses</td><td class="num">-${escapeHtml(formatCurrency(cf.operatingActivities.cashPaidForExpenses, curr))}</td></tr>
          <tr><td>Less: Cash Paid for Loan Interest (Finance Cost)</td><td class="num">-${escapeHtml(formatCurrency(cf.operatingActivities.cashPaidForLoanInterest, curr))}</td></tr>
          <tr class="total-row"><td>Net Cash Flow from Operating Activities</td><td class="num">${cf.operatingActivities.netOperatingCashFlow < 0 ? '-' : ''}${escapeHtml(formatCurrency(Math.abs(cf.operatingActivities.netOperatingCashFlow), curr))}</td></tr>
          <tr><td>Loan Principal Repayments</td><td class="num">-${escapeHtml(formatCurrency(cf.financingActivities.loanPrincipalRepaid, curr))}</td></tr>
          <tr><td>Credit Card Bill Settlements</td><td class="num">-${escapeHtml(formatCurrency(cf.financingActivities.creditCardRepayments, curr))}</td></tr>
          <tr><td>Credit Card Cash Advances Received</td><td class="num">${escapeHtml(formatCurrency(cf.financingActivities.creditCardCashAdvances, curr))}</td></tr>
          <tr class="total-row"><td>Net Cash Flow from Financing Activities</td><td class="num">${cf.financingActivities.netFinancingCashFlow < 0 ? '-' : ''}${escapeHtml(formatCurrency(Math.abs(cf.financingActivities.netFinancingCashFlow), curr))}</td></tr>
          <tr><td>Internal Contra Transfers (Non-Cash Impacting)</td><td class="num">${escapeHtml(formatCurrency(cf.internalContraTransfers, curr))} (Memo)</td></tr>
          <tr class="total-row"><td>Closing Cash & Bank Equivalents (${escapeHtml(cf.endDate)}) ${cf.isReconciled ? '[RECONCILED]' : ''}</td><td class="num">${escapeHtml(formatCurrency(cf.closingCashAndBank, curr))}</td></tr>
        </tbody>
      </table>
    `;
  }

  const disclosuresHtml = includeDisclosures
    ? `
      <div class="notes">
        <strong>Significant Accounting Policies & Compliance Disclosures:</strong>
        <ol style="margin: 4px 0 0 16px; padding: 0;">
          <li><strong>Basis of Preparation:</strong> Prepared in accordance with Double-Entry Bookkeeping Principles, Ind AS 1 / IAS 1 (Presentation of Financial Statements), and Ind AS 7 / IAS 7 (Statement of Cash Flows).</li>
          <li><strong>Historical Rollback Integrity:</strong> Opening and closing balances for any historical reporting window are mathematically derived by reversing subsequent ledger entries from verified account balances.</li>
          <li><strong>Loan Bifurcation & Contra Elimination:</strong> Loan EMI payments are bifurcated into Principal Liability reduction and Finance Cost (Interest Expense). Internal inter-account transfers are treated as Contra Entries and eliminated from consolidated cash flows.</li>
          <li><strong>Data Privacy:</strong> Account numbers are masked (last 4 digits) in compliance with India's DPDP Act 2023.</li>
        </ol>
      </div>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  ${baseStyles}
</head>
<body>
  ${bodyHtml}
  ${disclosuresHtml}
  <div class="footer">
    <span>Generated by SmartFinHub Accounting Engine</span>
    <span>System-generated electronic statement — requires no physical signature</span>
  </div>
</body>
</html>`;
}
