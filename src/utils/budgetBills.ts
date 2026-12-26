import type {
  Account,
  EMITransaction,
  ExpenseCategory,
  LoanEMIPayment,
  RecurringBill,
  Transaction,
} from '@/types/types';
import { calculateEMI } from '@/utils/loanCalculations';

export type OutstandingBillKind =
  | 'cc_statement'
  | 'cc_emi'
  | 'loan_emi'
  | 'pay_later_due'
  | 'recurring_bill'
  | 'cc_unbilled';

export interface OutstandingBillItem {
  id: string;
  kind: OutstandingBillKind;
  isOperatingBill: boolean; // recurring fixed operating expense vs debt/liability settlement
  accountId: string | null;
  accountName: string;
  institutionName: string;
  maskedDigits: string | null;
  title: string;
  subtitle: string;
  dueDate: string | null;
  originalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  currency: string;
  status: 'overdue' | 'pending' | 'partial' | 'paid' | 'unbilled';
  suggestedCategoryId: string;
  suggestedCategoryName: string;
  isStatementDueThisMonth: boolean;
}

export interface MonthlyCreditAndLiabilitySummary {
  totalCreditCardLiability: number;
  totalPayLaterLiability: number;
  totalLoanLiability: number;
  totalLiabilities: number;
  creditExpensesInMonth: number;
  cashBankExpensesInMonth: number;
  creditRepaymentsInMonth: number;
  loanPaymentsInMonth: number;
  totalBillsDue: number;
  totalBillsPaid: number;
  totalRemainingBillsToProvision: number;
  unbilledCreditSpend: number;
}

export interface LiquidityShortfallWarning {
  liquidCashAndBank: number;
  totalRemainingBillsDue: number;
  dueWithinNext7DaysAmount: number;
  overdueAmount: number;
  dueBillsCount: number;
  overdueCount: number;
  upcomingWithin7DaysCount: number;
  shortfallAmount: number;
  surplusAfterBills: number;
  severity: 'healthy' | 'tight' | 'shortfall';
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function formatDayDate(year: number, month: number, day: number): string {
  const maxDay = new Date(year, month, 0).getDate();
  const safeDay = Math.min(Math.max(1, day), maxDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function findDefaultCategoryForBill(
  kind: OutstandingBillKind,
  categories: ExpenseCategory[],
  explicitCategoryId?: string | null,
  explicitCategoryName?: string | null
): { id: string; name: string } {
  if (categories.length === 0) return { id: '', name: '' };

  if (explicitCategoryId) {
    const byId = categories.find((c) => c.id === explicitCategoryId);
    if (byId) return { id: byId.id, name: byId.name };
  }

  if (explicitCategoryName) {
    const byName = categories.find(
      (c) => c.name.toLowerCase() === explicitCategoryName.trim().toLowerCase()
    );
    if (byName) return { id: byName.id, name: byName.name };
  }

  if (kind === 'loan_emi') {
    const loanCat = categories.find((c) => c.name.toLowerCase().includes('loan'));
    if (loanCat) return { id: loanCat.id, name: loanCat.name };
  }

  if (
    kind === 'cc_statement' ||
    kind === 'cc_emi' ||
    kind === 'cc_unbilled' ||
    kind === 'pay_later_due'
  ) {
    const ccCat = categories.find((c) => {
      const n = c.name.toLowerCase();
      return (
        n.includes('credit card') ||
        n.includes('card bill') ||
        n.includes('pay later') ||
        n.includes('emi')
      );
    });
    if (ccCat) return { id: ccCat.id, name: ccCat.name };

    const billsCat = categories.find((c) => {
      const n = c.name.toLowerCase();
      return n.includes('bill') || n.includes('utilit') || n.includes('debt');
    });
    if (billsCat) return { id: billsCat.id, name: billsCat.name };
  }

  if (kind === 'recurring_bill') {
    const billsCat = categories.find((c) => {
      const n = c.name.toLowerCase();
      return n.includes('bill') || n.includes('utilit') || n.includes('rent');
    });
    if (billsCat) return { id: billsCat.id, name: billsCat.name };
  }

  const fallback =
    categories.find((c) => c.name.toLowerCase() === 'others') ||
    categories.find((c) => c.name.toLowerCase() === 'other') ||
    categories[0];

  return fallback ? { id: fallback.id, name: fallback.name } : { id: '', name: 'Others' };
}

function isRecurringBillDueInMonth(bill: RecurringBill, month: number, year: number): boolean {
  if (!bill.is_active) return false;
  const targetYYYYMM = `${year}-${String(month).padStart(2, '0')}`;
  const rawStart = bill.start_month || bill.created_at;
  const startYYYYMM = rawStart ? rawStart.slice(0, 7) : null;
  if (startYYYYMM && targetYYYYMM < startYYYYMM) return false;

  if (bill.frequency === 'monthly') return true;

  const baseMonth = startYYYYMM ? parseInt(startYYYYMM.split('-')[1], 10) : 1;
  const baseYear = startYYYYMM ? parseInt(startYYYYMM.split('-')[0], 10) : year;
  const monthsDiff = (year - baseYear) * 12 + (month - baseMonth);

  if (bill.frequency === 'quarterly') {
    return monthsDiff >= 0 && monthsDiff % 3 === 0;
  }
  if (bill.frequency === 'yearly') {
    return monthsDiff >= 0 && monthsDiff % 12 === 0;
  }
  return true;
}

export function computeMonthlyOutstandingBills(params: {
  month: number;
  year: number;
  accounts: Account[];
  transactions: Transaction[];
  statementLines: any[];
  emis: EMITransaction[];
  loanEMIPayments: LoanEMIPayment[];
  advanceBalances?: Record<string, number>;
  recurringBills?: RecurringBill[];
  categories: ExpenseCategory[];
}): {
  bills: OutstandingBillItem[];
  summary: MonthlyCreditAndLiabilitySummary;
} {
  const {
    month,
    year,
    accounts,
    transactions,
    statementLines,
    emis,
    loanEMIPayments,
    advanceBalances = {},
    recurringBills = [],
    categories,
  } = params;

  const targetYYYYMM = `${year}-${String(month).padStart(2, '0')}`;
  const monthStart = `${targetYYYYMM}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const monthEnd = `${targetYYYYMM}-${String(lastDay).padStart(2, '0')}`;

  const now = new Date();
  const currentYYYYMM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const todayStr = now.toISOString().slice(0, 10);

  const accountTypeMap = new Map(accounts.map((a) => [a.id, a.account_type]));
  const monthTransactions = transactions.filter((t) => {
    const d = (t.transaction_date || '').slice(0, 10);
    return d >= monthStart && d <= monthEnd;
  });

  const isCreditAcct = (accId?: string | null) => {
    if (!accId) return false;
    const t = accountTypeMap.get(accId);
    return t === 'credit_card' || t === 'pay_later';
  };

  // Credit vs Cash/Bank transaction accounting for the selected month
  const creditExpensesInMonth = round2(
    monthTransactions
      .filter(
        (t) =>
          (t.transaction_type === 'expense' || t.transaction_type === 'withdrawal') &&
          isCreditAcct(t.from_account_id)
      )
      .reduce((s, t) => s + Number(t.amount || 0), 0)
  );

  const cashBankExpensesInMonth = round2(
    monthTransactions
      .filter(
        (t) =>
          (t.transaction_type === 'expense' && !isCreditAcct(t.from_account_id)) ||
          t.transaction_type === 'loan_payment'
      )
      .reduce((s, t) => s + Number(t.amount || 0), 0)
  );

  const creditRepaymentsInMonth = round2(
    monthTransactions
      .filter(
        (t) =>
          t.transaction_type === 'credit_card_repayment' ||
          (t.transaction_type === 'transfer' && isCreditAcct(t.to_account_id))
      )
      .reduce((s, t) => s + Number(t.amount || 0), 0)
  );

  const loanPaymentsInMonth = round2(
    monthTransactions
      .filter((t) => t.transaction_type === 'loan_payment')
      .reduce((s, t) => s + Number(t.amount || 0), 0)
  );

  const creditCards = accounts.filter((a) => a.account_type === 'credit_card');
  const payLaterAccounts = accounts.filter((a) => a.account_type === 'pay_later');
  const loanAccounts = accounts.filter((a) => a.account_type === 'loan');

  const totalCreditCardLiability = round2(
    creditCards.reduce((s, c) => s + Math.max(0, Number(c.balance || 0)), 0)
  );
  const totalPayLaterLiability = round2(
    payLaterAccounts.reduce((s, p) => s + Math.max(0, Number(p.balance || 0)), 0)
  );
  const totalLoanLiability = round2(
    loanAccounts.reduce((s, l) => s + Math.max(0, Number(l.balance || 0)), 0)
  );

  const bills: OutstandingBillItem[] = [];
  let unbilledCreditSpendTotal = 0;

  // 1. Credit Card Statement Bills & EMIs
  const defaultCCCat = findDefaultCategoryForBill('cc_statement', categories);
  const defaultCCEMICat = findDefaultCategoryForBill('cc_emi', categories);

  for (const card of creditCards) {
    const cardBalance = Math.max(0, Number(card.balance || 0));
    const cardAdvance = advanceBalances[card.id] || 0;
    const dueDay = card.due_day || card.statement_day || 25;
    const dueDateStr = formatDayDate(year, month, dueDay);

    let prevMonth = month - 1;
    let prevYear = year;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear -= 1;
    }
    const prevYYYYMM = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
    const billCycleCutoffYYYYMM =
      card.statement_day && card.due_day && card.due_day < card.statement_day
        ? prevYYYYMM
        : targetYYYYMM;

    const cardLines = statementLines.filter((l) => l.credit_card_id === card.id);
    const unpaidLines = cardLines.filter(
      (l) =>
        (l.status === 'pending' || l.status === 'partial') &&
        (l.statement_month || '') <= billCycleCutoffYYYYMM
    );
    const cyclePaidLines = cardLines.filter(
      (l) => l.status === 'paid' && (l.statement_month || '') === billCycleCutoffYYYYMM
    );

    const unpaidSumFromLines = round2(
      unpaidLines.reduce(
        (s, l) => s + Math.max(0, Number(l.amount || 0) - Number(l.paid_amount || 0)),
        0
      )
    );
    const paidOnLines = round2(
      unpaidLines.reduce((s, l) => s + Number(l.paid_amount || 0), 0) +
        cyclePaidLines.reduce((s, l) => s + Number(l.amount || 0), 0)
    );

    const cardRepaymentsInMonth = round2(
      monthTransactions
        .filter(
          (t) =>
            (t.transaction_type === 'credit_card_repayment' ||
              t.transaction_type === 'transfer') &&
            t.to_account_id === card.id
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0)
    );

    const cardActiveEMIs = emis.filter(
      (e) => e.account_id === card.id && e.status === 'active' && e.remaining_installments > 0
    );
    const emiIdsInLines = new Set(
      cardLines
        .filter((l) => l.emi_id && (l.statement_month || '') <= billCycleCutoffYYYYMM)
        .map((l) => l.emi_id)
    );

    let ungeneratedEMITotal = 0;
    for (const emi of cardActiveEMIs) {
      if (emiIdsInLines.has(emi.id)) continue;

      const startStr = (emi.start_date || '').slice(0, 10);
      if (startStr) {
        const [sY, sM] = startStr.split('-').map(Number);
        const monthsDiff = (year - sY) * 12 + (month - sM);
        if (monthsDiff >= 0 && monthsDiff < emi.emi_months) {
          const emiAmt = round2(Number(emi.monthly_emi || 0));
          ungeneratedEMITotal = round2(ungeneratedEMITotal + emiAmt);
          bills.push({
            id: `cc-emi-${emi.id}-${targetYYYYMM}`,
            kind: 'cc_emi',
            isOperatingBill: false,
            accountId: card.id,
            accountName: card.account_name,
            institutionName: card.institution_name || 'Credit Card',
            maskedDigits: card.last_4_digits,
            title: `${card.account_name} — EMI: ${emi.description}`,
            subtitle: `Installment ${emi.emi_months - emi.remaining_installments + 1}/${emi.emi_months} • Due ${dueDateStr}`,
            dueDate: dueDateStr,
            originalAmount: emiAmt,
            paidAmount: 0,
            remainingAmount: emiAmt,
            currency: card.currency || 'INR',
            status: dueDateStr < todayStr && targetYYYYMM <= currentYYYYMM ? 'overdue' : 'pending',
            suggestedCategoryId: defaultCCEMICat.id,
            suggestedCategoryName: defaultCCEMICat.name,
            isStatementDueThisMonth: true,
          });
        }
      }
    }

    if (unpaidSumFromLines > 0 || (cardLines.length === 0 && cardBalance > ungeneratedEMITotal)) {
      let billOriginal = unpaidSumFromLines > 0 ? unpaidSumFromLines + paidOnLines : cardBalance;
      const billPaid = paidOnLines > 0 ? paidOnLines : cardRepaymentsInMonth;
      const billRemaining =
        unpaidSumFromLines > 0
          ? Math.min(Math.max(0, round2(unpaidSumFromLines - cardAdvance)), cardBalance)
          : Math.max(0, round2(cardBalance - ungeneratedEMITotal - cardAdvance));

      if (unpaidSumFromLines === 0 && billPaid > 0 && cardLines.length === 0) {
        billOriginal = round2(billRemaining + billPaid);
      }

      const hasOverdueLines = unpaidLines.some(
        (l) => (l.statement_month || '') < billCycleCutoffYYYYMM
      );

      if (billRemaining > 0 || billPaid > 0) {
        bills.push({
          id: `cc-stmt-${card.id}-${targetYYYYMM}`,
          kind: 'cc_statement',
          isOperatingBill: false,
          accountId: card.id,
          accountName: card.account_name,
          institutionName: card.institution_name || 'Credit Card',
          maskedDigits: card.last_4_digits,
          title: `${card.account_name} — Statement Bill`,
          subtitle:
            unpaidLines.length > 0
              ? `${unpaidLines.length} pending item(s) • Due ${dueDateStr}${cardAdvance > 0 ? ` (after ₹${cardAdvance.toFixed(0)} advance)` : ''}`
              : `Outstanding card liability • Due ${dueDateStr}`,
          dueDate: dueDateStr,
          originalAmount: round2(billOriginal),
          paidAmount: round2(billPaid),
          remainingAmount: round2(billRemaining),
          currency: card.currency || 'INR',
          status:
            billRemaining === 0
              ? 'paid'
              : hasOverdueLines || (dueDateStr < todayStr && targetYYYYMM <= currentYYYYMM)
                ? 'overdue'
                : billPaid > 0
                  ? 'partial'
                  : 'pending',
          suggestedCategoryId: defaultCCCat.id,
          suggestedCategoryName: defaultCCCat.name,
          isStatementDueThisMonth: true,
        });
      }
    }

    const futureEMIPrincipal = cardActiveEMIs.reduce(
      (s, e) => s + Number(e.monthly_emi || 0) * Number(e.remaining_installments || 0),
      0
    );
    const coveredLiability = round2(unpaidSumFromLines + futureEMIPrincipal);
    const unbilledCardLiability = Math.max(0, round2(cardBalance - coveredLiability));

    if (unbilledCardLiability > 0.5 && unpaidLines.length > 0) {
      unbilledCreditSpendTotal = round2(unbilledCreditSpendTotal + unbilledCardLiability);
      bills.push({
        id: `cc-unbilled-${card.id}-${targetYYYYMM}`,
        kind: 'cc_unbilled',
        isOperatingBill: false,
        accountId: card.id,
        accountName: card.account_name,
        institutionName: card.institution_name || 'Credit Card',
        maskedDigits: card.last_4_digits,
        title: `${card.account_name} — Unbilled / Next Cycle Spend`,
        subtitle: `Current-cycle credit purchases (next bill after day ${card.statement_day || 30})`,
        dueDate: null,
        originalAmount: unbilledCardLiability,
        paidAmount: 0,
        remainingAmount: unbilledCardLiability,
        currency: card.currency || 'INR',
        status: 'unbilled',
        suggestedCategoryId: defaultCCCat.id,
        suggestedCategoryName: defaultCCCat.name,
        isStatementDueThisMonth: false,
      });
    }
  }

  // 2. Non-Card Credit / Pay-Later & Vendor Payables
  const defaultPayLaterCat = findDefaultCategoryForBill('pay_later_due', categories);
  for (const pl of payLaterAccounts) {
    const payable = Math.max(0, Number(pl.balance || 0));
    const paidInMonth = round2(
      monthTransactions
        .filter(
          (t) =>
            (t.transaction_type === 'credit_card_repayment' ||
              t.transaction_type === 'transfer') &&
            t.to_account_id === pl.id
        )
        .reduce((s, t) => s + Number(t.amount || 0), 0)
    );

    if (payable <= 0 && paidInMonth <= 0) continue;

    const dueDateStr = pl.due_date ? formatDayDate(year, month, pl.due_date) : null;
    const originalTotal = round2(payable + paidInMonth);

    bills.push({
      id: `pay-later-${pl.id}-${targetYYYYMM}`,
      kind: 'pay_later_due',
      isOperatingBill: false,
      accountId: pl.id,
      accountName: pl.account_name,
      institutionName: pl.institution_name || 'Pay Later / Vendor',
      maskedDigits: pl.last_4_digits,
      title: `${pl.account_name} — Credit Payable`,
      subtitle: `${pl.institution_name || 'Pay-Later / IOU'}${dueDateStr ? ` • Due ${dueDateStr}` : ''}`,
      dueDate: dueDateStr,
      originalAmount: originalTotal,
      paidAmount: paidInMonth,
      remainingAmount: payable,
      currency: pl.currency || 'INR',
      status:
        payable === 0
          ? 'paid'
          : dueDateStr && dueDateStr < todayStr && targetYYYYMM <= currentYYYYMM
            ? 'overdue'
            : paidInMonth > 0
              ? 'partial'
              : 'pending',
      suggestedCategoryId: defaultPayLaterCat.id,
      suggestedCategoryName: defaultPayLaterCat.name,
      isStatementDueThisMonth: true,
    });
  }

  // 3. Loan EMIs Due in Selected Month
  const defaultLoanCat = findDefaultCategoryForBill('loan_emi', categories);
  for (const loan of loanAccounts) {
    const outstanding = Math.max(0, Number(loan.balance || 0));
    if (outstanding <= 0 && !monthTransactions.some((t) => t.to_account_id === loan.id)) {
      continue;
    }

    const paidFromTxs = round2(
      monthTransactions
        .filter((t) => t.transaction_type === 'loan_payment' && t.to_account_id === loan.id)
        .reduce((s, t) => s + Number(t.amount || 0), 0)
    );
    const paidFromEmiTable = round2(
      loanEMIPayments
        .filter(
          (p) =>
            p.account_id === loan.id &&
            (p.payment_date || '').slice(0, 7) === targetYYYYMM
        )
        .reduce((s, p) => s + Number(p.emi_amount || 0), 0)
    );
    const paidInMonth = Math.max(paidFromTxs, paidFromEmiTable);

    const principal = Number(loan.loan_principal || outstanding);
    const rate = Number(loan.current_interest_rate || 0);
    const tenure = Number(loan.loan_tenure_months || 12);
    const computedEmi = calculateEMI(principal, rate, tenure);
    const estimatedMonthlyDue =
      computedEmi > 0 ? Math.min(round2(computedEmi), round2(outstanding + paidInMonth)) : paidInMonth;

    if (estimatedMonthlyDue <= 0 && paidInMonth <= 0) continue;

    const originalDue = Math.max(estimatedMonthlyDue, paidInMonth);
    const remainingDue = Math.max(0, round2(originalDue - paidInMonth));
    const dueDateStr = loan.due_date ? formatDayDate(year, month, loan.due_date) : null;

    bills.push({
      id: `loan-emi-${loan.id}-${targetYYYYMM}`,
      kind: 'loan_emi',
      isOperatingBill: false,
      accountId: loan.id,
      accountName: loan.account_name,
      institutionName: loan.institution_name || 'Lender',
      maskedDigits: loan.last_4_digits,
      title: `${loan.account_name} — Monthly Loan EMI`,
      subtitle: `Outstanding Principal: ₹${outstanding.toLocaleString('en-IN', { maximumFractionDigits: 0 })}${dueDateStr ? ` • Due ${dueDateStr}` : ''}`,
      dueDate: dueDateStr,
      originalAmount: round2(originalDue),
      paidAmount: round2(paidInMonth),
      remainingAmount: round2(remainingDue),
      currency: loan.currency || 'INR',
      status:
        remainingDue === 0
          ? 'paid'
          : dueDateStr && dueDateStr < todayStr && targetYYYYMM <= currentYYYYMM
            ? 'overdue'
            : paidInMonth > 0
              ? 'partial'
              : 'pending',
      suggestedCategoryId: defaultLoanCat.id,
      suggestedCategoryName: defaultLoanCat.name,
      isStatementDueThisMonth: true,
    });
  }

  // 4. Recurring Fixed Bills & Subscriptions (Rent, Electricity, Internet, Insurance, SIPs)
  for (const rb of recurringBills) {
    if (!isRecurringBillDueInMonth(rb, month, year)) continue;

    const dueDateStr = formatDayDate(year, month, rb.due_day);
    const catInfo = findDefaultCategoryForBill(
      'recurring_bill',
      categories,
      rb.category_id,
      rb.category_name
    );

    const titleLower = rb.title.trim().toLowerCase();
    const catLower = (catInfo.name || '').trim().toLowerCase();
    const paidForRecurring = round2(
      monthTransactions
        .filter((t) => {
          if (t.transaction_type !== 'expense') return false;
          const descMatch = (t.description || '').toLowerCase().includes(titleLower);
          const catAndAmtMatch =
            catLower &&
            (t.category || '').toLowerCase() === catLower &&
            Math.abs(Number(t.amount) - Number(rb.amount)) < 1;
          return descMatch || catAndAmtMatch;
        })
        .reduce((s, t) => s + Number(t.amount || 0), 0)
    );

    const origAmt = round2(Number(rb.amount || 0));
    const remainingAmt = Math.max(0, round2(origAmt - paidForRecurring));

    bills.push({
      id: `recurring-${rb.id}-${targetYYYYMM}`,
      kind: 'recurring_bill',
      isOperatingBill: true,
      accountId: rb.account_id,
      accountName: rb.title,
      institutionName: 'Recurring Fixed Bill',
      maskedDigits: null,
      title: `${rb.title} (${rb.frequency})`,
      subtitle: `${catInfo.name || 'Fixed Bill'} • Due ${dueDateStr}${rb.notes ? ` • ${rb.notes}` : ''}`,
      dueDate: dueDateStr,
      originalAmount: origAmt,
      paidAmount: Math.min(origAmt, paidForRecurring),
      remainingAmount: remainingAmt,
      currency: rb.currency || 'INR',
      status:
        remainingAmt === 0
          ? 'paid'
          : dueDateStr < todayStr && targetYYYYMM <= currentYYYYMM
            ? 'overdue'
            : paidForRecurring > 0
              ? 'partial'
              : 'pending',
      suggestedCategoryId: catInfo.id,
      suggestedCategoryName: catInfo.name,
      isStatementDueThisMonth: true,
    });
  }

  const statusRank: Record<OutstandingBillItem['status'], number> = {
    overdue: 0,
    partial: 1,
    pending: 2,
    unbilled: 3,
    paid: 4,
  };
  bills.sort((a, b) => statusRank[a.status] - statusRank[b.status]);

  const dueBills = bills.filter((b) => b.isStatementDueThisMonth);
  const totalBillsDue = round2(dueBills.reduce((s, b) => s + b.originalAmount, 0));
  const totalBillsPaid = round2(dueBills.reduce((s, b) => s + b.paidAmount, 0));
  const totalRemainingBillsToProvision = round2(
    dueBills.reduce((s, b) => s + b.remainingAmount, 0)
  );

  return {
    bills,
    summary: {
      totalCreditCardLiability,
      totalPayLaterLiability,
      totalLoanLiability,
      totalLiabilities: round2(totalCreditCardLiability + totalPayLaterLiability + totalLoanLiability),
      creditExpensesInMonth,
      cashBankExpensesInMonth,
      creditRepaymentsInMonth,
      loanPaymentsInMonth,
      totalBillsDue,
      totalBillsPaid,
      totalRemainingBillsToProvision,
      unbilledCreditSpend: unbilledCreditSpendTotal,
    },
  };
}

/**
 * Compares Liquid Cash & Bank Balance against Remaining Due Bills to surface pre-due cash shortfall alerts.
 */
export function computeLiquidityShortfallWarning(
  accounts: Account[],
  bills: OutstandingBillItem[],
  referenceDate: Date = new Date()
): LiquidityShortfallWarning {
  const liquidCashAndBank = round2(
    accounts
      .filter((a) => a.account_type === 'cash' || a.account_type === 'bank')
      .reduce((s, a) => s + Number(a.balance || 0), 0)
  );

  const todayStr = referenceDate.toISOString().slice(0, 10);
  const sevenDaysLater = new Date(referenceDate);
  sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);
  const sevenDaysStr = sevenDaysLater.toISOString().slice(0, 10);

  const dueBills = bills.filter((b) => b.isStatementDueThisMonth && b.remainingAmount > 0);
  const totalRemainingBillsDue = round2(dueBills.reduce((s, b) => s + b.remainingAmount, 0));

  const overdueBills = dueBills.filter((b) => b.status === 'overdue');
  const overdueAmount = round2(overdueBills.reduce((s, b) => s + b.remainingAmount, 0));

  const upcoming7Bills = dueBills.filter(
    (b) => b.dueDate && b.dueDate >= todayStr && b.dueDate <= sevenDaysStr
  );
  const dueWithinNext7DaysAmount = round2(
    upcoming7Bills.reduce((s, b) => s + b.remainingAmount, 0)
  );

  const shortfallAmount = Math.max(0, round2(totalRemainingBillsDue - liquidCashAndBank));
  const surplusAfterBills = round2(liquidCashAndBank - totalRemainingBillsDue);

  let severity: LiquidityShortfallWarning['severity'] = 'healthy';
  if (shortfallAmount > 0) {
    severity = 'shortfall';
  } else if (
    overdueAmount > 0 ||
    (totalRemainingBillsDue > 0 && surplusAfterBills < Math.max(2000, totalRemainingBillsDue * 0.1))
  ) {
    severity = 'tight';
  }

  return {
    liquidCashAndBank,
    totalRemainingBillsDue,
    dueWithinNext7DaysAmount,
    overdueAmount,
    dueBillsCount: dueBills.length,
    overdueCount: overdueBills.length,
    upcomingWithin7DaysCount: upcoming7Bills.length,
    shortfallAmount,
    surplusAfterBills,
    severity,
  };
}
