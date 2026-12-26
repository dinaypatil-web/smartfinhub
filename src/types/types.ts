export type UserRole = 'user' | 'admin';
export type AccountType = 'cash' | 'bank' | 'credit_card' | 'loan' | 'pay_later';
export type CreditorSecurityType = 'secured' | 'unsecured';
export type InterestRateType = 'fixed' | 'floating';
export type TransactionType = 'income' | 'expense' | 'withdrawal' | 'transfer' | 'loan_payment' | 'credit_card_repayment' | 'interest_charge';
export type RecurringFrequency = 'monthly' | 'quarterly' | 'yearly';

export interface Profile {
  id: string;
  email: string | null;
  phone: string | null;
  default_country: string;
  default_currency: string;
  role: UserRole;
  created_at: string;
  encryption_salt: string | null;
}

export interface Account {
  id: string;
  user_id: string;
  account_type: AccountType;
  account_name: string;
  country: string;
  institution_name: string;
  institution_logo: string | null;
  last_4_digits: string | null;
  balance: number;
  currency: string;
  loan_principal: number | null;
  loan_tenure_months: number | null;
  loan_start_date: string | null;
  interest_rate_type: InterestRateType | null;
  current_interest_rate: number | null;
  due_date: number | null;
  statement_day: number | null;
  due_day: number | null;
  credit_limit: number | null;
  creditor_type?: CreditorSecurityType | null;
  collateral_details?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoanAccountWithCalculations extends Account {
  emi: number;
  accrued_interest: number;
  total_interest_payable: number;
  remaining_tenure_months: number;
}

export interface InterestRateHistory {
  id: string;
  account_id: string;
  interest_rate: number;
  effective_date: string;
  created_at: string;
}

export interface TransactionSplit {
  id: string;
  transaction_id: string;
  user_id: string;
  category: string;
  amount: number;
  description: string | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  transaction_type: TransactionType;
  from_account_id: string | null;
  to_account_id: string | null;
  amount: number;
  currency: string;
  category: string | null;
  income_category: IncomeCategoryKey | null;
  description: string | null;
  transaction_date: string;
  created_at: string;
  updated_at: string;
  transaction_splits?: TransactionSplit[];
}

export type IncomeCategoryKey = 'salaries' | 'allowances' | 'family_income' | 'others';

export interface IncomeCategory {
  key: IncomeCategoryKey;
  name: string;
  icon: string;
  color: string;
}

export interface Budget {
  id: string;
  user_id: string;
  month: number;
  year: number;
  budgeted_income: number;
  budgeted_expenses: number;
  category_budgets: Record<string, number>;
  income_category_budgets: Record<IncomeCategoryKey, number>;
  bill_provisions?: Record<string, number>;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface RecurringBill {
  id: string;
  user_id: string;
  title: string;
  category_id: string | null;
  category_name: string | null;
  account_id: string | null;
  amount: number;
  currency: string;
  due_day: number;
  frequency: RecurringFrequency;
  start_month: string | null;
  is_active: boolean;
  auto_remind: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseCategory {
  id: string;
  user_id: string | null;
  name: string;
  icon: string;
  color: string;
  is_system: boolean;
  created_at: string;
}

export interface CustomBankLink {
  id: string;
  user_id: string;
  account_id: string;
  institution_name: string;
  app_name: string;
  app_url: string;
  created_at: string;
  updated_at: string;
}

export interface BankLink {
  id: string;
  bank_name: string;
  country: string;
  web_url: string | null;
  ios_app_url: string | null;
  android_app_url: string | null;
  deep_link_ios: string | null;
  deep_link_android: string | null;
  logo_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserCustomBankLink {
  id: string;
  user_id: string;
  account_id: string | null;
  bank_name: string;
  web_url: string | null;
  ios_app_url: string | null;
  android_app_url: string | null;
  notes: string | null;
  created_at: string;
}

export interface AccountWithInterestHistory extends Account {
  interest_history?: InterestRateHistory[];
}

export interface TransactionWithAccounts extends Transaction {
  from_account?: Account;
  to_account?: Account;
}

export interface BudgetAnalysis {
  budget: Budget;
  actual_income: number;
  actual_expenses: number;
  cash_bank_expenses?: number;
  credit_expenses?: number;
  credit_card_repayments?: number;
  loan_payments?: number;
  total_bill_provisions?: number;
  total_bill_settled?: number;
  income_variance: number;
  expense_variance: number;
  category_analysis: Record<string, {
    budgeted: number;
    actual: number;
    variance: number;
  }>;
  income_category_analysis: Record<IncomeCategoryKey, {
    budgeted: number;
    actual: number;
    variance: number;
  }>;
}

export interface FinancialSummary {
  total_assets: number;
  total_liabilities: number;
  current_liabilities?: number;
  pay_later_liabilities?: number;
  loan_liabilities?: number;
  secured_liabilities?: number;
  unsecured_liabilities?: number;
  credit_advance_surplus?: number;
  net_worth?: number;
  liquid_assets: number;
  working_capital: number;
  accounts_by_type: {
    cash: Account[];
    bank: Account[];
    credit_card: Account[];
    pay_later: Account[];
    loan: Account[];
  };
}

export interface CountryOption {
  code: string;
  name: string;
  currency: string;
}

export interface BankOption {
  name: string;
  logo: string;
  country: string;
  appLink?: string; // Optional mobile banking app link (deprecated - use androidAppLink/iosAppLink)
  androidAppLink?: string; // Google Play Store link
  iosAppLink?: string; // Apple App Store link
}

export type EMIStatus = 'active' | 'completed' | 'cancelled';

export interface EMITransaction {
  id: string;
  user_id: string;
  account_id: string;
  transaction_id: string | null;
  purchase_amount: number;
  bank_charges: number;
  total_amount: number;
  emi_months: number;
  monthly_emi: number;
  remaining_installments: number;
  start_date: string;
  next_due_date: string;
  description: string | null;
  status: EMIStatus;
  created_at: string;
  updated_at: string;
}

export interface AccountWithEMI extends Account {
  active_emis?: EMITransaction[];
  total_emi_amount?: number;
  statement_amount?: number;
  credit_utilization?: number;
  available_credit?: number;
}

export interface LoanEMIPayment {
  id: string;
  user_id: string;
  account_id: string;
  payment_date: string;
  emi_amount: number;
  principal_component: number;
  interest_component: number;
  outstanding_principal: number;
  interest_rate: number;
  payment_number: number;
  transaction_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoanAccountWithPayments extends LoanAccountWithCalculations {
  emi_payments?: LoanEMIPayment[];
  total_principal_paid?: number;
  total_interest_paid?: number;
  remaining_principal?: number;
}

// Credit Card Statement and Payment Management
export interface CreditCardStatement {
  id: string;
  user_id: string;
  credit_card_id: string; // account_id of credit card
  statement_date: string; // Closing date of statement
  due_date: string;
  opening_balance: number;
  total_charges: number;
  total_payments: number;
  closing_balance: number;
  min_due: number;
  currency: string;
  status: 'open' | 'paid' | 'partial' | 'overdue';
  created_at: string;
  updated_at: string;
}

export interface CreditCardStatementLine {
  id: string;
  credit_card_id: string;
  statement_month: string;
  transaction_id: string | null; // Can be null for EMI or other charges
  emi_id: string | null; // If it's from an EMI
  description: string;
  amount: number;
  transaction_date: string;
  status: 'pending' | 'paid' | 'partial';
  paid_amount: number;
  created_at: string;
}

export interface CreditCardAdvancePayment {
  id: string;
  user_id: string;
  credit_card_id: string;
  payment_amount: number;
  payment_date: string;
  remaining_balance: number;
  currency: string;
  notes: string | null;
  created_at: string;
}

export interface CreditCardPaymentAllocation {
  statement_line_id: string;
  amount_paid: number;
  transaction_id?: string;
  emi_id?: string;
  description: string;
}

export interface CreditCardRepaymentDetail {
  total_payment_amount: number;
  payment_date: string;
  allocations: CreditCardPaymentAllocation[]; // Which statement lines are being paid
  advance_amount: number; // Amount exceeding allocated items
  notes: string;
}
